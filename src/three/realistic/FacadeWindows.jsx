// Facade windows on the High tier: the kit window module on every bay of every storey of the brick walls,
// placed from the same wall runs the building shell is drawn from (so blocks added in the admin get them).
import React, { useMemo } from 'react';
import AssetInstances from './Instances.jsx';

const face = (dx, dy) => Math.atan2(dx, -dy);

export default function FacadeWindows({ runs, storeyH, bay = 1.6 }) {
  const items = useMemo(() => {
    const out = [];
    for (const r of runs) {
      const L = Math.hypot(r.c[0] - r.a[0], r.c[1] - r.a[1]);
      if (L < 0.9) continue;
      const dx = (r.c[0] - r.a[0]) / L, dy = (r.c[1] - r.a[1]) / L, n = Math.max(1, Math.round(L / bay)), rot = face(r.n[0], r.n[1]);
      const storeys = Math.max(1, Math.round(r.h / storeyH));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * (L / n), x = r.a[0] + dx * t + r.n[0] * 0.01, y = r.a[1] + dy * t + r.n[1] * 0.01;
        if ((r.glass || []).some(([g0, g1]) => t > g0 - 0.45 && t < g1 + 0.45)) continue;          // glass fronts (cinematic): no windows on them
        const atEntrance = (r.open || []).some(([o0, o1]) => t > o0 - 0.45 && t < o1 + 0.45);
        for (let s = atEntrance ? 1 : 0; s < storeys; s++) out.push([x, y, s * storeyH, rot, 1]);   // no window over a doorway
      }
    }
    return out;
  }, [runs, storeyH, bay]);
  return <AssetInstances name="kit_window_facade" items={items} ring={Infinity} />;
}
