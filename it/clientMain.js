// =========================================================================
// it/clientMain.js — IRON TIDES Client Controller (ES Module)
// Visual 3D Inventory + Drag-and-Drop Hardpoints + Visual Armory Shop
// Tier ±1 Matchmaking • WoWS Naval Helm • Submarines • Air Wings & Radar
// =========================================================================

import {
  IT_CONFIG,
  SLOT_LABELS,
  SLOT_COLORS,
  HULLS,
  ENGINES,
  ARMORS,
  WEAPONS,
  AIRCRAFT,
  NAVAL_MAPS,
  canEquipInSlot,
  computeShipStats
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createNavalWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const radarCanvas = document.getElementById("radarCanvas");
const radarCtx = radarCanvas.getContext("2d");

const world = createNavalWorld3D(canvas);

function $(id) { return document.getElementById(id); }
function showEl(id) { const el = $(id); if (el) el.classList.remove("hidden"); }
function hideEl(id) { const el = $(id); if (el) el.classList.add("hidden"); }

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function addToast(text, color = "#38bdf8") {
  const feed = $("toastFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "toast-item";
  el.style.borderLeftColor = color;
  el.style.color = color;
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 5) feed.firstChild.remove();
  setTimeout(() => el.remove(), 4500);
}

function addKillFeed(text, teamColor = "#38bdf8") {
  const kf = $("killFeed");
  if (!kf) return;
  const el = document.createElement("div");
  el.className = "kf-item";
  el.style.borderRightColor = teamColor;
  el.textContent = text;
  kf.appendChild(el);
  while (kf.children.length > 6) kf.firstChild.remove();
  setTimeout(() => el.remove(), 7000);
}

// ==================== CLIENT STATE ====================
let authMode = "login";
let joined = false;
let savedNick = "", savedPass = "";

let profile = null;
let dockArea = "fleet";         // "fleet" | "refit" | "shop"
let refitTab = "weapons";       // "hulls" | "engines" | "armors" | "weapons" | "air"
let shopCategory = "all";       // "all" | "hulls" | "engines" | "armors" | "weapons" | "air"
let draftShip = null;
let refitDirty = false;
let draggedPart = null;         // { kind: "hull"|"engine"|"armor"|"weapon"|"air", id: string, slotType?: string }

let inBattle = false;
let matchEnded = false;
let myParticipantId = null;
let myTeam = "blue";
let myShipName = "Warship";
let myShipTier = 1;
let myIsSub = false;
let battleMode = "domination";
let battleMapId = "pacific_atoll";
let latestFrame = null;

// Tactical Helm & Weapons State
let desiredThrottle = 0;
let desiredDepth = 0;
let rudderLeft = false;
let rudderRight = false;
let activeWeaponGroup = "gun";
let activeWingIndex = -1;
let lockTargetId = null;
let aimX = 0, aimZ = 0;
let lastMouseX = window.innerWidth * 0.5;
let lastMouseY = window.innerHeight * 0.5;
let isOrbitDragging = false;
let orbitLastX = 0, orbitLastY = 0;

let hitmarkerTimer = null;
let lastFrameMs = performance.now();
let lastRadarMs = 0;
let lastSectorSig = "";
let lastWpnDockSig = "";

try { $("nickInput").value = localStorage.getItem("it_nick") || ""; } catch (e) {}

// ==================== AUTH SCREEN ====================
function setAuthMode(m) {
  authMode = m === "register" ? "register" : "login";
  $("tabLoginBtn").className = authMode === "login" ? "btn btn-cyan" : "btn";
  $("tabRegBtn").className   = authMode === "register" ? "btn btn-cyan" : "btn";
  $("authSubmitBtn").textContent = authMode === "login" ? "Enter Naval Drydock" : "Commission New Captain";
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
    $("authError").textContent = "Captain callsign must be at least 3 characters.";
    showEl("authError");
    return;
  }
  if (password.length < 4) {
    $("authError").textContent = "Access code must be at least 4 characters.";
    showEl("authError");
    return;
  }
  savedNick = name;
  savedPass = password;
  try { localStorage.setItem("it_nick", name); } catch (e) {}
  hideEl("authError");
  net.send({ type: authMode, name, password });
}
$("authSubmitBtn").onclick = submitAuth;
$("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
$("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== NETWORK CLIENT ====================
const net = createNetClient({
  onOpen: () => {
    $("connStatus").textContent = "Fleet Command online. Sign in to enter your Drydock.";
  },
  onClose: () => {
    $("authSubmitBtn").disabled = true;
    if (joined) addToast("Connection lost — reconnecting to Fleet Command...", "#fb7185");
  },
  onMessage: (msg) => {
    if (msg.type === "welcome") {
      $("authSubmitBtn").disabled = false;
      if (joined && savedNick && savedPass) {
        net.send({ type: "login", name: savedNick, password: savedPass });
      }
    }
    else if (msg.type === "auth_error") {
      $("authError").textContent = msg.message || "Authentication failed.";
      showEl("authError");
    }
    else if (msg.type === "auth_ok") {
      joined = true;
      hideEl("loginScreen");
      enterDrydockScreen("fleet");
    }
    else if (msg.type === "profile_sync") {
      profile = msg;
      const sel = getSelectedShip();
      if (!refitDirty || !draftShip || (sel && draftShip.id !== sel.id) || dockArea !== "refit") {
        draftShip = sel ? JSON.parse(JSON.stringify(sel)) : null;
        refitDirty = false;
      }
      if (!inBattle) {
        world.setDrydockShip(dockArea === "refit" ? draftShip : sel);
        renderDrydockAll();
      }
    }
    else if (msg.type === "queue_status") {
      $("queueTitle").textContent = msg.mode === "tdm"
        ? "SEARCHING 5v5 FLEET DEATHMATCH"
        : "SEARCHING 5v5 TERRITORY + MAIN BASE";
      $("queueTierTxt").textContent = `TIER ${msg.tier} • MATCHING TIER ${msg.minTier}–${msg.maxTier}`;
      $("queueTimerTxt").textContent = formatMMSS(msg.remainingSec);
      $("queueCountTxt").textContent = `Captains Found: ${msg.playersInQueue} / ${msg.needed}`;
      showEl("queueOverlay");
    }
    else if (msg.type === "queue_left") {
      hideEl("queueOverlay");
    }
    else if (msg.type === "match_start") {
      inBattle = true;
      matchEnded = false;
      myParticipantId = msg.myId;
      myTeam = msg.myTeam || "blue";
      myShipName = msg.myShipName || "Warship";
      myShipTier = msg.myShipTier || 1;
      myIsSub = Boolean(msg.myIsSub);
      battleMode = msg.mode || "domination";
      battleMapId = msg.mapId || "pacific_atoll";
      latestFrame = null;

      desiredThrottle = 0;
      desiredDepth = 0;
      rudderLeft = false;
      rudderRight = false;
      lockTargetId = null;
      activeWeaponGroup = myIsSub ? "torp" : "gun";
      activeWingIndex = -1;
      lastSectorSig = "";
      lastWpnDockSig = "";
      $("killFeed").innerHTML = "";

      hideEl("drydockHud");
      hideEl("queueOverlay");
      hideEl("matchEndOverlay");
      hideEl("spectateBar");
      showEl("gameCanvas");
      showEl("battleHud");

      $("hudShipName").textContent = `${myShipName} (T${myShipTier})`;
      $("subDepthBox").classList.toggle("hidden", !myIsSub);
      $("matchModeTxt").textContent = battleMode === "tdm"
        ? `DEATHMATCH • T${msg.avgTier} • ${msg.mapName}`
        : `TERRITORY • T${msg.avgTier} • ${msg.mapName}`;

      world.loadTheater(battleMapId, typeof msg.initialYaw === "number" ? msg.initialYaw : 0);
      world.setMode("battle");
      SFX.unlock();
      SFX.play("bell");
      addToast(`Sailing into ${msg.mapName} (${myTeam.toUpperCase()} FLEET — Tier ${msg.avgTier})!`, myTeam === "blue" ? "#38bdf8" : "#fb7185");
    }
    else if (msg.type === "match_frame") {
      if (!inBattle) return;
      latestFrame = msg;
      if (msg.myAlive && msg.myGroups) {
        if (activeWeaponGroup === "gun" && msg.myGroups.gun.count === 0) {
          if (msg.myGroups.air.length > 0) activeWeaponGroup = "air";
          else if (msg.myGroups.torp.count > 0) activeWeaponGroup = "torp";
          else if (msg.myGroups.missile.count > 0) activeWeaponGroup = "missile";
        }
      }
      world.syncBattleFrame(msg, myParticipantId);
      updateBattleHud(msg);
    }
    else if (msg.type === "weapon_fx") {
      if (!inBattle || !Array.isArray(msg.items)) return;
      const it = msg.items[0];
      if (!it) return;
      if (msg.shooterId === myParticipantId) SFX.play(it.kind, 0.78);
      else SFX.play3D(it.kind, it.x, 4, it.z, 0.72);
    }
    else if (msg.type === "aa_fx") {
      if (!inBattle || !Array.isArray(msg.items)) return;
      world.spawnAaFx(msg.items);
      const it = msg.items[0];
      if (it) SFX.play3D(it.kind || "aa_ciws", it.ox, it.oy || 5, it.oz, 0.45);
    }
    else if (msg.type === "impact_fx") {
      if (!inBattle) return;
      world.spawnImpact(msg.x, msg.y, msg.z, msg.color, msg.scale, Boolean(msg.water));
      SFX.play3D(msg.water ? "splash" : "explosion", msg.x, msg.y || 1, msg.z, 0.65);
    }
    else if (msg.type === "sonar_fx") {
      if (!inBattle) return;
      world.spawnSonarPing(msg.x, msg.z, msg.team);
      SFX.play3D("sonar", msg.x, 0, msg.z, 0.90);
    }
    else if (msg.type === "ship_sunk") {
      if (!inBattle) return;
      world.spawnShipSunk(msg.x, msg.z, msg.victimTeam);
      SFX.play3D("ship_sunk", msg.x, 2, msg.z, 1.0);
      const col = msg.attackerTeam === "blue" ? "#38bdf8" : msg.attackerTeam === "red" ? "#fb7185" : "#facc15";
      addKillFeed(`${msg.attackerName} sunk ${msg.victimShip} (${msg.victimName})`, col);
    }
    else if (msg.type === "hit_confirm") {
      if (!inBattle) return;
      flashHitmarker(Boolean(msg.killed), Boolean(msg.asw));
      SFX.play(msg.killed ? "kill" : "hit", 0.78);
    }
    else if (msg.type === "you_sunk") {
      if (!inBattle || matchEnded) return;
      rudderLeft = false;
      rudderRight = false;
      lockTargetId = null;
      addToast(`Your vessel was sunk by ${msg.attackerName || "Enemy Fire"}! Spectating fleet...`, "#fb7185");
      showEl("spectateBar");
    }
    else if (msg.type === "match_end") {
      if (!inBattle) return;
      matchEnded = true;
      rudderLeft = false;
      rudderRight = false;
      hideEl("spectateBar");
      renderMatchEndModal(msg);
      SFX.play(msg.won ? "victory" : "defeat", 0.9);
    }
    else if (msg.type === "drydock_enter") {
      inBattle = false;
      matchEnded = false;
      latestFrame = null;
      enterDrydockScreen("fleet");
    }
    else if (msg.type === "sfx") {
      SFX.play(msg.k);
    }
    else if (msg.type === "toast") {
      addToast(msg.text, msg.color || "#38bdf8");
    }
  }
});
net.connect();

// ==================== DRYDOCK NAVIGATION & FLEET DOCK ====================
function getSelectedShip() {
  if (!profile || !Array.isArray(profile.ships) || profile.ships.length === 0) return null;
  return profile.ships.find((s) => s.id === profile.selectedShipId) || profile.ships[0];
}

function enterDrydockScreen(area = "fleet") {
  inBattle = false;
  hideEl("battleHud");
  hideEl("queueOverlay");
  hideEl("matchEndOverlay");
  showEl("gameCanvas");
  showEl("drydockHud");

  world.setMode("drydock");
  const sel = getSelectedShip();
  if (sel) world.setDrydockShip(sel);
  setDockArea(area);
}

function setDockArea(area) {
  if (inBattle) return;
  const prev = dockArea;
  dockArea = (area === "refit" || area === "shop") ? area : "fleet";

  if (prev === "refit" && dockArea !== "refit" && refitDirty) {
    const sel = getSelectedShip();
    draftShip = sel ? JSON.parse(JSON.stringify(sel)) : null;
    refitDirty = false;
  }

  $("navFleetBtn").className = dockArea === "fleet" ? "btn btn-cyan" : "btn";
  $("navRefitBtn").className = dockArea === "refit" ? "btn btn-cyan" : "btn";
  $("navShopBtn").className  = dockArea === "shop"  ? "btn btn-cyan" : "btn";

  $("dockFleetArea").classList.toggle("hidden", dockArea !== "fleet");
  $("dockRefitArea").classList.toggle("hidden", dockArea !== "refit");
  $("dockShopArea").classList.toggle("hidden", dockArea !== "shop");

  const sel = getSelectedShip();
  if (dockArea === "refit") {
    if (!draftShip || (sel && draftShip.id !== sel.id)) {
      draftShip = sel ? JSON.parse(JSON.stringify(sel)) : null;
    }
    world.setDrydockShip(draftShip);
  } else {
    world.setDrydockShip(sel);
  }

  renderDrydockAll();
}

$("navFleetBtn").onclick = () => setDockArea("fleet");
$("navRefitBtn").onclick = () => setDockArea("refit");
$("navShopBtn").onclick  = () => setDockArea("shop");

function renderDrydockAll() {
  if (!profile) return;
  const st = profile.stats || {};
  $("captainMetaTxt").textContent = `${profile.name} • ${st.wins || 0}W / ${st.matches || 0}M • ${st.kills || 0} Sunk`;
  $("creditsTxt").textContent = `${profile.credits || 0} CR`;
  const on = profile.onlineCount || 1;
  $("onlineTxt").textContent = `${on} Captain${on === 1 ? "" : "s"} Online`;

  renderFleetArea();
  renderRefitArea();
  renderShopArea();
}

function renderFleetArea() {
  if (!profile) return;
  const ships = profile.ships || [];
  const sel = getSelectedShip();
  const cardsEl = $("fleetCards");
  cardsEl.innerHTML = "";

  for (const sh of ships) {
    const st = computeShipStats(sh);
    const isSel = sel && sh.id === sel.id;
    const thumbUrl = world.renderPartThumbnail("hulls", sh.hullId);

    const card = document.createElement("div");
    card.className = "ship-card" + (isSel ? " selected" : "") + (!st.valid ? " invalid" : "");
    card.innerHTML = `
      <img class="ship-thumb-mini" src="${thumbUrl}" alt="${escapeHtml(st.hull.shipClass)}" />
      <div style="flex:1; min-width:0;">
        <div class="ship-card-head">
          <span class="ship-card-name">${escapeHtml(sh.name)}</span>
          <span class="badge ${st.valid ? "badge-tier" : "badge-err"}">${st.valid ? `TIER ${st.tier}` : "REFIT"}</span>
        </div>
        <div class="muted" style="font-size:0.67rem; margin-bottom:4px;">
          ${escapeHtml(st.hull.shipClass)} • ${escapeHtml(st.engine.name)}
        </div>
        <div style="display:flex; justify-content:space-between; font-size:0.68rem; font-weight:800;">
          <span style="color:#4ade80;">HP ${st.maxHp}</span>
          <span style="color:#38bdf8;">${st.maxSpeed}kt</span>
          <span style="color:#facc15;">AA ${st.aaScore}</span>
          <span>${st.weight}/${st.maxWeight}t</span>
        </div>
      </div>
    `;
    card.onclick = () => {
      if (sh.id !== profile.selectedShipId) {
        refitDirty = false;
        net.send({ type: "select_ship", shipId: sh.id });
      }
    };
    cardsEl.appendChild(card);
  }

  if (!sel) return;
  const st = computeShipStats(sel);
  const minT = Math.max(1, st.tier - IT_CONFIG.tierSpread);
  const maxT = Math.min(10, st.tier + IT_CONFIG.tierSpread);

  $("fleetSelTierPill").textContent = `SELECTED: TIER ${st.tier} (MATCHES T${minT}–T${maxT})`;
  $("deployQueueBtn").disabled = !st.valid;

  $("fiShipName").textContent  = sel.name;
  $("fiTierBadge").textContent = `TIER ${st.tier}`;
  $("fiShipClass").textContent = `${st.hull.shipClass} • Matchmaking Tier ${minT}–${maxT}`;
  $("fiHull").textContent      = st.hull.name;
  $("fiEngine").textContent    = st.engine.name;
  $("fiArmor").textContent     = st.armor.name;
  $("fiHp").textContent        = String(st.maxHp);
  $("fiDmgRed").textContent    = `${Math.round(st.dmgRed * 100)}%`;
  $("fiSpeed").textContent     = `${st.maxSpeed} kt / ${st.turnRate}`;
  $("fiWeight").textContent    = `${st.weight} / ${st.maxWeight} t`;
  $("fiWeight").style.color    = st.weight > st.maxWeight ? "#fb7185" : "#f8fafc";
  $("fiPower").textContent     = `${st.powerUse} / ${st.powerOut} MW`;
  $("fiPower").style.color     = st.powerUse > st.powerOut ? "#fb7185" : "#f8fafc";
  $("fiAa").textContent        = `${st.aaScore} DPS`;

  if (st.equipped.length === 0) {
    $("fiSlotsBox").innerHTML = `<span style="color:#fb7185;">No weapons or air wings fitted.</span>`;
  } else {
    $("fiSlotsBox").innerHTML =
      `<div style="color:#94a3b8;font-weight:800;margin-bottom:3px;">ARMAMENT &amp; AIR WING (${st.equipped.length}):</div>` +
      st.equipped.map((eq) => {
        const col = SLOT_COLORS[eq.slotType] || "#38bdf8";
        return `<div><span style="color:${col};font-weight:900;">[${eq.slotKey}]</span> ${escapeHtml(eq.def.name)}</div>`;
      }).join("");
  }

  $("fiStatusTxt").style.color = st.valid ? "#4ade80" : "#fb7185";
  $("fiStatusTxt").textContent = st.valid ? `✓ Sea-Ready for Tier ${minT}–${maxT} Combat` : `✕ ${st.issues.join(" • ")}`;
}

$("fleetEditBtn").onclick = () => setDockArea("refit");
$("fleetShopBtn").onclick = () => setDockArea("shop");
$("fleetResetBtn").onclick = () => {
  const sel = getSelectedShip();
  if (!sel) return;
  refitDirty = false;
  net.send({ type: "reset_preset", shipId: sel.id });
};
// ==================== VISUAL INVENTORY + DRAG-AND-DROP SHIPYARD REFIT ====================
function isPartUnlocked(cat, id) {
  return Boolean(profile?.unlocked?.[cat]?.includes(id));
}

function pruneSlotsForDraftHull() {
  if (!draftShip) return;
  const hull = HULLS[draftShip.hullId] || HULLS.hull_frigate;
  const oldSlots = draftShip.slots || {};
  const nextSlots = {};
  for (const sl of (hull.slots || [])) {
    const cur = oldSlots[sl.key];
    nextSlots[sl.key] = (cur && canEquipInSlot(sl.type, cur)) ? cur : null;
  }
  draftShip.slots = nextSlots;
}

function setRefitTab(tab) {
  refitTab = tab;
  $("rtHullBtn").className    = tab === "hulls"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtEngineBtn").className  = tab === "engines" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtArmorBtn").className   = tab === "armors"  ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtWeaponsBtn").className = tab === "weapons" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtAirBtn").className     = tab === "air"     ? "btn btn-cyan btn-sm" : "btn btn-sm";
  renderRefitCatalog();
}

