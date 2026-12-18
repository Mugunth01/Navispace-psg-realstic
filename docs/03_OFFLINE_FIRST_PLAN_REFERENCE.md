# NaviSpace: Offline-First 3D Indoor Navigation

## Detailed Architecture, Build Plan, and Implementation Brief for Claude

**Project:** NaviSpace -- PSG Hospital Ground-Floor Pilot\
**Product direction:** Browser-based, install-optional Progressive Web
App (PWA), realistic third-person game-style navigation\
**Core principle:** Download the venue package once, cache it locally,
and run map rendering, route calculation, and guidance on the visitor's
device---even when the network is unavailable.

------------------------------------------------------------------------

# 1. Product vision

Build NaviSpace as a zero-download-from-an-app-store indoor navigation
experience that opens from a QR code in a mobile browser.

On the first visit, the user scans a venue QR code. NaviSpace opens,
identifies the venue and map package, downloads the required assets,
verifies them, and stores them locally. Once the package is ready, the
visitor can search for a destination and navigate through a 3D hospital
environment.

The 3D experience should feel like a modern third-person video game:

-   A lightweight human guide character moves through the hospital.
-   A smooth follow-camera tracks the character from behind.
-   A visible route line and directional markers guide the visitor.
-   Corridors, rooms, entrances, doors, reception areas, lifts, and
    stairs are represented in the 3D model.
-   Floor transitions are clearly communicated.
-   The interface remains simple and usable on a phone.

The virtual character is a visual guide, not proof of the visitor's
physical position. The product must distinguish **route preview** from
**live guidance**.

## 1.1 Main product requirements

1.  Mobile-first web experience; no app-store installation required.
2.  First-time venue package download with clear progress and size
    estimate.
3.  Reuse cached assets on subsequent visits.
4.  Offline application shell and offline navigation after successful
    package download.
5.  Local destination search and A\* route calculation.
6.  Third-person character, camera, and route visualization.
7.  QR anchors to establish known physical positions.
8.  Multi-floor-ready architecture, initially piloting one ground floor.
9.  Safe package updates with versioning, integrity checks, and rollback
    behavior.
10. Graceful 2D fallback for unsupported or low-performance devices.

------------------------------------------------------------------------

# 2. Scope and non-goals for the first pilot

## 2.1 Phase-one scope: PSG Hospital ground floor

Build a complete vertical slice for one floor:

-   One accurate ground-floor 3D model.
-   Entrance and selected destinations.
-   Walkable navigation graph.
-   QR anchors at agreed locations.
-   Destination search.
-   A\* routing.
-   Third-person guide character.
-   Follow camera.
-   Route line and turn cues.
-   Download-once package.
-   Offline reload and navigation.
-   Basic analytics only when online and consent/venue policy permits.

## 2.2 Explicit non-goals for phase one

Do not initially build:

-   Full photorealistic simulation of every hospital asset.
-   Real-time GPS-style indoor tracking.
-   Continuous cloud streaming of the 3D world.
-   Multiplayer avatars or social features.
-   AI-generated 3D models at runtime.
-   Full hospital-wide multi-floor routing before the ground-floor pilot
    is validated.
-   A requirement for users to install the PWA to use the service.

The initial experience should prioritize correct geometry, clear routes,
fast loading, and reliable offline behavior over decorative detail.

------------------------------------------------------------------------

# 3. User journeys

## 3.1 First-time visitor

1.  Visitor scans the venue's entrance QR code.
2.  Browser opens a venue-specific NaviSpace URL.
3.  App shell loads.
4.  App checks whether the required venue package is present.
5.  If absent or outdated, show:
    -   Venue and floor name.
    -   Download size.
    -   Wi-Fi/mobile-data advisory if appropriate.
    -   Download progress.
    -   Cancel/retry controls.
6.  Download package assets in chunks/files.
7.  Verify each asset using manifest checksums.
8.  Store assets locally.
9.  Mark package as ready only after all required files are verified.
10. Ask the visitor to scan the physical entrance QR (or use the QR that
    opened the URL if it is also a location anchor).
11. Open destination search and navigation.

## 3.2 Returning visitor

1.  Visitor scans the same QR code.
2.  App shell opens.
3.  App checks local package version.
4.  If valid and current, skip full download.
5.  Load the local 3D model and navigation data.
6.  Start quickly, with an unobtrusive update notice if a newer package
    is available.

## 3.3 Offline visitor

1.  Visitor opens NaviSpace after the package has been downloaded.
2.  Service worker serves the app shell.
3.  IndexedDB/Cache Storage provide the venue package.
4.  Destination search, route calculation, 3D rendering, and route
    preview work locally.
5.  QR scanning can still work if the camera permission and browser
    support are available; the QR mapping data must already be cached.
6.  If the user cannot scan or no known anchor is available, show a
    clear prompt to select/scan a known starting point. Do not pretend
    to know their position.

## 3.4 Route preview vs live guidance

**Route preview:** The guide character automatically traverses the
planned route as a demonstration. It is not synchronized to the
visitor's physical movement.

