// =========================================================================
// ha/navalClient.js — HEAVY AIR Naval Mode (client): shipyard glue + the naval battle (3D ships, shells, torpedoes, missiles, camera, input, HUD)
// Loaded LAZILY by clientMain.js (dynamic import). If anything in the naval side fails, the aircraft game is untouched.
// Controls (as designed):  W/S = engine telegraph, A/D = rudder, the MOUSE only moves the camera + the guns (never the ship),
//                          LMB/RMB = batteries, T = torpedoes, R = missiles (locks the ship under the sight), F = rearm/repair, Q = HE/AP.
// =========================================================================
import * as THREE from "three";
import { SHIPS, NAVAL_CONFIG, getTelegraphSteps } from "./ships.js";
import { toKnots, getSeaField, gunElevation, shellFlightTime } from "./navalPhysics.js";
import { HA_CONFIG } from "./catalog.js";
import { buildShipModel, buildWake, updateWake } from "./shipModels.js";
import { createShipyard } from "./navalYard.js";
import { createNavalHud } from "./navalHud.js";

const HALF = HA_CONFIG.mapHalfSize;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const SINK_TIME = 11;
const MAX_SHELLS = 360;
const COL_FRIEND = 0x4ade80, COL_FOE = 0xf43f5e;

// ------------------------------------------------------------------ tiny sprite particle system (smoke / fire / splash) ----------------------
let softTex = null;
function getSoftTex() {
  if (softTex) return softTex;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.45, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}
class Particles {
  constructor(scene, n, additive) {
    this.list = []; this.free = []; this.scene = scene;
    for (let i = 0; i < n; i++) {
      const m = new THREE.SpriteMaterial({ map: getSoftTex(), transparent: true, depthWrite: false, opacity: 0, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
      const s = new THREE.Sprite(m); s.visible = false; scene.add(s);
      this.free.push({ s, m, on: false, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a0: 1, drag: 0, grav: 0 });
    }
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, a0, color, grav = 0, drag = 0.4) {
    const p = this.free.pop(); if (!p) return;
    p.on = true; p.life = 0; p.max = life; p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = s0; p.s1 = s1; p.a0 = a0; p.grav = grav; p.drag = drag;
    p.s.position.set(x, y, z); p.s.scale.set(s0, s0, 1); p.m.color.setHex(color); p.m.opacity = a0; p.s.visible = true;
    this.list.push(p);
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.life += dt;
      if (p.life >= p.max) { p.on = false; p.s.visible = false; this.list.splice(i, 1); this.free.push(p); continue; }
      const k = p.life / p.max, dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * dt;
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      const sz = lerp(p.s0, p.s1, k); p.s.scale.set(sz, sz, 1);
      p.m.opacity = p.a0 * (1 - k) * (k < 0.08 ? k / 0.08 : 1);
    }
  }
  dispose() { for (const p of this.list.concat(this.free)) { this.scene.remove(p.s); p.m.dispose(); } this.list.length = 0; this.free.length = 0; }
}

// ------------------------------------------------------------------ engine sound (own tiny WebAudio voice, defensive) -------------------------
function createEngineAudio(SFX) {
  let ctx = null, nodes = null, dead = false;
  function ensure() {
    if (nodes || dead) return !!nodes;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) { dead = true; return false; }
      ctx = new AC();
      const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 2), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 160; lp.Q.value = 0.8;
      const ng = ctx.createGain(); ng.gain.value = 0.9;
      src.connect(lp); lp.connect(ng); ng.connect(out); src.start();
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = "sawtooth"; o2.type = "triangle"; o1.frequency.value = 42; o2.frequency.value = 21;
      const lp2 = ctx.createBiquadFilter(); lp2.type = "lowpass"; lp2.frequency.value = 190;
      const tg = ctx.createGain(); tg.gain.value = 0.12;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 7.5; lg.gain.value = 0.05; lfo.connect(lg); lg.connect(tg.gain); lfo.start();
      o1.connect(lp2); o2.connect(lp2); lp2.connect(tg); tg.connect(out); o1.start(); o2.start();
      nodes = { out, lp, o1, o2, lp2, lfo };
      return true;
    } catch (e) { dead = true; nodes = null; return false; }
  }
  return {
    resume() { try { if (ctx && ctx.state === "suspended") ctx.resume(); else if (!ctx) ensure(); } catch (e) { /* ignore */ } },
    // sp: 0..1 of top speed, thr: 0..1 commanded power, cls: pt / dd / ca
    update(sp, thr, cls, alive) {
      if (!ensure()) return;
      try {
        const t = ctx.currentTime, base = cls === "pt" ? 62 : cls === "dd" ? 44 : 36;
        let vol = 0.045 + 0.20 * Math.min(1, sp * 0.8 + thr * 0.35);
        try { vol *= (SFX.isMuted && SFX.isMuted() ? 0 : 1) * (SFX.getVolume ? SFX.getVolume("engines") * SFX.getVolume("master") : 1); } catch (e) { /* ignore */ }
        if (!alive) vol = 0;
        nodes.out.gain.setTargetAtTime(vol, t, 0.15);
        nodes.o1.frequency.setTargetAtTime(base * (1 + 0.65 * sp), t, 0.2); nodes.o2.frequency.setTargetAtTime(base * 0.5 * (1 + 0.65 * sp), t, 0.2);
        nodes.lp.frequency.setTargetAtTime(130 + 360 * sp + (cls === "pt" ? 160 : 0), t, 0.2); nodes.lp2.frequency.setTargetAtTime(160 + 420 * sp, t, 0.2);
        nodes.lfo.frequency.setTargetAtTime(cls === "pt" ? 14 + 10 * sp : 5.5 + 5 * sp, t, 0.3);
      } catch (e) { /* ignore */ }
    },
    stop() { try { if (nodes) { nodes.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05); } } catch (e) { /* ignore */ } },
    dispose() { try { if (ctx) ctx.close(); } catch (e) { /* ignore */ } ctx = null; nodes = null; }
  };
}

