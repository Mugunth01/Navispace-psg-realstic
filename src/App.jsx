import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Scene from './three/Scene.jsx';
import DesktopPanel from './components/DesktopPanel.jsx';
import TopBar from './components/TopBar.jsx';
import TransitPanel from './components/TransitPanel.jsx';
import TransportStep from './components/TransportStep.jsx';
import MobileShell from './components/mobile/MobileShell.jsx';
import MobileNavigationCard from './components/mobile/MobileNavigationCard.jsx';
import RoamBar from './components/RoamBar.jsx';
import AngleControl from './components/AngleControl.jsx';
import FloorBar, { NavHeaderControls } from './components/FloorBar.jsx';
import RoomPage from './components/hospital/RoomPage.jsx';
import ArrivalCard from './components/public/ArrivalCard.jsx';
const HuntHud = () => null;
const PromoSlider = () => null;
import { useIsMobile } from './hooks/useIsMobile.js';
import { METRES_PER_UNIT, DEFAULT_START, OUTLINE, floorIndex, isParking, FLOORS, entrances, blocks, plates, stairs as STAIRS, walkRects, onPlates, nearestOnWalkways, anchorPlaces } from './data/floors.js';
import { buildModel, qrPlace } from './data/model.js';
import { api, DATA_MODE, OFFLINE_COPY } from './data/api/index.js';
import { turnByTurn, trimDoorLink } from './utils/routing.js';
import { planJourney, stepFloor, walkOnFloor } from './utils/journey.js';
import { WALK_SPEED_MPS, RIDE_MS, EXIT_MS } from './utils/guide.js';
import { roamGraph, nearestRoamNode, stepRoam, buildTour, nearestTourIndex, startRoam, faceIn, frontViewPose } from './utils/roam.js';
import './components/public/public.css';

// Bounding box of a set of [x,y] points → camera framing target.
// Never tighter than minHalf, so a 5 m leg still shows its surroundings.
function boundsOf(points, pad = 1.5, minHalf = 6.5) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, halfX: Math.max(minHalf, (x1 - x0) / 2 + pad), halfY: Math.max(minHalf, (y1 - y0) / 2 + pad) };
}
const M = METRES_PER_UNIT;
import { REALISTIC, CINEMATIC } from './three/realistic/look.js';
import { getTier } from './three/realistic/tier.js';
import MiniMap from './three/realistic/MiniMap.jsx';
import { CineBars, Objective } from './components/GameHud.jsx';
const params = () => { try { return new URLSearchParams(window.location.search); } catch { return new URLSearchParams(); } };

// Loads the mall data (Supabase, or the demo snapshot), then hands a model
// to the app. The demo adapter answers synchronously so tests render at once.
// The block nearest a point (0 when inside it), and the entrance a block is entered by: its main entrance, else any
// entrance named for it ("… (B Block)").
function blockNear(x, y) {
  const dist = (k) => Math.hypot(Math.max(k.x0 - x, 0, x - k.x1), Math.max(k.y0 - y, 0, y - k.y1));
  return [...blocks].sort((p, q) => dist(p) - dist(q))[0] || null;
}
function blockEntry(b) {
  if (!b) return null;
  const mine = anchorPlaces.filter((p) => p.kind === 'entry' && p.floor === 'G' && new RegExp(`\\(${b.id} Block\\)`, 'i').test(p.name || ''));
  return mine.find((p) => p.main) || mine[0] || null;
}

