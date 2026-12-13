import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { routeOnFloor, turnByTurn, trimDoorLink, doorLinkSide } from '../utils/routing.js';
configureLayout(seed);
const model = buildModel(toBundle(seed, 'sample'));
it('arrival names the side instead of a last turn', () => {
  const u = model.unitByCode.get('neurology-room-3');
  const r = routeOnFloor('G', model.placeById.get('main-entrance'), u, model.unitsByFloor.G);
  const steps = turnByTurn(r, u.name);
  expect(steps.at(-1)).toMatch(/^Arrive: Neurology Room 3 is on your (left|right)$/);
  expect(trimDoorLink(r).length).toBe(r.length - 1);
  expect(doorLinkSide(trimDoorLink(r))).toBe(null);
});
