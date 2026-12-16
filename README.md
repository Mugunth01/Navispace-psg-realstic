# NaviSpace PSG — indoor navigation demo for PSG Super Speciality Hospital (Ground Floor)

3D wayfinding for the PSG hospital ground floor, built on the NaviSpace map engine: FROM / TO route card,
panda "follow me" guide, Standard · Street · Top views, shortest route always. No appointment booking.

## What's in the box
| Path | What it is |
|---|---|
| `src/` | Visitor app (React + react-three-fiber) |
| `src/three/HospitalRooms.jsx` | Rooms merged into a few meshes, label atlas, furniture (waiting chairs, counters with staff and queues) |
| `src/three/Outdoor.jsx` | Building plates, porticos, driveway, ramp, courtyards, lawns, event pins |
| `src/components/hospital/EventsPanel.jsx` | Events tab (camps, blood donation …): "Happening now" and "Coming up" |
| `public/admin/` | Admin: map block editor and events |
| `scripts/psg_trace.py` | Traced ground floor (from the CAD plan + the on-site signage photo) → `src/data/hospitalSeed.json` and `supabase/hospital_seed.sql` (`npm run trace`) |
| `supabase/psg_schema.sql` | Tables, RLS (public read, admin write via `is_admin()`) |
| `src/__tests__/hospitalRouting.test.js` | Every start point × every block must route |
| `src/__tests__/pathAudit.test.js` | No route passes through a walled room, a garden, or off the floor |
| `src/__tests__/aisle.test.js` | No route runs over a chair / counter (aisles are kept through waiting halls) |

## Run
```bash
npm install
npm run dev        # http://localhost:5173   admin: /admin/
npm test
npm run build      # → dist/
```

## Supabase
Project `navispace-psg` (ap-south-1). The app reads `nav_settings, nav_floors, nav_rooms, nav_walkways,
nav_start_points, nav_outdoor, nav_events` over REST with the publishable key.
Env vars (Netlify → Site settings → Environment variables, and `.env` locally):
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. The admin reads `public/admin/config.js`.

**Admin login:** create the user in Supabase → Authentication → Users → Add user (Auto confirm), and keep
its email in the `admins` table. Set Authentication → URL configuration → Site URL to the Netlify URL.

## Admin
- **Map blocks:** click a block (or search the list) → rename its label, change category, door side, search words.
  Drag to move; drag the corner / edge handles to crop or resize. **+ New block** asks for label, category,
  length × breadth in metres and drops it in the middle of the view to drag into place (its door faces the
  nearest corridor). Delete asks twice. Corridors (the routing network) and entrance / QR points are edited the
  same way. Nothing is live until **Save**.
- **Events:** name, type (camp, blood donation, vaccination, awareness, screening, other), block, start and end,
  details, show / hide. Live events show a pulsing pin on the block and in the Events tab; they disappear when they end.

- **Entrance of a block:** select a block and drag the round blue handle along its edge (side + position are
  saved as door_side / door_pos; the visitor map draws the wooden door there).
- **Photo points:** + Photo point (Map blocks) → upload a photo (shrunk to 1600 px, stored in the public
  `nav-photos` bucket), give it a title and a style (on a stand / on the wall / shrine with gold frame), drag it to
  the spot and turn it to face the corridor, Save. Needs `supabase/photo_points.sql` applied once.
- **QR codes:** + New QR code → pick the block the poster will be pasted next to → Generate. The QR point is placed
  on the corridor in front of that block's door. Download the poster (PNG) or print it (A5). Scanning opens the map
  with *You are here* at that spot, zoomed in on it.

