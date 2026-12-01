// =========================================================================
// fskies/clientMain.js — Frontierless Skies Main Controller & UI
// =========================================================================

import {
  ELEMENTS,
  ELEMENT_ORDER,
  FACTIONS,
  SHIP_REPAIRS,
  SHIP_UPGRADES,
  OPENING_LORE,
  QUESTS,
  generatePlanetData
} from "./universeGen.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const xhEl = document.getElementById("crosshair");
const world = createWorld3D(canvas);

// ==================== RUNTIME STATE ====================
let authMode = "login";
let joined = false;
let savedNick = "", savedPass = "";
let profile = null;
let curSystem = null;
let curPlanet = null;
let seasonSeed = "";
let timeOfDay = 0.36;

let activeMode = "mine"; // mine | dig | raise | blaster | build
let camMode = "third";   // third | first
let camAngle = -Math.PI * 0.5;
let aimPitch = -0.15;
let pointerLocked = false;
let mouseDown = false;
let rightDragging = false, lastDragX = 0, lastDragY = 0;

const keys = { up: false, down: false, left: false, right: false, sprint: false };
const pl = { x: 10, y: 0, z: 20, a: -Math.PI * 0.5, tx: 10, ty: 0, tz: 20, ta: -Math.PI * 0.5, spd: 0 };

let currentTarget = null;
let primaryContextFn = null;
let lastActionSig = "";
let lastToolFireMs = 0;
let lastFrameMs = performance.now();
let lastSkyMs = 0;
let stepAccum = 0;

try { document.getElementById("nickInput").value = localStorage.getItem("fskies_nick") || ""; } catch (e) {}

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

// ==================== POINTER LOCK & MODALS ====================
const MODAL_IDS = ["invOverlay", "questOverlay", "shipOverlay"];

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
  if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try { canvas.requestPointerLock(); } catch (e) {}
  }
}

function updateLockUI() {
  const active = joined && !isModalOpen();
  xhEl.classList.toggle("hidden", !active);
  document.getElementById("lockPrompt").classList.toggle("hidden", !active || pointerLocked);
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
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

document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.onclick = closeModals;
});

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
      document.getElementById("hotbarWrap").classList.remove("hidden");
      document.getElementById("actionBar").classList.remove("hidden");
      if (msg.isNew) {
        // Show opening lore & first quests to brand new explorers
        setTimeout(() => openModal("questOverlay", renderQuestModal), 350);
      } else {
        updateLockUI();
      }
    }
    else if (msg.type === "planet_enter") {
      seasonSeed = msg.seasonSeed || seasonSeed;
      curSystem = msg.system;
      curPlanet = msg.planet;
      world.loadPlanet(curPlanet, msg.terrainDeltas, msg.nodes, profile?.ship?.repairs, msg.stormActive);
      world.updateSky(timeOfDay);
      updateStormBanner(Boolean(msg.stormActive));
      updateHud();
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
    else if (msg.type === "terrain_patch") world.patchTerrain(msg.deltas);
    else if (msg.type === "node_update") world.updateNode(msg.node);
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
  el.classList.toggle("hidden", !active);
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
}

function updateHud() {
  if (!profile) return;
  updateBarsOnly();

  if (curPlanet && curSystem) {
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
    document.getElementById("questMiniDesc").textContent = "Explore procedural planets, tame fauna & prepare for orbital flight!";
  }
}