$("rtHullBtn").onclick    = () => setRefitTab("hulls");
$("rtEngineBtn").onclick  = () => setRefitTab("engines");
$("rtArmorBtn").onclick   = () => setRefitTab("armors");
$("rtWeaponsBtn").onclick = () => setRefitTab("weapons");
$("rtAirBtn").onclick     = () => setRefitTab("air");

function renderRefitArea() {
  if (!draftShip || !profile) return;
  const st = computeShipStats(draftShip);
  const minT = Math.max(1, st.tier - IT_CONFIG.tierSpread);
  const maxT = Math.min(10, st.tier + IT_CONFIG.tierSpread);

  if (document.activeElement !== $("refitNameInput")) {
    $("refitNameInput").value = draftShip.name || "";
  }
  $("refitPaintInput").value  = draftShip.paint || "#475569";
  $("refitAccentInput").value = draftShip.accent || "#38bdf8";

  $("rfTierTxt").textContent    = `TIER ${st.tier}`;
  $("rfBracketTxt").textContent = `TIER ${minT} – ${maxT}`;

  const wPct = Math.min(100, Math.round((st.weight / Math.max(1, st.maxWeight)) * 100));
  $("rfWeightTxt").textContent = `${st.weight} / ${st.maxWeight} t`;
  $("rfWeightTxt").style.color = st.weight > st.maxWeight ? "#fb7185" : "#f8fafc";
  $("rfWeightBar").style.width = `${wPct}%`;
  $("rfWeightBar").style.background = st.weight > st.maxWeight ? "#f43f5e" : "#38bdf8";

  const pPct = Math.min(100, Math.round((st.powerUse / Math.max(1, st.powerOut)) * 100));
  $("rfPowerTxt").textContent = `${st.powerUse} / ${st.powerOut} MW`;
  $("rfPowerTxt").style.color = st.powerUse > st.powerOut ? "#fb7185" : "#f8fafc";
  $("rfPowerBar").style.width = `${pPct}%`;
  $("rfPowerBar").style.background = st.powerUse > st.powerOut ? "#f43f5e" : "#a855f7";

  $("rfHp").textContent     = String(st.maxHp);
  $("rfDmgRed").textContent = `${Math.round(st.dmgRed * 100)}%`;
  $("rfSpeed").textContent  = `${st.maxSpeed} kt`;
  $("rfTurn").textContent   = String(st.turnRate);
  $("rfAa").textContent     = `${st.aaScore} DPS`;

  const iss = $("rfIssuesBox");
  iss.style.color = st.valid ? "#4ade80" : "#fb7185";
  iss.textContent = st.valid
    ? `✓ Balanced & Sea-Ready (Tier ${st.tier})`
    : `✕ ${st.issues.join(" • ")}`;

  renderRefitCatalog();
}

