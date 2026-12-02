// =========================================================================
// odnr/clientMain.js — Outlaw Desert: No Return Client Controller & UI
// Black Fade Transitions • Main Hangar & 3D Forge • 3D Item Preview Card
// Interactive Chests/Crates (10/30) • Beds (10s Claim) • Jump • Caliber Ammo
// =========================================================================

import {
  ODNR_CONFIG,
  PARTS,
  ITEMS,
  RARITIES,
  SCRAPS,
  SCRAP_ORDER,
  getItemDef,
  computeWalkerStats,
  countBlueprintParts,
  createStarterBlueprint,
  getModulePos,
  getModuleRotRad,
  clampCannonRelativeYaw
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createWorld3D, createItemPreview3D } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const promptEl = document.getElementById("interactPrompt");
const fadeOverlay = document.getElementById("fadeOverlay");
const fadeTextEl = document.getElementById("fadeText");

const WOOD_METAL_SWAP = {
  panel_wood: "panel_iron", panel_iron: "panel_wood",
  wall_wood: "wall_metal", wall_metal: "wall_wood",
  window_wood: "window_metal", window_metal: "window_wood",
  windshield_wood: "windshield_metal", windshield_metal: "windshield_wood",
  door_wood: "door_metal", door_metal: "door_wood",
  fence_wood: "fence_metal", fence_metal: "fence_wood",
  roof_wood: "roof_metal", roof_metal: "roof_wood",
  roof_hatch_wood: "roof_hatch_metal", roof_hatch_metal: "roof_hatch_wood",
  stairs_wood: "stairs_metal", stairs_metal: "stairs_wood",
  bed_wood: "bed_metal", bed_metal: "bed_wood"
};

let authMode = "login";
let joined = false;
let mySessionId = null;
let myNameLower = "";
let savedNick = "", savedPass = "";

let profile = null;
let party = null;
let draftBp = createStarterBlueprint();
let hangarArea = "main";        // "main" (Loadout Hub) | "forge" (3D Walker Builder)
let hangarTab = "build";        // "build" | "tech" | "craft" | "ammo"
let selectedModUid = null;
let snapEnabled = true;
let gizmoMode = "translate";

let inExpedition = false;
let latestExpFrame = null;
let myPlayerState = null;
let prevOnWalkerId = null;
let hoveredHit = null;
let invOpen = false;
let lastInvSig = "";
let previewItemId = null;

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
  strafeLeft: false, strafeRight: false, sprint: false,
  jump: false, allStop: false, holdingF: false
};

const world = createWorld3D(canvas, {
  onBlueprintTransform: (uid, lx, ly, lz, rotRad) => {
    const m = draftBp.modules.find((x) => x.uid === uid);
    if (m) { m.lx = lx; m.ly = ly; m.lz = lz; m.rotRad = rotRad; }
    renderEngineeringSpecs();
  },
  onLegStep: () => { if (inExpedition) SFX.play("legStep"); }
});

const itemPreview3D = createItemPreview3D(document.getElementById("itemPreviewCanvas"));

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
  const feed = document.getElementById("feed");
  feed.appendChild(el);
  while (feed.children.length > 5) feed.firstChild.remove();
  setTimeout(() => el.remove(), 4600);
}

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

// ==================== BLACK FADE SCREEN TRANSITION ====================
let fadeTimer1 = null, fadeTimer2 = null;
function runFadeTransition(label, midFn) {
  clearTimeout(fadeTimer1);
  clearTimeout(fadeTimer2);
  fadeTextEl.textContent = label || "LOADING...";
  fadeOverlay.classList.add("active");
  fadeTimer1 = setTimeout(() => {
    try { if (midFn) midFn(); } catch (e) { console.error(e); }
    fadeTimer2 = setTimeout(() => {
      fadeOverlay.classList.remove("active");
    }, 220);
  }, 390);
}

// ==================== CORNER 3D ITEM PREVIEW CARD ====================
function showItemPreview(itemId) {
  const def = getItemDef(itemId);
  const card = document.getElementById("itemPreviewCard");
  if (!def) {
    previewItemId = null;
    card.classList.add("hidden");
    return;
  }
  previewItemId = itemId;
  const rInfo = RARITIES[def.rarity] || RARITIES.common;
  card.style.borderColor = rInfo.color;
  document.getElementById("itemPreviewName").textContent = def.name;
  const rEl = document.getElementById("itemPreviewRarity");
  rEl.textContent = `${rInfo.name} • ${def.kind.toUpperCase()}`;
  rEl.style.color = rInfo.color;
  document.getElementById("itemPreviewDesc").textContent = def.desc || "";
  itemPreview3D.setItem(itemId);
  card.classList.remove("hidden");
}

function hideItemPreview() {
  previewItemId = null;
  document.getElementById("itemPreviewCard").classList.add("hidden");
}

function isAnyModalOpen() {
  return (
    invOpen ||
    !document.getElementById("retreatOverlay").classList.contains("hidden") ||
    !document.getElementById("deathOverlay").classList.contains("hidden")
  );
}

