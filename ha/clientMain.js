// =========================================================================
// ha/clientMain.js — HEAVY AIR Client Controller (ES Module)
// 10 Historical WWII Maps Selector • Nations & Tier Shop • Tier (±1) Queue
// Instant Solo vs Bots (30%) • Localized Fire & Part Damage Schematic
// Smooth 60FPS G-Force Blackout / G-LOC / Redout • Manual Gear (G) • Eject (J)
// =========================================================================

import {
  HA_CONFIG,
  NATIONS,
  TIER_ROMAN,
  MAPS,
  MAP_LIST,
  getMapDef,
  AIRCRAFT,
  AIRCRAFT_LIST,
  sampleSurfaceHeight
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createHeavyAirWorld } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const radarCanvas = document.getElementById("radarCanvas");
const radarCtx = radarCanvas.getContext("2d");

const world = createHeavyAirWorld(canvas);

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

function formatTierRange(minT, maxT) {
  const a = TIER_ROMAN[minT] || String(minT);
  const b = TIER_ROMAN[maxT] || String(maxT);
  return a === b ? `TIER ${a}` : `TIER ${a}–${b}`;
}

function getNationInfo(nationId) {
  return NATIONS.find((n) => n.id === nationId) || { id: nationId, label: String(nationId || "").toUpperCase(), flag: "✈" };
}

function getPartColor(pct) {
  if (pct <= 0) return "#ef4444";
  if (pct < 40) return "#f97316";
  if (pct < 75) return "#facc15";
  return "#4ade80";
}

function addToast(text, color = "#f59e0b") {
  const feed = $("toastFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "toast-item";
  el.style.borderLeftColor = color;
  el.style.color = color;
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 4) feed.firstChild.remove();
  setTimeout(() => el.remove(), 4600);
}

function addKillFeed(text, borderColor = "#f59e0b") {
  const feed = $("killFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "kf-item";
  el.style.borderRightColor = borderColor;
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 5) feed.firstChild.remove();
  setTimeout(() => el.remove(), 6500);
}

// ==================== CLIENT STATE ====================
let authMode = "login";
let loggedIn = false;
let savedNick = "", savedPass = "";

let myId = null;
let myName = "";
let myProfile = null;

// Hangar Nation, Tier & Map Filters
let selectedNation = "all";
let selectedTier = 0; // 0 = All Tiers, 1..4 = Specific Tier
let selectedMapId = "random";
let inspectedPlaneId = "sopwith_camel";
let previewYaw = 0.6;

let inQueue = false;
let inMatch = false;
let matchIsBotMode = false;
let currentMapId = "kursk_fields";
let myTeam = "blue";
let myAircraftId = "sopwith_camel";
let latestFrame = null;
let wasAlive = true;

// Flight Control State
let aimYaw = Math.PI;
let aimPitch = 0.04;
let freeYaw = Math.PI;
let freePitch = 0.04;
let throttleCmd = 0.25;
let cockpitView = false;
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

const keys = { w: false, s: false, a: false, d: false, c: false, j: false, space: false };

let hitMarkerTimer = 0;
let lastFireSfxAt = 0;
let lastFrameMs = performance.now();
let lastRadarMs = 0;

const markerPool = new Map();

try {
  $("nickInput").value = localStorage.getItem("ha_nick") || "";
  const savedMap = localStorage.getItem("ha_map");
  if (savedMap && (savedMap === "random" || MAPS[savedMap])) selectedMapId = savedMap;
} catch (e) {}

// ==================== WWII MAP SELECTOR INITIALIZATION ====================
function initMapSelector() {
  const sel = $("mapSelect");
  if (!sel) return;
  sel.innerHTML = "";

  const rndOpt = document.createElement("option");
  rndOpt.value = "random";
  rndOpt.textContent = "🎲 Random WWII Theater";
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
}

function updateMapDescText() {
  const el = $("hangarMapDescTxt");
  if (!el) return;
  if (selectedMapId === "random" || !MAPS[selectedMapId]) {
    el.textContent = "Random WWII Theater — Fields, Coasts, Pacific Islands, Desert & Arctic (Flat & Mountainous).";
    return;
  }
  const m = MAPS[selectedMapId];
  const styleTxt = m.mountainous ? "Mountainous" : "Flat";
  const waterTxt = m.waterLevel !== null && m.waterLevel !== undefined ? " • Water = Instant Destruction" : "";
  el.textContent = `${m.name} (${m.region} • ${styleTxt}${waterTxt}) — ${m.desc}`;
}

initMapSelector();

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
}

