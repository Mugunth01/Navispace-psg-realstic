import React, { useMemo, useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { MapControls, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import {
  lifts, escalators, stairs, escalatorFloors, OUTLINE, WALK_W, BOUNDS,
  floorVoids, walkwaySegments, tablesFor, fireExits, isParking, FLOORS, gardens, entrances, plates, SHELL, photoPoints, outsideSegs,
  outdoor as outdoorItems, outsideNow, onIndoorRamp, onPlates,
} from '../data/floors.js';
import { UP, cameraPosition, PRESETS, fitBoundsDistance, FOV_Y_DEG } from '../utils/camera.js';
import { segHitsRect } from '../utils/roam.js';
import { CABIN_ORIGIN, EYE_HEIGHT, RIDE_MS, WALK_SPEED_MPS } from '../utils/guide.js';
import HospitalRooms, { ROOM_WALL_H } from './HospitalRooms.jsx';
import Fixtures from './Fixtures.jsx';
import { Plates, Outdoor, EventPins } from './Outdoor.jsx';
import Exterior from './Exterior.jsx';
import { kindOf } from '../components/hospital/EventsPanel.jsx';
import { signTexture, tileTexture, floorText, asphaltTexture } from './textures.js';
import PerfProbe from './realistic/PerfProbe.jsx';
import { PERF, REALISTIC, CINEMATIC } from './realistic/look.js';
import { HumanModel, WALK_CLIP_MPS } from './cinematic/Human.jsx';
import Interior, { PerimeterWalls } from './cinematic/Interior.jsx';
import { perimeter, namedDoors } from './cinematic/perimeter.js';
import { GlassEntrances } from './cinematic/Entrances.jsx';
import CineEnvironment, { CINE_SKY } from './cinematic/CineEnvironment.jsx';
import { CEIL_H, clearAlong, boardZ } from './cinematic/walls.js';
import { CINE, PITCH_MIN, PITCH_MAX, cameraWalls, followPose } from './cinematic/followCam.js';
import MergeStatic from './realistic/MergeStatic.jsx';
import RealisticEnvironment from './realistic/Environment.jsx';
import SharpnessGovernor from './realistic/SharpnessGovernor.jsx';
import Walkers from './realistic/Walkers.jsx';
import Landmark from './realistic/Landmark.jsx';
import DestBeam from './realistic/DestBeam.jsx';
import { useSharpness, useTier, getTier } from './realistic/tier.js';
import { preloadModels, modelsSettled } from './realistic/models.js';
if (REALISTIC && getTier() === 'high') preloadModels();
import { floorWallSurface } from './realistic/surfaces.js';

// Look: dark navy surroundings, polished light floor, cream store blocks
// with screen-space labels, green wayfinding signs, realistic lifts and
// escalators. Hierarchy: route > start/destination > stores > transport >
// labels > floor.
const MOBILE_TOP_INSET = 0;     // v6: FROM/TO now sits in the header, nothing covers the top of the canvas
const noRay = () => null;
const ROUTE_ORDER = 20;         // renderOrder that keeps the route above everything
const PALETTE = {
  dark: {
    bg: '#0f1b33', slabEdge: '#1a2640', asphalt: '#3a3e45', aisle: '#2f3339', floor: '#e2dccd', grout: 'rgba(120,105,80,.10)', walk: '#f7f4ee', parkFloor: '#c9ccd2', parkWalk: '#e3e5e9',
    wall: '#3a4660', wallCap: '#56647f', voidC: '#2a3852', rim: '#e6f2fa',
    store: '#efe6d2', anchor: '#e8dcc0', side: '#bfaf8c', edge: '#b8a987', decor: '#d6d1c6', parking: '#d7dbe2',
    chip: 'rgba(14,26,46,.92)', chipBorder: '#2b4a7a', chipText: '#fff', hemi: 2.45, sun: 1.45,
  },
  light: {
    bg: '#dfe5ed', slabEdge: '#b9c2ce', asphalt: '#4b5058', aisle: '#3a3e45', floor: '#ece8df', grout: 'rgba(120,105,80,.10)', walk: '#fbf9f4', parkFloor: '#d3d6db', parkWalk: '#eceef1',
    wall: '#9aa6b8', wallCap: '#b8c2d0', voidC: '#9eabbd', rim: '#ffffff',
    store: '#efe6d2', anchor: '#e8dcc0', side: '#cbbe9f', edge: '#b8a987', decor: '#d6d1c6', parking: '#dfe2e8',
    chip: 'rgba(255,255,255,.95)', chipBorder: '#c9d3de', chipText: '#1b2a3c', hemi: 2.45, sun: 1.45,
  },
};

// --------------------------------------------------------------------------
// Camera. App passes a camera *state*:
//   overview  whole floor / whole route, tilted 3D (or the 2D plan)
//   walk      Google-Maps style: low, behind you, facing along the route
//   transit   framed on the lift / escalator you are taking
//   arrival   framed on the destination
// Changes between states are animated; the user can still pan/zoom freely
// until the state changes again.
// Follow view: standing inside the hospital a few steps behind the guide, a little above head
// height (so the walls don't block the view), looking along the corridor. Drag to look around.
const WALK_POLAR = (78 * Math.PI) / 180;   // eye level, as if walking behind the guide inside the building
const WALK_AHEAD = 3.0;
const WALK_EYE = 0.4;                      // look ahead at about head height, not down at the floor
const FP_FOV = 74;
const FP_FOV_MIN = 40, FP_FOV_MAX = 100;
const WALK_MIN_DIST = CINEMATIC ? CINE.min : 2, WALK_MAX_DIST = CINEMATIC ? CINE.max : 34;   // third-person zoom range while walking
const WALK_PITCH_MIN = CINEMATIC ? PITCH_MIN : -0.45, WALK_PITCH_MAX = CINEMATIC ? PITCH_MAX : 0.45;
// Cinematic third-person camera (game style): a few steps behind the guide, a little above his head and off his
// right shoulder, looking just past him down the corridor (52-54 deg lens; wider on a portrait phone). Where it may
// stand is decided in cinematic/followCam.js.
const FOLLOW_FOV = 54, FOLLOW_FOV_PORTRAIT = 70;
const cineFov = (size) => (size.width / Math.max(1, size.height) < 1 ? FOLLOW_FOV_PORTRAIT : FOLLOW_FOV);
const LIFT_FOV = 66;                                   // wide-angle, like looking round a real lift car
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function goalFor(cam, viewMode, size, isMobile, fov, walls = null) {
  const top = viewMode === '2d';
  // Inside the lift cabin: just behind the guide, doors ahead. Drag to look around.
  if (!top && cam?.mode === 'lift') {
    const [ox, oy] = CABIN_ORIGIN;
    // standing-adult eye level (~1.63 m in the cabin's scale), looking at the doors past the guide;
    // the target sits 1.45 away because the cabin's orbit distance is limited to 1.0-1.6
    if (CINEMATIC) return { pos: [ox - 0.35, oy - 1.3, 1.9], target: [ox - 0.167, oy + 0.12], tz: 1.671, offset: 0, free: true };
    return { pos: [ox, oy + 0.15 - 1.5, 1.25], target: [ox, oy + 0.15], tz: 1.2, offset: 0, free: true };
  }
  // Stepping out of the lift: a close three-quarter view of the doorway.
  if (!top && cam?.mode === 'exit' && cam.point) {
    const [px, py] = cam.point;
    const h = cam.heading ?? Math.PI / 2;
    const [cx, cy] = cam.exitFrom || [px - Math.cos(h), py - Math.sin(h)];
    const m = Math.hypot(px - cx, py - cy) || 1, dx = (px - cx) / m, dy = (py - cy) / m, lx = -dy, ly = dx;
    // Cinematic: at eye level in the corridor, under the ceiling, looking back at the doors as the guide
    // steps out (the rig pulls the camera in from any wall; see exitClear).
    if (CINEMATIC) return { pos: [px + dx * 1.5 + lx * 0.75, py + dy * 1.5 + ly * 0.75, 0.95], target: [(cx + px) / 2, (cy + py) / 2], tz: 0.55, offset: 0, free: true, from: [px, py] };
    return { pos: [px + dx * 2.9 + lx * 2.4, py + dy * 2.9 + ly * 2.4, 2.3], target: [(cx + px) / 2, (cy + py) / 2], tz: 0.65, offset: 0, free: true };
  }
  const walk = !top && cam?.mode === 'walk' && cam.point;
  if (walk && CINEMATIC && cam.pov !== 'first') {
    const f = followPose({ walls, px: cam.point[0], py: cam.point[1], gz: cam.z || 0, yaw: cam.heading ?? Math.PI / 2, want: isMobile ? CINE.distMobile : CINE.dist, base: isMobile ? CINE.distMobile : CINE.dist });
    // On a desktop lift the picture a little, so the guide walks in the middle of the view, clear of the radar,
    // the objective and the walking card along the bottom (a phone's camera is further back and keeps him clear).
    return { pos: [f.x, f.y, f.z], target: [f.tx, f.ty], tz: f.tz, free: true, offset: isMobile || cam.idle ? 0 : -Math.round(size.height * 0.16) };
  }
  if (walk) {
    const h = cam.heading ?? Math.PI / 2, dx = Math.cos(h), dy = Math.sin(h);
    const tx = cam.point[0] + dx * WALK_AHEAD, ty = cam.point[1] + dy * WALK_AHEAD;
    const d = isMobile ? 5.6 : 4.2, horiz = d * Math.sin(WALK_POLAR);
    return { pos: [tx - dx * horiz, ty - dy * horiz, Math.min(1.0, d * Math.cos(WALK_POLAR) + WALK_EYE * 0.5)], target: [tx, ty], tz: WALK_EYE, offset: 0, free: true };
  }
  const name = top ? 'top' : cam?.outdoor ? 'outdoor' : 'straight';
  const { x = 0, y = 0, halfX = 8, halfY = 8 } = cam?.focus || {};   // top view after the lift: the whole way from the lift to the destination
  const inset = isMobile ? cam?.inset ?? MOBILE_TOP_INSET : 0;
  const polar = !top && cam?.polar != null ? cam.polar : PRESETS[name].polar;      // a view may ask for its own angle (the phone's outdoor view)
  const dist = fitBoundsDistance({ width: size.width, height: size.height, topInset: inset, polarRad: polar, halfX, halfY, fovYDeg: !top && cam?.fov ? cam.fov : fov, ...(cam?.fill ? { fill: cam.fill } : {}) });
  let ty = y;
  if (inset && name === 'top') ty = y + (inset / 2) * ((2 * dist * Math.tan((fov * Math.PI) / 360)) / size.height);
  if (polar !== PRESETS[name].polar) return { pos: [x, ty - dist * Math.sin(polar), dist * Math.cos(polar)], target: [x, ty], offset: inset, free: false };
  return { pos: cameraPosition(name, { x, y: ty }, dist), target: [x, ty], offset: name === 'top' ? 0 : inset, free: false };
}
// The eye-level lift-exit shot stays on this side of the corridor's walls (and off them).
function exitClear(g, walls) {
  if (!g.from || !walls?.length) return g;
  const [px, py] = g.from, hit = clearAlong(walls, px, py, g.pos[0], g.pos[1]);
  if (hit.t >= 1) return g;
  const k = Math.max(0.35, hit.t);
  return { ...g, pos: [px + (g.pos[0] - px) * k, py + (g.pos[1] - py) * k, g.pos[2]] };
}
function applyOffset(camera, size, offset) {
  // > 0: a card covers the top, the picture moves down by offset / 2; < 0: a card covers the bottom, it moves up.
  if (offset > 0) camera.setViewOffset(size.width, size.height + offset, 0, 0, size.width, size.height);
  else if (offset < 0) camera.setViewOffset(size.width, size.height - offset, 0, -offset, size.width, size.height);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function CameraRig({ route, cam, viewMode, isMobile, apiRef, walls = null, floor = null }) {
  const { camera, controls, size, gl, scene } = useThree();
  const cineDistRef = useRef(null);                     // cinematic: how far out the walls let the camera go (eased)
  const cineZRef = useRef(null);                        // cinematic: the camera's height, eased (ducking under a door head is never a jump)
  const cineTurnRef = useRef(0);                        // cinematic: 0 behind him at the normal distance .. 1 turned, close to him
  const cineTouchRef = useRef({ on: false, last: -1e9 });   // cinematic: the visitor is turning the view, and when they last did
  const overRef = useRef(true);                         // cinematic: the camera is over a building (under its ceiling)
  if (PERF && typeof window !== 'undefined') window.__navispaceCam = { camera, controls, cam, scene, walls, followPose, floor, route, THREE };   // ?perf: inspect the camera from tests
  const anim = useRef(null), first = useRef(true);
  const flyRef = useRef(null);                         // the opening sweep, waiting for the loading screen to open
  const walkPointRef = useRef(null);
  const wasWalkRef = useRef(false);
  const prevModeRef = useRef(null);
  const prevPovRef = useRef(null);
  const walkManualRef = useRef(false);
  const walkSettleRef = useRef(0);                      // timestamp until which the damping tail still counts as "user is steering"
  const walkOffsetRef = useRef(0);
  const walkPolarOffsetRef = useRef(0);
  const walkPanRef = useRef({ x: 0, y: 0 });
  const walkDistRef = useRef(null);
  const headingRef = useRef(0);                         // eased heading: corners turn smoothly
  const fpLook = useRef({ yaw: 0, pitch: 0, dragging: false, last: 0, recentre: false });
  const eyeRef = useRef(null);                          // eased eye position while roaming (street view)
  const eyeViewRef = useRef(null);
  const tickRef = useRef(null);                         // last "jump" (front view / entering street view) applied
  const settleRef = useRef(0);                          // last arrow step: the head turns back to the corridor
  const liftLock = useRef(false);                       // cabin view stays exactly framed until you drag
  const baseDist = CINEMATIC ? (isMobile ? CINE.distMobile : CINE.dist) : isMobile ? 5.6 : 4.2;
  const goal = exitClear(goalFor(cam, viewMode, size, isMobile, FOV_Y_DEG, walls), walls);
  const isWalk = viewMode !== '2d' && cam?.mode === 'walk' && cam.point;
  const isFP = !!isWalk && cam.pov === 'first';
  // Overview/transit/arrival states animate to their framed target. Walking is
  // different: the route moves underneath the camera while the user remains
  // free to look around, so we translate the camera/target by the route delta.
  const key = isWalk
    ? `walk|${cam.walkId ?? 0}|${isFP ? 'fp' : 'follow'}|${cam.tick ?? 0}|${cam.settle ?? 0}|${size.width}|${size.height}`
    : [goal.pos.map((v) => v.toFixed(2)).join(','), goal.target.map((v) => v.toFixed(2)).join(','), goal.tz ?? 0, goal.offset, size.width, size.height].join('|');
  const goalRef = useRef(goal); goalRef.current = goal;
  const go = (g, instant, dur = 1100) => {
    camera.up.set(...UP);
    applyOffset(camera, size, g.offset);
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (instant || reduce || !controls) {
      camera.position.set(...g.pos);
      if (controls) { controls.target.set(g.target[0], g.target[1], g.tz ?? 0); controls.update(); }
      anim.current = null;
      return;
    }
    anim.current = {
      t0: performance.now(), dur,
      p0: camera.position.clone(), t0v: controls.target.clone(),
      p1: new THREE.Vector3(...g.pos), t1: new THREE.Vector3(g.target[0], g.target[1], g.tz ?? 0),
    };
  };
  const setFov = (v) => { if (camera.fov !== v) { camera.fov = v; camera.updateProjectionMatrix(); } };

  // Third-person: remember how the user rotated / zoomed / panned, so the view
  // keeps that framing while it follows the guide. The view is captured on every
  // frame while a gesture is running AND while OrbitControls' damping tail is
  // still settling, so a pinch never snaps back or loses its last bit of motion.
  const captureWalkView = () => {
    if (cam?.heading == null || !cam?.point) return;
    const dx = controls.target.x - camera.position.x;
    const dy = controls.target.y - camera.position.y;
    walkOffsetRef.current = angleDiff(Math.atan2(dy, dx), headingRef.current);
    const off = camera.position.clone().sub(controls.target);
    const currentPolar = Math.acos(THREE.MathUtils.clamp(off.z / Math.max(off.length(), 0.0001), -1, 1));
    walkPolarOffsetRef.current = THREE.MathUtils.clamp(currentPolar - WALK_POLAR, -0.45, 0.45);
    walkDistRef.current = THREE.MathUtils.clamp(off.length(), WALK_MIN_DIST, WALK_MAX_DIST);
    const h = headingRef.current + walkOffsetRef.current;
    const tx = cam.point[0] + Math.cos(h) * WALK_AHEAD, ty = cam.point[1] + Math.sin(h) * WALK_AHEAD;
    let px = controls.target.x - tx, py = controls.target.y - ty;
    const m = Math.hypot(px, py);
    if (m > 16) { px *= 16 / m; py *= 16 / m; }
    walkPanRef.current = { x: px, y: py };
  };
  useEffect(() => {
    if (!controls) return undefined;
    const onStart = () => { anim.current = null; if (isWalk && !isFP) { walkManualRef.current = true; walkSettleRef.current = 0; } liftLock.current = false; };
    const onEnd = () => {
      walkManualRef.current = false;      // never leave the flag stuck when the mode changed mid-gesture
      if (!isWalk || isFP) return;
      walkSettleRef.current = performance.now() + 600;      // let the damping tail finish before the follow-cam takes over
    };
    controls.addEventListener('start', onStart);
    controls.addEventListener('end', onEnd);
    return () => {
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
    };
  }, [controls, isWalk, isFP]); // eslint-disable-line react-hooks/exhaustive-deps

  // The phone must never zoom the *page* while the visitor pinches the map
  // (iOS Safari fires its own gesture events on top of touch events).
  useEffect(() => {
    const el = gl.domElement;
    const stop = (e) => e.preventDefault();
    const evs = ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu'];   // a context menu swallows the pointerup and leaves a drag "stuck"
    evs.forEach((n) => el.addEventListener(n, stop, { passive: false }));
    return () => evs.forEach((n) => el.removeEventListener(n, stop));
  }, [gl]);

  // Pinch zoom that does not depend on OrbitControls' own two-finger state
  // (which can go stale after a mode change and then ignore pinches). Every
  // touch is tracked here, in every camera mode; OrbitControls only does the
  // one-finger drag. Zoom goes through the same zoomBy() the + / - buttons use.
  const zoomByRef = useRef(() => {});
  const lookRef = useRef(() => {});
  const panByRef = useRef(() => {});
  const fpRef = useRef(false); fpRef.current = isFP;
  const panOkRef = useRef(false); panOkRef.current = !isWalk && cam?.mode !== 'lift';   // map views: two fingers also move the map
  useEffect(() => {
    const el = gl.domElement;
    const pts = new Map();
    // Two fingers, like a maps app: pinch = zoom (always); twist = turn, once the twist is meant (> ~7°), so a
    // pinch does not spin the map; both fingers sliding up / down = tilt, only when the fingers are not pinching
    // or twisting. Once tilting, nothing else; once turning, no tilt. While pinching or turning on the map, the
    // map also follows the fingers (it moves with them, like a maps app).
    let last = 0, lastMid = null, lastAng = 0, mode = null, s0 = 0, a0 = 0, m0 = null;
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    const angle = () => { const [a, b] = [...pts.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
    const wrap = (d) => Math.atan2(Math.sin(d), Math.cos(d));
    const start2 = () => { last = s0 = spread(); lastMid = m0 = mid(); lastAng = a0 = angle(); mode = null; };
    const scrub = () => {                                   // drop any stale pointer OrbitControls still remembers
      window.setTimeout(() => {
        if (pts.size || !controls) return;
        try { if (Array.isArray(controls._pointers)) controls._pointers.length = 0; if (controls._pointerPositions) for (const k of Object.keys(controls._pointerPositions)) delete controls._pointerPositions[k]; } catch { /* ignore */ }
      }, 0);
    };
    const down = (e) => {
      if (e.pointerType === 'mouse') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { start2(); anim.current = null; liftLock.current = false; }
    };
    const move = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size < 2 || fpRef.current) return;
      const s = spread(), m = mid(), ang = angle();
      if (!mode) {                                                                   // decide what the gesture is
        const pinch = Math.abs(s - s0), twist = Math.abs(wrap(ang - a0)), slideY = m.y - m0.y, slideX = m.x - m0.x;
        if (twist > 0.12) mode = 'turn';
        else if (Math.abs(slideY) > 22 && Math.abs(slideY) > 1.5 * Math.abs(slideX) && pinch < 25) mode = 'tilt';
        else if (pinch > 20) mode = 'zoom';
        else if (panOkRef.current && Math.hypot(slideX, slideY) > 18) mode = 'move';      // both fingers sliding sideways: move the map
        if (mode) { last = s; lastMid = m; lastAng = mode === 'turn' ? a0 : ang; }      // a turn takes the whole twist so far: the map follows the fingers 1:1
      }
      if (mode === 'move' && Math.abs(s - s0) > 40) mode = 'zoom';                   // the slide became a pinch
      if (mode === 'zoom' || mode === 'turn') {
        if (last > 0) zoomByRef.current(THREE.MathUtils.clamp(last / s, 0.8, 1.25));   // fingers apart = zoom in
      }
      if (mode === 'turn' || (mode === 'zoom' && Math.abs(wrap(ang - a0)) > 0.2)) {   // a clear twist while zooming still turns
        mode = 'turn'; lookRef.current(wrap(ang - lastAng), 0);
      }
      if ((mode === 'zoom' || mode === 'turn' || mode === 'move') && panOkRef.current && lastMid) panByRef.current(m.x - lastMid.x, m.y - lastMid.y);
      if (mode === 'tilt' && lastMid) lookRef.current(0, (m.y - lastMid.y) * -0.004);
      last = s; lastMid = m; lastAng = ang;
    };
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size === 2) start2(); else { last = 0; lastMid = null; mode = null; }
      if (pts.size === 0) scrub();
    };
    const reset = () => { pts.clear(); last = 0; lastMid = null; mode = null; scrub(); };
    el.addEventListener('pointerdown', down, true); el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', reset);
    return () => {
      el.removeEventListener('pointerdown', down, true); el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true); el.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', reset);
    };
  }, [gl, controls]);

  // Following the guide (cinematic): one finger or the left mouse button turns the view round him, the wheel
  // zooms. The gesture only changes the wanted direction; cineFollow below decides where the camera may stand
  // on every single frame, so it cannot be dragged into a room, a lift or a counter.
  const follow3 = CINEMATIC && !!isWalk && !isFP;
  useEffect(() => {
    if (!follow3) return undefined;
    const el = gl.domElement, touch = cineTouchRef.current;
    let id = null, x = 0, y = 0;
    const down = (e) => {
      if (id != null || (e.pointerType === 'mouse' && e.button !== 0)) { if (e.pointerType !== 'mouse') id = -1; return; }   // a second finger: the two-finger gestures take over
      id = e.pointerId; x = e.clientX; y = e.clientY; touch.on = true; touch.last = performance.now();
    };
    const move = (e) => {
      if (e.pointerId !== id) return;
      lookRef.current((e.clientX - x) * 0.0058, (e.clientY - y) * -0.0026);
      x = e.clientX; y = e.clientY;
    };
    const up = () => { id = null; touch.on = false; touch.last = performance.now(); };
    const wheel = (e) => { e.preventDefault(); zoomByRef.current(e.deltaY > 0 ? 1.08 : 0.92); };
    el.addEventListener('pointerdown', down); window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('blur', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('blur', up);
      el.removeEventListener('wheel', wheel); touch.on = false;
    };
  }, [follow3, gl]);

  // First person: drag = look around (our own yaw/pitch, the eye stays put);
  // two fingers = pinch to zoom the field of view; wheel zooms on a desktop.
  useEffect(() => {
    if (!isFP) return undefined;
    const el = gl.domElement, st = fpLook.current;
    const pts = new Map();                                  // pointerId -> {x, y}
    let pinch0 = 0, fov0 = FP_FOV;
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const down = (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      st.dragging = true; st.last = performance.now(); st.recentre = false;
      if (pts.size === 2) { pinch0 = spread(); fov0 = camera.fov; }
    };
    const move = (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { pts.clear(); st.dragging = false; st.last = performance.now(); return; }   // button was released somewhere we never heard about
      if (pts.size >= 2) {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        setFov(THREE.MathUtils.clamp(fov0 * (pinch0 / spread()), FP_FOV_MIN, FP_FOV_MAX));   // fingers apart = zoom in
      } else {
        st.yaw += (e.clientX - p.x) * 0.0055;
        st.pitch = THREE.MathUtils.clamp(st.pitch + (e.clientY - p.y) * 0.0042, -0.95, 0.75);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      st.last = performance.now();
    };
    const up = (e) => {
      pts.delete(e.pointerId);
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      st.dragging = pts.size > 0; st.last = performance.now();     // one finger left after a pinch keeps looking around
    };
    const wheel = (e) => { e.preventDefault(); setFov(THREE.MathUtils.clamp(camera.fov * (e.deltaY > 0 ? 1.06 : 0.94), FP_FOV_MIN, FP_FOV_MAX)); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    const drop = () => { pts.clear(); st.dragging = false; };
    window.addEventListener('blur', drop); window.addEventListener('pointerup', drop); el.addEventListener('lostpointercapture', up);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('blur', drop); window.removeEventListener('pointerup', drop); el.removeEventListener('lostpointercapture', up);
      st.dragging = false;
    };
  }, [isFP, gl, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Switching view (e.g. street view <-> overview) must never inherit a half-finished drag.
    if (controls) { try { if (Array.isArray(controls._pointers)) controls._pointers.length = 0; if (controls._pointerPositions) for (const k of Object.keys(controls._pointerPositions)) delete controls._pointerPositions[k]; } catch { /* ignore */ } }
    const mode = cam?.mode;
    const prevMode = prevModeRef.current;
    // Opening fly-in: start high above the site, then sweep down to the framed view. While the loading
    // screen is up, the sweep starts as it opens, so the two read as one move.
    const flyIn = () => {
      camera.position.set(SHELL.cx, SHELL.cy - 0.5, 150);     // straight above the middle of the site
      controls.target.set(SHELL.cx, SHELL.cy, 0); controls.update();
      if (typeof window !== 'undefined' && window.__navispaceSplashOpen) {
        const start = () => { flyRef.current = null; go(goalRef.current, false, 2200); };
        flyRef.current = start;
        window.addEventListener('navispace:splash-exit', start, { once: true });
      } else go(goalRef.current, false, 2200);
    };
    const pendingFly = flyRef.current;
    if (pendingFly) { window.removeEventListener('navispace:splash-exit', pendingFly); flyRef.current = null; }
    if (isWalk) {
      // Entering walk mode: establish the view once. Do not re-frame on every
      // path sample, otherwise the user's look/rotation is lost.
      const far = walkPointRef.current && Math.hypot(cam.point[0] - walkPointRef.current[0], cam.point[1] - walkPointRef.current[1]) > 2;   // put somewhere else (another start point)
      const entering = !wasWalkRef.current || !walkPointRef.current || prevPovRef.current !== cam.pov || (CINEMATIC && far) || !!pendingFly;
      if (entering) {
        headingRef.current = cam.heading ?? 0;
        walkOffsetRef.current = 0; walkPolarOffsetRef.current = 0; walkPanRef.current = { x: 0, y: 0 }; walkDistRef.current = null; walkSettleRef.current = 0;
        fpLook.current.yaw = 0; fpLook.current.pitch = 0;
        if (isFP) {
          setFov(FP_FOV); camera.clearViewOffset(); camera.up.set(...UP);
          anim.current = null;
        } else {
          setFov(CINEMATIC ? cineFov(size) : FOV_Y_DEG);
          cineDistRef.current = null; cineZRef.current = null; cineTurnRef.current = 0;
          if (CINEMATIC && (first.current || pendingFly) && controls) flyIn();
          else go(goal, prevMode !== 'exit');          // after stepping out of a lift, swing round behind the guide
        }
        walkPointRef.current = [...cam.point];
      }
      if (controls) first.current = false;
      if (isFP && cam.roam) {
        // A "jump" (entering street view, a shop's front view) resets how you are looking;
        // an arrow step just lets your head turn back to the corridor.
        if (tickRef.current !== (cam.tick ?? 0)) {
          tickRef.current = cam.tick ?? 0;
          fpLook.current.yaw = 0; fpLook.current.pitch = cam.pitch ?? 0; fpLook.current.recentre = false;
          setFov(cam.fov ?? FP_FOV);
        }
        if (settleRef.current !== (cam.settle ?? 0)) { settleRef.current = cam.settle ?? 0; fpLook.current.recentre = true; }
      }
      wasWalkRef.current = true;
      if (isFP) anim.current = null;
    } else {
      wasWalkRef.current = false;
      walkPointRef.current = null;
      eyeRef.current = null; tickRef.current = null;
      setFov(mode === 'lift' ? LIFT_FOV : viewMode !== '2d' && cam?.fov ? cam.fov : FOV_Y_DEG);     // a view may ask for a wider lens
      if (first.current && mode === 'overview' && controls) {
        flyIn();
      } else go(goal, first.current || mode === 'lift' || prevMode === 'lift');
      if (controls) first.current = false;      // controls arrive a frame later: keep the fly-in for that run
    }
    liftLock.current = mode === 'lift';
    prevModeRef.current = mode;
    prevPovRef.current = cam?.pov;
  }, [key, controls]); // eslint-disable-line react-hooks/exhaustive-deps

  // Game-style follow: behind and above the guide, off his right shoulder. followPose() keeps the camera on his side
  // of every wall, door, lift, staircase and counter; turned away from straight behind, it comes in close to him,
  // so it swings round him inside the corridor. While he walks it drifts back behind him a little after the last touch.
  const cineFollow = (delta) => {
    const [px, py] = cam.point, touch = cineTouchRef.current, now = performance.now(), free = now - touch.last;
    if (cam.moving && !touch.on && free > 2500) walkOffsetRef.current *= Math.exp(-delta * 1.6);
    const turned = THREE.MathUtils.clamp((Math.abs(walkOffsetRef.current) - 0.25) / 0.6, 0, 1);
    const wantTurn = Math.max(turned, touch.on || free < 350 ? 1 : 0);
    cineTurnRef.current += (wantTurn - cineTurnRef.current) * (1 - Math.exp(-delta * (wantTurn > cineTurnRef.current ? 9 : 2.5)));
    const normal = walkDistRef.current ?? baseDist, want = THREE.MathUtils.lerp(normal, Math.min(normal, CINE.turn), cineTurnRef.current);
    const yaw = headingRef.current + walkOffsetRef.current;
    if (Math.abs(camera.fov - cineFov(size)) > 0.01) setFov(cineFov(size));
    const f = followPose({ walls, px, py, gz: cam.z || 0, yaw, want, base: baseDist, pitch: walkPolarOffsetRef.current, indoors: overRef.current, keep: cineDistRef.current, rate: 1 - Math.exp(-delta * 3.2) });
    cineDistRef.current = f.k;
    overRef.current = floor ? !outsideNow(floor, f.x, f.y, !overRef.current) : true;
    const z0 = cineZRef.current, jump = z0 == null || Math.abs(z0 - f.z) > 2.5;
    let z = jump ? f.z : z0 + (f.z - z0) * (1 - Math.exp(-delta * (f.z < z0 ? 10 : 5)));
    if (f.up > 0) z = Math.max(z, f.z);                 // rising over him is never late: the camera is already close
    cineZRef.current = z;
    camera.position.set(f.x, f.y, z);
    controls.target.set(f.tx, f.ty, f.tz);
    camera.lookAt(controls.target);
  };

  useFrame((state, delta) => {
    if (!controls) return;
    // Depth precision: the near plane follows the viewing distance, so flat layers a few mm apart
    // (ground, paving, paths, floor) never fight for the pixel when the whole campus is in view.
    {
      const nd = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 0.025, CINEMATIC && isWalk ? 0.04 : 0.12, 6);
      if (Math.abs(nd - camera.near) / camera.near > 0.15) { camera.near = nd; camera.updateProjectionMatrix(); }
    }
    if (liftLock.current && cam?.mode === 'lift') {
      const g = goalRef.current;
      camera.position.set(...g.pos);
      controls.target.set(g.target[0], g.target[1], g.tz ?? 0);
      controls.update();
      return;
    }
    if (isWalk && cam?.point) {
      headingRef.current += angleDiff(cam.heading ?? 0, headingRef.current) * (1 - Math.exp(-delta * 7));
      if (isFP) {
        const st = fpLook.current;
        if (st.recentre && !st.dragging) {
          st.yaw *= Math.exp(-delta * 7);                                     // same rate as the heading, so the view direction stays put
          if (Math.abs(st.yaw) < 0.004) { st.yaw = 0; st.recentre = false; }
        } else if (!cam.roam && !st.dragging && performance.now() - st.last > 2500) {
          const k = Math.exp(-delta * 2.2); st.yaw *= k; st.pitch *= k;     // drift back to the road ahead (navigation only; street view stays where you look)
        }
        const h = headingRef.current + st.yaw;
        const bob = cam.moving ? Math.sin(state.clock.elapsedTime * 11.5) * 0.012 : 0;
        let px = cam.point[0], py = cam.point[1], pz = EYE_HEIGHT;
        if (cam.roam) {
          // Street view: glide to each new viewpoint instead of jumping.
          const tz = cam.eyeZ ?? EYE_HEIGHT;
          const eye = eyeRef.current;
          if (!eye || eyeViewRef.current !== cam.viewId) { eyeRef.current = { x: px, y: py, z: tz }; eyeViewRef.current = cam.viewId; }
          else { const k = 1 - Math.exp(-delta * 6); eye.x += (px - eye.x) * k; eye.y += (py - eye.y) * k; eye.z += (tz - eye.z) * k; }
          px = eyeRef.current.x; py = eyeRef.current.y; pz = eyeRef.current.z;
        }
        const z = pz + bob, cp = Math.cos(st.pitch);
        // Near the end of a leg the eye eases back so you see the whole shopfront / lift, not just a door.
        const back = 1.9 * smooth(1 - (cam.remaining ?? 99) / 2.6);
        const ex = px - Math.cos(headingRef.current) * back, ey = py - Math.sin(headingRef.current) * back;
        camera.position.set(ex, ey, z);
        camera.lookAt(ex + Math.cos(h) * cp, ey + Math.sin(h) * cp, z + Math.sin(st.pitch));
        walkPointRef.current = [...cam.point];
        return;
      }
      const prev = walkPointRef.current;
      const ddx = prev ? cam.point[0] - prev[0] : 0, ddy = prev ? cam.point[1] - prev[1] : 0;
      const a = anim.current;
      if (a) {
        // Swinging round behind the guide: keep tracking it while it starts to walk.
        if (ddx || ddy) for (const v of [a.p0, a.p1, a.t0v, a.t1]) { v.x += ddx; v.y += ddy; }
        const k = Math.min(1, (performance.now() - a.t0) / a.dur), e = ease(k);
        camera.position.lerpVectors(a.p0, a.p1, e);
        controls.target.lerpVectors(a.t0v, a.t1, e);
        controls.update();
        if (k >= 1) anim.current = null;
        walkPointRef.current = [...cam.point];
        return;
      }
      if (ddx || ddy) {
        camera.position.x += ddx; camera.position.y += ddy;
        controls.target.x += ddx; controls.target.y += ddy;
      }
      if (CINEMATIC) {
        cineFollow(delta);
        walkPointRef.current = [...cam.point];
        return;
      }
      const steering = walkManualRef.current || performance.now() < walkSettleRef.current;
      if (steering) {
        controls.update();                                  // user gesture (or its damping tail) drives the camera
        // dragging down with the view zoomed out used to take the camera under the floor
        const floorZ = (cam.z || 0) + 0.24;
        if (camera.position.z < floorZ) { camera.position.z = floorZ; controls.update(); }
        captureWalkView();
        walkPointRef.current = [...cam.point];
        return;
      }
      {
        const h = headingRef.current + walkOffsetRef.current;
        const dirX = Math.cos(h), dirY = Math.sin(h);
        const d = walkDistRef.current ?? baseDist;
        const polar = THREE.MathUtils.clamp(WALK_POLAR + walkPolarOffsetRef.current, 0.35, 1.45);
        const horiz = d * Math.sin(polar);
        const pan = walkPanRef.current;
        camera.position.x = cam.point[0] - dirX * horiz + pan.x;
        camera.position.y = cam.point[1] - dirY * horiz + pan.y;
        camera.position.z = d * Math.cos(polar) + WALK_EYE * 0.5;
        if (d < 7) camera.position.z = Math.min(camera.position.z, 1.0);   // stay under upper-floor galleries
        controls.target.x = cam.point[0] + dirX * WALK_AHEAD + pan.x;
        controls.target.y = cam.point[1] + dirY * WALK_AHEAD + pan.y;
        controls.target.z = WALK_EYE;
      }
      walkPointRef.current = [...cam.point];
      controls.update();
      return;
    }
    const a = anim.current;
    if (!a) return;
    const k = Math.min(1, (performance.now() - a.t0) / a.dur), e = ease(k);
    camera.position.lerpVectors(a.p0, a.p1, e);
    controls.target.lerpVectors(a.t0v, a.t1, e);
    controls.update();
    if (k >= 1) anim.current = null;
  });
  // Whatever the view, the camera never goes under the floor or the ground (first person keeps its own eye height).
  useFrame(() => {
    if (!controls || isFP) return;
    const floorZ = (isWalk ? cam?.z || 0 : 0) + 0.24;
    if (camera.position.z < floorZ) camera.position.z = floorZ;
  });
  const zoomBy = (factor) => {
    if (!controls) return;
    anim.current = null; liftLock.current = false;
    if (isFP) { setFov(THREE.MathUtils.clamp(camera.fov * factor, FP_FOV_MIN, FP_FOV_MAX)); return; }
    const off = new THREE.Vector3().copy(camera.position).sub(controls.target);
    if (isWalk) {
      // The follow-cam rebuilds the camera from walkDistRef every frame, so zoom
      // must change that remembered distance, not just the camera.
      const nd = THREE.MathUtils.clamp((walkDistRef.current ?? (CINEMATIC ? baseDist : off.length())) * factor, WALK_MIN_DIST, WALK_MAX_DIST);
      if (CINEMATIC) { walkDistRef.current = nd; return; }       // the follow camera rebuilds itself from it
      walkDistRef.current = nd;
      off.setLength(nd);
      camera.position.copy(controls.target).add(off);
      controls.update();
      return;
    }
    off.setLength(THREE.MathUtils.clamp(off.length() * factor, controls.minDistance ?? 1, controls.maxDistance ?? Infinity));
    camera.position.copy(controls.target).add(off);
    controls.update();
  };
  zoomByRef.current = zoomBy;
  // Move the map with the fingers: screen pixels -> along the ground (map views only).
  const panBy = (dx, dy) => {
    if (!controls) return;
    anim.current = null; liftLock.current = false;
    const dist = camera.position.distanceTo(controls.target);
    const k = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, size.height);
    const f = new THREE.Vector3().subVectors(controls.target, camera.position); f.z = 0;
    if (f.lengthSq() < 1e-10) f.set(0, 1, 0);
    f.normalize();
    const mv = new THREE.Vector3(f.y, -f.x, 0).multiplyScalar(-dx * k).add(f.multiplyScalar(dy * k));
    camera.position.add(mv); controls.target.add(mv); controls.update();
  };
  panByRef.current = panBy;
  // Turn / tilt from the on-screen buttons, in every camera mode.
  //   dyaw   > 0 turns the view to the left, < 0 to the right (radians)
  //   dpitch > 0 looks / tilts up (towards the horizon), < 0 down
  const look = (dyaw, dpitch) => {
    if (!controls) return;
    anim.current = null; liftLock.current = false;
    if (isFP) {
      const st = fpLook.current;
      st.yaw += dyaw; st.pitch = THREE.MathUtils.clamp(st.pitch + dpitch, -0.95, 0.75);
      st.last = performance.now(); st.recentre = false;
      return;
    }
    if (isWalk) {                                         // follow camera rebuilds itself from these offsets every frame
      walkOffsetRef.current = angleDiff(walkOffsetRef.current + dyaw, 0);
      walkPolarOffsetRef.current = THREE.MathUtils.clamp(walkPolarOffsetRef.current + dpitch, WALK_PITCH_MIN, WALK_PITCH_MAX);
      if (dyaw) cineTouchRef.current.last = performance.now();
      return;
    }
    const off = camera.position.clone().sub(controls.target);
    const r = off.length() || 1;
    const phi = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(off.z / r, -1, 1)) + dpitch, controls.minPolarAngle ?? 0.05, controls.maxPolarAngle ?? 1.5);
    const th = Math.atan2(off.y, off.x) + dyaw;
    off.set(r * Math.sin(phi) * Math.cos(th), r * Math.sin(phi) * Math.sin(th), r * Math.cos(phi));
    camera.position.copy(controls.target).add(off);
    controls.update();
  };
  lookRef.current = look;
  useImperativeHandle(apiRef, () => ({
    zoomBy(factor) { zoomByRef.current(factor); },
    look(dyaw, dpitch) { look(dyaw, dpitch); },
    // Direction (radians) the first-person camera is facing right now, or null.
    getFacing() { return isFP ? headingRef.current + fpLook.current.yaw : null; },
    recenter() {
      if (isFP) { fpLook.current.yaw = 0; fpLook.current.pitch = 0; setFov(FP_FOV); return; }
      if (isWalk && cam?.point) {
        headingRef.current = cam.heading ?? 0;
        go(goalRef.current, true);
        walkPointRef.current = [...cam.point];
        walkOffsetRef.current = 0; walkPolarOffsetRef.current = 0; walkPanRef.current = { x: 0, y: 0 }; walkDistRef.current = null; walkSettleRef.current = 0;
        cineDistRef.current = null; cineZRef.current = null;
      } else {
        go(goalRef.current, false);
      }
    },
  }), [camera, controls, size.width, size.height, isWalk, isFP, cam?.point]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Campus view: once the visitor has zoomed in (their own gesture, never the opening sweep) close over or right next
// to a building (camera within 24 units of the point looked at, that point on or within 4 units of a floor plate),
// they mean "show me inside": onZoomIndoor gets that point once.
const ZOOM_IN = 24;
function ZoomIndoor({ onZoomIndoor }) {
  const { controls, camera } = useThree();
  const fire = useRef(onZoomIndoor); fire.current = onZoomIndoor;
  const s = useRef({ t0: performance.now(), done: false, armed: false });
  useEffect(() => { s.current = { t0: performance.now(), done: false, armed: false }; }, [onZoomIndoor]);
  useEffect(() => {
    if (!controls) return undefined;
    const arm = () => { if (performance.now() - s.current.t0 > 1500) s.current.armed = true; };
    controls.addEventListener('start', arm);
    return () => controls.removeEventListener('start', arm);
  }, [controls]);
  useFrame(() => {
    const st = s.current, t = controls?.target;
    if (!t || st.done || !st.armed) return;
    if (camera.position.distanceTo(t) < ZOOM_IN && onPlates('G', t.x, t.y, 4)) { st.done = true; fire.current?.([t.x, t.y]); }
  });
  return null;
}

// Keep panning on the building: the target can't leave the floor outline's box.
function PanLimit({ disabled = false }) {
  const { controls, camera } = useThree();
  const off = useRef(disabled); off.current = disabled;
  useEffect(() => {
    if (!controls) return undefined;
    const clamp = () => {
      if (off.current) return;
      const t = controls.target;
      const cx = THREE.MathUtils.clamp(t.x, BOUNDS.minX - 2, BOUNDS.maxX + 2);
      const cy = THREE.MathUtils.clamp(t.y, BOUNDS.minY - 2, BOUNDS.maxY + 2);
      if (cx !== t.x || cy !== t.y) {
        camera.position.x += cx - t.x; camera.position.y += cy - t.y;
        t.x = cx; t.y = cy;
      }
    };
    controls.addEventListener('change', clamp);
    return () => controls.removeEventListener('change', clamp);
  }, [controls, camera]);
  return null;
}

// Calls onReady once the first frames are on screen: anything heavy but not needed to
// show the map (room names, the grounds, furniture) is mounted after that.
function AfterFirstFrames({ onReady, frames = 2 }) {
  const n = useRef(0), done = useRef(false);
  useFrame(() => { if (!done.current && ++n.current >= frames) { done.current = true; onReady(); } });
  return null;
}

// --------------------------------------------------------------------------
// Floor plate, walkable corridors, low perimeter wall
// --------------------------------------------------------------------------
function insideOutline(x, y) {
  let c = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [xi, yi] = OUTLINE[i], [xj, yj] = OUTLINE[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const outlineShape = () => { const sh = new THREE.Shape(); OUTLINE.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath(); return sh; };

function wallPieces(floor) {
  const out = [];
  for (let i = 0; i < OUTLINE.length; i++) {
    const a = OUTLINE[i], b = OUTLINE[(i + 1) % OUTLINE.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.01) continue;
    // Entrances on this floor leave a 3.2-unit opening in the wall they sit on.
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    const cuts = entrances.filter((e) => e.floor === floor).map((e) => {
      const t = (e.x - a[0]) * ux + (e.y - a[1]) * uy, off = Math.abs((e.x - a[0]) * uy - (e.y - a[1]) * ux);
      return off < 1.0 && t > 0 && t < len ? t : null;
    }).filter((t) => t != null).sort((m, n) => m - n);
    let from = 0;
    const P = (t) => [a[0] + ux * t, a[1] + uy * t];
    for (const t of cuts) { if (t - 1.6 > from) out.push([P(from), P(t - 1.6)]); from = t + 1.6; }
    if (from < len) out.push([P(from), b]);
  }
  return out;
}


// Realistic look: one shared marble floor for plates, the slab and the corridors (corridors a shade brighter).
let floorMatR = null, walkMatR = null;
const realFloorMat = () => floorMatR || (floorMatR = floorWallSurface(new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.28, metalness: 0.02 }), { floorTint: 0, skirting: false, floorMaxZ: 0.2 }));
const realWalkMat = () => walkMatR || (walkMatR = floorWallSurface(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0.02 }), { floorTint: 0, skirting: false, floorMaxZ: 0.2 }));
export { realFloorMat };