function buildVisualGaugesHtml(kind, def) {
  let b1Lbl = "PWR", b1Pct = 40, b1Col = "#f97316";
  let b2Lbl = "RNG", b2Pct = 40, b2Col = "#38bdf8";

  if (kind === "hull") {
    b1Lbl = "HP";  b1Pct = Math.min(100, Math.round((def.baseHp / 4400) * 100)); b1Col = "#4ade80";
    b2Lbl = "TON"; b2Pct = Math.min(100, Math.round((def.maxWeight / 1480) * 100)); b2Col = "#38bdf8";
  } else if (kind === "engine") {
    b1Lbl = "SPD"; b1Pct = Math.min(100, Math.round((def.baseSpeed / 26) * 100)); b1Col = "#38bdf8";
    b2Lbl = "MW";  b2Pct = Math.min(100, Math.round((def.powerOut / 380) * 100)); b2Col = "#c084fc";
  } else if (kind === "armor") {
    b1Lbl = "HP";  b1Pct = Math.min(100, Math.round((def.hpBonus / 1680) * 100)); b1Col = "#4ade80";
    b2Lbl = "DEF"; b2Pct = Math.min(100, Math.round(((def.dmgRed || 0) / 0.28) * 100)); b2Col = "#facc15";
  } else if (kind === "air") {
    b1Lbl = "ATK"; b1Pct = Math.min(100, Math.round(((def.damage * (def.salvo || 1)) / 480) * 100)); b1Col = "#f97316";
    b2Lbl = "SPD"; b2Pct = Math.min(100, Math.round(((def.speed || 80) / 136) * 100)); b2Col = "#c084fc";
  } else {
    const rawPwr = def.slotType === "aa"
      ? ((def.aaDps || 0) + (def.surfaceDps || 0)) * 1.15
      : (def.damage || 0) * (def.salvo || 1);
    b1Lbl = def.slotType === "aa" ? "AA" : "DMG";
    b1Pct = Math.min(100, Math.max(12, Math.round((rawPwr / 680) * 100)));
    b1Col = def.color || "#f97316";
    b2Lbl = def.slotType === "aa" ? "BUR" : "RNG";
    b2Pct = def.slotType === "aa"
      ? Math.min(100, Math.round(((def.burstShots || 6) / 10) * 100))
      : Math.min(100, Math.round(((def.range || 300) / 1050) * 100));
    b2Col = "#38bdf8";
  }

  return `
    <div class="part-mini-bars">
      <div class="mini-bar-row"><span>${b1Lbl}</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${b1Pct}%;background:${b1Col};"></div></div></div>
      <div class="mini-bar-row"><span>${b2Lbl}</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${b2Pct}%;background:${b2Col};"></div></div></div>
    </div>
  `;
}

