// =========================================================================
// sc2d/gameServer.js — Street Conquesters 3D Tokyo-Night Server (ES Module)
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

const DOWNED_SECONDS = 60;              // 60s downed window (revive, arrest, or finish)
const DOWNED_FINISH_HP = 40;
const RESPAWN_SECONDS = 8;
const JAIL_RESPAWN_SECONDS = 12;

const ARREST_BOUNTY = 250;              // Police ONLY earn cash by arresting bandits
const BANDIT_KILL_REWARD = 150;
const TERRITORY_TAX_PCT = 0.20;         // 20% of non-member spending goes to district gang leader
const MAX_GANG_MEMBERS = 4;             // Max 4 members per gang (including leader)

const CAR_DESTROY_COOLDOWN_MS = 120000; // 2 minutes cooldown after vehicle destruction
const FREE_CAR_RECOVERY_FEE = 100;      // Instant recovery fee for $0 starter/police cars
const FREE_CAR_PAINT_FEE = 100;         // Repaint fee for $0 starter car (others = 50% of car price)
const FUEL_BURN_DRIVE = 1.15;           // Fuel/sec at full throttle
const FUEL_BURN_IDLE = 0.15;            // Fuel/sec idling with driver inside
const FUEL_PRICE_PER_UNIT = 0.85;       // ~$85 for a full 0->100% tank
const REPAIR_PRICE_PER_HP = 0.80;       // Repair cost per missing HP at Mechanic
const GRASS_SPEED_MULT = 0.50;          // Cars run at 50% top speed on residential grass
const GRASS_ACCEL_MULT = 0.65;          // Reduced traction/acceleration on grass

// Emergency 5L Jerrycan config
const JERRYCAN_PRICE = 45;
const JERRYCAN_FUEL_PCT = 40;           // 5L emergency fuel (+40% tank)
const MAX_JERRYCANS = 2;                // Max carried jerrycans in inventory

const DAY_MS = 24 * 60 * 60 * 1000;     // Automatic daily house rent interval (24h)
const HIGHWAY_EXIT_TRIGGER = 135;       // Distance past city wall on exit highway to safely leave city

const INTERACT_DIST = 140;
const DRIVE_IN_DIST = 115;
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
const POLICE_MIN_SLOTS = 0;             // Set to 1 if testing Police solo with 0 bandits online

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

// --- CARS CATALOG (Each model has a unique 3D silhouette on the client) ---
const CARS = {
  sedan: {
    id: "sedan", name: "Compact Sedan", price: 0,
    maxSpeed: 295, accel: 245, turnSpeed: 2.55, maxHp: 130, color: "#94a3b8",
    policeOnly: false
  },
  hatch: {
    id: "hatch", name: "Turbo Hatch", price: 650,
    maxSpeed: 355, accel: 310, turnSpeed: 2.85, maxHp: 120, color: "#f97316",
    policeOnly: false
  },
  muscle: {
    id: "muscle", name: "Charger V8", price: 1400,
    maxSpeed: 405, accel: 345, turnSpeed: 2.65, maxHp: 165, color: "#18181b",
    policeOnly: false
  },
  suv: {
    id: "suv", name: "Armored SUV", price: 2200,
    maxSpeed: 335, accel: 255, turnSpeed: 2.35, maxHp: 280, color: "#475569",
    policeOnly: false
  },
  super: {
    id: "super", name: "Super GT", price: 3800,
    maxSpeed: 465, accel: 415, turnSpeed: 2.95, maxHp: 140, color: "#eab308",
    policeOnly: false
  },
  police_cruiser: {
    id: "police_cruiser", name: "Police Cruiser", price: 0,
    maxSpeed: 435, accel: 400, turnSpeed: 2.9, maxHp: 380, color: "#1d4ed8",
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

function sanitizeHexColor(raw) {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  return null;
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
  const jerrycans = Math.max(0, Math.min(20, parseInt(raw?.jerrycans, 10) || 0));
  return { weapons: Array.from(new Set(weapons)), meds, jerrycans };
}

function normalizeCarMap(raw, fallbackVal) {
  const out = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      if (CARS[k] && typeof v === "number" && Number.isFinite(v)) {
        out[k] = v;
      }
    }
  }
  if (fallbackVal !== undefined) {
    for (const cid of Object.keys(CARS)) {
      if (out[cid] === undefined) out[cid] = fallbackVal;
    }
  }
  return out;
}

function normalizeCarColors(raw) {
  const out = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      if (CARS[k] && !CARS[k].policeOnly) {
        const safe = sanitizeHexColor(v);
        if (safe) out[k] = safe;
      }
    }
  }
  return out;
}

function getCarRecoveryFee(modelId) {
  const spec = CARS[modelId];
  if (!spec || spec.price <= 0) return FREE_CAR_RECOVERY_FEE;
  return Math.max(50, Math.ceil(spec.price * 0.5));
}

