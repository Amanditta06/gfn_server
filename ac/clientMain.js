// =========================================================================
// ac/clientMain.js — ACROSS LANDS Client Controller (ES Module)
// Skyrim-Style Fantasy Menu • HUD & Minimap • Inventory & Crafting Stations
// Instanced Interiors • Chests/Stealing • NPC Affinity, Party, Romance & Outfits
// =========================================================================

import {
  AC_CONFIG,
  WARDROBE_OPTIONS,
  DEFAULT_APPEARANCE,
  ITEMS,
  RECIPES,
  WORLD_LOCATIONS,
  ROAD_SEGMENTS,
  WATER_FEATURES,
  sampleWorldTerrain,
  getRiverCenterX,
  computePlayerLoadoutStats
} from "./catalog.js";
import { createNetClient, SFX } from "./clientNet.js";
import { createAcrossLandsWorld, getInteriorChestPos } from "./clientWorld.js";

const canvas = document.getElementById("gameCanvas");
const minimapCanvas = document.getElementById("minimapCanvas");
const minimapCtx = minimapCanvas.getContext("2d");

const world = createAcrossLandsWorld(canvas);

function $(id) { return document.getElementById(id); }
function showEl(id) { const el = $(id); if (el) el.classList.remove("hidden"); }
function hideEl(id) { const el = $(id); if (el) el.classList.add("hidden"); }

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