function resetAimToRunway(team) {
  const rw = HA_CONFIG.runways[team] || HA_CONFIG.runways.blue;
  aimYaw = rw.heading;
  aimPitch = 0.05;
  freeYaw = aimYaw;
  freePitch = aimPitch;
  throttleCmd = 0.25;
  ejectHoldSec = 0;
  ejectSent = false;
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

// ==================== AUTH / LOGIN ====================
function setAuthMode(m) {
  authMode = m === "register" ? "register" : "login";
  $("tabLoginBtn").className = authMode === "login" ? "btn btn-amber" : "btn";
  $("tabRegBtn").className   = authMode === "register" ? "btn btn-amber" : "btn";
  $("authSubmitBtn").textContent = authMode === "login" ? "Enter Airfield Hangar" : "Enlist & Enter Hangar";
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

// ==================== HANGAR SHOP BY NATION & TIER ====================
function renderNationAndTierFilters() {
  const nEl = $("nationTabs");
  nEl.innerHTML = "";
  for (const nat of NATIONS) {
    const btn = document.createElement("button");
    btn.className = selectedNation === nat.id ? "btn btn-amber btn-sm" : "btn btn-sm";
    btn.textContent = `${nat.flag} ${nat.label}`;
    btn.onclick = () => {
      selectedNation = nat.id;
      renderHangar();
    };
    nEl.appendChild(btn);
  }

  const tEl = $("tierFilterBar");
  tEl.innerHTML = `<span class="muted" style="font-size:0.65rem; font-weight:800; margin-right:4px;">TIER:</span>`;
  for (const t of [0, 1, 2, 3, 4]) {
    const btn = document.createElement("button");
    btn.className = selectedTier === t ? "btn btn-blue btn-sm" : "btn btn-sm";
    btn.textContent = t === 0 ? "ALL" : `TIER ${TIER_ROMAN[t]}`;
    btn.onclick = () => {
      selectedTier = t;
      renderHangar();
    };
    tEl.appendChild(btn);
  }
}

function renderHangar() {
  if (!myProfile) return;
  const unlocked = new Set(myProfile.unlocked || ["sopwith_camel", "fokker_dr1"]);
  const equipped = myProfile.selectedPlane || "sopwith_camel";
  const eqDef = AIRCRAFT[equipped] || AIRCRAFT.sopwith_camel;

  $("hangarPilotName").textContent = String(myName || "PILOT").toUpperCase();
  $("hangarCredits").textContent   = `${myProfile.credits || 0} SILVER`;
  $("hangarStats").textContent     = `${myProfile.kills || 0} Kills • ${myProfile.wins || 0} Wins • ${myProfile.landings || 0} Landings`;

  const tMin = Math.max(1, (eqDef.tier || 1) - 1);
  const tMax = Math.min(4, (eqDef.tier || 1) + 1);
  $("hangarTierBracketTxt").textContent =
    `Equipped: ${eqDef.name} (Tier ${TIER_ROMAN[eqDef.tier]}) → Matches against ${formatTierRange(tMin, tMax)} • PvP Queue up to 2 min • Bot Mode instant (30% Silver).`;

  const mapSel = $("mapSelect");
  if (mapSel) mapSel.disabled = inQueue;

  renderNationAndTierFilters();

  const filtered = AIRCRAFT_LIST
    .filter((ac) => (selectedNation === "all" || ac.nation === selectedNation))
    .filter((ac) => (selectedTier === 0 || ac.tier === selectedTier))
    .sort((a, b) => a.tier - b.tier || a.price - b.price);

  $("rosterCountTxt").textContent = `${filtered.length} Aircraft`;

  if (filtered.length > 0 && !filtered.some((a) => a.id === inspectedPlaneId)) {
    inspectedPlaneId = filtered[0].id;
  }
  if (!AIRCRAFT[inspectedPlaneId]) inspectedPlaneId = equipped;

  const listEl = $("aircraftList");
  listEl.innerHTML = "";
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="muted" style="padding:16px; text-align:center;">No aircraft in this Nation / Tier filter.</div>`;
  } else {
    for (const ac of filtered) {
      const isOwned = unlocked.has(ac.id);
      const isEq = equipped === ac.id;
      const isSel = inspectedPlaneId === ac.id;
      const nat = getNationInfo(ac.nation);

      const card = document.createElement("div");
      card.className = "plane-card" + (isSel ? " selected" : "") + (isEq ? " equipped" : "");
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <span style="font-weight:900; font-size:0.84rem; color:#f8fafc;">${nat.flag} ${escapeHtml(ac.name)}</span>
          <div style="display:flex; gap:4px; align-items:center;">
            <span class="badge badge-slate">T-${TIER_ROMAN[ac.tier]}</span>
            <span class="badge ${isEq ? "badge-green" : isOwned ? "badge-blue" : "badge-amber"}">
              ${isEq ? "READY" : isOwned ? "OWNED" : `${ac.price} S`}
            </span>
          </div>
        </div>
        <div class="muted" style="font-size:0.66rem; margin-top:2px;">${escapeHtml(nat.label)} • ${escapeHtml(ac.era)} • ${escapeHtml(ac.role)}</div>
        <div class="muted" style="font-size:0.65rem; margin-top:3px; color:#cbd5e1;">
          Max ${Math.round(ac.maxSpeed * 3.6)} km/h • Stall ${Math.round(ac.stallSpeed * 3.6)} km/h • ${ac.maxHp} HP
        </div>
      `;
      card.onclick = () => {
        inspectedPlaneId = ac.id;
        renderHangar();
      };
      listEl.appendChild(card);
    }
  }

  const def = AIRCRAFT[inspectedPlaneId] || AIRCRAFT.sopwith_camel;
  const natDef = getNationInfo(def.nation);
  const isOwned = unlocked.has(def.id);
  const isEq = equipped === def.id;

  $("planeDetailName").textContent   = def.name.toUpperCase();
  $("planeDetailTier").textContent   = `TIER ${TIER_ROMAN[def.tier]}`;
  $("planeDetailNation").textContent = `${natDef.flag} ${natDef.label.toUpperCase()}`;
  $("planeDetailEra").textContent    = def.era;
  $("planeDetailRole").textContent   = `${def.role} • Weight: ${def.mass} kg • Gear: ${(def.groundPitch || 0) > 0.08 ? "Taildragger" : "Tricycle"}`;
  $("planeDetailWeapon").textContent = `${def.weaponName} (${def.ammo} rds)`;
  $("planeDetailPros").textContent   = def.pros;
  $("planeDetailCons").textContent   = def.cons;

  const actBtn = $("planeActionBtn");
  if (isEq) {
    actBtn.className = "btn btn-green";
    actBtn.textContent = "Selected for Sortie";
    actBtn.disabled = true;
    actBtn.onclick = null;
  } else if (isOwned) {
    actBtn.className = "btn btn-blue";
    actBtn.textContent = "Select Aircraft";
    actBtn.disabled = inQueue;
    actBtn.onclick = () => net.send({ type: "select_plane", aircraftId: def.id });
  } else {
    const canBuy = (myProfile.credits || 0) >= def.price;
    actBtn.className = canBuy ? "btn btn-amber" : "btn";
    actBtn.textContent = `Unlock (${def.price} Silver)`;
    actBtn.disabled = !canBuy || inQueue;
    actBtn.onclick = () => net.send({ type: "buy_plane", aircraftId: def.id });
  }

  const dps = Math.round(def.damage * def.fireRate);
  const stats = [
    { label: "Top Speed",         val: `${Math.round(def.maxSpeed * 3.6)} km/h`,     pct: clamp((def.maxSpeed / 145) * 100, 10, 100),      col: "#38bdf8" },
    { label: "Dive Max Speed",    val: `${Math.round(def.diveMaxSpeed * 3.6)} km/h`, pct: clamp((def.diveMaxSpeed / 205) * 100, 10, 100),  col: "#60a5fa" },
    { label: "Stall Forgiveness", val: `Stall ${Math.round(def.stallSpeed * 3.6)} km/h`, pct: clamp((1 - (def.stallSpeed - 18) / 36) * 100, 14, 100), col: "#4ade80" },
    { label: "Turn Agility",      val: `${def.pitchRate.toFixed(2)} rad/s`,          pct: clamp((def.pitchRate / 2.05) * 100, 15, 100),    col: "#a3e635" },
    { label: "Roll Rate",         val: `${def.rollRate.toFixed(2)} rad/s`,           pct: clamp((def.rollRate / 2.95) * 100, 15, 100),     col: "#facc15" },
    { label: "Weight & Inertia",  val: `${def.mass} kg`,                             pct: clamp((def.mass / 5800) * 100, 10, 100),         col: "#f97316" },
    { label: "Airframe Armor",    val: `${def.maxHp} HP`,                            pct: clamp((def.maxHp / 370) * 100, 15, 100),         col: "#fb7185" },
    { label: "Weapon Burst DPS",  val: `${dps} dmg/s`,                               pct: clamp((dps / 370) * 100, 15, 100),               col: "#ef4444" }
  ];

  const box = $("planeStatsBox");
  box.innerHTML = "";
  for (const st of stats) {
    const row = document.createElement("div");
    row.className = "stat-row";
    row.innerHTML = `
      <div class="stat-row-head">
        <span style="color:#cbd5e1;">${st.label}</span>
        <span class="mono" style="color:${st.col};">${st.val}</span>
      </div>
      <div class="stat-track"><div class="stat-fill" style="width:${Math.round(st.pct)}%; background:${st.col};"></div></div>
    `;
    box.appendChild(row);
  }
}

