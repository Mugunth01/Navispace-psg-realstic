// Things the admin places that are not rooms: walls inside a block, a mezzanine balcony (the
// A Block entrance hall's upper-floor gallery: dark-wood fascia, steel railing, glass panels with
// the PSG mark) and the campus entrance arch (white portal on twin pillars with the hospital name).
import React, { useMemo } from 'react';
import * as THREE from 'three';
import { outdoor, SHELL } from '../data/floors.js';
import { ROOM_WALL_H } from './HospitalRooms.jsx';
import { galleryElev } from './cinematic/walls.js';
import { CINEMATIC } from './realistic/look.js';

const noRay = () => null;
const MAT = {
  wall: new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.8 }),
  cap: new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.8 }),
  wood: new THREE.MeshStandardMaterial({ color: '#4a1f16', roughness: 0.5 }),
  granite: new THREE.MeshStandardMaterial({ color: '#1c1b1d', roughness: 0.35 }),
  steel: new THREE.MeshStandardMaterial({ color: '#c9cdd3', roughness: 0.25, metalness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: '#2a3138', transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.2, depthWrite: false }),
  deck: new THREE.MeshStandardMaterial({ color: '#7a4a35', transparent: true, opacity: 0.28, depthWrite: false }),
  white: new THREE.MeshStandardMaterial({ color: '#fbfbf8', roughness: 0.6 }),
  dome: new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.7 }),
  brass: new THREE.MeshStandardMaterial({ color: '#b8964a', roughness: 0.35, metalness: 0.8 }),
};

function Wall({ o }) {
  const w = o.x1 - o.x0, d = o.y1 - o.y0, H = ROOM_WALL_H;
  return (
    <group position={[(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, 0]} raycast={noRay}>
      <mesh position={[0, 0, H / 2]} material={MAT.wall} castShadow receiveShadow><boxGeometry args={[w, d, H]} /></mesh>
      <mesh position={[0, 0, H + 0.005]} material={MAT.cap}><boxGeometry args={[w + 0.01, d + 0.01, 0.01]} /></mesh>
    </group>
  );
}

// PSG diamond on a dark glass panel, as on the hall's balcony.
let psgTex = null;
function psgPanel() {
  if (psgTex) return psgTex;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#20272e'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#9aa3ad'; g.lineWidth = 4; g.strokeRect(18, 16, 476, 96);
  g.beginPath(); g.moveTo(256, 30); g.lineTo(330, 64); g.lineTo(256, 98); g.lineTo(182, 64); g.closePath();
  g.fillStyle = '#dfe3e8'; g.fill();
  g.fillStyle = '#20272e'; g.font = '800 30px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PSG', 256, 66);
  psgTex = new THREE.CanvasTexture(cv); psgTex.colorSpace = THREE.SRGBColorSpace; psgTex.anisotropy = 4;
  return psgTex;
}

