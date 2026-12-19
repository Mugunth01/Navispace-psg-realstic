// Auto-furnishing with the real models (docs/02 §3.2): the same room types as the box furniture in
// HospitalRooms.jsx (picked from the room's name), but each piece is a Sculta model at true size.
// Output: Map<assetName, items[]> with items [x, y, z, rotZ, scale] in map units, ready for <AssetInstances>.
// The routing aisles are kept clear exactly as before, so a route never runs over furniture.
import { doorSide, aisleLines, FURN, AISLE, segDist } from '../HospitalRooms.jsx';

const M = 0.4;                         // metres -> map units
// Rotation that turns a model's front (local -Y) towards the direction (dx, dy).
const face = (dx, dy) => Math.atan2(dx, -dy);

// Footprint radius (units) of each model, for the aisle test.
const RADIUS = {
  prop_chair_row3: 0.36, prop_chair_waiting: 0.11, prop_table_cafe: 0.17, prop_counter_section: 0.22, ppl_staff_seated: 0.1,
  prop_monitor: 0.08, prop_shelf_pharmacy: 0.22, prop_bed_hospital: 0.44, prop_scanner_ct: 0.55, prop_lab_bench: 0.38,
  prop_desk_office: 0.27, prop_chair_office: 0.12, prop_couch_exam: 0.38, prop_plant_pot: 0.12, ppl_walker_02: 0.08,
  lm_reception_desk: 0, prop_trolley: 0.14, prop_wheelchair: 0.17,
};

