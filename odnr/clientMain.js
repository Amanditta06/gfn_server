// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller & UI
// Interactive Doors [F] • Continuous OTO Melara Autocannon + [R] Reload
// Real Part Inventory Quantities • Anti-Clip/Float • Wrench [3] Repair
// =========================================================================

import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  SCRAPS,
  SCRAP_ORDER,
  computeWalkerStats,
  countBlueprintParts,
  createStarterBlueprint,
  getModulePos,
  getModuleRotRad,
  clampCannonRelativeYaw
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const promptEl = document.getElementById("interactPrompt");

const WOOD_METAL_SWAP = {
  panel_wood: "panel_iron", panel_iron: "panel_wood",
  wall_wood: "wall_metal", wall_metal: "wall_wood",
  window_wood: "window_metal", window_metal: "window_wood",
  windshield_wood: "windshield_metal", windshield_metal: "windshield_wood",
  door_wood: "door_metal", door_metal: "door_wood",
  roof_wood: "roof_metal", roof_metal: "roof_wood",
  roof_hatch_wood: "roof_hatch_metal", roof_hatch_metal: "roof_hatch_wood"
};

let authMode = "login";
let joined = false;
let mySessionId = null;
let savedNick = "", savedPass = "";

let profile = null;
let party = null;
let draftBp = createStarterBlueprint();
let hangarTab = "build";       // "build" | "tech" | "craft"
let selectedModUid = null;
let snapEnabled = true;
let gizmoMode = "translate";

let inExpedition = false;
let latestExpFrame = null;
let myPlayerState = null;
let prevOnWalkerId = null;
let hoveredHit = null;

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
  strafeLeft: false, strafeRight: false, sprint: false, allStop: false
};

const world = createWorld3D(canvas, {
  onBlueprintTransform: (uid, lx, ly, lz, rotRad) => {
    const m = draftBp.modules.find((x) => x.uid === uid);
    if (m) { m.lx = lx; m.ly = ly; m.lz = lz; m.rotRad = rotRad; }
    renderEngineeringSpecs();
  },
  onLegStep: () => { if (inExpedition) SFX.play("legStep"); }
});

try { document.getElementById("nickInput").value = localStorage.getItem("odnr_nick") || ""; } catch (e) {}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[m]));
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function addFeed(text, color = "#facc15") {
  const el = document.createElement("div");
  el.className = "feed-item";
  el.style.color = color;
  el.textContent = text;
  document.getElementById("feed").appendChild(el);
  setTimeout(() => el.remove(), 4800);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function isModalOpen() {
  return !document.getElementById("retreatOverlay").classList.contains("hidden");
}

function updateLockUI() {
  const active = joined && inExpedition && !isModalOpen();
  document.getElementById("crosshair").classList.toggle("hidden", !active);
  document.getElementById("lockPrompt").classList.toggle("hidden", !active || pointerLocked);
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (!pointerLocked) leftMouseHeld = false;
  updateLockUI();
});

// ==================== NETWORKING ====================
const net = createNetClient({
  onOpen: () => {
    document.getElementById("connStatus").textContent = "Connected! Sign in or create a new outlaw.";
  },
  onClose: () => {
    document.getElementById("authSubmitBtn").disabled = true;
    if (joined) addFeed("Connection lost. Reconnecting...", "#ef4444");
  },
  onMessage: (msg) => {
    if (msg.type === "welcome") {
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
      document.getElementById("loginScreen").classList.add("hidden");
      showHangarScreen();
    }
    else if (msg.type === "profile_sync") {
      profile = msg;
      draftBp = JSON.parse(JSON.stringify(msg.blueprint || createStarterBlueprint()));
      if (!draftBp.modules.some((m) => m.uid === selectedModUid)) selectedModUid = null;
      if (!inExpedition) {
        world.rebuildWalker(draftBp, selectedModUid);
        renderHangar();
        updateSelectedTag();
      }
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
      inExpedition = true;
      latestExpFrame = null;
      myPlayerState = null;
      prevOnWalkerId = msg.walkerId;
      hoveredHit = null;
      leftMouseHeld = false;
      localYaw = 0;
      aimPitch = -0.05;

      document.getElementById("hangarHud").classList.add("hidden");
      document.getElementById("retreatOverlay").classList.add("hidden");
      canvas.classList.remove("hidden");
      document.getElementById("hudTopLeft").classList.remove("hidden");
      document.getElementById("hudTopRight").classList.remove("hidden");
      document.getElementById("weaponBar").classList.remove("hidden");
      document.getElementById("worldBanner").classList.remove("hidden");

      world.loadProceduralWorld(msg.world);
      world.rebuildWalker(msg.blueprint, null);
      world.setSceneMode("expedition");
      updateLockUI();
    }
    else if (msg.type === "exp_frame") {
      latestExpFrame = msg;
      if (msg.players && profile) {
        const self = msg.players.find((p) => p.name === profile.name);
        if (self) {
          if (prevOnWalkerId && !self.onWalkerId) {
            localYaw = wrapAngle((msg.walker?.yaw || 0) + localYaw);
          } else if (!prevOnWalkerId && self.onWalkerId) {
            localYaw = wrapAngle(localYaw - (msg.walker?.yaw || 0));
          }
          if (self.stationType === "cannon" && myPlayerState?.stationUid !== self.stationUid) {
            localYaw = world.getModuleBaseRot(self.stationUid);
          }
          prevOnWalkerId = self.onWalkerId;
          mySessionId = self.id;
          myPlayerState = self;
        }
      }
      world.syncBots(msg.bots);
      world.syncPlayers(msg.players, mySessionId);
      updateExpHud(msg);
    }
    else if (msg.type === "crate_spawned" && msg.crate) {
      world.addLootCrateVisual(msg.crate);
    }
    else if (msg.type === "crate_looted") {
      world.removeLootCrateVisual(msg.crateId);
    }
    else if (msg.type === "cannon_fired") {
      SFX.play(msg.isAuto ? "autocannon" : "cannon");
      world.spawnCannonShot(msg);
    }
    else if (msg.type === "explosion") {
      world.spawnExplosion(msg.x, msg.y, msg.z, msg.scale || 5.5);
    }
    else if (msg.type === "hangar_enter") {
      inExpedition = false;
      latestExpFrame = null;
      myPlayerState = null;
      leftMouseHeld = false;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      showHangarScreen();
    }
    else if (msg.type === "sfx") SFX.play(msg.k);
    else if (msg.type === "toast") addFeed(msg.text, msg.color);
  }
});
net.connect();

