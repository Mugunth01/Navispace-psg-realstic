// Outdoor view: the hospital seen from outside, modelled on the PSG Hospitals campus photo —
// a silver-clad front block with dark ribbon windows and the PSG HOSPITALS sign over the main
// entrance, the long tan-brick blocks with punched windows behind, flat roofs with plant rooms,
// water tanks and solar panels, and trees round the site (outside the building only).
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { REALISTIC, CINEMATIC } from './realistic/look.js';
import { perimeter, onLine } from './cinematic/perimeter.js';
import { CEIL_H, halls } from './cinematic/walls.js';
import { tex } from './realistic/surfaces.js';
import { useTier } from './realistic/tier.js';
import FacadeWindows from './realistic/FacadeWindows.jsx';
import { EntranceCanopies } from './cinematic/Entrances.jsx';
import { plates, footprint, BOUNDS, blocks, outdoor } from '../data/floors.js';

export const STOREY_H = 1.4;     // 3.5 m
const STOREYS = 4;

function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// One repeat = one bay (1.6 units wide) by one storey.
// Cinematic look: sandstone-peach panels with a dark window in a silver frame (the long PSG wings).
const sandTex = () => canvasTex(256, 224, (g, W, H) => {
  g.fillStyle = '#e0b58a'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(110,70,40,.35)'; g.lineWidth = 2;
  for (const y of [0, 112]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  for (const x of [0, 128]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  const wx = 70, wy = 50, ww = 116, wh = 112;
  g.fillStyle = '#c9ced4'; g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
  const grd = g.createLinearGradient(wx, wy, wx + ww, wy + wh); grd.addColorStop(0, '#30465e'); grd.addColorStop(1, '#1d2a38');
  g.fillStyle = grd; g.fillRect(wx, wy, ww, wh);
  g.fillStyle = 'rgba(255,220,180,.16)'; g.fillRect(wx, wy, ww * 0.4, wh);
  g.fillStyle = '#c9ced4'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh); g.fillRect(wx, wy + wh * 0.42, ww, 4);
});
const brickTex = () => (CINEMATIC ? sandTex() : canvasTex(256, 224, (g, W, H) => {
  g.fillStyle = '#d8a27a'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(120,70,40,.18)'; g.lineWidth = 2;
  for (let y = 0; y < H; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); for (let x = (y / 14) % 2 ? 0 : 20; x < W; x += 40) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 14); g.stroke(); } }
  // punched window with white frame and a sill
  const wx = 78, wy = 54, ww = 100, wh = 104;
  g.fillStyle = '#f2efe8'; g.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
  g.fillStyle = '#3c4a58'; g.fillRect(wx, wy, ww, wh);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(wx, wy, ww * 0.45, wh);
  g.fillStyle = '#f2efe8'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(wx, wy + wh * 0.4, ww, 5);
  g.fillStyle = '#e9e4da'; g.fillRect(wx - 14, wy + wh + 8, ww + 28, 8);
}));
// The front (portico) block: a dark grey glass curtain wall with slim mullions and floor bands.
// Cinematic look: the Super Speciality front as in the photos: blue glass with silver floor bands.
const blueCladTex = () => canvasTex(256, 224, (g, W, H) => {
  const grd = g.createLinearGradient(0, 0, W * 0.6, H); grd.addColorStop(0, '#4f86c4'); grd.addColorStop(0.55, '#2f5f9a'); grd.addColorStop(1, '#3d74b3');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,214,170,.16)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.45, 0); g.lineTo(W * 0.15, H); g.lineTo(0, H); g.fill();
  g.fillStyle = '#dfe4ea';
  for (let x = 0; x <= W; x += 64) g.fillRect(x - 2, 0, 4, H);            // mullions
  g.fillRect(0, 0, W, 10); g.fillRect(0, H - 26, W, 26);                    // silver floor band
  g.fillStyle = '#aeb6c0'; g.fillRect(0, H - 26, W, 3);
});
const cladTex = () => (CINEMATIC ? blueCladTex() : canvasTex(256, 224, (g, W, H) => {
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#4b5560'); grd.addColorStop(0.55, '#323a43'); grd.addColorStop(1, '#3e4751');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(190,210,225,.10)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.5, 0); g.lineTo(W * 0.2, H); g.lineTo(0, H); g.fill();   // sky reflection
  g.fillStyle = '#1e242b';
  for (let x = 0; x <= W; x += 64) g.fillRect(x - 2, 0, 4, H);          // mullions
  g.fillRect(0, 0, W, 6); g.fillRect(0, H - 14, W, 14);                  // floor band
}));

