// =========================================================================
// wfs/gameServer.js — Web Farmer Simulation Server (ES Module)
// Dynamic Building Placement • Shovel-Dug Connected Ponds • 3D Town Rooms
// Offline Idle Progress • 30-Day Inactivity Wipe (Preserves Paid Items)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import "./worldGen.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WFS = globalThis.WFSWorld;

const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 114;
const DAY_CYCLE_MS = 24 * 60 * 1000;
const INACTIVITY_MS = WFS.WFS_CONFIG.inactivityWipeDays * 24 * 60 * 60 * 1000;
const FEED_DURATION_MS = 15 * 60 * 1000;
const FEED_MAX_BUFFER_MS = 2 * 60 * 60 * 1000;
const WFS_DB_KEY = "WFS_ACCOUNTS_V1";

const HOUSE_INTERIOR = {
  w: 360,
  h: 260,
  doorX: 180,
  doorY: 234,
  sinkX: 68,
  sinkY: 56,
  wardrobeX: 292,
  wardrobeY: 58
};

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|WFS_AUTH_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getTimeOfDay(now = Date.now()) {
  return Math.round(((now % DAY_CYCLE_MS) / DAY_CYCLE_MS) * 10000) / 10000;
}

function defaultAppearance() {
  return {
    gender: "feminine",
    skin: WFS.WARDROBE.skinTones[1],
    hairStyle: "ponytail",
    hairColor: WFS.WARDROBE.hairColors[1],
    outfit: "overalls",
    outfitColor: WFS.WARDROBE.outfitColors[0],
    hat: "straw"
  };
}

function normalizeAppearance(raw) {
  const def = defaultAppearance();
  if (!raw || typeof raw !== "object") return def;
  const W = WFS.WARDROBE;
  return {
    gender: W.genders.includes(raw.gender) ? raw.gender : def.gender,
    skin: W.skinTones.includes(raw.skin) ? raw.skin : def.skin,
    hairStyle: W.hairStyles.includes(raw.hairStyle) ? raw.hairStyle : def.hairStyle,
    hairColor: W.hairColors.includes(raw.hairColor) ? raw.hairColor : def.hairColor,
    outfit: W.outfits.some((o) => o.id === raw.outfit) ? raw.outfit : def.outfit,
    outfitColor: W.outfitColors.includes(raw.outfitColor) ? raw.outfitColor : def.outfitColor,
    hat: W.hats.some((h) => h.id === raw.hat) ? raw.hat : def.hat
  };
}

function createFreshFarmState(now = Date.now()) {
  const startPos = WFS.tileToWorld(15, 29);
  const trPos = WFS.tileToWorld(WFS.FARM_LAYOUT.tractorSpawn.x, WFS.FARM_LAYOUT.tractorSpawn.z);
  const dh = WFS.FARM_LAYOUT.defaultHousePos;
  return {
    cash: 380,
    landLevel: 0,
    houseLevel: 0,
    housePos: { x: dh.x, z: dh.z },
    standLevel: 0,
    licenses: { coop: false, pond: false, pigpen: false, barn: false },
    structures: {
      coop:   { level: 0, placed: false, x: null, z: null, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 },
      pigpen: { level: 0, placed: false, x: null, z: null, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 },
      barn:   { level: 0, placed: false, x: null, z: null, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 }
    },
    tools: { hoe: 0, can: 0, rake: 0, shovel: 0, rod: 0 },
    water: WFS.TOOLS.can[0].capacity,
    materials: { wood: 4, nails: 2, stone: 0, glass: 0, concrete: 0, steel: 0 },
    seeds: { radish: 6, lettuce: 2 },
    feeds: { poultry_feed: 0, livestock_feed: 0, fish_feed: 0 },
    baits: { worm: 0, bread: 0, shrimp: 0, lure: 0 },
    liveFish: 0,        // Live pond fish fry carried in inventory until released into a filled pond!
    produce: {},
    tiles: {},          // "tx,tz" -> { tilled: 1, crop: id|null, progress: 0..1, watered: 0|1, wateredCanLvl: 0..3 }
    holes: {},          // "tx,tz" -> { water: 0..4, fish: 0..3, fedUntil: 0, breedAccum: 0 }
    flattened: {},      // "tx,tz" -> 1
    stand: {
      stock: {},
      cashbox: 0,
      nextNpcAt: now + WFS.STAND_TIERS[0].npcIntervalSec * 1000
    },
    tractor: {
      owned: false,
      attachments: { excavator: false, plow: false, harvester: false },
      equipped: "none",
      bagLevel: 0,
      bag: {},
      x: trPos.x,
      z: trPos.z,
      angle: -Math.PI * 0.5
    },
    playerPos: { x: startPos.x, z: startPos.z, angle: -Math.PI * 0.5 },
    lastSimAt: now
  };
}

// Restores any real-money (`paid: true`) entitlements after a 30-day inactivity wipe
function reapplyPaidLedger(farm, paidLedger) {
  if (!Array.isArray(paidLedger)) return;
  for (const item of paidLedger) {
    if (!item || !item.paid) continue;
    if (item.kind === "tool" && farm.tools[item.key] !== undefined) {
      farm.tools[item.key] = Math.max(farm.tools[item.key], Number(item.level) || 0);
    } else if (item.kind === "license" && farm.licenses[item.key] !== undefined) {
      farm.licenses[item.key] = true;
    } else if (item.kind === "tractor") {
      farm.tractor.owned = true;
    } else if (item.kind === "attachment" && farm.tractor.attachments[item.key] !== undefined) {
      farm.tractor.attachments[item.key] = true;
    } else if (item.kind === "bag") {
      farm.tractor.bagLevel = Math.max(farm.tractor.bagLevel, Number(item.level) || 0);
    } else if (item.kind === "land") {
      farm.landLevel = Math.max(farm.landLevel, Number(item.level) || 0);
    } else if (item.kind === "house") {
      farm.houseLevel = Math.max(farm.houseLevel, Number(item.level) || 0);
    } else if (item.kind === "material" && farm.materials[item.key] !== undefined) {
      farm.materials[item.key] += Math.max(0, Number(item.qty) || 0);
    }
  }
}

function getToolTargetTiles(tx, tz, area, angle) {
  if (area <= 1) return [[tx, tz]];
  if (area === 2) {
    const dx = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle)) ? (Math.cos(angle) >= 0 ? 1 : -1) : 0;
    const dz = dx === 0 ? (Math.sin(angle) >= 0 ? 1 : -1) : 0;
    return [[tx, tz], [tx + dx, tz + dz]];
  }
  if (area === 4) {
    const sx = Math.cos(angle) >= 0 ? 1 : -1;
    const sz = Math.sin(angle) >= 0 ? 1 : -1;
    return [[tx, tz], [tx + sx, tz], [tx, tz + sz], [tx + sx, tz + sz]];
  }
  const out = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) out.push([tx + dx, tz + dz]);
  }
  return out;
}

function rollSeedDrops(canLevel) {
  const table = WFS.SEED_DROP_TABLE || [{ p1: 0.16, p2: 0.04, p3: 0.01 }];
  const idx = Math.max(0, Math.min(table.length - 1, parseInt(canLevel, 10) || 0));
  const row = table[idx];
  const r = Math.random();
  if (r < row.p3) return 3;
  if (r < row.p3 + row.p2) return 2;
  if (r < row.p3 + row.p2 + row.p1) return 1;
  return 0;
}

function countBagTotal(bag) {
  let sum = 0;
  for (const v of Object.values(bag || {})) sum += (v || 0);
  return sum;
}

function countStandStockSlots(stock) {
  let used = 0;
  for (const v of Object.values(stock || {})) if (v > 0) used++;
  return used;
}

function hasMaterials(inv, req) {
  for (const [m, qty] of Object.entries(req || {})) {
    if ((inv[m] || 0) < qty) return false;
  }
  return true;
}

function spendMaterials(inv, req) {
  for (const [m, qty] of Object.entries(req || {})) {
    inv[m] = Math.max(0, (inv[m] || 0) - qty);
  }
}

function formatMissingMaterials(inv, req) {
  const miss = [];
  for (const [m, qty] of Object.entries(req || {})) {
    const have = inv[m] || 0;
    if (have < qty) {
      const name = WFS.MATERIALS[m] ? WFS.MATERIALS[m].name : m;
      miss.push(`${name} (${have}/${qty})`);
    }
  }
  return miss.join(", ");
}

// Distribute added fish into a connected pond cluster (prefers preferredKey first)
function addFishToCluster(cluster, count, preferredKey = "") {
  let left = count;
  const maxPerTile = WFS.WFS_CONFIG.fishPerHole;
  const ordered = cluster.tiles.slice();
  if (preferredKey) {
    ordered.sort((a, b) => (a.key === preferredKey ? -1 : b.key === preferredKey ? 1 : 0));
  }
  for (const t of ordered) {
    if (left <= 0) break;
    const room = Math.max(0, maxPerTile - (t.data.fish || 0));
    if (room > 0) {
      const put = Math.min(left, room);
      t.data.fish = (t.data.fish || 0) + put;
      left -= put;
    }
  }
  // Fallback if cluster still has capacity due to uneven distribution
  for (const t of ordered) {
    if (left <= 0) break;
    t.data.fish = (t.data.fish || 0) + left;
    left = 0;
  }
  return count - left;
}

// Remove N fish from a connected pond cluster
function removeFishFromCluster(cluster, count) {
  let left = count;
  for (const t of cluster.tiles) {
    if (left <= 0) break;
    const cur = t.data.fish || 0;
    if (cur > 0) {
      const take = Math.min(left, cur);
      t.data.fish = cur - take;
      left -= take;
    }
  }
  return count - left;
}

