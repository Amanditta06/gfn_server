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
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const PLAYER_RADIUS = 14;
const PLAYER_WALK_SPEED = 115;       // Velocidade de caminhada reduzida (carros fazem diferença)
const CAR_RADIUS = 22;
const RESPAWN_SECONDS = 8;
const INTERACT_DIST = 135;
const CAR_ENTER_DIST = 62;
const BANDIT_HOLD_MS = 5000;         // 5 segundos segurando F para virar bandido

// Regra da Polícia: 4 policiais a cada 10 bandidos online
const POLICE_PER_BLOCK = 4;
const BANDITS_PER_BLOCK = 10;
const POLICE_MIN_SLOTS = 0;          // Mude para 1 se quiser testar polícia sozinha (0 bandidos online)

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

// --- CATÁLOGO DE CARROS (todos começam com "sedan") ---
const CARS = {
  sedan: {
    id: "sedan", name: "Sedan Popular", price: 0,
    maxSpeed: 285, accel: 250, turnSpeed: 2.8, maxHp: 120, color: "#94a3b8",
    policeOnly: false
  },
  hatch: {
    id: "hatch", name: "Hatch Turbo", price: 650,
    maxSpeed: 345, accel: 320, turnSpeed: 3.2, maxHp: 110, color: "#f97316",
    policeOnly: false
  },
  muscle: {
    id: "muscle", name: "Muscle V8", price: 1400,
    maxSpeed: 395, accel: 355, turnSpeed: 2.9, maxHp: 150, color: "#dc2626",
    policeOnly: false
  },
  suv: {
    id: "suv", name: "SUV Blindado", price: 2200,
    maxSpeed: 325, accel: 260, turnSpeed: 2.5, maxHp: 280, color: "#475569",
    policeOnly: false
  },
  super: {
    id: "super", name: "Super GT", price: 3800,
    maxSpeed: 460, accel: 430, turnSpeed: 3.3, maxHp: 130, color: "#eab308",
    policeOnly: false
  },
  police_cruiser: {
    id: "police_cruiser", name: "Viatura Policial", price: 0,
    maxSpeed: 425, accel: 400, turnSpeed: 3.2, maxHp: 210, color: "#1d4ed8",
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

export function attachSC2D(app, server, db = null) {
  let currentSeason = "";
  let world = null;
  let territoryStates = [];
  const accounts = new Map(); // nameLower -> { name, nameLower, passHash, cash, ownedWeapons, ownedCars, savedGang }
  const gangs = new Map();    // gangLower -> { key, name, color, allies: Set }
  const players = new Map();  // playerId -> live player state
  const cars = new Map();     // carId -> live car state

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
      for (const a of (data.accounts || [])) {
        if (a && a.nameLower && a.passHash) {
          accounts.set(a.nameLower, {
            name: a.name,
            nameLower: a.nameLower,
            passHash: a.passHash,
            cash: Number(a.cash) || 0,
            ownedWeapons: Array.isArray(a.ownedWeapons) && a.ownedWeapons.length ? a.ownedWeapons : ["pistol"],
            ownedCars: Array.isArray(a.ownedCars) && a.ownedCars.length ? a.ownedCars : ["sedan"],
            savedGang: a.savedGang || null
          });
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
        if (ts && !world.territories[t.id].isCivic) {
          ts.ownerGang = t.ownerGang || null;
          ts.color = t.color || null;
        }
      }
      console.log(`[SC2D] Estado restaurado do PostgreSQL (${accounts.size} contas, ${gangs.size} gangues).`);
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
    territoryStates = world.territories.map((t) => ({
      id: t.id, ownerGang: null, color: null, progress: 0, capturingGang: null
    }));
    accounts.clear();
    gangs.clear();
    cars.clear();
    console.log(
      `[SC2D] Temporada ${currentSeason} | Seed: ${seed} | Bairros: ${world.territories.length} | ` +
      `Lojas: ${world.shops.length} | Concessionárias: ${world.dealerships.length} | Estacionamentos: ${world.parkings.length}`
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
  app.get("/sc2d", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/sc2d/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/sc2d/worldGen.js", (req, res) => {
    res.sendFile(path.join(__dirname, "worldGen.js"));
  });
  app.get("/sc2d/health", (req, res) => {
    const counts = getRoleCounts();
    res.json({
      status: "ok",
      season: currentSeason,
      seed: world.seed,
      online: players.size,
      ...counts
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
    let bandits = 0;
    let police = 0;
    let citizens = 0;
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

  function findSafeSpawn(role, gangName) {
    if (role === "police" && world.policeStation) {
      return {
        x: world.policeStation.x + world.policeStation.w * 0.5,
        y: world.policeStation.y + world.policeStation.h * 0.5
      };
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

  function findNearbyParking(p) {
    for (const pk of world.parkings) {
      const margin = 42;
      if (
        p.x >= pk.x - margin &&
        p.x <= pk.x + pk.w + margin &&
        p.y >= pk.y - margin &&
        p.y <= pk.y + pk.h + margin
      ) {
        return pk;
      }
    }
    return null;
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
      car.lastUsedAt = Date.now();
      // Coloca o jogador ao lado esquerdo do carro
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
    if (shooter.carId) return; // Não atira enquanto dirige
    const w = WEAPONS[shooter.weaponId];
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

    // Checa se acertou algum carro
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

    // Checa se acertou algum jogador a pé antes da parede/carro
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
            sendJson(drv.ws, { type: "toast", text: "💥 Seu veículo foi destruído!", color: "#f87171" });
          }
        }
        cars.delete(hitCar.id);
      }
    } else if (hitPlayer) {
      let dmg = calcDmg();
      if (hitPlayer.armor > 0) {
        const absorbed = Math.min(hitPlayer.armor, Math.ceil(dmg * 0.75));
        hitPlayer.armor -= absorbed;
        dmg -= absorbed;
      }
      hitPlayer.hp -= dmg;

      if (hitPlayer.hp <= 0) {
        hitPlayer.hp = 0;
        hitPlayer.armor = 0;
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

    // 1. Atualiza jogadores e carros
    for (const p of players.values()) {
      if (p.deadUntil > 0) {
        if (now >= p.deadUntil) {
          const sp = findSafeSpawn(p.role, p.gang);
          p.x = sp.x; p.y = sp.y;
          p.hp = p.maxHp; p.deadUntil = 0;
          p.ammo = WEAPONS[p.weaponId].magSize;
        }
        continue;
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
            if (gObj) {
              p.gang = gObj.name;
              p.color = gObj.color;
            } else {
              p.gang = null;
              p.color = "#ef4444";
            }
          } else {
            p.gang = null;
            p.color = "#ef4444";
          }
          broadcastFeed(`🔫 ${p.name} entrou para o crime e virou BANDIDO!`, "#f87171");
          sendJson(p.ws, { type: "toast", text: "Você agora é BANDIDO! Aperte [G] para criar/entrar em uma gangue.", color: "#f87171" });
        }
      }

      // Movimento: dirigindo carro OU andando a pé
      if (p.carId && cars.has(p.carId)) {
        const car = cars.get(p.carId);
        const spec = CARS[car.modelId] || CARS.sedan;
        car.lastUsedAt = now;

        const throttle = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        const steer = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);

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
          const drag = 190 * dt;
          if (Math.abs(car.speed) <= drag) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * drag;
        }

        if (steer !== 0 && Math.abs(car.speed) > 8) {
          const speedFactor = Math.min(1, Math.abs(car.speed) / 85);
          const dirSign = car.speed >= 0 ? 1 : -1;
          car.angle += steer * spec.turnSpeed * speedFactor * dirSign * dt;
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
        const vx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
        const vy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
        if (vx !== 0 || vy !== 0) {
          const len = Math.hypot(vx, vy);
          p.x += (vx / len) * PLAYER_WALK_SPEED * dt;
          p.y += (vy / len) * PLAYER_WALK_SPEED * dt;
          resolveCircleBuildings(p, PLAYER_RADIUS);
        }

        if (p.reloadingUntil === 0) {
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

      // Conquista de território: apenas Bandidos em gangue e fora da zona da Delegacia
      if (p.role === "bandit" && p.gang) {
        const terr = SCWorld.getTerritoryAt(world, p.x, p.y);
        if (terr && !terr.isCivic) {
          if (!presence.has(terr.id)) presence.set(terr.id, new Map());
          const m = presence.get(terr.id);
          m.set(p.gang, (m.get(p.gang) || 0) + 1);
        }
      }
    }

    // Remove carros vazios abandonados há mais de 5 minutos
    for (const [cid, car] of cars.entries()) {
      if (!car.driverId && (now - car.lastUsedAt) > 300000) {
        cars.delete(cid);
      }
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

    // 3. Renda passiva a cada 10s (gangues pelos bairros + salário fixo para policiais)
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
          p.cash += 30; // Salário policial a cada 10s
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
      playerSnap.push({
        id: p.id, name: p.name, role: p.role, gang: p.gang, color: p.color,
        x: Math.round(p.x), y: Math.round(p.y), a: Number(p.angle.toFixed(2)),
        hp: p.hp, ar: p.armor, cash: p.cash, wpn: p.weaponId, own: p.ownedWeapons,
        cars: p.ownedCars, carId: p.carId, ammo: p.ammo,
        rel: p.reloadingUntil > now ? 1 : 0,
        dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0,
        bh: holdPct
      });
    }

    const carSnap = [];
    for (const car of cars.values()) {
      carSnap.push({
        id: car.id, m: car.modelId, x: Math.round(car.x), y: Math.round(car.y),
        a: Number(car.angle.toFixed(2)), c: car.color, hp: car.hp, mhp: car.maxHp,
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
    // Se esta conta já estava online em outra aba, desconecta a sessão anterior
    for (const [oldId, oldP] of players.entries()) {
      if (oldP.accountKey === acc.nameLower) {
        removePlayerCars(oldId);
        players.delete(oldId);
        try { oldP.ws.close(4001, "Login em outra aba"); } catch (e) {}
      }
    }

    const spawn = findSafeSpawn("citizen", null);
    const p = {
      id,
      ws,
      accountKey: acc.nameLower,
      name: acc.name,
      role: "citizen",             // Todo jogador inicia como cidadão normal
      gang: null,
      color: "#e2e8f0",
      x: spawn.x,
      y: spawn.y,
      angle: 0,
      hp: 100,
      maxHp: 100,
      armor: 0,
      maxArmor: 100,
      cash: acc.cash,
      ownedWeapons: [...acc.ownedWeapons],
      ownedCars: [...acc.ownedCars],
      weaponId: "pistol",
      ammo: WEAPONS.pistol.magSize,
      carId: null,
      reloadingUntil: 0,
      lastShotAt: 0,
      deadUntil: 0,
      banditHoldStart: 0,
      input: { up: false, down: false, left: false, right: false, brake: false, shooting: false, shotQueued: false }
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
      cars: CARS,
      gangs: serializeGangs(),
      counts: getRoleCounts()
    });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      // 1. REGISTRO DE NOVA CONTA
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
          cash: 400,
          ownedWeapons: ["pistol"],
          ownedCars: ["sedan"], // Já começa com 1 carro
          savedGang: null
        };
        accounts.set(key, acc);
        markDirty();
        saveStateNow();

        spawnPlayerSession(ws, id, acc);
        return;
      }

      // 2. LOGIN COM NOME + SENHA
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

      // 3. CONTROLES
      if (msg.type === "input") {
        p.input.up = Boolean(msg.up);
        p.input.down = Boolean(msg.down);
        p.input.left = Boolean(msg.left);
        p.input.right = Boolean(msg.right);
        p.input.brake = Boolean(msg.brake);
        if (!p.carId && typeof msg.angle === "number" && Number.isFinite(msg.angle)) {
          p.angle = msg.angle;
        }
        const wantShoot = Boolean(msg.shooting);
        if (wantShoot && !p.input.shooting) p.input.shotQueued = true;
        p.input.shooting = wantShoot;
      }

      // 4. SEGURAR F POR 5s PARA VIRAR BANDIDO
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

      // 5. CLICAR F DENTRO DA DELEGACIA -> VIRAR / SAIR DA POLÍCIA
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
          sendJson(ws, { type: "toast", text: "Você voltou a ser Cidadão.", color: "#cbd5e1" });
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
        sendJson(ws, { type: "toast", text: "Você agora é POLICIAL! Use o estacionamento na frente da DP para pegar sua viatura.", color: "#60a5fa" });
      }

      // 6. ENTRAR OU SAIR DO CARRO (TECLA F)
      else if (msg.type === "toggle_car") {
        if (p.deadUntil > 0) return;
        if (p.carId) {
          exitCar(p);
        } else {
          tryEnterCar(p);
        }
      }

      // 7. SPAWNAR CARRO NO ESTACIONAMENTO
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
        } else {
          if (!p.ownedCars.includes(modelId) || !CARS[modelId] || CARS[modelId].policeOnly) {
            sendJson(ws, { type: "toast", text: "Você não possui este carro.", color: "#f87171" });
            return;
          }
        }

        const spec = CARS[modelId];
        removePlayerCars(p.id);

        // Pequeno deslocamento caso já exista outro carro parado bem na mesma vaga
        let sx = pk.spawnX;
        let sy = pk.spawnY;
        for (let tries = 0; tries < 5; tries++) {
          let busy = false;
          for (const other of cars.values()) {
            if (Math.hypot(other.x - sx, other.y - sy) < 46) { busy = true; break; }
          }
          if (!busy) break;
          sx = pk.x + 28 + Math.random() * Math.max(10, pk.w - 56);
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
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          color: spec.color,
          isPolice: Boolean(spec.policeOnly),
          driverId: null,
          lastUsedAt: Date.now()
        });

        sendJson(ws, {
          type: "toast",
          text: `${spec.policeOnly ? "🚔 Viatura Policial" : "🚗 " + spec.name} estacionada na vaga! Aperte [F] perto dela para dirigir.`,
          color: spec.policeOnly ? "#60a5fa" : "#4ade80"
        });
      }

      // 8. COMPRAR CARRO NA CONCESSIONÁRIA
      else if (msg.type === "buy_car") {
        if (p.deadUntil > 0 || p.carId) return;
        if (!findNearbyDealership(p)) {
          sendJson(ws, { type: "toast", text: "Vá até uma Concessionária (ciano) para comprar carros!", color: "#f87171" });
          return;
        }
        const spec = CARS[msg.modelId];
        if (!spec || spec.policeOnly) return;
        if (p.ownedCars.includes(spec.id)) {
          sendJson(ws, { type: "toast", text: `Você já possui o ${spec.name}! Puxe ele em qualquer estacionamento (P).`, color: "#f5b319" });
          return;
        }
        if (p.cash < spec.price) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${spec.price})!`, color: "#f87171" });
          return;
        }

        p.cash -= spec.price;
        p.ownedCars.push(spec.id);
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "toast", text: `🚗 Comprou ${spec.name}! Agora você pode spawná-lo em qualquer estacionamento (P).`, color: "#22d3ee" });
      }

      // 9. RECARREGAR
      else if (msg.type === "reload") {
        if (p.deadUntil > 0 || p.reloadingUntil > 0 || p.carId) return;
        const w = WEAPONS[p.weaponId];
        if (p.ammo < w.magSize) p.reloadingUntil = Date.now() + w.reloadMs;
      }

      // 10. EQUIPAR ARMA
      else if (msg.type === "equip") {
        if (p.deadUntil > 0) return;
        if (p.ownedWeapons.includes(msg.weaponId) && WEAPONS[msg.weaponId]) {
          p.weaponId = msg.weaponId;
          p.ammo = WEAPONS[msg.weaponId].magSize;
          p.reloadingUntil = 0;
        }
      }

      // 11. COMPRAR ARMA OU COLETE NA LOJA
      else if (msg.type === "buy") {
        if (p.deadUntil > 0 || p.carId) return;
        if (!findNearbyShop(p)) {
          sendJson(ws, { type: "toast", text: "Chegue perto de uma loja dourada ($) para comprar!", color: "#f87171" });
          return;
        }
        if (WEAPONS[msg.itemId]) {
          const w = WEAPONS[msg.itemId];
          if (p.ownedWeapons.includes(w.id)) {
            p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
            sendJson(ws, { type: "toast", text: `Equipado: ${w.name}`, color: "#4ade80" });
            return;
          }
          if (p.cash < w.price) {
            sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${w.price})!`, color: "#f87171" });
            return;
          }
          p.cash -= w.price;
          p.ownedWeapons.push(w.id);
          p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0;
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "toast", text: `Comprou e equipou ${w.name}!`, color: "#4ade80" });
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

      // 12. GANGUES E ALIANÇAS (APENAS PARA BANDIDOS)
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

  // Keepalive + Salvamento periódico no PostgreSQL + Wipe Mensal automático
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
      // Desconecta sessões antigas para começarem do zero na nova temporada
      for (const p of players.values()) {
        sendJson(p.ws, { type: "wipe", season: currentSeason, seed: world.seed });
      }
      players.clear();
      stopGameLoop();
    }
  }, 25000);
}
