// Outdoor life on the High tier: parked cars, scooters and ambulances in the admin's parking areas,
// an ambulance at the emergency portico, street lamps along roads and drives, garden benches, wheelchairs
// at the main portico (not in the cinematic look), and trees round the campus. Everything is placed from the admin data; nothing
// sits on a road, path or building because positions come from those same rectangles.
import React, { useMemo } from 'react';
import { outdoor, BOUNDS } from '../../data/floors.js';
import AssetInstances from './Instances.jsx';
import { CINEMATIC } from './look.js';

const face = (dx, dy) => Math.atan2(dx, -dy);
const r01 = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };

// Trees in a band outside the campus road (the same band the old low-poly trees used), plus palms.
export function treeItems() {
  const neem = [], palm = [], out = 7.2;
  const x0 = BOUNDS.minX - out, x1 = BOUNDS.maxX + out, y0 = BOUNDS.minY - out, y1 = BOUNDS.maxY + out;
  let i = 0;
  const put = (x, y) => { const k = i++; const s = 0.8 + r01(k * 3) * 0.45; (k % 4 === 3 ? palm : neem).push([x, y, 0, r01(k * 7) * 6.28, s]); };
  for (let x = x0; x <= x1; x += 2.6) { put(x + r01(i) * 0.8, y0 - r01(i + 1) * 1.4); put(x + r01(i + 2) * 0.8, y1 + r01(i + 3) * 1.4); }
  for (let y = y0 + 2.6; y <= y1 - 2.6; y += 2.6) { put(x0 - r01(i) * 1.4, y + r01(i + 1) * 0.8); put(x1 + r01(i + 2) * 1.4, y + r01(i + 3) * 0.8); }
  return { neem, palm };
}

export default function OutdoorModels({ floor, vehicles = [] }) {
  const items = useMemo(() => {
    const by = new Map();
    const add = (name, it) => { if (!by.has(name)) by.set(name, []); by.get(name).push(it); };
    for (const [name, x, y, rot, colour] of vehicles) add(name, [x, y, 0, rot, 1, colour]);
    for (const o of outdoor.filter((q) => q.floor === floor)) {
      const { x0, x1, y0, y1 } = o, w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (!(w > 0 && d > 0)) continue;
      if (o.kind === 'road' || o.kind === 'driveway') {
        // lamps every ~16 m on both kerbs, arms reaching over the road
        const horiz = w >= d, L = horiz ? w : d;
        for (let t = 1.5; t < L - 1; t += 6.5) for (const side of [-1, 1]) {
          const x = horiz ? x0 + t : side < 0 ? x0 - 0.35 : x1 + 0.35;
          const y = horiz ? (side < 0 ? y0 - 0.35 : y1 + 0.35) : y0 + t;
          add('prop_lamp_post', [x, y, 0, face(horiz ? 0 : -side, horiz ? -side : 0), 1]);
        }
      } else if (o.kind === 'lawn' && Math.max(w, d) > 3) {
        // a bench on each long side of a lawn, facing out towards the path
        const horiz = w >= d;
        for (const side of [-1, 1]) {
          const x = horiz ? cx : side < 0 ? x0 + 0.35 : x1 - 0.35, y = horiz ? (side < 0 ? y0 + 0.35 : y1 - 0.35) : cy;
          add('prop_bench_park', [x, y, 0, face(horiz ? 0 : side, horiz ? side : 0), 1]);
        }
      } else if (o.kind === 'portico' && /emergency/i.test(o.name || '') && !vehicles.some((v) => v[0] === 'veh_ambulance')) {
        const horiz = w >= d;
        add('veh_ambulance', [cx, cy, 0, horiz ? Math.PI / 2 : 0, Math.min(1, Math.max(w, d) / 2.3)]);
      } else if (CINEMATIC) {
        // no wheelchairs under the main portico: the way in stays clear
      } else if (o.kind === 'portico' && /main/i.test(o.name || '')) {
        for (let k = 0; k < 3; k++) add('prop_wheelchair', [x0 + 0.5 + k * 0.32, y1 - 0.45, 0, face(0, -1), 1]);
      }
    }
    const { neem, palm } = treeItems();
    by.set('prop_tree_neem', neem); by.set('prop_tree_coconut', palm);
    return by;
  }, [floor, vehicles]);
  return (
    <group>
      {[...items].map(([name, list]) => (
        <AssetInstances key={name} name={name} items={list} tint={name.startsWith('veh_')} ring={name.startsWith('prop_tree') || name === 'prop_lamp_post' ? Infinity : 90} />
      ))}
    </group>
  );
}