function renderInvModal() {
  if (!profile) return;
  const box = document.getElementById("invContent");
  box.innerHTML = "";

  const quickRow = document.createElement("div");
  quickRow.className = "item-row";
  quickRow.innerHTML = `<div><strong>⚡ Suit &amp; Multi-tool Power</strong><small>Battery: ${profile.battery}% (uses C or Li) • Shield: ${profile.shield}/100 (uses O)</small></div>
    <div style="display:flex; gap:6px;">
      <button class="btn btn-purple bC">Battery (2 C)</button>
      <button class="btn btn-cyan bLi">Full (1 Li)</button>
      <button class="btn btn-green bO">Shield (2 O)</button>
    </div>`;
  quickRow.querySelector(".bC").onclick = () => net.send({ type: "recharge_tool", element: "C" });
  quickRow.querySelector(".bLi").onclick = () => net.send({ type: "recharge_tool", element: "Li" });
  quickRow.querySelector(".bO").onclick = () => net.send({ type: "recharge_shield" });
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
    const h2 = document.createElement("h3"); h2.textContent = "🧬 Alien Bio-Products (From Fed Fauna)"; box.appendChild(h2);
    for (const name of bioKeys) {
      const g = profile.bioGoods[name];
      const row = document.createElement("div"); row.className = "item-row";
      row.innerHTML = `<div><strong>🧬 ${escapeHtml(name)} x${g.qty}</strong><small>Trade value at Space Stations: ~${g.unitValue} Cr each</small></div>`;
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

  // System Planets Preview (Available once Thrusters + Hull + Pulse Engine are repaired!)
  const canLaunch = profile.ship.repairs.thrusters && profile.ship.repairs.hull && profile.ship.repairs.pulse;
  const h2 = document.createElement("h3"); h2.textContent = "🪐 Local Star System Planets (Launch Costs 10 Fuel)"; box.appendChild(h2);
  if (!canLaunch) {
    const p = document.createElement("p");
    p.textContent = "Repair Launch Thrusters, Hull Plating & Orbital Pulse Engine to lift off to the other planets in this star system (Full 6DOF space flight unlocks in Phase 2!).";
    box.appendChild(p);
  } else if (curSystem && seasonSeed) {
    for (let i = 0; i < curSystem.planetCount; i++) {
      const pd = generatePlanetData(seasonSeed, profile.galaxy, curSystem.id, i);
      const isHere = i === profile.planetIdx;
      const row = document.createElement("div"); row.className = "item-row";
      row.innerHTML = `<div><strong>🪐 ${escapeHtml(pd.name)} — <span style="color:${pd.biome.skyDay}">${pd.biome.name}</span></strong><small>Hazard: ${pd.biome.hazard} • Common Ore: ${pd.biome.commonOre} • Rare: ${pd.biome.rareOre}</small></div>
        <button class="btn ${isHere ? "btn-green" : "btn-cyan"}" ${isHere ? "disabled" : ""}>${isHere ? "Current" : "Launch (10 H)"}</button>`;
      if (!isHere) row.querySelector("button").onclick = () => { net.send({ type: "hop_planet", planetIdx: i }); closeModals(); };
      box.appendChild(row);
    }
  }
}

// ==================== MULTI-TOOL & CONTEXT ACTIONS ====================
function selectMode(mode) {
  activeMode = mode;
  document.querySelectorAll(".tool-slot").forEach((el) => {
    el.classList.toggle("active", el.dataset.mode === mode);
  });
  if (mode === "build") {
    addFeed("🧱 Free-Snap Minecraft Fabricator activates in Phase 4! Use [1]-[4] to gather elements now.", "#38bdf8");
  }
}

document.querySelectorAll(".tool-slot").forEach((el) => {
  el.onclick = () => selectMode(el.dataset.mode);
});

function toggleCamMode() {
  camMode = camMode === "third" ? "first" : "third";
  document.getElementById("camModeBtn").textContent = camMode === "third" ? "[V] 3rd Person" : "[V] 1st Person";
}

document.getElementById("camModeBtn").onclick = toggleCamMode;
document.getElementById("invBtn").onclick = () => openModal("invOverlay", renderInvModal);
document.getElementById("questBtn").onclick = () => openModal("questOverlay", renderQuestModal);
document.getElementById("rechargeBtn").onclick = () => net.send({ type: "recharge_tool" });
document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "🔇 Muted" : "🔊 SFX";
};

