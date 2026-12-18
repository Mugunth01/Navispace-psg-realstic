---
name: navispace-3d
description: Build or change the 3D models (GLB) for the NaviSpace PSG hospital app (kit pieces, props, vehicles, people, landmarks) as Sculta scripts, inside the phone budgets, with previews, a budget report and glTF validation. Use for any new or changed 3D asset in this repo.
---

# NaviSpace 3D assets with Sculta

The app draws a game-style hospital on mid-range phones. Blender-style modelling is replaced here by
**Sculta** (`sculta-3d`, pinned in devDependencies): a headless modeller that turns a short script into
watertight geometry and a `.glb` in milliseconds, with no GPU. Every asset is a text file, so it can be
reviewed, diffed and rebuilt.

Sculta is GPL-3.0. It is a **build-time tool only**: never import it in `src/` and never ship its WASM.
The models it writes are our files.

## Commands

```bash
npm run assets                                   # build every group, previews, report, validation
node tools/sculta/build.mjs props                # one group
node tools/sculta/build.mjs --only prop_bed_hospital   # one asset (its group file is rebuilt)
npx sculta spec                                  # the language reference (~500 tokens) — read it first
npx sculta spec --topic scene                    # also: deform, curves, uv, remesh
```

Outputs:
- `public/models/<group>.glb` — one root node per asset, named like the file (`prop_bed_hospital`).
- `tools/sculta/previews/<asset>.png` — four views (front, right, top, iso). **Open it with Read and look.**
- `tools/sculta/report.md` — triangles, draw calls, size, budget status, validator errors. The build exits
  non-zero when anything is over budget or invalid.

## Files

| Path | What |
|---|---|
| `tools/sculta/prelude.sculta` | Shared material macros (`steel(m)`, `marble_white(m)`, ...). Put in front of every script. Add new materials here, never inline `mat()` in an asset. |
| `tools/sculta/assets/kit/` | Wall-mounted and structural pieces placed from the map data (doors, windows, pillars, bollards). |
| `tools/sculta/assets/props/` | Furniture, equipment, trees, street furniture. |
| `tools/sculta/assets/vehicles/` | Cars, ambulance, two-wheelers (parked). |
| `tools/sculta/assets/people/` | Walkers and staff. |
| `tools/sculta/assets/landmarks/` | One-off hero models (reception, shrine, founders' busts). Get an automatic `_low` copy. |
| `tools/sculta/build.mjs` | Runs Sculta, joins parts, palettes props, merges groups, Meshopt-compresses, validates, reports. |
| `src/three/realistic/models.js` | How the app loads the groups and turns nodes into instanced geometry. |

## Conventions (docs/02 section 2)

- **Metres**, **Z-up**, origin = **centre of the base, on the floor**, the **front faces -Y** (the side a
  visitor sees first: a chair's seat edge, a counter's customer side, a car's nose).
- Name = file name = node name: `kit_*`, `prop_*`, `veh_*`, `ppl_*`, `lm_*`.
- First lines of a script: `# budget: small|large|kit|vehicle|person|landmark` and a one-line description.
  Add `# origin: off   (reason)` only when the origin is deliberately not the footprint centre
  (a lamp post whose arm reaches out, a window whose geometry starts at sill height).
- The app reads glTF Y-up, rotates +90 deg about X back to Z-up and scales by 0.4 (1 map unit = 2.5 m).

## Budgets

| Class | Max triangles |
|---|---:|
| kit | 200 |
| small prop | 800 |
| large prop | 3,000 |
| vehicle | 6,000 |
| person | 3,000 |
| landmark (High) | 60,000 |
| landmark `_low` | 15,000 |
| everything visible on a phone | 400,000 |

Files: kit + props together at most **6 MB**; a block's whole High package at most 20 MB (docs/02 §5).
Draw calls matter more than triangles on phones: the app draws **one instanced mesh per asset per
primitive**, so every extra material that cannot be merged costs a draw call for every copy type.

## Workflow

1. Read `npx sculta spec` once per session, then look at two similar existing assets.
2. Write `tools/sculta/assets/<group>/<name>.sculta` using the prelude macros.
3. `node tools/sculta/build.mjs --only <name>`; fix any Sculta error (it names the line).
4. **Read the preview PNG.** Check: standing on z=0, front toward -Y, parts touching (nothing floating,
   nothing sunk), proportions against a 1.7 m person.
5. Read the report line: under budget, draw calls as low as the look allows, no warnings you did not intend.
6. Run `npm run assets` for everything, then `npm test` and `npm run build`.
7. If the app should place it, wire it in `src/three/realistic/` (see "App side").

## Rules learned the hard way (all verified on this repo)

- **`rot()` and `scale()` turn and stretch about the world origin**, not the part's centre. Build the
  piece at the origin, `rot`/`scale` it, **then** `move` it:
  `box(0.5, 0.04, 0.42) | rot(-8, 0, 0) | move(0, 0.23, 0.71)`.
  Writing `sphere(0.2, at=(x, 0, 1.8)) | scale(1, 0.5, 0.5)` drops the sphere to z=0.9.
- **`pipe()` is centred on z=0**; place it with `| align_z0(z)`, not `move`.
- `box(..., z0=Z)` puts the **bottom** at Z; `at=(x, y, z)` is the centre (z0 wins over at's z).
- In a comprehension that loops over `x`, `y` or `z`, **quote axis names**: `cyl(..., axis="x")`.
  Unquoted, `axis=x` reads the loop variable and fails.
- `bevel(vertical, w)` clamps w to fit thin boxes (a WARN in the report): fine, or use a smaller w.
- When joining solids with `add`, overlap them slightly (0.01–0.02 m) instead of touching faces.
- Use `_name` for helpers; only named parts are exported.
- Keep cylinders at 6–12 segments for small parts, 16–24 for hero round shapes. `text3d` is expensive:
  use it only on landmarks.
- Materials with transparency (`glass_grey`, `glass_clear`) or emission cannot join the palette: each adds a
  draw call. Vehicles use opaque `glass_dark` for that reason.
- Props, vehicles and people are paletted (all opaque colours become one small texture, so one draw call).
  Kit and landmarks keep their named library materials so the app can swap in textured marble, plaster
  and glass by name.
- Sculta's strict mode refuses non-watertight results; do not switch to `--no-strict` to get past an error,
  fix the geometry.

## App side (Phase 4+)

- Groups load once through `src/three/realistic/models.js` (`useModels()`), with the **local** Meshopt
  decoder from `three/examples/jsm/libs/meshopt_decoder.module.js`: no CDN, works offline.
- Each asset node becomes merged geometry per material (`assetGeometry(name)`), then one
  `InstancedMesh` per asset and material for the whole scene. Instances are refilled from the 80 m cells
  round the camera (`src/three/realistic/Instances.jsx`), so draw calls stay at the number of asset types.
- People get a walk cycle in the vertex shader: legs are vertices below z=0.86 m, arms are vertices with
  |x| > 0.19 m above z=0.74 m. Keep new walkers inside those bands or update `Walkers.jsx`.
- Placing rules live in code, not in the model: auto-furnishing by room category in
  `src/three/realistic/furnish.js`, windows along outside walls, trees and lamps outdoors.

## Never

- Never move a wall, door or room to make a model fit: the admin map data is the source of truth. Make
  the model fit (or let the app scale it to the room).
- Never copy models, textures, logos or layouts from the other hospital's screenshots in
  `docs/reference/style-*`; they are a style guide only. Busts and idols stay generic and respectful.
- Never commit an asset that is over budget, fails validation, or that you have not looked at.
