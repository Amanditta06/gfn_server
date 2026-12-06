// =========================================================================
// ac/gameServer.js — ACROSS LANDS Persistent Open-World RPG Server (ESM)
// Isolated Routes (/ac, /ac/ws) • PostgreSQL • 24-Min Day/Night Cycle
// Seamless World + Instanced Interiors • Living Villagers & Professions
// Affinity/Trust/Party/Romance/Outfits • Stealing • Off-Road Building
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  AC_CONFIG,
  ITEMS,
  RECIPES,
  WORLD_LOCATIONS,
  NPC_BLUEPRINTS,
  WATER_FEATURES,
  sampleWorldTerrain,
  isPointOnRoad,
  computePlayerLoadoutStats
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "AC_DATA_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const BROADCAST_EVERY_TICKS = 2; // 10 Hz world state broadcast (smooth + zero lag)

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js"
]);

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|ACROSSLANDS_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Players start with NOTHING (Skyrim-style fresh start — gather, steal, or craft!)
function createFreshProfile() {
  return {
    gold: 0,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    warmth: 100,
    bounty: 0,
    x: -48,
    y: 2.5,
    z: 68,
    yaw: 0,
    instanceId: "world",
    inventory: {},
    equip: { weapon: null, body: null, head: null, legs: null },
    npcRel: {} // { [npcId]: { affinity, trust, relationship, questCount } }
  };
}

// ==================== DETERMINISTIC OPEN-WORLD RESOURCE & WILDLIFE SPAWNERS ====================
function buildInitialTrees() {
  const trees = [];
  let seq = 1;
  const spots = [];

  // Deterministic scattered forest groves (North snowy pines + South lush oaks)
  for (let gx = -680; gx <= 680; gx += 68) {
    for (let gz = -680; gz <= 680; gz += 68) {
      const h1 = Math.sin(gx * 0.13 + gz * 0.29) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(gx * 0.37 - gz * 0.17) * 29143.112;
      const r2 = h2 - Math.floor(h2);
      const x = Math.round(gx + (r1 - 0.5) * 46);
      const z = Math.round(gz + (r2 - 0.5) * 46);

      if (isPointOnRoad(x, z, 11)) continue;
      // Keep village plazas & building pads clear
      if (Math.hypot(x + 35, z + 490) < 92) continue;
      if (Math.hypot(x - 20, z - 490) < 98) continue;
      if (WORLD_LOCATIONS.some((loc) => Math.hypot(loc.x - x, loc.z - z) < 28)) continue;

      const t = sampleWorldTerrain(x, z);
      if (t.isWater || t.isRock || t.y > 24) continue;
      spots.push({ x, z, y: t.y, kind: t.snowFactor > 0.45 ? "pine" : "oak" });
    }
  }

  for (const sp of spots.slice(0, 145)) {
    trees.push({
      id: `tree_${seq++}`,
      kind: sp.kind,
      x: sp.x,
      y: Math.round(sp.y * 10) / 10,
      z: sp.z,
      hp: 40,
      maxHp: 40,
      regrowAt: 0
    });
  }
  return trees;
}

function buildInitialCrops() {
  const crops = [];
  let seq = 1;
  // Oakvale South Wheat Fields
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      const x = -84 + col * 9;
      const z = 502 + row * 9;
      const t = sampleWorldTerrain(x, z);
      crops.push({
        id: `crop_${seq++}`,
        kind: "wheat",
        x, y: Math.round(t.y * 10) / 10, z,
        ready: true,
        regrowAt: 0
      });
    }
  }
  return crops;
}

function buildInitialWorldOres() {
  const ores = [];
  const rawSpots = [
    { kind: "iron", x: -310, z: -405 }, { kind: "iron", x: -380, z: -460 },
    { kind: "silver", x: -415, z: -420 }, { kind: "stone", x: 118, z: 465 },
    { kind: "stone", x: 132, z: 482 }, { kind: "stone", x: 105, z: 452 },
    { kind: "iron", x: 280, z: -360 }, { kind: "silver", x: 245, z: -410 },
    { kind: "stone", x: -135, z: 75 }, { kind: "iron", x: -245, z: -185 },
    { kind: "stone", x: 355, z: 390 }, { kind: "iron", x: 395, z: 445 }
  ];
  rawSpots.forEach((s, i) => {
    const t = sampleWorldTerrain(s.x, s.z);
    ores.push({
      id: `ore_w_${i + 1}`,
      instanceId: "world",
      kind: s.kind,
      x: s.x,
      y: Math.round(t.y * 10) / 10,
      z: s.z,
      hp: 45,
      maxHp: 45,
      regrowAt: 0
    });
  });

  // Add interior ore veins for Instanced Mines & Caves
  for (const loc of WORLD_LOCATIONS) {
    for (const node of (loc.interior?.oreNodes || [])) {
      ores.push({
        id: node.id,
        instanceId: loc.id,
        kind: node.kind,
        x: node.x,
        y: 0,
        z: node.z,
        hp: 45,
        maxHp: 45,
        regrowAt: 0
      });
    }
  }
  return ores;
}

function buildInitialAnimalsAndWildlife() {
  const list = [];
  let seq = 1;

  // Oakvale Farm Cows & Chickens (yield milk & eggs!)
  const farmSpots = [
    { kind: "cow", x: -28, z: 530 }, { kind: "cow", x: -12, z: 540 }, { kind: "cow", x: -22, z: 552 },
    { kind: "chicken", x: -4, z: 526 }, { kind: "chicken", x: 4, z: 532 },
    { kind: "chicken", x: -8, z: 546 }, { kind: "chicken", x: 6, z: 544 }
  ];
  for (const f of farmSpots) {
    const t = sampleWorldTerrain(f.x, f.z);
    list.push({
      id: `ani_${seq++}`,
      kind: f.kind,
      hostile: false,
      farm: true,
      homeX: f.x, homeZ: f.z,
      x: f.x, y: t.y, z: f.z, yaw: Math.random() * Math.PI * 2,
      hp: f.kind === "cow" ? 65 : 22,
      maxHp: f.kind === "cow" ? 65 : 22,
      alive: true,
      respawnAt: 0,
      harvestReadyAt: 0,
      aiNextAt: 0, goalX: f.x, goalZ: f.z
    });
  }

  // Wild Deer (South/Mid) + Northern Snow Wolves + Crossroads Bandits
  const wildSpots = [
    { kind: "deer", hostile: false, x: -165, z: 225 },
    { kind: "deer", hostile: false, x: 145, z: 265 },
    { kind: "deer", hostile: false, x: -210, z: 360 },
    { kind: "deer", hostile: false, x: 85, z: -185 },
    { kind: "wolf", hostile: true,  x: 110, z: -310 },
    { kind: "wolf", hostile: true,  x: -185, z: -355 },
    { kind: "wolf", hostile: true,  x: 95, z: -560 },
    { kind: "wolf", hostile: true,  x: -245, z: -510 },
    { kind: "bandit", hostile: true, x: -118, z: 55 },
    { kind: "bandit", hostile: true, x: 265, z: 110 }
  ];
  for (const w of wildSpots) {
    const t = sampleWorldTerrain(w.x, w.z);
    const maxHp = w.kind === "bandit" ? 95 : w.kind === "wolf" ? 65 : 48;
    list.push({
      id: `ani_${seq++}`,
      kind: w.kind,
      hostile: w.hostile,
      farm: false,
      homeX: w.x, homeZ: w.z,
      x: w.x, y: t.y, z: w.z, yaw: Math.random() * Math.PI * 2,
      hp: maxHp, maxHp,
      alive: true,
      respawnAt: 0,
      nextAttackAt: 0,
      aiNextAt: 0, goalX: w.x, goalZ: w.z
    });
  }
  return list;
}

function createInitialNpcs() {
  const map = new Map();
  for (const bp of NPC_BLUEPRINTS) {
    const t = sampleWorldTerrain(bp.workX, bp.workZ);
    const outfit = Object.assign({ weapon: null, body: null, head: null, legs: null }, bp.defaultOutfit || {});
    map.set(bp.id, {
      id: bp.id,
      name: bp.name,
      profession: bp.profession,
      profLabel: bp.profLabel,
      skin: bp.skin,
      hair: bp.hair,
      homeId: bp.homeId,
      workX: bp.workX,
      workZ: bp.workZ,
      shopStock: bp.shopStock.slice(),
      questItem: bp.questItem,
      questCount: bp.questCount,
      questText: bp.questText,
      // Live runtime position & instance
      instanceId: "world",
      x: bp.workX,
      y: t.y,
      z: bp.workZ,
      yaw: 0,
      activity: "Working",
      // Party / Follower & Editable Outfit + Inventory
      recruitedBy: null, // sessionId or null
      outfit,
      inventory: {}, // Items transferred by player or gathered by NPC
      nextWorkTickAt: 0,
      nextAttackAt: 0
    });
  }
  return map;
}

function createPlayerHouseInteriorDef(build) {
  return {
    id: build.interiorId,
    name: `${build.ownerName}'s 2-Story House`,
    village: "Player Homestead",
    kind: "house",
    floors: 2,
    x: build.x,
    z: build.z,
    rotY: build.rotY || 0,
    w: 14,
    d: 12,
    ownership: "player_built",
    owner: build.owner,
    interior: {
      theme: "meadow_oak",
      floors: 2,
      w: 18,
      d: 15,
      rooms: ["Main Living Hall", "Second Floor Quarters"],
      stations: ["campfire", "carpentry"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -6.2 },
        { kind: "stairs", x: 6.2, y: 0, z: 3.0 },
        { kind: "bed", x: -5.2, y: 4.2, z: -4.2 }
      ],
      chestLoot: {}
    }
  };
}

