// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller (Low-CPU)
// Fixed Hangar/Expedition Screen Switch • Shared Squad Beds & Live Respawn
// Stolen Walkers Hangar Swap Modal • Full Anti-Cheat Aim & Zoom Sync
// Zero-Lag Supply Crate Transfers ([R]/[T]) & Castle Vault Heist ([Hold F])
// =========================================================================

import {
  ODNR_CONFIG,
  SUPPLY_FILTER_ORDER,
  SUPPLY_FILTERS,
  PARTS,
  ITEMS,
  RARITIES,
  RARITY_ORDER,
  SCRAPS,
  SCRAP_ORDER,
  OUTLAW_PASS,
  getOutlawPassProgress,
  isRarityCraftable,
  getItemDef,
  getItemRarityRank,
  getMarketItemType,
  computeWalkerStats,
  countBlueprintParts,
  getModulePos,
  getModuleRotRad,
  clampCannonRelativeYaw
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D, createItemPreview3D } from "./clientWorld.js";
import { playLoginCinematic } from "./clientCinematic.js";

const canvas = document.getElementById("gameCanvas");
const promptEl = document.getElementById("interactPrompt");
const fadeOverlay = document.getElementById("fadeOverlay");
const fadeTextEl = document.getElementById("fadeText");
const minimapCanvas = document.getElementById("minimapCanvas");
const minimapCtx = minimapCanvas.getContext("2d");

function hideElById(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}
function showElById(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}
function isElVisible(id) {
  const el = document.getElementById(id);
  return Boolean(el && !el.classList.contains("hidden"));
}

// ==================== ENSURE DYNAMIC HUD ELEMENTS ====================
function ensureTransferHudElements() {
  const carryBanner = document.getElementById("carryBanner");
  let carryHintEl = document.getElementById("carryHintTxt");
  let supplyFilterBar = document.getElementById("supplyFilterBar");

  if (carryBanner && !supplyFilterBar) {
    supplyFilterBar = document.createElement("div");
    supplyFilterBar.id = "supplyFilterBar";
    supplyFilterBar.className = "hidden";
    carryBanner.appendChild(supplyFilterBar);
  }
  if (carryBanner && !carryHintEl) {
    carryHintEl = document.createElement("div");
    carryHintEl.id = "carryHintTxt";
    carryBanner.appendChild(carryHintEl);
  }

  let stBox = document.getElementById("supplyTransferBox");
  let stTxt = document.getElementById("supplyTransferTxt");
  let stFill = document.getElementById("supplyTransferFill");
  if (!stBox) {
    stBox = document.createElement("div");
    stBox.id = "supplyTransferBox";
    stBox.className = "hidden";
    stTxt = document.createElement("div");
    stTxt.id = "supplyTransferTxt";
    const barWrap = document.createElement("div");
    barWrap.className = "supply-transfer-track";
    stFill = document.createElement("div");
    stFill.id = "supplyTransferFill";
    barWrap.appendChild(stFill);
    stBox.appendChild(stTxt);
    stBox.appendChild(barWrap);
    document.body.appendChild(stBox);
  }

  let vtBox = document.getElementById("vaultTransferBox");
  let vtTxt = document.getElementById("vaultTransferTxt");
  let vtFill = document.getElementById("vaultTransferFill");
  if (!vtBox) {
    vtBox = document.createElement("div");
    vtBox.id = "vaultTransferBox";
    vtBox.className = "hidden";
    vtTxt = document.createElement("div");
    vtTxt.id = "vaultTransferTxt";
    const barWrap = document.createElement("div");
    barWrap.className = "supply-transfer-track";
    vtFill = document.createElement("div");
    vtFill.id = "vaultTransferFill";
    barWrap.appendChild(vtFill);
    vtBox.appendChild(vtTxt);
    vtBox.appendChild(barWrap);
    document.body.appendChild(vtBox);
  }

  return { carryHintEl, supplyFilterBar, stBox, stTxt, stFill, vtBox, vtTxt, vtFill };
}

const TRANSFER_UI = ensureTransferHudElements();

// ==================== CACHED HIGH-FREQUENCY HUD ELEMENTS ====================
const HUD = {
  hpText:             document.getElementById("hpText"),
  hpFill:             document.getElementById("hpFill"),
  regenBadge:         document.getElementById("regenBadge"),
  mapPlayers:         document.getElementById("hudMapPlayers"),
  totalPlayers:       document.getElementById("hudTotalPlayers"),
  carryBanner:        document.getElementById("carryBanner"),
  carryTitle:         document.getElementById("carryTitle"),
  carryHintTxt:       TRANSFER_UI.carryHintEl,
  supplyFilterBar:    TRANSFER_UI.supplyFilterBar,
  supplyTransferBox:  TRANSFER_UI.stBox,
  supplyTransferTxt:  TRANSFER_UI.stTxt,
  supplyTransferFill: TRANSFER_UI.stFill,
  vaultTransferBox:   TRANSFER_UI.vtBox,
  vaultTransferTxt:   TRANSFER_UI.vtTxt,
  vaultTransferFill:  TRANSFER_UI.vtFill,
  weaponBar:          document.getElementById("weaponBar"),
  openInvBtn:         document.getElementById("openInvBtn"),
  titleEl:            document.querySelector("#hudTopLeft .hud-title"),
  matchXpLine:        document.getElementById("hudMatchXpLine"),
  vitalEngine:        document.getElementById("vitalEngine"),
  vitalGen:           document.getElementById("vitalGen"),
  smokeBadge:         document.getElementById("smokeBadge"),
  walkerStatusTag:    document.getElementById("walkerStatusTag"),
  helmLockTag:        document.getElementById("hudHelmLockTag"),
  posTag:             document.getElementById("hudPosTag"),
  helmGaugeHud:       document.getElementById("helmGaugeHud"),
  gThrottle:          document.getElementById("gThrottle"),
  gTurn:              document.getElementById("gTurn"),
  gStrafe:            document.getElementById("gStrafe"),
  worldStatusLine:    document.getElementById("worldStatusLine"),
  stormVignette:      document.getElementById("stormVignette"),
  extractBtn:         document.getElementById("extractBtn"),
  hangarReturnBtn:    document.getElementById("hangarReturnBtn"),
  returnWalkerBtn:    document.getElementById("returnWalkerBtn"),
  exitTimerBanner:    document.getElementById("exitTimerBanner"),
  exitGraceWarn:      document.getElementById("exitGraceWarn"),
  exitTimerTitle:     document.getElementById("exitTimerTitle"),
  exitTimerSub:       document.getElementById("exitTimerSub"),
  exitTimerFill:      document.getElementById("exitTimerFill"),
  bedClaimBox:        document.getElementById("bedClaimBox"),
  bedClaimTxt:        document.getElementById("bedClaimTxt"),
  bedClaimFill:       document.getElementById("bedClaimFill"),
  cannonHud:          document.getElementById("cannonHud"),
  cannonNameTxt:      document.getElementById("cannonNameTxt"),
  cannonShellBadge:   document.getElementById("cannonShellBadge"),
  cannonAmmoTxt:      document.getElementById("cannonAmmoTxt"),
  cannonReserveTxt:   document.getElementById("cannonReserveTxt"),
  cannonBarFill:      document.getElementById("cannonBarFill"),
  cannonHintTxt:      document.getElementById("cannonHintTxt"),
  cannonPriorityBox:  document.getElementById("cannonPriorityBox"),
  cannonPriorityBtns: document.getElementById("cannonPriorityBtns"),
  deckInspector:      document.getElementById("deckInspector"),
  globalPlayersTxt:   document.getElementById("globalPlayersTxt"),
  fleetGlobalNum:     document.getElementById("fleetGlobalPlayersNum"),
  crosshair:          document.getElementById("crosshair"),
  lockPrompt:         document.getElementById("lockPrompt"),
  retreatOverlay:     document.getElementById("retreatOverlay"),
  returnOverlay:      document.getElementById("returnWalkerOverlay"),
  deathOverlay:       document.getElementById("deathOverlay"),
  respawnBedBtn:      document.getElementById("respawnBedBtn")
};

const domCache = new Map();
function resetDomCache() { domCache.clear(); }

function setTxt(key, el, val) {
  if (!el) return;
  const s = String(val);
  if (domCache.get(key) === s) return;
  domCache.set(key, s);
  el.textContent = s;
}
function setCls(key, el, cls) {
  if (!el) return;
  if (domCache.get(key) === cls) return;
  domCache.set(key, cls);
  el.className = cls;
}
function setToggleCls(key, el, cls, flag) {
  if (!el) return;
  const b = Boolean(flag);
  if (domCache.get(key) === b) return;
  domCache.set(key, b);
  el.classList.toggle(cls, b);
}
function setStyleProp(key, el, prop, val) {
  if (!el) return;
  const s = String(val);
  if (domCache.get(key) === s) return;
  domCache.set(key, s);
  el.style[prop] = s;
}
function setDisabled(key, el, flag) {
  if (!el) return;
  const b = Boolean(flag);
  if (domCache.get(key) === b) return;
  domCache.set(key, b);
  el.disabled = b;
}

const MAX_HANGAR_WALKERS = 3;

const MAT_SWAP_GROUPS = [
  ["panel_wood", "panel_iron", "panel_tank"],
  ["wall_wood", "wall_metal", "wall_tank"],
  ["window_wood", "window_metal", "window_tank"],
  ["windshield_wood", "windshield_metal", "windshield_tank"],
  ["door_wood", "door_metal", "door_tank"],
  ["fence_wood", "fence_metal", "fence_tank"],
  ["roof_wood", "roof_metal", "roof_tank"],
  ["roof_hatch_wood", "roof_hatch_metal", "roof_hatch_tank"],
  ["stairs_wood", "stairs_metal", "stairs_tank"],
  ["bed_wood", "bed_metal", "bed_tank"]
];

const STORM_VIGNETTES = {
  desert:    "radial-gradient(circle at center, rgba(194, 96, 22, 0.08) 38%, rgba(154, 52, 18, 0.72) 100%)",
  grassland: "radial-gradient(circle at center, rgba(51, 65, 85, 0.10) 38%, rgba(30, 41, 59, 0.74) 100%)",
  snow:      "radial-gradient(circle at center, rgba(203, 213, 225, 0.12) 36%, rgba(148, 163, 184, 0.78) 100%)"
};

let authMode = "login";
let joined = false;
let introPlayed = false;
let cinematicPlaying = false;
let mySessionId = null;
let myNameLower = "";
let savedNick = "", savedPass = "";
let globalMapPlayers = 0;

let profile = null;
let party = null;
let draftBp = null;
let draftWalkerId = null;
let forgeDirty = false;
let hangarArea = "fleet";       // "fleet" | "main" | "forge" | "market" | "pass"
let hangarTab = "build";        // "build" | "tech" | "craft" | "ammo"
let selectedModUid = null;
let snapEnabled = true;
let gizmoMode = "translate";
let pendingDeleteWalkerId = null;
let lastStolenSig = "";

// Black Market client state
let marketListings = [];
let marketTab = "browse";       // "browse" | "mine" | "sell"
let marketSortBy = "time";      // "type" | "rarity" | "time"
let marketSortDir = "desc";     // "desc" | "asc"
let marketSearch = "";
let marketSellSelectedId = null;

let inExpedition = false;
let latestExpFrame = null;
let myPlayerState = null;
let prevOnWalkerId = null;
let lastServerPosSeq = -1;
let hoveredHit = null;
const trackedHornWalkers = new Set();

// Supply Crate Client Filter State + Local Zero-Spam Transfer Audio State
let activeSupplyFilter = "all";
let lastSupplyFilterSig = "";
let lastSupplyMoved = 0;
let lastVaultMoved = 0;
let lastTransferSfxMs = 0;

// Gradual Server Transfer Fade Tracking
let transferDarkening = false;
let transferSwapping = false;

// Cached Static Offscreen Minimap & Throttles
let minimapBaseCanvas = null;
let lastMinimapDrawMs = 0;
let lastMinimapSig = "";
let lastRaycastMs = 0;
let lastWindUpdateMs = 0;
let lastSentShelter = -1;
let lastRenderedWorldYaw = 0;
let lastCamX = null, lastCamZ = null;

// Optical Zoom State ("none" | "sniper" | "binoculars")
let zoomMode = "none";

// Container modal & stale-frame guard
let invOpen = false;
let activeContainerSeq = 0;
let closedContainerSeq = 0;
let lastInvSig = "";

// Cannon supply & ammo priority UI state
let cannonSupplyOpen = false;
let cannonSupplyModUid = null;
let lastCannonSupplySig = "";
let priorityPickerOpen = false;
let priorityOptions = [];
let lastPrioSig = "";

// Split modal callback state
let splitState = null;
let previewItemId = null;

let pointerLocked = false;
let localYaw = 0;
let aimPitch = -0.05;
let rightDragging = false, lastDragX = 0, lastDragY = 0;
let leftMouseHeld = false;
let lastAutoFireSendMs = 0;
let activeWeapon = "sniper";
let stepAccum = 0;
let lastFrameMs = performance.now();

const keys = {
  up: false, down: false, left: false, right: false,
  strafeLeft: false, strafeRight: false, sprint: false,
  jump: false, allStop: false, holdingF: false,
  holdingR: false, holdingT: false, horn: false
};

const world = createWorld3D(canvas, {
  onLocalWalkerChange: (oldWid, newWid, oldYaw, newYaw) => {
    const worldYawNow = oldWid ? (oldYaw + localYaw) : localYaw;
    localYaw = newWid ? wrapAngle(worldYawNow - newYaw) : wrapAngle(worldYawNow);
    prevOnWalkerId = newWid;
    sendExpInputNow();
  },
  onBlueprintTransform: (uid, lx, ly, lz, rotRad) => {
    if (!draftBp || !canEditSelectedWalker()) return;
    const m = draftBp.modules.find((x) => x.uid === uid);
    if (m) { m.lx = lx; m.ly = ly; m.lz = lz; m.rotRad = rotRad; forgeDirty = true; }
    renderEngineeringSpecs();
  },
  onLegStep: (x, y, z, isExternal = false) => {
    if (inExpedition) SFX.play3D(isExternal ? "pata_ext" : "pata", x, y, z);
  },
  onLegArtStart: (x, y, z, vol = 1.0, rate = 1.0) => (inExpedition ? SFX.startLoop3D("art", x, y, z, vol, rate) : null)
});

const itemPreview3D = createItemPreview3D(document.getElementById("itemPreviewCanvas"));