const FACADE_H = ROOM_WALL_H;
const facadeGlass = new THREE.MeshStandardMaterial({ color: '#9fcbe3', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.3, depthWrite: false });

function Slab({ floor, pal }) {
  const shape = useMemo(outlineShape, []);
  const walls = useMemo(() => wallPieces(floor), [floor]);
  const parking = isParking(floor);
  const tile = useMemo(() => (parking ? asphaltTexture(pal.asphalt) : tileTexture(pal.floor, pal.grout, [Math.round((BOUNDS.maxX - BOUNDS.minX) / 2.2), Math.round((BOUNDS.maxY - BOUNDS.minY) / 2.2)])), [parking, pal]);
  const H = 0.45;
  return (
    <group>
      {/* The slab body's top face used to sit at exactly z=0, the same height as the tiled floor, so the two
          fought for the pixel and showed moving stripes whenever the camera moved. It now stops just below. */}
      <mesh position={[0, 0, -0.74]} renderOrder={-3}>
        <extrudeGeometry args={[shape, { depth: 0.72, bevelEnabled: false }]} />
        <meshStandardMaterial color={pal.slabEdge} roughness={0.9} />
      </mesh>
      <mesh receiveShadow renderOrder={-2}>
        <shapeGeometry args={[shape]} />
        {REALISTIC && !parking ? <primitive object={realFloorMat()} attach="material" /> : <meshStandardMaterial map={tile} roughness={parking ? 0.9 : 0.35} metalness={0.05}  />}
      </mesh>
      {walls.map(([a, b], i) => {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        return (
          <group key={i} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]} rotation={[0, 0, ang]}>
            {/* Facade: a solid plinth, a glazed band (windows) and a cap at room-wall height. */}
            <mesh position={[0, 0, H * 0.4 / 2]}><boxGeometry args={[L + 0.28, 0.28, H * 0.4]} /><meshStandardMaterial color={pal.wall} roughness={0.8} /></mesh>
            <mesh position={[0, 0, (H * 0.4 + FACADE_H) / 2]} material={facadeGlass}><boxGeometry args={[L + 0.2, 0.12, FACADE_H - H * 0.4]} /></mesh>
            <mesh position={[0, 0, FACADE_H + 0.03]}><boxGeometry args={[L + 0.3, 0.3, 0.06]} /><meshStandardMaterial color={pal.wallCap} roughness={0.6} /></mesh>
          </group>
        );
      })}
    </group>
  );
}