**Live guidance:** The visitor's position is updated from QR scans and
optional sensor-based dead reckoning. The character reflects the best
available estimated position. Show confidence/last-confirmed state and
request another QR scan when drift is likely.

Never silently present route-preview animation as live tracking.

------------------------------------------------------------------------

# 4. Recommended technology stack

Use the existing project's stack where it is stable. Before adding or
upgrading dependencies, inspect the current repository, lockfile, Node
version, build scripts, and existing Supabase integration.

  -----------------------------------------------------------------------
  Layer                   Recommended technology  Responsibility
  ----------------------- ----------------------- -----------------------
  Web app                 Existing React + Vite   App shell and UI

  PWA                     `vite-plugin-pwa` /     Service worker and
                          Workbox                 app-shell caching

  3D rendering            Three.js                Browser 3D renderer

  React 3D integration    React Three Fiber       Scene composition in
                                                  React

  3D helpers              Drei, selectively       GLTF loading, camera
                                                  helpers, controls

  3D authoring            Blender                 Clean venue model and
                                                  asset export

  Asset format            GLB/glTF                Portable 3D assets

  Geometry compression    Meshopt or Draco        Smaller geometry
                                                  downloads

  Texture compression     KTX2/Basis Universal    GPU-friendly texture
                                                  delivery

  Local structured data   IndexedDB, e.g. Dexie   Venue package metadata
                                                  and navigation data

  Static asset cache      Cache Storage           GLB, textures, fonts,
                                                  app assets

  Routing                 Existing A\*            Route calculation
                          implementation or a     
                          tested local module     

  Background computation  Web Worker, if          Large graph or
                          profiling justifies it  preprocessing tasks

  Backend                 Existing Supabase       Venue metadata, package
                          project                 manifest, destination
                                                  data

  Storage                 Existing Supabase       Versioned package files
                          Storage or current      
                          asset host              

  Hosting                 Existing hosting,       App shell and API entry
                          e.g. Netlify if already points
                          used                    

  Testing                 Vitest, Playwright,     Logic, offline, and
                          device testing          browser validation
  -----------------------------------------------------------------------

Do not introduce a second backend or migrate the existing database
without first inspecting the current NaviSpace PSG project.

------------------------------------------------------------------------

# 5. High-level system architecture

``` text
                         FIRST-TIME ONLINE VISIT
                                   |
                              Venue QR URL
                                   |
                           React + Vite PWA
                                   |
                         Venue/package resolver
                                   |
                         Fetch package manifest
                                   |
                         Download manager
                         /               \
                Cache Storage          IndexedDB
              GLB, textures,          manifest, nodes,
              static assets           edges, places,
                                      QR anchors, metadata
                         \               /
                          \             /
                           Local package
                                   |
                         OFFLINE NAVIGATION
                                   |
             +---------------------+---------------------+
             |                     |                     |
        3D rendering          Navigation engine      Position engine
      Three.js / R3F          A* / graph             QR / sensors
             |                     |                     |
       Hospital scene          Route coordinates     Current estimate
       Character               Turn instructions     Confidence state
       Follow camera            Floor transitions     Last QR anchor
             |                     |                     |
             +---------------------+---------------------+
                                   |
                          Mobile navigation UI
```

## 5.1 Separate the systems

Keep these responsibilities independent:

1.  **Venue package system:** downloads, verifies, stores, updates, and
    deletes venue assets.
2.  **3D presentation system:** renders the building, character, camera,
    route, and transitions.
3.  **Navigation system:** computes valid paths through the walkable
    graph.
4.  **Positioning system:** estimates where the visitor is.
5.  **UI system:** search, instructions, download state, floor
    selection, and accessibility.

The 3D scene must not own the routing logic. The routing engine must not
depend on Three.js objects. This separation is essential for testing and
future reuse.

------------------------------------------------------------------------

# 6. Offline-first PWA and package download architecture

This is the foundation of the product. Implement and test it before
building the complete game-like experience.

## 6.1 Understand the browser storage roles

Use the right storage for each type of data:

-   **Service Worker:** intercepts requests and serves the application
    shell while offline.
-   **Cache Storage:** caches versioned static files such as GLB models,
    textures, fonts, and app assets.
-   **IndexedDB:** stores structured venue data, package state, manifest
    metadata, destinations, navigation nodes, edges, and QR anchor
    records.
-   **Persistent storage request:** call `navigator.storage.persist()`
    where supported, but treat the result as best-effort. It is not a
    guarantee that data can never be removed.
-   **Storage estimate:** use `navigator.storage.estimate()` to check
    available quota and provide a useful warning.

Do not store large binary 3D files as base64 strings in localStorage. Do
not use localStorage for package storage.

## 6.2 Package layout

Use versioned, immutable package paths. Example:

``` text
venue-packages/
  psg-hospital/
    v1.0.0/
      manifest.json
      floors/
        ground-floor/
          model.glb
          thumbnail.webp
      characters/
        guide-character.glb
      navigation/
        nodes.json
        edges.json
        destinations.json
        qr-anchors.json
        floor-connections.json
      ui/
        venue-logo.webp
```

The exact package contents should be generated from the approved venue
data. Do not assume all files are required for every venue.

