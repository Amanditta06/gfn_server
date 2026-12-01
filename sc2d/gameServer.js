// =========================================================================
// sc2d/gameServer.js — Street Conquesters 3D 3-Island Server (ES Module)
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
const HELI_RADIUS = 32;

// Online Capacity & Police Slots
const MAX_ONLINE_PLAYERS = 50;          // Max 50 players online
const RESERVED_POLICE_SLOTS = 4;        // 4 of the 50 slots reserved for Police
const POLICE_PER_BLOCK = 4;             // 4 officers unlocked as soon as 1 bandit is online (4 per 10 bandits)
const BANDITS_PER_BLOCK = 10;
const POLICE_DEMOTE_WARN_MS = 20000;    // 20s warning before excess oldest officers return to Citizen

// Combat, Misconduct Penalty & Jail
const DOWNED_SECONDS = 60;
const DOWNED_FINISH_HP = 40;
const RESPAWN_SECONDS = 8;
const JAIL_RESPAWN_SECONDS = 12;
const PENALTY_JAIL_SECONDS = 120;       // 2 minutes locked in Police HQ Jail Cell on 2nd offense
const STRIKE_COOLDOWN_MS = 3500;        // Prevents a single collision from double-counting as 2 strikes

const ARREST_BOUNTY = 350;              // Police ONLY earn cash by arresting bandits
const BANDIT_KILL_REWARD = 200;
const TERRITORY_TAX_PCT = 0.20;         // 20% of non-member shop spending -> district gang leader
const HELI_TERRITORY_TAX_PCT = 0.50;    // 50% of helicopter rent ($1000/min) -> helipad gang leader
const MAX_GANG_MEMBERS = 4;
const MAX_RENTED_HOUSES = 2;

// Economy & Vehicles
const CAR_DESTROY_COOLDOWN_MS = 120000;
const FREE_CAR_RECOVERY_FEE = 250;
const FREE_CAR_PAINT_FEE = 250;
const FUEL_BURN_DRIVE = 1.15;
const FUEL_BURN_IDLE = 0.15;
const FUEL_PRICE_PER_UNIT = 1.80;
const REPAIR_PRICE_PER_HP = 1.70;
const GRASS_SPEED_MULT = 0.50;
const GRASS_ACCEL_MULT = 0.65;

const JERRYCAN_PRICE = 120;
const JERRYCAN_FUEL_PCT = 40;
const MAX_JERRYCANS = 2;

// Bank Heist, Robbable Stores & Smuggler Fencing
const VAULT_CRACK_SECONDS = 45;
const VAULT_RESTOCK_MS = 10 * 60 * 1000;
const VAULT_CASH_REWARD = 3200;
const VAULT_INTERACT_DIST = 66;

const STORE_ROB_SECONDS = 20;
const STORE_RESTOCK_MS = 5 * 60 * 1000;
const STORE_INTERACT_DIST = 115;

const SMUGGLER_SELL_SECONDS = 12;       // Hold [E] for 12s at Smuggler to fence stolen goods (NO alarm)
const SMUGGLER_INTERACT_DIST = 95;

// Helicopter Rental ($2,000/min)
const HELI_RENT_PER_MIN = 2000;
const HELI_BILL_INTERVAL_MS = 60000;
const HELI_MAX_HP = 340;
const HELI_MAX_SPEED = 420;
const HELI_STRAFE_SPEED = 240;
const HELI_CLIMB_SPEED = 140;
const HELI_MAX_ALT = 360;
const HELIPAD_INTERACT_DIST = 95;
const HELI_ENTER_DIST = 72;

// 24-Minute Day/Night Cycle & Ambient Low-Flying Airplanes
const DAY_CYCLE_MS = 24 * 60 * 1000;
const PLANE_MIN_INTERVAL_MS = 35000;
const PLANE_MAX_INTERVAL_MS = 58000;

const DAY_MS = 24 * 60 * 60 * 1000;
const HIGHWAY_EXIT_TRIGGER = 135;

const INTERACT_DIST = 140;
const DRIVE_IN_DIST = 115;
const HOUSE_INTERACT_DIST = 105;
const CAR_ENTER_DIST = 64;
const PLAYER_INTERACT_DIST = 68;
const ARMORY_INTERACT_DIST = 72;
const BANDIT_HOLD_MS = 5000;

const CITIZEN_REGEN_DELAY_MS = 4000;
const CITIZEN_REGEN_PER_SEC = 4.5;

const HOUSE_ROOM = {
  w: 440,
  h: 300,
  doorX: 220,
  doorY: 266,
  stashX: 356,
  stashY: 74
};

// --- STOLEN LOOT CATALOG (SOLD TO SMUGGLERS BY BANDITS ONLY) ---
const LOOT_ITEMS = {
  electronics: { id: "electronics", name: "Stolen Electronics", value: 950 },
  jewelry:     { id: "jewelry",     name: "Stolen Jewelry",     value: 1350 },
  gold:        { id: "gold",        name: "Bank Gold Bars",     value: 2600 },
  bonds:       { id: "bonds",       name: "Bearer Bonds",       value: 3000 },
  diamonds:    { id: "diamonds",    name: "Vault Diamonds",     value: 4200 }
};

// --- WEAPONS CATALOG (WITH AMMO TYPE) ---
const WEAPONS = {
  pistol: {
    id: "pistol", name: "9mm Pistol", ammoType: "pistol", price: 250, auto: false,
    fireRateMs: 280, magSize: 12, reloadMs: 1400,
    damage: 18, effectiveRange: 260, maxRange: 520
  },
  uzi: {
    id: "uzi", name: "Micro UZI", ammoType: "smg", price: 1100, auto: true,
    fireRateMs: 110, magSize: 30, reloadMs: 1900,
    damage: 13, effectiveRange: 230, maxRange: 480
  },
  hk416: {
    id: "hk416", name: "HK 416", ammoType: "rifle", price: 2600, auto: true,
    fireRateMs: 135, magSize: 30, reloadMs: 2200,
    damage: 22, effectiveRange: 380, maxRange: 720
  },
  fal: {
    id: "fal", name: "FN FAL 7.62", ammoType: "rifle", price: 4200, auto: true,
    fireRateMs: 185, magSize: 20, reloadMs: 2400,
    damage: 34, effectiveRange: 460, maxRange: 880
  }
};

// --- AMMO PACKS CATALOG (Pistol: 5, SMG: 15, Rifle: 30 — progressively more expensive) ---
const AMMO_PACKS = {
  ammo_pistol: { id: "ammo_pistol", ammoType: "pistol", name: "Pistol Ammo Pack (5)", amount: 5,  price: 45,  maxCarry: 120 },
  ammo_smg:    { id: "ammo_smg",    ammoType: "smg",    name: "SMG Ammo Pack (15)",   amount: 15, price: 115, maxCarry: 240 },
  ammo_rifle:  { id: "ammo_rifle",  ammoType: "rifle",  name: "Rifle Ammo Pack (30)", amount: 30, price: 260, maxCarry: 300 }
};

// Police duty loadout (separate from civil/bandit inventory; restocked at Police HQ Armory)
const POLICE_DEFAULT_WEAPONS = ["pistol", "uzi", "hk416", "fal"];
const POLICE_DEFAULT_RESERVE = { pistol: 36, smg: 90, rifle: 120 };
const POLICE_DEFAULT_MEDS = { bandage: 2, painkiller: 0, serum: 0, medkit: 1 };

// --- ARMOR CATALOG ---
const ARMOR_ITEMS = {
  vest_light: { id: "vest_light", name: "Light Vest (+50)", price: 600, armor: 50 },
  vest_heavy: { id: "vest_heavy", name: "Heavy Vest (100)", price: 1350, armor: 100 }
};

// --- MEDICAL ITEMS CATALOG ---
const MED_ITEMS = {
  bandage: {
    id: "bandage", name: "Bandage", price: 140,
    kind: "instant", heal: 25, cooldownMs: 2500,
    desc: "+25 HP instant heal (fast use)"
  },
  painkiller: {
    id: "painkiller", name: "Painkillers", price: 240,
    kind: "hot", ratePerSec: 5, durationSec: 12, cooldownMs: 3000,
    desc: "Steady regen (+5 HP/s for 12s = +60 HP)"
  },
  serum: {
    id: "serum", name: "Rapid Serum", price: 340,
    kind: "hot", ratePerSec: 12, durationSec: 5, cooldownMs: 3000,
    desc: "Fast regen (+12 HP/s for 5s = +60 HP)"
  },
  medkit: {
    id: "medkit", name: "Medkit", price: 480,
    kind: "instant", heal: 80, cooldownMs: 5000,
    desc: "+80 HP instant heavy recovery"
  }
};

// --- CARS CATALOG ---
const CARS = {
  sedan: {
    id: "sedan", name: "Compact Sedan", price: 0,
    maxSpeed: 295, accel: 245, turnSpeed: 2.55, maxHp: 130, color: "#94a3b8",
    policeOnly: false
  },
  hatch: {
    id: "hatch", name: "Turbo Hatch", price: 1600,
    maxSpeed: 355, accel: 310, turnSpeed: 2.85, maxHp: 120, color: "#f97316",
    policeOnly: false
  },
  muscle: {
    id: "muscle", name: "Charger V8", price: 3400,
    maxSpeed: 405, accel: 345, turnSpeed: 2.65, maxHp: 165, color: "#18181b",
    policeOnly: false
  },
  suv: {
    id: "suv", name: "Armored SUV", price: 5200,
    maxSpeed: 335, accel: 255, turnSpeed: 2.35, maxHp: 280, color: "#475569",
    policeOnly: false
  },
  super: {
    id: "super", name: "Super GT", price: 8800,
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
  "#d946ef", "#f5b319", "#a855f7", "#38bdf8",
  "#ef4444", "#f97316", "#ec4899", "#fb7185"
];

function getCurrentSeasonId() {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function getTimeOfDay(now = Date.now()) {
  return Math.round(((now % DAY_CYCLE_MS) / DAY_CYCLE_MS) * 10000) / 10000;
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
    for (const k of Object.keys(out)) out[k] = Math.max(0, Math.min(99, parseInt(raw[k], 10) || 0));
  }
  return out;
}

function normalizeLoot(raw) {
  const out = { electronics: 0, jewelry: 0, gold: 0, bonds: 0, diamonds: 0 };
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(out)) out[k] = Math.max(0, Math.min(99, parseInt(raw[k], 10) || 0));
  }
  return out;
}

function normalizeAmmo(raw) {
  const out = { pistol: 0, smg: 0, rifle: 0 };
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(out)) out[k] = Math.max(0, Math.min(600, parseInt(raw[k], 10) || 0));
  }
  return out;
}

function makeFullMags(weaponList) {
  const m = { pistol: 0, uzi: 0, hk416: 0, fal: 0 };
  for (const wId of weaponList) {
    if (WEAPONS[wId]) m[wId] = WEAPONS[wId].magSize;
  }
  return m;
}

function normalizeStash(raw) {
  const weapons = Array.isArray(raw?.weapons) ? raw.weapons.filter((w) => Boolean(WEAPONS[w])) : [];
  const meds = normalizeMeds(raw?.meds);
  const jerrycans = Math.max(0, Math.min(20, parseInt(raw?.jerrycans, 10) || 0));
  const loot = normalizeLoot(raw?.loot);
  const ammo = normalizeAmmo(raw?.ammo);
  return { weapons: Array.from(new Set(weapons)), meds, jerrycans, loot, ammo };
}

