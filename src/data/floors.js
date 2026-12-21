// ============================================================================
// NaviSpace Hospital — building geometry (single source of truth for the map).
//
// The mall version of this file held fixed, hand-traced geometry. Here the
// layout comes from the hospital database (rooms, corridors, start points) and
// is installed once at start-up by configureLayout(), BEFORE the app modules
// are imported (see main.jsx). Every export keeps the name the NaviSpace engine
// expects; arrays are filled in place so imports stay live.
//
// Coordinates: map units (1 unit = 2.5 m), x east, y north, z up.
// Database rectangles are stored with z = -y (north is "up" in the admin plan).
// ============================================================================

export const FLOORS = [];            // [code, name] lowest first
export const floorInfo = {};
export const isParking = () => false;
export const floorIndex = (f) => FLOORS.findIndex((x) => x[0] === f);
export const isOpenFloor = () => false;
export const hasAtriumVoid = () => false;
export const hasAtriumCourt = () => false;

// Department colours (soft, one hue per group; used by "colour by category").
export const CATEGORIES = {
  opd: { color: '#8fd0c4', label: 'Outpatient (OPD)' },
  diagnostics: { color: '#94bcee', label: 'Diagnostics' },
  emergency: { color: '#f2a9a2', label: 'Emergency' },
  services: { color: '#f6c47e', label: 'Patient services' },
  pharmacy: { color: '#a8dba0', label: 'Pharmacy' },
  inpatient: { color: '#c9b3ea', label: 'Day care & wards' },
  amenities: { color: '#eed9a6', label: 'Amenities' },
  stall: { color: '#d8c3a5', label: 'Stalls & counters' },
  restroom: { color: '#9ec9ea', label: 'Restrooms' },
  unit: { color: '#d9dce1', label: 'Room' },
  custom: { color: '#9cc7e6', label: 'Custom room' },
};
export const CATEGORY_LIST = Object.entries(CATEGORIES).filter(([k]) => k !== 'custom' && k !== 'unit');

export const METRES_PER_UNIT = 2.5;
export const WALK_W = 1.5;                 // corridor band drawn on the floor (3.75 m)
export const WALK_HALF = WALK_W / 2;

export const OUTLINE = [];
export const SHELL = { cx: 0, cy: 0, halfX: 10, halfY: 10 };
export const BOUNDS = { minX: -10, maxX: 10, minY: -10, maxY: 10 };

export const lifts = [];
export const escalators = [];
export const escalatorFloors = [];
export const escalatorLinks = [];
export const stairs = [];             // per floor: { id, floor, x, y, w, d, at, label }
export const restrooms = [];          // per floor: { id, floor, x, y, w, d, at }
export const fireExits = [];        // { id, floor, x, y, name }
export const blocks = [];           // building blocks: { id, name, name_ta, storeys, x0, x1, y0, y1, floors: [ids] }
export const stairCores = [];       // stairs linked across floors: { id, group, floors, at: {floor: [x,y]}, x, y }
export const kiosks = [];             // per floor: { id, floor, x, y, w, d }
export const gardens = [];            // per floor: { id, floor, poly, x, y, w, d }
export const plates = [];             // building floor plates: { floor, x0, x1, y0, y1, name }
// Narrow gaps (up to 2 units) between two plates of a floor with a room standing in them: the admin's
// plates of two wings stop short, but a room there means it is one building (cinematic look's walls,
// shell, ceilings and indoor/outdoor test use them; the plates themselves stay as drawn).
export const plateJoins = [];
// An indoor ramp (see configureLayout) at this point: no entrance gate is drawn there.
export const onIndoorRamp = (floor, x, y) => plateJoins.some((j) => j.ramp && j.floor === floor && x >= j.x0 && x <= j.x1 && y >= j.y0 && y <= j.y1);
export const footprint = (floor) => [...plates.filter((p) => p.floor === floor), ...plateJoins.filter((p) => p.floor === floor)];
export const photoPoints = [];        // admin photo points: { id, floor, title, x, y, rot (rad), w, style, image }
export const outdoor = [];            // porticos, ramp, drive, lawns …: { floor, kind, name, x0, x1, y0, y1 }
export const roadLines = [];
export const outsideSegs = new Set();   // route segments along roads / to them: routed, but not drawn as corridor bands          // routable road centre lines (ground floor): { line: [[x,y]…], width }
export const anchorPlaces = [];       // entrances and kiosks = starting points
export const walkRects = [];          // corridor rectangles (map coords) per floor: { floor, x0, x1, y0, y1 }
export const entrances = [];          // { floor, x, y, name, side }
export const boardAnchors = [];
export const tablesFor = () => [];
export const floorVoids = () => ({ polys: [], circles: [] });
export const baseStores = () => [];
export let DEFAULT_START = null;
export let layoutVersion = 0;          // bumped by configureLayout: caches built from the layout check it
export const DEFAULT_DEST = null;
export const NORTH_IS_NEGATIVE_Y = false;
// Kept for the mall scene code paths that still reference them.
export const RING2 = { x: 0, y: 0, R: 0, voidR: 0 };
export const LOBBY_GAP = [0, 0];

