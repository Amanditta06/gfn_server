// =========================================================================
// ha/clientMain.js — HEAVY AIR Client Controller (ES Module • Part 1/2)
// Props to 5th-Gen Jets (Tiers I–X) • Pre-Match Briefing (Map, Payload, Skins, READY)
// Custom Bombs (Live Weight Physics) & Missiles • Squads • Realistic Radar
// Airfield AAA Domes • Base Destruction Assists • DEV Admin & Redeem Codes
// =========================================================================

import { QUALITY_LIST, QUALITY_ID, setQualityAndReload } from "./quality.js";
import { actionForCode, codeOf, keyLabel, getBinding, codeLabel, onBindingsChange, installKeybindsUi, dockKeysButton, isKeybindsOpen, isForbiddenCode } from "./keybinds.js";
import {
  WEATHER_LIST,
  WEATHER,
  TIME_LIST,
  TIME_OF_DAY,
  HA_CONFIG,
  NATIONS,
  CLASSES,
  TIER_ROMAN,
  MAPS,
  MAP_LIST,
  getMapDef,
  getAirfieldAaRange,
  MISSILE_TYPES,
  BOMB_TYPES,
  AIRCRAFT_SKINS,
  AIRCRAFT,
  AIRCRAFT_LIST,
  getNationTreeColumns,
  resolveBombLoadoutSpec,
  calcResearchEfficiency,
  sampleSurfaceHeight,
  hasTerrainLineOfSight,
  stepFlightKinematics,
  hasFlaps,
  hasAirbrake,
  getPlaneBasis,
  nextFlapStage,
  FLAP_UP,
  FLAP_LAND,
  getSpotRangeForAircraft,
  quatNormalize,
  quatMultiply
} from "./catalog.js";
import {
  listPayloadItems, getPayloadPresets, normalizeLoadout, resolveOwnedLoadout, isItemOwned, isItemUnlocked,
  isPresetAvailable, presetMissingItems, getPayloadSpec, getGunOptions, GUN_PACKAGES, ITEM_XP_SHARE, findItem,
  getStations, mirrorOf, autoStations, missileMassKg
} from "./payload.js";
import { createNetClient, SFX, engineProfile, isStukaSiren } from "./clientNet.js";
import { createHeavyAirWorld, renderBriefingTacticalMap } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const radarCanvas = document.getElementById("radarCanvas");
const radarCtx = radarCanvas.getContext("2d");

const world = createHeavyAirWorld(canvas);
try { window.__haWorld = world; } catch (e) {}   // debugging / test hook
world.setAudioHooks({
  explosion: (x, y, z, isWater) => {
    // an explosion on our own aircraft already plays the (non-spatial) server-sent impact sound
    const c = world.getCameraPose();
    if (Math.hypot(x - c.x, y - c.y, z - c.z) < 45) return;
    SFX.playAt("explode", x, y, z, isWater ? 0.45 : 0.9);
  },
  missileLaunch: (x, y, z) => SFX.playAt("missile_launch", x, y, z, 0.9),
  rain: (level) => SFX.updateWeather(level),
  thunder: (level, delaySec) => SFX.playThunder(level, delaySec)
});

function $(id) { return document.getElementById(id); }
function showEl(id) { const el = $(id); if (el) el.classList.remove("hidden"); }
function hideEl(id) { const el = $(id); if (el) el.classList.add("hidden"); }

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

function fmtMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function quatConj(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function nlerpQuat(a, b, t) {
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  const dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  return quatNormalize({
    x: a.x + (bx - a.x) * t,
    y: a.y + (by - a.y) * t,
    z: a.z + (bz - a.z) * t,
    w: a.w + (bw - a.w) * t
  });
}

function formatTierRange(minT, maxT) {
  const a = TIER_ROMAN[minT] || String(minT);
  const b = TIER_ROMAN[maxT] || String(maxT);
  return a === b ? `TIER ${a}` : `TIER ${a}–${b}`;
}

function getNationInfo(nationId) {
  return NATIONS.find((n) => n.id === nationId) || { id: nationId, label: String(nationId || "").toUpperCase(), flag: "✈" };
}

function getClassLabel(roleClass) {
  const c = CLASSES.find((x) => x.id === roleClass);
  return c ? c.label : String(roleClass || "Fighter");
}

function getPartColor(pct) {
  if (pct <= 0) return "#ef4444";
  if (pct < 40) return "#f97316";
  if (pct < 75) return "#facc15";
  return "#4ade80";
}

function getEquippedSkinForPlane(profile, acId) {
  if (!profile || !acId) return "default";
  const req = profile.equippedSkins?.[acId];
  if (!req || req === "default") return "default";
  const skins = AIRCRAFT_SKINS[acId] || [];
  if (!skins.some((s) => s.id === req)) return "default";
  if (profile.isDev || (profile.ownedSkins?.[acId] || []).includes(req)) return req;
  return "default";
}

function getEquippedBombIdForPlane(profile, acDef) {
  if (!acDef) return "none";
  const pool = acDef.bombPool || [];
  if (pool.length === 0) return "none";
  const isDev = Boolean(profile?.isDev);
  const owned = profile?.ownedBombs?.[acDef.id] || [];
  const req = profile?.equippedLoadout?.[acDef.id]?.bomb;

  if (req === "none" && acDef.allowCleanBombs) return "none";
  if (req && pool.includes(req)) {
    const b = BOMB_TYPES[req];
    const isStarter = req === pool[0] || (b && b.price === 0);
    if (isDev || isStarter || owned.includes(req)) return req;
  }
  return acDef.defaultBombType || (acDef.allowCleanBombs ? "none" : pool[0]);
}

function addToast(text, color = "#f59e0b") {
  const feed = $("toastFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "toast-item";
  el.style.borderLeftColor = color;
  el.style.color = color;
  el.textContent = text;
  for (const o of feed.children) o.classList.add("old");
  feed.appendChild(el);
  while (feed.children.length > 2) feed.firstChild.remove();      // two lines at most: the strip never grows into the screen
  setTimeout(() => el.remove(), 3800);
}

function addKillFeed(text, borderColor = "#f59e0b") {
  const feed = $("killFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "kf-item";
  el.style.borderRightColor = borderColor;
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 4) feed.firstChild.remove();
  setTimeout(() => el.remove(), 5500);
}

// ==================== CLIENT STATE ====================
let authMode = "login";
let loggedIn = false;
let bootBlackActive = false;    // black screen from sign-in until the intro film is ready (the hangar is never flashed before the film)
let matchLoadingActive = false; // loading screen from the click on PvP / Bots until the map is built and rendered
let loadingWasQueued = false, loadingGuard = 0;
let briefCountdownEnd = 0;      // performance.now() when the shared 10 s briefing countdown ends (0 = not started yet)
let briefReadied = false;
let lockUnavailable = false;    // set when the browser refuses pointer lock: then a click fires normally instead of only capturing the mouse
function afterFrames(n, cb) { const step = () => { if (n-- <= 0) cb(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }
function endBootBlack() { bootBlackActive = false; hideEl("bootBlack"); }
function showMatchLoading(title, sub) {
  matchLoadingActive = true; loadingWasQueued = false;
  hideEl("hangarScreen"); hideEl("techTreeModal");
  $("matchLoadingTitle").textContent = title || "LOADING BATTLE...";
  $("matchLoadingSub").textContent = sub || "";
  showEl("matchLoading");
  clearTimeout(loadingGuard);
  // nothing came back (request refused, e.g. broken aircraft): give the hangar back
  loadingGuard = setTimeout(() => { if (matchLoadingActive && !inMatch && !inQueue) hideMatchLoading(true); }, 9000);
}
function hideMatchLoading(restoreHangar) {
  clearTimeout(loadingGuard);
  matchLoadingActive = false; loadingWasQueued = false;
  hideEl("matchLoading");
  if (restoreHangar && !inMatch && loggedIn) { showEl("hangarScreen"); dockSettingsButton("hangar"); renderHangar(); }
}
function tryLockPointer() {
  if (!inMatch || document.pointerLockElement === canvas) return;
  try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => { lockUnavailable = true; }); } catch (err) { lockUnavailable = true; }
}
document.addEventListener("pointerlockerror", () => { if (inMatch && !waitingDeploy) lockUnavailable = true; });
document.addEventListener("pointerlockchange", () => { if (document.pointerLockElement === canvas) lockUnavailable = false; });
let introCin = null;           // intro cinematic (cinematic.js) — plays after every fresh login / account creation, before the hangar
function startIntroCinematic() {
  if (introCin && introCin.active) return;
  const showHangarNow = () => { endBootBlack(); if (!inMatch) showModeSelect(); };         // after the film: pick Air or Naval first
  hideEl("hangarScreen");
  // The film is loaded lazily and defensively: if cinematic.js is missing / not whitelisted on the server, or anything in it throws,
  // the player simply lands in the hangar — it can never block the module graph (the "Connecting to server..." hang) or the login.
  import("./cinematic.js").then((mod) => {
    if (!loggedIn || inMatch) { showHangarNow(); return; }
    try {
      introCin = mod.createIntroCinematic({
        world, SFX,
        onReveal() { showHangarNow(); },
        onDone() { introCin = null; }
      });
      introCin.start();                       // builds the film's world while the screen is still black
      afterFrames(3, endBootBlack);           // ... and only then lets the film (which fades in from black itself) show
    } catch (e) {
      console.error("intro cinematic failed", e);
      try { world.setDebugCamera(null); world.resetMatch(); } catch (e2) { /* ignore */ }
      introCin = null; showHangarNow();
    }
  }).catch((e) => { console.warn("intro cinematic unavailable", e); introCin = null; showHangarNow(); });
}
// ===================== CINEMA STUDIO (dev / admin scene + camera editor for screen-recorded trailers) =====================
// Lazily loaded and fully local (nothing is sent to the server). Only accounts with the dev flag get the button; a failure to load leaves the game untouched.
let studioApi = null, studioLoading = false, studioBtn = null;
function openCinemaStudio() {
  if (!myProfile || !myProfile.isDev || inMatch || studioLoading || (studioApi && studioApi.active)) return;
  studioLoading = true;
  import("./cinemaStudio.js").then((mod) => {
    studioLoading = false;
    if (!studioApi) {
      studioApi = mod.createCinemaStudio({
        world, SFX, engineProfile, addToast,
        onClose() { try { showModeSelect(); } catch (e) { /* ignore */ } }
      });
    }
    modeMenuOpen = false;
    try { if (modeMenu) modeMenu.hide(); } catch (e) { /* ignore */ }
    try { if (navalApi) navalApi.hideYard(); } catch (e) { /* ignore */ }
    hideEl("hangarScreen"); hideEl("techTreeModal");
    studioApi.open();
  }).catch((e) => { studioLoading = false; console.error("cinema studio unavailable", e); addToast("Cinema Studio could not be loaded: " + (e && e.message ? e.message : e), "#f87171"); });
}
function updateStudioButton() {
  const want = Boolean(loggedIn && myProfile && myProfile.isDev && !inMatch && !matchLoadingActive && !(introCin && introCin.active) && !(studioApi && studioApi.active) && !bootBlackActive);
  if (want && !studioBtn) {
    studioBtn = document.createElement("button"); studioBtn.id = "haStudioBtn"; studioBtn.textContent = "🎬 Cinema Studio";
    studioBtn.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:30;padding:8px 14px;border-radius:8px;border:1px solid #fbbf24;background:rgba(15,23,42,.92);color:#fbbf24;font:800 12px 'Segoe UI',system-ui,sans-serif;letter-spacing:.06em;cursor:pointer";
    studioBtn.onclick = openCinemaStudio; document.body.appendChild(studioBtn);
  }
  if (studioBtn) studioBtn.style.display = want ? "block" : "none";
}
setInterval(updateStudioButton, 700);
function cancelIntroCinematic() { if (introCin) { try { introCin.cancel(); } catch (e) { /* ignore */ } introCin = null; } }

// ===================== MODE SELECT (AIR / NAVAL) =====================
// After the intro film (and from the "MODE SELECT" button of the hangar / shipyard) the player picks the theatre of war. The naval side lives in its own
// lazily-loaded modules (navalClient.js, navalYard.js, navalHud.js, ships.js ...): if any of them is missing or throws, the aircraft game keeps working.
let gameMode = "air";                 // "air" | "naval": the side of the game the player is in right now
let modeMenu = null, modeMenuLoading = null, modeMenuOpen = false;
let navalApi = null, navalLoading = null;
function ensureNaval() {
  if (navalApi) return Promise.resolve(navalApi);
  if (navalLoading) return navalLoading;
  navalLoading = import("./navalClient.js").then((mod) => {
    navalApi = mod.createNavalClient({
      net, world, SFX, addToast,
      getProfile: () => myProfile, getName: () => myName, getSquad: () => currentSquad, getMyId: () => myId, getOnline: () => devOnlineCount,
      dockSettings: (el) => { try { dockKeysButton(el); } catch (e) { /* ignore */ } },
      onBackToModes: () => showModeSelect()
    });
    return navalApi;
  }).catch((e) => { navalLoading = null; console.error("naval mode failed to load", e); addToast("Naval mode could not be loaded: " + (e && e.message ? e.message : e), "#f87171"); throw e; });
  return navalLoading;
}
function describeModes() {
  const out = { air: "", naval: "" };
  try {
    const ac = AIRCRAFT[myProfile?.selectedPlane];
    out.air = `Aircraft owned: <b>${(myProfile?.unlocked || []).length}</b>` + (ac ? ` • Equipped: <b>${ac.name}</b>` : "");
    const sp = myProfile?.ships;
    const pretty = (sp && sp.selected) ? String(sp.selected).replace(/^[a-z]+_/, "").replace(/_/g, " ").toUpperCase() : "";
    out.naval = `Ships owned: <b>${sp ? sp.unlocked.length : 0}</b>` + (pretty ? ` • Selected: <b>${pretty}</b>` : "") + `<span>Silver: <b>${myProfile?.credits || 0}</b></span>`;
  } catch (e) { /* cosmetic */ }
  return out;
}
function ensureModeMenu() {
  if (modeMenu) return Promise.resolve(modeMenu);
  if (modeMenuLoading) return modeMenuLoading;
  modeMenuLoading = import("./modeSelect.js").then((mod) => {
    modeMenu = mod.createModeSelect({ describe: describeModes, onPick: (m) => { if (m === "naval") enterNavalMode(); else enterAirMode(); } });
    return modeMenu;
  }).catch((e) => { modeMenuLoading = null; console.warn("mode menu unavailable", e); throw e; });
  return modeMenuLoading;
}
function showModeSelect() {
  if (inMatch) return;
  techTreeOpen = false;
  try { hideTreeHoverPreview(); } catch (e) { /* ignore */ }
  hideEl("techTreeModal");
  hideEl("hangarScreen");
  try { if (navalApi) navalApi.hideYard(); } catch (e) { /* ignore */ }
  modeMenuOpen = true;
  ensureModeMenu().then((mm) => { if (modeMenuOpen) mm.show(); }).catch(() => { modeMenuOpen = false; enterAirMode(); });
}
function enterAirMode() {
  gameMode = "air"; modeMenuOpen = false;
  try { if (modeMenu) modeMenu.hide(); } catch (e) { /* ignore */ }
  try { if (navalApi) navalApi.hideYard(); } catch (e) { /* ignore */ }
  endBootBlack();
  if (!inMatch) { showEl("hangarScreen"); dockSettingsButton("hangar"); try { renderHangar(); } catch (e) { /* ignore */ } }
}
function enterNavalMode() {
  modeMenuOpen = false;
  try { if (modeMenu) modeMenu.hide(); } catch (e) { /* ignore */ }
  ensureNaval().then((api) => { gameMode = "naval"; hideEl("hangarScreen"); api.showYard(); }).catch(() => { enterAirMode(); });
}
let savedNick = "", savedPass = "";

let myId = null;
let myName = "";
let myProfile = null;

// Squad / Party State (up to 3 pilots)
let currentSquad = null;
let squadCodeHidden = false;

// 3D Hangar & Owned Dock Filters (Tiers I–X)
let hangarFilterNation = "all";
let hangarFilterTier   = 0;
let hangarFilterClass  = "all";
let selectedMapId      = "random";
let selectedWeather    = "random";
let devOnlineCount     = 0;             // the online counter is shown to the DEV only (the server sends it to nobody else)
let selectedTime       = "random";      // time of day (separate from the weather): used in bot mode only, PVP is always random
let hangarOrbitYaw     = 0.68;
let hangarOrbitPitch   = 0.24;
let hangarDragging     = false;
let hangarDragX        = 0;
let hangarDragY        = 0;

// Tech Tree Modal & Corner 3D Hover Preview
let techTreeOpen       = false;
let techTreeNation     = "usa";
let hoveredTreePlaneId = null;
let hoverPreviewYaw    = 0.65;

// Match & Pre-Match Briefing State
let inQueue            = false;
let inMatch            = false;
let myGunMassKg = 0, myGunDmg = 0, myGunRate = 0;
let waitingDeploy      = false;
let matchIsBotMode     = false;
let matchTierMin       = 1;
let matchTierMax       = 2;
let currentMapId       = "kursk_fields";
let matchWeatherId     = "partly", matchTimeId = "noon";   // of the current battle (sent in match_start), shown on the briefing
let myTeam             = "blue";
let myAircraftId       = "sopwith_camel";
let latestFrame        = null;
let wasAlive           = true;

// Static Match Roster & 4 Bases per Team Metadata
const matchRoster = new Map();
let matchBasesMeta = [];

// 0ms Local Client Flight Prediction + Exact ackElapsedMs Reconciliation
let localPred = null;
let inputSeq = 0;
const predHistory = [];

const corrPos = { x: 0, y: 0, z: 0 };
const corrVel = { x: 0, y: 0, z: 0 };
let corrQ = { x: 0, y: 0, z: 0, w: 1 };
const QUAT_ID = { x: 0, y: 0, z: 0, w: 1 };

// Flight Control State
let aimYaw = Math.PI;
let aimPitch = 0.04;
let freeYaw = Math.PI;
let freePitch = 0.04;
let throttleCmd = 0.25;
let cockpitView = false;
let gunnerMode = false;
let firing = false;
let isRightDragging = false;
let lastDragX = 0, lastDragY = 0;

// Smooth 60 FPS G-Force Blackout / Redout Visual State
let targetGBlack = 0;
let targetGRed = 0;
let smoothGBlack = 0;
let smoothGRed = 0;
let currentGlocSec = 0;

// Emergency Eject (Hold J for 2s)
let ejectHoldSec = 0;
let ejectSent = false;

// External Sonic Boom Tracking (Mach cone shockwave crossing for OTHER jets only!)
const sonicBoomState = new Map();

const keys = { pu: false, pd: false, w: false, s: false, a: false, d: false, q: false, e: false, c: false, j: false, x: false, space: false };

let hitMarkerTimer = 0;
let localFlapChangeAt = -1e9;
let localGearChangeAt = -1e9;
let sndGearPrev = null, sndFlapPrev = null, sndBrkPrev = null, localAbChangeAt = -1e9;
const pressedCodes = new Set();
let lastFireSfxAt = 0;
let lastFrameMs = performance.now();
const PRED_FIXED_DT = 1 / 120;
let predAccumulator = 0;
let lastRadarMs = 0;
let lastHudPredMs = 0;
// Cheap always-on netcode counters (read from the console: window.__haNet) - frames/slow frames, reconciliations and corrections
const NETSTAT = (window.__haNet = { frames: 0, slow: 0, lostMs: 0, recon: 0, corr: 0, hard: 0, sumErr: 0, maxErr: 0 });

const markerPool = new Map();
const baseMarkerPool = new Map();

try {
  $("nickInput").value = localStorage.getItem("ha_nick") || "";
  const savedMap = localStorage.getItem("ha_map");
  if (savedMap && (savedMap === "random" || MAPS[savedMap])) selectedMapId = savedMap;
} catch (e) {}

// ==================== MAP SELECTOR INITIALIZATION ====================
function initMapSelector() {
  const sel = $("mapSelect");
  if (!sel) return;
  sel.innerHTML = "";

  const rndOpt = document.createElement("option");
  rndOpt.value = "random";
  rndOpt.textContent = "🎲 Random Combat Theater";
  sel.appendChild(rndOpt);

  const biomeLabel = {
    fields: "Fields",
    coast: "Coast",
    ocean: "Ocean",
    desert: "Desert",
    arctic: "Arctic"
  };

  for (const m of MAP_LIST) {
    const opt = document.createElement("option");
    opt.value = m.id;
    const styleTxt = m.mountainous ? "Mountainous" : "Flat";
    opt.textContent = `${m.name} (${biomeLabel[m.biome] || m.biome} • ${styleTxt})`;
    sel.appendChild(opt);
  }

  sel.value = selectedMapId;
  updateMapDescText();

  sel.onchange = () => {
    selectedMapId = sel.value || "random";
    try { localStorage.setItem("ha_map", selectedMapId); } catch (e) {}
    updateMapDescText();
  };

  // Weather selector: built here (right after the theatre selector) so no HTML change is needed.
  try {
    const saved = localStorage.getItem("ha_weather");
    if (saved && (saved === "random" || WEATHER[saved])) selectedWeather = saved;
  } catch (e) {}
  let wsel = $("weatherSelect");
  if (!wsel) {
    wsel = document.createElement("select");
    wsel.id = "weatherSelect";
    wsel.className = sel.className;
    wsel.title = "Select Weather";
    sel.insertAdjacentElement("afterend", wsel);
  }
  wsel.innerHTML = "";
  const wr = document.createElement("option");
  wr.value = "random"; wr.textContent = "🎲 Random Weather";
  wsel.appendChild(wr);
  for (const w of WEATHER_LIST) {
    const o = document.createElement("option");
    o.value = w.id; o.textContent = `${w.icon} ${w.name}`;
    wsel.appendChild(o);
  }
  wsel.value = selectedWeather;
  wsel.onchange = () => {
    selectedWeather = wsel.value || "random";
    try { localStorage.setItem("ha_weather", selectedWeather); } catch (e) {}
  };

  // Time-of-day selector (its own list, independent of the weather). Only the vs-Bots battles use it: PVP always rolls a random hour.
  try {
    const savedT = localStorage.getItem("ha_time");
    if (savedT && (savedT === "random" || TIME_OF_DAY[savedT])) selectedTime = savedT;
  } catch (e) {}
  let tsel = $("timeSelect");
  if (!tsel) {
    tsel = document.createElement("select");
    tsel.id = "timeSelect";
    tsel.className = sel.className;
    tsel.title = "Time of day — vs Bots only (PvP: random)";
    wsel.insertAdjacentElement("afterend", tsel);
  }
  tsel.innerHTML = "";
  const tr = document.createElement("option");
  tr.value = "random"; tr.textContent = "🎲 Random Time";
  tsel.appendChild(tr);
  for (const t of TIME_LIST) {
    const o = document.createElement("option");
    o.value = t.id; o.textContent = `${t.icon} ${t.name} (${t.hour})`;
    tsel.appendChild(o);
  }
  tsel.value = selectedTime;
  tsel.onchange = () => {
    selectedTime = tsel.value || "random";
    try { localStorage.setItem("ha_time", selectedTime); } catch (e) {}
  };
}

function updateMapDescText() {
  const el = $("hangarMapDescTxt");
  if (!el) return;
  if (selectedMapId === "random" || !MAPS[selectedMapId]) {
    el.textContent = "Theater: Random Map — Inspect map, payload & camo in Briefing before deploying.";
    return;
  }
  const m = MAPS[selectedMapId];
  const styleTxt = m.mountainous ? "Mountainous" : "Flat";
  const waterTxt = m.waterLevel !== null && m.waterLevel !== undefined ? " • Lethal Water" : "";
  el.textContent = `${m.name} (${m.region} • ${styleTxt}${waterTxt}) — ${m.desc}`;
}

initMapSelector();

function resetCorrectionState() {
  corrPos.x = 0; corrPos.y = 0; corrPos.z = 0;
  corrVel.x = 0; corrVel.y = 0; corrVel.z = 0;
  corrQ = { x: 0, y: 0, z: 0, w: 1 };
}

function resetGVisuals() {
  targetGBlack = 0;
  targetGRed = 0;
  smoothGBlack = 0;
  smoothGRed = 0;
  currentGlocSec = 0;
  const bEl = $("gBlackOverlay");
  const rEl = $("gRedOverlay");
  if (bEl) bEl.style.opacity = "0";
  if (rEl) rEl.style.opacity = "0";
  hideEl("glocWarning");
  hideEl("redoutWarning");
  hideEl("fireWarning");
  hideEl("missileWarning");
}

function resetAimForSpawn(team, isAirspawn = false) {
  const rw = HA_CONFIG.runways[team] || HA_CONFIG.runways.blue;
  aimYaw = rw.heading;
  aimPitch = isAirspawn ? 0.0 : 0.05;
  freeYaw = aimYaw;
  freePitch = aimPitch;
  throttleCmd = isAirspawn ? 0.86 : 0.25;
  gunnerMode = false;
  ejectHoldSec = 0;
  ejectSent = false;
  localPred = null;
  predHistory.length = 0;
  resetCorrectionState();
  resetGVisuals();
}

function getVecFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: Math.cos(yaw) * cp
  };
}

function getCurrentFlightInput() {
  const aim = getVecFromAngles(aimYaw, aimPitch);
  return {
    aimX: aim.x,
    aimY: aim.y,
    aimZ: aim.z,
    rollInput: (keys.d ? 1 : 0) - (keys.a ? 1 : 0),
    rudder: (keys.q ? 1 : 0) - (keys.e ? 1 : 0),        // + = nose left
    pitch: (keys.pu ? 1 : 0) - (keys.pd ? 1 : 0),         // keyboard elevator: + = nose up
    brake: Boolean(keys.s),                                // throttle-down key held (air brakes / wheel brakes once the throttle is at idle)
    throttle: throttleCmd,
    firing: Boolean(firing || keys.space),
    bombing: Boolean(keys.x),
    freeLook: Boolean(keys.c || gunnerMode)
  };
}

// ==================== 0MS CLIENT PREDICTION (WITH LIVE BOMB WEIGHT) & RECONCILIATION ====================
function createPredFromServer(p) {
  const pt = Array.isArray(p.pt) ? p.pt : [100, 100, 100, 100];
  return {
    alive: Boolean(p.alive && !p.wd),
    isBot: false,
    aircraftId: p.ac,
    x: p.x,
    y: p.y,
    z: p.z,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
    q: quatNormalize({ x: p.qx, y: p.qy, z: p.qz, w: p.qw }),
    angVel: { p: p.avp || 0, r: p.avr || 0, y: p.avy || 0 },
    throttle: p.thr || 0,
    bombs: p.bombs || 0,
    bombUnitMass: p.bmass || 0,
    bombUnitDrag: p.bdrag || 0,
    gunMassKg: myGunMassKg,
    parts: { wingL: pt[0], wingR: pt[1], tail: pt[2], engine: pt[3] },
    onGround: Boolean(p.onG),
    landStatus: p.ls || "air",
    gearBroken: Boolean(p.gb),
    gearRetractable: Boolean(p.gr),
    gearDown: Boolean(p.gd),
    flapStage: p.fs || 0,
    flapL: p.fs === 1 ? 1 : p.fs === 2 ? 0.34 : 0,
    flapR: p.fs === 1 ? 1 : p.fs === 2 ? 0.34 : 0,
    flapBrokenL: Boolean(p.fbl),
    flapBrokenR: Boolean(p.fbr),
    abOn: Boolean(p.ao), brk: p.ba ? 1 : 0, wbk: 0, noseOver: p.no ? 1 : 0, noseOverT: 0, tipStress: 0, propBroken: Boolean(p.pb),
    touchT: 5,
    stalling: p.stl || 0,
    stallDropSign: 1,
    manualRollBlend: p.mrb || 0,
    gForce: Number.isFinite(p.gf) ? p.gf : 1.0,
    gBlack: p.gbk || 0,
    gRed: p.grd || 0,
    glocTimer: p.gloc || 0,
    peakG: Number.isFinite(p.gf) ? Math.max(1.0, p.gf) : 1.0
  };
}