## 6.3 Example package manifest

Use a manifest similar to this. It is an illustrative schema; adapt it
to the current backend and package tooling.

``` json
{
  "schemaVersion": 1,
  "venueId": "psg-hospital",
  "venueName": "PSG Hospital",
  "packageVersion": "1.0.0",
  "publishedAt": "2026-12-19T00:00:00Z",
  "minimumAppVersion": "1.0.0",
  "defaultFloorId": "ground-floor",
  "assets": [
    {
      "id": "ground-floor-model",
      "path": "floors/ground-floor/model.glb",
      "type": "model",
      "required": true,
      "sizeBytes": 12000000,
      "sha256": "REPLACE_WITH_REAL_SHA256"
    },
    {
      "id": "navigation-nodes",
      "path": "navigation/nodes.json",
      "type": "data",
      "required": true,
      "sizeBytes": 25000,
      "sha256": "REPLACE_WITH_REAL_SHA256"
    }
  ]
}
```

Never ship placeholder checksums in a production manifest. Generate real
hashes during the package build/publish process.

## 6.4 Download manager requirements

Build a reusable package manager with these operations:

``` text
resolveVenue(venueId)
getInstalledPackage(venueId)
checkForUpdate(venueId)
estimateRequiredStorage(manifest)
downloadPackage(manifest)
verifyAsset(asset)
commitPackage(packageVersion)
getPackageStatus(venueId)
deleteOldPackage(venueId, version)
```

Download behavior:

1.  Fetch manifest while online.
2.  Validate schema and supported app version.
3.  Compare installed and remote package versions.
4.  Calculate required download size.
5.  Check available browser storage where possible.
6.  Download required assets with bounded concurrency (start with 2--4
    concurrent files; tune through testing).
7.  Show total progress and current file.
8.  Verify every file using SHA-256 Web Crypto.
9.  Save each completed file to a temporary version-specific cache.
10. Save structured JSON data in a temporary IndexedDB package record.
11. Commit the package as active only after all required assets are
    verified.
12. Keep the previous working version until the new version is fully
    committed.
13. Clean up incomplete temporary data on cancellation or failure.
14. Offer retry for failed files instead of restarting every successful
    download.

Avoid downloading hundreds of tiny files if they can be sensibly
combined. Avoid one enormous archive if it prevents resuming failed
assets or selective updates. Choose a package strategy based on measured
file count and size.

## 6.5 Progress and failure states

The UI must cover:

-   Not downloaded.
-   Checking package.
-   Preparing download.
-   Downloading (percentage and MB).
-   Verifying.
-   Ready offline.
-   Update available.
-   Insufficient storage.
-   Network interrupted.
-   Checksum mismatch.
-   Unsupported browser/storage.
-   Download cancelled.
-   Retry available.

Do not display "Offline ready" until all required assets are stored and
verified.

## 6.6 Service worker caching strategy

Use a Workbox/Vite PWA setup with deliberate caching rules:

-   App shell: precache the critical HTML, JS, CSS, icons, and offline
    fallback.
-   Versioned venue assets: cache-first after package verification,
    using immutable versioned URLs.
-   Manifest/API: network-first or explicit update check while online,
    with a cached last-known manifest as fallback.
-   Nonessential analytics: never block navigation; queue only if
    appropriate and permitted.
-   Do not cache authenticated/private responses indiscriminately.

The service worker is not the same thing as the venue package manager.
The package manager should control venue-package download, verification,
activation, and cleanup. The service worker provides reliable offline
app loading.

## 6.7 Offline acceptance tests

Test all of these on a real Android phone and at least one iPhone:

1.  First visit online: package downloads successfully.
2.  Close browser completely.
3.  Enable airplane mode.
4.  Reopen the same venue URL.
5.  Confirm app shell opens.
6.  Confirm 3D model loads from local storage.
7.  Search a destination.
8.  Calculate and preview a route.
9.  Reload the page while offline.
10. Confirm it still works.
11. Interrupt a download and verify retry behavior.
12. Publish a new package version and verify safe update/rollback.
13. Clear site data and verify the user sees a proper re-download state.
14. Test low-storage and browser-eviction scenarios.

Important limitation: a browser may evict site data, and private
browsing can have restricted persistence. Explain this honestly in the
UI and provide a redownload path.

------------------------------------------------------------------------

# 7. 3D hospital environment creation

## 7.1 Source data and geometry

Start with the latest approved PSG Hospital ground-floor source file.
Confirm its format and units before modeling:

-   DWG/DXF: inspect layers, units, dimensions, and coordinate origin.
-   PDF/image: use only as a reference after verifying scale and
    dimensions.
-   Existing 3D model: inspect geometry, materials, transforms, and
    export compatibility.

Do not guess corridor widths, room positions, or door locations. Confirm
critical dimensions against the hospital's approved plan or on-site
measurements.

## 7.2 Blender modeling workflow

1.  Import or reconstruct the floor plan at a known scale.
2.  Set a documented world origin and coordinate convention.
3.  Model walls, floors, doors, entrances, counters, and major
    landmarks.