// Walkable corridors: a slightly brighter band on the polished floor.
function Walkways({ floor, stores, pal }) {
  const segs = useMemo(() => {
    const s = walkwaySegments(floor).filter((sg) => !outsideSegs.has(sg)).map(([a, b]) => [a, b]);
    // a door's short link to its corridor; a long one (a room drawn far from any corridor) would paint
    // a wide diagonal band across the floor, so it isn't drawn
    stores.forEach((st) => { if (st.spur && st.door && Math.hypot(st.spur[0] - st.door[0], st.spur[1] - st.door[1]) <= 2.5) s.push([st.door, st.spur]); });
    return s;
  }, [floor, stores]);
  // Round joints only where corridors meet (a dead end against the outer wall stays square).
  const joints = useMemo(() => {
    const m = new Map();
    segs.forEach(([a, b]) => [a, b].forEach((p) => { const k = `${p[0].toFixed(2)},${p[1].toFixed(2)}`; const e = m.get(k); m.set(k, { p, n: (e?.n || 0) + 1 }); }));
    return [...m.values()].filter((e) => e.n > 1).map((e) => e.p);
  }, [segs]);
  const parking = isParking(floor);
  const W = parking ? 1.76 : WALK_W;
  const mat = useMemo(() => (REALISTIC && !parking ? realWalkMat() : new THREE.MeshStandardMaterial({ color: parking ? pal.aisle : pal.walk, roughness: parking ? 0.9 : 0.3 })), [parking, pal]);
  // Painted lane arrows on the drive aisles (both ways: the real traffic
  // direction isn't published, so no one-way is implied).
  const arrows = useMemo(() => {
    if (!parking) return [];
    const out = [];
    walkwaySegments(floor).forEach(([a, b]) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 3.2) return;
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), nx = -Math.sin(ang), ny = Math.cos(ang);
      for (let t = 1.6; t < L - 1.2; t += 4.2) {
        const x = a[0] + ((b[0] - a[0]) * t) / L, y = a[1] + ((b[1] - a[1]) * t) / L;
        out.push([x + nx * 0.42, y + ny * 0.42, ang], [x - nx * 0.42, y - ny * 0.42, ang + Math.PI]);
      }
    });
    return out;
  }, [floor, parking]);
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const disc = useMemo(() => new THREE.CircleGeometry(0.5, 20), []);
  return (
    <group position={[0, 0, 0.012]}>
      {segs.map(([a, b], i) => {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return <mesh key={i} geometry={plane} material={mat} receiveShadow scale={[L, W, 1]} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]} rotation={[0, 0, Math.atan2(b[1] - a[1], b[0] - a[0])]} />;
      })}
      {joints.map((p, i) => <mesh key={'j' + i} geometry={disc} material={mat} receiveShadow scale={[W, W, 1]} position={[p[0], p[1], 0.004]} />)}
      {arrows.map(([x, y, a], i) => (
        <mesh key={'a' + i} geometry={chevronGeo} position={[x, y, 0.008]} rotation={[0, 0, a]} scale={[2.6, 2.6, 1]}>
          <meshBasicMaterial color="#f5f5f0" transparent opacity={0.55} />
        </mesh>
      ))}
    </group>
  );
}

// Atrium openings: a dark recess (the floor below) edged by a glass
// balustrade with a bright rim, so they read as holes, not blocks.
function Atrium({ floor, pal, clear = false }) {
  const { polys, circles } = useMemo(() => floorVoids(floor), [floor]);
  const shapes = useMemo(() => polys.map((p) => { const sh = new THREE.Shape(); p.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath(); return sh; }), [polys]);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#cfe8f5', transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }), []);
  const rim = useMemo(() => new THREE.MeshStandardMaterial({ color: pal.rim, roughness: 0.3, metalness: 0.4 }), [pal.rim]);
  return (
    <group>
      {shapes.map((sh, i) => <mesh key={i} position={[0, 0, 0.02]}><shapeGeometry args={[sh]} /><meshStandardMaterial color={pal.voidC} roughness={1} /></mesh>)}
      {!clear && polys.map((p, i) => p.map((a, k) => {
        const b = p[(k + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) return null;
        return (
          <group key={`${i}-${k}`} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]} rotation={[0, 0, Math.atan2(b[1] - a[1], b[0] - a[0])]}>
            <mesh position={[0, 0, 0.28]} material={glass}><boxGeometry args={[L, 0.04, 0.5]} /></mesh>
            <mesh position={[0, 0, 0.55]} material={rim}><boxGeometry args={[L + 0.02, 0.07, 0.05]} /></mesh>
          </group>
        );
      }))}
      {circles.map((c, i) => (
        <group key={'c' + i} position={[c.x, c.y, 0]}>
          <mesh position={[0, 0, 0.02]}><circleGeometry args={[c.r, 48]} /><meshStandardMaterial color={pal.voidC} roughness={1} /></mesh>
          <mesh position={[0, 0, 0.28]} rotation={[Math.PI / 2, 0, 0]} material={glass}><cylinderGeometry args={[c.r, c.r, 0.5, 48, 1, true]} /></mesh>
          <mesh position={[0, 0, 0.55]} material={rim}><torusGeometry args={[c.r, 0.035, 8, 48]} /></mesh>
        </group>
      ))}
    </group>
  );
}

// Round pillars at the atrium corners and potted plants along the
// balustrades — instanced so they cost two draw calls each.
// Shortest distance from a point to a polyline (the route).
function distToPath(p, path) {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = path[i], [bx, by] = path[i + 1];
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / L2));
    best = Math.min(best, Math.hypot(p[0] - (ax + t * (bx - ax)), p[1] - (ay + t * (by - ay))));
  }
  return best;
}

// Cinematic look: whether the buildings' outside shell is drawn. Campus view: yes. Map views from above:
// no (the rooms are seen through the cut-away roof). At eye level: while the camera is at walking height
// or outside the buildings' footprint (hysteresis at the edge); from inside, the shell's walls face away
// and its roof is above the ceiling, so it never covers the rooms, and through the glass entrances the
// other buildings keep their facades.
// Tells the loading screen (index.html, src/splash.js) that the map is on screen: a few frames drawn and, on the
// High tier, the model files in, so the map opens complete rather than filling in.
function ReadySignal() {
  const frames = useRef(0), done = useRef(false), modelsIn = useRef(!(REALISTIC && getTier() === 'high'));
  const fire = () => { if (done.current) return; done.current = true; window.dispatchEvent(new Event('navispace:ready')); };
  useEffect(() => {
    let alive = true;
    if (!modelsIn.current) modelsSettled().then(() => { if (alive) { modelsIn.current = true; frames.current = 0; } });
    const cap = window.setTimeout(fire, 9000);           // never hold the map back for a slow model
    return () => { alive = false; window.clearTimeout(cap); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => { if (done.current) return; frames.current += 1; if (modelsIn.current && frames.current >= 3) fire(); });
  return null;
}

function ShellGate({ outdoor, eye, floor, children }) {
  const ref = useRef(), out = useRef(false);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    if (!eye) { ref.current.visible = outdoor; return; }
    out.current = outsideNow(floor, camera.position.x, camera.position.y, out.current);
    ref.current.visible = camera.position.z < CEIL_H - 0.005 || out.current;
  });
  return <group ref={ref} name="shell" visible={outdoor}>{children}</group>;
}

function Decor({ floor, route = null }) {
  const { pillars, plants } = useMemo(() => {
    const pl = [], pt = [];
    if (isParking(floor)) {
      // structural column grid between the drive aisles
      // Only where a column can stand: inside the shell, clear of the drive aisles.
      const segs = walkwaySegments(floor);
      const clear = (x, y) => segs.every(([a, b]) => {
        const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2));
        return Math.hypot(x - (a[0] + t * (b[0] - a[0])), y - (a[1] + t * (b[1] - a[1]))) > 1.1;
      });
      for (let y = -22; y <= 20; y += 4.5) for (const x of [-4.5, 3.4]) if (insideOutline(x, y) && clear(x, y)) pl.push([x, y]);
      return { pillars: [], plants: pt };      // parking columns are drawn by ParkingColumns
    }
    const { polys, circles } = floorVoids(floor);
    for (const p of polys) {
      const cx = p.reduce((n, q) => n + q[0], 0) / p.length, cy = p.reduce((n, q) => n + q[1], 0) / p.length;
      // pillars at the polygon's extreme ends, plants spaced along the long edges
      const byY = [...p].sort((a, b) => a[1] - b[1]);
      for (const q of [byY[0], byY[byY.length - 1]]) pl.push([q[0] + (cx - q[0]) * 0.12, q[1] + (cy - q[1]) * 0.12]);
      for (let k = 0; k < p.length; k++) {
        const a = p[k], b = p[(k + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.floor(L / 4.5);
        for (let i = 1; i <= n; i++) {
          const t = i / (n + 1), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
          pt.push([x + (cx - x) * 0.08 / Math.max(1, Math.abs(cx - x)), y]);
        }
      }
    }
    for (const c of circles) for (let d = 45; d < 360; d += 90) {
      const r = (d * Math.PI) / 180; pt.push([c.x + Math.cos(r) * (c.r - 0.25), c.y + Math.sin(r) * (c.r - 0.25)]);
    }
    if (CINEMATIC) pt.length = 0;                       // architecture only: no potted plants
    // Keep the way you walk clear: no plant or pillar within reach of the route line.
    if (route && route.length > 1) return { pillars: pl.filter((q) => distToPath(q, route) > 1.6), plants: pt.filter((q) => distToPath(q, route) > 1.8) };
    return { pillars: pl, plants: pt };
  }, [floor, route]);
  const refs = { pil: useRef(), pot: useRef(), leaf: useRef() };
  useEffect(() => {
    const m = new THREE.Matrix4();
    pillars.forEach(([x, y], i) => { m.makeTranslation(x, y, 0.75); refs.pil.current?.setMatrixAt(i, m); });
    plants.forEach(([x, y], i) => {
      m.makeTranslation(x, y, 0.14); refs.pot.current?.setMatrixAt(i, m);
      m.makeTranslation(x, y, 0.42); refs.leaf.current?.setMatrixAt(i, m);
    });
    for (const r of Object.values(refs)) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  }, [pillars, plants]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group>
      {pillars.length > 0 && (
        <instancedMesh frustumCulled={false} ref={refs.pil} args={[null, null, pillars.length]} castShadow key={'p' + pillars.length}>
          <cylinderGeometry args={[0.17, 0.17, 1.5, 20]} /><meshStandardMaterial color="#dad3c3" roughness={0.5} />
        </instancedMesh>
      )}
      {plants.length > 0 && (
        <>
          <instancedMesh frustumCulled={false} ref={refs.pot} args={[null, null, plants.length]} key={'o' + plants.length}>
            <cylinderGeometry args={[0.16, 0.12, 0.28, 12]} /><meshStandardMaterial color="#6b5a48" roughness={0.8} />
          </instancedMesh>
          <instancedMesh frustumCulled={false} ref={refs.leaf} args={[null, null, plants.length]} castShadow key={'l' + plants.length}>
            <icosahedronGeometry args={[0.26, 1]} /><meshStandardMaterial color="#3f7d4a" roughness={0.9} flatShading />
          </instancedMesh>
        </>
      )}
    </group>
  );
}

function Props({ floor, clear = false }) {
  const tables = useMemo(() => tablesFor(floor), [floor]);
  return (
    <group>
      {/* QR / kiosk points are posters on walls in this hospital: no box is drawn for them. */}
      {!clear && !CINEMATIC && tables.map((t, i) => (
        <mesh key={i} position={[t[0], t[1], 0.1]}><cylinderGeometry args={[0.22, 0.22, 0.14, 12]} /><meshStandardMaterial color="#d8c3a0" roughness={0.7} /></mesh>
      ))}
      {/* Emergency exits are drawn as gates (EntranceGate), not floor dots. */}
    </group>
  );
}

