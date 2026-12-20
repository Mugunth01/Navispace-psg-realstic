// Cinematic light (game style): a golden-hour sky with a low warm sun, image-based reflections, one
// shadow-casting light that follows the camera, and on the High tier a post-processing pass (bloom on
// lamps and the sun, filmic tone mapping, a warm/teal grade, vignette).
//
// Inside the building (camera under the ceiling) the same light swings overhead and turns into soft,
// even ceiling light: interiors are lit by their downlights, not by a sun shining through the roof.
// Swinging one light (instead of switching two) keeps every material's shader as it is: no recompiles.
import React, { useEffect, useMemo, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLAIN } from '../realistic/surfaces.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, SMAAEffect, Effect,
} from 'postprocessing';
import { CEIL_H } from './walls.js';
import { outsideNow } from '../../data/floors.js';

// High tier renders into a half-float buffer (largest value 65504). A mirror-smooth glass seen exactly at
// the sun's reflection angle can exceed it: the pixel becomes infinite, and the bloom's blur spreads that
// over the whole frame (a black screen). Every built-in material's final colour is clamped (and a NaN
// zeroed) before it is written, so one hot pixel stays one bright pixel.
if (!THREE.ShaderChunk.opaque_fragment.includes('navispace-clamp')) {
  THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace(
    'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
    '// navispace-clamp\noutgoingLight = min( outgoingLight, vec3( 30000.0 ) );\n#if __VERSION__ >= 300\nif ( any( isnan( outgoingLight ) ) ) outgoingLight = vec3( 0.0 );\n#endif\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );');
}

export const CINE_SKY = { zenith: '#2c5ea6', mid: '#86a8d4', horizon: '#ffc79b', ground: '#8f8576', haze: '#e8cfb4' };
const SUN_DIR = new THREE.Vector3(-0.8, -0.35, 0.42).normalize();   // low in the west-south-west, ~26 deg up
const TOP_DIR = new THREE.Vector3(0.18, 0.1, 1).normalize();        // indoors: from the ceiling
const OUT = { col: new THREE.Color('#ffc287'), int: 3.6, sky: new THREE.Color('#9db9e4'), gnd: new THREE.Color('#5c4f40'), hemi: 0.5, env: 0.32 };
const PLAN = { dir: new THREE.Vector3(-0.2, -0.3, 1).normalize(), col: new THREE.Color('#ffffff'), int: 1.15, sky: new THREE.Color('#ffffff'), gnd: new THREE.Color('#ffffff'), hemi: 1.75, env: 0 };   // the top view: flat, even light like a printed plan (no shadows, no post-processing)
const WHITE = new THREE.Color('#ffffff');
const IN = { col: new THREE.Color('#fff1de'), int: 1.5, sky: new THREE.Color('#fff6ea'), gnd: new THREE.Color('#b3a690'), hemi: 1.25, env: 0.8 };

function SkyDome() {
  const ref = useRef();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(CINE_SKY.zenith) }, uMid: { value: new THREE.Color(CINE_SKY.mid) },
      uHorizon: { value: new THREE.Color(CINE_SKY.horizon) }, uGround: { value: new THREE.Color(CINE_SKY.ground) },
      uSun: { value: SUN_DIR }, uSunCol: { value: new THREE.Vector3(1.0, 0.7, 0.42) },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 uZenith, uMid, uHorizon, uGround, uSun, uSunCol; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = d.z; vec3 c;
        if (h > 0.0) { c = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h)); c = mix(c, uZenith, smoothstep(0.16, 0.8, h)); }
        else c = mix(uHorizon, uGround, clamp(-h * 5.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(s, 7.0) * 0.32 + pow(s, 60.0) * 0.55) * (0.55 + 0.45 * (1.0 - abs(h)));
        c += uSunCol * pow(s, 2400.0) * 14.0;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), []);
  const geo = useMemo(() => new THREE.SphereGeometry(380, 32, 16), []);
  useEffect(() => () => { mat.dispose(); geo.dispose(); }, [mat, geo]);
  useFrame(({ camera }) => { if (ref.current) ref.current.position.copy(camera.position); });
  return <mesh ref={ref} geometry={geo} material={mat} renderOrder={-100} frustumCulled={false} raycast={() => null} />;
}

