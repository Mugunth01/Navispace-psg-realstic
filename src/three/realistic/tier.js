// Quality. The app always draws the full 3D ('high'). ?tier=low|plan forces a lighter one (tests, comparisons):
// 'low' = simple materials, no vehicles or post-processing; 'plan' = low + opens on the top view.
// A device that can't keep up gets a less sharp picture instead of a simpler world: see SharpnessGovernor.
import { useSyncExternalStore } from 'react';
import { FORCED_TIER } from './look.js';

const tier = FORCED_TIER || 'high';
export const getTier = () => tier;
export const useTier = () => tier;

// 1 = full sharpness; a factor on the number of pixels drawn per screen pixel.
let sharp = 1;
const subs = new Set();
export const getSharpness = () => sharp;
export function setSharpness(v) { sharp = v; for (const f of subs) f(); }
export const useSharpness = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getSharpness, getSharpness);
