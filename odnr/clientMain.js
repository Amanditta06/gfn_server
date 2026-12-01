// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller & UI
// Live 3D Hangar (Blender Camera, Snap ON/OFF, Rotation, Deck Expansion)
// Walkable 4-Legged Deck Expedition • Autonomous Helm
// =========================================================================

import {
  DECK_TIERS,
  PARTS,
  RARITIES,
  SCRAPS,
  SCRAP_ORDER,
  computeWalkerStats,
  createStarterBlueprint,
  getDeckDimensions,
  getModuleRotRad
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const world = createWorld3D(canvas);

let authMode = "login";
let joined = false;
let mySessionId = null;
let savedNick = "", savedPass = "";

let profile = null;
let party = null;
let draftBp = createStarterBlueprint();
let hangarTab = "equip";       // "equip" | "craft"
let selectedPartId = "cannon_common";
let selectedModUid = null;
let snapEnabled = true;
let curRotRad = 0;

let inExpedition = false;
let latestExpFrame = null;
let pointerLocked = false;
let camAngle = 0;
let aimPitch = -0.06;
let rightDragging = false, lastDragX = 0, lastDragY = 0;
let hangarOrbiting = false, hangarLastX = 0, hangarLastY = 0, hangarMoved = false;

let activeWeapon = "sniper";
let primaryContextFn = null;
let lastActionSig = "";
let stepAccum = 0;
let lastLegSoundPhase = 0;
let lastFrameMs = performance.now();

const keys = { up: false, down: false, left: false, right: false, sprint: false };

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
  setTimeout(() => el.remove(), 4200);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function isHelmOpen() {
  return !document.getElementById("helmOverlay").classList.contains("hidden");
}

function updateLockUI() {
  const active = joined && inExpedition && !isHelmOpen();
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
      if (!profile.unlockedParts.includes(selectedPartId)) {
        selectedPartId = profile.unlockedParts.find((id) => PARTS[id]?.slot === "deck") || "cannon_common";
      }
      if (!draftBp.modules.some((m) => m.uid === selectedModUid)) selectedModUid = null;
      renderHangar();
      world.rebuildDeckModules(draftBp, selectedModUid);
    }
    else if (msg.type === "party_sync") {
      party = msg;
      if (msg.isLeader && msg.members) {
        const me = msg.members.find((m) => m.name === profile?.name);
        if (me) mySessionId = me.id;
      }
      renderPartyBox();
    }
    else if (msg.type === "expedition_enter") {
      inExpedition = true;
      latestExpFrame = null;
      camAngle = 0;
      aimPitch = -0.06;
      document.getElementById("hangarHud").classList.add("hidden");
      document.getElementById("helmOverlay").classList.add("hidden");
      canvas.classList.remove("hidden");
      document.getElementById("hudTopLeft").classList.remove("hidden");
      document.getElementById("hudTopRight").classList.remove("hidden");
      document.getElementById("weaponBar").classList.remove("hidden");
      document.getElementById("actionBar").classList.remove("hidden");
      world.rebuildDeckModules(msg.blueprint, null);
      updateLockUI();
    }
    else if (msg.type === "exp_frame") {
      latestExpFrame = msg;
      if (msg.crew && profile) {
        const self = msg.crew.find((c) => c.name === profile.name);
        if (self) mySessionId = self.id;
      }
      world.syncCrew(msg.crew, mySessionId);
      updateExpHud(msg);
      updateDeckContext(msg);
    }
    else if (msg.type === "hangar_enter") {
      inExpedition = false;
      latestExpFrame = null;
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
  document.getElementById("actionBar").classList.add("hidden");
  canvas.classList.remove("hidden");
  document.getElementById("hangarHud").classList.remove("hidden");
  world.focusHangarOn(null);
  world.rebuildDeckModules(draftBp, selectedModUid);
  renderHangar();
  renderPartyBox();
}

// ==================== AUTH UI ====================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("tabLoginBtn").className = mode === "login" ? "btn btn-gold" : "btn";
  document.getElementById("tabRegBtn").className = mode === "register" ? "btn btn-gold" : "btn";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Enter 3D Hangar" : "Create Outlaw";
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

// ==================== HANGAR 3D BUILDER & SQUAD UI ====================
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
    world.rebuildDeckModules(draftBp, selectedModUid);
  };

  // Deck size & expand button
  const dim = getDeckDimensions(draftBp.deckLevel || 0);
  const nextTier = DECK_TIERS[(draftBp.deckLevel || 0) + 1];
  document.getElementById("deckSizeLabel").textContent = `${dim.name}`;
  const expBtn = document.getElementById("expandDeckBtn");
  if (!nextTier) {
    expBtn.textContent = "MAX Deck";
    expBtn.disabled = true;
  } else {
    const costTxt = Object.entries(nextTier.cost).map(([k, q]) => `${q} ${k}`).join(", ");
    expBtn.textContent = `Expand (${costTxt})`;
    expBtn.disabled = false;
  }

  renderEngineeringSpecs();
  renderCatalogTabs();
}