function samplePredHistoryAtTime(targetTs, startIdx) {
  const len = predHistory.length;
  if (len === 0) return null;

  for (let i = Math.max(0, startIdx); i < len - 1; i++) {
    const a = predHistory[i];
    const b = predHistory[i + 1];
    if (targetTs >= a.ts && targetTs <= b.ts) {
      const span = Math.max(1, b.ts - a.ts);
      const t = (targetTs - a.ts) / span;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        vx: a.vx + (b.vx - a.vx) * t,
        vy: a.vy + (b.vy - a.vy) * t,
        vz: a.vz + (b.vz - a.vz) * t,
        q: nlerpQuat(a.q, b.q, t)
      };
    }
  }

  const last = predHistory[len - 1];
  const extraSec = clamp((targetTs - last.ts) / 1000, 0, 0.12);
  return {
    x: last.x + last.vx * extraSec,
    y: last.y + last.vy * extraSec,
    z: last.z + last.vz * extraSec,
    vx: last.vx,
    vy: last.vy,
    vz: last.vz,
    q: last.q
  };
}

function reconcileLocalPrediction(serverMe, ackSeq, ackElapsedMs = 0) {
  if (!serverMe || !serverMe.alive || serverMe.wd) {
    localPred = null;
    predHistory.length = 0;
    resetCorrectionState();
    return;
  }

  const def = AIRCRAFT[serverMe.ac] || AIRCRAFT.sopwith_camel;
  const srvQ = quatNormalize({ x: serverMe.qx, y: serverMe.qy, z: serverMe.qz, w: serverMe.qw });

  if (!localPred || !localPred.alive) {
    localPred = createPredFromServer(serverMe);
    predHistory.length = 0;
    resetCorrectionState();
    return;
  }

  const pt = Array.isArray(serverMe.pt) ? serverMe.pt : [100, 100, 100, 100];
  localPred.parts.wingL  = pt[0];
  localPred.parts.wingR  = pt[1];
  localPred.parts.tail   = pt[2];
  localPred.parts.engine = pt[3];
  localPred.bombs        = serverMe.bombs || 0;
  localPred.bombUnitMass = serverMe.bmass || 0;
  localPred.bombUnitDrag = serverMe.bdrag || 0;
  localPred.gunMassKg = myGunMassKg;
  localPred.gearBroken = Boolean(serverMe.gb);
  localPred.gearRetractable = Boolean(serverMe.gr);
  if (performance.now() - localGearChangeAt > 700 + Math.max(0, pingAvg)) localPred.gearDown = Boolean(serverMe.gd);
  localPred.flapBrokenL = Boolean(serverMe.fbl);
  localPred.flapBrokenR = Boolean(serverMe.fbr);
  if (performance.now() - localFlapChangeAt > 700 + Math.max(0, pingAvg)) localPred.flapStage = serverMe.fs || 0;   // keep our own press until the server has seen it
  if (performance.now() - localAbChangeAt > 700 + Math.max(0, pingAvg)) localPred.abOn = Boolean(serverMe.ao);
  localPred.propBroken = Boolean(serverMe.pb);
  if (Boolean(serverMe.no) !== Boolean(localPred.noseOver)) { localPred.noseOver = serverMe.no ? 1 : 0; localPred.noseOverT = 0; }
  localPred.landStatus = serverMe.ls || "air";
  localPred.gBlack = serverMe.gbk || 0;
  localPred.gRed = serverMe.grd || 0;
  localPred.glocTimer = serverMe.gloc || 0;
  localPred.stalling += ((serverMe.stl || 0) - localPred.stalling) * 0.20;

  const serverOnG = Boolean(serverMe.onG);
  const takingOff = !localPred.onGround && serverOnG && throttleCmd > 0.45 && Math.hypot(localPred.vx, localPred.vz) > def.takeoffSpeed * 0.85;
  if (!takingOff) {
    localPred.onGround = serverOnG;
  }

  let baseIdx = -1;
  if (ackSeq > 0) {
    while (predHistory.length > 0 && predHistory[0].seq < ackSeq - 1) {
      predHistory.shift();
    }
    for (let i = 0; i < predHistory.length; i++) {
      if (predHistory[i].seq === ackSeq) {
        baseIdx = i;
        break;
      }
    }
  }

  if (baseIdx === -1) {
    const rawDist = Math.hypot(serverMe.x - localPred.x, serverMe.y - localPred.y, serverMe.z - localPred.z);
    if (rawDist > 130) {
      localPred = createPredFromServer(serverMe);
      predHistory.length = 0;
      resetCorrectionState();
    }
    return;
  }

  const baseEntry = predHistory[baseIdx];
  const targetTs = baseEntry.ts + clamp(ackElapsedMs, 0, 900);
  const refPose = samplePredHistoryAtTime(targetTs, baseIdx);
  if (!refPose) return;

  const dx = serverMe.x - refPose.x;
  const dy = serverMe.y - refPose.y;
  const dz = serverMe.z - refPose.z;
  const posErr = Math.hypot(dx, dy, dz);
  NETSTAT.recon++; NETSTAT.sumErr += posErr; if (posErr > NETSTAT.maxErr) NETSTAT.maxErr = posErr;
  if (posErr > 2.8) NETSTAT.corr++;

  if (posErr > 120) {
    NETSTAT.hard++;
    localPred = createPredFromServer(serverMe);
    predHistory.length = 0;
    resetCorrectionState();
    return;
  }

  if (posErr > 2.8) {
    corrPos.x = dx; corrPos.y = dy; corrPos.z = dz;
  } else {
    corrPos.x *= 0.45; corrPos.y *= 0.45; corrPos.z *= 0.45;
  }

  const dvx = serverMe.vx - refPose.vx;
  const dvy = serverMe.vy - refPose.vy;
  const dvz = serverMe.vz - refPose.vz;
  if (Math.hypot(dvx, dvy, dvz) > 2.4) {
    corrVel.x = dvx; corrVel.y = dvy; corrVel.z = dvz;
  } else {
    corrVel.x *= 0.45; corrVel.y *= 0.45; corrVel.z *= 0.45;
  }

  const dq = quatNormalize(quatMultiply(srvQ, quatConj(refPose.q)));
  if (dq.w < 0) {
    dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w;
  }
  const rotErrRad = 2 * Math.acos(clamp(dq.w, -1, 1));
  if (rotErrRad > 0.09) corrQ = dq;
  else corrQ = { x: 0, y: 0, z: 0, w: 1 };
}

function applySmoothReconciliation(dt) {
  if (!localPred || !localPred.alive) return;

  const pMag = Math.hypot(corrPos.x, corrPos.y, corrPos.z);
  if (pMag > 0.02) {
    const pRate = pMag > 22 ? 5.2 : pMag > 7 ? 3.2 : 1.9;
    const f = 1 - Math.exp(-pRate * dt);
    const sx = corrPos.x * f, sy = corrPos.y * f, sz = corrPos.z * f;

    localPred.x += sx; localPred.y += sy; localPred.z += sz;
    corrPos.x -= sx; corrPos.y -= sy; corrPos.z -= sz;

    for (let i = 0; i < predHistory.length; i++) {
      predHistory[i].x += sx; predHistory[i].y += sy; predHistory[i].z += sz;
    }
  } else {
    corrPos.x = 0; corrPos.y = 0; corrPos.z = 0;
  }

  const vMag = Math.hypot(corrVel.x, corrVel.y, corrVel.z);
  if (vMag > 0.05) {
    const vf = 1 - Math.exp(-3.6 * dt);
    const svx = corrVel.x * vf, svy = corrVel.y * vf, svz = corrVel.z * vf;

    localPred.vx += svx; localPred.vy += svy; localPred.vz += svz;
    corrVel.x -= svx; corrVel.y -= svy; corrVel.z -= svz;

    for (let i = 0; i < predHistory.length; i++) {
      predHistory[i].vx += svx; predHistory[i].vy += svy; predHistory[i].vz += svz;
    }
  } else {
    corrVel.x = 0; corrVel.y = 0; corrVel.z = 0;
  }

  const qErr = 2 * Math.acos(clamp(Math.abs(corrQ.w), 0, 1));
  if (qErr > 0.004) {
    const rf = 1 - Math.exp(-3.0 * dt);
    const stepQ = nlerpQuat(QUAT_ID, corrQ, rf);

    localPred.q = quatNormalize(quatMultiply(stepQ, localPred.q));
    corrQ = quatNormalize(quatMultiply(corrQ, quatConj(stepQ)));
    if (corrQ.w < 0) {
      corrQ.x = -corrQ.x; corrQ.y = -corrQ.y; corrQ.z = -corrQ.z; corrQ.w = -corrQ.w;
    }

    for (let i = 0; i < predHistory.length; i++) {
      predHistory[i].q = quatNormalize(quatMultiply(stepQ, predHistory[i].q));
    }
  } else {
    corrQ = { x: 0, y: 0, z: 0, w: 1 };
  }
}

// ==================== COMPACT 15 HZ FRAME DECODER (INCLUDES BRIEFING FLAG & BOMB WEIGHT) ====================
function decodeCompactFrame(msg) {
  const m = Array.isArray(msg.m) ? msg.m : [0, 1.0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0];
  const ackSeq = m[0] || 0;
  const ackElapsedMs = m[6] || 0;
  const missileMode = m[7] === 1 ? "ir" : m[7] === 2 ? "radar" : null;
  const lockState = m[8] || 0;
  const lockTargetIdx = m[9] !== undefined ? m[9] : -1;
  const lockProgress = m[10] || 0;
  const incomingMissile = Boolean(m[11]);
  const nearestMissileDist = m[12] || 0;
  const rwrLocks = Array.isArray(m[13]) ? m[13] : [];

  const planes = [];
  let myDecoded = null;
  let lockTargetId = null;

  for (const row of (msg.p || [])) {
    const meta = matchRoster.get(row[0]);
    if (!meta) continue;
    const flags = row[20] || 0;
    const isMe = meta.id === myId;
    if (row[0] === lockTargetIdx) lockTargetId = meta.id;

    const pObj = {
      id: meta.id,
      netIdx: row[0],
      name: meta.name,
      team: meta.team,
      bot: meta.bot,
      ac: meta.ac,
      sk: meta.sk || "default",
      rc: meta.rc,
      jet: meta.jet,
      ab: meta.ab,
      x: row[1],
      y: row[2],
      z: row[3],
      qx: row[4],
      qy: row[5],
      qz: row[6],
      qw: row[7],
      vx: row[8],
      vy: row[9],
      vz: row[10],
      avp: row[11],
      avr: row[12],
      avy: row[13],
      thr: row[14],
      hp: row[15],
      mhp: meta.mhp,
      pt: [row[16], row[17], row[18], row[19]],
      alive: (flags & 1) ? 1 : 0,
      onG: (flags & 2) ? 1 : 0,
      gb: (flags & 4) ? 1 : 0,
      gd: (flags & 8) ? 1 : 0,
      fs: (flags >> 12) & 3,
      fbl: (flags & 16384) ? 1 : 0,
      fbr: (flags & 32768) ? 1 : 0,
      ba: (flags & 65536) ? 1 : 0,
      pb: (flags & 131072) ? 1 : 0,
      no: (flags & 262144) ? 1 : 0,
      ao: (flags & 524288) ? 1 : 0,
      ls: (flags & 16) ? "forced" : ((flags & 2) ? "runway" : "air"),
      fm: (flags >> 5) & 15,
      gm: (flags & 512) ? 1 : 0,
      wd: (flags & 1024) ? 1 : 0,
      hid: (flags & 2048) ? 1 : 0,
      gr: meta.gr,
      hfg: meta.hfg,
      gc: meta.gc,
      ammo: row[21],
      mammo: meta.mammo,
      stl: row[22],
      rep: row[23],
      k: row[24],
      d: row[25],
      resp: row[26],
      bombs: row[27] || 0,
      mbombs: meta.mbombs || 0,
      bmass: meta.bmass || 0,
      bdrag: meta.bdrag || 0,
      bt: meta.bt || "none",
      assists: row[28] || 0,
      ir: row[29] || 0,
      mir: meta.mir || 0,
      irt: meta.irt || null,
      rad: row[30] || 0,
      mrad: meta.mrad || 0,
      radt: meta.radt || null,
      flares: row[31] || 0,
      stm: row[32] | 0,
      ld: meta.ld || "",
      mfl: meta.mfl || 0,
      gf: isMe ? m[1] : 1.0,
      gbk: isMe ? m[2] : 0,
      grd: isMe ? m[3] : 0,
      gloc: isMe ? m[4] : 0,
      mrb: isMe ? m[5] : 0
    };
    if (isMe) myDecoded = pObj;
    planes.push(pObj);
  }

  const baseHps = Array.isArray(msg.b) ? msg.b : [];
  const bases = matchBasesMeta.map((bm, i) => ({
    ...bm,
    hp: baseHps[i] !== undefined ? baseHps[i] : bm.maxHp
  }));

  return {
    st: Number.isFinite(msg.st) ? msg.st : undefined,
    remSec: msg.r || 0,
    tickets: { blue: msg.t?.[0] ?? 0, red: msg.t?.[1] ?? 0 },
    scores: { blue: msg.sc?.[0] ?? 0, red: msg.sc?.[1] ?? 0 },
    bases,
    missiles: msg.ms || [],
    planes,
    events: msg.e || [],
    myDecoded,
    ackSeq,
    ackElapsedMs,
    missileMode,
    lockState,
    lockTargetId,
    lockProgress,
    incomingMissile,
    nearestMissileDist,
    rwrLocks
  };
}

// ==================== AUTH / LOGIN ====================
function setAuthMode(m) {
  authMode = m === "register" ? "register" : "login";
  $("tabLoginBtn").className = authMode === "login" ? "btn btn-amber" : "btn";
  $("tabRegBtn").className   = authMode === "register" ? "btn btn-amber" : "btn";
  $("authSubmitBtn").textContent = authMode === "login" ? "Enter Hangar" : "Create Account & Enter";
  hideEl("authError");
}
$("tabLoginBtn").onclick = () => setAuthMode("login");
$("tabRegBtn").onclick   = () => setAuthMode("register");

function submitAuth() {
  if ($("authSubmitBtn").disabled) return;
  SFX.unlock();
  const name = $("nickInput").value.trim();
  const password = $("passInput").value.trim();
  if (name.length < 3) {
    $("authError").textContent = "Callsign must be at least 3 characters.";
    showEl("authError");
    return;
  }
  if (password.length < 4) {
    $("authError").textContent = "Password must be at least 4 characters.";
    showEl("authError");
    return;
  }
  savedNick = name;
  savedPass = password;
  try { localStorage.setItem("ha_nick", name); } catch (e) {}
  hideEl("authError");
  net.send({ type: authMode, name, password });
}
$("authSubmitBtn").onclick = submitAuth;
$("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
$("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== SQUAD / PARTY UI (UP TO 3 PILOTS • STREAMER HIDE/COPY • KICK • REGEN) ====================
function copyTextToClipboard(text) {
  if (!text) return;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(text)
      .then(() => addToast("Squad code copied to clipboard!", "#4ade80"))
      .catch(() => fallbackCopyText(text));
  } else {
    fallbackCopyText(text);
  }
}

function fallbackCopyText(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    addToast("Code copied to clipboard!", "#4ade80");
  } catch (e) {
    addToast("Could not copy code automatically.", "#f87171");
  }
}

function renderSquadPanel() {
  const noBox = $("squadNoPartyBox");
  const actBox = $("squadActiveBox");
  const countBadge = $("squadCountBadge");
  if (!noBox || !actBox) return;

  if (!currentSquad) {
    noBox.classList.remove("hidden");
    actBox.classList.add("hidden");
    countBadge.textContent = `SOLO (MAX ${HA_CONFIG.maxSquadSize})`;
    countBadge.className = "badge badge-slate";
    $("createSquadBtn").disabled = inQueue;
    $("joinSquadBtn").disabled = inQueue;
    $("joinSquadInput").disabled = inQueue;
    return;
  }

  noBox.classList.add("hidden");
  actBox.classList.remove("hidden");
  const members = currentSquad.members || [];
  const maxSz = currentSquad.maxSize || HA_CONFIG.maxSquadSize;
  countBadge.textContent = `${members.length} / ${maxSz} PILOTS`;
  countBadge.className = members.length >= maxSz ? "badge badge-amber" : "badge badge-cyan";

  $("squadCodeTxt").textContent = squadCodeHidden ? "••••••" : (currentSquad.code || "------");
  $("toggleSquadHideBtn").textContent = squadCodeHidden ? "👁 Show" : "🙈 Hide";
  $("regenSquadCodeBtn").classList.toggle("hidden", !currentSquad.isLeader);
  $("regenSquadCodeBtn").disabled = inQueue;
  $("leaveSquadBtn").disabled = inQueue;

  const listEl = $("squadMembersList");
  listEl.innerHTML = "";
  for (const m of members) {
    const row = document.createElement("div");
    row.className = "squad-member-row";
    const crown = m.isLeader ? "👑 " : "";
    const statusTag = m.broken
      ? `<span class="badge badge-red">BROKEN</span>`
      : m.inMatch
        ? `<span class="badge badge-amber">IN BATTLE</span>`
        : `<span class="badge badge-slate">T-${TIER_ROMAN[m.tier] || m.tier}</span>`;

    row.innerHTML = `
      <div style="min-width:0; flex:1;">
        <div style="font-weight:900; color:${m.id === myId ? "#fde68a" : "#f8fafc"}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${crown}${escapeHtml(m.name)}</div>
        <div class="muted" style="font-size:0.62rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(m.aircraftName)}</div>
      </div>
      <div style="display:flex; align-items:center; gap:4px;">${statusTag}</div>
    `;

    if (currentSquad.isLeader && !m.isLeader) {
      const kickBtn = document.createElement("button");
      kickBtn.className = "btn btn-red btn-xs";
      kickBtn.textContent = "Kick";
      kickBtn.disabled = inQueue;
      kickBtn.onclick = () => net.send({ type: "squad_kick", targetId: m.id });
      row.lastElementChild.appendChild(kickBtn);
    }
    listEl.appendChild(row);
  }
}

$("createSquadBtn").onclick = () => net.send({ type: "squad_create" });
$("joinSquadBtn").onclick = () => {
  const code = ($("joinSquadInput").value || "").trim().toUpperCase();
  if (!code) return;
  net.send({ type: "squad_join", code });
  $("joinSquadInput").value = "";
};
$("joinSquadInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("joinSquadBtn").click();
});
$("toggleSquadHideBtn").onclick = () => {
  squadCodeHidden = !squadCodeHidden;
  renderSquadPanel();
};
$("copySquadCodeBtn").onclick = () => {
  if (currentSquad?.code) copyTextToClipboard(currentSquad.code);
};
$("regenSquadCodeBtn").onclick = () => net.send({ type: "squad_regen_code" });
$("leaveSquadBtn").onclick = () => net.send({ type: "squad_leave" });

// ==================== REUSABLE PAYLOAD (BOMBS + MISSILES) & SKINS RENDERERS ====================
function renderBombSlotList(containerEl, acDef, bombPool, equippedBombId, ownedBombs, isDev, credits, disabled) {
  containerEl.innerHTML = "";

  if (acDef.allowCleanBombs) {
    const isClean = equippedBombId === "none";
    const cleanCard = document.createElement("div");
    cleanCard.className = "loadout-item" + (isClean ? " equipped" : "");
    cleanCard.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:5px;">
        <span style="font-weight:900; font-size:0.72rem; color:#f8fafc;">Clean Airframe (No Bombs)</span>
        <span class="badge ${isClean ? "badge-green" : "badge-slate"}">${isClean ? "EQUIPPED" : "FREE"}</span>
      </div>
      <div class="mono muted" style="font-size:0.61rem;">0 kg extra weight • 100% Speed, Climb &amp; Turn Rate</div>
    `;
    if (!isClean) {
      const btn = document.createElement("button");
      btn.style.width = "100%";
      btn.style.marginTop = "2px";
      btn.className = "btn btn-blue btn-xs";
      btn.textContent = "Equip Clean Airframe";
      btn.disabled = disabled;
      btn.onclick = () => net.send({ type: "equip_bomb", aircraftId: acDef.id, bombId: "none" });
      cleanCard.appendChild(btn);
    }
    containerEl.appendChild(cleanCard);
  }

  bombPool.forEach((bId, idx) => {
    const b = BOMB_TYPES[bId];
    if (!b) return;
    const spec = resolveBombLoadoutSpec(acDef, bId);
    const isEq = equippedBombId === bId;
    const isOwned = isDev || idx === 0 || b.price === 0 || ownedBombs.includes(bId);
    const weightRatio = clamp((acDef.mass + spec.totalMass) / Math.max(1, acDef.mass), 1.0, 1.48);
    const agiPct = Math.round((1 / Math.pow(weightRatio, 0.72)) * 100);

    const card = document.createElement("div");
    card.className = "loadout-item" + (isEq ? " equipped" : "");
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:5px;">
        <span style="font-weight:900; font-size:0.72rem; color:#f8fafc;">${spec.count}x ${escapeHtml(b.name)}</span>
        <span class="badge ${isEq ? "badge-green" : isOwned ? "badge-slate" : "badge-amber"}">${isEq ? "EQUIPPED" : isOwned ? "OWNED" : `${b.price} S`}</span>
      </div>
      <div class="mono muted" style="font-size:0.61rem;">
        ${b.tierClass} • ${b.damage} dmg/bomb • ${spec.totalMass} kg total • Agility ${agiPct}%
      </div>
      <div style="font-size:0.61rem; color:#86efac; line-height:1.25;">+ ${escapeHtml(b.pros || "")}</div>
      <div style="font-size:0.61rem; color:#fca5a5; line-height:1.25;">- ${escapeHtml(b.cons || "")}</div>
    `;

    if (!isEq) {
      const btn = document.createElement("button");
      btn.style.width = "100%";
      btn.style.marginTop = "2px";
      if (isOwned) {
        btn.className = "btn btn-blue btn-xs";
        btn.textContent = "Equip Bomb Loadout";
        btn.disabled = disabled;
        btn.onclick = () => net.send({ type: "equip_bomb", aircraftId: acDef.id, bombId: bId });
      } else {
        const canAfford = credits >= b.price;
        btn.className = canAfford ? "btn btn-amber btn-xs" : "btn btn-xs";
        btn.textContent = `Unlock & Equip (${b.price} Silver)`;
        btn.disabled = !canAfford || disabled;
        btn.onclick = () => net.send({ type: "buy_bomb", aircraftId: acDef.id, bombId: bId });
      }
      card.appendChild(btn);
    }

    containerEl.appendChild(card);
  });
}

