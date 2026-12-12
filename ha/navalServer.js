// =========================================================================
// ha/navalServer.js — HEAVY AIR Naval Mode (server side). Plugged into gameServer.js through 5 small hooks:
//   normalizeShipProfile(pr, isDev)  - per-account fleet (unlocked / researched / research XP / repairs)  [pure]
//   naval.handleMessage(s, msg, now) - every "nv_*" websocket message
//   naval.tick(now)                  - called by the 30 Hz fixed tick
//   naval.onClose(s)                 - disconnect / duplicate login
// Naval matches live in their OWN map (never in gameServer's `matches`), so the aircraft logic is untouched.
// =========================================================================
import { AIRCRAFT, HA_CONFIG, WEATHER, getMapDef, resolveWeather, resolveTimeOfDay, sampleSurfaceHeight } from "./catalog.js";
import {
  SHIPS, SHIP_LIST, NAVAL_CONFIG, getShipsForTierBand, armourDamageMult, getDefaultShipStarterIds, defaultShipForNation,
  calcShipRepairCost, getShipSpotRange, torpedoStats, gunStats, snapTelegraph, TORPEDO_TYPES, AShM_TYPES, missileDamage, RADAR_TYPES, TORP_TRAIN
} from "./ships.js";
import { radarSees } from "./shipWeapons.js";
import { SHIP_SKINS, SKIN_BY_ID, skinPrice } from "./shipSkins.js";
import { magOf } from "./shipMags.js";
import { isFlagCode, NATION_FLAG, BOT_FLAG_POOL } from "./shipFlags.js";
import { elevTable, elevFromTable, solveElevation, stepShell, penFactor } from "./ballistics.js";
import { blastOf, shellVsModules, blastVsModules, modsDeadCount, modulesOf, tubesAlive, asmAlive, radarAlive, aaFrac, KIND_LABEL } from "./shipModules.js";
import { deckY } from "./shipLayout.js";
import {
  createFlood, stepFlood, addHole, addTorpedoHole, holeFromHit, ricochetChance, impactCos, torpedoHoleSize, maybeBreakProp, propsAlive, startKit, startPump, canUseKit, needsKit, canUsePump, rearmFlood, resupplyFlood, deckFrac, missileHoleSize, snapFlood, FLOOD
} from "./shipFlood.js";
import {
  ensureShipItemProfile, defaultLoadout, sanitizeLoadout, botLoadout, shellOf, listShipItems, findShipItem, isShipItemUnlocked, isShipItemOwned, applyShipItemXp, AMMO_TYPES
} from "./shipItems.js";
import { variantDef } from "./shipRefits.js";
import {
  planNavalMap, navalMapIds, getSeaField, createShipState, stepShipKinematics, gunElevation, leadPoint, segmentHitsShip, shipMargin, toKnots
} from "./navalPhysics.js";

const HALF = HA_CONFIG.mapHalfSize;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const DT = 1 / 30;
const BROADCAST_EVERY = 2;
const rnd = () => Math.random();
const TORPEDO_WARHEAD = Object.fromEntries(Object.entries(TORPEDO_TYPES).map(([k, t]) => [k, t.warhead]));
const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); while (v === 0) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const SHIP_XP_SHARE_PCT = 40;