document.getElementById("expandDeckBtn").onclick = () => {
  net.send({ type: "save_blueprint", blueprint: draftBp });
  setTimeout(() => net.send({ type: "expand_deck" }), 60);
};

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

  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name}</span>`;

  const iss = document.getElementById("engIssues");
  if (st.canDeploy) {
    iss.style.color = "#4ade80";
    iss.textContent = "✔ Balanced & ready to deploy!";
  } else {
    iss.style.color = "#f87171";
    iss.textContent = "⚠ " + st.issues.join(" • ");
  }
}

function renderCatalogTabs() {
  document.getElementById("tabDeckEquipBtn").className = hangarTab === "equip" ? "btn btn-gold" : "btn";
  document.getElementById("tabCraftBtn").className = hangarTab === "craft" ? "btn btn-gold" : "btn";
  const box = document.getElementById("hangarCatalogBox");
  box.innerHTML = "";

  if (hangarTab === "equip") {
    const ownedDeck = Object.values(PARTS).filter((pt) => pt.slot === "deck" && profile.unlockedParts.includes(pt.id));
    for (const pt of ownedDeck) {
      const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
      const chip = document.createElement("div");
      chip.className = "part-chip" + (selectedPartId === pt.id ? " selected" : "");
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong><br/><small style="color:#cbb696;">${pt.weight}kg • ${pt.powerOut ? "+" + pt.powerOut + "W" : pt.powerUse + "W"}${pt.torque ? ` • ${pt.torque}Nm` : ""}</small></div>
        <button class="btn ${selectedPartId === pt.id ? "btn-green" : ""}">${selectedPartId === pt.id ? "Active" : "Pick"}</button>`;
      chip.onclick = () => { selectedPartId = pt.id; renderCatalogTabs(); };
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

