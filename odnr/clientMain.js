// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller & UI
// Hangar Builder (Weight • Power • Torque) • Squad Lobby • Walkable 4-Legged Deck
// =========================================================================

import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  SCRAPS,
  SCRAP_ORDER,
  computeWalkerStats,
  createStarterBlueprint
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

let inExpedition = false;
let latestExpFrame = null;
let pointerLocked = false;
let camAngle = 0;
let aimPitch = -0.06;
let rightDragging = false, lastDragX = 0, lastDragY = 0;
let activeWeapon = "sniper";
let primaryContextFn = null;
let lastActionSig = "";
let stepAccum = 0;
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
      renderHangar();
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
      document.getElementById("hangarScreen").classList.add("hidden");
      document.getElementById("helmOverlay").classList.add("hidden");
      canvas.classList.remove("hidden");
      document.getElementById("hudTopLeft").classList.remove("hidden");
      document.getElementById("hudTopRight").classList.remove("hidden");
      document.getElementById("weaponBar").classList.remove("hidden");
      document.getElementById("actionBar").classList.remove("hidden");
      world.rebuildDeckModules(msg.blueprint);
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
  canvas.classList.add("hidden");
  document.getElementById("crosshair").classList.add("hidden");
  document.getElementById("lockPrompt").classList.add("hidden");
  document.getElementById("hudTopLeft").classList.add("hidden");
  document.getElementById("hudTopRight").classList.add("hidden");
  document.getElementById("weaponBar").classList.add("hidden");
  document.getElementById("actionBar").classList.add("hidden");
  document.getElementById("hangarScreen").classList.remove("hidden");
  renderHangar();
  renderPartyBox();
}

