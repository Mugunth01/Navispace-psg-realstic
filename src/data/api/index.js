// NaviSpace PSG — public data access.
//
// Reads the layout (nav_floors, nav_rooms, nav_walkways, nav_start_points,
// nav_outdoor), current events and settings straight from Supabase's REST endpoint with the
// publishable key (read-only for the public; writes are admin-only via RLS).
// Plain fetch keeps the visitor bundle small — no client library needed.
// If Supabase can't be reached, the bundled sample layout is used and the app
// shows a "Sample data" badge.
import { configureLayout, doorOfRoom, rectOf, CATEGORIES } from '../floors.js';
import { loadSnapshot, saveSnapshot } from './snapshot.js';

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export let DATA_MODE = 'sample';
export let OFFLINE_COPY = null;      // { version, savedAt } when the app opened from the phone's saved copy

async function fetchLive(timeoutMs = 6000) {
  if (!URL_ || !KEY || import.meta.env.VITE_DATA_MODE === 'demo') throw new Error('not configured');
  const get = async (t, q = 'select=*') => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(`${URL_}/rest/v1/${t}?${q}`, { headers: { apikey: KEY }, signal: ctl.signal });
      if (!r.ok) throw new Error(`${t}: ${r.status}`);
      return r.json();
    } finally { clearTimeout(timer); }
  };
  const now = new Date().toISOString();
  const [settings, floors, rooms, walkways, start_points, outdoor, events] = await Promise.all([
    get('nav_settings'), get('nav_floors'), get('nav_rooms'), get('nav_walkways'), get('nav_start_points'), get('nav_outdoor'),
    get('nav_events', `select=*&active=eq.true&ends_at=gt.${encodeURIComponent(now)}&order=starts_at`),
  ]);
  if (!floors.length || !rooms.length) throw new Error('empty layout');
  const [photo_points, blocks] = await Promise.all([
    get('nav_photo_points', 'select=*&active=eq.true').catch(() => []),   // optional tables
    get('nav_blocks', 'select=*&order=sort').catch(() => []),
    get('nav_categories', 'select=*&order=sort').then((cs) => cs.forEach((c) => { if (!CATEGORIES[c.id]) CATEGORIES[c.id] = { color: c.color, label: c.label }; })).catch(() => []),
  ]);
  return { settings: settings[0] || {}, blocks, floors, rooms, walkways, start_points, outdoor, events, photo_points };
}

const NOT_PLACES = new Set(['lift', 'stairs', 'garden']);   // restrooms are places: searchable, named (Male / Female) on the map

// Database rows -> the bundle shape model.js (from the mall app) understands.
export function toBundle(db, source) {
  const floors = db.floors.map((f) => ({ id: f.id, code: f.id, name: f.name_en, name_ta: f.name_ta, level: f.level, is_parking: false, plan_status: 'SCHEMATIC' }));
  const categories = Object.entries(CATEGORIES).filter(([k]) => k !== 'custom' && k !== 'unit').map(([id, c]) => ({ id, name: c.label, slug: id, color: c.color }));
  const stores = [], store_categories = [], entities = [];
  for (const r of db.rooms) {
    if (NOT_PLACES.has(r.category)) continue;
    const R = rectOf(r), poly = [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1]];
    if (r.category === 'service') {
      entities.push({ id: `e-${r.code}`, floor_id: r.floor_id, kind: 'SERVICE', code: r.code, label: r.name_en, geometry: { poly }, door: doorOfRoom(r), data_source: 'SCHEMATIC' });
      continue;
    }
    stores.push({ id: r.code, floor_id: r.floor_id, unit_code: r.code, name: r.name_en, name_ta: r.name_ta, status: 'OPEN', searchable: r.searchable !== false, keywords: r.keywords || '', description: null });
    if (CATEGORIES[r.category]) store_categories.push({ store_id: r.code, category_id: r.category });
    entities.push({ id: `e-${r.code}`, floor_id: r.floor_id, kind: 'UNIT', code: r.code, store_id: r.code, geometry: { poly }, door: doorOfRoom(r), data_source: 'SCHEMATIC' });
  }
  return {
    source, settings: db.settings, mall: { name: db.settings?.hospital_name || 'Hospital', metadata: {} }, demo: source === 'sample',
    floors, categories, stores, store_categories, entities, map_version: null,
    parking_zones: [], parking_slots: [], qr_anchors: [], facilities: [], offers: [], promotions: [],
    events: (db.events || []).filter((e) => new Date(e.ends_at) > new Date()),
  };
}

// With a saved copy: one small request (the map's version and the current events, short timeout). Same version:
// the saved copy opens with fresh events, nothing else downloads. 'new': the hospital published a newer map.
// null: the check could not be made in time (weak or no signal).
async function sameVersion(snap, timeoutMs = 1500) {
  if (!URL_ || !KEY || !snap?.version) return null;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const get = (t, q) => fetch(`${URL_}/rest/v1/${t}?${q}`, { headers: { apikey: KEY }, signal: ctl.signal }).then((r) => { if (!r.ok) throw new Error(`${t}: ${r.status}`); return r.json(); });
  try {
    const now = new Date().toISOString();
    const [settings, events] = await Promise.all([
      get('nav_settings', 'select=updated_at'),
      get('nav_events', `select=*&active=eq.true&ends_at=gt.${encodeURIComponent(now)}&order=starts_at`),
    ]);
    return settings[0]?.updated_at === snap.version ? { ...snap.data, events } : 'new';
  } catch { return null; } finally { clearTimeout(timer); }
}

let bundle = null;
// Load once, install the geometry, keep the bundle for App.
export async function boot() {
  let db, source = 'live';
  // Cache first: the phone's saved copy opens the map unless the hospital published a newer one (checked with one
  // small request on every open, i.e. each refresh or QR scan). A new map downloads once and is saved; offline,
  // or when the check can't be made, the saved copy opens.
  const snap = import.meta.env.MODE === 'test' ? null : await loadSnapshot();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  try {
    if (offline && snap) throw new Error('offline');
    const check = snap && import.meta.env.VITE_DATA_MODE !== 'demo' ? await sameVersion(snap) : 'new';
    if (check === null) throw new Error('no answer in time');
    if (check === 'new') { db = await fetchLive(); saveSnapshot(db); } else db = check;
  } catch (e) {
    if (snap?.data && import.meta.env.VITE_DATA_MODE !== 'demo') {
      db = snap.data; source = 'offline'; OFFLINE_COPY = { version: snap.version, savedAt: snap.savedAt };
    } else {
      if (import.meta.env.MODE !== 'test') console.warn('NaviSpace Hospital: using the bundled sample layout –', e.message || e);
      db = (await import('../livePlan.json')).default; source = 'sample';   // the live map as of the last snapshot (tests use hospitalSeed.json)
    }
  }
  DATA_MODE = source;
  configureLayout(db);
  bundle = toBundle(db, source);
  return bundle;
}

const noop = async () => null;
export const api = {
  mode: 'hospital',
  peekPublic: () => bundle,
  loadPublic: async () => bundle || boot(),
  track: () => {},
  parking: { get: noop, save: noop, clear: noop },
};