export function attachAcrossLands(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();

  // Persistent World State
  let worldTimeSec = 480; // Starts at 08:00 AM (0..1440s)
  const propertyState = new Map(); // locId -> { owner, ownerName, mode: "owned"|"rented", rentUntil, chest: {...} }
  const chestState = new Map();    // locId -> { [itemId]: qty }
  const playerBuilds = [];         // { id, owner, ownerName, kind, name, x, y, z, rotY, instanceId, interiorId, chest }

  // Live Open-World Entities
  const trees = buildInitialTrees();
  const crops = buildInitialCrops();
  const ores = buildInitialWorldOres();
  const animals = buildInitialAnimalsAndWildlife();
  const npcs = createInitialNpcs();

  // Initialize default interior chests
  for (const loc of WORLD_LOCATIONS) {
    chestState.set(loc.id, Object.assign({}, loc.interior?.chestLoot || {}));
  }

  let nextSessionId = 1;
  let nextBuildSeq = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let tickCount = 0;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function broadcastInstance(instanceId, obj) {
    const raw = JSON.stringify(obj);
    for (const s of sessions.values()) {
      if (s.acc.profile.instanceId === instanceId && s.ws && s.ws.readyState === 1) {
        s.ws.send(raw);
      }
    }
  }

  function broadcastAll(obj) {
    const raw = JSON.stringify(obj);
    for (const s of sessions.values()) {
      if (s.ws && s.ws.readyState === 1) s.ws.send(raw);
    }
  }

  // ==================== LOCATION & INTERIOR LOOKUP (STATIC + PLAYER HOUSES) ====================
  function getLocationDef(locId) {
    const base = WORLD_LOCATIONS.find((l) => l.id === locId);
    if (base) return base;
    const pb = playerBuilds.find((b) => b.interiorId === locId);
    if (pb) return createPlayerHouseInteriorDef(pb);
    return null;
  }

  function getInteriorDoorPos(locDef) {
    const d = locDef?.interior?.d || 15;
    return { x: 0, y: 0, z: d * 0.5 - 1.4 };
  }

  function getExteriorDoorPos(locDef) {
    const rot = locDef.rotY || 0;
    const off = (locDef.d || 12) * 0.5 + 3.0;
    const dx = Math.sin(rot) * off;
    const dz = Math.cos(rot) * off;
    const x = locDef.x + dx;
    const z = locDef.z + dz;
    const t = sampleWorldTerrain(x, z);
    return { x, y: t.y, z };
  }

  function getPlayerOwnedOrRentedHouses(nameLower) {
    const list = [];
    for (const [locId, prop] of propertyState.entries()) {
      if (prop.owner === nameLower) {
        const def = getLocationDef(locId);
        if (def) list.push({ id: locId, name: def.name });
      }
    }
    for (const pb of playerBuilds) {
      if (pb.owner === nameLower && pb.interiorId) {
        list.push({ id: pb.interiorId, name: pb.name || `${pb.ownerName}'s House` });
      }
    }
    return list;
  }

  function getPlayerNpcRel(prof, npcId) {
    if (!prof.npcRel) prof.npcRel = {};
    if (!prof.npcRel[npcId]) {
      prof.npcRel[npcId] = { affinity: 0, trust: 0, relationship: "stranger", questCount: 0 };
    }
    return prof.npcRel[npcId];
  }

  function addItem(bag, itemId, qty = 1) {
    if (!ITEMS[itemId] || qty <= 0) return false;
    bag[itemId] = (bag[itemId] || 0) + qty;
    return true;
  }

  function removeItem(bag, itemId, qty = 1) {
    if (!bag || (bag[itemId] || 0) < qty || qty <= 0) return false;
    bag[itemId] -= qty;
    if (bag[itemId] <= 0) delete bag[itemId];
    return true;
  }

  function getAllStationsNear(prof) {
    const found = new Set(["hand"]);
    if (prof.instanceId !== "world") {
      const loc = getLocationDef(prof.instanceId);
      for (const st of (loc?.interior?.stations || [])) found.add(st);
    } else {
      // Outdoor village forge/tailor/carpentry work areas
      if (Math.hypot(prof.x + 66, prof.z + 464) < 16) found.add("forge");
      if (Math.hypot(prof.x + 54, prof.z + 482) < 16) found.add("tailor");
      if (Math.hypot(prof.x - 84, prof.z - 512) < 16) found.add("carpentry");
    }
    for (const pb of playerBuilds) {
      if (pb.instanceId === prof.instanceId && pb.kind === "campfire") {
        if (Math.hypot(pb.x - prof.x, pb.z - prof.z) < 9.5) found.add("campfire");
      }
    }
    return Array.from(found);
  }

  function isPlayerNearWarmth(prof) {
    if (prof.instanceId !== "world") {
      const loc = getLocationDef(prof.instanceId);
      if (loc && loc.kind !== "mine" && loc.kind !== "cave") return true;
    }
    for (const pb of playerBuilds) {
      if (pb.instanceId !== prof.instanceId) continue;
      if ((pb.kind === "campfire" || pb.kind === "tent" || pb.kind === "cabin") && Math.hypot(pb.x - prof.x, pb.z - prof.z) < 11.0) {
        return true;
      }
    }
    return false;
  }

  // ==================== POSTGRESQL PERSISTENCE ====================
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const payload = {
        version: 1,
        worldTimeSec,
        accounts: Array.from(accounts.values()),
        properties: Array.from(propertyState.entries()),
        chests: Array.from(chestState.entries()),
        playerBuilds,
        npcStates: Array.from(npcs.values()).map((n) => ({
          id: n.id,
          homeId: n.homeId,
          outfit: n.outfit,
          inventory: n.inventory
        }))
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[ACROSS LANDS] DB save error:", e.message);
    } finally {
      saveInFlight = false;
    }
  }

  async function loadAllFromDb() {
    if (!db) return;
    try {
      const res = await db.query("SELECT value FROM kvstore WHERE id = $1", [DB_KEY]);
      if (res.rowCount === 0) return;
      const parsed = JSON.parse(res.rows[0].value);
      if (typeof parsed.worldTimeSec === "number") worldTimeSec = parsed.worldTimeSec % AC_CONFIG.dayDurationSec;

      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const fresh = createFreshProfile();
        const pr = Object.assign(fresh, a.profile || {});
        pr.inventory = pr.inventory || {};
        pr.equip = Object.assign({ weapon: null, body: null, head: null, legs: null }, pr.equip || {});
        pr.npcRel = pr.npcRel || {};
        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          profile: pr
        });
      }

      propertyState.clear();
      for (const [k, v] of (parsed.properties || [])) propertyState.set(k, v);

      for (const [k, v] of (parsed.chests || [])) chestState.set(k, v || {});

      playerBuilds.length = 0;
      for (const pb of (parsed.playerBuilds || [])) {
        playerBuilds.push(pb);
        const num = parseInt(String(pb.id || "").replace(/\D/g, ""), 10);
        if (Number.isFinite(num) && num >= nextBuildSeq) nextBuildSeq = num + 1;
      }

      for (const ns of (parsed.npcStates || [])) {
        const npc = npcs.get(ns.id);
        if (!npc) continue;
        if (ns.homeId && getLocationDef(ns.homeId)) npc.homeId = ns.homeId;
        if (ns.outfit) npc.outfit = Object.assign({ weapon: null, body: null, head: null, legs: null }, ns.outfit);
        if (ns.inventory) npc.inventory = ns.inventory;
      }

      console.log(`[ACROSS LANDS] Loaded ${accounts.size} adventurers, ${playerBuilds.length} builds.`);
    } catch (e) {
      console.error("[ACROSS LANDS] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 3400);

  // ==================== ISOLATED HTTP ROUTES (/ac) ====================
  app.get("/ac", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ac/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ac/health", (req, res) => {
    res.json({
      status: "ok",
      game: "ACROSS LANDS",
      online: sessions.size,
      hour: Math.floor((worldTimeSec / 60) % 24),
      builds: playerBuilds.length
    });
  });
  app.get("/ac/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  // ==================== SAFE MULTI-PATH WEBSOCKET UPGRADE (/ac/ws) ====================
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/ac/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  function sendPlayerSync(s) {
    const prof = s.acc.profile;
    const stats = computePlayerLoadoutStats(prof.equip, prof.inventory);
    const activeLoc = prof.instanceId !== "world" ? getLocationDef(prof.instanceId) : null;
    sendJson(s.ws, {
      type: "player_sync",
      id: s.id,
      name: s.acc.name,
      gold: prof.gold,
      hp: Math.round(prof.hp),
      maxHp: prof.maxHp,
      stamina: Math.round(prof.stamina),
      warmth: Math.round(prof.warmth),
      bounty: prof.bounty || 0,
      instanceId: prof.instanceId,
      instanceDef: activeLoc,
      inventory: prof.inventory,
      equip: prof.equip,
      stats,
      stations: getAllStationsNear(prof),
      ownedHouses: getPlayerOwnedOrRentedHouses(s.acc.nameLower)
    });
  }
  // ==================== TEMPERATURE, COMBAT & SURVIVAL HELPERS ====================
  function getGameHour() {
    return (worldTimeSec / 60) % 24;
  }

  function isNightHour(h) {
    return h < 6.5 || h >= 19.5;
  }

  function sendWorldInit(s) {
    const propsOut = {};
    for (const [k, v] of propertyState.entries()) {
      propsOut[k] = { owner: v.owner, ownerName: v.ownerName, mode: v.mode };
    }
    sendJson(s.ws, {
      type: "world_init",
      trees: trees.map((t) => ({ id: t.id, kind: t.kind, x: t.x, y: t.y, z: t.z })),
      properties: propsOut
    });
  }

  function respawnPlayerAtCrossroads(s, reason) {
    const prof = s.acc.profile;
    prof.hp = Math.round(prof.maxHp * 0.65);
    prof.stamina = 100;
    prof.warmth = 85;
    prof.instanceId = "world";
    prof.x = -48;
    prof.z = 68;
    prof.y = sampleWorldTerrain(prof.x, prof.z).y;
    const lostGold = Math.floor((prof.gold || 0) * 0.10);
    if (lostGold > 0) prof.gold -= lostGold;
    markDirty();
    sendJson(s.ws, {
      type: "toast",
      text: `${reason} You awoke at the Crossroads${lostGold > 0 ? ` (-${lostGold}g)` : ""}.`,
      color: "#fb7185"
    });
    sendPlayerSync(s);
  }

  function damagePlayer(s, rawDmg, sourceName, now) {
    if (!s || !s.acc) return;
    const prof = s.acc.profile;
    const stats = computePlayerLoadoutStats(prof.equip, prof.inventory);
    const mitigation = Math.min(0.68, (stats.armor || 0) / ((stats.armor || 0) + 55));
    const dmg = Math.max(2, Math.round(rawDmg * (1 - mitigation)));
    prof.hp = Math.max(0, prof.hp - dmg);
    sendJson(s.ws, { type: "damage_taken", dmg, source: sourceName });
    if (prof.hp <= 0) {
      respawnPlayerAtCrossroads(s, `Slain by ${sourceName}!`);
    } else if (now - (s.lastSyncAt || 0) > 400) {
      s.lastSyncAt = now;
      sendPlayerSync(s);
    }
  }

  function killAnimalAndReward(ani, attackerSession, now) {
    ani.alive = false;
    ani.hp = 0;
    ani.respawnAt = now + 65000;
    broadcastInstance("world", { type: "fx", kind: "blood", x: Math.round(ani.x * 10) / 10, y: Math.round((ani.y + 1) * 10) / 10, z: Math.round(ani.z * 10) / 10 });

    if (!attackerSession) return;
    const prof = attackerSession.acc.profile;

    if (ani.kind === "deer") {
      addItem(prof.inventory, "raw_meat", 2);
      addItem(prof.inventory, "animal_pelt", 1);
      sendJson(attackerSession.ws, { type: "toast", text: "Hunted Deer: +2 Raw Venison, +1 Animal Pelt", color: "#4ade80" });
    } else if (ani.kind === "wolf") {
      addItem(prof.inventory, "animal_pelt", 2);
      addItem(prof.inventory, "raw_meat", 1);
      prof.gold += 14;
      sendJson(attackerSession.ws, { type: "toast", text: "Defeated Snow Wolf: +2 Pelts, +1 Meat, +14g", color: "#4ade80" });
    } else if (ani.kind === "bandit") {
      prof.gold += 45;
      addItem(prof.inventory, "health_potion", 1);
      if (Math.random() < 0.45) addItem(prof.inventory, "iron_ingot", 1);
      sendJson(attackerSession.ws, { type: "toast", text: "Defeated Bandit: +45g, +1 Healing Draught!", color: "#facc15" });
    } else if (ani.kind === "cow" || ani.kind === "chicken") {
      addItem(prof.inventory, "raw_meat", ani.kind === "cow" ? 3 : 1);
      if (ani.kind === "cow") addItem(prof.inventory, "animal_pelt", 1);
      prof.bounty = (prof.bounty || 0) + 25;
      sendJson(attackerSession.ws, { type: "toast", text: "Slaughtered village livestock! (+25g Bounty)", color: "#fb7185" });
    }
    markDirty();
    sendPlayerSync(attackerSession);
  }

  function moveEntityToward(ent, gx, gz, speed, dt, isWorld = true) {
    const dx = gx - ent.x;
    const dz = gz - ent.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25) return true;
    const step = Math.min(dist, speed * dt);
    ent.x += (dx / dist) * step;
    ent.z += (dz / dist) * step;
    ent.yaw = Math.atan2(dx, dz);
    if (isWorld) {
      ent.y = sampleWorldTerrain(ent.x, ent.z).y;
    }
    return dist <= step + 0.35;
  }

  // ==================== PLAYER AUTHORITATIVE MOVEMENT, STAIRS & COLD ====================
  function stepPlayers(dt, now, gameHour) {
    const isNight = isNightHour(gameHour);
    const lim = AC_CONFIG.arenaHalfSize - 18;

    for (const s of sessions.values()) {
      const prof = s.acc.profile;
      const inp = s.input || { mx: 0, mz: 0, sprint: false, yaw: prof.yaw };
      const stats = computePlayerLoadoutStats(prof.equip, prof.inventory);

      if (Number.isFinite(inp.yaw)) prof.yaw = wrapAngle(inp.yaw);

      let mx = Number.isFinite(inp.mx) ? clamp(inp.mx, -1, 1) : 0;
      let mz = Number.isFinite(inp.mz) ? clamp(inp.mz, -1, 1) : 0;
      const mag = Math.hypot(mx, mz);
      if (mag > 1) { mx /= mag; mz /= mag; }

      const wantsSprint = Boolean(inp.sprint) && mag > 0.15 && !stats.overencumbered && prof.stamina > 6;
      const baseSpeed = stats.overencumbered ? 3.5 : wantsSprint ? 11.2 : 7.0;

      if (wantsSprint) {
        prof.stamina = Math.max(0, prof.stamina - 22 * dt);
      } else {
        prof.stamina = Math.min(100, prof.stamina + (mag > 0.1 ? 10 : 18) * dt);
      }

      if (prof.instanceId === "world") {
        const curT = sampleWorldTerrain(prof.x, prof.z);
        const speedMult = curT.isWater ? 0.66 : curT.onRoad ? 1.08 : 1.0;
        const nx = clamp(prof.x + mx * baseSpeed * speedMult * dt, -lim, lim);
        const nz = clamp(prof.z + mz * baseSpeed * speedMult * dt, -lim, lim);
        const nextT = sampleWorldTerrain(nx, nz);

        // Prevent climbing vertical cliff walls (slope anti-cheat)
        const slope = Math.abs(nextT.y - curT.y) / Math.max(0.15, Math.hypot(nx - prof.x, nz - prof.z));
        if (slope < 2.25 && nextT.y < 52) {
          prof.x = nx;
          prof.z = nz;
          prof.y = nextT.isWater ? Math.max(nextT.y, nextT.waterY - 0.55) : nextT.y;
        }
      } else {
        // Instanced interior movement (matching 1-floor or 2-floor building layout!)
        const loc = getLocationDef(prof.instanceId);
        const hw = ((loc?.interior?.w || 18) * 0.5) - 0.9;
        const hd = ((loc?.interior?.d || 15) * 0.5) - 0.9;

        prof.x = clamp(prof.x + mx * baseSpeed * 0.85 * dt, -hw, hw);
        prof.z = clamp(prof.z + mz * baseSpeed * 0.85 * dt, -hd, hd);

        if (loc?.interior?.floors >= 2) {
          const stairs = (loc.interior.furniture || []).find((f) => f.kind === "stairs");
          if (stairs) {
            const onStairsX = Math.abs(prof.x - stairs.x) <= 2.3;
            const onStairsZ = prof.z >= stairs.z - 2.6 && prof.z <= stairs.z + 2.6;
            if (onStairsX && onStairsZ) {
              const frac = clamp((stairs.z + 2.6 - prof.z) / 5.2, 0, 1);
              prof.y = Math.round(frac * 4.2 * 100) / 100;
            } else if (prof.y >= 2.1) {
              // Upper second-floor loft covers z <= stairs.z - 1.4
              if (prof.z > stairs.z - 1.2) prof.y = 0;
              else prof.y = 4.2;
            } else {
              prof.y = 0;
            }
          } else {
            prof.y = 0;
          }
        } else {
          prof.y = 0;
        }
      }

      // Passive gentle HP regen when warm & rested
      if (prof.warmth > 55 && prof.hp < prof.maxHp) {
        prof.hp = Math.min(prof.maxHp, prof.hp + 0.65 * dt);
      }

      // Temperature / Cold Exposure System (Cold at night + Constant cold in Northern snow!)
      const nearWarmth = isPlayerNearWarmth(prof);
      if (nearWarmth) {
        prof.warmth = Math.min(100, prof.warmth + 15.0 * dt);
      } else if (prof.instanceId === "world") {
        const inNorthSnow = prof.z < AC_CONFIG.coldThresholdNorthZ;
        let chillRate = 0;
        if (inNorthSnow) chillRate += 3.2;
        if (isNight) chillRate += 2.3;
        if (sampleWorldTerrain(prof.x, prof.z).isWater) chillRate += 3.5;

        if (chillRate > 0) {
          const coldProtect = Math.min(0.88, (stats.coldRes || 0) / 100);
          prof.warmth = Math.max(0, prof.warmth - chillRate * (1 - coldProtect) * dt);
        } else {
          // Sunny southern daytime gently warms you back up
          prof.warmth = Math.min(100, prof.warmth + 4.5 * dt);
        }
      } else {
        // Cold damp mines/caves chill slightly unless geared
        const coldProtect = Math.min(0.88, (stats.coldRes || 0) / 100);
        prof.warmth = Math.max(0, prof.warmth - 1.1 * (1 - coldProtect) * dt);
      }

      // Hypothermia damage when warmth hits 0
      if (prof.warmth <= 0.5 && now >= (s.nextFreezeAt || 0)) {
        s.nextFreezeAt = now + AC_CONFIG.freezeTickSec * 1000;
        prof.hp = Math.max(0, prof.hp - 6);
        sendJson(s.ws, {
          type: "toast",
          text: "Freezing! Wear fur clothes, light a campfire, or enter a warm shelter!",
          color: "#38bdf8"
        });
        if (prof.hp <= 0) {
          respawnPlayerAtCrossroads(s, "Succumbed to the bitter cold!");
        }
      }
    }
  }

  // ==================== LIVING VILLAGERS (DAILY WORK ROUTINES & PARTY FOLLOWERS) ====================
  function stepNpcs(dt, now, gameHour) {
    const isNight = isNightHour(gameHour);

    for (const npc of npcs.values()) {
      // 1. RECRUITED PARTY FOLLOWER MODE
      if (npc.recruitedBy) {
        const leader = sessions.get(npc.recruitedBy);
        if (!leader) {
          // Leader logged out -> return home peacefully
          npc.recruitedBy = null;
          npc.activity = "Returning home";
          continue;
        }
        const lp = leader.acc.profile;
        if (npc.instanceId !== lp.instanceId) {
          npc.instanceId = lp.instanceId;
          npc.x = lp.x - 1.8;
          npc.y = lp.y;
          npc.z = lp.z - 1.8;
        }

        // Defend leader against nearby hostile wolves/bandits in open world
        let threat = null;
        if (npc.instanceId === "world") {
          let bestD = 15;
          for (const ani of animals) {
            if (!ani.alive || !ani.hostile) continue;
            const d = Math.hypot(ani.x - lp.x, ani.z - lp.z);
            if (d < bestD) { bestD = d; threat = ani; }
          }
        }

        if (threat) {
          npc.activity = `Fighting ${threat.kind}`;
          const d = Math.hypot(threat.x - npc.x, threat.z - npc.z);
          if (d > 2.8) {
            moveEntityToward(npc, threat.x, threat.z, 6.8, dt, true);
          } else if (now >= (npc.nextAttackAt || 0)) {
            npc.nextAttackAt = now + 1100;
            const wDef = npc.outfit?.weapon ? ITEMS[npc.outfit.weapon] : null;
            const dmg = wDef ? wDef.damage : 12;
            threat.hp -= dmg;
            broadcastInstance("world", { type: "fx", kind: "slash", x: Math.round(threat.x), y: Math.round(threat.y + 1), z: Math.round(threat.z) });
            if (threat.hp <= 0) killAnimalAndReward(threat, leader, now);
          }
        } else {
          npc.activity = `Following ${leader.acc.name}`;
          const fx = lp.x - Math.sin(lp.yaw) * 3.0;
          const fz = lp.z - Math.cos(lp.yaw) * 3.0;
          const dist = Math.hypot(fx - npc.x, fz - npc.z);
          if (dist > 2.4) {
            moveEntityToward(npc, fx, fz, dist > 12 ? 10.5 : 6.6, dt, npc.instanceId === "world");
            if (npc.instanceId !== "world") npc.y = lp.y;
          }
        }
        continue;
      }

      // 2. AUTONOMOUS VILLAGER DAY/NIGHT ROUTINE
      const homeLoc = getLocationDef(npc.homeId) || WORLD_LOCATIONS[0];
      const extDoor = getExteriorDoorPos(homeLoc);

      if (isNight) {
        if (npc.instanceId !== homeLoc.id) {
          npc.activity = "Heading home for night";
          const arrived = moveEntityToward(npc, extDoor.x, extDoor.z, 4.6, dt, true);
          if (arrived) {
            const intDoor = getInteriorDoorPos(homeLoc);
            npc.instanceId = homeLoc.id;
            npc.x = intDoor.x;
            npc.y = 0;
            npc.z = intDoor.z - 1.5;
          }
        } else {
          npc.activity = "Resting indoors";
          const bed = (homeLoc.interior?.furniture || []).find((f) => f.kind === "bed" && f.y === 0)
            || (homeLoc.interior?.furniture || []).find((f) => f.kind === "hearth")
            || { x: -3, z: -2 };
          moveEntityToward(npc, bed.x, bed.z + 1.5, 2.8, dt, false);
          npc.y = 0;
        }
        continue;
      }

      // DAYTIME: Exit house and perform real profession tasks!
      if (npc.instanceId !== "world") {
        npc.instanceId = "world";
        npc.x = extDoor.x;
        npc.y = extDoor.y;
        npc.z = extDoor.z;
      }

      if (npc.profession === "farmer") {
        const readyCrop = crops.find((c) => c.ready);
        if (readyCrop) {
          npc.activity = "Harvesting wheat";
          if (moveEntityToward(npc, readyCrop.x, readyCrop.z, 3.8, dt, true) && now >= (npc.nextWorkTickAt || 0)) {
            npc.nextWorkTickAt = now + 4500;
            readyCrop.ready = false;
            readyCrop.regrowAt = now + 48000;
            addItem(npc.inventory, "wheat_bundle", 1);
          }
        } else {
          npc.activity = "Tending fields";
          moveEntityToward(npc, npc.workX, npc.workZ, 3.2, dt, true);
        }
      } else if (npc.profession === "rancher") {
        const farmAni = animals.find((a) => a.farm && a.alive && now >= (a.harvestReadyAt || 0));
        if (farmAni) {
          npc.activity = farmAni.kind === "cow" ? "Milking cows" : "Gathering eggs";
          if (moveEntityToward(npc, farmAni.x, farmAni.z, 3.6, dt, true) && now >= (npc.nextWorkTickAt || 0)) {
            npc.nextWorkTickAt = now + 5000;
            farmAni.harvestReadyAt = now + 40000;
            addItem(npc.inventory, farmAni.kind === "cow" ? "milk_jug" : "fresh_egg", 1);
          }
        } else {
          npc.activity = "Watching livestock";
          moveEntityToward(npc, npc.workX, npc.workZ, 3.0, dt, true);
        }
      } else if (npc.profession === "lumberjack") {
        let nearTree = null, bestD = 110;
        for (const tr of trees) {
          if (tr.hp <= 0) continue;
          const d = Math.hypot(tr.x - npc.workX, tr.z - npc.workZ);
          if (d < bestD) { bestD = d; nearTree = tr; }
        }
        if (nearTree) {
          npc.activity = "Chopping timber";
          if (moveEntityToward(npc, nearTree.x + 1.8, nearTree.z + 1.8, 3.8, dt, true) && now >= (npc.nextWorkTickAt || 0)) {
            npc.nextWorkTickAt = now + 4200;
            nearTree.hp -= 20;
            if (nearTree.hp <= 0) {
              nearTree.hp = 0;
              nearTree.regrowAt = now + 55000; // Replants & regrows automatically!
              addItem(npc.inventory, "wood_log", 2);
            }
          }
        } else {
          npc.activity = "Planting saplings";
          moveEntityToward(npc, npc.workX, npc.workZ, 3.2, dt, true);
        }
      } else if (npc.profession === "stonemason") {
        const nearStone = ores.find((o) => o.instanceId === "world" && o.kind === "stone" && o.hp > 0);
        if (nearStone) {
          npc.activity = "Quarrying stone";
          if (moveEntityToward(npc, nearStone.x + 1.6, nearStone.z + 1.6, 3.6, dt, true) && now >= (npc.nextWorkTickAt || 0)) {
            npc.nextWorkTickAt = now + 4800;
            nearStone.hp -= 15;
            if (nearStone.hp <= 0) {
              nearStone.hp = 0;
              nearStone.regrowAt = now + 55000;
              addItem(npc.inventory, "stone_block", 2);
            }
          }
        } else {
          npc.activity = "Dressing stonework";
          moveEntityToward(npc, npc.workX, npc.workZ, 3.2, dt, true);
        }
      } else {
        const profAct = {
          blacksmith: "Forging weapons & armor",
          tailor: "Sewing winter garments",
          carpenter: "Crafting oak furniture",
          hunter: "Hunting in the North"
        };
        npc.activity = profAct[npc.profession] || "Working";
        const patrolX = npc.workX + Math.sin(now * 0.0004 + npc.workZ) * 4.5;
        const patrolZ = npc.workZ + Math.cos(now * 0.0004 + npc.workX) * 4.5;
        moveEntityToward(npc, patrolX, patrolZ, 2.8, dt, true);
        if (now >= (npc.nextWorkTickAt || 0)) {
          npc.nextWorkTickAt = now + 35000;
          const bonusItem = npc.profession === "blacksmith" ? "iron_ingot"
            : npc.profession === "tailor" ? "wool_cloth"
            : npc.profession === "hunter" ? "animal_pelt"
            : "wood_log";
          if ((npc.inventory[bonusItem] || 0) < 6) addItem(npc.inventory, bonusItem, 1);
        }
      }
    }
  }

  // ==================== ANIMALS, WILDLIFE & RESOURCE REGROWTH ====================
  function stepWorldEcology(dt, now) {
    // Regrow felled trees, harvested crops & mined ore veins
    for (const tr of trees) {
      if (tr.hp <= 0 && tr.regrowAt > 0 && now >= tr.regrowAt) {
        tr.hp = tr.maxHp;
        tr.regrowAt = 0;
      }
    }
    for (const cr of crops) {
      if (!cr.ready && cr.regrowAt > 0 && now >= cr.regrowAt) {
        cr.ready = true;
        cr.regrowAt = 0;
      }
    }
    for (const ore of ores) {
      if (ore.hp <= 0 && ore.regrowAt > 0 && now >= ore.regrowAt) {
        ore.hp = ore.maxHp;
        ore.regrowAt = 0;
      }
    }

    // Step Farm Livestock, Wild Deer, Snow Wolves & Bandits
    for (const ani of animals) {
      if (!ani.alive) {
        if (ani.respawnAt > 0 && now >= ani.respawnAt) {
          ani.alive = true;
          ani.hp = ani.maxHp;
          ani.x = ani.homeX;
          ani.z = ani.homeZ;
          ani.y = sampleWorldTerrain(ani.x, ani.z).y;
          ani.respawnAt = 0;
        }
        continue;
      }

      if (ani.hostile) {
        let targetS = null, bestD = 26;
        for (const s of sessions.values()) {
          const p = s.acc.profile;
          if (p.instanceId !== "world") continue;
          const d = Math.hypot(p.x - ani.x, p.z - ani.z);
          if (d < bestD && Math.hypot(p.x - ani.homeX, p.z - ani.homeZ) < 55) {
            bestD = d; targetS = s;
          }
        }
        if (targetS) {
          const tp = targetS.acc.profile;
          if (bestD > 2.6) {
            moveEntityToward(ani, tp.x, tp.z, ani.kind === "wolf" ? 6.6 : 5.4, dt, true);
          } else if (now >= (ani.nextAttackAt || 0)) {
            ani.nextAttackAt = now + 1350;
            const dmg = ani.kind === "bandit" ? 18 : 13;
            damagePlayer(targetS, dmg, ani.kind === "bandit" ? "Road Bandit" : "Snow Wolf", now);
          }
          continue;
        }
      } else if (ani.kind === "deer") {
        // Wild deer flee when a player approaches closely
        let spook = null;
        for (const s of sessions.values()) {
          const p = s.acc.profile;
          if (p.instanceId !== "world") continue;
          if (Math.hypot(p.x - ani.x, p.z - ani.z) < 12) { spook = p; break; }
        }
        if (spook) {
          const dx = ani.x - spook.x, dz = ani.z - spook.z;
          const len = Math.hypot(dx, dz) || 1;
          ani.goalX = clamp(ani.x + (dx / len) * 26, -780, 780);
          ani.goalZ = clamp(ani.z + (dz / len) * 26, -780, 780);
          moveEntityToward(ani, ani.goalX, ani.goalZ, 7.6, dt, true);
          continue;
        }
      }

      // Calm wandering around home pasture / territory
      if (now >= (ani.aiNextAt || 0)) {
        ani.aiNextAt = now + 3500 + Math.random() * 4000;
        const rad = ani.farm ? 11 : 26;
        ani.goalX = ani.homeX + (Math.random() - 0.5) * rad * 2;
        ani.goalZ = ani.homeZ + (Math.random() - 0.5) * rad * 2;
      }
      moveEntityToward(ani, ani.goalX, ani.goalZ, ani.kind === "chicken" ? 1.8 : 2.6, dt, true);
    }
  }

  // ==================== ZERO-LAG INSTANCE-SCOPED FRAME BROADCAST (10 HZ) ====================
  function broadcastWorldFrames(now) {
    if (sessions.size === 0) return;

    const gameHour = Math.round(getGameHour() * 100) / 100;
    const isNight = isNightHour(gameHour);
    const felledTrees = trees.filter((t) => t.hp <= 0).map((t) => t.id);

    // Group active players by instance so interior players never receive exterior clutter!
    const byInst = new Map();
    for (const s of sessions.values()) {
      const iid = s.acc.profile.instanceId || "world";
      if (!byInst.has(iid)) byInst.set(iid, []);
      byInst.get(iid).push(s);
    }

    for (const [instId, sList] of byInst.entries()) {
      const playersOut = sList.map((s) => {
        const p = s.acc.profile;
        return {
          id: s.id,
          name: s.acc.name,
          x: Math.round(p.x * 10) / 10,
          y: Math.round(p.y * 10) / 10,
          z: Math.round(p.z * 10) / 10,
          yaw: Math.round(p.yaw * 100) / 100,
          hp: Math.round(p.hp),
          maxHp: p.maxHp,
          equip: p.equip,
          swing: (now - (s.lastSwingAt || 0)) < 260
        };
      });

      const npcsOut = [];
      for (const n of npcs.values()) {
        if (n.instanceId !== instId) continue;
        npcsOut.push({
          id: n.id,
          name: n.name,
          profLabel: n.profLabel,
          skin: n.skin,
          hair: n.hair,
          x: Math.round(n.x * 10) / 10,
          y: Math.round(n.y * 10) / 10,
          z: Math.round(n.z * 10) / 10,
          yaw: Math.round(n.yaw * 100) / 100,
          activity: n.activity,
          outfit: n.outfit,
          recruitedBy: n.recruitedBy
        });
      }

      const buildsOut = playerBuilds
        .filter((b) => b.instanceId === instId)
        .map((b) => ({
          id: b.id,
          owner: b.owner,
          ownerName: b.ownerName,
          kind: b.kind,
          name: b.name,
          x: b.x, y: b.y, z: b.z,
          rotY: b.rotY || 0,
          interiorId: b.interiorId || null
        }));

      const oresOut = ores
        .filter((o) => o.instanceId === instId && o.hp > 0)
        .map((o) => ({ id: o.id, kind: o.kind, x: o.x, y: o.y, z: o.z }));

      const frame = {
        type: "world_frame",
        instanceId: instId,
        worldTimeSec: Math.round(worldTimeSec),
        gameHour,
        isNight,
        online: sessions.size,
        players: playersOut,
        npcs: npcsOut,
        builds: buildsOut,
        ores: oresOut
      };

      if (instId === "world") {
        frame.felledTrees = felledTrees;
        frame.crops = crops.map((c) => ({ id: c.id, x: c.x, y: c.y, z: c.z, ready: c.ready }));
        frame.animals = animals
          .filter((a) => a.alive)
          .map((a) => ({
            id: a.id, kind: a.kind, hostile: a.hostile, farm: a.farm,
            x: Math.round(a.x * 10) / 10,
            y: Math.round(a.y * 10) / 10,
            z: Math.round(a.z * 10) / 10,
            yaw: Math.round(a.yaw * 100) / 100,
            hp: Math.round(a.hp), maxHp: a.maxHp
          }));
      }

      const raw = JSON.stringify(frame);
      for (const s of sList) {
        if (s.ws && s.ws.readyState === 1 && s.ws.bufferedAmount < 64000) {
          s.ws.send(raw);
          // Send live vitals delta cleanly inside sync cadence
          if (tickCount % 20 === 0) {
            const p = s.acc.profile;
            sendJson(s.ws, {
              type: "vitals_sync",
              hp: Math.round(p.hp),
              maxHp: p.maxHp,
              stamina: Math.round(p.stamina),
              warmth: Math.round(p.warmth),
              stations: getAllStationsNear(p)
            });
          }
        }
      }
    }
  }

  // ==================== MAIN PERSISTENT WORLD TICK LOOP ====================
  let lastTickAt = Date.now();
  setInterval(() => {
    try {
      const now = Date.now();
      const dt = Math.min(0.12, Math.max(0.015, (now - lastTickAt) / 1000));
      lastTickAt = now;
      tickCount++;

      // 24 real minutes = 24 in-game hours (1440 seconds)
      worldTimeSec = (worldTimeSec + dt) % AC_CONFIG.dayDurationSec;
      const gameHour = getGameHour();

      if (sessions.size > 0) {
        stepPlayers(dt, now, gameHour);
      }
      stepNpcs(dt, now, gameHour);
      stepWorldEcology(dt, now);

      if (tickCount % BROADCAST_EVERY_TICKS === 0) {
        broadcastWorldFrames(now);
      }
    } catch (err) {
      console.error("[ACROSS LANDS] serverTick CRASH:", err);
    }
  }, TICK_MS);
  // ==================== NPC DIALOG & CONTROL HELPERS ====================
  function hasNpcControl(s, npc) {
    if (!s || !npc) return false;
    if (npc.recruitedBy === s.id) return true;
    const rel = getPlayerNpcRel(s.acc.profile, npc.id);
    return (
      (rel.affinity >= AC_CONFIG.affinityRecruitMin && rel.trust >= AC_CONFIG.affinityRecruitMin) ||
      rel.relationship === "dating" ||
      rel.relationship === "married"
    );
  }

  function countPlayerParty(sessionId) {
    let n = 0;
    for (const npc of npcs.values()) {
      if (npc.recruitedBy === sessionId) n++;
    }
    return n;
  }

  function sendNpcDialog(s, npc) {
    if (!s || !npc) return;
    const prof = s.acc.profile;
    const rel = getPlayerNpcRel(prof, npc.id);
    const homeDef = getLocationDef(npc.homeId);
    const canControl = hasNpcControl(s, npc);

    sendJson(s.ws, {
      type: "npc_dialog",
      npc: {
        id: npc.id,
        name: npc.name,
        profession: npc.profession,
        profLabel: npc.profLabel,
        activity: npc.activity,
        homeId: npc.homeId,
        homeName: homeDef ? homeDef.name : npc.homeId,
        recruitedByMe: npc.recruitedBy === s.id,
        recruitedByOther: Boolean(npc.recruitedBy && npc.recruitedBy !== s.id),
        canControl,
        affinity: rel.affinity,
        trust: rel.trust,
        relationship: rel.relationship,
        questCountDone: rel.questCount || 0,
        questItem: npc.questItem,
        questCount: npc.questCount,
        questText: npc.questText,
        shopStock: npc.shopStock,
        outfit: npc.outfit,
        inventory: canControl ? npc.inventory : {}
      },
      ownedHouses: getPlayerOwnedOrRentedHouses(s.acc.nameLower)
    });
  }

  function getChestBag(chestId) {
    if (chestState.has(chestId)) {
      const loc = getLocationDef(chestId);
      const prop = propertyState.get(chestId);
      return {
        bag: chestState.get(chestId),
        name: loc ? `${loc.name} Chest` : "Storage Chest",
        loc,
        prop,
        isBuild: false
      };
    }
    const pb = playerBuilds.find((b) => b.id === chestId && b.kind === "chest");
    if (pb) {
      if (!pb.chest) pb.chest = {};
      return {
        bag: pb.chest,
        name: `${pb.ownerName}'s Oak Chest`,
        build: pb,
        isBuild: true
      };
    }
    return null;
  }

  function sendChestSync(s, chestId) {
    const info = getChestBag(chestId);
    if (!info) return;
    const isNpcProperty = Boolean(info.loc && info.loc.ownership === "npc" && (!info.prop || info.prop.owner !== s.acc.nameLower));
    sendJson(s.ws, {
      type: "chest_open",
      chestId,
      name: info.name,
      stealingWarning: isNpcProperty,
      items: info.bag
    });
  }

  function broadcastProperties() {
    const propsOut = {};
    for (const [k, v] of propertyState.entries()) {
      propsOut[k] = { owner: v.owner, ownerName: v.ownerName, mode: v.mode };
    }
    broadcastAll({ type: "properties_sync", properties: propsOut });
  }

  // ==================== SESSION SPAWN & WEBSOCKET HANDLERS ====================
  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        for (const npc of npcs.values()) {
          if (npc.recruitedBy === oldId) npc.recruitedBy = null;
        }
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const prof = acc.profile;

    // Ensure valid spawn instance if a player-built house no longer exists
    if (prof.instanceId !== "world" && !getLocationDef(prof.instanceId)) {
      prof.instanceId = "world";
      prof.x = -48;
      prof.z = 68;
      prof.y = sampleWorldTerrain(prof.x, prof.z).y;
    }

    const session = {
      id: sid,
      ws,
      acc,
      input: { mx: 0, mz: 0, sprint: false, yaw: prof.yaw || 0 },
      lastSwingAt: 0,
      lastChatNpcAt: 0,
      lastSyncAt: 0,
      nextFreezeAt: 0
    };
    ws._acId = sid;
    sessions.set(sid, session);

    sendJson(ws, { type: "auth_ok", id: sid, name: acc.name });
    sendWorldInit(session);
    sendPlayerSync(session);
    sendJson(ws, {
      type: "toast",
      text: `Welcome to Across Lands, ${acc.name}. Gather, craft, trade, or steal to survive!`,
      color: "#facc15"
    });
  }

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", onlineCount: sessions.size });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      try {
        // --- AUTH ---
        if (msg.type === "register") {
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          if (name.length < 3) {
            sendJson(ws, { type: "auth_error", message: "Character name must be at least 3 characters." });
            return;
          }
          if (password.length < 4 || password.length > 32) {
            sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." });
            return;
          }
          const key = name.toLowerCase();
          if (accounts.has(key)) {
            sendJson(ws, { type: "auth_error", message: "Name already exists. Switch to Load Character." });
            return;
          }
          const acc = { name, nameLower: key, passHash: hashPassword(key, password), profile: createFreshProfile() };
          accounts.set(key, acc);
          markDirty();
          saveAllToDb();
          spawnSession(ws, acc);
          return;
        }

        if (msg.type === "login") {
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          const key = name.toLowerCase();
          const acc = accounts.get(key);
          if (!acc) {
            sendJson(ws, { type: "auth_error", message: "Character not found. Select New Adventure to register." });
            return;
          }
          if (acc.passHash !== hashPassword(key, password)) {
            sendJson(ws, { type: "auth_error", message: "Incorrect password." });
            return;
          }
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._acId);
        if (!s) return;
        const prof = s.acc.profile;
        const now = Date.now();

        // --- MOVEMENT INPUT ---
        if (msg.type === "move_input") {
          s.input = {
            mx: Number.isFinite(msg.mx) ? clamp(msg.mx, -1, 1) : 0,
            mz: Number.isFinite(msg.mz) ? clamp(msg.mz, -1, 1) : 0,
            sprint: Boolean(msg.sprint),
            yaw: Number.isFinite(msg.yaw) ? wrapAngle(msg.yaw) : prof.yaw
          };
          return;
        }

        // --- ATTACK / GATHER / HARVEST / MINE ---
        if (msg.type === "action_swing") {
          const stats = computePlayerLoadoutStats(prof.equip, prof.inventory);
          const cdMs = Math.round((stats.cooldown || 0.6) * 1000);
          if (now - s.lastSwingAt < cdMs) return;
          if (prof.stamina < 5) {
            sendJson(ws, { type: "toast", text: "Too exhausted! Wait for Stamina to recover.", color: "#facc15" });
            return;
          }
          s.lastSwingAt = now;
          prof.stamina = Math.max(0, prof.stamina - 7);

          const aimYaw = Number.isFinite(msg.yaw) ? wrapAngle(msg.yaw) : prof.yaw;
          prof.yaw = aimYaw;
          const fx = Math.sin(aimYaw);
          const fz = Math.cos(aimYaw);
          const reach = stats.range || 3.4;
          const tool = stats.weaponDef?.tool || null;
          const isRanged = Boolean(stats.weaponDef?.ranged);

          // 1. Check Animals / Bandits (world only)
          if (prof.instanceId === "world") {
            let bestAni = null, bestD = isRanged ? reach : reach + 1.4;
            for (const ani of animals) {
              if (!ani.alive) continue;
              const dx = ani.x - prof.x, dz = ani.z - prof.z;
              const d = Math.hypot(dx, dz);
              if (d > bestD) continue;
              const dot = (dx * fx + dz * fz) / Math.max(0.01, d);
              if (dot > (isRanged ? 0.90 : 0.45)) {
                bestD = d;
                bestAni = ani;
              }
            }
            if (bestAni) {
              bestAni.hp -= stats.damage;
              broadcastInstance("world", {
                type: "fx",
                kind: isRanged ? "arrow" : "slash",
                x: Math.round(bestAni.x * 10) / 10,
                y: Math.round((bestAni.y + 1.0) * 10) / 10,
                z: Math.round(bestAni.z * 10) / 10
              });
              sendJson(ws, { type: "sfx", k: isRanged ? "bow" : "hit" });
              if (bestAni.hp <= 0) {
                killAnimalAndReward(bestAni, s, now);
              } else {
                sendJson(ws, { type: "toast", text: `Hit ${bestAni.kind} (-${stats.damage} HP)`, color: "#facc15" });
              }
              return;
            }
          }

          // 2. Check Ore Veins (world OR instanced mines/caves!)
          let bestOre = null, bestOreD = 5.2;
          for (const ore of ores) {
            if (ore.instanceId !== prof.instanceId || ore.hp <= 0) continue;
            const d = Math.hypot(ore.x - prof.x, ore.z - prof.z);
            if (d < bestOreD) { bestOreD = d; bestOre = ore; }
          }
          if (bestOre) {
            const mineDmg = tool === "mine" ? 23 : 8;
            bestOre.hp -= mineDmg;
            broadcastInstance(prof.instanceId, { type: "fx", kind: "spark", x: bestOre.x, y: bestOre.y + 1, z: bestOre.z });
            sendJson(ws, { type: "sfx", k: "mine" });
            if (bestOre.hp <= 0) {
              bestOre.hp = 0;
              bestOre.regrowAt = now + 65000;
              const outItem = bestOre.kind === "silver" ? "silver_ore" : bestOre.kind === "iron" ? "iron_ore" : "stone_block";
              const qty = tool === "mine" ? 3 : 1;
              addItem(prof.inventory, outItem, qty);
              markDirty();
              sendJson(ws, { type: "toast", text: `Mined +${qty} ${ITEMS[outItem].name}!`, color: "#38bdf8" });
              sendPlayerSync(s);
            }
            return;
          }

          // 3. Check Trees (world only)
          if (prof.instanceId === "world") {
            let bestTree = null, bestTreeD = 5.6;
            for (const tr of trees) {
              if (tr.hp <= 0) continue;
              const d = Math.hypot(tr.x - prof.x, tr.z - prof.z);
              if (d < bestTreeD) { bestTreeD = d; bestTree = tr; }
            }
            if (bestTree) {
              const chopDmg = tool === "chop" ? 20 : 8;
              bestTree.hp -= chopDmg;
              broadcastInstance("world", { type: "fx", kind: "wood", x: bestTree.x, y: bestTree.y + 1.5, z: bestTree.z });
              sendJson(ws, { type: "sfx", k: "chop" });
              if (bestTree.hp <= 0) {
                bestTree.hp = 0;
                bestTree.regrowAt = now + 75000;
                const qty = tool === "chop" ? 3 : 1;
                addItem(prof.inventory, "wood_log", qty);
                markDirty();
                sendJson(ws, { type: "toast", text: `Felled ${bestTree.kind}: +${qty} Timber Logs`, color: "#4ade80" });
                sendPlayerSync(s);
              }
              return;
            }
          }

          sendJson(ws, { type: "sfx", k: isRanged ? "bow" : "swing" });
          return;
        }

        // --- INTERACT WITH CROPS / FARM ANIMALS (E KEY) ---
        if (msg.type === "harvest_near") {
          if (prof.instanceId !== "world") return;
          // 1. Ready wheat crop
          const crop = crops.find((c) => c.ready && Math.hypot(c.x - prof.x, c.z - prof.z) < 5.5);
          if (crop) {
            crop.ready = false;
            crop.regrowAt = now + 50000;
            addItem(prof.inventory, "wheat_bundle", 2);
            markDirty();
            sendJson(ws, { type: "sfx", k: "pickup" });
            sendJson(ws, { type: "toast", text: "Harvested +2 Golden Wheat Sheaves!", color: "#facc15" });
            sendPlayerSync(s);
            return;
          }
          // 2. Farm cow (milk) or chicken (egg)
          const ani = animals.find((a) => a.farm && a.alive && Math.hypot(a.x - prof.x, a.z - prof.z) < 5.2);
          if (ani) {
            if (now < (ani.harvestReadyAt || 0)) {
              sendJson(ws, { type: "toast", text: `This ${ani.kind} needs a little more time before giving more produce.`, color: "#94a3b8" });
              return;
            }
            ani.harvestReadyAt = now + 38000;
            const prod = ani.kind === "cow" ? "milk_jug" : "fresh_egg";
            addItem(prof.inventory, prod, 1);
            markDirty();
            sendJson(ws, { type: "sfx", k: "pickup" });
            sendJson(ws, { type: "toast", text: `Collected +1 ${ITEMS[prod].name}!`, color: "#4ade80" });
            sendPlayerSync(s);
          }
          return;
        }

        // --- INVENTORY: EQUIP / UNEQUIP / USE FOOD ---
        if (msg.type === "item_equip") {
          const itemId = String(msg.itemId || "");
          const def = ITEMS[itemId];
          if (!def || !def.slot) return;
          if (!removeItem(prof.inventory, itemId, 1)) return;
          const prev = prof.equip[def.slot];
          if (prev) addItem(prof.inventory, prev, 1);
          prof.equip[def.slot] = itemId;
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendPlayerSync(s);
          return;
        }

        if (msg.type === "item_unequip") {
          const slot = String(msg.slot || "");
          if (!["weapon", "body", "head", "legs"].includes(slot)) return;
          const cur = prof.equip[slot];
          if (!cur) return;
          prof.equip[slot] = null;
          addItem(prof.inventory, cur, 1);
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendPlayerSync(s);
          return;
        }

        if (msg.type === "item_use") {
          const itemId = String(msg.itemId || "");
          const def = ITEMS[itemId];
          if (!def || def.category !== "food") return;
          if (!removeItem(prof.inventory, itemId, 1)) return;
          prof.hp = Math.min(prof.maxHp, prof.hp + (def.heal || 10));
          prof.warmth = Math.min(100, prof.warmth + (def.warmth || 0));
          prof.stamina = Math.min(100, prof.stamina + 20);
          markDirty();
          sendJson(ws, { type: "sfx", k: "eat" });
          sendJson(ws, { type: "toast", text: `Consumed ${def.name} (+${def.heal || 0} HP${def.warmth ? `, +${def.warmth} Warmth` : ""})`, color: "#4ade80" });
          sendPlayerSync(s);
          return;
        }

        // --- CRAFTING AT STATIONS (HAND / CAMPFIRE / FORGE / TAILOR / CARPENTRY) ---
        if (msg.type === "craft_item") {
          const recipe = RECIPES.find((r) => r.id === String(msg.recipeId || ""));
          if (!recipe) return;
          const stations = getAllStationsNear(prof);
          if (!stations.includes(recipe.station)) {
            sendJson(ws, { type: "toast", text: `You must stand near a ${recipe.station.toUpperCase()} station to craft this!`, color: "#fb7185" });
            return;
          }
          for (const [reqId, reqQty] of Object.entries(recipe.req || {})) {
            if ((prof.inventory[reqId] || 0) < reqQty) {
              sendJson(ws, { type: "toast", text: `Missing ${reqQty}x ${ITEMS[reqId]?.name || reqId}!`, color: "#fb7185" });
              return;
            }
          }
          for (const [reqId, reqQty] of Object.entries(recipe.req || {})) {
            removeItem(prof.inventory, reqId, reqQty);
          }
          addItem(prof.inventory, recipe.outId, recipe.count || 1);
          markDirty();
          sendJson(ws, { type: "sfx", k: recipe.station === "forge" ? "forge" : "craft" });
          sendJson(ws, { type: "toast", text: `Crafted ${recipe.count || 1}x ${ITEMS[recipe.outId].name}!`, color: "#4ade80" });
          sendPlayerSync(s);
          return;
        }

        // --- ENTER / EXIT INSTANCED INTERIORS (HOUSES, MINES, CAVES, PLAYER HOUSES) ---
        if (msg.type === "enter_location") {
          if (prof.instanceId !== "world") return;
          const loc = getLocationDef(String(msg.locId || ""));
          if (!loc || !loc.interior) return;
          const door = getExteriorDoorPos(loc);
          if (Math.hypot(prof.x - door.x, prof.z - door.z) > 14.5 && Math.hypot(prof.x - loc.x, prof.z - loc.z) > 16.5) {
            sendJson(ws, { type: "toast", text: "Walk closer to the doorway to enter.", color: "#facc15" });
            return;
          }
          const intDoor = getInteriorDoorPos(loc);
          prof.instanceId = loc.id;
          prof.x = intDoor.x;
          prof.y = 0;
          prof.z = intDoor.z - 0.6;
          prof.yaw = Math.PI;
          markDirty();
          sendJson(ws, { type: "sfx", k: "door" });
          sendJson(ws, { type: "toast", text: `Entered ${loc.name} (${loc.interior.floors} Floor${loc.interior.floors > 1 ? "s" : ""})`, color: "#38bdf8" });
          sendPlayerSync(s);
          return;
        }

        if (msg.type === "exit_location") {
          if (prof.instanceId === "world") return;
          const loc = getLocationDef(prof.instanceId);
          const extDoor = loc ? getExteriorDoorPos(loc) : { x: -48, y: 2.5, z: 68 };
          prof.instanceId = "world";
          prof.x = extDoor.x;
          prof.y = extDoor.y;
          prof.z = extDoor.z;
          prof.yaw = 0;
          markDirty();
          sendJson(ws, { type: "sfx", k: "door" });
          sendJson(ws, { type: "toast", text: "Stepped back outside into Across Lands.", color: "#38bdf8" });
          sendPlayerSync(s);
          return;
        }

        // --- BUY OR RENT VILLAGE HOUSES ---
        if (msg.type === "buy_house" || msg.type === "rent_house") {
          const loc = getLocationDef(String(msg.locId || ""));
          if (!loc || loc.ownership !== "market") return;
          const existing = propertyState.get(loc.id);
          if (existing && existing.owner && existing.owner !== s.acc.nameLower) {
            sendJson(ws, { type: "toast", text: `This property is currently held by ${existing.ownerName}.`, color: "#fb7185" });
            return;
          }
          const isBuy = msg.type === "buy_house";
          const cost = isBuy ? loc.buyPrice : loc.rentPrice;
          if ((prof.gold || 0) < cost) {
            sendJson(ws, { type: "toast", text: `Need ${cost} Gold (you have ${prof.gold || 0}g).`, color: "#fb7185" });
            return;
          }
          prof.gold -= cost;
          propertyState.set(loc.id, {
            owner: s.acc.nameLower,
            ownerName: s.acc.name,
            mode: isBuy ? "owned" : "rented",
            rentUntil: isBuy ? 0 : (now + 7 * 24 * 3600 * 1000)
          });
          markDirty();
          broadcastProperties();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, { type: "toast", text: `${isBuy ? "Purchased" : "Rented"} ${loc.name}!`, color: "#4ade80" });
          sendPlayerSync(s);
          return;
        }

        // --- PLAYER BUILDING (OFF-ROAD ONLY! CAMPFIRE, TENT, CHEST, BED, CHALET, 2-STORY HOUSE) ---
        if (msg.type === "place_build") {
          const itemId = String(msg.itemId || "");
          const def = ITEMS[itemId];
          if (!def || def.category !== "build" || !def.placeKind) return;
          if ((prof.inventory[itemId] || 0) < 1) {
            sendJson(ws, { type: "toast", text: `You don't have a ${def.name} in your inventory.`, color: "#fb7185" });
            return;
          }

          const kind = def.placeKind;
          const placeDist = (kind === "player_house_2f" || kind === "cabin") ? 9.0 : 3.2;
          const bx = Math.round((prof.x + Math.sin(prof.yaw) * placeDist) * 10) / 10;
          const bz = Math.round((prof.z + Math.cos(prof.yaw) * placeDist) * 10) / 10;
          let by = prof.y;

          if (prof.instanceId === "world") {
            const roadPad = (kind === "player_house_2f" || kind === "cabin") ? 11.0 : 5.5;
            if (isPointOnRoad(bx, bz, roadPad)) {
              sendJson(ws, {
                type: "toast",
                text: "Cannot build on or obstructing the stone road! Step onto grass, rock, or snow.",
                color: "#fb7185"
              });
              return;
            }
            const t = sampleWorldTerrain(bx, bz);
            if (t.isWater) {
              sendJson(ws, { type: "toast", text: "Cannot build in water!", color: "#fb7185" });
              return;
            }
            if (WORLD_LOCATIONS.some((loc) => Math.hypot(loc.x - bx, loc.z - bz) < 20)) {
              sendJson(ws, { type: "toast", text: "Too close to an existing village building or cavern entrance!", color: "#fb7185" });
              return;
            }
            if (playerBuilds.some((pb) => pb.instanceId === "world" && (pb.kind === "player_house_2f" || pb.kind === "cabin") && Math.hypot(pb.x - bx, pb.z - bz) < 14)) {
              sendJson(ws, { type: "toast", text: "Too close to another house!", color: "#fb7185" });
              return;
            }
            by = Math.round(t.y * 10) / 10;
          } else {
            // Inside an interior, only allow furniture & campfires (no houses inside houses!)
            if (kind === "player_house_2f" || kind === "cabin" || kind === "tent") {
              sendJson(ws, { type: "toast", text: "Houses and tents can only be built outdoors!", color: "#fb7185" });
              return;
            }
          }

          removeItem(prof.inventory, itemId, 1);
          const bid = `pb_${nextBuildSeq++}`;
          const interiorId = kind === "player_house_2f" ? `phouse_${bid}` : null;
          if (interiorId) {
            chestState.set(interiorId, {});
          }

          const newBuild = {
            id: bid,
            owner: s.acc.nameLower,
            ownerName: s.acc.name,
            kind,
            name: kind === "player_house_2f"
              ? `${s.acc.name}'s 2-Story House`
              : kind === "cabin"
                ? `${s.acc.name}'s Timber Chalet`
                : def.name,
            x: bx, y: by, z: bz,
            rotY: Math.round((prof.yaw + Math.PI) * 100) / 100,
            instanceId: prof.instanceId,
            interiorId,
            chest: kind === "chest" ? {} : null
          };
          playerBuilds.push(newBuild);
          markDirty();
          sendJson(ws, { type: "sfx", k: "build" });
          sendJson(ws, { type: "toast", text: `Constructed ${newBuild.name}!`, color: "#4ade80" });
          sendPlayerSync(s);
          return;
        }

        // --- REST IN BED ---
        if (msg.type === "rest_bed") {
          prof.hp = prof.maxHp;
          prof.stamina = 100;
          prof.warmth = 100;
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: "Rested soundly — Health, Stamina & Warmth fully restored!", color: "#4ade80" });
          sendPlayerSync(s);
          return;
        }

        // --- CHESTS & SKYRIM-STYLE STEALING ---
        if (msg.type === "chest_open") {
          const chestId = String(msg.chestId || "");
          if (!getChestBag(chestId)) return;
          sendChestSync(s, chestId);
          return;
        }

        if (msg.type === "chest_transfer") {
          const chestId = String(msg.chestId || "");
          const itemId = String(msg.itemId || "");
          const dir = msg.dir === "deposit" ? "deposit" : "take";
          const qty = Math.max(1, Math.min(25, Math.floor(Number(msg.qty) || 1)));
          const info = getChestBag(chestId);
          if (!info || !ITEMS[itemId]) return;

          if (dir === "deposit") {
            if (!removeItem(prof.inventory, itemId, qty)) return;
            addItem(info.bag, itemId, qty);
          } else {
            if (!removeItem(info.bag, itemId, qty)) return;
            addItem(prof.inventory, itemId, qty);

            // Stealing from an NPC home chest!
            const isNpcHome = Boolean(info.loc && info.loc.ownership === "npc" && (!info.prop || info.prop.owner !== s.acc.nameLower));
            if (isNpcHome) {
              let witness = null;
              for (const npc of npcs.values()) {
                if (npc.instanceId === prof.instanceId && Math.hypot(npc.x - prof.x, npc.z - prof.z) < 16) {
                  witness = npc;
                  break;
                }
              }
              if (witness) {
                prof.bounty = (prof.bounty || 0) + Math.max(10, Math.round((ITEMS[itemId].value || 10) * 0.6));
                const rel = getPlayerNpcRel(prof, witness.id);
                rel.trust = Math.max(0, rel.trust - 12);
                sendJson(ws, { type: "toast", text: `Caught stealing by ${witness.name}! (+Bounty, -Trust)`, color: "#fb7185" });
              } else {
                sendJson(ws, { type: "toast", text: `Stole ${qty}x ${ITEMS[itemId].name} unseen!`, color: "#facc15" });
              }
            }
          }
          markDirty();
          sendJson(ws, { type: "sfx", k: "pickup" });
          sendChestSync(s, chestId);
          sendPlayerSync(s);
          return;
        }

        // --- NPC DIALOG, QUESTS, TRADE, AFFINITY, RECRUIT, HOME, OUTFIT & ROMANCE ---
        if (msg.type === "npc_open") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.instanceId !== prof.instanceId) return;
          if (Math.hypot(npc.x - prof.x, npc.z - prof.z) > 12) return;
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_chat") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.instanceId !== prof.instanceId) return;
          if (now - s.lastChatNpcAt < 4000) {
            sendJson(ws, { type: "toast", text: `${npc.name} smiles warmly as you talk.`, color: "#cbd5e1" });
            return;
          }
          s.lastChatNpcAt = now;
          const rel = getPlayerNpcRel(prof, npc.id);
          rel.affinity = Math.min(100, rel.affinity + 6);
          rel.trust = Math.min(100, rel.trust + 5);
          if (rel.relationship === "stranger" && rel.affinity >= 20) rel.relationship = "friend";
          markDirty();
          sendJson(ws, { type: "toast", text: `Good conversation with ${npc.name}! (+6 Affinity, +5 Trust)`, color: "#4ade80" });
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_quest_turnin") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.instanceId !== prof.instanceId) return;
          if ((prof.inventory[npc.questItem] || 0) < npc.questCount) {
            sendJson(ws, {
              type: "toast",
              text: `Need ${npc.questCount}x ${ITEMS[npc.questItem]?.name || npc.questItem} for ${npc.name}.`,
              color: "#fb7185"
            });
            return;
          }
          removeItem(prof.inventory, npc.questItem, npc.questCount);
          const rewardGold = 45 + npc.questCount * 14;
          prof.gold += rewardGold;
          const rel = getPlayerNpcRel(prof, npc.id);
          rel.affinity = Math.min(100, rel.affinity + 24);
          rel.trust = Math.min(100, rel.trust + 24);
          rel.questCount = (rel.questCount || 0) + 1;
          if (rel.relationship === "stranger" && rel.affinity >= 20) rel.relationship = "friend";
          markDirty();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, {
            type: "toast",
            text: `Helped ${npc.name}! +${rewardGold}g, +24 Affinity, +24 Trust!`,
            color: "#facc15"
          });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_buy") {
          const npc = npcs.get(String(msg.npcId || ""));
          const itemId = String(msg.itemId || "");
          if (!npc || !npc.shopStock.includes(itemId) || !ITEMS[itemId]) return;
          const rel = getPlayerNpcRel(prof, npc.id);
          const disc = rel.relationship === "married" ? 0.70 : rel.affinity >= 50 ? 0.85 : 1.0;
          const price = Math.max(1, Math.round((ITEMS[itemId].value || 10) * disc));
          if ((prof.gold || 0) < price) {
            sendJson(ws, { type: "toast", text: `Need ${price}g to buy ${ITEMS[itemId].name}.`, color: "#fb7185" });
            return;
          }
          prof.gold -= price;
          addItem(prof.inventory, itemId, 1);
          markDirty();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, { type: "toast", text: `Bought ${ITEMS[itemId].name} for ${price}g.`, color: "#4ade80" });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_sell") {
          const npc = npcs.get(String(msg.npcId || ""));
          const itemId = String(msg.itemId || "");
          if (!npc || !ITEMS[itemId]) return;
          if (!removeItem(prof.inventory, itemId, 1)) return;
          const price = Math.max(1, Math.round((ITEMS[itemId].value || 6) * 0.65));
          prof.gold += price;
          markDirty();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, { type: "toast", text: `Sold ${ITEMS[itemId].name} for +${price}g.`, color: "#facc15" });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_recruit") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.instanceId !== prof.instanceId) return;
          if (npc.recruitedBy && npc.recruitedBy !== s.id) {
            sendJson(ws, { type: "toast", text: `${npc.name} is already traveling with another adventurer.`, color: "#fb7185" });
            return;
          }
          if (!hasNpcControl(s, npc)) {
            sendJson(ws, {
              type: "toast",
              text: `Reach ${AC_CONFIG.affinityRecruitMin} Affinity & Trust with ${npc.name} first!`,
              color: "#facc15"
            });
            return;
          }
          if (countPlayerParty(s.id) >= AC_CONFIG.maxPartySize) {
            sendJson(ws, { type: "toast", text: `Party full (max ${AC_CONFIG.maxPartySize} companions).`, color: "#fb7185" });
            return;
          }
          npc.recruitedBy = s.id;
          npc.activity = `Following ${s.acc.name}`;
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: `${npc.name} joined your party!`, color: "#4ade80" });
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_dismiss") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.recruitedBy !== s.id) return;
          npc.recruitedBy = null;
          npc.activity = "Returning home";
          sendJson(ws, { type: "toast", text: `${npc.name} will return home and wait for you.`, color: "#38bdf8" });
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_set_home") {
          const npc = npcs.get(String(msg.npcId || ""));
          const houseId = String(msg.houseId || "");
          if (!npc || !hasNpcControl(s, npc)) return;
          const owned = getPlayerOwnedOrRentedHouses(s.acc.nameLower);
          const chosen = owned.find((h) => h.id === houseId);
          if (!chosen) {
            sendJson(ws, { type: "toast", text: "You must own, rent, or build a house first!", color: "#fb7185" });
            return;
          }
          npc.homeId = chosen.id;
          markDirty();
          sendJson(ws, { type: "toast", text: `${npc.name}'s new home is now ${chosen.name}!`, color: "#4ade80" });
          sendNpcDialog(s, npc);
          return;
        }

        if (msg.type === "npc_romance") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || npc.instanceId !== prof.instanceId) return;
          const rel = getPlayerNpcRel(prof, npc.id);
          if (rel.affinity < AC_CONFIG.affinityRomanceMin || rel.trust < AC_CONFIG.affinityRomanceMin) {
            sendJson(ws, {
              type: "toast",
              text: `Need ${AC_CONFIG.affinityRomanceMin} Affinity & Trust to court/marry ${npc.name}.`,
              color: "#facc15"
            });
            return;
          }
          if (rel.relationship === "married") {
            sendJson(ws, { type: "toast", text: `You and ${npc.name} are already happily married!`, color: "#f472b6" });
            return;
          }
          if (rel.relationship !== "dating") {
            rel.relationship = "dating";
            sendJson(ws, { type: "toast", text: `You are now dating ${npc.name}!`, color: "#f472b6" });
          } else {
            rel.relationship = "married";
            sendJson(ws, { type: "sfx", k: "buy" });
            sendJson(ws, { type: "toast", text: `Congratulations! You and ${npc.name} are now married!`, color: "#f472b6" });
          }
          markDirty();
          sendNpcDialog(s, npc);
          return;
        }

        // Transfer ANY item between Player <-> NPC Inventory (requires Affinity/Party Control)
        if (msg.type === "npc_transfer_item") {
          const npc = npcs.get(String(msg.npcId || ""));
          const itemId = String(msg.itemId || "");
          const dir = msg.dir === "give" ? "give" : "take";
          if (!npc || !ITEMS[itemId] || !hasNpcControl(s, npc)) return;

          if (dir === "give") {
            if (!removeItem(prof.inventory, itemId, 1)) return;
            addItem(npc.inventory, itemId, 1);
            sendJson(ws, { type: "toast", text: `Placed ${ITEMS[itemId].name} into ${npc.name}'s pack.`, color: "#38bdf8" });
          } else {
            if (!removeItem(npc.inventory, itemId, 1)) return;
            addItem(prof.inventory, itemId, 1);
            sendJson(ws, { type: "toast", text: `Took ${ITEMS[itemId].name} from ${npc.name}.`, color: "#facc15" });
          }
          markDirty();
          sendJson(ws, { type: "sfx", k: "pickup" });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }

        // Ask NPC to wear an item currently inside the NPC's own inventory
        if (msg.type === "npc_equip_item") {
          const npc = npcs.get(String(msg.npcId || ""));
          const itemId = String(msg.itemId || "");
          const def = ITEMS[itemId];
          if (!npc || !def || !def.slot || !hasNpcControl(s, npc)) return;
          if (!removeItem(npc.inventory, itemId, 1)) {
            sendJson(ws, { type: "toast", text: `Transfer ${def.name} to ${npc.name}'s inventory first!`, color: "#facc15" });
            return;
          }
          const prev = npc.outfit[def.slot];
          if (prev) addItem(npc.inventory, prev, 1);
          npc.outfit[def.slot] = itemId;
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: `${npc.name} equipped ${def.name}!`, color: "#4ade80" });
          sendNpcDialog(s, npc);
          return;
        }

        // Unequip a single slot from NPC (moves into NPC's pack or directly to player if takeDirect=true)
        if (msg.type === "npc_unequip_slot") {
          const npc = npcs.get(String(msg.npcId || ""));
          const slot = String(msg.slot || "");
          if (!npc || !["weapon", "body", "head", "legs"].includes(slot) || !hasNpcControl(s, npc)) return;
          const cur = npc.outfit[slot];
          if (!cur) return;
          npc.outfit[slot] = null;
          if (msg.takeDirect) addItem(prof.inventory, cur, 1);
          else addItem(npc.inventory, cur, 1);
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }

        // Take EVERYTHING from NPC (all equipped gear + all inventory items — accepted peacefully due to affinity/party control!)
        if (msg.type === "npc_strip_all") {
          const npc = npcs.get(String(msg.npcId || ""));
          if (!npc || !hasNpcControl(s, npc)) return;
          let count = 0;
          for (const slot of ["weapon", "body", "head", "legs"]) {
            if (npc.outfit[slot]) {
              addItem(prof.inventory, npc.outfit[slot], 1);
              npc.outfit[slot] = null;
              count++;
            }
          }
          for (const [itemId, qty] of Object.entries(npc.inventory || {})) {
            if (qty > 0 && ITEMS[itemId]) {
              addItem(prof.inventory, itemId, qty);
              count += qty;
            }
          }
          npc.inventory = {};
          markDirty();
          sendJson(ws, { type: "sfx", k: "pickup" });
          sendJson(ws, {
            type: "toast",
            text: count > 0
              ? `${npc.name} gladly handed over all ${count} items & worn gear to you.`
              : `${npc.name} has nothing left to hand over.`,
            color: "#facc15"
          });
          sendPlayerSync(s);
          sendNpcDialog(s, npc);
          return;
        }
      } catch (err) {
        console.error(`[ACROSS LANDS] ws message CRASH (${msg?.type}):`, err);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._acId);
      if (s) {
        for (const npc of npcs.values()) {
          if (npc.recruitedBy === s.id) {
            npc.recruitedBy = null;
            npc.activity = "Returning home";
          }
        }
        sessions.delete(ws._acId);
        markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  setInterval(async () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    if (saveDirty) await saveAllToDb();
  }, 15000);
}
