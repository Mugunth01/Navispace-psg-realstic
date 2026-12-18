// Quality tier: 'high' (all models, people, vehicles), 'low' (same 3D world, simple materials, no props,
// people or vehicles), 'plan' (low + the top 2D plan view). Chosen from the device, then measured: if the
// frame rate stays low the tier steps down by itself. The visitor can override it from the menu, and
// ?tier=high|low|plan forces it. The choice is remembered on the device.
import { useSyncExternalStore } from 'react';
import { deviceTier, FORCED_TIER } from './look.js';

let tier = deviceTier();
let auto = !FORCED_TIER && (() => { try { return !localStorage.getItem('navispace_tier_user'); } catch { return true; } })();
const subs = new Set();
const emit = () => { for (const f of subs) f(); };

export const getTier = () => tier;
export const isAuto = () => auto;
export function setTier(next, { user = false } = {}) {
  if (next === 'auto') {
    auto = true;
    try { localStorage.removeItem('navispace_tier_user'); localStorage.removeItem('navispace_tier'); } catch { /* ignore */ }
    next = deviceTier();
  } else if (user) {
    auto = false;
    try { localStorage.setItem('navispace_tier_user', next); } catch { /* ignore */ }
  }
  if (next === tier) { emit(); return; }
  tier = next;
  try { localStorage.setItem('navispace_tier', next); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('navispace:tier', { detail: next }));
  emit();
}
// A user's saved choice wins over the device guess.
try { const u = localStorage.getItem('navispace_tier_user'); if (u && !FORCED_TIER) tier = u; } catch { /* ignore */ }

export function useTier() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getTier, getTier);
}