document.getElementById("tabDeckEquipBtn").onclick = () => { hangarTab = "equip"; renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick = () => { hangarTab = "craft"; renderCatalogTabs(); };

// Snap ON/OFF & Rotation Controls in Hangar
const snapBtn = document.getElementById("snapToggleBtn");
snapBtn.onclick = () => {
  snapEnabled = !snapEnabled;
  snapBtn.textContent = snapEnabled ? "Snap: ON" : "Snap: OFF";
  snapBtn.className = snapEnabled ? "btn btn-green" : "btn btn-blue";
  addFeed(snapEnabled ? "🧲 Grid Snap ENABLED" : "🕊 Free Placement (Snap OFF)", "#facc15");
};

function rotateSelectedOrCurrent(deltaRad) {
  curRotRad = wrapAngle(curRotRad + deltaRad);
  if (selectedModUid) {
    const m = draftBp.modules.find((x) => x.uid === selectedModUid);
    if (m) {
      m.rotRad = wrapAngle(getModuleRotRad(m) + deltaRad);
      world.rebuildDeckModules(draftBp, selectedModUid);
    }
  }
}
document.getElementById("rotLeftBtn").onclick = () => rotateSelectedOrCurrent(-0.26);
document.getElementById("rotRightBtn").onclick = () => rotateSelectedOrCurrent(0.26);
document.getElementById("rot90Btn").onclick = () => rotateSelectedOrCurrent(Math.PI * 0.5);

document.getElementById("focusPartBtn").onclick = () => world.focusHangarOn(selectedModUid);
document.getElementById("focusWalkerBtn").onclick = () => world.focusHangarOn(null);

document.getElementById("removeSelectedBtn").onclick = () => {
  if (!selectedModUid) return;
  draftBp.modules = draftBp.modules.filter((m) => m.uid !== selectedModUid);
  selectedModUid = null;
  renderEngineeringSpecs();
  world.rebuildDeckModules(draftBp, null);
};

document.getElementById("saveBpBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "save_blueprint", blueprint: draftBp });
};

document.getElementById("deployBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "deploy_expedition", blueprint: draftBp });
};

// Hangar 3D Viewport Mouse Orbit, Zoom & Module Placement
canvas.addEventListener("pointerdown", (e) => {
  if (!joined || inExpedition) return;
  hangarOrbiting = true;
  hangarLastX = e.clientX;
  hangarLastY = e.clientY;
  hangarMoved = false;
});

window.addEventListener("pointermove", (e) => {
  if (!joined || inExpedition || !hangarOrbiting) return;
  const dx = e.clientX - hangarLastX;
  const dy = e.clientY - hangarLastY;
  if (Math.hypot(dx, dy) > 3) hangarMoved = true;
  hangarLastX = e.clientX;
  hangarLastY = e.clientY;
  world.orbitHangarCamera(dx, dy);
});

window.addEventListener("pointerup", (e) => {
  if (!joined || inExpedition || !hangarOrbiting) return;
  hangarOrbiting = false;
  if (!hangarMoved && e.target === canvas) {
    const picked = world.pickHangarDeckPoint(e.clientX, e.clientY, canvas.getBoundingClientRect());
    if (!picked) return;

    if (picked.hitType === "module") {
      selectedModUid = picked.uid;
      world.rebuildDeckModules(draftBp, selectedModUid);
      return;
    }

    if (picked.hitType === "deck" && selectedPartId && PARTS[selectedPartId]?.slot === "deck" && profile?.unlockedParts.includes(selectedPartId)) {
      const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 99)}`;
      const newMod = {
        uid,
        partId: selectedPartId,
        gx: picked.gx,
        gz: picked.gz,
        rotRad: curRotRad
      };
      if (!snapEnabled) {
        newMod.lx = Math.round(picked.lx * 100) / 100;
        newMod.lz = Math.round(picked.lz * 100) / 100;
      }
      draftBp.modules.push(newMod);
      selectedModUid = uid;
      renderEngineeringSpecs();
      world.rebuildDeckModules(draftBp, selectedModUid);
    }
  }
});

canvas.addEventListener("wheel", (e) => {
  if (!joined || inExpedition) return;
  e.preventDefault();
  world.zoomHangarCamera(e.deltaY);
}, { passive: false });

// ==================== EXPEDITION HUD, HELM & WALKABLE DECK ====================
function updateExpHud(f) {
  const w = f.walker;
  const rInfo = Object.values(RARITIES).find((r) => r.color === f.smokeColor);
  const badge = document.getElementById("smokeBadge");
  badge.style.color = f.smokeColor || "#4ade80";
  badge.textContent = `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"} SMOKE`;

  document.getElementById("walkerStatusTag").textContent = `Speed: ${w.speed.toFixed(1)} u/s • Throttle ${w.throttle} • Steer ${Math.round(w.helmAngle * 45)}°`;
  document.getElementById("hudPowerTag").textContent = `${f.canDeploy ? "ONLINE" : "OFFLINE"} (Max ${f.maxSpeed} u/s)`;
  document.getElementById("hudWeightTag").textContent = `(${Math.round(w.x)}, ${Math.round(w.z)})`;
  document.getElementById("hudExtractTag").textContent = f.nearExtraction ? "🟢 EXTRACTION ZONE" : "";
}

function updateDeckContext(f) {
  const hit = world.raycastDeck(13);
  const insp = document.getElementById("deckInspector");
  const actions = [];
  primaryContextFn = null;

  if (hit && hit.type === "module") {
    insp.textContent = `⚙ ${hit.name} (${hit.category.toUpperCase()}) — Press [E] to interact`;
    if (hit.category === "helm") {
      actions.push({ id: "helm", label: "[E] 🧭 Operate Helm", cls: "btn-gold", fn: openHelmModal });
    }
  } else if (f.nearExtraction) {
    insp.textContent = "🟢 Extraction Beacon Active — Safe to return to Hangar";
    actions.push({ id: "extract", label: "🏁 Return to Hangar", cls: "btn-green", fn: () => net.send({ type: "return_hangar" }) });
  } else {
    insp.textContent = "Walk freely on the deck • Press [E] at the Helm or [H] to set course";
  }

  primaryContextFn = actions.length > 0 ? actions[0].fn : null;
  const sig = actions.map((a) => a.id).join("|");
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

function openHelmModal() {
  keys.up = keys.down = keys.left = keys.right = keys.sprint = rightDragging = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  const curAng = latestExpFrame?.walker?.helmAngle || 0;
  document.getElementById("helmAngleSlider").value = curAng;
  document.getElementById("helmAngleVal").textContent = `${Math.round(curAng * 45)}°`;
  document.getElementById("helmOverlay").classList.remove("hidden");
  updateLockUI();
}

document.getElementById("closeHelmBtn").onclick = () => {
  document.getElementById("helmOverlay").classList.add("hidden");
  updateLockUI();
};
document.getElementById("helmOpenBtn").onclick = openHelmModal;
document.getElementById("hangarReturnBtn").onclick = () => net.send({ type: "return_hangar" });
document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "🔇 Muted" : "🔊 SFX";
};

document.querySelectorAll("[data-thr]").forEach((btn) => {
  btn.onclick = () => {
    const thr = parseInt(btn.dataset.thr, 10);
    const ang = parseFloat(document.getElementById("helmAngleSlider").value) || 0;
    net.send({ type: "set_helm", throttle: thr, helmAngle: ang });
  };
});

document.getElementById("helmAngleSlider").oninput = (e) => {
  const ang = parseFloat(e.target.value) || 0;
  document.getElementById("helmAngleVal").textContent = `${Math.round(ang * 45)}°`;
  net.send({ type: "set_helm", throttle: latestExpFrame?.walker?.throttle ?? 0, helmAngle: ang });
};

document.getElementById("centerHelmBtn").onclick = () => {
  document.getElementById("helmAngleSlider").value = 0;
  document.getElementById("helmAngleVal").textContent = "0°";
  net.send({ type: "set_helm", throttle: latestExpFrame?.walker?.throttle ?? 0, helmAngle: 0 });
};

document.querySelectorAll(".w-slot").forEach((el) => {
  el.onclick = () => {
    activeWeapon = el.dataset.w;
    document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
  };
});

window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => { keys.up = keys.down = keys.left = keys.right = keys.sprint = rightDragging = hangarOrbiting = false; });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inExpedition || isHelmOpen()) return;
  SFX.unlock();
  if (e.button === 2) { rightDragging = true; lastDragX = e.clientX; lastDragY = e.clientY; return; }
  if (e.button === 0 && !pointerLocked && canvas.requestPointerLock) {
    try { canvas.requestPointerLock(); } catch (err) {}
  }
});

