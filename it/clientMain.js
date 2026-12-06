// =========================================================================
// it/clientMain.js — IRON TIDES Client Controller (ES Module)
// Login • 3D Naval Drydock (Fleet, Modular Refit, Armory) • Tier ±1 Queue
// Tactical Naval HUD, Engine Telegraph, Rudder, Sub Depth, Radar & Controls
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
let refitTab = "hull";          // "hull" | "engine" | "armor" | "slots"
let shopCategory = "all";       // "all" | "hulls" | "engines" | "armors" | "weapons" | "air"
let draftShip = null;
let refitDirty = false;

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
let desiredThrottle = 0;        // -1 (Rev), 0 (Stop), 1..4 (Ahead)
let desiredDepth = 0;           // 0, -7.5, -18
let rudderLeft = false;
let rudderRight = false;
let activeWeaponGroup = "gun";  // "gun" | "missile" | "torp" | "air"
let activeWingIndex = -1;       // Specific carrier squadron slot or -1 for next available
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
      // Ensure default active weapon group actually exists on this ship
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

    const card = document.createElement("div");
    card.className = "ship-card" + (isSel ? " selected" : "") + (!st.valid ? " invalid" : "");
    card.innerHTML = `
      <div class="ship-card-head">
        <span class="ship-card-name">${escapeHtml(sh.name)}</span>
        <span class="badge ${st.valid ? "badge-tier" : "badge-err"}">${st.valid ? `TIER ${st.tier}` : "REFIT REQ"}</span>
      </div>
      <div class="muted" style="font-size:0.68rem; margin-bottom:6px;">
        ${escapeHtml(st.hull.shipClass)} • ${escapeHtml(st.engine.name)}
      </div>
      <div style="display:flex; justify-content:space-between; font-size:0.69rem; font-weight:800;">
        <span style="color:#4ade80;">HP ${st.maxHp}</span>
        <span style="color:#38bdf8;">${st.maxSpeed} kt</span>
        <span style="color:#facc15;">AA ${st.aaScore}</span>
        <span>${st.weight}/${st.maxWeight}t</span>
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

// ==================== MODULAR SHIPYARD REFIT ====================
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
  $("rtHullBtn").className   = tab === "hull"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtEngineBtn").className = tab === "engine" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtArmorBtn").className  = tab === "armor"  ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("rtSlotsBtn").className  = tab === "slots"  ? "btn btn-cyan btn-sm" : "btn btn-sm";
  renderRefitCatalog();
}

$("rtHullBtn").onclick   = () => setRefitTab("hull");
$("rtEngineBtn").onclick = () => setRefitTab("engine");
$("rtArmorBtn").onclick  = () => setRefitTab("armor");
$("rtSlotsBtn").onclick  = () => setRefitTab("slots");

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

function renderRefitCatalog() {
  if (!draftShip || !profile) return;
  const listEl = $("refitCatalogList");
  const prevScroll = listEl.scrollTop;
  listEl.innerHTML = "";

  if (refitTab === "hull") {
    $("refitTabHint").textContent = "Hulls define displacement limit, weapon hardpoints, helipad/air wings, and base Tier impact.";
    for (const h of Object.values(HULLS)) {
      const unlocked = isPartUnlocked("hulls", h.id);
      const eq = draftShip.hullId === h.id;
      const row = document.createElement("div");
      row.className = "part-row" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:#38bdf8;">${escapeHtml(h.name)}</strong> <span class="muted">[${escapeHtml(h.shipClass)}]</span><br/>
          <small class="muted">Max ${h.maxWeight}t • HP ${h.baseHp} • ${h.slots.length} Slots • +${h.tierPts} Tier Pts</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Fitted</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Fit Hull</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${h.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftShip.hullId = h.id;
          pruneSlotsForDraftHull();
          refitDirty = true;
          world.setDrydockShip(draftShip);
          renderRefitArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "hulls"; setDockArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else if (refitTab === "engine") {
    $("refitTabHint").textContent = "Trade off speed & electrical power against tonnage. Lighter diesels leave more weight for armor & silos.";
    for (const e of Object.values(ENGINES)) {
      const unlocked = isPartUnlocked("engines", e.id);
      const eq = draftShip.engineId === e.id;
      const row = document.createElement("div");
      row.className = "part-row" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:#facc15;">${escapeHtml(e.name)}</strong><br/>
          <small class="muted">Spd ${e.baseSpeed}kt • +${e.powerOut}MW • Wt ${e.weight}t • +${e.tierPts} Tier Pts</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Fitted</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Install</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${e.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftShip.engineId = e.id;
          refitDirty = true;
          renderRefitArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "engines"; setDockArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else if (refitTab === "armor") {
    $("refitTabHint").textContent = "Heavier armor increases Hull HP and percentage damage reduction at the cost of tonnage and speed.";
    for (const a of Object.values(ARMORS)) {
      const unlocked = isPartUnlocked("armors", a.id);
      const eq = draftShip.armorId === a.id;
      const row = document.createElement("div");
      row.className = "part-row" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:#4ade80;">${escapeHtml(a.name)}</strong><br/>
          <small class="muted">HP +${a.hpBonus} • -${Math.round(a.dmgRed * 100)}% Dmg • Wt ${a.weight}t • +${a.tierPts} Tier Pts</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Fitted</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Install</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${a.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftShip.armorId = a.id;
          refitDirty = true;
          renderRefitArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "armors"; setDockArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else {
    $("refitTabHint").textContent = "Customize every deck hardpoint, secondary AA/Flak/CIWS mount, Helipad, and Carrier Air Wing.";
    const hull = HULLS[draftShip.hullId] || HULLS.hull_frigate;
    for (const sl of (hull.slots || [])) {
      const curVal = draftShip.slots?.[sl.key] || "";
      const col = SLOT_COLORS[sl.type] || "#38bdf8";
      const isAir = sl.type === "heli" || sl.type === "air";

      const opts = [`<option value="">— Empty Hardpoint (0t, 0MW) —</option>`];
      if (isAir) {
        for (const air of Object.values(AIRCRAFT)) {
          if (!isPartUnlocked("air", air.id)) continue;
          if (!canEquipInSlot(sl.type, air.id)) continue;
          const selAttr = curVal === air.id ? "selected" : "";
          opts.push(
            `<option value="${escapeHtml(air.id)}" ${selAttr}>` +
            `${escapeHtml(air.name)} [${escapeHtml(air.role)}] (${air.weight}t • ${air.powerUse}MW • +${air.tierPts}T)</option>`
          );
        }
      } else {
        for (const w of Object.values(WEAPONS)) {
          if (!isPartUnlocked("weapons", w.id)) continue;
          if (!canEquipInSlot(sl.type, w.id)) continue;
          const selAttr = curVal === w.id ? "selected" : "";
          const extra = w.slotType === "aa"
            ? `AA ${w.aaDps} DPS`
            : `DMG ${w.damage}${w.salvo > 1 ? "x" + w.salvo : ""}`;
          opts.push(
            `<option value="${escapeHtml(w.id)}" ${selAttr}>` +
            `${escapeHtml(w.name)} (${extra} • ${w.weight}t • ${w.powerUse}MW • +${w.tierPts}T)</option>`
          );
        }
      }

      const block = document.createElement("div");
      block.className = "slot-block";
      block.innerHTML = `
        <div class="slot-head">
          <span>${escapeHtml(sl.label)} [${escapeHtml(sl.key)}]</span>
          <span style="color:${col};">${SLOT_LABELS[sl.type] || sl.type}</span>
        </div>
        <select>${opts.join("")}</select>
      `;
      const selEl = block.querySelector("select");
      selEl.onchange = () => {
        if (!draftShip.slots) draftShip.slots = {};
        draftShip.slots[sl.key] = selEl.value || null;
        refitDirty = true;
        world.setDrydockShip(draftShip);
        renderRefitArea();
        SFX.play("equip");
      };
      listEl.appendChild(block);
    }
  }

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

// ==================== NAVAL ARMORY SHOP ====================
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

    let specs = "";
    if (cat === "hulls")        specs = `${def.shipClass} • Max ${def.maxWeight}t • HP ${def.baseHp} • ${def.slots.length} Slots`;
    else if (cat === "engines") specs = `Spd ${def.baseSpeed}kt • +${def.powerOut}MW • Wt ${def.weight}t • +${def.tierPts}T`;
    else if (cat === "armors")  specs = `HP +${def.hpBonus} • -${Math.round(def.dmgRed * 100)}% Dmg • Wt ${def.weight}t`;
    else if (cat === "weapons") specs = `[${SLOT_LABELS[def.slotType]}] ${def.slotType === "aa" ? `AA ${def.aaDps} DPS` : `DMG ${def.damage}x${def.salvo || 1}`} • ${def.weight}t • ${def.powerUse}MW`;
    else if (cat === "air")     specs = `${def.role} • ${def.squadSize} Unit${def.squadSize > 1 ? "s" : ""} • ${def.weight}t • ${def.powerUse}MW`;

    const card = document.createElement("div");
    card.className = "shop-card" + (owned ? " owned" : "");
    card.innerHTML = `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <span class="muted" style="font-size:0.62rem; font-weight:900;">${label}</span>
          <span style="font-size:0.74rem; font-weight:900; color:#facc15;">${owned ? "OWNED" : `⚓ ${def.cost} CR`}</span>
        </div>
        <div style="font-size:0.88rem; font-weight:900; color:${def.color || "#38bdf8"}; margin:3px 0;">${escapeHtml(def.name)}</div>
        <div style="font-size:0.71rem; font-weight:800; color:#cbd5e1; margin-bottom:4px;">${specs}</div>
        <div class="muted" style="font-size:0.69rem; line-height:1.35;">${escapeHtml(def.desc || "")}</div>
      </div>
      <button class="btn ${owned ? "btn-green" : "btn-amber"}" ${owned || !canAfford ? "disabled" : ""}>
        ${owned ? "✓ Unlocked" : canAfford ? `Unlock (${def.cost} CR)` : `Need ${def.cost} CR`}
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

  // Capture Sectors + Main Naval Bases strip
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

  // Own Ship Bridge Controls vs Spectator Bar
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

    // Engine Telegraph highlight (-1..4)
    const thrSteps = $("telegraphRow").querySelectorAll(".tel-step");
    for (const el of thrSteps) {
      const val = parseInt(el.dataset.thr, 10);
      el.classList.toggle("active", val === desiredThrottle);
    }

    // Rudder bar (-1 Port .. +1 Starboard)
    const rud = Number(f.myRudder || 0);
    $("rudderMarker").style.left = `${50 + rud * 46}%`;
    $("hudRudderTxt").textContent = Math.abs(rud) < 0.08
      ? "AMIDSHIPS"
      : rud < 0
        ? `PORT ${Math.round(Math.abs(rud) * 100)}%`
        : `STBD ${Math.round(rud * 100)}%`;

    // Submarine Depth & Battery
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

    // Sonar & Damage Control Buttons
    const sonarCd = Math.ceil((f.mySonarCdMs || 0) / 1000);
    $("sonarBtn").disabled = sonarCd > 0;
    $("sonarBtn").textContent = sonarCd > 0 ? `Sonar (${sonarCd}s)` : "Sonar [G]";

    const repCd = Math.ceil((f.myRepairCdMs || 0) / 1000);
    $("repairBtn").disabled = repCd > 0 || myShip.hp >= myShip.maxHp;
    $("repairBtn").textContent = repCd > 0 ? `Repair (${repCd}s)` : "Repair [F]";

    // Target Lock Indicator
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

    // Dynamic Weapon & Air Wing Dock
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
      <div class="wpn-cd">ENGAGING AUTO</div>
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

  // Naval chart grid
  radarCtx.strokeStyle = "rgba(56, 189, 248, 0.14)";
  radarCtx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    radarCtx.beginPath(); radarCtx.moveTo(p, 0); radarCtx.lineTo(p, size); radarCtx.stroke();
    radarCtx.beginPath(); radarCtx.moveTo(0, p); radarCtx.lineTo(size, p); radarCtx.stroke();
  }

  // Islands
  radarCtx.fillStyle = "rgba(100, 116, 139, 0.55)";
  for (const isl of (mapDef.islands || [])) {
    const pt = toR(isl.x, isl.z);
    const rr = Math.max(2.5, (isl.r / (half * 2)) * size);
    radarCtx.beginPath();
    radarCtx.arc(pt.x, pt.y, rr, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Capture Sectors & Main Bases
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

  // Active Squadrons
  for (const sq of (f.squadrons || [])) {
    const pt = toR(sq.x, sq.z);
    radarCtx.fillStyle = sq.team === myTeam ? "#c084fc" : "#facc15";
    radarCtx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }

  // Visible Ships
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

// Clickable Engine Telegraph steps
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

// ==================== BATTLE CONTROLS (WOWS TELEGRAPH, RUDDER, ORBIT & FIRE) ====================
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
    // Ascend one depth step: Deep -> Periscope -> Surface
    const prev = desiredDepth;
    desiredDepth = desiredDepth < -10 ? IT_CONFIG.subPeriscopeDepth : 0;
    if (desiredDepth !== prev) SFX.play("dive", 0.65);
  }
  else if (k === "e" && !e.repeat && myIsSub) {
    // Dive one depth step: Surface -> Periscope -> Deep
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

// Send live naval helm, depth, aim & lock state to server at 12.5 Hz (zero-lag)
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
    // Keep ocean aim marker tracking the cursor smoothly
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