try { document.getElementById("nickInput").value = localStorage.getItem("odnr_nick") || ""; } catch (e) {}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[m]));
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function formatTimeAgo(ts) {
  const sec = Math.max(0, Math.floor((Date.now() - (ts || 0)) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function formatTimeLeft(expTs) {
  const sec = Math.max(0, Math.floor(((expTs || 0) - Date.now()) / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  if (d > 0) return `${d}d ${h}h left`;
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m left`;
}

function addFeed(text, color = "#facc15") {
  const el = document.createElement("div");
  el.className = "feed-item";
  el.style.color = color;
  el.textContent = text;
  const feed = document.getElementById("feed");
  if (!feed) return;
  feed.appendChild(el);
  while (feed.children.length > 5) feed.firstChild.remove();
  setTimeout(() => el.remove(), 4600);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function getBedOwnersList(wkSum, modUid) {
  const raw = wkSum?.bedOwners?.[modUid];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) return [raw];
  return [];
}

function isWalkerClaimedByMySquad(wkSum, homeWalkerId) {
  if (!wkSum || !homeWalkerId) return false;
  if (wkSum.id === homeWalkerId) return true;
  const sqMap = wkSum.bedSquadId || {};
  const hps = wkSum.moduleHps || {};
  for (const [uid, sqId] of Object.entries(sqMap)) {
    if (sqId !== homeWalkerId) continue;
    if (hps[uid] !== undefined && hps[uid] <= 0) continue;
    if (getBedOwnersList(wkSum, uid).length > 0) return true;
  }
  return false;
}

function updateGlobalPopulationUI(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  globalMapPlayers = n;
  setTxt("globalPlayersTxt", HUD.globalPlayersTxt, `Players in Maps: ${n}`);
  setTxt("fleetGlobalNum", HUD.fleetGlobalNum, n);
}

function isCarryingBertha() {
  return Boolean(inExpedition && myPlayerState && myPlayerState.carryingPartId && !myPlayerState.dead);
}

function isCarryingSupply() {
  return Boolean(inExpedition && myPlayerState && myPlayerState.carryingSupplyCrate && !myPlayerState.dead);
}

function isCarryingNow() {
  return isCarryingBertha() || isCarryingSupply();
}

function setSupplyFilter(filterId) {
  if (!SUPPLY_FILTERS[filterId]) return;
  activeSupplyFilter = filterId;
  net.send({ type: "set_supply_filter", filter: filterId });
}

function cycleSupplyFilter() {
  const idx = SUPPLY_FILTER_ORDER.indexOf(activeSupplyFilter);
  const next = SUPPLY_FILTER_ORDER[(idx + 1) % SUPPLY_FILTER_ORDER.length];
  setSupplyFilter(next);
}

function sendExpInputNow() {
  if (!inExpedition) return;
  const blocked = isAnyModalOpen();
  net.send({
    type: "exp_input",
    up: keys.up && !blocked,
    down: keys.down && !blocked,
    left: keys.left && !blocked,
    right: keys.right && !blocked,
    strafeLeft: keys.strafeLeft && !blocked,
    strafeRight: keys.strafeRight && !blocked,
    sprint: keys.sprint && !blocked,
    jump: keys.jump && !blocked,
    allStop: keys.allStop && !blocked && Boolean(myPlayerState?.stationType === "helm"),
    holdingF: keys.holdingF && !blocked,
    holdingR: keys.holdingR && !blocked,
    holdingT: keys.holdingT && !blocked,
    horn: keys.horn && !blocked,
    localYaw,
    weapon: activeWeapon,
    zoomMode,
    pos: world.getLocalPlayerPose()
  });
}

// ==================== FLEET & PERMISSION HELPERS ====================
function isSquadLeaderNow() {
  return profile ? profile.isSquadLeader !== false : true;
}

function getSelectedFleetEntry() {
  if (!profile || !Array.isArray(profile.fleet) || profile.fleet.length === 0) return null;
  return profile.fleet.find((f) => f.id === profile.selectedWalkerId) || profile.fleet[0];
}

function canEditSelectedWalker() {
  const sel = getSelectedFleetEntry();
  return Boolean(isSquadLeaderNow() && sel && !sel.destroyed && draftBp);
}

function getAvailablePartInventoryForDraft() {
  const inv = profile?.partInventory || {};
  const otherUsed = profile?.otherUsedParts || {};
  const avail = {};
  for (const [pid, qty] of Object.entries(inv)) {
    avail[pid] = Math.max(0, (qty || 0) - (otherUsed[pid] || 0));
  }
  return avail;
}

function formatScrapCostInline(cost) {
  const entries = Object.entries(cost || {}).filter(([, q]) => q > 0);
  if (entries.length === 0) return "Free";
  return entries.map(([k, q]) => `${q} ${SCRAPS[k]?.name || k}`).join(", ");
}

function isPartPermanentOwned(partId) {
  return Boolean(PARTS[partId]?.permanent || ((profile?.permanentParts?.[partId] || 0) > 0));
}

function getNextMaterialSwapTarget(partId) {
  const grp = MAT_SWAP_GROUPS.find((g) => g.includes(partId));
  if (!grp) return null;
  const idx = grp.indexOf(partId);
  for (let step = 1; step < grp.length; step++) {
    const cand = grp[(idx + step) % grp.length];
    if (PARTS[cand] && (getPartStock(cand) - getPartUsed(cand)) > 0) {
      return { partId: cand, avail: getPartStock(cand) - getPartUsed(cand) };
    }
  }
  const fallback = grp[(idx + 1) % grp.length];
  return PARTS[fallback] ? { partId: fallback, avail: 0 } : null;
}

function getMatShortLabel(mat) {
  if (mat === "tank") return "Tank Armor";
  if (mat === "metal") return "Metal";
  return "Wood";
}

// ==================== AUTO POINTER RE-LOCK HELPER ====================
function tryRelockPointer() {
  if (!joined || !inExpedition || isAnyModalOpen() || pointerLocked) return;
  if (!canvas.requestPointerLock) return;
  try {
    const res = canvas.requestPointerLock();
    if (res && typeof res.catch === "function") res.catch(() => {});
  } catch (e) {}
}

// ==================== OPTICAL ZOOM (BINOCULARS / SNIPER) ====================
function setZoom(mode) {
  const next = (!isCarryingNow() && (mode === "binoculars" || mode === "sniper")) ? mode : "none";
  if (zoomMode === next) return;
  zoomMode = next;
  world.setZoomMode(zoomMode);
  const binoEl = document.getElementById("binoOverlay");
  const snEl = document.getElementById("sniperOverlay");
  if (binoEl) binoEl.classList.toggle("hidden", zoomMode !== "binoculars");
  if (snEl) snEl.classList.toggle("hidden", zoomMode !== "sniper");
  updateLockUI();
  if (inExpedition) sendExpInputNow();
}

function selectWeapon(wKey) {
  if (isCarryingNow()) {
    addFeed("Hands full! Press [X] to drop what you are carrying before using weapons or tools.", "#f59e0b");
    return;
  }
  if (!["sniper", "pistol", "wrench", "binoculars"].includes(wKey)) return;
  if (activeWeapon !== wKey) {
    activeWeapon = wKey;
    setZoom("none");
  }
  document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
}

// ==================== PERSONAL MINIMAP ====================
function bakeMinimapBase(worldData) {
  const size = minimapCanvas.width || 152;
  const half = ODNR_CONFIG.worldHalfSize;
  const off = document.createElement("canvas");
  off.width = size; off.height = size;
  const g = off.getContext("2d");

  const toMap = (wx, wz) => ({
    x: ((wx + half) / (half * 2)) * size,
    y: ((wz + half) / (half * 2)) * size
  });

  g.fillStyle = worldData?.biome?.mapBg || "#7a5632";
  g.fillRect(0, 0, size, size);

  g.strokeStyle = "rgba(255,255,255,0.08)";
  g.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }

  g.fillStyle = "rgba(250, 204, 21, 0.52)";
  for (const v of (worldData?.villages || [])) {
    const pt = toMap(v.x, v.z);
    g.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }

  g.fillStyle = "rgba(248, 113, 113, 0.45)";
  for (const rt of (worldData?.radioTowers || [])) {
    const pt = toMap(rt.x, rt.z);
    g.fillRect(pt.x - 1, pt.y - 1, 2, 2);
  }

  const k = worldData?.kingdom;
  if (k) {
    const kp = toMap(k.cx, k.cz);
    const rampEnd = toMap(
      k.cx + Math.cos(k.rampAngle) * k.rampEndR,
      k.cz + Math.sin(k.rampAngle) * k.rampEndR
    );
    g.strokeStyle = "#d6c7b2";
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(kp.x, kp.y); g.lineTo(rampEnd.x, rampEnd.y); g.stroke();

    g.fillStyle = "#dc2626";
    g.strokeStyle = "#fef08a";
    g.lineWidth = 1.2;
    g.fillRect(kp.x - 4.5, kp.y - 4.5, 9, 9);
    g.strokeRect(kp.x - 4.5, kp.y - 4.5, 9, 9);
  }

  for (const ex of (worldData?.extractions || [])) {
    const ep = toMap(ex.x, ex.z);
    g.fillStyle = "rgba(74, 222, 128, 0.32)";
    g.strokeStyle = "#4ade80";
    g.lineWidth = 1.4;
    g.beginPath(); g.arc(ep.x, ep.y, 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
  }

  g.fillStyle = "rgba(255,255,255,0.65)";
  g.font = "bold 9px sans-serif";
  g.textAlign = "center";
  g.fillText("N", size * 0.5, 10);

  minimapBaseCanvas = off;
  lastMinimapSig = "";
}

function drawMinimapSelfOnly(worldYaw, liveX = null, liveZ = null) {
  if (!minimapBaseCanvas || !myPlayerState) return;
  const size = minimapCanvas.width || 152;
  const half = ODNR_CONFIG.worldHalfSize;

  const wx = Number.isFinite(liveX) ? liveX : myPlayerState.wx;
  const wz = Number.isFinite(liveZ) ? liveZ : myPlayerState.wz;
  const px = Math.max(4, Math.min(size - 4, ((wx + half) / (half * 2)) * size));
  const py = Math.max(4, Math.min(size - 4, ((wz + half) / (half * 2)) * size));
  const dirX = -Math.sin(worldYaw);
  const dirZ = -Math.cos(worldYaw);
  const ang = Math.atan2(dirZ, dirX);

  const sig = `${Math.round(px * 2)}_${Math.round(py * 2)}_${Math.round(ang * 24)}`;
  if (sig === lastMinimapSig) return;
  lastMinimapSig = sig;

  minimapCtx.clearRect(0, 0, size, size);
  minimapCtx.drawImage(minimapBaseCanvas, 0, 0);

  minimapCtx.save();
  minimapCtx.translate(px, py);
  minimapCtx.rotate(ang);
  minimapCtx.fillStyle = "#facc15";
  minimapCtx.strokeStyle = "#0f0a06";
  minimapCtx.lineWidth = 1.4;
  minimapCtx.beginPath();
  minimapCtx.moveTo(6.5, 0);
  minimapCtx.lineTo(-4.5, -4.2);
  minimapCtx.lineTo(-2.4, 0);
  minimapCtx.lineTo(-4.5, 4.2);
  minimapCtx.closePath();
  minimapCtx.fill();
  minimapCtx.stroke();
  minimapCtx.restore();
}

// ==================== BLACK FADE SCREEN TRANSITIONS ====================
let fadeTimer1 = null, fadeTimer2 = null, fadeTimer3 = null;

function runFadeTransition(label, midFn) {
  clearTimeout(fadeTimer1);
  clearTimeout(fadeTimer2);
  clearTimeout(fadeTimer3);
  transferDarkening = false;
  transferSwapping = false;
  fadeOverlay.classList.remove("slow-fade");
  fadeTextEl.textContent = label || "LOADING...";
  fadeOverlay.classList.add("active");
  fadeTimer1 = setTimeout(() => {
    try { if (midFn) midFn(); } catch (e) { console.error(e); }
    fadeTimer2 = setTimeout(() => {
      fadeOverlay.classList.remove("active");
    }, 220);
  }, 390);
}

function runGradualTransferTransition(label, swapFn) {
  clearTimeout(fadeTimer1);
  clearTimeout(fadeTimer2);
  clearTimeout(fadeTimer3);
  const alreadyDark = transferDarkening && fadeOverlay.classList.contains("active");
  transferSwapping = true;
  transferDarkening = true;

  fadeOverlay.classList.add("slow-fade");
  fadeTextEl.textContent = label || "TRANSFERRING SERVER...";
  fadeOverlay.classList.add("active");

  const darkWaitMs = alreadyDark ? 360 : 1350;
  fadeTimer1 = setTimeout(() => {
    try { if (swapFn) swapFn(); } catch (e) { console.error(e); }
    fadeTimer2 = setTimeout(() => {
      fadeOverlay.classList.remove("active");
      transferDarkening = false;
      transferSwapping = false;
      fadeTimer3 = setTimeout(() => {
        if (!transferDarkening && !transferSwapping) {
          fadeOverlay.classList.remove("slow-fade");
        }
      }, 1450);
    }, 320);
  }, darkWaitMs);
}

// ==================== CORNER 3D HOVER ITEM PREVIEW ====================
function showItemPreview(itemId) {
  const def = getItemDef(itemId);
  const card = document.getElementById("itemPreviewCard");
  if (!def || !card) { hideItemPreview(); return; }
  if (previewItemId === itemId && !card.classList.contains("hidden")) return;
  previewItemId = itemId;
  const rInfo = RARITIES[def.rarity] || RARITIES.common;
  card.style.borderColor = rInfo.color;
  document.getElementById("itemPreviewName").textContent = def.name;
  const rEl = document.getElementById("itemPreviewRarity");
  rEl.textContent = `${rInfo.name}${rInfo.uniqueClass ? " • UNIQUE CLASS" : ""} • ${def.kind.toUpperCase()}`;
  rEl.style.color = rInfo.color;
  document.getElementById("itemPreviewDesc").textContent = def.desc || "";
  itemPreview3D.setItem(itemId);
  card.classList.remove("hidden");
}

function hideItemPreview() {
  previewItemId = null;
  hideElById("itemPreviewCard");
}

function bindHoverPreview(el, itemId) {
  if (!itemId || !getItemDef(itemId)) return;
  el.addEventListener("mouseenter", () => {
    if (!splitState) showItemPreview(itemId);
  });
  el.addEventListener("mouseleave", () => {
    if (previewItemId === itemId) hideItemPreview();
  });
}

// ==================== IN-GAME SPLIT / QUANTITY MODAL ====================
const splitOverlay = document.getElementById("splitOverlay");
const splitRange = document.getElementById("splitRange");
const splitNumInput = document.getElementById("splitNumInput");

function openSplitModal({ title, itemLabel, maxQty, defaultQty, onConfirm }) {
  hideItemPreview();
  const maxVal = Math.max(1, Math.floor(maxQty));
  const defVal = Math.max(1, Math.min(maxVal, Math.floor(defaultQty || Math.ceil(maxVal / 2))));
  splitState = { maxVal, onConfirm };
  document.getElementById("splitTitle").textContent = title || "Split Quantity";
  document.getElementById("splitItemTxt").textContent = itemLabel || "";
  splitRange.min = "1";
  splitRange.max = String(maxVal);
  splitRange.value = String(defVal);
  splitNumInput.min = "1";
  splitNumInput.max = String(maxVal);
  splitNumInput.value = String(defVal);
  if (splitOverlay) splitOverlay.classList.remove("hidden");
  updateLockUI();
}

function closeSplitModal() {
  splitState = null;
  if (splitOverlay) splitOverlay.classList.add("hidden");
  updateLockUI();
}

splitRange.addEventListener("input", () => { splitNumInput.value = splitRange.value; });
splitNumInput.addEventListener("input", () => {
  if (!splitState) return;
  let v = parseInt(splitNumInput.value, 10) || 1;
  v = Math.max(1, Math.min(splitState.maxVal, v));
  splitRange.value = String(v);
});
document.getElementById("splitHalfBtn").onclick = () => {
  if (!splitState) return;
  const h = Math.max(1, Math.floor(splitState.maxVal / 2));
  splitRange.value = String(h);
  splitNumInput.value = String(h);
};
document.getElementById("splitCancelBtn").onclick = closeSplitModal;
document.getElementById("splitConfirmBtn").onclick = () => {
  if (!splitState) return;
  const v = Math.max(1, Math.min(splitState.maxVal, parseInt(splitNumInput.value, 10) || 1));
  const cb = splitState.onConfirm;
  closeSplitModal();
  hideItemPreview();
  if (cb) cb(v);
};

// ==================== PERMANENT DELETE WALKER CONFIRMATION MODAL ====================
function openDeleteWalkerModal(entry) {
  if (!entry || !isSquadLeaderNow()) return;
  hideItemPreview();
  pendingDeleteWalkerId = entry.id;
  const wName = entry.blueprint?.name || "Walker";
  document.getElementById("deleteWalkerTitle").textContent = `DELETE "${wName.toUpperCase()}"?`;

  const bodyEl = document.getElementById("deleteWalkerBody");
  if (entry.destroyed) {
    bodyEl.innerHTML =
      `This will <b style="color:#fca5a5;">permanently delete</b> the destroyed phantom wreck <b>${escapeHtml(wName)}</b> and free 1 fleet slot.<br/><br/>` +
      `Standard parts were lost when destroyed, while any <b style="color:#fde047;">Permanent / Paid items</b> remain safe in your Hangar inventory.`;
  } else {
    const hasDamaged = (entry.damagedCount || 0) > 0;
    const hasBroken = (entry.destroyedCount || 0) > 0;
    let extra = `All <b style="color:#86efac;">100% intact parts</b>, <b style="color:#fde047;">Permanent items</b>, Supply Crates on Racks, and items inside its Walker Chests will be returned to your Hangar.`;
    if (hasDamaged || hasBroken) {
      extra += `<br/><br/><b style="color:#fdba74;">Damage Refund Rule:</b> `;
      if (hasDamaged) {
        extra += `${entry.damagedCount} non-permanent damaged part(s) will be dismantled and refunded as scrap proportional to remaining HP. `;
      }
      if (hasBroken) {
        extra += `${entry.destroyedCount} non-permanent destroyed (0 HP) part(s) will be permanently lost with no refund.`;
      }
    }
    bodyEl.innerHTML =
      `Are you sure you want to <b style="color:#fca5a5;">permanently delete</b> <b>${escapeHtml(wName)}</b>? This frees 1 fleet slot.<br/><br/>${extra}`;
  }
  showElById("deleteWalkerOverlay");
}

function closeDeleteWalkerModal() {
  pendingDeleteWalkerId = null;
  hideElById("deleteWalkerOverlay");
}

document.getElementById("cancelDeleteWalkerBtn").onclick = closeDeleteWalkerModal;
document.getElementById("confirmDeleteWalkerBtn").onclick = () => {
  if (!pendingDeleteWalkerId) return;
  const wid = pendingDeleteWalkerId;
  closeDeleteWalkerModal();
  forgeDirty = false;
  net.send({ type: "delete_walker", walkerId: wid });
};

// ==================== STOLEN WALKERS HANGAR SWAP MODAL ====================
function closeStolenWalkersModal() {
  hideElById("stolenWalkersOverlay");
}

function renderStolenWalkersModal() {
  const overlay = document.getElementById("stolenWalkersOverlay");
  const listEl = document.getElementById("stolenWalkersList");
  if (!overlay || !listEl || !profile || inExpedition) return;

  const pending = Array.isArray(profile.pendingStolenWalkers) ? profile.pendingStolenWalkers : [];
  if (pending.length === 0) {
    lastStolenSig = "";
    overlay.classList.add("hidden");
    return;
  }

  const fleet = Array.isArray(profile.fleet) ? profile.fleet : [];
  const freeSlots = Math.max(0, MAX_HANGAR_WALKERS - fleet.length);
  const sig = JSON.stringify({ p: pending.map((x) => x.id), f: fleet.map((w) => `${w.id}_${w.destroyed ? 1 : 0}`) });
  if (sig === lastStolenSig && !overlay.classList.contains("hidden")) return;
  lastStolenSig = sig;

  const introEl = document.getElementById("stolenWalkersIntro");
  if (introEl) {
    introEl.innerHTML =
      `You extracted <b style="color:#4ade80;">${pending.length} captured enemy Walker(s)</b>! ` +
      `Your Hangar currently has <b>${fleet.length}/${MAX_HANGAR_WALKERS}</b> slots used` +
      (freeSlots > 0 ? ` (<b style="color:#86efac;">${freeSlots} empty slot(s)</b> available).` : ` (Hangar full — choose a Walker to replace or discard).`);
  }

  listEl.innerHTML = "";
  pending.forEach((sw, idx) => {
    const card = document.createElement("div");
    card.className = "stolen-card";

    let optsHtml = "";
    if (freeSlots > 0) {
      optsHtml += `<option value="add" ${idx < freeSlots ? "selected" : ""}>+ Add to Empty Hangar Slot</option>`;
    }
    for (const hw of fleet) {
      const tag = hw.destroyed ? " [PHANTOM]" : "";
      optsHtml += `<option value="replace:${escapeHtml(hw.id)}">⇄ Replace: ${escapeHtml(hw.blueprint?.name || "Walker")}${tag}</option>`;
    }
    optsHtml += `<option value="discard" ${idx >= freeSlots ? "selected" : ""}>✕ Discard (Keep Current Hangar)</option>`;

    card.innerHTML = `
      <div class="stolen-card-top">
        <div>
          <strong style="color:#facc15;font-size:0.86rem;">${escapeHtml(sw.name)}</strong>
          <span style="font-size:0.68rem;color:#94a3b8;"> (Stolen from ${escapeHtml(sw.originalOwner)})</span>
        </div>
        <span style="font-size:0.68rem;color:#86efac;font-weight:800;">${escapeHtml(sw.legsName)} • ${sw.moduleCount} parts • ${(sw.maxSpeed || 0).toFixed(1)} u/s</span>
      </div>
      <select class="stolen-choice-sel" data-sw-id="${escapeHtml(sw.id)}" style="margin:2px 0 0;">${optsHtml}</select>
    `;
    listEl.appendChild(card);
  });

  hideItemPreview();
  overlay.classList.remove("hidden");
}

const stolenKeepBtn = document.getElementById("stolenKeepCurrentBtn");
if (stolenKeepBtn) {
  stolenKeepBtn.onclick = () => {
    lastStolenSig = "";
    closeStolenWalkersModal();
    net.send({ type: "resolve_stolen_walkers", discardAll: true });
  };
}

const stolenConfirmBtn = document.getElementById("stolenConfirmBtn");
if (stolenConfirmBtn) {
  stolenConfirmBtn.onclick = () => {
    const selects = document.querySelectorAll(".stolen-choice-sel");
    const choices = [];
    let adds = 0;
    const usedTargets = new Set();

    for (const sel of selects) {
      const id = sel.dataset.swId;
      const val = sel.value || "discard";
      if (val === "add") {
        adds++;
        choices.push({ id, action: "add" });
      } else if (val.startsWith("replace:")) {
        const targetWalkerId = val.slice(8);
        if (usedTargets.has(targetWalkerId)) {
          addFeed("You cannot replace the same Hangar Walker with two captured Walkers!", "#ef4444");
          return;
        }
        usedTargets.add(targetWalkerId);
        choices.push({ id, action: "replace", targetWalkerId });
      } else {
        choices.push({ id, action: "discard" });
      }
    }

    const fleetLen = (profile?.fleet || []).length;
    if (fleetLen + adds > MAX_HANGAR_WALKERS) {
      addFeed(`Hangar max is ${MAX_HANGAR_WALKERS} Walkers! Select Replace or Discard for extra Walkers.`, "#ef4444");
      return;
    }

    lastStolenSig = "";
    closeStolenWalkersModal();
    net.send({ type: "resolve_stolen_walkers", choices });
  };
}

function isAnyModalOpen() {
  return (
    invOpen ||
    cannonSupplyOpen ||
    Boolean(splitState) ||
    Boolean(pendingDeleteWalkerId) ||
    isElVisible("stolenWalkersOverlay") ||
    isElVisible("retreatOverlay") ||
    isElVisible("returnWalkerOverlay") ||
    isElVisible("deathOverlay")
  );
}

function updateLockUI() {
  const active = joined && inExpedition && !isAnyModalOpen();
  setToggleCls("xh_hid", HUD.crosshair, "hidden", !active || zoomMode !== "none");
  setToggleCls("lp_hid", HUD.lockPrompt, "hidden", !active || pointerLocked);
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (!pointerLocked) leftMouseHeld = false;
  updateLockUI();
});
// ==================== EXPEDITION HUD SWITCH HELPER (GUARANTEED HANGAR HIDE) ====================
function applyExpeditionHudVisibility() {
  for (const id of [
    "loginScreen", "hangarHud", "hangarFleetArea", "hangarMainArea",
    "hangarForgeArea", "hangarMarketArea", "hangarPassArea",
    "retreatOverlay", "returnWalkerOverlay", "deathOverlay",
    "invOverlay", "cannonSupplyOverlay", "deleteWalkerOverlay",
    "stolenWalkersOverlay", "splitOverlay", "carryBanner"
  ]) {
    hideElById(id);
  }
  if (HUD.supplyTransferBox) HUD.supplyTransferBox.classList.add("hidden");
  if (HUD.vaultTransferBox) HUD.vaultTransferBox.classList.add("hidden");
  showElById("gameCanvas");
  showElById("hudTopLeft");
  showElById("minimapBox");
  showElById("hudTopRight");
  if (HUD.weaponBar) {
    HUD.weaponBar.classList.remove("hidden");
    HUD.weaponBar.classList.remove("locked");
  }
  if (HUD.openInvBtn) HUD.openInvBtn.disabled = false;
}

// ==================== NETWORKING ====================
const net = createNetClient({
  onOpen: () => {
    const cs = document.getElementById("connStatus");
    if (cs) cs.textContent = "Connected! Sign in or create a new outlaw.";
  },
  onClose: () => {
    const btn = document.getElementById("authSubmitBtn");
    if (btn) btn.disabled = true;
    SFX.updateWind(false, 0);
    SFX.stopAllLoops3D();
    trackedHornWalkers.clear();
    if (joined) addFeed("Connection lost. Reconnecting...", "#ef4444");
  },
  onMessage: (msg) => {
    if (msg.type === "welcome") {
      const btn = document.getElementById("authSubmitBtn");
      if (btn) btn.disabled = false;
      if (msg.totalMapPlayers !== undefined) updateGlobalPopulationUI(msg.totalMapPlayers);
      if (joined && savedNick && savedPass) net.send({ type: "login", name: savedNick, password: savedPass });
    }
    else if (msg.type === "pop_sync") {
      updateGlobalPopulationUI(msg.totalMapPlayers);
    }
    else if (msg.type === "auth_error") {
      const e = document.getElementById("authError");
      if (e) {
        e.textContent = msg.message || "Authentication failed.";
        e.classList.remove("hidden");
      }
    }
    else if (msg.type === "auth_ok") {
      joined = true;
      myNameLower = String(msg.name || "").toLowerCase();
      hideElById("loginScreen");
      if (!introPlayed) {
        introPlayed = true;
        cinematicPlaying = true;
        playLoginCinematic(() => {
          cinematicPlaying = false;
          showHangarScreen("fleet");
        });
      } else {
        showHangarScreen("fleet");
      }
    }
    else if (msg.type === "profile_sync") {
      profile = msg;
      myNameLower = String(msg.name || "").toLowerCase();
      if (msg.totalMapPlayers !== undefined) updateGlobalPopulationUI(msg.totalMapPlayers);

      const sel = getSelectedFleetEntry();
      const walkerSwitched = (sel?.id || null) !== draftWalkerId;
      const shouldSyncDraft = !forgeDirty || walkerSwitched || hangarArea !== "forge" || !sel || sel.destroyed || !isSquadLeaderNow();

      if (shouldSyncDraft) {
        draftWalkerId = sel ? sel.id : null;
        draftBp = sel && sel.blueprint ? JSON.parse(JSON.stringify(sel.blueprint)) : null;
        forgeDirty = false;
        if (walkerSwitched || !draftBp || !draftBp.modules.some((m) => m.uid === selectedModUid)) {
          selectedModUid = null;
        }
      }

      if (!inExpedition && !cinematicPlaying) {
        const allowSelect = hangarArea === "forge" && canEditSelectedWalker();
        world.rebuildHangarWalker(draftBp, allowSelect ? selectedModUid : null);
        if (!allowSelect) world.selectModule(null);
        renderHangarAll();
        updateSelectedTag();
        renderStolenWalkersModal();
      }
    }
    else if (msg.type === "market_sync") {
      marketListings = Array.isArray(msg.listings) ? msg.listings : [];
      if (profile && msg.dirtyMoney !== undefined) {
        profile.dirtyMoney = msg.dirtyMoney;
      }
      if (!inExpedition) renderBlackMarketArea();
    }
    else if (msg.type === "party_sync") {
      party = msg;
      if (msg.members && profile) {
        const me = msg.members.find((m) => m.name === profile.name);
        if (me) mySessionId = me.id;
      }
      renderPartyBox();
    }
    else if (msg.type === "expedition_enter") {
      // Lock into expedition mode immediately so no late profile_sync can re-show Hangar!
      inExpedition = true;
      hideElById("hangarHud");
      closeStolenWalkersModal();
      hideItemPreview();

      const biomeLabel = (msg.world?.biome?.name || "OUTLAW DESERT").toUpperCase();
      runFadeTransition(`DEPLOYING TO ${biomeLabel}...`, () => {
        resetDomCache();
        inExpedition = true;
        latestExpFrame = null;
        myPlayerState = null;
        prevOnWalkerId = msg.walkerId;
        lastServerPosSeq = -1;
        hoveredHit = null;
        lastCamX = null;
        lastCamZ = null;
        trackedHornWalkers.clear();
        activeSupplyFilter = "all";
        lastSupplyFilterSig = "";
        lastSupplyMoved = 0;
        lastVaultMoved = 0;
        invOpen = false;
        activeContainerSeq = 0;
        closedContainerSeq = 0;
        lastInvSig = "";
        cannonSupplyOpen = false;
        cannonSupplyModUid = null;
        priorityPickerOpen = false;
        priorityOptions = [];
        lastPrioSig = "";
        lastSentShelter = -1;
        forgeDirty = false;
        keys.horn = false;
        keys.holdingR = false;
        keys.holdingT = false;
        keys.holdingF = false;
        setZoom("none");
        closeSplitModal();
        closeDeleteWalkerModal();
        leftMouseHeld = false;
        localYaw = 0;
        aimPitch = -0.05;
        hideItemPreview();

        applyExpeditionHudVisibility();

        if (HUD.stormVignette) {
          HUD.stormVignette.style.background = STORM_VIGNETTES[msg.world?.biome?.id] || STORM_VIGNETTES.desert;
          HUD.stormVignette.style.opacity = "0";
          HUD.stormVignette.classList.add("hidden");
        }

        try {
          bakeMinimapBase(msg.world);
        } catch (err) { console.error("[ODNR] bakeMinimapBase error:", err); }
        try {
          world.setTransferMist(0);
          world.loadProceduralWorld(msg.world);
          world.setExpeditionWalkers(msg.walkers || []);
          world.setSceneMode("expedition");
        } catch (err) { console.error("[ODNR] world expedition init error:", err); }

        SFX.unlock();
        SFX.updateWind(true, 0);
        updateLockUI();
      });
    }
    else if (msg.type === "expedition_transfer") {
      inExpedition = true;
      hideElById("hangarHud");
      const biomeLabel = (msg.world?.biome?.name || "ACTIVE SERVER").toUpperCase();
      runGradualTransferTransition(`TRANSFERRING TO ${biomeLabel}...`, () => {
        resetDomCache();
        inExpedition = true;
        prevOnWalkerId = msg.walkerId;
        lastServerPosSeq = -1;
        hoveredHit = null;
        lastCamX = null;
        lastCamZ = null;
        lastSentShelter = -1;
        lastSupplyMoved = 0;
        lastVaultMoved = 0;
        for (const wid of Array.from(trackedHornWalkers)) {
          SFX.setWalkerHorn(wid, false, "train", 0, 0, 0);
        }
        trackedHornWalkers.clear();
        SFX.stopAllLoops3D();

        closeSplitModal();
        closeCannonSupplyModal(false);
        closeExpeditionInventory(false, false);
        priorityPickerOpen = false;
        priorityOptions = [];
        lastPrioSig = "";
        setZoom("none");
        keys.horn = false;
        keys.holdingR = false;
        keys.holdingT = false;
        keys.holdingF = false;
        leftMouseHeld = false;

        applyExpeditionHudVisibility();
        if (HUD.stormVignette) {
          HUD.stormVignette.style.background = STORM_VIGNETTES[msg.world?.biome?.id] || STORM_VIGNETTES.desert;
          HUD.stormVignette.style.opacity = "0";
          HUD.stormVignette.classList.add("hidden");
        }

        try { bakeMinimapBase(msg.world); } catch (err) { console.error(err); }
        try {
          world.loadProceduralWorld(msg.world);
          world.setExpeditionWalkers(msg.walkers || []);
          world.setSceneMode("expedition");
          world.setTransferMist(1.0);
        } catch (err) { console.error(err); }
        updateLockUI();
      });
    }
    else if (msg.type === "walker_joined" && msg.walker) {
      if (inExpedition) world.addExpeditionWalker(msg.walker);
    }
    else if (msg.type === "walker_removed") {
      if (inExpedition) {
        world.removeExpeditionWalker(msg.walkerId);
        SFX.setWalkerHorn(msg.walkerId, false, "train", 0, 0, 0);
        trackedHornWalkers.delete(msg.walkerId);
      }
    }
    else if (msg.type === "container_opened") {
      const seq = Number(msg.seq) || 0;
      if (seq > closedContainerSeq && !isCarryingNow()) {
        activeContainerSeq = seq;
        openExpeditionInventory();
      }
    }
    else if (msg.type === "respawn_status") {
      if (inExpedition && HUD.respawnBedBtn) {
        HUD.respawnBedBtn.classList.toggle("hidden", !msg.canRespawn);
      }
    }
    else if (msg.type === "exp_frame") {
      if (!inExpedition) return;
      // Defensive guard: never allow Hangar overlay to sit on top of an active expedition
      if (isElVisible("hangarHud")) applyExpeditionHudVisibility();

      latestExpFrame = msg;

      if (msg.totalMapPlayers !== undefined) updateGlobalPopulationUI(msg.totalMapPlayers);

      if (msg.transferring && !transferSwapping) {
        if ((msg.transferFog || 0) >= 0.48 && !transferDarkening) {
          transferDarkening = true;
          fadeOverlay.classList.add("slow-fade");
          fadeTextEl.textContent = "TRANSFERRING TO ACTIVE SERVER...";
          fadeOverlay.classList.add("active");
        }
      } else if (!msg.transferring && transferDarkening && !transferSwapping) {
        transferDarkening = false;
        fadeOverlay.classList.remove("active");
      }

      if (msg.players && profile) {
        const self = msg.players.find((p) => p.name === profile.name);
        if (self) {
          const srvSeq = msg.myPosSeq || 1;
          const seqChanged = srvSeq !== lastServerPosSeq;
          if (seqChanged) {
            lastServerPosSeq = srvSeq;
            if (prevOnWalkerId !== self.onWalkerId) {
              const oldW = prevOnWalkerId ? (msg.walkers || []).find((wk) => wk.id === prevOnWalkerId) : null;
              const newW = self.onWalkerId ? (msg.walkers || []).find((wk) => wk.id === self.onWalkerId) : null;
              const worldYawNow = oldW ? (oldW.yaw + localYaw) : localYaw;
              localYaw = newW ? wrapAngle(worldYawNow - newW.yaw) : wrapAngle(worldYawNow);
            }
            prevOnWalkerId = self.onWalkerId;
          } else if (!self.dead && !self.stationType) {
            const lp = world.getLocalPlayerPose();
            if (lp && lp.seq === srvSeq) {
              self.onWalkerId = lp.onWalkerId;
              self.lx = lp.lx; self.ly = lp.ly; self.lz = lp.lz;
              self.wx = lp.wx; self.wy = lp.wy; self.wz = lp.wz;
            }
          }

          if (self.dead && HUD.respawnBedBtn && msg.canRespawn !== undefined) {
            HUD.respawnBedBtn.classList.toggle("hidden", !msg.canRespawn);
          }

          const carryingAnything = Boolean(self.carryingPartId || self.carryingSupplyCrate);
          if (self.stationType || carryingAnything) setZoom("none");
          if (carryingAnything && invOpen) closeExpeditionInventory(false, false);
          if (self.supplyFilter && SUPPLY_FILTERS[self.supplyFilter]) {
            activeSupplyFilter = self.supplyFilter;
          }
          if (self.stationType === "cannon" && myPlayerState?.stationUid !== self.stationUid && self.onWalkerId) {
            localYaw = world.getExpeditionModuleBaseRot(self.onWalkerId, self.stationUid);
            priorityPickerOpen = false;
          }
          if (self.stationType !== "cannon") {
            priorityPickerOpen = false;
            if (cannonSupplyOpen) closeCannonSupplyModal(false);
          }
          mySessionId = self.id;
          myPlayerState = self;
        }
      }

      const seenWalkers = new Set();
      for (const wk of (msg.walkers || [])) {
        seenWalkers.add(wk.id);
        trackedHornWalkers.add(wk.id);
        SFX.setWalkerHorn(
          wk.id,
          Boolean(wk.hornActive && !wk.destroyed),
          wk.hornStyle || "train",
          wk.x, wk.y + ODNR_CONFIG.deckHeight + 2.2, wk.z
        );
      }
      for (const wid of Array.from(trackedHornWalkers)) {
        if (!seenWalkers.has(wid)) {
          SFX.setWalkerHorn(wid, false, "train", 0, 0, 0);
          trackedHornWalkers.delete(wid);
        }
      }

      if (msg.worldProps) world.syncWorldProps(msg.worldProps);
      if (msg.supplyCrates) world.syncSupplyCrates(msg.supplyCrates);
      if (msg.vaultState) world.syncVault(msg.vaultState);
      world.syncBots(msg.bots);
      world.syncNpcs(msg.npcs);
      world.syncPlayers(msg.players, mySessionId);
      updateExpHud(msg);
      if (invOpen) renderExpeditionInventory(msg);
      if (cannonSupplyOpen) renderCannonSupplyModal(msg);
    }
    else if (msg.type === "crate_spawned" && msg.crate) {
      world.addLootCrateVisual(msg.crate);
    }
    else if (msg.type === "crate_updated" && msg.crate) {
      world.updateLootCrateVisual(msg.crate);
    }
    else if (msg.type === "crate_looted") {
      world.removeLootCrateVisual(msg.crateId);
    }
    else if (msg.type === "cannon_fired") {
      SFX.play3D(msg.isBertha ? "bertha_fire" : (msg.isAuto ? "acan" : "can"), msg.wx, msg.wy, msg.wz);
      world.spawnCannonShot(msg);
    }
    else if (msg.type === "explosion") {
      world.spawnExplosion(msg.x, msg.y, msg.z, msg.scale || 5.5, Boolean(msg.isBertha));
      SFX.play3D(msg.sfx || (msg.isBertha ? "bertha_blast" : "blast"), msg.x, msg.y, msg.z);
    }
    else if (msg.type === "sfx3d") {
      SFX.play3D(msg.k, msg.x, msg.y, msg.z, msg.vol ?? 1.0);
    }
    else if (msg.type === "player_died") {
      leftMouseHeld = false;
      keys.horn = false;
      keys.holdingR = false;
      keys.holdingT = false;
      keys.holdingF = false;
      priorityPickerOpen = false;
      setZoom("none");
      closeSplitModal();
      closeCannonSupplyModal(false);
      closeExpeditionInventory(false, false);
      setToggleCls("carry_hid", HUD.carryBanner, "hidden", true);
      setToggleCls("st_hid", HUD.supplyTransferBox, "hidden", true);
      setToggleCls("vt_hid", HUD.vaultTransferBox, "hidden", true);
      hideElById("returnWalkerOverlay");
      hideElById("retreatOverlay");
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      const drEl = document.getElementById("deathReasonTxt");
      if (drEl) drEl.textContent = msg.reason || "You were eliminated.";
      if (HUD.respawnBedBtn) HUD.respawnBedBtn.classList.toggle("hidden", !msg.canRespawn);
      showElById("deathOverlay");
      updateLockUI();
    }
    else if (msg.type === "respawn_ok") {
      runFadeTransition("RESPAWNING AT WALKER BED...", () => {
        hideElById("deathOverlay");
        updateLockUI();
      });
    }
    else if (msg.type === "teleported_walker") {
      runFadeTransition("RETURNING TO WALKER...", () => {
        hideElById("returnWalkerOverlay");
        closeExpeditionInventory(false, false);
        updateLockUI();
      });
    }
    else if (msg.type === "hangar_enter") {
      runFadeTransition("RETURNING TO HANGAR...", () => {
        resetDomCache();
        inExpedition = false;
        latestExpFrame = null;
        myPlayerState = null;
        lastCamX = null;
        lastCamZ = null;
        invOpen = false;
        cannonSupplyOpen = false;
        priorityPickerOpen = false;
        forgeDirty = false;
        keys.horn = false;
        keys.holdingR = false;
        keys.holdingT = false;
        keys.holdingF = false;
        trackedHornWalkers.clear();
        setZoom("none");
        SFX.updateWind(false, 0);
        SFX.stopAllLoops3D();
        closeSplitModal();
        closeDeleteWalkerModal();
        leftMouseHeld = false;
        if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
        showHangarScreen("fleet");
      });
    }
    else if (msg.type === "sfx") SFX.play(msg.k);
    else if (msg.type === "toast") addFeed(msg.text, msg.color);
  }
});
net.connect();

// ==================== HANGAR AREAS (FLEET • ITEMS • 3D FORGE • BLACK MARKET • OUTLAW PASS) ====================
function syncHangarTopOffset() {
  const bar = document.getElementById("hangarTopBar");
  if (!bar || bar.offsetHeight <= 0) return;
  const topPx = Math.ceil(bar.getBoundingClientRect().bottom + 10);
  document.documentElement.style.setProperty("--hangar-top", `${topPx}px`);
}
try {
  const topBarEl = document.getElementById("hangarTopBar");
  if (topBarEl && typeof ResizeObserver !== "undefined") {
    new ResizeObserver(syncHangarTopOffset).observe(topBarEl);
  }
} catch (e) {}

function setHangarArea(area) {
  if (inExpedition) return;
  const prevArea = hangarArea;
  hangarArea = (area === "main" || area === "forge" || area === "market" || area === "pass") ? area : "fleet";

  if (prevArea === "forge" && hangarArea !== "forge" && forgeDirty && canEditSelectedWalker()) {
    draftBp.name = document.getElementById("walkerNameInput").value.trim() || draftBp.name || "Walker";
    forgeDirty = false;
    net.send({ type: "save_blueprint", walkerId: draftWalkerId, blueprint: draftBp });
  }

  const isFleet  = hangarArea === "fleet";
  const isMain   = hangarArea === "main";
  const isForge  = hangarArea === "forge";
  const isMarket = hangarArea === "market";
  const isPass   = hangarArea === "pass";

  document.getElementById("navFleetBtn").className  = isFleet  ? "btn btn-gold" : "btn";
  document.getElementById("navMainBtn").className   = isMain   ? "btn btn-gold" : "btn";
  document.getElementById("navForgeBtn").className  = isForge  ? "btn btn-gold" : "btn";
  document.getElementById("navMarketBtn").className = isMarket ? "btn btn-gold" : "btn btn-chromium";
  document.getElementById("navPassBtn").className   = isPass   ? "btn btn-gold" : "btn btn-purple";

  document.getElementById("hangarFleetArea").classList.toggle("hidden", !isFleet);
  document.getElementById("hangarMainArea").classList.toggle("hidden", !isMain);
  document.getElementById("hangarForgeArea").classList.toggle("hidden", !isForge);
  document.getElementById("hangarMarketArea").classList.toggle("hidden", !isMarket);
  document.getElementById("hangarPassArea").classList.toggle("hidden", !isPass);
  hideItemPreview();

  if (isMarket) {
    net.send({ type: "market_get" });
  }

  if (isForge) {
    if (!canEditSelectedWalker() && (hangarTab === "build" || hangarTab === "tech")) {
      hangarTab = "craft";
    }
    world.focusHangarOn(null);
    world.selectModule(canEditSelectedWalker() ? selectedModUid : null);
  } else {
    world.selectModule(null);
    if (isFleet) world.focusHangarOn(null);
  }

  renderHangarAll();
  updateSelectedTag();
  requestAnimationFrame(syncHangarTopOffset);
}

document.getElementById("navFleetBtn").onclick  = () => setHangarArea("fleet");
document.getElementById("navMainBtn").onclick   = () => setHangarArea("main");
document.getElementById("navForgeBtn").onclick  = () => setHangarArea("forge");
document.getElementById("navMarketBtn").onclick = () => setHangarArea("market");
document.getElementById("navPassBtn").onclick   = () => setHangarArea("pass");

function showHangarScreen(area = "fleet") {
  clearTimeout(fadeTimer1);
  clearTimeout(fadeTimer2);
  clearTimeout(fadeTimer3);
  fadeOverlay.classList.remove("active", "slow-fade");
  transferDarkening = false;
  transferSwapping = false;
  inExpedition = false;
  latestExpFrame = null;
  myPlayerState = null;

  resetDomCache();
  setZoom("none");
  SFX.updateWind(false, 0);
  SFX.stopAllLoops3D();
  for (const id of [
    "crosshair", "lockPrompt", "hudTopLeft", "minimapBox", "hudTopRight", "weaponBar",
    "helmGaugeHud", "cannonHud", "exitTimerBanner", "stormVignette", "carryBanner",
    "binoOverlay", "sniperOverlay",
    "retreatOverlay", "returnWalkerOverlay", "deathOverlay", "invOverlay",
    "cannonSupplyOverlay", "splitOverlay", "deleteWalkerOverlay", "bedClaimBox"
  ]) {
    hideElById(id);
  }
  if (HUD.supplyTransferBox) HUD.supplyTransferBox.classList.add("hidden");
  if (HUD.vaultTransferBox) HUD.vaultTransferBox.classList.add("hidden");
  if (promptEl) promptEl.classList.add("hidden");
  hideItemPreview();
  showElById("gameCanvas");
  showElById("hangarHud");

  updateGlobalPopulationUI(globalMapPlayers);
  world.rebuildHangarWalker(draftBp, null);
  world.setSceneMode("hangar");
  setHangarArea(area);
  renderPartyBox();
  updateSelectedTag();
  renderStolenWalkersModal();
}

// ==================== AUTH UI ====================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("tabLoginBtn").className = mode === "login" ? "btn btn-gold" : "btn";
  document.getElementById("tabRegBtn").className = mode === "register" ? "btn btn-gold" : "btn";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Enter Hangar" : "Create Outlaw";
  hideElById("authError");
}
document.getElementById("tabLoginBtn").onclick = () => setAuthMode("login");
document.getElementById("tabRegBtn").onclick = () => setAuthMode("register");

function submitAuth() {
  if (document.getElementById("authSubmitBtn").disabled) return;
  SFX.unlock();
  const name = document.getElementById("nickInput").value.trim();
  const password = document.getElementById("passInput").value.trim();
  const errEl = document.getElementById("authError");
  if (name.length < 3) { errEl.textContent = "Callsign must be at least 3 characters."; errEl.classList.remove("hidden"); return; }
  if (password.length < 4) { errEl.textContent = "Password must be at least 4 characters."; errEl.classList.remove("hidden"); return; }
  savedNick = name; savedPass = password;
  try { localStorage.setItem("odnr_nick", name); } catch (e) {}
  errEl.classList.add("hidden");
  net.send({ type: authMode, name, password });
}
document.getElementById("authSubmitBtn").onclick = submitAuth;
document.getElementById("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
document.getElementById("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== SQUAD LOBBY BINDING ====================
function renderPartyBox() {
  const html = !party
    ? "Solo"
    : `Code: <b style="color:#facc15;letter-spacing:1px;">${escapeHtml(party.code)}</b> (${party.members.length}/${party.maxSize})<br/><span style="color:#cbd5e1;">${(party.members || []).map((m) => `${escapeHtml(m.name)}${m.isLeader ? " ★" : ""}`).join(", ") || "You"}</span>`;
  document.getElementById("partyInfoMain").innerHTML = html;
  document.getElementById("partyInfoFleet").innerHTML = html;
}

function sendJoinPartyFrom(inputId) {
  const code = document.getElementById(inputId).value.trim().toUpperCase();
  if (code) net.send({ type: "join_party", code });
}

document.getElementById("joinPartyBtn").onclick = () => sendJoinPartyFrom("partyCodeInput");
document.getElementById("newPartyBtn").onclick = () => net.send({ type: "new_party" });
document.getElementById("joinPartyBtnFleet").onclick = () => sendJoinPartyFrom("partyCodeInputFleet");
document.getElementById("newPartyBtnFleet").onclick = () => net.send({ type: "new_party" });

// ==================== BLACK MARKET UI (BROWSE • MY LISTINGS • LIST ITEM) ====================
function getListableHangarItems() {
  if (!profile) return [];
  const out = [];
  const stash = profile.hangarStash || {};
  for (const [itemId, qty] of Object.entries(stash)) {
    if (itemId === "dirty_money") continue;
    if (qty > 0 && ITEMS[itemId]) {
      out.push({ itemId, qty, isPart: false, permQty: 0 });
    }
  }
  const partInv = profile.partInventory || {};
  const allUsed = profile.allUsedParts || {};
  const permMap = profile.permanentParts || {};
  for (const [partId, owned] of Object.entries(partInv)) {
    const free = Math.max(0, (owned || 0) - (allUsed[partId] || 0));
    const itemId = `part_${partId}`;
    if (free > 0 && ITEMS[itemId]) {
      const permQty = Math.min(free, permMap[partId] || 0);
      out.push({ itemId, qty: free, isPart: true, permQty });
    }
  }
  out.sort((a, b) => {
    const rd = getItemRarityRank(b.itemId) - getItemRarityRank(a.itemId);
    if (rd !== 0) return rd;
    return (ITEMS[a.itemId]?.name || "").localeCompare(ITEMS[b.itemId]?.name || "");
  });
  return out;
}

function sortMarketListings(list) {
  const dir = marketSortDir === "asc" ? 1 : -1;
  return list.slice().sort((a, b) => {
    let cmp = 0;
    if (marketSortBy === "type") {
      const ta = getMarketItemType(a.itemId), tb = getMarketItemType(b.itemId);
      cmp = (ta.rank - tb.rank) || (ITEMS[a.itemId]?.name || "").localeCompare(ITEMS[b.itemId]?.name || "");
    } else if (marketSortBy === "rarity") {
      cmp = (getItemRarityRank(a.itemId) - getItemRarityRank(b.itemId)) || ((a.price || 0) - (b.price || 0));
    } else {
      cmp = (a.listedAt || 0) - (b.listedAt || 0);
    }
    return cmp * dir;
  });
}

function updateSortDirBtnLabel() {
  const btn = document.getElementById("bmSortDirBtn");
  if (!btn) return;
  if (marketSortBy === "time") {
    btn.textContent = marketSortDir === "desc" ? "↓ Newest → Oldest" : "↑ Oldest → Newest";
  } else {
    btn.textContent = marketSortDir === "desc" ? "↓ High → Low" : "↑ Low → High";
  }
}

function renderBlackMarketArea() {
  if (!profile) return;
  const myCash = profile.hangarStash?.dirty_money ?? profile.dirtyMoney ?? 0;
  const cashEl = document.getElementById("bmDirtyMoneyTxt");
  if (cashEl) cashEl.textContent = `${myCash} Dirty Money`;

  const mineCount = marketListings.filter((l) => l.sellerLower === myNameLower).length;
  const bBrowse = document.getElementById("bmTabBrowseBtn");
  const bMine   = document.getElementById("bmTabMineBtn");
  const bSell   = document.getElementById("bmTabSellBtn");
  if (!bBrowse) return;

  bBrowse.className = marketTab === "browse" ? "btn btn-gold" : "btn";
  bMine.className   = marketTab === "mine"   ? "btn btn-gold" : "btn";
  bSell.className   = marketTab === "sell"   ? "btn btn-gold" : "btn btn-green";
  bBrowse.textContent = `Market (${marketListings.length})`;
  bMine.textContent   = `My Listings (${mineCount})`;

  document.getElementById("bmBrowseControls").classList.toggle("hidden", marketTab !== "browse");
  document.getElementById("bmBrowsePane").classList.toggle("hidden", marketTab !== "browse");
  document.getElementById("bmMinePane").classList.toggle("hidden", marketTab !== "mine");
  document.getElementById("bmSellPane").classList.toggle("hidden", marketTab !== "sell");

  updateSortDirBtnLabel();

  if (marketTab === "browse") {
    const listEl = document.getElementById("bmBrowseList");
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = "";
    const q = marketSearch.trim().toLowerCase();
    const filtered = marketListings.filter((l) => {
      if (!q) return true;
      const def = ITEMS[l.itemId];
      const mType = getMarketItemType(l.itemId);
      return (def?.name || "").toLowerCase().includes(q)
        || (l.sellerName || "").toLowerCase().includes(q)
        || mType.label.toLowerCase().includes(q);
    });
    const sorted = sortMarketListings(filtered);

    if (sorted.length === 0) {
      listEl.innerHTML = `<p style="opacity:0.68;padding:12px;">No Black Market listings found. Be the first to list an item or raid the Castle Vault for Dirty Money!</p>`;
    } else {
      for (const l of sorted) {
        const def = ITEMS[l.itemId];
        if (!def) continue;
        const rInfo = RARITIES[def.rarity] || RARITIES.common;
        const mType = getMarketItemType(l.itemId);
        const isMine = l.sellerLower === myNameLower;
        const canAfford = myCash >= l.price;
        const permTag = l.permUnits > 0 ? `<span class="perm-tag">PERM ×${l.permUnits}</span>` : "";

        const row = document.createElement("div");
        row.className = "bm-row";
        row.style.borderLeftColor = rInfo.color;
        row.innerHTML = `
          <div class="bm-col-item">
            <strong style="color:${rInfo.color};">${escapeHtml(def.name)}</strong> <span style="color:#fef08a;font-weight:800;">×${l.qty}</span>${permTag}<br/>
            <small style="color:#94a3b8;">${escapeHtml(mType.label)} • <span style="color:${rInfo.color};">${rInfo.name}</span></small>
          </div>
          <div class="bm-col-seller">
            <span style="color:#cbd5e1;font-weight:800;">${escapeHtml(l.sellerName)}</span><br/>
            <small style="color:#94a3b8;">${formatTimeAgo(l.listedAt)} • ${formatTimeLeft(l.expiresAt)}</small>
          </div>
          <div class="bm-col-price">
            <span style="color:#d4dce6;font-weight:900;font-size:0.84rem;">${l.price}</span><br/>
            <small style="color:#6ee7b7;">Dirty Money</small>
          </div>
          <div class="bm-col-act">
            ${isMine
              ? `<button class="btn btn-red btn-sm" data-cancel="${escapeHtml(l.id)}">Remove</button>`
              : `<button class="btn btn-green btn-sm" data-buy="${escapeHtml(l.id)}" ${!canAfford ? "disabled" : ""}>Buy</button>`}
          </div>`;
        bindHoverPreview(row, l.itemId);
        const buyBtn = row.querySelector("[data-buy]");
        if (buyBtn) buyBtn.onclick = () => { hideItemPreview(); net.send({ type: "market_buy", listingId: l.id }); };
        const canBtn = row.querySelector("[data-cancel]");
        if (canBtn) canBtn.onclick = () => { hideItemPreview(); net.send({ type: "market_cancel", listingId: l.id }); };
        listEl.appendChild(row);
      }
    }
    listEl.scrollTop = prevScroll;
    return;
  }

  if (marketTab === "mine") {
    const listEl = document.getElementById("bmMineList");
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = "";
    const mine = marketListings.filter((l) => l.sellerLower === myNameLower).sort((a, b) => (b.listedAt || 0) - (a.listedAt || 0));
    if (mine.length === 0) {
      listEl.innerHTML = `<p style="opacity:0.68;padding:12px;">You have no active listings on the Black Market. Click <b>+ List Item</b> to sell parts, items, or permanent gear!</p>`;
    } else {
      for (const l of mine) {
        const def = ITEMS[l.itemId];
        if (!def) continue;
        const rInfo = RARITIES[def.rarity] || RARITIES.common;
        const mType = getMarketItemType(l.itemId);
        const permTag = l.permUnits > 0 ? `<span class="perm-tag">PERM ×${l.permUnits}</span>` : "";
        const row = document.createElement("div");
        row.className = "bm-row";
        row.style.borderLeftColor = rInfo.color;
        row.innerHTML = `
          <div class="bm-col-item">
            <strong style="color:${rInfo.color};">${escapeHtml(def.name)}</strong> <span style="color:#fef08a;font-weight:800;">×${l.qty}</span>${permTag}<br/>
            <small style="color:#94a3b8;">${escapeHtml(mType.label)} • ${rInfo.name}</small>
          </div>
          <div class="bm-col-seller">
            <span style="color:#cbd5e1;font-weight:700;">Posted ${formatTimeAgo(l.listedAt)}</span><br/>
            <small style="color:#facc15;">Returns in ${formatTimeLeft(l.expiresAt)}</small>
          </div>
          <div class="bm-col-price">
            <span style="color:#d4dce6;font-weight:900;font-size:0.84rem;">${l.price}</span><br/>
            <small style="color:#6ee7b7;">Dirty Money</small>
          </div>
          <div class="bm-col-act">
            <button class="btn btn-red btn-sm" data-cancel="${escapeHtml(l.id)}">Remove</button>
          </div>`;
        bindHoverPreview(row, l.itemId);
        row.querySelector("[data-cancel]").onclick = () => {
          hideItemPreview();
          net.send({ type: "market_cancel", listingId: l.id });
        };
        listEl.appendChild(row);
      }
    }
    listEl.scrollTop = prevScroll;
    return;
  }

  const listable = getListableHangarItems();
  const pickerEl = document.getElementById("bmSellPickerList");
  const prevScroll = pickerEl.scrollTop;
  pickerEl.innerHTML = "";

  if (!listable.some((x) => x.itemId === marketSellSelectedId)) {
    marketSellSelectedId = listable[0]?.itemId || null;
  }

  if (listable.length === 0) {
    pickerEl.innerHTML = `<p style="opacity:0.65;">No unmounted items or parts available in your Hangar to list. Unmount parts in 3D Forge to list them!</p>`;
  } else {
    for (const entry of listable) {
      const def = ITEMS[entry.itemId];
      const rInfo = RARITIES[def.rarity] || RARITIES.common;
      const mType = getMarketItemType(entry.itemId);
      const isSel = entry.itemId === marketSellSelectedId;
      const permTag = entry.permQty > 0 ? `<span class="perm-tag">PERM</span>` : "";
      const row = document.createElement("div");
      row.className = "item-row" + (isSel ? " bm-pick-active" : "");
      row.style.cursor = "pointer";
      row.innerHTML = `
        <div>
          <strong style="color:${rInfo.color};">${escapeHtml(def.name)}</strong>${permTag} <span style="color:#cbd5e1;">×${entry.qty}</span><br/>
          <small style="color:#94a3b8;">${escapeHtml(mType.label)} • ${rInfo.name}</small>
        </div>
        <button class="btn ${isSel ? "btn-gold" : ""} btn-sm">${isSel ? "Selected" : "Pick"}</button>`;
      bindHoverPreview(row, entry.itemId);
      row.onclick = () => {
        marketSellSelectedId = entry.itemId;
        const qtyIn = document.getElementById("bmSellQtyInput");
        if (qtyIn) qtyIn.value = "1";
        renderBlackMarketArea();
      };
      pickerEl.appendChild(row);
    }
  }
  pickerEl.scrollTop = prevScroll;

  const selEntry = listable.find((x) => x.itemId === marketSellSelectedId) || null;
  const selNameEl = document.getElementById("bmSellSelName");
  const selNoteEl = document.getElementById("bmSellMaxNote");
  const qtyIn = document.getElementById("bmSellQtyInput");
  const priceIn = document.getElementById("bmSellPriceInput");
  const subBtn = document.getElementById("bmSellSubmitBtn");

  if (!selEntry) {
    selNameEl.textContent = "Select an item on the left";
    selNoteEl.textContent = "Unsold listings automatically return to your Hangar after 7 days.";
    qtyIn.value = "1"; qtyIn.max = "1"; qtyIn.disabled = true;
    priceIn.disabled = true; subBtn.disabled = true;
  } else {
    const def = ITEMS[selEntry.itemId];
    const rInfo = RARITIES[def.rarity] || RARITIES.common;
    selNameEl.innerHTML = `<span style="color:${rInfo.color};">${escapeHtml(def.name)}</span> (${rInfo.name})`;
    selNoteEl.textContent = `Available in Hangar: ×${selEntry.qty}${selEntry.permQty > 0 ? " (includes Permanent ownership — transfers to buyer if sold!)" : ""}. Price applies to the ENTIRE stack listed. Unsold items return after 7 days.`;
    qtyIn.disabled = false;
    qtyIn.min = "1";
    qtyIn.max = String(selEntry.qty);
    const curQ = Math.max(1, Math.min(selEntry.qty, parseInt(qtyIn.value, 10) || 1));
    qtyIn.value = String(curQ);
    priceIn.disabled = false;
    subBtn.disabled = false;
  }
}

document.getElementById("bmTabBrowseBtn").onclick = () => { marketTab = "browse"; hideItemPreview(); renderBlackMarketArea(); };
document.getElementById("bmTabMineBtn").onclick   = () => { marketTab = "mine"; hideItemPreview(); renderBlackMarketArea(); };
document.getElementById("bmTabSellBtn").onclick   = () => { marketTab = "sell"; hideItemPreview(); renderBlackMarketArea(); };
document.getElementById("bmSortBySelect").onchange = (e) => { marketSortBy = e.target.value; renderBlackMarketArea(); };
document.getElementById("bmSortDirBtn").onclick = () => {
  marketSortDir = marketSortDir === "desc" ? "asc" : "desc";
  renderBlackMarketArea();
};
document.getElementById("bmSearchInput").addEventListener("input", (e) => {
  marketSearch = e.target.value || "";
  renderBlackMarketArea();
});
document.getElementById("bmRefreshBtn").onclick = () => net.send({ type: "market_get" });
document.getElementById("bmSellMaxBtn").onclick = () => {
  const listable = getListableHangarItems();
  const sel = listable.find((x) => x.itemId === marketSellSelectedId);
  if (sel) document.getElementById("bmSellQtyInput").value = String(sel.qty);
};
document.getElementById("bmSellSubmitBtn").onclick = () => {
  if (!marketSellSelectedId) return;
  const qty = Math.max(1, parseInt(document.getElementById("bmSellQtyInput").value, 10) || 1);
  const price = Math.max(1, parseInt(document.getElementById("bmSellPriceInput").value, 10) || 0);
  if (!price || price < 1) {
    addFeed("Enter a valid Dirty Money price (at least 1)!", "#f59e0b");
    return;
  }
  hideItemPreview();
  net.send({ type: "market_list", itemId: marketSellSelectedId, qty, price });
};

// ==================== HANGAR AREA 3: OUTLAW PASS (20 LEVELS) ====================
function renderOutlawPassArea() {
  if (!profile) return;
  const op = profile.outlawPass || { xp: 0, claimedLevels: [] };
  const claimedSet = new Set(op.claimedLevels || []);
  const prog = getOutlawPassProgress(op.xp || 0);

  let claimableCount = 0;
  for (const lv of OUTLAW_PASS.levels) {
    if (lv.level <= prog.level && !claimedSet.has(lv.level)) claimableCount++;
  }

  const navBadge = document.getElementById("passNavBadge");
  navBadge.textContent = String(claimableCount);
  navBadge.classList.toggle("hidden", claimableCount <= 0);

  document.getElementById("passLevelTxt").textContent = `OUTLAW PASS — LEVEL ${prog.level} / ${prog.maxLevel}`;
  document.getElementById("passXpBarFill").style.width = `${prog.pct}%`;
  document.getElementById("passXpTxt").textContent = prog.level >= prog.maxLevel
    ? `MAX LEVEL REACHED (${prog.xp} Total XP)`
    : `${prog.curLevelXp} / ${prog.nextLevelXp} XP to Level ${prog.level + 1} (${prog.xp} Total XP)`;

  const claimAllBtn = document.getElementById("claimAllPassBtn");
  claimAllBtn.disabled = claimableCount <= 0;
  claimAllBtn.textContent = claimableCount > 0 ? `Claim All (${claimableCount})` : "All Caught Up";

  const grid = document.getElementById("passLevelsGrid");
  const prevScroll = grid.scrollTop;
  grid.innerHTML = "";

  for (const lv of OUTLAW_PASS.levels) {
    const rInfo = RARITIES[lv.rarity] || RARITIES.common;
    const unlocked = prog.level >= lv.level;
    const claimed = claimedSet.has(lv.level);
    const claimable = unlocked && !claimed;

    const card = document.createElement("div");
    card.className = "pass-card" + (claimed ? " claimed" : claimable ? " claimable" : " locked");
    card.style.borderColor = claimable ? "#facc15" : claimed ? "#22c55e" : rInfo.color;

    const btnHtml = claimed
      ? `<button class="btn btn-green btn-sm" disabled>✓ Claimed</button>`
      : claimable
        ? `<button class="btn btn-gold btn-sm" data-claim="${lv.level}">Claim Reward</button>`
        : `<button class="btn btn-sm" disabled>Unlock at ${lv.level * OUTLAW_PASS.xpPerLevel} XP</button>`;

    card.innerHTML = `
      <div class="pass-card-top">
        <span class="pass-lv-num">Level ${lv.level}</span>
        ${lv.permanent ? `<span class="pass-perm-badge">★ Permanent</span>` : `<span style="font-size:0.6rem;font-weight:900;color:${rInfo.color};text-transform:uppercase;">${rInfo.name}</span>`}
      </div>
      <div class="pass-card-title" style="color:${rInfo.color};">${escapeHtml(lv.title)}</div>
      <div class="pass-card-desc">${escapeHtml(lv.summary)}</div>
      ${btnHtml}
    `;

    const firstRw = lv.rewards && lv.rewards[0];
    if (firstRw) {
      const prevId = firstRw.kind === "part" ? `part_${firstRw.partId}` : firstRw.itemId;
      bindHoverPreview(card, prevId);
    }

    const cBtn = card.querySelector("[data-claim]");
    if (cBtn) {
      cBtn.onclick = () => {
        hideItemPreview();
        net.send({ type: "claim_pass_level", level: lv.level });
      };
    }

    grid.appendChild(card);
  }
  grid.scrollTop = prevScroll;
}

document.getElementById("claimAllPassBtn").onclick = () => {
  hideItemPreview();
  net.send({ type: "claim_all_pass" });
};
// ==================== HANGAR AREA 0: MAIN MENU (UP TO 3 WALKERS FLEET) ====================
function renderFleetMainMenu() {
  if (!profile) return;
  const fleet = Array.isArray(profile.fleet) ? profile.fleet : [];
  const isLeader = isSquadLeaderNow();
  const sel = getSelectedFleetEntry();

  document.getElementById("fleetTitleTxt").textContent = isLeader
    ? `YOUR WALKER FLEET (${fleet.length} / ${MAX_HANGAR_WALKERS})`
    : `${(profile.fleetOwnerName || "LEADER").toUpperCase()}'S WALKER FLEET (${fleet.length} / ${MAX_HANGAR_WALKERS})`;

  document.getElementById("fleetSubTxt").textContent = isLeader
    ? "Click a Walker to select it, then edit in 3D Forge, load items/crates, trade on the Black Market, repair, rebuild, or delete."
    : `Squad member view — only ${profile.fleetOwnerName || "the Squad Leader"} can select or edit Walkers.`;

  const createBtn = document.getElementById("createWalkerBtn");
  createBtn.classList.toggle("hidden", !isLeader);
  createBtn.disabled = fleet.length >= MAX_HANGAR_WALKERS;
  createBtn.textContent = fleet.length >= MAX_HANGAR_WALKERS
    ? `Fleet Full (${MAX_HANGAR_WALKERS}/${MAX_HANGAR_WALKERS})`
    : `+ Create New Walker (${fleet.length}/${MAX_HANGAR_WALKERS})`;

  const cardsWrap = document.getElementById("fleetCardsWrap");
  cardsWrap.innerHTML = "";

  if (fleet.length === 0) {
    cardsWrap.innerHTML = `<div style="padding:14px; text-align:center; color:#cbb696; font-size:0.78rem;">No Walkers in Hangar yet. ${isLeader ? "Click <b>+ Create New Walker</b> (or craft spare Legs in Craft Parts) to build one!" : "Wait for the Squad Leader to create a Walker."}</div>`;
  } else {
    for (const entry of fleet) {
      const isSel = sel && entry.id === sel.id;
      const st = entry.walkerStats || computeWalkerStats(entry.blueprint);
      let pillClass = "fleet-pill-ok", pillTxt = "READY";
      if (entry.destroyed) {
        pillClass = "fleet-pill-phantom"; pillTxt = "DESTROYED (PHANTOM)";
      } else if ((entry.destroyedCount || 0) > 0) {
        pillClass = "fleet-pill-broken"; pillTxt = `${entry.destroyedCount} PART(S) 0 HP`;
      } else if ((entry.damagedCount || 0) > 0) {
        pillClass = "fleet-pill-dmg"; pillTxt = `${entry.damagedCount} DAMAGED`;
      } else if (!st.canDeploy) {
        pillClass = "fleet-pill-broken"; pillTxt = "INCOMPLETE";
      }

      const card = document.createElement("div");
      card.className = "fleet-card" + (isSel ? " selected" : "") + (entry.destroyed ? " destroyed" : "") + (!isLeader ? " readonly" : "");
      card.innerHTML = `
        <div class="fleet-card-top">
          <span class="fleet-card-name">${escapeHtml(entry.blueprint?.name || "Walker")}</span>
          <span class="fleet-status-pill ${pillClass}">${pillTxt}</span>
        </div>
        <div class="fleet-card-meta">
          Chassis: <b>${escapeHtml(PARTS[entry.blueprint?.legsId]?.name || "Legs")}</b><br/>
          Speed: <b>${(st.maxSpeed || 0).toFixed(1)} u/s</b> • Chests: <b>${st.chestCount || 0}</b> • Racks: <b>${entry.rackCrates || 0}/${entry.maxRackCrates || 0}</b>
        </div>`;

      card.onclick = () => {
        if (!isLeader) {
          addFeed("Only the Squad Leader can select which Walker to use!", "#f59e0b");
          return;
        }
        if (entry.id !== profile.selectedWalkerId) {
          forgeDirty = false;
          net.send({ type: "select_walker", walkerId: entry.id });
        }
      };
      cardsWrap.appendChild(card);
    }
  }

  const sumEl = document.getElementById("fleetSelectedSummary");
  const loadoutBtn = document.getElementById("fleetOpenLoadoutBtn");
  const forgeBtn = document.getElementById("fleetOpenForgeBtn");
  const craftBtn = document.getElementById("fleetOpenCraftBtn");
  const repairBtn = document.getElementById("fleetRepairBtn");
  const rebuildBtn = document.getElementById("fleetRebuildBtn");
  const deleteBtn = document.getElementById("fleetDeleteBtn");

  if (!sel) {
    sumEl.innerHTML = `<span style="color:#f87171;">No Walker selected.</span>`;
    loadoutBtn.disabled = false;
    forgeBtn.disabled = true;
    craftBtn.classList.remove("hidden");
    repairBtn.classList.add("hidden");
    rebuildBtn.classList.add("hidden");
    deleteBtn.classList.add("hidden");
    return;
  }

  const wName = escapeHtml(sel.blueprint?.name || "Walker");
  const hasDamage = !sel.destroyed && ((sel.damagedCount || 0) > 0 || (sel.destroyedCount || 0) > 0);
  const missingRebuild = sel.rebuildMissing || [];

  if (sel.destroyed) {
    const missTxt = missingRebuild.length === 0
      ? `<span style="color:#4ade80;">All required spare parts ready — click Rebuild!</span>`
      : `<span style="color:#fca5a5;">Missing to rebuild: ${escapeHtml(missingRebuild.slice(0, 3).join(", "))}${missingRebuild.length > 3 ? ` (+${missingRebuild.length - 3} more)` : ""}</span>`;
    sumEl.innerHTML = `<b style="color:#7dd3fc;">${wName} [PHANTOM WRECK]</b> — ${missTxt}`;
  } else if ((sel.destroyedCount || 0) > 0) {
    sumEl.innerHTML = `<b style="color:#fca5a5;">${wName}</b> — ${sel.destroyedCount} destroyed part(s) must be repaired before deploying (${escapeHtml(formatScrapCostInline(sel.repairCost))}).`;
  } else if ((sel.damagedCount || 0) > 0) {
    sumEl.innerHTML = `<b style="color:#fdba74;">${wName}</b> — ${sel.damagedCount} damaged part(s) (can deploy as-is or repair for ${escapeHtml(formatScrapCostInline(sel.repairCost))}).`;
  } else {
    const ok = sel.walkerStats?.canDeploy;
    sumEl.innerHTML = `<b style="color:#facc15;">${wName}</b> — <span style="color:${ok ? "#4ade80" : "#fca5a5"};">${ok ? "100% HP • Ready to Deploy!" : escapeHtml(sel.walkerStats?.issues?.[0] || "Check Forge")}</span>`;
  }

  loadoutBtn.disabled = false;
  forgeBtn.classList.toggle("hidden", !isLeader);
  forgeBtn.disabled = sel.destroyed;
  craftBtn.classList.remove("hidden");

  repairBtn.classList.toggle("hidden", !isLeader || !hasDamage);
  if (hasDamage) {
    repairBtn.textContent = `Repair (${formatScrapCostInline(sel.repairCost)})`;
  }

  rebuildBtn.classList.toggle("hidden", !isLeader || !sel.destroyed);
  if (sel.destroyed) {
    rebuildBtn.textContent = missingRebuild.length === 0 ? "Rebuild Walker" : `Rebuild (Missing ${missingRebuild.length})`;
  }

  deleteBtn.classList.toggle("hidden", !isLeader);
}

document.getElementById("createWalkerBtn").onclick = () => net.send({ type: "create_walker" });
document.getElementById("fleetOpenLoadoutBtn").onclick = () => setHangarArea("main");
document.getElementById("fleetOpenForgeBtn").onclick = () => {
  if (!canEditSelectedWalker()) {
    addFeed("Cannot edit this Walker right now (rebuild it or wait for the Squad Leader).", "#f59e0b");
    return;
  }
  hangarTab = "build";
  setHangarArea("forge");
};
document.getElementById("fleetOpenCraftBtn").onclick = () => {
  hangarTab = "craft";
  setHangarArea("forge");
};
const fleetMarketBtn = document.getElementById("fleetOpenMarketBtn");
if (fleetMarketBtn) fleetMarketBtn.onclick = () => setHangarArea("market");

document.getElementById("fleetRepairBtn").onclick = () => {
  const sel = getSelectedFleetEntry();
  if (sel) net.send({ type: "repair_walker", walkerId: sel.id });
};
document.getElementById("fleetRebuildBtn").onclick = () => {
  const sel = getSelectedFleetEntry();
  if (sel) net.send({ type: "rebuild_walker", walkerId: sel.id });
};
document.getElementById("fleetDeleteBtn").onclick = () => {
  const sel = getSelectedFleetEntry();
  if (sel) openDeleteWalkerModal(sel);
};

// ==================== HANGAR AREA 1: ITEMS, CHESTS & SUPPLY RACK LOADOUT ====================
function ensureHangarRackBar(cListEl) {
  let bar = document.getElementById("hangarRackBar");
  if (!bar && cListEl && cListEl.parentElement) {
    bar = document.createElement("div");
    bar.id = "hangarRackBar";
    cListEl.parentElement.insertBefore(bar, cListEl);
  }
  return bar;
}

function renderMainLoadoutArea() {
  if (!profile) return;
  const sel = getSelectedFleetEntry();
  const chestActive = Boolean(sel && !sel.destroyed && (profile.maxChestSlots || 0) > 0);
  const maxChestSlots = profile.maxChestSlots || 0;
  const rackCrates = profile.rackCrates || 0;
  const maxRackCrates = profile.maxRackCrates || 0;
  const rackActive = Boolean(sel && !sel.destroyed && maxRackCrates > 0);
  const stashSupplyCrates = profile.hangarStash?.supply_crate || 0;
  const st = sel?.walkerStats || (draftBp ? computeWalkerStats(draftBp, null, getAvailablePartInventoryForDraft()) : null);

  if (!sel) {
    document.getElementById("mainQuickStats").innerHTML = `<div style="color:#f87171;">No Walker selected.</div>`;
    document.getElementById("chestPanelTitle").textContent = "Squad Walker Chests";
  } else {
    let statusHtml = `<b style="color:#4ade80;">READY TO DEPLOY</b>`;
    if (sel.destroyed) statusHtml = `<b style="color:#7dd3fc;">DESTROYED (PHANTOM)</b>`;
    else if ((sel.destroyedCount || 0) > 0) statusHtml = `<b style="color:#f87171;">REPAIR ${sel.destroyedCount} PART(S) AT 0 HP</b>`;
    else if (st && !st.canDeploy) statusHtml = `<b style="color:#f87171;">${escapeHtml(st.issues[0])}</b>`;
    else if ((sel.damagedCount || 0) > 0) statusHtml = `<b style="color:#fdba74;">READY (${sel.damagedCount} DAMAGED)</b>`;

    document.getElementById("mainQuickStats").innerHTML =
      `<div>Walker: <b style="color:#facc15;">${escapeHtml(sel.blueprint?.name || "Walker")}</b> (${escapeHtml(profile.fleetOwnerName || profile.name)})</div>` +
      `<div>Status: ${statusHtml}</div>` +
      `<div>Chests: <b>${st?.chestCount || 0}</b> (${maxChestSlots} slots) • Supply Racks: <b style="color:#4ade80;">${rackCrates}/${maxRackCrates}</b> • Speed: <b>${(st?.maxSpeed || 0).toFixed(1)} u/s</b></div>`;
    document.getElementById("chestPanelTitle").textContent = `${sel.blueprint?.name || "Walker"} Chests & Racks`;
  }

  const stashEl = document.getElementById("stashList");
  const prevStashScroll = stashEl.scrollTop;
  stashEl.innerHTML = "";
  const stashEntries = Object.entries(profile.hangarStash || {}).filter(([id, q]) => q > 0 && ITEMS[id]);
  if (stashEntries.length === 0) {
    stashEl.innerHTML = `<p style="opacity:0.6;">Stash empty. Scavenge expedition loot, raid the Castle Vault, or craft items in 3D Forge!</p>`;
  } else {
    stashEntries.sort((a, b) => (RARITIES[ITEMS[b[0]]?.rarity]?.rank || 1) - (RARITIES[ITEMS[a[0]]?.rarity]?.rank || 1));
    for (const [itemId, qty] of stashEntries) {
      const def = ITEMS[itemId];
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const row = document.createElement("div");
      row.className = "item-row";

      if (itemId === "supply_crate") {
        const canLoadRack = rackActive && rackCrates < maxRackCrates;
        row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span style="color:#cbd5e1;">x${qty}</span></div>
          <div style="display:flex;gap:3px;">
            <button class="btn btn-green btn-sm" data-act="to_rack" ${!canLoadRack ? "disabled" : ""}>${maxRackCrates <= 0 ? "Need Rack" : "+Rack"}</button>
          </div>`;
        bindHoverPreview(row, itemId);
        if (canLoadRack) {
          row.querySelector('[data-act="to_rack"]').onclick = () => {
            hideItemPreview();
            net.send({ type: "hangar_rack_crate", dir: "load" });
          };
        }
        stashEl.appendChild(row);
        continue;
      }

      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span style="color:#cbd5e1;">x${qty}</span></div>
        <div style="display:flex;gap:3px;">
          <button class="btn btn-green btn-sm" data-act="to_p">+Bag</button>
          <button class="btn btn-blue btn-sm" data-act="to_c" ${!chestActive ? "disabled" : ""}>+Chest</button>
        </div>`;
      bindHoverPreview(row, itemId);
      const triggerTransfer = (toDest) => {
        hideItemPreview();
        if (qty <= 1) {
          net.send({ type: "hangar_transfer", from: "stash", to: toDest, itemId, qty: 1 });
        } else {
          const cap = Math.min(qty, def.maxStack || qty);
          openSplitModal({
            title: toDest === "player" ? "Move to Your Backpack" : "Move to Shared Walker Chest",
            itemLabel: `${def.name} (Stash: x${qty})`,
            maxQty: cap,
            defaultQty: Math.min(cap, def.kind === "currency" ? cap : def.kind === "ammo" ? 15 : def.kind === "scrap" ? 10 : cap),
            onConfirm: (chosen) => net.send({ type: "hangar_transfer", from: "stash", to: toDest, itemId, qty: chosen })
          });
        }
      };
      row.querySelector('[data-act="to_p"]').onclick = () => triggerTransfer("player");
      if (chestActive) row.querySelector('[data-act="to_c"]').onclick = () => triggerTransfer("chest");
      stashEl.appendChild(row);
    }
  }
  stashEl.scrollTop = prevStashScroll;

  const pLoad = profile.playerLoadout || [];
  document.getElementById("playerLoadoutCount").textContent = `${pLoad.length} / ${ODNR_CONFIG.playerInvSlots}`;
  const pListEl = document.getElementById("playerLoadoutList");
  const prevPScroll = pListEl.scrollTop;
  pListEl.innerHTML = "";
  if (pLoad.length === 0) {
    pListEl.innerHTML = `<p style="opacity:0.6;">Backpack empty. Load ammo, food, medkits &amp; repair scrap from Stash.</p>`;
  } else {
    pLoad.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const row = document.createElement("div");
      row.className = "item-row";
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <div style="display:flex;gap:3px;">
          ${slot.qty > 1 ? `<button class="btn btn-gold btn-sm" data-act="split">Split</button>` : ""}
          ${chestActive ? `<button class="btn btn-blue btn-sm" data-act="to_c">+Chest</button>` : ""}
          <button class="btn btn-sm" data-act="store">Store</button>
        </div>`;
      bindHoverPreview(row, slot.itemId);
      const spBtn = row.querySelector('[data-act="split"]');
      if (spBtn) spBtn.onclick = () => openSplitModal({
        title: "Split Backpack Stack",
        itemLabel: `${def.name} (x${slot.qty})`,
        maxQty: slot.qty - 1,
        defaultQty: Math.floor(slot.qty / 2),
        onConfirm: (amt) => net.send({ type: "hangar_split", target: "player", slotIdx: idx, qty: amt })
      });
      const toCBtn = row.querySelector('[data-act="to_c"]');
      if (toCBtn) toCBtn.onclick = () => {
        hideItemPreview();
        net.send({ type: "hangar_transfer", from: "player", to: "chest", slotIdx: idx, qty: slot.qty });
      };
      row.querySelector('[data-act="store"]').onclick = () => {
        hideItemPreview();
        net.send({ type: "hangar_transfer", from: "player", to: "stash", slotIdx: idx, qty: slot.qty });
      };
      pListEl.appendChild(row);
    });
  }
  pListEl.scrollTop = prevPScroll;

  const cLoad = profile.chestLoadout || [];
  document.getElementById("chestLoadoutCount").textContent = `${cLoad.length} / ${maxChestSlots}`;
  const cListEl = document.getElementById("chestLoadoutList");
  const rackBar = ensureHangarRackBar(cListEl);
  if (rackBar) {
    if (!sel || sel.destroyed || maxRackCrates <= 0) {
      rackBar.innerHTML = `<span style="color:#94a3b8;">Metal Supply Rack: <b>0 slots</b> (Install a Rack in 3D Forge to deploy with Supply Crates)</span>`;
    } else {
      rackBar.innerHTML = `
        <div><strong style="color:#4ade80;">Supply Rack Crates: ${rackCrates} / ${maxRackCrates}</strong> <span style="color:#cbd5e1;">(Stash: x${stashSupplyCrates})</span></div>
        <div style="display:flex;gap:4px;">
          <button class="btn btn-green btn-sm" id="rackLoadOneBtn" ${rackCrates >= maxRackCrates || stashSupplyCrates <= 0 ? "disabled" : ""}>+Load</button>
          <button class="btn btn-sm" id="rackUnloadOneBtn" ${rackCrates <= 0 ? "disabled" : ""}>-Store</button>
        </div>`;
      bindHoverPreview(rackBar, "supply_crate");
      const lb = rackBar.querySelector("#rackLoadOneBtn");
      const ub = rackBar.querySelector("#rackUnloadOneBtn");
      if (lb) lb.onclick = () => net.send({ type: "hangar_rack_crate", dir: "load" });
      if (ub) ub.onclick = () => net.send({ type: "hangar_rack_crate", dir: "unload" });
    }
  }

  const prevCScroll = cListEl.scrollTop;
  cListEl.innerHTML = "";
  if (!sel || sel.destroyed) {
    cListEl.innerHTML = `<p style="opacity:0.65;">${sel?.destroyed ? "Walker is destroyed (phantom). Rebuild it before loading chests." : "No Walker selected."}</p>`;
  } else if (maxChestSlots <= 0) {
    cListEl.innerHTML = `<p style="opacity:0.65;">This Walker has no Iron Loot Chests installed. Add a chest in 3D Forge!</p>`;
  } else if (cLoad.length === 0) {
    cListEl.innerHTML = `<p style="opacity:0.6;">Shared Walker chests empty. Any squad member can put items here or trade them!</p>`;
  } else {
    cLoad.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const row = document.createElement("div");
      row.className = "item-row";
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <div style="display:flex;gap:3px;">
          ${slot.qty > 1 ? `<button class="btn btn-gold btn-sm" data-act="split">Split</button>` : ""}
          <button class="btn btn-green btn-sm" data-act="to_p">+Bag</button>
          <button class="btn btn-sm" data-act="store">Store</button>
        </div>`;
      bindHoverPreview(row, slot.itemId);
      const spBtn = row.querySelector('[data-act="split"]');
      if (spBtn) spBtn.onclick = () => openSplitModal({
        title: "Split Shared Chest Stack",
        itemLabel: `${def.name} (x${slot.qty})`,
        maxQty: slot.qty - 1,
        defaultQty: Math.floor(slot.qty / 2),
        onConfirm: (amt) => net.send({ type: "hangar_split", target: "chest", slotIdx: idx, qty: amt })
      });
      row.querySelector('[data-act="to_p"]').onclick = () => {
        hideItemPreview();
        net.send({ type: "hangar_transfer", from: "chest", to: "player", slotIdx: idx, qty: slot.qty });
      };
      row.querySelector('[data-act="store"]').onclick = () => {
        hideItemPreview();
        net.send({ type: "hangar_transfer", from: "chest", to: "stash", slotIdx: idx, qty: slot.qty });
      };
      cListEl.appendChild(row);
    });
  }
  cListEl.scrollTop = prevCScroll;
}

// ==================== HANGAR AREA 2: 3D WALKER FORGE & CRAFT ====================
function getPartStock(partId) {
  const owned = (profile && profile.partInventory && profile.partInventory[partId]) || 0;
  const usedOther = (profile && profile.otherUsedParts && profile.otherUsedParts[partId]) || 0;
  return Math.max(0, owned - usedOther);
}
function getPartUsed(partId) {
  return draftBp ? (countBlueprintParts(draftBp)[partId] || 0) : 0;
}

function updateSelectedTag() {
  const tag = document.getElementById("selectedPartTag");
  const swapBtn = document.getElementById("swapMatBtn");
  const gizmoBar = document.getElementById("hangarGizmoBar");
  const editable = canEditSelectedWalker();

  gizmoBar.classList.toggle("hidden", hangarArea !== "forge" || !editable);

  const mod = (editable && selectedModUid && draftBp) ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (!mod || !PARTS[mod.partId]) {
    tag.textContent = "Click any piece on the Walker";
    swapBtn.classList.add("hidden");
  } else {
    tag.textContent = `Selected: ${PARTS[mod.partId].name}`;
    const nextSwap = getNextMaterialSwapTarget(mod.partId);
    if (nextSwap && PARTS[nextSwap.partId]) {
      swapBtn.classList.remove("hidden");
      swapBtn.disabled = nextSwap.avail <= 0;
      swapBtn.textContent = `⇄ ${getMatShortLabel(PARTS[nextSwap.partId].material)} (${Math.max(0, nextSwap.avail)})`;
    } else {
      swapBtn.classList.add("hidden");
    }
  }
}

document.getElementById("swapMatBtn").onclick = () => {
  if (!canEditSelectedWalker() || !selectedModUid) return;
  const mod = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!mod) return;
  const nextSwap = getNextMaterialSwapTarget(mod.partId);
  if (!nextSwap || nextSwap.avail <= 0) {
    addFeed(`Out of spare ${PARTS[nextSwap?.partId]?.name || "part"}! Craft more in Parts tab.`, "#f87171");
    return;
  }
  mod.partId = nextSwap.partId;
  forgeDirty = true;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
};

function renderHangarAll() {
  if (!profile) return;
  const sel = getSelectedFleetEntry();
  const editable = canEditSelectedWalker();
  const isLeader = isSquadLeaderNow();

  const passProg = getOutlawPassProgress(profile.outlawPass?.xp || 0);
  const myCash = profile.hangarStash?.dirty_money ?? profile.dirtyMoney ?? 0;
  document.getElementById("hangarMeta").textContent = `${profile.name} • Season #${profile.seasonId || 1} (${profile.daysUntilWipe ?? 30}d) • Pass Lv.${passProg.level} • ${myCash} Dirty Money`;

  const topCashEl = document.getElementById("topDirtyMoneyTxt");
  if (topCashEl) topCashEl.textContent = `${myCash} Dirty Money`;

  const nameInput = document.getElementById("walkerNameInput");
  if (document.activeElement !== nameInput) {
    nameInput.value = draftBp?.name || sel?.blueprint?.name || "";
  }
  nameInput.disabled = !editable;
  document.getElementById("saveBpBtn").disabled = !editable;

  const deployBtn = document.getElementById("deployBtn");
  const canDeployNow = Boolean(isLeader && sel && !sel.destroyed && (sel.destroyedCount || 0) === 0);
  deployBtn.disabled = !canDeployNow;
  deployBtn.textContent = !isLeader
    ? "Leader Deploys"
    : !sel
      ? "No Walker"
      : sel.destroyed
        ? "Walker Destroyed"
        : (sel.destroyedCount || 0) > 0
          ? "Repair 0 HP First"
          : "Deploy Expedition";

  renderFleetMainMenu();
  renderMainLoadoutArea();
  renderBlackMarketArea();
  renderOutlawPassArea();

  document.getElementById("scrapStashTxt").innerHTML = SCRAP_ORDER.map((k) => {
    const sc = SCRAPS[k];
    return `<span style="color:${sc.color};font-weight:800;">${sc.name}: ${profile.scraps?.[k] || 0}</span>`;
  }).join(" • ");

  const legsSel = document.getElementById("legsSelect");
  legsSel.innerHTML = "";
  if (draftBp) {
    const ownedLegs = Object.values(PARTS).filter((pt) => pt.slot === "legs" && (getPartStock(pt.id) > 0 || pt.id === draftBp.legsId));
    for (const l of ownedLegs) {
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = `${l.name} [${RARITIES[l.rarity]?.name}] (Free: ${getPartStock(l.id)})`;
      legsSel.appendChild(opt);
    }
    legsSel.value = draftBp.legsId;
  }
  legsSel.disabled = !editable;
  legsSel.onchange = () => {
    if (!canEditSelectedWalker()) return;
    draftBp.legsId = legsSel.value;
    forgeDirty = true;
    renderEngineeringSpecs();
    world.rebuildHangarWalker(draftBp, selectedModUid);
  };

  renderEngineeringSpecs();
  renderCatalogTabs();
}

function renderEngineeringSpecs() {
  const sel = getSelectedFleetEntry();
  if (!draftBp) {
    document.getElementById("engWeightTxt").textContent = "0 / 0 kg";
    document.getElementById("engPowerTxt").textContent = "0 / 0 W";
    document.getElementById("engTorqueTxt").textContent = "0 / 0 Nm";
    document.getElementById("engPanelsTxt").textContent = "No Walker selected";
    document.getElementById("engSpeedTxt").textContent = "0.0 u/s";
    document.getElementById("engSmokeTxt").textContent = "-";
    document.getElementById("engIssues").style.color = "#f87171";
    document.getElementById("engIssues").textContent = "Create a Walker in Main Menu (Fleet) to build.";
    world.setInvalidModules([], [], []);
    return;
  }

  const availInv = isSquadLeaderNow() ? getAvailablePartInventoryForDraft() : null;
  const st = computeWalkerStats(draftBp, null, availInv);
  const wPct = Math.min(100, Math.round((st.weight / Math.max(1, st.maxWeight)) * 100));
  const pPct = Math.min(100, Math.round((st.powerUse / Math.max(1, st.powerOut)) * 100));
  const tPct = Math.min(100, Math.round((st.torque / Math.max(1, st.reqTorque)) * 100));

  document.getElementById("engWeightTxt").textContent = `${st.weight} / ${st.maxWeight} kg`;
  const wBar = document.getElementById("engWeightBar");
  wBar.style.width = `${wPct}%`; wBar.style.background = st.weight > st.maxWeight ? "#ef4444" : "#22c55e";

  document.getElementById("engPowerTxt").textContent = `${st.powerUse} / ${st.powerOut} W`;
  const pBar = document.getElementById("engPowerBar");
  pBar.style.width = `${pPct}%`; pBar.style.background = st.powerUse > st.powerOut ? "#ef4444" : "#38bdf8";

  document.getElementById("engTorqueTxt").textContent = `${st.torque} / ${st.reqTorque} Nm`;
  const tBar = document.getElementById("engTorqueBar");
  tBar.style.width = `${tPct}%`; tBar.style.background = st.torque < st.reqTorque ? "#ef4444" : "#facc15";

  document.getElementById("engPanelsTxt").textContent = `${st.panelCount} panels • ${st.rackCount || 0} rack(s)`;
  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name}</span>`;

  const iss = document.getElementById("engIssues");
  if (sel?.destroyed) {
    iss.style.color = "#7dd3fc";
    iss.textContent = "DESTROYED (PHANTOM) — Craft missing parts below or Rebuild/Delete in Main Menu!";
    world.setInvalidModules([], [], []);
    return;
  }
  if (!isSquadLeaderNow()) {
    iss.style.color = "#fbbf24";
    iss.textContent = "Viewing Squad Leader's Walker (read-only). You can still craft your own Parts & Ammo!";
    world.setInvalidModules([], [], []);
    return;
  }

  iss.style.color = st.canDeploy ? "#4ade80" : "#f87171";
  iss.textContent = st.canDeploy ? "Balanced, attached & ready to deploy!" : st.issues.join(" • ");

  world.setInvalidModules([...st.overlappingUids, ...(st.obstructedBedUids || [])], st.floatingUids, st.outOfBoundsUids);
}

function canAddAnotherPart(partId) {
  if (!canEditSelectedWalker()) return { ok: false, reason: "Walker cannot be edited right now." };
  const spec = PARTS[partId];
  if (!spec || spec.slot !== "deck") return { ok: false, reason: "Invalid part" };
  const stock = getPartStock(partId), used = getPartUsed(partId);
  if (used >= stock) return { ok: false, reason: `No spare ${spec.name} left (${used}/${stock}) — craft or loot more!` };
  const st = computeWalkerStats(draftBp);
  if (spec.category === "engine" && st.totalEngineCount >= 1) return { ok: false, reason: "Max 1 Steam Engine allowed per Walker!" };
  if (spec.category === "generator" && st.totalGenCount >= 1) return { ok: false, reason: "Max 1 Power Generator allowed per Walker!" };
  return { ok: true };
}

function spawnPartOntoWalker(partId) {
  hideItemPreview();
  const chk = canAddAnotherPart(partId);
  if (!chk.ok) { addFeed(chk.reason, "#f87171"); return; }

  const spec = PARTS[partId];
  const maxEdge = ODNR_CONFIG.maxDeckTilesHalf * ODNR_CONFIG.deckTileSize;
  let lx = 0, ly = 0, lz = 0, rotRad = 0;
  const sel = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (sel) {
    const p = getModulePos(sel);
    lx = Math.max(-maxEdge, Math.min(maxEdge, p.lx + (spec.category === "panel" || spec.category === "roof" ? ODNR_CONFIG.deckTileSize : 2.0)));
    ly = spec.category === "panel" ? 0 : p.ly;
    lz = p.lz;
    rotRad = getModuleRotRad(sel);
  } else if (spec.category === "panel") {
    lx = ODNR_CONFIG.deckTileSize * 2;
  }

  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({ uid, partId, lx, ly, lz, rotRad });
  selectedModUid = uid;
  forgeDirty = true;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  world.focusHangarOn(selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
}

function duplicateSelectedPart() {
  if (!canEditSelectedWalker() || !selectedModUid) return;
  const src = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!src) return;
  const chk = canAddAnotherPart(src.partId);
  if (!chk.ok) { addFeed(chk.reason, "#f87171"); return; }

  const spec = PARTS[src.partId];
  const p = getModulePos(src);
  const maxEdge = ODNR_CONFIG.maxDeckTilesHalf * ODNR_CONFIG.deckTileSize;
  const step = (spec?.category === "panel" || spec?.category === "roof") ? ODNR_CONFIG.deckTileSize : 2.0;
  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({
    uid, partId: src.partId,
    lx: Math.min(maxEdge, p.lx + step), ly: p.ly, lz: p.lz,
    rotRad: getModuleRotRad(src)
  });
  selectedModUid = uid;
  forgeDirty = true;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
}

function deleteSelectedPart() {
  if (!canEditSelectedWalker() || !selectedModUid) return;
  draftBp.modules = draftBp.modules.filter((m) => m.uid !== selectedModUid);
  selectedModUid = null;
  forgeDirty = true;
  world.rebuildHangarWalker(draftBp, null);
  renderHangarAll();
  updateSelectedTag();
}

const ARCH_CATS = new Set(["panel", "wall", "door", "fence", "roof", "stairs", "ladder", "bed"]);

function formatPartSpecs(pt) {
  if (pt.category === "horn") return "0kg • Musical Horn [Hold H]";
  if (pt.category === "cosmetic") return "0kg • Animated Mini-Bot";
  if (pt.category === "rack") return `${pt.weight}kg • 4 Supply Crate Slots (2+2)`;
  const bits = [`${pt.weight}kg`];
  if (pt.powerOut) bits.push(`+${pt.powerOut}W`);
  else if (pt.powerUse) bits.push(`-${pt.powerUse}W`);
  if (pt.torque) bits.push(`${pt.torque}Nm`);
  if (pt.category === "cannon") {
    if (pt.cannonType === "bertha") bits.push("420mm Mortar • 3× Splash");
    else bits.push(pt.cannonType === "auto" ? `Auto ${pt.projSpeed}u/s • 15rd` : `Heavy ${pt.projSpeed}u/s`);
  }
  if (pt.material === "tank") bits.push("Stops 420mm Blast");
  return bits.join(" • ");
}

function renderCatalogTabs() {
  if (!profile) return;
  const editable = canEditSelectedWalker();

  document.getElementById("tabBuildBtn").className     = hangarTab === "build" ? "btn btn-gold" : "btn";
  document.getElementById("tabTechBtn").className      = hangarTab === "tech"  ? "btn btn-gold" : "btn";
  document.getElementById("tabCraftBtn").className     = hangarTab === "craft" ? "btn btn-gold" : "btn";
  document.getElementById("tabAmmoCraftBtn").className = hangarTab === "ammo"  ? "btn btn-gold" : "btn";

  const rightCol = document.getElementById("hangarRightCol");
  const prevScroll = rightCol.scrollTop;
  const box = document.getElementById("hangarCatalogBox");
  box.innerHTML = "";
  const usedCounts = draftBp ? countBlueprintParts(draftBp) : {};
  const st = draftBp ? computeWalkerStats(draftBp) : { totalEngineCount: 0, totalGenCount: 0 };

  if (hangarTab === "build" || hangarTab === "tech") {
    if (!editable) {
      document.getElementById("catalogHint").textContent = !isSquadLeaderNow()
        ? "Only the Squad Leader can edit the Walker. Switch to Parts or Ammo to craft your own gear!"
        : "This Walker cannot be edited while destroyed or missing. Switch to Parts or Ammo to craft!";
      box.innerHTML = `<p style="opacity:0.7;">Switch to the <b>Parts</b> or <b>Ammo</b> tab above to craft components.</p>`;
      return;
    }

    document.getElementById("catalogHint").textContent = hangarTab === "build"
      ? "Wood (Basic), Metal (Rare), Tank Armor (Epic — stops Bertha-X 420mm blast!)."
      : "Engines, Generators, Cannons, Chests, Metal Supply Racks (4 crates), Bertha-X & Cosmetics.";

    const list = Object.values(PARTS).filter((pt) =>
      pt.slot === "deck" &&
      (getPartStock(pt.id) > 0 || (usedCounts[pt.id] || 0) > 0) &&
      (hangarTab === "build" ? ARCH_CATS.has(pt.category) : !ARCH_CATS.has(pt.category))
    );
    for (const pt of list) {
      const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
      const stock = getPartStock(pt.id), used = usedCounts[pt.id] || 0, free = Math.max(0, stock - used);
      const limitBlocked = (pt.category === "engine" && st.totalEngineCount >= 1) || (pt.category === "generator" && st.totalGenCount >= 1);
      const permBadge = isPartPermanentOwned(pt.id) ? `<span class="perm-tag">PERM</span>` : "";

      const chip = document.createElement("div");
      chip.className = "part-chip";
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong>${permBadge} <span style="color:${free > 0 ? "#4ade80" : "#f87171"};font-weight:800;">(${used}/${stock})</span><br/><small style="color:#cbb696;">${formatPartSpecs(pt)}</small></div>
        <button class="btn btn-green btn-sm" ${free <= 0 || limitBlocked ? "disabled" : ""}>${limitBlocked ? "MAX 1" : free > 0 ? "+ Add" : "0"}</button>`;
      bindHoverPreview(chip, `part_${pt.id}`);
      if (free > 0 && !limitBlocked) chip.querySelector("button").onclick = () => spawnPartOntoWalker(pt.id);
      box.appendChild(chip);
    }
    rightCol.scrollTop = prevScroll;
    return;
  }

  if (hangarTab === "ammo") {
    document.getElementById("catalogHint").textContent = "Basic, Rare & Epic shells can be crafted. Higher rarity = stronger 3-plank blast vs players/NPCs!";
    const ammos = Object.values(ITEMS).filter((it) => it.kind === "ammo");
    for (const it of ammos) {
      const rInfo = RARITIES[it.rarity] || RARITIES.common;
      const own = profile.hangarStash?.[it.id] || 0;
      const craftable = !it.lootOnly && Boolean(it.craft) && isRarityCraftable(it.rarity);
      const chip = document.createElement("div");
      chip.className = "part-chip";

      if (it.rarity === "chromium") {
        chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(it.name)}</strong> <small style="color:#94a3b8;">[Stash: ${own}]</small><br/><small style="color:#cbd5e1;">420mm Mortar • Castle Throne Chests &amp; Rare Knight Drop</small></div>
          <span class="chromium-badge">CHROMIUM</span>`;
      } else if (!craftable) {
        chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(it.name)}</strong> <small style="color:#94a3b8;">[Stash: ${own}]</small><br/><small style="color:#fde047;">${it.dmgMult.toFixed(2)}x DMG • Outlaw Pass, Kingdoms &amp; Fortress Bots</small></div>
          <span class="loot-only-badge">LOOT / PASS</span>`;
      } else {
        const costStr = Object.entries(it.craft || {}).filter(([, q]) => q > 0).map(([k, q]) => {
          const have = profile.scraps?.[k] || 0;
          return `<span style="color:${have >= q ? "#4ade80" : "#fca5a5"};">${SCRAPS[k]?.name || k}: ${have}/${q}</span>`;
        }).join(" • ");
        chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(it.name)}</strong> <small style="color:#94a3b8;">[Stash: ${own}]</small><br/><small style="color:#cbb696;">${it.dmgMult.toFixed(2)}x • ${costStr}</small></div>
          <button class="btn btn-gold btn-sm">+${it.craftQty || 8}</button>`;
        chip.querySelector("button").onclick = () => { hideItemPreview(); net.send({ type: "craft_ammo", itemId: it.id }); };
      }
      bindHoverPreview(chip, it.id);
      box.appendChild(chip);
    }
    rightCol.scrollTop = prevScroll;
    return;
  }

  document.getElementById("catalogHint").textContent = "Craft Metal Supply Racks (4 Supply Crates) & Epic Tank Armor! Bertha-X is a rare Castle prop.";
  for (const pt of Object.values(PARTS)) {
    const ownedTotal = (profile.partInventory && profile.partInventory[pt.id]) || 0;
    const rInfo = RARITIES[pt.rarity] || RARITIES.common;
    const craftable = !pt.lootOnly && Boolean(pt.craft) && isRarityCraftable(pt.rarity);
    const chip = document.createElement("div");
    chip.className = "part-chip";

    if (pt.worldPropOnly) {
      chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${ownedTotal}]</small><br/><small style="color:#cbd5e1;">Unique Chromium Class • Rare prop beside Castle cranes ([G] Lift)</small></div>
        <span class="chromium-badge">CHROMIUM PROP</span>`;
    } else if (pt.passReward) {
      chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${ownedTotal}]</small><br/><small style="color:#e9d5ff;">Permanent cosmetic/item — unlock in the Outlaw Pass!</small></div>
        <span class="loot-only-badge" style="border-color:#c084fc;color:#e9d5ff;background:rgba(147,51,234,0.22);">OUTLAW PASS</span>`;
    } else if (!craftable) {
      chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${ownedTotal}]</small><br/><small style="color:#fde047;">Scavenge Castle Kingdoms, Fortress Bots &amp; Outlaw Pass</small></div>
        <span class="loot-only-badge">LOOT ONLY</span>`;
    } else {
      const costStr = Object.entries(pt.craft || {}).map(([k, q]) => {
        const have = profile.scraps?.[k] || 0;
        const lbl = k === "tank_steel" ? "Tank Alloy" : k === "tungsten" ? "Tungsten" : k;
        return `<span style="color:${have >= q ? "#4ade80" : "#fca5a5"};">${lbl}: ${have}/${q}</span>`;
      }).join(" • ");
      chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${ownedTotal}]</small><br/><small style="color:#cbb696;">${costStr}</small></div>
        <button class="btn btn-gold btn-sm">+${pt.craftQty || 1} Craft</button>`;
      chip.querySelector("button").onclick = () => { hideItemPreview(); net.send({ type: "craft_part", partId: pt.id }); };
    }
    bindHoverPreview(chip, `part_${pt.id}`);
    box.appendChild(chip);
  }
  rightCol.scrollTop = prevScroll;
}

document.getElementById("tabBuildBtn").onclick     = () => { hangarTab = "build"; hideItemPreview(); renderCatalogTabs(); };
document.getElementById("tabTechBtn").onclick      = () => { hangarTab = "tech"; hideItemPreview(); renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick     = () => { hangarTab = "craft"; hideItemPreview(); renderCatalogTabs(); };
document.getElementById("tabAmmoCraftBtn").onclick = () => { hangarTab = "ammo"; hideItemPreview(); renderCatalogTabs(); };

function setGizmo(mode) {
  gizmoMode = mode;
  world.setGizmoMode(mode);
  document.getElementById("modeMoveBtn").className = mode === "translate" ? "btn btn-gold" : "btn";
  document.getElementById("modeRotBtn").className  = mode === "rotate" ? "btn btn-gold" : "btn";
}
function toggleSnap() {
  snapEnabled = !snapEnabled;
  world.setSnapEnabled(snapEnabled);
  const b = document.getElementById("snapToggleBtn");
  b.textContent = snapEnabled ? "[S] Snap: ON" : "[S] Snap: OFF";
  b.className = snapEnabled ? "btn btn-green" : "btn btn-blue";
}

document.getElementById("modeMoveBtn").onclick = () => setGizmo("translate");
document.getElementById("modeRotBtn").onclick  = () => setGizmo("rotate");
document.getElementById("snapToggleBtn").onclick = toggleSnap;
document.getElementById("focusPartBtn").onclick = () => world.focusHangarOn(selectedModUid);
document.getElementById("focusWalkerBtn").onclick = () => world.focusHangarOn(null);
document.getElementById("dupPartBtn").onclick = duplicateSelectedPart;
document.getElementById("delPartBtn").onclick = deleteSelectedPart;

document.getElementById("walkerNameInput").addEventListener("input", () => {
  if (draftBp && canEditSelectedWalker()) {
    draftBp.name = document.getElementById("walkerNameInput").value;
    forgeDirty = true;
  }
});

document.getElementById("saveBpBtn").onclick = () => {
  if (!canEditSelectedWalker()) return;
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  forgeDirty = false;
  net.send({ type: "save_blueprint", walkerId: draftWalkerId, blueprint: draftBp });
};
document.getElementById("deployBtn").onclick = () => {
  SFX.unlock();
  if (!isSquadLeaderNow()) { addFeed("Only the Squad Leader can deploy!", "#f59e0b"); return; }
  if (draftBp && canEditSelectedWalker()) {
    draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  }
  forgeDirty = false;
  net.send({ type: "deploy_expedition", blueprint: canEditSelectedWalker() ? draftBp : null });
};

let ptrDownX = 0, ptrDownY = 0;
canvas.addEventListener("pointerdown", (e) => {
  if (joined && !inExpedition && hangarArea === "forge" && canEditSelectedWalker()) {
    ptrDownX = e.clientX; ptrDownY = e.clientY;
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (!joined || inExpedition || hangarArea !== "forge" || !canEditSelectedWalker() || e.button !== 0 || world.isGizmoDragging()) return;
  if (Math.hypot(e.clientX - ptrDownX, e.clientY - ptrDownY) > 5) return;
  selectedModUid = world.pickHangarModule(e.clientX, e.clientY);
  world.selectModule(selectedModUid);
  updateSelectedTag();
});

// ==================== IN-EXPEDITION INVENTORY / CHEST / LOOT / SUPPLY CRATE MODAL ====================
function openExpeditionInventory() {
  if (isCarryingNow()) {
    addFeed("Hands full! Press [X] to drop what you are carrying before opening bag or containers.", "#f59e0b");
    return;
  }
  setZoom("none");
  invOpen = true;
  lastInvSig = "";
  leftMouseHeld = false;
  keys.horn = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  showElById("invOverlay");
  updateLockUI();
  if (latestExpFrame) renderExpeditionInventory(latestExpFrame);
}

function closeExpeditionInventory(notifyServer = true, relock = true) {
  invOpen = false;
  if (activeContainerSeq > closedContainerSeq) closedContainerSeq = activeContainerSeq;
  activeContainerSeq = 0;
  hideElById("invOverlay");
  hideItemPreview();
  if (notifyServer && inExpedition) net.send({ type: "close_container" });
  updateLockUI();
  if (relock) tryRelockPointer();
}

HUD.openInvBtn.onclick = () => {
  if (invOpen) closeExpeditionInventory(true, true);
  else openExpeditionInventory();
};
document.getElementById("closeInvBtn").onclick = () => closeExpeditionInventory(true, true);

function renderExpeditionInventory(f) {
  const myInv = f.myInv || [];
  const cv = (f.containerView && f.containerView.seq > closedContainerSeq) ? f.containerView : null;
  const sig = JSON.stringify({ myInv, cv });
  if (sig === lastInvSig) return;
  lastInvSig = sig;

  document.getElementById("invPlayerCount").textContent = `${myInv.length} / ${f.maxInvSlots || 10}`;
  const pList = document.getElementById("invPlayerList");
  const prevPScroll = pList.scrollTop;
  pList.innerHTML = "";

  if (myInv.length === 0) {
    pList.innerHTML = `<p style="opacity:0.6;">Backpack empty.</p>`;
  } else {
    myInv.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const canUse = def.kind === "food" || def.kind === "medkit";
      const row = document.createElement("div");
      row.className = "item-row";
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <div style="display:flex;gap:3px;flex-wrap:wrap;justify-content:flex-end;">
          ${canUse ? `<button class="btn btn-green btn-sm" data-a="use">Use</button>` : ""}
          ${slot.qty > 1 ? `<button class="btn btn-gold btn-sm" data-a="split">Split</button>` : ""}
          ${cv ? `<button class="btn btn-blue btn-sm" data-a="store">Store</button>` : ""}
          <button class="btn btn-red btn-sm" data-a="drop">Drop</button>
        </div>`;
      bindHoverPreview(row, slot.itemId);

      const uBtn = row.querySelector('[data-a="use"]');
      if (uBtn) uBtn.onclick = () => { hideItemPreview(); net.send({ type: "use_item", slotIdx: idx }); };

      const spBtn = row.querySelector('[data-a="split"]');
      if (spBtn) spBtn.onclick = () => openSplitModal({
        title: "Split Backpack Stack",
        itemLabel: `${def.name} (x${slot.qty})`,
        maxQty: slot.qty - 1,
        defaultQty: Math.floor(slot.qty / 2),
        onConfirm: (amt) => net.send({ type: "split_item", target: "player", slotIdx: idx, qty: amt })
      });

      const sBtn = row.querySelector('[data-a="store"]');
      if (sBtn) sBtn.onclick = () => {
        hideItemPreview();
        net.send({ type: "container_transfer", dir: "store", slotIdx: idx, qty: slot.qty });
      };

      row.querySelector('[data-a="drop"]').onclick = () => {
        hideItemPreview();
        if (slot.qty > 1) {
          openSplitModal({
            title: "Drop Quantity",
            itemLabel: `${def.name} (x${slot.qty})`,
            maxQty: slot.qty,
            defaultQty: slot.qty,
            onConfirm: (amt) => net.send({ type: "drop_item", slotIdx: idx, qty: amt })
          });
        } else {
          net.send({ type: "drop_item", slotIdx: idx, qty: 1 });
        }
      };
      pList.appendChild(row);
    });
  }
  pList.scrollTop = prevPScroll;

  const cTitle = document.getElementById("invContainerTitle");
  const cCount = document.getElementById("invContainerCount");
  const cList = document.getElementById("invContainerList");
  const prevCScroll = cList.scrollTop;
  cList.innerHTML = "";

  if (!cv) {
    cTitle.textContent = "No Container Open";
    cCount.textContent = "-";
    cList.innerHTML = `<p style="opacity:0.6;">Press [F] while looking at a Walker Chest, Loot Crate, or Supply Crate to inspect &amp; loot items here.</p>`;
  } else {
    cTitle.textContent = cv.title;
    cCount.textContent = `${(cv.items || []).length} / ${cv.maxSlots || 30}`;
    if (!cv.items || cv.items.length === 0) {
      cList.innerHTML = `<p style="opacity:0.6;">Container is empty.</p>`;
    } else {
      cv.items.forEach((slot, idx) => {
        const def = ITEMS[slot.itemId];
        if (!def) return;
        const rCol = RARITIES[def.rarity]?.color || "#22c55e";
        const row = document.createElement("div");
        row.className = "item-row";
        row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
          <div style="display:flex;gap:3px;">
            ${slot.qty > 1 ? `<button class="btn btn-gold btn-sm" data-a="split">Split</button>` : ""}
            <button class="btn btn-green btn-sm" data-a="take">Take</button>
          </div>`;
        bindHoverPreview(row, slot.itemId);

        const spBtn = row.querySelector('[data-a="split"]');
        if (spBtn) spBtn.onclick = () => openSplitModal({
          title: "Split Container Stack",
          itemLabel: `${def.name} (x${slot.qty})`,
          maxQty: slot.qty - 1,
          defaultQty: Math.floor(slot.qty / 2),
          onConfirm: (amt) => net.send({ type: "split_item", target: "container", slotIdx: idx, qty: amt })
        });

        row.querySelector('[data-a="take"]').onclick = () => {
          hideItemPreview();
          net.send({ type: "container_transfer", dir: "take", slotIdx: idx, qty: slot.qty });
        };
        cList.appendChild(row);
      });
    }
  }
  cList.scrollTop = prevCScroll;
}

// ==================== CANNON AMMO SUPPLY MODAL ([V]) ====================
function openCannonSupplyModal(modUid) {
  setZoom("none");
  cannonSupplyOpen = true;
  cannonSupplyModUid = modUid;
  lastCannonSupplySig = "";
  leftMouseHeld = false;
  keys.horn = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  showElById("cannonSupplyOverlay");
  updateLockUI();
  if (latestExpFrame) renderCannonSupplyModal(latestExpFrame);
}

function closeCannonSupplyModal(relock = true) {
  cannonSupplyOpen = false;
  cannonSupplyModUid = null;
  hideElById("cannonSupplyOverlay");
  hideItemPreview();
  updateLockUI();
  if (relock) tryRelockPointer();
}

document.getElementById("closeCannonSupplyBtn").onclick = () => closeCannonSupplyModal(true);

function renderCannonSupplyModal(f) {
  const ch = f.cannonHud;
  if (!ch) { closeCannonSupplyModal(false); return; }
  const sig = JSON.stringify({ r: ch.reserveCount, sup: ch.availableSupply });
  if (sig === lastCannonSupplySig) return;
  lastCannonSupplySig = sig;

  document.getElementById("cannonSupplyTitle").textContent = `Supply ${ch.name}`;
  const freeSpace = Math.max(0, (ch.maxReserve || 50) - (ch.reserveCount || 0));
  document.getElementById("cannonSupplyReserveTxt").textContent = `Reserve: ${ch.reserveCount} / ${ch.maxReserve} shells (${freeSpace} space left)`;

  const listEl = document.getElementById("cannonSupplyList");
  const prevScroll = listEl.scrollTop;
  listEl.innerHTML = "";
  const supply = ch.availableSupply || [];

  if (supply.length === 0) {
    listEl.innerHTML = `<p style="opacity:0.65;">No matching ${ch.isBertha ? "420MM BERTHA-X CHROMIUM" : ch.caliber.toUpperCase()} caliber ammo in your backpack or Walker chests!</p>`;
  } else {
    for (const s of supply) {
      const def = ITEMS[s.itemId];
      if (!def) continue;
      const rInfo = RARITIES[def.rarity] || RARITIES.common;
      const canLoadMax = Math.min(s.qty, freeSpace);
      const row = document.createElement("div");
      row.className = "item-row";
      row.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(def.name)}</strong> <span>x${s.qty}</span><br/><small style="color:#cbd5e1;">${ch.isBertha ? "420mm Siege Mortar (3× Blast)" : `${def.dmgMult.toFixed(2)}x Damage (3-Plank Splash)`}</small></div>
        <div style="display:flex;gap:4px;">
          <button class="btn btn-gold btn-sm" data-a="split" ${canLoadMax <= 0 ? "disabled" : ""}>Split Load</button>
          <button class="btn btn-green btn-sm" data-a="all" ${canLoadMax <= 0 ? "disabled" : ""}>Load All</button>
        </div>`;
      bindHoverPreview(row, s.itemId);

      row.querySelector('[data-a="split"]').onclick = () => {
        if (canLoadMax <= 0) return;
        openSplitModal({
          title: "Load Partial Ammo into Cannon",
          itemLabel: `${def.name} (Available: x${s.qty}, Free Space: ${freeSpace})`,
          maxQty: canLoadMax,
          defaultQty: Math.max(1, Math.floor(canLoadMax / 2)),
          onConfirm: (amt) => net.send({ type: "load_cannon_ammo", modUid: cannonSupplyModUid || ch.modUid, itemId: s.itemId, qty: amt })
        });
      };
      row.querySelector('[data-a="all"]').onclick = () => {
        hideItemPreview();
        net.send({ type: "load_cannon_ammo", modUid: cannonSupplyModUid || ch.modUid, itemId: s.itemId, qty: canLoadMax });
      };
      listEl.appendChild(row);
    }
  }
  listEl.scrollTop = prevScroll;
}

// ==================== CANNON AMMO PRIORITY PICKER ([B]) ====================
function selectPriorityByKey(rarityKey) {
  net.send({ type: "set_cannon_priority", rarity: rarityKey });
  priorityPickerOpen = false;
  setToggleCls("cprio_hid", HUD.cannonPriorityBox, "hidden", true);
}

function renderCannonPriorityPicker(ch) {
  if (!priorityPickerOpen || !ch || ch.isBertha) {
    setToggleCls("cprio_hid", HUD.cannonPriorityBox, "hidden", true);
    priorityOptions = [];
    lastPrioSig = "";
    return;
  }

  const avail = ch.availableRarities || {};
  const keysList = RARITY_ORDER.filter((r) => (avail[r] || 0) > 0);
  priorityOptions = keysList;

  const sig = JSON.stringify({ keysList, avail, prio: ch.priorityRarity });
  setToggleCls("cprio_hid", HUD.cannonPriorityBox, "hidden", false);
  if (sig === lastPrioSig) return;
  lastPrioSig = sig;

  const btnWrap = HUD.cannonPriorityBtns;
  btnWrap.innerHTML = "";
  if (keysList.length === 0) {
    btnWrap.innerHTML = `<span style="font-size:0.68rem;color:#fca5a5;">No shells loaded in this cannon — press [V] to supply!</span>`;
    return;
  }

  keysList.forEach((rKey, i) => {
    const r = RARITIES[rKey];
    const btn = document.createElement("button");
    btn.className = "prio-pill" + (ch.priorityRarity === rKey ? " active" : "");
    btn.style.borderColor = r.color;
    btn.style.color = r.color;
    btn.textContent = `[${i + 1}] ${r.name} (x${avail[rKey]})`;
    btn.onclick = () => selectPriorityByKey(rKey);
    btnWrap.appendChild(btn);
  });
}

// ==================== SUPPLY CRATE FILTER BAR RENDERER ====================
function renderSupplyFilterBar(show) {
  if (!HUD.supplyFilterBar) return;
  setToggleCls("sfb_hid", HUD.supplyFilterBar, "hidden", !show);
  if (!show) { lastSupplyFilterSig = ""; return; }
  if (lastSupplyFilterSig === activeSupplyFilter) return;
  lastSupplyFilterSig = activeSupplyFilter;

  HUD.supplyFilterBar.innerHTML = SUPPLY_FILTER_ORDER.map((fid, idx) => {
    const fDef = SUPPLY_FILTERS[fid];
    const active = fid === activeSupplyFilter;
    return `<span style="padding:2px 7px;border-radius:6px;font-size:0.68rem;font-weight:800;border:1px solid ${active ? fDef.color : "rgba(255,255,255,0.22)"};background:${active ? "rgba(34,197,94,0.26)" : "rgba(0,0,0,0.42)"};color:${active ? fDef.color : "#cbd5e1"};">[${idx + 1}] ${escapeHtml(fDef.name)}</span>`;
  }).join("");
}

// ==================== EXPEDITION CORNER HUD (DIRTY-CHECKED ZERO-THRASH) ====================
function getActiveWalkerSummary(f) {
  const list = f.walkers || [];
  if (myPlayerState?.onWalkerId) {
    const onW = list.find((w) => w.id === myPlayerState.onWalkerId);
    if (onW) return onW;
  }
  return list.find((w) => w.id === f.homeWalkerId) || list[0] || null;
}

function updateExpHud(f) {
  const w = getActiveWalkerSummary(f);
  const hp = myPlayerState ? myPlayerState.hp : 100;
  setTxt("hp_t", HUD.hpText, `${hp}/100`);
  setStyleProp("hp_w", HUD.hpFill, "width", `${Math.max(0, Math.min(100, hp))}%`);
  setStyleProp("hp_bg", HUD.hpFill, "background", hp > 35 ? "linear-gradient(90deg, #16a34a, #4ade80)" : "#ef4444");
  setToggleCls("regen_h", HUD.regenBadge, "hidden", !f.regenActive);

  setTxt("mp_c", HUD.mapPlayers, `This Map: ${f.mapPlayers ?? 1}`);
  setTxt("tp_c", HUD.totalPlayers, `All Maps: ${f.totalMapPlayers ?? (f.mapPlayers ?? 1)}`);

  const carryB = isCarryingBertha();
  const carryS = isCarryingSupply();
  const carrying = carryB || carryS;

  setToggleCls("carry_hid", HUD.carryBanner, "hidden", !carrying);
  setToggleCls("wbar_lock", HUD.weaponBar, "locked", carrying);
  setDisabled("inv_dis", HUD.openInvBtn, carrying);

  if (carryB) {
    const cName = PARTS[myPlayerState.carryingPartId]?.name || "Bertha-X (420mm)";
    setTxt("carry_t", HUD.carryTitle, `CARRYING: ${cName.toUpperCase()} [CHROMIUM]`);
    setStyleProp("carry_bc", HUD.carryBanner, "borderColor", "#d4dce6");
    setTxt("carry_ht", HUD.carryHintTxt, "[X] Set Down on Ground/Deck • [F] Doors & Ladders • Heavy Speed");
    renderSupplyFilterBar(false);
  } else if (carryS) {
    const slotsUsed = myPlayerState.carryingSupplySlots || 0;
    const fDef = SUPPLY_FILTERS[activeSupplyFilter] || SUPPLY_FILTERS.all;
    setTxt("carry_t", HUD.carryTitle, `SUPPLY CRATE (${slotsUsed}/${ODNR_CONFIG.supplyCrateSlots} SLOTS) • FILTER: ${fDef.name.toUpperCase()}`);
    setStyleProp("carry_bc", HUD.carryBanner, "borderColor", "#22c55e");
    setTxt("carry_ht", HUD.carryHintTxt, "[C] / [1-5] Filter • Hold [R] Loot • Hold [T] Unload • [F] Place in Rack • [X] Drop • No Sprint");
    renderSupplyFilterBar(true);
  } else {
    renderSupplyFilterBar(false);
  }

  const stHud = f.supplyTransferHud;
  setToggleCls("st_hid", HUD.supplyTransferBox, "hidden", !stHud);
  if (stHud) {
    const fDef = SUPPLY_FILTERS[stHud.filter] || SUPPLY_FILTERS.all;
    const verb = stHud.dir === "pull" ? "LOADING" : "UNLOADING";
    setTxt("st_t", HUD.supplyTransferTxt, `${verb} [${fDef.name.toUpperCase()}] — ${stHud.movedUnits} moved • ${stHud.remainingUnits} left (${stHud.pct}%)`);
    setStyleProp("st_w", HUD.supplyTransferFill, "width", `${stHud.pct}%`);
    setStyleProp("st_bg", HUD.supplyTransferFill, "background", stHud.dir === "pull" ? "#22c55e" : "#38bdf8");
    setStyleProp("st_bc", HUD.supplyTransferBox, "borderColor", stHud.dir === "pull" ? "#22c55e" : "#38bdf8");
    if (stHud.movedUnits > lastSupplyMoved) {
      const nowSfx = performance.now();
      if ((nowSfx - lastTransferSfxMs) >= 250) {
        lastTransferSfxMs = nowSfx;
        SFX.play("step");
      }
    }
    lastSupplyMoved = stHud.movedUnits;
  } else {
    lastSupplyMoved = 0;
  }

  const vtHud = f.vaultTransferHud;
  setToggleCls("vt_hid", HUD.vaultTransferBox, "hidden", !vtHud);
  if (vtHud) {
    setTxt("vt_t", HUD.vaultTransferTxt, `STEALING DIRTY MONEY [HOLD F] — +${vtHud.movedCash} stolen • ${vtHud.remainingCash} left (${vtHud.pct}%)`);
    setStyleProp("vt_w", HUD.vaultTransferFill, "width", `${vtHud.pct}%`);
    if (vtHud.movedCash > lastVaultMoved) {
      const nowSfx = performance.now();
      if ((nowSfx - lastTransferSfxMs) >= 250) {
        lastTransferSfxMs = nowSfx;
        SFX.play("step");
      }
    }
    lastVaultMoved = vtHud.movedCash;
  } else {
    lastVaultMoved = 0;
  }

  const biomeTag = (f.biomeName || "OUTLAW DESERT").toUpperCase();
  const stormTag = (f.stormName || "SANDSTORM").toUpperCase();
  setTxt("biome_t", HUD.titleEl, biomeTag);
  setTxt("mxp_t", HUD.matchXpLine, `Outlaw Pass: +${f.matchXp || 0} XP (+10% on Extract)`);

  if (w) {
    const engAlive = !w.destroyed && (w.aliveEngineCount ?? 1) > 0;
    const genAlive = !w.destroyed && (w.aliveGenCount ?? 1) > 0;
    setToggleCls("ve_d", HUD.vitalEngine, "dead", !engAlive);
    setToggleCls("vg_d", HUD.vitalGen, "dead", !genAlive);
    setTxt("ve_t", HUD.vitalEngine, engAlive ? "Engine: OK" : "Engine: 0 HP");
    setTxt("vg_t", HUD.vitalGen, genAlive ? "Gen: OK" : "Gen: 0 HP");

    const rInfo = Object.values(RARITIES).find((r) => r.color === w.smokeColor);
    setStyleProp("smk_c", HUD.smokeBadge, "color", w.destroyed ? "#94a3b8" : (w.smokeColor || "#4ade80"));
    setTxt("smk_t", HUD.smokeBadge, w.destroyed ? "● WRECKED" : `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"}`);

    const spdTotal = Math.hypot(w.vFwd || 0, w.vStrafe || 0);
    const thrPct = Math.round(((w.throttle || 0) / 3) * 100);
    const turnDeg = Math.round((w.helmTurn || 0) * 45);
    const strPct = Math.round((w.helmStrafe || 0) * 100);

    const groundLbl = f.biomeId === "snow" ? "On Tundra Snow" : f.biomeId === "grassland" ? "On Grasslands" : "On Desert Sand";
    let whereTxt = groundLbl;
    if (myPlayerState?.onWalkerId) {
      const floorNum = Math.floor((myPlayerState.ly + 0.5) / ODNR_CONFIG.storyHeight) + 1;
      whereTxt = myPlayerState.onWalkerId === f.homeWalkerId ? `Deck Floor ${floorNum}` : `Enemy Walker F${floorNum}`;
    }

    setTxt("wstat_t", HUD.walkerStatusTag, `Speed: ${spdTotal.toFixed(1)} u/s • ${whereTxt}`);
    setTxt("hlock_t", HUD.helmLockTag, `Thr ${thrPct}% • Turn ${turnDeg}° • Str ${strPct}%`);
    setTxt("pos_t", HUD.posTag, `(${Math.round(Number.isFinite(lastCamX) ? lastCamX : (myPlayerState?.wx ?? w.x))}, ${Math.round(Number.isFinite(lastCamZ) ? lastCamZ : (myPlayerState?.wz ?? w.z))})`);

    const onHelm = Boolean(myPlayerState && myPlayerState.stationType === "helm");
    setToggleCls("helm_h", HUD.helmGaugeHud, "hidden", !onHelm);
    if (onHelm) {
      setTxt("gthr", HUD.gThrottle, `${thrPct}%`);
      setTxt("gtrn", HUD.gTurn, `${turnDeg > 0 ? "+" : ""}${turnDeg}°`);
      setTxt("gstr", HUD.gStrafe, `${strPct > 0 ? "+" : ""}${strPct}%`);
    }
  }

  const sqSec = f.squadTimerSec ?? 0;
  let wsCls = "";
  let wsTxt = `${f.worldId} • Squad ${stormTag} in ${formatMMSS(sqSec)}`;
  if (f.transferring) {
    wsCls = "transfer";
    wsTxt = `TRANSFERRING TO ACTIVE SERVER... (${f.worldId})`;
  } else if (f.stormActive) {
    wsCls = "storm";
    wsTxt = `SQUAD ${stormTag} (${Math.round((f.stormIntensity || 0) * 100)}%) • ${f.worldId} — EXTRACT!`;
  } else if (sqSec <= 180) {
    wsCls = "closing";
  }
  setCls("ws_c", HUD.worldStatusLine, wsCls);
  setTxt("ws_t", HUD.worldStatusLine, wsTxt);

  const sInt = Math.max(0, Math.min(1, Number(f.stormIntensity) || 0));
  if (sInt > 0.01) {
    setToggleCls("sv_h", HUD.stormVignette, "hidden", false);
    setStyleProp("sv_o", HUD.stormVignette, "opacity", Math.round(sInt * 100) / 100);
  } else {
    setStyleProp("sv_o", HUD.stormVignette, "opacity", 0);
    setToggleCls("sv_h", HUD.stormVignette, "hidden", true);
  }

  const exitMode = f.exitStatus?.mode || null;
  if (exitMode === "extract") {
    setCls("ext_c", HUD.extractBtn, "btn btn-red");
    setTxt("ext_t", HUD.extractBtn, "Cancel Extraction");
    setCls("ret_c", HUD.hangarReturnBtn, "btn btn-red hidden");
  } else if (exitMode === "retreat") {
    setCls("ext_c", HUD.extractBtn, "btn btn-green hidden");
    setCls("ret_c", HUD.hangarReturnBtn, "btn btn-red");
    setTxt("ret_t", HUD.hangarReturnBtn, "Cancel Return");
  } else {
    if (f.inExtractZone) {
      setCls("ext_c", HUD.extractBtn, f.allSquadInExtractZone ? "btn btn-green" : "btn btn-gold");
      setTxt("ext_t", HUD.extractBtn, f.allSquadInExtractZone ? "[G] Extract (2:00)" : "[G] Extract (Gather Squad)");
    } else {
      setCls("ext_c", HUD.extractBtn, "btn btn-green hidden");
    }
    setCls("ret_c", HUD.hangarReturnBtn, "btn btn-orange");
    setTxt("ret_t", HUD.hangarReturnBtn, "Emergency Return");
  }

  setToggleCls("retw_h", HUD.returnWalkerBtn, "hidden", !f.stranded);

  if (f.exitStatus) {
    const isExt = f.exitStatus.mode === "extract";
    const hasGrace = isExt && (f.exitStatus.graceRemainingSec || 0) > 0;
    setCls("eb_c", HUD.exitTimerBanner, (isExt ? "" : "retreat") + (hasGrace ? " warning" : ""));
    setTxt("eb_t", HUD.exitTimerTitle, isExt
      ? `EXTRACTING (100% LOOT, +10% XP) — ${formatMMSS(f.exitStatus.remainingSec)}`
      : `EMERGENCY RETURN (50% LOOT, -40% XP) — ${formatMMSS(f.exitStatus.remainingSec)}`);
    setTxt("eb_s", HUD.exitTimerSub, isExt
      ? "Keep Walker & all squad members inside the green circle!"
      : "Keep Walker stopped — moving cancels!");
    setToggleCls("egr_h", HUD.exitGraceWarn, "hidden", !hasGrace);
    if (hasGrace) {
      setTxt("egr_t", HUD.exitGraceWarn, `${f.exitStatus.graceReason || "LEFT EXTRACTION CIRCLE!"} Return in ${f.exitStatus.graceRemainingSec}s!`);
    }
    const pct = Math.min(100, Math.round(((f.exitStatus.totalSec - f.exitStatus.remainingSec) / Math.max(1, f.exitStatus.totalSec)) * 100));
    setStyleProp("ef_w", HUD.exitTimerFill, "width", `${pct}%`);
    setStyleProp("ef_bg", HUD.exitTimerFill, "background", hasGrace ? "#ef4444" : isExt ? "#22c55e" : "#f97316");
  } else {
    setCls("eb_c", HUD.exitTimerBanner, "hidden");
    setToggleCls("egr_h", HUD.exitGraceWarn, "hidden", true);
  }

  const claimPct = f.bedClaimPct || 0;
  setToggleCls("bcl_h", HUD.bedClaimBox, "hidden", claimPct <= 0);
  if (claimPct > 0) {
    setTxt("bcl_t", HUD.bedClaimTxt, f.bedClaimIsTeammate
      ? `Co-claiming Squad Bed (Hold [F] 5s)... ${claimPct}%`
      : `Claiming Bed (Hold [F] 10s)... ${claimPct}%`);
    setStyleProp("bcl_w", HUD.bedClaimFill, "width", `${claimPct}%`);
  }

  const ch = f.cannonHud;
  setToggleCls("ch_h", HUD.cannonHud, "hidden", !ch);
  if (ch) {
    setTxt("cn_t", HUD.cannonNameTxt, ch.name);
    setStyleProp("cn_c", HUD.cannonNameTxt, "color", ch.isBertha ? "#d4dce6" : "#facc15");
    if (ch.currentShellRarity && RARITIES[ch.currentShellRarity]) {
      const sr = RARITIES[ch.currentShellRarity];
      setTxt("csb_t", HUD.cannonShellBadge, ch.isBertha
        ? "CHROMIUM 420MM MORTAR"
        : `${sr.name.toUpperCase()} SHELL (${sr.ammoDmgMult.toFixed(2)}x)`);
      setStyleProp("csb_c", HUD.cannonShellBadge, "color", sr.color);
      setStyleProp("csb_b", HUD.cannonShellBadge, "borderColor", sr.color);
    } else {
      setTxt("csb_t", HUD.cannonShellBadge, ch.isBertha ? "NO 420MM SHELLS — [V]" : "NO AMMO — PRESS [V]");
      setStyleProp("csb_c", HUD.cannonShellBadge, "color", "#f87171");
      setStyleProp("csb_b", HUD.cannonShellBadge, "borderColor", "#ef4444");
    }

    setTxt("cres_t", HUD.cannonReserveTxt, `Res: ${ch.reserveCount}/${ch.maxReserve}`);

    if (ch.isAuto) {
      if (ch.reloadingMs > 0) {
        setTxt("cam_t", HUD.cannonAmmoTxt, `RELOADING ${(ch.reloadingMs / 1000).toFixed(1)}s`);
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", true);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.max(0, Math.min(100, Math.round((1 - ch.reloadingMs / Math.max(1, ch.reloadTotalMs || 2000)) * 100)))}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", "#fb923c");
      } else {
        setTxt("cam_t", HUD.cannonAmmoTxt, `Mag: ${ch.magCount}/${ch.maxMag}`);
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", false);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.round((ch.magCount / Math.max(1, ch.maxMag)) * 100)}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", ch.magCount <= 3 ? "#ef4444" : "#4ade80");
      }
      setTxt("cht_t", HUD.cannonHintTxt, "[Hold L-Click] Fire • [R] Reload • [V] Supply/Split • [B] Priority • [F] Exit");
    } else if (ch.isBertha) {
      if (ch.reloadingMs > 0) {
        setTxt("cam_t", HUD.cannonAmmoTxt, `LOADING 420MM ${(ch.reloadingMs / 1000).toFixed(1)}s`);
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", true);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.max(0, Math.min(100, Math.round((1 - ch.reloadingMs / Math.max(1, ch.reloadTotalMs || 4500)) * 100)))}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", "#fb923c");
      } else {
        setTxt("cam_t", HUD.cannonAmmoTxt, ch.reserveCount > 0 ? "420MM READY" : "EMPTY");
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", false);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.round((ch.reserveCount / Math.max(1, ch.maxReserve)) * 100)}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", ch.reserveCount > 0 ? "#d4dce6" : "#ef4444");
      }
      setTxt("cht_t", HUD.cannonHintTxt, "[L-Click] Fire Mortar (Basic Heavy Reach • 3× Splash) • [V] Supply • [F] Exit");
    } else {
      if (ch.reloadingMs > 0) {
        setTxt("cam_t", HUD.cannonAmmoTxt, `RELOADING ${(ch.reloadingMs / 1000).toFixed(1)}s`);
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", true);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.max(0, Math.min(100, Math.round((1 - ch.reloadingMs / Math.max(1, ch.reloadTotalMs || 2200)) * 100)))}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", "#fb923c");
      } else {
        setTxt("cam_t", HUD.cannonAmmoTxt, ch.reserveCount > 0 ? "READY" : "EMPTY");
        setToggleCls("cam_r", HUD.cannonAmmoTxt, "reloading", false);
        setStyleProp("cbf_w", HUD.cannonBarFill, "width", `${Math.round((ch.reserveCount / Math.max(1, ch.maxReserve)) * 100)}%`);
        setStyleProp("cbf_bg", HUD.cannonBarFill, "background", ch.reserveCount > 0 ? "#facc15" : "#ef4444");
      }
      setTxt("cht_t", HUD.cannonHintTxt, "[L-Click] Fire (±70°) • [V] Supply/Split • [B] Priority • [F] Exit");
    }

    renderCannonPriorityPicker(ch);
  }
}

