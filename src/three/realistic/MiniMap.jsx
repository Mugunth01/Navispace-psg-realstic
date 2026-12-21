// Round minimap while navigating (realistic look): centred on the guide, turned so the walking direction
// is up, with the floor, rooms (in their category colours), the route and the destination. The N on the
// rim is the compass: it always points to map north. Drawn on a small 2D canvas, a few times a second.
import React, { useEffect, useRef } from 'react';
import { plates, walkRects } from '../../data/floors.js';

const SIZE = 132;               // CSS px
const SCALE = 4.2;              // px per map unit (about 37 m from the centre to the rim)
const CINE_SCALE = 7.5;         // game look: closer, about 13 m from the centre to the edge

// cine: the cinematic look's small map, drawn like the top view: beige floor, white walkways, rooms in their department
// colours (lightened) with a darker outline, the magenta route, a yellow destination marker, and a journey bar under it.
const CINE_PAL = { ground: '#1b222c', plate: '#e3d8c4', walk: '#fbfaf7', roomLine: 'rgba(60,52,40,.55)', route: '#ff2d95', dest: '#ffd23f' };
const light = (hex) => { const h = (hex || '#c9d3de').replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16); const m = (v) => Math.round(v + (255 - v) * 0.4); return `rgb(${m(n >> 16)},${m((n >> 8) & 255)},${m(n & 255)})`; };
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export default function MiniMap({ floor, stores = [], route = null, pose = null, dest = null, small = false, cine = false, progress = null }) {
  const ref = useRef(null);
  const size = cine ? (small ? 112 : 156) : small ? 104 : SIZE;
  const last = useRef(0);
  useEffect(() => {
    const now = performance.now();
    if (now - last.current < 90) return;          // ~10 redraws a second is plenty
    last.current = now;
    const cv = ref.current; if (!cv || !pose?.point) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== size * dpr) { cv.width = size * dpr; cv.height = size * dpr; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = size / 2, [px, py] = pose.point, th = Math.PI / 2 - (pose.heading || 0);
    const cos = Math.cos(th), sin = Math.sin(th);
    const K = cine ? CINE_SCALE : SCALE;
    const T = (x, y) => { const dx = x - px, dy = y - py; return [c + (dx * cos - dy * sin) * K, c - (dx * sin + dy * cos) * K]; };
    const poly = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => { const [sx, sy] = T(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); }); g.closePath(); };
    g.clearRect(0, 0, size, size);
    g.save();
    if (cine) { roundRect(g, 1, 1, size - 2, size - 2, 14); g.clip(); } else { g.beginPath(); g.arc(c, c, c - 1, 0, Math.PI * 2); g.clip(); }
    g.fillStyle = cine ? CINE_PAL.ground : '#5f7f4a'; g.fillRect(0, 0, size, size);                      // grounds
    g.fillStyle = cine ? CINE_PAL.plate : '#eeebe4';
    for (const p of plates.filter((q) => q.floor === floor)) { poly([[p.x0, p.y0], [p.x1, p.y0], [p.x1, p.y1], [p.x0, p.y1]]); g.fill(); }
    if (cine) {
      g.fillStyle = CINE_PAL.walk;
      for (const w of walkRects) if (w.floor === floor && w.kind !== 'outdoor') { poly([[w.x0, w.y0], [w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1]]); g.fill(); }
    }
    for (const s of stores) {
      if (!s.w || !s.d) continue;
      const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, y0 = s.y - s.d / 2, y1 = s.y + s.d / 2;
      if (Math.abs(s.x - px) > 30 || Math.abs(s.y - py) > 30) continue;
      g.fillStyle = cine ? light(s.color) : s.color ? s.color + '88' : '#c9d3de'; poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); g.fill();
      g.strokeStyle = cine ? CINE_PAL.roomLine : 'rgba(60,60,60,.35)'; g.lineWidth = cine ? 1 : 0.6; g.stroke();
    }
    if (route?.length > 1) {
      g.strokeStyle = cine ? CINE_PAL.route : '#1e6cff'; g.lineWidth = cine ? 3.6 : 3.2; g.lineJoin = 'round'; g.lineCap = 'round';
      if (cine) { g.shadowColor = 'rgba(255,45,149,.75)'; g.shadowBlur = 6; }
      g.beginPath(); route.forEach(([x, y], i) => { const [sx, sy] = T(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); }); g.stroke();
      g.shadowBlur = 0;
    }
    if (dest) {
      const [sx, sy] = T(dest[0], dest[1]), cx = Math.max(8, Math.min(size - 8, sx)), cy = Math.max(8, Math.min(size - 8, sy));   // the radar keeps the destination on its edge when it is out of range
      g.fillStyle = cine ? CINE_PAL.dest : '#e5484d'; g.beginPath(); g.arc(cine ? cx : sx, cine ? cy : sy, cine ? 5.5 : 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = cine ? '#1b222c' : '#fff'; g.lineWidth = 1.5; g.stroke();
    }
    g.restore();
    // the guide: an arrow pointing up (the walking direction)
    g.fillStyle = cine ? '#1463ff' : '#ffffff'; g.strokeStyle = cine ? '#ffffff' : '#1e6cff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(c, c - 9); g.lineTo(c + 6.5, c + 7); g.lineTo(c, c + 3.5); g.lineTo(c - 6.5, c + 7); g.closePath(); g.fill(); g.stroke();
    // rim and compass N
    const north = [-sin, -cos];               // map north (0,1) on screen, before the y flip: (−sin θ, cos θ) -> screen (−sin θ, −cos θ)
    if (cine) {
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1.5; roundRect(g, 1, 1, size - 2, size - 2, 14); g.stroke();
      // N where north meets the square's edge
      const k = (c - 10) / Math.max(Math.abs(north[0]), Math.abs(north[1]));
      const rx = c + north[0] * k, ry = c + north[1] * k;
      g.fillStyle = 'rgba(10,12,16,.85)'; g.beginPath(); g.arc(rx, ry, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = "800 11px 'Barlow Condensed', Inter, system-ui, sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', rx, ry + 0.5);
      return;
    }
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c - 1.5, 0, Math.PI * 2); g.stroke();
    const rx = c + north[0] * (c - 11), ry = c + north[1] * (c - 11);
    g.fillStyle = '#e5484d'; g.beginPath(); g.arc(rx, ry, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = '800 10px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', rx, ry + 0.5);
  });
  if (!pose?.point) return null;
  const cv = <canvas ref={ref} className={'miniMap' + (small ? ' small' : '') + (cine ? ' radar' : '')} style={{ width: size, height: size }} aria-label="Minimap: route ahead, north marked N" role="img" />;
  if (!cine) return cv;
  // the radar and, under it, how much of this walk is done
  return (
    <div className={'radarWrap' + (small ? ' small' : '')}>
      {cv}
      {progress != null && <div className="radarBar" aria-hidden="true"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%` }} /></div>}
    </div>
  );
}