function updateLockUI() {
  const active = joined && inExpedition && !isAnyModalOpen();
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
      myNameLower = String(msg.name || "").toLowerCase();
      document.getElementById("loginScreen").classList.add("hidden");
      showHangarScreen("main");
    }
    else if (msg.type === "profile_sync") {
      profile = msg;
      myNameLower = String(msg.name || "").toLowerCase();
      draftBp = JSON.parse(JSON.stringify(msg.blueprint || createStarterBlueprint()));
      if (!draftBp.modules.some((m) => m.uid === selectedModUid)) selectedModUid = null;
      if (!inExpedition) {
        world.rebuildHangarWalker(draftBp, selectedModUid);
        renderHangarAll();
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
      runFadeTransition("DEPLOYING TO OUTLAW DESERT...", () => {
        inExpedition = true;
        latestExpFrame = null;
        myPlayerState = null;
        prevOnWalkerId = msg.walkerId;
        hoveredHit = null;
        invOpen = false;
        lastInvSig = "";
        leftMouseHeld = false;
        localYaw = 0;
        aimPitch = -0.05;
        hideItemPreview();

        document.getElementById("hangarHud").classList.add("hidden");
        document.getElementById("retreatOverlay").classList.add("hidden");
        document.getElementById("deathOverlay").classList.add("hidden");
        document.getElementById("invOverlay").classList.add("hidden");
        canvas.classList.remove("hidden");
        document.getElementById("hudTopLeft").classList.remove("hidden");
        document.getElementById("hudTopRight").classList.remove("hidden");
        document.getElementById("weaponBar").classList.remove("hidden");

        world.loadProceduralWorld(msg.world);
        world.setExpeditionWalkers(msg.walkers || []);
        world.setSceneMode("expedition");
        updateLockUI();
      });
    }
    else if (msg.type === "walker_joined" && msg.walker) {
      if (inExpedition) world.addExpeditionWalker(msg.walker);
    }
    else if (msg.type === "walker_removed") {
      if (inExpedition) world.removeExpeditionWalker(msg.walkerId);
    }
    else if (msg.type === "exp_frame") {
      if (!inExpedition) return;
      latestExpFrame = msg;

      if (msg.players && profile) {
        const self = msg.players.find((p) => p.name === profile.name);
        if (self) {
          // Seamless yaw translation when stepping/jumping between Walker <-> Ground <-> Enemy Walker!
          if (prevOnWalkerId !== self.onWalkerId) {
            const oldW = prevOnWalkerId ? (msg.walkers || []).find((wk) => wk.id === prevOnWalkerId) : null;
            const newW = self.onWalkerId ? (msg.walkers || []).find((wk) => wk.id === self.onWalkerId) : null;
            let worldYawNow = oldW ? (oldW.yaw + localYaw) : localYaw;
            localYaw = newW ? wrapAngle(worldYawNow - newW.yaw) : wrapAngle(worldYawNow);
          }
          if (self.stationType === "cannon" && myPlayerState?.stationUid !== self.stationUid && self.onWalkerId) {
            localYaw = world.getExpeditionModuleBaseRot(self.onWalkerId, self.stationUid);
          }
          prevOnWalkerId = self.onWalkerId;
          mySessionId = self.id;
          myPlayerState = self;
        }
      }

      // Auto-open inventory modal when server opens a Chest or Loot Crate!
      if (msg.containerView && !invOpen) {
        openExpeditionInventory(false);
      }

      world.syncBots(msg.bots);
      world.syncPlayers(msg.players, mySessionId);
      updateExpHud(msg);
      if (invOpen) renderExpeditionInventory(msg);
    }
    else if (msg.type === "crate_spawned" && msg.crate) {
      world.addLootCrateVisual(msg.crate);
    }
    else if (msg.type === "crate_updated" && msg.crate) {
      world.updateLootCrateVisual(msg.crate);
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
    else if (msg.type === "player_died") {
      leftMouseHeld = false;
      closeExpeditionInventory(false);
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      document.getElementById("deathReasonTxt").textContent = msg.reason || "You died in the desert.";
      document.getElementById("respawnBedBtn").classList.toggle("hidden", !msg.canRespawn);
      document.getElementById("deathOverlay").classList.remove("hidden");
      updateLockUI();
    }
    else if (msg.type === "respawn_ok") {
      runFadeTransition("RESPAWNING AT WALKER BED...", () => {
        document.getElementById("deathOverlay").classList.add("hidden");
        updateLockUI();
      });
    }
    else if (msg.type === "teleported_walker") {
      runFadeTransition("RETURNING TO WALKER...", () => {
        closeExpeditionInventory(false);
        updateLockUI();
      });
    }
    else if (msg.type === "hangar_enter") {
      runFadeTransition("RETURNING TO HANGAR...", () => {
        inExpedition = false;
        latestExpFrame = null;
        myPlayerState = null;
        invOpen = false;
        leftMouseHeld = false;
        if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
        showHangarScreen("main");
      });
    }
    else if (msg.type === "sfx") SFX.play(msg.k);
    else if (msg.type === "toast") addFeed(msg.text, msg.color);
  }
});
net.connect();

// ==================== HANGAR AREAS (MAIN LOADOUT vs 3D WALKER FORGE) ====================
function setHangarArea(area) {
  hangarArea = area === "forge" ? "forge" : "main";
  const isMain = hangarArea === "main";
  document.getElementById("navMainBtn").className = isMain ? "btn btn-gold" : "btn";
  document.getElementById("navForgeBtn").className = !isMain ? "btn btn-gold" : "btn";
  document.getElementById("hangarMainArea").classList.toggle("hidden", !isMain);
  document.getElementById("hangarForgeArea").classList.toggle("hidden", isMain);
  if (!isMain) {
    hideItemPreview();
    world.focusHangarOn(null);
  }
  renderHangarAll();
}

document.getElementById("navMainBtn").onclick = () => setHangarArea("main");
document.getElementById("navForgeBtn").onclick = () => setHangarArea("forge");