function getSupplyTargetFromHit(hit) {
  if (!hit) return null;
  if (hit.kind === "crate") {
    return { targetKind: "crate", targetId: hit.crateId, targetWalkerId: "", label: "Loot Crate" };
  }
  if (hit.kind === "supply_crate") {
    return { targetKind: "supply_crate", targetId: hit.crateId, targetWalkerId: hit.onWalkerId || "", label: `Supply Crate (${hit.slotCount}/${hit.maxSlots})` };
  }
  if (hit.kind === "module" && hit.category === "cargo") {
    const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
    const maxHp = PARTS[hit.partId]?.hp || 240;
    const curHp = wkSum?.moduleHps?.[hit.uid] ?? maxHp;
    if (curHp <= 0) return null;
    return { targetKind: "chest", targetId: hit.uid, targetWalkerId: hit.walkerId || "", label: "Walker Chest" };
  }
  return null;
}

function updateCrosshairInteraction() {
  if (!inExpedition || isAnyModalOpen()) {
    setToggleCls("pr_h", promptEl, "hidden", true);
    return;
  }

  const onStation = myPlayerState && myPlayerState.stationType;
  if (onStation) {
    hoveredHit = null;
    setToggleCls("pr_h", promptEl, "hidden", false);
    const extHint = (latestExpFrame?.inExtractZone && !latestExpFrame?.exitStatus) ? " • [G] Extract" : "";
    const isBerthaStation = Boolean(latestExpFrame?.cannonHud?.isBertha);
    setTxt("pr_t", promptEl, onStation === "helm"
      ? `[Hold H] Horn • [F] Step Off Helm (Locks Settings)${extHint}`
      : isBerthaStation
        ? `[V] Supply 420mm Shells • [F] Release Bertha-X${extHint}`
        : `[V] Supply Ammo • [B] Ammo Priority • [F] Release Cannon${extHint}`);
    return;
  }

  const carryB = isCarryingBertha();
  const carryS = isCarryingSupply();
  const carrying = carryB || carryS;
  const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
  const holdingWrench = !carrying && activeWeapon === "wrench" && !isOnGround;
  const hit = world.raycastExpeditionCrosshair(isOnGround, holdingWrench);
  hoveredHit = hit;

  if (carryS) {
    const fName = (SUPPLY_FILTERS[activeSupplyFilter]?.name || "All").toUpperCase();
    const sTgt = getSupplyTargetFromHit(hit);
    setToggleCls("pr_h", promptEl, "hidden", false);

    if (sTgt) {
      setTxt("pr_t", promptEl, `[Hold R] Loot ${fName} from ${sTgt.label} • [Hold T] Unload ${fName} • [C] Filter`);
      setTxt("insp_t", HUD.deckInspector, `Quick Transfer (${sTgt.label}) — Hold [R] to pull, Hold [T] to push, [C]/1-5 to change filter`);
    } else if (hit && hit.kind === "module" && hit.category === "rack") {
      const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
      const curHp = wkSum?.moduleHps?.[hit.uid] ?? (PARTS[hit.partId]?.hp || 220);
      setTxt("pr_t", promptEl, curHp <= 0
        ? "Metal Supply Rack DESTROYED (0 HP) — Drop crate [X] & repair"
        : "[F] Place Supply Crate in Metal Rack • [X] Drop on Deck");
      setTxt("insp_t", HUD.deckInspector, "Metal Supply Rack (4 Crate Slots: 2 Upper + 2 Lower)");
    } else if (hit && hit.kind === "module" && hit.category === "ladder") {
      setTxt("pr_t", promptEl, hit.ladderType === "interior"
        ? "[F] Climb Roof Ladder (Carrying Supply Crate)"
        : (isOnGround ? "[F] Climb Aboard Walker (Carrying Supply Crate)" : "[F] Descend to Ground"));
      setTxt("insp_t", HUD.deckInspector, "Carrying Supply Crate (20 Slots) — [X] Set Down • [C]/1-5 Filter");
    } else if (hit && hit.kind === "module" && hit.category === "door") {
      const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
      const mat = PARTS[hit.partId]?.material;
      const isArmoredLocked = (mat === "metal" || mat === "tank") && !isWalkerClaimedByMySquad(wkSum, latestExpFrame?.homeWalkerId);
      const isOpen = Boolean(wkSum?.doorStates?.[hit.uid]);
      setTxt("pr_t", promptEl, isArmoredLocked
        ? "Locked (Armored Door — Claim Bed or Squad Only)"
        : (isOpen ? "[F] Close Door" : "[F] Open Door"));
      setTxt("insp_t", HUD.deckInspector, "Carrying Supply Crate (20 Slots) — [X] Set Down • [C]/1-5 Filter");
    } else {
      setTxt("pr_t", promptEl, `[X] Set Down Supply Crate • [C] Filter (${fName}) • Aim at Chest/Loot & Hold [R]/[T]`);
      setTxt("insp_t", HUD.deckInspector, "Carrying Supply Crate (Indestructible, Stealable) — Walk Speed Normal, Sprint Disabled");
    }
    return;
  }

  if (carryB) {
    setToggleCls("pr_h", promptEl, "hidden", false);
    if (hit && hit.kind === "module" && hit.category === "ladder") {
      setTxt("pr_t", promptEl, hit.ladderType === "interior"
        ? "[F] Climb Roof Ladder (Carrying Bertha-X)"
        : (isOnGround ? "[F] Climb Aboard Walker (Carrying Bertha-X)" : "[F] Descend to Ground"));
    } else if (hit && hit.kind === "module" && hit.category === "door") {
      const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
      const mat = PARTS[hit.partId]?.material;
      const isArmoredLocked = (mat === "metal" || mat === "tank") && !isWalkerClaimedByMySquad(wkSum, latestExpFrame?.homeWalkerId);
      const isOpen = Boolean(wkSum?.doorStates?.[hit.uid]);
      setTxt("pr_t", promptEl, isArmoredLocked
        ? "Locked (Armored Door — Claim Bed or Squad Only)"
        : (isOpen ? "[F] Close Door" : "[F] Open Door"));
    } else {
      setTxt("pr_t", promptEl, "[X] Set Down Bertha-X (On Ground or Your Walker Deck)");
    }
    setTxt("insp_t", HUD.deckInspector, "Carrying Bertha-X [CHROMIUM] — Weapons, Chests & Stations disabled until dropped [X]");
    return;
  }

  if (hit && hit.kind === "vault") {
    const vs = latestExpFrame?.vaultState;
    setToggleCls("pr_h", promptEl, "hidden", false);
    if (vs && vs.checked && vs.cash <= 0) {
      setTxt("pr_t", promptEl, "Castle Vault is Empty (No Dirty Money left)");
      setTxt("insp_t", HUD.deckInspector, "Armored Castle Vault — Empty this run");
    } else if (vs && vs.checked && vs.cash > 0) {
      setTxt("pr_t", promptEl, `[Hold F] Steal Dirty Money from Castle Vault (${vs.cash} left)`);
      setTxt("insp_t", HUD.deckInspector, `Castle Vault [CHROMIUM] — ${vs.cash} Dirty Money remaining (stacks of 50)`);
    } else {
      setTxt("pr_t", promptEl, "[Hold F] Break Into Castle Vault (50% Chance for Dirty Money)");
      setTxt("insp_t", HUD.deckInspector, "Armored Castle Vault — Hold [F] to steal Dirty Money [CHROMIUM]");
    }
  } else if (hit && hit.kind === "supply_crate") {
    setToggleCls("pr_h", promptEl, "hidden", false);
    setTxt("pr_t", promptEl, `[F] Open Supply Crate (${hit.slotCount}/${hit.maxSlots}) • [G] Lift Supply Crate`);
    setTxt("insp_t", HUD.deckInspector, `Supply Crate [Basic] (${hit.slotCount}/${hit.maxSlots} slots, ${hit.distance.toFixed(1)}m) — Indestructible & Stealable`);
  } else if (hit && hit.kind === "world_prop") {
    setToggleCls("pr_h", promptEl, "hidden", false);
    setTxt("pr_t", promptEl, `[G] Lift ${hit.name} [CHROMIUM] (Two Hands)`);
    setTxt("insp_t", HUD.deckInspector, `${hit.name} [CHROMIUM] (${hit.distance.toFixed(1)}m) — Unique 420mm Siege Mortar`);
  } else if (hit && hit.kind === "crate") {
    const rName = RARITIES[hit.topRarity]?.name || "Basic";
    setToggleCls("pr_h", promptEl, "hidden", false);
    setTxt("pr_t", promptEl, `[F] Open Loot Crate (${rName})`);
    setTxt("insp_t", HUD.deckInspector, `Loot Crate [${rName}] (${hit.distance.toFixed(1)}m)`);
  } else if (hit && hit.kind === "module") {
    const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
    const maxHp = PARTS[hit.partId]?.hp || 100;
    const curHp = wkSum?.moduleHps?.[hit.uid] ?? maxHp;
    const hpTag = curHp <= 0 ? "0 HP (GHOST)" : `${curHp}/${maxHp} HP`;

    let pTxt = null;
    if (holdingWrench && curHp < maxHp) {
      const mat = SCRAPS[PARTS[hit.partId]?.repairMat || "metal"]?.name || "Scrap";
      pTxt = `[L-Click] Repair ${hit.name} (-1 ${mat})`;
    } else if (curHp <= 0) {
      pTxt = `${hit.name} DESTROYED (Ghost) — Use Wrench [3]`;
    } else if (hit.category === "door") {
      const mat = PARTS[hit.partId]?.material;
      const isArmoredLocked = (mat === "metal" || mat === "tank") && !isWalkerClaimedByMySquad(wkSum, latestExpFrame?.homeWalkerId);
      const isOpen = Boolean(wkSum?.doorStates?.[hit.uid]);
      pTxt = isArmoredLocked
        ? `Locked (${mat === "tank" ? "Tank Armor" : "Metal"} Door — Claim Bed or Squad Only)`
        : (isOpen ? "[F] Close Door" : "[F] Open Door");
    } else if (hit.category === "cargo") {
      pTxt = "[F] Open Walker Loot Chest (30 Slots)";
    } else if (hit.category === "rack") {
      pTxt = "Metal Supply Rack (4 Slots) — Carry a Supply Crate & press [F] to rack it";
    } else if (hit.category === "bed") {
      const owners = getBedOwnersList(wkSum, hit.uid);
      const ownedByMe = owners.includes(myNameLower);
      const sameSquadBed = Boolean(wkSum?.bedSquadId?.[hit.uid] === latestExpFrame?.homeWalkerId && owners.length > 0);
      if (ownedByMe) {
        pTxt = `Your Respawn Bed (Active • ${owners.length} owner${owners.length > 1 ? "s" : ""})`;
      } else if (sameSquadBed) {
        pTxt = `[Hold F 5s] Co-claim Squadmate's Bed (${owners.length} owner${owners.length > 1 ? "s" : ""} • 0 XP)`;
      } else {
        const ownerCnt = owners.length;
        const xpGain = ownerCnt > 0 ? OUTLAW_PASS.xpRewards.bedClaim * ownerCnt : 0;
        pTxt = ownerCnt > 0
          ? `[Hold F 10s] Claim Enemy Bed (+${xpGain} XP • ${ownerCnt} owner${ownerCnt > 1 ? "s" : ""})`
          : "[Hold F 10s] Claim Unclaimed Bed";
      }
    } else if (hit.category === "helm") {
      pTxt = "[F] Take Helm Controls";
    } else if (hit.category === "cannon") {
      pTxt = `[F] Man ${hit.name}`;
    } else if (hit.category === "horn") {
      pTxt = "[Hold H] Play Outlaw Musical Horn";
    } else if (hit.category === "ladder") {
      pTxt = hit.ladderType === "interior"
        ? "[F] Climb Roof Ladder"
        : (isOnGround ? "[F] Climb Aboard Walker" : "[F] Descend to Ground");
    }

    setToggleCls("pr_h", promptEl, "hidden", !pTxt);
    if (pTxt) setTxt("pr_t", promptEl, pTxt);
    setTxt("insp_t", HUD.deckInspector, `${hit.name} • ${hpTag}`);
  } else if (hit && hit.kind === "npc") {
    setToggleCls("pr_h", promptEl, "hidden", true);
    setTxt("insp_t", HUD.deckInspector, `Hostile ${hit.name} (${hit.distance.toFixed(0)}m) — [L-Click] Shoot`);
  } else if (hit && hit.kind === "bot") {
    setToggleCls("pr_h", promptEl, "hidden", true);
    setTxt("insp_t", HUD.deckInspector, `Armored Fortress Bot (${hit.distance.toFixed(0)}m)`);
  } else if (hit && hit.kind === "player") {
    setToggleCls("pr_h", promptEl, "hidden", true);
    setTxt("insp_t", HUD.deckInspector, `Outlaw (${hit.distance.toFixed(0)}m)`);
  } else {
    if (latestExpFrame?.inExtractZone && !latestExpFrame?.exitStatus) {
      setToggleCls("pr_h", promptEl, "hidden", false);
      setTxt("pr_t", promptEl, latestExpFrame.allSquadInExtractZone
        ? "[G] Start Extraction (2:00) — Keep Walker & Squad in Circle"
        : "Extraction Zone — Wait for all Squad members to enter the circle");
    } else {
      setToggleCls("pr_h", promptEl, "hidden", true);
    }
    if (activeWeapon === "binoculars") {
      setTxt("insp_t", HUD.deckInspector, "Binoculars — [Right-Click] Toggle Long-Range Zoom");
    } else if (activeWeapon === "sniper") {
      setTxt("insp_t", HUD.deckInspector, "Sniper — [Right-Click] Toggle Scope • [Left-Click] Fire");
    } else {
      setTxt("insp_t", HUD.deckInspector, isOnGround
        ? "On Foot — [F] Open Crates / Raid Vault • [G] Lift Crates & Bertha-X • [4] Binoculars"
        : "[Hold H] Horn • [F] Interact/Open • [G] Lift Crate/Extract • [Tab] Bag • [4] Binoculars");
    }
  }
}