function showHangarScreen() {
  for (const id of ["crosshair", "lockPrompt", "hudTopLeft", "hudTopRight", "weaponBar", "helmGaugeHud", "cannonHud", "worldBanner", "exitTimerBanner", "stormVignette", "retreatOverlay"]) {
    document.getElementById(id).classList.add("hidden");
  }
  promptEl.classList.add("hidden");
  canvas.classList.remove("hidden");
  document.getElementById("hangarHud").classList.remove("hidden");

  world.rebuildWalker(draftBp, selectedModUid);
  world.setSceneMode("hangar");
  renderHangar();
  renderPartyBox();
  updateSelectedTag();
}

// ==================== AUTH UI ====================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("tabLoginBtn").className = mode === "login" ? "btn btn-gold" : "btn";
  document.getElementById("tabRegBtn").className = mode === "register" ? "btn btn-gold" : "btn";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Enter 3D Forge" : "Create Outlaw";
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
  try { localStorage.setItem("odnr_nick", name); } catch (e) {}
  errEl.classList.add("hidden");
  net.send({ type: authMode, name, password });
}
document.getElementById("authSubmitBtn").onclick = submitAuth;
document.getElementById("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
document.getElementById("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== BLENDER 3D HANGAR FORGE (REAL QUANTITIES) ====================
function getPartStock(partId) {
  return (profile && profile.partInventory && profile.partInventory[partId]) || 0;
}

function getPartUsed(partId) {
  const used = countBlueprintParts(draftBp);
  return used[partId] || 0;
}

function renderPartyBox() {
  const box = document.getElementById("partyInfo");
  if (!party) { box.textContent = "Solo"; return; }
  const names = (party.members || []).map((m) => `${escapeHtml(m.name)}${m.isLeader ? " ★" : ""}`).join(", ");
  box.innerHTML = `Code: <b style="color:#facc15;letter-spacing:1px;">${escapeHtml(party.code)}</b> (${party.members.length}/${party.maxSize})<br/><span style="color:#cbd5e1;">${names || "You"}</span>`;
}
document.getElementById("joinPartyBtn").onclick = () => {
  const code = document.getElementById("partyCodeInput").value.trim().toUpperCase();
  if (code) net.send({ type: "join_party", code });
};
document.getElementById("newPartyBtn").onclick = () => net.send({ type: "new_party" });

function updateSelectedTag() {
  const tag = document.getElementById("selectedPartTag");
  const swapBtn = document.getElementById("swapMatBtn");
  const mod = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (!mod || !PARTS[mod.partId]) {
    tag.textContent = "Click any piece on the Walker";
    swapBtn.classList.add("hidden");
  } else {
    tag.textContent = `Selected: ${PARTS[mod.partId].name}`;
    const swapTarget = WOOD_METAL_SWAP[mod.partId];
    if (swapTarget && PARTS[swapTarget]) {
      const avail = getPartStock(swapTarget) - getPartUsed(swapTarget);
      swapBtn.classList.remove("hidden");
      swapBtn.disabled = avail <= 0;
      swapBtn.textContent = `⇄ ${PARTS[swapTarget].material === "metal" ? "Metal" : "Wood"} (${Math.max(0, avail)} free)`;
    } else {
      swapBtn.classList.add("hidden");
    }
  }
}

document.getElementById("swapMatBtn").onclick = () => {
  if (!selectedModUid) return;
  const mod = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!mod) return;
  const target = WOOD_METAL_SWAP[mod.partId];
  if (!target) return;
  if (getPartUsed(target) >= getPartStock(target)) {
    addFeed(`Out of ${PARTS[target].name}! Craft more in the Craft tab.`, "#f87171");
    return;
  }
  mod.partId = target;
  world.rebuildWalker(draftBp, selectedModUid);
  renderEngineeringSpecs();
  renderCatalogTabs();
  updateSelectedTag();
  SFX.play("craft");
};

function renderHangar() {
  if (!profile) return;
  document.getElementById("hangarMeta").textContent = `${profile.name} • Season #${profile.seasonId || 1} (${profile.daysUntilWipe ?? 30}d) • ${profile.credits} Cr`;
  document.getElementById("walkerNameInput").value = draftBp.name || "Walker";

  document.getElementById("scrapStashTxt").innerHTML = SCRAP_ORDER.map((k) => {
    const sc = SCRAPS[k];
    return `<span style="color:${sc.color};font-weight:800;">${sc.icon} ${sc.name}: ${profile.scraps[k] || 0}</span>`;
  }).join(" • ");

  const legsSel = document.getElementById("legsSelect");
  legsSel.innerHTML = "";
  const ownedLegs = Object.values(PARTS).filter((pt) => pt.slot === "legs" && getPartStock(pt.id) > 0);
  for (const l of ownedLegs) {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = `${l.name} [${RARITIES[l.rarity]?.name}] (x${getPartStock(l.id)})`;
    legsSel.appendChild(opt);
  }
  legsSel.value = draftBp.legsId;
  legsSel.onchange = () => {
    draftBp.legsId = legsSel.value;
    renderEngineeringSpecs();
    world.rebuildWalker(draftBp, selectedModUid);
  };

  renderEngineeringSpecs();
  renderCatalogTabs();
}

function renderEngineeringSpecs() {
  const st = computeWalkerStats(draftBp, null, profile?.partInventory || null);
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

  document.getElementById("engPanelsTxt").textContent = `${st.panelCount} panels`;
  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name}</span>`;

  const iss = document.getElementById("engIssues");
  iss.style.color = st.canDeploy ? "#4ade80" : "#f87171";
  iss.textContent = st.canDeploy ? "✔ Balanced, connected & ready to deploy!" : ("⚠ " + st.issues.join(" • "));

  world.setInvalidModules(st.overlappingUids, st.floatingUids);
}

function canAddAnotherPart(partId) {
  const spec = PARTS[partId];
  if (!spec || spec.slot !== "deck") return { ok: false, reason: "Invalid part" };
  const stock = getPartStock(partId);
  const used = getPartUsed(partId);
  if (used >= stock) return { ok: false, reason: `No spare ${spec.name} left (${used}/${stock}) — craft more!` };
  const st = computeWalkerStats(draftBp);
  if (spec.category === "engine" && st.totalEngineCount >= 1) return { ok: false, reason: "Max 1 Steam Engine allowed per Walker! Delete your current one first." };
  if (spec.category === "generator" && st.totalGenCount >= 1) return { ok: false, reason: "Max 1 Power Generator allowed per Walker! Delete your current one first." };
  return { ok: true };
}

function spawnPartOntoWalker(partId) {
  const chk = canAddAnotherPart(partId);
  if (!chk.ok) { addFeed(`⚠ ${chk.reason}`, "#f87171"); return; }

  const spec = PARTS[partId];
  let lx = 0, ly = 0, lz = 0, rotRad = 0;
  const sel = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (sel) {
    const p = getModulePos(sel);
    lx = p.lx + (spec.category === "panel" || spec.category === "roof" ? ODNR_CONFIG.deckTileSize : 2.2);
    ly = spec.category === "panel" ? 0 : p.ly;
    lz = p.lz;
    rotRad = getModuleRotRad(sel);
  } else if (spec.category === "panel") {
    lx = ODNR_CONFIG.deckTileSize * 2;
  }

  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({ uid, partId, lx, ly, lz, rotRad });
  selectedModUid = uid;
  world.rebuildWalker(draftBp, selectedModUid);
  world.focusHangarOn(selectedModUid);
  renderEngineeringSpecs();
  renderCatalogTabs();
  updateSelectedTag();
  SFX.play("craft");
}

function duplicateSelectedPart() {
  if (!selectedModUid) return;
  const src = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!src) return;
  const chk = canAddAnotherPart(src.partId);
  if (!chk.ok) { addFeed(`⚠ ${chk.reason}`, "#f87171"); return; }

  const spec = PARTS[src.partId];
  const p = getModulePos(src);
  const step = (spec?.category === "panel" || spec?.category === "roof") ? ODNR_CONFIG.deckTileSize : 2.2;
  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({
    uid, partId: src.partId,
    lx: Math.min(ODNR_CONFIG.maxBuildRadius, p.lx + step), ly: p.ly, lz: p.lz,
    rotRad: getModuleRotRad(src)
  });
  selectedModUid = uid;
  world.rebuildWalker(draftBp, selectedModUid);
  renderEngineeringSpecs();
  renderCatalogTabs();
  updateSelectedTag();
  SFX.play("craft");
}

function deleteSelectedPart() {
  if (!selectedModUid) return;
  draftBp.modules = draftBp.modules.filter((m) => m.uid !== selectedModUid);
  selectedModUid = null;
  world.rebuildWalker(draftBp, null);
  renderEngineeringSpecs();
  renderCatalogTabs();
  updateSelectedTag();
}

const ARCH_CATS = new Set(["panel", "wall", "door", "roof", "ladder"]);

function formatPartSpecs(pt) {
  const bits = [`${pt.weight}kg`];
  if (pt.powerOut) bits.push(`+${pt.powerOut}W`);
  else if (pt.powerUse) bits.push(`-${pt.powerUse}W`);
  if (pt.torque) bits.push(`${pt.torque}Nm`);
  if (pt.category === "cannon") {
    bits.push(pt.cannonType === "auto" ? `Auto ${pt.damage}dmg • ${pt.magSize}rd` : `${pt.damage}dmg`);
  }
  return bits.join(" • ");
}

function renderCatalogTabs() {
  if (!profile) return;
  document.getElementById("tabBuildBtn").className = hangarTab === "build" ? "btn btn-gold" : "btn";
  document.getElementById("tabTechBtn").className  = hangarTab === "tech"  ? "btn btn-gold" : "btn";
  document.getElementById("tabCraftBtn").className = hangarTab === "craft" ? "btn btn-gold" : "btn";

  const box = document.getElementById("hangarCatalogBox");
  box.innerHTML = "";
  const usedCounts = countBlueprintParts(draftBp);
  const st = computeWalkerStats(draftBp);

  if (hangarTab === "build" || hangarTab === "tech") {
    document.getElementById("catalogHint").textContent = hangarTab === "build"
      ? "Red cages = clipping • Orange cages = floating. Everything must attach to the platform!"
      : "Max 1 Engine & 1 Generator. Try both WW2 Heavy Cannons & Rapid OTO Autocannons!";

    const list = Object.values(PARTS).filter((pt) =>
      pt.slot === "deck" &&
      getPartStock(pt.id) > 0 &&
      (hangarTab === "build" ? ARCH_CATS.has(pt.category) : !ARCH_CATS.has(pt.category))
    );
    for (const pt of list) {
      const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
      const stock = getPartStock(pt.id);
      const used = usedCounts[pt.id] || 0;
      const free = Math.max(0, stock - used);
      const limitBlocked = (pt.category === "engine" && st.totalEngineCount >= 1) || (pt.category === "generator" && st.totalGenCount >= 1);

      const chip = document.createElement("div");
      chip.className = "part-chip";
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong> <span style="color:${free > 0 ? "#4ade80" : "#f87171"};font-weight:800;">(${used}/${stock})</span><br/><small style="color:#cbb696;">${formatPartSpecs(pt)}</small></div>
        <button class="btn btn-green" ${free <= 0 || limitBlocked ? "disabled" : ""}>${limitBlocked ? "MAX 1" : free > 0 ? "+ Add" : "0 Free"}</button>`;
      if (free > 0 && !limitBlocked) chip.querySelector("button").onclick = () => spawnPartOntoWalker(pt.id);
      box.appendChild(chip);
    }
    return;
  }

  document.getElementById("catalogHint").textContent = "Craft additional quantities of any panel, windshield, door, autocannon, cannon or engine!";
  for (const pt of Object.values(PARTS)) {
    const stock = getPartStock(pt.id);
    const rInfo = RARITIES[pt.rarity] || RARITIES.common;
    const costStr = Object.entries(pt.craft || {}).map(([k, q]) => {
      const have = profile.scraps[k] || 0;
      return `<span style="color:${have >= q ? "#4ade80" : "#fca5a5"};">${k}: ${have}/${q}</span>`;
    }).join(" • ");

    const chip = document.createElement("div");
    chip.className = "part-chip";
    chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${stock}]</small><br/><small style="color:#cbb696;">${costStr}</small></div>
      <button class="btn btn-gold">+${pt.craftQty || 1} Craft</button>`;
    chip.querySelector("button").onclick = () => net.send({ type: "craft_part", partId: pt.id });
    box.appendChild(chip);
  }
}

document.getElementById("tabBuildBtn").onclick = () => { hangarTab = "build"; renderCatalogTabs(); };
document.getElementById("tabTechBtn").onclick  = () => { hangarTab = "tech"; renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick = () => { hangarTab = "craft"; renderCatalogTabs(); };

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

document.getElementById("saveBpBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "save_blueprint", blueprint: draftBp });
};
document.getElementById("deployBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "deploy_expedition", blueprint: draftBp });
};

let ptrDownX = 0, ptrDownY = 0;
canvas.addEventListener("pointerdown", (e) => { if (joined && !inExpedition) { ptrDownX = e.clientX; ptrDownY = e.clientY; } });
canvas.addEventListener("pointerup", (e) => {
  if (!joined || inExpedition || e.button !== 0 || world.isGizmoDragging()) return;
  if (Math.hypot(e.clientX - ptrDownX, e.clientY - ptrDownY) > 5) return;
  selectedModUid = world.pickHangarModule(e.clientX, e.clientY);
  world.selectModule(selectedModUid);
  updateSelectedTag();
});

// ==================== EXPEDITION HUD, CANNON MAG, DOORS & INTERACTION ====================
function updateExpHud(f) {
  const w = f.walker;
  const hp = myPlayerState ? myPlayerState.hp : 100;
  document.getElementById("hpText").textContent = `${hp}/100`;
  document.getElementById("hpFill").style.width = `${Math.max(0, Math.min(100, hp))}%`;
  document.getElementById("hpFill").style.background = hp > 35 ? "linear-gradient(90deg, #16a34a, #4ade80)" : "#ef4444";

  const engAlive = (f.aliveEngineCount ?? 1) > 0;
  const genAlive = (f.aliveGenCount ?? 1) > 0;
  const ve = document.getElementById("vitalEngine");
  const vg = document.getElementById("vitalGen");
  ve.classList.toggle("dead", !engAlive);
  vg.classList.toggle("dead", !genAlive);
  ve.textContent = engAlive ? "⚙ Engine: ONLINE" : "⚙ Engine: 0 HP!";
  vg.textContent = genAlive ? "⚡ Gen: ONLINE" : "⚡ Gen: 0 HP!";

  const rInfo = Object.values(RARITIES).find((r) => r.color === f.smokeColor);
  const badge = document.getElementById("smokeBadge");
  badge.style.color = f.smokeColor || "#4ade80";
  badge.textContent = `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"} SMOKE`;

  const spdTotal = Math.hypot(w.vFwd || 0, w.vStrafe || 0);
  const thrPct = Math.round(((w.throttle || 0) / 3) * 100);
  const turnDeg = Math.round((w.helmTurn || 0) * 45);
  const strPct = Math.round((w.helmStrafe || 0) * 100);
  const whereTxt = !myPlayerState || myPlayerState.onWalkerId
    ? (myPlayerState && myPlayerState.ly > 1.5 ? "On Roof" : "On Deck")
    : "On Desert Sand";

  document.getElementById("walkerStatusTag").textContent = `Speed: ${spdTotal.toFixed(1)} u/s • ${whereTxt}`;
  document.getElementById("hudHelmLockTag").textContent = `Thr ${thrPct}% • Turn ${turnDeg}° • Str ${strPct}%`;
  document.getElementById("hudPosTag").textContent = `(${Math.round(w.x)}, ${Math.round(w.z)})`;

  const wb = document.getElementById("worldBanner");
  wb.classList.remove("closing", "storm");
  if (f.stormActive) {
    wb.classList.add("storm");
    wb.textContent = `🌪 LETHAL SANDSTORM ACTIVE IN ${f.worldId} — TAKING DAMAGE! EXTRACT IMMEDIATELY!`;
  } else if (f.worldClosing) {
    wb.classList.add("closing");
    wb.textContent = `⚠ ${f.worldId} CLOSING — SANDSTORM IN ${formatMMSS(f.worldTimerSec)}! REACH A GREEN EXTRACTION POINT!`;
  } else {
    wb.textContent = `🏜 DESERT ${f.worldId} • Next Procedural World Opens in ${formatMMSS(f.worldTimerSec)}`;
  }
  document.getElementById("stormVignette").classList.toggle("hidden", !f.stormActive);

  document.getElementById("extractBtn").classList.toggle("hidden", !f.inExtractZone || Boolean(f.exitStatus));

  const eb = document.getElementById("exitTimerBanner");
  if (f.exitStatus) {
    eb.classList.remove("hidden");
    const isExt = f.exitStatus.mode === "extract";
    eb.classList.toggle("retreat", !isExt);
    document.getElementById("exitTimerTitle").textContent = isExt
      ? `🟢 EXTRACTING WITH LOOT — ${formatMMSS(f.exitStatus.remainingSec)}`
      : `⏳ EMERGENCY RETURN (LOOT LOST) — ${formatMMSS(f.exitStatus.remainingSec)}`;
    document.getElementById("exitTimerSub").textContent = "Keep the Walker COMPLETELY STOPPED — moving cancels!";
    const pct = Math.min(100, Math.round(((f.exitStatus.totalSec - f.exitStatus.remainingSec) / Math.max(1, f.exitStatus.totalSec)) * 100));
    const fill = document.getElementById("exitTimerFill");
    fill.style.width = `${pct}%`;
    fill.style.background = isExt ? "#22c55e" : "#f97316";
  } else {
    eb.classList.add("hidden");
  }

  const bag = f.lootBag || { scraps: {}, parts: [] };
  const scrapItems = SCRAP_ORDER.filter((k) => (bag.scraps[k] || 0) > 0).map((k) => `${SCRAPS[k].icon}${bag.scraps[k]}`).join(" ");
  const partItems = (bag.parts || []).map((pid) => `★${PARTS[pid]?.name || pid}`).join(", ");
  document.getElementById("lootBagBox").textContent = (scrapItems || partItems)
    ? `🎒 Bag: ${scrapItems}${partItems ? " | " + partItems : ""}`
    : "🎒 Bag: Empty — Loot villages & Fortress Bot wrecks, then Extract!";

  const onHelm = myPlayerState && myPlayerState.stationType === "helm";
  document.getElementById("helmGaugeHud").classList.toggle("hidden", !onHelm);
  if (onHelm) {
    document.getElementById("gThrottle").textContent = `${thrPct}%`;
    document.getElementById("gTurn").textContent = `${turnDeg > 0 ? "+" : ""}${turnDeg}°`;
    document.getElementById("gStrafe").textContent = `${strPct > 0 ? "+" : ""}${strPct}%`;
  }

  // Cannon / Rapid Autocannon HUD (15-Round Mag + 2.0s Reload Bar)
  const ch = f.cannonHud;
  const cHudEl = document.getElementById("cannonHud");
  cHudEl.classList.toggle("hidden", !ch);
  if (ch) {
    document.getElementById("cannonNameTxt").textContent = ch.name;
    const ammoEl = document.getElementById("cannonAmmoTxt");
    const fillEl = document.getElementById("cannonBarFill");
    const hintEl = document.getElementById("cannonHintTxt");

    if (ch.isAuto) {
      if (ch.reloadingMs > 0) {
        const secs = (ch.reloadingMs / 1000).toFixed(1);
        ammoEl.textContent = `RELOADING ${secs}s`;
        ammoEl.classList.add("reloading");
        const prog = Math.max(0, Math.min(100, Math.round((1 - ch.reloadingMs / 2000) * 100)));
        fillEl.style.width = `${prog}%`;
        fillEl.style.background = "#fb923c";
      } else {
        ammoEl.textContent = `${ch.ammo} / ${ch.maxAmmo}`;
        ammoEl.classList.remove("reloading");
        const pct = Math.round((ch.ammo / Math.max(1, ch.maxAmmo)) * 100);
        fillEl.style.width = `${pct}%`;
        fillEl.style.background = ch.ammo <= 3 ? "#ef4444" : "#4ade80";
      }
      hintEl.textContent = "[Hold Left-Click] Rapid Fire (±70° Arc) • [R] Reload (2s) • [F] Release";
    } else {
      ammoEl.textContent = "HEAVY SHELL";
      ammoEl.classList.remove("reloading");
      fillEl.style.width = "100%";
      fillEl.style.background = "#facc15";
      hintEl.textContent = "[Left-Click] Fire Heavy Naval Shell (±70° Arc) • [F] Release";
    }
  }
}