function renderMissileSlotList(containerEl, acDef, pool, equippedId, ownedList, isDev, credits, disabled) {
  containerEl.innerHTML = "";
  pool.forEach((mId, idx) => {
    const m = MISSILE_TYPES[mId];
    if (!m) return;
    const isEq = equippedId === mId;
    const isOwned = isDev || idx === 0 || m.price === 0 || ownedList.includes(mId);

    const card = document.createElement("div");
    card.className = "loadout-item" + (isEq ? " equipped" : "");
    const aspectTxt = m.allAspect ? "All-Aspect" : "Rear-Aspect";
    const burnTxt = (m.burnSec || 2.5).toFixed(1);
    const rngKm = (m.maxRange / 1000).toFixed(1);
    const spdKmh = Math.round(m.speed * 3.6);
    // how the missile thinks (catalog MISSILE_BRAIN): navigation law, airframe g, special traits
    const br = m.brain || {};
    const brainTags = [br.guideTxt || ""];
    if (br.gMax) brainTags.push(`${br.gMax} g`);
    if ((br.sunDeg || 0) >= 6) brainTags.push("sun-sensitive");
    if (br.reacq) brainTags.push("rejects flares");
    if (br.loft) brainTags.push("lofts");
    const brainTxt = brainTags.filter(Boolean).join(" • ");

    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:5px;">
        <span style="font-weight:900; font-size:0.72rem; color:#f8fafc;">${escapeHtml(m.name)}</span>
        <span class="badge ${isEq ? "badge-green" : isOwned ? "badge-slate" : "badge-amber"}">${isEq ? "EQUIPPED" : isOwned ? "OWNED" : `${m.price} S`}</span>
      </div>
      <div class="mono muted" style="font-size:0.61rem;">
        ${aspectTxt} • ${rngKm}km • ${spdKmh}km/h • Burn ${burnTxt}s • Turn ${m.turnRate.toFixed(2)}
      </div>
      ${brainTxt ? `<div class="mono" style="font-size:0.6rem; color:#93c5fd;">${escapeHtml(brainTxt)}</div>` : ""}
      <div style="font-size:0.61rem; color:#86efac; line-height:1.25;">+ ${escapeHtml(m.pros || "")}</div>
      <div style="font-size:0.61rem; color:#fca5a5; line-height:1.25;">- ${escapeHtml(m.cons || "")}</div>
    `;

    if (!isEq) {
      const btn = document.createElement("button");
      btn.style.width = "100%";
      btn.style.marginTop = "2px";
      if (isOwned) {
        btn.className = "btn btn-blue btn-xs";
        btn.textContent = "Equip Loadout";
        btn.disabled = disabled;
        btn.onclick = () => net.send({ type: "equip_missile", aircraftId: acDef.id, missileId: mId });
      } else {
        const canAfford = credits >= m.price;
        btn.className = canAfford ? "btn btn-amber btn-xs" : "btn btn-xs";
        btn.textContent = `Unlock & Equip (${m.price} Silver)`;
        btn.disabled = !canAfford || disabled;
        btn.onclick = () => net.send({ type: "buy_missile", aircraftId: acDef.id, missileId: mId });
      }
      card.appendChild(btn);
    }

    containerEl.appendChild(card);
  });
}


// ==================== PAYLOAD WINDOW (presets / custom loadout / XP-unlocked items) ====================
let payloadOpenFor = null;     // aircraft id of the open window
let payloadDraft = null;       // custom loadout being edited
let hangarLoadCache = { prof: null, id: null, lo: null };
let payloadBrush = null;       // what a click on a station places: 'b' bomb | 'i' IR | 'r' radar | '.' remove

function payloadEditable() {
  if (inMatch) return Boolean(waitingDeploy);
  return !inQueue;
}

function fmtLoadoutShort(def, lo) {
  const parts = [];
  if (lo.bomb && lo.bomb !== "none" && lo.bombN > 0) parts.push(`${lo.bombN}x ${BOMB_TYPES[lo.bomb]?.name || lo.bomb}`);
  if (lo.ir && lo.irN > 0) parts.push(`${lo.irN}x ${MISSILE_TYPES[lo.ir]?.name || lo.ir}`);
  if (lo.radar && lo.radN > 0) parts.push(`${lo.radN}x ${MISSILE_TYPES[lo.radar]?.name || lo.radar}`);
  if (lo.gun && lo.gun !== "stock") parts.push(GUN_PACKAGES[lo.gun]?.name || lo.gun);
  return parts.length ? parts.join(" • ") : "Standard guns only";
}

function sameLoadout(a, b) {
  return a && b && a.bomb === b.bomb && a.bombN === b.bombN && a.ir === b.ir && a.irN === b.irN && a.radar === b.radar && a.radN === b.radN && a.gun === b.gun && (a.st || "") === (b.st || "");
}

function renderPayloadSummary(boxEl, acDef) {
  if (!boxEl || !myProfile || !acDef) return;
  const lo = resolveOwnedLoadout(myProfile, acDef);
  const n = normalizeLoadout(acDef, lo);
  const bomb = lo.bomb !== "none" && lo.bombN > 0 ? BOMB_TYPES[lo.bomb] : null;
  const wRatio = clamp((acDef.mass + (bomb ? lo.bombN * bomb.massKg : 0)) / Math.max(1, acDef.mass), 1.0, 1.48);
  const agiPct = Math.round((1 / Math.pow(wRatio, 0.72)) * 100);
  const target = myProfile.itemTargets?.[acDef.id];
  const tItem = target ? listPayloadItems(acDef).find((it) => it.key === target) : null;
  let tHtml = "";
  if (tItem) {
    const have = myProfile.itemXp?.[acDef.id]?.[tItem.key] || 0;
    tHtml = `<div style="font-size:0.64rem; color:#38bdf8;">🔬 Researching: ${escapeHtml(tItem.name)} — ${have}/${tItem.xpCost} XP</div>`;
  }
  boxEl.innerHTML = `
    <div class="loadout-item equipped">
      <div style="font-weight:900; font-size:0.72rem; color:#f8fafc;">${escapeHtml(fmtLoadoutShort(acDef, lo))}</div>
      <div class="mono muted" style="font-size:0.62rem;">Ordnance ${n.bombKg} kg • Payload ${n.weightKg} kg${n.pylonsMax ? ` • Pylons ${n.pylonsUsed}/${n.pylonsMax}` : ""} • Agility ${agiPct}%</div>
      ${tHtml}
    </div>`;
}

function openPayloadWindow(acId) {
  const def = AIRCRAFT[acId];
  if (!def || !myProfile) return;
  payloadOpenFor = acId;
  payloadDraft = resolveOwnedLoadout(myProfile, def);
  $("payloadModal").classList.remove("hidden");
  renderPayloadWindow();
}
function closePayloadWindow() {
  payloadOpenFor = null;
  payloadDraft = null;
  $("payloadModal").classList.add("hidden");
}

function payloadItemState(def, it) {
  if (it.isDefault) return "owned";
  if (isItemOwned(myProfile, def, it)) return "owned";
  if (isItemUnlocked(myProfile, def, it)) return "unlocked";
  return "locked";
}

function renderPayloadWindow() {
  if (!payloadOpenFor || !myProfile) return;
  const def = AIRCRAFT[payloadOpenFor];
  if (!def) return closePayloadWindow();
  const editable = payloadEditable();
  const spec = getPayloadSpec(def);
  const items = listPayloadItems(def);
  const credits = myProfile.credits || 0;
  const equipped = resolveOwnedLoadout(myProfile, def);
  if (!payloadDraft) payloadDraft = equipped;

  $("pmPlaneName").textContent = def.name.toUpperCase();
  $("pmCredits").textContent = `${credits} SILVER`;
  $("pmNote").textContent = editable
    ? `${Math.round(ITEM_XP_SHARE * 100)}% of the XP you earn flying this aircraft goes to the item you pick below.`
    : "Loadouts can't be changed while in the queue.";

  // ---- presets ----
  const presetsEl = $("pmPresets");
  presetsEl.innerHTML = "";
  for (const pr of getPayloadPresets(def)) {
    const ok = isPresetAvailable(myProfile, def, pr);
    const isEq = sameLoadout(pr.loadout, equipped);
    const missing = presetMissingItems(myProfile, def, pr);
    const card = document.createElement("div");
    card.className = "loadout-item" + (isEq ? " equipped" : "");
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:5px; align-items:center;">
        <span style="font-weight:900; font-size:0.72rem; color:#f8fafc;">${escapeHtml(pr.name)}</span>
        <span class="badge ${isEq ? "badge-green" : ok ? "badge-slate" : "badge-amber"}">${isEq ? "EQUIPPED" : ok ? "READY" : "LOCKED"}</span>
      </div>
      <div class="muted" style="font-size:0.62rem;">${escapeHtml(pr.desc || "")}</div>
      <div class="mono muted" style="font-size:0.6rem;">${escapeHtml(fmtLoadoutShort(def, pr.loadout))}</div>
      <div class="mono muted" style="font-size:0.6rem;">${pr.weightKg} kg${pr.pylonsMax ? ` • pylons ${pr.pylonsUsed}/${pr.pylonsMax}` : ""}</div>
      ${missing.length ? `<div>${missing.map((m) => `<span class="pm-chip">needs ${escapeHtml(m.name)}</span>`).join("")}</div>` : ""}`;
    if (!isEq) {
      const btn = document.createElement("button");
      btn.className = ok ? "btn btn-blue btn-xs" : "btn btn-xs";
      btn.style.width = "100%";
      btn.textContent = ok ? "Equip preset" : "Unlock all items first";
      btn.disabled = !ok || !editable;
      btn.onclick = () => { payloadDraft = { ...pr.loadout }; net.send({ type: "set_payload", aircraftId: def.id, loadout: pr.loadout }); };
      card.appendChild(btn);
    }
    presetsEl.appendChild(card);
  }

  // ---- my saved loadouts (up to 5 per aircraft) ----
  {
    const saved = Array.isArray(myProfile.savedPayloads?.[def.id]) ? myProfile.savedPayloads[def.id] : [];
    const hd = document.createElement("div"); hd.className = "pm-h"; hd.style.marginTop = "8px";
    hd.textContent = `MY LOADOUTS (${saved.length}/5)`;
    presetsEl.appendChild(hd);
    saved.forEach((sv, idx) => {
      const lo = normalizeLoadout(def, sv.loadout).loadout;
      const pr = { loadout: lo };
      const ok = isPresetAvailable(myProfile, def, pr);
      const isEq = sameLoadout(lo, equipped);
      const missing = presetMissingItems(myProfile, def, pr);
      const card = document.createElement("div");
      card.className = "loadout-item" + (isEq ? " equipped" : "");
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; gap:5px; align-items:center;">
          <span style="font-weight:900; font-size:0.72rem; color:#f8fafc;">⭐ ${escapeHtml(sv.name || "Loadout")}</span>
          <span class="badge ${isEq ? "badge-green" : ok ? "badge-slate" : "badge-amber"}">${isEq ? "EQUIPPED" : ok ? "SLOT " + (idx + 1) : "LOCKED"}</span>
        </div>
        <div class="mono muted" style="font-size:0.6rem;">${escapeHtml(fmtLoadoutShort(def, lo))}</div>
        ${missing.length ? `<div>${missing.map((m) => `<span class="pm-chip">needs ${escapeHtml(m.name)}</span>`).join("")}</div>` : ""}`;
      const row = document.createElement("div"); row.className = "pm-row";
      const mk = (txt, cls, fn, dis) => { const b = document.createElement("button"); b.className = "btn btn-xs " + cls; b.style.flex = "1"; b.textContent = txt; b.disabled = Boolean(dis); b.onclick = fn; row.appendChild(b); };
      mk(isEq ? "Equipped" : "Equip", "btn-blue", () => { payloadDraft = { ...lo }; net.send({ type: "set_payload", aircraftId: def.id, loadout: lo }); }, isEq || !ok || !editable);
      mk("Edit", "", () => { payloadDraft = { ...lo }; renderPayloadWindow(); });
      mk("Overwrite", "", () => net.send({ type: "save_payload", aircraftId: def.id, slot: idx, name: sv.name, loadout: payloadDraft || equipped }));
      mk("🗑", "btn-red", () => net.send({ type: "delete_payload", aircraftId: def.id, slot: idx }));
      card.appendChild(row);
      presetsEl.appendChild(card);
    });
    if (saved.length < 5) {
      const card = document.createElement("div"); card.className = "loadout-item";
      card.innerHTML = `<div class="muted" style="font-size:0.62rem; margin-bottom:4px;">Save the layout currently in the editor (middle column) as slot ${saved.length + 1}:</div>`;
      const row = document.createElement("div"); row.className = "pm-row";
      const inp = document.createElement("input"); inp.type = "text"; inp.maxLength = 18; inp.placeholder = `Loadout ${saved.length + 1}`; inp.className = "pm-name";
      inp.onkeydown = (e) => e.stopPropagation(); inp.onkeyup = (e) => e.stopPropagation();
      const b = document.createElement("button"); b.className = "btn btn-green btn-xs"; b.textContent = "💾 Save";
      b.onclick = () => net.send({ type: "save_payload", aircraftId: def.id, slot: saved.length, name: inp.value, loadout: payloadDraft || equipped });
      row.append(inp, b); card.appendChild(row);
      presetsEl.appendChild(card);
    } else {
      const n = document.createElement("div"); n.className = "muted"; n.style.fontSize = "0.62rem"; n.textContent = "All 5 slots are used — overwrite or delete one.";
      presetsEl.appendChild(n);
    }
  }

  // ---- custom builder ----
  const cu = $("pmCustom");
  cu.innerHTML = "";
  const norm = normalizeLoadout(def, payloadDraft);
  payloadDraft = norm.loadout;
  const dd = payloadDraft;
  const stns = getStations(def);
  const hasMsl = (def.irPool?.length || 0) + (def.radPool?.length || 0) > 0;
  if (!payloadBrush || (payloadBrush === "b" && !spec.hasBombs) || (payloadBrush === "i" && !def.irPool?.length) || (payloadBrush === "r" && !def.radPool?.length)) {
    payloadBrush = spec.hasBombs ? "b" : (def.irPool?.length ? "i" : (def.radPool?.length ? "r" : "."));
  }
  const setDraft = (patch, paintedIdx) => {
    const before = payloadDraft;
    const n2 = normalizeLoadout(def, { ...before, ...patch });
    payloadDraft = n2.loadout;
    if (paintedIdx !== undefined && patch.st && n2.loadout.st[paintedIdx] !== patch.st[paintedIdx] && patch.st[paintedIdx] !== ".") {
      $("pmNote").textContent = n2.notes[0] || "That station can't carry this item (weight / type limit).";
    }
    renderPayloadWindow();
  };

  if (stns.length > 0 && (spec.hasBombs || hasMsl)) {
    const hd = document.createElement("div"); hd.className = "pm-h"; hd.style.color = "#94a3b8";
    hd.textContent = "HARDPOINTS — pick an item, then click a station (wings are mirrored)";
    cu.appendChild(hd);

    // item pickers (what each kind of station will hold)
    const mkSelect = (label, kind, curId, allowNone, onPick) => {
      const wrap = document.createElement("div");
      const sel = document.createElement("select");
      sel.disabled = !editable;
      sel.title = label;
      if (allowNone) { const o = document.createElement("option"); o.value = "none"; o.textContent = `${label}: — none —`; sel.appendChild(o); }
      for (const it of items.filter((x) => x.kind === kind)) {
        const st = payloadItemState(def, it);
        const o = document.createElement("option");
        o.value = it.id;
        o.textContent = `${label}: ${it.name} (${it.massKg} kg)` + (st === "owned" ? "" : st === "unlocked" ? "  — buy first" : "  — locked");
        o.disabled = st !== "owned";
        sel.appendChild(o);
      }
      sel.value = curId || (allowNone ? "none" : (items.find((x) => x.kind === kind)?.id || ""));
      sel.onchange = () => onPick(sel.value);
      wrap.appendChild(sel);
      return wrap;
    };
    const brushes = document.createElement("div"); brushes.className = "pm-brushes";
    const addBrush = (ch, label) => {
      const b = document.createElement("button"); b.className = "pm-brush" + (payloadBrush === ch ? " on" : ""); b.textContent = label;
      b.onclick = () => { payloadBrush = ch; renderPayloadWindow(); };
      brushes.appendChild(b);
    };
    if (spec.hasBombs) addBrush("b", "💣 Bomb");
    if (def.irPool?.length) addBrush("i", "🔥 IR");
    if (def.radPool?.length) addBrush("r", "📡 Radar");
    addBrush(".", "✕ Remove");
    cu.appendChild(brushes);
    if (spec.hasBombs) cu.appendChild(mkSelect("💣", "bomb", dd.bomb, Boolean(def.allowCleanBombs), (v) => {
      setDraft({ bomb: v, st: v === "none" ? dd.st.replace(/b/g, ".") : dd.st });
    }));
    if (def.irPool?.length) cu.appendChild(mkSelect("🔥", "ir", dd.ir, false, (v) => setDraft({ ir: v })));
    if (def.radPool?.length) cu.appendChild(mkSelect("📡", "radar", dd.radar, false, (v) => setDraft({ radar: v })));

    // the station diagram: wings left / right (mirrored), fuselage in the middle, belly stations on the fuselage, internal bay below
    const cellEl = (s) => {
      const ch = dd.st[s.i];
      const el = document.createElement("div");
      el.className = "pm-cell" + (ch !== "." ? " " + ch : "");
      el.textContent = ch === "b" ? "💣" : ch === "i" ? "🔥" : ch === "r" ? "📡" : "＋";
      const kinds = s.accepts.map((k) => (k === "bomb" ? "bomb" : k === "ir" ? "IR" : "radar")).join(" / ");
      const wingWhere = { glove: "wing glove (fixed)", tip: "wing-tip rail", over: "over-wing rail", swivel: "swivelling wing pylon" }[s.kind] || ("wing " + (s.pair + 1));
      const kgTxt = s.maxKg >= 99999 ? "any weight" : `up to ${s.maxKg} kg`;
      el.title = `${s.zone === "wing" ? (s.side < 0 ? "Left " : "Right ") + wingWhere : s.zone === "belly" ? "Fuselage station " + (s.pair + 1) : "Internal bay " + (s.pair + 1)} — ${kgTxt} (${kinds})`;
      const small = document.createElement("small"); small.textContent = s.maxKg >= 99999 ? "" : s.maxKg; el.appendChild(small);
      const need = payloadBrush === "b" ? "bomb" : payloadBrush === "i" ? "ir" : payloadBrush === "r" ? "radar" : null;
      const brushKg = payloadBrush === "b" ? (BOMB_TYPES[dd.bomb]?.massKg || 0) : payloadBrush === "i" ? (dd.ir ? missileMassKg(dd.ir) : 0) : payloadBrush === "r" ? (dd.radar ? missileMassKg(dd.radar) : 0) : 0;
      if (need && (!s.accepts.includes(need) || brushKg > s.maxKg)) el.classList.add("off");
      el.onclick = () => {
        if (!editable) return;
        const brush = payloadBrush;
        if (brush !== "." && !s.accepts.includes(brush === "b" ? "bomb" : brush === "i" ? "ir" : "radar")) return;
        const st = dd.st.split("");
        let ids = {};
        if (brush === "b" && dd.bomb === "none") ids = { bomb: items.find((x) => x.kind === "bomb" && payloadItemState(def, x) === "owned")?.id || "none" };
        if (brush === "i" && !dd.ir) ids = { ir: items.find((x) => x.kind === "ir" && payloadItemState(def, x) === "owned")?.id };
        if (brush === "r" && !dd.radar) ids = { radar: items.find((x) => x.kind === "radar" && payloadItemState(def, x) === "owned")?.id };
        const useId = brush === "b" ? (ids.bomb || dd.bomb) : brush === "i" ? (ids.ir || dd.ir) : (ids.radar || dd.radar);
        const useKg = brush === "b" ? (BOMB_TYPES[useId]?.massKg || 0) : useId ? missileMassKg(useId) : 0;
        if (brush !== "." && st[s.i] !== brush && useKg > s.maxKg) { $("pmNote").textContent = `This station only carries up to ${s.maxKg} kg (the item weighs ${useKg} kg).`; return; }
        const v = brush === "." || st[s.i] === brush ? "." : brush;     // clicking the same item again removes it
        st[s.i] = v;
        const m = mirrorOf(stns, s.i); if (m != null) st[m] = v;
        setDraft({ ...ids, st: st.join("") }, s.i);
      };
      return el;
    };
    const plane = document.createElement("div"); plane.className = "pm-plane";
    const wingPairs = stns.filter((s) => s.zone === "wing" && s.side < 0).sort((a, b) => b.pair - a.pair);   // outermost first (nose of the drawing = top)
    const belly = stns.filter((s) => s.zone === "belly");
    const rows = Math.max(wingPairs.length, belly.length, 1);
    const fuse = document.createElement("div"); fuse.className = "pm-fuse"; fuse.style.gridRow = `1 / span ${rows}`;
    for (const s of belly) fuse.appendChild(cellEl(s));
    plane.appendChild(fuse);
    for (let r = 0; r < rows; r++) {
      const sL = wingPairs[r];
      // wing of the model = +X side is the LEFT wing; draw left on the left of the screen
      const left = document.createElement("div"), right = document.createElement("div");
      left.style.gridColumn = 1; right.style.gridColumn = 3; left.style.gridRow = right.style.gridRow = r + 1;
      if (sL) { left.appendChild(cellEl(sL)); right.appendChild(cellEl(stns[mirrorOf(stns, sL.i)])); }
      plane.append(left, right);
    }
    cu.appendChild(plane);
    const bay = stns.filter((s) => s.zone === "bay");
    if (bay.length) {
      const bh = document.createElement("div"); bh.className = "pm-legend"; bh.textContent = "INTERNAL BAY (low drag)";
      const bw = document.createElement("div"); bw.className = "pm-bay";
      for (const s of bay) bw.appendChild(cellEl(s));
      cu.append(bh, bw);
    }
    const lg = document.createElement("div"); lg.className = "pm-legend"; lg.textContent = "number in the corner = max kg of that station";
    cu.appendChild(lg);

    // helpers
    const tools = document.createElement("div"); tools.className = "pm-row";
    const mkBtn = (txt, fn) => { const b = document.createElement("button"); b.className = "btn btn-xs"; b.style.flex = "1"; b.textContent = txt; b.disabled = !editable; b.onclick = fn; tools.appendChild(b); };
    mkBtn("Clear all", () => setDraft({ st: ".".repeat(stns.length) }));
    if (spec.hasBombs) mkBtn("Fill with bombs", () => {
      const bid = dd.bomb !== "none" ? dd.bomb : (items.find((x) => x.kind === "bomb" && payloadItemState(def, x) === "owned")?.id || "none");
      const rest = dd.st.replace(/b/g, ".").split("");
      const full = autoStations(def, 99, 0, 0).split("");
      full.forEach((ch, i) => { if (ch === "b" && rest[i] === ".") rest[i] = "b"; });
      setDraft({ bomb: bid, st: rest.join("") });
    });
    cu.appendChild(tools);

    // weight meter
    const lim = norm.limitKg || 1;
    const meter = document.createElement("div");
    meter.innerHTML = `<div class="mono" style="font-size:0.66rem; margin-bottom:2px;">PAYLOAD ${norm.weightKg - (dd.gun !== "stock" ? GUN_PACKAGES[dd.gun].massKg : 0)} / ${lim} kg</div>
      <div class="pm-meter"><div style="width:${Math.min(100, Math.round(((norm.weightKg - (dd.gun !== "stock" ? GUN_PACKAGES[dd.gun].massKg : 0)) / lim) * 100))}%"></div></div>`;
    cu.appendChild(meter);
  }

  // guns
  if (spec.guns.length > 0) {
    const box = document.createElement("div"); box.className = "loadout-item";
    const sel = document.createElement("select"); sel.disabled = !editable;
    for (const it of items.filter((x) => x.kind === "gun")) {
      const st = payloadItemState(def, it);
      const o = document.createElement("option"); o.value = it.id;
      o.textContent = "🔫 " + it.name + (st === "owned" ? "" : st === "unlocked" ? "  — buy first" : "  — locked");
      o.disabled = st !== "owned"; sel.appendChild(o);
    }
    sel.value = dd.gun;
    sel.onchange = () => setDraft({ gun: sel.value });
    box.appendChild(sel);
    const gi = items.find((it) => it.kind === "gun" && it.id === dd.gun);
    const note = document.createElement("div"); note.className = "mono muted"; note.style.fontSize = "0.6rem";
    note.textContent = gi ? gi.info : "";
    box.appendChild(note);
    if (gi && (gi.cons || (gi.pros && gi.id !== "stock"))) {
      const pc = document.createElement("div"); pc.style.fontSize = "0.6rem"; pc.style.lineHeight = "1.25";
      pc.innerHTML = `<span style="color:#86efac;">+ ${escapeHtml(gi.pros || "")}</span><br><span style="color:#fca5a5;">- ${escapeHtml(gi.cons || "")}</span>`;
      box.appendChild(pc);
    }
    cu.appendChild(box);
  }
  if (stns.length === 0 && spec.guns.length === 0) {
    cu.innerHTML = `<div class="muted" style="font-size:0.72rem;">This aircraft has fixed armament — nothing to customise.</div>`;
  } else {
    const bomb = dd.bomb !== "none" && dd.bombN > 0 ? BOMB_TYPES[dd.bomb] : null;
    const wRatio = clamp((def.mass + (bomb ? dd.bombN * bomb.massKg : 0) + (dd.gun !== "stock" ? GUN_PACKAGES[dd.gun].massKg : 0)) / Math.max(1, def.mass), 1.0, 1.48);
    const agiPct = Math.round((1 / Math.pow(wRatio, 0.72)) * 100);
    const sum = document.createElement("div"); sum.className = "pm-sum";
    sum.innerHTML = `
      <div><b>Loaded:</b> ${dd.bombN} bomb(s) • ${dd.irN} IR • ${dd.radN} radar</div>
      <div><b>Payload:</b> ${norm.weightKg} kg of ${norm.limitKg} kg${spec.bombCapKg ? ` — bombs ${norm.bombKg}/${spec.bombCapKg} kg` : ""}${spec.mslAllowKg ? `, missiles up to ${spec.mslAllowKg} kg` : ""}</div>
      ${norm.pylonsMax > 0 ? `<div><b>Stations used:</b> ${norm.pylonsUsed}/${norm.pylonsMax}</div>` : ""}
      <div><b>Agility until bombs are dropped:</b> ${agiPct}%</div>
      <div class="muted" style="font-size:0.62rem;">A broken wing takes the bombs / missiles hanging on it.</div>
      ${norm.notes.map((x) => `<div style="color:#fbbf24;">${escapeHtml(x)}</div>`).join("")}`;
    cu.appendChild(sum);
    const save = document.createElement("button");
    save.className = "btn btn-green"; save.style.width = "100%";
    const same = sameLoadout(dd, equipped);
    save.textContent = same ? "✔ This loadout is equipped" : "Equip this loadout";
    save.disabled = !editable || same;
    save.onclick = () => net.send({ type: "set_payload", aircraftId: def.id, loadout: dd });
    cu.appendChild(save);
  }

  // ---- items (XP unlock → silver purchase) ----
  const itEl = $("pmItems");
  itEl.innerHTML = "";
  const target = myProfile.itemTargets?.[def.id] || null;
  const order = { bomb: 0, ir: 1, radar: 2, gun: 3 };
  const kindTitle = { bomb: "💣 BOMBS", ir: "🔥 IR MISSILES", radar: "📡 RADAR MISSILES", gun: "🔫 GUN PACKAGES" };
  let lastKind = null;
  for (const it of items.slice().sort((a, b) => order[a.kind] - order[b.kind] || a.xpCost - b.xpCost)) {
    if (it.isDefault && it.kind === "gun") continue;
    if (it.kind !== lastKind) {
      lastKind = it.kind;
      const h = document.createElement("div"); h.className = "pm-h"; h.style.color = "#94a3b8"; h.textContent = kindTitle[it.kind];
      itEl.appendChild(h);
    }
    const st = payloadItemState(def, it);
    const have = myProfile.itemXp?.[def.id]?.[it.key] || 0;
    const pct = it.xpCost > 0 ? Math.min(100, Math.round((have / it.xpCost) * 100)) : 100;
    const card = document.createElement("div");
    card.className = "loadout-item" + (st === "owned" ? " equipped" : "");
    const badge = st === "owned" ? (it.isDefault ? "STANDARD" : "OWNED") : st === "unlocked" ? `${it.price} S` : "LOCKED";
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:5px; align-items:center;">
        <span style="font-weight:900; font-size:0.7rem; color:#f8fafc;">${escapeHtml(it.name)}</span>
        <span class="badge ${st === "owned" ? "badge-green" : st === "unlocked" ? "badge-amber" : "badge-slate"}">${badge}</span>
      </div>
      <div class="mono muted" style="font-size:0.6rem;">${escapeHtml(it.info || "")}</div>
      ${it.pros ? `<div style="font-size:0.6rem; color:#86efac; line-height:1.25;">+ ${escapeHtml(it.pros)}</div>` : ""}
      ${it.cons ? `<div style="font-size:0.6rem; color:#fca5a5; line-height:1.25;">- ${escapeHtml(it.cons)}</div>` : ""}
      ${st === "locked" ? `<div class="pm-bar"><div style="width:${pct}%"></div></div><div class="mono muted" style="font-size:0.58rem;">${have} / ${it.xpCost} XP</div>` : ""}`;
    if (st === "locked") {
      const btn = document.createElement("button");
      const isT = target === it.key;
      btn.className = isT ? "btn btn-green btn-xs" : "btn btn-blue btn-xs";
      btn.style.width = "100%";
      btn.textContent = isT ? "🔬 Researching — click to stop" : "🔬 Direct XP here";
      btn.disabled = !editable;
      btn.onclick = () => net.send({ type: "set_item_target", aircraftId: def.id, itemKey: isT ? null : it.key });
      card.appendChild(btn);
    } else if (st === "unlocked") {
      const btn = document.createElement("button");
      const can = credits >= it.price;
      btn.className = can ? "btn btn-amber btn-xs" : "btn btn-xs";
      btn.style.width = "100%";
      btn.textContent = `Buy (${it.price} Silver)`;
      btn.disabled = !can || !editable;
      btn.onclick = () => net.send({ type: "buy_item", aircraftId: def.id, itemKey: it.key });
      card.appendChild(btn);
    }
    itEl.appendChild(card);
  }
}

$("pmCloseBtn").onclick = closePayloadWindow;
$("payloadModal").addEventListener("mousedown", (e) => { if (e.target === $("payloadModal")) closePayloadWindow(); });
$("openPayloadBtn").onclick = () => { const id = myProfile?.selectedPlane; if (id) openPayloadWindow(id); };
$("briefOpenPayloadBtn").onclick = () => openPayloadWindow(myAircraftId);

function renderSkinsListInto(sectionEl, listEl, acDef, isDev, credits, disabled) {
  const skins = AIRCRAFT_SKINS[acDef.id] || [];
  if (skins.length === 0) {
    sectionEl.classList.add("hidden");
    return;
  }
  sectionEl.classList.remove("hidden");
  listEl.innerHTML = "";

  const ownedSkins = myProfile?.ownedSkins?.[acDef.id] || [];
  const activeSkin = getEquippedSkinForPlane(myProfile, acDef.id);

  const allOptions = [
    { id: "default", name: "Factory Standard", price: 0, colorBase: acDef.colorBase, colorAccent: acDef.colorAccent },
    ...skins
  ];

  for (const sk of allOptions) {
    const isEq = activeSkin === sk.id;
    const isOwned = isDev || sk.id === "default" || ownedSkins.includes(sk.id);
    const item = document.createElement("div");
    item.className = "loadout-item" + (isEq ? " equipped" : "");
    item.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:5px;">
        <span style="display:flex; align-items:center; font-weight:800; font-size:0.71rem; color:#f8fafc;">
          <span class="skin-swatch"><span style="background:${sk.colorBase};"></span><span style="background:${sk.colorAccent};"></span></span>
          ${escapeHtml(sk.name)}
        </span>
        <span class="badge ${isEq ? "badge-green" : isOwned ? "badge-slate" : "badge-amber"}">${isEq ? "APPLIED" : isOwned ? "OWNED" : `${sk.price} S`}</span>
      </div>
    `;

    if (!isEq) {
      const btn = document.createElement("button");
      btn.style.width = "100%";
      if (isOwned) {
        btn.className = "btn btn-blue btn-xs";
        btn.textContent = "Apply Camouflage";
        btn.disabled = disabled;
        btn.onclick = () => net.send({ type: "equip_skin", aircraftId: acDef.id, skinId: sk.id });
      } else {
        const canAfford = credits >= sk.price;
        btn.className = canAfford ? "btn btn-amber btn-xs" : "btn btn-xs";
        btn.textContent = `Buy Skin (${sk.price} Silver)`;
        btn.disabled = !canAfford || disabled;
        btn.onclick = () => net.send({ type: "buy_skin", aircraftId: acDef.id, skinId: sk.id });
      }
      item.appendChild(btn);
    }

    listEl.appendChild(item);
  }
}

function renderLoadoutAndSkinsPanel(eqDef) {
  if (!myProfile || !eqDef) return;
  const isDev = Boolean(myProfile.isDev);
  const credits = myProfile.credits || 0;
  $("loadoutPlaneShort").textContent = eqDef.name.slice(0, 18).toUpperCase();

  renderPayloadSummary($("payloadSummaryBox"), eqDef);
  $("openPayloadBtn").classList.toggle("hidden", false);
  if (payloadOpenFor) renderPayloadWindow();

  renderSkinsListInto($("skinsSection"), $("skinsList"), eqDef, isDev, credits, inQueue);
}

// ==================== PRE-MATCH BRIEFING SCREEN (MAP + PAYLOAD + CAMO + READY BUTTON) ====================
function renderBriefingScreen() {
  if (!inMatch || !waitingDeploy) return;
  const mapDef = getMapDef(currentMapId);
  const acDef = AIRCRAFT[myAircraftId] || AIRCRAFT.sopwith_camel;
  const isDev = Boolean(myProfile?.isDev);
  const credits = myProfile?.credits || 0;

  $("briefMapTitle").textContent = mapDef.name.toUpperCase();
  const teamBadge = $("briefTeamBadge");
  teamBadge.textContent = myTeam === "blue" ? "BLUE SQUADRON" : "RED SQUADRON";
  teamBadge.className = myTeam === "blue" ? "badge badge-blue" : "badge badge-red";

  const modeBadge = $("briefModeBadge");
  const tierStr = formatTierRange(matchTierMin, matchTierMax);
  const bwx = WEATHER[matchWeatherId] || WEATHER.partly, btod = TIME_OF_DAY[matchTimeId] || TIME_OF_DAY.noon;
  modeBadge.textContent = (matchIsBotMode ? `BOTS 60% • ${tierStr}` : `PVP • ${tierStr}`) + ` • ${bwx.icon} ${bwx.name} • ${btod.icon} ${btod.name}`;
  modeBadge.className = matchIsBotMode ? "badge badge-amber" : "badge badge-slate";

  const styleTxt = mapDef.mountainous ? "Mountainous" : "Flat";
  const waterTxt = mapDef.waterLevel !== null && mapDef.waterLevel !== undefined ? " • Water Hazard" : "";
  $("briefMapMeta").textContent = `${mapDef.region} (${mapDef.biome.toUpperCase()} • ${styleTxt}${waterTxt}) — ${mapDef.desc}`;
  $("briefCreditsTxt").textContent = `${credits} SILVER`;
  $("briefAircraftTxt").textContent = `${acDef.name.toUpperCase()} (T-${TIER_ROMAN[acDef.tier]})`;

  renderBriefingTacticalMap($("briefMapCanvas"), currentMapId, myTeam, matchTierMax);

  let spawnTxt = "Runway Takeoff — Protected by 4 friendly Airfield AAA batteries.";
  if (acDef.roleClass === "bomber") {
    spawnTxt = acDef.isJet && acDef.tier >= 7
      ? `Deep High-Speed Jet Bomber Airspawn — Starts far behind friendly runway at high altitude (scales with speed).`
      : `High-Altitude Bomber Airspawn — Starts airborne heading toward the 4 enemy strategic bases.`;
  } else if (acDef.roleClass === "interceptor") {
    spawnTxt = acDef.isJet && acDef.tier >= 7
      ? `Deep Supersonic Interceptor Airspawn — Starts behind friendly jet bombers based on top speed.`
      : `Interceptor Airspawn — Starts airborne to climb and intercept enemy aircraft.`;
  }
  $("briefSpawnInfoTxt").textContent = `📍 Deployment: ${spawnTxt}`;

  const eqLoadB = myProfile ? resolveOwnedLoadout(myProfile, acDef) : null;
  const nB = eqLoadB ? normalizeLoadout(acDef, eqLoadB) : null;
  const bMain = eqLoadB && eqLoadB.bomb !== "none" && eqLoadB.bombN > 0 ? BOMB_TYPES[eqLoadB.bomb] : null;
  const bMass = bMain ? eqLoadB.bombN * bMain.massKg : 0;
  const wRatio = clamp((acDef.mass + bMass) / Math.max(1, acDef.mass), 1.0, 1.48);
  const agiPct = Math.round((1 / Math.pow(wRatio, 0.72)) * 100);
  const wEl = $("briefWeightImpactTxt");
  if (bMain) {
    wEl.textContent = `⚖ Ordnance Load: ${eqLoadB.bombN}x ${bMain.name} (+${bMass} kg) • Agility ${agiPct}% until dropped (Takeoff protected)`;
    wEl.style.color = agiPct < 84 ? "#fb923c" : "#fde68a";
  } else {
    wEl.textContent = "⚖ Ordnance Load: Clean Airframe (0 kg extra bomb weight • 100% Speed & Agility)";
    wEl.style.color = "#4ade80";
  }
  renderPayloadSummary($("briefPayloadSummaryBox"), acDef);
  if (payloadOpenFor) renderPayloadWindow();

  renderSkinsListInto($("briefSkinsBox"), $("briefSkinsList"), acDef, isDev, credits, false);
}

$("briefReadyBtn").onclick = () => {
  if (!inMatch || !waitingDeploy) return;
  SFX.unlock();
  $("briefReadyBtn").disabled = true;
  $("briefReadyBtn").textContent = "✔ READY";
  briefReadied = true;
  net.send({ type: "deploy_plane" });
  tryLockPointer();          // this click is the user gesture that lets the browser grab the mouse: the sortie then starts with the mouse already captured
};

$("briefLeaveBtn").onclick = () => {
  net.send({ type: "leave_match" });
};

// ==================== FULL 3D HANGAR & OWNED AIRCRAFT BOTTOM DOCK (TIERS I–X) ====================
function renderHangarDockFilters() {
  const nEl = $("hangarNationFilter");
  nEl.innerHTML = "";
  const natList = [{ id: "all", label: "ALL", flag: "🌍" }, ...NATIONS];
  for (const nat of natList) {
    const b = document.createElement("button");
    b.className = hangarFilterNation === nat.id ? "btn btn-amber btn-sm" : "btn btn-sm";
    b.textContent = nat.id === "all" ? "🌍 ALL" : nat.flag;
    b.title = nat.label;
    b.onclick = () => { hangarFilterNation = nat.id; renderHangar(); };
    nEl.appendChild(b);
  }

  const tEl = $("hangarTierFilter");
  tEl.innerHTML = "";
  for (const t of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const b = document.createElement("button");
    b.className = hangarFilterTier === t ? "btn btn-blue btn-sm" : "btn btn-sm";
    b.textContent = t === 0 ? "ALL" : `T-${TIER_ROMAN[t]}`;
    b.onclick = () => { hangarFilterTier = t; renderHangar(); };
    tEl.appendChild(b);
  }

  const cEl = $("hangarClassFilter");
  cEl.innerHTML = "";
  const clsList = [{ id: "all", short: "ALL" }, ...CLASSES];
  for (const cl of clsList) {
    const b = document.createElement("button");
    b.className = hangarFilterClass === cl.id ? "btn btn-green btn-sm" : "btn btn-sm";
    b.textContent = cl.short;
    b.onclick = () => { hangarFilterClass = cl.id; renderHangar(); };
    cEl.appendChild(b);
  }
}

function renderHangar() {
  if (!myProfile) return;
  const isDev = Boolean(myProfile.isDev);
  const unlocked = Array.isArray(myProfile.unlocked) ? myProfile.unlocked : ["sopwith_camel"];
  const brokenMap = myProfile.broken || {};
  const equippedId = AIRCRAFT[myProfile.selectedPlane] ? myProfile.selectedPlane : unlocked[0];
  const eqDef = AIRCRAFT[equippedId] || AIRCRAFT.sopwith_camel;
  const eqNat = getNationInfo(eqDef.nation);
  const eqBrokenBill = isDev ? 0 : (brokenMap[eqDef.id] || 0);

  $("hangarPilotName").textContent = String(myName || "PLAYER").toUpperCase();
  $("hangarDevBadge").classList.toggle("hidden", !isDev);
  $("openAdminBtn")?.classList.toggle("hidden", !isDev);
  $("hangarCredits").textContent   = `${myProfile.credits || 0} SILVER`;
  $("hangarStats").textContent     = `${myProfile.kills || 0} Kills • ${myProfile.assists || 0} Assists • ${myProfile.wins || 0} Wins • ${myProfile.basesDestroyed || 0} Bases`;

  $("selPlaneName").textContent   = eqDef.name.toUpperCase();
  $("selPlaneRole").textContent   = `${eqDef.era} • ${eqDef.role}`;
  $("selPlaneTier").textContent   = `TIER ${TIER_ROMAN[eqDef.tier]}${eqDef.isJet ? " JET" : ""}`;
  $("selPlaneTier").className     = eqDef.isJet ? "badge badge-cyan" : "badge badge-amber";
  $("selPlaneClass").textContent  = getClassLabel(eqDef.roleClass).toUpperCase();
  $("selPlaneNation").textContent = `${eqNat.flag} ${eqNat.label.toUpperCase()}`;
  $("selPlaneMults").textContent  = `${eqDef.xpMult}x XP • ${eqDef.silverMult}x SILVER`;

  const plo = resolveOwnedLoadout(myProfile, eqDef);
  const mslParts = [];
  if (plo.irN > 0 && plo.ir) mslParts.push(`${plo.irN}x ${MISSILE_TYPES[plo.ir]?.name || "IR"}`);
  if (plo.radN > 0 && plo.radar) mslParts.push(`${plo.radN}x ${MISSILE_TYPES[plo.radar]?.name || "Radar"}`);
  if (eqDef.flares > 0) mslParts.push(`${eqDef.flares} Flares`);
  const mslStr  = mslParts.length ? ` • 🚀 ${mslParts.join(" / ")}` : "";
  const bombStr = plo.bomb !== "none" && plo.bombN > 0 ? ` • 💣 ${plo.bombN}x ${BOMB_TYPES[plo.bomb]?.name} (${plo.bombN * BOMB_TYPES[plo.bomb].massKg}kg)` : "";
  const gunStr  = (eqDef.gunners?.length || 0) > 0 ? ` • 🎯 ${eqDef.gunners.length} Turret(s)` : "";
  $("selPlaneArmament").textContent = `Armament: ${plo.gun !== "stock" && GUN_PACKAGES[plo.gun] ? GUN_PACKAGES[plo.gun].name : eqDef.weaponName}${mslStr}${bombStr}${gunStr}`;

  const machMax = (eqDef.maxSpeed / HA_CONFIG.machSpeed).toFixed(2);
  const qStats = [
    ["Max Speed", `${Math.round(eqDef.maxSpeed * 3.6)} km/h (M${machMax})`],
    ["Stall", `${Math.round(eqDef.stallSpeed * 3.6)} km/h`],
    ["Armor", `${eqDef.maxHp} HP`],
    ["Turn", `${eqDef.pitchRate.toFixed(2)} rad/s`],
    ["Propulsion", eqDef.afterburner ? "Afterburner Jet" : eqDef.isJet ? "Early Turbojet" : "Propeller"],
    ["Max Repair", isDev || eqDef.starter ? "FREE" : `${eqDef.repairCost} S`]
  ];
  $("selPlaneQuickStats").innerHTML = qStats.map(([k, v]) => `
    <div class="stat-mini-item">
      <span class="muted">${k}</span>
      <span class="mono" style="font-weight:800; color:#f8fafc;">${v}</span>
    </div>
  `).join("");

  const brokenBox = $("selBrokenBox");
  if (eqBrokenBill > 0) {
    brokenBox.classList.remove("hidden");
    $("selBrokenCostTxt").textContent = `Repair required: ${eqBrokenBill} Silver (Aircraft disabled until repaired)`;
    const repBtn = $("repairSelectedBtn");
    repBtn.disabled = (myProfile.credits || 0) < eqBrokenBill || inQueue;
    repBtn.textContent = (myProfile.credits || 0) >= eqBrokenBill
      ? `🔧 Repair Now (${eqBrokenBill} Silver)`
      : `Need ${eqBrokenBill} Silver (Fly a free starter!)`;
    repBtn.onclick = () => net.send({ type: "repair_plane", aircraftId: eqDef.id });
  } else {
    brokenBox.classList.add("hidden");
  }

  const resTargetId = myProfile.researchTargets?.[eqDef.nation] || null;
  const resTarget = resTargetId ? AIRCRAFT[resTargetId] : null;
  if (isDev) {
    $("selResearchName").textContent = "DEV ACCOUNT — All Aircraft, Bombs, Missiles & Skins Unlocked!";
    $("selResearchTxt").textContent  = "100%";
    $("selResearchBar").style.width  = "100%";
  } else if (resTarget && !myProfile.researched?.includes(resTarget.id)) {
    const curXp = myProfile.researchXp?.[resTarget.id] || 0;
    const pct = clamp((curXp / Math.max(1, resTarget.xpCost)) * 100, 0, 100);
    const eff = calcResearchEfficiency(eqDef, resTarget);
    $("selResearchName").textContent = `${resTarget.name} (T-${TIER_ROMAN[resTarget.tier]} • ${Math.round(eff.eff * 100)}% XP eff)`;
    $("selResearchTxt").textContent  = `${curXp} / ${resTarget.xpCost} XP`;
    $("selResearchBar").style.width  = `${Math.round(pct)}%`;
  } else {
    $("selResearchName").textContent = `Open Tech Tree to pick ${eqNat.label} research`;
    $("selResearchTxt").textContent  = "IDLE";
    $("selResearchBar").style.width  = "0%";
  }

  const squadMaxTier = currentSquad
    ? Math.max(...(currentSquad.members || []).map((m) => m.tier || 1), eqDef.tier || 1)
    : (eqDef.tier || 1);
  const tMin = Math.max(1, squadMaxTier - 1);
  const tMax = Math.min(HA_CONFIG.maxTier, squadMaxTier + 1);
  $("hangarTierBracketTxt").textContent =
    `Matchmaking: ${formatTierRange(tMin, tMax)} (${squadMaxTier >= 5 ? "Jet Era" : "Prop Era"}) • 4 Bases + Airfield AAA.`;

  const isSquadMemberNotLeader = Boolean(currentSquad && !currentSquad.isLeader);
  const squadHasBlocker = Boolean(currentSquad && (currentSquad.members || []).some((m) => m.broken || m.inMatch));
  const squadCount = currentSquad ? (currentSquad.members?.length || 1) : 1;

  $("queueBtn").textContent   = squadCount > 1 ? `⚔ Squad PvP (${squadCount})` : "⚔ PvP Battle";
  $("botModeBtn").textContent = squadCount > 1 ? `🤖 Squad vs Bots (${squadCount})` : "🤖 vs Bots (60%)";
  $("queueBtn").disabled      = inQueue || eqBrokenBill > 0 || isSquadMemberNotLeader || squadHasBlocker;
  $("botModeBtn").disabled    = inQueue || eqBrokenBill > 0 || isSquadMemberNotLeader || squadHasBlocker;
  const mapSel = $("mapSelect");
  if (mapSel) mapSel.disabled = inQueue || isSquadMemberNotLeader;
  const timeSel = $("timeSelect");
  if (timeSel) timeSel.disabled = inQueue || isSquadMemberNotLeader;

  renderSquadPanel();
  renderLoadoutAndSkinsPanel(eqDef);
  renderHangarDockFilters();

  const ownedList = unlocked
    .map((id) => AIRCRAFT[id])
    .filter(Boolean)
    .filter((a) => hangarFilterNation === "all" || a.nation === hangarFilterNation)
    .filter((a) => hangarFilterTier === 0 || a.tier === hangarFilterTier)
    .filter((a) => hangarFilterClass === "all" || a.roleClass === hangarFilterClass)
    .sort((a, b) => a.tier - b.tier || a.nation.localeCompare(b.nation) || a.stepIdx - b.stepIdx);

  $("ownedCountTxt").textContent = `${ownedList.length} / ${unlocked.length} Owned`;

  const strip = $("ownedAircraftStrip");
  strip.innerHTML = "";
  if (ownedList.length === 0) {
    strip.innerHTML = `<div class="muted" style="padding:14px; font-size:0.76rem;">No owned aircraft match these filters. Open the Tech Tree to research more!</div>`;
  } else {
    for (const ac of ownedList) {
      const nat = getNationInfo(ac.nation);
      const isEq = ac.id === equippedId;
      const bill = isDev ? 0 : (brokenMap[ac.id] || 0);
      const card = document.createElement("div");
      card.className = "owned-card" + (ac.isJet ? " jet-card" : "") + (isEq ? " equipped" : "") + (bill > 0 ? " broken" : "");
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
          <span style="font-weight:900; font-size:0.75rem; color:#f8fafc; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${nat.flag} ${escapeHtml(ac.name)}</span>
          <span class="badge ${ac.isJet ? "badge-cyan" : "badge-slate"}">T-${TIER_ROMAN[ac.tier]}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.64rem;">
          <span class="muted">${escapeHtml(getClassLabel(ac.roleClass))}</span>
          <span class="badge ${bill > 0 ? "badge-red" : isEq ? "badge-amber" : ac.premium ? "badge-gold" : ac.starter ? "badge-green" : "badge-blue"}">
            ${bill > 0 ? `BROKEN ${bill}S` : isEq ? "ACTIVE" : ac.premium ? "PREM" : ac.starter ? "FREE" : "READY"}
          </span>
        </div>
      `;
      card.onclick = () => {
        if (inQueue) return;
        net.send({ type: "select_plane", aircraftId: ac.id });
      };
      strip.appendChild(card);
    }
  }

  if (techTreeOpen) renderTechTree();
}

// ==================== DEDICATED NATIONAL TECH TREE (TIERS I–X) + CORNER 3D HOVER PREVIEW ====================
function showTreeHoverPreview(ac) {
  hoveredTreePlaneId = ac.id;
  hoverPreviewYaw = 0.65;
  const box = $("ttHoverPreview");
  box.classList.remove("hidden");

  const nat = getNationInfo(ac.nation);
  $("ttPrevName").textContent = `${nat.flag} ${ac.name}`;

  const badges = [
    `<span class="badge ${ac.isJet ? "badge-cyan" : "badge-slate"}">TIER ${TIER_ROMAN[ac.tier]}${ac.isJet ? " JET" : ""}</span>`,
    `<span class="badge badge-blue">${escapeHtml(getClassLabel(ac.roleClass))}</span>`
  ];
  if (ac.premium) badges.push(`<span class="badge badge-gold">★ PREMIUM $${ac.realPriceUsd.toFixed(2)}</span>`);
  else if (ac.starter) badges.push(`<span class="badge badge-green">FREE STARTER</span>`);
  if ((AIRCRAFT_SKINS[ac.id] || []).length > 0) badges.push(`<span class="badge badge-green">🎨 SKINS</span>`);
  $("ttPrevBadges").innerHTML = badges.join("");

  const mslArr = [];
  if (ac.irMissileCount > 0) mslArr.push(`${ac.irMissileCount}x IR`);
  if (ac.radarMissileCount > 0) mslArr.push(`${ac.radarMissileCount}x Radar`);
  if (ac.flares > 0) mslArr.push(`${ac.flares} Flares`);
  const mslLine  = mslArr.length ? `<br><b>Missiles:</b> <span style="color:#38bdf8;">${mslArr.join(" • ")}</span>` : "";
  const bombLine = (ac.bombPool?.length || 0) > 0 ? `<br><b>Bomb Capacity:</b> up to ${ac.bombCapacityKg} kg (${ac.bombPool.length} types)` : "";
  const gunLine  = (ac.gunners?.length || 0) > 0 ? `<br><b>Gunners:</b> ${ac.gunners.length} Turret(s)` : "";
  const repLine  = ac.starter ? "FREE" : `${ac.repairCost} Silver max`;
  const machMax  = (ac.maxSpeed / HA_CONFIG.machSpeed).toFixed(2);

  $("ttPrevStats").innerHTML = `
    <b>Speed:</b> ${Math.round(ac.maxSpeed * 3.6)} km/h (M${machMax})<br>
    <b>Armor:</b> ${ac.maxHp} HP • <b>Turn:</b> ${ac.pitchRate.toFixed(2)} rad/s<br>
    <b>Weapons:</b> ${escapeHtml(ac.weaponName)}${mslLine}${bombLine}${gunLine}<br>
    <b>Multipliers:</b> <span style="color:#4ade80;">${ac.xpMult}x XP</span> • <span style="color:#fbbf24;">${ac.silverMult}x Silver</span><br>
    <b>Repair Cost:</b> ${repLine}
  `;
}

function hideTreeHoverPreview() {
  hoveredTreePlaneId = null;
  hideEl("ttHoverPreview");
}

function buildTechTreeNode(ac, unlockedSet, researchedSet, researchXpMap, brokenMap, activeTargetId, equippedId, isDev) {
  const isOwned      = isDev || unlockedSet.has(ac.id);
  const isResearched = isDev || researchedSet.has(ac.id);
  const isEquipped   = equippedId === ac.id;
  const isActiveRes  = !isDev && activeTargetId === ac.id && !isResearched && !isOwned;
  const brokenBill   = isDev ? 0 : (brokenMap[ac.id] || 0);
  const prevOwned    = !ac.prevId || isDev || unlockedSet.has(ac.prevId);
  const curXp        = researchXpMap[ac.id] || 0;
  const xpPct        = ac.xpCost > 0 ? clamp((curXp / ac.xpCost) * 100, 0, 100) : 100;

  const node = document.createElement("div");
  let cls = "tt-node" + (ac.isJet ? " jet-node" : "");
  if (ac.premium) cls += " premium" + (isEquipped ? " equipped" : "");
  else if (brokenBill > 0) cls += " broken";
  else if (isOwned) cls += " owned" + (isEquipped ? " equipped" : "");
  else if (isResearched) cls += " researched";
  else if (isActiveRes) cls += " researching";
  else if (!prevOwned) cls += " locked";
  node.className = cls;

  let statusBadge = "";
  if (ac.premium && !isDev) statusBadge = `<span class="badge badge-gold">$${ac.realPriceUsd.toFixed(2)}</span>`;
  else if (brokenBill > 0) statusBadge = `<span class="badge badge-red">BROKEN</span>`;
  else if (isEquipped) statusBadge = `<span class="badge badge-amber">EQUIPPED</span>`;
  else if (isOwned) statusBadge = `<span class="badge ${ac.premium ? "badge-gold" : "badge-green"}">${ac.premium ? "DEV PREM" : ac.starter ? "FREE" : "OWNED"}</span>`;
  else if (isResearched) statusBadge = `<span class="badge badge-amber">BUY ${ac.price}S</span>`;
  else if (isActiveRes) statusBadge = `<span class="badge badge-blue">RESEARCHING</span>`;
  else if (prevOwned) statusBadge = `<span class="badge badge-slate">${ac.xpCost} XP</span>`;
  else statusBadge = `<span class="badge badge-slate">🔒 LOCKED</span>`;

  const mslTag = (ac.irMissileCount || ac.radarMissileCount) ? ` • 🚀${(ac.irMissileCount || 0) + (ac.radarMissileCount || 0)}` : "";
  const bombTag = (ac.bombPool?.length || 0) > 0 ? ` • 💣` : "";
  const skinTag = (AIRCRAFT_SKINS[ac.id] || []).length > 0 ? " • 🎨" : "";
  const extraInfo = ac.premium
    ? `<div style="font-size:0.65rem; color:#fde68a;">${ac.xpMult}x XP • ${ac.silverMult}x Silver • ${escapeHtml(getClassLabel(ac.roleClass))}${bombTag}${mslTag}${skinTag}</div>`
    : `<div class="muted" style="font-size:0.64rem;">${Math.round(ac.maxSpeed * 3.6)} km/h • ${ac.maxHp} HP${bombTag}${mslTag}${skinTag}</div>`;

  let progressHtml = "";
  if (!isDev && !ac.premium && !ac.starter && !isOwned) {
    progressHtml = `
      <div style="display:flex; justify-content:space-between; font-size:0.62rem; color:#93c5fd;">
        <span>Research</span>
        <span class="mono">${isResearched ? "COMPLETE" : `${curXp}/${ac.xpCost} XP`}</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${isResearched ? 100 : Math.round(xpPct)}%; background:${isResearched ? "#f59e0b" : "#38bdf8"};"></div></div>
    `;
  }

  node.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:5px;">
      <span style="font-weight:900; font-size:0.76rem; color:#f8fafc;">${escapeHtml(ac.name)}</span>
      <div style="display:flex; gap:4px; align-items:center;">
        <span class="badge ${ac.isJet ? "badge-cyan" : "badge-slate"}">T-${TIER_ROMAN[ac.tier]}</span>
        ${statusBadge}
      </div>
    </div>
    ${extraInfo}
    ${progressHtml}
  `;

  const actBtn = document.createElement("button");
  actBtn.style.width = "100%";
  actBtn.style.marginTop = "2px";

  if (ac.premium && !isDev) {
    actBtn.className = "btn btn-amber btn-sm";
    actBtn.textContent = `★ $${ac.realPriceUsd.toFixed(2)} — Coming Soon`;
    actBtn.onclick = () => net.send({ type: "premium_info", aircraftId: ac.id });
  } else if (brokenBill > 0) {
    actBtn.className = "btn btn-red btn-sm";
    actBtn.textContent = `🔧 Repair (${brokenBill} Silver)`;
    actBtn.disabled = (myProfile.credits || 0) < brokenBill;
    actBtn.onclick = () => net.send({ type: "repair_plane", aircraftId: ac.id });
  } else if (isEquipped) {
    actBtn.className = "btn btn-green btn-sm";
    actBtn.textContent = "Selected in Hangar";
    actBtn.disabled = true;
  } else if (isOwned) {
    actBtn.className = "btn btn-blue btn-sm";
    actBtn.textContent = "Select for Sortie";
    actBtn.disabled = inQueue;
    actBtn.onclick = () => net.send({ type: "select_plane", aircraftId: ac.id });
  } else if (isResearched) {
    const canAfford = (myProfile.credits || 0) >= ac.price;
    actBtn.className = canAfford ? "btn btn-amber btn-sm" : "btn btn-sm";
    actBtn.textContent = `Purchase (${ac.price} Silver)`;
    actBtn.disabled = !canAfford || inQueue;
    actBtn.onclick = () => net.send({ type: "buy_plane", aircraftId: ac.id });
  } else if (isActiveRes) {
    actBtn.className = "btn btn-sm";
    actBtn.textContent = "Active Research Target";
    actBtn.disabled = true;
  } else if (prevOwned) {
    actBtn.className = "btn btn-blue btn-sm";
    actBtn.textContent = `Start Research (${ac.xpCost} XP)`;
    actBtn.onclick = () => net.send({ type: "set_research", aircraftId: ac.id });
  } else {
    const prevName = AIRCRAFT[ac.prevId]?.name || "previous aircraft";
    actBtn.className = "btn btn-sm";
    actBtn.textContent = `Buy ${prevName} First`;
    actBtn.disabled = true;
  }

  node.appendChild(actBtn);
  node.addEventListener("mouseenter", () => showTreeHoverPreview(ac));
  node.addEventListener("mouseleave", () => {
    if (hoveredTreePlaneId === ac.id) hideTreeHoverPreview();
  });

  return node;
}

function renderTechTree() {
  if (!myProfile) return;
  const isDev = Boolean(myProfile.isDev);
  $("ttCreditsTxt").textContent = `${myProfile.credits || 0} SILVER`;

  const tabsEl = $("ttNationTabs");
  tabsEl.innerHTML = "";
  for (const nat of NATIONS) {
    const btn = document.createElement("button");
    btn.className = techTreeNation === nat.id ? "btn btn-amber btn-sm" : "btn btn-sm";
    btn.textContent = `${nat.flag} ${nat.label}`;
    btn.onclick = () => {
      techTreeNation = nat.id;
      hideTreeHoverPreview();
      renderTechTree();
    };
    tabsEl.appendChild(btn);
  }

  const unlockedSet   = new Set(myProfile.unlocked || []);
  const researchedSet = new Set(myProfile.researched || []);
  const researchXpMap = myProfile.researchXp || {};
  const brokenMap     = myProfile.broken || {};
  const equippedId    = myProfile.selectedPlane || "sopwith_camel";
  const activeTarget  = myProfile.researchTargets?.[techTreeNation] || null;
  const activeDef     = activeTarget ? AIRCRAFT[activeTarget] : null;
  const natInfo       = getNationInfo(techTreeNation);

  if (isDev) {
    $("ttActiveResearchTxt").textContent =
      `★ DEV ACCOUNT — All ${AIRCRAFT_LIST.length} Props, Supersonic Jets, Bombs, Missiles & Skins Unlocked across all 6 Nations!`;
  } else if (activeDef && !researchedSet.has(activeDef.id)) {
    const cur = researchXpMap[activeDef.id] || 0;
    $("ttActiveResearchTxt").textContent =
      `${natInfo.flag} Active ${natInfo.label} Research: ${activeDef.name} (${cur} / ${activeDef.xpCost} XP) — Fly ${natInfo.label} aircraft to earn XP!`;
  } else {
    $("ttActiveResearchTxt").textContent =
      `${natInfo.flag} ${natInfo.label} Tech Tree — Click "Start Research" on any unlocked tier node (must buy previous aircraft first).`;
  }

  const cols = getNationTreeColumns(techTreeNation);
  const colMap = [
    ["ttColFighter",     cols.fighter,     true],
    ["ttColInterceptor", cols.interceptor, true],
    ["ttColBomber",      cols.bomber,      true],
    ["ttColPremium",     cols.premium,     false]
  ];

  for (const [domId, list, showArrows] of colMap) {
    const container = $(domId);
    container.innerHTML = "";
    let jetDividerShown = false;

    list.forEach((ac, idx) => {
      if (ac.tier >= 5 && !jetDividerShown) {
        jetDividerShown = true;
        const banner = document.createElement("div");
        banner.className = "tt-era-banner";
        banner.textContent = "⚡ JET ERA (TIERS V–X) ⚡";
        container.appendChild(banner);
      }
      if (showArrows && idx >= 2) {
        const arr = document.createElement("div");
        arr.className = "tt-arrow";
        arr.textContent = "▼";
        container.appendChild(arr);
      }
      container.appendChild(
        buildTechTreeNode(ac, unlockedSet, researchedSet, researchXpMap, brokenMap, activeTarget, equippedId, isDev)
      );
    });
  }
}

$("openTechTreeBtn").onclick = () => {
  const eqDef = AIRCRAFT[myProfile?.selectedPlane];
  if (eqDef && eqDef.nation) techTreeNation = eqDef.nation;
  techTreeOpen = true;
  showEl("techTreeModal");
  renderTechTree();
};

$("closeTechTreeBtn").onclick = () => {
  techTreeOpen = false;
  hideTreeHoverPreview();
  hideEl("techTreeModal");
};
// ==================== QUEUE, AUDIO & HANGAR TRANSITIONS ====================
function updateQueueUI(msg) {
  inQueue = Boolean(msg.inQueue);
  $("queueBtn").classList.toggle("hidden", inQueue);
  $("botModeBtn").classList.toggle("hidden", inQueue);
  $("queueStatusBox").classList.toggle("hidden", !inQueue);
  if (inQueue) {
    const tMin = msg.tierMin || 1;
    const tMax = msg.tierMax || 2;
    $("queueTierTxt").textContent    = formatTierRange(tMin, tMax);
    const devFound = msg.playersFound != null;                          // the server only tells the DEV how many real pilots are queued
    $("queuePlayersTxt").textContent = devFound ? `PILOTS: ${msg.playersFound} / ${msg.maxPlayers || 10}` : "SEARCHING FOR PILOTS...";
    $("queueTimerTxt").textContent   = `MATCH STARTS IN ${fmtMMSS(msg.remainingSec)}`;
    if (matchLoadingActive) { loadingWasQueued = true; $("matchLoadingSub").textContent = devFound ? `Searching for pilots ${msg.playersFound}/${msg.maxPlayers || 10} • match starts in ${fmtMMSS(msg.remainingSec)}` : `Searching for pilots • match starts in ${fmtMMSS(msg.remainingSec)}`; }
    const cancelBtn = $("queueCancelBtn");
    if (cancelBtn) cancelBtn.disabled = Boolean(currentSquad && !currentSquad.isLeader);
  }
  if (!inQueue && matchLoadingActive && loadingWasQueued && !inMatch) hideMatchLoading(true);      // queue left / cancelled
  renderHangar();
}

$("queueBtn").onclick = () => {
  SFX.unlock();
  showMatchLoading("LOADING BATTLE...", "Looking for pilots");
  net.send({ type: "queue_join", mapId: selectedMapId, weather: selectedWeather });
};
$("queueCancelBtn").onclick = () => net.send({ type: "queue_leave" });
$("matchLoadingCancel").onclick = () => { if (inQueue || loadingWasQueued) net.send({ type: "queue_leave" }); hideMatchLoading(true); };
$("botModeBtn").onclick = () => {
  SFX.unlock();
  showMatchLoading("LOADING BATTLE...", "Preparing the theater");
  net.send({ type: "start_bot_mode", mapId: selectedMapId, weather: selectedWeather, time: selectedTime });
};

function toggleAudioMute() {
  const m = SFX.toggleMute();
  $("hangarMuteBtn").textContent = m ? "Muted" : "SFX On";
  $("hudMuteBtn").textContent    = m ? "Muted" : "SFX";
}
$("hangarMuteBtn").onclick = toggleAudioMute;
$("hudMuteBtn").onclick    = toggleAudioMute;

function clearAllWorldMarkers() {
  const eLayer = $("enemyMarkersLayer");
  if (eLayer) eLayer.innerHTML = "";
  markerPool.clear();

  const bLayer = $("baseMarkersLayer");
  if (bLayer) bLayer.innerHTML = "";
  baseMarkerPool.clear();
}

function enterHangarView() {
  inMatch = false;
  matchLoadingActive = false; hideEl("matchLoading"); briefCountdownEnd = 0; briefReadied = false;
  dockSettingsButton("hangar");
  waitingDeploy = false;
  latestFrame = null;
  localPred = null;
  predHistory.length = 0;
  matchRoster.clear();
  matchBasesMeta = [];
  sonicBoomState.clear();
  firing = false;
  gunnerMode = false;
  ejectHoldSec = 0;
  ejectSent = false;
  resetCorrectionState();
  resetGVisuals();
  keys.w = keys.s = keys.pu = keys.pd = keys.a = keys.d = keys.q = keys.e = keys.c = keys.j = keys.x = keys.space = false; pressedCodes.clear();

  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch (e) {}
  }
  SFX.silenceEngine();
  SFX.updateSeekerTone(null, 0, 0);
  SFX.updateRwrWarning(false, 0.016);
  SFX.updateNearbyEngines(0, 1, 0, 1);
  world.resetMatch();
  clearAllWorldMarkers();

  const readyBtn = $("briefReadyBtn");
  if (readyBtn) readyBtn.disabled = false;

  hideEl("briefingOverlay");
  hideEl("flightHud");
  hideEl("matchEndOverlay");
  hideEl("ejectBox");
  hideEl("repairBox");
  hideEl("seekerRing");
  hideEl("missileLockBox");
  hideEl("missileLockLabel");
  showEl("hangarScreen");
  renderHangar();
}

$("leaveMatchBtn").onclick = () => net.send({ type: "leave_match" });
$("returnHangarBtn").onclick = () => enterHangarView();

// ==================== WEBSOCKET NETWORKING (/ha/ws) ====================
const net = createNetClient({
  onOpen: () => {
    $("connStatus").textContent = "Server online. Sign in or create a new account.";
  },
  onClose: () => {
    $("authSubmitBtn").disabled = true;
    SFX.silenceEngine();
    if (inMatch) enterHangarView();
    if (matchLoadingActive) hideMatchLoading(true);
    if (loggedIn) addToast("Lost connection to Heavy Air — reconnecting...", "#f87171");
  },
  onMessage: (msg) => {
    if (msg.type === "pong") { onPong(msg); return; }
    if (msg.type === "f") {
      if (!inMatch) return;
      const decoded = decodeCompactFrame(msg);
      latestFrame = decoded;
      if (!waitingDeploy) {
        reconcileLocalPrediction(decoded.myDecoded, decoded.ackSeq, decoded.ackElapsedMs);
      }
      world.syncFrame(decoded, waitingDeploy ? null : localPred, myId);
      if (!waitingDeploy) {
        updateMatchHud(decoded);
      }
      return;
    }

    if (typeof msg.type === "string" && msg.type.startsWith("nv_")) {          // naval mode traffic (own module, lazily loaded)
      if (navalApi) { try { navalApi.onMessage(msg); } catch (e) { console.error("naval message", msg.type, e); } }
      return;
    }

    if (msg.type === "welcome") {
      $("authSubmitBtn").disabled = false;
      if (loggedIn && savedNick && savedPass) {
        net.send({ type: "login", name: savedNick, password: savedPass });
      }
    }
    else if (msg.type === "auth_error") {
      $("authError").textContent = msg.message || "Sign-in failed.";
      showEl("authError");
    }
    else if (msg.type === "auth_ok") {
      const freshLogin = !loggedIn;          // false on a silent reconnect (the "welcome" handler re-sends the saved login)
      loggedIn = true;
      myId = msg.id;
      myName = msg.name;
      if (freshLogin && !inMatch) { bootBlackActive = true; showEl("bootBlack"); }
      if (freshLogin) { gameMode = "air"; modeMenuOpen = false; try { if (navalApi) navalApi.reset(); } catch (e) { /* ignore */ } }
      hideEl("loginScreen");
      SFX.unlock();
      if (!inMatch) {
        if (freshLogin) startIntroCinematic();
        else if (!introCin) {
          if (modeMenuOpen) { /* still choosing the mode */ }
          else if (gameMode === "naval" && navalApi) { try { navalApi.reset(); navalApi.showYard(); } catch (e) { enterAirMode(); } }
          else { showEl("hangarScreen"); dockSettingsButton("hangar"); }
        }
      }
    }
    else if (msg.type === "squad_sync") {
      currentSquad = msg.squad || null;
      try { if (navalApi) navalApi.setSquad(currentSquad); } catch (e) { /* ignore */ }
      if (!inMatch) renderHangar();
    }
    else if (msg.type === "profile_sync") {
      myId = msg.id;
      myName = msg.name;
      myProfile = msg.profile;
      inQueue = Boolean(msg.inQueue);
      devOnlineCount = msg.onlineCount != null && msg.profile && msg.profile.isDev ? (msg.onlineCount | 0) : 0;
      { const ho = $("hangarOnline"); if (ho) { ho.classList.toggle("hidden", !devOnlineCount); if (devOnlineCount) ho.textContent = `${devOnlineCount} ONLINE`; } }
      try { if (navalApi) navalApi.onProfile(); if (modeMenu && modeMenuOpen) modeMenu.refresh(); } catch (e) { /* ignore */ }

      if (inMatch && waitingDeploy) {
        renderBriefingScreen();
      } else if (!inMatch) {
        const eqTier = (AIRCRAFT[myProfile.selectedPlane]?.tier) || 1;
        updateQueueUI({
          inQueue,
          playersFound: 1,
          maxPlayers: HA_CONFIG.teamSize * 2,
          remainingSec: HA_CONFIG.queueDurationSec,
          tierMin: Math.max(1, eqTier - 1),
          tierMax: Math.min(HA_CONFIG.maxTier, eqTier + 1)
        });
      }
    }
    else if (msg.type === "queue_status") {
      updateQueueUI(msg);
    }
    else if (msg.type === "roster_update") {
      const m = matchRoster.get(msg.idx);
      if (m) {
        if (msg.name !== undefined)   m.name   = msg.name;
        if (msg.bot !== undefined)    m.bot    = msg.bot;
        if (msg.sk !== undefined)     m.sk     = msg.sk;
        if (msg.mbombs !== undefined) m.mbombs = msg.mbombs;
        if (msg.bmass !== undefined)  m.bmass  = msg.bmass;
        if (msg.bdrag !== undefined)  m.bdrag  = msg.bdrag;
        if (msg.bt !== undefined)     m.bt     = msg.bt;
        if (msg.mir !== undefined)    m.mir    = msg.mir;
        if (msg.mrad !== undefined)   m.mrad   = msg.mrad;
        if (msg.irt !== undefined)    m.irt    = msg.irt;
        if (msg.radt !== undefined)   m.radt   = msg.radt;
        if (msg.ld !== undefined)     m.ld     = msg.ld;
      }
    }
    else if (msg.type === "countdown") {
      briefCountdownEnd = performance.now() + (msg.ms || 10000);
    }
    else if (msg.type === "ready_ack") {
      // server noted it; the launch happens when the shared countdown ends
    }
    else if (msg.type === "match_start") {
      closePayloadWindow();
      if (!matchLoadingActive) showMatchLoading("LOADING BATTLE...", "Building the theater");
      else $("matchLoadingSub").textContent = "Building the theater";
      briefCountdownEnd = 0; briefReadied = false;
      cancelIntroCinematic();
      inQueue = false;
      inMatch = true;
      dockSettingsButton("match");
      waitingDeploy = Boolean(msg.waitingDeploy);
      techTreeOpen = false;
      hideTreeHoverPreview();
      hideEl("techTreeModal");
      hideEl("redeemModal");
      hideEl("adminModal");

      matchIsBotMode = Boolean(msg.isBotMode);
      matchTierMin = msg.tierMin || 1;
      matchTierMax = msg.tierMax || 2;
      currentMapId = msg.mapId || "kursk_fields";
      myId = msg.myId;
      myTeam = msg.team;
      myAircraftId = msg.aircraftId || "sopwith_camel";
      wasAlive = !waitingDeploy;
      cockpitView = false;
      firing = false;
      latestFrame = null;
      inputSeq = 0;
      sonicBoomState.clear();

      matchRoster.clear();
      for (const r of (msg.roster || [])) {
        matchRoster.set(r.idx, r);
      }
      matchBasesMeta = Array.isArray(msg.bases) ? msg.bases : [];

      const def = AIRCRAFT[myAircraftId] || AIRCRAFT.sopwith_camel;
      const isAirspawn = def.roleClass === "bomber" || def.roleClass === "interceptor";

      const mapDef = getMapDef(currentMapId);
      const wxDef = WEATHER[msg.weather] || WEATHER.partly;
      const todDef = TIME_OF_DAY[msg.timeOfDay] || TIME_OF_DAY.noon;
      matchWeatherId = wxDef.id; matchTimeId = todDef.id;
      world.setMap(mapDef.id, wxDef.id, todDef.id);
      world.resetMatch();
      if (wxDef.id !== "clear" && wxDef.id !== "partly") addToast(`${wxDef.icon} Weather: ${wxDef.name}${wxDef.rain ? " — reduced visibility" : " — heavy cloud cover blocks radar"}`, "#93c5fd");
      if (todDef.id !== "noon") addToast(`${todDef.icon} ${todDef.name} (${todDef.hour})${todDef.moon ? " — night: follow the airfield lights, IR seekers cannot be fooled by the sun" : todDef.glare > 1 ? " — low sun: it blinds IR seekers" : ""}`, todDef.moon ? "#a5b4fc" : "#fdba74");
      clearAllWorldMarkers();
      resetAimForSpawn(myTeam, isAirspawn);

      hideEl("hangarScreen");
      hideEl("matchEndOverlay");
      hideEl("ejectBox");
      hideEl("repairBox");

      const badge = $("myTeamBadge");
      badge.textContent = myTeam === "blue" ? "BLUE" : "RED";
      badge.className = myTeam === "blue" ? "badge badge-blue" : "badge badge-red";

      const modeEl = $("matchModeBadge");
      const tierStr = formatTierRange(matchTierMin, matchTierMax);
      modeEl.textContent = matchIsBotMode ? `BOTS 60% • ${tierStr}` : `PVP • ${tierStr}`;
      modeEl.className = matchIsBotMode ? "badge badge-amber" : "badge badge-slate";

      const radarTxt = $("radarMapTxt");
      if (radarTxt) radarTxt.textContent = `${mapDef.name.toUpperCase()} • RADAR`;
      if (radarCanvas && mapDef.radarBg) {
        radarCanvas.style.background = `radial-gradient(circle, ${mapDef.radarBg}, #060b12)`;
      }

      $("hudStallRefTxt").textContent = `${Math.round(def.stallSpeed * 3.6)} km/h`;
      $("hudGunnerRow").classList.toggle("hidden", !(def.gunners && def.gunners.length > 0));
      $("hudMissileRow").classList.toggle("hidden", !(def.irMissileCount > 0 || def.radarMissileCount > 0));
      $("hudFlaresRow").classList.toggle("hidden", !(def.flares > 0));

      if (waitingDeploy) {
        hideEl("flightHud");
        const readyBtn = $("briefReadyBtn");
        if (readyBtn) { readyBtn.disabled = false; readyBtn.textContent = "✈ READY"; }
        const cd = $("briefCountdown"); if (cd) cd.textContent = "LOADING PILOTS...";
        showEl("briefingOverlay");
        renderBriefingScreen();
        addToast(`Theater: ${mapDef.name} — Choose payload & skin. Everybody launches together when the countdown ends.`, "#38bdf8");
        // everything is built: wait a few rendered frames (shader compilation happens under the loading screen), then reveal and tell the server
        afterFrames(8, () => { hideMatchLoading(false); net.send({ type: "client_loaded" }); });
      } else {
        hideEl("briefingOverlay");
        showEl("flightHud");
        afterFrames(8, () => { hideMatchLoading(false); net.send({ type: "client_loaded" }); });
      }
    }
    else if (msg.type === "deploy_ok") {
      waitingDeploy = false;
      wasAlive = true;
      tryLockPointer();            // mouse captured from the first second (no click needed, so no stray shot)

      const myMeta = matchRoster.get(msg.myIdx);
      if (myMeta) {
        if (msg.skinId !== undefined)       myMeta.sk     = msg.skinId;
        if (msg.maxBombs !== undefined)     myMeta.mbombs = msg.maxBombs;
        if (msg.bombId !== undefined)       myMeta.bt     = msg.bombId;
        if (msg.bombUnitMass !== undefined) myMeta.bmass  = msg.bombUnitMass;
        if (msg.bombUnitDrag !== undefined) myMeta.bdrag  = msg.bombUnitDrag;
      }
      closePayloadWindow();
      myGunMassKg = msg.gunMassKg || 0; myGunDmg = msg.gunDmg || 0; myGunRate = msg.gunRate || 0;

      const isAirspawn = !msg.onGround;
      resetAimForSpawn(msg.team || myTeam, isAirspawn);

      hideEl("briefingOverlay");
      showEl("flightHud");

      const def = AIRCRAFT[myAircraftId] || AIRCRAFT.sopwith_camel;
      const deployedBombs = msg.maxBombs || 0;
      $("hudBombsRow").classList.toggle("hidden", deployedBombs <= 0);
      $("hudGunnerRow").classList.toggle("hidden", !(def.gunners && def.gunners.length > 0));
      $("hudMissileRow").classList.toggle("hidden", !(def.irMissileCount > 0 || def.radarMissileCount > 0));
      $("hudFlaresRow").classList.toggle("hidden", !(def.flares > 0));

      const mapDef = getMapDef(currentMapId);
      const hasMissiles = (def.irMissileCount || 0) > 0 || (def.radarMissileCount || 0) > 0;
      const tip = hasMissiles
        ? `Deployed! [${keyLabel("missileMode")}] Switch IR/Radar • [${keyLabel("missileFire")}] Fire Locked Missile • [${keyLabel("flares")}] Flares • Click sky to lock mouse.`
        : deployedBombs > 0
          ? `Deployed with bombs! Hold [${keyLabel("bombs")}] to drop bombs • [${keyLabel("gunner")}] Manual Gunners • Click sky to lock mouse.`
          : isAirspawn
            ? "Interceptor Airspawn! Hunt enemy threats • Click sky to lock mouse."
            : `Runway Takeoff (Protected by Airfield AAA)! Hold [${keyLabel("throttleUp")}] for throttle, [${keyLabel("flaps")}] flaps, [${keyLabel("gear")}] gear after liftoff. Controls: ⚙ top-right.`;
      addToast(`${mapDef.name} (${def.name}) — ${tip}`, "#4ade80");
    }
    else if (msg.type === "runway_reset") {
      resetAimForSpawn(msg.team || myTeam, false);
    }
    else if (msg.type === "base_destroyed") {
      world.spawnBombExplosion(msg.x, msg.y, msg.z, false);
      SFX.playAt("explode", msg.x, msg.y, msg.z, 1.0);
      const borderCol = msg.baseTeam === "blue" ? "#60a5fa" : "#f87171";
      const astStr = msg.assistsCount > 0 ? ` (+${msg.assistsCount} ast)` : "";
      addKillFeed(`${msg.attackerName} DESTROYED ${msg.baseTeam.toUpperCase()} ${msg.baseName}${astStr}!`, borderCol);
    }
    else if (msg.type === "plane_destroyed") {
      if (msg.victimId === myId) {
        localPred = null;
        predHistory.length = 0;
        resetCorrectionState();
      }
      if (msg.isEject) {
        world.spawnParachute(msg.x, msg.y + 3, msg.z);
      } else if (msg.isWater) {
        world.spawnWaterSplash(msg.x, msg.y, msg.z);
      } else {
        world.spawnExplosion(msg.x, msg.y, msg.z);
        // victim already hears its own (server-sent) explosion; everyone else hears it from where it happened
        if (msg.victimId !== myId) SFX.playAt("explode", msg.x, msg.y, msg.z, 0.8, 0.12);
      }
      const borderCol = msg.victimTeam === "blue" ? "#60a5fa" : "#f87171";
      const assistStr = msg.assistsCount > 0 ? ` (+${msg.assistsCount} ast)` : "";
      const line = msg.killerName
        ? `${msg.killerName} shot down ${msg.victimName}${assistStr}`
        : `${msg.victimName} — ${msg.cause}`;
      addKillFeed(line, borderCol);
    }
    else if (msg.type === "hit_confirm") {
      hitMarkerTimer = 0.16;
      SFX.play("hit_confirm", 0.9);
    }
    else if (msg.type === "sfx") {
      SFX.play(msg.k);
    }
    else if (msg.type === "toast") {
      addToast(msg.text, msg.color || "#f59e0b");
    }
    else if (msg.type === "match_end") {
      showMatchEndModal(msg);
    }
    else if (msg.type === "returned_hangar") {
      enterHangarView();
    }
    else if (msg.type === "redeem_result") {
      const fb = $("redeemFeedback");
      if (fb) {
        fb.classList.remove("hidden");
        fb.textContent = msg.message || "";
        fb.style.borderColor = msg.ok ? "rgba(74,222,128,0.55)" : "rgba(248,113,113,0.55)";
        fb.style.background  = msg.ok ? "rgba(20,62,38,0.55)" : "rgba(127,29,29,0.50)";
        fb.style.color       = msg.ok ? "#86efac" : "#fca5a5";
      }
      if (msg.ok && $("redeemCodeInput")) $("redeemCodeInput").value = "";
    }
    else if (msg.type === "admin_state") {
      renderAdminPanelState(msg);
    }
    else if (msg.type === "force_banned") {
      loggedIn = false;
      cancelIntroCinematic();
      inMatch = false;
      inQueue = false;
      waitingDeploy = false;
      dockSettingsButton(null);
      if (document.pointerLockElement === canvas) {
        try { document.exitPointerLock(); } catch (e) {}
      }
      hideEl("hangarScreen");
      hideEl("flightHud");
      hideEl("briefingOverlay");
      hideEl("techTreeModal");
      hideEl("matchEndOverlay");
      hideEl("redeemModal");
      hideEl("adminModal");
      showEl("loginScreen");
      SFX.silenceEngine();
      SFX.updateSeekerTone(null, 0, 0);
      SFX.updateRwrWarning(false, 0.016);
      SFX.updateNearbyEngines(0, 1, 0, 1);
      $("authError").textContent = msg.message || "You have been banned.";
      showEl("authError");
    }
  }
});
net.connect();