// ==================== TOP-RIGHT & IN-GAME MODAL BUTTONS ====================
HUD.extractBtn.onclick = () => {
  if (latestExpFrame?.exitStatus?.mode === "extract") {
    net.send({ type: "cancel_exit" });
  } else {
    net.send({ type: "start_extract" });
  }
};

HUD.returnWalkerBtn.onclick = () => {
  setZoom("none");
  keys.horn = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  showElById("returnWalkerOverlay");
  updateLockUI();
};
document.getElementById("cancelReturnWalkerBtn").onclick = () => {
  hideElById("returnWalkerOverlay");
  updateLockUI();
  tryRelockPointer();
};
document.getElementById("confirmReturnWalkerBtn").onclick = () => {
  hideElById("returnWalkerOverlay");
  updateLockUI();
  net.send({ type: "return_to_walker" });
};

HUD.hangarReturnBtn.onclick = () => {
  if (latestExpFrame?.exitStatus?.mode === "retreat") {
    net.send({ type: "cancel_exit" });
    return;
  }
  if (latestExpFrame?.exitStatus?.mode === "extract") return;
  setZoom("none");
  keys.horn = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  showElById("retreatOverlay");
  updateLockUI();
};
document.getElementById("cancelRetreatBtn").onclick = () => {
  hideElById("retreatOverlay");
  updateLockUI();
  tryRelockPointer();
};
document.getElementById("confirmRetreatBtn").onclick = () => {
  hideElById("retreatOverlay");
  updateLockUI();
  net.send({ type: "start_emergency_retreat" });
  tryRelockPointer();
};