function findBestOpenSlotForItem(kind, itemId) {
  if (!draftShip) return null;
  const hull = HULLS[draftShip.hullId] || HULLS.hull_frigate;
  const sMap = draftShip.slots || {};
  const matches = (hull.slots || []).filter((sl) => {
    if (kind === "air") return sl.type === "heli" || sl.type === "air";
    return sl.type === kind;
  }).filter((sl) => canEquipInSlot(sl.type, itemId));

  if (matches.length === 0) return null;
  const empty = matches.find((sl) => !sMap[sl.key]);
  return (empty || matches[0]).key;
}

function equipItemIntoSlot(kind, itemId, targetSlotKey = null) {
  if (!draftShip) return false;
  if (kind === "hull") {
    if (!HULLS[itemId] || !isPartUnlocked("hulls", itemId)) return false;
    draftShip.hullId = itemId;
    pruneSlotsForDraftHull();
    refitDirty = true;
    world.setDrydockShip(draftShip);
    renderRefitArea();
    SFX.play("equip");
    addToast(`Fitted Hull: ${HULLS[itemId].name}`, "#38bdf8");
    return true;
  }
  if (kind === "engine") {
    if (!ENGINES[itemId] || !isPartUnlocked("engines", itemId)) return false;
    draftShip.engineId = itemId;
    refitDirty = true;
    renderRefitArea();
    SFX.play("equip");
    addToast(`Installed Engine: ${ENGINES[itemId].name}`, "#38bdf8");
    return true;
  }
  if (kind === "armor") {
    if (!ARMORS[itemId] || !isPartUnlocked("armors", itemId)) return false;
    draftShip.armorId = itemId;
    refitDirty = true;
    renderRefitArea();
    SFX.play("equip");
    addToast(`Installed Armor: ${ARMORS[itemId].name}`, "#4ade80");
    return true;
  }

  const hull = HULLS[draftShip.hullId] || HULLS.hull_frigate;
  const slot = targetSlotKey
    ? (hull.slots || []).find((s) => s.key === targetSlotKey)
    : (hull.slots || []).find((s) => s.key === findBestOpenSlotForItem(kind, itemId));

  if (!slot) {
    addToast("No compatible hardpoint on current hull!", "#fb7185");
    return false;
  }
  if (!canEquipInSlot(slot.type, itemId)) {
    addToast(`${slot.label} does not accept that module type!`, "#fb7185");
    return false;
  }

  if (!draftShip.slots) draftShip.slots = {};
  draftShip.slots[slot.key] = itemId;
  refitDirty = true;
  world.setDrydockShip(draftShip);
  renderRefitArea();
  SFX.play("equip");

  const def = kind === "air" ? AIRCRAFT[itemId] : WEAPONS[itemId];
  addToast(`Mounted ${def?.name || itemId} → [${slot.key}] ${slot.label}`, SLOT_COLORS[slot.type] || "#38bdf8");
  return true;
}