// Pick the plate nearest the main portico as the silver "front block".
function isFrontBlock(p) { return /main block/i.test(p.name || ''); }

// The building block a plate belongs to (its centre inside the block's outline).
const blockOf = (p) => blocks.find((b) => { const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2; return cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1; }) || null;

// Cinematic look: where the wall is glass (every entrance, the fronts onto porticos; cinematic/perimeter.js)
// the shell leaves the storey open for the glass bay (cinematic/Entrances.jsx) and carries on above it in
// the blue glass cladding, so every entrance reads as a glass front from outside, the same bay as inside.
function buildShell(floor, route = null) {
  // Every wing of a block is the same height and the wings are closed up (a hair wider), so the
  // block reads as ONE building with courtyards, not a row of separate boxes.
  const G = 0.12;
  const list = (CINEMATIC ? footprint(floor) : plates.filter((p) => p.floor === floor)).filter((p) => (p.x1 - p.x0) > 0.4 && (p.y1 - p.y0) > 0.4)
    .map((p) => ({ ...p, x0: p.x0 - G, x1: p.x1 + G, y0: p.y0 - G, y1: p.y1 + G }));
  const brick = { pos: [], uv: [], nor: [] }, clad = { pos: [], uv: [], nor: [] }, roof = { pos: [], nor: [] }, runs = [];
  const BAY = 1.6;
  const per = CINEMATIC ? perimeter(floor, route) : null;          // the indoor walls' runs: their glass is the shell's glass
  const hs = CINEMATIC ? halls(floor) : [];
  const topAt = (x, y) => { const q = hs.find((k) => x >= k.x0 - 0.3 && x <= k.x1 + 0.3 && y >= k.y0 - 0.3 && y <= k.y1 + 0.3); return q ? q.elev + CEIL_H : CEIL_H; };
  // The front (silver / blue glass) block's skin also covers the bits of other wings that reach its front
  // line (the central spine at the main entrance stands 25 cm proud of it): one front, one material.
  const fronts = list.filter(isFrontBlock);
  const nearFront = (x, y) => fronts.some((f) => x > f.x0 - 0.6 && x < f.x1 + 0.6 && y > f.y0 - 0.6 && y < f.y1 + 0.6);
  const H = (p) => (blockOf(p)?.storeys || STOREYS) * STOREY_H;
  const inside = (x, y, self) => list.some((q) => q !== self && x > q.x0 + 0.02 && x < q.x1 - 0.02 && y > q.y0 + 0.02 && y < q.y1 - 0.02 && H(q) >= H(self) - 0.01);
  for (const p of list) {
    const own = isFrontBlock(p) ? clad : brick, h = H(p);
    // four walls; a wall is skipped where it is buried inside a neighbouring block
    const walls = [
      [[p.x0, p.y0], [p.x1, p.y0], [0, -1]], [[p.x1, p.y1], [p.x0, p.y1], [0, 1]],
      [[p.x0, p.y1], [p.x0, p.y0], [-1, 0]], [[p.x1, p.y0], [p.x1, p.y1], [1, 0]],
    ];
    for (const [a, c, n] of walls) {
      // a wall is drawn only where it is on the outside: pieces buried in a neighbouring wing are left out
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]), steps = Math.max(1, Math.ceil(L / 0.4)), v1 = h / STOREY_H;
      const at = (t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
      let run = null;
      const quad = (buf, A, Cc, z0, z1, ua, uc) => {
        const P = [[A[0], A[1], z0], [Cc[0], Cc[1], z0], [Cc[0], Cc[1], z1], [A[0], A[1], z1]], U = [[ua, z0 / STOREY_H], [uc, z0 / STOREY_H], [uc, z1 / STOREY_H], [ua, z1 / STOREY_H]];
        for (const k of [0, 1, 2, 0, 2, 3]) { buf.pos.push(...P[k]); buf.uv.push(...U[k]); buf.nor.push(n[0], n[1], 0); }
      };
      const flush = (t1) => {
        if (run == null) return;
        const A = at(run), Cc = at(t1), u0 = (run * L) / BAY;
        const len = (t1 - run) * L, mid = at((run + t1) / 2);
        const b = own === brick && nearFront(mid[0], mid[1]) ? clad : own;
        // Cinematic look: the glass stretches of the indoor walls on this line (entrances, portico fronts)
        const zones = per ? onLine(per, A, Cc, n, 'glass') : [];
        const P = (s) => [A[0] + ((Cc[0] - A[0]) * s) / len, A[1] + ((Cc[1] - A[1]) * s) / len], U = (s) => u0 + s / BAY;
        let s0 = 0;
        for (const [g0, g1] of zones) {
          if (g0 - s0 > 0.01) quad(b, P(s0), P(g0), 0, h, U(s0), U(g0));
          const m = P((g0 + g1) / 2), top = Math.min(h, topAt(m[0], m[1]));
          if (h - top > 0.01) quad(clad, P(g0), P(g1), top, h, U(g0), U(g1));     // blue glass above the glass bay
          s0 = g1;
        }
        if (len - s0 > 0.01) quad(b, P(s0), P(len), 0, h, U(s0), U(len));
        if (b === brick) runs.push({ a: A, c: Cc, n, h, glass: zones });   // brick walls get kit windows on the High tier (none over the glass)
        run = null;
      };
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps, m = at((i + 0.5) / steps);
        const buried = inside(m[0] + n[0] * 0.05, m[1] + n[1] * 0.05, p);
        if (buried) flush(t0); else if (run == null) run = t0;
      }
      flush(1);
    }
    const R = [[p.x0, p.y0, h], [p.x1, p.y0, h], [p.x1, p.y1, h], [p.x0, p.y1, h]];
    for (const k of [0, 1, 2, 0, 2, 3]) { roof.pos.push(...R[k]); roof.nor.push(0, 0, 1); }
  }
  const geo = (b, uv = true) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    return g;
  };
  // Rooftop plant: on the larger roofs, AHU boxes, a pair of water tanks and a solar array.
  const props = [];
  const big = [...list].sort((a, c) => (c.x1 - c.x0) * (c.y1 - c.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 6);
  big.forEach((p, i) => {
    const h = H(p), cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2, w = p.x1 - p.x0, d = p.y1 - p.y0;
    if (i % 3 === 0) props.push({ t: 'ahu', x: cx - w * 0.25, y: cy, z: h, w: Math.min(2.2, w * 0.25), d: Math.min(1.4, d * 0.4) });
    if (i % 3 === 1) { props.push({ t: 'tank', x: cx + w * 0.3, y: cy + d * 0.15, z: h }); props.push({ t: 'tank', x: cx + w * 0.3 + 0.9, y: cy + d * 0.15, z: h }); }
    if (w > 6 && d > 3) props.push({ t: 'solar', x: cx + w * 0.05, y: cy - d * 0.15, z: h, w: Math.min(6, w * 0.4), d: Math.min(2.4, d * 0.35) });
  });
  const front0 = list.filter(isFrontBlock).sort((a, c) => a.y0 - c.y0)[0] || null;
  // with a main portico in front, the sign goes on the portico's (upper-floor) front face
  const por = outdoor.find((o) => o.floor === floor && o.kind === 'portico' && /main/i.test(o.name || ''));
  const front = front0 && por ? { ...front0, x0: por.x0, x1: por.x1, y0: por.y0 - 0.02 } : front0;
  // Name board for every block: on its front (silver) block if it has one, else on its southmost wall.
  const names = blocks.map((b) => {
    const own = list.filter((p) => blockOf(p) === b);
    if (!own.length) return null;
    const face0 = own.find(isFrontBlock) || [...own].sort((a, c) => a.y0 - c.y0)[0];
    const face = isFrontBlock(face0) && front ? front : face0;
    const top = Math.max(...own.map(H));
    return { id: b.id, name: b.name, x: (face.x0 + face.x1) / 2, y: face.y0, h: H(face), w: face.x1 - face.x0, front: isFrontBlock(face),
      cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, top };
  }).filter(Boolean);
  return { brick: geo(brick), clad: geo(clad), roof: geo(roof, false), props, front, names, runs, H: front ? H(front) : STOREYS * STOREY_H };
}

