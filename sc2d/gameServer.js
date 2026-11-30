// =========================================================================
// sc2d/gameServer.js — Módulo Street Conquesters 2D (ES Module)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import "./worldGen.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCWorld = globalThis.SCWorld;

// --- CONFIGURAÇÕES AJUSTÁVEIS ---
const TICK_RATE = 25;                // 25 atualizações/s (mais fluidez na rede)
const TICK_MS = 1000 / TICK_RATE;
const PLAYER_RADIUS = 14;
const PLAYER_WALK_SPEED = 115;       // Velocidade de caminhada
const CAR_RADIUS = 22;
const RESPAWN_SECONDS = 8;
const INTERACT_DIST = 140;
const HOUSE_INTERACT_DIST = 105;
const CAR_ENTER_DIST = 64;
const BANDIT_HOLD_MS = 5000;         // 5s segurando F para virar bandido

// Regeneração passiva exclusiva do Cidadão
const CITIZEN_REGEN_DELAY_MS = 4000; // Espera 4s sem levar dano
const CITIZEN_REGEN_PER_SEC = 4.5;   // +4.5 HP/s

// Regra da Polícia: 4 policiais a cada 10 bandidos online
const POLICE_PER_BLOCK = 4;
const BANDITS_PER_BLOCK = 10;
const POLICE_MIN_SLOTS = 0;          // Mude para 1 se quiser testar polícia sozinha

// --- CATÁLOGO DE ARMAS ---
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

// --- CATÁLOGO DE COLETES ---
const ARMOR_ITEMS = {
  vest_light: { id: "vest_light", name: "Colete Leve (+50)", price: 250, armor: 50 },
  vest_heavy: { id: "vest_heavy", name: "Colete Pesado (100)", price: 550, armor: 100 }
};

// --- CATÁLOGO DE MEDICAMENTOS (FARMÁCIA) ---
const MED_ITEMS = {
  bandage: {
    id: "bandage", name: "Bandagem", price: 55,
    kind: "instant", heal: 25, cooldownMs: 2500,
    desc: "+25 HP instantâneo (uso rápido)"
  },
  painkiller: {
    id: "painkiller", name: "Painkillers", price: 95,
    kind: "hot", ratePerSec: 5, durationSec: 12, cooldownMs: 3000,
    desc: "Regeneração constante (+5 HP/s por 12s = +60 HP)"
  },
  serum: {
    id: "serum", name: "Soro Rápido", price: 135,
    kind: "hot", ratePerSec: 12, durationSec: 5, cooldownMs: 3000,
    desc: "Regeneração acelerada (+12 HP/s por 5s = +60 HP)"
  },
  medkit: {
    id: "medkit", name: "Kit Médico", price: 195,
    kind: "instant", heal: 80, cooldownMs: 5000,
    desc: "+80 HP instantâneo (recuperação pesada)"
  }
};