// Garden courtyards between the wings: lawn with a hedge border and a path (no trees:
// none are inside the real building, and they hid the route).
function Gardens({ floor }) {
  const list = useMemo(() => gardens.filter((g) => g.floor === floor), [floor]);
  if (!list.length) return null;
  return (
    <group raycast={noRay}>
      {list.map((g) => (
        <group key={g.id} position={[g.x, g.y, 0]}>
          <mesh position={[0, 0, 0.03]} receiveShadow><boxGeometry args={[g.w, g.d, 0.06]} /><meshStandardMaterial color="#7fae6a" roughness={1} /></mesh>
          {[[0, g.d / 2 - 0.1, g.w, 0.2], [0, -g.d / 2 + 0.1, g.w, 0.2], [g.w / 2 - 0.1, 0, 0.2, g.d], [-g.w / 2 + 0.1, 0, 0.2, g.d]].map(([x, y, w, d], i) => (
            <mesh key={i} position={[x, y, 0.08]}><boxGeometry args={[w, d, 0.16]} /><meshStandardMaterial color="#4c7f45" roughness={0.9} /></mesh>
          ))}
          <mesh position={[0, 0, 0.065]}><boxGeometry args={[Math.min(1, g.w * 0.25), g.d - 0.6, 0.02]} /><meshStandardMaterial color="#e3d8c2" roughness={0.9} /></mesh>
        </group>
      ))}
    </group>
  );
}

// --------------------------------------------------------------------------
// Lifts and escalators — modelled to look like the real thing
// --------------------------------------------------------------------------
// Wayfinding sign at a fixed 30 px on screen at any zoom, like a map icon.
function Sign({ kind, z = 2.1, onClick }) {
  const map = useMemo(() => signTexture(kind), [kind]);
  const ref = useRef();
  const { camera, size } = useThree();
  useFrame(() => {
    const fullH = camera.view?.enabled ? camera.view.fullHeight : size.height;
    const k = (30 * 2 * Math.tan(((camera.fov / camera.zoom) * Math.PI) / 360)) / fullH;
    ref.current?.scale.set(k, k, 1);
  });
  return <sprite ref={ref} position={[0, 0, z]} onClick={onClick} renderOrder={14}><spriteMaterial map={map} toneMapped={false} sizeAttenuation={false} depthTest={false} /></sprite>;
}
function Halo({ r, on, color = '#ffc53d' }) {
  if (!on) return null;
  return <mesh position={[0, 0, 0.03]}><ringGeometry args={[r, r + 0.14, 40]} /><meshBasicMaterial color={color} /></mesh>;
}
function hoverProps(set) {
  return {
    onPointerOver: (e) => { e.stopPropagation(); set(true); document.body.style.cursor = 'pointer'; },
    onPointerOut: (e) => { e.stopPropagation(); set(false); document.body.style.cursor = 'auto'; },
  };
}
const tag = (bg) => ({ pointerEvents: 'none', color: '#fff', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', background: bg, padding: '3px 8px', borderRadius: 6, boxShadow: '0 1px 4px rgba(0,0,0,.3)' });

// Low metalness on purpose: with no environment map, true metals render near-black.
const steel = new THREE.MeshStandardMaterial({ color: '#c3c9d0', metalness: 0.25, roughness: 0.35 });
const doorGlass = new THREE.MeshStandardMaterial({ color: '#2a3441', metalness: 0.1, roughness: 0.15 });
const doorLine = new THREE.MeshBasicMaterial({ color: '#8b96a3' });

// One lift car: stainless cabinet, dark glass doors with a centre seam. The doors are modelled on the
// car's -y side and turned to the room's door side, so every lift faces the corridor in front of it.
const LIFT_YAW = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 };
function Lift({ l, active, highlight, onClick }) {
  const [hov, setHov] = useState(false);
  const click = (e) => { e.stopPropagation(); onClick(l.id); };
  return (
    <group position={[l.x, l.y, 0]} rotation={[0, 0, LIFT_YAW[l.side] || 0]} onClick={click} {...hoverProps(setHov)}>
      <mesh castShadow position={[0, 0, 0.8]} material={steel}><boxGeometry args={[0.92, 0.92, 1.6]} /></mesh>
      <mesh position={[0, -0.465, 0.66]} material={doorGlass}><boxGeometry args={[0.62, 0.02, 1.2]} /></mesh>
      <mesh position={[0, -0.478, 0.66]} material={doorLine}><boxGeometry args={[0.02, 0.01, 1.2]} /></mesh>
      <mesh position={[0, 0, 1.62]}><boxGeometry args={[0.96, 0.96, 0.05]} /><meshStandardMaterial color="#9aa4b0" metalness={0.2} roughness={0.35} /></mesh>
      <Halo r={0.72} on={highlight || active} color={active ? '#2f80ff' : '#ffc53d'} />
      {hov && !active && <Html center zIndexRange={[3, 1]} position={[0, 0, 2.2]} style={tag('#14213d')}>Lift {l.id}</Html>}
    </group>
  );
}

// Lifts grouped into banks (cars sharing a row) with ONE green sign per bank.
function LiftBanks({ floor, activeCore, highlight, onClick }) {
  const banks = useMemo(() => {
    const m = new Map();
    for (const l of lifts.filter((x) => x.floors.includes(floor))) { const k = l.y.toFixed(2); if (!m.has(k)) m.set(k, []); m.get(k).push(l); }
    return [...m.values()];
  }, [floor]);
  return (
    <group>
      {banks.map((bank, i) => {
        const cx = bank.reduce((n, l) => n + l.x, 0) / bank.length;
        return (
          <group key={i}>
            {bank.map((l) => <Lift key={l.id} l={l} active={activeCore === l.id} highlight={highlight} onClick={onClick} />)}
          </group>
        );
      })}
    </group>
  );
}

// Escalator: brushed-metal truss and skirts, ribbed treads with yellow
// safety edges, glass balustrades with black handrails, steel landing
// plates, and chevrons gliding along the steps in the direction of travel.
function Escalator({ e, highlight, active, onClick }) {
  const [hov, setHov] = useState(false);
  const rise = 1.0, up = e.dir === 'up';
  const W = Math.min(0.95, e.w * 1.2);
  const L = Math.hypot(e.d, rise), ang = (up ? 1 : -1) * Math.atan2(rise, e.d);
  const click = (ev) => { ev.stopPropagation(); onClick(e.id); };
  const N = 14;
  const chevrons = useRef([]);
  useFrame(({ clock }) => {
    const t = (clock.elapsedTime * 0.35) % 1;
    chevrons.current.forEach((m, i) => { if (m) m.position.y = -L / 2 + (((i / 3) + t) % 1) * L; });
  });
  return (
    <group position={[e.x, e.y, 0]} onClick={click} {...hoverProps(setHov)}>
      {[-1, 1].map((s) => <mesh key={s} position={[0, s * (e.d / 2 + 0.25), 0.02]} material={steel}><boxGeometry args={[W + 0.12, 0.5, 0.04]} /></mesh>)}
      <group position={[0, 0, rise / 2 + 0.05]} rotation={[ang, 0, 0]}>
        {[-1, 1].map((s) => <mesh key={s} castShadow position={[s * (W / 2 - 0.04), 0, -0.02]} material={steel}><boxGeometry args={[0.08, L, 0.3]} /></mesh>)}
        <mesh position={[0, 0, -0.12]} material={steel}><boxGeometry args={[W, L, 0.08]} /></mesh>
        {Array.from({ length: N }, (_, i) => (
          <group key={i} position={[0, -L / 2 + (i + 0.5) * (L / N), 0.06]}>
            <mesh><boxGeometry args={[W - 0.16, L / N - 0.02, 0.03]} /><meshStandardMaterial color="#8a939e" metalness={0.2} roughness={0.45} /></mesh>
            <mesh position={[0, L / N / 2 - 0.02, 0.018]}><boxGeometry args={[W - 0.16, 0.022, 0.006]} /><meshBasicMaterial color="#f2c94c" /></mesh>
          </group>
        ))}
        {[0, 1, 2].map((i) => (
          <mesh key={i} ref={(m) => { chevrons.current[i] = m; }} position={[0, 0, 0.09]} rotation={[0, 0, up ? Math.PI / 2 : -Math.PI / 2]} geometry={chevronGeo} scale={[1.6, 1.6, 1]}>
            <meshBasicMaterial color={up ? '#0e9f4f' : '#f08a24'} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <group key={s}>
            <mesh position={[s * (W / 2 - 0.05), 0, 0.36]}><boxGeometry args={[0.03, L, 0.52]} /><meshStandardMaterial color="#cfe8f5" transparent opacity={0.3} roughness={0.05} depthWrite={false} /></mesh>
            <mesh position={[s * (W / 2 - 0.05), 0, 0.64]}><boxGeometry args={[0.08, L + 0.1, 0.07]} /><meshStandardMaterial color="#1c1f24" roughness={0.4} /></mesh>
          </group>
        ))}
      </group>
      <Halo r={1.5} on={highlight || active} color={active ? '#2f80ff' : '#ffc53d'} />
      {/* one sign per up/down pair, centred between them at the far end */}
      {up && <group position={[0.5, e.d / 2 + 0.3, 0]}><Sign kind="escalator" z={2.05} onClick={click} /></group>}
      {hov && !active && <Html center zIndexRange={[3, 1]} position={[0, 0, 2.6]} style={tag('#14213d')}>Escalator {up ? 'up' : 'down'}</Html>}
    </group>
  );
}

// Staircase like the hospital's own: dark granite treads with a light nosing, warm-tan cheek
// walls on both sides and black steel handrails (posts + rail) rising with the flight.
const STAIR_MAT = {
  tread: new THREE.MeshStandardMaterial({ color: '#4b5058', roughness: 0.55 }),
  riser: new THREE.MeshStandardMaterial({ color: '#3a3e45', roughness: 0.7 }),
  nose: new THREE.MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.5 }),
  cheek: new THREE.MeshStandardMaterial({ color: '#d79a5c', roughness: 0.75 }),
  rail: new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.4, metalness: 0.6 }),
  landing: new THREE.MeshStandardMaterial({ color: '#555a63', roughness: 0.6 }),
};
// Staircase as seen on any floor of a real stairwell: on one half a flight climbs away from the
// corridor to the half landing above, on the other half a flight goes DOWN from this floor into the
// well towards the landing below. A centre wall between them, granite-grey treads with light
// nosings, a steel handrail on the up flight and a guard rail round the well. The well is drawn
// "through" the floor slab (renderOrder after the slab, painter's order inside the well).
const WELL_MAT = {
  wall: new THREE.MeshStandardMaterial({ color: '#4b5058', roughness: 0.8, depthTest: false }),
  floor: new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.9, depthTest: false }),
  tread: new THREE.MeshStandardMaterial({ color: '#7d848e', roughness: 0.55, depthTest: false }),
  nose: new THREE.MeshStandardMaterial({ color: '#e4e6ea', roughness: 0.5, depthTest: false }),
};
function Stairs({ s, highlight, active, onClick }) {
  const [hov, setHov] = useState(false);
  const dirx = s.x - s.at[0], diry = s.y - s.at[1];
  const along = Math.abs(dirx) > Math.abs(diry) ? 'x' : 'y';
  const len = along === 'x' ? s.w : s.d, wid = along === 'x' ? s.d : s.w, sgn = Math.sign(along === 'x' ? dirx : diry) || 1;
  const click = (e) => { e.stopPropagation(); onClick(s.id); };
  const P = (u, v, z) => (along === 'x' ? [sgn * u, v, z] : [v, sgn * u, z]);
  const S = (su, sv, sz) => (along === 'x' ? [su, sv, sz] : [sv, su, sz]);
  const n = 8, rise = 0.07, wall = 0.06, half = (wid - wall) / 2;
  const landD = Math.min(len * 0.28, half * 1.1), u0 = -len / 2 + 0.04, uL = len / 2 - landD, run = (uL - u0) / n;
  const vUp = -(wall / 2 + half / 2), vDn = wall / 2 + half / 2, zL = rise * n;
  const parts = [];
  // up flight: floor level at the corridor end, rising away to the half landing
  for (let i = 0; i < n; i++) {
    const top = rise * (i + 1), u = u0 + (i + 0.5) * run;
    parts.push(<mesh key={'u' + i} position={P(u, vUp, top / 2)} material={STAIR_MAT.tread} castShadow receiveShadow><boxGeometry args={S(run + 0.004, half, top)} /></mesh>);
    parts.push(<mesh key={'un' + i} position={P(u - run / 2 + 0.015, vUp, top + 0.004)} material={STAIR_MAT.nose}><boxGeometry args={S(0.03, half, 0.01)} /></mesh>);
  }
  parts.push(<mesh key="landUp" position={P((uL + len / 2) / 2, vUp, zL / 2)} material={STAIR_MAT.landing} castShadow receiveShadow><boxGeometry args={S(len / 2 - uL, half, zL)} /></mesh>);
  // down flight in the well: from floor level at the corridor end, going down away from it
  const RO = -1;
  const wellL = len / 2 - u0;   // the whole length of this half
  parts.push(<mesh key="wf" position={P((u0 + len / 2) / 2, vDn, -zL - 0.01)} material={WELL_MAT.floor} renderOrder={RO - 0.3}><boxGeometry args={S(wellL, half, 0.02)} /></mesh>);
  for (const [k, pos, size] of [
    ['wa', P(len / 2 - 0.01, vDn, -zL / 2), S(0.02, half, zL)],
    ['wb', P((u0 + len / 2) / 2, vDn + half / 2 - 0.01, -zL / 2), S(wellL, 0.02, zL)],
    ['wc', P((u0 + len / 2) / 2, vDn - half / 2 + 0.01, -zL / 2), S(wellL, 0.02, zL)],
  ]) parts.push(<mesh key={k} position={pos} material={WELL_MAT.wall} renderOrder={RO - 0.2}><boxGeometry args={size} /></mesh>);
  for (let i = n - 1; i >= 0; i--) {                       // deepest first, so higher treads paint over lower ones
    const top = -rise * (i + 1) + rise, u = u0 + (i + 0.5) * run;
    const h = top + zL;
    parts.push(<mesh key={'d' + i} position={P(u, vDn, top - h / 2)} material={WELL_MAT.tread} renderOrder={RO - 0.1 + (n - i) * 0.001}><boxGeometry args={S(run + 0.004, half - 0.04, Math.max(0.01, h))} /></mesh>);
    parts.push(<mesh key={'dn' + i} position={P(u + run / 2 - 0.015, vDn, top + 0.004)} material={WELL_MAT.nose} renderOrder={RO - 0.1 + (n - i) * 0.001 + 0.0005}><boxGeometry args={S(0.03, half - 0.04, 0.01)} /></mesh>);
  }
  // painted UP / DOWN on the flights, readable from above
  const lab = (key, text, u, v, z, ro) => parts.push(
    <mesh key={key} position={P(u, v, z)} rotation={[0, 0, along === 'x' ? (sgn > 0 ? -Math.PI / 2 : Math.PI / 2) : (sgn > 0 ? 0 : Math.PI)]} renderOrder={ro}>
      <planeGeometry args={[half * 0.8, half * 0.4]} />
      <meshBasicMaterial map={floorText(text, '#ffffff', +(half * 0.8).toFixed(2), +(half * 0.4).toFixed(2), 800)} transparent depthWrite={false} depthTest={ro >= 0} toneMapped={false} />
    </mesh>);
  lab('lu', 'UP', u0 + run * 3.5, vUp, rise * 4 + 0.006, 0);
  lab('ld', 'DOWN', u0 + run * 2.5, vDn, -rise * 2 + 0.006, RO - 0.01);
  // centre wall between the flights
  parts.push(<mesh key="mid" position={P((u0 + len / 2) / 2, 0, zL / 2)} material={STAIR_MAT.cheek} castShadow><boxGeometry args={S(len / 2 - u0, wall, zL + 0.12)} /></mesh>);
  // steel handrail on the up flight's open side; a guard rail round the well at floor level
  const railH = 0.36, slope = Math.atan2(zL, uL - u0), L = Math.hypot(zL, uL - u0);
  const rot = along === 'x' ? [0, -slope * sgn, 0] : [slope * sgn, 0, 0];
  const vr = vUp - half / 2 + 0.03;
  parts.push(<mesh key="ru" position={P((u0 + uL) / 2, vr, zL / 2 + railH)} rotation={rot} material={RAIL_STEEL}><boxGeometry args={S(L, 0.022, 0.022)} /></mesh>);
  for (let i = 0; i <= n; i += 2) parts.push(<mesh key={'pu' + i} position={P(u0 + i * run, vr, rise * i + railH / 2)} material={RAIL_STEEL}><boxGeometry args={S(0.016, 0.016, railH)} /></mesh>);
  const vg = vDn + half / 2 - 0.03;
  parts.push(<mesh key="rg" position={P((u0 + len / 2) / 2, vg, railH)} material={RAIL_STEEL}><boxGeometry args={S(len / 2 - u0, 0.022, 0.022)} /></mesh>);
  parts.push(<mesh key="rg2" position={P(len / 2 - 0.03, vDn, railH)} material={RAIL_STEEL}><boxGeometry args={S(0.022, half, 0.022)} /></mesh>);
  for (let i = 0; i <= 4; i++) parts.push(<mesh key={'pg' + i} position={P(u0 + (i / 4) * (len / 2 - u0), vg, railH / 2)} material={RAIL_STEEL}><boxGeometry args={S(0.016, 0.016, railH)} /></mesh>);
  return (
    <group position={[s.x, s.y, 0]} onClick={click} {...hoverProps(setHov)}>
      {parts}
      <Halo r={Math.max(s.w, s.d) * 0.6} on={highlight || active} />
      {(hov || active) && <Html center zIndexRange={[3, 1]} position={[0, 0, 1.6]} style={tag('#e8702a')}>{s.label}</Html>}
    </group>
  );
}
const RAIL_STEEL = new THREE.MeshStandardMaterial({ color: '#c8ccd2', roughness: 0.28, metalness: 0.85 });


// Entrance gate: dark steel portal, glass sliding doors standing half open, a mat,
// and a lit sign — the entrance name on the outside, EXIT on the inside.
const GATE_MAT = {
  steel: new THREE.MeshStandardMaterial({ color: '#23282f', roughness: 0.45, metalness: 0.55 }),
  glass: new THREE.MeshStandardMaterial({ color: '#6f7c88', transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0.45, depthWrite: false }),
  mat: new THREE.MeshStandardMaterial({ color: '#30353c', roughness: 0.95 }),
  glassNear: new THREE.MeshStandardMaterial({ color: '#9aa6b1', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false }),   // seen up close while walking through
};

