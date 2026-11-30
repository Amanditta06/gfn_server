// =========================================================================
// sc2d/gameServer.js — Street Conquesters 2D Multiplayer Server (ES Module)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import "./worldGen.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCWorld = globalThis.SCWorld;

// --- TUNABLE CONFIG ---
const TICK_RATE = 25;
const TICK_MS = 1000 / TICK_RATE;
const PLAYER_RADIUS = 14;
const PLAYER_WALK_SPEED = 115;
const CAR_RADIUS = 22;
const DOWNED_SECONDS = 60;           // 60s downed window to revive, arrest, or finish off
const DOWNED_FINISH_HP = 40;         // Extra damage needed to finish a downed player by gunfire
const RESPAWN_SECONDS = 8;
const JAIL_RESPAWN_SECONDS = 12;
const ARREST_BOUNTY = 250;           // Police ONLY earn money by arresting bandits
const BANDIT_KILL_REWARD = 150;
const INTERACT_DIST = 140;
const HOUSE_INTERACT_DIST = 105;
const CAR_ENTER_DIST = 64;
const PLAYER_INTERACT_DIST = 68;
const BANDIT_HOLD_MS = 5000;

// Citizen-only passive regeneration
const CITIZEN_REGEN_DELAY_MS = 4000;
const CITIZEN_REGEN_PER_SEC = 4.5;

// Police cap: 4 officers per 10 online bandits
const POLICE_PER_BLOCK = 4;
const BANDITS_PER_BLOCK = 10;
const POLICE_MIN_SLOTS = 0;          // Set to 1 if you want to test Police solo with 0 bandits online

// House interior dimensions (walkable private room)
const HOUSE_ROOM = {
  w: 440,
  h: 300,
  doorX: 220,
  doorY: 266,
  stashX: 356,
  stashY: 74
};

// --- WEAPONS CATALOG ---
const WEAPONS = {
  pistol: {
    id: "pistol", name: "9mm Pistol", price: 0, auto: false,
    fireRateMs: 280, magSize: 12, reloadMs: 1400,
    damage: 18, effectiveRange: 260, maxRange: 520
  },
  uzi: {
    id: "uzi", name: "Micro UZI", price: 450, auto: true,
    fireRateMs: 110, magSize: 30, reloadMs: 1900,
    damage: 13, effectiveRange: 230, maxRange: 480
  },
  hk416: {
    id: "hk416", name: "HK 416", price: 1100, auto: true,
    fireRateMs: 135, magSize: 30, reloadMs: 2200,
    damage: 22, effectiveRange: 380, maxRange: 720
  },
  fal: {
    id: "fal", name: "FN FAL 7.62", price: 1800, auto: true,
    fireRateMs: 185, magSize: 20, reloadMs: 2400,
    damage: 34, effectiveRange: 460, maxRange: 880
  }
};

// --- ARMOR CATALOG ---
const ARMOR_ITEMS = {
  vest_light: { id: "vest_light", name: "Light Vest (+50)", price: 250, armor: 50 },
  vest_heavy: { id: "vest_heavy", name: "Heavy Vest (100)", price: 550, armor: 100 }
};

// --- MEDICAL ITEMS CATALOG ---
const MED_ITEMS = {
  bandage: {
    id: "bandage", name: "Bandage", price: 55,
    kind: "instant", heal: 25, cooldownMs: 2500,
    desc: "+25 HP instant heal (fast use)"
  },
  painkiller: {
    id: "painkiller", name: "Painkillers", price: 95,
    kind: "hot", ratePerSec: 5, durationSec: 12, cooldownMs: 3000,
    desc: "Steady regen (+5 HP/s for 12s = +60 HP)"
  },
  serum: {
    id: "serum", name: "Rapid Serum", price: 135,
    kind: "hot", ratePerSec: 12, durationSec: 5, cooldownMs: 3000,
    desc: "Fast regen (+12 HP/s for 5s = +60 HP)"
  },
  medkit: {
    id: "medkit", name: "Medkit", price: 195,
    kind: "instant", heal: 80, cooldownMs: 5000,
    desc: "+80 HP instant heavy recovery"
  }
};

// --- CARS CATALOG ---
const CARS = {
  sedan: {
    id: "sedan", name: "Compact Sedan", price: 0,
    maxSpeed: 295, accel: 245, turnSpeed: 2.55, maxHp: 120, color: "#94a3b8",
    policeOnly: false
  },
  hatch: {
    id: "hatch", name: "Turbo Hatch", price: 650,
    maxSpeed: 355, accel: 310, turnSpeed: 2.85, maxHp: 110, color: "#f97316",
    policeOnly: false
  },
  muscle: {
    id: "muscle", name: "Muscle V8", price: 1400,
    maxSpeed: 405, accel: 345, turnSpeed: 2.65, maxHp: 150, color: "#dc2626",
    policeOnly: false
  },
  suv: {
    id: "suv", name: "Armored SUV", price: 2200,
    maxSpeed: 335, accel: 255, turnSpeed: 2.35, maxHp: 280, color: "#475569",
    policeOnly: false
  },
  super: {
    id: "super", name: "Super GT", price: 3800,
    maxSpeed: 465, accel: 415, turnSpeed: 2.95, maxHp: 130, color: "#eab308",
    policeOnly: false
  },
  police_cruiser: {
    id: "police_cruiser", name: "Police Cruiser", price: 0,
    maxSpeed: 430, accel: 390, turnSpeed: 2.9, maxHp: 210, color: "#1d4ed8",
    policeOnly: true
  }
};

const GANG_COLORS = [
  "#36c453", "#f5b319", "#a855f7", "#38bdf8",
  "#ef4444", "#f97316", "#ec4899", "#14b8a6"
];

