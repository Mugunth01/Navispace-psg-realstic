// Round minimap while navigating (realistic look): centred on the guide, turned so the walking direction
// is up, with the floor, rooms (in their category colours), the route and the destination. The N on the
// rim is the compass: it always points to map north. Drawn on a small 2D canvas, a few times a second.
import React, { useEffect, useRef } from 'react';
import { plates } from '../../data/floors.js';

const SIZE = 132;               // CSS px
const SCALE = 4.2;              // px per map unit (about 37 m from the centre to the rim)

export default function MiniMap({ floor, stores = [], route = null, pose = null, dest = null, small = false }) {
  const ref = useRef(null);
  const size = small ? 104 : SIZE;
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
    const T = (x, y) => { const dx = x - px, dy = y - py; return [c + (dx * cos - dy * sin) * SCALE, c - (dx * sin + dy * cos) * SCALE]; };
    const poly = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => { const [sx, sy] = T(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); }); g.closePath(); };
    g.clearRect(0, 0, size, size);
    g.save(); g.beginPath(); g.arc(c, c, c - 1, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#5f7f4a'; g.fillRect(0, 0, size, size);                      // grounds
    g.fillStyle = '#eeebe4';
    for (const p of plates.filter((q) => q.floor === floor)) { poly([[p.x0, p.y0], [p.x1, p.y0], [p.x1, p.y1], [p.x0, p.y1]]); g.fill(); }
    for (const s of stores) {
      if (!s.w || !s.d) continue;
      const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, y0 = s.y - s.d / 2, y1 = s.y + s.d / 2;
      if (Math.abs(s.x - px) > 40 || Math.abs(s.y - py) > 40) continue;
      g.fillStyle = s.color ? s.color + '88' : '#c9d3de'; poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); g.fill();
      g.strokeStyle = 'rgba(60,60,60,.35)'; g.lineWidth = 0.6; g.stroke();
    }
    if (route?.length > 1) {
      g.strokeStyle = '#1e6cff'; g.lineWidth = 3.2; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); route.forEach(([x, y], i) => { const [sx, sy] = T(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); }); g.stroke();
    }
    if (dest) { const [sx, sy] = T(dest[0], dest[1]); g.fillStyle = '#e5484d'; g.beginPath(); g.arc(sx, sy, 5, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
    g.restore();
    // the guide: a white arrow pointing up (the walking direction)
    g.fillStyle = '#ffffff'; g.strokeStyle = '#1e6cff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(c, c - 9); g.lineTo(c + 6.5, c + 7); g.lineTo(c, c + 3.5); g.lineTo(c - 6.5, c + 7); g.closePath(); g.fill(); g.stroke();
    // rim and compass N
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c - 1.5, 0, Math.PI * 2); g.stroke();
    const north = [-sin, -cos];               // map north (0,1) on screen, before the y flip: (−sin θ, cos θ) -> screen (−sin θ, −cos θ)
    const rx = c + north[0] * (c - 11), ry = c + north[1] * (c - 11);
    g.fillStyle = '#e5484d'; g.beginPath(); g.arc(rx, ry, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = '800 10px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', rx, ry + 0.5);
  });
  if (!pose?.point) return null;
  return <canvas ref={ref} className={'miniMap' + (small ? ' small' : '')} style={{ width: size, height: size }} aria-label="Minimap: route ahead, north marked N" role="img" />;
}