// The main portico on the indoor map: a dark grey glass enclosure on dark steel posts, open at the
// front for people walking in from the avenue, no roof (so the route under it stays visible).
const PG_MAT = {
  glass: new THREE.MeshStandardMaterial({ color: '#4a5560', transparent: true, opacity: 0.5, roughness: 0.04, metalness: 0.55, depthWrite: false }),
  post: new THREE.MeshStandardMaterial({ color: '#1f242a', roughness: 0.4, metalness: 0.6 }),
};
function PorticoGlass({ floor }) {
  const items = useMemo(() => outdoorItems.filter((o) => o.floor === floor && o.kind === 'portico' && /main/i.test(o.name || '')), [floor]);
  return items.map((o, k) => {
    const { x0, x1, y0, y1 } = o, Hh = 0.9, T = 0.05;
    const onB = (x, y) => plates.some((p) => p.floor === floor && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
    const back = onB((x0 + x1) / 2, y1 + 0.3) ? 'N' : onB((x0 + x1) / 2, y0 - 0.3) ? 'S' : onB(x0 - 0.3, (y0 + y1) / 2) ? 'W' : 'E';
    const front = { N: 'S', S: 'N', E: 'W', W: 'E' }[back];
    const edges = { N: [[x0, y1], [x1, y1]], S: [[x0, y0], [x1, y0]], W: [[x0, y0], [x0, y1]], E: [[x1, y0], [x1, y1]] };
    const panels = [];
    for (const side of ['N', 'S', 'E', 'W']) {
      if (side === back) continue;
      const [a, b] = edges[side], L = Math.hypot(b[0] - a[0], b[1] - a[1]), horiz = a[1] === b[1];
      // the front is open in the middle (about 3.5 units) for the walkway
      const runs = side === front ? [[0, Math.max(0, (L - 3.5) / 2)], [L - Math.max(0, (L - 3.5) / 2), L]] : [[0, L]];
      runs.forEach(([t0, t1], i) => {
        if (t1 - t0 < 0.2) return;
        const m = (t0 + t1) / 2, cx = horiz ? Math.min(a[0], b[0]) + m : a[0], cy = horiz ? a[1] : Math.min(a[1], b[1]) + m;
        panels.push(<mesh key={side + i} position={[cx, cy, Hh / 2]} material={PG_MAT.glass} renderOrder={2} raycast={noRay}><boxGeometry args={horiz ? [t1 - t0, T, Hh] : [T, t1 - t0, Hh]} /></mesh>);
        panels.push(<mesh key={side + i + 'cap'} position={[cx, cy, Hh]} material={PG_MAT.post} raycast={noRay}><boxGeometry args={horiz ? [t1 - t0, 0.1, 0.05] : [0.1, t1 - t0, 0.05]} /></mesh>);
        for (const t of [t0, t1]) {
          const px = horiz ? Math.min(a[0], b[0]) + t : a[0], py = horiz ? a[1] : Math.min(a[1], b[1]) + t;
          panels.push(<mesh key={side + i + 'p' + t} position={[px, py, Hh / 2]} material={PG_MAT.post} raycast={noRay}><boxGeometry args={[0.14, 0.14, Hh]} /></mesh>);
        }
      });
    }
    return <group key={k}>{panels}</group>;
  });
}
function gateSignTexture(text, color, icon, H = 160) {
  const W = 1024;
  H = Math.max(48, Math.round(H));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#15191e'; g.fillRect(0, 0, W, H);
  g.fillStyle = color; g.fillRect(0, H - Math.max(5, H / 16), W, Math.max(5, H / 16));
  let x0 = 40;
  const k = H / 160;
  if (icon) {   // running figure in a green box (exit pictogram)
    g.save(); g.scale(k, k);
    g.fillStyle = '#0e9f4f'; g.fillRect(24, 22, 116, 116);
    g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.arc(92, 46, 10, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.moveTo(86, 62); g.lineTo(76, 96); g.lineTo(98, 112); g.moveTo(76, 96); g.lineTo(56, 120); g.moveTo(84, 70); g.lineTo(108, 82); g.moveTo(84, 70); g.lineTo(62, 78); g.stroke();
    g.restore(); x0 = 160 * k + 20;
  }
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
  let fs = Math.round(84 * Math.min(1.2, k)); g.font = `800 ${fs}px Inter, system-ui, sans-serif`;
  while (fs > 20 && g.measureText(text).width > W - x0 - 40) { fs -= 4; g.font = `800 ${fs}px Inter, system-ui, sans-serif`; }
  g.textAlign = icon ? 'left' : 'center';
  g.fillText(text, icon ? x0 : W / 2, H / 2 - 2);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// Which way is "outside" for an entrance: along the corridor it sits on, towards the end that
// leaves the building floor. Falls back to the nearest edge of the site.
function gateOutward(e) {
  const onFloor = (x, y) => plates.some((p) => p.floor === e.floor && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
  let best = null;
  for (const [a, b] of walkwaySegments(e.floor)) {
    const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2; if (!L2) continue;
    const t = Math.max(0, Math.min(1, ((e.x - a[0]) * (b[0] - a[0]) + (e.y - a[1]) * (b[1] - a[1])) / L2));
    const d = Math.hypot(a[0] + t * (b[0] - a[0]) - e.x, a[1] + t * (b[1] - a[1]) - e.y);
    if (!best || d < best.d) best = { d, u: [(b[0] - a[0]) / Math.sqrt(L2), (b[1] - a[1]) / Math.sqrt(L2)] };
  }
  if (best && best.d < 1.5) {
    for (const k of [1, -1]) {
      const u = [best.u[0] * k, best.u[1] * k];
      if (!onFloor(e.x + u[0] * 1.6, e.y + u[1] * 1.6) && onFloor(e.x - u[0] * 1.6, e.y - u[1] * 1.6)) return u;
    }
    for (const k of [1, -1]) { const u = [best.u[0] * k, best.u[1] * k]; if (!onFloor(e.x + u[0] * 1.6, e.y + u[1] * 1.6)) return u; }
  }
  return { W: [-1, 0], E: [1, 0], S: [0, -1], N: [0, 1] }[e.side] || [0, -1];
}
// Put the gate on the building edge (the doorway in the outer wall), not in the middle of a corridor.
function gateSpot(e, u) {
  const onFloor = (x, y) => plates.some((p) => p.floor === e.floor && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
  let best = null;
  for (let t = -3; t <= 3; t += 0.05) {
    const a = onFloor(e.x + u[0] * (t - 0.05), e.y + u[1] * (t - 0.05)), b = onFloor(e.x + u[0] * (t + 0.05), e.y + u[1] * (t + 0.05));
    if (a && !b && (best == null || Math.abs(t) < Math.abs(best))) best = t;
  }
  return best == null ? [e.x, e.y] : [e.x + u[0] * best, e.y + u[1] * best];
}
// Entrance / exit: glass sliding doors in a slim dark frame on the building line, the name on a
// lit sign over the doors and a mat. Exits are narrower with a green running-man
// sign; the inside face says EXIT (or NO EXIT for an entry-only door).
// A gate standing free of any wall, for the follow camera: its glass each side, and the sign over the way through.
function gateWalls(e) {
  const out = e.rot == null ? gateOutward(e) : [Math.sin((e.rot * Math.PI) / 180), -Math.cos((e.rot * Math.PI) / 180)];
  const [x, y] = e.rot == null ? gateSpot(e, out) : [e.x, e.y], W = e.main || /main/i.test(e.name) ? 2.6 : e.exit ? 1.3 : 1.8;
  const seg = (a, b, more) => ({ ax: x + out[1] * a, ay: y - out[0] * a, bx: x + out[1] * b, by: y - out[0] * b, len: Math.abs(b - a), ...more });
  return [seg(-W / 2 - 0.05, -W * 0.22), seg(W * 0.22, W / 2 + 0.05), seg(-W * 0.22, W * 0.22, { door: true, pass: true, head: 1.0 })];
}
function EntranceGate({ e, onPick, eye = false, bare = false }) {
  // facing set in the admin (degrees, 0 = outside is down the admin plan) wins over the automatic one
  const out = useMemo(() => (e.rot == null ? gateOutward(e) : [Math.sin((e.rot * Math.PI) / 180), -Math.cos((e.rot * Math.PI) / 180)]), [e]);
  const at = useMemo(() => (e.rot == null ? gateSpot(e, out) : [e.x, e.y]), [e, out]);
  const yaw = Math.atan2(out[1], out[0]) - Math.PI / 2;          // local +y = outside
  const main = e.main || /main/i.test(e.name), emerg = e.exit || /emergency/i.test(e.name);
  const W = main ? 2.6 : e.exit ? 1.3 : 1.8, H = 1.0, F = 0.05;   // doorway width, door height, frame
  const depth = main ? 1.5 : e.exit ? 0.7 : 1.0, cw = W + 0.5;   // tap area depth, sign width
  const base = e.name.replace(/\s*\(.*\)\s*/g, '').toUpperCase();
  const label = e.direction === 'out' && !e.exit ? `${base} · EXIT ONLY` : e.exit ? 'EMERGENCY EXIT' : base;
  const inside = e.direction === 'in' ? 'NO EXIT' : 'EXIT';
  const tex = useMemo(() => ({
    outside: gateSignTexture(label, emerg ? '#e5484d' : '#0e9f4f', !!e.exit, 1024 * 0.18 / (cw - 0.38)),
    inside: gateSignTexture(inside, inside === 'EXIT' ? '#0e9f4f' : '#e5484d', inside === 'EXIT'),
  }), [label, emerg, inside, e.exit, cw]);
  useEffect(() => () => { tex.outside.dispose(); tex.inside.dispose(); }, [tex]);
  const fasciaH = 0.2;
  const tap = onPick && e.id && (
    <mesh position={[0, depth / 2, H / 2 + 0.2]} onClick={(ev) => { ev.stopPropagation(); onPick(e.id); }}
      onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
      <boxGeometry args={[cw, depth + 0.6, H + 0.6]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
  // Cinematic look: an entrance that is a glass door in the outer wall is drawn by the glass entrance
  // (doors, name, EXIT sign); here only the tap target that opens its card.
  if (bare) return <group position={[at[0], at[1], 0]} rotation={[0, 0, yaw]}>{tap}</group>;
  return (
    <group position={[at[0], at[1], 0]} rotation={[0, 0, yaw]} raycast={noRay}>
      {/* door frame on the building line: two jambs, a head, glass sliding leaves standing half open */}
      {[-1, 1].map((k) => (
        <mesh key={k} position={[k * (W / 2 + F / 2), 0, H / 2]} material={GATE_MAT.steel} castShadow><boxGeometry args={[F, F * 1.6, H]} /></mesh>
      ))}
      <mesh position={[0, 0, H + F / 2]} material={GATE_MAT.steel}><boxGeometry args={[W + F * 2, F * 1.6, F]} /></mesh>
      {[-1, 1].map((k) => (
        <group key={'g' + k}>
          <mesh position={[k * W * 0.36, 0.02, H / 2]} material={eye ? GATE_MAT.glassNear : GATE_MAT.glass} renderOrder={2}><boxGeometry args={[W * 0.27, 0.02, H - 0.02]} /></mesh>
          <mesh position={[k * (W * 0.36 - W * 0.135), 0.02, H / 2]} material={GATE_MAT.steel}><boxGeometry args={[0.025, 0.03, H - 0.02]} /></mesh>
        </group>
      ))}
      {/* name sign over the doors (no canopy: it hid the doorway and cluttered the map) */}
      {!eye && <mesh position={[0, 0.03, H + 0.17]} material={GATE_MAT.steel}><boxGeometry args={[cw - 0.3, 0.04, fasciaH + 0.02]} /></mesh>}
      {!eye && <mesh position={[0, 0.056, H + 0.17]} rotation={[Math.PI / 2, Math.PI, 0]}><planeGeometry args={[cw - 0.38, fasciaH - 0.02]} /><meshBasicMaterial map={tex.outside} toneMapped={false} /></mesh>}
      {!eye && <mesh position={[0, -0.05, H + 0.16]} material={GATE_MAT.steel}><boxGeometry args={[W * 0.6, 0.03, W * 0.6 * 160 / 1024 + 0.02]} /></mesh>}
      {!eye && <mesh position={[0, -0.068, H + 0.16]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[W * 0.6, W * 0.6 * 160 / 1024]} /><meshBasicMaterial map={tex.inside} toneMapped={false} /></mesh>}
      {/* mat under the doors */}
      <mesh position={[0, 0.2, 0.006]} material={GATE_MAT.mat}><boxGeometry args={[W, 0.8, 0.012]} /></mesh>
      {/* tap target: opens the entrance card (with its photo) */}
      {tap}
    </group>
  );
}

// Photo points set up in the admin: a real photo of a landmark (a statue, a shrine, a mural,
// the reception) standing where it really is, so visitors recognise the spot.
const PHOTO_MAT = {
  frame: new THREE.MeshStandardMaterial({ color: '#2a2f37', roughness: 0.5, metalness: 0.3 }),
  gold: new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 0.35, metalness: 0.7 }),
  wood: new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 0.6 }),
  base: new THREE.MeshStandardMaterial({ color: '#e9e3d6', roughness: 0.6 }),
};
function usePhotoTexture(url) {
  const [tex, setTex] = useState(null);
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    const l = new THREE.TextureLoader(); l.setCrossOrigin('anonymous');
    l.load(url, (t) => { if (!live) { t.dispose(); return; } t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; setTex(t); }, undefined, () => {});
    return () => { live = false; };
  }, [url]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}
// A board hung high over the walking line (the founders' busts). In the cinematic look it hangs at least 2.9 m up
// (boardZ), clear of the guide's head, and the camera passes underneath.
function LedgeBoard({ p, tex, aspect, yaw, onClick, hp, label, pop }) {
  const W = p.w, H = Math.min(W * aspect, 1.2), z0 = CINEMATIC ? boardZ(p) : Math.max(0.6, p.elev || 0.95);
  const photo = useMemo(() => (tex ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) : new THREE.MeshStandardMaterial({ color: '#d9dde3' })), [tex]);
  useEffect(() => () => photo.dispose(), [photo]);
  return (
    <group position={[p.x, p.y, 0]} rotation={[0, 0, yaw]} onClick={onClick} {...hp}>
      <mesh position={[0, -0.03, z0 + H / 2]} material={SHRINE_MAT.wood} castShadow><boxGeometry args={[W + 0.2, 0.05, H + 0.16]} /></mesh>
      <mesh position={[0, 0.0, z0 + H / 2]} rotation={[-Math.PI / 2, 0, Math.PI]} material={photo}><planeGeometry args={[W, H]} /></mesh>
      <mesh position={[0, 0.06, z0 - 0.02]} material={SHRINE_MAT.wood}><boxGeometry args={[W + 0.3, 0.16, 0.04]} /></mesh>
      <mesh position={[0, 0.14, z0 - 0.02]} material={SHRINE_MAT.brass}><boxGeometry args={[W + 0.3, 0.01, 0.045]} /></mesh>
      {label}
      {pop}
    </group>
  );
}
function PhotoPoint({ p, fp }) {
  const tierNow = useTier();
  const realLm = REALISTIC && tierNow === 'high';
  const tex = usePhotoTexture(p.image);
  const [open, setOpen] = useState(false);
  const [hov, setHov] = useState(false);       // name shown on hover / tap only, so it never piles onto other labels
  const hp = hoverProps(setHov);
  const aspect = tex?.image ? tex.image.height / tex.image.width : 0.75;
  const yaw = Math.PI + p.rot;   // local +y faces the visitor: rot 0 faces down the admin plan (map -y)
  const B = 0.035;
  const pop = open && (
    <Html center zIndexRange={[20, 10]} position={[0, 0.3, 2.2]}>
      <div className="photoPop" onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
        {p.image && <img src={p.image} alt={p.title} />}
        <b>{p.title}</b>
      </div>
    </Html>
  );
  const toggle = (e) => { e.stopPropagation(); setOpen((o) => !o); };
  // High tier: the modelled landmark stands where the photo point is (the photo still opens on a tap).
  if (realLm && !CINEMATIC && (p.style === 'shrine' || p.style === 'ledge')) {
    const shrine = p.style === 'shrine';
    const s = shrine ? Math.max(0.6, (p.w * 2.5) / 1.32) : Math.max(0.5, (p.w * 2.5) / 4.3);
    const z = shrine ? 0 : Math.max(0.6, p.elev || 0.95) - 0.64 * s;
    const H = shrine ? 2.72 * 0.4 * s : 0.4 * s;
    return (
      <group position={[p.x, p.y, 0]} rotation={[0, 0, yaw]} onClick={toggle} {...hp}>
        <Landmark name={shrine ? 'lm_shrine' : 'lm_founders_busts'} rot={Math.PI} scale={s} z={z} />
        <mesh position={[0, 0, (shrine ? 0 : z + 0.64 * s) + H / 2]} visible={false}><boxGeometry args={[shrine ? 0.6 * s : p.w, 0.5, H]} /></mesh>
        {!fp && hov && p.title && <Html center zIndexRange={[3, 1]} position={[0, 0.1, (shrine ? 0 : z + 0.64 * s) + H + 0.35]} style={tag('#6d3fbf')}>{p.title}</Html>}
        {pop}
      </group>
    );
  }
  if (p.style === 'shrine') {
    // Glass shrine cabinet (like the Selva Ganapathi shrine in the entrance hall): a rounded
    // dark-bronze base and crown with a curved glass case between them; the photo is inside.
    const R = Math.max(0.2, p.w / 2), base = 0.3, glassH = 0.55, crown = 0.14;
    const ph = glassH * 0.94, pw = Math.min(R * 1.7, ph / aspect);
    return (
      <group position={[p.x, p.y, 0]} rotation={[0, 0, yaw]} onClick={toggle} {...hp}>
        <mesh position={[0, 0, base / 2]} rotation={[Math.PI / 2, 0, 0]} material={SHRINE_MAT.bronze} castShadow><cylinderGeometry args={[R, R * 1.03, base, 28]} /></mesh>
        <mesh position={[0, 0, base + glassH / 2]} rotation={[Math.PI / 2, 0, 0]} material={SHRINE_MAT.glass} renderOrder={2}><cylinderGeometry args={[R * 0.97, R * 0.97, glassH, 28, 1, true]} /></mesh>
        <mesh position={[0, 0, base + glassH + crown / 2]} rotation={[Math.PI / 2, 0, 0]} material={SHRINE_MAT.bronze} castShadow><cylinderGeometry args={[R, R, crown, 28]} /></mesh>
        <mesh position={[0, R * 0.55, base + 0.015 + ph / 2]} rotation={[-Math.PI / 2, 0, Math.PI]}>
          <planeGeometry args={[pw, ph]} />{tex ? <meshBasicMaterial map={tex} toneMapped={false} /> : <meshStandardMaterial color="#3a3f47" />}
        </mesh>
        <mesh position={[0, R * 1.0, base + glassH + crown * 0.45]} material={SHRINE_MAT.brass}><boxGeometry args={[R * 0.9, 0.01, crown * 0.3]} /></mesh>
        {!fp && hov && p.title && <Html center zIndexRange={[3, 1]} position={[0, 0.1, base + glassH + crown + 0.35]} style={tag('#6d3fbf')}>{p.title}</Html>}
        {pop}
      </group>
    );
  }
  if (p.style === 'ledge') {
    // Mounted high on the wall (e.g. the founders' busts above the corridor opening): dark wood
    // panel, the photo, a gold ledge under it. elev = height of the ledge above the floor.
    const H = Math.min(p.w * aspect, 1.2), z0 = CINEMATIC ? boardZ(p) : Math.max(0.6, p.elev || 0.95);
    const label = !fp && hov && p.title && <Html center zIndexRange={[3, 1]} position={[0, 0.1, z0 + H + 0.3]} style={tag('#6d3fbf')}>{p.title}</Html>;
    return <LedgeBoard p={p} tex={tex} aspect={aspect} yaw={yaw} onClick={toggle} hp={hp} label={label} pop={pop} />;
  }
  const W = p.w, H = Math.min(W * aspect, 1.1), z0 = p.style === 'wall' ? 0.12 + (p.elev || 0) : 0.3;
  return (
    <group position={[p.x, p.y, 0]} rotation={[0, 0, yaw]} onClick={toggle} {...hp}>
      {p.style === 'frame' && [-1, 1].map((k) => (
        <mesh key={k} position={[k * W * 0.32, -0.05, z0 / 2]} material={PHOTO_MAT.frame}><boxGeometry args={[0.03, 0.03, z0 + 0.1]} /></mesh>
      ))}
      <mesh position={[0, -0.02, z0 + H / 2]} material={PHOTO_MAT.frame} castShadow>
        <boxGeometry args={[W + B * 2, 0.035, H + B * 2]} />
      </mesh>
      <mesh position={[0, 0.0, z0 + H / 2]} rotation={[-Math.PI / 2, 0, Math.PI]}>
        <planeGeometry args={[W, H]} />
        {tex ? <meshBasicMaterial map={tex} toneMapped={false} /> : <meshStandardMaterial color="#d9dde3" />}
      </mesh>
      {!fp && hov && p.title && <Html center zIndexRange={[3, 1]} position={[0, 0.1, z0 + H + 0.35]} style={tag('#6d3fbf')}>{p.title}</Html>}
      {pop}
    </group>
  );
}
const SHRINE_MAT = {
  bronze: new THREE.MeshStandardMaterial({ color: '#3b2a24', roughness: 0.25, metalness: 0.55 }),
  glass: new THREE.MeshStandardMaterial({ color: '#cfe6f2', transparent: true, opacity: 0.22, roughness: 0.02, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  brass: new THREE.MeshStandardMaterial({ color: '#c6a75a', roughness: 0.3, metalness: 0.85 }),
  wood: new THREE.MeshStandardMaterial({ color: '#3d1f17', roughness: 0.5 }),
};


// --------------------------------------------------------------------------
// Route: thick blue path with a white casing, moving chevrons, start dot and
// destination pin. Drawn without depth testing so nothing can hide it.
// --------------------------------------------------------------------------
function roundCorners(route, r = 0.5) {
  if (!route || route.length < 3) return route;
  const out = [route[0]];
  for (let i = 1; i < route.length - 1; i++) {
    const [p, c, n] = [route[i - 1], route[i], route[i + 1]];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = [c[0] - ((c[0] - p[0]) / l1) * rr, c[1] - ((c[1] - p[1]) / l1) * rr];
    const b = [c[0] + ((n[0] - c[0]) / l2) * rr, c[1] + ((n[1] - c[1]) / l2) * rr];
    for (let t = 0; t <= 1.0001; t += 0.25) {
      const u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
  }
  out.push(route[route.length - 1]);
  return out;
}

// Point + heading at distance s along a polyline.
function sampler(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  return {
    total,
    at(s) {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const seg = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / seg;
      const [a, b] = [pts[i - 1], pts[i]];
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    },
  };
}


const chevronGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.09, 0); s.lineTo(-0.06, 0.1); s.lineTo(-0.06, 0.045); s.lineTo(0.02, 0); s.lineTo(-0.06, -0.045); s.lineTo(-0.06, -0.1); s.closePath();
  return new THREE.ShapeGeometry(s);
})();

// Route: a clean blue line with a dark casing and soft glow, and faint
// chevrons flowing along it. Drawn without depth testing so nothing hides it.
const ROUTE_STD = { glow: '#2f80ff', edge: '#0b1a3a', core: '#2f80ff' };
const ROUTE_CINE = { glow: '#ff2d95', edge: '#2a0618', core: '#ff3d9e' };     // a game's GPS line
function RouteLine({ route, occlude = true }) {
  const pts = useMemo(() => roundCorners(route), [route]);
  const pts3 = useMemo(() => pts.map((p) => [p[0], p[1], 0.14]), [pts]);
  const samp = useMemo(() => sampler(pts), [pts]);
  const GAP = 1.4;
  const count = Math.min(90, Math.floor(samp.total / GAP));
  const refs = useRef([]);
  useFrame(({ clock }) => {
    const shift = (clock.elapsedTime * 0.9) % GAP;
    refs.current.forEach((m, i) => {
      if (!m) return;
      const p = samp.at(Math.min(samp.total, 0.4 + i * GAP + shift));
      m.position.set(p.x, p.y, 0.16);
      m.rotation.z = p.ang;
    });
  });
  const common = { depthTest: occlude, depthWrite: false, transparent: true };
  const C = CINEMATIC ? ROUTE_CINE : ROUTE_STD;
  return (
    <group>
      <Line points={pts3} color={C.glow} lineWidth={14} opacity={0.18} renderOrder={ROUTE_ORDER} {...common} />
      <Line points={pts3} color={C.edge} lineWidth={8} opacity={0.55} renderOrder={ROUTE_ORDER + 1} {...common} />
      <Line points={pts3} color={C.core} lineWidth={5} renderOrder={ROUTE_ORDER + 2} {...common} />
      {Array.from({ length: count }, (_, i) => (
        <mesh key={i} ref={(m) => { refs.current[i] = m; }} geometry={chevronGeo} renderOrder={ROUTE_ORDER + 3}>
          <meshBasicMaterial color="#ffffff" opacity={0.75} {...common} />
        </mesh>
      ))}
    </group>
  );
}

const chip = (bg, fg = '#fff') => ({ pointerEvents: 'none', background: bg, color: fg, fontSize: 12, fontWeight: 600, padding: '4px 9px', borderRadius: 6, whiteSpace: 'nowrap', boxShadow: '0 2px 8px rgba(0,0,0,.35)' });

function StartPin({ x, y, label }) {
  const common = { depthTest: false, depthWrite: false, transparent: true };
  return (
    <group position={[x, y, 0.2]}>
      <mesh renderOrder={ROUTE_ORDER + 4}><circleGeometry args={[0.45, 32]} /><meshBasicMaterial color="#2f80ff" opacity={0.2} {...common} /></mesh>
      <mesh renderOrder={ROUTE_ORDER + 5}><circleGeometry args={[0.27, 32]} /><meshBasicMaterial color="#ffffff" {...common} /></mesh>
      <mesh renderOrder={ROUTE_ORDER + 6}><circleGeometry args={[0.19, 32]} /><meshBasicMaterial color="#2f80ff" {...common} /></mesh>
      {label && <Html center position={[0, 0, 1.0]} zIndexRange={[4, 2]} style={chip('#2f80ff')}>{label}</Html>}
    </group>
  );
}
// Where this floor's walk ends when it isn't the destination (a lift or
// escalator): a small dark marker and chip, no pin.
function TransferMarker({ x, y, label, at, small = false }) {        // small: at eye level it lies on the floor, behind the guide's legs
  const common = { depthTest: small, depthWrite: false, transparent: true };
  return (
    <group position={[x, y, small ? 0.03 : 0.2]}>
      <mesh renderOrder={ROUTE_ORDER + 4}><circleGeometry args={[0.29, 32]} /><meshBasicMaterial color="#ffffff" {...common} /></mesh>
      <mesh position={[0, 0, 0.004]} renderOrder={ROUTE_ORDER + 5}><circleGeometry args={[0.2, 32]} /><meshBasicMaterial color="#0e9f4f" {...common} /></mesh>
      {label && <Html center position={at ? [at[0] - x, at[1] - y, 2.3 - 0.2] : [0, 0, 1.2]} zIndexRange={[4, 2]} style={{ ...chip('#0e1a2e'), border: '1px solid #0e9f4f' }}>{label}</Html>}
    </group>
  );
}
function DestPin({ x, y, label, small = false }) {
  const g = useRef();
  useFrame(({ clock, camera }) => {
    if (!g.current) return;
    g.current.position.z = 0.1 * Math.sin(clock.elapsedTime * 2.2);
    // at eye level the pin shrinks away as you arrive (it would fill the view); the ring and the name stay
    if (small) g.current.scale.setScalar(0.28 * THREE.MathUtils.smoothstep(Math.hypot(camera.position.x - x, camera.position.y - y), 1.8, 3.4));
  });
  // small: at eye level (walking) the ring lies on the floor behind things (it used to paint over the
  // guide's legs) and the pin floats just above head height instead of in front of his face.
  return (
    <group position={[x, y, 0]}>
      {small && CINEMATIC ? (
        // walking: a crisp target on the floor (opaque, not lit, no glow): red ring, white inside, red centre
        <group position={[0, 0, 0.018]}>
          <mesh renderOrder={ROUTE_ORDER + 3}><ringGeometry args={[0.2, 0.27, 48]} /><meshBasicMaterial color="#e0262e" toneMapped={false} depthWrite={false} /></mesh>
          <mesh position={[0, 0, -0.002]} renderOrder={ROUTE_ORDER + 3}><circleGeometry args={[0.2, 48]} /><meshBasicMaterial color="#ffffff" toneMapped={false} depthWrite={false} /></mesh>
          <mesh position={[0, 0, 0.001]} renderOrder={ROUTE_ORDER + 4}><circleGeometry args={[0.09, 32]} /><meshBasicMaterial color="#e0262e" toneMapped={false} depthWrite={false} /></mesh>
        </group>
      ) : <mesh position={[0, 0, small ? 0.016 : 0.18]} renderOrder={ROUTE_ORDER + 3}><circleGeometry args={[small ? 0.3 : 0.36, 32]} /><meshBasicMaterial color="#e5484d" transparent opacity={small ? 0.35 : 0.3} depthTest={small} depthWrite={false} /></mesh>}
      <group position={[0, 0, small ? 0.45 : 0]}><group ref={g} scale={small ? 0.28 : 1} visible>
        <mesh castShadow position={[0, 0, 1.75]}><sphereGeometry args={[0.36, 24, 18]} /><meshStandardMaterial color="#e5484d" roughness={0.4} /></mesh>
        <mesh position={[0, 0, 1.77]}><sphereGeometry args={[0.14, 16, 12]} /><meshBasicMaterial color="#fff" /></mesh>
        <mesh castShadow position={[0, 0, 1.22]} rotation={[-Math.PI / 2, 0, 0]}><coneGeometry args={[0.31, 0.9, 24]} /><meshStandardMaterial color="#e5484d" roughness={0.4} /></mesh>
      </group></group>
      {REALISTIC && !(CINEMATIC && small) && <DestBeam />}{/* no red light column while walking: it glared on the doors */}
      {label && <Html center position={[0, 0, small ? 1.3 : 2.6]} zIndexRange={[4, 2]} style={chip('#e5484d')}>{label}</Html>}
    </group>
  );
}

// --------------------------------------------------------------------------
// Parking decks: zone tint, painted bay lines and numbers, accessible bays,
// the saved car, and the lift lobby. Bays are clickable to save your car.
// --------------------------------------------------------------------------
function ParkingLayer({ floor, parking, selectedSlotId, savedSlotId, onPickSlot }) {
  const { zones, slots } = parking;
  const lines = useMemo(() => {
    const pos = [];
    for (const sl of slots) {
      // Three painted sides; the side facing the aisle (nearest the door) stays open.
      const p = sl.poly;
      let open = -1, bd = Infinity;
      if (sl.door) p.forEach((a, i) => { const b = p[(i + 1) % p.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dd = Math.hypot(m[0] - sl.door[0], m[1] - sl.door[1]); if (dd < bd) { bd = dd; open = i; } });
      p.forEach((a, i) => { if (i === open) return; const b = p[(i + 1) % p.length]; pos.push(a[0], a[1], 0.03, b[0], b[1], 0.03); });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [slots]);
  useEffect(() => () => lines.dispose(), [lines]);
  const zoneShapes = useMemo(() => zones.map((z) => { const sh = new THREE.Shape(); z.poly.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath(); return { z, sh }; }), [zones]);
  return (
    <group>
      {zoneShapes.map(({ z, sh }) => (
        <mesh key={z.id} position={[0, 0, 0.006]}><shapeGeometry args={[sh]} /><meshBasicMaterial color={z.color} transparent opacity={0.1} depthWrite={false} /></mesh>
      ))}
      <lineSegments geometry={lines}><lineBasicMaterial color="#f4f4ef" /></lineSegments>
      <Line points={[...OUTLINE, OUTLINE[0]].map(([x, y]) => [x * 0.985, y * 0.995, 0.035])} color="#f5b700" lineWidth={2} transparent opacity={0.8} />
      {!CINEMATIC && <ParkedCars slots={slots} skipIds={[selectedSlotId, savedSlotId]} />}
      <ParkingColumns floor={floor} />
      {slots.map((sl) => <Bay key={sl.id} sl={sl} selected={sl.slotId === selectedSlotId} saved={sl.slotId === savedSlotId} onPick={onPickSlot} />)}
      {zones.map((z) => (
        <mesh key={'zl' + z.id} position={[z.x, z.y, 0.02]}>
          <planeGeometry args={[2.4, 0.6]} />
          <meshBasicMaterial map={floorText(z.name.toUpperCase(), z.color, 2.4, 0.6, 800)} transparent depthWrite={false} opacity={0.75} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
function Bay({ sl, selected, saved, onPick }) {
  const p = sl.poly;
  const ang = Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
  const w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), l = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
  const fill = saved ? '#12a150' : selected ? '#2f80ff' : sl.accessible ? '#2563eb' : sl.ev ? '#0f766e' : null;
  const [hov, setHov] = useState(false);
  return (
    <group position={[sl.x, sl.y, 0]} rotation={[0, 0, ang]}
      onClick={(e) => { e.stopPropagation(); onPick?.(sl); }}
      onPointerOver={(e) => { e.stopPropagation(); setHov(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHov(false); document.body.style.cursor = 'auto'; }}>
      <mesh position={[0, 0, 0.015]}>
        <planeGeometry args={[w * 0.9, l * 0.94]} />
        <meshBasicMaterial color={fill || '#ffffff'} transparent opacity={fill ? (saved || selected ? 0.85 : 0.45) : hov ? 0.12 : 0.001} depthWrite={false} />
      </mesh>
      <mesh position={[0, -l * 0.3, 0.025]} rotation={[0, 0, Math.PI / 2]}>
        <planeGeometry args={[l * 0.34, w * 0.8]} />
        <meshBasicMaterial map={floorText(sl.code, '#ffffff', +(l * 0.34).toFixed(2), +(w * 0.8).toFixed(2), 700)} transparent depthWrite={false} opacity={0.85} toneMapped={false} />
      </mesh>
      {sl.accessible && !saved && (
        <mesh position={[0, l * 0.12, 0.025]}><planeGeometry args={[w * 0.7, w * 0.7]} /><meshBasicMaterial map={floorText('♿', '#ffffff', 0.7, 0.7, 400)} transparent depthWrite={false} toneMapped={false} /></mesh>
      )}
      {(saved || selected) && (
        <>
          <Line points={[[-w * 0.46, -l * 0.47, 0.05], [w * 0.46, -l * 0.47, 0.05], [w * 0.46, l * 0.47, 0.05], [-w * 0.46, l * 0.47, 0.05], [-w * 0.46, -l * 0.47, 0.05]]} color="#38bdf8" lineWidth={9} opacity={0.35} transparent depthTest={false} renderOrder={ROUTE_ORDER} />
          <Line points={[[-w * 0.46, -l * 0.47, 0.06], [w * 0.46, -l * 0.47, 0.06], [w * 0.46, l * 0.47, 0.06], [-w * 0.46, l * 0.47, 0.06], [-w * 0.46, -l * 0.47, 0.06]]} color="#bae6fd" lineWidth={3} depthTest={false} renderOrder={ROUTE_ORDER + 1} />
        </>
      )}
      {saved && <CarMarker l={l} />}
    </group>
  );
}
function CarMarker({ l }) {
  const g = useRef();
  useFrame(({ clock }) => { if (g.current) g.current.position.z = 1.4 + 0.12 * Math.sin(clock.elapsedTime * 2.2); });
  return (
    <group>
      <mesh position={[0, l * 0.05, 0.25]} castShadow><boxGeometry args={[0.72, 1.3, 0.42]} /><meshStandardMaterial color="#e5e7eb" roughness={0.35} metalness={0.2} /></mesh>
      <mesh position={[0, l * 0.05, 0.55]}><boxGeometry args={[0.6, 0.72, 0.3]} /><meshStandardMaterial color="#1f2937" roughness={0.2} /></mesh>
      <group ref={g}><mesh><sphereGeometry args={[0.2, 16, 12]} /><meshBasicMaterial color="#12a150" /></mesh></group>
    </group>
  );
}

// ---- Basement look: parked cars, banded columns with the deck letter, hazard bases ----
const CAR_COLOURS = ['#f4f4f2', '#f4f4f2', '#dfe2e7', '#c5c9d0', '#8d939c', '#1b1d22', '#24262d', '#1f3b7a', '#8c2a2a', '#d9dce1'];
const hash01 = (str, k = 0) => { let h = 2166136261 ^ k; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };

function ParkedCars({ slots, skipIds = [] }) {
  const cars = useMemo(() => {
    const out = [];
    for (const sl of slots) {
      if (skipIds.includes(sl.slotId) || hash01(sl.slotId, 7) < 0.34) continue;           // about two bays in three are taken
      const p = sl.poly;
      const ang = Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
      const w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), l = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
      out.push({ x: sl.x, y: sl.y, ang, w, l, c: CAR_COLOURS[Math.floor(hash01(sl.slotId, 3) * CAR_COLOURS.length)], flip: hash01(sl.slotId, 11) < 0.5 ? 1 : -1 });
    }
    return out;
  }, [slots, skipIds.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const refs = { body: useRef(), glass: useRef(), roof: useRef(), wheel: useRef() };
  useEffect(() => {
    const o = new THREE.Object3D(), col = new THREE.Color();
    const put = (mesh, i, c, lx, ly, lz, sx, sy, sz, rotX = 0) => {
      o.position.set(c.x, c.y, 0); o.rotation.set(0, 0, c.ang); o.updateMatrix();
      const base = o.matrix.clone();
      const loc = new THREE.Object3D(); loc.position.set(lx, ly * c.flip, lz); loc.scale.set(sx, sy, sz); loc.rotation.set(rotX, 0, 0); loc.updateMatrix();
      mesh.setMatrixAt(i, base.multiply(loc.matrix));
    };
    cars.forEach((c, i) => {
      put(refs.body.current, i, c, 0, 0, 0.2, c.w * 0.72, c.l * 0.86, 0.26);
      put(refs.glass.current, i, c, 0, -c.l * 0.03, 0.43, c.w * 0.62, c.l * 0.46, 0.2);
      put(refs.roof.current, i, c, 0, -c.l * 0.03, 0.54, c.w * 0.6, c.l * 0.38, 0.05);
      refs.body.current.setColorAt(i, col.set(c.c)); refs.roof.current.setColorAt(i, col.set(c.c));
      [[-1, 0.29], [1, 0.29], [-1, -0.29], [1, -0.29]].forEach(([sx, sy], k) => {
        const m = refs.wheel.current, j = i * 4 + k;
        o.position.set(c.x, c.y, 0); o.rotation.set(0, 0, c.ang); o.updateMatrix();
        const loc = new THREE.Object3D(); loc.position.set(sx * c.w * 0.36, sy * c.l * c.flip, 0.1); loc.rotation.set(0, 0, Math.PI / 2); loc.updateMatrix();
        m.setMatrixAt(j, o.matrix.clone().multiply(loc.matrix));
      });
    });
    for (const r of Object.values(refs)) if (r.current) { r.current.instanceMatrix.needsUpdate = true; if (r.current.instanceColor) r.current.instanceColor.needsUpdate = true; }
  }, [cars]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cars.length) return null;
  const n = cars.length, key = 'cars' + n;
  return (
    <group raycast={noRay}>
      <instancedMesh frustumCulled={false} key={key + 'b'} ref={refs.body} args={[null, null, n]} castShadow raycast={noRay}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color="#ffffff" roughness={0.3} metalness={0.45} /></instancedMesh>
      <instancedMesh frustumCulled={false} key={key + 'g'} ref={refs.glass} args={[null, null, n]} raycast={noRay}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color="#141a24" roughness={0.1} metalness={0.7} /></instancedMesh>
      <instancedMesh frustumCulled={false} key={key + 'r'} ref={refs.roof} args={[null, null, n]} raycast={noRay}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color="#ffffff" roughness={0.3} metalness={0.45} /></instancedMesh>
      <instancedMesh frustumCulled={false} key={key + 'w'} ref={refs.wheel} args={[null, null, n * 4]} raycast={noRay}><cylinderGeometry args={[0.1, 0.1, 0.09, 12]} /><meshStandardMaterial color="#0c0d10" roughness={0.9} /></instancedMesh>
    </group>
  );
}

function ParkingColumns({ floor }) {
  const spots = useMemo(() => {
    const out = [], segs = walkwaySegments(floor);
    const clear = (x, y) => segs.every(([a, b]) => {
      const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2));
      return Math.hypot(x - (a[0] + t * (b[0] - a[0])), y - (a[1] + t * (b[1] - a[1]))) > 1.3;
    });
    for (let y = -22; y <= 20; y += 4.5) for (const x of [-4.5, 3.4]) if (insideOutline(x, y) && clear(x, y)) out.push([x, y]);
    return out;
  }, [floor]);
  const tex = useMemo(() => floorText(floor, '#ffffff', 0.4, 0.4, 900), [floor]);
  return (
    <group raycast={noRay}>
      {spots.map(([x, y], i) => (
        <group key={i} position={[x, y, 0]}>
          <mesh castShadow position={[0, 0, 0.8]}><boxGeometry args={[0.42, 0.42, 1.6]} /><meshStandardMaterial color="#cfd4dc" roughness={0.55} /></mesh>
          <mesh position={[0, 0, 1.62]}><boxGeometry args={[0.52, 0.52, 0.08]} /><meshStandardMaterial color="#9aa1ad" roughness={0.5} /></mesh>
          <mesh position={[0, 0, 0.95]}><boxGeometry args={[0.45, 0.45, 0.46]} /><meshStandardMaterial color="#1e4fa8" roughness={0.45} /></mesh>
          {[[0, -0.226, 0], [0, 0.226, Math.PI], [0.226, 0, Math.PI / 2], [-0.226, 0, -Math.PI / 2]].map(([px, py, rz], k) => (
            <mesh key={k} position={[px, py, 0.95]} rotation={[Math.PI / 2, rz, 0]}><planeGeometry args={[0.36, 0.36]} /><meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} /></mesh>
          ))}
          <mesh position={[0, 0, 0.07]}><boxGeometry args={[0.54, 0.54, 0.14]} /><meshStandardMaterial color="#f5b700" roughness={0.6} /></mesh>
          <mesh position={[0, 0, 0.13]}><boxGeometry args={[0.55, 0.55, 0.035]} /><meshStandardMaterial color="#15161a" roughness={0.7} /></mesh>
          <mesh position={[0.62, 0, 1.25]}><boxGeometry args={[0.9, 0.05, 0.05]} /><meshBasicMaterial color="#e8f6ff" toneMapped={false} /></mesh>
        </group>
      ))}
    </group>
  );
}
function LiftLobby() {
  const xs = lifts.map((l) => l.x), ys = lifts.map((l) => l.y);
  const [x0, x1, y0, y1] = [Math.min(...xs) - 0.9, Math.max(...xs) + 0.9, Math.min(...ys) - 0.9, Math.max(...ys) + 0.9];
  const tile = useMemo(() => tileTexture('#d8d4cb', 'rgba(90,80,60,.18)', [4, 3]), []);
  return (
    <group>
      <mesh position={[(x0 + x1) / 2, (y0 + y1) / 2, 0.008]}><planeGeometry args={[x1 - x0, y1 - y0]} /><meshStandardMaterial map={tile} roughness={0.4} /></mesh>
      <mesh position={[(x0 + x1) / 2, y1 + 0.35, 0.02]}>
        <planeGeometry args={[3.2, 0.55]} /><meshBasicMaterial map={floorText('LIFT LOBBY', '#f2c94c', 3.2, 0.55, 800)} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

// "You are here": pulsing blue dot that follows FROM. Kept mounted and
// toggled, since unmounting drei <Html> on a floor switch throws in React 19.
function YouAreHere({ point, label = 'You are here' }) {
  const ring = useRef();
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const t = (clock.elapsedTime % 1.6) / 1.6;
    ring.current.scale.setScalar(0.6 + t * 1.2);
    ring.current.material.opacity = 0.45 * (1 - t);
  });
  const common = { depthTest: false, depthWrite: false, transparent: true };
  const [x, y] = point || [0, 0];
  return (
    <group position={[x, y, 0.22]} visible={!!point}>
      <mesh ref={ring} renderOrder={ROUTE_ORDER + 4}><circleGeometry args={[0.7, 40]} /><meshBasicMaterial color="#2f80ff" opacity={0.4} {...common} /></mesh>
      <mesh renderOrder={ROUTE_ORDER + 5}><circleGeometry args={[0.3, 32]} /><meshBasicMaterial color="#ffffff" {...common} /></mesh>
      <mesh renderOrder={ROUTE_ORDER + 6}><circleGeometry args={[0.22, 32]} /><meshBasicMaterial color="#2f80ff" {...common} /></mesh>
      <Html center position={[0, 0, 1.1]} zIndexRange={[4, 2]} style={{ ...chip('#2f80ff'), display: point && label ? 'block' : 'none' }}>{label}</Html>
    </group>
  );
}


// --------------------------------------------------------------------------
// The panda guide, the lift cabin and the lift doorway. Everything is built
// from primitives (no model files), so it stays light on phones.
// --------------------------------------------------------------------------
const PANDA_WHITE = new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.85 });
const PANDA_BLACK = new THREE.MeshStandardMaterial({ color: '#18181c', roughness: 0.65 });
const PANDA_CHEEK = new THREE.MeshBasicMaterial({ color: '#ffb3b8', transparent: true, opacity: 0.55 });
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => { const k = clamp01(t); return k * k * (3 - 2 * k); };

function usePandaRig() {
  return { body: useRef(), head: useRef(), armL: useRef(), armR: useRef(), legL: useRef(), legR: useRef() };
}
// Walk cycle (moving) or a calm idle with a slow look-around (standing).
function animatePanda(r, t, moving, gait = 1) {
  const w = 11.5 * gait;
  const s = moving ? Math.sin(t * w) : 0;
  if (r.legL.current) r.legL.current.rotation.x = s * 0.75;
  if (r.legR.current) r.legR.current.rotation.x = -s * 0.75;
  if (r.armL.current) r.armL.current.rotation.x = -s * 0.65;
  if (r.armR.current) r.armR.current.rotation.x = s * 0.65;
  if (r.body.current) {
    r.body.current.position.y = moving ? Math.abs(Math.cos(t * w)) * 0.04 : Math.sin(t * 2.1) * 0.008;
    r.body.current.rotation.y = moving ? s * 0.08 : 0;
  }
  if (r.head.current) {
    r.head.current.rotation.y = moving ? 0 : Math.sin(t * 0.7) * 0.4;
    r.head.current.rotation.x = moving ? 0 : Math.sin(t * 0.9 + 1) * 0.06;
  }
}

// Y-up model (face = +Z) wrapped so it stands in the Z-up world, face along +Y.
function PandaModel({ rig }) {
  return (
    <group rotation={[Math.PI / 2, 0, 0]}>
      <group ref={rig.body}>
        <mesh castShadow material={PANDA_WHITE} position={[0, 0.56, 0]} scale={[1, 1.08, 0.9]}><sphereGeometry args={[0.27, 24, 18]} /></mesh>
        <mesh material={PANDA_BLACK} position={[0, 0.72, 0]} scale={[1.03, 0.26, 0.93]}><sphereGeometry args={[0.27, 24, 12]} /></mesh>
        <mesh material={PANDA_WHITE} position={[0, 0.42, -0.25]}><sphereGeometry args={[0.06, 12, 10]} /></mesh>
        <group ref={rig.head} position={[0, 0.98, 0]}>
          <mesh castShadow material={PANDA_WHITE} scale={[1.15, 0.95, 1]}><sphereGeometry args={[0.24, 24, 18]} /></mesh>
          <mesh material={PANDA_BLACK} position={[-0.19, 0.2, -0.02]}><sphereGeometry args={[0.078, 14, 12]} /></mesh>
          <mesh material={PANDA_BLACK} position={[0.19, 0.2, -0.02]}><sphereGeometry args={[0.078, 14, 12]} /></mesh>
          <mesh material={PANDA_BLACK} position={[-0.1, 0.03, 0.19]} rotation={[0, 0, 0.55]} scale={[0.8, 1.25, 0.45]}><sphereGeometry args={[0.07, 14, 12]} /></mesh>
          <mesh material={PANDA_BLACK} position={[0.1, 0.03, 0.19]} rotation={[0, 0, -0.55]} scale={[0.8, 1.25, 0.45]}><sphereGeometry args={[0.07, 14, 12]} /></mesh>
          <mesh material={PANDA_WHITE} position={[-0.098, 0.045, 0.232]}><sphereGeometry args={[0.02, 10, 8]} /></mesh>
          <mesh material={PANDA_WHITE} position={[0.098, 0.045, 0.232]}><sphereGeometry args={[0.02, 10, 8]} /></mesh>
          <mesh material={PANDA_BLACK} position={[-0.098, 0.045, 0.246]}><sphereGeometry args={[0.011, 8, 6]} /></mesh>
          <mesh material={PANDA_BLACK} position={[0.098, 0.045, 0.246]}><sphereGeometry args={[0.011, 8, 6]} /></mesh>
          <mesh material={PANDA_BLACK} position={[0, -0.03, 0.243]} scale={[1.4, 0.9, 1]}><sphereGeometry args={[0.032, 12, 10]} /></mesh>
          <mesh material={PANDA_CHEEK} position={[-0.16, -0.05, 0.17]} scale={[1, 0.7, 0.3]}><sphereGeometry args={[0.04, 10, 8]} /></mesh>
          <mesh material={PANDA_CHEEK} position={[0.16, -0.05, 0.17]} scale={[1, 0.7, 0.3]}><sphereGeometry args={[0.04, 10, 8]} /></mesh>
        </group>
        <group ref={rig.armL} position={[-0.3, 0.74, 0]}>
          <mesh castShadow material={PANDA_BLACK} position={[0, -0.14, 0.02]} rotation={[0, 0, 0.12]}><capsuleGeometry args={[0.07, 0.2, 6, 10]} /></mesh>
        </group>
        <group ref={rig.armR} position={[0.3, 0.74, 0]}>
          <mesh castShadow material={PANDA_BLACK} position={[0, -0.14, 0.02]} rotation={[0, 0, -0.12]}><capsuleGeometry args={[0.07, 0.2, 6, 10]} /></mesh>
        </group>
        <group ref={rig.legL} position={[-0.12, 0.34, 0]}>
          <mesh castShadow material={PANDA_BLACK} position={[0, -0.14, 0.02]}><capsuleGeometry args={[0.088, 0.14, 6, 10]} /></mesh>
        </group>
        <group ref={rig.legR} position={[0.12, 0.34, 0]}>
          <mesh castShadow material={PANDA_BLACK} position={[0, -0.14, 0.02]}><capsuleGeometry args={[0.088, 0.14, 6, 10]} /></mesh>
        </group>
      </group>
    </group>
  );
}

// The doors of the REAL lift car (no extra structure): they open on the face
// that looks at the walkway, light up inside, and the guide steps out of them.
const LIFT_HALF = 0.46;                  // half-size of the lift box drawn by <Lift>
const DOOR_H = 1.3;
const liftFrame = new THREE.MeshStandardMaterial({ color: '#262b33', metalness: 0.2, roughness: 0.5 });
const liftDoorMat = new THREE.MeshStandardMaterial({ color: '#8b95a1', metalness: 0.25, roughness: 0.45 });
const liftGlow = new THREE.MeshBasicMaterial({ color: '#ffe7ae' });
const lampOn = new THREE.MeshBasicMaterial({ color: '#27c46b' });
export function liftFaceAngle(core, point) {
  const dx = point[0] - core[0], dy = point[1] - core[1];
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : Math.PI) : (dy >= 0 ? Math.PI / 2 : -Math.PI / 2);
}
function LiftExitDoors({ exit, phase }) {
  const left = useRef(), right = useRef(), glow = useRef();
  const phaseStart = useRef(performance.now());
  useEffect(() => { phaseStart.current = performance.now(); }, [phase]);
  useFrame(() => {
    const el = performance.now() - phaseStart.current;
    const open = phase === 'exit' ? smooth((el - 350) / 800)
      : phase === 'ready' ? 1
      : 1 - smooth((el - 1500) / 900);          // walking away: the doors close behind you
    const sc = Math.max(0.04, 1 - open * 0.96);   // each leaf retracts into its pocket
    if (left.current) left.current.scale.y = sc;
    if (right.current) right.current.scale.y = sc;
    if (glow.current) glow.current.visible = open > 0.03;
  });
  if (!exit?.point || !exit.core) return null;
  const [cx, cy] = exit.core;
  const x = LIFT_HALF + 0.004;
  return (
    <group position={[cx, cy, 0]} rotation={[0, 0, liftFaceAngle(exit.core, exit.point)]}>
      <mesh ref={glow} material={liftGlow} position={[x + 0.004, 0, 0.05 + DOOR_H / 2]}><boxGeometry args={[0.01, 0.74, DOOR_H]} /></mesh>
      <group ref={left} position={[x + 0.018, -0.37, 0.05]}><mesh material={liftDoorMat} position={[0, 0.185, DOOR_H / 2]}><boxGeometry args={[0.03, 0.37, DOOR_H]} /></mesh></group>
      <group ref={right} position={[x + 0.018, 0.37, 0.05]}><mesh material={liftDoorMat} position={[0, -0.185, DOOR_H / 2]}><boxGeometry args={[0.03, 0.37, DOOR_H]} /></mesh></group>
      <mesh material={liftFrame} position={[x + 0.02, -0.395, 0.05 + DOOR_H / 2]}><boxGeometry args={[0.045, 0.05, DOOR_H + 0.06]} /></mesh>
      <mesh material={liftFrame} position={[x + 0.02, 0.395, 0.05 + DOOR_H / 2]}><boxGeometry args={[0.045, 0.05, DOOR_H + 0.06]} /></mesh>
      <mesh material={liftFrame} position={[x + 0.02, 0, 0.05 + DOOR_H + 0.04]}><boxGeometry args={[0.045, 0.84, 0.07]} /></mesh>
      <mesh material={lampOn} position={[x + 0.046, 0, 0.05 + DOOR_H + 0.04]}><boxGeometry args={[0.01, 0.14, 0.03]} /></mesh>
    </group>
  );
}

// The guide in the mall. `moving` = walking animation, otherwise standing.
// While `phase === 'exit'` it walks out of the lift car `exitFrom` onto the path.
function GuideCharacter({ pose, phase = 'walk', visible = true, moving = true, exitFrom = null, speed = 1, big = false, quiet = false }) {
  const group = useRef();
  const rig = usePandaRig();
  const [stepping, setStepping] = useState(false);     // cinematic: drives the human's Walk / Idle blend
  const steppingRef = useRef(false);
  const phaseStart = useRef(performance.now());
  const [labelOn, setLabelOn] = useState(true);
  const labelRef = useRef(true);
  useEffect(() => { phaseStart.current = performance.now(); }, [phase]);
  const [x, y] = pose?.point || [0, 0];
  useFrame(({ clock }) => {
    if (!group.current) return;
    const t = clock.elapsedTime;
    let heading = pose?.heading || 0;
    let px = x, py = y, walking = phase === 'walk' && moving;
    let hidden = false;
    if (phase === 'exit' && exitFrom) {
      // Doors open first; then the guide walks from inside the car to the first path point.
      const k = clamp01((performance.now() - phaseStart.current - 1100) / 1500), e = smooth(k);
      px = exitFrom[0] + (x - exitFrom[0]) * e; py = exitFrom[1] + (y - exitFrom[1]) * e;
      const move = Math.atan2(y - exitFrom[1], x - exitFrom[0]);
      heading = move + angleDiff(heading, move) * smooth((k - 0.65) / 0.35);
      walking = k > 0 && k < 1;
      hidden = k <= 0;                                   // still inside the closed car
    }
    group.current.rotation.z = heading + Math.PI / 2;
    if (CINEMATIC) {
      // A life-size person standing on the floor (feet at the model's origin); from the top view, 4x.
      group.current.position.set(px, py, 0.014 + (phase === 'walk' ? pose?.z || 0 : 0));
      group.current.scale.setScalar(big ? 4 : 1);
      if (steppingRef.current !== walking) { steppingRef.current = walking; setStepping(walking); }
    } else {
      group.current.position.set(px, py, 0.12 + (phase === 'walk' ? pose?.z || 0 : 0));   // up a ramp / a flight of stairs
      group.current.scale.setScalar(big ? 2.4 : 0.6);   // seen from above the guide has to be easy to spot; inside, life-size-ish
      animatePanda(rig, t, walking, 1 + (speed - 1) * 0.28);
    }
    if (labelRef.current === hidden) { labelRef.current = !hidden; setLabelOn(!hidden); }
  });
  return (
    <group ref={group} visible={visible} renderOrder={ROUTE_ORDER + 20}>
      {CINEMATIC
        ? <HumanModel moving={stepping} pace={Math.min(2, (WALK_SPEED_MPS * speed) / WALK_CLIP_MPS)} />
        : <PandaModel rig={rig} />}
      <Html center position={[0, 0, CINEMATIC ? 0.78 : 1.5]} zIndexRange={[9, 7]} style={{ pointerEvents: 'none', whiteSpace: 'nowrap', display: visible && labelOn && !quiet ? 'block' : 'none' }}>
        {phase === 'walk' && moving
          ? <div className="followMe" role="status"><span>Follow me</span><i aria-hidden="true">›››</i></div>
          : <div className="guideTag">Navi</div>}
      </Html>
    </group>
  );
}

// --------------------------------------------------------------------------
// Inside the lift. The cabin is built far from the mall (CABIN_ORIGIN); the
// camera teleports in while the guide stands, the doors close and the floor
// counter runs from `from` to `to`.
// --------------------------------------------------------------------------
const CAB = { W: 3.6, D: 3.6, H: 2.8, doorW: 1.6, doorH: 2.2 };
const cabWall = new THREE.MeshStandardMaterial({ color: '#c9ced6', metalness: 0.15, roughness: 0.45 });
const cabWallLow = new THREE.MeshStandardMaterial({ color: '#8d949e', metalness: 0.2, roughness: 0.45 });
const cabCeil = new THREE.MeshStandardMaterial({ color: '#eceef1', roughness: 0.8 });
const cabFloor = new THREE.MeshStandardMaterial({ color: '#34373e', roughness: 0.35, metalness: 0.1 });
const cabinGlow = new THREE.MeshBasicMaterial({ color: '#fff6dc' });
const cabDoor = new THREE.MeshStandardMaterial({ color: '#9ea6b1', metalness: 0.1, roughness: 0.7 });
const cabRail = new THREE.MeshStandardMaterial({ color: '#e7ebf0', metalness: 0.5, roughness: 0.25 });
const lobbyWall = new THREE.MeshStandardMaterial({ color: '#efe9dc', roughness: 0.9 });

function displayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 96;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (label, dir) => {
    const c = canvas.getContext('2d');
    c.fillStyle = '#0a0d12'; c.fillRect(0, 0, 256, 96);
    c.fillStyle = '#ff8a1f'; c.font = '800 62px ui-monospace, Menlo, Consolas, monospace';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, 148, 52);
    c.font = '800 40px sans-serif';
    c.fillText(dir > 0 ? '▲' : dir < 0 ? '▼' : '', 40, 52);
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

function LiftCabin({ from, to, phase, floors = null }) {
  const [ox, oy] = CABIN_ORIGIN;
  const rig = usePandaRig();
  const panda = useRef(), dl = useRef(), dr = useRef(), shake = useRef();
  const phaseStart = useRef(performance.now());
  useEffect(() => { phaseStart.current = performance.now(); }, [phase]);
  const disp = useMemo(displayTexture, []);
  const shown = useRef(null);
  // The floors this lift serves (other blocks' floors are not on its way), lowest first.
  const stops = floors?.length ? floors : FLOORS.map((f) => f[0]);
  const fromI = stops.indexOf(from), toI = stops.indexOf(to);
  const { W, D, H, doorW, doorH } = CAB;
  const pocket = (W - doorW) / 2, half = doorW / 4;
  useFrame(({ clock }) => {
    const el = performance.now() - phaseStart.current;
    let open, idx = fromI, dir = 0;
    if (phase === 'ride') {
      open = 0;
      const k = clamp01(el / RIDE_MS);
      idx = Math.round(fromI + (toI - fromI) * k); dir = Math.sign(toI - fromI);
      if (shake.current) { shake.current.position.z = Math.sin(el * 0.05) * 0.004 * (k < 0.15 || k > 0.85 ? 0.4 : 1); }
    } else {
      open = 1 - smooth((el - 300) / 850);        // you step in, the doors slide shut
    }
    const label = stops[Math.max(0, Math.min(stops.length - 1, idx))];
    const sig = `${label}|${dir}`;
    if (shown.current !== sig) { shown.current = sig; disp.draw(label, dir); }
    if (dl.current) dl.current.position.x = -half - open * doorW / 2;
    if (dr.current) dr.current.position.x = half + open * doorW / 2;
    animatePanda(rig, clock.elapsedTime, false);
  });
  useEffect(() => () => disp.tex.dispose(), [disp]);
  const btns = stops.map((code, i) => ({ code, x: i % 2 ? 0.1 : -0.1, z: 1.5 - Math.floor(i / 2) * 0.17 }));
  return (
    <group position={[ox, oy, 0]}>
      <pointLight position={[0, 0, H - 0.35]} intensity={3.2} distance={8} decay={1.6} color="#fff3d6" />
      <group ref={shake}>
        {/* floor, ceiling and a lit ceiling panel */}
        <mesh material={cabFloor} position={[0, 0, -0.025]}><boxGeometry args={[W, D, 0.05]} /></mesh>
        <mesh material={cabCeil} position={[0, 0, H + 0.025]}><boxGeometry args={[W, D, 0.05]} /></mesh>
        <mesh material={cabinGlow} position={[0, 0, H - 0.01]}><boxGeometry args={[1.5, 1.5, 0.02]} /></mesh>
        {/* back and side walls, two-tone with a handrail */}
        {[[0, -D / 2, 0], [-W / 2, 0, -Math.PI / 2], [W / 2, 0, Math.PI / 2]].map(([x, y, r], i) => (
          <group key={i} position={[x, y, 0]} rotation={[0, 0, r]}>
            <mesh material={cabWallLow} position={[0, 0, 0.5]}><boxGeometry args={[W, 0.05, 1.0]} /></mesh>
            <mesh material={cabWall} position={[0, 0.003, 1.8]}><boxGeometry args={[W, 0.05, 1.6]} /></mesh>
            <mesh material={cabRail} position={[0, 0.09, 1.0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.025, 0.025, W - 0.4, 10]} /></mesh>
          </group>
        ))}
        {/* front wall: pockets, header with the floor display, two sliding doors */}
        <mesh material={cabWall} position={[-(W / 2 - pocket / 2), D / 2, doorH / 2]}><boxGeometry args={[pocket, 0.12, doorH]} /></mesh>
        <mesh material={cabWall} position={[(W / 2 - pocket / 2), D / 2, doorH / 2]}><boxGeometry args={[pocket, 0.12, doorH]} /></mesh>
        <mesh material={cabWall} position={[0, D / 2, doorH + (H - doorH) / 2]}><boxGeometry args={[W, 0.12, H - doorH]} /></mesh>
        <mesh position={[0, D / 2 - 0.07, doorH + 0.3]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[1.1, 0.4]} /><meshBasicMaterial map={disp.tex} toneMapped={false} /></mesh>
        <mesh ref={dl} material={cabDoor} position={[-half, D / 2 - 0.02, doorH / 2]}><boxGeometry args={[doorW / 2, 0.05, doorH]} /></mesh>
        <mesh ref={dr} material={cabDoor} position={[half, D / 2 - 0.02, doorH / 2]}><boxGeometry args={[doorW / 2, 0.05, doorH]} /></mesh>
        {/* a bright lobby behind the doors, visible while they are open */}
        <mesh material={lobbyWall} position={[0, D / 2 + 1.6, 1.3]}><boxGeometry args={[W + 2, 0.1, 2.6]} /></mesh>
        <mesh material={cabFloor} position={[0, D / 2 + 0.8, -0.025]}><boxGeometry args={[W, 1.6, 0.05]} /></mesh>
        {/* button panel on the right wall: the chosen floor lights up */}
        <group position={[W / 2 - 0.06, 0.95, 0]}>
          <mesh material={cabRail} position={[0, 0, 1.25]}><boxGeometry args={[0.03, 0.42, 0.95]} /></mesh>
          {btns.map((b) => (
            <mesh key={b.code} position={[-0.03, b.x, b.z]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.04, 0.04, 0.02, 14]} />
              <meshStandardMaterial color={b.code === to && phase === 'ride' ? '#ffb02e' : '#2a2d33'} emissive={b.code === to && phase === 'ride' ? '#ff8a00' : '#000000'} emissiveIntensity={1.2} />
            </mesh>
          ))}
        </group>
        {/* the guide, facing the doors (+Y): the panda in the middle; the person to one side, so the doors
            stay in view over his shoulder */}
        {CINEMATIC ? (
          <group position={[0.78, 0.55, 0]} rotation={[0, 0, Math.PI]}>
            <HumanModel scale={CAB.H / 2.4} blob={false} />
          </group>
        ) : (
          <group ref={panda} position={[0, 0.15, 0.05]} rotation={[0, 0, Math.PI]}>
            <PandaModel rig={rig} />
          </group>
        )}
      </group>
    </group>
  );
}

// --------------------------------------------------------------------------
// Drag the panda along its route while walking: press on (or near) the panda and drag forward or
// back; it follows the route under the pointer. The map does not pan while dragging the panda.
// Double-click on the map zooms in on that spot (several wheel notches at the cursor, so it uses
// the same zoom-to-cursor as the mouse wheel).
function DoubleClickZoom({ enabled }) {
  const { gl } = useThree();
  const on = useRef(enabled); on.current = enabled;
  useEffect(() => {
    const el = gl.domElement;
    const dbl = (e) => {
      if (!on.current) return;
      e.preventDefault();
      let n = 0;
      const tick = () => { el.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true })); if (++n < 4) requestAnimationFrame(tick); };
      tick();
    };
    el.addEventListener('dblclick', dbl);
    return () => el.removeEventListener('dblclick', dbl);
  }, [gl]);
  return null;
}