function boardTex(text) {
  return canvasTex(1024, 128, (g, W, H) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d4f91'; g.font = '800 72px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2 + 3, W - 40);
  });
}
// Floating label above a block in the outdoor overview (always faces the camera).
function tagTex(text) {
  return canvasTex(768, 128, (g, W, H) => {
    g.fillStyle = 'rgba(20,33,61,.88)'; const r = 56; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, r); g.fill();
    g.fillStyle = '#fff'; g.font = '700 58px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2 + 3, W - 60);
  });
}
function BlockName({ n, tag = true }) {
  const tex = useMemo(() => ({ board: boardTex(n.name.toUpperCase()), tag: tagTex(n.name) }), [n.name]);
  useEffect(() => () => { tex.board.dispose(); tex.tag.dispose(); }, [tex]);
  const bw = Math.min(9, n.w * 0.7);
  return (
    <group>
      <mesh position={[n.x, n.y - 0.04, n.h - (n.front ? 1.45 : 0.6)]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[bw, bw * 128 / 1024]} /><meshBasicMaterial map={tex.board} toneMapped={false} />
      </mesh>
      {tag && <sprite position={[n.cx, n.cy, n.top + 2.2]} scale={[12, 2, 1]}><spriteMaterial map={tex.tag} depthTest={false} toneMapped={false} /></sprite>}
    </group>
  );
}

