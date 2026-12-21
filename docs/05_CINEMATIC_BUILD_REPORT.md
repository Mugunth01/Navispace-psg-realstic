# NaviSpace PSG — Cinematic (game-style) build report (19 Dec 2026)

Branch `cinematic-game`, started from the `realistic` branch at `11341dd`. Pushed to
`Mugunth01/Navispace-psg-realstic` as the branch `cinematic-game` (that repo's `main` is the realistic build).
Nothing was deployed; `navispace-psg` `main` was not touched. Everything below was checked in this build
environment (headless Chrome with software WebGL on a server CPU, the bundled one-floor demo data).
**Nothing has been measured on a real phone.**

![Before and after](screenshots/cine-before-after.jpg)

## The brief

A realistic, game-like look in the style of a modern open-world game's third-person view (genre style only:
no logos, names, fonts or assets from any game). The world holds only the building and its grounds: walls,
ceilings, rooms, corridors, lifts, stairs, ramps, photo points and the outer garden. No people, no furniture,
no vehicles. The panda guide is replaced by one realistic human, followed from behind and over his shoulder.

## Switching looks

| Address | Look |
|---|---|
| (nothing) | **Cinematic** (this branch's default) |
| `?look=realistic` | The realistic build exactly as before (panda, furniture, walkers, cars, landmark models) |
| `?look=standard` | The original app |

`?tier=high|low|plan` and `?perf` work as before. The flag is `CINEMATIC` in `src/three/realistic/look.js`.

## What changed

| Area | What was done | Files |
|---|---|---|
| Guide | One realistic man (1.745 m, South Indian skin tone, light-blue half-sleeve shirt, charcoal trousers, belt, black shoes, short black hair), 27,036 triangles, 53-bone game rig, **Walk** and **Idle** clips, 287 KB (Meshopt). Built by a script from **MakeHuman / MPFB2 data (CC0)** with Blender's `bpy` module, so it can be rebuilt and changed in code. Walk and Idle blend; the walk plays at the guide's pace; he follows stairs and ramps; soft contact shadow under his feet; also stands in the lift cabin. The panda stays in `?look=realistic` / `?look=standard`. | `tools/character/make_hero.py`, `tools/character/optimize.mjs`, `public/models/hero.glb`, `src/three/cinematic/Human.jsx` |
| Pace | The guide walks at a calm 1.45 m/s in this look (was 1.9) so his steps match his stride. The ETA uses the same figure. | `src/utils/guide.js` |
| Camera | Game third-person: ~3.3 m behind, a little above his head, off his right shoulder, looking just past him (52° lens; 70° on a portrait phone). The line from the guide to the camera is tested against the floor's walls (the same rectangles HospitalRooms draws): the camera comes in at once when a wall is in the way and eases back out, keeps off walls beside it, ducks under door heads, and stays under the ceiling unless you zoom far out (then it rises through and the ceiling hides). Drag to look round, wheel / pinch to zoom; no panning while walking. If the camera is ever inside him, he hides for that moment. | `src/three/Scene.jsx` (`CameraRig`, `goalFor`), `src/three/cinematic/walls.js` |
| Inside | While the camera is below ceiling height (walking, first person, street view): a white coffered ceiling with recessed downlights over every floor plate; every room wall carried up to it (doorway heads included); the entrance hall stays double height under its gallery (higher coffered ceiling, gallery soffit, the walls round it) and the gallery railing now shows while walking. Room names lying on wall tops hide inside (the door signs name the rooms there). Every map view from above is unchanged. | `src/three/cinematic/Interior.jsx`, `walls.js`, `HospitalRooms.jsx` |
| Light | Golden-hour sky (low warm sun, peach horizon), one shadow-casting light that follows the camera (texel-snapped so edges don't crawl). Inside, the same light swings overhead and becomes soft ceiling light (no sun through the roof); one light is moved rather than switched, so no shader recompiles. | `src/three/cinematic/CineEnvironment.jsx` |
| Post-processing (High tier only) | Bloom on lamps, the sun and bright reflections only (threshold above white), filmic tone mapping, a warm-highlight / cool-shadow grade, vignette; MSAA on a desktop, SMAA on a phone. The Low tier has none of it (and no shadow maps) but keeps the light and colours. | same file; adds `postprocessing@6.39.6` |
| Surfaces | Polished beige granite floors with a black granite inlay framing every 6 m square of the corridors and halls (as in the lobby photos); the inlay fades out at map distance so it is never a grid on the map. Floors are glossy, walls stay matt. Facades: sandstone-peach panel cladding on the wings, blue glass with silver floor bands on the front block (as in the campus photos). | `src/three/realistic/surfaces.js`, `src/three/Exterior.jsx`, `tools/textures/make_textures.py` (`granite_floor`, `sandstone`) |
| Removed (this look only) | Walkers and staff, room furniture, café tables, potted plants, parked cars / scooters / ambulances (bays stay painted), wheelchairs, the busts / shrine / reception 3D models (photo points show their photos). Pillars, lifts, stairs, escalators, ramps, gates, lawns, trees, benches and lamps stay. Unused model groups are no longer preloaded. | `Scene.jsx`, `HospitalRooms.jsx`, `Outdoor.jsx`, `realistic/OutdoorModels.jsx`, `realistic/models.js` |
| HUD | Condensed bold type (Barlow Condensed, SIL OFL, bundled), dark glass panels with a sunset accent, a magenta GPS route (3D line and radar), a dark rounded-square radar with a yellow destination marker and a journey bar under it, an "Objective: follow the guide to …" line (desktop), letterbox bars while the lift sequence plays, and an "arrived" title card. All scoped to `body.cine`, so the other looks keep their styling. | `src/cinematic.css`, `src/components/GameHud.jsx`, `realistic/MiniMap.jsx`, `src/main.jsx`, `src/App.jsx` |

## Checks

| Check | Result |
|---|---|
| `npm test` | 23/23 (19 before + 4 new in `src/__tests__/cinematic.test.js`: default look, no vehicles, the camera's wall test and doorways, upper walls and the hall cut-out). The old vehicle test now runs in `?look=realistic`, where vehicles still exist. |
| `npm run build` | Passes. Precache 42 files, 3.2 MB (was 36 / 2.6 MB: guide model, granite texture, post-processing code, fonts). App JS 450 KB gzipped. |
| `npm run test:offline` | 11/11 (service worker, IndexedDB copy, opens offline after a restart, routes and models offline, no API calls). |
| glTF validator (hero.glb) | 0 errors. |
| `?look=realistic`, `?look=standard` | Both open and walk without errors (screenshots checked). |

Draw calls / triangles, desktop 1366×768, software WebGL (compare builds with these; never quote them as phone numbers):

| View | Cinematic High | Cinematic Low | Realistic High (before) |
|---|---|---|---|
| Overview | 173 / 220k | 99 / 30k | 118 / 231k |
| Outside | 97 / 467k | — | 58 / 245k |
| Route | 187 / 221k | — | 127 / 231k |
| Walking | 133–167 / 56k–279k | 82–93 / 59k | 86–111 / 32k–229k |

The High tier is now **above the 150 draw-call target** in the overview and route views: the shadow pass draws
the shadow casters a second time and bloom adds a dozen small full-screen passes. Phones that can't keep up
drop to Low automatically (no shadows, no post-processing); measure on real phones before deciding whether
High needs a lighter "cinematic" setting (e.g. shadows only while walking).

Screenshots: `docs/screenshots/cine-*.jpg` (walk desktop and phone, overview, outside, route, Low tier,
before/after).

A private Claude artifact preview of this build (demo data, no service worker) was made the same way as the
realistic one. The artifact host refuses `.glb` files and blocks fetching `data:` and `blob:` URLs, so for that
copy (`VITE_MODEL_EXT=json`) the models are glTF JSON that the app turns back into a GLB in memory, and model
images are decoded through an `<img>`: `loadModelFile()` and `previewSafe()` in `src/three/realistic/models.js`.
The normal build still loads `.glb` files exactly as before. Checked under a strict content policy
(`connect-src 'self'`): the guide and all models load with no errors.

## Not tested / known issues

- **Real phones**: nothing measured. Post-processing at phone resolution is the main risk; the tier governor
  should step down, but check frame rate and battery on a mid-range Android and an iPhone.
- **Lifts**: the demo data has one floor, so the lift cabin with the person in it, the cabin camera and the
  letterbox bars were built but not seen running. Check with the live multi-floor data.
- **The founders' photo point** is set 0.68 units (1.7 m) above the floor, right over the walking line into the
  north corridor, so the guide's head brushes its lower edge. The photo now hides while the camera passes
  under it, but its height is admin data and was not changed: raising it in the admin (e.g. to 0.95) fixes it.
- Building outer walls are not carried up inside: where a corridor runs along the edge of a floor plate the side
  is open under the ceiling (it reads as an open verandah).
- The guide's hair is a modelled cap (no hair cards), and his clothes are vertex-coloured (no fabric texture):
  fine at game-camera distance, plain in close-ups.
- The walk clip has one stride; at much faster guide speeds (the 2×–4× buttons) his cadence looks hurried.
- Camera feel (lag on corners, collision easing) was judged from code and still frames only.

## Rebuilding the guide

```bash
# one-off: Blender as a Python module, and the MakeHuman data (CC0 assets; MPFB2's code is GPL and is not shipped)
python3.13 -m venv ~/.venv-blender && ~/.venv-blender/bin/pip install bpy==5.3.1
git clone --depth 1 https://github.com/makehumancommunity/mpfb2 ~/ext/mpfb2
# build (about 5 minutes on 2 CPU cores, previews included), then compress and validate
~/.venv-blender/bin/python -I tools/character/make_panda.py -- --out public/models/panda.glb --previews /tmp/panda --samples 12
node tools/character/optimize.mjs public/models/panda.glb
```

The guide is now Dr Panda (see the update of 21 Dec, evening; the MakeHuman data is no longer needed). In `make_panda.py`: colours are `COL`, the head and face are section 1 (`HEAD`, `MUZ`, `decal()` for the eye patches, eyes and blush), the body shape is `PROF`, the coat `coat_r()` / `vopen()`, the rig `bone(...)`, and the walk and idle cycles `walk()` / `idle()`. Earlier guides are in git history (branch `backup/cartoon-hero-21dec` for the cartoon hero).

## Update, 19 Dec evening: live map, indoor/outdoor by location, closed buildings

Asked for: the outdoor view should follow where you are; inside, the building should be closed by walls (no
campus showing when you turn the camera); work on the current live map; easier to read.

| What | How |
|---|---|
| Live map | `src/data/livePlan.json` is a snapshot of the live Supabase map (19 Dec: A, B and C blocks, floors G, B1, C1, C2, 156 rooms, 41 walkways, 51 outdoor items), rows in the order the live API returns them. It replaces the old sample as the app's fallback and is what the demo build, screenshots and preview use. The app still reads the live data first. The unit tests keep `hospitalSeed.json` (a fixed layout the routing tests were written against). |
| Indoor/outdoor by location | Outside = off every floor plate (the admin's building footprints), not outside the block rectangles: those rectangles also hold courtyards, porticos and gardens, which is why the outdoor view rarely showed. Walking: judged where the camera is (a few steps behind the guide), with hysteresis, so coming in the outdoor view lasts until the camera is through the entrance, and going out the guide is seen stepping through the door. Street view: by the eye position. Browsing: by the start point (a start outside, e.g. the Emergency Entrance, opens on the campus from outside, with "Indoor map" to go in); a new start point goes back to "by location"; the 2D plan always shows the plan. `onPlates` / `outsideNow` in `src/data/floors.js`. |
| Closed buildings | Every plate edge that faces the outside is an outer wall (`src/three/cinematic/perimeter.js`), open only where people walk through: a corridor running out through it, a walking line (corridors, roads, their links, start-point links) crossing it, an entrance start point on it, or the current route crossing it. Inside: walls to the ceiling (to the hall ceiling in the double-height hall), frosted windows, a head and dark frame over each entrance. On the map: the same walls at room-wall height in sandstone, entrances open, so buildings and their ways in read at a glance. Outside: the facades get the same openings with framed glass doors (and no facade window over a doorway). The game camera collides with these walls inside and outside. On the live map: 75 wall runs on G (826 units, 6% open, 25 entrances); B1, C1, C2 fully closed. |
| Easier to read | Follow camera higher (2.5 m) and a little farther back, looking over his head down the corridor, so the way ahead and the door signs stay in view; softer, thinner floor inlay; softer bloom. |

Checked: 24/24 tests (one new: no walking line crosses a solid outer wall on the live map); build; screenshots
desktop and phone on the live map, including a walk from the A Block main entrance out along the drop-off drive
towards C Block (indoor -> outdoor) and from the ramp entrance into the building (outdoor -> indoor).

Live-map observations (data, not changed): all 136 rooms are reachable from all 10 start points; 4 start/room
pairs make long detours (e.g. main-entrance-2 to Psychiatry Room 3: 158 m for 37 m straight); the
east staircase-lift facility is not reachable; Lift2 (-6.7, 7.7) and the MRI power room stand just outside
every floor plate, so arriving there shows the outdoor view; the Administrative Office QR start point is outside
the plates (between the Emergency wing and Blood bank plates), so starting there opens the outdoor view. B1, C1 and
C2 have lifts but no rooms yet, so no route goes upstairs and the lift sequence was still not seen running.

## Update, 19 Dec night: red-team review and fixes (glass entrances, steady view, vehicles, arch)

Asked for: no glitches going in and out (it looked like walking into a wall), proper glass entrances everywhere,
the entrance name on the arch with EXIT on its back, rooms and reception no longer vanishing and coming back while
walking, vehicles in the parking, the A Block entrance all blue; and a full UI/UX and 3D review.

Found (red team), each fixed (green team):

| # | Found | Fix |
|---|---|---|
| 1 | Rooms, reception and signs vanished and came back while walking: the whole indoor model was hidden whenever the view counted as "outside", and the test point (1.2 behind the guide, along his heading) swung past the building edge on turns and at narrow gaps between wings. In a simulation of every route on the live map, 734 of 1,360 walks flipped out and back within 10 m. | At eye level (follow view, first person, street view) the rooms are never hidden. The outside shell is drawn whenever the camera is at walking height or outside the buildings; from inside its walls face away and its roof is above the ceiling, so it never covers a room, and through the glass the other buildings keep their facades. Only the light changes inside/outside, by where the camera actually is, after the change has held for half a second. Sampled during walks (ramp, West portico on a phone, Emergency to Blood Bank): 0 changes of visibility. |
| 2 | Walking in or out looked like walking into a wall: the entrance "glass" was an opaque panel with a brown glow, the doors never opened, and the camera (2.5 m) passed through the solid wall above the 2.4 m door head (a grey screen for a moment). Inside, an entrance was just a hole with a dark frame, so the two sides did not match. | Every opening in the outer walls is one glass bay seen from both sides (`src/three/cinematic/Entrances.jsx`): a pair of sliding glass leaves that open as the guide or the camera comes near, fixed glass each side, a glass transom to the ceiling, aluminium frames, a green EXIT sign over the doors inside. The doors are centred where the route crosses the wall. The camera ducks under the door head (eased, also at room doors, where it used to jump). |
| 3 | A Block main entrance in two shades: the central spine reaches 25 cm past the blue front block and was drawn in sandstone between the blue glass. | The front block's blue skin covers every wall on its front line; every entrance's glass front carries on above in the same blue glass; the main portico's back is one glass front from end to end (its old glass wall stood 3 m inside the lobby, where the portico and the plate overlap in the data). |
| 4 | Entrances had no names outside, and the gates' names and EXIT signs were hidden in the walking view. | A canopy outside every door, with the admin's entrance name on it (on the transom under the main portico); EXIT (or NO EXIT for an entry-only door) inside. The gate of an entrance drawn away from any wall (Entrance (C Block), in the middle of the plate) keeps its own sign, now also while walking. |
| 5 | Campus arch: the same text on both faces. | The face looking away from the campus says PSG HOSPITALS / MAIN ENTRANCE; the face towards the campus says EXIT. |
| 6 | No vehicles in the parking. | Parked cars and two-wheelers in the admin's car and bike parking again (models on the High tier, simple shapes on Low), and the ambulance at the Emergency portico. |
| 7 | Route preview on the High tier at desktop size was completely black (already in the previous build): the destination beam's shader could take `pow` of a number a hair below zero, giving NaN, and bloom spread that over the whole frame. | Clamped in the shader. Every built-in material's final colour is also clamped and any NaN zeroed before it is written, so one bad pixel stays one pixel. |
| 8 | Spurious doors: corridors drawn a few cm wider than their building opened the wall; an entrance start point opened every wall within 1.4 units, not just its own. Two rooms (Lift2 by the West entrance, the MRI power room) stood in gaps between the plates of two wings. | A corridor must reach well past a wall to open it; each entrance point belongs to the one wall nearest it; a gap of up to 2 units between two plates with a room standing in it counts as one building (`plateJoins` in `src/data/floors.js`; 3 on the live map; the plates themselves stay as drawn). G now has 20 openings and 21 doors. |
| 9 | Block name tags floated through every wall in the walking view; rooms the admin left as "unnamed", "not sure" or "empty" showed those words on door signs; the destination pin and its ring covered the guide on arrival; the destination beam filled the view up close; the founders' photo board vanished as the camera passed (it hangs over the walking line in the entrance hall). | Tags only in the campus overview; placeholder names get no sign or label (the rooms stay); at eye level the ring lies on the floor behind things and the pin floats above head height and shrinks away as you arrive; the beam fades near the camera; the camera ducks under the photo board like a door head, so it stays in view. |
| 10 | Every inside/outside change rebuilt the whole campus ground (an unused parameter in its memo), and the camera's collision walls switched sets, so in a wrong state it could sit on the wrong side of a wall. | The ground no longer rebuilds; the camera always tests both faces of the outer walls. |

Checked: 28/28 tests (new: wing joins, doors and glass on the live map, doors centred on three routes, camera
through the doors and not through the glass, parked vehicles); `npm run build`; screenshots desktop and phone
(`shots/glass`, `shots/glass-high`); offline test 11/11; `?look=standard` and `?look=realistic` still render.
High tier on the live map (SwiftShader, for comparison only): walking 196 to 210 draw calls and about 744,000
triangles (was about 176 and 399,000 inside: the shell, its windows, the trees and the parked cars are now drawn
while walking); campus view 106 calls, about 910,000 triangles (the parked cars). Not tested on a real phone.

## Update, 20 Dec: reception and billing counters, doors on every room, camera, admin add-ons, GitHub Pages

Asked for: the reception and billing counter were empty (make them like the realistic look); the billing
counters as proper rooms with a realistic front instead of a door; a door on every room (the Restricted Room
had none); the camera going below the ground; every admin edit and add-on checked in 3D; the database
connection for all NaviSpace PSG repos; then the repo hosted on GitHub itself.

| # | Found | Fix |
|---|---|---|
| 1 | Reception and billing were bare in the cinematic look: its furniture pass skipped them. | The reception desk model (RECEPTION wall, monitors, fluted counter) on High, the box desk on Low, and the billing counters' monitors and chairs, without staff figures (the brief: one guide only). |
| 2 | Billing Counters was one open room. | Each counter is a room: walls on three sides, and on the hall's door side a plinth, fluted panel, rust top, glass with mullions, lintel and name sign. The hall is split where a corridor runs through it, so the passage the routes use stays open. |
| 3 | Staff and service rooms (Restricted Room, Power Room, stores) were drawn as low blocks with no door. | Walled rooms with a door and sign like any other room; nobody is routed there (no route goes in, the door is drawn). |
| 4 | The camera could be dragged under the floor while walking (the walk controls allowed looking from below). | Held at least 0.24 units (60 cm) above the floor in every view but first person. Dragging up and down hard, zoomed in and out, the camera stayed 0.4 or more above the floor. |
| 5 | Climbing a staircase, the camera rose with the guide through the ceiling: the ceiling and upper walls vanished and the outside showed over the walls (seen with an admin-made upper floor). | The camera stays under the ceiling; the ceiling opens over each staircase into a short shaft, so the guide climbs into a stairwell. |
| 6 | The lift display counted through other blocks' floors (G → B1 → D1) and showed every floor's button. | Only the floors that lift serves; the 3D lift exit shot is at eye level (the app still shows the top plan after a lift, as before). |
| 7 | An admin event on the map: starting a walk or changing floor threw a React removeChild error. | Event pins stay mounted and are hidden instead. |
| 8 | A new admin balcony (`{open: "S"}` until a side is ticked) got its gallery ceiling on all four sides. | The 3D reads the same sides the admin shows. |
| 9 | The arch's "Second line" in the admin no longer showed (last round's MAIN ENTRANCE replaced it); its letters were stretched about 2.7 times wide. | PSG HOSPITALS / the second line / MAIN ENTRANCE, on a sign drawn in its own proportions. |

Admin check: a copy of the live map with a new D Block (two floors) holding one of each thing the admin can add
(rooms of every preset, a billing counter, a store, stairs and a lift to the upper floor, corridor, ramp, main,
entry-only and exit doors, QR point, photo frame, wall, balcony, road, parking, gate, garden, an event) was served
from a local stand-in for the database and walked through in 3D. Everything shows; the fixes above came from it.
Nothing was written to the live database. Supabase: the app (`.env`) and the admin (`public/admin/config.js`) in
this repo and in navispace-psg use the same project and its active publishable key; the map tables are readable
by anyone and writable only by signed-in admins (row-level security); the bundled snapshot matches the live rooms.

GitHub Pages: `.github/workflows/pages.yml` builds `cinematic-game` for the repository's folder (`BASE`) on each
push and replaces the `gh-pages` branch, which Pages serves. The manifest, the offline fallback and the admin's
photos follow the folder (photos are saved as `/assets/...` site paths). main and the Netlify sites are untouched.

Checked: 32/32 tests (new: balcony sides, staff-room doors, billing counter rooms, stairwell opening);
`npm run build`; screenshots desktop and phone (`shots/room-doors`, High tier); offline test 11/11;
`?look=standard` and `?look=realistic` still render; the Pages build served under its folder loads with no failed
requests. Not tested on a real phone.

## Update, 20 Dec (morning): loading screen, indoor/outdoor switch, phone gestures, walking camera

| Asked for | Done |
|---|---|
| A loading animation with our logo and PSG's, only until the map opens | `index.html` draws it before any script loads: a route draws itself through a small floor plan to a destination pin, under the NaviSpace mark and name and "PSG Hospitals, Coimbatore", with the real loading stage and a thin progress line. `src/splash.js` closes it when the 3D map is on screen (`ReadySignal` in Scene: a few frames drawn and, on High, the model files in; never later than 9 s after the map starts, 20 s overall), after at least 1.3 s. It closes as a circle into the pin while the opening camera sweep comes down onto the campus. Reduced motion: no drawing, a plain fade. `?perf` and `?nosplash` skip it (all the test scripts use `?perf`). The PSG side is the name in type: the hospital's official logo file is needed to put the logo itself there (see the comment in `index.html`). |
| An outdoor option when indoors | An Indoor / Outdoor switch at the bottom centre of the map while browsing, on a phone and a desktop (it replaces the "Indoor map" button). |
| The phone's outdoor view not clear, in the middle | The phone frames the campus in the middle of the map (the old top inset pushed it down), a little more from above (46°) and with a wider lens (44°), so all three blocks are in view. |
| Easy turning and moving on a phone | Two fingers: a twist turns from about 7° and the map then follows the fingers one to one; a pinch zooms; the map moves with the fingers while pinching or turning; both fingers sliding sideways move the map; sliding up or down still tilts. One finger still moves the map. Turn left, turn right and reset buttons on the phone. Tested with touch events: a 20° twist turned the map 20°, a pinch out zoomed from 216 to 123, a 90 px two-finger slide moved it 11 units. |
| No overlaps while walking; the camera not going close to the guide | The camera stays at least 1.15 units (about 3 m) behind the guide and above his shoulders, and cannot be dragged round to look from below. When walls push it in, it rises and looks down over him instead of pressing into his back. On a desktop the picture is lifted a little and the walking card sits right of centre, so the guide walks in the middle, clear of the card, the radar and the objective. The founders' board hung over the entrance-hall walking line (about 1.7 m up, lower than the guide's head) fades as he walks under it, instead of the camera ducking under it. |

Checked: 32/32 tests; both builds; screenshots desktop and phone (`shots/loading-gestures`, High tier); offline test 11/11;
`?look=standard` and `?look=realistic` still render; the loading screen filmed frame by frame on a desktop and a phone.
Not tested on a real phone (touch was tested with synthetic events in a desktop browser).

## Update, 21 Dec: simpler app, new walk, a camera that stays with the guide

| Asked for | What was done |
|---|---|
| Change the man's walk | New relaxed Walk clip in `tools/character/make_hero.py`: measured level-walking joint curves, hips and shoulders turning against each other (they used to turn the wrong way for the step), a narrower stance, loose arms, and the hips solved per frame so the standing foot is on the floor. Natural pace 1.18 m/s; the guide walks at 1.25 m/s, and his steps are capped at twice that rate at high speeds. |
| Camera must not enter rooms, lifts or objects when turned | The old drag was OrbitControls with no wall test. `src/three/cinematic/followCam.js` now places the camera on every frame, dragging included: room walls and closed doors, outer walls, lifts, stairs, tall counters, the shrine, pillars, gates, the gallery beam and the photo board. Turned away from straight behind, it comes in to about 1.7 m. With no room behind him it rises and looks down over him. While walking it drifts back behind him 2.5 s after the last touch. Dragging the guide along the route is off in this look (it fought with turning). |
| Ceiling a little higher, man the same size | 3.0 m to 3.6 m (`CEIL_H`). The gallery, facades (3.75 m storeys) and entrance glass follow it. The entrance hall's ceiling now covers the gallery too (the sky showed there). |
| Photo must not touch the man | The founders' board hangs at least 2.9 m up (`boardZ`), whatever lower height the admin has set. |
| Start and end picked: top view, 5 s, then walk (3 s until 21 Dec) | `App.jsx` (`countdown`). It waits while the search or a room page is open. The change of view is a short fade. |
| Eye = top view; X; hide / show; reset only at the end | `MobileNavigationCard.jsx`, `MobileRouteSheet.jsx`. "Walk again" appears once he has reached the destination. |
| "Glad to guide you", 3 s, no Done | `ArrivalCard.jsx`. Afterwards the destination becomes the start point, as that is where you are. |
| Menu = Indoor / Outdoor only | Light theme, room colours and 3D detail are gone: always dark, by department, High. "Classic / By department" had no effect on the map before; the department colours now show on the floors and wall tops in the top view. |
| High only | `tier.js`. No more automatic drop to Low or Plan. A device under 24 fps gets fewer pixels, in steps (`SharpnessGovernor.jsx`). `?tier=low|plan` still work for tests. |
| + / − tilt, no rotate buttons | `AngleControl.jsx`. |
| Follow view, Tour, Top view | With no route the man stands at the start point, facing the way in. Tour sets off by itself. |
| Clean From / To search, no Search tab | One `PlacePicker.jsx` for phone and desktop; `MobileSearch` and `HospitalSearch` are removed. Tabs: Map, Events. |
| PSG logo, smaller header and footer | `public/brand/psg-logo.webp` (from the hospital's file) in the header and on the loading screen. |
| Small map: one of rooms / walkways light | Light walkways, dark rooms. |

Checked: 35 tests (new: the camera over live routes, 12 directions and 3 tilts at each step: never through a wall,
in a room or a lift, or inside the guide); rays from the guide to the camera through the real 3D scene on 13 routes;
a scripted walk through the whole flow on a phone and a desktop size; a lift journey on a temporary map copy with an
upstairs room; 11 offline checks; `?look=realistic` and `?look=standard`. **Not tested: real phones.** High only is the
thing to watch there.


## Update, 21 Dec later: cartoon hero, flat indoor top view, local copy first, new loading screen

| Asked for | What was done |
|---|---|
| Use the cartoon hero for walking | `tools/character/make_navi.py` + `navi_anim.py` build Navi from the client's picture: white suit with navy panels and glowing lines, red shield with a white cross, belt with an N buckle, gauntlets, boots, headphones with glowing rings, a blue collar and cape. After the first review ("not fresh, hair bad"): smooth even skin, a clear smile, **sunglasses** ("coolers"), **short neat hair**, and the cape sewn under the collar so the back (what you see while walking) is clean. 1.64 m, 41k triangles, 527 KB, Walk and Idle (the cape sways and keeps clear of the legs). The old man (`hero.glb`, `make_hero.py`) is removed. |
| Top view like the previous build | Only the **indoor** top view: a flat plan (plain plates, white corridors, rooms in light department colours, names on the rooms), flat light, no shadows, no post-processing, no trees, lamps or cars, and the light box furniture. About 44k triangles instead of 107k. The campus (outdoor) top view stays full 3D. Switch: `PLAIN` in `realistic/surfaces.js`, set by `CineEnvironment` (`plan`); `planTop` in `Scene.jsx`. |
| Run from the local copy, fast | Map data: the phone's saved copy opens after one small check (map version + current events, 1.5 s limit). Same version: nothing else downloads. New version: downloaded once and saved. No answer in time or offline: the saved copy. App files: the service worker copy; a new release is used from the next open (or at once with one reload if it arrives while the loading screen is up). The offline download is smaller (no other-alphabet fonts, no files used only by the old looks). |
| No blurry 3D | The resolution governor no longer counts loading, shader compiling and the opening sweep, needs two slow 4-second windows in a row, and never goes below 0.75 of full sharpness (was 0.42). |
| Drag the guide while walking | Turned back on in the cinematic look (`scrubPath` in `App.jsx`): press on him and drag along the route; a drag anywhere else still turns the camera. |
| No + / − while walking | `AngleControl` hidden while a route is being walked (desktop and phone). |
| Loading screen | TEFNO Tech seal and name on top, NaviSpace under it, "Loading hospital map" as text only; PSG Hospitals small at the bottom. Fades out when the map is on screen. Seal: `public/brand/tefno-seal.webp` (from the TEFNO website's logo). |

Checked: 35 tests; 13 offline checks (new: reopening online with the same map downloads only the version check);
dragging the guide forward and back with a mouse and with touch; desktop and phone screenshots of the walk, the
indoor and outdoor top views and the loading screen; `?look=standard` and `?look=realistic`. **Not tested: real phones**
(frame rate, sharpness, the hero's look on a small screen) and a real new map published from the admin.

## Update, 21 Dec evening: Dr Panda, medium indoor top view

| Asked for | What was done |
|---|---|
| Keep the current version | Branch `backup/cartoon-hero-21dec` (commit b38a79d, the cartoon hero). A new repository could not be created from the build session (GitHub refuses it there); the owner can create an empty one and push this branch to it. |
| Panda doctor guide, same size | `tools/character/make_panda.py` builds Dr Panda in code, toy style: round head, painted eye patches, glossy eyes, blush, black ears, paws and feet with pads; white coat (open collar, lapels, buttons, pockets, back belt) over blue scrubs, stethoscope, pen, red-cross badge. 1.64 m to the ears, 46k triangles, 310 KB, Walk (a small waddle, feet solved onto the floor; standing foot 0.78 m/s, `WALK_CLIP_MPS`) and Idle. The cartoon hero (`navi.glb`, `make_navi.py`, `navi_anim.py`) is removed. |
| Top view: medium 3D, not flat | The flat plan of the previous update is undone (normal shading, shadows, post-processing, grass). The indoor top view keeps the light box furniture and leaves out trees, lamps and cars (`planTop` in `Scene.jsx`). |
| Walking view as high as before | Compared the same walk in this and the previous two versions: the same picture. No change made. |

Checked: 35 tests, builds, desktop and phone screenshots of the walk, the standing guide and the top view.
**Not tested: real phones.**

## Update, 21 Dec morning: sharper follow view, "Follow me", indoor ramp

| Asked for | What was done |
|---|---|
| High-quality 3D in the follow view (walking and standing) | The game look always draws at full sharpness (`SharpnessGovernor` now runs only in `?look=realistic`); phones get real 4x multisample anti-aliasing like desktops (was SMAA only); floor textures use 16x anisotropic filtering (the GPU caps it). Costs frame rate on slow phones. |
| "Follow me" above the panda, like Brookefields | The bubble shows above him while he walks a route (`quiet` in `Scene.jsx`); hidden while he stands. |
| No icons in the Indoor / Outdoor switch | `HospitalMenu.jsx`: text only. |
| The ramp is inside the building: ceiling, no gates or arches, just a ramp | A ramp that touches two floor plates (the A block ramp between the spine and the lab link) is added to the building's footprint (`plateJoins`, `ramp: true`, in `floors.js`): ceiling, walls, indoor light, no glass doors at its ends. The entrance gate standing on it ("Ramp Entrance") is not drawn (`onIndoorRamp`). Indoors the ramp has low handrails on posts instead of tall side rails, and no "RAMP" floor lettering. The two outdoor ramps are unchanged. Game look only. |

Checked: 36 tests (new: the indoor ramp); 13 offline checks; desktop and phone screenshots of the ramp walk, the bubble
and the menu; `?look=standard`. **Not tested: real phones** (the frame rate cost of full sharpness + anti-aliasing above all).

## Update, 21 Dec, later morning: no wall gaps, LED ceilings, sharper doors, top-view small map

| Asked for | What was done |
|---|---|
| Little gaps at wall edges showing outside | Each room's walls stand 0.05 inside its outline, so rooms drawn side by side left a 25 cm crack (more where the admin's rooms do not touch), and rooms drawn against the outer wall left a strip. `slits()` in `cinematic/Interior.jsx` closes every such crack up to 0.6 units (1.5 m) with wall from floor to ceiling, in the same wall finish: 122 on the ground floor. A crack a walking line runs through, or that a room's door opens into, stays open. Found by painting the outside magenta in a test build and walking five routes. |
| Lights and doors not sharp / not realistic | Ceiling: square LED panels (about 60 cm) in a thin aluminium frame instead of small round downlights that bloomed into a blur. Indoor light: a little more key light, less flat fill. Doors: the wood texture is drawn at twice the resolution, deeper wood colour, crisp panel mouldings, 16x filtering. |
| Remove "Follow me" | Removed again (only shown in the older looks). |
| Small map like the top view, closer | `MiniMap.jsx` (game look): beige floor, white walkways, rooms in their department colours (lightened) with outlines, magenta route; zoomed to about 13 m from the centre to the edge (was about 22 m). |
| Arrival note on top | `body.cine .arrival` sits at the top of the map, clear of the guide. |

Checked: 36 tests, 13 offline checks, builds, desktop and phone screenshots of walks, the arrival note and the small map;
`?look=standard`. **Not tested: real phones.**

## Update, 21 Dec, late morning: no small map, "Follow me", crisp destination, loading screen

| Asked for | What was done |
|---|---|
| Remove the small map while walking | Not shown in the game look (`miniMap` in `App.jsx`; the older looks keep it). |
| "Follow me" tag | Back above the panda while he walks (`quiet` in `Scene.jsx`), a little lower (0.78). |
| Destination: red glare, not clear | While walking, the destination is a crisp target on the floor (red ring, white inside, red centre, unlit) instead of a translucent red disc; the red light column (`DestBeam`) is left out at eye level; the rooms layer no longer adds its own big red disc at the door, and the room's red tint is fainter (0.12). Top view unchanged. |
| Loading screen | PSG Hospitals logo and name on top; "Indoor maps developed by [TEFNO seal] TEFNO TECH" on one line; NaviSpace below; "Loading hospital map". |

Checked: 36 tests, 13 offline checks, builds, desktop and phone screenshots. **Not tested: real phones.**

## Update, 21 Dec, before noon: loading screen in the client's design

The loading screen follows the client's mock-up (PSG_Hospitals_3D_Map_Loading_Screen.png): PSG Hospitals with
"Coimbatore" on top, the hospital building with the glowing pin, "Loading your PSG hospital 3D indoor Map", a blue
progress bar (it fills while the map loads and completes before the fade), "Powered by NaviSpace | TEFNO Tech", glowing
arcs in the corners. The logos are the real ones: the PSG Hospitals logo (`public/brand/psg-logo.webp`) and the TEFNO
seal (`public/brand/tefno-seal.webp`). The building picture (`public/brand/loading-hospital.webp`, 38 KB) is cropped
from the mock-up, with its made-up logos on the facade replaced by the real PSG logo. Markup and styles in `index.html`,
behaviour in `src/splash.js` (an empty note line under the bar shows only a real problem).

## Update, 21 Dec, noon: lighter loading screen, opening outside, zoom in to go inside, floor picker, Map resets

| Asked for | What was done |
|---|---|
| Loading screen: smaller header, no lines, normal text | Header 46 px logo, 19 px name; the glowing arcs and the lines beside "3D indoor Map" are gone, and so is the glowing route line in the building picture (painted out; the pin stays); text 16 / 24 / 16 px, a thinner bar, smaller footer. |
| A refresh opens outside at A Block's main entrance | It did open there, but the "zoomed in on a building" check fired by itself 2.5 s later (the opening camera is already close) and took the view inside at the Emergency Entrance. `ZoomIndoor` (Scene.jsx) now waits for the visitor's own zoom or drag (the controls' start event). |
| Zooming in from outside shows an empty building: go inside | The check now counts a point on or within 4 units of a building's floor plates (the forecourt in front of an entrance used to miss) and fires within 24 units (was 16). It goes in at that building's main entrance (the nearest block). |
| Floor picker by block with + | `FloorPicker` (FloorBar.jsx): a button "A · Ground floor"; the list shows each block (letter badge, name, "n floors", a + at the edge); + opens its floors (Ground floor is shared by all blocks). Upper floors show their block ("C · 2nd floor"). |
| Tapping Map again: the opening view | `resetToOpening()` (App.jsx), used by the Map tab buttons only (`onTab`): ends a route, closes pages and tours, start back at the default entrance, outside, camera re-framed. |

Checked: 36 tests, 13 offline checks, builds; on desktop (wheel) and phone (pinch) sizes: opens outside, zooming in goes
inside, the picker picks C · 2nd floor, Map again returns outside. **Not tested: real phones.**

## Update, 21 Dec, afternoon: block's ground floor goes to that block, spinner on a pick, no tiles in search

| Asked for | What was done |
|---|---|
| "B · Ground floor" stayed in A Block (same for C) | The ground floor is one map shared by all blocks, so picking it only set the floor. `pickFloor` (App.jsx) now also moves you to that block's main entrance (`blockEntry`; not while a destination is set). The picker's label follows the block you are in (`block` prop from the start's position, `blockNear`). Checked twice: B → (67,-15) "Main Entrance (B Block)", C → (-42,38) "Main Entrance (C Block)", A → back to the portico. |
| At B and C the panda faced out through the door | `faceIn` (utils/roam.js) took the longest straight path, which ran out of the door or along the outer wall. Only the run at least 0.6 inside the floor plates counts now; with none, face the middle of the block. A is unchanged (90°); B 0° down the inside corridor; C 76° into the block. |
| A pick takes a few seconds with no sign it landed | The tapped search row (and the quick tile on the desktop panel) shows a spinner, painted first: the work starts two frames later. Checked: the spinner is in the first frame after the tap. |
| Remove the 8 boxes under the search filters | `HomeTiles` taken out of `PlacePicker` (still on the desktop panel's home, as before). |

Checked: 36 tests, 13 offline checks, builds; desktop and phone sizes. **Not tested: real phones** (the wait itself depends on the phone).