function PandaScrub({ pose, path, onScrub }) {
  const { camera, gl, controls } = useThree();
  const live = useRef({ pose, path, onScrub }); live.current = { pose, path, onScrub };
  useEffect(() => {
    const el = gl.domElement;
    let id = null, total = 0, cum = [], f0 = 0, sx0 = 0, sy0 = 0, ux = 0, uy = 0, ppu = 1;
    const onPath = (pt) => {        // fraction of the path nearest to pt
      const P = live.current.path; let best = Infinity, f = 0;
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, ((pt.x - a[0]) * dx + (pt.y - a[1]) * dy) / L2));
        const d = Math.hypot(a[0] + dx * t - pt.x, a[1] + dy * t - pt.y);
        if (d < best) { best = d; f = (cum[i - 1] + t * (cum[i] - cum[i - 1])) / total; }
      }
      return f;
    };
    const down = (e) => {
      const { pose: ps, path: P } = live.current;
      if (!ps?.point || !P || P.length < 2 || (e.pointerType !== 'mouse' && e.isPrimary === false)) return;
      const v = new THREE.Vector3(ps.point[0], ps.point[1], 0.4).project(camera), r = el.getBoundingClientRect();
      const sx = r.left + ((v.x + 1) / 2) * r.width, sy = r.top + ((1 - v.y) / 2) * r.height;
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > (e.pointerType === 'mouse' ? 34 : 44)) return;
      cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); total = cum[cum.length - 1] || 1;
      // Screen-space drag: the camera follows the guide, so map the pointer's movement along the
      // walking direction on screen to distance along the route (no feedback with the moving camera).
      f0 = onPath({ x: ps.point[0], y: ps.point[1] });
      const h = ps.heading || 0, w = new THREE.Vector3(ps.point[0] + Math.cos(h), ps.point[1] + Math.sin(h), 0.4).project(camera);
      const wx = r.left + ((w.x + 1) / 2) * r.width, wy = r.top + ((1 - w.y) / 2) * r.height;
      ppu = Math.max(8, Math.hypot(wx - sx, wy - sy)); ux = (wx - sx) / (Math.hypot(wx - sx, wy - sy) || 1); uy = (wy - sy) / (Math.hypot(wx - sx, wy - sy) || 1);
      if (Math.hypot(wx - sx, wy - sy) < 1) { ux = 0; uy = -1; }
      sx0 = e.clientX; sy0 = e.clientY;
      id = e.pointerId; e.stopImmediatePropagation(); e.preventDefault();
      if (controls) controls.enabled = false;
      try { el.setPointerCapture(id); } catch { /* ignore */ }
      live.current.onScrub(null, 'start');
    };
    const move = (e) => {
      if (e.pointerId !== id) return;
      e.stopImmediatePropagation();
      const along = ((e.clientX - sx0) * ux + (e.clientY - sy0) * uy) / ppu;      // world units along the route
      live.current.onScrub(Math.max(0, Math.min(1, f0 + along / total)), 'move');
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      e.stopImmediatePropagation(); id = null;
      if (controls) controls.enabled = true;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      live.current.onScrub(null, 'end');
    };
    el.addEventListener('pointerdown', down, true); el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true); el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true); el.removeEventListener('pointercancel', up, true);
    };
  }, [gl, camera, controls]);
  return null;
}

