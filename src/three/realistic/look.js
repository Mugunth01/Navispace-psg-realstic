// Look and quality switches, read once from the address.
//   ?look=standard   the previous (pre-realistic) look, kept for comparison and as a safety net
//   ?look=realistic  the realistic look without the cinematic layer (panda guide, furniture, people, cars)
//   ?perf            on-screen FPS / draw-call / triangle counter
//   ?tier=high|low|plan   force a quality tier (otherwise chosen from the device, then stepped down on slow frames)
const qs = (() => { try { return new URLSearchParams(window.location.search); } catch { return new URLSearchParams(); } })();

export const REALISTIC = qs.get('look') !== 'standard';
// Cinematic (game-style) layer: architecture and gardens only, a realistic human guide with a third-person
// camera, golden-hour light, ceilings when you are inside, post-processing on the High tier, and a game HUD.
export const CINEMATIC = REALISTIC && qs.get('look') !== 'realistic';
export const PERF = qs.has('perf');
export const FORCED_TIER = ['high', 'low', 'plan'].includes(qs.get('tier')) ? qs.get('tier') : null;

// First guess from the device: little memory or few cores start on Low; the frame-rate check in
// useTier() steps down from there. Phones that report nothing start on High and are measured.
export function deviceTier() {
  if (FORCED_TIER) return FORCED_TIER;
  try {
    const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
    if ((mem && mem <= 3) || (cores && cores <= 4)) return 'low';
    const saved = localStorage.getItem('navispace_tier');
    if (saved === 'low' || saved === 'plan') return saved;
  } catch { /* storage blocked: ignore */ }
  return 'high';
}
