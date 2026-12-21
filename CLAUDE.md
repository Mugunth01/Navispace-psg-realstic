# NaviSpace PSG — rules for every Claude session

Read `docs/01_STATUS_WHAT_WE_BUILT.md` and `docs/02_REALISTIC_BUILD_PLAN.md` first; `docs/04_REALISTIC_BUILD_REPORT.md`
says what the realistic build added and what is still open. On the `cinematic-game` branch,
`docs/05_CINEMATIC_BUILD_REPORT.md` covers the game-style look (human guide, game camera, ceilings, post-processing, HUD).

- Work on a branch, never on `main`. A push to `main` auto-deploys to both Netlify sites: ask the owner first.
- Inspect before editing; make surgical changes, no rewrites of working files. Don't add features beyond the task.
- After each step run `npm test` and `npm run build`, and check desktop (1366×768) and mobile (390×844)
  screenshots (`npm run shots`) before saying it is done.
- Never put the admin email or password anywhere. The Supabase publishable key may be in the browser; the
  service-role key must never be.
- 3D models: use the `navispace-3d` skill (`.claude/skills/navispace-3d/`), build with `npm run assets`.
- `?look=standard` must keep working (the old look), and on `cinematic-game` so must `?look=realistic` (the realistic
  look); `?perf` shows FPS and draw calls; the app always runs on the High tier, `?tier=low|plan` forces a lighter one for tests.
- The follow camera is placed only by `src/three/cinematic/followCam.js`: add anything tall and new to `cameraWalls()`.
- The guide character (`public/models/panda.glb`) is not a Sculta model: it is built by `tools/character/make_panda.py`
  (Blender `bpy`, all shapes made in code), see docs/05.
- Say plainly what you could not test (real phones above all).