// Every lit, opaque mesh casts and receives (a flag per object: no shader changes). Checked a few
// times a second, since floors and merged batches come and go.
function ShadowFlags() {
  const scene = useThree((s) => s.scene);
  const last = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (now - last.current < 700) return;
    last.current = now;
    scene.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material) || !o.material) return;
      const m = o.material, lit = m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial;
      o.receiveShadow = !!lit;
      o.castShadow = !!lit && !m.transparent && !o.userData.noCast;
    });
  });
  return null;
}

// Warm highlights, cool shadows, a touch more saturation and contrast: graded in a display-like space.
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', `
      uniform float uSat, uCon; uniform vec3 uLow, uHigh;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = pow(max(inputColor.rgb, 0.0), vec3(1.0 / 2.2));
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c = (c - 0.5) * uCon + 0.5;
        c += uLow * (1.0 - smoothstep(0.05, 0.55, l)) + uHigh * smoothstep(0.45, 1.0, l);
        outputColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(2.2)), inputColor.a);
      }`, {
      uniforms: new Map([
        ['uSat', new THREE.Uniform(1.12)], ['uCon', new THREE.Uniform(1.06)],
        ['uLow', new THREE.Uniform(new THREE.Vector3(-0.012, 0.006, 0.026))], ['uHigh', new THREE.Uniform(new THREE.Vector3(0.026, 0.01, -0.024))],
      ]),
    });
  }
}

function Post({ mobile }) {
  const { gl, scene, camera, size, viewport } = useThree();
  const composer = useMemo(() => {
    const c = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: mobile ? 0 : 4 });
    c.addPass(new RenderPass(scene, camera));
    const bloom = new BloomEffect({ luminanceThreshold: 1.6, luminanceSmoothing: 0.35, intensity: 0.42, mipmapBlur: true, radius: 0.62 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const effects = [bloom, tone, new GradeEffect(), new VignetteEffect({ offset: 0.3, darkness: 0.52 })];
    if (mobile) effects.push(new SMAAEffect());
    c.addPass(new EffectPass(camera, ...effects));
    return c;
  }, [gl, scene, camera, mobile]);
  useEffect(() => { composer.setSize(size.width, size.height); }, [composer, size.width, size.height, viewport.dpr]);      // also when the sharpness changes
  useEffect(() => () => composer.dispose(), [composer]);
  useFrame((_, dt) => {
    // count every pass of the frame (the ?perf badge reads gl.info)
    gl.info.autoReset = false; gl.info.reset();
    composer.render(dt);
  }, 1);
  useEffect(() => () => { gl.info.autoReset = true; }, [gl]);
  return null;
}

// eye / floor: at eye level (walking, street view) inside or outside is where the camera actually is: over
// a building and under its ceiling = inside. Elsewhere the campus view (outdoor) decides.
export default function CineEnvironment({ outdoor = false, low = false, mobile = false, eye = false, floor = null, plan = false }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const controls = useThree((s) => s.controls);
  const sun = useRef(), hemi = useRef();
  const blend = useRef(0);                          // 0 outside .. 1 inside under the ceiling
  const outRef = useRef(false);                     // eye level: the camera is outside the buildings (hysteresis)
  const waitRef = useRef({ t: 0 });
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;    // used when there is no post-processing (Low tier)
    gl.toneMappingExposure = low ? 1.1 : 1.0;
    let env = null, pmrem = null;
    if (!low) {
      pmrem = new THREE.PMREMGenerator(gl);
      env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
    }
    return () => { if (scene.environment === env) scene.environment = null; env?.dispose(); pmrem?.dispose(); };
  }, [gl, scene, low]);
  useEffect(() => {                                  // the top view is a clean plan: plain surfaces, true colours
    PLAIN.value = plan ? 1 : 0;
    gl.toneMapping = plan ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    return () => { PLAIN.value = 0; };
  }, [gl, plan]);
  useEffect(() => {
    gl.shadowMap.enabled = !low;
    gl.shadowMap.type = THREE.PCFShadowMap;           // three r186 filters PCF softly (PCFSoft was folded into it)
  }, [gl, low]);
  useEffect(() => {
    scene.fog = new THREE.Fog(CINE_SKY.haze, 140, 430);
    return () => { scene.fog = null; };
  }, [scene]);
  const tmpT = useMemo(() => new THREE.Vector3(), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const lc = useMemo(() => ({ m: new THREE.Matrix4(), inv: new THREE.Matrix4(), v: new THREE.Vector3(), up: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(({ camera }, dt) => {
    const f = scene.fog, t = controls?.target || tmpT.set(camera.position.x, camera.position.y, 0);
    const dist = camera.position.distanceTo(t);
    if (f) { f.near = Math.max(outdoor ? 140 : 170, dist * 1.7); f.far = Math.max(outdoor ? 460 : 500, dist * 4.2); }
    if (eye && floor) {
      // a change must hold for half a second (a camera swinging past a wall's corner is not a way out)
      const now = outsideNow(floor, camera.position.x, camera.position.y, outRef.current), w = waitRef.current;
      if (now === outRef.current) w.t = 0; else if ((w.t += Math.min(dt, 0.1)) > 0.5) { outRef.current = now; w.t = 0; }
    }
    const inside = (eye && floor ? !outRef.current : !outdoor) && camera.position.z < CEIL_H - 0.005 ? 1 : 0;
    blend.current += (inside - blend.current) * (1 - Math.exp(-Math.min(dt, 0.1) * 4));
    const k = blend.current, L = sun.current, H = hemi.current;
    if (!L || !H) return;
    dir.copy(SUN_DIR).lerp(TOP_DIR, k).normalize();
    L.color.copy(OUT.col).lerp(IN.col, k); L.intensity = THREE.MathUtils.lerp(OUT.int, IN.int, k);
    H.color.copy(OUT.sky).lerp(IN.sky, k); H.groundColor.copy(OUT.gnd).lerp(IN.gnd, k); H.intensity = THREE.MathUtils.lerp(OUT.hemi, IN.hemi, k);
    // Low tier: no image-based light, so the sky fill carries more and the sun is less orange
    if (low) { H.intensity *= THREE.MathUtils.lerp(2.8, 1.7, k); L.color.lerp(WHITE, 0.3); }
    scene.environmentIntensity = THREE.MathUtils.lerp(OUT.env, IN.env, k);
    if (plan) { dir.copy(PLAN.dir); L.color.copy(PLAN.col); L.intensity = PLAN.int; H.color.copy(PLAN.sky); H.groundColor.copy(PLAN.gnd); H.intensity = PLAN.hemi; scene.environmentIntensity = PLAN.env; }
    if (low) { L.position.copy(t).addScaledVector(dir, 60); L.target.position.copy(t); L.target.updateMatrixWorld(); return; }
    // The shadow box sits round the point you look at, sized to the view, snapped to its texels so
    // edges don't crawl as the camera moves.
    const S = inside ? THREE.MathUtils.clamp(dist * 1.1 + 2.5, 4, 10) : THREE.MathUtils.clamp(dist * 0.85, 6, 70);
    const sc = L.shadow.camera;
    // Inside, the light comes from the ceiling: only what is under the ceiling casts (never the roof and
    // upper floors of the building drawn round you, which would put the whole room in shadow).
    const near = k > 0.5 ? Math.max(1, 70 - Math.max(0.05, CEIL_H - 0.04 - t.z) / Math.max(0.2, dir.z)) : 1;
    if (sc.right !== S || Math.abs(sc.near - near) > 0.01) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = near; sc.far = 150; sc.updateProjectionMatrix(); }
    lc.m.lookAt(dir, lc.v.set(0, 0, 0), Math.abs(dir.z) > 0.99 ? lc.up.set(0, 1, 0) : lc.up.set(0, 0, 1));
    lc.inv.copy(lc.m).invert();
    const texel = (2 * S) / L.shadow.mapSize.x;
    lc.v.copy(t).applyMatrix4(lc.inv);
    lc.v.x = Math.round(lc.v.x / texel) * texel; lc.v.y = Math.round(lc.v.y / texel) * texel;
    lc.v.applyMatrix4(lc.m);
    L.target.position.copy(lc.v); L.target.updateMatrixWorld();
    L.position.copy(lc.v).addScaledVector(dir, 70);
  });
  return (
    <>
      <SkyDome />
      <hemisphereLight ref={hemi} args={[OUT.sky, OUT.gnd, OUT.hemi]} />
      <directionalLight ref={sun} intensity={OUT.int} color={OUT.col} castShadow={!low && !plan}
        shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-bias={-0.0004} shadow-normalBias={0.025} />
      {!low && !plan && <ShadowFlags />}
      {!low && !plan && <Post mobile={mobile} />}
    </>
  );
}
