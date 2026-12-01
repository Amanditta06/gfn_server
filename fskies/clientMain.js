// =========================================================================
// fskies/clientMain.js — Frontierless Skies Main Controller & UI
// Phase 1 + Phase 2: Surface Survival • Seamless Atmospheric Transitions
// 6DOF Space Flight • Asteroid Mining • Faction Space Stations
// =========================================================================

import {
  ELEMENTS,
  ELEMENT_ORDER,
  FACTIONS,
  SHIP_REPAIRS,
  SHIP_UPGRADES,
  OPENING_LORE,
  QUESTS
} from "./universeGen.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D } from "./clientWorld.js";
import { createSpace3D } from "./clientSpace.js";

const planetCanvas = document.getElementById("gameCanvas");
const spaceCanvas  = document.getElementById("spaceCanvas");
const xhEl         = document.getElementById("crosshair");
const atmoVeil     = document.getElementById("atmoVeil");
const atmoTitle    = document.getElementById("atmoVeilTitle");
const atmoSub      = document.getElementById("atmoVeilSub");

const world = createWorld3D(planetCanvas);
const space = createSpace3D(spaceCanvas);

// ==================== RUNTIME STATE ====================
let authMode = "login";
let joined = false;
let savedNick = "", savedPass = "";
let profile = null;
let curSystem = null;
let curPlanet = null;
let seasonSeed = "";
let stationOwner = null;
let elementPrices = { H: 12, C: 10, O: 10, Si: 14, Fe: 16, Cu: 28, Li: 42, Ti: 55, U: 85 };
let timeOfDay = 0.36;

let sceneMode = "planet";   // "planet" | "space"
let transitionState = null; // null | "launching" | "reentering"
let launchCamLift = 0;

let activeMode = "mine";    // mine | dig | raise | blaster | build
let camMode = "third";      // third | first
let camAngle = -Math.PI * 0.5;
let aimPitch = -0.15;
let pointerLocked = false;
let mouseDown = false;
let rightDragging = false, lastDragX = 0, lastDragY = 0;

const keys = { up: false, down: false, left: false, right: false, sprint: false };
const pl = { x: 10, y: 0, z: 20, a: -Math.PI * 0.5, tx: 10, ty: 0, tz: 20, ta: -Math.PI * 0.5, spd: 0 };

let currentTarget = null;
let lastSpaceInfo = null;
let primaryContextFn = null;
let lastActionSig = "";
let lastToolFireMs = 0;
let lastFrameMs = performance.now();
let lastSkyMs = 0;
let stepAccum = 0;

try { document.getElementById("nickInput").value = localStorage.getItem("fskies_nick") || ""; } catch (e) {}

function getActiveCanvas() {
  return sceneMode === "space" ? spaceCanvas : planetCanvas;
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[m]));
}

function addFeed(text, color = "#38bdf8") {
  const el = document.createElement("div");
  el.className = "feed-item";
  el.style.color = color;
  el.textContent = text;
  document.getElementById("feed").appendChild(el);
  setTimeout(() => el.remove(), 4600);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
function lerpAngle(a, b, t) { return wrapAngle(a + wrapAngle(b - a) * t); }

// ==================== SEAMLESS ATMOSPHERIC TRANSITIONS (NMS STYLE) ====================
function showAtmoVeil(title, sub, innerCol, outerCol) {
  atmoTitle.textContent = title;
  atmoSub.textContent = sub;
  atmoVeil.style.background = `radial-gradient(circle at center, ${innerCol}, ${outerCol})`;
  atmoVeil.classList.add("active");
}

function hideAtmoVeil() {
  atmoVeil.classList.remove("active");
}

function beginLaunchToSpace() {
  if (transitionState || sceneMode !== "planet" || !profile) return;
  const canLaunch = profile.ship.repairs.thrusters && profile.ship.repairs.hull && profile.ship.repairs.pulse;
  if (!canLaunch) {
    addFeed("🔧 Repair Launch Thrusters, Hull & Orbital Pulse Engine before takeoff!", "#f87171");
    return;
  }
  if ((profile.ship.fuel || 0) < 8) {
    addFeed("⛽ Need at least 8 Hydrogen fuel to break atmosphere! Refuel with H.", "#38bdf8");
    return;
  }

  closeModals();
  transitionState = "launching";
  launchCamLift = 0;
  SFX.play("launch");

  const skyHex = curPlanet?.biome?.skyDay || "#67b7f7";
  showAtmoVeil(
    "BREAKING ATMOSPHERE",
    `Departing ${curPlanet ? curPlanet.name : "Surface"} — Engaging 6DOF Orbital Drive`,
    skyHex,
    "#061326"
  );

  setTimeout(() => {
    net.send({ type: "launch_to_space" });
  }, 720);
}

function beginAtmosphericReentry(planetData) {
  if (transitionState || sceneMode !== "space" || !planetData) return;
  transitionState = "reentering";
  mouseDown = false;
  SFX.play("reentry");

  const skyHex = planetData.biome?.skyDay || "#67b7f7";
  showAtmoVeil(
    `ENTERING ATMOSPHERE — ${planetData.name.toUpperCase()}`,
    `${planetData.biome.name} • Heat Shield Active`,
    "rgba(251, 146, 60, 0.90)",
    skyHex
  );

  setTimeout(() => {
    net.send({ type: "land_planet", planetIdx: planetData.planetIdx });
  }, 760);
}

function applySceneVisibility(mode) {
  sceneMode = mode;
  const isSpace = mode === "space";
  planetCanvas.classList.toggle("hidden", isSpace);
  spaceCanvas.classList.toggle("hidden", !isSpace);
  document.getElementById("hotbarWrap").classList.toggle("hidden", isSpace || !joined);
  document.getElementById("spaceHud").classList.toggle("hidden", !isSpace || !joined);
  document.getElementById("batBarRow").classList.toggle("hidden", isSpace);
  document.getElementById("camModeBtn").classList.toggle("hidden", isSpace);
  document.getElementById("rechargeBtn").textContent = isSpace ? "⛽ Refuel [R]" : "🔋 Charge [R]";
  if (isSpace) document.getElementById("stormBanner").classList.add("hidden");
  lastActionSig = "";
}

// ==================== POINTER LOCK & MODALS ====================
const MODAL_IDS = ["invOverlay", "questOverlay", "shipOverlay", "stationOverlay"];

function isModalOpen() {
  if (!document.getElementById("loginOverlay").classList.contains("hidden")) return true;
  for (const id of MODAL_IDS) {
    if (!document.getElementById(id).classList.contains("hidden")) return true;
  }
  return false;
}

function releasePointerLock() {
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
}

function requestPointerLock() {
  if (!joined || isModalOpen()) return;
  const target = getActiveCanvas();
  if (document.pointerLockElement !== target && target.requestPointerLock) {
    try { target.requestPointerLock(); } catch (e) {}
  }
}

function updateLockUI() {
  const active = joined && !isModalOpen();
  xhEl.classList.toggle("hidden", !active);
  document.getElementById("lockPrompt").classList.toggle("hidden", !active || pointerLocked);
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = (document.pointerLockElement === planetCanvas || document.pointerLockElement === spaceCanvas);
  updateLockUI();
});

