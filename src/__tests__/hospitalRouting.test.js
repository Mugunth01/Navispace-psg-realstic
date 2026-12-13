import { describe, it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, lifts, stairs, restrooms, walkwaySegments, anchorPlaces } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';

configureLayout(seed);
const model = buildModel(toBundle(seed, 'sample'));
const units = Object.values(model.unitsByFloor).flat().filter((u) => u.mapped);

describe('hospital layout', () => {
  it('installs floors, corridors and cores', () => {
    expect(walkwaySegments('G').length).toBeGreaterThanOrEqual(19);
    // From the wall maps: lifts by the centre rest rooms, both sides of the west entrance, the lobby and the psychiatry wing.
    expect(new Set(lifts.map((l) => l.group)).size).toBe(5);
    expect(stairs.length).toBe(7);
    expect(restrooms.length).toBe(6);
    expect(anchorPlaces.length).toBe(10);
    expect(anchorPlaces.filter((a) => a.kind === 'exit').length).toBe(3);
    expect(units.length).toBeGreaterThan(110);
  });
  it('every start reaches every room (and no walk is absurdly long: wings join only via the spine and the porticos)', () => {
    const fails = [];
    let n = 0;
    for (const a of anchorPlaces) for (const u of units) {
      const p = planJourney({ start: model.placeById.get(a.id), dest: u, storesFor: (f) => model.unitsByFloor[f] });
      n++;
      if (!p?.ok) { fails.push(`${a.id} -> ${u.id}`); continue; }
      const straight = Math.hypot(u.x - model.placeById.get(a.id).x, u.y - model.placeById.get(a.id).y);
      if (a.floor === u.floor && p.total > straight * 3 + 45) fails.push(`detour ${a.id} -> ${u.id} ${p.total.toFixed(1)} vs ${straight.toFixed(1)}`);
    }
    expect(fails).toEqual([]);
    expect(n).toBeGreaterThan(550);
  });
  it('restrooms and stairs are reachable', () => {
    for (const p of model.places.filter((x) => x.kind === 'FACILITY')) {
      const s = model.placeById.get(anchorPlaces[0].id);
      expect(planJourney({ start: s, dest: p, storesFor: (f) => model.unitsByFloor[f] })?.ok, p.id).toBe(true);
    }
  });
  it('every block is labelled and has a code', () => {
    expect(seed.rooms.every((r) => r.code && r.name_en.trim())).toBe(true);
    expect(new Set(seed.rooms.map((r) => r.code)).size).toBe(seed.rooms.length);
  });
});