// opts.only: the room types to furnish (all when absent); opts.people: false leaves out the staff figures.
export function furnishRooms(rooms, segs = [], opts = {}) {
  const out = new Map();
  const lines = segs.length ? aisleLines(rooms, segs) : [];
  const add = (name, x, y, z, rot, s = 1, check = true) => {
    if (opts.people === false && name.startsWith('ppl_')) return;
    const r = (RADIUS[name] ?? 0.2) * s;
    if (check && lines.some((l) => segDist([x, y], l) < AISLE * 0.8 + r)) return;
    if (!out.has(name)) out.set(name, []);
    out.get(name).push([x, y, z, rot, s]);
  };
  for (const r of rooms) {
    const d = r.d;
    if (d.decor || !d.door) continue;
    if (r.booths) {
      // Billing counters (cinematic look): at every window of each counter, a monitor on the counter
      // facing the cashier's chair behind it.
      if (opts.only && !opts.only.has('billing')) continue;
      for (const q of r.booths) {
        const horiz = q.side === 'S' || q.side === 'N', L = horiz ? q.x1 - q.x0 : q.y1 - q.y0;
        const out_ = { S: [0, -1], N: [0, 1], W: [-1, 0], E: [1, 0] }[q.side];
        const front = { S: q.y0, N: q.y1, W: q.x0, E: q.x1 }[q.side], nb = Math.max(1, Math.round(L / 0.62));
        for (let i = 0; i < nb; i++) {
          const t = (horiz ? q.x0 : q.y0) + (i + 0.5) * (L / nb);
          const at = (inward) => (horiz ? [t, front - out_[1] * inward] : [front - out_[0] * inward, t]);
          const [mx, my] = at(0.16), [cx, cy] = at(0.5);
          add('prop_monitor', mx, my, 0.44, face(-out_[0], -out_[1]), 1, false);
          add('prop_chair_office', cx, cy, 0, face(out_[0], out_[1]), 1, false);
        }
      }
      continue;
    }
    const type = FURN.find(([, re]) => re.test(d.name || ''))?.[0];
    if (!type || (opts.only && !opts.only.has(type))) continue;
    const ds = doorSide({ ...r, door: d.door });
    if (!ds) continue;
    const horiz = ds.side === 'S' || ds.side === 'N';
    const W = (horiz ? r.x1 - r.x0 : r.y1 - r.y0) - 0.3, D = (horiz ? r.y1 - r.y0 : r.x1 - r.x0) - 0.3;
    if (W < 0.9 || D < 0.9) continue;
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    const f = { S: [0, -1], N: [0, 1], W: [-1, 0], E: [1, 0] }[ds.side], rt = [f[1], -f[0]];
    // a: across the room; b: from the back wall (0) towards the door (D)
    const at = (a, b) => { const bb = b - D / 2; return [cx + rt[0] * a + f[0] * bb, cy + rt[1] * a + f[1] * bb]; };
    const toDoor = face(f[0], f[1]), toBack = face(-f[0], -f[1]);
    const put = (name, a, b, rot, z = 0, s = 1, check = true) => { const [x, y] = at(a, b); add(name, x, y, z, rot, s, check); };
    const doorA = (ds.t - (horiz ? cx : cy)) * (horiz ? rt[0] : rt[1]);
    const n = (len, step) => Math.max(1, Math.floor(len / step));
    // A counter of 1 m sections facing the door, staff seated behind, monitors on top, queue seating in front.
    const counter = (L, bc, seats = true) => {
      const k = Math.max(1, Math.round(L / M));
      for (let i = 0; i < k; i++) put('prop_counter_section', -L / 2 + (i + 0.5) * (L / k), bc, toDoor, 0, (L / k) / M);
      for (let i = 0, m = n(L, 0.7); i < m; i++) {
        const a = -L / 2 + (i + 0.5) * (L / m);
        put('ppl_staff_seated', a, bc - 0.32, toDoor);
        put('prop_monitor', a, bc - 0.04, toBack, 1.05 * M, 1, false);
      }
      if (seats) for (let b = bc + 0.55; b < D - 0.35; b += 0.62) for (let i = 0, m = n(L, 0.72); i < m; i++) {
        const a = -L / 2 + (i + 0.5) * (L / m);
        if (Math.abs(a - doorA) < 0.5 && b > D - 0.7) continue;
        put('prop_chair_row3', a, b, toBack);
      }
    };
    switch (type) {
      case 'mainrec': {
        // The main hall's reception: the reception landmark, scaled to the room, with two receptionists.
        const s = Math.min(1, W / (5.4 * M), D / (2.8 * M));
        put('lm_reception_desk', 0, D / 2, toDoor, 0, s, false);
        for (const a of [-0.45, 0.45]) put('ppl_walker_02', a * s, D / 2 - 0.05 * s, toDoor, 0, 1, false);
        break;
      }
      case 'counter': counter(Math.min(W * 0.75, 2.4), D * 0.55); break;
      case 'pharmacy': {
        counter(Math.min(W * 0.8, 2.6), D * 0.6);
        for (let i = 0, k = n(W, M * 1.05); i < k; i++) put('prop_shelf_pharmacy', -W / 2 + (i + 0.5) * (W / k), 0.1, toDoor, 0, 1, false);
        break;
      }
      case 'waiting': {
        const cols = n(W - 0.2, 0.72), rows = Math.max(1, Math.min(4, Math.floor((D * 0.8) / 0.62)));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const a = -W / 2 + 0.1 + (i + 0.5) * ((W - 0.2) / cols), b = 0.32 + j * 0.62;
          if (Math.abs(a - doorA) < 0.55 && b > D - 0.75) continue;
          put('prop_chair_row3', a, b, toDoor);
        }
        put('prop_plant_pot', -W / 2 + 0.12, 0.12, 0, 0, 1, false); put('prop_plant_pot', W / 2 - 0.12, 0.12, 0, 0, 1, false);
        break;
      }
      case 'dining': {
        for (let j = 0, rows = Math.max(1, Math.floor((D - 0.3) / 0.8)); j < rows; j++) for (let i = 0, cols = n(W - 0.2, 0.8); i < cols; i++) {
          const a = -W / 2 + 0.1 + (i + 0.5) * ((W - 0.2) / cols), b = 0.45 + j * 0.8;
          put('prop_table_cafe', a, b, 0);
          put('prop_chair_waiting', a, b - 0.25, toDoor); put('prop_chair_waiting', a, b + 0.25, toBack);
        }
        break;
      }
      case 'beds': {
        const k = Math.max(1, Math.min(6, Math.floor(W / 0.6)));
        for (let i = 0; i < k; i++) {
          const a = -W / 2 + (i + 0.5) * (W / k);
          put('prop_bed_hospital', a, 0.46, toDoor, 0, 1, false);
        }
        if (D > 1.8) put('prop_trolley', 0, D - 0.45, toDoor);
        break;
      }
      case 'scanner': put('prop_scanner_ct', 0, Math.min(D * 0.5, 0.7), toDoor, 0, Math.min(1, W / 0.85, D / 1.1), false); break;
      case 'lab': {
        put('prop_lab_bench', 0, 0.16, toDoor, 0, Math.min(1, W / (1.9 * M)), false);
        if (D > 1.6) put('prop_lab_bench', 0, D * 0.55, toDoor, 0, Math.min(1, W * 0.7 / (1.9 * M)));
        break;
      }
      default: {   // consulting rooms and offices
        const a = doorA > 0 ? -W * 0.18 : W * 0.18, b = D * 0.42;
        put('prop_desk_office', a, b, toDoor);
        put('prop_monitor', a + 0.08, b - 0.04, toBack, 0.75 * M, 1, false);
        put('prop_chair_office', a, b - 0.3, toDoor);
        put('prop_chair_waiting', a - 0.14, b + 0.3, toBack); put('prop_chair_waiting', a + 0.14, b + 0.3, toBack);
        if (/^dr\.?\s/i.test(d.name) && W > 1.4) put('prop_couch_exam', -a * 1.6, 0.42, face(rt[0], rt[1]));
      }
    }
  }
  return out;
}
