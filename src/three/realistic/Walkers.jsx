// Ambient visitors and staff walking the corridors (High tier). They wander the routing graph's corridors,
// keep to one side, and swing legs and arms in the vertex shader (no skeleton, no CPU per vertex):
// legs are the model below the hip (0.86 m), arms the parts outside the shoulders. One instanced mesh per
// figure type; the CPU only moves one matrix per walker per frame.
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { walkwayGraph } from '../../utils/routing.js';
import { useAsset } from './models.js';

const TYPES = [['ppl_walker_01', 0.42], ['ppl_walker_02', 0.1], ['ppl_walker_03', 0.42]];
const M = 0.4;
const face = (dx, dy) => Math.atan2(dx, -dy);
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Z = new THREE.Vector3(0, 0, 1);
const clock = { value: 0 };

function walkMaterial(base, legAmp) {
  const m = base.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.uniforms.uLegAmp = { value: legAmp };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uLegAmp; attribute vec2 aWalk;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float hip = ${(0.86 * M).toFixed(4)}, sh = ${(1.42 * M).toFixed(4)};
        float ph = uTime * 5.6 * aWalk.y + aWalk.x;
        float sw = sin(ph), side = sign(position.x);
        if (position.z < hip) {
          float a = sw * uLegAmp * side, dz = transformed.z - hip, dy = transformed.y;
          transformed.y = dy * cos(a) - dz * sin(a); transformed.z = hip + dy * sin(a) + dz * cos(a);
        } else if (abs(position.x) > ${(0.19 * M).toFixed(4)} && position.z > ${(0.74 * M).toFixed(4)} && position.z < ${(1.45 * M).toFixed(4)}) {
          float a = -sw * 0.32 * side, dz = transformed.z - sh, dy = transformed.y;
          transformed.y = dy * cos(a) - dz * sin(a); transformed.z = sh + dy * sin(a) + dz * cos(a);
        }
        transformed.z += abs(cos(ph)) * 0.004;
      }`);
  };
  m.customProgramCacheKey = () => 'ns-walk-' + legAmp;
  return m;
}

function WalkerType({ name, legAmp, walkers }) {
  const parts = useAsset(name);
  const ref = useRef([]);
  const built = useMemo(() => {
    if (!parts) return null;
    return parts.map((p) => {
      const g = p.geometry.clone();
      const a = new Float32Array(walkers.length * 2);
      walkers.forEach((w, i) => { a[i * 2] = w.phase; a[i * 2 + 1] = w.speed / 0.52; });
      g.setAttribute('aWalk', new THREE.InstancedBufferAttribute(a, 2));
      return { geometry: g, material: walkMaterial(p.material, legAmp) };
    });
  }, [parts, walkers, legAmp]);
  useEffect(() => () => { if (built) for (const b of built) { b.geometry.dispose(); b.material.dispose(); } }, [built]);
  useFrame(() => {
    for (const mesh of ref.current) {
      if (!mesh) continue;
      walkers.forEach((w, i) => mesh.setMatrixAt(i, m4.compose(pv.set(w.x, w.y, 0), q.setFromAxisAngle(Z, w.rot), one)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  });
  if (!built || !walkers.length) return null;
  return built.map((b, i) => (
    <instancedMesh key={i} ref={(el) => { ref.current[i] = el; }} args={[b.geometry, b.material, walkers.length]} raycast={() => null} frustumCulled />
  ));
}

export default function Walkers({ floor, count = 16, avoid = null }) {
  const graph = useMemo(() => walkwayGraph(floor), [floor]);
  const walkers = useMemo(() => {
    const ids = [...graph.nodes.keys()].filter((k) => (graph.adj.get(k) || []).length);
    if (ids.length < 2) return [];
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    return Array.from({ length: count }, (_, i) => {
      const u = ids[Math.floor(rnd() * ids.length)], nb = graph.adj.get(u), v = nb[Math.floor(rnd() * nb.length)][0];
      return { type: i % TYPES.length, u, v, t: rnd(), speed: 0.46 + rnd() * 0.1, lane: (rnd() < 0.5 ? -1 : 1) * (0.18 + rnd() * 0.1), phase: rnd() * 6.28, x: 0, y: 0, rot: 0 };
    });
  }, [graph, count]);
  const byType = useMemo(() => TYPES.map((_, k) => walkers.filter((w) => w.type === k)), [walkers]);
  useFrame((_, dt) => {
    clock.value += dt;
    const step = Math.min(dt, 0.1);
    for (const w of walkers) {
      let a = graph.nodes.get(w.u), b = graph.nodes.get(w.v);
      let L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01;
      w.t += (w.speed * step) / L;
      while (w.t >= 1) {
        // at a junction: carry on to a neighbour other than the one we came from (turn back at dead ends)
        const nb = (graph.adj.get(w.v) || []).map(([n]) => n).filter((n) => n !== w.u);
        const next = nb.length ? nb[Math.floor(Math.random() * nb.length)] : w.u;
        w.u = w.v; w.v = next; w.t -= 1;
        a = graph.nodes.get(w.u); b = graph.nodes.get(w.v); L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01;
      }
      const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
      w.x = a[0] + (b[0] - a[0]) * w.t + dy * w.lane;
      w.y = a[1] + (b[1] - a[1]) * w.t - dx * w.lane;
      w.rot = face(dx, dy);
      if (avoid && Math.hypot(w.x - avoid[0], w.y - avoid[1]) < 1.2) w.x = 1e5;   // never stand in the guide's spot
    }
  });
  return <group>{TYPES.map(([name, amp], k) => <WalkerType key={name} name={name} legAmp={amp} walkers={byType[k]} />)}</group>;
}
