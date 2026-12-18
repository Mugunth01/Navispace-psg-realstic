// Watches the frame rate and steps the quality down when a device can't keep up (docs/02 §3.4).
// Measures 4-second windows after a 3-second warm-up; below 24 fps on High -> Low; below 14 fps on Low
// -> Plan. Never steps up by itself (that would flicker between tiers); the visitor can from the menu.
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getTier, setTier, isAuto } from './tier.js';

export default function TierGovernor() {
  const s = useRef({ t0: 0, frames: 0, start: 0 });
  useFrame(() => {
    const now = performance.now(), st = s.current;
    if (!st.start) { st.start = now; st.t0 = now; return; }
    if (now - st.start < 3000 || document.hidden) { st.t0 = now; st.frames = 0; return; }
    st.frames++;
    if (now - st.t0 < 4000) return;
    const fps = (st.frames * 1000) / (now - st.t0);
    st.t0 = now; st.frames = 0;
    if (!isAuto()) return;
    const t = getTier();
    if (t === 'high' && fps < 24) { setTier('low'); st.start = now; }
    else if (t === 'low' && fps < 14) { setTier('plan'); st.start = now; }
  });
  return null;
}