function getCurrentSeasonId() {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|SC2D_AUTH_V1`)
    .digest("hex");
}

function normalizeMeds(raw) {
  const out = { bandage: 0, painkiller: 0, serum: 0, medkit: 0 };
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(out)) {
      out[k] = Math.max(0, Math.min(99, parseInt(raw[k], 10) || 0));
    }
  }
  return out;
}

function normalizeStash(raw) {
  const weapons = Array.isArray(raw?.weapons)
    ? raw.weapons.filter((w) => Boolean(WEAPONS[w]))
    : [];
  const meds = normalizeMeds(raw?.meds);
  return { weapons: Array.from(new Set(weapons)), meds };
}

function canHealOrRevive(healerRole, targetRole) {
  if (healerRole === "bandit") return targetRole === "bandit";
  if (healerRole === "citizen") return targetRole === "citizen";
  if (healerRole === "police") return targetRole === "police" || targetRole === "citizen";
  return false;
}

export function attachSC2D(app, server, db = null) {
  let currentSeason = "";
  let world = null;
  let housesById = new Map();
  let territoryStates = [];
  const accounts = new Map();
  const houseRentals = new Map();
  const gangs = new Map();
  const players = new Map();
  const cars = new Map();

  let pendingTracers = [];
  let pendingSfx = [];
  let nextPlayerId = 1;
  let nextCarId = 1;
  let lastIncomeTime = Date.now();
  let gameLoopTimer = null;
  let saveDirty = false;
  let saveInFlight = false;

  // --- POSTGRESQL PERSISTENCE (kvstore + MONTHLY WIPE) ---
  function getSeasonDbKey(seasonId) {
    return `SC2D_STATE_${seasonId}`;
  }

  function serializeStateForDb() {
    const accArr = [];
    for (const a of accounts.values()) accArr.push(a);

    const gangArr = [];
    for (const g of gangs.values()) {
      gangArr.push({ key: g.key, name: g.name, color: g.color, allies: Array.from(g.allies) });
    }

    const terrArr = territoryStates.map((t) => ({
      id: t.id, ownerGang: t.ownerGang, color: t.color
    }));

    return JSON.stringify({ season: currentSeason, accounts: accArr, gangs: gangArr, territories: terrArr });
  }

  async function saveStateNow() {
    if (!db || saveInFlight || !currentSeason) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [getSeasonDbKey(currentSeason), serializeStateForDb()]
      );
    } catch (e) {
      console.error("[SC2D] DB save error:", e.message);
    } finally {
      saveInFlight = false;
    }
  }

  function markDirty() {
    saveDirty = true;
  }

  async function loadSeasonFromDb(seasonId) {
    if (!db) return;
    try {
      const res = await db.query("SELECT value FROM kvstore WHERE id = $1", [getSeasonDbKey(seasonId)]);
      if (res.rowCount === 0) return;
      const data = JSON.parse(res.rows[0].value);
      if (data.season !== seasonId) return;

      accounts.clear();
      houseRentals.clear();
      for (const a of (data.accounts || [])) {
        if (a && a.nameLower && a.passHash) {
          const validHouse = a.rentedHouseId && housesById.has(a.rentedHouseId) ? a.rentedHouseId : null;
          const accObj = {
            name: a.name,
            nameLower: a.nameLower,
            passHash: a.passHash,
            cash: Number(a.cash) || 0,
            ownedWeapons: Array.isArray(a.ownedWeapons) ? a.ownedWeapons.filter((w) => Boolean(WEAPONS[w])) : ["pistol"],
            ownedCars: Array.isArray(a.ownedCars) && a.ownedCars.length ? a.ownedCars : ["sedan"],
            meds: a.meds ? normalizeMeds(a.meds) : { bandage: 1, painkiller: 0, serum: 0, medkit: 0 },
            houseStash: normalizeStash(a.houseStash),
            rentedHouseId: validHouse,
            savedGang: a.savedGang || null
          };
          accounts.set(a.nameLower, accObj);
          if (validHouse && !houseRentals.has(validHouse)) {
            houseRentals.set(validHouse, { ownerKey: accObj.nameLower, ownerName: accObj.name });
          } else if (validHouse) {
            accObj.rentedHouseId = null;
          }
        }
      }

      gangs.clear();
      for (const g of (data.gangs || [])) {
        if (g && g.key && g.name) {
          gangs.set(g.key, {
            key: g.key,
            name: g.name,
            color: g.color || GANG_COLORS[0],
            allies: new Set(Array.isArray(g.allies) ? g.allies : [])
          });
        }
      }

      for (const t of (data.territories || [])) {
        const ts = territoryStates[t.id];
        if (ts && world.territories[t.id] && !world.territories[t.id].isCivic) {
          ts.ownerGang = t.ownerGang || null;
          ts.color = t.color || null;
        }
      }
      console.log(`[SC2D] Restored from PostgreSQL (${accounts.size} accounts, ${houseRentals.size} rented houses).`);
    } catch (e) {
      console.error("[SC2D] DB load error:", e.message);
    }
  }

  async function wipeOldSeasonsInDb(activeSeason) {
    if (!db) return;
    try {
      await db.query(
        "DELETE FROM kvstore WHERE id LIKE 'SC2D_STATE_%' AND id <> $1",
        [getSeasonDbKey(activeSeason)]
      );
    } catch (e) {}
  }

  function initSeason(seasonId) {
    currentSeason = seasonId;
    const seed = `STREET-CONQUESTERS-${seasonId}`;
    world = SCWorld.generateWorld(seed);
    housesById = new Map();
    for (const h of world.houses) housesById.set(h.id, h);

    territoryStates = world.territories.map((t) => ({
      id: t.id, ownerGang: null, color: null, progress: 0, capturingGang: null
    }));
    accounts.clear();
    houseRentals.clear();
    gangs.clear();
    cars.clear();
    console.log(`[SC2D] Season ${currentSeason} initialized | Districts: ${world.territories.length} | Houses: ${world.houses.length}`);
  }

  initSeason(getCurrentSeasonId());
  if (db) {
    setTimeout(async () => {
      await loadSeasonFromDb(currentSeason);
      await wipeOldSeasonsInDb(currentSeason);
    }, 1500);
  }

  // --- ISOLATED HTTP ROUTES ---
  app.get("/sc2d", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/sc2d/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/sc2d/worldGen.js", (req, res) => res.sendFile(path.join(__dirname, "worldGen.js")));
  app.get("/sc2d/health", (req, res) => {
    res.json({
      status: "ok",
      season: currentSeason,
      seed: world.seed,
      online: players.size,
      ...getRoleCounts()
    });
  });

  // --- WEBSOCKET SERVER ---
  const wss = new WebSocketServer({ server, path: "/sc2d/ws" });

  function sendJson(ws, obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function broadcastJson(obj) {
    const str = JSON.stringify(obj);
    for (const client of wss.clients) {
      if (client.readyState === 1) client.send(str);
    }
  }

  function broadcastFeed(text, color = "#f5b319") {
    broadcastJson({ type: "feed", text, color });
  }

  function pushSfx(kind, x, y, extra = "") {
    pendingSfx.push({ k: kind, x: Math.round(x), y: Math.round(y), e: extra });
  }

  function sendStash(p) {
    sendJson(p.ws, { type: "stash", stash: p.houseStash });
  }

  function getRoleCounts() {
    let bandits = 0, police = 0, citizens = 0;
    for (const p of players.values()) {
      if (p.role === "bandit") bandits++;
      else if (p.role === "police") police++;
      else citizens++;
    }
    const maxPolice = bandits === 0
      ? POLICE_MIN_SLOTS
      : Math.max(POLICE_MIN_SLOTS, Math.ceil(bandits / BANDITS_PER_BLOCK) * POLICE_PER_BLOCK);
    return { bandits, police, citizens, maxPolice };
  }

  function syncAccountFromPlayer(p) {
    const acc = accounts.get(p.accountKey);
    if (!acc) return;
    acc.cash = p.cash;
    acc.ownedWeapons = [...p.ownedWeapons];
    acc.ownedCars = [...p.ownedCars];
    acc.meds = { ...p.meds };
    acc.houseStash = {
      weapons: [...p.houseStash.weapons],
      meds: { ...p.houseStash.meds }
    };
    acc.rentedHouseId = p.rentedHouseId || null;
    if (p.role === "bandit") acc.savedGang = p.gang;
    markDirty();
  }

  function getOrCreateGang(rawName) {
    const clean = sanitizeText(rawName, 24);
    if (clean.length < 2) return null;
    const key = clean.toLowerCase();
    if (!gangs.has(key)) {
      const color = GANG_COLORS[gangs.size % GANG_COLORS.length];
      gangs.set(key, { key, name: clean, color, allies: new Set() });
      markDirty();
    }
    return gangs.get(key);
  }

  function areAllied(gangA, gangB) {
    if (!gangA || !gangB) return false;
    if (gangA === gangB) return true;
    const ga = gangs.get(gangA.toLowerCase());
    const gb = gangs.get(gangB.toLowerCase());
    return Boolean(ga && gb && ga.allies.has(gb.key) && gb.allies.has(ga.key));
  }

  function findSafeSpawn(role, gangName, rentedHouseId = null) {
    if (role === "police" && world.policeStation) {
      return {
        x: world.policeStation.x + world.policeStation.w * 0.5,
        y: world.policeStation.y + world.policeStation.h * 0.5
      };
    }
    if (rentedHouseId && housesById.has(rentedHouseId)) {
      const h = housesById.get(rentedHouseId);
      const pt = { x: h.cx, y: h.y + h.h + 24 };
      resolveCircleBuildings(pt, PLAYER_RADIUS);
      return pt;
    }
    const owned = territoryStates.filter((ts) => gangName && ts.ownerGang === gangName);
    const nonCivic = territoryStates.filter((ts) => !world.territories[ts.id].isCivic);
    const pool = owned.length > 0 ? owned : (nonCivic.length > 0 ? nonCivic : territoryStates);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const terr = world.territories[pick.id];
    return { x: terr.center.x, y: terr.center.y };
  }

  function resolveCircleBuildings(entity, radius) {
    let hitWall = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const b of world.buildings) {
        const closestX = Math.max(b.x, Math.min(entity.x, b.x + b.w));
        const closestY = Math.max(b.y, Math.min(entity.y, b.y + b.h));
        const dx = entity.x - closestX;
        const dy = entity.y - closestY;
        const dist2 = dx * dx + dy * dy;

        if (dist2 < radius * radius) {
          hitWall = true;
          const dist = Math.sqrt(dist2);
          if (dist > 0.0001) {
            const overlap = radius - dist;
            entity.x += (dx / dist) * overlap;
            entity.y += (dy / dist) * overlap;
          } else {
            const leftPen = entity.x - b.x;
            const rightPen = b.x + b.w - entity.x;
            const topPen = entity.y - b.y;
            const botPen = b.y + b.h - entity.y;
            const minPen = Math.min(leftPen, rightPen, topPen, botPen);
            if (minPen === leftPen) entity.x = b.x - radius;
            else if (minPen === rightPen) entity.x = b.x + b.w + radius;
            else if (minPen === topPen) entity.y = b.y - radius;
            else entity.y = b.y + b.h + radius;
          }
        }
      }
    }
    if (entity.x < radius || entity.x > world.size - radius || entity.y < radius || entity.y > world.size - radius) {
      hitWall = true;
    }
    entity.x = Math.max(radius, Math.min(world.size - radius, entity.x));
    entity.y = Math.max(radius, Math.min(world.size - radius, entity.y));
    return hitWall;
  }

  function isInsidePoliceStation(p) {
    if (p.inHouse || !world.policeStation) return false;
    return SCWorld.pointInRect(p.x, p.y, world.policeStation.interior);
  }

  function findNearbyShop(p) {
    if (p.inHouse) return null;
    for (const s of world.shops) {
      if (Math.hypot(p.x - s.x, p.y - s.y) <= INTERACT_DIST) return s;
    }
    return null;
  }

  function findNearbyDealership(p) {
    if (p.inHouse) return null;
    for (const d of world.dealerships) {
      if (Math.hypot(p.x - d.x, p.y - d.y) <= INTERACT_DIST) return d;
    }
    return null;
  }

  function findNearbyPharmacy(p) {
    if (p.inHouse) return null;
    for (const ph of world.pharmacies) {
      if (Math.hypot(p.x - ph.x, p.y - ph.y) <= INTERACT_DIST) return ph;
    }
    return null;
  }

  function findNearbyParking(p) {
    if (p.inHouse) return null;
    for (const pk of world.parkings) {
      const m = 42;
      if (p.x >= pk.x - m && p.x <= pk.x + pk.w + m && p.y >= pk.y - m && p.y <= pk.y + pk.h + m) {
        return pk;
      }
    }
    return null;
  }

  function findNearbyHouse(p) {
    if (p.inHouse) return null;
    let best = null;
    let bestDist = HOUSE_INTERACT_DIST;
    for (const h of world.houses) {
      const d = Math.hypot(p.x - h.cx, p.y - h.cy);
      if (d <= bestDist) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  }

  function findNearestDownedPlayer(actor, filterFn) {
    let best = null;
    let bestDist = PLAYER_INTERACT_DIST;
    for (const target of players.values()) {
      if (target.id === actor.id || target.inHouse || target.downedUntil <= 0 || target.deadUntil > 0) continue;
      if (filterFn && !filterFn(target)) continue;
      const d = Math.hypot(actor.x - target.x, actor.y - target.y);
      if (d <= bestDist) {
        bestDist = d;
        best = target;
      }
    }
    return best;
  }

  function findNearestInjuredPlayer(actor) {
    let best = null;
    let bestDist = PLAYER_INTERACT_DIST;
    for (const target of players.values()) {
      if (target.id === actor.id || target.inHouse || target.carId || target.downedUntil > 0 || target.deadUntil > 0) continue;
      if (target.hp >= target.maxHp) continue;
      const d = Math.hypot(actor.x - target.x, actor.y - target.y);
      if (d <= bestDist) {
        bestDist = d;
        best = target;
      }
    }
    return best;
  }

  function removePlayerCars(playerId) {
    for (const [cid, car] of cars.entries()) {
      if (car.ownerId === playerId) {
        if (car.driverId) {
          const drv = players.get(car.driverId);
          if (drv) drv.carId = null;
        }
        cars.delete(cid);
      }
    }
  }

  function exitCar(p) {
    if (!p.carId) return;
    const car = cars.get(p.carId);
    p.carId = null;
    if (car) {
      car.driverId = null;
      car.speed = 0;
      car.steerVal = 0;
      car.lastUsedAt = Date.now();
      p.x = car.x + Math.cos(car.angle - Math.PI * 0.5) * 34;
      p.y = car.y + Math.sin(car.angle - Math.PI * 0.5) * 34;
      resolveCircleBuildings(p, PLAYER_RADIUS);
      pushSfx("door", p.x, p.y);
    }
  }

  function tryEnterCar(p) {
    if (p.carId || p.inHouse || p.deadUntil > 0 || p.downedUntil > 0) return false;
    let bestCar = null;
    let bestDist = CAR_ENTER_DIST;

    for (const car of cars.values()) {
      if (car.driverId) continue;
      const d = Math.hypot(p.x - car.x, p.y - car.y);
      if (d <= bestDist) {
        bestDist = d;
        bestCar = car;
      }
    }

    if (!bestCar) return false;

    if (bestCar.isPolice && p.role !== "police") {
      sendJson(p.ws, { type: "toast", text: "Only Police officers can drive a Police Cruiser!", color: "#60a5fa" });
      return true;
    }
    if (!bestCar.isPolice && bestCar.ownerId !== p.id) {
      sendJson(p.ws, { type: "toast", text: "This vehicle belongs to another player.", color: "#f87171" });
      return true;
    }

    bestCar.driverId = p.id;
    bestCar.steerVal = 0;
    bestCar.lastUsedAt = Date.now();
    p.carId = bestCar.id;
    p.x = bestCar.x;
    p.y = bestCar.y;
    p.banditHoldStart = 0;
    pushSfx("door", bestCar.x, bestCar.y);
    return true;
  }

  function eliminateDownedPlayer(target, killer, now) {
    target.downedUntil = 0;
    target.downedHp = 0;
    target.downedBy = null;
    target.hp = 0;
    target.armor = 0;
    target.healEffects = [];
    target.arrested = false;
    target.deadUntil = now + RESPAWN_SECONDS * 1000;
    pushSfx("finish", target.x, target.y);

    if (killer) {
      if (killer.role === "bandit") {
        killer.cash += BANDIT_KILL_REWARD;
        syncAccountFromPlayer(killer);
        sendJson(killer.ws, { type: "sfx_me", k: "cash" });
        broadcastFeed(`☠ ${killer.name} finished off ${target.name} (+$${BANDIT_KILL_REWARD})`, "#fb7185");
      } else if (killer.role === "police") {
        sendJson(killer.ws, {
          type: "toast",
          text: "No bounty earned: Police only get paid by arresting downed suspects [E].",
          color: "#93c5fd"
        });
        broadcastFeed(`☠ Officer ${killer.name} eliminated ${target.name}.`, "#fb7185");
      } else {
        broadcastFeed(`☠ ${target.name} was eliminated.`, "#fb7185");
      }
    } else {
      broadcastFeed(`☠ ${target.name} bled out.`, "#94a3b8");
    }
  }

  function serializeGangs() {
    const list = [];
    for (const g of gangs.values()) {
      const ownedCount = territoryStates.filter((t) => t.ownerGang === g.name).length;
      const alliesNames = [];
      for (const ak of g.allies) {
        const ag = gangs.get(ak);
        if (ag) alliesNames.push(ag.name);
      }
      list.push({ name: g.name, color: g.color, territories: ownedCount, allies: alliesNames });
    }
    return list.sort((a, b) => b.territories - a.territories);
  }

  function fireWeapon(shooter, now) {
    if (shooter.carId || shooter.inHouse || shooter.role === "citizen" || shooter.downedUntil > 0) return;
    const w = WEAPONS[shooter.weaponId];
    if (!w) return;
    if (now - shooter.lastShotAt < w.fireRateMs) return;

    if (shooter.ammo <= 0) {
      shooter.reloadingUntil = now + w.reloadMs;
      pushSfx("reload", shooter.x, shooter.y);
      return;
    }

    shooter.lastShotAt = now;
    shooter.ammo--;

    const x1 = shooter.x + Math.cos(shooter.angle) * (PLAYER_RADIUS + 6);
    const y1 = shooter.y + Math.sin(shooter.angle) * (PLAYER_RADIUS + 6);
    const x2 = x1 + Math.cos(shooter.angle) * w.maxRange;
    const y2 = y1 + Math.sin(shooter.angle) * w.maxRange;

    pushSfx("shot", shooter.x, shooter.y, w.id);

    let closestT = 1.0;
    for (const b of world.buildings) {
      const t = SCWorld.segmentRectHit(x1, y1, x2, y2, b);
      if (t !== null && t < closestT) closestT = t;
    }

    let hitCar = null;
    for (const car of cars.values()) {
      if (car.driverId === shooter.id) continue;
      if (shooter.role === "police" && car.isPolice) continue;
      const t = SCWorld.segmentCircleHit(x1, y1, x2, y2, car.x, car.y, CAR_RADIUS);
      if (t !== null && t < closestT) {
        closestT = t;
        hitCar = car;
      }
    }

    let hitPlayer = null;
    for (const target of players.values()) {
      if (target.id === shooter.id || target.inHouse || target.deadUntil > 0 || target.carId) continue;
      if (shooter.role === "police" && target.role === "police") continue;
      if (shooter.role === "bandit" && target.role === "bandit" && shooter.gang && target.gang && areAllied(shooter.gang, target.gang)) {
        continue;
      }

      const t = SCWorld.segmentCircleHit(x1, y1, x2, y2, target.x, target.y, PLAYER_RADIUS);
      if (t !== null && t < closestT) {
        closestT = t;
        hitPlayer = target;
        hitCar = null;
      }
    }

    const hitX = x1 + (x2 - x1) * closestT;
    const hitY = y1 + (y2 - y1) * closestT;

    const calcDmg = () => {
      const dist = closestT * w.maxRange;
      if (dist <= w.effectiveRange) return w.damage;
      if (dist < w.maxRange) {
        const factor = 1 - (dist - w.effectiveRange) / (w.maxRange - w.effectiveRange);
        return Math.max(1, Math.round(w.damage * factor));
      }
      return 0;
    };

    if (hitCar) {
      const dmg = calcDmg();
      hitCar.hp = Math.max(0, hitCar.hp - dmg);
      pushSfx("hit", hitX, hitY);
      if (hitCar.hp <= 0) {
        pushSfx("crash", hitCar.x, hitCar.y);
        if (hitCar.driverId) {
          const drv = players.get(hitCar.driverId);
          if (drv) {
            exitCar(drv);
            drv.hp = Math.max(10, drv.hp - 35);
            drv.lastDamagedAt = now;
            sendJson(drv.ws, { type: "toast", text: "💥 Your vehicle was destroyed!", color: "#f87171" });
          }
        }
        cars.delete(hitCar.id);
      }
    } else if (hitPlayer) {
      let dmg = calcDmg();
      pushSfx("hit", hitX, hitY);

      if (hitPlayer.downedUntil > 0) {
        // Shooting an already-downed player finishes them off
        hitPlayer.downedHp -= dmg;
        if (hitPlayer.downedHp <= 0) {
          eliminateDownedPlayer(hitPlayer, shooter, now);
        }
      } else {
        hitPlayer.lastDamagedAt = now;
        if (hitPlayer.armor > 0) {
          const absorbed = Math.min(hitPlayer.armor, Math.ceil(dmg * 0.75));
          hitPlayer.armor -= absorbed;
          dmg -= absorbed;
        }
        hitPlayer.hp -= dmg;

        if (hitPlayer.hp <= 0) {
          // Enter 60-second DOWNED state instead of instant death
          hitPlayer.hp = 0;
          hitPlayer.downedUntil = now + DOWNED_SECONDS * 1000;
          hitPlayer.downedHp = DOWNED_FINISH_HP;
          hitPlayer.downedBy = shooter.id;
          hitPlayer.healEffects = [];
          hitPlayer.reloadingUntil = 0;
          hitPlayer.banditHoldStart = 0;
          sendJson(hitPlayer.ws, {
            type: "toast",
            text: "🩸 You are DOWNED! You have 60s to be revived before bleeding out.",
            color: "#fb7185"
          });
          broadcastFeed(`🩸 ${shooter.name} downed ${hitPlayer.name}! (60s to revive, arrest, or finish)`, "#f97316");
        }
      }
    }

    pendingTracers.push({
      x1: Math.round(x1), y1: Math.round(y1),
      x2: Math.round(hitX), y2: Math.round(hitY),
      hit: Boolean(hitPlayer || hitCar)
    });

    if (shooter.ammo <= 0) {
      shooter.reloadingUntil = now + w.reloadMs;
      pushSfx("reload", shooter.x, shooter.y);
    }
  }

  function gameTick() {
    if (players.size === 0) {
      stopGameLoop();
      return;
    }

    const now = Date.now();
    const dt = 1 / TICK_RATE;
    const presence = new Map();

    // 1. Update players, downed timers, healing, and cars
    for (const p of players.values()) {
      p.moveSpeed = 0;

      // Respawn / Jail release
      if (p.deadUntil > 0) {
        if (now >= p.deadUntil) {
          const sp = findSafeSpawn(p.role, p.gang, p.rentedHouseId);
          p.x = sp.x; p.y = sp.y;
          p.inHouse = null;
          p.hp = p.maxHp;
          p.deadUntil = 0;
          p.downedUntil = 0;
          p.arrested = false;
          p.healEffects = [];
          if (WEAPONS[p.weaponId]) p.ammo = WEAPONS[p.weaponId].magSize;
        }
        continue;
      }

      // Downed 60s bleed-out countdown
      if (p.downedUntil > 0) {
        if (now >= p.downedUntil) {
          eliminateDownedPlayer(p, null, now);
        }
        continue;
      }

      // Citizen-only passive regeneration
      if (p.role === "citizen" && p.hp < p.maxHp && (now - p.lastDamagedAt) >= CITIZEN_REGEN_DELAY_MS) {
        p.hp = Math.min(p.maxHp, p.hp + CITIZEN_REGEN_PER_SEC * dt);
      }

      // Active medical regeneration effects (Painkillers / Rapid Serum)
      if (p.healEffects.length > 0) {
        let rateSum = 0;
        const alive = [];
        for (const eff of p.healEffects) {
          if (now < eff.endsAt) {
            rateSum += eff.ratePerSec;
            alive.push(eff);
          }
        }
        p.healEffects = alive;
        if (rateSum > 0 && p.hp < p.maxHp) {
          p.hp = Math.min(p.maxHp, p.hp + rateSum * dt);
        }
      }

      if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
        p.reloadingUntil = 0;
        if (WEAPONS[p.weaponId]) p.ammo = WEAPONS[p.weaponId].magSize;
      }

      // Hold F for 5s to become Bandit (only outdoors on foot as Citizen)
      if (p.role === "citizen" && !p.carId && !p.inHouse && p.banditHoldStart > 0) {
        if (isInsidePoliceStation(p)) {
          p.banditHoldStart = 0;
        } else if ((now - p.banditHoldStart) >= BANDIT_HOLD_MS) {
          p.banditHoldStart = 0;
          p.role = "bandit";
          const acc = accounts.get(p.accountKey);
          if (acc && acc.savedGang) {
            const gObj = getOrCreateGang(acc.savedGang);
            if (gObj) { p.gang = gObj.name; p.color = gObj.color; }
            else { p.gang = null; p.color = "#ef4444"; }
          } else {
            p.gang = null;
            p.color = "#ef4444";
          }
          broadcastFeed(`🔫 ${p.name} joined the streets as a BANDIT!`, "#f87171");
          sendJson(p.ws, { type: "toast", text: "You are now a BANDIT! Weapons unlocked & press [G] for gangs.", color: "#f87171" });
        }
      }

      // Inside private house interior
      if (p.inHouse) {
        const vx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
        const vy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
        if (vx !== 0 || vy !== 0) {
          const len = Math.hypot(vx, vy);
          p.hx += (vx / len) * PLAYER_WALK_SPEED * dt;
          p.hy += (vy / len) * PLAYER_WALK_SPEED * dt;
          p.hx = Math.max(28, Math.min(HOUSE_ROOM.w - 28, p.hx));
          p.hy = Math.max(28, Math.min(HOUSE_ROOM.h - 28, p.hy));
          p.moveSpeed = PLAYER_WALK_SPEED;
        }
        p.input.shotQueued = false;
        continue;
      }

      // Driving car (mouse-cursor steering only; speed 0 = no turning!)
      if (p.carId && cars.has(p.carId)) {
        const car = cars.get(p.carId);
        const spec = CARS[car.modelId] || CARS.sedan;
        car.lastUsedAt = now;

        const throttle = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        const targetSteer = Math.max(-1, Math.min(1, p.input.steer || 0));

        // Smooth wheel response toward cursor angle
        const wheelLerp = 1 - Math.exp(-10 * dt);
        car.steerVal += (targetSteer - car.steerVal) * wheelLerp;

        if (p.input.brake) {
          const decel = spec.accel * 2.2 * dt;
          if (Math.abs(car.speed) <= decel) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * decel;
        } else if (throttle > 0) {
          car.speed = Math.min(spec.maxSpeed, car.speed + spec.accel * dt);
        } else if (throttle < 0) {
          const mult = car.speed > 0 ? 1.85 : 0.85;
          car.speed = Math.max(-spec.maxSpeed * 0.45, car.speed - spec.accel * mult * dt);
        } else {
          const drag = 185 * dt;
          if (Math.abs(car.speed) <= drag) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * drag;
        }

        // Only turn when moving (at speed 0, never turns)
        const absSpeed = Math.abs(car.speed);
        if (Math.abs(car.steerVal) > 0.002 && absSpeed > 4) {
          const lowSpeedFactor = Math.min(1, (absSpeed - 4) / 90);
          const highSpeedStability = 1 - Math.min(0.24, (absSpeed / spec.maxSpeed) * 0.24);
          const dirSign = car.speed >= 0 ? 1 : -1;
          car.angle += car.steerVal * spec.turnSpeed * lowSpeedFactor * highSpeedStability * dirSign * dt;
        }

        car.x += Math.cos(car.angle) * car.speed * dt;
        car.y += Math.sin(car.angle) * car.speed * dt;
        const hitWall = resolveCircleBuildings(car, CAR_RADIUS);
        if (hitWall) {
          if (Math.abs(car.speed) > 130) pushSfx("crash", car.x, car.y);
          car.speed *= 0.35;
        }

        p.x = car.x;
        p.y = car.y;
        p.angle = car.angle;
        p.moveSpeed = Math.abs(car.speed);
        p.input.shotQueued = false;
      } else {
        // Walking outdoors (camera-relative movement)
        p.carId = null;
        const fwd = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        const strafe = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len;
          const ns = strafe / len;
          const ca = p.input.camAngle;
          const cosA = Math.cos(ca);
          const sinA = Math.sin(ca);
          const vx = cosA * nf - sinA * ns;
          const vy = sinA * nf + cosA * ns;
          p.x += vx * PLAYER_WALK_SPEED * dt;
          p.y += vy * PLAYER_WALK_SPEED * dt;
          resolveCircleBuildings(p, PLAYER_RADIUS);
          p.moveSpeed = PLAYER_WALK_SPEED;
        }

        if (p.role !== "citizen" && p.weaponId !== "none" && p.reloadingUntil === 0) {
          const w = WEAPONS[p.weaponId];
          if (w) {
            if (w.auto && p.input.shooting) {
              fireWeapon(p, now);
            } else if (!w.auto && p.input.shotQueued) {
              p.input.shotQueued = false;
              fireWeapon(p, now);
            }
          }
        } else {
          p.input.shotQueued = false;
        }
      }

      if (p.role === "bandit" && p.gang) {
        const terr = SCWorld.getTerritoryAt(world, p.x, p.y);
        if (terr && !terr.isCivic) {
          if (!presence.has(terr.id)) presence.set(terr.id, new Map());
          const m = presence.get(terr.id);
          m.set(p.gang, (m.get(p.gang) || 0) + 1);
        }
      }
    }

    for (const [cid, car] of cars.entries()) {
      if (!car.driverId && (now - car.lastUsedAt) > 300000) cars.delete(cid);
    }

    // 2. Territory capture
    let gangStatsChanged = false;
    for (const ts of territoryStates) {
      if (world.territories[ts.id].isCivic) continue;
      const counts = presence.get(ts.id);
      if (!counts || counts.size === 0) {
        if (ts.progress > 0) {
          ts.progress = Math.max(0, ts.progress - 4 * dt);
          if (ts.progress === 0) ts.capturingGang = null;
        }
        continue;
      }

      let topGang = null, topC = 0, secondC = 0;
      for (const [gName, c] of counts.entries()) {
        if (c > topC) { secondC = topC; topC = c; topGang = gName; }
        else if (c > secondC) { secondC = c; }
      }

      if (topC === secondC) continue;
      if (ts.ownerGang && areAllied(topGang, ts.ownerGang)) {
        if (ts.progress > 0) {
          ts.progress = Math.max(0, ts.progress - 14 * dt);
          if (ts.progress === 0) ts.capturingGang = null;
        }
        continue;
      }

      const rate = (topC - secondC) * 10 * dt;
      if (!ts.capturingGang || ts.capturingGang === topGang) {
        ts.capturingGang = topGang;
        ts.progress = Math.min(100, ts.progress + rate);
      } else {
        ts.progress -= rate;
        if (ts.progress <= 0) {
          ts.capturingGang = topGang;
          ts.progress = Math.abs(ts.progress);
        }
      }

      if (ts.progress >= 100) {
        const gObj = gangs.get(topGang.toLowerCase());
        ts.ownerGang = topGang;
        ts.color = gObj ? gObj.color : "#36c453";
        ts.progress = 0;
        ts.capturingGang = null;
        gangStatsChanged = true;
        markDirty();
        broadcastFeed(`🏴 [${topGang}] captured ${world.territories[ts.id].name}!`, ts.color);
      }
    }

    // 3. Passive territory income for Gangs ONLY (Police earn ONLY from arrests)
    if (now - lastIncomeTime >= 10000) {
      lastIncomeTime = now;
      const gangIncome = new Map();
      for (const ts of territoryStates) {
        if (ts.ownerGang) {
          const inc = world.territories[ts.id].income;
          gangIncome.set(ts.ownerGang, (gangIncome.get(ts.ownerGang) || 0) + inc);
        }
      }
      for (const p of players.values()) {
        if (p.role === "bandit" && p.gang && gangIncome.has(p.gang)) {
          p.cash += gangIncome.get(p.gang);
          syncAccountFromPlayer(p);
        }
      }
    }

    if (gangStatsChanged) {
      broadcastJson({ type: "gangs", gangs: serializeGangs() });
    }

    const counts = getRoleCounts();
    const playerSnap = [];
    for (const p of players.values()) {
      const holdPct = (p.role === "citizen" && p.banditHoldStart > 0)
        ? Math.min(100, Math.round(((now - p.banditHoldStart) / BANDIT_HOLD_MS) * 100))
        : 0;
      let hotRem = 0;
      for (const eff of p.healEffects) {
        const r = Math.ceil((eff.endsAt - now) / 1000);
        if (r > hotRem) hotRem = r;
      }

      playerSnap.push({
        id: p.id, name: p.name, role: p.role, gang: p.gang, color: p.color,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        a: Math.round(p.angle * 1000) / 1000,
        hp: Math.round(p.hp), ar: p.armor, cash: p.cash,
        wpn: p.weaponId, own: p.ownedWeapons, cars: p.ownedCars,
        meds: p.meds, house: p.rentedHouseId,
        inH: p.inHouse, hx: Math.round(p.hx * 10) / 10, hy: Math.round(p.hy * 10) / 10,
        carId: p.carId, ammo: p.ammo, rel: p.reloadingUntil > now ? 1 : 0,
        dn: p.downedUntil > now ? Math.ceil((p.downedUntil - now) / 1000) : 0,
        dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0,
        arr: p.arrested ? 1 : 0,
        bh: holdPct, hot: hotRem, spd: Math.round(p.moveSpeed)
      });
    }

    const carSnap = [];
    for (const car of cars.values()) {
      carSnap.push({
        id: car.id, m: car.modelId,
        x: Math.round(car.x * 10) / 10,
        y: Math.round(car.y * 10) / 10,
        a: Math.round(car.angle * 1000) / 1000,
        spd: Math.round(car.speed),
        c: car.color, hp: car.hp, mhp: car.maxHp,
        pol: car.isPolice ? 1 : 0, drv: car.driverId, own: car.ownerId
      });
    }

    const terrSnap = territoryStates.map((ts) => ({
      id: ts.id, o: ts.ownerGang, c: ts.color, p: Math.round(ts.progress), cg: ts.capturingGang
    }));

    broadcastJson({
      type: "state",
      counts,
      players: playerSnap,
      cars: carSnap,
      territories: terrSnap,
      tracers: pendingTracers,
      sfx: pendingSfx
    });
    pendingTracers = [];
    pendingSfx = [];
  }

  function ensureGameLoop() {
    if (!gameLoopTimer) {
      lastIncomeTime = Date.now();
      gameLoopTimer = setInterval(gameTick, TICK_MS);
    }
  }

  function stopGameLoop() {
    if (gameLoopTimer) {
      clearInterval(gameLoopTimer);
      gameLoopTimer = null;
    }
    pendingTracers = [];
    pendingSfx = [];
    for (const ts of territoryStates) {
      ts.progress = 0;
      ts.capturingGang = null;
    }
  }

  function spawnPlayerSession(ws, id, acc) {
    for (const [oldId, oldP] of players.entries()) {
      if (oldP.accountKey === acc.nameLower) {
        removePlayerCars(oldId);
        players.delete(oldId);
        try { oldP.ws.close(4001, "Signed in from another tab"); } catch (e) {}
      }
    }

    const spawn = findSafeSpawn("citizen", null, acc.rentedHouseId);
    const defaultWpn = acc.ownedWeapons.length > 0 ? acc.ownedWeapons[0] : "none";
    const p = {
      id,
      ws,
      accountKey: acc.nameLower,
      name: acc.name,
      role: "citizen",
      gang: null,
      color: "#e2e8f0",
      x: spawn.x,
      y: spawn.y,
      angle: -Math.PI * 0.5,
      hp: 100,
      maxHp: 100,
      armor: 0,
      maxArmor: 100,
      cash: acc.cash,
      ownedWeapons: [...acc.ownedWeapons],
      ownedCars: [...acc.ownedCars],
      meds: normalizeMeds(acc.meds),
      houseStash: normalizeStash(acc.houseStash),
      rentedHouseId: acc.rentedHouseId || null,
      inHouse: null,
      hx: HOUSE_ROOM.doorX,
      hy: HOUSE_ROOM.doorY - 24,
      weaponId: defaultWpn,
      ammo: WEAPONS[defaultWpn] ? WEAPONS[defaultWpn].magSize : 0,
      carId: null,
      reloadingUntil: 0,
      lastShotAt: 0,
      lastDamagedAt: 0,
      lastMedUseAt: 0,
      healEffects: [],
      downedUntil: 0,
      downedHp: 0,
      downedBy: null,
      deadUntil: 0,
      arrested: false,
      banditHoldStart: 0,
      moveSpeed: 0,
      input: {
        up: false, down: false, left: false, right: false, brake: false,
        steer: 0, camAngle: -Math.PI * 0.5, shooting: false, shotQueued: false
      }
    };

    players.set(id, p);
    ensureGameLoop();

    sendJson(ws, { type: "auth_ok", playerId: id, name: acc.name });
    sendStash(p);
    broadcastFeed(`${acc.name} entered the city as a Citizen.`, "#cbd5e1");
    broadcastJson({ type: "gangs", gangs: serializeGangs() });
  }

  // --- WEBSOCKET EVENTS ---
  wss.on("connection", (ws) => {
    const id = String(nextPlayerId++);
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });

    sendJson(ws, {
      type: "welcome",
      playerId: id,
      season: currentSeason,
      seed: world.seed,
      weapons: WEAPONS,
      armors: ARMOR_ITEMS,
      meds: MED_ITEMS,
      cars: CARS,
      houseRoom: HOUSE_ROOM,
      gangs: serializeGangs(),
      counts: getRoleCounts()
    });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18);
        const password = String(msg.password || "").trim();
        if (name.length < 3) {
          sendJson(ws, { type: "auth_error", message: "Username must be at least 3 characters." });
          return;
        }
        if (password.length < 4 || password.length > 32) {
          sendJson(ws, { type: "auth_error", message: "Password must be between 4 and 32 characters." });
          return;
        }
        const key = name.toLowerCase();
        if (accounts.has(key)) {
          sendJson(ws, { type: "auth_error", message: "That username is already registered. Switch to Sign In." });
          return;
        }

        const acc = {
          name,
          nameLower: key,
          passHash: hashPassword(key, password),
          cash: 450,
          ownedWeapons: ["pistol"],
          ownedCars: ["sedan"],
          meds: { bandage: 1, painkiller: 0, serum: 0, medkit: 0 },
          houseStash: { weapons: [], meds: { bandage: 0, painkiller: 0, serum: 0, medkit: 0 } },
          rentedHouseId: null,
          savedGang: null
        };
        accounts.set(key, acc);
        markDirty();
        saveStateNow();
        spawnPlayerSession(ws, id, acc);
        return;
      }

      if (msg.type === "login") {
        const name = sanitizeText(msg.name, 18);
        const password = String(msg.password || "").trim();
        const key = name.toLowerCase();
        const acc = accounts.get(key);
        if (!acc) {
          sendJson(ws, { type: "auth_error", message: "Account not found. Click Register to create one." });
          return;
        }
        if (acc.passHash !== hashPassword(key, password)) {
          sendJson(ws, { type: "auth_error", message: "Incorrect password for this username." });
          return;
        }
        spawnPlayerSession(ws, id, acc);
        return;
      }

      const p = players.get(id);
      if (!p) return;

      if (msg.type === "input") {
        p.input.up = Boolean(msg.up);
        p.input.down = Boolean(msg.down);
        p.input.left = Boolean(msg.left);
        p.input.right = Boolean(msg.right);
        p.input.brake = Boolean(msg.brake);
        if (typeof msg.steer === "number" && Number.isFinite(msg.steer)) {
          p.input.steer = Math.max(-1, Math.min(1, msg.steer));
        }
        if (typeof msg.camAngle === "number" && Number.isFinite(msg.camAngle)) {
          p.input.camAngle = msg.camAngle;
        }
        if (!p.carId && typeof msg.angle === "number" && Number.isFinite(msg.angle)) {
          p.angle = msg.angle;
        }
        const wantShoot = Boolean(msg.shooting);
        if (wantShoot && !p.input.shooting) p.input.shotQueued = true;
        p.input.shooting = wantShoot;
      }

      else if (msg.type === "bandit_hold") {
        if (p.role !== "citizen" || p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse || isInsidePoliceStation(p)) {
          p.banditHoldStart = 0;
          return;
        }
        if (msg.active) {
          if (p.banditHoldStart === 0) p.banditHoldStart = Date.now();
        } else {
          p.banditHoldStart = 0;
        }
      }

      else if (msg.type === "toggle_police") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (!isInsidePoliceStation(p)) {
          sendJson(ws, { type: "toast", text: "Step inside Police HQ first.", color: "#60a5fa" });
          return;
        }
        if (p.role === "bandit") {
          sendJson(ws, { type: "toast", text: "Bandits cannot join the Police force!", color: "#f87171" });
          return;
        }
        if (p.role === "police") {
          p.role = "citizen";
          p.color = "#e2e8f0";
          removePlayerCars(p.id);
          broadcastFeed(`👮 ${p.name} went off duty (now a Citizen).`, "#94a3b8");
          sendJson(ws, { type: "toast", text: "You are now off duty (Citizen).", color: "#cbd5e1" });
          return;
        }

        const counts = getRoleCounts();
        if (counts.police >= counts.maxPolice) {
          sendJson(ws, {
            type: "toast",
            text: `Police slots are full (${counts.police}/${counts.maxPolice}). Limit: 4 officers per 10 online bandits (Bandits: ${counts.bandits}).`,
            color: "#f87171"
          });
          return;
        }

        p.role = "police";
        p.gang = null;
        p.color = "#2563eb";
        p.banditHoldStart = 0;
        removePlayerCars(p.id);
        broadcastFeed(`🚔 ${p.name} joined the POLICE! (${counts.police + 1}/${counts.maxPolice})`, "#60a5fa");
        sendJson(ws, {
          type: "toast",
          text: "You are now a Police Officer! Arrest downed bandits [E] to earn bounties ($250).",
          color: "#60a5fa"
        });
      }

      // REVIVE DOWNED PLAYER (OR HEAL INJURED ELIGIBLE PLAYER WITH BANDAGE)
      else if (msg.type === "revive_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const downedTarget = findNearestDownedPlayer(p);
        if (downedTarget) {
          if (!canHealOrRevive(p.role, downedTarget.role)) {
            const ruleMsg = p.role === "bandit"
              ? "Bandits can only heal or revive other Bandits!"
              : p.role === "citizen"
                ? "Citizens can only heal or revive other Citizens!"
                : "Police can only heal or revive Citizens and Police!";
            sendJson(ws, { type: "toast", text: ruleMsg, color: "#f87171" });
            return;
          }
          downedTarget.downedUntil = 0;
          downedTarget.downedHp = 0;
          downedTarget.downedBy = null;
          downedTarget.hp = 35;
          pushSfx("revive", downedTarget.x, downedTarget.y);
          sendJson(downedTarget.ws, { type: "toast", text: `💚 ${p.name} revived you!`, color: "#4ade80" });
          broadcastFeed(`💚 ${p.name} revived ${downedTarget.name}!`, "#4ade80");
          return;
        }

        // If nobody is downed nearby, allow healing an injured eligible player using 1 Bandage
        const injured = findNearestInjuredPlayer(p);
        if (injured) {
          if (!canHealOrRevive(p.role, injured.role)) {
            const ruleMsg = p.role === "bandit"
              ? "Bandits can only heal other Bandits!"
              : p.role === "citizen"
                ? "Citizens can only heal other Citizens!"
                : "Police can only heal Citizens and Police!";
            sendJson(ws, { type: "toast", text: ruleMsg, color: "#f87171" });
            return;
          }
          if ((p.meds.bandage || 0) <= 0) {
            sendJson(ws, { type: "toast", text: "You need a Bandage in your inventory to heal another player.", color: "#f5b319" });
            return;
          }
          p.meds.bandage--;
          injured.hp = Math.min(injured.maxHp, injured.hp + 25);
          syncAccountFromPlayer(p);
          pushSfx("med", injured.x, injured.y);
          sendJson(ws, { type: "toast", text: `🩹 You bandaged ${injured.name} (+25 HP).`, color: "#4ade80" });
          sendJson(injured.ws, { type: "toast", text: `🩹 ${p.name} bandaged you (+25 HP)!`, color: "#4ade80" });
        }
      }

      // ARREST DOWNED BANDIT (POLICE ONLY — ONLY WAY POLICE EARN MONEY)
      else if (msg.type === "arrest_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (p.role !== "police") {
          sendJson(ws, { type: "toast", text: "Only Police officers can arrest suspects!", color: "#f87171" });
          return;
        }
        const suspect = findNearestDownedPlayer(p, (t) => t.role === "bandit");
        if (!suspect) {
          sendJson(ws, { type: "toast", text: "No downed Bandit nearby to arrest.", color: "#93c5fd" });
          return;
        }

        suspect.downedUntil = 0;
        suspect.downedHp = 0;
        suspect.downedBy = null;
        suspect.hp = 0;
        suspect.armor = 0;
        suspect.healEffects = [];
        suspect.arrested = true;
        suspect.deadUntil = Date.now() + JAIL_RESPAWN_SECONDS * 1000;

        p.cash += ARREST_BOUNTY;
        syncAccountFromPlayer(p);
        pushSfx("arrest", suspect.x, suspect.y);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚔 Arrested ${suspect.name}! Earned +$${ARREST_BOUNTY} bounty.`, color: "#60a5fa" });
        sendJson(suspect.ws, { type: "toast", text: `🚔 You were arrested by Officer ${p.name}!`, color: "#60a5fa" });
        broadcastFeed(`🚔 Officer ${p.name} arrested ${suspect.name} (+$${ARREST_BOUNTY})!`, "#60a5fa");
      }

      // FINISH OFF / EXECUTE DOWNED PLAYER
      else if (msg.type === "finish_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (p.role === "citizen") {
          sendJson(ws, { type: "toast", text: "Citizens cannot execute players.", color: "#f87171" });
          return;
        }
        const target = findNearestDownedPlayer(p, (t) => {
          if (p.role === "police" && t.role === "police") return false;
          if (p.role === "bandit" && t.role === "bandit" && p.gang && t.gang && areAllied(p.gang, t.gang)) return false;
          return true;
        });
        if (!target) return;
        eliminateDownedPlayer(target, p, Date.now());
      }

      else if (msg.type === "toggle_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        if (p.carId) exitCar(p);
        else tryEnterCar(p);
      }

      else if (msg.type === "spawn_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const pk = findNearbyParking(p);
        if (!pk) {
          sendJson(ws, { type: "toast", text: "Go to a Parking Lot (P) to spawn a vehicle.", color: "#f87171" });
          return;
        }

        let modelId = String(msg.modelId || "");
        if (p.role === "police") {
          modelId = "police_cruiser";
        } else if (!p.ownedCars.includes(modelId) || !CARS[modelId] || CARS[modelId].policeOnly) {
          sendJson(ws, { type: "toast", text: "You do not own this car.", color: "#f87171" });
          return;
        }

        const spec = CARS[modelId];
        removePlayerCars(p.id);

        let sx = pk.spawnX;
        let sy = pk.spawnY;
        for (let tries = 0; tries < 5; tries++) {
          let busy = false;
          for (const other of cars.values()) {
            if (Math.hypot(other.x - sx, other.y - sy) < 48) { busy = true; break; }
          }
          if (!busy) break;
          sx = pk.x + 30 + Math.random() * Math.max(10, pk.w - 60);
          sy = pk.y + 24 + Math.random() * Math.max(10, pk.h - 48);
        }

        const cid = String(nextCarId++);
        cars.set(cid, {
          id: cid,
          ownerId: p.id,
          modelId: spec.id,
          name: spec.name,
          x: sx,
          y: sy,
          angle: pk.spawnAngle || 0,
          speed: 0,
          steerVal: 0,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          color: spec.color,
          isPolice: Boolean(spec.policeOnly),
          driverId: null,
          lastUsedAt: Date.now()
        });

        pushSfx("door", sx, sy);
        sendJson(ws, {
          type: "toast",
          text: `${spec.policeOnly ? "🚔 Police Cruiser" : "🚗 " + spec.name} spawned! Press [F] nearby to drive.`,
          color: spec.policeOnly ? "#60a5fa" : "#4ade80"
        });
      }

      else if (msg.type === "buy_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (!findNearbyDealership(p)) {
          sendJson(ws, { type: "toast", text: "Visit a Dealership (cyan) to buy cars.", color: "#f87171" });
          return;
        }
        const spec = CARS[msg.modelId];
        if (!spec || spec.policeOnly) return;
        if (p.ownedCars.includes(spec.id)) {
          sendJson(ws, { type: "toast", text: `You already own the ${spec.name}.`, color: "#f5b319" });
          return;
        }
        if (p.cash < spec.price) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" });
          return;
        }

        p.cash -= spec.price;
        p.ownedCars.push(spec.id);
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚗 Bought ${spec.name}! Spawn it at any Parking Lot (P).`, color: "#22d3ee" });
      }

      else if (msg.type === "buy_med") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (!findNearbyPharmacy(p)) {
          sendJson(ws, { type: "toast", text: "Visit a Pharmacy (+) to buy medical supplies.", color: "#f87171" });
          return;
        }
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if (p.cash < item.price) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${item.price}).`, color: "#f87171" });
          return;
        }
        if ((p.meds[item.id] || 0) >= 20) {
          sendJson(ws, { type: "toast", text: "Max 20 units of this item in your inventory.", color: "#f5b319" });
          return;
        }
        p.cash -= item.price;
        p.meds[item.id] = (p.meds[item.id] || 0) + 1;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `💊 Bought ${item.name}! Press [SHIFT] to use from inventory.`, color: "#4ade80" });
      }

      else if (msg.type === "use_med") {
        if (p.deadUntil > 0 || p.downedUntil > 0) return;
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if ((p.meds[item.id] || 0) <= 0) {
          sendJson(ws, { type: "toast", text: `You have no ${item.name} in your inventory.`, color: "#f87171" });
          return;
        }
        if (p.hp >= p.maxHp) {
          sendJson(ws, { type: "toast", text: "Your health is already full (100/100).", color: "#f5b319" });
          return;
        }
        const now = Date.now();
        if (now - p.lastMedUseAt < item.cooldownMs) {
          const rem = ((item.cooldownMs - (now - p.lastMedUseAt)) / 1000).toFixed(1);
          sendJson(ws, { type: "toast", text: `Wait ${rem}s before using another medical item.`, color: "#f5b319" });
          return;
        }

        p.meds[item.id]--;
        p.lastMedUseAt = now;
        sendJson(ws, { type: "sfx_me", k: "med" });

        if (item.kind === "instant") {
          p.hp = Math.min(p.maxHp, p.hp + item.heal);
          sendJson(ws, { type: "toast", text: `🩹 Used ${item.name} (+${item.heal} HP).`, color: "#4ade80" });
        } else {
          p.healEffects.push({
            ratePerSec: item.ratePerSec,
            endsAt: now + item.durationSec * 1000
          });
          sendJson(ws, {
            type: "toast",
            text: `💊 Used ${item.name} (+${item.ratePerSec} HP/s for ${item.durationSec}s).`,
            color: "#34d399"
          });
        }
        syncAccountFromPlayer(p);
      }

      else if (msg.type === "rent_house") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const h = findNearbyHouse(p);
        if (!h) {
          sendJson(ws, { type: "toast", text: "Stand near a house in a residential district to rent it.", color: "#f87171" });
          return;
        }
        if (p.rentedHouseId === h.id) {
          sendJson(ws, { type: "toast", text: "You already rent this house! Press [E] to enter.", color: "#4ade80" });
          return;
        }
        const existingRental = houseRentals.get(h.id);
        if (existingRental && existingRental.ownerKey !== p.accountKey) {
          sendJson(ws, { type: "toast", text: `This house is already rented by ${existingRental.ownerName}.`, color: "#f87171" });
          return;
        }
        if (p.cash < h.rentPrice) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${h.rentPrice}) to rent this house.`, color: "#f87171" });
          return;
        }

        if (p.rentedHouseId && houseRentals.get(p.rentedHouseId)?.ownerKey === p.accountKey) {
          houseRentals.delete(p.rentedHouseId);
        }

        p.cash -= h.rentPrice;
        p.rentedHouseId = h.id;
        houseRentals.set(h.id, { ownerKey: p.accountKey, ownerName: p.name });
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, {
          type: "toast",
          text: `🏠 House rented in ${h.districtName}! It is now GREEN on your map. Press [E] to enter.`,
          color: "#4ade80"
        });
      }

      else if (msg.type === "enter_house") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const h = findNearbyHouse(p);
        if (!h || p.rentedHouseId !== h.id) {
          sendJson(ws, { type: "toast", text: "You can only enter your own rented house.", color: "#f87171" });
          return;
        }
        p.inHouse = h.id;
        p.hx = HOUSE_ROOM.doorX;
        p.hy = HOUSE_ROOM.doorY - 26;
        p.banditHoldStart = 0;
        sendJson(ws, { type: "sfx_me", k: "door" });
        sendStash(p);
      }

      else if (msg.type === "exit_house") {
        if (!p.inHouse) return;
        const h = housesById.get(p.inHouse);
        p.inHouse = null;
        if (h) {
          p.x = h.cx;
          p.y = h.y + h.h + 24;
          resolveCircleBuildings(p, PLAYER_RADIUS);
        }
        sendJson(ws, { type: "sfx_me", k: "door" });
      }

      // HOUSE STORAGE DEPOSIT / WITHDRAW
      else if (msg.type === "stash_transfer") {
        if (!p.inHouse || p.deadUntil > 0 || p.downedUntil > 0) return;
        if (Math.hypot(p.hx - HOUSE_ROOM.stashX, p.hy - HOUSE_ROOM.stashY) > 105) {
          sendJson(ws, { type: "toast", text: "Walk closer to the Storage Chest inside your house.", color: "#f5b319" });
          return;
        }
        const dir = msg.direction;
        const kind = msg.kind;
        const itemId = String(msg.itemId || "");

        if (kind === "weapon" && WEAPONS[itemId]) {
          if (dir === "deposit") {
            if (!p.ownedWeapons.includes(itemId)) return;
            p.ownedWeapons = p.ownedWeapons.filter((w) => w !== itemId);
            if (!p.houseStash.weapons.includes(itemId)) p.houseStash.weapons.push(itemId);
            if (p.weaponId === itemId) {
              p.weaponId = p.ownedWeapons.length > 0 ? p.ownedWeapons[0] : "none";
              p.ammo = WEAPONS[p.weaponId] ? WEAPONS[p.weaponId].magSize : 0;
              p.reloadingUntil = 0;
            }
            sendJson(ws, { type: "toast", text: `📦 Stored ${WEAPONS[itemId].name} in House Storage.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            if (!p.houseStash.weapons.includes(itemId)) return;
            p.houseStash.weapons = p.houseStash.weapons.filter((w) => w !== itemId);
            if (!p.ownedWeapons.includes(itemId)) p.ownedWeapons.push(itemId);
            if (p.weaponId === "none") {
              p.weaponId = itemId;
              p.ammo = WEAPONS[itemId].magSize;
            }
            sendJson(ws, { type: "toast", text: `🎒 Withdrew ${WEAPONS[itemId].name} to your inventory.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p);
          sendStash(p);
        } else if (kind === "med" && MED_ITEMS[itemId]) {
          if (dir === "deposit") {
            if ((p.meds[itemId] || 0) <= 0) return;
            p.meds[itemId]--;
            p.houseStash.meds[itemId] = (p.houseStash.meds[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `📦 Stored 1x ${MED_ITEMS[itemId].name}.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            if ((p.houseStash.meds[itemId] || 0) <= 0) return;
            if ((p.meds[itemId] || 0) >= 20) {
              sendJson(ws, { type: "toast", text: "Your inventory is full for this item (max 20).", color: "#f5b319" });
              return;
            }
            p.houseStash.meds[itemId]--;
            p.meds[itemId] = (p.meds[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `🎒 Withdrew 1x ${MED_ITEMS[itemId].name}.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p);
          sendStash(p);
        }
      }

      else if (msg.type === "reload") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.reloadingUntil > 0 || p.carId || p.inHouse || p.role === "citizen") return;
        const w = WEAPONS[p.weaponId];
        if (w && p.ammo < w.magSize) {
          p.reloadingUntil = Date.now() + w.reloadMs;
          pushSfx("reload", p.x, p.y);
        }
      }

      else if (msg.type === "equip") {
        if (p.deadUntil > 0 || p.downedUntil > 0) return;
        if (p.role === "citizen") {
          sendJson(ws, { type: "toast", text: "Citizens cannot equip weapons. Become a Bandit (hold F 5s) or Police.", color: "#f5b319" });
          return;
        }
        if (p.ownedWeapons.includes(msg.weaponId) && WEAPONS[msg.weaponId]) {
          p.weaponId = msg.weaponId;
          p.ammo = WEAPONS[msg.weaponId].magSize;
          p.reloadingUntil = 0;
          sendJson(ws, { type: "sfx_me", k: "reload" });
        }
      }

      else if (msg.type === "buy") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        if (!findNearbyShop(p)) {
          sendJson(ws, { type: "toast", text: "Visit a Gun Shop ($) to buy gear.", color: "#f87171" });
          return;
        }
        if (WEAPONS[msg.itemId]) {
          const w = WEAPONS[msg.itemId];
          const alreadyHave = p.ownedWeapons.includes(w.id) || p.houseStash.weapons.includes(w.id);
          if (alreadyHave) {
            if (!p.ownedWeapons.includes(w.id)) {
              sendJson(ws, { type: "toast", text: `${w.name} is stored in your House Storage.`, color: "#f5b319" });
            } else if (p.role === "citizen") {
              sendJson(ws, { type: "toast", text: `${w.name} is already in your inventory.`, color: "#f5b319" });
            } else {
              p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
              sendJson(ws, { type: "toast", text: `Equipped: ${w.name}`, color: "#4ade80" });
            }
            return;
          }
          if (p.cash < w.price) {
            sendJson(ws, { type: "toast", text: `Not enough cash ($${w.price}).`, color: "#f87171" });
            return;
          }
          p.cash -= w.price;
          p.ownedWeapons.push(w.id);
          if (p.role !== "citizen") {
            p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
          }
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "sfx_me", k: "cash" });
          sendJson(ws, {
            type: "toast",
            text: p.role === "citizen"
              ? `Bought ${w.name} (stored in Inventory [SHIFT] until you become Bandit or Police).`
              : `Bought and equipped ${w.name}!`,
            color: "#4ade80"
          });
        } else if (ARMOR_ITEMS[msg.itemId]) {
          const a = ARMOR_ITEMS[msg.itemId];
          if (p.armor >= p.maxArmor) {
            sendJson(ws, { type: "toast", text: "Your armor vest is already at 100%.", color: "#f5b319" });
            return;
          }
          if (p.cash < a.price) {
            sendJson(ws, { type: "toast", text: `Not enough cash ($${a.price}).`, color: "#f87171" });
            return;
          }
          p.cash -= a.price;
          p.armor = Math.min(p.maxArmor, p.armor + a.armor);
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "sfx_me", k: "cash" });
          sendJson(ws, { type: "toast", text: `Armor equipped (${p.armor}/${p.maxArmor}).`, color: "#38bdf8" });
        }
      }

      else if (msg.type === "gang") {
        if (p.role !== "bandit") {
          sendJson(ws, { type: "toast", text: "Only Bandits can form gangs! Hold [F] for 5s as a Citizen.", color: "#f87171" });
          return;
        }
        if (msg.action === "set") {
          const g = getOrCreateGang(msg.name);
          if (!g) {
            p.gang = null; p.color = "#ef4444";
            sendJson(ws, { type: "toast", text: "You left your gang (Solo Bandit).", color: "#cbd5e1" });
          } else {
            p.gang = g.name; p.color = g.color;
            broadcastFeed(`${p.name} now represents [${g.name}]!`, g.color);
          }
          syncAccountFromPlayer(p);
          broadcastJson({ type: "gangs", gangs: serializeGangs() });
        } else if (msg.action === "ally") {
          if (!p.gang) {
            sendJson(ws, { type: "toast", text: "Join a gang first to make alliances.", color: "#f87171" });
            return;
          }
          const myG = gangs.get(p.gang.toLowerCase());
          const targetG = gangs.get(String(msg.targetName || "").trim().toLowerCase());
          if (!myG || !targetG || myG.key === targetG.key) {
            sendJson(ws, { type: "toast", text: "Target gang not found.", color: "#f87171" });
            return;
          }
          if (myG.allies.has(targetG.key)) {
            myG.allies.delete(targetG.key);
            targetG.allies.delete(myG.key);
            broadcastFeed(`Alliance ended between [${myG.name}] and [${targetG.name}].`, "#f87171");
          } else {
            myG.allies.add(targetG.key);
            targetG.allies.add(myG.key);
            broadcastFeed(`🤝 [${myG.name}] and [${targetG.name}] are now ALLIES!`, "#c084fc");
          }
          markDirty();
          broadcastJson({ type: "gangs", gangs: serializeGangs() });
        }
      }
    });

    ws.on("close", () => {
      const p = players.get(id);
      if (p) {
        syncAccountFromPlayer(p);
        exitCar(p);
        removePlayerCars(id);
        players.delete(id);
        broadcastFeed(`${p.name} left the city.`, "#94a3b8");
        if (players.size === 0) {
          stopGameLoop();
          if (saveDirty) saveStateNow();
        }
      }
    });
  });

  setInterval(async () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }

    if (saveDirty) await saveStateNow();

    const realSeason = getCurrentSeasonId();
    if (realSeason !== currentSeason) {
      initSeason(realSeason);
      await wipeOldSeasonsInDb(currentSeason);
      for (const p of players.values()) {
        sendJson(p.ws, { type: "wipe", season: currentSeason, seed: world.seed });
      }
      players.clear();
      stopGameLoop();
    }
  }, 25000);
}