4.  Use simple geometry for objects that do not affect navigation.
5.  Create separate logical objects/collections for floor, walls, doors,
    and landmarks.
6.  Keep the walkable floor surface clearly identifiable.
7.  Add collision/navigation geometry separately from decorative meshes.
8.  Use baked lighting where possible.
9.  Keep materials and texture atlases efficient.
10. Apply transforms and remove unused objects/materials.
11. Export GLB and validate in a browser viewer.

## 7.3 Coordinate-system contract

Define one coordinate contract and use it everywhere:

-   Blender export units: meters.
-   Three.js world up: Y.
-   Floor elevation: documented Y value.
-   Navigation data: use the same X/Z horizontal plane and Y floor
    elevation.
-   Character forward direction: define and document model forward axis.
-   QR anchors: store coordinates in the same venue coordinate system.

Add a coordinate conversion utility if the source plan uses a different
axis convention. Never scatter coordinate conversions throughout
components.

## 7.4 Modeling priority

Prioritize:

1.  Correct building outline.
2.  Correct corridor and wall positions.
3.  Correct doors and entrances.
4.  Correct destinations and landmarks.
5.  Correct lift/stair locations.
6.  Clear visual route visibility.
7.  Decorative realism.

The model should be architecturally faithful before it is visually
elaborate. A beautiful but geometrically inaccurate hospital model is
unsafe and unsuitable for navigation.

## 7.5 Asset optimization

Use a repeatable asset pipeline:

-   GLB output.
-   Meshopt or Draco geometry compression; compare decode time and file
    size.
-   KTX2/Basis textures where supported.
-   Reuse materials and meshes.
-   Bake static lighting.
-   Reduce unnecessary polygons.
-   Use level of detail (LOD) only where it produces a measurable
    benefit.
-   Avoid huge 4K textures for small objects.
-   Separate floors into independently loadable assets.
-   Keep a low-detail fallback model for weak devices.

Measure actual download size, GPU memory, first render time, and frame
rate on target phones. Do not promise a fixed 20--50 MB package until
the real model is measured.

------------------------------------------------------------------------

# 8. Third-person character and camera

## 8.1 Character requirements

Use a licensed or original lightweight GLB character. Confirm
commercial-use rights for the chosen model and animations.

Minimum animations:

-   Idle.
-   Walk.
-   Turn/turn-in-place if available.
-   Optional short arrival/pointing animation.

For the pilot, avoid complex avatar customization. A neutral guide
character is sufficient.

## 8.2 Character controller

The character should follow a smoothed path derived from the route
points.

Controller responsibilities:

-   Read route waypoints.
-   Move at a controlled speed.
-   Orient toward the next waypoint.
-   Blend idle and walk animations.
-   Stop at turns or floor transitions where needed.
-   Never move through walls or inaccessible zones.
-   Pause or replan when live position updates indicate deviation.

Do not directly animate the character by changing arbitrary Three.js
positions in multiple React components. Create one controller/module
that owns movement state.

## 8.3 Camera behavior

Recommended initial third-person camera:

-   Behind and slightly above the character.
-   Smooth follow with damping.
-   Look-ahead toward the next route segment.
-   Adjustable distance for mobile screens.
-   Collision/obstruction handling so walls do not hide the character.
-   No abrupt camera snaps at corners.
-   Controlled transition at lifts and floor changes.

Test camera placement in narrow corridors. A fixed third-person camera
can easily clip through walls or show an unusable angle in tight spaces.
Provide a 2D/isometric fallback.

## 8.4 Route visualization

-   Draw the path slightly above the floor surface.
-   Use a visible but not distracting blue route.
-   Add directional arrows at intervals or at turns.
-   Highlight the next turn and destination.
-   Keep route geometry aligned with the navigation graph.
-   Avoid drawing through walls.
-   Rebuild the route line only when the route changes, not on every
    render frame.

------------------------------------------------------------------------

# 9. Navigation engine

## 9.1 Graph data model

Represent walkable space as a graph:

-   Node: a valid point in a corridor, junction, entrance, or
    destination.
-   Edge: a walkable connection between two nodes.
-   Edge attributes: distance, accessibility, direction restrictions,
    stairs/lift type, and any venue-specific restrictions.
-   Destination: a named place mapped to a node or a short connector
    path.
-   Floor: floor identifier and elevation.

Example node data:

``` json
{
  "id": "gf-node-001",
  "floorId": "ground-floor",
  "x": 2.4,
  "y": 0,
  "z": 6.8,
  "type": "corridor"
}
```

Example edge data:

``` json
{
  "id": "gf-edge-001",
  "from": "gf-node-001",
  "to": "gf-node-002",
  "distanceMeters": 4.2,
  "connectionType": "corridor",
  "accessible": true,
  "bidirectional": true
}
```

These are examples only. Build real coordinates and edges from the
approved floor plan.

## 9.2 A\* requirements

The A\* engine should:

1.  Find the closest valid graph node to the start anchor.
2.  Find the destination node.
3.  Apply edge constraints.
4.  Use a distance-based heuristic appropriate to the graph.
5.  Return ordered node IDs and world coordinates.
6.  Return floor changes and connection types.
7.  Return an understandable error if no valid route exists.