// ------------------------------------------------------------------ profile (fleet) --------------------------------------------------------
export function canResearchShip(sp, def) {
  if (!def || def.premium || def.starter) return false;
  if (sp.unlocked.includes(def.id) || sp.researched.includes(def.id)) return false;
  if (def.prevId && !sp.unlocked.includes(def.prevId)) return false;
  return true;
}
export function findAutoResearchShip(sp, nation, preferredClass) {
  const eligible = SHIP_LIST.filter((a) => a.nation === nation && canResearchShip(sp, a));
  if (!eligible.length) return null;
  const same = eligible.filter((a) => a.cls === preferredClass).sort((a, b) => a.stepIdx - b.stepIdx);
  if (same.length) return same[0].id;
  eligible.sort((a, b) => a.tier - b.tier || a.stepIdx - b.stepIdx);
  return eligible[0].id;
}
export function calcShipResearchEfficiency(src, tgt) {
  if (!src || !tgt) return { eff: 0, reason: "No target" };
  if (src.nation !== tgt.nation) return { eff: 0, reason: "Different nation (0%)" };
  if (tgt.premium || tgt.starter) return { eff: 0, reason: "Not researchable" };
  let eff = src.xpMult || 1; const notes = [];
  if (src.cls !== tgt.cls) { eff *= 0.55; notes.push("Cross-class penalty"); }
  const td = tgt.tier - src.tier;
  if (td > 0) { const m = td === 1 ? 0.65 : td === 2 ? 0.35 : 0.18; eff *= m; notes.push(`Higher tier (-${Math.round((1 - m) * 100)}%)`); }
  else if (td < -1) { eff *= 0.72; notes.push("Lower tier penalty"); }
  return { eff: Number(Math.max(0.05, eff).toFixed(2)), reason: notes.length ? notes.join(" • ") : "Optimal line match" };
}
export const MAX_SAVED_PAYLOADS = 8;
const payloadName = (n, i = 0) => { const t = String(n == null ? "" : n).replace(/<[^>]*>/g, "").replace(/[<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 24); return t || `Payload ${i + 1}`; };
// Called from normalizeProfile(): keeps the naval part of the account valid (never touches the aircraft part).
export function normalizeShipProfile(pr, isDev) {
  if (!pr.ships || typeof pr.ships !== "object") pr.ships = {};
  const sp = pr.ships;
  const ok = (id) => typeof id === "string" && Boolean(SHIPS[id]);
  const unlocked = new Set((Array.isArray(sp.unlocked) ? sp.unlocked : []).filter(ok));
  const researched = new Set((Array.isArray(sp.researched) ? sp.researched : []).filter(ok));
  for (const id of getDefaultShipStarterIds()) { unlocked.add(id); researched.add(id); }
  for (const id of unlocked) researched.add(id);
  if (isDev) for (const d of SHIP_LIST) { unlocked.add(d.id); researched.add(d.id); }
  sp.unlocked = Array.from(unlocked); sp.researched = Array.from(researched);
  if (!sp.researchXp || typeof sp.researchXp !== "object") sp.researchXp = {};
  if (!sp.researchTargets || typeof sp.researchTargets !== "object") sp.researchTargets = {};
  if (!sp.broken || typeof sp.broken !== "object") sp.broken = {};
  if (isDev) sp.broken = {};
  for (const id of Object.keys(sp.broken)) { const d = SHIPS[id]; if (!d || d.starter || !(sp.broken[id] > 0)) delete sp.broken[id]; }
  if (!ok(sp.selected) || !unlocked.has(sp.selected)) {
    const nation = AIRCRAFT[pr.selectedPlane]?.nation || "usa";
    const pick = defaultShipForNation(nation);
    sp.selected = unlocked.has(pick) ? pick : getDefaultShipStarterIds()[0];
  }
  sp.redeemed = Array.isArray(sp.redeemed) ? sp.redeemed.filter((c) => typeof c === "string").slice(-400) : [];       // naval redeem codes already used by this account
  if (!sp.stats || typeof sp.stats !== "object") sp.stats = { kills: 0, deaths: 0, wins: 0, matches: 0, captures: 0 };
  ensureShipItemProfile(sp);
  // cosmetic skins: skinsOwned { shipId: [skinId] }, skinEq { shipId: skinId }
  if (!sp.skinsOwned || typeof sp.skinsOwned !== "object") sp.skinsOwned = {};
  if (!sp.skinEq || typeof sp.skinEq !== "object") sp.skinEq = {};
  for (const id of Object.keys(sp.skinsOwned)) {
    if (!ok(id) || !Array.isArray(sp.skinsOwned[id])) { delete sp.skinsOwned[id]; continue; }
    sp.skinsOwned[id] = Array.from(new Set(sp.skinsOwned[id].filter((k) => typeof k === "string" && SKIN_BY_ID[k])));
    if (!sp.skinsOwned[id].length) delete sp.skinsOwned[id];
  }
  for (const id of Object.keys(sp.skinEq)) {
    const k = sp.skinEq[id];
    if (!ok(id) || typeof k !== "string" || !SKIN_BY_ID[k] || !(isDev || (sp.skinsOwned[id] || []).includes(k))) delete sp.skinEq[id];
  }
  // stern flag (free for everybody): flagEq { shipId: flagCode | "" (explicitly none) }, flagDef = flag used by ships without their own choice
  if (!sp.flagEq || typeof sp.flagEq !== "object") sp.flagEq = {};
  if (typeof sp.flagDef !== "string" || !isFlagCode(sp.flagDef)) sp.flagDef = "";
  for (const id of Object.keys(sp.flagEq)) { const k = sp.flagEq[id]; if (!ok(id) || typeof k !== "string" || (k !== "" && !isFlagCode(k))) delete sp.flagEq[id]; }
  for (const id of Object.keys(sp.itemTargets)) if (!ok(id)) delete sp.itemTargets[id];
  for (const id of Object.keys(sp.loadouts)) if (!ok(id)) delete sp.loadouts[id];
  // saved payloads (like the aircraft's): savedLoadouts { shipId: [{ name, lo }] } (<= MAX_SAVED_PAYLOADS per ship, every loadout re-sanitized)
  if (!sp.savedLoadouts || typeof sp.savedLoadouts !== "object" || Array.isArray(sp.savedLoadouts)) sp.savedLoadouts = {};
  for (const id of Object.keys(sp.savedLoadouts)) {
    if (!ok(id) || !Array.isArray(sp.savedLoadouts[id])) { delete sp.savedLoadouts[id]; continue; }
    sp.savedLoadouts[id] = sp.savedLoadouts[id].filter((e) => e && typeof e === "object").slice(0, MAX_SAVED_PAYLOADS).map((e, i) => ({ name: payloadName(e.name, i), lo: sanitizeLoadout(sp, SHIPS[id], e.lo, isDev) }));
    if (!sp.savedLoadouts[id].length) delete sp.savedLoadouts[id];
  }
  return sp;
}

// Server-side fire tuning, computed once per mount: fast autocannons are simulated as aggregated shells (<= 10 shells / s / mount) to keep the
// network and the CPU sane; heavy guns fire real salvos (one shell per barrel).
// (a refit VARIANT of a hull is a new definition with new mounts: it needs the same tuning, or its guns have no reload time and fire every tick)
function tuneMounts(d) {
  for (const m of d.mounts) {
    if (m.perSalvo !== undefined) continue;
    const perSec = m.barrels * m.stats.rof / 60;
    if (perSec > 10) { m.agg = perSec / 10; m.perSalvo = 0.1; } else { m.agg = 0; m.perSalvo = 60 / m.stats.rof; }
  }
  return d;
}
for (const d of SHIP_LIST) tuneMounts(d);

// ------------------------------------------------------------------ module factory ------------------------------------------------------------
export function createNavalModule(ctx) {
  const { sessions, sendJson, markDirty, isDevAccountName } = ctx;
  let pvpFillSeq = 600000 + Math.floor(Math.random() * 90000);   // PVP fill-in ids look like the numeric session ids of real players
  const playerLikeName = (taken) => (ctx.makePlayerLikeName ? ctx.makePlayerLikeName(taken) : "player" + (1000 + Math.floor(Math.random() * 90000)));
  const matches = new Map();
  const queue = [];                   // { sid (= leader), sids (squad members, leader first), joinedAt, tier, mapId, weather }
  const codes = ctx.navalCodes instanceof Map ? ctx.navalCodes : new Map();     // naval redeem codes (owned + persisted by gameServer.js)
  const BRIEF_MS = 10000;             // briefing countdown (same as the aircraft's HA_CONFIG.briefingCountdownMs)
  let nextMatchId = 1, nextProjId = 1, tickN = 0;

  const itemDefOf = (sp, id) => { const b = SHIPS[id]; const r = b && sp.loadouts && sp.loadouts[id] && sp.loadouts[id].refit; return r && Object.keys(r).length ? tuneMounts(variantDef(b, r)) : b; };
  const profOf = (s) => normalizeShipProfile(s.acc.profile, isDevAccountName(s.acc.nameLower));
  const toast = (s, text, color = "#38bdf8") => sendJson(s.ws, { type: "toast", text, color });
  function syncProfile(s) { ctx.sendProfileSync ? ctx.sendProfileSync(s) : sendJson(s.ws, { type: "profile_sync", id: s.id, name: s.acc.name, profile: s.acc.profile, onlineCount: isDevAccountName(s.acc.nameLower) ? sessions.size : undefined, inQueue: false, matchId: null }); }

  // ================================================================== match creation ==================================================================
  function pickMap(preferred) {
    const ids = navalMapIds();
    if (preferred && preferred !== "random" && ids.includes(preferred)) return preferred;
    return ids[Math.floor(rnd() * ids.length)];
  }
  const BOT_NAMES = ["Admiral_Kuznetsov", "Iron_Duke", "Captain_Hook", "Sea_Wolf", "Kraken", "Old_Salt", "Red_Tide", "Blue_Water", "Lighthouse", "Harpoon_Hank", "Torpedo_Tom", "Mast_Head", "Port_Side", "Bow_Wave", "Deep_Six", "Cap_Ahab"];

  function pickBotShip(anchorTier, team, slot) {
    const pool = getShipsForTierBand(anchorTier);
    const byCls = (c) => pool.filter((d) => d.cls === c);
    const roll = (slot * 37 + (team === "blue" ? 11 : 5) + Math.floor(rnd() * 100)) % 100;
    const want = roll < 27 ? "pt" : roll < 70 ? "dd" : roll < 91 ? "ca" : "bb";
    let list = byCls(want); if (!list.length) list = byCls("dd"); if (!list.length) list = pool;
    return list[Math.floor(rnd() * list.length)].id;
  }

  function botFlag(shipId) {                                  // bots fly their nation's flag most of the time, otherwise a random country
    const d = SHIPS[shipId], r = rnd();
    if (d && r < 0.55 && NATION_FLAG[d.nation]) return NATION_FLAG[d.nation];
    if (r < 0.85) return BOT_FLAG_POOL[Math.floor(rnd() * BOT_FLAG_POOL.length) % BOT_FLAG_POOL.length];
    return "";
  }
  function playerFlag(sp, shipId) { const f = sp.flagEq && sp.flagEq[shipId]; return typeof f === "string" ? f : (sp.flagDef || ""); }
  function botSkin() {                                        // some bots wear camo, a few the sci-fi finishes (pure cosmetics, makes the sea livelier)
    const r = rnd();
    if (r > 0.3) return "";
    const pool = SHIP_SKINS.filter((k) => (r < 0.03 ? k.kind === "scifi" : k.kind === "camo"));
    return pool[Math.floor(rnd() * pool.length) % pool.length].id;
  }

  // per-mount state: turret yaw / elevation, firing-cycle cooldown, and (automatic weapons) the ready-round magazine + reload timer
  // what the unit circle of a mount shows: 0..100 = ready share (magazine / firing cycle); 1000 + 0..100 = reloading (progress of the reload)
  function unitState(m, ms, dead) {
    if (dead) return 2000;
    const mg = m._mg;
    if (mg) return ms.rt > 0 ? 1000 + Math.round((1 - ms.rt / mg.reload) * 100) : Math.round(clamp(ms.mag / mg.mag, 0, 1) * 100);
    if (ms.cd > 0.02) return 1000 + Math.round(clamp(1 - ms.cd / Math.max(0.05, m.perSalvo || 1), 0, 1) * 100);
    return 100;
  }
  function newMountState(m, def) {
    if (m._mg === undefined) m._mg = magOf(m, def.year);
    const mg = m._mg;
    return { yaw: m.center, el: 0, cd: 0.8, mag: mg ? mg.mag : 0, rt: 0, lastFire: 0 };
  }

  function makeShip(match, o) {
    const hull = SHIPS[o.shipId] || SHIPS.usa_clemson;
    const def = o.loadout && o.loadout.refit && Object.keys(o.loadout.refit).length ? tuneMounts(variantDef(hull, o.loadout.refit)) : hull;      // modular armament of this player's ship
    const e = {
      id: o.id, netIdx: match.nextIdx++, sessionId: o.sessionId || null, name: o.name, isBot: !!o.isBot, team: o.team, slot: o.slot, shipId: def.id, def,
      st: createShipState(def, 0, 0, 0), hp: def.maxHp, maxHp: def.maxHp, creditLeft: def.maxHp * 1.4, alive: false, spawned: false, respawnAt: 0, waitingDeploy: !o.isBot, clientLoaded: !!o.isBot,
      input: { thr: 0, rud: 0, ax: 0, ay: 0, az: 0, sk: false, g: "main", f: false, b1: false, b2: false }, aimX: 0, aimZ: 0, loadout: o.loadout || botLoadout(def), ammoSel: { main: 0, sec: 0 }, torpType: null, fl: createFlood(def), foundAt: 0, lastAtk: null, lastAtkAt: 0, rng1: rangeOf(def, 1), rng2: rangeOf(def, 2), lastShotAt: 0, lastRam: 0,
      mounts: def.mounts.map((m) => newMountState(m, def)),
      torpLoaded: def.weapons.torp ? def.weapons.torp.tubes : 0, torpTimer: 0, tm: null, torpOrder: null,
      asmLeft: def.weapons.asm.reduce((n, m) => n + m.count, 0), asmCd: 0, asmType: def.weapons.asm.length ? def.weapons.asm[0].type : null, radarId: def.radarId, spotUntil: { blue: 0, red: 0 }, revealUntil: 0, deadAt: 0,
      rsCd: {}, rs: null, kills: 0, deaths: 0, assists: 0, dmgDealt: 0, kindDmg: {}, torpFired: 0, torpHits: 0, matchRawXp: 0, matchSilver: 0, captureTicks: 0,
      damageBy: new Map(), lastHurtAt: 0, settled: false, spawnShield: 0, ai: null, skin: (o.skin && SKIN_BY_ID[o.skin]) ? o.skin : "", flag: isFlagCode(o.flag) ? o.flag : ""
    };
    if (e.isBot) {
      const sk = 0.30 + rnd() * 0.32;                         // intermediate players: never perfect
      e.ai = { skill: sk, hunter: def.cls === "pt" && (def.hasTorp || def.hasAsm) && (o.slot % 2 === 0), torpRunner: def.cls === "dd" && def.hasTorp && rnd() < 0.7, phase: rnd() * 20, avoidSign: rnd() < 0.5 ? 1 : -1, spotAt: 0, reverseUntil: 0, navX: 0, navZ: 0, targetId: null, retargetAt: 0, errX: 0, errZ: 0, errAt: 0, zigAt: 0, zigSign: rnd() < 0.5 ? -1 : 1, burstUntil: 0, pauseUntil: 0, spot: -1, nextTorpAt: 0, nextAsmAt: 0, lastHp: e.hp, evadeUntil: 0, reactAt: 0 };
    }
    return e;
  }

  function spawnShip(match, e, now) {
    const plan = match.plan, sp = plan.spawns[e.team];
    const base = sp[e.slot % sp.length];
    // avoid spawning on top of a ship that is still there
    let pos = { x: base.x, z: base.z };
    for (let k = 0; k < 8; k++) {
      let clash = false;
      for (const o of match.ships.values()) if (o !== e && o.alive && Math.hypot(o.st.x - pos.x, o.st.z - pos.z) < (o.def.length + e.def.length) * 0.6) { clash = true; break; }
      if (!clash) break;
      pos = { x: base.x + (rnd() - 0.5) * 900, z: base.z + (rnd() - 0.5) * 900 };
      if (match.field.dist(pos.x, pos.z) < shipMargin(e.def) * 1.5) pos = { x: base.x, z: base.z };
    }
    e.st = createShipState(e.def, pos.x, pos.z, base.h);
    e.hp = e.maxHp; e.creditLeft = e.maxHp * 1.4; e.alive = true; e.spawned = true; e.waitingDeploy = false; e.spawnShield = now + 4000;
    initTorpMounts(e);
    e.asmLeft = e.def.weapons.asm.reduce((n, m) => n + m.count, 0); e.asmCd = 0;
    e.mounts = e.def.mounts.map((m) => newMountState(m, e.def));
    e.input = { thr: 0, rud: 0, ax: pos.x + Math.sin(base.h) * 3000, ay: match.waterY + 3, az: pos.z + Math.cos(base.h) * 3000, sk: false, g: e.input.g || "main", f: false, b1: false, b2: false };
    e.fl = createFlood(e.def); e.fl.kits = e.loadout.repair ? FLOOD.KITS : 0; e.foundAt = 0; e.lastAtk = null; e.ammoSel = { main: 0, sec: 0 };
    e.torpType = e.loadout.torp || (e.def.weapons.torp ? e.def.weapons.torp.id : null);
    e.asmType = (e.def.weapons.asm.length && e.loadout.asm && AShM_TYPES[e.loadout.asm]) ? e.loadout.asm : (e.def.weapons.asm.length ? e.def.weapons.asm[0].type : null);
    e.radarId = (e.loadout.radar && RADAR_TYPES[e.loadout.radar]) ? e.loadout.radar : e.def.radarId;
    e.revealUntil = 0; e.spotUntil = { blue: 0, red: 0 };
    e.aimX = e.input.ax; e.aimZ = e.input.az;
    e.damageBy = new Map(); e.rsCd = {}; e.rs = null;
    if (e.ai) { e.ai.rsGoal = null; e.ai.targetId = null; e.ai.lastHp = e.hp; e.ai.spot = -1; }
  }

  function baseZone(plan, team) {
    const sp = plan.spawns[team] || [{ x: 0, z: 0 }];
    const x = sp.reduce((a, b) => a + b.x, 0) / sp.length, z = sp.reduce((a, b) => a + b.z, 0) / sp.length;
    const r = 650 + Math.max(...sp.map((p) => Math.hypot(p.x - x, p.z - z)));
    return { id: "base_" + team, team, x, z, r, kind: "base" };
  }
  const cleanWeather = (w) => (typeof w === "string" && WEATHER[w] ? w : "random");
  function newMatch(mapId, isBotMode, anchorTier, now, weatherPref = "random", timePref = "random") {
    const plan = planNavalMap(mapId);
    const mapDef = getMapDef(mapId);
    let weather;
    if (WEATHER[weatherPref]) weather = weatherPref;                                  // chosen on the harbour screen
    else do { weather = resolveWeather("random", mapDef); } while (weather === "storm");     // random: never a thunderstorm
    const timeOfDay = resolveTimeOfDay(isBotMode ? timePref : "random");                  // separate from the weather: bot mode = the captain's pick, PVP = random
    return {
      id: `nm_${nextMatchId++}`, mapId, plan, field: getSeaField(mapId), weather, timeOfDay, waterY: mapDef.waterLevel ?? 7.5, isBotMode: !!isBotMode,
      rewardMult: isBotMode ? 0.6 : 1.0, anchorTier, tierMin: Math.max(1, anchorTier - 1), tierMax: Math.min(NAVAL_CONFIG.maxTier, anchorTier + 1),
      startedAt: now, endsAt: now + 3600000, phase: "load", liveAt: 0, live: false, ended: false,
      tickets: { blue: NAVAL_CONFIG.teamTickets, red: NAVAL_CONFIG.teamTickets }, points: { blue: 0, red: 0 },
      spots: plan.spots.map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, v: 0, owner: null })),
      zones: ["blue", "red"].map((team) => baseZone(plan, team)),
      ships: new Map(), shells: [], torps: [], missiles: [], ev: [], nextIdx: 0, evShot: []
    };
  }
  // test / tuning arena: exact ships on each side, all bots, no humans
  function createArena(blueIds, redIds, mapId, now, skill = null) {
    const match = newMatch(mapId, true, 5, now);
    [["blue", blueIds], ["red", redIds]].forEach(([team, ids]) => ids.forEach((sid, slot) => {
      const e = makeShip(match, { id: `arena_${team}_${slot}`, isBot: true, team, slot, shipId: sid, name: `${team}${slot}` });
      if (skill !== null) e.ai.skill = skill;
      match.ships.set(e.id, e);
    }));
    for (const e of match.ships.values()) spawnShip(match, e, now);
    match.phase = "live"; match.live = true; match.liveAt = now; match.endsAt = now + NAVAL_CONFIG.matchDurationSec * 1000;
    for (const e of match.ships.values()) e.spawnShield = now;
    return match;
  }

  // sids: a flat list of session ids (every pilot alone) OR a list of groups [[sid, sid], [sid]] (a squad always sails on the same team)
  function createMatch(sids, isBotMode, preferredMapId, anchorTier, now, weatherPref = "random", timePref = "random") {
    const groups = (Array.isArray(sids[0]) ? sids : sids.map((x) => [x])).map((g) => g.filter((sid) => sessions.has(sid))).filter((g) => g.length);
    const humans = [], teamOf = new Map();
    const used0 = { blue: 0, red: 0 };
    for (const g of groups.slice().sort((a, b) => b.length - a.length)) {
      let t = isBotMode ? "blue" : (used0.blue <= used0.red ? "blue" : "red");
      if (!isBotMode && used0[t] + g.length > NAVAL_CONFIG.teamSize) t = t === "blue" ? "red" : "blue";
      used0[t] += g.length;
      for (const sid of g) { teamOf.set(sid, t); humans.push(sessions.get(sid)); }
    }
    if (!humans.length) return null;
    const mapId = pickMap(preferredMapId);
    const match = newMatch(mapId, isBotMode, anchorTier, now, cleanWeather(weatherPref), timePref);
    const used = { blue: 0, red: 0 };
    humans.forEach((s, i) => {
      const team = teamOf.get(s.id) || "blue";
      const slot = used[team]++;
      const sp = profOf(s);
      const e = makeShip(match, { id: s.id, sessionId: s.id, name: s.acc.name, isBot: false, team, slot, shipId: sp.selected, skin: sp.skinEq[sp.selected] || "", flag: playerFlag(sp, sp.selected), loadout: sanitizeLoadout(sp, SHIPS[sp.selected], sp.loadouts[sp.selected], isDevAccountName(s.acc.nameLower)) });
      match.ships.set(e.id, e);
      s.navalMatchId = match.id;
      if (!isBotMode) { sp.stats.matches++; s.acc.profile.matches = (s.acc.profile.matches || 0) + 1; }
    });
    const names = BOT_NAMES.slice().sort(() => rnd() - 0.5); let ni = 0;
    const taken = new Set(humans.map((s) => String(s.acc.name || "").toLowerCase()));      // PVP: a fill-in never repeats a real captain's name
    for (const team of ["blue", "red"]) {
      while (used[team] < NAVAL_CONFIG.teamSize) {
        const slot = used[team]++;
        const id = isBotMode ? `nbot_${team}_${slot}_${match.id}` : String(pvpFillSeq += 1 + Math.floor(Math.random() * 29));
        const botShipId = pickBotShip(anchorTier, team, slot);
        const name = isBotMode ? `${names[ni++ % names.length]} [BOT]` : playerLikeName(taken);   // PVP: fill-ins pass for real players (bot mode unchanged)
        const e = makeShip(match, { id, isBot: true, team, slot, shipId: botShipId, skin: botSkin(), flag: botFlag(botShipId), name });
        match.ships.set(e.id, e);
      }
    }
    matches.set(match.id, match);
    for (const e of match.ships.values()) if (e.isBot) spawnShip(match, e, now);     // bots are already afloat while humans load
    for (const s of humans) sendMatchStart(match, s);
    if (groups.some((g) => g.length > 1)) for (const s of humans) syncProfile(s);      // squad rows ("IN BATTLE") refresh
    markDirty();
    return match;
  }

  function rosterOf(match) {
    return Array.from(match.ships.values()).map((e) => ({ idx: e.netIdx, id: e.id, name: e.name, team: e.team, ship: e.shipId, bot: e.isBot && match.isBotMode ? 1 : 0, mhp: e.maxHp, sk: e.skin || "", fl: e.flag || "", ar: e.def.isVariant ? e.def.armStr : "" }));
  }
  function sendMatchStart(match, s) {
    const e = match.ships.get(s.id); if (!e) return;
    const mapDef = getMapDef(match.mapId);
    sendJson(s.ws, {
      type: "nv_match_start", matchId: match.id, mapId: match.mapId, mapName: mapDef.name, weather: match.weather, timeOfDay: match.timeOfDay, waterY: match.waterY,
      myId: e.id, myIdx: e.netIdx, team: e.team, shipId: e.shipId, ar: e.def.isVariant ? e.def.armStr : "", isBotMode: match.isBotMode, tierMin: match.tierMin, tierMax: match.tierMax,
      durationSec: NAVAL_CONFIG.matchDurationSec, tickets: match.tickets, pointsToWin: NAVAL_CONFIG.pointsToWin,
      roster: rosterOf(match), spots: match.spots.map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z })), captureRadius: NAVAL_CONFIG.captureRadius,
      spawns: match.plan.spawns, zones: match.zones.map((z) => ({ id: z.id, team: z.team, x: r1(z.x), z: r1(z.z), r: Math.round(z.r) }))
    });
  }

  // ================================================================== helpers ==================================================================
  const fwd = (st) => ({ x: Math.sin(st.hdg), z: Math.cos(st.hdg) });
  const left = (st) => ({ x: Math.cos(st.hdg), z: -Math.sin(st.hdg) });
  function mountWorld(e, m) {
    const f = fwd(e.st), l = left(e.st);
    return { x: e.st.x + f.x * m.z + l.x * m.x, z: e.st.z + f.z * m.z + l.z * m.x };
  }
  function hpFrac(e) { return clamp(e.hp / e.maxHp, 0, 1); }
  function speedMultOf(e) { const f = hpFrac(e); return 0.45 + 0.55 * clamp(f * 2.2, 0, 1); }
  function velOf(e) { const f = fwd(e.st); return { x: f.x * e.st.u, z: f.z * e.st.u }; }
  const enemiesOf = (match, e) => { const a = []; for (const o of match.ships.values()) if (o.alive && o.team !== e.team) a.push(o); return a; };

  // ================================================================== weapons ==================================================================
  const GCODE = { straight: 0, pattern: 1, lut: 2, acoustic: 3, wake: 4, wire: 5 };
  const torpStatsOf = (e) => { const T = e.def.weapons.torp; return e.torpType && T && e.torpType !== T.id ? torpedoStats(e.torpType) : T; };
  // ---- torpedo mounts: every mount (a rack of tubes) has its own angle, its own loaded tubes and its own reload clock.
  //   trainable mounts (ships) rotate on the deck and launch once the tubes point at the aim point (inside the broadside arcs); fixed racks (PT boats) launch where they
  //   point (a little outboard of the bow) and ONLY the racks on the side the player is looking at; a rack that is empty / reloading / destroyed does not launch.
  function torpMountsOf(def) {
    if (def._tmounts) return def._tmounts;
    const T = def.weapons.torp, out = [];
    if (T) {
      const lay = (def.layout && def.layout.torp && def.layout.torp.length) ? def.layout.torp : [{ x: def.beam * 0.3, z: 0, side: 1, fixed: false }];
      const n = lay.length, base = Math.floor(T.tubes / n), extra = T.tubes - base * n, st = modulesOf(def);
      lay.forEach((lm, j) => out.push({ lm, j, per: base + (j < extra ? 1 : 0), mi: st.findIndex((x) => x.kind === "torp" && x.ti === j), fixed: !!lm.fixed, side: lm.side || 1, aim: lm.aim != null ? lm.aim : (lm.fixed ? (lm.side || 1) * TORP_TRAIN.fixedOut : 0), rest: (lm.side || 1) * Math.PI / 2 }));
    }
    def._tmounts = out; return out;
  }
  function initTorpMounts(e) {
    e.tm = torpMountsOf(e.def).map((d) => ({ yaw: d.fixed ? d.aim : d.rest, loaded: d.per, q: [] }));
    e.torpLoaded = e.tm.reduce((n, m) => n + m.loaded, 0); e.torpTimer = 0; e.torpOrder = null;
  }
  const torpAlive = (e, d) => d.mi < 0 || !e.fl.mods[d.mi].dead;
  function torpTotals(e) {
    let n = 0, t = 0; const md = torpMountsOf(e.def);
    for (let j = 0; j < e.tm.length; j++) { const m = e.tm[j]; if (torpAlive(e, md[j])) { n += m.loaded; for (const q of m.q) if (t === 0 || q.t < t) t = Math.max(0, q.t); } }
    e.torpLoaded = n; e.torpTimer = t;
  }
  function torpArcRel(rel) { const a = Math.abs(rel); return a >= TORP_TRAIN.minRel && a <= TORP_TRAIN.maxRel; }
  // where a trainable mount wants to point (relative to the bow) for an aim bearing "rel": inside the arc exactly, outside it at the nearest limit
  function torpDesired(rel, side) {
    const a = Math.abs(rel), sg = rel === 0 ? side : Math.sign(rel);
    return sg * clamp(a, TORP_TRAIN.minRel, TORP_TRAIN.maxRel);
  }
  function launchMount(match, e, d, m, now, aimX, aimZ, g, TS, TW, T) {
    const n = m.loaded; if (n <= 0) return 0;
    const ang = e.st.hdg + (d.fixed ? d.aim : m.yaw);
    const pos = mountWorld(e, d.lm);
    const sdx = Math.sin(ang), sdz = Math.cos(ang);
    const bearing = Math.atan2(aimX - pos.x, aimZ - pos.z);
    const isPt = e.def.cls === "pt";
    const spread = g === "straight" ? (isPt ? 0.026 : 0.024) : (isPt ? 0.02 : 0.018);        // guided torpedoes need a narrower fan
    const ox = pos.x + sdx * 5, oz = pos.z + sdz * 5, tdSide = (d.fixed ? d.aim : m.yaw) >= 0 ? 1 : -1;
    const dd = Math.hypot(aimX - e.st.x, aimZ - e.st.z);
    for (let i = 0; i < n; i++) {
      const a = ang + (i - (n - 1) / 2) * spread + gauss() * 0.004;
      const t = { id: nextProjId++, owner: e.id, team: e.team, x: ox, z: oz, dx: Math.sin(a), dz: Math.cos(a), v: TS.speed, range: TS.range, dist: 0, dmg: TS.damage, wh: TW, arm: TS.armTime, age: 0, pen: 0,
        g, trail: TS.trail, turn: TS.turn, seekR: TS.seekR, cone: TS.cone, armM: TS.arm, noise: TS.noise, wire: TS.wire, runIn: g === "pattern" ? clamp(dd - 60, TS.runIn, TS.range * 0.75) : TS.runIn, leg: TS.leg, rad: TS.rad || 100,
        lockId: null, lockIdx: -1, ps: "run", rem: 0, td: tdSide, after: "leg1", legLeft: 0, prog: bearing, px: aimX, pz: aimZ, wireCut: false };
      match.torps.push(t);
      match.ev.push(["tp", t.id, r1(ox), r1(oz), r2(a), r1(TS.speed), Math.round(TS.range), e.netIdx, e.team === "blue" ? 1 : 2, GCODE[g] || 0, r2(TS.trail)]);
    }
    m.loaded = 0; m.q.push({ t: T.reload, n });                                                // every mount reloads on its own clock
    e.torpFired += n; e.revealUntil = Math.max(e.revealUntil, now + 3500);
    return n;
  }
  // the launch order (button / bot): fixed racks on the looked-at side fire now, trainable mounts start training and fire one by one as they line up
  // PT boats: the side (+1 port / -1 starboard) whose racks are loaded (the preferred one first); 0 = nothing loaded
  function torpSideReady(e, pref) {
    if (!e.tm) return 0;
    const md = torpMountsOf(e.def); let has = { 1: false, "-1": false };
    for (let j = 0; j < md.length; j++) { const d = md[j], m = e.tm[j]; if (!d.fixed || m.loaded <= 0 || !torpAlive(e, d)) continue; if (d.aim === 0) { has[1] = has["-1"] = true; } else has[Math.sign(d.aim)] = true; }
    if (has[pref]) return pref; if (has[-pref]) return -pref; return 0;
  }
  function fireTorpedoes(match, e, now) {
    const T = e.def.weapons.torp;
    if (!T || e.torpLoaded <= 0 || tubesAlive(e.def, e.fl.mods) <= 0 || !e.tm) return false;
    const dx = e.aimX - e.st.x, dz = e.aimZ - e.st.z;
    const rel = wrapPi(Math.atan2(dx, dz) - e.st.hdg), dist = Math.hypot(dx, dz);
    const TS = torpStatsOf(e), g = TS.guid || "straight";
    const lut = g === "lut" && dist > 400;                                                     // the programmed-turn torpedo (LuT) may be fired at any bearing
    const TW = (TORPEDO_WARHEAD[TS.id] || TORPEDO_WARHEAD[T.id] || 300);
    const md = torpMountsOf(e.def);
    const side = rel >= 0 ? 1 : -1;
    let fired = 0, willTrain = 0;
    for (let j = 0; j < md.length; j++) {
      const d = md[j], m = e.tm[j];
      if (m.loaded <= 0 || !torpAlive(e, d)) continue;
      if (d.fixed) {
        if (d.aim !== 0 && Math.sign(d.aim) !== side) continue;                                // only the racks on the side the camera looks at
        fired += launchMount(match, e, d, m, now, e.aimX, e.aimZ, g, TS, TW, T);
      } else if (torpArcRel(rel) || lut) willTrain++;
    }
    if (willTrain > 0) e.torpOrder = { until: now + 15000, ax: e.aimX, az: e.aimZ };
    if (fired > 0) torpTotals(e);
    return fired > 0 || willTrain > 0;
  }
  // every tick: reloads, rotation of the trainable mounts, launches of the mounts that have lined up
  function stepTorpMounts(match, e, now, dt, live) {
    const T = e.def.weapons.torp; if (!T) return;
    if (!e.tm) initTorpMounts(e);
    const md = torpMountsOf(e.def), human = !e.isBot;
    let ord = e.torpOrder; if (ord && (now >= ord.until || !e.alive || !live)) ord = e.torpOrder = null;
    const track = live && e.alive && (ord || (human && e.input.g === "torp"));
    const ax = track ? (human ? e.input.ax : ord.ax) : 0, az = track ? (human ? e.input.az : ord.az) : 0;
    let pend = 0, TS = null, g = "straight", TW = 300, rel = 0, lut = false;
    if (ord) { TS = torpStatsOf(e); g = TS.guid || "straight"; TW = (TORPEDO_WARHEAD[TS.id] || TORPEDO_WARHEAD[T.id] || 300); }
    for (let j = 0; j < md.length; j++) {
      const d = md[j], m = e.tm[j];
      if (!torpAlive(e, d)) { m.loaded = 0; m.q.length = 0; continue; }
      if (m.q.length) { for (const q of m.q) q.t -= dt; if (m.q.some((q) => q.t <= 0)) { for (const q of m.q) if (q.t <= 0) m.loaded = Math.min(d.per, m.loaded + q.n); m.q = m.q.filter((q) => q.t > 0); } }
      if (d.fixed) continue;
      let want = d.rest, canFire = false;
      if (track) {
        const pos = mountWorld(e, d.lm), th = Math.atan2(ax - pos.x, az - pos.z), r = wrapPi(th - e.st.hdg);
        rel = r; lut = g === "lut" && Math.hypot(ax - e.st.x, az - e.st.z) > 400;
        const inArc = torpArcRel(r);
        if (inArc) want = r; else if (lut) want = (r >= 0 ? 1 : -1) * 1.2; else want = torpDesired(r, d.side);
        canFire = !!ord && m.loaded > 0 && (inArc || lut);
      }
      const rate = TORP_TRAIN.rate * dt;
      m.yaw = wrapPi(m.yaw + clamp(wrapPi(want - m.yaw), -rate, rate));
      if (canFire) { pend++; if (Math.abs(wrapPi(want - m.yaw)) <= TORP_TRAIN.tol) { launchMount(match, e, d, m, now, ax, az, g, TS, TW, T); pend--; } }
    }
    if (ord && pend === 0) e.torpOrder = null;
    torpTotals(e);
  }

  function targetNear(match, e, ax, az, maxRange) {
    let best = null, bd = 900;
    for (const o of match.ships.values()) {
      if (!o.alive || o.team === e.team) continue;
      const d = Math.hypot(o.st.x - ax, o.st.z - az);
      if (d < bd && Math.hypot(o.st.x - e.st.x, o.st.z - e.st.z) <= maxRange) { bd = d; best = o; }
    }
    return best;
  }
  const asmSpecOf = (e) => AShM_TYPES[e.asmType] || AShM_TYPES.harpoon;
  function fireMissile(match, e, now, lockIdx = -1) {
    const W = e.def.weapons;
    if (!W.asm.length || e.asmLeft <= 0 || e.asmCd > 0 || !asmAlive(e.def, e.fl.mods)) return false;
    const spec = asmSpecOf(e), typeId = e.asmType;
    let tgt = null;
    if (lockIdx >= 0) { for (const o of match.ships.values()) if (o.netIdx === lockIdx && o.alive && o.team !== e.team && Math.hypot(o.st.x - e.st.x, o.st.z - e.st.z) <= spec.range * 1.05) tgt = o; }
    if (!tgt) tgt = targetNear(match, e, e.aimX, e.aimZ, spec.range * 1.05);
    if (!tgt) return false;
    const salvo = 1;                                              // one missile per launch: they can be fired one after another, no waiting for a reload
    const tv = velOf(tgt);
    for (let i = 0; i < salvo; i++) {
      const m = { id: nextProjId++, owner: e.id, team: e.team, tid: tgt.id, x: e.st.x, z: e.st.z, y: 18, hdg: e.st.hdg + (e.asmLeft % 2 ? 0.08 : -0.08), v: spec.speed, dmg: missileDamage(typeId), warhead: spec.warhead, dist: 0, range: spec.range * 1.5, age: 0, name: spec.name,
        type: typeId, spec, seek: false, lockId: null, fixX: tgt.st.x, fixZ: tgt.st.z, fixVx: tv.x, fixVz: tv.z, fixT: 0, fixAt: 0 };
      match.missiles.push(m);
      match.ev.push(["ms", m.id, r1(m.x), r1(m.z), r2(m.hdg), r1(m.v), e.netIdx, tgt.netIdx, typeId]);
    }
    e.asmLeft -= salvo; e.asmCd = e.def.weapons.asmReload;
    e.revealUntil = Math.max(e.revealUntil, now + 5000);
    return true;
  }

  // ================================================================== projectiles ==================================================================
  function damageShip(match, victim, attacker, amount, now, kind) {
    if (!victim.alive || amount <= 0) return 0;
    if (now < victim.spawnShield) return 0;
    // NO generic hit points: a hit only counts as "damage dealt" (score / XP / assists). What sinks a ship is the water that gets in (holes -> compartments ->
    // deck edge under the sea), see shipFlood.js. The amount is capped per victim so that a wreck cannot be farmed for XP.
    victim.lastHurtAt = now;
    const credit = Math.min(amount, Math.max(0, victim.creditLeft));
    victim.creditLeft -= credit;
    if (attacker && credit > 0) {
      victim.damageBy.set(attacker.id, (victim.damageBy.get(attacker.id) || 0) + credit);
      attacker.dmgDealt += credit; attacker.kindDmg[kind || "gun"] = (attacker.kindDmg[kind || "gun"] || 0) + credit;
      award(match, attacker, credit / 55, credit / 70);
    }
    return amount;
  }

  // ================================================================== modules: weapons / sensors with hit points (see shipModules.js) ==================================================================
  const BADGE_WINDOW_MS = 9000;
  const BADGE_REWARD = { main: [1.3, 1.3], sec: [1, 1], aa: [0.8, 0.8], torp: [1.4, 1.4], asm: [1.4, 1.4], radar: [1.1, 1.1] };
  const KIND_CODE = { main: 0, sec: 1, aa: 2, torp: 3, asm: 4, radar: 5 };
  /** the player broke an enemy module: an insignia with a multiplier (how many of that kind within BADGE_WINDOW_MS), plus a little XP and silver */
  function badgeAward(match, owner, kind, now) {
    if (!owner || owner.isBot) return;
    const s = sessions.get(owner.sessionId); if (!s) return;
    const B = owner.badges || (owner.badges = {});
    const b = B[kind];
    const n = b && now < b.until ? b.n + 1 : 1;
    B[kind] = { n, until: now + BADGE_WINDOW_MS };
    const k = BADGE_REWARD[kind] || [1, 1], c = Math.min(n, 8);
    award(match, owner, (3 + c) * k[0], (4 + 1.5 * c) * k[1]);
    sendJson(s.ws, { type: "nv_badge", k: kind, n, ttl: BADGE_WINDOW_MS, xp: Math.round((3 + c) * k[0]), sv: Math.round((4 + 1.5 * c) * k[1]) });
  }
  function moduleDown(match, t, owner, i, now) {
    const st = modulesOf(t.def)[i];
    match.ev.push(["mb", t.netIdx, KIND_CODE[st.kind] || 0, r1(st.x), r1(st.z), r1(st.y)]);
    if (st.kind === "torp" && t.tm) { const m = t.tm[st.ti]; if (m) { m.loaded = 0; m.q.length = 0; } torpTotals(t); }
    if (!t.isBot) { const vs = sessions.get(t.sessionId); if (vs) sendJson(vs.ws, { type: "nv_msg", text: `${KIND_LABEL[st.kind]} destroyed!`, color: "#fb7185" }); }
    if (owner && owner !== t && owner.team !== t.team) badgeAward(match, owner, st.kind, now);
  }
  function applyModDamage(match, t, owner, list, now) {
    if (now < t.spawnShield) return;
    const mods = t.fl.mods;
    for (const q of list) {
      const m = mods[q.i]; if (!m || m.dead) continue;
      m.hp -= q.dmg;
      if (m.hp <= 0) { m.hp = 0; m.dead = true; moduleDown(match, t, owner, q.i, now); }
    }
  }
  /** a shell exploded / struck the ship at (hx, hy, hz) world: direct hits on modules and (explosive shells) blast damage around the burst */
  function shellModuleHit(match, t, owner, s, hit, hx, hy, hz, now) {
    if (s.cal < 20) return;
    const sh = Math.sin(t.st.hdg), ch = Math.cos(t.st.hdg), vh = Math.hypot(s.vx, s.vy, s.vz) || 1, ux = s.vx / vh, uy = s.vy / vh, uz = s.vz / vh;
    const loc = (x, y, z) => { const px = x - t.st.x, pz = z - t.st.z; return [px * sh + pz * ch, px * ch - pz * sh, y - match.waterY]; };
    const path = { a: loc(hx - ux * 6, hy - uy * 6, hz - uz * 6), b: loc(hx + ux * 0.6, hy + uy * 0.6, hz + uz * 0.6) };
    const by = hit.hFrac > 0.58 ? hit.y : Math.min(hit.y, deckY(t.def, hit.localZ) + 1.5);
    const burst = [hit.localZ, hit.localX, by];
    const list = shellVsModules(t.def, { cal: s.cal, ap: s.ap, bl: blastOf(s.am, s.ap), dmgMul: 1 }, path, burst);
    if (list.length) applyModDamage(match, t, owner, list, now);
  }
  // a collision tears the plating where the other ship hit: (nx, nz) = world direction from this ship towards the other one
  function ramHole(V, other, dmg, nx, nz) {
    const s = clamp(dmg / Math.max(1, V.maxHp) * 36, 0, 12);
    if (s < 0.3) return;
    const sh = Math.sin(V.st.hdg), ch = Math.cos(V.st.hdg);
    const lz = (nx * sh + nz * ch) * V.def.length * 0.4, lx = (nx * ch - nz * sh) * V.def.beam * 0.5;
    addHole(V.fl, V.def, lz, lx, s);
    if (!other.isBot) { V.lastAtk = other.id; V.lastAtkAt = V.lastHurtAt || 0; }
  }
  function destroyShip(match, victim, attacker, kind, now) {
    victim.alive = false; victim.hp = 0; victim.deaths++; victim.deadAt = now;
    victim.st.u *= 0.5;
    victim.respawnAt = now + NAVAL_CONFIG.respawnDelaySec * 1000;
    match.tickets[victim.team] = Math.max(0, match.tickets[victim.team] - 1);
    if (attacker && attacker !== victim) {
      attacker.kills++;
      match.points[attacker.team] += NAVAL_CONFIG.killPoints;
      award(match, attacker, 120, 150);
    }
    const assists = [];
    for (const [id, dmg] of victim.damageBy) { const o = match.ships.get(id); if (o && o !== attacker && dmg > victim.maxHp * 0.12) { o.assists++; award(match, o, 50, 60); assists.push(o.netIdx); } }
    match.ev.push(["kl", victim.netIdx, attacker ? attacker.netIdx : -1, kind || "gun", r1(victim.st.x), r1(victim.st.z), victim.def.length]);
    for (const s of humansOf(match)) sendJson(s.ws, { type: "nv_msg", text: `${attacker ? attacker.name : "Sea"} sank ${victim.name} (${victim.def.name})`, color: attacker && attacker.team === s.team ? "#4ade80" : "#fb7185" });
    if (victim.isBot === false) { const s = sessions.get(victim.sessionId); if (s) sendJson(s.ws, { type: "nv_sunk", by: attacker ? attacker.name : "the sea", respawnIn: NAVAL_CONFIG.respawnDelaySec, tickets: match.tickets[victim.team] }); }
  }
  function humansOf(match) {
    const a = [];
    for (const e of match.ships.values()) { if (e.isBot) continue; const s = sessions.get(e.sessionId); if (s) { s.team = e.team; a.push(s); } }
    return a;
  }
  function award(match, e, baseXp, baseSilver) {
    if (e.isBot) return;
    const s = sessions.get(e.sessionId); if (!s) return;
    const sv = Math.max(0, Math.round(baseSilver * e.def.silverMult * match.rewardMult));
    e.matchRawXp += Math.max(0, baseXp * match.rewardMult);
    e.matchSilver += sv;
    s.acc.profile.credits = (s.acc.profile.credits || 0) + sv;
    markDirty();
  }

  /** unit flight direction of a shell in the SHIP frame (x port, z bow) */
  function dirInShip(s, t) {
    const vh = Math.hypot(s.vx, s.vy, s.vz) || 1, sh = Math.sin(t.st.hdg), ch = Math.cos(t.st.hdg);
    return [(s.vx * ch - s.vz * sh) / vh, s.vy / vh, (s.vx * sh + s.vz * ch) / vh];
  }
  function hitDamage(shell, tgt, hit) {
    const d = tgt.def;
    const superstructure = hit.hFrac > 0.58;
    // an angled plate is thicker along the shell's path: the armour counts for more the more the target is angled to the shooter
    const cosN = impactCos(d, { localZ: hit.localZ, y: hit.y, dir: dirInShip(shell, tgt) });
    const armor = d.armor * (superstructure ? 0.3 : 1) * Math.min(2.4, Math.pow(1 / cosN, 0.85));
    let dmg = shell.dmg, k;
    if (shell.ap) {
      k = armourDamageMult(shell.pen, armor, "ap");
      if (armor < shell.cal * 0.12) { dmg *= 0.55; k = 1; }        // overpenetration: an AP shell goes straight through a thin-skinned ship
    } else k = armourDamageMult(shell.pen, armor, "he");
    // small chance of a critical hit by big shells that penetrate
    let crit = false;
    if (shell.cal >= 100 && k >= 0.99 && rnd() < 0.07) { dmg *= 1.6; crit = true; }
    return { dmg: Math.round(dmg * k * (0.88 + rnd() * 0.24)), k, crit };
  }

  // holes / broken screws caused by a shell that reached the hull (armour of the struck zone vs penetration, see shipFlood.js)
  function floodHit(match, t, s, hit, hy, now) {
    if (now < t.spawnShield) return -1;
    const vh = Math.hypot(s.vx, s.vy, s.vz) || 1, sh = Math.sin(t.st.hdg), ch = Math.cos(t.st.hdg);
    const dir = [(s.vx * ch - s.vz * sh) / vh, s.vy / vh, (s.vx * sh + s.vz * ch) / vh];
    const p = { cal: s.cal, ap: s.ap, pen: s.pen0, vr: vh / s.v0, dir, localZ: hit.localZ, localX: hit.localX, y: hit.y };
    const h = holeFromHit(t.def, p, rnd);
    if (h && h.ricochet) return 6;
    if (h && h.s > 0.02) {
      addHole(t.fl, t.def, hit.localZ, hit.localX, h.s);
      match.ev.push(["hl", t.netIdx, r1(hit.localX), r1(hit.localZ), r1(hit.y), r2(h.s)]);
    }
    const pb = maybeBreakProp(t.fl, t.def, p, rnd);
    if (pb >= 0) match.ev.push(["pb", t.netIdx, pb]);
    return h ? 0 : -1;
  }
  /** angled targets bounce shells: roll the ricochet for a shell that reached the hull (see ricochetChance in shipFlood.js) */
  function ricochetRoll(t, s, hit) {
    const vh = Math.hypot(s.vx, s.vy, s.vz) || 1, dir = dirInShip(s, t);
    const rc = ricochetChance(t.def, { cal: s.cal, ap: s.ap, pen: s.pen0, vr: vh / s.v0, dir, localZ: hit.localZ, localX: hit.localX, y: hit.y });
    return rnd() < rc.p;
  }
  function stepShells(match, now, dt) {
    const Wy = match.waterY;
    const alive = [];
    for (const ship of match.ships.values()) if (ship.alive) alive.push(ship);
    for (let i = match.shells.length - 1; i >= 0; i--) {
      const s = match.shells[i];
      const ox = s.x, oy = s.y, oz = s.z;
      stepShell(s, dt, s.k); s.life += dt;
      s.pen = s.pen0 * penFactor(Math.hypot(s.vx, s.vy, s.vz), s.v0);
      let done = false;
      const owner = match.ships.get(s.owner);
      for (const t of alive) {
        if (t.team === s.team || !t.alive) continue;
        const hit = segmentHitsShip(t.st, t.def, ox, oy, oz, s.x, s.y, s.z, Wy);
        if (!hit) continue;
        const r = hitDamage(s, t, hit);
        const hx = ox + (s.x - ox) * hit.t, hy = oy + (s.y - oy) * hit.t, hz = oz + (s.z - oz) * hit.t;
        const ric = now >= t.spawnShield && ricochetRoll(t, s, hit);
        const fk = ric ? 6 : floodHit(match, t, s, hit, hy, now);
        if (fk === 6) r.dmg = Math.round(r.dmg * 0.15);                                   // ricochet: a glancing blow off the plating, no hole
        if (fk !== 6) shellModuleHit(match, t, owner, s, hit, hx, hy, hz, now);
        const dealt = damageShip(match, t, owner, r.dmg, now, "gun");
        if (dealt > 0 && owner) { t.lastAtk = owner.id; t.lastAtkAt = now; }
        match.ev.push(["ht", r1(hx), r1(hy), r1(hz), fk === 6 ? 6 : (r.k < 0.1 ? 3 : (r.crit ? 4 : (s.cal >= 100 ? 2 : 1))), s.cal, t.netIdx, s.id]);
        done = true; break;
      }
      if (!done && s.y <= Wy) {
        // water: a splash (and a near-miss does nothing to the ship)
        const f = (oy - Wy) / Math.max(0.001, oy - s.y);
        match.ev.push(["ht", r1(ox + (s.x - ox) * f), r1(Wy), r1(oz + (s.z - oz) * f), 0, s.cal, -1, s.id]);
        done = true;
      } else if (!done && s.y < 300 && match.field.dist(s.x, s.z) < 140 && s.y <= sampleSurfaceHeight(s.x, s.z, match.mapId)) {
        match.ev.push(["ht", r1(s.x), r1(s.y), r1(s.z), 5, s.cal, -1, s.id]);
        done = true;
      }
      if (done || s.life > 45 || Math.abs(s.x) > HALF + 1500 || Math.abs(s.z) > HALF + 1500) match.shells.splice(i, 1);
    }
  }

  // ---- torpedo guidance (all of it runs here; the client only corrects the guided ones from the snapshot)
  const LOUD = { pt: 0.8, dd: 1.0, ca: 1.25, bb: 1.5 };
  const noiseOf = (o) => Math.abs(o.st.u) * (LOUD[o.def.cls] || 1);
  const hdgOf = (t) => Math.atan2(t.dx, t.dz);
  /** passive acoustic / wake seeker: returns the point to steer to (and remembers the lock) or null */
  function seekTorp(match, t, a) {
    if (t.dist < t.armM || t.seekR <= 0) return null;
    let best = null, bs = -1;
    for (const o of match.ships.values()) {
      if (!o.alive || o.team === t.team) continue;
      const locked = t.lockId === o.id;
      const sr = t.seekR * (locked ? 1.35 : 1), cone = t.cone * (locked ? 1.7 : 1);
      const nz = noiseOf(o); if (nz < t.noise * (locked ? 0.7 : 1)) continue;
      let px = o.st.x, pz = o.st.z, aimX, aimZ;
      const tv = velOf(o);
      if (t.g === "wake") {
        const u = o.st.u, Lw = clamp(Math.abs(u) * 55, 120, 2400), f = fwd(o.st), sg = u >= 0 ? 1 : -1;
        const tx = t.x - o.st.x, tz = t.z - o.st.z;
        const s = clamp(-(tx * f.x * sg + tz * f.z * sg) / Lw, 0, 1);
        px = o.st.x - f.x * sg * Lw * s; pz = o.st.z - f.z * sg * Lw * s;
        if (s > 0.04) { const s2 = Math.max(0, s - 0.3); aimX = o.st.x - f.x * sg * Lw * s2; aimZ = o.st.z - f.z * sg * Lw * s2; }
      }
      const d = Math.hypot(px - t.x, pz - t.z); if (d > sr) continue;
      const ang = wrapPi(Math.atan2(px - t.x, pz - t.z) - a); if (Math.abs(ang) > cone) continue;
      if (aimX === undefined) { const tgo = d / t.v; aimX = o.st.x + tv.x * tgo * 0.85; aimZ = o.st.z + tv.z * tgo * 0.85; }
      const sc = (locked ? 3 : 1) * nz / (1 + d / 400);
      if (sc > bs) { bs = sc; best = { o, aimX, aimZ }; }
    }
    if (!best) { t.lockId = null; t.lockIdx = -1; return null; }
    t.lockId = best.o.id; t.lockIdx = best.o.netIdx;
    return best;
  }
  function steerTorpedo(match, t, dt) {
    const g = t.g; if (g === "straight") return;
    let a = hdgOf(t);
    if (g === "pattern" || g === "lut") {
      const w = t.v / Math.max(30, t.rad);
      switch (t.ps) {
        case "run": if (t.dist >= t.runIn) { if (g === "lut") t.ps = "prog"; else { t.ps = "turn"; t.rem = Math.PI / 2; t.after = "leg1"; } } break;
        case "prog": { const want = wrapPi(t.prog - a); a += clamp(want, -w * dt, w * dt); if (Math.abs(want) < 0.03) t.ps = "go"; break; }
        case "go": if (Math.hypot(t.x - t.px, t.z - t.pz) < 180 || t.dist > t.range * 0.8) { t.ps = "turn"; t.rem = Math.PI / 2; t.after = "leg1"; } break;
        case "turn": { const st = Math.min(t.rem, w * dt); a += st * t.td; t.rem -= st; if (t.rem <= 1e-4) { t.ps = "leg"; t.legLeft = t.after === "leg1" ? t.leg * 0.5 : t.leg; } break; }
        default: t.legLeft -= t.v * dt; if (t.legLeft <= 0) { t.ps = "turn"; t.rem = Math.PI; t.td = -t.td; t.after = "leg"; }
      }
      t.dx = Math.sin(a); t.dz = Math.cos(a); return;
    }
    const lim = t.turn * dt;
    const found = seekTorp(match, t, a);
    if (found) { a += clamp(wrapPi(Math.atan2(found.aimX - t.x, found.aimZ - t.z) - a), -lim, lim); }
    else if (g === "wire" && !t.wireCut) {
      const own = match.ships.get(t.owner);
      if (!own || !own.alive || t.dist > t.wire) t.wireCut = true;
      else {
        let ax = null, az = null;
        if (!own.isBot) { if (!own.input.sk) { ax = own.input.ax; az = own.input.az; } }
        else { const tg = own.ai && own.ai.targetId ? match.ships.get(own.ai.targetId) : null; if (tg && tg.alive) { ax = tg.st.x; az = tg.st.z; } }
        if (ax != null && Math.hypot(ax - t.x, az - t.z) > 120) a += clamp(wrapPi(Math.atan2(ax - t.x, az - t.z) - a), -lim, lim);
      }
    }
    t.dx = Math.sin(a); t.dz = Math.cos(a);
  }
  function stepTorps(match, now, dt) {
    const Wy = match.waterY - 1.5;
    for (let i = match.torps.length - 1; i >= 0; i--) {
      const t = match.torps[i];
      const ox = t.x, oz = t.z;
      steerTorpedo(match, t, dt);
      t.x += t.dx * t.v * dt; t.z += t.dz * t.v * dt; t.dist += t.v * dt; t.age += dt;
      let done = t.dist >= t.range;
      if (!done && match.field.dist(t.x, t.z) < 25) { match.ev.push(["ex", r1(t.x), r1(Wy), r1(t.z), 1]); done = true; }
      if (!done && t.age > t.arm) {
        const owner = match.ships.get(t.owner);
        for (const sh of match.ships.values()) {
          if (!sh.alive || sh.team === t.team) continue;
          const hit = segmentHitsShip(sh.st, sh.def, ox, Wy, oz, t.x, Wy, t.z, match.waterY);
          if (!hit) continue;
          const red = 1 - Math.min(0.35, sh.def.armor / 450);          // torpedo protection of armoured hulls
          const dmg = Math.round(t.dmg * red * (0.9 + rnd() * 0.2));
          if (owner) owner.torpHits++;
          const dealt = damageShip(match, sh, owner, dmg, now, "torpedo");
          if (dealt > 0) {
            sh.lastAtk = owner ? owner.id : null; sh.lastAtkAt = now;
            addTorpedoHole(sh.fl, sh.def, hit.localZ, hit.localX, torpedoHoleSize(sh.def, t.wh || 300));
            match.ev.push(["hl", sh.netIdx, r1(hit.localX), r1(hit.localZ), -1, r2(torpedoHoleSize(sh.def, t.wh || 300))]);
            const pb = maybeBreakProp(sh.fl, sh.def, { localZ: hit.localZ, localX: hit.localX, y: 0, cal: 533, ap: false, torpedo: true }, rnd);
            if (pb >= 0) match.ev.push(["pb", sh.netIdx, pb]);
          }
          match.ev.push(["tx", r1(t.x), r1(Wy), r1(t.z), dmg, sh.netIdx]);
          done = true; break;
        }
      }
      if (done) { match.ev.push(["td", t.id]); match.torps.splice(i, 1); }
    }
  }

  function aaScoreOf(e) {
    const W = e.def.weapons; let s = 0;
    for (const a of W.aa) s += (a.mounts * a.barrels * a.rof * a.damage) / 60 / 900 * aaFrac(e.def, e.fl.mods);
    for (const a of W.dpAA) s += (a.mounts * a.barrels * a.rof * a.damage) / 60 / 1400;
    for (const m of W.sam) s += Math.min(2.5, m.count / 12);
    return Math.min(8, s);
  }
  const spottedBy = (e, team, now) => e.spotUntil[team] > now;
  /** Does this missile's seeker pick the ship out? Decided ONCE per (missile, ship). Big ships are almost always found; PT boats and other small craft
   *  give a tiny return in the clutter and are mostly ignored - the missile then flies on and misses (nothing makes it hit afterwards). */
  /** 1 = the target shows its broadside to (fx,fz), 0 = it is bow-on / stern-on (the narrowest, hardest target) */
  function aspectOf(fx, fz, t) { return Math.abs(Math.sin(wrapPi(t.st.hdg - Math.atan2(t.st.x - fx, t.st.z - fz)))); }
  function seekerSees(m, o) {
    if (!m.sees) m.sees = new Map();
    let v = m.sees.get(o.id);
    if (v === undefined) {
      const len = o.def.length, bonus = m.spec.guid === "ir" ? 0.1 : 0;
      const p = clamp((len - 22) / 70 + bonus, 0.04, 0.96) * (0.72 + 0.28 * aspectOf(m.x, m.z, o));        // a ship seen end-on returns less: harder for the seeker to pick out
      v = rnd() < p; m.sees.set(o.id, v);
    }
    return v;
  }
  function stepMissiles(match, now, dt) {
    const FIX_EVERY = 3.5;
    for (let i = match.missiles.length - 1; i >= 0; i--) {
      const m = match.missiles[i], sp = m.spec;
      let done = false;
      // ---- guidance data: the launcher's picture of the target. It is refreshed while the target is SPOTTED by the team (radar!) and the missile is still blind
      const tgt0 = match.ships.get(m.tid);
      m.fixT += dt;
      if (!m.seek && tgt0 && tgt0.alive && m.fixT >= FIX_EVERY && spottedBy(tgt0, m.team, now)) { const tv = velOf(tgt0); m.fixX = tgt0.st.x; m.fixZ = tgt0.st.z; m.fixVx = tv.x; m.fixVz = tv.z; m.fixT = 0; }
      const k = m.age + 0.0;
      const px = m.fixX + m.fixVx * m.fixT, pz = m.fixZ + m.fixVz * m.fixT;                 // dead reckoning of the target from the last fix
      const dPt = Math.hypot(px - m.x, pz - m.z);
      let ax = px, az = pz;
      // ---- terminal seeker
      let locked = null;
      if (dPt < sp.seekR * 1.15 || m.seek) {
        if (!m.seek && tgt0 && tgt0.alive && !seekerSees(m, tgt0)) m.hdg += (rnd() < 0.5 ? -1 : 1) * (0.03 + 0.07 * rnd());      // the seeker never found the aimed ship: the missile goes past the dead-reckoned point
        m.seek = true;
        let bs = 1e9;
        for (const o of match.ships.values()) {
          if (!o.alive || o.team === m.team) continue;
          const d = Math.hypot(o.st.x - m.x, o.st.z - m.z); if (d > sp.seekR * 1.25) continue;
          if (!seekerSees(m, o)) continue;                      // too small / too low a return: the seeker ignores it (the missile may fly past, like the real ones do)
          const ang = Math.abs(wrapPi(Math.atan2(o.st.x - m.x, o.st.z - m.z) - m.hdg)); if (ang > sp.cone * (m.lockId === o.id ? 1.6 : 1)) continue;
          const sc = ang + d / 20000 - (m.lockId === o.id ? 0.2 : 0) - (o.id === m.tid ? 0.04 : 0);
          if (sc < bs) { bs = sc; locked = o; }
        }
        if (locked) { m.lockId = locked.id; const tv = velOf(locked), tgo = Math.hypot(locked.st.x - m.x, locked.st.z - m.z) / m.v; ax = locked.st.x + tv.x * tgo * 0.9; az = locked.st.z + tv.z * tgo * 0.9; }
        else { m.lockId = null; ax = m.x + Math.sin(m.hdg) * 500; az = m.z + Math.cos(m.hdg) * 500; }    // seeker found nothing in the cone: it flies on straight
      }
      const want = Math.atan2(ax - m.x, az - m.z);
      m.hdg += clamp(wrapPi(want - m.hdg), -sp.turn * dt, sp.turn * dt);
      // ---- flight profile (altitude: the AA and the radar horizon care about it)
      let gy = sp.alt;
      if (sp.prof === "high") gy = m.seek ? 6 : sp.alt;
      else if (sp.prof === "mixed") gy = (m.seek || dPt < sp.seekR * 1.8) ? Math.min(sp.alt, 7) : sp.alt;
      m.y += clamp(gy - m.y, -120 * dt, 90 * dt);
      const ox = m.x, oz = m.z;
      m.x += Math.sin(m.hdg) * m.v * dt; m.z += Math.cos(m.hdg) * m.v * dt; m.dist += m.v * dt; m.age += dt;
      void k;
      // ---- close-in defence of the ship it is going for (and of friends near it) in the last 2.2 km: sea-skimmers are hard to see, high divers are easy
      const near = locked || tgt0;
      if (near && near.alive) {
        const d = Math.hypot(near.st.x - m.x, near.st.z - m.z), reach = 2200 * (m.y > 60 ? 1.35 : 1);
        if (d < reach) {
          // close-in defence: ONE roll per missile when it enters the defended zone (the old per-tick chance shot down 95 % of the missiles aimed at any
          // modern ship). The chance is capped, so a salvo always has a real chance to get through; a kill happens at a random point of the final approach.
          if (m.aaDie === undefined) {
            let sc = aaScoreOf(near);
            for (const o of match.ships.values()) if (o.alive && o.team === near.team && o !== near && Math.hypot(o.st.x - near.st.x, o.st.z - near.st.z) < 1400) sc += aaScoreOf(o) * 0.5;
            const pk = clamp(0.07 * sc * sp.aaK, 0, 0.58);
            m.aaDie = rnd() < pk ? reach * (0.12 + 0.7 * rnd()) : -1;
          }
          if (m.aaDie >= 0 && d <= m.aaDie) { match.ev.push(["mx", m.id, r1(m.x), r1(m.z)]); match.missiles.splice(i, 1); continue; }
        }
      }
      // ---- impact: the first enemy ship on its path
      for (const t of match.ships.values()) {
        if (!t.alive || t.team === m.team) continue;
        const hit = segmentHitsShip(t.st, t.def, ox, match.waterY + 5, oz, m.x, match.waterY + 5, m.z, match.waterY);
        if (!hit) continue;
        const kk = armourDamageMult(m.warhead * 0.45, t.def.armor * 0.55, "he");
        const owner = match.ships.get(m.owner);
        const dmg = Math.round(m.dmg * kk * (0.9 + rnd() * 0.2));
        const dealt = damageShip(match, t, owner, dmg, now, "missile");
        if (dealt > 0) {
          if (sp.alt <= 10 && rnd() < 0.8) {                       // a sea-skimmer strikes at the waterline: a big hole (and the neighbours)
            const hs = torpedoHoleSize(t.def, m.warhead * 0.3);
            addTorpedoHole(t.fl, t.def, hit.localZ, hit.localX, hs);
            match.ev.push(["hl", t.netIdx, r1(hit.localX), r1(hit.localZ), -1, r2(hs)]);
          } else {                                                 // any other hit: blast and splinters open the seams just above the waterline
            const hs = missileHoleSize(t.def, m.warhead);
            addHole(t.fl, t.def, hit.localZ, hit.localX, hs);
            match.ev.push(["hl", t.netIdx, r1(hit.localX), r1(hit.localZ), r1(t.def.freeboard * 0.5), r2(hs)]);
          }
        }
        if (dealt > 0) { const wl = list => list.length && applyModDamage(match, t, owner, list, now); wl(blastVsModules(t.def, [hit.localZ, hit.localX, 5], m.warhead * 2.2, 2.5 + 0.55 * Math.sqrt(m.warhead))); }
        match.ev.push(["mh", r1(m.x), r1(match.waterY + 5), r1(m.z), dmg, t.netIdx, owner ? owner.netIdx : -1]);
        done = true; break;
      }
      if (!done && (m.dist > m.range || match.field.dist(m.x, m.z) < 10)) done = true;
      if (done) { match.ev.push(["mx", m.id, r1(m.x), r1(m.z)]); match.missiles.splice(i, 1); }
    }
  }

  // ---- spotting: what the team can see. Eyes (the target's size), radar (the radar of every ship of the team) and the flash of the guns / launchers.
  const SPOT_HOLD_MS = 3000;
  function stepSpotting(match, now) {
    const news = {}; if (!match.spotMsgAt) match.spotMsgAt = {};
    for (const team of ["blue", "red"]) {
      for (const E of match.ships.values()) {
        if (E.team === team || !E.alive) continue;
        let seen = null;
        const vis = getShipSpotRange(E.def) * (now < E.revealUntil ? 1.5 : 1) * (E.st.u < 1 && E.def.cls === "pt" ? 0.9 : 1);
        for (const F of match.ships.values()) {                                   // every ship of the team is an observer: humans AND bots
          if (F.team !== team || !F.alive) continue;
          const d = Math.hypot(E.st.x - F.st.x, E.st.z - F.st.z);
          if (d <= vis || (F.radarId && radarAlive(F.def, F.fl.mods) && radarSees(F.radarId, E.def.length, E.def.cls, d))) { seen = F; break; }
        }
        if (seen) {
          if (E.spotUntil[team] <= now) (news[team] || (news[team] = [])).push({ E, F: seen });      // a NEW contact for the team
          E.spotUntil[team] = now + SPOT_HOLD_MS;
        }
      }
    }
    for (const team of ["blue", "red"]) {                                         // tell the human players of the team about contacts found by their mates (bots included)
      const list = news[team]; if (!list || !list.length || now < (match.spotMsgAt[team] || 0)) continue;
      match.spotMsgAt[team] = now + 4000;
      for (const h of match.ships.values()) {
        if (h.isBot || h.team !== team) continue;
        const s = sessions.get(h.sessionId); if (!s) continue;
        const mates = list.filter((n) => n.F !== h).slice(0, 3);
        if (!mates.length) continue;
        sendJson(s.ws, { type: "nv_msg", text: "SPOTTED: " + mates.map((n) => `${n.E.def.name} (by ${n.F.isBot ? n.F.name.replace(/ \[BOT\]$/, "") : n.F.name})`).join(", "), color: "#fbbf24" });
      }
    }
  }
  function visibleTo(match, e, team, now) { return e.team === team || e.spotUntil[team] > now || (!e.alive && e.deadAt && now - e.deadAt < 14000 && e.spotUntil[team] > e.deadAt - 1000); }

  // ship <-> ship collisions: three circles along each hull; push apart, trade momentum, ram damage
  function stepCollisions(match, now) {
    const list = []; for (const e of match.ships.values()) if (e.alive) list.push(e);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const A = list[a], B = list[b];
      const rr = (A.def.length + B.def.length) * 0.5;
      const dx = B.st.x - A.st.x, dz = B.st.z - A.st.z;
      if (dx * dx + dz * dz > rr * rr) continue;
      const fa = fwd(A.st), fb = fwd(B.st);
      let bestPen = 0, nx = 0, nz = 0;
      for (const ka of [-0.33, 0, 0.33]) for (const kb of [-0.33, 0, 0.33]) {
        const ax = A.st.x + fa.x * ka * A.def.length, az = A.st.z + fa.z * ka * A.def.length;
        const bx = B.st.x + fb.x * kb * B.def.length, bz = B.st.z + fb.z * kb * B.def.length;
        const ra = Math.max(A.def.beam * 0.5, A.def.length * 0.1), rb = Math.max(B.def.beam * 0.5, B.def.length * 0.1);
        const ddx = bx - ax, ddz = bz - az, d = Math.hypot(ddx, ddz) || 0.01;
        const pen = ra + rb - d;
        if (pen > bestPen) { bestPen = pen; nx = ddx / d; nz = ddz / d; }
      }
      if (bestPen <= 0) continue;
      const mA = A.def.mass, mB = B.def.mass, sum = mA + mB;
      A.st.x -= nx * bestPen * (mB / sum); A.st.z -= nz * bestPen * (mB / sum);
      B.st.x += nx * bestPen * (mA / sum); B.st.z += nz * bestPen * (mA / sum);
      const va = velOf(A), vb = velOf(B);
      const rel = (vb.x - va.x) * nx + (vb.z - va.z) * nz;       // closing speed is negative
      if (rel < -0.5) {
        const vrel = -rel;
        const mRed = (mA * mB) / sum;
        const base = 0.0012 * (mRed / 1000) * vrel * vrel;
        const dA = Math.min(base * (mB / sum) * 2, A.maxHp * 0.3), dB = Math.min(base * (mA / sum) * 2, B.maxHp * 0.3);
        if (now - (A.lastRam || 0) > 700) { A.lastRam = now; B.lastRam = now; damageShip(match, A, B.isBot ? null : B, dA, now, "ram"); damageShip(match, B, A.isBot ? null : A, dB, now, "ram"); ramHole(A, B, dA, nx, nz); ramHole(B, A, dB, -nx, -nz); match.ev.push(["ht", r1((A.st.x + B.st.x) / 2), r1(match.waterY + 3), r1((A.st.z + B.st.z) / 2), 2, 150, -1, 0]); }
        A.st.u *= 1 - 0.35 * (mB / sum); B.st.u *= 1 - 0.35 * (mA / sum);
      }
    }
  }

  // ================================================================== resupply (rearm + repair) ==================================================================
  // Own base: any time (short anti-spam delay). Spots captured by the own team: once per MINUTE per ship and per spot (another ship of the team has its own timer).
  function zoneList(match, e) {
    const R = NAVAL_CONFIG.resupply, out = [];
    for (const z of match.zones) if (z.team === e.team) out.push({ id: z.id, kind: "base", x: z.x, z: z.z, r: z.r, cdSec: R.baseCooldownSec });
    for (const sp of match.spots) if (sp.owner === e.team) out.push({ id: "spot_" + sp.id, kind: "spot", x: sp.x, z: sp.z, r: NAVAL_CONFIG.captureRadius * R.spotRadiusFrac, cdSec: R.spotCooldownSec, name: sp.name });
    return out;
  }
  function zoneAt(match, e) {
    for (const z of zoneList(match, e)) if (Math.hypot(e.st.x - z.x, e.st.z - z.z) <= z.r) return z;
    return null;
  }
  function needsResupply(e) {
    const W = e.def.weapons;
    const asmFull = W.asm.reduce((n, m) => n + m.count, 0);
    return e.fl.holeCount > 0 || e.fl.F > 0.004 || (W.torp && e.torpLoaded < W.torp.tubes) || e.asmLeft < asmFull || e.fl.kits < (e.loadout.repair ? FLOOD.KITS : 0) || e.fl.pumpCd > 0 || needsKit(e.fl);
  }
  function startResupply(match, e, now) {
    if (!e.alive || e.rs) return false;
    const z = zoneAt(match, e);
    if (!z) return false;
    if ((e.rsCd[z.id] || 0) > now) return false;
    if (Math.abs(e.st.u) > NAVAL_CONFIG.resupply.maxSpeedFrac * e.def.maxSpeed) return false;
    if (!needsResupply(e)) return false;
    e.rs = { id: z.id, kind: z.kind, cdSec: z.cdSec, t0: now };
    return true;
  }
  function stepResupply(match, e, now) {
    const R = NAVAL_CONFIG.resupply;
    if (!e.rs) return;
    const z = zoneAt(match, e);
    const stillOk = e.alive && z && z.id === e.rs.id && Math.abs(e.st.u) <= R.maxSpeedFrac * e.def.maxSpeed;
    if (!stillOk) { e.rs = null; return; }
    if (now - e.rs.t0 < R.channelSec * 1000) return;
    // done: torpedoes + missiles back to full, a part of the hit points repaired
    const W = e.def.weapons;
    if (W.torp) initTorpMounts(e);
    e.asmLeft = W.asm.reduce((n, m) => n + m.count, 0); e.asmCd = 0;
    for (let i = 0; i < e.mounts.length; i++) { const g = e.def.mounts[i]._mg; if (g) { e.mounts[i].mag = g.mag; e.mounts[i].rt = 0; } }
    resupplyFlood(e.fl, 0.5, 0.4);                                   // the repair teams seal half of the holes, the pumps take 40 % of the water out
    rearmFlood(e.fl); if (!e.loadout.repair) e.fl.kits = 0;
    e.rsCd[e.rs.id] = now + e.rs.cdSec * 1000;
    e.rsCount = (e.rsCount || 0) + 1;
    match.ev.push(["rs", e.netIdx]);
    if (!e.isBot) { const s = sessions.get(e.sessionId); if (s) sendJson(s.ws, { type: "nv_msg", text: `Resupplied: ${e.rs.kind === "base" ? "base" : "captured point"} (${e.rs.cdSec}s until the next one here)`, color: "#4ade80" }); }
    e.rs = null;
  }
  // what the HUD of a human needs: [zoneId, kind, cooldown s (0 = ready), channel progress 0..1] or 0
  function resupplyInfo(match, e, now) {
    if (!e.alive) return 0;
    const z = zoneAt(match, e); if (!z) return 0;
    const cd = Math.max(0, ((e.rsCd[z.id] || 0) - now) / 1000);
    const pr = e.rs ? Math.min(1, (now - e.rs.t0) / (NAVAL_CONFIG.resupply.channelSec * 1000)) : 0;
    return [z.id, z.kind === "base" ? 0 : 1, r1(cd), r2(pr), needsResupply(e) ? 1 : 0];
  }

  // ================================================================== capture & victory ==================================================================
  function stepCapture(match, now, dt) {
    const R = NAVAL_CONFIG.captureRadius;
    for (const sp of match.spots) {
      let nb = 0, nr = 0; const contributors = [];
      for (const e of match.ships.values()) {
        if (!e.alive) continue;
        if (Math.hypot(e.st.x - sp.x, e.st.z - sp.z) <= R) { if (e.team === "blue") nb++; else nr++; contributors.push(e); }
      }
      if (nb > 0 && nr === 0) sp.v = Math.min(1, sp.v + (Math.pow(nb, 0.6) / NAVAL_CONFIG.captureTimeSec) * dt);
      else if (nr > 0 && nb === 0) sp.v = Math.max(-1, sp.v - (Math.pow(nr, 0.6) / NAVAL_CONFIG.captureTimeSec) * dt);
      const prev = sp.owner;
      if (sp.v >= 0.999) sp.owner = "blue"; else if (sp.v <= -0.999) sp.owner = "red";
      else if (sp.owner === "blue" && sp.v < 0) sp.owner = null; else if (sp.owner === "red" && sp.v > 0) sp.owner = null;
      if (sp.owner !== prev) {
        for (const s of humansOf(match)) sendJson(s.ws, { type: "nv_msg", text: sp.owner ? `${sp.owner.toUpperCase()} captured ${sp.name}` : `${sp.name} is neutral`, color: sp.owner === s.team ? "#4ade80" : "#fb7185" });
        if (sp.owner) for (const e of contributors) if (e.team === sp.owner) { e.captureTicks += 4; award(match, e, 90, 110); }
      }
      if (sp.owner) match.points[sp.owner] += NAVAL_CONFIG.pointsPerSpotPerSec * dt;
    }
  }
  function checkVictory(match, now) {
    if (match.ended) return;
    const P = match.points, Tk = match.tickets;
    const alive = { blue: 0, red: 0 };
    for (const e of match.ships.values()) if (!e.benched && (e.alive || (e.spawned && Tk[e.team] > 0))) alive[e.team]++;
    let winner = null, reason = "";
    if (P.blue >= NAVAL_CONFIG.pointsToWin && P.red >= NAVAL_CONFIG.pointsToWin) { winner = P.blue >= P.red ? "blue" : "red"; reason = "Points limit"; }
    else if (P.blue >= NAVAL_CONFIG.pointsToWin) { winner = "blue"; reason = "Points limit"; }
    else if (P.red >= NAVAL_CONFIG.pointsToWin) { winner = "red"; reason = "Points limit"; }
    else if (alive.blue === 0 && alive.red === 0) { winner = P.blue >= P.red ? "blue" : "red"; reason = "Both fleets sunk"; }
    else if (alive.blue === 0) { winner = "red"; reason = "Enemy fleet destroyed"; }
    else if (alive.red === 0) { winner = "blue"; reason = "Enemy fleet destroyed"; }
    else if (now >= match.endsAt) { winner = P.blue === P.red ? "draw" : P.blue > P.red ? "blue" : "red"; reason = "Time limit"; }
    if (winner) finishMatch(match, winner, reason, now);
  }

  // ================================================================== end of match & settlement ==================================================================
  function settleShip(match, e, won, draw, early) {
    const zero = { rewardSilver: 0, completionSilver: 0, xpApplied: 0, effInfo: { eff: 0, reason: "" }, researchTargetId: null, researchTargetName: null, researchCompleted: false, repairBill: 0, isBroken: false };
    if (e.isBot || e.settled) return zero;
    e.settled = true;
    const s = sessions.get(e.sessionId); if (!s) return zero;
    if (!e.spawned || e.benched) return { ...zero, effInfo: { eff: 0, reason: "Did not deploy" } };
    const prof = s.acc.profile, sp = profOf(s), isDev = isDevAccountName(s.acc.nameLower), def = e.def;
    let completionSilver = 0, completionXp = 0;
    if (!early) {
      const bs = won ? 260 : draw ? 160 : 110, bx = won ? 220 : draw ? 140 : 95;
      completionSilver = Math.max(20, Math.round(bs * (def.silverMult || 1) * match.rewardMult));
      completionXp = Math.max(15, Math.round(bx * match.rewardMult));
      prof.credits = (prof.credits || 0) + completionSilver;
      if (won && !match.isBotMode) { prof.wins = (prof.wins || 0) + 1; sp.stats.wins++; }
    }
    sp.stats.kills += e.kills; sp.stats.deaths += e.deaths; sp.stats.captures += e.captureTicks > 0 ? 1 : 0;
    const totalRawXp = Math.max(0, e.matchRawXp + completionXp);
    let targetId = sp.researchTargets[def.nation] || null;
    if (!targetId || !canResearchShip(sp, SHIPS[targetId])) {
      targetId = findAutoResearchShip(sp, def.nation, def.cls);
      if (targetId) sp.researchTargets[def.nation] = targetId; else delete sp.researchTargets[def.nation];
    }
    const itemRes = isDev ? null : applyShipItemXp(sp, def, totalRawXp, Boolean(targetId && SHIPS[targetId]), false);
    const xpForShips = itemRes ? Math.max(0, itemRes.leftover) : totalRawXp;
    let xpApplied = 0, researchCompleted = false;
    let effInfo = { eff: 0, reason: isDev ? "DEV Account — All ships unlocked" : "All ships in nation researched" };
    if (!isDev && targetId && SHIPS[targetId] && totalRawXp > 0) {
      const tdef = SHIPS[targetId];
      effInfo = calcShipResearchEfficiency(def, tdef);
      xpApplied = Math.max(0, Math.round(xpForShips * effInfo.eff));
      const nx = Math.min(tdef.xpCost, (sp.researchXp[targetId] || 0) + xpApplied);
      sp.researchXp[targetId] = nx;
      if (nx >= tdef.xpCost && !sp.researched.includes(targetId)) {
        sp.researched.push(targetId); researchCompleted = true;
        const nxt = findAutoResearchShip(sp, def.nation, tdef.cls);
        if (nxt) sp.researchTargets[def.nation] = nxt; else delete sp.researchTargets[def.nation];
      }
    }
    let repairBill = 0, isBroken = false;
    if (!isDev && !def.starter && def.repairCost > 0) {
      const lost = e.alive ? clamp(1 - e.hp / Math.max(1, e.maxHp), 0, 1) : 1;
      const f = clamp(e.deaths * 0.52 + lost * 0.48, 0, 1.45);
      if (f > 0.08) repairBill = calcShipRepairCost(def, f);
      if (repairBill > 0) {
        if ((prof.credits || 0) >= repairBill) { prof.credits -= repairBill; delete sp.broken[def.id]; }
        else { sp.broken[def.id] = repairBill; isBroken = true; }
      }
    }
    markDirty();
    return { rewardSilver: e.matchSilver + completionSilver, completionSilver, xpApplied, effInfo, researchTargetId: targetId, researchTargetName: targetId && SHIPS[targetId] ? SHIPS[targetId].name : null, researchCompleted, repairBill, isBroken, itemXp: itemRes ? itemRes.applied : 0, itemName: itemRes ? itemRes.itemName : null, itemUnlocked: itemRes ? itemRes.unlocked : false };
  }

  function finishMatch(match, winner, reason, now) {
    if (match.ended) return;
    match.ended = true;
    const rows = Array.from(match.ships.values()).map((e) => ({ name: e.name, team: e.team, ship: e.def.name, kills: e.kills, assists: e.assists, deaths: e.deaths, dmg: Math.round(e.dmgDealt), bot: e.isBot && match.isBotMode ? 1 : 0 }))
      .sort((a, b) => (b.kills * 120 + b.assists * 50 + b.dmg * 0.02) - (a.kills * 120 + a.assists * 50 + a.dmg * 0.02));
    for (const e of match.ships.values()) {
      if (e.isBot) continue;
      const s = sessions.get(e.sessionId); if (!s) continue;
      const won = winner === e.team, draw = winner === "draw";
      const r = settleShip(match, e, won, draw, false);
      s.navalMatchId = null;
      sendJson(s.ws, {
        type: "nv_match_end", winner, reason, reward: r.rewardSilver, completionSilver: r.completionSilver, xpApplied: r.xpApplied, effInfo: r.effInfo,
        researchTargetId: r.researchTargetId, researchTargetName: r.researchTargetName, researchCompleted: r.researchCompleted,
        repairBill: r.repairBill, isBroken: r.isBroken, itemXp: r.itemXp, itemName: r.itemName, itemUnlocked: r.itemUnlocked, isBotMode: match.isBotMode, points: [Math.round(match.points.blue), Math.round(match.points.red)],
        tickets: [match.tickets.blue, match.tickets.red], team: e.team, scoreboard: rows
      });
      syncProfile(s);
    }
    markDirty();
    ctx.saveNow && ctx.saveNow();
  }
  // a human leaves a running match: the ship becomes a bot (so the team keeps its size) and the pilot is settled without the completion bonus
  function detachHuman(s, now) {
    const match = s.navalMatchId ? matches.get(s.navalMatchId) : null;
    s.navalMatchId = null;
    if (!match || match.ended) return null;
    const e = match.ships.get(s.id); if (!e) return null;
    const r = settleShip(match, e, false, false, true);
    e.isBot = true; e.sessionId = null; e.clientLoaded = true;
    if (match.isBotMode) e.name = `${e.name.replace(/ \[BOT\]$/, "")} [BOT]`;                // PVP: the ship keeps its captain's name
    e.ai = { skill: 0.5, hunter: false, torpRunner: false, phase: 0, navX: 0, navZ: 0, targetId: null, retargetAt: 0, errX: 0, errZ: 0, errAt: 0, zigAt: 0, zigSign: 1, burstUntil: 0, pauseUntil: 0, spot: -1, spotAt: 0, nextTorpAt: 0, nextAsmAt: 0, lastHp: e.hp, evadeUntil: 0, reactAt: 0, avoidSign: 1, reverseUntil: 0 };
    if (!e.spawned) { spawnShip(match, e, now); }
    return r;
  }

  // ================================================================== bots ==================================================================
  function rangeOf(def, battery) { let r = 0; for (const m of def.mounts) if (m.battery === battery) r = Math.max(r, m.stats.range); return r; }
  function leadStraight(sx, sz, t, v) {                       // aim point for a straight runner (torpedoes / missiles) of speed v
    const tv = velOf(t); let px = t.st.x, pz = t.st.z, tt = 0;
    for (let i = 0; i < 4; i++) { tt = Math.hypot(px - sx, pz - sz) / v; px = t.st.x + tv.x * tt; pz = t.st.z + tv.z * tt; }
    return { x: px, z: pz, t: tt };
  }
  function clearHeading(match, e, desired) {
    const st = e.st, field = match.field, mg = shipMargin(e.def) * 1.35, ai = e.ai;
    const frac = Math.max(0.35, Math.abs(st.u) / e.def.maxSpeed);
    const look = Math.max(260, e.def.maxSpeed * 6 * frac + e.def.length * 1.6);
    const probe = (h) => {
      for (let k = 1; k <= 4; k++) { const d = look * k / 4, x = st.x + Math.sin(h) * d, z = st.z + Math.cos(h) * d; if (field.dist(x, z) < mg || Math.abs(x) > HALF - 320 || Math.abs(z) > HALF - 320) return false; }
      return true;
    };
    if (probe(desired)) return desired;
    for (let k = 1; k <= 9; k++) for (const sg of [ai.avoidSign, -ai.avoidSign]) { const h = desired + sg * k * 0.3; if (probe(h)) { ai.avoidSign = sg; return h; } }
    return st.hdg + Math.PI * 0.5 * ai.avoidSign;
  }
  /** ships (friends above all) are not rocks: look ahead along every candidate heading, predict where the others will be and give way to starboard first */
  function shipAvoid(match, e, desired, thr, now) {
    const st = e.st, def = e.def, ai = e.ai;
    const near = [];
    for (const o of match.ships.values()) {
      if (o === e || !o.alive) continue;
      const d = Math.hypot(o.st.x - st.x, o.st.z - st.z);
      if (d < 1100 + (def.length + o.def.length) * 0.5) near.push(o);
    }
    if (!near.length) return { h: desired, slow: false };
    const u0 = Math.max(Math.abs(st.u), def.maxSpeed * clamp(thr, 0.15, 0.6));
    // cost of a heading = how deep the predicted path of this ship sinks into the safety circle of the others (the other ship keeps its course and speed)
    const nb = near.map((o) => { const v = velOf(o); return { x: o.st.x, z: o.st.z, vx: v.x, vz: v.z, sep: (def.length + o.def.length) * 0.5 * 0.72 + 22 }; });     // computed once, not per candidate heading
    const cost = (h) => {
      const hx = Math.sin(h) * u0, hz = Math.cos(h) * u0; let c = 0;
      for (const o of nb) {
        for (let t = 2; t <= 20; t += 2) {
          const dx = o.x + o.vx * t - (st.x + hx * t), dz = o.z + o.vz * t - (st.z + hz * t), d2 = dx * dx + dz * dz;
          if (d2 < o.sep * o.sep) { const pen = 1 - Math.sqrt(d2) / o.sep; c += pen * pen * (1.4 - t / 20); }
        }
      }
      return c;
    };
    const c0 = cost(desired);
    if (c0 <= 0) return { h: desired, slow: false };
    let bh = desired, bc = c0 + 0.0;
    for (let k = 1; k <= 9; k++) for (const sg of [-1, 1]) {                    // starboard (heading decreases) first: both ships of a head-on pair pass port to port
      const h = desired + sg * k * 0.2, c = cost(h) + 0.04 * k + (sg > 0 ? 0.02 : 0);
      if (c < bc) { bc = c; bh = h; }
    }
    return { h: bh, slow: bc > 0.12 || c0 > 0.5 };
  }
  function botThink(match, e, now, live) {
    const ai = e.ai, st = e.st, def = e.def, inp = e.input, team = e.team;
    inp.b1 = false; inp.b2 = false;
    if (!live) { inp.thr = 0; inp.rud = 0; return; }
    const enemies = enemiesOf(match, e).filter((o) => o.spotUntil[team] > now);                      // bots are not omniscient: they fight what the team (humans, bots, radars) has spotted
    const rng1 = e.rng1 || 1200, rng2 = e.rng2 || 0;
    // ---- target selection
    let tgt = ai.targetId ? match.ships.get(ai.targetId) : null;
    if (tgt && (!tgt.alive || tgt.spotUntil[team] <= now)) { tgt = null; ai.targetId = null; }
    if (now >= ai.retargetAt) {
      ai.retargetAt = now + 700 + rnd() * 900;
      let best = null, bs = -1e12;
      for (const o of enemies) {
        const d = Math.hypot(o.st.x - st.x, o.st.z - st.z);
        if (!ai.hunter && d > rng1 * 1.5 + 1800 && !(def.hasAsm && d < 9500)) continue;
        const sc = -d - (o.hp / o.maxHp) * 500 + (o.id === ai.targetId ? 450 : 0) + (o.def.cls === "pt" && def.mainCal >= 100 ? -250 : 0) + (ai.hunter && def.hasTorp && o.def.cls !== "pt" ? 1500 : 0);
        if (sc > bs) { bs = sc; best = o; }
      }
      if ((best ? best.id : null) !== ai.targetId) ai.fireFrom = now + 1400 + rnd() * 2000;        // a human crew needs a moment to settle on a new target
      ai.targetId = best ? best.id : null; tgt = best;
    }
    // ---- capture spot
    if (now >= (ai.spotAt || 0)) {
      ai.spotAt = now + 4000 + rnd() * 3000;
      let bi = 0, bsc = 1e12;
      match.spots.forEach((sp, i) => {
        const d = Math.hypot(sp.x - st.x, sp.z - st.z);
        let sc = d + (sp.owner === team ? 3200 : 0) + ((e.slot * 7 + i * 5) % 3) * 900 - (sp.owner && sp.owner !== team ? 600 : 0);
        if (sc < bsc) { bsc = sc; bi = i; }
      });
      ai.spot = bi;
    }
    const spot = match.spots[Math.max(0, ai.spot)];
    let gx = spot.x, gz = spot.z, thr = 1.0;
    const dSpot = Math.hypot(spot.x - st.x, spot.z - st.z);
    const R = NAVAL_CONFIG.captureRadius;
    if (dSpot < R * 0.62) {          // on the spot: slow orbit inside the circle
      const a = Math.atan2(st.x - spot.x, st.z - spot.z) + (e.slot % 2 ? 0.7 : -0.7);
      gx = spot.x + Math.sin(a) * R * 0.38; gz = spot.z + Math.cos(a) * R * 0.38;
      thr = def.cls === "pt" ? 0.5 : 0.4;
    }
    // ---- resupply trip: a damaged ship / one out of missiles retreats to the nearest base or captured point that is off cooldown
    {
      const mods = e.fl.mods, nDead = modsDeadCount(mods), mainsDead = def.mounts.every((m, i) => m.group === "aa" || mods[i].dead);
      const needHp = e.hp < e.maxHp * 0.5 || nDead >= Math.max(2, Math.ceil(mods.length * 0.3)) || mainsDead || (e.fl.kits === 0 && (e.fl.holeCount > 2 || nDead > 0)), needAsm = def.weapons.asm.length > 0 && e.asmLeft === 0;
      if (ai.rsGoal && !(needHp || needAsm)) ai.rsGoal = null;
      if (!ai.rsGoal && (needHp || needAsm) && now >= (ai.rsTryAt || 0)) {
        ai.rsTryAt = now + 6000;
        let bz = null, bd = 9500;
        for (const z of zoneList(match, e)) { if ((e.rsCd[z.id] || 0) > now) continue; const d = Math.hypot(z.x - st.x, z.z - st.z); if (d < bd) { bd = d; bz = z; } }
        if (bz) ai.rsGoal = bz;
      }
      if (ai.rsGoal) {
        const z = ai.rsGoal, d = Math.hypot(z.x - st.x, z.z - st.z);
        if ((e.rsCd[z.id] || 0) > now || !zoneList(match, e).some((q) => q.id === z.id)) ai.rsGoal = null;
        else { gx = z.x; gz = z.z; if (d < z.r * 0.85) { thr = 0.15; startResupply(match, e, now); } }
      }
    }
    // ---- combat
    let dT = 1e9, lp = null;
    if (tgt) {
      dT = Math.hypot(tgt.st.x - st.x, tgt.st.z - st.z);
      const m1 = def.mounts.find((m) => m.battery === 1);
      const v = (m1 ? m1.stats.muzzleV : 800) * Math.exp(-(m1 ? m1.stats.k : 0) * dT * 0.5);       // mean speed over the flight (drag)
      const tv = velOf(tgt);
      if (!(ai.ammoAt > now)) {                                                      // pick the shell for this target: armour -> AP family, thin skin -> HE family
        ai.ammoAt = now + 3000;
        for (const g of ["main", "sec"]) {
          const l = e.loadout.ammo[g]; if (!l) continue;
          const want = tgt.def.armor >= 45 ? ["ap", "apc", "cpbc", "cp", "sap", "he"] : tgt.def.cls === "pt" ? ["he", "hc", "hebf"] : ["he", "hc", "hebf", "cp", "cpbc", "sap"];
          let best = 0, bi = 1e9; l.forEach((id, i) => { const w = want.indexOf(id); if (w >= 0 && w < bi) { bi = w; best = i; } });
          e.ammoSel[g] = best;
        }
      }
      const under = 0.74 + 0.20 * ai.skill;
      lp = leadPoint(st.x, st.z, tgt.st.x, tgt.st.z, tv.x * under, tv.z * under, v);
      if (now >= ai.errAt) {
        ai.errAt = now + 900 + rnd() * 900;
        const dk = Math.min(dT, 10000) / 1000, mag = (1.2 - ai.skill) * (16 + dk * 12 + dk * dk * 6) * (1 + 1.1 * Math.pow(1 - aspectOf(st.x, st.z, tgt), 1.5));     // an angled / end-on target is harder to hit
        ai.errX = gauss() * mag; ai.errZ = gauss() * mag;
      }
      inp.ax = lp.x + ai.errX; inp.az = lp.z + ai.errZ;
      // burst / pause rhythm
      if (now >= ai.burstUntil && now >= ai.pauseUntil) { ai.burstUntil = now + 1800 + rnd() * 2600; ai.pauseUntil = ai.burstUntil + 1500 + rnd() * 2300; }
      const bursting = now < ai.burstUntil && now >= (ai.fireFrom || 0);
      inp.b1 = bursting && dT <= rng1 * 0.85;
      inp.b2 = bursting && rng2 > 0 && dT <= rng2 * 0.85;
      // movement
      if (def.cls === "pt") {
        const T = def.weapons.torp ? torpStatsOf(e) : null, hasMis = e.asmLeft > 0;
        if (T && e.torpLoaded > 0 && (dT < T.range * 1.1 || ai.hunter)) {
          const tp = leadStraight(st.x, st.z, tgt, T.speed);
          gx = tp.x; gz = tp.z; thr = 1;
          // fixed racks point a little outboard of the bow: the boat turns so that the racks of one side (the ones that are loaded) point AT the target
          const tside = torpSideReady(e, ai.torpSide || (e.slot % 2 ? 1 : -1));
          if (tside !== 0) { ai.torpSide = tside; const b0 = Math.atan2(tp.x - st.x, tp.z - st.z) - tside * TORP_TRAIN.fixedOut, dd = Math.hypot(tp.x - st.x, tp.z - st.z); gx = st.x + Math.sin(b0) * dd; gz = st.z + Math.cos(b0) * dd; }
          if (tside !== 0 && dT < Math.min(T.range * 0.5, 1700) && now >= ai.nextTorpAt) {
            const rel = wrapPi(Math.atan2(tp.x - st.x, tp.z - st.z) - st.hdg) - tside * TORP_TRAIN.fixedOut;
            if (Math.abs(rel) < 0.08) { const ax = e.input.ax, az = e.input.az; e.input.ax = tp.x; e.input.az = tp.z; e.aimX = tp.x; e.aimZ = tp.z; if (fireTorpedoes(match, e, now)) { ai.nextTorpAt = now + 9000; ai.torpSide = -tside; } e.input.ax = ax; e.input.az = az; }
          }
        } else if (hasMis && dT < 8500) {
          const want = (asmSpecOf(e).range) * 0.8;
          if (dT < want * 0.85) { gx = st.x + (st.x - tgt.st.x); gz = st.z + (st.z - tgt.st.z); } else if (dT > want * 1.1) { gx = tgt.st.x; gz = tgt.st.z; } else { const a = Math.atan2(st.x - tgt.st.x, st.z - tgt.st.z) + 1.3; gx = tgt.st.x + Math.sin(a) * want; gz = tgt.st.z + Math.cos(a) * want; thr = 0.8; }
        } else if (ai.hunter && dT >= rng1 * 2.2) {
          gx = tgt.st.x; gz = tgt.st.z; thr = 1;
        } else if (dT < rng1 * 2.2) {
          const want = rng1 * 0.55;
          if (dT > want * 1.2) { gx = tgt.st.x; gz = tgt.st.z; }
          else { const a = Math.atan2(st.x - tgt.st.x, st.z - tgt.st.z) + (e.slot % 2 ? 1.0 : -1.0); gx = tgt.st.x + Math.sin(a) * want; gz = tgt.st.z + Math.cos(a) * want; }
          thr = 1;
        }
      } else {
        if (dT < rng1 * 0.42 && tgt.def.cls !== "pt") { gx = st.x + (st.x - tgt.st.x); gz = st.z + (st.z - tgt.st.z); thr = 1; }       // too close: open the distance
        else if (dT < rng1 * 1.05 && dSpot > R * 0.9) thr = Math.min(thr, 0.8);
        // torpedo run: a torpedo ship with a full load closes in on a tangent (target on the beam) until it is inside torpedo range
        const T = def.weapons.torp ? torpStatsOf(e) : null;
        if (T && ai.torpRunner && e.torpLoaded >= Math.min(def.weapons.torp.tubes, 4) && dT > T.range * 0.8 && dT < 9000) {
          const side = (e.slot % 2) ? 1 : -1;
          const a = Math.atan2(tgt.st.x - st.x, tgt.st.z - st.z) + side * 0.75;
          gx = st.x + Math.sin(a) * 1500; gz = st.z + Math.cos(a) * 1500; thr = 1;
        }
        if (T && e.torpLoaded > 0 && now >= ai.nextTorpAt && dT > 900 && dT < T.range * 0.7) {
          const tp = leadStraight(st.x, st.z, tgt, T.speed);
          { const eps = gauss() * (1.25 - ai.skill) * 0.04, cs = Math.cos(eps), sn = Math.sin(eps), rx = tp.x - st.x, rz = tp.z - st.z; tp.x = st.x + rx * cs + rz * sn; tp.z = st.z - rx * sn + rz * cs; }      // the torpedo solution is never exact
          const rel = wrapPi(Math.atan2(tp.x - st.x, tp.z - st.z) - st.hdg);
          if (Math.abs(rel) > 0.5 && Math.abs(rel) < 2.6) { e.aimX = tp.x; e.aimZ = tp.z; const ax = inp.ax, az = inp.az; inp.ax = tp.x; inp.az = tp.z; if (fireTorpedoes(match, e, now)) ai.nextTorpAt = now + 12000 + rnd() * 8000; inp.ax = ax; inp.az = az; }
        }
      }
      // missiles
      if (e.asmLeft > 0 && e.asmCd <= 0 && now >= ai.nextAsmAt && def.weapons.asm.length) {
        const spec = asmSpecOf(e);
        if (dT < spec.range * 0.8 && dT > 1400) { e.aimX = tgt.st.x; e.aimZ = tgt.st.z; if (fireMissile(match, e, now)) { ai.asmShots = (ai.asmShots || 0) + 1; if (ai.asmShots < 2 && rnd() < 0.35) ai.nextAsmAt = now + 2500; else { ai.asmShots = 0; ai.nextAsmAt = now + 14000 + rnd() * 10000; } } }
      }
    } else { inp.ax = st.x + Math.sin(st.hdg) * 3000; inp.az = st.z + Math.cos(st.hdg) * 3000; }
    if (ai.rsGoal) { const z = ai.rsGoal; gx = z.x; gz = z.z; if (Math.hypot(z.x - st.x, z.z - st.z) < z.r * 0.85) thr = 0.15; }     // a retreating ship does not hunt
    // ---- evasive zig-zag after being hit
    if (e.hp < ai.lastHp - e.maxHp * 0.015) { ai.evadeUntil = now + 4500; }
    ai.lastHp = Math.max(ai.lastHp - e.maxHp * 0.01 * DT * 10, e.hp);
    // ---- steering
    let desired = Math.atan2(gx - st.x, gz - st.z);
    { const av = shipAvoid(match, e, desired, thr, now); desired = av.h; if (av.slow) thr = Math.min(thr, 0.4); }
    desired = clearHeading(match, e, desired);
    { // weave: a ship inside the guns of an enemy never steams in a straight line (PTs jink hardest)
      let threatened = false;
      for (const o of enemies) { if (Math.hypot(o.st.x - st.x, o.st.z - st.z) < (o.rng1 || 1500) * 0.95) { threatened = true; break; } }
      if (threatened) {
        const amp = def.cls === "pt" ? 0.40 : def.cls === "dd" ? 0.20 : 0.08, per = def.cls === "pt" ? 3.4 : def.cls === "dd" ? 6 : 10;
        desired += Math.sin((now / 1000 + ai.phase) * (Math.PI * 2 / per)) * amp;
      }
    }
    if (now < ai.evadeUntil) { if (now >= ai.zigAt) { ai.zigAt = now + 1300 + rnd() * 1200; ai.zigSign = -ai.zigSign; } desired += ai.zigSign * 0.45; }
    desired = clearHeading(match, e, desired);                                                    // the weave / evasion must never steer a ship into an island or the shore
    const err = wrapPi(desired - st.hdg);
    inp.rud = clamp(err * 2.4, -1, 1);
    if (Math.abs(err) > 1.1) thr = Math.min(thr, def.cls === "pt" ? 0.8 : 0.55);
    if (match.field.dist(st.x, st.z) < shipMargin(def) * 2.2) thr = Math.min(thr, 0.6);
    // wedged against the shore: back out
    if (st.grounded && Math.abs(st.u) < 0.12 * def.maxSpeed) ai.reverseUntil = now + 2600;
    else if (now - (e.lastRam || 0) < 1500 && Math.abs(st.u) < 0.3 * def.maxSpeed) { ai.reverseUntil = now + 2200 + rnd() * 1200; ai.avoidSign = -ai.avoidSign; }     // locked bow to bow with someone: back off
    if (now < ai.reverseUntil) { thr = -0.7; inp.rud = -inp.rud || ai.avoidSign; }
    inp.thr = snapTelegraph(def, thr);
  }

  // ================================================================== weapons step (turret slew + elevation + firing) ==================================================================
  // FREE AIM: the client sends the 3D point under the crosshair (ax, ay, az) or, when it points at the sky, the ray direction (sk = 1; the point is far along the ray).
  // Every gun of the SELECTED group solves its own azimuth (inside its arc) and elevation (shell drag + gravity + muzzle height, limited by the barrel's elevation
  // range and the shell's reach). The other groups stay stowed. Bots command their guns by battery (b1 / b2) and aim at the target's deck.
  const ammoListOf = (e, group) => (e.loadout.ammo[group] && e.loadout.ammo[group].length ? e.loadout.ammo[group] : ["he"]);
  function ammoOf(e, m) {
    const g = m.group === "sec" ? "sec" : "main";
    if (m.group !== "main" && m.group !== "sec") return "he";
    const list = ammoListOf(e, g);
    let id = list[(e.ammoSel[g] | 0) % list.length];
    const a = AMMO_TYPES[id]; if (a && a.base === "ap" && m.cal < 76) id = "he";
    return id;
  }
  function stepWeapons(match, e, now, dt, live) {
    const def = e.def, inp = e.input, human = !e.isBot;
    e.aimX = inp.ax; e.aimZ = inp.az;
    const ay = Number.isFinite(inp.ay) ? inp.ay : match.waterY + 3;
    for (let mi = 0; mi < def.mounts.length; mi++) {
      const m = def.mounts[mi], ms = e.mounts[mi], st = m.stats;
      if (ms.cd > 0) ms.cd -= dt;
      const mg = m._mg;
      if (mg) {                                                   // magazine: reload when empty; a half-empty magazine is topped up slowly when the gun is idle
        if (ms.rt > 0) { ms.rt -= dt; if (ms.rt <= 0) { ms.rt = 0; ms.mag = mg.mag; } }
        else if (ms.mag < mg.mag && now - ms.lastFire > Math.max(2500, (m.perSalvo || 0) * 1700)) ms.mag = Math.min(mg.mag, ms.mag + mg.mag / (mg.reload * 3) * dt);
      }
      const ctl = human ? m.group === inp.g : true;
      const pos = mountWorld(e, m), my = match.waterY + m.y;
      // the SECONDARY battery (hotbar 2) that the player is not controlling works ON ITS OWN against an enemy that comes very close (poor accuracy: see autoTargetFor).
      // AA / light mounts (hotbar 3) NEVER fire by themselves: they shoot only while the player has selected them

      const atg = (human && !ctl && live && e.alive && m.group === "sec") ? autoTargetFor(match, e, m, pos, now) : null;
      let desired = m.center, elT = 0, inArc = false, rel = 0, theta = 0, R = 0;
      if (ctl || atg) {
        const ax = ctl ? e.aimX : atg.x, az = ctl ? e.aimZ : atg.z, ayy = ctl ? ay : atg.y;
        const dx = ax - pos.x, dz = az - pos.z;
        theta = Math.atan2(dx, dz); rel = wrapPi(theta - e.st.hdg);
        const off = wrapPi(rel - m.center);
        inArc = Math.abs(off) <= m.half;
        desired = wrapPi(m.center + clamp(off, -m.half, m.half));
        R = Math.hypot(dx, dz);
        if (ctl && inp.sk) elT = clamp(Math.atan2(ayy - my, Math.max(R, 1)), st.elMin, st.elMax);
        else if (!ctl) elT = clamp(solveElevation(st.muzzleV, st.k, Math.max(R, 20), ayy - my, st.elMin, st.elMax).el, st.elMin, st.elMax);      // automatic fire: exact solution
        else { if (!m._tab) m._tab = elevTable(st.muzzleV, st.k, st.range, st.elMin, st.elMax); elT = clamp(elevFromTable(m._tab, R, ayy - my), st.elMin, st.elMax); }
      }
      const rate = (st.traverse * Math.PI / 180) * dt;
      ms.yaw = wrapPi(ms.yaw + clamp(wrapPi(desired - ms.yaw), -rate, rate));
      const er = st.elevRate * dt;
      ms.el += clamp(elT - ms.el, -er, er);
      if (!live || !e.alive || !(ctl || atg) || !inArc || ms.rt > 0 || e.fl.mods[mi].dead) continue;
      if (ctl && !(human ? (inp.f || now < (inp.fireUntil || 0)) : (m.battery === 1 ? inp.b1 : inp.b2))) continue;
      if (R < 70 && !(ctl && inp.sk)) continue;
      const aimed = !(Math.abs(wrapPi(rel - ms.yaw)) > (m.cal >= 100 ? (ctl ? 0.05 : 0.025) : (ctl ? 0.20 : 0.08))) && !(Math.abs(ms.el - elT) > (m.cal >= 100 ? (ctl ? 0.006 : 0.0012) : 0.03));      // automatic fire waits until the mount is really on the target
      const go = () => {
        const shell = shellOf(st, ammoOf(e, m));
        fireMount(match, e, m, ms, pos, theta, Math.min(R, 1e6), shell, now, ctl ? 0 : atg.err, ctl ? 1 : AUTO_SIGMA_K, m.cal < 100 ? elT : null);
        ms.cd += m.perSalvo;
        if (ms.cd < -dt) ms.cd = 0;
        if (mg) { ms.mag -= (m.agg || m.barrels || 1); ms.lastFire = now; if (ms.mag <= 0.01) { ms.mag = 0; ms.rt = mg.reload; } }
        e.lastShotAt = now;
      };
      // every gun reloads and fires on its own clock: a gun that is ready shoots even while its neighbours are still reloading or still training.
      // (all guns start with the same cooldown, so a battery that is aimed together fires together)
      if (ms.cd > 1e-4 || !aimed) continue;
      go();
    }
  }
  // automatic close defence: the nearest enemy inside the reach of this battery (and inside the arc of the mount). The smaller the target, the worse the aim
  // (extra angular error): a big cruiser is hit most of the time, a small boat only about a third of the time.
  const AUTO_ERR = 0.001;                                            // radians of extra aiming error for a big target (tuned: see the tests)
  const AUTO_SIGMA_K = 0.6;                                          // the batteries' own dispersion is scaled (automatic fire is steadier than a gunner's snap shots)
  const AUTO_REACH = { sec: 2200, aa: 1500 };
  function autoTargetFor(match, e, m, pos, now) {
    const reach = Math.min(AUTO_REACH[m.group] || 1500, m.stats.range * 0.8);
    let best = null, bd = reach;
    for (const o of match.ships.values()) {
      if (!o.alive || o.team === e.team) continue;
      const d = Math.hypot(o.st.x - pos.x, o.st.z - pos.z);
      if (d >= bd || d < 60) continue;
      const off = wrapPi(wrapPi(Math.atan2(o.st.x - pos.x, o.st.z - pos.z) - e.st.hdg) - m.center);
      if (Math.abs(off) > m.half) continue;
      bd = d; best = o;
    }
    if (!best) return null;
    const v = velOf(best), tf = bd / Math.max(200, m.stats.muzzleV * 0.8);
    const size = clamp((best.def.length * 0.65 + best.def.beam * 1.4) / 120, 0.15, 1);        // 1 = a big cruiser, ~0.2 = a patrol boat
    return { x: best.st.x + v.x * tf, z: best.st.z + v.z * tf, y: match.waterY + best.def.freeboard * 0.5, err: AUTO_ERR / Math.pow(size, 0.9) };
  }
  function fireMount(match, e, m, ms, pos, theta, R, shell, now, extraSig = 0, sigK = 1, elFix = null) {
    const st = m.stats, v = st.muzzleV, my = match.waterY + m.y;
    const sig = Math.hypot(st.sigma * (1 + Math.min(R, st.range) / 14000) * sigK, extraSig);
    const n = m.agg ? 1 : m.barrels;
    if (m.cal >= 76) e.revealUntil = Math.max(e.revealUntil, now + 4500);                 // the flash of the guns gives a ship away
    for (let b = 0; b < n; b++) {
      const az = theta + gauss() * sig, el = (elFix != null ? elFix : ms.el) + gauss() * sig * 0.8, ce = Math.cos(el);
      const sh = { id: nextProjId++, owner: e.id, team: e.team, cal: m.cal, ap: shell.ap, x: pos.x, y: my, z: pos.z, vx: Math.sin(az) * ce * v, vy: Math.sin(el) * v, vz: Math.cos(az) * ce * v, life: 0, k: st.k, v0: v, pen0: shell.pen, pen: shell.pen, am: shell.id };
      sh.dmg = shell.dmg * (m.agg || 1) * (e.def.dmgMult || 1);
      match.shells.push(sh);
      ms.vis = (ms.vis || 0) + 1;
      if (m.cal >= 57 || !e.isBot || ms.vis % (m.agg ? 2 : 4) === 0) match.evShot.push([sh.id, sh.cal, r1(sh.x), r1(sh.y), r1(sh.z), r1(sh.vx), r1(sh.vy), r1(sh.vz), e.netIdx, shell.ap ? 1 : 0]);
    }
  }

  // ================================================================== damage control: kits and pump ==================================================================
  function useItem(match, e, item, now) {
    const s = e.isBot ? null : sessions.get(e.sessionId);
    const say = (text, color = "#facc15") => { if (s) sendJson(s.ws, { type: "nv_msg", text, color }); };
    const fl = e.fl;
    if (!e.alive || !match.live) return false;
    if (item === "repair") {
      if (!e.loadout.repair) { say("Repair kits are not installed: unlock and buy them in the shipyard (PAYLOAD)."); return false; }
      if (fl.repair) { say("A repair kit is already being used."); return false; }
      if (fl.kits <= 0) { say("No repair kits left. Resupply to get them back."); return false; }
      if (fl.kitCd > 0) { say(`The repair crews are catching their breath: ${Math.ceil(fl.kitCd)} s.`); return false; }
      if (!canUseKit(fl)) { say("Nothing to repair: no holes, the screws and every weapon are intact."); return false; }
      startKit(fl, e.def); say(`Repair kit in use (${fl.kits} left).`, "#4ade80"); return true;
    }
    if (item === "pump") {
      if (!e.loadout.pump) { say("The water pump is not installed: unlock and buy it in the shipyard (PAYLOAD)."); return false; }
      if (fl.pump) { say("The pump is already running."); return false; }
      if (fl.pumpCd > 0) { say(`The pump is cooling down: ${Math.ceil(fl.pumpCd)} s.`); return false; }
      if (!canUsePump(fl)) { say("No water aboard."); return false; }
      startPump(fl, e.def); say("Pump running.", "#4ade80"); return true;
    }
    return false;
  }
  // bots: use a kit when something is open or broken, run the pump when there is water and nothing is leaking any more
  function botMaintenance(match, e, now) {
    const fl = e.fl, ai = e.ai;
    if (!ai || now < (ai.mntAt || 0)) return;
    ai.mntAt = now + 1200 + rnd() * 2200;                                      // a crew needs a moment to notice: the bot is an intermediate player, not a script
    // damage control: a kit when something is open or broken, the pump when there is water and nothing is leaking any more
    if (!fl.repair && fl.kits > 0 && fl.kitCd <= 0 && e.loadout.repair && canUseKit(fl) && (fl.F > 0.06 || propsAlive(fl) < fl.props.length || fl.holeCount >= 3 || modsDeadCount(fl.mods) > 0)) startKit(fl, e.def);
    if (!fl.pump && fl.pumpCd <= 0 && e.loadout.pump && fl.F > 0.10 && (fl.holeCount === 0 || fl.F > 0.3)) startPump(fl, e.def);
    // magazines: swap the belts / drums of a gun that is low while the battery is not shooting (the same R key a player uses)
    if (!e.input.b1 && !e.input.b2) for (let i = 0; i < e.def.mounts.length; i++) {
      const mg = e.def.mounts[i]._mg, ms = e.mounts[i];
      if (mg && ms.rt <= 0 && ms.mag < mg.mag * 0.4 && now - ms.lastFire > 900 && !fl.mods[i].dead) ms.rt = mg.reload;
    }
  }
  function flooding(match, e, now, dt) {
    const fl = e.fl;
    const out = stepFlood(fl, e.def, dt, { sp: Math.abs(e.st.u) / e.def.maxSpeed });
    e.hp = e.maxHp * deckFrac(fl);                                          // "hull integrity" is now only the deck clearance (HUD bar, bots, repair bill)
    if (out.warn) match.ev.push(["fd", e.netIdx]);                          // the deck edge is about to go under
    if (out.founder && e.alive) {                                           // a thin sheet of water over the deck: the ship is sunk
      const atk = e.lastAtk && now - e.lastAtkAt < 180000 ? match.ships.get(e.lastAtk) : null;
      destroyShip(match, e, atk && atk.team !== e.team ? atk : null, "flood", now);
    }
  }
  function yawBiasOf(fl) {
    const n = fl.props.length; if (!n) return 0;
    let port = 0, stbd = 0; for (const q of fl.props) if (q.alive) { if (q.x > 0.01) port++; else if (q.x < -0.01) stbd++; else { port += 0.5; stbd += 0.5; } }
    return (stbd - port) / n;
  }

  // ================================================================== per-match tick ==================================================================
  // payload / skin change before the battle: the ship is rebuilt in place (same slot, same net index) and every captain gets the new look
  function refitInBriefing(match, e, s, msg, now) {
    const sp = profOf(s), id = e.shipId, hull = SHIPS[id], isDev = isDevAccountName(s.acc.nameLower);
    if (!hull || !sp.unlocked.includes(id)) return;
    let lo = null;
    if (msg.slot !== undefined && msg.slot !== null) { const list = sp.savedLoadouts && sp.savedLoadouts[id], k = Math.floor(Number(msg.slot)); if (Array.isArray(list) && k >= 0 && k < list.length) lo = list[k].lo; }
    else if (msg.loadout && typeof msg.loadout === "object") lo = msg.loadout;
    let changed = false;
    if (lo) { sp.loadouts[id] = sanitizeLoadout(sp, hull, lo, isDev); changed = true; }
    if (typeof msg.skin === "string") {
      const kid = msg.skin;
      if (kid === "default" || kid === "") { delete sp.skinEq[id]; changed = true; }
      else if (SKIN_BY_ID[kid] && ((sp.skinsOwned[id] || []).includes(kid) || isDev)) { sp.skinEq[id] = kid; changed = true; }
    }
    if (!changed) return;
    const ne = makeShip(match, { id: e.id, sessionId: e.sessionId, name: e.name, isBot: false, team: e.team, slot: e.slot, shipId: id, skin: sp.skinEq[id] || "", flag: e.flag, loadout: sanitizeLoadout(sp, hull, sp.loadouts[id], isDev) });
    match.nextIdx--; ne.netIdx = e.netIdx; ne.clientLoaded = true; ne.ready = e.ready; ne.benched = e.benched; ne.settled = e.settled; ne.lastFitAt = e.lastFitAt;
    match.ships.set(e.id, ne);                                              // same key: the roster order is kept
    if (e.benched) { ne.spawned = true; ne.alive = false; ne.waitingDeploy = false; }
    else { spawnShip(match, ne, now); ne.spawnShield = e.spawnShield; }
    markDirty(); syncProfile(s);
    const upd = { type: "nv_ship_update", idx: ne.netIdx, ship: ne.shipId, ar: ne.def.isVariant ? ne.def.armStr : "", sk: ne.skin || "", fl: ne.flag || "", mhp: ne.maxHp };
    for (const o of match.ships.values()) { if (o.isBot) continue; const so = sessions.get(o.sessionId); if (so) sendJson(so.ws, upd); }
  }
  function startBrief(match, now) {
    match.phase = "brief";
    match.liveAt = now + BRIEF_MS;
    match.endsAt = match.liveAt + NAVAL_CONFIG.matchDurationSec * 1000;
    for (const e of match.ships.values()) if (!e.spawned) spawnShip(match, e, now);
    for (const e of match.ships.values()) { if (e.isBot) continue; const s = sessions.get(e.sessionId); if (s) sendJson(s.ws, { type: "nv_brief", ms: BRIEF_MS }); }
  }
  function tickMatch(match, now) {
    const dt = DT;
    if (match.phase === "load") {
      let allIn = true;
      for (const e of match.ships.values()) if (!e.isBot && sessions.has(e.sessionId) && !e.clientLoaded) allIn = false;
      if (allIn || now - match.startedAt > 25000) startBrief(match, now);
      return;
    }
    const live = now >= match.liveAt;
    match.live = live;
    // the briefing is over: a captain who did not press READY in time stays ashore (benched) — the battle starts without him and he can join at any moment with READY
    if (live && !match.benchDone) {
      match.benchDone = true;
      for (const e of match.ships.values()) if (!e.isBot && !e.ready && e.alive && sessions.has(e.sessionId)) { e.benched = true; e.alive = false; e.respawnAt = 0; e.st.u = 0; e.input.thr = 0; e.input.rud = 0; e.input.b1 = false; e.input.b2 = false; }
    }
    // ---- respawns
    if (live) for (const e of match.ships.values()) {
      if (!e.alive && e.spawned && e.respawnAt && now >= e.respawnAt && match.tickets[e.team] > 0) {
        spawnShip(match, e, now); e.respawnAt = 0;
        if (!e.isBot) { const s = sessions.get(e.sessionId); if (s) sendJson(s.ws, { type: "nv_respawn", tickets: match.tickets[e.team] }); }
      }
    }
    // ---- ships
    const field = match.field;
    for (const e of match.ships.values()) {
      if (!e.alive) continue;
      if (e.isBot) botThink(match, e, now, live);
      else if (!live) { e.input.thr = 0; e.input.rud = 0; e.input.b1 = false; e.input.b2 = false; }
      const res = stepShipKinematics(e.st, e.def, e.input, dt, field, { speedMult: speedMultOf(e) * e.fl.speedMult, thrust: e.fl.thrustMult, yawBias: yawBiasOf(e.fl) });
      if (res.impact > 0.18 * e.def.maxSpeed && live && now - (e.lastGround || 0) > 1500) {       // running aground tears the bottom plating at the bow
        e.lastGround = now; const gi = res.impact / e.def.maxSpeed;
        addHole(e.fl, e.def, e.def.length * 0.38, (rnd() - 0.5) * e.def.beam * 0.5, clamp(gi * 6, 0.3, 4));
      }
      stepWeapons(match, e, now, dt, live);
      if (live) { flooding(match, e, now, dt); if (e.isBot && e.alive) botMaintenance(match, e, now); stepResupply(match, e, now); }
      stepTorpMounts(match, e, now, dt, live);
      if (e.asmCd > 0) e.asmCd -= dt;
    }
    // dead ships keep their turrets / bodies still, nothing to step
    stepShells(match, now, dt);
    stepTorps(match, now, dt);
    stepMissiles(match, now, dt);
    stepCollisions(match, now);
    if (match.tick4 === undefined) match.tick4 = 0;
    if ((match.tick4++ & 3) === 0) stepSpotting(match, now);
    if (live) { stepCapture(match, now, dt); checkVictory(match, now); }
  }

  // ================================================================== network ==================================================================
  function flagsOf(e, now) { return (e.alive ? 1 : 0) | (e.st.grounded ? 2 : 0) | (now - e.lastShotAt < 220 ? 4 : 0) | (now < e.spawnShield ? 8 : 0) | (e.benched ? 16 : 0); }
  function ammoSnap(e) {                       // { main: [ids..., selectedIdx], sec: [...] }
    const o = {};
    for (const g of ["main", "sec"]) { const l = e.loadout.ammo[g]; if (l && l.length) o[g] = [l, (e.ammoSel[g] | 0) % l.length]; }
    return o;
  }
  function briefCounts(match) { let n = 0, r = 0; for (const e of match.ships.values()) if (!e.isBot && sessions.has(e.sessionId)) { n++; if (e.ready) r++; } return [r, n]; }
  function broadcast(match, now) {
    const rows = [];
    for (const e of match.ships.values()) {
      rows.push([e, [e.netIdx, r1(e.st.x), r1(e.st.z), r4(e.st.hdg), r1(e.st.u), r4(e.st.r), Math.max(0, Math.round(e.hp)), flagsOf(e, now), r1(e.aimX), r1(e.aimZ), r2(e.st.thrCmd), r2(e.st.rud), r2(e.fl.pitch), r2(e.fl.roll), r2(e.fl.sink), e.tm && e.def.cls !== "pt" ? e.tm.map((m) => r2(m.yaw)) : 0]]);
    }
    const spots = match.spots.map((p) => [r2(p.v), p.owner === "blue" ? 1 : p.owner === "red" ? 2 : 0]);
    const mis = match.missiles.map((m) => [m.id, r1(m.x), r1(m.z), r2(m.hdg), Math.round(m.y), m.seek ? (m.lockId ? 2 : 1) : 0]);
    const tor = [];
    for (const t of match.torps) if (t.g !== "straight") tor.push([t.id, r1(t.x), r1(t.z), r2(hdgOf(t)), t.lockId ? 1 : (t.g === "wire" && !t.wireCut ? 2 : 0), t.lockIdx]);
    const base = {
      type: "nv_snap", t: now, ph: match.phase === "load" ? 0 : (match.live ? 2 : 1), cd: match.live ? 0 : Math.max(0, Math.ceil(((match.liveAt || now) - now) / 1000)), cm: match.live ? 0 : Math.max(0, Math.round((match.liveAt || now) - now)),
      bw: match.live ? undefined : briefCounts(match),
      tm: match.live ? Math.max(0, Math.ceil((match.endsAt - now) / 1000)) : NAVAL_CONFIG.matchDurationSec,
      pts: [Math.round(match.points.blue), Math.round(match.points.red)], tk: [match.tickets.blue, match.tickets.red], sp: spots, mis, tor,
      ev: match.ev.length ? match.ev : undefined, sh: match.evShot.length ? match.evShot : undefined
    };
    const byTeam = {};
    for (const team of ["blue", "red"]) byTeam[team] = rows.filter(([e]) => visibleTo(match, e, team, now)).map((r) => r[1]);
    for (const e of match.ships.values()) {
      if (e.isBot) continue;
      const s = sessions.get(e.sessionId); if (!s) continue;
      const T = e.def.weapons.torp;
      const msg = Object.assign({}, base, {
        s: byTeam[e.team], ry: e.ready ? 1 : 0,
        me: { bn: e.benched ? 1 : 0, rz: resupplyInfo(match, e, now), th: e.input.thr, tl: e.torpLoaded, tn: e.tm ? e.tm.map((m, j) => (torpAlive(e, torpMountsOf(e.def)[j]) ? m.loaded : -1)) : undefined, tt: r1(e.torpTimer), tr: T ? T.tubes : 0, ml: e.asmLeft, mc: r1(Math.max(0, e.asmCd)), mt: e.asmType, tq: e.torpType, rd: e.radarId, rr: radarAlive(e.def, e.fl.mods) ? ((RADAR_TYPES[e.radarId] || {}).range || 0) : 0, ta: tubesAlive(e.def, e.fl.mods), ao: asmAlive(e.def, e.fl.mods) ? 1 : 0, am: ammoSnap(e), g: e.input.g, md: [e.loadout.repair ? 1 : 0, e.loadout.pump ? 1 : 0], fl: snapFlood(e.fl), ce: e.mounts.map((m) => r2(m.el)), rl: e.mounts.map((m) => (m.rt > 0 ? r1(m.rt) : m.cd > 0 ? r1(m.cd) : 0)), mg: e.mounts.map((m, i) => unitState(e.def.mounts[i], m, e.fl.mods[i].dead)), k: e.kills, a: e.assists, d: e.deaths, dm: Math.round(e.dmgDealt), sv: e.matchSilver, xp: Math.round(e.matchRawXp), rs: e.alive ? 0 : Math.max(0, Math.ceil((e.respawnAt - now) / 1000)), cy: e.mounts.map((m) => r2(m.yaw)) }
      });
      if (s.ws.readyState === 1) sendJson(s.ws, msg);
    }
    match.ev = []; match.evShot = [];
  }

  // ================================================================== queue ==================================================================
  const QUEUE_WAIT_MS = 15000;
  // a queue entry is a whole squad (leader first): any member leaving removes the entry and tells everybody in it
  function removeFromQueue(sid) {
    const i = queue.findIndex((q) => q.sids.includes(sid));
    if (i < 0) return false;
    const q = queue.splice(i, 1)[0];
    for (const m of q.sids) { if (m === sid) continue; const ms = sessions.get(m); if (ms) sendJson(ms.ws, { type: "nv_queue", inQueue: false }); }
    return true;
  }
  const inNavalQueue = (sid) => queue.some((q) => q.sids.includes(sid));
  function tickQueue(now) {
    if (!queue.length) return;
    const oldest = queue.reduce((a, b) => (a.joinedAt <= b.joinedAt ? a : b));
    const cap = NAVAL_CONFIG.teamSize * 2;
    const compat = []; let humans = 0;
    for (const q of queue.filter((x) => Math.abs(x.tier - oldest.tier) <= 1).sort((a, b) => a.joinedAt - b.joinedAt)) { if (humans + q.sids.length > cap) continue; compat.push(q); humans += q.sids.length; }
    const ready = humans >= cap || now - oldest.joinedAt >= QUEUE_WAIT_MS;
    if (tickN % 30 === 0) for (const q of queue) for (const m of q.sids) { const s = sessions.get(m); if (s) sendJson(s.ws, { type: "nv_queue", inQueue: true, found: isDevAccountName(s.acc.nameLower) ? humans : undefined, remSec: Math.max(0, Math.ceil((oldest.joinedAt + QUEUE_WAIT_MS - now) / 1000)) }); }
    if (!ready) return;
    for (const q of compat) removeFromQueue(q.sid);
    createMatch(compat.map((q) => q.sids), false, oldest.mapId, Math.max(...compat.map((q) => q.tier)), now, oldest.weather);
  }

  // ================================================================== redeem codes (naval items) ==================================================================
  const cleanCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
  function expiresText(exp, now) {
    if (!exp || exp <= 0) return "PERMANENT";
    const totalMin = Math.max(0, Math.ceil((exp - now) / 60000));
    if (totalMin < 60) return `${totalMin}m left`;
    const h = Math.floor(totalMin / 60); if (h < 24) return `${h}h ${totalMin % 60}m left`;
    return `${Math.floor(h / 24)}d ${h % 24}h left`;
  }
  function sendAdminState(s, now) {
    const list = Array.from(codes.values()).sort((a, b) => b.createdAt - a.createdAt).map((c) => ({ ...c, left: expiresText(c.expiresAt, now), expired: c.expiresAt > 0 && now >= c.expiresAt }));
    sendJson(s.ws, { type: "nv_admin_state", codes: list });
  }
  function adminCreateCode(s, msg, now) {
    const code = cleanCode(msg.code);
    if (code.length < 3) return toast(s, "Code must be 3–24 chars (A-Z, 0-9, -, _).", "#f87171");
    const silver = Math.max(0, Math.min(10000000, Math.floor(Number(msg.silver) || 0)));
    const xp = Math.max(0, Math.min(2000000, Math.floor(Number(msg.xp) || 0)));
    let xpNation = String(msg.xpNation || "active");
    if (xpNation !== "active" && !SHIP_LIST.some((d) => d.nation === xpNation)) xpNation = "active";
    const shipId = msg.shipId && SHIPS[String(msg.shipId)] ? String(msg.shipId) : null;
    let skinKey = null;
    if (typeof msg.skinKey === "string" && msg.skinKey.includes("|")) { const [a, b] = msg.skinKey.split("|"); if (SHIPS[a] && SKIN_BY_ID[b]) skinKey = `${a}|${b}`; }
    let itemKey = null;
    if (typeof msg.itemKey === "string" && msg.itemKey.includes("|")) { const i = msg.itemKey.indexOf("|"), a = msg.itemKey.slice(0, i), k = msg.itemKey.slice(i + 1); const it = SHIPS[a] && findShipItem(SHIPS[a], k); if (it && !it.isDefault) itemKey = `${a}|${k}`; }
    if (silver <= 0 && xp <= 0 && !shipId && !skinKey && !itemKey) return toast(s, "Set at least one reward (Silver, XP, Ship, Skin or Item).", "#f87171");
    const durationMin = Math.max(0, Math.floor(Number(msg.durationMin) || 0));
    const maxUses = Math.max(0, Math.floor(Number(msg.maxUses) || 0));
    const expiresAt = durationMin > 0 ? now + durationMin * 60000 : 0;
    codes.set(code, { code, silver, xp, xpNation, shipId, skinKey, itemKey, maxUses, usedCount: 0, createdAt: now, expiresAt });
    markDirty(); if (ctx.saveNow) ctx.saveNow();
    toast(s, `Created naval code "${code}" (${expiresText(expiresAt, now)})!`, "#4ade80");
    sendAdminState(s, now);
  }
  function redeemCode(s, msg, now) {
    const fail = (m) => sendJson(s.ws, { type: "nv_redeem_result", ok: false, message: m });
    const code = cleanCode(msg.code);
    if (code.length < 3) return fail("Invalid code.");
    const entry = codes.get(code); if (!entry) return fail("Code not found.");
    if (entry.expiresAt > 0 && now >= entry.expiresAt) return fail("This code has expired.");
    if (entry.maxUses > 0 && entry.usedCount >= entry.maxUses) return fail("This code has no uses left.");
    const sp = profOf(s), prof = s.acc.profile;
    if (!Array.isArray(sp.redeemed)) sp.redeemed = [];
    if (sp.redeemed.includes(code)) return fail("You already redeemed this code.");
    const lines = [];
    if (entry.silver > 0) { prof.credits = (prof.credits || 0) + entry.silver; lines.push(`+${entry.silver.toLocaleString("en-US")} Silver`); }
    if (entry.xp > 0) {
      const nation = entry.xpNation === "active" ? (SHIPS[sp.selected] ? SHIPS[sp.selected].nation : "usa") : entry.xpNation;
      let left = entry.xp, got = 0, names = [];
      for (let guard = 0; guard < 12 && left > 0; guard++) {
        let tid = sp.researchTargets[nation] || null;
        if (!tid || !canResearchShip(sp, SHIPS[tid])) {
          tid = findAutoResearchShip(sp, nation, SHIPS[sp.selected] ? SHIPS[sp.selected].cls : "dd");
          if (tid) sp.researchTargets[nation] = tid; else { delete sp.researchTargets[nation]; break; }
        }
        const t = SHIPS[tid], have = sp.researchXp[tid] || 0, take = Math.min(left, Math.max(0, t.xpCost - have));
        sp.researchXp[tid] = have + take; left -= take; got += take;
        if (have + take >= t.xpCost) { if (!sp.researched.includes(tid)) sp.researched.push(tid); names.push(t.name); delete sp.researchTargets[nation]; }
        else break;
      }
      if (got > 0) lines.push(`+${got.toLocaleString("en-US")} research XP${names.length ? ` (${names.join(", ")} researched)` : ""}`);
      else lines.push("Research XP: nothing left to research in that nation (no XP added)");
    }
    if (entry.shipId && SHIPS[entry.shipId]) {
      const d = SHIPS[entry.shipId];
      if (sp.unlocked.includes(d.id)) { const back = d.price > 0 ? d.price : Math.max(1000, (d.tier || 1) * 1200); prof.credits = (prof.credits || 0) + back; lines.push(`Already owned ${d.name} -> +${back.toLocaleString("en-US")} Silver`); }
      else { sp.unlocked.push(d.id); if (!sp.researched.includes(d.id)) sp.researched.push(d.id); lines.push(`Ship unlocked: ${d.name}`); }
    }
    if (entry.skinKey) {
      const [a, b] = entry.skinKey.split("|"), d = SHIPS[a], k = SKIN_BY_ID[b];
      if (d && k) { const own = sp.skinsOwned[a] || (sp.skinsOwned[a] = []); if (own.includes(b)) lines.push(`Skin ${k.name} (${d.name}) already owned`); else { own.push(b); lines.push(`Skin unlocked: ${k.name} for ${d.name}`); } }
    }
    if (entry.itemKey) {
      const i = entry.itemKey.indexOf("|"), a = entry.itemKey.slice(0, i), key = entry.itemKey.slice(i + 1), d = SHIPS[a], it = d && findShipItem(d, key);
      if (it) {
        ensureShipItemProfile(sp);
        const own = sp.itemOwned[a] || (sp.itemOwned[a] = []), unl = sp.itemUnlocked[a] || (sp.itemUnlocked[a] = []);
        if (own.includes(key)) lines.push(`${it.name} (${d.name}) already owned`); else { own.push(key); if (!unl.includes(key)) unl.push(key); lines.push(`Item unlocked: ${it.name} (${d.name})`); }
        if (sp.itemTargets[a] === key) delete sp.itemTargets[a];
      }
    }
    entry.usedCount = (entry.usedCount || 0) + 1; sp.redeemed.push(code);
    if (sp.redeemed.length > 400) sp.redeemed = sp.redeemed.slice(-400);
    markDirty(); if (ctx.saveNow) ctx.saveNow();
    const message = lines.length ? lines.join(" • ") : "Code redeemed.";
    sendJson(s.ws, { type: "nv_redeem_result", ok: true, message });
    toast(s, `🎁 Code ${code}: ${message}`, "#4ade80");
    syncProfile(s);
  }

  function busyReason(s) {
    if (s.navalMatchId && matches.has(s.navalMatchId)) return "You are already in a naval match.";
    if (inNavalQueue(s.id)) return "You are already in the naval queue.";
    const r = ctx.isBusyInAir ? ctx.isBusyInAir(s) : null;
    return r || null;
  }
  // the group that sails together: the player alone, or the whole squad (only its leader may start; every member needs a ready ship and no other battle)
  function squadGroup(s, what) {
    const sq = ctx.getSquadOf ? ctx.getSquadOf(s) : null;
    if (sq && sq.leaderSid !== s.id) return { err: `Only the Squad Leader can ${what}!` };
    const sids = sq ? [s.id].concat(sq.members.filter((m) => m !== s.id && sessions.has(m))) : [s.id];
    let tier = 1;
    for (const sid of sids) {
      const ms = sessions.get(sid); if (!ms) continue;
      if (sid !== s.id && !ms.navalYard) return { err: `${ms.acc.name} is not in the Naval Shipyard (mode select -> Naval).` };
      const b = busyReason(ms); if (b) return { err: sid === s.id ? b : `${ms.acc.name}: ${b}` };
      const r = checkReady(ms); if (r) return { err: sid === s.id ? r : `${ms.acc.name}: ${r}` };
      tier = Math.max(tier, SHIPS[profOf(ms).selected].tier || 1);
    }
    return { sids, tier };
  }
  function checkReady(s) {
    const sp = profOf(s), def = SHIPS[sp.selected];
    if (!def) return "No ship selected.";
    if (!sp.unlocked.includes(def.id)) return "Ship not unlocked.";
    if (sp.broken[def.id] > 0) return `${def.name} is damaged. Repair it in the shipyard first.`;
    return null;
  }

  // ================================================================== messages ==================================================================
  function handleMessage(s, msg, now) {
    const type = msg.type;
    const sp = profOf(s), prof = s.acc.profile;
    const isDev = isDevAccountName(s.acc.nameLower);
    switch (type) {
      case "nv_yard_leave": { s.navalYard = false; return; }
      case "nv_hello": {
        s.navalYard = true;
        const found = queue.reduce((n, q) => n + q.sids.length, 0) + (inNavalQueue(s.id) ? 0 : 1);
        let maps = []; try { maps = navalMapIds().map((id) => ({ id, name: getMapDef(id).name })); } catch (err) { maps = []; }
        const inQ = inNavalQueue(s.id);
        const weathers = Object.values(WEATHER).map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
        sendJson(s.ws, { type: "nv_maps", maps, weathers, isDev, queue: inQ ? { type: "nv_queue", inQueue: true, found: isDev ? found : undefined, remSec: null } : { type: "nv_queue", inQueue: false } });
        return;
      }
      case "nv_in": {
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; if (!match) return;
        const e = match.ships.get(s.id); if (!e || !e.alive) return;
        const i = e.input;
        i.thr = snapTelegraph(e.def, clamp(Number(msg.thr) || 0, -1, 1)); i.rud = clamp(Number(msg.rud) || 0, -1, 1);
        const ax = Number(msg.ax), az = Number(msg.az), ay = Number(msg.ay);
        if (Number.isFinite(ax) && Number.isFinite(az)) { i.ax = clamp(ax, -HALF - 30000, HALF + 30000); i.az = clamp(az, -HALF - 30000, HALF + 30000); }
        i.ay = Number.isFinite(ay) ? clamp(ay, match.waterY - 20, match.waterY + 12000) : match.waterY + 3;
        i.sk = !!msg.sk;
        if (typeof msg.g === "string" && ["main", "sec", "aa", "torp", "asm"].includes(msg.g)) { if (i.g !== msg.g) { i.fireUntil = 0; if (msg.g !== "torp") e.torpOrder = null; } i.g = msg.g; }
        { const fq = (Number(msg.fq) || 0) & 0xffff; if (fq !== (i.fq || 0)) { i.fq = fq; if (msg.f !== false) i.fireUntil = Date.now() + 450; } }       // every click opens a 0.45 s window of "fire when the guns bear"
        i.f = !!msg.f; i.b1 = !!msg.b1; i.b2 = !!msg.b2;
        return;
      }
      case "nv_ammo": {
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; const e = match && match.ships.get(s.id); if (!e) return;
        const g = msg.group === "sec" ? "sec" : "main", list = e.loadout.ammo[g];
        if (!list || !list.length) return;
        if (Number.isInteger(msg.idx)) e.ammoSel[g] = clamp(msg.idx, 0, list.length - 1); else e.ammoSel[g] = ((e.ammoSel[g] | 0) + 1) % list.length;
        return;
      }
      case "nv_use": {
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; const e = match && match.ships.get(s.id); if (!e) return;
        useItem(match, e, msg.item === "pump" ? "pump" : "repair", now); return;
      }
      case "nv_set_item_target": {
        const id = String(msg.shipId || ""), d = itemDefOf(sp, id), key = String(msg.key || "");
        if (!d || !sp.unlocked.includes(id)) return;
        if (!key) { delete sp.itemTargets[id]; markDirty(); syncProfile(s); return; }
        const it = findShipItem(d, key);
        if (!it || it.isDefault || isShipItemUnlocked(sp, d, it, isDev)) return toast(s, "Nothing to research there.", "#facc15");
        sp.itemTargets[id] = key; markDirty(); syncProfile(s);
        return toast(s, `${Math.round(SHIP_XP_SHARE_PCT)}% of your XP on ${d.name} now goes to ${it.name}.`, "#38bdf8");
      }
      case "nv_buy_item": {
        const id = String(msg.shipId || ""), d = itemDefOf(sp, id), key = String(msg.key || "");
        if (!d || !sp.unlocked.includes(id)) return;
        const it = findShipItem(d, key); if (!it) return;
        if (isShipItemOwned(sp, d, it, isDev)) return;
        if (!isShipItemUnlocked(sp, d, it, isDev)) return toast(s, `Research ${it.name} first (XP).`, "#facc15");
        if ((prof.credits || 0) < it.price) return toast(s, "Not enough Silver.", "#fb7185");
        prof.credits -= it.price;
        if (!sp.itemOwned[id]) sp.itemOwned[id] = [];
        sp.itemOwned[id].push(key); markDirty(); syncProfile(s);
        return toast(s, `${it.name} purchased!`, "#4ade80");
      }
      case "nv_save_loadout": {
        const id = String(msg.shipId || ""), d = SHIPS[id];
        if (!d || !sp.unlocked.includes(id)) return;
        if (busyReason(s) && s.navalMatchId) return toast(s, "You cannot change the payload during a match.", "#fb7185");
        sp.loadouts[id] = sanitizeLoadout(sp, d, msg.loadout, isDev); markDirty(); syncProfile(s); return;
      }
      case "nv_save_payload": {                                         // store a fit in a slot of this ship (slot >= length: a new one)
        const id = String(msg.shipId || ""), d = SHIPS[id];
        if (!d || !sp.unlocked.includes(id)) return;
        const list = sp.savedLoadouts[id] || (sp.savedLoadouts[id] = []);
        let slot = Math.floor(Number(msg.slot)); if (!Number.isFinite(slot) || slot < 0 || slot >= list.length) slot = list.length;
        if (slot >= MAX_SAVED_PAYLOADS) return toast(s, `You can keep ${MAX_SAVED_PAYLOADS} saved payloads per ship — delete one first.`, "#fb7185");
        const keep = list[slot] ? list[slot].name : null;
        list[slot] = { name: payloadName(msg.name || keep, slot), lo: sanitizeLoadout(sp, d, msg.loadout, isDev) };
        markDirty(); syncProfile(s); return toast(s, `Payload "${list[slot].name}" saved.`, "#4ade80");
      }
      case "nv_delete_payload": {
        const id = String(msg.shipId || ""), list = sp.savedLoadouts[id], slot = Math.floor(Number(msg.slot));
        if (!Array.isArray(list) || !(slot >= 0 && slot < list.length)) return;
        list.splice(slot, 1); if (!list.length) delete sp.savedLoadouts[id];
        markDirty(); syncProfile(s); return;
      }
      case "nv_torp": case "nv_missile": {
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; if (!match || !match.live) return;
        const e = match.ships.get(s.id); if (!e || !e.alive) return;
        const ax = Number(msg.ax), az = Number(msg.az);
        if (Number.isFinite(ax) && Number.isFinite(az)) { e.input.ax = clamp(ax, -HALF - 3000, HALF + 3000); e.input.az = clamp(az, -HALF - 3000, HALF + 3000); e.aimX = e.input.ax; e.aimZ = e.input.az; }
        const ok = type === "nv_torp" ? fireTorpedoes(match, e, now) : fireMissile(match, e, now, Number.isInteger(msg.lock) ? msg.lock : -1);
        if (!ok) sendJson(s.ws, { type: "nv_denied", what: type === "nv_torp" ? "torp" : "missile" });
        return;
      }
      case "nv_reload": {                                                                     // R: swap belts / drums of the selected battery now
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; if (!match || !match.live) return;
        const e = match.ships.get(s.id); if (!e || !e.alive) return;
        const g = String(msg.g || ""); if (g !== "main" && g !== "sec" && g !== "aa") return;
        let has = 0, n = 0;
        for (let i = 0; i < e.def.mounts.length; i++) {
          const m = e.def.mounts[i], ms = e.mounts[i], mg = m._mg;
          if (m.group !== g || !mg || e.fl.mods[i].dead) continue; has++;
          if (ms.rt > 0 || ms.mag >= mg.mag * 0.97) continue;
          ms.rt = mg.reload; ms.mag = Math.max(0, ms.mag); n++;
        }
        sendJson(s.ws, { type: "nv_msg", text: !has ? "This battery has no magazine to reload." : n ? `Reloading ${n} unit${n > 1 ? "s" : ""}…` : "Magazines are full.", color: n ? "#fbbf24" : "#94a3b8" });
        return;
      }
      case "nv_resupply": {
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; if (!match || !match.live) return;
        const e = match.ships.get(s.id); if (!e || !e.alive) return;
        if (e.rs) { e.rs = null; return; }                       // pressing again cancels
        if (!startResupply(match, e, now)) {
          const z = zoneAt(match, e);
          let why = "Resupply is only possible at your base or at a point your team has captured.";
          if (z) { if ((e.rsCd[z.id] || 0) > now) why = `Wait ${Math.ceil((e.rsCd[z.id] - now) / 1000)} s to resupply here again.`; else if (Math.abs(e.st.u) > NAVAL_CONFIG.resupply.maxSpeedFrac * e.def.maxSpeed) why = "Slow down to resupply."; else if (!needsResupply(e)) why = "Nothing to resupply."; }
          sendJson(s.ws, { type: "nv_msg", text: why, color: "#facc15" });
        }
        return;
      }
      case "nv_ready": {                                                 // READY on the briefing screen (like the aircraft's deploy_plane): everybody launches together when the countdown ends
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; const e = match && match.ships.get(s.id);
        if (!e || match.ended) return;
        if (match.live) {
          if (!e.benched) return;                                          // late READY: the captain who missed the briefing joins the running battle
          e.benched = false; e.ready = true; spawnShip(match, e, now);
          sendJson(s.ws, { type: "nv_ready_ack" }); sendJson(s.ws, { type: "nv_respawn", tickets: match.tickets[e.team] }); return;
        }
        e.ready = true; sendJson(s.ws, { type: "nv_ready_ack" }); return;
      }
      case "nv_brief_fit": {                                                // payload / skin changed on the briefing screen (or while benched)
        const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; const e = match && match.ships.get(s.id);
        if (!e || match.ended || e.isBot || !e.spawned || (match.live && !e.benched)) return;
        if (now - (e.lastFitAt || 0) < 120) return; e.lastFitAt = now;
        return refitInBriefing(match, e, s, msg, now);
      }
      case "nv_redeem": return redeemCode(s, msg, now);
      case "nv_admin_codes": { if (!isDev) return; return sendAdminState(s, now); }
      case "nv_admin_create_code": { if (!isDev) return; return adminCreateCode(s, msg, now); }
      case "nv_admin_delete_code": {
        if (!isDev) return;
        const k = String(msg.code || "").toUpperCase().trim();
        if (codes.delete(k)) { markDirty(); if (ctx.saveNow) ctx.saveNow(); toast(s, `Deleted naval code "${k}".`, "#facc15"); }
        return sendAdminState(s, now);
      }
      case "nv_client_loaded": { const match = s.navalMatchId ? matches.get(s.navalMatchId) : null; const e = match && match.ships.get(s.id); if (e) e.clientLoaded = true; return; }
      case "nv_select_ship": {
        const id = String(msg.shipId || ""); const d = SHIPS[id];
        if (!d || !sp.unlocked.includes(id)) return toast(s, "Ship not unlocked.", "#fb7185");
        if (busyReason(s)) return toast(s, busyReason(s), "#fb7185");
        sp.selected = id; markDirty(); syncProfile(s); return;
      }
      case "nv_buy_ship": {
        const id = String(msg.shipId || ""); const d = SHIPS[id];
        if (!d || sp.unlocked.includes(id)) return;
        if (!sp.researched.includes(id)) return toast(s, `Research ${d.name} first.`, "#facc15");
        if ((prof.credits || 0) < d.price) return toast(s, "Not enough Silver.", "#fb7185");
        prof.credits -= d.price; sp.unlocked.push(id); sp.selected = id; markDirty(); syncProfile(s);
        return toast(s, `${d.name} purchased!`, "#4ade80");
      }
      case "nv_buy_skin": {
        const id = String(msg.shipId || ""), kid = String(msg.skinId || ""); const d = SHIPS[id], k = SKIN_BY_ID[kid];
        if (!d || !k || !sp.unlocked.includes(id)) return toast(s, "Own the ship first.", "#fb7185");
        if (busyReason(s)) return toast(s, busyReason(s), "#fb7185");
        const owned = sp.skinsOwned[id] || (sp.skinsOwned[id] = []);
        if (owned.includes(kid)) { sp.skinEq[id] = kid; markDirty(); syncProfile(s); return; }
        const price = isDevAccountName(s.acc.nameLower) ? 0 : skinPrice(d, k);
        if ((prof.credits || 0) < price) return toast(s, "Not enough Silver.", "#fb7185");
        prof.credits -= price; owned.push(kid); sp.skinEq[id] = kid; markDirty(); syncProfile(s);
        return toast(s, `${k.name} skin purchased for ${d.name}!`, "#4ade80");
      }
      case "nv_equip_skin": {
        const id = String(msg.shipId || ""), kid = String(msg.skinId || "default"); const d = SHIPS[id];
        if (!d || !sp.unlocked.includes(id)) return;
        if (busyReason(s)) return toast(s, busyReason(s), "#fb7185");
        if (kid === "default") delete sp.skinEq[id];
        else if (SKIN_BY_ID[kid] && ((sp.skinsOwned[id] || []).includes(kid) || isDevAccountName(s.acc.nameLower))) sp.skinEq[id] = kid;
        else return toast(s, "Skin not owned.", "#fb7185");
        markDirty(); syncProfile(s); return;
      }
      case "nv_set_flag": {                                                       // free cosmetic: stern flag for one ship (or for all of them)
        const code = String(msg.code || ""); if (code !== "" && !isFlagCode(code)) return;
        if (busyReason(s)) return toast(s, busyReason(s), "#fb7185");
        if (msg.all) { sp.flagDef = code; for (const id of sp.unlocked) sp.flagEq[id] = code; }
        else { const id = String(msg.shipId || ""); if (!SHIPS[id] || !sp.unlocked.includes(id)) return; sp.flagEq[id] = code; }
        markDirty(); syncProfile(s); return;
      }
      case "nv_set_research": {
        const id = String(msg.shipId || ""); const d = SHIPS[id];
        if (!d || !canResearchShip(sp, d)) return toast(s, "That ship cannot be researched yet.", "#facc15");
        sp.researchTargets[d.nation] = id; markDirty(); syncProfile(s); return;
      }
      case "nv_repair_ship": {
        const id = String(msg.shipId || ""); const bill = sp.broken[id];
        if (!(bill > 0)) return;
        if ((prof.credits || 0) < bill) return toast(s, `Need ${bill} Silver to repair.`, "#fb7185");
        prof.credits -= bill; delete sp.broken[id]; markDirty(); syncProfile(s);
        return toast(s, `${SHIPS[id]?.name || "Ship"} repaired.`, "#4ade80");
      }
      case "nv_start_bot_mode": {
        const g = squadGroup(s, "launch a Squad vs Bots battle"); if (g.err) return toast(s, g.err, "#fb7185");
        createMatch([g.sids], true, String(msg.mapId || "random"), g.tier, now, cleanWeather(msg.weather), typeof msg.time === "string" ? msg.time : "random");
        return;
      }
      case "nv_queue_join": {
        const g = squadGroup(s, "start matchmaking"); if (g.err) return toast(s, g.err, "#fb7185");
        queue.push({ sid: s.id, sids: g.sids, joinedAt: now, tier: g.tier, mapId: String(msg.mapId || "random"), weather: cleanWeather(msg.weather) });
        for (const m of g.sids) { const ms = sessions.get(m); if (ms) sendJson(ms.ws, { type: "nv_queue", inQueue: true, found: isDevAccountName(ms.acc.nameLower) ? g.sids.length : undefined, remSec: QUEUE_WAIT_MS / 1000 }); }
        return;
      }
      case "nv_queue_leave": {
        const sq = ctx.getSquadOf ? ctx.getSquadOf(s) : null;
        if (sq && sq.leaderSid !== s.id) return toast(s, "Only the Squad Leader can cancel the squad queue.", "#facc15");
        if (removeFromQueue(s.id)) sendJson(s.ws, { type: "nv_queue", inQueue: false });
        return;
      }
      case "nv_leave": {
        removeFromQueue(s.id);
        const r = detachHuman(s, now);
        sendJson(s.ws, { type: "nv_left", reward: r ? r.rewardSilver : 0, repairBill: r ? r.repairBill : 0 });
        syncProfile(s); return;
      }
      default: return;
    }
  }

  function onClose(s) {
    if (!s) return;
    removeFromQueue(s.id);
    detachHuman(s, Date.now());
  }

  function tick(now) {
    tickN++;
    tickQueue(now);
    for (const match of matches.values()) {
      if (match.ended) { matches.delete(match.id); continue; }
      const humans = Array.from(match.ships.values()).filter((e) => !e.isBot && sessions.has(e.sessionId));
      if (!humans.length) { matches.delete(match.id); continue; }
      try {
        tickMatch(match, now);
        if (tickN % BROADCAST_EVERY === 0 && !match.ended) broadcast(match, now);
      } catch (err) { console.error("[HEAVY AIR][naval] tick error", err); matches.delete(match.id); for (const e of humans) { const s = sessions.get(e.sessionId); if (s) { s.navalMatchId = null; sendJson(s.ws, { type: "nv_left", reward: 0, repairBill: 0, error: true }); } } }
    }
  }

  // squad hooks used by gameServer.js (shared squad list: a squad works in both modes)
  const isBusy = (s) => Boolean((s.navalMatchId && matches.has(s.navalMatchId)) || inNavalQueue(s.id));
  function describeMember(s) {
    let sp = null; try { sp = profOf(s); } catch (e) { sp = null; }
    const d = sp && SHIPS[sp.selected];
    const dev = isDevAccountName(s.acc.nameLower);
    return d ? { shipId: d.id, shipName: d.name, shipTier: d.tier, shipBroken: !dev && sp.broken[d.id] > 0 } : { shipId: null, shipName: "—", shipTier: 1, shipBroken: false };
  }
  return { handleMessage, tick, onClose, matches, queue, isBusy, describeMember, leaveQueue: removeFromQueue, _createMatch: createMatch, _createArena: createArena, _tickMatch: tickMatch, _broadcast: broadcast };
}
