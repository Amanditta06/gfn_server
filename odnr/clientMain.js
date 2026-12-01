// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller & UI
// Blender Gizmos & Panel-by-Panel Hangar • Direct Helm/Cannon [F] • Fixed WASD
// =========================================================================

import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  SCRAPS,
  SCRAP_ORDER,
  computeWalkerStats,
  createStarterBlueprint,
  getModulePos,
  getModuleRotRad
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const promptEl = document.getElementById("interactPrompt");

let authMode = "login";
let joined = false;
let mySessionId = null;
let savedNick = "", savedPass = "";

let profile = null;
let party = null;
let draftBp = createStarterBlueprint();
let hangarTab = "add";         // "add" | "craft"
let selectedModUid = null;
let snapEnabled = true;
let gizmoMode = "translate";   // "translate" | "rotate"

let inExpedition = false;
let latestExpFrame = null;
let myCrewState = null;
let hoveredStation = null;     // { uid, category, name, distance } ONLY when close & looking!
let lastWorldAim = { worldYaw: 0, aimPitch: 0 };

let pointerLocked = false;
let localYaw = 0;              // Strictly in Walker local space (0 = looking toward Bow -Z!)
let aimPitch = -0.06;
let rightDragging = false, lastDragX = 0, lastDragY = 0;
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
  onLegStep: () => {
    if (inExpedition) SFX.play("legStep");
  }
});

try { document.getElementById("nickInput").value = localStorage.getItem("odnr_nick") || ""; } catch (e) {}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[m]));
}

function addFeed(text, color = "#facc15") {
  const el = document.createElement("div");
  el.className = "feed-item";
  el.style.color = color;
  el.textContent = text;
  document.getElementById("feed").appendChild(el);
  setTimeout(() => el.remove(), 4400);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function updateLockUI() {
  const active = joined && inExpedition;
  document.getElementById("crosshair").classList.toggle("hidden", !active);
  document.getElementById("lockPrompt").classList.toggle("hidden", !active || pointerLocked);
}

document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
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
        renderHangar();
        world.rebuildWalker(draftBp, selectedModUid);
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
      myCrewState = null;
      hoveredStation = null;
      localYaw = 0;
      aimPitch = -0.05;

      document.getElementById("hangarHud").classList.add("hidden");
      canvas.classList.remove("hidden");
      document.getElementById("hudTopLeft").classList.remove("hidden");
      document.getElementById("hudTopRight").classList.remove("hidden");
      document.getElementById("weaponBar").classList.remove("hidden");

      world.rebuildWalker(msg.blueprint, null);
      world.setSceneMode("expedition");
      updateLockUI();
    }
    else if (msg.type === "exp_frame") {
      latestExpFrame = msg;
      if (msg.crew && profile) {
        const self = msg.crew.find((c) => c.name === profile.name);
        if (self) { mySessionId = self.id; myCrewState = self; }
      }
      world.syncCrew(msg.crew, mySessionId);
      updateExpHud(msg);
    }
    else if (msg.type === "cannon_fired") {
      SFX.play("cannon");
      world.spawnCannonShot(msg);
    }
    else if (msg.type === "hangar_enter") {
      inExpedition = false;
      latestExpFrame = null;
      myCrewState = null;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      showHangarScreen();
    }
    else if (msg.type === "sfx") SFX.play(msg.k);
    else if (msg.type === "toast") addFeed(msg.text, msg.color);
  }
});
net.connect();

