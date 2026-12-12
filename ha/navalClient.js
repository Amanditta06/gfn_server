// =========================================================================
// ha/navalClient.js — HEAVY AIR Naval Mode (client): shipyard glue + the naval battle (3D ships, shells, torpedoes, missiles, camera, input, HUD)
// Loaded LAZILY by clientMain.js (dynamic import). If anything in the naval side fails, the aircraft game is untouched.
// Controls (as designed):  W/S = engine telegraph, A/D = rudder, the MOUSE only moves the camera + the guns (never the ship),
//                          FREE AIM (the crosshair is the camera ray: water, ships, land or sky), hotbar 1-5 select a weapon group (LMB fires it), 6 repair kit, 7 pump,
//                          RMB / Shift = sniper zoom (toggle or hold: Settings), V = next ammunition of the group, Q / E = rudder stage port / starboard, C = rudder amidships, F = rearm/repair.
// =========================================================================
import * as THREE from "three";
import { SHIPS, NAVAL_CONFIG, getTelegraphSteps, TORPEDO_TYPES, AShM_TYPES, shipVariant, torpedoStats } from "./ships.js";
import { GUIDE_LABEL } from "./shipWeapons.js";
import { toKnots, getSeaField } from "./navalPhysics.js";
import { dragK, solveElevation, elevTable, elevFromTable, stepShell } from "./ballistics.js";
import { AMMO_TYPES } from "./shipItems.js";
import { createNavalFx } from "./navalFx.js";
import { HA_CONFIG, WEATHER, TIME_OF_DAY, sampleSurfaceHeight } from "./catalog.js";
import { buildShipModel } from "./shipModels.js";
import { applyShipSkin, tickShipSkins } from "./shipSkinPaint.js";
import { addShipFlag, tickShipFlags } from "./shipFlagMesh.js";
import { createShipyard } from "./navalYard.js";
import { createNavalHud } from "./navalHud.js";
import { createNavalBrief } from "./navalBrief.js";
import { createNavalAdmin } from "./navalAdmin.js";