function signTex(text) {
  return canvasTex(1024, 160, (g, W, H) => {
    g.fillStyle = '#1d4f91'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#d92b2b'; g.fillRect(28, 30, 100, 100); g.fillStyle = '#fff'; g.fillRect(68, 42, 20, 76); g.fillRect(40, 70, 76, 20);
    g.fillStyle = '#fff'; g.font = '800 92px Inter, system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(text, 160, H / 2 + 4, W - 190);
  });
}

// The main entrance portico as it really is (site photo, Dec 2026): a double-height covered
// forecourt under the front block. Square dark pillars on the open side, a coffered ceiling with
// down-lights and a light granite floor with warm bands; the upper floors carry on above. The glass
// curtain wall at the back is the building's front (cinematic/Entrances.jsx), with the lobby and its
// first-floor gallery seen through it.
function cofferTex() {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#efe7dd'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#c9a79a'; g.fillRect(0, 0, W, 26); g.fillRect(0, 0, 26, H);       // beams
    g.fillStyle = '#e2d3c8'; g.fillRect(40, 40, W - 54, H - 54);
    g.fillStyle = '#fff8e0'; g.beginPath(); g.arc(W / 2 + 6, H / 2 + 6, 14, 0, Math.PI * 2); g.fill();
  });
}
function graniteTex() {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#d6d4cf'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${90 + (i % 7) * 12},${90 + (i % 5) * 10},${95 + (i % 3) * 10},.18)`; g.fillRect((i * 97) % W, (i * 57) % H, 2, 2); }
    g.strokeStyle = 'rgba(120,120,120,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, W, H);
  });
}
function MainPortico({ o, H, mats }) {
  // which edge touches the building (the back of the portico)
  const onB = (x, y) => plates.some((p) => p.floor === o.floor && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
  const back = onB((o.x0 + o.x1) / 2, o.y1 + 0.3) ? 'N' : onB((o.x0 + o.x1) / 2, o.y0 - 0.3) ? 'S' : onB(o.x0 - 0.3, (o.y0 + o.y1) / 2) ? 'W' : 'E';
  // Only the part outside the building is the forecourt: the admin's portico runs a little way into the
  // floor plate, and the building's front (its glass, cinematic/Entrances.jsx) stands on the plate edge.
  const own = plates.filter((p) => p.floor === o.floor && p.x1 > o.x0 && p.x0 < o.x1 && p.y1 > o.y0 && p.y0 < o.y1);
  let { x0, x1, y0, y1 } = o;
  if (own.length) {
    if (back === 'N') y1 = Math.min(y1, ...own.map((p) => p.y0)) - 0.12;
    if (back === 'S') y0 = Math.max(y0, ...own.map((p) => p.y1)) + 0.12;
    if (back === 'E') x1 = Math.min(x1, ...own.map((p) => p.x0)) - 0.12;
    if (back === 'W') x0 = Math.max(x0, ...own.map((p) => p.x1)) + 0.12;
  }
  const w = Math.max(0.2, x1 - x0), d = Math.max(0.2, y1 - y0);
  const PH = Math.min(H - 0.4, STOREY_H * 2);
  const tex = useMemo(() => {
    const c = cofferTex(); c.repeat.set(w / 1.1, d / 1.1);
    const g = graniteTex(); g.repeat.set(w / 1.6, d / 1.6);
    return { c, g };
  }, [w, d]);
  useEffect(() => () => { tex.c.dispose(); tex.g.dispose(); }, [tex]);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const horizBack = back === 'N' || back === 'S';
  const frontY = back === 'N' ? y0 : y1, frontX = back === 'E' ? x0 : x1;
  const pillars = [];
  const n = Math.max(2, Math.round((horizBack ? w : d) / 2.6));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = horizBack ? x0 + t * w : frontX, py = horizBack ? frontY : y0 + t * d;
    pillars.push(<mesh key={'p' + i} position={[px, py, PH / 2]} material={PORT.pillar} castShadow><boxGeometry args={[0.36, 0.36, PH]} /></mesh>);
  }
  return (
    <group raycast={() => null}>
      <mesh position={[cx, cy, 0.012]}><planeGeometry args={[w, d]} /><meshStandardMaterial map={tex.g} roughness={0.25} metalness={0.05} /></mesh>
      {[0.3, 0.62].map((f, i) => (
        <mesh key={'band' + i} position={horizBack ? [cx, y0 + d * f, 0.016] : [x0 + w * f, cy, 0.016]}><planeGeometry args={horizBack ? [w, 0.12] : [0.12, d]} /><meshStandardMaterial color="#c79a5e" roughness={0.4} /></mesh>
      ))}
      {pillars}
      {/* upper floors over the forecourt, with the coffered ceiling underneath */}
      <mesh position={[cx, cy, (PH + H - 0.03) / 2]} material={mats.clad} castShadow><boxGeometry args={[w, d, H - 0.03 - PH]} /></mesh>
      <mesh position={[cx, cy, PH - 0.005]} rotation={[Math.PI, 0, 0]}><planeGeometry args={[w, d]} /><meshStandardMaterial map={tex.c} roughness={0.8} /></mesh>
    </group>
  );
}
const PORT = {
  pillar: new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.4, metalness: 0.35 }),
};

