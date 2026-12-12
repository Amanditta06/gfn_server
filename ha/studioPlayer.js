// =========================================================================
// ha/studioPlayer.js — HEAVY AIR "Cinema Studio": plays a studio scene inside the game's own world.
// Aircraft go through the world's normal snapshot path (so they look and animate exactly as in a match: gear, flaps, afterburner, vapour, smoke...),
// ships use the naval models + naval effects, and every effect (tracers, shells, missiles, flares, explosions, fires) uses the game's own particle systems.
// Sound is the game's positional 3D audio, heard from the camera that is on screen: Doppler, distance, engines, Mach cone / sonic boom.
// Everything is a pure function of the clock T (plus "fire once when the clock passes" events), so the editor can scrub and rewind freely.
// =========================================================================
import * as THREE from "three";
import { AIRCRAFT, HA_CONFIG, sampleSurfaceHeight, getMapDef } from "./catalog.js";
import { SHIPS } from "./ships.js";
import { buildShipModel } from "./shipModels.js";
import { createNavalFx } from "./navalFx.js";
import { samplePose, makePose, missilePos, bombPos, focusOf, waterLevel, MISSILE_SPEED } from "./studioScene.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const TEAM_COL = [0x22d3ee, 0xef4444];
const CAM_COL = [0x38bdf8, 0xf59e0b, 0xa78bfa];