// Balcony / upper gallery round a double-height hall: a gallery floor at upper-floor height along
// each chosen side of the outline (meta.sides, default all four: "NSEW" on the admin plan) with
// meta.depth (units) of floor, a dark-wood fascia and granite band on its inner edge, and a steel
// railing with glass PSG panels along that edge. The middle stays open. The gallery floor is
// see-through so the rooms below stay readable from above.
function Balcony({ o }) {
  const E = CINEMATIC ? galleryElev(o.meta) : o.meta?.elev ?? 1.35, D = Math.max(0.3, o.meta?.depth ?? 1.0);
  const sides = String(o.meta?.sides ?? (o.meta?.open ? o.meta.open : 'NSEW')).toUpperCase();
  const tex = useMemo(() => psgPanel(), []);
  const x0 = o.x0, x1 = o.x1, y0 = o.y0, y1 = o.y1;
  // admin N = top of the plan = map +y (y1); S = y0; W = x0; E = x1
  const has = (k) => sides.includes(k);
  const ix0 = has('W') ? x0 + D : x0, ix1 = has('E') ? x1 - D : x1, iy0 = has('S') ? y0 + D : y0, iy1 = has('N') ? y1 - D : y1;
  const bands = [];
  if (has('S')) bands.push({ k: 'S', r: [x0, y0, x1, y0 + D], edge: [[ix0, iy0], [ix1, iy0]], out: [0, 1] });
  if (has('N')) bands.push({ k: 'N', r: [x0, y1 - D, x1, y1], edge: [[ix0, iy1], [ix1, iy1]], out: [0, -1] });
  if (has('W')) bands.push({ k: 'W', r: [x0, iy0, x0 + D, iy1], edge: [[ix0, iy0], [ix0, iy1]], out: [1, 0] });
  if (has('E')) bands.push({ k: 'E', r: [x1 - D, iy0, x1, iy1], edge: [[ix1, iy0], [ix1, iy1]], out: [-1, 0] });
  const parts = [], RH = 0.4;
  for (const b of bands) {
    const [a0, b0, a1, b1] = b.r;
    parts.push(<mesh key={'deck' + b.k} position={[(a0 + a1) / 2, (b0 + b1) / 2, E - 0.04]} material={MAT.deck} renderOrder={2}><boxGeometry args={[a1 - a0, b1 - b0, 0.04]} /></mesh>);
    const [[ex0, ey0], [ex1, ey1]] = b.edge, horiz = ey0 === ey1, L = horiz ? ex1 - ex0 : ey1 - ey0;
    if (L <= 0.05) continue;
    const cx = (ex0 + ex1) / 2, cy = (ey0 + ey1) / 2, S = (u, v, w) => (horiz ? [u, v, w] : [v, u, w]);
    // fascia sits just inside the gallery edge, facing the open hall
    parts.push(<mesh key={'fa' + b.k} position={[cx - b.out[0] * 0.05, cy - b.out[1] * 0.05, E - 0.1]} material={MAT.wood} castShadow><boxGeometry args={S(L, 0.1, 0.16)} /></mesh>);
    parts.push(<mesh key={'gr' + b.k} position={[cx, cy, E - 0.2]} material={MAT.granite}><boxGeometry args={S(L, 0.12, 0.05)} /></mesh>);
    for (const z of [RH, RH * 0.66, RH * 0.36]) parts.push(<mesh key={'r' + b.k + z} position={[cx, cy, E + z]} material={MAT.steel}><boxGeometry args={S(L, 0.018, 0.018)} /></mesh>);
    const n = Math.max(2, Math.round(L / 0.55));
    for (let i = 0; i <= n; i++) {
      const t = -L / 2 + (i * L) / n;
      parts.push(<mesh key={'p' + b.k + i} position={horiz ? [cx + t, cy, E + RH / 2] : [cx, cy + t, E + RH / 2]} material={MAT.steel}><boxGeometry args={[0.02, 0.02, RH]} /></mesh>);
    }
    // glass panels with the PSG mark in every other bay, facing the hall
    const rot = horiz ? [Math.PI / 2, b.out[1] > 0 ? Math.PI : 0, 0] : [Math.PI / 2, b.out[0] > 0 ? Math.PI / 2 : -Math.PI / 2, 0];
    for (let i = 0; i < n; i += 2) {
      const t = -L / 2 + ((i + 0.5) * L) / n, pw = (L / n) * 0.92;
      parts.push(
        <mesh key={'g' + b.k + i} position={horiz ? [cx + t, cy - b.out[1] * 0.03, E + RH * 0.72] : [cx - b.out[0] * 0.03, cy + t, E + RH * 0.72]} rotation={rot} renderOrder={3}>
          <planeGeometry args={[pw, pw * 0.25]} /><meshBasicMaterial map={tex} transparent opacity={0.85} toneMapped={false} />
          {/* the back face reads the right way round too */}
          <mesh rotation={[0, Math.PI, 0]}><planeGeometry args={[pw, pw * 0.25]} /><meshBasicMaterial map={tex} transparent opacity={0.85} toneMapped={false} /></mesh>
        </mesh>,
      );
    }
  }
  return <group raycast={noRay}>{parts}</group>;
}