export default function App() {
  const [bundle, setBundle] = useState(() => api.peekPublic());
  const [err, setErr] = useState(null);
  const load = useCallback(() => { setErr(null); api.loadPublic().then(setBundle).catch((e) => setErr(e.message || 'Could not load the hospital map.')); }, []);
  useEffect(() => { if (!bundle) load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const model = useMemo(() => (bundle ? buildModel(bundle) : null), [bundle]);
  if (!model) {
    return (
      <div className="splash" role={err ? 'alert' : 'status'}>
        <div className="splashLogo">Navi<span>Space</span></div>
        {err ? <><p>Couldn't load the hospital map: {err}</p><button type="button" className="route" onClick={load}>Try again</button></> : <p>Loading NaviSpace…</p>}
      </div>
    );
  }
  return <MallApp model={model} />;
}


// Offline notes: "offline copy" when the map opened from the phone's saved data, and on an iPhone that is
// not running from the home screen, a one-off hint (iOS may clear a website's storage after weeks unused).
function OfflineNotes() {
  const [hint, setHint] = useState(() => {
    try {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.navigator.standalone;
      const last = +localStorage.getItem('navispace_a2hs') || 0;
      return ios && Date.now() - last > 7 * 864e5;
    } catch { return false; }
  });
  const off = DATA_MODE === 'offline' && OFFLINE_COPY;
  if (!off && !hint) return null;
  return (
    <div className="offlineNotes" role="status">
      {off && <span className="offPill">Offline · map saved {new Date(OFFLINE_COPY.savedAt).toLocaleDateString()}</span>}
      {hint && (
        <span className="offPill hint">Tip: Share → <b>Add to Home Screen</b> keeps the map for offline use
          <button type="button" aria-label="Dismiss" onClick={() => { try { localStorage.setItem('navispace_a2hs', String(Date.now())); } catch { /* ignore */ } setHint(false); }}>×</button>
        </span>
      )}
    </div>
  );
}

function pointAlongPath(path, progress) {
  if (!path?.length) return { point: null, heading: 0, distance: 0 };
  if (path.length === 1) return { point: path[0], heading: 0, distance: 0 };
  const segs = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const len = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    segs.push({ a: path[i - 1], b: path[i], len }); total += len;
  }
  if (!total) return { point: path[0], heading: 0, distance: 0 };
  let wanted = Math.max(0, Math.min(1, progress)) * total;
  for (const seg of segs) {
    if (wanted <= seg.len || seg === segs.at(-1)) {
      const t = seg.len ? Math.max(0, Math.min(1, wanted / seg.len)) : 0;
      return {
        point: [seg.a[0] + (seg.b[0] - seg.a[0]) * t, seg.a[1] + (seg.b[1] - seg.a[1]) * t],
        heading: Math.atan2(seg.b[1] - seg.a[1], seg.b[0] - seg.a[0]),
        distance: Math.max(0, total - (total - wanted)),
      };
    }
    wanted -= seg.len;
  }
  const last = segs.at(-1);
  return { point: last.b, heading: Math.atan2(last.b[1] - last.a[1], last.b[0] - last.a[0]), distance: total };
}

function MallApp({ model }) {
  const FLOOR_BOUNDS = useMemo(() => boundsOf(OUTLINE, 0.5), []);
  const isMobile = useIsMobile();
  const sceneRef = useRef(null);

  // QR start (?at=CODE) and deep links (?to=G-G12).
  const qrCode = useMemo(() => params().get('at'), []);
  const qr = useMemo(() => qrPlace(model, qrCode), [model, qrCode]);
  const [qrError, setQrError] = useState(() => !!qrCode && !qr);
  // A link with ?from / ?to naming a place that no longer exists (renamed or deleted in the admin): say so.
  const [linkError, setLinkError] = useState(() => {
    const ok = (id) => !id || model.places.some((p) => p.id === id) || !!model.unitByCode.get(id);
    return !ok(params().get('from')) || !ok(params().get('to'));
  });
  useEffect(() => { if (qr) api.track('qr_scan', { code: qrCode }); }, [qr, qrCode]);
  const places = model.places;
  const placeById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const getPlace = (id) => (id ? placeById.get(id) || null : null);
  const listed = useMemo(() => places.filter((p) => !p.hidden), [places]);

  const [start, setStartRaw] = useState(() => { const f = params().get('from'); return f && placeById.get(f) ? f : qr ? qr.id : DEFAULT_START; });
  const [startKnown, setStartKnown] = useState(() => !!qr || !!(params().get('from') && placeById.get(params().get('from'))));       // a real location, not the default
  const [dest, setDest] = useState(() => {
    const t = params().get('to') || (typeof window !== 'undefined' ? decodeURIComponent(window.location.hash.slice(1)) : '');
    if (!t) return null;
    return placeById.get(t) ? t : model.unitByCode.get(t)?.id || null;
  });
  const [transportPref, setTransportPref] = useState('auto');
  function setStart(id) { setStartRaw(id); setStartKnown(true); }

  const [floor, setFloor] = useState(() => getPlace(params().get('from') || (qr ? qr.id : DEFAULT_START))?.floor || getPlace(DEFAULT_START)?.floor || 'G');
  const [stepIdx, setStepIdx] = useState(0);
  const [navigating, setNavigating] = useState(false);
  const [walkProgress, setWalkProgress] = useState(0);
  const [walkPlaying, setWalkPlaying] = useState(false);
  // 'walk' | 'cabin' (inside the lift, waiting for a floor) | 'ride' (doors shut, floor counter)
  //   | 'exit' (doors open, the guide steps out) | 'ready' (out of the lift, waiting for "Start walking")
  const [guidePhase, setGuidePhase] = useState('walk');
  const [liftExit, setLiftExit] = useState(null);     // where the lift doorway stands on the new floor
  const [rideTo, setRideTo] = useState(null);
  const [walkSpeed, setWalkSpeed] = useState(1);        // 1x | 2x | 4x
  const [fadeKey, setFadeKey] = useState(0);
  const walkAnimRef = useRef(null);
  const [overview, setOverview] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [panelCore, setPanelCore] = useState(null);
  const [sheet, setSheet] = useState(null);        // {type:'store', id} | {type:'offer', id} | {type:'promotion', id}
  const [tab, setTab] = useState('map');            // mobile tabs / desktop panel
  const [picker, setPickerRaw] = useState(null);    // the place search: { mode: 'start' | 'dest', q } while open
  const setPicker = (mode, q = '') => setPickerRaw(mode ? { mode, q } : null);
  const [countdown, setCountdown] = useState(null); // seconds until the walk starts by itself (the route is shown from above meanwhile)
  // Other parts of the app (e.g. a game's "Use my points") can ask for a tab.
  useEffect(() => { const go = (e) => setTab(e.detail); window.addEventListener('navispace:open-tab', go); return () => window.removeEventListener('navispace:open-tab', go); }, []);
  // …or a store page (a notification about a favourite store, the favourites list).
  const openStoreRef = useRef(null);
  openStoreRef.current = (id) => openStore(id);
  useEffect(() => { const go = (e) => openStoreRef.current?.(e.detail); window.addEventListener('navispace:open-store', go); return () => window.removeEventListener('navispace:open-store', go); }, []);
  // Panda Hunt on the map: { gameId }; the HUD reports the board (suspects / checked / found) to draw.
  const [hunt, setHunt] = useState(null), [huntBoard, setHuntBoard] = useState(null), [huntPick, setHuntPick] = useState(null);
  const huntStartRef = useRef(null), huntMovedRef = useRef(false);
  huntStartRef.current = (gameId) => {
    if (navigating) endJourney();
    exitRoam(); setSheet(null); setPanelCore(null); setHighlightType(null); setTab('map');
    huntMovedRef.current = false; setHuntBoard(null); setHuntPick(null); setHunt({ gameId });
  };
  useEffect(() => { const go = (e) => huntStartRef.current?.(e.detail); window.addEventListener('navispace:hunt', go); return () => window.removeEventListener('navispace:hunt', go); }, []);
  const onHuntBoard = useCallback((b) => {
    setHuntBoard(b);
    if (b?.floor && !huntMovedRef.current) { huntMovedRef.current = true; setFloor(b.floor); }   // go to the game's floor once
  }, []);
  const [viewMode, setViewMode] = useState(() => (params().get('view') === 'top' || (REALISTIC && getTier() === 'plan') ? '2d' : '3d'));   // ?view=top / the Plan tier open on the top plan
  // Outdoor (the campus from outside) is picked in the menu, or with ?outside. Otherwise the view follows the guide,
  // who stands at the start point, inside or out; picking Indoor brings him in. (The older looks have no guide
  // standing there: they open outside when the start point is outside.)
  // A plain open (no start, QR or destination in the link) begins outside, looking at A Block's main entrance (game
  // look); zooming in onto a building goes inside by itself (onZoomIndoor).
  const [viewPref, setViewPref] = useState(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    return q.has('outside') || (CINEMATIC && !q.has('from') && !q.has('at') && !q.has('to') && !q.has('view')) ? 'out' : null;
  });
  const setOutdoorOn = (on) => setViewPref(on ? 'out' : 'in');
  const [highlightType, setHighlightType] = useState(null);

  // ---- parking ----------------------------------------------------------
  const [saved, setSaved] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [parkBusy, setParkBusy] = useState(false);
  const [parkErr, setParkErr] = useState(null);
  useEffect(() => { api.parking.get().then(setSaved).catch(() => {}); }, []);
  async function saveCar(slot) {
    setParkBusy(true); setParkErr(null);
    try { setSaved(await api.parking.save(slot.slotId)); window.setTimeout(() => setSelectedSlot((cur) => (cur && cur.slotId === slot.slotId ? null : cur)), 2000); } catch (e) { setParkErr(e.message); } finally { setParkBusy(false); }
  }
  async function clearCar() { setParkBusy(true); try { await api.parking.clear(); setSaved(null); } catch (e) { setParkErr(e.message); } finally { setParkBusy(false); } }
  function returnToVehicle() {
    if (!saved) return;
    const id = `slot-${saved.slot_id}`;
    if (!placeById.get(id)) { setParkErr('That bay is no longer on the map. Look for it on the parking deck.'); return; }
    directionsTo(id);
  }
  function pickSlot(slot) { setSelectedSlot(slot); if (!isMobile) setTab('parking'); }

  // ---- route --------------------------------------------------------------
  const s = getPlace(start), d = getPlace(dest);
  const startOutside = useMemo(() => !!s && !onPlates(s.floor, s.x, s.y), [s]);
  const outdoorOn = viewPref ? viewPref === 'out' : !CINEMATIC && startOutside;
  const firstStart = useRef(true);
  useEffect(() => { if (firstStart.current) { firstStart.current = false; return; } setViewPref(null); }, [start]);   // a new start point: by location again
  const storesFor = useCallback((f) => model.unitsByFloor[f] || [], [model]);
  const plan = useMemo(() => planJourney({ start: s, dest: d, mode: transportPref, storesFor }), [s, d, transportPref, storesFor]);

  // A new plan starts at its first step, on the floor that step is on.
  const keepFloorRef = useRef(null);                 // floor to stay on after a journey ends
  useEffect(() => {
    setStepIdx(0); setPanelCore(null); setArrived(false); setWalkProgress(0); setWalkPlaying(false);
    clearTransportTimer(); setLiftExit(null); setRideTo(null);
    // Re-planning from inside a lift (another floor chosen): you are still in the cabin.
    setGuidePhase(navigatingRef.current && plan?.ok && plan.steps[0]?.type === 'lift' ? 'cabin' : 'walk');
    if (keepFloorRef.current) { setFloor(keepFloorRef.current); keepFloorRef.current = null; }
    else if (plan?.ok && plan.steps.length) setFloor(stepFloor(plan.steps[0]));
    else if (s) setFloor(s.floor);
  }, [plan, start]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!plan?.ok || plan.same) setNavigating(false); }, [plan]);

  const step = plan?.ok ? plan.steps[stepIdx] || null : null;
  const walkHere = plan?.ok ? walkOnFloor(plan, floor) : null;
  const route = walkHere?.path || null;

  const transportTimerRef = useRef(null);
  const navigatingRef = useRef(false); navigatingRef.current = navigating;
  function clearTransportTimer() { if (transportTimerRef.current) { window.clearTimeout(transportTimerRef.current); transportTimerRef.current = null; } }
  useEffect(() => () => { if (transportTimerRef.current) window.clearTimeout(transportTimerRef.current); }, []);

  // Go to a journey step. While navigating, boarding a lift cuts to the inside
  // of the cabin; arriving by lift ('exit') opens the doors and the guide steps
  // out, then waits there until the person taps "Start walking".
  function goToStep(i, phase) {
    if (!plan?.ok || i < 0 || i >= plan.steps.length) return;
    const next = plan.steps[i];
    const ph = phase || (navigatingRef.current && next.type === 'lift' ? 'cabin' : 'walk');
    clearTransportTimer();
    setStepIdx(i);
    setFloor(stepFloor(next));
    setOverview(false);
    setWalkProgress(0);
    setRideTo(null);
    const car = plan.steps[i - 1];
    if (ph === 'exit' && next.type === 'walk' && next.path?.length && car?.type === 'lift') {
      const p0 = pointAlongPath(next.path, 0);
      // The guide steps out of the real lift car, which opens its doors on the walkway side.
      setLiftExit({ point: p0.point, heading: p0.heading, floor: stepFloor(next), core: [car.x, car.y] });
      setViewMode('2d');   // step out into a top view: the guide standing at the doors, then "I'm on this floor"
      setWalkPlaying(false);
      setGuidePhase('exit');
      transportTimerRef.current = window.setTimeout(() => { transportTimerRef.current = null; setGuidePhase('ready'); }, EXIT_MS);
    } else {
      setLiftExit(null);
      setWalkPlaying(next?.type === 'walk' && (ph === 'walk' || ph === 'exit'));
      setGuidePhase(ph === 'exit' ? 'walk' : ph);
    }
    if (ph === 'cabin') { setViewMode('3d'); setFadeKey((k) => k + 1); }
  }
  // Doors shut, floor counter runs for a few seconds, then `done`.
  function rideThen(toFloor, done) {
    clearTransportTimer();
    setWalkPlaying(false); setRideTo(toFloor); setGuidePhase('ride');
    transportTimerRef.current = window.setTimeout(() => { transportTimerRef.current = null; setFadeKey((k) => k + 1); done(); }, RIDE_MS);
  }
  // The guide has walked up to the lift doors and waits there. Pressing a floor button steps inside,
  // the doors close and the ride takes about five seconds.
  function pickLiftFloor(f) {
    if (!plan?.ok) return;
    const i = stepIdx + 1, nxt = plan.steps[i];
    if (!nxt || nxt.type !== 'lift') return;
    goToStep(i, 'cabin');
    if (f === nxt.to) rideThen(nxt.to, () => { if (i + 1 < plan.steps.length) goToStep(i + 1, 'exit'); else setFloor(nxt.to); });
    else rideThen(f, () => setStart(`lift-${nxt.coreId}-${f}`));
  }
  function startWalkingFromLift() { clearTransportTimer(); setViewMode('3d'); setGuidePhase('walk'); setWalkPlaying(true); }

  function advance() {
    if (!plan?.ok) return;
    const more = stepIdx + 1 < plan.steps.length;
    if (step?.type === 'lift' && navigating) {
      if (guidePhase === 'ride') return;
      rideThen(step.to, () => { if (more) goToStep(stepIdx + 1, 'exit'); else setFloor(step.to); });
      return;
    }
    if (more) goToStep(stepIdx + 1, 'walk');
    else if (step?.type !== 'walk') setFloor(step.to);
  }
  function chooseLiftFloor(f) {
    if (!step || step.type !== 'lift') return;
    if (f === step.to) { advance(); return; }
    if (!navigating) { setStart(`lift-${step.coreId}-${f}`); return; }
    if (guidePhase === 'ride') return;
    rideThen(f, () => setStart(`lift-${step.coreId}-${f}`));
  }
  // Change between the top view and the follow view with a short fade: the camera never flies through walls.
  function cutTo(mode) { if (viewMode !== mode) setFadeKey((k) => k + 1); setViewMode(mode); }
  // A route is picked: show it from above, indoors, for three seconds, then start walking in the follow view. The
  // seconds stop while the search or a room page is open, and start again for a changed start or destination.
  useEffect(() => {
    setCountdown(null);
    if (navigatingRef.current || !plan?.ok || plan.same) return undefined;
    exitRoam(); cutTo('2d');
    const begin = () => setCountdown(3);
    if (window.__navispaceSplashOpen) {              // opened from a link: after the loading screen
      window.addEventListener('navispace:splash-exit', begin, { once: true });
      return () => window.removeEventListener('navispace:splash-exit', begin);
    }
    begin();
    return undefined;
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const startRef = useRef(null); startRef.current = startNavigation;
  useEffect(() => {
    if (countdown == null || picker || sheet || tab !== 'map') return undefined;
    const t = window.setTimeout(() => { if (countdown > 1) setCountdown(countdown - 1); else startRef.current(); }, 1000);
    return () => window.clearTimeout(t);
  }, [countdown, picker, sheet, tab]);
  function startNavigation() {
    if (!plan?.ok || plan.same) return;
    exitRoam(); setCountdown(null);
    goToStep(0, plan.steps[0]?.type === 'lift' ? 'cabin' : 'walk');
    if (plan.steps[0]?.type !== 'lift') cutTo('3d');
    setNavigating(true); setArrived(false); setSheet(null); setTab('map');
    api.track('navigate_start', { storeId: d?.storeId || undefined });
  }
  function arrive() {
    setArrived(true); setFloor(d.floor);
    api.track('navigate_arrive', { storeId: d?.storeId || undefined });
  }
  // "Glad to guide you" stays for three seconds, then the route closes by itself.
  const endRef = useRef(null); endRef.current = endJourney;
  useEffect(() => {
    if (!arrived) return undefined;
    const t = window.setTimeout(() => endRef.current(), 3000);
    return () => window.clearTimeout(t);
  }, [arrived]);
  function exitNavigation() { clearTransportTimer(); setNavigating(false); setArrived(false); setOverview(false); setWalkPlaying(false); setWalkProgress(0); setGuidePhase('walk'); setLiftExit(null); setRideTo(null); }
  // Journey over (arrived, or closed): back to the map of the floor you are on, no route, no pins. Having arrived,
  // you are at the destination now: the guide stays there and the next route starts from it.
  function endJourney() {
    keepFloorRef.current = arrived && d ? d.floor : floor;
    if (arrived && d && !d.hidden) { setStartRaw(d.id); setStartKnown(true); }
    else if (navigating && viewMode !== '2d') setFadeKey((k) => k + 1);
    setSheet(null); setHighlightType(null); setDest(null); exitNavigation(); setPanelCore(null);
  }
  function clearRoute() { setDest(null); exitNavigation(); setPanelCore(null); }
  function swapEnds() { if (s && d && !d.hidden) { setStart(d.id); setDest(s.id); } }
  function freeNavigateFloor(f) { if (roam && f !== floor) exitRoam(); setFloor(f); setTouring(false); }

  // ---- tour: look around the floor without a destination --------------------
  // ‹ › step along the corridors, the tour itself takes a round of the whole floor
  // (pause / resume any time), and "Front view" on a store page stands you in front of it.
  const [roam, setRoam] = useState(null);      // { point, heading, tick, settle, eyeZ?, pitch?, fov?, label, placeId? }
  const [touring, setTouring] = useState(false);
  const [toured, setToured] = useState(false);   // a tour is under way (paused) → the button says "Resume"
  const [tourSpeed, setTourSpeed] = useState(1);
  const tourRef = useRef({ floor: null, seq: null, i: 0 });
  const floorRef = useRef(floor); floorRef.current = floor;
  function exitRoam() { setRoam(null); setTouring(false); setToured(false); tourRef.current = { floor: null, seq: null, i: 0 }; }
  function toggleRoam() {
    if (roam) { exitRoam(); return; }
    if (navigatingRef.current) return;
    const near = s && s.floor === floor ? s.door || [s.x, s.y] : null;
    const r = startRoam(floor, near, [FLOOR_BOUNDS.x, FLOOR_BOUNDS.y]);
    if (!r) return;
    setViewMode('3d'); setSheet(null); setPanelCore(null); setTab('map');
    setRoam({ point: r.point, heading: r.heading, tick: 1, settle: 0, label: 'Tour' });
    const g = roamGraph(floor);
    tourRef.current = { floor, seq: buildTour(g, nearestRoamNode(g, r.point)), i: 0 };
    setToured(true); setTouring(true);               // the tour sets off at once; pause or step with the bar
  }
  // In a shop's front view, ‹ › go to the previous / next shopfront along the corridors.
  function frontStep(dir) {
    const all = storesList.filter((x) => x.mapped && x.door && !x.decor);
    const open = all.filter((x) => !x.vacant);
    const list = open.length >= 2 ? open : all;               // browse real shops; empty units only when there is nothing else
    if (list.length < 2) return;
    const g = roamGraph(floor), tour = buildTour(g, g.nodes.keys().next().value);
    const ranked = list.map((x) => ({ x, r: nearestTourIndex(tour, x.door) })).sort((a, b) => a.r - b.r || (a.x.id < b.x.id ? -1 : 1)).map((o) => o.x);
    const i = ranked.findIndex((x) => x.id === roam.placeId);
    frontView(ranked[(i + (dir >= 0 ? 1 : -1) + ranked.length) % ranked.length].id);
  }
  function leaveFront() {
    const g = roamGraph(floor), key = nearestRoamNode(g, roam.point);
    setRoam((r) => ({ ...r, point: g.nodes.get(key), tick: (r.tick || 0) + 1, eyeZ: undefined, pitch: 0, fov: undefined, placeId: null, label: 'Tour' }));
  }
  function roamStep(dir) {
    if (!roam) return;
    if (roam.placeId) { frontStep(dir); return; }
    setTouring(false);                                   // moving by hand pauses the tour
    const g = roamGraph(floor);
    const m = stepRoam(g, nearestRoamNode(g, roam.point), sceneRef.current?.getFacing?.() ?? roam.heading, dir);
    if (!m) return;
    setRoam((r) => {
      const fromFront = r.eyeZ != null;                  // leaving a shop's front view: back to eye level
      return { ...r, point: m.point, heading: m.heading, settle: (r.settle || 0) + 1, label: 'Tour', placeId: null,
        ...(fromFront ? { tick: (r.tick || 0) + 1, eyeZ: undefined, pitch: 0, fov: undefined } : {}) };
    });
  }
  function toggleTour() {
    if (touring) { setTouring(false); return; }
    if (!roam) return;
    const g = roamGraph(floor), t = tourRef.current, cur = t.seq && t.floor === floor ? t.seq[t.i] : null;
    if (!cur || Math.hypot(cur.point[0] - roam.point[0], cur.point[1] - roam.point[1]) > 2.5) {
      tourRef.current = { floor, seq: buildTour(g, nearestRoamNode(g, roam.point)), i: 0 };   // paused somewhere else: start a fresh round from here
    }
    setRoam((r) => (r.eyeZ != null ? { ...r, tick: (r.tick || 0) + 1, eyeZ: undefined, pitch: 0, fov: undefined, placeId: null, label: 'Tour' } : r));
    setToured(true); setTouring(true);
  }
  useEffect(() => {
    if (!touring) return undefined;
    let timer;
    const delay = 820 / tourSpeed;
    const tick = () => {
      const t = tourRef.current;
      if (!t.seq || t.floor !== floorRef.current) { setTouring(false); return; }
      if (t.i + 1 >= t.seq.length) { setTouring(false); setToured(false); return; }        // round complete
      t.i += 1;
      const v = t.seq[t.i];
      setRoam((r) => (r ? { ...r, point: v.point, heading: v.heading } : r));
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, delay);
    return () => window.clearTimeout(timer);
  }, [touring, tourSpeed]);
  function frontView(placeId) {
    const p = placeById.get(placeId);
    if (!p) return;
    const c = typeof document !== 'undefined' ? document.querySelector('.map canvas, .mMapArea canvas') : null;
    const aspect = c?.clientHeight ? c.clientWidth / c.clientHeight : (typeof window !== 'undefined' && window.innerHeight ? window.innerWidth / window.innerHeight : 1.6);
    const pose = frontViewPose(p, aspect);
    if (!pose) return;
    setFloor(p.floor); setSheet(null); setViewMode('3d'); setTab('map'); setTouring(false); setToured(false);
    tourRef.current = { floor: null, seq: null, i: 0 };
    setRoam((r) => ({ point: pose.point, heading: pose.heading, eyeZ: pose.eyeZ, pitch: pose.pitch, fov: pose.fov, tick: (r?.tick || 0) + 1, settle: r?.settle || 0, label: p.name, placeId: p.id }));
  }

  // ---- selection / sheets --------------------------------------------------
  function openStore(placeOrStoreId) {
    const p = typeof placeOrStoreId === 'string' ? (placeById.get(placeOrStoreId) || model.placeByStore.get(placeOrStoreId)) : placeOrStoreId;
    if (!p) return;
    setFloor(p.floor); setSheet({ type: 'store', id: p.id });
    if (isMobile) setTab('map');
  }
  function openOffer(id) { setSheet({ type: 'offer', id }); }
  const resumeWalkRef = useRef(false);
  function openPromotion(p) {
    if (navigating && walkPlaying) { resumeWalkRef.current = true; setWalkPlaying(false); }   // don't walk away while reading an ad
    setSheet({ type: 'promotion', id: p.id }); if (isMobile) setTab('map');
  }
  function closeSheet() {
    setSheet(null);
    if (resumeWalkRef.current) { resumeWalkRef.current = false; if (navigatingRef.current) setWalkPlaying(true); }
  }
  function directionsTo(id) { exitRoam(); resumeWalkRef.current = false; setSheet(null); setDest(id); exitNavigation(); setTab('map'); }
  function startFrom(id) { exitRoam(); setSheet(null); setStart(id); exitNavigation(); setTab('map'); }
  function pickOnMap(id) {
    const p = placeById.get(id);
    if (hunt && huntBoard) { setHuntPick({ storeId: p?.storeId || null, n: Date.now() }); return; }   // Panda Hunt: a tap checks the store
    if (p) setSheet({ type: 'store', id });
  }
  function showFacility(f) {
    if (f.floor) setFloor(f.floor);
    setTab('map');
    const kind = /lift/.test(f.kind) ? 'lift' : /restroom|washroom/.test(f.kind) ? 'restroom' : null;
    if (kind) setHighlightType(kind);
  }
  function showFloor(code) { setFloor(code); setTab(isParking(code) && !isMobile ? 'parking' : 'map'); if (!isParking(code)) setSelectedSlot(null); }
  function showSlot(slot) { setFloor(slot.floor); setSelectedSlot(slot); setTab(isMobile ? 'map' : 'parking'); }

  // Nearest restroom / fire exit to where you are (your start). Same floor first;
  // otherwise the closest floor that has one (the basements have no restroom, so
  // that means a lift up to G). Open to everyone, saved car or not.
  function nearestFacility(kind) {
    if (!s) return null;
    const [sx, sy] = s.door || [s.x, s.y];
    let best = null, bs = Infinity;
    for (const p of places) {
      if (p.facility !== kind) continue;
      const sc = Math.abs(floorIndex(p.floor) - floorIndex(s.floor)) * 1000 + Math.hypot((p.door?.[0] ?? p.x) - sx, (p.door?.[1] ?? p.y) - sy);
      if (sc < bs) { bs = sc; best = p; }
    }
    return best;
  }
  function goNearest(kind) {
    const p = nearestFacility(kind);
    if (!p) return;
    setHighlightType(kind === 'restroom' ? 'restroom' : null);
    directionsTo(p.id);
  }

  // Rough walking distance from where you are (only when that is known).
  const distanceTo = useMemo(() => {
    if (!startKnown || !s) return null;
    return (p) => Math.round((Math.hypot(p.x - s.x, p.y - s.y) + Math.abs(floorIndex(p.floor) - floorIndex(s.floor)) * 15) * M);
  }, [startKnown, s]);

  // ---- real-time walking simulation --------------------------------------
  useEffect(() => {
    if (!navigating || arrived || step?.type !== 'walk' || overview || !walkPlaying || !step.path?.length) return undefined;
    const started = performance.now();
    const initial = walkProgress;
    const speedMps = WALK_SPEED_MPS * walkSpeed;
    const duration = Math.max(1200, ((step.length * M) * (1 - initial) / speedMps) * 1000);
    const tick = (now) => {
      const p = Math.min(1, initial + (now - started) / duration * (1 - initial));
      setWalkProgress(p);
      if (p < 1) walkAnimRef.current = requestAnimationFrame(tick);
      else setWalkPlaying(false);
    };
    walkAnimRef.current = requestAnimationFrame(tick);
    return () => { if (walkAnimRef.current) cancelAnimationFrame(walkAnimRef.current); };
  }, [navigating, arrived, stepIdx, step?.type, step?.path, step?.length, overview, walkPlaying, walkSpeed]);

  // Dragging the panda: pause while dragging, put it where the finger is, resume afterwards if it was walking.
  const scrubPath = useMemo(() => (step?.type === 'walk' ? trimDoorLink(step.path) : null), [step]);
  const scrubWasPlaying = useRef(false);
  const onScrub = useCallback((f, phase) => {
    if (phase === 'start') { scrubWasPlaying.current = walkPlaying; setWalkPlaying(false); return; }
    if (phase === 'end') { if (scrubWasPlaying.current) setWalkPlaying(true); return; }
    if (f != null) setWalkProgress(Math.min(0.999, Math.max(0, f)));
  }, [walkPlaying]);
  // Walk to the corridor spot in front of the door and stop there facing along the corridor (no last turn).
  // On a ramp the guide is lifted with the ramp's slope; while climbing a staircase it follows the flight.
  const walkPose0 = useMemo(() => {
    const p = pointAlongPath(trimDoorLink(step?.type === 'walk' ? step.path : route), walkProgress);
    const f = step?.type === 'walk' ? step.floor : floor, pt = p.point;
    const r = pt && walkRects.find((w) => w.floor === f && w.kind === 'ramp' && pt[0] >= w.x0 && pt[0] <= w.x1 && pt[1] >= w.y0 && pt[1] <= w.y1);
    if (!r) return p;
    const horiz = r.x1 - r.x0 >= r.y1 - r.y0, t = horiz ? (pt[0] - r.x0) / (r.x1 - r.x0) : (pt[1] - r.y0) / (r.y1 - r.y0);
    return { ...p, z: 0.02 + 0.08 * Math.max(0, Math.min(1, t)) };
  }, [step, route, walkProgress, floor]);
  const [climb, setClimb] = useState(null);         // { t, pose } while the guide climbs a staircase
  const walkPose = climb?.pose || walkPose0;
  const walkRemaining = step?.type === 'walk' ? Math.max(0, Math.round((step.length * (1 - walkProgress)) * M)) : 0;
  const stepGuidePose = useMemo(() => {
    if (step?.type !== 'lift' || !route?.length) return null;
    return pointAlongPath(route, 1);
  }, [step, route]);

  // ---- camera -------------------------------------------------------------
  const huntPts = useMemo(() => (huntBoard && floor === huntBoard.floor
    ? [...huntBoard.candidates].map((id) => model.placeByStore.get(id)).filter((p) => p && p.floor === floor).map((p) => [p.x, p.y]) : []), [huntBoard, floor, model]);
  const focus = useMemo(() => {
    if (huntPts.length && !route) return boundsOf(huntPts, 2);               // Panda Hunt: frame the suspects
    if (route) return boundsOf(d && d.floor === floor && walkHere?.toId === d.id ? [...route, [d.x, d.y]] : route, isMobile ? 3.5 : 2);   // room for the end labels
    if (step && step.type !== 'walk' && floor === step.from) return { x: step.x, y: step.y, halfX: 6, halfY: 6 };
    const sel = sheet?.type === 'store' ? placeById.get(sheet.id) : selectedSlot;
    if (sel && sel.floor === floor) return { x: sel.x, y: sel.y, halfX: 6.5, halfY: 6.5 };
    if (s && s.floor === floor && (d || startKnown)) return { x: s.door?.[0] ?? s.x, y: s.door?.[1] ?? s.y, halfX: 7, halfY: 7 };
    // Opening view: the middle of the site. A phone shows the central part of the plan
    // (readable names; pan sideways for the wings), a desktop the whole floor.
    const own = blocks.find((b) => b.floors.includes(floor));   // an upper floor: the block it belongs to
    if (own && !isMobile) return { x: (own.x0 + own.x1) / 2, y: (own.y0 + own.y1) / 2, halfX: (own.x1 - own.x0) / 2, halfY: (own.y1 - own.y0) / 2 };
    if (isMobile) {   // a phone opens on the main block, centred (other blocks are a pan away)
      const b = own || blocks[0];
      if (b) { const w = b.x1 - b.x0, h = b.y1 - b.y0; return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 - h * 0.05, halfX: w * 0.42, halfY: h * 0.42 }; }
      return { x: FLOOR_BOUNDS.x, y: FLOOR_BOUNDS.y - FLOOR_BOUNDS.halfY * 0.2, halfX: FLOOR_BOUNDS.halfX * 0.6, halfY: FLOOR_BOUNDS.halfY * 0.5 };
    }
    return { x: FLOOR_BOUNDS.x, y: FLOOR_BOUNDS.y - FLOOR_BOUNDS.halfY * 0.1, halfX: FLOOR_BOUNDS.halfX * 0.78, halfY: FLOOR_BOUNDS.halfY * 0.75 };
  }, [route, step, s, d, floor, walkHere, startKnown, isMobile, sheet, selectedSlot, placeById, huntPts]);

  // Pixels of map hidden under the phone's top card (FROM/TO card, or just the floor title).
  const inset = navigating || tab !== 'map' || hunt ? 64 : 118;
  // Outdoor view only while browsing: picking a destination or walking a route goes back inside.
  const outdoorView = outdoorOn && !navigating && !dest && !roam && (viewPref === 'out' || viewMode !== '2d');   // the 2D plan is always the plan
  // Follow view with no route: the guide stands at the start point (on another floor: in its nearest corridor) and
  // the camera is behind him, looking into the building.
  const idlePose = useMemo(() => {
    if (!CINEMATIC) return null;
    const at = s && s.floor === floor ? s.door || [s.x, s.y] : null;
    let near = at;
    if (at && viewPref === 'in' && !onPlates(floor, ...at)) {        // asked for indoors, but the start is outside: just inside, then
      const inside = [...roamGraph(floor).nodes.values()].filter((p) => onPlates(floor, p[0], p[1], -0.6));
      near = inside.sort((p, q) => Math.hypot(p[0] - at[0], p[1] - at[1]) - Math.hypot(q[0] - at[0], q[1] - at[1]))[0] || at;
    }
    const point = near ? nearestOnWalkways(floor, near).point : startRoam(floor, null, [FLOOR_BOUNDS.x, FLOOR_BOUNDS.y])?.point;
    if (point) return { point, heading: faceIn(floor, point) };
    const hall = plates.filter((p) => p.floor === floor).sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0))[0];   // a floor with no corridors yet: the middle of it
    return hall ? { point: [(hall.x0 + hall.x1) / 2, (hall.y0 + hall.y1) / 2], heading: Math.PI / 2 } : null;
  }, [s, floor, viewPref, FLOOR_BOUNDS]);
  const standing = !!idlePose && !navigating && !roam && !dest && !sheet && !panelCore && !highlightType && !outdoorView && viewMode !== '2d';
  const camState = useMemo(() => {
    if (standing) return { mode: 'walk', idle: true, point: idlePose.point, heading: idlePose.heading, walkId: 'idle', focus, moving: false, remaining: 99 };
    if (roam && !navigating) {
      return { mode: 'walk', pov: 'first', roam: true, point: roam.point, heading: roam.heading, walkId: `roam-${floor}`, viewId: floor,
        tick: roam.tick, settle: roam.settle, eyeZ: roam.eyeZ, pitch: roam.pitch, fov: roam.fov, moving: touring, remaining: 99, focus };
    }
    if (navigating && arrived && d && floor === d.floor) {
      // Stay where the walk ended (in front of the door, facing along the corridor): no swing round.
      if (step?.type === 'walk' && step.floor === floor && step.path?.length > 1 && viewMode !== '2d') {
        const end = pointAlongPath(trimDoorLink(step.path), 1);
        return { mode: 'walk', point: end.point, heading: end.heading, walkId: stepIdx, focus, moving: false, remaining: 0 };
      }
      return { mode: 'arrival', focus: { x: d.x, y: d.y, halfX: 5.5, halfY: 5.5 } };
    }
    if (navigating && step && !overview) {
      if (step.type === 'lift' && floor === step.from && (guidePhase === 'cabin' || guidePhase === 'ride')) {
        return { mode: 'lift', focus };
      }
      if (step.type === 'walk' && floor === step.floor && step.path?.length > 1) {
        const pose = walkPose.point ? walkPose : pointAlongPath(step.path, 0);
        const base = { point: pose.point, heading: pose.heading, z: pose.z || 0, walkId: stepIdx, focus };
        if (guidePhase === 'exit' || guidePhase === 'ready') return { mode: 'exit', ...base, exitFrom: liftExit?.core };
        return { mode: 'walk', ...base, moving: walkPlaying, remaining: step.length * (1 - walkProgress) };
      }
      if (step.type !== 'walk' && floor === step.from) {
        const door = route ? route.at(-1) : [step.x, step.y];
        return { mode: 'transit', focus: { x: (step.x + door[0]) / 2, y: (step.y + door[1]) / 2, halfX: 4.5, halfY: 4.5 } };
      }
    }
    if (outdoorView) {
      // Outside view: the whole campus from a low three-quarter angle, like the aerial photo. On a phone the
      // buildings sit in the middle of the map (nothing covers its top any more), seen a little more from above
      // and with a wider lens, so the tall, narrow screen holds all three blocks.
      if (isMobile) return { mode: 'overview', outdoor: true, inset: 0, polar: 46 * Math.PI / 180, fov: 44, fill: 0.8, focus: CINEMATIC && s ? { x: s.x, y: s.y + 10, halfX: 20, halfY: 16 } : { x: FLOOR_BOUNDS.x, y: FLOOR_BOUNDS.y + FLOOR_BOUNDS.halfY * 0.26, halfX: FLOOR_BOUNDS.halfX * 0.62, halfY: FLOOR_BOUNDS.halfY * 0.5 } };
      if (CINEMATIC && s) return { mode: 'overview', outdoor: true, focus: { x: s.x, y: s.y + 12, halfX: 34, halfY: 20 } };   // the start's building, its entrance in front
      return { mode: 'overview', outdoor: true, focus: { x: FLOOR_BOUNDS.x, y: FLOOR_BOUNDS.y + FLOOR_BOUNDS.halfY * 0.1, halfX: FLOOR_BOUNDS.halfX * 0.9, halfY: FLOOR_BOUNDS.halfY * 0.55 } };
    }
    return { mode: 'overview', focus };
  }, [navigating, arrived, d, s, floor, step, overview, focus, route, walkPose, guidePhase, walkPlaying, liftExit, roam, touring, stepIdx, viewMode, outdoorView, isMobile, standing, idlePose]);
  const cam = useMemo(() => ({ inset, ...camState }), [camState, inset]);      // a view's own inset (the phone's outdoor view: none) wins

  // Where you are: FROM, or while navigating, the start of the current step.
  const youAreHere = useMemo(() => {
    if (navigating && !arrived && viewMode === '2d') {   // top view has no guide: show a plain dot where you are
      if (guidePhase === 'exit' || guidePhase === 'ready') return null;   // the guide is standing there instead
      return step?.type === 'walk' && step.floor === floor && step.path ? walkPose.point || step.path[0] : null;
    }
    if (navigating && !arrived) return null;   // the panda shows where you are; start / lift pins stay fixed
    if (navigating && !arrived && step) {
      if (step.type === 'walk' && step.floor === floor && step.path) return walkPose.point || step.path[0];
      if (step.type !== 'walk' && step.from === floor) return route ? route.at(-1) : [step.x, step.y];
      return null;
    }
    if (arrived || standing) return null;              // the guide stands there
    return s && s.floor === floor ? s.door || [s.x, s.y] : null;
  }, [navigating, arrived, step, floor, s, route, walkPose, guidePhase, viewMode, standing]);

  // "You are here" only when we actually know it (QR scan or a chosen FROM);
  // otherwise name the assumed start, e.g. "Main Entrance".
  // While navigating, only the first step still starts where you were known to be.
  const youLabel = viewMode === '2d' ? '' : navigating && step
    ? (stepIdx === 0 && startKnown ? 'You are here' : step.type === 'walk' ? step.fromName : `${step.type === 'lift' ? `Lift ${step.coreId}` : step.type === 'stairs' ? (step.name || 'Stairs') : 'Escalator'}`)
    : startKnown ? 'You are here' : `${s?.name || 'Start'}`;
  const dist = walkHere ? Math.round(walkHere.length * M) : 0;
  const totalDist = plan?.ok ? Math.round(plan.total * M) : 0;
  const shownDestId = d && floor === d.floor ? d.id : null;
  const nextAfterWalk = walkHere && plan?.ok ? plan.steps[plan.steps.indexOf(walkHere) + 1] : null;
  const destLabel = walkHere ? (nextAfterWalk && nextAfterWalk.type !== 'walk'
    ? `${nextAfterWalk.type === 'lift' ? `Lift ${nextAfterWalk.coreId}` : nextAfterWalk.type === 'stairs' ? (nextAfterWalk.name || 'Stairs') : 'Escalator'} → ${nextAfterWalk.to}` : walkHere.toName) : null;
  // Walk to the lift is finished: the guide stands at the doors, floor buttons are shown.
  const nextStep = navigating && plan?.ok && step?.type === 'walk' ? plan.steps[stepIdx + 1] : null;
  // Reaching a staircase on foot: the guide climbs the up flight (or goes down the well), then the
  // walk carries on from the stairs on the next floor — no extra tap needed.
  useEffect(() => {
    if (!navigating || arrived || climb || step?.type !== 'walk' || nextStep?.type !== 'stairs' || walkPlaying || walkProgress < 0.999 || floor !== step.floor) return undefined;
    const st = STAIRS.find((x) => x.floor === step.floor && (x.group || x.id) === nextStep.coreId);
    if (!st) return undefined;
    const up = floorIndex(nextStep.to) > floorIndex(nextStep.from);
    const dx = st.x - st.at[0], dy = st.y - st.at[1], alongX = Math.abs(dx) > Math.abs(dy);
    const len = alongX ? st.w : st.d, wid = alongX ? st.d : st.w, sgn = Math.sign(alongX ? dx : dy) || 1;
    const half = (wid - 0.06) / 2, v = (up ? -1 : 1) * (0.03 + half / 2), landD = Math.min(len * 0.28, half * 1.1);
    const u0 = -len / 2 + 0.04, uL = len / 2 - landD, zL = 0.56;
    const P = (u) => (alongX ? [st.x + sgn * u, st.y + v] : [st.x + v, st.y + sgn * u]);
    const pts = [[...st.at, 0], [...P(u0 - 0.3), 0], [...P(u0), 0], [...P(uL), up ? zL : -zL], [...P((uL + len / 2) / 2), up ? zL : -zL]];
    const lens = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1])), total = lens.reduce((a, b) => a + b, 0) || 1;
    const dur = Math.max(1800, (total * M / (WALK_SPEED_MPS * walkSpeed)) * 1000), t0 = performance.now();
    let raf = 0;
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      let d = k * total, i = 0; while (i < lens.length - 1 && d > lens[i]) { d -= lens[i]; i++; }
      const a = pts[i], b = pts[i + 1], f = lens[i] ? Math.min(1, d / lens[i]) : 1;
      setClimb({ pose: { point: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], heading: Math.atan2(b[1] - a[1], b[0] - a[0]), z: a[2] + (b[2] - a[2]) * f } });
      if (k < 1) raf = requestAnimationFrame(tick);
      else { setClimb(null); if (stepIdx + 2 < plan.steps.length) goToStep(stepIdx + 2, 'walk'); else advance(); }
    };
    setWalkPlaying(false);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [navigating, arrived, step, nextStep, walkPlaying, walkProgress, floor]); // eslint-disable-line react-hooks/exhaustive-deps
  const liftDoor = nextStep?.type === 'lift' && walkProgress >= 0.995 && !walkPlaying && !overview && guidePhase === 'walk' ? nextStep : null;
  const destAt = walkHere && nextAfterWalk && nextAfterWalk.type !== 'walk' && nextAfterWalk.x != null ? [nextAfterWalk.x, nextAfterWalk.y] : null;   // the lift / escalator itself
  const storesList = model.unitsByFloor[floor] || [];
  const landmark = useMemo(() => {
    const doors = storesList.filter((x) => x.mapped && x.door && !x.vacant);
    return ([px, py]) => {
      let best = null, bd = 1.6;
      for (const x of doors) { const dd = Math.hypot(x.door[0] - px, x.door[1] - py); if (dd < bd) { bd = dd; best = x.name; } }
      return best;
    };
  }, [storesList]);
  // Turn-by-turn, live: walked legs drop off and the current leg counts down as the panda walks.
  const walkedSoFar = useMemo(() => {
    if (!walkHere || step?.type !== 'walk') return null;
    const t = trimDoorLink(walkHere.path); let L = 0; for (let i = 1; i < t.length; i++) L += Math.hypot(t[i][0] - t[i - 1][0], t[i][1] - t[i - 1][1]);
    return Math.round(L * walkProgress * 20) / 20;            // 5 cm steps: no re-render storm
  }, [walkHere, step, walkProgress]);
  const steps = useMemo(() => (walkHere ? turnByTurn(walkHere.path, walkHere.toName, M, landmark, walkedSoFar) : []), [walkHere, landmark, walkedSoFar]);
  const activeCore = step && step.type !== 'walk' && floor === step.from ? step.coreId : panelCore?.id;
  const offerStoreIds = useMemo(() => new Set(model.offers.map((o) => o.store_id)), [model]);
  const routeFloors = useMemo(() => (plan?.ok ? [...new Set(plan.steps.flatMap((x) => (x.type === 'walk' ? [x.floor] : [x.from, x.to])))] : []), [plan]);
  const floorRow = model.floorByCode[floor];
  const parkingHere = isParking(floor) ? model.parkingByFloor[floor] : null;

  // Walking and street view: inside or outside is decided in the 3D scene, by where the camera actually is
  // (the rooms stay, the buildings' outside appears round you); `outdoor` is the campus view only.
  const walkingNow = navigating && !arrived && viewMode !== '2d' && !outdoorView && step?.type === 'walk' && floor === step.floor;
  const miniMap = REALISTIC && !CINEMATIC && walkingNow          // the game look walks without the small map
    ? <MiniMap floor={floor} stores={storesList} route={route} pose={walkPose} dest={d && d.floor === floor ? [d.x, d.y] : null} small={isMobile}
      cine={CINEMATIC} progress={CINEMATIC ? walkProgress : null} />
    : null;
  const sceneElement = (<>
    {miniMap}
    {CINEMATIC && <CineBars on={navigating && !arrived && ['cabin', 'ride', 'exit'].includes(guidePhase)} />}
    {CINEMATIC && !isMobile && <Objective show={walkingNow && guidePhase === 'walk'} dest={d?.name} floorName={d && d.floor !== floor ? model.floorByCode[d.floor]?.name : null} />}
    <OfflineNotes />
    <Scene
      ref={sceneRef}
      floor={floor} storesList={storesList} parking={parkingHere} route={arrived ? null : route} destId={shownDestId} onPick={pickOnMap}
      onPickSlot={pickSlot} selectedSlotId={selectedSlot?.slotId} savedSlotId={saved?.slot_id}
      onLift={(id) => setPanelCore({ kind: 'lift', id })} onCore={(kind, id) => setPanelCore({ kind, id })} activeCore={activeCore} destLabel={destLabel} destAt={destAt}
      highlightType={highlightType} viewMode={viewMode} cam={cam}
      isMobile={isMobile} offerIds={offerStoreIds} selectedId={sheet?.type === 'store' ? sheet.id : null}
      youAreHere={youAreHere} youLabel={youLabel} events={model.events} outdoor={outdoorView} hospitalName={model.settings?.hospital_name || ''} onZoomIndoor={CINEMATIC && outdoorView ? zoomIndoor : null}
      walkProgress={walkProgress} walkPose={standing ? idlePose : walkPose} guidePhase={guidePhase} stepGuidePose={stepGuidePose} navigating={navigating} arrived={arrived}
      guideMoving={walkPlaying} guideSpeed={walkSpeed} liftExit={liftExit}
      scrubPath={navigating && !arrived && step?.type === 'walk' && floor === step.floor && guidePhase === 'walk' ? scrubPath : null} onScrub={onScrub}
      liftTrip={step?.type === 'lift' ? { from: step.from, to: rideTo || step.to, floors: step.floors } : null}
      hunt={hunt && huntBoard && floor === huntBoard.floor ? huntBoard : null}
      pin={navigating && arrived && d && floor === d.floor ? { x: d.x, y: d.y, label: d.name } : null}
      startLabel={walkHere && walkHere.length > 3 && (navigating || walkHere.fromName !== s?.name) && !(navigating && (guidePhase === 'exit' || guidePhase === 'ready')) ? walkHere.fromName : null}
    />
  </>);
  const transport = step && step.type !== 'walk' ? (
    <TransportStep step={step} floor={floor} onContinue={advance} onChooseFloor={chooseLiftFloor} onShow={() => goToStep(stepIdx)}
      riding={navigating && guidePhase === 'ride'} rideTo={rideTo}
      flight={step.type === 'escalator' ? [plan.steps.filter((x) => x.type === 'escalator').indexOf(step) + 1, plan.steps.filter((x) => x.type === 'escalator').length] : null} />
  ) : null;

  // Sheets (store page / offer detail), linked to each other.
  let sheetEl = null;
  if (sheet?.type === 'store') {
    const p = placeById.get(sheet.id);
    if (p) sheetEl = (
      <RoomPage place={p} floor={model.floorByCode[p.floor]} events={model.events.filter((e) => e.place?.id === p.id)} isMobile={isMobile}
        onDirections={() => directionsTo(p.id)} onStartHere={() => startFrom(p.id)} onClose={closeSheet}
        onFrontView={!navigating && p.mapped ? () => frontView(p.id) : undefined} />
    );
  }
  const arrival = navigating && arrived && d ? (
    <ArrivalCard place={d} />
  ) : null;
  const navCard = navigating && !arrived ? (
    <MobileNavigationCard plan={plan} stepIdx={stepIdx} step={step} floor={floor} steps={steps} dist={dist} transport={transport}
      onNext={() => goToStep(stepIdx + 1)} onArrive={arrive} onExit={endJourney} overview={overview} setOverview={setOverview}
      onBackToStep={() => goToStep(stepIdx)} desktop={!isMobile} walkPlaying={walkPlaying} walkRemaining={walkRemaining}
      onToggleWalk={() => { if (walkProgress >= 0.995) { setWalkProgress(0); setWalkPlaying(true); } else setWalkPlaying((v) => !v); }} onRestartWalk={() => { setWalkProgress(0); setWalkPlaying(true); setGuidePhase('walk'); }}
      topView={viewMode === '2d'} onToggleTop={() => cutTo(viewMode === '2d' ? '3d' : '2d')} walkSpeed={walkSpeed} setWalkSpeed={setWalkSpeed} guidePhase={guidePhase} onStartWalking={startWalkingFromLift}
      liftDoor={liftDoor} onPickFloor={pickLiftFloor} />
  ) : null;
  const huntHud = hunt && !navigating && !sheetEl ? (
    <HuntHud gameId={hunt.gameId} pick={huntPick} floor={floor} onBoard={onHuntBoard} onGoFloor={freeNavigateFloor}
      onExit={() => { setHunt(null); setHuntBoard(null); setHuntPick(null); }} />
  ) : null;
  const roamBar = roam && !navigating && !sheetEl && !hunt ? (
    <RoamBar desktop={!isMobile} label={roam.label} floorName={floorRow?.name} onBack={() => roamStep(-1)} onForward={() => roamStep(1)}
      touring={touring} toured={toured} onToggleTour={toggleTour} speed={tourSpeed} onSpeed={setTourSpeed} onExit={exitRoam}
      front={!!roam.placeId} onLeaveFront={leaveFront}
      onDetails={roam.placeId ? () => setSheet({ type: 'store', id: roam.placeId }) : null} />
  ) : null;
  // How you look at the map: Follow / Tour / Top, and Follow / Top while walking a route.
  const viewValue = navigating ? (viewMode === '2d' ? 'top' : 'follow') : roam ? 'tour' : viewMode === '2d' ? 'top' : 'follow';
  const viewOptions = navigating ? [['follow', 'Follow view'], ['top', 'Top view']] : [['follow', CINEMATIC ? 'Follow view' : 'Standard view'], ['tour', 'Tour'], ['top', 'Top view']];
  function pickView(v) {
    if (navigating) { cutTo(v === 'top' ? '2d' : '3d'); return; }
    if (v === 'tour') { if (!roam) { setFadeKey((k) => k + 1); toggleRoam(); } return; }
    if (v === 'top') { exitRoam(); cutTo('2d'); return; }
    if (roam) { setFadeKey((k) => k + 1); exitRoam(); }
    setHighlightType(null); setPanelCore(null); setSheet(null);
    cutTo('3d');
  }
  const floorBar = (
    <FloorBar floor={floor} setFloor={pickFloor} block={s ? blockNear(s.x, s.y)?.id : null} navigating={navigating}
      viewValue={viewValue} viewOptions={isMobile ? viewOptions : null} onView={pickView}
      outdoor={outdoorView} />
  );
  // Zoomed right in on a building from outside: go inside, at that building's main entrance.
  function zoomIndoor([x, y]) {
    const b = blockNear(x, y);                                          // the building zoomed onto (or the nearest)
    const entries = anchorPlaces.filter((p) => p.kind === 'entry' && p.floor === 'G');
    const pick = blockEntry(b) || [...entries].sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
    exitRoam();
    if (pick && pick.id !== start) setStart(pick.id);
    setOutdoorOn(false); cutTo('3d');
  }
  // The floor picker. The ground floor is one map shared by every block, so picking "B · Ground floor" also moves
  // you to B Block's main entrance (the floor alone would leave the view where it was, in A Block).
  function pickFloor(code, blockId) {
    const b = blocks.find((k) => k.id === blockId);
    if (b && !b.floors.includes(code) && !dest) { const e = blockEntry(b); if (e && e.id !== start) setStart(e.id); }
    freeNavigateFloor(code);
  }
  // The menu: indoor or outdoor (not while a route is on screen: it is always shown inside).
  const menu = { outdoor: outdoorOn, onOutdoor: (on) => { exitRoam(); setOutdoorOn(on); cutTo('3d'); }, locked: navigating || !!dest };
  const navHeaderCtl = navigating ? (
    <NavHeaderControls floor={floor} destFloor={d?.floor} />
  ) : null;
  // Tapping Map while already on the map: back to the opening view, as after a refresh (outside at A Block's main
  // entrance in the game look; any route, room page or tour is closed).
  function resetToOpening() {
    if (navigating) endJourney();
    exitRoam(); setSheet(null); setPanelCore(null); setHighlightType(null); setPicker?.(null);
    clearRoute();
    setStartRaw(DEFAULT_START); setStartKnown(false);
    setFloor(getPlace(DEFAULT_START)?.floor || 'G');
    setViewPref(CINEMATIC ? 'out' : null); setViewMode('3d');
    window.setTimeout(() => sceneRef.current?.recenter(), 60);
  }
  const pickTab = (id) => { if (id === 'map' && tab === 'map') resetToOpening(); else setTab(id); };
  const shared = {
    model, places: listed, getPlace, start, setStart, dest, setDest, startPlace: s, destPlace: d, onSwap: swapEnds, clearRoute,
    transportPref, setTransportPref, plan, stepIdx, goToStep, dist, totalDist, steps, floor,
    onStartNavigation: startNavigation, navigating,
    tab, setTab, onTab: pickTab, distanceTo, openStore, openOffer, openPromotion, showFacility, showFloor, showSlot,
    parking: { saved, selectedSlot, onSelectSlot: showSlot, onSave: saveCar, onClear: clearCar, onReturn: returnToVehicle, busy: parkBusy, error: parkErr, setFloor: freeNavigateFloor },
    onSearch: (q, results) => api.track('search', { q: q.slice(0, 60), results }),
    onPromoView: (p) => api.track('promotion_view', { storeId: p.store_id, promotionId: p.id }),
    demo: DATA_MODE === 'demo',
    directionsTo, onSelectStart: startFrom, picker, setPicker, countdown, menu, onNearest: goNearest, onShowLifts: () => { setTab('map'); setHighlightType('lift'); },
    qrNote: qrError ? <div className="qrNote" role="alert">That QR code isn't recognised — starting from Main Entrance.<button type="button" onClick={() => setQrError(false)}>OK</button></div>
      : linkError ? <div className="qrNote" role="alert">A place in this link wasn't found — it may have been renamed. Please pick it from the list.<button type="button" onClick={() => setLinkError(false)}>OK</button></div> : null,
  };

  const fade = fadeKey > 0 && typeof document !== 'undefined' ? createPortal(<div key={fadeKey} className="liftFade" aria-hidden="true" />, document.body) : null;

  if (isMobile) {
    return (
      <>
      <MobileShell
        {...shared}
        scene={sceneElement} sceneRef={sceneRef} floorTitle={floorBar} navHeaderCtl={navHeaderCtl} viewMode={viewMode} inLift={cam.mode === 'lift'}
        roaming={!!roam || !!hunt} roamBar={roamBar || huntHud} hunting={!!hunt}
        onSelectDestination={directionsTo}
        sheet={sheetEl} navCard={navCard} arrival={arrival}
      />
      {fade}
      </>
    );
  }

  return (
    <>
    <div className="app">
      <DesktopPanel {...shared} />
      <main>
        <TopBar viewValue={outdoorView ? '' : viewValue} viewOptions={viewOptions} onView={(v) => { setViewPref(null); pickView(v); }} menu={menu} demo={DATA_MODE === 'demo'} />
        <div className="map">
          {shared.qrNote}
          {floorBar}
          {navHeaderCtl && <div className="deskNavHead"><span className="deskNavTo">Navigating to <b>{d?.name}</b></span>{navHeaderCtl}</div>}
          {!roam && !navigating && viewMode === '2d' && <div className="legend">
            <span className="lg lift">Lift</span><span className="lg stairs">Stairs</span>
          </div>}
          {sceneElement}
          {!roam && !arrival && !navigating && viewMode !== '2d' && cam.mode !== 'lift' && <AngleControl sceneRef={sceneRef} />}
          {roamBar}
          {huntHud}
          {!navigating && transport && floor === step.from && <div className="liftPanel">{transport}</div>}
          {panelCore && !(transport && floor === step?.from) && (
            <TransitPanel kind={panelCore.kind} coreId={panelCore.id} floor={floor} onManualFloor={freeNavigateFloor} close={() => setPanelCore(null)} />
          )}
          {navCard && !sheetEl && (
            <div className="deskNav">
              {navCard}
              {model.promotions.length > 0 && <div className="mNavAd deskAd"><PromoSlider promotions={model.promotions} onPromotion={openPromotion} onPromoView={shared.onPromoView} /></div>}
            </div>
          )}
          {arrival}
          {sheetEl}
        </div>
      </main>
    </div>
    {fade}
    </>
  );
}