function closeModals() {
  for (const id of MODAL_IDS) document.getElementById(id).classList.add("hidden");
  updateLockUI();
}

function openModal(id, renderFn) {
  keys.up = keys.down = keys.left = keys.right = keys.sprint = mouseDown = rightDragging = false;
  releasePointerLock();
  closeModals();
  if (renderFn) renderFn();
  document.getElementById(id).classList.remove("hidden");
  updateLockUI();
}

document.querySelectorAll("[data-close-modal]").forEach((btn) => { btn.onclick = closeModals; });

// ==================== NETWORKING ====================
const net = createNetClient({
  onOpen: () => {
    document.getElementById("connStatus").textContent = "Connected! Sign in or start a new expedition.";
  },
  onClose: () => {
    document.getElementById("authSubmitBtn").disabled = true;
    if (joined) addFeed("Telemetry link lost. Reconnecting...", "#f87171");
  },
  onMessage: (msg) => {
    if (msg.type === "welcome") {
      if (typeof msg.tod === "number") timeOfDay = msg.tod;
      document.getElementById("authSubmitBtn").disabled = false;
      if (joined && savedNick && savedPass) net.send({ type: "login", name: savedNick, password: savedPass });
    }
    else if (msg.type === "auth_error") {
      const e = document.getElementById("authError");
      e.textContent = msg.message || "Authentication failed.";
      e.classList.remove("hidden");
    }
    else if (msg.type === "auth_ok") {
      joined = true;
      document.getElementById("loginOverlay").classList.add("hidden");
      document.getElementById("hudTopLeft").classList.remove("hidden");
      document.getElementById("hudTopRight").classList.remove("hidden");
      document.getElementById("actionBar").classList.remove("hidden");
      if (msg.isNew) {
        setTimeout(() => openModal("questOverlay", renderQuestModal), 350);
      } else {
        updateLockUI();
      }
    }
    else if (msg.type === "planet_enter") {
      seasonSeed = msg.seasonSeed || seasonSeed;
      curSystem = msg.system;
      curPlanet = msg.planet;
      releasePointerLock();
      applySceneVisibility("planet");
      world.loadPlanet(curPlanet, msg.terrainDeltas, msg.nodes, profile?.ship?.repairs, msg.stormActive);
      world.updateSky(timeOfDay);
      updateStormBanner(Boolean(msg.stormActive));
      updateHud();

      if (transitionState === "reentering") {
        setTimeout(() => { hideAtmoVeil(); transitionState = null; }, 220);
      } else {
        hideAtmoVeil(); transitionState = null;
      }
      updateLockUI();
    }
    else if (msg.type === "space_enter") {
      seasonSeed = msg.seasonSeed || seasonSeed;
      curSystem = msg.system;
      stationOwner = msg.stationOwner || null;
      if (msg.elementPrices) elementPrices = msg.elementPrices;
      releasePointerLock();
      applySceneVisibility("space");
      space.loadSystem(seasonSeed, curSystem, msg.asteroids, msg.spawnPlanetIdx || 0);
      updateHud();

      if (transitionState === "launching") {
        setTimeout(() => { hideAtmoVeil(); transitionState = null; launchCamLift = 0; }, 220);
      } else {
        hideAtmoVeil(); transitionState = null; launchCamLift = 0;
      }
      updateLockUI();
    }
    else if (msg.type === "profile_sync") {
      const prevRep = profile ? JSON.stringify(profile.ship?.repairs) : "";
      profile = msg;
      world.setLocalSuit(profile.suit);
      if (JSON.stringify(profile.ship?.repairs) !== prevRep) {
        world.updateShipRepairs(profile.ship?.repairs);
      }
      updateHud();
      if (!document.getElementById("invOverlay").classList.contains("hidden")) renderInvModal();
      if (!document.getElementById("questOverlay").classList.contains("hidden")) renderQuestModal();
      if (!document.getElementById("shipOverlay").classList.contains("hidden")) renderShipModal();
      if (!document.getElementById("stationOverlay").classList.contains("hidden")) renderStationModal();
    }
    else if (msg.type === "frame") {
      if (typeof msg.tod === "number") timeOfDay = msg.tod;
      pl.tx = msg.x; pl.ty = msg.y; pl.tz = msg.z; pl.ta = msg.a; pl.spd = msg.spd || 0;
      if (profile) {
        profile.hp = msg.hp; profile.shield = msg.sh; profile.battery = msg.bat;
        updateBarsOnly();
      }
      world.syncPeers(msg.peers);
      world.syncCreatures(msg.creatures);
    }
    else if (msg.type === "space_frame") {
      if (profile) {
        profile.hp = msg.hp; profile.shield = msg.sh;
        if (profile.ship) profile.ship.fuel = msg.fuel;
        updateBarsOnly();
      }
      space.syncPeers(msg.peers);
    }
    else if (msg.type === "terrain_patch") world.patchTerrain(msg.deltas);
    else if (msg.type === "node_update") world.updateNode(msg.node);
    else if (msg.type === "asteroid_update") space.updateAsteroid(msg.asteroid);
    else if (msg.type === "storm_state") {
      world.setStorm(Boolean(msg.active));
      updateStormBanner(Boolean(msg.active), msg.hazard);
    }
    else if (msg.type === "sfx") SFX.play(msg.k);
    else if (msg.type === "toast") addFeed(msg.text, msg.color);
  }
});
net.connect();