const HALF = HA_CONFIG.mapHalfSize;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const SINK_TIME = 11;
const MAX_SHELLS = 360;
const COL_FRIEND = 0x4ade80, COL_FOE = 0xf43f5e;
const TAG_FADE = { foe0: 700, foe1: 5200, fr0: 1200, fr1: 7000 };   // m from the camera: tag fully opaque below *0, invisible above *1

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
        const t = ctx.currentTime, base = cls === "pt" ? 62 : cls === "dd" ? 44 : cls === "bb" ? 30 : 36;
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
    send, SFX, toast,
    getSquad: () => (D.getSquad ? D.getSquad() : null), getMyId: () => (D.getMyId ? D.getMyId() : null),
    onRedeem: () => admin.openRedeem(), onAdmin: () => admin.openAdmin(),
    onBack: () => { send({ type: "nv_queue_leave" }); hideYard(); if (D.onBackToModes) D.onBackToModes(); },
    onBots: (mapId, weather, time) => { startLoading("Building the naval theater"); send({ type: "nv_start_bot_mode", mapId, weather, time }); },
    onQueue: (mapId, weather) => send({ type: "nv_queue_join", mapId, weather }),
    onQueueCancel: () => send({ type: "nv_queue_leave" }),
    dockSettings: (el) => { if (D.dockSettings) D.dockSettings(el); }
  });
  const admin = createNavalAdmin({ send });
  // pre-battle briefing (10 s, READY, tactical map): the READY click is also the user gesture that lets the browser capture the mouse
  const brief = createNavalBrief({
    getProfile: () => (D.getProfile ? D.getProfile() : null),
    onReady: () => { send({ type: "nv_ready" }); try { SFX.unlock && SFX.unlock(); } catch (e) { /* ignore */ } },
    send: (o) => send(o),
    onLeave: () => { send({ type: "nv_leave" }); brief.hide(); hud.setMsg("LEAVING…", "", "#fbbf24"); }
  });
  function startLoading(txt) {
    yard.setLoading(true, txt);
    clearTimeout(loadGuard); loadGuard = setTimeout(() => { if (!M) yard.setLoading(false); }, 7000);
  }
  function showYard() {
    yardOpen = true; yard.show();
    helloSent = true; send({ type: "nv_hello" });
  }
  function hideYard() { if (yardOpen) send({ type: "nv_yard_leave" }); yardOpen = false; yard.hide(); yard.setLoading(false); }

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
    if (!M.justStarted && !noLock && !hud.isPauseOpen()) { hud.showPause(true); M.pauseAt = performance.now(); M.fire1 = M.sniperMouse = M.zoomTog = false; }
  });

  // ------------------------------------------------------------------ messages -------------------------------------------------------------
  function onMessage(msg) {
    switch (msg.type) {
      case "nv_maps": yard.setMaps(msg.maps || [], msg.weathers || []); if (msg.queue) yard.setQueue(msg.queue); return true;
      case "nv_redeem_result": case "nv_admin_state": return admin.onMessage(msg);
      case "nv_brief": if (M && !M.ended) brief.show(msg.ms); return true;
      case "nv_ready_ack": return true;
      case "nv_queue": yard.setQueue(msg); return true;
      case "nv_match_start": startMatch(msg); return true;
      case "nv_snap": if (M) onSnap(msg); return true;
      case "nv_msg": if (M) hud.pushFeed(msg.text, msg.color); return true;
      case "nv_badge": if (M) { hud.pushBadge(msg); try { SFX.play("hit_confirm"); } catch (err) { /* ignore */ } } return true;
      case "nv_sunk": if (M) { M.sunkBy = msg.by; M.tickets = msg.tickets; } return true;
      case "nv_ship_update": if (M) onShipUpdate(msg); return true;
      case "nv_respawn": if (M) { M.thrIdx = M.zeroIdx; M.hadAlive = true; } return true;
      case "nv_denied": if (M) { if (msg.what === "missile") M.asmHold = false; } if (M) toast(msg.what === "torp" ? "Torpedoes: no loaded tube can fire — PT racks only fire on the side you are looking at; ship mounts need the target on a broadside (arc shown by the lines)." : "Missiles: no enemy ship near the sight inside the missile range, or the launchers are empty.", "#facc15"); return true;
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
    const tod = TIME_OF_DAY[msg.timeOfDay] || TIME_OF_DAY.noon;
    world.setMap(msg.mapId, msg.weather, tod.id);
    world.resetMatch();
    { const wx = WEATHER[msg.weather]; if (wx && wx.id !== "clear" && wx.id !== "partly") toast(`${wx.icon} Weather: ${wx.name}${wx.rain ? " — reduced visibility" : " — heavy cloud cover"}`, "#93c5fd"); }
    if (tod.id !== "noon") toast(`${tod.icon} ${tod.name} (${tod.hour})${tod.moon ? " — night action: watch for gun flashes and torpedo tracks" : ""}`, tod.moon ? "#a5b4fc" : "#fdba74");
    const def = shipVariant(SHIPS[msg.shipId] || SHIPS.usa_clemson, msg.ar);
    M = {
      id: msg.matchId, mapId: msg.mapId, waterY: msg.waterY, team: msg.team, myIdx: msg.myIdx, shipId: def.id, def, scene,
      roster: new Map(), ships: new Map(), shells: new Map(), torps: new Map(), missiles: new Map(), spots: [], zones: [], spotState: [], visSpots: [], visZones: [],
      phase: 0, cd: 0, tm: NAVAL_CONFIG.matchDurationSec, pts: [0, 0], tk: msg.tickets ? [msg.tickets.blue, msg.tickets.red] : [10, 10], pointsToWin: msg.pointsToWin || 1000,
      me: null, myRow: null, hadAlive: false, sunkBy: null, tickets: 0, ended: false, t: 0, frames: 0, loadedSent: false, justStarted: true,
      // controls
      steps: getTelegraphSteps(def), thrIdx: 0, zeroIdx: 0, rud: 0, rudStage: 0, piv: null, keyA: false, keyD: false, fire1: false, sniperMouse: false, sniperKey: false, zoomTog: false, lift: 0, sniper: 0, grp: "main", slots: [], groupCal: {}, groupRange: {}, lastAmmo: {},
      camYaw: 0, camPitch: -0.045, aimY: msg.waterY, aimSky: false, aimKind: 1, aimShip: -1, camDist: 0, shake: 0, fov: 66, camPos: { x: 0, y: 0, z: 0 }, lastFocus: { x: 0, z: 0 }, aimX: 0, aimZ: 0, aimR: 800, lastSend: 0, lastMini: 0,
      noteCount: 0, exFrame: 0, dmgFlash: 0, lockIdx: -1, mapField: null, mapDef: msg, lastShotSfx: new Map(), msgUntil: 0
    };
    M.zeroIdx = M.steps.findIndex((s) => s.v === 0); M.thrIdx = M.zeroIdx;
    buildSlots(def);
    M.camDist = def.length * 0.95 + 24; M.camDistMin = def.length * 0.55 + 8; M.camDistMax = def.length * 2.6 + 90; M.lastHdg = 0;
    for (const r of msg.roster || []) M.roster.set(r.idx, r);
    M.spots = (msg.spots || []).map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z }));
    M.zones = (msg.zones || []).map((z) => ({ id: z.id, team: z.team, x: z.x, z: z.z, r: z.r }));
    M.fx = createNavalFx(scene, { waterY: M.waterY });
    buildShipsVis(); buildSpotsVis(); buildProjectilePools();
    // spawn heading: look from the fleet towards the enemy
    const spawns = msg.spawns && msg.spawns[M.team]; const sp0 = spawns && spawns[0];
    if (sp0) { M.camYaw = Number(sp0.h) || 0; M.lastHdg = Number(sp0.h) || 0; M.lastFocus.x = Number(sp0.x) || 0; M.lastFocus.z = Number(sp0.z) || 0; }
    try { const f = getSeaField(M.mapId); M.mapField = f; M.gn = Math.round(Math.sqrt(f.water.length)); M.hasLand = f.water.some((q) => !q); } catch (e) { M.mapField = null; M.gn = 0; M.hasLand = false; }
    hud.reset(); hud.show();
    try { brief.prepare(msg, def, (D.getName && D.getName()) || ""); } catch (e) { console.warn("[naval] briefing", e); }
    hud.setShip(def.name, 1, def.maxHp);
    hud.setTelegraph(M.steps, M.thrIdx, M.thrIdx);
    hud.setMsg("DEPLOYING", `${msg.mapName || ""} • ${msg.isBotMode ? "vs bots" : "PvP"}`, "#7dd3fc");
    hud.setHint("CLICK TO CAPTURE THE MOUSE • H — controls");
    world.setDebugCamera(() => M && M.cam ? M.cam : null);
    M.cam = { x: M.lastFocus.x, y: M.waterY + 60, z: M.lastFocus.z - 200, lx: M.lastFocus.x, ly: M.waterY, lz: M.lastFocus.z, fov: 66 };
    window.setTimeout(() => { if (M) M.justStarted = false; }, 1200);
    // no pointer lock here: the mouse stays FREE during the briefing; it is captured when the fleets sail (see onSnap)
  }

  function tintTeam(root, team) {
    const col = team === M.team ? COL_FRIEND : COL_FOE;
    for (const m of root.userData.teamMats || []) { try { m.color.setHex(col); } catch (e) { /* ignore */ } }
  }
  // weapon groups -> hotbar slots (1 main, 2 secondary, 3 light/AA, 4 torpedoes, 5 missiles are SELECTABLE; 6 repair kit and 7 pump are used on press)
  function buildSlots(def) {
    const keep = M.grp;
    M.groupCal = {}; M.groupRange = {}; M.slots = [];
    for (const m of def.mounts) { const g = m.group; M.groupCal[g] = Math.max(M.groupCal[g] || 0, m.cal); M.groupRange[g] = Math.max(M.groupRange[g] || 0, m.stats.range); }
    const GI = { main: ["1", "MAIN", "shell"], sec: ["2", "SECONDARY", "shellS"], aa: ["3", "AA / LIGHT", "aa"] };
    for (const g of ["main", "sec", "aa"]) if (M.groupCal[g]) M.slots.push({ id: g, key: GI[g][0], name: GI[g][1], icon: GI[g][2], kind: "gun" });
    if (def.weapons.torp) M.slots.push({ id: "torp", key: "4", name: "TORPEDOES", icon: "torp", kind: "torp" });
    if (def.weapons.asm.length) M.slots.push({ id: "asm", key: "5", name: "MISSILES", icon: "missile", kind: "asm" });
    M.slots.push({ id: "repair", key: "6", name: "REPAIR KIT", icon: "wrench", kind: "use", use: true });
    M.slots.push({ id: "pump", key: "7", name: "WATER PUMP", icon: "pump", kind: "use", use: true });
    M.grp = M.slots.some((q) => !q.use && q.id === keep) ? keep : M.slots.find((q) => !q.use).id;
    M.rGun = M.groupRange.main || M.groupRange.sec || 800;
  }
  function buildShipsVis() {
    for (const r of M.roster.values()) M.ships.set(r.idx, buildShipVis(r));
    M.myVis = M.ships.get(M.myIdx) || null;
  }
  function buildShipVis(r) {
    {
      const def = shipVariant(SHIPS[r.ship] || SHIPS.usa_clemson, r.ar);
      let root;
      try { root = buildShipModel(def); } catch (e) { console.warn("[naval] model failed", def.id, e); root = new THREE.Group(); root.userData = { turrets: [], muzzles: [], recoil: [], funnels: [], radars: [], teamMats: [] }; }
      if (r.sk) applyShipSkin(root, def, r.sk);
      tintTeam(root, r.team);
      root.visible = false; M.scene.add(root);
      const v = {
        idx: r.idx, name: r.name, team: r.team, bot: !!r.bot, def, root, body: root.children[0], wakeSt: {}, leaks: [], el: def.mounts.map(() => 0), fp: 0, fr: 0, fs: 0, fpT: 0, frT: 0, fsT: 0, pbN: 0, raimY: 0, ud: root.userData, mhp: r.mhp || def.maxHp,
        x: 0, z: 0, hdg: 0, sx: 0, sz: 0, shdg: 0, su: 0, sr: 0, hp: r.mhp || def.maxHp, flags: 0, alive: false, seen: false, snapAt: 0, aimX: 0, aimZ: 0, raimX: 0, raimZ: 0,
        thr: 0, rud: 0, roll: 0, sinkT: -1, sinkSign: 1, yaw: def.mounts.map((m) => m.center), tyaw: torpRest(def), tyawT: null, rc: def.mounts.map(() => 0), smokeAcc: 0, fireAcc: 0, u: 0, r: 0, shotAt: 0
      };
      // the highest point of this hull (masthead / radar / funnel top) above the waterline, measured on the real model: the camera seat is placed just above it
      v.top = def.freeboard + def.length * 0.085;
      try { root.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(root); if (Number.isFinite(bb.max.y) && bb.max.y > 1.5) v.top = bb.max.y; } catch (e) { /* the formula above stays */ }
      if (r.fl) addShipFlag(root, def, r.fl, v.top);                                     // the stern flag the owner picked (free cosmetic); added after the camera height was measured
      return v;
    }
  }
  // the server rebuilt a ship during the briefing (new payload / skin): swap the model, keep the state
  function onShipUpdate(msg) {
    const r = M.roster.get(msg.idx); if (!r) return;
    r.ship = msg.ship; r.ar = msg.ar || ""; r.sk = msg.sk || ""; r.fl = msg.fl || ""; r.mhp = msg.mhp || r.mhp;
    const old = M.ships.get(msg.idx), nv = buildShipVis(r);
    if (old) {
      for (const k of ["x", "z", "hdg", "sx", "sz", "shdg", "su", "sr", "hp", "flags", "alive", "seen", "seenFl", "snapAt", "aimX", "aimZ", "raimX", "raimZ", "u", "r"]) nv[k] = old[k];
      nv.mhp = r.mhp || nv.mhp;
      try { M.scene.remove(old.root); old.root.traverse && old.root.traverse((n) => { if (n.geometry && n.geometry.dispose) n.geometry.dispose(); }); } catch (e) { /* ignore */ }
    }
    M.ships.set(msg.idx, nv);
    if (msg.idx === M.myIdx) {
      M.myVis = nv; M.def = nv.def; M.shipId = nv.def.id;
      buildSlots(nv.def);
      try { hud.setShip(nv.def.name, 1, nv.def.maxHp); } catch (e) { /* cosmetic */ }
      try { brief.refreshShip(nv.def); } catch (e) { /* cosmetic */ }
    }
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
    M.torpMat = new THREE.MeshStandardMaterial({ color: 0x4b5864, roughness: 0.4, metalness: 0.6 });
    M.torpNoseGeo = new THREE.SphereGeometry(0.45, 10, 6); M.torpNoseMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5, metalness: 0.3 });
    M.misNoseGeo = new THREE.ConeGeometry(0.28, 1.4, 10); M.misNoseGeo.rotateX(Math.PI / 2); M.misNoseMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5, metalness: 0.3 });
    M.torpGeo = new THREE.CylinderGeometry(0.45, 0.45, 7, 8); M.torpGeo.rotateX(Math.PI / 2);
    M.misGeo = new THREE.CylinderGeometry(0.28, 0.32, 5.5, 8); M.misGeo.rotateX(Math.PI / 2);
    M.misMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, metalness: 0.3 });
  }

  // ------------------------------------------------------------------ snapshots ------------------------------------------------------------
  function onSnap(msg) {
    const now = performance.now();
    M.phase = msg.ph; M.cd = msg.cd; M.tm = msg.tm; M.pts = msg.pts; M.tk = msg.tk;
    try {
      const benched = !!(msg.me && msg.me.bn);                                   // missed the 10 s: the battle runs without this captain until he presses READY
      if (msg.ph === 1 || benched) {
        if (!brief.isOpen) brief.show(msg.cm != null ? msg.cm : (msg.cd || 0) * 1000, benched);
        brief.sync(msg.cm, msg.bw, msg.ry, benched);
      } else if (brief.isOpen) { brief.hide(); lockPointer(false); }               // the fleets sail: now the mouse is captured
    } catch (e) { /* cosmetic */ }
    if (msg.sp) for (let i = 0; i < msg.sp.length; i++) M.spotState[i] = { v: msg.sp[i][0], owner: msg.sp[i][1] };
    for (const row of msg.s || []) {
      const v = M.ships.get(row[0]); if (!v) continue;
      const alive = (row[7] & 1) !== 0;
      if (!v.seen || (alive && !v.alive)) {                  // first sight / respawn: appear at the snapshot position
        v.x = v.sx = row[1]; v.z = v.sz = row[2]; v.hdg = v.shdg = row[3]; v.raimX = row[8]; v.raimZ = row[9]; v.sinkT = -1; v.roll = 0; v.u = 0; v.r = 0; v.fp = v.fr = v.fs = 0; v.leaks.length = 0; v.pbN = 0;
        for (let i = 0; i < v.def.mounts.length; i++) v.yaw[i] = v.def.mounts[i].center;
        v.tyaw = torpRest(v.def);
      }
      if (v.alive && !alive && !(row[7] & 16)) beginSink(v);
      v.seen = true; v.alive = alive; v.snapAt = now;
      v.sx = row[1]; v.sz = row[2]; v.shdg = row[3]; v.su = row[4]; v.sr = row[5]; v.hp = row[6]; v.flags = row[7]; v.aimX = row[8]; v.aimZ = row[9]; v.thr = row[10]; v.rud = row[11]; v.fpT = row[12] || 0; v.frT = row[13] || 0; v.fsT = row[14] || 0; v.tyawT = Array.isArray(row[15]) ? row[15] : null;
      if (!v.seenFl) { v.seenFl = true; v.fp = v.fpT; v.fr = v.frT; v.fs = v.fsT; }
      if (v.idx === M.myIdx) { M.myRow = row; if (alive) M.hadAlive = true; }
    }
    // ships that were not in this snapshot are out of the team's spotting (eyes + radars): they disappear until somebody sees them again
    { const inSnap = new Set(); for (const row of msg.s || []) inSnap.add(row[0]);
      for (const v of M.ships.values()) if (v.seen && v.idx !== M.myIdx && !inSnap.has(v.idx) && now - v.snapAt > 900) { v.seen = false; v.seenFl = false; if (v.root) v.root.visible = false; } }
    if (msg.me) M.me = msg.me;
    // missile positions from the snapshot (correct the local extrapolation)
    if (msg.mis) {
      const seen = new Set();
      for (const row of msg.mis) { seen.add(row[0]); const m = M.missiles.get(row[0]); if (m) { m.sx = row[1]; m.sz = row[2]; m.sh = row[3]; if (row[4] != null) m.sy = row[4]; m.seek = row[5] || 0; m.snapAt = now; m.miss = 0; } }
      for (const m of M.missiles.values()) if (!seen.has(m.id) && now - m.born > 600) { if (++m.miss > 2) removeMissile(m); }
    }
    // guided torpedoes: the server steers them, the snapshot corrects the local extrapolation (like the missiles)
    if (msg.tor) {
      for (const row of msg.tor) {
        const t = M.torps.get(row[0]); if (!t) continue;
        t.sx = row[1]; t.sz = row[2]; t.sh = row[3]; t.lock = row[4] || 0; t.tgt = row[5] == null ? -1 : row[5]; t.snapAt = now; t.miss = 0;
        if (!t.friendly && t.lock === 1 && t.tgt === M.myIdx && now - (M.lastTorpAlert || 0) > 3500) {
          M.lastTorpAlert = now; M.msgUntil = now + 3000; hud.setMsg("TORPEDO HOMING ON YOU!", "Turn hard / stop the engines — it is listening", "#fb7185");
          try { SFX.play("hit_self"); } catch (err) { /* ignore */ }
        }
      }
    }
    if (msg.sh) onShots(msg.sh);
    if (msg.ev) for (const e of msg.ev) onEvent(e);
  }
  function beginSink(v) { if (v.sinkT >= 0) return; v.sinkT = 0; v.sinkSign = Math.abs(v.fr) > 0.08 ? Math.sign(v.fr) : (Math.random() < 0.5 ? -1 : 1); }

  // ------------------------------------------------------------------ events / fx ------------------------------------------------------------
  const rr = (a) => (Math.random() - 0.5) * a;
  function addShake(a) { M.shake = Math.min(1, M.shake + a); }
  function onShots(list) {
    const now = performance.now();
    for (const e of list) {
      const [id, cal, x, y, z, vx, vy, vz, owner, ap] = e;
      if (M.shells.size >= MAX_SHELLS && owner === M.myIdx) { for (const [k, q] of M.shells) if (q.owner !== M.myIdx) { removeShell(q); break; } }      // your own shots are never dropped
      if (M.shells.size < MAX_SHELLS) {
        const mesh = new THREE.Mesh(M.shellGeo, cal >= 57 ? (ap ? M.shellMats.ap : M.shellMats.he) : M.shellMats.small);
        mesh.position.set(x, y, z);
        mesh.userData.len = clamp(cal * 0.045, 1.6, 9);
        M.scene.add(mesh);
        M.shells.set(id, { id, cal, ap: !!ap, k: dragK(cal), x, y, z, vx, vy, vz, owner, mesh, age: 0, fxD: 0 });
      }
      // muzzle blast / recoil / sound on the firing ship's nearest mount
      const v = M.ships.get(owner);
      if (v) {
        let best = -1, bd = 1e9;
        for (let i = 0; i < v.def.mounts.length; i++) {
          const m = v.def.mounts[i];
          const mx = v.x + Math.sin(v.hdg) * m.z + Math.cos(v.hdg) * m.x, mz = v.z + Math.cos(v.hdg) * m.z - Math.sin(v.hdg) * m.x;
          const d = Math.hypot(mx - x, mz - z) + Math.abs(m.cal - cal) * 0.4; if (d < bd) { bd = d; best = i; }
        }
        if (best >= 0) v.rc[best] = 1;
        if (now - (M.lastShotSfx.get(owner) || 0) > (cal >= 57 ? 90 : 160)) {
          M.lastShotSfx.set(owner, now);
          try { SFX.playAt(cal >= 76 ? "cannon" : "mg", x, y, z, cal >= 76 ? clamp(0.28 + cal / 190, 0.3, 1) : clamp(0.45 + cal / 110, 0.5, 0.85)); } catch (err) { /* ignore */ }
          const f = Math.hypot(vx, vy, vz) || 1;
          if (Math.hypot(x - M.camPos.x, z - M.camPos.z) < 6500) M.fx.muzzle(x, y, z, vx / f, vy / f, vz / f, cal);
        }
        if (owner === M.myIdx && cal >= 76) addShake(clamp(cal / 600, 0.05, 0.3));
      }
    }
  }
  function removeShell(s) { if (s.mesh) M.scene.remove(s.mesh); M.shells.delete(s.id); }
  function removeMissile(m) { if (m.mesh) { M.scene.remove(m.mesh); } M.missiles.delete(m.id); }
  function removeTorp(t) { if (t.mesh) M.scene.remove(t.mesh); M.torps.delete(t.id); }

  function onEvent(e) {
    const fx = M.fx;
    switch (e[0]) {
      case "ht": {
        const [, x, y, z, kind, cal, tIdx, sid] = e;
        const s = M.shells.get(sid); const ownerIdx = s ? s.owner : -2; if (s) removeShell(s);
        if (kind === 0) { fx.splash(x, z, cal); if (cal >= 100) { try { SFX.playAt("explode", x, y, z, 0.3); } catch (err) { /* ignore */ } } }
        else if (kind === 5) { fx.hit(x, y, z, cal); fx.puff(x, y + 1, z, 0, 4, 0, 2, 0x6b5b45, 2.4, 3, 0, 0.6, 0.3); }
        else if (kind === 3) { fx.hit(x, y, z, 25); try { SFX.playAt("mg", x, y, z, 0.35); } catch (err) { /* ignore */ } }
        else if (kind === 6) { fx.hit(x, y, z, Math.min(cal, 60)); try { SFX.playAt("mg", x, y, z, 0.5); } catch (err) { /* ignore */ } }   // ricochet: sparks only
        else {
          if (cal >= 100 || kind === 4) { if (M.exFrame < 5) { M.exFrame++; fx.explosion(x, y, z, clamp(cal / 130, 0.7, 1.7)); } fx.hit(x, y, z, cal); try { SFX.playAt("explode", x, y, z, clamp(cal / 160, 0.3, 0.95)); } catch (err) { /* ignore */ } }
          else { fx.hit(x, y, z, cal); if (cal >= 57) { try { SFX.playAt("explode", x, y, z, 0.4); } catch (err) { /* ignore */ } } }
          if (tIdx === M.myIdx) { addShake(clamp(cal / 200, 0.08, 0.5)); M.dmgFlash = Math.min(1, M.dmgFlash + clamp(cal / 200, 0.1, 0.5)); try { SFX.play("hit_self"); } catch (err) { /* ignore */ } }
          if (ownerIdx === M.myIdx) { hud.hitMarker(); try { SFX.play("hit_confirm"); } catch (err) { /* ignore */ } }
        }
        break;
      }
      case "tp": {
        const [, id, x, z, a, v, range, owner, tcode, gcode, trail] = e;
        const ov = M.ships.get(owner);
        const friendly = tcode ? ((tcode === 1) === (M.team === "blue")) : !!(ov && ov.team === M.team);
        const g = new THREE.Group();
        g.add(new THREE.Mesh(M.torpGeo, M.torpMat));
        const nose = new THREE.Mesh(M.torpNoseGeo, M.torpNoseMat); nose.position.z = 3.5; g.add(nose);
        const mk = fx.torpedoMarker(friendly); mk.position.set(0, 9, 0); g.add(mk);                  // inverted triangle above the water: red = enemy, green = ally
        const dx = Math.sin(a), dz = Math.cos(a);
        g.rotation.y = a; g.position.set(x, M.waterY - 0.55, z); M.scene.add(g);
        const guided = !!gcode;
        M.torps.set(id, { id, x, z, dx, dz, v, range, dist: 0, owner, mesh: g, friendly, fxD: 0, mk, gcode: gcode || 0, guided, trail: trail == null ? 0.85 : trail, sx: x, sz: z, sh: a, snapAt: performance.now(), miss: 0, lock: 0, tgt: -1, born: performance.now() });
        fx.splash(x + dx * 6, z + dz * 6, 60);
        try { SFX.playAt("missile_launch", x, M.waterY + 2, z, 0.55); } catch (err) { /* ignore */ }
        break;
      }
      case "td": { const t = M.torps.get(e[1]); if (t) removeTorp(t); break; }
      case "tx": {
        const [, x, y, z, dmg, sIdx] = e;
        fx.waterColumn(x, z, true); fx.explosion(x, y + 3, z, 1.6);
        try { SFX.playAt("explode", x, y, z, 1); } catch (err) { /* ignore */ }
        if (sIdx === M.myIdx) { addShake(0.8); M.dmgFlash = 1; }
        break;
      }
      case "ex": fx.waterColumn(e[1], e[3], false); try { SFX.playAt("explode", e[1], e[2], e[3], 0.6); } catch (err) { /* ignore */ } break;
      case "ms": {
        const [, id, x, z, hdg, v, owner, tgt, mtype] = e;
        const g = new THREE.Group();
        g.add(new THREE.Mesh(M.misGeo, M.misMat));
        const nose = new THREE.Mesh(M.misNoseGeo, M.misNoseMat); nose.position.z = 3.1; g.add(nose);
        fx.missilePlume(g, 0.75);
        g.position.set(x, M.waterY + 16, z); g.rotation.y = hdg; M.scene.add(g);
        M.missiles.set(id, { id, x, z, y: M.waterY + 16, sy: 16, mtype, hdg, v, owner, tgt, mesh: g, sx: x, sz: z, sh: hdg, warned: false, born: performance.now(), snapAt: performance.now(), miss: 0, fxD: 0 });
        fx.missileLaunch(x, M.waterY + 15, z, hdg);
        try { SFX.playAt("missile_launch", x, M.waterY + 16, z, 0.9); } catch (err) { /* ignore */ }
        break;
      }
      case "mx": { const m = M.missiles.get(e[1]); if (m) { fx.explosion(m.x, m.y, m.z, 0.7); try { SFX.playAt("explode", m.x, m.y, m.z, 0.5); } catch (err) { /* ignore */ } removeMissile(m); } break; }
      case "mh": {
        const [, x, y, z, dmg, tIdx, ownerIdx] = e;
        if (ownerIdx === M.myIdx) { hud.hitMarker(380); try { SFX.play("hit_confirm"); } catch (err) { /* ignore */ } }       // your missile struck: a longer hitmark (the missile lands seconds after the click)
        fx.explosion(x, y, z, 2.1); fx.hit(x, y, z, 200); try { SFX.playAt("explode", x, y, z, 1); } catch (err) { /* ignore */ }
        for (const m of Array.from(M.missiles.values())) if (Math.hypot(m.x - x, m.z - z) < 120) removeMissile(m);
        if (tIdx === M.myIdx) { addShake(0.9); M.dmgFlash = 1; }
        break;
      }
      case "kl": {
        const [, vIdx, aIdx, kind, x, z, len] = e;
        const v = M.ships.get(vIdx); if (v) beginSink(v);
        for (let i = 0; i < 3; i++) fx.explosion(x + rr(len * 0.5), M.waterY + 4 + Math.random() * 6, z + rr(len * 0.5), 1.7);
        try { SFX.playAt("explode", x, M.waterY + 5, z, 1); } catch (err) { /* ignore */ }
        if (aIdx === M.myIdx) { try { SFX.play("kill"); } catch (err) { /* ignore */ } }
        if (vIdx === M.myIdx) addShake(0.9);
        break;
      }
      case "hl": {                                              // a hole in the hull: [ "hl", ship, localX (port +), localZ (bow +), height above the waterline, size ]
        const v = M.ships.get(e[1]); if (!v) break;
        v.leaks.push({ lx: e[2], lz: e[3], y: Math.max(0.2, e[4] || 0.5), size: e[5] || 1, t: 0 });
        if (v.leaks.length > 14) v.leaks.shift();
        if (v.idx === M.myIdx) { addShake(0.12); }
        break;
      }
      case "mb": {                                              // a weapon / sensor module was destroyed: [ "mb", ship, kind, localX (port +), localZ (bow +), height ]
        const v = M.ships.get(e[1]); if (!v) break;
        const sh = Math.sin(v.hdg), ch = Math.cos(v.hdg), lx = e[3], lz = e[4];
        const x = v.x + sh * lz + ch * lx, z = v.z + ch * lz - sh * lx, y = M.waterY + Math.max(1.5, e[5] || 4);
        fx.explosion(x, y, z, e[2] === 5 ? 0.7 : 1.1); fx.hit(x, y, z, 90);
        try { SFX.playAt("explode", x, y, z, 0.7); } catch (err) { /* ignore */ }
        if (v.idx === M.myIdx) addShake(0.3);
        break;
      }
      case "pb": {                                              // a propeller was destroyed
        const v = M.ships.get(e[1]); if (!v) break;
        v.pbN++;
        const sh = Math.sin(v.hdg), ch = Math.cos(v.hdg), sz = -v.def.length * 0.46;
        fx.hit(v.x + sh * sz, M.waterY + 0.8, v.z + ch * sz, 60); fx.waterColumn(v.x + sh * sz, v.z + ch * sz, false);
        if (v.idx === M.myIdx) { M.msgUntil = performance.now() + 4500; hud.setMsg("PROPELLER DESTROYED", "Use a repair kit [6] — the ship is slowing down", "#fbbf24"); }
        break;
      }
      case "fd": {                                              // the ship is about to founder
        if (e[1] === M.myIdx) { M.msgUntil = performance.now() + 7000; hud.setMsg("DECK NEARLY AWASH!", "Pump [7] and repair kit [6] — now!", "#fb7185"); }
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------------ input ----------------------------------------------------------------
  const isLive = () => M && !M.ended;
  const isGunGrp = (g) => g === "main" || g === "sec" || g === "aa";
  function stepThrottle(d) {
    if (!isLive()) return;
    const ni = clamp(M.thrIdx + d, 0, M.steps.length - 1);
    if (ni !== M.thrIdx) { M.thrIdx = ni; sendInput(true); }
  }
  function selectGroup(id) {
    if (!isLive() || !M.slots.some((s) => s.id === id && !s.use)) return;
    if (M.grp !== id) { M.grp = id; M.fire1 = false; M.asmHold = false; sendInput(true); }
  }
  function useModule(id) { if (isLive()) send({ type: "nv_use", item: id }); }
  function fireSelected() {                                                 // torpedoes / missiles: one launch per click; guns fire while the button is held
    if (M.grp === "torp") send({ type: "nv_torp", ax: Math.round(M.aimX), az: Math.round(M.aimZ) });
    else if (M.grp === "asm") { sendMissile(); M.asmHold = true; M.asmNext = performance.now() + 520; }     // hold the button / key: missiles keep leaving, one after another
    else { M.fire1 = true; M.fireOffAt = 0; M.fireSeq = ((M.fireSeq | 0) + 1) & 0xffff; sendInput(true); }     // a click is sent AT ONCE (and counted: a very short click still makes the server fire)
  }
  // releasing the trigger: keep the request alive a few frames so a quick tap is never shorter than one network update
  function sendMissile() { send({ type: "nv_missile", ax: Math.round(M.aimX), az: Math.round(M.aimZ), lock: M.lockIdx }); }
  function releaseFire() { if (M) { M.asmHold = false; if (M.fire1) M.fireOffAt = performance.now() + 110; } }
  function cycleAmmo() {
    const g = M.grp;
    const l = M.me && M.me.am && M.me.am[g];
    if (!(g === "main" || g === "sec") || !l || l[0].length < 2) { toast(g === "main" || g === "sec" ? "Only one ammunition type available (unlock more in the shipyard PAYLOAD)." : "This group has no ammunition choice.", "#94a3b8"); return; }
    send({ type: "nv_ammo", group: g });
  }
  function onKeyDown(e) {
    if (!isLive()) return;
    const k = e.code;
    if (k === "Escape") {
      const nowT = performance.now();
      if (!hud.isPauseOpen()) { hud.showPause(true); M.pauseAt = nowT; M.fire1 = M.sniperMouse = M.zoomTog = false; try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
      else if (nowT - (M.pauseAt || 0) > 300) { hud.showPause(false); lockPointer(true); }
      return;
    }
    if (hud.isPauseOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    engine.resume();
    const dm = /^(?:Digit|Numpad)([1-7])$/.exec(k);
    if (dm) {
      if (!e.repeat) { const s = M.slots.find((q) => q.key === dm[1]); if (s) { if (s.use) useModule(s.id); else selectGroup(s.id); } }
      e.preventDefault(); return;
    }
    switch (k) {
      case "KeyW": if (!e.repeat) stepThrottle(1); break;
      case "KeyS": if (!e.repeat) stepThrottle(-1); break;
      case "KeyX": M.thrIdx = M.zeroIdx; sendInput(true); break;
      case "KeyA": M.keyA = true; break;
      case "KeyD": M.keyD = true; break;
      case "KeyQ": if (!e.repeat) stepRudder(1); break;                    // rudder stage towards PORT (3 stages), no need to hold
      case "KeyE": if (!e.repeat) stepRudder(-1); break;                   // ... towards STARBOARD
      case "KeyC": if (!e.repeat) { M.rudStage = 0; sendInput(true); } break;   // rudder amidships
      case "KeyV": if (!e.repeat) cycleAmmo(); break;
      case "KeyT": if (!e.repeat) selectGroup("torp"); break;
      case "KeyR": if (!e.repeat) reloadBattery(); break;                 // reload the selected battery (belts / drums)
      case "KeyG": if (!e.repeat) selectGroup("asm"); break;               // guided missiles (was R)
      case "KeyF": if (!e.repeat) send({ type: "nv_resupply" }); break;
      case "KeyH": if (!e.repeat) hud.toggleHelp(); break;
      case "ShiftLeft": case "ShiftRight": if (zoomIsToggle()) { if (!e.repeat) M.zoomTog = !M.zoomTog; } else M.sniperKey = true; break;
      case "Space": if (!e.repeat) fireSelected(); break;
      default: return;
    }
    e.preventDefault();
  }
  function reloadBattery() { if (M && isLive() && isGunGrp(M.grp)) send({ type: "nv_reload", g: M.grp }); else if (M) toast("Only gun batteries can be reloaded by hand.", "#94a3b8"); }
  function onKeyUp(e) {
    if (!M) return;
    switch (e.code) {
      case "KeyA": M.keyA = false; break;
      case "KeyD": M.keyD = false; break;
      case "ShiftLeft": case "ShiftRight": M.sniperKey = false; break;
      case "Space": releaseFire(); break;
      default: break;
    }
  }
  // zoom mode (Settings > Controls): "toggle" (default) = press once to zoom, press again to leave; "hold" = zoomed only while the button is down
  function zoomIsToggle() { try { const o = JSON.parse(localStorage.getItem("ha_options_v1") || "null"); return !o || o.zoomMode !== "hold"; } catch (err) { return true; } }
  function onMouseDown(e) {
    if (!isLive() || hud.isPauseOpen() || e.target !== canvas) return;
    engine.resume();
    try { SFX.unlock && SFX.unlock(); } catch (err) { /* ignore */ }
    if (document.pointerLockElement !== canvas) {
      const failedBefore = noLock;
      lockPointer(true);
      if (!failedBefore) return;                                                                // the click that captures the mouse never fires
    }
    if (e.button === 0) fireSelected(); else if (e.button === 2) { if (zoomIsToggle()) M.zoomTog = !M.zoomTog; else M.sniperMouse = true; }
    e.preventDefault();
  }
  function onMouseUp(e) { if (!M) return; if (e.button === 0) releaseFire(); else if (e.button === 2) M.sniperMouse = false; }
  function onMouseMove(e) {
    if (!isLive() || hud.isPauseOpen()) return;
    if (document.pointerLockElement !== canvas && !noLock) return;
    const dx = e.movementX || 0, dy = e.movementY || 0;
    const zoom = M.cam ? clamp((M.cam.fov || 66) / 66, 0.3, 1) : 1;
    M.camYaw -= dx * 0.0022 * zoom;
    M.camPitch = clamp(M.camPitch - dy * 0.0020 * zoom, -0.55, 1.35);                           // FREE AIM: the mouse also looks up (sky / aircraft) and down (water close to the ship)
  }
  function onWheel(e) {
    if (!isLive() || hud.isPauseOpen()) return;
    M.camDist = clamp(M.camDist * (1 + Math.sign(e.deltaY) * 0.09), M.camDistMin, M.camDistMax);
  }
  window.addEventListener("keydown", onKeyDown); window.addEventListener("keyup", onKeyUp);
  window.addEventListener("mousedown", onMouseDown); window.addEventListener("mouseup", onMouseUp); window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("contextmenu", (e) => { if (isLive() && e.target === canvas) e.preventDefault(); });
  window.addEventListener("blur", () => { if (M) { M.keyA = M.keyD = M.fire1 = M.sniperMouse = M.sniperKey = false; } });

  const RUD_STAGES = 3;
  function stepRudder(d) { M.rudStage = clamp(M.rudStage + d, -RUD_STAGES, RUD_STAGES); sendInput(true); }
  // A / D (held) = full rudder for as long as they are down; otherwise the rudder follows the stage set with Q / E (1/3, 2/3, full)
  function currentRudder() { const held = (M.keyA ? 1 : 0) - (M.keyD ? 1 : 0); return held || M.rudStage / RUD_STAGES; }
  function sendInput(force) {
    const now = performance.now();
    if (!force && now - M.lastSend < 50) return;
    M.lastSend = now;
    const thr = M.steps[M.thrIdx].v;
    sendLossy({ type: "nv_in", thr, rud: currentRudder(), ax: Math.round(M.aimX), ay: Math.round(M.aimY * 10) / 10, az: Math.round(M.aimZ), sk: !!M.aimSky, g: M.grp, f: !!(M.fire1 && isGunGrp(M.grp)), fq: M.fireSeq | 0, b1: false, b2: false });
  }

  // ------------------------------------------------------------------ per-frame: ships ----------------------------------------------------------
  function elevFor(m, R, dh) {
    const st = m.stats;
    if (!m._tab) m._tab = elevTable(st.muzzleV, st.k, st.range, st.elMin, st.elMax);
    return clamp(elevFromTable(m._tab, R, dh), st.elMin, st.elMax);
  }
  function updateShip(v, dt, now) {
    if (!v.seen) return;
    const mine = v.idx === M.myIdx;
    const def = v.def;
    // dead-reckoning from the latest snapshot + smoothing (ships are slow: this feels instant and never jitters)
    const age = clamp((now - v.snapAt) / 1000, 0, 0.3);
    const eh = v.shdg + v.sr * age;
    const ex = v.sx + Math.sin(v.shdg) * v.su * age, ez = v.sz + Math.cos(v.shdg) * v.su * age;
    if (Math.hypot(ex - v.x, ez - v.z) > 220) { v.x = ex; v.z = ez; v.hdg = eh; }
    const k = 1 - Math.exp(-dt * 12);
    v.x += (ex - v.x) * k; v.z += (ez - v.z) * k; v.hdg += wrapPi(eh - v.hdg) * k;
    v.u += (v.su - v.u) * k; v.r += (v.sr - v.r) * k;
    // flooding attitude (server physics: more water forward = bow down, more on one side = list) — smoothed
    const kf = clamp(dt * 3, 0, 1);
    v.fp += (v.fpT - v.fp) * kf; v.fr += (v.frT - v.fr) * kf; v.fs += (v.fsT - v.fs) * kf;
    // aim of the ship's guns: the local sight for the player, the snapshot for everybody else
    if (mine && v.alive) { v.raimX = M.aimX; v.raimY = M.aimY; v.raimZ = M.aimZ; }
    else { v.raimX += (v.aimX - v.raimX) * clamp(dt * 12, 0, 1); v.raimZ += (v.aimZ - v.raimZ) * clamp(dt * 12, 0, 1); v.raimY = M.waterY + 3; }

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
    if (!vis) { if (mine) hideTorpLines(); return; }

    // attitude
    const sp = clamp(Math.abs(v.u) / def.maxSpeed, 0, 1);
    v.roll += (clamp(v.r * Math.abs(v.u) * (def.cls === "pt" ? 0.020 : 0.010), -0.35, 0.35) - v.roll) * clamp(dt * 2.5, 0, 1);
    const t = M.t + v.idx * 1.7;
    const bobY = Math.sin(t * 0.9) * (def.cls === "pt" ? 0.18 : 0.08) + Math.sin(t * 2.1) * 0.04 * sp;
    const p = v.sinkP;
    v.root.position.set(v.x, M.waterY + bobY - v.fs - p * p * (def.freeboard + def.draft + 8), v.z);
    v.root.rotation.y = v.hdg;
    if (v.body) {
      v.body.rotation.z = v.roll + v.fr + Math.sin(t * 0.7) * 0.012 + v.sinkSign * p * 0.6;
      v.body.rotation.x = Math.sin(t * 0.55 + 1.2) * 0.010 - sp * 0.012 + v.fp - p * 0.28;
    }
    const sh = Math.sin(v.hdg), ch = Math.cos(v.hdg);
    const camD = Math.hypot(v.x - M.camPos.x, v.z - M.camPos.z);
    if (p < 0.5) M.fx.shipWake(v.wakeSt, dt, { x: v.x, z: v.z, hdg: v.hdg, u: v.u, L: def.length, B: def.beam, sp, camD });

    // turrets: the SELECTED group of the player tracks the free-aim point (azimuth + ballistic elevation); everything else rests on its centre line
    const ud = v.ud;
    for (let i = 0; i < def.mounts.length; i++) {
      const tr = ud.turrets && ud.turrets[i]; if (!tr) continue;
      const m = def.mounts[i], st = m.stats;
      if (v.alive) {
        const ctl = mine ? m.group === M.grp : true;
        const mx = v.x + sh * m.z + ch * m.x, mz = v.z + ch * m.z - sh * m.x;
        let desired = m.center, elT = 0;
        if (ctl) {
          const theta = Math.atan2(v.raimX - mx, v.raimZ - mz), rel = wrapPi(theta - v.hdg), off = wrapPi(rel - m.center);
          desired = wrapPi(m.center + clamp(off, -m.half, m.half));
          const R = Math.hypot(v.raimX - mx, v.raimZ - mz), dh = v.raimY - (M.waterY + m.y);
          elT = mine && M.aimSky ? clamp(Math.atan2(dh, Math.max(R, 1)), st.elMin, st.elMax) : elevFor(m, R, dh);
          if (!mine && m.group === "aa") elT = 0.35;
        }
        const rate = st.traverse * Math.PI / 180 * dt;
        v.yaw[i] = wrapPi(v.yaw[i] + clamp(wrapPi(desired - v.yaw[i]), -rate, rate));
        const er = st.elevRate * dt;
        v.el[i] += clamp(elT - v.el[i], -er, er);
      }
      tr.rotation.y = v.yaw[i];
      const trun = ud.elev && ud.elev[i]; if (trun) trun.rotation.x = -v.el[i];
      if (v.rc[i] > 0) { v.rc[i] = Math.max(0, v.rc[i] - dt * (m.cal >= 100 ? 2.2 : 9)); const rec = ud.recoil && ud.recoil[i]; if (rec) { if (rec._bz === undefined) rec._bz = rec.position.z; rec.position.z = rec._bz - (m.cal >= 100 ? 0.45 : 0.15) * v.rc[i]; } }
    }
    // torpedo tubes: trainable mounts turn to the yaw the server reports (they really have to line up before they launch); fixed PT racks keep their outboard angle
    if (ud.torps && ud.torps.length) {
      const kt = 1 - Math.exp(-dt * 9);
      for (let j = 0; j < ud.torps.length; j++) {
        const tp = ud.torps[j]; if (!tp || !tp.pivot || tp.fixed) continue;
        const tg = v.tyawT && v.tyawT[j] != null ? v.tyawT[j] : v.tyaw[j];
        v.tyaw[j] = wrapPi(v.tyaw[j] + wrapPi(tg - v.tyaw[j]) * kt);
        tp.pivot.rotation.y = v.tyaw[j];
      }
    }
    if (mine) updateTorpLines(v, sh, ch);
    if (ud.radars) for (const r of ud.radars) { if (r && r.rotation) r.rotation.y += dt * 2.6; }

    // funnel smoke / fire / leaks (the aircraft particle pipeline)
    const hpf = clamp(v.hp / v.mhp, 0, 1);
    const sinking = v.sinkT >= 0;
    const lodSmoke = camD < 3800 && M.fx.smoke.free.length > 300, lodFire = camD < 2600 && M.fx.fire.free.length > 150;
    v.smokeAcc += lodSmoke ? dt * (sp > 0.04 || sinking ? (1.6 + 4.2 * sp) : 0.5) : 0;
    while (v.smokeAcc >= 1) {
      v.smokeAcc -= 1;
      if (ud.funnels && ud.funnels.length) {
        const f = ud.funnels[(Math.random() * ud.funnels.length) | 0];
        const wx = v.x + sh * f.z + ch * f.x, wz = v.z + ch * f.z - sh * f.x;
        M.fx.funnel(wx, M.waterY + f.y, wz, -sh * v.u * 0.06 + rr(1.2), -ch * v.u * 0.06 + rr(1.2), clamp(0.55 + def.beam * 0.045, 0.6, 2.2), hpf < 0.5 || sinking);
      }
    }
    if ((hpf < 0.55 || sinking) && lodFire) {
      v.fireAcc += dt * (sinking ? 9 : (0.55 - hpf) * 18);
      while (v.fireAcc >= 1) {
        v.fireAcc -= 1;
        const lz = (Math.random() - 0.5) * def.length * 0.7, lx = (Math.random() - 0.5) * def.beam * 0.5;
        const wx = v.x + sh * lz + ch * lx, wz = v.z + ch * lz - sh * lx, wy = M.waterY + def.freeboard + 2 - v.sinkP * 8;
        M.fx.burn(wx, wy, wz, clamp(0.8 + def.beam * 0.06, 1, 2.6), { x: -sh * v.u, z: -ch * v.u });
      }
    }
    if (v.leaks.length && camD < 2200) {
      if (mine && M.me && M.me.fl && M.me.fl.h && M.me.fl.h.every((n) => n === 0)) v.leaks.length = 0;
      for (let q = v.leaks.length - 1; q >= 0; q--) {
        const L = v.leaks[q]; L.t += dt;
        if (!mine && L.t > 40) { v.leaks.splice(q, 1); continue; }
        L.acc = (L.acc || 0) + dt * (7 + 6 * clamp(L.size, 0.3, 3));
        while (L.acc >= 1) { L.acc -= 1; M.fx.leak(v.x + sh * L.lz + ch * L.lx, M.waterY + L.y, v.z + ch * L.lz - sh * L.lx, clamp(0.7 + L.size * 0.5, 0.7, 2.4)); }
      }
    }
  }

  // ------------------------------------------------------------------ per-frame: projectiles ------------------------------------------------------
  function updateProjectiles(dt, now) {
    for (const s of Array.from(M.shells.values())) {
      stepShell(s, dt, s.k); s.age += dt;
      if (s.age > 70 || s.y < M.waterY - 8) { removeShell(s); continue; }
      const m = s.mesh; m.position.set(s.x, s.y, s.z); m.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      const d = Math.hypot(s.x - M.camPos.x, s.y - M.camPos.y, s.z - M.camPos.z);
      const thick = clamp(0.5 + d / 520, 0.6, 7);
      m.scale.set(thick * (s.cal >= 100 ? 1.5 : 1), thick * (s.cal >= 100 ? 1.5 : 1), m.userData.len * (1 + d / 900));
      M.fx.tracer(s, dt, d);
    }
    for (const t of Array.from(M.torps.values())) {
      t.x += t.dx * t.v * dt; t.z += t.dz * t.v * dt; t.dist += t.v * dt;
      if (t.dist > t.range + 60) { removeTorp(t); continue; }
      if (t.guided) {
        const age = (now - t.snapAt) / 1000, kk = clamp(dt * 8, 0, 1);
        if (age < 1.2) {
          const px = t.sx + Math.sin(t.sh) * t.v * age, pz = t.sz + Math.cos(t.sh) * t.v * age;
          t.x += (px - t.x) * kk; t.z += (pz - t.z) * kk;
          const cur = Math.atan2(t.dx, t.dz), na = cur + wrapPi(t.sh - cur) * kk; t.dx = Math.sin(na); t.dz = Math.cos(na);
        }
        t.mesh.rotation.y = Math.atan2(t.dx, t.dz);
      }
      t.mesh.position.set(t.x, M.waterY - 0.55, t.z);
      if (t.mk) {
        // the warning triangle (ally green / enemy red) is only a small hint: it shrinks and fades with the distance until it is gone. How far it can be seen
        // depends on the torpedo (a bright steam track shows from afar, a wakeless one only close) and on the radar installed on the player's ship.
        const ox = M.myVis ? M.myVis.x : M.camPos.x, oz = M.myVis ? M.myVis.z : M.camPos.z;
        const dd = Math.hypot(t.x - ox, t.z - oz), rr = (M.me && M.me.rr) || 0;
        const base = t.friendly ? 2600 : 900 + t.trail * 5200;
        const Rv = base * (1 + 0.8 * clamp(rr / 22000, 0, 1.2));
        const q = clamp(dd / Rv, 0, 1), sm = q * q * (3 - 2 * q), fadeQ = clamp((q - 0.3) / 0.7, 0, 1), a = 1 - fadeQ * fadeQ * (3 - 2 * fadeQ);
        if (dd >= Rv || a < 0.04) t.mk.visible = false;
        else {
          t.mk.visible = true;
          t.mk.material.opacity = a;
          const sc = 0.0125 - 0.0085 * sm; t.mk.scale.set(sc, sc, 1);
        }
      }
      M.fx.torpedoTrail(t, dt, t.dx, t.dz);
    }
    for (const m of Array.from(M.missiles.values())) {
      // local flight (the server steers it; we follow the snapshot positions)
      m.x += Math.sin(m.hdg) * m.v * dt; m.z += Math.cos(m.hdg) * m.v * dt;
      const kk = clamp(dt * 7, 0, 1);
      const age = (now - m.snapAt) / 1000;
      const px = m.sx + Math.sin(m.sh) * m.v * age, pz = m.sz + Math.cos(m.sh) * m.v * age;
      if (age < 0.8) { m.x += (px - m.x) * kk; m.z += (pz - m.z) * kk; m.hdg += wrapPi(m.sh - m.hdg) * kk; }
      const ty = M.waterY + (m.sy == null ? 16 : m.sy); m.y += (ty - m.y) * clamp(dt * 2.2, 0, 1);
      if (!m.warned && m.tgt === M.myIdx && M.myVis && Math.hypot(m.x - M.myVis.x, m.z - M.myVis.z) < 4200) {
        const ov = M.ships.get(m.owner);
        if (ov && ov.team !== M.team) { m.warned = true; M.msgUntil = now + 3000; hud.setMsg("MISSILE INBOUND!", m.mtype ? String(m.mtype).toUpperCase() + " — AA will engage it in the last 2 km" : "", "#fb7185"); }
      }
      m.mesh.position.set(m.x, m.y, m.z); m.mesh.rotation.y = m.hdg;
      M.fx.missileTrail(m, dt, m.x, m.y, m.z, Math.sin(m.hdg), Math.cos(m.hdg), m.v);
      if (now - m.born > 60000) removeMissile(m);
    }
  }

  // ------------------------------------------------------------------ per-frame: camera / FREE AIM -------------------------------------------
  // The crosshair is the centre of the screen. The camera ray through it is intersected with the ships, the terrain and the sea; when it hits nothing (sky)
  // the guns simply follow the ray's elevation. The server then solves azimuth + elevation of every gun of the selected group (drag, gravity, limits).
  function surfaceAt(x, z) {
    const f = M.mapField;
    if (f && f.water && M.gn) {
      const cs = (2 * HALF) / M.gn, i = Math.floor((x + HALF) / cs), j = Math.floor((z + HALF) / cs);
      if (i >= 0 && j >= 0 && i < M.gn && j < M.gn && !f.water[j * M.gn + i]) { try { return Math.max(M.waterY, sampleSurfaceHeight(x, z, M.mapId)); } catch (e) { return M.waterY; } }
    }
    return M.waterY;
  }
  const AIM = { x: 0, y: 0, z: 0, sky: false, kind: 0, ship: -1 };
  function computeAim(ox, oy, oz, dx, dy, dz) {
    const wy = M.waterY;
    let tEnd = 30000, kind = 0, shipIdx = -1, hx = 0, hy = 0, hz = 0;
    if (dy < -1e-4) { tEnd = Math.min(30000, (wy - oy) / dy); kind = 1; }
    if (M.hasLand) {
      let t = 25, prev = 0, found = -1;
      const lim = Math.min(tEnd, 26000);
      while (t < lim) {
        if (oy + dy * t < surfaceAt(ox + dx * t, oz + dz * t)) { found = t; break; }
        prev = t; t += clamp(t * 0.03, 18, 350);
      }
      if (found >= 0) {
        let a = prev, b = found;
        for (let i = 0; i < 9; i++) { const m = 0.5 * (a + b); if (oy + dy * m < surfaceAt(ox + dx * m, oz + dz * m)) b = m; else a = m; }
        tEnd = b; kind = 3;
      }
    }
    for (const v of M.ships.values()) {                                                       // oriented boxes of the other ships
      if (!v.seen || !v.alive || v.idx === M.myIdx || v.sinkT >= 0) continue;
      const sh = Math.sin(v.hdg), ch = Math.cos(v.hdg), d = v.def;
      const rx = ox - v.x, rz = oz - v.z;
      const lo = [(rx * ch - rz * sh), oy - wy, (rx * sh + rz * ch)], ld = [dx * ch - dz * sh, dy, dx * sh + dz * ch];
      const mn = [-d.beam * 0.42, -d.draft * 0.5, -d.length * 0.5], mx = [d.beam * 0.42, d.freeboard + d.length * 0.07, d.length * 0.5];
      const tol = clamp(Math.hypot(rx, rz) * 0.0012, 0, 28);                                   // sticky targeting: the box grows with distance (an angular tolerance)
      const bn = [mn[0] - tol, mn[1] - tol, mn[2] - tol], bx = [mx[0] + tol, mx[1] + tol, mx[2] + tol];
      let t0 = 0, t1 = tEnd, ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        if (Math.abs(ld[a]) < 1e-9) { if (lo[a] < bn[a] || lo[a] > bx[a]) ok = false; }
        else {
          let ta = (bn[a] - lo[a]) / ld[a], tb = (bx[a] - lo[a]) / ld[a]; if (ta > tb) { const q = ta; ta = tb; tb = q; }
          if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) ok = false;
        }
      }
      if (ok && t0 < tEnd) {
        tEnd = t0; kind = 2; shipIdx = v.idx;
        const px = clamp(lo[0] + ld[0] * t0, mn[0], mx[0]), py = clamp(lo[1] + ld[1] * t0, mn[1], mx[1]), pz = clamp(lo[2] + ld[2] * t0, mn[2], mx[2]);
        hx = v.x + px * ch + pz * sh; hz = v.z - px * sh + pz * ch; hy = wy + py;
      }
    }
    if (kind === 0) { AIM.x = ox + dx * 14000; AIM.y = oy + dy * 14000; AIM.z = oz + dz * 14000; AIM.sky = true; AIM.kind = 0; AIM.ship = -1; return AIM; }
    if (kind === 2) { AIM.x = hx; AIM.y = hy; AIM.z = hz; }
    else { AIM.x = ox + dx * tEnd; AIM.y = Math.max(wy, oy + dy * tEnd); AIM.z = oz + dz * tEnd; }
    AIM.sky = false; AIM.kind = kind; AIM.ship = shipIdx;
    return AIM;
  }
  function pickAaTarget(cx, cy, cz, dx, dy, dz, sky, fx, fz) {
    const reach = (M.groupRange.aa || 2500) * 1.3;
    let best = null, ba = 9;
    const test = (tx, ty, tz, name, air, idx) => {
      if (Math.hypot(tx - fx, tz - fz) > reach) return;
      const vx = tx - cx, vy = ty - cy, vz = tz - cz, vl = Math.hypot(vx, vy, vz) || 1;
      const ang = Math.acos(clamp((vx * dx + vy * dy + vz * dz) / vl, -1, 1));
      if (ang < ba) { ba = ang; best = { x: tx, y: ty, z: tz, name, air, idx, dist: Math.hypot(tx - fx, tz - fz) }; }
    };
    if (sky) for (const v of M.ships.values()) {
      if (!v.seen || !v.alive || v.idx === M.myIdx || v.team === M.team || v.sinkT >= 0) continue;
      test(v.x, M.waterY + v.def.freeboard + v.def.length * 0.03, v.z, v.name, false, v.idx);
    }
    if (M.air) for (const p of M.air) { if (p && p.alive && p.team !== M.team) test(p.x, p.y, p.z, p.name || "aircraft", true, -1); }
    return best;
  }
  // camera tuning: lift = liftMax * (1 - e^(-(d - liftFrom) / liftScale)): ~12 m at 1 km, 22 m at 2 km, 36 m at 4 km, 45 m at 8 km, 51 m at the horizon (was 4.9 / 11.7 / 24.7 / 49 / 70 m)
  const CAM = { seatAbove: 2.2, seatBack: 0.03, seatBackMax: 9, liftMax: 52, liftScale: 3200, liftFrom: 200, maxD: 16000, skyFade: 0.55, tau: 0.55, upRate: 16, downRate: 28 };
  function updateCamera(dt) {
    const me = M.myVis;
    const alive = me && me.alive;
    if (me && me.seen) { M.lastFocus.x = me.x; M.lastFocus.z = me.z; M.lastHdg = me.hdg; }
    const def = M.def;
    M.sniper += (((M.sniperKey || M.sniperMouse || M.zoomTog) ? 1 : 0) - M.sniper) * clamp(dt * 7, 0, 1);
    const sn = M.sniper;
    // ORBIT CAMERA, pivot BETWEEN the camera and the sight. The mouse turns the view; the camera swings round the (smoothed) ship position, so the
    // ship can be seen from every side, while the crosshair stays in the middle of the screen and is NOT tied to the ship.
    const fx = M.lastFocus.x, fz = M.lastFocus.z;
    const back = M.camDist;                                                                  // wheel: horizontal distance camera -> pivot
    const topY = (M.myVis && M.myVis.top) || (def.freeboard + def.length * 0.085);          // the highest point of the hull (measured on the model)
    const seatH = topY + CAM.seatAbove + clamp(back * CAM.seatBack, 0, CAM.seatBackMax) - sn * 1.5;     // the base height of the camera: a little above the highest point of the ship
    // position only: the pivot follows the ship with a small delay, so the camera moves smoothly (the view direction is never delayed)
    if (!M.piv || Math.hypot(fx - M.piv.x, fz - M.piv.z) > 260) M.piv = { x: fx, z: fz };
    const kp = 1 - Math.exp(-dt / 0.42);
    M.piv.x += (fx - M.piv.x) * kp; M.piv.z += (fz - M.piv.z) * kp;
    const cp = Math.cos(M.camPitch), spn = Math.sin(M.camPitch);
    const dxv = Math.sin(M.camYaw) * cp, dyv = spn, dzv = Math.cos(M.camYaw) * cp;
    const hx = Math.sin(M.camYaw), hz = Math.cos(M.camYaw);
    let cx = M.piv.x - hx * back, cz = M.piv.z - hz * back;
    let cy = M.waterY + seatH - spn * back * 0.6;                                              // looking up lowers the camera a little, looking down raises it: the ship stays in frame
    if (M.shake > 0.001) { cx += rr(5) * M.shake; cy += rr(2.5) * M.shake; cz += rr(5) * M.shake; M.shake *= Math.exp(-dt * 4.5); }
    cy = Math.max(cy, M.waterY + topY + 1.2);                                                 // never below the top of the ship, whatever the pitch
    // (camera position is stored after the dynamic lift below)
    // the sight: ray from the BASE camera along the view direction the mouse set (this is what the player is aiming at)
    const a = computeAim(cx, cy, cz, dxv, dyv, dzv);
    M.aimX = a.x; M.aimY = a.y; M.aimZ = a.z; M.aimSky = a.sky; M.aimKind = a.kind; M.aimShip = a.ship;
    M.aimR = Math.hypot(a.x - fx, a.z - fz);
    // AIR-DEFENCE AIM ASSIST (AA battery selected only): with the sight in the sky, the target NEAREST TO THE SIGHT (angle) is the selected one, wherever you aim, and the
    // range / elevation are those of that target. Aircraft (M.air, when a mode has them) are also picked when the sight is on the water.
    M.aaTgt = null;
    if (alive && M.grp === "aa") {
      const t = pickAaTarget(cx, cy, cz, dxv, dyv, dzv, a.sky, fx, fz);
      if (t) { M.aimX = t.x; M.aimY = t.y; M.aimZ = t.z; M.aimSky = false; M.aimKind = t.air ? 4 : 2; M.aimShip = t.air ? -1 : t.idx; M.aaTgt = t; M.aimR = Math.hypot(t.x - fx, t.z - fz); }
    }
    // DYNAMIC HEIGHT: the further the aim point, the higher the camera rides (a long shot is seen from above, the horizon opens up); the view direction is
    // then re-aimed at the very same point, so the crosshair keeps pointing exactly where the player is aiming. Smoothed, and no lift for the sky.
    // the point the crosshair hits counts wherever it is: a ship, the land, or the WATER SURFACE (the further out on the sea, the higher the camera). Aiming at the
    // horizon / the sky is "very far water" (full lift), which then fades out as the sight climbs into the sky.
    // The lift is a SATURATING curve of the distance (it climbs fast over the first kilometres and flattens out), the distance is capped (the horizon / sky counts as
    // CAM.maxD, so there is no jump when the sight crosses the horizon) and the camera moves at a limited speed: it never leaps.
    // SHIPS DO NOT COUNT: when the sight is on a ship the lift ignores the ship and uses the point where the same sight line meets the SEA (or the horizon), so
    // enemy ships coming closer / going away never move the camera. Water, land and the sky work as before. (The air-defence assist below does not touch the lift.)
    let aimD = Math.min(Math.hypot(a.x - cx, a.z - cz), CAM.maxD), skyK = 1, liftSky = a.sky;
    if (a.kind === 2 && !a.sky) {
      if (dyv < -1e-4) aimD = Math.min(((M.waterY - cy) / dyv) * cp, CAM.maxD);            // horizontal distance to the sea under the sight line
      else liftSky = true;                                                                  // looking level / upwards at a ship: horizon
    }
    if (liftSky) { aimD = CAM.maxD; const q = clamp(Math.max(0, M.camPitch) / CAM.skyFade, 0, 1); skyK = 1 - q * q * (3 - 2 * q); }
    const liftT = CAM.liftMax * (1 - Math.exp(-Math.max(0, aimD - CAM.liftFrom) / CAM.liftScale)) * skyK * (1 - 0.35 * sn);
    { const want = (liftT - M.lift) * (1 - Math.exp(-dt / CAM.tau)), lim = (want >= 0 ? CAM.upRate : CAM.downRate) * dt; M.lift += clamp(want, -lim, lim); }
    let ddx = dxv, ddy = dyv, ddz = dzv;
    if (M.lift > 0.01) {
      cy += M.lift;
      if (!a.sky) { const vx = a.x - cx, vy = a.y - cy, vz = a.z - cz, vl = Math.hypot(vx, vy, vz) || 1; ddx = vx / vl; ddy = vy / vl; ddz = vz / vl; }
    }
    const fov = lerp(66, 22, sn);
    const lx = cx + ddx * 400, ly = cy + ddy * 400, lz = cz + ddz * 400;
    M.camPos.x = cx; M.camPos.y = cy; M.camPos.z = cz;
    M.cam = { x: cx, y: cy, z: cz, lx, ly, lz, fov };
    M.fov = fov;
    try {
      SFX.setListener && SFX.setListener(cx, cy, cz, ddx, ddy, ddz, 0, 1, 0);
    } catch (e) { /* ignore */ }
    void alive;
  }

  // ------------------------------------------------------------------ per-frame: HUD -------------------------------------------------------------
  const GROUP_NAME = { main: "MAIN", sec: "SECONDARY", aa: "AA / LIGHT", torp: "TORPEDOES", asm: "MISSILES" };
  function updateHud(dt, now) {
    const me = M.myVis, def = M.def, mm = M.me || {};
    const alive = !!(me && me.alive);
    const mine = M.team === "blue";
    hud.setScore({ pts: mine ? M.pts : [M.pts[1], M.pts[0]], tk: mine ? M.tk : [M.tk[1], M.tk[0]], tm: M.tm, pointsToWin: M.pointsToWin });
    hud.setSpots(M.spots.map((s, i) => { const st = M.spotState[i] || { v: 0, owner: 0 }; const v = mine ? st.v : -st.v; const owner = st.owner === 0 ? null : ((st.owner === 1) === mine ? "me" : "en"); return { name: s.name, owner, v, mine: true }; }));
    // telegraph
    let actIdx = M.zeroIdx;                                  // the setting the server has accepted (follows the command with the network delay)
    if (me) { let bd = 9; for (let i = 0; i < M.steps.length; i++) { const d = Math.abs(M.steps[i].v - (me.thr || 0)); if (d < bd) { bd = d; actIdx = i; } } }
    hud.setTelegraph(M.steps, M.thrIdx, actIdx);
    hud.setHelm({ hdgDeg: (me ? me.hdg : 0) * 180 / Math.PI, kn: me ? toKnots(me.u) : 0, astern: me ? me.u < -0.2 : false, rud: me ? clamp(me.rud || 0, -1, 1) : 0, stage: M.rudStage, held: (M.keyA ? 1 : 0) - (M.keyD ? 1 : 0), thrLabel: M.steps[M.thrIdx].label });
    if (me) {                                                // the bar = freeboard left (no hit points any more)
      const f0 = mm.fl && mm.fl.d0 > 0 ? mm.fl : null, fr = f0 ? clamp((f0.dk + 0.1) / (f0.d0 + 0.1), 0, 1) : clamp(me.hp / me.mhp, 0, 1);
      hud.setShip(def.name, fr, f0 ? `DECK ${Math.max(0, f0.dk).toFixed(1)} m  (${Math.round(fr * 100)}%)` : `${Math.round(fr * 100)}%`);
    }
    // ammunition (server-owned selection) — announce a change
    const am = mm.am || {};
    const ammoName = (g) => { const l = am[g]; if (!l) return g === "aa" ? "AA" : "HE"; const id = l[0][l[1]]; return (AMMO_TYPES[id] && AMMO_TYPES[id].name) || String(id).toUpperCase(); };
    for (const g of ["main", "sec"]) {
      const l = am[g]; if (!l) continue; const id = l[0][l[1]];
      if (M.lastAmmo[g] !== undefined && M.lastAmmo[g] !== id) toast(`${GROUP_NAME[g]}: ${ammoName(g)}`, "#7dd3fc");
      M.lastAmmo[g] = id;
    }
    // weapons rows
    const W = def.weapons, rows = [];
    const g = M.grp;
    if (isGunGrp(g)) rows.push({ k: `${GROUP_NAME[g]} • ${ammoName(g)}`, v: `${(M.groupRange[g] / 1000).toFixed(1)} km` });
    const fl = mm.fl || null;
    if (W.torp) rows.push({ k: "Torpedoes", v: `${mm.tl != null ? mm.tl : W.torp.tubes}/${W.torp.tubes}${mm.tt > 0 ? ` • ${Math.ceil(mm.tt)} s` : ""}`, c: (mm.tl === 0 ? "bad" : (mm.tt > 0 ? "cd" : "rdy")) });
    const nA = W.asm.reduce((n, a) => n + a.count, 0);
    if (nA > 0) rows.push({ k: "Missiles", v: `${mm.ml != null ? mm.ml : nA}/${nA}${mm.mc > 1.5 ? ` • ${Math.ceil(mm.mc)} s` : ""}`, c: (mm.ml === 0 ? "bad" : (mm.mc > 1.5 ? "cd" : "rdy")) });
    if (fl) {
      const holes = fl.h.reduce((a, b) => a + b, 0);
      const alivePr = fl.p.toString(2).split("1").length - 1;
      rows.push({ k: "Deck above water", v: `${Math.max(0, fl.dk).toFixed(1)} m`, c: fl.dk < fl.d0 * 0.35 ? "bad" : (fl.dk < fl.d0 * 0.8 ? "cd" : "rdy") });
      rows.push({ k: "Flooding", v: `${Math.round(fl.F * 100)}%`, c: fl.F > 0.3 ? "bad" : (fl.F > 0.05 ? "cd" : "rdy") });
      rows.push({ k: "Hull breaches", v: String(holes), c: holes ? "bad" : "rdy" });
      rows.push({ k: "Propellers", v: `${alivePr}/${fl.pn}`, c: alivePr < fl.pn ? "bad" : "rdy" });
      if (fl.md) { const tot = fl.md.length, dead = fl.md.filter((q) => q === 0).length, hurt = fl.md.filter((q) => q > 0 && q < 100).length; rows.push({ k: "Weapons & radar", v: dead ? `${tot - dead}/${tot} working` : (hurt ? `${hurt} damaged` : "intact"), c: dead ? "bad" : (hurt ? "cd" : "rdy") }); }
    }
    rows.push({ k: "Sunk / assists", v: `${mm.k || 0} / ${mm.a || 0}` });
    hud.setWeapons(rows);
    // hotbar (bottom centre): selectable weapons + one-press modules
    const md = mm.md || [0, 0];
    const slots = M.slots.map((s) => {
      const o = { key: s.key, name: s.name, icon: s.icon, sel: !s.use && M.grp === s.id, sub: "", state: "rdy", prog: 0 };
      if (s.kind === "gun") o.sub = s.id === "aa" ? `${M.groupCal[s.id]} mm` : `${M.groupCal[s.id]} mm • ${ammoName(s.id)}`;
      else if (s.id === "torp") { const tl = mm.tl != null ? mm.tl : W.torp.tubes; o.sub = `${tl}/${W.torp.tubes}`; if (tl === 0) o.state = "bad"; else if (mm.tt > 0) { o.state = "cd"; o.sub += ` • ${Math.ceil(mm.tt)}s`; } }
      else if (s.id === "asm") { const ml = mm.ml != null ? mm.ml : nA; o.sub = `${ml}/${nA}`; if (ml === 0) o.state = "bad"; else if (mm.mc > 1.5) { o.state = "cd"; o.sub += ` • ${Math.ceil(mm.mc)}s`; } }
      else if (s.id === "repair") {
        if (!md[0]) { o.state = "off"; o.sub = "not fitted"; }
        else { const kits = fl ? fl.k : 10; o.sub = `${kits} left`; if (fl && fl.rp >= 0) { o.state = "run"; o.prog = fl.rp / 100; o.sub = `repairing ${fl.rp}%`; } else if (kits <= 0) o.state = "bad"; else if (fl && fl.kc > 0) { o.state = "cd"; o.sub = `${kits} left • ${fl.kc}s`; } }
      } else if (s.id === "pump") {
        if (!md[1]) { o.state = "off"; o.sub = "not fitted"; }
        else if (fl && fl.pp >= 0) { o.state = "run"; o.prog = fl.pp / 100; o.sub = `pumping ${fl.pp}%`; }
        else if (fl && fl.pc > 0) { o.state = "cd"; o.sub = `${fl.pc} s`; }
        else o.sub = "ready";
      }
      return o;
    });
    hud.setHotbar(slots);
    // unit circles above the hotbar: one ring per unit of the active weapon (gun mount / torpedo tube / missile)
    {
      const units = []; let key = g;
      if (alive && isGunGrp(g) && mm.mg) {
        for (let i = 0; i < def.mounts.length; i++) {
          if (def.mounts[i].group !== g) continue;
          const x = mm.mg[i] != null ? mm.mg[i] : 100, mh = fl && fl.md ? fl.md[i] : 100;
          if (mh === 0 || x >= 2000) units.push({ s: 100, p: -1, x: 1, t: "✕" });                      // destroyed: grey until a repair kit brings it back
          else units.push(Object.assign(x >= 1000 ? { s: 100, p: x - 1000 } : { s: 100 - x, p: -1 }, mh < 45 ? { t: "!" } : {}));
        }
      } else if (alive && g === "torp" && W.torp) {
        const T = W.torp, tl = mm.tl != null ? mm.tl : T.tubes, pr = mm.tt > 0 ? clamp(1 - mm.tt / Math.max(1, T.reload), 0, 1) * 100 : -1;
        const ta = mm.ta != null ? mm.ta : T.tubes;
        for (let i = 0; i < T.tubes; i++) units.push(i >= ta ? { s: 100, p: -1, x: 1, t: "✕" } : (i < tl ? { s: 0, p: -1 } : { s: 100, p: pr }));
      } else if (alive && g === "asm" && nA > 0) {
        const ml = mm.ml != null ? mm.ml : nA, pr = mm.mc > 1.5 ? clamp(1 - mm.mc / Math.max(1, W.asmReload || 7), 0, 1) * 100 : -1;
        for (let i = 0; i < nA; i++) units.push(mm.ao === 0 ? { s: 100, p: -1, x: 1, t: "✕" } : (i < ml ? { s: 0, p: -1 } : { s: 100, p: i === ml ? pr : -1 }));
      }
      hud.setUnits(units, key + ":" + units.length);
    }
    hud.setDamage(fl ? { n: Math.round(fl.w.length / 2), w: fl.w, h: fl.h, p: fl.p, pn: fl.pn, F: fl.F, dk: fl.dk, d0: fl.d0, v: fl.v } : null);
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
    else if (M.phase === 1) { if (brief.isOpen) hud.setMsg("", ""); else hud.setMsg(String(M.cd || ""), "BATTLE STARTS", "#fbbf24"); }
    else if (now < M.msgUntil) { /* keep */ } else hud.setMsg("", "");
    // sunk
    hud.showSunk(!alive && M.hadAlive && !M.ended && !mm.bn, M.sunkBy, mm.rs || 0, M.tickets != null ? M.tickets : (mine ? M.tk[0] : M.tk[1]));
    M.dmgFlash = Math.max(0, M.dmgFlash - dt * 1.6);
    hud.damageVignette(Math.max(M.dmgFlash, me && me.hp / me.mhp < 0.25 ? 0.35 : 0));
    hud.setHint(document.pointerLockElement === canvas || noLock ? "H — controls" : "CLICK TO CAPTURE THE MOUSE • H — controls");
  }

  function projectAndMark(dt) {
    // sight (always the screen centre: it IS the camera ray), lock box and name tags
    const me = M.myVis, def = M.def;
    const alive = !!(me && me.alive);
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    let hot = false, lockV = null;
    const tags = [];
    const list = [];
    for (const v of M.ships.values()) {
      if (!v.seen || !v.alive || v.idx === M.myIdx) continue;
      const foe = v.team !== M.team;
      let p = null; try { p = world.projectToScreen(v.x, M.waterY + v.def.freeboard + 8 + v.def.length * 0.04, v.z); } catch (e) { p = null; }
      if (!p || !p.visible || p.dist > 12000) continue;
      list.push({ v, p, foe });
    }
    list.sort((a, b) => a.p.dist - b.p.dist);
    // the farther the ship, the more transparent its tag, until it is invisible (the enemies fade earlier than the friends)
    for (const it of list.slice(0, 14)) {
      const f0 = it.foe ? TAG_FADE.foe0 : TAG_FADE.fr0, f1 = it.foe ? TAG_FADE.foe1 : TAG_FADE.fr1;
      const k = clamp((it.p.dist - f0) / (f1 - f0), 0, 1), a = 1 - k * k * (3 - 2 * k);
      if (a < 0.03) continue;
      tags.push({ x: it.p.x, y: it.p.y, text: `${it.v.name} • ${it.v.def.name.split(" ")[0]} • ${(it.p.dist / 1000).toFixed(1)} km`, color: it.foe ? "#fb7185" : "#86efac", hp: it.v.hp / it.v.mhp, a });
    }
    hud.setTags(tags);
    // lock candidate: ONLY while a weapon that needs a lock is selected (the missiles); guns and torpedoes never show the yellow square
    if (alive && M.grp === "asm") {
      const under = list.find((it) => it.foe && it.v.idx === M.aimShip);
      if (under) lockV = under;
      else { let bd = 95; for (const it of list) { if (!it.foe) continue; const d = Math.hypot(it.p.x - cx, it.p.y - cy); if (d < bd) { bd = d; lockV = it; } } }
    }
    M.lockIdx = lockV ? lockV.v.idx : -1;
    if (lockV) hot = true;
    hud.lockBox(lockV ? lockV.p.x : null, lockV ? lockV.p.y : null);
    if (alive) {
      const g = M.grp;
      let txt = "", far = false;
      if (isGunGrp(g)) {
        // can the selected battery reach the point, and how many of its guns bear on it?
        let ref = null, bearing = 0, total = 0, trained = 0, relMin = 99;
        const sh = Math.sin(me.hdg), ch = Math.cos(me.hdg);
        for (const m of def.mounts) {
          if (m.group !== g) continue; total++; if (!ref || m.cal > ref.cal) ref = m;
          const mx = me.x + sh * m.z + ch * m.x, mz = me.z + ch * m.z - sh * m.x;
          const off = wrapPi(wrapPi(Math.atan2(M.aimX - mx, M.aimZ - mz) - me.hdg) - m.center);
          if (Math.abs(off) <= m.half) {
            bearing++;
            const mi = def.mounts.indexOf(m), yaw = me && me.yaw ? me.yaw[mi] : null;
            if (yaw == null || Math.abs(wrapPi(wrapPi(Math.atan2(M.aimX - mx, M.aimZ - mz) - me.hdg) - yaw)) < (m.cal >= 100 ? 0.05 : 0.10)) { trained++; const cdv = M.me && M.me.rl ? M.me.rl[mi] || 0 : 0; if (cdv < relMin) relMin = cdv; }
          }
        }
        const R = M.aimR;
        if (M.aimSky) {
          const el = Math.atan2(M.aimY - (M.waterY + 12), Math.max(R, 1));
          txt = `SKY • ELEV ${(el * 180 / Math.PI).toFixed(0)}°`;
        } else if (ref) {
          const st = ref.stats, dh = M.aimY - (M.waterY + ref.y);
          const sol = solveElevation(st.muzzleV, st.k, Math.max(R, 20), dh, st.elMin, st.elMax);
          far = !sol.reach;
          txt = `${(R / 1000).toFixed(2)} km • ${sol.t.toFixed(1)} s • ${(sol.el * 180 / Math.PI).toFixed(1)}°`;
          if (M.aaTgt) txt += `<br><span style="color:#4ade80">AA TARGET: ${esc(M.aaTgt.name || "contact")}${M.aaTgt.air ? " (air)" : ""}</span>`; else if (M.aimKind === 2) txt += `<br><span style="color:#fbbf24">TARGET: ship</span>`; else if (M.aimKind === 3) txt += `<br><span style="color:#d6b370">TARGET: land</span>`;
        }
        if (far) txt += `<br><span style="color:#f87171">OUT OF RANGE</span>`;
        if (total && bearing === 0) { txt += `<br><span style="color:#f87171">NO GUN BEARS</span>`; far = true; }
        else if (total && bearing < total) txt += `<br><span style="color:#94a3b8">${bearing}/${total} guns bear</span>`;
        if (bearing > 0 && !far) {                                                         // why a shot does not leave yet: the turrets are still training, or the guns are reloading
          if (trained < bearing) txt += `<br><span style="color:#fbbf24">TRAINING ${trained}/${bearing}</span>`;
          else if (relMin > 0.4 && relMin < 90) txt += `<br><span style="color:#fbbf24">RELOADING ${relMin.toFixed(1)} s</span>`;
        }
      } else if (g === "torp") {
        const tq = M.me && M.me.tq ? TORPEDO_TYPES[M.me.tq] : null;
        txt = `${(M.aimR / 1000).toFixed(2)} km • ${tq ? tq.name : "torpedo"}`;
        if (tq && tq.guid !== "straight") txt += `<br><span style="color:#7dd3fc">${GUIDE_LABEL[tq.guid]}${tq.guid === "wire" ? " — steer it with the sight" : tq.guid === "lut" ? " — any bearing" : tq.guid === "pattern" ? " — zig-zag net at the aimed point" : ""}</span>`;
      } else if (g === "asm") {
        const mt = M.me && M.me.mt ? AShM_TYPES[M.me.mt] : null;
        txt = `${(M.aimR / 1000).toFixed(2)} km${mt ? " • " + mt.name : ""}`;
        if (mt) txt += `<br><span style="color:#7dd3fc">${mt.prof === "skim" ? "sea-skimmer" : mt.prof === "high" ? "high cruise + dive" : "high-low"} • seeker ${(mt.seekR / 1000).toFixed(1)} km</span>`;
      } else {
        txt = `${(M.aimR / 1000).toFixed(2)} km`;
      }
      if (lockV) txt += `<br><span style="color:#fbbf24">LOCK ${lockV.v.name}</span>`;
      hud.setCross(cx, cy, txt, far ? "far" : (hot ? "hot" : ""));
    } else hud.setCross(null);
  }

  function drawMinimap(now) {
    if (now - M.lastMini < 90) return; M.lastMini = now;
    const f = M.mapField;
    const mine = M.team === "blue";
    hud.drawMini({
      radarR: (M.me && M.me.rr) || 0, radarMe: M.myVis ? { x: M.myVis.x, z: M.myVis.z } : null, half: HALF, mapId: M.mapId, water: f ? f.water : null, gn: f ? Math.round(Math.sqrt(f.water.length)) : 0, camYaw: M.camYaw,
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
    tickShipSkins(M.t);
    tickShipFlags(M.t);
    if (!M.loadedSent && M.frames > 4) { M.loadedSent = true; send({ type: "nv_client_loaded" }); }
    if (M.myVis && !M.myVis.alive) M.rudStage = 0;
    if (M.asmHold && M.grp === "asm" && nowMs >= (M.asmNext || 0)) { M.asmNext = nowMs + 520; sendMissile(); }
    if (M.fire1 && M.fireOffAt && nowMs >= M.fireOffAt) { M.fire1 = false; M.fireOffAt = 0; sendInput(true); }
    if (!M.ended) { M.rud = currentRudder(); sendInput(false); }
    for (const v of M.ships.values()) updateShip(v, dt, nowMs);
    updateCamera(dt);
    updateProjectiles(dt, nowMs);
    M.fx.update(dt, M.camPos);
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
    try { brief.hide(); } catch (e) { /* ignore */ }
    M.ended = true; M.fire1 = M.sniperMouse = M.zoomTog = false;
    try { document.exitPointerLock(); } catch (e) { /* ignore */ }
    hud.showPause(false); hud.showSunk(false);
    engine.stop();
    hud.showEnd(msg, () => { cleanupMatch(); showYard(); });
    if (D.onProfileDirty) D.onProfileDirty();
  }
  // ---- torpedo aim lines (only for the player who is using the torpedoes: hotbar group = torpedoes) ----
  // one thin line per mount / rack along the direction its tubes point: GREEN up to the torpedo's range, RED for a few hundred metres beyond it
  const TL_EXTRA = 250, TL_MUZZLE = 6;
  function torpRest(def) { const L = (def.layout && def.layout.torp) || []; return L.map((l) => (l.fixed ? (l.aim || 0) : (l.side || 1) * Math.PI / 2)); }
  function hideTorpLines() { if (M && M.tlines) for (const l of M.tlines) { l.g.visible = false; l.r.visible = false; } }
  function updateTorpLines(v, sh, ch) {
    const L = (v.def.layout && v.def.layout.torp) || [];
    const show = M.grp === "torp" && v.alive && v.sinkT < 0 && L.length > 0 && v.def.weapons && v.def.weapons.torp;
    if (!show) { hideTorpLines(); return; }
    if (!M.tlines) {
      M.tlines = [];
      const mk = (col) => {
        const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
        const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false }));
        ln.frustumCulled = false; ln.renderOrder = 998; ln.visible = false; M.scene.add(ln); return ln;
      };
      for (let j = 0; j < L.length; j++) M.tlines.push({ g: mk(0x37ff7a), r: mk(0xff3b30) });
    }
    const me = M.me || {}, tn = me.tn;
    let range = v.def.weapons.torp.range || 4000;
    try { const ts = me.tq ? torpedoStats(me.tq) : null; if (ts && ts.range) range = ts.range; } catch (e) { /* default range */ }
    const y = M.waterY + 1.1;
    for (let j = 0; j < L.length; j++) {
      const ln = M.tlines[j], l = L[j];
      const dead = tn && tn[j] === -1, empty = tn && tn[j] === 0;
      if (dead || !ln) { if (ln) { ln.g.visible = false; ln.r.visible = false; } continue; }
      const yaw = l.fixed ? (l.aim || 0) : v.tyaw[j];
      const a = v.hdg + yaw, dx = Math.sin(a), dz = Math.cos(a);
      const mx = v.x + sh * l.z + ch * l.x + dx * TL_MUZZLE, mz = v.z + ch * l.z - sh * l.x + dz * TL_MUZZLE;
      const e1x = mx + dx * range, e1z = mz + dz * range, e2x = e1x + dx * TL_EXTRA, e2z = e1z + dz * TL_EXTRA;
      const put = (ln2, ax, az, bx, bz) => { const p = ln2.geometry.attributes.position; p.setXYZ(0, ax, y, az); p.setXYZ(1, bx, y, bz); p.needsUpdate = true; ln2.material.opacity = empty ? 0.28 : 0.9; ln2.visible = true; };
      put(ln.g, mx, mz, e1x, e1z); put(ln.r, e1x, e1z, e2x, e2z);
    }
  }
  function cleanupMatch(keepYard) {
    if (!M) return;
    try { document.exitPointerLock(); } catch (e) { /* ignore */ }
    const sc = M.scene;
    const killObj = (o) => { try { sc.remove(o); o.traverse && o.traverse((n) => { if (n.geometry && n.geometry.dispose) n.geometry.dispose(); }); } catch (e) { /* ignore */ } };
    for (const v of M.ships.values()) killObj(v.root);
    for (const s of M.shells.values()) sc.remove(s.mesh);
    for (const t of M.torps.values()) sc.remove(t.mesh);
    for (const m of M.missiles.values()) sc.remove(m.mesh);
    if (M.tlines) { for (const l of M.tlines) { killObj(l.g); killObj(l.r); try { l.g.material.dispose(); l.r.material.dispose(); } catch (e) { /* ignore */ } } M.tlines = null; }
    for (const s of M.visSpots) killObj(s.g);
    for (const z of M.visZones) killObj(z);
    try { M.fx.dispose(); } catch (e) { /* ignore */ }
    try { M.shellGeo.dispose(); M.torpGeo.dispose(); M.torpNoseGeo.dispose(); M.misGeo.dispose(); M.misNoseGeo.dispose(); } catch (e) { /* ignore */ }
    engine.stop();
    try { brief.reset(); } catch (e) { /* ignore */ }
    hud.reset(); hud.hide();
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    M = null;
    void keepYard;
  }
  function reset() { if (M) cleanupMatch(); hideYard(); helloSent = false; }

  return {
    onMessage, onProfile, frame, showYard, hideYard, reset,
    setSquad(sq) { try { yard.setSquad(sq); } catch (e) { /* ignore */ } },
    get active() { return yardOpen || !!M; },
    get inMatch() { return !!M; },
    get yardOpen() { return yardOpen; },
    // test hooks (Node harness)
    _state: () => M
  };
}
