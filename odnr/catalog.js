// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog, Biomes & Gen)
// Dirty Money (Chromium, 50 Stack) • Castle Vault (50% Cash Spawn)
// Black Market Helpers • Fast O(N) Supply Crate Transfer Estimator
// Bertha-X Rebalanced Reach • 3-Plank Human/NPC Cannon Splash
// Outlaw Pass (20 Levels, 2000 XP/Level) • Permanent Items • Mini-Bots
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 1350, // Expanded 2700x2700 world!
  maxSquadSize: 4,
  maxWorldGroups: 10,
  maxWorldBots: 3,     // Gradual Fortress Bot respawns up to 3 far from players
  berthaSpawnChance: 0.40, // 40% chance per world for Bertha-X prop beside a Castle crane
  vaultCashChance: 0.50,   // 50% chance for Castle Vault to hold Dirty Money (50% empty)
  marketListingMs: 7 * 24 * 60 * 60 * 1000, // 7 days before unsold Black Market items return
  deckTileSize: 3.4,
  wallHeight: 3.2,
  roofThickness: 0.32,
  storyHeight: 3.52,
  maxStories: 3,
  maxDeckTilesHalf: 2,
  deckHeight: 9.8,
  chassisHipY: 5.5,
  cannonMaxYawDeg: 70,
  cannonMaxYawRad: (70 * Math.PI) / 180,
  cannonMaxReserveAmmo: 50,
  humanSplashPlanks: 3,              // 3 planks (10.2 units) blast radius vs players & human NPCs
  humanSplashRadius: 3.4 * 3,        // 10.2 world units
  playerInvSlots: 10,
  supplyCrateSlots: 20,              // Double player inventory (20 slots)
  rackMaxCrates: 4,                  // 2 upper + 2 lower shelf slots per Metal Supply Rack
  chestInvSlots: 30,
  extractionRadius: 44,
  squadDurationMs: 20 * 60 * 1000,   // 20 minutes per squad on a map
  soloTransferWaitMs: 5 * 60 * 1000, // 5 minutes alone triggers transfer check
  extractDurationSec: 120,
  extractLeaveGraceSec: 5,           // 5s to return if Walker or member leaves circle
  retreatDurationSec: 60,
  bedClaimHoldSec: 10,
  strandedReturnDist: 46
};

// Local positions for the 4 Supply Crates seated on a Metal Supply Rack (2 bottom + 2 top)
export const RACK_SLOT_OFFSETS = [
  { lx: -0.58, ly: 0.16, lz: 0 }, // Bottom Left
  { lx:  0.58, ly: 0.16, lz: 0 }, // Bottom Right
  { lx: -0.58, ly: 1.16, lz: 0 }, // Top Left
  { lx:  0.58, ly: 1.16, lz: 0 }  // Top Right
];

// Supply Crate Quick-Transfer Filter Classes (cycled with [C])
export const SUPPLY_FILTER_ORDER = ["all", "health", "materials", "ammo", "parts"];
export const SUPPLY_FILTERS = {
  all:       { id: "all",       name: "All (Mixed)", color: "#facc15" },
  health:    { id: "health",    name: "Health",      color: "#4ade80" },
  materials: { id: "materials", name: "Materials",   color: "#38bdf8" },
  ammo:      { id: "ammo",      name: "Ammo",        color: "#fb923c" },
  parts:     { id: "parts",     name: "Parts",       color: "#c084fc" }
};

// ==================== 3 BIOMES (EQUAL PROBABILITY: 1/3 EACH) ====================
export const BIOMES = {
  desert: {
    id: "desert",
    name: "Outlaw Desert",
    weight: 1,
    skyHex: 0xc99c63,
    stormSkyHex: 0x9a4a1a,
    stormParticleHex: 0xf97316,
    stormName: "SANDSTORM",
    groundLow: "#b4834c",
    groundHigh: "#ecc896",
    cliffCol: "#8d5734",
    stoneCol: "#c99b6a",
    roadCol: "#8c653e",
    roofCol: "#6d3f25",
    mapBg: "#7a5632",
    treeType: "cactus"
  },
  grassland: {
    id: "grassland",
    name: "Highland Plains",
    weight: 1,
    skyHex: 0x8db8d8,
    stormSkyHex: 0x3b4d3f,
    stormParticleHex: 0x94a3b8,
    stormName: "TEMPEST",
    groundLow: "#3f6a34",
    groundHigh: "#6f9c4b",
    cliffCol: "#5a5d58",
    stoneCol: "#858984",
    roadCol: "#7c6548",
    roofCol: "#7c2d23",
    mapBg: "#315229",
    treeType: "pine"
  },
  snow: {
    id: "snow",
    name: "Frostbite Tundra",
    weight: 1,
    skyHex: 0xb9cfe3,
    stormSkyHex: 0x4b6378,
    stormParticleHex: 0xe2f1ff,
    stormName: "BLIZZARD",
    groundLow: "#b9cde0",
    groundHigh: "#f1f7fc",
    cliffCol: "#526375",
    stoneCol: "#8fa3b8",
    roadCol: "#728294",
    roofCol: "#34495e",
    mapBg: "#6a7f96",
    treeType: "snow_pine"
  }
};

// ==================== 5 RARITY TIERS + UNIQUE CHROMIUM CLASS ====================
export const RARITIES = {
  common:    { id: "common",    rank: 1, name: "Basic",     color: "#22c55e", bg: "#14532d", smokeHex: 0x4ade80, ammoDmgMult: 1.00, healMult: 1.00 },
  rare:      { id: "rare",      rank: 2, name: "Rare",      color: "#3b82f6", bg: "#1e3a8a", smokeHex: 0x60a5fa, ammoDmgMult: 1.25, healMult: 1.35 },
  epic:      { id: "epic",      rank: 3, name: "Epic",      color: "#a855f7", bg: "#581c87", smokeHex: 0xc084fc, ammoDmgMult: 1.55, healMult: 1.75 },
  legendary: { id: "legendary", rank: 4, name: "Golden",    color: "#eab308", bg: "#713f12", smokeHex: 0xfacc15, ammoDmgMult: 1.90, healMult: 2.25 },
  mythic:    { id: "mythic",    rank: 5, name: "Legendary", color: "#ef4444", bg: "#7f1d1d", smokeHex: 0xf87171, ammoDmgMult: 2.35, healMult: 2.90 },
  chromium:  { id: "chromium",  rank: 6, name: "Chromium",  color: "#d4dce6", bg: "#374151", smokeHex: 0xe2e8f0, ammoDmgMult: 1.00, healMult: 1.00, uniqueClass: true }
};

export const STANDARD_RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythic"];
export const RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythic", "chromium"];

export function isRarityCraftable(rarityId) {
  return rarityId !== "legendary" && rarityId !== "mythic" && rarityId !== "chromium";
}

// ==================== SCRAP & ARMOR MATERIALS ====================
export const SCRAPS = {
  metal:      { id: "metal",      itemId: "scrap_metal",      name: "Scrap Metal",        rarity: "common", icon: "⚙", color: "#94a3b8", useDesc: "Primary material for crafting metal parts, ammunition, and repairing iron/steel modules." },
  wood:       { id: "wood",       itemId: "scrap_wood",       name: "Timber Planks",      rarity: "common", icon: "🪵", color: "#b45309", useDesc: "Used to craft wooden deck panels, walls, beds, stairs, and repair wooden structures." },
  plastic:    { id: "plastic",    itemId: "scrap_plastic",    name: "Polymer Scrap",      rarity: "rare",   icon: "🧪", color: "#38bdf8", useDesc: "Used for glass windshields, windows, beds, and advanced reinforced machinery." },
  brass:      { id: "brass",      itemId: "scrap_brass",      name: "Steam Brass",        rarity: "rare",   icon: "🔔", color: "#eab308", useDesc: "High-grade alloy required for rare/epic weapons, cannons, armor plating, and shells." },
  cores:      { id: "cores",      itemId: "scrap_cores",      name: "Aether Coils",       rarity: "epic",   icon: "⚡", color: "#c084fc", useDesc: "Rare energy coils required to fabricate Epic engines, generators, legs, and high-tier ammo." },
  tank_steel: { id: "tank_steel", itemId: "scrap_tank_steel", name: "Tank Armor Alloy",   rarity: "rare",   icon: "🛡", color: "#84cc16", useDesc: "Rolled olive-green military steel alloy used to craft and repair Epic Tank Armor Walker structures." },
  tungsten:   { id: "tungsten",   itemId: "scrap_tungsten",   name: "Ballistic Tungsten", rarity: "epic",   icon: "🔩", color: "#a855f7", useDesc: "Ultra-dense ballistic alloy scavenged from Castle Keep, Fortress Bots & wrecks. Required to craft blast-proof Tank Armor and repair Bertha-X." }
};

export const SCRAP_ORDER = ["metal", "wood", "plastic", "brass", "cores", "tank_steel", "tungsten"];