// Simple, cheap trees: a trunk and two stacked crowns, as instanced meshes.
function Trees({ pts }) {
  const { trunk, crown, crown2 } = useMemo(() => {
    const dummy = new THREE.Object3D();
    const mk = (geo, mat, f) => { const m = new THREE.InstancedMesh(geo, mat, pts.length); pts.forEach((p, i) => { f(dummy, p); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }); m.castShadow = true; return m; };
    return {
      trunk: mk(new THREE.CylinderGeometry(0.08, 0.11, 1, 6), new THREE.MeshStandardMaterial({ color: '#6b4a2f' }), (o, p) => { o.position.set(p[0], p[1], 0.5 * p[2]); o.rotation.set(Math.PI / 2, 0, 0); o.scale.set(1, p[2], 1); }),
      crown: mk(new THREE.IcosahedronGeometry(0.75, 0), new THREE.MeshStandardMaterial({ color: '#3f7f3a', roughness: 0.9, flatShading: true }), (o, p) => { o.position.set(p[0], p[1], p[2] * 1.05); o.rotation.set(0, 0, p[0]); o.scale.setScalar(p[2] * 0.9); }),
      crown2: mk(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ color: '#56984a', roughness: 0.9, flatShading: true }), (o, p) => { o.position.set(p[0] + 0.2, p[1] - 0.15, p[2] * 1.45); o.scale.setScalar(p[2] * 0.85); }),
    };
  }, [pts]);
  useEffect(() => () => { for (const m of [trunk, crown, crown2]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); } }, [trunk, crown, crown2]);
  return <group><primitive object={trunk} /><primitive object={crown} /><primitive object={crown2} /></group>;
}

// Trees in a band outside the campus road, plus a few along the drive — never inside the building.
function treePoints() {
  const pts = [], out = 7.2, r = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const x0 = BOUNDS.minX - out, x1 = BOUNDS.maxX + out, y0 = BOUNDS.minY - out, y1 = BOUNDS.maxY + out;
  let i = 0;
  for (let x = x0; x <= x1; x += 2.4) { pts.push([x + r(i++) * 0.8, y0 - r(i++) * 1.2, 1.4 + r(i++) * 0.9]); pts.push([x + r(i++) * 0.8, y1 + r(i++) * 1.2, 1.4 + r(i++) * 0.9]); }
  for (let y = y0 + 2.4; y <= y1 - 2.4; y += 2.4) { pts.push([x0 - r(i++) * 1.2, y + r(i++) * 0.8, 1.4 + r(i++) * 0.9]); pts.push([x1 + r(i++) * 1.2, y + r(i++) * 0.8, 1.4 + r(i++) * 0.9]); }
  return pts;
}

