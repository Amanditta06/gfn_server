// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog & World Gen)
// Tall Narrow Chassis • Wood & Metal Base Parts • Procedural Worlds & Bots
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 640,        // Open steampunk desert: -640..+640
  maxSquadSize: 4,           // Solo or host + up to 3 friends
  deckTileSize: 3.4,         // Modular panel / wall width (3.4 units)
  wallHeight: 3.2,           // Story height for walls, doors, windows & roofs
  deckHeight: 9.8,           // Raised deck so tall under-chassis & legs NEVER clip!
  chassisHipY: 5.5,          // Leg hip joints sit low on the tall narrow under-chassis
  maxBuildRadius: 22.0,
  extractionRadius: 40,
  worldRotateMs: 10 * 60 * 1000,   // New procedural world every 10 minutes
  worldStormDelayMs: 5 * 60 * 1000, // Old world gets lethal sandstorm 5 min after rotation
  extractDurationSec: 120,   // 2 minutes stopped inside Extraction Point (keeps loot)
  retreatDurationSec: 60     // 1 minute stopped anywhere outside (loses expedition loot)
};

// ==================== 5-TIER RARITY & ENGINE SMOKE COLORS ====================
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

// ==================== COMPLETE PARTS CATALOG (BUILDING + MACHINERY) ====================
export const PARTS = {
  // --- 4-LEGGED MECHANICAL SPIDER CHASSIS LEGS ---
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 520, reqTorque: 40, maxSpeed: 20, turnRate: 0.65, hp: 360,
    craft: { metal: 12, wood: 6 }
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 800, reqTorque: 75, maxSpeed: 23, turnRate: 0.72, hp: 520,
    craft: { metal: 24, brass: 10, plastic: 6 }
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 1120, reqTorque: 120, maxSpeed: 26, turnRate: 0.80, hp: 720,
    craft: { metal: 40, brass: 22, plastic: 14, cores: 4 }
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 1520, reqTorque: 175, maxSpeed: 29, turnRate: 0.88, hp: 980,
    craft: { metal: 65, brass: 38, plastic: 22, cores: 12 }
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 2050, reqTorque: 240, maxSpeed: 33, turnRate: 0.96, hp: 1400,
    craft: { metal: 100, brass: 60, plastic: 35, cores: 24 }
  },

  // --- FLOOR PANELS (WOOD & METAL — SWAP OR EXPAND PANEL BY PANEL!) ---
  panel_wood: {
    id: "panel_wood", slot: "deck", category: "panel", material: "wood", rarity: "common",
    name: "Wood Deck Panel", weight: 5, powerUse: 0, hp: 140, craft: { wood: 2 }
  },
  panel_iron: {
    id: "panel_iron", slot: "deck", category: "panel", material: "metal", rarity: "rare",
    name: "Metal Deck Panel", weight: 9, powerUse: 0, hp: 290, craft: { metal: 3, brass: 1 }
  },

  // --- WALLS: SOLID, WINDOW & DOORWAY (WOOD & METAL) ---
  wall_wood: {
    id: "wall_wood", slot: "deck", category: "wall", wallType: "solid", material: "wood", rarity: "common",
    name: "Wood Wall", weight: 7, powerUse: 0, hp: 160, craft: { wood: 3 }
  },
  wall_metal: {
    id: "wall_metal", slot: "deck", category: "wall", wallType: "solid", material: "metal", rarity: "rare",
    name: "Metal Wall", weight: 13, powerUse: 0, hp: 340, craft: { metal: 4 }
  },
  window_wood: {
    id: "window_wood", slot: "deck", category: "wall", wallType: "window", material: "wood", rarity: "common",
    name: "Wood Window Wall", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, plastic: 1 }
  },
  window_metal: {
    id: "window_metal", slot: "deck", category: "wall", wallType: "window", material: "metal", rarity: "rare",
    name: "Metal Window Wall", weight: 11, powerUse: 0, hp: 300, craft: { metal: 4, plastic: 1 }
  },
  door_wood: {
    id: "door_wood", slot: "deck", category: "door", wallType: "door", material: "wood", rarity: "common",
    name: "Wood Door Wall", weight: 7, powerUse: 0, hp: 150, craft: { wood: 3, metal: 1 }
  },
  door_metal: {
    id: "door_metal", slot: "deck", category: "door", wallType: "door", material: "metal", rarity: "rare",
    name: "Metal Door Wall", weight: 13, powerUse: 0, hp: 320, craft: { metal: 5, brass: 1 }
  },

  // --- ROOFS / CEILINGS: SOLID & LADDER HATCH (WOOD & METAL) ---
  roof_wood: {
    id: "roof_wood", slot: "deck", category: "roof", roofType: "solid", material: "wood", rarity: "common",
    name: "Wood Roof", weight: 5, powerUse: 0, hp: 130, craft: { wood: 3 }
  },
  roof_metal: {
    id: "roof_metal", slot: "deck", category: "roof", roofType: "solid", material: "metal", rarity: "rare",
    name: "Metal Roof", weight: 10, powerUse: 0, hp: 280, craft: { metal: 4 }
  },
  roof_hatch_wood: {
    id: "roof_hatch_wood", slot: "deck", category: "roof", roofType: "hatch", material: "wood", rarity: "common",
    name: "Wood Ladder-Hatch Roof", weight: 5, powerUse: 0, hp: 120, craft: { wood: 3, metal: 1 }
  },
  roof_hatch_metal: {
    id: "roof_hatch_metal", slot: "deck", category: "roof", roofType: "hatch", material: "metal", rarity: "rare",
    name: "Metal Ladder-Hatch Roof", weight: 9, powerUse: 0, hp: 260, craft: { metal: 4, brass: 1 }
  },

  // --- LADDERS: BOARDING (DECK <-> GROUND) & INTERIOR (DECK <-> ROOF) ---
  ladder_common: {
    id: "ladder_common", slot: "deck", category: "ladder", ladderType: "boarding", rarity: "common",
    name: "Boarding Ladder (Ground)", weight: 10, powerUse: 0, hp: 160, craft: { wood: 4, metal: 4 }
  },
  ladder_interior: {
    id: "ladder_interior", slot: "deck", category: "ladder", ladderType: "interior", rarity: "common",
    name: "Interior Roof Ladder", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, metal: 2 }
  },

  // --- STEAM ENGINES (Emits smoke in its exact Rarity Color!) ---
  engine_common: {
    id: "engine_common", slot: "deck", category: "engine", rarity: "common", name: "Coal Boiler Mk I",
    torque: 55, weight: 65, powerUse: 12, hp: 220, craft: { metal: 10, wood: 8 }
  },
  engine_rare: {
    id: "engine_rare", slot: "deck", category: "engine", rarity: "rare", name: "Pressurized Steam Drive",
    torque: 95, weight: 95, powerUse: 20, hp: 310, craft: { metal: 22, brass: 12, plastic: 6 }
  },
  engine_epic: {
    id: "engine_epic", slot: "deck", category: "engine", rarity: "epic", name: "Aether-Turbine Engine",
    torque: 145, weight: 130, powerUse: 32, hp: 420, craft: { metal: 36, brass: 24, cores: 6 }
  },
  engine_legendary: {
    id: "engine_legendary", slot: "deck", category: "engine", rarity: "legendary", name: "Solar-Brass Reactor",
    torque: 205, weight: 170, powerUse: 46, hp: 560, craft: { metal: 55, brass: 40, plastic: 18, cores: 14 }
  },
  engine_mythic: {
    id: "engine_mythic", slot: "deck", category: "engine", rarity: "mythic", name: "Crimson Inferno Core",
    torque: 280, weight: 215, powerUse: 62, hp: 740, craft: { metal: 85, brass: 65, plastic: 30, cores: 28 }
  },

  // --- POWER GENERATORS ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 45, weight: 50, powerUse: 0, hp: 180, craft: { metal: 8, wood: 6, brass: 4 }
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 80, weight: 78, powerUse: 0, hp: 260, craft: { metal: 18, brass: 14, plastic: 8 }
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 130, weight: 112, powerUse: 0, hp: 360, craft: { metal: 30, brass: 24, plastic: 16, cores: 6 }
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 195, weight: 150, powerUse: 0, hp: 480, craft: { metal: 50, brass: 40, cores: 15 }
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 285, weight: 195, powerUse: 0, hp: 640, craft: { metal: 75, brass: 60, plastic: 28, cores: 28 }
  },

  // --- DECK CANNONS ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", rarity: "common", name: "Cast-Iron Cannon",
    damage: 65, range: 230, reloadSec: 2.4, weight: 45, powerUse: 10, hp: 150, craft: { metal: 10, wood: 4 }
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", rarity: "rare", name: "Rifled Brass Cannon",
    damage: 95, range: 265, reloadSec: 2.1, weight: 62, powerUse: 16, hp: 210, craft: { metal: 18, brass: 12, plastic: 4 }
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", rarity: "epic", name: "Steam Siege Howitzer",
    damage: 135, range: 305, reloadSec: 1.85, weight: 84, powerUse: 24, hp: 290, craft: { metal: 32, brass: 22, cores: 5 }
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", rarity: "legendary", name: "Gilded Rail-Mortar",
    damage: 185, range: 350, reloadSec: 1.6, weight: 108, powerUse: 34, hp: 380, craft: { metal: 50, brass: 35, plastic: 16, cores: 12 }
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", rarity: "mythic", name: "Crimson Leviathan Gun",
    damage: 255, range: 400, reloadSec: 1.35, weight: 140, powerUse: 48, hp: 500, craft: { metal: 80, brass: 55, plastic: 26, cores: 24 }
  },

  // --- ESSENTIAL DECK MODULES ---
  helm_common: {
    id: "helm_common", slot: "deck", category: "helm", rarity: "common", name: "Brass Ship's Helm",
    weight: 20, powerUse: 4, hp: 200, craft: { wood: 8, brass: 4 }
  },
  cargo_common: {
    id: "cargo_common", slot: "deck", category: "cargo", rarity: "common", name: "Iron Loot Chest",
    weight: 22, powerUse: 0, hp: 220, craft: { wood: 8, metal: 8 }
  }
};