function updateCrosshairInteraction() {
  if (!inExpedition || isModalOpen()) { promptEl.classList.add("hidden"); return; }

  const onStation = myPlayerState && myPlayerState.stationType;
  if (onStation) {
    hoveredHit = null;
    promptEl.classList.remove("hidden");
    if (onStation === "helm") {
      promptEl.textContent = "[F] Step Off Helm (Settings Stay Locked!)";
    } else {
      const isAuto = Boolean(latestExpFrame?.cannonHud?.isAuto);
      promptEl.textContent = isAuto
        ? "[Hold Left-Click] Rapid Fire • [R] Reload • [F] Release"
        : "[Left-Click] Fire Cannon (±70° Arc) • [F] Release";
    }
    return;
  }

  const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
  const holdingWrench = activeWeapon === "wrench" && !isOnGround;
  const hit = world.raycastExpeditionCrosshair(isOnGround, holdingWrench);
  hoveredHit = hit;

  if (hit && hit.kind === "crate") {
    promptEl.classList.remove("hidden");
    promptEl.textContent = hit.tier === "player_wreck"
      ? "[F] 📦 Loot Fallen Outlaw Wreckage!"
      : hit.tier === "bot_wreck"
        ? "[F] 📦 Loot Fortress Bot Wreckage (Purple/Golden Part!)"
        : "[F] 📦 Loot Desert Crate";
    document.getElementById("deckInspector").textContent = `Looking at Loot Crate (${hit.distance.toFixed(1)}m)`;
  } else if (hit && hit.kind === "module") {
    const maxHp = PARTS[hit.partId]?.hp || 100;
    const curHp = latestExpFrame?.moduleHps?.[hit.uid] ?? maxHp;
    const hpTag = `${curHp}/${maxHp} HP`;

    if (holdingWrench && curHp < maxHp) {
      promptEl.classList.remove("hidden");
      promptEl.textContent = `[Left-Click] 🔧 Repair ${hit.name} (${hpTag})`;
    } else if (hit.category === "door") {
      const isOpen = Boolean(latestExpFrame?.doorStates?.[hit.uid]);
      promptEl.classList.remove("hidden");
      promptEl.textContent = isOpen ? "[F] 🚪 Close Door" : "[F] 🚪 Open Door";
    } else if (hit.category === "helm") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = curHp <= 0 ? `💥 ${hit.name} BROKEN (0 HP) — Use Wrench [3]!` : "[F] 🧭 Take Helm Controls";
    } else if (hit.category === "cannon") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = curHp <= 0 ? `💥 ${hit.name} BROKEN (0 HP) — Use Wrench [3]!` : `[F] 💥 Man ${hit.name}`;
    } else if (hit.category === "ladder") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = hit.ladderType === "interior"
        ? "[F] 🪜 Climb Up / Down Roof Ladder"
        : (isOnGround ? "[F] 🪜 Climb Aboard Walker" : "[F] 🪜 Descend to Desert Sand");
    } else {
      promptEl.classList.add("hidden");
    }
    document.getElementById("deckInspector").textContent = `⚙ ${hit.name} • ${hpTag}${curHp < maxHp ? " (Needs Wrench [3])" : ""}`;
  } else if (hit && hit.kind === "bot") {
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = `☠ Armored Fortress Bot (${hit.distance.toFixed(0)}m) — Fire Cannon or Sniper!`;
  } else {
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = isOnGround
      ? "On Desert Sand — Loot crates [F] or climb back up your Boarding Ladder [F]"
      : "Look at Helm, Cannon, Door or Ladder [F] • Equip Wrench [3] & Click damaged parts";
  }
}