// --- CATÁLOGO DE CARROS (direção progressiva ajustada) ---
const CARS = {
  sedan: {
    id: "sedan", name: "Sedan Popular", price: 0,
    maxSpeed: 295, accel: 245, turnSpeed: 2.55, maxHp: 120, color: "#94a3b8",
    policeOnly: false
  },
  hatch: {
    id: "hatch", name: "Hatch Turbo", price: 650,
    maxSpeed: 355, accel: 310, turnSpeed: 2.85, maxHp: 110, color: "#f97316",
    policeOnly: false
  },
  muscle: {
    id: "muscle", name: "Muscle V8", price: 1400,
    maxSpeed: 405, accel: 345, turnSpeed: 2.65, maxHp: 150, color: "#dc2626",
    policeOnly: false
  },
  suv: {
    id: "suv", name: "SUV Blindado", price: 2200,
    maxSpeed: 335, accel: 255, turnSpeed: 2.35, maxHp: 280, color: "#475569",
    policeOnly: false
  },
  super: {
    id: "super", name: "Super GT", price: 3800,
    maxSpeed: 465, accel: 415, turnSpeed: 2.95, maxHp: 130, color: "#eab308",
    policeOnly: false
  },
  police_cruiser: {
    id: "police_cruiser", name: "Viatura Policial", price: 0,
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

export function attachSC2D(app, server, db = null) {
  let currentSeason = "";
  let world = null;
  let housesById = new Map();
  let territoryStates = [];
  const accounts = new Map();     // nameLower -> account
  const houseRentals = new Map(); // houseId -> { ownerKey, ownerName }
  const gangs = new Map();        // gangLower -> gang
  const players = new Map();      // playerId -> live player
  const cars = new Map();         // carId -> live car

  let pendingTracers = [];
  let nextPlayerId = 1;
  let nextCarId = 1;
  let lastIncomeTime = Date.now();
  let gameLoopTimer = null;
  let saveDirty = false;
  let saveInFlight = false;

  // --- PERSISTÊNCIA NO POSTGRESQL (TABELA kvstore + WIPE MENSAL) ---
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
      console.error("[SC2D] Erro ao salvar estado:", e.message);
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
            ownedWeapons: Array.isArray(a.ownedWeapons) && a.ownedWeapons.length ? a.ownedWeapons : ["pistol"],
            ownedCars: Array.isArray(a.ownedCars) && a.ownedCars.length ? a.ownedCars : ["sedan"],
            meds: a.meds ? normalizeMeds(a.meds) : { bandage: 1, painkiller: 0, serum: 0, medkit: 0 },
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
      console.log(`[SC2D] Estado restaurado (${accounts.size} contas, ${houseRentals.size} casas alugadas).`);
    } catch (e) {
      console.error("[SC2D] Erro ao carregar estado do banco:", e.message);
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
    console.log(
      `[SC2D] Temporada ${currentSeason} | Bairros: ${world.territories.length} | ` +
      `Farmácias: ${world.pharmacies.length} | Casas: ${world.houses.length}`
    );
  }

  initSeason(getCurrentSeasonId());
  if (db) {
    setTimeout(async () => {
      await loadSeasonFromDb(currentSeason);
      await wipeOldSeasonsInDb(currentSeason);
    }, 1500);
  }

  // --- ROTAS HTTP ISOLADAS EM /sc2d ---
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

  // --- WEBSOCKET ISOLADO EM /sc2d/ws ---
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
    if (!world.policeStation) return false;
    return SCWorld.pointInRect(p.x, p.y, world.policeStation.interior);
  }

  function findNearbyShop(p) {
    for (const s of world.shops) {
      if (Math.hypot(p.x - s.x, p.y - s.y) <= INTERACT_DIST) return s;
    }
    return null;
  }

  function findNearbyDealership(p) {
    for (const d of world.dealerships) {
      if (Math.hypot(p.x - d.x, p.y - d.y) <= INTERACT_DIST) return d;
    }
    return null;
  }

  function findNearbyPharmacy(p) {
    for (const ph of world.pharmacies) {
      if (Math.hypot(p.x - ph.x, p.y - ph.y) <= INTERACT_DIST) return ph;
    }
    return null;
  }

  function findNearbyParking(p) {
    for (const pk of world.parkings) {
      const m = 42;
      if (p.x >= pk.x - m && p.x <= pk.x + pk.w + m && p.y >= pk.y - m && p.y <= pk.y + pk.h + m) {
        return pk;
      }
    }
    return null;
  }

  function findNearbyHouse(p) {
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
    }
  }

  function tryEnterCar(p) {
    if (p.carId || p.deadUntil > 0) return false;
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
      sendJson(p.ws, { type: "toast", text: "Apenas policiais podem dirigir uma viatura!", color: "#60a5fa" });
      return true;
    }
    if (!bestCar.isPolice && bestCar.ownerId !== p.id) {
      sendJson(p.ws, { type: "toast", text: "Este carro pertence a outro jogador.", color: "#f87171" });
      return true;
    }

    bestCar.driverId = p.id;
    bestCar.steerVal = 0;
    bestCar.lastUsedAt = Date.now();
    p.carId = bestCar.id;
    p.x = bestCar.x;
    p.y = bestCar.y;
    p.banditHoldStart = 0;
    return true;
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
    if (shooter.carId || shooter.role === "citizen") return;
    const w = WEAPONS[shooter.weaponId];
    if (!w) return;
    if (now - shooter.lastShotAt < w.fireRateMs) return;

    if (shooter.ammo <= 0) {
      shooter.reloadingUntil = now + w.reloadMs;
      return;
    }

    shooter.lastShotAt = now;
    shooter.ammo--;

    const x1 = shooter.x + Math.cos(shooter.angle) * (PLAYER_RADIUS + 4);
    const y1 = shooter.y + Math.sin(shooter.angle) * (PLAYER_RADIUS + 4);
    const x2 = x1 + Math.cos(shooter.angle) * w.maxRange;
    const y2 = y1 + Math.sin(shooter.angle) * w.maxRange;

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
      if (target.id === shooter.id || target.deadUntil > 0 || target.carId) continue;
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
      if (hitCar.hp <= 0) {
        if (hitCar.driverId) {
          const drv = players.get(hitCar.driverId);
          if (drv) {
            exitCar(drv);
            drv.hp = Math.max(10, drv.hp - 35);
            drv.lastDamagedAt = now;
            sendJson(drv.ws, { type: "toast", text: "💥 Seu veículo foi destruído!", color: "#f87171" });
          }
        }
        cars.delete(hitCar.id);
      }
    } else if (hitPlayer) {
      let dmg = calcDmg();
      hitPlayer.lastDamagedAt = now;
      if (hitPlayer.armor > 0) {
        const absorbed = Math.min(hitPlayer.armor, Math.ceil(dmg * 0.75));
        hitPlayer.armor -= absorbed;
        dmg -= absorbed;
      }
      hitPlayer.hp -= dmg;

      if (hitPlayer.hp <= 0) {
        hitPlayer.hp = 0;
        hitPlayer.armor = 0;
        hitPlayer.healEffects = [];
        hitPlayer.deadUntil = now + RESPAWN_SECONDS * 1000;
        hitPlayer.reloadingUntil = 0;
        hitPlayer.banditHoldStart = 0;

        const reward = (shooter.role === "police" && hitPlayer.role === "bandit") ? 200 : 150;
        shooter.cash += reward;
        syncAccountFromPlayer(shooter);
        broadcastFeed(`☠ ${shooter.name} derrubou ${hitPlayer.name} (+$${reward})`, "#fb7185");
      }
    }

    pendingTracers.push({
      x1: Math.round(x1), y1: Math.round(y1),
      x2: Math.round(hitX), y2: Math.round(hitY),
      hit: Boolean(hitPlayer || hitCar)
    });

    if (shooter.ammo <= 0) {
      shooter.reloadingUntil = now + w.reloadMs;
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

    // 1. Atualiza jogadores, cura e carros
    for (const p of players.values()) {
      if (p.deadUntil > 0) {
        if (now >= p.deadUntil) {
          const sp = findSafeSpawn(p.role, p.gang, p.rentedHouseId);
          p.x = sp.x; p.y = sp.y;
          p.hp = p.maxHp; p.deadUntil = 0;
          p.healEffects = [];
          p.ammo = WEAPONS[p.weaponId].magSize;
        }
        continue;
      }

      // Regeneração passiva APENAS para Cidadão (Bandido e Polícia não regeneram sozinhos)
      if (p.role === "citizen" && p.hp < p.maxHp && (now - p.lastDamagedAt) >= CITIZEN_REGEN_DELAY_MS) {
        p.hp = Math.min(p.maxHp, p.hp + CITIZEN_REGEN_PER_SEC * dt);
      }

      // Efeitos ativos de medicamentos (Painkillers / Soro Rápido)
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
        p.ammo = WEAPONS[p.weaponId].magSize;
      }

      // Segurar F por 5s para Cidadão virar Bandido
      if (p.role === "citizen" && !p.carId && p.banditHoldStart > 0) {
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
          broadcastFeed(`🔫 ${p.name} virou BANDIDO!`, "#f87171");
          sendJson(p.ws, { type: "toast", text: "Você agora é BANDIDO! Armas liberadas e [G] para gangues.", color: "#f87171" });
        }
      }

      // Movimento: Dirigindo carro OU a pé (relativo à câmera rotacionada)
      if (p.carId && cars.has(p.carId)) {
        const car = cars.get(p.carId);
        const spec = CARS[car.modelId] || CARS.sedan;
        car.lastUsedAt = now;

        const throttle = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        const rawSteer = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);

        // Direção progressiva: suave no toquinho, mais rápida segurando no meio/fim
        if (rawSteer !== 0) {
          const opposing = Math.sign(car.steerVal) !== 0 && Math.sign(car.steerVal) !== rawSteer;
          const rampRate = opposing ? 4.8 : 1.75;
          car.steerVal = Math.max(-1, Math.min(1, car.steerVal + rawSteer * rampRate * dt));
        } else {
          const returnRate = 6.5 * dt;
          if (Math.abs(car.steerVal) <= returnRate) car.steerVal = 0;
          else car.steerVal -= Math.sign(car.steerVal) * returnRate;
        }

        if (p.input.brake) {
          const decel = spec.accel * 2.2 * dt;
          if (Math.abs(car.speed) <= decel) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * decel;
        } else if (throttle > 0) {
          car.speed = Math.min(spec.maxSpeed, car.speed + spec.accel * dt);
        } else if (throttle < 0) {
          const mult = car.speed > 0 ? 1.8 : 0.85;
          car.speed = Math.max(-spec.maxSpeed * 0.45, car.speed - spec.accel * mult * dt);
        } else {
          const drag = 185 * dt;
          if (Math.abs(car.speed) <= drag) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * drag;
        }

        if (Math.abs(car.steerVal) > 0.001 && Math.abs(car.speed) > 6) {
          const absS = Math.abs(car.steerVal);
          const curvedSteer = Math.sign(car.steerVal) * (0.18 * absS + 0.82 * absS * absS);
          const lowSpeedFactor = Math.min(1, Math.abs(car.speed) / 95);
          const highSpeedStability = 1 - Math.min(0.24, (Math.abs(car.speed) / spec.maxSpeed) * 0.24);
          const dirSign = car.speed >= 0 ? 1 : -1;
          car.angle += curvedSteer * spec.turnSpeed * lowSpeedFactor * highSpeedStability * dirSign * dt;
        }

        car.x += Math.cos(car.angle) * car.speed * dt;
        car.y += Math.sin(car.angle) * car.speed * dt;
        const hitWall = resolveCircleBuildings(car, CAR_RADIUS);
        if (hitWall) car.speed *= 0.35;

        p.x = car.x;
        p.y = car.y;
        p.angle = car.angle;
        p.input.shotQueued = false;
      } else {
        p.carId = null;
        // Movimento relativo à câmera rotacionada (W = cima na tela, A/D = esquerda/direita na tela)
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
        }

        // Disparo apenas para Bandido e Polícia
        if (p.role !== "citizen" && p.reloadingUntil === 0) {
          const w = WEAPONS[p.weaponId];
          if (w.auto && p.input.shooting) {
            fireWeapon(p, now);
          } else if (!w.auto && p.input.shotQueued) {
            p.input.shotQueued = false;
            fireWeapon(p, now);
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

    // 2. Atualiza conquista de bairros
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
        broadcastFeed(`🏴 [${topGang}] dominou ${world.territories[ts.id].name}!`, ts.color);
      }
    }

    // 3. Renda passiva a cada 10s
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
        } else if (p.role === "police") {
          p.cash += 30;
          syncAccountFromPlayer(p);
        }
      }
    }

    if (gangStatsChanged) {
      broadcastJson({ type: "gangs", gangs: serializeGangs() });
    }

    const counts = getRoleCounts();

    // Envia posições com precisão decimal (0.1 px) para interpolação suave no cliente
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
        meds: p.meds, house: p.rentedHouseId, carId: p.carId,
        ammo: p.ammo, rel: p.reloadingUntil > now ? 1 : 0,
        dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0,
        bh: holdPct, hot: hotRem
      });
    }

    const carSnap = [];
    for (const car of cars.values()) {
      carSnap.push({
        id: car.id, m: car.modelId,
        x: Math.round(car.x * 10) / 10,
        y: Math.round(car.y * 10) / 10,
        a: Math.round(car.angle * 1000) / 1000,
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
      tracers: pendingTracers
    });
    pendingTracers = [];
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
        try { oldP.ws.close(4001, "Login em outra aba"); } catch (e) {}
      }
    }

    const spawn = findSafeSpawn("citizen", null, acc.rentedHouseId);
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
      rentedHouseId: acc.rentedHouseId || null,
      weaponId: "pistol",
      ammo: WEAPONS.pistol.magSize,
      carId: null,
      reloadingUntil: 0,
      lastShotAt: 0,
      lastDamagedAt: 0,
      lastMedUseAt: 0,
      healEffects: [],
      deadUntil: 0,
      banditHoldStart: 0,
      input: {
        up: false, down: false, left: false, right: false, brake: false,
        camAngle: -Math.PI * 0.5, shooting: false, shotQueued: false
      }
    };

    players.set(id, p);
    ensureGameLoop();

    sendJson(ws, { type: "auth_ok", playerId: id, name: acc.name });
    broadcastFeed(`${acc.name} entrou na cidade como Cidadão.`, "#cbd5e1");
    broadcastJson({ type: "gangs", gangs: serializeGangs() });
  }

  // --- CONEXÕES WEBSOCKET ---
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
          sendJson(ws, { type: "auth_error", message: "O nome precisa ter pelo menos 3 letras." });
          return;
        }
        if (password.length < 4 || password.length > 32) {
          sendJson(ws, { type: "auth_error", message: "A senha precisa ter entre 4 e 32 caracteres." });
          return;
        }
        const key = name.toLowerCase();
        if (accounts.has(key)) {
          sendJson(ws, { type: "auth_error", message: "Este nome já está registrado! Use a aba Entrar." });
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
          sendJson(ws, { type: "auth_error", message: "Conta não encontrada. Clique em Registrar para criar." });
          return;
        }
        if (acc.passHash !== hashPassword(key, password)) {
          sendJson(ws, { type: "auth_error", message: "Senha incorreta para este nome!" });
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
        if (p.role !== "citizen" || p.deadUntil > 0 || p.carId || isInsidePoliceStation(p)) {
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
        if (p.deadUntil > 0 || p.carId) return;
        if (!isInsidePoliceStation(p)) {
          sendJson(ws, { type: "toast", text: "Entre na Delegacia (DP) para usar esta opção.", color: "#60a5fa" });
          return;
        }
        if (p.role === "police") {
          p.role = "citizen";
          p.color = "#e2e8f0";
          removePlayerCars(p.id);
          broadcastFeed(`👮 ${p.name} saiu do serviço policial (agora é Cidadão).`, "#94a3b8");
          sendJson(ws, { type: "toast", text: "Você voltou a ser Cidadão (armas guardadas, regeneração ativa).", color: "#cbd5e1" });
          return;
        }

        const counts = getRoleCounts();
        if (counts.police >= counts.maxPolice) {
          sendJson(ws, {
            type: "toast",
            text: `Vagas na Polícia cheias (${counts.police}/${counts.maxPolice})! Limite: 4 policiais a cada 10 bandidos online (Bandidos: ${counts.bandits}).`,
            color: "#f87171"
          });
          return;
        }

        p.role = "police";
        p.gang = null;
        p.color = "#2563eb";
        p.banditHoldStart = 0;
        removePlayerCars(p.id);
        broadcastFeed(`🚔 ${p.name} entrou para a POLÍCIA! (${counts.police + 1}/${counts.maxPolice})`, "#60a5fa");
        sendJson(ws, { type: "toast", text: "Você agora é POLICIAL! Pegue sua viatura no estacionamento da frente.", color: "#60a5fa" });
      }

      else if (msg.type === "toggle_car") {
        if (p.deadUntil > 0) return;
        if (p.carId) exitCar(p);
        else tryEnterCar(p);
      }

      else if (msg.type === "spawn_car") {
        if (p.deadUntil > 0 || p.carId) return;
        const pk = findNearbyParking(p);
        if (!pk) {
          sendJson(ws, { type: "toast", text: "Vá até um estacionamento (P) para puxar um veículo!", color: "#f87171" });
          return;
        }

        let modelId = String(msg.modelId || "");
        if (p.role === "police") {
          modelId = "police_cruiser";
        } else if (!p.ownedCars.includes(modelId) || !CARS[modelId] || CARS[modelId].policeOnly) {
          sendJson(ws, { type: "toast", text: "Você não possui este carro.", color: "#f87171" });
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

        sendJson(ws, {
          type: "toast",
          text: `${spec.policeOnly ? "🚔 Viatura Policial" : "🚗 " + spec.name} estacionada! Aperte [F] perto dela para dirigir.`,
          color: spec.policeOnly ? "#60a5fa" : "#4ade80"
        });
      }

      else if (msg.type === "buy_car") {
        if (p.deadUntil > 0 || p.carId) return;
        if (!findNearbyDealership(p)) {
          sendJson(ws, { type: "toast", text: "Vá até uma Concessionária (ciano) para comprar carros!", color: "#f87171" });
          return;
        }
        const spec = CARS[msg.modelId];
        if (!spec || spec.policeOnly) return;
        if (p.ownedCars.includes(spec.id)) {
          sendJson(ws, { type: "toast", text: `Você já possui o ${spec.name}!`, color: "#f5b319" });
          return;
        }
        if (p.cash < spec.price) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${spec.price})!`, color: "#f87171" });
          return;
        }

        p.cash -= spec.price;
        p.ownedCars.push(spec.id);
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "toast", text: `🚗 Comprou ${spec.name}! Puxe em qualquer estacionamento (P).`, color: "#22d3ee" });
      }

      // COMPRAR MEDICAMENTOS NA FARMÁCIA
      else if (msg.type === "buy_med") {
        if (p.deadUntil > 0 || p.carId) return;
        if (!findNearbyPharmacy(p)) {
          sendJson(ws, { type: "toast", text: "Vá até uma Farmácia (+) para comprar remédios!", color: "#f87171" });
          return;
        }
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if (p.cash < item.price) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${item.price})!`, color: "#f87171" });
          return;
        }
        if ((p.meds[item.id] || 0) >= 20) {
          sendJson(ws, { type: "toast", text: "Limite máximo de 20 unidades deste item no inventário.", color: "#f5b319" });
          return;
        }
        p.cash -= item.price;
        p.meds[item.id] = (p.meds[item.id] || 0) + 1;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "toast", text: `💊 Comprou ${item.name}! Aperte [SHIFT] para usar no inventário.`, color: "#4ade80" });
      }

      // USAR MEDICAMENTO DO INVENTÁRIO (SHIFT)
      else if (msg.type === "use_med") {
        if (p.deadUntil > 0) return;
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if ((p.meds[item.id] || 0) <= 0) {
          sendJson(ws, { type: "toast", text: `Você não tem ${item.name} no inventário.`, color: "#f87171" });
          return;
        }
        if (p.hp >= p.maxHp) {
          sendJson(ws, { type: "toast", text: "Sua vida já está cheia (100/100)!", color: "#f5b319" });
          return;
        }
        const now = Date.now();
        if (now - p.lastMedUseAt < item.cooldownMs) {
          const rem = ((item.cooldownMs - (now - p.lastMedUseAt)) / 1000).toFixed(1);
          sendJson(ws, { type: "toast", text: `Aguarde ${rem}s para usar outro medicamento.`, color: "#f5b319" });
          return;
        }

        p.meds[item.id]--;
        p.lastMedUseAt = now;

        if (item.kind === "instant") {
          p.hp = Math.min(p.maxHp, p.hp + item.heal);
          sendJson(ws, { type: "toast", text: `🩹 Usou ${item.name} (+${item.heal} HP)!`, color: "#4ade80" });
        } else {
          p.healEffects.push({
            ratePerSec: item.ratePerSec,
            endsAt: now + item.durationSec * 1000
          });
          sendJson(ws, {
            type: "toast",
            text: `💊 Usou ${item.name} (+${item.ratePerSec} HP/s por ${item.durationSec}s)!`,
            color: "#34d399"
          });
        }
        syncAccountFromPlayer(p);
      }

      // ALUGAR CASA EM ÁREA RESIDENCIAL
      else if (msg.type === "rent_house") {
        if (p.deadUntil > 0 || p.carId) return;
        const h = findNearbyHouse(p);
        if (!h) {
          sendJson(ws, { type: "toast", text: "Chegue perto de uma casa em área residencial para alugar!", color: "#f87171" });
          return;
        }
        if (p.rentedHouseId === h.id) {
          sendJson(ws, { type: "toast", text: "Você já aluga esta casa!", color: "#4ade80" });
          return;
        }
        const existingRental = houseRentals.get(h.id);
        if (existingRental && existingRental.ownerKey !== p.accountKey) {
          sendJson(ws, { type: "toast", text: `Esta casa já está alugada por ${existingRental.ownerName}.`, color: "#f87171" });
          return;
        }
        if (p.cash < h.rentPrice) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${h.rentPrice}) para alugar esta casa!`, color: "#f87171" });
          return;
        }

        // Libera casa anterior se já tinha uma
        if (p.rentedHouseId && houseRentals.get(p.rentedHouseId)?.ownerKey === p.accountKey) {
          houseRentals.delete(p.rentedHouseId);
        }

        p.cash -= h.rentPrice;
        p.rentedHouseId = h.id;
        houseRentals.set(h.id, { ownerKey: p.accountKey, ownerName: p.name });
        syncAccountFromPlayer(p);
        sendJson(ws, {
          type: "toast",
          text: `🏠 Casa alugada em ${h.districtName}! Ela agora aparece em VERDE no seu mapa.`,
          color: "#4ade80"
        });
      }

      else if (msg.type === "reload") {
        if (p.deadUntil > 0 || p.reloadingUntil > 0 || p.carId || p.role === "citizen") return;
        const w = WEAPONS[p.weaponId];
        if (p.ammo < w.magSize) p.reloadingUntil = Date.now() + w.reloadMs;
      }

      else if (msg.type === "equip") {
        if (p.deadUntil > 0) return;
        if (p.role === "citizen") {
          sendJson(ws, { type: "toast", text: "Cidadãos não podem empunhar armas! Vire Bandido (segure F 5s) ou Policial.", color: "#f5b319" });
          return;
        }
        if (p.ownedWeapons.includes(msg.weaponId) && WEAPONS[msg.weaponId]) {
          p.weaponId = msg.weaponId;
          p.ammo = WEAPONS[msg.weaponId].magSize;
          p.reloadingUntil = 0;
        }
      }

      else if (msg.type === "buy") {
        if (p.deadUntil > 0 || p.carId) return;
        if (!findNearbyShop(p)) {
          sendJson(ws, { type: "toast", text: "Chegue perto de uma loja dourada ($) para comprar!", color: "#f87171" });
          return;
        }
        if (WEAPONS[msg.itemId]) {
          const w = WEAPONS[msg.itemId];
          if (p.ownedWeapons.includes(w.id)) {
            if (p.role === "citizen") {
              sendJson(ws, { type: "toast", text: `${w.name} já está no seu inventário (vire Bandido ou Policial para usar).`, color: "#f5b319" });
            } else {
              p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
              sendJson(ws, { type: "toast", text: `Equipado: ${w.name}`, color: "#4ade80" });
            }
            return;
          }
          if (p.cash < w.price) {
            sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${w.price})!`, color: "#f87171" });
            return;
          }
          p.cash -= w.price;
          p.ownedWeapons.push(w.id);
          if (p.role !== "citizen") {
            p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
          }
          syncAccountFromPlayer(p);
          sendJson(ws, {
            type: "toast",
            text: p.role === "citizen"
              ? `Comprou ${w.name} (guardada no inventário [SHIFT] até virar Bandido ou Policial).`
              : `Comprou e equipou ${w.name}!`,
            color: "#4ade80"
          });
        } else if (ARMOR_ITEMS[msg.itemId]) {
          const a = ARMOR_ITEMS[msg.itemId];
          if (p.armor >= p.maxArmor) {
            sendJson(ws, { type: "toast", text: "Seu colete já está 100%!", color: "#f5b319" });
            return;
          }
          if (p.cash < a.price) {
            sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${a.price})!`, color: "#f87171" });
            return;
          }
          p.cash -= a.price;
          p.armor = Math.min(p.maxArmor, p.armor + a.armor);
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "toast", text: `Colete equipado (${p.armor}/${p.maxArmor})!`, color: "#38bdf8" });
        }
      }

      else if (msg.type === "gang") {
        if (p.role !== "bandit") {
          sendJson(ws, { type: "toast", text: "Apenas BANDIDOS podem formar gangues! Segure [F] por 5s como Cidadão.", color: "#f87171" });
          return;
        }
        if (msg.action === "set") {
          const g = getOrCreateGang(msg.name);
          if (!g) {
            p.gang = null; p.color = "#ef4444";
            sendJson(ws, { type: "toast", text: "Você saiu da gangue (Bandido Solo).", color: "#cbd5e1" });
          } else {
            p.gang = g.name; p.color = g.color;
            broadcastFeed(`${p.name} agora representa [${g.name}]!`, g.color);
          }
          syncAccountFromPlayer(p);
          broadcastJson({ type: "gangs", gangs: serializeGangs() });
        } else if (msg.action === "ally") {
          if (!p.gang) {
            sendJson(ws, { type: "toast", text: "Entre em uma gangue primeiro para fazer alianças.", color: "#f87171" });
            return;
          }
          const myG = gangs.get(p.gang.toLowerCase());
          const targetG = gangs.get(String(msg.targetName || "").trim().toLowerCase());
          if (!myG || !targetG || myG.key === targetG.key) {
            sendJson(ws, { type: "toast", text: "Gangue alvo não encontrada.", color: "#f87171" });
            return;
          }
          if (myG.allies.has(targetG.key)) {
            myG.allies.delete(targetG.key);
            targetG.allies.delete(myG.key);
            broadcastFeed(`Aliança encerrada entre [${myG.name}] e [${targetG.name}]!`, "#f87171");
          } else {
            myG.allies.add(targetG.key);
            targetG.allies.add(myG.key);
            broadcastFeed(`🤝 [${myG.name}] e [${targetG.name}] agora são ALIADAS!`, "#c084fc");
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
        broadcastFeed(`${p.name} saiu da cidade.`, "#94a3b8");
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