function fireMultiTool(nowMs) {
  if (!joined || isModalOpen() || !currentTarget) return;
  if (activeMode === "build") return;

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

function updateInspectorAndContext() {
  if (!joined || isModalOpen()) return;
  currentTarget = world.raycastCenter(58);
  const insp = document.getElementById("targetInspector");
  const actions = [];
  primaryContextFn = null;

  const distShip = Math.hypot(pl.x, pl.z);
  if (distShip <= 24) {
    actions.push({ id: "ship", label: "[E] 🚀 Starship 'Aether-9' Repairs", cls: "btn-gold", fn: () => openModal("shipOverlay", renderShipModal) });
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
      insp.textContent = "🚀 Starship 'Aether-9' — Walk closer & press [E] to repair/refuel";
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

  primaryContextFn = actions.length > 0 ? actions[0].fn : null;
  const sig = actions.map((a) => `${a.id}:${a.label}`).join("|");
  if (sig !== lastActionSig) {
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
}

// ==================== INPUT EVENTS ====================
window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.sprint = mouseDown = rightDragging = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

window.addEventListener("mousemove", (e) => {
  if (!joined || isModalOpen()) return;
  if (pointerLocked) {
    camAngle = wrapAngle(camAngle + e.movementX * 0.0026);
    aimPitch = Math.max(-1.05, Math.min(0.95, aimPitch - e.movementY * 0.0024));
  } else if (rightDragging) {
    const dx = e.clientX - lastDragX, dy = e.clientY - lastDragY;
    lastDragX = e.clientX; lastDragY = e.clientY;
    camAngle = wrapAngle(camAngle + dx * 0.006);
    aimPitch = Math.max(-1.05, Math.min(0.95, aimPitch - dy * 0.0045));
  }
});

canvas.addEventListener("mousedown", (e) => {
  if (!joined || isModalOpen()) return;
  SFX.unlock();
  if (e.button === 2) { rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY; return; }
  if (e.button === 0) {
    if (!pointerLocked) { requestPointerLock(); return; }
    mouseDown = true;
    fireMultiTool(performance.now());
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
  if (e.repeat) return;

  if (k === "v" && !isModalOpen()) toggleCamMode();
  else if (k === "1" && !isModalOpen()) selectMode("mine");
  else if (k === "2" && !isModalOpen()) selectMode("dig");
  else if (k === "3" && !isModalOpen()) selectMode("raise");
  else if (k === "4" && !isModalOpen()) selectMode("blaster");
  else if (k === "5" && !isModalOpen()) selectMode("build");
  else if (k === "r" && !isModalOpen()) net.send({ type: "recharge_tool" });
  else if (k === "o" && !isModalOpen()) net.send({ type: "recharge_shield" });
  else if (k === "i") {
    if (!document.getElementById("invOverlay").classList.contains("hidden")) closeModals();
    else if (!isModalOpen()) openModal("invOverlay", renderInvModal);
  }
  else if (k === "q") {
    if (!document.getElementById("questOverlay").classList.contains("hidden")) closeModals();
    else if (!isModalOpen()) openModal("questOverlay", renderQuestModal);
  }
  else if (k === "m" && !isModalOpen()) {
    addFeed("🌌 Galactic Star Map [M] can only be opened from Space (Phase 2 — repair your ship first!).", "#38bdf8");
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
  if (!joined) return;
  const blocked = isModalOpen();
  net.send({
    type: "input",
    up: keys.up && !blocked,
    down: keys.down && !blocked,
    left: keys.left && !blocked,
    right: keys.right && !blocked,
    sprint: keys.sprint && !blocked,
    camAngle
  });
}, 50);

// ==================== MAIN ANIMATION LOOP ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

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

  if (joined && pl.spd > 2) {
    stepAccum += dt;
    if (stepAccum >= (keys.sprint ? 0.24 : 0.34)) { stepAccum = 0; SFX.play("step"); }
  } else {
    stepAccum = 0.22;
  }

  updateInspectorAndContext();
  if (mouseDown && pointerLocked && !isModalOpen()) fireMultiTool(nowMs);

  const showTerrainRing = (activeMode === "dig" || activeMode === "raise") && currentTarget && currentTarget.type === "terrain" && currentTarget.distance <= 44;
  world.renderStep(
    nowMs, dt, pl, camMode, camAngle, aimPitch,
    showTerrainRing ? currentTarget.point : null,
    activeMode === "dig" ? 0xf97316 : 0x4ade80
  );
}

requestAnimationFrame(animate);