function renderRefitCatalog() {
  if (!draftShip || !profile) return;
  const listEl = $("refitCatalogList");
  const prevScroll = listEl.scrollTop;
  listEl.innerHTML = "";

  const hull = HULLS[draftShip.hullId] || HULLS.hull_frigate;
  const sMap = draftShip.slots || {};

  // TOP SECTION: CURRENT SHIP HARDPOINTS (DRAG-AND-DROP TARGETS)
  const slotsHdr = document.createElement("div");
  slotsHdr.innerHTML = `<div class="muted" style="font-size:0.65rem; font-weight:900; margin-bottom:5px; color:#38bdf8;">SHIP HARDPOINTS — DROP MODULE HERE OR CLEAR</div>`;
  listEl.appendChild(slotsHdr);

  for (const sl of (hull.slots || [])) {
    const eqId = sMap[sl.key] || null;
    const eqDef = eqId ? (sl.type === "heli" || sl.type === "air" ? AIRCRAFT[eqId] : WEAPONS[eqId]) : null;
    const col = SLOT_COLORS[sl.type] || "#38bdf8";
    const thumbCat = (sl.type === "heli" || sl.type === "air") ? "air" : "weapons";
    const thumbSrc = eqId ? world.renderPartThumbnail(thumbCat, eqId) : null;

    const dz = document.createElement("div");
    dz.className = "slot-drop-zone";
    dz.dataset.slotKey = sl.key;
    dz.dataset.slotType = sl.type;

    dz.innerHTML = `
      <div class="slot-drop-thumb">${thumbSrc ? `<img src="${thumbSrc}" alt="" />` : "OPEN"}</div>
      <div style="flex:1; min-width:0;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
          <span style="font-size:0.72rem; font-weight:900; color:#f8fafc;">[${escapeHtml(sl.key)}] ${escapeHtml(sl.label)}</span>
          <span class="badge" style="border:1px solid ${col}; color:${col};">${SLOT_LABELS[sl.type] || sl.type}</span>
        </div>
        <div style="font-size:0.71rem; font-weight:800; color:${eqDef ? col : "#64748b"}; margin-top:2px;">
          ${eqDef ? escapeHtml(eqDef.name) : "Empty — drag 3D part onto this slot"}
        </div>
      </div>
      ${eqId ? `<button class="btn btn-rose btn-sm" title="Remove module">✕</button>` : ""}
    `;

    dz.addEventListener("dragover", (e) => {
      if (!draggedPart) return;
      const isWpn = Boolean(WEAPONS[draggedPart.id]);
      const ok =
        (isWpn && sl.type === draggedPart.slotType) ||
        (draggedPart.kind === "air" && canEquipInSlot(sl.type, draggedPart.id));
      if (ok) {
        e.preventDefault();
        dz.classList.add("drag-over");
      }
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("drag-over");
      if (!draggedPart) return;
      equipItemIntoSlot(draggedPart.kind, draggedPart.id, sl.key);
      draggedPart = null;
    });

    if (eqId) {
      const remBtn = dz.querySelector("button");
      remBtn.onclick = (ev) => {
        ev.stopPropagation();
        draftShip.slots[sl.key] = null;
        refitDirty = true;
        world.setDrydockShip(draftShip);
        renderRefitArea();
        SFX.play("equip");
      };
    }

    listEl.appendChild(dz);
  }

  // BOTTOM SECTION: VISUAL INVENTORY TABS WITH 3D THUMBNAILS
  const invHdr = document.createElement("div");
  invHdr.style.marginTop = "8px";
  invHdr.innerHTML = `<div class="muted" style="font-size:0.65rem; font-weight:900; margin-bottom:6px; color:#facc15;">OWNED VISUAL INVENTORY — DRAG TO SLOT OR CLICK</div>`;
  listEl.appendChild(invHdr);

  const grid = document.createElement("div");
  grid.className = "inv-grid";

  const makeTile = (kind, cat, def, isEquipped, extraTag = "") => {
    const unlocked = isPartUnlocked(cat, def.id);
    const thumbUrl = world.renderPartThumbnail(cat, def.id);
    const tile = document.createElement("div");
    tile.className = "inv-tile" + (isEquipped ? " equipped" : "");
    tile.draggable = unlocked && (kind === "weapon" || kind === "air");

    tile.innerHTML = `
      <div>
        <div class="part-thumb-box">
          <img class="part-thumb-img" src="${thumbUrl}" alt="${escapeHtml(def.name)}" />
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; margin-top:5px;">
          <span style="font-size:0.71rem; font-weight:900; color:${def.color || "#38bdf8"}; line-height:1.15;">${escapeHtml(def.name)}</span>
          ${isEquipped ? `<span class="badge badge-ok">FITTED</span>` : extraTag ? `<span class="badge badge-tier">${escapeHtml(extraTag)}</span>` : ""}
        </div>
        <div class="muted" style="font-size:0.61rem; margin-top:2px;">
          ${def.weight ? `${def.weight}t` : `Max ${def.maxWeight}t`}${def.powerUse ? ` • ${def.powerUse}MW` : ""} • +${def.tierPts}T
        </div>
        ${buildVisualGaugesHtml(kind, def)}
      </div>
      ${unlocked
        ? `<button class="btn ${isEquipped ? "btn-cyan" : "btn-green"} btn-sm" style="width:100%;">${isEquipped ? "Fitted" : "Equip"}</button>`
        : `<button class="btn btn-amber btn-sm" style="width:100%;">Shop (${def.cost})</button>`}
    `;

    tile.addEventListener("dragstart", (e) => {
      if (!unlocked) { e.preventDefault(); return; }
      draggedPart = { kind, id: def.id, slotType: def.slotType || null };
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `${kind}:${def.id}`);
      }
      const isWpn = Boolean(WEAPONS[def.id]);
      // Highlight compatible drop slots on the ship
      for (const el of listEl.querySelectorAll(".slot-drop-zone")) {
        const ok =
          (isWpn && el.dataset.slotType === def.slotType) ||
          (kind === "air" && canEquipInSlot(el.dataset.slotType, def.id));
        el.classList.toggle("compatible", ok);
      }
    });

    tile.addEventListener("dragend", () => {
      draggedPart = null;
      for (const el of listEl.querySelectorAll(".slot-drop-zone")) {
        el.classList.remove("compatible", "drag-over");
      }
    });

    const btn = tile.querySelector("button");
    if (!unlocked) {
      btn.onclick = () => { shopCategory = cat; setDockArea("shop"); };
    } else {
      const doEquip = () => equipItemIntoSlot(kind, def.id, null);
      btn.onclick = doEquip;
      if (kind === "hull" || kind === "engine" || kind === "armor") {
        tile.onclick = doEquip;
      }
    }

    grid.appendChild(tile);
  };

  if (refitTab === "hulls") {
    $("refitTabHint").textContent = "Click any 3D hull to refit your vessel class (PT Boat, Corvette, Frigate, Sub, DDG, Cruiser, Carrier).";
    for (const h of Object.values(HULLS)) {
      makeTile("hull", "hulls", h, draftShip.hullId === h.id, h.shipClass);
    }
  } else if (refitTab === "engines") {
    $("refitTabHint").textContent = "Click any 3D propulsion unit to balance speed, electrical power output, and weight.";
    for (const e of Object.values(ENGINES)) {
      makeTile("engine", "engines", e, draftShip.engineId === e.id, `${e.baseSpeed}kt`);
    }
  } else if (refitTab === "armors") {
    $("refitTabHint").textContent = "Click any 3D armor belt to adjust Hull HP and incoming damage mitigation.";
    for (const a of Object.values(ARMORS)) {
      makeTile("armor", "armors", a, draftShip.armorId === a.id, `-${Math.round((a.dmgRed || 0) * 100)}%`);
    }
  } else if (refitTab === "air") {
    $("refitTabHint").textContent = "Drag helicopters or carrier squadrons onto a Helipad [H0] or Air Wing [W0..W2] slot above.";
    const eqSet = new Set(Object.values(sMap).filter(Boolean));
    for (const air of Object.values(AIRCRAFT)) {
      makeTile("air", "air", air, eqSet.has(air.id), air.isHeli ? "HELI" : "JET");
    }
  } else {
    $("refitTabHint").textContent = "Drag any 3D cannon, missile silo, torpedo/ASW, or secondary AA/Flak/CIWS directly onto a matching slot.";
    const eqSet = new Set(Object.values(sMap).filter(Boolean));
    for (const w of Object.values(WEAPONS)) {
      const tag = w.slotType === "gun" ? "GUN" : w.slotType === "missile" ? "MSL" : w.slotType === "torp" ? "TORP" : "AA";
      makeTile(w.slotType, "weapons", w, eqSet.has(w.id), tag);
    }
  }

  listEl.appendChild(grid);
  listEl.scrollTop = prevScroll;
}

$("refitNameInput").addEventListener("input", () => {
  if (!draftShip) return;
  draftShip.name = $("refitNameInput").value;
  refitDirty = true;
});
$("refitPaintInput").addEventListener("input", () => {
  if (!draftShip) return;
  draftShip.paint = $("refitPaintInput").value;
  refitDirty = true;
  world.setDrydockShip(draftShip);
});
$("refitAccentInput").addEventListener("input", () => {
  if (!draftShip) return;
  draftShip.accent = $("refitAccentInput").value;
  refitDirty = true;
  world.setDrydockShip(draftShip);
});

$("refitSaveBtn").onclick = () => {
  if (!draftShip) return;
  draftShip.name = $("refitNameInput").value.trim() || draftShip.name || "Warship";
  refitDirty = false;
  net.send({ type: "save_ship", ship: draftShip });
};
$("refitRevertBtn").onclick = () => {
  const sel = getSelectedShip();
  if (!sel) return;
  draftShip = JSON.parse(JSON.stringify(sel));
  refitDirty = false;
  world.setDrydockShip(draftShip);
  renderRefitArea();
  addToast("Reverted unsaved Shipyard changes.", "#94a3b8");
};

// ==================== VISUAL NAVAL ARMORY SHOP ====================
function setShopCategory(cat) {
  shopCategory = cat;
  $("shopCatAll").className     = cat === "all"     ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatHulls").className   = cat === "hulls"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatEngines").className = cat === "engines" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatArmors").className  = cat === "armors"  ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatWeapons").className = cat === "weapons" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatAir").className     = cat === "air"     ? "btn btn-cyan btn-sm" : "btn btn-sm";
  renderShopArea();
}
$("shopCatAll").onclick     = () => setShopCategory("all");
$("shopCatHulls").onclick   = () => setShopCategory("hulls");
$("shopCatEngines").onclick = () => setShopCategory("engines");
$("shopCatArmors").onclick  = () => setShopCategory("armors");
$("shopCatWeapons").onclick = () => setShopCategory("weapons");
$("shopCatAir").onclick     = () => setShopCategory("air");

function renderShopArea() {
  if (!profile) return;
  const grid = $("shopGrid");
  const prevScroll = grid.scrollTop;
  grid.innerHTML = "";

  const items = [];
  const pushCat = (cat, label, dict) => {
    for (const def of Object.values(dict)) {
      if ((def.cost || 0) <= 0) continue;
      items.push({ cat, label, def });
    }
  };
  if (shopCategory === "all" || shopCategory === "hulls")   pushCat("hulls",   "HULL CLASS", HULLS);
  if (shopCategory === "all" || shopCategory === "engines") pushCat("engines", "PROPULSION", ENGINES);
  if (shopCategory === "all" || shopCategory === "armors")  pushCat("armors",  "ARMOR BELT", ARMORS);
  if (shopCategory === "all" || shopCategory === "weapons") pushCat("weapons", "WEAPON / AA", WEAPONS);
  if (shopCategory === "all" || shopCategory === "air")     pushCat("air",     "AIR WING / HELI", AIRCRAFT);

  const cr = profile.credits || 0;
  for (const item of items) {
    const { cat, label, def } = item;
    const owned = isPartUnlocked(cat, def.id);
    const canAfford = cr >= def.cost;
    const thumbUrl = world.renderPartThumbnail(cat, def.id);
    const gaugeKind = cat === "hulls" ? "hull" : cat === "engines" ? "engine" : cat === "armors" ? "armor" : cat === "air" ? "air" : "weapon";

    const card = document.createElement("div");
    card.className = "shop-card" + (owned ? " owned" : "");
    card.innerHTML = `
      <div>
        <div class="part-thumb-box" style="height:78px; margin-bottom:6px;">
          <img class="part-thumb-img" src="${thumbUrl}" alt="${escapeHtml(def.name)}" />
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <span class="muted" style="font-size:0.60rem; font-weight:900;">${label}</span>
          <span style="font-size:0.74rem; font-weight:900; color:#facc15;">${owned ? "OWNED" : `⚓ ${def.cost} CR`}</span>
        </div>
        <div style="font-size:0.86rem; font-weight:900; color:${def.color || "#38bdf8"}; margin:2px 0;">${escapeHtml(def.name)}</div>
        <div class="muted" style="font-size:0.68rem; line-height:1.32; margin-bottom:4px;">${escapeHtml(def.desc || "")}</div>
        ${buildVisualGaugesHtml(gaugeKind, def)}
      </div>
      <button class="btn ${owned ? "btn-green" : "btn-amber"}" ${owned || !canAfford ? "disabled" : ""}>
        ${owned ? "✓ In Inventory" : canAfford ? `Unlock (${def.cost} CR)` : `Need ${def.cost} CR`}
      </button>
    `;
    if (!owned && canAfford) {
      card.querySelector("button").onclick = () => net.send({ type: "buy_part", category: cat, partId: def.id });
    }
    grid.appendChild(card);
  }
  grid.scrollTop = prevScroll;
}