function normalizeCarMap(raw, fallbackVal) {
  const out = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      if (CARS[k] && typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
  }
  if (fallbackVal !== undefined) {
    for (const cid of Object.keys(CARS)) if (out[cid] === undefined) out[cid] = fallbackVal;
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
  return Math.max(100, Math.ceil(spec.price * 0.5));
}

function getCarPaintFee(modelId) {
  const spec = CARS[modelId];
  if (!spec || spec.price <= 0) return FREE_CAR_PAINT_FEE;
  return Math.max(100, Math.ceil(spec.price * 0.5));
}

function canHealOrRevive(healerRole, targetRole) {
  if (healerRole === "bandit") return targetRole === "bandit";
  if (healerRole === "citizen") return targetRole === "citizen";
  if (healerRole === "police") return targetRole === "police" || targetRole === "citizen";
  return false;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function attachSC2D(app, server, db = null) {
  let currentSeason = "";
  let world = null;
  let housesById = new Map();
  let territoryStates = [];
  let vaultStates = [];
  let storeStates = [];
  let lastBankAlarmAt = 0;

  const accounts = new Map();
  const houseRentals = new Map();
  const gangs = new Map();
  let allianceInvites = [];
  const players = new Map();
  const cars = new Map();
  const helicopters = new Map();
  const planes = [];
  const ramCooldowns = new Map();

  let pendingTracers = [];
  let pendingSfx = [];
  let nextPlayerId = 1;
  let nextCarId = 1;
  let nextHeliId = 1;
  let nextPlaneId = 1;
  let nextPlaneSpawnAt = Date.now() + 18000;
  let lastIncomeTime = Date.now();
  let tickCounter = 0;
  let terrDirty = true;
  let vaultDirty = true;
  let storeDirty = true;
  let gameLoopTimer = null;
  let saveDirty = false;
  let saveInFlight = false;

  // --- POSTGRESQL PERSISTENCE (kvstore + MONTHLY WIPE) ---
  function getSeasonDbKey(seasonId) { return `SC2D_STATE_${seasonId}`; }

  function serializeStateForDb() {
    const accArr = [];
    for (const a of accounts.values()) accArr.push(a);

    const gangArr = [];
    for (const g of gangs.values()) {
      gangArr.push({
        key: g.key, name: g.name, color: g.color,
        leaderKey: g.leaderKey || null, leaderName: g.leaderName || "",
        allyKey: g.allyKey || null,
        members: Array.isArray(g.members) ? g.members : []
      });
    }

    const terrArr = territoryStates.map((t) => ({ id: t.id, ownerGang: t.ownerGang, color: t.color }));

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

  function markDirty() { saveDirty = true; }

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
          const rawHouses = [];
          if (Array.isArray(a.rentedHouses)) {
            for (const h of a.rentedHouses) {
              if (h && h.id && housesById.has(h.id)) rawHouses.push({ id: h.id, nextRentAt: Number(h.nextRentAt) || (now + DAY_MS) });
            }
          } else if (a.rentedHouseId && housesById.has(a.rentedHouseId)) {
            rawHouses.push({ id: a.rentedHouseId, nextRentAt: Number(a.nextRentAt) || (now + DAY_MS) });
          }

          const validHouses = [];
          for (const rh of rawHouses) {
            if (validHouses.length >= MAX_RENTED_HOUSES) break;
            if (!houseRentals.has(rh.id) && !validHouses.some((x) => x.id === rh.id)) {
              validHouses.push(rh);
              houseRentals.set(rh.id, { ownerKey: a.nameLower, ownerName: a.name });
            }
          }

          const accObj = {
            name: a.name,
            nameLower: a.nameLower,
            passHash: a.passHash,
            cash: Number.isFinite(Number(a.cash)) ? Number(a.cash) : 0,
            armor: Math.max(0, Math.min(100, parseInt(a.armor, 10) || 0)),
            ownedWeapons: Array.isArray(a.ownedWeapons) ? a.ownedWeapons.filter((w) => Boolean(WEAPONS[w])) : [],
            reserveAmmo: a.reserveAmmo ? normalizeAmmo(a.reserveAmmo) : { pistol: 10, smg: 0, rifle: 0 },
            ownedCars: Array.isArray(a.ownedCars) && a.ownedCars.length ? a.ownedCars : ["sedan"],
            carFuel: normalizeCarMap(a.carFuel, 100),
            carCooldowns: normalizeCarMap(a.carCooldowns),
            carColors: normalizeCarColors(a.carColors),
            meds: a.meds ? normalizeMeds(a.meds) : { bandage: 0, painkiller: 0, serum: 0, medkit: 0 },
            jerrycans: Math.max(0, Math.min(MAX_JERRYCANS, parseInt(a.jerrycans, 10) || 0)),
            loot: normalizeLoot(a.loot),
            houseStash: normalizeStash(a.houseStash),
            rentedHouses: validHouses,
            jailedUntil: Number(a.jailedUntil) || 0,
            strikes: Math.max(0, Math.min(2, parseInt(a.strikes, 10) || 0)),
            savedGang: a.savedGang || null
          };
          accounts.set(a.nameLower, accObj);
        }
      }

      gangs.clear();
      for (const g of (data.gangs || [])) {
        if (g && g.key && g.name) {
          let migratedAlly = g.allyKey || null;
          if (!migratedAlly && Array.isArray(g.allies) && g.allies.length > 0) migratedAlly = String(g.allies[0]).toLowerCase();
          const rawMembers = Array.isArray(g.members) ? g.members : [];
          const cleanMembers = [];
          if (g.leaderKey && accounts.has(g.leaderKey)) cleanMembers.push(g.leaderKey);
          for (const mk of rawMembers) {
            if (accounts.has(mk) && !cleanMembers.includes(mk) && cleanMembers.length < MAX_GANG_MEMBERS) cleanMembers.push(mk);
          }
          let gCol = g.color || GANG_COLORS[0];
          if (gCol.toLowerCase() === "#36c453") gCol = "#d946ef";
          else if (gCol.toLowerCase() === "#14b8a6") gCol = "#fb7185";
          gangs.set(g.key, {
            key: g.key, name: g.name, color: gCol,
            leaderKey: g.leaderKey || (cleanMembers[0] || null),
            leaderName: g.leaderName || (cleanMembers[0] ? accounts.get(cleanMembers[0]).name : ""),
            allyKey: migratedAlly, members: cleanMembers
          });
        }
      }

      for (const acc of accounts.values()) {
        if (!acc.savedGang) continue;
        const g = gangs.get(acc.savedGang.toLowerCase());
        if (!g) { acc.savedGang = null; continue; }
        if (!g.members.includes(acc.nameLower)) {
          if (g.members.length < MAX_GANG_MEMBERS) {
            g.members.push(acc.nameLower);
            if (!g.leaderKey) { g.leaderKey = acc.nameLower; g.leaderName = acc.name; }
          } else acc.savedGang = null;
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
          let tCol = t.color || null;
          if (tCol && tCol.toLowerCase() === "#36c453") tCol = "#d946ef";
          else if (tCol && tCol.toLowerCase() === "#14b8a6") tCol = "#fb7185";
          ts.color = tCol;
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
    try { await db.query("DELETE FROM kvstore WHERE id LIKE 'SC2D_STATE_%' AND id <> $1", [getSeasonDbKey(activeSeason)]); } catch (e) {}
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

    vaultStates = (world.bank ? world.bank.vaults : []).map((v) => {
      const lootDef = v.lootType && LOOT_ITEMS[v.lootType];
      return {
        id: v.id, name: v.name, lootType: v.lootType || "cash",
        x: v.x, y: v.y, reward: lootDef ? lootDef.value : VAULT_CASH_REWARD,
        progress: 0, crackerId: null, lootedUntil: 0
      };
    });

    storeStates = (world.robStores || []).map((st) => {
      const lootDef = LOOT_ITEMS[st.lootType] || LOOT_ITEMS.electronics;
      return {
        id: st.id, kind: st.kind, lootType: lootDef.id, name: st.name,
        x: st.x, y: st.y, reward: lootDef.value,
        progress: 0, robberId: null, robbedUntil: 0
      };
    });

    accounts.clear(); houseRentals.clear(); gangs.clear();
    allianceInvites = []; cars.clear(); helicopters.clear(); planes.length = 0; ramCooldowns.clear();
    terrDirty = true; vaultDirty = true; storeDirty = true;
    console.log(`[SC2D] Season ${currentSeason} | Max Players: ${MAX_ONLINE_PLAYERS} (${RESERVED_POLICE_SLOTS} Police reserved)`);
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
      status: "ok", season: currentSeason, seed: world.seed,
      tod: getTimeOfDay(), online: players.size, maxPlayers: MAX_ONLINE_PLAYERS,
      ...getRoleCounts()
    });
  });

  // --- WEBSOCKET SERVER ---
  const wss = new WebSocketServer({ server, path: "/sc2d/ws" });

  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function broadcastJson(obj) {
    const str = JSON.stringify(obj);
    for (const client of wss.clients) if (client.readyState === 1) client.send(str);
  }
  function broadcastFeed(text, color = "#f5b319") { broadcastJson({ type: "feed", text, color }); }
  function notifyAllPolice(text, color = "#ef4444") {
    for (const op of players.values()) {
      if (op.role === "police") {
        sendJson(op.ws, { type: "toast", text, color });
        sendJson(op.ws, { type: "sfx_me", k: "arrest" });
      }
    }
  }
  function pushSfx(kind, x, y, extra = "") { pendingSfx.push({ k: kind, x: Math.round(x), y: Math.round(y), e: extra }); }

  function sendPlayerMeta(p) {
    const now = Date.now();
    const cdSec = {};
    for (const [mId, until] of Object.entries(p.carCooldowns || {})) {
      if (until > now) cdSec[mId] = Math.ceil((until - now) / 1000);
    }
    const fuelSnap = {};
    for (const [mId, f] of Object.entries(p.carFuel || {})) fuelSnap[mId] = Math.round(f);

    sendJson(p.ws, {
      type: "meta",
      stash: p.houseStash,
      carCooldowns: cdSec,
      carFuel: fuelSnap,
      carColors: p.carColors || {},
      rentedHouses: p.rentedHouses || []
    });
  }

  function findOnlinePlayerByAccount(accountKey) {
    for (const p of players.values()) if (p.accountKey === accountKey) return p;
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
      if (reasonToast) sendJson(live.ws, { type: "toast", text: reasonToast, color: "#4ade80" });
    }
  }

  function applyTerritorySpendingTax(payerAccountKey, payerGangName, territoryId, spentAmount, sourceLabel, taxPct = TERRITORY_TAX_PCT) {
    if (spentAmount <= 0 || territoryId === undefined || territoryId === null) return;
    const ts = territoryStates[territoryId];
    if (!ts || !ts.ownerGang) return;

    const ownerGang = gangs.get(ts.ownerGang.toLowerCase());
    if (!ownerGang || !ownerGang.leaderKey) return;
    if (payerGangName && payerGangName.toLowerCase() === ownerGang.key) return;
    if (payerAccountKey && ownerGang.members.includes(payerAccountKey)) return;

    const leaderCut = Math.max(1, Math.round(spentAmount * taxPct));
    const memberCut = Math.max(1, Math.round(leaderCut * 0.5));
    const districtName = world.territories[territoryId]?.name || "your turf";

    if (ownerGang.leaderKey !== payerAccountKey) {
      creditAccountCash(ownerGang.leaderKey, leaderCut, `💰 Turf cut +$${leaderCut} from ${sourceLabel} in ${districtName}!`);
    }
    for (const mKey of ownerGang.members) {
      if (mKey === ownerGang.leaderKey || mKey === payerAccountKey) continue;
      creditAccountCash(mKey, memberCut, `💰 Member turf cut +$${memberCut} from ${sourceLabel} in ${districtName}!`);
    }

    if (ownerGang.allyKey) {
      const allyGang = gangs.get(ownerGang.allyKey);
      if (allyGang && allyGang.leaderKey && allyGang.leaderKey !== ownerGang.leaderKey) {
        const allyLeaderCut = Math.max(1, Math.round(leaderCut * 0.5));
        const allyMemberCut = Math.max(1, Math.round(allyLeaderCut * 0.5));
        if (allyGang.leaderKey !== payerAccountKey) {
          creditAccountCash(allyGang.leaderKey, allyLeaderCut, `🤝 Ally turf share +$${allyLeaderCut} from ${sourceLabel} in ${districtName}!`);
        }
        for (const amKey of allyGang.members) {
          if (amKey === allyGang.leaderKey || amKey === payerAccountKey) continue;
          creditAccountCash(amKey, allyMemberCut, `🤝 Ally member share +$${allyMemberCut} from ${sourceLabel} in ${districtName}!`);
        }
      }
    }
  }

  function processDailyHouseRents() {
    const now = Date.now();
    for (const acc of accounts.values()) {
      if (!Array.isArray(acc.rentedHouses) || acc.rentedHouses.length === 0) continue;
      const live = findOnlinePlayerByAccount(acc.nameLower);
      const surviving = [];

      for (const entry of acc.rentedHouses) {
        const house = housesById.get(entry.id);
        if (!house) {
          if (houseRentals.get(entry.id)?.ownerKey === acc.nameLower) houseRentals.delete(entry.id);
          markDirty(); continue;
        }
        if (!entry.nextRentAt) { entry.nextRentAt = now + DAY_MS; markDirty(); }

        let lost = false, guard = 0;
        while (now >= entry.nextRentAt && guard < 31) {
          guard++;
          const cost = house.dailyRent || house.rentPrice || 220;
          const currentCash = live ? live.cash : acc.cash;
          if (currentCash >= cost) {
            acc.cash = currentCash - cost;
            entry.nextRentAt += DAY_MS;
            if (live) {
              live.cash = acc.cash;
              sendJson(live.ws, { type: "toast", text: `🏠 Daily house rent deducted: -$${cost} (${house.districtName}).`, color: "#f5b319" });
            }
            applyTerritorySpendingTax(acc.nameLower, live ? live.gang : acc.savedGang, house.territoryId, cost, "house rent");
            markDirty();
          } else {
            lost = true;
            if (houseRentals.get(entry.id)?.ownerKey === acc.nameLower) houseRentals.delete(entry.id);
            if (live) {
              if (live.inHouse === entry.id) {
                live.inHouse = null; live.x = house.cx; live.y = house.y + house.h + 24;
                resolveCircleBuildings(live, PLAYER_RADIUS);
              }
              sendJson(live.ws, { type: "toast", text: `🏠 You lost your house in ${house.districtName}! Not enough cash ($${cost}).`, color: "#f87171" });
            }
            markDirty(); break;
          }
        }
        if (!lost) surviving.push(entry);
      }

      acc.rentedHouses = surviving;
      if (live) { live.rentedHouses = surviving.map((h) => ({ ...h })); sendPlayerMeta(live); }
    }
  }

  function getRoleCounts() {
    let bandits = 0, police = 0, citizens = 0;
    for (const p of players.values()) {
      if (p.role === "bandit") bandits++;
      else if (p.role === "police") police++;
      else citizens++;
    }
    // 4 Police slots unlock as soon as 1 Bandit is online (4 per 10 bandits)
    const maxPolice = bandits === 0 ? 0 : Math.ceil(bandits / BANDITS_PER_BLOCK) * POLICE_PER_BLOCK;
    return { bandits, police, citizens, maxPolice, maxPlayers: MAX_ONLINE_PLAYERS };
  }

  // --- DUAL INVENTORY SYSTEM (CIVIL/BANDIT vs. POLICE DUTY) ---
  function snapshotCurrentAsCivil(p) {
    return {
      ownedWeapons: [...p.ownedWeapons],
      weaponId: p.weaponId,
      magAmmo: { ...p.magAmmo },
      reserveAmmo: { ...p.reserveAmmo },
      armor: p.armor,
      meds: { ...p.meds },
      jerrycans: p.jerrycans,
      loot: { ...p.loot }
    };
  }

  function applyInventoryToPlayer(p, inv) {
    p.ownedWeapons = [...inv.ownedWeapons];
    p.magAmmo = { ...inv.magAmmo };
    p.reserveAmmo = { ...inv.reserveAmmo };
    p.weaponId = (inv.weaponId && p.ownedWeapons.includes(inv.weaponId))
      ? inv.weaponId
      : (p.ownedWeapons.length > 0 ? p.ownedWeapons[0] : "none");
    p.ammo = WEAPONS[p.weaponId] ? (p.magAmmo[p.weaponId] || 0) : 0;
    p.reloadingUntil = 0;
    p.armor = Math.max(0, Math.min(100, Math.round(inv.armor || 0)));
    p.meds = { ...inv.meds };
    p.jerrycans = Math.max(0, Math.min(MAX_JERRYCANS, inv.jerrycans || 0));
    p.loot = { ...inv.loot };
  }

  function givePoliceDutyLoadout(p) {
    p.ownedWeapons = [...POLICE_DEFAULT_WEAPONS];
    p.magAmmo = makeFullMags(POLICE_DEFAULT_WEAPONS);
    p.reserveAmmo = { ...POLICE_DEFAULT_RESERVE };
    p.weaponId = "hk416";
    p.ammo = p.magAmmo[p.weaponId];
    p.reloadingUntil = 0;
    p.armor = 100;
    p.meds = { ...POLICE_DEFAULT_MEDS };
    p.jerrycans = 0;
    p.loot = normalizeLoot({});
  }

  function enterPoliceDuty(p, now) {
    // Preserve civil/bandit inventory separately while on police duty
    p.civilInv = snapshotCurrentAsCivil(p);
    p.role = "police";
    p.gang = null;
    p.color = "#2563eb";
    p.banditHoldStart = 0;
    p.policeJoinedAt = now;
    p.demoteAt = 0;
    removePlayerCars(p.id);
    givePoliceDutyLoadout(p);
    syncAccountFromPlayer(p);
  }

  function resolveAccountGang(accountKey) {
    const acc = accounts.get(accountKey);
    if (!acc || !acc.savedGang) return null;
    const g = gangs.get(acc.savedGang.toLowerCase());
    if (!g || !g.members.includes(accountKey)) {
      acc.savedGang = null;
      return null;
    }
    return g;
  }

  function leavePoliceDuty(p, reasonToast = "") {
    if (p.role !== "police") return;
    if (p.carId) {
      const c = cars.get(p.carId);
      if (c && c.isPolice) exitCar(p, true);
    }
    removePlayerCars(p.id);
    p.role = "citizen";
    p.color = "#e2e8f0";
    p.policeJoinedAt = 0;
    p.demoteAt = 0;

    // Restore gang membership (inactive while Citizen)
    const savedG = resolveAccountGang(p.accountKey);
    p.gang = savedG ? savedG.name : null;

    // Discard Police inventory & restore saved Civil/Bandit inventory
    if (p.civilInv) {
      applyInventoryToPlayer(p, p.civilInv);
      p.civilInv = null;
    } else {
      clearCarriedInventory(p);
    }
    syncAccountFromPlayer(p);
    if (reasonToast) sendJson(p.ws, { type: "toast", text: reasonToast, color: "#f5b319" });
  }

  function syncAccountFromPlayer(p) {
    const acc = accounts.get(p.accountKey);
    if (!acc) return;
    const civ = (p.role === "police" && p.civilInv) ? p.civilInv : snapshotCurrentAsCivil(p);
    acc.cash = p.cash;
    acc.armor = Math.max(0, Math.min(100, Math.round(civ.armor || 0)));
    acc.ownedWeapons = [...civ.ownedWeapons];
    acc.reserveAmmo = { ...civ.reserveAmmo };
    acc.ownedCars = [...p.ownedCars];
    acc.carFuel = { ...p.carFuel };
    acc.carCooldowns = { ...p.carCooldowns };
    acc.carColors = { ...p.carColors };
    acc.meds = { ...civ.meds };
    acc.jerrycans = Math.max(0, Math.min(MAX_JERRYCANS, civ.jerrycans || 0));
    acc.loot = { ...civ.loot };
    acc.houseStash = {
      weapons: [...p.houseStash.weapons],
      meds: { ...p.houseStash.meds },
      jerrycans: Math.max(0, p.houseStash.jerrycans || 0),
      loot: { ...p.houseStash.loot },
      ammo: { ...p.houseStash.ammo }
    };
    acc.rentedHouses = (p.rentedHouses || []).map((h) => ({ id: h.id, nextRentAt: h.nextRentAt }));
    acc.jailedUntil = p.jailedUntil || 0;
    acc.strikes = p.strikes || 0;
    if (p.role !== "police") acc.savedGang = p.gang;
    markDirty();
  }

  function clearCarriedInventory(p) {
    p.ownedWeapons = [];
    p.magAmmo = { pistol: 0, uzi: 0, hk416: 0, fal: 0 };
    p.reserveAmmo = { pistol: 0, smg: 0, rifle: 0 };
    p.weaponId = "none";
    p.ammo = 0;
    p.reloadingUntil = 0;
    p.armor = 0;
    p.meds = { bandage: 0, painkiller: 0, serum: 0, medkit: 0 };
    p.jerrycans = 0;
    p.loot = normalizeLoot({});
  }

  // --- MISCONDUCT PENALTY (2nd CHANCE -> 2-MIN PHYSICAL JAIL CELL AT POLICE HQ) ---
  function sendPlayerToJailCell(p, now, reasonText) {
    cancelAllRobberies(p.id);
    if (p.carId) exitCar(p, true);
    if (p.heliId) exitHeli(p, true);
    removePlayerCars(p.id);
    removePlayerHelis(p.id);

    if (p.role === "police") {
      // Stripped of badge & police gear; civil inventory cleared too since player was jailed
      p.role = "citizen";
      p.color = "#e2e8f0";
      p.policeJoinedAt = 0;
      p.demoteAt = 0;
      p.civilInv = null;
      const savedG = resolveAccountGang(p.accountKey);
      p.gang = savedG ? savedG.name : null;
    }

    clearCarriedInventory(p);
    p.inHouse = null;
    p.hp = 100;
    p.downedUntil = 0;
    p.deadUntil = 0;
    p.healEffects = [];
    p.banditHoldStart = 0;
    p.strikes = 0;
    p.jailedUntil = now + PENALTY_JAIL_SECONDS * 1000;

    if (world.policeStation && world.policeStation.jailCell) {
      const jc = world.policeStation.jailCell;
      p.x = jc.cx + (Math.random() - 0.5) * 20;
      p.y = jc.cy + (Math.random() - 0.5) * 14;
      p.z = 0;
    }

    syncAccountFromPlayer(p);
    pushSfx("arrest", p.x, p.y);
    sendJson(p.ws, {
      type: "toast",
      text: `⛓ JAILED FOR 2 MINUTES! ${reasonText} All carried items confiscated.`,
      color: "#ef4444"
    });
    broadcastFeed(`⛓ ${p.name} was sent to Police HQ Jail for 2 minutes (${reasonText})!`, "#f97316");
  }

  function recordMisconductStrike(offender, now, reasonText) {
    if (!offender || offender.jailedUntil > now) return;
    if (now - (offender.lastStrikeAt || 0) < STRIKE_COOLDOWN_MS) return;
    offender.lastStrikeAt = now;
    offender.strikes = (offender.strikes || 0) + 1;

    if (offender.strikes === 1) {
      syncAccountFromPlayer(offender);
      sendJson(offender.ws, {
        type: "toast",
        text: `⚠ WARNING (1/2): ${reasonText}! Next offense = 2 minutes in Jail!`,
        color: "#f5b319"
      });
    } else {
      sendPlayerToJailCell(offender, now, reasonText);
    }
  }

  // Dynamic Police Cap Enforcement (20s countdown warning for oldest officers when bandits leave)
  function enforcePoliceCap(now) {
    const counts = getRoleCounts();
    const cops = [];
    for (const p of players.values()) {
      if (p.role === "police") cops.push(p);
    }
    const excess = cops.length - counts.maxPolice;
    cops.sort((a, b) => (a.policeJoinedAt || 0) - (b.policeJoinedAt || 0)); // Oldest on duty first!

    for (let i = 0; i < cops.length; i++) {
      const cop = cops[i];
      if (i < excess) {
        if (!cop.demoteAt) {
          cop.demoteAt = now + POLICE_DEMOTE_WARN_MS;
          sendJson(cop.ws, {
            type: "toast",
            text: `⚠ Bandits left the city (${counts.police}/${counts.maxPolice} Police allowed). Returning to Citizen in 20s!`,
            color: "#f5b319"
          });
        } else if (now >= cop.demoteAt) {
          leavePoliceDuty(cop, "👮 Police force downsized — you returned to Citizen and your civil inventory was restored.");
          broadcastFeed(`👮 ${cop.name} was rotated off Police duty (low Bandit count).`, "#94a3b8");
        }
      } else if (cop.demoteAt > 0) {
        cop.demoteAt = 0;
        sendJson(cop.ws, { type: "toast", text: "🚔 Police demotion cancelled — you remain on duty!", color: "#60a5fa" });
      }
    }
  }

  function joinOrCreateGang(rawName, player) {
    const clean = sanitizeText(rawName, 24);
    if (clean.length < 2) {
      return { ok: false, error: "Gang name must be at least 2 characters." };
    }

    // Cannot join or create another gang while already in one!
    const currentG = player.gang ? gangs.get(player.gang.toLowerCase()) : null;
    if (currentG && currentG.members.includes(player.accountKey)) {
      if (currentG.leaderKey === player.accountKey) {
        return {
          ok: false,
          error: `You are the Leader of [${currentG.name}]! Delete your gang first before joining or creating another.`
        };
      }
      return {
        ok: false,
        error: `You are already in [${currentG.name}]! Leave your current gang first before joining or creating another.`
      };
    }

    const key = clean.toLowerCase();
    let g = gangs.get(key);
    if (g) {
      if (g.members.length >= MAX_GANG_MEMBERS) {
        return { ok: false, error: `Gang [${g.name}] is full (${MAX_GANG_MEMBERS}/${MAX_GANG_MEMBERS} members max)!` };
      }
      g.members.push(player.accountKey);
      if (!g.leaderKey) { g.leaderKey = player.accountKey; g.leaderName = player.name; }
      markDirty();
      return { ok: true, gang: g, created: false };
    }

    const color = GANG_COLORS[gangs.size % GANG_COLORS.length];
    g = {
      key, name: clean, color,
      leaderKey: player.accountKey, leaderName: player.name,
      allyKey: null, members: [player.accountKey]
    };
    gangs.set(key, g);
    markDirty();
    return { ok: true, gang: g, created: true };
  }

  function leaveCurrentGang(player) {
    const g = player.gang ? gangs.get(player.gang.toLowerCase()) : null;
    if (!g || !g.members.includes(player.accountKey)) {
      player.gang = null;
      syncAccountFromPlayer(player);
      return { ok: false, error: "You are not in a gang." };
    }
    if (g.leaderKey === player.accountKey) {
      return {
        ok: false,
        error: `Leaders cannot leave [${g.name}]! Use "Delete Gang" to disband it first.`
      };
    }

    g.members = g.members.filter((mk) => mk !== player.accountKey);
    player.gang = null;
    if (player.role === "bandit") player.color = "#ef4444";
    syncAccountFromPlayer(player);
    markDirty();
    return { ok: true, gangName: g.name };
  }

  function deleteCurrentGang(player) {
    const g = player.gang ? gangs.get(player.gang.toLowerCase()) : null;
    if (!g) return { ok: false, error: "You are not in a gang." };
    if (g.leaderKey !== player.accountKey) {
      return { ok: false, error: `Only the Leader (${g.leaderName}) can delete [${g.name}]!` };
    }

    const deletedName = g.name;
    const deletedKey = g.key;

    // 1. Break any active alliance & remove pending invites
    if (g.allyKey) {
      const other = gangs.get(g.allyKey);
      if (other) other.allyKey = null;
    }
    allianceInvites = allianceInvites.filter((inv) => inv.fromKey !== deletedKey && inv.toKey !== deletedKey);

    // 2. Neutralize all territories owned or being captured by this gang
    for (const ts of territoryStates) {
      if (ts.ownerGang && ts.ownerGang.toLowerCase() === deletedKey) {
        ts.ownerGang = null;
        ts.color = null;
        terrDirty = true;
      }
      if (ts.capturingGang && ts.capturingGang.toLowerCase() === deletedKey) {
        ts.capturingGang = null;
        ts.progress = 0;
        terrDirty = true;
      }
    }

    // 3. Clear gang from all accounts (including offline members)
    for (const acc of accounts.values()) {
      if (g.members.includes(acc.nameLower) || (acc.savedGang && acc.savedGang.toLowerCase() === deletedKey)) {
        acc.savedGang = null;
      }
    }

    // 4. Clear gang from all online members and notify them
    for (const op of players.values()) {
      if (op.gang && op.gang.toLowerCase() === deletedKey) {
        op.gang = null;
        if (op.role === "bandit") op.color = "#ef4444";
        if (op.id !== player.id) {
          sendJson(op.ws, {
            type: "toast",
            text: `💥 Leader ${player.name} deleted [${deletedName}]! You are no longer in a gang.`,
            color: "#f87171"
          });
        }
      }
    }

    gangs.delete(deletedKey);
    markDirty();
    return { ok: true, gangName: deletedName };
  }

  function areAllied(gangA, gangB) {
    if (!gangA || !gangB) return false;
    if (gangA === gangB) return true;
    const ga = gangs.get(gangA.toLowerCase()), gb = gangs.get(gangB.toLowerCase());
    return Boolean(ga && gb && ga.allyKey === gb.key && gb.allyKey === ga.key);
  }

  function findSafeSpawn(role, gangName, rentedHouses = []) {
    if (role === "police" && world.policeStation) {
      return {
        x: world.policeStation.jailCell.releaseX,
        y: world.policeStation.jailCell.releaseY
      };
    }
    if (Array.isArray(rentedHouses) && rentedHouses.length > 0) {
      const h = housesById.get(rentedHouses[0].id);
      if (h) {
        const pt = { x: h.cx, y: h.y + h.h + 24 };
        resolveCircleBuildings(pt, PLAYER_RADIUS);
        return pt;
      }
    }
    const owned = territoryStates.filter((ts) => gangName && ts.ownerGang === gangName && world.territories[ts.id].island === "main");
    const nonCivic = territoryStates.filter((ts) => !world.territories[ts.id].isCivic && world.territories[ts.id].island === "main");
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
        const dx = entity.x - closestX, dy = entity.y - closestY;
        const dist2 = dx * dx + dy * dy;

        if (dist2 < radius * radius) {
          hitWall = true;
          const dist = Math.sqrt(dist2);
          if (dist > 0.0001) {
            const overlap = radius - dist;
            entity.x += (dx / dist) * overlap;
            entity.y += (dy / dist) * overlap;
          } else {
            const leftPen = entity.x - b.x, rightPen = b.x + b.w - entity.x;
            const topPen = entity.y - b.y, botPen = b.y + b.h - entity.y;
            const minPen = Math.min(leftPen, rightPen, topPen, botPen);
            if (minPen === leftPen) entity.x = b.x - radius;
            else if (minPen === rightPen) entity.x = b.x + b.w + radius;
            else if (minPen === topPen) entity.y = b.y - radius;
            else entity.y = b.y + b.h + radius;
          }
        }
      }
    }
    if (SCWorld.resolveLandBounds(world, entity, radius)) hitWall = true;
    return hitWall;
  }

  function isPointOnDryLand(x, y, radius = 10) {
    const test = { x, y };
    return !SCWorld.resolveLandBounds(world, test, radius);
  }

  function isInsidePoliceStation(p) {
    if (p.inHouse || !world.policeStation) return false;
    return SCWorld.pointInRect(p.x, p.y, world.policeStation.interior);
  }

  function isNearPoliceArmory(p) {
    if (p.inHouse || p.carId || p.heliId || !world.policeStation?.armory) return false;
    const arm = world.policeStation.armory;
    return Math.hypot(p.x - arm.x, p.y - arm.y) <= ARMORY_INTERACT_DIST;
  }

  function findNearbyShop(p) {
    if (p.inHouse) return null;
    for (const s of world.shops) if (Math.hypot(p.x - s.x, p.y - s.y) <= INTERACT_DIST) return s;
    return null;
  }

  function findNearbyDealership(p) {
    if (p.inHouse) return null;
    for (const d of world.dealerships) if (Math.hypot(p.x - d.x, p.y - d.y) <= INTERACT_DIST) return d;
    return null;
  }

  function findNearbyPharmacy(p) {
    if (p.inHouse) return null;
    for (const ph of world.pharmacies) if (Math.hypot(p.x - ph.x, p.y - ph.y) <= INTERACT_DIST) return ph;
    return null;
  }

  function findNearbyGasStation(p) {
    if (p.inHouse) return null;
    for (const gs of world.gasStations) if (Math.hypot(p.x - gs.x, p.y - gs.y) <= DRIVE_IN_DIST) return gs;
    return null;
  }

  function findNearbyMechanic(p) {
    if (p.inHouse) return null;
    for (const mc of world.mechanics) if (Math.hypot(p.x - mc.x, p.y - mc.y) <= DRIVE_IN_DIST) return mc;
    return null;
  }

  function findNearbyHelipad(x, y, maxDist = HELIPAD_INTERACT_DIST) {
    for (const hp of (world.helipads || [])) if (Math.hypot(x - hp.x, y - hp.y) <= maxDist) return hp;
    return null;
  }

  function findNearbySmuggler(p) {
    if (p.inHouse || p.carId || p.heliId) return null;
    for (const sm of (world.smugglers || [])) if (Math.hypot(p.x - sm.x, p.y - sm.y) <= SMUGGLER_INTERACT_DIST) return sm;
    return null;
  }

  function findNearbyRobStore(p) {
    if (p.inHouse || p.carId || p.heliId) return null;
    let best = null, bestDist = STORE_INTERACT_DIST;
    for (const st of storeStates) {
      const d = Math.hypot(p.x - st.x, p.y - st.y);
      if (d <= bestDist) { bestDist = d; best = st; }
    }
    return best;
  }

  function findNearbyParking(p) {
    if (p.inHouse) return null;
    for (const pk of world.parkings) {
      const m = 42;
      if (p.x >= pk.x - m && p.x <= pk.x + pk.w + m && p.y >= pk.y - m && p.y <= pk.y + pk.h + m) return pk;
    }
    return null;
  }

  function findNearbyHouse(p) {
    if (p.inHouse) return null;
    let best = null, bestDist = HOUSE_INTERACT_DIST;
    for (const h of world.houses) {
      const d = Math.hypot(p.x - h.cx, p.y - h.cy);
      if (d <= bestDist) { bestDist = d; best = h; }
    }
    return best;
  }

  function findNearbyVault(p) {
    if (p.inHouse || p.carId || p.heliId) return null;
    let best = null, bestDist = VAULT_INTERACT_DIST;
    for (const v of vaultStates) {
      const d = Math.hypot(p.x - v.x, p.y - v.y);
      if (d <= bestDist) { bestDist = d; best = v; }
    }
    return best;
  }

  function findPlayerActiveCar(p) {
    if (p.carId && cars.has(p.carId)) return cars.get(p.carId);
    for (const c of cars.values()) if (c.ownerId === p.id && Math.hypot(p.x - c.x, p.y - c.y) <= 95) return c;
    return null;
  }

  function findPlayerRentedHeli(playerId) {
    for (const h of helicopters.values()) if (h.ownerId === playerId) return h;
    return null;
  }

  function findNearestDownedPlayer(actor, filterFn) {
    let best = null, bestDist = PLAYER_INTERACT_DIST;
    for (const target of players.values()) {
      if (target.id === actor.id || target.inHouse || target.downedUntil <= 0 || target.deadUntil > 0 || target.jailedUntil > 0) continue;
      if (filterFn && !filterFn(target)) continue;
      const d = Math.hypot(actor.x - target.x, actor.y - target.y);
      if (d <= bestDist) { bestDist = d; best = target; }
    }
    return best;
  }

  function findNearestInjuredPlayer(actor) {
    let best = null, bestDist = PLAYER_INTERACT_DIST;
    for (const target of players.values()) {
      if (target.id === actor.id || target.inHouse || target.carId || target.heliId || target.downedUntil > 0 || target.deadUntil > 0 || target.jailedUntil > 0) continue;
      if (target.hp >= target.maxHp) continue;
      const d = Math.hypot(actor.x - target.x, actor.y - target.y);
      if (d <= bestDist) { bestDist = d; best = target; }
    }
    return best;
  }

  function cancelAllRobberies(playerId) {
    for (const v of vaultStates) if (v.crackerId === playerId) { v.crackerId = null; v.progress = 0; vaultDirty = true; }
    for (const st of storeStates) if (st.robberId === playerId) { st.robberId = null; st.progress = 0; storeDirty = true; }
    const pl = players.get(playerId);
    if (pl) { pl.smugglerHold = false; pl.smugglerProgress = 0; }
  }

  function removePlayerCars(playerId) {
    for (const [cid, car] of cars.entries()) {
      if (car.ownerId === playerId) {
        const ownerLive = players.get(playerId);
        if (ownerLive) ownerLive.carFuel[car.modelId] = Math.max(0, Math.min(100, car.fuel));
        if (car.driverId) { const drv = players.get(car.driverId); if (drv) drv.carId = null; }
        cars.delete(cid);
      }
    }
  }

  function removePlayerHelis(playerId) {
    for (const [hid, heli] of helicopters.entries()) {
      if (heli.ownerId === playerId) {
        if (heli.pilotId) { const pilot = players.get(heli.pilotId); if (pilot) { pilot.heliId = null; pilot.z = 0; } }
        helicopters.delete(hid);
      }
    }
  }

  function exitCar(p, silent = false) {
    if (!p.carId) return;
    const car = cars.get(p.carId);
    p.carId = null;
    if (car) {
      car.driverId = null; car.speed = 0; car.steerVal = 0; car.lastUsedAt = Date.now();
      if (car.ownerId === p.id) { p.carFuel[car.modelId] = Math.max(0, Math.min(100, car.fuel)); syncAccountFromPlayer(p); }
      p.x = car.x + Math.cos(car.angle - Math.PI * 0.5) * 34;
      p.y = car.y + Math.sin(car.angle - Math.PI * 0.5) * 34;
      resolveCircleBuildings(p, PLAYER_RADIUS);
      if (!silent) pushSfx("door", p.x, p.y);
    }
  }

  function exitHeli(p, silent = false) {
    if (!p.heliId) return false;
    const heli = helicopters.get(p.heliId);
    if (!heli) { p.heliId = null; p.z = 0; return true; }
    if (heli.z > 24 && !silent) { sendJson(p.ws, { type: "toast", text: "Descend closer to the ground before exiting! Hold [C].", color: "#f5b319" }); return false; }
    if (!isPointOnDryLand(heli.x, heli.y, 20) && !silent) { sendJson(p.ws, { type: "toast", text: "Cannot exit over open ocean! Land on an island or helipad first.", color: "#f87171" }); return false; }
    p.heliId = null; p.z = 0;
    heli.pilotId = null; heli.vx = 0; heli.vy = 0; heli.vz = 0;
    p.x = heli.x + Math.cos(heli.angle - Math.PI * 0.5) * 44;
    p.y = heli.y + Math.sin(heli.angle - Math.PI * 0.5) * 44;
    resolveCircleBuildings(p, PLAYER_RADIUS);
    if (!silent) pushSfx("door", p.x, p.y);
    return true;
  }

  function destroyCar(car, now) {
    if (!cars.has(car.id)) return;
    pushSfx("crash", car.x, car.y);
    const ownerAcc = accounts.get(car.ownerAccountKey);
    const cdUntil = now + CAR_DESTROY_COOLDOWN_MS;
    if (ownerAcc) { ownerAcc.carCooldowns[car.modelId] = cdUntil; ownerAcc.carFuel[car.modelId] = 100; markDirty(); }

    const ownerLive = players.get(car.ownerId);
    if (ownerLive) {
      ownerLive.carCooldowns[car.modelId] = cdUntil; ownerLive.carFuel[car.modelId] = 100;
      const fee = getCarRecoveryFee(car.modelId);
      sendJson(ownerLive.ws, { type: "toast", text: `💥 Your ${car.name} was destroyed! Wait 2 min or pay $${fee} to recover it.`, color: "#f87171" });
      sendPlayerMeta(ownerLive);
    }

    if (car.driverId) {
      const drv = players.get(car.driverId);
      if (drv) {
        drv.carId = null;
        drv.x = car.x + Math.cos(car.angle - Math.PI * 0.5) * 34;
        drv.y = car.y + Math.sin(car.angle - Math.PI * 0.5) * 34;
        resolveCircleBuildings(drv, PLAYER_RADIUS);
        drv.hp = Math.max(10, drv.hp - 35); drv.lastDamagedAt = now;
      }
    }
    cars.delete(car.id);
  }

  function destroyHeli(heli, now) {
    if (!helicopters.has(heli.id)) return;
    pushSfx("crash", heli.x, heli.y);
    const ownerLive = players.get(heli.ownerId);
    if (ownerLive) sendJson(ownerLive.ws, { type: "toast", text: "💥 Your rented helicopter was destroyed! Rental billing stopped.", color: "#f87171" });

    if (heli.pilotId) {
      const pilot = players.get(heli.pilotId);
      if (pilot) {
        pilot.heliId = null; pilot.z = 0;
        if (!isPointOnDryLand(heli.x, heli.y, PLAYER_RADIUS)) {
          const sp = findSafeSpawn(pilot.role, pilot.gang, pilot.rentedHouses);
          pilot.x = sp.x; pilot.y = sp.y;
        } else { pilot.x = heli.x; pilot.y = heli.y; resolveCircleBuildings(pilot, PLAYER_RADIUS); }
        pilot.hp = Math.max(10, pilot.hp - 50); pilot.lastDamagedAt = now;
      }
    }
    helicopters.delete(heli.id);
  }

  function tryEnterVehicle(p) {
    if (p.carId || p.heliId || p.inHouse || p.deadUntil > 0 || p.downedUntil > 0 || p.jailedUntil > 0) return false;

    let bestHeli = null, bestHDist = HELI_ENTER_DIST;
    for (const h of helicopters.values()) {
      if (h.pilotId || h.z > 24) continue;
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (d <= bestHDist) { bestHDist = d; bestHeli = h; }
    }
    if (bestHeli) {
      if (bestHeli.ownerId !== p.id) { sendJson(p.ws, { type: "toast", text: "This helicopter is rented by another player.", color: "#f87171" }); return true; }
      cancelAllRobberies(p.id);
      bestHeli.pilotId = p.id; p.heliId = bestHeli.id; p.x = bestHeli.x; p.y = bestHeli.y; p.z = bestHeli.z; p.banditHoldStart = 0;
      pushSfx("door", bestHeli.x, bestHeli.y);
      return true;
    }

    let bestCar = null, bestDist = CAR_ENTER_DIST;
    for (const car of cars.values()) {
      if (car.driverId) continue;
      const d = Math.hypot(p.x - car.x, p.y - car.y);
      if (d <= bestDist) { bestDist = d; bestCar = car; }
    }
    if (!bestCar) return false;
    if (bestCar.isPolice && p.role !== "police") { sendJson(p.ws, { type: "toast", text: "Only Police officers can drive a Police Cruiser!", color: "#60a5fa" }); return true; }
    if (!bestCar.isPolice && bestCar.ownerId !== p.id) { sendJson(p.ws, { type: "toast", text: "This vehicle belongs to another player.", color: "#f87171" }); return true; }

    cancelAllRobberies(p.id);
    bestCar.driverId = p.id; bestCar.steerVal = 0; bestCar.lastUsedAt = Date.now();
    p.carId = bestCar.id; p.x = bestCar.x; p.y = bestCar.y; p.banditHoldStart = 0;
    pushSfx("door", bestCar.x, bestCar.y);
    return true;
  }

  function downPlayer(target, attacker, now, reasonText) {
    cancelAllRobberies(target.id);
    target.hp = 0;
    target.downedUntil = now + DOWNED_SECONDS * 1000;
    target.downedHp = DOWNED_FINISH_HP;
    target.downedBy = attacker ? attacker.id : null;
    target.healEffects = [];
    target.reloadingUntil = 0;
    target.banditHoldStart = 0;
    sendJson(target.ws, { type: "toast", text: "🩸 You are DOWNED! 60s to be revived before dying & losing your inventory.", color: "#fb7185" });
    broadcastFeed(reasonText, "#f97316");

    // Police incapacitating a Citizen triggers strike 1/2 -> 2 min jail on strike 2!
    if (attacker && attacker.role === "police" && target.role === "citizen") {
      recordMisconductStrike(attacker, now, `Officer downed innocent Citizen ${target.name}`);
    }
  }

  function eliminateDownedPlayer(target, killer, now) {
    cancelAllRobberies(target.id);
    if (target.role === "police") {
      // Police respawn at Police HQ with fresh Police loadout; civil inventory stays safe
      givePoliceDutyLoadout(target);
    } else {
      clearCarriedInventory(target);
    }
    target.downedUntil = 0; target.downedHp = 0; target.downedBy = null;
    target.hp = 0; target.healEffects = []; target.arrested = false;
    target.deadUntil = now + RESPAWN_SECONDS * 1000;
    syncAccountFromPlayer(target);
    pushSfx("finish", target.x, target.y);

    sendJson(target.ws, {
      type: "toast",
      text: target.role === "police"
        ? "☠ Officer down! Respawning at Police HQ."
        : "☠ You died! All carried inventory & stolen loot were lost (House Storage kept safe).",
      color: "#ef4444"
    });

    if (killer) {
      if (killer.role === "bandit") {
        killer.cash += BANDIT_KILL_REWARD;
        syncAccountFromPlayer(killer);
        sendJson(killer.ws, { type: "sfx_me", k: "cash" });
        broadcastFeed(`☠ ${killer.name} finished off ${target.name} (+$${BANDIT_KILL_REWARD})`, "#fb7185");
      } else if (killer.role === "police") {
        if (target.role === "citizen") {
          recordMisconductStrike(killer, now, `Officer executed innocent Citizen ${target.name}`);
        } else {
          sendJson(killer.ws, { type: "toast", text: "No bounty earned: Police only get paid by arresting downed suspects [E].", color: "#93c5fd" });
        }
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
        name: g.name, color: g.color, leaderName: g.leaderName || "—",
        memberCount: g.members.length, maxMembers: MAX_GANG_MEMBERS,
        territories: ownedCount, ally: allyObj ? allyObj.name : null
      });
    }
    return list.sort((a, b) => b.territories - a.territories);
  }

  function serializeVaults(now = Date.now()) {
    return vaultStates.map((v) => {
      const cracker = v.crackerId ? players.get(v.crackerId) : null;
      const cd = v.lootedUntil > now ? Math.ceil((v.lootedUntil - now) / 1000) : 0;
      return { id: v.id, lt: v.lootType, p: Math.round(v.progress), cd, rw: v.reward, by: cracker ? cracker.name : null };
    });
  }

  function serializeStores(now = Date.now()) {
    return storeStates.map((st) => {
      const robber = st.robberId ? players.get(st.robberId) : null;
      const cd = st.robbedUntil > now ? Math.ceil((st.robbedUntil - now) / 1000) : 0;
      return { id: st.id, lt: st.lootType, p: Math.round(st.progress), cd, rw: st.reward, by: robber ? robber.name : null };
    });
  }

  function buildActiveRobberyPins() {
    const pins = [];
    for (const st of storeStates) {
      if (st.robberId) pins.push({ x: Math.round(st.x), y: Math.round(st.y), name: st.name, kind: st.kind });
    }
    for (const v of vaultStates) {
      if (v.crackerId) pins.push({ x: Math.round(v.x), y: Math.round(v.y), name: "City Bank — " + v.name, kind: "bank" });
    }
    return pins;
  }

  function broadcastGangsAndInvites() {
    broadcastJson({ type: "gangs", gangs: serializeGangs(), invites: allianceInvites });
  }

  function handlePlayerLeave(p, isExplicitLogout, exitReason = "manual") {
    if (!p || p.loggedOut) return;
    p.loggedOut = true;

    cancelAllRobberies(p.id);
    const safeViaHouse = Boolean(p.inHouse && (p.rentedHouses || []).some((h) => h.id === p.inHouse));
    const safeViaHighway = exitReason === "highway";
    const isSafeExit = safeViaHouse || safeViaHighway;

    if (p.role === "police") leavePoliceDuty(p);

    exitCar(p, safeViaHighway);
    exitHeli(p, true);
    removePlayerCars(p.id);
    removePlayerHelis(p.id);

    if (!isSafeExit && p.jailedUntil <= Date.now()) clearCarriedInventory(p);

    syncAccountFromPlayer(p);
    players.delete(p.id);

    if (isExplicitLogout) {
      const msgText = safeViaHighway
        ? "🛣 Safely exited the city via the Highway! All carried inventory was preserved."
        : safeViaHouse
          ? "🏠 Safely logged out inside your house. All carried inventory was preserved."
          : "⚠ Logged out outside your house — all carried inventory & stolen loot were lost (House Storage kept safe).";
      sendJson(p.ws, { type: "logged_out", safe: isSafeExit, reason: exitReason, message: msgText });
    }

    broadcastFeed(safeViaHighway ? `🛣 ${p.name} left the city via the Exit Highway.` : `${p.name} left the city.`, safeViaHighway ? "#38bdf8" : "#94a3b8");
    if (players.size === 0) {
      stopGameLoop();
      if (saveDirty) saveStateNow();
    }
  }

  // --- RELOAD HELPER (USES RESERVE AMMO) ---
  function startReload(p, now) {
    if (p.deadUntil > 0 || p.downedUntil > 0 || p.jailedUntil > now || p.reloadingUntil > 0 || p.carId || p.heliId || p.inHouse || p.role === "citizen") return false;
    const w = WEAPONS[p.weaponId];
    if (!w) return false;
    const curMag = p.magAmmo[w.id] || 0;
    if (curMag >= w.magSize) return false;
    const res = p.reserveAmmo[w.ammoType] || 0;
    if (res <= 0) {
      if (now - (p.lastNoAmmoToastAt || 0) > 2000) {
        p.lastNoAmmoToastAt = now;
        sendJson(p.ws, {
          type: "toast",
          text: p.role === "police"
            ? `Out of ${w.ammoType.toUpperCase()} ammo! Restock at the Police HQ Armory Locker [E].`
            : `Out of ${w.ammoType.toUpperCase()} ammo! Buy ammo packs at any Gun Shop ($).`,
          color: "#f87171"
        });
      }
      return false;
    }
    p.reloadingUntil = now + w.reloadMs;
    pushSfx("reload", p.x, p.y);
    return true;
  }

  function finishReload(p) {
    p.reloadingUntil = 0;
    const w = WEAPONS[p.weaponId];
    if (!w) return;
    const curMag = p.magAmmo[w.id] || 0;
    const needed = Math.max(0, w.magSize - curMag);
    const avail = p.reserveAmmo[w.ammoType] || 0;
    const load = Math.min(needed, avail);
    if (load > 0) {
      p.reserveAmmo[w.ammoType] = avail - load;
      p.magAmmo[w.id] = curMag + load;
      p.ammo = p.magAmmo[w.id];
      syncAccountFromPlayer(p);
    }
  }

  // --- FULL 3D RAYCAST SHOOTING ---
  function fireWeapon(shooter, now) {
    if (shooter.carId || shooter.heliId || shooter.inHouse || shooter.role === "citizen" || shooter.downedUntil > 0 || shooter.jailedUntil > now) return;
    cancelAllRobberies(shooter.id);

    const w = WEAPONS[shooter.weaponId];
    if (!w) return;
    if (now - shooter.lastShotAt < w.fireRateMs) return;

    const curMag = shooter.magAmmo[w.id] || 0;
    if (curMag <= 0) {
      startReload(shooter, now);
      return;
    }

    shooter.lastShotAt = now;
    shooter.magAmmo[w.id] = curMag - 1;
    shooter.ammo = shooter.magAmmo[w.id];

    const yaw = shooter.angle;
    const pitch = Math.max(-1.25, Math.min(1.25, shooter.pitch || 0));
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    const dirX = Math.cos(yaw) * cosP, dirY = Math.sin(yaw) * cosP, dirZ = sinP;

    const x1 = shooter.x + Math.cos(yaw) * (PLAYER_RADIUS + 6);
    const y1 = shooter.y + Math.sin(yaw) * (PLAYER_RADIUS + 6);
    const z1 = 20;
    const x2 = x1 + dirX * w.maxRange, y2 = y1 + dirY * w.maxRange, z2 = z1 + dirZ * w.maxRange;

    pushSfx("shot", shooter.x, shooter.y, w.id);

    let closestT = 1.0;
    if (z2 < 0 && dirZ < -1e-5) {
      const tGround = (0 - z1) / (z2 - z1);
      if (tGround >= 0 && tGround < closestT) closestT = tGround;
    }

    const midX = (x1 + x2) * 0.5, midY = (y1 + y2) * 0.5;
    const nearbyBuildings = SCWorld.getNearbyBuildings(world, midX, midY, Math.hypot(x2 - x1, y2 - y1) * 0.5 + 120);
    for (let i = 0; i < nearbyBuildings.length; i++) {
      const t = SCWorld.segmentBoxHit3D(x1, y1, z1, x2, y2, z2, nearbyBuildings[i]);
      if (t !== null && t < closestT) closestT = t;
    }

    let hitCar = null;
    for (const car of cars.values()) {
      if (car.driverId === shooter.id) continue;
      if (shooter.role === "police" && car.isPolice) continue;
      const t = SCWorld.segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, car.x, car.y, CAR_RADIUS, 0, 24);
      if (t !== null && t < closestT) { closestT = t; hitCar = car; }
    }

    let hitHeli = null;
    for (const heli of helicopters.values()) {
      if (heli.pilotId === shooter.id) continue;
      const t = SCWorld.segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, heli.x, heli.y, HELI_RADIUS, heli.z, heli.z + 32);
      if (t !== null && t < closestT) { closestT = t; hitHeli = heli; hitCar = null; }
    }

    let hitPlayer = null;
    for (const target of players.values()) {
      if (target.id === shooter.id || target.inHouse || target.deadUntil > 0 || target.jailedUntil > now || target.carId || target.heliId) continue;
      if (shooter.role === "police" && target.role === "police") continue;
      if (shooter.role === "bandit" && target.role === "bandit" && shooter.gang && target.gang && areAllied(shooter.gang, target.gang)) continue;
      const zMax = target.downedUntil > 0 ? 12 : 36;
      const t = SCWorld.segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, target.x, target.y, PLAYER_RADIUS, 0, zMax);
      if (t !== null && t < closestT) { closestT = t; hitPlayer = target; hitCar = null; hitHeli = null; }
    }

    const hitX = x1 + (x2 - x1) * closestT, hitY = y1 + (y2 - y1) * closestT, hitZ = z1 + (z2 - z1) * closestT;

    const calcDmg = () => {
      const dist = closestT * w.maxRange;
      if (dist <= w.effectiveRange) return w.damage;
      if (dist < w.maxRange) return Math.max(1, Math.round(w.damage * (1 - (dist - w.effectiveRange) / (w.maxRange - w.effectiveRange))));
      return 0;
    };

    if (hitHeli) {
      hitHeli.hp = Math.max(0, hitHeli.hp - calcDmg());
      pushSfx("hit", hitX, hitY);
      if (hitHeli.hp <= 0) destroyHeli(hitHeli, now);
    } else if (hitCar) {
      hitCar.hp = Math.max(0, hitCar.hp - calcDmg());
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
          hitPlayer.armor -= absorbed; dmg -= absorbed;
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
      hit: Boolean(hitPlayer || hitCar || hitHeli)
    });

    if (shooter.ammo <= 0) startReload(shooter, now);
  }

  // --- CAR-CAR & CAR-PLAYER COLLISIONS (WITH MISCONDUCT STRIKE CHECKS!) ---
  function resolveVehicleCollisions(now) {
    const carList = Array.from(cars.values());

    for (let i = 0; i < carList.length; i++) {
      const a = carList[i];
      if (!cars.has(a.id)) continue;
      for (let j = i + 1; j < carList.length; j++) {
        const b = carList[j];
        if (!cars.has(b.id)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
        if (dist >= CAR_RADIUS * 2) continue;

        const nx = dist > 0.001 ? dx / dist : 1, ny = dist > 0.001 ? dy / dist : 0;
        const overlap = (CAR_RADIUS * 2 - dist) * 0.52;
        a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;

        const relSpeed = Math.hypot(
          Math.cos(a.angle) * a.speed - Math.cos(b.angle) * b.speed,
          Math.sin(a.angle) * a.speed - Math.sin(b.angle) * b.speed
        );
        if (relSpeed > 45) {
          const baseDmg = Math.round((relSpeed - 40) * 0.20);
          let dmgA = baseDmg, dmgB = baseDmg;
          if (a.isPolice && !b.isPolice) { dmgA = Math.max(1, Math.round(baseDmg * 0.4)); dmgB = Math.round(baseDmg * 1.9); }
          else if (b.isPolice && !a.isPolice) { dmgB = Math.max(1, Math.round(baseDmg * 0.4)); dmgA = Math.round(baseDmg * 1.9); }
          else if (a.isPolice && b.isPolice) { dmgA = Math.max(1, Math.round(baseDmg * 0.5)); dmgB = Math.max(1, Math.round(baseDmg * 0.5)); }

          a.hp = Math.max(0, a.hp - dmgA); b.hp = Math.max(0, b.hp - dmgB);
          a.speed *= 0.35; b.speed *= 0.35;
          pushSfx("crash", (a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
          if (a.hp <= 0) destroyCar(a, now);
          if (b.hp <= 0) destroyCar(b, now);
        } else { a.speed *= 0.65; b.speed *= 0.65; }
      }
    }

    for (const car of cars.values()) {
      const absSpeed = Math.abs(car.speed);
      const driver = car.driverId ? players.get(car.driverId) : null;
      for (const target of players.values()) {
        if (target.id === car.driverId || target.carId || target.heliId || target.inHouse || target.deadUntil > 0 || target.jailedUntil > now) continue;
        const dx = target.x - car.x, dy = target.y - car.y, dist = Math.hypot(dx, dy);
        if (dist >= CAR_RADIUS + PLAYER_RADIUS) continue;

        const nx = dist > 0.001 ? dx / dist : Math.cos(car.angle), ny = dist > 0.001 ? dy / dist : Math.sin(car.angle);
        const pushOut = (CAR_RADIUS + PLAYER_RADIUS - dist) + (absSpeed > 60 ? 18 : 2);
        target.x += nx * pushOut; target.y += ny * pushOut;
        resolveCircleBuildings(target, PLAYER_RADIUS);

        if (absSpeed < 55) continue;
        const cdKey = `${car.id}_${target.id}`;
        if (now - (ramCooldowns.get(cdKey) || 0) < 650) continue;
        ramCooldowns.set(cdKey, now);

        if (driver) {
          if (driver.role === "police" && target.role === "police") continue;
          if (driver.role === "bandit" && target.role === "bandit" && driver.gang && target.gang && areAllied(driver.gang, target.gang)) continue;
        }

        const dmg = Math.min(80, Math.max(8, Math.round((absSpeed - 45) * 0.25)));
        car.hp = Math.max(1, car.hp - (car.isPolice ? 2 : 5));
        car.speed *= 0.72;
        pushSfx("hit", target.x, target.y);

        // Misconduct penalty checks for ramming!
        if (driver) {
          if (driver.role === "citizen") {
            recordMisconductStrike(driver, now, `Citizen ran over ${target.name} (${target.role})`);
          } else if (driver.role === "police" && target.role === "citizen") {
            recordMisconductStrike(driver, now, `Officer ran over innocent Citizen ${target.name}`);
          }
        }

        if (target.downedUntil > 0) {
          target.downedHp -= dmg;
          if (target.downedHp <= 0) eliminateDownedPlayer(target, driver, now);
        } else {
          target.lastDamagedAt = now;
          let remDmg = dmg;
          if (target.armor > 0) {
            const absorbed = Math.min(target.armor, Math.ceil(remDmg * 0.5));
            target.armor -= absorbed; remDmg -= absorbed;
          }
          target.hp -= remDmg;
          if (target.hp <= 0) downPlayer(target, driver, now, `🚗 ${driver ? driver.name : "A speeding vehicle"} ran over ${target.name}!`);
        }
      }
    }
    if (tickCounter % 100 === 0 && ramCooldowns.size > 0) {
      for (const [k, t] of ramCooldowns.entries()) if (now - t > 2000) ramCooldowns.delete(k);
    }
  }

  // --- AMBIENT LOW-FLYING SKY AIRPLANES ---
  function updateAmbientPlanes(now, dt) {
    if (planes.length < 2 && now >= nextPlaneSpawnAt) {
      nextPlaneSpawnAt = now + PLANE_MIN_INTERVAL_MS + Math.random() * (PLANE_MAX_INTERVAL_MS - PLANE_MIN_INTERVAL_MS);
      const r = Math.random();
      let sx, sy, ex, ey, alt;
      if (r < 0.4) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        sx = dir > 0 ? -1200 : 5200; ex = dir > 0 ? 5200 : -1200; sy = ey = 5520; alt = 360 + Math.round(Math.random() * 60);
      } else if (r < 0.75) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        sx = dir > 0 ? -1000 : 4900; ex = dir > 0 ? 4900 : -1000;
        sy = 400 + Math.random() * 2600; ey = 400 + Math.random() * 2600; alt = 410 + Math.round(Math.random() * 90);
      } else {
        const dir = Math.random() < 0.5 ? 1 : -1;
        sx = ex = 900 + Math.random() * 2000; sy = dir > 0 ? -3200 : 7100; ey = dir > 0 ? 7100 : -3200; alt = 420 + Math.round(Math.random() * 80);
      }
      planes.push({ id: String(nextPlaneId++), x: sx, y: sy, z: alt, ex, ey, angle: Math.atan2(ey - sy, ex - sx), speed: 340 + Math.random() * 80 });
    }
    for (let i = planes.length - 1; i >= 0; i--) {
      const pl = planes[i];
      pl.x += Math.cos(pl.angle) * pl.speed * dt;
      pl.y += Math.sin(pl.angle) * pl.speed * dt;
      if (Math.hypot(pl.ex - pl.x, pl.ey - pl.y) < 120) planes.splice(i, 1);
    }
  }

  // --- HELICOPTER PHYSICS & PER-MINUTE RENTAL BILLING ---
  function updateHelicopters(now, dt) {
    const bnd = world.bounds;
    const minX = bnd.minX - 500, maxX = bnd.maxX + 500, minY = bnd.minY - 500, maxY = bnd.maxY + 500;

    for (const [hid, heli] of Array.from(helicopters.entries())) {
      const owner = players.get(heli.ownerId);
      if (!owner) { helicopters.delete(hid); continue; }

      if (now >= heli.nextBillAt) {
        const ownerInside = heli.pilotId === owner.id;
        if (owner.cash >= HELI_RENT_PER_MIN) {
          owner.cash -= HELI_RENT_PER_MIN;
          heli.nextBillAt += HELI_BILL_INTERVAL_MS;
          syncAccountFromPlayer(owner);
          applyTerritorySpendingTax(owner.accountKey, owner.gang, heli.rentedTerritoryId, HELI_RENT_PER_MIN, "Helicopter Rent", HELI_TERRITORY_TAX_PCT);
          sendJson(owner.ws, { type: "toast", text: `🚁 Helicopter rental billed: -$${HELI_RENT_PER_MIN}/min (Return to any Helipad [E] to stop).`, color: "#f5b319" });
        } else if (ownerInside) {
          owner.cash -= HELI_RENT_PER_MIN;
          heli.nextBillAt += HELI_BILL_INTERVAL_MS;
          syncAccountFromPlayer(owner);
          applyTerritorySpendingTax(owner.accountKey, owner.gang, heli.rentedTerritoryId, HELI_RENT_PER_MIN, "Helicopter Rent", HELI_TERRITORY_TAX_PCT);
          sendJson(owner.ws, { type: "toast", text: `⚠ Helicopter billed -$${HELI_RENT_PER_MIN}! Balance is NEGATIVE ($${owner.cash}). Return to any Helipad [E]!`, color: "#ef4444" });
        } else {
          sendJson(owner.ws, { type: "toast", text: "🚁 Your rented helicopter vanished — you ran out of cash while outside it.", color: "#f87171" });
          helicopters.delete(hid); continue;
        }
      }

      const pilot = heli.pilotId ? players.get(heli.pilotId) : null;
      if (pilot) {
        const diff = wrapAngle(pilot.input.camAngle - heli.angle);
        heli.angle = wrapAngle(heli.angle + diff * Math.min(1, 6.5 * dt));

        const fwd = (pilot.input.up ? 1 : 0) - (pilot.input.down ? 1 : 0);
        const strafe = (pilot.input.right ? 1 : 0) - (pilot.input.left ? 1 : 0);
        const climb = (pilot.input.ascend ? 1 : 0) - (pilot.input.descend ? 1 : 0);

        const cosA = Math.cos(heli.angle), sinA = Math.sin(heli.angle);
        const airMult = heli.z > 6 ? 1.0 : 0.25;
        heli.vx += ((cosA * fwd * HELI_MAX_SPEED - sinA * strafe * HELI_STRAFE_SPEED) * airMult - heli.vx) * Math.min(1, 3.6 * dt);
        heli.vy += ((sinA * fwd * HELI_MAX_SPEED + cosA * strafe * HELI_STRAFE_SPEED) * airMult - heli.vy) * Math.min(1, 3.6 * dt);
        heli.vz += (climb * HELI_CLIMB_SPEED - heli.vz) * Math.min(1, 5.5 * dt);
      } else {
        heli.vx *= Math.max(0, 1 - 4 * dt);
        heli.vy *= Math.max(0, 1 - 4 * dt);
        heli.vz = heli.z > 0.5 ? -85 : 0;
      }

      heli.x = Math.max(minX, Math.min(maxX, heli.x + heli.vx * dt));
      heli.y = Math.max(minY, Math.min(maxY, heli.y + heli.vy * dt));
      heli.z = Math.max(0, Math.min(HELI_MAX_ALT, heli.z + heli.vz * dt));

      let floorZ = 0;
      const nearby = SCWorld.getNearbyBuildings(world, heli.x, heli.y, HELI_RADIUS + 110);
      for (let i = 0; i < nearby.length; i++) {
        const b = nearby[i];
        const closestX = Math.max(b.x, Math.min(heli.x, b.x + b.w));
        const closestY = Math.max(b.y, Math.min(heli.y, b.y + b.h));
        const dx = heli.x - closestX, dy = heli.y - closestY;
        const dist2 = dx * dx + dy * dy;
        if (dist2 >= HELI_RADIUS * HELI_RADIUS) continue;

        const bTop = (b.totalHeight || b.height || 58) + 2;
        if (heli.z >= bTop - 8) {
          if (bTop > floorZ) floorZ = bTop;
        } else {
          const dist = Math.sqrt(dist2);
          if (dist > 0.001) {
            const overlap = HELI_RADIUS - dist;
            heli.x += (dx / dist) * overlap; heli.y += (dy / dist) * overlap;
          }
          const spd = Math.hypot(heli.vx, heli.vy);
          if (spd > 150) {
            heli.hp = Math.max(0, heli.hp - Math.round((spd - 130) * 0.14));
            pushSfx("crash", heli.x, heli.y);
            if (heli.hp <= 0) { destroyHeli(heli, now); break; }
          }
          heli.vx *= -0.25; heli.vy *= -0.25;
        }
      }

      if (!helicopters.has(hid)) continue;
      if (heli.z < floorZ) { heli.z = floorZ; if (heli.vz < 0) heli.vz = 0; }
      if (pilot) {
        pilot.x = heli.x; pilot.y = heli.y; pilot.z = heli.z;
        pilot.angle = heli.angle; pilot.moveSpeed = Math.hypot(heli.vx, heli.vy);
      }
    }
  }

  // --- MAIN GAME LOOP (25Hz) ---
  function gameTick() {
    if (players.size === 0) { stopGameLoop(); return; }

    tickCounter++;
    const now = Date.now();
    const dt = 1 / TICK_RATE;
    const presence = new Map();

    // Check dynamic police cap & 20s demotion warnings once per second
    if (tickCounter % 12 === 0) enforcePoliceCap(now);

    // 1. Update players & cars
    for (const p of players.values()) {
      p.moveSpeed = 0;

      // Serving physical 2-minute sentence inside Police HQ Jail Cell
      if (p.jailedUntil > 0) {
        if (now >= p.jailedUntil) {
          p.jailedUntil = 0;
          if (world.policeStation?.jailCell) {
            p.x = world.policeStation.jailCell.releaseX;
            p.y = world.policeStation.jailCell.releaseY;
          }
          syncAccountFromPlayer(p);
          sendJson(p.ws, { type: "toast", text: "🔓 Your 2-minute jail sentence is complete. Stay out of trouble!", color: "#4ade80" });
        } else {
          // Allow walking around inside the jail cell, strictly clamped behind the bars
          const fwd = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
          const strafe = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
          if (fwd !== 0 || strafe !== 0) {
            const len = Math.hypot(fwd, strafe);
            const ca = p.input.camAngle;
            p.x += (Math.cos(ca) * (fwd / len) - Math.sin(ca) * (strafe / len)) * PLAYER_WALK_SPEED * 0.75 * dt;
            p.y += (Math.sin(ca) * (fwd / len) + Math.cos(ca) * (strafe / len)) * PLAYER_WALK_SPEED * 0.75 * dt;
            p.moveSpeed = PLAYER_WALK_SPEED * 0.75;
          }
          if (world.policeStation?.jailCell) {
            const jc = world.policeStation.jailCell;
            p.x = Math.max(jc.x + PLAYER_RADIUS, Math.min(jc.x + jc.w - PLAYER_RADIUS, p.x));
            p.y = Math.max(jc.y + PLAYER_RADIUS, Math.min(jc.y + jc.h - PLAYER_RADIUS, p.y));
          }
          p.input.shotQueued = false;
          continue;
        }
      }

      if (p.deadUntil > 0) {
        if (now >= p.deadUntil) {
          const sp = findSafeSpawn(p.role, p.gang, p.rentedHouses);
          p.x = sp.x; p.y = sp.y; p.z = 0;
          p.inHouse = null; p.hp = p.maxHp;
          p.deadUntil = 0; p.downedUntil = 0; p.arrested = false; p.healEffects = [];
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
        for (const eff of p.healEffects) if (now < eff.endsAt) { rateSum += eff.ratePerSec; alive.push(eff); }
        p.healEffects = alive;
        if (rateSum > 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + rateSum * dt);
      }

      if (p.reloadingUntil > 0 && now >= p.reloadingUntil) finishReload(p);

      // Hold F 5s -> Citizen becomes Bandit
      if (p.role === "citizen" && !p.carId && !p.heliId && !p.inHouse && p.banditHoldStart > 0) {
        if (isInsidePoliceStation(p)) p.banditHoldStart = 0;
        else if ((now - p.banditHoldStart) >= BANDIT_HOLD_MS) {
          p.banditHoldStart = 0; p.role = "bandit";
          const acc = accounts.get(p.accountKey);
          const savedKey = acc && acc.savedGang ? acc.savedGang.toLowerCase() : null;
          const gObj = savedKey ? gangs.get(savedKey) : null;
          if (gObj && (gObj.members.includes(p.accountKey) || gObj.members.length < MAX_GANG_MEMBERS)) {
            if (!gObj.members.includes(p.accountKey)) gObj.members.push(p.accountKey);
            if (!gObj.leaderKey) { gObj.leaderKey = p.accountKey; gObj.leaderName = p.name; }
            p.gang = gObj.name; p.color = gObj.color;
            broadcastGangsAndInvites();
          } else { p.gang = null; p.color = "#ef4444"; if (acc) acc.savedGang = null; }
          broadcastFeed(`🔫 ${p.name} joined the streets as a BANDIT!`, "#f87171");
          sendJson(p.ws, { type: "toast", text: "You are now a BANDIT! Rob stores/bank, fence to Smugglers & press [G] for gangs.", color: "#f87171" });
        }
      }

      // Smuggler Hold-to-Sell Progress (Bandits ONLY, NO alarm!)
      if (p.smugglerHold) {
        const sm = findNearbySmuggler(p);
        const hasAnyLoot = LOOT_ORDER.some((k) => (p.loot[k] || 0) > 0);
        if (!sm || p.role !== "bandit" || !hasAnyLoot) {
          p.smugglerHold = false;
          p.smugglerProgress = 0;
        } else {
          p.smugglerProgress = Math.min(100, p.smugglerProgress + (100 / SMUGGLER_SELL_SECONDS) * dt);
          if (p.smugglerProgress >= 100) {
            p.smugglerHold = false;
            p.smugglerProgress = 0;
            let totalEarned = 0, soldCount = 0;
            for (const key of Object.keys(LOOT_ITEMS)) {
              const qty = p.loot[key] || 0;
              if (qty <= 0) continue;
              totalEarned += qty * LOOT_ITEMS[key].value;
              soldCount += qty;
              p.loot[key] = 0;
            }
            if (soldCount > 0) {
              p.cash += totalEarned;
              syncAccountFromPlayer(p);
              sendJson(p.ws, { type: "sfx_me", k: "cash" });
              sendJson(p.ws, { type: "toast", text: `☠💰 Fenced ${soldCount} stolen item(s) to ${sm.name} for +$${totalEarned}!`, color: "#4ade80" });
            }
          }
        }
      }

      if (p.inHouse) {
        const vx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
        const vy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
        if (vx !== 0 || vy !== 0) {
          const len = Math.hypot(vx, vy);
          p.hx = Math.max(28, Math.min(HOUSE_ROOM.w - 28, p.hx + (vx / len) * PLAYER_WALK_SPEED * dt));
          p.hy = Math.max(28, Math.min(HOUSE_ROOM.h - 28, p.hy + (vy / len) * PLAYER_WALK_SPEED * dt));
          p.moveSpeed = PLAYER_WALK_SPEED;
        }
        p.input.shotQueued = false;
        continue;
      }

      if (p.heliId && helicopters.has(p.heliId)) { p.input.shotQueued = false; continue; }
      else { p.heliId = null; p.z = 0; }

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
            sendJson(p.ws, { type: "toast", text: "⛽ Out of fuel! Use a 5L Jerrycan [J] or refuel at a Gas Station.", color: "#f87171" });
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
          car.angle += car.steerVal * spec.turnSpeed * lowSpeedFactor * highSpeedStability * (car.speed >= 0 ? 1 : -1) * dt;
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
            if (car.hp <= 0) { destroyCar(car, now); continue; }
          }
          car.speed *= -0.18;
        }

        p.x = car.x; p.y = car.y; p.angle = car.angle; p.moveSpeed = Math.abs(car.speed);
        p.input.shotQueued = false;
      } else {
        p.carId = null;
        const fwd = (p.input.up ? 1 : 0) - (p.input.down ? 1 : 0);
        const strafe = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const ca = p.input.camAngle;
          p.x += (Math.cos(ca) * nf - Math.sin(ca) * ns) * PLAYER_WALK_SPEED * dt;
          p.y += (Math.sin(ca) * nf + Math.cos(ca) * ns) * PLAYER_WALK_SPEED * dt;
          resolveCircleBuildings(p, PLAYER_RADIUS);
          p.moveSpeed = PLAYER_WALK_SPEED;
        }

        if (p.role !== "citizen" && p.weaponId !== "none" && p.reloadingUntil === 0) {
          const w = WEAPONS[p.weaponId];
          if (w) {
            if (w.auto && p.input.shooting) fireWeapon(p, now);
            else if (!w.auto && p.input.shotQueued) { p.input.shotQueued = false; fireWeapon(p, now); }
          }
        } else p.input.shotQueued = false;
      }

      if (
        world.highway &&
        SCWorld.isOnExitHighway(world, p.x, p.y, true) &&
        (p.x <= -HIGHWAY_EXIT_TRIGGER || p.x >= world.size + HIGHWAY_EXIT_TRIGGER)
      ) {
        handlePlayerLeave(p, true, "highway");
        continue;
      }

      if (p.role === "bandit" && p.gang) {
        const terr = SCWorld.getTerritoryAt(world, p.x, p.y);
        if (terr && !terr.isCivic && SCWorld.pointInPoly(p.x, p.y, terr.poly)) {
          if (!presence.has(terr.id)) presence.set(terr.id, new Map());
          const m = presence.get(terr.id);
          m.set(p.gang, (m.get(p.gang) || 0) + 1);
        }
      }
    }

    // 2. Helicopters, Bank Vaults, Store Robberies, Collisions & Sky Planes
    if (helicopters.size > 0) updateHelicopters(now, dt);

    for (const v of vaultStates) {
      if (!v.crackerId) continue;
      const robber = players.get(v.crackerId);
      if (
        !robber || robber.role !== "bandit" ||
        robber.inHouse || robber.carId || robber.heliId ||
        robber.deadUntil > 0 || robber.downedUntil > 0 || robber.jailedUntil > now ||
        v.lootedUntil > now || Math.hypot(robber.x - v.x, robber.y - v.y) > VAULT_INTERACT_DIST
      ) {
        v.crackerId = null; v.progress = 0; vaultDirty = true;
        continue;
      }
      v.progress = Math.min(100, v.progress + (100 / VAULT_CRACK_SECONDS) * dt);
      vaultDirty = true;

      if (v.progress >= 100) {
        v.progress = 0; v.crackerId = null; v.lootedUntil = now + VAULT_RESTOCK_MS;
        if (v.lootType === "cash") {
          robber.cash += v.reward;
          syncAccountFromPlayer(robber);
          sendJson(robber.ws, { type: "sfx_me", k: "cash" });
          sendJson(robber.ws, { type: "toast", text: `💰 CRACKED ${v.name}! Looted +$${v.reward} cash!`, color: "#4ade80" });
          broadcastFeed(`💰 ${robber.name} emptied ${v.name} at the City Bank (+$${v.reward})!`, "#ef4444");
        } else {
          const itemDef = LOOT_ITEMS[v.lootType];
          robber.loot[v.lootType] = (robber.loot[v.lootType] || 0) + 1;
          syncAccountFromPlayer(robber);
          sendJson(robber.ws, { type: "sfx_me", k: "cash" });
          sendJson(robber.ws, { type: "toast", text: `💎 CRACKED ${v.name}! Stole 1x ${itemDef.name} (Fence to ☠$ Smuggler for $${itemDef.value})!`, color: "#facc15" });
          broadcastFeed(`💎 ${robber.name} stole ${itemDef.name} from the City Bank!`, "#ef4444");
        }
      }
    }

    for (const st of storeStates) {
      if (!st.robberId) continue;
      const robber = players.get(st.robberId);
      if (
        !robber || robber.role !== "bandit" ||
        robber.inHouse || robber.carId || robber.heliId ||
        robber.deadUntil > 0 || robber.downedUntil > 0 || robber.jailedUntil > now ||
        st.robbedUntil > now || Math.hypot(robber.x - st.x, robber.y - st.y) > STORE_INTERACT_DIST
      ) {
        st.robberId = null; st.progress = 0; storeDirty = true;
        continue;
      }
      st.progress = Math.min(100, st.progress + (100 / STORE_ROB_SECONDS) * dt);
      storeDirty = true;

      if (st.progress >= 100) {
        st.progress = 0; st.robberId = null; st.robbedUntil = now + STORE_RESTOCK_MS;
        const itemDef = LOOT_ITEMS[st.lootType];
        robber.loot[st.lootType] = (robber.loot[st.lootType] || 0) + 1;
        syncAccountFromPlayer(robber);
        sendJson(robber.ws, { type: "sfx_me", k: "cash" });
        sendJson(robber.ws, { type: "toast", text: `💎 ROBBED ${st.name}! Stole 1x ${itemDef.name} — hold [E] at a Smuggler (☠$) to sell!`, color: "#facc15" });
        broadcastFeed(`🚨 ${robber.name} robbed ${st.name} and escaped with ${itemDef.name}!`, "#f97316");
      }
    }

    if (cars.size > 0) {
      resolveVehicleCollisions(now);
      for (const [cid, car] of cars.entries()) if (!car.driverId && (now - car.lastUsedAt) > 300000) cars.delete(cid);
    }

    updateAmbientPlanes(now, dt);

    // 3. Territory capture
    let gangStatsChanged = false;
    for (const ts of territoryStates) {
      if (world.territories[ts.id].isCivic) continue;
      const counts = presence.get(ts.id);
      if (!counts || counts.size === 0) {
        if (ts.progress > 0) { ts.progress = Math.max(0, ts.progress - 4 * dt); if (ts.progress === 0) ts.capturingGang = null; terrDirty = true; }
        continue;
      }
      let topGang = null, topC = 0, secondC = 0;
      for (const [gName, c] of counts.entries()) {
        if (c > topC) { secondC = topC; topC = c; topGang = gName; } else if (c > secondC) secondC = c;
      }
      if (topC === secondC) continue;
      if (ts.ownerGang && areAllied(topGang, ts.ownerGang)) {
        if (ts.progress > 0) { ts.progress = Math.max(0, ts.progress - 14 * dt); if (ts.progress === 0) ts.capturingGang = null; terrDirty = true; }
        continue;
      }
      const rate = (topC - secondC) * 10 * dt;
      if (!ts.capturingGang || ts.capturingGang === topGang) { ts.capturingGang = topGang; ts.progress = Math.min(100, ts.progress + rate); }
      else { ts.progress -= rate; if (ts.progress <= 0) { ts.capturingGang = topGang; ts.progress = Math.abs(ts.progress); } }
      terrDirty = true;

      if (ts.progress >= 100) {
        const gObj = gangs.get(topGang.toLowerCase());
        ts.ownerGang = topGang; ts.color = gObj ? gObj.color : GANG_COLORS[0];
        ts.progress = 0; ts.capturingGang = null; gangStatsChanged = true; markDirty();
        broadcastFeed(`🏴 [${topGang}] captured ${world.territories[ts.id].name}!`, ts.color);
      }
    }

    // 4. Passive territory income
    if (now - lastIncomeTime >= 10000) {
      lastIncomeTime = now;
      const gangIncome = new Map();
      for (const ts of territoryStates) {
        if (ts.ownerGang) gangIncome.set(ts.ownerGang, (gangIncome.get(ts.ownerGang) || 0) + world.territories[ts.id].income);
      }
      for (const p of players.values()) {
        if (p.role === "bandit" && p.gang && gangIncome.has(p.gang)) {
          const fullInc = gangIncome.get(p.gang);
          const gObj = gangs.get(p.gang.toLowerCase());
          const isLeader = Boolean(gObj && gObj.leaderKey === p.accountKey);
          p.cash += isLeader ? fullInc : Math.max(1, Math.round(fullInc * 0.5));
          syncAccountFromPlayer(p);
        }
      }
    }

    if (gangStatsChanged) broadcastGangsAndInvites();

    // 5. Compact state broadcast (+ Police-only active robbery diamond pins!)
    const counts = getRoleCounts();
    const activeRobPins = buildActiveRobberyPins();
    const publicPlayers = [];
    for (const p of players.values()) {
      publicPlayers.push({
        id: p.id, name: p.name, role: p.role, gang: p.gang, color: p.color,
        x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round((p.z || 0) * 10) / 10,
        a: Math.round(p.angle * 1000) / 1000, pt: Math.round((p.pitch || 0) * 100) / 100,
        hp: Math.round(p.hp), ar: p.armor, wpn: p.weaponId, inH: p.inHouse,
        carId: p.carId, heliId: p.heliId,
        dn: p.downedUntil > now ? Math.ceil((p.downedUntil - now) / 1000) : 0,
        dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0,
        jail: p.jailedUntil > now ? Math.ceil((p.jailedUntil - now) / 1000) : 0,
        spd: Math.round(p.moveSpeed)
      });
    }

    const carSnap = [];
    for (const car of cars.values()) {
      carSnap.push({
        id: car.id, m: car.modelId,
        x: Math.round(car.x * 10) / 10, y: Math.round(car.y * 10) / 10, a: Math.round(car.angle * 1000) / 1000,
        spd: Math.round(car.speed), fuel: Math.round(car.fuel), gr: car.onGrass ? 1 : 0,
        c: car.color, hp: car.hp, mhp: car.maxHp, pol: car.isPolice ? 1 : 0, drv: car.driverId, own: car.ownerId
      });
    }

    const heliSnap = [];
    for (const h of helicopters.values()) {
      heliSnap.push({
        id: h.id, x: Math.round(h.x * 10) / 10, y: Math.round(h.y * 10) / 10, z: Math.round(h.z * 10) / 10,
        a: Math.round(h.angle * 1000) / 1000, spd: Math.round(Math.hypot(h.vx, h.vy)),
        hp: h.hp, mhp: h.maxHp, c: h.color, plt: h.pilotId, own: h.ownerId
      });
    }

    const statePacket = { type: "state", tod: getTimeOfDay(now), counts, players: publicPlayers, cars: carSnap, helis: heliSnap };
    if (planes.length > 0) statePacket.planes = planes.map((pl) => ({ id: pl.id, x: Math.round(pl.x), y: Math.round(pl.y), z: pl.z, a: Math.round(pl.angle * 1000) / 1000 }));
    if (terrDirty || tickCounter % 50 === 0) {
      terrDirty = false;
      statePacket.territories = territoryStates.map((ts) => ({ id: ts.id, o: ts.ownerGang, c: ts.color, p: Math.round(ts.progress), cg: ts.capturingGang }));
    }
    if (vaultDirty || tickCounter % 25 === 0) { vaultDirty = false; statePacket.vaults = serializeVaults(now); }
    if (storeDirty || tickCounter % 25 === 0) { storeDirty = false; statePacket.stores = serializeStores(now); }
    if (pendingTracers.length > 0) statePacket.tracers = pendingTracers;
    if (pendingSfx.length > 0) statePacket.sfx = pendingSfx;

    const baseStr = JSON.stringify(statePacket);
    const basePrefix = baseStr.slice(0, -1);

    for (const client of wss.clients) {
      if (client.readyState !== 1) continue;
      if (client.bufferedAmount > 32768) continue;
      const p = players.get(client._sc2dId);
      if (p) {
        const holdPct = (p.role === "citizen" && p.banditHoldStart > 0) ? Math.min(100, Math.round(((now - p.banditHoldStart) / BANDIT_HOLD_MS) * 100)) : 0;
        let hotRem = 0;
        for (const eff of p.healEffects) { const r = Math.ceil((eff.endsAt - now) / 1000); if (r > hotRem) hotRem = r; }
        const gObj = p.gang ? gangs.get(p.gang.toLowerCase()) : null;
        const myHeli = findPlayerRentedHeli(p.id);
        const houseIds = (p.rentedHouses || []).map((h) => h.id);
        const meObj = {
          id: p.id, cash: p.cash, own: p.ownedWeapons, cars: p.ownedCars,
          meds: p.meds, jc: p.jerrycans, loot: p.loot,
          houses: houseIds, house: houseIds[0] || null,
          resAmmo: p.reserveAmmo,
          ldr: Boolean(gObj && gObj.leaderKey === p.accountKey) ? 1 : 0,
          hr: myHeli ? Math.max(0, Math.ceil((myHeli.nextBillAt - now) / 1000)) : 0,
          pdem: p.demoteAt > now ? Math.ceil((p.demoteAt - now) / 1000) : 0,
          jail: p.jailedUntil > now ? Math.ceil((p.jailedUntil - now) / 1000) : 0,
          strikes: p.strikes || 0,
          sellP: p.smugglerHold ? Math.round(p.smugglerProgress) : 0,
          robPins: p.role === "police" ? activeRobPins : [],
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

  function ensureGameLoop() { if (!gameLoopTimer) { lastIncomeTime = Date.now(); gameLoopTimer = setInterval(gameTick, TICK_MS); } }
  function stopGameLoop() {
    if (gameLoopTimer) { clearInterval(gameLoopTimer); gameLoopTimer = null; }
    pendingTracers = []; pendingSfx = [];
    for (const ts of territoryStates) { ts.progress = 0; ts.capturingGang = null; }
    for (const v of vaultStates) { v.progress = 0; v.crackerId = null; }
    for (const st of storeStates) { st.progress = 0; st.robberId = null; }
  }

  const LOOT_ORDER = ["electronics", "jewelry", "gold", "bonds", "diamonds"];

  function spawnPlayerSession(ws, id, acc) {
    processDailyHouseRents();

    // Check if account is already online (tab replacement does not consume a new slot)
    let replacingExisting = false;
    for (const [oldId, oldP] of players.entries()) {
      if (oldP.accountKey === acc.nameLower) {
        replacingExisting = true;
        oldP.loggedOut = true;
        cancelAllRobberies(oldId);
        if (oldP.role === "police") leavePoliceDuty(oldP);
        exitCar(oldP, true); exitHeli(oldP, true);
        removePlayerCars(oldId); removePlayerHelis(oldId);
        syncAccountFromPlayer(oldP);
        players.delete(oldId);
        try { oldP.ws.close(4001, "Signed in from another tab"); } catch (e) {}
      }
    }

    // Enforce 50-player cap + 4 Reserved Police Slots!
    let autoSpawnPolice = false;
    if (!replacingExisting) {
      if (players.size >= MAX_ONLINE_PLAYERS) {
        sendJson(ws, { type: "auth_error", message: `Server is full (${MAX_ONLINE_PLAYERS}/${MAX_ONLINE_PLAYERS} players online).` });
        return;
      }
      const counts = getRoleCounts();
      const generalCount = players.size - counts.police;
      const maxGeneral = MAX_ONLINE_PLAYERS - RESERVED_POLICE_SLOTS; // 46
      if (generalCount >= maxGeneral) {
        if (counts.bandits > 0 && counts.police < counts.maxPolice && (acc.jailedUntil || 0) <= Date.now()) {
          autoSpawnPolice = true;
        } else {
          sendJson(ws, {
            type: "auth_error",
            message: `General city slots full (${generalCount}/${maxGeneral}). The final ${RESERVED_POLICE_SLOTS} slots are reserved for Police when Bandits are active.`
          });
          return;
        }
      }
    }

    const now = Date.now();
    const rentedHouses = Array.isArray(acc.rentedHouses) ? acc.rentedHouses.map((h) => ({ id: h.id, nextRentAt: h.nextRentAt })) : [];
    const stillJailed = (acc.jailedUntil || 0) > now;
    const spawn = stillJailed && world.policeStation?.jailCell
      ? { x: world.policeStation.jailCell.cx, y: world.policeStation.jailCell.cy }
      : findSafeSpawn(autoSpawnPolice ? "police" : "citizen", null, rentedHouses);

    const ownedWpns = [...acc.ownedWeapons];
    const defaultWpn = ownedWpns.length > 0 ? ownedWpns[0] : "none";
    const mags = makeFullMags(ownedWpns);
    const savedG = resolveAccountGang(acc.nameLower);

    const p = {
      id, ws, loggedOut: false, accountKey: acc.nameLower, name: acc.name,
      role: "citizen", gang: savedG ? savedG.name : null, color: "#e2e8f0",
      x: spawn.x, y: spawn.y, z: 0, angle: -Math.PI * 0.5, pitch: 0,
      hp: 100, maxHp: 100,
      armor: Math.max(0, Math.min(100, parseInt(acc.armor, 10) || 0)), maxArmor: 100,
      cash: acc.cash,
      ownedWeapons: ownedWpns,
      magAmmo: mags,
      reserveAmmo: normalizeAmmo(acc.reserveAmmo),
      ownedCars: [...acc.ownedCars],
      carFuel: normalizeCarMap(acc.carFuel, 100),
      carCooldowns: normalizeCarMap(acc.carCooldowns),
      carColors: normalizeCarColors(acc.carColors),
      meds: normalizeMeds(acc.meds),
      jerrycans: Math.max(0, Math.min(MAX_JERRYCANS, parseInt(acc.jerrycans, 10) || 0)),
      loot: normalizeLoot(acc.loot),
      houseStash: normalizeStash(acc.houseStash),
      rentedHouses,
      civilInv: null,
      policeJoinedAt: 0,
      demoteAt: 0,
      jailedUntil: stillJailed ? acc.jailedUntil : 0,
      strikes: acc.strikes || 0,
      lastStrikeAt: 0,
      smugglerHold: false,
      smugglerProgress: 0,
      inHouse: null, hx: HOUSE_ROOM.doorX, hy: HOUSE_ROOM.doorY - 24,
      weaponId: defaultWpn, ammo: WEAPONS[defaultWpn] ? (mags[defaultWpn] || 0) : 0,
      carId: null, heliId: null,
      reloadingUntil: 0, lastShotAt: 0, lastDamagedAt: 0, lastMedUseAt: 0, lastNoAmmoToastAt: 0,
      healEffects: [], downedUntil: 0, downedHp: 0, downedBy: null,
      deadUntil: 0, arrested: false, banditHoldStart: 0, moveSpeed: 0, lastInputSeq: 0,
      input: { up: false, down: false, left: false, right: false, brake: false, ascend: false, descend: false, steer: 0, camAngle: -Math.PI * 0.5, shooting: false, shotQueued: false }
    };

    players.set(id, p);
    if (autoSpawnPolice) enterPoliceDuty(p, now);
    ensureGameLoop();

    sendJson(ws, { type: "auth_ok", playerId: id, name: acc.name });
    sendPlayerMeta(p);
    if (autoSpawnPolice) {
      sendJson(ws, { type: "toast", text: "🚔 Entered via Reserved Police Slot! Full gear issued — restock at Police HQ Armory.", color: "#60a5fa" });
      broadcastFeed(`🚔 ${acc.name} entered via a Reserved Police Slot!`, "#60a5fa");
    } else if (stillJailed) {
      sendJson(ws, { type: "toast", text: `⛓ Serving remaining jail sentence (${Math.ceil((p.jailedUntil - now) / 1000)}s).`, color: "#f87171" });
    } else {
      broadcastFeed(`${acc.name} entered the city as a Citizen.`, "#cbd5e1");
    }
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
      playerId: id, season: currentSeason, seed: world.seed,
      tod: getTimeOfDay(), dayCycleMs: DAY_CYCLE_MS,
      weapons: WEAPONS, armors: ARMOR_ITEMS, ammoPacks: AMMO_PACKS,
      meds: MED_ITEMS, cars: CARS, lootCatalog: LOOT_ITEMS,
      jerrycan: { price: JERRYCAN_PRICE, liters: 5, fuelPct: JERRYCAN_FUEL_PCT, maxCarry: MAX_JERRYCANS },
      heliRentPerMin: HELI_RENT_PER_MIN,
      vaultCrackSeconds: VAULT_CRACK_SECONDS,
      storeRobSeconds: STORE_ROB_SECONDS,
      smugglerSellSeconds: SMUGGLER_SELL_SECONDS,
      penaltyJailSeconds: PENALTY_JAIL_SECONDS,
      maxHouses: MAX_RENTED_HOUSES,
      maxPlayers: MAX_ONLINE_PLAYERS,
      reservedPoliceSlots: RESERVED_POLICE_SLOTS,
      houseRoom: HOUSE_ROOM,
      freeCarRecoveryFee: FREE_CAR_RECOVERY_FEE,
      freeCarPaintFee: FREE_CAR_PAINT_FEE,
      maxGangMembers: MAX_GANG_MEMBERS,
      gangs: serializeGangs(),
      invites: allianceInvites,
      vaults: serializeVaults(),
      stores: serializeStores(),
      territories: territoryStates.map((ts) => ({ id: ts.id, o: ts.ownerGang, c: ts.color, p: Math.round(ts.progress), cg: ts.capturingGang })),
      counts: getRoleCounts()
    });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "ping") { sendJson(ws, { type: "pong", t: msg.t }); return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18);
        const password = String(msg.password || "").trim();
        if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Username must be at least 3 characters." }); return; }
        if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be between 4 and 32 characters." }); return; }
        const key = name.toLowerCase();
        if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "That username is already registered. Switch to Sign In." }); return; }

        const acc = {
          name, nameLower: key, passHash: hashPassword(key, password),
          cash: 750, armor: 0,
          ownedWeapons: ["pistol"],
          reserveAmmo: { pistol: 10, smg: 0, rifle: 0 },
          ownedCars: ["sedan"],
          carFuel: normalizeCarMap({}, 100), carCooldowns: {}, carColors: {},
          meds: { bandage: 1, painkiller: 0, serum: 0, medkit: 0 },
          jerrycans: 0, loot: normalizeLoot({}),
          houseStash: { weapons: [], meds: { bandage: 0, painkiller: 0, serum: 0, medkit: 0 }, jerrycans: 0, loot: normalizeLoot({}), ammo: normalizeAmmo({}) },
          rentedHouses: [], jailedUntil: 0, strikes: 0, savedGang: null
        };
        accounts.set(key, acc);
        markDirty(); saveStateNow();
        spawnPlayerSession(ws, id, acc);
        return;
      }

      if (msg.type === "login") {
        const name = sanitizeText(msg.name, 18);
        const password = String(msg.password || "").trim();
        const key = name.toLowerCase();
        const acc = accounts.get(key);
        if (!acc) { sendJson(ws, { type: "auth_error", message: "Account not found. Click Register to create one." }); return; }
        if (acc.passHash !== hashPassword(key, password)) { sendJson(ws, { type: "auth_error", message: "Incorrect password for this username." }); return; }
        spawnPlayerSession(ws, id, acc);
        return;
      }

      const p = players.get(id);
      if (!p) return;

      if (msg.type === "logout") { handlePlayerLeave(p, true, "manual"); return; }

      if (msg.type === "input") {
        p.input.up = Boolean(msg.up); p.input.down = Boolean(msg.down);
        p.input.left = Boolean(msg.left); p.input.right = Boolean(msg.right);
        p.input.brake = Boolean(msg.brake); p.input.ascend = Boolean(msg.ascend); p.input.descend = Boolean(msg.descend);
        if (typeof msg.seq === "number" && Number.isFinite(msg.seq)) p.lastInputSeq = msg.seq;
        if (typeof msg.steer === "number" && Number.isFinite(msg.steer)) p.input.steer = Math.max(-1, Math.min(1, msg.steer));
        if (typeof msg.camAngle === "number" && Number.isFinite(msg.camAngle)) p.input.camAngle = msg.camAngle;
        if (!p.carId && !p.heliId && typeof msg.angle === "number" && Number.isFinite(msg.angle)) p.angle = msg.angle;
        if (typeof msg.pitch === "number" && Number.isFinite(msg.pitch)) p.pitch = Math.max(-1.25, Math.min(1.25, msg.pitch));
        const wantShoot = Boolean(msg.shooting);
        if (wantShoot && !p.input.shooting) p.input.shotQueued = true;
        p.input.shooting = wantShoot;
        return;
      }

      // Block all gameplay actions while locked inside the Jail Cell
      if (p.jailedUntil > Date.now()) {
        sendJson(ws, { type: "toast", text: `⛓ You are in Jail (${Math.ceil((p.jailedUntil - Date.now()) / 1000)}s left).`, color: "#f87171" });
        return;
      }

      // POLICE HQ ARMORY LOCKER RESTOCK (FREE FOR ON-DUTY POLICE)
      if (msg.type === "police_armory") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role !== "police") { sendJson(ws, { type: "toast", text: "Only on-duty Police officers can use the Armory Locker!", color: "#60a5fa" }); return; }
        if (!isNearPoliceArmory(p)) { sendJson(ws, { type: "toast", text: "Walk up to the Police Armory Locker inside Police HQ.", color: "#60a5fa" }); return; }
        const curWpn = p.weaponId;
        givePoliceDutyLoadout(p);
        if (WEAPONS[curWpn]) { p.weaponId = curWpn; p.ammo = p.magAmmo[curWpn]; }
        sendJson(ws, { type: "sfx_me", k: "reload" });
        sendJson(ws, { type: "toast", text: "🚔 Police Armory restocked: Full ammo, magazines, 100% Armor & duty meds!", color: "#60a5fa" });
      }

      // BANK VAULT CRACKING
      else if (msg.type === "vault_hold") {
        if (!msg.active) { cancelAllRobberies(p.id); return; }
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role !== "bandit") { sendJson(ws, { type: "toast", text: "Only Bandits can rob the City Bank vaults!", color: "#f87171" }); return; }
        const vault = findNearbyVault(p);
        if (!vault) return;
        const now = Date.now();
        if (vault.lootedUntil > now) { sendJson(ws, { type: "toast", text: `${vault.name} is empty! Restocks in ${Math.ceil((vault.lootedUntil - now) / 1000)}s.`, color: "#f5b319" }); return; }
        if (vault.crackerId && vault.crackerId !== p.id) { sendJson(ws, { type: "toast", text: "Another robber is already cracking this vault!", color: "#f5b319" }); return; }
        if (vault.crackerId !== p.id) {
          cancelAllRobberies(p.id);
          vault.crackerId = p.id; vault.progress = 0; vaultDirty = true;
          if (now - lastBankAlarmAt > 15000) {
            lastBankAlarmAt = now;
            pushSfx("arrest", vault.x, vault.y);
            broadcastJson({ type: "bank_alert", text: "🚨 BANK ROBBERY IN PROGRESS AT TOKYO CENTRAL RESERVE BANK (NORTH ISLAND)!" });
            broadcastFeed("🚨 ALERT: Tokyo Central Reserve Bank is being robbed on the North Island!", "#ef4444");
          }
          notifyAllPolice(`🚨 DISPATCH: Robbery in progress at City Bank (${vault.name})! Follow the red diamond pin!`);
        }
      }

      // ROBBABLE STORE (JEWELRY / ELECTRONICS — ALERTS POLICE WITH LIVE PIN!)
      else if (msg.type === "store_hold") {
        if (!msg.active) { cancelAllRobberies(p.id); return; }
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role !== "bandit") { sendJson(ws, { type: "toast", text: "Only Bandits can rob Jewelry & Electronics stores!", color: "#f87171" }); return; }
        const st = findNearbyRobStore(p);
        if (!st) return;
        const now = Date.now();
        if (st.robbedUntil > now) { sendJson(ws, { type: "toast", text: `${st.name} was already hit! Restocks in ${Math.ceil((st.robbedUntil - now) / 1000)}s.`, color: "#f5b319" }); return; }
        if (st.robberId && st.robberId !== p.id) { sendJson(ws, { type: "toast", text: "Someone is already robbing this store!", color: "#f5b319" }); return; }
        if (st.robberId !== p.id) {
          cancelAllRobberies(p.id);
          st.robberId = p.id; st.progress = 0; storeDirty = true;
          pushSfx("arrest", st.x, st.y);
          notifyAllPolice(`🚨 DISPATCH: Robbery in progress at ${st.name}! Follow the red diamond pin!`);
        }
      }

      // SMUGGLER HOLD-TO-SELL (BANDITS ONLY, NO ALARM!)
      else if (msg.type === "smuggler_hold") {
        if (!msg.active) {
          p.smugglerHold = false; p.smugglerProgress = 0;
          return;
        }
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role !== "bandit") {
          sendJson(ws, { type: "toast", text: "Only Bandits can sell stolen goods to Smugglers! Hold [F] 5s to become a Bandit.", color: "#f87171" });
          return;
        }
        const sm = findNearbySmuggler(p);
        if (!sm) { sendJson(ws, { type: "toast", text: "Stand next to a Smuggler (☠$) to fence stolen loot.", color: "#f87171" }); return; }
        const hasAnyLoot = LOOT_ORDER.some((k) => (p.loot[k] || 0) > 0);
        if (!hasAnyLoot) {
          sendJson(ws, { type: "toast", text: "You have no stolen valuables to sell!", color: "#f5b319" });
          return;
        }
        if (!p.smugglerHold) {
          cancelAllRobberies(p.id);
          p.smugglerHold = true;
          p.smugglerProgress = 0;
        }
      }

      // HELICOPTER RENTAL ($2,000/min) & RETURN
      else if (msg.type === "rent_heli") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        const hp = findNearbyHelipad(p.x, p.y);
        if (!hp) { sendJson(ws, { type: "toast", text: "Stand on a Helipad (H) to rent a helicopter.", color: "#f87171" }); return; }
        if (findPlayerRentedHeli(p.id)) { sendJson(ws, { type: "toast", text: "You already have a rented helicopter! Return it at any Helipad first.", color: "#f5b319" }); return; }
        if (p.cash < HELI_RENT_PER_MIN) { sendJson(ws, { type: "toast", text: `Not enough cash ($${HELI_RENT_PER_MIN}/min) to rent a helicopter.`, color: "#f87171" }); return; }

        const now = Date.now();
        p.cash -= HELI_RENT_PER_MIN;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        applyTerritorySpendingTax(p.accountKey, p.gang, hp.territoryId, HELI_RENT_PER_MIN, "Helicopter Rent", HELI_TERRITORY_TAX_PCT);

        const hid = String(nextHeliId++);
        const heliColor = p.role === "police" ? "#1d4ed8" : (p.gang ? p.color : "#38bdf8");
        helicopters.set(hid, {
          id: hid, ownerId: p.id, ownerAccountKey: p.accountKey, pilotId: p.id,
          x: hp.x, y: hp.y, z: 0, angle: p.angle, vx: 0, vy: 0, vz: 0,
          hp: HELI_MAX_HP, maxHp: HELI_MAX_HP, color: heliColor,
          rentedTerritoryId: hp.territoryId, nextBillAt: now + HELI_BILL_INTERVAL_MS
        });
        p.heliId = hid; p.x = hp.x; p.y = hp.y; p.z = 0; p.banditHoldStart = 0;
        pushSfx("door", hp.x, hp.y);
        sendJson(ws, { type: "toast", text: `🚁 Helicopter rented ($${HELI_RENT_PER_MIN}/min)! [Space] Up • [C] Down • Return at Helipad [E].`, color: "#38bdf8" });
      }

      else if (msg.type === "return_heli") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        const heli = findPlayerRentedHeli(p.id);
        if (!heli) { sendJson(ws, { type: "toast", text: "You don't have a rented helicopter.", color: "#f5b319" }); return; }
        const hp = findNearbyHelipad(heli.x, heli.y, HELIPAD_INTERACT_DIST + 20);
        if (!hp) { sendJson(ws, { type: "toast", text: "Bring your helicopter onto any Helipad (H) to return it!", color: "#f87171" }); return; }
        if (heli.z > 28) { sendJson(ws, { type: "toast", text: "Land the helicopter on the helipad before returning it (Hold [C]).", color: "#f5b319" }); return; }
        if (p.heliId === heli.id) { p.heliId = null; p.z = 0; p.x = hp.x; p.y = hp.y; resolveCircleBuildings(p, PLAYER_RADIUS); }
        helicopters.delete(heli.id);
        pushSfx("door", hp.x, hp.y);
        sendJson(ws, { type: "toast", text: `🚁 Helicopter returned at ${hp.name}! Rental billing stopped.`, color: "#4ade80" });
      }

      else if (msg.type === "bandit_hold") {
        if (p.role !== "citizen" || p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse || isInsidePoliceStation(p)) { p.banditHoldStart = 0; return; }
        if (msg.active) { if (p.banditHoldStart === 0) p.banditHoldStart = Date.now(); } else p.banditHoldStart = 0;
      }

      else if (msg.type === "toggle_police") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (!isInsidePoliceStation(p)) { sendJson(ws, { type: "toast", text: "Step inside Police HQ first.", color: "#60a5fa" }); return; }
        if (p.role === "bandit") { sendJson(ws, { type: "toast", text: "Bandits cannot join the Police force!", color: "#f87171" }); return; }
        if (p.role === "police") {
          leavePoliceDuty(p, "👮 You went off duty (Citizen). Your civil inventory was restored.");
          broadcastFeed(`👮 ${p.name} went off duty (now a Citizen).`, "#94a3b8");
          return;
        }
        const counts = getRoleCounts();
        if (counts.police >= counts.maxPolice) {
          sendJson(ws, {
            type: "toast",
            text: counts.bandits === 0
              ? "No Bandits online yet! 4 Police slots unlock as soon as 1 Bandit joins the streets."
              : `Police slots full (${counts.police}/${counts.maxPolice}). Limit: 4 officers per 10 online bandits.`,
            color: "#f87171"
          });
          return;
        }
        enterPoliceDuty(p, Date.now());
        broadcastFeed(`🚔 ${p.name} joined the POLICE! (${counts.police + 1}/${counts.maxPolice})`, "#60a5fa");
        sendJson(ws, { type: "toast", text: "🚔 On Police Duty! Full vest & all weapons issued. Restock ammo at the HQ Armory Locker [E].", color: "#60a5fa" });
      }

      else if (msg.type === "revive_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        const downedTarget = findNearestDownedPlayer(p);
        if (downedTarget) {
          if (!canHealOrRevive(p.role, downedTarget.role)) {
            sendJson(ws, { type: "toast", text: p.role === "bandit" ? "Bandits can only revive Bandits!" : p.role === "citizen" ? "Citizens can only revive Citizens!" : "Police can only revive Citizens & Police!", color: "#f87171" });
            return;
          }
          downedTarget.downedUntil = 0; downedTarget.downedHp = 0; downedTarget.downedBy = null; downedTarget.hp = 35;
          pushSfx("revive", downedTarget.x, downedTarget.y);
          sendJson(downedTarget.ws, { type: "toast", text: `💚 ${p.name} revived you!`, color: "#4ade80" });
          broadcastFeed(`💚 ${p.name} revived ${downedTarget.name}!`, "#4ade80");
          return;
        }
        const injured = findNearestInjuredPlayer(p);
        if (injured) {
          if (!canHealOrRevive(p.role, injured.role)) { sendJson(ws, { type: "toast", text: "You cannot heal that player's class.", color: "#f87171" }); return; }
          if ((p.meds.bandage || 0) <= 0) { sendJson(ws, { type: "toast", text: "You need a Bandage in your inventory to heal another player.", color: "#f5b319" }); return; }
          p.meds.bandage--; injured.hp = Math.min(injured.maxHp, injured.hp + 25);
          syncAccountFromPlayer(p); pushSfx("med", injured.x, injured.y);
          sendJson(ws, { type: "toast", text: `🩹 You bandaged ${injured.name} (+25 HP).`, color: "#4ade80" });
          sendJson(injured.ws, { type: "toast", text: `🩹 ${p.name} bandaged you (+25 HP)!`, color: "#4ade80" });
        }
      }

      else if (msg.type === "arrest_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role !== "police") { sendJson(ws, { type: "toast", text: "Only Police officers can arrest suspects!", color: "#f87171" }); return; }
        const suspect = findNearestDownedPlayer(p, (t) => t.role === "bandit");
        if (!suspect) { sendJson(ws, { type: "toast", text: "No downed Bandit nearby to arrest.", color: "#93c5fd" }); return; }

        cancelAllRobberies(suspect.id);
        clearCarriedInventory(suspect);
        suspect.downedUntil = 0; suspect.downedHp = 0; suspect.downedBy = null;
        suspect.hp = 0; suspect.healEffects = [];
        suspect.arrested = true;
        suspect.deadUntil = Date.now() + JAIL_RESPAWN_SECONDS * 1000;
        syncAccountFromPlayer(suspect);

        p.cash += ARREST_BOUNTY;
        syncAccountFromPlayer(p);
        pushSfx("arrest", suspect.x, suspect.y);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚔 Arrested ${suspect.name} & confiscated all gear! (+$${ARREST_BOUNTY} bounty)`, color: "#60a5fa" });
        sendJson(suspect.ws, { type: "toast", text: `🚔 Arrested by Officer ${p.name}! All carried inventory & stolen loot were confiscated.`, color: "#ef4444" });
        broadcastFeed(`🚔 Officer ${p.name} arrested ${suspect.name} (+$${ARREST_BOUNTY})!`, "#60a5fa");
      }

      else if (msg.type === "finish_player") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role === "citizen") { sendJson(ws, { type: "toast", text: "Citizens cannot execute players.", color: "#f87171" }); return; }
        const target = findNearestDownedPlayer(p, (t) => {
          if (p.role === "police" && t.role === "police") return false;
          if (p.role === "bandit" && t.role === "bandit" && p.gang && t.gang && areAllied(p.gang, t.gang)) return false;
          return true;
        });
        if (!target) return;
        eliminateDownedPlayer(target, p, Date.now());
      }

      else if (msg.type === "toggle_car" || msg.type === "toggle_heli") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse) return;
        if (p.heliId) exitHeli(p);
        else if (p.carId) exitCar(p);
        else tryEnterVehicle(p);
      }

      else if (msg.type === "spawn_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        const pk = findNearbyParking(p);
        if (!pk) { sendJson(ws, { type: "toast", text: "Go to a Parking Lot (P) to spawn a vehicle.", color: "#f87171" }); return; }
        let modelId = String(msg.modelId || "");
        if (p.role === "police") modelId = "police_cruiser";
        else if (!p.ownedCars.includes(modelId) || !CARS[modelId] || CARS[modelId].policeOnly) {
          sendJson(ws, { type: "toast", text: "You do not own this car.", color: "#f87171" }); return;
        }
        const now = Date.now(), cdUntil = p.carCooldowns[modelId] || 0;
        if (cdUntil > now) {
          const fee = getCarRecoveryFee(modelId);
          if (msg.payRecovery) {
            if (p.cash < fee) { sendJson(ws, { type: "toast", text: `Not enough cash ($${fee}) for instant recovery.`, color: "#f87171" }); return; }
            p.cash -= fee; delete p.carCooldowns[modelId]; p.carFuel[modelId] = 100;
            syncAccountFromPlayer(p); sendJson(ws, { type: "sfx_me", k: "cash" });
            applyTerritorySpendingTax(p.accountKey, p.gang, pk.territoryId, fee, "vehicle recovery");
          } else {
            sendJson(ws, { type: "toast", text: `Vehicle destroyed! Wait ${Math.ceil((cdUntil - now) / 1000)}s or click Recover ($${fee}).`, color: "#f5b319" });
            sendPlayerMeta(p); return;
          }
        }
        const spec = CARS[modelId];
        removePlayerCars(p.id);
        let sx = pk.spawnX, sy = pk.spawnY;
        for (let tries = 0; tries < 5; tries++) {
          let busy = false;
          for (const other of cars.values()) if (Math.hypot(other.x - sx, other.y - sy) < 48) { busy = true; break; }
          if (!busy) break;
          sx = pk.x + 30 + Math.random() * Math.max(10, pk.w - 60);
          sy = pk.y + 24 + Math.random() * Math.max(10, pk.h - 48);
        }
        const savedFuel = p.carFuel[spec.id] !== undefined ? p.carFuel[spec.id] : 100;
        const customColor = (!spec.policeOnly && p.carColors[spec.id]) ? p.carColors[spec.id] : spec.color;
        const cid = String(nextCarId++);
        cars.set(cid, {
          id: cid, ownerId: p.id, ownerAccountKey: p.accountKey, modelId: spec.id, name: spec.name,
          x: sx, y: sy, angle: pk.spawnAngle || 0, speed: 0, steerVal: 0, onGrass: false,
          fuel: Math.max(0, Math.min(100, savedFuel)), emptyWarned: savedFuel <= 0.05,
          hp: spec.maxHp, maxHp: spec.maxHp, color: customColor,
          isPolice: Boolean(spec.policeOnly), driverId: null, lastUsedAt: now
        });
        sendPlayerMeta(p); pushSfx("door", sx, sy);
        sendJson(ws, { type: "toast", text: `${spec.policeOnly ? "🚔 Police Cruiser" : "🚗 " + spec.name} spawned! Press [F] nearby to drive.`, color: spec.policeOnly ? "#60a5fa" : "#4ade80" });
      }

      else if (msg.type === "refuel_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse || p.heliId) return;
        const gs = findNearbyGasStation(p);
        if (!gs) { sendJson(ws, { type: "toast", text: "Pull into a Gas Station fuel bay to refuel.", color: "#f87171" }); return; }
        const car = findPlayerActiveCar(p);
        if (!car) { sendJson(ws, { type: "toast", text: "Bring your vehicle to the Gas Station.", color: "#f5b319" }); return; }
        const missing = 100 - car.fuel;
        if (missing < 2) { sendJson(ws, { type: "toast", text: "Your fuel tank is already full!", color: "#f5b319" }); return; }
        const cost = Math.max(20, Math.ceil(missing * FUEL_PRICE_PER_UNIT));
        if (p.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) to refuel.`, color: "#f87171" }); return; }
        p.cash -= cost; car.fuel = 100; car.emptyWarned = false;
        if (car.ownerId === p.id) p.carFuel[car.modelId] = 100;
        syncAccountFromPlayer(p); sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `⛽ Tank refueled to 100% (-$${cost}).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, gs.territoryId, cost, "Gas Station");
      }

      else if (msg.type === "buy_jerrycan") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse || p.heliId) return;
        const gs = findNearbyGasStation(p);
        if (!gs) { sendJson(ws, { type: "toast", text: "Visit a Gas Station to buy a 5L Jerrycan.", color: "#f87171" }); return; }
        if (p.jerrycans >= MAX_JERRYCANS) { sendJson(ws, { type: "toast", text: `Max ${MAX_JERRYCANS} Jerrycans carried.`, color: "#f5b319" }); return; }
        if (p.cash < JERRYCAN_PRICE) { sendJson(ws, { type: "toast", text: `Not enough cash ($${JERRYCAN_PRICE}).`, color: "#f87171" }); return; }
        p.cash -= JERRYCAN_PRICE; p.jerrycans++;
        syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `⛽ Bought 5L Jerrycan (${p.jerrycans}/${MAX_JERRYCANS}).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, gs.territoryId, JERRYCAN_PRICE, "Gas Station");
      }

      else if (msg.type === "use_jerrycan") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse || p.heliId) return;
        if (p.jerrycans <= 0) { sendJson(ws, { type: "toast", text: "You have no 5L Jerrycans.", color: "#f87171" }); return; }
        let car = findPlayerActiveCar(p);
        if (!car) {
          let bestDist = 75;
          for (const c of cars.values()) { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d <= bestDist) { bestDist = d; car = c; } }
        }
        if (!car) { sendJson(ws, { type: "toast", text: "Stand closer to a vehicle to pour your 5L Jerrycan!", color: "#f5b319" }); return; }
        if (car.fuel >= 99) { sendJson(ws, { type: "toast", text: "That vehicle's fuel tank is already full!", color: "#f5b319" }); return; }
        p.jerrycans--; car.fuel = Math.min(100, car.fuel + JERRYCAN_FUEL_PCT); car.emptyWarned = false;
        if (car.ownerId === p.id) p.carFuel[car.modelId] = car.fuel;
        syncAccountFromPlayer(p); sendPlayerMeta(p); pushSfx("med", car.x, car.y);
        sendJson(ws, { type: "toast", text: `⛽ Poured 5L Jerrycan (+${JERRYCAN_FUEL_PCT}% fuel → ${Math.round(car.fuel)}%).`, color: "#4ade80" });
      }

      else if (msg.type === "repair_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse || p.heliId) return;
        const mc = findNearbyMechanic(p);
        if (!mc) { sendJson(ws, { type: "toast", text: "Pull into a Mechanic bay to repair.", color: "#f87171" }); return; }
        const car = findPlayerActiveCar(p);
        if (!car) { sendJson(ws, { type: "toast", text: "Bring your vehicle to the Mechanic.", color: "#f5b319" }); return; }
        const missingHp = car.maxHp - car.hp;
        if (missingHp <= 0) { sendJson(ws, { type: "toast", text: "Your vehicle is already at 100% durability!", color: "#f5b319" }); return; }
        const cost = Math.max(30, Math.ceil(missingHp * REPAIR_PRICE_PER_HP));
        if (p.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) for repairs.`, color: "#f87171" }); return; }
        p.cash -= cost; car.hp = car.maxHp; syncAccountFromPlayer(p);
        sendJson(ws, { type: "sfx_me", k: "reload" });
        sendJson(ws, { type: "toast", text: `🔧 Vehicle repaired to ${car.maxHp} HP (-$${cost}).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, mc.territoryId, cost, "Mechanic Shop");
      }

      else if (msg.type === "paint_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.inHouse || p.heliId) return;
        const mc = findNearbyMechanic(p);
        if (!mc) { sendJson(ws, { type: "toast", text: "Pull into a Mechanic bay to paint.", color: "#f87171" }); return; }
        const car = findPlayerActiveCar(p);
        if (!car) { sendJson(ws, { type: "toast", text: "Bring your vehicle to the Mechanic.", color: "#f5b319" }); return; }
        if (car.isPolice) { sendJson(ws, { type: "toast", text: "Police Cruisers cannot be repainted.", color: "#60a5fa" }); return; }
        if (car.ownerId !== p.id) { sendJson(ws, { type: "toast", text: "You can only repaint your own vehicle.", color: "#f87171" }); return; }
        const safeColor = sanitizeHexColor(msg.color);
        if (!safeColor) { sendJson(ws, { type: "toast", text: "Invalid paint color.", color: "#f87171" }); return; }
        const cost = getCarPaintFee(car.modelId);
        if (p.cash < cost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${cost}) to repaint your ${car.name}.`, color: "#f87171" }); return; }
        p.cash -= cost; car.color = safeColor; p.carColors[car.modelId] = safeColor;
        syncAccountFromPlayer(p); sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🎨 Repainted ${car.name} (-$${cost})!`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, mc.territoryId, cost, "Mechanic Paint");
      }

      else if (msg.type === "buy_car") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        const dlr = findNearbyDealership(p);
        if (!dlr) { sendJson(ws, { type: "toast", text: "Visit a Dealership (cyan) to buy cars.", color: "#f87171" }); return; }
        const spec = CARS[msg.modelId];
        if (!spec || spec.policeOnly) return;
        if (p.ownedCars.includes(spec.id)) { sendJson(ws, { type: "toast", text: `You already own the ${spec.name}.`, color: "#f5b319" }); return; }
        if (p.cash < spec.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${spec.price}).`, color: "#f87171" }); return; }
        p.cash -= spec.price; p.ownedCars.push(spec.id); p.carFuel[spec.id] = 100;
        syncAccountFromPlayer(p); sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🚗 Bought ${spec.name}! Spawn it at any Parking Lot (P).`, color: "#22d3ee" });
        applyTerritorySpendingTax(p.accountKey, p.gang, dlr.territoryId, spec.price, "Dealership");
      }

      else if (msg.type === "buy_med") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role === "police") { sendJson(ws, { type: "toast", text: "Officers restock duty meds for free at the Police HQ Armory!", color: "#60a5fa" }); return; }
        const ph = findNearbyPharmacy(p);
        if (!ph) { sendJson(ws, { type: "toast", text: "Visit a Pharmacy (+) to buy meds.", color: "#f87171" }); return; }
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if (p.cash < item.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${item.price}).`, color: "#f87171" }); return; }
        if ((p.meds[item.id] || 0) >= 20) { sendJson(ws, { type: "toast", text: "Max 20 units carried.", color: "#f5b319" }); return; }
        p.cash -= item.price; p.meds[item.id] = (p.meds[item.id] || 0) + 1;
        syncAccountFromPlayer(p); sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `💊 Bought ${item.name}! Press [SHIFT] to use.`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, ph.territoryId, item.price, "Pharmacy");
      }

      else if (msg.type === "use_med") {
        if (p.deadUntil > 0 || p.downedUntil > 0) return;
        const item = MED_ITEMS[msg.itemId];
        if (!item) return;
        if ((p.meds[item.id] || 0) <= 0) { sendJson(ws, { type: "toast", text: `You have no ${item.name}.`, color: "#f87171" }); return; }
        if (p.hp >= p.maxHp) { sendJson(ws, { type: "toast", text: "Health is already full (100/100).", color: "#f5b319" }); return; }
        const now = Date.now();
        if (now - p.lastMedUseAt < item.cooldownMs) {
          sendJson(ws, { type: "toast", text: `Wait ${((item.cooldownMs - (now - p.lastMedUseAt)) / 1000).toFixed(1)}s before using another med.`, color: "#f5b319" });
          return;
        }
        p.meds[item.id]--; p.lastMedUseAt = now;
        sendJson(ws, { type: "sfx_me", k: "med" });
        if (item.kind === "instant") {
          p.hp = Math.min(p.maxHp, p.hp + item.heal);
          sendJson(ws, { type: "toast", text: `🩹 Used ${item.name} (+${item.heal} HP).`, color: "#4ade80" });
        } else {
          p.healEffects.push({ ratePerSec: item.ratePerSec, endsAt: now + item.durationSec * 1000 });
          sendJson(ws, { type: "toast", text: `💊 Used ${item.name} (+${item.ratePerSec} HP/s for ${item.durationSec}s).`, color: "#34d399" });
        }
        syncAccountFromPlayer(p);
      }

      else if (msg.type === "rent_house") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        const h = findNearbyHouse(p);
        if (!h) { sendJson(ws, { type: "toast", text: "Stand near a house in a residential district to rent it.", color: "#f87171" }); return; }
        if (p.rentedHouses.some((rh) => rh.id === h.id)) { sendJson(ws, { type: "toast", text: "You already rent this house! Press [E] to enter.", color: "#4ade80" }); return; }
        if (p.rentedHouses.length >= MAX_RENTED_HOUSES) { sendJson(ws, { type: "toast", text: `You already own ${MAX_RENTED_HOUSES}/${MAX_RENTED_HOUSES} houses! Abandon one in Inventory [SHIFT].`, color: "#f5b319" }); return; }
        const existingRental = houseRentals.get(h.id);
        if (existingRental && existingRental.ownerKey !== p.accountKey) { sendJson(ws, { type: "toast", text: `This house is already rented by ${existingRental.ownerName}.`, color: "#f87171" }); return; }
        const rentCost = h.dailyRent || h.rentPrice || 220;
        if (p.cash < rentCost) { sendJson(ws, { type: "toast", text: `Not enough cash ($${rentCost}/day) to rent this house.`, color: "#f87171" }); return; }
        p.cash -= rentCost;
        p.rentedHouses.push({ id: h.id, nextRentAt: Date.now() + DAY_MS });
        houseRentals.set(h.id, { ownerKey: p.accountKey, ownerName: p.name });
        syncAccountFromPlayer(p); sendPlayerMeta(p);
        sendJson(ws, { type: "sfx_me", k: "cash" });
        sendJson(ws, { type: "toast", text: `🏠 Rented house (${p.rentedHouses.length}/${MAX_RENTED_HOUSES}) in ${h.districtName} ($${rentCost}/day).`, color: "#4ade80" });
        applyTerritorySpendingTax(p.accountKey, p.gang, h.territoryId, rentCost, "house rent");
      }

      else if (msg.type === "abandon_house") {
        if (p.deadUntil > 0 || p.downedUntil > 0) return;
        let targetId = String(msg.houseId || "");
        if (!targetId) {
          if (p.inHouse) targetId = p.inHouse;
          else { const nearH = findNearbyHouse(p); if (nearH && p.rentedHouses.some((rh) => rh.id === nearH.id)) targetId = nearH.id; }
        }
        const idx = p.rentedHouses.findIndex((rh) => rh.id === targetId);
        if (idx === -1) { sendJson(ws, { type: "toast", text: "You do not rent that house.", color: "#f87171" }); return; }
        const houseObj = housesById.get(targetId);
        p.rentedHouses.splice(idx, 1);
        if (houseRentals.get(targetId)?.ownerKey === p.accountKey) houseRentals.delete(targetId);
        if (p.inHouse === targetId) {
          p.inHouse = null;
          if (houseObj) { p.x = houseObj.cx; p.y = houseObj.y + houseObj.h + 24; resolveCircleBuildings(p, PLAYER_RADIUS); }
        }
        syncAccountFromPlayer(p); sendPlayerMeta(p); sendJson(ws, { type: "sfx_me", k: "door" });
        sendJson(ws, { type: "toast", text: `🏠 Abandoned house in ${houseObj ? houseObj.districtName : "district"}.`, color: "#f5b319" });
      }

      else if (msg.type === "enter_house") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role === "police") { sendJson(ws, { type: "toast", text: "Go off duty at Police HQ before entering your private house.", color: "#60a5fa" }); return; }
        const h = findNearbyHouse(p);
        if (!h || !p.rentedHouses.some((rh) => rh.id === h.id)) { sendJson(ws, { type: "toast", text: "You can only enter your own rented house.", color: "#f87171" }); return; }
        p.inHouse = h.id; p.hx = HOUSE_ROOM.doorX; p.hy = HOUSE_ROOM.doorY - 26; p.banditHoldStart = 0;
        sendJson(ws, { type: "sfx_me", k: "door" }); sendPlayerMeta(p);
      }

      else if (msg.type === "exit_house") {
        if (!p.inHouse) return;
        const h = housesById.get(p.inHouse);
        p.inHouse = null;
        if (h) { p.x = h.cx; p.y = h.y + h.h + 24; resolveCircleBuildings(p, PLAYER_RADIUS); }
        sendJson(ws, { type: "sfx_me", k: "door" });
      }

      else if (msg.type === "stash_transfer") {
        if (!p.inHouse || p.deadUntil > 0 || p.downedUntil > 0 || p.role === "police") return;
        if (Math.hypot(p.hx - HOUSE_ROOM.stashX, p.hy - HOUSE_ROOM.stashY) > 105) {
          sendJson(ws, { type: "toast", text: "Walk closer to the Storage Chest inside your house.", color: "#f5b319" }); return;
        }
        const dir = msg.direction, kind = msg.kind, itemId = String(msg.itemId || "");

        if (kind === "weapon" && WEAPONS[itemId]) {
          if (dir === "deposit") {
            if (!p.ownedWeapons.includes(itemId)) return;
            p.ownedWeapons = p.ownedWeapons.filter((w) => w !== itemId);
            if (!p.houseStash.weapons.includes(itemId)) p.houseStash.weapons.push(itemId);
            if (p.weaponId === itemId) {
              p.weaponId = p.ownedWeapons.length > 0 ? p.ownedWeapons[0] : "none";
              p.ammo = WEAPONS[p.weaponId] ? (p.magAmmo[p.weaponId] || 0) : 0; p.reloadingUntil = 0;
            }
            sendJson(ws, { type: "toast", text: `📦 Stored ${WEAPONS[itemId].name}.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            if (!p.houseStash.weapons.includes(itemId)) return;
            p.houseStash.weapons = p.houseStash.weapons.filter((w) => w !== itemId);
            if (!p.ownedWeapons.includes(itemId)) p.ownedWeapons.push(itemId);
            if (p.weaponId === "none") { p.weaponId = itemId; p.ammo = p.magAmmo[itemId] || 0; }
            sendJson(ws, { type: "toast", text: `🎒 Withdrew ${WEAPONS[itemId].name}.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p); sendPlayerMeta(p);
        } else if (kind === "ammo" && ["pistol", "smg", "rifle"].includes(itemId)) {
          const packSize = itemId === "pistol" ? 5 : itemId === "smg" ? 15 : 30;
          if (dir === "deposit") {
            const take = Math.min(packSize, p.reserveAmmo[itemId] || 0);
            if (take <= 0) return;
            p.reserveAmmo[itemId] -= take;
            p.houseStash.ammo[itemId] = (p.houseStash.ammo[itemId] || 0) + take;
            sendJson(ws, { type: "toast", text: `📦 Stored ${take}x ${itemId.toUpperCase()} ammo.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            const take = Math.min(packSize, p.houseStash.ammo[itemId] || 0);
            if (take <= 0) return;
            p.houseStash.ammo[itemId] -= take;
            p.reserveAmmo[itemId] = (p.reserveAmmo[itemId] || 0) + take;
            sendJson(ws, { type: "toast", text: `🎒 Withdrew ${take}x ${itemId.toUpperCase()} ammo.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p); sendPlayerMeta(p);
        } else if (kind === "med" && MED_ITEMS[itemId]) {
          if (dir === "deposit") {
            if ((p.meds[itemId] || 0) <= 0) return;
            p.meds[itemId]--; p.houseStash.meds[itemId] = (p.houseStash.meds[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `📦 Stored 1x ${MED_ITEMS[itemId].name}.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            if ((p.houseStash.meds[itemId] || 0) <= 0) return;
            if ((p.meds[itemId] || 0) >= 20) { sendJson(ws, { type: "toast", text: "Inventory full (max 20).", color: "#f5b319" }); return; }
            p.houseStash.meds[itemId]--; p.meds[itemId] = (p.meds[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `🎒 Withdrew 1x ${MED_ITEMS[itemId].name}.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p); sendPlayerMeta(p);
        } else if (kind === "jerrycan") {
          if (dir === "deposit") {
            if (p.jerrycans <= 0) return;
            p.jerrycans--; p.houseStash.jerrycans = (p.houseStash.jerrycans || 0) + 1;
            sendJson(ws, { type: "toast", text: "📦 Stored 1x 5L Jerrycan.", color: "#4ade80" });
          } else if (dir === "withdraw") {
            if ((p.houseStash.jerrycans || 0) <= 0) return;
            if (p.jerrycans >= MAX_JERRYCANS) { sendJson(ws, { type: "toast", text: `Max ${MAX_JERRYCANS} Jerrycans carried.`, color: "#f5b319" }); return; }
            p.houseStash.jerrycans--; p.jerrycans++;
            sendJson(ws, { type: "toast", text: "🎒 Withdrew 1x 5L Jerrycan.", color: "#4ade80" });
          }
          syncAccountFromPlayer(p); sendPlayerMeta(p);
        } else if (kind === "loot" && LOOT_ITEMS[itemId]) {
          if (dir === "deposit") {
            if ((p.loot[itemId] || 0) <= 0) return;
            p.loot[itemId]--; p.houseStash.loot[itemId] = (p.houseStash.loot[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `📦 Stored 1x ${LOOT_ITEMS[itemId].name}.`, color: "#4ade80" });
          } else if (dir === "withdraw") {
            if ((p.houseStash.loot[itemId] || 0) <= 0) return;
            p.houseStash.loot[itemId]--; p.loot[itemId] = (p.loot[itemId] || 0) + 1;
            sendJson(ws, { type: "toast", text: `🎒 Withdrew 1x ${LOOT_ITEMS[itemId].name}.`, color: "#4ade80" });
          }
          syncAccountFromPlayer(p); sendPlayerMeta(p);
        }
      }

      else if (msg.type === "reload") {
        startReload(p, Date.now());
      }

      else if (msg.type === "equip") {
        if (p.deadUntil > 0 || p.downedUntil > 0) return;
        if (p.role === "citizen") { sendJson(ws, { type: "toast", text: "Citizens cannot equip weapons. Hold [F] 5s or join Police.", color: "#f5b319" }); return; }
        if (p.ownedWeapons.includes(msg.weaponId) && WEAPONS[msg.weaponId]) {
          p.weaponId = msg.weaponId;
          p.ammo = p.magAmmo[msg.weaponId] || 0;
          p.reloadingUntil = 0;
          sendJson(ws, { type: "sfx_me", k: "reload" });
        }
      }

      // GUN SHOP: BUY WEAPONS, AMMO PACKS (PISTOL 5 / SMG 15 / RIFLE 30), AND ARMOR
      else if (msg.type === "buy") {
        if (p.deadUntil > 0 || p.downedUntil > 0 || p.carId || p.heliId || p.inHouse) return;
        if (p.role === "police") { sendJson(ws, { type: "toast", text: "Police already have all weapons & restock ammo for free at the HQ Armory Locker!", color: "#60a5fa" }); return; }
        const shp = findNearbyShop(p);
        if (!shp) { sendJson(ws, { type: "toast", text: "Visit a Gun Shop ($) to buy gear & ammo.", color: "#f87171" }); return; }

        if (AMMO_PACKS[msg.itemId]) {
          const pack = AMMO_PACKS[msg.itemId];
          const cur = p.reserveAmmo[pack.ammoType] || 0;
          if (cur >= pack.maxCarry) { sendJson(ws, { type: "toast", text: `Max ${pack.maxCarry} ${pack.ammoType.toUpperCase()} reserve ammo reached.`, color: "#f5b319" }); return; }
          if (p.cash < pack.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${pack.price}) for ${pack.name}.`, color: "#f87171" }); return; }
          p.cash -= pack.price;
          p.reserveAmmo[pack.ammoType] = Math.min(pack.maxCarry, cur + pack.amount);
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "sfx_me", k: "cash" });
          sendJson(ws, { type: "toast", text: `🔫 Bought ${pack.name} (Reserve: ${p.reserveAmmo[pack.ammoType]}).`, color: "#4ade80" });
          applyTerritorySpendingTax(p.accountKey, p.gang, shp.territoryId, pack.price, "Gun Shop");
        } else if (WEAPONS[msg.itemId]) {
          const w = WEAPONS[msg.itemId];
          const alreadyHave = p.ownedWeapons.includes(w.id) || p.houseStash.weapons.includes(w.id);
          if (alreadyHave) {
            if (!p.ownedWeapons.includes(w.id)) sendJson(ws, { type: "toast", text: `${w.name} is stored in your House Storage.`, color: "#f5b319" });
            else if (p.role === "citizen") sendJson(ws, { type: "toast", text: `${w.name} is already in your inventory.`, color: "#f5b319" });
            else { p.weaponId = w.id; p.ammo = p.magAmmo[w.id] || 0; p.reloadingUntil = 0; sendJson(ws, { type: "toast", text: `Equipped: ${w.name}`, color: "#4ade80" }); }
            return;
          }
          if (p.cash < w.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${w.price}).`, color: "#f87171" }); return; }
          p.cash -= w.price;
          p.ownedWeapons.push(w.id);
          p.magAmmo[w.id] = w.magSize; // Comes with 1 loaded magazine; extra reloads require buying ammo packs
          if (p.role !== "citizen") { p.weaponId = w.id; p.ammo = w.magSize; p.reloadingUntil = 0; }
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "sfx_me", k: "cash" });
          sendJson(ws, { type: "toast", text: p.role === "citizen" ? `Bought ${w.name} (stored in Inventory).` : `Bought & equipped ${w.name} (1 mag loaded — buy ammo packs to reload)!`, color: "#4ade80" });
          if (w.price > 0) applyTerritorySpendingTax(p.accountKey, p.gang, shp.territoryId, w.price, "Gun Shop");
        } else if (ARMOR_ITEMS[msg.itemId]) {
          const a = ARMOR_ITEMS[msg.itemId];
          if (p.armor >= p.maxArmor) { sendJson(ws, { type: "toast", text: "Your armor vest is already at 100%.", color: "#f5b319" }); return; }
          if (p.cash < a.price) { sendJson(ws, { type: "toast", text: `Not enough cash ($${a.price}).`, color: "#f87171" }); return; }
          p.cash -= a.price; p.armor = Math.min(p.maxArmor, p.armor + a.armor);
          syncAccountFromPlayer(p);
          sendJson(ws, { type: "sfx_me", k: "cash" });
          sendJson(ws, { type: "toast", text: `Armor equipped (${p.armor}/${p.maxArmor}).`, color: "#38bdf8" });
          applyTerritorySpendingTax(p.accountKey, p.gang, shp.territoryId, a.price, "Gun Shop");
        }
      }

      else if (msg.type === "gang") {
        if (p.role === "police") {
          sendJson(ws, { type: "toast", text: "Go off Police duty before managing gangs.", color: "#60a5fa" });
          return;
        }
        if (msg.action === "set") {
          const res = joinOrCreateGang(msg.name, p);
          if (!res.ok) { sendJson(ws, { type: "toast", text: res.error, color: "#f87171" }); return; }
          p.gang = res.gang.name;
          if (p.role === "bandit") p.color = res.gang.color;
          const roleStr = res.gang.leaderKey === p.accountKey ? "Leader" : "Member (50% income share)";
          const inactiveNote = p.role === "citizen" ? " (Inactive as Citizen — hold [F] 5s to act as Bandit)" : "";
          broadcastFeed(`${p.name} ${res.created ? "created" : "joined"} [${res.gang.name}] (${res.gang.members.length}/${MAX_GANG_MEMBERS})!`, res.gang.color);
          sendJson(ws, { type: "toast", text: `In [${res.gang.name}] as ${roleStr}${inactiveNote}.`, color: res.gang.color });
          syncAccountFromPlayer(p); broadcastGangsAndInvites();
        }
        else if (msg.action === "leave") {
          const res = leaveCurrentGang(p);
          if (!res.ok) { sendJson(ws, { type: "toast", text: res.error, color: "#f87171" }); return; }
          broadcastFeed(`${p.name} left [${res.gangName}].`, "#94a3b8");
          sendJson(ws, { type: "toast", text: `You left [${res.gangName}]. You can now join or create another gang.`, color: "#cbd5e1" });
          broadcastGangsAndInvites();
        }
        else if (msg.action === "delete") {
          const res = deleteCurrentGang(p);
          if (!res.ok) { sendJson(ws, { type: "toast", text: res.error, color: "#f87171" }); return; }
          broadcastFeed(`💥 ${p.name} disbanded gang [${res.gangName}]!`, "#f87171");
          sendJson(ws, { type: "toast", text: `💥 Gang [${res.gangName}] deleted. You can now join or create another gang.`, color: "#f87171" });
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_request") {
          if (!p.gang) { sendJson(ws, { type: "toast", text: "Join a gang first to propose an alliance.", color: "#f87171" }); return; }
          const myG = gangs.get(p.gang.toLowerCase()), targetG = gangs.get(String(msg.targetName || "").trim().toLowerCase());
          if (!myG || !targetG || myG.key === targetG.key) { sendJson(ws, { type: "toast", text: "Target gang not found.", color: "#f87171" }); return; }
          if (myG.allyKey) { sendJson(ws, { type: "toast", text: "Your gang already has 1 allied gang.", color: "#f5b319" }); return; }
          if (targetG.allyKey) { sendJson(ws, { type: "toast", text: `[${targetG.name}] already has an allied gang (max 1).`, color: "#f5b319" }); return; }
          const dup = allianceInvites.some((inv) => (inv.fromKey === myG.key && inv.toKey === targetG.key) || (inv.fromKey === targetG.key && inv.toKey === myG.key));
          if (dup) { sendJson(ws, { type: "toast", text: "An alliance request is already pending.", color: "#f5b319" }); return; }
          allianceInvites.push({ fromKey: myG.key, fromName: myG.name, toKey: targetG.key, toName: targetG.name, createdAt: Date.now() });
          markDirty();
          sendJson(ws, { type: "toast", text: `📨 Alliance invite sent to [${targetG.name}].`, color: "#c084fc" });
          for (const op of players.values()) {
            if (op.gang && op.gang.toLowerCase() === targetG.key) {
              sendJson(op.ws, { type: "toast", text: `🤝 [${myG.name}] sent an Alliance Invite! Press [G] to respond.`, color: "#c084fc" });
            }
          }
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_accept") {
          if (!p.gang) return;
          const myG = gangs.get(p.gang.toLowerCase()), fromKey = String(msg.fromName || "").trim().toLowerCase();
          const idx = allianceInvites.findIndex((inv) => inv.fromKey === fromKey && inv.toKey === myG.key);
          if (idx === -1) { sendJson(ws, { type: "toast", text: "Alliance invite no longer exists.", color: "#f87171" }); return; }
          const fromG = gangs.get(fromKey);
          if (!fromG || myG.allyKey || fromG.allyKey) {
            allianceInvites.splice(idx, 1);
            sendJson(ws, { type: "toast", text: "Cannot form alliance: one of the gangs already has an ally.", color: "#f87171" });
            broadcastGangsAndInvites(); return;
          }
          myG.allyKey = fromG.key; fromG.allyKey = myG.key;
          allianceInvites = allianceInvites.filter((inv) => inv.fromKey !== myG.key && inv.toKey !== myG.key && inv.fromKey !== fromG.key && inv.toKey !== fromG.key);
          markDirty();
          broadcastFeed(`🤝 [${myG.name}] and [${fromG.name}] are now ALLIES!`, "#c084fc");
          broadcastGangsAndInvites();
        }
        else if (msg.action === "ally_decline") {
          if (!p.gang) return;
          const myKey = p.gang.toLowerCase(), fromKey = String(msg.fromName || "").trim().toLowerCase();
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
          myG.allyKey = null; if (oldAlly) oldAlly.allyKey = null;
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