// ==================== MATCH END MODAL (RESEARCH XP, FF PENALTY & REPAIR REPORT) ====================
function showMatchEndModal(msg) {
  inMatch = false;
  waitingDeploy = false;
  firing = false;
  gunnerMode = false;
  localPred = null;
  predHistory.length = 0;
  ejectHoldSec = 0;
  ejectSent = false;
  resetCorrectionState();
  resetGVisuals();
  SFX.silenceEngine();
  SFX.updateSeekerTone(null, 0, 0);
  SFX.updateRwrWarning(false, 0.016);
  SFX.updateNearbyEngines(0, 1, 0, 1);

  hideEl("briefingOverlay");

  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch (e) {}
  }

  closePayloadWindow();
  const won = msg.winner === myTeam;
  const draw = msg.winner === "draw";
  $("endWinnerTxt").textContent = draw ? "DRAW" : won ? "VICTORY!" : "DEFEAT";
  $("endWinnerTxt").style.color = draw ? "#facc15" : won ? "#4ade80" : "#f87171";
  $("endReasonTxt").textContent = msg.reason || "Battle concluded.";
  $("endRewardTxt").textContent = `+${msg.reward || 0} SILVER EARNED${msg.isBotMode ? " (BOT MODE — 60%)" : ""}`;

  const xpEl = $("endXpSummaryTxt");
  if (msg.researchTargetName) {
    const effPct = msg.effInfo ? Math.round((msg.effInfo.eff || 0) * 100) : 100;
    const effNote = msg.effInfo?.reason ? ` (${msg.effInfo.reason})` : "";
    const doneTag = msg.researchCompleted ? " — 🎉 RESEARCH COMPLETED! Ready to buy in Tech Tree!" : "";
    xpEl.textContent = `🔬 Research: +${msg.xpApplied || 0} XP applied to ${msg.researchTargetName} [${effPct}% eff${effNote}]${doneTag}`;
    xpEl.style.color = msg.researchCompleted ? "#4ade80" : "#38bdf8";
  } else {
    xpEl.textContent = msg.effInfo?.reason || "🔬 Research: All aircraft in this nation are researched.";
    xpEl.style.color = "#94a3b8";
  }

  if (msg.itemName && (msg.itemXpApplied || msg.itemUnlockedNow)) {
    xpEl.textContent += `  |  🔧 Item XP: +${msg.itemXpApplied || 0} → ${msg.itemName} (${msg.itemXpNow || 0}/${msg.itemXpNeed || 0})${msg.itemUnlockedNow ? " — 🎉 UNLOCKED! Buy it with Silver in the Payload window." : ""}`;
  }

  const ffEl = $("endFfPenaltyTxt");
  if ((msg.ffXpPenalty || 0) > 0) {
    ffEl.classList.remove("hidden");
    ffEl.textContent = `⚠ Friendly Fire Penalty: -${msg.ffXpPenalty} Research XP deducted from this battle.`;
  } else {
    ffEl.classList.add("hidden");
  }

  const repEl = $("endRepairTxt");
  if (msg.isBroken) {
    repEl.textContent = `🔧 AIRCRAFT BROKEN! Insufficient Silver for ${msg.repairBill} Silver repair bill — pay in Hangar or fly a free starter!`;
    repEl.style.color = "#ef4444";
  } else if ((msg.repairBill || 0) > 0) {
    repEl.textContent = `🔧 Auto-Repair Paid: -${msg.repairBill} Silver deducted for airframe damage.`;
    repEl.style.color = "#facc15";
  } else {
    repEl.textContent = "🔧 Repair Cost: 0 Silver (Free starter, DEV, or undamaged aircraft).";
    repEl.style.color = "#4ade80";
  }

  const body = $("endScoreboardBody");
  body.innerHTML = "";
  for (const row of (msg.scoreboard || [])) {
    const tr = document.createElement("tr");
    const acDef = AIRCRAFT[row.aircraftId];
    const acLabel = acDef ? `${acDef.name} (T-${TIER_ROMAN[acDef.tier]})` : row.aircraftId;
    const tCol = row.team === "blue" ? "#60a5fa" : "#f87171";
    tr.style.background = row.id === myId ? "rgba(245, 158, 11, 0.16)" : "transparent";
    tr.innerHTML = `
      <td style="font-weight:800; color:${row.id === myId ? "#fde68a" : "#f8fafc"};">${escapeHtml(row.name)}</td>
      <td style="color:${tCol}; font-weight:800;">${row.team.toUpperCase()}</td>
      <td>${escapeHtml(acLabel)}</td>
      <td class="mono" style="color:#4ade80; font-weight:800;">${row.kills}</td>
      <td class="mono" style="color:#38bdf8; font-weight:800;">${row.assists || 0}</td>
      <td class="mono" style="color:#facc15;">${row.baseDmg || 0}</td>
      <td class="mono" style="color:#f87171;">${row.deaths}</td>
    `;
    body.appendChild(tr);
  }

  showEl("matchEndOverlay");
}