For a single floor, Euclidean distance in the horizontal plane is a
reasonable heuristic if edge costs are compatible and do not create an
overestimate. For multi-floor routing, use a graph with explicit
vertical connectors and a heuristic that remains admissible, or use
Dijkstra until a safe heuristic is established.

Do not mix meters, centimeters, Blender units, and arbitrary graph
weights.

## 9.3 Route smoothing

Do not blindly smooth a route through walls. Any path simplification
must preserve walkability.

For the pilot, first render the graph-derived path accurately. Add line
smoothing only after collision/walkable-area validation.

## 9.4 Turn instructions

Generate local instructions from route geometry:

-   Continue straight.
-   Turn left/right.
-   Reach junction.
-   Enter destination.
-   Approach lift/stairs.

Use angle thresholds tested against actual corridors. Avoid instructions
that change rapidly due to tiny coordinate noise.

------------------------------------------------------------------------

# 10. QR positioning and live guidance

## 10.1 QR anchor data

Each QR code should resolve to a stable anchor record:

``` json
{
  "id": "psg-gf-qr-entrance",
  "venueId": "psg-hospital",
  "floorId": "ground-floor",
  "nodeId": "gf-node-001",
  "x": 2.4,
  "y": 0,
  "z": 6.8,
  "label": "Main Entrance"
}
```

A QR URL can include a venue ID and anchor ID, or resolve to an anchor
through a server endpoint. The local package must contain the anchor
mapping for offline use after the package has been downloaded.

## 10.2 Positioning states

Maintain explicit positioning states:

-   `known`: recently confirmed by QR.
-   `estimated`: estimated from sensors since the last anchor.
-   `uncertain`: accumulated drift is too high.
-   `unknown`: no valid starting position.

Store: - Current floor. - Estimated world position. - Heading estimate
if available. - Last confirmed QR anchor. - Timestamp. -
Confidence/uncertainty indicator.

## 10.3 Sensor caveats

Device motion/orientation APIs vary by browser and device. Some require
permission, secure context, and a user gesture. Compass heading may be
unavailable or unreliable, especially indoors and near magnetic
interference.

Treat step detection and heading as optional best-effort estimation. Do
not make safety-critical claims about continuous tracking. Ask users to
scan another QR anchor at designated checkpoints to correct drift.

## 10.4 Re-routing

When a new QR scan establishes a different location:

1.  Update confirmed position.
2.  Recalculate A\* route.
3.  Replace the displayed route.
4.  Update character location.
5.  Provide a short explanation if the route changes.

Do not silently move the virtual character to a new position without a
clear transition.

------------------------------------------------------------------------

# 11. Multi-floor architecture

Although phase one is ground floor only, the data model should support
multiple floors.

Each floor should have:

-   Floor ID and display name.
-   Elevation.
-   Separate GLB model.
-   Separate navigation graph subset.
-   Destinations.
-   QR anchors.
-   Lift/stair connectors.

Represent lifts, stairs, and ramps as explicit graph edges or connector
nodes. A route can then move from one floor graph to another.

For a lift transition:

1.  Character reaches the lift waiting point.
2.  UI indicates the required lift.
3.  Character pauses.
4.  Floor model switches or the camera transitions.
5.  Character appears at the connected exit point.
6.  Route continues.

For a real visitor, the app must not imply that the visitor physically
used the lift simply because the preview animation did. In live mode,
confirm the floor using a QR scan or another reliable
floor-identification method.

------------------------------------------------------------------------

# 12. Suggested React project structure

Adapt this to the current repository rather than replacing its structure
wholesale.

``` text
src/
  app/
    App.jsx
    routes/
    providers/

  features/
    venue/
      venueResolver.js
      venueService.js

    packageManager/
      packageManager.js
      downloader.js
      checksum.js
      packageDatabase.js
      packageStatus.js

    navigation/
      astar.js
      graphLoader.js
      routeService.js
      routeInstructions.js
      routeValidation.js

    positioning/
      qrScanner.js
      positionManager.js
      sensorEstimator.js
      positionState.js

    scene3d/
      HospitalScene.jsx
      FloorModel.jsx
      Character.jsx
      CharacterController.js
      FollowCamera.jsx
      RouteLine.jsx
      DestinationMarker.jsx
      FloorTransition.jsx

    ui/
      DownloadScreen.jsx
      DestinationSearch.jsx
      NavigationPanel.jsx
      FloorSelector.jsx
      OfflineStatus.jsx

  workers/
    route.worker.js

  services/
    supabaseClient.js
    storageService.js

  pwa/
    serviceWorkerRegistration.js

  styles/
  tests/
```

Possible package dependencies (verify versions and compatibility with
the existing project before installing):

``` bash
npm install three @react-three/fiber @react-three/drei
npm install dexie
npm install vite-plugin-pwa
```

Do not blindly install all dependencies if the project already has
equivalent libraries. Avoid unnecessary upgrades to React, Vite, Node,
or Three.js during the first integration.

------------------------------------------------------------------------

# 13. Implementation phases and deliverables