document.getElementById("respawnBedBtn").onclick = () => net.send({ type: "respawn_bed" });
document.getElementById("deathHangarBtn").onclick = () => net.send({ type: "death_hangar" });

document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "Muted" : "SFX";
};

document.querySelectorAll(".w-slot").forEach((el) => {
  el.onclick = () => selectWeapon(el.dataset.w);
});

window.addEventListener("resize", () => { world.resize(); syncHangarTopOffset(); });
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.strafeLeft = keys.strafeRight = keys.sprint = keys.jump = keys.allStop = keys.holdingF = keys.holdingR = keys.holdingT = keys.horn = rightDragging = leftMouseHeld = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inExpedition || isAnyModalOpen()) return;
  SFX.unlock();

  if (e.button === 2) {
    const onStation = Boolean(myPlayerState && myPlayerState.stationType);
    if (!onStation && !isCarryingNow() && (activeWeapon === "binoculars" || activeWeapon === "sniper")) {
      const targetZoom = activeWeapon === "binoculars" ? "binoculars" : "sniper";
      setZoom(zoomMode === targetZoom ? "none" : targetZoom);
      SFX.play("step");
      return;
    }
    rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY;
    return;
  }

  if (e.button === 0) {
    if (!pointerLocked && canvas.requestPointerLock) {
      tryRelockPointer();
      return;
    }
    if (isCarryingNow()) {
      addFeed("Hands full! Press [X] to drop what you are carrying before using weapons or tools.", "#f59e0b");
      return;
    }
    leftMouseHeld = true;
    if (myPlayerState && myPlayerState.stationType === "cannon") {
      lastAutoFireSendMs = performance.now();
      net.send({ type: "fire_cannon", localYaw, aimPitch });
    } else if (!myPlayerState || !myPlayerState.stationType) {
      const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
      const hitNow = world.raycastExpeditionCrosshair(isOnGround, activeWeapon === "wrench" && !isOnGround);
      hoveredHit = hitNow;

      if (activeWeapon === "wrench") {
        world.triggerToolAction();
        if (hitNow && hitNow.kind === "module") {
          net.send({ type: "repair_module", modUid: hitNow.uid });
        } else {
          addFeed("Aim your Wrench [3] directly at a damaged or ghost Walker part to repair!", "#f59e0b");
        }
      } else if (activeWeapon === "sniper" || activeWeapon === "pistol") {
        world.triggerToolAction();
        net.send({
          type: "fire_gun",
          aimYaw: lastRenderedWorldYaw,
          aimPitch,
          pos: world.getLocalPlayerPose()
        });
      }
    }
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 2) rightDragging = false;
  if (e.button === 0) leftMouseHeld = false;
});

