# NaviSpace PSG — Status: what we built (as of 19 Dec 2026)

## 1. What it is

A 3D wayfinding web app for **PSG Hospitals** (a 100-acre campus), plus an **admin panel** to edit the map. Visitors pick a start and a destination and a **panda guide** walks the shortest route. No appointment booking.

| Item | Value |
|---|---|
| Live visitor app | https://navispace-hospital.netlify.app |
| Admin panel | same site, `/admin/` (staff sign in themselves) |
| Code | GitHub `Mugunth01/navispace-psg`, branch `main` (last pushed commit `aa65702`) |
| Auto deploy | a push to `main` deploys to Netlify site `navispace-hospital` and to the older `navispace-psg-hospitals` |
| Backend | Supabase project `mwmeaburygkvmpyqqmnl` (ap-south-1). Visitors read; only admins write |
| Stack | React + Vite 7, three.js through `@react-three/fiber` and `drei`, vitest. Admin is plain JavaScript in `public/admin/` |

## 2. Code layout (the files that matter)

| Path | Role |
|---|---|
| `src/App.jsx` | App shell: search, route planning, walk state, floors, mobile and desktop panels |
| `src/three/Scene.jsx` (~2,000 lines) | The 3D canvas: camera rig, walking/follow/top views, route line, panda guide, pins, gates, stairs, lifts |
| `src/three/HospitalRooms.jsx` | Rooms (merged meshes), walls, door plates, name labels, furniture (one instanced mesh) |
| `src/three/Outdoor.jsx` | Floor plates, roads, footpaths, parking, lawns, ground |
| `src/three/Exterior.jsx` | The outside of the buildings (brick walls, grey glass front block), trees |
| `src/three/Fixtures.jsx` | Admin-placed objects: walls, balcony, shrine, busts, signs |
| `src/data/floors.js` | Builds all in-memory stores (rooms, plates, walkways, blocks) from the data |
| `src/data/api/index.js` | Loads data from Supabase; falls back to `hospitalSeed.json` in demo mode |
| `src/utils/routing.js`, `journey.js` | A\* routing and the step-by-step journey (walk, lift, stairs) |
| `public/admin/admin.js`, `index.html`, `admin.css` | The admin panel |
| `supabase/*.sql` | Schema and migrations (`psg_schema`, `blocks_floors`, `objects_backups`, `photo_points`, `categories`, `hospital_seed`) |
| `src/__tests__/` | 19 tests: every route works, no route crosses a wall, no route runs over furniture |

Run it: `npm install`, `npm run dev`, `npm test`, `npm run build`. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable key is safe in a browser; both are in `.env`). Demo mode with no database: `VITE_DATA_MODE=demo npm run build`. Add `?outside` to the address to open the outdoor view directly.

## 3. Data model and coordinates

- **Tables:** `nav_settings`, `nav_blocks`, `nav_floors`, `nav_rooms`, `nav_walkways`, `nav_start_points`, `nav_outdoor`, `nav_photo_points`, `nav_events`, `nav_backups`, `nav_categories`, plus `admins` and `is_admin()` for write access.
- **Live data now:** 3 blocks, 4 floors, 157 rooms, 40 walkways, 10 start points, 49 outdoor items, 2 photo points, 0 events.
- **Units:** 1 unit = **2.5 m**. Rows store `x`, `z` for the top-left corner; on the map `y = -z`. A room's rectangle is `{x0: x, x1: x+w, y0: -z-d, y1: -z}`.
- **Floors:** ground is `G`; upper floors are `<blockId><level>` (for example `B1`, `C1`, `C2`).
- **3D scene:** Z is up; the ground is at z = 0. Ground layers are spread in z (ground -0.1, block pave -0.08, plates pave -0.07, corridor pave -0.066, footpath kerb/path -0.062/-0.059) to stop flicker. The camera's near plane follows the view distance.
- **Shadow maps are off** on purpose: over a campus they produced jagged dark wedges.