function formatGameClock(gameHour) {
  const h = Math.floor(gameHour) % 24;
  const m = Math.floor((gameHour - Math.floor(gameHour)) * 60) % 60;
  const icon = (h >= 6 && h < 19) ? "☀" : "☾";
  return `${icon} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function addToast(text, color = "#d4af6a") {
  const feed = $("toastFeed");
  if (!feed) return;
  const el = document.createElement("div");
  el.className = "toast-item";
  el.style.borderLeftColor = color;
  el.style.color = color;
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 5) feed.firstChild.remove();
  setTimeout(() => el.remove(), 4800);
}

// ==================== CLIENT STATE ====================
let authMode = "login";
let joined = false;
let savedNick = "", savedPass = "";

let myId = null;
let myState = null;             // Latest player_sync payload
let latestFrame = null;         // Latest world_frame payload
let propertiesMap = {};         // { [locId]: { owner, ownerName, mode } }

let openModal = null;           // null | "inventory" | "craft" | "chest" | "npc" | "property"
let invFilter = "all";          // "all" | "gear" | "food" | "resource" | "build"
let craftFilter = "all";        // "all" | "hand" | "forge" | "tailor" | "carpentry"
let activeChest = null;         // Latest chest_open payload
let activeNpcData = null;       // Latest npc_dialog payload
let activeNpcTab = "talk";      // "talk" | "trade" | "outfit"
let activePropertyLoc = null;   // WORLD_LOCATIONS entry for property modal
let draftAppearance = { ...DEFAULT_APPEARANCE };
let wardPreviewYaw = 0.35;
let wardShowArmor = false;

// Camera & Input State
let camYaw = 0;
let camPitch = -0.18;
let firstPerson = false;
let isRightDragging = false;
let lastDragX = 0, lastDragY = 0;
const keys = { w: false, a: false, s: false, d: false, shift: false };

let currentInteract = null;     // { label, actionFn }
let lastFrameMs = performance.now();
let lastMinimapMs = 0;
let stepAccum = 0;

try { $("nickInput").value = localStorage.getItem("ac_nick") || ""; } catch (e) {}

// ==================== SKYRIM-STYLE MAIN MENU / AUTH ====================
function setAuthMode(m) {
  authMode = m === "register" ? "register" : "login";
  $("tabLoginBtn").className = authMode === "login" ? "btn btn-gold" : "btn";
  $("tabRegBtn").className   = authMode === "register" ? "btn btn-gold" : "btn";
  $("authSubmitBtn").textContent = authMode === "login" ? "Enter Across Lands" : "Begin New Adventure";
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
    $("authError").textContent = "Adventurer name must be at least 3 characters.";
    showEl("authError");
    return;
  }
  if (password.length < 4) {
    $("authError").textContent = "Passkey must be at least 4 characters.";
    showEl("authError");
    return;
  }
  savedNick = name;
  savedPass = password;
  try { localStorage.setItem("ac_nick", name); } catch (e) {}
  hideEl("authError");
  net.send({ type: authMode, name, password });
}
$("authSubmitBtn").onclick = submitAuth;
$("nickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
$("passInput").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

// ==================== WEBSOCKET NETWORKING (/ac/ws) ====================
const net = createNetClient({
  onOpen: () => {
    $("connStatus").textContent = "Realm online. Load your character or begin a new journey.";
  },
  onClose: () => {
    $("authSubmitBtn").disabled = true;
    if (joined) addToast("Connection to Across Lands lost — reconnecting...", "#fb7185");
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
      myId = msg.id;
      hideEl("loginScreen");
      showEl("gameCanvas");
      showEl("rpgHud");
      $("hudCharName").textContent = String(msg.name || "ADVENTURER").toUpperCase();
      SFX.unlock();
    }
    else if (msg.type === "world_init") {
      propertiesMap = msg.properties || {};
      world.initWorld(msg.trees || [], propertiesMap);
    }
    else if (msg.type === "properties_sync") {
      propertiesMap = msg.properties || {};
      world.updateProperties(propertiesMap);
      if (openModal === "property" && activePropertyLoc) {
        openPropertyModal(activePropertyLoc);
      }
    }
    else if (msg.type === "player_sync") {
      const prevInst = myState?.instanceId;
      myState = msg;
      myId = msg.id;
      world.setInstance(msg.instanceId || "world", msg.instanceDef || null);
      if (prevInst && prevInst !== msg.instanceId) {
        closeAllModals();
        latestFrame = null;
      }
      updateHudFromState();
      if (openModal === "inventory") renderInventoryModal();
      else if (openModal === "craft") renderCraftModal();
      else if (openModal === "chest" && activeChest) renderChestModal();
      else if (openModal === "npc" && activeNpcData) renderNpcModal();
    }
    else if (msg.type === "vitals_sync") {
      if (!myState) return;
      myState.hp = msg.hp;
      myState.maxHp = msg.maxHp;
      myState.stamina = msg.stamina;
      myState.warmth = msg.warmth;
      if (Array.isArray(msg.stations)) myState.stations = msg.stations;
      updateVitalsOnly();
      if (openModal === "craft") renderCraftModal();
    }
    else if (msg.type === "world_frame") {
      if (!joined) return;
      if (myState && msg.instanceId !== myState.instanceId) return;
      latestFrame = msg;
      world.syncFrame(msg, myId);
      updateClockAndRegionHud(msg);
      updateInteractPrompt();
    }
    else if (msg.type === "fx") {
      world.spawnFx(msg.kind, msg.x, msg.y, msg.z);
    }
    else if (msg.type === "damage_taken") {
      SFX.play("damage", 0.9);
      addToast(`Took ${msg.dmg} damage from ${msg.source}!`, "#fb7185");
    }
    else if (msg.type === "sfx") {
      SFX.play(msg.k);
    }
    else if (msg.type === "toast") {
      addToast(msg.text, msg.color || "#d4af6a");
    }
    else if (msg.type === "chest_open") {
      activeChest = msg;
      openModalByName("chest");
      renderChestModal();
    }
    else if (msg.type === "npc_dialog") {
      activeNpcData = msg;
      if (openModal !== "npc") {
        activeNpcTab = "talk";
        openModalByName("npc");
      }
      renderNpcModal();
    }
  }
});
net.connect();

// ==================== HUD UPDATES & MINIMAP ====================
function updateVitalsOnly() {
  if (!myState) return;
  const hp = Math.max(0, Math.round(myState.hp || 0));
  const maxHp = Math.max(1, myState.maxHp || 100);
  const stam = Math.max(0, Math.min(100, Math.round(myState.stamina ?? 100)));
  const warm = Math.max(0, Math.min(100, Math.round(myState.warmth ?? 100)));

  $("hpValTxt").textContent = `${hp} / ${maxHp}`;
  $("hpBarFill").style.width = `${Math.min(100, Math.round((hp / maxHp) * 100))}%`;

  $("staminaValTxt").textContent = `${stam}%`;
  $("staminaBarFill").style.width = `${stam}%`;

  $("warmthValTxt").textContent = `${warm}%`;
  $("warmthBarFill").style.width = `${warm}%`;
  $("warmthBarFill").style.background = warm < 28
    ? "linear-gradient(90deg, #0369a1, #38bdf8)"
    : "linear-gradient(90deg, #0284c7, #f59e0b)";

  const stList = (myState.stations || ["hand"]).map((s) => s.toUpperCase());
  $("hudStationsTxt").textContent = stList.join(", ");
}

function updateHudFromState() {
  if (!myState) return;
  updateVitalsOnly();

  const stats = myState.stats || computePlayerLoadoutStats(myState.equip, myState.inventory);
  $("goldPill").textContent = `${myState.gold || 0} GOLD`;

  const bounty = myState.bounty || 0;
  $("bountyPill").classList.toggle("hidden", bounty <= 0);
  $("bountyPill").textContent = `BOUNTY: ${bounty}g`;

  const wDef = myState.equip?.weapon ? ITEMS[myState.equip.weapon] : null;
  $("hudWeaponTxt").textContent = wDef ? wDef.name : "Bare Fists";
  $("hudArmorTxt").textContent = String(stats.armor || 0);
  $("hudColdTxt").textContent = `${Math.min(100, stats.coldRes || 0)}%`;
  $("hudWeightTxt").textContent = `${stats.weight} / ${stats.maxWeight}`;
  $("hudWeightTxt").style.color = stats.overencumbered ? "#fb7185" : "#f5f5f4";

  const inInterior = myState.instanceId && myState.instanceId !== "world";
  $("exitInteriorBtn").classList.toggle("hidden", !inInterior);
}

function getRegionName(x, z, biome) {
  if (Math.hypot(x + 35, z + 490) < 145) return { title: "FROSTHOLD VILLAGE", sub: "Northern Snow Settlement • Constant Cold" };
  if (Math.hypot(x - 20, z - 490) < 155) return { title: "OAKVALE VALLEY", sub: "Southern Grasslands • Farms & Guildhall" };
  if (Math.hypot(x, z) < 115) return { title: "KING'S CROSSROADS", sub: "Medieval Stone Roads • Crossroads" };
  if (Math.hypot(x - WATER_FEATURES.waterfall.x, z - WATER_FEATURES.waterfall.z) < 90) {
    return { title: "HIGHLAND WATERFALL", sub: "Mountain Cascade & Hidden Grotto" };
  }
  if (Math.hypot(x + 355, z + 435) < 85) return { title: "DEEPVEIN MINE RIDGE", sub: "Rocky Peaks • Iron & Silver Veins" };
  if (z < AC_CONFIG.coldThresholdNorthZ) return { title: "NORTHERN FROSTLANDS", sub: biome === "rock" ? "Rocky Peaks • Freezing Winds" : "Snowy Tundra • Constant Cold" };
  return { title: "SOUTHERN GREENLANDS", sub: biome === "road" ? "King's Stone Road" : "Rolling Meadows & Forests" };
}

function updateClockAndRegionHud(frame) {
  $("clockPill").textContent = formatGameClock(frame.gameHour ?? 8);
  $("onlinePill").textContent = `${frame.online || 1} ONLINE`;

  const pos = world.getMySmoothPos();
  $("hudCoordsTxt").textContent = `X: ${Math.round(pos.x)}  Z: ${Math.round(pos.z)}`;

  if (myState && myState.instanceId !== "world") {
    const def = myState.instanceDef;
    $("locTitleTxt").textContent = String(def?.name || "INTERIOR").toUpperCase();
    const fl = def?.interior?.floors || 1;
    $("locSubTxt").textContent = `Instanced Interior • ${fl} Floor${fl > 1 ? "s" : ""} • Y: ${pos.y.toFixed(1)}m`;
    $("hudWeatherBadge").textContent = (def?.kind === "mine" || def?.kind === "cave") ? "DAMP CAVE" : "SHELTERED";
    $("hudWeatherBadge").className = (def?.kind === "mine" || def?.kind === "cave") ? "badge badge-frost" : "badge badge-green";
    return;
  }

  const t = sampleWorldTerrain(pos.x, pos.z);
  const reg = getRegionName(pos.x, pos.z, t.biome);
  $("locTitleTxt").textContent = reg.title;
  $("locSubTxt").textContent = reg.sub;

  const isColdNow = frame.isNight || pos.z < AC_CONFIG.coldThresholdNorthZ;
  if (pos.z < AC_CONFIG.coldThresholdNorthZ && frame.isNight) {
    $("hudWeatherBadge").textContent = "BITTER FREEZE";
    $("hudWeatherBadge").className = "badge badge-red";
  } else if (isColdNow) {
    $("hudWeatherBadge").textContent = frame.isNight ? "CHILLY NIGHT" : "NORTHERN COLD";
    $("hudWeatherBadge").className = "badge badge-frost";
  } else {
    $("hudWeatherBadge").textContent = "TEMPERATE";
    $("hudWeatherBadge").className = "badge badge-green";
  }
}

function drawMinimap() {
  const size = minimapCanvas.width || 168;
  const ctx = minimapCtx;
  ctx.clearRect(0, 0, size, size);

  if (myState && myState.instanceId !== "world") {
    const def = myState.instanceDef;
    const w = def?.interior?.w || 18;
    const d = def?.interior?.d || 15;
    const scale = Math.min((size - 28) / w, (size - 28) / d);
    const toM = (lx, lz) => ({ x: size * 0.5 + lx * scale, y: size * 0.5 + lz * scale });

    ctx.fillStyle = "#0e1218";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#d4af6a";
    ctx.lineWidth = 2;
    ctx.strokeRect(size * 0.5 - w * 0.5 * scale, size * 0.5 - d * 0.5 * scale, w * scale, d * scale);

    // Interior chest
    const cp = getInteriorChestPos(def);
    const mc = toM(cp.x, cp.z);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(mc.x - 3, mc.y - 3, 6, 6);

    // Exit door
    const md = toM(0, d * 0.5 - 0.6);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(md.x - 4, md.y - 2, 8, 4);

    // Interior NPCs
    for (const n of (latestFrame?.npcs || [])) {
      const p = toM(n.x, n.z);
      ctx.fillStyle = n.recruitedBy === myId ? "#4ade80" : "#e7c682";
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Player
    const pos = world.getMySmoothPos();
    const mp = toM(pos.x, pos.z);
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath(); ctx.arc(mp.x, mp.y, 3.8, 0, Math.PI * 2); ctx.fill();
    return;
  }

  // Open-world minimap (North Snow top -> South Grass bottom)
  const half = AC_CONFIG.arenaHalfSize;
  const toM = (wx, wz) => ({
    x: ((wx + half) / (half * 2)) * size,
    y: ((wz + half) / (half * 2)) * size
  });

  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0.0, "#bcd4e6");
  bg.addColorStop(0.38, "#88a899");
  bg.addColorStop(0.55, "#365f35");
  bg.addColorStop(1.0, "#294d29");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // River & Lakes
  ctx.strokeStyle = "#1e6f94";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  for (let z = -470; z <= 480; z += 30) {
    const pt = toM(getRiverCenterX(z), z);
    if (z === -470) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();

  ctx.fillStyle = "#1e6f94";
  for (const lk of [WATER_FEATURES.northLake, WATER_FEATURES.southLake]) {
    const pt = toM(lk.x, lk.z);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, (lk.r / (half * 2)) * size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stone Roads
  ctx.strokeStyle = "#968a78";
  ctx.lineWidth = 2.2;
  for (const s of ROAD_SEGMENTS) {
    const p1 = toM(s.x1, s.z1);
    const p2 = toM(s.x2, s.z2);
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }

  // Static Locations (Villages, Houses, Mines, Caves)
  for (const loc of WORLD_LOCATIONS) {
    const pt = toM(loc.x, loc.z);
    ctx.fillStyle = (loc.kind === "mine" || loc.kind === "cave")
      ? "#38bdf8"
      : loc.ownership === "market" ? "#4ade80" : "#e7c682";
    ctx.fillRect(pt.x - 2.5, pt.y - 2.5, 5, 5);
  }

  // Player-built houses/camps
  for (const b of (latestFrame?.builds || [])) {
    const pt = toM(b.x, b.z);
    ctx.fillStyle = "#fb923c";
    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }

  // Villagers
  for (const n of (latestFrame?.npcs || [])) {
    const pt = toM(n.x, n.z);
    ctx.fillStyle = n.recruitedBy === myId ? "#4ade80" : "#fef08a";
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  // Own Player directional arrow
  const pos = world.getMySmoothPos();
  const me = toM(pos.x, pos.z);
  ctx.save();
  ctx.translate(me.x, me.y);
  ctx.rotate(Math.atan2(Math.sin(camYaw), -Math.cos(camYaw)) + Math.PI);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#090b10";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -5.5);
  ctx.lineTo(3.8, 4.2);
  ctx.lineTo(-3.8, 4.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// ==================== MODAL MANAGEMENT ====================
function closeAllModals() {
  openModal = null;
  hideEl("inventoryOverlay");
  hideEl("craftOverlay");
  hideEl("chestOverlay");
  hideEl("npcOverlay");
  hideEl("propertyOverlay");
  hideEl("wardrobeOverlay");
}

function openModalByName(name) {
  closeAllModals();
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch (e) {}
  }
  keys.w = keys.a = keys.s = keys.d = keys.shift = false;
  openModal = name;
  if (name === "inventory") showEl("inventoryOverlay");
  else if (name === "craft") showEl("craftOverlay");
  else if (name === "chest") showEl("chestOverlay");
  else if (name === "npc") showEl("npcOverlay");
  else if (name === "property") showEl("propertyOverlay");
  else if (name === "wardrobe") showEl("wardrobeOverlay");
}

$("openInvBtn").onclick = () => {
  if (openModal === "inventory") { closeAllModals(); return; }
  openModalByName("inventory");
  renderInventoryModal();
};
$("openCraftBtn").onclick = () => {
  if (openModal === "craft") { closeAllModals(); return; }
  openModalByName("craft");
  renderCraftModal();
};
$("closeInvBtn").onclick = closeAllModals;
$("closeCraftBtn").onclick = closeAllModals;
$("closeChestBtn").onclick = closeAllModals;
$("closeNpcBtn").onclick = closeAllModals;
$("closePropBtn").onclick = closeAllModals;
$("openWardrobeBtn").onclick = () => {
  if (openModal === "wardrobe") { closeAllModals(); return; }
  openWardrobeModal();
};
$("closeWardrobeBtn").onclick = closeAllModals;

function openWardrobeModal() {
  draftAppearance = { ...DEFAULT_APPEARANCE, ...(myState?.appearance || {}) };
  wardPreviewYaw = 0.35;
  openModalByName("wardrobe");
  renderWardrobeModal();
}

function renderWardrobeModal() {
  $("wardToggleArmorBtn").textContent = wardShowArmor ? "Preview: With Armor" : "Preview: Base Skin";

  const renderSwatches = (containerId, list, propKey) => {
    const el = $(containerId);
    el.innerHTML = "";
    for (const opt of list) {
      const btn = document.createElement("button");
      btn.className = "swatch-btn" + (draftAppearance[propKey] === opt.hex ? " active" : "");
      btn.style.background = opt.hex;
      btn.title = opt.label;
      btn.onclick = () => {
        draftAppearance[propKey] = opt.hex;
        renderWardrobeModal();
      };
      el.appendChild(btn);
    }
  };

  renderSwatches("wardSkinGrid",  WARDROBE_OPTIONS.skins,  "skin");
  renderSwatches("wardHairGrid",  WARDROBE_OPTIONS.hairs,  "hair");
  renderSwatches("wardEyeGrid",   WARDROBE_OPTIONS.eyes,   "eyes");
  renderSwatches("wardShirtGrid", WARDROBE_OPTIONS.shirts, "shirt");
  renderSwatches("wardPantsGrid", WARDROBE_OPTIONS.pants,  "pants");

  const hsEl = $("wardHairStyleGrid");
  hsEl.innerHTML = "";
  for (const st of WARDROBE_OPTIONS.hairStyles) {
    const btn = document.createElement("button");
    btn.className = draftAppearance.hairStyle === st.id ? "btn btn-gold btn-sm" : "btn btn-sm";
    btn.textContent = st.label;
    btn.onclick = () => {
      draftAppearance.hairStyle = st.id;
      renderWardrobeModal();
    };
    hsEl.appendChild(btn);
  }
}

$("wardToggleArmorBtn").onclick = () => {
  wardShowArmor = !wardShowArmor;
  renderWardrobeModal();
};

$("wardRandomBtn").onclick = () => {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  draftAppearance = {
    skin:      pick(WARDROBE_OPTIONS.skins).hex,
    hair:      pick(WARDROBE_OPTIONS.hairs).hex,
    hairStyle: pick(WARDROBE_OPTIONS.hairStyles).id,
    eyes:      pick(WARDROBE_OPTIONS.eyes).hex,
    shirt:     pick(WARDROBE_OPTIONS.shirts).hex,
    pants:     pick(WARDROBE_OPTIONS.pants).hex
  };
  renderWardrobeModal();
};

$("wardSaveBtn").onclick = () => {
  net.send({ type: "update_appearance", appearance: draftAppearance });
  closeAllModals();
};

$("exitInteriorBtn").onclick = () => net.send({ type: "exit_location" });
$("muteBtn").onclick = () => {
  const m = SFX.toggleMute();
  $("muteBtn").textContent = m ? "Muted" : "SFX On";
};

// ==================== INVENTORY, EQUIPMENT & BUILDING MODAL ====================
function setInvFilter(f) {
  invFilter = f;
  $("invTabAll").className   = f === "all"      ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("invTabGear").className  = f === "gear"     ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("invTabFood").className  = f === "food"     ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("invTabRes").className   = f === "resource" ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("invTabBuild").className = f === "build"    ? "btn btn-gold btn-sm" : "btn btn-sm";
  renderInventoryModal();
}
$("invTabAll").onclick   = () => setInvFilter("all");
$("invTabGear").onclick  = () => setInvFilter("gear");
$("invTabFood").onclick  = () => setInvFilter("food");
$("invTabRes").onclick   = () => setInvFilter("resource");
$("invTabBuild").onclick = () => setInvFilter("build");

function describeItemStats(def) {
  const parts = [`${def.weight || 0} wt`, `${def.value || 0}g`];
  if (def.damage) parts.push(`DMG ${def.damage}`);
  if (def.armor) parts.push(`ARM ${def.armor}`);
  if (def.coldRes) parts.push(`COLD +${def.coldRes}%`);
  if (def.heal) parts.push(`HP +${def.heal}`);
  if (def.warmth) parts.push(`WARM +${def.warmth}`);
  return parts.join(" • ");
}

function renderInventoryModal() {
  if (!myState) return;
  const stats = myState.stats || computePlayerLoadoutStats(myState.equip, myState.inventory);

  $("invGoldBadge").textContent = `${myState.gold || 0} GOLD`;
  $("invWeightBadge").textContent = `${stats.weight} / ${stats.maxWeight} WT`;
  $("invWeightBadge").className = stats.overencumbered ? "badge badge-red" : "badge badge-frost";

  $("invStatDmg").textContent   = String(stats.damage || 8);
  $("invStatArm").textContent   = String(stats.armor || 0);
  $("invStatCold").textContent  = `${Math.min(100, stats.coldRes || 0)}%`;
  $("invStatWt").textContent    = `${stats.weight} / ${stats.maxWeight}`;
  $("invStatHomes").textContent = String((myState.ownedHouses || []).length);

  // Equipped Gear Slots
  const eqEl = $("invEquipSlots");
  eqEl.innerHTML = "";
  const slotDefs = [
    { key: "weapon", label: "Weapon / Tool" },
    { key: "body",   label: "Body Armor / Coat" },
    { key: "head",   label: "Helmet / Hood" },
    { key: "legs",   label: "Boots / Greaves" }
  ];
  for (const sl of slotDefs) {
    const id = myState.equip?.[sl.key];
    const def = id ? ITEMS[id] : null;
    const card = document.createElement("div");
    card.className = "equip-slot-card";
    card.innerHTML = `
      <div>
        <div class="slot-lbl">${sl.label}</div>
        <div class="slot-val" style="color:${def ? (def.color || "#f5f5f4") : "#78716c"};">
          ${def ? escapeHtml(def.name) : "Empty"}
        </div>
        ${def ? `<div class="muted" style="font-size:0.64rem;">${escapeHtml(describeItemStats(def))}</div>` : ""}
      </div>
      ${def ? `<button class="btn btn-crimson btn-sm">Unequip</button>` : ""}
    `;
    if (def) {
      card.querySelector("button").onclick = () => net.send({ type: "item_unequip", slot: sl.key });
    }
    eqEl.appendChild(card);
  }

  // Backpack Items
  const listEl = $("invItemsList");
  listEl.innerHTML = "";
  const entries = Object.entries(myState.inventory || {}).filter(([id, qty]) => {
    const def = ITEMS[id];
    if (!def || qty <= 0) return false;
    if (invFilter === "all") return true;
    if (invFilter === "gear") return def.category === "weapon" || def.category === "armor";
    return def.category === invFilter;
  });

  if (entries.length === 0) {
    listEl.innerHTML = `<div class="muted" style="padding:14px; text-align:center;">Your pack is empty in this category. Chop trees, mine ore, harvest farms, craft, trade, or loot chests!</div>`;
    return;
  }

  for (const [id, qty] of entries) {
    const def = ITEMS[id];
    const row = document.createElement("div");
    row.className = "item-row";
    row.style.borderLeftColor = def.color || "#d4af6a";

    let actionBtnHtml = "";
    if (def.slot) actionBtnHtml = `<button class="btn btn-gold btn-sm">Equip</button>`;
    else if (def.category === "food") actionBtnHtml = `<button class="btn btn-green btn-sm">Eat / Use</button>`;
    else if (def.category === "build") actionBtnHtml = `<button class="btn btn-frost btn-sm">Place / Build</button>`;

    row.innerHTML = `
      <div style="flex:1; min-width:0;">
        <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
        <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
        <div class="item-row-sub">${escapeHtml(def.desc || "")}</div>
      </div>
      <div>${actionBtnHtml}</div>
    `;

    const btn = row.querySelector("button");
    if (btn) {
      btn.onclick = () => {
        if (def.slot) net.send({ type: "item_equip", itemId: id });
        else if (def.category === "food") net.send({ type: "item_use", itemId: id });
        else if (def.category === "build") {
          net.send({ type: "place_build", itemId: id });
          closeAllModals();
        }
      };
    }
    listEl.appendChild(row);
  }
}

// ==================== CRAFTING STATIONS MODAL ====================
function setCraftFilter(f) {
  craftFilter = f;
  $("crTabAll").className    = f === "all"       ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("crTabHand").className   = f === "hand"      ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("crTabForge").className  = f === "forge"     ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("crTabTailor").className = f === "tailor"    ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("crTabCarp").className   = f === "carpentry" ? "btn btn-gold btn-sm" : "btn btn-sm";
  renderCraftModal();
}
$("crTabAll").onclick    = () => setCraftFilter("all");
$("crTabHand").onclick   = () => setCraftFilter("hand");
$("crTabForge").onclick  = () => setCraftFilter("forge");
$("crTabTailor").onclick = () => setCraftFilter("tailor");
$("crTabCarp").onclick   = () => setCraftFilter("carpentry");

function renderCraftModal() {
  if (!myState) return;
  const stations = myState.stations || ["hand"];
  $("craftStationsTxt").textContent = `Active Nearby Stations: ${stations.map((s) => s.toUpperCase()).join(" • ")}`;

  const listEl = $("craftRecipeList");
  listEl.innerHTML = "";

  const filtered = RECIPES.filter((r) => {
    if (craftFilter === "all") return true;
    if (craftFilter === "hand") return r.station === "hand" || r.station === "campfire";
    return r.station === craftFilter;
  });

  for (const r of filtered) {
    const outDef = ITEMS[r.outId];
    if (!outDef) continue;
    const atStation = stations.includes(r.station);
    let hasMats = true;
    const reqParts = Object.entries(r.req || {}).map(([reqId, reqQty]) => {
      const have = myState.inventory?.[reqId] || 0;
      if (have < reqQty) hasMats = false;
      const col = have >= reqQty ? "#4ade80" : "#fb7185";
      return `<span style="color:${col}; font-weight:800;">${escapeHtml(ITEMS[reqId]?.name || reqId)} ${have}/${reqQty}</span>`;
    });

    const canCraft = atStation && hasMats;
    const row = document.createElement("div");
    row.className = "item-row";
    row.style.borderLeftColor = atStation ? (outDef.color || "#d4af6a") : "#57534e";
    row.innerHTML = `
      <div style="flex:1; min-width:0;">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="item-row-title" style="color:${outDef.color || "#f5f5f4"};">${escapeHtml(outDef.name)} ${r.count > 1 ? `x${r.count}` : ""}</span>
          <span class="badge ${atStation ? "badge-green" : "badge-red"}">${r.station.toUpperCase()}</span>
        </div>
        <div class="item-row-sub">${escapeHtml(describeItemStats(outDef))}</div>
        <div class="item-row-sub">Requires: ${reqParts.join(" • ")}</div>
      </div>
      <button class="btn ${canCraft ? "btn-gold" : ""}" ${canCraft ? "" : "disabled"}>Craft</button>
    `;
    if (canCraft) {
      row.querySelector("button").onclick = () => net.send({ type: "craft_item", recipeId: r.id });
    }
    listEl.appendChild(row);
  }
}
// ==================== STORAGE CHEST & STEALING MODAL ====================
function renderChestModal() {
  if (!activeChest || !myState) return;
  $("chestTitleTxt").textContent = String(activeChest.name || "STORAGE CHEST").toUpperCase();

  if (activeChest.stealingWarning) {
    $("chestWarnTxt").textContent = "Private village property — taking items while seen by a villager raises your Bounty and lowers Trust!";
    $("chestWarnTxt").style.color = "#fb7185";
    $("chestLeftHdr").textContent = "CHEST CONTENTS (STEAL)";
  } else {
    $("chestWarnTxt").textContent = "Transfer items freely between your pack and this chest.";
    $("chestWarnTxt").style.color = "#a8a29e";
    $("chestLeftHdr").textContent = "CHEST CONTENTS";
  }

  // Chest -> Player
  const cList = $("chestItemsList");
  cList.innerHTML = "";
  const cEntries = Object.entries(activeChest.items || {}).filter(([id, qty]) => ITEMS[id] && qty > 0);
  if (cEntries.length === 0) {
    cList.innerHTML = `<div class="muted" style="padding:12px; text-align:center;">This chest is empty.</div>`;
  } else {
    for (const [id, qty] of cEntries) {
      const def = ITEMS[id];
      const row = document.createElement("div");
      row.className = "item-row";
      row.style.borderLeftColor = activeChest.stealingWarning ? "#fb7185" : (def.color || "#d4af6a");
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
          <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
        </div>
        <div style="display:flex; gap:4px;">
          <button class="btn ${activeChest.stealingWarning ? "btn-crimson" : "btn-gold"} btn-sm" data-qty="1">${activeChest.stealingWarning ? "Steal 1" : "Take 1"}</button>
          ${qty > 1 ? `<button class="btn btn-sm" data-qty="${qty}">All</button>` : ""}
        </div>
      `;
      for (const b of row.querySelectorAll("button")) {
        b.onclick = () => net.send({
          type: "chest_transfer",
          chestId: activeChest.chestId,
          itemId: id,
          dir: "take",
          qty: parseInt(b.dataset.qty, 10) || 1
        });
      }
      cList.appendChild(row);
    }
  }

  // Player -> Chest
  const pList = $("chestPlayerList");
  pList.innerHTML = "";
  const pEntries = Object.entries(myState.inventory || {}).filter(([id, qty]) => ITEMS[id] && qty > 0);
  if (pEntries.length === 0) {
    pList.innerHTML = `<div class="muted" style="padding:12px; text-align:center;">Your pack is empty.</div>`;
  } else {
    for (const [id, qty] of pEntries) {
      const def = ITEMS[id];
      const row = document.createElement("div");
      row.className = "item-row";
      row.style.borderLeftColor = def.color || "#d4af6a";
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
          <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
        </div>
        <div style="display:flex; gap:4px;">
          <button class="btn btn-frost btn-sm" data-qty="1">Store 1</button>
          ${qty > 1 ? `<button class="btn btn-sm" data-qty="${qty}">All</button>` : ""}
        </div>
      `;
      for (const b of row.querySelectorAll("button")) {
        b.onclick = () => net.send({
          type: "chest_transfer",
          chestId: activeChest.chestId,
          itemId: id,
          dir: "deposit",
          qty: parseInt(b.dataset.qty, 10) || 1
        });
      }
      pList.appendChild(row);
    }
  }
}

// ==================== NPC DIALOG, QUESTS, TRADE, PARTY, ROMANCE & OUTFIT MODAL ====================
function setNpcTab(tab) {
  activeNpcTab = (tab === "trade" || tab === "outfit") ? tab : "talk";
  $("npcTabTalk").className   = activeNpcTab === "talk"   ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("npcTabTrade").className  = activeNpcTab === "trade"  ? "btn btn-gold btn-sm" : "btn btn-sm";
  $("npcTabOutfit").className = activeNpcTab === "outfit" ? "btn btn-gold btn-sm" : "btn btn-sm";

  $("npcPaneTalk").classList.toggle("hidden", activeNpcTab !== "talk");
  $("npcPaneTrade").classList.toggle("hidden", activeNpcTab !== "trade");
  $("npcPaneOutfit").classList.toggle("hidden", activeNpcTab !== "outfit");
}
$("npcTabTalk").onclick   = () => { setNpcTab("talk"); renderNpcModal(); };
$("npcTabTrade").onclick  = () => { setNpcTab("trade"); renderNpcModal(); };
$("npcTabOutfit").onclick = () => { setNpcTab("outfit"); renderNpcModal(); };

function renderNpcModal() {
  if (!activeNpcData || !activeNpcData.npc || !myState) return;
  const npc = activeNpcData.npc;
  setNpcTab(activeNpcTab);

  $("npcNameTxt").textContent = npc.name.toUpperCase();
  $("npcProfBadge").textContent = npc.profLabel || npc.profession;
  $("npcMetaTxt").textContent = `Currently: ${npc.activity || "Working"} • Home: ${npc.homeName || npc.homeId}`;

  const relLabel = String(npc.relationship || "stranger").toUpperCase();
  $("npcRelBadge").textContent = npc.recruitedByMe ? `${relLabel} • IN PARTY` : relLabel;
  $("npcRelBadge").className = "badge " + (
    npc.relationship === "married" || npc.relationship === "dating"
      ? "badge-pink"
      : npc.recruitedByMe ? "badge-green" : "badge-frost"
  );

  // --- TAB 1: TALK, QUEST, AFFINITY, PARTY, HOME & ROMANCE ---
  const aff = Math.max(0, Math.min(100, Math.round(npc.affinity || 0)));
  const trs = Math.max(0, Math.min(100, Math.round(npc.trust || 0)));
  $("npcAffTxt").textContent = `${aff} / 100`;
  $("npcAffBar").style.width = `${aff}%`;
  $("npcTrustTxt").textContent = `${trs} / 100`;
  $("npcTrustBar").style.width = `${trs}%`;

  const reqItemDef = ITEMS[npc.questItem];
  const haveReq = myState.inventory?.[npc.questItem] || 0;
  $("npcQuestDesc").innerHTML = `
    <div>"${escapeHtml(npc.questText || "")}"</div>
    <div style="margin-top:4px; font-weight:800; color:${haveReq >= npc.questCount ? "#4ade80" : "#facc15"};">
      Need: ${escapeHtml(reqItemDef?.name || npc.questItem)} (${haveReq} / ${npc.questCount})
    </div>
  `;
  $("npcChatBtn").onclick = () => net.send({ type: "npc_chat", npcId: npc.id });
  $("npcQuestBtn").disabled = haveReq < npc.questCount;
  $("npcQuestBtn").onclick = () => net.send({ type: "npc_quest_turnin", npcId: npc.id });

  // Recruit / Dismiss
  $("npcRecruitBtn").classList.toggle("hidden", npc.recruitedByMe);
  $("npcDismissBtn").classList.toggle("hidden", !npc.recruitedByMe);
  $("npcRecruitBtn").disabled = !npc.canControl || npc.recruitedByOther;
  $("npcRecruitBtn").textContent = npc.recruitedByOther ? "Busy (Other Party)" : "Recruit to Party";
  $("npcRecruitBtn").onclick = () => net.send({ type: "npc_recruit", npcId: npc.id });
  $("npcDismissBtn").onclick = () => net.send({ type: "npc_dismiss", npcId: npc.id });

  // Romance / Marriage
  const romReady = aff >= AC_CONFIG.affinityRomanceMin && trs >= AC_CONFIG.affinityRomanceMin;
  $("npcRomanceBtn").disabled = !romReady || npc.relationship === "married";
  $("npcRomanceBtn").textContent = npc.relationship === "married"
    ? "Married ♥"
    : npc.relationship === "dating"
      ? "Propose Marriage ♥"
      : `Date (${AC_CONFIG.affinityRomanceMin}+)`;
  $("npcRomanceBtn").onclick = () => net.send({ type: "npc_romance", npcId: npc.id });

  // Assign New Home
  const houses = activeNpcData.ownedHouses || myState.ownedHouses || [];
  const homeSel = $("npcHomeSelect");
  homeSel.innerHTML = "";
  if (houses.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Buy, rent, or build a house first";
    homeSel.appendChild(opt);
    $("npcSetHomeBtn").disabled = true;
  } else {
    for (const h of houses) {
      const opt = document.createElement("option");
      opt.value = h.id;
      opt.textContent = h.name;
      if (h.id === npc.homeId) opt.selected = true;
      homeSel.appendChild(opt);
    }
    $("npcSetHomeBtn").disabled = !npc.canControl;
    $("npcSetHomeBtn").onclick = () => {
      if (homeSel.value) net.send({ type: "npc_set_home", npcId: npc.id, houseId: homeSel.value });
    };
  }

  // --- TAB 2: BUY / SELL ---
  const buyEl = $("npcBuyList");
  buyEl.innerHTML = "";
  const disc = npc.relationship === "married" ? 0.70 : aff >= 50 ? 0.85 : 1.0;
  for (const itemId of (npc.shopStock || [])) {
    const def = ITEMS[itemId];
    if (!def) continue;
    const price = Math.max(1, Math.round((def.value || 10) * disc));
    const canAfford = (myState.gold || 0) >= price;
    const row = document.createElement("div");
    row.className = "item-row";
    row.style.borderLeftColor = def.color || "#d4af6a";
    row.innerHTML = `
      <div style="flex:1; min-width:0;">
        <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)}</div>
        <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
      </div>
      <button class="btn ${canAfford ? "btn-gold" : ""} btn-sm" ${canAfford ? "" : "disabled"}>Buy ${price}g</button>
    `;
    if (canAfford) {
      row.querySelector("button").onclick = () => net.send({ type: "npc_buy", npcId: npc.id, itemId });
    }
    buyEl.appendChild(row);
  }

  const sellEl = $("npcSellList");
  sellEl.innerHTML = "";
  const pEntries = Object.entries(myState.inventory || {}).filter(([id, qty]) => ITEMS[id] && qty > 0);
  if (pEntries.length === 0) {
    sellEl.innerHTML = `<div class="muted" style="padding:12px; text-align:center;">Nothing in your pack to sell.</div>`;
  } else {
    for (const [id, qty] of pEntries) {
      const def = ITEMS[id];
      const sellVal = Math.max(1, Math.round((def.value || 6) * 0.65));
      const row = document.createElement("div");
      row.className = "item-row";
      row.style.borderLeftColor = def.color || "#d4af6a";
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
          <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
        </div>
        <button class="btn btn-green btn-sm">Sell +${sellVal}g</button>
      `;
      row.querySelector("button").onclick = () => net.send({ type: "npc_sell", npcId: npc.id, itemId: id });
      sellEl.appendChild(row);
    }
  }

  // --- TAB 3: COMPANION OUTFIT & INVENTORY MANAGEMENT ---
  const canCtrl = Boolean(npc.canControl);
  $("npcOutfitLockedMsg").classList.toggle("hidden", canCtrl);
  $("npcStripAllBtn").disabled = !canCtrl;
  $("npcStripAllBtn").onclick = () => net.send({ type: "npc_strip_all", npcId: npc.id });

  const wornEl = $("npcWornSlots");
  wornEl.innerHTML = "";
  const slotDefs = [
    { key: "weapon", label: "Weapon" },
    { key: "body",   label: "Body Garment / Armor" },
    { key: "head",   label: "Headgear" },
    { key: "legs",   label: "Boots / Greaves" }
  ];
  for (const sl of slotDefs) {
    const id = npc.outfit?.[sl.key];
    const def = id ? ITEMS[id] : null;
    const card = document.createElement("div");
    card.className = "equip-slot-card";
    card.innerHTML = `
      <div>
        <div class="slot-lbl">${sl.label}</div>
        <div class="slot-val" style="color:${def ? (def.color || "#f5f5f4") : "#78716c"};">
          ${def ? escapeHtml(def.name) : "Nothing Worn"}
        </div>
      </div>
      ${def && canCtrl ? `
        <div style="display:flex; gap:4px;">
          <button class="btn btn-sm" data-act="pack">To Pack</button>
          <button class="btn btn-crimson btn-sm" data-act="take">Take</button>
        </div>
      ` : ""}
    `;
    if (def && canCtrl) {
      for (const b of card.querySelectorAll("button")) {
        b.onclick = () => net.send({
          type: "npc_unequip_slot",
          npcId: npc.id,
          slot: sl.key,
          takeDirect: b.dataset.act === "take"
        });
      }
    }
    wornEl.appendChild(card);
  }

  const nPackEl = $("npcPackList");
  nPackEl.innerHTML = "";
  if (!canCtrl) {
    nPackEl.innerHTML = `<div class="muted" style="font-size:0.70rem;">Locked until 45+ Affinity &amp; Trust.</div>`;
  } else {
    const nItems = Object.entries(npc.inventory || {}).filter(([id, qty]) => ITEMS[id] && qty > 0);
    if (nItems.length === 0) {
      nPackEl.innerHTML = `<div class="muted" style="font-size:0.70rem;">Companion's pack is empty. Give them clothes or gear from the right panel!</div>`;
    } else {
      for (const [id, qty] of nItems) {
        const def = ITEMS[id];
        const row = document.createElement("div");
        row.className = "item-row";
        row.style.borderLeftColor = def.color || "#d4af6a";
        row.innerHTML = `
          <div style="flex:1; min-width:0;">
            <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
            <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
          </div>
          <div style="display:flex; gap:4px;">
            ${def.slot ? `<button class="btn btn-green btn-sm" data-act="wear">Wear</button>` : ""}
            <button class="btn btn-crimson btn-sm" data-act="take">Take</button>
          </div>
        `;
        for (const b of row.querySelectorAll("button")) {
          b.onclick = () => {
            if (b.dataset.act === "wear") {
              net.send({ type: "npc_equip_item", npcId: npc.id, itemId: id });
            } else {
              net.send({ type: "npc_transfer_item", npcId: npc.id, itemId: id, dir: "take" });
            }
          };
        }
        nPackEl.appendChild(row);
      }
    }
  }

  const giveEl = $("npcGiveList");
  giveEl.innerHTML = "";
  if (!canCtrl) {
    giveEl.innerHTML = `<div class="muted" style="padding:10px;">Build Affinity &amp; Trust (45+) first to share equipment and change outfits.</div>`;
  } else if (pEntries.length === 0) {
    giveEl.innerHTML = `<div class="muted" style="padding:10px;">Your pack is empty.</div>`;
  } else {
    for (const [id, qty] of pEntries) {
      const def = ITEMS[id];
      const row = document.createElement("div");
      row.className = "item-row";
      row.style.borderLeftColor = def.color || "#d4af6a";
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div class="item-row-title" style="color:${def.color || "#f5f5f4"};">${escapeHtml(def.name)} <span class="badge badge-gold">x${qty}</span></div>
          <div class="item-row-sub">${escapeHtml(describeItemStats(def))}</div>
        </div>
        <button class="btn btn-frost btn-sm">Give 1</button>
      `;
      row.querySelector("button").onclick = () => net.send({
        type: "npc_transfer_item",
        npcId: npc.id,
        itemId: id,
        dir: "give"
      });
      giveEl.appendChild(row);
    }
  }
}

// ==================== PROPERTY BUY / RENT MODAL ====================
function openPropertyModal(loc) {
  if (!loc) return;
  activePropertyLoc = loc;
  const p = propertiesMap[loc.id];
  const myNameLower = String(myState?.name || "").toLowerCase();
  const ownedByOther = Boolean(p && p.owner && p.owner !== myNameLower);
  const ownedByMe = Boolean(p && p.owner === myNameLower);

  $("propNameTxt").textContent = loc.name.toUpperCase();
  $("propSubTxt").textContent = `${loc.village} • ${loc.floors} Floor${loc.floors > 1 ? "s" : ""}`;

  if (ownedByMe) {
    $("propDescTxt").textContent = `You ${p.mode === "rented" ? "rent" : "own"} this residence. You can assign recruited companions to live here and store gear safely inside.`;
  } else if (ownedByOther) {
    $("propDescTxt").textContent = `Currently ${p.mode === "rented" ? "rented" : "owned"} by ${p.ownerName}. You may still step inside to visit.`;
  } else {
    $("propDescTxt").textContent = `Available village residence! Buying or renting gives you a warm shelter, storage chest, and lets you assign companions to live here.`;
  }

  $("propEnterBtn").onclick = () => {
    closeAllModals();
    net.send({ type: "enter_location", locId: loc.id });
  };

  $("propBuyBtn").textContent = ownedByMe && p.mode === "owned" ? "Already Owned" : `Buy Permanently (${loc.buyPrice} Gold)`;
  $("propBuyBtn").disabled = ownedByOther || (ownedByMe && p.mode === "owned") || (myState?.gold || 0) < loc.buyPrice;
  $("propBuyBtn").onclick = () => net.send({ type: "buy_house", locId: loc.id });

  $("propRentBtn").textContent = ownedByMe ? (p.mode === "rented" ? "Currently Rented" : "Owned") : `Rent for 7 Days (${loc.rentPrice} Gold)`;
  $("propRentBtn").disabled = ownedByOther || ownedByMe || (myState?.gold || 0) < loc.rentPrice;
  $("propRentBtn").onclick = () => net.send({ type: "rent_house", locId: loc.id });

  openModalByName("property");
}

// ==================== CONTEXTUAL [E] INTERACTION DETECTOR ====================
function getLocationDoorXZ(loc) {
  const rot = loc.rotY || 0;
  const off = (loc.d || 12) * 0.5 + 3.0;
  return { x: loc.x + Math.sin(rot) * off, z: loc.z + Math.cos(rot) * off };
}

function updateInteractPrompt() {
  const promptEl = $("interactPrompt");
  if (!joined || !myState || !latestFrame || openModal) {
    currentInteract = null;
    promptEl.classList.add("hidden");
    return;
  }

  const pos = world.getMySmoothPos();
  let best = null;

  // 1. Nearby Villager / Companion (highest priority)
  let nearNpc = null, nearNpcD = 4.8;
  for (const n of (latestFrame.npcs || [])) {
    if (Math.abs((n.y || 0) - pos.y) > 2.2) continue;
    const d = Math.hypot(n.x - pos.x, n.z - pos.z);
    if (d < nearNpcD) { nearNpcD = d; nearNpc = n; }
  }
  if (nearNpc) {
    best = {
      label: `[E] Talk to ${nearNpc.name} (${nearNpc.profLabel})`,
      actionFn: () => net.send({ type: "npc_open", npcId: nearNpc.id })
    };
  }

  // 2. Interior Interactions (Exit Door, Chest, Beds, Placed Furniture)
  if (!best && myState.instanceId !== "world") {
    const def = myState.instanceDef;
    const d = def?.interior?.d || 15;
    if (pos.y < 1.6 && Math.hypot(pos.x, pos.z - (d * 0.5 - 1.4)) < 3.6) {
      best = {
        label: `[E] Exit ${def?.name || "Interior"}`,
        actionFn: () => net.send({ type: "exit_location" })
      };
    }

    if (!best && def) {
      const cp = getInteriorChestPos(def);
      if (pos.y < 1.6 && Math.hypot(pos.x - cp.x, pos.z - cp.z) < 3.5) {
        best = {
          label: `[E] Open Storage Chest`,
          actionFn: () => net.send({ type: "chest_open", chestId: myState.instanceId })
        };
      }
    }

    if (!best && def?.interior?.furniture) {
      for (const fn of def.interior.furniture) {
        if (fn.kind === "bed" && Math.abs(pos.y - (fn.y || 0)) < 1.8 && Math.hypot(pos.x - fn.x, pos.z - fn.z) < 3.2) {
          best = {
            label: `[E] Rest in Bed (Restore HP & Warmth)`,
            actionFn: () => net.send({ type: "rest_bed" })
          };
          break;
        }
      }
    }

    if (!best) {
      for (const b of (latestFrame.builds || [])) {
        if (Math.abs(pos.y - (b.y || 0)) > 1.8) continue;
        if (b.kind === "chest" && Math.hypot(pos.x - b.x, pos.z - b.z) < 3.4) {
          best = {
            label: `[E] Open ${b.ownerName}'s Chest`,
            actionFn: () => net.send({ type: "chest_open", chestId: b.id })
          };
          break;
        }
        if (b.kind === "bed" && Math.hypot(pos.x - b.x, pos.z - b.z) < 3.4) {
          best = {
            label: `[E] Rest in Oak Bed`,
            actionFn: () => net.send({ type: "rest_bed" })
          };
          break;
        }
      }
    }
  }

  // 3. Open-World Interactions (Doors, Player Houses, Chests, Tents/Beds, Crops, Livestock)
  if (!best && myState.instanceId === "world") {
    for (const loc of WORLD_LOCATIONS) {
      const door = getLocationDoorXZ(loc);
      if (Math.hypot(pos.x - door.x, pos.z - door.z) < 6.8 || Math.hypot(pos.x - loc.x, pos.z - loc.z) < 10.5) {
        if (loc.ownership === "market") {
          best = {
            label: `[E] ${loc.name} — Enter / Buy / Rent`,
            actionFn: () => openPropertyModal(loc)
          };
        } else {
          best = {
            label: `[E] Enter ${loc.name}`,
            actionFn: () => net.send({ type: "enter_location", locId: loc.id })
          };
        }
        break;
      }
    }

    if (!best) {
      for (const b of (latestFrame.builds || [])) {
        if (b.kind === "player_house_2f" && b.interiorId && Math.hypot(pos.x - b.x, pos.z - b.z) < 11.0) {
          best = {
            label: `[E] Enter ${b.name || "Player House"}`,
            actionFn: () => net.send({ type: "enter_location", locId: b.interiorId })
          };
          break;
        }
        if (b.kind === "chest" && Math.hypot(pos.x - b.x, pos.z - b.z) < 3.8) {
          best = {
            label: `[E] Open ${b.ownerName}'s Chest`,
            actionFn: () => net.send({ type: "chest_open", chestId: b.id })
          };
          break;
        }
        if ((b.kind === "bed" || b.kind === "tent") && Math.hypot(pos.x - b.x, pos.z - b.z) < 3.8) {
          best = {
            label: `[E] Rest & Warm Up`,
            actionFn: () => net.send({ type: "rest_bed" })
          };
          break;
        }
      }
    }

    if (!best) {
      const crop = (latestFrame.crops || []).find((c) => c.ready && Math.hypot(pos.x - c.x, pos.z - c.z) < 4.6);
      if (crop) {
        best = {
          label: `[E] Harvest Golden Wheat`,
          actionFn: () => net.send({ type: "harvest_near" })
        };
      }
    }

    if (!best) {
      const ani = (latestFrame.animals || []).find((a) => a.farm && Math.hypot(pos.x - a.x, pos.z - a.z) < 4.4);
      if (ani) {
        best = {
          label: ani.kind === "cow" ? `[E] Milk Cow` : `[E] Gather Chicken Egg`,
          actionFn: () => net.send({ type: "harvest_near" })
        };
      }
    }
  }

  currentInteract = best;
  if (best) {
    promptEl.textContent = best.label;
    promptEl.classList.remove("hidden");
  } else {
    promptEl.classList.add("hidden");
  }
}

