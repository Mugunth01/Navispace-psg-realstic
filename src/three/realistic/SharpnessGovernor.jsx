// Watches the frame rate: over 4-second windows after a 3-second warm-up, below 24 fps the picture is drawn with
// fewer pixels, one step at a time. It never steps back up by itself (that would flicker).
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getSharpness, setSharpness } from './tier.js';

const STEPS = [1, 0.75, 0.55, 0.42];
export default function SharpnessGovernor() {
  const s = useRef({ t0: 0, frames: 0, start: 0 });
  useFrame(() => {
    const now = performance.now(), st = s.current;
    if (!st.start) { st.start = now; st.t0 = now; return; }
    if (now - st.start < 3000 || document.hidden) { st.t0 = now; st.frames = 0; return; }
    st.frames++;
    if (now - st.t0 < 4000) return;
    const fps = (st.frames * 1000) / (now - st.t0), next = STEPS[STEPS.indexOf(getSharpness()) + 1];
    st.t0 = now; st.frames = 0;
    if (fps < 24 && next) { setSharpness(next); st.start = now; }
  });
  return null;
}