// Campus entrance arch: a white portal beam on twin round pillars each side, a shallow dome with a brass
// finial on top. The face that looks away from the campus (the one visitors drive up to) carries the
// hospital name and MAIN ENTRANCE; the face towards the campus says EXIT (blue / green letters on white).
let archTexCache = new Map();
function archTexture(name, line2, exit, sub = '', aspect = 4) {
  // The canvas has the sign's own proportions, so the letters are not stretched across the beam.
  const W = 2048, H = Math.max(128, Math.min(512, Math.round(W / Math.max(1, aspect))));
  const key = [name, line2, exit, sub, H].join('|');
  if (archTexCache.has(key)) return archTexCache.get(key);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const font = (px) => `800 ${Math.round(px)}px Inter, system-ui, sans-serif`;
  g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (exit) {
    g.fillStyle = '#0e8a45'; g.font = font(H * 0.5); g.fillText('EXIT', W / 2, H * 0.4);
    g.fillStyle = '#1f2f6b'; g.font = font(H * 0.17); g.fillText(name + '  ·  THANK YOU', W / 2, H * 0.8, W * 0.7);
  } else if (sub) {
    // the admin's "Second line" (e.g. PSG IMSR) sits small between the name and MAIN ENTRANCE
    g.fillStyle = '#1f2f6b'; g.font = font(H * 0.42); g.fillText(name, W / 2, H * 0.3, W * 0.72);
    g.fillStyle = '#4a5a8c'; g.font = font(H * 0.155); g.fillText(sub, W / 2, H * 0.585, W * 0.6);
    g.fillStyle = '#0e8a45'; g.font = font(H * 0.24); g.fillText(line2, W / 2, H * 0.82, W * 0.66);
  } else {
    g.fillStyle = '#1f2f6b'; g.font = font(H * 0.46); g.fillText(name, W / 2, H * 0.36, W * 0.72);
    g.fillStyle = '#0e8a45'; g.font = font(H * 0.27); g.fillText(line2, W / 2, H * 0.77, W * 0.66);
  }
  const k = H / 256;
  g.strokeStyle = '#1f2f6b'; g.lineWidth = 6 * k; g.fillStyle = '#1f2f6b';
  for (const cx of [W * 0.075, W * 0.925]) {
    g.beginPath(); g.moveTo(cx, H / 2 - 40 * k); g.lineTo(cx + 70 * k, H / 2); g.lineTo(cx, H / 2 + 40 * k); g.lineTo(cx - 70 * k, H / 2); g.closePath(); g.stroke();
    g.font = font(30 * k); g.fillText('PSG', cx, H / 2 + 2 * k);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  archTexCache.set(key, t);
  return t;
}
function Arch({ o }) {
  const w = o.x1 - o.x0, d = o.y1 - o.y0, horiz = w >= d;         // the arch spans the long side
  const span = horiz ? w : d, cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  const H = 2.1, beamH = 0.62, beamD = Math.max(0.9, horiz ? d : w);
  const title = (o.meta?.title || 'PSG HOSPITALS').toUpperCase(), line2 = (o.meta?.entrance || 'MAIN ENTRANCE').toUpperCase();
  const sub = String(o.meta?.subtitle ?? 'PSG IMSR').trim().toUpperCase();
  const aspect = (span * 0.7) / (beamH * 0.86);       // the sign plane below: signW × beamH·0.86
  const tex = useMemo(() => ({ front: archTexture(title, line2, false, sub, aspect), back: archTexture(title, line2, true, '', aspect) }), [title, line2, sub, aspect]);
  // the face looking away from the campus is the way in
  const away = Math.sign(horiz ? cy - SHELL.cy : cx - SHELL.cx) || -1;
  const P = (u, v, z) => (horiz ? [u, v, z] : [v, u, z]);
  const S = (su, sv, sz) => (horiz ? [su, sv, sz] : [sv, su, sz]);
  const pillars = [];
  for (const k of [-1, 1]) for (const j of [-1, 1]) {
    pillars.push(<mesh key={`p${k}${j}`} position={P(k * (span / 2 - 0.25), j * (beamD / 2 - 0.2), H / 2)} rotation={[Math.PI / 2, 0, 0]} material={MAT.white} castShadow><cylinderGeometry args={[0.14, 0.16, H, 18]} /></mesh>);
  }
  const signW = span * 0.7;
  return (
    <group position={[cx, cy, 0]} raycast={noRay}>
      {pillars}
      <mesh position={P(0, 0, H + beamH / 2)} material={MAT.white} castShadow><boxGeometry args={S(span + 0.4, beamD + 0.3, beamH)} /></mesh>
      <mesh position={P(0, 0, H - 0.02)} material={MAT.dome}><boxGeometry args={S(span, beamD, 0.04)} /></mesh>
      <mesh position={P(0, 0, H + beamH)} scale={horiz ? [span * 0.28, beamD * 0.5, 0.35] : [beamD * 0.5, span * 0.28, 0.35]} material={MAT.dome}><sphereGeometry args={[1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      <mesh position={P(0, 0, H + beamH + 0.42)} material={MAT.brass}><coneGeometry args={[0.06, 0.22, 10]} /></mesh>
      {[-1, 1].map((j) => (
        <mesh key={j} position={P(0, j * ((beamD + 0.3) / 2 + 0.004), H + beamH / 2)}
          rotation={horiz ? [Math.PI / 2, j > 0 ? Math.PI : 0, 0] : [Math.PI / 2, j > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
          <planeGeometry args={[signW, beamH * 0.86]} /><meshBasicMaterial map={j === away ? tex.front : tex.back} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

export default function Fixtures({ floor, kinds = ['wall', 'balcony'] }) {
  const here = outdoor.filter((o) => o.floor === floor && kinds.includes(o.kind));
  return here.map((o, i) => (o.kind === 'wall' ? <Wall key={i} o={o} /> : o.kind === 'balcony' ? <Balcony key={i} o={o} /> : <Arch key={i} o={o} />));
}
