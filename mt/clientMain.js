// =========================================================================
// mt/clientMain.js — MECHSTRIKE Client Controller (ES Module)
// Login • Cyber Hangar (Fleet, Modular Forge, Armory Shop) • 5v5 Matchmaking
// Real-Time Battle HUD, Radar, Redeploy Selector, Spectator & Scoreboard
// =========================================================================

import {
  MT_CONFIG,
  SLOT_LABELS,
  SLOT_COLORS,
  LEGS,
  TORSOS,
  SHOULDERS,
  WEAPONS,
  MAPS,
  canWeaponFitSlot,
  getMechHardpoints,
  computeMechStats
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createMechWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const radarCanvas = document.getElementById("radarCanvas");
const radarCtx = radarCanvas.getContext("2d");

const world = createMechWorld3D(canvas);

function $(id) { return document.getElementById(id); }
function showEl(id) { const el = $(id); if (el) el.classList.remove("hidden"); }
function hideEl(id) { const el = $(id); if (el) el.classList.add("hidden"); }
function isVisible(id) { const el = $(id); return Boolean(el && !el.classList.contains("hidden")); }

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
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
  setTimeout(() => el.remove(), 4200);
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
  setTimeout(() => el.remove(), 6500);
}

// ==================== CLIENT STATE ====================
let authMode = "login";
let joined = false;
let savedNick = "", savedPass = "";

let profile = null;
let hangarArea = "fleet";       // "fleet" | "forge" | "shop"
let forgeTab = "legs";          // "legs" | "torso" | "left" | "right" | "weapons"
let shopCategory = "all";       // "all" | "legs" | "torsos" | "shoulders" | "weapons"
let draftMech = null;
let forgeDirty = false;
let inQueue = false;

let inBattle = false;
let myParticipantId = null;
let myTeam = "blue";
let battleMode = "domination";
let battleMapId = "neo_foundry";
let latestFrame = null;
let redeployOpen = false;
let matchEnded = false;

let pointerLocked = false;
let aimYaw = 0;
let aimPitch = 0;
let hitmarkerTimer = null;
let stepAccum = 0;
let lastFrameMs = performance.now();
let lastRadarMs = 0;
let lastWeaponsSig = "";
let lastRedeploySig = "";
let lastSectorSig = "";
let wasMissileLocked = false;

const keys = {
  up: false, down: false, left: false, right: false,
  jump: false, firePrimary: false, fireAll: false
};
let pendingDash = false;
let pendingReload = false;

try { $("nickInput").value = localStorage.getItem("mt_nick") || ""; } catch (e) {}