export const ARCHITECTURAL_STARTER_IDS = [
  "panel_wood", "panel_iron",
  "wall_wood", "wall_metal",
  "window_wood", "window_metal",
  "door_wood", "door_metal",
  "roof_wood", "roof_metal",
  "roof_hatch_wood", "roof_hatch_metal",
  "ladder_common", "ladder_interior"
];

export function createStarterBlueprint() {
  const ts = ODNR_CONFIG.deckTileSize;
  const modules = [];

  for (let gz = -2; gz <= 2; gz++) {
    for (let gx = -1; gx <= 1; gx++) {
      modules.push({
        uid: `p_${gx + 2}_${gz + 2}`,
        partId: "panel_wood",
        lx: Math.round(gx * ts * 100) / 100,
        ly: 0,
        lz: Math.round(gz * ts * 100) / 100,
        rotRad: 0
      });
    }
  }

  modules.push(
    { uid: "m_cannon", partId: "cannon_common", lx: 0,        ly: 0, lz: -2 * ts, rotRad: 0 },
    { uid: "m_helm",   partId: "helm_common",   lx: 0,        ly: 0, lz: -1 * ts, rotRad: 0 },
    { uid: "m_gen",    partId: "gen_common",    lx: -1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_engine", partId: "engine_common", lx:  1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_cargo",  partId: "cargo_common",  lx: 0,        ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_ladder", partId: "ladder_common", lx: 1.5 * ts, ly: 0, lz: 0,       rotRad: Math.PI * 0.5 },
    { uid: "m_win_l",  partId: "window_wood",   lx: -1.5 * ts, ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 },
    { uid: "m_win_r",  partId: "window_wood",   lx:  1.5 * ts, ly: 0, lz: -1 * ts, rotRad: -Math.PI * 0.5 }
  );

  return { name: "Rustbucket Mk I", legsId: "legs_common", modules };
}

export function getModulePos(mod) {
  const ts = ODNR_CONFIG.deckTileSize;
  const lx = typeof mod.lx === "number" && Number.isFinite(mod.lx) ? mod.lx : ((mod.gx ?? 0) - 2) * ts;
  const ly = typeof mod.ly === "number" && Number.isFinite(mod.ly) ? mod.ly : 0;
  const lz = typeof mod.lz === "number" && Number.isFinite(mod.lz) ? mod.lz : ((mod.gz ?? 0) - 3) * ts;
  return { lx, ly, lz };
}

export function getModuleRotRad(mod) {
  if (typeof mod.rotRad === "number" && Number.isFinite(mod.rotRad)) return mod.rotRad;
  return (Number(mod.rot) || 0) * (Math.PI * 0.5);
}

export function getWalkerFootprint(blueprint) {
  const ts = ODNR_CONFIG.deckTileSize;
  const half = ts * 0.5;
  const panels = [{ lx: 0, ly: 0, lz: 0 }];
  let maxX = half, maxZ = half, maxR = half * 1.42;

  for (const m of (blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    const p = getModulePos(m);
    if (spec.category === "panel") {
      panels.push({ lx: p.lx, ly: 0, lz: p.lz });
      maxX = Math.max(maxX, Math.abs(p.lx) + half);
      maxZ = Math.max(maxZ, Math.abs(p.lz) + half);
      maxR = Math.max(maxR, Math.hypot(p.lx, p.lz) + half);
    } else if (spec.category === "roof") {
      // Roofs are also walkable when the player climbs an interior ladder!
      panels.push({ lx: p.lx, ly: p.ly + ODNR_CONFIG.wallHeight, lz: p.lz });
    }
  }

  return {
    panels,
    halfW: maxX,
    halfD: maxZ,
    collisionRadius: Math.max(9.8, Math.round((maxR + 3.0) * 10) / 10)
  };
}

export function isPointOnWalkableSurface(lx, ly, lz, panels) {
  const half = ODNR_CONFIG.deckTileSize * 0.5 + 0.25;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    if (Math.abs(ly - p.ly) <= 0.7 && Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) {
      return true;
    }
  }
  return false;
}

export function computeWalkerStats(blueprint, liveModuleHps = null) {
  const legs = PARTS[blueprint?.legsId] || PARTS.legs_common;
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  const footprint = getWalkerFootprint(blueprint);

  let weight = 0, powerUse = 0, powerOut = 0, totalTorque = 0;
  let hasHelm = false, hasEngine = false, hasLadder = false, panelCount = 0;
  let bestEngineRarity = "common", bestEngineRank = 0;

  for (const m of mods) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    weight += spec.weight || 0;
    if (spec.category === "panel") panelCount++;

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
  if (!hasHelm) issues.push("Needs a Brass Ship's Helm");
  if (!hasEngine) issues.push("Needs at least 1 Steam Engine");
  if (overweight) issues.push(`Overweight (${weight}/${legs.maxWeight} kg) — upgrade Legs!`);
  if (underpowered) issues.push(`Insufficient Energy (${powerUse}/${powerOut} W) — add/upgrade Generator!`);
  if (lowTorque) issues.push(`Engine too weak for these Legs (${totalTorque}/${legs.reqTorque} Nm) — upgrade Engine!`);

  const loadRatio = Math.min(1, weight / Math.max(1, legs.maxWeight));
  const effSpeed = (overweight || underpowered || lowTorque || !hasEngine)
    ? 0
    : Math.round((legs.maxSpeed * (1 - loadRatio * 0.25)) * 10) / 10;

  return {
    legs, footprint, panelCount, weight, maxWeight: legs.maxWeight,
    powerUse, powerOut, torque: totalTorque, reqTorque: legs.reqTorque,
    maxSpeed: effSpeed, turnRate: legs.turnRate,
    smokeRarity: bestEngineRarity,
    smokeColor: RARITIES[bestEngineRarity]?.color || "#22c55e",
    smokeHex: RARITIES[bestEngineRarity]?.smokeHex || 0x4ade80,
    hasHelm, hasEngine, hasLadder,
    canDeploy: issues.length === 0, issues
  };
}

// ==================== DETERMINISTIC PROCEDURAL WORLD GENERATOR ====================
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "ODNR");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Procedural Desert Elevation (changes completely with every 10-min worldSeed!)
export function getDesertHeight(x, z, worldSeed = "DEFAULT") {
  const h = hashSeed(worldSeed);
  const p1 = (h % 628) * 0.01;
  const p2 = ((h >>> 8) % 628) * 0.01;
  const p3 = ((h >>> 16) % 628) * 0.01;

  const raw =
    Math.sin(x * 0.0105 + p1) * Math.cos(z * 0.0098 + p2) * 9.8 +
    Math.sin((x + z) * 0.021 + p3) * 3.2 +
    Math.cos((x - z) * 0.015 - p1) * 2.1;

  // Keep central oasis/extraction plaza gently flattened
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 50) / 55));
  return Math.round(raw * flatBlend * 100) / 100;
}