const segs = {};                      // floor -> [[a,b],...] walkway centre lines
const r3 = (n) => +(+n).toFixed(3);

// DB rectangle (top-left x, z = -y) -> map rectangle.
export const rectOf = (o) => ({ x0: o.x, x1: o.x + o.w, y0: -o.z - o.d, y1: -o.z });
const inRect = (p, r, pad = 0.02) => p[0] >= r.x0 - pad && p[0] <= r.x1 + pad && p[1] >= r.y0 - pad && p[1] <= r.y1 + pad;

function projectOnSeg(p, [a, b]) {
  const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)) : 0;
  const q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { q, d: Math.hypot(q[0] - p[0], q[1] - p[1]) };
}

// Corridor rectangles -> centre lines, joined where one corridor runs into another.
function corridorLines(rects) {
  const lines = rects.map((r) => {
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    return (r.x1 - r.x0) >= (r.y1 - r.y0) ? [[r.x0, cy], [r.x1, cy]] : [[cx, r.y0], [cx, r.y1]];
  });
  const out = lines.map(([a, b]) => [[r3(a[0]), r3(a[1])], [r3(b[0]), r3(b[1])]]);
  lines.forEach((ln, i) => ln.forEach((p) => {
    rects.forEach((r, j) => {
      if (i === j || !inRect(p, r, 0.3)) return;
      const { q, d } = projectOnSeg(p, lines[j]);
      if (d > 0.01) out.push([[r3(p[0]), r3(p[1])], [r3(q[0]), r3(q[1])]]);
    });
  }));
  // Corridors that merely touch side by side also get joined at the overlap.
  return out;
}

// Centre line through a road's joints, smoothed (Catmull-Rom) so bends read as curves.
export function smoothLine(pts, steps = 10) {
  if (pts.length < 3) return pts.map((p) => [...p]);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push([...pts[pts.length - 1]]);
  return out;
}

export function walkwaySegments(floor) { return segs[floor] || []; }

// Indoors or out, by the building's real footprint (its floor plates), not the block's outline box:
// a block's box also holds courtyards, porticos and gardens. A floor without plates counts as indoors.
// grow > 0 tests against plates grown by that much (to leave "inside" only when clearly out), grow < 0
// against plates shrunk (to come "inside" only when clearly in): callers use the two for hysteresis.
export function onPlates(floor, x, y, grow = 0) {
  const own = footprint(floor);
  if (!own.length) return true;
  return own.some((p) => x >= p.x0 - grow && x <= p.x1 + grow && y >= p.y0 - grow && y <= p.y1 + grow);
}
// Hysteresis: was outside -> inside once 0.25 in; was inside -> outside once 0.35 out.
export function outsideNow(floor, x, y, wasOutside) {
  return wasOutside ? !onPlates(floor, x, y, -0.25) : !onPlates(floor, x, y, 0.35);
}
export function nearestOnWalkways(floor, p) {
  // A door that opens into a walkway (e.g. a room off a waiting hall) joins THAT walkway's centre line,
  // even if another path's end happens to be a little closer — otherwise the route goes round to it.
  const own = walkRects.filter((w) => w.floor === floor && p[0] >= w.x0 && p[0] <= w.x1 && p[1] >= w.y0 && p[1] <= w.y1);
  const inOwn = (q) => own.some((w) => q[0] >= w.x0 - 0.01 && q[0] <= w.x1 + 0.01 && q[1] >= w.y0 - 0.01 && q[1] <= w.y1 + 0.01);
  let best = null, bd = Infinity, ob = null, od = Infinity;
  for (const s of walkwaySegments(floor)) {
    const { q, d } = projectOnSeg(p, s);
    if (d < bd) { bd = d; best = q; }
    if (own.length && d < od && inOwn(q)) { od = d; ob = q; }
  }
  if (ob && od < bd + 1.5) { best = ob; bd = od; }
  if (!best) return { point: [p[0], p[1]], dist: Infinity };
  return { point: [r3(best[0]), r3(best[1])], dist: bd };
}