$("interactPrompt").onclick = () => {
  if (currentInteract && !openModal) currentInteract.actionFn();
};

// ==================== CONTROLS (WASD, POINTER LOCK / RIGHT-DRAG, ATTACK, SHORTCUTS) ====================
window.addEventListener("resize", () => world.resize());
window.addEventListener("blur", () => {
  keys.w = keys.a = keys.s = keys.d = keys.shift = false;
  isRightDragging = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("mousedown", (e) => {
  if (!joined || openModal) return;
  SFX.unlock();

  if (e.button === 2) {
    isRightDragging = true;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    return;
  }

  if (e.button === 0) {
    if (document.pointerLockElement !== canvas) {
      try { canvas.requestPointerLock?.(); } catch (err) {}
    }
    net.send({ type: "action_swing", yaw: Math.round(camYaw * 100) / 100 });
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 2) isRightDragging = false;
});

window.addEventListener("mousemove", (e) => {
  if (!joined || openModal) return;
  if (document.pointerLockElement === canvas) {
    camYaw -= e.movementX * 0.0028;
    camPitch = Math.max(-1.05, Math.min(0.95, camPitch - e.movementY * 0.0024));
  } else if (isRightDragging) {
    const dx = e.clientX - lastDragX;
    const dy = e.clientY - lastDragY;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    camYaw -= dx * 0.0046;
    camPitch = Math.max(-1.05, Math.min(0.95, camPitch - dy * 0.0038));
  }
});

window.addEventListener("keydown", (e) => {
  if (!joined) return;
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;

  const k = e.key.toLowerCase();
  if (k === "escape") {
    if (openModal) closeAllModals();
    return;
  }
  if (k === "i" && !e.repeat) {
    if (openModal === "inventory") closeAllModals();
    else { openModalByName("inventory"); renderInventoryModal(); }
    return;
  }
  if (k === "c" && !e.repeat) {
    if (openModal === "craft") closeAllModals();
    else { openModalByName("craft"); renderCraftModal(); }
    return;
  }
  if (k === "u" && !e.repeat) {
    if (openModal === "wardrobe") closeAllModals();
    else openWardrobeModal();
    return;
  }
  if (openModal) return;

  if (k === "e" && !e.repeat) {
    if (currentInteract) currentInteract.actionFn();
    return;
  }
  if (k === "v" && !e.repeat) {
    firstPerson = !firstPerson;
    addToast(firstPerson ? "First-Person Camera" : "Third-Person Camera", "#d4af6a");
    return;
  }
  if (k === "w" || k === "arrowup") keys.w = true;
  else if (k === "s" || k === "arrowdown") keys.s = true;
  else if (k === "a" || k === "arrowleft") keys.a = true;
  else if (k === "d" || k === "arrowright") keys.d = true;
  else if (k === "shift") keys.shift = true;
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") keys.w = false;
  else if (k === "s" || k === "arrowdown") keys.s = false;
  else if (k === "a" || k === "arrowleft") keys.a = false;
  else if (k === "d" || k === "arrowright") keys.d = false;
  else if (k === "shift") keys.shift = false;
});

// Send authoritative WASD movement input at 20 Hz (zero-lag)
setInterval(() => {
  if (!joined) return;
  if (openModal) {
    net.send({ type: "move_input", mx: 0, mz: 0, sprint: false, yaw: Math.round(camYaw * 100) / 100 });
    return;
  }

  const fwd = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
  const right = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);

  // Forward = (sin(yaw), cos(yaw)), Right = (-cos(yaw), sin(yaw))
  let mx = Math.sin(camYaw) * fwd - Math.cos(camYaw) * right;
  let mz = Math.cos(camYaw) * fwd + Math.sin(camYaw) * right;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) { mx /= mag; mz /= mag; }

  net.send({
    type: "move_input",
    mx: Math.round(mx * 100) / 100,
    mz: Math.round(mz * 100) / 100,
    sprint: Boolean(keys.shift),
    yaw: Math.round(camYaw * 100) / 100
  });
}, 50);