export function createStudioPlayer({ world, SFX, engineProfile, createFx } = {}) {
  const makeFx = createFx || createNavalFx;
  const scene3 = world.getScene();
  let S = null, sim = null, resolved = null;
  let mapId = null, weather = null, tod = null, fx = null, wl = 0;
  const V = new Map();                         // entity id -> runtime vehicle
  const planes = [], frame = { st: 0, planes, missiles: [], events: [], bases: undefined };
  const camOut = { x: 0, y: 200, z: 0, lx: 0, ly: 100, lz: 100, roll: 0, fov: 55 };
  const camPos = new THREE.Vector3(), camPrev = new THREE.Vector3(), camVel = new THREE.Vector3();
  let camInit = false;
  let T = 0, lastT = 0, started = false, debugSet = false;
  const shells = [], missileObjs = new Map(), bombObjs = new Map();
  const ACTS = () => (sim && sim.actions) || (S ? S.actions : []);
  let gunAcc = new Map(), gunSfx = new Map(), flareNext = new Map();
  const P = makePose(), P2 = makePose(), pos = new THREE.Vector3(), vel = new THREE.Vector3();
  const shellGeo = new THREE.BoxGeometry(0.4, 0.4, 1), shellMat = new THREE.MeshBasicMaterial({ color: 0xffd36e });
  const misGeo = new THREE.CylinderGeometry(0.28, 0.32, 5.5, 8); if (misGeo.rotateX) misGeo.rotateX(Math.PI / 2);
  const misMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, metalness: 0.3 });
  const bombGeo = new THREE.CylinderGeometry(0.3, 0.3, 2.2, 8); if (bombGeo.rotateX) bombGeo.rotateX(Math.PI / 2);
  const bombMat = new THREE.MeshStandardMaterial({ color: 0x3f4a3a, roughness: 0.7, metalness: 0.2 });
  const noseGeo = new THREE.ConeGeometry(0.28, 1.4, 10); if (noseGeo.rotateX) noseGeo.rotateX(Math.PI / 2);
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5, metalness: 0.3 });
  const info = { audio: true };
  let markers = null, markersShow = false, markerSig = "";

  const playAt = (kind, p, vol = 1, delay = 0) => { try { SFX.playAt(kind, p.x, p.y, p.z, vol, delay); } catch (e) { /* audio must never break the film */ } };
  const deathOf = (id) => (resolved && resolved.deaths.get(id)) || null;

  // ------------------------------------------------------------------------------------------------ vehicles
  function makeAirRT(e) {
    const def = AIRCRAFT[e.type];
    return { e, kind: "air", def, plane: { id: "st_" + e.id, ac: e.type, team: e.team, sk: "default", alive: 0, wd: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, thr: 0.8, onG: 0, pt: [100, 100, 100, 100], gd: 0, fs: 0, ba: 0, fm: 0, hp: 100, mhp: 100, netIdx: 0, nm: e.name || def.name, k: 0, d: 0 },
      sb: { wasSupersonic: false, outside: true, prevAlong: 0, lastBoomAt: 0, whistleAt: 0, whistleDist: 0, init: false }, deadDone: false, burnDone: false };
  }
  function makeShipRT(e) {
    const def = SHIPS[e.type]; let root;
    try { root = buildShipModel(def); } catch (err) { console.warn("[studio] ship model failed", e.type, err); root = new THREE.Group(); root.userData = { turrets: [], elev: [], recoil: [], funnels: [], radars: [], teamMats: [] }; }
    for (const m of (root.userData.teamMats || [])) { try { m.color.setHex(TEAM_COL[e.team] || 0x22d3ee); } catch (err) { /* cosmetic */ } }
    root.visible = false; scene3.add(root);
    const main = def.mounts.map((m, i) => ({ m, i })).filter((q) => q.m.group === "main");
    const rofs = main.map((q) => (q.m.stats && q.m.stats.rof) || 3);
    return { e, kind: "ship", def, root, body: root.children[0], ud: root.userData, wake: {}, yaw: def.mounts.map((m) => m.center), el: def.mounts.map(() => 0), rc: def.mounts.map(() => 0),
      smokeAcc: 0, burnAcc: 0, main, period: clamp(60 / Math.max(0.5, Math.min(...(rofs.length ? rofs : [3]))), 2.2, 14), x: 0, z: 0, hdg: 0, u: 0, sinkP: 0, deadDone: false };
  }
  function removeRT(rt) {
    if (rt.kind === "ship") { try { scene3.remove(rt.root); rt.root.traverse((o) => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); }); } catch (e) { /* ignore */ } }
  }
  function syncVehicles() {
    const ids = new Set(S.ents.map((e) => e.id));
    for (const [id, rt] of V) if (!ids.has(id) || rt.e.type !== S.ents.find((q) => q.id === id).type || rt.e.team !== S.ents.find((q) => q.id === id).team) { removeRT(rt); V.delete(id); }
    for (const e of S.ents) {
      const rt = V.get(e.id);
      if (rt) { rt.e = e; continue; }
      try { V.set(e.id, e.kind === "air" ? makeAirRT(e) : makeShipRT(e)); } catch (err) { console.warn("[studio] vehicle failed", e.type, err); }
    }
    planes.length = 0; for (const rt of V.values()) if (rt.kind === "air") planes.push(rt.plane);
  }

  function ensureWorld(scene) {
    if (mapId !== scene.map || weather !== scene.weather || tod !== (scene.time || "noon")) {
      const mapChanged = mapId !== scene.map;
      world.setMap(scene.map, scene.weather, scene.time || "noon");
      mapId = scene.map; weather = scene.weather; tod = scene.time || "noon"; wl = waterLevel(scene.map);
      if (mapChanged) { if (fx) { try { fx.dispose(); } catch (e) { /* ignore */ } fx = null; } try { fx = makeFx(scene3, { waterY: wl }); } catch (e) { console.warn("[studio] naval fx unavailable", e); fx = null; } }
      hardReset();
    }
    if (!fx) { try { fx = makeFx(scene3, { waterY: wl }); } catch (e) { fx = null; } }
  }

  function clearTransient() {
    for (const sp of shells) scene3.remove(sp.mesh); shells.length = 0;
    for (const m of missileObjs.values()) scene3.remove(m.mesh); missileObjs.clear();
    for (const b of bombObjs.values()) scene3.remove(b.mesh); bombObjs.clear();
    gunAcc = new Map(); gunSfx = new Map(); flareNext = new Map();
    for (const rt of V.values()) { rt.deadDone = false; rt.wake = {}; if (rt.sb) rt.sb = { wasSupersonic: false, outside: true, prevAlong: 0, lastBoomAt: 0, whistleAt: 0, whistleDist: 0, init: false }; }
    if (fx) { try { fx.clear(); } catch (e) { /* ignore */ } }
    frame.events.length = 0;
  }
  function hardReset() { try { world.resetMatch(); } catch (e) { /* ignore */ } clearTransient(); silence(); camInit = false; }
  function silence() { try { SFX.updateNearbyEngines(0, 1, 0, 1); SFX.updateEngine(false); SFX.updateSiren && SFX.updateSiren(0, 0, 1); } catch (e) { /* ignore */ } }

  function setScene(scene, simResult) {
    S = scene; sim = simResult; resolved = simResult.resolved;
    ensureWorld(scene); syncVehicles();
    buildMarkers();
  }

  /** a discrete jump of the clock (scrub / click / loop): drop every transient effect. hard = also rebuild the world's aircraft (so no stale smoke trails stay in the sky) */
  function seek(t, hard) { if (hard) hardReset(); else clearTransient(); lastT = t; T = t; }

  // ------------------------------------------------------------------------------------------------ per-frame
  function step(opt) {
    if (!S) return;
    const dt = clamp(opt.dt || 0, 0, 0.1), rate = opt.rate || 1, playing = Boolean(opt.playing);
    T = opt.T;
    const jumped = T < lastT - 1e-6 || T - lastT > 0.6;
    if (jumped) { clearTransient(); lastT = T; }
    const dtS = playing ? dt * rate : 0;
    const cam = opt.cam; camOut.x = cam.x; camOut.y = cam.y; camOut.z = cam.z; camOut.lx = cam.lx; camOut.ly = cam.ly; camOut.lz = cam.lz; camOut.fov = cam.fov || 55; camOut.roll = (cam.roll || 0) * Math.PI / 180;
    camPos.set(cam.x, cam.y, cam.z);
    if (!camInit || jumped) { camPrev.copy(camPos); camInit = true; }
    if (dt > 0) { camVel.copy(camPos).sub(camPrev).divideScalar(Math.max(dt, 1e-3)); camVel.clampLength(0, 400); }
    camPrev.copy(camPos);
    if (!debugSet) { world.setDebugCamera(() => camOut); debugSet = true; }

    // ---- aircraft: through the world's snapshot interpolation (it draws remote aircraft ~115 ms behind the newest snapshot: feed slightly ahead while playing)
    const tFeed = T + (playing ? 0.115 * rate : 0);
    for (const rt of V.values()) {
      if (rt.kind !== "air") continue;
      const e = rt.e, tr = sim.tracks.get(e.id), p = rt.plane;
      if (!tr) { p.alive = 0; continue; }
      const dAt = deathOf(e.id), dead = dAt ? T >= dAt.t : false;
      samplePose(tr, e, clamp(tFeed, tr.t0, Infinity), P, dAt ? dAt.t : Infinity);
      p.alive = (T >= tr.t0 && !dead) ? 1 : 0;
      p.x = P.x; p.y = P.y; p.z = P.z; p.qx = P.qx; p.qy = P.qy; p.qz = P.qz; p.qw = P.qw; p.vx = P.vx; p.vy = P.vy; p.vz = P.vz;
      p.thr = clamp(P.thr, 0, 1); p.gd = P.gd; p.fs = P.fs; p.team = e.team;
      const burning = ACTS().some((a) => a.kind === "burn" && a.ent === e.id && a.t <= T);
      p.fm = burning ? 1 | 8 : 0; p.hp = burning ? 22 : 100; p.pt = burning ? [30, 100, 90, 20] : [100, 100, 100, 100];
    }
    frame.st = performance.now();
    try { world.syncFrame(frame, null, null); } catch (err) { if (!info.warnedSync) { info.warnedSync = true; console.warn("[studio] syncFrame", err); } }
    frame.events.length = 0;

    // ---- ships
    for (const rt of V.values()) if (rt.kind === "ship") updateShip(rt, dtS, playing);

    // ---- one-shot events + timed actions
    if (playing && !jumped) runActions(lastT, T, dtS);
    updateMissiles(dtS);
    updateBombs();
    updateShells(dtS);
    if (fx) { try { fx.update(dtS, camPos); } catch (e) { /* cosmetic */ } }
    lastT = T;

    // ---- markers (editor only)
    if (markers) { markers.visible = markersShow && Boolean(opt.markers); if (markers.visible) scaleMarkers(); }

    // ---- sound
    if (opt.audio !== false) updateAudio(dtS, playing);
    try { world.render(Math.max(dtS, 0.0001), null, null, {}, null); } catch (err) { if (!info.warnedRender) { info.warnedRender = true; console.warn("[studio] render", err); } }
  }

  // ------------------------------------------------------------------------------------------------ ships
  function updateShip(rt, dt, playing) {
    const e = rt.e, tr = sim.tracks.get(e.id), root = rt.root;
    if (!tr || !fx) { root.visible = false; return; }
    const dAt = deathOf(e.id), tDead = dAt ? dAt.t : Infinity;
    samplePose(tr, e, Math.max(T, tr.t0), P);
    const alive = T >= tr.t0;
    rt.sinkP = T > tDead ? clamp((T - tDead) / 28, 0, 1) : 0;
    root.visible = alive && rt.sinkP < 1;
    if (!alive) return;
    rt.x = P.x; rt.z = P.z; rt.hdg = P.hdg; rt.u = P.spd;
    const def = rt.def, sh = Math.sin(P.hdg), ch = Math.cos(P.hdg), tt = T * 0.9 + e.x * 0.001;
    const burnA = ACTS().filter((a) => a.kind === "burn" && a.ent === e.id && a.t <= T).length > 0 || T > tDead;
    root.position.set(P.x, wl + Math.sin(tt) * 0.09 - rt.sinkP * (def.freeboard + def.draft + 10), P.z);
    root.rotation.y = P.hdg;
    if (rt.body) { rt.body.rotation.z = P.roll + Math.sin(tt * 0.8 + 1) * 0.012 + rt.sinkP * 0.7 * (def.beam > 18 ? 1 : -1); rt.body.rotation.x = Math.sin(tt * 0.6) * 0.008 - rt.sinkP * 0.12; }
    // turrets: main + secondary guns track the current gun target (the target of an active "fire" action), otherwise they rest forward
    const tg = activeFireTarget(e.id, T);
    def.mounts.forEach((m, i) => {
      const tr0 = rt.ud.turrets && rt.ud.turrets[i]; if (!tr0) return;
      let desired = m.center, elT = 0;
      if (tg && (m.group === "main" || m.group === "sec")) {
        const mx = P.x + sh * m.z + ch * m.x, mz = P.z + ch * m.z - sh * m.x;
        const theta = Math.atan2(tg.x - mx, tg.z - mz), rel = wrapPi(theta - P.hdg), off = wrapPi(rel - m.center);
        desired = wrapPi(m.center + clamp(off, -m.half, m.half));
        const R = Math.hypot(tg.x - mx, tg.z - mz); elT = clamp(0.04 + R / 14000, m.stats.elMin, m.stats.elMax);
      }
      const rate = ((m.stats && m.stats.traverse) || 25) * Math.PI / 180 * Math.max(dt, 1 / 120) * (playing ? 2.2 : 40);
      rt.yaw[i] = wrapPi(rt.yaw[i] + clamp(wrapPi(desired - rt.yaw[i]), -rate, rate));
      rt.el[i] += clamp(elT - rt.el[i], -0.5 * Math.max(dt, 1 / 120) * (playing ? 1 : 40), 0.5 * Math.max(dt, 1 / 120) * (playing ? 1 : 40));
      tr0.rotation.y = rt.yaw[i];
      const trun = rt.ud.elev && rt.ud.elev[i]; if (trun) trun.rotation.x = -rt.el[i];
      if (rt.rc[i] > 0) { rt.rc[i] = Math.max(0, rt.rc[i] - dt * 2.2); const rec = rt.ud.recoil && rt.ud.recoil[i]; if (rec) { if (rec._bz === undefined) rec._bz = rec.position.z; rec.position.z = rec._bz - 0.45 * rt.rc[i]; } }
    });
    if (rt.ud.radars && dt > 0) for (const r of rt.ud.radars) { if (r && r.rotation) r.rotation.y += dt * 2.6; }
    if (dt <= 0) return;
    const camD = Math.hypot(P.x - camPos.x, P.z - camPos.z);
    fx.shipWake(rt.wake, dt, { x: P.x, z: P.z, hdg: P.hdg, u: P.spd, L: def.length, B: def.beam, sp: clamp(P.spd / def.maxSpeed, 0, 1), camD });
    rt.smokeAcc += dt * (1.8 + 2.2 * (burnA ? 1 : 0));
    while (rt.smokeAcc >= 1) {
      rt.smokeAcc -= 1;
      if (rt.ud.funnels && rt.ud.funnels.length && T <= tDead + 18) { const f = rt.ud.funnels[(Math.random() * rt.ud.funnels.length) | 0]; fx.funnel(P.x + sh * f.z + ch * f.x, wl + f.y - rt.sinkP * 8, P.z + ch * f.z - sh * f.x, -sh * P.spd * 0.06 + (Math.random() - 0.5) * 2, -ch * P.spd * 0.06 + (Math.random() - 0.5) * 2, clamp(0.55 + def.beam * 0.045, 0.6, 2.2), burnA); }
    }
    if (burnA) {
      rt.burnAcc += dt * 14;
      while (rt.burnAcc >= 1) { rt.burnAcc -= 1; const lz = (Math.random() - 0.5) * def.length * 0.6, lx = (Math.random() - 0.5) * def.beam * 0.4; fx.burn(P.x + sh * lz + ch * lx, wl + def.freeboard + 2.5 - rt.sinkP * 8, P.z + ch * lz - sh * lx, clamp(0.9 + def.beam * 0.06, 1, 2.6) * 1.6, { x: -sh * P.spd, z: -ch * P.spd }); }
    }
  }
  function activeFireTarget(id, t) {
    for (const a of ACTS()) {
      if (a.kind !== "fire" || a.ent !== id || t < a.t - 0.4 || t > a.t + a.dur + 1.2) continue;
      if (a.tgt) { const tr = sim.tracks.get(a.tgt), te = S.ents.find((q) => q.id === a.tgt); if (tr && te) { samplePose(tr, te, Math.max(t, tr.t0), P2); return { x: P2.x, z: P2.z }; } }
      return { x: a.tx, z: a.tz };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------------ actions
  function entPose(id, t, out) { const e = S.ents.find((q) => q.id === id), tr = sim.tracks.get(id); if (!e || !tr) return null; samplePose(tr, e, Math.max(t, tr.t0), out); return e; }
  function runActions(t0, t1, dt) {
    const once = (a, tt, fn) => { if (t0 < tt && t1 >= tt) fn(); };
    for (const a of ACTS()) {
      const e = a.ent ? S.ents.find((q) => q.id === a.ent) : null;
      if (a.kind === "missile") { const m = resolved.missiles.find((q) => q.id === a.id); if (m) { once(a, m.t0, () => launchMissile(m)); once(a, m.t1, () => impactMissile(m)); } }
      else if (a.kind === "destroy" || a.kind === "burn") { if (a.kind === "destroy") once(a, a.t, () => explodeEntity(a.ent, 1)); }
      else if (a.kind === "bomb") { for (const b of resolved.bombs) if (b.act === a) { once(a, b.t0, () => launchBomb(b)); once(a, b.t1, () => impactBomb(b)); } }
      else if (a.kind === "blast") once(a, a.t, () => blastAt(a.tx, a.tz, a.size));
      else if (a.kind === "flare" && e && e.kind === "air") flares(a, e, t0, t1);
      else if (a.kind === "fire" && e) { if (t1 >= a.t && t0 <= a.t + a.dur) { if (e.kind === "air") airGuns(a, e, t0, t1, dt); else shipGuns(a, e, t0, t1); } }
    }
    for (const [id, d] of resolved.deaths) { if (d.kind === "destroy") continue; const rt = V.get(id); if (rt && !rt.deadDone && t0 < d.t && t1 >= d.t) { rt.deadDone = true; explodeEntity(id, d.kind === "crash" ? 0.8 : 1); } }
  }
  function explodeEntity(id, size) {
    const rt = V.get(id); if (!rt) return; const e = rt.e; entPose(id, T, P); const p = P;
    if (e.kind === "air") {
      const water = sampleSurfaceHeight(p.x, p.z, S.map) <= wl + 0.3 && getMapDef(S.map).waterLevel != null && p.y - wl < 40;
      world.spawnBombExplosion(p.x, p.y, p.z, water); world.spawnExplosion(p.x, p.y, p.z); world.spawnExplosion(p.x + 7, p.y + 3, p.z - 5);
      playAt("explode", p, 1); playAt("explode", p, 0.9, 0.14);
    } else if (fx) {
      const d = rt.def, f = focusOf(e, p, { x: 0, y: 0, z: 0 });
      for (let i = 0; i < 4; i++) fx.explosion(f.x + (Math.random() - 0.5) * d.length * 0.5, f.y + 3 + Math.random() * 6, f.z + (Math.random() - 0.5) * d.length * 0.5, 1.6 * size);
      fx.hit(f.x, f.y, f.z, 300); playAt("explode", f, 1); playAt("explode", f, 0.9, 0.25);
    }
  }
  function blastAt(x, z, size) {
    const y = Math.max(sampleSurfaceHeight(x, z, S.map), wl), water = y <= wl + 0.2 && getMapDef(S.map).waterLevel != null;
    world.spawnBombExplosion(x, y, z, water);
    if (size > 1.2) { world.spawnExplosion(x, y + 3, z); if (fx) fx.explosion(x, y + 4, z, size); }
    playAt("explode", { x, y, z }, clamp(0.5 + size * 0.3, 0.5, 1));
  }
  function flares(a, e, t0, t1) {
    const n = Math.max(1, Math.round(a.dur / 0.25)); let next = flareNext.get(a.id);
    if (next === undefined || next < a.t) next = a.t;
    while (next <= t1 && next <= a.t + a.dur + 1e-6) {
      if (next > t0) {
        entPose(e.id, next, P);
        const bx = P.x - P.fx * 2.4 - P.ux * 0.7, by = P.y - P.fy * 2.4 - P.uy * 0.7, bz = P.z - P.fz * 2.4 - P.uz * 0.7;
        world.spawnFlareBurst(bx, by, bz, P.vx * 0.45 - P.ux * 16, P.vy * 0.45 - P.uy * 16 - 10, P.vz * 0.45 - P.uz * 16); playAt("flare", { x: bx, y: by, z: bz }, 1);
      }
      next += a.dur / n;
    }
    flareNext.set(a.id, next);
  }
  function airGuns(a, e, t0, t1, dt) {
    const rt = V.get(e.id); if (!rt || !rt.def.gunOffsets || !rt.def.gunOffsets.length) return;
    const def = rt.def, mv = Math.max(500, def.muzzleSpeed || 900), heavy = (def.damage || 0) >= 40;
    entPose(e.id, T, P);
    let tx = null;
    if (a.tgt) { const te = entPose(a.tgt, T, P2); if (te) { const d = Math.hypot(P2.x - P.x, P2.y - P.y, P2.z - P.z), tof = d / mv; tx = { x: P2.x + P2.vx * tof, y: P2.y + P2.vy * tof, z: P2.z + P2.vz * tof }; } }
    let acc = (gunAcc.get(a.id) || 0) + Math.max(dt, 1 / 60); const period = 1 / Math.max(20, Math.min(70, def.fireRate ? def.fireRate * 4.5 : 50));
    while (acc >= period) {
      acc -= period;
      for (const go of def.gunOffsets) {
        const mx = P.x + P.lx * go[0] + P.ux * go[1] + P.fx * go[2], my = P.y + P.ly * go[0] + P.uy * go[1] + P.fy * go[2], mz = P.z + P.lz * go[0] + P.uz * go[1] + P.fz * go[2];
        let dx = P.fx, dy = P.fy, dz = P.fz;
        if (tx) { dx = tx.x - mx; dy = tx.y - my; dz = tx.z - mz; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L; }
        dx += (Math.random() - 0.5) * 0.004; dy += (Math.random() - 0.5) * 0.004; dz += (Math.random() - 0.5) * 0.004;
        world.spawnTracer(e.team, heavy, mx, my, mz, P.vx + dx * mv, P.vy + dy * mv, P.vz + dz * mv);
      }
    }
    gunAcc.set(a.id, acc);
    const gs = (gunSfx.get(a.id) || 0) + Math.max(dt, 1 / 60);
    if (gs >= 0.075) { gunSfx.set(a.id, 0); playAt("cannon", { x: P.x + P.fx * 8, y: P.y + P.fy * 8, z: P.z + P.fz * 8 }, 1); } else gunSfx.set(a.id, gs);
    if (a.hit && a.tgt && tx && T > a.t + 0.25) { const k = (gunSfx.get(a.id + "h") || 0) + dt; if (k >= 0.07) { gunSfx.set(a.id + "h", 0); frame.events.push([1, P2.x + (Math.random() - 0.5) * 8, P2.y + (Math.random() - 0.5) * 2, P2.z + (Math.random() - 0.5) * 8]); } else gunSfx.set(a.id + "h", k); }
  }
  function shipGuns(a, e, t0, t1) {
    const rt = V.get(e.id); if (!rt || !fx) return;
    const per = rt.period; let next = flareNext.get(a.id);
    if (next === undefined || next < a.t) next = a.t;
    while (next <= t1 && next <= a.t + a.dur + 1e-6) {
      if (next > t0) rt.main.forEach((q, j) => fireShell(rt, a, q.m, q.i, next + j * 0.21));
      next += per;
    }
    flareNext.set(a.id, next);
  }
  function fireShell(rt, a, m, mi, tFire) {
    const e = rt.e, sh = Math.sin(rt.hdg), ch = Math.cos(rt.hdg);
    entPose(e.id, tFire, P); const hdg = P.hdg, s2 = Math.sin(hdg), c2 = Math.cos(hdg);
    const yaw = rt.yaw[mi] + hdg, el = rt.el[mi];
    const mx = P.x + s2 * m.z + c2 * m.x, mz = P.z + c2 * m.z - s2 * m.x, my = wl + m.y + 1.2;
    const dx = Math.sin(yaw) * Math.cos(el), dy = Math.sin(el), dz = Math.cos(yaw) * Math.cos(el);
    const bx = mx + dx * 7, by = my + dy * 7, bz = mz + dz * 7;
    let tgtE = a.tgt ? S.ents.find((q) => q.id === a.tgt) : null, tx = a.tx, tz = a.tz, ty = wl + 6, dist = Math.hypot(tx - bx, tz - bz), dur = Math.max(0.6, dist / 560);
    if (tgtE) {
      let T2 = tFire + dur;
      for (let i = 0; i < 4; i++) { entPose(tgtE.id, T2, P2); dist = Math.hypot(P2.x - bx, P2.z - bz); dur = Math.max(0.6, dist / 560); T2 = tFire + dur; }
      entPose(tgtE.id, tFire + dur, P2); tx = P2.x; tz = P2.z;
      const L = tgtE.kind === "ship" ? SHIPS[tgtE.type].length : 20, Bm = tgtE.kind === "ship" ? SHIPS[tgtE.type].beam : 14, fb = tgtE.kind === "ship" ? SHIPS[tgtE.type].freeboard : 4;
      if (a.hit) { tx += P2.fx * (Math.random() - 0.5) * L * 0.55 + P2.lx * (Math.random() - 0.5) * Bm * 0.55; tz += P2.fz * (Math.random() - 0.5) * L * 0.55 + P2.lz * (Math.random() - 0.5) * Bm * 0.55; ty = (tgtE.kind === "ship" ? wl : P2.y) + fb * (0.35 + 0.6 * Math.random()); }
      else { const sd = Math.random() < 0.5 ? -1 : 1, off = Bm * 0.5 + 30 + 80 * Math.random(); tx += P2.lx * sd * off; tz += P2.lz * sd * off; ty = wl; }
    }
    const sp = { x0: bx, y0: by, z0: bz, x1: tx, y1: ty, z1: tz, h: clamp(dist * 0.04, 10, 55), dur, t0: tFire, hit: a.hit && Boolean(tgtE), cal: m.cal, mesh: new THREE.Mesh(shellGeo, shellMat), x: bx, y: by, z: bz, vx: 0, vy: 0, vz: 0, ap: false, fxD: 0 };
    sp.mesh.position.set(bx, by, bz); scene3.add(sp.mesh); shells.push(sp);
    rt.rc[mi] = 1; fx.muzzle(bx, by, bz, dx, dy, dz, m.cal);
    const camD = Math.hypot(bx - camPos.x, bz - camPos.z); playAt("cannon", { x: bx, y: by, z: bz }, clamp(1.0 - camD / 3500, 0.35, 1));
    void sh; void ch;
  }
  function shotPath(sh, k, out) { out.set(lerp(sh.x0, sh.x1, k), lerp(sh.y0, sh.y1, k) + sh.h * 4 * k * (1 - k), lerp(sh.z0, sh.z1, k)); return out; }
  function updateShells(dt) {
    for (let i = shells.length - 1; i >= 0; i--) {
      const sp = shells[i], k = (T - sp.t0) / sp.dur;
      if (k >= 1) {
        if (fx) { if (sp.hit) { fx.hit(sp.x1, sp.y1, sp.z1, sp.cal); fx.explosion(sp.x1, sp.y1, sp.z1, 0.75 + 0.35 * Math.random()); playAt("explode", { x: sp.x1, y: sp.y1, z: sp.z1 }, 0.6); } else fx.splash(sp.x1, sp.z1, sp.cal); }
        scene3.remove(sp.mesh); shells.splice(i, 1); continue;
      }
      if (k < 0) continue;
      shotPath(sp, clamp(k, 0, 1), pos); const k2 = Math.min(1, k + 0.01); shotPath(sp, k2, vel);
      sp.vx = (vel.x - pos.x) / (0.01 * sp.dur); sp.vy = (vel.y - pos.y) / (0.01 * sp.dur); sp.vz = (vel.z - pos.z) / (0.01 * sp.dur);
      sp.x = pos.x; sp.y = pos.y; sp.z = pos.z; sp.mesh.position.copy(pos); sp.mesh.lookAt(vel.x, vel.y, vel.z);
      const d = Math.hypot(pos.x - camPos.x, pos.y - camPos.y, pos.z - camPos.z), thick = clamp(0.5 + d / 520, 0.6, 7), len = clamp(sp.cal * 0.045, 1.6, 9);
      sp.mesh.scale.set(thick * 1.5, thick * 1.5, len * (1 + d / 900));
      if (fx && dt > 0) fx.tracer(sp, dt, d);
    }
  }

  // ------------------------------------------------------------------------------------------------ missiles
  function launchMissile(m) {
    if (missileObjs.has(m.id)) return;
    const g = new THREE.Group(); g.add(new THREE.Mesh(misGeo, misMat)); const nose = new THREE.Mesh(noseGeo, noseMat); nose.position.z = 3.1; g.add(nose);
    const big = m.sea; if (fx) { try { fx.missilePlume(g, big ? 0.85 : 0.7); } catch (e) { /* cosmetic */ } }
    g.position.set(m.sx, m.sy, m.sz); scene3.add(g);
    const o = { mesh: g, fxD: 0, x: m.sx, y: m.sy, z: m.sz, m };
    missileObjs.set(m.id, o);
    if (fx) fx.missileLaunch(m.sx, m.sy, m.sz, Math.atan2(m.ex - m.sx, m.ez - m.sz));
    playAt("missile_launch", { x: m.sx, y: m.sy, z: m.sz }, 0.9);
  }
  function impactMissile(m) {
    const o = missileObjs.get(m.id); if (o) { scene3.remove(o.mesh); missileObjs.delete(m.id); }
    const p = { x: m.ex, y: m.ey, z: m.ez };
    const tgtShip = m.tgt && S.ents.find((q) => q.id === m.tgt && q.kind === "ship");
    if (m.hit && tgtShip && fx) { fx.explosion(p.x, p.y, p.z, 2.1); fx.hit(p.x, p.y, p.z, 200); fx.explosion(p.x + 4, p.y + 4, p.z - 3, 1.4); playAt("explode", p, 1); playAt("explode", p, 0.8, 0.18); }
    else if (m.hit) { world.spawnExplosion(p.x, p.y, p.z); world.spawnBombExplosion(p.x, p.y, p.z, false); playAt("explode", p, 1); }
    else { if (fx) fx.explosion(p.x, p.y, p.z, 1.1); else world.spawnExplosion(p.x, p.y, p.z); playAt("explode", p, 0.8); }
  }
  function updateMissiles(dt) {
    for (const [id, o] of missileObjs) {
      const m = o.m;
      if (T > m.t1 || T < m.t0) { scene3.remove(o.mesh); missileObjs.delete(id); continue; }
      missilePos(m, T, pos);
      const k2 = Math.min(m.t1, T + 0.04); missilePos(m, k2, vel);
      o.x = pos.x; o.y = pos.y; o.z = pos.z; o.mesh.position.copy(pos); o.mesh.lookAt(vel.x, vel.y, vel.z);
      const dd = Math.hypot(vel.x - pos.x, vel.z - pos.z) || 1, spd = Math.hypot(vel.x - pos.x, vel.y - pos.y, vel.z - pos.z) / 0.04;
      if (fx && dt > 0) fx.missileTrail(o, dt, pos.x, pos.y, pos.z, (vel.x - pos.x) / dd, (vel.z - pos.z) / dd, spd);
    }
    // a scrub / seek into the middle of a flight: create the missile object on the fly
    if (resolved) for (const m of resolved.missiles) if (!missileObjs.has(m.id) && T > m.t0 + 0.05 && T < m.t1) launchMissileSilent(m);
  }
  function launchMissileSilent(m) {
    const g = new THREE.Group(); g.add(new THREE.Mesh(misGeo, misMat)); const nose = new THREE.Mesh(noseGeo, noseMat); nose.position.z = 3.1; g.add(nose);
    if (fx) { try { fx.missilePlume(g, m.sea ? 0.85 : 0.7); } catch (e) { /* cosmetic */ } }
    g.position.set(m.sx, m.sy, m.sz); scene3.add(g); missileObjs.set(m.id, { mesh: g, fxD: 0, x: m.sx, y: m.sy, z: m.sz, m });
  }

  // ------------------------------------------------------------------------------------------------ bombs (ballistic fall, impact: sea splash or ground burst, direct hit on a ship)
  function makeBomb(b) { const g = new THREE.Group(); g.add(new THREE.Mesh(bombGeo, bombMat)); g.rotation.order = "YXZ"; g.position.set(b.sx, b.sy, b.sz); scene3.add(g); const o = { mesh: g, b }; bombObjs.set(b.id, o); return o; }
  function launchBomb(b) { if (!bombObjs.has(b.id)) makeBomb(b); }
  function impactBomb(b) {
    const o = bombObjs.get(b.id); if (o) { scene3.remove(o.mesh); bombObjs.delete(b.id); }
    const tgtShip = b.hit && b.tgt && S.ents.find((q) => q.id === b.tgt && q.kind === "ship");
    world.spawnBombExplosion(b.ex, b.ey, b.ez, Boolean(b.water));
    if (tgtShip && fx) { fx.explosion(b.ex, b.ey + 4, b.ez, 1.5); fx.hit(b.ex, b.ey + 4, b.ez, 160); }
    playAt("explode", { x: b.ex, y: b.ey, z: b.ez }, tgtShip ? 1 : 0.85);
  }
  function updateBombs() {
    for (const [id, o] of bombObjs) {
      const b = o.b; if (T > b.t1 || T < b.t0) { scene3.remove(o.mesh); bombObjs.delete(id); continue; }
      bombPos(b, T, pos); o.mesh.position.copy(pos); o.mesh.rotation.set(-pos.pitch, pos.hdg, 0);
    }
    if (resolved && resolved.bombs) for (const b of resolved.bombs) if (!bombObjs.has(b.id) && T > b.t0 + 0.05 && T < b.t1) makeBomb(b);
  }

  // ------------------------------------------------------------------------------------------------ positional audio (the game's own model, from the camera on screen)
  function updateAudio(dt, playing) {
    try {
      const fx_ = camOut.lx - camOut.x, fy_ = camOut.ly - camOut.y, fz_ = camOut.lz - camOut.z, L = Math.hypot(fx_, fy_, fz_) || 1;
      SFX.setListener(camOut.x, camOut.y, camOut.z, fx_ / L, fy_ / L, fz_ / L, 0, 1, 0);
      if (!playing) { SFX.updateNearbyEngines(0, 1, 0, 1); return; }
      const C = HA_CONFIG.machSpeed, now = performance.now(), BOOM_MAX = 2150;
      let bestPropLvl = 0, bestPropD = 1, bestJetLvl = 0, bestJetD = 1, bestJetBright = 0.5, bestWh = 0, bestWhD = 1, propProf = null, jetProf = null;
      for (const rt of V.values()) {
        if (rt.kind !== "air") continue;
        const p = rt.plane; if (!p.alive) continue;
        const sb = rt.sb, def = rt.def, isJet = Boolean(def.isJet);
        const dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z, dist = Math.hypot(dx, dy, dz) || 1;
        const spd = Math.max(1, Math.hypot(p.vx, p.vy, p.vz)), vux = p.vx / spd, vuy = p.vy / spd, vuz = p.vz / spd;
        const alongBehind = dx * vux + dy * vuy + dz * vuz;
        const pullAhead = (p.vx - camVel.x) * vux + (p.vy - camVel.y) * vuy + (p.vz - camVel.z) * vuz, coneSweeps = pullAhead > 6;
        const perp = Math.sqrt(Math.max(0, dist * dist - alongBehind * alongBehind));
        const mach = spd / C, isSuper = mach >= 0.99, machSq = Math.max(1.02, mach * mach), conePhase = alongBehind - perp * Math.sqrt(machSq - 1.0);
        const vToward = -(((p.vx - camVel.x) * dx + (p.vy - camVel.y) * dy + (p.vz - camVel.z) * dz) / dist);
        const doppler = clamp(C / Math.max(C * 0.12, C - vToward), 0.55, 1.5);
        const coneReached = !isSuper || conePhase >= 0;
        const maxHear = isJet ? (isSuper && coneReached ? 1700 : 1050) : 580;
        if (dist < maxHear) {
          let lvl = Math.pow(1 - dist / maxHear, 1.55) * (0.45 + 0.55 * (p.thr || 0.5));
          if (isJet) {
            if (!coneReached) lvl *= 0.025; else if (isSuper) lvl *= 1.25;
            const rear = clamp(-vToward / (0.5 * C), 0, 1), front = clamp(vToward / (0.8 * C), 0, 1), bright = clamp(0.5 + 0.5 * rear - 0.35 * front, 0, 1);
            if (lvl > bestJetLvl) { bestJetLvl = lvl; bestJetD = doppler; bestJetBright = bright; try { jetProf = engineProfile ? engineProfile(def) : null; } catch (e) { jetProf = null; } }
          } else if (lvl > bestPropLvl) { bestPropLvl = lvl; bestPropD = doppler; try { propProf = engineProfile ? engineProfile(def) : null; } catch (e) { propProf = null; } }
        }
        if (!sb.init) { sb.init = true; sb.wasSupersonic = isSuper; sb.outside = conePhase < 0; sb.prevAlong = alongBehind; }
        const arm = 20 + dist * 0.03; if (conePhase < -arm) sb.outside = true;
        const crossed = isSuper && coneSweeps && sb.outside && conePhase >= 0 && dist <= BOOM_MAX;
        const broke = !sb.wasSupersonic && isSuper && coneSweeps && conePhase >= -40 && dist <= BOOM_MAX;
        const abreast = isSuper && coneSweeps && sb.outside && sb.prevAlong < 0 && alongBehind >= 0 && dist <= 950;
        if ((crossed || broke || abreast) && now - sb.lastBoomAt > 3800) { sb.outside = false; sb.lastBoomAt = now; SFX.play("sonic_boom", clamp(1.12 - dist / (BOOM_MAX + 180), 0.16, 1)); sb.whistleAt = now + 175; sb.whistleDist = dist; }
        if (sb.whistleAt && isJet) {
          const el = (now - sb.whistleAt) / 1000;
          if (el > 1.7) sb.whistleAt = 0;
          else if (el >= 0) { const wd = Math.max(40, sb.whistleDist || dist), fast = clamp((spd / C - 0.62) / 0.4, 0, 1), wl2 = fast * fast * (3 - 2 * fast) * Math.exp(-el / 0.7) * Math.min(1, el / 0.05 + 0.2) * clamp(1.12 - wd / 2330, 0.18, 1); if (wl2 > bestWh) { bestWh = wl2; bestWhD = Math.min(doppler, 1) * (1 - 0.32 * clamp(el / 1.5, 0, 1)); } }
        }
        sb.wasSupersonic = isSuper; if (conePhase >= 0 && !coneSweeps) sb.outside = false; sb.prevAlong = alongBehind;
      }
      SFX.updateNearbyEngines(bestPropLvl, bestPropD, bestJetLvl, bestJetD, bestWh, bestWhD, bestJetBright, propProf, jetProf);
    } catch (e) { /* audio must never break the film */ }
    void dt;
  }

  // ------------------------------------------------------------------------------------------------ editor markers (3D): waypoints, routes, camera keys. Only in the editor view; never in the program view / recording.
  function disposeMarkers() { if (markers) { scene3.remove(markers); try { markers.traverse((o) => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); }); } catch (e) { /* ignore */ } markers = null; } }
  function mkMat(col) { const m = new THREE.MeshBasicMaterial({ color: col }); m.depthTest = false; m.transparent = true; m.opacity = 0.9; return m; }
  function buildMarkers(sel) {
    disposeMarkers();
    if (!S) return;
    const g = new THREE.Group(); g.visible = false; g.renderOrder = 999;
    const sphere = new THREE.SphereGeometry(1, 10, 8), octa = new THREE.OctahedronGeometry(1, 0);
    const addLine = (pts, col) => { const arr = new Float32Array(pts.length * 3); pts.forEach((p, i) => { arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2]; }); const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(arr, 3)); const mat = new THREE.LineBasicMaterial({ color: col }); mat.depthTest = false; const ln = new THREE.Line(geo, mat); ln.renderOrder = 999; g.add(ln); };
    for (const e of S.ents) {
      const col = TEAM_COL[e.team] || 0x22d3ee, pts = [[e.x, e.kind === "air" ? e.y : wl + 3, e.z]];
      for (const w of e.route) { pts.push([w.x, e.kind === "air" ? (w.y != null ? w.y : e.y) : wl + 3, w.z]); const m = new THREE.Mesh(sphere, mkMat(col)); m.position.set(w.x, pts[pts.length - 1][1], w.z); m.userData.mk = 1; m.renderOrder = 999; g.add(m); }
      if (pts.length > 1) addLine(pts, col);
    }
    for (let ci = 0; ci < S.cams.length; ci++) for (const k of S.cams[ci].keys) {
      if (S.cams[ci].mode !== "keys" || k.at) continue;
      const m = new THREE.Mesh(octa, mkMat(CAM_COL[ci])); m.position.set(k.x, k.y, k.z); m.userData.mk = 1.4; m.renderOrder = 999; g.add(m);
      if (!k.look) addLine([[k.x, k.y, k.z], [k.lx, k.ly, k.lz]], CAM_COL[ci]);
    }
    markers = g; scene3.add(g); void sel;
  }
  function scaleMarkers() {
    markers.traverse((o) => { if (o.userData && o.userData.mk) { const d = Math.hypot(o.position.x - camPos.x, o.position.y - camPos.y, o.position.z - camPos.z); o.scale.setScalar(Math.max(2, d * 0.012) * o.userData.mk); } });
  }
  function setMarkersEnabled(v) { markersShow = Boolean(v); }

  function dispose() {
    for (const rt of V.values()) removeRT(rt); V.clear();
    clearTransient(); disposeMarkers();
    if (fx) { try { fx.dispose(); } catch (e) { /* ignore */ } fx = null; }
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    debugSet = false; silence();
    try { shellGeo.dispose(); bombGeo.dispose(); misGeo.dispose(); noseGeo.dispose(); } catch (e) { /* ignore */ }
    S = null; sim = null; mapId = null; weather = null; tod = null;
  }

  return { setScene, seek, step, dispose, rebuildMarkers: buildMarkers, setMarkersEnabled, silence,
    get map() { return mapId; }, get time() { return T; }, _vehicles: V, _shells: shells, _missiles: missileObjs, _bombs: bombObjs };
}