function updateQueueUI(msg) {
  inQueue = Boolean(msg.inQueue);
  $("queueBtn").classList.toggle("hidden", inQueue);
  $("botModeBtn").classList.toggle("hidden", inQueue);
  $("queueStatusBox").classList.toggle("hidden", !inQueue);
  if (inQueue) {
    const tMin = msg.tierMin || 1;
    const tMax = msg.tierMax || 2;
    $("queueTierTxt").textContent    = formatTierRange(tMin, tMax);
    $("queuePlayersTxt").textContent = `PILOTS: ${msg.playersFound || 1} / ${msg.maxPlayers || 10}`;
    $("queueTimerTxt").textContent   = `BOT FILL IN ${fmtMMSS(msg.remainingSec)}`;
  }
  renderHangar();
}

$("queueBtn").onclick = () => {
  SFX.unlock();
  net.send({ type: "queue_join", mapId: selectedMapId });
};
$("queueCancelBtn").onclick = () => net.send({ type: "queue_leave" });
$("botModeBtn").onclick = () => {
  SFX.unlock();
  net.send({ type: "start_bot_mode", mapId: selectedMapId });
};

function toggleAudioMute() {
  const m = SFX.toggleMute();
  $("hangarMuteBtn").textContent = m ? "Muted" : "SFX On";
  $("hudMuteBtn").textContent    = m ? "Muted" : "SFX";
}
$("hangarMuteBtn").onclick = toggleAudioMute;
$("hudMuteBtn").onclick    = toggleAudioMute;