document.getElementById("extractBtn").onclick = () => net.send({ type: "start_extract" });
document.getElementById("hangarReturnBtn").onclick = () => {
  if (latestExpFrame?.inExtractZone) {
    net.send({ type: "start_extract" });
  } else {
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    document.getElementById("retreatOverlay").classList.remove("hidden");
    updateLockUI();
  }
};
document.getElementById("cancelRetreatBtn").onclick = () => {
  document.getElementById("retreatOverlay").classList.add("hidden");
  updateLockUI();
};
document.getElementById("confirmRetreatBtn").onclick = () => {
  document.getElementById("retreatOverlay").classList.add("hidden");
  updateLockUI();
  net.send({ type: "start_emergency_retreat" });
};

document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "🔇 Muted" : "🔊 SFX";
};

document.querySelectorAll(".w-slot").forEach((el) => {
  el.onclick = () => {
    activeWeapon = el.dataset.w;
    document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
  };
});

window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.strafeLeft = keys.strafeRight = keys.sprint = keys.allStop = rightDragging = leftMouseHeld = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inExpedition || isModalOpen()) return;
  SFX.unlock();
  if (e.button === 2) { rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY; return; }
  if (e.button === 0) {
    if (!pointerLocked && canvas.requestPointerLock) {
      try { canvas.requestPointerLock(); } catch (err) {}
      return;
    }
    leftMouseHeld = true;
    if (myPlayerState && myPlayerState.stationType === "cannon") {
      lastAutoFireSendMs = performance.now();
      net.send({ type: "fire_cannon", localYaw, aimPitch });
    } else if (!myPlayerState || !myPlayerState.stationType) {
      if (activeWeapon === "wrench") {
        if (hoveredHit && hoveredHit.kind === "module") {
          net.send({ type: "repair_module", modUid: hoveredHit.uid });
        } else {
          addFeed("Aim your Wrench [3] directly at a damaged Walker part to repair it!", "#f59e0b");
        }
      } else if (activeWeapon === "sniper" || activeWeapon === "pistol") {
        const targetBot = (hoveredHit && hoveredHit.kind === "bot") ? hoveredHit.botId : "";
        net.send({ type: "fire_gun", botId: targetBot });
      }
    }
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 2) rightDragging = false;
  if (e.button === 0) leftMouseHeld = false;
});

