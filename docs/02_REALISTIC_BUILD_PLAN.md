# Realistic Build Plan — NaviSpace PSG (Blender + web)

Goal: a **game-style realistic** 3D hospital that opens in about 5 seconds on a mid-range Android phone over 4G, works offline, and is still **editable from the admin panel**.
Honest ceiling: this is not GTA 6 and not photoreal. A phone browser can draw roughly 400k triangles at 30 fps with a few MB of textures. Aim for "a modern open-world game at medium settings".

## 1. The key decision: a kit, not one big model

Today the 3D world is **generated from the admin data** (rooms, doors, roads, parking). A single Blender-exported hospital would be frozen: edits in the admin would no longer show for visitors.

So: **Blender makes the parts; the app assembles them from admin data.**

| Made in Blender | Used by the app |
|---|---|
| Materials (marble, plaster, brick, glass, road, grass) | applied per room category and surface |
| Modular kit (wall pieces, door frames, windows, pillars, ceiling lights) | placed automatically along walls and doors from the data |
| Props (bed, chair, desk, wheelchair, trolley, plant, lamp post, bench, car, ambulance) | placed with the admin "+ Add" tool, or auto-furnished by room category |
| Landmarks (main lobby, reception, A Block facade, portico, shrine, busts) | one-off models placed as admin objects |
| People (2–3 walking figures) | ambient, instanced |

Routing, search, the admin and the 19 tests stay as they are. Only what is drawn changes.

(Option for a one-time demo only: bake the main block into one Blender model. It looks best but cannot be edited. Do not use it for the product.)

## 2. Blender specification (give this to whoever models)

**Scene rules**
- Units: **metres**, scale 1.0. Z-up in Blender. Origin of every piece: **centre of its base, on the floor**. Front of a piece faces **-Y**.
- Export glTF 2.0 binary (`.glb`) with "+Y Up" ticked, apply all modifiers and transforms. The app rotates the model into its own Z-up world and scales it (1 map unit = 2.5 m).
- One file per group: `kit.glb` (walls, doors, windows, pillars), `props.glb`, `vehicles.glb`, `people.glb`, and one file per landmark (`lm_main_lobby.glb`, `lm_a_block_facade.glb`, ...).
- Names: `kit_wall_2m`, `kit_door_frame_single`, `prop_bed_hospital`, `prop_chair_waiting`, `veh_ambulance`, `ppl_walker_01`, `lm_main_lobby`.

**Budgets (triangles)**
| Item | Max |
|---|---|
| Kit piece | 200 |
| Small prop | 800 |
| Large prop | 3,000 |
| Vehicle | 6,000 |
| Walking person (rigged, one walk cycle) | 3,000 |
| Landmark, High | 60,000 |
| Landmark, Low (separate `_low` mesh) | 15,000 |
| Everything visible at once on a phone | 400,000 |

**Materials and textures**
- Shared material library, so many pieces use one material: `mat_marble_white`, `mat_slate_dark`, `mat_plaster_white`, `mat_plaster_peach`, `mat_pink_parapet`, `mat_wood_door`, `mat_glass_grey`, `mat_steel`, `mat_road_asphalt`, `mat_paver`, `mat_grass`, `mat_brick_sandstone`.
- PBR: base colour + normal + packed occlusion/roughness/metal. Sizes: **512 px** props, **1024 px** tiling materials, **2048 px** max for a landmark atlas.
- **Bake ambient occlusion** (Cycles, about 128 samples) into the landmarks and props. No real-time shadows in the app.
- Reference look: the PSG aerial photo (`docs/reference/psg-aerial.jpg`) for the real buildings: sandstone-peach brick with white window frames, grey glass front block. The screenshots from **another hospital's app** (`docs/reference/style-*.jpg`: white marble floors, dark slate entrance, orange-topped white reception desk) are a **style guide only**: do not copy their models, textures, logos or layout.

**Export and optimise**
1. Export from Blender as `.glb`.
2. `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp` (use `ktx2` instead of `webp` if the `toktx` tool is installed: smaller and faster on the GPU).
3. `npx gltf-validator out.glb` must report zero errors.
4. Size budget: see the single table in section 5 (kit + props together at most 6 MB).