// ==================== TIER ±1 QUEUE CONTROLS ====================
$("deployQueueBtn").onclick = () => {
  SFX.unlock();
  if (refitDirty && draftShip) {
    draftShip.name = $("refitNameInput").value.trim() || draftShip.name;
    refitDirty = false;
    net.send({ type: "save_ship", ship: draftShip });
  }
  net.send({
    type: "queue_join",
    mode: $("modeSelect").value,
    mapPref: $("mapSelect").value
  });
};
$("queueCancelBtn").onclick = () => net.send({ type: "queue_cancel" });
$("queueForceBtn").onclick  = () => net.send({ type: "queue_force_start" });

// ==================== BATTLE HUD, TELEGRAPH, WEAPONS DOCK & RADAR ====================
function flashHitmarker(killed, asw) {
  const hm = $("hitmarker");
  if (!hm) return;
  hm.style.borderColor = killed ? "#facc15" : asw ? "#4ade80" : "#fb7185";
  hm.style.opacity = "1";
  clearTimeout(hitmarkerTimer);
  hitmarkerTimer = setTimeout(() => { hm.style.opacity = "0"; }, killed ? 220 : 120);
}

function getActiveAimColor() {
  if (activeWeaponGroup === "missile") return "#38bdf8";
  if (activeWeaponGroup === "torp") return "#22d3ee";
  if (activeWeaponGroup === "air") return "#c084fc";
  return "#f97316";
}

function updateBattleHud(f) {
  $("scoreBlueTxt").textContent = String(f.scores?.blue ?? 0);
  $("scoreRedTxt").textContent  = String(f.scores?.red ?? 0);
  $("aliveBlueTxt").textContent = `BLUE • ${f.blueAlive ?? 0} SHIPS`;
  $("aliveRedTxt").textContent  = `RED • ${f.redAlive ?? 0} SHIPS`;
  $("matchTimerTxt").textContent = formatMMSS(f.remainingSec);

  const strip = $("sectorStrip");
  if (f.mode === "domination" && Array.isArray(f.sectors) && f.sectors.length > 0) {
    const sSig = f.sectors.map((s) => `${s.id}:${s.owner}:${s.contested ? 1 : 0}:${Math.round(s.progress / 10)}`).join("|");
    if (sSig !== lastSectorSig) {
      lastSectorSig = sSig;
      strip.innerHTML = f.sectors.map((s) => {
        const cls = "sec-pill"
          + (s.owner === "blue" ? " blue" : s.owner === "red" ? " red" : "")
          + (s.contested ? " contested" : "");
        const txt = s.isBase ? (s.homeTeam === "blue" ? "B-BASE" : "R-BASE") : s.label;
        return `<div class="${cls}">${escapeHtml(txt)}</div>`;
      }).join("");
    }
    strip.classList.remove("hidden");
  } else {
    strip.classList.add("hidden");
  }

  const myShip = f.myAlive ? (f.ships || []).find((s) => s.id === myParticipantId) : null;
  $("helmHud").classList.toggle("hidden", !myShip);
  $("weaponsBar").classList.toggle("hidden", !myShip);

  if (myShip) {
    hideEl("spectateBar");
    $("hudKdaTxt").textContent = `${f.myKills || 0}K / ${f.myCaptures || 0}C / ${f.myAirKills || 0}AA`;

    const hpPct = Math.max(0, Math.min(100, Math.round((myShip.hp / Math.max(1, myShip.maxHp)) * 100)));
    $("hudHpTxt").textContent = `${myShip.hp} / ${myShip.maxHp}`;
    $("hudHpFill").style.width = `${hpPct}%`;

    const spd = Number(f.mySpeed || 0);
    $("hudSpeedTxt").textContent = `${spd.toFixed(1)} / ${Number(f.myMaxSpeed || 20).toFixed(1)} kt`;

    const thrSteps = $("telegraphRow").querySelectorAll(".tel-step");
    for (const el of thrSteps) {
      const val = parseInt(el.dataset.thr, 10);
      el.classList.toggle("active", val === desiredThrottle);
    }

    const rud = Number(f.myRudder || 0);
    $("rudderMarker").style.left = `${50 + rud * 46}%`;
    $("hudRudderTxt").textContent = Math.abs(rud) < 0.08
      ? "AMIDSHIPS"
      : rud < 0
        ? `PORT ${Math.round(Math.abs(rud) * 100)}%`
        : `STBD ${Math.round(rud * 100)}%`;

    if (f.myIsSub) {
      showEl("subDepthBox");
      const dep = Number(f.myDepth || 0);
      const depLbl = dep > -2.5 ? "SURFACE" : dep > -11.0 ? "PERISCOPE" : "DEEP DIVE";
      $("hudDepthTxt").textContent = `${depLbl} (${Math.abs(dep).toFixed(1)}m)`;
      const bat = Math.max(0, Math.min(100, Math.round(f.myBattery ?? 100)));
      $("hudBatTxt").textContent = `${bat}%`;
      $("hudBatFill").style.width = `${bat}%`;
      $("hudBatFill").style.background = bat < 25 ? "#f43f5e" : "#facc15";
    } else {
      hideEl("subDepthBox");
    }

    const sonarCd = Math.ceil((f.mySonarCdMs || 0) / 1000);
    $("sonarBtn").disabled = sonarCd > 0;
    $("sonarBtn").textContent = sonarCd > 0 ? `Sonar (${sonarCd}s)` : "Sonar [G]";

    const repCd = Math.ceil((f.myRepairCdMs || 0) / 1000);
    $("repairBtn").disabled = repCd > 0 || myShip.hp >= myShip.maxHp;
    $("repairBtn").textContent = repCd > 0 ? `Repair (${repCd}s)` : "Repair [F]";

    const lockedShip = lockTargetId
      ? (f.ships || []).find((s) => s.id === lockTargetId && s.team !== myTeam)
      : null;
    if (lockTargetId && !lockedShip) {
      lockTargetId = null;
    }
    const lockBanner = $("targetLockBanner");
    if (lockedShip) {
      const dist = Math.round(Math.hypot(lockedShip.x - myShip.x, lockedShip.z - myShip.z));
      lockBanner.textContent = `TARGET LOCKED: ${lockedShip.build?.name || lockedShip.name} (${dist}m • T${lockedShip.tier}) [X to Clear]`;
      lockBanner.classList.remove("hidden");
    } else {
      lockBanner.classList.add("hidden");
    }

    renderBattleWeaponsDock(f.myGroups);
  } else if (!matchEnded) {
    showEl("spectateBar");
    $("spectateNameTxt").textContent = f.spectateName || "Ocean Overview";
  }
}

