// Watches the frame rate once the map is open and settled (loading, shader compiling and the opening camera
// sweep are not counted): over 4-second windows, two slow windows in a row (below 24 fps) draw the picture with
// a few fewer pixels. It never goes below 0.75 of full sharpness (less looked blurry), and never steps back up
// by itself (that would flicker).
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getSharpness, setSharpness } from './tier.js';

const STEPS = [1, 0.87, 0.75];
const SETTLE_MS = 5000;     // after the loading screen has gone
export default function SharpnessGovernor() {
  const s = useRef({ t0: 0, frames: 0, start: 0, slow: 0 });
  useFrame(() => {
    const now = performance.now(), st = s.current;
    if (!st.start || window.__navispaceSplashOpen) { st.start = now; st.t0 = now; st.frames = 0; return; }
    if (now - st.start < SETTLE_MS || document.hidden) { st.t0 = now; st.frames = 0; return; }
    st.frames++;
    if (now - st.t0 < 4000) return;
    const fps = (st.frames * 1000) / (now - st.t0), next = STEPS[STEPS.indexOf(getSharpness()) + 1];
    st.t0 = now; st.frames = 0;
    st.slow = fps < 24 ? st.slow + 1 : 0;
    if (st.slow >= 2 && next) { setSharpness(next); st.start = now; st.slow = 0; }
  });
  return null;
}