// ==================== COMPLETE WALKER PARTS CATALOG ====================
export const PARTS = {
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 560, reqTorque: 40, maxSpeed: 20, turnRate: 0.65, hp: 360,
    craft: { metal: 42, wood: 24, brass: 6 }, craftQty: 1, repairMat: "metal"
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 850, reqTorque: 75, maxSpeed: 20.6, turnRate: 0.67, hp: 520,
    craft: { metal: 85, brass: 38, plastic: 24 }, craftQty: 1, repairMat: "metal"
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 1180, reqTorque: 120, maxSpeed: 21.2, turnRate: 0.69, hp: 720,
    craft: { metal: 145, brass: 75, plastic: 48, cores: 18 }, craftQty: 1, repairMat: "metal"
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 1600, reqTorque: 175, maxSpeed: 21.8, turnRate: 0.71, hp: 980,
    craft: null, lootOnly: true, repairMat: "brass"
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 2150, reqTorque: 240, maxSpeed: 22.4, turnRate: 0.73, hp: 1400,
    craft: null, lootOnly: true, repairMat: "brass"
  },

  // --- DECK PANELS (WOOD / METAL / TANK ARMOR) ---
  panel_wood: {
    id: "panel_wood", slot: "deck", category: "panel", material: "wood", rarity: "common",
    name: "Wood Deck Panel", weight: 5, powerUse: 0, hp: 140, craft: { wood: 10, metal: 3 }, craftQty: 1, repairMat: "wood"
  },
  panel_iron: {
    id: "panel_iron", slot: "deck", category: "panel", material: "metal", rarity: "rare",
    name: "Metal Deck Panel", weight: 9, powerUse: 0, hp: 290, craft: { metal: 16, brass: 6 }, craftQty: 1, repairMat: "metal"
  },
  panel_tank: {
    id: "panel_tank", slot: "deck", category: "panel", material: "tank", rarity: "epic",
    name: "Tank Armor Deck Panel", weight: 15, powerUse: 0, hp: 520, craft: { tank_steel: 14, tungsten: 4, metal: 12 }, craftQty: 1, repairMat: "tank_steel"
  },

  // --- WALLS, WINDOWS, WINDSHIELDS, DOORS & FENCES ---
  wall_wood: {
    id: "wall_wood", slot: "deck", category: "wall", wallType: "solid", material: "wood", rarity: "common",
    name: "Wood Wall", weight: 7, powerUse: 0, hp: 160, craft: { wood: 12, metal: 4 }, craftQty: 1, repairMat: "wood"
  },
  wall_metal: {
    id: "wall_metal", slot: "deck", category: "wall", wallType: "solid", material: "metal", rarity: "rare",
    name: "Metal Wall", weight: 13, powerUse: 0, hp: 340, craft: { metal: 20, brass: 7 }, craftQty: 1, repairMat: "metal"
  },
  wall_tank: {
    id: "wall_tank", slot: "deck", category: "wall", wallType: "solid", material: "tank", rarity: "epic",
    name: "Tank Armor Wall", weight: 21, powerUse: 0, hp: 620, craft: { tank_steel: 18, tungsten: 5, metal: 14 }, craftQty: 1, repairMat: "tank_steel"
  },
  window_wood: {
    id: "window_wood", slot: "deck", category: "wall", wallType: "window", material: "wood", rarity: "common",
    name: "Wood Window Wall", weight: 6, powerUse: 0, hp: 140, craft: { wood: 12, plastic: 6 }, craftQty: 1, repairMat: "wood"
  },
  window_metal: {
    id: "window_metal", slot: "deck", category: "wall", wallType: "window", material: "metal", rarity: "rare",
    name: "Metal Window Wall", weight: 11, powerUse: 0, hp: 300, craft: { metal: 20, brass: 6, plastic: 8 }, craftQty: 1, repairMat: "metal"
  },
  window_tank: {
    id: "window_tank", slot: "deck", category: "wall", wallType: "window", material: "tank", rarity: "epic",
    name: "Tank Armor Window Wall", weight: 18, powerUse: 0, hp: 540, craft: { tank_steel: 16, tungsten: 4, plastic: 10, metal: 12 }, craftQty: 1, repairMat: "tank_steel"
  },
  windshield_wood: {
    id: "windshield_wood", slot: "deck", category: "wall", wallType: "windshield", material: "wood", rarity: "common",
    name: "Wood Wide Windshield", weight: 6, powerUse: 0, hp: 135, craft: { wood: 12, plastic: 10 }, craftQty: 1, repairMat: "wood"
  },
  windshield_metal: {
    id: "windshield_metal", slot: "deck", category: "wall", wallType: "windshield", material: "metal", rarity: "rare",
    name: "Metal Wide Windshield", weight: 10, powerUse: 0, hp: 280, craft: { metal: 20, brass: 8, plastic: 12 }, craftQty: 1, repairMat: "metal"
  },
  windshield_tank: {
    id: "windshield_tank", slot: "deck", category: "wall", wallType: "windshield", material: "tank", rarity: "epic",
    name: "Tank Armor Windshield", weight: 17, powerUse: 0, hp: 500, craft: { tank_steel: 16, tungsten: 4, plastic: 14, metal: 10 }, craftQty: 1, repairMat: "tank_steel"
  },
  door_wood: {
    id: "door_wood", slot: "deck", category: "door", wallType: "door", material: "wood", rarity: "common",
    name: "Wood Door Wall", weight: 7, powerUse: 0, hp: 150, craft: { wood: 14, metal: 6 }, craftQty: 1, repairMat: "wood"
  },
  door_metal: {
    id: "door_metal", slot: "deck", category: "door", wallType: "door", material: "metal", rarity: "rare",
    name: "Metal Door Wall", weight: 13, powerUse: 0, hp: 320, craft: { metal: 24, brass: 10 }, craftQty: 1, repairMat: "metal"
  },
  door_tank: {
    id: "door_tank", slot: "deck", category: "door", wallType: "door", material: "tank", rarity: "epic",
    name: "Tank Armor Hatch Door", weight: 22, powerUse: 0, hp: 580, craft: { tank_steel: 20, tungsten: 6, metal: 16 }, craftQty: 1, repairMat: "tank_steel"
  },
  fence_wood: {
    id: "fence_wood", slot: "deck", category: "fence", material: "wood", rarity: "common",
    name: "Wood Safety Rail", weight: 4, powerUse: 0, hp: 90, craft: { wood: 8, metal: 2 }, craftQty: 1, repairMat: "wood"
  },
  fence_metal: {
    id: "fence_metal", slot: "deck", category: "fence", material: "metal", rarity: "rare",
    name: "Metal Safety Rail", weight: 7, powerUse: 0, hp: 190, craft: { metal: 14, brass: 4 }, craftQty: 1, repairMat: "metal"
  },
  fence_tank: {
    id: "fence_tank", slot: "deck", category: "fence", material: "tank", rarity: "epic",
    name: "Tank Armor Guardrail", weight: 11, powerUse: 0, hp: 360, craft: { tank_steel: 10, tungsten: 2, metal: 8 }, craftQty: 1, repairMat: "tank_steel"
  },

  // --- ROOFS & STAIRS ---
  roof_wood: {
    id: "roof_wood", slot: "deck", category: "roof", roofType: "solid", material: "wood", rarity: "common",
    name: "Wood Roof", weight: 5, powerUse: 0, hp: 130, craft: { wood: 12, metal: 3 }, craftQty: 1, repairMat: "wood"
  },
  roof_metal: {
    id: "roof_metal", slot: "deck", category: "roof", roofType: "solid", material: "metal", rarity: "rare",
    name: "Metal Roof", weight: 10, powerUse: 0, hp: 280, craft: { metal: 18, brass: 6 }, craftQty: 1, repairMat: "metal"
  },
  roof_tank: {
    id: "roof_tank", slot: "deck", category: "roof", roofType: "solid", material: "tank", rarity: "epic",
    name: "Tank Armor Roof", weight: 16, powerUse: 0, hp: 510, craft: { tank_steel: 15, tungsten: 4, metal: 12 }, craftQty: 1, repairMat: "tank_steel"
  },
  roof_hatch_wood: {
    id: "roof_hatch_wood", slot: "deck", category: "roof", roofType: "hatch", material: "wood", rarity: "common",
    name: "Wood Ladder-Hatch Roof", weight: 5, powerUse: 0, hp: 120, craft: { wood: 14, metal: 5 }, craftQty: 1, repairMat: "wood"
  },
  roof_hatch_metal: {
    id: "roof_hatch_metal", slot: "deck", category: "roof", roofType: "hatch", material: "metal", rarity: "rare",
    name: "Metal Ladder-Hatch Roof", weight: 9, powerUse: 0, hp: 260, craft: { metal: 20, brass: 8 }, craftQty: 1, repairMat: "metal"
  },
  roof_hatch_tank: {
    id: "roof_hatch_tank", slot: "deck", category: "roof", roofType: "hatch", material: "tank", rarity: "epic",
    name: "Tank Armor Hatch Roof", weight: 15, powerUse: 0, hp: 470, craft: { tank_steel: 16, tungsten: 4, metal: 12 }, craftQty: 1, repairMat: "tank_steel"
  },
  stairs_wood: {
    id: "stairs_wood", slot: "deck", category: "stairs", material: "wood", rarity: "common",
    name: "Wood Diagonal Stairs", weight: 8, powerUse: 0, hp: 145, craft: { wood: 18, metal: 6 }, craftQty: 1, repairMat: "wood"
  },
  stairs_metal: {
    id: "stairs_metal", slot: "deck", category: "stairs", material: "metal", rarity: "rare",
    name: "Metal Diagonal Stairs", weight: 14, powerUse: 0, hp: 310, craft: { metal: 26, brass: 10 }, craftQty: 1, repairMat: "metal"
  },
  stairs_tank: {
    id: "stairs_tank", slot: "deck", category: "stairs", material: "tank", rarity: "epic",
    name: "Tank Armor Stairs", weight: 23, powerUse: 0, hp: 560, craft: { tank_steel: 22, tungsten: 6, metal: 16 }, craftQty: 1, repairMat: "tank_steel"
  },

  // --- LADDERS & RESPAWN BEDS ---
  ladder_common: {
    id: "ladder_common", slot: "deck", category: "ladder", ladderType: "boarding", rarity: "common",
    name: "Boarding Ladder (Ground)", weight: 10, powerUse: 0, hp: 160, craft: { wood: 16, metal: 14 }, craftQty: 1, repairMat: "metal"
  },
  ladder_interior: {
    id: "ladder_interior", slot: "deck", category: "ladder", ladderType: "interior", rarity: "common",
    name: "Interior Roof Ladder", weight: 6, powerUse: 0, hp: 140, craft: { wood: 12, metal: 8 }, craftQty: 1, repairMat: "wood"
  },
  bed_wood: {
    id: "bed_wood", slot: "deck", category: "bed", material: "wood", rarity: "common",
    name: "Outlaw Cot (Respawn)", weight: 14, powerUse: 0, hp: 140, craft: { wood: 24, plastic: 12, metal: 8 }, craftQty: 1, repairMat: "wood"
  },
  bed_metal: {
    id: "bed_metal", slot: "deck", category: "bed", material: "metal", rarity: "rare",
    name: "Armored Bunk (Respawn)", weight: 22, powerUse: 0, hp: 280, craft: { metal: 36, brass: 14, plastic: 14 }, craftQty: 1, repairMat: "metal"
  },
  bed_tank: {
    id: "bed_tank", slot: "deck", category: "bed", material: "tank", rarity: "epic",
    name: "Tank-Plated Bunk (Respawn)", weight: 32, powerUse: 0, hp: 480, craft: { tank_steel: 24, tungsten: 6, plastic: 16, metal: 18 }, craftQty: 1, repairMat: "tank_steel"
  },

  // --- ENGINES ---
  engine_common: {
    id: "engine_common", slot: "deck", category: "engine", rarity: "common", name: "Coal Boiler Mk I",
    torque: 55, weight: 65, powerUse: 12, hp: 240, craft: { metal: 38, wood: 26, brass: 8 }, craftQty: 1, repairMat: "metal"
  },
  engine_rare: {
    id: "engine_rare", slot: "deck", category: "engine", rarity: "rare", name: "Pressurized Steam Drive",
    torque: 95, weight: 95, powerUse: 20, hp: 330, craft: { metal: 78, brass: 42, plastic: 22 }, craftQty: 1, repairMat: "metal"
  },
  engine_epic: {
    id: "engine_epic", slot: "deck", category: "engine", rarity: "epic", name: "Aether-Turbine Engine",
    torque: 145, weight: 130, powerUse: 32, hp: 450, craft: { metal: 130, brass: 82, plastic: 38, cores: 22 }, craftQty: 1, repairMat: "metal"
  },
  engine_legendary: {
    id: "engine_legendary", slot: "deck", category: "engine", rarity: "legendary", name: "Solar-Brass Reactor",
    torque: 205, weight: 170, powerUse: 46, hp: 600, craft: null, lootOnly: true, repairMat: "brass"
  },
  engine_mythic: {
    id: "engine_mythic", slot: "deck", category: "engine", rarity: "mythic", name: "Crimson Inferno Core",
    torque: 280, weight: 215, powerUse: 62, hp: 780, craft: null, lootOnly: true, repairMat: "brass"
  },

  // --- GENERATORS ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 45, weight: 50, powerUse: 0, hp: 200, craft: { metal: 30, wood: 20, brass: 14 }, craftQty: 1, repairMat: "metal"
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 80, weight: 78, powerUse: 0, hp: 280, craft: { metal: 68, brass: 46, plastic: 26 }, craftQty: 1, repairMat: "metal"
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 130, weight: 112, powerUse: 0, hp: 380, craft: { metal: 115, brass: 82, plastic: 48, cores: 24 }, craftQty: 1, repairMat: "metal"
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 195, weight: 150, powerUse: 0, hp: 520, craft: null, lootOnly: true, repairMat: "brass"
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 285, weight: 195, powerUse: 0, hp: 680, craft: null, lootOnly: true, repairMat: "brass"
  },

  // --- HEAVY FIELD CANNONS ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "common",
    name: "WW2 75mm Field Cannon", damage: 76.8, range: 240, reloadSec: 2.3, projSpeed: 155,
    weight: 45, powerUse: 10, hp: 160, craft: { metal: 36, wood: 16, brass: 10 }, craftQty: 1, repairMat: "metal"
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "rare",
    name: "WW2 88mm Rifled Gun", damage: 76.8, range: 290, reloadSec: 2.1, projSpeed: 185,
    weight: 62, powerUse: 16, hp: 220, craft: { metal: 68, brass: 42, plastic: 18 }, craftQty: 1, repairMat: "metal"
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "epic",
    name: "WW2 105mm Siege Howitzer", damage: 76.8, range: 345, reloadSec: 1.85, projSpeed: 215,
    weight: 84, powerUse: 24, hp: 300, craft: { metal: 120, brass: 76, plastic: 32, cores: 20 }, craftQty: 1, repairMat: "metal"
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "legendary",
    name: "WW2 128mm Naval Turret", damage: 76.8, range: 410, reloadSec: 1.6, projSpeed: 250,
    weight: 108, powerUse: 34, hp: 400, craft: null, lootOnly: true, repairMat: "brass"
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "mythic",
    name: "Crimson 155mm Dreadnought", damage: 76.8, range: 480, reloadSec: 1.35, projSpeed: 290,
    weight: 140, powerUse: 48, hp: 520, craft: null, lootOnly: true, repairMat: "brass"
  },

  // --- UNIQUE CHROMIUM CLASS: BERTHA-X 420MM SIEGE MORTAR (MATCHES GREEN CANNON REACH) ---
  cannon_bertha_chromium: {
    id: "cannon_bertha_chromium", slot: "deck", category: "cannon",
    cannonType: "bertha", caliber: "bertha", rarity: "chromium", uniqueClass: true,
    name: "Bertha-X (420mm)",
    damage: 230.4,
    range: 265,
    reloadSec: 4.5,
    projSpeed: 120,
    gravity: 48,
    spreadRad: 0.082,
    splashRadius: 16.5,
    playerSplashMult: 3,
    penetratesMetal: true,
    weight: 420,
    powerUse: 144,
    hp: 640,
    craft: null, lootOnly: true, worldPropOnly: true, carryable: true,
    repairMat: "tungsten"
  },

  // --- AUTOCANNONS ---
  autocannon_common: {
    id: "autocannon_common", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "common",
    name: "Rusty 40mm Autocannon", damage: 35.2, range: 265, magSize: 15, fireIntervalSec: 0.42, reloadSec: 2.0, projSpeed: 235,
    weight: 38, powerUse: 12, hp: 145, craft: { metal: 44, brass: 22, plastic: 8 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_rare: {
    id: "autocannon_rare", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "rare",
    name: "Naval 57mm Autocannon", damage: 35.2, range: 315, magSize: 15, fireIntervalSec: 0.40, reloadSec: 2.0, projSpeed: 270,
    weight: 54, powerUse: 18, hp: 200, craft: { metal: 80, brass: 48, plastic: 22 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_epic: {
    id: "autocannon_epic", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "epic",
    name: "OTO-76 Rapid Autocannon", damage: 35.2, range: 370, magSize: 15, fireIntervalSec: 0.38, reloadSec: 2.0, projSpeed: 305,
    weight: 74, powerUse: 26, hp: 275, craft: { metal: 132, brass: 84, plastic: 38, cores: 22 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_legendary: {
    id: "autocannon_legendary", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "legendary",
    name: "Gilded Super-Rapid 76mm", damage: 35.2, range: 430, magSize: 15, fireIntervalSec: 0.36, reloadSec: 2.0, projSpeed: 345,
    weight: 96, powerUse: 36, hp: 365, craft: null, lootOnly: true, repairMat: "brass"
  },
  autocannon_mythic: {
    id: "autocannon_mythic", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "mythic",
    name: "Crimson Flak-Melara Mk V", damage: 35.2, range: 495, magSize: 15, fireIntervalSec: 0.34, reloadSec: 2.0, projSpeed: 390,
    weight: 124, powerUse: 50, hp: 480, craft: null, lootOnly: true, repairMat: "brass"
  },

  helm_common: {
    id: "helm_common", slot: "deck", category: "helm", rarity: "common", name: "Brass Ship's Helm",
    weight: 20, powerUse: 4, hp: 220, craft: { wood: 24, brass: 16, metal: 10 }, craftQty: 1, repairMat: "wood"
  },
  cargo_common: {
    id: "cargo_common", slot: "deck", category: "cargo", rarity: "common", name: "Iron Loot Chest (30 Slots)",
    weight: 22, powerUse: 0, hp: 240, craft: { wood: 26, metal: 24, brass: 8 }, craftQty: 1, repairMat: "metal"
  },
  rack_common: {
    id: "rack_common", slot: "deck", category: "rack", material: "metal", rarity: "common",
    name: "Metal Supply Rack (4 Crates)", weight: 18, powerUse: 0, hp: 220,
    craft: { metal: 28, brass: 8 }, craftQty: 1, repairMat: "metal"
  },

  // ==================== PERMANENT OUTLAW PASS COSMETICS & MUSICAL HORN ====================
  horn_musical: {
    id: "horn_musical", slot: "deck", category: "horn", hornStyle: "musical", rarity: "epic",
    name: "Outlaw Calliope Musical Horn", weight: 0, powerUse: 0, hp: 140,
    craft: null, lootOnly: true, passReward: true, permanent: true, repairMat: "brass"
  },
  cosmetic_bot_epic: {
    id: "cosmetic_bot_epic", slot: "deck", category: "cosmetic", botStyle: "epic", rarity: "epic",
    name: "Mini Fortress Bot (Epic)", weight: 0, powerUse: 0, hp: 120,
    craft: null, lootOnly: true, passReward: true, permanent: true, repairMat: "brass"
  },
  cosmetic_bot_gold: {
    id: "cosmetic_bot_gold", slot: "deck", category: "cosmetic", botStyle: "legendary", rarity: "legendary",
    name: "Mini Fortress Bot (Golden)", weight: 0, powerUse: 0, hp: 120,
    craft: null, lootOnly: true, passReward: true, permanent: true, repairMat: "brass"
  }
};

// ==================== OUTLAW PASS (20-LEVEL SEASON BATTLE PASS) ====================
export const OUTLAW_PASS = {
  name: "Outlaw Pass",
  xpPerLevel: 2000,         // 2,000 XP/level (40,000 XP total)
  maxLevel: 20,
  extractBonusMult: 1.10,   // +10% bonus XP on clean Beacon extraction
  retreatPenaltyMult: 0.60, // -40% XP penalty on Emergency Retreat
  deathKeepMult: 0.30,      // Keep 30% XP on death/disconnect/storm
  xpRewards: {
    npcVillager: 25,
    npcGuard: 35,
    npcKnight: 50,
    fortressBot: 180,
    fortressBotAssist: 90,
    playerKill: 240,
    bedClaim: 350
  },
  levels: [
    {
      level: 1, rarity: "common", permanent: false,
      title: "Outlaw Scrap Crate",
      summary: "45× Scrap Metal + 45× Timber Planks",
      rewards: [{ kind: "item", itemId: "scrap_metal", qty: 45 }, { kind: "item", itemId: "scrap_wood", qty: 45 }]
    },
    {
      level: 2, rarity: "rare", permanent: false,
      title: "Alloy Reserve Pack",
      summary: "35× Polymer Scrap + 35× Steam Brass",
      rewards: [{ kind: "item", itemId: "scrap_plastic", qty: 35 }, { kind: "item", itemId: "scrap_brass", qty: 35 }]
    },
    {
      level: 3, rarity: "common", permanent: false,
      title: "Fortress Builder Haul",
      summary: "60× Scrap Metal + 60× Timber Planks + 25× Steam Brass",
      rewards: [{ kind: "item", itemId: "scrap_metal", qty: 60 }, { kind: "item", itemId: "scrap_wood", qty: 60 }, { kind: "item", itemId: "scrap_brass", qty: 25 }]
    },
    {
      level: 4, rarity: "epic", permanent: true,
      title: "Outlaw Musical Brass Horn",
      summary: "PERMANENT • Plays a desert melody when holding [H]",
      rewards: [{ kind: "part", partId: "horn_musical", qty: 1, permanent: true }]
    },
    {
      level: 5, rarity: "rare", permanent: false,
      title: "Heavy Foundry Bundle",
      summary: "45× Polymer Scrap + 45× Steam Brass + 50× Scrap Metal",
      rewards: [{ kind: "item", itemId: "scrap_plastic", qty: 45 }, { kind: "item", itemId: "scrap_brass", qty: 45 }, { kind: "item", itemId: "scrap_metal", qty: 50 }]
    },
    {
      level: 6, rarity: "epic", permanent: false,
      title: "Kingdom Feast Crate",
      summary: "10× Kingdom Spiced Stew (Epic Food)",
      rewards: [{ kind: "item", itemId: "food_epic", qty: 10 }]
    },
    {
      level: 7, rarity: "epic", permanent: false,
      title: "Field Surgeon Pack",
      summary: "10× Steam Med-Injector (Epic Medkit)",
      rewards: [{ kind: "item", itemId: "med_epic", qty: 10 }]
    },
    {
      level: 8, rarity: "epic", permanent: false,
      title: "Aether Coil Shipment",
      summary: "25× Aether Coils + 35× Steam Brass",
      rewards: [{ kind: "item", itemId: "scrap_cores", qty: 25 }, { kind: "item", itemId: "scrap_brass", qty: 35 }]
    },
    {
      level: 9, rarity: "epic", permanent: false,
      title: "Survivalist Mega Pack",
      summary: "10× Kingdom Spiced Stew + 10× Steam Med-Injector",
      rewards: [{ kind: "item", itemId: "food_epic", qty: 10 }, { kind: "item", itemId: "med_epic", qty: 10 }]
    },
    {
      level: 10, rarity: "epic", permanent: true,
      title: "Mini Fortress Bot (Epic)",
      summary: "PERMANENT • Animated miniature purple bot for your deck",
      rewards: [{ kind: "part", partId: "cosmetic_bot_epic", qty: 1, permanent: true }]
    },
    {
      level: 11, rarity: "legendary", permanent: false,
      title: "Golden Artillery Cache",
      summary: "20× Golden Heavy Shells + 20× Golden Auto Shells",
      rewards: [{ kind: "item", itemId: "ammo_heavy_legendary", qty: 20 }, { kind: "item", itemId: "ammo_auto_legendary", qty: 20 }]
    },
    {
      level: 12, rarity: "legendary", permanent: false,
      title: "Golden Broadside Pack",
      summary: "22× Golden Heavy Shells + 25× Golden Auto Shells",
      rewards: [{ kind: "item", itemId: "ammo_heavy_legendary", qty: 22 }, { kind: "item", itemId: "ammo_auto_legendary", qty: 25 }]
    },
    {
      level: 13, rarity: "mythic", permanent: false,
      title: "Legendary Ordinance Crate",
      summary: "20× Legendary Heavy Shells + 20× Legendary Auto Shells",
      rewards: [{ kind: "item", itemId: "ammo_heavy_mythic", qty: 20 }, { kind: "item", itemId: "ammo_auto_mythic", qty: 20 }]
    },
    {
      level: 14, rarity: "mythic", permanent: false,
      title: "Crimson Warhead Supply",
      summary: "22× Legendary Heavy Shells + 25× Legendary Auto Shells",
      rewards: [{ kind: "item", itemId: "ammo_heavy_mythic", qty: 22 }, { kind: "item", itemId: "ammo_auto_mythic", qty: 25 }]
    },
    {
      level: 15, rarity: "legendary", permanent: true,
      title: "Mini Fortress Bot (Golden)",
      summary: "PERMANENT • Animated miniature golden bot for your deck",
      rewards: [{ kind: "part", partId: "cosmetic_bot_gold", qty: 1, permanent: true }]
    },
    {
      level: 16, rarity: "legendary", permanent: false,
      title: "Gilded Arc Generator",
      summary: "1× Gilded Arc Generator (+195W Golden)",
      rewards: [{ kind: "part", partId: "gen_legendary", qty: 1, permanent: false }]
    },
    {
      level: 17, rarity: "legendary", permanent: false,
      title: "Solar-Brass Reactor",
      summary: "1× Solar-Brass Reactor (205 Nm Golden Engine)",
      rewards: [{ kind: "part", partId: "engine_legendary", qty: 1, permanent: false }]
    },
    {
      level: 18, rarity: "legendary", permanent: false,
      title: "Gilded Piston Legs",
      summary: "1× Gilded Piston Legs (1600kg Golden Chassis)",
      rewards: [{ kind: "part", partId: "legs_legendary", qty: 1, permanent: false }]
    },
    {
      level: 19, rarity: "legendary", permanent: false,
      title: "WW2 128mm Naval Turret",
      summary: "1× WW2 128mm Naval Turret (Golden Heavy Cannon)",
      rewards: [{ kind: "part", partId: "cannon_legendary", qty: 1, permanent: false }]
    },
    {
      level: 20, rarity: "mythic", permanent: true,
      title: "Crimson 155mm Dreadnought",
      summary: "PERMANENT • Legendary Heavy Cannon (Survives wipes & losses!)",
      rewards: [{ kind: "part", partId: "cannon_mythic", qty: 1, permanent: true }]
    }
  ]
};

export function getOutlawPassProgress(totalXp = 0) {
  const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  const per = OUTLAW_PASS.xpPerLevel;
  const maxLv = OUTLAW_PASS.maxLevel;
  const level = Math.min(maxLv, Math.floor(xp / per));
  const curLevelXp = level >= maxLv ? per : (xp % per);
  const pct = level >= maxLv ? 100 : Math.round((curLevelXp / per) * 100);
  return { xp, level, maxLevel: maxLv, curLevelXp, nextLevelXp: per, pct };
}

// ==================== UNIFIED INVENTORY ITEM CATALOG ====================
export const ITEMS = {};

for (const k of SCRAP_ORDER) {
  const sc = SCRAPS[k];
  ITEMS[sc.itemId] = {
    id: sc.itemId, kind: "scrap", scrapKey: k, name: sc.name, rarity: sc.rarity,
    maxStack: 30, previewShape: "scrap", desc: sc.useDesc
  };
}

const FOOD_DEFS = [
  { id: "food_common",    rarity: "common",    name: "Canned Desert Beans",   regenTotal: 25,  regenSec: 12, desc: "Consumable Food. Slowly regenerates +25 HP over 12s." },
  { id: "food_rare",      rarity: "rare",      name: "Spiced Jerky Ration",   regenTotal: 42,  regenSec: 12, desc: "Consumable Food. Steadily regenerates +42 HP over 12s." },
  { id: "food_epic",      rarity: "epic",      name: "Kingdom Spiced Stew",   regenTotal: 65,  regenSec: 10, desc: "Consumable Food. Rich stew regenerating +65 HP over 10s." },
  { id: "food_legendary", rarity: "legendary", name: "Gilded Captain Feast",  regenTotal: 88,  regenSec: 9,  desc: "Golden Loot-Only Food. Rapidly regenerates +88 HP over 9s." },
  { id: "food_mythic",    rarity: "mythic",    name: "Crimson Aether Elixir", regenTotal: 100, regenSec: 7,  desc: "Legendary Loot-Only Food. Surges +100 HP regeneration over 7s." }
];
for (const f of FOOD_DEFS) ITEMS[f.id] = { ...f, kind: "food", maxStack: 5, previewShape: "food" };

const MED_DEFS = [
  { id: "med_common",    rarity: "common",    name: "Field Bandages",       instantHeal: 22,  desc: "Medical Kit. Instantly restores +22 HP." },
  { id: "med_rare",      rarity: "rare",      name: "Military Medkit",      instantHeal: 40,  desc: "Medical Kit. Instantly restores +40 HP." },
  { id: "med_epic",      rarity: "epic",      name: "Steam Med-Injector",   instantHeal: 62,  desc: "Medical Kit. Pressurized injector instantly restoring +62 HP." },
  { id: "med_legendary", rarity: "legendary", name: "Gilded Trauma Kit",    instantHeal: 85,  desc: "Golden Loot-Only Medkit. Instantly restores +85 HP." },
  { id: "med_mythic",    rarity: "mythic",    name: "Crimson Miracle Stim", instantHeal: 100, desc: "Legendary Loot-Only Medkit. Instantly restores full 100 HP." }
];
for (const m of MED_DEFS) ITEMS[m.id] = { ...m, kind: "medkit", maxStack: 5, previewShape: "medkit" };

const AMMO_CRAFT_HEAVY = {
  common: { metal: 10, brass: 4 },
  rare:   { metal: 18, brass: 10, plastic: 4 },
  epic:   { metal: 28, brass: 18, cores: 4 }
};
const AMMO_CRAFT_AUTO = {
  common: { metal: 12, brass: 6 },
  rare:   { metal: 22, brass: 14, plastic: 6 },
  epic:   { metal: 34, brass: 22, cores: 5 }
};

for (const rKey of STANDARD_RARITY_ORDER) {
  const r = RARITIES[rKey];
  const craftable = isRarityCraftable(rKey);
  ITEMS[`ammo_heavy_${rKey}`] = {
    id: `ammo_heavy_${rKey}`, kind: "ammo", caliber: "heavy", rarity: rKey,
    name: `${r.name} Heavy Naval Shell`, dmgMult: r.ammoDmgMult, maxStack: 25,
    craft: craftable ? AMMO_CRAFT_HEAVY[rKey] : null, craftQty: 8, lootOnly: !craftable,
    previewShape: "ammo_heavy",
    desc: `Heavy Field Cannon caliber (${r.ammoDmgMult.toFixed(2)}x damage, 3-plank blast vs humans). Fits any Heavy Cannon.${!craftable ? " Loot-only!" : ""}`
  };
  ITEMS[`ammo_auto_${rKey}`] = {
    id: `ammo_auto_${rKey}`, kind: "ammo", caliber: "auto", rarity: rKey,
    name: `${r.name} Autocannon Shell`, dmgMult: r.ammoDmgMult, maxStack: 50,
    craft: craftable ? AMMO_CRAFT_AUTO[rKey] : null, craftQty: 18, lootOnly: !craftable,
    previewShape: "ammo_auto",
    desc: `OTO Melara Autocannon caliber (${r.ammoDmgMult.toFixed(2)}x damage, 3-plank blast vs humans). Rapid-fire high-velocity rounds.${!craftable ? " Loot-only!" : ""}`
  };
}

// Unique Chromium 420mm Mortar Shell for Bertha-X
ITEMS.ammo_bertha_chromium = {
  id: "ammo_bertha_chromium", kind: "ammo", caliber: "bertha", rarity: "chromium",
  uniqueClass: true,
  name: "420mm Bertha-X Mortar Shell", dmgMult: 1.0, maxStack: 5,
  craft: null, lootOnly: true, previewShape: "ammo_bertha",
  desc: "UNIQUE CHROMIUM SHELL (420mm). High-arc mortar with Basic Heavy Cannon reach, massive 3x blast splash that penetrates houses & metal walls (stopped ONLY by Tank Armor)."
};

// Portable Supply Crate (20 Slots, indestructible, stealable, requires Metal Supply Rack to bring from Hangar)
ITEMS.supply_crate = {
  id: "supply_crate", kind: "supply_crate", rarity: "common",
  name: "Supply Crate (20 Slots)", maxStack: 10, previewShape: "supply_crate",
  desc: "Portable 20-slot lidded wooden supply crate. Hold in both hands to quick-loot or unload chests & crates with [R]/[T] and filter with [C]. Load onto a Metal Supply Rack in Hangar to bring on expeditions!"
};

// Unique Chromium Currency: Dirty Money (Stolen from Castle Vault, stacks to 50, used on Black Market)
ITEMS.dirty_money = {
  id: "dirty_money", kind: "currency", rarity: "chromium", uniqueClass: true,
  name: "Dirty Money", maxStack: 50, previewShape: "currency",
  desc: "CHROMIUM CURRENCY (Stacks up to 50 per slot). Stolen from the Castle Kingdom Vault (50% chance to contain cash). Spent and earned in the Hangar Black Market to trade any item!"
};

function buildPartTooltip(pt) {
  const rName = RARITIES[pt.rarity]?.name || "Basic";
  const tag = pt.permanent
    ? " PERMANENT (Outlaw Pass) — survives wipes & Walker loss!"
    : pt.worldPropOnly
      ? " UNIQUE CHROMIUM CLASS — rare carryable world prop beside Castle cranes ([G] to lift)!"
      : (pt.lootOnly ? " Loot-only component!" : "");
  const blastNote = pt.material === "tank"
    ? " EPIC TANK ARMOR — stops 100% of ALL blast splash, including Bertha-X 420mm!"
    : pt.material === "metal"
      ? " Blocks 100% of standard blast splash (Bertha-X 420mm penetrates metal)."
      : "";
  if (pt.slot === "legs") return `${rName} 4-Leg Chassis. Max load ${pt.maxWeight}kg, Speed ${pt.maxSpeed} u/s, requires ${pt.reqTorque} Nm torque.${tag}`;
  if (pt.category === "engine") return `${rName} Steam Engine (${pt.torque} Nm, ${pt.weight}kg, -${pt.powerUse}W). Emits ${rName} smoke.${tag}`;
  if (pt.category === "generator") return `${rName} Power Generator (+${pt.powerOut}W, ${pt.weight}kg). Powers machinery & cannons.${tag}`;
  if (pt.category === "horn") return `Custom Musical Brass Horn (${pt.hp} HP, 0kg). Place on deck to play an Outlaw desert melody when holding [H]!${tag}`;
  if (pt.category === "cosmetic") return `Animated miniature Fortress Bot figurine (${pt.hp} HP, 0kg, no smoke). Looks around & bobs gently on your deck!${tag}`;
  if (pt.category === "cannon") {
    if (pt.cannonType === "bertha") {
      return `UNIQUE CHROMIUM 420mm Siege Mortar (${pt.damage} dmg, 3x blast splash, Basic Heavy Cannon reach, compact sightline, ${pt.weight}kg, -${pt.powerUse}W). Penetrates houses & metal!${tag}`;
    }
    return pt.cannonType === "auto"
      ? `${rName} Autocannon (${pt.damage} dmg, ${pt.projSpeed} u/s, ${pt.range}m range, 15-rd mag, -${pt.powerUse}W).${tag}`
      : `${rName} Heavy Cannon (${pt.damage} dmg, ${pt.projSpeed} u/s, ${pt.range}m range, wide splash, -${pt.powerUse}W).${tag}`;
  }
  if (pt.category === "door") {
    if (pt.material === "tank") return `Epic Tank Armor Hatch Door (${pt.hp} HP, ${pt.weight}kg). Squad-only lock.${blastNote}`;
    return pt.material === "metal"
      ? `Armored Metal Door (${pt.hp} HP, ${pt.weight}kg). Squad-only lock — enemies cannot open it!${blastNote}`
      : `Wood Door Wall (${pt.hp} HP, ${pt.weight}kg). Can be opened by any player.`;
  }
  if (pt.category === "bed") return `Respawn Bed (${pt.hp} HP, ${pt.weight}kg). Lets you respawn aboard your Walker when killed if intact and unclaimed.${blastNote}`;
  if (pt.category === "cargo") return `Walker Loot Chest (30 slots, ${pt.hp} HP). Stores loot, repair scrap, and reserve shells.`;
  if (pt.category === "rack") return `Wide Metal Supply Rack (4 Supply Crate slots: 2 upper + 2 lower, ${pt.hp} HP, ${pt.weight}kg). Required to deploy with Supply Crates from Hangar. Drops crates stacked on deck if destroyed.`;
  if (pt.category === "helm") return `Ship's Helm (${pt.hp} HP, -${pt.powerUse}W). Locks autonomous throttle, rudder, and lateral strafe.`;
  if (pt.category === "stairs") return `Walkable Diagonal Stairs (${pt.hp} HP, ${pt.weight}kg). Smooth ramp connecting floors; open storage space underneath.${blastNote}`;
  if (pt.category === "fence") return `Safety Guardrail (${pt.hp} HP, ${pt.weight}kg). Prevents accidental falls while allowing you to jump over.${blastNote}`;
  return `${rName} Walker structural part (${pt.hp} HP, ${pt.weight}kg).${blastNote} Extract to install in 3D Forge.${tag}`;
}

for (const pt of Object.values(PARTS)) {
  ITEMS[`part_${pt.id}`] = {
    id: `part_${pt.id}`, kind: "part", partId: pt.id, rarity: pt.rarity,
    name: pt.name, maxStack: 1, previewShape: pt.category || pt.slot,
    desc: buildPartTooltip(pt)
  };
}

export function getItemDef(itemId) { return ITEMS[itemId] || null; }
export function getItemRarityRank(itemId) { return RARITIES[ITEMS[itemId]?.rarity]?.rank || 1; }

export function getHighestRarityOfItems(items = []) {
  let best = "common", bestRank = 0;
  for (const it of (items || [])) {
    if (!it || (it.qty || 0) <= 0) continue;
    const rank = RARITIES[ITEMS[it.itemId]?.rarity]?.rank || 1;
    if (rank > bestRank) { bestRank = rank; best = ITEMS[it.itemId].rarity; }
  }
  return best;
}

// ==================== BLACK MARKET ITEM TYPE METADATA (FOR SORTING) ====================
const STRUCT_PART_CATS = new Set(["panel", "wall", "door", "fence", "roof", "stairs", "ladder", "bed"]);

export const MARKET_TYPES = {
  health:    { id: "health",    rank: 1, label: "Health" },
  materials: { id: "materials", rank: 2, label: "Materials" },
  ammo:      { id: "ammo",      rank: 3, label: "Ammo" },
  crate:     { id: "crate",     rank: 4, label: "Supply Crate" },
  structure: { id: "structure", rank: 5, label: "Structure" },
  gear:      { id: "gear",      rank: 6, label: "Walker Gear" },
  cosmetic:  { id: "cosmetic",  rank: 7, label: "Pass / Cosmetic" }
};

export function getMarketItemType(itemId) {
  const def = ITEMS[itemId];
  if (!def) return MARKET_TYPES.materials;
  if (def.kind === "food" || def.kind === "medkit") return MARKET_TYPES.health;
  if (def.kind === "scrap" || def.kind === "currency") return MARKET_TYPES.materials;
  if (def.kind === "ammo") return MARKET_TYPES.ammo;
  if (def.kind === "supply_crate") return MARKET_TYPES.crate;
  if (def.kind === "part" && def.partId && PARTS[def.partId]) {
    const pt = PARTS[def.partId];
    if (pt.category === "horn" || pt.category === "cosmetic") return MARKET_TYPES.cosmetic;
    if (STRUCT_PART_CATS.has(pt.category)) return MARKET_TYPES.structure;
    return MARKET_TYPES.gear;
  }
  return MARKET_TYPES.gear;
}

// ==================== SUPPLY CRATE FILTER & FAST O(N) TRANSFER HELPERS ====================
export function getSupplyFilterForItem(itemId) {
  const def = ITEMS[itemId];
  if (!def) return null;
  if (def.kind === "food" || def.kind === "medkit") return "health";
  if (def.kind === "scrap" || def.kind === "currency") return "materials";
  if (def.kind === "ammo") return "ammo";
  if (def.kind === "part") {
    if (def.partId === "cannon_bertha_chromium") return null; // Bertha-X excluded from Supply Crates
    return "parts";
  }
  return null;
}

export function itemMatchesSupplyFilter(itemId, filterId = "all") {
  const cls = getSupplyFilterForItem(itemId);
  if (!cls) return false;
  if (!filterId || filterId === "all") return true;
  return cls === filterId;
}

const MIXED_CLASSES = ["health", "materials", "ammo", "parts"];

function canFitAtLeastOne(dstSlots, itemId, dstMaxSlots) {
  const def = ITEMS[itemId];
  if (!def) return false;
  if (dstSlots.length < dstMaxSlots) return true;
  const maxStack = def.maxStack || 1;
  for (let i = 0; i < dstSlots.length; i++) {
    if (dstSlots[i].itemId === itemId && dstSlots[i].qty < maxStack) return true;
  }
  return false;
}

// Fast O(N) calculation — zero array cloning and zero 600-iteration simulation!
export function estimateTransferableUnits(srcSlots, dstSlots, dstMaxSlots, filterId = "all") {
  if (!Array.isArray(srcSlots) || !Array.isArray(dstSlots) || dstMaxSlots <= 0) return 0;

  let freeSlots = Math.max(0, dstMaxSlots - dstSlots.length);
  const partialSpace = Object.create(null);
  for (let i = 0; i < dstSlots.length; i++) {
    const d = dstSlots[i];
    if (!d || d.qty <= 0) continue;
    const maxS = ITEMS[d.itemId]?.maxStack || 1;
    if (d.qty < maxS) partialSpace[d.itemId] = (partialSpace[d.itemId] || 0) + (maxS - d.qty);
  }

  const srcByItem = Object.create(null);
  for (let i = 0; i < srcSlots.length; i++) {
    const s = srcSlots[i];
    if (!s || s.qty <= 0) continue;
    if (!itemMatchesSupplyFilter(s.itemId, filterId)) continue;
    srcByItem[s.itemId] = (srcByItem[s.itemId] || 0) + s.qty;
  }

  let total = 0;
  for (const itemId of Object.keys(srcByItem)) {
    let need = srcByItem[itemId];
    const maxS = ITEMS[itemId]?.maxStack || 1;
    const pSpace = partialSpace[itemId] || 0;
    if (pSpace > 0) {
      const take = Math.min(need, pSpace);
      total += take;
      need -= take;
      partialSpace[itemId] = pSpace - take;
    }
    if (need > 0 && freeSlots > 0) {
      const slotsNeeded = Math.ceil(need / maxS);
      const slotsUsed = Math.min(freeSlots, slotsNeeded);
      const fit = Math.min(need, slotsUsed * maxS);
      total += fit;
      freeSlots -= slotsUsed;
    }
  }
  return total;
}

export function transferOneSupplyStep(srcSlots, dstSlots, dstMaxSlots, filterId = "all", rrIdx = 0) {
  if (!Array.isArray(srcSlots) || !Array.isArray(dstSlots) || dstMaxSlots <= 0) {
    return { moved: 0, nextRrIdx: rrIdx };
  }

  let pickSlotIdx = -1;
  let nextRrIdx = rrIdx;

  if (!filterId || filterId === "all") {
    for (let attempt = 0; attempt < MIXED_CLASSES.length; attempt++) {
      const cIdx = (rrIdx + attempt) % MIXED_CLASSES.length;
      const cls = MIXED_CLASSES[cIdx];
      for (let i = 0; i < srcSlots.length; i++) {
        const sl = srcSlots[i];
        if (!sl || sl.qty <= 0) continue;
        if (getSupplyFilterForItem(sl.itemId) !== cls) continue;
        if (canFitAtLeastOne(dstSlots, sl.itemId, dstMaxSlots)) {
          pickSlotIdx = i;
          nextRrIdx = (cIdx + 1) % MIXED_CLASSES.length;
          break;
        }
      }
      if (pickSlotIdx >= 0) break;
    }
  } else {
    for (let i = 0; i < srcSlots.length; i++) {
      const sl = srcSlots[i];
      if (!sl || sl.qty <= 0) continue;
      if (!itemMatchesSupplyFilter(sl.itemId, filterId)) continue;
      if (canFitAtLeastOne(dstSlots, sl.itemId, dstMaxSlots)) {
        pickSlotIdx = i;
        break;
      }
    }
  }

  if (pickSlotIdx < 0) return { moved: 0, nextRrIdx };

  const sl = srcSlots[pickSlotIdx];
  const def = ITEMS[sl.itemId];
  const stepChunk = (def && def.kind === "currency") ? 5 : (def && (def.kind === "scrap" || def.kind === "ammo")) ? 3 : 1;
  const req = Math.min(sl.qty, stepChunk);
  const rem = addItemToSlots(dstSlots, sl.itemId, req, dstMaxSlots);
  const moved = req - rem;
  if (moved > 0) removeSlotQty(srcSlots, pickSlotIdx, moved);
  return { moved, nextRrIdx };
}

export function addItemToSlots(slots, itemId, qty, maxSlots) {
  const def = ITEMS[itemId];
  if (!def || qty <= 0) return qty;
  let rem = qty;
  const maxStack = def.maxStack || 1;
  for (let i = 0; i < slots.length && rem > 0; i++) {
    if (slots[i].itemId === itemId && slots[i].qty < maxStack) {
      const add = Math.min(rem, maxStack - slots[i].qty);
      slots[i].qty += add; rem -= add;
    }
  }
  while (rem > 0 && slots.length < maxSlots) {
    const add = Math.min(rem, maxStack);
    slots.push({ itemId, qty: add }); rem -= add;
  }
  return rem;
}

export function removeSlotQty(slots, slotIdx, qty) {
  if (slotIdx < 0 || slotIdx >= slots.length) return 0;
  const take = Math.min(slots[slotIdx].qty, qty);
  slots[slotIdx].qty -= take;
  if (slots[slotIdx].qty <= 0) slots.splice(slotIdx, 1);
  return take;
}

export function splitSlotInArray(slots, slotIdx, splitQty, maxSlots) {
  if (slotIdx < 0 || slotIdx >= slots.length) return { ok: false, reason: "Invalid slot." };
  if (slots.length >= maxSlots) return { ok: false, reason: "No empty slot available to split into!" };
  const src = slots[slotIdx];
  const amt = Math.floor(Number(splitQty) || 0);
  if (amt <= 0 || amt >= src.qty) return { ok: false, reason: "Split amount must be between 1 and stack size - 1." };
  src.qty -= amt;
  slots.splice(slotIdx + 1, 0, { itemId: src.itemId, qty: amt });
  return { ok: true };
}

export function splitEmergencyRetreatLoot(allItems) {
  const flat = [];
  for (const it of (allItems || [])) {
    if (!it || !ITEMS[it.itemId] || it.qty <= 0) continue;
    flat.push({ itemId: it.itemId, qty: it.qty, rank: getItemRarityRank(it.itemId) });
  }
  flat.sort((a, b) => a.rank - b.rank);
  let totalUnits = 0;
  for (const f of flat) totalUnits += f.qty;
  let saveQuota = Math.floor(totalUnits / 2);
  const saved = [], dropped = [];
  for (const f of flat) {
    if (saveQuota <= 0) addItemToSlots(dropped, f.itemId, f.qty, 999);
    else if (f.qty <= saveQuota) { addItemToSlots(saved, f.itemId, f.qty, 999); saveQuota -= f.qty; }
    else { addItemToSlots(saved, f.itemId, saveQuota, 999); addItemToSlots(dropped, f.itemId, f.qty - saveQuota, 999); saveQuota = 0; }
  }
  return { saved, dropped };
}

// ==================== STARTER BLUEPRINT & INVENTORY ====================
export function createStarterBlueprint() {
  const ts = ODNR_CONFIG.deckTileSize;
  const modules = [];
  for (let gz = -2; gz <= 2; gz++) {
    for (let gx = -1; gx <= 1; gx++) {
      modules.push({
        uid: `p_${gx + 2}_${gz + 2}`, partId: "panel_wood",
        lx: Math.round(gx * ts * 100) / 100, ly: 0, lz: Math.round(gz * ts * 100) / 100, rotRad: 0
      });
    }
  }
  modules.push(
    { uid: "m_cannon", partId: "cannon_common",   lx: 0,                  ly: 0, lz: -2 * ts, rotRad: 0 },
    { uid: "m_helm",   partId: "helm_common",     lx: 0,                  ly: 0, lz: -1 * ts, rotRad: 0 },
    { uid: "m_gen",    partId: "gen_common",      lx: -1 * ts,            ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_engine", partId: "engine_common",   lx:  1 * ts,            ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_cargo",  partId: "cargo_common",    lx: 0,                  ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_bed",    partId: "bed_wood",        lx: -1 * ts,            ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_ladder", partId: "ladder_common",   lx:  1.5 * ts - 0.05,   ly: 0, lz: 0,       rotRad: Math.PI * 0.5 },
    { uid: "m_win_l",  partId: "windshield_wood", lx: -(1.5 * ts - 0.15), ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 },
    { uid: "m_win_r",  partId: "windshield_wood", lx:  (1.5 * ts - 0.15), ly: 0, lz: -1 * ts, rotRad: -Math.PI * 0.5 }
  );
  return { name: "Rustbucket Mk I", legsId: "legs_common", modules };
}

export function createStarterPartInventory() {
  return {
    legs_common: 1, panel_wood: 18, panel_iron: 2, panel_tank: 0,
    wall_wood: 4, wall_metal: 0, wall_tank: 0,
    window_wood: 2, window_metal: 0, window_tank: 0,
    windshield_wood: 2, windshield_metal: 0, windshield_tank: 0,
    door_wood: 1, door_metal: 0, door_tank: 0,
    fence_wood: 4, fence_metal: 0, fence_tank: 0,
    roof_wood: 4, roof_metal: 0, roof_tank: 0,
    roof_hatch_wood: 1, roof_hatch_metal: 0, roof_hatch_tank: 0,
    stairs_wood: 1, stairs_metal: 0, stairs_tank: 0,
    ladder_common: 1, ladder_interior: 1,
    bed_wood: 1, bed_metal: 0, bed_tank: 0,
    engine_common: 1, gen_common: 1,
    cannon_common: 1, autocannon_common: 1, helm_common: 1, cargo_common: 1,
    rack_common: 1
  };
}

export function createStarterHangarStash() {
  return {
    scrap_metal: 25, scrap_wood: 25, scrap_plastic: 8, scrap_brass: 8, scrap_cores: 0,
    scrap_tank_steel: 0, scrap_tungsten: 0,
    ammo_heavy_common: 25, ammo_auto_common: 50, food_common: 3, med_common: 3
  };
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

export function clampCannonRelativeYaw(relYaw) {
  let a = relYaw;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return Math.max(-ODNR_CONFIG.cannonMaxYawRad, Math.min(ODNR_CONFIG.cannonMaxYawRad, a));
}

// ==================== WALKER MODULE COLLISION ====================
export function testModuleCollision(lx, ly, lz, mod, radius, height, isDoorOpen = false, forProjectile = false, isAlive = true) {
  if (!isAlive) return false;
  const spec = PARTS[mod.partId];
  if (!spec) return false;

  const p = getModulePos(mod);
  const rot = getModuleRotRad(mod);
  const dx = lx - p.lx, dz = lz - p.lz, dy = ly - p.ly;
  const c = Math.cos(rot), s = Math.sin(rot);
  const mx = dx * c - dz * s;
  const mz = dx * s + dz * c;

  const ts = ODNR_CONFIG.deckTileSize;
  const wh = ODNR_CONFIG.wallHeight;
  const rt = ODNR_CONFIG.roofThickness;
  const y0 = dy, y1 = dy + height;

  if (spec.category === "panel") {
    if (!forProjectile) return false;
    return Math.abs(mx) <= ts * 0.5 + radius && Math.abs(mz) <= ts * 0.5 + radius && y1 >= -0.72 && y0 <= 0.04;
  }

  if (spec.category === "roof") {
    if (!forProjectile) return false;
    if (y1 < wh - radius || y0 > wh + rt + radius) return false;
    if (Math.abs(mx) > ts * 0.5 + radius || Math.abs(mz) > ts * 0.5 + radius) return false;
    if (spec.roofType === "hatch" && Math.abs(mx) < 0.76 && Math.abs(mz) < 0.76) return false;
    return true;
  }

  if (spec.category === "stairs") {
    if (Math.abs(mx) > 1.20 + radius || Math.abs(mz) > ts * 0.5 + radius) return false;
    const frac = Math.max(0, Math.min(1, (ts * 0.5 - mz) / ts));
    const rampTop = frac * ODNR_CONFIG.storyHeight;
    const rampBot = Math.max(0, rampTop - 0.45);
    if (forProjectile) return y1 >= (rampBot - radius) && y0 <= (rampTop + radius);
    if (y0 >= rampTop - 1.05) return false;
    return y1 > rampBot;
  }

  if (spec.category === "ladder") {
    if (!forProjectile) return false;
    const minY = spec.ladderType === "interior" ? 0 : -ODNR_CONFIG.deckHeight;
    const maxY = spec.ladderType === "interior" ? (wh + rt + 0.35) : 0.75;
    return Math.abs(mx) <= 0.58 + radius && Math.abs(mz) <= 0.28 + radius && y1 >= minY && y0 <= maxY;
  }

  if (spec.category === "horn") {
    if (!forProjectile) return false;
    return Math.abs(mx) <= 0.50 + radius && Math.abs(mz) <= 0.50 + radius && y1 >= 0 && y0 <= 1.25;
  }

  if (spec.category === "cosmetic") {
    if (!forProjectile) return false;
    return Math.abs(mx) <= 0.62 + radius && Math.abs(mz) <= 0.72 + radius && y1 >= 0 && y0 <= 1.48;
  }

  if (spec.category === "fence") {
    const fenceH = 1.02;
    if (!forProjectile && y0 >= 0.88) return false;
    return Math.abs(mx) <= ts * 0.5 + radius && Math.abs(mz) <= 0.16 + radius && y1 >= 0 && y0 <= fenceH;
  }

  if (spec.category === "wall") {
    return Math.abs(mx) <= ts * 0.5 + radius && Math.abs(mz) <= 0.18 + radius && y1 >= 0 && y0 <= wh;
  }

  if (spec.category === "door") {
    if (Math.abs(mx) > ts * 0.5 + radius || Math.abs(mz) > 0.20 + radius || y1 < 0 || y0 > wh) return false;
    if (!isDoorOpen) return true;
    if (y0 >= 2.52 || (forProjectile && y1 > 2.58)) return true;
    return Math.abs(mx) >= (0.82 - radius);
  }

  if (spec.category === "bed") {
    if (!forProjectile && y0 >= 0.65) return false;
    return Math.abs(mx) <= 0.75 + radius && Math.abs(mz) <= 1.25 + radius && y1 >= 0 && y0 <= 0.85;
  }

  let hx = 0.85, hz = 0.85, maxH = 1.9;
  if (spec.category === "engine")         { hx = 1.15; hz = 1.25; maxH = 3.9; }
  else if (spec.category === "generator") { hx = 1.00; hz = 1.00; maxH = 2.25; }
  else if (spec.category === "cannon") {
    if (spec.cannonType === "bertha")     { hx = 1.04; hz = 1.08; maxH = 1.85; }
    else                                  { hx = 0.88; hz = 0.90; maxH = 1.85; }
  }
  else if (spec.category === "helm")      { hx = 0.52; hz = 0.45; maxH = 1.65; }
  else if (spec.category === "cargo")     { hx = 0.92; hz = 0.64; maxH = 1.48; }
  else if (spec.category === "rack")      { hx = 1.12; hz = 0.54; maxH = 2.05; }

  return Math.abs(mx) <= hx + radius && Math.abs(mz) <= hz + radius && y1 >= 0 && y0 <= maxH;
}

export function isPlayerBlockedByModules(lx, ly, lz, blueprint, moduleHps, doorStates, playerRadius = 0.35) {
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    const spec = PARTS[mod.partId];
    if (!spec) continue;
    const alive = !moduleHps || (moduleHps[mod.uid] ?? spec.hp) > 0;
    if (!alive) continue;
    const isOpen = Boolean(doorStates && doorStates[mod.uid]);
    if (testModuleCollision(lx, ly, lz, mod, playerRadius, 1.95, isOpen, false, true)) return true;
  }
  return false;
}

export function getWalkerFloorHeightAt(lx, curLy, lz, blueprint, moduleHps = null) {
  const ts = ODNR_CONFIG.deckTileSize;
  const half = ts * 0.5 + 0.14;
  const storyH = ODNR_CONFIG.storyHeight;
  let bestY = null;

  if (Math.abs(lx) <= 1.8 && Math.abs(lz) <= 2.2 && curLy >= -0.4) {
    if (0 <= curLy + 1.15) bestY = 0;
  }

  for (const mod of (blueprint?.modules || [])) {
    const spec = PARTS[mod.partId];
    if (!spec) continue;
    const alive = !moduleHps || (moduleHps[mod.uid] ?? spec.hp) > 0;
    if (!alive) continue;
    const p = getModulePos(mod);

    if (spec.category === "panel") {
      if (Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) {
        if (0 <= curLy + 1.15 && (bestY === null || 0 > bestY)) bestY = 0;
      }
    } else if (spec.category === "roof") {
      if (Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) {
        if (spec.roofType === "hatch" && Math.abs(lx - p.lx) < 0.65 && Math.abs(lz - p.lz) < 0.65) continue;
        const surfY = p.ly + storyH;
        if (surfY <= curLy + 1.15 && (bestY === null || surfY > bestY)) bestY = surfY;
      }
    } else if (spec.category === "stairs") {
      const rot = getModuleRotRad(mod);
      const dx = lx - p.lx, dz = lz - p.lz;
      const c = Math.cos(rot), s = Math.sin(rot);
      const mx = dx * c - dz * s, mz = dx * s + dz * c;
      if (Math.abs(mx) <= 1.32 && Math.abs(mz) <= ts * 0.5 + 0.22) {
        const frac = Math.max(0, Math.min(1, (ts * 0.5 - mz) / ts));
        const surfY = p.ly + frac * storyH;
        if (surfY <= curLy + 1.05 && curLy >= surfY - 1.05 && (bestY === null || surfY > bestY)) bestY = surfY;
      }
    }
  }
  return bestY;
}

// ==================== WALKABLE WORLD BUILDING, KINGDOM WALL, RAMP & LINE-OF-SIGHT ====================
function pushOutOfRect2D(px, pz, cx, cz, hx, hz) {
  const dx = px - cx, dz = pz - cz;
  const ox = hx - Math.abs(dx);
  const oz = hz - Math.abs(dz);
  if (ox <= 0 || oz <= 0) return { x: px, z: pz, hit: false };
  if (ox < oz) return { x: px + (dx >= 0 ? ox : -ox), z: pz, hit: true };
  return { x: px, z: pz + (dz >= 0 ? oz : -oz), hit: true };
}

export function resolveOnFootBuildingCollision(wx, wz, wy, b, playerRadius = 0.45) {
  if (wy > b.y + b.h + 0.5) return { x: wx, z: wz };
  const dx = wx - b.x, dz = wz - b.z;
  const maxR = Math.hypot(b.w, b.d) * 0.5 + playerRadius + 1.0;
  if (dx * dx + dz * dz > maxR * maxR) return { x: wx, z: wz };

  const c = Math.cos(b.rotY || 0), s = Math.sin(b.rotY || 0);
  let mx = dx * c - dz * s;
  let mz = dx * s + dz * c;
  const hw = b.w * 0.5, hd = b.d * 0.5;
  const wt = 0.28 + playerRadius;

  if (!b.hasInterior) {
    const res = pushOutOfRect2D(mx, mz, 0, 0, hw + playerRadius, hd + playerRadius);
    mx = res.x; mz = res.z;
  } else {
    const doorHalf = (b.doorW || 2.8) * 0.5;
    const leftSideLen = Math.max(0.2, hw - doorHalf);

    let r = pushOutOfRect2D(mx, mz, 0, -hd, hw + wt * 0.4, wt); mx = r.x; mz = r.z;
    r = pushOutOfRect2D(mx, mz, -hw, 0, wt, hd + wt * 0.4); mx = r.x; mz = r.z;
    r = pushOutOfRect2D(mx, mz,  hw, 0, wt, hd + wt * 0.4); mx = r.x; mz = r.z;
    r = pushOutOfRect2D(mx, mz, -(doorHalf + leftSideLen * 0.5), hd, leftSideLen * 0.5, wt); mx = r.x; mz = r.z;
    r = pushOutOfRect2D(mx, mz,  (doorHalf + leftSideLen * 0.5), hd, leftSideLen * 0.5, wt); mx = r.x; mz = r.z;
  }

  return {
    x: b.x + mx * c + mz * s,
    z: b.z - mx * s + mz * c
  };
}

export function resolveKingdomWallCollision(wx, wz, wy, kingdom, radius = 0.6) {
  if (!kingdom || wy > kingdom.topY + 8.5 || wy < kingdom.topY - 6.0) return { x: wx, z: wz, hit: false };
  const dx = wx - kingdom.cx, dz = wz - kingdom.cz;
  const dist = Math.hypot(dx, dz);
  const wallR = kingdom.wallR;
  const halfThick = 1.45 + radius;

  if (Math.abs(dist - wallR) >= halfThick) return { x: wx, z: wz, hit: false };

  let angDiff = Math.atan2(dz, dx) - kingdom.rampAngle;
  while (angDiff > Math.PI) angDiff -= Math.PI * 2;
  while (angDiff < -Math.PI) angDiff += Math.PI * 2;
  const gateHalfArc = radius > 3 ? 0.14 : 0.21;
  if (Math.abs(angDiff) < gateHalfArc) return { x: wx, z: wz, hit: false };

  const nx = dx / (dist || 0.001), nz = dz / (dist || 0.001);
  const targetR = dist >= wallR ? (wallR + halfThick) : (wallR - halfThick);
  return { x: kingdom.cx + nx * targetR, z: kingdom.cz + nz * targetR, hit: true };
}

export function resolveKingdomRampCollision(wx, wz, wy, kingdom, radius = 0.55) {
  if (!kingdom) return { x: wx, z: wz, hit: false };
  const dx = wx - kingdom.cx, dz = wz - kingdom.cz;
  const dirX = Math.cos(kingdom.rampAngle), dirZ = Math.sin(kingdom.rampAngle);
  const pX = -dirZ, pZ = dirX;
  const along = dx * dirX + dz * dirZ;
  if (along < kingdom.rampStartR - 1.0 || along > kingdom.rampEndR + 1.0) return { x: wx, z: wz, hit: false };

  const perp = dx * pX + dz * pZ;
  const wallCenterPerp = kingdom.rampHalfW * 0.88;
  const halfWallW = 0.65 + radius;
  const absP = Math.abs(perp);
  if (Math.abs(absP - wallCenterPerp) >= halfWallW) return { x: wx, z: wz, hit: false };

  const sign = perp >= 0 ? 1 : -1;
  const newPerp = absP < wallCenterPerp
    ? sign * (wallCenterPerp - halfWallW)
    : sign * (wallCenterPerp + halfWallW);
  return {
    x: kingdom.cx + dirX * along + pX * newPerp,
    z: kingdom.cz + dirZ * along + pZ * newPerp,
    hit: true
  };
}

export function hasWorldLineOfSight(x1, y1, z1, x2, y2, z2, world) {
  const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.8) return true;

  const steps = Math.max(2, Math.min(28, Math.ceil(dist / 1.45)));
  const k = world.kingdom;
  const buildings = world.buildings || [];

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    const pz = z1 + dz * t;

    if (py < getDesertHeight(px, pz, world.seed) + 0.18) return false;
    if (k && resolveKingdomWallCollision(px, pz, py, k, 0.25).hit) return false;

    for (let j = 0; j < buildings.length; j++) {
      const b = buildings[j];
      const bdx = px - b.x, bdz = pz - b.z;
      const maxR = b.radius + 1.2;
      if (bdx * bdx + bdz * bdz > maxR * maxR) continue;
      if (py < b.y - 0.5 || py > b.y + b.h + 0.6) continue;

      const c = Math.cos(b.rotY || 0), s = Math.sin(b.rotY || 0);
      const mx = bdx * c - bdz * s;
      const mz = bdx * s + bdz * c;
      const hw = b.w * 0.5, hd = b.d * 0.5;
      const localY = py - b.y;

      if (Math.abs(mx) > hw + 0.25 || Math.abs(mz) > hd + 0.25) continue;
      if (localY >= b.h - 0.35) return false;
      if (!b.hasInterior) return false;

      if (mz <= -hd + 0.32 || Math.abs(mx) >= hw - 0.32) return false;
      if (mz >= hd - 0.32) {
        const doorHalf = (b.doorW || 2.6) * 0.5;
        const doorH = b.kind === "castle_keep" ? 4.4 : 3.2;
        if (Math.abs(mx) >= doorHalf || localY >= doorH) return false;
      }
    }
  }
  return true;
}

// ==================== 3D MODULE AABB, ANTI-CLIP, ANTI-FLOAT & BED CHECK ====================
export function getPartLocalBox(mod) {
  const spec = PARTS[mod.partId];
  if (!spec) return null;
  const p = getModulePos(mod);
  const rot = getModuleRotRad(mod);
  const ts = ODNR_CONFIG.deckTileSize;
  const wh = ODNR_CONFIG.wallHeight;
  const rt = ODNR_CONFIG.roofThickness;

  let w = 2.0, d = 2.0, minY = p.ly, maxY = p.ly + 2.0;
  if (spec.category === "panel")          { w = ts; d = ts; minY = -0.70; maxY = 0.0; }
  else if (spec.category === "wall" || spec.category === "door") { w = ts; d = 0.34; minY = p.ly; maxY = p.ly + wh; }
  else if (spec.category === "fence")     { w = ts; d = 0.28; minY = p.ly; maxY = p.ly + 1.05; }
  else if (spec.category === "roof")      { w = ts; d = ts; minY = p.ly + wh; maxY = p.ly + wh + rt; }
  else if (spec.category === "stairs")    { w = 2.4; d = ts; minY = p.ly; maxY = p.ly + wh + rt; }
  else if (spec.category === "bed")       { w = 1.5; d = 2.5; minY = p.ly; maxY = p.ly + 0.85; }
  else if (spec.category === "ladder") {
    if (spec.ladderType === "interior")   { w = 1.0; d = 0.45; minY = p.ly; maxY = p.ly + wh + rt + 0.35; }
    else                                  { w = 1.15; d = 0.55; minY = p.ly - 0.65; maxY = p.ly + 0.75; }
  }
  else if (spec.category === "engine")    { w = 2.4; d = 2.6; minY = p.ly; maxY = p.ly + 3.9; }
  else if (spec.category === "generator") { w = 2.1; d = 2.1; minY = p.ly; maxY = p.ly + 2.25; }
  else if (spec.category === "cannon") {
    if (spec.cannonType === "bertha")     { w = 2.15; d = 2.20; minY = p.ly; maxY = p.ly + 1.85; }
    else                                  { w = 2.0; d = 2.1; minY = p.ly; maxY = p.ly + 1.85; }
  }
  else if (spec.category === "helm")      { w = 1.2; d = 1.0; minY = p.ly; maxY = p.ly + 1.65; }
  else if (spec.category === "cargo")     { w = 1.9; d = 1.3; minY = p.ly; maxY = p.ly + 1.5; }
  else if (spec.category === "rack")      { w = 2.25; d = 1.10; minY = p.ly; maxY = p.ly + 2.05; }
  else if (spec.category === "horn")      { w = 0.95; d = 0.95; minY = p.ly; maxY = p.ly + 1.25; }
  else if (spec.category === "cosmetic")  { w = 1.15; d = 1.35; minY = p.ly; maxY = p.ly + 1.48; }

  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hx = (w * c + d * s) * 0.5;
  const hz = (w * s + d * c) * 0.5;
  return { minX: p.lx - hx, maxX: p.lx + hx, minY, maxY, minZ: p.lz - hz, maxZ: p.lz + hz };
}

function stairsOverlapsBox(stairsMod, otherBox, otherSpec) {
  if (otherSpec?.roofType === "hatch" || otherSpec?.category === "panel") return false;
  const sp = getModulePos(stairsMod);
  const rot = getModuleRotRad(stairsMod);
  const c = Math.cos(rot), s = Math.sin(rot);
  const ts = ODNR_CONFIG.deckTileSize, sh = ODNR_CONFIG.storyHeight;
  const xs = [otherBox.minX + 0.12, (otherBox.minX + otherBox.maxX) * 0.5, otherBox.maxX - 0.12];
  const zs = [otherBox.minZ + 0.12, (otherBox.minZ + otherBox.maxZ) * 0.5, otherBox.maxZ - 0.12];
  for (const px of xs) {
    for (const pz of zs) {
      const dx = px - sp.lx, dz = pz - sp.lz;
      const mx = dx * c - dz * s, mz = dx * s + dz * c;
      if (Math.abs(mx) > 1.15 || Math.abs(mz) > ts * 0.5 - 0.06) continue;
      const frac = Math.max(0, Math.min(1, (ts * 0.5 - mz) / ts));
      const rampTop = sp.ly + frac * sh;
      const rampBot = Math.max(sp.ly, rampTop - 0.45);
      if (otherBox.maxY > rampBot + 0.06 && otherBox.minY < rampTop + 0.85) return true;
    }
  }
  return false;
}

function isBedObstructed(bedMod, bedBox, mods, boxes) {
  const bp = getModulePos(bedMod);
  const clearBox = {
    minX: bedBox.minX + 0.10, maxX: bedBox.maxX - 0.10,
    minY: bp.ly + 0.15,       maxY: bp.ly + 2.55,
    minZ: bedBox.minZ + 0.10, maxZ: bedBox.maxZ - 0.10
  };
  const ts = ODNR_CONFIG.deckTileSize, sh = ODNR_CONFIG.storyHeight;
  for (let i = 0; i < mods.length; i++) {
    const om = mods[i];
    if (!om || om.uid === bedMod.uid) continue;
    const os = PARTS[om.partId], ob = boxes[i];
    if (!os || !ob || os.category === "panel") continue;
    if (os.category === "stairs") {
      const sp = getModulePos(om), rot = getModuleRotRad(om);
      const c = Math.cos(rot), s = Math.sin(rot);
      const xs = [clearBox.minX, (clearBox.minX + clearBox.maxX) * 0.5, clearBox.maxX];
      const zs = [clearBox.minZ, (clearBox.minZ + clearBox.maxZ) * 0.5, clearBox.maxZ];
      for (const px of xs) {
        for (const pz of zs) {
          const dx = px - sp.lx, dz = pz - sp.lz;
          const mx = dx * c - dz * s, mz = dx * s + dz * c;
          if (Math.abs(mx) > 1.26 || Math.abs(mz) > ts * 0.5 + 0.08) continue;
          const frac = Math.max(0, Math.min(1, (ts * 0.5 - mz) / ts));
          const rampTop = sp.ly + frac * sh;
          const rampBot = Math.max(sp.ly, rampTop - 0.45);
          if (rampBot < clearBox.maxY && rampTop > clearBox.minY) return true;
        }
      }
      continue;
    }
    const ox = clearBox.minX < ob.maxX - 0.05 && clearBox.maxX > ob.minX + 0.05;
    const oy = clearBox.minY < ob.maxY - 0.05 && clearBox.maxY > ob.minY + 0.05;
    const oz = clearBox.minZ < ob.maxZ - 0.05 && clearBox.maxZ > ob.minZ + 0.05;
    if (ox && oy && oz) return true;
  }
  return false;
}

function boxesOverlapStrict(a, b, modA, modB) {
  const sA = PARTS[modA.partId], sB = PARTS[modB.partId];
  if (
    (sA?.ladderType === "interior" && sB?.roofType === "hatch") ||
    (sB?.ladderType === "interior" && sA?.roofType === "hatch") ||
    (sA?.category === "stairs" && sB?.roofType === "hatch") ||
    (sB?.category === "stairs" && sA?.roofType === "hatch")
  ) return false;

  const epsXZ = 0.24;
  const epsYA = Math.min(0.16, (a.maxY - a.minY) * 0.28);
  const epsYB = Math.min(0.16, (b.maxY - b.minY) * 0.28);
  const ox = (a.minX + epsXZ) < (b.maxX - epsXZ) && (a.maxX - epsXZ) > (b.minX + epsXZ);
  const oy = (a.minY + epsYA) < (b.maxY - epsYB) && (a.maxY - epsYA) > (b.minY + epsYB);
  const oz = (a.minZ + epsXZ) < (b.maxZ - epsXZ) && (a.maxZ - epsXZ) > (b.minZ + epsXZ);
  if (!(ox && oy && oz)) return false;

  if (sA?.category === "stairs" && sB?.category !== "stairs") return stairsOverlapsBox(modA, b, sB);
  if (sB?.category === "stairs" && sA?.category !== "stairs") return stairsOverlapsBox(modB, a, sA);
  return true;
}

function boxesWellAttached(a, b, tol = 0.26) {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox < -tol || oy < -tol || oz < -tol) return false;

  const minDX = Math.min(a.maxX - a.minX, b.maxX - b.minX);
  const minDY = Math.min(a.maxY - a.minY, b.maxY - b.minY);
  const minDZ = Math.min(a.maxZ - a.minZ, b.maxZ - b.minZ);

  const reqX = Math.min(0.45, Math.max(0.11, minDX * 0.44));
  const reqY = Math.min(0.45, Math.max(0.11, minDY * 0.44));
  const reqZ = Math.min(0.45, Math.max(0.11, minDZ * 0.44));

  if (oy >= -tol && ox >= reqX && oz >= reqZ && Math.max(ox, oz) >= 0.72) return true;
  if (ox >= -tol && oy >= reqY && oz >= reqZ && Math.max(oy, oz) >= 0.72) return true;
  if (oz >= -tol && ox >= reqX && oy >= reqY && Math.max(ox, oy) >= 0.72) return true;
  return false;
}

export function countBlueprintParts(blueprint) {
  const used = {};
  if (blueprint?.legsId) used[blueprint.legsId] = (used[blueprint.legsId] || 0) + 1;
  for (const m of (blueprint?.modules || [])) used[m.partId] = (used[m.partId] || 0) + 1;
  return used;
}

export function getWalkerFootprint(blueprint) {
  const ts = ODNR_CONFIG.deckTileSize;
  const half = ts * 0.5;
  let maxX = half, maxZ = half, maxR = half * 1.42;
  for (const m of (blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec || spec.category !== "panel") continue;
    const p = getModulePos(m);
    maxX = Math.max(maxX, Math.abs(p.lx) + half);
    maxZ = Math.max(maxZ, Math.abs(p.lz) + half);
    maxR = Math.max(maxR, Math.hypot(p.lx, p.lz) + half);
  }
  return { halfW: maxX, halfD: maxZ, collisionRadius: Math.max(9.8, Math.round((maxR + 3.0) * 10) / 10) };
}

export function computeWalkerStats(blueprint, liveModuleHps = null, partInventory = null) {
  const legs = PARTS[blueprint?.legsId] || PARTS.legs_common;
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  const footprint = getWalkerFootprint(blueprint);

  const ts = ODNR_CONFIG.deckTileSize;
  const maxDeckEdge = (ODNR_CONFIG.maxDeckTilesHalf + 0.5) * ts;
  const maxFloorY = (ODNR_CONFIG.maxStories - 1) * ODNR_CONFIG.storyHeight + 0.35;

  let weight = 0, powerUse = 0, powerOut = 0, totalTorque = 0;
  let hasHelm = false, hasEngine = false, hasLadder = false, panelCount = 0, chestCount = 0, rackCount = 0;
  let totalEngineCount = 0, totalGenCount = 0;
  let aliveEngineCount = 0, aliveGenCount = 0;
  let bestEngineRarity = "common", bestEngineRank = 0;

  const boxes = [];
  const outOfBoundsSet = new Set();

  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const spec = PARTS[m.partId];
    const box = spec ? getPartLocalBox(m) : null;
    boxes.push(box);
    if (!spec) continue;

    weight += spec.weight || 0;
    if (spec.category === "panel") panelCount++;
    if (spec.category === "cargo") chestCount++;
    if (spec.category === "rack") rackCount++;
    if (spec.category === "engine") totalEngineCount++;
    if (spec.category === "generator") totalGenCount++;

    if (!liveModuleHps && box) {
      const p = getModulePos(m);
      const allowEdgePad = spec.category === "ladder" ? 0.55 : 0.30;
      const limit = (spec.category === "panel" || spec.category === "roof") ? (maxDeckEdge + 0.15) : (maxDeckEdge + allowEdgePad);
      const tooWide = Math.abs(box.minX) > limit || Math.abs(box.maxX) > limit || Math.abs(box.minZ) > limit || Math.abs(box.maxZ) > limit;
      const tooTall = p.ly > maxFloorY || (spec.category === "panel" && Math.abs(p.ly) > 0.15);
      if (tooWide || tooTall) outOfBoundsSet.add(m.uid);
    }

    const alive = !liveModuleHps || (liveModuleHps[m.uid] ?? spec.hp) > 0;
    if (!alive) continue;

    powerUse += spec.powerUse || 0;
    powerOut += spec.powerOut || 0;

    if (spec.category === "engine") {
      hasEngine = true; aliveEngineCount++; totalTorque += spec.torque || 0;
      const rRank = RARITIES[spec.rarity]?.rank || 1;
      if (rRank > bestEngineRank) { bestEngineRank = rRank; bestEngineRarity = spec.rarity; }
    }
    if (spec.category === "generator") aliveGenCount++;
    if (spec.category === "helm") hasHelm = true;
    if (spec.category === "ladder") hasLadder = true;
  }

  const overlappingSet = new Set();
  if (!liveModuleHps) {
    for (let i = 0; i < mods.length; i++) {
      if (!boxes[i]) continue;
      for (let j = i + 1; j < mods.length; j++) {
        if (!boxes[j]) continue;
        if (boxesOverlapStrict(boxes[i], boxes[j], mods[i], mods[j])) {
          overlappingSet.add(mods[i].uid); overlappingSet.add(mods[j].uid);
        }
      }
    }
  }

  const floatingSet = new Set();
  if (!liveModuleHps && mods.length > 0) {
    const coreBox = { minX: -2.6, maxX: 2.6, minY: -0.9, maxY: 0.15, minZ: -3.6, maxZ: 3.6 };
    const visited = new Array(mods.length).fill(false);
    const queue = [];
    for (let i = 0; i < mods.length; i++) {
      if (boxes[i] && boxesWellAttached(boxes[i], coreBox, 0.26)) { visited[i] = true; queue.push(i); }
    }
    while (queue.length > 0) {
      const cur = queue.shift();
      for (let j = 0; j < mods.length; j++) {
        if (visited[j] || !boxes[j]) continue;
        if (boxesWellAttached(boxes[cur], boxes[j], 0.26)) { visited[j] = true; queue.push(j); }
      }
    }
    for (let i = 0; i < mods.length; i++) { if (!visited[i]) floatingSet.add(mods[i].uid); }
  }

  const obstructedBedSet = new Set();
  if (!liveModuleHps) {
    for (let i = 0; i < mods.length; i++) {
      if (PARTS[mods[i]?.partId]?.category === "bed" && boxes[i]) {
        if (isBedObstructed(mods[i], boxes[i], mods, boxes)) obstructedBedSet.add(mods[i].uid);
      }
    }
  }

  const overStockParts = [];
  if (partInventory) {
    const used = countBlueprintParts(blueprint);
    for (const [pid, qty] of Object.entries(used)) {
      const owned = partInventory[pid] || 0;
      if (qty > owned) overStockParts.push(`${PARTS[pid]?.name || pid} (${qty}/${owned})`);
    }
  }

  const overweight = weight > legs.maxWeight;
  const underpowered = powerUse > powerOut;
  const lowTorque = totalTorque < legs.reqTorque;

  const issues = [];
  if (totalEngineCount > 1) issues.push("Max 1 Steam Engine allowed!");
  if (totalGenCount > 1) issues.push("Max 1 Power Generator allowed!");
  if (!hasHelm) issues.push("Needs a Brass Ship's Helm");
  if (!hasEngine) issues.push("Needs 1 Steam Engine");
  if (overweight) issues.push(`Overweight (${weight}/${legs.maxWeight} kg)`);
  if (underpowered) issues.push(`Insufficient Energy (${powerUse}/${powerOut} W)`);
  if (lowTorque) issues.push(`Engine torque too low (${totalTorque}/${legs.reqTorque} Nm)`);
  if (outOfBoundsSet.size > 0) issues.push(`${outOfBoundsSet.size} part(s) outside 5×5 or 3-story limit!`);
  if (overlappingSet.size > 0) issues.push(`${overlappingSet.size} part(s) clipping inside each other!`);
  if (obstructedBedSet.size > 0) issues.push(`Respawn Bed obstructed — needs clear standing height above it!`);
  if (floatingSet.size > 0) issues.push(`${floatingSet.size} floating/weakly-attached part(s)!`);
  if (overStockParts.length > 0) issues.push(`Not enough stock: ${overStockParts[0]}`);

  const loadRatio = Math.min(1, weight / Math.max(1, legs.maxWeight));
  const effSpeed = (overweight || underpowered || lowTorque || !hasEngine)
    ? 0
    : Math.round((legs.maxSpeed * (1 - loadRatio * 0.25)) * 10) / 10;

  return {
    legs, footprint, panelCount, chestCount, rackCount, weight, maxWeight: legs.maxWeight,
    powerUse, powerOut, torque: totalTorque, reqTorque: legs.reqTorque,
    maxSpeed: effSpeed, turnRate: legs.turnRate,
    smokeRarity: bestEngineRarity,
    smokeColor: RARITIES[bestEngineRarity]?.color || "#22c55e",
    smokeHex: RARITIES[bestEngineRarity]?.smokeHex || 0x4ade80,
    totalEngineCount, totalGenCount, aliveEngineCount, aliveGenCount,
    overlappingUids: Array.from(overlappingSet),
    floatingUids: Array.from(floatingSet),
    outOfBoundsUids: Array.from(outOfBoundsSet),
    obstructedBedUids: Array.from(obstructedBedSet),
    hasHelm, hasEngine, hasLadder,
    canDeploy: issues.length === 0, issues
  };
}

// ==================== DETERMINISTIC 2700x2700 3-BIOME TERRAIN + EXACT CLIFF RAMP ====================
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "ODNR");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getWorldBiome(worldSeed = "DEFAULT") {
  const rng = mulberry32(hashSeed(String(worldSeed) + "|BIOME_ROLL"));
  const list = [BIOMES.desert, BIOMES.grassland, BIOMES.snow];
  const totalW = list.reduce((sum, b) => sum + (b.weight || 1), 0);
  let r = rng() * totalW;
  for (const b of list) {
    r -= (b.weight || 1);
    if (r <= 0) return b;
  }
  return list[list.length - 1];
}