Estimates below are planning estimates for one experienced developer,
assuming usable source floor plans and no major data-cleanup delays.
Modeling complexity, hospital review, and device testing can change the
schedule.

## Phase 0 -- Repository and data audit (1--2 days)

Tasks:

-   Inspect current NaviSpace PSG repository.
-   Identify React/Vite versions and build scripts.
-   Inspect Supabase tables, storage buckets, and policies.
-   Identify existing A\* implementation and coordinate conventions.
-   Identify current QR URL format and anchor data.
-   Confirm the approved PSG ground-floor plan and dimensions.
-   Record current working build and create a safe branch.

Deliverables:

-   Existing architecture summary.
-   Data/schema inventory.
-   Reuse/change list.
-   Baseline build and test results.

**Exit criterion:** The team knows what exists and has a reproducible
working baseline.

## Phase 1 -- Offline package foundation (3--5 days)

Tasks:

-   Configure PWA app shell and service worker.
-   Create package manifest schema.
-   Implement IndexedDB package metadata store.
-   Implement Cache Storage asset store.
-   Implement download progress and retry.
-   Implement checksum verification.
-   Implement atomic package activation.
-   Implement offline status screen.
-   Add storage estimate and persistence request.
-   Test offline reload before 3D integration.

Deliverables:

-   Working first-time package download.
-   Returning-visitor cache reuse.
-   Offline app-shell launch.
-   Verified package status.

**Exit criterion:** A test package downloads once, survives a browser
restart, and can be opened in airplane mode.

## Phase 2 -- Ground-floor 3D model (4--7 days)

Tasks:

-   Validate source plan scale and dimensions.
-   Build or clean ground-floor Blender model.
-   Create separate walkable surface/collision representation.
-   Optimize meshes and textures.
-   Export GLB.
-   Load model in React Three Fiber.
-   Add loading progress and error fallback.
-   Profile on target mobile devices.

Deliverables:

-   Accurate ground-floor GLB.
-   Browser scene.
-   Mobile performance baseline.

**Exit criterion:** The floor model loads from the local package and can
be viewed smoothly on agreed test phones.

## Phase 3 -- Character and third-person camera (3--5 days)

Tasks:

-   Select licensed lightweight character.
-   Prepare idle/walk/turn animations.
-   Implement character controller.
-   Implement follow camera and damping.
-   Add camera obstruction handling.
-   Add route-independent test movement.
-   Tune controls for portrait mobile screens.

Deliverables:

-   Character walking in the hospital model.
-   Stable third-person camera.
-   Animation state transitions.

**Exit criterion:** Character can move through a test corridor without
obvious clipping, jitter, or camera disorientation.

## Phase 4 -- A\* and 3D route integration (3--5 days)

Tasks:

-   Load graph data locally.
-   Verify coordinate alignment with GLB.
-   Connect destination search to graph nodes.
-   Compute A\* path.
-   Render route line above the floor.
-   Animate character along route.
-   Generate turn instructions.
-   Validate routes against walls and inaccessible areas.

Deliverables:

-   Entrance-to-destination route preview.
-   Route line and destination marker.
-   Correct character traversal.

**Exit criterion:** Every pilot test route matches the approved walkable
path.

## Phase 5 -- QR and live guidance (3--5 days)

Tasks:

-   Map physical QR IDs to anchor records.
-   Ensure anchor mapping is available offline.
-   Scan QR and update current confirmed position.
-   Add explicit position states.
-   Recalculate routes after new scans.
-   Add optional sensor estimation behind feature detection and
    permission handling.
-   Add uncertainty messaging and rescan prompts.

Deliverables:

-   QR-based position confirmation.
-   Route recalculation.
-   Honest distinction between confirmed and estimated location.

**Exit criterion:** Scanning a known anchor places the visitor at the
correct map location and produces a valid route.

## Phase 6 -- Multi-floor readiness and hardening (3--6 days)

Tasks:

-   Add floor metadata and connector schema.
-   Add lift/stair route transitions.
-   Add floor-specific asset loading.
-   Test package version updates and rollback.
-   Test weak network, offline, low-storage, and interrupted download.
-   Test Android Chrome and iOS Safari.
-   Add 2D fallback.
-   Conduct hospital walkthrough and route validation.

Deliverables:

-   Ground-floor pilot release.
-   Multi-floor-ready data model.
-   Test report and known limitations.

**Estimated overall effort:** Approximately 20--35 working days for the
initial pilot, depending on floor-plan readiness and modeling
complexity.

------------------------------------------------------------------------

# 14. Performance targets and measurement

These are proposed engineering targets, not guaranteed results. Measure
on actual devices before committing to them.

  -----------------------------------------------------------------------
  Metric                              Initial target
  ----------------------------------- -----------------------------------
  Repeat visit with cached package    Avoid full package download

  Initial package size                Aim for 20--50 MB for a simple
                                      single-floor pilot; measure actual

  App shell offline launch            Target under 3 seconds on a capable
                                      test phone

  3D scene                            Target stable 30 FPS minimum on
                                      supported devices

  Better devices                      Aim for 50--60 FPS

  Destination search                  Local response, target under 200 ms

  A\* calculation                     Target under 100 ms for a typical
                                      floor graph

  Package integrity                   All required files verified before
                                      activation

  Offline route preview               Must work without network after
                                      package install
  -----------------------------------------------------------------------

