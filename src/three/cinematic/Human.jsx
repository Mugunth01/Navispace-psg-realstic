// The guide: the cartoon hero Navi, one skinned character (public/models/navi.glb, built by
// tools/character/make_navi.py from MakeHuman CC0 data) with Walk and Idle clips; the cape sways with the step. Each <HumanModel> is its own clone with its own
// mixer, so the guide in the hospital and the one in the lift cabin animate independently.
//
// The file is glTF Y-up with the face along +Z, in metres. The wrapper turns it Z-up with the face
// along -Y (the same frame the old panda used), so callers rotate it about Z by heading + PI/2.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadModelFile, previewSafe } from '../realistic/models.js';

export const UNIT = 1 / 2.5;                         // metres -> map units
// The Walk clip's standing foot moves back at 1.04 m/s: at that pace his feet do not slide (make_navi.py prints it).
export const WALK_CLIP_MPS = 1.04;
const EXT = import.meta.env.VITE_MODEL_EXT || 'glb';

let heroP = null;
export function loadHero() {
  if (!heroP) {
    const loader = previewSafe(new GLTFLoader());
    loader.setMeshoptDecoder(MeshoptDecoder);
    heroP = loadModelFile(loader, `${import.meta.env.BASE_URL}models/navi.${EXT}`);
    heroP.catch((e) => console.warn('NaviSpace: could not load the guide model', e?.message || e));
  }
  return heroP;
}

function useHero() {
  const [g, setG] = useState(null);
  useEffect(() => {
    let on = true;
    loadHero().then((x) => { if (on) setG(x); }).catch(() => {});
    return () => { on = false; };
  }, []);
  return g;
}

// Soft contact shadow under the feet: a radial gradient, multiplied onto the floor.
let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(0,0,0,0.62)'); grd.addColorStop(0.45, 'rgba(0,0,0,0.38)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  blobTex = new THREE.CanvasTexture(cv);
  return blobTex;
}
const blobMat = () => new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

// moving: blends Walk in (Idle out) over ~0.2 s. pace: walk clip time scale (1 = the clip's natural pace).
export function HumanModel({ moving = false, pace = 1, scale = UNIT, blob = true, castShadow = true }) {
  const gltf = useHero();
  const inst = useMemo(() => {
    if (!gltf) return null;
    const root = cloneSkinned(gltf.scene);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;                   // the skinned pose moves past the bind-pose bounds
      o.castShadow = castShadow; o.receiveShadow = true;
      const m = o.material;
      if (m) { m.vertexColors = !!o.geometry.attributes.color; m.metalness = 0; m.envMapIntensity = 0.7; }
    });
    const mixer = new THREE.AnimationMixer(root);
    const clip = (n) => gltf.animations.find((a) => a.name === n) || gltf.animations[0];
    const walk = mixer.clipAction(clip('Walk')), idle = mixer.clipAction(clip('Idle'));
    walk.play(); idle.play();
    walk.setEffectiveWeight(0); idle.setEffectiveWeight(1);
    idle.time = Math.random() * idle.getClip().duration;  // two guides never breathe in step
    return { root, mixer, walk, idle, w: 0 };
  }, [gltf, castShadow]);
  useEffect(() => () => { inst?.mixer.stopAllAction(); inst?.mixer.uncacheRoot(inst.root); }, [inst]);
  const live = useRef({ moving, pace }); live.current = { moving, pace };
  useFrame((_, dt) => {
    if (!inst) return;
    const d = Math.min(dt, 0.1), { moving: mv, pace: p } = live.current;
    inst.w += ((mv ? 1 : 0) - inst.w) * (1 - Math.exp(-d * 9));
    inst.walk.setEffectiveWeight(inst.w); inst.idle.setEffectiveWeight(1 - inst.w);
    inst.walk.timeScale = Math.max(0.3, p);
    inst.mixer.update(d);
  });
  const blobM = useMemo(() => (blob ? blobMat() : null), [blob]);
  useEffect(() => () => blobM?.dispose(), [blobM]);
  return (
    <group>
      {blob && <mesh material={blobM} position={[0, 0, 0.004]} raycast={() => null} renderOrder={1}><planeGeometry args={[0.46 * scale / UNIT, 0.46 * scale / UNIT]} /></mesh>}
      {inst && (
        <group rotation={[Math.PI / 2, 0, 0]} scale={scale}>
          <primitive object={inst.root} />
        </group>
      )}
    </group>
  );
}