function getRawTerrainHeight(x, z, hSeed) {
  const p1 = (hSeed % 628) * 0.01;
  const p2 = ((hSeed >>> 8) % 628) * 0.01;
  const p3 = ((hSeed >>> 16) % 628) * 0.01;
  const raw =
    Math.sin(x * 0.0075 + p1) * Math.cos(z * 0.0072 + p2) * 10.2 +
    Math.sin((x + z) * 0.015 + p3) * 3.1 +
    Math.cos((x - z) * 0.011 - p1) * 1.9;
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 60) / 70));
  return raw * flatBlend;
}

const TERRAIN_CACHE = new Map();

function getTerrainFeatures(worldSeed = "DEFAULT") {
  if (TERRAIN_CACHE.has(worldSeed)) return TERRAIN_CACHE.get(worldSeed);
  const hSeed = hashSeed(worldSeed);
  const rng = mulberry32(hashSeed(worldSeed + "|TERRAIN_FEAT_V4"));

  const kAng = rng() * Math.PI * 2;
  const kRad = 450 + rng() * 210;
  const cx = Math.round(Math.cos(kAng) * kRad);
  const cz = Math.round(Math.sin(kAng) * kRad);
  const baseH = getRawTerrainHeight(cx, cz, hSeed);
  const topY = Math.round((Math.max(4, baseH) + 22) * 100) / 100;
  const rampAngle = Math.atan2(-cz, -cx);

  const rampStartR = 66;
  const rampEndR = 140;
  const endGroundY = Math.round(
    getRawTerrainHeight(cx + Math.cos(rampAngle) * rampEndR, cz + Math.sin(rampAngle) * rampEndR, hSeed) * 100
  ) / 100;

  const kingdom = {
    cx, cz,
    topY,
    endGroundY,
    plateauR: 66,
    wallR: 61,
    cliffSlopeR: 92,
    rampAngle,
    rampStartR,
    rampEndR,
    rampHalfW: 15.0
  };

  const villagePads = [];
  for (let v = 0; v < 8; v++) {
    const ang = (v / 8) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const rad = 280 + rng() * 640;
    const vx = Math.round(Math.cos(ang) * rad);
    const vz = Math.round(Math.sin(ang) * rad);
    if (Math.hypot(vx - cx, vz - cz) < 210) continue;
    const vy = Math.round(getRawTerrainHeight(vx, vz, hSeed) * 100) / 100;
    villagePads.push({ x: vx, z: vz, y: vy, flatR: 39, blendR: 66 });
  }

  const data = { hSeed, kingdom, villagePads };
  if (TERRAIN_CACHE.size > 12) TERRAIN_CACHE.clear();
  TERRAIN_CACHE.set(worldSeed, data);
  return data;
}

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function getDesertHeight(x, z, worldSeed = "DEFAULT") {
  const feat = getTerrainFeatures(worldSeed);
  let y = getRawTerrainHeight(x, z, feat.hSeed);

  for (let i = 0; i < feat.villagePads.length; i++) {
    const vp = feat.villagePads[i];
    const d = Math.hypot(x - vp.x, z - vp.z);
    if (d < vp.blendR) {
      const t = d <= vp.flatR ? 1 : (1 - smoothstep((d - vp.flatR) / (vp.blendR - vp.flatR)));
      y = y * (1 - t) + vp.y * t;
    }
  }

  const k = feat.kingdom;
  const dx = x - k.cx, dz = z - k.cz;
  const dist = Math.hypot(dx, dz);

  if (dist <= k.rampEndR + 18) {
    let cliffY = y;
    if (dist <= k.plateauR) {
      cliffY = k.topY;
    } else if (dist < k.cliffSlopeR) {
      const t = 1 - smoothstep((dist - k.plateauR) / (k.cliffSlopeR - k.plateauR));
      cliffY = y * (1 - t) + k.topY * t;
    }

    const dirX = Math.cos(k.rampAngle), dirZ = Math.sin(k.rampAngle);
    const along = dx * dirX + dz * dirZ;
    const perp = Math.abs(-dx * dirZ + dz * dirX);

    if (along >= k.rampStartR - 4 && along <= k.rampEndR + 10 && perp <= k.rampHalfW + 10) {
      const frac = Math.max(0, Math.min(1, (along - k.rampStartR) / (k.rampEndR - k.rampStartR)));
      const rampTargetY = k.topY * (1 - frac) + k.endGroundY * frac;

      const latBlend = perp <= k.rampHalfW ? 1 : (1 - smoothstep((perp - k.rampHalfW) / 10));
      const startBlend = along >= k.rampStartR ? 1 : smoothstep((along - (k.rampStartR - 4)) / 4);
      const endBlend = along <= k.rampEndR ? 1 : (1 - smoothstep((along - k.rampEndR) / 10));
      const w = latBlend * startBlend * endBlend;

      cliffY = cliffY * (1 - w) + rampTargetY * w;
    }
    y = cliffY;
  }

  return Math.round(y * 100) / 100;
}

