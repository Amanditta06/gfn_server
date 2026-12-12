// =========================================================================
// ha/gameServer.js — HEAVY AIR Authoritative Flight Combat Server (ESM)
// Tiers I–X • Pre-Match Briefing (READY) • Speed-Scaled Jet Airspawns
// Airfield AAA Defense • Bomb Payloads & Weight • Base Destruction Assists
// Dodgeable IR/Radar Missiles • Squads • Skins • DEV Admin & Redeem Codes (Part 1/2)
// =========================================================================

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  GUN_PACKAGES, ITEM_XP_SHARE, listPayloadItems, findItem, isItemUnlocked, isItemOwned, normalizeLoadout,
  resolveOwnedLoadout, resolveGunStats, applyItemXp, getStations, autoStations
} from "./payload.js";
import { createNavalModule, normalizeShipProfile } from "./navalServer.js";      // NAVAL MODE (own modules; plugged in through a handful of small hooks)

const MAX_SAVED_PAYLOADS = 5;

// ---------- hardpoint stations (see payload.js): which station still holds a bomb / missile ----------
// plane.stnLayout = stations of the airframe, plane.stnLoad = factory string for this sortie, plane.stn = chars still on the plane
function stnRecalcMask(plane) {
  let m = 0;
  const a = plane.stn || [];
  for (let i = 0; i < a.length && i < 30; i++) if (a[i] !== ".") m |= (1 << i);
  plane._stnMask = m;
}
function stnInit(plane, def) {
  const stns = getStations(def);
  plane.stnLayout = stns;
  let st = typeof plane.equippedStations === "string" && plane.equippedStations.length === stns.length ? plane.equippedStations : null;
  const cnt = (str) => { const c = { b: 0, i: 0, r: 0 }; for (const ch of str) if (c[ch] !== undefined) c[ch]++; return c; };
  if (st) { const c = cnt(st); if (c.b !== plane.maxBombs || c.i !== plane.irMax || c.r !== plane.radarMax) st = null; }
  if (!st) st = autoStations(def, plane.maxBombs || 0, plane.irMax || 0, plane.radarMax || 0);
  plane.stnLoad = st;
  stnReset(plane);
}
function stnReset(plane) { plane.stn = (plane.stnLoad || "").split(""); plane.lastStnSide = { b: 0, i: 0, r: 0 }; stnRecalcMask(plane); }
/** Remove one item of kind 'b' | 'i' | 'r' from the station it would really leave from. Returns the station (or null). */
function stnTake(plane, kind) {
  const stns = plane.stnLayout, a = plane.stn;
  if (!stns || !a) return null;
  let maxPair = 0; for (const s of stns) if (s.zone === "wing") maxPair = Math.max(maxPair, s.pair);
  const rankOf = (s) => kind === "b"
    ? (s.zone === "bay" ? s.pair : s.zone === "belly" ? 100 + s.pair : 200 + s.pair)               // bombs: bay, belly, wings inner -> outer
    : (s.zone === "wing" ? maxPair - s.pair : s.zone === "belly" ? 100 + s.pair : 200 + s.pair);     // missiles: wings outer -> inner
  let best = null, bestRank = Infinity;
  const last = plane.lastStnSide?.[kind] || 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== kind) continue;
    const s = stns[i];
    let r = rankOf(s) * 4 + (s.side !== 0 && s.side === last ? 1 : 0);   // alternate the side so the aircraft stays balanced
    if (r < bestRank) { bestRank = r; best = s; }
  }
  if (!best) return null;
  a[best.i] = ".";
  if (plane.lastStnSide) plane.lastStnSide[kind] = best.side;
  stnRecalcMask(plane);
  return best;
}
/** A broken wing takes everything hanging from it along. */
function stnSyncWings(plane) {
  const a = plane.stn, stns = plane.stnLayout;
  if (!a || !stns || !plane.parts) return;
  const lostL = (plane.parts.wingL ?? 100) <= 0, lostR = (plane.parts.wingR ?? 100) <= 0;
  if (!lostL && !lostR) return;
  let changed = false;
  for (let i = 0; i < a.length; i++) {
    const ch = a[i]; if (ch === ".") continue;
    const s = stns[i];
    if (s.zone !== "wing" || s.fixed || !((s.side < 0 && lostL) || (s.side > 0 && lostR))) continue;   // glove stations sit on the fixed wing root
    a[i] = "."; changed = true;
    if (ch === "b") plane.bombs = Math.max(0, (plane.bombs || 0) - 1);
    else if (ch === "i") plane.irCount = Math.max(0, (plane.irCount || 0) - 1);
    else if (ch === "r") plane.radarCount = Math.max(0, (plane.radarCount || 0) - 1);
  }
  if (changed) { stnRecalcMask(plane); if (plane.missileMode === "ir" && plane.irCount <= 0 && plane.radarCount > 0) plane.missileMode = "radar"; else if (plane.missileMode === "radar" && plane.radarCount <= 0 && plane.irCount > 0) plane.missileMode = "ir"; }
}
export const _stationTools = { stnInit, stnTake, stnSyncWings, stnReset };
import { resolveSpec as resolveSpecSculpt } from "./aircraftSpecs2.js";
import {
  HA_CONFIG,
  TEAM_BASES,
  MISSILE_TYPES,
  BOMB_TYPES,
  AIRCRAFT_SKINS,
  AIRCRAFT,
  AIRCRAFT_LIST,
  MAPS,
  MAP_LIST,
  getMapDef,
  getAirfieldAaRange,
  getDefaultStarterIds,
  getAircraftForTierBand,
  resolveBombLoadoutSpec,
  calcResearchEfficiency,
  calcRepairCost,
  computeBombImpactPoint,
  sampleTerrainHeight,
  sampleSurfaceHeight,
  isPointInCloud,
  isSegmentInCloud,
  resolveWeather,
  WEATHER,
  resolveTimeOfDay,
  timeSunDir,
  getTimeDef,
  hasTerrainLineOfSight,
  getSpotRangeForAircraft,
  gearMountedOnWing,
  hasFlaps,
  nextFlapStage,
  flapSpeedLimit,
  flapStageTarget,
  hasAirbrake,
  runwayRestY,
  FLAP_UP,
  FLAP_LAND,
  stepFlightKinematics,
  quatNormalize,
  quatMultiply,
  quatFromAxisAngle,
  quatFromHeading,
  quatRotateVec,
  getPlaneBasis,
  dot3,
  gunEffectiveRange, gunDamageFalloff, GUN_MAX_RANGE_K
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "HA_DATA_V1";
const TICK_RATE = 30;
const TICK_MS = 1000 / TICK_RATE;
const RL_BURST = 160;
const RL_REFILL_PER_SEC = 90;
// 0.5 s after (re)spawning an aircraft cannot be spotted, radar / IR locked, tracked by AI or shot at by the airfield flak - on the runway or in the air
const SPAWN_STEALTH_MS = 500;
const spawnShielded = (p) => Date.now() - (p.spawnAt || 0) < SPAWN_STEALTH_MS;
// Fixed-gear airframes (biplanes / triplanes and every model whose spec says gear.k = "fixed" | "spat": Stuka, Il-2, I-16 ...) cannot raise the
// wheels: [G] does nothing for them (no sound, no message about "retracting") and the flap key is driven by speed instead (see nextFlapStage).
function hasRetractableGear(def, id) {
  if (def.shape === "biplane" || def.shape === "triplane") return false;
  try {
    const S = resolveSpecSculpt(id);
    if (S && (S.bi || (S.gear && (S.gear.k === "fixed" || S.gear.k === "spat")))) return false;
  } catch (e) { /* no model spec: keep the shape rule */ }
  return true;
}
const BROADCAST_EVERY_TICKS = 2; // 15 Hz compact numeric snapshot

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "realperf.js",
  "groundFx.js",
  "mapgeo.js",
  "mapterrain.js",
  "maproads.js",
  "terrainRender.js",
  "clientNet.js",
  "clientWorld.js",
  "aircraftPaint.js",
  "aircraftModels.js",
  "aircraftModels2.js",
  "aircraftSpecs2.js",
  "aircraftSpecs.js",
  "meshOptimize.js",
  "gearAnim.js",
  "weatherFx.js",
  "particleFx.js",
  "structTex.js",
  "payload.js",
  "payloadReal.js",
  "ordnanceVis.js",
  "quality.js",
  "keybinds.js",
  "shaderBoost.js",
  "cinematic.js",
  "cinemaStudio.js",
  "studioScene.js",
  "studioCombat.js",
  "studioPlayer.js",
  "ships.js",
  "shipData.js",
  "shipBalance.js",
  "navalPhysics.js",
  "shipModels.js",
  "shipSkins.js",
  "shipRefits.js",
  "shipSkinPaint.js",
  "shipFlags.js",
  "shipGunsReal.js",
  "shipFlagMesh.js",
  "ballistics.js",
  "shipLayout.js",
  "shipItems.js",
  "shipWeapons.js",
  "shipFlood.js",
  "shipModules.js",
  "navalFx.js",
  "modeSelect.js",
  "navalYard.js",
  "navalPortTex.js",
  "navalBrief.js",
  "navalAdmin.js",
  "navalPort.js",
  "navalHud.js",
  "navalClient.js",
  "clientMain.js"
]);