function showHangarScreen(area = "main") {
  for (const id of [
    "crosshair", "lockPrompt", "hudTopLeft", "hudTopRight", "weaponBar",
    "helmGaugeHud", "cannonHud", "exitTimerBanner", "stormVignette",
    "retreatOverlay", "deathOverlay", "invOverlay", "bedClaimBox"
  ]) {
    document.getElementById(id).classList.add("hidden");
  }
  promptEl.classList.add("hidden");
  hideItemPreview();
  canvas.classList.remove("hidden");
  document.getElementById("hangarHud").classList.remove("hidden");

  world.rebuildHangarWalker(draftBp, selectedModUid);
  world.setSceneMode("hangar");
  setHangarArea(area);
  renderPartyBox();
  updateSelectedTag();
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

// ==================== HANGAR AREA 1: MAIN LOADOUT & SQUAD ====================
function renderPartyBox() {
  const box = document.getElementById("partyInfoMain");
  if (!party) { box.textContent = "Solo"; return; }
  const names = (party.members || []).map((m) => `${escapeHtml(m.name)}${m.isLeader ? " ★" : ""}`).join(", ");
  box.innerHTML = `Code: <b style="color:#facc15;letter-spacing:1px;">${escapeHtml(party.code)}</b> (${party.members.length}/${party.maxSize})<br/><span style="color:#cbd5e1;">${names || "You"}</span>`;
}
document.getElementById("joinPartyBtn").onclick = () => {
  const code = document.getElementById("partyCodeInput").value.trim().toUpperCase();
  if (code) net.send({ type: "join_party", code });
};
document.getElementById("newPartyBtn").onclick = () => net.send({ type: "new_party" });

function renderMainLoadoutArea() {
  if (!profile) return;
  const st = computeWalkerStats(draftBp, null, profile.partInventory || null);
  const maxChestSlots = Math.max(1, st.chestCount) * ODNR_CONFIG.chestInvSlots;

  document.getElementById("mainQuickStats").innerHTML =
    `<div>Walker: <b style="color:#facc15;">${escapeHtml(draftBp.name)}</b></div>` +
    `<div>Status: <b style="color:${st.canDeploy ? "#4ade80" : "#f87171"};">${st.canDeploy ? "READY TO DEPLOY" : st.issues[0]}</b></div>` +
    `<div>Chests: <b>${st.chestCount}</b> (${maxChestSlots} slots) • Speed: <b>${st.maxSpeed.toFixed(1)} u/s</b></div>`;

  // 1. Personal Infinite Stash
  const stashEl = document.getElementById("stashList");
  stashEl.innerHTML = "";
  const stashEntries = Object.entries(profile.hangarStash || {}).filter(([id, q]) => q > 0 && ITEMS[id]);
  if (stashEntries.length === 0) {
    stashEl.innerHTML = `<p style="opacity:0.6;">Stash empty. Scavenge items in the desert or craft ammo in 3D Forge!</p>`;
  } else {
    stashEntries.sort((a, b) => (RARITIES[ITEMS[b[0]]?.rarity]?.rank || 1) - (RARITIES[ITEMS[a[0]]?.rarity]?.rank || 1));
    for (const [itemId, qty] of stashEntries) {
      const def = ITEMS[itemId];
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const moveBatch = def.kind === "ammo" ? 10 : def.kind === "scrap" ? 5 : 1;
      const row = document.createElement("div");
      row.className = "item-row" + (previewItemId === itemId ? " active-sel" : "");
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span style="color:#cbd5e1;">x${qty}</span></div>
        <div style="display:flex;gap:4px;">
          <button class="btn btn-green btn-sm" data-act="to_p">+Bag</button>
          <button class="btn btn-blue btn-sm" data-act="to_c">+Chest</button>
        </div>`;
      row.onclick = (ev) => {
        if (ev.target.tagName === "BUTTON") return;
        showItemPreview(itemId);
        renderMainLoadoutArea();
      };
      row.querySelector('[data-act="to_p"]').onclick = () => net.send({ type: "hangar_transfer", from: "stash", to: "player", itemId, qty: moveBatch });
      row.querySelector('[data-act="to_c"]').onclick = () => net.send({ type: "hangar_transfer", from: "stash", to: "chest", itemId, qty: moveBatch });
      stashEl.appendChild(row);
    }
  }

  // 2. Player Deploy Backpack (10 slots)
  const pLoad = profile.playerLoadout || [];
  document.getElementById("playerLoadoutCount").textContent = `${pLoad.length} / ${ODNR_CONFIG.playerInvSlots}`;
  const pListEl = document.getElementById("playerLoadoutList");
  pListEl.innerHTML = "";
  if (pLoad.length === 0) {
    pListEl.innerHTML = `<p style="opacity:0.6;">Backpack empty. Load ammo, food, medkits &amp; repair scrap from Stash.</p>`;
  } else {
    pLoad.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const row = document.createElement("div");
      row.className = "item-row" + (previewItemId === slot.itemId ? " active-sel" : "");
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <button class="btn btn-sm">Store</button>`;
      row.onclick = (ev) => {
        if (ev.target.tagName === "BUTTON") return;
        showItemPreview(slot.itemId);
        renderMainLoadoutArea();
      };
      row.querySelector("button").onclick = () => net.send({ type: "hangar_transfer", from: "player", to: "stash", slotIdx: idx, qty: slot.qty });
      pListEl.appendChild(row);
    });
  }

  // 3. Walker Chest Loadout (30 slots per Chest)
  const cLoad = profile.chestLoadout || [];
  document.getElementById("chestLoadoutCount").textContent = `${cLoad.length} / ${maxChestSlots}`;
  const cListEl = document.getElementById("chestLoadoutList");
  cListEl.innerHTML = "";
  if (cLoad.length === 0) {
    cListEl.innerHTML = `<p style="opacity:0.6;">Walker chests empty. Load spare repair scrap &amp; reserve cannon shells here!</p>`;
  } else {
    cLoad.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const row = document.createElement("div");
      row.className = "item-row" + (previewItemId === slot.itemId ? " active-sel" : "");
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <button class="btn btn-sm">Store</button>`;
      row.onclick = (ev) => {
        if (ev.target.tagName === "BUTTON") return;
        showItemPreview(slot.itemId);
        renderMainLoadoutArea();
      };
      row.querySelector("button").onclick = () => net.send({ type: "hangar_transfer", from: "chest", to: "stash", slotIdx: idx, qty: slot.qty });
      cListEl.appendChild(row);
    });
  }
}

// ==================== HANGAR AREA 2: 3D WALKER FORGE ====================
function getPartStock(partId) { return (profile && profile.partInventory && profile.partInventory[partId]) || 0; }
function getPartUsed(partId) { return (countBlueprintParts(draftBp)[partId]) || 0; }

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
      swapBtn.textContent = `⇄ ${PARTS[swapTarget].material === "metal" ? "Metal" : "Wood"} (${Math.max(0, avail)})`;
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
  if (!target || getPartUsed(target) >= getPartStock(target)) {
    addFeed(`Out of ${PARTS[target]?.name || "part"}! Craft more in Parts tab.`, "#f87171");
    return;
  }
  mod.partId = target;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
};

function renderHangarAll() {
  if (!profile) return;
  document.getElementById("hangarMeta").textContent = `${profile.name} • Season #${profile.seasonId || 1} (${profile.daysUntilWipe ?? 30}d) • ${profile.credits} Cr`;
  document.getElementById("walkerNameInput").value = draftBp.name || "Walker";

  renderMainLoadoutArea();

  document.getElementById("scrapStashTxt").innerHTML = SCRAP_ORDER.map((k) => {
    const sc = SCRAPS[k];
    return `<span style="color:${sc.color};font-weight:800;">${sc.name}: ${profile.scraps?.[k] || 0}</span>`;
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
    world.rebuildHangarWalker(draftBp, selectedModUid);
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

  document.getElementById("engPanelsTxt").textContent = `${st.panelCount} panels (Max 5×5, 3 floors)`;
  document.getElementById("engSpeedTxt").textContent = `${st.maxSpeed.toFixed(1)} u/s`;
  const rInfo = RARITIES[st.smokeRarity] || RARITIES.common;
  document.getElementById("engSmokeTxt").innerHTML = `<span style="color:${rInfo.color};font-weight:900;">● ${rInfo.name}</span>`;

  const iss = document.getElementById("engIssues");
  iss.style.color = st.canDeploy ? "#4ade80" : "#f87171";
  iss.textContent = st.canDeploy ? "Balanced, attached & ready to deploy!" : st.issues.join(" • ");

  world.setInvalidModules(st.overlappingUids, st.floatingUids, st.outOfBoundsUids);
}

function canAddAnotherPart(partId) {
  const spec = PARTS[partId];
  if (!spec || spec.slot !== "deck") return { ok: false, reason: "Invalid part" };
  const stock = getPartStock(partId), used = getPartUsed(partId);
  if (used >= stock) return { ok: false, reason: `No spare ${spec.name} left (${used}/${stock}) — craft more!` };
  const st = computeWalkerStats(draftBp);
  if (spec.category === "engine" && st.totalEngineCount >= 1) return { ok: false, reason: "Max 1 Steam Engine allowed per Walker!" };
  if (spec.category === "generator" && st.totalGenCount >= 1) return { ok: false, reason: "Max 1 Power Generator allowed per Walker!" };
  return { ok: true };
}

function spawnPartOntoWalker(partId) {
  const chk = canAddAnotherPart(partId);
  if (!chk.ok) { addFeed(chk.reason, "#f87171"); return; }

  const spec = PARTS[partId];
  const maxEdge = ODNR_CONFIG.maxDeckTilesHalf * ODNR_CONFIG.deckTileSize;
  let lx = 0, ly = 0, lz = 0, rotRad = 0;
  const sel = selectedModUid ? draftBp.modules.find((m) => m.uid === selectedModUid) : null;
  if (sel) {
    const p = getModulePos(sel);
    lx = Math.max(-maxEdge, Math.min(maxEdge, p.lx + (spec.category === "panel" || spec.category === "roof" ? ODNR_CONFIG.deckTileSize : 2.0)));
    ly = spec.category === "panel" ? 0 : p.ly;
    lz = p.lz;
    rotRad = getModuleRotRad(sel);
  } else if (spec.category === "panel") {
    lx = ODNR_CONFIG.deckTileSize * 2;
  }

  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({ uid, partId, lx, ly, lz, rotRad });
  selectedModUid = uid;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  world.focusHangarOn(selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
}

function duplicateSelectedPart() {
  if (!selectedModUid) return;
  const src = draftBp.modules.find((m) => m.uid === selectedModUid);
  if (!src) return;
  const chk = canAddAnotherPart(src.partId);
  if (!chk.ok) { addFeed(chk.reason, "#f87171"); return; }

  const spec = PARTS[src.partId];
  const p = getModulePos(src);
  const maxEdge = ODNR_CONFIG.maxDeckTilesHalf * ODNR_CONFIG.deckTileSize;
  const step = (spec?.category === "panel" || spec?.category === "roof") ? ODNR_CONFIG.deckTileSize : 2.0;
  const uid = `m_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  draftBp.modules.push({
    uid, partId: src.partId,
    lx: Math.min(maxEdge, p.lx + step), ly: p.ly, lz: p.lz,
    rotRad: getModuleRotRad(src)
  });
  selectedModUid = uid;
  world.rebuildHangarWalker(draftBp, selectedModUid);
  renderHangarAll();
  updateSelectedTag();
  SFX.play("craft");
}

function deleteSelectedPart() {
  if (!selectedModUid) return;
  draftBp.modules = draftBp.modules.filter((m) => m.uid !== selectedModUid);
  selectedModUid = null;
  world.rebuildHangarWalker(draftBp, null);
  renderHangarAll();
  updateSelectedTag();
}

const ARCH_CATS = new Set(["panel", "wall", "door", "fence", "roof", "stairs", "ladder", "bed"]);

function formatPartSpecs(pt) {
  const bits = [`${pt.weight}kg`];
  if (pt.powerOut) bits.push(`+${pt.powerOut}W`);
  else if (pt.powerUse) bits.push(`-${pt.powerUse}W`);
  if (pt.torque) bits.push(`${pt.torque}Nm`);
  if (pt.category === "cannon") {
    bits.push(pt.cannonType === "auto" ? `Auto ${pt.projSpeed}u/s • 15rd` : `Heavy ${pt.projSpeed}u/s`);
  }
  return bits.join(" • ");
}

function renderCatalogTabs() {
  if (!profile) return;
  document.getElementById("tabBuildBtn").className     = hangarTab === "build" ? "btn btn-gold" : "btn";
  document.getElementById("tabTechBtn").className      = hangarTab === "tech"  ? "btn btn-gold" : "btn";
  document.getElementById("tabCraftBtn").className     = hangarTab === "craft" ? "btn btn-gold" : "btn";
  document.getElementById("tabAmmoCraftBtn").className = hangarTab === "ammo"  ? "btn btn-gold" : "btn";

  const box = document.getElementById("hangarCatalogBox");
  box.innerHTML = "";
  const usedCounts = countBlueprintParts(draftBp);
  const st = computeWalkerStats(draftBp);

  if (hangarTab === "build" || hangarTab === "tech") {
    document.getElementById("catalogHint").textContent = hangarTab === "build"
      ? "Red = clipping • Orange = floating/weak seam • Purple = outside 5×5 or 3 floors."
      : "Max 1 Engine & 1 Generator. Rarer cannons shoot faster & farther!";

    const list = Object.values(PARTS).filter((pt) =>
      pt.slot === "deck" &&
      getPartStock(pt.id) > 0 &&
      (hangarTab === "build" ? ARCH_CATS.has(pt.category) : !ARCH_CATS.has(pt.category))
    );
    for (const pt of list) {
      const rCol = RARITIES[pt.rarity]?.color || "#22c55e";
      const stock = getPartStock(pt.id), used = usedCounts[pt.id] || 0, free = Math.max(0, stock - used);
      const limitBlocked = (pt.category === "engine" && st.totalEngineCount >= 1) || (pt.category === "generator" && st.totalGenCount >= 1);

      const chip = document.createElement("div");
      chip.className = "part-chip";
      chip.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(pt.name)}</strong> <span style="color:${free > 0 ? "#4ade80" : "#f87171"};font-weight:800;">(${used}/${stock})</span><br/><small style="color:#cbb696;">${formatPartSpecs(pt)}</small></div>
        <button class="btn btn-green btn-sm" ${free <= 0 || limitBlocked ? "disabled" : ""}>${limitBlocked ? "MAX 1" : free > 0 ? "+ Add" : "0"}</button>`;
      if (free > 0 && !limitBlocked) chip.querySelector("button").onclick = () => spawnPartOntoWalker(pt.id);
      box.appendChild(chip);
    }
    return;
  }

  if (hangarTab === "ammo") {
    document.getElementById("catalogHint").textContent = "Craft Heavy & Autocannon shells into your Hangar Stash. Rarer ammo deals more damage!";
    const ammos = Object.values(ITEMS).filter((it) => it.kind === "ammo");
    for (const it of ammos) {
      const rInfo = RARITIES[it.rarity] || RARITIES.common;
      const own = profile.hangarStash?.[it.id] || 0;
      const costStr = Object.entries(it.craft || {}).filter(([, q]) => q > 0).map(([k, q]) => {
        const have = profile.scraps?.[k] || 0;
        return `<span style="color:${have >= q ? "#4ade80" : "#fca5a5"};">${k}: ${have}/${q}</span>`;
      }).join(" • ");
      const chip = document.createElement("div");
      chip.className = "part-chip";
      chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(it.name)}</strong> <small style="color:#94a3b8;">[Stash: ${own}]</small><br/><small style="color:#cbb696;">${it.dmgMult.toFixed(2)}x DMG • ${costStr}</small></div>
        <button class="btn btn-gold btn-sm">+${it.craftQty || 10}</button>`;
      chip.querySelector("button").onclick = () => net.send({ type: "craft_ammo", itemId: it.id });
      box.appendChild(chip);
    }
    return;
  }

  document.getElementById("catalogHint").textContent = "Craft more panels, beds, stairs, fences, weapons, generators & engines!";
  for (const pt of Object.values(PARTS)) {
    const stock = getPartStock(pt.id);
    const rInfo = RARITIES[pt.rarity] || RARITIES.common;
    const costStr = Object.entries(pt.craft || {}).map(([k, q]) => {
      const have = profile.scraps?.[k] || 0;
      return `<span style="color:${have >= q ? "#4ade80" : "#fca5a5"};">${k}: ${have}/${q}</span>`;
    }).join(" • ");

    const chip = document.createElement("div");
    chip.className = "part-chip";
    chip.innerHTML = `<div><strong style="color:${rInfo.color};">${escapeHtml(pt.name)}</strong> <small style="color:#94a3b8;">[Own: ${stock}]</small><br/><small style="color:#cbb696;">${costStr}</small></div>
      <button class="btn btn-gold btn-sm">+${pt.craftQty || 1} Craft</button>`;
    chip.querySelector("button").onclick = () => net.send({ type: "craft_part", partId: pt.id });
    box.appendChild(chip);
  }
}