function showHangarScreen() {
  document.getElementById("crosshair").classList.add("hidden");
  document.getElementById("lockPrompt").classList.add("hidden");
  document.getElementById("hudTopLeft").classList.add("hidden");
  document.getElementById("hudTopRight").classList.add("hidden");
  document.getElementById("weaponBar").classList.add("hidden");
  document.getElementById("helmGaugeHud").classList.add("hidden");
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

// ==================== BLENDER-STYLE 3D HANGAR FORGE UI ====================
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
  const mod = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (!mod || !PARTS[mod.partId]) {
    tag.textContent = "Click any piece on the Walker";
  } else {
    tag.textContent = `Selected: ${PARTS[mod.partId].name}`;
  }
}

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
  const unlockedLegs = Object.values(PARTS).filter((pt) => pt.slot === "legs" && profile.unlockedParts.includes(pt.id));
  for (const l of unlockedLegs) {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = `${l.name} [${RARITIES[l.rarity]?.name}]`;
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
  const st = computeWalkerStats(draftBp);
  const wPct = Math.min(100, Math.round((st.weight / Math.max(1, st.maxWeight)) * 100));
  const pPct = Math.min(100, Math.round((st.powerUse / Math.max(1, st.powerOut)) * 100));
  const tPct = Math.min(100, Math.round((st.torque / Math.max(1, st.reqTorque)) * 100));

  document.getElementById("engWeightTxt").textContent = `${st.weight} / ${st.maxWeight} kg`;
  const wBar = document.getElementById("engWeightBar");
  wBar.style.width = `${wPct}%`;
  wBar.style.background = st.weight > st.maxWeight ? "#ef4444" : "#22c55e";

  document.getElementById("engPowerTxt").textContent = `${st.powerUse} / ${st.powerOut} W`;
  const pBar = document.getElementById("engPowerBar");
  pBar.style.width = `${pPct}%`;
  pBar.style.background = st.powerUse > st.powerOut ? "#ef4444" : "#38bdf8";

  document.getElementById("engTorqueTxt").textContent = `${st.torque} / ${st.reqTorque} Nm`;
  const tBar = document.getElementById("engTorqueBar");
  tBar.style.width = `${tPct}%`;
  tBar.style.background = st.torque < st.reqTorque ? "#ef4444" : "#facc15";

  document.getElementById("engPanelsTxt").textContent = `${st.panelCount} panels`;
  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name}</span>`;

  const iss = document.getElementById("engIssues");
  if (st.canDeploy) {
    iss.style.color = "#4ade80";
    iss.textContent = "✔ Balanced & ready for desert deployment!";
  } else {
    iss.style.color = "#f87171";
    iss.textContent = "⚠ " + st.issues.join(" • ");
  }
}

function spawnPartOntoWalker(partId) {
  const spec = PARTS[partId];
  if (!spec || spec.slot !== "deck") return;

  // Smart default spawn: next to currently selected piece (or slightly right of center for panels)
  let lx = 0, ly = 0, lz = 0, rotRad = 0;
  const sel = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (sel) {
    const p = getModulePos(sel);
    lx = p.lx + (spec.category === "panel" ? ODNR_CONFIG.deckTileSize : 1.7);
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
  updateSelectedTag();
  SFX.play("craft");
}

function duplicateSelectedPart() {
  if (!selectedModUid) return;
  const src = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!src) return;
  const spec = PARTS[src.partId];
  const p = getModulePos(src);
  const step = spec?.category === "panel" ? ODNR_CONFIG.deckTileSize : 1.7;
  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({
    uid,
    partId: src.partId,
    lx: Math.min(ODNR_CONFIG.maxBuildRadius, p.lx + step),
    ly: p.ly,
    lz: p.lz,
    rotRad: getModuleRotRad(src)
  });
  selectedModUid = uid;
  world.rebuildWalker(draftBp, selectedModUid);
  renderEngineeringSpecs();
  updateSelectedTag();
  SFX.play("craft");
}

function deleteSelectedPart() {
  if (!selectedModUid) return;
  draftBp.modules = draftBp.modules.filter((m) => m.uid !== selectedModUid);
  selectedModUid = null;
  world.rebuildWalker(draftBp, null);
  renderEngineeringSpecs();
  updateSelectedTag();
}

function renderCatalogTabs() {
  document.getElementById("tabAddBtn").className = hangarTab === "add" ? "btn btn-gold" : "btn";
  document.getElementById("tabCraftBtn").className = hangarTab === "craft" ? "btn btn-gold" : "btn";
  document.getElementById("catalogHint").textContent = hangarTab === "add"
    ? "Click + Add to spawn a deck panel or module onto your Walker, then drag its 3D gizmos!"
    : "Craft stronger Legs, Engines, Generators, Cannons & Armored Panels using desert scrap.";

  const box = document.getElementById("hangarCatalogBox");
  box.innerHTML = "";

  if (hangarTab === "add") {
    const ownedDeck = Object.values(PARTS).filter((pt) => pt.slot === "deck" && profile.unlockedParts.includes(pt.id));
    for (const pt of ownedDeck) {
      const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
      const chip = document.createElement("div");
      chip.className = "part-chip";
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong><br/><small style="color:#cbb696;">${pt.weight}kg${pt.powerOut ? ` • +${pt.powerOut}W` : pt.powerUse ? ` • -${pt.powerUse}W` : ""}${pt.torque ? ` • ${pt.torque}Nm` : ""}</small></div>
        <button class="btn btn-green">+ Add</button>`;
      chip.querySelector("button").onclick = () => spawnPartOntoWalker(pt.id);
      box.appendChild(chip);
    }
    return;
  }

  for (const pt of Object.values(PARTS)) {
    const owned = profile.unlockedParts.includes(pt.id);
    const rInfo = RARITIES[pt.rarity] || RARITIES.common;
    const costStr = Object.entries(pt.craft || {}).map(([k, q]) => {
      const have = profile.scraps[k] || 0;
      const col = have >= q ? "#4ade80" : "#fca5a5";
      return `<span style="color:${col};">${k}: ${have}/${q}</span>`;
    }).join(" • ");

    const chip = document.createElement("div");
    chip.className = "part-chip";
    chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[${rInfo.name}]</small><br/><small style="color:#cbb696;">${costStr}</small></div>
      <button class="btn ${owned ? "btn-green" : "btn-gold"}" ${owned ? "disabled" : ""}>${owned ? "Owned" : "Craft"}</button>`;
    if (!owned) chip.querySelector("button").onclick = () => net.send({ type: "craft_part", partId: pt.id });
    box.appendChild(chip);
  }
}

document.getElementById("tabAddBtn").onclick = () => { hangarTab = "add"; renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick = () => { hangarTab = "craft"; renderCatalogTabs(); };

function setGizmo(mode) {
  gizmoMode = mode;
  world.setGizmoMode(mode);
  document.getElementById("modeMoveBtn").className = mode === "translate" ? "btn btn-gold" : "btn";
  document.getElementById("modeRotBtn").className = mode === "rotate" ? "btn btn-gold" : "btn";
}

function toggleSnap() {
  snapEnabled = !snapEnabled;
  world.setSnapEnabled(snapEnabled);
  const b = document.getElementById("snapToggleBtn");
  b.textContent = snapEnabled ? "[S] Snap: ON" : "[S] Snap: OFF";
  b.className = snapEnabled ? "btn btn-green" : "btn btn-blue";
}

document.getElementById("modeMoveBtn").onclick = () => setGizmo("translate");
document.getElementById("modeRotBtn").onclick = () => setGizmo("rotate");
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

// Click selection on 3D Hangar Canvas (only selects when not dragging orbit or gizmo!)
let ptrDownX = 0, ptrDownY = 0;
canvas.addEventListener("pointerdown", (e) => {
  if (!joined || inExpedition) return;
  ptrDownX = e.clientX; ptrDownY = e.clientY;
});
canvas.addEventListener("pointerup", (e) => {
  if (!joined || inExpedition || e.button !== 0) return;
  if (world.isGizmoDragging()) return;
  if (Math.hypot(e.clientX - ptrDownX, e.clientY - ptrDownY) > 5) return;

  const pickedUid = world.pickHangarModule(e.clientX, e.clientY);
  selectedModUid = pickedUid;
  world.selectModule(selectedModUid);
  updateSelectedTag();
});

// ==================== EXPEDITION HUD & DIRECT HELM / CANNON INTERACTION ====================
function updateExpHud(f) {
  const w = f.walker;
  const rInfo = Object.values(RARITIES).find((r) => r.color === f.smokeColor);
  const badge = document.getElementById("smokeBadge");
  badge.style.color = f.smokeColor || "#4ade80";
  badge.textContent = `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"} SMOKE`;

  const spdTotal = Math.hypot(w.vFwd || 0, w.vStrafe || 0);
  const thrPct = Math.round(((w.throttle || 0) / 3) * 100);
  const turnDeg = Math.round((w.helmTurn || 0) * 45);
  const strPct = Math.round((w.helmStrafe || 0) * 100);

  document.getElementById("walkerStatusTag").textContent = `Speed: ${spdTotal.toFixed(1)} u/s (Fwd ${w.vFwd.toFixed(1)} / Str ${w.vStrafe.toFixed(1)})`;
  document.getElementById("hudHelmLockTag").textContent = `Thr ${thrPct}% • Turn ${turnDeg}° • Str ${strPct}%`;
  document.getElementById("hudPowerTag").textContent = `${f.canDeploy ? "ONLINE" : "OFFLINE"} (Max ${f.maxSpeed} u/s)`;
  document.getElementById("hudPosTag").textContent = `(${Math.round(w.x)}, ${Math.round(w.z)})`;
  document.getElementById("hudExtractTag").textContent = f.nearExtraction ? "🟢 IN EXTRACTION ZONE" : "";

  // Direct In-World Helm Gauge HUD (ONLY shown while physically holding the Helm!)
  const onHelm = myCrewState && myCrewState.stationType === "helm";
  document.getElementById("helmGaugeHud").classList.toggle("hidden", !onHelm);
  if (onHelm) {
    document.getElementById("gThrottle").textContent = `${thrPct}%`;
    document.getElementById("gTurn").textContent = `${turnDeg > 0 ? "+" : ""}${turnDeg}°`;
    document.getElementById("gStrafe").textContent = `${strPct > 0 ? "+" : ""}${strPct}%`;
  }
}