// ==================== REALISTIC RADAR SPOTTING & DISTANCE OPACITY ====================
function computeSpottedEnemies(frame, mySt) {
  const result = new Map();
  if (!frame || !Array.isArray(frame.planes) || !mySt) return result;

  const allies = [];
  const enemies = [];
  for (const p of frame.planes) {
    if (!p.alive || p.wd || p.hid) continue;
    const st = world.getPlaneRenderState(p.id);
    const pos = st ? { x: st.x, y: st.y, z: st.z } : { x: p.x, y: p.y, z: p.z };
    const entry = { p, x: pos.x, y: pos.y, z: pos.z, spotRange: getSpotRangeForAircraft(p.ac) };
    if (p.team === myTeam) allies.push(entry);
    else enemies.push(entry);
  }

  const myRange = getSpotRangeForAircraft(myAircraftId);
  const fadeFar = Math.max(myRange * 1.15, 3800);

  for (const e of enemies) {
    const dMe = Math.hypot(e.x - mySt.x, e.y - mySt.y, e.z - mySt.z);
    let spottedDirect = dMe <= myRange && (dMe < 680 || hasTerrainLineOfSight(mySt.x, mySt.y, mySt.z, e.x, e.y, e.z, currentMapId));
    let spottedByAlly = false;

    if (!spottedDirect) {
      for (const a of allies) {
        if (a.p.id === myId) continue;
        const dAlly = Math.hypot(e.x - a.x, e.y - a.y, e.z - a.z);
        if (dAlly <= a.spotRange && (dAlly < 680 || hasTerrainLineOfSight(a.x, a.y, a.z, e.x, e.y, e.z, currentMapId))) {
          spottedByAlly = true;
          break;
        }
      }
    }

    if (!spottedDirect && !spottedByAlly) continue;

    const distFrac = clamp((dMe - 520) / Math.max(400, fadeFar - 520), 0, 1);
    const baseAlpha = 1.0 - distFrac * 0.74;
    const alpha = clamp(spottedDirect ? baseAlpha : Math.min(baseAlpha, 0.72), 0.22, 1.0);
    result.set(e.p.id, { alpha, distFromMe: dMe, allySpotted: spottedByAlly && !spottedDirect });
  }

  return result;
}