Track:

-   First load and repeat load times.
-   Package download duration and failure rate.
-   GLB parse/decode time.
-   GPU memory and frame rate.
-   Route calculation duration.
-   Battery/thermal behavior during longer sessions.
-   Storage usage by package version.

Do not optimize based on desktop performance alone.

------------------------------------------------------------------------

# 15. Security, privacy, and reliability

1.  Use HTTPS for the PWA and QR destinations.
2.  Validate venue IDs, package paths, and manifest schemas.
3.  Do not construct arbitrary asset URLs from untrusted QR parameters.
4.  Verify downloaded package assets before activation.
5.  Use public read-only access only for assets intended to be public.
6.  Keep Supabase service-role keys off the client.
7.  Apply appropriate Supabase Row Level Security policies.
8.  Do not put patient records, personal health information, or patient
    identifiers into the navigation package.
9.  Avoid collecting visitor movement analytics unless necessary,
    approved, and clearly disclosed.
10. Do not depend on network access for the core offline route
    calculation.
11. Handle stale packages and venue map revisions clearly.
12. Preserve the last known good package if an update fails.

This is wayfinding software, not a medical or emergency-response system.
Hospital safety, accessibility, and emergency routes must be reviewed
and approved by the hospital. Emergency evacuation instructions must
never be improvised by the routing engine.

------------------------------------------------------------------------

# 16. Testing strategy

## 16.1 Unit tests

-   A\* shortest-path correctness.
-   No-route behavior.
-   Graph connectivity.
-   Floor connector behavior.
-   Coordinate conversion.
-   Manifest schema validation.
-   SHA-256 checksum verification.
-   Package version comparison.
-   Position state transitions.

## 16.2 Integration tests

-   QR anchor to graph node.
-   Destination search to route calculation.
-   Route coordinates to 3D route line.
-   Route to character controller.
-   Package manager to IndexedDB and Cache Storage.
-   Package update and rollback.

## 16.3 End-to-end tests

-   First-time QR scan and download.
-   Download interruption and retry.
-   Successful offline reload.
-   Destination search offline.
-   Route preview offline.
-   QR rescan and reroute.
-   Low-storage failure.
-   Package update.
-   2D fallback on unsupported/slow devices.

## 16.4 Physical validation

Walk the actual PSG ground floor with hospital approval:

-   Confirm entrance QR location.
-   Confirm every pilot destination.
-   Confirm corridor and door alignment.
-   Confirm lift/stair positions.
-   Confirm accessible routes.
-   Confirm that no route passes through restricted areas.
-   Confirm that instructions are understandable to a first-time
    visitor.

------------------------------------------------------------------------

# 17. First development sprint: exact order

Do not start by creating the complete 3D hospital or character. Follow
this order:

### Step 1: Audit the existing project

Ask Claude to inspect the repository and report:

-   Current React/Vite setup.
-   Current routing and A\* files.
-   Current Supabase tables and storage usage.
-   Existing QR implementation.
-   Current floor coordinate system.
-   Current build and deployment status.

No code changes in this step.

### Step 2: Build a tiny offline proof of concept

Create a test venue package with:

-   One small GLB sample.
-   One destinations JSON.
-   One graph JSON.
-   One QR anchor JSON.
-   One manifest.

Implement download, checksum verification, IndexedDB metadata, Cache
Storage assets, and offline reload.

Do not yet change the live PSG application.

### Step 3: Prove offline behavior

Download the sample package, close and reopen the browser, enable
airplane mode, and prove that the sample 3D scene and local route
calculation still work.

### Step 4: Integrate the real ground-floor model

Only after the offline proof succeeds, use the approved PSG ground-floor
model and real navigation data.

### Step 5: Add character and camera

First test movement along a manually defined path. Then connect the
controller to A\* output.

### Step 6: Connect QR positioning

Use the actual mapped QR anchors. Validate physical locations in the
hospital.

### Step 7: Test and release the pilot

Test on real mobile devices, review route accuracy with the hospital,
and publish the ground-floor package.

------------------------------------------------------------------------

# 18. Instructions for Claude: how to work on this repository

Claude should work incrementally and preserve the existing working
NaviSpace application.

## Rules for the implementation

-   Inspect before editing.
-   Do not replace the existing application with a new starter project.
-   Do not remove or rewrite the existing A\* engine until its behavior
    and dependencies are understood.
-   Do not assume Supabase table names, bucket names, or policies.
    Inspect the actual project.
-   Do not invent PSG Hospital floor coordinates or destinations.
-   Do not introduce fake QR anchors into the production package.
-   Keep the first implementation limited to a test package and PSG
    ground floor.
-   Build and test after each phase.
-   Keep dependencies compatible with the existing Node and Vite
    versions.
-   Avoid large dependency upgrades without a clear need.
-   Use TypeScript only if the current project already uses it or
    migration is explicitly agreed.