export function attachWFS(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  let nextSessionId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  // --- GLOBAL MULTIPLAYER 3D TOWN INSTANCES (MAX 10 PER INSTANCE, AUTO-PRUNE COPIES) ---
  const townInstances = new Map();
  for (const zId of Object.keys(WFS.TOWN_ZONES)) {
    const instMap = new Map();
    instMap.set(1, new Set());
    townInstances.set(zId, instMap);
  }

  function leaveTownZone(s) {
    if (s.location !== "town" || !s.townZone) return;
    const zMap = townInstances.get(s.townZone);
    if (zMap) {
      const set = zMap.get(s.townInstanceId);
      if (set) {
        set.delete(s.id);
        if (s.townInstanceId !== 1 && set.size === 0) zMap.delete(s.townInstanceId);
      }
    }
    s.townZone = null;
    s.townInstanceId = 0;
  }

  function joinTownZone(s, zoneId) {
    const zSpec = WFS.TOWN_ZONES[zoneId];
    if (!zSpec) return false;
    leaveTownZone(s);

    const zMap = townInstances.get(zoneId);
    const maxCap = WFS.WFS_CONFIG.maxTownInstancePlayers || 10;
    const sortedIds = Array.from(zMap.keys()).sort((a, b) => a - b);

    let chosenId = null;
    for (const id of sortedIds) {
      if (zMap.get(id).size < maxCap) { chosenId = id; break; }
    }
    if (chosenId === null) {
      chosenId = 2;
      while (zMap.has(chosenId)) chosenId++;
      zMap.set(chosenId, new Set());
    }

    zMap.get(chosenId).add(s.id);
    s.location = "town";
    s.inHouse = false;
    s.inTractor = false;
    s.tractorSpeed = 0;
    s.townZone = zoneId;
    s.townInstanceId = chosenId;
    s.tx = zSpec.spawnX + (Math.random() - 0.5) * 32;
    s.tz = zSpec.spawnZ + (Math.random() - 0.5) * 14;
    s.angle = -Math.PI * 0.5;
    return true;
  }

  function getTownZoneCounts() {
    const out = {};
    for (const [zId, zMap] of townInstances.entries()) {
      let total = 0;
      for (const set of zMap.values()) total += set.size;
      out[zId] = { players: total, instances: zMap.size };
    }
    return out;
  }

  function markDirty() { saveDirty = true; }

  // --- POSTGRESQL PERSISTENCE ---
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const list = [];
      for (const acc of accounts.values()) list.push(acc);
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [WFS_DB_KEY, JSON.stringify({ version: 2, accounts: list })]
      );
    } catch (e) {
      console.error("[WFS] DB save error:", e.message);
    } finally {
      saveInFlight = false;
    }
  }

  function checkInactivityWipe(acc, now = Date.now()) {
    if (!acc || !acc.lastActiveAt) return false;
    if ((now - acc.lastActiveAt) <= INACTIVITY_MS) return false;
    acc.farm = createFreshFarmState(now);
    reapplyPaidLedger(acc.farm, acc.paidLedger);
    acc.lastActiveAt = now;
    acc.wasInactivityWiped = true;
    markDirty();
    return true;
  }

  async function loadAllFromDb() {
    if (!db) return;
    try {
      const res = await db.query("SELECT value FROM kvstore WHERE id = $1", [WFS_DB_KEY]);
      if (res.rowCount === 0) return;
      const parsed = JSON.parse(res.rows[0].value);
      const now = Date.now();
      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const base = createFreshFarmState(now);
        const f = Object.assign(base, a.farm || {});
        f.housePos = (a.farm && a.farm.housePos && Number.isFinite(a.farm.housePos.x))
          ? { x: a.farm.housePos.x, z: a.farm.housePos.z }
          : { ...base.housePos };
        f.licenses = Object.assign(base.licenses, a.farm?.licenses || {});
        f.tools = Object.assign(base.tools, a.farm?.tools || {});
        f.materials = Object.assign(base.materials, a.farm?.materials || {});
        f.feeds = Object.assign(base.feeds, a.farm?.feeds || {});
        f.baits = Object.assign(base.baits, a.farm?.baits || {});
        f.holes = (a.farm && a.farm.holes && typeof a.farm.holes === "object") ? a.farm.holes : {};
        f.liveFish = Math.max(0, Number(a.farm?.liveFish) || 0);
        f.stand = Object.assign(base.stand, a.farm?.stand || {});
        f.tractor = Object.assign(base.tractor, a.farm?.tractor || {});
        f.tractor.attachments = Object.assign(base.tractor.attachments, a.farm?.tractor?.attachments || {});

        // Migrate any old fixed-structure pond fish into liveFish inventory!
        const oldPond = a.farm?.structures?.pond;
        if (oldPond && oldPond.count > 0) {
          f.liveFish += oldPond.count;
        }

        // Normalize placeable livestock structures (auto-place legacy level > 0 saves at their old spot)
        const cleanStructs = {};
        for (const [sid, stSpec] of Object.entries(WFS.STRUCTURES)) {
          const loaded = a.farm?.structures?.[sid] || {};
          const merged = Object.assign({ ...base.structures[sid] }, loaded);
          if (merged.level > 0 && loaded.placed === undefined) {
            merged.placed = true;
            merged.x = stSpec.defaultPos.x;
            merged.z = stSpec.defaultPos.z;
          }
          cleanStructs[sid] = merged;
        }
        f.structures = cleanStructs;

        const accObj = {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          appearance: normalizeAppearance(a.appearance),
          paidLedger: Array.isArray(a.paidLedger) ? a.paidLedger : [],
          lastActiveAt: Number(a.lastActiveAt) || now,
          wasInactivityWiped: Boolean(a.wasInactivityWiped),
          farm: f
        };
        checkInactivityWipe(accObj, now);
        accounts.set(accObj.nameLower, accObj);
      }
      console.log(`[WFS] Loaded ${accounts.size} farm instance(s) from PostgreSQL.`);
    } catch (e) {
      console.error("[WFS] DB load error:", e.message);
    }
  }

  if (db) {
    setTimeout(() => loadAllFromDb(), 1800);
  }

  // --- ISOLATED HTTP ROUTES ---
  app.get("/wfs", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/wfs/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/wfs/worldGen.js", (req, res) => res.sendFile(path.join(__dirname, "worldGen.js")));
  app.get("/wfs/health", (req, res) => {
    res.json({
      status: "ok",
      game: "Web Farmer Simulation",
      online: sessions.size,
      totalFarms: accounts.size,
      towns: getTownZoneCounts(),
      tod: getTimeOfDay()
    });
  });

  // --- SAFE MULTI-PATH WEBSOCKET UPGRADE ROUTING (COEXISTS WITH /sc2d/ws) ---
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/wfs/ws") {
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  function requireInTownZone(s, expectedZone) {
    if (s.location === "town" && s.townZone === expectedZone) return true;
    const zName = WFS.TOWN_ZONES[expectedZone]?.name || expectedZone;
    sendJson(s.ws, {
      type: "toast",
      text: `🚶 Walk out your gate and visit ${zName} in 3D to do that!`,
      color: "#f5b319"
    });
    return false;
  }

  // --- IDLE FARM SIMULATION (CROPS, LIVESTOCK, CONNECTED POND BREEDING & NPC STAND) ---
  function simulateFarmIdle(farm, now, liveSession = null) {
    const lastAt = farm.lastSimAt || now;
    const elapsedMs = Math.max(0, Math.min(7 * 24 * 3600 * 1000, now - lastAt));
    if (elapsedMs < 200) return false;
    const dtSec = elapsedMs / 1000;
    farm.lastSimAt = now;
    let changed = false;

    // 1. Crop growth
    for (const tile of Object.values(farm.tiles)) {
      if (!tile || !tile.crop || tile.progress >= 1) continue;
      const spec = WFS.CROPS[tile.crop];
      if (!spec) continue;
      if (tile.watered) {
        const inc = dtSec / spec.growSec;
        const next = Math.min(1, (tile.progress || 0) + inc);
        if (next !== tile.progress) { tile.progress = next; changed = true; }
      } else if ((tile.progress || 0) < 0.5) {
        const inc = (dtSec * 0.4) / spec.growSec;
        const next = Math.min(0.5, (tile.progress || 0) + inc);
        if (next !== tile.progress) { tile.progress = next; changed = true; }
      }
    }

    // 2. Livestock pens (Coop, Pig Pen, Barn — only active once placed on farm!)
    for (const [sid, stState] of Object.entries(farm.structures)) {
      const stSpec = WFS.STRUCTURES[sid];
      if (!stSpec || !stState || stState.level <= 0 || !stState.placed || stState.count <= 0) continue;
      const animal = WFS.ANIMALS[stSpec.animalType];
      const tierSpec = stSpec.tiers[stState.level - 1];
      if (!animal || !tierSpec) continue;

      const fedWindowMs = Math.max(0, Math.min(now, stState.fedUntil || 0) - lastAt);
      const fedSec = fedWindowMs / 1000;
      if (fedSec <= 0) continue;

      if (animal.produceId && animal.produceSec > 0) {
        stState.produceAccum = (stState.produceAccum || 0) + fedSec * Math.max(1, stState.count * 0.75);
        const maxReady = tierSpec.capacity * 4;
        if (stState.produceAccum >= animal.produceSec) {
          const made = Math.floor(stState.produceAccum / animal.produceSec);
          stState.produceAccum -= made * animal.produceSec;
          const nextReady = Math.min(maxReady, (stState.readyProduce || 0) + made);
          if (nextReady !== stState.readyProduce) { stState.readyProduce = nextReady; changed = true; }
        }
      }

      if (stState.count >= 2 && stState.count < tierSpec.capacity && animal.breedSec > 0) {
        const pairs = Math.floor(stState.count / 2);
        stState.breedAccum = (stState.breedAccum || 0) + fedSec * Math.sqrt(pairs);
        if (stState.breedAccum >= animal.breedSec) {
          const babies = Math.floor(stState.breedAccum / animal.breedSec);
          stState.breedAccum -= babies * animal.breedSec;
          const added = Math.min(babies, tierSpec.capacity - stState.count);
          if (added > 0) {
            stState.count += added;
            changed = true;
            if (liveSession) {
              sendJson(liveSession.ws, {
                type: "toast",
                text: `🐾 ${added} new ${animal.name}(s) bred in your ${stSpec.name}! (${stState.count}/${tierSpec.capacity})`,
                color: "#4ade80"
              });
            }
          }
        }
      }
    }

    // 3. Connected Shovel-Dug Fish Pond Clusters Breeding (requires full water + fed + >= 2 fish)
    const pondClusters = WFS.getAllPondClusters(farm.holes);
    const fishSpec = WFS.ANIMALS.fish;
    for (const cl of pondClusters) {
      if (!cl.isFull || cl.fish < 2 || cl.fish >= cl.fishCap) continue;
      const fedWindowMs = Math.max(0, Math.min(now, cl.fedUntil || 0) - lastAt);
      const fedSec = fedWindowMs / 1000;
      if (fedSec <= 0) continue;

      const rootTile = cl.tiles[0].data;
      const pairs = Math.floor(cl.fish / 2);
      rootTile.breedAccum = (rootTile.breedAccum || 0) + fedSec * Math.sqrt(pairs);
      if (rootTile.breedAccum >= fishSpec.breedSec) {
        const babies = Math.floor(rootTile.breedAccum / fishSpec.breedSec);
        rootTile.breedAccum -= babies * fishSpec.breedSec;
        const space = cl.fishCap - cl.fish;
        const toAdd = Math.min(babies, space);
        if (toAdd > 0) {
          addFishToCluster(cl, toAdd);
          changed = true;
          if (liveSession) {
            sendJson(liveSession.ws, {
              type: "toast",
              text: `🐟 ${toAdd} new fish bred in your pond! (${cl.fish + toAdd}/${cl.fishCap})`,
              color: "#38bdf8"
            });
          }
        }
      }
    }

    // 4. Roadside Farm Stand NPC customers
    const standTier = WFS.STAND_TIERS[farm.standLevel || 0] || WFS.STAND_TIERS[0];
    const intervalMs = standTier.npcIntervalSec * 1000;
    if (!farm.stand.nextNpcAt) farm.stand.nextNpcAt = now + intervalMs;

    let npcVisits = 0;
    let offlineEarned = 0;
    while (now >= farm.stand.nextNpcAt && npcVisits < 400) {
      farm.stand.nextNpcAt += intervalMs;
      npcVisits++;

      const availableIds = Object.keys(farm.stand.stock || {}).filter((id) => (farm.stand.stock[id] || 0) > 0 && WFS.ALL_PRODUCE[id]);
      if (availableIds.length === 0) {
        if (farm.stand.nextNpcAt < now) farm.stand.nextNpcAt = now + intervalMs;
        break;
      }

      const pickId = availableIds[Math.floor(Math.random() * availableIds.length)];
      const maxBuy = 1 + (farm.standLevel || 0);
      const qtyBought = Math.min(farm.stand.stock[pickId], 1 + Math.floor(Math.random() * maxBuy));
      const unitPrice = Math.round(WFS.ALL_PRODUCE[pickId].sellPrice * standTier.priceMult);
      const total = qtyBought * unitPrice;

      farm.stand.stock[pickId] -= qtyBought;
      if (farm.stand.stock[pickId] <= 0) delete farm.stand.stock[pickId];
      farm.stand.cashbox = (farm.stand.cashbox || 0) + total;
      offlineEarned += total;
      changed = true;

      if (liveSession && npcVisits <= 2) {
        sendJson(liveSession.ws, {
          type: "npc_sale",
          itemName: WFS.ALL_PRODUCE[pickId].name,
          qty: qtyBought,
          earned: total
        });
      }
    }

    if (liveSession && npcVisits > 2 && offlineEarned > 0) {
      sendJson(liveSession.ws, {
        type: "toast",
        text: `🛒 While you were away, NPCs bought $${offlineEarned} worth of produce at your Farm Stand!`,
        color: "#facc15"
      });
    }

    if (changed) markDirty();
    return changed;
  }

  function sendFullFarmSnapshot(session) {
    const acc = session.acc;
    const f = acc.farm;
    const now = Date.now();

    const tilesOut = {};
    for (const [k, t] of Object.entries(f.tiles)) {
      tilesOut[k] = {
        t: t.tilled ? 1 : 0,
        c: t.crop || null,
        p: Math.round((t.progress || 0) * 1000) / 1000,
        w: t.watered ? 1 : 0
      };
    }

    const holesOut = {};
    for (const [k, h] of Object.entries(f.holes || {})) {
      holesOut[k] = {
        w: h.water || 0,
        f: h.fish || 0,
        fedSec: Math.max(0, Math.ceil(((h.fedUntil || 0) - now) / 1000))
      };
    }

    const structOut = {};
    for (const [sid, s] of Object.entries(f.structures)) {
      if (!WFS.STRUCTURES[sid]) continue;
      structOut[sid] = {
        level: s.level,
        placed: Boolean(s.placed),
        x: s.placed ? s.x : null,
        z: s.placed ? s.z : null,
        count: s.count,
        fedSec: Math.max(0, Math.ceil(((s.fedUntil || 0) - now) / 1000)),
        readyProduce: s.readyProduce || 0
      };
    }

    sendJson(session.ws, {
      type: "farm_sync",
      cash: f.cash,
      landLevel: f.landLevel,
      houseLevel: f.houseLevel,
      housePos: f.housePos,
      standLevel: f.standLevel,
      licenses: f.licenses,
      structures: structOut,
      tools: f.tools,
      water: f.water,
      materials: f.materials,
      seeds: f.seeds,
      feeds: f.feeds,
      baits: f.baits,
      liveFish: f.liveFish || 0,
      produce: f.produce,
      tiles: tilesOut,
      holes: holesOut,
      flattened: f.flattened,
      stand: { stock: f.stand.stock, cashbox: f.stand.cashbox },
      tractor: {
        owned: f.tractor.owned,
        attachments: f.tractor.attachments,
        equipped: f.tractor.equipped,
        bagLevel: f.tractor.bagLevel,
        bag: f.tractor.bag,
        bagCount: countBagTotal(f.tractor.bag),
        x: Math.round(f.tractor.x * 10) / 10,
        z: Math.round(f.tractor.z * 10) / 10,
        a: Math.round(f.tractor.angle * 1000) / 1000,
        workOn: Boolean(session.tractorWorkOn)
      },
      appearance: acc.appearance,
      paidCount: (acc.paidLedger || []).length,
      townCounts: getTownZoneCounts()
    });
  }

  // --- MOVEMENT BOUNDS & DYNAMIC BUILDING COLLISION ---
  function clampFarmPosition(session, entity, radius, isTractor) {
    const f = session.acc.farm;
    const tier = WFS.LAND_TIERS[f.landLevel] || WFS.LAND_TIERS[0];
    const ts = WFS.WFS_CONFIG.tileSize;
    const minX = tier.minX * ts + radius;
    const maxX = (tier.maxX + 1) * ts - radius;
    const minZ = tier.minZ * ts + radius;
    const maxZFarm = (tier.maxZ + 1) * ts - radius;

    const gateMinX = 14.9 * ts + radius;
    const gateMaxX = 17.1 * ts - radius;
    const inGateX = entity.x >= gateMinX && entity.x <= gateMaxX;

    if (!isTractor && inGateX && entity.z > maxZFarm - 8) {
      const roadMaxZ = WFS.FARM_LAYOUT.roadZMax * ts - radius;
      entity.z = Math.max(minZ, Math.min(roadMaxZ, entity.z));
      if (entity.z > (tier.maxZ + 1) * ts) entity.x = Math.max(minX, Math.min(maxX, entity.x));
      else entity.x = Math.max(gateMinX, Math.min(gateMaxX, entity.x));
    } else {
      entity.x = Math.max(minX, Math.min(maxX, entity.x));
      entity.z = Math.max(minZ, Math.min(maxZFarm, entity.z));
    }

    // Dynamic solid obstacles: House + every currently placed livestock structure
    const placedRects = WFS.getPlacedBuildingRects(f);
    for (const r of placedRects) {
      const ox = r.x * ts, oz = r.z * ts, ow = r.w * ts, oh = r.h * ts;
      const cx = Math.max(ox, Math.min(entity.x, ox + ow));
      const cz = Math.max(oz, Math.min(entity.z, oz + oh));
      const dx = entity.x - cx, dz = entity.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        const d = Math.sqrt(d2);
        if (d > 0.001) {
          entity.x += (dx / d) * (radius - d);
          entity.z += (dz / d) * (radius - d);
        } else {
          entity.z = oz + oh + radius;
        }
      }
    }
  }

  function clampTownPosition(s, zSpec) {
    const pad = 22;
    s.tx = Math.max(pad, Math.min(zSpec.w - pad, s.tx));
    s.tz = Math.max(pad, Math.min(zSpec.d - pad, s.tz));

    const ob = { x: zSpec.counterX - 66, z: zSpec.counterZ - 16, w: 132, h: 32 };
    const cx = Math.max(ob.x, Math.min(s.tx, ob.x + ob.w));
    const cz = Math.max(ob.z, Math.min(s.tz, ob.z + ob.h));
    const dx = s.tx - cx, dz = s.tz - cz;
    const d2 = dx * dx + dz * dz;
    const rad = 12;
    if (d2 < rad * rad) {
      const d = Math.sqrt(d2);
      if (d > 0.001) { s.tx += (dx / d) * (rad - d); s.tz += (dz / d) * (rad - d); }
      else s.tz = ob.z + ob.h + rad;
    }
  }

  // --- TRACTOR FRONT IMPLEMENT WORK ---
  function runTractorAttachment(session) {
    const f = session.acc.farm;
    const tr = f.tractor;
    if (!tr.owned || tr.equipped === "none" || !session.tractorWorkOn) return false;

    const att = WFS.TRACTOR_CATALOG.attachments[tr.equipped];
    if (!att) return false;

    const ts = WFS.WFS_CONFIG.tileSize;
    const fx = tr.x + Math.cos(tr.angle) * 28;
    const fz = tr.z + Math.sin(tr.angle) * 28;
    const rx = -Math.sin(tr.angle), rz = Math.cos(tr.angle);
    const offsets = att.widthTiles === 2 ? [-0.5, 0.5] : [-1, 0, 1];

    let dirty = false;
    let totalDroppedSeeds = 0;

    for (const off of offsets) {
      const wx = fx + rx * off * ts * 0.85;
      const wz = fz + rz * off * ts * 0.85;
      const { tx, tz } = WFS.worldToTile(wx, wz);

      if (!WFS.isTileInLandTier(tx, tz, f.landLevel)) continue;
      if (WFS.isTileBlockedByBuilding(tx, tz, f)) continue;
      const key = `${tx},${tz}`;
      if (f.holes && f.holes[key]) continue;

      const h = WFS.getEffectiveTileHeight(session.baseHeights, f.flattened, tx, tz);

      if (tr.equipped === "excavator") {
        if (h > 0.1) { f.flattened[key] = 1; dirty = true; }
      } else if (tr.equipped === "plow") {
        if (h <= WFS.WFS_CONFIG.hillThreshold && !f.tiles[key]?.tilled) {
          f.tiles[key] = { tilled: 1, crop: null, progress: 0, watered: 0, wateredCanLvl: 0 };
          dirty = true;
        }
      } else if (tr.equipped === "harvester") {
        const tile = f.tiles[key];
        if (tile && tile.crop && tile.progress >= 1) {
          const bagSpec = WFS.TRACTOR_CATALOG.bags[tr.bagLevel || 0] || WFS.TRACTOR_CATALOG.bags[0];
          const curBag = countBagTotal(tr.bag);
          const cropSpec = WFS.CROPS[tile.crop];
          if (cropSpec && curBag < bagSpec.capacity) {
            const take = Math.min(cropSpec.yieldQty, bagSpec.capacity - curBag);
            tr.bag[cropSpec.id] = (tr.bag[cropSpec.id] || 0) + take;
            const bonusSeeds = rollSeedDrops(tile.wateredCanLvl || 0);
            if (bonusSeeds > 0) {
              f.seeds[cropSpec.id] = (f.seeds[cropSpec.id] || 0) + bonusSeeds;
              totalDroppedSeeds += bonusSeeds;
            }
            delete f.tiles[key];
            dirty = true;
          } else if (curBag >= bagSpec.capacity && Date.now() - (session.lastBagWarnAt || 0) > 3500) {
            session.lastBagWarnAt = Date.now();
            sendJson(session.ws, { type: "toast", text: "🎒 Tractor Harvester Bag is FULL! Unload it [U] or buy a larger bag.", color: "#f5b319" });
          }
        }
      }
    }

    if (totalDroppedSeeds > 0) {
      sendJson(session.ws, { type: "toast", text: `🌱 Bonus! Harvest dropped +${totalDroppedSeeds} seed(s)!`, color: "#a3e635" });
    }
    if (dirty) markDirty();
    return dirty;
  }

  // --- MAIN TICK LOOP (20Hz) ---
  function serverTick() {
    if (sessions.size === 0) {
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      return;
    }

    const now = Date.now();
    const dt = 1 / TICK_RATE;

    for (const s of sessions.values()) {
      const f = s.acc.farm;
      s.acc.lastActiveAt = now;
      s.moveSpeed = 0;

      const fwd = (s.input.up ? 1 : 0) - (s.input.down ? 1 : 0);
      const strafe = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);

      if (s.location === "town" && s.townZone && WFS.TOWN_ZONES[s.townZone]) {
        const zSpec = WFS.TOWN_ZONES[s.townZone];
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const ca = s.input.camAngle;
          const dx = Math.cos(ca) * nf - Math.sin(ca) * ns;
          const dz = Math.sin(ca) * nf + Math.cos(ca) * ns;
          s.tx += dx * WALK_SPEED * dt; s.tz += dz * WALK_SPEED * dt;
          s.angle = Math.atan2(dz, dx);
          clampTownPosition(s, zSpec);
          s.moveSpeed = WALK_SPEED;
        } else {
          s.angle = s.input.camAngle;
        }
      } else if (s.location === "house") {
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const ca = s.input.camAngle;
          const dx = Math.cos(ca) * nf - Math.sin(ca) * ns;
          const dz = Math.sin(ca) * nf + Math.cos(ca) * ns;
          s.hx = Math.max(24, Math.min(HOUSE_INTERIOR.w - 24, s.hx + dx * WALK_SPEED * dt));
          s.hz = Math.max(24, Math.min(HOUSE_INTERIOR.h - 24, s.hz + dz * WALK_SPEED * dt));
          s.angle = Math.atan2(dz, dx);
          s.moveSpeed = WALK_SPEED;
        } else {
          s.angle = s.input.camAngle;
        }
      } else if (s.inTractor && f.tractor.owned) {
        const tr = f.tractor;
        const spec = WFS.TRACTOR_CATALOG.chassis;
        if (fwd > 0) s.tractorSpeed = Math.min(spec.maxSpeed, s.tractorSpeed + 190 * dt);
        else if (fwd < 0) s.tractorSpeed = Math.max(-spec.maxSpeed * 0.45, s.tractorSpeed - 170 * dt);
        else {
          const drag = 210 * dt;
          if (Math.abs(s.tractorSpeed) <= drag) s.tractorSpeed = 0;
          else s.tractorSpeed -= Math.sign(s.tractorSpeed) * drag;
        }
        if (strafe !== 0 && Math.abs(s.tractorSpeed) > 6) {
          tr.angle = wrapAngle(tr.angle + strafe * spec.turnSpeed * (s.tractorSpeed >= 0 ? 1 : -1) * dt);
        }
        tr.x += Math.cos(tr.angle) * s.tractorSpeed * dt;
        tr.z += Math.sin(tr.angle) * s.tractorSpeed * dt;
        clampFarmPosition(s, tr, 18, true);
        s.x = tr.x; s.z = tr.z; s.angle = tr.angle;
        s.moveSpeed = Math.abs(s.tractorSpeed);
        f.playerPos = { x: s.x, z: s.z, angle: s.angle };

        if (Math.abs(s.tractorSpeed) > 12 && runTractorAttachment(s)) s.farmDirty = true;
      } else {
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const ca = s.input.camAngle;
          const dx = Math.cos(ca) * nf - Math.sin(ca) * ns;
          const dz = Math.sin(ca) * nf + Math.cos(ca) * ns;
          s.x += dx * WALK_SPEED * dt; s.z += dz * WALK_SPEED * dt;
          s.angle = Math.atan2(dz, dx);
          clampFarmPosition(s, s, 10, false);
          s.moveSpeed = WALK_SPEED;
          f.playerPos = { x: s.x, z: s.z, angle: s.angle };
        } else {
          s.angle = s.input.camAngle;
        }
      }

      s.tickMod = (s.tickMod || 0) + 1;
      if (s.tickMod % 20 === 0) {
        if (simulateFarmIdle(f, now, s)) s.farmDirty = true;
      }
    }

    for (const s of sessions.values()) {
      const f = s.acc.farm;
      const curY = s.location === "farm"
        ? WFS.getEffectiveTileHeight(s.baseHeights, f.flattened, Math.floor(s.x / WFS.WFS_CONFIG.tileSize), Math.floor(s.z / WFS.WFS_CONFIG.tileSize))
        : 0;

      let peers = [];
      let instPop = 1;
      if (s.location === "town" && s.townZone) {
        const set = townInstances.get(s.townZone)?.get(s.townInstanceId);
        if (set) {
          instPop = set.size;
          for (const otherId of set) {
            if (otherId === s.id) continue;
            const op = sessions.get(otherId);
            if (!op) continue;
            peers.push({
              id: op.id, n: op.acc.name,
              x: Math.round(op.tx * 10) / 10, z: Math.round(op.tz * 10) / 10,
              a: Math.round(op.angle * 1000) / 1000, spd: Math.round(op.moveSpeed),
              app: op.acc.appearance
            });
          }
        }
      }

      sendJson(s.ws, {
        type: "frame",
        tod: getTimeOfDay(now),
        loc: s.location, zone: s.townZone || "", inst: s.townInstanceId || 0, instPop,
        x: Math.round((s.location === "town" ? s.tx : s.x) * 10) / 10,
        y: Math.round(curY * 10) / 10,
        z: Math.round((s.location === "town" ? s.tz : s.z) * 10) / 10,
        a: Math.round(s.angle * 1000) / 1000,
        spd: Math.round(s.moveSpeed),
        inH: s.location === "house" ? 1 : 0,
        hx: Math.round(s.hx * 10) / 10, hz: Math.round(s.hz * 10) / 10,
        inTr: s.inTractor ? 1 : 0,
        trx: Math.round(f.tractor.x * 10) / 10, trz: Math.round(f.tractor.z * 10) / 10,
        tra: Math.round(f.tractor.angle * 1000) / 1000, trSpd: Math.round(s.tractorSpeed || 0),
        peers
      });

      if (s.farmDirty) {
        s.farmDirty = false;
        sendFullFarmSnapshot(s);
      }
    }
  }

  function ensureLoop() {
    if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS);
  }

  function spawnSession(ws, acc) {
    const now = Date.now();
    const wiped = checkInactivityWipe(acc, now);

    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        leaveTownZone(oldS);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in from another tab"); } catch (e) {}
      }
    }

    const baseHeights = WFS.generateBaseTerrain(acc.nameLower);
    const sid = String(nextSessionId++);
    const session = {
      id: sid, ws, acc, baseHeights,
      location: "farm", townZone: null, townInstanceId: 0,
      x: acc.farm.playerPos?.x || WFS.tileToWorld(15, 29).x,
      z: acc.farm.playerPos?.z || WFS.tileToWorld(15, 29).z,
      tx: 220, tz: 280,
      angle: acc.farm.playerPos?.angle || -Math.PI * 0.5,
      moveSpeed: 0, inHouse: false,
      hx: HOUSE_INTERIOR.doorX, hz: HOUSE_INTERIOR.doorY - 18,
      inTractor: false, tractorSpeed: 0, tractorWorkOn: true,
      fishing: null, farmDirty: false,
      input: { up: false, down: false, left: false, right: false, camAngle: -Math.PI * 0.5 }
    };

    ws._wfsId = sid;
    sessions.set(sid, session);
    ensureLoop();

    simulateFarmIdle(acc.farm, now, session);
    acc.lastActiveAt = now;
    markDirty();

    sendJson(ws, { type: "auth_ok", name: acc.name, terrainSeed: acc.nameLower, houseInterior: HOUSE_INTERIOR });
    sendFullFarmSnapshot(session);

    if (wiped || acc.wasInactivityWiped) {
      acc.wasInactivityWiped = false;
      sendJson(ws, { type: "toast", text: "⚠ Your farm was inactive for over 30 days and reset. Any paid items were preserved!", color: "#f5b319" });
    } else {
      sendJson(ws, { type: "toast", text: `🌾 Welcome back, ${acc.name}! Press [B] to place/move buildings or buy a Shovel in Town to dig custom ponds.`, color: "#4ade80" });
    }
  }

  // --- WEBSOCKET HANDLERS ---
  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", tod: getTimeOfDay(), houseInterior: HOUSE_INTERIOR });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.type === "ping") { sendJson(ws, { type: "pong", t: msg.t }); return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
        if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Farmer name must be at least 3 characters." }); return; }
        if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." }); return; }
        const key = name.toLowerCase();
        if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "That farmer name is already registered. Switch to Sign In." }); return; }

        const now = Date.now();
        const acc = {
          name, nameLower: key, passHash: hashPassword(key, password),
          appearance: defaultAppearance(), paidLedger: [],
          lastActiveAt: now, wasInactivityWiped: false,
          farm: createFreshFarmState(now)
        };
        accounts.set(key, acc); markDirty(); saveAllToDb();
        spawnSession(ws, acc);
        return;
      }

      if (msg.type === "login") {
        const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
        const key = name.toLowerCase(), acc = accounts.get(key);
        if (!acc) { sendJson(ws, { type: "auth_error", message: "Farmer account not found. Click New Farmer to register." }); return; }
        if (acc.passHash !== hashPassword(key, password)) { sendJson(ws, { type: "auth_error", message: "Incorrect password." }); return; }
        spawnSession(ws, acc);
        return;
      }

      const s = sessions.get(ws._wfsId);
      if (!s) return;
      const f = s.acc.farm;
      const now = Date.now();

      if (msg.type === "input") {
        s.input.up = Boolean(msg.up); s.input.down = Boolean(msg.down);
        s.input.left = Boolean(msg.left); s.input.right = Boolean(msg.right);
        if (typeof msg.camAngle === "number" && Number.isFinite(msg.camAngle)) s.input.camAngle = msg.camAngle;
        return;
      }

      // TRAVEL BETWEEN FARM AND 3D GLOBAL TOWN ROOMS
      if (msg.type === "get_town_counts") { sendJson(ws, { type: "town_counts", townCounts: getTownZoneCounts() }); return; }

      if (msg.type === "travel_town") {
        const zoneId = String(msg.zoneId || ""), zSpec = WFS.TOWN_ZONES[zoneId];
        if (!zSpec) return;
        const ts = WFS.WFS_CONFIG.tileSize;
        const onRoad = s.location === "farm" && !s.inTractor && s.z >= (WFS.FARM_LAYOUT.roadZMin * ts - 18);
        if (s.location !== "town" && !onRoad) {
          sendJson(ws, { type: "toast", text: "🚶 Walk out your wooden gate onto the road to travel to Town!", color: "#f5b319" }); return;
        }
        if (joinTownZone(s, zoneId)) {
          sendJson(ws, { type: "sfx", k: "door" });
          sendJson(ws, { type: "toast", text: `🏛 Arrived at ${zSpec.name} (Room #${s.townInstanceId})! Walk to ${zSpec.npcName} [E].`, color: "#38bdf8" });
          sendFullFarmSnapshot(s);
        }
        return;
      }

      if (msg.type === "travel_farm") {
        if (s.location !== "town") return;
        leaveTownZone(s);
        s.location = "farm"; s.inHouse = false;
        const gatePos = WFS.tileToWorld(15.5, 30.8);
        s.x = gatePos.x; s.z = gatePos.z; s.angle = -Math.PI * 0.5;
        f.playerPos = { x: s.x, z: s.z, angle: s.angle };
        sendJson(ws, { type: "sfx", k: "door" });
        sendJson(ws, { type: "toast", text: "🌾 Returned to your private farm!", color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // DYNAMIC BUILDING PLACEMENT & RELOCATION (HOUSE/TRAILER, COOP, PIG PEN, BARN)
      if (msg.type === "place_building") {
        if (s.location !== "farm" || s.inTractor) return;
        const buildingId = String(msg.buildingId || "");
        const tx = parseInt(msg.tx, 10), tz = parseInt(msg.tz, 10);
        if (buildingId !== "house" && !WFS.STRUCTURES[buildingId]) return;
        if (buildingId !== "house" && (!f.structures[buildingId] || f.structures[buildingId].level <= 0)) {
          sendJson(ws, { type: "toast", text: "You haven't built that structure at City Hall yet!", color: "#f87171" }); return;
        }

        const check = WFS.canPlaceBuilding(f, s.baseHeights, buildingId, tx, tz);
        if (!check.ok) {
          sendJson(ws, { type: "toast", text: `❌ ${check.reason}`, color: "#f87171" }); return;
        }

        // Revert any empty tilled soil underneath the building back to grass!
        const sz = WFS.getBuildingSize(buildingId);
        for (let dz = 0; dz < sz.h; dz++) {
          for (let dx = 0; dx < sz.w; dx++) {
            const k = `${tx + dx},${tz + dz}`;
            if (f.tiles[k] && !f.tiles[k].crop) delete f.tiles[k];
          }
        }

        if (buildingId === "house") {
          f.housePos = { x: tx, z: tz };
          sendJson(ws, { type: "toast", text: `🏡 Moved ${WFS.HOUSE_TIERS[f.houseLevel].name} to (${tx}, ${tz})!`, color: "#4ade80" });
        } else {
          const st = f.structures[buildingId];
          const wasPlaced = Boolean(st.placed);
          st.placed = true; st.x = tx; st.z = tz;
          sendJson(ws, { type: "toast", text: `🏗 ${wasPlaced ? "Moved" : "Placed"} ${WFS.STRUCTURES[buildingId].name} at (${tx}, ${tz})!`, color: "#4ade80" });
        }

        // Safely push farmer & tractor outside the new footprint so nobody gets stuck!
        clampFarmPosition(s, s, 10, false);
        f.playerPos = { x: s.x, z: s.z, angle: s.angle };
        if (f.tractor.owned) clampFarmPosition(s, f.tractor, 18, true);

        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ENTER / EXIT TRAILER OR HOUSE (USES DYNAMIC housePos!)
      if (msg.type === "toggle_house") {
        if (s.inTractor || s.location === "town") return;
        const doorPos = WFS.getHouseDoorPos(f);
        if (s.location === "house") {
          s.location = "farm"; s.inHouse = false;
          s.x = doorPos.x; s.z = doorPos.z + 18;
          clampFarmPosition(s, s, 10, false);
          sendJson(ws, { type: "sfx", k: "door" });
        } else {
          if (Math.hypot(s.x - doorPos.x, s.z - doorPos.z) > 78) {
            sendJson(ws, { type: "toast", text: "Walk up to your front door to go inside.", color: "#f5b319" }); return;
          }
          s.location = "house"; s.inHouse = true;
          s.hx = HOUSE_INTERIOR.doorX; s.hz = HOUSE_INTERIOR.doorY - 18;
          sendJson(ws, { type: "sfx", k: "door" });
        }
        return;
      }

      // WARDROBE CUSTOMIZATION
      if (msg.type === "save_wardrobe") {
        if (s.location !== "house") { sendJson(ws, { type: "toast", text: "Use the Wardrobe inside your trailer/house!", color: "#f5b319" }); return; }
        s.acc.appearance = normalizeAppearance(msg.appearance);
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: "👕 New look saved in your wardrobe!", color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // REFILL WATERING CAN (DYNAMIC OUTDOOR FAUCET ON HOUSE OR INDOOR SINK!)
      if (msg.type === "refill_water") {
        if (s.location === "town") return;
        const canSpec = WFS.TOOLS.can[f.tools.can] || WFS.TOOLS.can[0];
        let nearTap = false;
        if (s.location === "house") {
          nearTap = Math.hypot(s.hx - HOUSE_INTERIOR.sinkX, s.hz - HOUSE_INTERIOR.sinkY) <= 85;
        } else {
          const tapW = WFS.getHouseFaucetPos(f);
          nearTap = Math.hypot(s.x - tapW.x, s.z - tapW.z) <= 78;
        }
        if (!nearTap) {
          sendJson(ws, { type: "toast", text: "Stand next to the faucet on your home or the indoor sink!", color: "#38bdf8" }); return;
        }
        f.water = canSpec.capacity;
        markDirty(); sendJson(ws, { type: "sfx", k: "water" });
        sendJson(ws, { type: "toast", text: `💧 Refilled ${canSpec.name} (${f.water}/${canSpec.capacity})!`, color: "#38bdf8" });
        sendFullFarmSnapshot(s);
        return;
      }

      // FARMING & SHOVEL TILE ACTIONS (TILL / PLANT / WATER / HARVEST / SHOVEL)
      if (msg.type === "farm_action") {
        if (s.location !== "farm" || s.inTractor) return;
        const action = String(msg.action || "");
        const tx = parseInt(msg.tx, 10), tz = parseInt(msg.tz, 10);
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) return;
        const tileW = WFS.tileToWorld(tx, tz);
        if (Math.hypot(s.x - tileW.x, s.z - tileW.z) > 120) {
          sendJson(ws, { type: "toast", text: "Walk closer to that tile!", color: "#f5b319" }); return;
        }

        const dirAngle = typeof msg.angle === "number" && Number.isFinite(msg.angle) ? msg.angle : s.input.camAngle;

        if (action === "shovel") {
          if ((f.tools.shovel || 0) <= 0) {
            sendJson(ws, { type: "toast", text: "🪓 Buy a Garden Shovel at the Hardware Shop in Town first!", color: "#f87171" }); return;
          }
          const key = `${tx},${tz}`;

          // Clicking an existing hole -> FILL IT IN & return its fish (plus any over-cap fish) to inventory!
          if (f.holes && f.holes[key]) {
            let returnedFish = f.holes[key].fish || 0;
            delete f.holes[key];

            // Re-check any neighboring connected pond sub-clusters in case capacity dropped below fish count
            const checkedRoots = new Set();
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = tx + dx, nz = tz + dz;
              if (!f.holes[`${nx},${nz}`]) continue;
              const sub = WFS.getPondCluster(f.holes, nx, nz);
              if (sub && !checkedRoots.has(sub.id)) {
                checkedRoots.add(sub.id);
                if (sub.fish > sub.fishCap) {
                  returnedFish += removeFishFromCluster(sub, sub.fish - sub.fishCap);
                }
              }
            }

            if (returnedFish > 0) {
              f.liveFish = (f.liveFish || 0) + returnedFish;
              sendJson(ws, { type: "toast", text: `🪓 Filled pond hole — ${returnedFish} fish returned safely to your Bag!`, color: "#38bdf8" });
            } else {
              sendJson(ws, { type: "toast", text: "🪓 Filled hole back into grass.", color: "#cbd5e1" });
            }
            markDirty(); sendJson(ws, { type: "sfx", k: "till" }); sendFullFarmSnapshot(s);
            return;
          }

          // Otherwise -> DIG A NEW 1x1 POND HOLE!
          if (!WFS.isTileInLandTier(tx, tz, f.landLevel)) {
            sendJson(ws, { type: "toast", text: "Expand your land at City Hall to dig there!", color: "#f87171" }); return;
          }
          if (WFS.isTileBlockedByBuilding(tx, tz, f)) {
            sendJson(ws, { type: "toast", text: "Cannot dig under a building, gate, or Roadside Stand!", color: "#f87171" }); return;
          }
          if (WFS.getEffectiveTileHeight(s.baseHeights, f.flattened, tx, tz) > WFS.WFS_CONFIG.hillThreshold) {
            sendJson(ws, { type: "toast", text: "⛰ Flatten this hill with the Tractor Dozer before digging a pond!", color: "#f5b319" }); return;
          }
          if (f.tiles[key]?.crop) {
            sendJson(ws, { type: "toast", text: "Cannot dig on top of a planted crop!", color: "#f87171" }); return;
          }

          if (f.tiles[key]) delete f.tiles[key];
          if (!f.holes) f.holes = {};
          f.holes[key] = { water: 0, fish: 0, fedUntil: 0, breedAccum: 0 };
          const cl = WFS.getPondCluster(f.holes, tx, tz);
          markDirty(); sendJson(ws, { type: "sfx", k: "till" });
          sendJson(ws, {
            type: "toast",
            text: `🕳 Dug pond hole! Connected pond: ${cl.size} tile(s) • Water: ${cl.water}/${cl.waterReq} (use Watering Can [3]).`,
            color: "#38bdf8"
          });
          sendFullFarmSnapshot(s);
          return;
        }

        if (action === "till") {
          const hoeSpec = WFS.TOOLS.hoe[f.tools.hoe] || WFS.TOOLS.hoe[0];
          const targets = getToolTargetTiles(tx, tz, hoeSpec.area, dirAngle);
          let count = 0, hitHill = false;
          for (const [cx, cz] of targets) {
            const k = `${cx},${cz}`;
            if (!WFS.isTileInLandTier(cx, cz, f.landLevel)) continue;
            if (WFS.isTileBlockedByBuilding(cx, cz, f)) continue;
            if (f.holes && f.holes[k]) continue;
            const h = WFS.getEffectiveTileHeight(s.baseHeights, f.flattened, cx, cz);
            if (h > WFS.WFS_CONFIG.hillThreshold) { hitHill = true; continue; }
            if (!f.tiles[k]?.tilled) {
              f.tiles[k] = { tilled: 1, crop: null, progress: 0, watered: 0, wateredCanLvl: 0 };
              count++;
            }
          }
          if (count > 0) { markDirty(); sendJson(ws, { type: "sfx", k: "till" }); sendFullFarmSnapshot(s); }
          else if (hitHill) sendJson(ws, { type: "toast", text: "⛰ Too steep! Level this hill with the Tractor Excavator Blade first.", color: "#f5b319" });
        }
        else if (action === "plant") {
          const seedId = String(msg.seedId || ""), cropSpec = WFS.CROPS[seedId];
          if (!cropSpec) return;
          if ((f.seeds[seedId] || 0) <= 0) { sendJson(ws, { type: "toast", text: `Out of ${cropSpec.name} seeds! Visit Seed, Feed & Bait Co. in Town.`, color: "#f87171" }); return; }
          const k = `${tx},${tz}`;
          if (!WFS.isTileInLandTier(tx, tz, f.landLevel) || WFS.isTileBlockedByBuilding(tx, tz, f) || (f.holes && f.holes[k])) return;
          const tile = f.tiles[k];
          if (!tile || !tile.tilled) { sendJson(ws, { type: "toast", text: "Till this soil with your Hoe [1] before planting!", color: "#f5b319" }); return; }
          if (tile.crop) { sendJson(ws, { type: "toast", text: "A crop is already growing on this tile.", color: "#f5b319" }); return; }

          f.seeds[seedId]--; tile.crop = seedId; tile.progress = 0;
          markDirty(); sendJson(ws, { type: "sfx", k: "plant" }); sendFullFarmSnapshot(s);
        }
        else if (action === "water") {
          const canSpec = WFS.TOOLS.can[f.tools.can] || WFS.TOOLS.can[0];
          if (f.water <= 0) { sendJson(ws, { type: "toast", text: "💧 Watering can is empty! Refill at your house faucet or indoor sink.", color: "#38bdf8" }); return; }

          // Pour water into a dug pond hole / connected pond cluster!
          const key = `${tx},${tz}`;
          if (f.holes && f.holes[key]) {
            const cl = WFS.getPondCluster(f.holes, tx, tz);
            if (cl.isFull) {
              sendJson(ws, { type: "toast", text: `💧 This pond is already full (${cl.water}/${cl.waterReq})!`, color: "#38bdf8" });
              return;
            }
            const maxPour = Math.min(f.water, Math.max(1, canSpec.area), cl.waterReq - cl.water);
            let poured = 0;
            const perTile = WFS.WFS_CONFIG.waterPerHole;
            for (const t of cl.tiles) {
              if (poured >= maxPour) break;
              const need = perTile - (t.data.water || 0);
              if (need > 0) {
                const add = Math.min(need, maxPour - poured);
                t.data.water = (t.data.water || 0) + add;
                poured += add;
              }
            }
            if (poured > 0) {
              f.water -= poured;
              const updated = WFS.getPondCluster(f.holes, tx, tz);
              markDirty(); sendJson(ws, { type: "sfx", k: "water" });
              sendJson(ws, {
                type: "toast",
                text: updated.isFull
                  ? `💧 Pond FULL (${updated.water}/${updated.waterReq})! Capacity: ${updated.fishCap} fish.`
                  : `💧 Poured +${poured} water into pond (${updated.water}/${updated.waterReq}).`,
                color: "#38bdf8"
              });
              sendFullFarmSnapshot(s);
            }
            return;
          }

          // Otherwise water tilled crops
          const targets = getToolTargetTiles(tx, tz, canSpec.area, dirAngle);
          let watered = 0;
          for (const [cx, cz] of targets) {
            if (f.water <= 0) break;
            const tile = f.tiles[`${cx},${cz}`];
            if (tile && tile.tilled && !tile.watered) {
              tile.watered = 1; tile.wateredCanLvl = f.tools.can || 0;
              f.water--; watered++;
            }
          }
          if (watered > 0) { markDirty(); sendJson(ws, { type: "sfx", k: "water" }); sendFullFarmSnapshot(s); }
        }
        else if (action === "harvest") {
          const rakeSpec = WFS.TOOLS.rake[f.tools.rake] || WFS.TOOLS.rake[0];
          const targets = getToolTargetTiles(tx, tz, rakeSpec.area, dirAngle);
          let harvested = 0;
          const droppedByCrop = {};

          for (const [cx, cz] of targets) {
            const key = `${cx},${cz}`;
            const tile = f.tiles[key];
            if (tile && tile.crop && tile.progress >= 1) {
              const spec = WFS.CROPS[tile.crop];
              if (spec) {
                f.produce[spec.id] = (f.produce[spec.id] || 0) + spec.yieldQty;
                harvested += spec.yieldQty;
                const seedDrop = rollSeedDrops(tile.wateredCanLvl || 0);
                if (seedDrop > 0) {
                  f.seeds[spec.id] = (f.seeds[spec.id] || 0) + seedDrop;
                  droppedByCrop[spec.name] = (droppedByCrop[spec.name] || 0) + seedDrop;
                }
              }
              delete f.tiles[key];
            }
          }
          if (harvested > 0) {
            markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
            const dropSummary = Object.entries(droppedByCrop).map(([n, q]) => `+${q} ${n} seed${q > 1 ? "s" : ""}`).join(", ");
            sendJson(ws, {
              type: "toast",
              text: dropSummary ? `🌾 Harvested ${harvested} produce & found ${dropSummary}!` : `🌾 Harvested ${harvested} produce! Stock it on your Roadside Stand to sell.`,
              color: dropSummary ? "#a3e635" : "#4ade80"
            });
            sendFullFarmSnapshot(s);
          }
        }
        return;
      }

      // CUSTOM POND MANAGEMENT: RELEASE LIVE FISH FROM INVENTORY & FEED CONNECTED POND
      if (msg.type === "stock_pond") {
        if (s.location !== "farm" || s.inTractor) return;
        const tx = parseInt(msg.tx, 10), tz = parseInt(msg.tz, 10);
        const qty = Math.max(1, parseInt(msg.qty, 10) || 1);
        const tileW = WFS.tileToWorld(tx, tz);
        if (Math.hypot(s.x - tileW.x, s.z - tileW.z) > 135) {
          sendJson(ws, { type: "toast", text: "Walk closer to that pond to release fish!", color: "#38bdf8" }); return;
        }
        const cl = WFS.getPondCluster(f.holes, tx, tz);
        if (!cl) return;
        if (!cl.isFull) {
          sendJson(ws, { type: "toast", text: `💧 Fill this entire connected pond with water first (${cl.water}/${cl.waterReq})!`, color: "#38bdf8" }); return;
        }
        if ((f.liveFish || 0) <= 0) {
          sendJson(ws, { type: "toast", text: "No live fish in your Bag! Buy Fish Fry at the Animal Market in Town.", color: "#f5b319" }); return;
        }
        const space = cl.fishCap - cl.fish;
        if (space <= 0) {
          sendJson(ws, { type: "toast", text: `🐟 This pond is full (${cl.fish}/${cl.fishCap})! Dig & fill more connected tiles to expand it.`, color: "#f5b319" }); return;
        }
        const toPut = Math.min(qty, f.liveFish, space);
        addFishToCluster(cl, toPut, `${tx},${tz}`);
        f.liveFish -= toPut;
        markDirty(); sendJson(ws, { type: "sfx", k: "splash" });
        sendJson(ws, { type: "toast", text: `🐟 Released ${toPut} fish into pond! (${cl.fish + toPut}/${cl.fishCap})`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "feed_pond") {
        if (s.location !== "farm") return;
        const tx = parseInt(msg.tx, 10), tz = parseInt(msg.tz, 10);
        const cl = WFS.getPondCluster(f.holes, tx, tz);
        if (!cl || !cl.isFull) return;
        if (cl.fish <= 0) { sendJson(ws, { type: "toast", text: "Release live fish into this pond first!", color: "#f5b319" }); return; }
        if ((f.feeds.fish_feed || 0) <= 0) { sendJson(ws, { type: "toast", text: "No Pond Fish Pellets! Buy feed at Seed, Feed & Bait Co. in Town.", color: "#f87171" }); return; }

        f.feeds.fish_feed--;
        const nextFed = Math.min(now + FEED_MAX_BUFFER_MS, Math.max(now, cl.fedUntil || now) + FEED_DURATION_MS);
        for (const t of cl.tiles) t.data.fedUntil = nextFed;
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: `🐟 Fed all ${cl.fish} fish in this connected pond! Keep ≥2 fed to breed.`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ROADSIDE FARM STAND
      if (msg.type === "stand_stock") {
        if (s.location !== "farm") return;
        const itemId = String(msg.itemId || ""), qty = Math.max(1, parseInt(msg.qty, 10) || 1);
        if (!WFS.ALL_PRODUCE[itemId]) return;
        const have = f.produce[itemId] || 0; if (have <= 0) return;

        const standTier = WFS.STAND_TIERS[f.standLevel || 0] || WFS.STAND_TIERS[0];
        const curStock = f.stand.stock[itemId] || 0;
        if (curStock === 0 && countStandStockSlots(f.stand.stock) >= standTier.slots) {
          sendJson(ws, { type: "toast", text: `Stand display slots full (${standTier.slots}/${standTier.slots})!`, color: "#f5b319" }); return;
        }
        const add = Math.min(have, qty, Math.max(0, standTier.maxStack - curStock));
        if (add <= 0) { sendJson(ws, { type: "toast", text: `Max stack (${standTier.maxStack}) reached.`, color: "#f5b319" }); return; }
        f.produce[itemId] -= add;
        if (f.produce[itemId] <= 0) delete f.produce[itemId];
        f.stand.stock[itemId] = curStock + add;
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "stand_unstock") {
        if (s.location !== "farm") return;
        const itemId = String(msg.itemId || ""), qty = f.stand.stock[itemId] || 0;
        if (qty <= 0) return;
        delete f.stand.stock[itemId];
        f.produce[itemId] = (f.produce[itemId] || 0) + qty;
        markDirty(); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "stand_collect") {
        if (s.location !== "farm") return;
        const amt = f.stand.cashbox || 0;
        if (amt <= 0) { sendJson(ws, { type: "toast", text: "Stand cashbox is empty.", color: "#94a3b8" }); return; }
        f.cash += amt; f.stand.cashbox = 0;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `💰 Collected +$${amt} from your Roadside Farm Stand!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ANIMAL PENS (COOP, PIG PEN, BARN)
      if (msg.type === "feed_structure") {
        if (s.location !== "farm") return;
        const sid = String(msg.structureId || ""), stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState || stState.level <= 0 || !stState.placed) return;
        if (stState.count <= 0) { sendJson(ws, { type: "toast", text: `Buy ${stSpec.animalType}s at the Animal Market in Town first!`, color: "#f5b319" }); return; }
        const animal = WFS.ANIMALS[stSpec.animalType];
        if ((f.feeds[animal.feedType] || 0) <= 0) {
          sendJson(ws, { type: "toast", text: `No ${WFS.FEEDS[animal.feedType]?.name}! Visit Seed, Feed & Bait Co. in Town.`, color: "#f87171" }); return;
        }
        f.feeds[animal.feedType]--;
        stState.fedUntil = Math.min(now + FEED_MAX_BUFFER_MS, Math.max(now, stState.fedUntil || now) + FEED_DURATION_MS);
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: `🌾 Fed your ${stSpec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "collect_structure") {
        if (s.location !== "farm") return;
        const sid = String(msg.structureId || ""), stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState || stState.level <= 0 || !stState.placed) return;
        const animal = WFS.ANIMALS[stSpec.animalType], qty = stState.readyProduce || 0;
        if (!animal.produceId || qty <= 0) { sendJson(ws, { type: "toast", text: "Nothing ready to collect yet — keep them fed!", color: "#94a3b8" }); return; }
        stState.readyProduce = 0;
        f.produce[animal.produceId] = (f.produce[animal.produceId] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
        sendJson(ws, { type: "toast", text: `🧺 Collected ${qty}x ${animal.produceName}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // FISHING MINIGAME IN ANY CONNECTED CUSTOM POND CLUSTER
      if (msg.type === "fish_start") {
        if (s.location !== "farm" || s.inTractor) return;
        if (f.tools.rod <= 0) { sendJson(ws, { type: "toast", text: "Buy a Fishing Rod at the Hardware Shop in Town first!", color: "#f87171" }); return; }

        let targetTx = parseInt(msg.tx, 10), targetTz = parseInt(msg.tz, 10);
        if (!Number.isFinite(targetTx) || !Number.isFinite(targetTz) || !f.holes?.[`${targetTx},${targetTz}`]) {
          // Find nearest dug pond tile within 135 units
          let bestD = 135;
          for (const key of Object.keys(f.holes || {})) {
            const [hx, hz] = key.split(",").map(Number);
            const w = WFS.tileToWorld(hx, hz);
            const d = Math.hypot(s.x - w.x, s.z - w.z);
            if (d <= bestD) { bestD = d; targetTx = hx; targetTz = hz; }
          }
        }
        const cl = (Number.isFinite(targetTx) && Number.isFinite(targetTz)) ? WFS.getPondCluster(f.holes, targetTx, targetTz) : null;
        if (!cl) { sendJson(ws, { type: "toast", text: "Walk up to one of your filled ponds to cast your line!", color: "#38bdf8" }); return; }
        if (!cl.isFull) { sendJson(ws, { type: "toast", text: `💧 Fill this pond with water first (${cl.water}/${cl.waterReq})!`, color: "#38bdf8" }); return; }
        if (cl.fish <= 0) { sendJson(ws, { type: "toast", text: "🐟 This pond has no fish! Release live fish from your Bag into it.", color: "#f5b319" }); return; }

        // Confirm player is near at least one tile of the cluster
        let nearCl = false;
        for (const t of cl.tiles) {
          const w = WFS.tileToWorld(t.tx, t.tz);
          if (Math.hypot(s.x - w.x, s.z - w.z) <= 135) { nearCl = true; break; }
        }
        if (!nearCl) { sendJson(ws, { type: "toast", text: "Walk closer to the water's edge to cast!", color: "#38bdf8" }); return; }

        const baitId = String(msg.baitId || "none");
        let baitSpec = null;
        if (baitId !== "none" && WFS.BAITS[baitId] && (f.baits[baitId] || 0) > 0) {
          baitSpec = WFS.BAITS[baitId]; f.baits[baitId]--; markDirty();
        }
        const rodSpec = WFS.TOOLS.rod[f.tools.rod] || WFS.TOOLS.rod[1];
        const minS = baitSpec ? baitSpec.biteMinSec : 7.5;
        const maxS = baitSpec ? baitSpec.biteMaxSec : 11.5;
        const biteDelayMs = Math.round((minS + Math.random() * (maxS - minS)) * 1000);

        const rareBoost = baitSpec ? baitSpec.rareBoost : 0;
        const roll = Math.random();
        let speciesId = "tilapia";
        if (roll < 0.08 + rareBoost * 0.45) speciesId = "koi";
        else if (roll < 0.25 + rareBoost * 0.85) speciesId = "bass";
        else if (roll < 0.55 + rareBoost * 0.65) speciesId = "catfish";

        const sp = WFS.FISH_SPECIES[speciesId];
        s.fishing = { speciesId, startedAt: now, biteAt: now + biteDelayMs, pondTx: targetTx, pondTz: targetTz };
        sendFullFarmSnapshot(s);
        sendJson(ws, {
          type: "fish_bite_plan",
          biteDelayMs, speciesId, speciesName: sp.name, fishSpeed: sp.speed, fishColor: sp.color,
          circleScale: rodSpec.circleScale, drainMult: rodSpec.drainMult
        });
        return;
      }

      if (msg.type === "fish_result") {
        const fs = s.fishing; s.fishing = null;
        if (!fs || !msg.success) { sendJson(ws, { type: "toast", text: "🐟 The fish slipped off the hook!", color: "#f87171" }); return; }
        const cl = WFS.getPondCluster(f.holes, fs.pondTx, fs.pondTz);
        if (now < fs.biteAt - 800 || !cl || cl.fish <= 0) return;

        removeFishFromCluster(cl, 1);
        const rem = cl.fish - 1;
        f.produce[fs.speciesId] = (f.produce[fs.speciesId] || 0) + 1;
        markDirty();
        const sp = WFS.FISH_SPECIES[fs.speciesId];
        sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎣 Caught a ${sp.name} (worth $${sp.sellPrice})! Fish left in pond: ${rem}.`, color: "#4ade80" });
        if (rem === 1) sendJson(ws, { type: "toast", text: "⚠ Only 1 fish left in this pond — keep ≥2 fed so they breed!", color: "#f5b319" });
        sendFullFarmSnapshot(s);
        return;
      }

      // UNIVERSAL TRACTOR CONTROLS
      if (msg.type === "toggle_tractor") {
        if (s.location !== "farm" || !f.tractor.owned) return;
        if (s.inTractor) {
          s.inTractor = false; s.tractorSpeed = 0;
          s.x = f.tractor.x + Math.cos(f.tractor.angle - Math.PI * 0.5) * 32;
          s.z = f.tractor.z + Math.sin(f.tractor.angle - Math.PI * 0.5) * 32;
          clampFarmPosition(s, s, 10, false);
          sendJson(ws, { type: "sfx", k: "door" });
        } else {
          if (Math.hypot(s.x - f.tractor.x, s.z - f.tractor.z) > 76) {
            sendJson(ws, { type: "toast", text: "Walk closer to your Tractor to climb in!", color: "#f5b319" }); return;
          }
          s.inTractor = true; s.tractorSpeed = 0;
          sendJson(ws, { type: "sfx", k: "door" });
        }
        return;
      }

      if (msg.type === "toggle_tractor_work") {
        if (!f.tractor.owned) return;
        s.tractorWorkOn = !s.tractorWorkOn;
        sendJson(ws, { type: "toast", text: `🚜 Tractor Front Implement: ${s.tractorWorkOn ? "ENGAGED (ON)" : "DISENGAGED (OFF)"}`, color: s.tractorWorkOn ? "#4ade80" : "#94a3b8" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "equip_attachment") {
        if (!f.tractor.owned) return;
        const attId = String(msg.attachmentId || "none");
        if (attId !== "none" && !f.tractor.attachments[attId]) {
          sendJson(ws, { type: "toast", text: "You don't own that tractor attachment yet!", color: "#f87171" }); return;
        }
        f.tractor.equipped = attId;
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: attId === "none" ? "🚜 Detached front implement." : `🚜 Mounted ${WFS.TRACTOR_CATALOG.attachments[attId].name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "unload_tractor") {
        if (!f.tractor.owned || s.location !== "farm") return;
        const tot = countBagTotal(f.tractor.bag);
        if (tot <= 0) { sendJson(ws, { type: "toast", text: "Tractor rear bag is empty.", color: "#94a3b8" }); return; }
        for (const [k, q] of Object.entries(f.tractor.bag)) if (q > 0) f.produce[k] = (f.produce[k] || 0) + q;
        f.tractor.bag = {};
        markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
        sendJson(ws, { type: "toast", text: `🎒 Unloaded ${tot} crops from Tractor bag!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ==================== 3D TOWN STORES & CITY HALL (STRICT LOCATION CHECK) ====================
      if (msg.type === "buy_material") {
        if (!requireInTownZone(s, "materials")) return;
        const id = String(msg.itemId || ""), qty = Math.max(1, Math.min(50, parseInt(msg.qty, 10) || 1));
        const spec = WFS.MATERIALS[id]; if (!spec) return;
        const cost = spec.price * qty;
        if (f.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}).`, color: "#f87171" }); return; }
        f.cash -= cost; f.materials[id] = (f.materials[id] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_seed") {
        if (!requireInTownZone(s, "supplies")) return;
        const id = String(msg.itemId || ""), qty = Math.max(1, Math.min(50, parseInt(msg.qty, 10) || 1));
        const spec = WFS.CROPS[id]; if (!spec) return;
        const cost = spec.seedPrice * qty;
        if (f.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}).`, color: "#f87171" }); return; }
        f.cash -= cost; f.seeds[id] = (f.seeds[id] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_feed") {
        if (!requireInTownZone(s, "supplies")) return;
        const id = String(msg.itemId || ""), spec = WFS.FEEDS[id]; if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.feeds[id] = (f.feeds[id] || 0) + spec.amount;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_bait") {
        if (!requireInTownZone(s, "supplies")) return;
        const id = String(msg.itemId || ""), spec = WFS.BAITS[id]; if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.baits[id] = (f.baits[id] || 0) + spec.amount;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_animal") {
        if (!requireInTownZone(s, "animals")) return;
        const id = String(msg.animalId || ""), spec = WFS.ANIMALS[id]; if (!spec) return;

        // Live Pond Fish Fry -> goes to inventory (liveFish), requires Permit + at least 1 FULL dug pond!
        if (id === "fish") {
          if (!f.licenses.pond) {
            sendJson(ws, { type: "toast", text: `Buy the ${WFS.LICENSES.pond.name} at City Hall first!`, color: "#f87171" }); return;
          }
          const hasFullPond = WFS.getAllPondClusters(f.holes).some((c) => c.isFull);
          if (!hasFullPond) {
            sendJson(ws, { type: "toast", text: "🕳 Dig a pond hole with the Shovel and fill it with water BEFORE buying fish!", color: "#f5b319" }); return;
          }
          if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
          f.cash -= spec.price;
          f.liveFish = (f.liveFish || 0) + (spec.qtyPerBuy || 3);
          markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
          sendJson(ws, { type: "toast", text: `🐟 Bought ${spec.qtyPerBuy || 3} Live Fish Fry (Bag: ${f.liveFish})! Walk to any filled pond on your farm to release them.`, color: "#38bdf8" });
          sendFullFarmSnapshot(s);
          return;
        }

        const stSpec = WFS.STRUCTURES[spec.structure], stState = f.structures[spec.structure];
        if (!stSpec || !f.licenses[stSpec.license]) { sendJson(ws, { type: "toast", text: `You need the ${WFS.LICENSES[stSpec.license].name} from City Hall first!`, color: "#f87171" }); return; }
        if (!stState || stState.level <= 0) { sendJson(ws, { type: "toast", text: `Build your ${stSpec.name} at City Hall before buying animals!`, color: "#f87171" }); return; }
        const cap = stSpec.tiers[stState.level - 1].capacity;
        if (stState.count >= cap) { sendJson(ws, { type: "toast", text: `Your ${stSpec.name} is full (${stState.count}/${cap})!`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }

        f.cash -= spec.price;
        stState.count = Math.min(cap, stState.count + 1);
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        const placeHint = stState.placed ? "" : " (Remember to place the pen on your farm with [B]!)";
        sendJson(ws, { type: "toast", text: `🐾 Bought ${spec.name}! (${stState.count}/${cap} in ${stSpec.name})${placeHint}`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_tool") {
        if (!requireInTownZone(s, "tools")) return;
        const kind = String(msg.kind || ""), list = WFS.TOOLS[kind];
        if (!list) return;
        const nextLvl = (f.tools[kind] || 0) + 1, spec = list[nextLvl];
        if (!spec) { sendJson(ws, { type: "toast", text: "Already at maximum tool tier!", color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.tools[kind] = nextLvl;
        if (kind === "can") f.water = spec.capacity;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🛠 Bought ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_tractor") {
        if (!requireInTownZone(s, "tools") || f.tractor.owned) return;
        const price = WFS.TRACTOR_CATALOG.chassis.price;
        if (f.cash < price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${price}).`, color: "#f87171" }); return; }
        f.cash -= price; f.tractor.owned = true;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: "🚜 Bought the GFN Universal Tractor! It is parked back at your farm.", color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_attachment") {
        if (!requireInTownZone(s, "tools")) return;
        if (!f.tractor.owned) { sendJson(ws, { type: "toast", text: "Buy the Universal Tractor first!", color: "#f87171" }); return; }
        const id = String(msg.attachmentId || ""), spec = WFS.TRACTOR_CATALOG.attachments[id];
        if (!spec || f.tractor.attachments[id]) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.tractor.attachments[id] = true; f.tractor.equipped = id;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚜 Bought & mounted ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_tractor_bag") {
        if (!requireInTownZone(s, "tools") || !f.tractor.owned) return;
        const nextLvl = (f.tractor.bagLevel || 0) + 1, spec = WFS.TRACTOR_CATALOG.bags[nextLvl];
        if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.tractor.bagLevel = nextLvl;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎒 Upgraded Tractor Bag to ${spec.name} (${spec.capacity})!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_license") {
        if (!requireInTownZone(s, "cityhall")) return;
        const id = String(msg.licenseId || ""), spec = WFS.LICENSES[id];
        if (!spec || f.licenses[id]) return;
        if (f.landLevel < spec.reqLand) { sendJson(ws, { type: "toast", text: `Requires Land Tier ${spec.reqLand} first!`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.licenses[id] = true;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `📜 Granted ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_land") {
        if (!requireInTownZone(s, "cityhall")) return;
        const nextLvl = (f.landLevel || 0) + 1, spec = WFS.LAND_TIERS[nextLvl];
        if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        if (!hasMaterials(f.materials, spec.materials)) {
          sendJson(ws, { type: "toast", text: `Missing materials: ${formatMissingMaterials(f.materials, spec.materials)}`, color: "#f5b319" }); return;
        }
        f.cash -= spec.price; spendMaterials(f.materials, spec.materials); f.landLevel = nextLvl;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🌾 Land expanded to ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_house") {
        if (!requireInTownZone(s, "cityhall")) return;
        const nextLvl = (f.houseLevel || 0) + 1, spec = WFS.HOUSE_TIERS[nextLvl];
        if (!spec) return;
        if (f.landLevel < spec.reqLand) { sendJson(ws, { type: "toast", text: `Expand your Land to "${WFS.LAND_TIERS[spec.reqLand].name}" first!`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        if (!hasMaterials(f.materials, spec.materials)) {
          sendJson(ws, { type: "toast", text: `Missing materials: ${formatMissingMaterials(f.materials, spec.materials)}`, color: "#f5b319" }); return;
        }
        f.cash -= spec.price; spendMaterials(f.materials, spec.materials); f.houseLevel = nextLvl;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🏡 Home upgraded to ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_stand") {
        if (!requireInTownZone(s, "cityhall")) return;
        const nextLvl = (f.standLevel || 0) + 1, spec = WFS.STAND_TIERS[nextLvl];
        if (!spec) return;
        if (f.landLevel < spec.reqLand) { sendJson(ws, { type: "toast", text: `Expand your Land to "${WFS.LAND_TIERS[spec.reqLand].name}" first!`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        if (!hasMaterials(f.materials, spec.materials)) {
          sendJson(ws, { type: "toast", text: `Missing materials: ${formatMissingMaterials(f.materials, spec.materials)}`, color: "#f5b319" }); return;
        }
        f.cash -= spec.price; spendMaterials(f.materials, spec.materials); f.standLevel = nextLvl;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🛒 Roadside Stand upgraded to ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_structure") {
        if (!requireInTownZone(s, "cityhall")) return;
        const sid = String(msg.structureId || ""), stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState) return;
        if (!f.licenses[stSpec.license]) { sendJson(ws, { type: "toast", text: `Buy the ${WFS.LICENSES[stSpec.license].name} at City Hall first!`, color: "#f87171" }); return; }
        const nextTier = stSpec.tiers[stState.level];
        if (!nextTier) { sendJson(ws, { type: "toast", text: `${stSpec.name} is already maxed out!`, color: "#f5b319" }); return; }
        if (f.landLevel < nextTier.reqLand) { sendJson(ws, { type: "toast", text: `Expand your Land to "${WFS.LAND_TIERS[nextTier.reqLand].name}" first!`, color: "#f5b319" }); return; }
        if (f.cash < nextTier.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${nextTier.price}).`, color: "#f87171" }); return; }
        if (!hasMaterials(f.materials, nextTier.materials)) {
          sendJson(ws, { type: "toast", text: `Missing materials: ${formatMissingMaterials(f.materials, nextTier.materials)}`, color: "#f5b319" }); return;
        }
        f.cash -= nextTier.price; spendMaterials(f.materials, nextTier.materials);
        const wasZero = stState.level === 0;
        stState.level = nextTier.level;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, {
          type: "toast",
          text: wasZero
            ? `🏗 Bought ${nextTier.name}! Go back to your farm and press [B] Build/Move to place it anywhere!`
            : `🏗 Upgraded to ${nextTier.name} (Capacity: ${nextTier.capacity})!`,
          color: "#4ade80"
        });
        sendFullFarmSnapshot(s);
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._wfsId);
      if (s) {
        leaveTownZone(s);
        s.acc.lastActiveAt = Date.now();
        markDirty();
        sessions.delete(ws._wfsId);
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
    const now = Date.now();
    for (const acc of accounts.values()) checkInactivityWipe(acc, now);
    if (saveDirty) await saveAllToDb();
  }, 30000);
}
