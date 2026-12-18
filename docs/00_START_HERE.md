# NaviSpace PSG Realistic — Start Here

Read this first. Then give the other two files to the Claude that will do the build.

| File | What it is |
|---|---|
| `00_START_HERE.md` | This page: what to tell the client, how to set up the new Claude, which model to use |
| `01_STATUS_WHAT_WE_BUILT.md` | Everything built so far, how the code is laid out, how to run and test it, known problems |
| `02_REALISTIC_BUILD_PLAN.md` | How to build the realistic (game-style) version with Blender, step by step, plus the prompts to give Claude |
| `03_OFFLINE_FIRST_PLAN_REFERENCE.md` | The offline-first plan you supplied. Use only the sections named in `02` §3.7 |
| `04_REALISTIC_BUILD_REPORT.md` | What the realistic build (branch `realistic`) did, the numbers, how to run and test it, and what is still untested |
| `realistic-draft.zip` | The unfinished realistic-look code from this session (a patch plus two new files). Not pushed anywhere. |
| `reference/` | The PSG aerial photo (`psg-aerial.jpg`) and five screenshots from another hospital's app (`style-*.jpg`, style guide only) |

---

## 1. What you can honestly show the client tomorrow

1. **The live app** (already deployed): https://navispace-hospital.netlify.app — 3D campus, panda guide, search, routing, stairs/ramps, outdoor view, restroom search, events. The admin panel is at `/admin/`.
2. **The roadmap:** `02_REALISTIC_BUILD_PLAN.md` explains how the realistic version will be made, with phases, each with a goal and a "done when" check.
3. **Say plainly:** the realistic version is **not finished**. It needs Blender assets (materials, props, landmarks) that are not made yet. **Goal for the main block:** every room, corridor, reception and the facade look realistic, still driven by the admin data, at 30 fps or better on a mid-range phone. **Goal for the campus:** the same look across all 100 acres, with roads, parking, gardens and buildings, loading fast and working offline. Do not promise dates to the client; show the draft and the goals.

Do **not** promise "GTA 6 realism". That is not possible in a phone browser. The honest promise is a **game-style realistic 3D world** (real materials, sky, lighting, props, people, vehicles) that opens in a few seconds and works offline.

## 2. Set up the new project (5 minutes)

1. On GitHub create an **empty private repo** named `navispace-psg-realistic` (no README, no .gitignore). I could not create it for you: the GitHub login in this workspace has expired.
2. On your computer: `git clone https://github.com/Mugunth01/navispace-psg.git navispace-psg-realistic`, then `cd navispace-psg-realistic`, `git remote set-url origin <the new repo URL>`, and `git push -u origin main`. This copies the current working app into the new repo. The old repo is not changed.
3. Install: **Node 22**, **Blender 4.x** (free, blender.org) and **Python 3**.
4. Run `npm install` and `npm run dev`. Open http://localhost:5173 (the admin is at `/admin/`).
5. Copy **everything** in this `handoff` folder into the new repo as `docs/`: the three `.md` files, `03_OFFLINE_FIRST_PLAN_REFERENCE.md`, `realistic-draft.zip` (unzip it next to the repo or into `docs/`; Phase 1 needs it) and the `reference/` images. Put any more PSG photos into `docs/reference/`. Also create a short `CLAUDE.md` in the repo root holding the *Rules* block from `02` section 7, so every session reads it automatically.
6. **`.env`:** it is committed to git (it holds only the Supabase URL and the publishable key, which is safe), so a clone has it. If it is ever missing, create it from `.env` values on the live site, or run in demo mode with `VITE_DATA_MODE=demo npm run dev`.
7. **Repo visibility:** I could not check this (my GitHub login expired). `navispace-psg` and the old `navispace-hospital` may be public. If the hospital's code should not be public, make both private: GitHub → the repo → Settings → Danger Zone → Change visibility. Create `navispace-psg-realistic` as **private**.

## 3. Which Claude and which model

I can't see which models your Pro plan includes, so check the model picker. In order of preference:

1. **Claude Fable 5.2** if it is listed (the strongest model, best for the planning and the hard 3D integration).
2. **Claude Opus 5.5** otherwise.
3. **Claude Sonnet 5.5** for small, well-defined edits (cheaper, so it uses less of your limit).

Use **Claude Code** (terminal, or the desktop app) on your own computer, not the chat window. The build needs to run Blender, a browser test and git, and only Claude Code can do all of that on your machine. Claude Code can run Blender without opening it: `blender --background --python script.py`. That means Claude can write Python (bpy) scripts that build, bake and export the assets itself.

## 4. How to get the best result

- Work **one phase at a time**, in a new session per phase. Start each session with: *"Read docs/01_STATUS_WHAT_WE_BUILT.md and docs/02_REALISTIC_BUILD_PLAN.md, then do Phase N only."*
- Start in **plan mode** for each phase and approve the plan before it edits.
- Make Claude **prove each step**: run `npm test`, `npm run build`, and take desktop (1366×768) and mobile (390×844) screenshots before saying "done".
- Keep the live sites safe: work on a branch, and **ask before pushing to `main`**. A push to `main` auto-deploys to both Netlify sites.
- On a Pro plan, a long Opus session can hit your usage limit. Short, single-phase sessions avoid losing work.
- If you can, give it the real PSG photos and the floor-plan image so it can match the materials and the landmarks.

## 5. Never do these

- Don't put the admin email or password into any file, prompt or commit. Sign in to the admin yourself.
- Don't connect the old `navispace-hospital` GitHub repo to anything. Netlify's `navispace-hospital` site is linked to **navispace-psg**.
- Don't replace the admin-driven world with a single baked model. See the plan, section 1.