-   Keep secrets in environment variables and never expose service-role
    keys.
-   Document any schema changes and provide migrations.
-   Use feature branches and preserve a rollback path.
-   Do not claim offline support until it has been tested in airplane
    mode after a full browser restart.

## Recommended Claude execution prompts

### Prompt A -- Repository audit only

> Read the complete existing NaviSpace PSG Hospital repository. Do not
> modify any files. Identify the frontend architecture, current build
> system, Node/Vite/React versions, current A\* implementation, route
> coordinate format, QR scanning and anchor logic, Supabase integration,
> storage buckets, and deployment configuration. Report which modules
> can be reused and which new modules are required for an offline-first
> 3D PWA. Identify risks and missing information. Do not guess table
> names or coordinates.

### Prompt B -- Offline package proof of concept

> Implement an isolated offline package proof of concept in the existing
> project. Use a sample venue package, not production PSG assets.
> Implement a validated manifest, bounded-concurrency downloads, SHA-256
> verification, Cache Storage for binary assets, IndexedDB for
> structured metadata, progress UI, cancellation/retry, atomic package
> activation, and offline reload through the PWA service worker.
> Preserve the existing application. Add tests. After implementation,
> explain how to test it in airplane mode. Do not proceed to 3D
> character features until this proof works.

### Prompt C -- 3D scene foundation

> Integrate Three.js and React Three Fiber into the existing application
> using the currently supported dependency versions. Load a small sample
> GLB from the locally installed venue package. Add loading/error states
> and a simple mobile-friendly scene. Ensure the scene works offline
> after package download. Profile performance and preserve the existing
> 2D map as a fallback. Do not use the real PSG model until the sample
> is validated.

### Prompt D -- Character and follow camera

> Add a lightweight, commercially licensed third-person guide character
> with idle and walking animations. Implement a separate character
> controller and a smooth follow camera. Start with a test path. Prevent
> camera wall clipping where practical, support portrait mobile screens,
> and avoid unnecessary real-time shadows. Keep route logic independent
> from rendering.

### Prompt E -- A\* integration

> Connect the existing A\* route output to the 3D scene. First verify
> coordinate-system alignment using known test points. Draw the route
> slightly above the floor, animate the character along route waypoints,
> and generate turn cues. Do not smooth routes in a way that can pass
> through walls. Add tests for route correctness and visual alignment.

### Prompt F -- QR and live position

> Integrate the existing QR anchor system with the local venue package.
> A QR scan must resolve to a known local anchor and update confirmed
> position. Add explicit known, estimated, uncertain, and unknown
> states. Recalculate routes after a new anchor scan. Treat device
> sensors as optional and unreliable, and never label a simulated route
> preview as live visitor tracking.

### Prompt G -- Release readiness

> Run the full build, unit, integration, and end-to-end tests. Test
> first download, repeat visit, airplane-mode reload, offline
> destination search, offline A\* route calculation, interrupted
> downloads, checksum failure, package updates, and fallback behavior.
> Report actual package size, load time, FPS, device/browser results,
> and known limitations. Do not claim success for any test that was not
> actually run.

------------------------------------------------------------------------

# 19. Definition of done for the PSG ground-floor pilot

The pilot is ready for a controlled demonstration only when:

-   [ ] The existing NaviSpace application remains functional.
-   [ ] A visitor can open NaviSpace from a QR code.
-   [ ] The initial package downloads with visible progress.
-   [ ] Package assets are verified before activation.
-   [ ] A returning visitor does not need to download the entire package
    again.
-   [ ] The app can reopen in airplane mode after a successful download.
-   [ ] The ground-floor 3D model loads locally.
-   [ ] The character and follow camera work on target phones.
-   [ ] A\* routes match the approved walkable paths.
-   [ ] Destination search works offline.
-   [ ] QR anchors establish the correct known location.
-   [ ] The app distinguishes preview animation from live guidance.
-   [ ] Low-performance devices have a usable fallback.
-   [ ] Hospital stakeholders approve the mapped routes.
-   [ ] Known limitations are documented.

------------------------------------------------------------------------

# 20. Final product recommendation

Build NaviSpace as a **venue-package-driven, offline-first 3D PWA**.

The most important architectural decision is to make the venue package
independent of the app. The same application should be able to load a
PSG Hospital package, a Brookefields Mall package, or another venue
package without rebuilding the entire frontend for each customer.

The long-term product model should be:

``` text
                 NAVISPACE PLATFORM
                         |
                Shared Web Application
                         |
                 Venue Package Manager
                         |
          +--------------+--------------+
          |              |              |
     PSG Hospital    Brookefields    Future Venue
       Package         Package         Package
          |              |              |
      Floor 3D         Floor 3D        Floor 3D
      QR anchors       QR anchors      QR anchors
      A* graph         A* graph        A* graph
      Destinations     Destinations    Destinations
```

**Build priority:** Offline package foundation → ground-floor 3D scene →
character and camera → A\* integration → QR live guidance → multi-floor
support.

This sequence reduces risk, protects the existing NaviSpace work, and
gives you a demonstrable product at every stage.