// =========================================================================================================================================
export function createNavalClient(deps) {
  const D = deps || {};
  const net = D.net, world = D.world, SFX = D.SFX;
  const canvas = document.getElementById("gameCanvas");
  const send = (o) => { try { return net.send(o); } catch (e) { return false; } };
  const sendLossy = (o) => { try { return net.sendLossy ? net.sendLossy(o) : net.send(o); } catch (e) { return false; } };
  const toast = (t, c) => { try { D.addToast && D.addToast(t, c); } catch (e) { /* ignore */ } };

  let yardOpen = false, helloSent = false, M = null, loadGuard = 0, noLock = false;
  const engine = createEngineAudio(SFX);

  // ------------------------------------------------------------------ shipyard -------------------------------------------------------------
  const yard = createShipyard({
    getProfile: () => (D.getProfile ? D.getProfile() : null), getName: () => (D.getName ? D.getName() : "PILOT"), getOnline: () => (D.getOnline ? D.getOnline() : 1),
    send, SFX,
    onBack: () => { send({ type: "nv_queue_leave" }); hideYard(); if (D.onBackToModes) D.onBackToModes(); },
    onBots: (mapId) => { startLoading("Building the naval theater"); send({ type: "nv_start_bot_mode", mapId }); },
    onQueue: (mapId) => send({ type: "nv_queue_join", mapId }),
    onQueueCancel: () => send({ type: "nv_queue_leave" }),
    dockSettings: (el) => { if (D.dockSettings) D.dockSettings(el); }
  });
  function startLoading(txt) {
    yard.setLoading(true, txt);
    clearTimeout(loadGuard); loadGuard = setTimeout(() => { if (!M) yard.setLoading(false); }, 7000);
  }
  function showYard() {
    yardOpen = true; yard.show();
    helloSent = true; send({ type: "nv_hello" });
  }
  function hideYard() { yardOpen = false; yard.hide(); yard.setLoading(false); }

  // ------------------------------------------------------------------ HUD ------------------------------------------------------------------
  const hud = createNavalHud({
    onResume: () => { hud.showPause(false); lockPointer(true); },
    onLeave: () => { send({ type: "nv_leave" }); hud.showPause(false); hud.setMsg("LEAVING…", "", "#fbbf24"); },
    onSettings: () => { try { const b = document.getElementById("haKeysBtn"); if (b) b.click(); } catch (e) { /* ignore */ } }
  });
  let lockByUser = false;
  function lockPointer(byUser) {
    if (!M || M.ended || !canvas || document.pointerLockElement === canvas) return;
    if (byUser) { lockByUser = true; noLock = false; }
    try { const r = canvas.requestPointerLock && canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { if (lockByUser) noLock = true; lockByUser = false; }); } catch (e) { if (lockByUser) noLock = true; lockByUser = false; }
  }
  document.addEventListener("pointerlockerror", () => { if (M && lockByUser) noLock = true; lockByUser = false; });
  document.addEventListener("pointerlockchange", () => {
    if (!M || M.ended) return;
    if (document.pointerLockElement === canvas) { noLock = false; return; }
    if (!M.justStarted && !noLock && !hud.isPauseOpen()) { hud.showPause(true); M.pauseAt = performance.now(); M.fire1 = M.fire2 = false; }
  });

  // ------------------------------------------------------------------ messages -------------------------------------------------------------
  function onMessage(msg) {
    switch (msg.type) {
      case "nv_maps": yard.setMaps(msg.maps || []); if (msg.queue) yard.setQueue(msg.queue); return true;
      case "nv_queue": yard.setQueue(msg); return true;
      case "nv_match_start": startMatch(msg); return true;
      case "nv_snap": if (M) onSnap(msg); return true;
      case "nv_msg": if (M) hud.pushFeed(msg.text, msg.color); return true;
      case "nv_sunk": if (M) { M.sunkBy = msg.by; M.tickets = msg.tickets; } return true;
      case "nv_respawn": if (M) { M.thrIdx = M.zeroIdx; M.hadAlive = true; } return true;
      case "nv_denied": if (M) toast(msg.what === "torp" ? "Torpedoes: not loaded, or the target is outside the firing arc (PT: ahead; ships: broadside)." : "Missiles: no enemy ship in range / launchers empty / reloading.", "#facc15"); return true;
      case "nv_match_end": if (M) endMatch(msg); return true;
      case "nv_left": {
        const err = msg.error;
        cleanupMatch();
        showYard();
        if (err) toast("The naval battle ended unexpectedly.", "#fb7185");
        else toast(`You left the battle. Reward ${msg.reward || 0} silver${msg.repairBill ? ` • repair bill ${msg.repairBill}` : ""}.`, "#fbbf24");
        return true;
      }
      default: return false;
    }
  }
  function onProfile() { yard.refresh(); }

  // ------------------------------------------------------------------ match start ----------------------------------------------------------
  function startMatch(msg) {
    cleanupMatch(true);
    clearTimeout(loadGuard);
    const scene = world.getScene();
    try { SFX.silenceEngine && SFX.silenceEngine(); } catch (e) { /* ignore */ }
    hideYard(); yard.setLoading(false);
    try { document.getElementById("hangarScreen") && document.getElementById("hangarScreen").classList.add("hidden"); } catch (e) { /* ignore */ }
    world.setMap(msg.mapId, msg.weather);
    world.resetMatch();
    const def = SHIPS[msg.shipId] || SHIPS.usa_clemson;
    M = {
      id: msg.matchId, mapId: msg.mapId, waterY: msg.waterY, team: msg.team, myIdx: msg.myIdx, shipId: def.id, def, scene,
      roster: new Map(), ships: new Map(), shells: new Map(), torps: new Map(), missiles: new Map(), spots: [], zones: [], spotState: [], visSpots: [], visZones: [],
      phase: 0, cd: 0, tm: NAVAL_CONFIG.matchDurationSec, pts: [0, 0], tk: msg.tickets ? [msg.tickets.blue, msg.tickets.red] : [10, 10], pointsToWin: msg.pointsToWin || 1000,
      me: null, myRow: null, hadAlive: false, sunkBy: null, tickets: 0, ended: false, t: 0, frames: 0, loadedSent: false, justStarted: true,
      // controls
      steps: getTelegraphSteps(def), thrIdx: 0, zeroIdx: 0, rud: 0, keyA: false, keyD: false, fire1: false, fire2: false, ammo: "he", sniperKey: false, sniper: 0,
      camYaw: 0, aimU: 0.5, camDist: 0, shake: 0, fov: 66, camPos: { x: 0, y: 0, z: 0 }, lastFocus: { x: 0, z: 0 }, aimX: 0, aimZ: 0, aimR: 800, lastSend: 0, lastMini: 0,
      noteCount: 0, exFrame: 0, dmgFlash: 0, lockIdx: -1, mapField: null, mapDef: msg, lastShotSfx: new Map(), msgUntil: 0
    };
    M.zeroIdx = M.steps.findIndex((s) => s.v === 0); M.thrIdx = M.zeroIdx;
    // aim range: the longest of the player's main battery / missiles
    let r1 = 0; for (const m of def.mounts) if (m.battery === 1) r1 = Math.max(r1, m.stats.range);
    let rm = 0; for (const a of def.weapons.asm) rm = Math.max(rm, a.range);
    M.rGun = r1 || 800; M.rMax = clamp(Math.max(M.rGun * 1.12, rm), 900, 16000); M.rMin = 110;
    M.camDist = def.length * 1.9 + 38; M.camDistMin = def.length * 0.65 + 14; M.camDistMax = def.length * 4.2 + 120;
    for (const r of msg.roster || []) M.roster.set(r.idx, r);
    M.spots = (msg.spots || []).map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z }));
    M.zones = (msg.zones || []).map((z) => ({ id: z.id, team: z.team, x: z.x, z: z.z, r: z.r }));
    M.fx = { smoke: new Particles(scene, 380, false), fire: new Particles(scene, 190, true) };
    buildShipsVis(); buildSpotsVis(); buildProjectilePools();
    // spawn heading: look from the fleet towards the enemy
    const spawns = msg.spawns && msg.spawns[M.team]; const sp0 = spawns && spawns[0];
    if (sp0) { M.camYaw = Number(sp0.h) || 0; M.lastFocus.x = Number(sp0.x) || 0; M.lastFocus.z = Number(sp0.z) || 0; }
    try { const f = getSeaField(M.mapId); M.mapField = f; } catch (e) { M.mapField = null; }
    hud.reset(); hud.show();
    hud.setShip(def.name, 1, def.maxHp);
    hud.setTelegraph(M.steps, M.thrIdx, M.thrIdx);
    hud.setMsg("DEPLOYING", `${msg.mapName || ""} • ${msg.isBotMode ? "vs bots" : "PvP"}`, "#7dd3fc");
    hud.setHint("CLICK TO CAPTURE THE MOUSE • H — controls");
    world.setDebugCamera(() => M && M.cam ? M.cam : null);
    M.cam = { x: M.lastFocus.x, y: M.waterY + 60, z: M.lastFocus.z - 200, lx: M.lastFocus.x, ly: M.waterY, lz: M.lastFocus.z, fov: 66 };
    window.setTimeout(() => { if (M) M.justStarted = false; }, 1200);
    lockPointer(false);
  }

  function tintTeam(root, team) {
    const col = team === M.team ? COL_FRIEND : COL_FOE;
    for (const m of root.userData.teamMats || []) { try { m.color.setHex(col); } catch (e) { /* ignore */ } }
  }
  function buildShipsVis() {
    for (const r of M.roster.values()) {
      const def = SHIPS[r.ship] || SHIPS.usa_clemson;
      let root;
      try { root = buildShipModel(def); } catch (e) { console.warn("[naval] model failed", def.id, e); root = new THREE.Group(); root.userData = { turrets: [], muzzles: [], recoil: [], funnels: [], radars: [], teamMats: [] }; }
      tintTeam(root, r.team);
      root.visible = false; M.scene.add(root);
      const wake = buildWake(def); wake.visible = false; M.scene.add(wake);
      const v = {
        idx: r.idx, name: r.name, team: r.team, bot: !!r.bot, def, root, body: root.children[0], wake, ud: root.userData, mhp: r.mhp || def.maxHp,
        x: 0, z: 0, hdg: 0, sx: 0, sz: 0, shdg: 0, su: 0, sr: 0, hp: r.mhp || def.maxHp, flags: 0, alive: false, seen: false, snapAt: 0, aimX: 0, aimZ: 0, raimX: 0, raimZ: 0,
        thr: 0, rud: 0, roll: 0, sinkT: -1, sinkSign: 1, yaw: def.mounts.map((m) => m.center), rc: def.mounts.map(() => 0), smokeAcc: 0, fireAcc: 0, u: 0, r: 0, shotAt: 0
      };
      M.ships.set(r.idx, v);
    }
    M.myVis = M.ships.get(M.myIdx) || null;
  }
  function buildSpotsVis() {
    const R = NAVAL_CONFIG.captureRadius;
    for (const sp of M.spots) {
      const g = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 150, 56, 1, true), new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
      wall.position.y = 75; g.add(wall);
      const rg = new THREE.RingGeometry(R - 14, R, 72); rg.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      ring.position.y = 0.7; g.add(ring);
      g.position.set(sp.x, M.waterY, sp.z); M.scene.add(g); M.visSpots.push({ g, wall, ring });
    }
    for (const z of M.zones) {
      const rg = new THREE.RingGeometry(z.r - 9, z.r, 64); rg.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: z.team === M.team ? COL_FRIEND : COL_FOE, transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false }));
      ring.position.set(z.x, M.waterY + 0.6, z.z); M.scene.add(ring); M.visZones.push(ring);
    }
  }
  function buildProjectilePools() {
    M.shellGeo = new THREE.BoxGeometry(0.4, 0.4, 1);
    M.shellMats = { he: new THREE.MeshBasicMaterial({ color: 0xffd36e }), ap: new THREE.MeshBasicMaterial({ color: 0xffffff }), small: new THREE.MeshBasicMaterial({ color: 0xfff1a8 }) };
    M.torpMat = new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.5, metalness: 0.5 });
    const tg = new THREE.PlaneGeometry(1, 1); tg.rotateX(-Math.PI / 2); tg.translate(0, 0, -0.5);
    M.trailGeo = tg; M.trailMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    M.torpGeo = new THREE.CylinderGeometry(0.45, 0.45, 7, 8); M.torpGeo.rotateX(Math.PI / 2);
    M.misGeo = new THREE.CylinderGeometry(0.28, 0.32, 5.5, 8); M.misGeo.rotateX(Math.PI / 2);
    M.misMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, metalness: 0.3 });
  }

  // ------------------------------------------------------------------ snapshots ------------------------------------------------------------
  function onSnap(msg) {
    const now = performance.now();
    M.phase = msg.ph; M.cd = msg.cd; M.tm = msg.tm; M.pts = msg.pts; M.tk = msg.tk;
    if (msg.sp) for (let i = 0; i < msg.sp.length; i++) M.spotState[i] = { v: msg.sp[i][0], owner: msg.sp[i][1] };
    for (const row of msg.s || []) {
      const v = M.ships.get(row[0]); if (!v) continue;
      const alive = (row[7] & 1) !== 0;
      if (!v.seen || (alive && !v.alive)) {                  // first sight / respawn: appear at the snapshot position
        v.x = v.sx = row[1]; v.z = v.sz = row[2]; v.hdg = v.shdg = row[3]; v.raimX = row[8]; v.raimZ = row[9]; v.sinkT = -1; v.roll = 0; v.u = 0; v.r = 0;
        for (let i = 0; i < v.def.mounts.length; i++) v.yaw[i] = v.def.mounts[i].center;
      }
      if (v.alive && !alive) beginSink(v);
      v.seen = true; v.alive = alive; v.snapAt = now;
      v.sx = row[1]; v.sz = row[2]; v.shdg = row[3]; v.su = row[4]; v.sr = row[5]; v.hp = row[6]; v.flags = row[7]; v.aimX = row[8]; v.aimZ = row[9]; v.thr = row[10]; v.rud = row[11];
      if (v.idx === M.myIdx) { M.myRow = row; if (alive) M.hadAlive = true; }
    }
    if (msg.me) M.me = msg.me;
    // missile positions from the snapshot (correct the local extrapolation)
    if (msg.mis) {
      const seen = new Set();
      for (const row of msg.mis) { seen.add(row[0]); const m = M.missiles.get(row[0]); if (m) { m.sx = row[1]; m.sz = row[2]; m.sh = row[3]; m.snapAt = now; m.miss = 0; } }
      for (const m of M.missiles.values()) if (!seen.has(m.id) && now - m.born > 600) { if (++m.miss > 2) removeMissile(m); }
    }
    if (msg.sh) onShots(msg.sh);
    if (msg.ev) for (const e of msg.ev) onEvent(e);
  }
  function beginSink(v) { if (v.sinkT >= 0) return; v.sinkT = 0; v.sinkSign = Math.random() < 0.5 ? -1 : 1; }

  // ------------------------------------------------------------------ events / fx ------------------------------------------------------------
  const rr = (a) => (Math.random() - 0.5) * a;
  function splash(x, y, z, cal) {
    if (cal >= 76) { try { world.spawnWaterSplash(x, y, z); } catch (e) { /* ignore */ } }
    else {
      const n = cal >= 30 ? 6 : 3;
      for (let i = 0; i < n; i++) M.fx.smoke.emit(x + rr(2), y + 0.3, z + rr(2), rr(5), 5 + Math.random() * 5, rr(5), 0.7 + Math.random() * 0.4, 0.8, 2.6, 0.7, 0xe8f4ff, 9.8, 0.2);
    }
  }
  function bigExplosion(x, y, z, size) {
    if (M.exFrame < 5) { M.exFrame++; try { world.spawnExplosion(x, y, z); } catch (e) { /* ignore */ } }
    for (let i = 0; i < 6 * size; i++) M.fx.fire.emit(x + rr(4 * size), y + Math.random() * 3, z + rr(4 * size), rr(8), 4 + Math.random() * 10, rr(8), 0.6 + Math.random() * 0.7, 3 + 3 * size, 8 + 6 * size, 0.85, 0xff9a3c, -2, 0.5);
    for (let i = 0; i < 5 * size; i++) M.fx.smoke.emit(x + rr(4), y + 2, z + rr(4), rr(6), 5 + Math.random() * 7, rr(6), 2.2 + Math.random() * 1.8, 3 + 2 * size, 10 + 7 * size, 0.7, 0x2b2b2b, -1.2, 0.3);
  }
  function smallHit(x, y, z, cal) {
    const n = cal >= 40 ? 4 : 2;
    for (let i = 0; i < n; i++) M.fx.fire.emit(x + rr(1.5), y + rr(1), z + rr(1.5), rr(5), 2 + Math.random() * 4, rr(5), 0.25 + Math.random() * 0.2, 1.2, 3.2, 0.9, 0xffc46b, 0, 0.5);
    M.fx.smoke.emit(x, y + 1, z, rr(2), 2.5, rr(2), 1.2, 1.4, 4.2, 0.45, 0x333333, 0, 0.3);
  }
  function waterColumn(x, y, z, big) {
    try { world.spawnBombExplosion(x, y, z, true); } catch (e) { /* ignore */ }
    for (let i = 0; i < (big ? 14 : 7); i++) M.fx.smoke.emit(x + rr(5), y + 1, z + rr(5), rr(5), 18 + Math.random() * 22, rr(5), 1.8 + Math.random(), 4, 12, 0.7, 0xf2fbff, 14, 0.3);
  }
  function addShake(a) { M.shake = Math.min(1, M.shake + a); }
  function onShots(list) {
    const now = performance.now();
    for (const e of list) {
      const [id, cal, x, y, z, vx, vy, vz, owner, ap] = e;
      if (M.shells.size < MAX_SHELLS) {
        const mesh = new THREE.Mesh(M.shellGeo, cal >= 57 ? (ap ? M.shellMats.ap : M.shellMats.he) : M.shellMats.small);
        mesh.position.set(x, y, z);
        mesh.userData.len = clamp(cal * 0.045, 1.6, 9);
        M.scene.add(mesh);
        M.shells.set(id, { id, cal, x, y, z, vx, vy, vz, owner, mesh, age: 0 });
      }
      // muzzle flash / recoil / sound on the firing ship's nearest mount
      const v = M.ships.get(owner);
      if (v) {
        let best = -1, bd = 1e9;
        for (let i = 0; i < v.def.mounts.length; i++) {
          const m = v.def.mounts[i];
          const mx = v.x + Math.sin(v.hdg) * m.z + Math.cos(v.hdg) * m.x, mz = v.z + Math.cos(v.hdg) * m.z - Math.sin(v.hdg) * m.x;
          const d = Math.hypot(mx - x, mz - z) + Math.abs(m.cal - cal) * 0.4; if (d < bd) { bd = d; best = i; }
        }
        if (best >= 0) v.rc[best] = 1;
        const big = cal >= 100;
        if (now - (M.lastShotSfx.get(owner) || 0) > (cal >= 57 ? 90 : 160)) {
          M.lastShotSfx.set(owner, now);
          try { SFX.playAt("cannon", x, y, z, clamp(0.28 + cal / 190, 0.3, 1)); } catch (err) { /* ignore */ }
          const f = Math.hypot(vx, vz) || 1;
          M.fx.fire.emit(x + vx / f * 3, y + 0.5, z + vz / f * 3, vx / f * 4, 0.5, vz / f * 4, big ? 0.22 : 0.12, big ? 4 : 1.6, big ? 10 : 3.4, 0.95, 0xffd27a, 0, 1);
          if (big) M.fx.smoke.emit(x + vx / f * 4, y + 1, z + vz / f * 4, vx / f * 3, 1.5, vz / f * 3, 2.6, 3, 11, 0.5, 0x8a8a8a, 0, 0.6);
        }
        if (owner === M.myIdx && cal >= 76) addShake(clamp(cal / 600, 0.05, 0.3));
      }
    }
  }
  function removeShell(s) { if (s.mesh) M.scene.remove(s.mesh); M.shells.delete(s.id); }
  function removeMissile(m) { if (m.mesh) { M.scene.remove(m.mesh); } M.missiles.delete(m.id); }
  function removeTorp(t) { if (t.mesh) M.scene.remove(t.mesh); M.torps.delete(t.id); }

  function onEvent(e) {
    switch (e[0]) {
      case "ht": {
        const [, x, y, z, kind, cal, tIdx, sid] = e;
        const s = M.shells.get(sid); const ownerIdx = s ? s.owner : -2; if (s) removeShell(s);
        if (kind === 0) { splash(x, y, z, cal); if (cal >= 100) { try { SFX.playAt("explode", x, y, z, 0.3); } catch (err) { /* ignore */ } } }
        else if (kind === 5) { smallHit(x, y, z, cal); M.fx.smoke.emit(x, y + 1, z, 0, 4, 0, 2, 3, 9, 0.6, 0x6b5b45, 0, 0.3); }
        else if (kind === 3) { for (let i = 0; i < 3; i++) M.fx.fire.emit(x, y, z, rr(14), 3 + Math.random() * 8, rr(14), 0.3, 0.8, 1.6, 1, 0xffe9a8, 9, 0.2); try { SFX.playAt("mg", x, y, z, 0.35); } catch (err) { /* ignore */ } }
        else {
          if (cal >= 100 || kind === 4) { bigExplosion(x, y, z, cal >= 150 ? 1.6 : 1); try { SFX.playAt("explode", x, y, z, clamp(cal / 160, 0.3, 0.95)); } catch (err) { /* ignore */ } }
          else { smallHit(x, y, z, cal); if (cal >= 57) { try { SFX.playAt("explode", x, y, z, 0.4); } catch (err) { /* ignore */ } } }
          if (tIdx === M.myIdx) { addShake(clamp(cal / 200, 0.08, 0.5)); M.dmgFlash = Math.min(1, M.dmgFlash + clamp(cal / 200, 0.1, 0.5)); try { SFX.play("hit_self"); } catch (err) { /* ignore */ } }
          if (ownerIdx === M.myIdx) { hud.hitMarker(); try { SFX.play("hit_confirm"); } catch (err) { /* ignore */ } }
        }
        break;
      }
      case "tp": {
        const [, id, x, z, a, v, range, owner] = e;
        const g = new THREE.Group();
        const body = new THREE.Mesh(M.torpGeo, M.torpMat); g.add(body);
        const trail = new THREE.Mesh(M.trailGeo, M.trailMat); trail.scale.set(1.5, 1, 1); trail.position.y = 0.2; g.add(trail);
        g.rotation.y = a; g.position.set(x, M.waterY - 1.0, z); M.scene.add(g);
        M.torps.set(id, { id, x, z, dx: Math.sin(a), dz: Math.cos(a), v, range, dist: 0, owner, mesh: g, trail });
        try { SFX.playAt("missile_launch", x, M.waterY + 2, z, 0.55); } catch (err) { /* ignore */ }
        break;
      }
      case "td": { const t = M.torps.get(e[1]); if (t) removeTorp(t); break; }
      case "tx": {
        const [, x, y, z, dmg, sIdx] = e;
        waterColumn(x, y, z, true); bigExplosion(x, y + 3, z, 1.8);
        try { SFX.playAt("explode", x, y, z, 1); } catch (err) { /* ignore */ }
        if (sIdx === M.myIdx) { addShake(0.8); M.dmgFlash = 1; }
        break;
      }
      case "ex": waterColumn(e[1], e[2], e[3], false); try { SFX.playAt("explode", e[1], e[2], e[3], 0.6); } catch (err) { /* ignore */ } break;
      case "ms": {
        const [, id, x, z, hdg, v, owner, tgt] = e;
        const g = new THREE.Group(); g.add(new THREE.Mesh(M.misGeo, M.misMat));
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getSoftTex(), color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.set(5, 5, 1); glow.position.z = -3.2; g.add(glow);
        g.position.set(x, M.waterY + 16, z); g.rotation.y = hdg; M.scene.add(g);
        M.missiles.set(id, { id, x, z, y: M.waterY + 16, hdg, v, owner, tgt, mesh: g, sx: x, sz: z, sh: hdg, born: performance.now(), snapAt: performance.now(), miss: 0, acc: 0 });
        for (let i = 0; i < 8; i++) M.fx.smoke.emit(x + rr(3), M.waterY + 15, z + rr(3), rr(6), 1 + Math.random() * 3, rr(6), 2, 3, 9, 0.7, 0xdddddd, 0, 0.4);
        try { SFX.playAt("missile_launch", x, M.waterY + 16, z, 0.9); } catch (err) { /* ignore */ }
        break;
      }
      case "mx": { const m = M.missiles.get(e[1]); if (m) { bigExplosion(m.x, m.y, m.z, 0.6); try { SFX.playAt("explode", m.x, m.y, m.z, 0.5); } catch (err) { /* ignore */ } removeMissile(m); } break; }
      case "mh": {
        const [, x, y, z, dmg, tIdx] = e;
        bigExplosion(x, y, z, 2.2); try { SFX.playAt("explode", x, y, z, 1); } catch (err) { /* ignore */ }
        for (const m of Array.from(M.missiles.values())) if (Math.hypot(m.x - x, m.z - z) < 120) removeMissile(m);
        if (tIdx === M.myIdx) { addShake(0.9); M.dmgFlash = 1; }
        break;
      }
      case "kl": {
        const [, vIdx, aIdx, kind, x, z, len] = e;
        const v = M.ships.get(vIdx); if (v) beginSink(v);
        for (let i = 0; i < 4; i++) bigExplosion(x + rr(len * 0.5), M.waterY + 4 + Math.random() * 6, z + rr(len * 0.5), 1.8);
        try { SFX.playAt("explode", x, M.waterY + 5, z, 1); } catch (err) { /* ignore */ }
        if (aIdx === M.myIdx) { try { SFX.play("kill"); } catch (err) { /* ignore */ } }
        if (vIdx === M.myIdx) addShake(0.9);
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------------ input ----------------------------------------------------------------
  const isLive = () => M && !M.ended;
  function stepThrottle(d) {
    if (!isLive()) return;
    const ni = clamp(M.thrIdx + d, 0, M.steps.length - 1);
    if (ni !== M.thrIdx) { M.thrIdx = ni; sendInput(true); }
  }
  function onKeyDown(e) {
    if (!isLive()) return;
    const k = e.code;
    if (k === "Escape") {
      const nowT = performance.now();
      if (!hud.isPauseOpen()) { hud.showPause(true); M.pauseAt = nowT; M.fire1 = M.fire2 = false; try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
      else if (nowT - (M.pauseAt || 0) > 300) { hud.showPause(false); lockPointer(true); }
      return;
    }
    if (hud.isPauseOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    engine.resume();
    switch (k) {
      case "KeyW": if (!e.repeat) stepThrottle(1); break;
      case "KeyS": if (!e.repeat) stepThrottle(-1); break;
      case "KeyX": M.thrIdx = M.zeroIdx; sendInput(true); break;
      case "KeyA": M.keyA = true; break;
      case "KeyD": M.keyD = true; break;
      case "KeyQ": if (!e.repeat) { M.ammo = M.ammo === "he" ? "ap" : "he"; send({ type: "nv_ammo", ammo: M.ammo }); toast(`Ammunition: ${M.ammo === "ap" ? "AP (armour piercing)" : "HE (high explosive)"}`, "#7dd3fc"); } break;
      case "KeyT": if (!e.repeat) send({ type: "nv_torp", ax: M.aimX, az: M.aimZ }); break;
      case "KeyR": if (!e.repeat) send({ type: "nv_missile", ax: M.aimX, az: M.aimZ, lock: M.lockIdx }); break;
      case "KeyF": if (!e.repeat) send({ type: "nv_resupply" }); break;
      case "KeyH": if (!e.repeat) hud.toggleHelp(); break;
      case "ShiftLeft": case "ShiftRight": M.sniperKey = true; break;
      case "Space": M.fire1 = true; break;
      default: return;
    }
    e.preventDefault();
  }
  function onKeyUp(e) {
    if (!M) return;
    switch (e.code) {
      case "KeyA": M.keyA = false; break;
      case "KeyD": M.keyD = false; break;
      case "ShiftLeft": case "ShiftRight": M.sniperKey = false; break;
      case "Space": M.fire1 = false; break;
      default: break;
    }
  }
  function onMouseDown(e) {
    if (!isLive() || hud.isPauseOpen() || e.target !== canvas) return;
    engine.resume();
    try { SFX.unlock && SFX.unlock(); } catch (err) { /* ignore */ }
    if (document.pointerLockElement !== canvas) {
      const failedBefore = noLock;
      lockPointer(true);
      if (!failedBefore) return;                                                                // the click that captures the mouse never fires
    }
    if (e.button === 0) M.fire1 = true; else if (e.button === 2) M.fire2 = true;
    e.preventDefault();
  }
  function onMouseUp(e) { if (!M) return; if (e.button === 0) M.fire1 = false; else if (e.button === 2) M.fire2 = false; }
  function onMouseMove(e) {
    if (!isLive() || hud.isPauseOpen()) return;
    if (document.pointerLockElement !== canvas && !noLock) return;
    const dx = e.movementX || 0, dy = e.movementY || 0;
    const zoom = M.cam ? clamp((M.cam.fov || 66) / 66, 0.3, 1) : 1;
    M.camYaw -= dx * 0.0022 * zoom;
    M.aimU = clamp(M.aimU - dy * 0.0011 * (0.45 + 0.55 * zoom), 0, 1);
  }
  function onWheel(e) {
    if (!isLive() || hud.isPauseOpen()) return;
    M.camDist = clamp(M.camDist * (1 + Math.sign(e.deltaY) * 0.09), M.camDistMin, M.camDistMax);
  }
  window.addEventListener("keydown", onKeyDown); window.addEventListener("keyup", onKeyUp);
  window.addEventListener("mousedown", onMouseDown); window.addEventListener("mouseup", onMouseUp); window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("contextmenu", (e) => { if (isLive() && e.target === canvas) e.preventDefault(); });
  window.addEventListener("blur", () => { if (M) { M.keyA = M.keyD = M.fire1 = M.fire2 = M.sniperKey = false; } });

  function currentRudder() { return (M.keyA ? 1 : 0) - (M.keyD ? 1 : 0); }
  function sendInput(force) {
    const now = performance.now();
    if (!force && now - M.lastSend < 50) return;
    M.lastSend = now;
    const thr = M.steps[M.thrIdx].v;
    sendLossy({ type: "nv_in", thr, rud: currentRudder(), ax: Math.round(M.aimX), az: Math.round(M.aimZ), b1: M.fire1, b2: M.fire2 });
  }

  // ------------------------------------------------------------------ per-frame: ships ----------------------------------------------------------
  function updateShip(v, dt, now) {
    if (!v.seen) return;
    const mine = v.idx === M.myIdx;
    const def = v.def;
    // dead-reckoning from the latest snapshot + smoothing (ships are slow: this feels instant and never jitters)
    const age = clamp((now - v.snapAt) / 1000, 0, 0.3);
    const eh = v.shdg + v.sr * age;
    const ex = v.sx + Math.sin(v.shdg) * v.su * age, ez = v.sz + Math.cos(v.shdg) * v.su * age;
    if (Math.hypot(ex - v.x, ez - v.z) > 220) { v.x = ex; v.z = ez; v.hdg = eh; }
    const k = 1 - Math.exp(-dt * 16);
    v.x += (ex - v.x) * k; v.z += (ez - v.z) * k; v.hdg += wrapPi(eh - v.hdg) * k;
    v.u += (v.su - v.u) * k; v.r += (v.sr - v.r) * k;
    // aim of the ship's guns: the local sight for the player, the snapshot for everybody else
    if (mine && v.alive) { v.raimX = M.aimX; v.raimZ = M.aimZ; } else { v.raimX += (v.aimX - v.raimX) * clamp(dt * 12, 0, 1); v.raimZ += (v.aimZ - v.raimZ) * clamp(dt * 12, 0, 1); }

    let vis = true;
    if (v.sinkT >= 0) {
      v.sinkT += dt;
      const p = clamp(v.sinkT / SINK_TIME, 0, 1);
      v.u *= 1 - dt * 0.5;
      vis = p < 1;
      v.sinkP = p;
    } else v.sinkP = 0;
    if (!v.alive && v.sinkT < 0) vis = false;
    v.root.visible = vis;
    v.wake.visible = vis && v.sinkP < 0.5;
    if (!vis) return;

    // attitude
    const sp = clamp(Math.abs(v.u) / def.maxSpeed, 0, 1);
    v.roll += (clamp(v.r * Math.abs(v.u) * (def.cls === "pt" ? 0.020 : 0.010), -0.35, 0.35) - v.roll) * clamp(dt * 2.5, 0, 1);
    const t = M.t + v.idx * 1.7;
    const bobY = Math.sin(t * 0.9) * (def.cls === "pt" ? 0.18 : 0.08) + Math.sin(t * 2.1) * 0.04 * sp;
    const p = v.sinkP;
    v.root.position.set(v.x, M.waterY + bobY - p * p * (def.freeboard + def.draft + 8), v.z);
    v.root.rotation.y = v.hdg;
    if (v.body) {
      v.body.rotation.z = v.roll + Math.sin(t * 0.7) * 0.012 + v.sinkSign * p * 0.6;
      v.body.rotation.x = Math.sin(t * 0.55 + 1.2) * 0.010 - sp * 0.012 - p * 0.28;
    }
    v.wake.position.set(v.x, M.waterY, v.z); v.wake.rotation.y = v.hdg;
    updateWake(v.wake, sp);

    // turrets: same slewing rule as the server's fire control
    const ud = v.ud, sh = Math.sin(v.hdg), ch = Math.cos(v.hdg);
    for (let i = 0; i < def.mounts.length; i++) {
      const tr = ud.turrets && ud.turrets[i]; if (!tr) continue;
      const m = def.mounts[i];
      if (v.alive) {
        const mx = v.x + sh * m.z + ch * m.x, mz = v.z + ch * m.z - sh * m.x;
        const theta = Math.atan2(v.raimX - mx, v.raimZ - mz), rel = wrapPi(theta - v.hdg), off = wrapPi(rel - m.center);
        const desired = wrapPi(m.center + clamp(off, -m.half, m.half));
        const rate = m.stats.traverse * Math.PI / 180 * dt;
        v.yaw[i] = wrapPi(v.yaw[i] + clamp(wrapPi(desired - v.yaw[i]), -rate, rate));
      }
      tr.rotation.y = v.yaw[i];
      if (v.rc[i] > 0) { v.rc[i] = Math.max(0, v.rc[i] - dt * (m.cal >= 100 ? 2.2 : 9)); const rec = ud.recoil && ud.recoil[i]; if (rec) { if (rec._bz === undefined) rec._bz = rec.position.z; rec.position.z = rec._bz - (m.cal >= 100 ? 0.45 : 0.15) * v.rc[i]; } }
    }
    if (ud.radars) for (const r of ud.radars) { if (r && r.rotation) r.rotation.y += dt * 2.6; }

    // smoke / fire
    const hpf = clamp(v.hp / v.mhp, 0, 1);
    const sinking = v.sinkT >= 0;
    const camD = Math.hypot(v.x - M.camPos.x, v.z - M.camPos.z);
    const lodSmoke = camD < 3800 && M.fx.smoke.free.length > 90, lodFire = camD < 2600 && M.fx.fire.free.length > 40;
    v.smokeAcc += lodSmoke ? dt * (sp > 0.04 || sinking ? (1.1 + 3.2 * sp) : 0.35) : 0;
    while (v.smokeAcc >= 1) {
      v.smokeAcc -= 1;
      if (ud.funnels && ud.funnels.length) {
        const f = ud.funnels[(Math.random() * ud.funnels.length) | 0];
        const wx = v.x + sh * f.z + ch * f.x, wz = v.z + ch * f.z - sh * f.x;
        const dark = hpf < 0.5 || sinking;
        M.fx.smoke.emit(wx, M.waterY + f.y, wz, -sh * v.u * 0.06 + rr(1.2), 2.2 + Math.random() * 1.6, -ch * v.u * 0.06 + rr(1.2), 3.6, 1.2 + def.beam * 0.07, 6 + def.beam * 0.5, dark ? 0.62 : 0.34, dark ? 0x1a1a1a : 0x6b6f73, -0.1, 0.3);
      }
    }
    if ((hpf < 0.55 || sinking) && lodFire) {
      v.fireAcc += dt * (sinking ? 9 : (0.55 - hpf) * 18);
      while (v.fireAcc >= 1) {
        v.fireAcc -= 1;
        const lz = (Math.random() - 0.5) * def.length * 0.7, lx = (Math.random() - 0.5) * def.beam * 0.5;
        const wx = v.x + sh * lz + ch * lx, wz = v.z + ch * lz - sh * lx, wy = M.waterY + def.freeboard + 2 - v.sinkP * 8;
        M.fx.fire.emit(wx, wy, wz, rr(1.5), 2.5 + Math.random() * 2.5, rr(1.5), 0.7, 1.8 + def.beam * 0.1, 4.2 + def.beam * 0.18, 0.85, 0xff8a2a, -1, 0.3);
        M.fx.smoke.emit(wx, wy + 2, wz, rr(2), 4 + Math.random() * 3, rr(2), 4.5, 2 + def.beam * 0.12, 9 + def.beam * 0.6, 0.55, 0x1c1c1c, -0.3, 0.3);
      }
    }
  }

  // ------------------------------------------------------------------ per-frame: projectiles ------------------------------------------------------
  function updateProjectiles(dt, now) {
    const g = NAVAL_CONFIG.gravity;
    for (const s of Array.from(M.shells.values())) {
      s.vy -= g * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.age += dt;
      if (s.age > 45 || s.y < M.waterY - 6) { removeShell(s); continue; }
      const m = s.mesh; m.position.set(s.x, s.y, s.z); m.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      const d = Math.hypot(s.x - M.camPos.x, s.y - M.camPos.y, s.z - M.camPos.z);
      const thick = clamp(0.5 + d / 520, 0.6, 7);
      m.scale.set(thick * (s.cal >= 100 ? 1.5 : 1), thick * (s.cal >= 100 ? 1.5 : 1), m.userData.len * (1 + d / 900));
    }
    for (const t of Array.from(M.torps.values())) {
      t.x += t.dx * t.v * dt; t.z += t.dz * t.v * dt; t.dist += t.v * dt;
      if (t.dist > t.range + 60) { removeTorp(t); continue; }
      t.mesh.position.set(t.x, M.waterY - 1.0, t.z);
      t.trail.scale.set(1.5, 1, clamp(t.dist, 2, 130));
    }
    for (const m of Array.from(M.missiles.values())) {
      // local flight (the server steers it; we follow the snapshot positions)
      m.x += Math.sin(m.hdg) * m.v * dt; m.z += Math.cos(m.hdg) * m.v * dt;
      const kk = clamp(dt * 7, 0, 1);
      const age = (now - m.snapAt) / 1000;
      const px = m.sx + Math.sin(m.sh) * m.v * age, pz = m.sz + Math.cos(m.sh) * m.v * age;
      if (age < 0.8) { m.x += (px - m.x) * kk; m.z += (pz - m.z) * kk; m.hdg += wrapPi(m.sh - m.hdg) * kk; }
      m.mesh.position.set(m.x, m.y, m.z); m.mesh.rotation.y = m.hdg;
      m.acc += dt * 40;
      while (m.acc >= 1) { m.acc -= 1; M.fx.smoke.emit(m.x - Math.sin(m.hdg) * 3 + rr(0.5), m.y + rr(0.5), m.z - Math.cos(m.hdg) * 3 + rr(0.5), rr(1), rr(1), rr(1), 2.4, 1.3, 5.5, 0.55, 0xe5e5e5, 0, 0.5); }
      if (Math.random() < dt * 25) M.fx.fire.emit(m.x - Math.sin(m.hdg) * 3.2, m.y, m.z - Math.cos(m.hdg) * 3.2, 0, 0, 0, 0.18, 2.6, 1.2, 0.9, 0xffa040, 0, 1);
      if (now - m.born > 60000) removeMissile(m);
    }
  }

  // ------------------------------------------------------------------ per-frame: camera / aim -----------------------------------------------
  const tmpV = { x: 0, y: 0, z: 0 };
  function updateCamera(dt) {
    const me = M.myVis;
    const alive = me && me.alive;
    if (me && me.seen) { M.lastFocus.x = me.x; M.lastFocus.z = me.z; }
    const def = M.def;
    M.sniper += ((M.sniperKey ? 1 : 0) - M.sniper) * clamp(dt * 7, 0, 1);
    const sn = M.sniper;
    const D = lerp(M.camDist, def.length * 0.12 + 5, sn);
    const H = lerp(clamp(0.20 * M.camDist + def.freeboard + 7, 9, 135), def.freeboard + def.length * 0.05 + 4.5, sn);
    const R = M.rMin * Math.pow(M.rMax / M.rMin, M.aimU);
    M.aimR = R;
    const dx = Math.sin(M.camYaw), dz = Math.cos(M.camYaw);
    const fx = M.lastFocus.x, fz = M.lastFocus.z;
    M.aimX = fx + dx * R; M.aimZ = fz + dz * R;
    const ld = Math.min(R, lerp(2600, 6500, sn));
    let cx = fx - dx * D, cz = fz - dz * D, cy = M.waterY + H;
    const lx = fx + dx * ld, lz = fz + dz * ld, ly = M.waterY + 1;
    if (M.shake > 0.001) { cx += rr(5) * M.shake; cy += rr(2.5) * M.shake; cz += rr(5) * M.shake; M.shake *= Math.exp(-dt * 4.5); }
    M.camPos.x = cx; M.camPos.y = cy; M.camPos.z = cz;
    const fov = lerp(66, 24, sn);
    M.cam = { x: cx, y: cy, z: cz, lx, ly, lz, fov };
    M.fov = fov;
    // audio listener
    try {
      const fxv = lx - cx, fyv = ly - cy, fzv = lz - cz, fl = Math.hypot(fxv, fyv, fzv) || 1;
      SFX.setListener && SFX.setListener(cx, cy, cz, fxv / fl, fyv / fl, fzv / fl, 0, 1, 0);
    } catch (e) { /* ignore */ }
    void alive;
  }

  // ------------------------------------------------------------------ per-frame: HUD -------------------------------------------------------------
  function updateHud(dt, now) {
    const me = M.myVis, def = M.def, row = M.myRow, mm = M.me || {};
    const alive = !!(me && me.alive);
    const mine = M.team === "blue";
    hud.setScore({ pts: mine ? M.pts : [M.pts[1], M.pts[0]], tk: mine ? M.tk : [M.tk[1], M.tk[0]], tm: M.tm, pointsToWin: M.pointsToWin });
    hud.setSpots(M.spots.map((s, i) => { const st = M.spotState[i] || { v: 0, owner: 0 }; const v = mine ? st.v : -st.v; const owner = st.owner === 0 ? null : ((st.owner === 1) === mine ? "me" : "en"); return { name: s.name, owner, v, mine: true }; }));
    // telegraph
    let actIdx = M.zeroIdx;                                  // the setting the server has accepted (follows the command with the network delay)
    if (me) { let bd = 9; for (let i = 0; i < M.steps.length; i++) { const d = Math.abs(M.steps[i].v - (me.thr || 0)); if (d < bd) { bd = d; actIdx = i; } } }
    hud.setTelegraph(M.steps, M.thrIdx, actIdx);
    hud.setHelm({ hdgDeg: (me ? me.hdg : 0) * 180 / Math.PI, kn: me ? toKnots(me.u) : 0, astern: me ? me.u < -0.2 : false, rud: me ? clamp(me.rud || 0, -1, 1) : 0, thrLabel: M.steps[M.thrIdx].label });
    if (me) hud.setShip(def.name, clamp(me.hp / me.mhp, 0, 1), Math.max(0, Math.round(me.hp)));
    // weapons
    const W = def.weapons, rows = [];
    rows.push({ k: `${M.ammo === "ap" ? "AP" : "HE"} • main range`, v: `${(M.rGun / 1000).toFixed(1)} km` });
    if (W.torp) rows.push({ k: "Torpedoes", v: `${mm.tl != null ? mm.tl : W.torp.tubes}/${W.torp.tubes}${mm.tt > 0 ? ` • ${Math.ceil(mm.tt)} s` : ""}`, c: (mm.tl === 0 ? "bad" : (mm.tt > 0 ? "cd" : "rdy")) });
    const nA = W.asm.reduce((n, a) => n + a.count, 0);
    if (nA > 0) rows.push({ k: "Missiles", v: `${mm.ml != null ? mm.ml : nA}/${nA}${mm.mc > 0 ? ` • ${Math.ceil(mm.mc)} s` : ""}`, c: (mm.ml === 0 ? "bad" : (mm.mc > 0 ? "cd" : "rdy")) });
    rows.push({ k: "Sunk / assists", v: `${mm.k || 0} / ${mm.a || 0}` });
    hud.setWeapons(rows);
    // resupply prompt
    let prompt = "", prog = 0, pcol = "#e2e8f0";
    if (alive && mm.rz && mm.rz.length) {
      const [, kind, cd, pr, needs] = mm.rz;
      const where = kind === 0 ? "your base" : "the captured point";
      if (pr > 0) { prompt = `REARMING & REPAIRING… keep below 60% speed`; prog = pr; pcol = "#4ade80"; }
      else if (!needs) { prompt = ""; }
      else if (cd > 0) { prompt = `Resupply at ${where} in ${Math.ceil(cd)} s`; pcol = "#fbbf24"; }
      else { prompt = `[F] REARM & REPAIR at ${where}`; pcol = "#4ade80"; }
    }
    hud.setPrompt(prompt, prog, pcol);
    // centre message
    if (M.phase === 0) hud.setMsg("DEPLOYING", "Waiting for all captains…", "#7dd3fc");
    else if (M.phase === 1) hud.setMsg(String(M.cd || ""), "BATTLE STARTS", "#fbbf24");
    else if (now < M.msgUntil) { /* keep */ } else hud.setMsg("", "");
    // sunk
    hud.showSunk(!alive && M.hadAlive && !M.ended, M.sunkBy, mm.rs || 0, M.tickets != null ? M.tickets : (mine ? M.tk[0] : M.tk[1]));
    M.dmgFlash = Math.max(0, M.dmgFlash - dt * 1.6);
    hud.damageVignette(Math.max(M.dmgFlash, me && me.hp / me.mhp < 0.25 ? 0.35 : 0));
    hud.setHint(document.pointerLockElement === canvas || noLock ? "H — controls" : "CLICK TO CAPTURE THE MOUSE • H — controls");
  }

  function projectAndMark(dt) {
    // sight, lock box and name tags
    const me = M.myVis, def = M.def;
    const alive = !!(me && me.alive);
    let sc = null;
    try { sc = world.projectToScreen(M.aimX, M.waterY, M.aimZ); } catch (e) { sc = null; }
    let hot = false, lockV = null;
    const tags = [];
    const list = [];
    for (const v of M.ships.values()) {
      if (!v.seen || !v.alive || v.idx === M.myIdx) continue;
      const foe = v.team !== M.team;
      let p = null; try { p = world.projectToScreen(v.x, M.waterY + v.def.freeboard + 8 + v.def.length * 0.04, v.z); } catch (e) { p = null; }
      if (!p || !p.visible || p.dist > 9000) continue;
      list.push({ v, p, foe });
    }
    list.sort((a, b) => a.p.dist - b.p.dist);
    for (const it of list.slice(0, 10)) tags.push({ x: it.p.x, y: it.p.y, text: `${it.v.name} • ${it.v.def.name.split(" ")[0]} • ${(it.p.dist / 1000).toFixed(1)} km`, color: it.foe ? "#fb7185" : "#86efac", hp: it.v.hp / it.v.mhp });
    hud.setTags(tags);
    // lock candidate: the enemy closest to the sight (screen space)
    if (sc && sc.visible && alive) {
      let bd = 95;
      for (const it of list) { if (!it.foe) continue; const d = Math.hypot(it.p.x - sc.x, it.p.y - sc.y); if (d < bd) { bd = d; lockV = it; } }
    }
    M.lockIdx = lockV ? lockV.v.idx : -1;
    if (lockV) hot = true;
    hud.lockBox(lockV ? lockV.p.x : null, lockV ? lockV.p.y : null);
    if (sc && sc.visible && alive) {
      const R = M.aimR, far = R > M.rGun * 1.003;
      let ft = "";
      try { const st = def.mounts.find((m) => m.battery === 1); if (st) { const a = gunElevation(st.stats.muzzleV, Math.min(R, st.stats.range), 0); ft = ` • ${shellFlightTime(st.stats.muzzleV, a, Math.min(R, st.stats.range)).toFixed(1)} s`; } } catch (e) { ft = ""; }
      let txt = `${(R / 1000).toFixed(2)} km${ft}`;
      if (far) txt += `<br><span style="color:#f87171">OUT OF GUN RANGE</span>`;
      if (lockV) txt += `<br><span style="color:#fbbf24">LOCK ${lockV.v.name}</span>`;
      hud.setCross(sc.x, sc.y, txt, far ? "far" : (hot ? "hot" : ""));
    } else hud.setCross(null);
  }

  function drawMinimap(now) {
    if (now - M.lastMini < 90) return; M.lastMini = now;
    const f = M.mapField;
    const mine = M.team === "blue";
    hud.drawMini({
      half: HALF, mapId: M.mapId, water: f ? f.water : null, gn: f ? Math.round(Math.sqrt(f.water.length)) : 0, camYaw: M.camYaw,
      spots: M.spots.map((s, i) => { const st = M.spotState[i] || { owner: 0 }; return { x: s.x, z: s.z, r: NAVAL_CONFIG.captureRadius, name: s.name.slice(0, 1), owner: st.owner === 0 ? null : ((st.owner === 1) === mine ? "me" : "en") }; }),
      zones: M.zones.map((z) => ({ x: z.x, z: z.z, r: z.r, mine: z.team === M.team })),
      ships: Array.from(M.ships.values()).filter((v) => v.seen).map((v) => ({ x: v.x, z: v.z, hdg: v.hdg, team: v.team === M.team ? "me" : "en", alive: v.alive, me: v.idx === M.myIdx }))
    });
  }

  // ------------------------------------------------------------------ frame ----------------------------------------------------------------------
  function frame(rawDt, nowMs) {
    if (M) frameMatch(rawDt, nowMs || performance.now());
    else if (yardOpen) yard.frame(Math.min(0.05, rawDt));
  }
  function frameMatch(rawDt, nowMs) {
    const dt = Math.min(0.05, rawDt);
    M.t += dt; M.frames++; M.exFrame = 0;
    if (!M.loadedSent && M.frames > 4) { M.loadedSent = true; send({ type: "nv_client_loaded" }); }
    if (!M.ended) { M.rud = currentRudder(); sendInput(false); }
    for (const v of M.ships.values()) updateShip(v, dt, nowMs);
    updateCamera(dt);
    updateProjectiles(dt, nowMs);
    M.fx.smoke.update(dt); M.fx.fire.update(dt);
    // spot colours
    for (let i = 0; i < M.visSpots.length; i++) {
      const st = M.spotState[i] || { owner: 0 }; const col = st.owner === 0 ? 0x94a3b8 : ((st.owner === 1) === (M.team === "blue") ? COL_FRIEND : COL_FOE);
      const vs = M.visSpots[i]; vs.wall.material.color.setHex(col); vs.ring.material.color.setHex(col); vs.wall.material.opacity = 0.10 + 0.05 * Math.sin(M.t * 1.6 + i);
    }
    try { world.render(dt, null, null, {}, null); } catch (e) { if (!M.renderErr) { M.renderErr = true; console.error("[naval] render error", e); } }
    projectAndMark(dt);
    updateHud(dt, nowMs);
    drawMinimap(nowMs);
    if (M.myVis) engine.update(clamp(Math.abs(M.myVis.u) / M.def.maxSpeed, 0, 1), Math.abs(M.steps[M.thrIdx].v), M.def.cls, M.myVis.alive && !M.ended);
  }

  // ------------------------------------------------------------------ end / cleanup ------------------------------------------------------------------
  function endMatch(msg) {
    M.ended = true; M.fire1 = M.fire2 = false;
    try { document.exitPointerLock(); } catch (e) { /* ignore */ }
    hud.showPause(false); hud.showSunk(false);
    engine.stop();
    hud.showEnd(msg, () => { cleanupMatch(); showYard(); });
    if (D.onProfileDirty) D.onProfileDirty();
  }
  function cleanupMatch(keepYard) {
    if (!M) return;
    try { document.exitPointerLock(); } catch (e) { /* ignore */ }
    const sc = M.scene;
    const killObj = (o) => { try { sc.remove(o); o.traverse && o.traverse((n) => { if (n.geometry && n.geometry.dispose) n.geometry.dispose(); }); } catch (e) { /* ignore */ } };
    for (const v of M.ships.values()) { killObj(v.root); killObj(v.wake); }
    for (const s of M.shells.values()) sc.remove(s.mesh);
    for (const t of M.torps.values()) sc.remove(t.mesh);
    for (const m of M.missiles.values()) sc.remove(m.mesh);
    for (const s of M.visSpots) killObj(s.g);
    for (const z of M.visZones) killObj(z);
    try { M.fx.smoke.dispose(); M.fx.fire.dispose(); } catch (e) { /* ignore */ }
    try { M.shellGeo.dispose(); M.trailGeo.dispose(); M.torpGeo.dispose(); M.misGeo.dispose(); } catch (e) { /* ignore */ }
    engine.stop();
    hud.reset(); hud.hide();
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    M = null;
    void keepYard;
  }
  function reset() { if (M) cleanupMatch(); hideYard(); helloSent = false; }

  return {
    onMessage, onProfile, frame, showYard, hideYard, reset,
    get active() { return yardOpen || !!M; },
    get inMatch() { return !!M; },
    get yardOpen() { return yardOpen; },
    // test hooks (Node harness)
    _state: () => M
  };
}