// tags: the floating block names over the roofs (campus overview only: at eye level they would show
// through every wall).
export default function Exterior({ floor, hospitalName = 'PSG Hospitals', route = null, tags = true }) {
  const shell = useMemo(() => buildShell(floor, CINEMATIC ? route : null), [floor, route]);
  const tier = useTier();
  const real = REALISTIC && tier === 'high';
  const mats = useMemo(() => {
    // Realistic look: real brick (the windows are kit models placed along the walls); else the painted texture.
    const b = real ? (() => { const t = tex(CINEMATIC ? 'sandstone' : 'brick').clone(); t.repeat.set(4 / 6, 1); t.needsUpdate = true; return t; })() : brickTex(), c = cladTex();
    return {
      brick: new THREE.MeshStandardMaterial({ map: b, roughness: 0.85 }),
      clad: new THREE.MeshStandardMaterial({ map: c, roughness: CINEMATIC ? 0.08 : 0.12, metalness: CINEMATIC ? 0.35 : 0.55 }),
      roof: new THREE.MeshStandardMaterial({ color: '#bdb6aa', roughness: 0.95 }),
      ahu: new THREE.MeshStandardMaterial({ color: '#d9dcdf', roughness: 0.6 }),
      tank: new THREE.MeshStandardMaterial({ color: '#7fb6d9', roughness: 0.5 }),
      solar: new THREE.MeshStandardMaterial({ color: '#23314a', roughness: 0.3, metalness: 0.4 }),
    };
  }, [real]);
  useEffect(() => () => { for (const m of Object.values(mats)) { m.map?.dispose(); m.dispose(); } }, [mats]);
  useEffect(() => () => { shell.brick.dispose(); shell.clad.dispose(); shell.roof.dispose(); }, [shell]);
  const brand = (hospitalName.split(/\s[–-]\s/)[0] || hospitalName).toUpperCase();
  const sign = useMemo(() => signTex(brand), [brand]);
  useEffect(() => () => sign.dispose(), [sign]);
  const trees = useMemo(treePoints, []);
  const f = shell.front;
  return (
    <group>
      <mesh geometry={shell.brick} material={mats.brick} castShadow receiveShadow />
      <mesh geometry={shell.clad} material={mats.clad} castShadow receiveShadow />
      <mesh geometry={shell.roof} material={mats.roof} receiveShadow />
      {shell.props.map((p, i) => p.t === 'ahu' ? (
        <mesh key={i} position={[p.x, p.y, p.z + 0.35]} material={mats.ahu} castShadow><boxGeometry args={[p.w, p.d, 0.7]} /></mesh>
      ) : p.t === 'tank' ? (
        <mesh key={i} position={[p.x, p.y, p.z + 0.4]} rotation={[Math.PI / 2, 0, 0]} material={mats.tank} castShadow><cylinderGeometry args={[0.38, 0.38, 0.8, 16]} /></mesh>
      ) : (
        <group key={i}>{Array.from({ length: Math.max(1, Math.floor(p.w / 1.1)) }, (_, k) => (
          <mesh key={k} position={[p.x - p.w / 2 + 0.55 + k * 1.1, p.y, p.z + 0.25]} rotation={[0.35, 0, 0]} material={mats.solar}><boxGeometry args={[1.0, p.d, 0.04]} /></mesh>
        ))}</group>
      ))}
      {f && (
        <mesh position={[(f.x0 + f.x1) / 2, f.y0 - 0.03, shell.H - 0.55]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[Math.min(8, (f.x1 - f.x0) * 0.6), Math.min(8, (f.x1 - f.x0) * 0.6) * 160 / 1024]} />
          <meshBasicMaterial map={sign} toneMapped={false} />
        </mesh>
      )}
      {shell.names.map((n) => <BlockName key={n.id} n={n} tag={tags} />)}
      {CINEMATIC && <EntranceCanopies floor={floor} route={route} />}
      {outdoor.filter((o) => o.floor === floor && o.kind === 'portico' && /main/i.test(o.name || '')).map((o, i) => <MainPortico key={i} o={o} H={shell.H} mats={mats} />)}
      {real ? <FacadeWindows runs={shell.runs} storeyH={STOREY_H} /> : <Trees pts={trees} />}{/* High tier: real trees come with the outdoor models */}
    </group>
  );
}