window.addEventListener("mouseup", (e) => { if (e.button === 2) rightDragging = false; });

window.addEventListener("mousemove", (e) => {
  if (!inExpedition || isHelmOpen()) return;
  if (pointerLocked) {
    camAngle = wrapAngle(camAngle - e.movementX * 0.0026);
    aimPitch = Math.max(-0.85, Math.min(0.85, aimPitch - e.movementY * 0.0024));
  } else if (rightDragging) {
    const dx = e.clientX - lastDragX, dy = e.clientY - lastDragY;
    lastDragX = e.clientX; lastDragY = e.clientY;
    camAngle = wrapAngle(camAngle - dx * 0.006);
    aimPitch = Math.max(-0.85, Math.min(0.85, aimPitch - dy * 0.0045));
  }
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.up = true;
  if (k === "s" || k === "arrowdown") keys.down = true;
  if (k === "a" || k === "arrowleft") keys.left = true;
  if (k === "d" || k === "arrowright") keys.right = true;
  if (e.key === "Shift") keys.sprint = true;
  if (!joined || e.repeat) return;

  if (!inExpedition) {
    if (k === "f") world.focusHangarOn(selectedModUid);
    else if (k === "r") rotateSelectedOrCurrent(0.26);
    return;
  }

  if (k === "escape" && isHelmOpen()) {
    document.getElementById("helmOverlay").classList.add("hidden");
    updateLockUI();
  } else if (k === "h") {
    if (isHelmOpen()) { document.getElementById("helmOverlay").classList.add("hidden"); updateLockUI(); }
    else openHelmModal();
  } else if (k === "e" && !isHelmOpen()) {
    if (primaryContextFn) primaryContextFn();
    else openHelmModal();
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
  if (e.key === "Shift") keys.sprint = false;
});

setInterval(() => {
  if (!inExpedition) return;
  const blocked = isHelmOpen();
  net.send({
    type: "exp_input",
    up: keys.up && !blocked,
    down: keys.down && !blocked,
    left: keys.left && !blocked,
    right: keys.right && !blocked,
    sprint: keys.sprint && !blocked,
    localYaw: camAngle,
    weapon: activeWeapon
  });
}, 50);

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (joined && !inExpedition) {
    world.renderHangarPreview(nowMs, dt, draftBp);
    return;
  }

  if (inExpedition && latestExpFrame?.walker) {
    const w = latestExpFrame.walker;
    const movingOnDeck = keys.up || keys.down || keys.left || keys.right;
    if (movingOnDeck && !isHelmOpen()) {
      stepAccum += dt;
      if (stepAccum >= (keys.sprint ? 0.25 : 0.36)) { stepAccum = 0; SFX.play("step"); }
    }
    if (Math.abs(w.speed) > 2) {
      const halfCycles = Math.floor((w.legPhase || 0) / Math.PI);
      if (halfCycles !== lastLegSoundPhase) {
        lastLegSoundPhase = halfCycles;
        SFX.play("legStep");
      }
    }

    world.renderExpedition(nowMs, dt, w, latestExpFrame.smokeColor, camAngle, aimPitch);
  }
}

requestAnimationFrame(animate);