document.getElementById("tabBuildBtn").onclick     = () => { hangarTab = "build"; renderCatalogTabs(); };
document.getElementById("tabTechBtn").onclick      = () => { hangarTab = "tech"; renderCatalogTabs(); };
document.getElementById("tabCraftBtn").onclick     = () => { hangarTab = "craft"; renderCatalogTabs(); };
document.getElementById("tabAmmoCraftBtn").onclick = () => { hangarTab = "ammo"; renderCatalogTabs(); };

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
canvas.addEventListener("pointerdown", (e) => { if (joined && !inExpedition && hangarArea === "forge") { ptrDownX = e.clientX; ptrDownY = e.clientY; } });
canvas.addEventListener("pointerup", (e) => {
  if (!joined || inExpedition || hangarArea !== "forge" || e.button !== 0 || world.isGizmoDragging()) return;
  if (Math.hypot(e.clientX - ptrDownX, e.clientY - ptrDownY) > 5) return;
  selectedModUid = world.pickHangarModule(e.clientX, e.clientY);
  world.selectModule(selectedModUid);
  updateSelectedTag();
});

// ==================== IN-EXPEDITION INVENTORY / CHEST / LOOT CRATE MODAL ====================
function openExpeditionInventory(notifyServerClose = false) {
  invOpen = true;
  lastInvSig = "";
  leftMouseHeld = false;
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  document.getElementById("invOverlay").classList.remove("hidden");
  updateLockUI();
  if (latestExpFrame) renderExpeditionInventory(latestExpFrame);
}