// ==================== AUTH SCREEN ====================
function setAuthMode(m) {
  authMode = m === "register" ? "register" : "login";
  $("tabLoginBtn").className = authMode === "login" ? "btn btn-cyan" : "btn";
  $("tabRegBtn").className   = authMode === "register" ? "btn btn-cyan" : "btn";
  $("authSubmitBtn").textContent = authMode === "login" ? "Enter Cyber Hangar" : "Register New Pilot";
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
    $("authError").textContent = "Pilot callsign must be at least 3 characters.";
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
  try { localStorage.setItem("mt_nick", name); } catch (e) {}
  hideEl("authError");
  net.send({ type: authMode, name, password });
}
$("authSubmitBtn").onclick = submitAuth;
$("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
$("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== NETWORK CLIENT ====================
const net = createNetClient({
  onOpen: () => {
    $("connStatus").textContent = "Orbital relay online. Enter your callsign to deploy.";
  },
  onClose: () => {
    $("authSubmitBtn").disabled = true;
    if (joined) addToast("Connection lost — reconnecting...", "#fb7185");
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
      enterHangarScreen("fleet");
    }
    else if (msg.type === "profile_sync") {
      profile = msg;
      const sel = getSelectedMech();
      if (!forgeDirty || !draftMech || (sel && draftMech.id !== sel.id) || hangarArea !== "forge") {
        draftMech = sel ? JSON.parse(JSON.stringify(sel)) : null;
        forgeDirty = false;
      }
      if (!inBattle) {
        world.setHangarMech(hangarArea === "forge" ? draftMech : sel);
        renderHangarAll();
      }
    }
    else if (msg.type === "queue_status") {
      inQueue = true;
      $("queueTitle").textContent = msg.mode === "tdm"
        ? "SEARCHING 5v5 TEAM DEATHMATCH"
        : "SEARCHING 5v5 CAPTURE SECTORS";
      $("queueTimerTxt").textContent = formatMMSS(msg.remainingSec);
      $("queueCountTxt").textContent = `Pilots Found: ${msg.playersInQueue} / ${msg.needed}`;
      showEl("queueOverlay");
    }
    else if (msg.type === "queue_left") {
      inQueue = false;
      hideEl("queueOverlay");
    }
    else if (msg.type === "match_start") {
      inQueue = false;
      inBattle = true;
      matchEnded = false;
      redeployOpen = false;
      myParticipantId = msg.myId;
      myTeam = msg.myTeam || "blue";
      battleMode = msg.mode || "domination";
      battleMapId = msg.mapId || "neo_foundry";
      aimYaw = typeof msg.initialYaw === "number" ? msg.initialYaw : 0;
      aimPitch = 0;
      latestFrame = null;
      lastWeaponsSig = "";
      lastRedeploySig = "";
      lastSectorSig = "";
      $("killFeed").innerHTML = "";

      hideEl("hangarHud");
      hideEl("queueOverlay");
      hideEl("redeployOverlay");
      hideEl("matchEndOverlay");
      hideEl("spectateBar");
      showEl("gameCanvas");
      showEl("battleHud");

      $("matchModeTxt").textContent = battleMode === "tdm"
        ? `TEAM DEATHMATCH • ${msg.mapName}`
        : `CAPTURE SECTORS • ${msg.mapName}`;

      world.loadArena(battleMapId);
      world.setMode("battle");
      SFX.unlock();
      SFX.play("equip");
      addToast(`Deployed to ${msg.mapName} (${myTeam.toUpperCase()} TEAM)!`, myTeam === "blue" ? "#38bdf8" : "#fb7185");
      updateBattlePointerUI();
    }
    else if (msg.type === "mech_deployed") {
      redeployOpen = false;
      hideEl("redeployOverlay");
      hideEl("spectateBar");
      if (typeof msg.yaw === "number") aimYaw = msg.yaw;
      aimPitch = 0;
      SFX.play("equip");
      addToast(`Deployed ${msg.mechName}!`, "#4ade80");
      updateBattlePointerUI();
      tryRelockPointer();
    }
    else if (msg.type === "match_frame") {
      if (!inBattle) return;
      latestFrame = msg;
      world.syncBattleFrame(msg, myParticipantId);
      updateBattleHud(msg);
      if (redeployOpen && !msg.myAlive && !matchEnded) {
        renderRedeployModal(msg);
      }
    }
    else if (msg.type === "shots_fired") {
      if (!inBattle) return;
      world.spawnShotTracers(msg.shots);
      const s0 = msg.shots && msg.shots[0];
      if (s0) {
        const key = s0.kind || "plasma";
        if (msg.shooterId === myParticipantId) SFX.play(key, 0.72);
        else SFX.play3D(key, s0.x, s0.y, s0.z, 0.72);
      }
    }
    else if (msg.type === "impact_fx") {
      if (!inBattle) return;
      world.spawnImpact(msg.x, msg.y, msg.z, msg.color, msg.scale);
      SFX.play3D("impact", msg.x, msg.y, msg.z, 0.65);
    }
    else if (msg.type === "mech_exploded") {
      if (!inBattle) return;
      world.spawnMechExplosion(msg.x, msg.y, msg.z, msg.victimTeam);
      SFX.play3D("explosion", msg.x, msg.y, msg.z, 1.0);
      const col = msg.attackerTeam === "blue" ? "#38bdf8" : msg.attackerTeam === "red" ? "#fb7185" : "#facc15";
      addKillFeed(`${msg.attackerName} destroyed ${msg.victimName}`, col);
    }
    else if (msg.type === "hit_confirm") {
      if (!inBattle) return;
      flashHitmarker(Boolean(msg.killed), Boolean(msg.armorHit));
      SFX.play(msg.killed ? "kill" : msg.armorHit ? "hit_armor" : "hit", 0.78);
    }
    else if (msg.type === "you_destroyed") {
      if (!inBattle || matchEnded) return;
      keys.firePrimary = false;
      keys.fireAll = false;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      $("redeployReasonTxt").textContent = `Eliminated by ${msg.attackerName || "Enemy Mech"}`;
      $("redeployModeNote").textContent = msg.mode === "tdm"
        ? "Team Deathmatch: Destroyed Mechs automatically repair in 40s. Pick another ready Mech or spectate while waiting."
        : "Capture Sectors: Choose another Mech from your fleet to redeploy, or spectate your team if none remain.";
      openRedeployModal();
    }
    else if (msg.type === "match_end") {
      if (!inBattle) return;
      matchEnded = true;
      redeployOpen = false;
      keys.firePrimary = false;
      keys.fireAll = false;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      hideEl("redeployOverlay");
      hideEl("spectateBar");
      renderMatchEndModal(msg);
      SFX.play(msg.won ? "victory" : "defeat", 0.9);
      updateBattlePointerUI();
    }
    else if (msg.type === "hangar_enter") {
      inBattle = false;
      inQueue = false;
      redeployOpen = false;
      matchEnded = false;
      latestFrame = null;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      enterHangarScreen("fleet");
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

// ==================== HANGAR NAVIGATION & FLEET OVERVIEW ====================
function getSelectedMech() {
  if (!profile || !Array.isArray(profile.mechs) || profile.mechs.length === 0) return null;
  return profile.mechs.find((m) => m.id === profile.selectedMechId) || profile.mechs[0];
}

function enterHangarScreen(area = "fleet") {
  inBattle = false;
  hideEl("battleHud");
  hideEl("queueOverlay");
  hideEl("redeployOverlay");
  hideEl("matchEndOverlay");
  showEl("gameCanvas");
  showEl("hangarHud");

  world.setMode("hangar");
  const sel = getSelectedMech();
  if (sel) world.setHangarMech(sel);
  setHangarArea(area);
}

function setHangarArea(area) {
  if (inBattle) return;
  const prev = hangarArea;
  hangarArea = (area === "forge" || area === "shop") ? area : "fleet";

  // Auto-revert unsaved draft when leaving Forge without pressing Save
  if (prev === "forge" && hangarArea !== "forge" && forgeDirty) {
    const sel = getSelectedMech();
    draftMech = sel ? JSON.parse(JSON.stringify(sel)) : null;
    forgeDirty = false;
  }

  $("navFleetBtn").className = hangarArea === "fleet" ? "btn btn-cyan" : "btn";
  $("navForgeBtn").className = hangarArea === "forge" ? "btn btn-cyan" : "btn";
  $("navShopBtn").className  = hangarArea === "shop"  ? "btn btn-cyan" : "btn";

  $("hangarFleetArea").classList.toggle("hidden", hangarArea !== "fleet");
  $("hangarForgeArea").classList.toggle("hidden", hangarArea !== "forge");
  $("hangarShopArea").classList.toggle("hidden", hangarArea !== "shop");

  const sel = getSelectedMech();
  if (hangarArea === "forge") {
    if (!draftMech || (sel && draftMech.id !== sel.id)) {
      draftMech = sel ? JSON.parse(JSON.stringify(sel)) : null;
    }
    world.setHangarMech(draftMech);
  } else {
    world.setHangarMech(sel);
  }

  renderHangarAll();
}

$("navFleetBtn").onclick = () => setHangarArea("fleet");
$("navForgeBtn").onclick = () => setHangarArea("forge");
$("navShopBtn").onclick  = () => setHangarArea("shop");

function renderHangarAll() {
  if (!profile) return;
  const st = profile.stats || {};
  $("pilotMetaTxt").textContent = `${profile.name} • ${st.wins || 0}W / ${st.matches || 0}M • ${st.kills || 0} Kills`;
  $("creditsTxt").textContent = `${profile.credits || 0} CR`;
  const on = profile.onlineCount || 1;
  $("onlineTxt").textContent = `${on} Pilot${on === 1 ? "" : "s"} Online`;

  renderFleetArea();
  renderForgeArea();
  renderShopArea();
}

function renderFleetArea() {
  if (!profile) return;
  const mechs = profile.mechs || [];
  const sel = getSelectedMech();

  let readyCnt = 0;
  const cardsEl = $("fleetCards");
  cardsEl.innerHTML = "";

  for (const m of mechs) {
    const ms = computeMechStats(m);
    if (ms.valid) readyCnt++;
    const isSel = sel && m.id === sel.id;

    const card = document.createElement("div");
    card.className = "mech-card" + (isSel ? " selected" : "") + (!ms.valid ? " invalid" : "");
    card.innerHTML = `
      <div class="mech-card-head">
        <span class="mech-card-name">${escapeHtml(m.name)}</span>
        <span class="badge ${ms.valid ? "badge-ok" : "badge-err"}">${ms.valid ? "READY" : "CHECK BUILD"}</span>
      </div>
      <div class="muted" style="font-size:0.68rem; margin-bottom:6px;">
        ${escapeHtml(ms.legs.name)} • ${escapeHtml(ms.torso.name)}
      </div>
      <div style="display:flex; justify-content:space-between; font-size:0.69rem; font-weight:800;">
        <span style="color:#4ade80;">HP ${ms.maxHp}</span>
        <span style="color:#38bdf8;">ARM ${ms.maxArmor}</span>
        <span style="color:#facc15;">${ms.weaponCount}/${ms.maxSlots} WPN</span>
        <span>${ms.speed} u/s</span>
      </div>
    `;
    card.onclick = () => {
      if (m.id !== profile.selectedMechId) {
        forgeDirty = false;
        net.send({ type: "select_mech", mechId: m.id });
      }
    };
    cardsEl.appendChild(card);
  }

  $("fleetReadyCount").textContent = `${readyCnt} / ${mechs.length} COMBAT READY`;
  $("fleetReadyCount").className = readyCnt > 0 ? "badge badge-ok" : "badge badge-err";
  $("deployQueueBtn").disabled = readyCnt === 0;

  if (!sel) return;
  const ms = computeMechStats(sel);
  $("fleetSelName").textContent = sel.name;
  $("fleetSelRole").textContent = sel.role || "Custom Combat Mech";
  $("fiLegs").textContent   = ms.legs.name;
  $("fiTorso").textContent  = ms.torso.name;
  $("fiHp").textContent     = String(ms.maxHp);
  $("fiArmor").textContent  = String(ms.maxArmor);
  $("fiSpeed").textContent  = `${ms.speed} / ${ms.dashSpeed} u/s`;
  $("fiWeight").textContent = `${ms.weight} / ${ms.maxWeight} t`;
  $("fiWeight").style.color = ms.weight > ms.maxWeight ? "#fb7185" : "#f8fafc";
  $("fiPower").textContent  = `${ms.powerUse} / ${ms.powerOut} GW`;
  $("fiPower").style.color  = ms.powerUse > ms.powerOut ? "#fb7185" : "#f8fafc";
  $("fiDps").textContent    = `${ms.estDps}/s`;

  if (ms.equipped.length === 0) {
    $("fiWeaponsBox").innerHTML = `<span style="color:#fb7185;">No weapons mounted.</span>`;
  } else {
    $("fiWeaponsBox").innerHTML =
      `<div style="color:#94a3b8;font-weight:800;margin-bottom:3px;">MOUNTED WEAPONS (${ms.weaponCount}/${ms.maxSlots}):</div>` +
      ms.equipped.map((eq) => {
        const col = SLOT_COLORS[eq.weapon.size] || "#38bdf8";
        return `<div><span style="color:${col};font-weight:900;">[${eq.slotKey}]</span> ${escapeHtml(eq.weapon.name)}</div>`;
      }).join("");
  }

  $("fiStatusTxt").style.color = ms.valid ? "#4ade80" : "#fb7185";
  $("fiStatusTxt").textContent = ms.valid ? "✓ Combat Ready for 5v5 Arena" : `✕ ${ms.issues.join(" • ")}`;
}

$("fleetEditBtn").onclick = () => setHangarArea("forge");
$("fleetShopBtn").onclick = () => setHangarArea("shop");
$("fleetResetBtn").onclick = () => {
  const sel = getSelectedMech();
  if (!sel) return;
  forgeDirty = false;
  net.send({ type: "reset_preset", mechId: sel.id });
};

// ==================== MODULAR MECH FORGE (SLOTS: LEGS, TORSO, L-ARM, R-ARM, 5 WEAPONS) ====================
function isPartUnlocked(cat, id) {
  return Boolean(profile?.unlocked?.[cat]?.includes(id));
}

function pruneIncompatibleDraftWeapons() {
  if (!draftMech) return;
  const hps = getMechHardpoints(draftMech);
  const nextMap = {};
  for (const hp of hps) {
    const curW = draftMech.weapons?.[hp.key];
    if (curW && WEAPONS[curW] && canWeaponFitSlot(WEAPONS[curW].size, hp.size)) {
      nextMap[hp.key] = curW;
    } else {
      nextMap[hp.key] = null;
    }
  }
  draftMech.weapons = nextMap;
}

function setForgeTab(tab) {
  forgeTab = tab;
  $("ftLegsBtn").className    = tab === "legs"    ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("ftTorsoBtn").className   = tab === "torso"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("ftLeftBtn").className    = tab === "left"    ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("ftRightBtn").className   = tab === "right"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("ftWeaponsBtn").className = tab === "weapons" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  renderForgeCatalog();
}

$("ftLegsBtn").onclick    = () => setForgeTab("legs");
$("ftTorsoBtn").onclick   = () => setForgeTab("torso");
$("ftLeftBtn").onclick    = () => setForgeTab("left");
$("ftRightBtn").onclick   = () => setForgeTab("right");
$("ftWeaponsBtn").onclick = () => setForgeTab("weapons");

function renderForgeArea() {
  if (!draftMech || !profile) return;
  const ms = computeMechStats(draftMech);

  if (document.activeElement !== $("forgeNameInput")) {
    $("forgeNameInput").value = draftMech.name || "";
  }
  $("forgePaintInput").value  = draftMech.paint || "#2563eb";
  $("forgeAccentInput").value = draftMech.accent || "#38bdf8";

  const wPct = Math.min(100, Math.round((ms.weight / Math.max(1, ms.maxWeight)) * 100));
  $("fgWeightTxt").textContent = `${ms.weight} / ${ms.maxWeight} t`;
  $("fgWeightTxt").style.color = ms.weight > ms.maxWeight ? "#fb7185" : "#f8fafc";
  $("fgWeightBar").style.width = `${wPct}%`;
  $("fgWeightBar").style.background = ms.weight > ms.maxWeight ? "#f43f5e" : "#38bdf8";

  const pPct = Math.min(100, Math.round((ms.powerUse / Math.max(1, ms.powerOut)) * 100));
  $("fgPowerTxt").textContent = `${ms.powerUse} / ${ms.powerOut} GW`;
  $("fgPowerTxt").style.color = ms.powerUse > ms.powerOut ? "#fb7185" : "#f8fafc";
  $("fgPowerBar").style.width = `${pPct}%`;
  $("fgPowerBar").style.background = ms.powerUse > ms.powerOut ? "#f43f5e" : "#a855f7";

  $("fgHp").textContent    = String(ms.maxHp);
  $("fgArmor").textContent = String(ms.maxArmor);
  $("fgSpeed").textContent = `${ms.speed} u/s`;
  $("fgDash").textContent  = `${ms.dashSpeed} u/s`;
  $("fgFuel").textContent  = String(ms.fuelMax);
  $("fgSlots").textContent = `${ms.weaponCount} / ${ms.maxSlots}`;
  $("fgDps").textContent   = `${ms.estDps}/s`;

  const issEl = $("fgIssuesBox");
  issEl.style.color = ms.valid ? "#4ade80" : "#fb7185";
  issEl.textContent = ms.valid
    ? "✓ Weight, Energy & Weapons balanced — ready to save!"
    : `✕ ${ms.issues.join(" • ")}`;

  renderForgeCatalog();
}

function renderForgeCatalog() {
  if (!draftMech || !profile) return;
  const listEl = $("forgeCatalogList");
  const prevScroll = listEl.scrollTop;
  listEl.innerHTML = "";

  if (forgeTab === "legs") {
    $("forgeTabHint").textContent = "Legs set your max Weight capacity and Move Speed. Heavy legs carry more weapons & armor at lower speed.";
    for (const pt of Object.values(LEGS)) {
      const unlocked = isPartUnlocked("legs", pt.id);
      const eq = draftMech.legsId === pt.id;
      const row = document.createElement("div");
      row.className = "forge-part-item" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:${pt.color};">${escapeHtml(pt.name)}</strong> <span class="muted">[${pt.tier.toUpperCase()}]</span><br/>
          <small class="muted">Max ${pt.maxWeight}t • Spd ${pt.speed} • HP +${pt.hp} • Arm +${pt.armor}</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Equipped</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Equip</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${pt.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftMech.legsId = pt.id;
          forgeDirty = true;
          world.setHangarMech(draftMech);
          renderForgeArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "legs"; setHangarArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else if (forgeTab === "torso") {
    $("forgeTabHint").textContent = "Torso Core (with cyber head) supplies Reactor Energy and may include a 5th dorsal weapon slot on top.";
    for (const pt of Object.values(TORSOS)) {
      const unlocked = isPartUnlocked("torsos", pt.id);
      const eq = draftMech.torsoId === pt.id;
      const topLbl = pt.topSlot ? `Top: ${SLOT_LABELS[pt.topSlot]}` : "No Top Slot";
      const row = document.createElement("div");
      row.className = "forge-part-item" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:${pt.color};">${escapeHtml(pt.name)}</strong> <span class="muted">[${topLbl}]</span><br/>
          <small class="muted">Energy +${pt.powerOut}GW • Wt ${pt.weight}t • HP +${pt.hp} • Arm +${pt.armor}</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Equipped</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Equip</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${pt.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftMech.torsoId = pt.id;
          pruneIncompatibleDraftWeapons();
          forgeDirty = true;
          world.setHangarMech(draftMech);
          renderForgeArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "torsos"; setHangarArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else if (forgeTab === "left" || forgeTab === "right") {
    const isLeft = forgeTab === "left";
    const field = isLeft ? "leftShoulderId" : "rightShoulderId";
    $("forgeTabHint").textContent = `${isLeft ? "Left" : "Right"} Shoulder/Arm provides 1–2 weapon hardpoints (Light / Medium / Heavy) plus armor.`;
    for (const pt of Object.values(SHOULDERS)) {
      const unlocked = isPartUnlocked("shoulders", pt.id);
      const eq = draftMech[field] === pt.id;
      const slotsStr = (pt.slots || []).map((s) => SLOT_LABELS[s]).join(" + ");
      const row = document.createElement("div");
      row.className = "forge-part-item" + (eq ? " equipped" : "");
      row.innerHTML = `
        <div>
          <strong style="color:${pt.color};">${escapeHtml(pt.name)}</strong> <span class="muted">[${slotsStr}]</span><br/>
          <small class="muted">Wt ${pt.weight}t • Pwr -${pt.powerUse}GW • HP +${pt.hp} • Arm +${pt.armor}</small>
        </div>
        ${eq
          ? `<button class="btn btn-cyan btn-sm" disabled>Equipped</button>`
          : unlocked
            ? `<button class="btn btn-green btn-sm">Equip</button>`
            : `<button class="btn btn-amber btn-sm">Shop (${pt.cost})</button>`}
      `;
      const btn = row.querySelector("button");
      if (!eq && unlocked) {
        btn.onclick = () => {
          draftMech[field] = pt.id;
          pruneIncompatibleDraftWeapons();
          forgeDirty = true;
          world.setHangarMech(draftMech);
          renderForgeArea();
          SFX.play("equip");
        };
      } else if (!unlocked) {
        btn.onclick = () => { shopCategory = "shoulders"; setHangarArea("shop"); };
      }
      listEl.appendChild(row);
    }
  }
  else {
    $("forgeTabHint").textContent = "Assign weapons to your active shoulder & torso hardpoints (up to 5 total). Larger slots can also fit lighter weapons.";
    const hps = getMechHardpoints(draftMech);
    for (const hp of hps) {
      const curW = draftMech.weapons?.[hp.key] || "";
      const block = document.createElement("div");
      block.className = "slot-block";
      const col = SLOT_COLORS[hp.size] || "#38bdf8";

      const opts = [`<option value="">— Empty Hardpoint —</option>`];
      for (const w of Object.values(WEAPONS)) {
        if (!isPartUnlocked("weapons", w.id)) continue;
        if (!canWeaponFitSlot(w.size, hp.size)) continue;
        const selAttr = curW === w.id ? "selected" : "";
        opts.push(
          `<option value="${escapeHtml(w.id)}" ${selAttr}>` +
          `[${SLOT_LABELS[w.size]}] ${escapeHtml(w.name)} (${w.weight}t • ${w.powerUse}GW • ${w.damage * (w.pellets || 1)} dmg)</option>`
        );
      }

      block.innerHTML = `
        <div class="slot-head">
          <span>${escapeHtml(hp.label)}</span>
          <span style="color:${col};">${SLOT_LABELS[hp.size]} MAX</span>
        </div>
        <select>${opts.join("")}</select>
      `;
      const selEl = block.querySelector("select");
      selEl.onchange = () => {
        if (!draftMech.weapons) draftMech.weapons = {};
        draftMech.weapons[hp.key] = selEl.value || null;
        forgeDirty = true;
        world.setHangarMech(draftMech);
        renderForgeArea();
        SFX.play("equip");
      };
      listEl.appendChild(block);
    }
  }

  listEl.scrollTop = prevScroll;
}

$("forgeNameInput").addEventListener("input", () => {
  if (!draftMech) return;
  draftMech.name = $("forgeNameInput").value;
  forgeDirty = true;
});
$("forgePaintInput").addEventListener("input", () => {
  if (!draftMech) return;
  draftMech.paint = $("forgePaintInput").value;
  forgeDirty = true;
  world.setHangarMech(draftMech);
});
$("forgeAccentInput").addEventListener("input", () => {
  if (!draftMech) return;
  draftMech.accent = $("forgeAccentInput").value;
  forgeDirty = true;
  world.setHangarMech(draftMech);
});

$("forgeSaveBtn").onclick = () => {
  if (!draftMech) return;
  draftMech.name = $("forgeNameInput").value.trim() || draftMech.name || "Mech Unit";
  forgeDirty = false;
  net.send({ type: "save_mech", mech: draftMech });
};
$("forgeRevertBtn").onclick = () => {
  const sel = getSelectedMech();
  if (!sel) return;
  draftMech = JSON.parse(JSON.stringify(sel));
  forgeDirty = false;
  world.setHangarMech(draftMech);
  renderForgeArea();
  addToast("Reverted unsaved Forge edits.", "#94a3b8");
};

// ==================== CYBER ARMORY SHOP ====================
function setShopCategory(cat) {
  shopCategory = cat;
  $("shopCatAll").className       = cat === "all"       ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatLegs").className      = cat === "legs"      ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatTorsos").className    = cat === "torsos"    ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatShoulders").className = cat === "shoulders" ? "btn btn-cyan btn-sm" : "btn btn-sm";
  $("shopCatWeapons").className   = cat === "weapons"   ? "btn btn-cyan btn-sm" : "btn btn-sm";
  renderShopArea();
}
$("shopCatAll").onclick       = () => setShopCategory("all");
$("shopCatLegs").onclick      = () => setShopCategory("legs");
$("shopCatTorsos").onclick    = () => setShopCategory("torsos");
$("shopCatShoulders").onclick = () => setShopCategory("shoulders");
$("shopCatWeapons").onclick   = () => setShopCategory("weapons");

function renderShopArea() {
  if (!profile) return;
  const grid = $("shopGrid");
  const prevScroll = grid.scrollTop;
  grid.innerHTML = "";

  const items = [];
  const pushCat = (cat, label, dict) => {
    for (const def of Object.values(dict)) {
      if ((def.cost || 0) <= 0) continue; // Starter gear is already unlocked
      items.push({ cat, label, def });
    }
  };
  if (shopCategory === "all" || shopCategory === "legs")      pushCat("legs", "LEGS", LEGS);
  if (shopCategory === "all" || shopCategory === "torsos")    pushCat("torsos", "TORSO CORE", TORSOS);
  if (shopCategory === "all" || shopCategory === "shoulders") pushCat("shoulders", "SHOULDER", SHOULDERS);
  if (shopCategory === "all" || shopCategory === "weapons")   pushCat("weapons", "WEAPON", WEAPONS);

  const cr = profile.credits || 0;
  for (const item of items) {
    const { cat, label, def } = item;
    const owned = isPartUnlocked(cat, def.id);
    const canAfford = cr >= def.cost;

    let specs = "";
    if (cat === "legs")      specs = `Max ${def.maxWeight}t • Speed ${def.speed} • HP +${def.hp} • Arm +${def.armor}`;
    else if (cat === "torsos")    specs = `Energy +${def.powerOut}GW • Wt ${def.weight}t • Top: ${def.topSlot ? SLOT_LABELS[def.topSlot] : "None"}`;
    else if (cat === "shoulders") specs = `Slots: ${(def.slots || []).map((s) => SLOT_LABELS[s]).join(" + ")} • Wt ${def.weight}t • Pwr -${def.powerUse}GW`;
    else if (cat === "weapons")   specs = `[${SLOT_LABELS[def.size]}] DMG ${def.damage * (def.pellets || 1)} • Wt ${def.weight}t • Pwr -${def.powerUse}GW`;

    const card = document.createElement("div");
    card.className = "shop-card" + (owned ? " owned" : "");
    card.innerHTML = `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <span class="muted" style="font-size:0.62rem; font-weight:900;">${label}</span>
          <span style="font-size:0.74rem; font-weight:900; color:#facc15;">${owned ? "OWNED" : `⚡ ${def.cost} CR`}</span>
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

// ==================== MATCHMAKING QUEUE CONTROLS ====================
$("deployQueueBtn").onclick = () => {
  SFX.unlock();
  if (forgeDirty && draftMech) {
    draftMech.name = $("forgeNameInput").value.trim() || draftMech.name;
    forgeDirty = false;
    net.send({ type: "save_mech", mech: draftMech });
  }
  net.send({
    type: "queue_join",
    mode: $("modeSelect").value,
    mapPref: $("mapSelect").value
  });
};
$("queueCancelBtn").onclick = () => net.send({ type: "queue_cancel" });
$("queueForceBtn").onclick  = () => net.send({ type: "queue_force_start" });
// ==================== BATTLE POINTER LOCK & HITMARKER ====================
function isBattleModalOpen() {
  return redeployOpen || matchEnded || isVisible("redeployOverlay") || isVisible("matchEndOverlay");
}

function updateBattlePointerUI() {
  const canAim = inBattle && Boolean(latestFrame?.myAlive) && !isBattleModalOpen();
  $("crosshair").classList.toggle("hidden", !canAim);
  $("lockPrompt").classList.toggle("hidden", !canAim || pointerLocked);
}

function tryRelockPointer() {
  if (!inBattle || !latestFrame?.myAlive || isBattleModalOpen() || pointerLocked) return;
  if (!canvas.requestPointerLock) return;
  try {
    const res = canvas.requestPointerLock();
    if (res && typeof res.catch === "function") res.catch(() => {});
  } catch (e) {}
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (!pointerLocked) {
    keys.firePrimary = false;
    keys.fireAll = false;
  }
  updateBattlePointerUI();
});

function flashHitmarker(killed, armorHit) {
  const hm = $("hitmarker");
  if (!hm) return;
  hm.style.borderColor = killed ? "#facc15" : armorHit ? "#38bdf8" : "#fb7185";
  hm.style.opacity = "1";
  clearTimeout(hitmarkerTimer);
  hitmarkerTimer = setTimeout(() => { hm.style.opacity = "0"; }, killed ? 180 : 95);
}

// ==================== BATTLE HUD, RADAR, REDEPLOY & SCOREBOARD ====================
function updateBattleHud(f) {
  $("scoreBlueTxt").textContent = String(f.scores?.blue ?? 0);
  $("scoreRedTxt").textContent  = String(f.scores?.red ?? 0);
  $("mechsBlueTxt").textContent = `BLUE • ${f.blueMechsLeft ?? 0} MECHS`;
  $("mechsRedTxt").textContent  = `RED • ${f.redMechsLeft ?? 0} MECHS`;
  $("matchTimerTxt").textContent = formatMMSS(f.remainingSec);

  // Capture Sectors strip (Domination mode)
  const strip = $("sectorStrip");
  if (f.mode === "domination" && Array.isArray(f.sectors) && f.sectors.length > 0) {
    const sSig = f.sectors.map((s) => `${s.id}:${s.owner}:${s.contested ? 1 : 0}`).join("|");
    if (sSig !== lastSectorSig) {
      lastSectorSig = sSig;
      strip.innerHTML = f.sectors.map((s) => {
        const cls = "sec-pill"
          + (s.owner === "blue" ? " blue" : s.owner === "red" ? " red" : "")
          + (s.contested ? " contested" : "");
        return `<div class="${cls}">${escapeHtml(s.label)}</div>`;
      }).join("");
    }
    strip.classList.remove("hidden");
  } else {
    strip.classList.add("hidden");
  }

  // Vitals & Weapons when alive; Spectator bar when dead
  const myMech = f.myAlive ? (f.mechs || []).find((m) => m.id === myParticipantId) : null;
  $("vitalsHud").classList.toggle("hidden", !myMech);
  $("weaponsHud").classList.toggle("hidden", !myMech);

  if (myMech) {
    $("vitalsMechName").textContent = myMech.build?.name || "MECH";
    $("vitalsKdaTxt").textContent = `${f.myKills || 0}K / ${f.myDeaths || 0}D / ${f.myCaptures || 0}C`;

    const arPct = Math.max(0, Math.min(100, Math.round((myMech.armor / Math.max(1, myMech.maxArmor)) * 100)));
    $("hudArmorTxt").textContent = `${myMech.armor} / ${myMech.maxArmor}`;
    $("hudArmorFill").style.width = `${arPct}%`;

    const hpPct = Math.max(0, Math.min(100, Math.round((myMech.hp / Math.max(1, myMech.maxHp)) * 100)));
    $("hudHpTxt").textContent = `${myMech.hp} / ${myMech.maxHp}`;
    $("hudHpFill").style.width = `${hpPct}%`;

    const fuelPct = Math.max(0, Math.min(100, Math.round(((f.myFuel || 0) / Math.max(1, f.myMaxFuel || 100)) * 100)));
    $("hudFuelFill").style.width = `${fuelPct}%`;

    if ((f.myDashCdMs || 0) > 0) {
      $("hudDashTxt").style.color = "#facc15";
      $("hudDashTxt").textContent = `DASH ${(f.myDashCdMs / 1000).toFixed(1)}s`;
    } else {
      $("hudDashTxt").style.color = "#4ade80";
      $("hudDashTxt").textContent = "DASH [SHIFT] READY";
    }
    // Homing Missile 1.0s Lock-On Indicator
    const lockHud = $("missileLockHud");
    const lockProg = Number(f.myLockProgress || 0);
    if (f.myHasHoming && lockProg > 0.02) {
      const locked = lockProg >= 1.0;
      const tName = f.myLockTargetName || "TARGET";
      lockHud.classList.remove("hidden");
      lockHud.classList.toggle("locked", locked);
      $("missileLockTxt").textContent = locked
        ? `LOCKED: ${tName} — FIRE!`
        : `LOCKING: ${tName} (${Math.round(lockProg * 100)}%)`;
      $("missileLockFill").style.width = `${Math.min(100, Math.round(lockProg * 100))}%`;
      if (locked && !wasMissileLocked) SFX.play("hit_armor", 0.55);
      wasMissileLocked = locked;
    } else {
      lockHud.classList.add("hidden");
      wasMissileLocked = false;
    }
    // Weapon hardpoints list
    const wList = f.myWeapons || [];
    const wSig = wList.map((w) => `${w.slotKey}:${w.ammo}:${Math.ceil(w.reloadMs / 150)}`).join("|");
    if (wSig !== lastWeaponsSig) {
      lastWeaponsSig = wSig;
      $("weaponsList").innerHTML = wList.map((w) => {
        const reloading = w.reloadMs > 0;
        const ammoStr = reloading
          ? `RELOAD ${(w.reloadMs / 1000).toFixed(1)}s`
          : `${w.ammo} / ${w.maxMag}`;
        return `<div class="wpn-row${reloading ? " reloading" : ""}">
          <span><b style="color:#38bdf8;">[${escapeHtml(w.slotKey)}]</b> ${escapeHtml(w.name)}</span>
          <span>${ammoStr}</span>
        </div>`;
      }).join("");
    }
    hideEl("spectateBar");
  } else if (!matchEnded) {
    hideEl("missileLockHud");
    wasMissileLocked = false;
    const showSpec = !redeployOpen;
    $("spectateBar").classList.toggle("hidden", !showSpec);
    if (showSpec) {
      $("spectateNameTxt").textContent = f.spectateName || "Arena Overview";
      const hasReady = (f.myFleet || []).some((m) => m.status === "ready");
      const deployBtn = $("specDeployBtn");
      deployBtn.disabled = !hasReady;
      deployBtn.textContent = hasReady ? "Deploy Mech" : (f.mode === "tdm" ? "Repairing..." : "No Mechs Left");
    }
  }

  updateBattlePointerUI();
}

function drawBattleRadar(f) {
  if (!f) return;
  const size = radarCanvas.width || 156;
  const half = MT_CONFIG.arenaHalfSize;
  const mapDef = MAPS[battleMapId] || MAPS.neo_foundry;
  const toR = (wx, wz) => ({
    x: ((wx + half) / (half * 2)) * size,
    y: ((wz + half) / (half * 2)) * size
  });

  radarCtx.clearRect(0, 0, size, size);
  radarCtx.fillStyle = "#060d19";
  radarCtx.fillRect(0, 0, size, size);

  // Subtle tactical grid
  radarCtx.strokeStyle = "rgba(56, 189, 248, 0.12)";
  radarCtx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    radarCtx.beginPath(); radarCtx.moveTo(p, 0); radarCtx.lineTo(p, size); radarCtx.stroke();
    radarCtx.beginPath(); radarCtx.moveTo(0, p); radarCtx.lineTo(size, p); radarCtx.stroke();
  }

  // Obstacles
  radarCtx.fillStyle = "rgba(148, 163, 184, 0.24)";
  for (const o of (mapDef.obstacles || [])) {
    const pt = toR(o.x, o.z);
    const rw = Math.max(2, (o.w / (half * 2)) * size);
    const rd = Math.max(2, (o.d / (half * 2)) * size);
    radarCtx.fillRect(pt.x - rw * 0.5, pt.y - rd * 0.5, rw, rd);
  }

  // Sectors
  if (f.mode === "domination") {
    for (const s of (f.sectors || [])) {
      const pt = toR(s.x, s.z);
      radarCtx.strokeStyle = s.contested ? "#facc15" : s.owner === "blue" ? "#38bdf8" : s.owner === "red" ? "#fb7185" : "#94a3b8";
      radarCtx.lineWidth = 1.6;
      radarCtx.beginPath();
      radarCtx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
      radarCtx.stroke();
    }
  }

  // Mechs
  for (const m of (f.mechs || [])) {
    const pt = toR(m.x, m.z);
    if (m.id === myParticipantId) {
      const ang = Math.atan2(-Math.cos(aimYaw), -Math.sin(aimYaw));
      radarCtx.save();
      radarCtx.translate(pt.x, pt.y);
      radarCtx.rotate(ang);
      radarCtx.fillStyle = "#facc15";
      radarCtx.beginPath();
      radarCtx.moveTo(5.5, 0);
      radarCtx.lineTo(-4, -3.5);
      radarCtx.lineTo(-4, 3.5);
      radarCtx.closePath();
      radarCtx.fill();
      radarCtx.restore();
    } else {
      radarCtx.fillStyle = m.team === myTeam ? "#38bdf8" : "#f43f5e";
      radarCtx.beginPath();
      radarCtx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
      radarCtx.fill();
    }
  }
}

function openRedeployModal() {
  redeployOpen = true;
  lastRedeploySig = "";
  hideEl("spectateBar");
  showEl("redeployOverlay");
  if (latestFrame) renderRedeployModal(latestFrame);
  updateBattlePointerUI();
}

function renderRedeployModal(f) {
  const fleet = f.myFleet || [];
  const sig = fleet.map((m) => `${m.index}:${m.status}:${m.cooldownSec}`).join("|");
  if (sig === lastRedeploySig) return;
  lastRedeploySig = sig;

  const grid = $("redeployGrid");
  grid.innerHTML = "";

  for (const m of fleet) {
    const ready = m.status === "ready";
    const cd = m.status === "cooldown";
    const card = document.createElement("div");
    card.className = "redeploy-card" + (!ready ? " disabled" : "");

    const badgeCls = ready ? "badge-ok" : cd ? "badge-cd" : "badge-err";
    const badgeTxt = ready ? "READY" : cd ? `REPAIR ${m.cooldownSec}s` : "DESTROYED";
    const btnTxt = ready ? "Deploy Unit" : cd ? `Wait ${m.cooldownSec}s` : "Lost in Battle";

    card.innerHTML = `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
          <strong style="font-size:0.84rem; color:#f8fafc;">${escapeHtml(m.name)}</strong>
          <span class="badge ${badgeCls}">${badgeTxt}</span>
        </div>
        <div class="muted" style="font-size:0.69rem;">${escapeHtml(m.legsName)} • ${escapeHtml(m.torsoName)}</div>
      </div>
      <button class="btn ${ready ? "btn-green" : ""}" ${!ready ? "disabled" : ""}>${btnTxt}</button>
    `;
    if (ready) {
      card.querySelector("button").onclick = () => net.send({ type: "deploy_mech", mechIndex: m.index });
    }
    grid.appendChild(card);
  }
}

$("redeploySpectateBtn").onclick = () => {
  redeployOpen = false;
  hideEl("redeployOverlay");
  if (latestFrame && !latestFrame.myAlive && !matchEnded) {
    showEl("spectateBar");
    updateBattleHud(latestFrame);
  }
  updateBattlePointerUI();
};
$("redeployHangarBtn").onclick = () => net.send({ type: "leave_match" });
$("specPrevBtn").onclick       = () => net.send({ type: "spectate_cycle", dir: -1 });
$("specNextBtn").onclick       = () => net.send({ type: "spectate_cycle", dir: 1 });
$("specDeployBtn").onclick     = () => openRedeployModal();
$("specHangarBtn").onclick     = () => net.send({ type: "leave_match" });
$("battleLeaveBtn").onclick    = () => net.send({ type: "leave_match" });

function toggleMuteAll() {
  const m = SFX.toggleMute();
  $("hangarMuteBtn").textContent = m ? "Muted" : "SFX";
  $("battleMuteBtn").textContent = m ? "Muted" : "SFX";
}
$("hangarMuteBtn").onclick = toggleMuteAll;
$("battleMuteBtn").onclick = toggleMuteAll;

function renderMatchEndModal(msg) {
  const titleEl = $("endResultTitle");
  if (msg.won) {
    titleEl.textContent = "VICTORY";
    titleEl.style.color = "#4ade80";
  } else if (msg.draw) {
    titleEl.textContent = "DRAW";
    titleEl.style.color = "#facc15";
  } else {
    titleEl.textContent = "DEFEAT";
    titleEl.style.color = "#fb7185";
  }
  $("endResultReason").textContent = msg.reason || "Battle Concluded";
  $("endScoreLine").innerHTML = `<span style="color:#38bdf8;">BLUE ${msg.scores?.blue ?? 0}</span> — <span style="color:#fb7185;">${msg.scores?.red ?? 0} RED</span>`;
  $("endRewardTxt").textContent = `+${msg.rewardCredits || 0} Credits Earned`;

  const tbody = $("matchEndTableBody");
  tbody.innerHTML = (msg.scoreboard || []).map((r) => `
    <tr class="${r.team === "blue" ? "team-blue" : "team-red"}">
      <td><b>${escapeHtml(r.name)}</b></td>
      <td style="color:${r.team === "blue" ? "#38bdf8" : "#fb7185"}; font-weight:800;">${r.team.toUpperCase()}</td>
      <td>${r.kills}</td>
      <td>${r.deaths}</td>
      <td>${r.captures}</td>
      <td>${r.damage}</td>
    </tr>
  `).join("");

  showEl("matchEndOverlay");
}

$("endReturnHangarBtn").onclick = () => net.send({ type: "leave_match" });

// ==================== INPUT CONTROLS (WASD • SPACE JET • SHIFT DASH • MOUSE FIRE) ====================
window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.jump = keys.firePrimary = keys.fireAll = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inBattle || !latestFrame?.myAlive || isBattleModalOpen()) return;
  SFX.unlock();
  if (!pointerLocked) {
    tryRelockPointer();
    return;
  }
  if (e.button === 0) keys.firePrimary = true;
  if (e.button === 2) keys.fireAll = true;
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) keys.firePrimary = false;
  if (e.button === 2) keys.fireAll = false;
});

window.addEventListener("mousemove", (e) => {
  if (!inBattle || !pointerLocked || !latestFrame?.myAlive || isBattleModalOpen()) return;
  aimYaw = wrapAngle(aimYaw - e.movementX * 0.0024);
  aimPitch = Math.max(-0.82, Math.min(0.82, aimPitch - e.movementY * 0.0021));
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (!inBattle) return;
  SFX.unlock();

  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup")    keys.up = true;
  if (k === "s" || k === "arrowdown")  keys.down = true;
  if (k === "a" || k === "arrowleft")  keys.left = true;
  if (k === "d" || k === "arrowright") keys.right = true;
  if (e.code === "Space") {
    e.preventDefault();
    if (!keys.jump && !e.repeat && latestFrame?.myAlive) SFX.play("jump", 0.65);
    keys.jump = true;
  }
  if (e.key === "Shift" && !e.repeat && latestFrame?.myAlive) {
    pendingDash = true;
  }
  if (k === "r" && !e.repeat && latestFrame?.myAlive) {
    pendingReload = true;
    SFX.play("reload", 0.6);
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup")    keys.up = false;
  if (k === "s" || k === "arrowdown")  keys.down = false;
  if (k === "a" || k === "arrowleft")  keys.left = false;
  if (k === "d" || k === "arrowright") keys.right = false;
  if (e.code === "Space") keys.jump = false;
});

// Send live controls to server at 20 Hz
setInterval(() => {
  if (!inBattle || !latestFrame?.myAlive || isBattleModalOpen()) return;
  net.send({
    type: "match_input",
    up: keys.up,
    down: keys.down,
    left: keys.left,
    right: keys.right,
    jump: keys.jump,
    dash: pendingDash,
    reload: pendingReload,
    firePrimary: keys.firePrimary,
    fireAll: keys.fireAll,
    yaw: aimYaw,
    pitch: aimPitch
  });
  pendingDash = false;
  pendingReload = false;
}, 50);

// ==================== MAIN RENDER LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (joined && !inBattle) {
    world.renderHangar(nowMs, dt);
    return;
  }

  if (inBattle && latestFrame) {
    const moving = latestFrame.myAlive && !isBattleModalOpen() && (keys.up || keys.down || keys.left || keys.right);
    if (moving) {
      stepAccum += dt;
      if (stepAccum >= 0.42) {
        stepAccum = 0;
        SFX.play("step", 0.45);
      }
    }

    const camRes = world.renderBattle(nowMs, dt, latestFrame, myParticipantId, aimYaw, aimPitch);
    if (camRes?.camPos && camRes?.camFwd) {
      SFX.updateListener(
        camRes.camPos.x, camRes.camPos.y, camRes.camPos.z,
        camRes.camFwd.x, camRes.camFwd.y, camRes.camFwd.z
      );
    }

    if ((nowMs - lastRadarMs) >= 100) {
      lastRadarMs = nowMs;
      drawBattleRadar(latestFrame);
    }
  }
}

requestAnimationFrame(animate);