## Blocks, floors and routes between floors
Ground floor `G` is the whole site (every block's ground floor); a block's upper floors are `<letter><level>` (e.g. `B1`).
Schema: `supabase/blocks_floors.sql` (tables `nav_blocks`, `nav_floors.block_id`, entrance `direction` / `is_main` /
`photo_url`, exit kind, ramp walkways) — apply once after `psg_schema.sql`.
- Admin levels: the **Site plan** (blocks, roads, parking, gates, gardens, site boundary) and,
  after **Edit block →** (or double-click), the inside of one block on one of its floors (rooms, lifts, stairs, restrooms,
  walking paths, ramps, entrances, exits, QR / photo points). Anything not editable at the current level is faded.
  Roads are centre lines with joints: drag a joint to bend (drawn as a smooth curve), drag a + to add one,
  double-click a joint to remove it. Lifts show one box per car with the letter visitors see.
- Naming: a **block** is a building (today the whole map is A Block); everything inside it is a **room** (nav_rooms).
- **+ New block** (admin): letter, name, floors above ground and built-up area (sq ft / cents / m²) → a square outline
  on the Ground plan (drag its edges to the real shape; the area is shown) plus a blank sheet per floor. Drag the outline to its real spot (everything on the block's floors moves with it).
- **+ Floor** adds a floor on top of the block you are viewing; its lifts and stairs are copied up and linked.
- **+ Add ▾** → Room, Lift, Staircase, Restroom, Waiting area (lifts / stairs can be linked on every floor of the block), Ramp,
  Walking path (drag to draw), Entrance (In & Out / In only / Out only, ★ main), Fire / emergency exit, QR point,
  Photo point; outside: Road, Parking, Gate, Garden, Site boundary (drag its edges out to
  extend the campus — the ring road follows). Lift doors face the room's door side. Every item can be selected and deleted: click again on the same spot to pick the item underneath, or pick it from the
  block's lists (rooms, walking paths & ramps, entrances & points). Room names must be unique on a floor of a block;
  entrance / exit names carry their block, e.g. “Main Entrance (B Block)” (added on save if missing); each block needs a
  ★ main entrance before saving. Entrance / exit photos are cropped to 16 : 9 in the browser and shown to visitors
  when they tap the gate or arrive there.
- Routes between floors take the nearest **linked lift or staircase** (lifts win unless the stairs save ≥ 10 m);
  between upper floors of two blocks they go down to the ground floor, across, and up the other block.
- **Placement tray:** everything added with **+ Add** (rooms, lifts, stalls, entrances, ramps, images, parking,
  arches, roads…) first appears in the tray at the top-left of the plan; drag it onto the plan (or ⊕ drops it in the
  middle of the view), then crop it. Block items can only be dropped inside the block being edited.
- **Inside a block:** Staircase (drawn as two flights with a half landing and steel rails), Stall / counter (booth with
  a dark-brown frame, glass top and counter shelf, like the pharmacy Return Counter), Wall (drag to draw; 30 cm thick,
  length and thickness editable), Balcony / upper gallery (steel railing with glass PSG panels at first-floor height),
  Photo / image objects — Selva Ganapathi shrine (round glass cabinet) and the PSG founders' busts (high above a
  doorway) are ready-made; any photo can be uploaded.
- **Outside:** Parking area — size by length × breadth, cents or sq ft, and the number of cars, bikes, scooters and
  ambulances; they are spread over the area in rows (crop the area and they re-fill). Entrance arch (name and second
  line editable). Entrances and exits are drawn as glass porticos (canopy on pillars, lit name fascia, sliding doors).
- **Backups** (header → Backups): every Save stores the whole layout as the next numbered backup; *Backups to keep*
  (default 1, 0 = off) keeps only the newest. *Load into map* opens a backup for checking (Save makes it live);
  *Go live* restores it at once. Schema: `supabase/objects_backups.sql`.
- **Between blocks people walk on the roads.** A road's centre line (and any path drawn outside the blocks, which is
  drawn as road) joins the ground-floor route network; each entrance links to its corridor and the nearest road
  (within 40 m). While the panda walks outside the blocks the map switches to the outdoor view by itself.
  Ramps (walking paths of type Ramp) are drawn as sloped decks with rails.

## Ground floor sources
Rooms come from the CAD file; lifts, stairs, rest rooms, the west-entrance lifts, emergency exits and visitor names
(Gift Shop, HOD Pharmacy, Pharmacy Billing, MCR, Manager Security, Blood Collection Lab) from the two wall maps
on site (yellow "LEVEL-1" visitor map = the CAD plan turned 180°, and the green emergency egress plan).

## Outdoor view
**Indoor / Outdoor** toggle (top-left of the map). Outdoor shows the campus from outside (`src/three/Exterior.jsx`):
the floor plates extruded to 4 storeys (tan brick, punched windows), the main block in silver cladding with ribbon
windows and the hospital-name sign, single-storey link corridors, rooftop plant / tanks / solar, trees round the site.
It is an impression from the aerial photo, not surveyed: storey counts and roof details are illustrative.

## Links
`/?to=<block code>` opens a route to a block, `/?at=<start code>` sets the start (QR posters).

## Scale
1 map unit = 2.5 m. 156 blocks, 27 corridors, 6 entrances, outdoor features from the egress plan.
Blocks added from the signage photo (lab block, blood bank, psychiatry wing) are at approximate positions —
correct them in the admin.
