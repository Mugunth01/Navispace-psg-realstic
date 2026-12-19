/* NaviSpace PSG – admin: map blocks (move, crop / resize, new block from length x breadth, label, delete)
   and events (camps, blood donation …), backed by Supabase.
   Units are map units (1 unit = 2.5 m). Rectangles are stored with their top-left corner (x, z). */
(async function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // Photos saved as site paths ("/assets/…") are shown from the visitor app's folder (the site root, or a sub-folder on GitHub Pages).
  const siteImg = u => (u && u.startsWith("/") && !u.startsWith("//") ? new URL(".." + u, location.href).href : u);
  const M = 2.5;                                   // metres per unit
  const SNAP = 0.1, snap = v => Math.round(v / SNAP) * SNAP;
  const r2 = v => Math.round(v * 100) / 100;
  const MIN = 0.6;                                 // smallest block side (units)

  const CATEGORIES = {
    opd: { color: "#8fd0c4", en: "Outpatient (OPD)" }, diagnostics: { color: "#94bcee", en: "Diagnostics / lab" },
    emergency: { color: "#f2a9a2", en: "Emergency" }, services: { color: "#f6c47e", en: "Patient services / counters" },
    pharmacy: { color: "#a8dba0", en: "Pharmacy" }, inpatient: { color: "#c9b3ea", en: "Day care & wards" },
    amenities: { color: "#eed9a6", en: "Amenities / events" }, stall: { color: "#d8c3a5", en: "Stall / counter booth" }, restroom: { color: "#9ec9ea", en: "Restrooms" },
    lift: { color: "#7d8894", en: "Lift" }, stairs: { color: "#f3b37a", en: "Staircase" },
    garden: { color: "#9cc98a", en: "Garden (not routed)" }, service: { color: "#cfd3d8", en: "Staff / service area (not routed)" },
  };
  const NOT_ROUTED = new Set(["garden", "service"]);
  const EVENT_KINDS = { camp: "Medical camp", blood_donation: "Blood donation", vaccination: "Vaccination", awareness: "Awareness programme", screening: "Free screening", other: "Other event" };

  const ROOM_COLS = ["code", "floor_id", "name_en", "name_ta", "category", "x", "z", "w", "d", "door_side", "door_pos", "door_width", "link_group", "keywords", "searchable", "room_no"];
  const WALK_COLS = ["floor_id", "name", "kind", "x", "z", "w", "d"];
  const START_COLS = ["code", "floor_id", "kind", "name_en", "name_ta", "x", "z", "direction", "is_main", "photo_url", "rot"];
  const PHOTO_COLS = ["floor_id", "title", "x", "z", "rot", "w", "style", "image_url", "active", "elev"];
  const BLOCK_COLS = ["name_en", "name_ta", "storeys", "x", "z", "w", "d", "sort"];
  const FLOOR_COLS = ["level", "block_id", "name_en", "name_ta"];
  const OUT_COLS = ["floor_id", "kind", "name", "x", "z", "w", "d", "points", "width", "meta"];
  const TABLES = { blocks: BLOCK_COLS, floors: FLOOR_COLS, rooms: ROOM_COLS, walkways: WALK_COLS, start_points: START_COLS, photo_points: PHOTO_COLS, outdoor: OUT_COLS };
  const START_KIND = { entrance: "Entrance", exit: "Fire / emergency exit", kiosk: "QR / You-are-here point" };
  const PHOTO_STYLES = { frame: "Photo on a stand", wall: "Photo on the wall", shrine: "Shrine (round glass cabinet, photo inside)", ledge: "High on the wall / above a doorway (e.g. busts)" };
  const T = t => "nav_" + t;

  const svg = $("plan");
  const A = { qr: null, sb: null, user: null, data: null, orig: null, floor: null, sel: null, vb: null, drag: null, confirmDel: false, mode: "layout", block: null, blockQ: "", showWalk: true, ev: null, events: [] };

  function toast(msg, bad) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), bad ? 6000 : 3200); }
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)));
  const slug = s => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const opt = (v, cur, label) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;

  const SQFT_PER_M2 = 10.7639, SQFT_PER_CENT = 435.6;
  const areaText = (w, d) => { const m2 = w * d * M * M, ft = m2 * SQFT_PER_M2; return `${Math.round(ft).toLocaleString("en-IN")} sq ft · ${(ft / SQFT_PER_CENT).toFixed(1)} cents · ${Math.round(m2).toLocaleString("en-IN")} m²`; };
  const OUT_KINDS = { shaft: "Duct / shaft", road: "Road", driveway: "Drive (drop-off)", parking: "Parking", gate: "Gate", lawn: "Garden / lawn", portico: "Portico (paved)", courtyard: "Courtyard", ramp: "Outdoor ramp", path: "Paved area (not routed)", site: "Site boundary", arch: "Entrance arch", wall: "Wall", balcony: "Balcony / upper gallery" };
  const INSIDE_KINDS = new Set(["wall", "balcony"]);   // outdoor-table items that belong inside a block
  const floorOrder = (a, b) => a.level - b.level || String(a.block_id || "").localeCompare(String(b.block_id || ""));
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  /* ---------- geometry ---------- */
  function doorInfo(r) {
    const t = r.door_pos ?? 0.5;
    if (r.door_side === "N") return { x: r.x + r.w * t, z: r.z };
    if (r.door_side === "S") return { x: r.x + r.w * t, z: r.z + r.d };
    if (r.door_side === "W") return { x: r.x, z: r.z + r.d * t };
    return { x: r.x + r.w, z: r.z + r.d * t };
  }
  const OUT = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
  function doorNearWalkway(r) {
    if (NOT_ROUTED.has(r.category)) return true;
    const d = doorInfo(r), o = OUT[r.door_side], px = d.x + o[0] * 0.3, pz = d.z + o[1] * 0.3, pad = 0.9;
    return A.data.walkways.some(w => w.floor_id === r.floor_id && px >= w.x - pad && px <= w.x + w.w + pad && pz >= w.z - pad && pz <= w.z + w.d + pad);
  }
  // Door on the side of the block that faces the nearest corridor (used for new / moved blocks).
  function autoDoor(r) {
    let best = null;
    for (const side of ["N", "S", "W", "E"]) {
      const d = doorInfo({ ...r, door_side: side, door_pos: 0.5 }), o = OUT[side];
      for (const w of A.data.walkways.filter(x => x.floor_id === r.floor_id)) {
        const px = Math.max(w.x, Math.min(d.x + o[0] * 0.3, w.x + w.w)), pz = Math.max(w.z, Math.min(d.z + o[1] * 0.3, w.z + w.d));
        const dist = Math.hypot(px - d.x, pz - d.z);
        if (!best || dist < best.dist) best = { side, dist };
      }
    }
    if (best) { r.door_side = best.side; r.door_pos = 0.5; }
  }
  function floorBounds(f) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const fb = floorBlock(f), extra = fb ? A.data.blocks.filter(b => b.id === fb) : [];
    for (const o of [...A.data.rooms, ...A.data.walkways, ...A.data.outdoor, ...extra].filter(o => o.floor_id === f || extra.includes(o))) { x0 = Math.min(x0, o.x); z0 = Math.min(z0, o.z); x1 = Math.max(x1, o.x + o.w); z1 = Math.max(z1, o.z + o.d); }
    if (!isFinite(x0)) return { x0: -10, z0: -10, x1: 10, z1: 10 };
    return { x0, z0, x1, z1 };
  }

  /* ---------- auth ---------- */
  const cfg = window.NAVI_CONFIG;
  if (!cfg || !cfg.supabaseUrl || !window.supabase) { $("login").hidden = false; $("lmsg").textContent = "Supabase is not configured. Fill in admin/config.js."; return; }
  A.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { storageKey: "navi-psg-admin-auth" } });
  $("lform").addEventListener("submit", async e => {
    e.preventDefault(); const m = $("lmsg"); m.className = "lmsg"; m.textContent = "…";
    const { error } = await A.sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("pw").value });
    if (error) { m.textContent = error.message; return; }
    await afterLogin();
  });
  $("signout").addEventListener("click", async () => { await A.sb.auth.signOut(); location.reload(); });
  async function afterLogin() {
    const { data: u } = await A.sb.auth.getUser(); A.user = u.user;
    const { data: ok, error } = await A.sb.rpc("is_admin");
    if (error || !ok) { $("login").hidden = false; $("lmsg").textContent = `${A.user ? A.user.email : "This account"} is not an admin. Add the email to the admins table in Supabase.`; await A.sb.auth.signOut(); return; }
    $("login").hidden = true; $("signout").hidden = false; $("who").textContent = A.user.email;
    await load(); await loadEvents();
  }

  /* ---------- data ---------- */
  async function load() {
    const res = await Promise.all(["settings", "floors", "rooms", "walkways", "start_points", "outdoor"].map(t => A.sb.from(T(t)).select("*")));
    const bad = res.find(r => r.error); if (bad) { toast("Could not load: " + bad.error.message, true); return; }
    const [s, f, r, w, p, o] = res.map(x => x.data);
    const [ph, bl, bk, ct] = await Promise.all([A.sb.from("nav_photo_points").select("*"), A.sb.from("nav_blocks").select("*"), A.sb.from("nav_backups").select("id").limit(1), A.sb.from("nav_categories").select("*").order("sort")]);
    A.catsReady = !ct.error; A.customCats = A.catsReady ? (ct.data || []) : [];
    for (const c of A.customCats) CATEGORIES[c.id] = { color: c.color, en: c.label, custom: true };
    refreshCatSelect();
    A.backupsReady = !bk.error;
    A.photosReady = !ph.error && Array.isArray(ph.data);
    A.blocksReady = !bl.error && Array.isArray(bl.data);
    A.data = { settings: s[0] || { id: 1, hospital_name: "", hospital_name_ta: "" }, blocks: A.blocksReady ? bl.data.sort((a, b) => (a.sort || 0) - (b.sort || 0)) : [], floors: f.sort(floorOrder), rooms: r, walkways: w,
      start_points: p.map(x => ({ direction: "both", is_main: false, photo_url: "", ...x })), outdoor: o, photo_points: A.photosReady ? ph.data : [] };
    A.data.walkways.forEach(x => { if (!x.kind) x.kind = "corridor"; });
    A.orig = JSON.parse(JSON.stringify(A.data));
    A.hist = []; A.cur = JSON.stringify(A.data); syncUndo();
    if (!A.floor || !A.data.floors.some(x => x.id === A.floor)) A.floor = A.data.floors[0].id;
    A.sel = null; fitView(); renderTabs(); renderPlan(); renderInsp(); updateSave();
  }
  const list = type => A.data[type];
  const item = () => A.sel && list(A.sel.type).find(x => x.id === A.sel.id);
  function errorsOf(type, o) {
    const e = [];
    if (type === "rooms") {
      if (!o.name_en.trim()) e.push("Label is required");
      if (!o.code.trim()) e.push("Code is required");
      else if (A.data.rooms.some(r => r !== o && r.code === o.code)) e.push("Code is already used by another room");
      const nm = o.name_en.trim().toLowerCase();
      if (nm && A.data.rooms.some(r => r !== o && sameSheet(r, o) && r.name_en.trim().toLowerCase() === nm)) e.push("Another room on this floor of the block already has this name — names must be unique");
    } else if (type === "start_points") {
      if (!o.name_en.trim()) e.push("Name is required");
      if (!o.code.trim()) e.push("Code is required");
      else if (A.data.start_points.some(r => r !== o && r.code === o.code)) e.push("Code is already used");
    }
    if (type === "photo_points") { if (!o.image_url) e.push("Upload a photo"); return e; }
    if (type === "blocks" || type === "floors") { if (!String(o.name_en || "").trim()) e.push("Name is required"); return e; }
    if (type === "outdoor") return e;
    if ("w" in o && (o.w < MIN || o.d < MIN)) e.push("Too small: at least 1.5 m × 1.5 m");
    return e;
  }
  const overlaps = r => A.data.rooms.some(o => o !== r && o.floor_id === r.floor_id && r.x < o.x + o.w - 0.05 && r.x + r.w > o.x + 0.05 && r.z < o.z + o.d - 0.05 && r.z + r.d > o.z + 0.05);
  const warnOf = r => !doorNearWalkway(r) ? "The door does not open onto a corridor, so visitors can't be routed here" : overlaps(r) ? "Overlaps another room" : "";
  const pick = (o, cols) => Object.fromEntries(cols.map(c => [c, o[c] === undefined ? null : o[c]]));
  function changes() {
    const out = { upserts: {}, deletes: {}, settings: JSON.stringify(A.data.settings) !== JSON.stringify(A.orig.settings), count: 0 };
    Object.keys(TABLES).forEach(t => {
      const before = new Map(A.orig[t].map(x => [x.id, JSON.stringify(pick(x, TABLES[t]))]));
      out.upserts[t] = A.data[t].filter(x => before.get(x.id) !== JSON.stringify(pick(x, TABLES[t])));
      out.deletes[t] = A.orig[t].filter(x => !A.data[t].some(y => y.id === x.id)).map(x => x.id);
      out.count += out.upserts[t].length + out.deletes[t].length;
    });
    if (out.settings) out.count++;
    return out;
  }
  function allErrors() { const e = []; Object.keys(TABLES).forEach(t => A.data[t].forEach(o => { if (errorsOf(t, o).length) e.push([t, o]); })); return e; }
  function updateSave() { if (!A.data) return; const c = changes(); const b = $("save"); b.disabled = !c.count; b.textContent = c.count ? `Save ${c.count} change${c.count > 1 ? "s" : ""}` : "Saved"; queueSnap(); }

  /* ---------- undo ---------- */
  // Every edit settles into a snapshot a moment after it stops (a drag is one step, not fifty).
  let snapT = 0;
  function commitSnap() { clearTimeout(snapT); snapT = 0; if (!A.data || A.cur == null) return; const now = JSON.stringify(A.data);
    if (now !== A.cur) { A.hist.push(A.cur); if (A.hist.length > 60) A.hist.shift(); A.cur = now; syncUndo(); } }
  function queueSnap() { clearTimeout(snapT); snapT = setTimeout(() => { if (A.drag) queueSnap(); else commitSnap(); }, 350); syncUndo(); }
  function syncUndo() { const u = $("undo"); if (u) u.disabled = !(A.hist && A.hist.length) && !snapT; }
  function undo() {
    if (A.mode !== "layout" || !A.data) return;
    commitSnap();
    if (!A.hist.length) { toast("Nothing to undo."); return; }
    A.cur = A.hist.pop(); A.data = JSON.parse(A.cur);
    if (A.sel && !(A.data[A.sel.type] || []).some(x => x.id === A.sel.id)) A.sel = null;
    if (A.block && !A.data.blocks.some(b => b.id === A.block)) { A.block = null; A.floor = GROUND(); }
    if (!A.data.floors.some(f => f.id === A.floor)) A.floor = GROUND();
    renderTabs(); renderPlan(); renderInsp(); updateSave(); clearTimeout(snapT); snapT = 0; syncUndo();
  }
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); }
  });

  // Publish: stamp the saved map as a new version (nav_settings.updated_at, bumped by its trigger). The visitor
  // app stores each version it loads on the phone (IndexedDB) and opens from that copy when offline.
  $("publish")?.addEventListener("click", async () => {
    if (!A.user) { toast("Sign in first.", true); return; }
    if (changes().count) { toast("Save your changes first, then Publish.", true); return; }
    const b = $("publish"); b.disabled = true; b.textContent = "Publishing…";
    try {
      const { data: st, error: e1 } = await A.sb.from("nav_settings").select("hospital_name").eq("id", 1).single();
      if (e1) throw e1;
      const { data, error } = await A.sb.from("nav_settings").update({ hospital_name: st.hospital_name }).eq("id", 1).select("updated_at").single();
      if (error) throw error;
      toast(`Published version ${new Date(data.updated_at).toLocaleString()}. Phones get it the next time they open the map and keep it for offline use.`);
    } catch (e) { toast("Publish failed: " + (e.message || e), true); }
    b.disabled = false; b.textContent = "Publish";
  });
  $("save").addEventListener("click", async () => {
    const bad = allErrors();
    if (bad.length) { const [t, o] = bad[0];
      if (["rooms", "start_points", "photo_points"].includes(t) || (t === "walkways" && o.kind !== "outdoor")) { const b = A.data.blocks.find(x => roomInBlock(x, o)); A.block = b ? b.id : null; }
      else if (t === "outdoor" || t === "blocks") A.block = null;
      if (o.floor_id) A.floor = o.floor_id; A.sel = { type: t, id: o.id }; renderTabs(); renderPlan(); renderInsp(); toast("Fix the highlighted item before saving: " + errorsOf(t, o)[0] + ".", true); return; }
    const noMain = A.data.blocks.find(b => !mainEntranceOf(b));
    if (noMain) { A.block = null; A.floor = GROUND(); A.sel = { type: "blocks", id: noMain.id }; renderTabs(); zoomTo(noMain); renderPlan(); renderInsp(); toast(`${noMain.name_en} needs a main entrance: + Add → Entrance on its ground floor, then tick “Main entrance”.`, true); return; }
    // Entrances and exits carry their block in the name, e.g. "Main Entrance (B Block)".
    for (const sp of A.data.start_points) if (sp.kind !== "kiosk" && sp.name_en) {
      const blk = sp.floor_id === GROUND() ? A.data.blocks.find(x => inBlock(x, sp, 4)) : A.data.blocks.find(x => x.id === floorBlock(sp.floor_id));
      if (blk && !/\(\w+ Block\)\s*$/i.test(sp.name_en)) sp.name_en = `${sp.name_en.trim().replace(new RegExp(`\\s*[-–]?\\s*${blk.id}\\s*block$`, "i"), "")} (${blockShort(blk)})`;
    }
    const c = changes(); $("save").disabled = true; $("save").textContent = "Saving…";
    try {
      for (const t of ["photo_points", "start_points", "rooms", "walkways", "outdoor", "floors", "blocks"]) if (c.deletes[t].length) { const { error } = await A.sb.from(T(t)).delete().in("id", c.deletes[t]); if (error) throw error; }
      for (const t of ["blocks", "floors", "rooms", "walkways", "start_points", "photo_points", "outdoor"]) if (c.upserts[t].length) {
        const rows = c.upserts[t].map(x => Object.assign({ id: x.id }, pick(x, TABLES[t])));
        const { error } = await A.sb.from(T(t)).upsert(rows, { onConflict: "id" }); if (error) throw error;
      }
      if (c.settings) { const { error } = await A.sb.from(T("settings")).update({ hospital_name: A.data.settings.hospital_name, hospital_name_ta: A.data.settings.hospital_name_ta }).eq("id", 1); if (error) throw error; }
      const keep = A.sel; await load(); A.sel = keep && list(keep.type).some(x => x.id === keep.id) ? keep : null; renderPlan(); renderInsp();
      const restored = A.restoring; A.restoring = null;
      const counts = `${A.data.rooms.length} rooms · ${A.data.walkways.length} paths · ${A.data.start_points.length} points · ${A.data.outdoor.length} outside items`;
      await makeBackup((restored ? `Restored from Backup ${restored} · ` : `${c.count} change${c.count > 1 ? "s" : ""} · `) + counts);
      toast((restored ? `Backup ${restored} is live again. ` : "Saved. ") + "Visitors see the change the next time they open the map." + (A.tray.length ? ` ${A.tray.length} item${A.tray.length > 1 ? "s" : ""} still in the tray (not saved until placed).` : ""));
    } catch (err) {
      const m = String(err.message || err);
      toast(/row-level security/.test(m) ? "Save failed: you are no longer signed in as the admin. Sign out, sign in again, then save." : "Save failed: " + m, true);
      updateSave();
    }
  });
  window.addEventListener("beforeunload", e => { if (A.data && changes().count) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- mode ---------- */
  function setMode(m) {
    A.mode = m;
    for (const k of ["layout", "events", "qr", "backups"]) { $("m-" + k).setAttribute("aria-pressed", m === k); $(k + "View").hidden = m !== k; }
    $("layoutTools").hidden = m !== "layout"; $("save").hidden = m !== "layout"; if ($("publish")) $("publish").hidden = m !== "layout";
    if (m === "events") renderEvents();
    if (m === "qr") renderQr();
    if (m === "backups") renderBackups();
    renderTray();
  }
  $("m-backups").addEventListener("click", () => setMode("backups"));

  /* ---------- backups ----------
     Every Save stores the whole layout as the next numbered backup (Backup 1, 2, 3 …); only the
     newest `backup_keep` are kept (default 1, 0 = off). Any kept backup can be loaded back into the
     map to check, or made live straight away (which is itself a Save, so it is backed up too). */
  const snapTables = () => Object.fromEntries(Object.keys(TABLES).map(t => [t, A.data[t].map(x => Object.assign({ id: x.id }, pick(x, TABLES[t])))]));
  async function makeBackup(note) {
    if (!A.backupsReady) return;
    const keep = Math.max(0, parseInt(A.data.settings.backup_keep ?? 1) || 0);
    const { data: last } = await A.sb.from("nav_backups").select("n").order("n", { ascending: false }).limit(1);
    const n = ((last && last[0] && last[0].n) || 0) + 1;
    if (keep > 0) {
      const snapshot = { settings: { hospital_name: A.data.settings.hospital_name, hospital_name_ta: A.data.settings.hospital_name_ta }, ...snapTables() };
      const { error } = await A.sb.from("nav_backups").insert({ n, created_by: A.user?.email || "", note, snapshot });
      if (error) { toast("Saved, but the backup could not be stored: " + error.message, true); return; }
    }
    await A.sb.from("nav_backups").delete().lte("n", n - keep);
  }
  async function renderBackups() {
    $("bk-keep").value = A.data ? (A.data.settings.backup_keep ?? 1) : 1;
    const body = $("bkbody");
    if (!A.backupsReady) { body.innerHTML = '<tr><td colspan="5">Backups are not set up in the database yet (run supabase/objects_backups.sql).</td></tr>'; return; }
    body.innerHTML = '<tr><td colspan="5">Loading…</td></tr>';
    const { data, error } = await A.sb.from("nav_backups").select("id,n,created_at,created_by,note").order("n", { ascending: false });
    if (error) { body.innerHTML = `<tr><td colspan="5">${esc(error.message)}</td></tr>`; return; }
    body.innerHTML = data.length ? data.map((b, i) => `<tr class="bkrow"><td><b>Backup ${b.n}</b>${i === 0 ? ' <span class="pill">latest = live</span>' : ""}</td><td>${esc(new Date(b.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }))}</td>
      <td>${esc(b.created_by || "")}</td><td>${esc(b.note || "")}</td>
      <td class="bkbtns"><button class="tbtn" data-bkload="${b.id}">Load into map</button><button class="tbtn primaryish" data-bklive="${b.id}">Go live</button></td></tr>`).join("")
      : '<tr><td colspan="5">No backups yet. The next Save on the Map makes Backup 1.</td></tr>';
  }
  async function loadBackup(id) {
    const { data, error } = await A.sb.from("nav_backups").select("n,snapshot").eq("id", id).single();
    if (error) { toast("Could not open the backup: " + error.message, true); return null; }
    const sn = data.snapshot || {};
    for (const t of Object.keys(TABLES)) A.data[t] = JSON.parse(JSON.stringify(sn[t] || (t === "photo_points" && !A.photosReady ? [] : A.data[t])));
    if (sn.settings) Object.assign(A.data.settings, sn.settings);
    A.data.floors.sort(floorOrder); A.data.blocks.sort((a, b) => (a.sort || 0) - (b.sort || 0));
    if (!A.data.floors.some(f => f.id === A.floor)) A.floor = GROUND();
    A.block = null; A.sel = null; setMode("layout"); renderTabs(); fitView(); renderPlan(); renderInsp(); updateSave();
    return data.n;
  }
  $("bkbody").addEventListener("click", async e => {
    const ld = e.target.closest("[data-bkload]"), lv = e.target.closest("[data-bklive]");
    if (!ld && !lv) return;
    if (A.data && changes().count && !confirm("You have unsaved changes on the map. Replace them with this backup?")) return;
    const n = await loadBackup((ld || lv).dataset.bkload || (ld || lv).dataset.bklive);
    if (n == null) return;
    if (lv) { A.restoring = n; $("save").click(); }
    else toast(`Backup ${n} loaded into the map (not live yet). Check it, then press Save to make it live — or reload the page to discard.`);
  });
  $("bk-keep-save").addEventListener("click", async () => {
    const v = Math.max(0, Math.min(50, parseInt($("bk-keep").value) || 0));
    const { error } = await A.sb.from("nav_settings").update({ backup_keep: v }).eq("id", 1);
    if (error) { toast("Could not save the setting: " + error.message, true); return; }
    A.data.settings.backup_keep = v; A.orig.settings.backup_keep = v;
    if (A.backupsReady) { const { data } = await A.sb.from("nav_backups").select("n").order("n", { ascending: false }).limit(1); const top = (data && data[0] && data[0].n) || 0; await A.sb.from("nav_backups").delete().lte("n", top - v); }
    toast(v ? `Keeping the newest ${v} backup${v > 1 ? "s" : ""}.` : "Backups are off: nothing is kept.");
    renderBackups();
  });
  $("m-layout").addEventListener("click", () => setMode("layout"));
  $("m-events").addEventListener("click", () => setMode("events"));
  $("m-qr").addEventListener("click", () => {
    if (A.data && changes().count) { toast("Save or undo your map changes first.", true); return; }
    setMode("qr");
  });

  /* ---------- toolbar ---------- */
  // Two levels of editing: the SITE plan (blocks, roads, gates, parking, outdoor paths) and, after
  // "Edit block", the inside of ONE block on one of its floors (rooms, lifts, stairs, paths, entrances).
  const curBlock = () => (A.block && A.data.blocks.find(b => b.id === A.block)) || null;
  function renderTabs() {
    const b = curBlock();
    const out = !b && A.outside;
    $("back-site").disabled = !b && !out; $("crumb-sep").hidden = !b && !out; $("crumb-block").hidden = !b && !out; $("crumb-block").textContent = b ? b.name_en : out ? "Outside" : "";
    $("ftabs").hidden = !b; $("add-floor").hidden = !b; $("add-bldg").hidden = !!b || out || !A.blocksReady; $("edit-out").hidden = !!b || out;
    if (b) $("ftabs").innerHTML = floorsOfBlock(b).map(fid => { const f = A.data.floors.find(x => x.id === fid) || {}; const lab = fid === GROUND() ? "Ground" : ordinal(f.level) + " floor";
      return `<button data-f="${esc(fid)}" aria-pressed="${fid === A.floor}" title="${esc(f.name_en || lab)}">${esc(lab)}</button>`; }).join("");
    $("planhint").textContent = b ? "Inside the block: add, move, crop or delete rooms · drag the blue dot to a room's door · scroll to zoom · drag empty space to pan · 1 square = 2.5 m"
      : out ? "Outside: click any road, parking, gate, arch, garden or entrance to select it · drag to move · handles to crop · Delete removes · Ctrl+Z undoes"
      : "Site plan: click a block to select it, double-click to edit inside it · drag a block to move it with everything in it · Edit outside for roads, parking and gates";
    renderMenu();
  }
  $("ftabs").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; A.floor = b.dataset.f; A.sel = null; renderTabs(); fitView(); renderPlan(); renderInsp(); });
  $("back-site").addEventListener("click", () => leaveBlock());
  function enterOutside() { A.outside = true; A.block = null; A.floor = GROUND(); A.sel = null; A.confirmDel = false; renderTabs(); fitView(); renderPlan(); renderInsp(); }
  $("edit-out").addEventListener("click", enterOutside);
  $("undo").addEventListener("click", () => undo());
  function enterBlock(id) {
    A.outside = false; A.block = id; A.floor = GROUND(); A.sel = null; A.confirmDel = false; A.blockQ = "";
    renderTabs(); fitView(); renderPlan(); renderInsp();
  }
  function leaveBlock() { A.outside = false; A.block = null; A.floor = GROUND(); A.sel = null; A.confirmDel = false; renderTabs(); fitView(); renderPlan(); renderInsp(); }
  // Is this item edited at the current level? (Everything else is drawn faded and can't be clicked.)
  function editable(type, o) {
    const b = curBlock(), G = GROUND();
    // Site plan: whole blocks only. Outside: every outdoor object plus the doors on the ground floor.
    if (!b && !A.outside) return type === "blocks";
    if (!b) return (type === "outdoor" && o.kind !== "plate" && !INSIDE_KINDS.has(o.kind)) || (type === "walkways" && o.kind === "outdoor" && o.floor_id === G)
      || ((type === "start_points" || type === "photo_points") && o.floor_id === G);
    if (type === "outdoor" && INSIDE_KINDS.has(o.kind)) return o.floor_id === A.floor && (A.floor !== G || inBlock(b, o, 2));
    if (type === "blocks" || type === "outdoor") return false;
    if (type === "walkways" && o.kind === "outdoor") return false;
    return o.floor_id === A.floor && (A.floor !== G || inBlock(b, o, 2));
  }
  const centre = () => {
    const c = { x: snap(A.vb.x + A.vb.w / 2), z: snap(A.vb.y + A.vb.h / 2) }, b = curBlock();
    if (b && !inBlock(b, c)) return { x: snap(b.x + b.w / 2), z: snap(b.z + b.d / 2) };   // new things land inside the block being edited
    return c;
  };
  function uniqueCode(base, type, self) {
    const all = [...A.data[type], ...(A.tray || []).filter(x => x.t === type).flatMap(x => [x.o, ...x.extra])];
    let c = base || "block", n = 2; while (all.some(x => x !== self && x.code === c)) c = `${base}-${n++}`; return c;
  }
  const GROUND = () => (A.data.floors.find(f => !f.block_id && f.level === 0) || A.data.floors[0]).id;
  const floorBlock = fid => (A.data.floors.find(f => f.id === fid) || {}).block_id || null;
  const inBlock = (b, o, pad = 0) => { const cx = o.x + (o.w || 0) / 2, cz = o.z + (o.d || 0) / 2; return cx >= b.x - pad && cx <= b.x + b.w + pad && cz >= b.z - pad && cz <= b.z + b.d + pad; };
  const blockAt = p => A.data.blocks.find(b => inBlock(b, p)) || null;
  // The block a new item on the current floor belongs to: the floor's own block, or (ground) the block under the point.
  const blockForNew = p => curBlock() || (floorBlock(A.floor) ? A.data.blocks.find(b => b.id === floorBlock(A.floor)) : blockAt(p));
  const floorsOfBlock = b => [GROUND(), ...A.data.floors.filter(f => f.block_id === b.id).sort((x, y) => x.level - y.level).map(f => f.id)];
  // "B Block – Cardiac" → "B Block" (used in entrance / exit names, e.g. "Main Entrance (B Block)")
  const blockShort = b => `${b.id} Block`;
  // Two rooms are on the same sheet when they're on the same floor and (on the shared ground floor) in the same block.
  const sameSheet = (a, b) => a.floor_id === b.floor_id && (a.floor_id !== GROUND() || blockAt(a) === blockAt(b));
  const roomInBlock = (b, r) => r.floor_id === GROUND() ? inBlock(b, r, 2) : floorBlock(r.floor_id) === b.id;
  // A sensible first facing for a gate (degrees, 0 = down the plan): away from the middle of its block.
  function autoGateRot(p) { const b = blockAt(p) || A.data.blocks[0]; if (!b) return 0; const dx = p.x - (b.x + b.w / 2), dz = p.z - (b.z + b.d / 2);
    return Math.abs(dx) / b.w > Math.abs(dz) / b.d ? (dx > 0 ? 270 : 90) : (dz > 0 ? 0 : 180); }
  const gateRot = p => (p.rot != null ? p.rot : autoGateRot(p));
  const mainEntranceOf = b => A.data.start_points.find(p => p.kind === "entrance" && p.is_main && p.floor_id === GROUND() && inBlock(b, p, 4));

  // + Add menu
  const menu = $("add-menu");
  // Line icons for the + Add menu and the tray (no emoji).
  const SV = (d, extra = "") => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
  const ICON = {
    room: SV('<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M14 19v-4h4"/>'),
    lift: SV('<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 3v18M8.5 9l1.5-2 1.5 2M12.5 15l1.5 2 1.5-2"/>'),
    stairs: SV('<path d="M4 20h4v-4h4v-4h4V8h4"/>'),
    restroom: SV('<circle cx="8" cy="5" r="1.6"/><circle cx="16" cy="5" r="1.6"/><path d="M8 8v12M5.5 9h5M16 8l-3 7h6l-3-7M16 15v5M12 3v18"/>'),
    waiting: SV('<path d="M6 11V6h7v5M5 11h10v3H5zM6 14v5M14 14v5M17 9v10M17 13h3"/>'),
    stall: SV('<path d="M4 10h16M5 10V6h14v4M5 10v9h14v-9M9 19v-5h6v5"/>'),
    wall: SV('<path d="M3 10h18v4H3zM8 10v4M14 10v4"/>'),
    path: SV('<path d="M4 18c4-1 6-4 8-7s4-5 8-6" stroke-dasharray="2.5 2.5"/>'),
    ramp: SV('<path d="M3 19h18L3 11z"/>'),
    entrance: SV('<path d="M5 20V5h3M5 20h14"/><path d="M8 20A12 12 0 0 1 20 8" stroke-dasharray="2 2"/><path d="M8 20V8"/>'),
    exit: SV('<path d="M6 20V4h8v4M14 16v4H6"/><path d="M11 12h10M18 9l3 3-3 3"/>'),
    kiosk: SV('<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18v2M18 14h2"/>'),
    balcony: SV('<rect x="3" y="4" width="18" height="16"/><rect x="7" y="8" width="10" height="8" stroke-dasharray="2 1.5"/>'),
    shrine: SV('<path d="M7 21h10M8 21V9h8v12M8 9a4 4 0 0 1 8 0M12 3v2"/>'),
    busts: SV('<circle cx="7" cy="9" r="2.2"/><circle cx="17" cy="9" r="2.2"/><path d="M3.5 16c.6-2.5 2-3.5 3.5-3.5s2.9 1 3.5 3.5M13.5 16c.6-2.5 2-3.5 3.5-3.5s2.9 1 3.5 3.5M2 18h20"/>'),
    road: SV('<path d="M7 21 9 3M17 21 15 3M12 5v2M12 11v2M12 17v2"/>'),
    parking: SV('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M10 17V7h3a3 3 0 0 1 0 6h-3"/>'),
    arch: SV('<path d="M3 21V9M7 21V9M17 21V9M21 21V9M2 9h20M5 9a7 5 0 0 1 14 0"/>'),
    gate: SV('<path d="M4 20V6M20 20V6M4 9h16M8 9v11M12 9v11M16 9v11"/>'),
    lawn: SV('<path d="M5 20c0-6 3-11 7-13 4 2 7 7 7 13zM12 7v13"/>'),
    site: SV('<rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="3 2"/>'),
    photo: SV('<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 8"/>'),
  };
  const MENU_BLOCK = [["Inside this block", null], ["room", 1, "Room", "Consultation, ward, counter…"], ["lift", 1, "Lift", "Linked on every floor"], ["stairs", 1, "Staircase", "Up and down flights · linked on every floor"],
    ["restroom", 1, "Restroom", ""], ["waiting", 1, "Waiting area", "Open hall with seating"], ["stall", 1, "Stall / counter", "Booth with a counter"], ["wall", 1, "Wall", "Drag on the plan to draw"], ["path", 1, "Walking path", "Drag on the plan to draw"], ["ramp", 1, "Ramp", ""],
    ["Doors & points", null], ["entrance", 1, "Entrance", "Door with its swing · turn it to face out"], ["exit", 1, "Fire / emergency exit", ""], ["kiosk", 1, "QR / You-are-here point", ""],
    ["Objects", null], ["balcony", 1, "Balcony / upper gallery", "Railing at first-floor height"],
    ["shrine", 1, "Selva Ganapathi shrine", "Glass cabinet with the photo"], ["busts", 1, "PSG founders' busts", "Above a doorway"]];
  const MENU_SITE = [["Outside the blocks", null], ["road", 1, "Road", "Drag joints, + to bend"], ["parking", 1, "Parking area", "Car or bike parking"],
    ["arch", 1, "Entrance arch", "Campus gateway"], ["gate", 1, "Gate", ""], ["lawn", 1, "Garden / lawn", ""], ["site", 1, "Site boundary", "Extend the campus"]];
  function renderMenu() {
    menu.innerHTML = (curBlock() ? MENU_BLOCK : MENU_SITE).map(([k, ic, l, sub]) => ic === null ? `<div class="amhead">${esc(k)}</div>`
      : `<button role="menuitem" data-add="${k}"><span class="ami">${ICON[k] || ""}</span><span>${esc(l)}${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`).join("");
  }
  $("add-btn").addEventListener("click", e => { e.stopPropagation(); menu.hidden = !menu.hidden; $("add-btn").setAttribute("aria-expanded", !menu.hidden); });
  document.addEventListener("click", e => { if (!e.target.closest(".addmenu")) { menu.hidden = true; $("add-btn").setAttribute("aria-expanded", "false"); } });
  const PRESET = { room: ["New room", "", "amenities", 5, 4], lift: ["New lift", "Lift", "lift", 2.5, 2.5], stairs: ["New staircase", "Staircase", "stairs", 5, 3], restroom: ["New restroom", "Restroom (Male)", "restroom", 5, 4], waiting: ["New waiting area", "Waiting Area", "opd", 7, 5], stall: ["New stall / counter", "", "stall", 3.5, 2] };
  menu.addEventListener("click", e => {
    const b = e.target.closest("[data-add]"); if (!b) return;
    menu.hidden = true; const k = b.dataset.add, c = centre();
    if (PRESET[k]) {
      const [title, name, cat, len, br] = PRESET[k];
      $("nb-title").textContent = title; $("nb-name").value = name; $("nb-cat").value = cat; $("nb-len").value = len; $("nb-br").value = br;
      $("nb-allwrap").hidden = !(cat === "lift" || cat === "stairs") || !blockForNew(c);
      $("newBlock").hidden = false; $("nb-name").focus(); $("nb-name").select(); return;
    }
    if (k === "ramp") { const o = { id: uid(), floor_id: A.floor, name: "Ramp", kind: "ramp", x: 0, z: 0, w: 6, d: 1.5 }; toTray("walkways", o); return; }
    if (k === "path" || k === "wall") { A.drawMode = k === "wall" ? "wall" : true; document.body.classList.add("drawing");
      toast(k === "wall" ? "Drag on the plan to draw the wall (Esc to cancel). It is made 30 cm thick along the direction you drag." : "Drag on the plan to draw the walking path (Esc to cancel). Overlap it with the corridor it joins."); return; }
    if (k === "balcony") { toTray("outdoor", { id: uid(), floor_id: A.floor, kind: "balcony", name: "Balcony", x: 0, z: 0, w: 8, d: 1.2, meta: { open: "S", elev: 1.35 } }); return; }
    if (["parking", "road", "gate", "lawn", "site", "arch"].includes(k) && !curBlock() && !A.outside) enterOutside();
    if (k === "parking") { openParking(); return; }
    if (["road", "gate", "lawn", "site", "arch"].includes(k)) {
      goGround();
      let o;
      if (k === "road") {
        o = { id: uid(), floor_id: GROUND(), kind: "road", name: "Road", points: [[-10, 0], [0, 0], [10, 0]], width: 2.6, x: 0, z: 0, w: 1, d: 1 }; roadBox(o);
        toTray("outdoor", o); return;
      }
      if (k === "site") {
        if (A.data.outdoor.some(x => x.kind === "site")) { select("outdoor", A.data.outdoor.find(x => x.kind === "site").id); toast("The site boundary already exists: drag its edges outward to extend the campus.", true); return; }
        const bb = floorBounds(GROUND()); o = { id: uid(), floor_id: GROUND(), kind: "site", name: "Site boundary", x: r2(bb.x0 - 4), z: r2(bb.z0 - 4), w: r2(bb.x1 - bb.x0 + 8), d: r2(bb.z1 - bb.z0 + 8) };
        A.data.outdoor.push(o); fitView(); select("outdoor", o.id); toast("Site boundary added: drag its edges outward — the ring road moves out with it."); return;
      }
      const sz = { gate: [3.2, 0.6], lawn: [8, 5], arch: [8, 1.4] }[k];
      o = { id: uid(), floor_id: GROUND(), kind: k, name: { gate: "Gate", lawn: "Garden", arch: "Entrance arch" }[k], x: 0, z: 0, w: sz[0], d: sz[1], meta: k === "arch" ? { title: "PSG Hospitals", subtitle: "PSG IMSR" } : null };
      toTray("outdoor", o); return;
    }
    if (k === "photo" || k === "shrine" || k === "busts") {
      if (!A.photosReady) { toast("Photo points are not set up in the database yet (run supabase/photo_points.sql).", true); return; }
      const o = k === "shrine" ? { title: "Selva Ganapathi", w: 0.5, style: "shrine", image_url: "/assets/selva-ganapathi.jpg", elev: 0 }
        : k === "busts" ? { title: "PSG Founders", w: 1.7, style: "ledge", image_url: "/assets/founders-busts.jpg", elev: 0.68 }
        : { title: "", w: 0.6, style: "frame", image_url: "", elev: 0 };
      toTray("photo_points", { id: uid(), floor_id: A.floor, x: 0, z: 0, rot: 0, active: true, ...o }); return;
    }
    // entrance / exit / kiosk
    const blk = blockForNew(c), needMain = k === "entrance" && A.floor === GROUND() && blk && !mainEntranceOf(blk);
    const bn = blk ? ` (${blockShort(blk)})` : "";
    const o = { id: uid(), code: "", floor_id: A.floor, kind: k, name_en: (k === "exit" ? "Emergency Exit" : k === "entrance" ? (needMain ? "Main Entrance" : "Entrance") : "QR point") + bn, name_ta: "", x: 0, z: 0, direction: "both", is_main: !!needMain, photo_url: "", _auto: true };
    o.code = uniqueCode(slug(o.name_en), "start_points", o);
    toTray("start_points", o);
  });

  /* ---------- placement tray ----------
     New things do not land at random: each waits in the tray (top-left of the plan) until it is
     dragged onto the plan (or ⊕ drops it in the middle of the view). Then it is selected for sizing. */
  function trayLabel(t, o) {
    if (t === "rooms") return [(CATEGORIES[o.category] || {}).en || "Room", o.name_en, `${(o.w * M).toFixed(1)} × ${(o.d * M).toFixed(1)} m`, ICON[{ lift: "lift", stairs: "stairs", restroom: "restroom", stall: "stall" }[o.category] || "room"]];
    if (t === "walkways") return ["Ramp", o.name, `${(o.w * M).toFixed(1)} × ${(o.d * M).toFixed(1)} m`, ICON.ramp];
    if (t === "start_points") return [START_KIND[o.kind], o.name_en, "", ICON[o.kind] || ICON.entrance];
    if (t === "photo_points") return ["Object", o.title || "Untitled", PHOTO_STYLES[o.style].split(" (")[0], ICON[o.style === "shrine" ? "shrine" : o.style === "ledge" ? "busts" : "photo"]];
    const meta = o.meta || {};
    return [OUT_KINDS[o.kind] || "Item", o.name, o.kind === "parking" ? `${meta.type === "bike" ? "Bike" : "Car"} parking · ${(o.w * M).toFixed(0)} × ${(o.d * M).toFixed(0)} m` : o.points ? "road" : `${(o.w * M).toFixed(1)} × ${(o.d * M).toFixed(1)} m`,
      ICON[o.kind] || ICON.lawn];
  }
  A.tray = [];
  function toTray(t, o, extra = []) {
    A.tray.push({ key: uid(), t, o, extra }); A.trayMin = false; renderTray();
    const [kind] = trayLabel(t, o);
    toast(`${kind} is in the tray (top-left): drag it onto the plan where it belongs.`);
  }
  function renderTray() {
    const box = $("tray"); if (!box) return;
    box.hidden = !A.tray.length || A.mode !== "layout";
    box.classList.toggle("min", !!A.trayMin); $("traymin").textContent = A.trayMin ? `To place (${A.tray.length}) ▸` : "▾";
    $("traylist").innerHTML = A.tray.map(en => { const [kind, name, sub, ic] = trayLabel(en.t, en.o);
      return `<li data-tk="${en.key}" title="Drag onto the plan"><span class="ti">${ic}</span><span class="tn">${esc(name || kind)}<small>${esc([name && name !== kind ? kind : "", sub].filter(Boolean).join(" · "))}</small></span><button type="button" data-tmid="${en.key}" title="Place in the middle of the view" aria-label="Place in the middle">+</button><button type="button" data-tdel="${en.key}" title="Remove from the tray" aria-label="Remove">×</button></li>`; }).join("");
  }
  const SITE_KINDS = new Set(["road", "parking", "gate", "lawn", "arch", "site", "driveway", "portico", "courtyard", "path"]);
  function placeFromTray(key, p) {
    const i = A.tray.findIndex(x => x.key === key); if (i < 0) return;
    const { t, o, extra } = A.tray[i], site = t === "outdoor" && SITE_KINDS.has(o.kind), b = curBlock();
    if (site && b) { toast("Outside items go on the site plan: press “Site plan”, then drag it from the tray.", true); return; }
    if (!site && b && !inBlock(b, { x: p.x, z: p.z, w: 0, d: 0 })) { toast(`Drop it inside ${b.name_en} (the dashed outline).`, true); return; }
    if (!site && !b && t !== "outdoor") { toast("Open the block first (double-click it, or Edit block →), then drag this inside it.", true); return; }
    if (site && !A.outside) { A.outside = true; renderTabs(); }
    o.floor_id = site ? GROUND() : A.floor;
    if (o.points) { const cx = o.points.reduce((a, q) => a + q[0], 0) / o.points.length, cz = o.points.reduce((a, q) => a + q[1], 0) / o.points.length;
      o.points = o.points.map(([x, z]) => [r2(snap(x - cx + p.x)), r2(snap(z - cz + p.z))]); roadBox(o); }
    else if ("w" in o && "d" in o && t !== "photo_points") { o.x = r2(snap(p.x - o.w / 2)); o.z = r2(snap(p.z - o.d / 2)); }
    else { o.x = r2(snap(p.x)); o.z = r2(snap(p.z)); }
    for (const cp of extra) { cp.x = o.x; cp.z = o.z; }
    if (t === "rooms") autoDoor(o);
    A.tray.splice(i, 1); A.data[t].push(o, ...extra);
    if (t === "walkways") { A.showWalk = true; $("show-walk").checked = true; }
    renderTray(); select(t, o.id, t === "start_points");
    toast(t === "rooms" ? "Placed. Crop it with the handles and drag the blue dot to its door, then Save." : t === "start_points" ? "Placed: drag the dot exactly onto the doorway." : t === "photo_points" ? "Placed: turn it to face the corridor with “Facing”." : "Placed: drag it or its handles to adjust, then Save.");
  }
  $("traymin").addEventListener("click", () => { A.trayMin = !A.trayMin; renderTray(); });
  $("traylist").addEventListener("click", e => {
    const m = e.target.closest("[data-tmid]"); if (m) { placeFromTray(m.dataset.tmid, centre()); return; }
    const d = e.target.closest("[data-tdel]"); if (d) { A.tray = A.tray.filter(x => x.key !== d.dataset.tdel); renderTray(); }
  });
  $("traylist").addEventListener("pointerdown", e => {
    const li = e.target.closest("li[data-tk]"); if (!li || e.target.closest("button")) return;
    e.preventDefault();
    const en = A.tray.find(x => x.key === li.dataset.tk), ghost = document.createElement("div");
    ghost.className = "trayghost"; ghost.textContent = trayLabel(en.t, en.o)[1] || trayLabel(en.t, en.o)[0]; document.body.appendChild(ghost);
    const mv = ev => { ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px"; }; mv(e);
    const up = ev => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); ghost.remove();
      const r = svg.getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom && !document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tray")) placeFromTray(en.key, toWorld(ev));
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });

  /* ---------- parking area ---------- */
  function openParking() {
    $("parkModal").hidden = false; syncParking(); $("pk-name").focus();
  }
  function parkSize() {
    const mode = $("pk-mode").value;
    if (mode === "lb") return [parseFloat($("pk-len").value), parseFloat($("pk-br").value)];
    const a = parseFloat($("pk-area").value), m2 = mode === "cent" ? a * SQFT_PER_CENT / SQFT_PER_M2 : a / SQFT_PER_M2;
    const L = Math.sqrt(m2 * 1.6); return [r2(L), r2(m2 / L)];           // a 1.6 : 1 rectangle of that area
  }
  const parkType = () => (document.querySelector('input[name="pk-type"]:checked') || {}).value || "car";
  // Rough capacity: car bays 2.6 m wide in 7.25 m rows (with aisle); two-wheeler bays 1.05 m in 3 m rows.
  const parkCap = (L, B, type) => type === "bike" ? Math.floor((L - 0.5) / 1.05) * Math.max(1, Math.floor((B - 0.4) / 3)) : Math.floor((L - 0.5) / 2.6) * Math.max(1, Math.floor((B - 0.4) / 7.25));
  function syncParking(e) {
    const mode = $("pk-mode").value; $("pk-areawrap").hidden = mode === "lb"; $("pk-lbwrap").hidden = mode !== "lb";
    if (e && e.target.name === "pk-type") { const nm = $("pk-name"); if (/^(car|bike) parking$|^parking$/i.test(nm.value.trim())) nm.value = parkType() === "bike" ? "Bike parking" : "Car parking"; }
    const [L, B] = parkSize();
    $("pk-fit").textContent = !(L >= 4 && B >= 4) ? "Give a size of at least 4 m × 4 m." : `${L.toFixed(1)} m × ${B.toFixed(1)} m (${areaText(L / M, B / M)}) · about ${parkCap(L, B, parkType())} ${parkType() === "bike" ? "two-wheeler" : "car"} bays.`;
  }
  $("pkForm").addEventListener("input", syncParking);
  $("pkForm").addEventListener("change", syncParking);
  $("pk-cancel").addEventListener("click", () => ($("parkModal").hidden = true));
  $("pkForm").addEventListener("submit", e => {
    e.preventDefault();
    const [L, B] = parkSize(); if (!(L >= 4 && B >= 4)) { toast("Give a size of at least 4 m × 4 m.", true); return; }
    goGround(); $("parkModal").hidden = true;
    toTray("outdoor", { id: uid(), floor_id: GROUND(), kind: "parking", name: $("pk-name").value.trim() || "Parking", x: 0, z: 0, w: r2(L / M), d: r2(B / M), meta: { type: parkType() } });
  });

  function goGround() { if (A.floor !== GROUND()) { A.floor = GROUND(); A.sel = null; renderTabs(); fitView(); renderPlan(); renderInsp(); } }
  // New room / lift / stairs / restroom: label, category, length x breadth (metres); it appears in the middle of the view, selected, ready to drag.
  function refreshCatSelect() { $("nb-cat").innerHTML = Object.entries(CATEGORIES).map(([k, c]) => opt(k, "amenities", c.en)).join(""); }
  refreshCatSelect();
  $("nb-cat").addEventListener("change", () => { const v = $("nb-cat").value; $("nb-allwrap").hidden = !(v === "lift" || v === "stairs") || !blockForNew(centre()); });
  $("nb-cancel").addEventListener("click", () => ($("newBlock").hidden = true));
  $("nbForm").addEventListener("submit", e => {
    e.preventDefault();
    const name = $("nb-name").value.trim(), len = parseFloat($("nb-len").value), br = parseFloat($("nb-br").value), cat = $("nb-cat").value;
    if (!name || !(len >= 1.5) || !(br >= 1.5)) { toast("Give it a name and a size of at least 1.5 m.", true); return; }
    if (A.data.rooms.some(r => sameSheet(r, { floor_id: A.floor, ...centre(), w: 0, d: 0 }) && r.name_en.trim().toLowerCase() === name.toLowerCase())) { toast(`“${name}” already exists on this floor — use a unique name, e.g. “${name} 2”.`, true); return; }
    const w = r2(len / M), d = r2(br / M), c = centre();
    const mk = floor => ({ id: uid(), code: "", floor_id: floor, name_en: name, name_ta: "", category: cat, x: r2(snap(c.x - w / 2)), z: r2(snap(c.z - d / 2)), w, d,
      door_side: "S", door_pos: 0.5, door_width: Math.min(1.4, Math.max(0.6, Math.min(w, d) * 0.6)), link_group: null, keywords: "", searchable: !["lift", "stairs", "garden", "service"].includes(cat), room_no: null, _auto: true, _new: true });
    const o = mk(A.floor); o.code = uniqueCode(slug(name), "rooms", o);
    const blk = blockForNew(c), extra = [];
    if ((cat === "lift" || cat === "stairs") && blk && $("nb-all").checked) {
      o.link_group = o.code;
      for (const f of floorsOfBlock(blk).filter(f => f !== A.floor)) {
        const cp = { ...mk(f), door_side: o.door_side, door_pos: o.door_pos, link_group: o.code, _new: false };
        cp.code = uniqueCode(`${o.code}-${f.toLowerCase()}`, "rooms", cp);
        if (extra.some(x => x.code === cp.code)) cp.code += "-" + extra.length;
        extra.push(cp);
      }
    }
    $("newBlock").hidden = true; toTray("rooms", o, extra);
  });

  // New building block: id, name, floors above ground, footprint.
  $("add-bldg").addEventListener("click", () => {
    const used = new Set(A.data.blocks.map(b => b.id));
    let L = "B"; for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); if (!used.has(c)) { L = c; break; } }
    $("bg-id").value = L; $("bg-name").value = `${L} Block`; showSide(); $("newBldg").hidden = false; $("bg-name").focus(); $("bg-name").select();
  });
  $("bg-cancel").addEventListener("click", () => ($("newBldg").hidden = true));
  const sqftOf = () => { const v = parseFloat($("bg-area").value), u = $("bg-unit").value; return !(v > 0) ? 0 : u === "cent" ? v * SQFT_PER_CENT : u === "sqm" ? v * SQFT_PER_M2 : v; };
  const showSide = () => { const ft = sqftOf(), m = Math.sqrt(ft / SQFT_PER_M2); $("bg-side").textContent = ft ? `≈ ${Math.round(ft).toLocaleString("en-IN")} sq ft = ${(ft / SQFT_PER_CENT).toFixed(1)} cents → starts as a ${m.toFixed(1)} m × ${m.toFixed(1)} m square.` : ""; };
  ["input", "change"].forEach(ev => { $("bg-area").addEventListener(ev, showSide); $("bg-unit").addEventListener(ev, showSide); });
  $("bgForm").addEventListener("submit", e => {
    e.preventDefault();
    const id = $("bg-id").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""), name = $("bg-name").value.trim(), n = Math.max(0, Math.min(30, parseInt($("bg-floors").value, 10) || 0));
    const ft = sqftOf();
    if (!id || !name) { toast("Give the block a letter and a name.", true); return; }
    if (A.data.blocks.some(b => b.id === id)) { toast(`Block ${id} already exists.`, true); return; }
    if (A.data.blocks.some(b => b.name_en.trim().toLowerCase() === name.toLowerCase())) { toast("Another block already has that name.", true); return; }
    if (!(ft >= 1000)) { toast("A block must be at least 1,000 sq ft (about 2.3 cents).", true); return; }
    const side = Math.sqrt(ft / SQFT_PER_M2) / M, G = GROUND(), w = r2(side), d = r2(side);
    let x = 0, z = 0;
    if (A.data.blocks.length) { x = Math.max(...A.data.blocks.map(b => b.x + b.w)) + 8; z = Math.min(...A.data.blocks.map(b => b.z)); }
    else { const b = floorBounds(G); x = b.x1 + 8; z = b.z0; }
    const blk = { id, name_en: name, name_ta: "", storeys: n + 1, x: r2(x), z: r2(z), w, d, sort: A.data.blocks.length };
    A.data.blocks.push(blk);
    A.data.outdoor.push({ id: uid(), floor_id: G, kind: "plate", name, x: blk.x, z: blk.z, w, d });
    for (let lv = 1; lv <= n; lv++) addFloor(blk, lv);
    // keep the new block inside the site boundary (the ring road moves out with it)
    const site = A.data.outdoor.find(o => o.kind === "site");
    if (site) {
      const x0 = Math.min(site.x, blk.x - 4), z0 = Math.min(site.z, blk.z - 4), x1 = Math.max(site.x + site.w, blk.x + blk.w + 4), z1 = Math.max(site.z + site.d, blk.z + blk.d + 4);
      Object.assign(site, { x: r2(x0), z: r2(z0), w: r2(x1 - x0), d: r2(z1 - z0) });
    }
    $("newBldg").hidden = true; A.floor = G; renderTabs(); select("blocks", blk.id); zoomTo(blk);
    toast(`${name} created${n ? ` with ${n} floor${n > 1 ? "s" : ""} above ground` : ""}. Drag it to its spot and pull its edges to the real shape, then press “Edit block →” to add its entrance, rooms and paths.`);
  });
  function addFloor(blk, lv) {
    const f = { id: `${blk.id}${lv}`, level: lv, block_id: blk.id, name_en: `${blk.name_en} · ${ordinal(lv)} Floor`, name_ta: "" };
    A.data.floors.push(f); A.data.floors.sort(floorOrder);
    A.data.outdoor.push({ id: uid(), floor_id: f.id, kind: "plate", name: `${blk.name_en} ${ordinal(lv)}`, x: blk.x, z: blk.z, w: blk.w, d: blk.d });
    blk.storeys = Math.max(blk.storeys || 1, lv + 1);
    return f;
  }
  // + Floor: a new top floor for the block of this floor (or the selected / only block), with its lifts and stairs copied up.
  $("add-floor").addEventListener("click", () => {
    const fb = A.block || floorBlock(A.floor), sb = A.sel && A.sel.type === "blocks" ? A.sel.id : null;
    const blk = A.data.blocks.find(b => b.id === (fb || sb)) || (A.data.blocks.length === 1 ? A.data.blocks[0] : null);
    if (!blk) { toast("Select a block first (click its name on the Ground plan), then press + Floor.", true); return; }
    const below = floorsOfBlock(blk), top = Math.max(0, ...A.data.floors.filter(f => f.block_id === blk.id).map(f => f.level));
    const f = addFloor(blk, top + 1), from = below[below.length - 1];
    let n = 0;
    for (const r of A.data.rooms.filter(r => r.floor_id === from && (r.category === "lift" || r.category === "stairs") && (from !== GROUND() || inBlock(blk, r)))) {
      if (!r.link_group) r.link_group = r.code;
      const cp = { ...r, id: uid(), floor_id: f.id, _new: false }; cp.code = uniqueCode(`${r.link_group}-${f.id.toLowerCase()}`, "rooms", cp); A.data.rooms.push(cp); n++;
    }
    A.block = blk.id; A.floor = f.id; A.sel = null; renderTabs(); fitView(); renderPlan(); renderInsp(); updateSave();
    toast(`${f.name_en} added (blank sheet)${n ? `, with ${n} lift${n > 1 ? "s" : ""} / staircase${n > 1 ? "s" : ""} copied from below` : ""}. Add rooms and walking paths, then Save.`);
  });
  $("show-walk").addEventListener("change", e => { A.showWalk = e.target.checked; if (!A.showWalk && A.sel?.type === "walkways") A.sel = null; renderPlan(); renderInsp(); });
  function select(type, id, focusName) { A.sel = type ? { type, id } : null; A.confirmDel = false; renderPlan(); renderInsp(); updateSave(); if (focusName) { const n = $("f-name_en"); if (n) n.focus(); } }

  /* ---------- plan (SVG) ---------- */
  function fitView() {
    const cb = curBlock();
    // extra room at the bottom so the hint bar / toasts never sit on the block's south edge
    if (cb) { const pad = 4; A.vb = { x: cb.x - pad, y: cb.z - pad * 1.6, w: cb.w + pad * 2, h: cb.d + pad * 4.2 }; applyVB(); return; }
    const b = floorBounds(A.floor), pad = 3; A.vb = { x: b.x0 - pad, y: b.z0 - pad, w: b.x1 - b.x0 + pad * 2, h: b.z1 - b.z0 + pad * 3.4 }; applyVB(); }
  // A short pick-list of one kind of item (walking paths, entrances…) so even tiny ones are one click away.
  function listSect(title, type, list, label, col) {
    if (!list.length) return "";
    return `<div class="sect"><span class="kicker">${title} (${list.length})</span><ul class="blist">${list.map(o => `<li><button data-pickt="${type}" data-pick2="${o.id}"><i class="sw" style="background:${col}"></i><span>${esc(label(o))}</span></button></li>`).join("")}</ul></div>`;
  }
  function zoomTo(r) { const w = Math.max(A.vb.w * 0.45, 22), h = A.vb.h * (w / A.vb.w); A.vb = { x: r.x + r.w / 2 - w / 2, y: r.z + r.d / 2 - h / 2, w, h }; applyVB(); }
  function applyVB() { svg.setAttribute("viewBox", `${A.vb.x} ${A.vb.y} ${A.vb.w} ${A.vb.h}`); svg.setAttribute("preserveAspectRatio", "xMidYMid meet"); }
  function toWorld(e) { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const r = p.matrixTransform(svg.getScreenCTM().inverse()); return { x: r.x, z: r.y }; }
  const OUTDOOR_FILL = { wall: "#8b8478", balcony: "rgba(122,74,53,.18)", arch: "#ffffff", plate: "#ffffff", portico: "#ece6da", driveway: "#5a5f67", road: "#4a5059", gate: "#e5484d", ramp: "#e2d7bf", lawn: "#cfe5c2", courtyard: "#dcebd0", shaft: "#9aa3ad", parking: "#6a6f77", path: "#e7e1d4" };
  function renderPlan() {
    if (!A.data) return;
    const f = A.floor, sel = A.sel, b = floorBounds(f);
    let h = "";
    for (let x = Math.floor(b.x0 - 4); x <= b.x1 + 4; x++) h += `<line class="${x % 5 ? "p-grid" : "p-grid5"}" x1="${x}" y1="${b.z0 - 4}" x2="${x}" y2="${b.z1 + 4}"/>`;
    for (let z = Math.floor(b.z0 - 4); z <= b.z1 + 4; z++) h += `<line class="${z % 5 ? "p-grid" : "p-grid5"}" x1="${b.x0 - 4}" y1="${z}" x2="${b.x1 + 4}" y2="${z}"/>`;
    // Building plates and outdoor features: context only (not editable here).
    A.data.outdoor.filter(o => o.floor_id === f && o.kind !== "site" && !INSIDE_KINDS.has(o.kind)).sort((a, b2) => (a.kind === "plate" ? 0 : 1) - (b2.kind === "plate" ? 0 : 1)).forEach(o => {
      const pickable = editable("outdoor", o), s = sel && sel.type === "outdoor" && sel.id === o.id;
      if (o.points && o.points.length > 1) {   // curved road: centre line through its joints
        const dpath = smoothPts(o.points).map((q, i) => `${i ? "L" : "M"}${q[0]} ${q[1]}`).join(" ");
        h += `<path class="p-road${s ? " p-sel" : ""}${pickable ? "" : " p-dim"}"${pickable ? ` data-t="outdoor" data-id="${o.id}"` : ""} d="${dpath}" stroke-width="${o.width || 2.6}"/><path class="p-roadc" d="${dpath}"/>`;
        return;
      }
      h += `<rect class="p-out p-${o.kind}${pickable ? " pick" : ""}${s ? " p-sel" : ""}${pickable || o.kind === "plate" ? "" : " p-dim"}"${pickable ? ` data-t="outdoor" data-id="${o.id}"` : ""} x="${o.x}" y="${o.z}" width="${o.w}" height="${o.d}" fill="${OUTDOOR_FILL[o.kind] || "#eee"}" rx="${o.kind === "driveway" ? Math.min(o.d, o.w) / 2 : 0}"/>`;
      if (o.kind !== "plate" && o.kind !== "shaft" && o.kind !== "wall" && o.w > 3) h += `<text class="p-text p-outtxt" x="${o.x + o.w / 2}" y="${o.z + o.d / 2}" font-size="0.6">${esc(o.name)}</text>`;
    });
    if (A.showWalk) A.data.walkways.filter(w => w.floor_id === f).forEach(w => {
      const s = sel && sel.type === "walkways" && sel.id === w.id, ed = editable("walkways", w);
      h += `<rect class="${w.kind === "ramp" ? "p-ramp" : w.kind === "outdoor" ? "p-foot" : "p-walk"}${s ? " p-sel" : ""}${ed ? "" : " p-dim"}"${ed ? ` data-t="walkways" data-id="${w.id}"` : ""} x="${w.x}" y="${w.z}" width="${w.w}" height="${w.d}"/>`;
      if (w.kind === "ramp" && w.w > 2) h += `<text class="p-text p-outtxt" x="${w.x + w.w / 2}" y="${w.z + w.d / 2}" font-size="0.5">RAMP</text>`;
    });
    A.data.outdoor.filter(o => o.floor_id === f && o.kind === "site").forEach(o => {
      const at = A.outside && !curBlock() ? ` data-t="outdoor" data-id="${o.id}"` : "";
      h += `<rect class="p-site${at ? "" : " p-dim"}"${at} x="${o.x}" y="${o.z}" width="${o.w}" height="${o.d}"/>${at ? `<text class="p-sitetag"${at} x="${o.x + 0.4}" y="${o.z + o.d + 1.2}">Site boundary — select and drag its edges to extend</text>` : ""}`;
    });
    // Building blocks: dashed outline + name tag (click the tag to select the block).
    const fbk = floorBlock(f), cb = curBlock();
    A.data.blocks.filter(b => (!fbk || b.id === fbk) && (!cb || b.id === cb.id)).forEach(b => {
      const s = sel && sel.type === "blocks" && sel.id === b.id;
      h += `<rect class="p-bfoot${s ? " p-bsel" : ""}" x="${b.x}" y="${b.z}" width="${b.w}" height="${b.d}"/>`;
      h += `<text class="p-btag${A.outside ? " p-dim" : ""}"${cb || A.outside ? "" : ` data-t="blocks" data-id="${b.id}"`} x="${b.x + 0.3}" y="${b.z - 0.5}">${esc(b.name_en)}</text>`;
    });
    const evAt = new Set(A.events.filter(e => e.active && new Date(e.ends_at) > new Date()).map(e => e.room_code));
    const letters = liftLetters();
    A.data.rooms.filter(r => r.floor_id === f).forEach(r => {
      const cat = CATEGORIES[r.category] || CATEGORIES.services, s = sel && sel.type === "rooms" && sel.id === r.id, ed = editable("rooms", r);
      const bad = errorsOf("rooms", r).length, warn = warnOf(r);
      h += `<g class="${ed ? "" : "p-dim"}">`;
      h += `<rect class="p-room${s ? " p-sel" : ""}"${ed ? ` data-t="rooms" data-id="${r.id}"` : ""} x="${r.x}" y="${r.z}" width="${r.w}" height="${r.d}" fill="color-mix(in srgb, ${cat.color} 45%, #ffffff)" ${bad ? 'stroke-dasharray=".3 .2" stroke="#D93A3F"' : ""}/>`;
      if (r.category === "lift") h += liftCars(r, letters);
      if (!NOT_ROUTED.has(r.category)) {
        const di = doorInfo(r), hw = Math.min(r.door_width, r.door_side === "N" || r.door_side === "S" ? r.w : r.d) / 2, horiz = r.door_side === "N" || r.door_side === "S";
        h += `<line class="p-door" stroke="${warn ? "#D93A3F" : "#2F80FF"}" x1="${horiz ? di.x - hw : di.x}" y1="${horiz ? di.z : di.z - hw}" x2="${horiz ? di.x + hw : di.x}" y2="${horiz ? di.z : di.z + hw}"/>`;
      }
      if (r.category === "lift") { h += `</g>`; return; }
      const name = r.name_en || "Unnamed room", fs = Math.max(0.22, Math.min(0.55, (r.w * 0.9) / Math.max(4, name.length * 0.56)));
      const fit = name.length * fs * 0.56 > r.w * 0.9 ? ` textLength="${r.w * 0.9}" lengthAdjust="spacingAndGlyphs"` : "";
      h += `<text class="p-text" x="${r.x + r.w / 2}" y="${r.z + r.d / 2}" font-size="${fs}" font-weight="600"${fit}${r.name_en ? "" : ' fill="#D93A3F"'}>${esc(name)}</text>`;
      if (evAt.has(r.code)) h += `<circle class="p-ev" cx="${r.x + r.w - 0.35}" cy="${r.z + 0.35}" r="0.28"/>`;
      h += `</g>`;
    });
    // Walls and balcony galleries sit over the rooms (they are above / between them), so they stay clickable.
    A.data.outdoor.filter(o => o.floor_id === f && INSIDE_KINDS.has(o.kind)).forEach(o => {
      const ed = editable("outdoor", o), s = sel && sel.type === "outdoor" && sel.id === o.id, at = ed ? ` data-t="outdoor" data-id="${o.id}"` : "";
      if (o.kind === "wall") { h += `<rect class="p-wall${s ? " p-sel" : ""}${ed ? "" : " p-dim"}"${at} x="${o.x}" y="${o.z}" width="${o.w}" height="${o.d}"/>`; return; }
      const m = o.meta || {}, sd = String(m.sides ?? m.open ?? "NSEW"), D = Math.min(m.depth ?? 1, o.w / 2, o.d / 2);
      const ix = o.x + (sd.includes("W") ? D : 0), iz = o.z + (sd.includes("N") ? D : 0), ix1 = o.x + o.w - (sd.includes("E") ? D : 0), iz1 = o.z + o.d - (sd.includes("S") ? D : 0);
      const ring = `M${o.x} ${o.z}H${o.x + o.w}V${o.z + o.d}H${o.x}Z M${ix} ${iz}V${iz1}H${ix1}V${iz}Z`;
      h += `<path class="p-balcony${s ? " p-sel" : ""}${ed ? "" : " p-dim"}"${at} fill-rule="evenodd" d="${ring}"/>`;
      if (ed) h += `<text class="p-text p-outtxt" x="${o.x + o.w / 2}" y="${o.z + Math.min(D, o.d) / 2}" font-size="0.42">${esc(o.name || "Balcony")}</text>`;
    });
    // Site level: a block is one click target over everything inside it.
    if (!cb && !A.outside) A.data.blocks.filter(b => !fbk).forEach(b => { h += `<rect class="p-blockhit" data-t="blocks" data-id="${b.id}" x="${b.x}" y="${b.z}" width="${b.w}" height="${b.d}"><title>${esc(b.name_en)} — double-click to edit inside</title></rect>`; });
    // outside items that overlap a block outline (portico, lawns, the arch…) stay clickable on top of it
    // Outside: every area object gets a hit box on top (smallest last, so a gate on a lawn stays reachable).
    if (!cb && A.outside) A.data.outdoor.filter(o => o.floor_id === f && editable("outdoor", o) && !o.points && o.kind !== "site").sort((a2, b2) => b2.w * b2.d - a2.w * a2.d)
      .forEach(o => { h += `<rect class="p-outhit" data-t="outdoor" data-id="${o.id}" x="${o.x}" y="${o.z}" width="${o.w}" height="${o.d}"><title>${esc(OUT_KINDS[o.kind] || o.kind)}: ${esc(o.name || "")}</title></rect>`; });
    // Entrances and exits are drawn as a door with its swing: the threshold across the doorway and the
    // leaf opening outward, so the facing is obvious. Selected, a round handle turns it.
    A.data.start_points.filter(p => p.floor_id === f).forEach(p => {
      const s = sel && sel.type === "start_points" && sel.id === p.id, ed = editable("start_points", p);
      const col = p.kind === "kiosk" ? "#2F80FF" : "#111827";     // doors are drawn in black, like an architect's plan
      if (p.kind === "kiosk") {
        h += `<rect class="p-kiosk${s ? " p-sel" : ""}${ed ? "" : " p-dim"}"${ed ? ` data-t="start_points" data-id="${p.id}"` : ""} x="${p.x - 0.4}" y="${p.z - 0.4}" width=".8" height=".8" rx=".12" fill="${col}"/>`;
      } else {
        const a = gateRot(p) * Math.PI / 180, fx = Math.sin(a), fz = Math.cos(a), tx = fz, tz = -fx, hw = p.is_main ? 0.9 : 0.6;
        const hx = p.x - tx * hw, hz = p.z - tz * hw, ox = hx + fx * 2 * hw, oz = hz + fz * 2 * hw, cx2 = p.x + tx * hw, cz2 = p.z + tz * hw;
        const sweep = 1;   // the leaf swings from the threshold out to the facing side, around the hinge
        h += `<g class="p-doorarc${s ? " p-sel" : ""}${ed ? "" : " p-dim"}" style="--c:${col}">
          <line class="p-thr" x1="${hx}" y1="${hz}" x2="${cx2}" y2="${cz2}"/>
          <path class="p-swing" d="M${cx2} ${cz2}A${2 * hw} ${2 * hw} 0 0 ${sweep} ${ox} ${oz}"/>
          <line class="p-leaf" x1="${hx}" y1="${hz}" x2="${ox}" y2="${oz}"/>
          ${ed ? `<path class="p-doorhit" data-t="start_points" data-id="${p.id}" d="M${hx} ${hz}L${cx2} ${cz2}A${2 * hw} ${2 * hw} 0 0 ${sweep} ${ox} ${oz}Z"><title>${esc(p.name_en || START_KIND[p.kind])} — drag to move</title></path>` : ""}</g>`;
        if (s && ed) { const rx = p.x + fx * (2 * hw + 0.9), rz = p.z + fz * (2 * hw + 0.9);
          h += `<line class="p-rotline" x1="${p.x}" y1="${p.z}" x2="${rx}" y2="${rz}"/><circle class="p-rot" data-h="rot" cx="${rx}" cy="${rz}" r="${Math.max(0.3, A.vb.w / 140)}"><title>Drag to turn the door</title></circle>`; }
      }
      if (!ed) return;
      const dir = p.kind === "entrance" && p.direction !== "both" ? (p.direction === "in" ? " (in)" : " (out)") : "";
      h += `<text class="p-text p-doorlbl" data-t="start_points" data-id="${p.id}" data-lbl="${p.id}" x="${p.x}" y="${p.z - 1.2}" font-size="0.5" font-weight="${p.is_main ? 700 : 600}"><title>Double-click to rename</title>${esc(p.name_en || "Unnamed")}${dir}</text>`;
    });
    A.data.photo_points.filter(p => p.floor_id === f && editable("photo_points", p)).forEach(p => {
      const s = sel && sel.type === "photo_points" && sel.id === p.id, r = (p.rot || 0) * Math.PI / 180, hw = Math.max(0.3, p.w / 2);
      const fx = Math.sin(r), fz = Math.cos(r), ax = fz, az = -fx;     // facing, and along the picture
      h += `<line class="p-photo${s ? " p-sel" : ""}" x1="${p.x - ax * hw}" y1="${p.z - az * hw}" x2="${p.x + ax * hw}" y2="${p.z + az * hw}"/>`;
      h += `<line class="p-photoDir" x1="${p.x}" y1="${p.z}" x2="${p.x + fx * 0.9}" y2="${p.z + fz * 0.9}"/>`;
      if (p.image_url) h += `<image class="p-photoimg" href="${esc(siteImg(p.image_url))}" x="${p.x - 0.55}" y="${p.z - 0.55}" width="1.1" height="1.1" preserveAspectRatio="xMidYMid slice" clip-path="circle(50%)"/>`;
      h += `<circle class="p-photohit${s ? " p-sel" : ""}" data-t="photo_points" data-id="${p.id}" cx="${p.x}" cy="${p.z}" r="0.62"><title>${esc(p.title || "Photo")} — drag to move</title></circle>`;
      h += `<text class="p-text p-phototxt" x="${p.x}" y="${p.z - 0.85}" font-size="0.45">${esc(p.title || "Photo")}</text>`;
    });
    const o = item();
    if (A.drag && A.drag.kind === "draw" && A.drag.r) { const r = A.drag.r; h += `<rect class="p-draw" x="${r.x}" y="${r.z}" width="${r.w}" height="${r.d}"/>`; }
    if (o && A.sel.type === "outdoor" && o.points && o.points.length > 1) {
      const hs = Math.max(0.35, A.vb.w / 120);
      o.points.forEach((q, i) => { if (i) { const m = o.points[i - 1]; h += `<g><circle class="p-bonemid" data-h="mid-${i - 1}" cx="${(m[0] + q[0]) / 2}" cy="${(m[1] + q[1]) / 2}" r="${hs * 0.55}"><title>Drag to add a bend</title></circle><text class="p-bonetxt" x="${(m[0] + q[0]) / 2}" y="${(m[1] + q[1]) / 2}" font-size="${hs * 0.9}">+</text></g>`; } });
      o.points.forEach((q, i) => (h += `<circle class="p-bone" data-h="pt-${i}" cx="${q[0]}" cy="${q[1]}" r="${hs * 0.7}"><title>Drag to bend · double-click to remove</title></circle>`));
    } else if (o && A.sel.type !== "start_points" && A.sel.type !== "photo_points" && (o.floor_id === f || A.sel.type === "blocks")) {
      // Crop handles: 4 corners + 4 edge midpoints.
      const H = [["nw", o.x, o.z], ["ne", o.x + o.w, o.z], ["se", o.x + o.w, o.z + o.d], ["sw", o.x, o.z + o.d],
        ["n", o.x + o.w / 2, o.z], ["s", o.x + o.w / 2, o.z + o.d], ["w", o.x, o.z + o.d / 2], ["e", o.x + o.w, o.z + o.d / 2]];
      const hs = Math.max(0.35, A.vb.w / 140);
      h += `<rect class="p-crop" x="${o.x}" y="${o.z}" width="${o.w}" height="${o.d}"/>`;
      H.forEach(([k, x, z]) => (h += `<rect class="p-handle h-${k}" data-h="${k}" x="${x - hs / 2}" y="${z - hs / 2}" width="${hs}" height="${hs}" rx="${hs * 0.2}"/>`));
      if (A.sel.type === "rooms" && !NOT_ROUTED.has(o.category)) {
        // Entrance (door) of the block: drag it anywhere along the block's edge, like the mall editor.
        const di = doorInfo(o);
        h += `<circle class="p-doorh" data-h="door" cx="${di.x}" cy="${di.z}" r="${hs * 0.75}"><title>Drag to move the entrance</title></circle>`;
      }
      h += `<text class="p-text p-size" x="${o.x + o.w / 2}" y="${o.z + o.d + 0.7}" font-size="0.5">${(o.w * M).toFixed(1)} m × ${(o.d * M).toFixed(1)} m</text>`;
    }
    svg.innerHTML = h;
  }
  svg.addEventListener("pointerdown", e => {
    const p = toWorld(e), hEl = e.target.closest("[data-h]"), el = e.target.closest("[data-id]");
    // a second press on the same door label within a moment = rename it in place (the plan redraws
    // between the two presses, so the browser's own dblclick never reaches the label)
    const lb = e.target.closest("[data-lbl]");
    if (lb && A.lblTap && A.lblTap.id === lb.dataset.lbl && performance.now() - A.lblTap.t < 450) { A.lblTap = null; e.preventDefault(); inlineRename(lb, lb.dataset.lbl); return; }
    A.lblTap = lb ? { id: lb.dataset.lbl, t: performance.now() } : null;
    svg.setPointerCapture(e.pointerId);
    if (A.drawMode) { A.drag = { kind: "draw", p0: p, r: null }; return; }
    if (hEl && hEl.dataset.h === "door") { A.drag = { kind: "door", p }; return; }
    if (hEl && hEl.dataset.h === "rot") { A.drag = { kind: "rot" }; return; }
    if (hEl && /^(pt|mid)-/.test(hEl.dataset.h)) {
      const o = item(), [k, n] = hEl.dataset.h.split("-"); let i = +n;
      if (k === "mid") { i = i + 1; o.points.splice(i, 0, [r2(snap(p.x)), r2(snap(p.z))]); }
      A.drag = { kind: "bone", i }; renderPlan(); return;
    }
    if (hEl) { const o = item(); A.drag = { kind: "resize", h: hEl.dataset.h, p, o0: { ...o } }; return; }
    if (el) {
      // Everything under the pointer, top first: clicking again (without dragging) picks the next one,
      // so a corridor under a room, or a tiny room on a corridor, can always be reached.
      const stack = []; for (const x of document.elementsFromPoint(e.clientX, e.clientY)) { const id = x.dataset && x.dataset.id; if (id && x.dataset.t && !stack.some(s2 => s2.id === id)) stack.push({ t: x.dataset.t, id }); }
      const again = A.sel && stack.some(s2 => s2.id === A.sel.id) && !(e.target.closest("[data-lbl]") && e.target.closest("[data-lbl]").dataset.lbl === A.sel.id);   // a door's own label never cycles
      if (!again) select(el.dataset.t, el.dataset.id);
      const o = item(); A.drag = { kind: "move", p, o0: JSON.parse(JSON.stringify(o)), moved: false, stack, again }; return;
    }
    A.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vb0: { ...A.vb }, moved: false };
  });
  svg.addEventListener("pointermove", e => {
    const d = A.drag; if (!d) return;
    if (d.kind === "pan") {
      const r = svg.getBoundingClientRect(), k = Math.max(A.vb.w / r.width, A.vb.h / r.height);
      A.vb.x = d.vb0.x - (e.clientX - d.sx) * k; A.vb.y = d.vb0.y - (e.clientY - d.sy) * k; d.moved = Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3; applyVB(); return;
    }
    if (d.kind === "bone") {
      const q = toWorld(e), o = item(); o.points[d.i] = [r2(snap(q.x)), r2(snap(q.z))]; roadBox(o); renderPlan(); updateSave(); return;
    }
    if (d.kind === "draw") {
      const q = toWorld(e), x0 = snap(Math.min(d.p0.x, q.x)), z0 = snap(Math.min(d.p0.z, q.z));
      d.r = { x: r2(x0), z: r2(z0), w: r2(Math.max(0, snap(Math.max(d.p0.x, q.x)) - x0)), d: r2(Math.max(0, snap(Math.max(d.p0.z, q.z)) - z0)) }; renderPlan(); return;
    }
    if (d.kind === "rot") {   // turn a door: facing snaps to 15°
      const q = toWorld(e), o = item(); if (!o) return;
      let deg = Math.atan2(q.x - o.x, q.z - o.z) * 180 / Math.PI; deg = ((Math.round(deg / 15) * 15) % 360 + 360) % 360;
      if (o.rot !== deg) { o.rot = deg; renderPlan(); updateSave(); }
      return;
    }
    const p = toWorld(e), dx = p.x - d.p.x, dz = p.z - d.p.z, o = item(); if (!o) return;
    if (d.kind === "door") {
      // nearest edge of the block decides the side; position along it snaps to 5 %
      const ed = [["N", Math.abs(p.z - o.z)], ["S", Math.abs(p.z - (o.z + o.d))], ["W", Math.abs(p.x - o.x)], ["E", Math.abs(p.x - (o.x + o.w))]].sort((a, b) => a[1] - b[1])[0][0];
      const t = ed === "N" || ed === "S" ? (p.x - o.x) / o.w : (p.z - o.z) / o.d;
      o.door_side = ed; o.door_pos = Math.round(Math.max(0.05, Math.min(0.95, t)) * 20) / 20; o._new = false;
      renderPlan(); updateSave(); return;
    }
    if (d.kind === "move") {
      if (o.points) { o.points = d.o0.points.map(([x, z]) => [r2(snap(x + dx)), r2(snap(z + dz))]); roadBox(o); }
      else { o.x = r2(snap(d.o0.x + dx)); o.z = r2(snap(d.o0.z + dz)); }
      d.moved = true;
    }
    else {
      // a wall keeps its thickness: only its length follows the handles
      const wall = o.kind === "wall", thinX = wall && d.o0.w < d.o0.d, thinZ = wall && !thinX, MX = thinX ? d.o0.w : MIN, MZ = thinZ ? d.o0.d : MIN;
      if (d.h.includes("w") && !thinX) { const nx = snap(Math.min(d.o0.x + dx, d.o0.x + d.o0.w - MX)); o.w = r2(d.o0.w + (d.o0.x - nx)); o.x = r2(nx); }
      if (d.h.includes("e") && !thinX) o.w = r2(Math.max(MX, snap(d.o0.w + dx)));
      if (d.h.includes("n") && !thinZ) { const nz = snap(Math.min(d.o0.z + dz, d.o0.z + d.o0.d - MZ)); o.d = r2(d.o0.d + (d.o0.z - nz)); o.z = r2(nz); }
      if (d.h.includes("s") && !thinZ) o.d = r2(Math.max(MZ, snap(d.o0.d + dz)));
    }
    renderPlan(); syncGeomFields(); updateSave();
  });
  const endDrag = () => {
    const d = A.drag, o = item();
    if (d && d.kind === "draw") {
      const mode = A.drawMode; A.drag = null; A.drawMode = false; document.body.classList.remove("drawing");
      let r = d.r;
      if (mode === "wall") {   // a 30 cm wall along the longer direction of the drag (a click: 4 m)
        const T = 0.12;
        if (!r || (r.w < 0.3 && r.d < 0.3)) r = { x: r2(snap(d.p0.x - 0.8)), z: r2(d.p0.z - T / 2), w: 1.6, d: T };
        else if (r.w >= r.d) r = { x: r.x, z: r2(d.p0.z - T / 2), w: r.w, d: T };
        else r = { x: r2(d.p0.x - T / 2), z: r.z, w: T, d: r.d };
        const wl = { id: uid(), floor_id: A.floor, kind: "wall", name: "Wall", meta: null, ...r };
        A.data.outdoor.push(wl); select("outdoor", wl.id);
        toast("Wall added. Drag it, or drag its ends to lengthen it. Change its thickness in the panel."); return;
      }
      if (!r || (r.w < MIN && r.d < MIN)) r = { x: r2(snap(d.p0.x - 3)), z: r2(snap(d.p0.z - 0.75)), w: 6, d: 1.5 };   // a click: default 15 m path
      r.w = Math.max(MIN, r.w); r.d = Math.max(MIN, r.d);
      const outdoorPath = mode === "outdoor";
      const w = { id: uid(), floor_id: A.floor, name: outdoorPath ? "Outdoor footpath" : "Walking path", kind: outdoorPath ? "outdoor" : "corridor", ...r };
      A.data.walkways.push(w); A.showWalk = true; $("show-walk").checked = true; select("walkways", w.id);
      toast(outdoorPath ? "Outdoor footpath added. Let it overlap the entrance or path it joins — routes use it." : "Walking path added. Routes follow its centre line; make it overlap the corridor or door it should join."); return;
    }
    if (d && d.kind === "move" && !d.moved && d.again && d.stack.length > 1) {
      const i = d.stack.findIndex(s2 => s2.id === A.sel.id), nx = d.stack[(i + 1) % d.stack.length];
      A.drag = null; select(nx.t, nx.id); toast(`Selected the ${nx.t === "rooms" ? "room" : nx.t === "walkways" ? "walking path" : nx.t === "start_points" ? "point" : "item"} underneath — click again to cycle.`); return;
    }
    if (d && d.kind === "move" && d.moved && o && A.sel.type === "blocks") moveBlockContent(o, r2(o.x - d.o0.x), r2(o.z - d.o0.z));
    if (d && d.kind === "resize" && o && A.sel.type === "blocks") {   // plates drawn as the block's outline follow it
      for (const pl of A.data.outdoor.filter(x => x.kind === "plate" && x.x === d.o0.x && x.z === d.o0.z && x.w === d.o0.w && x.d === d.o0.d)) Object.assign(pl, { x: o.x, z: o.z, w: o.w, d: o.d });
      updateSave();
    }
    if (d && (d.kind === "door" || d.kind === "rot")) { A.drag = null; commitSnap(); renderInsp(); return; }
    if (d && d.kind === "pan" && !d.moved) select(null);
    else if (d && d.kind === "move" && d.moved && o && A.sel.type === "rooms" && o._new) { autoDoor(o); renderPlan(); renderInsp(); }   // a new block faces the corridor it is dropped next to
    A.drag = null; commitSnap();   // each drag is its own undo step
  };
  // Double-click a door's label on the plan to rename it in place.
  function inlineRename(el, id) {
    const o = A.data.start_points.find(x => x.id === id); if (!o) return;
    const r = el.getBoundingClientRect(), wrap = svg.parentElement.getBoundingClientRect(), inp = document.createElement("input");
    inp.className = "inlinename"; inp.value = o.name_en || ""; inp.setAttribute("aria-label", "Name");
    Object.assign(inp.style, { left: `${r.left - wrap.left + r.width / 2}px`, top: `${r.top - wrap.top + r.height / 2}px` });
    svg.parentElement.appendChild(inp); inp.focus(); inp.select();
    let done = false;
    const finish = ok => { if (done) return; done = true; const v = inp.value.trim(); inp.remove();
      if (ok && v && v !== o.name_en) { o.name_en = v; renderPlan(); renderInsp(); updateSave(); } };
    inp.addEventListener("keydown", ev => { ev.stopPropagation(); if (ev.key === "Enter") finish(true); if (ev.key === "Escape") finish(false); });
    inp.addEventListener("blur", () => finish(true));
  }
  svg.addEventListener("dblclick", e => {
    const bone = e.target.closest('[data-h^="pt-"]'), o = item();
    if (bone && o && o.points && o.points.length > 2) { o.points.splice(+bone.dataset.h.slice(3), 1); roadBox(o); renderPlan(); updateSave(); return; }
    const blk = e.target.closest('[data-t="blocks"]'); if (blk && !curBlock()) enterBlock(blk.dataset.id);
  });
  svg.addEventListener("pointerup", endDrag); svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("wheel", e => {
    e.preventDefault(); const p = toWorld(e), k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    A.vb = { x: p.x - (p.x - A.vb.x) * k, y: p.z - (p.z - A.vb.y) * k, w: A.vb.w * k, h: A.vb.h * k }; applyVB(); renderPlan();
  }, { passive: false });
  document.addEventListener("keydown", e => {
    if (A.mode !== "layout") return;
    const o = item(); if (!o || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const mv = { ArrowLeft: [-SNAP, 0], ArrowRight: [SNAP, 0], ArrowUp: [0, -SNAP], ArrowDown: [0, SNAP] }[e.key];
    if (mv) { e.preventDefault(); o.x = r2(o.x + mv[0]); o.z = r2(o.z + mv[1]); renderPlan(); syncGeomFields(); updateSave(); }
    if (e.key === "Escape") { if (A.drawMode) { A.drawMode = false; document.body.classList.remove("drawing"); toast("Drawing cancelled."); } select(null); }
    if ((e.key === "Delete" || e.key === "Backspace") && A.sel) {   // undo brings it back
      e.preventDefault();
      if (A.sel.type === "blocks") { toast("To delete a whole block use the Delete button in the panel.", true); return; }
      A.data[A.sel.type] = A.data[A.sel.type].filter(x => x.id !== A.sel.id); select(null); toast("Deleted. Ctrl+Z brings it back.");
    }
  });
  // Escape closes any open dialog.
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; const m = [...document.querySelectorAll(".modal")].find(x => !x.hidden); if (m) { m.hidden = true; e.stopPropagation(); } }, true);

  // Dragging a block's outline carries everything that belongs to it: its ground rooms, paths and points inside
  // the old outline, its ground plate, and every upper floor's contents.
  function moveBlockContent(b, dx, dz) {
    if (!dx && !dz) return;
    const old = { x: b.x - dx, z: b.z - dz, w: b.w, d: b.d }, G = GROUND(), ups = new Set(A.data.floors.filter(f => f.block_id === b.id).map(f => f.id));
    for (const t of ["rooms", "walkways", "start_points", "photo_points", "outdoor"]) for (const o of A.data[t]) {
      if (ups.has(o.floor_id) || (o.floor_id === G && inBlock(old, o))) { o.x = r2(o.x + dx); o.z = r2(o.z + dz); }
    }
    renderPlan(); updateSave();
  }

  function smoothPts(pts, steps = 8) {
    if (pts.length < 3) return pts;
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let k = 0; k < steps; k++) { const t = k / steps, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(j => r2(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)))); }
    }
    out.push(pts[pts.length - 1]); return out;
  }
  function roadBox(o) {   // keep x/z/w/d as the road's bounding box (the visitor map sizes the site from it)
    const L = smoothPts(o.points), hw = (o.width || 2.6) / 2;
    const xs = L.map(q => q[0]), zs = L.map(q => q[1]);
    Object.assign(o, { x: r2(Math.min(...xs) - hw), z: r2(Math.min(...zs) - hw), w: r2(Math.max(...xs) - Math.min(...xs) + 2 * hw), d: r2(Math.max(...zs) - Math.min(...zs) + 2 * hw) });
  }
  // Lift letters as the visitor map shows them: groups sorted by link group / code, one letter per car.
  function liftLetters() {
    const groups = new Map();
    for (const r of A.data.rooms.filter(r => r.category === "lift")) { const g = r.link_group || r.code; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
    const out = new Map(); let n = 0;
    for (const [g, rs] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
      const base = [...rs].sort((a, b) => floorIdx(a.floor_id) - floorIdx(b.floor_id))[0];
      const cars = liftCount(base), ls = Array.from({ length: cars }, () => String.fromCharCode(65 + n++));
      rs.forEach(r => out.set(r.id, ls));
    }
    return out;
  }
  const floorIdx = fid => A.data.floors.findIndex(f => f.id === fid);
  const liftCount = r => { const horiz = r.door_side === "N" || r.door_side === "S", len = horiz ? r.w : r.d; return Math.max(1, Math.min(4, Math.round(len / 1.2))); };
  // Each lift car as its own box (the visitor map draws one car per box), with its letter and a door mark.
  function liftCars(r, letters) {
    const n = liftCount(r), horiz = r.door_side === "N" || r.door_side === "S", ls = letters.get(r.id) || [];
    let h = "";
    for (let i = 0; i < n; i++) {
      const cx = horiz ? r.x + r.w * (i + 0.5) / n : r.x + r.w / 2, cz = horiz ? r.z + r.d / 2 : r.z + r.d * (i + 0.5) / n;
      if (i) h += horiz ? `<line class="p-carline" x1="${r.x + r.w * i / n}" y1="${r.z}" x2="${r.x + r.w * i / n}" y2="${r.z + r.d}"/>` : `<line class="p-carline" x1="${r.x}" y1="${r.z + r.d * i / n}" x2="${r.x + r.w}" y2="${r.z + r.d * i / n}"/>`;
      const box = Math.min(horiz ? r.w / n : r.w, horiz ? r.d : r.d / n) * 0.62;
      h += `<rect x="${cx - box / 2}" y="${cz - box / 2}" width="${box}" height="${box}" rx="${box * 0.12}" fill="#5f6b78" pointer-events="none"/>`;
      h += `<text class="p-cartxt" x="${cx}" y="${cz}" font-size="${box * 0.55}">${ls[i] || ""}</text>`;
    }
    return h;
  }

  /* ---------- inspector ---------- */
  const num = (k, v, label, step = 0.1) => `<label class="field"><span class="lbl">${label}</span><input type="number" step="${step}" id="f-${k}" data-k="${k}" data-num="1" value="${v}"></label>`;
  const metres = (k, v, label) => `<label class="field"><span class="lbl">${label}</span><input type="number" step="0.1" min="1.5" id="f-${k}m" data-k="${k}" data-m="1" value="${(v * M).toFixed(1)}"></label>`;
  // Room categories: the built-in ones and the ones added here, each with its own colour.
  function catSect() {
    const used = k => A.data.rooms.filter(r => r.category === k).length;
    return `<div class="sect"><span class="kicker">Room categories (${Object.keys(CATEGORIES).length})</span>
      <ul class="catlist">${Object.entries(CATEGORIES).map(([k, c]) => `<li><i class="sw" style="background:${c.color}"></i><span>${esc(c.en)}</span><small>${used(k) || ""}</small>${c.custom && !used(k) ? `<button type="button" class="xbtn" data-catdel="${esc(k)}" title="Delete this category" aria-label="Delete ${esc(c.en)}">×</button>` : ""}</li>`).join("")}</ul>
      ${A.catsReady ? `<div class="catadd"><input id="cat-name" placeholder="New category, e.g. Physiotherapy" maxlength="40"><input id="cat-color" type="color" value="${freeColor()}" title="Colour (must be unique)"><button class="tbtn" id="cat-add" type="button">Add</button></div>`
        : '<p class="hint">Run supabase/categories.sql to add your own categories.</p>'}</div>`;
  }
  const usedColors = () => new Set(Object.values(CATEGORIES).map(c => c.color.toLowerCase()));
  function freeColor() { const u = usedColors(); for (let i = 0; i < 360; i += 23) { const h = (i * 7) % 360, c = hsl2hex(h, 0.55, 0.72); if (!u.has(c)) return c; } return "#a0b4c8"; }
  function hsl2hex(h, s2, l) { const f = n => { const k = (n + h / 30) % 12, a = s2 * Math.min(l, 1 - l), c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, "0"); }; return `#${f(0)}${f(8)}${f(4)}`; }
  async function addCategory() {
    const label = $("cat-name").value.trim(), color = $("cat-color").value.toLowerCase();
    if (!label) { toast("Give the category a name.", true); $("cat-name").focus(); return; }
    if (Object.values(CATEGORIES).some(c => c.en.toLowerCase() === label.toLowerCase())) { toast(`“${label}” already exists.`, true); return; }
    if (usedColors().has(color)) { toast("That colour is already used by another category — pick a different one.", true); return; }
    let id = slug(label).replace(/-/g, "_").slice(0, 28) || "cat"; if (id.length < 2) id += "_x"; let n = 2; const base = id; while (CATEGORIES[id]) id = `${base}_${n++}`;
    const row = { id, label, color, sort: 100 + A.customCats.length };
    const { error } = await A.sb.from("nav_categories").insert(row);
    if (error) { toast("Could not add the category: " + error.message, true); return; }
    A.customCats.push(row); CATEGORIES[id] = { color, en: label, custom: true }; refreshCatSelect(); renderInsp(); toast(`Category “${label}” added.`);
  }
  async function deleteCategory(id) {
    const { error } = await A.sb.from("nav_categories").delete().eq("id", id);
    if (error) { toast("Could not delete: " + error.message, true); return; }
    A.customCats = A.customCats.filter(c => c.id !== id); delete CATEGORIES[id]; refreshCatSelect(); renderInsp();
  }
  const txt = (k, v, label, bad, lang) => `<label class="field"><span class="lbl">${label}</span><input type="text" id="f-${k}" data-k="${k}" value="${esc(v || "")}"${bad ? ' class="bad"' : ""}${lang ? ` lang="${lang}"` : ""}></label>`;
  const visitorUrl = () => new URL("../", location.href).href;
  function renderInsp() {
    const el = $("insp"), o = item();
    if (!A.data) return;
    if (!o) {
      const cb = curBlock();
      if (!cb) {   // SITE level
        const outs = A.data.outdoor.filter(x => x.kind !== "plate" && x.floor_id === GROUND());
        const cnt = k => outs.filter(x => x.kind === k).length;
        el.innerHTML = `<h3>Site plan</h3>
          ${txt("hospital_name", A.data.settings.hospital_name, "Hospital name shown to visitors")}
          <div class="sect"><span class="kicker">Blocks (${A.data.blocks.length})</span>
          ${A.blocksReady ? A.data.blocks.map(b => `<div class="card2"><b>${esc(b.name_en)}</b>
            <span class="hint">${floorsOfBlock(b).length} floor${floorsOfBlock(b).length > 1 ? "s" : ""} · ${A.data.rooms.filter(r => roomInBlock(b, r)).length} rooms · ${esc(areaText(b.w, b.d).split(" · ").slice(0, 2).join(" · "))}</span>
            ${mainEntranceOf(b) ? "" : '<span class="warn-dot">no main entrance yet</span>'}
            <div class="row"><button class="tbtn" data-blk="${esc(b.id)}" type="button">Select</button><button class="bigbtn" data-edit="${esc(b.id)}" type="button">Edit block →</button></div></div>`).join("") : ""}
          <p class="hint"><b>+ New block</b> asks for the area (sq ft / cents) and floors. Drag a block to move it with everything inside; double-click it to edit inside.</p></div>
          <div class="sect"><span class="kicker">Outside</span>
          <p class="hint">${[["road", "roads"], ["parking", "parking areas"], ["gate", "gates"], ["lawn", "gardens"]].map(([k, l]) => `${cnt(k)} ${l}`).join(" · ")}${cnt("site") ? " · site boundary set" : ""}</p>
          <button class="bigbtn" id="go-out" type="button">Edit outside →</button></div>
          ${catSect()}`;
        if (A.outside) {
          const G = GROUND(), lab = o2 => o2.name || OUT_KINDS[o2.kind] || o2.kind;
          el.innerHTML = `<div class="card2"><span class="kicker">Editing</span><b>Outside the blocks</b>
              <span class="hint">Roads, parking, gates, the arch, gardens and the doors on the ground floor. Click one on the plan or in the lists.</span>
              <div class="row"><button class="tbtn" id="blk-done" type="button">← Back to site</button></div></div>
            ${listSect("Doors", "start_points", A.data.start_points.filter(p => p.floor_id === G && p.kind !== "kiosk"), p => p.name_en || "Unnamed", "#0e9f4f")}
            ${["road", "parking", "arch", "gate", "lawn", "portico", "driveway", "courtyard", "path", "site"].map(k => listSect(OUT_KINDS[k] || k, "outdoor", outs.filter(x => x.kind === k), lab, OUTDOOR_FILL[k] || "#999")).join("")}
            <p class="hint">Use <b>+ Add</b> for new roads, parking, gates and gardens. People walk between blocks on the roads, so join each block's entrance to a road.</p>`;
        }
        return;
      }
      // INSIDE a block, on one floor
      const q = A.blockQ.trim().toLowerCase(), G = GROUND();
      const rooms = A.data.rooms.filter(r => r.floor_id === A.floor && (A.floor !== G || inBlock(cb, r, 2))).sort((a, b) => (a.name_en || "").localeCompare(b.name_en || "", undefined, { numeric: true }));
      const fl = A.data.floors.find(x => x.id === A.floor) || {};
      el.innerHTML = `<div class="card2"><span class="kicker">Editing block</span><b>${esc(cb.name_en)}</b>
          <span class="hint">${A.floor === G ? "Ground floor" : esc(fl.name_en || "")} · ${rooms.length} rooms${mainEntranceOf(cb) ? "" : " · <span class=warn-dot>no main entrance</span>"}</span>
          <div class="row"><button class="tbtn" id="blk-settings" type="button">Block settings</button><button class="tbtn" id="blk-done" type="button">← Back to site</button></div></div>
        ${fl.block_id ? `<div class="sect"><span class="kicker">This floor</span>${txt("floor_name", fl.name_en, "Floor name shown to visitors")}<button class="danger${A.confirmDel ? " sure" : ""}" id="floor-del" type="button">${A.confirmDel ? "Click again: delete this floor and everything on it" : "Delete this floor"}</button></div>` : ""}
        <div class="sect"><span class="kicker">Rooms on this floor (${rooms.length})</span>
        <p class="hint">Click a room (or pick it here) to rename, crop, move or delete it. Lifts, staircases and restrooms are rooms too. New things from <b>+ Add</b> land inside this block.</p>
        <input type="search" id="bq" class="bsearch" placeholder="Search rooms, e.g. Billing, MRI, Lift, 60" value="${esc(A.blockQ)}">
        <ul class="blist">${rooms.map(r => { const w = warnOf(r), bad = errorsOf("rooms", r).length, s2 = [r.name_en, r.keywords, r.code].join(" ").toLowerCase();
          return `<li data-s="${esc(s2)}"${!q || s2.includes(q) ? "" : " hidden"}><button data-pick="${r.id}"><i class="sw" style="background:${(CATEGORIES[r.category] || {}).color}"></i><span>${esc(r.name_en || "Unnamed room")}</span>${bad ? '<span class="warn-dot">fix name</span>' : w ? '<span class="warn-dot">check door</span>' : ""}</button></li>`; }).join("")}</ul></div>
        ${listSect("Walking paths & ramps", "walkways", A.data.walkways.filter(w => w.floor_id === A.floor && (A.floor !== G || inBlock(cb, w, 2))), w => (w.kind === "ramp" ? "Ramp · " : "") + (w.name || (w.kind === "ramp" ? "Ramp" : "Walking path")), "#c9d6e6")}
        ${listSect("Entrances, exits & points", "start_points", A.data.start_points.filter(sp => sp.floor_id === A.floor && (A.floor !== G || inBlock(cb, sp, 2))), sp => (sp.is_main ? "Main · " : "") + (sp.name_en || sp.kind), "#e5484d")}`;
      return;
    }
    const t = A.sel.type, errs = errorsOf(t, o);
    let h = "";
    if (t === "rooms") {
      const warn = warnOf(o), evs = A.events.filter(e => e.room_code === o.code && new Date(e.ends_at) > new Date());
      h = `<h3>${o.category === "lift" ? "Lift" : o.category === "stairs" ? "Staircase" : o.category === "restroom" ? "Restroom" : "Room"}</h3>
        ${txt("name_en", o.name_en, "Name shown on the map * (unique on this floor)", !o.name_en.trim())}
        ${o.link_group && (o.category === "lift" || o.category === "stairs") ? `<p class="hint">Linked on ${A.data.rooms.filter(r => r.link_group === o.link_group).length} floor(s) — routes change floors here. Delete removes it from this floor only.</p>` : ""}
        <label class="field"><span class="lbl">Category (colour)</span><select data-k="category">${Object.entries(CATEGORIES).map(([k, c]) => opt(k, o.category, c.en)).join("")}</select></label>
        <div class="row">${metres("w", o.w, "Length (m)")}${metres("d", o.d, "Breadth (m)")}</div>
        <p class="hint">Or drag the corner / edge handles on the plan to crop it.</p>
        ${NOT_ROUTED.has(o.category) ? "" : `<div class="row"><label class="field"><span class="lbl">Door side</span><select data-k="door_side">${[["N", "Top"], ["S", "Bottom"], ["W", "Left"], ["E", "Right"]].map(([k, l]) => opt(k, o.door_side, l)).join("")}</select></label>
        <label class="field"><span class="lbl">Door position</span><input type="range" min="0.05" max="0.95" step="0.05" data-k="door_pos" data-num="1" value="${o.door_pos}"></label></div>
        <p class="hint">Tip: drag the blue round handle on the room's edge to place its entrance.</p>
        <button class="linkbtn" id="autodoor" type="button">Face the nearest corridor</button>
        ${txt("keywords", o.keywords, "Search words (e.g. 60, scan, blood)")}
        <label class="chk"><input type="checkbox" data-k="searchable"${o.searchable ? " checked" : ""}> Show in visitor search</label>`}
        ${evs.length ? `<p class="hint">Events here: ${evs.map(e => esc(e.title)).join(", ")}</p>` : ""}
        <button class="tbtn" id="ev-here" type="button">+ Announce an event here</button>
        ${warn ? `<p class="err">${warn}.</p>` : ""}
        <details class="adv"><summary>Position and code</summary>
          <div class="row">${num("x", o.x, "X (units)")}${num("z", o.z, "Y (units)")}</div>
          ${txt("name_ta", o.name_ta, "Label in Tamil (optional)", false, "ta")}
          ${txt("code", o.code, "Code (used in links and QR)")}<p class="hint mono" id="qrlink">${esc(visitorUrl())}?to=${esc(o.code)}</p></details>`;
    } else if (t === "walkways") {
      h = `<h3>${o.kind === "ramp" ? "Ramp" : o.kind === "outdoor" ? "Road between blocks" : "Walking path"}</h3>${txt("name", o.name, "Label")}
        <label class="field"><span class="lbl">Type</span><select data-k="kind">${opt("corridor", o.kind, "Walking path / corridor (indoor)")}${opt("ramp", o.kind, "Ramp (sloped)")}${o.kind === "outdoor" ? opt("outdoor", o.kind, "Road between blocks (outside)") : ""}</select></label>
        <p class="hint">Routes follow the centre line of each path and always take the shortest way. Let paths overlap where they meet, and keep every room's door next to one.</p>
        <div class="row">${metres("w", o.w, "Length (m)")}${metres("d", o.d, "Breadth (m)")}</div>`;
    } else if (t === "photo_points") {
      h = `<h3>Photo / image object</h3>
        <p class="hint">A real photo of a landmark (a shrine, the founders' busts, reception, a mural) shown where it is, so visitors recognise the spot. Drag it on the plan; the short line shows which way it faces.</p>
        ${o.image_url ? `<img class="phPrev" src="${esc(o.image_url)}" alt="">` : ""}
        <label class="field"><span class="lbl">${o.image_url ? "Replace photo" : "Upload photo *"} (JPG / PNG / WebP)</span><input type="file" id="ph-file" accept="image/jpeg,image/png,image/webp"></label>
        <p class="hint" id="ph-up"></p>
        ${txt("title", o.title, "Title (shown on the map)")}
        <label class="field"><span class="lbl">Style</span><select data-k="style">${Object.entries(PHOTO_STYLES).map(([k, l]) => opt(k, o.style, l)).join("")}</select></label>
        <label class="field"><span class="lbl">${o.style === "shrine" ? "Cabinet width (m)" : "Width (m)"}</span><input type="number" step="0.1" min="0.8" max="15" data-k="w" data-pm="1" value="${(o.w * M).toFixed(1)}"></label>
        ${o.style === "ledge" || o.style === "wall" ? `<label class="field"><span class="lbl">Height above the floor (m)</span><input type="number" step="0.1" min="0" max="8" data-k="elev" data-mm="1" value="${((o.elev || 0) * M).toFixed(1)}"></label>` : ""}
        <label class="field"><span class="lbl">Facing (°) — the short line on the plan shows which way it looks</span><input type="range" min="0" max="345" step="15" data-k="rot" data-num="1" value="${o.rot || 0}"></label>
        <label class="chk"><input type="checkbox" data-k="active"${o.active !== false ? " checked" : ""}> Show to visitors</label>
        <details class="adv"><summary>Position</summary><div class="row">${num("x", o.x, "X (units)")}${num("z", o.z, "Y (units)")}</div></details>`;
    } else if (t === "outdoor") {
      const inside = INSIDE_KINDS.has(o.kind), m = o.meta || {}, wall = o.kind === "wall";
      h = `<h3>${esc(OUT_KINDS[o.kind] || "Outdoor")}</h3>
        ${o.kind === "site" ? '<p class="hint">The campus edge. Drag its edges outward to make room for new blocks — the ring road moves out with it. It is not drawn itself.</p>' : txt("name", o.name, "Label")}
        ${o.kind === "site" || wall ? "" : `<label class="field"><span class="lbl">Type</span><select data-k="kind">${Object.entries(OUT_KINDS).filter(([k]) => k !== "site" && k !== "wall" && INSIDE_KINDS.has(k) === inside).map(([k, l]) => opt(k, o.kind, l)).join("")}</select></label>`}
        ${o.points ? `${metres("width", o.width || 2.6, "Road width (m)")}<p class="hint">${o.points.length} joints. Drag a white joint to bend the road, drag a blue + to add a joint, double-click a joint to remove it. Drag the road itself to move it.</p>`
          : wall ? `<div class="row"><label class="field"><span class="lbl">Length (m)</span><input type="number" step="0.1" min="0.3" data-wall="len" value="${(Math.max(o.w, o.d) * M).toFixed(1)}"></label><label class="field"><span class="lbl">Thickness (m)</span><input type="number" step="0.05" min="0.1" max="1.5" data-wall="thick" value="${(Math.min(o.w, o.d) * M).toFixed(2)}"></label></div>`
          : `<div class="row">${metres("w", o.w, "Length (m)")}${metres("d", o.d, "Breadth (m)")}</div>`}
        ${o.kind === "parking" ? `<p class="hint" id="blk-area">Area: <b>${areaText(o.w, o.d)}</b></p><div class="seg" role="radiogroup" aria-label="Parking type">${[["car", "Car parking"], ["bike", "Bike parking"]].map(([k, l]) => `<label><input type="radio" name="park-type" data-parktype="${k}"${(m.type || (m.bike || m.scooty) > (m.car || 0) ? m.type || "bike" : "car") === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div><p class="hint">Crop the area with the handles; it re-fills with vehicles.</p>` : ""}
        ${o.kind === "balcony" ? `<p class="hint">The outline is the hall; the gallery runs along the ticked sides with the railing on its inner edge.</p>
          <div class="sidepick">${["N", "W", "E", "S"].map(k => `<button type="button" class="sidebtn${String(m.sides ?? m.open ?? "NSEW").includes(k) ? " on" : ""}" data-side="${k}">${{ N: "Top ↑", S: "Bottom ↓", E: "Right →", W: "← Left" }[k]}</button>`).join("")}</div>
          <label class="field"><span class="lbl">Gallery depth (m)</span><input type="number" step="0.5" min="0.8" max="15" data-meta="depth" data-mm="1" value="${((m.depth ?? 1) * M).toFixed(1)}"></label>
          <label class="field"><span class="lbl">Height above the floor (m)</span><input type="number" step="0.1" min="2" max="8" data-meta="elev" data-mm="1" value="${((m.elev ?? 1.35) * M).toFixed(1)}"></label>` : ""}
        ${o.kind === "arch" ? `${`<label class="field"><span class="lbl">Name on the arch</span><input data-meta="title" value="${esc(m.title || "PSG Hospitals")}"></label><label class="field"><span class="lbl">Second line</span><input data-meta="subtitle" value="${esc(m.subtitle || "PSG IMSR")}"></label>`}` : ""}
        <p class="hint">${o.kind === "road" || o.kind === "driveway" ? "Roads join the walking routes: people walk along them between blocks and entrances. " : inside ? "Drawn inside the block; it does not change the walking routes." : "Visitors are not routed over this."}</p>`;
    } else if (t === "blocks") {
      const fls = A.data.floors.filter(f => f.block_id === o.id);
      h = `<h3>Block (building)</h3>
        ${txt("name_en", o.name_en, "Block name * (shown on the building in the Outdoor view)", !o.name_en.trim())}
        ${txt("name_ta", o.name_ta, "Name in Tamil (optional)", false, "ta")}
        <label class="field"><span class="lbl">Storeys seen from outside</span><input type="number" min="1" max="40" step="1" data-k="storeys" data-num="1" value="${o.storeys || 1}"></label>
        <div class="row">${metres("w", o.w, "Length (m)")}${metres("d", o.d, "Breadth (m)")}</div>
        <p class="hint" id="blk-area">Area: <b>${areaText(o.w, o.d)}</b></p>
        <p class="hint">Drag the outline to move the whole block (its rooms on every floor move with it). Floors: Ground${fls.map(f => " · " + esc(ordinal(f.level))).join("")}.</p>
        ${mainEntranceOf(o) ? `<p class="hint">Main entrance: <b>${esc(mainEntranceOf(o).name_en)}</b></p>` : '<p class="err">No main entrance yet: + Add → Entrance on its ground floor and tick “Main entrance”. Required before saving.</p>'}
        ${curBlock() ? "" : `<button class="bigbtn" data-edit="${esc(o.id)}" type="button">Edit inside this block →</button>`}
        <button class="tbtn" id="blk-floor" type="button">+ Add a floor on top</button>`;
    } else {
      const ent = o.kind === "entrance", ex = o.kind === "exit";
      h = `<h3>${START_KIND[o.kind] || "Point"}</h3>${txt("name_en", o.name_en, "Name *", !o.name_en.trim())}
        <label class="field"><span class="lbl">Type</span><select data-k="kind">${Object.entries(START_KIND).map(([k, l]) => opt(k, o.kind, l)).join("")}</select></label>
        ${ent ? `<label class="field"><span class="lbl">Use</span><select data-k="direction">${opt("both", o.direction, "In & Out")}${opt("in", o.direction, "In only (entry)")}${opt("out", o.direction, "Out only (exit)")}</select></label>
        <label class="chk"><input type="checkbox" data-k="is_main"${o.is_main ? " checked" : ""}> Main entrance of this block (one per block, required)</label>` : ""}
        ${ent || ex ? `<h3>Photo</h3>${o.photo_url ? `<img class="entPrev" src="${esc(o.photo_url)}" alt="">` : '<p class="hint">Visitors see this photo when they arrive here, so they recognise the doorway.</p>'}
        <label class="field"><span class="lbl">${o.photo_url ? "Replace photo" : "Upload photo"} — you crop it to 16 : 9</span><input type="file" id="ent-file" accept="image/jpeg,image/png,image/webp"></label><p class="hint" id="ent-up"></p>
        ${o.photo_url ? '<button class="linkbtn" id="ent-nophoto" type="button">Remove photo</button>' : ""}` : ""}
        ${ent || ex ? `<label class="chk"><input type="checkbox" id="gate-auto"${o.rot == null ? " checked" : ""}> Face the doorway automatically (outwards along its corridor)</label>
        ${o.rot == null ? "" : `<label class="field"><span class="lbl">Door faces (°) — the door swings outward; drag the round handle on the plan to turn it</span><input type="range" min="0" max="345" step="15" data-k="rot" data-num="1" value="${o.rot}"></label><div class="row"><button class="tbtn" type="button" data-rotby="-90">⟲ 90°</button><button class="tbtn" type="button" data-rotby="90">⟳ 90°</button></div>`}` : ""}
        ${txt("code", o.code, "Code")}<p class="hint">${o.kind === "kiosk" ? "QR" : "Link"}: <span class="mono">${esc(visitorUrl())}?at=${esc(o.code)}</span></p>`;
    }
    h += errs.length ? errs.map(x => `<p class="err">${esc(x)}</p>`).join("") : "";
    h += `<div class="row"><button class="tbtn" id="done">Done</button><button class="danger${A.confirmDel ? " sure" : ""}" id="del">${A.confirmDel ? "Click again to delete" : "Delete"}</button></div>`;
    el.innerHTML = h;
  }
  function syncGeomFields() {
    const o = item(); if (!o) return;
    ["x", "z"].forEach(k => { const f = $("f-" + k); if (f && document.activeElement !== f) f.value = o[k]; });
    ["w", "d"].forEach(k => { const f = $("f-" + k + "m"); if (f && document.activeElement !== f) f.value = (o[k] * M).toFixed(1); });
    const ar = $("blk-area"); if (ar) ar.innerHTML = `Area: <b>${areaText(o.w, o.d)}</b>`;
  }
  $("insp").addEventListener("input", e => {
    if (e.target.id === "bq") { A.blockQ = e.target.value; const q = A.blockQ.trim().toLowerCase(); $("insp").querySelectorAll(".blist li[data-s]").forEach(li => (li.hidden = !!q && !li.dataset.s.includes(q))); return; }
    if (e.target.dataset.parktype && item()) { const o = item(); o.meta = { type: e.target.dataset.parktype }; updateSave(); return; }
    if (e.target.dataset.meta && item()) {      // balcony side / height, arch text
      const o = item(), mk = e.target.dataset.meta;
      let v = e.target.value;
      if (e.target.dataset.num) { v = Math.max(0, parseInt(v) || 0); }
      if (e.target.dataset.mm) { v = parseFloat(v); if (!isFinite(v) || v < 0) return; v = r2(v / M); }
      o.meta = { ...(o.meta || {}), [mk]: v }; updateSave(); return;
    }
    if (e.target.dataset.wall && item()) {
      const o = item(), v = parseFloat(e.target.value) / M; if (!isFinite(v) || v <= 0) return;
      const along = o.w >= o.d;
      if (e.target.dataset.wall === "len") { if (along) o.w = r2(v); else o.d = r2(v); }
      else { if (along) o.d = r2(v); else o.w = r2(v); }
      renderPlan(); updateSave(); return;
    }
    const k = e.target.dataset.k; if (!k) return;
    if (!item()) {
      if (k === "floor_name") { const fl = A.data.floors.find(x => x.id === A.floor); if (fl) fl.name_en = e.target.value; renderTabs(); updateSave(); return; }
      A.data.settings[k] = e.target.value; updateSave(); return;
    }
    const o = item();
    let v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    if (e.target.dataset.num) { v = parseFloat(v); if (!isFinite(v)) return; }
    if (e.target.dataset.m) { v = parseFloat(v); if (!isFinite(v) || v < 1.5) return; v = r2(v / M); }
    if (e.target.dataset.pm) { v = parseFloat(v); if (!isFinite(v) || v < 0.8) return; v = r2(v / M); }
    if (e.target.dataset.mm) { v = parseFloat(v); if (!isFinite(v) || v < 0) return; v = r2(v / M); }
    if (k === "code") { o._auto = false; v = slug(v) || v; }
    o[k] = v;
    if (k === "width" && o.points) roadBox(o);
    if (k === "is_main" && v) {   // one main entrance per block
      const b = blockAt(o);
      A.data.start_points.forEach(x => { if (x !== o && x.is_main && (!b || inBlock(b, x, 4))) x.is_main = false; });
    }
    if (k === "kind" && A.sel.type === "start_points" && v !== "entrance") o.is_main = false;
    if (k === "name_en" && o._auto && "code" in o) o.code = uniqueCode(slug(v) || (A.sel.type === "rooms" ? "block" : "entrance"), A.sel.type, o);
    if (k === "category") { if (["lift", "stairs", "garden", "service"].includes(v)) o.searchable = false; else if (!o.searchable && v !== "restroom") o.searchable = true; }
    renderPlan(); updateSave();
    if (e.target.tagName === "SELECT" || e.target.type === "checkbox") renderInsp();
    else { refreshErrors(o); e.target.classList.toggle("bad", k === "name_en" && !String(v).trim()); }
  });
  // Photo upload: shrink to at most 1600 px (JPEG) in the browser, then store it in the public bucket.
  $("insp").addEventListener("change", async e => {
    if (e.target.id === "ent-file" && e.target.files[0]) return entrancePhoto(e.target.files[0]);
    if (e.target.id !== "ph-file" || !e.target.files[0]) return;
    const o = item(), file = e.target.files[0], msg = $("ph-up");
    if (file.size > 20e6) { msg.textContent = "That file is too large (max 20 MB)."; return; }
    msg.textContent = "Uploading…";
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.85));
      const path = `${o.id}-${Date.now()}.jpg`;
      const { error } = await A.sb.storage.from("nav-photos").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
      o.image_url = A.sb.storage.from("nav-photos").getPublicUrl(path).data.publicUrl;
      if (!o.title) o.title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 40);
      renderInsp(); renderPlan(); updateSave(); toast("Photo uploaded. Press Save to show it on the map.");
    } catch (err) { msg.textContent = "Upload failed: " + (err.message || err); }
  });
  function dropFloor(fid) {
    for (const t of ["rooms", "walkways", "start_points", "photo_points", "outdoor"]) A.data[t] = A.data[t].filter(x => x.floor_id !== fid);
    A.data.floors = A.data.floors.filter(f => f.id !== fid);
  }
  // Entrance photo: crop to 16:9 in the browser, upload 1600x900 JPEG to the public bucket.
  async function entrancePhoto(file) {
    const o = item(), msg = $("ent-up");
    if (file.size > 25e6) { msg.textContent = "That file is too large (max 25 MB)."; return; }
    const blob = await cropPhoto(file); if (!blob) return;
    msg.textContent = "Uploading…";
    try {
      const path = `entrance-${o.code || o.id}-${Date.now()}.jpg`;
      const { error } = await A.sb.storage.from("nav-photos").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
      o.photo_url = A.sb.storage.from("nav-photos").getPublicUrl(path).data.publicUrl;
      renderInsp(); updateSave(); toast("Photo added. Press Save to show it to visitors.");
    } catch (err) { const m = $("ent-up"); if (m) m.textContent = "Upload failed: " + (err.message || err); }
  }
  function cropPhoto(file) {
    return new Promise(async resolve => {
      let bmp; try { bmp = await createImageBitmap(file); } catch { toast("Could not read that image.", true); return resolve(null); }
      const cv = $("crop-cv"), g = cv.getContext("2d"), W = cv.width, H = cv.height, base = Math.max(W / bmp.width, H / bmp.height);
      const st = { z: 1, cx: bmp.width / 2, cy: bmp.height / 2 };
      const src = () => { const k = base * st.z, sw = W / k, sh = H / k; st.cx = Math.max(sw / 2, Math.min(bmp.width - sw / 2, st.cx)); st.cy = Math.max(sh / 2, Math.min(bmp.height - sh / 2, st.cy)); return [st.cx - sw / 2, st.cy - sh / 2, sw, sh]; };
      const draw = () => { g.clearRect(0, 0, W, H); g.drawImage(bmp, ...src(), 0, 0, W, H); };
      const zoom = $("crop-zoom"); zoom.value = 1; draw(); $("cropModal").hidden = false;
      let drag = null;
      const down = e => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); };
      const move = e => { if (!drag) return; const k = base * st.z * (cv.getBoundingClientRect().width / W); st.cx -= (e.clientX - drag.x) / k; st.cy -= (e.clientY - drag.y) / k; drag = { x: e.clientX, y: e.clientY }; draw(); };
      const up = () => (drag = null);
      const zin = () => { st.z = parseFloat(zoom.value); draw(); };
      const done = ok => {
        cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); zoom.removeEventListener("input", zin);
        $("crop-ok").onclick = $("crop-cancel").onclick = null; $("cropModal").hidden = true;
        if (!ok) return resolve(null);
        const out = document.createElement("canvas"); out.width = 1600; out.height = 900;
        out.getContext("2d").drawImage(bmp, ...src(), 0, 0, 1600, 900);
        out.toBlob(b => resolve(b), "image/jpeg", 0.86);
      };
      cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move); cv.addEventListener("pointerup", up); zoom.addEventListener("input", zin);
      $("crop-ok").onclick = () => done(true); $("crop-cancel").onclick = () => done(false);
    });
  }
  function refreshErrors(o) {
    const el = $("insp"); el.querySelectorAll("p.err").forEach(p => p.remove());
    const anchor = el.querySelector(".row:last-child");
    [A.sel.type === "rooms" ? warnOf(o) : ""].concat(errorsOf(A.sel.type, o)).filter(Boolean).forEach(x => { const p = document.createElement("p"); p.className = "err"; p.textContent = x; anchor.before(p); });
    const c = $("f-code"); if (c && document.activeElement !== c) c.value = o.code;
    const q = $("qrlink"); if (q) q.textContent = visitorUrl() + "?to=" + o.code;
  }
  $("insp").addEventListener("click", e => {
    const pk2 = e.target.closest("[data-pick2]"); if (pk2) { const t = pk2.dataset.pickt, o = A.data[t].find(x => x.id === pk2.dataset.pick2); if (o) zoomTo({ x: o.x, z: o.z, w: o.w || 0, d: o.d || 0 }); return select(t, pk2.dataset.pick2); }
    const pk = e.target.closest("[data-pick]"); if (pk) { const r = A.data.rooms.find(x => x.id === pk.dataset.pick); if (r) zoomTo(r); return select("rooms", pk.dataset.pick); }
    if (e.target.closest("#done")) return select(null);
    if (e.target.id === "gate-auto") { const o = item(); o.rot = e.target.checked ? null : (o.rot ?? autoGateRot(o)); renderPlan(); renderInsp(); updateSave(); return; }
    const rb = e.target.closest("[data-rotby]"); if (rb) { const o = item(); o.rot = ((o.rot || 0) + parseInt(rb.dataset.rotby) + 360) % 360; renderPlan(); renderInsp(); updateSave(); return; }
    const sd = e.target.closest("[data-side]"); if (sd) { const o = item(), m = o.meta || {}; let cur = String(m.sides ?? "NSEW"); cur = cur.includes(sd.dataset.side) ? cur.replace(sd.dataset.side, "") : cur + sd.dataset.side; o.meta = { ...m, sides: "NSEW".split("").filter(k => cur.includes(k)).join("") }; delete o.meta.open; renderPlan(); renderInsp(); updateSave(); return; }
    if (e.target.closest("#autodoor")) { const o = item(); autoDoor(o); renderPlan(); renderInsp(); updateSave(); return; }
    if (e.target.closest("#ev-here")) { const o = item(); setMode("events"); newEvent(o.code); return; }
    const ed = e.target.closest("[data-edit]"); if (ed) return enterBlock(ed.dataset.edit);
    if (e.target.closest("#blk-done")) return leaveBlock();
    if (e.target.closest("#go-out")) return enterOutside();
    if (e.target.closest("#cat-add")) return addCategory();
    const cd = e.target.closest("[data-catdel]"); if (cd) return deleteCategory(cd.dataset.catdel);
    if (e.target.closest("#blk-settings")) return select("blocks", A.block);
    const bk = e.target.closest("[data-blk]"); if (bk) { const b = A.data.blocks.find(x => x.id === bk.dataset.blk); A.floor = GROUND(); renderTabs(); zoomTo(b); return select("blocks", b.id); }
    if (e.target.closest("#blk-floor")) return $("add-floor").click();
    if (e.target.closest("#ent-nophoto")) { item().photo_url = ""; renderInsp(); updateSave(); return; }
    if (e.target.closest("#floor-del")) {
      if (!A.confirmDel) { A.confirmDel = true; return renderInsp(); }
      dropFloor(A.floor); A.floor = GROUND(); A.confirmDel = false; renderTabs(); fitView(); renderPlan(); renderInsp(); updateSave();
      toast("Floor deleted. Press Save to make it permanent."); return;
    }
    if (e.target.closest("#del")) {
      if (!A.confirmDel) { A.confirmDel = true; return renderInsp(); }
      if (A.sel.type === "blocks") {
        const b = item();
        A.data.floors.filter(f => f.block_id === b.id).forEach(f => dropFloor(f.id));
        A.data.outdoor = A.data.outdoor.filter(x => !(x.kind === "plate" && x.x === b.x && x.z === b.z && x.w === b.w && x.d === b.d));
        A.data.blocks = A.data.blocks.filter(x => x !== b); select(null); renderTabs();
        toast(`${b.name_en} and its upper floors deleted. Its ground-floor rooms are kept — delete them separately if needed. Press Save to make it permanent.`); return;
      }
      A.data[A.sel.type] = A.data[A.sel.type].filter(x => x.id !== A.sel.id); select(null);
      toast("Deleted. Press Save to make it permanent.");
    }
  });

  /* ---------- events ---------- */
  const pad2 = n => String(n).padStart(2, "0");
  const toLocal = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const fmt = iso => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const roomName = code => A.data?.rooms.find(r => r.code === code)?.name_en || (code ? code : "—");
  function statusOf(e) { const now = Date.now(); if (!e.active) return ["Hidden", "off"]; if (new Date(e.ends_at) <= now) return ["Finished", "off"]; if (new Date(e.starts_at) <= now) return ["Happening now", "now"]; return ["Upcoming", ""]; }
  async function loadEvents() {
    const { data, error } = await A.sb.from("nav_events").select("*").order("starts_at", { ascending: false });
    if (error) { toast("Could not load events: " + error.message, true); return; }
    A.events = data; renderEvents(); renderPlan();
  }
  function renderEvents() {
    if (!A.data) return;
    const q = ($("eq").value || "").trim().toLowerCase(), past = $("e-past").checked;
    const rows = A.events.filter(e => (past || new Date(e.ends_at) > new Date()) && (!q || [e.title, EVENT_KINDS[e.kind], roomName(e.room_code)].some(x => String(x).toLowerCase().includes(q))));
    $("ebody").innerHTML = rows.map(e => { const [s, c] = statusOf(e); return `<tr data-ev="${e.id}" class="${A.ev?.id === e.id ? "on" : ""}"><td><b>${esc(e.title)}</b><small>${esc(EVENT_KINDS[e.kind] || e.kind)}</small></td><td>${esc(roomName(e.room_code))}</td><td>${esc(fmt(e.starts_at))}<small>to ${esc(fmt(e.ends_at))}</small></td><td><span class="pill ${c}">${s}</span></td></tr>`; }).join("")
      || `<tr><td colspan="4" class="muted">No events yet. Press <b>+ Announce event</b> to add a camp, blood donation drive or other event.</td></tr>`;
    renderEventForm();
  }
  function newEvent(roomCode) {
    const s = new Date(); s.setMinutes(0, 0, 0); s.setHours(s.getHours() + 1);
    const en = new Date(s); en.setHours(en.getHours() + 4);
    A.ev = { id: null, title: "", kind: "camp", room_code: roomCode || "", starts_at: s.toISOString(), ends_at: en.toISOString(), description: "", active: true };
    A.confirmDel = false; renderEvents(); const t = $("ev-title"); if (t) t.focus();
  }
  function renderEventForm() {
    const el = $("einsp"), e = A.ev;
    if (!e) { el.innerHTML = `<h3>Events</h3><p class="hint">Announce camps, blood donation drives and other events. Each event is pinned to a room on the map with a pulsing marker, listed in the visitor app's <b>Events</b> tab, and disappears by itself when it ends.</p><button class="save" id="ev-new">+ Announce event</button>`; return; }
    const rooms = A.data.rooms.filter(r => !["service", "garden"].includes(r.category)).sort((a, b) => a.name_en.localeCompare(b.name_en, undefined, { numeric: true }));
    el.innerHTML = `<h3>${e.id ? "Edit event" : "New event"}</h3>
      <label class="field"><span class="lbl">Event name *</span><input type="text" id="ev-title" value="${esc(e.title)}" placeholder="e.g. Free Diabetes Screening Camp"></label>
      <label class="field"><span class="lbl">Type</span><select id="ev-kind">${Object.entries(EVENT_KINDS).map(([k, l]) => opt(k, e.kind, l)).join("")}</select></label>
      <label class="field"><span class="lbl">Where (room) *</span><input type="search" id="ev-rq" class="bsearch" placeholder="Type to filter rooms…">
        <select id="ev-room" size="6">${rooms.map(r => opt(r.code, e.room_code, r.name_en)).join("")}</select></label>
      <label class="field"><span class="lbl">Starts *</span><input type="datetime-local" id="ev-start" value="${toLocal(e.starts_at)}"></label>
      <label class="field"><span class="lbl">Ends *</span><input type="datetime-local" id="ev-end" value="${toLocal(e.ends_at)}"></label>
      <label class="field"><span class="lbl">Details for visitors</span><textarea id="ev-desc" rows="4" maxlength="600" placeholder="e.g. Walk-in, free for all. Bring your ID card.">${esc(e.description)}</textarea></label>
      <label class="chk"><input type="checkbox" id="ev-active"${e.active ? " checked" : ""}> Show to visitors</label>
      <p class="err" id="ev-err"></p>
      <div class="row"><button class="save" id="ev-save">${e.id ? "Save event" : "Publish event"}</button>${e.id ? `<button class="danger${A.confirmDel ? " sure" : ""}" id="ev-del">${A.confirmDel ? "Click again to delete" : "Delete"}</button>` : `<button class="tbtn" id="ev-cancel">Cancel</button>`}</div>`;
  }
  $("eq").addEventListener("input", renderEvents);
  $("e-past").addEventListener("change", renderEvents);
  $("add-event").addEventListener("click", () => newEvent());
  $("ebody").addEventListener("click", e => { const tr = e.target.closest("[data-ev]"); if (!tr) return; A.ev = { ...A.events.find(x => x.id === tr.dataset.ev) }; A.confirmDel = false; renderEvents(); });
  $("einsp").addEventListener("input", e => {
    if (e.target.id === "ev-rq") { const q = e.target.value.trim().toLowerCase(); [...$("ev-room").options].forEach(o => (o.hidden = !!q && !o.text.toLowerCase().includes(q))); }
  });
  $("einsp").addEventListener("click", async e => {
    if (e.target.closest("#ev-new")) return newEvent();
    if (e.target.closest("#ev-cancel")) { A.ev = null; return renderEvents(); }
    if (e.target.closest("#ev-del")) {
      if (!A.confirmDel) { A.confirmDel = true; return renderEventForm(); }
      const { error } = await A.sb.from("nav_events").delete().eq("id", A.ev.id);
      if (error) return toast("Delete failed: " + error.message, true);
      A.ev = null; A.confirmDel = false; toast("Event deleted."); return loadEvents();
    }
    if (e.target.closest("#ev-save")) {
      const ev = {
        title: $("ev-title").value.trim(), kind: $("ev-kind").value, room_code: $("ev-room").value || null,
        starts_at: new Date($("ev-start").value).toISOString(), ends_at: new Date($("ev-end").value).toISOString(),
        description: $("ev-desc").value.trim(), active: $("ev-active").checked,
      };
      const err = !ev.title ? "Give the event a name." : !ev.room_code ? "Pick the room where it happens." : !(new Date(ev.ends_at) > new Date(ev.starts_at)) ? "The end must be after the start." : "";
      if (err) { $("ev-err").textContent = err; return; }
      const q = A.ev.id ? A.sb.from("nav_events").update(ev).eq("id", A.ev.id).select().single() : A.sb.from("nav_events").insert(ev).select().single();
      const { data, error } = await q;
      if (error) { $("ev-err").textContent = "Save failed: " + error.message; return; }
      A.ev = data; toast(ev.active ? "Event published. Visitors see it on the map and in the Events tab." : "Event saved (hidden from visitors)."); loadEvents();
    }
  });


  /* ---------- QR codes ---------- */
  // A QR point is a start point (kind "kiosk") on the corridor in front of the block the poster is
  // pasted next to. Scanning opens the visitor map with that spot as "You are here", zoomed in on it.
  const scanUrl = code => new URL("../?at=" + encodeURIComponent(code), location.href).href;
  const qrPoints = () => A.data.start_points.filter(p => p.kind === "kiosk");
  function corridorSpot(room) {
    const d = doorInfo(room), o = OUT[room.door_side] || [0, 0], p = { x: d.x + o[0] * 0.3, z: d.z + o[1] * 0.3 };
    let best = null;
    for (const w of A.data.walkways.filter(w => w.floor_id === room.floor_id)) {
      const horiz = w.w >= w.d;
      const a = horiz ? { x: w.x, z: w.z + w.d / 2 } : { x: w.x + w.w / 2, z: w.z }, b = horiz ? { x: w.x + w.w, z: w.z + w.d / 2 } : { x: w.x + w.w / 2, z: w.z + w.d };
      const L2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / L2)) : 0;
      const q = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) }, dist = Math.hypot(q.x - p.x, q.z - p.z);
      if (!best || dist < best.dist) best = { ...q, dist };
    }
    return best && best.dist < 4 ? { x: r2(best.x), z: r2(best.z) } : { x: r2(p.x), z: r2(p.z) };
  }
  const nearestRoom = pt => {
    const named = /^near\s+(.+)$/i.exec(pt.name_en || "");
    const byName = named && A.data.rooms.find(r => r.name_en.toLowerCase() === named[1].trim().toLowerCase());
    if (byName) return byName;
    let best = null;
    for (const r of A.data.rooms.filter(r => r.floor_id === pt.floor_id && !NOT_ROUTED.has(r.category))) {
      const d = doorInfo(r), dist = Math.hypot(d.x - pt.x, d.z - pt.z);
      if (!best || dist < best.dist) best = { r, dist };
    }
    return best ? best.r : null;
  };
  function renderQr() {
    if (!A.data) return;
    const q = ($("qq").value || "").trim().toLowerCase();
    const rows = qrPoints().filter(p => !q || [p.name_en, p.code, nearestRoom(p)?.name_en].some(x => String(x || "").toLowerCase().includes(q)));
    $("qbody").innerHTML = rows.map(p => `<tr data-qr="${p.id}" class="${A.qr?.id === p.id ? "on" : ""}"><td><b>${esc(p.name_en)}</b></td><td>${esc(nearestRoom(p)?.name_en || "—")}</td><td><small class="mono">?at=${esc(p.code)}</small></td></tr>`).join("")
      || `<tr><td colspan="3" class="muted">No QR codes yet. Press <b>+ New QR code</b>, pick the room the poster will be pasted next to, and print it.</td></tr>`;
    renderQrPanel();
  }
  function renderQrPanel() {
    const el = $("qinsp"), p = A.qr;
    if (!p) {
      el.innerHTML = `<h3>QR codes</h3><p class="hint">Print a QR poster for a wall, pillar or reception desk. A visitor who scans it sees the map with <b>You are here</b> at that spot, zoomed in on it, and can search where to go from there.</p><button class="save" id="qr-new">+ New QR code</button>`;
      return;
    }
    if (p === "new") {
      const rooms = A.data.rooms.filter(r => !NOT_ROUTED.has(r.category)).sort((a, b) => a.name_en.localeCompare(b.name_en, undefined, { numeric: true }));
      el.innerHTML = `<h3>New QR code</h3>
        <label class="field"><span class="lbl">Where will the poster be pasted? Next to… *</span><input type="search" id="qr-rq" class="bsearch" placeholder="Type to filter, e.g. Billing, Lift, Pharmacy">
          <select id="qr-room" size="8">${rooms.map(r => opt(r.code, "", r.name_en)).join("")}</select></label>
        <label class="field"><span class="lbl">Text on the poster</span><input type="text" id="qr-name" placeholder="e.g. Near Billing Counters" maxlength="60"></label>
        <p class="hint">The QR point is placed on the corridor in front of the chosen room's door. You can fine-tune it later in <b>Map</b>.</p>
        <p class="err" id="qr-err"></p>
        <div class="row"><button class="save" id="qr-make">Generate QR</button><button class="tbtn" id="qr-cancel">Cancel</button></div>`;
      return;
    }
    el.innerHTML = `<h3>${esc(p.name_en)}</h3>
      <canvas id="qr-poster" class="qrPoster" width="1240" height="1754" aria-label="QR poster preview"></canvas>
      <p class="hint mono qrLink">${esc(scanUrl(p.code))}</p>
      <div class="row"><button class="save" id="qr-dl">Download poster (PNG)</button><button class="tbtn" id="qr-print">Print</button></div>
      <div class="row"><a class="tbtn" href="${esc(scanUrl(p.code))}" target="_blank" rel="noopener">Test the link</a><button class="danger${A.confirmDel ? " sure" : ""}" id="qr-del">${A.confirmDel ? "Click again to delete" : "Delete"}</button></div>`;
    drawPoster($("qr-poster"), p);
  }
  function drawPoster(cv, p) {
    const g = cv.getContext("2d"), W = cv.width, H = cv.height, near = nearestRoom(p);
    const qr = qrcode(0, "M"); qr.addData(scanUrl(p.code)); qr.make();
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#1f3b5c"; g.fillRect(0, 0, W, 230);
    g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 64px Inter, system-ui, sans-serif"; g.fillText(A.data.settings.hospital_name || "Hospital map", W / 2, 95, W - 120);
    g.font = "500 38px Inter, system-ui, sans-serif"; g.fillText("Indoor map & directions", W / 2, 170);
    g.fillStyle = "#e5484d"; g.beginPath(); g.arc(W / 2, 330, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#14213d"; g.font = "800 92px Inter, system-ui, sans-serif"; g.fillText("You are here", W / 2, 450);
    g.fillStyle = "#3d4b5f"; g.font = "600 50px Inter, system-ui, sans-serif"; g.fillText(p.name_en, W / 2, 545, W - 120);
    const n = qr.getModuleCount(), size = 760, cell = Math.floor(size / (n + 8)), qs = cell * (n + 8), x0 = (W - qs) / 2, y0 = 610;
    g.fillStyle = "#ffffff"; g.fillRect(x0, y0, qs, qs); g.fillStyle = "#000000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(x0 + (c + 4) * cell, y0 + (r + 4) * cell, cell, cell);
    g.strokeStyle = "#1f3b5c"; g.lineWidth = 6; g.strokeRect(x0 - 3, y0 - 3, qs + 6, qs + 6);
    g.fillStyle = "#14213d"; g.font = "700 52px Inter, system-ui, sans-serif"; g.fillText("Scan with your phone camera", W / 2, y0 + qs + 85);
    g.fillStyle = "#3d4b5f"; g.font = "500 38px Inter, system-ui, sans-serif";
    g.fillText("See the map from this spot and get walking", W / 2, y0 + qs + 150); g.fillText("directions to any department.", W / 2, y0 + qs + 198);
    g.fillStyle = "#eef2f7"; g.fillRect(0, H - 110, W, 110);
    g.fillStyle = "#6b7a8f"; g.font = "500 30px Inter, system-ui, sans-serif"; g.fillText(`QR ${p.code}${near ? " · next to " + near.name_en : ""} · NaviSpace`, W / 2, H - 55, W - 80);
  }
  $("qq").addEventListener("input", renderQr);
  $("add-qr").addEventListener("click", () => { A.qr = "new"; A.confirmDel = false; renderQr(); });
  $("qbody").addEventListener("click", e => { const tr = e.target.closest("[data-qr]"); if (!tr) return; A.qr = qrPoints().find(p => p.id === tr.dataset.qr); A.confirmDel = false; renderQr(); });
  $("qinsp").addEventListener("input", e => {
    if (e.target.id === "qr-rq") { const q = e.target.value.trim().toLowerCase(); [...$("qr-room").options].forEach(o => (o.hidden = !!q && !o.text.toLowerCase().includes(q))); }
  });
  $("qinsp").addEventListener("change", e => {
    if (e.target.id === "qr-room") { const n = $("qr-name"); const r = A.data.rooms.find(x => x.code === e.target.value); if (r && (!n.value || n.dataset.auto)) { n.value = "Near " + r.name_en; n.dataset.auto = "1"; } }
    if (e.target.id === "qr-name") delete e.target.dataset.auto;
  });
  $("qinsp").addEventListener("click", async e => {
    if (e.target.closest("#qr-new")) { A.qr = "new"; return renderQr(); }
    if (e.target.closest("#qr-cancel")) { A.qr = null; return renderQr(); }
    if (e.target.closest("#qr-make")) {
      const room = A.data.rooms.find(x => x.code === $("qr-room").value), name = $("qr-name").value.trim() || (room ? "Near " + room.name_en : "");
      if (!room) { $("qr-err").textContent = "Pick the room the poster will be pasted next to."; return; }
      const spot = corridorSpot(room);
      const row = { id: uid(), code: uniqueCode(slug("qr-" + room.code), "start_points"), floor_id: room.floor_id, kind: "kiosk", name_en: name, name_ta: "", x: spot.x, z: spot.z };
      const { error } = await A.sb.from("nav_start_points").insert(row);
      if (error) { $("qr-err").textContent = "Could not create: " + error.message; return; }
      if (!A.data.start_points.some(x => x.id === row.id)) A.data.start_points.push(row);
      if (!A.orig.start_points.some(x => x.id === row.id)) A.orig.start_points.push({ ...row });
      A.qr = row; toast("QR code created. Download or print the poster."); return renderQr();
    }
    if (e.target.closest("#qr-dl")) {
      const a = document.createElement("a"); a.download = `QR-${A.qr.code}.png`; a.href = $("qr-poster").toDataURL("image/png"); a.click(); return;
    }
    if (e.target.closest("#qr-print")) {
      const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups to print.", true); return; }
      w.document.write(`<title>QR ${esc(A.qr.code)}</title><style>@page{size:A5;margin:0}body{margin:0}img{width:100%;display:block}</style><img src="${$("qr-poster").toDataURL("image/png")}" onload="setTimeout(()=>print(),200)">`);
      w.document.close(); return;
    }
    if (e.target.closest("#qr-del")) {
      if (!A.confirmDel) { A.confirmDel = true; return renderQrPanel(); }
      const { error } = await A.sb.from("nav_start_points").delete().eq("id", A.qr.id);
      if (error) return toast("Delete failed: " + error.message, true);
      A.data.start_points = A.data.start_points.filter(p => p.id !== A.qr.id); A.orig.start_points = A.orig.start_points.filter(p => p.id !== A.qr.id);
      A.qr = null; A.confirmDel = false; toast("QR code deleted. Remove the printed poster too."); renderQr(); renderPlan();
    }
  });

  /* ---------- start ---------- */
  const { data: sess } = await A.sb.auth.getSession();
  if (sess && sess.session) await afterLogin(); else $("login").hidden = false;
})();