function renderBattleWeaponsDock(g) {
  if (!g) return;
  const airSig = (g.air || []).map((a) => `${a.index}:${a.airborne ? 1 : 0}:${Math.ceil(a.cdMs / 500)}`).join(",");
  const sig = `${activeWeaponGroup}:${activeWingIndex}|g:${g.gun.count}:${g.gun.ready}:${Math.ceil(g.gun.minCdMs / 250)}|m:${g.missile.count}:${g.missile.ready}:${Math.ceil(g.missile.minCdMs / 500)}|t:${g.torp.count}:${g.torp.ready}:${Math.ceil(g.torp.minCdMs / 500)}|aa:${g.aaCount}|a:${airSig}`;
  if (sig === lastWpnDockSig) return;
  lastWpnDockSig = sig;

  const dock = $("wpnDockList");
  dock.innerHTML = "";

  const addGroupBtn = (groupKey, hotKey, title, data) => {
    if (!data || data.count <= 0) return;
    const isAct = activeWeaponGroup === groupKey;
    const cdSec = (data.minCdMs || 0) / 1000;
    const readyTxt = data.ready > 0 ? `READY (${data.ready}/${data.count})` : `RELOAD ${cdSec.toFixed(1)}s`;
    const btn = document.createElement("button");
    btn.className = "wpn-btn" + (isAct ? " active" : "");
    btn.innerHTML = `
      <div class="wpn-key">[${hotKey}] ${title}</div>
      <div class="wpn-lbl">${escapeHtml(data.label || title)}</div>
      <div class="wpn-cd${data.ready > 0 ? "" : " reloading"}">${readyTxt}</div>
    `;
    btn.onclick = () => {
      activeWeaponGroup = groupKey;
      activeWingIndex = -1;
      lastWpnDockSig = "";
      if (latestFrame?.myGroups) renderBattleWeaponsDock(latestFrame.myGroups);
    };
    dock.appendChild(btn);
  };

  addGroupBtn("gun",     "1", "MAIN GUNS",   g.gun);
  addGroupBtn("missile", "2", "MISSILES",    g.missile);
  addGroupBtn("torp",    "3", "TORPS / ASW", g.torp);

  for (const w of (g.air || [])) {
    const isAct = activeWeaponGroup === "air" && (activeWingIndex === w.index || activeWingIndex === -1);
    const cdSec = (w.cdMs || 0) / 1000;
    const statusTxt = w.airborne ? "AIRBORNE" : cdSec > 0 ? `REARM ${Math.ceil(cdSec)}s` : "READY TO LAUNCH";
    const btn = document.createElement("button");
    btn.className = "wpn-btn" + (isAct ? " active" : "");
    btn.innerHTML = `
      <div class="wpn-key">[4] ${w.isHeli ? "HELIPAD" : "AIR WING"} ${escapeHtml(w.slotKey)}</div>
      <div class="wpn-lbl">${escapeHtml(w.name)}</div>
      <div class="wpn-cd${(!w.airborne && cdSec <= 0) ? "" : " reloading"}">${statusTxt}</div>
    `;
    btn.onclick = () => {
      activeWeaponGroup = "air";
      activeWingIndex = w.index;
      lastWpnDockSig = "";
      if (latestFrame?.myGroups) renderBattleWeaponsDock(latestFrame.myGroups);
    };
    dock.appendChild(btn);
  }

  if ((g.aaCount || 0) > 0) {
    const badge = document.createElement("div");
    badge.className = "wpn-btn";
    badge.style.cursor = "default";
    badge.style.opacity = "0.86";
    badge.innerHTML = `
      <div class="wpn-key" style="color:#facc15;">AUTO DEFENSE</div>
      <div class="wpn-lbl">${g.aaCount} AA / CIWS</div>
      <div class="wpn-cd">BURST + RELOAD</div>
    `;
    dock.appendChild(badge);
  }
}

function drawNavalRadar(f) {
  if (!f) return;
  const size = radarCanvas.width || 168;
  const half = IT_CONFIG.arenaHalfSize;
  const mapDef = NAVAL_MAPS[battleMapId] || NAVAL_MAPS.pacific_atoll;
  const toR = (wx, wz) => ({
    x: ((wx + half) / (half * 2)) * size,
    y: ((wz + half) / (half * 2)) * size
  });

  radarCtx.clearRect(0, 0, size, size);
  radarCtx.fillStyle = "#061626";
  radarCtx.fillRect(0, 0, size, size);

  radarCtx.strokeStyle = "rgba(56, 189, 248, 0.14)";
  radarCtx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    radarCtx.beginPath(); radarCtx.moveTo(p, 0); radarCtx.lineTo(p, size); radarCtx.stroke();
    radarCtx.beginPath(); radarCtx.moveTo(0, p); radarCtx.lineTo(size, p); radarCtx.stroke();
  }

  radarCtx.fillStyle = "rgba(100, 116, 139, 0.55)";
  for (const isl of (mapDef.islands || [])) {
    const pt = toR(isl.x, isl.z);
    const rr = Math.max(2.5, (isl.r / (half * 2)) * size);
    radarCtx.beginPath();
    radarCtx.arc(pt.x, pt.y, rr, 0, Math.PI * 2);
    radarCtx.fill();
  }

  if (f.mode === "domination") {
    for (const sec of (f.sectors || [])) {
      const pt = toR(sec.x, sec.z);
      const rad = ((sec.isBase ? IT_CONFIG.baseRadius : IT_CONFIG.sectorRadius) / (half * 2)) * size;
      radarCtx.strokeStyle = sec.contested ? "#facc15" : sec.owner === "blue" ? "#38bdf8" : sec.owner === "red" ? "#fb7185" : "#94a3b8";
      radarCtx.lineWidth = sec.isBase ? 2.2 : 1.4;
      radarCtx.beginPath();
      radarCtx.arc(pt.x, pt.y, Math.max(5, rad), 0, Math.PI * 2);
      radarCtx.stroke();
    }
  }

  for (const sq of (f.squadrons || [])) {
    const pt = toR(sq.x, sq.z);
    radarCtx.fillStyle = sq.team === myTeam ? "#c084fc" : "#facc15";
    radarCtx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }

  for (const sh of (f.ships || [])) {
    const pt = toR(sh.x, sh.z);
    if (sh.id === myParticipantId) {
      const ang = Math.atan2(-Math.cos(sh.yaw), -Math.sin(sh.yaw));
      radarCtx.save();
      radarCtx.translate(pt.x, pt.y);
      radarCtx.rotate(ang);
      radarCtx.fillStyle = "#facc15";
      radarCtx.beginPath();
      radarCtx.moveTo(6, 0);
      radarCtx.lineTo(-4.5, -3.5);
      radarCtx.lineTo(-4.5, 3.5);
      radarCtx.closePath();
      radarCtx.fill();
      radarCtx.restore();
    } else {
      radarCtx.fillStyle = sh.team === myTeam ? "#38bdf8" : "#f43f5e";
      radarCtx.beginPath();
      radarCtx.arc(pt.x, pt.y, sh.isSub ? 2.6 : 3.4, 0, Math.PI * 2);
      radarCtx.fill();
      if (sh.id === lockTargetId) {
        radarCtx.strokeStyle = "#facc15";
        radarCtx.lineWidth = 1.4;
        radarCtx.beginPath();
        radarCtx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        radarCtx.stroke();
      }
    }
  }
}

function renderMatchEndModal(msg) {
  const titleEl = $("endResultTitle");
  if (msg.won) {
    titleEl.textContent = "NAVAL VICTORY";
    titleEl.style.color = "#4ade80";
  } else if (msg.draw) {
    titleEl.textContent = "TACTICAL DRAW";
    titleEl.style.color = "#facc15";
  } else {
    titleEl.textContent = "FLEET DEFEAT";
    titleEl.style.color = "#fb7185";
  }
  $("endResultReason").textContent = msg.reason || "Engagement Concluded";
  $("endScoreLine").innerHTML = `<span style="color:#38bdf8;">BLUE ${msg.scores?.blue ?? 0}</span> — <span style="color:#fb7185;">${msg.scores?.red ?? 0} RED</span>`;
  $("endRewardTxt").textContent = `+${msg.rewardCredits || 0} Credits Earned`;

  const tbody = $("matchEndTableBody");
  tbody.innerHTML = (msg.scoreboard || []).map((r) => `
    <tr class="${r.team === "blue" ? "team-blue" : "team-red"}">
      <td><b>${escapeHtml(r.name)}</b></td>
      <td>${escapeHtml(r.shipName)} <span class="muted">(T${r.tier} ${escapeHtml(r.shipClass)})</span></td>
      <td style="color:${r.team === "blue" ? "#38bdf8" : "#fb7185"}; font-weight:800;">${r.team.toUpperCase()}</td>
      <td>${r.kills}</td>
      <td>${r.captures}</td>
      <td>${r.airKills}</td>
      <td>${r.damage}</td>
    </tr>
  `).join("");

  showEl("matchEndOverlay");
}