const Scene = forwardRef(function Scene({
  floor, storesList, parking, route, destId, onPick, onPickSlot, onLift, onCore, activeCore,
  highlightType, viewMode, cam, destLabel, destAt, startLabel,
  isMobile = false, offerIds, selectedId, youAreHere, youLabel, pin, events, selectedSlotId, savedSlotId, walkPose, guidePhase = 'walk', stepGuidePose = null, navigating = false, arrived = false,
  liftTrip = null, liftExit = null, guideMoving = false, guideSpeed = 1, hunt = null, outdoor = false, hospitalName = '',
  scrubPath = null, onScrub = null, onZoomIndoor = null,
}, ref) {
  const escHere = escalatorFloors.includes(floor);
  const parkingFloor = isParking(floor);
  const streetClear = !!cam?.roam;
  // Street / front view: an escalator beside the eye or in the line of sight is hidden, so the
  // shopfront and the walkway stay clear (the map still shows it from every other view).
  const escInTheWay = (e) => {
    if (!streetClear || !cam?.point) return false;
    const r = { x: e.x, y: e.y, hx: 0.62, hy: e.d / 2 + 0.55 };
    const [px, py] = cam.point;
    const nx = Math.max(r.x - r.hx, Math.min(px, r.x + r.hx)), ny = Math.max(r.y - r.hy, Math.min(py, r.y + r.hy));
    if (Math.hypot(px - nx, py - ny) < 5) return true;
    const h = cam.heading ?? 0;
    return segHitsRect([px, py], [px + Math.cos(h) * 18, py + Math.sin(h) * 18], r, 0.6);
  };                       // street / front view: no props between the eye and the shopfronts
  const pal = PALETTE.dark;
  // Entrances that are a glass door in the outer wall: their gate is only the tap target (the door, its
  // name and EXIT sign are the glass entrance's).
  const doorEntrances = useMemo(() => (CINEMATIC ? new Set([...namedDoors(perimeter(floor, route), floor).values()].map((p) => p.id)) : null), [floor, route]);
  // Everything the game camera must stay clear of on this floor (cinematic/followCam.js). The same set whichever
  // side of an entrance the camera is on, so nothing switches as it passes through.
  const camWalls = useMemo(() => (CINEMATIC ? [...cameraWalls(storesList, floor, route), ...entrances.filter((e) => e.floor === floor && !doorEntrances.has(e.id) && !onIndoorRamp(floor, e.x, e.y)).flatMap(gateWalls)] : null), [storesList, floor, route, doorEntrances]);
  const tier = useTier();
  const hi = REALISTIC && tier === 'high';
  const [late, setLate] = useState(false);
  const grounds = entrances.some((e) => e.floor === floor);
  useEffect(() => () => { document.body.style.cursor = 'auto'; }, [floor]);
  // 1.5x to 2x: sharper edges and text on 1x screens; less only on a device that can't keep up (SharpnessGovernor,
  // realistic look only: the game look always draws at full sharpness)
  const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2) * useSharpness();
  const top = viewMode === '2d';
  const planTop = CINEMATIC && top && !outdoor;   // indoor top view: medium 3D (simple furniture, no trees or cars); the campus top view stays full 3D
  const inCabin = cam?.mode === 'lift' && !top;
  const atExit = cam?.mode === 'exit' && !top;
  const fp = cam?.mode === 'walk' && cam.pov === 'first' && !top;
  const free = (cam?.mode === 'walk' || inCabin || atExit) && !top;
  const walking = cam?.mode === 'walk' && !top && !fp;      // third-person follow camera: zoom about the guide, not the finger
  const eyeLevel = CINEMATIC && !top && (cam?.mode === 'walk' || cam?.mode === 'exit');   // follow view, first person, street view
  const groundFloor = floor === (FLOORS[0]?.[0] || floor);
  // Drag = rotate, right-drag / two fingers = pan, wheel / pinch = zoom (like a game camera).
  // Mouse: left-drag = turn + tilt, right-drag = pan, wheel = zoom (the top plan swaps left/right so a plain drag slides the plan).
  // Touch: one finger turns (walking / street view) or pans (map); two fingers pinch to zoom and slide to turn / tilt.
  const orbit = top
    ? { mouseButtons: { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }, touches: { ONE: THREE.TOUCH.PAN, TWO: -1 } }
    // map views: drag = move the map (like any map), right-drag = turn / tilt; following the guide: drag = look around
    : { mouseButtons: free ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } : { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE },
      touches: { ONE: free ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: -1 } };
  const inOverview = cam?.mode === 'overview' && !top;
  // Restrooms carry no floating icon (it cluttered the top / standard views); search still highlights them.
  const guidePose = cam?.mode === 'walk' || cam?.mode === 'exit' ? walkPose : cam?.mode === 'transit' ? stepGuidePose : (stepGuidePose || walkPose);
  const guideShown = !!((navigating || cam?.idle) && (CINEMATIC || !arrived) && !fp && !inCabin && (!top || cam?.mode === 'exit')
    && (((cam?.mode === 'walk' || cam?.mode === 'exit' || inOverview) && guidePose?.point) || (cam?.mode === 'transit' && stepGuidePose)));
  return (
    <Canvas flat={!REALISTIC} shadows={CINEMATIC && hi ? 'percentage' : false} dpr={dpr} camera={{ position: [0, -30, 24], fov: FOV_Y_DEG, up: UP, near: 0.3, far: 450 }} gl={{ antialias: true }}>
      <color attach="background" args={[CINEMATIC ? CINE_SKY.horizon : outdoor ? '#a9c4dc' : pal.bg]} />
      {CINEMATIC ? <CineEnvironment outdoor={outdoor} low={tier !== 'high'} mobile={isMobile} eye={eyeLevel} floor={floor} plan={planTop} />
        : REALISTIC ? <RealisticEnvironment outdoor={outdoor} low={tier !== 'high'} /> : (<>
        <hemisphereLight args={['#ffffff', '#c3ccd8', pal.hemi]} />
        {/* No shadow maps: over a campus this size they showed as jagged dark wedges and flicker. */}
        <directionalLight position={[-12, -16, 40]} intensity={pal.sun} />
      </>)}
      <CameraRig route={route} cam={cam} viewMode={viewMode} isMobile={isMobile} apiRef={ref} walls={camWalls} floor={CINEMATIC ? floor : null} />
      {PERF && <PerfProbe tier={REALISTIC ? tier : 'standard'} />}
      <ReadySignal />
      {REALISTIC && !CINEMATIC && <SharpnessGovernor />}{/* the game look always draws at full sharpness */}
      {onScrub && scrubPath && <PandaScrub pose={walkPose} path={scrubPath} onScrub={onScrub} />}
      <DoubleClickZoom enabled={!fp && !walking && !inCabin} />
      <PanLimit disabled={inCabin} />
      {onZoomIndoor && <ZoomIndoor onZoomIndoor={onZoomIndoor} />}
      {!late && <AfterFirstFrames onReady={() => setLate(true)} />}
      <MergeStatic enabled={REALISTIC}>
      {late && grounds && <Outdoor floor={floor} plain={planTop} />}
      {late && grounds && <Fixtures floor={floor} kinds={['arch']} />}
      {!CINEMATIC && outdoor && late && <Exterior floor={FLOORS[0]?.[0] || floor} hospitalName={hospitalName} route={null} />}
      </MergeStatic>
      {/* Cinematic look: the buildings seen from outside stay mounted on the ground floor and are only shown
          or hidden, never rebuilt: in the campus view, and at eye level whenever the camera is at walking
          height or outside the buildings (from inside, the shell's walls face away and are not drawn). */}
      {CINEMATIC && late && groundFloor && (
        <ShellGate outdoor={outdoor} eye={eyeLevel} floor={floor}>
          <MergeStatic enabled={REALISTIC}><Exterior floor={floor} hospitalName={hospitalName} route={route} tags={!eyeLevel} /></MergeStatic>
        </ShellGate>
      )}
      {CINEMATIC && <GlassEntrances floor={floor} route={route} guide={guideShown ? guidePose?.point : null} />}
      {/* Indoor model: hidden (not unmounted) in the campus view. At eye level it always stays: walking out
          through an entrance and back in never makes the rooms vanish. */}
      <group name="indoor" visible={!outdoor || eyeLevel}>
      <MergeStatic enabled={REALISTIC}>
      {plates.some((p) => p.floor === floor) ? <Plates floor={floor} pal={pal} /> : <Slab floor={floor} pal={pal} />}
      {!outdoor && !walking && <PorticoGlass floor={floor} />}
      <Walkways floor={floor} stores={storesList} pal={pal} />
      <Atrium floor={floor} pal={pal} clear={streetClear} />
      {!streetClear && <Decor floor={floor} route={route} />}
      <Props floor={floor} clear={streetClear} />
      <Gardens floor={floor} />
      </MergeStatic>
      {hi && !CINEMATIC && late && !parkingFloor && !inCabin && <Walkers floor={floor} count={isMobile ? 10 : 16} avoid={guidePose?.point || null} />}
      {parkingFloor && <LiftLobby />}
      {parkingFloor && parking && <ParkingLayer floor={floor} parking={parking} selectedSlotId={selectedSlotId} savedSlotId={savedSlotId} onPickSlot={onPickSlot} />}

      <MergeStatic enabled={REALISTIC}><Fixtures floor={floor} kinds={walking && !CINEMATIC ? ['wall'] : ['wall', 'balcony']} /></MergeStatic>{/* the gallery overhead would block the old high follow view; the cinematic camera walks under it */}
      {CINEMATIC && <Interior floor={floor} stores={storesList} />}
      {CINEMATIC && <PerimeterWalls floor={floor} route={route} />}
      <HospitalRooms stores={storesList} destId={destId} selectedId={selectedId} onPick={onPick} late={late} noPick={outdoor} plan={planTop} />
      <MergeStatic enabled={REALISTIC}><LiftBanks floor={floor} activeCore={activeCore} highlight={highlightType === 'lift'} onClick={onLift} /></MergeStatic>
      {escHere && escalators.map((e) => (
        <group key={e.id} visible={!escInTheWay(e)}><Escalator e={e} highlight={highlightType === 'escalator'} active={activeCore === e.id} onClick={(id) => onCore?.('escalator', id)} /></group>
      ))}
      <MergeStatic enabled={REALISTIC}>
      {late && !CINEMATIC && photoPoints.filter((p) => p.floor === floor).map((p) => <PhotoPoint key={p.id} p={p} fp={fp || outdoor} />)}
      {stairs.filter((st) => st.floor === floor).map((st) => (
        <Stairs key={st.id} s={st} highlight={highlightType === 'stairs'} active={activeCore === st.id} onClick={(id) => onCore?.('stairs', id)} />
      ))}
      </MergeStatic>
      {/* restrooms are drawn as rooms (walls, door, Male / Female name on top) by HospitalRooms */}
      {late && CINEMATIC && photoPoints.filter((p) => p.floor === floor).map((p, i) => <PhotoPoint key={p.id ?? 'ph' + i} p={p} fp={fp || outdoor} />)}
      </group>

      {/* Kept mounted on every floor and only hidden: unmounting a drei <Html>
          on a floor switch throws a React 19 removeChild error. */}
      {/* Entrances are shown by their gate and its sign only — no floating name chips. */}
      <MergeStatic enabled={REALISTIC}>{entrances.filter((e) => e.floor === floor && !(CINEMATIC && onIndoorRamp(floor, e.x, e.y))).map((e, i) => <EntranceGate key={'gate' + i} e={e} onPick={onPick} eye={walking && !CINEMATIC} bare={!!doorEntrances?.has(e.id)} />)}</MergeStatic>

      {events?.length > 0 && <EventPins floor={floor} events={events} kinds={kindOf} onPick={onPick} hidden={navigating || outdoor} />}
      <YouAreHere point={fp || outdoor ? null : youAreHere} label={youLabel} />
      {/* Keep the mascot mounted across walk/transit transitions. React 19 + drei
          <Html> can throw removeChild when this subtree is conditionally mounted
          while the Canvas scene is reconciling. Visibility is safer than unmounting. */}
      <GuideCharacter
        pose={guidePose}
        phase={guidePhase}
        moving={guideMoving}
        speed={guideSpeed}
        exitFrom={liftExit?.core || null}
        big={top}
        visible={guideShown}
        quiet={CINEMATIC ? cam?.mode === 'walk' && !(guidePhase === 'walk' && guideMoving) : cam?.mode === 'walk' && cam.remaining != null && cam.remaining < 2.2}   // game look: only "Follow me" while he walks
      />
      {navigating && !arrived && liftExit?.point && liftExit.floor === floor && !top && <LiftExitDoors exit={liftExit} phase={guidePhase} />}
      {inCabin && <LiftCabin from={liftTrip?.from} to={liftTrip?.to} floors={liftTrip?.floors} phase={guidePhase} />}
      {!route && pin && <DestPin x={pin.x} y={pin.y} label={pin.label} />}
      {route && <RouteLine route={route} />}
      {route && startLabel && !walking && <StartPin x={route[0][0]} y={route[0][1]} label={startLabel} />}
      {route && (destId
        ? <DestPin x={route.at(-1)[0]} y={route.at(-1)[1]} label={destLabel} small={walking} />
        : <TransferMarker x={route.at(-1)[0]} y={route.at(-1)[1]} label={destLabel} at={destAt} small={CINEMATIC && walking} />)}

      <MapControls makeDefault enabled={!fp} enableDamping dampingFactor={0.12} screenSpacePanning={false} {...orbit}
        enablePan={!inCabin && !(CINEMATIC && walking)} enableRotate={!(CINEMATIC && walking)} enableZoom={!(CINEMATIC && walking)}
        minAzimuthAngle={-Infinity} maxAzimuthAngle={Infinity}
        minPolarAngle={inCabin ? 1.05 : 0.02} maxPolarAngle={inCabin ? 1.75 : 1.45}
        minDistance={inCabin ? 1.0 : atExit ? 2 : walking ? WALK_MIN_DIST : 6} maxDistance={inCabin ? 1.6 : walking ? WALK_MAX_DIST : 220} zoomToCursor={!inCabin && !walking} />
    </Canvas>
  );
});

export default Scene;