function computeBaseMarkerOpacity(isAllyBase, dist) {
  if (isAllyBase) return 1.0;
  const frac = clamp((dist - 850) / 9000, 0, 1);     // 24.6 km maps: enemy bases stay readable from far away
  return clamp(1.0 - frac * 0.60, 0.40, 1.0);
}

// ==================== RADAR WARNING RECEIVER (RADAR LOCK) ====================
function rwrLockLevel(frame) {
  let lvl = 0;
  for (const l of (frame?.rwrLocks || [])) if (l[1] > lvl) lvl = l[1];
  return lvl;
}

function updateRadarLockPill(frame, alive) {
  let el = $("radarLockWarning");
  if (!el) {
    const ref = $("missileWarning");
    if (!ref) return;
    el = document.createElement("div");
    el.id = "radarLockWarning";
    el.className = "warn-pill hidden";
    el.style.background = "rgba(161,98,7,0.92)";
    el.style.borderColor = "#facc15";
    ref.insertAdjacentElement("afterend", el);
  }
  const lvl = alive ? rwrLockLevel(frame) : 0;
  if (lvl > 0 && !frame.incomingMissile) {
    el.textContent = lvl >= 2
      ? "📡 RADAR LOCK — BREAK / NOTCH / FLY LOW! 📡"
      : "📡 RADAR TRACKING YOU — MANEUVER! 📡";
    el.classList.remove("hidden");
  } else {
    el.classList.add("hidden");
  }
}

// ==================== IN-FLIGHT HUD, MACH, MISSILES, FLARES, LIVE BOMB WEIGHT & RADAR ====================
function updatePartSchematic(me, hpPct) {
  const pt = Array.isArray(me.pt) ? me.pt : [100, 100, 100, 100];
  const [wingL, wingR, tail, engine] = pt;
  const fm = me.alive ? (me.fm || 0) : 0;

  const setPart = (svgId, txtId, val, burning) => {
    const col = burning ? "#fb923c" : getPartColor(val);
    const svgEl = $(svgId);
    if (svgEl) {
      svgEl.classList.toggle("part-burning", Boolean(burning));
      if (!burning) {
        svgEl.setAttribute("fill", val <= 0 ? "#1e293b" : col);
        svgEl.setAttribute("stroke", val <= 0 ? "#ef4444" : "#0f172a");
      }
    }
    if (txtId) {
      const tEl = $(txtId);
      if (tEl) {
        tEl.textContent = burning ? `🔥${val}%` : (val <= 0 ? "OUT" : `${val}%`);
        tEl.style.color = col;
      }
    }
  };

  setPart("partWingL",  "partWingLTxt",  wingL,  (fm & 1) !== 0);
  setPart("partWingR",  "partWingRTxt",  wingR,  (fm & 2) !== 0);
  setPart("partTail",   "partTailTxt",   tail,   (fm & 4) !== 0);
  setPart("partEngine", "partEngineTxt", engine, (fm & 8) !== 0);
  setPart("partFuselage", null, hpPct, false);
}

function updateLiveFlightInstruments(pLike, def) {
  const spdMs = Math.hypot(pLike.vx, pLike.vy, pLike.vz);
  const spdKmh = Math.round(spdMs * 3.6);
  const mach = spdMs / HA_CONFIG.machSpeed;
  const thrVal = pLike.throttle !== undefined ? pLike.throttle : (pLike.thr || 0);
  const thrPct = Math.round(thrVal * 100);
  const onG = pLike.onGround !== undefined ? pLike.onGround : Boolean(pLike.onG);

  const abActive = def.afterburner && thrVal > 0.88;
  $("hudThrTxt").textContent = abActive ? `AB ${thrPct}%` : `${thrPct}%`;
  $("hudThrTxt").style.color = abActive ? "#38bdf8" : "#fbbf24";
  $("hudThrBar").style.width = `${thrPct}%`;
  $("hudThrBar").style.background = abActive ? "#38bdf8" : "#f59e0b";

  $("hudSpdTxt").textContent = `${spdKmh} km/h`;
  $("hudSpdTxt").style.color = (!onG && spdMs < def.stallSpeed * 1.08) ? "#f87171" : "#f8fafc";

  const machEl = $("hudMachTxt");
  if (machEl) {
    machEl.textContent = `M${mach.toFixed(2)}`;
    machEl.style.color = mach >= 1.0 ? "#facc15" : mach >= 0.90 ? "#38bdf8" : "#94a3b8";
  }

  $("hudAltTxt").textContent = `${Math.round(pLike.y)} m`;

  const gVal = Number.isFinite(pLike.gForce) ? pLike.gForce : (Number.isFinite(pLike.gf) ? pLike.gf : 1.0);
  const gEl = $("hudGTxt");
  if (gEl) {
    gEl.textContent = `${gVal >= 0 ? "+" : ""}${gVal.toFixed(1)} G`;
    gEl.style.color =
      currentGlocSec > 0 || gVal >= 7.0 || gVal <= -2.0 ? "#ef4444" :
      gVal >= 4.6 || gVal <= -1.2 ? "#facc15" : "#f8fafc";
  }
}

function renderBaseStatusDots(bases) {
  const blueDots = $("blueBasesIcons");
  const redDots  = $("redBasesIcons");
  if (!blueDots || !redDots || !Array.isArray(bases)) return;

  const bList = bases.filter((b) => b.team === "blue");
  const rList = bases.filter((b) => b.team === "red");

  blueDots.innerHTML = bList.map((b) =>
    `<span class="base-dot${b.hp <= 0 ? " dead" : ""}" style="background:#3b82f6;" title="${escapeHtml(b.name)}: ${b.hp}/${b.maxHp}"></span>`
  ).join("");
  redDots.innerHTML = rList.map((b) =>
    `<span class="base-dot${b.hp <= 0 ? " dead" : ""}" style="background:#ef4444;" title="${escapeHtml(b.name)}: ${b.hp}/${b.maxHp}"></span>`
  ).join("");
}

function updateMatchHud(frame) {
  $("matchTimerTxt").textContent = fmtMMSS(frame.remSec);

  const bt = frame.tickets?.blue ?? 0;
  const rt = frame.tickets?.red ?? 0;
  $("blueTicketsTxt").textContent = String(bt);
  $("redTicketsTxt").textContent  = String(rt);
  $("blueTicketsBar").style.width = `${Math.round((bt / HA_CONFIG.teamTickets) * 100)}%`;
  $("redTicketsBar").style.width  = `${Math.round((rt / HA_CONFIG.teamTickets) * 100)}%`;

  $("blueScoreTxt").textContent = `${frame.scores?.blue ?? 0} PTS`;
  $("redScoreTxt").textContent  = `${frame.scores?.red ?? 0} PTS`;
  renderBaseStatusDots(frame.bases);

  const me = frame.myDecoded || (frame.planes || []).find((p) => p.id === myId);
  if (!me || me.wd) return;

  if (!wasAlive && me.alive) {
    resetAimForSpawn(me.team, !me.onG);
    localPred = createPredFromServer(me);
  }
  wasAlive = Boolean(me.alive);
  gunnerMode = Boolean(me.gm);

  $("myScoreTxt").textContent = `K:${me.k} A:${me.assists || 0} D:${me.d}`;

  const def = AIRCRAFT[me.ac] || AIRCRAFT.sopwith_camel;
  const hpPct = Math.max(0, Math.round((me.hp / Math.max(1, me.mhp)) * 100));
  const srcPos = (localPred && localPred.alive) ? localPred : me;
  const agl = Math.max(0, Math.round(srcPos.y - sampleSurfaceHeight(srcPos.x, srcPos.z, currentMapId)));

  const rwrEl = $("missileWarning");
  if (me.alive && frame.incomingMissile) {
    const md = frame.nearestMissileDist || 0;
    const distTag = md >= 1000 ? `${(md / 1000).toFixed(1)} km` : md > 0 ? `${Math.round(md)} m` : "";
    rwrEl.textContent = distTag
      ? `⚠ MISSILE INCOMING (${distTag}) — FLARES [${keyLabel("flares")}] / SHARP TURN / FLY LOW! ⚠`
      : `⚠ MISSILE INCOMING — FLARES [${keyLabel("flares")}] / SHARP TURN / FLY LOW! ⚠`;
    rwrEl.classList.remove("hidden");
  } else {
    rwrEl.classList.add("hidden");
  }
  updateRadarLockPill(frame, me.alive);

  const fm = me.alive ? (me.fm || 0) : 0;
  const fireEl = $("fireWarning");
  if (fireEl) {
    if (fm > 0) {
      const zones = [];
      if (fm & 8) zones.push("ENGINE");
      if (fm & 1) zones.push("L-WING");
      if (fm & 2) zones.push("R-WING");
      if (fm & 4) zones.push("TAIL");
      const actionTip = (fm & 8) ? `CUT THROTTLE (${keyLabel("throttleDown")}) & DIVE` : `DIVE FAST OR EJECT [${keyLabel("eject")}]`;
      fireEl.textContent = `🔥 FIRE: ${zones.join(" + ")} — ${actionTip} 🔥`;
      fireEl.classList.remove("hidden");
    } else {
      fireEl.classList.add("hidden");
    }
  }

  targetGBlack = me.alive ? clamp(me.gbk || 0, 0, 1) : 0;
  targetGRed   = me.alive ? clamp(me.grd || 0, 0, 1) : 0;
  currentGlocSec = me.alive ? Math.max(0, me.gloc || 0) : 0;

  updateLiveFlightInstruments(srcPos, def);

  const glocEl = $("glocWarning");
  if (glocEl) {
    if (me.alive && currentGlocSec > 0) {
      glocEl.classList.remove("hidden");
      glocEl.textContent = `⚠ G-LOC — PILOT UNCONSCIOUS (${currentGlocSec.toFixed(1)}s) ⚠`;
    } else if (me.alive && targetGBlack >= 0.48) {
      glocEl.classList.remove("hidden");
      glocEl.textContent = "⚠ HIGH +G — BLACKOUT APPROACHING (EASE PITCH) ⚠";
    } else {
      glocEl.classList.add("hidden");
    }
  }
  $("redoutWarning").classList.toggle("hidden", !me.alive || targetGRed < 0.34);

  $("hudAmmoTxt").textContent = me.mammo > 0 ? `${me.ammo} / ${me.mammo}` : "UNARMED / BOMBS";

  if (me.mir > 0 || me.mrad > 0) {
    $("hudMissileRow").classList.remove("hidden");
    const mBadge = $("hudMissileModeBadge");
    const activeIrName  = me.irt && MISSILE_TYPES[me.irt] ? MISSILE_TYPES[me.irt].name.split(" ")[0] : "IR";
    const activeRadName = me.radt && MISSILE_TYPES[me.radt] ? MISSILE_TYPES[me.radt].name.split(" ")[0] : "RDR";

    if (frame.missileMode === "radar") {
      mBadge.textContent = frame.lockState === 3 ? `${activeRadName} LOCK` : activeRadName;
      mBadge.className = frame.lockState === 3 ? "badge badge-red" : "badge badge-cyan";
    } else if (frame.missileMode === "ir") {
      mBadge.textContent = frame.lockState === 3 ? `${activeIrName} LOCK` : activeIrName;
      mBadge.className = frame.lockState === 3 ? "badge badge-red" : "badge badge-amber";
    } else {
      mBadge.textContent = "EMPTY";
      mBadge.className = "badge badge-slate";
    }
    $("hudMissileCountsTxt").textContent = `IR:${me.ir}/${me.mir} • RDR:${me.rad}/${me.mrad}`;
  } else {
    $("hudMissileRow").classList.add("hidden");
  }

  if (me.mfl > 0) {
    $("hudFlaresRow").classList.remove("hidden");
    $("hudFlaresTxt").textContent = `${me.flares} / ${me.mfl}`;
  } else {
    $("hudFlaresRow").classList.add("hidden");
  }

  if (me.mbombs > 0) {
    $("hudBombsRow").classList.remove("hidden");
    $("hudBombsTxt").textContent = `${me.bombs} / ${me.mbombs}`;
    $("hudBombsTxt").style.color = me.bombs > 0 ? "#fde68a" : "#94a3b8";
    const wEl = $("hudWeightTxt");
    if (wEl) {
      const remKg = Math.round((me.bombs || 0) * (me.bmass || 0));
      wEl.textContent = remKg > 0 ? `(+${remKg}kg)` : "(CLEAN)";
    }
  } else {
    $("hudBombsRow").classList.add("hidden");
  }

  if (me.gc > 0) {
    $("hudGunnerRow").classList.remove("hidden");
    const gTxt = $("hudGunnerTxt");
    if (gunnerMode) {
      gTxt.textContent = "MANUAL GUNNERS";
      gTxt.className = "badge badge-amber";
    } else {
      gTxt.textContent = "PILOT + AUTO GUNS";
      gTxt.className = "badge badge-blue";
    }
  } else {
    $("hudGunnerRow").classList.add("hidden");
  }

  const gearEl = $("hudGearTxt");
  if (gearEl) {
    if (me.gb) { gearEl.textContent = "BROKEN"; gearEl.style.color = "#ef4444"; }
    else if (!me.gr) { gearEl.textContent = "FIXED"; gearEl.style.color = "#94a3b8"; }
    else if (me.gd) { gearEl.textContent = "DOWN"; gearEl.style.color = "#4ade80"; }
    else { gearEl.textContent = "UP"; gearEl.style.color = "#38bdf8"; }
    let fe = $("haFlapTxt");
    if (!fe) { fe = document.createElement("span"); fe.id = "haFlapTxt"; fe.style.cssText = "margin-left:8px;font-weight:700;font-size:inherit"; gearEl.insertAdjacentElement("afterend", fe); }
    const fdefH = AIRCRAFT[me.ac] || AIRCRAFT.sopwith_camel;
    if (!hasFlaps(fdefH)) { fe.textContent = ""; }
    else {
      const stg = (localPred && localPred.alive) ? (localPred.flapStage || 0) : (me.fs || 0);
      const bl = (localPred && localPred.alive) ? localPred.flapBrokenL : me.fbl, br = (localPred && localPred.alive) ? localPred.flapBrokenR : me.fbr;
      const nm = stg === 1 ? "T/O-LDG" : stg === 2 ? "COMBAT" : "UP";
      fe.textContent = `· FLAPS ${nm}${bl && br ? " ✖✖" : bl ? " ✖L" : br ? " ✖R" : ""}`;
      fe.style.color = (bl || br) ? "#ef4444" : stg === 1 ? "#facc15" : stg === 2 ? "#4ade80" : "#94a3b8";
    }
    let be = $("haBrakeTxt");
    if (!be) { be = document.createElement("span"); be.id = "haBrakeTxt"; be.style.cssText = "margin-left:8px;font-weight:700;font-size:inherit"; fe.insertAdjacentElement("afterend", be); }
    const lpOk = localPred && localPred.alive;
    const abOpen = lpOk ? (localPred.brk || 0) > 0.5 : Boolean(me.ba);
    const whB = lpOk ? (localPred.wbk || 0) > 0.3 && localPred.onGround : false;
    const pBroken = lpOk ? localPred.propBroken : Boolean(me.pb);
    be.textContent = (pBroken ? "· PROP ✖ " : "") + (hasAirbrake(fdefH) ? (abOpen ? "· AIRBRAKE " : "") : "") + (whB ? "· BRAKES" : "");
    be.style.color = pBroken ? "#ef4444" : "#facc15";
  }

  $("hudHpTxt").textContent = `${hpPct}%`;
  $("hudHpBar").style.width = `${hpPct}%`;
  $("hudHpBar").style.background = hpPct > 60 ? "#4ade80" : hpPct > 30 ? "#facc15" : "#ef4444";

  updatePartSchematic(me, hpPct);

  const repTimer = me.rep || 0;
  const stlVal = (localPred && localPred.alive) ? (localPred.stalling || 0) : (me.stl || 0);
  const lsEl = $("hudLandStatus");
  if (!me.alive) {
    lsEl.textContent = "DESTROYED";
    lsEl.className = "badge badge-red";
  } else if (currentGlocSec > 0) {
    lsEl.textContent = "G-LOC";
    lsEl.className = "badge badge-red";
  } else if (fm > 0) {
    lsEl.textContent = "ON FIRE!";
    lsEl.className = "badge badge-red";
  } else if (repTimer > 0.05) {
    lsEl.textContent = "REPAIRING";
    lsEl.className = "badge badge-blue";
  } else if (me.ls === "forced") {
    lsEl.textContent = "FORCED LANDING";
    lsEl.className = "badge badge-amber";
  } else if (me.onG) {
    lsEl.textContent = "ON RUNWAY";
    lsEl.className = "badge badge-green";
  } else if (stlVal > 0.26) {
    lsEl.textContent = "STALLING!";
    lsEl.className = "badge badge-red";
  } else if (gunnerMode) {
    lsEl.textContent = "GUNNER VIEW";
    lsEl.className = "badge badge-amber";
  } else {
    lsEl.textContent = "AIRBORNE";
    lsEl.className = "badge badge-blue";
  }

  const repBox = $("repairBox");
  if (me.alive && repTimer > 0.05) {
    const rem = Math.max(0, HA_CONFIG.repairDurationSec - repTimer);
    const pct = clamp((repTimer / HA_CONFIG.repairDurationSec) * 100, 0, 100);
    repBox.classList.remove("hidden");
    $("repairSecTxt").textContent = `REPAIRING & REARMING: ${rem.toFixed(1)}s`;
    $("repairBarFill").style.width = `${Math.round(pct)}%`;
  } else {
    repBox.classList.add("hidden");
  }

  $("stallWarning").classList.toggle("hidden", !me.alive || stlVal < 0.26);
  $("pullUpWarning").classList.toggle("hidden", !me.alive || me.onG || agl > 55 || srcPos.vy > -12);

  const respEl = $("respawnBanner");
  respEl.classList.toggle("hidden", Boolean(me.alive));
  if (!me.alive) {
    respEl.textContent = me.resp > 0
      ? `AIRCRAFT LOST — RESPAWNING IN ${me.resp}s`
      : "PREPARING NEXT AIRCRAFT...";
  }
}

function updateGForceOverlays(dt) {
  const bBlend = 1 - Math.exp(-8.5 * dt);
  smoothGBlack += (targetGBlack - smoothGBlack) * bBlend;
  smoothGRed   += (targetGRed   - smoothGRed)   * bBlend;

  const bEl = $("gBlackOverlay");
  if (bEl) {
    if (smoothGBlack < 0.01 && currentGlocSec <= 0) {
      bEl.style.opacity = "0";
    } else if (currentGlocSec > 0 || smoothGBlack >= 0.96) {
      bEl.style.background = "rgba(0, 0, 0, 0.985)";
      bEl.style.opacity = "1";
    } else {
      const centerAlpha = clamp((smoothGBlack - 0.35) * 1.45, 0, 0.94);
      const innerPct = Math.round(clamp(56 - smoothGBlack * 54, 2, 56));
      const outerPct = Math.round(clamp(92 - smoothGBlack * 36, 48, 92));
      bEl.style.background =
        `radial-gradient(circle at 50% 50%, rgba(2,4,8,${centerAlpha.toFixed(2)}) ${innerPct}%, rgba(0,0,0,0.98) ${outerPct}%)`;
      bEl.style.opacity = clamp(smoothGBlack * 1.05, 0, 0.98).toFixed(3);
    }
  }

  const rEl = $("gRedOverlay");
  if (rEl) {
    if (smoothGRed < 0.01) {
      rEl.style.opacity = "0";
    } else {
      const centerAlpha = clamp(smoothGRed * 0.42, 0, 0.42);
      const edgeAlpha   = clamp(0.30 + smoothGRed * 0.62, 0.30, 0.90);
      const innerPct    = Math.round(clamp(46 - smoothGRed * 32, 12, 46));
      rEl.style.background =
        `radial-gradient(circle at 50% 50%, rgba(185,28,28,${centerAlpha.toFixed(2)}) ${innerPct}%, rgba(127,18,18,${edgeAlpha.toFixed(2)}) 86%)`;
      rEl.style.opacity = clamp(smoothGRed * 0.96, 0, 0.92).toFixed(3);
    }
  }
}

let cachedSpottedEnemies = new Map();