// ==================== AUTH UI ====================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("tabLoginBtn").className = mode === "login" ? "btn btn-cyan" : "btn";
  document.getElementById("tabRegBtn").className = mode === "register" ? "btn btn-cyan" : "btn";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Drop to Surface" : "Begin Expedition";
  document.getElementById("authError").classList.add("hidden");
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
  try { localStorage.setItem("fskies_nick", name); } catch (e) {}
  errEl.classList.add("hidden");
  net.send({ type: authMode, name, password });
}
document.getElementById("authSubmitBtn").onclick = submitAuth;
document.getElementById("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
document.getElementById("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== HUD & MODAL RENDERERS ====================
function updateStormBanner(active, hazard = "") {
  const el = document.getElementById("stormBanner");
  el.classList.toggle("hidden", !active || sceneMode === "space");
  if (active) {
    const hz = hazard || curPlanet?.biome?.hazard || "Atmospheric Storm";
    el.textContent = `🌩 ${hz.toUpperCase()} — Shelter near ship or press [O] to recharge shield`;
  }
}

function updateBarsOnly() {
  if (!profile) return;
  document.getElementById("hpText").textContent = `${profile.hp}/100`;
  document.getElementById("hpFill").style.width = `${Math.max(0, Math.min(100, profile.hp))}%`;
  document.getElementById("shText").textContent = `${profile.shield}/100`;
  document.getElementById("shFill").style.width = `${Math.max(0, Math.min(100, profile.shield))}%`;
  document.getElementById("batText").textContent = `${profile.battery}%`;
  document.getElementById("batFill").style.width = `${Math.max(0, Math.min(100, profile.battery))}%`;

  const tankSpec = SHIP_UPGRADES.fuelTank[profile.ship?.fuelTankLevel || 0] || SHIP_UPGRADES.fuelTank[0];
  const curFuel = Math.round(profile.ship?.fuel || 0);
  document.getElementById("fuelText").textContent = `${curFuel}/${tankSpec.maxFuel}`;
  document.getElementById("fuelFill").style.width = `${Math.max(0, Math.min(100, Math.round((curFuel / tankSpec.maxFuel) * 100)))}%`;
}

function updateHud() {
  if (!profile) return;
  updateBarsOnly();

  if (sceneMode === "space" && curSystem) {
    const fac = FACTIONS[curSystem.faction];
    document.getElementById("planetBadge").textContent = `🚀 DEEP SPACE • ${curSystem.name.toUpperCase()}`;
    document.getElementById("sysSubTag").textContent = `Galaxy #${profile.galaxy} • ${curSystem.planetCount} Planets • ${stationOwner ? `Claimed by ${stationOwner}` : (fac ? fac.name : curSystem.faction)}`;
    document.getElementById("clockPill").textContent = "✦ 6DOF";
  } else if (curPlanet && curSystem) {
    const fac = FACTIONS[curSystem.faction];
    document.getElementById("planetBadge").textContent = `🪐 ${curPlanet.name.toUpperCase()} • ${curPlanet.biome.name.toUpperCase()}`;
    document.getElementById("sysSubTag").textContent = `Galaxy #${profile.galaxy} • ${curSystem.name} (${fac ? fac.name : curSystem.faction})`;
  }

  document.getElementById("creditsText").textContent = `${profile.credits} Cr`;
  document.getElementById("seasonText").textContent = `Season #${profile.seasonId || 1} • ${profile.daysUntilWipe ?? 30}d to wipe`;

  const nextQ = QUESTS.find((q) => !(profile.completedQuests || []).includes(q.id));
  if (nextQ) {
    document.getElementById("questMiniTitle").textContent = `OBJECTIVE: ${nextQ.title}`;
    document.getElementById("questMiniDesc").textContent = nextQ.desc;
  } else {
    document.getElementById("questMiniTitle").textContent = "✦ ALL FRONTIER QUESTS COMPLETE";
    document.getElementById("questMiniDesc").textContent = "Free exploration across the procedural frontier!";
  }
}

function renderInvModal() {
  if (!profile) return;
  const box = document.getElementById("invContent");
  box.innerHTML = "";

  const quickRow = document.createElement("div");
  quickRow.className = "item-row";
  quickRow.innerHTML = `<div><strong>⚡ Suit, Multi-tool &amp; Ship Power</strong><small>Battery: ${profile.battery}% (C/Li) • Shield: ${profile.shield}/100 (O) • Ship Fuel: ${Math.round(profile.ship?.fuel || 0)}</small></div>
    <div style="display:flex; gap:6px; flex-wrap:wrap;">
      ${sceneMode === "planet" ? `<button class="btn btn-purple bC">Battery (2 C)</button><button class="btn btn-cyan bLi">Full (1 Li)</button><button class="btn btn-green bO">Shield (2 O)</button>` : ""}
      <button class="btn btn-gold bFuel">Refuel Ship (H)</button>
    </div>`;
  if (quickRow.querySelector(".bC")) quickRow.querySelector(".bC").onclick = () => net.send({ type: "recharge_tool", element: "C" });
  if (quickRow.querySelector(".bLi")) quickRow.querySelector(".bLi").onclick = () => net.send({ type: "recharge_tool", element: "Li" });
  if (quickRow.querySelector(".bO")) quickRow.querySelector(".bO").onclick = () => net.send({ type: "recharge_shield" });
  quickRow.querySelector(".bFuel").onclick = () => net.send({ type: "refuel_ship" });
  box.appendChild(quickRow);

  const h1 = document.createElement("h3"); h1.textContent = "⚛ Periodic Table Elements"; box.appendChild(h1);
  const grid = document.createElement("div"); grid.className = "elem-grid";
  for (const sym of ELEMENT_ORDER) {
    const e = ELEMENTS[sym];
    const qty = profile.inv?.[sym] || 0;
    const card = document.createElement("div");
    card.className = "elem-card";
    card.style.borderColor = qty > 0 ? e.color : "rgba(255,255,255,0.1)";
    card.innerHTML = `
      <div class="elem-top"><span class="elem-sym" style="color:${e.color}">${e.symbol}</span><span class="elem-num">#${e.atomic}</span></div>
      <div class="elem-qty">${qty} <span style="font-size:0.72rem;color:#cbd5e1;font-weight:700;">${e.name}</span></div>
      <div class="elem-desc"><b>Source:</b> ${e.source}<br/><b>Use:</b> ${e.use}</div>`;
    grid.appendChild(card);
  }
  box.appendChild(grid);

  const bioKeys = Object.keys(profile.bioGoods || {}).filter((k) => (profile.bioGoods[k]?.qty || 0) > 0);
  if (bioKeys.length > 0) {
    const h2 = document.createElement("h3"); h2.textContent = "🧬 Alien Bio-Products (Trade at Space Stations)"; box.appendChild(h2);
    for (const name of bioKeys) {
      const g = profile.bioGoods[name];
      const row = document.createElement("div"); row.className = "item-row";
      row.innerHTML = `<div><strong>🧬 ${escapeHtml(name)} x${g.qty}</strong><small>Base value: ${g.unitValue} Cr each (+25% at Horizon Stations)</small></div>`;
      box.appendChild(row);
    }
  }
}

function renderQuestModal() {
  if (!profile) return;
  const box = document.getElementById("questContent");
  box.innerHTML = "";

  const lore = document.createElement("div");
  lore.className = "lore-box";
  lore.innerHTML = `<h3 style="margin-top:0;color:#38bdf8;">📡 ${OPENING_LORE.title}</h3>` +
    OPENING_LORE.paragraphs.map((p) => `<p style="margin-bottom:7px;">${p}</p>`).join("");
  box.appendChild(lore);

  const h = document.createElement("h3"); h.textContent = "🎯 Expedition Quests"; box.appendChild(h);
  for (const q of QUESTS) {
    const done = (profile.completedQuests || []).includes(q.id);
    const row = document.createElement("div");
    row.className = "item-row";
    row.style.borderColor = done ? "#22c55e" : "rgba(255,255,255,0.1)";
    row.innerHTML = `<div><strong style="color:${done ? "#4ade80" : "#facc15"}">${done ? "✅" : "◎"} ${escapeHtml(q.title)}</strong><small>${escapeHtml(q.desc)}</small></div>
      <span style="font-size:0.75rem;font-weight:800;color:${done ? "#4ade80" : "#94a3b8"}">${done ? "DONE" : `+${q.rewardCredits} Cr`}</span>`;
    box.appendChild(row);
  }
}

function renderShipModal() {
  if (!profile) return;
  const box = document.getElementById("shipContent");
  box.innerHTML = "";

  const canLaunch = profile.ship.repairs.thrusters && profile.ship.repairs.hull && profile.ship.repairs.pulse;
  if (canLaunch) {
    const launchRow = document.createElement("div");
    launchRow.className = "item-row";
    launchRow.style.borderColor = "#4ade80";
    launchRow.innerHTML = `<div><strong style="color:#4ade80;">🚀 Orbital Flight Ready!</strong><small>Launch seamlessly into 6DOF Space (costs 8 Hydrogen fuel). Fly to the Space Station or dive into any planet in this system!</small></div>
      <button class="btn btn-green" ${(profile.ship.fuel || 0) < 8 ? "disabled" : ""}>Launch to Space</button>`;
    launchRow.querySelector("button").onclick = beginLaunchToSpace;
    box.appendChild(launchRow);
  }

  const tankSpec = SHIP_UPGRADES.fuelTank[profile.ship.fuelTankLevel || 0] || SHIP_UPGRADES.fuelTank[0];
  const fuelRow = document.createElement("div");
  fuelRow.className = "item-row";
  fuelRow.style.borderColor = "#38bdf8";
  fuelRow.innerHTML = `<div><strong style="color:#38bdf8;">⛽ Hydrogen Propellant: ${Math.round(profile.ship.fuel || 0)}/${tankSpec.maxFuel}</strong><small>Carried Hydrogen (H): ${profile.inv.H || 0} (1 H = +4 Fuel)</small></div>
    <button class="btn btn-cyan" ${(profile.inv.H || 0) <= 0 || (profile.ship.fuel || 0) >= tankSpec.maxFuel ? "disabled" : ""}>Refuel (H)</button>`;
  fuelRow.querySelector("button").onclick = () => net.send({ type: "refuel_ship" });
  box.appendChild(fuelRow);

  const h1 = document.createElement("h3"); h1.textContent = "🔧 Subsystem Repairs"; box.appendChild(h1);
  for (const r of SHIP_REPAIRS) {
    const fixed = Boolean(profile.ship.repairs[r.id]);
    const costHtml = Object.entries(r.cost).map(([sym, qty]) => {
      const have = profile.inv[sym] || 0;
      const col = have >= qty ? "#4ade80" : "#fca5a5";
      return `<span style="color:${col};font-weight:800;">${sym}: ${have}/${qty}</span>`;
    }).join(" • ");

    const row = document.createElement("div"); row.className = "item-row";
    row.style.borderColor = fixed ? "#22c55e" : "rgba(255,255,255,0.1)";
    row.innerHTML = `<div><strong>${fixed ? "✅" : "🔧"} ${escapeHtml(r.name)}</strong><small>${escapeHtml(r.desc)}<br/>${fixed ? "<span style='color:#4ade80;'>Operational</span>" : costHtml}</small></div>
      <button class="btn ${fixed ? "btn-green" : "btn-gold"}" ${fixed ? "disabled" : ""}>${fixed ? "Repaired" : "Repair"}</button>`;
    if (!fixed) row.querySelector("button").onclick = () => net.send({ type: "repair_ship", partId: r.id });
    box.appendChild(row);
  }
}

function renderStationModal() {
  if (!profile || !curSystem) return;
  const fac = FACTIONS[curSystem.faction] || FACTIONS.horizon;
  document.getElementById("stationTitle").textContent = `🛰 ${curSystem.name} — ${fac.name} Station`;
  const box = document.getElementById("stationContent");
  box.innerHTML = "";

  const perkText = curSystem.faction === "deepcore"
    ? "DeepCore Mining Perk: +20% Credits when selling Fe, Cu, Ti & Si!"
    : curSystem.faction === "horizon"
      ? "Horizon Exploration Perk: +25% Credits when selling Alien Bio-Products!"
      : curSystem.faction === "aegis"
        ? "Aegis Tech Perk: -20% Element cost on Hyperdrive & Fuel Tank upgrades!"
        : "Outlaw Pirate Station.";

  const pIntro = document.createElement("p");
  pIntro.innerHTML = `Credits: <b style="color:#facc15;">${profile.credits} Cr</b> • <span style="color:${fac.color};font-weight:700;">${perkText}</span>`;
  box.appendChild(pIntro);

  // 1. Station Full Service
  const tankSpec = SHIP_UPGRADES.fuelTank[profile.ship.fuelTankLevel || 0] || SHIP_UPGRADES.fuelTank[0];
  const missFuel = Math.max(0, Math.ceil(tankSpec.maxFuel - (profile.ship.fuel || 0)));
  const svcCost = Math.max(25, missFuel * 2);
  const svcRow = document.createElement("div"); svcRow.className = "item-row"; svcRow.style.borderColor = "#38bdf8";
  svcRow.innerHTML = `<div><strong>🛰 Full Dock Service (100% Fuel, Suit &amp; Battery)</strong><small>Current Fuel: ${Math.round(profile.ship.fuel || 0)}/${tankSpec.maxFuel}</small></div>
    <button class="btn btn-cyan" ${profile.credits < svcCost ? "disabled" : ""}>Service (${svcCost} Cr)</button>`;
  svcRow.querySelector("button").onclick = () => net.send({ type: "station_service" });
  box.appendChild(svcRow);

  // 2. Starship Upgrades (Hyperdrive & Fuel Tank)
  const hUp = document.createElement("h3"); hUp.textContent = "🚀 Starship Propulsion & Fuel Upgrades"; box.appendChild(hUp);
  const disc = curSystem.faction === "aegis" ? 0.8 : 1.0;

  // Allow repairing Hyperdrive Core directly at the station if still damaged!
  if (!profile.ship.repairs.hyperdrive) {
    const hypRep = SHIP_REPAIRS.find((r) => r.id === "hyperdrive");
    const cHtml = Object.entries(hypRep.cost).map(([sym, q]) => {
      const hv = profile.inv[sym] || 0;
      return `<span style="color:${hv >= q ? "#4ade80" : "#fca5a5"};font-weight:800;">${sym}: ${hv}/${q}</span>`;
    }).join(" • ");
    const rRow = document.createElement("div"); rRow.className = "item-row";
    rRow.innerHTML = `<div><strong>🔧 Repair Base Hyperdrive Core</strong><small>${cHtml}</small></div><button class="btn btn-gold">Repair</button>`;
    rRow.querySelector("button").onclick = () => net.send({ type: "repair_ship", partId: "hyperdrive" });
    box.appendChild(rRow);
  } else {
    const curHLvl = profile.ship.hyperdriveLevel || 1;
    const curH = SHIP_UPGRADES.hyperdrive[curHLvl], nextH = SHIP_UPGRADES.hyperdrive[curHLvl + 1];
    const hRow = document.createElement("div"); hRow.className = "item-row";
    if (!nextH) {
      hRow.innerHTML = `<div><strong>✦ Hyperdrive: <span style="color:#a855f7;">${curH.name}</span> (${curH.warpRangeLy} ly • Intergalactic)</strong><small>Maximum propulsion tier installed!</small></div><button class="btn" disabled>MAX</button>`;
    } else {
      const cHtml = Object.entries(nextH.cost).map(([sym, q]) => {
        const req = Math.max(1, Math.ceil(q * disc));
        const hv = profile.inv[sym] || 0;
        return `<span style="color:${hv >= req ? "#4ade80" : "#fca5a5"};font-weight:800;">${sym}: ${hv}/${req}</span>`;
      }).join(" • ");
      hRow.innerHTML = `<div><strong>✦ Hyperdrive → <span style="color:#a855f7;">${nextH.name}</span> (${nextH.warpRangeLy} ly${nextH.canJumpGalaxy ? " • Galaxy Jump!" : ""})</strong><small>${cHtml}</small></div>
        <button class="btn btn-purple">Install</button>`;
      hRow.querySelector("button").onclick = () => net.send({ type: "station_upgrade_ship", kind: "hyperdrive" });
    }
    box.appendChild(hRow);
  }

  const curTLvl = profile.ship.fuelTankLevel || 0;
  const curT = SHIP_UPGRADES.fuelTank[curTLvl], nextT = SHIP_UPGRADES.fuelTank[curTLvl + 1];
  const tRow = document.createElement("div"); tRow.className = "item-row";
  if (!nextT) {
    tRow.innerHTML = `<div><strong>⛽ Fuel Tank: <span style="color:#38bdf8;">${curT.name}</span></strong><small>Maximum capacity installed!</small></div><button class="btn" disabled>MAX</button>`;
  } else {
    const cHtml = Object.entries(nextT.cost).map(([sym, q]) => {
      const req = Math.max(1, Math.ceil(q * disc));
      const hv = profile.inv[sym] || 0;
      return `<span style="color:${hv >= req ? "#4ade80" : "#fca5a5"};font-weight:800;">${sym}: ${hv}/${req}</span>`;
    }).join(" • ");
    tRow.innerHTML = `<div><strong>⛽ Fuel Tank → <span style="color:#38bdf8;">${nextT.name}</span></strong><small>${cHtml}</small></div>
      <button class="btn btn-cyan">Install</button>`;
    tRow.querySelector("button").onclick = () => net.send({ type: "station_upgrade_ship", kind: "fuelTank" });
  }
  box.appendChild(tRow);

  // 3. Alien Bio-Products Market
  const bioKeys = Object.keys(profile.bioGoods || {}).filter((k) => (profile.bioGoods[k]?.qty || 0) > 0);
  if (bioKeys.length > 0) {
    const hBio = document.createElement("h3"); hBio.textContent = "🧬 Sell Alien Bio-Products"; box.appendChild(hBio);
    const bioMult = curSystem.faction === "horizon" ? 1.25 : 1.0;
    for (const name of bioKeys) {
      const g = profile.bioGoods[name];
      const payout = Math.round(g.qty * g.unitValue * bioMult);
      const row = document.createElement("div"); row.className = "item-row";
      row.innerHTML = `<div><strong>🧬 ${escapeHtml(name)} x${g.qty}</strong><small>Total value: ${payout} Cr${bioMult > 1 ? " (+25% Horizon bonus)" : ""}</small></div>
        <button class="btn btn-green">Sell All (+${payout} Cr)</button>`;
      row.querySelector("button").onclick = () => net.send({ type: "station_sell_bio", name });
      box.appendChild(row);
    }
  }

  // 4. Periodic Table Element Exchange (Buy & Sell)
  const hEx = document.createElement("h3"); hEx.textContent = "⚛ Galactic Periodic Element Exchange"; box.appendChild(hEx);
  for (const sym of ELEMENT_ORDER) {
    const el = ELEMENTS[sym];
    const have = profile.inv?.[sym] || 0;
    const baseP = elementPrices[sym] || 15;
    const isOre = sym === "Fe" || sym === "Cu" || sym === "Ti" || sym === "Si";
    const sellP = Math.round(baseP * (curSystem.faction === "deepcore" && isOre ? 1.2 : 1.0));
    const buyP = Math.ceil(baseP * 1.6);

    const row = document.createElement("div"); row.className = "item-row";
    row.innerHTML = `<div><strong style="color:${el.color}">${el.symbol} — ${el.name} <span style="color:#fff;">(Owned: ${have})</span></strong>
      <small>Sell: ${sellP} Cr/ea • Buy: ${buyP} Cr/ea</small></div>
      <div style="display:flex; gap:5px;">
        <button class="btn btn-gold s5" ${have <= 0 ? "disabled" : ""}>Sell ${Math.min(have, 5) || 5}</button>
        <button class="btn btn-cyan b5" ${profile.credits < buyP * 5 ? "disabled" : ""}>Buy 5 (${buyP * 5} Cr)</button>
      </div>`;
    row.querySelector(".s5").onclick = () => net.send({ type: "station_sell_element", symbol: sym, qty: 5 });
    row.querySelector(".b5").onclick = () => net.send({ type: "station_buy_element", symbol: sym, qty: 5 });
    box.appendChild(row);
  }
}

// ==================== MULTI-TOOL, SPACE CANNONS & CONTEXT ACTIONS ====================
function selectMode(mode) {
  activeMode = mode;
  document.querySelectorAll(".tool-slot").forEach((el) => {
    el.classList.toggle("active", el.dataset.mode === mode);
  });
  if (mode === "build") {
    addFeed("🧱 Free-Snap Minecraft Fabricator activates in Phase 4!", "#38bdf8");
  }
}

document.querySelectorAll(".tool-slot").forEach((el) => { el.onclick = () => selectMode(el.dataset.mode); });

function toggleCamMode() {
  camMode = camMode === "third" ? "first" : "third";
  document.getElementById("camModeBtn").textContent = camMode === "third" ? "[V] 3rd Person" : "[V] 1st Person";
}

document.getElementById("camModeBtn").onclick = toggleCamMode;
document.getElementById("invBtn").onclick = () => openModal("invOverlay", renderInvModal);
document.getElementById("questBtn").onclick = () => openModal("questOverlay", renderQuestModal);
document.getElementById("rechargeBtn").onclick = () => {
  if (sceneMode === "space") net.send({ type: "refuel_ship" });
  else net.send({ type: "recharge_tool" });
};
document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "🔇 Muted" : "🔊 SFX";
};

function fireActiveWeapon(nowMs) {
  if (!joined || isModalOpen() || transitionState) return;

  if (sceneMode === "space") {
    if (nowMs - lastToolFireMs < 200) return;
    lastToolFireMs = nowMs;
    SFX.play("cannon");
    const hit = space.firePulseCannons();
    if (hit && hit.asteroidId) {
      net.send({ type: "space_mine_asteroid", asteroidId: hit.asteroidId });
    }
    return;
  }

  if (!currentTarget || activeMode === "build") return;
  const cooldown = activeMode === "blaster" ? 260 : 195;
  if (nowMs - lastToolFireMs < cooldown) return;

  if (activeMode === "mine" && currentTarget.type === "node" && currentTarget.distance <= 44) {
    lastToolFireMs = nowMs;
    world.spawnBeam(currentTarget.point, 0x38bdf8);
    net.send({ type: "mine_node", nodeId: currentTarget.id });
  } else if ((activeMode === "dig" || activeMode === "raise") && currentTarget.type === "terrain" && currentTarget.distance <= 44) {
    lastToolFireMs = nowMs;
    world.spawnBeam(currentTarget.point, activeMode === "dig" ? 0xf97316 : 0x4ade80);
    net.send({ type: "terrain_edit", mode: activeMode, x: currentTarget.point.x, z: currentTarget.point.z });
  } else if (activeMode === "blaster") {
    lastToolFireMs = nowMs;
    world.spawnBeam(currentTarget.point, 0xe879f9);
    net.send({ type: "blaster_hit", creatureId: currentTarget.type === "creature" ? currentTarget.id : "" });
  }
}

function renderActionBar(actions) {
  primaryContextFn = actions.length > 0 ? actions[0].fn : null;
  const sig = actions.map((a) => `${a.id}:${a.label}`).join("|");
  if (sig === lastActionSig) return;
  lastActionSig = sig;
  const bar = document.getElementById("actionBar");
  bar.innerHTML = "";
  for (const a of actions) {
    const b = document.createElement("button");
    b.className = `btn ${a.cls}`;
    b.textContent = a.label;
    b.onclick = a.fn;
    bar.appendChild(b);
  }
}

function updateSurfaceInspectorAndContext() {
  if (!joined || isModalOpen() || transitionState) return;
  currentTarget = world.raycastCenter(58);
  const insp = document.getElementById("targetInspector");
  const actions = [];

  const distShip = Math.hypot(pl.x, pl.z);
  if (distShip <= 24) {
    const canLaunch = profile && profile.ship.repairs.thrusters && profile.ship.repairs.hull && profile.ship.repairs.pulse;
    actions.push({ id: "ship", label: "[E] 🚀 Starship 'Aether-9'", cls: "btn-gold", fn: () => openModal("shipOverlay", renderShipModal) });
    if (canLaunch) {
      actions.push({ id: "launch_now", label: "[L] 🛫 Launch to Space (8 H)", cls: "btn-green", fn: beginLaunchToSpace });
    }
  }

  if (currentTarget) {
    if (currentTarget.type === "node" && currentTarget.node) {
      const n = currentTarget.node;
      const el = ELEMENTS[n.element];
      insp.textContent = `⛏ ${n.kind.toUpperCase()}: ${el.name} (${el.symbol}) • HP ${Math.round(n.hp)}/${n.maxHp} — Hold Left-Click [1]`;
      xhEl.style.setProperty("--xh-col", el.color);
    } else if (currentTarget.type === "creature" && currentTarget.species) {
      const sp = currentTarget.species;
      insp.textContent = `🐾 ${sp.name} (${sp.hostile ? "HOSTILE" : "Wild"}) • Diet: 2 ${sp.dietElement} → ${sp.produceName}`;
      xhEl.style.setProperty("--xh-col", sp.hostile ? "#ef4444" : "#4ade80");
      if (currentTarget.distance <= 22) {
        const cid = currentTarget.id;
        actions.push({
          id: "feed_" + cid,
          label: `[E] 🐾 Feed ${sp.name} (2 ${sp.dietElement})`,
          cls: "btn-green",
          fn: () => net.send({ type: "feed_creature", creatureId: cid })
        });
      }
    } else if (currentTarget.type === "ship") {
      insp.textContent = "🚀 Starship 'Aether-9' — Press [E] for Repairs/Systems or [L] to Launch";
      xhEl.style.setProperty("--xh-col", "#facc15");
    } else if (currentTarget.type === "terrain") {
      insp.textContent = activeMode === "dig"
        ? "🕳 Surface Soil — Hold Left-Click to excavate Silicate (Si)"
        : activeMode === "raise"
          ? "⛰ Surface Soil — Hold Left-Click to fill/raise mound (uses 2 Si)"
          : "🪨 Planetary Surface — Switch to [2] Dig or [3] Raise to sculpt";
      xhEl.style.setProperty("--xh-col", "rgba(224,242,254,0.9)");
    }
  } else {
    insp.textContent = "Aim crosshair at rocks, alien flora, crystals or terrain";
    xhEl.style.setProperty("--xh-col", "rgba(224,242,254,0.88)");
  }

  renderActionBar(actions);
}

function updateSpaceInspectorAndContext(info) {
  if (!joined || isModalOpen() || !info) return;
  const insp = document.getElementById("targetInspector");
  const actions = [];

  document.getElementById("spaceSpeedTag").textContent = `${info.boosting ? "🔥 PULSE BOOST" : "⚡ THRUST"}: ${info.speed} u/s`;
  const npTxt = info.nearestPlanet ? `🪐 ${info.nearestPlanet.name}: ${info.nearestPlanet.dist} u` : "";
  document.getElementById("spaceNavTag").textContent = `🛰 Station: ${info.distStation} u • ${npTxt}`;

  if (info.nearStation) {
    const isPirate = curSystem && curSystem.faction === "pirates" && !stationOwner;
    if (isPirate) {
      insp.textContent = "☠ Void Corsair Outlaw Station — Hostile (Takeover unlocks in Phase 3)";
      xhEl.style.setProperty("--xh-col", "#ef4444");
    } else {
      insp.textContent = "🛰 Docking Clearance Granted — Press [E] to Dock at Space Station";
      xhEl.style.setProperty("--xh-col", "#4ade80");
      actions.push({
        id: "dock_station",
        label: "[E] 🛰 Dock at Space Station",
        cls: "btn-cyan",
        fn: () => { SFX.play("dock"); openModal("stationOverlay", renderStationModal); }
      });
    }
  } else if (info.nearestPlanet && info.nearestPlanet.dist <= 90) {
    insp.textContent = `🪐 Approaching ${info.nearestPlanet.name} (${info.nearestPlanet.biome}) — Keep flying closer for smooth reentry!`;
    xhEl.style.setProperty("--xh-col", "#facc15");
  } else {
    insp.textContent = "☄ Aim crosshair at floating asteroids & Left-Click to mine periodic elements";
    xhEl.style.setProperty("--xh-col", "#38bdf8");
  }

  renderActionBar(actions);
}

// ==================== INPUT EVENTS ====================
window.addEventListener("resize", () => { world.resize(); space.resize(); });
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.sprint = mouseDown = rightDragging = false;
});

