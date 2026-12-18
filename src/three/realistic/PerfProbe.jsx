// ?perf: frames per second, draw calls and triangles of the last frame, written straight into a small
// DOM badge (no React state per frame). The numbers are also on window.__navispacePerf for test scripts.
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

export default function PerfProbe({ show = true, tier }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => { window.__navispaceScene = scene; }, [scene]);
  const st = useRef({ frames: 0, t0: performance.now(), fps: 0, el: null });
  useEffect(() => {
    if (!show) return undefined;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;font:600 11px/1.35 ui-monospace,Menlo,monospace;color:#d7ffe0;background:rgba(0,0,0,.72);padding:5px 7px;border-radius:6px;pointer-events:none;white-space:pre';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    st.current.el = el;
    return () => el.remove();
  }, [show]);
  useFrame(() => {
    const s = st.current, now = performance.now();
    s.frames++;
    const r = gl.info.render;
    if (now - s.t0 >= 500) {
      s.fps = (s.frames * 1000) / (now - s.t0); s.frames = 0; s.t0 = now;
      const m = gl.info.memory;
      window.__navispacePerf = { fps: +s.fps.toFixed(1), calls: r.calls, triangles: r.triangles, geometries: m.geometries, textures: m.textures, tier };
      if (s.el) s.el.textContent = `${s.fps.toFixed(0)} fps  ${r.calls} draws\n${(r.triangles / 1000).toFixed(0)}k tris  ${m.textures} tex  ${tier || ''}`;
    }
  });
  return null;
}