function updateCrosshairInteraction() {
  if (!inExpedition) return;

  const onStation = myCrewState && myCrewState.stationType;
  if (onStation) {
    hoveredStation = null;
    promptEl.classList.remove("hidden");
    promptEl.textContent = onStation === "helm"
      ? "[F] Step Off Helm (Settings Stay Locked!)"
      : "[Left-Click] Fire Cannon • [F] Release Cannon";
    return;
  }

  // Strictly require looking directly at the Helm or Cannon within 6.5 units!
  const hit = world.raycastCrosshairModule(6.5);
  if (hit && (hit.category === "helm" || hit.category === "cannon")) {
    hoveredStation = hit;
    promptEl.classList.remove("hidden");
    promptEl.textContent = hit.category === "helm"
      ? "[F] Take Helm Controls"
      : `[F] Man ${hit.name}`;
    document.getElementById("deckInspector").textContent = `Looking at ${hit.name} (${hit.distance.toFixed(1)}m) — Press [F]`;
  } else {
    hoveredStation = null;
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = hit
      ? `⚙ ${hit.name}`
      : "Walk up & look directly at the Helm or Cannon, then press [F]";
  }
}

document.getElementById("hangarReturnBtn").onclick = () => net.send({ type: "return_hangar" });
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
  keys.up = keys.down = keys.left = keys.right = keys.strafeLeft = keys.strafeRight = keys.sprint = keys.allStop = rightDragging = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inExpedition) return;
  SFX.unlock();
  if (e.button === 2) { rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY; return; }
  if (e.button === 0) {
    if (!pointerLocked && canvas.requestPointerLock) {
      try { canvas.requestPointerLock(); } catch (err) {}
      return;
    }
    if (myCrewState && myCrewState.stationType === "cannon") {
      net.send({ type: "fire_cannon", aimYaw: lastWorldAim.worldYaw, aimPitch: lastWorldAim.aimPitch });
    }
  }
});