// ==================== MAIN RENDER LOOP & SURFACE FOOTSTEPS ====================
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (!joined) return;

  world.setCameraControl(camYaw, camPitch, firstPerson);
  world.render(nowMs, dt, myId);
  if (openModal === "wardrobe") {
    wardPreviewYaw += dt * 0.75;
    world.renderWardrobePreview(
      $("wardrobeCanvas"),
      draftAppearance,
      wardShowArmor ? (myState?.equip || {}) : {},
      wardPreviewYaw
    );
  }

  // Surface-aware procedural footsteps
  const moving = !openModal && (keys.w || keys.a || keys.s || keys.d);
  if (moving && myState) {
    stepAccum += dt * (keys.shift ? 1.55 : 1.0);
    if (stepAccum >= 0.42) {
      stepAccum = 0;
      if (myState.instanceId !== "world") {
        const isCavern = myState.instanceDef?.kind === "mine" || myState.instanceDef?.kind === "cave";
        SFX.play(isCavern ? "step_road" : "step_wood", 0.75);
      } else {
        const pos = world.getMySmoothPos();
        const t = sampleWorldTerrain(pos.x, pos.z);
        const sfxKey = t.isWater ? "step_water"
          : t.onRoad || t.isRock ? "step_road"
          : t.snowFactor > 0.5 ? "step_snow"
          : "step_grass";
        SFX.play(sfxKey, 0.75);
      }
    }
  } else {
    stepAccum = 0.28;
  }

  if (nowMs - lastMinimapMs >= 110) {
    lastMinimapMs = nowMs;
    drawMinimap();
  }
}

requestAnimationFrame(animate);