// Generate an entire Procedural Desert World (Villages, Houses, Ruins, Rocks, Extractions, Loot & Bots)
export function generateProceduralDesertWorld(worldSeed) {
  const rng = mulberry32(hashSeed(worldSeed + "|WORLD_LAYOUT"));

  // 1. 3 Extraction Points (Center + 2 Outer Frontier Beacons)
  const extractions = [
    { id: "ext_center", name: "Central Spire Beacon", x: 0, z: 0, y: getDesertHeight(0, 0, worldSeed), radius: ODNR_CONFIG.extractionRadius }
  ];
  for (let i = 0; i < 2; i++) {
    const ang = rng() * Math.PI * 2 + i * Math.PI;
    const rad = 320 + rng() * 110;
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    extractions.push({
      id: `ext_${i + 1}`,
      name: i === 0 ? "North-Rim Airship Beacon" : "South-Dune Airship Beacon",
      x, z, y: getDesertHeight(x, z, worldSeed),
      radius: ODNR_CONFIG.extractionRadius
    });
  }

  // 2. Procedural Steampunk Desert Villages, Outposts & Ruined Buildings (High-tier Loot!)
  const villageNames = ["Rusthollow Village", "Brasswell Outpost", "Cinderwatch Ruins", "Gearford Hamlet", "Iron Mesa"];
  const villages = [];
  const buildings = []; // Solid collidable buildings (houses, watchtowers, workshops)
  const initialCrates = []; // Lootable scrap & rare part crates
  let crateSeq = 1;

  for (let v = 0; v < 5; v++) {
    const ang = (v / 5) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const rad = 165 + rng() * 240;
    const vx = Math.round(Math.cos(ang) * rad);
    const vz = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(vx - e.x, vz - e.z) < 75)) continue;

    villages.push({ id: `vil_${v}`, name: villageNames[v % villageNames.length], x: vx, z: vz });

    // 3 to 5 buildings per village (houses, steampunk workshop, watchtower)
    const bCount = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < bCount; b++) {
      const ba = (b / bCount) * Math.PI * 2 + rng() * 0.5;
      const bd = 14 + rng() * 26;
      const bx = Math.round(vx + Math.cos(ba) * bd);
      const bz = Math.round(vz + Math.sin(ba) * bd);
      const kind = b === 0 ? "tower" : b === 1 ? "workshop" : "house";
      const w = kind === "tower" ? 8.5 : kind === "workshop" ? 13.5 : 10.0;
      const d = kind === "tower" ? 8.5 : kind === "workshop" ? 11.5 : 9.0;
      const h = kind === "tower" ? 17.5 : kind === "workshop" ? 8.0 : 6.2;
      const radius = Math.hypot(w, d) * 0.52;

      buildings.push({
        id: `bld_${v}_${b}`,
        kind,
        x: bx, z: bz, y: getDesertHeight(bx, bz, worldSeed),
        w, d, h,
        radius: Math.round(radius * 10) / 10,
        rotY: rng() * Math.PI * 2
      });

      // Place high-value village loot crate right next to the building's front!
      const lx = Math.round(bx + Math.cos(ba + 1.2) * (radius + 2.6));
      const lz = Math.round(bz + Math.sin(ba + 1.2) * (radius + 2.6));
      initialCrates.push({
        id: `cr_${crateSeq++}`,
        tier: kind === "tower" || kind === "workshop" ? "village_high" : "village",
        x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed)
      });
    }
  }

  // 3. Solid Desert Rocks & Scrap Spires + Scattered Dune Loot Crates
  const obstacles = [];
  for (let i = 0; i < 62; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = 72 + rng() * 480;
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(x - e.x, z - e.z) < 60)) continue;
    if (buildings.some((b) => Math.hypot(x - b.x, z - b.z) < b.radius + 14)) continue;

    const isTower = i % 4 === 0;
    const scale = 5.5 + rng() * 9.5;
    const radius = isTower ? scale * 0.56 : scale * 1.02;
    obstacles.push({
      id: `obs_${i}`,
      kind: isTower ? "scrap_tower" : "rock",
      x, z, y: getDesertHeight(x, z, worldSeed),
      scale: Math.round(scale * 10) / 10,
      radius: Math.round(radius * 10) / 10,
      rotY: rng() * Math.PI * 2
    });

    if (i % 3 === 0) {
      const lx = Math.round(x + Math.cos(ang + 1.5) * (radius + 3.5));
      const lz = Math.round(z + Math.sin(ang + 1.5) * (radius + 3.5));
      initialCrates.push({
        id: `cr_${crateSeq++}`,
        tier: "dune",
        x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed)
      });
    }
  }

  // 4. Sparse Armored Fortress Bot Walkers (1 guaranteed, 40% chance for a 2nd far away)
  const botSpawns = [];
  const botNames = ["Ironclad Warden", "Brass Citadel", "Dreadnought Marauder"];
  const botCount = rng() < 0.40 ? 2 : 1;
  const baseAng = rng() * Math.PI * 2;
  for (let i = 0; i < botCount; i++) {
    const ang = baseAng + i * Math.PI + (rng() - 0.5) * 0.5;
    const rad = 380 + rng() * 140; // Outer desert frontier — far from player spawn!
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    const isGolden = i === 1 || rng() < 0.35;
    botSpawns.push({
      id: `bot_${i + 1}`,
      name: botNames[(i + Math.floor(rng() * botNames.length)) % botNames.length],
      rarity: isGolden ? "legendary" : "epic", // Purple or Golden engine smoke!
      x, z,
      maxHp: isGolden ? 720 : 520
    });
  }

  return { worldSeed, extractions, villages, buildings, obstacles, initialCrates, botSpawns };
}
