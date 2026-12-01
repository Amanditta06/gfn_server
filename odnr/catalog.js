// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog, Rules & Terrain)
// Pure ES Module (imported by both Node.js server & Browser Three.js client)
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 640,     // Open steampunk desert: -640..+640 (1280x1280 units)
  maxSquadSize: 4,        // Solo or host + up to 3 friends
  deckCols: 5,            // Walkable deck width in grid slots (X: 0..4)
  deckRows: 7,            // Walkable deck length in grid slots (Z: 0..6, 0 = bow/front)
  deckTileSize: 3.4,      // World units per deck tile (17.0 wide x 23.8 long platform)
  deckHeight: 7.4,        // Platform elevation above desert floor on spider legs
  extractionRadius: 42
};

// ==================== 5-TIER RARITY & ENGINE SMOKE COLOR SYSTEM ====================
export const RARITIES = {
  common:    { id: "common",    rank: 1, name: "Basic",     color: "#22c55e", smokeHex: 0x4ade80, dropWeight: 48 }, // Green
  rare:      { id: "rare",      rank: 2, name: "Rare",      color: "#3b82f6", smokeHex: 0x60a5fa, dropWeight: 28 }, // Blue
  epic:      { id: "epic",      rank: 3, name: "Epic",      color: "#a855f7", smokeHex: 0xc084fc, dropWeight: 14 }, // Purple
  legendary: { id: "legendary", rank: 4, name: "Golden",    color: "#eab308", smokeHex: 0xfacc15, dropWeight: 7  }, // Yellow
  mythic:    { id: "mythic",    rank: 5, name: "Legendary", color: "#ef4444", smokeHex: 0xf87171, dropWeight: 3  }  // Red
};

export const RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythic"];

// ==================== EXPEDITION SCRAP & LOOT MATERIALS ====================
export const SCRAPS = {
  metal:   { id: "metal",   name: "Scrap Metal",    icon: "⚙", color: "#94a3b8" },
  wood:    { id: "wood",    name: "Timber Planks",  icon: "🪵", color: "#b45309" },
  plastic: { id: "plastic", name: "Polymer Scrap",  icon: "🧪", color: "#38bdf8" },
  brass:   { id: "brass",   name: "Steam Brass",    icon: "🔔", color: "#eab308" },
  cores:   { id: "cores",   name: "Aether Coils",   icon: "⚡", color: "#c084fc" }
};

export const SCRAP_ORDER = ["metal", "wood", "plastic", "brass", "cores"];

// ==================== WALKER PARTS CATALOG (ENGINEERING BALANCE) ====================
// Core Rule:
//   Total Weight <= Legs maxWeight
//   Total PowerUse <= Sum(Generators powerOut)
//   Engine Torque >= Legs reqTorque (otherwise Walker cannot move!)