// Safety net (startup, warning only): every module that a served client file imports must be listed above and present on disk,
// otherwise the browser gets a 404 for it, the module graph never loads and the login page hangs on "Connecting to Heavy Air server...".
for (const f of ALLOWED_CLIENT_FILES) {
  try {
    if (!fs.existsSync(path.join(__dirname, f))) { console.warn(`[HEAVY AIR] WARNING: ${f} is listed in ALLOWED_CLIENT_FILES but is missing from ${__dirname} (browsers will get a 404).`); continue; }
    if (!f.endsWith(".js")) continue;
    const src = fs.readFileSync(path.join(__dirname, f), "utf8");
    for (const m of src.matchAll(/from\s+["']\.\/([A-Za-z0-9_]+\.js)["']/g)) {
      if (!ALLOWED_CLIENT_FILES.has(m[1])) console.warn(`[HEAVY AIR] WARNING: ${f} imports ${m[1]}, which is not in ALLOWED_CLIENT_FILES (browsers will get a 404 and the login page will hang on "Connecting...").`);
    }
  } catch (e) { /* the check must never stop the server */ }
}

const BOT_CALLSIGNS = [
  "Baron_Otto", "Viper_Ace", "Red_Sparrow", "Hawk_Hans", "Sky_Burt",
  "Prop_Jack", "Iron_Willi", "Cloud_Sam", "Falcon_Max", "Wing_Leo",
  "Spit_Arthur", "Gustav_K", "Breeze_Tom", "Rudder_Ben"
];
// PVP fill-ins must pass for real players: no "[BOT]", no bot ids / flags, and the kind of nickname people actually type in (bot mode keeps the callsigns above).
// Server-only on purpose: the lists never reach the client, so nobody can spot a fill-in by its name.
const NICK_WORD = ["Ghost", "Maverick", "Shadow", "Viper", "Falcon", "Reaper", "Hunter", "Wolf", "Raven", "Phoenix", "Blaze", "Storm", "Ninja", "Sniper", "Rex", "Lucky",
  "Tiger", "Panther", "Cobra", "Ace", "Bandit", "Duke", "Joker", "Zeus", "Thor", "Kaiser", "Nomad", "Rogue", "Spectre", "Titan", "Frost", "Hawk", "Eagle", "Buzz", "Sparky",
  "Tank", "Bullet", "Turbo", "Rocket", "Venom", "Havoc", "Apex", "Drift", "Neon", "Pixel", "Toxic", "Sarge", "Gunny", "Sonic", "Iceman", "Goose", "Jester", "Viking", "Spartan"];
const NICK_NAME = ["lucas", "pedro", "gabriel", "matheus", "rafael", "joao", "bruno", "felipe", "diego", "thiago", "vini", "caio", "alex", "mike", "john", "chris", "max", "leo",
  "nico", "ivan", "dima", "hans", "kenji", "yuki", "marco", "luca", "pablo", "carlos", "tom", "jake", "ryan", "kevin", "sam", "dan", "ollie", "ben", "finn", "erik", "sven",
  "jan", "piotr", "andrei", "mateo", "santi", "lukas", "jonas", "kuba", "artem", "noah", "liam"];
const NICK_ADJ = ["Silent", "Red", "Iron", "Crazy", "Lazy", "Big", "Little", "Mad", "Salty", "Sleepy", "Angry", "Cosmic", "Night", "Dark", "Wild", "Lone", "Old", "Fat", "Swift", "Rusty"];
const NICK_NOUN = ["Pilot", "Gunner", "Duck", "Potato", "Taco", "Panda", "Shark", "Bear", "Fox", "Cat", "Monkey", "Penguin", "Captain", "Sailor", "Baron", "Knight", "Bacon", "Noodle", "Wizard", "Llama"];
const NICK_TAG = ["_BR", "_PL", "_RU", "_DE", "_US", "_UK", "_FR", "_JP", "BR", "_PT", "_ES", "TTV", "YT", "_GG", "_Pro", "_ttv", "Gamer", "_OG"];
function makePlayerLikeName(taken) {
  const R = (a) => a[Math.floor(Math.random() * a.length)], num = (lo, hi) => String(lo + Math.floor(Math.random() * (hi - lo + 1)));
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const forms = [
    () => R(NICK_WORD) + num(1, 99),
    () => R(NICK_NAME) + num(1990, 2011),
    () => R(NICK_NAME) + "_" + num(1, 999),
    () => cap(R(NICK_NAME)) + R(NICK_TAG),
    () => "xX" + R(NICK_WORD) + "Xx",
    () => R(NICK_ADJ) + R(NICK_NOUN),
    () => R(NICK_ADJ) + "_" + R(NICK_NOUN) + (Math.random() < 0.5 ? num(1, 99) : ""),
    () => "The" + R(NICK_WORD),
    () => R(NICK_WORD) + R(NICK_TAG),
    () => R(NICK_NAME) + R(NICK_WORD).toLowerCase(),
    () => R(NICK_WORD).toLowerCase() + "_" + R(NICK_NAME),
    () => cap(R(NICK_NAME)) + num(10, 99) + (Math.random() < 0.4 ? R(NICK_TAG) : "")
  ];
  for (let i = 0; i < 40; i++) {
    let n = R(forms)();
    if (n.length > 16) n = n.slice(0, 16);
    if (n.length >= 3 && !(taken && taken.has(n.toLowerCase()))) { if (taken) taken.add(n.toLowerCase()); return n; }
  }
  const n = "player" + num(1000, 99999); if (taken) taken.add(n); return n;
}
let pvpFillSeq = 700000 + Math.floor(Math.random() * 90000);      // PVP fill-in ids look like the numeric session ids of real players

const PART_LABELS = {
  wingL: "Left Wing Fuel Tank",
  wingR: "Right Wing Fuel Tank",
  tail: "Tail Section",
  engine: "Engine"
};

// ==================== CALLSIGN AUTHORITY / SUPERIORITY FILTER ====================
const FORBIDDEN_CALLSIGN_SUBSTRINGS = [
  "dev", "devel", "mod", "adm", "admin", "owner", "dono", "dona",
  "staff", "criador", "creator", "founder", "fundador", "ceo", "boss",
  "chefe", "master", "mestre", "suprem", "oficial", "official",
  "system", "sistema", "server", "servidor", "support", "suporte",
  "helper", "ajudante", "gerente", "manager", "lider", "leader",
  "imperador", "emperor", "king", "lord", "lorde", "god", "deus",
  "vip", "root", "sudo", "chief", "diretor", "director", "coord",
  "presidente", "president", "superadm", "gamemaster", "proprietario"
];

function isDevAccountName(nameLower) {
  return String(nameLower || "").toLowerCase() === "dev";
}

function normalizeForFilter(rawName) {
  const leet = String(rawName || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/8/g, "b")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/!/g, "i");
  const collapsed = leet.replace(/[^a-z]/g, "");
  const spaced = leet.replace(/[^a-z]+/g, " ").trim();
  return { collapsed, spaced };
}

function isForbiddenCallsign(rawName) {
  const clean = String(rawName || "").trim();
  if (clean.toLowerCase() === "dev") return false;

  const { collapsed, spaced } = normalizeForFilter(clean);
  if (collapsed.length < 2) return true;

  for (const term of FORBIDDEN_CALLSIGN_SUBSTRINGS) {
    if (collapsed.includes(term)) return true;
  }
  if (/(^|\s)(gm|op|rei|adm|mod|dev|ceo|vip)(\s|$)/.test(spaced)) return true;
  return false;
}

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|HEAVYAIR_V1`)
    .digest("hex");
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: x / l, y: y / l, z: z / l };
}

function quatConj(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function resolvePilotLoadout(profile, acDef, isDev = false) {
  if (!acDef) {
    return {
      irType: null,
      radarType: null,
      bombId: "none",
      bombSpec: resolveBombLoadoutSpec(null, "none"),
      skinId: "default"
    };
  }

  const eq = profile?.equippedLoadout?.[acDef.id] || {};
  const ownedM = profile?.ownedMissiles?.[acDef.id] || [];
  const ownedB = profile?.ownedBombs?.[acDef.id] || [];

  const irPool = acDef.irPool || [];
  const radPool = acDef.radPool || [];
  const bombPool = acDef.bombPool || [];

  let irType = irPool[0] || acDef.irMissileType || null;
  if (eq.ir && irPool.includes(eq.ir)) {
    const m = MISSILE_TYPES[eq.ir];
    if (isDev || eq.ir === irPool[0] || (m && m.price === 0) || ownedM.includes(eq.ir)) {
      irType = eq.ir;
    }
  }

  let radarType = radPool[0] || acDef.radarMissileType || null;
  if (eq.radar && radPool.includes(eq.radar)) {
    const m = MISSILE_TYPES[eq.radar];
    if (isDev || eq.radar === radPool[0] || (m && m.price === 0) || ownedM.includes(eq.radar)) {
      radarType = eq.radar;
    }
  }

  let bombId = acDef.defaultBombType || (acDef.allowCleanBombs ? "none" : (bombPool[0] || "none"));
  if (eq.bomb) {
    if (eq.bomb === "none" && acDef.allowCleanBombs) {
      bombId = "none";
    } else if (bombPool.includes(eq.bomb)) {
      const b = BOMB_TYPES[eq.bomb];
      const isStarterBomb = eq.bomb === bombPool[0] || (b && b.price === 0);
      if (isDev || isStarterBomb || ownedB.includes(eq.bomb)) {
        bombId = eq.bomb;
      }
    }
  }
  const bombSpec = resolveBombLoadoutSpec(acDef, bombId);

  let skinId = "default";
  const reqSkin = profile?.equippedSkins?.[acDef.id];
  const skinsList = AIRCRAFT_SKINS[acDef.id] || [];
  if (reqSkin && skinsList.some((sk) => sk.id === reqSkin)) {
    const ownedSk = profile?.ownedSkins?.[acDef.id] || [];
    if (isDev || ownedSk.includes(reqSkin)) skinId = reqSkin;
  }

  // Payload system: counts per category + gun package (everything is silently downgraded to what the pilot owns)
  let irCount = null, radarCount = null, gunId = "stock", bombSpecFinal = bombSpec, stations = null;
  try {
    const pl = resolveOwnedLoadout({ ...(profile || {}), isDev: isDev || profile?.isDev }, acDef);
    const bombOk = pl.bomb === "none" ? bombId === "none" : pl.bomb === bombId;
    if (bombOk && pl.bomb !== "none" && pl.bombN > 0) bombSpecFinal = resolveBombLoadoutSpec(acDef, bombId, pl.bombN);
    if (irType && pl.ir === irType) irCount = pl.irN;
    if (radarType && pl.radar === radarType) radarCount = pl.radN;
    gunId = pl.gun || "stock";
    stations = pl.st || null;
  } catch (e) { /* keep defaults */ }

  return { irType, radarType, bombId: bombSpecFinal.bombId, bombSpec: bombSpecFinal, skinId, irCount, radarCount, gunId, stations };
}

function createFreshProfile(nameLower = "") {
  const starters = getDefaultStarterIds();
  const base = {
    credits: 600,
    unlocked: starters.slice(),
    researched: starters.slice(),
    researchXp: {},
    researchTargets: {},
    broken: {},
    ownedMissiles: {},
    ownedBombs: {},
    equippedLoadout: {},
    ownedSkins: {},
    equippedSkins: {},
    selectedPlane: "sopwith_camel",
    kills: 0,
    assists: 0,
    deaths: 0,
    wins: 0,
    matches: 0,
    landings: 0,
    basesDestroyed: 0,
    baseAssists: 0,
    redeemedCodes: []
  };
  return normalizeProfile(base, nameLower);
}

function normalizeProfile(raw, nameLower = "") {
  const starters = getDefaultStarterIds();
  const pr = Object.assign({
    credits: 600,
    unlocked: starters.slice(),
    researched: starters.slice(),
    researchXp: {},
    researchTargets: {},
    broken: {},
    ownedMissiles: {},
    ownedBombs: {},
    equippedLoadout: {},
    ownedSkins: {},
    equippedSkins: {},
    selectedPlane: "sopwith_camel",
    kills: 0,
    assists: 0,
    deaths: 0,
    wins: 0,
    matches: 0,
    landings: 0,
    basesDestroyed: 0,
    baseAssists: 0,
    redeemedCodes: []
  }, raw || {});

  if (!pr.ownedMissiles || typeof pr.ownedMissiles !== "object") pr.ownedMissiles = {};
  if (!pr.ownedBombs || typeof pr.ownedBombs !== "object") pr.ownedBombs = {};
  if (!pr.equippedLoadout || typeof pr.equippedLoadout !== "object") pr.equippedLoadout = {};
  if (!pr.itemXp || typeof pr.itemXp !== "object") pr.itemXp = {};
  if (!pr.itemUnlocked || typeof pr.itemUnlocked !== "object") pr.itemUnlocked = {};
  if (!pr.itemTargets || typeof pr.itemTargets !== "object") pr.itemTargets = {};
  if (!pr.ownedGuns || typeof pr.ownedGuns !== "object") pr.ownedGuns = {};
  if (!pr.savedPayloads || typeof pr.savedPayloads !== "object") pr.savedPayloads = {};   // { aircraftId: [ { name, loadout } x up to MAX_SAVED_PAYLOADS ] }
  if (!pr.ownedSkins || typeof pr.ownedSkins !== "object") pr.ownedSkins = {};
  if (!pr.equippedSkins || typeof pr.equippedSkins !== "object") pr.equippedSkins = {};
  if (!Array.isArray(pr.redeemedCodes)) pr.redeemedCodes = [];

  const isDev = isDevAccountName(nameLower);
  const allIds = AIRCRAFT_LIST.map((a) => a.id);

  if (isDev) {
    pr.unlocked = allIds.slice();
    pr.researched = allIds.slice();
    pr.broken = {};
    pr.credits = Math.max(pr.credits || 0, 9999999);
    pr.isDev = true;
    for (const ac of AIRCRAFT_LIST) {
      const mList = [...(ac.irPool || []), ...(ac.radPool || [])];
      if (mList.length > 0) pr.ownedMissiles[ac.id] = mList;
      if (ac.bombPool && ac.bombPool.length > 0) pr.ownedBombs[ac.id] = ac.bombPool.slice();
      const gOpts = listPayloadItems(ac).filter((it) => it.kind === "gun" && !it.isDefault).map((it) => it.id);
      if (gOpts.length > 0) pr.ownedGuns[ac.id] = gOpts;
      if (AIRCRAFT_SKINS[ac.id]) {
        pr.ownedSkins[ac.id] = AIRCRAFT_SKINS[ac.id].map((s) => s.id);
      }
    }
    if (!AIRCRAFT[pr.selectedPlane]) pr.selectedPlane = "usa_f14a_tomcat";
    try { normalizeShipProfile(pr, true); } catch (e) { console.error("[HEAVY AIR][naval] profile", e); }
    return pr;
  }

  pr.isDev = false;
  const starterSet = new Set(starters);
  const unlockedSet = new Set(Array.isArray(pr.unlocked) ? pr.unlocked.filter((id) => Boolean(AIRCRAFT[id])) : []);
  const researchedSet = new Set(Array.isArray(pr.researched) ? pr.researched.filter((id) => Boolean(AIRCRAFT[id])) : []);
  for (const sid of starterSet) {
    unlockedSet.add(sid);
    researchedSet.add(sid);
  }
  for (const uid of unlockedSet) researchedSet.add(uid);

  pr.unlocked = Array.from(unlockedSet);
  pr.researched = Array.from(researchedSet);
  if (!pr.researchXp || typeof pr.researchXp !== "object") pr.researchXp = {};
  if (!pr.researchTargets || typeof pr.researchTargets !== "object") pr.researchTargets = {};
  if (!pr.broken || typeof pr.broken !== "object") pr.broken = {};

  for (const id of Object.keys(pr.broken)) {
    const def = AIRCRAFT[id];
    if (!def || def.starter || !(pr.broken[id] > 0)) delete pr.broken[id];
  }

  if (!AIRCRAFT[pr.selectedPlane] || !unlockedSet.has(pr.selectedPlane)) {
    pr.selectedPlane = "sopwith_camel";
  }

  try { normalizeShipProfile(pr, false); } catch (e) { console.error("[HEAVY AIR][naval] profile", e); }
  return pr;
}

function canResearchAircraft(profile, def) {
  if (!def || def.premium || def.starter) return false;
  if (profile.unlocked.includes(def.id)) return false;
  if (profile.researched.includes(def.id)) return false;
  if (def.prevId && !profile.unlocked.includes(def.prevId)) return false;
  return true;
}

function findAutoResearchTarget(profile, nation, preferredClass) {
  const eligible = AIRCRAFT_LIST.filter((a) => a.nation === nation && canResearchAircraft(profile, a));
  if (eligible.length === 0) return null;
  const sameClass = eligible.filter((a) => a.roleClass === preferredClass).sort((a, b) => a.stepIdx - b.stepIdx);
  if (sameClass.length > 0) return sameClass[0].id;
  eligible.sort((a, b) => a.tier - b.tier || a.stepIdx - b.stepIdx);
  return eligible[0].id;
}

function getFireBitmask(fires) {
  if (!fires) return 0;
  return (
    (fires.wingL > 0 ? 1 : 0) |
    (fires.wingR > 0 ? 2 : 0) |
    (fires.tail  > 0 ? 4 : 0) |
    (fires.engine > 0 ? 8 : 0)
  );
}

function getAircraftFireProfile(def) {
  const id = def.id;
  if (id === "a6m2_zero") return { igniteMult: 1.55, selfSeal: 0.15, explodeMult: 1.35 };
  if (def.shape === "biplane" || def.shape === "triplane") return { igniteMult: 1.40, selfSeal: 0.20, explodeMult: 1.10 };
  if (id === "il2_sturmovik" || id === "p47_thunderbolt" || def.shape === "heavy_bomber") {
    return { igniteMult: 0.65, selfSeal: 1.42, explodeMult: 0.68 };
  }
  if (def.tier >= 7) return { igniteMult: 0.72, selfSeal: 1.35, explodeMult: 0.78 };
  if (def.tier >= 4) return { igniteMult: 0.82, selfSeal: 1.22, explodeMult: 0.85 };
  return { igniteMult: 1.0, selfSeal: 1.0, explodeMult: 1.0 };
}

export function attachHeavyAir(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  const matches = new Map();
  const squads = new Map();
  const accountBans = new Map(); // nameLower -> { nameLower, reason, createdAt, expiresAt }
  const ipBans      = new Map(); // ip -> { ip, reason, createdAt, expiresAt }
  const navalRedeemCodes = new Map(); // NAVAL codes: CODE -> { code, silver, xp, xpNation, shipId, skinKey, itemKey, maxUses, usedCount, createdAt, expiresAt }
  const redeemCodes = new Map(); // CODE -> { code, silver, xp, xpNation, aircraftId, skinKey, maxUses, usedCount, createdAt, expiresAt }

  const queue = [];

  let nextSessionId = 1;
  let nextMatchId = 1;
  let nextBulletId = 1;
  let nextBombId = 1;
  let nextMissileId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let tickCount = 0;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  // ==================== NAVAL MODE (navalServer.js) ====================
  const naval = createNavalModule({
    sessions, sendJson, markDirty, isDevAccountName, makePlayerLikeName, navalCodes: navalRedeemCodes, getSquadOf: (s) => getSessionSquad(s),
    sendProfileSync: (s) => sendProfileSync(s),
    isBusyInAir: (s) => (isSessionInQueue(s.id) ? "Leave the air queue first." : (s.matchId && matches.has(s.matchId) ? "You are in an air battle." : null)),
    saveNow: () => { try { Promise.resolve(saveAllToDb()).catch(() => {}); } catch (e) { /* ignore */ } }
  });

  // ==================== ADMIN BAN & REDEEM CODE HELPERS ====================
  function getClientIp(req) {
    const xff = req?.headers?.["x-forwarded-for"];
    let raw = Array.isArray(xff) ? xff[0] : String(xff || "").split(",")[0].trim();
    if (!raw) raw = String(req?.socket?.remoteAddress || "unknown").trim();
    if (raw.startsWith("::ffff:")) raw = raw.slice(7);
    return raw || "unknown";
  }

  function formatBanRemaining(expiresAt, now) {
    if (!expiresAt || expiresAt <= 0) return "PERMANENT";
    const remMs = Math.max(0, expiresAt - now);
    const totalMin = Math.ceil(remMs / 60000);
    if (totalMin < 60) return `${totalMin}m remaining`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h < 24) return `${h}h ${m}m remaining`;
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h remaining`;
  }

  function getActiveAccountBan(nameLower, now = Date.now()) {
    const key = String(nameLower || "").toLowerCase();
    if (isDevAccountName(key)) return null;
    const ban = accountBans.get(key);
    if (!ban) return null;
    if (ban.expiresAt > 0 && now >= ban.expiresAt) {
      accountBans.delete(key);
      markDirty();
      return null;
    }
    return ban;
  }

  function getActiveIpBan(ip, now = Date.now()) {
    const clean = String(ip || "").trim();
    if (!clean || clean === "unknown") return null;
    const ban = ipBans.get(clean);
    if (!ban) return null;
    if (ban.expiresAt > 0 && now >= ban.expiresAt) {
      ipBans.delete(clean);
      markDirty();
      return null;
    }
    return ban;
  }

  function getDuplicateAircraftSilver(acDef) {
    if (!acDef) return 0;
    if (acDef.price > 0) return acDef.price;
    if (acDef.premium) return Math.max(2500, Math.round((acDef.realPriceUsd || 5) * 1000));
    return Math.max(1000, (acDef.tier || 1) * 1200);
  }

  function kickSessionForBan(targetSession, message) {
    if (!targetSession) return;
    removeFromQueue(targetSession.id);
    removeSessionFromSquad(targetSession);
    convertPlayerToBotInMatch(targetSession, false);
    sessions.delete(targetSession.id);
    sendJson(targetSession.ws, { type: "force_banned", message });
    try { targetSession.ws.close(4003, "Banned"); } catch (e) {}
  }

  function buildAdminStatePayload(now = Date.now()) {
    for (const [k, b] of accountBans.entries()) {
      if (b.expiresAt > 0 && now >= b.expiresAt) { accountBans.delete(k); markDirty(); }
    }
    for (const [k, b] of ipBans.entries()) {
      if (b.expiresAt > 0 && now >= b.expiresAt) { ipBans.delete(k); markDirty(); }
    }

    const onlinePlayers = Array.from(sessions.values()).map((s) => ({
      id: s.id,
      name: s.acc.name,
      ip: s.ip || "unknown",
      inMatch: Boolean(s.matchId),
      isDev: isDevAccountName(s.acc.nameLower)
    }));

    return {
      type: "admin_state",
      now,
      totalAccounts: accounts.size,
      onlinePlayers,
      accountBans: Array.from(accountBans.values()).sort((a, b) => b.createdAt - a.createdAt),
      ipBans: Array.from(ipBans.values()).sort((a, b) => b.createdAt - a.createdAt),
      redeemCodes: Array.from(redeemCodes.values()).sort((a, b) => b.createdAt - a.createdAt)
    };
  }

  // ==================== SQUAD / PARTY MANAGEMENT (UP TO 3 PILOTS) ====================
  function generateSquadCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (let attempt = 0; attempt < 40; attempt++) {
      let code = "";
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      if (!squads.has(code)) return code;
    }
    return `SQ${Math.floor(1000 + Math.random() * 8999)}`;
  }

  // naval side of a squad member (the squad is shared by the air and the naval game)
  function navalBusy(m) { try { return Boolean(m && naval.isBusy(m)); } catch (e) { return false; } }
  function navalMemberInfo(m) { try { return naval.describeMember(m); } catch (e) { return {}; } }

  function getSessionSquad(s) {
    if (!s || !s.squadCode) return null;
    const sq = squads.get(s.squadCode);
    if (!sq) { s.squadCode = null; return null; }
    return sq;
  }

  function broadcastSquadSync(sq) {
    if (!sq) return;
    sq.members = sq.members.filter((sid) => sessions.has(sid));
    if (sq.members.length === 0) {
      squads.delete(sq.code);
      return;
    }
    if (!sq.members.includes(sq.leaderSid)) {
      sq.leaderSid = sq.members[0];
    }

    const membersInfo = sq.members.map((sid) => {
      const m = sessions.get(sid);
      const acId = m?.acc?.profile?.selectedPlane || "sopwith_camel";
      const acDef = AIRCRAFT[acId] || AIRCRAFT.sopwith_camel;
      const isDev = isDevAccountName(m?.acc?.nameLower);
      const broken = !isDev && Boolean((m?.acc?.profile?.broken?.[acId] || 0) > 0);
      return {
        id: sid,
        name: m.acc.name,
        isLeader: sid === sq.leaderSid,
        aircraftId: acId,
        aircraftName: acDef.name,
        tier: acDef.tier,
        broken,
        inMatch: Boolean(m.matchId) || navalBusy(m),
        ...navalMemberInfo(m)
      };
    });

    for (const sid of sq.members) {
      const m = sessions.get(sid);
      if (!m) continue;
      sendJson(m.ws, {
        type: "squad_sync",
        squad: {
          code: sq.code,
          leaderId: sq.leaderSid,
          isLeader: sid === sq.leaderSid,
          maxSize: HA_CONFIG.maxSquadSize,
          members: membersInfo
        }
      });
    }
  }

  function removeSessionFromSquad(s, notifyReason = null) {
    const sq = getSessionSquad(s);
    if (!sq) {
      if (s) sendJson(s.ws, { type: "squad_sync", squad: null });
      return;
    }
    removeFromQueue(s.id);
    try { naval.leaveQueue(s.id); } catch (e) { /* ignore */ }
    sq.members = sq.members.filter((sid) => sid !== s.id);
    s.squadCode = null;
    sendJson(s.ws, { type: "squad_sync", squad: null });
    if (notifyReason) sendJson(s.ws, { type: "toast", text: notifyReason, color: "#f97316" });

    if (sq.members.length === 0) {
      squads.delete(sq.code);
    } else {
      if (sq.leaderSid === s.id) {
        sq.leaderSid = sq.members[0];
        const nl = sessions.get(sq.leaderSid);
        if (nl) sendJson(nl.ws, { type: "toast", text: "You are now the Squad Leader!", color: "#38bdf8" });
      }
      broadcastSquadSync(sq);
    }
  }

  // ==================== POSTGRESQL PERSISTENCE ====================
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const payload = {
        version: 7,
        accounts: Array.from(accounts.values()),
        accountBans: Array.from(accountBans.values()),
        ipBans: Array.from(ipBans.values()),
        redeemCodes: Array.from(redeemCodes.values()),
        navalRedeemCodes: Array.from(navalRedeemCodes.values())
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[HEAVY AIR] DB save error:", e.message);
    } finally {
      saveInFlight = false;
    }
  }

  async function loadAllFromDb() {
    if (!db) return;
    try {
      const res = await db.query("SELECT value FROM kvstore WHERE id = $1", [DB_KEY]);
      if (res.rowCount === 0) return;
      const parsed = JSON.parse(res.rows[0].value);
      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          lastIp: a.lastIp || "unknown",
          profile: normalizeProfile(a.profile, a.nameLower)
        });
      }
      accountBans.clear();
      for (const b of (parsed.accountBans || [])) {
        if (b && b.nameLower) accountBans.set(b.nameLower, b);
      }
      ipBans.clear();
      for (const b of (parsed.ipBans || [])) {
        if (b && b.ip) ipBans.set(b.ip, b);
      }
      redeemCodes.clear();
      for (const c of (parsed.redeemCodes || [])) {
        if (c && c.code) redeemCodes.set(c.code, c);
      }
      navalRedeemCodes.clear();
      for (const c of (parsed.navalRedeemCodes || [])) {
        if (c && c.code) navalRedeemCodes.set(c.code, c);
      }
      console.log(`[HEAVY AIR] Loaded ${accounts.size} pilots, ${accountBans.size} acc bans, ${ipBans.size} IP bans, ${redeemCodes.size} codes.`);
    } catch (e) {
      console.error("[HEAVY AIR] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 3600);

  // ==================== ISOLATED HTTP ROUTES (/ha) & LOW-LATENCY WS (/ha/ws) ====================
  app.get("/ha", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ha/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ha/health", (req, res) => {
    res.json({
      status: "ok",
      game: "HEAVY AIR",
      activeMatches: matches.size
    });
  });
  app.get("/ha/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 32 * 1024 });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/ha/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  function isSessionInQueue(sid) {
    return queue.some((g) => g.sids.includes(sid));
  }

  function removeFromQueue(sid) {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].sids.includes(sid)) {
        const removedGroup = queue.splice(i, 1)[0];
        for (const msid of removedGroup.sids) {
          const ms = sessions.get(msid);
          if (ms) {
            sendJson(ms.ws, {
              type: "queue_status",
              inQueue: false,
              playersFound: 0,
              maxPlayers: HA_CONFIG.teamSize * 2,
              remainingSec: HA_CONFIG.queueDurationSec
            });
            sendProfileSync(ms);
          }
        }
      }
    }
  }

  function sendProfileSync(s) {
    sendJson(s.ws, {
      type: "profile_sync",
      id: s.id,
      name: s.acc.name,
      profile: s.acc.profile,
      onlineCount: isDevAccountName(s.acc.nameLower) ? sessions.size : undefined,     // the online counter is for the DEV only
      inQueue: isSessionInQueue(s.id),
      matchId: s.matchId || null
    });
    const sq = getSessionSquad(s);
    if (sq) broadcastSquadSync(sq);
  }

  function broadcastQueueStatus(now) {
    for (const grp of queue) {
      const compatible = queue.filter((o) => Math.abs(o.tier - grp.tier) <= 1);
      const playersFound = compatible.reduce((sum, o) => sum + o.sids.length, 0);
      const oldestJoin = compatible.reduce((min, o) => Math.min(min, o.joinedAt), grp.joinedAt);
      const remSec = Math.max(0, Math.ceil((oldestJoin + HA_CONFIG.queueDurationSec * 1000 - now) / 1000));
      for (const sid of grp.sids) {
        const s = sessions.get(sid);
        if (!s) continue;
        sendJson(s.ws, {
          type: "queue_status",
          inQueue: true,
          playersFound: isDevAccountName(s.acc.nameLower) ? playersFound : undefined,     // how many real pilots are queued: DEV only
          maxPlayers: HA_CONFIG.teamSize * 2,
          remainingSec: remSec,
          tierMin: Math.max(1, grp.tier - 1),
          tierMax: Math.min(HA_CONFIG.maxTier, grp.tier + 1)
        });
      }
    }
  }

  // ==================== AIRCRAFT SPAWNING (SPEED-SCALED DEEP JET AIRSPAWNS + BOMB WEIGHT) ====================
  function resolveMapId(requested) {
    if (requested && MAPS[requested]) return requested;
    return MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)].id;
  }

  // ---- air-spawn timeline: bombers reach the middle of the map while fighters / interceptors are still around the quarter point ----
  // Only the SPEED matters (no tier): the slower the bomber, the further forward it starts. The head start is solved so that, at its cruise speed,
  // it reaches the map centre at the moment a fighter / interceptor of normal pace (about 1.12x its speed + 15 m/s, which is how the types
  // line up in the catalogue) has covered half of the way to the centre.
  // NOTE the sign convention of zOffsetFromRunway below: NEGATIVE = forward (toward the enemy), POSITIVE = behind the own runway.
  const BOMBER_HEAD_START_MAX = 0.66;     // fraction of the runway->centre distance a bomber may start ahead
  const BOMBER_FIGHTER_PROGRESS = 0.5;    // fighters / interceptors have flown this fraction of the way to the centre when the bomber gets there
  function bomberZOffsetFromRunway(def, runwayToCentre) {
    const vb = Math.max(def.stallSpeed * 1.48, def.maxSpeed * 0.72);
    const vFighter = vb * 1.12 + 15;
    const forward = runwayToCentre * (1 - BOMBER_FIGHTER_PROGRESS * vb / vFighter);
    return -clamp(forward, 220, runwayToCentre * BOMBER_HEAD_START_MAX);
  }

  function initPlaneSpawnState(plane, slotIdx, mapId = "kursk_fields", forceRunwayStart = false, holdInBriefing = false) {
    const rw = HA_CONFIG.runways[plane.team];
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const isBlue = plane.team === "blue";
    const wantsAirspawn = !forceRunwayStart && (def.roleClass === "bomber" || def.roleClass === "interceptor");

    plane.angVel = { p: 0, r: 0, y: 0 };
    plane.engSide = 0;
    plane.hp = def.maxHp;
    plane.maxHp = def.maxHp;
    plane.parts = { wingL: 100, wingR: 100, tail: 100, engine: 100 };
    plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    const gunStats = resolveGunStats(def, plane.gunId);
    plane.gunId = gunStats.id;
    plane.gunDamage = gunStats.damage;
    plane.gunRate = gunStats.fireRate;
    plane.gunMassKg = gunStats.massKg;
    plane.ammo = gunStats.ammo;
    plane.maxAmmo = gunStats.ammo;

    // Resolve equipped bomb loadout & exact weight/drag
    const bombSpec = plane.bombSpec || resolveBombLoadoutSpec(def, plane.equippedBombId || null);
    plane.bombSpec = bombSpec;
    plane.equippedBombId = bombSpec.bombId;
    plane.bombs = bombSpec.count;
    plane.maxBombs = bombSpec.count;
    plane.bombDamage = bombSpec.damage;
    plane.bombRadius = bombSpec.radius;
    plane.bombUnitMass = bombSpec.unitMass;
    plane.bombUnitDrag = bombSpec.unitDrag;
    plane.nextBombAt = 0;

    // Resolve equipped IR & Radar missiles
    const chosenIr    = plane.equippedIrType || def.irMissileType || null;
    const chosenRadar = plane.equippedRadarType || def.radarMissileType || null;
    plane.irType     = chosenIr;
    const irN  = chosenIr ? (Number.isFinite(plane.equippedIrCount) ? plane.equippedIrCount : (def.irMissileCount || 0)) : 0;
    const radN = chosenRadar ? (Number.isFinite(plane.equippedRadarCount) ? plane.equippedRadarCount : (def.radarMissileCount || 0)) : 0;
    plane.irCount    = irN;
    plane.irMax      = irN;
    plane.radarType  = chosenRadar;
    plane.radarCount = radN;
    plane.radarMax   = radN;
    plane.flares     = def.flares || 0;
    plane.maxFlares  = def.flares || 0;
    plane.nextFlareAt = 0;
    plane.flareActiveUntil = 0;
    plane.chaffActiveUntil = 0;

    stnInit(plane, def);
    plane.missileMode = plane.irCount > 0 ? "ir" : plane.radarCount > 0 ? "radar" : null;
    plane.seekerActive = Boolean(plane.missileMode);
    plane.lockTargetId = null;
    plane.lockProgress = 0;
    plane.lockState = 0;
    plane.nextMissileAt = 0;
    plane.incomingMissile = false;
    plane.nearestMissileDist = 0;

    plane.gunnerMode = false;
    plane.gunnerCooldowns = (def.gunners || []).map(() => 0);
    plane.gunnerAiState = (def.gunners || []).map(() => ({
      burstLeft: 0,
      pauseUntil: 0,
      seed: Math.random() * 100
    }));

    plane.waitingDeploy = Boolean(holdInBriefing);
    plane.alive = !holdInBriefing;
    plane.gearBroken = false;
    plane.gearRetractable = hasRetractableGear(def, plane.aircraftId);
    plane.flapStage = 0; plane.flapL = 0; plane.flapR = 0; plane.flapBrokenL = false; plane.flapBrokenR = false;
    plane.abOn = false; plane.brk = 0; plane.wbk = 0; plane.noseOver = 0; plane.noseOverT = 0; plane.tipStress = 0; plane.propBroken = false; plane.tipLuck = 0.7 + Math.random() * 0.9;
    plane.cobraT = 0; plane.cobraCool = 0; plane.touchT = 0; plane.liftGrace = 0; plane.hardNoted = false;
    plane.stalling = 0;
    plane.stallDropSign = Math.random() < 0.5 ? -1 : 1;
    plane.manualRollBlend = 0;

    plane.gForce = 1.0;
    plane.gBlack = 0;
    plane.gRed = 0;
    plane.glocTimer = 0;
    plane.peakG = 1.0;

    plane.repairTimer = 0;
    plane.repairNotified = false;
    plane.stoppedForcedTimer = 0;
    plane.damageBy = new Map();
    plane.lastAttackerId = null;
    plane.lastHitAt = 0;
    plane.nextFireAt = 0;
    plane.respawnAt = 0;
    plane.gunToggle = 0;
    plane.lastFfWarnAt = 0;
    plane.lastInputSeq = 0;
    plane.ackSeq = 0;
    plane.ackElapsedMs = 0;
    plane.spawnAt = Date.now();

    const fwdX = Math.sin(rw.heading);
    const fwdZ = Math.cos(rw.heading);

    if (wantsAirspawn) {
      const altOff = def.roleClass === "bomber"
        ? (def.isJet ? 760 : HA_CONFIG.bomberSpawnAltOffset)
        : (def.isJet ? 520 : HA_CONFIG.interceptorSpawnAltOffset);
      const latOffset = ((slotIdx % 2 === 0 ? -1 : 1) * (72 + slotIdx * 48));
      const x = rw.x + latOffset;

      // interceptors keep their original start (props 220 m ahead, fast jets held back); BOMBERS start ahead by their speed (see bomberZOffsetFromRunway)
      let zOffsetFromRunway = -220;
      if (def.roleClass === "bomber") {
        zOffsetFromRunway = bomberZOffsetFromRunway(def, Math.abs(rw.z));
      } else if (def.isJet && def.tier >= 7) {
        const speedNorm = clamp((def.maxSpeed - 220) / 210, 0, 1);
        if (def.roleClass === "interceptor") zOffsetFromRunway = (1220 + speedNorm * 820) * 1.5;
      } else if (def.isJet && def.tier === 6) {
        const speedNorm = clamp((def.maxSpeed - 190) / 80, 0, 1);
        if (def.roleClass === "interceptor") zOffsetFromRunway = 180 + speedNorm * 260;
      }
      const maxZ = HA_CONFIG.mapHalfSize - 190;
      const rawZ = isBlue ? (rw.z + zOffsetFromRunway) : (rw.z - zOffsetFromRunway);
      const z = clamp(rawZ, -maxZ, maxZ);

      const groundY = sampleSurfaceHeight(x, z, mapId);
      const cruiseSpd = Math.max(def.stallSpeed * 1.48, def.maxSpeed * 0.72);

      plane.x = x;
      plane.y = Math.min(HA_CONFIG.maxCeiling - 240, groundY + altOff);
      plane.z = z;
      plane.vx = fwdX * cruiseSpd;
      plane.vy = 0;
      plane.vz = fwdZ * cruiseSpd;
      plane.q = quatNormalize(quatFromHeading(rw.heading));
      plane.throttle = 0.86;
      plane.onGround = false;
      plane.landStatus = "air";
      plane.gearDown = !plane.gearRetractable;
    } else {
      const latOffset = forceRunwayStart ? 0 : ((slotIdx % 2 === 0 ? -1 : 1) * (slotIdx === 0 ? 0 : 12));
      const alongStart = (rw.length * 0.5 - 42) - (forceRunwayStart ? 0 : slotIdx * 22);
      const x = rw.x + latOffset;
      const z = isBlue ? (rw.z + alongStart) : (rw.z - alongStart);
      const restPitch = def.groundPitch || 0;

      plane.x = x;
      plane.y = runwayRestY(def.id, rw.y);          // wheels on the drawn runway slab, struts settled under the weight
      plane.z = z;
      plane.vx = 0;
      plane.vy = 0;
      plane.vz = 0;
      plane.q = quatNormalize(
        quatMultiply(quatFromHeading(rw.heading), quatFromAxisAngle(1, 0, 0, -restPitch))
      );
      plane.throttle = plane.isBot ? 1.0 : 0.25;
      plane.onGround = true;
      plane.landStatus = "runway";
      plane.gearDown = true;
    }

    if (plane.isBot && plane.aiState) {
      plane.aiState.phase = plane.onGround ? "takeoff" : "combat";
      plane.aiState.extendUntil = 0;
      plane.aiState.burstUntil = 0;
      plane.aiState.pauseUntil = 0;
    }

    plane.input = {
      aimX: fwdX,
      aimY: plane.onGround ? 0.05 : 0.0,
      aimZ: fwdZ,
      rollInput: 0,
      throttle: plane.throttle,
      firing: false,
      bombing: false,
      freeLook: false,
      gunnerMode: false
    };
  }

  // ==================== RESEARCH XP, SILVER & REPAIR COST SETTLEMENT ====================
  function awardPilotProgress(match, plane, baseXp, baseSilver, teamPoints = 0) {
    if (teamPoints > 0 && match?.scores) {
      match.scores[plane.team] = (match.scores[plane.team] || 0) + teamPoints;
    }
    if (plane.isBot) return { xp: 0, silver: 0 };

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const modeMult = match.rewardMult || 1.0;
    const silverEarned = Math.max(0, Math.round(baseSilver * (def.silverMult || 1) * modeMult));
    const rawXpEarned = Math.max(0, Math.round(baseXp * modeMult));

    plane.matchRawXp = (plane.matchRawXp || 0) + rawXpEarned;
    plane.matchSilver = (plane.matchSilver || 0) + silverEarned;

    const s = sessions.get(plane.sessionId);
    if (s && silverEarned > 0) {
      s.acc.profile.credits = (s.acc.profile.credits || 0) + silverEarned;
      markDirty();
    }
    return { xp: rawXpEarned, silver: silverEarned };
  }

  function settlePilotMatchOutcome(match, plane, won, draw, isEarlyLeave = false) {
    if (plane.isBot || plane.settled) {
      return { rewardSilver: 0, xpApplied: 0, researchTargetId: null, researchCompleted: false, repairBill: 0, isBroken: false };
    }
    plane.settled = true;

    const s = sessions.get(plane.sessionId);
    if (!s) {
      return { rewardSilver: 0, xpApplied: 0, researchTargetId: null, researchCompleted: false, repairBill: 0, isBroken: false };
    }

    const prof = s.acc.profile;
    const isDev = isDevAccountName(s.acc.nameLower);
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const modeMult = match.rewardMult || 1.0;

    if (plane.waitingDeploy) {
      return {
        rewardSilver: 0,
        completionSilver: 0,
        xpApplied: 0,
        ffXpPenalty: 0,
        effInfo: { eff: 0, reason: "Did not deploy" },
        researchTargetId: null,
        researchTargetName: null,
        researchCompleted: false,
        repairBill: 0,
        isBroken: false
      };
    }

    let completionSilver = 0;
    let completionXp = 0;
    if (!isEarlyLeave) {
      const baseWinSilver = won ? 260 : draw ? 160 : 110;
      const baseWinXp = won ? 220 : draw ? 140 : 95;
      completionSilver = Math.max(20, Math.round(baseWinSilver * (def.silverMult || 1) * modeMult));
      completionXp = Math.max(15, Math.round(baseWinXp * modeMult));
      prof.credits = (prof.credits || 0) + completionSilver;
      if (won && !match.isBotMode) prof.wins = (prof.wins || 0) + 1;
    }

    const totalRawXp = Math.max(0, (plane.matchRawXp || 0) + completionXp - (plane.ffXpPenalty || 0));

    let targetId = prof.researchTargets[def.nation] || null;
    if (!targetId || !canResearchAircraft(prof, AIRCRAFT[targetId])) {
      targetId = findAutoResearchTarget(prof, def.nation, def.roleClass);
      if (targetId) prof.researchTargets[def.nation] = targetId;
      else delete prof.researchTargets[def.nation];
    }

    // --- payload item XP: a share of this aircraft's XP goes to the item the pilot is researching on it ---
    const itemRes = isDev ? null : applyItemXp(prof, def, totalRawXp, Boolean(targetId && AIRCRAFT[targetId]));
    const itemXpApplied = itemRes ? itemRes.applied : 0;
    const itemName = itemRes ? itemRes.itemName : null;
    const itemUnlockedNow = itemRes ? itemRes.unlocked : false;
    const itemXpNow = itemRes ? itemRes.xpNow : 0;
    const itemXpNeed = itemRes ? itemRes.xpNeed : 0;
    const researchRawXp = itemRes ? itemRes.leftover : totalRawXp;

    let xpApplied = 0;
    let researchCompleted = false;
    let effInfo = { eff: 0, reason: isDev ? "DEV Account — All Aircraft, Bombs, Missiles & Skins Unlocked" : "All aircraft in nation researched" };

    if (!isDev && targetId && AIRCRAFT[targetId] && researchRawXp > 0) {
      const targetDef = AIRCRAFT[targetId];
      effInfo = calcResearchEfficiency(def, targetDef);
      xpApplied = Math.max(0, Math.round(researchRawXp * effInfo.eff));
      const prevXp = prof.researchXp[targetId] || 0;
      const newXp = Math.min(targetDef.xpCost, prevXp + xpApplied);
      prof.researchXp[targetId] = newXp;

      if (newXp >= targetDef.xpCost && !prof.researched.includes(targetId)) {
        prof.researched.push(targetId);
        researchCompleted = true;
        const nextAuto = findAutoResearchTarget(prof, def.nation, targetDef.roleClass);
        if (nextAuto) prof.researchTargets[def.nation] = nextAuto;
        else delete prof.researchTargets[def.nation];
      }
    }

    let repairBill = 0;
    let isBroken = false;
    if (!isDev && !def.starter && def.repairCost > 0) {
      const hpLostFrac = plane.alive
        ? clamp(1 - (plane.hp / Math.max(1, plane.maxHp)), 0, 1)
        : 1.0;
      const dmgFactor = clamp((plane.deaths || 0) * 0.52 + hpLostFrac * 0.48, 0, 1.45);
      if (dmgFactor > 0.08) {
        repairBill = calcRepairCost(def, dmgFactor);
      }
      if (repairBill > 0) {
        if ((prof.credits || 0) >= repairBill) {
          prof.credits -= repairBill;
          delete prof.broken[def.id];
        } else {
          prof.broken[def.id] = repairBill;
          isBroken = true;
        }
      }
    }

    markDirty();

    return {
      rewardSilver: (plane.matchSilver || 0) + completionSilver,
      completionSilver,
      xpApplied,
      ffXpPenalty: plane.ffXpPenalty || 0,
      effInfo,
      researchTargetId: targetId,
      researchTargetName: targetId && AIRCRAFT[targetId] ? AIRCRAFT[targetId].name : null,
      researchCompleted,
      itemXpApplied, itemName, itemUnlockedNow, itemXpNow, itemXpNeed,
      repairBill,
      isBroken
    };
  }

  // ==================== SQUAD-AWARE MATCH CREATION (STARTS IN PRE-MATCH BRIEFING!) ====================
  function createMatch(humanGroups, anchorTier, isBotMode, now, preferredMapId = "random", preferredWeather = "random", preferredTime = "random") {
    const groups = humanGroups
      .map((g) => g.filter((sid) => sessions.has(sid)))
      .filter((g) => g.length > 0);
    if (groups.length === 0) return;

    const matchId = `m_${nextMatchId++}`;
    const mapId = resolveMapId(preferredMapId);
    const mapDef = getMapDef(mapId);
    let weather;
    if (preferredWeather === "random_calm") {
      do { weather = resolveWeather("random", mapDef); } while (weather === "rain" || weather === "storm");
    } else weather = resolveWeather(preferredWeather, mapDef);   // one weather per match: clouds (radar!), rain, light
    const timeOfDay = resolveTimeOfDay(isBotMode ? preferredTime : "random");   // separate from the weather: bot mode = the player's pick, PVP = random
    const tierMin = Math.max(1, anchorTier - 1);
    const tierMax = Math.min(HA_CONFIG.maxTier, anchorTier + 1);

    const bases = [];
    for (const team of ["blue", "red"]) {
      for (const b of TEAM_BASES[team]) {
        bases.push({
          id: b.id,
          team,
          name: b.name,
          x: b.x,
          y: sampleSurfaceHeight(b.x, b.z, mapId),
          z: b.z,
          radius: b.radius,
          hp: HA_CONFIG.baseMaxHp,
          maxHp: HA_CONFIG.baseMaxHp,
          alive: true,
          damageBy: new Map()
        });
      }
    }

    const aaCooldowns = {};
    for (const team of ["blue", "red"]) {
      for (const bat of HA_CONFIG.aaBatteries[team]) {
        aaCooldowns[bat.id] = 0;
      }
    }

    const match = {
      id: matchId,
      mapId,
      weather,
      timeOfDay,
      sunDir: timeSunDir(timeOfDay),
      isBotMode: Boolean(isBotMode),
      rewardMult: isBotMode ? HA_CONFIG.botModeRewardMult : 1.0,
      tierMin,
      tierMax,
      startedAt: now,
      endsAt: now + HA_CONFIG.matchDurationSec * 1000,
      combatActive: false,
      forceStartAt: now + 3600000,       // real value is set by startMatchCountdown() once every human client has finished loading
      countdownStarted: false,
      ended: false,
      tickets: { blue: HA_CONFIG.teamTickets, red: HA_CONFIG.teamTickets },
      scores: { blue: 0, red: 0 },
      bases,
      aaCooldowns,
      planes: new Map(),
      bullets: [],
      bombs: [],
      missiles: [],
      decoys: [],
      events: [],
      colCooldowns: new Map()
    };

    const usedBotNames = new Set();
    const takenNames = new Set();                          // PVP: fill-in nicknames must not repeat a real player's name in this match
    for (const grp of humanGroups) for (const sid of grp) { const hs = sessions.get(sid); if (hs && hs.acc) takenNames.add(String(hs.acc.name || "").toLowerCase()); }
    const pickBotName = () => {
      for (const n of BOT_CALLSIGNS) {
        if (!usedBotNames.has(n)) { usedBotNames.add(n); return n; }
      }
      return `Pilot_${Math.floor(Math.random() * 900 + 100)}`;
    };

    const rawPool = getAircraftForTierBand(anchorTier);
    const isJetBracket = anchorTier >= 5;
    const eraPool = rawPool.filter((a) => Boolean(a.isJet) === isJetBracket);
    const tierPool = eraPool.length > 0 ? eraPool : rawPool;

    const fighterPool = tierPool.filter((a) => a.roleClass === "fighter");
    const interPool   = tierPool.filter((a) => a.roleClass === "interceptor");
    const bomberPool  = tierPool.filter((a) => a.roleClass === "bomber");

    const pickBotAircraft = (slot) => {
      const pool =
        slot === 4 ? (bomberPool.length ? bomberPool : tierPool) :
        slot === 3 ? (interPool.length ? interPool : tierPool) :
        slot === 2 ? (Math.random() < 0.45 && bomberPool.length ? bomberPool : (fighterPool.length ? fighterPool : tierPool)) :
        (fighterPool.length ? fighterPool : tierPool);
      return pool[Math.floor(Math.random() * pool.length)]?.id || "sopwith_camel";
    };

    let blueCount = 0;
    let redCount = 0;
    let netIdxCounter = 0;

    groups.sort((a, b) => b.length - a.length);
    for (const grp of groups) {
      let team = "blue";
      if (!isBotMode) {
        if (blueCount + grp.length <= HA_CONFIG.teamSize && (blueCount <= redCount || redCount + grp.length > HA_CONFIG.teamSize)) {
          team = "blue";
        } else if (redCount + grp.length <= HA_CONFIG.teamSize) {
          team = "red";
        } else {
          team = blueCount <= redCount ? "blue" : "red";
        }
      }

      for (const sid of grp) {
        const s = sessions.get(sid);
        if (!s) continue;
        const slot = team === "blue" ? blueCount++ : redCount++;
        const acId = AIRCRAFT[s.acc.profile.selectedPlane] ? s.acc.profile.selectedPlane : "sopwith_camel";
        const acDef = AIRCRAFT[acId];
        const isDev = isDevAccountName(s.acc.nameLower);
        const loadout = resolvePilotLoadout(s.acc.profile, acDef, isDev);

        const plane = {
          id: sid,
          netIdx: netIdxCounter++,
          sessionId: sid,
          name: s.acc.name,
          isBot: false,
          team,
          slot,
          aircraftId: acId,
          equippedIrType: loadout.irType,
          equippedRadarType: loadout.radarType,
          equippedBombId: loadout.bombId,
          bombSpec: loadout.bombSpec,
          equippedIrCount: loadout.irCount,
          equippedRadarCount: loadout.radarCount,
          equippedStations: loadout.stations,
          gunId: loadout.gunId,
          skinId: loadout.skinId,
          squadCode: s.squadCode || null,
          kills: 0,
          assists: 0,
          deaths: 0,
          baseDmgDealt: 0,
          matchRawXp: 0,
          matchSilver: 0,
          ffHits: 0,
          ffKills: 0,
          ffXpPenalty: 0,
          settled: false
        };
        initPlaneSpawnState(plane, slot, mapId, false, true);
        match.planes.set(plane.id, plane);

        s.matchId = matchId;
        if (!isBotMode) {
          s.acc.profile.matches = (s.acc.profile.matches || 0) + 1;
          markDirty();
        }
      }
    }

    for (const team of ["blue", "red"]) {
      while ((team === "blue" ? blueCount : redCount) < HA_CONFIG.teamSize) {
        const slot = team === "blue" ? blueCount++ : redCount++;
        const botId = isBotMode ? `bot_${team}_${slot}_${matchId}` : String(pvpFillSeq += 1 + Math.floor(Math.random() * 29));
        const acId = pickBotAircraft(slot);
        const acDef = AIRCRAFT[acId] || AIRCRAFT.sopwith_camel;
        const skinPool = AIRCRAFT_SKINS[acId] || [];
        const plane = {
          id: botId,
          netIdx: netIdxCounter++,
          sessionId: null,
          name: isBotMode ? `${pickBotName()} [BOT]` : makePlayerLikeName(takenNames),
          isBot: true,
          team,
          slot,
          aircraftId: acId,
          bombSpec: resolveBombLoadoutSpec(acDef, null),
          skinId: !isBotMode && skinPool.length && Math.random() < 0.35 ? skinPool[Math.floor(Math.random() * skinPool.length)].id : "default",   // PVP: some fill-ins own a skin, like real players
          kills: 0,
          assists: 0,
          deaths: 0,
          baseDmgDealt: 0,
          aiState: {
            targetId: null,
            targetBaseId: null,
            phase: "takeoff",
            burstUntil: 0,
            pauseUntil: 0,
            extendUntil: 0,
            evadeSign: Math.random() < 0.5 ? -1 : 1,
            wobbleSeed: Math.random() * 100,
            patrolAngle: Math.random() * Math.PI * 2,
            bombErrX: (Math.random() - 0.5) * 84,
            bombErrZ: (Math.random() - 0.5) * 84,
            nextBotMissileAt: 0
          }
        };
        initPlaneSpawnState(plane, slot, mapId, false, false);
        match.planes.set(plane.id, plane);
      }
    }

    matches.set(matchId, match);

    const roster = Array.from(match.planes.values()).map((p) => {
      const d = AIRCRAFT[p.aircraftId] || AIRCRAFT.sopwith_camel;
      return {
        idx: p.netIdx,
        id: p.id,
        name: p.name,
        team: p.team,
        ac: p.aircraftId,
        sk: p.skinId || "default",
        rc: d.roleClass,
        jet: d.isJet ? 1 : 0,
        ab: d.afterburner ? 1 : 0,
        bot: p.isBot && match.isBotMode ? 1 : 0,            // PVP: fill-ins are never flagged to the clients
        mhp: p.maxHp,
        mammo: p.maxAmmo,
        mbombs: p.maxBombs,
        bmass: p.bombUnitMass || 0,
        bdrag: p.bombUnitDrag || 0,
        bt: p.equippedBombId || "none",
        mir: p.irMax,
        mrad: p.radarMax,
        irt: p.irType || null,
        radt: p.radarType || null,
        ld: p.stnLoad || "",
        mfl: p.maxFlares,
        gr: p.gearRetractable ? 1 : 0,
        hfg: d.hasFrontGuns ? 1 : 0,
        gc: (d.gunners || []).length
      };
    });

    const basesMeta = match.bases.map((b) => ({
      id: b.id, team: b.team, name: b.name,
      x: b.x, y: Math.round(b.y * 10) / 10, z: b.z,
      radius: b.radius, maxHp: b.maxHp
    }));

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (!s) continue;
      sendJson(s.ws, {
        type: "match_start",
        matchId,
        mapId,
        weather,
        timeOfDay,
        mapName: mapDef.name,
        myId: p.id,
        myIdx: p.netIdx,
        team: p.team,
        aircraftId: p.aircraftId,
        waitingDeploy: true,
        isBotMode: match.isBotMode,
        tierMin: match.tierMin,
        tierMax: match.tierMax,
        tickets: match.tickets,
        durationSec: HA_CONFIG.matchDurationSec,
        roster,
        bases: basesMeta
      });
    }
  }

  function tryLaunchTierMatchedQueue(now) {
    if (queue.length === 0) return;

    const anchor = queue[0];
    const pickedGroups = [];
    let totalHumans = 0;

    for (const grp of queue) {
      if (Math.abs(grp.tier - anchor.tier) > 1) continue;
      if (totalHumans + grp.sids.length > HA_CONFIG.teamSize * 2) continue;
      pickedGroups.push(grp);
      totalHumans += grp.sids.length;
    }

    const fullLobby = totalHumans >= HA_CONFIG.teamSize * 2;
    const timerExpired = (now - anchor.joinedAt) >= HA_CONFIG.queueDurationSec * 1000;
    if (!fullLobby && !timerExpired) return;

    const pickedSet = new Set(pickedGroups);
    for (let i = queue.length - 1; i >= 0; i--) {
      if (pickedSet.has(queue[i])) queue.splice(i, 1);
    }

    createMatch(
      pickedGroups.map((g) => g.sids),
      anchor.tier,
      false,
      now,
      "random",          // PVP: always a random map
      "random_calm",     // PVP: random weather, never rain or thunderstorm
      "random"           // PVP: random time of day
    );
  }

  function broadcastMatch(match, obj) {
    const raw = JSON.stringify(obj);
    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (s && s.ws && s.ws.readyState === 1) s.ws.send(raw);
    }
  }

  function notifyPilot(plane, text, color = "#facc15") {
    if (plane.isBot) return;
    const s = sessions.get(plane.sessionId);
    if (s) sendJson(s.ws, { type: "toast", text, color });
  }

  // ==================== PART DAMAGE, FIRE & ASSIST/MOST-DAMAGE KILL RESOLUTION ====================
  function ignitePart(plane, partKey, fromSpread = false) {
    if (!plane.fires) plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    if (plane.fires[partKey] > 0) return false;
    plane.fires[partKey] = 0.05;
    if (!plane.isBot) {
      const label = PART_LABELS[partKey] || partKey;
      const tip = partKey === "engine"
        ? "Cut throttle (S) & dive to extinguish!"
        : partKey === "tail"
          ? "Structural fire — dive fast!"
          : "Fuel fire — dive fast or bail out [J]!";
      notifyPilot(
        plane,
        fromSpread ? `FIRE SPREAD to ${label}!` : `FIRE in ${label}! ${tip}`,
        "#f97316"
      );
    }
    return true;
  }

  function applyLocalizedPartDamage(plane, hitWorldX, hitWorldY, hitWorldZ, dmg) {
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const fireProf = getAircraftFireProfile(def);
    const invQ = quatConj(plane.q);
    const loc = quatRotateVec(invQ, hitWorldX - plane.x, hitWorldY - plane.y, hitWorldZ - plane.z);

    const partDmg = Math.max(6, Math.round((dmg / Math.max(85, def.maxHp)) * 165));
    const prev = { ...plane.parts };
    let hitZone = "fuselage";
    let hitPartKey = null;

    // engines out on the wings (twin / four-engine props, Me 262, Canberra...): a wing hit near the nacelle also hits that side's engine
    const wingEngines = (def.engines || 1) > 1 && def.engLayout === "w";
    if (loc.x > 0.95) {
      plane.parts.wingL = Math.max(0, plane.parts.wingL - partDmg);
      hitZone = "Left Wing";
      hitPartKey = "wingL";
      if (wingEngines && Math.abs(loc.x) < 6.5 && Math.random() < 0.45) { plane.parts.engine = Math.max(0, plane.parts.engine - Math.round(partDmg * 0.6)); plane.engSide = 1; }
    } else if (loc.x < -0.95) {
      plane.parts.wingR = Math.max(0, plane.parts.wingR - partDmg);
      hitZone = "Right Wing";
      hitPartKey = "wingR";
      if (wingEngines && Math.abs(loc.x) < 6.5 && Math.random() < 0.45) { plane.parts.engine = Math.max(0, plane.parts.engine - Math.round(partDmg * 0.6)); plane.engSide = -1; }
    } else if (loc.z < -1.15) {
      plane.parts.tail = Math.max(0, plane.parts.tail - partDmg);
      hitZone = "Tail / Rudder";
      hitPartKey = "tail";
    } else if (loc.z > 0.75) {
      plane.parts.engine = Math.max(0, plane.parts.engine - partDmg);
      hitZone = "Engine";
      hitPartKey = "engine";
      if (!plane.engSide) plane.engSide = loc.x >= 0 ? 1 : -1;
    } else {
      const splash = Math.round(partDmg * 0.45);
      if (loc.z >= 0) {
        plane.parts.engine = Math.max(0, plane.parts.engine - splash);
        hitPartKey = "engine";
      } else {
        plane.parts.tail = Math.max(0, plane.parts.tail - splash);
        hitPartKey = "tail";
      }
    }

    if (hitPartKey && plane.hp > 0 && (!plane.fires || plane.fires[hitPartKey] <= 0)) {
      const baseChance =
        hitPartKey === "engine" ? 0.14 :
        (hitPartKey === "wingL" || hitPartKey === "wingR") ? 0.11 : 0.04;
      const dmgScale = clamp(dmg / 26, 0.55, 2.2);
      const wornBonus = plane.parts[hitPartKey] < 55 ? 1.45 : 1.0;
      const igniteChance = clamp(baseChance * dmgScale * wornBonus * fireProf.igniteMult, 0, 0.48);
      if (Math.random() < igniteChance) {
        ignitePart(plane, hitPartKey, false);
      }
    }

    if (!plane.isBot) {
      if (prev.wingL > 0 && plane.parts.wingL <= 0) notifyPilot(plane, "CRITICAL: Left Wing BROKEN! Heavy roll pull left!", "#ef4444");
      else if (prev.wingR > 0 && plane.parts.wingR <= 0) notifyPilot(plane, "CRITICAL: Right Wing BROKEN! Heavy roll pull right!", "#ef4444");
      else if (prev.tail > 0 && plane.parts.tail <= 0) notifyPilot(plane, "CRITICAL: Tail Rudder DESTROYED! Yaw control lost!", "#ef4444");
      else if (prev.engine > 0 && plane.parts.engine <= 0) notifyPilot(plane, (def.engines || 1) > 1 ? "CRITICAL: ALL ENGINES DEAD! Glide to runway or hold J to eject!" : "CRITICAL: Engine DEAD! Glide to runway or hold J to eject!", "#ef4444");
      else if ((def.engines || 1) > 1) {
        const n = def.engines, lostOf = (h) => h <= 0 ? n : Math.min(n - 1, Math.floor((1 - h / 100) * n + 1e-6));
        const was = lostOf(prev.engine), now = lostOf(plane.parts.engine);
        if (now > was) notifyPilot(plane, `Engine out! ${n - now} of ${n} running${def.engLayout === "w" ? " — hold rudder against the yaw" : ""}`, "#f97316");
      }
      else if (prev.engine > 45 && plane.parts.engine <= 45) notifyPilot(plane, "WARNING: Engine damaged — losing thrust!", "#f97316");
    }

    return hitZone;
  }

  function stepPlaneFires(match, plane, dt, now) {
    const fires = plane.fires;
    if (!fires) return true;
    const activeKeys = ["engine", "wingL", "wingR", "tail"].filter((k) => fires[k] > 0);
    if (activeKeys.length === 0) return true;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const fireProf = getAircraftFireProfile(def);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const fastDive = !plane.onGround && speed > def.maxSpeed * 0.86 && plane.vy < -6;
    const throttleCut = plane.throttle < 0.14;

    for (const k of activeKeys) {
      fires[k] += dt;
      const age = fires[k];

      const prevPart = plane.parts[k];
      const partBurnRate =
        k === "engine" ? 8.2 :
        (k === "wingL" || k === "wingR") ? 7.4 : 6.2;
      plane.parts[k] = Math.max(0, plane.parts[k] - partBurnRate * dt);
      plane.hp = Math.max(0, plane.hp - (k === "tail" ? 3.2 : 5.2) * dt);

      if (prevPart > 0 && plane.parts[k] <= 0 && !plane.isBot) {
        if (k === "wingL") notifyPilot(plane, "FIRE BURNED OFF Left Wing!", "#ef4444");
        else if (k === "wingR") notifyPilot(plane, "FIRE BURNED OFF Right Wing!", "#ef4444");
        else if (k === "tail") notifyPilot(plane, "FIRE DESTROYED Tail Rudder!", "#ef4444");
        else if (k === "engine") notifyPilot(plane, "FIRE KILLED the Engine!", "#ef4444");
      }

      let extPerSec = 0;
      if (k === "engine") {
        extPerSec = 0.045 + (throttleCut ? 0.22 : 0) + (fastDive ? 0.14 : 0) + (plane.parts.engine <= 0 ? 0.10 : 0);
      } else if (k === "wingL" || k === "wingR") {
        extPerSec = (0.032 + (fastDive ? 0.11 : 0)) * fireProf.selfSeal;
        if (plane.parts[k] <= 0) extPerSec += 0.12;
      } else {
        extPerSec = 0.095 + (fastDive ? 0.12 : 0);
      }

      if (age > 1.2 && Math.random() < extPerSec * dt) {
        fires[k] = 0;
        notifyPilot(plane, `${PART_LABELS[k]} fire EXTINGUISHED!`, "#4ade80");
        continue;
      }

      if (age > 3.2) {
        const spreadProbPerSec = (k === "tail" ? 0.03 : 0.075) * (throttleCut && k === "engine" ? 0.35 : 1.0);
        if (Math.random() < spreadProbPerSec * dt) {
          const neighbors =
            k === "engine" ? ["wingL", "wingR", "tail"] :
            k === "wingL"  ? ["engine", "tail"] :
            k === "wingR"  ? ["engine", "tail"] :
                             ["wingL", "wingR"];
          const targetPart = neighbors[Math.floor(Math.random() * neighbors.length)];
          if (fires[targetPart] <= 0 && plane.parts[targetPart] > 0) {
            ignitePart(plane, targetPart, true);
          }
        }
      }

      const isFuelZone = (k === "wingL" || k === "wingR" || k === "engine");
      if (isFuelZone && age > 5.5) {
        const multiFireBonus = activeKeys.length >= 2 ? 1.8 : 1.0;
        const critPartBonus = plane.parts[k] < 22 ? 2.1 : 1.0;
        const explodePerSec = 0.055 * multiFireBonus * critPartBonus * fireProf.explodeMult;
        if (Math.random() < explodePerSec * dt) {
          destroyPlane(
            match,
            plane,
            k === "engine" ? "Engine fire caused catastrophic explosion!" : "Wing fuel tank exploded from fire!",
            plane.lastAttackerId,
            now
          );
          return false;
        }
      }
    }

    if (plane.hp <= 0) {
      destroyPlane(match, plane, "Burned down by onboard fire!", plane.lastAttackerId, now);
      return false;
    }

    return true;
  }

  function destroyPlane(match, victim, cause, directAttackerId, now, isEject = false, isWaterCrash = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    victim.deaths++;
    victim.respawnAt = now + HA_CONFIG.respawnDelaySec * 1000;
    match.tickets[victim.team] = Math.max(0, match.tickets[victim.team] - 1);

    const directAttacker = directAttackerId ? match.planes.get(directAttackerId) : null;
    const isDirectFriendlyFire = Boolean(directAttacker && directAttacker.id !== victim.id && directAttacker.team === victim.team);

    let killer = null;
    let killerName = null;
    const assistPlanes = [];

    if (isDirectFriendlyFire) {
      killer = directAttacker;
      killerName = `${killer.name} [FRIENDLY FIRE]`;
      if (!killer.isBot) {
        killer.ffKills = (killer.ffKills || 0) + 1;
        const tkXpPen = 180 * killer.ffKills * killer.ffKills;
        killer.ffXpPenalty = (killer.ffXpPenalty || 0) + tkXpPen;
        const ks = sessions.get(killer.sessionId);
        if (ks) {
          ks.acc.profile.credits = Math.max(0, (ks.acc.profile.credits || 0) - 90 * killer.ffKills);
          markDirty();
          sendJson(ks.ws, {
            type: "toast",
            text: `FRIENDLY FIRE KILL on ${victim.name}! (-${tkXpPen} Research XP, -${90 * killer.ffKills} Silver)`,
            color: "#ef4444"
          });
        }
      }
    } else {
      let topEnemy = null;
      let topDmg = 0;
      const minAssistDmg = Math.max(12, victim.maxHp * 0.08);

      if (victim.damageBy && victim.damageBy.size > 0) {
        for (const [aid, dealt] of victim.damageBy.entries()) {
          const cand = match.planes.get(aid);
          if (!cand || cand.id === victim.id || cand.team === victim.team) continue;
          if (dealt > topDmg) {
            topDmg = dealt;
            topEnemy = cand;
          }
        }
      }

      if (!topEnemy && directAttacker && directAttacker.team !== victim.team) {
        topEnemy = directAttacker;
      } else if (!topEnemy && now - (victim.lastHitAt || 0) < 16000 && victim.lastAttackerId) {
        const lastCand = match.planes.get(victim.lastAttackerId);
        if (lastCand && lastCand.team !== victim.team) topEnemy = lastCand;
      }

      if (topEnemy) {
        killer = topEnemy;
        killer.kills++;
        killerName = killer.name;

        const r = awardPilotProgress(match, killer, 150, 95, 120);
        if (!killer.isBot) {
          const ks = sessions.get(killer.sessionId);
          if (ks) {
            if (!match.isBotMode) ks.acc.profile.kills = (ks.acc.profile.kills || 0) + 1;
            sendJson(ks.ws, { type: "sfx", k: "kill" });
            sendJson(ks.ws, {
              type: "toast",
              text: `KILL: ${victim.name}! (+${r.silver} Silver, +${r.xp} XP)`,
              color: "#4ade80"
            });
          }
        }

        if (victim.damageBy && victim.damageBy.size > 0) {
          for (const [aid, dealt] of victim.damageBy.entries()) {
            if (aid === killer.id || dealt < minAssistDmg) continue;
            const assister = match.planes.get(aid);
            if (!assister || assister.team === victim.team) continue;
            assister.assists = (assister.assists || 0) + 1;
            assistPlanes.push(assister);
            const ar = awardPilotProgress(match, assister, 70, 48, 50);
            if (!assister.isBot) {
              const as = sessions.get(assister.sessionId);
              if (as) {
                if (!match.isBotMode) as.acc.profile.assists = (as.acc.profile.assists || 0) + 1;
                sendJson(as.ws, {
                  type: "toast",
                  text: `ASSIST on ${victim.name}! (+${ar.silver} Silver, +${ar.xp} XP)`,
                  color: "#38bdf8"
                });
              }
            }
          }
        }
      }
    }

    if (!victim.isBot) {
      const vs = sessions.get(victim.sessionId);
      if (vs) {
        if (!match.isBotMode) vs.acc.profile.deaths = (vs.acc.profile.deaths || 0) + 1;
        markDirty();
        if (!isEject) sendJson(vs.ws, { type: "sfx", k: "explode" });
      }
    }

    if (isEject) {
      match.events.push([2, Math.round(victim.x), Math.round(victim.y + 3), Math.round(victim.z)]);
    }

    broadcastMatch(match, {
      type: "plane_destroyed",
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      killerName,
      assistsCount: assistPlanes.length,
      cause,
      isEject: Boolean(isEject),
      isWater: Boolean(isWaterCrash),
      x: Math.round(victim.x),
      y: Math.round(victim.y),
      z: Math.round(victim.z),
      tickets: match.tickets,
      scores: match.scores
    });
  }
  // ==================== RUNWAY REARM/REPAIR RESET TO START OF RUNWAY ====================
  function resetPlaneToRunwayStart(plane, mapId) {
    const rw = HA_CONFIG.runways[plane.team];
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const isBlue = plane.team === "blue";
    const alongStart = rw.length * 0.5 - 42;
    const x = rw.x;
    const z = isBlue ? (rw.z + alongStart) : (rw.z - alongStart);
    const restPitch = def.groundPitch || 0;

    plane.x = x;
    plane.y = runwayRestY(def.id, rw.y);
    plane.z = z;
    plane.vx = 0;
    plane.vy = 0;
    plane.vz = 0;
    plane.q = quatNormalize(
      quatMultiply(quatFromHeading(rw.heading), quatFromAxisAngle(1, 0, 0, -restPitch))
    );
    plane.angVel = { p: 0, r: 0, y: 0 };
    plane.engSide = 0;
    plane.throttle = plane.isBot ? 1.0 : 0.25;
    plane.hp = plane.maxHp;
    plane.parts = { wingL: 100, wingR: 100, tail: 100, engine: 100 };
    plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    plane.ammo = plane.maxAmmo;
    plane.bombs = plane.maxBombs;
    plane.irCount = plane.irMax || 0;
    plane.radarCount = plane.radarMax || 0;
    stnReset(plane);
    plane.flares = plane.maxFlares || 0;
    plane.missileMode = plane.irCount > 0 ? "ir" : plane.radarCount > 0 ? "radar" : null;
    plane.seekerActive = Boolean(plane.missileMode);
    plane.lockTargetId = null;
    plane.lockProgress = 0;
    plane.lockState = 0;
    plane.incomingMissile = false;
    plane.nearestMissileDist = 0;
    plane.gunnerMode = false;
    plane.gearBroken = false;
    plane.gearDown = true;
    plane.flapStage = 0; plane.flapL = 0; plane.flapR = 0; plane.flapBrokenL = false; plane.flapBrokenR = false;
    plane.abOn = false; plane.brk = 0; plane.wbk = 0; plane.noseOver = 0; plane.noseOverT = 0; plane.tipStress = 0; plane.propBroken = false; plane.tipLuck = 0.7 + Math.random() * 0.9;
    plane.cobraT = 0; plane.touchT = 0; plane.liftGrace = 0;
    plane.onGround = true;
    plane.landStatus = "runway";
    plane.stalling = 0;
    plane.repairTimer = 0;
    plane.repairNotified = false;
    plane.stoppedForcedTimer = 0;
    plane.damageBy = new Map();
    plane.gForce = 1.0;
    plane.gBlack = 0;
    plane.gRed = 0;
    plane.glocTimer = 0;

    if (!plane.isBot) {
      const s = sessions.get(plane.sessionId);
      if (s) sendJson(s.ws, { type: "runway_reset", team: plane.team });
    }
  }

  function breakFlap(plane, side, why) {
    if (side === "L") { if (plane.flapBrokenL) return; plane.flapBrokenL = true; }
    else { if (plane.flapBrokenR) return; plane.flapBrokenR = true; }
    if (plane.isBot) return;
    const s = sessions.get(plane.sessionId);
    if (s) sendJson(s.ws, { type: "sfx", k: "hit_self" });
    notifyPilot(plane, `${side === "L" ? "LEFT" : "RIGHT"} FLAP LOST (${why})! ${plane.flapStage ? "The aircraft will roll toward the working flap — counter with aileron." : "Repair on your runway."}`, "#f87171");
  }

  // ==================== AUTHORITATIVE FLIGHT STEP ====================
  function stepPlanePhysics(match, plane, dt, now) {
    const mapId = match.mapId || "kursk_fields";

    if (plane.waitingDeploy) return;

    if (!plane.alive) {
      if (plane.respawnAt > 0 && now >= plane.respawnAt && match.tickets[plane.team] > 0) {
        initPlaneSpawnState(plane, plane.slot, mapId, false, false);
        const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
        const msgTxt = def.roleClass === "bomber"
          ? "Bomber airborne at high altitude! Hold X to drop bombs, press Y to switch Gunners."
          : def.roleClass === "interceptor"
            ? "Interceptor airborne! Climb and hunt enemy threats!"
            : "Cleared for takeoff! Hold R (throttle up), press S to rotate, G after liftoff to raise gear.";
        notifyPilot(plane, msgTxt, "#38bdf8");
      }
      return;
    }

    if (!stepPlaneFires(match, plane, dt, now)) return;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };
    stnSyncWings(plane);                      // a broken wing takes its bombs / missiles with it

    const res = stepFlightKinematics(plane, def, plane.input || {}, dt, mapId, false);
    plane.ackSeq = plane.lastInputSeq || 0;
    if (plane.ackSeq > 0) {
      plane.ackElapsedMs = Math.min(1200, (plane.ackElapsedMs || 0) + dt * 1000);
    }

    if (res.hitWater) {
      destroyPlane(match, plane, "Crashed into the water!", null, now, false, true);
      return;
    }

    if (res.touchedDown) {
      plane.tipLuck = 0.7 + Math.random() * 0.9;      // how readily THIS landing's braking tips the nose over
      const { bellyY, rw, sinkRate, upright, nosePitch, finalSpd } = res;
      const crashSinkLimit = def.maxHp >= 260 ? 18.0 : def.maxHp >= 170 ? 15.5 : 13.0;
      const closing = res.closing || sinkRate, slopeRad = res.slope || 0;
      const horizV = Math.hypot(plane.vx, plane.vz);
      const fatalCrash =
        sinkRate > crashSinkLimit ||
        (!rw && closing > crashSinkLimit) ||                                  // hit a slope: what counts is the closing speed on the surface, not only the vertical speed
        (!rw && slopeRad > 0.5 && horizV > 55) ||                             // steep mountain side (> ~29 deg) taken at speed
        (!rw && slopeRad > 0.3 && closing > crashSinkLimit * 0.62) ||
        upright < 0.62 ||
        nosePitch < -0.42 ||
        (!rw && finalSpd > def.takeoffSpeed * 1.75 && sinkRate > 8.5);

      if (fatalCrash) {
        plane.y = bellyY;
        destroyPlane(match, plane, "Crashed into terrain!", null, now);
        return;
      }

      // a wing torn off takes its landing gear with it (when the gear hangs from the wing): the landing becomes a belly landing
      const wingGearLost = gearMountedOnWing(plane.aircraftId) && ((parts.wingL ?? 100) <= 0 || (parts.wingR ?? 100) <= 0);
      const gearReady = plane.gearDown && !plane.gearBroken && !wingGearLost;
      // rotating / hopping off the runway and settling back (tail scrape, short hop) is part of a take-off, never a crash: no damage
      const takeoffHop = Boolean(rw) && now - (plane.liftoffAt || 0) < 6000;
      // a heavy touchdown can collapse the gear before the hard limit: the harder the sink rate, the likelier (no chance below the tolerance)
      const gearTol = def.maxHp >= 260 ? 5.8 : def.maxHp >= 170 ? 5.4 : 5.0;
      const gearSnap = gearReady && !takeoffHop && sinkRate > gearTol && Math.random() < clamp((sinkRate - gearTol) / (7.8 - gearTol), 0, 1) * 0.9;
      if (rw && gearReady && !gearSnap && (sinkRate <= 7.8 || (takeoffHop && sinkRate <= 11)) && upright >= 0.80) {
        plane.onGround = true;
        plane.landStatus = "runway";
        plane.repairTimer = 0;
        plane.repairNotified = false;
        // no snap: the struts absorb the sink rate (see stepFlightKinematics), the aircraft settles by itself
        const freshLanding = now - (plane.lastLandingAt || 0) > 8000;     // a bounce is not a second landing
        plane.lastLandingAt = now;
        if (!plane.isBot) {
          const s = sessions.get(plane.sessionId);
          if (s) {
            sendJson(s.ws, { type: "sfx", k: sinkRate > 5.2 ? "land_forced" : "land_clean" });
            if (rw.team === plane.team && freshLanding) {
              if (!match.isBotMode) s.acc.profile.landings = (s.acc.profile.landings || 0) + 1;
              notifyPilot(
                plane,
                sinkRate > 5.2 ? "Hard touchdown! Come to a full stop (S) for 10s to repair & rearm." : sinkRate < 2.2 ? "Smooth Touchdown! Come to a full stop (S) for 10s to repair & rearm." : "Clean Runway Touchdown! Come to a full stop (S) for 10s to repair & rearm.",
                sinkRate > 5.2 ? "#facc15" : "#4ade80"
              );
            }
          }
        }
      } else {
        const forgotGear = rw && !gearReady && !wingGearLost;
        plane.onGround = true;
        plane.landStatus = "forced";
        plane.gearBroken = true;
        plane.repairTimer = 0;
        plane.repairNotified = false;
        plane.lastLandingAt = now;
        plane.hardNoted = true;
        const impactDmg = Math.round(
          Math.max(12, sinkRate * 3.8 + (rw ? (forgotGear ? 16 : 0) : 18) + (1 - upright) * 35)
        );
        plane.hp = Math.max(0, plane.hp - impactDmg);
        if (!plane.isBot) {
          const s = sessions.get(plane.sessionId);
          if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
        }
        if (plane.hp <= 0) {
          destroyPlane(match, plane, forgotGear ? "Destroyed in gear-up belly landing!" : "Destroyed during forced landing!", null, now);
          return;
        }
        notifyPilot(
          plane,
          wingGearLost
            ? `LANDING GEAR TORN OFF WITH THE WING — BELLY LANDING! (-${impactDmg} HP) ${rw ? "Stop 10s on runway to repair!" : "Hold S to stop for base recovery!"}`
            : forgotGear
            ? `BELLY LANDING — GEAR WAS UP [G]! (-${impactDmg} HP) Stop 10s on runway to repair!`
            : gearSnap
            ? `LANDING GEAR COLLAPSED — too hard a touchdown (${sinkRate.toFixed(1)} m/s)! (-${impactDmg} HP) ${rw ? "Stop completely for 10s to repair!" : "Hold S to stop for base recovery!"}`
            : `FORCED LANDING! (-${impactDmg} HP) ${rw ? "Stop completely for 10s to repair!" : "Hold S to stop for base recovery!"}`,
          "#f97316"
        );
      }
      return;
    }

    // ---- flaps: a shot-up wing takes its flap along; flying a lowered flap too fast rips it off (one side first, the other a moment later)
    if (hasFlaps(def)) {
      if (!plane.flapBrokenL && (parts.wingL ?? 100) < 40) breakFlap(plane, "L", "wing damage");
      if (!plane.flapBrokenR && (parts.wingR ?? 100) < 40) breakFlap(plane, "R", "wing damage");
      const stg = plane.flapStage || 0;
      if (stg && !(plane.flapBrokenL && plane.flapBrokenR)) {
        const lim = flapSpeedLimit(def, stg);
        const spdNow = Math.hypot(plane.vx, plane.vy, plane.vz);
        if (spdNow > lim) {
          plane.flapOverT = (plane.flapOverT || 0) + dt;
          if (plane.flapOverT > 0.35) {
            breakFlap(plane, plane.flapBrokenL ? "R" : plane.flapBrokenR ? "L" : (Math.random() < 0.5 ? "L" : "R"), "over-speed");
            plane.flapOverT = -(0.35 + Math.random() * 0.6);
          }
        } else {
          plane.flapOverT = 0;
          if (spdNow > lim * 0.92 && now - (plane.flapWarnAt || 0) > 2500) {
            plane.flapWarnAt = now;
            notifyPilot(plane, "FLAP OVER-SPEED — slow down or retract flaps [F]!", "#facc15");
          }
        }
      }
    }

    if (res.onGroundRoll && res.hardImpact > 4.6 && !plane.hardNoted && plane.landStatus !== "forced") {
      plane.hardNoted = true;                       // the struts bottomed out
      const dmgH = Math.round((res.hardImpact - 4.6) * 9);
      plane.hp = Math.max(1, plane.hp - dmgH);
      if (!plane.isBot) {
        const s = sessions.get(plane.sessionId);
        if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
        notifyPilot(plane, `HARD LANDING! Struts bottomed out (-${dmgH} HP)`, "#f97316");
      }
    }

    if (res.onGroundRoll && res.hardImpact > 6.2 && plane.gearDown && !plane.gearBroken && plane.landStatus !== "forced" && Math.random() < clamp((res.hardImpact - 6.2) / 5, 0, 0.8)) {
      plane.gearBroken = true;                       // the strut gave way under the impact
      plane.landStatus = "forced";
      plane.hardNoted = true;
      if (!plane.isBot) {
        const s = sessions.get(plane.sessionId);
        if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
        notifyPilot(plane, "LANDING GEAR BROKE under the impact! Stop completely to recover.", "#ef4444");
      }
    }

    // tail strike: scraping the rear fuselage is free while taking off, but touching the runway on a landing (or a flare that is too steep) hurts
    // in proportion to how fast the tail hit the surface
    if (res.tailScrape && res.tailHit > 1.6 && now - (plane.liftoffAt || 0) > 6000 && now >= (plane.tailHitCdAt || 0) &&
        (!res.onGroundRoll || now - (plane.lastLandingAt || 0) < 9000)) {
      plane.tailHitCdAt = now + 700;
      const strike = res.tailHit - 1.6;
      const dmgTail = Math.round(clamp(strike * 9, 3, 55));
      const dmgHp = Math.round(clamp(strike * 4, 1, 40));
      if (plane.parts) plane.parts.tail = Math.max(plane.parts.tail > 0 ? 1 : 0, (plane.parts.tail ?? 100) - dmgTail);
      plane.hp = Math.max(1, plane.hp - dmgHp);
      if (!plane.isBot) {
        const s = sessions.get(plane.sessionId);
        if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
        notifyPilot(plane, strike > 4 ? `TAIL STRIKE! Rear fuselage damaged (-${dmgTail}% tail, -${dmgHp} HP) — lower the nose on landing` : `Tail scraped the runway (-${dmgTail}% tail) — lower the nose before touchdown`, strike > 4 ? "#ef4444" : "#f97316");
      }
    }

    // sliding / rolling into a mountain side after a forced landing (or rolling off a runway into rising ground) is a crash, not a landing
    if (res.onGroundRoll && !res.rw && (res.closing > crashSinkLimitFor(def) * 0.7 || (res.slope > 0.5 && res.postHoriz > 40))) {
      destroyPlane(match, plane, "Crashed into terrain!", null, now);
      return;
    }

    if (res.noseOverStart) {
      plane.tipLuck = 0.7 + Math.random() * 0.9;
      if (!plane.isBot) {
        const s = sessions.get(plane.sessionId);
        if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
        notifyPilot(plane, def.isJet || String(def.shape || "").startsWith("jet_") ? "Braked too hard — the nose dipped onto the ground!" : "NOSED OVER! Braked too hard — propeller broken. Stop on your runway to repair.", "#f97316");
      }
    }

    if (res.onGroundRoll) {
      if (res.liftedOff) {
        plane.liftoffAt = now;
        plane.repairTimer = 0;
        plane.repairNotified = false;
        plane.stoppedForcedTimer = 0;
        return;
      }

      const { rw, postHoriz } = res;
      const hasFire = getFireBitmask(plane.fires) > 0;
      const needsFix =
        plane.hp < plane.maxHp ||
        plane.ammo < plane.maxAmmo ||
        plane.bombs < plane.maxBombs ||
        plane.irCount < plane.irMax ||
        plane.radarCount < plane.radarMax ||
        plane.flares < plane.maxFlares ||
        plane.gearBroken ||
        plane.flapBrokenL || plane.flapBrokenR ||
        plane.propBroken ||
        hasFire ||
        parts.wingL < 100 || parts.wingR < 100 || parts.tail < 100 || parts.engine < 100;

      if (rw && rw.team === plane.team && postHoriz < 4.5 && needsFix) {
        if (hasFire) {
          plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
          notifyPilot(plane, "Airfield fire crew extinguished onboard fires!", "#4ade80");
        }
        if (!plane.repairNotified) {
          plane.repairNotified = true;
          notifyPilot(plane, "Stopped on friendly runway — repairing & rearming (10s)...", "#38bdf8");
        }
        plane.repairTimer = (plane.repairTimer || 0) + dt;
        if (plane.repairTimer >= HA_CONFIG.repairDurationSec) {
          resetPlaneToRunwayStart(plane, mapId);
          notifyPilot(plane, "Repaired & Rearmed at Runway Start! Hold the throttle key (R) for takeoff!", "#4ade80");
        }
      } else {
        plane.repairTimer = 0;
        plane.repairNotified = false;
      }

      if (!rw && plane.landStatus === "forced" && postHoriz < 4.0) {
        plane.stoppedForcedTimer = (plane.stoppedForcedTimer || 0) + dt;
        if (plane.stoppedForcedTimer >= 4.0) {
          resetPlaneToRunwayStart(plane, mapId);
          notifyPilot(plane, "Pilot rescued from forced landing! Returned to runway start (no ticket lost).", "#38bdf8");
          return;
        }
      } else {
        plane.stoppedForcedTimer = 0;
      }
      return;
    }

    if (res.liftedOff) {
      plane.liftoffAt = now;
      plane.repairTimer = 0;
      plane.repairNotified = false;
    }
  }

  // ==================== AIRFIELD ANTI-AIRCRAFT (AAA) DEFENSE BATTERIES ====================
  function stepAirfieldAAA(match, now) {
    const mapId = match.mapId || "kursk_fields";
    const aaRange = getAirfieldAaRange(match.tierMax || 1);
    const isJetMatch = (match.tierMax || 1) >= 5;
    const muzzleSpd = isJetMatch ? 940 : 680;
    const flakDmg = (match.tierMax || 1) >= 8 ? 38 : isJetMatch ? 30 : 22;

    for (const team of ["blue", "red"]) {
      const batteries = HA_CONFIG.aaBatteries[team] || [];
      for (const bat of batteries) {
        if (now < (match.aaCooldowns[bat.id] || 0)) continue;

        const gy = sampleTerrainHeight(bat.x, bat.z, mapId) + 6.5;
        let target = null;
        let bestDist = aaRange;

        for (const p of match.planes.values()) {
          if (!p.alive || p.waitingDeploy || p.team === team || p.onGround || spawnShielded(p)) continue;
          if (p.y > 2350) continue;
          const d = Math.hypot(p.x - bat.x, p.y - gy, p.z - bat.z);
          if (d < bestDist) {
            bestDist = d;
            target = p;
          }
        }

        if (!target) continue;

        match.aaCooldowns[bat.id] = now + (isJetMatch ? 360 : 480) + Math.floor(Math.random() * 140);

        const leadT = clamp(bestDist / muzzleSpd, 0, 1.55);
        const aimX = (target.x + target.vx * leadT) - bat.x;
        const aimY = (target.y + target.vy * leadT + 0.5 * 9.81 * leadT * leadT) - gy;
        const aimZ = (target.z + target.vz * leadT) - bat.z;
        const baseDir = normalize3(aimX, aimY, aimZ);

        const spread = bestDist < aaRange * 0.55 ? 0.014 : 0.024;
        const fDir = normalize3(
          baseDir.x + (Math.random() - 0.5) * 2 * spread,
          baseDir.y + (Math.random() - 0.5) * 2 * spread,
          baseDir.z + (Math.random() - 0.5) * 2 * spread
        );

        const bvx = fDir.x * muzzleSpd;
        const bvy = fDir.y * muzzleSpd;
        const bvz = fDir.z * muzzleSpd;

        match.bullets.push({
          id: nextBulletId++,
          ownerId: `aaa_${team}`,
          team,
          isAAA: true,
          damage: flakDmg,
          heavy: true,
          x: bat.x, y: gy, z: bat.z,
          vx: bvx, vy: bvy, vz: bvz,
          bornAt: now,
          maxLifeMs: 2400
        });

        match.events.push([
          0,
          team === "blue" ? 0 : 1,
          1,
          Math.round(bat.x * 10) / 10,
          Math.round(gy * 10) / 10,
          Math.round(bat.z * 10) / 10,
          Math.round(bvx),
          Math.round(bvy),
          Math.round(bvz),
          -1
        ]);
      }
    }
  }

  // ==================== REALISTIC IR & RADAR SEEKER (NO LOCK ON GROUNDED / LANDED PLANES!) ====================
  function getActiveMissileDef(plane) {
    if (plane.missileMode === "ir" && plane.irCount > 0 && plane.irType) {
      return MISSILE_TYPES[plane.irType] || null;
    }
    if (plane.missileMode === "radar" && plane.radarCount > 0 && plane.radarType) {
      return MISSILE_TYPES[plane.radarType] || null;
    }
    return null;
  }

  function computeTargetHeatFactor(target, oDef) {
    const thr = clamp(target.throttle || 0, 0, 1);
    const abActive = Boolean(oDef?.afterburner) && thr > 0.88;
    const baseJetHeat = oDef?.isJet ? 0.62 : 0.36;
    const throttleHeat = Math.pow(thr, 1.55) * (abActive ? 0.72 : 0.44);
    const fireHeat = getFireBitmask(target.fires) > 0 ? 0.45 : 0;
    return clamp(baseJetHeat * 0.45 + throttleHeat + fireHeat, 0.28, 1.35);
  }

  function isTargetGroundedOrLanded(target, mapId) {
    if (!target || target.onGround || target.waitingDeploy || target.landStatus === "runway" || target.landStatus === "forced") {
      return true;
    }
    const surfY = sampleSurfaceHeight(target.x, target.z, mapId);
    return (target.y - surfY) < 6.0;
  }

  function stepMissileSeeker(match, plane, dt, now) {
    if (!plane.alive || plane.waitingDeploy || plane.onGround || (plane.glocTimer || 0) > 0) {
      plane.lockTargetId = null;
      plane.lockProgress = 0;
      plane.lockState = 0;
      return;
    }

    if (plane.missileMode === "ir" && plane.irCount <= 0 && plane.radarCount > 0) {
      plane.missileMode = "radar";
    } else if (plane.missileMode === "radar" && plane.radarCount <= 0 && plane.irCount > 0) {
      plane.missileMode = "ir";
    }

    const mDef = getActiveMissileDef(plane);
    if (!mDef || !plane.seekerActive) {
      plane.lockTargetId = null;
      plane.lockProgress = 0;
      plane.lockState = 0;
      return;
    }

    const basis = getPlaneBasis(plane.q);
    const mapId = match.mapId || "kursk_fields";
    let bestTarget = null;
    let bestAlign = mDef.lockConeCos;
    let bestLockSpeedMult = 1.0;

    for (const other of match.planes.values()) {
      if (!other.alive || other.team === plane.team) continue;
      if (spawnShielded(other)) continue;
      if (isTargetGroundedOrLanded(other, mapId)) continue;

      const dx = other.x - plane.x;
      const dy = other.y - plane.y;
      const dz = other.z - plane.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < MISSILE_MIN_LOCK_RANGE || dist > mDef.maxRange) continue;

      const toDir = { x: dx / dist, y: dy / dist, z: dz / dist };
      const align = dot3(basis.fwd, toDir);
      if (align < bestAlign) continue;

      if (!hasTerrainLineOfSight(plane.x, plane.y, plane.z, other.x, other.y, other.z, mapId)) continue;

      const oDef = AIRCRAFT[other.aircraftId];
      let lockSpeedMult = 1.0;

      if (mDef.guidance === "ir") {
        if (now < (other.flareActiveUntil || 0) && Math.random() > mDef.flareResist) continue;
        // old IR heads staring into the sun see nothing but the sun
        if (sunGlare(match, toDir.x, toDir.y, toDir.z, (mDef.brain?.sunDeg || 0) * 1.2) > 0.35) continue;

        const heatFactor = computeTargetHeatFactor(other, oDef);
        const effectiveIrRange = mDef.maxRange * clamp(0.46 + heatFactor * 0.56, 0.42, 1.15);
        if (dist > effectiveIrRange) continue;

        if (!mDef.allAspect) {
          const oBasis = getPlaneBasis(other.q);
          const aspectDot = dot3(oBasis.fwd, toDir);
          const minAspect = (oDef?.afterburner && other.throttle > 0.88) ? -0.10 : 0.26;
          if (aspectDot < minAspect) continue;
        }
        lockSpeedMult = clamp(0.55 + heatFactor * 0.55, 0.45, 1.25);
      } else {
        // Radar lock is NOT affected by chaff. Beaming targets (flying perpendicular to the radar) sit in the
        // Doppler notch: harder / slower to lock, impossible when perfectly beamed at range.
        const radialSpd = Math.abs(other.vx * toDir.x + other.vy * toDir.y + other.vz * toDir.z);
        const notchLock = 1 - clamp(radialSpd / RADAR_NOTCH_SPEED, 0, 1);
        if (notchLock > 0.88 && dist > 450) continue;
        lockSpeedMult *= (1 - 0.6 * notchLock);

        const otherAgl = other.y - sampleSurfaceHeight(other.x, other.z, mapId);
        if (otherAgl < 48 && dist > 1150) continue;

        const inClouds = isSegmentInCloud(plane.x, plane.y, plane.z, other.x, other.y, other.z, mapId, match.weather);
        if (inClouds) {
          const cloudPenalty = mDef.cloudSens || 0.85;
          if (dist > mDef.maxRange * (1.0 - cloudPenalty * 0.48)) continue;
          if (Math.random() < cloudPenalty * 0.35) continue;
          lockSpeedMult = 0.48;
        }
      }

      bestAlign = align;
      bestTarget = other;
      bestLockSpeedMult = lockSpeedMult;
    }

    if (bestTarget) {
      if (plane.lockTargetId !== bestTarget.id) {
        plane.lockTargetId = bestTarget.id;
        plane.lockProgress = 0.08;
      } else {
        const rate = (dt / Math.max(0.35, mDef.lockTimeSec)) * bestLockSpeedMult;
        plane.lockProgress = clamp(plane.lockProgress + rate, 0, 1);
      }
      plane.lockState = plane.lockProgress >= 1 ? 3 : 2;
    } else {
      plane.lockTargetId = null;
      plane.lockProgress = Math.max(0, plane.lockProgress - dt * 2.2);
      plane.lockState = 1;
    }
  }

  function crashSinkLimitFor(d) { return d.maxHp >= 260 ? 18.0 : d.maxHp >= 170 ? 15.5 : 13.0; }

  function launchMissile(match, plane, now) {
    if (!plane.alive || plane.waitingDeploy || plane.onGround || (plane.glocTimer || 0) > 0) return false;
    if (now < (plane.nextMissileAt || 0)) return false;

    const mDef = getActiveMissileDef(plane);
    if (!mDef) {
      if (!plane.isBot) notifyPilot(plane, "No missiles remaining!", "#94a3b8");
      return false;
    }
    if (plane.lockState < 3 || !plane.lockTargetId) {
      if (!plane.isBot) notifyPilot(plane, `Wait for solid ${mDef.guidance.toUpperCase()} LOCK before firing [Space]!`, "#facc15");
      return false;
    }

    const target = match.planes.get(plane.lockTargetId);
    if (!target || !target.alive || isTargetGroundedOrLanded(target, match.mapId || "kursk_fields")) return false;

    if (mDef.guidance === "ir") plane.irCount = Math.max(0, plane.irCount - 1);
    else plane.radarCount = Math.max(0, plane.radarCount - 1);

    plane.nextMissileAt = now + 1100;
    plane.lockProgress = 0.22;
    plane.lockState = 2;

    const basis = getPlaneBasis(plane.q);
    const stn = stnTake(plane, mDef.guidance === "ir" ? "i" : "r");
    const side = stn ? -stn.side * (0.9 + 3.0 * stn.lat) : ((plane.irCount + plane.radarCount) % 2 === 0 ? 1 : -1) * 2.2;
    const sx = plane.x + basis.left.x * side - basis.up.x * 0.55 + basis.fwd.x * 3.5;
    const sy = plane.y + basis.left.y * side - basis.up.y * 0.55 + basis.fwd.y * 3.5;
    const sz = plane.z + basis.left.z * side - basis.up.z * 0.55 + basis.fwd.z * 3.5;

    const isRadar = mDef.guidance === "radar";
    const railKick = isRadar ? MISSILE_RAIL_KICK_RADAR : MISSILE_RAIL_KICK_IR;
    const prop = missilePropulsion(mDef);
    const dropSpd = isRadar ? 1.0 : 0.2;

    // where the missile starts: its own seeker, the launcher's beam, or datalink (active missiles fired from beyond pitbull range)
    const brain = mDef.brain || {};
    const tDist = Math.hypot(target.x - plane.x, target.y - plane.y, target.z - plane.z);
    let phase = "seeker";
    if (isRadar && brain.nav === "beam") phase = "beam";
    else if (isRadar && brain.pitbull && tDist > brain.pitbull) phase = "datalink";

    match.missiles.push({
      id: nextMissileId++,
      ownerId: plane.id,
      ownerNetIdx: plane.netIdx,
      launchSide: side,
      team: plane.team,
      targetId: target.id,
      guidance: mDef.guidance,
      mDef,
      x: sx, y: sy, z: sz,
      vx: plane.vx + basis.fwd.x * railKick - basis.up.x * dropSpd,
      vy: plane.vy + basis.fwd.y * railKick - basis.up.y * dropSpd,
      vz: plane.vz + basis.fwd.z * railKick - basis.up.z * dropSpd,
      boostDur: prop.boostDur,
      boostAccel: prop.boostAccel,
      sustainAccel: prop.sustainAccel,
      curTurnRate: 0,
      bornAt: now,
      maxLifeMs: Math.round(prop.lifeSec * 1000),
      phase,
      trk: { x: target.x, y: target.y, z: target.z, vx: target.vx, vy: target.vy, vz: target.vz }
    });

    if (!plane.isBot) {
      const s = sessions.get(plane.sessionId);
      if (s) sendJson(s.ws, { type: "sfx", k: "missile_launch" });
    }
    return true;
  }

  // ==================== MISSILE KINEMATICS & GUIDANCE TUNING ====================
  const MISSILE_REF_LAUNCH_SPEED = 230;        // m/s: velocidade de referência do caça para calibrar booster + sustain
  const MISSILE_REF_ALT = 1500;                // m: altitude de referência da calibração

  // Foguete sólido Boost-Sustain real (acende em t = 0 herdando plane.vx/vy/vz)
  const MISSILE_RAIL_KICK_IR = 55;             // m/s de impulso inicial na saída do trilho (IR)
  const MISSILE_RAIL_KICK_RADAR = 45;          // m/s de impulso inicial na saída (Radar)
  const MISSILE_BOOST_DUR_IR = 0.70;           // s de estágio booster forte (IR)
  const MISSILE_BOOST_DUR_RADAR = 0.90;        // s de estágio booster forte (Radar)
  const MISSILE_BOOST_ACCEL_IR = 410;          // m/s² (~42 G de empuxo real na saída)
  const MISSILE_BOOST_ACCEL_RADAR = 340;       // m/s² (~35 G de empuxo inicial para radar)
  const MISSILE_FUEL_MASS_FRAC = 0.22;         // 22% da massa é propelente (ganho de aceleração ao queimar)

  // Saída reta + rampa progressiva de curva
  const MISSILE_RAIL_CLEAR_IR = 0.36;          // s voando reto à frente do avião antes de começar a virar
  const MISSILE_RAIL_CLEAR_RADAR = 0.52;       // s (radar é maior e demora mais para abrir curva)
  const MISSILE_TURN_RAMP_IR = 1.05;           // s para a curva subir suavemente de 0% -> 100%
  const MISSILE_TURN_RAMP_RADAR = 1.50;
  const MISSILE_TURN_ACCEL = 3.8;              // rad/s²: inércia das aletas

  // Arrasto aerodinâmico (v²), arrasto induzido de curva (G² / (rho * v)) e gravidade
  const MISSILE_DRAG_BASE_IR = 60;             // m/s² de arrasto ao nível do mar a 450 m/s (rápido na saída, perde energia no planeio)
  const MISSILE_DRAG_BASE_RADAR = 40;          // m/s² (corpo mais longo/pesado retém mais energia)
  const MISSILE_DRAG_REF_SPEED = 450;          // m/s de referência do arrasto quadrático
  const MISSILE_TURN_DRAG_IR = 38;             // perda de energia ao puxar G (IR)
  const MISSILE_TURN_DRAG_RADAR = 60;          // perda de energia ao puxar G (Radar)
  const MISSILE_GRAVITY_K = 1.25;              // troca de energia cinética <-> altitude
  const MISSILE_STALL_SPEED = 160;             // m/s: abaixo disso após o burnout perde sustentação e cai

  /** Sizes booster + sustainer so the missile reaches its catalog peak speed (brain.mach, from a 230 m/s launch at 1500 m) right at
   *  burnout - the sustainer really keeps accelerating for the whole burn - and derives the flight time (battery / self-destruct
   *  timer) from the kinematic range: it ends when the coasting missile could no longer catch a fighter or has flown ~1.7x maxRange.
   *  Uses the very same integrator as stepMissiles. Cached per missile type. */
  function missilePropulsion(mDef) {
    if (mDef._prop) return mDef._prop;
    const isRadar = mDef.guidance === "radar";
    const burnSec = mDef.burnSec || 2.8;
    const boostDur = Math.min(burnSec * 0.45, isRadar ? MISSILE_BOOST_DUR_RADAR : MISSILE_BOOST_DUR_IR);
    const railKick = isRadar ? MISSILE_RAIL_KICK_RADAR : MISSILE_RAIL_KICK_IR;
    const baseDrag = isRadar ? MISSILE_DRAG_BASE_RADAR : MISSILE_DRAG_BASE_IR;
    const rho = clamp(Math.exp(-MISSILE_REF_ALT / 10500), 0.38, 1.0);
    const v0 = MISSILE_REF_LAUNCH_SPEED + railKick;
    const vPeak = (mDef.brain?.mach || 2.2) * HA_CONFIG.machSpeed;   // same speed-compressed Mach as the aircraft (285 m/s)
    const share = clamp(0.62 - burnSec * 0.04, 0.33, 0.55);                  // long burners leave more to the sustainer
    const boostAccel = (vPeak - v0) * share / boostDur + baseDrag * rho * 0.6;
    const dt = 1 / 30;
    const run = (sustainAccel, coastSec) => {
      let v = v0, t = 0, d = 0;
      const out = { vBurn: 0, life: 0 };
      while (t < burnSec + coastSec) {
        t += dt;
        let th = 0;
        if (t <= burnSec) th = (t < boostDur ? boostAccel : sustainAccel) / (1 - MISSILE_FUEL_MASS_FRAC * clamp(t / burnSec, 0, 1));
        v = Math.max(40, v + (th - baseDrag * rho * (v / MISSILE_DRAG_REF_SPEED) ** 2) * dt);
        d += v * dt;
        if (t <= burnSec) out.vBurn = v;
        else if (!out.life && (v < MISSILE_REF_LAUNCH_SPEED * 1.25 || d >= mDef.maxRange * 1.7)) { out.life = t; break; }
      }
      if (!out.life) out.life = t;
      return out;
    };
    let lo = 0, hi = 900;
    for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (run(mid, 0).vBurn < vPeak) lo = mid; else hi = mid; }
    const sustainAccel = (lo + hi) / 2;
    const life = run(sustainAccel, 40).life;
    mDef._prop = { boostDur, boostAccel, sustainAccel, lifeSec: clamp(life * 1.08, 6, 32) };
    return mDef._prop;
  }

  // ---- countermeasure balance (tuning knobs) ----
  // Goal: a missile is deadly if you ignore it, but a *well-timed* defence (flare/chaff + a hard break, ideally beaming the missile)
  // beats it most of the time; a single panic flare is a coin-flip, not a guarantee.
  const FLARE_ACTIVE_MS = 3000;          // how long one flare/chaff release keeps working (was 2400)
  const IR_FLARE_SPOOF = 1.9;            // IR seekers: spoof chance per second while flares are active (x (1 - flareResist) x heat factor)
  // Radar defence, realistic order of importance:  (1) BEAM the missile (Doppler notch)  (2) energy/g-limit (turn hard, make it bleed speed)
  // (3) chaff - useful against OLD seekers (Sparrow / R-24R class), nearly useless alone against modern pulse-Doppler/active seekers,
  // but still a real bonus when you are also beaming (the cloud hides you while you sit in the notch). Flares never affect radar.
  const CHAFF_ALONE_LOSS = 0.50;         // track-loss rate/s caused by chaff alone on a seeker with zero ECCM (scaled down by seeker generation)
  const CHAFF_MIN_RANGE = 160;           // inside this range the seeker is too close to be fooled
  const CHAFF_NOTCH_BONUS = 1.8;         // chaff + beaming: how much the notch loss rate is multiplied (x(1+bonus*chaffEff))
  // Low-altitude / ground clutter: the lower the TARGET is above the ground, the worse the seeker does - smoothly, no cliff.
  // Fully effective above CLUTTER_AGL_TOP, fully degraded at/below CLUTTER_AGL_FLOOR. Seekers looking DOWN at the target (missile above it)
  // suffer most; older seekers (multipathSens > 1) suffer more than modern pulse-Doppler ones.
  const CLUTTER_AGL_TOP = 700;           // m above ground where clutter starts to matter at all
  const CLUTTER_AGL_FLOOR = 60;          // m above ground where it is at its worst
  const CLUTTER_RADAR_LOSS = 1.00;       // radar: max track-loss rate per second (at the floor, looking down, mid range)
  const CLUTTER_IR_LOSS = 0.22;          // IR: much milder (hot ground / sun glint can still confuse the seeker)
  function lowAltFrac(target, mapId) {
    const agl = Math.max(0, target.y - sampleSurfaceHeight(target.x, target.z, mapId));
    const t = clamp((agl - CLUTTER_AGL_FLOOR) / (CLUTTER_AGL_TOP - CLUTTER_AGL_FLOOR), 0, 1);
    return 1 - t * t * (3 - 2 * t);
  }
  const RADAR_NOTCH_RATE = 1.45;         // Doppler notch strength: beaming is THE defence against radar missiles
  const IR_ENERGY_FLOOR = 0.30;          // an IR missile that has burnt out and bled speed can pull this fraction of its g at minimum

  function deployCountermeasures(match, plane, now) {
    if (!plane.alive || plane.waitingDeploy || plane.onGround || (plane.glocTimer || 0) > 0) return false;
    if ((plane.flares || 0) <= 0) {
      if (!plane.isBot) notifyPilot(plane, "Out of Flares / Chaff!", "#94a3b8");
      return false;
    }
    if (now < (plane.nextFlareAt || 0)) return false;

    plane.flares = Math.max(0, plane.flares - 1);
    plane.nextFlareAt = now + 750;
    plane.flareActiveUntil = now + FLARE_ACTIVE_MS;
    plane.chaffActiveUntil = now + FLARE_ACTIVE_MS;

    const basis = getPlaneBasis(plane.q);
    const sx = plane.x - basis.fwd.x * 2.4 - basis.up.x * 0.7;
    const sy = plane.y - basis.fwd.y * 2.4 - basis.up.y * 0.7;
    const sz = plane.z - basis.fwd.z * 2.4 - basis.up.z * 0.7;
    spawnDecoys(match, plane, now, sx, sy, sz, basis);

    match.events.push([
      5,
      Math.round(sx * 10) / 10,
      Math.round(sy * 10) / 10,
      Math.round(sz * 10) / 10,
      Math.round((plane.vx * 0.45 - basis.up.x * 16) * 10) / 10,
      Math.round((plane.vy * 0.45 - basis.up.y * 16 - 10) * 10) / 10,
      Math.round((plane.vz * 0.45 - basis.up.z * 16) * 10) / 10,
      plane.netIdx
    ]);

    if (!plane.isBot) {
      const s = sessions.get(plane.sessionId);
      if (s) sendJson(s.ws, { type: "sfx", k: "flare" });
    }
    return true;
  }

  // ==================== RADAR MISSILE TRACKING (NOTCH = main defence; chaff = bonus vs old seekers; JINK / LOS-RATE / ILLUMINATION) ====================
  const MISSILE_G_PER_TURNRATE = 30;   // airframe g limit = turnRate * 30 (early IR ~31 g ... modern IR ~65 g)
  const MISSILE_G_PER_TURNRATE_RADAR = 15; // radar missiles are bigger/heavier: ~20-35 g airframe limit (IR keeps 30/turnRate)
  const MISSILE_MIN_LOCK_RANGE = 280;  // seeker cannot be fired inside this range
  const RADAR_LOS_RATE_BASE = 0.22; // rad/s: seeker slew limit (+ECCM bonus); above it the track is lost
  const RADAR_NOTCH_SPEED = 85; // m/s of line-of-sight speed below which the target hides in the Doppler notch (~ +/-22 deg off the beam at 230 m/s)

  // ==================== SIMCADE MISSILE BRAINS: SEEKERS, NAVIGATION LAWS, DECOYS, DATALINK, SUN ====================
  // Every missile type has a "brain" (catalog.js MISSILE_BRAIN): how it navigates (pursuit / PN / augmented PN / beam rider), how
  // late its seeker reacts, how fast its seeker head can slew, whether the sun can steal it, whether it lofts, and for active
  // missiles when it goes "pitbull". The missile runs a small state machine:
  //   seeker   - its own seeker (IR, SARH echo or active radar after pitbull) tracks a real aircraft
  //   datalink - active / term missile before pitbull: flies to the target position fed by the launcher's radar (inertial when the
  //              launcher stops tracking). Silent on the target's RWR / missile warner (unless the launcher keeps illuminating)
  //   search   - pitbull: the missile radar looks around the predicted point and grabs whatever enemy is there (may be another one!)
  //   memory   - radar echo lost (notch / clutter / jink / clouds): keeps flying to the predicted point, may re-acquire
  //   decoy    - chasing a flare, a chaff cloud or the sun
  //   beam     - beam rider riding the launcher's radar beam
  //   null     - unguided, ballistic
  const SUN_DIR = (() => { const l = Math.hypot(800, 1400, 600); return { x: 800 / l, y: 1400 / l, z: 600 / l }; })();   // = client noon sun
  const sunOf = (match) => (match && match.sunDir) || SUN_DIR;                // the sun of this match's time of day (TIME_OF_DAY in catalog.js)
  const IR_DECOY_FOV_COS = Math.cos((13 * Math.PI) / 180);    // a flare competes only while it is inside this cone around the target
  const RADAR_DECOY_FOV_COS = Math.cos((10 * Math.PI) / 180);
  const FLARE_LIFE_MS = 2600;
  const CHAFF_LIFE_MS = 3400;
  const IR_SUN_SPOOF = 3.2;     // per second at full glare x (1 - flareResist)
  const IR_SLEW_LOSS = 2.6;
  const IR_FLARE_SPOOF_PER_FLARE = 1.25;   // per second per (fresh) flare in the seeker's view, x (1 - flareResist)^2     // per second per unit of line-of-sight over-speed vs the seeker head (break turns vs old seekers)

  function sunGlare(match, lx, ly, lz, deg) {
    if (!deg) return 0;
    const w = (WEATHER[match.weather]?.sun ?? 1) * getTimeDef(match.timeOfDay).glare;
    if (w < 0.25) return 0;                                   // overcast / rain / night: no sun to steal the seeker
    const S = sunOf(match), c = lx * S.x + ly * S.y + lz * S.z;
    const lim = Math.cos((deg * Math.PI) / 180);
    if (c <= lim) return 0;
    return w * clamp(0.45 + ((c - lim) / (1 - lim)) * 1.2, 0, 1);
  }

  function spawnDecoys(match, plane, now, sx, sy, sz, basis) {
    const D = match.decoys || (match.decoys = []);
    // same kinematics as the client's flare burst
    D.push({ kind: "flare", owner: plane.id, x: sx, y: sy, z: sz,
      vx: plane.vx * 0.45 - basis.up.x * 16, vy: plane.vy * 0.45 - basis.up.y * 16 - 10, vz: plane.vz * 0.45 - basis.up.z * 16,
      born: now, life: FLARE_LIFE_MS });
    D.push({ kind: "chaff", owner: plane.id, x: sx, y: sy, z: sz,
      vx: plane.vx * 0.3, vy: plane.vy * 0.3, vz: plane.vz * 0.3, born: now, life: CHAFF_LIFE_MS });
    if (D.length > 160) D.splice(0, D.length - 160);
  }

  function stepDecoys(match, dt, now) {
    const D = match.decoys;
    if (!D || !D.length) return;
    const kF = Math.exp(-1.5 * dt), kC = Math.exp(-3.2 * dt);
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i];
      if (now - d.born >= d.life) { d.dead = true; D.splice(i, 1); continue; }
      if (d.kind === "flare") { d.vx *= kF; d.vy = d.vy * kF - 9.81 * 0.7 * dt; d.vz *= kF; }
      else { d.vx *= kC; d.vz *= kC; d.vy = d.vy * kC + (-3.5 - d.vy) * (1 - kC); }
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    }
  }

  function decoyStrength(d, now) {
    if (d.dead) return 0;
    const a = (now - d.born) / d.life;
    if (a >= 1) return 0;
    if (d.kind === "flare") return a < 0.1 ? 0.55 + a * 4.5 : Math.pow(1 - (a - 0.1) / 0.9, 0.8);   // ignites, burns out
    return a < 0.2 ? a * 5 : 1 - ((a - 0.2) / 0.8) * 0.65;                                          // chaff blooms, disperses
  }

  /** Is the launcher's radar still tracking the target (datalink / mid-course illumination)? */
  function launcherTracks(match, m, target, coneCos, mapId) {
    const L = match.planes.get(m.ownerId);
    if (!L || !L.alive || L.waitingDeploy || L.onGround) return false;
    const dx = target.x - L.x, dy = target.y - L.y, dz = target.z - L.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const lb = getPlaneBasis(L.q);
    if ((lb.fwd.x * dx + lb.fwd.y * dy + lb.fwd.z * dz) / d < coneCos) return false;
    if (d > m.mDef.maxRange * 1.45) return false;
    if (d > 900) {
      const radial = Math.abs((target.vx * dx + target.vy * dy + target.vz * dz) / d);     // the launcher's pulse-Doppler radar has a notch too
      if (radial < RADAR_NOTCH_SPEED * 0.6) return false;
    }
    return hasTerrainLineOfSight(L.x, L.y, L.z, target.x, target.y, target.z, mapId);
  }

  /** Pitbull: the active seeker searches a basket around the predicted point. Returns the plane it grabs (maybe not the intended one). */
  function activeSeekerAcquire(match, m, mDef, dirX, dirY, dirZ, mapId) {
    const B = mDef.brain || {};
    const pb = B.pitbull || 2000;
    const range = pb * 1.4, tol = 650 + pb * 0.3;
    const gimbal = mDef.gimbalCos || 0.5;
    let best = null, bestS = Infinity;
    for (const p of match.planes.values()) {
      if (!p.alive || p.waitingDeploy || p.team === m.team || isTargetGroundedOrLanded(p, mapId)) continue;
      const dx = p.x - m.x, dy = p.y - m.y, dz = p.z - m.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      if (d > range) continue;
      if ((dirX * dx + dirY * dy + dirZ * dz) / d < gimbal) continue;
      const off = Math.hypot(p.x - m.trk.x, p.y - m.trk.y, p.z - m.trk.z);
      if (off > tol) continue;
      if (d > 600) {
        const radial = Math.abs((p.vx * dx + p.vy * dy + p.vz * dz) / d);
        if (radial < RADAR_NOTCH_SPEED * 0.7) continue;                                      // beaming at pitbull = invisible
        if (lowAltFrac(p, mapId) > 0.75 && Math.random() < 0.5) continue;                    // lost in ground clutter
        if (isSegmentInCloud(m.x, m.y, m.z, p.x, p.y, p.z, mapId, match.weather) && Math.random() < (mDef.cloudSens || 0.8) * 0.5) continue;
      }
      if (!hasTerrainLineOfSight(m.x, m.y, m.z, p.x, p.y, p.z, mapId)) continue;
      if (off < bestS) { bestS = off; best = p; }
    }
    return best;
  }

  /** Radar seeker track checks. Returns null (still tracking) or the reason it lost the echo. */
  function radarTrackLost(match, m, mDef, target, ageSec, dt, now, mapId, selfGuided) {
    const dx = target.x - m.x, dy = target.y - m.y, dz = target.z - m.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const lx = dx / dist, ly = dy / dist, lz = dz / dist;
    const eccm = clamp(mDef.chaffResist ?? 0.3, 0.1, 0.6); // reused as seeker quality (ECCM) 0.24..0.48

    // Tracking filter with lag: newer missiles follow course changes faster.
    const tau = (0.62 - eccm * 0.75) + clamp(1.6 - (mDef.turnRate || 1.4), 0, 1) * 0.2;
    if (!m.est) m.est = { vx: target.vx, vy: target.vy, vz: target.vz };
    const k = 1 - Math.exp(-dt / Math.max(0.12, tau));
    m.est.vx += (target.vx - m.est.vx) * k;
    m.est.vy += (target.vy - m.est.vy) * k;
    m.est.vz += (target.vz - m.est.vz) * k;
    const errV = Math.hypot(target.vx - m.est.vx, target.vy - m.est.vy, target.vz - m.est.vz);
    const illum = mDef.illum || "semi";

    // Semi-active: the launcher must keep the target inside its radar cone with a clear line of sight.
    if (!selfGuided) {
      const L = match.planes.get(m.ownerId);
      let lit = false;
      if (L && L.alive && !L.waitingDeploy) {
        const ldx = target.x - L.x, ldy = target.y - L.y, ldz = target.z - L.z;
        const ld = Math.hypot(ldx, ldy, ldz) || 1;
        const lb = getPlaneBasis(L.q);
        const cone = (lb.fwd.x * ldx + lb.fwd.y * ldy + lb.fwd.z * ldz) / ld;
        lit = cone >= (mDef.brain?.dlCone || 0.78) && ld <= mDef.maxRange * 1.3 &&
          hasTerrainLineOfSight(L.x, L.y, L.z, target.x, target.y, target.z, mapId);
      }
      if (lit) {
        m.illumLostAt = 0;
      } else {
        if (!m.illumLostAt) m.illumLostAt = now;
        if (now - m.illumLostAt > 1300) return "illum";
      }
    }

    // Chaff: how well it works depends on the seeker generation and it fades as the cloud disperses.
    const chaffLeft = clamp(((target.chaffActiveUntil || 0) - now) / FLARE_ACTIVE_MS, 0, 1);
    const chaffOn = chaffLeft > 0 && dist > CHAFF_MIN_RANGE;
    const chaffEff = chaffOn ? clamp(1 - (eccm - 0.2) / 0.3, 0.12, 1) * (0.45 + 0.55 * chaffLeft) : 0;
    if (chaffOn) {
      const loss = CHAFF_ALONE_LOSS * chaffEff * (selfGuided ? 0.7 : 1.0);
      if (Math.random() < loss * dt) return "chaff";
    }

    // Ground clutter (gradual with the target's height above the ground). Gone inside ~250 m, where the echo dominates.
    const lowFrac = lowAltFrac(target, mapId);
    if (lowFrac > 0.002 && dist > 250) {
      const lookDown = 0.45 + 0.55 * clamp(((m.y - target.y) / Math.max(300, dist)) * 5, 0, 1);
      const rangeK = clamp((dist - 250) / 600, 0, 1) * (0.8 + 0.4 * clamp(dist / 3500, 0, 1));
      const sens = (mDef.multipathSens || 1.0) * (selfGuided ? 0.9 : 1.0);
      if (Math.random() < CLUTTER_RADAR_LOSS * Math.pow(lowFrac, 1.3) * lookDown * rangeK * sens * dt) return "clutter";
    }

    // Doppler notch: target beaming the missile's line of sight (not applicable inside terminal range).
    if (dist > 450) {
      const radial = Math.abs(target.vx * lx + target.vy * ly + target.vz * lz);
      const notch = 1 - clamp(radial / RADAR_NOTCH_SPEED, 0, 1);
      if (notch > 0) {
        let notchSens = clamp(1.2 - eccm * 0.7, 0.7, 1.1);
        if (selfGuided) notchSens *= 0.9;
        // beaming close to the ground is the classic way to vanish: the notch and the clutter then overlap. Chaff dropped while
        // sitting in the notch is what the seeker then locks on to.
        if (Math.random() < notch * notchSens * RADAR_NOTCH_RATE * (1 + CHAFF_NOTCH_BONUS * chaffEff) * (1 + 0.8 * lowFrac) * dt) {
          return chaffEff > 0.2 && Math.random() < 0.6 ? "chaff" : "notch";
        }
      }
    }

    // Jink: target changed velocity faster than the (lagged) tracker can follow.
    const errThresh = 60;
    if (errV > errThresh) {
      const jinkSens = clamp(1.25 - eccm * 1.2, 0.55, 1.1) * (illum === "term" ? 1.2 : 1.0);
      const p = clamp((errV - errThresh) / 130, 0, 1.2) * jinkSens * 1.1;
      if (Math.random() < p * dt) return "jink";
    }

    // Seeker track-rate limit: the antenna can only slew so fast. Matters most at close range.
    if (ageSec > 0.5 && dist > 140) {
      const rvx = target.vx - m.vx, rvy = target.vy - m.vy, rvz = target.vz - m.vz;
      const cx = dy * rvz - dz * rvy, cy = dz * rvx - dx * rvz, cz = dx * rvy - dy * rvx;
      const losRate = Math.hypot(cx, cy, cz) / (dist * dist);
      const losLimit = RADAR_LOS_RATE_BASE + eccm * 0.75;
      if (losRate > losLimit) {
        const p = clamp((losRate - losLimit) / 0.35, 0, 1.6) * 2.2;
        if (Math.random() < p * dt) return "rate";
      }
    }
    return null;
  }

  function computeMissileInterceptTime(dx, dy, dz, tvx, tvy, tvz, missileSpd, maxLeadSec) {
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1) return 0;
    const s = Math.max(120, missileSpd);
    const vT2 = tvx * tvx + tvy * tvy + tvz * tvz;
    const a = vT2 - s * s;
    const b = 2 * (dx * tvx + dy * tvy + dz * tvz);
    const c = dist * dist;

    let t = dist / s;
    if (Math.abs(a) < 1e-3) {
      if (b < -1e-3) t = -c / b;
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc);
        const t1 = (-b - sqrtD) / (2 * a);
        const t2 = (-b + sqrtD) / (2 * a);
        if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
        else if (t1 > 0) t = t1;
        else if (t2 > 0) t = t2;
      }
    }
    return clamp(t, 0, maxLeadSec);
  }

  /** Drops the seeker track. Radar (and imaging IR) keep flying to the predicted point for a moment and may get it back. */
  function missileLoseTrack(m, B, isRadar, reason, target, now) {
    let mem = isRadar ? (B.memSec || 0) : (B.reacq ? 0.8 : 0);
    if (reason === "illum" || reason === "gimbal" || reason === "stall" || reason === "dead" || reason === "slew" && !isRadar) mem = 0;
    if (reason === "clutter") mem *= 1.8;   // the echo flickers in and out of the clutter: the seeker keeps hunting longer
    if (mem > 0 && target) {
      const v = (isRadar && m.est) ? m.est : target;
      m.phase = "memory";
      m.mem = { x: target.x, y: target.y, z: target.z, vx: v.vx, vy: v.vy, vz: v.vz, until: now + mem * 1000 };
    } else {
      m.phase = null;
      m.targetId = null;
    }
    m.lostReason = reason;
  }

  const MISSILE_TRACKING_PHASES = { seeker: 1, memory: 1, datalink: 1, search: 1, beam: 1 };

  function stepMissiles(match, dt, now) {
    const mapId = match.mapId || "kursk_fields";
    stepDecoys(match, dt, now);

    for (const p of match.planes.values()) {
      p.incomingMissile = false;
      p.nearestMissileDist = 0;
      p.threatMissile = null;
      p.silentThreat = null;
    }

    for (let i = match.missiles.length - 1; i >= 0; i--) {
      const m = match.missiles[i];
      const ageMs = now - m.bornAt;
      const ageSec = ageMs * 0.001;
      if (ageMs >= m.maxLifeMs) {
        match.missiles.splice(i, 1);
        continue;
      }

      const mDef = m.mDef;
      const B = mDef.brain || {};
      const isRadar = m.guidance === "radar";
      const ox = m.x, oy = m.y, oz = m.z;
      let curSpd = Math.hypot(m.vx, m.vy, m.vz) || 1;
      let dirX = m.vx / curSpd;
      let dirY = m.vy / curSpd;
      let dirZ = m.vz / curSpd;

      // ---- 1) Propulsão real de foguete (Boost-Sustain), densidade do ar, arrasto v² e gravidade ----
      const airDensity = clamp(Math.exp(-Math.max(0, m.y) / 10500), 0.38, 1.0);
      const baseDrag = isRadar ? MISSILE_DRAG_BASE_RADAR : MISSILE_DRAG_BASE_IR;
      const paraDrag = baseDrag * airDensity * Math.pow(curSpd / MISSILE_DRAG_REF_SPEED, 2);

      const topSpd = (mDef.brain?.mach || 2.2) * HA_CONFIG.machSpeed;
      const burnSec = mDef.burnSec || 2.8;
      const railClearSec = isRadar ? MISSILE_RAIL_CLEAR_RADAR : MISSILE_RAIL_CLEAR_IR;
      const turnRampSec = isRadar ? MISSILE_TURN_RAMP_RADAR : MISSILE_TURN_RAMP_IR;
      const motorBurning = ageSec <= burnSec;

      let thrustAccel = 0;
      if (motorBurning) {
        const burnFrac = clamp(ageSec / Math.max(0.2, burnSec), 0, 1);
        const baseThrust = ageSec < (m.boostDur || 0.7) ? (m.boostAccel || 360) : (m.sustainAccel || 75);
        const massMult = 1 / (1 - MISSILE_FUEL_MASS_FRAC * burnFrac);
        thrustAccel = baseThrust * massMult;
      }

      curSpd = Math.max(40, curSpd + (thrustAccel - paraDrag - 9.81 * dirY * MISSILE_GRAVITY_K) * dt);

      // ---- 2) Seeker / datalink state machine ----
      let target = m.targetId ? match.planes.get(m.targetId) : null;
      if (target && (!target.alive || target.waitingDeploy || isTargetGroundedOrLanded(target, mapId))) {
        target = null;
        if (m.phase === "seeker" || m.phase === "memory" || m.phase === "beam") { m.phase = null; m.targetId = null; }
      }
      if (m.phase === "seeker" && !target) m.phase = null;

      if (m.phase === "seeker") {
        const dx0 = target.x - m.x, dy0 = target.y - m.y, dz0 = target.z - m.z;
        const dist0 = Math.hypot(dx0, dy0, dz0) || 1;
        const lx0 = dx0 / dist0, ly0 = dy0 / dist0, lz0 = dz0 / dist0;
        if (!hasTerrainLineOfSight(m.x, m.y, m.z, target.x, target.y, target.z, mapId)) {
          missileLoseTrack(m, B, isRadar, "terrain", target, now);
        } else if (!isRadar) {
          const oDef = AIRCRAFT[target.aircraftId];
          const heatFactor = computeTargetHeatFactor(target, oDef);
          const lowHeatBreak = heatFactor < 0.46 ? (0.46 - heatFactor) * (mDef.heatSensitivity || 0.9) * 1.1 : 0;
          // line-of-sight rate seen by the seeker head (a break turn close in spins the LOS faster than an old head can follow)
          const rvx = target.vx - m.vx, rvy = target.vy - m.vy, rvz = target.vz - m.vz;
          const losRate = Math.hypot(dy0 * rvz - dz0 * rvy, dz0 * rvx - dx0 * rvz, dx0 * rvy - dy0 * rvx) / (dist0 * dist0);
          const glare = sunGlare(match, lx0, ly0, lz0, B.sunDeg || 0);
          let decoyHit = null;
          if (lowHeatBreak > 0 && Math.random() < lowHeatBreak * dt) {
            missileLoseTrack(m, B, false, "heat", target, now);
          } else if (dist0 > 250 && (m.y - target.y) > -30 && Math.random() < CLUTTER_IR_LOSS * Math.pow(lowAltFrac(target, mapId), 1.5) * (mDef.heatSensitivity ? 1.2 - mDef.heatSensitivity * 0.6 : 1) * (1.15 - heatFactor * 0.5) * dt) {
            missileLoseTrack(m, B, false, "clutter", target, now);
          } else if (glare > 0 && Math.random() < glare * (1 - (mDef.flareResist || 0.15)) * IR_SUN_SPOOF * dt) {
            m.phase = "decoy"; m.decoy = { sun: true }; m.lostReason = "sun";
          } else if (B.trackRate && ageSec > 0.6 && dist0 > 150 && losRate > B.trackRate &&
                     Math.random() < clamp(losRate / B.trackRate - 1, 0, 2) * IR_SLEW_LOSS * dt) {
            missileLoseTrack(m, B, false, "slew", target, now);
          } else if (match.decoys && match.decoys.length) {
            // flares: each live flare of the target that is still inside the seeker's view competes with the engine
            const heatPenalty = clamp(1.30 - heatFactor * 0.55, 0.65, 1.35);
            const res = 1 - (mDef.flareResist || 0.15);
            const base = res * res * IR_FLARE_SPOOF_PER_FLARE * heatPenalty;   // old heads fall for almost any flare, new ones for few
            let best = null, bestS = 0, pSum = 0;
            for (const d of match.decoys) {
              if (d.kind !== "flare" || d.owner !== target.id) continue;
              const fx = d.x - m.x, fy = d.y - m.y, fz = d.z - m.z;
              const fd = Math.hypot(fx, fy, fz) || 1;
              if ((fx * lx0 + fy * ly0 + fz * lz0) / fd < IR_DECOY_FOV_COS) continue;
              const s = decoyStrength(d, now);
              pSum += s;
              if (s > bestS) { bestS = s; best = d; }
            }
            if (best && Math.random() < Math.min(1.6, pSum) * base * dt) decoyHit = best;
          }
          if (decoyHit) { m.phase = "decoy"; m.decoy = decoyHit; m.lostReason = "flare"; }
        } else {
          let reason = null;
          if (isSegmentInCloud(m.x, m.y, m.z, target.x, target.y, target.z, mapId, match.weather)) {
            if (Math.random() < (mDef.cloudSens || 0.85) * 0.95 * dt) reason = "cloud";
          }
          const selfGuided = mDef.illum === "active" || mDef.illum === "term";
          if (!reason) reason = radarTrackLost(match, m, mDef, target, ageSec, dt, now, mapId, selfGuided);
          if (reason === "chaff") {
            let best = null, bestS = 0;
            for (const d of (match.decoys || [])) {
              if (d.kind !== "chaff" || d.owner !== target.id) continue;
              const fx = d.x - m.x, fy = d.y - m.y, fz = d.z - m.z;
              const fd = Math.hypot(fx, fy, fz) || 1;
              if ((fx * lx0 + fy * ly0 + fz * lz0) / fd < RADAR_DECOY_FOV_COS) continue;
              const s = decoyStrength(d, now);
              if (s > bestS) { bestS = s; best = d; }
            }
            if (best) { m.phase = "decoy"; m.decoy = best; m.lostReason = "chaff"; }
            else missileLoseTrack(m, B, true, "chaff", target, now);
          } else if (reason === "illum") {
            const L2 = match.planes.get(m.ownerId);
            if (L2) notifyPilot(L2, "Radar illumination lost — missile unguided!", "#facc15");
            missileLoseTrack(m, B, true, "illum", target, now);
          } else if (reason) {
            missileLoseTrack(m, B, true, reason, target, now);
          }
        }
      } else if (m.phase === "datalink" || m.phase === "search") {
        const trk = m.trk;
        const fed = target && m.phase === "datalink" && launcherTracks(match, m, target, B.dlCone || 0.5, mapId);
        m.dlLink = !!fed;
        if (fed) {
          trk.x = target.x; trk.y = target.y; trk.z = target.z;
          trk.vx = target.vx; trk.vy = target.vy; trk.vz = target.vz;
        } else {
          trk.x += trk.vx * dt; trk.y += trk.vy * dt; trk.z += trk.vz * dt;   // inertial: last known course
        }
        if (m.phase === "datalink" && Math.hypot(trk.x - m.x, trk.y - m.y, trk.z - m.z) <= (B.pitbull || 2000)) {
          m.phase = "search";
          m.searchUntil = now + 2200;
          const L = match.planes.get(m.ownerId);
          if (L && !L.isBot) notifyPilot(L, `${mDef.name}: PITBULL — missile radar active`, "#38bdf8");
        }
        if (m.phase === "search") {
          const got = activeSeekerAcquire(match, m, mDef, dirX, dirY, dirZ, mapId);
          if (got) {
            m.phase = "seeker"; m.targetId = got.id; target = got; m.est = null; m.illumLostAt = 0;
          } else if (now > m.searchUntil) {
            m.phase = null; m.targetId = null;
          }
        }
      } else if (m.phase === "memory") {
        const M = m.mem;
        M.x += M.vx * dt; M.y += M.vy * dt; M.z += M.vz * dt;
        if ((B.memSec || 0) >= 1.3) {
          // modern seekers: the predicted point never goes underground (old ones happily extrapolate a dive into the dirt)
          const floorY = sampleSurfaceHeight(M.x, M.z, mapId) + 40;
          if (M.y < floorY) { M.y = floorY; if (M.vy < 0) M.vy = 0; }
        }
        if (now > M.until) { m.phase = null; m.targetId = null; }
        else if (target) {
          const dx = target.x - m.x, dy = target.y - m.y, dz = target.z - m.z;
          const d = Math.hypot(dx, dy, dz) || 1;
          let ok = (dirX * dx + dirY * dy + dirZ * dz) / d >= (mDef.gimbalCos || 0.5) &&
            hasTerrainLineOfSight(m.x, m.y, m.z, target.x, target.y, target.z, mapId);
          if (ok && isRadar) {
            const radial = Math.abs((target.vx * dx + target.vy * dy + target.vz * dz) / d);
            // pulse-Doppler (modern) seekers see a low target again once close, unless it is ALSO beaming (notch + clutter)
            const lookDownOk = (B.memSec || 0) >= 1.3 ? 1000 : 600;
            ok = (radial > RADAR_NOTCH_SPEED * 1.15 || d < 450) && (lowAltFrac(target, mapId) < 0.6 || d < lookDownOk);
            if (ok && (mDef.illum || "semi") === "semi") ok = launcherTracks(match, m, target, B.dlCone || 0.78, mapId);
          } else if (ok) {
            ok = computeTargetHeatFactor(target, AIRCRAFT[target.aircraftId]) > 0.5;
          }
          const rate = (B.memSec || 0.8) >= 1.3 ? 1.6 : (B.memSec || 0.8) >= 0.8 ? 1.1 : 0.7;
          if (ok && Math.random() < rate * dt) { m.phase = "seeker"; m.illumLostAt = 0; }
        }
      } else if (m.phase === "decoy") {
        const d = m.decoy;
        if (!d.sun && (d.dead || decoyStrength(d, now) <= 0.05)) {
          // the decoy burnt out / dispersed: only a modern seeker that still sees the real target picks it up again
          let back = false;
          if (target) {
            const dx = target.x - m.x, dy = target.y - m.y, dz = target.z - m.z;
            const dd = Math.hypot(dx, dy, dz) || 1;
            const inView = (dirX * dx + dirY * dy + dirZ * dz) / dd >= (mDef.gimbalCos || 0.5);
            const smart = isRadar ? (B.memSec || 0) >= 1.3 : !!B.reacq;
            back = inView && smart && Math.random() < 0.55 && hasTerrainLineOfSight(m.x, m.y, m.z, target.x, target.y, target.z, mapId);
          }
          if (back) m.phase = "seeker";
          else { m.phase = null; m.targetId = null; }
        } else if (!d.sun && target) {
          // imaging IR / modern radar compare the decoy with the target and may reject it while both are in view
          const smart = isRadar ? (B.memSec || 0) >= 1.3 : !!B.reacq;
          if (smart) {
            const tx = target.x - m.x, ty = target.y - m.y, tz = target.z - m.z;
            const td = Math.hypot(tx, ty, tz) || 1;
            const fx = d.x - m.x, fy = d.y - m.y, fz = d.z - m.z;
            const fd = Math.hypot(fx, fy, fz) || 1;
            const sep = (tx * fx + ty * fy + tz * fz) / (td * fd);
            const inView = (dirX * tx + dirY * ty + dirZ * tz) / td >= Math.cos(0.35);
            let rej = isRadar ? 1.0 : 0.8;
            if (isRadar) {
              const radial = Math.abs((target.vx * tx + target.vy * ty + target.vz * tz) / td);
              rej *= radial > RADAR_NOTCH_SPEED * 1.2 ? 1.0 : 0.15;    // the chaff only "wins" while the target sits in the notch
            }
            if (inView && sep < 0.9985 && Math.random() < rej * dt) m.phase = "seeker";
          }
        }
      } else if (m.phase === "beam") {
        const ok = target && launcherTracks(match, m, target, B.dlCone || 0.966, mapId);
        if (ok) m.beamLostAt = 0;
        else {
          if (!m.beamLostAt) m.beamLostAt = now;
          if (now - m.beamLostAt > 700) {
            const L2 = match.planes.get(m.ownerId);
            if (L2 && !L2.isBot) notifyPilot(L2, "Target left the beam — missile unguided!", "#facc15");
            m.phase = null; m.targetId = null;
          }
        }
      }
      if (!motorBurning && curSpd < MISSILE_STALL_SPEED && m.phase) { m.phase = null; m.targetId = null; m.lostReason = "stall"; }

      // ---- 3) Alerta de aproximação (RWR / MAWS) ----
      // IR missiles are passive: only a short-range plume warner sees them (much shorter once the motor burnt out).
      // Active missiles flying on datalink are silent until pitbull. SARH / beam riders are announced by the illumination.
      const tracking = !!MISSILE_TRACKING_PHASES[m.phase];
      const silent = m.phase === "datalink" && mDef.illum === "active";
      const warnRange = !isRadar ? (motorBurning ? 4200 : 2300) : HA_CONFIG.rwrAlertRange;
      for (const p of match.planes.values()) {
        if (!p.alive || p.waitingDeploy || p.team === m.team) continue;
        const pdx = p.x - m.x, pdy = p.y - m.y, pdz = p.z - m.z;
        const pdist = Math.hypot(pdx, pdy, pdz) || 1;
        if (pdist > HA_CONFIG.rwrAlertRange) continue;
        let threat = tracking && m.targetId === p.id;
        if (!threat && !tracking) {
          const rvx = p.vx - m.vx, rvy = p.vy - m.vy, rvz = p.vz - m.vz;
          const vv = rvx * rvx + rvy * rvy + rvz * rvz;
          if (vv > 1) {
            const tCpa = -(pdx * rvx + pdy * rvy + pdz * rvz) / vv;
            if (tCpa > 0 && tCpa < 8) {
              const cx = pdx + rvx * tCpa, cy = pdy + rvy * tCpa, cz = pdz + rvz * tCpa;
              threat = (cx * cx + cy * cy + cz * cz) < 90 * 90;
            }
          }
        }
        if (!threat) continue;
        const closing = ((m.vx - p.vx) * pdx + (m.vy - p.vy) * pdy + (m.vz - p.vz) * pdz) / pdist;
        const info = { id: m.id, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, dist: pdist, radar: isRadar,
          closing, ttg: pdist / Math.max(60, closing), nav: B.nav, illum: mDef.illum || null, phase: m.phase,
          sunDeg: B.sunDeg || 0, motor: motorBurning, ownerId: m.ownerId };
        if (silent) {
          if (!p.silentThreat || pdist < p.silentThreat.dist) p.silentThreat = info;
          continue;
        }
        if (pdist > warnRange) continue;
        p.incomingMissile = true;
        if (p.nearestMissileDist === 0 || pdist < p.nearestMissileDist) {
          p.nearestMissileDist = pdist;
          p.threatMissile = info;     // closing speed / time-to-go are what a (bot) pilot reads off the warner
        }
      }

      // ---- 4) Guidance: where is it flying to, and with which navigation law ----
      let gx = 0, gy = 0, gz = 0, gvx = 0, gvy = 0, gvz = 0, gax = 0, gay = 0, gaz = 0, guide = false, beamAim = false;
      if (m.phase === "seeker" && target) {
        gx = target.x; gy = target.y; gz = target.z; gvx = target.vx; gvy = target.vy; gvz = target.vz; guide = true;
        // target acceleration as the seeker sees it (only the augmented-PN brains use it)
        if (m.tpv) {
          const ka = 1 - Math.exp(-dt / 0.25);
          const ax = (target.vx - m.tpv.x) / dt, ay = (target.vy - m.tpv.y) / dt, az = (target.vz - m.tpv.z) / dt;
          m.tacc = m.tacc || { x: 0, y: 0, z: 0 };
          m.tacc.x += (clamp(ax, -120, 120) - m.tacc.x) * ka;
          m.tacc.y += (clamp(ay, -120, 120) - m.tacc.y) * ka;
          m.tacc.z += (clamp(az, -120, 120) - m.tacc.z) * ka;
        }
        m.tpv = { x: target.vx, y: target.vy, z: target.vz };
        if (m.tacc) { gax = m.tacc.x; gay = m.tacc.y; gaz = m.tacc.z; }
      } else if ((m.phase === "datalink" || m.phase === "search") && m.trk) {
        gx = m.trk.x; gy = m.trk.y; gz = m.trk.z; gvx = m.trk.vx; gvy = m.trk.vy; gvz = m.trk.vz; guide = true; m.tpv = null;
      } else if (m.phase === "memory" && m.mem) {
        gx = m.mem.x; gy = m.mem.y; gz = m.mem.z; gvx = m.mem.vx; gvy = m.mem.vy; gvz = m.mem.vz; guide = true; m.tpv = null;
      } else if (m.phase === "decoy" && m.decoy) {
        if (m.decoy.sun) { const S = sunOf(match); gx = m.x + S.x * 4000; gy = m.y + S.y * 4000; gz = m.z + S.z * 4000; }
        else { gx = m.decoy.x; gy = m.decoy.y; gz = m.decoy.z; gvx = m.decoy.vx; gvy = m.decoy.vy; gvz = m.decoy.vz; }
        guide = true; m.tpv = null;
      } else if (m.phase === "beam" && target) {
        const L = match.planes.get(m.ownerId);
        if (L) {
          // beam rider: steer onto the launcher -> target line (PD on the lateral error); aim point = the target for the gimbal test
          const bx = target.x - L.x, by = target.y - L.y, bz = target.z - L.z;
          const bl = Math.hypot(bx, by, bz) || 1;
          const ux = bx / bl, uy = by / bl, uz = bz / bl;
          const along = (m.x - L.x) * ux + (m.y - L.y) * uy + (m.z - L.z) * uz;
          const wob = Math.sin(ageSec * 2.3 + m.id) * Math.max(0, along) * 0.004;   // beam riders get sloppier further out
          const ex = L.x + ux * along - m.x + wob, ey = L.y + uy * along - m.y + wob * 0.5, ez = L.z + uz * along - m.z - wob;
          const pe = m.beamErr || { x: ex, y: ey, z: ez };
          m.beamErr = { x: ex, y: ey, z: ez };
          m.beamCmd = {
            x: ex * 3.2 + ((ex - pe.x) / dt) * 2.6 + ux * 40,
            y: ey * 3.2 + ((ey - pe.y) / dt) * 2.6 + uy * 40,
            z: ez * 3.2 + ((ez - pe.z) / dt) * 2.6 + uz * 40
          };
          gx = target.x; gy = target.y; gz = target.z; gvx = target.vx; gvy = target.vy; gvz = target.vz;
          guide = true; beamAim = true;
        }
      }

      if (guide) {
        let dx = gx - m.x, dy = gy - m.y, dz = gz - m.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const mvx = dirX * curSpd, mvy = dirY * curSpd, mvz = dirZ * curSpd;
        const rvx = gvx - mvx, rvy = gvy - mvy, rvz = gvz - mvz;
        const Vc = -(rvx * dx + rvy * dy + rvz * dz) / dist;
        const trueLosDot = (dirX * dx + dirY * dy + dirZ * dz) / dist;   // the seeker gimbal looks at the real thing, not the loft point

        // radar multipath: a low target's mirror image in the ground drags old seekers down (hug the deck -> it hits the ground)
        if (isRadar && (m.phase === "seeker" || m.phase === "memory") && target) {
          const targetAgl = Math.max(0, target.y - sampleSurfaceHeight(target.x, target.z, mapId));
          if (targetAgl < 260) {
            const lowFrac = clamp(1 - targetAgl / 260, 0, 1);
            const topDownBias = clamp((m.y - target.y) / Math.max(80, dist) + (dirY < -0.05 ? 0.35 : 0), 0, 1.4);
            dy -= lowFrac * lowFrac * (mDef.multipathSens || 1.0) * (9 + topDownBias * 40);
          }
        }
        // loft: long shots climb into thin air first and come down on the target
        if (B.loft && (m.phase === "datalink" || (m.phase === "seeker" && (mDef.illum || "semi") === "semi")) && dist > 1800) {
          const ttgL = dist / Math.max(250, Vc);
          dy += B.loft * 0.15 * dist * clamp((ttgL - 4) / 4, 0, 1);   // starts the dive early enough to pull out
        }

        const dl = Math.hypot(dx, dy, dz) || 1;
        const ux = dx / dl, uy = dy / dl, uz = dz / dl;
        const losDot = dirX * ux + dirY * uy + dirZ * uz;

        // seeker gimbal: the head can only look so far off the missile's nose
        if ((m.phase === "seeker" || (m.phase === "decoy" && !m.decoy.sun)) && trueLosDot < (mDef.gimbalCos || 0.54) && ageSec > railClearSec + 0.35) {
          if (m.phase === "seeker") missileLoseTrack(m, B, isRadar, "gimbal", target, now);
          else { m.phase = null; m.targetId = null; }
          guide = false;
        }

        if (guide && ageSec >= railClearSec) {
          let ax = 0, ay = 0, az = 0;
          const nav = beamAim ? "beam" : (m.phase === "decoy" && m.decoy.sun ? "pursuit" : B.nav || "pn");
          const lagK = 1 - Math.exp(-dt / Math.max(0.05, B.seekLag || 0.2));
          if (nav === "beam") {
            ax = m.beamCmd.x; ay = m.beamCmd.y; az = m.beamCmd.z;
          } else if (nav === "pursuit") {
            // points at the (lagged) target with a small fixed lead: no real prediction
            let tx = dx, ty = dy, tz = dz;
            if (B.leadFrac) {
              const lt = computeMissileInterceptTime(dx, dy, dz, gvx, gvy, gvz, curSpd, 3) * B.leadFrac;
              tx += gvx * lt; ty += gvy * lt; tz += gvz * lt;
            }
            const tl = Math.hypot(tx, ty, tz) || 1;
            if (!m.losF) m.losF = { x: tx / tl, y: ty / tl, z: tz / tl };
            m.losF.x += (tx / tl - m.losF.x) * lagK; m.losF.y += (ty / tl - m.losF.y) * lagK; m.losF.z += (tz / tl - m.losF.z) * lagK;
            const fl = Math.hypot(m.losF.x, m.losF.y, m.losF.z) || 1;
            const fx = m.losF.x / fl, fy = m.losF.y / fl, fz = m.losF.z / fl;
            const c = clamp(dirX * fx + dirY * fy + dirZ * fz, -1, 1);
            const ang = Math.acos(c);
            const px = fx - dirX * c, py = fy - dirY * c, pz = fz - dirZ * c;
            const pl = Math.hypot(px, py, pz);
            if (pl > 1e-6) {
              const rate = ang / 0.16;
              ax = (px / pl) * rate * curSpd; ay = (py / pl) * rate * curSpd; az = (pz / pl) * rate * curSpd;
            }
          } else {
            // proportional navigation: turn rate proportional to the (lagged) rotation of the line of sight
            const d2 = dist * dist;
            const omx = (dy * rvz - dz * rvy) / d2, omy = (dz * rvx - dx * rvz) / d2, omz = (dx * rvy - dy * rvx) / d2;
            if (!m.om) m.om = { x: omx, y: omy, z: omz };
            m.om.x += (omx - m.om.x) * lagK; m.om.y += (omy - m.om.y) * lagK; m.om.z += (omz - m.om.z) * lagK;
            const N = B.navN || 3;
            const VcE = Math.max(Vc, curSpd * 0.9, 150);   // "pure PN" reference speed: keeps the effective gain ~N in a chase
            ax = N * VcE * (m.om.y * uz - m.om.z * uy);
            ay = N * VcE * (m.om.z * ux - m.om.x * uz);
            az = N * VcE * (m.om.x * uy - m.om.y * ux);
            if (nav === "apn" && (gax || gay || gaz)) {
              const aL = gax * ux + gay * uy + gaz * uz;
              ax += 0.5 * N * (gax - ux * aL); ay += 0.5 * N * (gay - uy * aL); az += 0.5 * N * (gaz - uz * aL);
            }
            // launch transient / not closing yet: also swing the nose towards the line of sight
            const assist = Vc < 100 ? 0.8 : (losDot < 0.6 ? (0.6 - losDot) * 2 : 0);
            if (assist > 0) {
              const px = ux - dirX * losDot, py = uy - dirY * losDot, pz = uz - dirZ * losDot;
              ax += px * curSpd * assist * 2.2; ay += py * curSpd * assist * 2.2; az += pz * curSpd * assist * 2.2;
            }
          }

          const aDot = ax * dirX + ay * dirY + az * dirZ;
          const apx = ax - dirX * aDot, apy = ay - dirY * aDot, apz = az - dirZ * aDot;
          const apl = Math.hypot(apx, apy, apz);

          const rampRaw = clamp((ageSec - railClearSec) / turnRampSec, 0, 1);
          const launchRamp = rampRaw * rampRaw * (3 - 2 * rampRaw);
          // Autoridade aerodinâmica depende da pressão dinâmica real (rho * v²)
          const refSpeed = topSpd * 0.55;   // full g above ~55% of peak speed; a slowed, coasting missile can pull much less
          const dynPress = clamp(airDensity * Math.pow(curSpd / Math.max(120, refSpeed), 2), 0.10, 1.0);
          const motorTurnMult = motorBurning ? 1.0 : (isRadar ? 0.78 : 0.86);
          const gPer = isRadar ? MISSILE_G_PER_TURNRATE_RADAR : MISSILE_G_PER_TURNRATE;
          const maxG = Math.min(mDef.gLimit || mDef.turnRate * gPer, B.gMax || 99) * dynPress * motorTurnMult;
          const wAero = Math.min(mDef.turnRate * motorTurnMult, (maxG * 9.81) / Math.max(120, curSpd));
          const neededRate = Math.min(wAero * launchRamp, apl / Math.max(80, curSpd));

          // Inércia das aletas
          const prevRate = m.curTurnRate || 0;
          if (neededRate > prevRate) m.curTurnRate = Math.min(neededRate, prevRate + MISSILE_TURN_ACCEL * dt);
          else m.curTurnRate = Math.max(neededRate, prevRate - MISSILE_TURN_ACCEL * 2.2 * dt);

          const stepAngle = Math.min(0.5, m.curTurnRate * dt);
          if (stepAngle > 1e-5 && apl > 1e-4) {
            const nx = apx / apl, ny = apy / apl, nz = apz / apl;
            const cs = Math.cos(stepAngle), sn = Math.sin(stepAngle);
            dirX = dirX * cs + nx * sn;
            dirY = dirY * cs + ny * sn;
            dirZ = dirZ * cs + nz * sn;
            const nLen = Math.hypot(dirX, dirY, dirZ) || 1;
            dirX /= nLen; dirY /= nLen; dirZ /= nLen;

            // Arrasto induzido real: cresce com G² e com o ar mais rarefeito
            const gPulled = (stepAngle / Math.max(1e-4, dt)) * curSpd / 9.81;
            const turnDragK = isRadar ? MISSILE_TURN_DRAG_RADAR : MISSILE_TURN_DRAG_IR;
            const inducedLoss = (turnDragK * gPulled * gPulled) / (Math.max(120, curSpd) * Math.max(0.55, airDensity)) * dt;
            curSpd = Math.max(40, curSpd - inducedLoss);
          }
        }
      }

      // Gravidade balística quando sem guiagem (ou leve estabilização na saída reta)
      if (!guide || ageSec < railClearSec) {
        const gravScale = !guide ? 1.0 : 0.06;
        const vxg = dirX * curSpd;
        const vyg = dirY * curSpd - 9.81 * gravScale * dt;
        const vzg = dirZ * curSpd;
        curSpd = Math.hypot(vxg, vyg, vzg) || 1;
        dirX = vxg / curSpd; dirY = vyg / curSpd; dirZ = vzg / curSpd;
        if (!guide) m.curTurnRate = Math.max(0, (m.curTurnRate || 0) - MISSILE_TURN_ACCEL * 2 * dt);
      }

      m.vx = dirX * curSpd;
      m.vy = dirY * curSpd;
      m.vz = dirZ * curSpd;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;

      const surfY = sampleSurfaceHeight(m.x, m.z, mapId);
      if (m.y <= surfY) {
        match.missiles.splice(i, 1);
        match.events.push([4, Math.round(m.x), Math.round(surfY), Math.round(m.z), 0]);
        continue;
      }

      if (ageMs < 300) continue;
      let hitVictim = null;
      let hitPt = null;
      const proxRad = Math.max(7.2, mDef.blastRadius * 0.55);
      const proxSq = proxRad * proxRad;

      for (const p of match.planes.values()) {
        if (!p.alive || p.waitingDeploy || p.id === m.ownerId) continue;
        const hit = closestPointOnSegment(p.x, p.y, p.z, ox, oy, oz, m.x, m.y, m.z);
        if (hit.dSq <= proxSq) {
          hitVictim = p;
          hitPt = hit;
          break;
        }
      }

      if (hitVictim) {
        match.missiles.splice(i, 1);
        match.events.push([4, Math.round(hitPt.x), Math.round(hitPt.y), Math.round(hitPt.z), 0]);

        const isFriendly = hitVictim.team === m.team;
        hitVictim.hp = Math.max(0, hitVictim.hp - mDef.damage);
        applyLocalizedPartDamage(hitVictim, hitPt.x, hitPt.y, hitPt.z, mDef.damage);
        if (hitVictim.hp > 0 && Math.random() < 0.55) {
          ignitePart(hitVictim, "engine", false);
        }

        const attacker = match.planes.get(m.ownerId);
        if (!isFriendly) {
          hitVictim.damageBy.set(m.ownerId, (hitVictim.damageBy.get(m.ownerId) || 0) + mDef.damage);
          hitVictim.lastAttackerId = m.ownerId;
          hitVictim.lastHitAt = now;
        }
        if (attacker && !attacker.isBot) {
          const as = sessions.get(attacker.sessionId);
          if (as) sendJson(as.ws, { type: "hit_confirm", dmg: mDef.damage, victimId: hitVictim.id, part: mDef.name });
        }
        if (!hitVictim.isBot) {
          const vs = sessions.get(hitVictim.sessionId);
          if (vs) sendJson(vs.ws, { type: "sfx", k: "explode" });
        }

        if (hitVictim.hp <= 0) {
          destroyPlane(
            match,
            hitVictim,
            isFriendly ? "Shot down by friendly missile!" : `Destroyed by ${mDef.name}!`,
            m.ownerId,
            now
          );
        }
      }
    }
  }

  // ==================== INERTIA BALLISTIC BOMBS & BASE KILLER + ASSIST RESOLUTION ====================
  function tryDropBombs(match, plane, now) {
    if (!plane.alive || plane.waitingDeploy || plane.onGround || !plane.input?.bombing) return;
    if ((plane.glocTimer || 0) > 0) return;
    if ((plane.bombs || 0) <= 0) return;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const intervalMs = Math.round((def.bombDropInterval || 0.28) * 1000);
    if (now < (plane.nextBombAt || 0)) return;

    plane.nextBombAt = now + intervalMs;
    plane.bombs = Math.max(0, plane.bombs - 1);
    const bStn = stnTake(plane, "b");

    const basis = getPlaneBasis(plane.q);
    const bSide = bStn ? -bStn.side * (bStn.zone === "wing" ? 0.9 + 3.0 * bStn.lat : 0) : 0;
    const sx = plane.x - basis.up.x * 1.4 + basis.left.x * bSide;
    const sy = plane.y - basis.up.y * 1.4 + basis.left.y * bSide;
    const sz = plane.z - basis.up.z * 1.4 + basis.left.z * bSide;

    const bvx = plane.vx;
    const bvy = plane.vy - 1.5;
    const bvz = plane.vz;

    const bombId = nextBombId++;
    match.bombs.push({
      id: bombId,
      ownerId: plane.id,
      team: plane.team,
      damage: plane.bombDamage || def.bombDamage || 160,
      radius: plane.bombRadius || def.bombRadius || 38,
      x: sx, y: sy, z: sz,
      vx: bvx, vy: bvy, vz: bvz,
      bornAt: now
    });

    match.events.push([
      3,
      plane.team === "blue" ? 0 : 1,
      Math.round(sx * 10) / 10,
      Math.round(sy * 10) / 10,
      Math.round(sz * 10) / 10,
      Math.round(bvx * 10) / 10,
      Math.round(bvy * 10) / 10,
      Math.round(bvz * 10) / 10,
      plane.netIdx
    ]);
  }

  function stepBombs(match, dt, now) {
    const mapId = match.mapId || "kursk_fields";
    const drag = HA_CONFIG.bombDrag;
    const grav = HA_CONFIG.bombGravity;

    for (let i = match.bombs.length - 1; i >= 0; i--) {
      const b = match.bombs[i];
      if (now - b.bornAt > 25000) {
        match.bombs.splice(i, 1);
        continue;
      }

      const spd = Math.hypot(b.vx, b.vy, b.vz);
      if (spd > 0.1 && drag > 0) {
        const f = Math.max(0, 1 - drag * spd * dt);
        b.vx *= f; b.vy *= f; b.vz *= f;
      }
      b.vy -= grav * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      const surfY = sampleSurfaceHeight(b.x, b.z, mapId);
      if (b.y > surfY) continue;

      match.bombs.splice(i, 1);
      const mapDef = getMapDef(mapId);
      const hitWater = mapDef.waterLevel !== null && mapDef.waterLevel !== undefined && surfY <= mapDef.waterLevel + 0.25 && sampleTerrainHeight(b.x, b.z, mapId) <= mapDef.waterLevel + 0.15;

      match.events.push([4, Math.round(b.x), Math.round(surfY), Math.round(b.z), hitWater ? 1 : 0]);

      const attacker = match.planes.get(b.ownerId);

      for (const base of match.bases) {
        if (!base.alive || base.team === b.team) continue;
        const dist = Math.hypot(b.x - base.x, b.z - base.z);
        const maxRange = base.radius + b.radius;
        if (dist <= maxRange) {
          const directZone = base.radius + 10;
          const falloff = dist <= directZone ? 1.0 : clamp(1 - (dist - directZone) / Math.max(10, maxRange - directZone), 0.15, 1.0);
          const rawDmg = Math.round(b.damage * falloff);
          const dmg = Math.min(base.hp, rawDmg);
          if (dmg <= 0) continue;

          base.hp = Math.max(0, base.hp - dmg);
          if (!base.damageBy) base.damageBy = new Map();
          base.damageBy.set(b.ownerId, (base.damageBy.get(b.ownerId) || 0) + dmg);

          if (attacker) {
            attacker.baseDmgDealt = (attacker.baseDmgDealt || 0) + dmg;
            const dmgXp = Math.max(8, Math.round(dmg * 0.22));
            const dmgSilver = Math.max(6, Math.round(dmg * 0.16));
            const dmgPts = Math.max(10, Math.round(dmg * 0.25));
            awardPilotProgress(match, attacker, dmgXp, dmgSilver, dmgPts);

            if (!attacker.isBot) {
              const as = sessions.get(attacker.sessionId);
              if (as) sendJson(as.ws, { type: "hit_confirm", dmg, victimId: base.id, part: base.name });
            }
          }

          if (base.hp <= 0) {
            base.alive = false;

            let baseKiller = attacker || null;
            let topDmg = 0;
            for (const [pid, dealt] of base.damageBy.entries()) {
              const cand = match.planes.get(pid);
              if (!cand || cand.team === base.team) continue;
              if (dealt > topDmg) {
                topDmg = dealt;
                baseKiller = cand;
              }
            }

            if (baseKiller) {
              const br = awardPilotProgress(match, baseKiller, 195, 145, 260);
              if (!baseKiller.isBot) {
                const ks = sessions.get(baseKiller.sessionId);
                if (ks) {
                  if (!match.isBotMode) ks.acc.profile.basesDestroyed = (ks.acc.profile.basesDestroyed || 0) + 1;
                  sendJson(ks.ws, { type: "sfx", k: "kill" });
                  sendJson(ks.ws, {
                    type: "toast",
                    text: `BASE DESTROYED: ${base.team.toUpperCase()} ${base.name}! (+${br.silver} Silver, +${br.xp} XP)`,
                    color: "#facc15"
                  });
                }
              }
            }

            let baseAssistsCount = 0;
            for (const [pid, dealt] of base.damageBy.entries()) {
              if (baseKiller && pid === baseKiller.id) continue;
              if (dealt < 35) continue;
              const assister = match.planes.get(pid);
              if (!assister || assister.team === base.team) continue;
              baseAssistsCount++;
              assister.assists = (assister.assists || 0) + 1;
              const ar = awardPilotProgress(match, assister, 95, 70, 110);
              if (!assister.isBot) {
                const as = sessions.get(assister.sessionId);
                if (as) {
                  if (!match.isBotMode) {
                    as.acc.profile.assists = (as.acc.profile.assists || 0) + 1;
                    as.acc.profile.baseAssists = (as.acc.profile.baseAssists || 0) + 1;
                  }
                  sendJson(as.ws, {
                    type: "toast",
                    text: `BASE DESTRUCTION ASSIST on ${base.name}! (+${ar.silver} Silver, +${ar.xp} XP)`,
                    color: "#38bdf8"
                  });
                }
              }
            }

            broadcastMatch(match, {
              type: "base_destroyed",
              baseId: base.id,
              baseTeam: base.team,
              baseName: base.name,
              attackerName: baseKiller ? baseKiller.name : "Bomber",
              assistsCount: baseAssistsCount,
              x: base.x, y: Math.round(base.y), z: base.z,
              scores: match.scores
            });
          }
        }
      }

      for (const p of match.planes.values()) {
        if (!p.alive || p.waitingDeploy || p.team === b.team) continue;
        const d3 = Math.hypot(p.x - b.x, p.y - surfY, p.z - b.z);
        if (d3 < b.radius * 0.75) {
          const splashDmg = Math.round(b.damage * 0.55 * (1 - d3 / (b.radius * 0.75)));
          if (splashDmg > 4) {
            p.hp = Math.max(0, p.hp - splashDmg);
            p.damageBy.set(b.ownerId, (p.damageBy.get(b.ownerId) || 0) + splashDmg);
            p.lastAttackerId = b.ownerId;
            p.lastHitAt = now;
            if (p.hp <= 0) {
              destroyPlane(match, p, "Destroyed by bomb blast!", b.ownerId, now);
            }
          }
        }
      }
    }
  }

  // ==================== DEFENSIVE BOMBER GUNNERS (AUTO AI NERFED + MANUAL CONTROL) ====================
  function fireTurretBullet(match, plane, turret, dir, spread, now, dmgMult = 1.0) {
    const worldOff = quatRotateVec(plane.q, turret.pos[0], turret.pos[1], turret.pos[2]);
    const sx = plane.x + worldOff.x;
    const sy = plane.y + worldOff.y;
    const sz = plane.z + worldOff.z;

    const rX = (Math.random() - 0.5) * 2 * spread;
    const rY = (Math.random() - 0.5) * 2 * spread;
    const rZ = (Math.random() - 0.5) * 2 * spread;
    const fDir = normalize3(dir.x + rX, dir.y + rY, dir.z + rZ);

    const bvx = plane.vx + fDir.x * turret.muzzleSpeed;
    const bvy = plane.vy + fDir.y * turret.muzzleSpeed;
    const bvz = plane.vz + fDir.z * turret.muzzleSpeed;

    const finalDmg = Math.max(2, Math.round(turret.damage * dmgMult));

    match.bullets.push({
      id: nextBulletId++,
      ownerId: plane.id,
      team: plane.team,
      damage: finalDmg,
      heavy: finalDmg >= 24,
      x: sx, y: sy, z: sz, x0: sx, y0: sy, z0: sz,
      vx: bvx, vy: bvy, vz: bvz,
      bornAt: now,
      rEff: turret.range, rMax: Math.round(turret.range * GUN_MAX_RANGE_K),
      maxLifeMs: 6000
    });

    match.events.push([
      0,
      plane.team === "blue" ? 0 : 1,
      finalDmg >= 24 ? 1 : 0,
      Math.round(sx * 10) / 10,
      Math.round(sy * 10) / 10,
      Math.round(sz * 10) / 10,
      Math.round(bvx),
      Math.round(bvy),
      Math.round(bvz),
      plane.netIdx,
      turret.pos[0],
      turret.pos[1],
      turret.pos[2]
    ]);
  }

  function isDirectionInTurretArc(arc, dir, basis) {
    const dFwd = dot3(dir, basis.fwd);
    const dUp  = dot3(dir, basis.up);
    if (arc === "rear")    return dFwd < 0.25 && dUp > -0.30;
    if (arc === "dorsal")  return dUp > -0.14;
    if (arc === "ventral") return dUp < 0.18;
    return true;
  }

  function stepGunners(match, plane, now) {
    if (!plane.alive || plane.waitingDeploy || plane.onGround) return;
    const def = AIRCRAFT[plane.aircraftId];
    if (!def || !Array.isArray(def.gunners) || def.gunners.length === 0) return;

    const basis = getPlaneBasis(plane.q);
    if (!plane.gunnerCooldowns || plane.gunnerCooldowns.length !== def.gunners.length) {
      plane.gunnerCooldowns = def.gunners.map(() => 0);
    }
    if (!plane.gunnerAiState || plane.gunnerAiState.length !== def.gunners.length) {
      plane.gunnerAiState = def.gunners.map(() => ({
        burstLeft: 0,
        pauseUntil: 0,
        seed: Math.random() * 100
      }));
    }

    const isManual = !plane.isBot && Boolean(plane.gunnerMode) && (plane.glocTimer || 0) <= 0;

    if (isManual) {
      if (!plane.input?.firing) return;
      const aimDir = normalize3(
        plane.input.aimX || basis.fwd.x,
        plane.input.aimY || basis.fwd.y,
        plane.input.aimZ || basis.fwd.z
      );

      for (let idx = 0; idx < def.gunners.length; idx++) {
        const t = def.gunners[idx];
        if (now < (plane.gunnerCooldowns[idx] || 0)) continue;
        if (!isDirectionInTurretArc(t.arc, aimDir, basis)) continue;
        plane.gunnerCooldowns[idx] = now + (1000 / Math.max(2, t.fireRate));
        fireTurretBullet(match, plane, t, aimDir, 0.018, now, 1.0);
      }
      return;
    }

    for (let idx = 0; idx < def.gunners.length; idx++) {
      const t = def.gunners[idx];
      const aiT = plane.gunnerAiState[idx];
      if (now < (plane.gunnerCooldowns[idx] || 0)) continue;
      if (now < (aiT.pauseUntil || 0)) continue;

      const autoRange = Math.min(t.range * 0.52, 260 + Math.min(4, def.tier || 1) * 25);
      let bestEnemy = null;
      let bestDist = autoRange;
      let bestDir = null;

      for (const other of match.planes.values()) {
        if (!other.alive || other.waitingDeploy || other.team === plane.team || other.onGround || spawnShielded(other)) continue;
        const dx = other.x - plane.x;
        const dy = other.y - plane.y;
        const dz = other.z - plane.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > bestDist || d < 24) continue;

        const leadT = clamp(d / t.muzzleSpeed, 0, 0.85) * 0.42;
        const tSec = now * 0.0019 + aiT.seed;
        const wander = 0.055;
        const baseDir = normalize3(
          dx + (other.vx - plane.vx) * leadT,
          dy + (other.vy - plane.vy) * leadT,
          dz + (other.vz - plane.vz) * leadT
        );
        const aimDir = normalize3(
          baseDir.x + Math.sin(tSec * 2.1) * wander,
          baseDir.y + Math.cos(tSec * 1.7) * wander,
          baseDir.z + Math.sin(tSec * 2.5 + 1.2) * wander
        );
        if (!isDirectionInTurretArc(t.arc, aimDir, basis)) continue;

        bestDist = d;
        bestEnemy = other;
        bestDir = aimDir;
      }

      if (!bestEnemy || !bestDir) continue;

      let allyBlocking = false;
      for (const ally of match.planes.values()) {
        if (!ally.alive || ally.waitingDeploy || ally.id === plane.id || ally.team !== plane.team) continue;
        const adx = ally.x - plane.x, ady = ally.y - plane.y, adz = ally.z - plane.z;
        const ad = Math.hypot(adx, ady, adz);
        if (ad < bestDist && ad > 2 && dot3(bestDir, { x: adx / ad, y: ady / ad, z: adz / ad }) > 0.96) {
          allyBlocking = true;
          break;
        }
      }
      if (allyBlocking) continue;

      if (aiT.burstLeft <= 0) {
        aiT.burstLeft = 3 + Math.floor(Math.random() * 3);
      }
      aiT.burstLeft--;

      plane.gunnerCooldowns[idx] = now + (1000 / Math.max(1.5, t.fireRate * 0.38));
      if (aiT.burstLeft <= 0) {
        aiT.pauseUntil = now + 950 + Math.random() * 850;
      }

      fireTurretBullet(match, plane, t, bestDir, 0.105, now, 0.55);
    }
  }

  // ==================== SMARTER BOT AI (AVOIDS ENEMY AIRFIELD AAA ZONE!) ====================
  // ==================== BOT MISSILE BRAIN (intermediate pilots: they know the theory, but they make mistakes) ====================
  // Defence plan, rolled once per incoming missile. sk 0.2 (sloppy) .. 0.75 (good). Every choice has a "right" answer that a
  // good pilot picks more often, and typical human mistakes that a sloppy pilot picks more often.
  /** Rolls how this (average) pilot will try to defeat ONE threat. tm = warner info (radar, nav, illum, sunDeg...). */
  function planMissileDefence(sk, tm) {
    const R = Math.random;
    const P = {};
    const radar = !!tm.radar;
    const oldIr = !radar && (tm.nav === "pursuit" || (tm.sunDeg || 0) >= 6);
    const active = radar && tm.illum === "active";
    P.kind = radar ? (tm.nav === "beam" ? "beam" : active ? "active" : "sarh") : (oldIr ? "irOld" : "irNew");
    if (radar) {
      // right: beam (Doppler notch, and it breaks the launcher's track too). Wrong: run tail-on (the missile just runs you down)
      P.mode = R() < 0.4 + 0.55 * sk ? "beam" : "tail";
      if (P.kind === "beam") P.mode = R() < 0.45 + 0.45 * sk ? "turn" : "beam";   // beam rider: just get out of the launcher's beam
      P.goLow = R() < 0.25 + 0.6 * sk;                                             // right: down into the ground clutter while beaming
      P.dragFirst = active && R() < 0.2 + 0.6 * sk;                                // Fox-3 still far: turn cold first, beam once it goes active
    } else {
      P.mode = R() < 0.55 + 0.4 * sk ? "beam" : "tail";                            // IR: beaming gives the highest line-of-sight rate
      P.coldFar = R() < 0.25 + 0.6 * sk;                                           // turn cold while it is far and make it chase until burnout
      P.sunTurn = oldIr && R() < 0.06 + 0.3 * sk;                                  // old seeker: turn into the sun (pro move, rarely done)
      P.groundBait = R() < (oldIr ? 0.1 + 0.35 * sk : 0.04 + 0.15 * sk);           // dive at the ground, pull out late: it can't follow
    }
    P.beamErr = (R() - 0.5) * 2 * (1 - sk) * 0.6;     // up to ~+/-27 deg of beam error for a sloppy pilot
    P.wrongSide = R() < (1 - sk) * 0.18;              // turns the long way round / into the missile
    // last-ditch break. Right window depends on the missile: old IR heads lose a hard break ~1-2 s out (slow seeker), modern ones
    // must be out-turned right at the end. Too early bleeds the energy, too late is useless, some never break.
    const win = oldIr ? [0.9, 1.0] : radar ? [0.9, 0.8] : [0.7, 0.7];
    if (R() < (1 - sk) * 0.2) P.breakTtg = 0;
    else if (R() < 0.35 + 0.6 * sk) P.breakTtg = win[0] + R() * win[1];
    else P.breakTtg = R() < 0.5 ? 2.4 + R() * 1.6 : 0.25 + R() * 0.3;
    // countermeasures
    if (radar) {
      // chaff while beaming is a big help (the seeker locks the chaff in the notch); sloppy pilots forget it or start too late
      if (R() < (1 - sk) * 0.35) { P.cmN = 0; P.cmStartTtg = 0; }
      else if (R() < (1 - sk) * 0.35) { P.cmN = 1 + (R() < 0.5 ? 1 : 0); P.cmStartTtg = 1.0 + R() * 0.8; }
      else { P.cmN = 2 + (R() < sk ? 1 : 0); P.cmStartTtg = 3.0 + R() * 2.5; }
      P.cmGapMs = 900 + R() * 400;
      P.cmBreakFlare = false;
      P.irThrottleCut = false;
    } else {
      const r = R();
      if (r < (1 - sk) * 0.22) { P.cmN = 0; P.cmStartTtg = 0; P.cmGapMs = 1000; }                                   // forgets the flares
      else if (r < (1 - sk) * 0.45) { P.cmN = 5 + ((R() * 3) | 0); P.cmStartTtg = 4 + R() * 3; P.cmGapMs = 700; }  // panic: dumps them far too early
      else if (r < (1 - sk) * 0.6) { P.cmN = 1; P.cmStartTtg = 0.5 + R() * 0.4; P.cmGapMs = 900; }                 // too late
      else if (oldIr) { P.cmN = 2 + (R() < sk ? 1 : 0); P.cmStartTtg = 2.2 + R() * 1.4; P.cmGapMs = 700 + R() * 400; }
      else { P.cmN = 3 + (R() < sk ? 2 : 1); P.cmStartTtg = 3.2 + R() * 1.6; P.cmGapMs = 550 + R() * 350; }         // modern IR: a stream of flares
      P.cmBreakFlare = R() < 0.3 + 0.6 * sk;          // one more flare right at the break
      P.irThrottleCut = R() < 0.15 + 0.7 * sk;        // right: come out of afterburner so the engine is a smaller heat source
    }
    return P;
  }

  /** Evasive steering against one threat. Returns { aim, throttle }. */
  function botDefenceSteer(plane, basis, d, agl, safeAgl, speed, minSafeSpeed, match = null) {
    const P = d.plan || {};
    const dx = d.x - plane.x, dz = d.z - plane.z;
    const l = Math.hypot(dx, dz) || 1;
    const lx = dx / l, lz = dz / l;                   // horizontal unit vector towards the missile
    const fwdH = Math.hypot(basis.fwd.x, basis.fwd.z) || 1;
    const sA = (-lz * basis.fwd.x + lx * basis.fwd.z) / fwdH;
    // pick the turn side once (with a missile dead ahead the sign flickers every frame and the pilot would dither)
    if (!P.side || Math.abs(sA) > 0.5 && Math.sign(sA) !== P.side && (d.ttg ?? 99) > 4) P.side = sA >= 0 ? 1 : -1;
    const side = P.side * (P.wrongSide ? -1 : 1);
    let px = -lz * side, pz = lx * side, pitch;
    let throttle = 1.0;
    const ttg = d.ttg ?? 99;
    const lowEnough = agl < safeAgl + 220;
    const fast = speed > minSafeSpeed * 1.5;

    if (!d.lockOnly && P.breakTtg > 0 && ttg <= P.breakTtg) {
      // last-ditch break: hard pull across the missile's flight path, out of its plane of approach
      const mvl = Math.hypot(d.vx, d.vz);
      if (mvl > 1) {
        const mx = d.vx / mvl, mz = d.vz / mvl;
        const rx = plane.x - d.x, rz = plane.z - d.z;
        const along = rx * mx + rz * mz;
        let nx = rx - mx * along, nz = rz - mz * along;   // from the missile's track towards us
        const nl = Math.hypot(nx, nz);
        if (nl > 1) { nx /= nl; nz /= nl; px = nx * 0.75 + (-mz * side) * 0.25; pz = nz * 0.75 + (mx * side) * 0.25; }
      }
      pitch = agl > 900 ? -0.35 : agl < safeAgl + 150 ? 0.42 : (plane.vy > 0 ? 0.4 : -0.3);
      if (!d.radar && P.irThrottleCut) throttle = 0.6;
    } else if (P.groundBait && !d.lockOnly && ttg > 1.3 && agl > safeAgl + 90) {
      // dive at the deck in front of the missile; the break (or the floor guard) pulls out at the last moment
      px = -lx * 0.6 + px * 0.4; pz = -lz * 0.6 + pz * 0.4;
      pitch = agl > safeAgl + 400 ? -0.42 : -0.18;
    } else if (P.sunTurn && !d.radar && ttg > 1.8 && fast && getTimeDef(match && match.timeOfDay).glare > 0) {
      { const S = sunOf(match); px = S.x; pz = S.z; } pitch = 0.62;   // drag the old seeker's line of sight across the sun
    } else if (d.radar && P.dragFirst && ttg > 7) {
      px = -lx; pz = -lz; pitch = lowEnough ? 0.02 : -0.12;   // turn cold: the Fox-3 has to chase, the launcher may lose the datalink
    } else if (P.mode === "turn") {
      pitch = plane.vy > 0 ? 0.3 : -0.2;              // beam rider: sustained hard turn out of the launcher's beam
    } else if (P.mode === "tail") {
      px = -lx; pz = -lz;                             // runs tail-on (wrong vs radar, so-so vs IR)
      pitch = d.radar ? -0.1 : 0.05;
    } else if (!d.radar && P.coldFar && ttg > 5) {
      px = -lx; pz = -lz; pitch = 0.02;               // drags the IR missile while it is still far
    } else {
      const be = P.beamErr || 0;
      if (be) { const c = Math.cos(be), sn = Math.sin(be); const rx = px * c - pz * sn, rz = px * sn + pz * c; px = rx; pz = rz; }
      pitch = d.radar ? (P.goLow && !lowEnough ? -0.28 : 0.0) : 0.06;
    }
    if (!d.radar && P.irThrottleCut && ttg < 5 && throttle > 0.84) throttle = 0.84;   // just below the afterburner detent
    if (speed < minSafeSpeed * 1.1) { throttle = 1.0; pitch = Math.min(pitch, 0.05); }
    return { aim: normalize3(px, pitch, pz), throttle };
  }

  /** Missile offence: picks IR / radar for the situation, decides when to shoot, and keeps guiding missiles that need the launcher
   *  (SARH illumination, beam riders, datalink until pitbull). Returns an aim vector while supporting (null otherwise). */
  function botMissileOffence(match, plane, ai, def, now) {
    if (plane.onGround || ai.phase === "takeoff") return null;
    const ask = ai.atkSkill ?? 0.45;
    const hasIr = plane.irCount > 0 && !!plane.irType && !!MISSILE_TYPES[plane.irType];
    const hasRad = plane.radarCount > 0 && !!plane.radarType && !!MISSILE_TYPES[plane.radarType];
    if (!hasIr && !hasRad) return null;
    plane.seekerActive = true;
    const mapId = match.mapId || "kursk_fields";

    // 1) seeker choice: radar for long range / head-on (rear-aspect IR cannot see a nose), IR close and against low targets
    if (now >= (ai.nextModeAt || 0)) {
      ai.nextModeAt = now + 1200 + Math.random() * 900;
      if (hasIr && hasRad) {
        const T = ai.targetId ? match.planes.get(ai.targetId) : null;
        if (T && T.alive) {
          const irDef = MISSILE_TYPES[plane.irType];
          const radDef = MISSILE_TYPES[plane.radarType];
          const dx = T.x - plane.x, dy = T.y - plane.y, dz = T.z - plane.z;
          const dist = Math.hypot(dx, dy, dz) || 1;
          const tb = getPlaneBasis(T.q);
          const tail = (tb.fwd.x * dx + tb.fwd.y * dy + tb.fwd.z * dz) / dist;   // > 0: we are looking at its tail
          const tAgl = T.y - sampleSurfaceHeight(T.x, T.z, mapId);
          let want = "ir";
          if (dist > irDef.maxRange * 0.85) want = "radar";
          if (!irDef.allAspect && tail < 0.2 && dist > 600) want = "radar";
          if (tAgl < ((radDef.multipathSens || 1) > 1 ? 260 : 150) && dist < irDef.maxRange) want = "ir";
          if (Math.random() > 0.55 + 0.4 * ask && plane.missileMode) want = plane.missileMode;   // lazy: does not switch
          plane.missileMode = want;
        }
      } else plane.missileMode = hasIr ? "ir" : "radar";
    }

    // 2) a missile of ours that still needs our radar: SARH / beam rider for the whole flight, active / term until pitbull
    let support = null;
    let sm = null;
    for (const m of match.missiles) {
      if (m.ownerId !== plane.id || m.guidance !== "radar" || !m.targetId) continue;
      const illum = m.mDef?.illum || "semi";
      const needs = m.phase === "beam" || m.phase === "datalink" ||
        (illum === "semi" && (m.phase === "seeker" || m.phase === "memory"));
      if (!needs) continue;
      const T = match.planes.get(m.targetId);
      if (!T || !T.alive) continue;
      sm = m; break;
    }
    if (sm) {
      if (ai.supportMissileId !== sm.id) {
        ai.supportMissileId = sm.id;
        const beamRider = sm.phase === "beam";
        const fox3 = (sm.mDef?.illum || "semi") === "active";
        ai.supportForget = Math.random() < (1 - ask) * (fox3 ? 0.45 : 0.3);     // forgets the missile needs guiding
        const mistake = Math.random() < (1 - ask) * 0.4;                          // too much crank drops the target out of the cone
        ai.crank = beamRider ? Math.random() * 0.08 + (mistake ? 0.3 : 0)
          : fox3 ? 0.35 + Math.random() * 0.45 + (mistake ? 0.5 : 0)
          : 0.12 + Math.random() * 0.3 + (mistake ? 0.4 : 0);
      }
      if (!ai.supportForget) {
        const T = match.planes.get(sm.targetId);
        const dx = T.x - plane.x, dy = T.y - plane.y, dz = T.z - plane.z;
        const c = Math.cos(ai.crank * ai.evadeSign), s = Math.sin(ai.crank * ai.evadeSign);
        support = normalize3(dx * c - dz * s, dy, dx * s + dz * c);
      }
    } else ai.supportMissileId = null;

    // 3) the shot
    const mDef = getActiveMissileDef(plane);
    if (!mDef || plane.lockState !== 3 || !plane.lockTargetId) { ai.lockedSince = 0; return support; }
    if (now < (ai.nextBotMissileAt || 0)) return support;
    const T = match.planes.get(plane.lockTargetId);
    if (!T || !T.alive) return support;
    if (ai.lockedTargetId !== T.id || !ai.lockedSince) {
      ai.lockedTargetId = T.id;
      ai.lockedSince = now;
      ai.trigDelay = 250 + (1 - ask) * 900 + Math.random() * 450;
      const r = Math.random();
      ai.shotStyle = r < (1 - ask) * 0.45 ? "eager" : r < (1 - ask) * 0.7 ? "hesitant" : "normal";
      if (ai.shotStyle === "hesitant") ai.trigDelay += 1500 + Math.random() * 1800;   // may lose the window
      ai.disciplined = Math.random() < 0.35 + 0.6 * ask;
    }
    if (now - ai.lockedSince < ai.trigDelay) return support;

    const B = mDef.brain || {};
    const dx = T.x - plane.x, dy = T.y - plane.y, dz = T.z - plane.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / dist, uy = dy / dist, uz = dz / dist;
    const closing = (plane.vx - T.vx) * ux + (plane.vy - T.vy) * uy + (plane.vz - T.vz) * uz;
    // effective range: a head-on target runs into the missile, a fleeing one makes it chase. Dumb pursuit missiles want to be
    // fired close and from behind; datalink missiles can be lobbed further. Sloppy "eager" pilots fire at max range anyway.
    let frac = (mDef.guidance === "ir" ? 0.5 : 0.55) + clamp(closing / 700, -0.15, 0.4);
    if (B.nav === "pursuit") frac -= 0.08;
    if (B.pitbull) frac += 0.08;
    frac = ai.shotStyle === "eager" ? 1.0 : clamp(frac, 0.35, 0.92);
    if (dist > mDef.maxRange * frac) return support;

    if (ai.shotStyle !== "eager" && ai.disciplined) {
      if (match.missiles.some((m) => m.ownerId === plane.id && m.targetId === T.id && m.phase)) return support;   // one is already on its way
      if (mDef.guidance === "ir") {
        if (now < (T.flareActiveUntil || 0)) return support;                                            // wait for the flares to burn out
        if (B.sunDeg && sunGlare(match, ux, uy, uz, B.sunDeg * 1.6) > 0) return support;               // target near the sun
      } else {
        const radial = Math.abs(T.vx * ux + T.vy * uy + T.vz * uz);
        if (radial < RADAR_NOTCH_SPEED * 1.15 && dist > 900) return support;                             // target is beaming: wait
        const tAgl = T.y - sampleSurfaceHeight(T.x, T.z, mapId);
        const lowLimit = (mDef.multipathSens || 1) > 1 ? 220 : 110;
        if (tAgl < lowLimit && dist > 1500) return support;                                              // clutter would eat the shot
      }
    }
    if (launchMissile(match, plane, now)) {
      ai.nextBotMissileAt = now + 3000 + (1 - ask) * 3000 + Math.random() * 3000;
      if (ai.shotStyle === "eager" && Math.random() < 0.35) ai.nextBotMissileAt = now + 1200;           // wasteful ripple
      ai.lockedSince = 0;
    }
    return support;
  }

  /** What a pilot knows about his own airframe (from the calibrated flight model), cached per type:
   *  corner = speed of the best instantaneous turn (n = g-limit where the wing reaches it), glide = best-glide speed,
   *  sust / inst / climb = real-world turn and climb figures used to judge "turner" vs "energy fighter" match-ups. */
  function botAirframeKnowledge(def) {
    if (def._botK) return def._botK;
    const g = def.gLimit || 7;
    const corner = clamp(def.stallSpeed * Math.sqrt(g / 1.12), def.stallSpeed * 1.35, def.maxSpeed * 0.85);
    const rho = 0.9;
    const glide = (def.glideCi && def.dragCoeff)
      ? clamp(Math.pow((def.glideCi * 96.24) / def.dragCoeff, 0.25) / Math.sqrt(rho), def.stallSpeed * 1.3, def.maxSpeed * 0.7)
      : def.stallSpeed * 1.7;
    const r = def.real || {};
    // approach speed: below it the flight model now lets the nose-low sink grow (see catalog.js APPROACH SINK) - same formula the physics uses (clean config)
    const envRatio = Math.max(1.15, def.maxSpeed / Math.max(1, def.stallSpeed));
    const vApp = def.approachMult ? def.stallSpeed * def.approachMult : def.stallSpeed * Math.pow(envRatio, 0.27);
    def._botK = { vApp, corner, glide, sust: r.turnSust || 14, inst: r.turnInst || 20, climb: r.climb || 15 };
    return def._botK;
  }

  function stepBotAI(match, plane, dt, now) {
    if (!plane.alive || !plane.isBot || !match.combatActive) return;
    const mapId = match.mapId || "kursk_fields";
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const ai = plane.aiState;
    if (!ai.evadeSign) ai.evadeSign = Math.random() < 0.5 ? -1 : 1;

    const basis = getPlaneBasis(plane.q);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const minSafeSpeed = def.stallSpeed * 1.36;

    const enemyTeam = plane.team === "blue" ? "red" : "blue";
    const enemyRw = HA_CONFIG.runways[enemyTeam];
    const aaAvoidRadius = getAirfieldAaRange(match.tierMax || 1) + 280;
    const distEnemyRw = Math.hypot(plane.x - enemyRw.x, plane.z - enemyRw.z);

    // ---- Defensive reactions to the missile alarm and the radar-lock warning (human-like delay, not every bot reacts) ----
    // Each bot has its own defensive skill: nobody is a pro. Skill sets the reaction delay, the chance to notice at all, how
    // accurately the beam is flown, whether it picks the right manoeuvre and how sensibly it spends flares / chaff.
    // average-player spread: mostly 0.35..0.6, a few sloppy (0.25) or quite good (0.7) pilots - nobody is a pro
    if (ai.defSkill === undefined) ai.defSkill = 0.25 + ((Math.random() + Math.random()) * 0.5) * 0.45;
    if (ai.atkSkill === undefined) ai.atkSkill = clamp(ai.defSkill + (Math.random() - 0.5) * 0.3, 0.15, 0.8);
    const sk = ai.defSkill;
    let defend = null;
    let tm = plane.threatMissile;
    // a Fox-3 on datalink is silent: the pilot only knows if he saw the launch (smoke trail / RWR launch cue / wingman call)
    const st = !tm ? plane.silentThreat : null;
    if (st) {
      if (ai.silentId !== st.id) {
        ai.silentId = st.id;
        ai.silentAware = Math.random() < 0.45 + 0.4 * sk;                            // smoke trail / radar-scope dot / RWR track
        ai.silentAt = now + 300 + (1 - sk) * 800 + Math.random() * 400;
      }
      if (ai.silentAware && now >= ai.silentAt) tm = Object.assign({}, st, { silent: true });
    }
    if (tm) {
      // a NEW missile (or the first one) re-rolls the whole defensive plan: every threat is a fresh chance to get it right or wrong
      if (!ai.warnSince || ai.warnMissileId !== tm.id) {
        const first = !ai.warnSince;
        ai.warnSince = now;
        ai.warnMissileId = tm.id;
        if (first || !ai.warnReacts) {
          ai.warnReacts = Math.random() < 0.6 + 0.35 * sk;                         // sloppy pilots sometimes never notice the warner
          ai.warnDelay = 250 + (1 - sk) * 600 + Math.random() * 350;              // missiles are fast now: ~0.4-1.0 s to react
        } else ai.warnDelay = 120 + Math.random() * 250;                          // already defending: the next missile is noticed fast
        ai.defPlan = planMissileDefence(sk, tm);
        ai.cmUsed = 0; ai.nextCmAt = 0;
      }
      if (ai.warnReacts && now - ai.warnSince >= ai.warnDelay) {
        defend = { x: tm.x, y: tm.y, z: tm.z, vx: tm.vx, vy: tm.vy, vz: tm.vz, radar: tm.radar, dist: tm.dist, ttg: tm.ttg, plan: ai.defPlan, silent: !!tm.silent };
      }
    } else {
      ai.warnSince = 0;
      ai.warnMissileId = null;
      if (now >= (ai.nextRwrCheckAt || 0)) {
        ai.nextRwrCheckAt = now + 200;
        const lk = computeRwrLocks(match, plane);
        // a solid lock, or (with a Fox-3 on its way that the pilot did not see) the launcher's radar still tracking him
        const solid = lk ? lk.find((l) => l[1] >= (plane.silentThreat ? 1 : 2)) : null;
        ai.lockBrg = solid ? solid[0] : null;
      }
      if (ai.lockBrg !== null && ai.lockBrg !== undefined) {
        if (!ai.lockSince) {
          ai.lockSince = now;
          ai.lockReacts = Math.random() < 0.3 + 0.5 * sk;                          // a lock is only a warning: many bots ignore it
          ai.lockDelay = 600 + (1 - sk) * 900 + Math.random() * 600;
          ai.lockPlan = planMissileDefence(sk, { radar: true });
          ai.lockPlan.cmN = 0;                                                     // no missile yet: nothing to spend chaff on
        }
        const sinceReact = now - ai.lockSince - ai.lockDelay;
        if (ai.lockReacts && sinceReact >= 0 && sinceReact < 3500) {
          const r = (ai.lockBrg * Math.PI) / 180;
          defend = { x: plane.x + Math.sin(r) * 3000, y: plane.y, z: plane.z + Math.cos(r) * 3000, vx: 0, vy: 0, vz: 0, radar: true, dist: 3000, ttg: 99, plan: ai.lockPlan, lockOnly: true };
        }
      } else {
        ai.lockSince = 0;
      }
    }

    // Countermeasures, timed off the missile warner's time-to-go. The plan (rolled per missile) decides when the first one goes,
    // how many and how far apart: good pilots release just before the missile arrives and add one at the break; sloppy ones dump
    // them far too early, too late, all at once, or forget them. Flares only fool IR; chaff only helps against radar (mostly when beaming).
    if (tm && defend && !defend.lockOnly && !defend.silent && plane.flares > 0 && now >= (ai.nextCmAt || 0)) {
      const P = defend.plan;
      const used = ai.cmUsed || 0;
      const inRange = tm.radar ? (tm.dist < 3400 && tm.dist > 300) : tm.dist > 120;
      const startNow = tm.ttg <= P.cmStartTtg;
      const breakFlare = !tm.radar && P.cmBreakFlare && tm.ttg <= P.breakTtg + 0.25 && !ai.cmBreakDone;
      if (inRange && ((startNow && used < P.cmN) || breakFlare)) {
        if (deployCountermeasures(match, plane, now)) {
          ai.cmUsed = used + 1;
          if (breakFlare) ai.cmBreakDone = true;
          ai.nextCmAt = now + P.cmGapMs * (0.8 + Math.random() * 0.4);
        }
      }
    }
    if (!tm) ai.cmBreakDone = false;

    // ---- Offence: missile mode, firing solution, shot discipline (intermediate pilot: sometimes impatient, sometimes slow) ----
    const missileSupport = botMissileOffence(match, plane, ai, def, now);

    // terrain look-ahead scales with speed (the 24 km real-world maps have ridges of up to ~1000 m)
    const lookAheadA = clamp(speed * 1.6, def.isJet ? 280 : 150, 900);
    const lookAheadB = clamp(speed * 3.0, def.isJet ? 560 : 300, 1700);
    const lookAheadM = (lookAheadA + lookAheadB) * 0.5;
    const surfaceNow  = sampleSurfaceHeight(plane.x, plane.z, mapId);
    const surfaceNear = sampleSurfaceHeight(plane.x + basis.fwd.x * lookAheadA, plane.z + basis.fwd.z * lookAheadA, mapId);
    const surfaceMid  = sampleSurfaceHeight(plane.x + basis.fwd.x * lookAheadM, plane.z + basis.fwd.z * lookAheadM, mapId);
    const surfaceFar  = sampleSurfaceHeight(plane.x + basis.fwd.x * lookAheadB, plane.z + basis.fwd.z * lookAheadB, mapId);
    const agl = plane.y - surfaceNow;
    const aheadClearance = (plane.y + plane.vy * 2.5) - Math.max(surfaceNear, surfaceMid, surfaceFar);
    const cruiseFloor = Math.max(surfaceNow, surfaceNear, surfaceMid, surfaceFar);

    if (plane.gearRetractable && !plane.gearBroken) {
      if (!plane.onGround && plane.gearDown && (agl > 45 || (agl > 4 && plane.vy > 0.5))) plane.gearDown = false;   // positive rate: gear up
    }

    let desiredAim = { x: basis.fwd.x, y: basis.fwd.y, z: basis.fwd.z };
    let desiredThrottle = 0.95;
    let wantsFire = false;
    let wantsBomb = false;

    let evadeVec = null;
    let nearestOtherDist = def.isJet ? 130 : 92;
    if (!plane.onGround) {
      for (const other of match.planes.values()) {
        if (!other.alive || other.waitingDeploy || other.id === plane.id || other.onGround) continue;
        const dx = plane.x - other.x;
        const dy = plane.y - other.y;
        const dz = plane.z - other.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < nearestOtherDist && d > 0.1) {
          nearestOtherDist = d;
          evadeVec = normalize3(
            dx / d + basis.left.x * ai.evadeSign * 0.65,
            dy / d + 0.30,
            dz / d + basis.left.z * ai.evadeSign * 0.65
          );
        }
      }
    }

    const safeAgl = def.isJet ? 185 : 110;
    if (plane.onGround || (ai.phase === "takeoff" && agl < safeAgl + 20)) {
      ai.phase = "takeoff";
      desiredThrottle = 1.0;
      const rwDirZ = plane.team === "blue" ? -1 : 1;
      // rotate a bit above take-off speed, accelerate low in ground effect, only climb hard with a safe speed margin
      // (underpowered types - Kikka, Me 262, loaded bombers - would otherwise hang on the edge of the stall right after lift-off)
      const readyToRotate = speed >= def.takeoffSpeed * 1.04;
      // below the approach speed the airframe sinks (flight model), so the climb is only started once the speed is there: first accelerate in ground effect
      const vAppTo = botAirframeKnowledge(def).vApp * (0.96 + 0.08 * (ai.slowBias || 0) * 5);
      const climbPitch = !readyToRotate ? 0.04
        : speed < minSafeSpeed * 1.02 ? (agl < 6 ? 0.07 : 0.02)
        : speed < Math.max(minSafeSpeed * 1.25, vAppTo) ? (agl < 6 ? 0.07 : 0.05) : 0.24;
      desiredAim = normalize3(0, climbPitch, rwDirZ);
      if (!plane.onGround && agl >= safeAgl && speed >= minSafeSpeed * 0.95) ai.phase = "combat";
    }
    else if (evadeVec && nearestOtherDist < (def.isJet ? 80 : 54)) {
      desiredThrottle = 1.0;
      desiredAim = evadeVec;
    }
    else if (plane.stalling > 0.14 || speed < def.stallSpeed * 1.24) {
      desiredThrottle = 1.0;
      const divePitch = agl > 175 ? -0.32 : agl > 110 ? -0.10 : 0.06;
      desiredAim = normalize3(basis.fwd.x, divePitch, basis.fwd.z);
    }
    else if (agl < safeAgl || aheadClearance < safeAgl || (agl < safeAgl + 90 && plane.vy < -22)) {
      desiredThrottle = 1.0;
      const safePull = speed < minSafeSpeed ? 0.26 : 0.46;
      desiredAim = normalize3(basis.fwd.x, safePull, basis.fwd.z);
    }
    else if (plane.parts && plane.parts.engine <= 0 && !plane.onGround) {
      // dead engine: no more fighting - glide home at the best-glide speed (nose down to hold it, never stretch the glide)
      const K = botAirframeKnowledge(def);
      const home = HA_CONFIG.runways[plane.team];
      const hx = home.x - plane.x, hz = home.z - plane.z, hl = Math.hypot(hx, hz) || 1;
      const pitch = clamp(-0.06 + (speed - K.glide) * 0.006, -0.35, 0.08);
      desiredAim = normalize3(hx / hl, pitch, hz / hl);
      desiredThrottle = 0;
    }
    else if (defend) {
      const r = botDefenceSteer(plane, basis, defend, agl, safeAgl, speed, minSafeSpeed, match);
      desiredAim = r.aim;
      desiredThrottle = r.throttle;
    }
    else if (distEnemyRw < aaAvoidRadius) {
      desiredThrottle = 1.0;
      const awayX = plane.x - enemyRw.x + ai.evadeSign * 240;
      const awayZ = plane.z - enemyRw.z;
      desiredAim = normalize3(awayX, clamp((520 - plane.y) * 0.002, -0.15, 0.22), awayZ);
      ai.targetId = null;
    }
    else if (Math.abs(plane.x) > HA_CONFIG.mapHalfSize - (def.isJet ? 1050 : 680) || Math.abs(plane.z) > HA_CONFIG.mapHalfSize - (def.isJet ? 1050 : 680)) {
      desiredThrottle = 0.96;
      desiredAim = normalize3(-plane.x, clamp(((def.isJet ? 720 : 440) - plane.y) * 0.35, -0.25, 0.24), -plane.z);
    }
    else if (missileSupport) {
      // semi-active radar missile in the air: keep the target inside our radar cone (cranked off the nose to slow the closure)
      desiredAim = missileSupport;
      desiredThrottle = speed < minSafeSpeed * 1.1 ? 1.0 : 0.9;
    }
    else if (def.roleClass === "bomber" && plane.bombs > 0) {
      let targetBase = match.bases.find((b) => b.id === ai.targetBaseId && b.alive && b.team !== plane.team);
      if (!targetBase) {
        const enemyBases = match.bases.filter((b) => b.alive && b.team !== plane.team);
        if (enemyBases.length > 0) {
          targetBase = enemyBases[Math.floor(Math.random() * enemyBases.length)];
          ai.targetBaseId = targetBase.id;
          ai.bombErrX = (Math.random() - 0.5) * 84;
          ai.bombErrZ = (Math.random() - 0.5) * 84;
        }
      }

      if (targetBase) {
        const goalX = targetBase.x + (ai.bombErrX || 0);
        const goalZ = targetBase.z + (ai.bombErrZ || 0);
        const cruiseY = Math.max(targetBase.y + (def.isJet ? 540 : 390), 440, cruiseFloor + (def.isJet ? 360 : 260));
        const dx = goalX - plane.x;
        const dy = clamp((cruiseY - plane.y) * 0.35, -140, 140);
        const dz = goalZ - plane.z;
        desiredAim = normalize3(dx, dy, dz);
        desiredThrottle = 0.90;

        const horizDist = Math.hypot(dx, dz);
        if (horizDist < (def.isJet ? 1350 : 750) && agl > 120) {
          const imp = computeBombImpactPoint(plane.x, plane.y - 1.4, plane.z, plane.vx, plane.vy - 1.5, plane.vz, mapId);
          const errDist = Math.hypot(imp.x - goalX, imp.z - goalZ);
          if (errDist < 76) wantsBomb = true;
        }
      }
    }
    else if (now < (ai.extendUntil || 0)) {
      desiredThrottle = 1.0;
      const climbBias = (plane.y < Math.max(def.isJet ? 760 : 420, cruiseFloor + 300) && speed > minSafeSpeed * 1.08) ? 0.18 : 0.02;
      desiredAim = normalize3(
        basis.fwd.x + basis.left.x * ai.evadeSign * 0.32,
        climbBias,
        basis.fwd.z + basis.left.z * ai.evadeSign * 0.32
      );
    }
    else if (def.hasFrontGuns) {
      let target = ai.targetId ? match.planes.get(ai.targetId) : null;
      const targetInEnemyAA = target
        ? (Math.hypot(target.x - enemyRw.x, target.z - enemyRw.z) < aaAvoidRadius - 120)
        : false;

      if (!target || !target.alive || target.waitingDeploy || target.team === plane.team || targetInEnemyAA || spawnShielded(target) || Math.random() < 0.012) {
        let best = null, bestScore = Infinity;
        for (const other of match.planes.values()) {
          if (!other.alive || other.waitingDeploy || other.team === plane.team || other.onGround || spawnShielded(other)) continue;
          if (Math.hypot(other.x - enemyRw.x, other.z - enemyRw.z) < aaAvoidRadius - 120) continue;

          const oDef = AIRCRAFT[other.aircraftId];
          const d = Math.hypot(other.x - plane.x, other.y - plane.y, other.z - plane.z);
          const altPenalty = Math.max(0, other.y - plane.y) * 1.10;
          const humanBias = other.isBot ? 0 : -140;
          const bomberBonus = (def.roleClass === "interceptor" && oDef?.roleClass === "bomber") ? -550 : 0;
          const score = d + altPenalty + humanBias + bomberBonus;
          if (score < bestScore) { bestScore = score; best = other; }
        }
        target = best;
        ai.targetId = best ? best.id : null;
      }

      if (target) {
        const dx = target.x - plane.x;
        const dy = target.y - plane.y;
        const dz = target.z - plane.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const toRaw = normalize3(dx, dy, dz);
        const rawAlign = dot3(basis.fwd, toRaw);

        if (dist < (def.isJet ? 185 : 115) && rawAlign < 0.22) {
          ai.extendUntil = now + 2200;
          ai.evadeSign = Math.random() < 0.5 ? -1 : 1;
        }

        const leadT = clamp(dist / def.muzzleSpeed, 0, 1.30);
        const leadFactor = 0.95;
        const relVx = target.vx - plane.vx;
        const relVy = target.vy - plane.vy;
        const relVz = target.vz - plane.vz;
        const gravComp = 0.5 * 9.81 * leadT * leadT;

        const tSec = now * 0.001 + ai.wobbleSeed;
        const wobbleAmp = 1.9 + Math.min(5.2, dist * 0.0085);

        const leadX = dx + relVx * (leadT * leadFactor) + Math.sin(tSec * 1.8) * wobbleAmp;
        const rawLeadY = dy + relVy * (leadT * leadFactor) + gravComp + Math.cos(tSec * 1.4) * (wobbleAmp * 0.55);
        const minSafeY = sampleSurfaceHeight(target.x, target.z, mapId) + (def.isJet ? 140 : 78);
        const leadY = Math.max(minSafeY - plane.y, rawLeadY);
        const leadZ = dz + relVz * (leadT * leadFactor) + Math.sin(tSec * 2.2 + 1.4) * wobbleAmp;

        const leadDir = normalize3(leadX, leadY, leadZ);
        desiredAim = leadDir;

        // ---- energy & match-up (average pilot: knows his airframe roughly, does not always get it right) ----
        const K = botAirframeKnowledge(def);
        const ask = ai.atkSkill ?? 0.45;
        const tDef = AIRCRAFT[target.aircraftId];
        if (ai.bnzTargetId !== target.id) {
          // decide once per target: a much better turner gets boom-and-zoom (slash and extend) instead of a turning fight
          ai.bnzTargetId = target.id;
          const tK = tDef ? botAirframeKnowledge(tDef) : K;
          const turnGap = tK.sust - K.sust;
          const powerEdge = K.climb > tK.climb * 0.9 || def.maxSpeed > (tDef?.maxSpeed || 0) * 1.03;
          ai.bnz = turnGap > 2.0 && powerEdge && Math.random() < 0.3 + 0.6 * ask;
        }
        const offNose = Math.acos(clamp(rawAlign, -1, 1));
        if (ai.bnz && dist < 650 && offNose > 0.6 && now >= (ai.extendUntil || 0) && speed > minSafeSpeed * 1.2) {
          ai.extendUntil = now + 2600 + Math.random() * 1600;          // missed the slash: extend, rebuild energy, come back
        }
        // don't hang on the edge of the stall: well below corner speed with the target off the nose -> ease the pull, nose a bit low
        const lowE = K.corner * (0.62 + 0.14 * ask);
        if (speed < lowE && offNose > 0.3 && dist > 200 && agl > safeAgl + 120) {
          const k = clamp((lowE - speed) / (K.corner * 0.3), 0, 1) * (0.35 + 0.5 * ask);
          desiredAim = normalize3(desiredAim.x * (1 - k) + basis.fwd.x * k, desiredAim.y * (1 - k) - 0.12 * k, desiredAim.z * (1 - k) + basis.fwd.z * k);
        }
        // a badly shot-up wing (or engines out on a multi-engine type): no more hard manoeuvring
        const wingLeft = Math.min(plane.wingLiftL ?? 1, plane.wingLiftR ?? 1);
        if (wingLeft < 0.6 || (plane.engOut || 0) > 0) {
          const maxOff = wingLeft < 0.35 ? 0.25 : 0.45;
          const c = dot3(basis.fwd, desiredAim);
          if (c < Math.cos(maxOff)) {
            const t = clamp((Math.cos(maxOff) - c) / (1 - c + 1e-6), 0, 1);
            desiredAim = normalize3(desiredAim.x * (1 - t) + basis.fwd.x * t, desiredAim.y * (1 - t) + basis.fwd.y * t, desiredAim.z * (1 - t) + basis.fwd.z * t);
          }
        }

        const targetSpd = Math.hypot(target.vx, target.vy, target.vz);
        const targetHeadingAlign = targetSpd > 5
          ? dot3(basis.fwd, { x: target.vx / targetSpd, y: target.vy / targetSpd, z: target.vz / targetSpd })
          : 0;

        if (speed < minSafeSpeed) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.06), desiredAim.z);
        } else if (dist < 340 && rawAlign > 0.78 && targetHeadingAlign > 0.60 && speed > targetSpd + 16 && speed > minSafeSpeed * 1.15) {
          desiredThrottle = 0.65;
        } else if (speed < def.maxSpeed * 0.84) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.25), desiredAim.z);
        } else {
          desiredThrottle = (dist < 210 && speed > def.maxSpeed * 0.88) ? 0.75 : 0.98;
        }

        if (evadeVec) {
          desiredAim = normalize3(
            desiredAim.x * 0.62 + evadeVec.x * 0.38,
            desiredAim.y * 0.62 + evadeVec.y * 0.38,
            desiredAim.z * 0.62 + evadeVec.z * 0.38
          );
        }

        const noseAlign = dot3(basis.fwd, leadDir);

        let allyInLine = false;
        for (const ally of match.planes.values()) {
          if (!ally.alive || ally.waitingDeploy || ally.id === plane.id || ally.team !== plane.team) continue;
          const adx = ally.x - plane.x, ady = ally.y - plane.y, adz = ally.z - plane.z;
          const ad = Math.hypot(adx, ady, adz);
          if (ad < Math.min(540, dist + 30) && ad > 1) {
            if (dot3(basis.fwd, { x: adx / ad, y: ady / ad, z: adz / ad }) > 0.986) {
              allyInLine = true;
              break;
            }
          }
        }

        const fireRange = gunEffectiveRange(def) * 1.08;
        const fireCone = dist < 260 ? 0.985 : 0.992;
        if (!allyInLine && dist < fireRange && dist > 42 && noseAlign > fireCone && !target.onGround && plane.ammo > 0) {
          if (now >= ai.pauseUntil) {
            if (ai.burstUntil < now) {
              ai.burstUntil = now + 580 + Math.random() * 520;
              ai.pauseUntil = ai.burstUntil + 360 + Math.random() * 520;
            }
            if (now <= ai.burstUntil) wantsFire = true;
          }
        }
      } else {
        ai.patrolAngle += dt * 0.14;
        const px = Math.cos(ai.patrolAngle) * 2400;
        const pz = Math.sin(ai.patrolAngle) * 2400;
        desiredAim = normalize3(px - plane.x, clamp((Math.max(def.isJet ? 760 : 440, cruiseFloor + (def.isJet ? 420 : 300)) - plane.y) * 0.35, -0.2, 0.2), pz - plane.z);
        desiredThrottle = speed < minSafeSpeed ? 1.0 : 0.90;
      }
    } else {
      ai.patrolAngle += dt * 0.12;
      const px = Math.cos(ai.patrolAngle) * 2400;
      const pz = Math.sin(ai.patrolAngle) * 2400;
      desiredAim = normalize3(px - plane.x, clamp((Math.max(540, cruiseFloor + 380) - plane.y) * 0.35, -0.18, 0.18), pz - plane.z);
      desiredThrottle = 0.85;
    }

    if (plane.fires?.engine > 0 && !plane.onGround && agl > 220 && speed > minSafeSpeed * 1.12) {
      desiredThrottle = 0.08;
    }

    // ---- slow-flight awareness (intermediate pilot) ----
    // Below the approach speed the airframe now sinks (and keeps bleeding energy in turns). A bot notices that LATE and not always: each one has its own
    // reaction time and habit. It then adds power and sometimes also eases the nose down to trade altitude for speed; the lazy ones just keep pulling and sink.
    if (!plane.onGround && ai.phase !== "takeoff" && !(plane.parts && plane.parts.engine <= 0) && agl > 25) {
      const KS = botAirframeKnowledge(def);
      if (ai.slowLazy === undefined) { ai.slowLazy = Math.random() * 1.6; ai.slowBias = (Math.random() - 0.5) * 0.18; }
      const slowNow = speed < KS.vApp * (1.02 + ai.slowBias);
      ai.slowT = slowNow ? (ai.slowT || 0) + dt : Math.max(0, (ai.slowT || 0) - dt * 2);
      const noticeAfter = 0.5 + (1 - sk) * 2.4 + ai.slowLazy;
      if (ai.slowT > noticeAfter) {
        if (ai.slowEpisode !== true) { ai.slowEpisode = true; ai.slowLowers = Math.random() < 0.3 + 0.55 * sk; }
        desiredThrottle = Math.max(desiredThrottle, 0.92);
        if (ai.slowLowers && agl > safeAgl + 120) {
          const ease = clamp((KS.vApp * 1.1 - speed) / Math.max(8, KS.vApp * 0.25), 0, 1) * 0.10;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.02) - ease, desiredAim.z);
        }
      } else if (!slowNow && ai.slowT < 0.05) ai.slowEpisode = false;
    }

    plane.input = {
      aimX: desiredAim.x,
      aimY: desiredAim.y,
      aimZ: desiredAim.z,
      rollInput: 0,
      throttle: desiredThrottle,
      firing: wantsFire,
      bombing: wantsBomb,
      freeLook: false,
      gunnerMode: false
    };
  }

  // ==================== FRONT WEAPON FIRING ====================
  function tryFireGuns(match, plane, now) {
    if (!plane.alive || plane.waitingDeploy || !plane.input?.firing || plane.ammo <= 0 || plane.onGround) return;
    if ((plane.glocTimer || 0) > 0) return;
    if (plane.gunnerMode) return;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    if (!def.hasFrontGuns || def.damage <= 0) return;

    const gDmg = plane.gunDamage || def.damage;
    const gEff = gunEffectiveRange({ damage: gDmg });
    const cdMs = 1000 / Math.max(1, plane.gunRate || def.fireRate);
    if (now < (plane.nextFireAt || 0)) return;

    plane.nextFireAt = now + cdMs;
    plane.ammo = Math.max(0, plane.ammo - 1);
    recordGunShot(plane);

    const basis = getPlaneBasis(plane.q);
    const offsets = def.gunOffsets && def.gunOffsets.length > 0 ? def.gunOffsets : [[0, 0.2, 2.0]];
    const off = offsets[(plane.gunToggle++) % offsets.length];
    const worldOff = quatRotateVec(plane.q, off[0], off[1], off[2]);

    const sx = plane.x + worldOff.x;
    const sy = plane.y + worldOff.y;
    const sz = plane.z + worldOff.z;

    const spread = def.spread * (plane.isBot ? 1.16 : 1.0);
    const rX = (Math.random() - 0.5) * 2 * spread;
    const rY = (Math.random() - 0.5) * 2 * spread;
    const dir = normalize3(
      basis.fwd.x + basis.left.x * rX + basis.up.x * rY,
      basis.fwd.y + basis.left.y * rX + basis.up.y * rY,
      basis.fwd.z + basis.left.z * rX + basis.up.z * rY
    );

    const bvx = plane.vx + dir.x * def.muzzleSpeed;
    const bvy = plane.vy + dir.y * def.muzzleSpeed;
    const bvz = plane.vz + dir.z * def.muzzleSpeed;

    match.bullets.push({
      id: nextBulletId++,
      ownerId: plane.id,
      team: plane.team,
      damage: gDmg,
      heavy: gDmg >= 28,
      front: true,
      x: sx, y: sy, z: sz, x0: sx, y0: sy, z0: sz,
      vx: bvx, vy: bvy, vz: bvz,
      bornAt: now,
      rEff: gEff, rMax: Math.round(gEff * GUN_MAX_RANGE_K),
      maxLifeMs: 6000
    });

    match.events.push([
      0,
      plane.team === "blue" ? 0 : 1,
      gDmg >= 28 ? 1 : 0,
      Math.round(sx * 10) / 10,
      Math.round(sy * 10) / 10,
      Math.round(sz * 10) / 10,
      Math.round(bvx),
      Math.round(bvy),
      Math.round(bvz),
      plane.netIdx,
      off[0],
      off[1],
      off[2],
      Math.round(gEff * GUN_MAX_RANGE_K)
    ]);
  }

  // ==================== AUTHORITATIVE BALLISTICS (GUNS + AIRFIELD AAA FLAK) ====================
  function closestPointOnSegment(px, py, pz, ax, ay, az, bx, by, bz) {
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    const t = lenSq > 1e-6 ? clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0;
    const hx = ax + abx * t;
    const hy = ay + aby * t;
    const hz = az + abz * t;
    const dx = hx - px, dy = hy - py, dz = hz - pz;
    return { dSq: dx * dx + dy * dy + dz * dz, x: hx, y: hy, z: hz };
  }

  function stepBullets(match, dt, now) {
    const mapId = match.mapId || "kursk_fields";

    for (let i = match.bullets.length - 1; i >= 0; i--) {
      const b = match.bullets[i];
      if (now - b.bornAt >= b.maxLifeMs) {
        match.bullets.splice(i, 1);
        continue;
      }
      if (b.rMax) {
        const tx = b.x - b.x0, ty = b.y - b.y0, tz = b.z - b.z0;
        if (tx * tx + ty * ty + tz * tz > b.rMax * b.rMax) { match.bullets.splice(i, 1); continue; }   // out of range: the round is spent
      }

      const ox = b.x, oy = b.y, oz = b.z;
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      if (b.y <= sampleSurfaceHeight(b.x, b.z, mapId)) {
        match.bullets.splice(i, 1);
        continue;
      }

      let hitVictim = null;
      let hitPt = null;
      for (const p of match.planes.values()) {
        if (!p.alive || p.waitingDeploy || p.id === b.ownerId) continue;
        if (b.isAAA && p.team === b.team) continue;

        const pDef = AIRCRAFT[p.aircraftId];
        const baseRad = pDef?.shape === "heavy_bomber" ? 7.6 : (pDef?.shape === "twin_bomber" || pDef?.shape === "jet_bomber") ? 6.4 : 5.4;
        const hitRad = b.isAAA ? (baseRad + 4.5) : baseRad;
        const hit = closestPointOnSegment(p.x, p.y, p.z, ox, oy, oz, b.x, b.y, b.z);
        if (hit.dSq <= hitRad * hitRad) {
          hitVictim = p;
          hitPt = hit;
          break;
        }
      }

      if (hitVictim) {
        match.bullets.splice(i, 1);
        const isFriendly = !b.isAAA && hitVictim.team === b.team;
        const hitDmg = b.rEff ? Math.max(1, Math.round(b.damage * gunDamageFalloff(Math.hypot(b.x - b.x0, b.y - b.y0, b.z - b.z0), b.rEff))) : b.damage;   // real guns lose punch with range
        hitVictim.hp = Math.max(0, hitVictim.hp - hitDmg);
        const partZone = applyLocalizedPartDamage(hitVictim, hitPt.x, hitPt.y, hitPt.z, hitDmg);

        const attacker = b.isAAA ? null : match.planes.get(b.ownerId);

        if (!b.isAAA) {
          if (!isFriendly) {
            hitVictim.damageBy.set(b.ownerId, (hitVictim.damageBy.get(b.ownerId) || 0) + hitDmg);
            hitVictim.lastAttackerId = b.ownerId;
            hitVictim.lastHitAt = now;
            if (attacker) {
              awardPilotProgress(match, attacker, 5, 3, 4);
              if (b.front) recordGunHit(attacker);
            }
          } else if (attacker && !attacker.isBot) {
            attacker.ffHits = (attacker.ffHits || 0) + 1;
            const hitPen = 16 + Math.min(40, attacker.ffHits * 4);
            attacker.ffXpPenalty = (attacker.ffXpPenalty || 0) + hitPen;
          }
        }

        if (attacker && !attacker.isBot) {
          const as = sessions.get(attacker.sessionId);
          if (as) {
            sendJson(as.ws, { type: "hit_confirm", dmg: hitDmg, victimId: hitVictim.id, part: partZone });
            if (isFriendly && now - (attacker.lastFfWarnAt || 0) > 2000) {
              attacker.lastFfWarnAt = now;
              sendJson(as.ws, { type: "toast", text: `FRIENDLY FIRE HIT on ${hitVictim.name}! (-Research XP)`, color: "#f97316" });
            }
          }
        }
        if (!hitVictim.isBot) {
          const vs = sessions.get(hitVictim.sessionId);
          if (vs) sendJson(vs.ws, { type: "sfx", k: "hit_self" });
          if (b.isAAA && now - (hitVictim.lastAaWarnAt || 0) > 2600) {
            hitVictim.lastAaWarnAt = now;
            notifyPilot(hitVictim, "WARNING: Under Enemy Airfield Anti-Aircraft Fire! Pull away!", "#ef4444");
          }
        }

        match.events.push([1, Math.round(hitPt.x), Math.round(hitPt.y), Math.round(hitPt.z)]);

        if (hitVictim.hp <= 0) {
          destroyPlane(
            match,
            hitVictim,
            b.isAAA
              ? "Shot down by Enemy Airfield AAA!"
              : isFriendly
                ? "Shot down by friendly fire!"
                : "Shot down in aerial combat!",
            b.isAAA ? null : b.ownerId,
            now
          );
        }
      }
    }
  }

  // ==================== PLANE-TO-PLANE COLLISIONS ====================
  function stepPlaneCollisions(match, now) {
    if (!match.colCooldowns) match.colCooldowns = new Map();
    const list = Array.from(match.planes.values());

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.waitingDeploy) continue;
      const defA = AIRCRAFT[a.aircraftId] || AIRCRAFT.sopwith_camel;
      const radA = defA.shape === "heavy_bomber" ? 5.6 : defA.mass >= 4000 ? 4.4 : 3.6;

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.waitingDeploy) continue;

        if (a.team === b.team && (a.onGround || b.onGround)) {   // teammates on the runway / taxiing never collide (no damage, no push)
          const aglA = a.onGround ? 0 : a.y - sampleSurfaceHeight(a.x, a.z, match.mapId || "kursk_fields");
          const aglB = b.onGround ? 0 : b.y - sampleSurfaceHeight(b.x, b.z, match.mapId || "kursk_fields");
          if (Math.max(aglA, aglB) < 30) continue;
        }
        if (a.onGround && b.onGround) {
          const spdA = Math.hypot(a.vx, a.vy, a.vz);
          const spdB = Math.hypot(b.vx, b.vy, b.vz);
          if (spdA < 10 && spdB < 10 && (now - (a.spawnAt || 0) < 4000 || now - (b.spawnAt || 0) < 4000)) {
            continue;
          }
        }

        const defB = AIRCRAFT[b.aircraftId] || AIRCRAFT.sopwith_camel;
        const radB = defB.shape === "heavy_bomber" ? 5.6 : defB.mass >= 4000 ? 4.4 : 3.6;
        const minDist = radA + radB;

        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist) continue;

        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (now < (match.colCooldowns.get(pairKey) || 0)) continue;
        match.colCooldowns.set(pairKey, now + 450);

        const dist = Math.sqrt(distSq);
        const nx = dist > 0.01 ? dx / dist : 1;
        const ny = dist > 0.01 ? dy / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 0;

        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5;
        const midZ = (a.z + b.z) * 0.5;

        const push = (minDist - dist) * 0.5 + 0.4;
        a.x += nx * push; a.y += ny * push; a.z += nz * push;
        b.x -= nx * push; b.y -= ny * push; b.z -= nz * push;

        const relSpeed = Math.hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz);
        const totalMass = defA.mass + defB.mass;
        const impA = (defB.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        const impB = (defA.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        a.vx += nx * impA; a.vy += ny * impA; a.vz += nz * impA;
        b.vx -= nx * impB; b.vy -= ny * impB; b.vz -= nz * impB;

        a.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);
        b.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);

        const baseDmg = relSpeed >= 38 ? (150 + relSpeed * 2.8) : (22 + relSpeed * 2.5);
        const dmgA = Math.round(baseDmg * clamp(defB.mass / defA.mass, 0.55, 1.85));
        const dmgB = Math.round(baseDmg * clamp(defA.mass / defB.mass, 0.55, 1.85));

        a.hp = Math.max(0, a.hp - dmgA);
        b.hp = Math.max(0, b.hp - dmgB);
        applyLocalizedPartDamage(a, midX, midY, midZ, dmgA);
        applyLocalizedPartDamage(b, midX, midY, midZ, dmgB);

        const sameTeam = a.team === b.team;
        if (!sameTeam) {
          a.damageBy.set(b.id, (a.damageBy.get(b.id) || 0) + dmgA);
          b.damageBy.set(a.id, (b.damageBy.get(a.id) || 0) + dmgB);
        }

        match.events.push([1, Math.round(midX), Math.round(midY), Math.round(midZ)]);
        const colCause = sameTeam ? "Mid-air collision with teammate!" : "Mid-air collision!";

        if (a.hp <= 0) {
          destroyPlane(match, a, colCause, sameTeam ? null : b.id, now);
        } else if (!a.isBot) {
          const sa = sessions.get(a.sessionId);
          if (sa) sendJson(sa.ws, { type: "sfx", k: "hit_self" });
          notifyPilot(a, `AIRCRAFT COLLISION with ${b.name}! (-${dmgA} HP)`, "#f97316");
        }

        if (b.hp <= 0) {
          destroyPlane(match, b, colCause, sameTeam ? null : a.id, now);
        } else if (!b.isBot) {
          const sb = sessions.get(b.sessionId);
          if (sb) sendJson(sb.ws, { type: "sfx", k: "hit_self" });
          notifyPilot(b, `AIRCRAFT COLLISION with ${a.name}! (-${dmgB} HP)`, "#f97316");
        }
      }
    }
  }

  // ==================== MATCH COMPLETION & ULTRA-COMPACT 15 HZ BROADCAST ====================
  function finishMatch(match, winnerTeam, reason) {
    if (match.ended) return;
    match.ended = true;

    const scoreboard = Array.from(match.planes.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: match.isBotMode ? p.isBot : false,
        aircraftId: p.aircraftId,
        kills: p.kills,
        assists: p.assists || 0,
        deaths: p.deaths,
        baseDmg: Math.round(p.baseDmgDealt || 0)
      }))
      .sort((a, b) => (b.kills * 120 + b.assists * 50 + b.baseDmg * 0.25) - (a.kills * 120 + a.assists * 50 + a.baseDmg * 0.25));

    const basesAlive = {
      blue: match.bases.filter((b) => b.team === "blue" && b.alive).length,
      red:  match.bases.filter((b) => b.team === "red"  && b.alive).length
    };

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (!s) continue;

      const won = winnerTeam === p.team;
      const draw = winnerTeam === "draw";
      const summary = settlePilotMatchOutcome(match, p, won, draw, false);
      s.matchId = null;

      sendJson(s.ws, {
        type: "match_end",
        winner: winnerTeam,
        reason,
        reward: summary.rewardSilver,
        xpApplied: summary.xpApplied,
        ffXpPenalty: summary.ffXpPenalty,
        effInfo: summary.effInfo,
        researchTargetId: summary.researchTargetId,
        researchTargetName: summary.researchTargetName,
        researchCompleted: summary.researchCompleted,
        itemXpApplied: summary.itemXpApplied || 0,
        itemName: summary.itemName || null,
        itemUnlockedNow: Boolean(summary.itemUnlockedNow),
        itemXpNow: summary.itemXpNow || 0,
        itemXpNeed: summary.itemXpNeed || 0,
        repairBill: summary.repairBill,
        isBroken: summary.isBroken,
        isBotMode: match.isBotMode,
        tickets: match.tickets,
        scores: match.scores,
        basesAlive,
        scoreboard
      });
      sendProfileSync(s);
    }

    matches.delete(match.id);
    saveAllToDb();
  }

  // ==================== ANTI-CHEAT: FLOOD LIMITS & STATISTICAL AIM-ASSIST DETECTION ====================
  // The server is already authoritative for ammo, bombs, missiles, flares, cooldowns, damage and economy, and guns
  // always fire along the aircraft nose, so "infinite ammo", speed/teleport hacks and fake hits are impossible by
  // design. What remains is aim assistance: the monitor below watches gun accuracy over rolling windows.
  const AIM_WINDOW_SHOTS = 220;
  const AIM_FLAG_ACCURACY = 0.74;    // humans rarely sustain >74% hits over 220 rounds with spread weapons
  const AIM_KICK_AFTER_FLAGS = 3;
  const AUTO_KICK_AIMBOT = process.env.HA_ANTICHEAT_KICK === "1";

  function recordGunShot(plane) {
    if (plane.isBot) return;
    plane.acShots = (plane.acShots || 0) + 1;
  }

  function recordGunHit(attacker) {
    if (!attacker || attacker.isBot) return;
    attacker.acHits = (attacker.acHits || 0) + 1;
    if ((attacker.acShots || 0) >= AIM_WINDOW_SHOTS) {
      const acc = attacker.acHits / attacker.acShots;
      if (acc >= AIM_FLAG_ACCURACY) {
        attacker.acFlags = (attacker.acFlags || 0) + 1;
        const s = sessions.get(attacker.sessionId);
        console.warn(`[HEAVY AIR][anticheat] aim-assist suspicion: ${attacker.name} acc=${(acc * 100).toFixed(0)}% over ${attacker.acShots} rounds (flag ${attacker.acFlags}) ac=${attacker.aircraftId}`);
        if (s && s.acc) s.acc.cheatFlags = (s.acc.cheatFlags || 0) + 1;
        if (AUTO_KICK_AIMBOT && attacker.acFlags >= AIM_KICK_AFTER_FLAGS && s) {
          try { s.ws.close(4010, "Anti-cheat"); } catch (e) {}
        }
      }
      attacker.acShots = 0;
      attacker.acHits = 0;
    }
  }

  // ==================== INTEREST MANAGEMENT (ANTI WALL-HACK) ====================
  const SPOT_RANGE_MARGIN = 1.08;     // server is slightly more generous than the client HUD rule (never hides what the client would show)
  const SPOT_GRACE_MS = 1800;         // keep sending an enemy for a moment after it leaves detection (no flicker)
  const EVENT_INTEREST_RANGE = 5400;  // events/missiles farther than this from every friendly aircraft are not sent

  function findPlaneByNetIdx(match, idx) {
    if (!match._netIdxMap || match._netIdxMapSize !== match.planes.size) {
      match._netIdxMap = new Map();
      for (const pl of match.planes.values()) match._netIdxMap.set(pl.netIdx, pl);
      match._netIdxMapSize = match.planes.size;
    }
    return match._netIdxMap.get(idx) || null;
  }

  function computeTeamVisibility(match, now) {
    const mapId = match.mapId || "kursk_fields";
    const teams = { blue: [], red: [] };
    const anchors = { blue: [], red: [] };
    for (const p of match.planes.values()) {
      if (!anchors[p.team]) continue;
      if (!p.waitingDeploy) anchors[p.team].push(p);
      if (p.alive && !p.waitingDeploy) teams[p.team].push(p);
    }
    const out = { blue: new Set(), red: new Set(), anchors };
    for (const obs of ["blue", "red"]) {
      const foes = teams[obs === "blue" ? "red" : "blue"];
      for (const e of foes) {
        if (spawnShielded(e)) continue;   // not spotted (nor kept in the grace window) during the first 0.5 s of a life
        let spotted = false;
        for (const a of teams[obs]) {
          const range = getSpotRangeForAircraft(a.aircraftId) * SPOT_RANGE_MARGIN;
          const dx = e.x - a.x, dy = e.y - a.y, dz = e.z - a.z;
          if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
          const d = Math.hypot(dx, dy, dz);
          if (d <= range && (d < 720 || hasTerrainLineOfSight(a.x, a.y, a.z, e.x, e.y, e.z, mapId))) { spotted = true; break; }
        }
        if (!e.seenByTeam) e.seenByTeam = { blue: 0, red: 0 };
        if (spotted) e.seenByTeam[obs] = now;
        if (now - e.seenByTeam[obs] <= SPOT_GRACE_MS) out[obs].add(e.netIdx);
      }
    }
    return out;
  }

  function broadcastMatchFrame(match, now) {
    const planesFull = new Map();   // netIdx -> full row
    const planesStrip = new Map();  // netIdx -> position-less row (anti wall-hack)
    for (const p of match.planes.values()) {
      const pt = p.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };
      const fm = getFireBitmask(p.fires);
      const flags =
        (p.alive ? 1 : 0) |
        (p.onGround ? 2 : 0) |
        (p.gearBroken ? 4 : 0) |
        (p.gearDown ? 8 : 0) |
        (p.landStatus === "forced" ? 16 : 0) |
        ((fm & 15) << 5) |
        (p.gunnerMode ? 512 : 0) |
        (p.waitingDeploy ? 1024 : 0) |
        (((p.flapStage || 0) & 3) << 12) |
        (p.flapBrokenL ? 16384 : 0) |
        (p.flapBrokenR ? 32768 : 0) |
        ((p.brk || 0) > 0.5 ? 65536 : 0) |
        (p.propBroken ? 131072 : 0) |
        (p.noseOver ? 262144 : 0) |
        (p.abOn ? 524288 : 0);

      const fullRow = [
        p.netIdx,
        Math.round(p.x * 10) / 10,
        Math.round(p.y * 10) / 10,
        Math.round(p.z * 10) / 10,
        Math.round(p.q.x * 1000) / 1000,
        Math.round(p.q.y * 1000) / 1000,
        Math.round(p.q.z * 1000) / 1000,
        Math.round(p.q.w * 1000) / 1000,
        Math.round(p.vx * 10) / 10,
        Math.round(p.vy * 10) / 10,
        Math.round(p.vz * 10) / 10,
        Math.round((p.angVel?.p || 0) * 100) / 100,
        Math.round((p.angVel?.r || 0) * 100) / 100,
        Math.round((p.angVel?.y || 0) * 100) / 100,
        Math.round(p.throttle * 100) / 100,
        Math.round(p.hp),
        Math.round(pt.wingL),
        Math.round(pt.wingR),
        Math.round(pt.tail),
        Math.round(pt.engine),
        flags,
        p.ammo,
        Math.round(p.stalling * 100) / 100,
        Math.round((p.repairTimer || 0) * 10) / 10,
        p.kills,
        p.deaths,
        p.alive || p.waitingDeploy ? 0 : Math.max(0, Math.ceil((p.respawnAt - now) / 1000)),
        p.bombs || 0,
        p.assists || 0,
        p.irCount || 0,
        p.radarCount || 0,
        p.flares || 0,
        p._stnMask | 0
      ];
      planesFull.set(p.netIdx, fullRow);
      planesStrip.set(p.netIdx, [
        p.netIdx, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
        fullRow[15], 0, 0, 0, 0, flags | 2048, 0, 0, 0,
        fullRow[24], fullRow[25], fullRow[26], 0, fullRow[28], 0, 0, 0, 0
      ]);
    }

    const baseHps = match.bases.map((b) => Math.round(b.hp));
    const missilesAll = match.missiles.map((m) => ({ team: m.team, row: [
      m.id,
      m.guidance === "radar" ? 1 : 0,
      Math.round(m.x * 10) / 10,
      Math.round(m.y * 10) / 10,
      Math.round(m.z * 10) / 10,
      Math.round(m.vx * 10) / 10,
      Math.round(m.vy * 10) / 10,
      Math.round(m.vz * 10) / 10,
      m.ownerNetIdx !== undefined ? m.ownerNetIdx : -1,
      m.launchSide || 0
    ] }));

    const remSec = match.combatActive
      ? Math.max(0, Math.ceil((match.endsAt - now) / 1000))
      : HA_CONFIG.matchDurationSec;

    // ---- Per-team interest management (anti wall-hack / ESP) ----
    // A team only receives positions of enemies that someone on that team can actually spot (same range/LOS rule
    // the client HUD uses, with a small margin + grace), and only events/missiles near its own aircraft.
    const vis = computeTeamVisibility(match, now);
    const rawEvents = match.events.splice(0, 70);
    const teamPrefix = {};
    for (const team of ["blue", "red"]) {
      const visible = vis[team];
      const planesOut = [];
      for (const [idx, row] of planesFull) {
        const pl = findPlaneByNetIdx(match, idx);
        if (!pl || pl.team === team || visible.has(idx)) planesOut.push(row);
        else planesOut.push(planesStrip.get(idx));
      }
      const anchors = vis.anchors[team];
      const nearMine = (x, y, z) => {
        for (let i = 0; i < anchors.length; i++) {
          const a = anchors[i];
          if (Math.abs(a.x - x) < EVENT_INTEREST_RANGE && Math.abs(a.z - z) < EVENT_INTEREST_RANGE &&
              Math.hypot(a.x - x, a.y - y, a.z - z) <= EVENT_INTEREST_RANGE) return true;
        }
        return false;
      };
      const missilesOut = [];
      for (const m of missilesAll) {
        if (m.team === team || nearMine(m.row[2], m.row[3], m.row[4])) missilesOut.push(m.row);
      }
      const eventsOut = [];
      for (const ev of rawEvents) {
        const k = ev[0];
        const o = k === 0 ? 3 : k === 3 ? 2 : 1;
        if (nearMine(ev[o], ev[o + 1], ev[o + 2])) eventsOut.push(ev);
      }
      teamPrefix[team] = JSON.stringify({
        type: "f",
        st: Math.max(0, now - match.startedAt),
        r: remSec,
        t: [match.tickets.blue, match.tickets.red],
        sc: [Math.round(match.scores.blue), Math.round(match.scores.red)],
        b: baseHps,
        ms: missilesOut,
        p: planesOut,
        e: eventsOut
      }).slice(0, -1);
    }

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      // back-pressure: a congested socket gets NO stale backlog (it would arrive as a burst of old frames) - skip until it drains
      if (s && s.ws && s.ws.readyState === 1 && s.ws.bufferedAmount < Math.max(6000, (teamPrefix[p.team] || teamPrefix.blue).length * 3.5)) {
        const modeCode = p.missileMode === "ir" ? 1 : p.missileMode === "radar" ? 2 : 0;
        const lockTgt = p.lockTargetId ? match.planes.get(p.lockTargetId) : null;
        const lockTgtIdx = lockTgt ? lockTgt.netIdx : -1;
        const meData = [
          p.ackSeq || 0,
          Math.round((p.gForce ?? 1.0) * 10) / 10,
          Math.round((p.gBlack || 0) * 100) / 100,
          Math.round((p.gRed || 0) * 100) / 100,
          Math.round((p.glocTimer || 0) * 10) / 10,
          Math.round((p.manualRollBlend || 0) * 100) / 100,
          Math.round(p.ackElapsedMs || 0),
          modeCode,
          p.lockState || 0,
          lockTgtIdx,
          Math.round((p.lockProgress || 0) * 100) / 100,
          p.incomingMissile ? 1 : 0,
          Math.round(p.nearestMissileDist || 0),
          computeRwrLocks(match, p) || 0
        ];
        s.ws.send(`${teamPrefix[p.team] || teamPrefix.blue},"m":${JSON.stringify(meData)}}`);
      }
    }
  }

  // ==================== RADAR WARNING RECEIVER: WHO IS LOCKING ME WITH RADAR? ====================
  // Only radar emissions are detectable (IR seekers are passive). Returns up to 3 [bearingDeg, state] entries:
  // state 1 = being tracked (lock building), 2 = solid lock / launcher illuminating a semi-active missile.
  // Like a real RWR it gives the direction of the emitter only — no range, no identity.
  function computeRwrLocks(match, me) {
    if (!me.alive || me.waitingDeploy) return null;
    const found = new Map(); // emitter id -> {state, d, b}
    for (const e of match.planes.values()) {
      if (!e.alive || e.waitingDeploy || e.team === me.team || !e.seekerActive) continue;
      if (e.lockTargetId !== me.id) continue;
      const md = getActiveMissileDef(e);
      if (!md || md.guidance !== "radar") continue;
      if (e.lockState < 2 || (e.lockProgress || 0) < 0.15) continue;
      const dx = e.x - me.x, dz = e.z - me.z;
      const d = Math.hypot(dx, dz, e.y - me.y);
      let b = Math.atan2(dx, dz) * 57.29578; if (b < 0) b += 360;
      found.set(e.id, { state: e.lockState >= 3 ? 2 : 1, d, b: Math.round(b) });
    }
    // Radar missiles in flight: SARH / beam riders / mid-course "term" missiles -> the launcher keeps illuminating me.
    // Active missiles are silent on datalink; after pitbull their own seeker shows up (from the missile's direction).
    for (const m of match.missiles) {
      if (m.guidance !== "radar" || m.targetId !== me.id || m.team === me.team) continue;
      const illum = m.mDef?.illum || "semi";
      let src = null;
      let state = 2;
      if ((illum === "active" || illum === "term") && (m.phase === "seeker" || m.phase === "search" || m.phase === "memory")) src = m;
      else if (illum === "active" && m.phase === "datalink" && m.dlLink) {
        // the launcher's radar is still tracking me to feed the datalink: shows as "tracked", not as a missile
        const e = match.planes.get(m.ownerId);
        if (e && e.alive) { src = e; state = 1; }
      }
      else if (illum !== "active" && (m.phase === "seeker" || m.phase === "memory" || m.phase === "beam" || m.phase === "datalink")) {
        const e = match.planes.get(m.ownerId);
        if (e && e.alive) src = e;
      }
      if (!src) continue;
      const dx = src.x - me.x, dz = src.z - me.z;
      const d = Math.hypot(dx, dz, src.y - me.y);
      let b = Math.atan2(dx, dz) * 57.29578; if (b < 0) b += 360;
      const key = src === m ? `m${m.id}` : src.id;
      if (!found.has(key) || found.get(key).state < state) found.set(key, { state, d, b: Math.round(b) });
    }
    if (found.size === 0) return null;
    return Array.from(found.values())
      .sort((a, c) => (c.state - a.state) || (a.d - c.d))
      .slice(0, 3)
      .map((x) => [x.b, x.state]);
  }

  // ==================== MAIN 30 HZ PHYSICS, AIRFIELD AAA, BOMBS, MISSILES & GUNNERS TICK ====================
  // Fixed timestep: physics always advances in exact 1/TICK_RATE steps (deterministic, matches the client
  // prediction step), regardless of setInterval jitter. A wall-clock accumulator runs catch-up ticks if needed.
  const FIXED_DT = 1 / TICK_RATE;
  let lastTickAt = Date.now();
  let tickAccumulator = 0;
  function runFixedTick() {
    try {
      const now = Date.now();
      const dt = FIXED_DT;
      tickCount++;
      try { naval.tick(now); } catch (err) { console.error("[HEAVY AIR][naval] tick", err); }

      for (let i = queue.length - 1; i >= 0; i--) {
        queue[i].sids = queue[i].sids.filter((sid) => sessions.has(sid));
        if (queue[i].sids.length === 0) queue.splice(i, 1);
      }
      if (queue.length > 0) {
        tryLaunchTierMatchedQueue(now);
        if (tickCount % TICK_RATE === 0) broadcastQueueStatus(now);
      }

      for (const match of Array.from(matches.values())) {
        let humansInMatch = 0;
        for (const p of match.planes.values()) {
          if (!p.isBot && sessions.has(p.sessionId)) humansInMatch++;
        }
        if (humansInMatch === 0) {
          matches.delete(match.id);
          continue;
        }

        // The 10 s briefing countdown starts when every human has finished loading (or after a 25 s safety timeout): everybody launches together.
        if (!match.countdownStarted) {
          let allLoaded = true;
          for (const p of match.planes.values()) { if (!p.isBot && sessions.has(p.sessionId) && !p.clientLoaded) { allLoaded = false; break; } }
          if (allLoaded || now - match.startedAt > 25000) startMatchCountdown(match, now);
        }

        if (!match.combatActive && now >= match.forceStartAt) {
          match.combatActive = true;
          match.endsAt = now + HA_CONFIG.matchDurationSec * 1000;
        }

        // When the countdown ends the battle starts for everybody who pressed READY. Pilots who did not are NOT waited for (and not forced in):
        // they stay in the briefing and can still press READY to join the running battle.
        if (match.combatActive && now >= match.forceStartAt) {
          for (const p of match.planes.values()) {
            if (p.isBot || !p.waitingDeploy || !p.readyClicked) continue;
            const ps = sessions.get(p.sessionId);
            if (ps) deployHumanPlane(match, p, ps, now);
          }
        }

        if (match.combatActive) {
          for (const p of match.planes.values()) {
            if (p.waitingDeploy) continue;
            if (p.isBot) stepBotAI(match, p, dt, now);
            stepPlanePhysics(match, p, dt, now);
            stepMissileSeeker(match, p, dt, now);
            tryFireGuns(match, p, now);
            tryDropBombs(match, p, now);
            stepGunners(match, p, now);
          }
          stepAirfieldAAA(match, now);
          stepPlaneCollisions(match, now);
          stepBullets(match, dt, now);
          stepBombs(match, dt, now);
          stepMissiles(match, dt, now);

          const blueBases = match.bases.filter((b) => b.team === "blue" && b.alive).length;
          const redBases  = match.bases.filter((b) => b.team === "red"  && b.alive).length;

          if (blueBases === 0 && redBases === 0) {
            finishMatch(match, "draw", "Both sides lost all 4 strategic bases!");
            continue;
          }
          if (blueBases === 0) {
            finishMatch(match, "red", "Red Bombers destroyed all 4 Blue bases!");
            continue;
          }
          if (redBases === 0) {
            finishMatch(match, "blue", "Blue Bombers destroyed all 4 Red bases!");
            continue;
          }
          if (match.tickets.blue <= 0 && match.tickets.red <= 0) {
            finishMatch(match, "draw", "Both squadrons exhausted all aircraft!");
            continue;
          }
          if (match.tickets.blue <= 0) {
            finishMatch(match, "red", "Red Squadron eliminated all Blue aircraft!");
            continue;
          }
          if (match.tickets.red <= 0) {
            finishMatch(match, "blue", "Blue Squadron eliminated all Red aircraft!");
            continue;
          }
          if (now >= match.endsAt) {
            let winner = "draw";
            if (match.scores.blue > match.scores.red) winner = "blue";
            else if (match.scores.red > match.scores.blue) winner = "red";
            else if (blueBases > redBases) winner = "blue";
            else if (redBases > blueBases) winner = "red";
            else if (match.tickets.blue > match.tickets.red) winner = "blue";
            else if (match.tickets.red > match.tickets.blue) winner = "red";
            finishMatch(
              match,
              winner,
              `Time expired! Final Score — Blue ${Math.round(match.scores.blue)} vs Red ${Math.round(match.scores.red)}`
            );
            continue;
          }
        }

        if (tickCount % BROADCAST_EVERY_TICKS === 0) {
          broadcastMatchFrame(match, now);
        }
      }
    } catch (err) {
      console.error("[HEAVY AIR] serverTick CRASH:", err);
    }
  }
  // Server load diagnostics (answered to clients in "pong"): average ms spent per physics tick, and the worst gap between
  // scheduler wake-ups in the last ~5 s (a starved / throttled host shows up here as gaps far above the 10 ms interval).
  let srvTickEma = 0, srvGapMax = 0, srvGapShown = 0, srvGapAt = Date.now();
  setInterval(() => {
    const wall = Date.now();
    const gap = wall - lastTickAt;
    if (gap > srvGapMax) srvGapMax = gap;
    if (wall - srvGapAt > 5000) { srvGapShown = srvGapMax; srvGapMax = 0; srvGapAt = wall; }
    tickAccumulator += Math.min(0.2, Math.max(0, gap / 1000));
    lastTickAt = wall;
    tickAccumulator = Math.min(tickAccumulator, FIXED_DT * 3);
    while (tickAccumulator >= FIXED_DT - 1e-4) {
      tickAccumulator -= FIXED_DT;
      const t0 = performance.now();
      runFixedTick();
      srvTickEma += (performance.now() - t0 - srvTickEma) * 0.05;
    }
  }, 10);

  // ==================== SESSION SPAWN & WEBSOCKET HANDLERS ====================
  function canEditLoadoutNow(s) {
    if (!s) return false;
    if (!s.matchId) return !isSessionInQueue(s.id);
    const match = matches.get(s.matchId);
    const plane = match?.planes?.get(s.id);
    return Boolean(plane && plane.waitingDeploy);
  }

  function convertPlayerToBotInMatch(s, settleEarly = false) {
    if (!s || !s.matchId) return;
    const match = matches.get(s.matchId);
    s.matchId = null;
    if (!match) return;
    const plane = match.planes.get(s.id);
    if (!plane) return;

    if (settleEarly && !plane.settled) {
      const summary = settlePilotMatchOutcome(match, plane, false, false, true);
      if (summary.isBroken) {
        sendJson(s.ws, {
          type: "toast",
          text: `Your ${AIRCRAFT[plane.aircraftId]?.name || "aircraft"} is BROKEN (Repair: ${summary.repairBill} Silver).`,
          color: "#ef4444"
        });
      }
    }

    const wasWaiting = Boolean(plane.waitingDeploy);
    plane.isBot = true;
    plane.sessionId = null;
    if (match.isBotMode) plane.name = `${plane.name} [BOT]`;     // PVP: the plane keeps its pilot's name (nothing tells the others an AI took over)
    plane.glocTimer = 0;
    plane.gBlack = 0;
    plane.gRed = 0;
    plane.manualRollBlend = 0;
    plane.gunnerMode = false;
    plane.aiState = {
      targetId: null,
      targetBaseId: null,
      phase: plane.onGround ? "takeoff" : "combat",
      burstUntil: 0,
      pauseUntil: 0,
      extendUntil: 0,
      evadeSign: Math.random() < 0.5 ? -1 : 1,
      wobbleSeed: Math.random() * 100,
      patrolAngle: Math.random() * Math.PI * 2,
      bombErrX: (Math.random() - 0.5) * 84,
      bombErrZ: (Math.random() - 0.5) * 84,
      nextBotMissileAt: Date.now() + 5000
    };
    if (wasWaiting) {
      initPlaneSpawnState(plane, plane.slot, match.mapId, false, false);
    }
    if (match.isBotMode) broadcastMatch(match, { type: "roster_update", idx: plane.netIdx, name: plane.name, bot: 1 });
  }

  function startMatchCountdown(match, now) {
    if (match.countdownStarted) return;
    match.countdownStarted = true;
    match.forceStartAt = now + HA_CONFIG.briefingCountdownMs;
    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const ps = sessions.get(p.sessionId);
      if (ps) sendJson(ps.ws, { type: "countdown", ms: HA_CONFIG.briefingCountdownMs });
    }
  }

  // Shared by the server-side auto-deploy at forceStartAt (the READY button only marks the pilot as ready: everybody launches together).
  function deployHumanPlane(match, plane, s, now) {
    if (!match || !plane || !plane.waitingDeploy || !s || !s.acc) return false;
    const prof = s.acc.profile;
    const isDev = isDevAccountName(s.acc.nameLower);
    const acDef = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const loadout = resolvePilotLoadout(prof, acDef, isDev);
    plane.equippedIrType    = loadout.irType;
    plane.equippedRadarType = loadout.radarType;
    plane.equippedBombId    = loadout.bombId;
    plane.bombSpec          = loadout.bombSpec;
    plane.equippedIrCount   = loadout.irCount;
    plane.equippedRadarCount = loadout.radarCount;
    plane.equippedStations  = loadout.stations;
    plane.gunId             = loadout.gunId;
    plane.skinId            = loadout.skinId;

    initPlaneSpawnState(plane, plane.slot, match.mapId, false, false);

    if (!match.combatActive) {
      match.combatActive = true;
      match.endsAt = now + HA_CONFIG.matchDurationSec * 1000;
    }

    broadcastMatch(match, {
      type: "roster_update",
      idx: plane.netIdx,
      sk: plane.skinId,
      mbombs: plane.maxBombs,
      bmass: plane.bombUnitMass,
      bdrag: plane.bombUnitDrag,
      bt: plane.equippedBombId,
      mir: plane.irMax,
      mrad: plane.radarMax,
      irt: plane.irType,
      radt: plane.radarType,
      ld: plane.stnLoad || ""
    });

    sendJson(s.ws, {
      type: "deploy_ok",
      myIdx: plane.netIdx,
      team: plane.team,
      onGround: plane.onGround,
      skinId: plane.skinId,
      maxBombs: plane.maxBombs,
      bombId: plane.equippedBombId,
      bombUnitMass: plane.bombUnitMass,
      bombUnitDrag: plane.bombUnitDrag,
      gunDmg: plane.gunDamage, gunRate: plane.gunRate, gunMassKg: plane.gunMassKg || 0
    });
    return true;
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        removeFromQueue(oldId);
        removeSessionFromSquad(oldS);
        try { naval.onClose(oldS); } catch (err) { /* ignore */ }
        convertPlayerToBotInMatch(oldS, true);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = { id: sid, ws, acc, ip: ws._haIp || "unknown", matchId: null, squadCode: null };
    ws._haId = sid;
    sessions.set(sid, session);

    sendJson(ws, { type: "auth_ok", id: sid, name: acc.name });
    sendProfileSync(session);
  }

  wss.on("connection", (ws, req) => {
    ws.isAlive = true;
    ws._haIp = getClientIp(req);
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome" });                       // no online counter before login (only the DEV gets it, in profile_sync)

    // ---- Anti-flood: token bucket per connection (normal play is ~25 input msgs/s + a few actions) ----
    ws._rl = { tokens: RL_BURST, last: Date.now(), strikes: 0, strikeWindowAt: Date.now(), authTimes: [] };

    ws.on("message", (raw) => {
      const rlNow = Date.now();
      const rl = ws._rl;
      rl.tokens = Math.min(RL_BURST, rl.tokens + ((rlNow - rl.last) / 1000) * RL_REFILL_PER_SEC);
      rl.last = rlNow;
      if (rl.tokens < 1) {
        if (rlNow - rl.strikeWindowAt > 10000) { rl.strikeWindowAt = rlNow; rl.strikes = 0; }
        if (++rl.strikes > 400) {
          console.warn(`[HEAVY AIR][anticheat] flood disconnect ip=${ws._haIp}`);
          try { ws.close(4008, "Rate limit"); } catch (e) {}
        }
        return;
      }
      rl.tokens -= 1;

      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

      // latency probe: echo the client's timestamp + server tick cost / worst scheduler gap
      if (msg.type === "ping") {
        try { ws.send(JSON.stringify({ type: "pong", t: msg.t, tk: Math.round(srvTickEma * 100) / 100, gap: Math.round(Math.max(srvGapShown, srvGapMax)) })); } catch (e) {}
        return;
      }

      if (msg.type === "login" || msg.type === "register") {
        rl.authTimes = rl.authTimes.filter((x) => rlNow - x < 30000);
        if (rl.authTimes.length >= 8) {
          sendJson(ws, { type: "auth_error", message: "Too many attempts. Wait a moment and try again." });
          return;
        }
        rl.authTimes.push(rlNow);
      }

      try {
        if (msg.type === "register") {
          const now = Date.now();
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          const key = name.toLowerCase();

          if (!isDevAccountName(key)) {
            const ipBan = getActiveIpBan(ws._haIp, now);
            if (ipBan) {
              sendJson(ws, {
                type: "auth_error",
                message: `IP BANNED (${formatBanRemaining(ipBan.expiresAt, now)}). Reason: ${ipBan.reason || "Violation"}`
              });
              return;
            }
          }

          if (name.length < 3) {
            sendJson(ws, { type: "auth_error", message: "Callsign must be at least 3 characters." });
            return;
          }
          if (password.length < 4 || password.length > 32) {
            sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." });
            return;
          }
          if (accounts.has(key)) {
            sendJson(ws, { type: "auth_error", message: "Callsign already taken. Use Sign In." });
            return;
          }
          if (isForbiddenCallsign(name)) {
            sendJson(ws, {
              type: "auth_error",
              message: "This callsign contains restricted staff/authority terms (dev, mod, admin, owner, etc.). Choose another name."
            });
            return;
          }

          const acc = {
            name,
            nameLower: key,
            passHash: hashPassword(key, password),
            lastIp: ws._haIp || "unknown",
            profile: createFreshProfile(key)
          };
          accounts.set(key, acc);
          markDirty();
          saveAllToDb();
          spawnSession(ws, acc);
          return;
        }

        if (msg.type === "login") {
          const now = Date.now();
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          const key = name.toLowerCase();

          if (!isDevAccountName(key)) {
            const ipBan = getActiveIpBan(ws._haIp, now);
            if (ipBan) {
              sendJson(ws, {
                type: "auth_error",
                message: `IP BANNED (${formatBanRemaining(ipBan.expiresAt, now)}). Reason: ${ipBan.reason || "Violation"}`
              });
              return;
            }
            const accBan = getActiveAccountBan(key, now);
            if (accBan) {
              sendJson(ws, {
                type: "auth_error",
                message: `ACCOUNT BANNED (${formatBanRemaining(accBan.expiresAt, now)}). Reason: ${accBan.reason || "Violation"}`
              });
              return;
            }
          }

          const acc = accounts.get(key);
          if (!acc) {
            sendJson(ws, { type: "auth_error", message: "Account not found. Switch to Create Account." });
            return;
          }
          if (acc.passHash !== hashPassword(key, password)) {
            sendJson(ws, { type: "auth_error", message: "Incorrect password." });
            return;
          }
          acc.lastIp = ws._haIp || acc.lastIp || "unknown";
          acc.profile = normalizeProfile(acc.profile, key);
          markDirty();
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._haId);
        if (!s) return;
        const prof = s.acc.profile;
        const isDev = isDevAccountName(s.acc.nameLower);
        const now = Date.now();

        if (typeof msg.type === "string" && msg.type.startsWith("nv_")) {        // naval mode traffic
          try { naval.handleMessage(s, msg, now); } catch (err) { console.error("[HEAVY AIR][naval] message", msg.type, err); }
          return;
        }

        if (msg.type === "fi" || msg.type === "flight_input") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;

          const ax = msg.type === "fi" ? msg.ax : msg.aimX;
          const ay = msg.type === "fi" ? msg.ay : msg.aimY;
          const az = msg.type === "fi" ? msg.az : msg.aimZ;
          const roll = msg.type === "fi" ? msg.r : msg.rollInput;
          const thr  = msg.type === "fi" ? msg.t : msg.throttle;
          const fire = msg.type === "fi" ? msg.f : msg.firing;
          const bomb = msg.type === "fi" ? msg.b : msg.bombing;
          const fl   = msg.type === "fi" ? msg.fl : msg.freeLook;
          const seq  = msg.type === "fi" ? msg.s : msg.seq;
          const rud  = msg.type === "fi" ? msg.y : msg.rudder;
          const pit  = msg.type === "fi" ? msg.p : msg.pitch;
          const brk  = msg.type === "fi" ? msg.d : msg.brake;

          const aim = normalize3(
            Number.isFinite(ax) ? ax : 0,
            Number.isFinite(ay) ? ay : 0,
            Number.isFinite(az) ? az : 1
          );
          plane.input = {
            aimX: aim.x,
            aimY: aim.y,
            aimZ: aim.z,
            rollInput: Number.isFinite(roll) ? clamp(roll, -1, 1) : 0,
            throttle: Number.isFinite(thr) ? clamp(thr, 0, 1) : plane.throttle,
            firing: Boolean(fire),
            bombing: Boolean(bomb),
            freeLook: Boolean(fl),
            rudder: Number.isFinite(rud) ? clamp(rud, -1, 1) : 0,
            pitch: Number.isFinite(pit) ? clamp(pit, -1, 1) : 0,
            brake: Boolean(brk),
            gunnerMode: plane.gunnerMode
          };
          if (Number.isInteger(seq) && seq > (plane.lastInputSeq || 0)) {
            plane.lastInputSeq = seq;
            plane.ackElapsedMs = 0;
          }
          return;
        }

        // --- DEPLOY FROM PRE-MATCH BRIEFING SCREEN (READY BUTTON!) ---
        if (msg.type === "deploy_plane") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.waitingDeploy) return;

          plane.readyClicked = true;                                       // the launch itself happens at forceStartAt, for the whole match at once
          sendJson(s.ws, { type: "ready_ack" });
          if (match.combatActive && now >= match.forceStartAt) deployHumanPlane(match, plane, s, now);   // late READY: join the running battle at once
          return;
        }

        // --- CLIENT FINISHED LOADING THE MAP (starts the shared countdown once all humans are in) ---
        if (msg.type === "client_loaded") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane) return;
          plane.clientLoaded = true;
          return;
        }

        // --- MISSILE SEEKER MODE TOGGLE [Q] ---
        if (msg.type === "toggle_missile_mode") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;

          const hasIr = (plane.irCount || 0) > 0;
          const hasRad = (plane.radarCount || 0) > 0;
          if (!hasIr && !hasRad) {
            notifyPilot(plane, "No guided missiles equipped.", "#94a3b8");
            return;
          }
          if (hasIr && hasRad) {
            plane.missileMode = plane.missileMode === "ir" ? "radar" : "ir";
            plane.seekerActive = true;
            plane.lockTargetId = null;
            plane.lockProgress = 0;
            const mObj = getActiveMissileDef(plane);
            notifyPilot(
              plane,
              `${plane.missileMode.toUpperCase()} SEEKER: ${mObj?.name || ""} (${plane.missileMode === "radar" ? plane.radarCount : plane.irCount} left)`,
              plane.missileMode === "radar" ? "#38bdf8" : "#f59e0b"
            );
          } else {
            plane.missileMode = hasIr ? "ir" : "radar";
            plane.seekerActive = !plane.seekerActive;
            plane.lockTargetId = null;
            plane.lockProgress = 0;
            notifyPilot(
              plane,
              plane.seekerActive ? `${plane.missileMode.toUpperCase()} Seeker ON` : "Missile Seeker STANDBY",
              "#38bdf8"
            );
          }
          return;
        }

        if (msg.type === "fire_missile") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          launchMissile(match, plane, now);
          return;
        }

        if (msg.type === "deploy_flare") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          deployCountermeasures(match, plane, now);
          return;
        }

        if (msg.type === "toggle_gunner") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          const def = AIRCRAFT[plane.aircraftId];
          if (!def || !def.gunners || def.gunners.length === 0) {
            notifyPilot(plane, "This aircraft has no defensive gunners.", "#94a3b8");
            return;
          }
          plane.gunnerMode = !plane.gunnerMode;
          notifyPilot(
            plane,
            plane.gunnerMode
              ? "MANUAL GUNNER VIEW — Aim & Fire Turrets! (Press Y to return to Pilot Controls)"
              : "PILOT FLIGHT CONTROLS — Mouse steers aircraft & AI Gunners defend! (Press Y for Manual Gunners)",
            plane.gunnerMode ? "#f59e0b" : "#38bdf8"
          );
          return;
        }

        // --- SQUAD / PARTY SYSTEM (UP TO 3 PLAYERS) ---
        if (msg.type === "squad_create") {
          if (s.matchId || isSessionInQueue(s.id) || navalBusy(s)) return;
          if (getSessionSquad(s)) return;
          const code = generateSquadCode();
          const sq = { code, leaderSid: s.id, members: [s.id] };
          squads.set(code, sq);
          s.squadCode = code;
          broadcastSquadSync(sq);
          sendJson(ws, { type: "toast", text: "Squad created! Share your code with up to 2 friends.", color: "#4ade80" });
          return;
        }

        if (msg.type === "squad_join") {
          if (s.matchId || isSessionInQueue(s.id) || navalBusy(s)) return;
          const rawCode = String(msg.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
          if (!rawCode) {
            sendJson(ws, { type: "toast", text: "Enter a valid Squad Code.", color: "#f87171" });
            return;
          }
          const targetSq = squads.get(rawCode);
          if (!targetSq) {
            sendJson(ws, { type: "toast", text: "Squad not found or code expired.", color: "#f87171" });
            return;
          }
          if (targetSq.members.includes(s.id)) return;
          if (targetSq.members.length >= HA_CONFIG.maxSquadSize) {
            sendJson(ws, { type: "toast", text: `Squad is full (${HA_CONFIG.maxSquadSize}/${HA_CONFIG.maxSquadSize} pilots).`, color: "#f87171" });
            return;
          }
          if (targetSq.members.some((msid) => isSessionInQueue(msid) || sessions.get(msid)?.matchId || navalBusy(sessions.get(msid)))) {
            sendJson(ws, { type: "toast", text: "Cannot join while that squad is in queue or in battle.", color: "#facc15" });
            return;
          }
          if (getSessionSquad(s)) removeSessionFromSquad(s);
          targetSq.members.push(s.id);
          s.squadCode = targetSq.code;
          broadcastSquadSync(targetSq);
          sendJson(ws, { type: "toast", text: `Joined Squad (${targetSq.members.length}/${HA_CONFIG.maxSquadSize})!`, color: "#4ade80" });
          return;
        }

        if (msg.type === "squad_leave") {
          removeSessionFromSquad(s, "You left the squad.");
          return;
        }

        if (msg.type === "squad_regen_code") {
          const sq = getSessionSquad(s);
          if (!sq || sq.leaderSid !== s.id) return;
          const newCode = generateSquadCode();
          squads.delete(sq.code);
          sq.code = newCode;
          squads.set(newCode, sq);
          for (const msid of sq.members) {
            const ms = sessions.get(msid);
            if (ms) ms.squadCode = newCode;
          }
          broadcastSquadSync(sq);
          sendJson(ws, { type: "toast", text: "Squad code regenerated! Old code is now invalid.", color: "#38bdf8" });
          return;
        }

        if (msg.type === "squad_kick") {
          const sq = getSessionSquad(s);
          const targetId = String(msg.targetId || "");
          if (!sq || sq.leaderSid !== s.id || targetId === s.id) return;
          const targetSession = sessions.get(targetId);
          if (targetSession && sq.members.includes(targetId)) {
            removeSessionFromSquad(targetSession, "You were removed from the squad by the Squad Leader.");
            sendJson(ws, { type: "toast", text: `Removed ${targetSession.acc.name} from squad.`, color: "#facc15" });
          }
          return;
        }

        // --- PLAYER REDEEM CODE (1 USE PER ACCOUNT PER CODE • DUPLICATE AIRCRAFT -> SILVER!) ---
        if (msg.type === "redeem_code") {
          const codeKey = String(msg.code || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
          if (!codeKey) {
            sendJson(ws, { type: "redeem_result", ok: false, message: "Enter a valid redeem code." });
            return;
          }
          const entry = redeemCodes.get(codeKey);
          if (!entry) {
            sendJson(ws, { type: "redeem_result", ok: false, message: "Invalid or non-existent redeem code." });
            return;
          }
          if (entry.expiresAt > 0 && now >= entry.expiresAt) {
            sendJson(ws, { type: "redeem_result", ok: false, message: "This redeem code has expired." });
            return;
          }
          if (entry.maxUses > 0 && (entry.usedCount || 0) >= entry.maxUses) {
            sendJson(ws, { type: "redeem_result", ok: false, message: "This redeem code has reached its maximum uses." });
            return;
          }
          if (!Array.isArray(prof.redeemedCodes)) prof.redeemedCodes = [];
          if (prof.redeemedCodes.includes(codeKey)) {
            sendJson(ws, { type: "redeem_result", ok: false, message: "You have already redeemed this code on your account!" });
            return;
          }

          const rewardsDesc = [];

          if ((entry.silver || 0) > 0) {
            prof.credits = (prof.credits || 0) + entry.silver;
            rewardsDesc.push(`+${entry.silver.toLocaleString()} Silver`);
          }

          if ((entry.xp || 0) > 0) {
            const curPlane = AIRCRAFT[prof.selectedPlane] || AIRCRAFT.sopwith_camel;
            const nation = (entry.xpNation && entry.xpNation !== "active") ? entry.xpNation : curPlane.nation;
            if (isDev) {
              rewardsDesc.push(`+${entry.xp.toLocaleString()} XP (DEV already unlocked all)`);
            } else {
              let remainingXp = entry.xp;
              let appliedTotal = 0;
              const completedNames = [];
              let guard = 0;
              while (remainingXp > 0 && guard++ < 12) {
                let tgtId = prof.researchTargets[nation] || null;
                if (!tgtId || !canResearchAircraft(prof, AIRCRAFT[tgtId])) {
                  tgtId = findAutoResearchTarget(prof, nation, curPlane.roleClass);
                  if (tgtId) prof.researchTargets[nation] = tgtId;
                }
                if (!tgtId || !AIRCRAFT[tgtId]) break;
                const tDef = AIRCRAFT[tgtId];
                const cur = prof.researchXp[tgtId] || 0;
                const need = Math.max(0, tDef.xpCost - cur);
                const add = Math.min(remainingXp, need);
                prof.researchXp[tgtId] = cur + add;
                remainingXp -= add;
                appliedTotal += add;
                if (prof.researchXp[tgtId] >= tDef.xpCost && !prof.researched.includes(tgtId)) {
                  prof.researched.push(tgtId);
                  completedNames.push(tDef.name);
                  const nextAuto = findAutoResearchTarget(prof, nation, tDef.roleClass);
                  if (nextAuto) prof.researchTargets[nation] = nextAuto;
                  else delete prof.researchTargets[nation];
                } else {
                  break;
                }
              }
              if (appliedTotal > 0) {
                const doneTxt = completedNames.length ? ` (Unlocked research: ${completedNames.join(", ")})` : "";
                rewardsDesc.push(`+${appliedTotal.toLocaleString()} ${nation.toUpperCase()} Research XP${doneTxt}`);
              } else {
                const fallbackSilver = Math.round(entry.xp * 0.5);
                prof.credits = (prof.credits || 0) + fallbackSilver;
                rewardsDesc.push(`All ${nation.toUpperCase()} planes researched -> +${fallbackSilver.toLocaleString()} Silver`);
              }
            }
          }

          if (entry.aircraftId && AIRCRAFT[entry.aircraftId]) {
            const acDef = AIRCRAFT[entry.aircraftId];
            if (prof.unlocked.includes(acDef.id)) {
              const compSilver = getDuplicateAircraftSilver(acDef);
              prof.credits = (prof.credits || 0) + compSilver;
              rewardsDesc.push(`Already owned ${acDef.name} -> +${compSilver.toLocaleString()} Silver`);
            } else {
              prof.unlocked.push(acDef.id);
              if (!prof.researched.includes(acDef.id)) prof.researched.push(acDef.id);
              rewardsDesc.push(`✈ Aircraft: ${acDef.name}`);
            }
          }

          if (entry.skinKey && entry.skinKey.includes("|")) {
            const [sAcId, sSkinId] = entry.skinKey.split("|");
            const skinObj = (AIRCRAFT_SKINS[sAcId] || []).find((sk) => sk.id === sSkinId);
            if (skinObj) {
              if (!Array.isArray(prof.ownedSkins[sAcId])) prof.ownedSkins[sAcId] = [];
              if (prof.ownedSkins[sAcId].includes(sSkinId)) {
                prof.credits = (prof.credits || 0) + (skinObj.price || 1500);
                rewardsDesc.push(`Already owned skin "${skinObj.name}" -> +${(skinObj.price || 1500).toLocaleString()} Silver`);
              } else {
                prof.ownedSkins[sAcId].push(sSkinId);
                rewardsDesc.push(`🎨 Skin: ${skinObj.name} (${AIRCRAFT[sAcId]?.name || sAcId})`);
              }
            }
          }

          prof.redeemedCodes.push(codeKey);
          entry.usedCount = (entry.usedCount || 0) + 1;
          markDirty();
          saveAllToDb();

          const summaryText = rewardsDesc.length ? rewardsDesc.join(" • ") : "Code redeemed!";
          sendJson(ws, { type: "redeem_result", ok: true, message: `Redeemed ${codeKey}: ${summaryText}` });
          sendJson(ws, { type: "toast", text: `🎁 ${codeKey}: ${summaryText}`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // --- DEV-ONLY ADMIN PANEL HANDLERS ---
        if (msg.type === "admin_get_state") {
          if (!isDev) return;
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_ban_account") {
          if (!isDev) return;
          const targetName = sanitizeText(msg.targetName, 18);
          const targetKey = targetName.toLowerCase();
          if (!targetKey) {
            sendJson(ws, { type: "toast", text: "Enter a pilot callsign to ban.", color: "#f87171" });
            return;
          }
          if (isDevAccountName(targetKey)) {
            sendJson(ws, { type: "toast", text: "Cannot ban the DEV account!", color: "#f87171" });
            return;
          }

          const durationMin = Math.max(0, Math.floor(Number(msg.durationMin) || 0));
          const reason = sanitizeText(msg.reason || "Rule violation", 80) || "Rule violation";
          const expiresAt = durationMin > 0 ? now + durationMin * 60000 : 0;

          accountBans.set(targetKey, { nameLower: targetKey, reason, createdAt: now, expiresAt });

          let foundIp = accounts.get(targetKey)?.lastIp || null;
          for (const sess of Array.from(sessions.values())) {
            if (sess.acc.nameLower === targetKey) {
              if (sess.ip && sess.ip !== "unknown") foundIp = sess.ip;
              kickSessionForBan(
                sess,
                `ACCOUNT BANNED (${formatBanRemaining(expiresAt, now)}). Reason: ${reason}`
              );
            }
          }

          if (msg.alsoBanIp && foundIp && foundIp !== "unknown" && foundIp !== s.ip) {
            ipBans.set(foundIp, { ip: foundIp, reason: `[Acc: ${targetName}] ${reason}`, createdAt: now, expiresAt });
            for (const sess of Array.from(sessions.values())) {
              if (!isDevAccountName(sess.acc.nameLower) && sess.ip === foundIp) {
                kickSessionForBan(
                  sess,
                  `IP BANNED (${formatBanRemaining(expiresAt, now)}). Reason: ${reason}`
                );
              }
            }
          }

          markDirty();
          saveAllToDb();
          sendJson(ws, {
            type: "toast",
            text: `Banned account "${targetName}" (${formatBanRemaining(expiresAt, now)})${msg.alsoBanIp && foundIp ? ` + IP ${foundIp}` : ""}.`,
            color: "#f97316"
          });
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_unban_account") {
          if (!isDev) return;
          const key = String(msg.targetName || "").trim().toLowerCase();
          if (accountBans.delete(key)) {
            markDirty();
            saveAllToDb();
            sendJson(ws, { type: "toast", text: `Unbanned account "${key}".`, color: "#4ade80" });
          }
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_ban_ip") {
          if (!isDev) return;
          let cleanIp = String(msg.ip || "").trim().slice(0, 64);
          if (cleanIp.startsWith("::ffff:")) cleanIp = cleanIp.slice(7);
          if (!cleanIp || cleanIp === "unknown") {
            sendJson(ws, { type: "toast", text: "Enter a valid IP address to ban.", color: "#f87171" });
            return;
          }
          if (cleanIp === s.ip) {
            sendJson(ws, { type: "toast", text: "Blocked: You cannot IP-ban your own current DEV IP!", color: "#ef4444" });
            return;
          }

          const durationMin = Math.max(0, Math.floor(Number(msg.durationMin) || 0));
          const reason = sanitizeText(msg.reason || "IP violation", 80) || "IP violation";
          const expiresAt = durationMin > 0 ? now + durationMin * 60000 : 0;

          ipBans.set(cleanIp, { ip: cleanIp, reason, createdAt: now, expiresAt });

          for (const sess of Array.from(sessions.values())) {
            if (!isDevAccountName(sess.acc.nameLower) && sess.ip === cleanIp) {
              kickSessionForBan(
                sess,
                `IP BANNED (${formatBanRemaining(expiresAt, now)}). Reason: ${reason}`
              );
            }
          }

          markDirty();
          saveAllToDb();
          sendJson(ws, {
            type: "toast",
            text: `Banned IP ${cleanIp} (${formatBanRemaining(expiresAt, now)}).`,
            color: "#f97316"
          });
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_unban_ip") {
          if (!isDev) return;
          const cleanIp = String(msg.ip || "").trim();
          if (ipBans.delete(cleanIp)) {
            markDirty();
            saveAllToDb();
            sendJson(ws, { type: "toast", text: `Unbanned IP ${cleanIp}.`, color: "#4ade80" });
          }
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_create_code") {
          if (!isDev) return;
          const codeKey = String(msg.code || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
          if (codeKey.length < 3) {
            sendJson(ws, { type: "toast", text: "Code must be 3–24 chars (A-Z, 0-9, -, _).", color: "#f87171" });
            return;
          }

          const silver = Math.max(0, Math.min(10000000, Math.floor(Number(msg.silver) || 0)));
          const xp     = Math.max(0, Math.min(2000000,  Math.floor(Number(msg.xp) || 0)));
          const xpNation = String(msg.xpNation || "active");
          const aircraftId = (msg.aircraftId && AIRCRAFT[msg.aircraftId]) ? msg.aircraftId : null;
          let skinKey = null;
          if (msg.skinKey && String(msg.skinKey).includes("|")) {
            const [sAcId, sSkinId] = String(msg.skinKey).split("|");
            if ((AIRCRAFT_SKINS[sAcId] || []).some((sk) => sk.id === sSkinId)) {
              skinKey = `${sAcId}|${sSkinId}`;
            }
          }

          if (silver <= 0 && xp <= 0 && !aircraftId && !skinKey) {
            sendJson(ws, { type: "toast", text: "Set at least one reward (Silver, XP, Aircraft, or Skin).", color: "#f87171" });
            return;
          }

          const durationMin = Math.max(0, Math.floor(Number(msg.durationMin) || 0));
          const maxUses = Math.max(0, Math.floor(Number(msg.maxUses) || 0));
          const expiresAt = durationMin > 0 ? now + durationMin * 60000 : 0;

          redeemCodes.set(codeKey, {
            code: codeKey,
            silver,
            xp,
            xpNation,
            aircraftId,
            skinKey,
            maxUses,
            usedCount: 0,
            createdAt: now,
            expiresAt
          });

          markDirty();
          saveAllToDb();
          sendJson(ws, {
            type: "toast",
            text: `Created Redeem Code "${codeKey}" (${expiresAt ? formatBanRemaining(expiresAt, now) : "PERMANENT"})!`,
            color: "#4ade80"
          });
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        if (msg.type === "admin_delete_code") {
          if (!isDev) return;
          const codeKey = String(msg.code || "").toUpperCase().trim();
          if (redeemCodes.delete(codeKey)) {
            markDirty();
            saveAllToDb();
            sendJson(ws, { type: "toast", text: `Deleted Redeem Code "${codeKey}".`, color: "#facc15" });
          }
          sendJson(ws, buildAdminStatePayload(now));
          return;
        }

        // --- SELECT OWNED AIRCRAFT IN HANGAR ---
        if (msg.type === "select_plane") {
          const acId = String(msg.aircraftId || "");
          if (!AIRCRAFT[acId] || (!isDev && !prof.unlocked.includes(acId))) return;
          if (s.matchId || isSessionInQueue(s.id)) return;
          prof.selectedPlane = acId;
          markDirty();
          sendProfileSync(s);
          return;
        }

        // --- BUY & EQUIP MISSILES (WORKS IN HANGAR & PRE-MATCH BRIEFING!) ---
        if (msg.type === "buy_missile") {
          const acId = String(msg.aircraftId || "");
          const mslId = String(msg.missileId || "");
          const acDef = AIRCRAFT[acId];
          const mDef = MISSILE_TYPES[mslId];
          if (!acDef || !mDef || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;

          const irPool = acDef.irPool || [];
          const radPool = acDef.radPool || [];
          const allowed = [...irPool, ...radPool];
          if (!allowed.includes(mslId)) return;

          if (!Array.isArray(prof.ownedMissiles[acId])) prof.ownedMissiles[acId] = [];
          const isStarterSlot = mslId === irPool[0] || mslId === radPool[0];
          const alreadyOwned = isDev || mDef.price === 0 || isStarterSlot || prof.ownedMissiles[acId].includes(mslId);
          if (!alreadyOwned) {
            const it = findItem(acDef, mDef.guidance === "radar" ? "radar" : "ir", mslId);
            if (!isItemUnlocked(prof, acDef, it)) {
              sendJson(ws, { type: "toast", text: `${mDef.name} is locked — direct XP to it in the Payload window and fly ${acDef.name}.`, color: "#facc15" });
              return;
            }
            if ((prof.credits || 0) < mDef.price) {
              sendJson(ws, { type: "toast", text: `Need ${mDef.price} Silver to unlock ${mDef.name}.`, color: "#f87171" });
              return;
            }
            prof.credits -= mDef.price;
            prof.ownedMissiles[acId].push(mslId);
          }

          if (!prof.equippedLoadout[acId]) prof.equippedLoadout[acId] = {};
          prof.equippedLoadout[acId][mDef.guidance] = mslId;
          delete prof.equippedLoadout[acId][mDef.guidance === "radar" ? "radN" : "irN"];
          markDirty();
          sendJson(ws, { type: "toast", text: `Equipped ${mDef.name} on ${acDef.name}!`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "equip_missile") {
          const acId = String(msg.aircraftId || "");
          const mslId = String(msg.missileId || "");
          const acDef = AIRCRAFT[acId];
          const mDef = MISSILE_TYPES[mslId];
          if (!acDef || !mDef || !canEditLoadoutNow(s)) return;
          const irPool = acDef.irPool || [];
          const radPool = acDef.radPool || [];
          const allowed = [...irPool, ...radPool];
          if (!allowed.includes(mslId)) return;

          const owned = prof.ownedMissiles[acId] || [];
          const isStarterSlot = mslId === irPool[0] || mslId === radPool[0];
          if (!isDev && mDef.price > 0 && !isStarterSlot && !owned.includes(mslId)) return;

          if (!prof.equippedLoadout[acId]) prof.equippedLoadout[acId] = {};
          prof.equippedLoadout[acId][mDef.guidance] = mslId;
          delete prof.equippedLoadout[acId][mDef.guidance === "radar" ? "radN" : "irN"];
          markDirty();
          sendProfileSync(s);
          return;
        }

        // --- BUY & EQUIP REAL-WORLD BOMBS (WORKS IN HANGAR & PRE-MATCH BRIEFING!) ---
        if (msg.type === "buy_bomb") {
          const acId = String(msg.aircraftId || "");
          const bombId = String(msg.bombId || "");
          const acDef = AIRCRAFT[acId];
          const bDef = BOMB_TYPES[bombId];
          if (!acDef || !bDef || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;

          const bPool = acDef.bombPool || [];
          if (!bPool.includes(bombId)) return;

          if (!Array.isArray(prof.ownedBombs[acId])) prof.ownedBombs[acId] = [];
          const isStarterBomb = bombId === bPool[0] || bDef.price === 0;
          const alreadyOwned = isDev || isStarterBomb || prof.ownedBombs[acId].includes(bombId);
          if (!alreadyOwned) {
            if (!isItemUnlocked(prof, acDef, findItem(acDef, "bomb", bombId))) {
              sendJson(ws, { type: "toast", text: `${bDef.name} is locked — direct XP to it in the Payload window and fly ${acDef.name}.`, color: "#facc15" });
              return;
            }
            if ((prof.credits || 0) < bDef.price) {
              sendJson(ws, { type: "toast", text: `Need ${bDef.price} Silver to unlock ${bDef.name}.`, color: "#f87171" });
              return;
            }
            prof.credits -= bDef.price;
            prof.ownedBombs[acId].push(bombId);
          }

          if (!prof.equippedLoadout[acId]) prof.equippedLoadout[acId] = {};
          prof.equippedLoadout[acId].bomb = bombId; delete prof.equippedLoadout[acId].bombN;
          markDirty();
          sendJson(ws, { type: "toast", text: `Equipped ${bDef.name} payload on ${acDef.name}!`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "equip_bomb") {
          const acId = String(msg.aircraftId || "");
          const bombId = String(msg.bombId || "none");
          const acDef = AIRCRAFT[acId];
          if (!acDef || !canEditLoadoutNow(s)) return;

          if (bombId === "none") {
            if (!acDef.allowCleanBombs) return;
            if (!prof.equippedLoadout[acId]) prof.equippedLoadout[acId] = {};
            prof.equippedLoadout[acId].bomb = "none"; delete prof.equippedLoadout[acId].bombN;
            markDirty();
            sendProfileSync(s);
            return;
          }

          const bDef = BOMB_TYPES[bombId];
          const bPool = acDef.bombPool || [];
          if (!bDef || !bPool.includes(bombId)) return;
          const owned = prof.ownedBombs[acId] || [];
          const isStarterBomb = bombId === bPool[0] || bDef.price === 0;
          if (!isDev && !isStarterBomb && !owned.includes(bombId)) return;

          if (!prof.equippedLoadout[acId]) prof.equippedLoadout[acId] = {};
          prof.equippedLoadout[acId].bomb = bombId; delete prof.equippedLoadout[acId].bombN;
          markDirty();
          sendProfileSync(s);
          return;
        }

        // ==================== PAYLOAD SYSTEM (XP-unlocked items, silver purchase, custom loadouts) ====================
        // Direct match XP to one locked item of an aircraft (that aircraft must be flown to earn it).
        if (msg.type === "set_item_target") {
          const acId = String(msg.aircraftId || "");
          const acDef = AIRCRAFT[acId];
          if (!acDef || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;
          if (!prof.itemTargets || typeof prof.itemTargets !== "object") prof.itemTargets = {};
          if (msg.itemKey === null || msg.itemKey === "" || msg.itemKey === undefined) {
            delete prof.itemTargets[acId];
            markDirty(); sendProfileSync(s); return;
          }
          const key = String(msg.itemKey);
          const item = listPayloadItems(acDef).find((it) => it.key === key);
          if (!item || item.isDefault) return;
          if (isItemUnlocked(prof, acDef, item)) {
            sendJson(ws, { type: "toast", text: `${item.name} is already unlocked.`, color: "#facc15" });
            return;
          }
          prof.itemTargets[acId] = key;
          markDirty();
          sendJson(ws, { type: "toast", text: `${Math.round(ITEM_XP_SHARE * 100)}% of your XP on ${acDef.name} now goes to ${item.name}.`, color: "#38bdf8" });
          sendProfileSync(s);
          return;
        }

        // Buy an item that is already unlocked with XP (silver). Does not equip it.
        if (msg.type === "buy_item") {
          const acId = String(msg.aircraftId || "");
          const acDef = AIRCRAFT[acId];
          if (!acDef || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;
          const item = listPayloadItems(acDef).find((it) => it.key === String(msg.itemKey || ""));
          if (!item || item.isDefault) return;
          if (isItemOwned(prof, acDef, item)) return;
          if (!isItemUnlocked(prof, acDef, item)) {
            sendJson(ws, { type: "toast", text: `${item.name} is still locked — earn ${item.xpCost} XP for it first.`, color: "#facc15" });
            return;
          }
          if ((prof.credits || 0) < item.price) {
            sendJson(ws, { type: "toast", text: `Need ${item.price} Silver to buy ${item.name}.`, color: "#f87171" });
            return;
          }
          prof.credits -= item.price;
          if (item.kind === "bomb") { (prof.ownedBombs[acId] = prof.ownedBombs[acId] || []).push(item.id); }
          else if (item.kind === "gun") { if (!prof.ownedGuns) prof.ownedGuns = {}; (prof.ownedGuns[acId] = prof.ownedGuns[acId] || []).push(item.id); }
          else { (prof.ownedMissiles[acId] = prof.ownedMissiles[acId] || []).push(item.id); }
          markDirty();
          sendJson(ws, { type: "toast", text: `Bought ${item.name} for ${acDef.name}.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // Save a (preset or custom) loadout for an aircraft. Validated against ownership + hardpoints + weight.
        // Personal loadout slots (up to MAX_SAVED_PAYLOADS per aircraft): the layout is stored as normalised; ownership is checked when it is equipped.
        if (msg.type === "save_payload") {
          const acId = String(msg.aircraftId || "");
          const acDef = AIRCRAFT[acId];
          if (!acDef) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;
          const slot = Math.floor(Number(msg.slot));
          const list = Array.isArray(prof.savedPayloads[acId]) ? prof.savedPayloads[acId] : (prof.savedPayloads[acId] = []);
          if (!(slot >= 0 && slot < MAX_SAVED_PAYLOADS) || slot > list.length) return;
          const rq = msg.loadout && typeof msg.loadout === "object" ? msg.loadout : {};
          const lo = normalizeLoadout(acDef, {
            bomb: String(rq.bomb || "none"), bombN: Number(rq.bombN), ir: rq.ir ? String(rq.ir) : null, irN: Number(rq.irN),
            radar: rq.radar ? String(rq.radar) : null, radN: Number(rq.radN), gun: String(rq.gun || "stock"),
            st: typeof rq.st === "string" ? rq.st.slice(0, 40) : undefined
          }).loadout;
          let name = String(msg.name || "").replace(/[^\p{L}\p{N} ._+\-]/gu, "").trim().slice(0, 18);
          if (!name) name = `Loadout ${slot + 1}`;
          list[slot] = { name, loadout: lo };
          markDirty();
          sendJson(ws, { type: "toast", text: `Saved "${name}" in slot ${slot + 1}.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }
        if (msg.type === "delete_payload") {
          const acId = String(msg.aircraftId || "");
          const list = prof.savedPayloads?.[acId];
          const slot = Math.floor(Number(msg.slot));
          if (!Array.isArray(list) || !(slot >= 0 && slot < list.length)) return;
          list.splice(slot, 1);
          markDirty();
          sendProfileSync(s);
          return;
        }

        if (msg.type === "set_payload") {
          const acId = String(msg.aircraftId || "");
          const acDef = AIRCRAFT[acId];
          if (!acDef || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;
          const rq = msg.loadout && typeof msg.loadout === "object" ? msg.loadout : {};
          const norm = normalizeLoadout(acDef, {
            bomb: String(rq.bomb || "none"), bombN: Number(rq.bombN),
            ir: rq.ir ? String(rq.ir) : null, irN: Number(rq.irN),
            radar: rq.radar ? String(rq.radar) : null, radN: Number(rq.radN),
            gun: String(rq.gun || "stock"),
            st: typeof rq.st === "string" ? rq.st.slice(0, 40) : undefined
          }).loadout;
          const missing = [];
          const chk = (kind, id, n) => {
            if (!id || id === "none" || id === "stock" || n === 0) return;
            const it = findItem(acDef, kind, id);
            if (!it || !isItemOwned(prof, acDef, it)) missing.push(it ? it.name : id);
          };
          chk("bomb", norm.bomb, norm.bombN); chk("ir", norm.ir, norm.irN); chk("radar", norm.radar, norm.radN); chk("gun", norm.gun, 1);
          if (missing.length > 0) {
            sendJson(ws, { type: "toast", text: `You don't own: ${missing.join(", ")}.`, color: "#f87171" });
            sendProfileSync(s);
            return;
          }
          prof.equippedLoadout[acId] = Object.assign(prof.equippedLoadout[acId] || {}, {
            bomb: norm.bomb, bombN: norm.bombN, ir: norm.ir, irN: norm.irN, radar: norm.radar, radN: norm.radN, gun: norm.gun, st: norm.st
          });
          markDirty();
          sendJson(ws, { type: "toast", text: `Payload saved for ${acDef.name}.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // --- BUY & EQUIP ICONIC SILVER SKINS (WORKS IN HANGAR & PRE-MATCH BRIEFING!) ---
        if (msg.type === "buy_skin") {
          const acId = String(msg.aircraftId || "");
          const skinId = String(msg.skinId || "");
          const acDef = AIRCRAFT[acId];
          const skinObj = (AIRCRAFT_SKINS[acId] || []).find((sk) => sk.id === skinId);
          if (!acDef || !skinObj || !canEditLoadoutNow(s)) return;
          if (!isDev && !prof.unlocked.includes(acId)) return;

          if (!Array.isArray(prof.ownedSkins[acId])) prof.ownedSkins[acId] = [];
          if (!isDev && !prof.ownedSkins[acId].includes(skinId)) {
            if ((prof.credits || 0) < skinObj.price) {
              sendJson(ws, { type: "toast", text: `Need ${skinObj.price} Silver for "${skinObj.name}" skin.`, color: "#f87171" });
              return;
            }
            prof.credits -= skinObj.price;
            prof.ownedSkins[acId].push(skinId);
          }

          prof.equippedSkins[acId] = skinId;
          markDirty();
          sendJson(ws, { type: "toast", text: `Unlocked & applied "${skinObj.name}" camouflage!`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "equip_skin") {
          const acId = String(msg.aircraftId || "");
          const skinId = String(msg.skinId || "default");
          if (!AIRCRAFT[acId] || !canEditLoadoutNow(s)) return;
          if (skinId === "default") {
            prof.equippedSkins[acId] = "default";
            markDirty();
            sendProfileSync(s);
            return;
          }
          const skinObj = (AIRCRAFT_SKINS[acId] || []).find((sk) => sk.id === skinId);
          const owned = prof.ownedSkins[acId] || [];
          if (skinObj && (isDev || owned.includes(skinId))) {
            prof.equippedSkins[acId] = skinId;
            markDirty();
            sendProfileSync(s);
          }
          return;
        }

        if (msg.type === "set_research") {
          const acId = String(msg.aircraftId || "");
          const def = AIRCRAFT[acId];
          if (!def || s.matchId || isDev) return;
          if (def.premium) {
            sendJson(ws, { type: "toast", text: `${def.name} is a Premium aircraft (real-money store coming soon!).`, color: "#f59e0b" });
            return;
          }
          if (!canResearchAircraft(prof, def)) {
            if (def.prevId && !prof.unlocked.includes(def.prevId)) {
              const prevName = AIRCRAFT[def.prevId]?.name || "previous aircraft";
              sendJson(ws, { type: "toast", text: `You must purchase ${prevName} before researching ${def.name}.`, color: "#f87171" });
            }
            return;
          }
          prof.researchTargets[def.nation] = def.id;
          markDirty();
          sendJson(ws, { type: "toast", text: `Now researching ${def.name} (${def.nation.toUpperCase()} — ${def.xpCost} XP).`, color: "#38bdf8" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "buy_plane") {
          const acId = String(msg.aircraftId || "");
          const def = AIRCRAFT[acId];
          if (!def || prof.unlocked.includes(acId) || s.matchId || isSessionInQueue(s.id)) return;
          if (def.premium && !isDev) {
            sendJson(ws, { type: "toast", text: `${def.name} ($${def.realPriceUsd.toFixed(2)}) — Premium store coming in a future update!`, color: "#f59e0b" });
            return;
          }
          if (!prof.researched.includes(acId)) {
            sendJson(ws, { type: "toast", text: `Complete research for ${def.name} (${prof.researchXp[acId] || 0}/${def.xpCost} XP) first!`, color: "#facc15" });
            return;
          }
          if (def.prevId && !prof.unlocked.includes(def.prevId)) {
            sendJson(ws, { type: "toast", text: `Buy ${AIRCRAFT[def.prevId]?.name || "the previous aircraft"} first!`, color: "#f87171" });
            return;
          }
          if ((prof.credits || 0) < def.price) {
            sendJson(ws, { type: "toast", text: `Need ${def.price} Silver to purchase ${def.name}.`, color: "#fb7185" });
            return;
          }
          prof.credits -= def.price;
          prof.unlocked.push(acId);
          prof.selectedPlane = acId;
          const nextId = findAutoResearchTarget(prof, def.nation, def.roleClass);
          if (nextId && !prof.researchTargets[def.nation]) prof.researchTargets[def.nation] = nextId;
          markDirty();
          sendJson(ws, { type: "toast", text: `Purchased ${def.name}! Ready in your Hangar.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "repair_plane") {
          const acId = String(msg.aircraftId || "");
          const def = AIRCRAFT[acId];
          const bill = prof.broken?.[acId] || 0;
          if (!def || bill <= 0 || s.matchId) return;
          if ((prof.credits || 0) < bill) {
            sendJson(ws, { type: "toast", text: `Need ${bill} Silver to repair ${def.name}. Fly a free starter to earn Silver!`, color: "#f87171" });
            return;
          }
          prof.credits -= bill;
          delete prof.broken[acId];
          markDirty();
          sendJson(ws, { type: "toast", text: `${def.name} fully repaired (-${bill} Silver)! Ready for combat.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "premium_info") {
          const def = AIRCRAFT[String(msg.aircraftId || "")];
          if (def && def.premium) {
            sendJson(ws, {
              type: "toast",
              text: `★ ${def.name} ($${def.realPriceUsd.toFixed(2)} • ${def.xpMult}x XP & ${def.silverMult}x Silver) — Premium Shop coming soon!`,
              color: "#f59e0b"
            });
          }
          return;
        }

        if (msg.type === "queue_join") {
          if (s.matchId || isSessionInQueue(s.id)) return;
          const sq = getSessionSquad(s);
          if (sq && sq.leaderSid !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the Squad Leader can start matchmaking!", color: "#facc15" });
            return;
          }

          const groupSids = sq ? sq.members.filter((msid) => sessions.has(msid)) : [s.id];
          let maxTier = 1;
          for (const msid of groupSids) {
            const ms = sessions.get(msid);
            if (!ms || ms.matchId || isSessionInQueue(msid) || navalBusy(ms)) {
              sendJson(ws, { type: "toast", text: "A squad member is still in battle!", color: "#f87171" });
              return;
            }
            const mAc = AIRCRAFT[ms.acc.profile.selectedPlane] || AIRCRAFT.sopwith_camel;
            const mDev = isDevAccountName(ms.acc.nameLower);
            const bill = mDev ? 0 : (ms.acc.profile.broken?.[mAc.id] || 0);
            if (bill > 0) {
              sendJson(ws, { type: "toast", text: `${ms.acc.name}'s ${mAc.name} is BROKEN! Repair or swap aircraft first.`, color: "#ef4444" });
              return;
            }
            if ((mAc.tier || 1) > maxTier) maxTier = mAc.tier || 1;
          }

          const reqMap = typeof msg.mapId === "string" && MAPS[msg.mapId] ? msg.mapId : "random";
          const reqWx = typeof msg.weather === "string" && WEATHER[msg.weather] ? msg.weather : "random";
          queue.push({ id: `q_${s.id}_${now}`, sids: groupSids, leaderSid: s.id, tier: maxTier, mapId: reqMap, weather: reqWx, joinedAt: now });
          for (const msid of groupSids) {
            const ms = sessions.get(msid);
            if (ms) sendProfileSync(ms);
          }
          broadcastQueueStatus(now);
          return;
        }

        if (msg.type === "queue_leave") {
          const sq = getSessionSquad(s);
          if (sq && sq.leaderSid !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the Squad Leader can cancel the squad queue.", color: "#facc15" });
            return;
          }
          removeFromQueue(s.id);
          return;
        }

        if (msg.type === "start_bot_mode") {
          if (s.matchId) return;
          const sq = getSessionSquad(s);
          if (sq && sq.leaderSid !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the Squad Leader can launch a Squad vs Bots sortie!", color: "#facc15" });
            return;
          }

          const groupSids = sq ? sq.members.filter((msid) => sessions.has(msid)) : [s.id];
          let maxTier = 1;
          for (const msid of groupSids) {
            const ms = sessions.get(msid);
            if (!ms || ms.matchId || navalBusy(ms)) {
              sendJson(ws, { type: "toast", text: "A squad member is still in battle!", color: "#f87171" });
              return;
            }
            const mAc = AIRCRAFT[ms.acc.profile.selectedPlane] || AIRCRAFT.sopwith_camel;
            const mDev = isDevAccountName(ms.acc.nameLower);
            const bill = mDev ? 0 : (ms.acc.profile.broken?.[mAc.id] || 0);
            if (bill > 0) {
              sendJson(ws, { type: "toast", text: `${ms.acc.name}'s ${mAc.name} is BROKEN! Repair or swap aircraft first.`, color: "#ef4444" });
              return;
            }
            if ((mAc.tier || 1) > maxTier) maxTier = mAc.tier || 1;
          }

          removeFromQueue(s.id);
          const reqMap = typeof msg.mapId === "string" && MAPS[msg.mapId] ? msg.mapId : "random";
          const reqWx = typeof msg.weather === "string" && WEATHER[msg.weather] ? msg.weather : "random";
          const reqTime = typeof msg.time === "string" ? msg.time : "random";            // validated by resolveTimeOfDay
          createMatch([groupSids], maxTier, true, now, reqMap, reqWx, reqTime);
          return;
        }

        if (msg.type === "eject_pilot") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          destroyPlane(match, plane, "Pilot bailed out (Ejected)!", null, now, true);
          notifyPilot(plane, "Ejected safely! Respawning fresh aircraft...", "#38bdf8");
          return;
        }

        if (msg.type === "toggle_gear") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          if ((plane.glocTimer || 0) > 0) return;
          if (!plane.gearRetractable) {
            notifyPilot(plane, "This aircraft has fixed landing gear.", "#94a3b8");
            return;
          }
          if (plane.gearBroken) {
            notifyPilot(plane, "Landing gear damaged! Stop 10s on your runway to repair.", "#f87171");
            return;
          }
          if (plane.onGround) {
            notifyPilot(plane, "Cannot retract landing gear while on the ground!", "#facc15");
            return;
          }
          plane.gearDown = !plane.gearDown;
          notifyPilot(
            plane,
            plane.gearDown ? "Landing Gear LOWERED [G] (Extra drag in flight)" : "Landing Gear RETRACTED [G]",
            plane.gearDown ? "#4ade80" : "#38bdf8"
          );
          return;
        }

        if (msg.type === "toggle_airbrake") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          if ((plane.glocTimer || 0) > 0) return;
          const adef = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
          if (!hasAirbrake(adef)) {
            notifyPilot(plane, "This aircraft has no air brakes.", "#94a3b8");
            return;
          }
          plane.abOn = !plane.abOn;
          notifyPilot(plane, plane.abOn ? "AIR BRAKES OUT" : "Air brakes retracted", plane.abOn ? "#facc15" : "#38bdf8");
          return;
        }

        if (msg.type === "cycle_flaps") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive || plane.waitingDeploy) return;
          if ((plane.glocTimer || 0) > 0) return;
          const fdef = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
          if (!hasFlaps(fdef)) {
            notifyPilot(plane, "This aircraft has no flaps.", "#94a3b8");
            return;
          }
          if (plane.flapBrokenL && plane.flapBrokenR) {
            notifyPilot(plane, "Both flaps are gone! Stop 10s on your runway to repair.", "#f87171");
            return;
          }
          plane.flapStage = nextFlapStage(fdef, plane.flapStage || 0, Boolean(plane.gearDown), { retractable: plane.gearRetractable !== false, onGround: Boolean(plane.onGround), speed: Math.hypot(plane.vx || 0, plane.vy || 0, plane.vz || 0) });
          const nm = plane.flapStage === FLAP_UP ? "UP" : plane.flapStage === FLAP_LAND ? "TAKEOFF / LANDING" : "COMBAT";
          const lim = flapSpeedLimit(fdef, plane.flapStage);
          const brokenSide = plane.flapBrokenL ? "LEFT" : plane.flapBrokenR ? "RIGHT" : null;
          notifyPilot(
            plane,
            `Flaps ${nm}${plane.flapStage ? ` (max ${Math.round(lim * 3.6)} km/h)` : ""}${brokenSide && plane.flapStage ? ` — ${brokenSide} FLAP BROKEN, expect a roll!` : ""}`,
            plane.flapStage === FLAP_UP ? "#38bdf8" : brokenSide ? "#f87171" : "#4ade80"
          );
          return;
        }

        if (msg.type === "leave_match") {
          convertPlayerToBotInMatch(s, true);
          sendJson(ws, { type: "returned_hangar" });
          sendProfileSync(s);
          return;
        }
      } catch (err) {
        console.error(`[HEAVY AIR] ws message CRASH (${msg?.type}):`, err);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._haId);
      if (s) {
        removeFromQueue(s.id);
        removeSessionFromSquad(s);
        try { naval.onClose(s); } catch (err) { /* ignore */ }
        convertPlayerToBotInMatch(s, true);
        sessions.delete(s.id);
        markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  setInterval(async () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    if (saveDirty) await saveAllToDb();
  }, 15000);
}