for (const c of [planetCanvas, spaceCanvas]) {
  c.addEventListener("contextmenu", (e) => e.preventDefault());
  c.addEventListener("mousedown", (e) => {
    if (!joined || isModalOpen() || transitionState) return;
    SFX.unlock();
    if (e.button === 2) { rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY; return; }
    if (e.button === 0) {
      if (!pointerLocked) { requestPointerLock(); return; }
      mouseDown = true;
      fireActiveWeapon(performance.now());
    }
  });
}

window.addEventListener("mousemove", (e) => {
  if (!joined || isModalOpen() || transitionState) return;
  let dx = 0, dy = 0;
  if (pointerLocked) {
    dx = e.movementX; dy = e.movementY;
  } else if (rightDragging) {
    dx = (e.clientX - lastDragX) * 2.1;
    dy = (e.clientY - lastDragY) * 2.1;
    lastDragX = e.clientX; lastDragY = e.clientY;
  } else {
    return;
  }

  if (sceneMode === "space") {
    space.applyMouseLook(dx, dy);
  } else {
    camAngle = wrapAngle(camAngle + dx * 0.0026);
    aimPitch = Math.max(-1.05, Math.min(0.95, aimPitch - dy * 0.0024));
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) rightDragging = false;
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.up = true;
  if (k === "s" || k === "arrowdown") keys.down = true;
  if (k === "a" || k === "arrowleft") keys.left = true;
  if (k === "d" || k === "arrowright") keys.right = true;
  if (e.key === "Shift") keys.sprint = true;
  if (!joined) return;

  if (k === "escape") { closeModals(); return; }
  if (e.repeat || transitionState) return;

  if (k === "v" && !isModalOpen() && sceneMode === "planet") toggleCamMode();
  else if (k === "1" && !isModalOpen() && sceneMode === "planet") selectMode("mine");
  else if (k === "2" && !isModalOpen() && sceneMode === "planet") selectMode("dig");
  else if (k === "3" && !isModalOpen() && sceneMode === "planet") selectMode("raise");
  else if (k === "4" && !isModalOpen() && sceneMode === "planet") selectMode("blaster");
  else if (k === "5" && !isModalOpen() && sceneMode === "planet") selectMode("build");
  else if (k === "l" && !isModalOpen() && sceneMode === "planet" && Math.hypot(pl.x, pl.z) <= 24) beginLaunchToSpace();
  else if (k === "r" && !isModalOpen()) {
    if (sceneMode === "space") net.send({ type: "refuel_ship" });
    else net.send({ type: "recharge_tool" });
  }
  else if (k === "o" && !isModalOpen() && sceneMode === "planet") net.send({ type: "recharge_shield" });
  else if (k === "i") {
    if (!document.getElementById("invOverlay").classList.contains("hidden")) closeModals();
    else if (!isModalOpen()) openModal("invOverlay", renderInvModal);
  }
  else if (k === "q") {
    if (!document.getElementById("questOverlay").classList.contains("hidden")) closeModals();
    else if (!isModalOpen()) openModal("questOverlay", renderQuestModal);
  }
  else if (k === "m" && !isModalOpen()) {
    if (sceneMode === "planet") {
      addFeed("🌌 Galactic Star Map [M] can only be opened from Space!", "#38bdf8");
    } else {
      addFeed("🌌 Galactic Star Map [M], Pirates & System Takeover arrive in Phase 3!", "#a855f7");
    }
  }
  else if (k === "e" && !isModalOpen()) {
    if (primaryContextFn) primaryContextFn();
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.up = false;
  if (k === "s" || k === "arrowdown") keys.down = false;
  if (k === "a" || k === "arrowleft") keys.left = false;
  if (k === "d" || k === "arrowright") keys.right = false;
  if (e.key === "Shift") keys.sprint = false;
});

setInterval(() => {
  if (!joined || transitionState) return;
  const blocked = isModalOpen();
  if (sceneMode === "space") {
    const st = space.getNetworkState();
    net.send({
      type: "space_input",
      ...st,
      boosting: Boolean(keys.sprint && keys.up && !blocked && (profile?.ship?.fuel || 0) > 0)
    });
  } else {
    net.send({
      type: "input",
      up: keys.up && !blocked,
      down: keys.down && !blocked,
      left: keys.left && !blocked,
      right: keys.right && !blocked,
      sprint: keys.sprint && !blocked,
      camAngle
    });
  }
}, 50);

// ==================== MAIN ANIMATION LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (sceneMode === "space" && joined) {
    const blocked = isModalOpen() || Boolean(transitionState);
    const hasFuel = (profile?.ship?.fuel || 0) > 0;
    const ctrl = {
      up: keys.up && !blocked,
      down: keys.down && !blocked,
      left: keys.left && !blocked,
      right: keys.right && !blocked,
      sprint: keys.sprint && !blocked
    };

    lastSpaceInfo = space.stepSpace(nowMs, dt, ctrl, hasFuel);
    updateSpaceInspectorAndContext(lastSpaceInfo);

    if (mouseDown && pointerLocked && !blocked) fireActiveWeapon(nowMs);

    // Trigger seamless No Man's Sky style reentry when flying into a planet's atmosphere!
    if (lastSpaceInfo.reentryPlanet && !transitionState && !isModalOpen()) {
      beginAtmosphericReentry(lastSpaceInfo.reentryPlanet);
    }
    return;
  }

  // PLANET SURFACE RENDER LOOP
  timeOfDay = (timeOfDay + dt / 1200) % 1;
  if (nowMs - lastSkyMs > 220) {
    lastSkyMs = nowMs;
    world.updateSky(timeOfDay);
    const mins = Math.floor(timeOfDay * 1440);
    const hh = String(Math.floor(mins / 60) % 24).padStart(2, "0");
    const mm = String(mins % 60).padStart(2, "0");
    document.getElementById("clockPill").textContent = `${(timeOfDay >= 0.24 && timeOfDay < 0.75) ? "☀" : "🌙"} ${hh}:${mm}`;
  }

  const s = 1 - Math.exp(-16 * dt);
  pl.x += (pl.tx - pl.x) * s;
  pl.y += (pl.ty - pl.y) * s;
  pl.z += (pl.tz - pl.z) * s;
  pl.a = lerpAngle(pl.a, pl.ta, s);

  if (transitionState === "launching") {
    launchCamLift += 46 * dt;
  }

  if (joined && pl.spd > 2 && !transitionState) {
    stepAccum += dt;
    if (stepAccum >= (keys.sprint ? 0.24 : 0.34)) { stepAccum = 0; SFX.play("step"); }
  } else {
    stepAccum = 0.22;
  }

  updateSurfaceInspectorAndContext();
  if (mouseDown && pointerLocked && !isModalOpen() && !transitionState) fireActiveWeapon(nowMs);

  const showTerrainRing = (activeMode === "dig" || activeMode === "raise") && currentTarget && currentTarget.type === "terrain" && currentTarget.distance <= 44;
  const renderState = transitionState === "launching"
    ? { ...pl, y: pl.y + launchCamLift }
    : pl;

  world.renderStep(
    nowMs, dt, renderState, camMode, camAngle, aimPitch,
    showTerrainRing ? currentTarget.point : null,
    activeMode === "dig" ? 0xf97316 : 0x4ade80
  );
}

requestAnimationFrame(animate);