// The door of a room: middle of the chosen wall (door_pos along it), pushed
// 0.3 units out into the corridor so it sits on the walkway band.
export function doorOfRoom(r, out = 0.3) {
  const R = rectOf(r), t = r.door_pos ?? 0.5;
  switch (r.door_side) {
    case 'N': return [r3(R.x0 + (R.x1 - R.x0) * t), r3(R.y1 + out)];
    case 'S': return [r3(R.x0 + (R.x1 - R.x0) * t), r3(R.y0 - out)];
    case 'W': return [r3(R.x0 - out), r3(R.y1 - (R.y1 - R.y0) * t)];
    default: return [r3(R.x1 + out), r3(R.y1 - (R.y1 - R.y0) * t)];
  }
}

/**
 * Install a hospital layout. `db` = rows as stored in Supabase:
 * { floors, rooms, walkways, start_points }.
 */
// The admin saves the app's own photos as site paths ("/assets/founders-busts.jpg"). In a copy hosted in a
// sub-folder (GitHub Pages) they live under that folder.
const siteUrl = (u) => (u && u.startsWith('/') && !u.startsWith('//') ? (import.meta.env.BASE_URL || '/').replace(/\/$/, '') + u : u);

export function configureLayout(db) {
  layoutVersion++;
  const floors = [...db.floors].sort((a, b) => a.level - b.level || String(a.block_id || '').localeCompare(String(b.block_id || '')));
  FLOORS.length = 0;
  floors.forEach((f) => { FLOORS.push([f.id, f.name_en]); floorInfo[f.id] = { kind: 'hospital', walk: 'paths', theme: f.name_en, letter: f.id, block: f.block_id || null, level: f.level }; });
  blocks.length = 0;
  for (const b of [...(db.blocks || [])].sort((a, c) => (a.sort || 0) - (c.sort || 0))) {
    blocks.push({ id: b.id, name: b.name_en, name_ta: b.name_ta || '', storeys: b.storeys || 1, ...rectOf(b),
      floors: floors.filter((f) => f.block_id === b.id).map((f) => f.id) });
  }
  for (const k of Object.keys(segs)) delete segs[k];
  const G0 = (floors.find((f) => !f.block_id && f.level === 0) || floors[0] || {}).id;
  const outsidePath = (w) => w.floor_id === G0 && w.kind === 'outdoor';     // a path drawn outside the blocks = road
  for (const f of floors) segs[f.id] = corridorLines(db.walkways.filter((w) => w.floor_id === f.id && !outsidePath(w)).map(rectOf));
  // Outside the blocks people walk along the roads: road centre lines join the ground-floor graph.
  // A corridor that runs onto a road joins it, and every entrance links its corridor to the nearest road.
  roadLines.length = 0; outsideSegs.clear();
  const G = (floors.find((f) => !f.block_id && f.level === 0) || floors[0] || {}).id;
  if (G) {
    const inside = segs[G] ? [...segs[G]] : [], roadSet = new Set(), halfW = new Map(), base = inside.length;
    segs[G] = inside;
    const roads = (db.outdoor || []).filter((x) => x.floor_id === G && (x.kind === 'road' || x.kind === 'driveway') && Array.isArray(x.points) && x.points.length > 1)
      .map((o) => ({ rs: (() => { const line = smoothLine(o.points.map(([x, z]) => [x, -z])).map((q) => [r3(q[0]), r3(q[1])]); roadLines.push({ line, width: o.width || 2.6 }); const a = []; for (let i = 1; i < line.length; i++) a.push([line[i - 1], line[i]]); return a; })(), width: o.width || 2.6 }));
    const paths = db.walkways.filter(outsidePath);
    if (paths.length) {                                              // paths between blocks: one joined network, banded like a road
      const rs = corridorLines(paths.map(rectOf)), width = Math.max(...paths.map((w) => Math.min(w.w, w.d)));
      roadLines.push(...rs.map((x) => ({ line: x, width })));
      roads.push({ rs, width });
    }
    for (const { rs, width } of roads) {
      for (const s2 of inside.slice()) for (const p of s2) {       // corridor ends that reach a road
        let best = null; for (const r of rs) { const pr = projectOnSeg(p, r); if (!best || pr.d < best.d) best = pr; }
        if (best && best.d <= width / 2 + 0.3 && best.d > 0.01) inside.push([[r3(p[0]), r3(p[1])], [r3(best.q[0]), r3(best.q[1])]]);
      }
      segs[G].push(...rs); rs.forEach((x) => { roadSet.add(x); halfW.set(x, width / 2); });
    }
    // roads that touch or overlap (a drawn road, paths between blocks side by side) are one network
    const rlist = [...roadSet];
    for (const a of rlist) for (const p of a) for (const b of rlist) if (b !== a) {
      const pr = projectOnSeg(p, b);
      if (pr.d > 0.01 && pr.d <= halfW.get(a) + halfW.get(b) + 0.2) segs[G].push([[r3(p[0]), r3(p[1])], [r3(pr.q[0]), r3(pr.q[1])]]);
    }
    if (roadLines.length) {
      const roadSegs = [...roadSet];
      const near = (p, list) => { let b = null; for (const s2 of list) { const pr = projectOnSeg(p, s2); if (!b || pr.d < b.d) b = pr; } return b; };
      const corridors = segs[G].filter((s2) => !roadSet.has(s2));
      for (const e of db.start_points.filter((x) => x.floor_id === G && x.kind === 'entrance')) {
        const p = [r3(e.x), r3(-e.z)], c = near(p, corridors), r = near(p, roadSegs);
        if (!r || r.d > 16) continue;                             // no road within 40 m of this entrance
        if (c && c.d > 0.01 && c.d <= 6) segs[G].push([p, [r3(c.q[0]), r3(c.q[1])]]);
        for (const s2 of corridors) {                             // e.g. a ramp and the corridor either side of the door
          const pr = projectOnSeg(p, s2);
          if (pr.d > 0.01 && pr.d <= 2.5 && (!c || pr.q[0] !== c.q[0] || pr.q[1] !== c.q[1])) segs[G].push([p, [r3(pr.q[0]), r3(pr.q[1])]]);
        }
        if (r.d > 0.01) segs[G].push([p, [r3(r.q[0]), r3(r.q[1])]]);
      }
    }
    for (const sg of segs[G].slice(base)) outsideSegs.add(sg);
  }
  walkRects.length = 0; for (const w of db.walkways) walkRects.push({ floor: w.floor_id, kind: w.kind || 'corridor', name: w.name, ...rectOf(w) });

  // Building outline: everything drawn, plus a small margin.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of [...db.rooms, ...db.walkways, ...(db.outdoor || [])]) { const R = rectOf(o); x0 = Math.min(x0, R.x0); x1 = Math.max(x1, R.x1); y0 = Math.min(y0, R.y0); y1 = Math.max(y1, R.y1); }
  if (!isFinite(x0)) { x0 = -10; y0 = -10; x1 = 10; y1 = 10; }
  const m = 0.2;
  OUTLINE.length = 0; OUTLINE.push([x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]);
  Object.assign(BOUNDS, { minX: x0 - m, maxX: x1 + m, minY: y0 - m, maxY: y1 + m });
  Object.assign(SHELL, { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, halfX: (x1 - x0) / 2 + 1, halfY: (y1 - y0) / 2 + 1 });

  // Cores. Lifts: one record per car; cars of a link group serve every floor that has the group.
  lifts.length = 0; stairs.length = 0; stairCores.length = 0; fireExits.length = 0; restrooms.length = 0; gardens.length = 0; kiosks.length = 0; entrances.length = 0; anchorPlaces.length = 0;
  const groups = new Map();
  for (const r of db.rooms.filter((x) => x.category === 'lift')) {
    const g = r.link_group || r.code;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  let letter = 0;
  // Lift letters follow the lift's code (A, B, C …), the same order the admin labels them in.
  for (const [, rs] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const base = [...rs].sort((a, b) => floorIndex(a.floor_id) - floorIndex(b.floor_id))[0];
    const R = rectOf(base), horiz = base.door_side === 'N' || base.door_side === 'S';
    const len = horiz ? R.x1 - R.x0 : R.y1 - R.y0, n = Math.max(1, Math.min(4, Math.round(len / 1.2)));
    const served = [...new Set(rs.map((r) => r.floor_id))].sort((a, b) => floorIndex(a) - floorIndex(b));
    // Where the lift doors meet the corridor on each floor it serves (the shafts line up; corridors may not).
    const atBy = Object.fromEntries(rs.map((r) => [r.floor_id, nearestOnWalkways(r.floor_id, doorOfRoom(r)).point]));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      const x = horiz ? R.x0 + len * k : (R.x0 + R.x1) / 2, y = horiz ? (R.y0 + R.y1) / 2 : R.y0 + len * k;
      const door = horiz ? [x, base.door_side === 'N' ? R.y1 + 0.3 : R.y0 - 0.3] : [base.door_side === 'E' ? R.x1 + 0.3 : R.x0 - 0.3, y];
      const at = nearestOnWalkways(base.floor_id, door).point;
      lifts.push({ id: String.fromCharCode(65 + letter++), type: 'lift', x: r3(x), y: r3(y), at, atBy: { ...atBy, [base.floor_id]: at }, floors: served, group: base.link_group || base.code, name: base.name_en, side: base.door_side || 'S' });
    }
  }
  for (const r of db.rooms) {
    const R = rectOf(r), c = { x: r3((R.x0 + R.x1) / 2), y: r3((R.y0 + R.y1) / 2), w: r3(R.x1 - R.x0), d: r3(R.y1 - R.y0) };
    const at = () => nearestOnWalkways(r.floor_id, doorOfRoom(r)).point;
    if (r.category === 'stairs') stairs.push({ id: r.code, floor: r.floor_id, ...c, at: at(), label: r.name_en, name_ta: r.name_ta, group: r.link_group || null });
    else if (r.category === 'restroom') restrooms.push({ id: r.code, floor: r.floor_id, ...c, at: at() });
    else if (r.category === 'garden') gardens.push({ id: r.code, floor: r.floor_id, ...c, name: r.name_en });
  }
  // Staircases with the same link group on several floors form one stair core that routes can climb.
  const sg = new Map();
  for (const t of stairs) if (t.group) { if (!sg.has(t.group)) sg.set(t.group, []); sg.get(t.group).push(t); }
  for (const [g, ts] of sg) {
    const fl = [...new Set(ts.map((t) => t.floor))].sort((a, b) => floorIndex(a) - floorIndex(b));
    if (fl.length < 2) continue;
    const base = ts.find((t) => t.floor === fl[0]);
    stairCores.push({ id: g, group: g, name: base.label, floors: fl, x: base.x, y: base.y, at: Object.fromEntries(ts.map((t) => [t.floor, t.at])) });
  }
  for (const p of [...db.start_points].sort((a, b) => (a.kind === 'entrance' ? 0 : 1) - (b.kind === 'entrance' ? 0 : 1) || floorIndex(a.floor_id) - floorIndex(b.floor_id))) {
    const pt = [r3(p.x), r3(-p.z)];
    const n = nearestOnWalkways(p.floor_id, pt);
    const kind = p.kind === 'entrance' ? 'entry' : p.kind === 'exit' ? 'exit' : 'kiosk';
    anchorPlaces.push({ id: p.code, name: p.name_en, name_ta: p.name_ta, floor: p.floor_id, x: pt[0], y: pt[1], w: 0.6, d: 0.6, category: 'services', door: n.dist <= 0.05 ? pt : n.point, kind,
      main: !!p.is_main, direction: p.direction || 'both', photo: p.photo_url || '' });
    if (p.kind === 'entrance' || p.kind === 'exit') {
      const d = [[Math.abs(pt[0] - x0), 'W'], [Math.abs(pt[0] - x1), 'E'], [Math.abs(pt[1] - y0), 'S'], [Math.abs(pt[1] - y1), 'N']].sort((a, b) => a[0] - b[0])[0];
      entrances.push({ id: p.code, floor: p.floor_id, x: pt[0], y: pt[1], name: p.name_en, side: d[1], exit: p.kind === 'exit', main: !!p.is_main, direction: p.direction || 'both', photo: p.photo_url || '', rot: p.rot ?? null });
      if (p.kind === 'exit') fireExits.push({ id: p.code, floor: p.floor_id, x: pt[0], y: pt[1], name: p.name_en });
    } else {
      kiosks.push({ id: p.code, floor: p.floor_id, x: pt[0], y: r3(pt[1] + WALK_HALF - 0.45), w: 0.9, d: 0.6 });
    }
  }
  plates.length = 0; outdoor.length = 0;
  for (const o of db.outdoor || []) (o.kind === 'plate' ? plates : outdoor).push({ floor: o.floor_id, kind: o.kind, name: o.name, ...rectOf(o),
    pts: Array.isArray(o.points) && o.points.length > 1 ? o.points.map(([x, z]) => [x, -z]) : null, width: o.width || null, meta: o.meta || null });
  plateJoins.length = 0;
  const roomRects = db.rooms.map((r) => ({ floor: r.floor_id, ...rectOf(r) }));
  for (const f of new Set(plates.map((p) => p.floor))) {
    const P = plates.filter((p) => p.floor === f && p.x1 - p.x0 > 0.3 && p.y1 - p.y0 > 0.3);
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      const gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1), gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
      let g = null;
      if (ox > 0.3 && gy > 0.12 && gy <= 2) g = { x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), y0: Math.min(a.y1, b.y1), y1: Math.max(a.y0, b.y0) };
      else if (oy > 0.3 && gx > 0.12 && gx <= 2) g = { x0: Math.min(a.x1, b.x1), x1: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), y1: Math.min(a.y1, b.y1) };
      if (g && roomRects.some((r) => r.floor === f && r.x1 > g.x0 + 0.05 && r.x0 < g.x1 - 0.05 && r.y1 > g.y0 + 0.05 && r.y0 < g.y1 - 0.05)) {
        plateJoins.push({ floor: f, kind: 'plate', name: 'join', join: true, x0: g.x0 - 0.02, x1: g.x1 + 0.02, y0: g.y0 - 0.02, y1: g.y1 + 0.02 });
      }
    }
  }
  // A ramp that bridges two parts of a building (it touches two plates) is inside the building: it gets the
  // ceiling, walls and indoor light, and no entrance gates at its ends (cinematic look).
  const touch = (r, q) => r.x0 <= q.x1 + 0.15 && r.x1 >= q.x0 - 0.15 && r.y0 <= q.y1 + 0.15 && r.y1 >= q.y0 - 0.15;
  for (const r of [...walkRects, ...outdoor].filter((w) => w.kind === 'ramp')) {
    if (plates.filter((q) => q.floor === r.floor && touch(r, q)).length < 2) continue;
    const j = plateJoins.find((q) => q.ramp && q.floor === r.floor && touch(r, q));           // drawn twice (walkway + outdoor): one ramp
    if (j) Object.assign(j, { x0: Math.min(j.x0, r.x0 - 0.02), x1: Math.max(j.x1, r.x1 + 0.02), y0: Math.min(j.y0, r.y0 - 0.02), y1: Math.max(j.y1, r.y1 + 0.02) });
    else plateJoins.push({ floor: r.floor, kind: 'plate', name: 'ramp', join: true, ramp: true, x0: r.x0 - 0.02, x1: r.x1 + 0.02, y0: r.y0 - 0.02, y1: r.y1 + 0.02 });
  }
  photoPoints.length = 0;
  for (const p of db.photo_points || []) if (p.active !== false) photoPoints.push({ id: p.id, floor: p.floor_id, title: p.title || '', x: p.x, y: -p.z, rot: ((p.rot || 0) * Math.PI) / 180, w: p.w || 1.2, style: p.style || 'frame', image: siteUrl(p.image_url || ''), elev: p.elev || 0 });
  // The app opens at A Block's main entrance (the portico), else any main entrance, else the first entrance.
  DEFAULT_START = anchorPlaces.find((a) => a.kind === 'entry' && a.main && /\(A Block\)/i.test(a.name || ''))?.id
    || anchorPlaces.find((a) => a.kind === 'entry' && a.main)?.id || anchorPlaces.find((a) => a.kind === 'entry')?.id || anchorPlaces[0]?.id || null;
}