function enterHangarView() {
  inMatch = false;
  latestFrame = null;
  firing = false;
  ejectHoldSec = 0;
  ejectSent = false;
  resetGVisuals();
  keys.w = keys.s = keys.a = keys.d = keys.c = keys.j = keys.space = false;
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch (e) {}
  }
  SFX.silenceEngine();
  world.resetMatch();
  clearEnemyMarkers();
  hideEl("gameCanvas");
  hideEl("flightHud");
  hideEl("matchEndOverlay");
  hideEl("ejectBox");
  hideEl("repairBox");
  showEl("hangarScreen");
  renderHangar();
}

$("leaveMatchBtn").onclick = () => net.send({ type: "leave_match" });
$("returnHangarBtn").onclick = () => enterHangarView();

// ==================== WEBSOCKET NETWORKING (/ha/ws) ====================
const net = createNetClient({
  onOpen: () => {
    $("connStatus").textContent = "Airfield server online. Sign in or enlist as a new pilot.";
  },
  onClose: () => {
    $("authSubmitBtn").disabled = true;
    SFX.silenceEngine();
    if (loggedIn) addToast("Lost connection to Heavy Air — reconnecting...", "#f87171");
  },
  onMessage: (msg) => {
    if (msg.type === "welcome") {
      $("authSubmitBtn").disabled = false;
      $("hangarOnline").textContent = `${msg.onlineCount || 1} ONLINE`;
      if (loggedIn && savedNick && savedPass) {
        net.send({ type: "login", name: savedNick, password: savedPass });
      }
    }
    else if (msg.type === "auth_error") {
      $("authError").textContent = msg.message || "Sign-in failed.";
      showEl("authError");
    }
    else if (msg.type === "auth_ok") {
      loggedIn = true;
      myId = msg.id;
      myName = msg.name;
      hideEl("loginScreen");
      if (!inMatch) showEl("hangarScreen");
      SFX.unlock();
    }
    else if (msg.type === "profile_sync") {
      myId = msg.id;
      myName = msg.name;
      myProfile = msg.profile;
      inQueue = Boolean(msg.inQueue);
      $("hangarOnline").textContent = `${msg.onlineCount || 1} ONLINE`;
      if (!inMatch) {
        if (!AIRCRAFT[inspectedPlaneId]) {
          inspectedPlaneId = myProfile.selectedPlane || "sopwith_camel";
        }
        const eqTier = (AIRCRAFT[myProfile.selectedPlane]?.tier) || 1;
        updateQueueUI({
          inQueue,
          playersFound: 1,
          maxPlayers: HA_CONFIG.teamSize * 2,
          remainingSec: HA_CONFIG.queueDurationSec,
          tierMin: Math.max(1, eqTier - 1),
          tierMax: Math.min(4, eqTier + 1)
        });
      }
    }
    else if (msg.type === "queue_status") {
      updateQueueUI(msg);
    }
    else if (msg.type === "match_start") {
      inQueue = false;
      inMatch = true;
      matchIsBotMode = Boolean(msg.isBotMode);
      currentMapId = msg.mapId || "kursk_fields";
      myId = msg.myId;
      myTeam = msg.team;
      myAircraftId = msg.aircraftId || "sopwith_camel";
      wasAlive = true;
      cockpitView = false;
      firing = false;
      latestFrame = null;

      const mapDef = getMapDef(currentMapId);
      world.setMap(mapDef.id);
      world.resetMatch();
      clearEnemyMarkers();
      resetAimToRunway(myTeam);

      hideEl("hangarScreen");
      hideEl("matchEndOverlay");
      hideEl("ejectBox");
      hideEl("repairBox");
      showEl("gameCanvas");
      showEl("flightHud");

      const badge = $("myTeamBadge");
      badge.textContent = myTeam === "blue" ? "BLUE" : "RED";
      badge.className = myTeam === "blue" ? "badge badge-blue" : "badge badge-red";

      const modeEl = $("matchModeBadge");
      const tierStr = formatTierRange(msg.tierMin || 1, msg.tierMax || 2);
      modeEl.textContent = matchIsBotMode ? `BOTS 30% • ${tierStr}` : `PVP • ${tierStr}`;
      modeEl.className = matchIsBotMode ? "badge badge-amber" : "badge badge-slate";

      const radarTxt = $("radarMapTxt");
      if (radarTxt) radarTxt.textContent = `${mapDef.name.toUpperCase()} • RADAR`;
      if (radarCanvas && mapDef.radarBg) {
        radarCanvas.style.background = `radial-gradient(circle, ${mapDef.radarBg}, #060b12)`;
      }

      const def = AIRCRAFT[myAircraftId] || AIRCRAFT.sopwith_camel;
      $("hudStallRefTxt").textContent = `${Math.round(def.stallSpeed * 3.6)} km/h`;
      const waterWarn = mapDef.waterLevel !== null && mapDef.waterLevel !== undefined ? " Watch out for water!" : "";
      addToast(
        `${mapDef.name} (${def.name}) — Hold W for throttle, press G for gear.${waterWarn}`,
        "#38bdf8"
      );
    }
    else if (msg.type === "match_frame") {
      if (!inMatch) return;
      latestFrame = msg;
      world.syncFrame(msg);
      updateMatchHud(msg);
    }
    else if (msg.type === "plane_destroyed") {
      if (msg.isEject) {
        world.spawnParachute(msg.x, msg.y + 3, msg.z);
      } else if (msg.isWater) {
        world.spawnWaterSplash(msg.x, msg.y, msg.z);
      } else {
        world.spawnExplosion(msg.x, msg.y, msg.z);
      }
      const borderCol = msg.victimTeam === "blue" ? "#60a5fa" : "#f87171";
      const line = msg.killerName
        ? `${msg.killerName} shot down ${msg.victimName}`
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
  }
});
net.connect();

// ==================== IN-FLIGHT HUD, FIRES, G-FORCE, PART SCHEMATIC & RADAR ====================
function clearEnemyMarkers() {
  const layer = $("enemyMarkersLayer");
  if (layer) layer.innerHTML = "";
  markerPool.clear();
}

function showMatchEndModal(msg) {
  inMatch = false;
  firing = false;
  ejectHoldSec = 0;
  ejectSent = false;
  resetGVisuals();
  SFX.silenceEngine();
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch (e) {}
  }

  const won = msg.winner === myTeam;
  const draw = msg.winner === "draw";
  $("endWinnerTxt").textContent = draw ? "DRAW" : won ? "VICTORY!" : "DEFEAT";
  $("endWinnerTxt").style.color = draw ? "#facc15" : won ? "#4ade80" : "#f87171";
  $("endReasonTxt").textContent = msg.reason || "Battle concluded.";
  $("endRewardTxt").textContent = `+${msg.reward || 0} SILVER EARNED${msg.isBotMode ? " (SOLO BOT MODE — 30%)" : ""}`;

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
      <td class="mono" style="color:#f87171;">${row.deaths}</td>
    `;
    body.appendChild(tr);
  }

  showEl("matchEndOverlay");
}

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

function updateMatchHud(frame) {
  $("matchTimerTxt").textContent = fmtMMSS(frame.remSec);

  const bt = frame.tickets?.blue ?? 0;
  const rt = frame.tickets?.red ?? 0;
  $("blueTicketsTxt").textContent = String(bt);
  $("redTicketsTxt").textContent  = String(rt);
  $("blueTicketsBar").style.width = `${Math.round((bt / HA_CONFIG.teamTickets) * 100)}%`;
  $("redTicketsBar").style.width  = `${Math.round((rt / HA_CONFIG.teamTickets) * 100)}%`;

  const me = (frame.planes || []).find((p) => p.id === myId);
  if (!me) return;

  if (!wasAlive && me.alive) {
    resetAimToRunway(me.team);
  }
  wasAlive = Boolean(me.alive);

  $("myScoreTxt").textContent = `K:${me.k} D:${me.d}`;

  const def = AIRCRAFT[me.ac] || AIRCRAFT.sopwith_camel;
  const spdMs = Math.hypot(me.vx, me.vy, me.vz);
  const spdKmh = Math.round(spdMs * 3.6);
  const thrPct = Math.round((me.thr || 0) * 100);
  const hpPct = Math.max(0, Math.round((me.hp / Math.max(1, me.mhp)) * 100));
  const agl = Math.max(0, Math.round(me.y - sampleSurfaceHeight(me.x, me.z, currentMapId)));

  // Localized Onboard Fire Alert Banner (fm bitmask: 1=wingL, 2=wingR, 4=tail, 8=engine)
  const fm = me.alive ? (me.fm || 0) : 0;
  const fireEl = $("fireWarning");
  if (fireEl) {
    if (fm > 0) {
      const zones = [];
      if (fm & 8) zones.push("ENGINE");
      if (fm & 1) zones.push("L-WING");
      if (fm & 2) zones.push("R-WING");
      if (fm & 4) zones.push("TAIL");
      const actionTip = (fm & 8) ? "CUT THROTTLE (S) & DIVE" : "DIVE FAST OR EJECT [J]";
      fireEl.textContent = `🔥 FIRE: ${zones.join(" + ")} — ${actionTip} 🔥`;
      fireEl.classList.remove("hidden");
    } else {
      fireEl.classList.add("hidden");
    }
  }

  // G-Force Telemetry & Targets for Smooth 60 FPS Blackout/Redout Blending
  const gVal = Number.isFinite(me.gf) ? me.gf : 1.0;
  targetGBlack = me.alive ? clamp(me.gbk || 0, 0, 1) : 0;
  targetGRed   = me.alive ? clamp(me.grd || 0, 0, 1) : 0;
  currentGlocSec = me.alive ? Math.max(0, me.gloc || 0) : 0;

  const gEl = $("hudGTxt");
  if (gEl) {
    gEl.textContent = `${gVal >= 0 ? "+" : ""}${gVal.toFixed(1)} G`;
    gEl.style.color =
      currentGlocSec > 0 || gVal >= 6.0 || gVal <= -1.8 ? "#ef4444" :
      gVal >= 4.2 || gVal <= -1.0 ? "#facc15" : "#f8fafc";
  }

  // G-LOC & Negative-G Redout Banners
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

  $("hudThrTxt").textContent = `${thrPct}%`;
  $("hudThrBar").style.width = `${thrPct}%`;
  $("hudSpdTxt").textContent = `${spdKmh} km/h`;
  $("hudSpdTxt").style.color = (!me.onG && spdMs < def.stallSpeed * 1.08) ? "#f87171" : "#f8fafc";
  $("hudAltTxt").textContent = `${Math.round(me.y)} m`;
  $("hudAmmoTxt").textContent = `${me.ammo} / ${me.mammo}`;

  const gearEl = $("hudGearTxt");
  if (gearEl) {
    if (me.gb) { gearEl.textContent = "BROKEN"; gearEl.style.color = "#ef4444"; }
    else if (!me.gr) { gearEl.textContent = "FIXED"; gearEl.style.color = "#94a3b8"; }
    else if (me.gd) { gearEl.textContent = "DOWN"; gearEl.style.color = "#4ade80"; }
    else { gearEl.textContent = "UP"; gearEl.style.color = "#38bdf8"; }
  }

  $("hudHpTxt").textContent = `${hpPct}%`;
  $("hudHpBar").style.width = `${hpPct}%`;
  $("hudHpBar").style.background = hpPct > 60 ? "#4ade80" : hpPct > 30 ? "#facc15" : "#ef4444";

  updatePartSchematic(me, hpPct);

  // Flight / Fire / Landing / Repair Status Badge
  const repTimer = me.rep || 0;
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
  } else if ((me.stl || 0) > 0.26) {
    lsEl.textContent = "STALLING!";
    lsEl.className = "badge badge-red";
  } else {
    lsEl.textContent = "AIRBORNE";
    lsEl.className = "badge badge-blue";
  }

  // 10-Second Stopped Runway Repair Progress Bar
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

  // Warnings & Respawn Banner
  $("stallWarning").classList.toggle("hidden", !me.alive || (me.stl || 0) < 0.26);
  $("pullUpWarning").classList.toggle("hidden", !me.alive || me.onG || agl > 55 || me.vy > -12);

  const respEl = $("respawnBanner");
  respEl.classList.toggle("hidden", Boolean(me.alive));
  if (!me.alive) {
    respEl.textContent = me.resp > 0
      ? `AIRCRAFT LOST — RESPAWNING ON RUNWAY IN ${me.resp}s`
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

function updateDualReticlesAndMarkers() {
  const aimEl  = $("aimCircle");
  const noseEl = $("noseReticle");
  const hitEl  = $("hitMarker");
  const myState = world.getPlaneRenderState(myId);

  if (!myState || !myState.data.alive) {
    aimEl.classList.add("hidden");
    noseEl.classList.add("hidden");
    hitEl.style.opacity = "0";
    return;
  }

  const aimVec = getVecFromAngles(aimYaw, aimPitch);
  const aimScr = world.projectToScreen(
    myState.x + aimVec.x * 320,
    myState.y + aimVec.y * 320,
    myState.z + aimVec.z * 320
  );
  if (aimScr.visible && !keys.c) {
    aimEl.classList.remove("hidden");
    aimEl.style.left = `${aimScr.x}px`;
    aimEl.style.top  = `${aimScr.y}px`;
  } else {
    aimEl.classList.add("hidden");
  }

  const noseScr = world.projectToScreen(
    myState.x + myState.fwdX * 320,
    myState.y + myState.fwdY * 320,
    myState.z + myState.fwdZ * 320
  );
  if (noseScr.visible) {
    noseEl.classList.remove("hidden");
    noseEl.style.left = `${noseScr.x}px`;
    noseEl.style.top  = `${noseScr.y}px`;
    hitEl.style.left  = `${noseScr.x}px`;
    hitEl.style.top   = `${noseScr.y}px`;
  } else {
    noseEl.classList.add("hidden");
  }
  hitEl.style.opacity = hitMarkerTimer > 0 ? "1" : "0";

  const layer = $("enemyMarkersLayer");
  const seen = new Set();
  for (const p of (latestFrame?.planes || [])) {
    if (p.id === myId || !p.alive) continue;
    const st = world.getPlaneRenderState(p.id);
    if (!st) continue;

    const scr = world.projectToScreen(st.x, st.y + 3.2, st.z);
    if (!scr.visible || scr.dist > 2600 || scr.x < -30 || scr.x > window.innerWidth + 30 || scr.y < -30 || scr.y > window.innerHeight + 30) {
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
    const isAlly = p.team === myTeam;
    el.style.color = isAlly ? "#60a5fa" : "#f87171";
    el.style.left  = `${scr.x}px`;
    el.style.top   = `${scr.y}px`;
    const distTxt = scr.dist >= 1000 ? `${(scr.dist / 1000).toFixed(1)}km` : `${Math.round(scr.dist)}m`;
    const acDef = AIRCRAFT[p.ac];
    const acShort = acDef ? `${acDef.name} [T${TIER_ROMAN[acDef.tier]}]` : p.ac;
    const fireTag = (p.fm || 0) > 0 ? " 🔥" : "";
    el.innerHTML = `${escapeHtml(p.name)}${fireTag}<br><span style="opacity:0.85;">${escapeHtml(acShort)} • ${distTxt}</span><div class="box"></div>`;
  }

  for (const [id, el] of Array.from(markerPool.entries())) {
    if (!seen.has(id)) {
      el.remove();
      markerPool.delete(id);
    }
  }
}

function drawAirRadar() {
  const size = radarCanvas.width || 158;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rad = cx - 5;
  const range = 2600;
  const ctx = radarCtx;

  ctx.clearRect(0, 0, size, size);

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

  const toRadar = (wx, wz) => {
    const dx = wx - mySt.x;
    const dz = wz - mySt.z;
    const fwd   = dx * sinH + dz * cosH;
    const right = -(dx * cosH - dz * sinH);
    const rx = (right / range) * rad;
    const ry = (-fwd / range) * rad;
    const m = Math.hypot(rx, ry);
    if (m > rad - 4) {
      return { x: cx + (rx / m) * (rad - 4), y: cy + (ry / m) * (rad - 4) };
    }
    return { x: cx + rx, y: cy + ry };
  };

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const p1 = toRadar(rw.x, rw.z - rw.length * 0.5);
    const p2 = toRadar(rw.x, rw.z + rw.length * 0.5);
    ctx.strokeStyle = key === "blue" ? "#60a5fa" : "#f87171";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }

  for (const p of (latestFrame?.planes || [])) {
    if (p.id === myId || !p.alive) continue;
    const pt = toRadar(p.x, p.z);
    ctx.fillStyle = p.team === myTeam ? "#60a5fa" : "#ef4444";
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 3.0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = "#4ade80";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 5);
  ctx.lineTo(cx + 3.8, cy + 3.8);
  ctx.lineTo(cx - 3.8, cy + 3.8);
  ctx.closePath();
  ctx.fill();
}

// ==================== INPUT CONTROLS (MOUSE-AIM, A/D ROLL, W/S THROTTLE, G GEAR, HOLD J EJECT) ====================
window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.w = keys.s = keys.a = keys.d = keys.c = keys.j = keys.space = false;
  firing = false;
  isRightDragging = false;
  ejectHoldSec = 0;
  ejectSent = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inMatch) return;
  SFX.unlock();

  if (e.button === 2) {
    isRightDragging = true;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    return;
  }

  if (e.button === 0) {
    if (document.pointerLockElement !== canvas) {
      try { canvas.requestPointerLock?.(); } catch (err) {}
    }
    firing = true;
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) firing = false;
  if (e.button === 2) isRightDragging = false;
});

window.addEventListener("mousemove", (e) => {
  if (!inMatch) return;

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
  if (!inMatch || currentGlocSec > 0) return;
  throttleCmd = clamp(throttleCmd - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });

window.addEventListener("keydown", (e) => {
  if (!inMatch) return;
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;

  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.w = true;
  else if (k === "s" || k === "arrowdown") keys.s = true;
  else if (k === "a" || k === "arrowleft") keys.a = true;
  else if (k === "d" || k === "arrowright") keys.d = true;
  else if (k === "j") keys.j = true;
  else if (k === "g" && !e.repeat) {
    net.send({ type: "toggle_gear" });
  }
  else if (k === " ") { keys.space = true; e.preventDefault(); }
  else if (k === "c") {
    if (!keys.c) {
      freeYaw = aimYaw;
      freePitch = aimPitch;
    }
    keys.c = true;
  }
  else if (k === "v" && !e.repeat) {
    cockpitView = !cockpitView;
    addToast(cockpitView ? "Cockpit View" : "3rd-Person Chase View", "#38bdf8");
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.w = false;
  else if (k === "s" || k === "arrowdown") keys.s = false;
  else if (k === "a" || k === "arrowleft") keys.a = false;
  else if (k === "d" || k === "arrowright") keys.d = false;
  else if (k === "j") { keys.j = false; ejectHoldSec = 0; ejectSent = false; }
  else if (k === "c") keys.c = false;
  else if (k === " ") keys.space = false;
});

// Send Authoritative Flight Control Inputs at 20 Hz
setInterval(() => {
  if (!inMatch) return;
  const aim = getVecFromAngles(aimYaw, aimPitch);
  const rollInput = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);

  net.send({
    type: "flight_input",
    aimX: Math.round(aim.x * 1000) / 1000,
    aimY: Math.round(aim.y * 1000) / 1000,
    aimZ: Math.round(aim.z * 1000) / 1000,
    rollInput,
    throttle: Math.round(throttleCmd * 100) / 100,
    firing: Boolean(firing || keys.space),
    freeLook: Boolean(keys.c)
  });
}, 50);

// ==================== MAIN 60 FPS RENDER, G-OVERLAYS, EJECT HOLD & ENGINE AUDIO LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (!loggedIn) return;

  if (!inMatch) {
    previewYaw += dt * 0.55;
    world.renderHangarPreview($("hangarPreviewCanvas"), inspectedPlaneId, previewYaw);
    return;
  }

  // Smooth W/S Engine Throttle Adjustment (frozen while unconscious in G-LOC)
  if (currentGlocSec <= 0) {
    if (keys.w) throttleCmd = clamp(throttleCmd + 0.58 * dt, 0, 1);
    if (keys.s) throttleCmd = clamp(throttleCmd - 0.65 * dt, 0, 1);
  }

  if (hitMarkerTimer > 0) hitMarkerTimer = Math.max(0, hitMarkerTimer - dt);

  const aimVec = getVecFromAngles(aimYaw, aimPitch);
  const freeVec = keys.c ? getVecFromAngles(freeYaw, freePitch) : null;

  world.render(dt, myId, aimVec, {
    cockpit: cockpitView,
    freeLookDir: freeVec
  });

  updateDualReticlesAndMarkers();
  updateGForceOverlays(dt);

  const mySt = world.getPlaneRenderState(myId);
  const ejectBox = $("ejectBox");

  if (mySt && mySt.data.alive) {
    const p = mySt.data;
    const def = AIRCRAFT[p.ac] || AIRCRAFT.sopwith_camel;
    const spd = Math.hypot(p.vx, p.vy, p.vz);
    const engineHp = Array.isArray(p.pt) ? p.pt[3] : 100;

    // Live Piston Engine Audio (cuts to dead-engine airflow if engine module is destroyed)
    const effThr = engineHp <= 0 ? 0 : (p.thr || 0) * (0.35 + 0.65 * (engineHp / 100));
    SFX.updateEngine(true, effThr, spd / def.maxSpeed, p.stl || 0, def.mass >= 4000);

    // Own Gunfire SFX (blocked while unconscious in G-LOC)
    if ((firing || keys.space) && !p.onG && p.ammo > 0 && currentGlocSec <= 0) {
      const gapMs = 1000 / Math.max(2, def.fireRate);
      if (nowMs - lastFireSfxAt >= gapMs) {
        lastFireSfxAt = nowMs;
        SFX.play(def.damage >= 28 ? "cannon" : "mg", 0.85);
      }
    }

    // Hold [J] for 2.0s Emergency Eject
    if (keys.j && !ejectSent) {
      ejectHoldSec += dt;
      const rem = Math.max(0, HA_CONFIG.ejectHoldSec - ejectHoldSec);
      const pct = clamp((ejectHoldSec / HA_CONFIG.ejectHoldSec) * 100, 0, 100);
      ejectBox.classList.remove("hidden");
      $("ejectSecTxt").textContent = `HOLD [J] TO EJECT: ${rem.toFixed(1)}s`;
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
  }

  if (nowMs - lastRadarMs >= 100) {
    lastRadarMs = nowMs;
    drawAirRadar();
  }
}

requestAnimationFrame(animate);
