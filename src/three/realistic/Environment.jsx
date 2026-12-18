// Realistic sky, light and air: a gradient sky dome with a soft sun, image-based light from three's
// RoomEnvironment (built on the device, nothing downloaded), neutral tone mapping, warm sun + sky fill,
// and distance haze. No shadow maps (they produced jagged wedges over the campus).
import React, { useEffect, useMemo, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const SKY = { zenith: '#4f86c6', horizon: '#d6e2ea', ground: '#b7bfb4', haze: '#cdd8df' };
const SUN_DIR = new THREE.Vector3(-0.45, -0.62, 0.64).normalize();   // from the south-east, ~40 deg up

function SkyDome() {
  const ref = useRef();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    uniforms: {
      uZenith: { value: new THREE.Color(SKY.zenith) }, uHorizon: { value: new THREE.Color(SKY.horizon) },
      uGround: { value: new THREE.Color(SKY.ground) }, uSun: { value: SUN_DIR },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 uZenith, uHorizon, uGround, uSun; varying vec3 vDir;
      void main(){
        float h = vDir.z;
        vec3 c = h > 0.0 ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(uHorizon, uGround, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(normalize(vDir), uSun), 0.0);
        c += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }), []);
  const geo = useMemo(() => new THREE.SphereGeometry(380, 32, 16), []);
  useEffect(() => () => { mat.dispose(); geo.dispose(); }, [mat, geo]);
  useFrame(({ camera }) => { if (ref.current) ref.current.position.copy(camera.position); });
  return <mesh ref={ref} geometry={geo} material={mat} renderOrder={-100} frustumCulled={false} raycast={() => null} />;
}

export default function RealisticEnvironment({ outdoor = false, low = false }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1.0;
    let env = null, pmrem = null;
    if (!low) {
      pmrem = new THREE.PMREMGenerator(gl);
      env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.45;
    }
    return () => {
      if (scene.environment === env) scene.environment = null;
      env?.dispose(); pmrem?.dispose();
    };
  }, [gl, scene, low]);
  useEffect(() => {
    // Haze: far things soften into the sky colour. The distances follow the camera (below), so a phone's
    // longer overview distance doesn't wash the whole campus out.
    scene.fog = new THREE.Fog(SKY.haze, outdoor ? 120 : 150, outdoor ? 420 : 440);
    return () => { scene.fog = null; };
  }, [scene, outdoor]);
  const controls = useThree((s) => s.controls);
  useFrame(({ camera }) => {
    const f = scene.fog; if (!f) return;
    const d = controls?.target ? camera.position.distanceTo(controls.target) : 60;
    f.near = Math.max(outdoor ? 110 : 140, d * 1.3);
    f.far = Math.max(outdoor ? 400 : 430, d * 3.4);
  });
  const sunPos = useMemo(() => SUN_DIR.clone().multiplyScalar(60), []);
  return (
    <>
      <SkyDome />
      <hemisphereLight args={['#e6eef7', '#8f8878', low ? 2.7 : 1.35]} />
      <directionalLight position={sunPos} intensity={low ? 2.2 : 2.1} color="#fff2df" />
    </>
  );
}
