// The follow camera on the live map: wherever the guide walks and whichever way the view is turned, the camera
// stays on his side of every wall, door, lift and staircase, out of every room he is not in, and off his body.
import { it, expect, beforeAll } from 'vitest';
import live from '../data/livePlan.json';
import { configureLayout, FLOORS, onPlates, lifts } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';
import { trimDoorLink } from '../utils/routing.js';
import { cameraWalls, followPose, nearWalls, CINE, PITCH_MIN, PITCH_MAX } from '../three/cinematic/followCam.js';
import { clearAlong, CEIL_H } from '../three/cinematic/walls.js';
import { isOpenHall, isCounterRoom } from '../three/HospitalRooms.jsx';

let model, routes;
beforeAll(() => {
  configureLayout(JSON.parse(JSON.stringify(live)));
  model = buildModel(toBundle(JSON.parse(JSON.stringify(live)), 'sample'));
  const starts = model.places.filter((p) => p.kind === 'ANCHOR'), rooms = model.places.filter((p) => p.kind === 'UNIT' && !p.hidden);
  routes = [];
  starts.forEach((s, i) => rooms.forEach((d, j) => { if ((i * 7 + j) % 97 === 0) { const plan = planJourney({ start: s, dest: d, mode: 'auto', storesFor: (f) => model.unitsByFloor[f] || [] }); if (plan?.ok && !plan.same) routes.push(plan.steps.find((x) => x.type === 'walk')); } }));
});

it('keeps the camera out of rooms, lifts and walls at every turn of the view', () => {
  expect(routes.length).toBeGreaterThan(8);
  let n = 0, through = 0, inRoom = 0, inLift = 0, high = 0, inHim = 0; const bad = [];
  for (const w of routes) {
    const walls = cameraWalls(model.unitsByFloor[w.floor], w.floor, w.path), P = trimDoorLink(w.path);
    const rooms = (model.unitsByFloor[w.floor] || []).filter((d) => d.w && d.d && !isOpenHall(d) && !isCounterRoom(d) && (!d.decor || d.door));
    for (let i = 1; i < P.length; i++) {
      const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]), m = Math.max(1, Math.round(L / 1.1)), h = Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0]);
      for (let k = 0; k <= m; k++) {
        const px = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k / m, py = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k / m, indoors = onPlates(w.floor, px, py);
        for (let a = 0; a < 12; a++) for (const pitch of [PITCH_MIN, 0, PITCH_MAX]) {
          const turned = a > 0 && a < 12, yaw = h + (a * Math.PI) / 6;
          const f = followPose({ walls, px, py, yaw, want: turned ? CINE.turn : CINE.dist, pitch, indoors });
          n++;
          const near = nearWalls(walls, px, py, 3, f.z);
          if (clearAlong(near, px, py, f.x, f.y, -0.02).t < 0.999) { through++; if (bad.length < 5) bad.push(['wall', w.toName, px.toFixed(2), py.toFixed(2), a, f.dist.toFixed(2)]); }
          if (rooms.some((d) => Math.abs(f.x - d.x) < d.w / 2 - 0.06 && Math.abs(f.y - d.y) < d.d / 2 - 0.06 && !(Math.abs(px - d.x) < d.w / 2 && Math.abs(py - d.y) < d.d / 2))) { inRoom++; if (bad.length < 5) bad.push(['room', w.toName, px.toFixed(2), py.toFixed(2), a]); }
          if (lifts.some((l) => l.floors.includes(w.floor) && Math.abs(f.x - l.x) < 0.5 && Math.abs(f.y - l.y) < 0.5)) inLift++;
          if (indoors && f.z > CEIL_H - 0.1) high++;
          if (f.dist < 0.3 && f.z < 0.9) inHim++;
        }
      }
    }
  }
  expect({ n: n > 5000, through, inRoom, inLift, high, inHim, bad }).toEqual({ n: true, through: 0, inRoom: 0, inLift: 0, high: 0, inHim: 0, bad: [] });
}, 60000);

it('is quick enough to run on every frame of a phone', () => {
  const w = routes[0], walls = cameraWalls(model.unitsByFloor[w.floor], w.floor, w.path), t0 = performance.now();
  for (let i = 0; i < 300; i++) followPose({ walls, px: w.path[1][0], py: w.path[1][1], yaw: i / 10, want: CINE.dist });
  expect((performance.now() - t0) / 300).toBeLessThan(1);      // ms; a frame is 16
});

it('comes in close to the guide when the view is turned, and stands well back when it is not', () => {
  const open = { walls: [], px: 0, py: 0, yaw: 0 };
  expect(followPose({ ...open, want: CINE.dist }).dist).toBeGreaterThan(1.4);
  const near = followPose({ ...open, want: CINE.turn });
  expect(near.dist).toBeLessThan(0.75);
  expect(near.z).toBeGreaterThan(0.7);                  // level with his head or a little above
  expect(FLOORS.length).toBeGreaterThan(0);
});
