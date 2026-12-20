// Look and quality switches, read once from the address.
//   ?look=standard   the previous (pre-realistic) look, kept for comparison and as a safety net
//   ?look=realistic  the realistic look without the cinematic layer (panda guide, furniture, people, cars)
//   ?perf            on-screen FPS / draw-call / triangle counter
//   ?tier=high|low|plan   force a quality tier (the app itself always uses high)
const qs = (() => { try { return new URLSearchParams(window.location.search); } catch { return new URLSearchParams(); } })();

export const REALISTIC = qs.get('look') !== 'standard';
// Cinematic (game-style) layer: architecture and gardens only, a realistic human guide with a third-person
// camera, golden-hour light, ceilings when you are inside, post-processing on the High tier, and a game HUD.
export const CINEMATIC = REALISTIC && qs.get('look') !== 'realistic';
export const PERF = qs.has('perf');
export const FORCED_TIER = ['high', 'low', 'plan'].includes(qs.get('tier')) ? qs.get('tier') : null;