// ==================== EXPANDED 2700x2700 WORLD GENERATOR ====================
export function generateProceduralDesertWorld(worldSeed) {
  const biome = getWorldBiome(worldSeed);
  const feat = getTerrainFeatures(worldSeed);
  const k = feat.kingdom;
  const rng = mulberry32(hashSeed(worldSeed + "|WORLD_LAYOUT_V4"));

  const extractions = [
    { id: "ext_center", name: "Central Spire Beacon", x: 0, z: 0, y: getDesertHeight(0, 0, worldSeed), radius: ODNR_CONFIG.extractionRadius }
  ];
  const extNames = ["North-Rim Airship Beacon", "East-Ridge Beacon", "West-Frontier Beacon"];
  for (let i = 0; i < 3; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 25; tries++) {
      const ang = (i / 3) * Math.PI * 2 + rng() * 0.65;
      const rad = 680 + rng() * 260;
      x = Math.round(Math.cos(ang) * rad);
      z = Math.round(Math.sin(ang) * rad);
      if (Math.hypot(x - k.cx, z - k.cz) > 200) break;
    }
    extractions.push({
      id: `ext_${i + 1}`, name: extNames[i],
      x, z, y: getDesertHeight(x, z, worldSeed), radius: ODNR_CONFIG.extractionRadius
    });
  }

  const villages = [];
  const buildings = [];
  const roads = [];
  const cranes = [];
  const radioTowers = [];
  const initialCrates = [];
  const initialSupplyCrates = [];
  const npcSpawns = [];
  let crateSeq = 1;
  let bldSeq = 1;

  const kingdomNames = {
    desert: "Citadel of Sunspire",
    grassland: "Highstone Crown Keep",
    snow: "Frosthold Bastion"
  };
  const kingdomName = kingdomNames[biome.id] || "Ironcrest Citadel";
  const rCos = Math.cos(k.rampAngle), rSin = Math.sin(k.rampAngle);
  const pCos = -rSin, pSin = rCos;

  const toKWorld = (along, perp) => ({
    x: Math.round((k.cx + along * rCos + perp * pCos) * 10) / 10,
    z: Math.round((k.cz + along * rSin + perp * pSin) * 10) / 10
  });

  const gatePt = toKWorld(56, 0);
  const plazaPt = toKWorld(-14, 0);
  const sideL = toKWorld(14, -40);
  const sideR = toKWorld(14, 40);
  roads.push(
    { x1: gatePt.x, z1: gatePt.z, x2: plazaPt.x, z2: plazaPt.z, y: k.topY + 0.08, width: 9.0, style: "cobble" },
    { x1: sideL.x,  z1: sideL.z,  x2: sideR.x,   z2: sideR.z,   y: k.topY + 0.08, width: 6.8, style: "cobble" }
  );

  const keepPos = toKWorld(-28, 0);
  const keepRot = Math.atan2(rCos, rSin);
  buildings.push({
    id: `bld_${bldSeq++}`, kind: "castle_keep", inKingdom: true,
    x: keepPos.x, z: keepPos.z, y: k.topY,
    w: 22, d: 18, h: 16.5, doorW: 4.2, hasInterior: true,
    radius: 15.2, rotY: keepRot
  });
  const kLoot1 = toKWorld(-31, -5.5), kLoot2 = toKWorld(-31, 5.5);
  initialCrates.push(
    { id: `cr_${crateSeq++}`, tier: "kingdom_keep", x: kLoot1.x, z: kLoot1.z, y: k.topY },
    { id: `cr_${crateSeq++}`, tier: "kingdom_keep", x: kLoot2.x, z: kLoot2.z, y: k.topY }
  );

  // Armored Castle Vault inside the Keep (back-left corner beside royal dais)
  const vaultPos = toKWorld(-34.6, 8.0);
  const castleVault = {
    id: "vault_castle",
    x: vaultPos.x,
    y: k.topY,
    z: vaultPos.z,
    rotY: keepRot
  };

  // Empty portable Supply Crates spawned in the Castle Kingdom
  const kSc1 = toKWorld(34, -7.2);
  const kSc2 = toKWorld(12, 8.0);
  const kSc3 = toKWorld(-18, 6.2);
  initialSupplyCrates.push(
    { x: kSc1.x, y: k.topY, z: kSc1.z, rotY: keepRot + 0.3 },
    { x: kSc2.x, y: k.topY, z: kSc2.z, rotY: keepRot - 0.5 },
    { x: kSc3.x, y: k.topY, z: kSc3.z, rotY: keepRot + 1.1 }
  );

  const rowAlongSpots = [38, 28, -2, -12];
  for (const side of [-1, 1]) {
    const faceStreetRot = Math.atan2(-side * pCos, -side * pSin);
    for (let rIdx = 0; rIdx < rowAlongSpots.length; rIdx++) {
      const along = rowAlongSpots[rIdx];
      const hPos = toKWorld(along, side * 14.5);
      const kind = rIdx === 0 ? "kingdom_tavern" : "kingdom_house";
      buildings.push({
        id: `bld_${bldSeq++}`, kind, inKingdom: true,
        x: hPos.x, z: hPos.z, y: k.topY,
        w: 9.4, d: 9.0, h: rIdx % 2 === 0 ? 8.6 : 7.2, doorW: 2.6, hasInterior: true,
        radius: 6.8, rotY: faceStreetRot
      });
      const inLoot = toKWorld(along, side * 16.2);
      initialCrates.push({ id: `cr_${crateSeq++}`, tier: "kingdom_house", x: inLoot.x, z: inLoot.z, y: k.topY });
    }
  }

  for (const side of [-1, 1]) {
    const p1 = toKWorld(24, side * 31);
    const p2 = toKWorld(4, side * 31);
    buildings.push(
      { id: `bld_${bldSeq++}`, kind: "kingdom_house", inKingdom: true, x: p1.x, z: p1.z, y: k.topY, w: 9.2, d: 8.6, h: 7.4, doorW: 2.6, hasInterior: true, radius: 6.6, rotY: Math.atan2(-rCos, -rSin) },
      { id: `bld_${bldSeq++}`, kind: "kingdom_house", inKingdom: true, x: p2.x, z: p2.z, y: k.topY, w: 9.2, d: 8.6, h: 8.4, doorW: 2.6, hasInterior: true, radius: 6.6, rotY: Math.atan2(rCos, rSin) }
    );
    initialCrates.push({ id: `cr_${crateSeq++}`, tier: "kingdom_house", x: p1.x, z: p1.z, y: k.topY });
  }

  for (const angOff of [1.2, -1.2, Math.PI]) {
    const ca = k.rampAngle + angOff;
    cranes.push({
      id: `crane_${cranes.length + 1}`,
      x: Math.round((k.cx + Math.cos(ca) * (k.wallR - 2.5)) * 10) / 10,
      z: Math.round((k.cz + Math.sin(ca) * (k.wallR - 2.5)) * 10) / 10,
      y: k.topY, rotY: -ca + Math.PI * 0.5
    });
  }

  const npcSpecs = [
    { role: "Guard",     along: 46, perp: -5 },
    { role: "Guard",     along: 46, perp:  5 },
    { role: "Townsfolk", along: 24, perp: -3 },
    { role: "Townsfolk", along: 22, perp:  4 },
    { role: "Guard",     along: 14, perp: -24 },
    { role: "Guard",     along: 14, perp:  24 },
    { role: "Knight",    along: -8, perp: -4 },
    { role: "Knight",    along: -8, perp:  4 }
  ];
  for (let i = 0; i < npcSpecs.length; i++) {
    const ns = npcSpecs[i];
    const pos = toKWorld(ns.along, ns.perp);
    npcSpawns.push({
      id: `npc_${i + 1}`,
      name: ns.role === "Knight" ? "Citadel Knight" : ns.role === "Guard" ? "Kingdom Guard" : "Armed Villager",
      role: ns.role, x: pos.x, z: pos.z, y: k.topY,
      hp: ns.role === "Knight" ? 130 : ns.role === "Guard" ? 95 : 70
    });
  }

  const villageNamesByBiome = {
    desert:    ["Rusthollow", "Brasswell", "Cinderwatch", "Gearford", "Iron Mesa", "Dusthaven", "Sunreach", "Boiler Gorge"],
    grassland: ["Oakridge", "Millbrook", "Briarhold", "Greenford", "Meadowrest", "Stonehaven", "Ashvale", "Timbercreek"],
    snow:      ["Frostwick", "Icepine", "Winterfall", "Glacierpost", "Snowdrift", "Rimegate", "Coldspire", "Whitewatch"]
  };
  const vNames = villageNamesByBiome[biome.id] || villageNamesByBiome.desert;

  for (let v = 0; v < feat.villagePads.length; v++) {
    const vp = feat.villagePads[v];
    villages.push({ id: `vil_${v}`, name: vNames[v % vNames.length], x: vp.x, z: vp.z, y: vp.y });

    roads.push(
      { x1: vp.x - 32, z1: vp.z, x2: vp.x + 32, z2: vp.z, y: vp.y + 0.08, width: 5.5, style: "dirt" },
      { x1: vp.x, z1: vp.z - 32, x2: vp.x, z2: vp.z + 32, y: vp.y + 0.08, width: 5.5, style: "dirt" }
    );

    const vLayout = [
      { ox: -15, oz: -13, rotY: 0,       kind: "house",    w: 10.4, d: 9.2,  h: 6.4 },
      { ox:  15, oz: -14, rotY: 0,       kind: "workshop", w: 12.6, d: 10.4, h: 7.6 },
      { ox: -15, oz:  14, rotY: Math.PI, kind: "house",    w: 10.4, d: 9.2,  h: 6.4 },
      { ox:  14, oz:  14, rotY: Math.PI, kind: "tower",    w: 8.4,  d: 8.4,  h: 15.5 }
    ];
    for (const vl of vLayout) {
      const bx = Math.round(vp.x + vl.ox), bz = Math.round(vp.z + vl.oz);
      buildings.push({
        id: `bld_${bldSeq++}`, kind: vl.kind, inKingdom: false,
        x: bx, z: bz, y: vp.y,
        w: vl.w, d: vl.d, h: vl.h, doorW: vl.kind === "workshop" ? 3.4 : 2.6,
        hasInterior: true,
        radius: Math.round(Math.hypot(vl.w, vl.d) * 0.52 * 10) / 10,
        rotY: vl.rotY
      });
      initialCrates.push({
        id: `cr_${crateSeq++}`,
        tier: vl.kind === "tower" || vl.kind === "workshop" ? "village_high" : "village",
        x: bx, z: bz, y: vp.y
      });
    }

    // Empty portable Supply Crate spawned in each Village (near workshop / crossroads)
    const scOx = (v % 2 === 0) ? 7.5 : -7.5;
    const scOz = (v % 3 === 0) ? -5.5 : 5.5;
    initialSupplyCrates.push({
      x: Math.round((vp.x + scOx) * 10) / 10,
      y: vp.y,
      z: Math.round((vp.z + scOz) * 10) / 10,
      rotY: rng() * Math.PI * 2
    });
  }

  for (let t = 0; t < 14; t++) {
    let tx = 0, tz = 0, ok = false;
    for (let tries = 0; tries < 25; tries++) {
      const ang = (t / 14) * Math.PI * 2 + rng() * 0.45;
      const rad = 200 + rng() * 880;
      tx = Math.round(Math.cos(ang) * rad);
      tz = Math.round(Math.sin(ang) * rad);
      if (Math.hypot(tx - k.cx, tz - k.cz) < 155) continue;
      if (extractions.some((e) => Math.hypot(tx - e.x, tz - e.z) < 68)) continue;
      if (feat.villagePads.some((vp) => Math.hypot(tx - vp.x, tz - vp.z) < 68)) continue;
      ok = true; break;
    }
    if (!ok) continue;
    const broken = t % 2 === 1;
    const ty = getDesertHeight(tx, tz, worldSeed);
    radioTowers.push({
      id: `rtow_${t + 1}`, x: tx, y: ty, z: tz,
      height: broken ? 20 : 38 + Math.round(rng() * 10),
      broken, radius: 4.5, rotY: rng() * Math.PI * 2
    });
    if (rng() < 0.72) {
      initialCrates.push({
        id: `cr_${crateSeq++}`, tier: "village",
        x: Math.round(tx + 6.5), z: Math.round(tz + 3.0),
        y: getDesertHeight(tx + 6.5, tz + 3.0, worldSeed)
      });
    }
  }

  const wrecks = [];
  for (let wk = 0; wk < 12; wk++) {
    const ang = (wk / 12) * Math.PI * 2 + rng() * 0.45;
    const rad = 220 + rng() * 840;
    const wx = Math.round(Math.cos(ang) * rad), wz = Math.round(Math.sin(ang) * rad);
    if (Math.hypot(wx - k.cx, wz - k.cz) < 160) continue;
    if (extractions.some((e) => Math.hypot(wx - e.x, wz - e.z) < 78)) continue;
    if (feat.villagePads.some((vp) => Math.hypot(wx - vp.x, wz - vp.z) < 70)) continue;
    const wy = getDesertHeight(wx, wz, worldSeed);
    wrecks.push({ id: `wrk_${wk}`, x: wx, y: wy, z: wz, radius: 11.5, rotY: rng() * Math.PI * 2, tiltZ: (rng() - 0.5) * 0.36 });
    for (let c = 0; c < (wk % 2 === 0 ? 2 : 1); c++) {
      const ca = rng() * Math.PI * 2;
      const lx = Math.round(wx + Math.cos(ca) * 13.5), lz = Math.round(wz + Math.sin(ca) * 13.5);
      initialCrates.push({ id: `cr_${crateSeq++}`, tier: "walker_wreck", x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed) });
    }
  }

  const obstacles = [];
  for (let i = 0; i < 118; i++) {
    const ang = rng() * Math.PI * 2, rad = 110 + rng() * 1080;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    if (Math.hypot(x - k.cx, z - k.cz) < 160) continue;
    if (extractions.some((e) => Math.hypot(x - e.x, z - e.z) < 68)) continue;
    if (feat.villagePads.some((vp) => Math.hypot(x - vp.x, z - vp.z) < 66)) continue;
    if (wrecks.some((wk) => Math.hypot(x - wk.x, z - wk.z) < wk.radius + 16)) continue;
    if (radioTowers.some((rt) => Math.hypot(x - rt.x, z - rt.z) < 18)) continue;

    const kind = i % 5 === 0 ? "scrap_tower" : (i % 3 === 0 ? "tree" : "rock");
    const scale = kind === "tree" ? (4.5 + rng() * 4.5) : (5.5 + rng() * 9.5);
    const radius = kind === "tree" ? scale * 0.36 : kind === "scrap_tower" ? scale * 0.56 : scale * 1.02;
    obstacles.push({
      id: `obs_${i}`, kind, x, z, y: getDesertHeight(x, z, worldSeed),
      scale: Math.round(scale * 10) / 10, radius: Math.round(radius * 10) / 10, rotY: rng() * Math.PI * 2
    });

    if (i % 6 === 0) {
      const lx = Math.round(x + Math.cos(ang + 1.5) * (radius + 3.5));
      const lz = Math.round(z + Math.sin(ang + 1.5) * (radius + 3.5));
      initialCrates.push({ id: `cr_${crateSeq++}`, tier: "dune", x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed) });
    }
  }

  const botSpawns = [];
  const botNames = ["Ironclad Warden", "Brass Citadel", "Dreadnought Marauder"];
  const baseAng = rng() * Math.PI * 2;
  for (let i = 0; i < 2; i++) {
    const ang = baseAng + i * Math.PI + (rng() - 0.5) * 0.5;
    const rad = 640 + rng() * 320;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    const isGolden = i === 1 || rng() < 0.35;
    botSpawns.push({
      id: `bot_${i + 1}`,
      name: botNames[(i + Math.floor(rng() * botNames.length)) % botNames.length],
      rarity: isGolden ? "legendary" : "epic",
      x, z, maxHp: isGolden ? 740 : 540
    });
  }

  return {
    worldSeed,
    biome,
    kingdom: { ...k, name: kingdomName },
    castleVault,
    extractions,
    villages,
    buildings,
    roads,
    cranes,
    radioTowers,
    wrecks,
    obstacles,
    initialCrates,
    initialSupplyCrates,
    npcSpawns,
    botSpawns
  };
}
