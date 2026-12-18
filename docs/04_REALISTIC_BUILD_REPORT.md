# NaviSpace PSG — Realistic build report (19 Dec 2026)

Branch `realistic`, started from `navispace-psg` `main` at `aa65702`. Nothing was deployed and `main` was not
touched. Everything below was checked in this build environment (headless Chrome with software WebGL on a
server CPU, demo data). **Nothing has been measured on a real phone yet**; that is the first job for Phase 8.

## What changed, phase by phase

| Phase | Status | What was done |
|---|---|---|
| 0 | Done | `three`, `@react-three/fiber`, `@react-three/drei`, `react`, `react-dom` pinned to the installed versions. `?perf` counter (FPS, draw calls, triangles, tier). `npm run shots` (Playwright + system Chrome) screenshots desktop 1366×768 and mobile 390×844 and writes `perf.json`. `?view=top` opens on the top plan. Baseline numbers below. |
| 0+ | Done (not in the plan) | The old app already made **1,036 draw calls** in the overview (budget 150). `MergeStatic` merges static meshes by material look (clicks still work through the hidden originals): **1,036 → 107**, pixel-identical in the overview. |
| 1 | Done (rebuilt) | `realistic-draft.zip` was not available here, so the look was rebuilt: sky dome with sun, image-based light (three's RoomEnvironment, made on the device), neutral tone mapping, distance haze that follows the camera, marble-tile floors, painted plaster walls with a skirting and soft shade at their foot, grass / asphalt / paver ground, real brick. Applied in the shader by world position: no geometry or admin data changed. `?look=standard` gives the exact old app (same 1,036 draw calls). |
| 2 | Done, with Sculta | 3D models are built from text scripts with **Sculta** (`tools/sculta/`, see the `navispace-3d` skill), not Blender: it runs headless in milliseconds without a GPU, and every model is a reviewable file. `npm run assets` builds, palettes, Meshopt-compresses, validates (gltf-validator: 0 errors) and reports triangles and draw calls against the budgets. 5 kit pieces, 19 props, 3 vehicles, 4 people. Blender (`bpy` 5.3.1) also works in this environment if ever needed. |
| 3 | Partly | Landmarks: **main reception** desk with the marble wall and RECEPTION sign, **Selva Ganapathi shrine** (round brass-framed glass case, from `public/assets/selva-ganapathi.jpg`), **founders' gallery** (four gold busts on a dark ledge, from `public/assets/founders-busts.jpg`; generic busts, not likenesses). Each has a `_low` copy. The portico, A Block facade and lobby stay generated from the admin data (so they follow admin edits); the facade gets real kit windows on every bay and storey. No PSG aerial photo or style screenshots were available. |
| 4 | Done | Local Meshopt decoder (no CDN). One instanced mesh per model type for the whole campus, refilled from the ~80 m cells round the camera (not one per cell: that would multiply draw calls). Rooms auto-furnished by type with the real models, keeping the routing aisles clear exactly as before. Quality tiers **High / Low / Plan**: picked from the device, stepped down automatically on slow frames, overridable in the menu ("3D detail") or with `?tier=`. |
| 5 | Done | Walking visitors and doctors on the corridors (walk cycle in the vertex shader, no skeleton), parked cars, scooters and ambulances in the admin's parking areas (tinted per car), an ambulance at the emergency portico, wheelchairs at the main portico, lamp posts along roads, benches at lawns, neem trees and coconut palms round the campus. |
| 6 | Done | Round rotating minimap with route, destination and a compass N; light beam over the destination. The follow camera was not changed. |
| 6b | Not done | Optional no-WebGL SVG fallback. |
| 7 | Done (tested headless) | `vite-plugin-pwa` precaches the app shell, models, textures, fonts and photos (36 files, 2.6 MB); the admin is never cached. The map data is saved as one versioned copy in IndexedDB on every online load; offline the app opens from it and says "Offline · map saved <date>". Admin **Publish** button stamps a new version (bumps `nav_settings.updated_at`: no schema change). iPhone users get a one-off "Add to Home Screen" tip. `npm run test:offline`: 11/11 checks (see below). |
| 8 | Not done | Real-device tests and a walk through the hospital with staff. |
| 9 | Ready, not verified | Everything is placed from the admin data (rooms, plates, blocks, parking, roads, lawns, photo points), so new blocks get furniture, windows and lamps automatically. Only the bundled one-block sample was available here; check with the live 3-block data. |

## Numbers (headless Chrome, software WebGL — compare builds with these, never quote them as phone numbers)

Draw calls / triangles, desktop 1366×768:

| View | Before (baseline) | High | Low | `?look=standard` |
|---|---|---|---|---|
| Overview (home) | 1,036 / 39k | 118 / 231k | 97 / 40k | 1,036 / 39k |
| Top view of the whole campus | 1,036 / 39k | 118 / 231k | 97 / 40k | — |
| Outside view | 189 / 14k | 58 / 245k | 51 / 15k | 189 / 14k |
| Route | 741 / 36k | 127 / 231k | — | — |
| Walking (follow view) | 321 / 37k | 86–111 / 32k–229k (depends on what the camera faces) | 91 / 42k | 330 / 37k |

All High numbers are inside the targets (≤ 150 draw calls, ≤ 400k triangles). Mobile numbers are similar
(`npm run shots` writes them to `shots/<label>/perf.json`). Screenshots: `docs/screenshots/` (before / after,
overview, outside, walking, route, mobile, Low tier).

A private preview of this build (sample data, no service worker) was made as a Claude artifact; it is not
the live site.

Download: app JS + CSS 455 KB gzipped; models 377 KB; textures 142 KB; whole build 2.8 MB (first screen
target 4 MB, High package target 20 MB).

Tests: `npm test` 19/19, `npm run build` passes, `npm run assets` 0 validator errors, all assets under budget.

Offline test (`npm run test:offline`): first visit online with a stand-in for the Supabase API, **full browser
restart, then app server and API stopped and the browser offline**:
service worker installed · data saved on the device (163 rooms) · shell, models and textures cached ·
app opens offline · 3D map renders · data from the saved copy · a route works · models load · reload works ·
no request reached the API · no page errors — **11/11**.

## How to run

```bash
npm install
npm run dev                      # http://localhost:5173  (admin at /admin/)
npm test && npm run build
npm run assets                   # rebuild the 3D models (tools/sculta/), report in tools/sculta/report.md
npm run build:demo && npm run shots -- --query "tier=high"     # screenshots + numbers in shots/
npm run test:offline             # offline end-to-end test
python3 tools/textures/make_textures.py                        # rebuild textures (numpy + pillow)
```

Address switches: `?look=standard` (old look), `?perf` (counter), `?tier=high|low|plan`, `?view=top`, `?outside`.

## Not tested (say this plainly to the client)

- **No real phone.** Frame rate, heat, memory and load time on a mid-range Android over 4G are unmeasured.
  The automatic step-down protects slow phones, but the thresholds (24 / 14 fps) need tuning on a device.
- **No iPhone**, so the iOS storage behaviour and the home-screen tip are untested there.
- **Live Supabase data was not reachable from the build environment**: everything ran on the bundled sample
  (1 block, 163 rooms). The live data has 3 blocks and multi-floor buildings.
- **Admin Publish** was syntax-checked but not clicked against the real database (it needs a signed-in admin).
- Offline was tested in headless Chrome (airplane mode emulated, servers stopped), not on a phone.

## Known gaps and next steps

1. Phase 8 on real phones: `?perf` on screen, then tune tier thresholds and tree / window counts.
2. Kit door sets (`kit_door_single`, `kit_door_double`) and pillars are built but not yet placed: room doors
   are still drawn by the generated geometry.
3. No ambient-occlusion bake (Sculta has none). Shading comes from image-based light; the walls get a
   painted-in shadow at their foot. A Blender bake step could be added later (`bpy` works here).
4. Landmarks from real PSG photos (portico, facade, lobby) need the photos in `docs/reference/`.
5. Optional Phase 6b (SVG fallback for browsers without WebGL).
6. Known data issues from `01_STATUS` are unchanged (Radiology Office has no route, duplicate names, etc.).