function getCarPaintFee(modelId) {
  const spec = CARS[modelId];
  if (!spec || spec.price <= 0) return FREE_CAR_PAINT_FEE;
  return Math.max(50, Math.ceil(spec.price * 0.5));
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
  const gangs = new Map();          // key -> { key, name, color, leaderKey, leaderName, allyKey, members: [accountKey] }
  let allianceInvites = [];         // [{ fromKey, fromName, toKey, toName, createdAt }]
  const players = new Map();
  const cars = new Map();
  const ramCooldowns = new Map();

  let pendingTracers = [];
  let pendingSfx = [];
  let nextPlayerId = 1;
  let nextCarId = 1;
  let lastIncomeTime = Date.now();
  let tickCounter = 0;
  let terrDirty = true;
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
      gangArr.push({
        key: g.key,
        name: g.name,
        color: g.color,
        leaderKey: g.leaderKey || null,
        leaderName: g.leaderName || "",
        allyKey: g.allyKey || null,
        members: Array.isArray(g.members) ? g.members : []
      });
    }

    const terrArr = territoryStates.map((t) => ({
      id: t.id, ownerGang: t.ownerGang, color: t.color
    }));

    return JSON.stringify({
      season: currentSeason,
      accounts: accArr,
      gangs: gangArr,
      allianceInvites,
      territories: terrArr
    });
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
      const now = Date.now();
      for (const a of (data.accounts || [])) {
        if (a && a.nameLower && a.passHash) {
          const validHouse = a.rentedHouseId && housesById.has(a.rentedHouseId) ? a.rentedHouseId : null;
          const accObj = {
            name: a.name,
            nameLower: a.nameLower,
            passHash: a.passHash,
            cash: Number(a.cash) || 0,
            armor: Math.max(0, Math.min(100, parseInt(a.armor, 10) || 0)),
            ownedWeapons: Array.isArray(a.ownedWeapons) ? a.ownedWeapons.filter((w) => Boolean(WEAPONS[w])) : [],
            ownedCars: Array.isArray(a.ownedCars) && a.ownedCars.length ? a.ownedCars : ["sedan"],
            carFuel: normalizeCarMap(a.carFuel, 100),
            carCooldowns: normalizeCarMap(a.carCooldowns),
            carColors: normalizeCarColors(a.carColors),
            meds: a.meds ? normalizeMeds(a.meds) : { bandage: 0, painkiller: 0, serum: 0, medkit: 0 },
            jerrycans: Math.max(0, Math.min(MAX_JERRYCANS, parseInt(a.jerrycans, 10) || 0)),
            houseStash: normalizeStash(a.houseStash),
            rentedHouseId: validHouse,
            nextRentAt: validHouse ? (Number(a.nextRentAt) || (now + DAY_MS)) : 0,
            savedGang: a.savedGang || null
          };
          accounts.set(a.nameLower, accObj);
          if (validHouse && !houseRentals.has(validHouse)) {
            houseRentals.set(validHouse, { ownerKey: accObj.nameLower, ownerName: accObj.name });
          } else if (validHouse) {
            accObj.rentedHouseId = null;
            accObj.nextRentAt = 0;
          }
        }
      }

      gangs.clear();
      for (const g of (data.gangs || [])) {
        if (g && g.key && g.name) {
          let migratedAlly = g.allyKey || null;
          if (!migratedAlly && Array.isArray(g.allies) && g.allies.length > 0) {
            migratedAlly = String(g.allies[0]).toLowerCase();
          }
          const rawMembers = Array.isArray(g.members) ? g.members : [];
          const cleanMembers = [];
          if (g.leaderKey && accounts.has(g.leaderKey)) cleanMembers.push(g.leaderKey);
          for (const mk of rawMembers) {
            if (accounts.has(mk) && !cleanMembers.includes(mk) && cleanMembers.length < MAX_GANG_MEMBERS) {
              cleanMembers.push(mk);
            }
          }
          gangs.set(g.key, {
            key: g.key,
            name: g.name,
            color: g.color || GANG_COLORS[0],
            leaderKey: g.leaderKey || (cleanMembers[0] || null),
            leaderName: g.leaderName || (cleanMembers[0] ? accounts.get(cleanMembers[0]).name : ""),
            allyKey: migratedAlly,
            members: cleanMembers
          });
        }
      }

      // Migrate legacy account.savedGang references into g.members (respecting MAX_GANG_MEMBERS)
      for (const acc of accounts.values()) {
        if (!acc.savedGang) continue;
        const g = gangs.get(acc.savedGang.toLowerCase());
        if (!g) {
          acc.savedGang = null;
          continue;
        }
        if (!g.members.includes(acc.nameLower)) {
          if (g.members.length < MAX_GANG_MEMBERS) {
            g.members.push(acc.nameLower);
            if (!g.leaderKey) {
              g.leaderKey = acc.nameLower;
              g.leaderName = acc.name;
            }
          } else {
            acc.savedGang = null;
          }
        }
      }

      for (const g of gangs.values()) {
        if (g.allyKey) {
          const other = gangs.get(g.allyKey);
          if (!other || other.allyKey !== g.key || other.key === g.key) g.allyKey = null;
        }
      }

      allianceInvites = Array.isArray(data.allianceInvites)
        ? data.allianceInvites.filter((inv) => inv && gangs.has(inv.fromKey) && gangs.has(inv.toKey) && inv.fromKey !== inv.toKey)
        : [];

      for (const t of (data.territories || [])) {
        const ts = territoryStates[t.id];
        if (ts && world.territories[t.id] && !world.territories[t.id].isCivic) {
          ts.ownerGang = t.ownerGang || null;
          ts.color = t.color || null;
        }
      }
      terrDirty = true;
      processDailyHouseRents();
      console.log(`[SC2D] Restored from PostgreSQL (${accounts.size} accounts, ${gangs.size} gangs, ${houseRentals.size} houses).`);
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
    allianceInvites = [];
    cars.clear();
    ramCooldowns.clear();
    terrDirty = true;
    console.log(
      `[SC2D] Season ${currentSeason} | Districts: ${world.territories.length} | ` +
      `Gas: ${world.gasStations.length} | Mechanics: ${world.mechanics.length} | Lights: ${world.streetlights.length}`
    );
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

  function sendPlayerMeta(p) {
    const now = Date.now();
    const cdSec = {};
    for (const [mId, until] of Object.entries(p.carCooldowns || {})) {
      if (until > now) cdSec[mId] = Math.ceil((until - now) / 1000);
    }
    const fuelSnap = {};
    for (const [mId, f] of Object.entries(p.carFuel || {})) {
      fuelSnap[mId] = Math.round(f);
    }
    sendJson(p.ws, {
      type: "meta",
      stash: p.houseStash,
      carCooldowns: cdSec,
      carFuel: fuelSnap,
      carColors: p.carColors || {},
      nextRentAt: p.nextRentAt || 0
    });
  }

  function findOnlinePlayerByAccount(accountKey) {
    for (const p of players.values()) {
      if (p.accountKey === accountKey) return p;
    }
    return null;
  }

  function creditAccountCash(accountKey, amount, reasonToast = "") {
    if (!accountKey || amount <= 0) return;
    const acc = accounts.get(accountKey);
    if (!acc) return;
    acc.cash += amount;
    markDirty();
    const live = findOnlinePlayerByAccount(accountKey);
    if (live) {
      live.cash = acc.cash;
      if (reasonToast) {
        sendJson(live.ws, { type: "toast", text: reasonToast, color: "#4ade80" });
      }
    }
  }

  // Territory tax:
  // - District gang leader gets 20% of non-member spending
  // - Non-leader members of that gang each get HALF of what the leader earns (10%)
  // - Allied gang leader gets HALF of the owner leader's cut (10%), and their non-leader members get HALF of that (5%)
  function applyTerritorySpendingTax(payerAccountKey, payerGangName, territoryId, spentAmount, sourceLabel) {
    if (spentAmount <= 0 || territoryId === undefined || territoryId === null) return;
    const ts = territoryStates[territoryId];
    if (!ts || !ts.ownerGang) return;

    const ownerGang = gangs.get(ts.ownerGang.toLowerCase());
    if (!ownerGang || !ownerGang.leaderKey) return;

    if (payerGangName && payerGangName.toLowerCase() === ownerGang.key) return;
    if (payerAccountKey && ownerGang.members.includes(payerAccountKey)) return;

    const leaderCut = Math.max(1, Math.round(spentAmount * TERRITORY_TAX_PCT));
    const memberCut = Math.max(1, Math.round(leaderCut * 0.5));
    const districtName = world.territories[territoryId]?.name || "your turf";

    // Owner gang leader (100% share)
    if (ownerGang.leaderKey !== payerAccountKey) {
      creditAccountCash(
        ownerGang.leaderKey,
        leaderCut,
        `💰 Turf tax +$${leaderCut} from ${sourceLabel} in ${districtName}!`
      );
    }

    // Owner gang non-leader members (50% of leader share)
    for (const mKey of ownerGang.members) {
      if (mKey === ownerGang.leaderKey || mKey === payerAccountKey) continue;
      creditAccountCash(
        mKey,
        memberCut,
        `💰 Member turf cut +$${memberCut} from ${sourceLabel} in ${districtName}!`
      );
    }

    // Allied gang (leader gets 50% of owner leader's cut; non-leader members get 50% of ally leader's cut)
    if (ownerGang.allyKey) {
      const allyGang = gangs.get(ownerGang.allyKey);
      if (allyGang && allyGang.leaderKey && allyGang.leaderKey !== ownerGang.leaderKey) {
        const allyLeaderCut = Math.max(1, Math.round(leaderCut * 0.5));
        const allyMemberCut = Math.max(1, Math.round(allyLeaderCut * 0.5));

        if (allyGang.leaderKey !== payerAccountKey) {
          creditAccountCash(
            allyGang.leaderKey,
            allyLeaderCut,
            `🤝 Ally turf share +$${allyLeaderCut} from ${sourceLabel} in ${districtName}!`
          );
        }
        for (const amKey of allyGang.members) {
          if (amKey === allyGang.leaderKey || amKey === payerAccountKey) continue;
          creditAccountCash(
            amKey,
            allyMemberCut,
            `🤝 Ally member share +$${allyMemberCut} from ${sourceLabel} in ${districtName}!`
          );
        }
      }
    }
  }

  // Daily automatic house rent processor (evicts if insufficient funds)
  function processDailyHouseRents() {
    const now = Date.now();
    for (const acc of accounts.values()) {
      if (!acc.rentedHouseId) continue;
      const house = housesById.get(acc.rentedHouseId);
      if (!house) {
        acc.rentedHouseId = null;
        acc.nextRentAt = 0;
        markDirty();
        continue;
      }
      if (!acc.nextRentAt) {
        acc.nextRentAt = now + DAY_MS;
        markDirty();
        continue;
      }

      let guard = 0;
      while (acc.rentedHouseId && now >= acc.nextRentAt && guard < 31) {
        guard++;
        const cost = house.dailyRent || house.rentPrice || 100;
        const live = findOnlinePlayerByAccount(acc.nameLower);
        const currentCash = live ? live.cash : acc.cash;

        if (currentCash >= cost) {
          acc.cash = currentCash - cost;
          acc.nextRentAt += DAY_MS;
          if (live) {
            live.cash = acc.cash;
            live.nextRentAt = acc.nextRentAt;
            sendJson(live.ws, {
              type: "toast",
              text: `🏠 Daily house rent deducted: -$${cost} (${house.districtName}).`,
              color: "#f5b319"
            });
            sendPlayerMeta(live);
          }
          applyTerritorySpendingTax(acc.nameLower, live ? live.gang : acc.savedGang, house.territoryId, cost, "house rent");
          markDirty();
        } else {
          const oldId = acc.rentedHouseId;
          if (houseRentals.get(oldId)?.ownerKey === acc.nameLower) {
            houseRentals.delete(oldId);
          }
          acc.rentedHouseId = null;
          acc.nextRentAt = 0;
          if (live) {
            live.rentedHouseId = null;
            live.nextRentAt = 0;
            if (live.inHouse === oldId) {
              live.inHouse = null;
              live.x = house.cx;
              live.y = house.y + house.h + 24;
              resolveCircleBuildings(live, PLAYER_RADIUS);
            }
            sendJson(live.ws, {
              type: "toast",
              text: `🏠 You lost your house in ${house.districtName}! Not enough cash ($${cost}) for daily rent.`,
              color: "#f87171"
            });
            sendPlayerMeta(live);
          }
          markDirty();
          break;
        }
      }
    }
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
    acc.armor = Math.max(0, Math.min(100, Math.round(p.armor || 0)));
    acc.ownedWeapons = [...p.ownedWeapons];
    acc.ownedCars = [...p.ownedCars];
    acc.carFuel = { ...p.carFuel };
    acc.carCooldowns = { ...p.carCooldowns };
    acc.carColors = { ...p.carColors };
    acc.meds = { ...p.meds };
    acc.jerrycans = Math.max(0, Math.min(MAX_JERRYCANS, p.jerrycans || 0));
    acc.houseStash = {
      weapons: [...p.houseStash.weapons],
      meds: { ...p.houseStash.meds },
      jerrycans: Math.max(0, p.houseStash.jerrycans || 0)
    };
    acc.rentedHouseId = p.rentedHouseId || null;
    acc.nextRentAt = p.nextRentAt || 0;
    if (p.role === "bandit") acc.savedGang = p.gang;
    markDirty();
  }

  function removeAccountFromAllGangs(accountKey, keepGangKey = null) {
    for (const g of gangs.values()) {
      if (keepGangKey && g.key === keepGangKey) continue;
      const idx = g.members.indexOf(accountKey);
      if (idx !== -1) {
        g.members.splice(idx, 1);
        if (g.leaderKey === accountKey) {
          if (g.members.length > 0) {
            const nextKey = g.members[0];
            const nextAcc = accounts.get(nextKey);
            g.leaderKey = nextKey;
            g.leaderName = nextAcc ? nextAcc.name : nextKey;
            const liveNewLeader = findOnlinePlayerByAccount(nextKey);
            if (liveNewLeader) {
              sendJson(liveNewLeader.ws, {
                type: "toast",
                text: `👑 You are now the Leader of [${g.name}]!`,
                color: "#f5b319"
              });
            }
          } else {
            g.leaderKey = null;
            g.leaderName = "";
          }
        }
        markDirty();
      }
    }
  }

  function joinOrCreateGang(rawName, player) {
    const clean = sanitizeText(rawName, 24);
    if (clean.length < 2) {
      removeAccountFromAllGangs(player.accountKey, null);
      return { ok: true, gang: null };
    }

    const key = clean.toLowerCase();
    let g = gangs.get(key);

    if (g) {
      const alreadyMember = g.members.includes(player.accountKey);
      if (!alreadyMember && g.members.length >= MAX_GANG_MEMBERS) {
        return {
          ok: false,
          error: `Gang [${g.name}] is full (${MAX_GANG_MEMBERS}/${MAX_GANG_MEMBERS} members max)!`
        };
      }
      removeAccountFromAllGangs(player.accountKey, g.key);
      if (!alreadyMember) g.members.push(player.accountKey);
      if (!g.leaderKey) {
        g.leaderKey = player.accountKey;
        g.leaderName = player.name;
      }
      markDirty();
      return { ok: true, gang: g };
    }

    // Create brand-new gang
    removeAccountFromAllGangs(player.accountKey, null);
    const color = GANG_COLORS[gangs.size % GANG_COLORS.length];
    g = {
      key,
      name: clean,
      color,
      leaderKey: player.accountKey,
      leaderName: player.name,
      allyKey: null,
      members: [player.accountKey]
    };
    gangs.set(key, g);
    markDirty();
    return { ok: true, gang: g };
  }

  function areAllied(gangA, gangB) {
    if (!gangA || !gangB) return false;
    if (gangA === gangB) return true;
    const ga = gangs.get(gangA.toLowerCase());
    const gb = gangs.get(gangB.toLowerCase());
    return Boolean(ga && gb && ga.allyKey === gb.key && gb.allyKey === ga.key);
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
    const nearby = SCWorld.getNearbyBuildings(world, entity.x, entity.y, radius + 110);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < nearby.length; i++) {
        const b = nearby[i];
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

    const hw = world.highway;
    const inExitCorridor = Boolean(hw && entity.y >= hw.corridorMin + radius && entity.y <= hw.corridorMax - radius);

    if (inExitCorridor) {
      const minX = -hw.exitExtension;
      const maxX = world.size + hw.exitExtension;
      if (entity.x < minX || entity.x > maxX) hitWall = true;
      entity.x = Math.max(minX, Math.min(maxX, entity.x));

      if (entity.x < radius || entity.x > world.size - radius) {
        const minY = hw.corridorMin + radius;
        const maxY = hw.corridorMax - radius;
        if (entity.y < minY || entity.y > maxY) hitWall = true;
        entity.y = Math.max(minY, Math.min(maxY, entity.y));
      }
    } else {
      if (entity.x < radius || entity.x > world.size - radius || entity.y < radius || entity.y > world.size - radius) {
        hitWall = true;
      }
      entity.x = Math.max(radius, Math.min(world.size - radius, entity.x));
      entity.y = Math.max(radius, Math.min(world.size - radius, entity.y));
    }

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

  function findNearbyGasStation(p) {
    if (p.inHouse) return null;
    for (const gs of world.gasStations) {
      if (Math.hypot(p.x - gs.x, p.y - gs.y) <= DRIVE_IN_DIST) return gs;
    }
    return null;
  }

  function findNearbyMechanic(p) {
    if (p.inHouse) return null;
    for (const mc of world.mechanics) {
      if (Math.hypot(p.x - mc.x, p.y - mc.y) <= DRIVE_IN_DIST) return mc;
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
      if (d <= bestDist) { bestDist = d; best = h; }
    }
    return best;
  }

  function findPlayerActiveCar(p) {
    if (p.carId && cars.has(p.carId)) return cars.get(p.carId);
    for (const c of cars.values()) {
      if (c.ownerId === p.id && Math.hypot(p.x - c.x, p.y - c.y) <= 95) return c;
    }
    return null;
  }

  function findNearestDownedPlayer(actor, filterFn) {
    let best = null;
    let bestDist = PLAYER_INTERACT_DIST;
    for (const target of players.values()) {
      if (target.id === actor.id || target.inHouse || target.downedUntil <= 0 || target.deadUntil > 0) continue;
      if (filterFn && !filterFn(target)) continue;
      const d = Math.hypot(actor.x - target.x, actor.y - target.y);
      if (d <= bestDist) { bestDist = d; best = target; }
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
      if (d <= bestDist) { bestDist = d; best = target; }
    }
    return best;
  }

  function removePlayerCars(playerId) {
    for (const [cid, car] of cars.entries()) {
      if (car.ownerId === playerId) {
        const ownerLive = players.get(playerId);
        if (ownerLive) {
          ownerLive.carFuel[car.modelId] = Math.max(0, Math.min(100, car.fuel));
        }
        if (car.driverId) {
          const drv = players.get(car.driverId);
          if (drv) drv.carId = null;
        }
        cars.delete(cid);
      }
    }
  }

  function exitCar(p, silent = false) {
    if (!p.carId) return;
    const car = cars.get(p.carId);
    p.carId = null;
    if (car) {
      car.driverId = null;
      car.speed = 0;
      car.steerVal = 0;
      car.lastUsedAt = Date.now();
      if (car.ownerId === p.id) {
        p.carFuel[car.modelId] = Math.max(0, Math.min(100, car.fuel));
        syncAccountFromPlayer(p);
      }
      p.x = car.x + Math.cos(car.angle - Math.PI * 0.5) * 34;
      p.y = car.y + Math.sin(car.angle - Math.PI * 0.5) * 34;
      resolveCircleBuildings(p, PLAYER_RADIUS);
      if (!silent) pushSfx("door", p.x, p.y);
    }
  }

  function destroyCar(car, now) {
    if (!cars.has(car.id)) return;
    pushSfx("crash", car.x, car.y);

    const ownerAcc = accounts.get(car.ownerAccountKey);
    const cdUntil = now + CAR_DESTROY_COOLDOWN_MS;
    if (ownerAcc) {
      ownerAcc.carCooldowns[car.modelId] = cdUntil;
      ownerAcc.carFuel[car.modelId] = 100;
      markDirty();
    }

    const ownerLive = players.get(car.ownerId);
    if (ownerLive) {
      ownerLive.carCooldowns[car.modelId] = cdUntil;
      ownerLive.carFuel[car.modelId] = 100;
      const fee = getCarRecoveryFee(car.modelId);
      sendJson(ownerLive.ws, {
        type: "toast",
        text: `💥 Your ${car.name} was destroyed! Wait 2 min or pay $${fee} at a Parking Lot to recover it.`,
        color: "#f87171"
      });
      sendPlayerMeta(ownerLive);
    }

    if (car.driverId) {
      const drv = players.get(car.driverId);
      if (drv) {
        drv.carId = null;
        drv.x = car.x + Math.cos(car.angle - Math.PI * 0.5) * 34;
        drv.y = car.y + Math.sin(car.angle - Math.PI * 0.5) * 34;
        resolveCircleBuildings(drv, PLAYER_RADIUS);
        drv.hp = Math.max(10, drv.hp - 35);
        drv.lastDamagedAt = now;
      }
    }

    cars.delete(car.id);
  }

  function tryEnterCar(p) {
    if (p.carId || p.inHouse || p.deadUntil > 0 || p.downedUntil > 0) return false;
    let bestCar = null;
    let bestDist = CAR_ENTER_DIST;

    for (const car of cars.values()) {
      if (car.driverId) continue;
      const d = Math.hypot(p.x - car.x, p.y - car.y);
      if (d <= bestDist) { bestDist = d; bestCar = car; }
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

  function downPlayer(target, attacker, now, reasonText) {
    target.hp = 0;
    target.downedUntil = now + DOWNED_SECONDS * 1000;
    target.downedHp = DOWNED_FINISH_HP;
    target.downedBy = attacker ? attacker.id : null;
    target.healEffects = [];
    target.reloadingUntil = 0;
    target.banditHoldStart = 0;
    sendJson(target.ws, {
      type: "toast",
      text: "🩸 You are DOWNED! You have 60s to be revived before bleeding out.",
      color: "#fb7185"
    });
    broadcastFeed(reasonText, "#f97316");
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
      const allyObj = g.allyKey ? gangs.get(g.allyKey) : null;
      list.push({
        name: g.name,
        color: g.color,
        leaderName: g.leaderName || "—",
        memberCount: g.members.length,
        maxMembers: MAX_GANG_MEMBERS,
        territories: ownedCount,
        ally: allyObj ? allyObj.name : null
      });
    }
    return list.sort((a, b) => b.territories - a.territories);
  }

  function broadcastGangsAndInvites() {
    broadcastJson({
      type: "gangs",
      gangs: serializeGangs(),
      invites: allianceInvites
    });
  }

  function handlePlayerLeave(p, isExplicitLogout, exitReason = "manual") {
    if (!p || p.loggedOut) return;
    p.loggedOut = true;

    const safeViaHouse = Boolean(p.inHouse && p.rentedHouseId && p.inHouse === p.rentedHouseId);
    const safeViaHighway = exitReason === "highway";
    const isSafeExit = safeViaHouse || safeViaHighway;

    exitCar(p, safeViaHighway);
    removePlayerCars(p.id);

    if (!isSafeExit) {
      p.ownedWeapons = [];
      p.weaponId = "none";
      p.ammo = 0;
      p.armor = 0;
      p.meds = { bandage: 0, painkiller: 0, serum: 0, medkit: 0 };
      p.jerrycans = 0;
    }

    syncAccountFromPlayer(p);
    players.delete(p.id);

    if (isExplicitLogout) {
      const msgText = safeViaHighway
        ? "🛣 Safely exited the city via the Highway! All carried inventory was preserved."
        : safeViaHouse
          ? "🏠 Safely logged out inside your house. All carried inventory was preserved."
          : "⚠ Logged out outside your house — all carried inventory items were lost (House Storage kept safe).";
      sendJson(p.ws, {
        type: "logged_out",
        safe: isSafeExit,
        reason: exitReason,
        message: msgText
      });
    }

    broadcastFeed(
      safeViaHighway ? `🛣 ${p.name} left the city via the Exit Highway.` : `${p.name} left the city.`,
      safeViaHighway ? "#38bdf8" : "#94a3b8"
    );
    if (players.size === 0) {
      stopGameLoop();
      if (saveDirty) saveStateNow();
    }
  }

  // --- FULL 3D RAYCAST SHOOTING (YAW + PITCH UP & DOWN) ---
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

    const yaw = shooter.angle;
    const pitch = Math.max(-1.25, Math.min(1.25, shooter.pitch || 0));
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const dirX = Math.cos(yaw) * cosP;
    const dirY = Math.sin(yaw) * cosP;
    const dirZ = sinP;

    const x1 = shooter.x + Math.cos(yaw) * (PLAYER_RADIUS + 6);
    const y1 = shooter.y + Math.sin(yaw) * (PLAYER_RADIUS + 6);
    const z1 = 20;
    const x2 = x1 + dirX * w.maxRange;
    const y2 = y1 + dirY * w.maxRange;
    const z2 = z1 + dirZ * w.maxRange;

    pushSfx("shot", shooter.x, shooter.y, w.id);

    let closestT = 1.0;

    if (z2 < 0 && dirZ < -1e-5) {
      const tGround = (0 - z1) / (z2 - z1);
      if (tGround >= 0 && tGround < closestT) closestT = tGround;
    }

    const midX = (x1 + x2) * 0.5;
    const midY = (y1 + y2) * 0.5;
    const horizSpan = Math.hypot(x2 - x1, y2 - y1) * 0.5 + 120;
    const nearbyBuildings = SCWorld.getNearbyBuildings(world, midX, midY, horizSpan);
    for (let i = 0; i < nearbyBuildings.length; i++) {
      const t = SCWorld.segmentBoxHit3D(x1, y1, z1, x2, y2, z2, nearbyBuildings[i]);
      if (t !== null && t < closestT) closestT = t;
    }

    let hitCar = null;
    for (const car of cars.values()) {
      if (car.driverId === shooter.id) continue;
      if (shooter.role === "police" && car.isPolice) continue;
      const t = SCWorld.segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, car.x, car.y, CAR_RADIUS, 0, 24);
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
      const zMax = target.downedUntil > 0 ? 12 : 36;
      const t = SCWorld.segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, target.x, target.y, PLAYER_RADIUS, 0, zMax);
      if (t !== null && t < closestT) {
        closestT = t;
        hitPlayer = target;
        hitCar = null;
      }
    }

    const hitX = x1 + (x2 - x1) * closestT;
    const hitY = y1 + (y2 - y1) * closestT;
    const hitZ = z1 + (z2 - z1) * closestT;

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
      if (hitCar.hp <= 0) destroyCar(hitCar, now);
    } else if (hitPlayer) {
      let dmg = calcDmg();
      pushSfx("hit", hitX, hitY);

      if (hitPlayer.downedUntil > 0) {
        hitPlayer.downedHp -= dmg;
        if (hitPlayer.downedHp <= 0) eliminateDownedPlayer(hitPlayer, shooter, now);
      } else {
        hitPlayer.lastDamagedAt = now;
        if (hitPlayer.armor > 0) {
          const absorbed = Math.min(hitPlayer.armor, Math.ceil(dmg * 0.75));
          hitPlayer.armor -= absorbed;
          dmg -= absorbed;
        }
        hitPlayer.hp -= dmg;

        if (hitPlayer.hp <= 0) {
          downPlayer(hitPlayer, shooter, now, `🩸 ${shooter.name} downed ${hitPlayer.name}! (60s to revive, arrest, or finish)`);
        }
      }
    }

    pendingTracers.push({
      x1: Math.round(x1), y1: Math.round(y1), z1: Math.round(z1),
      x2: Math.round(hitX), y2: Math.round(hitY), z2: Math.round(hitZ),
      hit: Boolean(hitPlayer || hitCar)
    });

    if (shooter.ammo <= 0) {
      shooter.reloadingUntil = now + w.reloadMs;
      pushSfx("reload", shooter.x, shooter.y);
    }
  }

  // --- CAR-CAR & CAR-PLAYER COLLISIONS ---
  function resolveVehicleCollisions(now) {
    const carList = Array.from(cars.values());

    for (let i = 0; i < carList.length; i++) {
      const a = carList[i];
      if (!cars.has(a.id)) continue;

      for (let j = i + 1; j < carList.length; j++) {
        const b = carList[j];
        if (!cars.has(b.id)) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = CAR_RADIUS * 2;
        if (dist >= minDist) continue;

        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const avx = Math.cos(a.angle) * a.speed;
        const avy = Math.sin(a.angle) * a.speed;
        const bvx = Math.cos(b.angle) * b.speed;
        const bvy = Math.sin(b.angle) * b.speed;
        const relSpeed = Math.hypot(avx - bvx, avy - bvy);

        if (relSpeed > 45) {
          const baseDmg = Math.round((relSpeed - 40) * 0.20);
          let dmgA = baseDmg;
          let dmgB = baseDmg;

          if (a.isPolice && !b.isPolice) {
            dmgA = Math.max(1, Math.round(baseDmg * 0.4));
            dmgB = Math.round(baseDmg * 1.9);
          } else if (b.isPolice && !a.isPolice) {
            dmgB = Math.max(1, Math.round(baseDmg * 0.4));
            dmgA = Math.round(baseDmg * 1.9);
          } else if (a.isPolice && b.isPolice) {
            dmgA = Math.max(1, Math.round(baseDmg * 0.5));
            dmgB = Math.max(1, Math.round(baseDmg * 0.5));
          }

          a.hp = Math.max(0, a.hp - dmgA);
          b.hp = Math.max(0, b.hp - dmgB);
          a.speed *= 0.35;
          b.speed *= 0.35;
          pushSfx("crash", (a.x + b.x) * 0.5, (a.y + b.y) * 0.5);

          if (a.hp <= 0) destroyCar(a, now);
          if (b.hp <= 0) destroyCar(b, now);
        } else {
          a.speed *= 0.65;
          b.speed *= 0.65;
        }
      }
    }

    for (const car of cars.values()) {
      const absSpeed = Math.abs(car.speed);
      const driver = car.driverId ? players.get(car.driverId) : null;

      for (const target of players.values()) {
        if (target.id === car.driverId || target.carId || target.inHouse || target.deadUntil > 0) continue;

        const dx = target.x - car.x;
        const dy = target.y - car.y;
        const dist = Math.hypot(dx, dy);
        const minDist = CAR_RADIUS + PLAYER_RADIUS;
        if (dist >= minDist) continue;

        const nx = dist > 0.001 ? dx / dist : Math.cos(car.angle);
        const ny = dist > 0.001 ? dy / dist : Math.sin(car.angle);
        const pushOut = (minDist - dist) + (absSpeed > 60 ? 18 : 2);
        target.x += nx * pushOut;
        target.y += ny * pushOut;
        resolveCircleBuildings(target, PLAYER_RADIUS);

        if (absSpeed < 55) continue;

        const cdKey = `${car.id}_${target.id}`;
        const lastHit = ramCooldowns.get(cdKey) || 0;
        if (now - lastHit < 650) continue;
        ramCooldowns.set(cdKey, now);

        if (driver) {
          if (driver.role === "police" && target.role === "police") continue;
          if (driver.role === "bandit" && target.role === "bandit" && driver.gang && target.gang && areAllied(driver.gang, target.gang)) continue;
        }

        const dmg = Math.min(80, Math.max(8, Math.round((absSpeed - 45) * 0.25)));
        car.hp = Math.max(1, car.hp - (car.isPolice ? 2 : 5));
        car.speed *= 0.72;
        pushSfx("hit", target.x, target.y);

        if (target.downedUntil > 0) {
          target.downedHp -= dmg;
          if (target.downedHp <= 0) eliminateDownedPlayer(target, driver, now);
        } else {
          target.lastDamagedAt = now;
          let remDmg = dmg;
          if (target.armor > 0) {
            const absorbed = Math.min(target.armor, Math.ceil(remDmg * 0.5));
            target.armor -= absorbed;
            remDmg -= absorbed;
          }
          target.hp -= remDmg;
          if (target.hp <= 0) {
            const drvName = driver ? driver.name : "A speeding vehicle";
            downPlayer(target, driver, now, `🚗 ${drvName} ran over ${target.name}! (60s to revive, arrest, or finish)`);
          }
        }
      }
    }

    if (tickCounter % 100 === 0 && ramCooldowns.size > 0) {
      for (const [k, t] of ramCooldowns.entries()) {
        if (now - t > 2000) ramCooldowns.delete(k);
      }
    }
  }

  // --- MAIN GAME LOOP (25Hz) ---
  function gameTick() {
    if (players.size === 0) {
      stopGameLoop();
      return;
    }

    tickCounter++;
    const now = Date.now();
    const dt = 1 / TICK_RATE;
    const presence = new Map();

    // 1. Update players & cars
    for (const p of players.values()) {
      p.moveSpeed = 0;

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

      if (p.downedUntil > 0) {
        if (now >= p.downedUntil) eliminateDownedPlayer(p, null, now);
        continue;
      }

      if (p.role === "citizen" && p.hp < p.maxHp && (now - p.lastDamagedAt) >= CITIZEN_REGEN_DELAY_MS) {
        p.hp = Math.min(p.maxHp, p.hp + CITIZEN_REGEN_PER_SEC * dt);
      }

      if (p.healEffects.length > 0) {
        let rateSum = 0;
        const alive = [];
        for (const eff of p.healEffects) {
          if (now < eff.endsAt) { rateSum += eff.ratePerSec; alive.push(eff); }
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

      if (p.role === "citizen" && !p.carId && !p.inHouse && p.banditHoldStart > 0) {
        if (isInsidePoliceStation(p)) {
          p.banditHoldStart = 0;
        } else if ((now - p.banditHoldStart) >= BANDIT_HOLD_MS) {
          p.banditHoldStart = 0;
          p.role = "bandit";
          const acc = accounts.get(p.accountKey);
          const savedKey = acc && acc.savedGang ? acc.savedGang.toLowerCase() : null;
          const gObj = savedKey ? gangs.get(savedKey) : null;
          if (gObj && (gObj.members.includes(p.accountKey) || gObj.members.length < MAX_GANG_MEMBERS)) {
            if (!gObj.members.includes(p.accountKey)) gObj.members.push(p.accountKey);
            if (!gObj.leaderKey) { gObj.leaderKey = p.accountKey; gObj.leaderName = p.name; }
            p.gang = gObj.name;
            p.color = gObj.color;
            broadcastGangsAndInvites();
          } else {
            p.gang = null;
            p.color = "#ef4444";
            if (acc) acc.savedGang = null;
          }
          broadcastFeed(`🔫 ${p.name} joined the streets as a BANDIT!`, "#f87171");
          sendJson(p.ws, { type: "toast", text: "You are now a BANDIT! Weapons unlocked & press [G] for gangs.", color: "#f87171" });
        }
      }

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

      if (p.carId && cars.has(p.carId)) {
        const car = cars.get(p.carId);
        const spec = CARS[car.modelId] || CARS.sedan;
        car.lastUsedAt = now;

        const throttle = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        car.steerVal = Math.max(-1, Math.min(1, p.input.steer || 0));

        const onGrass = SCWorld.isOnGrass(world, car.x, car.y);
        car.onGrass = onGrass;
        const effMaxFwd = onGrass ? spec.maxSpeed * GRASS_SPEED_MULT : spec.maxSpeed;
        const effMaxRev = effMaxFwd * 0.45;
        const effAccel = onGrass ? spec.accel * GRASS_ACCEL_MULT : spec.accel;

        const hasFuel = car.fuel > 0.05;
        if (hasFuel) {
          const burn = throttle !== 0 ? FUEL_BURN_DRIVE : FUEL_BURN_IDLE;
          car.fuel = Math.max(0, car.fuel - burn * dt);
          if (car.ownerId === p.id) p.carFuel[car.modelId] = car.fuel;
          if (car.fuel <= 0.05 && !car.emptyWarned) {
            car.emptyWarned = true;
            sendJson(p.ws, { type: "toast", text: "⛽ Out of fuel! Use a 5L Jerrycan [SHIFT] or refuel at a Gas Station.", color: "#f87171" });
          }
        }

        if (p.input.brake) {
          const decel = spec.accel * 2.3 * dt;
          if (Math.abs(car.speed) <= decel) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * decel;
        } else if (hasFuel && throttle > 0) {
          if (car.speed < effMaxFwd) car.speed = Math.min(effMaxFwd, car.speed + effAccel * dt);
          else car.speed = Math.max(effMaxFwd, car.speed - 280 * dt);
        } else if (hasFuel && throttle < 0) {
          const mult = car.speed > 0 ? 1.85 : 0.85;
          if (car.speed > -effMaxRev) car.speed = Math.max(-effMaxRev, car.speed - effAccel * mult * dt);
          else car.speed = Math.min(-effMaxRev, car.speed + 240 * dt);
        } else {
          const drag = (onGrass ? 250 : 185) * dt;
          if (Math.abs(car.speed) <= drag) car.speed = 0;
          else car.speed -= Math.sign(car.speed) * drag;
        }

        const absSpeed = Math.abs(car.speed);
        if (Math.abs(car.steerVal) > 0.002 && absSpeed > 4) {
          const lowSpeedFactor = Math.min(1, (absSpeed - 4) / 85);
          const highSpeedStability = 1 - Math.min(0.22, (absSpeed / spec.maxSpeed) * 0.22);
          const dirSign = car.speed >= 0 ? 1 : -1;
          car.angle += car.steerVal * spec.turnSpeed * lowSpeedFactor * highSpeedStability * dirSign * dt;
        }

        car.x += Math.cos(car.angle) * car.speed * dt;
        car.y += Math.sin(car.angle) * car.speed * dt;
        const hitWall = resolveCircleBuildings(car, CAR_RADIUS);
        if (hitWall) {
          const impactSpd = Math.abs(car.speed);
          if (impactSpd > 105) {
            const wallDmg = Math.max(2, Math.round((impactSpd - 95) * (car.isPolice ? 0.10 : 0.22)));
            car.hp = Math.max(0, car.hp - wallDmg);
            pushSfx("crash", car.x, car.y);
            if (car.hp <= 0) {
              destroyCar(car, now);
              continue;
            }
          }
          car.speed *= -0.18;
        }

        p.x = car.x;
        p.y = car.y;
        p.angle = car.angle;
        p.moveSpeed = Math.abs(car.speed);
        p.input.shotQueued = false;
      } else {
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
          p.x += (cosA * nf - sinA * ns) * PLAYER_WALK_SPEED * dt;
          p.y += (sinA * nf + cosA * ns) * PLAYER_WALK_SPEED * dt;
          resolveCircleBuildings(p, PLAYER_RADIUS);
          p.moveSpeed = PLAYER_WALK_SPEED;
        }

        if (p.role !== "citizen" && p.weaponId !== "none" && p.reloadingUntil === 0) {
          const w = WEAPONS[p.weaponId];
          if (w) {
            if (w.auto && p.input.shooting) fireWeapon(p, now);
            else if (!w.auto && p.input.shotQueued) { p.input.shotQueued = false; fireWeapon(p, now); }
          }
        } else {
          p.input.shotQueued = false;
        }
      }

      if (
        world.highway &&
        SCWorld.isOnExitHighway(world, p.x, p.y, true) &&
        (p.x <= -HIGHWAY_EXIT_TRIGGER || p.x >= world.size + HIGHWAY_EXIT_TRIGGER)
      ) {
        handlePlayerLeave(p, true, "highway");
        continue;
      }

      if (p.role === "bandit" && p.gang && p.x >= 0 && p.x <= world.size) {
        const terr = SCWorld.getTerritoryAt(world, p.x, p.y);
        if (terr && !terr.isCivic) {
          if (!presence.has(terr.id)) presence.set(terr.id, new Map());
          const m = presence.get(terr.id);
          m.set(p.gang, (m.get(p.gang) || 0) + 1);
        }
      }
    }

    // 2. Car-to-Car & Car-to-Player collisions
    if (cars.size > 0) {
      resolveVehicleCollisions(now);
      for (const [cid, car] of cars.entries()) {
        if (!car.driverId && (now - car.lastUsedAt) > 300000) cars.delete(cid);
      }
    }

    // 3. Territory capture
    let gangStatsChanged = false;
    for (const ts of territoryStates) {
      if (world.territories[ts.id].isCivic) continue;
      const counts = presence.get(ts.id);
      if (!counts || counts.size === 0) {
        if (ts.progress > 0) {
          ts.progress = Math.max(0, ts.progress - 4 * dt);
          if (ts.progress === 0) ts.capturingGang = null;
          terrDirty = true;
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
          terrDirty = true;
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
      terrDirty = true;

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

    // 4. Passive territory income (Leader gets 100%, non-leader gang members get 50%)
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
          const fullInc = gangIncome.get(p.gang);
          const gObj = gangs.get(p.gang.toLowerCase());
          const isLeader = Boolean(gObj && gObj.leaderKey === p.accountKey);
          const payout = isLeader ? fullInc : Math.max(1, Math.round(fullInc * 0.5));
          p.cash += payout;
          syncAccountFromPlayer(p);
        }
      }
    }

    if (gangStatsChanged) broadcastGangsAndInvites();

    // 5. Compact state broadcast (public snapshot + private per-player `me` + backpressure guard)
    const counts = getRoleCounts();
    const publicPlayers = [];
    for (const p of players.values()) {
      publicPlayers.push({
        id: p.id, name: p.name, role: p.role, gang: p.gang, color: p.color,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        a: Math.round(p.angle * 1000) / 1000,
        pt: Math.round((p.pitch || 0) * 100) / 100,
        hp: Math.round(p.hp), ar: p.armor,
        wpn: p.weaponId, inH: p.inHouse, carId: p.carId,
        dn: p.downedUntil > now ? Math.ceil((p.downedUntil - now) / 1000) : 0,
        dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0,
        spd: Math.round(p.moveSpeed)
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
        fuel: Math.round(car.fuel),
        gr: car.onGrass ? 1 : 0,
        c: car.color, hp: car.hp, mhp: car.maxHp,
        pol: car.isPolice ? 1 : 0, drv: car.driverId, own: car.ownerId
      });
    }

    const statePacket = {
      type: "state",
      counts,
      players: publicPlayers,
      cars: carSnap
    };

    if (terrDirty || tickCounter % 50 === 0) {
      terrDirty = false;
      statePacket.territories = territoryStates.map((ts) => ({
        id: ts.id, o: ts.ownerGang, c: ts.color, p: Math.round(ts.progress), cg: ts.capturingGang
      }));
    }
    if (pendingTracers.length > 0) statePacket.tracers = pendingTracers;
    if (pendingSfx.length > 0) statePacket.sfx = pendingSfx;

    const baseStr = JSON.stringify(statePacket);
    const basePrefix = baseStr.slice(0, -1);

    for (const client of wss.clients) {
      if (client.readyState !== 1) continue;
      if (client.bufferedAmount > 32768) continue;

      const p = players.get(client._sc2dId);
      if (p) {
        const holdPct = (p.role === "citizen" && p.banditHoldStart > 0)
          ? Math.min(100, Math.round(((now - p.banditHoldStart) / BANDIT_HOLD_MS) * 100))
          : 0;
        let hotRem = 0;
        for (const eff of p.healEffects) {
          const r = Math.ceil((eff.endsAt - now) / 1000);
          if (r > hotRem) hotRem = r;
        }
        const gObj = p.gang ? gangs.get(p.gang.toLowerCase()) : null;
        const isGangLeader = Boolean(gObj && gObj.leaderKey === p.accountKey);
        const meObj = {
          id: p.id, cash: p.cash, own: p.ownedWeapons, cars: p.ownedCars,
          meds: p.meds, jc: p.jerrycans, house: p.rentedHouseId,
          ldr: isGangLeader ? 1 : 0,
          hx: Math.round(p.hx * 10) / 10, hy: Math.round(p.hy * 10) / 10,
          ammo: p.ammo, rel: p.reloadingUntil > now ? 1 : 0,
          arr: p.arrested ? 1 : 0, bh: holdPct, hot: hotRem, sq: p.lastInputSeq
        };
        client.send(basePrefix + ',"me":' + JSON.stringify(meObj) + "}");
      } else {
        client.send(baseStr);
      }
    }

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
    processDailyHouseRents();

    for (const [oldId, oldP] of players.entries()) {
      if (oldP.accountKey === acc.nameLower) {
        oldP.loggedOut = true;
        exitCar(oldP, true);
        removePlayerCars(oldId);
        syncAccountFromPlayer(oldP);
        players.delete(oldId);
        try { oldP.ws.close(4001, "Signed in from another tab"); } catch (e) {}
      }
    }

    const spawn = findSafeSpawn("citizen", null, acc.rentedHouseId);
    const defaultWpn = acc.ownedWeapons.length > 0 ? acc.ownedWeapons[0] : "none";
    const p = {
      id,
      ws,
      loggedOut: false,
      accountKey: acc.nameLower,
      name: acc.name,
      role: "citizen",
      gang: null,
      color: "#e2e8f0",
      x: spawn.x,
      y: spawn.y,
      angle: -Math.PI * 0.5,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      armor: Math.max(0, Math.min(100, parseInt(acc.armor, 10) || 0)),
      maxArmor: 100,
      cash: acc.cash,
      ownedWeapons: [...acc.ownedWeapons],
      ownedCars: [...acc.ownedCars],
      carFuel: normalizeCarMap(acc.carFuel, 100),
      carCooldowns: normalizeCarMap(acc.carCooldowns),
      carColors: normalizeCarColors(acc.carColors),
      meds: normalizeMeds(acc.meds),
      jerrycans: Math.max(0, Math.min(MAX_JERRYCANS, parseInt(acc.jerrycans, 10) || 0)),
      houseStash: normalizeStash(acc.houseStash),
      rentedHouseId: acc.rentedHouseId || null,
      nextRentAt: acc.nextRentAt || 0,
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
      lastInputSeq: 0,
      input: {
        up: false, down: false, left: false, right: false, brake: false,
        steer: 0, camAngle: -Math.PI * 0.5, shooting: false, shotQueued: false
      }
    };

    players.set(id, p);
    ensureGameLoop();

    sendJson(ws, { type: "auth_ok", playerId: id, name: acc.name });
    sendPlayerMeta(p);
    broadcastFeed(`${acc.name} entered the city as a Citizen.`, "#cbd5e1");
    broadcastGangsAndInvites();
  }

  // --- WEBSOCKET EVENTS ---
  wss.on("connection", (ws) => {
    const id = String(nextPlayerId++);
    ws._sc2dId = id;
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
      jerrycan: { price: JERRYCAN_PRICE, liters: 5, fuelPct: JERRYCAN_FUEL_PCT, maxCarry: MAX_JERRYCANS },
      houseRoom: HOUSE_ROOM,
      freeCarRecoveryFee: FREE_CAR_RECOVERY_FEE,
      freeCarPaintFee: FREE_CAR_PAINT_FEE,
      maxGangMembers: MAX_GANG_MEMBERS,
      gangs: serializeGangs(),
      invites: allianceInvites,
      territories: territoryStates.map((ts) => ({
        id: ts.id, o: ts.ownerGang, c: ts.color, p: Math.round(ts.progress), cg: ts.capturingGang
      })),
      counts: getRoleCounts()
    });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "ping") {
        sendJson(ws, { type: "pong", t: msg.t });
        return;
      }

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
          armor: 0,
          ownedWeapons: ["pistol"],
          ownedCars: ["sedan"],
          carFuel: normalizeCarMap({}, 100),
          carCooldowns: {},
          carColors: {},
          meds: { bandage: 1, painkiller: 0, serum: 0, medkit: 0 },
          jerrycans: 0,
          houseStash: { weapons: [], meds: { bandage: 0, painkiller: 0, serum: 0, medkit: 0 }, jerrycans: 0 },
          rentedHouseId: null,
          nextRentAt: 0,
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

      if (msg.type === "logout") {
        handlePlayerLeave(p, true, "manual");
        return;
      }

      if (msg.type === "input") {
        p.input.up = Boolean(msg.up);
        p.input.down = Boolean(msg.down);
        p.input.left = Boolean(msg.left);
        p.input.right = Boolean(msg.right);
        p.input.brake = Boolean(msg.brake);
        if (typeof msg.seq === "number" && Number.isFinite(msg.seq)) {
          p.lastInputSeq = msg.seq;
        }
        if (typeof msg.steer === "number" && Number.isFinite(msg.steer)) {
          p.input.steer = Math.max(-1, Math.min(1, msg.steer));
        }
        if (typeof msg.camAngle === "number" && Number.isFinite(msg.camAngle)) {
          p.input.camAngle = msg.camAngle;
        }
        if (!p.carId && typeof msg.angle === "number" && Number.isFinite(msg.angle)) {
          p.angle = msg.angle;
        }
        if (typeof msg.pitch === "number" && Number.isFinite(msg.pitch)) {
          p.pitch = Math.max(-1.25, Math.min(1.25, msg.pitch));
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
            text: `Police slots full (${counts.police}/${counts.maxPolice}). Limit: 4 officers per 10 online bandits (Bandits: ${counts.bandits}).`,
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

        const now = Date.now();
        const cdUntil = p.carCooldowns[modelId] || 0;
        if (cdUntil > now) {
          const fee = getCarRecoveryFee(modelId);
          if (msg.payRecovery) {
            if (p.cash < fee) {
              sendJson(ws, { type: "toast", text: `Not enough cash ($${fee}) for instant recovery.`, color: "#f87171" });
              return;
            }
            p.cash -= fee;
            delete p.carCooldowns[modelId];
            p.carFuel[modelId] = 100;
            syncAccountFromPlayer(p);
            sendJson(ws, { type: "sfx_me", k: "cash" });
            applyTerritorySpendingTax(p.accountKey, p.gang, pk.territoryId, fee, "vehicle recovery");
          } else {
            const rem = Math.ceil((cdUntil - now) / 1000);
            sendJson(ws, {
              type: "toast",
              text: `Vehicle destroyed! Wait ${rem}s or click Recover ($${fee}) to spawn now.`,
              color: "#f5b319"
            });
            sendPlayerMeta(p);
            return;
          }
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

        const savedFuel = p.carFuel[spec.id] !== undefined ? p.carFuel[spec.id] : 100;
        const customColor = (!spec.policeOnly && p.carColors[spec.id]) ? p.carColors[spec.id] : spec.color;
        const cid = String(nextCarId++);
        cars.set(cid, {
          id: cid,
          ownerId: p.id,
          ownerAccountKey: p.accountKey,
          modelId: spec.id,
          name: spec.name,
          x: sx,
          y: sy,
          angle: pk.spawnAngle || 0,
          speed: 0,
          steerVal: 0,
          onGrass: false,
          fuel: Math.max(0, Math.min(100, savedFuel)),
          emptyWarned: savedFuel <= 0.05,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          color: customColor,
          isPolice: Boolean(spec.policeOnly),
          driverId: null,
          lastUsedAt: now
        });

        sendPlayerMeta(p);
        pushSfx("door", sx, sy);
        sendJson(ws, {
          type: "toast",
          text: `${spec.policeOnly ? "🚔 Police Cruiser" : "🚗 " + spec.name} spawned! Press [F] nearby to drive.`,
          color: spec.policeOnly ? "#60a5fa" : "#4ade80"
        });
      }

      else if (msg.type === "refuel_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        const gs = findNearbyGasStation(p);
        if (!gs) {
          sendJson(ws, { type: "toast", text: "Pull into a Gas Station fuel bay to refuel.", color: "#f87171" });
          return;
        }
        const car = findPlayerActiveCar(p);
        if (!car) {
          sendJson(ws, { type: "toast", text: "Bring your vehicle to the Gas Station.", color: "#f5b319" });
          return;
        }
        const missing = 100 - car.fuel;
        if (missing < 2) {
          sendJson(ws, { type: "toast", text: "Your fuel tank is already full!", color: "#f5b319" });
          return;
        }
        const cost = Math.max(10, Math.ceil(missing * FUEL_PRICE_PER_UNIT));
        if (p.cash < cost) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) to refuel.`, color: "#f87171" });
          return;
        }
        p.cash -= cost;
        car.fuel = 100;
        car.emptyWarned = false;
        if (car.ownerId === p.id) p.carFuel[car.modelId] = 100;
        syncAccountFromPlayer(p);
        sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `⛽ Tank refueled to 100% (-$${cost}).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, gs.territoryId, cost, "Gas Station");
      }

      else if (msg.type === "buy_jerrycan") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        const gs = findNearbyGasStation(p);
        if (!gs) {
          sendJson(ws, { type: "toast", text: "Visit a Gas Station to buy a 5L Jerrycan.", color: "#f87171" });
          return;
        }
        if (p.jerrycans >= MAX_JERRYCANS) {
          sendJson(ws, { type: "toast", text: `You can only carry up to ${MAX_JERRYCANS} Jerrycans at once.`, color: "#f5b319" });
          return;
        }
        if (p.cash < JERRYCAN_PRICE) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${JERRYCAN_PRICE}) for a 5L Jerrycan.`, color: "#f87171" });
          return;
        }
        p.cash -= JERRYCAN_PRICE;
        p.jerrycans++;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, {
          type: "toast",
          text: `⛽ Bought 5L Jerrycan (${p.jerrycans}/${MAX_JERRYCANS}). Stand near your car to refuel it!`,
          color: "#4ade80"
        });
        applyTerritorySpendingTax(p.accountKey, p.gang, gs.territoryId, JERRYCAN_PRICE, "Gas Station");
      }

      else if (msg.type === "use_jerrycan") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        if (p.jerrycans <= 0) {
          sendJson(ws, { type: "toast", text: "You have no 5L Jerrycans. Buy one at any Gas Station.", color: "#f87171" });
          return;
        }
        let car = findPlayerActiveCar(p);
        if (!car) {
          let bestDist = 75;
          for (const c of cars.values()) {
            const d = Math.hypot(p.x - c.x, p.y - c.y);
            if (d <= bestDist) { bestDist = d; car = c; }
          }
        }
        if (!car) {
          sendJson(ws, { type: "toast", text: "Stand closer to a vehicle to pour your 5L Jerrycan!", color: "#f5b319" });
          return;
        }
        if (car.fuel >= 99) {
          sendJson(ws, { type: "toast", text: "That vehicle's fuel tank is already full!", color: "#f5b319" });
          return;
        }

        p.jerrycans--;
        car.fuel = Math.min(100, car.fuel + JERRYCAN_FUEL_PCT);
        car.emptyWarned = false;
        if (car.ownerId === p.id) p.carFuel[car.modelId] = car.fuel;
        syncAccountFromPlayer(p);
        sendPlayerMeta(p);
        pushSfx("med", car.x, car.y);
        sendJson(ws, {
          type: "toast",
          text: `⛽ Poured 5L Jerrycan (+${JERRYCAN_FUEL_PCT}% fuel → ${Math.round(car.fuel)}%). Left: ${p.jerrycans}/${MAX_JERRYCANS}.`,
          color: "#4ade80"
        });
      }

      else if (msg.type === "repair_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        const mc = findNearbyMechanic(p);
        if (!mc) {
          sendJson(ws, { type: "toast", text: "Pull into a Mechanic shop bay to repair your vehicle.", color: "#f87171" });
          return;
        }
        const car = findPlayerActiveCar(p);
        if (!car) {
          sendJson(ws, { type: "toast", text: "Bring your vehicle to the Mechanic shop.", color: "#f5b319" });
          return;
        }
        const missingHp = car.maxHp - car.hp;
        if (missingHp <= 0) {
          sendJson(ws, { type: "toast", text: "Your vehicle is already at 100% durability!", color: "#f5b319" });
          return;
        }
        const cost = Math.max(15, Math.ceil(missingHp * REPAIR_PRICE_PER_HP));
        if (p.cash < cost) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) for repairs.`, color: "#f87171" });
          return;
        }
        p.cash -= cost;
        car.hp = car.maxHp;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "reload" });
        sendJson(ws, { type: "toast", text: `🔧 Vehicle fully repaired to ${car.maxHp} HP (-$${cost}).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, mc.territoryId, cost, "Mechanic Shop");
      }

      // REPAINT VEHICLE AT MECHANIC (COSTS 50% OF CAR VALUE; SAVED PER MODEL)
      else if (msg.type === "paint_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        const mc = findNearbyMechanic(p);
        if (!mc) {
          sendJson(ws, { type: "toast", text: "Pull into a Mechanic shop bay to paint your vehicle.", color: "#f87171" });
          return;
        }
        const car = findPlayerActiveCar(p);
        if (!car) {
          sendJson(ws, { type: "toast", text: "Bring your vehicle to the Mechanic shop to repaint it.", color: "#f5b319" });
          return;
        }
        if (car.isPolice) {
          sendJson(ws, { type: "toast", text: "Official Police Cruisers cannot be repainted.", color: "#60a5fa" });
          return;
        }
        if (car.ownerId !== p.id) {
          sendJson(ws, { type: "toast", text: "You can only repaint your own vehicle.", color: "#f87171" });
          return;
        }
        const safeColor = sanitizeHexColor(msg.color);
        if (!safeColor) {
          sendJson(ws, { type: "toast", text: "Invalid paint color selected.", color: "#f87171" });
          return;
        }
        const cost = getCarPaintFee(car.modelId);
        if (p.cash < cost) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) to repaint your ${car.name}.`, color: "#f87171" });
          return;
        }

        p.cash -= cost;
        car.color = safeColor;
        p.carColors[car.modelId] = safeColor;
        syncAccountFromPlayer(p);
        sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎨 Repainted ${car.name} (-$${cost})!`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, mc.territoryId, cost, "Mechanic Paint");
      }

      else if (msg.type === "buy_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const dlr = findNearbyDealership(p);
        if (!dlr) {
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
        p.carFuel[spec.id] = 100;
        syncAccountFromPlayer(p);
        sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚗 Bought ${spec.name}! Spawn it at any Parking Lot (P).`, color: "#22d3ee" });
        applyTerritorySpendingTax(p.accountKey, p.gang, dlr.territoryId, spec.price, "Dealership");
      }

      else if (msg.type === "buy_med") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.inHouse) return;
        const ph = findNearbyPharmacy(p);
        if (!ph) {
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
        sendJson(ws, { type: "toast", text: `💊 Bought ${item.name}! Press [SHIFT] to use.`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, ph.territoryId, item.price, "Pharmacy");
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
        const rentCost = h.dailyRent || h.rentPrice || 100;
        if (p.cash < rentCost) {
          sendJson(ws, { type: "toast", text: `Not enough cash ($${rentCost}/day) to rent this house.`, color: "#f87171" });
          return;
        }

        if (p.rentedHouseId && houseRentals.get(p.rentedHouseId)?.ownerKey === p.accountKey) {
          houseRentals.delete(p.rentedHouseId);
        }

        p.cash -= rentCost;
        p.rentedHouseId = h.id;
        p.nextRentAt = Date.now() + DAY_MS;
        houseRentals.set(h.id, { ownerKey: p.accountKey, ownerName: p.name });
        syncAccountFromPlayer(p);
        sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, {
          type: "toast",
          text: `🏠 Rented house in ${h.districtName} ($${rentCost}/day auto-charged). Press [E] to enter!`,
          color: "#4ade80"
        });
        applyTerritorySpendingTax(p.accountKey, p.gang, h.territoryId, rentCost, "house rent");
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
        sendPlayerMeta(p);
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
          sendPlayerMeta(p);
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
          sendPlayerMeta(p);
        } else if (kind === "jerrycan") {
          if (dir === "deposit") {
            if (p.jerrycans <= 0) return;
            p.jerrycans--;
            p.houseStash.jerrycans = (p.houseStash.jerrycans || 0) + 1;
            sendJson(ws, { type: "toast", text: "📦 Stored 1x 5L Jerrycan in House Storage.", color: "#4ade80" });
          } else if (dir === "withdraw") {
            if ((p.houseStash.jerrycans || 0) <= 0) return;
            if (p.jerrycans >= MAX_JERRYCANS) {
              sendJson(ws, { type: "toast", text: `You can only carry up to ${MAX_JERRYCANS} Jerrycans.`, color: "#f5b319" });
              return;
            }
            p.houseStash.jerrycans--;
            p.jerrycans++;
            sendJson(ws, { type: "toast", text: "🎒 Withdrew 1x 5L Jerrycan to your inventory.", color: "#4ade80" });
          }
          syncAccountFromPlayer(p);
          sendPlayerMeta(p);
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
        const shp = findNearbyShop(p);
        if (!shp) {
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
              ? `Obtained ${w.name} (locked in Inventory [SHIFT] until you become Bandit or Police).`
              : `Bought and equipped ${w.name}!`,
            color: "#4ade80"
          });
          if (w.price > 0) applyTerritorySpendingTax(p.accountKey, p.gang, shp.territoryId, w.price, "Gun Shop");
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
          applyTerritorySpendingTax(p.accountKey, p.gang, shp.territoryId, a.price, "Gun Shop");
        }
      }

      // GANGS (MAX 4 MEMBERS) & MUTUAL-CONSENT ALLIANCES (MAX 1 ALLIED GANG)
      else if (msg.type === "gang") {
        if (p.role !== "bandit") {
          sendJson(ws, { type: "toast", text: "Only Bandits can manage gangs! Hold [F] for 5s as a Citizen.", color: "#f87171" });
          return;
        }

        if (msg.action === "set") {
          const res = joinOrCreateGang(msg.name, p);
          if (!res.ok) {
            sendJson(ws, { type: "toast", text: res.error, color: "#f87171" });
            return;
          }
          if (!res.gang) {
            p.gang = null; p.color = "#ef4444";
            sendJson(ws, { type: "toast", text: "You left your gang (Solo Bandit).", color: "#cbd5e1" });
          } else {
            p.gang = res.gang.name; p.color = res.gang.color;
            const roleStr = res.gang.leaderKey === p.accountKey ? "Leader" : "Member (50% income share)";
            broadcastFeed(`${p.name} joined [${res.gang.name}] (${res.gang.members.length}/${MAX_GANG_MEMBERS})!`, res.gang.color);
            sendJson(ws, { type: "toast", text: `Representing [${res.gang.name}] as ${roleStr}.`, color: res.gang.color });
          }
          syncAccountFromPlayer(p);
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_request") {
          if (!p.gang) {
            sendJson(ws, { type: "toast", text: "Join a gang first to propose an alliance.", color: "#f87171" });
            return;
          }
          const myG = gangs.get(p.gang.toLowerCase());
          const targetG = gangs.get(String(msg.targetName || "").trim().toLowerCase());
          if (!myG || !targetG || myG.key === targetG.key) {
            sendJson(ws, { type: "toast", text: "Target gang not found.", color: "#f87171" });
            return;
          }
          if (myG.allyKey) {
            sendJson(ws, { type: "toast", text: "Your gang already has 1 allied gang. Break it first.", color: "#f5b319" });
            return;
          }
          if (targetG.allyKey) {
            sendJson(ws, { type: "toast", text: `[${targetG.name}] already has an allied gang (max 1).`, color: "#f5b319" });
            return;
          }
          const dup = allianceInvites.some((inv) =>
            (inv.fromKey === myG.key && inv.toKey === targetG.key) ||
            (inv.fromKey === targetG.key && inv.toKey === myG.key)
          );
          if (dup) {
            sendJson(ws, { type: "toast", text: "An alliance request is already pending between these gangs.", color: "#f5b319" });
            return;
          }

          allianceInvites.push({
            fromKey: myG.key,
            fromName: myG.name,
            toKey: targetG.key,
            toName: targetG.name,
            createdAt: Date.now()
          });
          markDirty();
          sendJson(ws, { type: "toast", text: `📨 Alliance invite sent to [${targetG.name}]. Waiting for them to accept.`, color: "#c084fc" });

          for (const op of players.values()) {
            if (op.gang && op.gang.toLowerCase() === targetG.key) {
              sendJson(op.ws, {
                type: "toast",
                text: `🤝 [${myG.name}] sent an Alliance Invite! Press [G] to accept or decline.`,
                color: "#c084fc"
              });
            }
          }
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_accept") {
          if (!p.gang) return;
          const myG = gangs.get(p.gang.toLowerCase());
          const fromKey = String(msg.fromName || "").trim().toLowerCase();
          const idx = allianceInvites.findIndex((inv) => inv.fromKey === fromKey && inv.toKey === myG.key);
          if (idx === -1) {
            sendJson(ws, { type: "toast", text: "Alliance invite no longer exists.", color: "#f87171" });
            return;
          }
          const fromG = gangs.get(fromKey);
          if (!fromG || myG.allyKey || fromG.allyKey) {
            allianceInvites.splice(idx, 1);
            sendJson(ws, { type: "toast", text: "Cannot form alliance: one of the gangs already has an ally (max 1).", color: "#f87171" });
            broadcastGangsAndInvites();
            return;
          }

          myG.allyKey = fromG.key;
          fromG.allyKey = myG.key;
          allianceInvites = allianceInvites.filter((inv) =>
            inv.fromKey !== myG.key && inv.toKey !== myG.key &&
            inv.fromKey !== fromG.key && inv.toKey !== fromG.key
          );
          markDirty();
          broadcastFeed(`🤝 [${myG.name}] and [${fromG.name}] are now ALLIES!`, "#c084fc");
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_decline") {
          if (!p.gang) return;
          const myKey = p.gang.toLowerCase();
          const fromKey = String(msg.fromName || "").trim().toLowerCase();
          allianceInvites = allianceInvites.filter((inv) => !(inv.fromKey === fromKey && inv.toKey === myKey));
          markDirty();
          sendJson(ws, { type: "toast", text: "Alliance invite declined.", color: "#94a3b8" });
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_break") {
          if (!p.gang) return;
          const myG = gangs.get(p.gang.toLowerCase());
          if (!myG || !myG.allyKey) return;
          const oldAlly = gangs.get(myG.allyKey);
          myG.allyKey = null;
          if (oldAlly) oldAlly.allyKey = null;
          markDirty();
          broadcastFeed(`💔 Alliance ended between [${myG.name}] and [${oldAlly ? oldAlly.name : "former ally"}].`, "#f87171");
          broadcastGangsAndInvites();
        }
      }
    });

    ws.on("close", () => {
      const p = players.get(id);
      if (p) handlePlayerLeave(p, false, "disconnect");
    });
  });

  // Periodic keepalive, DB save, daily house rent check, and monthly wipe
  setInterval(async () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }

    processDailyHouseRents();
    if (saveDirty) await saveStateNow();

    const realSeason = getCurrentSeasonId();
    if (realSeason !== currentSeason) {
      initSeason(realSeason);
      await wipeOldSeasonsInDb(currentSeason);
      for (const p of players.values()) {
        p.loggedOut = true;
        sendJson(p.ws, { type: "wipe", season: currentSeason, seed: world.seed });
      }
      players.clear();
      stopGameLoop();
    }
  }, 25000);
}