function applyLookDelta(dx, dy) {
  let nextYaw = wrapAngle(localYaw - dx);
  if (myPlayerState && myPlayerState.stationType === "cannon" && myPlayerState.stationUid) {
    const baseRot = world.getModuleBaseRot(myPlayerState.stationUid);
    nextYaw = wrapAngle(baseRot + clampCannonRelativeYaw(nextYaw - baseRot));
  }
  localYaw = nextYaw;
  aimPitch = Math.max(-0.95, Math.min(0.95, aimPitch - dy));
}

window.addEventListener("mousemove", (e) => {
  if (!inExpedition || isModalOpen()) return;
  if (pointerLocked) {
    applyLookDelta(e.movementX * 0.0025, e.movementY * 0.0023);
  } else if (rightDragging) {
    const dx = e.clientX - lastDragX, dy = e.clientY - lastDragY;
    lastDragX = e.clientX; lastDragY = e.clientY;
    applyLookDelta(dx * 0.0055, dy * 0.0045);
  }
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();

  if (joined && !inExpedition) {
    if (e.repeat) return;
    if (k === "g") setGizmo("translate");
    else if (k === "r") setGizmo("rotate");
    else if (k === "s") toggleSnap();
    else if (k === "f") world.focusHangarOn(selectedModUid);
    else if (k === "d" && e.shiftKey) { e.preventDefault(); duplicateSelectedPart(); }
    else if (k === "delete" || k === "backspace") deleteSelectedPart();
    return;
  }

  if (k === "w" || k === "arrowup") keys.up = true;
  if (k === "s" || k === "arrowdown") keys.down = true;
  if (k === "a" || k === "arrowleft") keys.left = true;
  if (k === "d" || k === "arrowright") keys.right = true;
  if (k === "q") keys.strafeLeft = true;
  if (k === "e") keys.strafeRight = true;
  if (k === "x") keys.allStop = true;
  if (e.key === "Shift") keys.sprint = true;
  if (!inExpedition || e.repeat) return;

  if (k === "escape" && isModalOpen()) {
    document.getElementById("retreatOverlay").classList.add("hidden");
    updateLockUI();
    return;
  }
  if (isModalOpen()) return;

  if (k === "r" && myPlayerState && myPlayerState.stationType === "cannon") {
    net.send({ type: "reload_cannon" });
    return;
  }

  if (k === "f") {
    if (myPlayerState && myPlayerState.stationType) {
      net.send({ type: "toggle_station", modUid: myPlayerState.stationUid });
    } else if (hoveredHit && hoveredHit.kind === "crate") {
      net.send({ type: "loot_crate", crateId: hoveredHit.crateId });
    } else if (hoveredHit && hoveredHit.kind === "module") {
      if (hoveredHit.category === "door") net.send({ type: "toggle_door", modUid: hoveredHit.uid });
      else if (hoveredHit.category === "ladder") net.send({ type: "use_ladder", modUid: hoveredHit.uid });
      else if (hoveredHit.category === "helm" || hoveredHit.category === "cannon") net.send({ type: "toggle_station", modUid: hoveredHit.uid });
    } else {
      addFeed("Look directly at a Helm, Cannon, Door, Ladder or Loot Crate while close, then press [F]!", "#f59e0b");
    }
  } else if (k === "1" || k === "2" || k === "3") {
    const map = { "1": "sniper", "2": "pistol", "3": "wrench" };
    activeWeapon = map[k];
    document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.up = false;
  if (k === "s" || k === "arrowdown") keys.down = false;
  if (k === "a" || k === "arrowleft") keys.left = false;
  if (k === "d" || k === "arrowright") keys.right = false;
  if (k === "q") keys.strafeLeft = false;
  if (k === "e") keys.strafeRight = false;
  if (k === "x") keys.allStop = false;
  if (e.key === "Shift") keys.sprint = false;
});

setInterval(() => {
  if (!inExpedition) return;
  const blocked = isModalOpen();
  net.send({
    type: "exp_input",
    up: keys.up && !blocked,
    down: keys.down && !blocked,
    left: keys.left && !blocked,
    right: keys.right && !blocked,
    strafeLeft: keys.strafeLeft && !blocked,
    strafeRight: keys.strafeRight && !blocked,
    sprint: keys.sprint && !blocked,
    allStop: keys.allStop && !blocked,
    localYaw,
    weapon: activeWeapon
  });
}, 50);

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (joined && !inExpedition) {
    const st = computeWalkerStats(draftBp, null, profile?.partInventory || null);
    world.renderHangar(nowMs, dt, st.smokeColor);
    return;
  }

  if (inExpedition && latestExpFrame?.walker) {
    const onStation = Boolean(myPlayerState && myPlayerState.stationType);
    const moving = !onStation && !isModalOpen() && (keys.up || keys.down || keys.left || keys.right);
    if (moving) {
      stepAccum += dt;
      if (stepAccum >= (keys.sprint ? 0.25 : 0.36)) { stepAccum = 0; SFX.play("step"); }
    }

    // Continuous rapid fire while holding Left-Click on an Autocannon!
    if (
      leftMouseHeld &&
      !isModalOpen() &&
      myPlayerState?.stationType === "cannon" &&
      latestExpFrame.cannonHud?.isAuto &&
      latestExpFrame.cannonHud.reloadingMs <= 0 &&
      (nowMs - lastAutoFireSendMs) >= 140
    ) {
      lastAutoFireSendMs = nowMs;
      net.send({ type: "fire_cannon", localYaw, aimPitch });
    }

    world.renderExpedition(nowMs, dt, latestExpFrame, localYaw, aimPitch);
    updateCrosshairInteraction();
  }
}

requestAnimationFrame(animate);
