// =========================================================================
// wfs/gameServer.js — Web Farmer Simulation Instanced Server (ES Module)
// Isolated farm instance per farmer • Offline idle progress • 30-day wipe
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
const WALK_SPEED = 112;
const DAY_CYCLE_MS = 24 * 60 * 1000;
const INACTIVITY_MS = WFS.WFS_CONFIG.inactivityWipeDays * 24 * 60 * 60 * 1000;
const FEED_DURATION_MS = 15 * 60 * 1000;   // +15 min fed status per feed bag
const FEED_MAX_BUFFER_MS = 2 * 60 * 60 * 1000; // Up to 2 hours fed buffer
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
  return {
    cash: 380,
    landLevel: 0,
    houseLevel: 0,
    standLevel: 0,
    licenses: { coop: false, pond: false, pigpen: false, barn: false },
    structures: {
      coop:   { level: 0, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 },
      pigpen: { level: 0, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 },
      barn:   { level: 0, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 },
      pond:   { level: 0, count: 0, fedUntil: 0, produceAccum: 0, breedAccum: 0, readyProduce: 0 }
    },
    tools: { hoe: 0, can: 0, rake: 0, rod: 0 },
    water: WFS.TOOLS.can[0].capacity,
    materials: { wood: 4, nails: 2, stone: 0, glass: 0, concrete: 0, steel: 0 },
    seeds: { radish: 6, lettuce: 2 },
    feeds: { poultry_feed: 0, livestock_feed: 0, fish_feed: 0 },
    baits: { worm: 0, bread: 0, shrimp: 0, lure: 0 },
    produce: {},
    tiles: {},          // "tx,tz" -> { tilled: 1, crop: id|null, progress: 0..1, watered: 0|1 }
    flattened: {},      // "tx,tz" -> 1 (hills excavated by Tractor Dozer)
    stand: {
      stock: {},        // produceId -> qty
      cashbox: 0,
      nextNpcAt: now + WFS.STAND_TIERS[0].npcIntervalSec * 1000
    },
    tractor: {
      owned: false,
      attachments: { excavator: false, plow: false, harvester: false },
      equipped: "none",
      bagLevel: 0,
      bag: {},          // produceId -> qty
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

export function attachWFS(app, server, db = null) {
  const accounts = new Map(); // nameLower -> { name, nameLower, passHash, appearance, paidLedger, lastActiveAt, farm }
  const sessions = new Map(); // sessionId -> runtime player session (isolated farm instance)
  let nextSessionId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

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
        [WFS_DB_KEY, JSON.stringify({ version: 1, accounts: list })]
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
    // Inactive > 30 days: reset farm, preserve paid items & wardrobe!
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
        f.licenses = Object.assign(base.licenses, a.farm?.licenses || {});
        f.tools = Object.assign(base.tools, a.farm?.tools || {});
        f.materials = Object.assign(base.materials, a.farm?.materials || {});
        f.feeds = Object.assign(base.feeds, a.farm?.feeds || {});
        f.baits = Object.assign(base.baits, a.farm?.baits || {});
        f.stand = Object.assign(base.stand, a.farm?.stand || {});
        f.tractor = Object.assign(base.tractor, a.farm?.tractor || {});
        f.tractor.attachments = Object.assign(base.tractor.attachments, a.farm?.tractor?.attachments || {});
        for (const sid of Object.keys(base.structures)) {
          f.structures[sid] = Object.assign(base.structures[sid], a.farm?.structures?.[sid] || {});
        }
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
    res.json({ status: "ok", game: "Web Farmer Simulation", online: sessions.size, totalFarms: accounts.size, tod: getTimeOfDay() });
  });

  // --- SAFE MULTI-PATH WEBSOCKET UPGRADE ROUTING (COEXISTS WITH /sc2d/ws!) ---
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

  // --- IDLE FARM SIMULATION (WORKS ONLINE & CATCHES UP OFFLINE TIME!) ---
  function simulateFarmIdle(farm, now, liveSession = null) {
    const lastAt = farm.lastSimAt || now;
    const elapsedMs = Math.max(0, Math.min(7 * 24 * 3600 * 1000, now - lastAt));
    if (elapsedMs < 200) return false;
    const dtSec = elapsedMs / 1000;
    farm.lastSimAt = now;
    let changed = false;

    // 1. Crop growth (watered grows 100% -> ripe; unwatered grows 40% speed & caps at 50% until watered!)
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

    // 2. Livestock & Pond Fish production & breeding (requires fedUntil > lastAt!)
    for (const [sid, stState] of Object.entries(farm.structures)) {
      if (!stState || stState.level <= 0 || stState.count <= 0) continue;
      const stSpec = WFS.STRUCTURES[sid];
      const animal = WFS.ANIMALS[stSpec.animalType];
      const tierSpec = stSpec.tiers[stState.level - 1];
      if (!animal || !tierSpec) continue;

      const fedWindowMs = Math.max(0, Math.min(now, stState.fedUntil || 0) - lastAt);
      const fedSec = fedWindowMs / 1000;
      if (fedSec <= 0) continue;

      // Produce generation (eggs, truffles, milk)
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

      // Natural breeding (requires >= 2 animals/fish AND space under structure capacity!)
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
                text: `🐾 ${added} new ${animal.id === "fish" ? "fish" : animal.name}(s) bred in your ${stSpec.name}! (${stState.count}/${tierSpec.capacity})`,
                color: "#4ade80"
              });
            }
          }
        }
      }
    }

    // 3. Roadside Farm Stand NPC customers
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

    // Compact tile map for client
    const tilesOut = {};
    for (const [k, t] of Object.entries(f.tiles)) {
      tilesOut[k] = {
        t: t.tilled ? 1 : 0,
        c: t.crop || null,
        p: Math.round((t.progress || 0) * 1000) / 1000,
        w: t.watered ? 1 : 0
      };
    }

    const structOut = {};
    for (const [sid, s] of Object.entries(f.structures)) {
      structOut[sid] = {
        level: s.level,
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
      standLevel: f.standLevel,
      licenses: f.licenses,
      structures: structOut,
      tools: f.tools,
      water: f.water,
      materials: f.materials,
      seeds: f.seeds,
      feeds: f.feeds,
      baits: f.baits,
      produce: f.produce,
      tiles: tilesOut,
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
      paidCount: (acc.paidLedger || []).length
    });
  }

  // --- MOVEMENT BOUNDS & COLLISION INSIDE PLAYER'S OWN FARM ---
  function clampFarmPosition(session, entity, radius, isTractor) {
    const f = session.acc.farm;
    const tier = WFS.LAND_TIERS[f.landLevel] || WFS.LAND_TIERS[0];
    const ts = WFS.WFS_CONFIG.tileSize;
    const minX = tier.minX * ts + radius;
    const maxX = (tier.maxX + 1) * ts - radius;
    const minZ = tier.minZ * ts + radius;
    const maxZFarm = (tier.maxZ + 1) * ts - radius;

    // Gate opening onto South road (tiles 15..16 at z = 32)
    const gateMinX = 14.9 * ts + radius;
    const gateMaxX = 17.1 * ts - radius;
    const inGateX = entity.x >= gateMinX && entity.x <= gateMaxX;

    if (!isTractor && inGateX && entity.z > maxZFarm - 8) {
      const roadMaxZ = WFS.FARM_LAYOUT.roadZMax * ts - radius;
      entity.z = Math.max(minZ, Math.min(roadMaxZ, entity.z));
      if (entity.z > (tier.maxZ + 1) * ts) {
        // On the South road: can walk East-West along the road!
        entity.x = Math.max(minX, Math.min(maxX, entity.x));
      } else {
        entity.x = Math.max(gateMinX, Math.min(gateMaxX, entity.x));
      }
    } else {
      entity.x = Math.max(minX, Math.min(maxX, entity.x));
      entity.z = Math.max(minZ, Math.min(maxZFarm, entity.z));
    }

    // Solid obstacle pushout: House pad + built structures (except walkable pond rim check)
    const obstacles = [];
    const hr = WFS.FARM_LAYOUT.houseTiles;
    obstacles.push({ x: hr.x * ts, z: hr.z * ts, w: hr.w * ts, h: hr.h * ts });
    for (const [sid, stSpec] of Object.entries(WFS.STRUCTURES)) {
      if ((f.structures[sid]?.level || 0) > 0) {
        const r = stSpec.tileRect;
        obstacles.push({ x: r.x * ts, z: r.z * ts, w: r.w * ts, h: r.h * ts });
      }
    }

    for (const ob of obstacles) {
      const cx = Math.max(ob.x, Math.min(entity.x, ob.x + ob.w));
      const cz = Math.max(ob.z, Math.min(entity.z, ob.z + ob.h));
      const dx = entity.x - cx, dz = entity.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        const d = Math.sqrt(d2);
        if (d > 0.001) {
          entity.x += (dx / d) * (radius - d);
          entity.z += (dz / d) * (radius - d);
        } else {
          entity.z = ob.z + ob.h + radius;
        }
      }
    }
  }

  // --- TRACTOR FRONT IMPLEMENT WORK (EXCAVATOR / PLOW / HARVESTER) ---
  function runTractorAttachment(session) {
    const f = session.acc.farm;
    const tr = f.tractor;
    if (!tr.owned || tr.equipped === "none" || !session.tractorWorkOn) return false;

    const att = WFS.TRACTOR_CATALOG.attachments[tr.equipped];
    if (!att) return false;

    const ts = WFS.WFS_CONFIG.tileSize;
    const fx = tr.x + Math.cos(tr.angle) * 28;
    const fz = tr.z + Math.sin(tr.angle) * 28;
    const rx = -Math.sin(tr.angle);
    const rz = Math.cos(tr.angle);

    const offsets = att.widthTiles === 2 ? [-0.5, 0.5] : [-1, 0, 1];
    let dirty = false;

    for (const off of offsets) {
      const wx = fx + rx * off * ts * 0.85;
      const wz = fz + rz * off * ts * 0.85;
      const { tx, tz } = WFS.worldToTile(wx, wz);

      if (!WFS.isTileInLandTier(tx, tz, f.landLevel)) continue;
      if (WFS.isTileReservedForStructure(tx, tz)) continue;

      const key = `${tx},${tz}`;
      const h = WFS.getEffectiveTileHeight(session.baseHeights, f.flattened, tx, tz);

      if (tr.equipped === "excavator") {
        if (h > 0.1) {
          f.flattened[key] = 1;
          dirty = true;
        }
      } else if (tr.equipped === "plow") {
        if (h <= WFS.WFS_CONFIG.hillThreshold && !f.tiles[key]?.tilled) {
          f.tiles[key] = { tilled: 1, crop: null, progress: 0, watered: 0 };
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
            tile.crop = null; tile.progress = 0; tile.watered = 0;
            dirty = true;
          } else if (curBag >= bagSpec.capacity && Date.now() - (session.lastBagWarnAt || 0) > 3500) {
            session.lastBagWarnAt = Date.now();
            sendJson(session.ws, { type: "toast", text: "🎒 Tractor Harvester Bag is FULL! Unload it [U] or buy a larger bag.", color: "#f5b319" });
          }
        }
      }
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

      // 1. Movement (Inside House vs. Driving Tractor vs. Walking Outdoors)
      if (s.inHouse) {
        const vx = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);
        const vz = (s.input.down ? 1 : 0) - (s.input.up ? 1 : 0);
        if (vx !== 0 || vz !== 0) {
          const len = Math.hypot(vx, vz);
          s.hx = Math.max(28, Math.min(HOUSE_INTERIOR.w - 28, s.hx + (vx / len) * WALK_SPEED * dt));
          s.hz = Math.max(28, Math.min(HOUSE_INTERIOR.h - 28, s.hz + (vz / len) * WALK_SPEED * dt));
          s.moveSpeed = WALK_SPEED;
        }
      } else if (s.inTractor && f.tractor.owned) {
        const tr = f.tractor;
        const spec = WFS.TRACTOR_CATALOG.chassis;
        const throttle = (s.input.up ? 1 : 0) - (s.input.down ? 1 : 0);
        const steer = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);

        if (throttle > 0) s.tractorSpeed = Math.min(spec.maxSpeed, s.tractorSpeed + 190 * dt);
        else if (throttle < 0) s.tractorSpeed = Math.max(-spec.maxSpeed * 0.45, s.tractorSpeed - 170 * dt);
        else {
          const drag = 210 * dt;
          if (Math.abs(s.tractorSpeed) <= drag) s.tractorSpeed = 0;
          else s.tractorSpeed -= Math.sign(s.tractorSpeed) * drag;
        }

        if (steer !== 0 && Math.abs(s.tractorSpeed) > 6) {
          tr.angle = wrapAngle(tr.angle + steer * spec.turnSpeed * (s.tractorSpeed >= 0 ? 1 : -1) * dt);
        }

        tr.x += Math.cos(tr.angle) * s.tractorSpeed * dt;
        tr.z += Math.sin(tr.angle) * s.tractorSpeed * dt;
        clampFarmPosition(s, tr, 18, true);

        s.x = tr.x; s.z = tr.z; s.angle = tr.angle;
        s.moveSpeed = Math.abs(s.tractorSpeed);
        f.playerPos = { x: s.x, z: s.z, angle: s.angle };

        if (Math.abs(s.tractorSpeed) > 12 && runTractorAttachment(s)) {
          s.farmDirty = true;
        }
      } else {
        const fwd = (s.input.up ? 1 : 0) - (s.input.down ? 1 : 0);
        const strafe = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const ca = s.input.camAngle;
          s.x += (Math.cos(ca) * nf - Math.sin(ca) * ns) * WALK_SPEED * dt;
          s.z += (Math.sin(ca) * nf + Math.cos(ca) * ns) * WALK_SPEED * dt;
          s.angle = Math.atan2(Math.sin(ca) * nf + Math.cos(ca) * ns, Math.cos(ca) * nf - Math.sin(ca) * ns);
          clampFarmPosition(s, s, 10, false);
          s.moveSpeed = WALK_SPEED;
          f.playerPos = { x: s.x, z: s.z, angle: s.angle };
        }
      }

      // 2. Idle simulation tick (once per second per farmer)
      s.tickMod = (s.tickMod || 0) + 1;
      if (s.tickMod % 20 === 0) {
        if (simulateFarmIdle(f, now, s)) s.farmDirty = true;
      }

      // 3. Lightweight movement frame packet
      const curY = s.inHouse ? 0 : WFS.getEffectiveTileHeight(s.baseHeights, f.flattened, Math.floor(s.x / WFS.WFS_CONFIG.tileSize), Math.floor(s.z / WFS.WFS_CONFIG.tileSize));
      sendJson(s.ws, {
        type: "frame",
        tod: getTimeOfDay(now),
        x: Math.round(s.x * 10) / 10,
        y: Math.round(curY * 10) / 10,
        z: Math.round(s.z * 10) / 10,
        a: Math.round(s.angle * 1000) / 1000,
        spd: Math.round(s.moveSpeed),
        inH: s.inHouse ? 1 : 0,
        hx: Math.round(s.hx * 10) / 10,
        hz: Math.round(s.hz * 10) / 10,
        inTr: s.inTractor ? 1 : 0,
        trx: Math.round(f.tractor.x * 10) / 10,
        trz: Math.round(f.tractor.z * 10) / 10,
        tra: Math.round(f.tractor.angle * 1000) / 1000,
        trSpd: Math.round(s.tractorSpeed || 0)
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

    // Kick any existing tab for the same farmer account
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in from another tab"); } catch (e) {}
      }
    }

    const baseHeights = WFS.generateBaseTerrain(acc.nameLower);
    const sid = String(nextSessionId++);
    const session = {
      id: sid,
      ws,
      acc,
      baseHeights,
      x: acc.farm.playerPos?.x || WFS.tileToWorld(15, 29).x,
      z: acc.farm.playerPos?.z || WFS.tileToWorld(15, 29).z,
      angle: acc.farm.playerPos?.angle || -Math.PI * 0.5,
      moveSpeed: 0,
      inHouse: false,
      hx: HOUSE_INTERIOR.doorX,
      hz: HOUSE_INTERIOR.doorY - 18,
      inTractor: false,
      tractorSpeed: 0,
      tractorWorkOn: true,
      fishing: null,
      farmDirty: false,
      input: { up: false, down: false, left: false, right: false, camAngle: -Math.PI * 0.5 }
    };

    ws._wfsId = sid;
    sessions.set(sid, session);
    ensureLoop();

    // Catch up all offline crop growth, animal breeding & NPC sales!
    simulateFarmIdle(acc.farm, now, session);
    acc.lastActiveAt = now;
    markDirty();

    sendJson(ws, {
      type: "auth_ok",
      name: acc.name,
      terrainSeed: acc.nameLower,
      houseInterior: HOUSE_INTERIOR
    });
    sendFullFarmSnapshot(session);

    if (wiped || acc.wasInactivityWiped) {
      acc.wasInactivityWiped = false;
      sendJson(ws, {
        type: "toast",
        text: "⚠ Your farm was inactive for over 30 days and reset. Any paid items were preserved!",
        color: "#f5b319"
      });
    } else {
      sendJson(ws, {
        type: "toast",
        text: `🌾 Welcome back to your farm, ${acc.name}! Walk out the wooden gate onto the road to open the Town Map.`,
        color: "#4ade80"
      });
    }
  }

  // --- WEBSOCKET HANDLERS ---
  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });

    sendJson(ws, {
      type: "welcome",
      tod: getTimeOfDay(),
      houseInterior: HOUSE_INTERIOR
    });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "ping") { sendJson(ws, { type: "pong", t: msg.t }); return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18);
        const password = String(msg.password || "").trim();
        if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Username must be at least 3 characters." }); return; }
        if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." }); return; }
        const key = name.toLowerCase();
        if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "That farmer name is already registered. Switch to Sign In." }); return; }

        const now = Date.now();
        const acc = {
          name, nameLower: key, passHash: hashPassword(key, password),
          appearance: defaultAppearance(),
          paidLedger: [],
          lastActiveAt: now,
          wasInactivityWiped: false,
          farm: createFreshFarmState(now)
        };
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
        if (!acc) { sendJson(ws, { type: "auth_error", message: "Farmer account not found. Click Register to start your farm." }); return; }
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

      // ENTER / EXIT TRAILER OR HOUSE
      if (msg.type === "toggle_house") {
        if (s.inTractor) return;
        if (s.inHouse) {
          s.inHouse = false;
          const doorOut = WFS.tileToWorld(12, 30.2);
          s.x = doorOut.x; s.z = doorOut.z;
          sendJson(ws, { type: "sfx", k: "door" });
        } else {
          const hr = WFS.FARM_LAYOUT.houseTiles;
          const hcx = (hr.x + hr.w * 0.5) * WFS.WFS_CONFIG.tileSize;
          const hcz = (hr.z + hr.h) * WFS.WFS_CONFIG.tileSize;
          if (Math.hypot(s.x - hcx, s.z - hcz) > 76) {
            sendJson(ws, { type: "toast", text: "Walk up to your front door to go inside.", color: "#f5b319" });
            return;
          }
          s.inHouse = true;
          s.hx = HOUSE_INTERIOR.doorX; s.hz = HOUSE_INTERIOR.doorY - 18;
          sendJson(ws, { type: "sfx", k: "door" });
        }
        return;
      }

      // WARDROBE CUSTOMIZATION (INSIDE HOUSE/TRAILER)
      if (msg.type === "save_wardrobe") {
        if (!s.inHouse) { sendJson(ws, { type: "toast", text: "Use the Wardrobe inside your trailer/house!", color: "#f5b319" }); return; }
        s.acc.appearance = normalizeAppearance(msg.appearance);
        markDirty();
        sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: "👕 New look saved in your wardrobe!", color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // REFILL WATERING CAN (OUTDOOR TAP OR INDOOR SINK FAUCET!)
      if (msg.type === "refill_water") {
        const canSpec = WFS.TOOLS.can[f.tools.can] || WFS.TOOLS.can[0];
        let nearTap = false;
        if (s.inHouse) {
          nearTap = Math.hypot(s.hx - HOUSE_INTERIOR.sinkX, s.hz - HOUSE_INTERIOR.sinkY) <= 85;
        } else {
          const tapW = WFS.tileToWorld(WFS.FARM_LAYOUT.faucetTile.x, WFS.FARM_LAYOUT.faucetTile.z);
          nearTap = Math.hypot(s.x - tapW.x, s.z - tapW.z) <= 75;
        }
        if (!nearTap) {
          sendJson(ws, { type: "toast", text: "Stand next to the outdoor faucet beside your home or the indoor sink!", color: "#38bdf8" });
          return;
        }
        f.water = canSpec.capacity;
        markDirty();
        sendJson(ws, { type: "sfx", k: "water" });
        sendJson(ws, { type: "toast", text: `💧 Refilled ${canSpec.name} (${f.water}/${canSpec.capacity})!`, color: "#38bdf8" });
        sendFullFarmSnapshot(s);
        return;
      }

      // FARMING TILE ACTIONS (TILL / PLANT / WATER / HARVEST)
      if (msg.type === "farm_action") {
        if (s.inHouse || s.inTractor) return;
        const action = String(msg.action || "");
        const tx = parseInt(msg.tx, 10), tz = parseInt(msg.tz, 10);
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) return;
        const tileW = WFS.tileToWorld(tx, tz);
        if (Math.hypot(s.x - tileW.x, s.z - tileW.z) > 105) {
          sendJson(ws, { type: "toast", text: "Walk closer to that plot!", color: "#f5b319" });
          return;
        }

        if (action === "till") {
          const hoeSpec = WFS.TOOLS.hoe[f.tools.hoe] || WFS.TOOLS.hoe[0];
          const targets = getToolTargetTiles(tx, tz, hoeSpec.area, s.angle);
          let count = 0, hitHill = false;
          for (const [cx, cz] of targets) {
            if (!WFS.isTileInLandTier(cx, cz, f.landLevel)) continue;
            if (WFS.isTileReservedForStructure(cx, cz)) continue;
            const h = WFS.getEffectiveTileHeight(s.baseHeights, f.flattened, cx, cz);
            if (h > WFS.WFS_CONFIG.hillThreshold) { hitHill = true; continue; }
            const k = `${cx},${cz}`;
            if (!f.tiles[k]?.tilled) {
              f.tiles[k] = { tilled: 1, crop: null, progress: 0, watered: 0 };
              count++;
            }
          }
          if (count > 0) {
            markDirty(); sendJson(ws, { type: "sfx", k: "till" }); sendFullFarmSnapshot(s);
          } else if (hitHill) {
            sendJson(ws, { type: "toast", text: "⛰ Too steep! Level this hill with the Tractor Excavator Blade first.", color: "#f5b319" });
          }
        }
        else if (action === "plant") {
          const seedId = String(msg.seedId || "");
          const cropSpec = WFS.CROPS[seedId];
          if (!cropSpec) return;
          if ((f.seeds[seedId] || 0) <= 0) { sendJson(ws, { type: "toast", text: `Out of ${cropSpec.name} seeds! Buy more at the Town Supply Store.`, color: "#f87171" }); return; }
          if (!WFS.isTileInLandTier(tx, tz, f.landLevel) || WFS.isTileReservedForStructure(tx, tz)) return;
          const k = `${tx},${tz}`;
          const tile = f.tiles[k];
          if (!tile || !tile.tilled) { sendJson(ws, { type: "toast", text: "Till this soil with your Hoe [1] before planting!", color: "#f5b319" }); return; }
          if (tile.crop) { sendJson(ws, { type: "toast", text: "A crop is already growing on this tile.", color: "#f5b319" }); return; }

          f.seeds[seedId]--;
          tile.crop = seedId; tile.progress = 0; tile.watered = 0;
          markDirty(); sendJson(ws, { type: "sfx", k: "plant" }); sendFullFarmSnapshot(s);
        }
        else if (action === "water") {
          const canSpec = WFS.TOOLS.can[f.tools.can] || WFS.TOOLS.can[0];
          if (f.water <= 0) { sendJson(ws, { type: "toast", text: "💧 Watering can is empty! Refill at the faucet beside your house or indoor sink.", color: "#38bdf8" }); return; }
          const targets = getToolTargetTiles(tx, tz, canSpec.area, s.angle);
          let watered = 0;
          for (const [cx, cz] of targets) {
            if (f.water <= 0) break;
            const tile = f.tiles[`${cx},${cz}`];
            if (tile && tile.tilled && !tile.watered) {
              tile.watered = 1; f.water--; watered++;
            }
          }
          if (watered > 0) { markDirty(); sendJson(ws, { type: "sfx", k: "water" }); sendFullFarmSnapshot(s); }
        }
        else if (action === "harvest") {
          const rakeSpec = WFS.TOOLS.rake[f.tools.rake] || WFS.TOOLS.rake[0];
          const targets = getToolTargetTiles(tx, tz, rakeSpec.area, s.angle);
          let harvested = 0;
          for (const [cx, cz] of targets) {
            const tile = f.tiles[`${cx},${cz}`];
            if (tile && tile.crop && tile.progress >= 1) {
              const spec = WFS.CROPS[tile.crop];
              if (spec) {
                f.produce[spec.id] = (f.produce[spec.id] || 0) + spec.yieldQty;
                harvested += spec.yieldQty;
              }
              tile.crop = null; tile.progress = 0; tile.watered = 0;
            }
          }
          if (harvested > 0) {
            markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
            sendJson(ws, { type: "toast", text: `🌾 Harvested ${harvested} produce! Stock it on your Roadside Stand to sell.`, color: "#4ade80" });
            sendFullFarmSnapshot(s);
          }
        }
        return;
      }

      // ROADSIDE FARM STAND (STOCK / UNSTOCK / COLLECT CASHBOX)
      if (msg.type === "stand_stock") {
        const itemId = String(msg.itemId || "");
        const qty = Math.max(1, parseInt(msg.qty, 10) || 1);
        if (!WFS.ALL_PRODUCE[itemId]) return;
        const have = f.produce[itemId] || 0;
        if (have <= 0) return;

        const standTier = WFS.STAND_TIERS[f.standLevel || 0] || WFS.STAND_TIERS[0];
        const curStock = f.stand.stock[itemId] || 0;
        if (curStock === 0 && countStandStockSlots(f.stand.stock) >= standTier.slots) {
          sendJson(ws, { type: "toast", text: `Stand display slots full (${standTier.slots}/${standTier.slots})! Upgrade your Roadside Stand.`, color: "#f5b319" });
          return;
        }
        const add = Math.min(have, qty, Math.max(0, standTier.maxStack - curStock));
        if (add <= 0) { sendJson(ws, { type: "toast", text: `Max stack (${standTier.maxStack}) reached for this item on the stand.`, color: "#f5b319" }); return; }

        f.produce[itemId] -= add;
        if (f.produce[itemId] <= 0) delete f.produce[itemId];
        f.stand.stock[itemId] = curStock + add;
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "stand_unstock") {
        const itemId = String(msg.itemId || "");
        const qty = f.stand.stock[itemId] || 0;
        if (qty <= 0) return;
        delete f.stand.stock[itemId];
        f.produce[itemId] = (f.produce[itemId] || 0) + qty;
        markDirty(); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "stand_collect") {
        const amt = f.stand.cashbox || 0;
        if (amt <= 0) { sendJson(ws, { type: "toast", text: "Stand cashbox is empty.", color: "#94a3b8" }); return; }
        f.cash += amt; f.stand.cashbox = 0;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `💰 Collected +$${amt} from your Roadside Farm Stand!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ANIMAL PENS & POND (FEED & COLLECT PRODUCE)
      if (msg.type === "feed_structure") {
        const sid = String(msg.structureId || "");
        const stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState || stState.level <= 0) return;
        if (stState.count <= 0) { sendJson(ws, { type: "toast", text: `Buy ${stSpec.animalType}s at the Town Animal Market first!`, color: "#f5b319" }); return; }
        const animal = WFS.ANIMALS[stSpec.animalType];
        if ((f.feeds[animal.feedType] || 0) <= 0) {
          const fName = WFS.FEEDS[animal.feedType]?.name || animal.feedType;
          sendJson(ws, { type: "toast", text: `No ${fName}! Buy feed at the Livestock Supply Store.`, color: "#f87171" });
          return;
        }
        f.feeds[animal.feedType]--;
        const baseTime = Math.max(now, stState.fedUntil || now);
        stState.fedUntil = Math.min(now + FEED_MAX_BUFFER_MS, baseTime + FEED_DURATION_MS);
        markDirty(); sendJson(ws, { type: "sfx", k: "pop" });
        sendJson(ws, { type: "toast", text: `🌾 Fed your ${stSpec.name}! They will produce & breed while well-fed.`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "collect_structure") {
        const sid = String(msg.structureId || "");
        const stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState || stState.level <= 0) return;
        const animal = WFS.ANIMALS[stSpec.animalType];
        const qty = stState.readyProduce || 0;
        if (!animal.produceId || qty <= 0) { sendJson(ws, { type: "toast", text: "Nothing ready to collect yet — keep them fed!", color: "#94a3b8" }); return; }
        stState.readyProduce = 0;
        f.produce[animal.produceId] = (f.produce[animal.produceId] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
        sendJson(ws, { type: "toast", text: `🧺 Collected ${qty}x ${animal.produceName}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // FISHING MINIGAME (SERVER VALIDATED)
      if (msg.type === "fish_start") {
        if (s.inHouse || s.inTractor) return;
        const pond = f.structures.pond;
        if (!pond || pond.level <= 0) { sendJson(ws, { type: "toast", text: "Build a Fishing Pond first (Aquaculture Permit at City Hall)!", color: "#f87171" }); return; }
        if (f.tools.rod <= 0) { sendJson(ws, { type: "toast", text: "Buy a Fishing Rod at the Tool Shop first!", color: "#f87171" }); return; }
        if (pond.count <= 0) { sendJson(ws, { type: "toast", text: "🐟 Your pond has no fish! Buy Fish Fry at the Animal Market and feed them.", color: "#f5b319" }); return; }

        const pr = WFS.STRUCTURES.pond.tileRect;
        const pcx = (pr.x + pr.w * 0.5) * WFS.WFS_CONFIG.tileSize;
        const pcz = (pr.z + pr.h * 0.5) * WFS.WFS_CONFIG.tileSize;
        if (Math.hypot(s.x - pcx, s.z - pcz) > 135) {
          sendJson(ws, { type: "toast", text: "Walk closer to your Fishing Pond to cast your line!", color: "#38bdf8" });
          return;
        }

        const baitId = String(msg.baitId || "none");
        let baitSpec = null;
        if (baitId !== "none" && WFS.BAITS[baitId] && (f.baits[baitId] || 0) > 0) {
          baitSpec = WFS.BAITS[baitId];
          f.baits[baitId]--;
          markDirty();
        }

        const rodSpec = WFS.TOOLS.rod[f.tools.rod] || WFS.TOOLS.rod[1];
        const minS = baitSpec ? baitSpec.biteMinSec : 7.5;
        const maxS = baitSpec ? baitSpec.biteMaxSec : 11.5;
        const biteDelayMs = Math.round((minS + Math.random() * (maxS - minS)) * 1000);

        // Roll species weighted by rarity + bait rareBoost
        const rareBoost = baitSpec ? baitSpec.rareBoost : 0;
        const roll = Math.random();
        let speciesId = "tilapia";
        if (roll < 0.08 + rareBoost * 0.45) speciesId = "koi";
        else if (roll < 0.25 + rareBoost * 0.85) speciesId = "bass";
        else if (roll < 0.55 + rareBoost * 0.65) speciesId = "catfish";

        const sp = WFS.FISH_SPECIES[speciesId];
        s.fishing = { speciesId, startedAt: now, biteAt: now + biteDelayMs };
        sendFullFarmSnapshot(s);
        sendJson(ws, {
          type: "fish_bite_plan",
          biteDelayMs,
          speciesId,
          speciesName: sp.name,
          fishSpeed: sp.speed,
          fishColor: sp.color,
          circleScale: rodSpec.circleScale,
          drainMult: rodSpec.drainMult
        });
        return;
      }

      if (msg.type === "fish_result") {
        const fs = s.fishing;
        s.fishing = null;
        if (!fs || !msg.success) {
          sendJson(ws, { type: "toast", text: "🐟 The fish slipped off the hook!", color: "#f87171" });
          return;
        }
        if (now < fs.biteAt - 800 || f.structures.pond.count <= 0) return;

        f.structures.pond.count = Math.max(0, f.structures.pond.count - 1);
        f.produce[fs.speciesId] = (f.produce[fs.speciesId] || 0) + 1;
        markDirty();
        const sp = WFS.FISH_SPECIES[fs.speciesId];
        sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎣 Caught a ${sp.name} (worth $${sp.sellPrice})! Pond fish left: ${f.structures.pond.count}.`, color: "#4ade80" });
        if (f.structures.pond.count === 1) {
          sendJson(ws, { type: "toast", text: "⚠ Careful! Only 1 fish left in your pond — buy fry or keep at least 2 so they can breed!", color: "#f5b319" });
        }
        sendFullFarmSnapshot(s);
        return;
      }

      // UNIVERSAL TRACTOR CONTROLS (ENTER / EXIT / ATTACH / TOGGLE WORK / UNLOAD BAG)
      if (msg.type === "toggle_tractor") {
        if (s.inHouse || !f.tractor.owned) return;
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
        if (!f.tractor.owned) return;
        const tot = countBagTotal(f.tractor.bag);
        if (tot <= 0) { sendJson(ws, { type: "toast", text: "Tractor rear bag is empty.", color: "#94a3b8" }); return; }
        for (const [k, q] of Object.entries(f.tractor.bag)) {
          if (q > 0) f.produce[k] = (f.produce[k] || 0) + q;
        }
        f.tractor.bag = {};
        markDirty(); sendJson(ws, { type: "sfx", k: "harvest" });
        sendJson(ws, { type: "toast", text: `🎒 Unloaded ${tot} crops from the Tractor bag into your produce storage!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // ==================== TOWN STORES & CITY HALL ====================
      if (msg.type === "buy_material") {
        const id = String(msg.itemId || ""), qty = Math.max(1, Math.min(50, parseInt(msg.qty, 10) || 1));
        const spec = WFS.MATERIALS[id]; if (!spec) return;
        const cost = spec.price * qty;
        if (f.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}).`, color: "#f87171" }); return; }
        f.cash -= cost; f.materials[id] = (f.materials[id] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_seed") {
        const id = String(msg.itemId || ""), qty = Math.max(1, Math.min(50, parseInt(msg.qty, 10) || 1));
        const spec = WFS.CROPS[id]; if (!spec) return;
        const cost = spec.seedPrice * qty;
        if (f.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}).`, color: "#f87171" }); return; }
        f.cash -= cost; f.seeds[id] = (f.seeds[id] || 0) + qty;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_feed") {
        const id = String(msg.itemId || ""), spec = WFS.FEEDS[id]; if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.feeds[id] = (f.feeds[id] || 0) + spec.amount;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_bait") {
        const id = String(msg.itemId || ""), spec = WFS.BAITS[id]; if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.baits[id] = (f.baits[id] || 0) + spec.amount;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" }); sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_animal") {
        const id = String(msg.animalId || ""), spec = WFS.ANIMALS[id]; if (!spec) return;
        const stSpec = WFS.STRUCTURES[spec.structure], stState = f.structures[spec.structure];
        if (!f.licenses[stSpec.license]) { sendJson(ws, { type: "toast", text: `You need the ${WFS.LICENSES[stSpec.license].name} from City Hall first!`, color: "#f87171" }); return; }
        if (!stState || stState.level <= 0) { sendJson(ws, { type: "toast", text: `Build your ${stSpec.name} at City Hall before buying animals!`, color: "#f87171" }); return; }
        const cap = stSpec.tiers[stState.level - 1].capacity;
        const addQty = spec.qtyPerBuy || 1;
        if (stState.count >= cap) { sendJson(ws, { type: "toast", text: `Your ${stSpec.name} is full (${stState.count}/${cap})! Upgrade it first.`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }

        f.cash -= spec.price;
        stState.count = Math.min(cap, stState.count + addQty);
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🐾 Bought ${spec.name}! (${stState.count}/${cap} in ${stSpec.name})`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_tool") {
        const kind = String(msg.kind || "");
        const list = WFS.TOOLS[kind]; if (!list) return;
        const nextLvl = (f.tools[kind] || 0) + 1;
        const spec = list[nextLvl];
        if (!spec) { sendJson(ws, { type: "toast", text: "Already at maximum tool tier!", color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }

        f.cash -= spec.price;
        f.tools[kind] = nextLvl;
        if (kind === "can") f.water = spec.capacity;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🛠 Upgraded to ${spec.name}!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_tractor") {
        if (f.tractor.owned) return;
        const price = WFS.TRACTOR_CATALOG.chassis.price;
        if (f.cash < price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${price}) for the Universal Tractor.`, color: "#f87171" }); return; }
        f.cash -= price; f.tractor.owned = true;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: "🚜 Bought the GFN Universal Tractor! It is parked on your farm.", color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "buy_attachment") {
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
        if (!f.tractor.owned) return;
        const nextLvl = (f.tractor.bagLevel || 0) + 1;
        const spec = WFS.TRACTOR_CATALOG.bags[nextLvl];
        if (!spec) return;
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.tractor.bagLevel = nextLvl;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎒 Upgraded Tractor Bag to ${spec.name} (${spec.capacity} crops)!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      // CITY HALL: LICENSES & EXPANSIONS (WITH PREREQUISITE & MATERIAL CHECKS!)
      if (msg.type === "buy_license") {
        const id = String(msg.licenseId || ""), spec = WFS.LICENSES[id];
        if (!spec || f.licenses[id]) return;
        if (f.landLevel < spec.reqLand) { sendJson(ws, { type: "toast", text: `Requires Land Tier ${spec.reqLand} (${WFS.LAND_TIERS[spec.reqLand].name}) first!`, color: "#f5b319" }); return; }
        if (f.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        f.cash -= spec.price; f.licenses[id] = true;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `📜 Granted ${spec.name}! You can now build the structure.`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }

      if (msg.type === "upgrade_land") {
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
        const sid = String(msg.structureId || "");
        const stSpec = WFS.STRUCTURES[sid], stState = f.structures[sid];
        if (!stSpec || !stState) return;
        if (!f.licenses[stSpec.license]) { sendJson(ws, { type: "toast", text: `Buy the ${WFS.LICENSES[stSpec.license].name} at City Hall first!`, color: "#f87171" }); return; }
        const nextTier = stSpec.tiers[stState.level]; // tiers array is 0-indexed for level 1..3
        if (!nextTier) { sendJson(ws, { type: "toast", text: `${stSpec.name} is already maxed out!`, color: "#f5b319" }); return; }
        if (f.landLevel < nextTier.reqLand) { sendJson(ws, { type: "toast", text: `Expand your Land to "${WFS.LAND_TIERS[nextTier.reqLand].name}" first!`, color: "#f5b319" }); return; }
        if (f.cash < nextTier.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${nextTier.price}).`, color: "#f87171" }); return; }
        if (!hasMaterials(f.materials, nextTier.materials)) {
          sendJson(ws, { type: "toast", text: `Missing materials: ${formatMissingMaterials(f.materials, nextTier.materials)}`, color: "#f5b319" }); return;
        }
        f.cash -= nextTier.price; spendMaterials(f.materials, nextTier.materials);
        stState.level = nextTier.level;
        markDirty(); sendJson(ws, { type: "sfx", k: "cash" });
        sendJson(ws, { type: "toast", text: `🏗 Built ${nextTier.name} (Capacity: ${nextTier.capacity})!`, color: "#4ade80" });
        sendFullFarmSnapshot(s);
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._wfsId);
      if (s) {
        s.acc.lastActiveAt = Date.now();
        markDirty();
        sessions.delete(ws._wfsId);
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  // Periodic keepalive, DB save & 30-day inactivity sweep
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