function updateDualReticlesAndMarkers() {
  const aimEl  = $("aimCircle");
  const noseEl = $("noseReticle");
  const hitEl  = $("hitMarker");
  const seekerRingEl = $("seekerRing");
  const lockBoxEl    = $("missileLockBox");
  const lockLblEl    = $("missileLockLabel");
  const myState = world.getPlaneRenderState(myId);

  if (waitingDeploy || !myState || !myState.data.alive || myState.data.wd) {
    aimEl.classList.add("hidden");
    noseEl.classList.add("hidden");
    seekerRingEl.classList.add("hidden");
    lockBoxEl.classList.add("hidden");
    lockLblEl.classList.add("hidden");
    hitEl.style.opacity = "0";
    cachedSpottedEnemies = new Map();
    return;
  }

  const aimVec = getVecFromAngles(aimYaw, aimPitch);
  const aimScr = world.projectToScreen(
    myState.x + aimVec.x * 320,
    myState.y + aimVec.y * 320,
    myState.z + aimVec.z * 320
  );
  const noseScr = world.projectToScreen(
    myState.x + myState.fwdX * 320,
    myState.y + myState.fwdY * 320,
    myState.z + myState.fwdZ * 320
  );

  noseEl.classList.toggle("gunner-mode", gunnerMode);

  if (gunnerMode) {
    if (aimScr.visible) {
      aimEl.classList.remove("hidden");
      noseEl.classList.remove("hidden");
      aimEl.style.left  = `${aimScr.x}px`;
      aimEl.style.top   = `${aimScr.y}px`;
      noseEl.style.left = `${aimScr.x}px`;
      noseEl.style.top  = `${aimScr.y}px`;
      hitEl.style.left  = `${aimScr.x}px`;
      hitEl.style.top   = `${aimScr.y}px`;
    } else {
      aimEl.classList.add("hidden");
      noseEl.classList.add("hidden");
    }
  } else {
    if (aimScr.visible && !keys.c) {
      aimEl.classList.remove("hidden");
      aimEl.style.left = `${aimScr.x}px`;
      aimEl.style.top  = `${aimScr.y}px`;
    } else {
      aimEl.classList.add("hidden");
    }

    if (noseScr.visible) {
      noseEl.classList.remove("hidden");
      noseEl.style.left = `${noseScr.x}px`;
      noseEl.style.top  = `${noseScr.y}px`;
      hitEl.style.left  = `${noseScr.x}px`;
      hitEl.style.top   = `${noseScr.y}px`;
    } else {
      noseEl.classList.add("hidden");
    }
  }
  hitEl.style.opacity = hitMarkerTimer > 0 ? "1" : "0";

  const mMode = latestFrame?.missileMode || null;
  const lState = latestFrame?.lockState || 0;
  const lTargetId = latestFrame?.lockTargetId || null;

  if (mMode && lState > 0 && !myState.data.onG && noseScr.visible) {
    seekerRingEl.classList.remove("hidden");
    seekerRingEl.style.left = `${noseScr.x}px`;
    seekerRingEl.style.top  = `${noseScr.y}px`;
    // size of the ring = the lock cone of the missile that is armed right now (a target must be inside it to be locked)
    const armedId = mMode === "radar" ? myState.data.radt : myState.data.irt;
    const cosA = MISSILE_TYPES[armedId]?.lockConeCos;
    if (cosA) {
      const a = Math.acos(cosA);
      let rpx = 0;
      const fw = { x: myState.fwdX, y: myState.fwdY, z: myState.fwdZ };
      let rx = fw.z, rz = -fw.x, rl = Math.hypot(rx, rz);            // horizontal axis perpendicular to the nose
      if (rl < 1e-3) { rx = 1; rz = 0; rl = 1; }
      rx /= rl; rz /= rl;
      const D = 320;
      const edge = world.projectToScreen(
        myState.x + (fw.x * Math.cos(a) + rx * Math.sin(a)) * D,
        myState.y + (fw.y * Math.cos(a)) * D,
        myState.z + (fw.z * Math.cos(a) + rz * Math.sin(a)) * D
      );
      if (edge && edge.visible) rpx = Math.hypot(edge.x - noseScr.x, edge.y - noseScr.y);
      if (!(rpx > 4)) rpx = 0.5 * window.innerHeight * Math.tan(a) / Math.tan((68 * Math.PI / 180) / 2);
      rpx = Math.min(rpx, window.innerHeight * 0.95);
      seekerRingEl.style.width = seekerRingEl.style.height = `${Math.round(rpx * 2)}px`;
      seekerRingEl.dataset.lbl = `${mMode === "radar" ? "RADAR" : "IR"} SEEKER ${Math.round(a * 180 / Math.PI)}°`;
    }
    seekerRingEl.classList.toggle("radar-mode", mMode === "radar");
    seekerRingEl.classList.toggle("locked", lState === 3);
  } else {
    seekerRingEl.classList.add("hidden");
  }

  if (mMode && lState >= 2 && lTargetId) {
    const tgtSt = world.getPlaneRenderState(lTargetId);
    const tgtScr = tgtSt ? world.projectToScreen(tgtSt.x, tgtSt.y, tgtSt.z) : null;
    if (tgtScr && tgtScr.visible) {
      lockBoxEl.classList.remove("hidden");
      lockLblEl.classList.remove("hidden");
      lockBoxEl.style.left = `${tgtScr.x}px`;
      lockBoxEl.style.top  = `${tgtScr.y}px`;
      lockBoxEl.classList.toggle("radar-mode", mMode === "radar");
      lockBoxEl.classList.toggle("locked", lState === 3);

      lockLblEl.style.left = `${tgtScr.x}px`;
      lockLblEl.style.top  = `${tgtScr.y}px`;
      lockLblEl.style.color = lState === 3 ? "#ef4444" : (mMode === "radar" ? "#38bdf8" : "#facc15");
      const pct = Math.round((latestFrame?.lockProgress || 0) * 100);
      lockLblEl.textContent = lState === 3
        ? `🔒 ${mMode.toUpperCase()} LOCKED — FIRE [${keyLabel("missileFire")}]`
        : `${mMode.toUpperCase()} LOCKING ${pct}%`;
    } else {
      lockBoxEl.classList.add("hidden");
      lockLblEl.classList.add("hidden");
    }
  } else {
    lockBoxEl.classList.add("hidden");
    lockLblEl.classList.add("hidden");
  }

  cachedSpottedEnemies = computeSpottedEnemies(latestFrame, myState);

  const layer = $("enemyMarkersLayer");
  const seen = new Set();
  for (const p of (latestFrame?.planes || [])) {
    if (p.id === myId || !p.alive || p.wd) continue;
    const isAlly = p.team === myTeam;
    const spotInfo = isAlly ? null : cachedSpottedEnemies.get(p.id);
    if (!isAlly && !spotInfo) continue;

    const st = world.getPlaneRenderState(p.id);
    if (!st) continue;

    const scr = world.projectToScreen(st.x, st.y + 3.4, st.z);
    if (!scr.visible || scr.x < -30 || scr.x > window.innerWidth + 30 || scr.y < -30 || scr.y > window.innerHeight + 30) {
      continue;
    }
    seen.add(p.id);
    let el = markerPool.get(p.id);
    if (!el) {
      el = document.createElement("div");
      el.className = "plane-tag";
      layer.appendChild(el);
      markerPool.set(p.id, el);
    }
    el.style.color   = isAlly ? "#60a5fa" : "#f87171";
    el.style.opacity = isAlly ? "0.95" : spotInfo.alpha.toFixed(2);
    el.style.left    = `${scr.x}px`;
    el.style.top     = `${scr.y}px`;
    const distTxt = scr.dist >= 1000 ? `${(scr.dist / 1000).toFixed(1)}km` : `${Math.round(scr.dist)}m`;
    const acDef = AIRCRAFT[p.ac];
    const acShort = acDef ? `${acDef.name} [T${TIER_ROMAN[acDef.tier]}]` : p.ac;
    const roleIcon = p.rc === "bomber" ? "💣 " : p.rc === "interceptor" ? "⚡ " : "";
    const fireTag = (p.fm || 0) > 0 ? " 🔥" : "";
    const relayTag = (!isAlly && spotInfo.allySpotted) ? " 📡" : "";
    el.innerHTML = `${roleIcon}${escapeHtml(p.name)}${fireTag}${relayTag}<br><span style="opacity:0.85;">${escapeHtml(acShort)} • ${distTxt}</span><div class="box"></div>`;
  }

  for (const [id, el] of Array.from(markerPool.entries())) {
    if (!seen.has(id)) {
      el.remove();
      markerPool.delete(id);
    }
  }

  const bLayer = $("baseMarkersLayer");
  const seenBases = new Set();
  for (const b of (latestFrame?.bases || [])) {
    if (b.hp <= 0) continue;
    const scr = world.projectToScreen(b.x, b.y + 28, b.z);
    if (!scr.visible || scr.x < -40 || scr.x > window.innerWidth + 40 || scr.y < -40 || scr.y > window.innerHeight + 40) {
      continue;
    }
    seenBases.add(b.id);
    let el = baseMarkerPool.get(b.id);
    if (!el) {
      el = document.createElement("div");
      el.className = "base-tag";
      bLayer.appendChild(el);
      baseMarkerPool.set(b.id, el);
    }
    const isAllyBase = b.team === myTeam;
    const opacity = computeBaseMarkerOpacity(isAllyBase, scr.dist);
    el.style.color   = isAllyBase ? "#60a5fa" : "#fbbf24";
    el.style.opacity = opacity.toFixed(2);
    el.style.left    = `${scr.x}px`;
    el.style.top     = `${scr.y}px`;
    const pct = Math.max(0, Math.round((b.hp / Math.max(1, b.maxHp)) * 100));
    const distTxt = scr.dist >= 1000 ? `${(scr.dist / 1000).toFixed(1)}km` : `${Math.round(scr.dist)}m`;
    el.innerHTML = `⬟ ${isAllyBase ? "ALLY" : "TARGET"} ${escapeHtml(b.name)} • ${distTxt}<div class="base-hp-mini"><div style="width:${pct}%;"></div></div>`;
  }

  for (const [id, el] of Array.from(baseMarkerPool.entries())) {
    if (!seenBases.has(id)) {
      el.remove();
      baseMarkerPool.delete(id);
    }
  }
}

function drawAirRadar() {
  const size = radarCanvas.width || 154;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rad = cx - 5;
  const mySpotRange = getSpotRangeForAircraft(myAircraftId);
  const range = Math.max(2800, mySpotRange);
  const ctx = radarCtx;

  ctx.clearRect(0, 0, size, size);
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = "rgba(74, 222, 128, 0.22)";
  ctx.lineWidth = 1;
  for (const f of [0.33, 0.66, 1.0]) {
    ctx.beginPath(); ctx.arc(cx, cy, rad * f, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(cx, 5); ctx.lineTo(cx, size - 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(5, cy); ctx.lineTo(size - 5, cy); ctx.stroke();

  const mySt = world.getPlaneRenderState(myId);
  if (!mySt) return;

  const myHeading = Math.atan2(mySt.fwdX, mySt.fwdZ);
  const cosH = Math.cos(myHeading);
  const sinH = Math.sin(myHeading);

  const toRadar = (wx, wz, clampEdge = true) => {
    const dx = wx - mySt.x;
    const dz = wz - mySt.z;
    const fwd   = dx * sinH + dz * cosH;
    const right = -(dx * cosH - dz * sinH);
    const rx = (right / range) * rad;
    const ry = (-fwd / range) * rad;
    const m = Math.hypot(rx, ry);
    if (clampEdge && m > rad - 4) {
      return { x: cx + (rx / m) * (rad - 4), y: cy + (ry / m) * (rad - 4) };
    }
    return { x: cx + rx, y: cy + ry };
  };

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.clip();

  const aaRadPx = (getAirfieldAaRange(matchTierMax) / range) * rad;
  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const centerPt = toRadar(rw.x, rw.z, false);
    const isAlly = key === myTeam;

    ctx.strokeStyle = isAlly ? "rgba(96, 165, 250, 0.45)" : "rgba(248, 113, 113, 0.55)";
    ctx.fillStyle   = isAlly ? "rgba(59, 130, 246, 0.10)" : "rgba(239, 68, 68, 0.12)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(centerPt.x, centerPt.y, aaRadPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    const p1 = toRadar(rw.x, rw.z - rw.length * 0.5);
    const p2 = toRadar(rw.x, rw.z + rw.length * 0.5);
    ctx.globalAlpha = isAlly ? 1.0 : 0.78;
    ctx.strokeStyle = key === "blue" ? "#60a5fa" : "#f87171";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }
  ctx.restore();

  for (const b of (latestFrame?.bases || [])) {
    if (b.hp <= 0) continue;
    const isAllyBase = b.team === myTeam;
    const dist = Math.hypot(b.x - mySt.x, b.z - mySt.z);
    const pt = toRadar(b.x, b.z);
    ctx.save();
    ctx.globalAlpha = computeBaseMarkerOpacity(isAllyBase, dist);
    ctx.translate(pt.x, pt.y);
    ctx.rotate(Math.PI * 0.25);
    ctx.fillStyle = isAllyBase ? "#38bdf8" : "#facc15";
    ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
    ctx.restore();
  }

  ctx.globalAlpha = 0.95;
  for (const m of (latestFrame?.missiles || [])) {
    const md = Math.hypot(m[2] - mySt.x, m[4] - mySt.z);
    if (md > HA_CONFIG.rwrAlertRange) continue;
    const pt = toRadar(m[2], m[4]);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  for (const p of (latestFrame?.planes || [])) {
    if (p.id === myId || !p.alive || p.wd) continue;
    const isAlly = p.team === myTeam;
    const spotInfo = isAlly ? null : cachedSpottedEnemies.get(p.id);
    if (!isAlly && !spotInfo) continue;

    const st = world.getPlaneRenderState(p.id);
    const pt = toRadar(st ? st.x : p.x, st ? st.z : p.z);
    ctx.globalAlpha = isAlly ? 1.0 : spotInfo.alpha;
    ctx.fillStyle = isAlly ? "#60a5fa" : "#ef4444";
    ctx.beginPath(); ctx.arc(pt.x, pt.y, p.rc === "bomber" ? 4.0 : 3.0, 0, Math.PI * 2); ctx.fill();
  }

  // RWR: direction of enemy radars that are tracking / locking me (bearing only, like a real RWR)
  for (const l of (latestFrame?.rwrLocks || [])) {
    const brg = (l[0] * Math.PI) / 180;
    const rel = brg - myHeading;               // 0 = straight ahead (top of the scope)
    const locked = l[1] >= 2;
    const blink = locked || (Math.floor(performance.now() / 300) % 2 === 0);
    if (!blink) continue;
    // the world is x-LEFT for a plane flying +z (same mapping as toRadar: right = -sin(rel)), so the scope's lateral axis is negated
    const lat = -Math.sin(rel);
    const tx = cx + lat * (rad - 3);
    const ty = cy - Math.cos(rel) * (rad - 3);
    ctx.save();
    ctx.globalAlpha = 1.0;
    ctx.translate(tx, ty);
    ctx.rotate(-rel);
    ctx.fillStyle = locked ? "#fde047" : "#fbbf24";
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(-6, 9);
    ctx.lineTo(6, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = locked ? "rgba(253,224,71,0.55)" : "rgba(251,191,36,0.35)";
    ctx.lineWidth = locked ? 2 : 1;
    ctx.setLineDash(locked ? [] : [4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + lat * (rad - 12), cy - Math.cos(rel) * (rad - 12));
    ctx.stroke();
    ctx.restore();
  }

  ctx.globalAlpha = 1.0;
  ctx.fillStyle = "#4ade80";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 5);
  ctx.lineTo(cx + 3.8, cy + 3.8);
  ctx.lineTo(cx - 3.8, cy + 3.8);
  ctx.closePath();
  ctx.fill();
}

// ==================== EXTERNAL MACH-CONE SONIC BOOM & NEARBY PROP/JET ENGINE AUDIO ====================
function updateSpatialAudioAndSonicBooms(nowMs) {
  const cam = world.getCameraPose();
  SFX.setListener(cam.x, cam.y, cam.z, cam.fx, cam.fy, cam.fz, cam.ux, cam.uy, cam.uz);
  SFX.updateMissileVoices(world.getMissileAudioStates(), HA_CONFIG.machSpeed);
  const mySt = world.getPlaneRenderState(myId);
  if (!mySt) {
    SFX.updateNearbyEngines(0, 1, 0, 1);
    SFX.updateSiren(0, 0, 1);
    return;
  }

  const allStates = world.getAllPlaneRenderStates();
  const C = HA_CONFIG.machSpeed;
  let bestPropLvl = 0, bestPropDoppler = 1.0;
  let bestJetLvl  = 0, bestJetDoppler  = 1.0, bestJetBright = 0.5;
  let bestWhistle = 0, bestWhistleDoppler = 1.0;
  let bestPropProf = null, bestJetProf = null;
  let sirenLvl = 0, sirenSpd = 0, sirenDop = 1.0;

  // own Stuka: the Jericho siren howls while diving, its pitch following the dive speed
  {
    const myDef = AIRCRAFT[mySt.data?.ac];
    if (isStukaSiren(myDef) && mySt.alive) {
      const sp = Math.max(1, mySt.speed);
      const diveSteep = clamp((-mySt.vy / sp - 0.22) / 0.3, 0, 1);
      const spdN = clamp(sp / (myDef.diveMaxSpeed || myDef.maxSpeed * 1.3), 0, 1.2);
      const spdGate = clamp((spdN - 0.40) / 0.2, 0, 1);
      sirenLvl = diveSteep * spdGate * 0.95;
      sirenSpd = clamp((spdN - 0.4) / 0.55, 0, 1);
    }
  }

  const BOOM_MAX_DIST = 2150;

  for (const st of allStates) {
    if (st.id === myId || !st.alive) continue;

    const dx = st.x - mySt.x;
    const dy = st.y - mySt.y;
    const dz = st.z - mySt.z;
    const dist = Math.hypot(dx, dy, dz) || 1;

    const acDef = AIRCRAFT[st.data.ac];
    const isJet = Boolean(acDef?.isJet || st.data.jet);

    const spd = Math.max(1, st.speed);
    const vux = st.vx / spd, vuy = st.vy / spd, vuz = st.vz / spd;
    const alongBehind = dx * vux + dy * vuy + dz * vuz;
    // How fast the source pulls AHEAD of the listener along its own heading. A Mach cone can only sweep over a listener the
    // source is flying past; a listener who overtakes the source (faster along its heading) just slides out of the cone.
    const pullAhead = (st.vx - mySt.vx) * vux + (st.vy - mySt.vy) * vuy + (st.vz - mySt.vz) * vuz;
    const coneSweeps = pullAhead > 6;
    const perpDist = Math.sqrt(Math.max(0, dist * dist - alongBehind * alongBehind));

    const isSupersonic = st.mach >= 0.99 && !st.data.onG;
    const machSq = Math.max(1.02, st.mach * st.mach);
    const conePhase = alongBehind - perpDist * Math.sqrt(machSq - 1.0);

    // Physical Doppler of a moving source: heard pitch = c / (c - v_toward_listener).
    const vToward = -((st.vx * dx + st.vy * dy + st.vz * dz) / dist);
    const doppler = clamp(C / Math.max(C * 0.12, C - vToward), 0.55, 1.5);
    // A supersonic aircraft outruns its own sound: nothing is heard until the Mach cone sweeps over the listener.
    const coneReached = !isSupersonic || conePhase >= 0;

    const maxHearDist = isJet ? (isSupersonic && coneReached ? 1700 : 1050) : 580;
    if (dist < maxHearDist) {
      const atten = Math.pow(1 - dist / maxHearDist, 1.55);
      const thrBoost = 0.45 + 0.55 * (st.data.thr || 0.5);
      let lvl = atten * thrBoost;

      if (isJet) {
        if (!coneReached) lvl *= 0.025;          // zone of silence ahead of the shock
        else if (isSupersonic) lvl *= 1.25;      // engine suddenly loud and clear once the cone has passed
        const rear = clamp(-vToward / (0.5 * C), 0, 1);
        const front = clamp(vToward / (0.8 * C), 0, 1);
        const bright = clamp(0.5 + 0.5 * rear - 0.35 * front, 0, 1);
        if (lvl > bestJetLvl) { bestJetLvl = lvl; bestJetDoppler = doppler; bestJetBright = bright; bestJetProf = acDef ? engineProfile(acDef) : null; }
      } else {
        if (lvl > bestPropLvl) { bestPropLvl = lvl; bestPropDoppler = doppler; bestPropProf = acDef ? engineProfile(acDef) : null; }
      }
    }

    // another pilot's diving Stuka: the siren carries a long way
    if (isStukaSiren(acDef) && dist < 2700) {
      const diveSteep = clamp((-st.vy / spd - 0.22) / 0.3, 0, 1);
      const spdN = clamp(spd / (acDef.diveMaxSpeed || acDef.maxSpeed * 1.3), 0, 1.2);
      const sl = diveSteep * clamp((spdN - 0.40) / 0.2, 0, 1) * Math.pow(1 - dist / 2700, 1.1) * 0.9;
      if (sl > sirenLvl) { sirenLvl = sl; sirenSpd = clamp((spdN - 0.4) / 0.55, 0, 1); sirenDop = doppler; }
    }

    let sb = sonicBoomState.get(st.id);
    if (!sb) {
      sb = {
        wasSupersonic: isSupersonic,
        outside: conePhase < 0,       // listener currently ahead of / beside the shock (hysteresis flag: re-arms only when clearly outside)
        prevAlong: alongBehind,
        lastBoomAt: 0
      };
      sonicBoomState.set(st.id, sb);
    }
    // re-arm only once the listener is clearly outside the cone, so a listener skimming the cone surface (or a jittery heading) cannot re-trigger
    const armMargin = 20 + dist * 0.03;
    if (conePhase < -armMargin) sb.outside = true;

    // 1) the shock front reaches the listener (outside -> inside) while the source is really flying past him
    const crossedMachCone = isSupersonic && coneSweeps && sb.outside && conePhase >= 0 && dist <= BOOM_MAX_DIST;
    // 2) the source breaks Mach 1 right beside / ahead of the listener: only a listener already inside the young cone hears it
    const brokeMachNearby = !sb.wasSupersonic && isSupersonic && coneSweeps && conePhase >= -40 && dist <= BOOM_MAX_DIST;
    // 3) supersonic flyby: the source passes abeam of the listener (the cone lands a moment later; this just keeps the crack close to the pass)
    const supersonicPassAbreast = isSupersonic && coneSweeps && sb.outside && sb.prevAlong < 0 && alongBehind >= 0 && dist <= 950;

    if ((crossedMachCone || brokeMachNearby || supersonicPassAbreast) && (nowMs - sb.lastBoomAt > 3800)) {
      sb.outside = false;
      sb.lastBoomAt = nowMs;
      const boomVol = clamp(1.12 - (dist / (BOOM_MAX_DIST + 180)), 0.16, 1.0);
      SFX.play("sonic_boom", boomVol);
      sb.whistleAt = nowMs + 175;          // squeal starts right after the second crack of the boom (~0.135 s + crack)
      sb.whistleDist = dist;
    }

    // Falling squeal that follows the boom: starts just after the second crack, lasts ~1.6 s.
    if (sb.whistleAt && isJet) {
      const el = (nowMs - sb.whistleAt) / 1000;
      if (el > 1.7) {
        sb.whistleAt = 0;
      } else if (el >= 0) {
        const wd = Math.max(40, sb.whistleDist || dist);
        const fast = clamp((spd / C - 0.62) / 0.4, 0, 1);
        const timeFade = Math.exp(-el / 0.7) * Math.min(1, el / 0.05 + 0.2);
        const wl = fast * fast * (3 - 2 * fast) * timeFade * clamp(1.12 - wd / 2330, 0.18, 1);
        if (wl > bestWhistle) {
          bestWhistle = wl;
          bestWhistleDoppler = Math.min(doppler, 1) * (1 - 0.32 * clamp(el / 1.5, 0, 1));
        }
      }
    }

    sb.wasSupersonic = isSupersonic;
    if (conePhase >= 0 && !coneSweeps) sb.outside = false;     // listener is inside (or overtaking out of) the cone: nothing to re-arm until he is clearly outside
    sb.prevAlong = alongBehind;
  }

  SFX.updateNearbyEngines(bestPropLvl, bestPropDoppler, bestJetLvl, bestJetDoppler, bestWhistle, bestWhistleDoppler, bestJetBright, bestPropProf, bestJetProf);
  SFX.updateSiren(sirenLvl, sirenSpd, sirenDop);
}

// ==================== INPUT CONTROLS (3D HANGAR ORBIT + BRIEFING SAFE + FLIGHT) ====================
let bombTapQueued = false;

window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.w = keys.s = keys.pu = keys.pd = keys.a = keys.d = keys.q = keys.e = keys.c = keys.j = keys.x = keys.space = false; pressedCodes.clear();
  firing = false;
  isRightDragging = false;
  hangarDragging = false;
  ejectHoldSec = 0;
  ejectSent = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inMatch) {
    if (loggedIn && !techTreeOpen && e.button === 0) {
      hangarDragging = true;
      hangarDragX = e.clientX;
      hangarDragY = e.clientY;
    }
    return;
  }
  if (waitingDeploy) return;

  SFX.unlock();

  if (e.button !== 0) {                      // any other mouse button can be bound to an action (free look = right button by default)
    const mcode = "Mouse" + e.button, mact = actionForCode(mcode);
    if (mact && !isKeybindsOpen()) {
      e.preventDefault();
      if (!pressedCodes.has(mcode)) { pressedCodes.add(mcode); applyHeldKeys(); runAction(mact); }
    }
  }

  if (e.button === 2) {
    isRightDragging = true;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    return;
  }

  if (e.button === 0) {
    if (document.pointerLockElement !== canvas && !lockUnavailable) {
      tryLockPointer();          // the click that captures the mouse never fires a shot
      return;
    }
    firing = true;
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button !== 0 && pressedCodes.delete("Mouse" + e.button)) applyHeldKeys();
  if (e.button === 0) {
    firing = false;
    hangarDragging = false;
  }
  if (e.button === 2) isRightDragging = false;
});

window.addEventListener("mousemove", (e) => {
  if (!inMatch) {
    if (hangarDragging) {
      const dx = e.clientX - hangarDragX;
      const dy = e.clientY - hangarDragY;
      hangarDragX = e.clientX;
      hangarDragY = e.clientY;
      hangarOrbitYaw -= dx * 0.0065;
      hangarOrbitPitch = clamp(hangarOrbitPitch + dy * 0.0045, 0.08, 0.75);
    }
    return;
  }
  if (waitingDeploy) return;

  let dx = 0, dy = 0;
  if (document.pointerLockElement === canvas) {
    dx = e.movementX;
    dy = e.movementY;
  } else if (isRightDragging) {
    dx = (e.clientX - lastDragX) * 1.5;
    dy = (e.clientY - lastDragY) * 1.5;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
  } else {
    return;
  }

  const sens = 0.0024;
  if (keys.c) {
    freeYaw -= dx * sens;
    freePitch = clamp(freePitch - dy * sens, -1.35, 1.35);
  } else if (currentGlocSec <= 0) {
    aimYaw -= dx * sens;
    aimPitch = clamp(aimPitch - dy * sens, -1.38, 1.38);
  }
});

window.addEventListener("wheel", (e) => {
  if (!inMatch || waitingDeploy || currentGlocSec > 0) return;
  throttleCmd = clamp(throttleCmd - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });

function applyHeldKeys() {
  const held = (id) => { for (const cc of pressedCodes) if (actionForCode(cc) === id) return true; return false; };
  keys.w = held("throttleUp"); keys.s = held("throttleDown");
  keys.pu = held("pitchUp"); keys.pd = held("pitchDown");
  keys.a = held("rollLeft"); keys.d = held("rollRight");
  keys.q = held("rudderLeft"); keys.e = held("rudderRight");
  keys.x = held("bombs"); keys.space = held("fireGuns");
  const c0 = keys.c; keys.c = held("freeLook");
  if (keys.c && !c0) { freeYaw = aimYaw; freePitch = aimPitch; }
  const j0 = keys.j; keys.j = held("eject");
  if (!keys.j && j0) { ejectHoldSec = 0; ejectSent = false; }
}

// Never let an accidental Ctrl+W / Shift trick close the page in the middle of a match (the browser asks first)
window.addEventListener("beforeunload", (e) => { if (inMatch) { e.preventDefault(); e.returnValue = ""; return ""; } });
try {
  installKeybindsUi({ graphics: {
    options: QUALITY_LIST.map((q) => ({ id: q.id, name: q.name })),
    current: QUALITY_ID,
    canChange: () => !inMatch,
    onChange: (id) => { addToast("Applying graphics quality… the page will reload (sign in again).", "#93c5fd"); setTimeout(() => setQualityAndReload(id), 600); }
  }, audio: {
    get: () => SFX.getVolumes(),
    set: (cat, v) => SFX.setVolume(cat, v),
    reset: () => { for (const c of ["master", "explosions", "engines", "radar", "warnings", "weapons", "effects"]) SFX.setVolume(c, 1); },
    test: (kind) => { SFX.unlock(); SFX.play(kind, 0.9); }
  } });
} catch (err) { console.warn("keybinds UI failed", err); }
// bottom key-hint strip, built from the CURRENT bindings (first key of each action)
function refreshControlsBar() {
  const el = $("hudControlsBar");
  if (!el) return;
  const k1 = (id) => { const b = getBinding(id).filter(Boolean); return b.length ? codeLabel(b[0]) : "–"; };
  const item = (keys, what) => `<b>${keys}</b> ${what}`;
  el.innerHTML = [
    item("Mouse", "Aim"), item("LMB", "Guns"),
    item(`${k1("pitchUp")}/${k1("pitchDown")}`, "Pitch"), item(`${k1("throttleUp")}/${k1("throttleDown")}`, "Thr"),
    item(`${k1("rollLeft")}/${k1("rollRight")}`, "Roll"), item(`${k1("rudderLeft")}/${k1("rudderRight")}`, "Yaw"),
    item(k1("missileFire"), "Missile"), item(k1("flaps"), "Flaps"), item(k1("gear"), "Gear"), item(k1("airbrake"), "Brake"), item(k1("freeLook"), "Look"),
    item("⚙", "All keys")
  ].join(" · ");
}
try { refreshControlsBar(); onBindingsChange(refreshControlsBar); } catch (err) {}
// the ⚙ button lives in a toolbar of the current screen (hangar header / match HUD) so it never sits on top of other controls
function dockSettingsButton(where) {
  try {
    if (where === "match") dockKeysButton(document.querySelector(".hud-top-right .interactive"), true);
    else if (where === "hangar") dockKeysButton(document.querySelector("#hangarScreen .hangar-controls"));
    else dockKeysButton(null);
  } catch (err) {}
}
window.addEventListener("ha-keys-modal", () => { pressedCodes.clear(); applyHeldKeys(); });
(function installModeButton() {            // "⇄ MODE SELECT": back to the Air / Naval choice (the shipyard has the same button)
  const add = () => {
    const bar = document.querySelector("#hangarScreen .hangar-controls");
    if (!bar) return false;
    if (document.getElementById("modeSelectBtn")) return true;
    const b = document.createElement("button");
    b.id = "modeSelectBtn"; b.className = "btn"; b.textContent = "⇄ MODE SELECT"; b.title = "Back to the Air / Naval selection";
    b.style.cssText = "border-color:rgba(245,158,11,.6);color:#fbbf24;";
    b.onclick = () => { if (inQueue) { addToast("Leave the queue before changing mode.", "#facc15"); return; } showModeSelect(); };
    bar.insertBefore(b, bar.firstChild);
    return true;
  };
  if (!add()) document.addEventListener("DOMContentLoaded", add);
})();

function cycleFlapsLocal() {
  const lp = localPred;
  if (!lp || !lp.alive) return;
  const fdef = AIRCRAFT[lp.aircraftId] || AIRCRAFT.sopwith_camel;
  if (!hasFlaps(fdef) || currentGlocSec > 0 || (lp.flapBrokenL && lp.flapBrokenR)) { if (!hasFlaps(fdef)) addToast("This aircraft has no flaps.", "#94a3b8"); else if (lp.flapBrokenL && lp.flapBrokenR) addToast("Both flaps are gone!", "#f87171"); return; }
  lp.flapStage = nextFlapStage(fdef, lp.flapStage || 0, Boolean(lp.gearDown), { retractable: lp.gearRetractable !== false, onGround: Boolean(lp.onGround), speed: Math.hypot(lp.vx || 0, lp.vy || 0, lp.vz || 0) });
  localFlapChangeAt = performance.now();
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (techTreeOpen) {
      techTreeOpen = false;
      hideTreeHoverPreview();
      hideEl("techTreeModal");
      return;
    }
    if ($("redeemModal") && !$("redeemModal").classList.contains("hidden")) {
      hideEl("redeemModal");
      return;
    }
    if ($("adminModal") && !$("adminModal").classList.contains("hidden")) {
      hideEl("adminModal");
      return;
    }
  }

  if (!inMatch || waitingDeploy || isKeybindsOpen()) return;
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;

  const code = codeOf(e);
  const act = actionForCode(code);
  if (!act) return;
  if (code === "Space" || code.startsWith("Arrow")) e.preventDefault();
  if (e.ctrlKey || e.metaKey || e.altKey) return;       // browser shortcuts (Ctrl+W, Alt+F4 ...) are never treated as game input
  pressedCodes.add(code);
  applyHeldKeys();
  if (e.repeat) return;

  runAction(act);
});