// ==================== AUTH UI ====================
function setAuthMode(mode) {
  authMode = mode;
  document.getElementById("tabLoginBtn").className = mode === "login" ? "btn btn-gold" : "btn";
  document.getElementById("tabRegBtn").className = mode === "register" ? "btn btn-gold" : "btn";
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Enter Hangar" : "Create Outlaw";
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

// ==================== HANGAR BUILDER & SQUAD UI ====================
function renderPartyBox() {
  const box = document.getElementById("partyInfo");
  if (!party) { box.textContent = "Solo"; return; }
  const names = (party.members || []).map((m) => `${escapeHtml(m.name)}${m.isLeader ? " ★" : ""}`).join(", ");
  box.innerHTML = `Invite Code: <b style="color:#facc15;letter-spacing:1px;">${escapeHtml(party.code)}</b> (${party.members.length}/${party.maxSize})<br/><span style="color:#cbd5e1;">Crew: ${names || "You"}</span>`;
}

document.getElementById("joinPartyBtn").onclick = () => {
  const code = document.getElementById("partyCodeInput").value.trim().toUpperCase();
  if (code) net.send({ type: "join_party", code });
};
document.getElementById("newPartyBtn").onclick = () => net.send({ type: "new_party" });

function renderHangar() {
  if (!profile) return;
  document.getElementById("hangarMeta").textContent = `Outlaw: ${profile.name} • Season #${profile.seasonId || 1} (${profile.daysUntilWipe ?? 30}d) • ${profile.credits} Cr`;
  document.getElementById("walkerNameInput").value = draftBp.name || "Walker";

  // Scrap stash
  document.getElementById("scrapStashTxt").innerHTML = SCRAP_ORDER.map((k) => {
    const sc = SCRAPS[k];
    return `<span style="color:${sc.color};font-weight:800;">${sc.icon} ${sc.name}: ${profile.scraps[k] || 0}</span>`;
  }).join("<br/>");

  // 4-leg spider chassis dropdown
  const legsSel = document.getElementById("legsSelect");
  legsSel.innerHTML = "";
  const unlockedLegs = Object.values(PARTS).filter((pt) => pt.slot === "legs" && profile.unlockedParts.includes(pt.id));
  for (const l of unlockedLegs) {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = `${l.name} (${RARITIES[l.rarity]?.name})`;
    legsSel.appendChild(opt);
  }
  legsSel.value = draftBp.legsId;
  legsSel.onchange = () => { draftBp.legsId = legsSel.value; renderEngineeringSpecs(); };

  renderEngineeringSpecs();
  renderDeckGrid();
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

  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name} (${rInfo.color === "#22c55e" ? "Green" : rInfo.color === "#3b82f6" ? "Blue" : rInfo.color === "#a855f7" ? "Purple" : rInfo.color === "#eab308" ? "Yellow" : "Red"})</span>`;

  const iss = document.getElementById("engIssues");
  if (st.canDeploy) {
    iss.style.color = "#4ade80";
    iss.textContent = "✔ Walker balanced & ready for desert deployment!";
  } else {
    iss.style.color = "#f87171";
    iss.textContent = "⚠ " + st.issues.join(" • ");
  }
}

function renderDeckGrid() {
  const grid = document.getElementById("deckGrid");
  grid.innerHTML = "";
  const modMap = new Map();
  for (const m of (draftBp.modules || [])) modMap.set(`${m.gx},${m.gz}`, m);

  for (let gz = 0; gz < ODNR_CONFIG.deckRows; gz++) {
    for (let gx = 0; gx < ODNR_CONFIG.deckCols; gx++) {
      const key = `${gx},${gz}`;
      const existing = modMap.get(key);
      const cell = document.createElement("div");
      cell.className = "deck-cell" + (existing ? " has-mod" : "");

      if (existing && PARTS[existing.partId]) {
        const pt = PARTS[existing.partId];
        const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
        cell.style.borderColor = rCol;
        cell.innerHTML = `<span style="color:${rCol};">●</span><span>${escapeHtml(pt.name.split(" ")[0])}</span>`;
      } else {
        cell.innerHTML = `<span style="opacity:0.45;">+</span>`;
      }

      cell.onclick = () => {
        const idx = draftBp.modules.findIndex((x) => x.gx === gx && x.gz === gz);
        if (idx >= 0) {
          // Toggle off if already placed
          draftBp.modules.splice(idx, 1);
        } else if (selectedPartId && PARTS[selectedPartId]?.slot === "deck" && profile.unlockedParts.includes(selectedPartId)) {
          draftBp.modules.push({
            uid: `m_${gx}_${gz}_${Date.now().toString(36).slice(-3)}`,
            partId: selectedPartId,
            gx,
            gz,
            rot: 0
          });
        }
        renderEngineeringSpecs();
        renderDeckGrid();
      };
      grid.appendChild(cell);
    }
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
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong> <small style="color:#cbb696;">[${RARITIES[pt.rarity]?.name}] • ${pt.weight}kg • ${pt.powerOut ? "+" + pt.powerOut + "W" : pt.powerUse + "W"} • ${pt.torque ? pt.torque + "Nm" : ""}</small></div>
        <button class="btn ${selectedPartId === pt.id ? "btn-green" : ""}">${selectedPartId === pt.id ? "Selected" : "Pick"}</button>`;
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
      return `<span style="color:${col};">${SCRAPS[k]?.icon || ""} ${k}: ${have}/${q}</span>`;
    }).join(" • ");

    const chip = document.createElement("div");
    chip.className = "part-chip";
    chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#cbb696;">${rInfo.name} (${pt.slot === "legs" ? `Max ${pt.maxWeight}kg • Req ${pt.reqTorque}Nm` : `${pt.weight}kg${pt.powerOut ? ` • +${pt.powerOut}W` : pt.powerUse ? ` • ${pt.powerUse}W` : ""}${pt.torque ? ` • ${pt.torque}Nm` : ""}`})<br/>${costStr}</small></div>
      <button class="btn ${owned ? "btn-green" : "btn-gold"}" ${owned ? "disabled" : ""}>${owned ? "Crafted" : "Craft"}</button>`;
    if (!owned) {
      chip.querySelector("button").onclick = () => net.send({ type: "craft_part", partId: pt.id });
    }
    box.appendChild(chip);
  }
}

document.getElementById("tabDeckEquipBtn").onclick = () => { hangarTab = "equip"; renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick = () => { hangarTab = "craft"; renderCatalogTabs(); };

document.getElementById("saveBpBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "save_blueprint", blueprint: draftBp });
};

document.getElementById("deployBtn").onclick = () => {
  draftBp.name = document.getElementById("walkerNameInput").value.trim() || "Walker";
  net.send({ type: "save_blueprint", blueprint: draftBp });
  setTimeout(() => net.send({ type: "deploy_expedition" }), 80);
};

// ==================== EXPEDITION HUD, AUTONOMOUS HELM & CONTROLS ====================
function updateExpHud(f) {
  const w = f.walker;
  const rInfo = RARITIES[f.smokeColor] ? null : Object.values(RARITIES).find((r) => r.color === f.smokeColor);
  const badge = document.getElementById("smokeBadge");
  badge.style.color = f.smokeColor || "#4ade80";
  badge.textContent = `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"} SMOKE`;

  document.getElementById("walkerStatusTag").textContent = `Speed: ${w.speed.toFixed(1)} u/s • Throttle ${w.throttle} • Steer ${Math.round(w.helmAngle * 45)}°`;
  document.getElementById("hudPowerTag").textContent = `${f.canDeploy ? "ONLINE" : "OFFLINE"} (Max ${f.maxSpeed} u/s)`;
  document.getElementById("hudWeightTag").textContent = `Pos (${Math.round(w.x)}, ${Math.round(w.z)})`;
  document.getElementById("hudExtractTag").textContent = f.nearExtraction ? "🟢 IN EXTRACTION ZONE" : "";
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
  const thr = latestExpFrame?.walker?.throttle ?? 0;
  net.send({ type: "set_helm", throttle: thr, helmAngle: ang });
};

document.getElementById("centerHelmBtn").onclick = () => {
  document.getElementById("helmAngleSlider").value = 0;
  document.getElementById("helmAngleVal").textContent = "0°";
  const thr = latestExpFrame?.walker?.throttle ?? 0;
  net.send({ type: "set_helm", throttle: thr, helmAngle: 0 });
};

document.querySelectorAll(".w-slot").forEach((el) => {
  el.onclick = () => {
    activeWeapon = el.dataset.w;
    document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
  };
});

window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => { keys.up = keys.down = keys.left = keys.right = keys.sprint = rightDragging = false; });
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
  if (!inExpedition || e.repeat) return;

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

let lastLegSoundPhase = 0;

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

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