## 4. What has been delivered

**Visitor app:** FROM/TO search with live destination lists (restrooms are searchable and show Male/Female names); panda guide with speed box (0.5×–4×), drag-to-scrub along the route, and climbs stairs and ramps; Standard / Street / Top views; eye-level follow view with a smaller panda; desktop zoom and turn buttons and double-click zoom; two-finger pinch, twist and tilt on phones; automatic indoor/outdoor view; outdoor campus with roads, footpaths, parking (car and bike), gates, glass-portico entrances with dark grey glass; realistic main reception with receptionists; shrine and founders' busts; events tab; turn-by-turn steps; multi-floor routes through lifts and stairs.

**Admin panel:** block builder (add by length × breadth, multi-floor blocks); rooms, doors with swing arc and rotate handle; roads, footpaths, gates, parking, gardens; "Edit outside" mode; object tray (walls, balcony, stairs, shrine, busts, stalls); room categories with unique colours; undo (button and Ctrl+Z); Delete key; numbered backups with restore; QR posters; editable door and entrance labels (double-click to rename); entrances and exits drawn as black arcs.

**Quality work:** the glitch rounds fixed long diagonal bands, asphalt-looking corridors, z-fighting stripes, shadow wedges, and furniture that vanished when zooming (instanced meshes now have frustum culling off).

## 5. Tests and how we checked things

- `npm test` → 19 tests pass.
- Visual checks used **Playwright with system Chrome** (software GL flags `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`) at **1366×768** and **390×844**, run against a build made from a copy of the live data. These helper scripts lived only on the old workspace and are **not in the repo**: recreate them.
- Admin checks used a stubbed Supabase client and covered build, doors, crop, objects, points and a full edit flow, all with no page errors.
- **Never tested on a real phone.** All frame-rate and load-time claims so far come from a desktop browser.

## 6. Known issues (not fixed)

- "Radiology Office" has no route (its door is not close to any walkway in the live data).
- Label collisions around the pharmacy; duplicate destination names ("Billing", "Billing Counters", "Billing Office"); one lowercase name ("cancer patient"); a flat blue sky strip in the outdoor view.
- `three`, `@react-three/fiber`, `drei` and `react` are set to `"latest"` in `package.json`: **pin them** before any big work.
- No service worker and no PWA manifest yet, so nothing works offline. The whole app is about 2.2 MB (about 420 KB gzipped JS) and the whole data set is about 84 KB.
- No GLB models or image textures in the app: everything is generated in code.
- Instanced meshes have frustum culling turned off. That is fine now but will be slow on the full 100-acre campus: chunk the instances into about 80 m cells with correct bounds.

## 7. Security rules

- Admin credentials must never be stored in code, docs, prompts or memory. The admin signs in by hand.
- The Supabase **publishable** key may be in the browser; the **service-role** key must never be.
- The old GitHub repo `navispace-hospital` must not be connected anywhere.
- Pushing to `main` deploys live: ask the owner first.

## 8. The unfinished realistic-look draft (`realistic-draft.zip`)

It was made on a local branch `realistic-demo` and **was never pushed or deployed**. It adds, behind the flag `?look=standard` (adding that to the address turns the new look **off**):

- `src/three/realistic.js`: marble-tile floors and painted plaster walls with soft shading at the wall base; grain on the ground; a sky dome; soft image-based light and neutral tone mapping; distance haze.
- Outdoor view: grass ground, fuller trees in several greens (`Outdoor.jsx`, `Exterior.jsx`).
- `src/components/MiniMap.jsx`: a round, rotating minimap centred on the guide, with the route and destination.
- A tall light beam over the destination (`Scene.jsx`, `DestPin`).

**Checked:** it builds; the 19 tests pass; the outdoor view and the eye-level view were checked in screenshots, and they look better than before.
**Not checked:** the minimap and the beam were never seen on screen; no mobile view was checked; no frame rate was measured. The patch assumes commit `aa65702`.