// an action fired by a key press OR a bound mouse button
function runAction(act) {
  if (act === "bombs") bombTapQueued = true;
  else if (act === "missileMode") net.send({ type: "toggle_missile_mode" });
  else if (act === "missileFire") net.send({ type: "fire_missile" });
  else if (act === "flares") net.send({ type: "deploy_flare" });
  else if (act === "gunner") net.send({ type: "toggle_gunner" });
  else if (act === "flaps") { cycleFlapsLocal(); net.send({ type: "cycle_flaps" }); }
  else if (act === "airbrake") {
    const lp = localPred;
    if (lp && lp.alive && currentGlocSec <= 0) {
      const adef = AIRCRAFT[lp.aircraftId] || AIRCRAFT.sopwith_camel;
      if (!hasAirbrake(adef)) addToast("This aircraft has no air brakes.", "#94a3b8");
      else { lp.abOn = !lp.abOn; localAbChangeAt = performance.now(); }
    }
    net.send({ type: "toggle_airbrake" });
  }
  else if (act === "gear") {
    if (localPred && localPred.alive && localPred.gearRetractable && !localPred.gearBroken && !localPred.onGround && currentGlocSec <= 0) {
      localPred.gearDown = !localPred.gearDown;
      localGearChangeAt = performance.now();
    }
    net.send({ type: "toggle_gear" });
  }
  else if (act === "cockpit") {
    cockpitView = !cockpitView;
    addToast(cockpitView ? "Cockpit View" : "3rd-Person Chase View", "#38bdf8");
  }
}

window.addEventListener("keyup", (e) => {
  const code = codeOf(e);
  if (pressedCodes.delete(code)) applyHeldKeys();
});

// ==================== LIVE NET / PERF READOUT (ping, server load, fps) ====================
// Tells at a glance whether lag comes from the network/host or from the PC. F3 hides/shows it.
const netInfoEl = (() => {
  const el = document.createElement("div");
  el.id = "netInfo";
  el.style.cssText = "position:fixed;left:8px;top:6px;z-index:9999;font:11px/1.2 ui-monospace,Consolas,monospace;color:#cbd5e1;background:rgba(2,6,23,0.55);padding:3px 7px;border-radius:5px;pointer-events:none;white-space:nowrap";
  el.textContent = "…";
  document.body.appendChild(el);
  return el;
})();
let netInfoOn = true, pingMs = -1, pingAvg = -1, srvTickMs = 0, srvGapMs = 0, fpsShown = 0, fpsFramesPrev = 0, fpsAtPrev = performance.now();
window.addEventListener("keydown", (e) => { if (e.key === "F3") { e.preventDefault(); netInfoOn = !netInfoOn; netInfoEl.style.display = netInfoOn ? "block" : "none"; } });
setInterval(() => { try { net.send({ type: "ping", t: Date.now() }); } catch (e) {} }, 2000);
function onPong(msg) {
  const rtt = Date.now() - (msg.t || 0);
  if (rtt < 0 || rtt > 20000) return;
  pingMs = rtt; pingAvg = pingAvg < 0 ? rtt : pingAvg + (rtt - pingAvg) * 0.3;
  srvTickMs = msg.tk || 0; srvGapMs = msg.gap || 0;
}
setInterval(() => {
  const now = performance.now();
  fpsShown = Math.round((NETSTAT.frames - fpsFramesPrev) * 1000 / Math.max(1, now - fpsAtPrev));
  fpsFramesPrev = NETSTAT.frames; fpsAtPrev = now;
  if (!netInfoOn) return;
  const c = pingAvg < 0 ? "#94a3b8" : pingAvg < 90 ? "#4ade80" : pingAvg < 170 ? "#facc15" : "#f87171";
  const fc = !inMatch ? "#94a3b8" : fpsShown >= 50 ? "#4ade80" : fpsShown >= 30 ? "#facc15" : "#f87171";
  netInfoEl.innerHTML = `<span style="color:${c}">PING ${pingAvg < 0 ? "--" : Math.round(pingAvg)} ms</span> · SRV ${srvTickMs.toFixed(1)} ms${srvGapMs > 60 ? ` <span style="color:#f87171">(gap ${srvGapMs})</span>` : ""} · <span style="color:${fc}">${inMatch ? fpsShown + " FPS" : "—"}</span> · Q:${QUALITY_ID}`;
}, 1000);

// Send Compact Flight Control Inputs ("fi") at 25 Hz
setInterval(() => {
  if (!inMatch || waitingDeploy) return;
  const inp = getCurrentFlightInput();
  const wantsBomb = inp.bombing || bombTapQueued;
  bombTapQueued = false;
  const seq = ++inputSeq;

  if (localPred && localPred.alive) {
    predHistory.push({
      seq,
      ts: performance.now(),
      x: localPred.x,
      y: localPred.y,
      z: localPred.z,
      vx: localPred.vx,
      vy: localPred.vy,
      vz: localPred.vz,
      q: { x: localPred.q.x, y: localPred.q.y, z: localPred.q.z, w: localPred.q.w }
    });
    if (predHistory.length > 60) predHistory.shift();
  }

  const sendCtl = net.sendLossy || net.send;   // lossy when the uplink is congested (falls back to a plain send with an older clientNet.js)
  sendCtl({
    type: "fi",
    s: seq,
    ax: Math.round(inp.aimX * 1000) / 1000,
    ay: Math.round(inp.aimY * 1000) / 1000,
    az: Math.round(inp.aimZ * 1000) / 1000,
    r: inp.rollInput,
    y: inp.rudder,
    p: inp.pitch,
    d: inp.brake ? 1 : 0,
    t: Math.round(inp.throttle * 100) / 100,
    f: inp.firing ? 1 : 0,
    b: wantsBomb ? 1 : 0,
    fl: inp.freeLook ? 1 : 0
  });
}, 40);

// ==================== MAIN 60 FPS HANGAR / BRIEFING / FLIGHT LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const rawDt = Math.max(0.001, (nowMs - lastFrameMs) / 1000);
  const dt = Math.min(0.05, rawDt);
  lastFrameMs = nowMs;
  NETSTAT.frames++; if (rawDt > 0.05) { NETSTAT.slow++; NETSTAT.lostMs += (rawDt - 0.05) * 1000; }

  if (studioApi && studioApi.active) {           // dev-only Cinema Studio (cinemaStudio.js): it renders the world itself
    try { studioApi.frame(rawDt); } catch (e) { if (!studioApi._warned) { studioApi._warned = true; console.error("cinema studio frame", e); } }
    return;
  }

  if (navalApi && navalApi.active) {            // shipyard / naval battle: the naval client draws everything (the aircraft world is idle)
    try { navalApi.frame(rawDt, nowMs); } catch (e) { if (!navalApi._warned) { navalApi._warned = true; console.error("naval frame", e); } }
    return;
  }

  if (!inMatch) {
    if (matchLoadingActive) return;                                        // loading screen is up: nothing to draw behind it
    if (bootBlackActive && !(introCin && introCin.active)) return;         // black until the film is ready
    if (introCin && introCin.active) {          // intro film: it renders the world itself while worldActive, then hands over to the hangar
      introCin.frame(rawDt);
      if (introCin && introCin.worldActive) return;
    }
    if (!hangarDragging) hangarOrbitYaw += dt * 0.14;
    const eqId = myProfile?.selectedPlane || "sopwith_camel";
    const isBroken = !myProfile?.isDev && Boolean((myProfile?.broken?.[eqId] || 0) > 0);
    const eqSkin = getEquippedSkinForPlane(myProfile, eqId);
    let eqLoad = null;
    try {
      if (hangarLoadCache.prof === myProfile && hangarLoadCache.id === eqId) eqLoad = hangarLoadCache.lo;
      else { const d0 = AIRCRAFT[eqId]; if (d0 && myProfile) eqLoad = resolveOwnedLoadout(myProfile, d0); hangarLoadCache = { prof: myProfile, id: eqId, lo: eqLoad }; }
    } catch (e) { eqLoad = null; }
    world.renderFullHangar(dt, eqId, hangarOrbitYaw, hangarOrbitPitch, isBroken, eqSkin, eqLoad);

    if (techTreeOpen && hoveredTreePlaneId) {
      hoverPreviewYaw += dt * 0.85;
      const hoverSkin = getEquippedSkinForPlane(myProfile, hoveredTreePlaneId);
      world.renderHoverMiniPreview($("ttHoverCanvas"), hoveredTreePlaneId, hoverPreviewYaw, hoverSkin);
    }
    return;
  }

  if (waitingDeploy) {
    const cdEl = $("briefCountdown");
    if (cdEl) {
      if (briefCountdownEnd > 0) {
        const left = Math.max(0, Math.ceil((briefCountdownEnd - nowMs) / 1000));
        cdEl.textContent = left > 0 ? `STARTS IN ${left}` : (briefReadied ? "LAUNCHING..." : "BATTLE STARTED - PRESS READY");
        cdEl.style.color = left <= 3 ? "#f87171" : "#fde68a";
      } else cdEl.textContent = "WAITING FOR PILOTS...";
    }
    SFX.updateEngine(false);
    SFX.updateSeekerTone(null, 0, 0);
    SFX.updateRwrWarning(false, dt);
    SFX.updateNearbyEngines(0, 1, 0, 1);
    world.render(dt, myId, null, { briefing: true, team: myTeam }, null);
    return;
  }

  if (currentGlocSec <= 0 && localPred && localPred.alive && !keys.c && (keys.pu || keys.pd)) {
    const nb = getPlaneBasis(localPred.q);          // while the elevator key is held the aim pitch follows the nose (no snap-back on release)
    aimPitch = clamp(Math.asin(clamp(nb.fwd.y, -1, 1)), -1.38, 1.38);
  }
  if (currentGlocSec <= 0) {
    if (keys.w) throttleCmd = clamp(throttleCmd + 0.58 * dt, 0, 1);
    if (keys.s) throttleCmd = clamp(throttleCmd - 0.65 * dt, 0, 1);
  }

  if (hitMarkerTimer > 0) hitMarkerTimer = Math.max(0, hitMarkerTimer - dt);

  const curInp = getCurrentFlightInput();
  if (localPred && localPred.alive) {
    const myDef = AIRCRAFT[localPred.aircraftId] || AIRCRAFT.sopwith_camel;
    // Fixed-timestep prediction: constant sub-steps (deterministic, independent of the display frame rate).
    // Uses the REAL elapsed time (not the 50 ms-capped render dt): when the frame rate dips below 20 fps the prediction used to run in
    // slow motion, fall behind the server and get "rolled back" every snapshot. Up to 250 ms of catch-up (30 cheap 1/120 s steps).
    predAccumulator = Math.min(predAccumulator + rawDt, 0.25);
    while (predAccumulator >= PRED_FIXED_DT) {
      predAccumulator -= PRED_FIXED_DT;
      stepFlightKinematics(localPred, myDef, curInp, PRED_FIXED_DT, currentMapId, true);
      applySmoothReconciliation(PRED_FIXED_DT);
    }

    if (nowMs - lastHudPredMs >= 50) {
      lastHudPredMs = nowMs;
      updateLiveFlightInstruments(localPred, myDef);
    }
  }

  // mechanical sounds follow the (predicted) state, so they play the moment the key is pressed
  if (localPred && localPred.alive) {
    if (sndGearPrev !== null && localPred.gearDown !== sndGearPrev) SFX.play(localPred.gearDown ? "gear_down" : "gear_up", 0.9);
    if (sndFlapPrev !== null && (localPred.flapStage || 0) !== sndFlapPrev) SFX.play("flaps", 0.9);
    const brkOpen = (localPred.brk || 0) > 0.5;
    if (sndBrkPrev !== null && brkOpen !== sndBrkPrev) SFX.play("flaps", 0.7);
    sndBrkPrev = brkOpen;
    sndGearPrev = Boolean(localPred.gearDown); sndFlapPrev = localPred.flapStage || 0;
  } else { sndGearPrev = null; sndFlapPrev = null; sndBrkPrev = null; }

  const aimVec = { x: curInp.aimX, y: curInp.aimY, z: curInp.aimZ };
  const freeVec = keys.c ? getVecFromAngles(freeYaw, freePitch) : null;

  world.render(dt, myId, aimVec, {
    cockpit: cockpitView,
    freeLookDir: freeVec,
    gunnerMode
  }, localPred);

  updateDualReticlesAndMarkers();
  updateGForceOverlays(dt);
  updateSpatialAudioAndSonicBooms(nowMs);

  const mySt = world.getPlaneRenderState(myId);
  const ejectBox = $("ejectBox");

  if (mySt && mySt.data.alive && !mySt.data.wd) {
    const p = mySt.data;
    const def = AIRCRAFT[p.ac] || AIRCRAFT.sopwith_camel;
    const src = (localPred && localPred.alive) ? localPred : p;
    const spd = Math.hypot(src.vx, src.vy, src.vz);
    const engineHp = Array.isArray(p.pt) ? p.pt[3] : 100;
    const thrVal = (localPred && localPred.alive) ? localPred.throttle : (p.thr || 0);
    const stlVal = (localPred && localPred.alive) ? (localPred.stalling || 0) : (p.stl || 0);

    const effThr = engineHp <= 0 ? 0 : thrVal * (0.35 + 0.65 * (engineHp / 100));
    SFX.setOwnMach(spd / HA_CONFIG.machSpeed, true);
    SFX.updateEngine(true, effThr, spd / def.maxSpeed, stlVal, def.mass >= 4000, Boolean(def.isJet), Boolean(def.afterburner), engineProfile(def));
    SFX.updateSeekerTone(latestFrame?.missileMode, latestFrame?.lockState || 0, nowMs * 0.001);
    SFX.updateRwrWarning(Boolean(latestFrame?.incomingMissile), dt, rwrLockLevel(latestFrame));

    const canFireFront = !gunnerMode && p.hfg && p.ammo > 0;
    const canFireTurret = gunnerMode && p.gc > 0;
    if ((firing || keys.space) && !p.onG && (canFireFront || canFireTurret) && currentGlocSec <= 0) {
      const rate = gunnerMode ? 8.0 : Math.max(2, myGunRate || def.fireRate || 8);
      const gapMs = 1000 / rate;
      if (nowMs - lastFireSfxAt >= gapMs) {
        lastFireSfxAt = nowMs;
        SFX.play(!gunnerMode && (myGunDmg || def.damage) >= 28 ? "cannon" : "mg", 0.85);
      }
    }

    if (keys.j && !ejectSent) {
      ejectHoldSec += dt;
      const rem = Math.max(0, HA_CONFIG.ejectHoldSec - ejectHoldSec);
      const pct = clamp((ejectHoldSec / HA_CONFIG.ejectHoldSec) * 100, 0, 100);
      ejectBox.classList.remove("hidden");
      $("ejectSecTxt").textContent = `HOLD [${keyLabel("eject")}] TO EJECT: ${rem.toFixed(1)}s`;
      $("ejectBarFill").style.width = `${Math.round(pct)}%`;
      if (ejectHoldSec >= HA_CONFIG.ejectHoldSec) {
        ejectSent = true;
        ejectBox.classList.add("hidden");
        net.send({ type: "eject_pilot" });
      }
    } else {
      ejectHoldSec = 0;
      ejectBox.classList.add("hidden");
    }
  } else {
    ejectHoldSec = 0;
    ejectSent = false;
    ejectBox.classList.add("hidden");
    SFX.updateEngine(false);
    SFX.updateSeekerTone(null, 0, 0);
    SFX.updateRwrWarning(false, dt);
  }

  if (nowMs - lastRadarMs >= 100) {
    lastRadarMs = nowMs;
    drawAirRadar();
  }
}

// ==================== PLAYER REDEEM CODE & DEV-ONLY ADMIN PANEL ====================
function fmtExpiresClient(expiresAt, nowMs = Date.now()) {
  if (!expiresAt || expiresAt <= 0) return "PERMANENT";
  const remMs = expiresAt - nowMs;
  if (remMs <= 0) return "EXPIRED";
  const totalMin = Math.ceil(remMs / 60000);
  if (totalMin < 60) return `${totalMin}m left`;
  const h = Math.floor(totalMin / 60);
  if (h < 24) return `${h}h ${totalMin % 60}m left`;
  return `${Math.floor(h / 24)}d ${h % 24}h left`;
}

// Player Redeem Modal
$("openRedeemBtn").onclick = () => {
  hideEl("redeemFeedback");
  $("redeemCodeInput").value = "";
  showEl("redeemModal");
  setTimeout(() => $("redeemCodeInput").focus(), 30);
};
$("closeRedeemBtn").onclick = () => hideEl("redeemModal");
$("submitRedeemBtn").onclick = () => {
  const code = ($("redeemCodeInput").value || "").trim().toUpperCase();
  if (!code) return;
  net.send({ type: "redeem_code", code });
};
$("redeemCodeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("submitRedeemBtn").click();
});

// Populate Admin Aircraft & Skin Dropdowns once
let adminDropdownsInit = false;
function initAdminDropdowns() {
  if (adminDropdownsInit) return;
  adminDropdownsInit = true;

  const acSel = $("admCodeAircraft");
  if (acSel) {
    acSel.innerHTML = `<option value="">— None —</option>`;
    const sorted = AIRCRAFT_LIST.slice().sort((a, b) =>
      a.nation.localeCompare(b.nation) || a.tier - b.tier || a.name.localeCompare(b.name)
    );
    for (const ac of sorted) {
      const opt = document.createElement("option");
      opt.value = ac.id;
      const nat = getNationInfo(ac.nation);
      const premTag = ac.premium ? " ★PREM" : "";
      opt.textContent = `${nat.flag} [T-${TIER_ROMAN[ac.tier]}] ${ac.name}${premTag}`;
      acSel.appendChild(opt);
    }
  }

  const skSel = $("admCodeSkin");
  if (skSel) {
    skSel.innerHTML = `<option value="">— None —</option>`;
    for (const [acId, skins] of Object.entries(AIRCRAFT_SKINS)) {
      const acName = AIRCRAFT[acId]?.name || acId;
      for (const sk of skins) {
        const opt = document.createElement("option");
        opt.value = `${acId}|${sk.id}`;
        opt.textContent = `${acName} — ${sk.name} (${sk.price} S)`;
        skSel.appendChild(opt);
      }
    }
  }
}

function setAdminTab(tab) {
  const isBans = tab !== "codes";
  $("adminBansView").classList.toggle("hidden", !isBans);
  $("adminCodesView").classList.toggle("hidden", isBans);
  $("adminTabBansBtn").className  = isBans ? "btn btn-amber btn-sm" : "btn btn-sm";
  $("adminTabCodesBtn").className = !isBans ? "btn btn-amber btn-sm" : "btn btn-sm";
}

function renderAdminPanelState(st) {
  const now = st.now || Date.now();
  $("adminTotalAccTxt").textContent = `${st.totalAccounts || 0} ACCOUNTS`;

  // 1. Online Pilots
  const onlEl = $("admOnlineList");
  onlEl.innerHTML = "";
  const online = st.onlinePlayers || [];
  if (online.length === 0) {
    onlEl.innerHTML = `<div class="muted" style="font-size:0.72rem;">No pilots online.</div>`;
  } else {
    for (const p of online) {
      const row = document.createElement("div");
      row.className = "admin-row";
      row.innerHTML = `
        <div>
          <strong style="color:${p.isDev ? "#fde68a" : "#f8fafc"};">${escapeHtml(p.name)}</strong>
          ${p.isDev ? `<span class="badge badge-gold">DEV</span>` : ""}
          <span class="mono muted" style="margin-left:6px;">IP: ${escapeHtml(p.ip)}</span>
          ${p.inMatch ? `<span class="badge badge-amber" style="margin-left:5px;">IN BATTLE</span>` : ""}
        </div>
        <div style="display:flex; gap:4px;"></div>
      `;
      if (!p.isDev) {
        const b1 = document.createElement("button");
        b1.className = "btn btn-amber btn-xs";
        b1.textContent = "Fill Acc Ban";
        b1.onclick = () => { $("admBanAccName").value = p.name; };

        const b2 = document.createElement("button");
        b2.className = "btn btn-red btn-xs";
        b2.textContent = "Fill IP Ban";
        b2.onclick = () => { $("admBanIpAddr").value = p.ip; };

        row.lastElementChild.append(b1, b2);
      }
      onlEl.appendChild(row);
    }
  }

  // 2. Account Bans
  const accEl = $("admAccBansList");
  accEl.innerHTML = "";
  const accBans = st.accountBans || [];
  if (accBans.length === 0) {
    accEl.innerHTML = `<div class="muted" style="font-size:0.72rem;">No active account bans.</div>`;
  } else {
    for (const b of accBans) {
      const row = document.createElement("div");
      row.className = "admin-row";
      row.innerHTML = `
        <div>
          <strong style="color:#fca5a5;">${escapeHtml(b.nameLower)}</strong>
          <span class="badge ${b.expiresAt ? "badge-amber" : "badge-red"}" style="margin-left:5px;">${fmtExpiresClient(b.expiresAt, now)}</span>
          <div class="muted" style="font-size:0.65rem;">${escapeHtml(b.reason || "")}</div>
        </div>
      `;
      const ub = document.createElement("button");
      ub.className = "btn btn-green btn-xs";
      ub.textContent = "Unban";
      ub.onclick = () => net.send({ type: "admin_unban_account", targetName: b.nameLower });
      row.appendChild(ub);
      accEl.appendChild(row);
    }
  }

  // 3. IP Bans
  const ipEl = $("admIpBansList");
  ipEl.innerHTML = "";
  const ipBans = st.ipBans || [];
  if (ipBans.length === 0) {
    ipEl.innerHTML = `<div class="muted" style="font-size:0.72rem;">No active IP bans.</div>`;
  } else {
    for (const b of ipBans) {
      const row = document.createElement("div");
      row.className = "admin-row";
      row.innerHTML = `
        <div>
          <strong class="mono" style="color:#fca5a5;">${escapeHtml(b.ip)}</strong>
          <span class="badge ${b.expiresAt ? "badge-amber" : "badge-red"}" style="margin-left:5px;">${fmtExpiresClient(b.expiresAt, now)}</span>
          <div class="muted" style="font-size:0.65rem;">${escapeHtml(b.reason || "")}</div>
        </div>
      `;
      const ub = document.createElement("button");
      ub.className = "btn btn-green btn-xs";
      ub.textContent = "Unban";
      ub.onclick = () => net.send({ type: "admin_unban_ip", ip: b.ip });
      row.appendChild(ub);
      ipEl.appendChild(row);
    }
  }

  // 4. Redeem Codes
  const cEl = $("admCodesList");
  cEl.innerHTML = "";
  const codes = st.redeemCodes || [];
  if (codes.length === 0) {
    cEl.innerHTML = `<div class="muted" style="font-size:0.72rem;">No redeem codes created yet.</div>`;
  } else {
    for (const c of codes) {
      const parts = [];
      if (c.silver > 0) parts.push(`${c.silver.toLocaleString()} Silver`);
      if (c.xp > 0) parts.push(`${c.xp.toLocaleString()} XP (${(c.xpNation || "active").toUpperCase()})`);
      if (c.aircraftId) parts.push(`✈ ${AIRCRAFT[c.aircraftId]?.name || c.aircraftId}`);
      if (c.skinKey) {
        const [sAc, sId] = c.skinKey.split("|");
        const sObj = (AIRCRAFT_SKINS[sAc] || []).find((sk) => sk.id === sId);
        parts.push(`🎨 ${sObj?.name || sId}`);
      }
      const usesTxt = c.maxUses > 0 ? `${c.usedCount || 0}/${c.maxUses} uses` : `${c.usedCount || 0} uses (∞)`;
      const expTxt = fmtExpiresClient(c.expiresAt, now);

      const row = document.createElement("div");
      row.className = "admin-row";
      row.innerHTML = `
        <div style="min-width:0; flex:1;">
          <div>
            <strong class="mono" style="color:#4ade80; letter-spacing:0.08em;">${escapeHtml(c.code)}</strong>
            <span class="badge ${expTxt === "EXPIRED" ? "badge-red" : c.expiresAt ? "badge-amber" : "badge-cyan"}" style="margin-left:5px;">${expTxt}</span>
            <span class="badge badge-slate" style="margin-left:4px;">${usesTxt}</span>
          </div>
          <div class="muted" style="font-size:0.66rem; margin-top:2px;">${escapeHtml(parts.join(" • "))}</div>
        </div>
        <div style="display:flex; gap:4px;"></div>
      `;

      const cp = document.createElement("button");
      cp.className = "btn btn-amber btn-xs";
      cp.textContent = "Copy";
      cp.onclick = () => {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(c.code).then(() => addToast(`Copied code "${c.code}"!`, "#4ade80"));
        } else {
          fallbackCopyText(c.code);
        }
      };

      const del = document.createElement("button");
      del.className = "btn btn-red btn-xs";
      del.textContent = "Delete";
      del.onclick = () => net.send({ type: "admin_delete_code", code: c.code });

      row.lastElementChild.append(cp, del);
      cEl.appendChild(row);
    }
  }
}

$("openAdminBtn").onclick = () => {
  if (!myProfile?.isDev) return;
  initAdminDropdowns();
  showEl("adminModal");
  net.send({ type: "admin_get_state" });
};
$("closeAdminBtn").onclick     = () => hideEl("adminModal");
$("adminRefreshBtn").onclick   = () => net.send({ type: "admin_get_state" });
$("adminTabBansBtn").onclick   = () => setAdminTab("bans");
$("adminTabCodesBtn").onclick  = () => setAdminTab("codes");

$("admBanAccPreset").onchange = () => { $("admBanAccMin").value = $("admBanAccPreset").value; };
$("admBanIpPreset").onchange  = () => { $("admBanIpMin").value  = $("admBanIpPreset").value; };
$("admCodePreset").onchange   = () => { $("admCodeMin").value   = $("admCodePreset").value; };

$("admBanAccSubmit").onclick = () => {
  net.send({
    type: "admin_ban_account",
    targetName: $("admBanAccName").value.trim(),
    durationMin: Number($("admBanAccMin").value) || 0,
    reason: $("admBanAccReason").value.trim(),
    alsoBanIp: Boolean($("admBanAccAlsoIp").checked)
  });
  $("admBanAccName").value = "";
  $("admBanAccReason").value = "";
};

$("admBanIpSubmit").onclick = () => {
  net.send({
    type: "admin_ban_ip",
    ip: $("admBanIpAddr").value.trim(),
    durationMin: Number($("admBanIpMin").value) || 0,
    reason: $("admBanIpReason").value.trim()
  });
  $("admBanIpAddr").value = "";
  $("admBanIpReason").value = "";
};

$("admCreateCodeBtn").onclick = () => {
  net.send({
    type: "admin_create_code",
    code: $("admCodeName").value.trim(),
    durationMin: Number($("admCodeMin").value) || 0,
    maxUses: Number($("admCodeMaxUses").value) || 0,
    silver: Number($("admCodeSilver").value) || 0,
    xp: Number($("admCodeXp").value) || 0,
    xpNation: $("admCodeXpNation").value || "active",
    aircraftId: $("admCodeAircraft").value || "",
    skinKey: $("admCodeSkin").value || ""
  });
  $("admCodeName").value = "";
  $("admCodeSilver").value = "0";
  $("admCodeXp").value = "0";
  $("admCodeAircraft").value = "";
  $("admCodeSkin").value = "";
};

requestAnimationFrame(animate);