**Claude can do the Blender work through scripts:** `blender --background --python make_kit.py`. Have it write the bpy scripts, bake, export and validate, and keep the scripts in `tools/blender/` so the assets can be rebuilt.

## 3. App integration

1. **Loading:** use `useGLTF` from drei with a local Meshopt decoder and (if used) a local KTX2 transcoder in `public/`. **No CDN**: it must work offline.
2. **Instancing:** one `InstancedMesh` per prop type. Instances come from admin objects and from auto-furnishing rules per room category (waiting area → rows of chairs, ward → beds, reception → desk and staff).
3. **Chunking and draw calls (needed for 100 acres):** split the campus into cells of about 80 m (32 units). **Do not make one instanced mesh per prop type per cell**: with about 63 cells that passes the draw-call budget at once. Instead keep **one `InstancedMesh` per prop or kit type for the whole scene** (so draw calls = number of types, about 20–30) and refill its instance buffer only from the cells inside the visible ring (about 150 m round the camera), rebuilding when the camera crosses a cell boundary. Beyond that ring, draw **one merged `_low` mesh per block** (about 3 draw calls) instead of instances. With this, frustum culling on the instanced meshes can go back on, because each buffer only holds nearby items. Measure draw calls in the top view of the whole campus, not only close up.
4. **Quality tiers:** **High**; **Low** (same 3D, simple materials, no props or people); and **Plan**, the existing *2D Plan* view. Note that the 2D Plan is the same WebGL canvas seen from the top, so it is a lighter mode, **not** a fallback for a browser without WebGL. A true no-WebGL fallback (an SVG plan drawn from the same data) is new work: Phase 6b, optional. Choose the tier from device memory/cores plus a quick frame-rate check in the first seconds, and step down automatically if frames drop. Let the user override.
5. **Look flag:** keep `?look=standard` to return to the current style for comparison and as a safety net.
6. **Realistic draft to build on:** `realistic-draft.zip` (sky dome, marble and plaster detail, image-based light, haze, minimap, destination beam, trees, grass). Finish and verify it in Phase 1.
7. **Offline (simple version):** the app is about 2.5 MB and the data 84 KB, so skip a heavy package manager. Use `vite-plugin-pwa` for the app shell and models, and store one versioned data snapshot in IndexedDB. Add a **Publish** button in admin that writes a versioned snapshot; phones check the version number on open and update quietly. Test in airplane mode after a full browser restart. On iPhone, storage can be cleared after a week of non-use unless the site is added to the home screen: re-check on every open and offer "Add to Home Screen". Reference: `docs/03_OFFLINE_FIRST_PLAN_REFERENCE.md`. Use only its **sections 6.1 (storage roles), 6.6 (service-worker caching) and 6.7 (offline tests)**, plus 15 (security) and 16.4 (physical validation). **Skip** 6.2–6.5 (the full package manager with checksums, atomic activation and rollback), its section 7 and 12 (a whole-hospital Blender model) and its size targets in section 14: the budgets in section 5 below replace them.

## 4. Phases (main block first, then the campus)

| Phase | Goal | Done when |
|---|---|---|
| 0 | New repo, pin dependency versions, add an FPS and draw-call counter, recreate the Playwright check scripts, measure on a real phone | baseline numbers written down |
| 1 | Finish the realistic draft: check minimap, beam, sky, haze; mobile layout | screenshots on desktop and phone look right; 19 tests pass |
| 2 | Blender: materials, kit, props, export pipeline | validated `kit.glb`, `props.glb` under budget |
| 3 | Blender: landmarks for the main block (lobby, reception, facade, portico, shrine) | each landmark High and Low, baked |
| 4 | Integration: loaders, instancing, auto-furnish, chunking, quality tiers | main block fully realistic; frame rate at or above 30 on the test phone |
| 5 | People and vehicles | a few walkers; cars and ambulance in place |
| 6 | HUD and camera feel (minimap, beam, compass, smoother follow camera) | works on desktop and mobile |
| 6b | *Optional:* no-WebGL fallback: an SVG plan drawn from the same data, with search and the route | opens and routes in a browser with WebGL disabled |
| 7 | Offline and Publish | airplane-mode test passes |
| 8 | Real-device tests and a walk through the hospital with staff | the route accuracy and the look are approved |
| 9 | Extend block by block to the whole 100-acre campus | same checks per block |