function closeExpeditionInventory(notifyServer = true) {
  invOpen = false;
  document.getElementById("invOverlay").classList.add("hidden");
  hideItemPreview();
  if (notifyServer && inExpedition) net.send({ type: "close_container" });
  updateLockUI();
}

document.getElementById("openInvBtn").onclick = () => {
  if (invOpen) closeExpeditionInventory(true);
  else openExpeditionInventory(false);
};
document.getElementById("closeInvBtn").onclick = () => closeExpeditionInventory(true);

function renderExpeditionInventory(f) {
  const myInv = f.myInv || [];
  const cv = f.containerView || null;
  const sig = JSON.stringify({ myInv, cv, previewItemId });
  if (sig === lastInvSig) return;
  lastInvSig = sig;

  document.getElementById("invPlayerCount").textContent = `${myInv.length} / ${f.maxInvSlots || 10}`;
  const pList = document.getElementById("invPlayerList");
  pList.innerHTML = "";
  if (myInv.length === 0) {
    pList.innerHTML = `<p style="opacity:0.6;">Backpack empty.</p>`;
  } else {
    myInv.forEach((slot, idx) => {
      const def = ITEMS[slot.itemId];
      if (!def) return;
      const rCol = RARITIES[def.rarity]?.color || "#22c55e";
      const canUse = def.kind === "food" || def.kind === "medkit";
      const row = document.createElement("div");
      row.className = "item-row" + (previewItemId === slot.itemId ? " active-sel" : "");
      row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
        <div style="display:flex;gap:4px;">
          ${canUse ? `<button class="btn btn-green btn-sm" data-a="use">Use</button>` : ""}
          ${cv ? `<button class="btn btn-blue btn-sm" data-a="store">Store</button>` : ""}
          <button class="btn btn-red btn-sm" data-a="drop">Drop</button>
        </div>`;
      row.onclick = (ev) => {
        if (ev.target.tagName === "BUTTON") return;
        showItemPreview(slot.itemId);
        lastInvSig = "";
        renderExpeditionInventory(f);
      };
      const uBtn = row.querySelector('[data-a="use"]');
      if (uBtn) uBtn.onclick = () => net.send({ type: "use_item", slotIdx: idx });
      const sBtn = row.querySelector('[data-a="store"]');
      if (sBtn) sBtn.onclick = () => net.send({ type: "container_transfer", dir: "store", slotIdx: idx, qty: slot.qty });
      row.querySelector('[data-a="drop"]').onclick = () => net.send({ type: "drop_item", slotIdx: idx, qty: slot.qty });
      pList.appendChild(row);
    });
  }

  const cTitle = document.getElementById("invContainerTitle");
  const cCount = document.getElementById("invContainerCount");
  const cList = document.getElementById("invContainerList");
  cList.innerHTML = "";

  if (!cv) {
    cTitle.textContent = "No Container Open";
    cCount.textContent = "-";
    cList.innerHTML = `<p style="opacity:0.6;">Press [F] while looking at a Walker Chest or Desert Loot Crate to view &amp; loot items here.</p>`;
  } else {
    cTitle.textContent = cv.title;
    cCount.textContent = `${(cv.items || []).length} / ${cv.maxSlots || 30}`;
    if (!cv.items || cv.items.length === 0) {
      cList.innerHTML = `<p style="opacity:0.6;">Container is empty.</p>`;
    } else {
      cv.items.forEach((slot, idx) => {
        const def = ITEMS[slot.itemId];
        if (!def) return;
        const rCol = RARITIES[def.rarity]?.color || "#22c55e";
        const row = document.createElement("div");
        row.className = "item-row" + (previewItemId === slot.itemId ? " active-sel" : "");
        row.innerHTML = `<div><strong style="color:${rCol};">${escapeHtml(def.name)}</strong> <span>x${slot.qty}</span></div>
          <button class="btn btn-green btn-sm">Take</button>`;
        row.onclick = (ev) => {
          if (ev.target.tagName === "BUTTON") return;
          showItemPreview(slot.itemId);
          lastInvSig = "";
          renderExpeditionInventory(f);
        };
        row.querySelector("button").onclick = () => net.send({ type: "container_transfer", dir: "take", slotIdx: idx, qty: slot.qty });
        cList.appendChild(row);
      });
    }
  }
}

// ==================== EXPEDITION CORNER HUD ====================
function getActiveWalkerSummary(f) {
  const list = f.walkers || [];
  if (myPlayerState?.onWalkerId) {
    const onW = list.find((w) => w.id === myPlayerState.onWalkerId);
    if (onW) return onW;
  }
  return list.find((w) => w.id === f.homeWalkerId) || list[0] || null;
}

function updateExpHud(f) {
  const w = getActiveWalkerSummary(f);
  const hp = myPlayerState ? myPlayerState.hp : 100;
  document.getElementById("hpText").textContent = `${hp}/100`;
  document.getElementById("hpFill").style.width = `${Math.max(0, Math.min(100, hp))}%`;
  document.getElementById("hpFill").style.background = hp > 35 ? "linear-gradient(90deg, #16a34a, #4ade80)" : "#ef4444";
  document.getElementById("regenBadge").classList.toggle("hidden", !f.regenActive);

  if (w) {
    const engAlive = (w.aliveEngineCount ?? 1) > 0;
    const genAlive = (w.aliveGenCount ?? 1) > 0;
    const ve = document.getElementById("vitalEngine");
    const vg = document.getElementById("vitalGen");
    ve.classList.toggle("dead", !engAlive);
    vg.classList.toggle("dead", !genAlive);
    ve.textContent = engAlive ? "Engine: OK" : "Engine: 0 HP";
    vg.textContent = genAlive ? "Gen: OK" : "Gen: 0 HP";

    const rInfo = Object.values(RARITIES).find((r) => r.color === w.smokeColor);
    const badge = document.getElementById("smokeBadge");
    badge.style.color = w.smokeColor || "#4ade80";
    badge.textContent = `● ${rInfo ? rInfo.name.toUpperCase() : "ENGINE"}`;

    const spdTotal = Math.hypot(w.vFwd || 0, w.vStrafe || 0);
    const thrPct = Math.round(((w.throttle || 0) / 3) * 100);
    const turnDeg = Math.round((w.helmTurn || 0) * 45);
    const strPct = Math.round((w.helmStrafe || 0) * 100);

    let whereTxt = "On Desert Sand";
    if (myPlayerState?.onWalkerId) {
      const floorNum = Math.floor((myPlayerState.ly + 0.5) / ODNR_CONFIG.storyHeight) + 1;
      whereTxt = myPlayerState.onWalkerId === f.homeWalkerId ? `Deck Floor ${floorNum}` : `Enemy Walker F${floorNum}`;
    }

    document.getElementById("walkerStatusTag").textContent = `Speed: ${spdTotal.toFixed(1)} u/s • ${whereTxt}`;
    document.getElementById("hudHelmLockTag").textContent = `Thr ${thrPct}% • Turn ${turnDeg}° • Str ${strPct}%`;
    document.getElementById("hudPosTag").textContent = `(${Math.round(w.x)}, ${Math.round(w.z)})`;

    const onHelm = myPlayerState && myPlayerState.stationType === "helm";
    document.getElementById("helmGaugeHud").classList.toggle("hidden", !onHelm);
    if (onHelm) {
      document.getElementById("gThrottle").textContent = `${thrPct}%`;
      document.getElementById("gTurn").textContent = `${turnDeg > 0 ? "+" : ""}${turnDeg}°`;
      document.getElementById("gStrafe").textContent = `${strPct > 0 ? "+" : ""}${strPct}%`;
    }
  }

  // World Storm Timer inside Top-Left Card (Zero center clutter!)
  const wsEl = document.getElementById("worldStatusLine");
  wsEl.classList.remove("closing", "storm");
  if (f.stormActive) {
    wsEl.classList.add("storm");
    wsEl.textContent = `SANDSTORM ACTIVE (${f.worldId}) — EXTRACT!`;
  } else if (f.worldClosing) {
    wsEl.classList.add("closing");
    wsEl.textContent = `CLOSING ${f.worldId} • STORM IN ${formatMMSS(f.worldTimerSec)}`;
  } else {
    wsEl.textContent = `DESERT ${f.worldId} • Storm in ${formatMMSS(f.worldTimerSec)}`;
  }
  document.getElementById("stormVignette").classList.toggle("hidden", !f.stormActive);

  // Top-Right Contextual Buttons (Extract / Return to Walker when stranded)
  document.getElementById("extractBtn").classList.toggle("hidden", !f.inExtractZone || Boolean(f.exitStatus));
  document.getElementById("returnWalkerBtn").classList.toggle("hidden", !f.stranded);

  const eb = document.getElementById("exitTimerBanner");
  if (f.exitStatus) {
    eb.classList.remove("hidden");
    const isExt = f.exitStatus.mode === "extract";
    eb.classList.toggle("retreat", !isExt);
    document.getElementById("exitTimerTitle").textContent = isExt
      ? `EXTRACTING (100% LOOT) — ${formatMMSS(f.exitStatus.remainingSec)}`
      : `EMERGENCY RETURN (50% LOOT) — ${formatMMSS(f.exitStatus.remainingSec)}`;
    document.getElementById("exitTimerSub").textContent = "Keep Walker stopped — moving cancels!";
    const pct = Math.min(100, Math.round(((f.exitStatus.totalSec - f.exitStatus.remainingSec) / Math.max(1, f.exitStatus.totalSec)) * 100));
    const fill = document.getElementById("exitTimerFill");
    fill.style.width = `${pct}%`;
    fill.style.background = isExt ? "#22c55e" : "#f97316";
  } else {
    eb.classList.add("hidden");
  }

  // 10s Bed Claiming Progress Bar
  const claimBox = document.getElementById("bedClaimBox");
  if ((f.bedClaimPct || 0) > 0) {
    claimBox.classList.remove("hidden");
    document.getElementById("bedClaimTxt").textContent = `Claiming Enemy Bed (Hold [F])... ${f.bedClaimPct}%`;
    document.getElementById("bedClaimFill").style.width = `${f.bedClaimPct}%`;
  } else {
    claimBox.classList.add("hidden");
  }

  // Bottom-Right Cannon / Autocannon Telemetry (Shows CURRENT SHELL RARITY + Reserve / 50!)
  const ch = f.cannonHud;
  const cHudEl = document.getElementById("cannonHud");
  cHudEl.classList.toggle("hidden", !ch);
  if (ch) {
    document.getElementById("cannonNameTxt").textContent = ch.name;
    const badgeEl = document.getElementById("cannonShellBadge");
    if (ch.currentShellRarity && RARITIES[ch.currentShellRarity]) {
      const sr = RARITIES[ch.currentShellRarity];
      badgeEl.textContent = `${sr.name.toUpperCase()} SHELL (${sr.ammoDmgMult.toFixed(2)}x)`;
      badgeEl.style.color = sr.color;
      badgeEl.style.borderColor = sr.color;
    } else {
      badgeEl.textContent = "NO AMMO — PRESS [R]";
      badgeEl.style.color = "#f87171";
      badgeEl.style.borderColor = "#ef4444";
    }

    const ammoEl = document.getElementById("cannonAmmoTxt");
    const resEl = document.getElementById("cannonReserveTxt");
    const fillEl = document.getElementById("cannonBarFill");
    const hintEl = document.getElementById("cannonHintTxt");
    resEl.textContent = `Res: ${ch.reserveCount}/${ch.maxReserve}`;

    if (ch.isAuto) {
      if (ch.reloadingMs > 0) {
        ammoEl.textContent = `RELOADING ${(ch.reloadingMs / 1000).toFixed(1)}s`;
        ammoEl.classList.add("reloading");
        fillEl.style.width = `${Math.max(0, Math.min(100, Math.round((1 - ch.reloadingMs / 2000) * 100)))}%`;
        fillEl.style.background = "#fb923c";
      } else {
        ammoEl.textContent = `Mag: ${ch.magCount}/${ch.maxMag}`;
        ammoEl.classList.remove("reloading");
        fillEl.style.width = `${Math.round((ch.magCount / Math.max(1, ch.maxMag)) * 100)}%`;
        fillEl.style.background = ch.magCount <= 3 ? "#ef4444" : "#4ade80";
      }
      hintEl.textContent = "[Hold L-Click] Fire • [R] Reload / Supply • [V] Top-Up Reserve • [F] Release";
    } else {
      ammoEl.textContent = ch.reserveCount > 0 ? "READY" : "EMPTY";
      ammoEl.classList.remove("reloading");
      fillEl.style.width = `${Math.round((ch.reserveCount / Math.max(1, ch.maxReserve)) * 100)}%`;
      fillEl.style.background = ch.reserveCount > 0 ? "#facc15" : "#ef4444";
      hintEl.textContent = "[L-Click] Fire (±70°) • [R] Supply Heavy Ammo (50 max) • [F] Release";
    }
  }
}

function updateCrosshairInteraction() {
  if (!inExpedition || isAnyModalOpen()) { promptEl.classList.add("hidden"); return; }

  const onStation = myPlayerState && myPlayerState.stationType;
  if (onStation) {
    hoveredHit = null;
    promptEl.classList.remove("hidden");
    promptEl.textContent = onStation === "helm"
      ? "[F] Step Off Helm (Locks Settings)"
      : "[F] Release Cannon • [R] Reload / Supply";
    return;
  }

  const isOnGround = Boolean(myPlayerState && !myPlayerState.onWalkerId);
  const holdingWrench = activeWeapon === "wrench" && !isOnGround;
  const hit = world.raycastExpeditionCrosshair(isOnGround, holdingWrench);
  hoveredHit = hit;

  if (hit && hit.kind === "crate") {
    const rName = RARITIES[hit.topRarity]?.name || "Basic";
    promptEl.classList.remove("hidden");
    promptEl.textContent = `[F] Open Loot Crate (${rName})`;
    document.getElementById("deckInspector").textContent = `Loot Crate [${rName}] (${hit.distance.toFixed(1)}m)`;
  } else if (hit && hit.kind === "module") {
    const wkSum = (latestExpFrame?.walkers || []).find((w) => w.id === hit.walkerId);
    const maxHp = PARTS[hit.partId]?.hp || 100;
    const curHp = wkSum?.moduleHps?.[hit.uid] ?? maxHp;
    const hpTag = curHp <= 0 ? "0 HP (GHOST)" : `${curHp}/${maxHp} HP`;

    if (holdingWrench && curHp < maxHp) {
      const mat = SCRAPS[PARTS[hit.partId]?.repairMat || "metal"]?.name || "Scrap";
      promptEl.classList.remove("hidden");
      promptEl.textContent = `[L-Click] Repair ${hit.name} (-1 ${mat})`;
    } else if (curHp <= 0) {
      promptEl.classList.remove("hidden");
      promptEl.textContent = `${hit.name} DESTROYED (Ghost) — Use Wrench [3]`;
    } else if (hit.category === "door") {
      const isOpen = Boolean(wkSum?.doorStates?.[hit.uid]);
      promptEl.classList.remove("hidden");
      promptEl.textContent = isOpen ? "[F] Close Door" : "[F] Open Door";
    } else if (hit.category === "cargo") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = "[F] Open Walker Loot Chest (30 Slots)";
    } else if (hit.category === "bed") {
      const owner = wkSum?.bedOwners?.[hit.uid];
      promptEl.classList.remove("hidden");
      promptEl.textContent = owner === myNameLower
        ? "Your Respawn Bed (Active)"
        : "[Hold F 10s] Claim Enemy Respawn Bed";
    } else if (hit.category === "helm") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = "[F] Take Helm Controls";
    } else if (hit.category === "cannon") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = `[F] Man ${hit.name} • [V] Load Reserve Ammo`;
    } else if (hit.category === "ladder") {
      promptEl.classList.remove("hidden");
      promptEl.textContent = hit.ladderType === "interior"
        ? "[F] Climb Roof Ladder"
        : (isOnGround ? "[F] Climb Aboard Walker" : "[F] Descend to Desert Sand");
    } else {
      promptEl.classList.add("hidden");
    }
    document.getElementById("deckInspector").textContent = `${hit.name} • ${hpTag}`;
  } else if (hit && hit.kind === "bot") {
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = `Armored Fortress Bot (${hit.distance.toFixed(0)}m)`;
  } else if (hit && hit.kind === "player") {
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = `Outlaw (${hit.distance.toFixed(0)}m)`;
  } else {
    promptEl.classList.add("hidden");
    document.getElementById("deckInspector").textContent = isOnGround
      ? "Desert Floor — [Space] Jump • [Tab] Backpack • [F] Open Crates / Climb Ladder"
      : "[Space] Jump • [Tab] Backpack • [F] Helm/Cannon/Chest/Door/Ladder • [3] Wrench";
  }
}

// ==================== TOP-RIGHT & MODAL BUTTON HANDLERS ====================
document.getElementById("extractBtn").onclick = () => net.send({ type: "start_extract" });
document.getElementById("returnWalkerBtn").onclick = () => {
  if (confirm("Return to your Walker? All items currently in your backpack will be dropped on the desert floor!")) {
    net.send({ type: "return_to_walker" });
  }
};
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

document.getElementById("respawnBedBtn").onclick = () => net.send({ type: "respawn_bed" });
document.getElementById("deathHangarBtn").onclick = () => net.send({ type: "death_hangar" });

document.getElementById("muteBtn").onclick = () => {
  document.getElementById("muteBtn").textContent = SFX.toggleMute() ? "Muted" : "SFX";
};

document.querySelectorAll(".w-slot").forEach((el) => {
  el.onclick = () => {
    activeWeapon = el.dataset.w;
    document.querySelectorAll(".w-slot").forEach((s) => s.classList.toggle("active", s.dataset.w === activeWeapon));
  };
});

window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = keys.strafeLeft = keys.strafeRight = keys.sprint = keys.jump = keys.allStop = keys.holdingF = rightDragging = leftMouseHeld = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!inExpedition || isAnyModalOpen()) return;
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
          addFeed("Aim your Wrench [3] directly at a damaged or ghost Walker part to repair!", "#f59e0b");
        }
      } else if (activeWeapon === "sniper" || activeWeapon === "pistol") {
        net.send({
          type: "fire_gun",
          botId: hoveredHit?.kind === "bot" ? hoveredHit.botId : "",
          playerId: hoveredHit?.kind === "player" ? hoveredHit.playerId : ""
        });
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
  if (myPlayerState && myPlayerState.stationType === "cannon" && myPlayerState.stationUid && myPlayerState.onWalkerId) {
    const baseRot = world.getExpeditionModuleBaseRot(myPlayerState.onWalkerId, myPlayerState.stationUid);
    nextYaw = wrapAngle(baseRot + clampCannonRelativeYaw(nextYaw - baseRot));
  }
  localYaw = nextYaw;
  aimPitch = Math.max(-0.95, Math.min(0.95, aimPitch - dy));
}

window.addEventListener("mousemove", (e) => {
  if (!inExpedition || isAnyModalOpen()) return;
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

  // HANGAR 3D FORGE SHORTCUTS
  if (joined && !inExpedition) {
    if (hangarArea !== "forge" || e.repeat) return;
    if (k === "g") setGizmo("translate");
    else if (k === "r") setGizmo("rotate");
    else if (k === "s") toggleSnap();
    else if (k === "f") world.focusHangarOn(selectedModUid);
    else if (k === "d" && e.shiftKey) { e.preventDefault(); duplicateSelectedPart(); }
    else if (k === "delete" || k === "backspace") deleteSelectedPart();
    return;
  }

  if (k === "tab" && inExpedition) {
    e.preventDefault();
    if (!e.repeat && document.getElementById("deathOverlay").classList.contains("hidden")) {
      if (invOpen) closeExpeditionInventory(true);
      else openExpeditionInventory(false);
    }
    return;
  }

  if (k === "w" || k === "arrowup") keys.up = true;
  if (k === "s" || k === "arrowdown") keys.down = true;
  if (k === "a" || k === "arrowleft") keys.left = true;
  if (k === "d" || k === "arrowright") keys.right = true;
  if (k === "q") keys.strafeLeft = true;
  if (k === "e") keys.strafeRight = true;
  if (k === "x") keys.allStop = true;
  if (k === "f") keys.holdingF = true;
  if (e.key === "Shift") keys.sprint = true;
  if (e.code === "Space") {
    if (inExpedition && !isAnyModalOpen()) {
      e.preventDefault();
      if (!keys.jump && !e.repeat) SFX.play("jump");
      keys.jump = true;
    }
  }
  if (!inExpedition || e.repeat) return;

  if (k === "escape") {
    if (invOpen) { closeExpeditionInventory(true); return; }
    if (!document.getElementById("retreatOverlay").classList.contains("hidden")) {
      document.getElementById("retreatOverlay").classList.add("hidden");
      updateLockUI();
      return;
    }
  }
  if (isAnyModalOpen()) return;

  if (k === "r" && myPlayerState && myPlayerState.stationType === "cannon") {
    net.send({ type: "reload_cannon" });
    return;
  }
  if (k === "v") {
    if (myPlayerState?.stationType === "cannon") {
      net.send({ type: "load_cannon_ammo", modUid: myPlayerState.stationUid });
    } else if (hoveredHit?.kind === "module" && hoveredHit.category === "cannon") {
      net.send({ type: "load_cannon_ammo", modUid: hoveredHit.uid });
    }
    return;
  }

  if (k === "f") {
    if (myPlayerState && myPlayerState.stationType) {
      net.send({ type: "toggle_station", modUid: myPlayerState.stationUid });
    } else if (hoveredHit && hoveredHit.kind === "crate") {
      net.send({ type: "open_container", kind: "crate", id: hoveredHit.crateId });
    } else if (hoveredHit && hoveredHit.kind === "module") {
      if (hoveredHit.category === "door") net.send({ type: "toggle_door", modUid: hoveredHit.uid });
      else if (hoveredHit.category === "cargo") net.send({ type: "open_container", kind: "chest", id: hoveredHit.uid, walkerId: hoveredHit.walkerId });
      else if (hoveredHit.category === "bed") net.send({ type: "start_bed_claim", modUid: hoveredHit.uid });
      else if (hoveredHit.category === "ladder") net.send({ type: "use_ladder", walkerId: hoveredHit.walkerId, modUid: hoveredHit.uid });
      else if (hoveredHit.category === "helm" || hoveredHit.category === "cannon") net.send({ type: "toggle_station", modUid: hoveredHit.uid });
    } else {
      addFeed("Look directly at a Helm, Cannon, Chest, Bed, Door, Ladder or Crate & press [F].", "#f59e0b");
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
  if (k === "f") keys.holdingF = false;
  if (e.key === "Shift") keys.sprint = false;
  if (e.code === "Space") keys.jump = false;
});

setInterval(() => {
  if (!inExpedition) return;
  const blocked = isAnyModalOpen();
  net.send({
    type: "exp_input",
    up: keys.up && !blocked,
    down: keys.down && !blocked,
    left: keys.left && !blocked,
    right: keys.right && !blocked,
    strafeLeft: keys.strafeLeft && !blocked,
    strafeRight: keys.strafeRight && !blocked,
    sprint: keys.sprint && !blocked,
    jump: keys.jump && !blocked,
    allStop: keys.allStop && !blocked,
    holdingF: keys.holdingF && !blocked,
    localYaw,
    weapon: activeWeapon
  });
}, 50);

function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (previewItemId) itemPreview3D.tick(dt);

  if (joined && !inExpedition) {
    const st = computeWalkerStats(draftBp, null, profile?.partInventory || null);
    world.renderHangar(nowMs, dt, st.smokeColor);
    return;
  }

  if (inExpedition && latestExpFrame) {
    const onStation = Boolean(myPlayerState && myPlayerState.stationType);
    const moving = !onStation && !isAnyModalOpen() && (keys.up || keys.down || keys.left || keys.right);
    if (moving) {
      stepAccum += dt;
      if (stepAccum >= (keys.sprint ? 0.25 : 0.36)) { stepAccum = 0; SFX.play("step"); }
    }

    // Continuous rapid fire while holding Left-Click on an OTO Melara Autocannon!
    if (
      leftMouseHeld &&
      !isAnyModalOpen() &&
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