function applyLookDelta(dx, dy) {
  const sensScale = zoomMode === "binoculars" ? 0.34 : zoomMode === "sniper" ? 0.52 : 1.0;
  let nextYaw = wrapAngle(localYaw - dx * sensScale);
  if (myPlayerState && myPlayerState.stationType === "cannon" && myPlayerState.stationUid && myPlayerState.onWalkerId) {
    const baseRot = world.getExpeditionModuleBaseRot(myPlayerState.onWalkerId, myPlayerState.stationUid);
    nextYaw = wrapAngle(baseRot + clampCannonRelativeYaw(nextYaw - baseRot));
  }
  localYaw = nextYaw;
  aimPitch = Math.max(-0.95, Math.min(0.95, aimPitch - dy * sensScale));
}

window.addEventListener("mousemove", (e) => {
  if (!inExpedition || isAnyModalOpen()) return;
  if (pointerLocked) {
    applyLookDelta(e.movementX * 0.0025, e.movementY * 0.0023);
  } else if (rightDragging) {
    const dx = e.clientX - lastDragX, dy = e.clientY - lastDragY;
    lastDragX = e.clientX; lastDragY = e.clientY;
    applyLookDelta(dx * 0.0055, dy * 0.0045);
  }
});

function startSupplyTransferFromCrosshair(dir) {
  const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
  const hitNow = world.raycastExpeditionCrosshair(isOnGround, false);
  let sTgt = getSupplyTargetFromHit(hitNow);
  if (!sTgt && hoveredHit) {
    sTgt = getSupplyTargetFromHit(hoveredHit);
  } else if (hitNow) {
    hoveredHit = hitNow;
  }
  if (!sTgt) {
    addFeed("Look directly at a Loot Crate, Walker Chest, or Supply Crate to transfer items!", "#f59e0b");
    return;
  }
  if (dir === "pull") keys.holdingR = true;
  else keys.holdingT = true;
  sendExpInputNow();

  net.send({
    type: "start_supply_transfer",
    dir,
    targetKind: sTgt.targetKind,
    targetId: sTgt.targetId,
    targetWalkerId: sTgt.targetWalkerId,
    filter: activeSupplyFilter
  });
}

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  SFX.unlock();
  const k = e.key.toLowerCase();

  if (joined && !inExpedition) {
    if (k === "escape") {
      if (pendingDeleteWalkerId) { closeDeleteWalkerModal(); return; }
      if (splitState) { closeSplitModal(); return; }
    }
    if (hangarArea !== "forge" || e.repeat || splitState || pendingDeleteWalkerId || isElVisible("stolenWalkersOverlay") || !canEditSelectedWalker()) return;
    if (k === "g") setGizmo("translate");
    else if (k === "r") setGizmo("rotate");
    else if (k === "s") toggleSnap();
    else if (k === "f") world.focusHangarOn(selectedModUid);
    else if (k === "d" && e.shiftKey) { e.preventDefault(); duplicateSelectedPart(); }
    else if (k === "delete" || k === "backspace") deleteSelectedPart();
    return;
  }

  if (k === "tab" && inExpedition) {
    e.preventDefault();
    if (!e.repeat && !isElVisible("deathOverlay") && !splitState) {
      if (isCarryingNow()) {
        addFeed("Hands full! Press [X] to drop what you are carrying before opening bag or containers.", "#f59e0b");
        return;
      }
      if (cannonSupplyOpen) closeCannonSupplyModal(false);
      if (invOpen) closeExpeditionInventory(true, true);
      else openExpeditionInventory();
    }
    return;
  }

  let moveKeyChanged = false;
  if (k === "w" || k === "arrowup") { if (!keys.up) moveKeyChanged = true; keys.up = true; }
  if (k === "s" || k === "arrowdown") { if (!keys.down) moveKeyChanged = true; keys.down = true; }
  if (k === "a" || k === "arrowleft") { if (!keys.left) moveKeyChanged = true; keys.left = true; }
  if (k === "d" || k === "arrowright") { if (!keys.right) moveKeyChanged = true; keys.right = true; }
  if (k === "q") keys.strafeLeft = true;
  if (k === "e") keys.strafeRight = true;
  if (k === "x") keys.allStop = true;
  if (k === "f") keys.holdingF = true;
  if (k === "r") keys.holdingR = true;
  if (k === "t") keys.holdingT = true;
  if (k === "h") keys.horn = true;
  if (e.key === "Shift") { if (!keys.sprint) moveKeyChanged = true; keys.sprint = true; }
  if (moveKeyChanged && inExpedition) sendExpInputNow();

  if (e.code === "Space") {
    if (inExpedition && !isAnyModalOpen()) {
      e.preventDefault();
      if (!keys.jump && !e.repeat) SFX.play("jump");
      keys.jump = true;
    }
  }
  if (!inExpedition || e.repeat) return;

  if (k === "escape") {
    if (splitState) { closeSplitModal(); return; }
    if (cannonSupplyOpen) { closeCannonSupplyModal(true); return; }
    if (invOpen) { closeExpeditionInventory(true, true); return; }
    if (isElVisible("returnWalkerOverlay")) {
      hideElById("returnWalkerOverlay"); updateLockUI(); tryRelockPointer(); return;
    }
    if (isElVisible("retreatOverlay")) {
      hideElById("retreatOverlay"); updateLockUI(); tryRelockPointer(); return;
    }
    if (priorityPickerOpen) {
      priorityPickerOpen = false;
      setToggleCls("cprio_hid", HUD.cannonPriorityBox, "hidden", true);
      return;
    }
    if (zoomMode !== "none") { setZoom("none"); return; }
  }
  if (isAnyModalOpen()) return;

  if (k === "x" && !myPlayerState?.stationType && isCarryingNow()) {
    net.send({ type: "drop_carried_item" });
    return;
  }

  if (k === "c" && !myPlayerState?.stationType && isCarryingSupply()) {
    cycleSupplyFilter();
    return;
  }

  if (k === "g") {
    if (!myPlayerState?.stationType && !isCarryingNow()) {
      const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
      const hitNow = world.raycastExpeditionCrosshair(isOnGround, false);
      hoveredHit = hitNow;
      if (hitNow && hitNow.kind === "supply_crate") {
        net.send({ type: "pickup_supply_crate", crateId: hitNow.crateId });
        return;
      }
      if (hitNow && hitNow.kind === "world_prop") {
        net.send({ type: "pickup_world_prop", propId: hitNow.propId });
        return;
      }
    }
    if (!latestExpFrame?.exitStatus) {
      net.send({ type: "start_extract" });
    }
    return;
  }

  if (k === "b" && myPlayerState?.stationType === "cannon" && !latestExpFrame?.cannonHud?.isBertha) {
    priorityPickerOpen = !priorityPickerOpen;
    if (latestExpFrame?.cannonHud) renderCannonPriorityPicker(latestExpFrame.cannonHud);
    return;
  }
  if (priorityPickerOpen && myPlayerState?.stationType === "cannon" && ["1", "2", "3", "4", "5"].includes(k)) {
    const idx = parseInt(k, 10) - 1;
    if (priorityOptions[idx]) selectPriorityByKey(priorityOptions[idx]);
    return;
  }

  if (k === "r") {
    if (myPlayerState?.stationType === "cannon") {
      net.send({ type: "reload_cannon" });
      return;
    }
    if (isCarryingSupply() && !myPlayerState?.stationType) {
      startSupplyTransferFromCrosshair("pull");
      return;
    }
  }

  if (k === "t" && isCarryingSupply() && !myPlayerState?.stationType) {
    startSupplyTransferFromCrosshair("push");
    return;
  }

  if (k === "v" && myPlayerState?.stationType === "cannon") {
    openCannonSupplyModal(myPlayerState.stationUid);
    return;
  }

  if (k === "f") {
    if (myPlayerState && myPlayerState.stationType) {
      priorityPickerOpen = false;
      net.send({ type: "toggle_station", modUid: myPlayerState.stationUid });
    } else {
      const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
      const hitNow = world.raycastExpeditionCrosshair(isOnGround, false);
      hoveredHit = hitNow;

      if (isCarryingSupply()) {
        if (hitNow && hitNow.kind === "module") {
          if (hitNow.category === "rack") net.send({ type: "place_supply_crate_rack", modUid: hitNow.uid });
          else if (hitNow.category === "door") net.send({ type: "toggle_door", modUid: hitNow.uid });
          else if (hitNow.category === "ladder") net.send({ type: "use_ladder", walkerId: hitNow.walkerId, modUid: hitNow.uid });
          else addFeed("Hands full! Hold [R]/[T] to transfer, [F] on Metal Rack, or [X] to drop.", "#f59e0b");
        } else {
          addFeed("Hold [R] to loot, [T] to unload, [F] on a Metal Supply Rack, or [X] to drop.", "#f59e0b");
        }
        return;
      }

      if (isCarryingBertha()) {
        if (hitNow && hitNow.kind === "module") {
          if (hitNow.category === "door") net.send({ type: "toggle_door", modUid: hitNow.uid });
          else if (hitNow.category === "ladder") net.send({ type: "use_ladder", walkerId: hitNow.walkerId, modUid: hitNow.uid });
          else addFeed("Hands full! Press [X] to drop Bertha-X before using stations or chests.", "#f59e0b");
        } else {
          addFeed("Hands full! Press [X] to drop Bertha-X first.", "#f59e0b");
        }
        return;
      }

      if (hitNow && hitNow.kind === "vault") {
        keys.holdingF = true;
        sendExpInputNow();
        net.send({ type: "start_vault_transfer" });
      } else if (hitNow && hitNow.kind === "supply_crate") {
        net.send({ type: "open_container", kind: "supply_crate", id: hitNow.crateId });
      } else if (hitNow && hitNow.kind === "world_prop") {
        addFeed(`Press [G] to lift ${hitNow.name}!`, "#d4dce6");
      } else if (hitNow && hitNow.kind === "crate") {
        net.send({ type: "open_container", kind: "crate", id: hitNow.crateId });
      } else if (hitNow && hitNow.kind === "module") {
        if (hitNow.category === "door") net.send({ type: "toggle_door", modUid: hitNow.uid });
        else if (hitNow.category === "cargo") net.send({ type: "open_container", kind: "chest", id: hitNow.uid, walkerId: hitNow.walkerId });
        else if (hitNow.category === "bed") {
          keys.holdingF = true;
          sendExpInputNow();
          net.send({ type: "start_bed_claim", modUid: hitNow.uid });
        }
        else if (hitNow.category === "ladder") net.send({ type: "use_ladder", walkerId: hitNow.walkerId, modUid: hitNow.uid });
        else if (hitNow.category === "helm" || hitNow.category === "cannon") net.send({ type: "toggle_station", modUid: hitNow.uid });
        else if (hitNow.category === "rack") addFeed("Carry a Supply Crate and press [F] here to store it in the Metal Rack!", "#4ade80");
      } else {
        addFeed("Look at a Vault, Helm, Cannon, Chest, Supply Crate, Bed, Door, Ladder or Loot Crate & press [F] ([G] to lift).", "#f59e0b");
      }
    }
  } else if (["1", "2", "3", "4", "5"].includes(k)) {
    if (isCarryingSupply() && !myPlayerState?.stationType) {
      const idx = parseInt(k, 10) - 1;
      if (SUPPLY_FILTER_ORDER[idx]) setSupplyFilter(SUPPLY_FILTER_ORDER[idx]);
      return;
    }
    if (k !== "5") {
      const map = { "1": "sniper", "2": "pistol", "3": "wrench", "4": "binoculars" };
      selectWeapon(map[k]);
    }
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  let moveKeyUp = false;
  if (k === "w" || k === "arrowup") { if (keys.up) moveKeyUp = true; keys.up = false; }
  if (k === "s" || k === "arrowdown") { if (keys.down) moveKeyUp = true; keys.down = false; }
  if (k === "a" || k === "arrowleft") { if (keys.left) moveKeyUp = true; keys.left = false; }
  if (k === "d" || k === "arrowright") { if (keys.right) moveKeyUp = true; keys.right = false; }
  if (k === "q") keys.strafeLeft = false;
  if (k === "e") keys.strafeRight = false;
  if (k === "x") keys.allStop = false;
  if (k === "f") {
    keys.holdingF = false;
    if (inExpedition) {
      net.send({ type: "stop_vault_transfer" });
      sendExpInputNow();
    }
  }
  if (k === "r") {
    keys.holdingR = false;
    if (inExpedition && isCarryingSupply()) {
      net.send({ type: "stop_supply_transfer" });
      sendExpInputNow();
    }
  }
  if (k === "t") {
    keys.holdingT = false;
    if (inExpedition && isCarryingSupply()) {
      net.send({ type: "stop_supply_transfer" });
      sendExpInputNow();
    }
  }
  if (k === "h") keys.horn = false;
  if (e.key === "Shift") { if (keys.sprint) moveKeyUp = true; keys.sprint = false; }
  if (moveKeyUp && inExpedition) sendExpInputNow();
  if (e.code === "Space") keys.jump = false;
});