window.addEventListener("mouseup", (e) => { if (e.button === 2) rightDragging = false; });

window.addEventListener("mousemove", (e) => {
  if (!inExpedition) return;
  if (pointerLocked) {
    // Mouse Right -> decreases localYaw (Right-Handed: turns smoothly to Starboard!)
    localYaw = wrapAngle(localYaw - e.movementX * 0.0025);
    aimPitch = Math.max(-0.95, Math.min(0.95, aimPitch - e.movementY * 0.0023));
  } else if (rightDragging) {
    const dx = e.clientX - lastDragX, dy = e.clientY - lastDragY;
    lastDragX = e.clientX; lastDragY = e.clientY;
    localYaw = wrapAngle(localYaw - dx * 0.0055);
    aimPitch = Math.max(-0.95, Math.min(0.95, aimPitch - dy * 0.0045));
  }
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();

  // HANGAR BLENDER SHORTCUTS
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

  // DIRECT STATION GRAB / RELEASE ([F] ONLY IF LOOKING AT HELM/CANNON OR ALREADY ON ONE!)
  if (k === "f") {
    if (myCrewState && myCrewState.stationType) {
      net.send({ type: "toggle_station", modUid: myCrewState.stationUid });
    } else if (hoveredStation) {
      net.send({ type: "toggle_station", modUid: hoveredStation.uid });
    } else {
      addFeed("Look directly at the Helm or a Cannon while standing close, then press [F]!", "#f59e0b");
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
  net.send({
    type: "exp_input",
    up: keys.up,
    down: keys.down,
    left: keys.left,
    right: keys.right,
    strafeLeft: keys.strafeLeft,
    strafeRight: keys.strafeRight,
    sprint: keys.sprint,
    allStop: keys.allStop,
    localYaw,
    weapon: activeWeapon
  });
}, 50);

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (joined && !inExpedition) {
    const st = computeWalkerStats(draftBp);
    world.renderHangar(nowMs, dt, st.smokeColor);
    return;
  }

  if (inExpedition && latestExpFrame?.walker) {
    const onStation = Boolean(myCrewState && myCrewState.stationType);
    const movingOnDeck = !onStation && (keys.up || keys.down || keys.left || keys.right);
    if (movingOnDeck) {
      stepAccum += dt;
      if (stepAccum >= (keys.sprint ? 0.25 : 0.36)) { stepAccum = 0; SFX.play("step"); }
    }

    lastWorldAim = world.renderExpedition(nowMs, dt, latestExpFrame.walker, latestExpFrame.smokeColor, localYaw, aimPitch);
    updateCrosshairInteraction();
  }
}

requestAnimationFrame(animate);
