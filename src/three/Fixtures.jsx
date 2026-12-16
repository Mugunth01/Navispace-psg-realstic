// Things the admin places that are not rooms: walls inside a block, a mezzanine balcony (the
// A Block entrance hall's upper-floor gallery: dark-wood fascia, steel railing, glass panels with
// the PSG mark) and the campus entrance arch (white portal on twin pillars with the hospital name).
import React, { useMemo } from 'react';
import * as THREE from 'three';
import { outdoor } from '../data/floors.js';
import { ROOM_WALL_H } from './HospitalRooms.jsx';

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

// Balcony / mezzanine edge: a gallery floor at upper-floor height whose open side (meta.open,
// N/S/E/W on the admin plan; default S) has the railing. The deck is see-through so the rooms
// below stay readable from above.
function Balcony({ o }) {
  const E = (o.meta?.elev ?? 1.35), open = o.meta?.open || 'S';
  const w = o.x1 - o.x0, d = o.y1 - o.y0, cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  // edge along x (open N/S) or along y (open E/W); admin S = map -y
  const horiz = open === 'N' || open === 'S';
  const L = horiz ? w : d, sgn = open === 'S' || open === 'W' ? -1 : 1;
  const edge = horiz ? [cx, sgn > 0 ? o.y1 : o.y0] : [sgn > 0 ? o.x1 : o.x0, cy];
  const R = (u, v, z) => (horiz ? [edge[0] + u, edge[1] + v, z] : [edge[0] + v, edge[1] + u, z]);
  const S = (su, sv, sz) => (horiz ? [su, sv, sz] : [sv, su, sz]);
  const tex = useMemo(() => psgPanel(), []);
  const parts = [];
  const RH = 0.4, n = Math.max(2, Math.round(L / 0.55));
  parts.push(<mesh key="deck" position={[cx, cy, E - 0.04]} material={MAT.deck} renderOrder={2}><boxGeometry args={[w, d, 0.04]} /></mesh>);
  parts.push(<mesh key="fascia" position={R(0, sgn * -0.04, E - 0.1)} material={MAT.wood} castShadow><boxGeometry args={S(L, 0.1, 0.16)} /></mesh>);
  parts.push(<mesh key="band" position={R(0, sgn * 0.005, E - 0.2)} material={MAT.granite}><boxGeometry args={S(L, 0.12, 0.05)} /></mesh>);
  for (const z of [RH, RH * 0.66, RH * 0.36]) parts.push(<mesh key={'rail' + z} position={R(0, 0, E + z)} material={MAT.steel}><boxGeometry args={S(L, 0.018, 0.018)} /></mesh>);
  for (let i = 0; i <= n; i++) {
    const u = -L / 2 + (i * L) / n;
    parts.push(<mesh key={'post' + i} position={R(u, 0, E + RH / 2)} material={MAT.steel}><boxGeometry args={S(0.02, 0.02, RH)} /></mesh>);
  }
  // glass panels with the PSG mark in every other bay, behind the rails
  for (let i = 0; i < n; i += 2) {
    const u = -L / 2 + ((i + 0.5) * L) / n, pw = (L / n) * 0.92;
    parts.push(
      <mesh key={'glass' + i} position={R(u, sgn * -0.03, E + RH * 0.72)} rotation={horiz ? [Math.PI / 2, sgn > 0 ? Math.PI : 0, 0] : [Math.PI / 2, sgn > 0 ? Math.PI / 2 : -Math.PI / 2, 0]} renderOrder={3}>
        <planeGeometry args={[pw, pw * 0.25]} /><meshBasicMaterial map={tex} transparent opacity={0.85} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>,
    );
  }
  return <group raycast={noRay}>{parts}</group>;
}

// Campus entrance arch: a white portal beam on twin round pillars each side, a shallow dome
// with a brass finial on top, and the hospital name on both faces (blue letters on white).
let archTexCache = new Map();
function archTexture(name, sub) {
  const key = name + '|' + sub;
  if (archTexCache.has(key)) return archTexCache.get(key);
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#1f2f6b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 92px Inter, system-ui, sans-serif'; g.fillText(name, 512, 104);
  g.font = '700 52px Inter, system-ui, sans-serif'; g.fillText(sub, 512, 196);
  g.strokeStyle = '#1f2f6b'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(905, 88); g.lineTo(975, 128); g.lineTo(905, 168); g.lineTo(835, 128); g.closePath(); g.stroke();
  g.font = '800 30px Inter, system-ui, sans-serif'; g.fillText('PSG', 905, 130);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  archTexCache.set(key, t);
  return t;
}
function Arch({ o }) {
  const w = o.x1 - o.x0, d = o.y1 - o.y0, horiz = w >= d;         // the arch spans the long side
  const span = horiz ? w : d, cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  const H = 2.1, beamH = 0.62, beamD = Math.max(0.9, horiz ? d : w);
  const tex = useMemo(() => archTexture((o.meta?.title || 'PSG HOSPITALS').toUpperCase(), (o.meta?.subtitle || 'PSG IMSR').toUpperCase()), [o.meta?.title, o.meta?.subtitle]);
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
          <planeGeometry args={[signW, beamH * 0.86]} /><meshBasicMaterial map={tex} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

export default function Fixtures({ floor, kinds = ['wall', 'balcony'] }) {
  const here = outdoor.filter((o) => o.floor === floor && kinds.includes(o.kind));
  return here.map((o, i) => (o.kind === 'wall' ? <Wall key={i} o={o} /> : o.kind === 'balcony' ? <Balcony key={i} o={o} /> : <Arch key={i} o={o} />));
}