setInterval(() => {
  if (!inExpedition) return;
  sendExpInputNow();
}, 50);

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (previewItemId) itemPreview3D.tick(dt);

  if (joined && !inExpedition && !cinematicPlaying) {
    const sel = getSelectedFleetEntry();
    const smokeCol = draftBp
      ? computeWalkerStats(draftBp, null, isSquadLeaderNow() ? getAvailablePartInventoryForDraft() : null).smokeColor
      : "#4ade80";
    world.renderHangar(nowMs, dt, smokeCol, {
      hasWalker: Boolean(draftBp),
      destroyed: Boolean(sel?.destroyed),
      moduleHps: sel?.moduleHps || null,
      rackCrates: sel?.rackCrates || 0
    });
    return;
  }

  if (inExpedition && latestExpFrame) {
    const onStation = Boolean(myPlayerState && myPlayerState.stationType);
    const carryB = isCarryingBertha();
    const carryS = isCarryingSupply();
    const carrying = carryB || carryS;
    const moving = !onStation && !isAnyModalOpen() && (keys.up || keys.down || keys.left || keys.right);
    if (moving) {
      stepAccum += dt;
      const stepPeriod = carryB
        ? (keys.sprint ? 0.42 : 0.56)
        : carryS
          ? 0.36
          : (keys.sprint ? 0.25 : 0.36);
      if (stepAccum >= stepPeriod) { stepAccum = 0; SFX.play("step"); }
    }

    if (
      leftMouseHeld &&
      !isAnyModalOpen() &&
      !carrying &&
      myPlayerState?.stationType === "cannon" &&
      latestExpFrame.cannonHud?.isAuto &&
      latestExpFrame.cannonHud.reloadingMs <= 0 &&
      (nowMs - lastAutoFireSendMs) >= 140
    ) {
      lastAutoFireSendMs = nowMs;
      net.send({ type: "fire_cannon", localYaw, aimPitch });
    }

    const camRes = world.renderExpedition(nowMs, dt, latestExpFrame, localYaw, aimPitch, activeWeapon, isAnyModalOpen() ? null : keys);
    if (camRes) {
      lastRenderedWorldYaw = camRes.worldYaw;
      if (camRes.camPos && camRes.camFwd) {
        lastCamX = camRes.camPos.x;
        lastCamZ = camRes.camPos.z;
        SFX.updateListener(
          camRes.camPos.x, camRes.camPos.y, camRes.camPos.z,
          camRes.camFwd.x, camRes.camFwd.y, camRes.camFwd.z
        );
      }
      const sh = camRes.shelter || 0;
      if ((nowMs - lastWindUpdateMs) >= 120 && Math.abs(sh - lastSentShelter) > 0.025) {
        lastWindUpdateMs = nowMs;
        lastSentShelter = sh;
        SFX.updateWind(true, sh);
      }
    }

    if ((nowMs - lastRaycastMs) >= 85) {
      lastRaycastMs = nowMs;
      updateCrosshairInteraction();
    }
    if ((nowMs - lastMinimapDrawMs) >= 110) {
      lastMinimapDrawMs = nowMs;
      drawMinimapSelfOnly(lastRenderedWorldYaw, lastCamX, lastCamZ);
    }
  }
}

requestAnimationFrame(animate);