// ==================== BATTLE BUTTONS & AUDIO TOGGLE ====================
function toggleMuteAll() {
  const m = SFX.toggleMute();
  $("dockMuteBtn").textContent   = m ? "Muted" : "SFX";
  $("battleMuteBtn").textContent = m ? "Muted" : "SFX";
}
$("dockMuteBtn").onclick      = toggleMuteAll;
$("battleMuteBtn").onclick    = toggleMuteAll;
$("battleLeaveBtn").onclick   = () => net.send({ type: "leave_match" });
$("specDockBtn").onclick      = () => net.send({ type: "leave_match" });
$("endReturnDockBtn").onclick = () => net.send({ type: "leave_match" });
$("specPrevBtn").onclick      = () => net.send({ type: "spectate_cycle", dir: -1 });
$("specNextBtn").onclick      = () => net.send({ type: "spectate_cycle", dir: 1 });
$("sonarBtn").onclick         = () => net.send({ type: "sonar_ping" });
$("repairBtn").onclick        = () => net.send({ type: "repair_kit" });

for (const el of $("telegraphRow").querySelectorAll(".tel-step")) {
  el.style.cursor = "pointer";
  el.onclick = () => {
    if (!inBattle || !latestFrame?.myAlive || matchEnded) return;
    const val = parseInt(el.dataset.thr, 10);
    if (Number.isInteger(val) && val !== desiredThrottle) {
      desiredThrottle = Math.max(-1, Math.min(4, val));
      SFX.play("bell", 0.55);
    }
  };
}

// ==================== BATTLE CONTROLS ====================
window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  rudderLeft = false;
  rudderRight = false;
  isOrbitDragging = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inBattle || matchEnded) return;
  SFX.unlock();
  if (e.button === 2) {
    isOrbitDragging = true;
    orbitLastX = e.clientX;
    orbitLastY = e.clientY;
    return;
  }
  if (e.button === 0 && latestFrame?.myAlive) {
    const pt = world.getOceanPointFromScreen(e.clientX, e.clientY);
    if (pt) { aimX = pt.x; aimZ = pt.z; }
    const payload = { type: "fire_group", group: activeWeaponGroup, aimX, aimZ };
    if (activeWeaponGroup === "air" && activeWingIndex >= 0) {
      payload.wingIndex = activeWingIndex;
    }
    net.send(payload);
  }
});

window.addEventListener("mousemove", (e) => {
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  if (!inBattle || matchEnded) return;
  if (isOrbitDragging) {
    const dx = e.clientX - orbitLastX;
    const dy = e.clientY - orbitLastY;
    orbitLastX = e.clientX;
    orbitLastY = e.clientY;
    world.adjustBattleCamera(-dx * 0.0052, dy * 0.0042, 0);
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 2) isOrbitDragging = false;
});

canvas.addEventListener("wheel", (e) => {
  if (!inBattle || matchEnded) return;
  e.preventDefault();
  world.adjustBattleCamera(0, 0, e.deltaY * 0.14);
}, { passive: false });

function toggleTargetLockNearCursor() {
  if (!latestFrame?.ships) return;
  let best = null, bestD = 95;
  for (const sh of latestFrame.ships) {
    if (sh.team === myTeam) continue;
    const d = Math.hypot(sh.x - aimX, sh.z - aimZ);
    if (d < bestD) { bestD = d; best = sh; }
  }
  if (best) {
    if (lockTargetId === best.id) {
      lockTargetId = null;
      addToast("Target lock cleared.", "#94a3b8");
    } else {
      lockTargetId = best.id;
      SFX.play("equip", 0.65);
      addToast(`Locked onto ${best.build?.name || best.name} (Tier ${best.tier})!`, "#facc15");
    }
  } else if (lockTargetId) {
    lockTargetId = null;
    addToast("Target lock cleared.", "#94a3b8");
  }
}

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (!inBattle || !latestFrame?.myAlive || matchEnded) return;
  SFX.unlock();

  const k = e.key.toLowerCase();
  if ((k === "w" || k === "arrowup") && !e.repeat) {
    if (desiredThrottle < 4) {
      desiredThrottle++;
      SFX.play("bell", 0.50);
    }
  }
  else if ((k === "s" || k === "arrowdown") && !e.repeat) {
    if (desiredThrottle > -1) {
      desiredThrottle--;
      SFX.play("bell", 0.50);
    }
  }
  else if (k === "a" || k === "arrowleft")  rudderLeft = true;
  else if (k === "d" || k === "arrowright") rudderRight = true;
  else if (k === "1" && !e.repeat) { activeWeaponGroup = "gun";     activeWingIndex = -1; lastWpnDockSig = ""; }
  else if (k === "2" && !e.repeat) { activeWeaponGroup = "missile"; activeWingIndex = -1; lastWpnDockSig = ""; }
  else if (k === "3" && !e.repeat) { activeWeaponGroup = "torp";    activeWingIndex = -1; lastWpnDockSig = ""; }
  else if (k === "4" && !e.repeat) { activeWeaponGroup = "air";     activeWingIndex = -1; lastWpnDockSig = ""; }
  else if (k === "x" && !e.repeat) { toggleTargetLockNearCursor(); }
  else if (k === "g" && !e.repeat) { net.send({ type: "sonar_ping" }); }
  else if (k === "f" && !e.repeat) { net.send({ type: "repair_kit" }); }
  else if (k === "q" && !e.repeat && myIsSub) {
    const prev = desiredDepth;
    desiredDepth = desiredDepth < -10 ? IT_CONFIG.subPeriscopeDepth : 0;
    if (desiredDepth !== prev) SFX.play("dive", 0.65);
  }
  else if (k === "e" && !e.repeat && myIsSub) {
    const prev = desiredDepth;
    desiredDepth = desiredDepth > -3 ? IT_CONFIG.subPeriscopeDepth : IT_CONFIG.subMaxDepth;
    if (desiredDepth !== prev) SFX.play("dive", 0.65);
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "a" || k === "arrowleft")  rudderLeft = false;
  if (k === "d" || k === "arrowright") rudderRight = false;
});

setInterval(() => {
  if (!inBattle || !latestFrame?.myAlive || matchEnded) return;
  const rud = (rudderRight ? 1 : 0) - (rudderLeft ? 1 : 0);
  net.send({
    type: "ship_ctrl",
    throttle: desiredThrottle,
    rudder: rud,
    targetDepth: desiredDepth,
    aimX: Math.round(aimX * 10) / 10,
    aimZ: Math.round(aimZ * 10) / 10,
    lockTargetId
  });
}, 80);

// ==================== MAIN RENDER LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (joined && !inBattle) {
    world.renderDrydock(nowMs, dt);
    return;
  }

  if (inBattle && latestFrame) {
    if (latestFrame.myAlive && !matchEnded) {
      const pt = world.getOceanPointFromScreen(lastMouseX, lastMouseY);
      if (pt) {
        aimX = pt.x;
        aimZ = pt.z;
        world.setAimMarker(aimX, aimZ, getActiveAimColor());
      }
    }

    const camRes = world.renderBattle(nowMs, dt, latestFrame, myParticipantId);
    if (camRes?.camPos && camRes?.camFwd) {
      SFX.updateListener(
        camRes.camPos.x, camRes.camPos.y, camRes.camPos.z,
        camRes.camFwd.x, camRes.camFwd.y, camRes.camFwd.z
      );
    }

    if ((nowMs - lastRadarMs) >= 120) {
      lastRadarMs = nowMs;
      drawNavalRadar(latestFrame);
    }
  }
}

requestAnimationFrame(animate);