**Order:** finish each phase and its "Done when" check before starting the next. Phases 0–4 give a fully realistic main block; phases 5–8 add life, HUD, offline and real-device approval; phase 9 extends the same checks to the whole 100-acre campus. Phase 6b is optional.

## 5. Acceptance targets (measure on a real mid-range Android over 4G)

- **One size budget (replaces every other figure):** the first screen (app + data + Low tier) loads at most **4 MB**; the full **High** package for a block, with its landmarks, at most **20 MB**, fetched in the background and cached for offline; kit + props files together at most **6 MB** of that. The whole campus at most 30 MB.
- Opens in under 5 seconds; at least 30 fps; at most about 150 draw calls, **measured in the top view of the whole campus**.
- `npm test` stays 19/19; every route still works; no route crosses a wall.
- Admin edits (move a room, add a block, add a prop) appear in the visitor app.
- No flicker or pop-in when zooming or walking (this was a major earlier problem).
- Works offline after one visit; `?look=standard` still works.

## 6. Risks

- **Blender modelling** is the biggest risk to quality and scope. Reuse licensed asset packs (CC0 / commercial-use) for props; check each licence and keep a list of sources.
- **Phone heat and memory:** textures are what use the most memory. Stay inside the budgets; step the tier down on slow frames.
- **Accuracy over looks:** this is a hospital. Never move a wall or door to make a model look better; the map data is the source of truth.
- **Reference screenshots** from another hospital's app are for style only; never copy their assets or branding.
- **Imagery rights:** use a drone photo or an image the hospital owns for the campus ground. Do not save Google Maps imagery for offline use.

## 7. Prompts for the building Claude

Start every session with this rule block, then one phase prompt.

> **Rules (put the same rules in `CLAUDE.md` in the repo root):** Work on a branch, never on `main`. Inspect before editing; make surgical changes, no rewrites of working files. Don't add features beyond the phase. After each step run `npm test` and `npm run build`, and check desktop (1366×768) and mobile (390×844) screenshots before saying it is done. Never put the admin email or password anywhere. Ask me before any push or deploy. Say plainly what you could not test.

**Phase 0** — *"Read docs/01 and docs/02. Pin `three`, `@react-three/fiber`, `@react-three/drei` and `react` to the versions currently installed, add a small on-screen FPS and draw-call counter shown only with `?perf`, and recreate Playwright scripts that screenshot the visitor app and the walk view at both sizes. Report the baseline. Make no visual changes."*

**Phase 1** — *"Apply `realistic-draft.zip` (patch and two new files), build, then verify each part: sky, marble and plaster, haze, grass, trees, the minimap and the destination beam, on desktop and mobile. Fix overlaps and anything that looks wrong. Keep `?look=standard`."*

**Phase 2** — *"Write Blender Python scripts in `tools/blender/` that build the materials, the kit and the props listed in docs/02 section 2, bake ambient occlusion, export GLB and optimise it. Validate with gltf-validator. Report triangle counts and file sizes against the budgets."*

**Phase 3** — *"Model the main block landmarks from the PSG aerial photo and any PSG photos in `docs/reference/` (the `style-*` images are another hospital's app: style guide only): lobby, reception, facade, portico, shrine. Each in High and Low versions, baked, within budget."*

**Phase 4** — *"Load the kit and props with a local Meshopt decoder. Instance props from admin objects and auto-furnish rooms by category. Chunk the world into about 80 m cells with correct bounding spheres and re-enable frustum culling for instances. Add High/Low tiers with an automatic step-down. Keep all 19 tests passing."*

**Phase 5–6** — *"Add ambient walkers and parked vehicles (instanced), then polish the minimap, beam and compass and the follow camera, on both desktop and mobile."*

**Phase 7** — *"Add `vite-plugin-pwa` for the app shell and models, an IndexedDB data snapshot with a version check, and a Publish button in the admin that writes the versioned snapshot. Test in airplane mode after a full browser restart and report exactly what you tested."*

**Phase 8** — *"Run every test and a full real-device checklist (first load, repeat load, offline, interrupted download, low-end phone). Report real numbers. Do not claim any test you did not run."*