export const PARTS = {
  // --- 4-LEGGED MECHANICAL SPIDER CHASSIS LEGS (1 equipped per Walker) ---
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 320, reqTorque: 40, maxSpeed: 20, turnRate: 0.55, hp: 320,
    craft: { metal: 12, wood: 6 }
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 480, reqTorque: 75, maxSpeed: 23, turnRate: 0.62, hp: 480,
    craft: { metal: 24, brass: 10, plastic: 6 }
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 680, reqTorque: 120, maxSpeed: 26, turnRate: 0.70, hp: 680,
    craft: { metal: 40, brass: 22, plastic: 14, cores: 4 }
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 920, reqTorque: 175, maxSpeed: 29, turnRate: 0.78, hp: 920,
    craft: { metal: 65, brass: 38, plastic: 22, cores: 12 }
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 1250, reqTorque: 240, maxSpeed: 33, turnRate: 0.86, hp: 1300,
    craft: { metal: 100, brass: 60, plastic: 35, cores: 24 }
  },

  // --- STEAM ENGINES (Emits smoke in its exact Rarity Color!) ---
  engine_common: {
    id: "engine_common", slot: "deck", category: "engine", rarity: "common", name: "Coal Boiler Mk I",
    torque: 55, weight: 65, powerUse: 12, hp: 220,
    craft: { metal: 10, wood: 8 }
  },
  engine_rare: {
    id: "engine_rare", slot: "deck", category: "engine", rarity: "rare", name: "Pressurized Steam Drive",
    torque: 95, weight: 95, powerUse: 20, hp: 310,
    craft: { metal: 22, brass: 12, plastic: 6 }
  },
  engine_epic: {
    id: "engine_epic", slot: "deck", category: "engine", rarity: "epic", name: "Aether-Turbine Engine",
    torque: 145, weight: 130, powerUse: 32, hp: 420,
    craft: { metal: 36, brass: 24, cores: 6 }
  },
  engine_legendary: {
    id: "engine_legendary", slot: "deck", category: "engine", rarity: "legendary", name: "Solar-Brass Reactor",
    torque: 205, weight: 170, powerUse: 46, hp: 560,
    craft: { metal: 55, brass: 40, plastic: 18, cores: 14 }
  },
  engine_mythic: {
    id: "engine_mythic", slot: "deck", category: "engine", rarity: "mythic", name: "Crimson Inferno Core",
    torque: 280, weight: 215, powerUse: 62, hp: 740,
    craft: { metal: 85, brass: 65, plastic: 30, cores: 28 }
  },

  // --- POWER GENERATORS (Provides Energy at the cost of Weight!) ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 40, weight: 50, powerUse: 0, hp: 180,
    craft: { metal: 8, wood: 6, brass: 4 }
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 75, weight: 78, powerUse: 0, hp: 260,
    craft: { metal: 18, brass: 14, plastic: 8 }
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 125, weight: 112, powerUse: 0, hp: 360,
    craft: { metal: 30, brass: 24, plastic: 16, cores: 6 }
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 190, weight: 150, powerUse: 0, hp: 480,
    craft: { metal: 50, brass: 40, cores: 15 }
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 280, weight: 195, powerUse: 0, hp: 640,
    craft: { metal: 75, brass: 60, plastic: 28, cores: 28 }
  },

  // --- DECK CANNONS (Operated manually on deck; destructible!) ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", rarity: "common", name: "Cast-Iron Cannon",
    damage: 45, range: 210, reloadSec: 2.8, weight: 45, powerUse: 10, hp: 150,
    craft: { metal: 10, wood: 4 }
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", rarity: "rare", name: "Rifled Brass Cannon",
    damage: 70, range: 250, reloadSec: 2.4, weight: 62, powerUse: 16, hp: 210,
    craft: { metal: 18, brass: 12, plastic: 4 }
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", rarity: "epic", name: "Steam Siege Howitzer",
    damage: 105, range: 295, reloadSec: 2.1, weight: 84, powerUse: 24, hp: 290,
    craft: { metal: 32, brass: 22, cores: 5 }
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", rarity: "legendary", name: "Gilded Rail-Mortar",
    damage: 150, range: 340, reloadSec: 1.8, weight: 108, powerUse: 34, hp: 380,
    craft: { metal: 50, brass: 35, plastic: 16, cores: 12 }
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", rarity: "mythic", name: "Crimson Leviathan Gun",
    damage: 215, range: 400, reloadSec: 1.5, weight: 140, powerUse: 48, hp: 500,
    craft: { metal: 80, brass: 55, plastic: 26, cores: 24 }
  },

  // --- ESSENTIAL & STRUCTURAL DECK MODULES ---
  helm_common: {
    id: "helm_common", slot: "deck", category: "helm", rarity: "common", name: "Brass Ship's Helm",
    weight: 20, powerUse: 4, hp: 200,
    craft: { wood: 8, brass: 4 }
  },
  ladder_common: {
    id: "ladder_common", slot: "deck", category: "ladder", rarity: "common", name: "Boarding Ladder",
    weight: 12, powerUse: 0, hp: 160,
    craft: { wood: 6, metal: 4 }
  },
  cargo_common: {
    id: "cargo_common", slot: "deck", category: "cargo", rarity: "common", name: "Iron Loot Chest",
    weight: 24, powerUse: 0, hp: 220,
    craft: { wood: 8, metal: 8 }
  },
  wall_common: {
    id: "wall_common", slot: "deck", category: "wall", rarity: "common", name: "Scrap Bulwark",
    weight: 18, powerUse: 0, hp: 240,
    craft: { metal: 6, wood: 4 }
  }
};

// Standard On-Foot Weapons (Every explorer deploys with Sniper + Pistol + Repair Wrench)
export const WEAPONS = {
  sniper: { id: "sniper", key: "1", name: "Brass Long-Rifle (Sniper)", damage: 52, range: 340, cooldownMs: 1150, zoomFov: 26 },
  pistol: { id: "pistol", key: "2", name: "Clockwork Revolver",        damage: 22, range: 110, cooldownMs: 360,  zoomFov: 60 },
  wrench: { id: "wrench", key: "3", name: "Steam Repair Wrench",       repairAmt: 26, range: 12, cooldownMs: 420 }
};

export function createStarterBlueprint() {
  return {
    name: "Rustbucket Mk I",
    legsId: "legs_common",
    modules: [
      { uid: "m_helm",   partId: "helm_common",   gx: 2, gz: 1, rot: 0 },
      { uid: "m_cannon", partId: "cannon_common", gx: 2, gz: 0, rot: 0 },
      { uid: "m_gen",    partId: "gen_common",    gx: 1, gz: 4, rot: 0 },
      { uid: "m_engine", partId: "engine_common", gx: 3, gz: 4, rot: 0 },
      { uid: "m_cargo",  partId: "cargo_common",  gx: 2, gz: 5, rot: 0 },
      { uid: "m_ladder", partId: "ladder_common", gx: 4, gz: 3, rot: 0 },
      { uid: "m_wall1",  partId: "wall_common",   gx: 0, gz: 1, rot: 0 },
      { uid: "m_wall2",  partId: "wall_common",   gx: 4, gz: 1, rot: 0 }
    ]
  };
}

// Authoritative Walker Engineering Validator (used identically by Server & Hangar UI)
export function computeWalkerStats(blueprint, liveModuleHps = null) {
  const legs = PARTS[blueprint?.legsId] || PARTS.legs_common;
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];

  let weight = 0;
  let powerUse = 0;
  let powerOut = 0;
  let totalTorque = 0;
  let hasHelm = false;
  let hasEngine = false;
  let hasLadder = false;
  let bestEngineRarity = "common";
  let bestEngineRank = 0;

  for (const m of mods) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    weight += spec.weight || 0;

    // During an expedition, destroyed modules (hp <= 0) stop producing power/torque/functions!
    const alive = !liveModuleHps || (liveModuleHps[m.uid] ?? spec.hp) > 0;
    if (!alive) continue;

    powerUse += spec.powerUse || 0;
    powerOut += spec.powerOut || 0;

    if (spec.category === "engine") {
      hasEngine = true;
      totalTorque += spec.torque || 0;
      const rRank = RARITIES[spec.rarity]?.rank || 1;
      if (rRank > bestEngineRank) { bestEngineRank = rRank; bestEngineRarity = spec.rarity; }
    }
    if (spec.category === "helm") hasHelm = true;
    if (spec.category === "ladder") hasLadder = true;
  }

  const overweight = weight > legs.maxWeight;
  const underpowered = powerUse > powerOut;
  const lowTorque = totalTorque < legs.reqTorque;

  const issues = [];
  if (!hasHelm) issues.push("Needs a Ship's Helm");
  if (!hasEngine) issues.push("Needs at least 1 Steam Engine");
  if (overweight) issues.push(`Overweight (${weight}/${legs.maxWeight} kg) — upgrade Legs!`);
  if (underpowered) issues.push(`Insufficient Energy (${powerUse}/${powerOut} W) — add/upgrade Generator!`);
  if (lowTorque) issues.push(`Engine too weak for these Legs (${totalTorque}/${legs.reqTorque} Nm) — upgrade Engine!`);

  // Speed scales down gracefully when heavily loaded
  const loadRatio = Math.min(1, weight / Math.max(1, legs.maxWeight));
  const effSpeed = (overweight || underpowered || lowTorque || !hasEngine)
    ? 0
    : Math.round((legs.maxSpeed * (1 - loadRatio * 0.28)) * 10) / 10;

  return {
    legs,
    weight,
    maxWeight: legs.maxWeight,
    powerUse,
    powerOut,
    torque: totalTorque,
    reqTorque: legs.reqTorque,
    maxSpeed: effSpeed,
    turnRate: legs.turnRate,
    smokeRarity: bestEngineRarity,
    smokeColor: RARITIES[bestEngineRarity]?.color || "#22c55e",
    smokeHex: RARITIES[bestEngineRarity]?.smokeHex || 0x4ade80,
    hasHelm,
    hasEngine,
    hasLadder,
    canDeploy: issues.length === 0,
    issues
  };
}

// Convert deck grid slot (gx, gz) to Walker-local 3D position (lx, lz)
export function deckSlotToLocal(gx, gz) {
  const ts = ODNR_CONFIG.deckTileSize;
  return {
    lx: (gx - (ODNR_CONFIG.deckCols - 1) * 0.5) * ts,
    lz: (gz - (ODNR_CONFIG.deckRows - 1) * 0.5) * ts
  };
}

// ==================== DETERMINISTIC STEAMPUNK DESERT TERRAIN ====================
export function getDesertHeight(x, z) {
  // Smooth rolling dunes & shallow canyons; keeps extraction center (0,0) flat
  const raw =
    Math.sin(x * 0.011 + 0.7) * Math.cos(z * 0.010 - 0.4) * 9.5 +
    Math.sin((x + z) * 0.022 + 1.3) * 3.4 +
    Math.cos((x - z) * 0.016 - 0.9) * 2.2;
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 55) / 55));
  return Math.round(raw * flatBlend * 100) / 100;
}
