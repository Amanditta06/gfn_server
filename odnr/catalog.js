// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog, Rules & Gen)
// 20-Min Lazy Worlds (10 Groups) • 5x5 / 3-Story Strict Build • Beds & Ramps
// Unified Item/Ammo/Food/Medkit System • 0-HP Ghost Collision • English UI
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 860,         // Expanded steampunk desert: 1720 x 1720 units
  maxSquadSize: 4,            // Solo or up to 3 friends
  maxWorldGroups: 10,         // Max 10 players/squads per desert world
  deckTileSize: 3.4,          // 1 modular floor tile = 3.4 x 3.4
  wallHeight: 3.2,            // Story wall height
  roofThickness: 0.32,        // Story slab thickness (1 full story = 3.52)
  storyHeight: 3.52,
  maxStories: 3,              // Up to 3 buildable floors (levels 0, 1, 2)
  maxDeckTilesHalf: 2,        // Center + 2 panels each way = 5x5 square!
  deckHeight: 9.8,            // Platform elevation above desert floor
  chassisHipY: 5.5,           // Low narrow under-chassis leg sockets
  cannonMaxYawDeg: 70,
  cannonMaxYawRad: (70 * Math.PI) / 180,
  cannonMaxReserveAmmo: 50,   // Max 50 reserve shells per cannon
  playerInvSlots: 10,         // Player carries up to 10 item stacks
  chestInvSlots: 30,          // Each Walker Chest carries up to 30 item stacks
  extractionRadius: 42,
  worldDurationMs: 20 * 60 * 1000,   // 20 minutes until sandstorm hits
  worldHalfMs: 10 * 60 * 1000,       // Halfway mark (10m) opens next world on demand
  extractDurationSec: 120,           // 2:00 stopped inside Extraction Point (100% loot)
  retreatDurationSec: 60,            // 1:00 stopped outside (50% loot, non-rare priority)
  bedClaimHoldSec: 10,               // Hold [F] for 10s to claim another player's bed
  strandedReturnDist: 46             // Distance from Walker to enable Return-to-Walker button
};

// ==================== 5-TIER RARITY & COLOR SYSTEM ====================
export const RARITIES = {
  common:    { id: "common",    rank: 1, name: "Basic",     color: "#22c55e", bg: "#14532d", smokeHex: 0x4ade80, ammoDmgMult: 1.00, healMult: 1.00 },
  rare:      { id: "rare",      rank: 2, name: "Rare",      color: "#3b82f6", bg: "#1e3a8a", smokeHex: 0x60a5fa, ammoDmgMult: 1.25, healMult: 1.35 },
  epic:      { id: "epic",      rank: 3, name: "Epic",      color: "#a855f7", bg: "#581c87", smokeHex: 0xc084fc, ammoDmgMult: 1.55, healMult: 1.75 },
  legendary: { id: "legendary", rank: 4, name: "Golden",    color: "#eab308", bg: "#713f12", smokeHex: 0xfacc15, ammoDmgMult: 1.90, healMult: 2.25 },
  mythic:    { id: "mythic",    rank: 5, name: "Legendary", color: "#ef4444", bg: "#7f1d1d", smokeHex: 0xf87171, ammoDmgMult: 2.35, healMult: 2.90 }
};

export const RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythic"];

// ==================== SCRAP MATERIALS ====================
export const SCRAPS = {
  metal:   { id: "metal",   itemId: "scrap_metal",   name: "Scrap Metal",   rarity: "common", icon: "⚙", color: "#94a3b8" },
  wood:    { id: "wood",    itemId: "scrap_wood",    name: "Timber Planks", rarity: "common", icon: "🪵", color: "#b45309" },
  plastic: { id: "plastic", itemId: "scrap_plastic", name: "Polymer Scrap", rarity: "rare",   icon: "🧪", color: "#38bdf8" },
  brass:   { id: "brass",   itemId: "scrap_brass",   name: "Steam Brass",   rarity: "rare",   icon: "🔔", color: "#eab308" },
  cores:   { id: "cores",   itemId: "scrap_cores",   name: "Aether Coils",  rarity: "epic",   icon: "⚡", color: "#c084fc" }
};

export const SCRAP_ORDER = ["metal", "wood", "plastic", "brass", "cores"];

// ==================== COMPLETE WALKER PARTS CATALOG ====================
export const PARTS = {
  // --- 4-LEGGED SPIDER CHASSIS LEGS ---
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 560, reqTorque: 40, maxSpeed: 20, turnRate: 0.65, hp: 360,
    craft: { metal: 12, wood: 6 }, craftQty: 1, repairMat: "metal"
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 850, reqTorque: 75, maxSpeed: 23, turnRate: 0.72, hp: 520,
    craft: { metal: 24, brass: 10, plastic: 6 }, craftQty: 1, repairMat: "metal"
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 1180, reqTorque: 120, maxSpeed: 26, turnRate: 0.80, hp: 720,
    craft: { metal: 40, brass: 22, plastic: 14, cores: 4 }, craftQty: 1, repairMat: "metal"
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 1600, reqTorque: 175, maxSpeed: 29, turnRate: 0.88, hp: 980,
    craft: { metal: 65, brass: 38, plastic: 22, cores: 12 }, craftQty: 1, repairMat: "brass"
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 2150, reqTorque: 240, maxSpeed: 33, turnRate: 0.96, hp: 1400,
    craft: { metal: 100, brass: 60, plastic: 35, cores: 24 }, craftQty: 1, repairMat: "brass"
  },

  // --- FLOOR PANELS (WOOD & METAL) ---
  panel_wood: {
    id: "panel_wood", slot: "deck", category: "panel", material: "wood", rarity: "common",
    name: "Wood Deck Panel", weight: 5, powerUse: 0, hp: 140, craft: { wood: 2 }, craftQty: 2, repairMat: "wood"
  },
  panel_iron: {
    id: "panel_iron", slot: "deck", category: "panel", material: "metal", rarity: "rare",
    name: "Metal Deck Panel", weight: 9, powerUse: 0, hp: 290, craft: { metal: 3, brass: 1 }, craftQty: 2, repairMat: "metal"
  },

  // --- WALLS, WINDOWS, BARLESS WINDSHIELDS, DOORS & JUMPABLE FENCES ---
  wall_wood: {
    id: "wall_wood", slot: "deck", category: "wall", wallType: "solid", material: "wood", rarity: "common",
    name: "Wood Wall", weight: 7, powerUse: 0, hp: 160, craft: { wood: 3 }, craftQty: 2, repairMat: "wood"
  },
  wall_metal: {
    id: "wall_metal", slot: "deck", category: "wall", wallType: "solid", material: "metal", rarity: "rare",
    name: "Metal Wall", weight: 13, powerUse: 0, hp: 340, craft: { metal: 4 }, craftQty: 2, repairMat: "metal"
  },
  window_wood: {
    id: "window_wood", slot: "deck", category: "wall", wallType: "window", material: "wood", rarity: "common",
    name: "Wood Window Wall", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, plastic: 1 }, craftQty: 1, repairMat: "wood"
  },
  window_metal: {
    id: "window_metal", slot: "deck", category: "wall", wallType: "window", material: "metal", rarity: "rare",
    name: "Metal Window Wall", weight: 11, powerUse: 0, hp: 300, craft: { metal: 4, plastic: 1 }, craftQty: 1, repairMat: "metal"
  },
  windshield_wood: {
    id: "windshield_wood", slot: "deck", category: "wall", wallType: "windshield", material: "wood", rarity: "common",
    name: "Wood Wide Windshield", weight: 6, powerUse: 0, hp: 135, craft: { wood: 3, plastic: 2 }, craftQty: 1, repairMat: "wood"
  },
  windshield_metal: {
    id: "windshield_metal", slot: "deck", category: "wall", wallType: "windshield", material: "metal", rarity: "rare",
    name: "Metal Wide Windshield", weight: 10, powerUse: 0, hp: 280, craft: { metal: 4, plastic: 2 }, craftQty: 1, repairMat: "metal"
  },
  door_wood: {
    id: "door_wood", slot: "deck", category: "door", wallType: "door", material: "wood", rarity: "common",
    name: "Wood Door Wall", weight: 7, powerUse: 0, hp: 150, craft: { wood: 3, metal: 1 }, craftQty: 1, repairMat: "wood"
  },
  door_metal: {
    id: "door_metal", slot: "deck", category: "door", wallType: "door", material: "metal", rarity: "rare",
    name: "Metal Door Wall", weight: 13, powerUse: 0, hp: 320, craft: { metal: 5, brass: 1 }, craftQty: 1, repairMat: "metal"
  },
  fence_wood: {
    id: "fence_wood", slot: "deck", category: "fence", material: "wood", rarity: "common",
    name: "Wood Safety Rail", weight: 4, powerUse: 0, hp: 90, craft: { wood: 2 }, craftQty: 2, repairMat: "wood"
  },
  fence_metal: {
    id: "fence_metal", slot: "deck", category: "fence", material: "metal", rarity: "rare",
    name: "Metal Safety Rail", weight: 7, powerUse: 0, hp: 190, craft: { metal: 3 }, craftQty: 2, repairMat: "metal"
  },

  // --- ROOFS / CEILINGS & DIAGONAL WALKABLE STAIRS / RAMPS ---
  roof_wood: {
    id: "roof_wood", slot: "deck", category: "roof", roofType: "solid", material: "wood", rarity: "common",
    name: "Wood Roof", weight: 5, powerUse: 0, hp: 130, craft: { wood: 3 }, craftQty: 2, repairMat: "wood"
  },
  roof_metal: {
    id: "roof_metal", slot: "deck", category: "roof", roofType: "solid", material: "metal", rarity: "rare",
    name: "Metal Roof", weight: 10, powerUse: 0, hp: 280, craft: { metal: 4 }, craftQty: 2, repairMat: "metal"
  },
  roof_hatch_wood: {
    id: "roof_hatch_wood", slot: "deck", category: "roof", roofType: "hatch", material: "wood", rarity: "common",
    name: "Wood Ladder-Hatch Roof", weight: 5, powerUse: 0, hp: 120, craft: { wood: 3, metal: 1 }, craftQty: 1, repairMat: "wood"
  },
  roof_hatch_metal: {
    id: "roof_hatch_metal", slot: "deck", category: "roof", roofType: "hatch", material: "metal", rarity: "rare",
    name: "Metal Ladder-Hatch Roof", weight: 9, powerUse: 0, hp: 260, craft: { metal: 4, brass: 1 }, craftQty: 1, repairMat: "metal"
  },
  stairs_wood: {
    id: "stairs_wood", slot: "deck", category: "stairs", material: "wood", rarity: "common",
    name: "Wood Diagonal Stairs", weight: 8, powerUse: 0, hp: 145, craft: { wood: 5, metal: 1 }, craftQty: 1, repairMat: "wood"
  },
  stairs_metal: {
    id: "stairs_metal", slot: "deck", category: "stairs", material: "metal", rarity: "rare",
    name: "Metal Diagonal Stairs", weight: 14, powerUse: 0, hp: 310, craft: { metal: 6, brass: 1 }, craftQty: 1, repairMat: "metal"
  },

  // --- LADDERS & RESPAWN BEDS ---
  ladder_common: {
    id: "ladder_common", slot: "deck", category: "ladder", ladderType: "boarding", rarity: "common",
    name: "Boarding Ladder (Ground)", weight: 10, powerUse: 0, hp: 160, craft: { wood: 4, metal: 4 }, craftQty: 1, repairMat: "metal"
  },
  ladder_interior: {
    id: "ladder_interior", slot: "deck", category: "ladder", ladderType: "interior", rarity: "common",
    name: "Interior Roof Ladder", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, metal: 2 }, craftQty: 1, repairMat: "wood"
  },
  bed_wood: {
    id: "bed_wood", slot: "deck", category: "bed", material: "wood", rarity: "common",
    name: "Outlaw Cot (Respawn)", weight: 14, powerUse: 0, hp: 140, craft: { wood: 6, plastic: 2 }, craftQty: 1, repairMat: "wood"
  },
  bed_metal: {
    id: "bed_metal", slot: "deck", category: "bed", material: "metal", rarity: "rare",
    name: "Armored Bunk (Respawn)", weight: 22, powerUse: 0, hp: 280, craft: { metal: 8, brass: 2, plastic: 2 }, craftQty: 1, repairMat: "metal"
  },

  // --- STEAM ENGINES (MAX 1 PER WALKER!) ---
  engine_common: {
    id: "engine_common", slot: "deck", category: "engine", rarity: "common", name: "Coal Boiler Mk I",
    torque: 55, weight: 65, powerUse: 12, hp: 240, craft: { metal: 10, wood: 8 }, craftQty: 1, repairMat: "metal"
  },
  engine_rare: {
    id: "engine_rare", slot: "deck", category: "engine", rarity: "rare", name: "Pressurized Steam Drive",
    torque: 95, weight: 95, powerUse: 20, hp: 330, craft: { metal: 22, brass: 12, plastic: 6 }, craftQty: 1, repairMat: "metal"
  },
  engine_epic: {
    id: "engine_epic", slot: "deck", category: "engine", rarity: "epic", name: "Aether-Turbine Engine",
    torque: 145, weight: 130, powerUse: 32, hp: 450, craft: { metal: 36, brass: 24, cores: 6 }, craftQty: 1, repairMat: "metal"
  },
  engine_legendary: {
    id: "engine_legendary", slot: "deck", category: "engine", rarity: "legendary", name: "Solar-Brass Reactor",
    torque: 205, weight: 170, powerUse: 46, hp: 600, craft: { metal: 55, brass: 40, plastic: 18, cores: 14 }, craftQty: 1, repairMat: "brass"
  },
  engine_mythic: {
    id: "engine_mythic", slot: "deck", category: "engine", rarity: "mythic", name: "Crimson Inferno Core",
    torque: 280, weight: 215, powerUse: 62, hp: 780, craft: { metal: 85, brass: 65, plastic: 30, cores: 28 }, craftQty: 1, repairMat: "brass"
  },

  // --- POWER GENERATORS (MAX 1 PER WALKER!) ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 45, weight: 50, powerUse: 0, hp: 200, craft: { metal: 8, wood: 6, brass: 4 }, craftQty: 1, repairMat: "metal"
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 80, weight: 78, powerUse: 0, hp: 280, craft: { metal: 18, brass: 14, plastic: 8 }, craftQty: 1, repairMat: "metal"
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 130, weight: 112, powerUse: 0, hp: 380, craft: { metal: 30, brass: 24, plastic: 16, cores: 6 }, craftQty: 1, repairMat: "metal"
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 195, weight: 150, powerUse: 0, hp: 520, craft: { metal: 50, brass: 40, cores: 15 }, craftQty: 1, repairMat: "brass"
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 285, weight: 195, powerUse: 0, hp: 680, craft: { metal: 75, brass: 60, plastic: 28, cores: 28 }, craftQty: 1, repairMat: "brass"
  },

  // --- WW2 HEAVY DECK CANNONS (CALIBER: "heavy" • RARITY = FASTER & LONGER RANGE!) ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "common",
    name: "WW2 75mm Field Cannon", damage: 64, range: 240, reloadSec: 2.3, projSpeed: 155,
    weight: 45, powerUse: 10, hp: 160, craft: { metal: 10, wood: 4 }, craftQty: 1, repairMat: "metal"
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "rare",
    name: "WW2 88mm Rifled Gun", damage: 64, range: 290, reloadSec: 2.1, projSpeed: 185,
    weight: 62, powerUse: 16, hp: 220, craft: { metal: 18, brass: 12, plastic: 4 }, craftQty: 1, repairMat: "metal"
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "epic",
    name: "WW2 105mm Siege Howitzer", damage: 64, range: 345, reloadSec: 1.85, projSpeed: 215,
    weight: 84, powerUse: 24, hp: 300, craft: { metal: 32, brass: 22, cores: 5 }, craftQty: 1, repairMat: "metal"
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "legendary",
    name: "WW2 128mm Naval Turret", damage: 64, range: 410, reloadSec: 1.6, projSpeed: 250,
    weight: 108, powerUse: 34, hp: 400, craft: { metal: 50, brass: 35, plastic: 16, cores: 12 }, craftQty: 1, repairMat: "brass"
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", cannonType: "heavy", caliber: "heavy", rarity: "mythic",
    name: "Crimson 155mm Dreadnought", damage: 64, range: 480, reloadSec: 1.35, projSpeed: 290,
    weight: 140, powerUse: 48, hp: 520, craft: { metal: 80, brass: 55, plastic: 26, cores: 24 }, craftQty: 1, repairMat: "brass"
  },

  // --- RAPID OTO MELARA AUTOCANNONS (CALIBER: "auto" • 25% BASE DMG • 15 MAG • 2s RELOAD) ---
  autocannon_common: {
    id: "autocannon_common", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "common",
    name: "Rusty 40mm Autocannon", damage: 16, range: 265, magSize: 15, fireIntervalSec: 0.42, reloadSec: 2.0, projSpeed: 235,
    weight: 38, powerUse: 12, hp: 145, craft: { metal: 12, brass: 6 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_rare: {
    id: "autocannon_rare", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "rare",
    name: "Naval 57mm Autocannon", damage: 16, range: 315, magSize: 15, fireIntervalSec: 0.40, reloadSec: 2.0, projSpeed: 270,
    weight: 54, powerUse: 18, hp: 200, craft: { metal: 22, brass: 14, plastic: 6 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_epic: {
    id: "autocannon_epic", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "epic",
    name: "OTO-76 Rapid Autocannon", damage: 16, range: 370, magSize: 15, fireIntervalSec: 0.38, reloadSec: 2.0, projSpeed: 305,
    weight: 74, powerUse: 26, hp: 275, craft: { metal: 36, brass: 24, cores: 6 }, craftQty: 1, repairMat: "metal"
  },
  autocannon_legendary: {
    id: "autocannon_legendary", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "legendary",
    name: "Gilded Super-Rapid 76mm", damage: 16, range: 430, magSize: 15, fireIntervalSec: 0.36, reloadSec: 2.0, projSpeed: 345,
    weight: 96, powerUse: 36, hp: 365, craft: { metal: 54, brass: 38, plastic: 18, cores: 12 }, craftQty: 1, repairMat: "brass"
  },
  autocannon_mythic: {
    id: "autocannon_mythic", slot: "deck", category: "cannon", cannonType: "auto", caliber: "auto", rarity: "mythic",
    name: "Crimson Flak-Melara Mk V", damage: 16, range: 495, magSize: 15, fireIntervalSec: 0.34, reloadSec: 2.0, projSpeed: 390,
    weight: 124, powerUse: 50, hp: 480, craft: { metal: 82, brass: 58, plastic: 28, cores: 24 }, craftQty: 1, repairMat: "brass"
  },

  // --- ESSENTIAL DECK MODULES ---
  helm_common: {
    id: "helm_common", slot: "deck", category: "helm", rarity: "common", name: "Brass Ship's Helm",
    weight: 20, powerUse: 4, hp: 220, craft: { wood: 8, brass: 4 }, craftQty: 1, repairMat: "wood"
  },
  cargo_common: {
    id: "cargo_common", slot: "deck", category: "cargo", rarity: "common", name: "Iron Loot Chest (30 Slots)",
    weight: 22, powerUse: 0, hp: 240, craft: { wood: 8, metal: 8 }, craftQty: 1, repairMat: "metal"
  }
};

// ==================== UNIFIED INVENTORY ITEM CATALOG (SCRAP, FOOD, MEDKITS, AMMO, PARTS) ====================
export const ITEMS = {};

// 1. Scrap Stack Items
for (const k of SCRAP_ORDER) {
  const sc = SCRAPS[k];
  ITEMS[sc.itemId] = {
    id: sc.itemId, kind: "scrap", scrapKey: k, name: sc.name, rarity: sc.rarity,
    maxStack: 30, previewShape: "scrap", desc: `Crafting & repair material (${sc.name}).`
  };
}

// 2. Foods (Heal-Over-Time Regeneration — scales with rarity!)
const FOOD_DEFS = [
  { id: "food_common",    rarity: "common",    name: "Canned Desert Beans",  regenTotal: 25, regenSec: 12, desc: "Restores 25 HP over 12s." },
  { id: "food_rare",      rarity: "rare",      name: "Spiced Jerky Ration",  regenTotal: 42, regenSec: 12, desc: "Restores 42 HP over 12s." },
  { id: "food_epic",      rarity: "epic",      name: "Steampunk Cactus Stew",regenTotal: 65, regenSec: 10, desc: "Restores 65 HP over 10s." },
  { id: "food_legendary", rarity: "legendary", name: "Gilded Captain Feast", regenTotal: 88, regenSec: 9,  desc: "Restores 88 HP over 9s." },
  { id: "food_mythic",    rarity: "mythic",    name: "Crimson Aether Elixir",regenTotal: 100, regenSec: 7, desc: "Rapidly restores 100 HP over 7s." }
];
for (const f of FOOD_DEFS) {
  ITEMS[f.id] = { ...f, kind: "food", maxStack: 5, previewShape: "food" };
}

// 3. Medical Kits (Instant Heal — scales with rarity!)
const MED_DEFS = [
  { id: "med_common",    rarity: "common",    name: "Field Bandages",       instantHeal: 22, desc: "Instantly heals 22 HP." },
  { id: "med_rare",      rarity: "rare",      name: "Military Medkit",      instantHeal: 40, desc: "Instantly heals 40 HP." },
  { id: "med_epic",      rarity: "epic",      name: "Steam Med-Injector",   instantHeal: 62, desc: "Instantly heals 62 HP." },
  { id: "med_legendary", rarity: "legendary", name: "Gilded Trauma Kit",    instantHeal: 85, desc: "Instantly heals 85 HP." },
  { id: "med_mythic",    rarity: "mythic",    name: "Crimson Miracle Stim", instantHeal: 100, desc: "Instantly restores full 100 HP." }
];
for (const m of MED_DEFS) {
  ITEMS[m.id] = { ...m, kind: "medkit", maxStack: 5, previewShape: "medkit" };
}

// 4. Caliber Ammunition (Fits ANY cannon of matching caliber; Rarity = Higher Damage!)
for (const rKey of RARITY_ORDER) {
  const r = RARITIES[rKey];
  ITEMS[`ammo_heavy_${rKey}`] = {
    id: `ammo_heavy_${rKey}`, kind: "ammo", caliber: "heavy", rarity: rKey,
    name: `${r.name} Heavy Naval Shell`, dmgMult: r.ammoDmgMult, maxStack: 25,
    craft: { metal: 2 + r.rank, brass: r.rank >= 2 ? r.rank : 0, cores: r.rank >= 4 ? 1 : 0 }, craftQty: 10,
    previewShape: "ammo_heavy", desc: `Heavy Cannon caliber. Damage multiplier: ${r.ammoDmgMult.toFixed(2)}x.`
  };
  ITEMS[`ammo_auto_${rKey}`] = {
    id: `ammo_auto_${rKey}`, kind: "ammo", caliber: "auto", rarity: rKey,
    name: `${r.name} Autocannon Shell`, dmgMult: r.ammoDmgMult, maxStack: 50,
    craft: { metal: 2 + r.rank, brass: r.rank >= 2 ? r.rank : 0, cores: r.rank >= 4 ? 1 : 0 }, craftQty: 25,
    previewShape: "ammo_auto", desc: `OTO Melara Autocannon caliber. Damage multiplier: ${r.ammoDmgMult.toFixed(2)}x.`
  };
}

// 5. Ready-Made Walker Part Items (Found in crates / carried in inventory -> stored in Hangar!)
for (const pt of Object.values(PARTS)) {
  ITEMS[`part_${pt.id}`] = {
    id: `part_${pt.id}`, kind: "part", partId: pt.id, rarity: pt.rarity,
    name: pt.name, maxStack: 1, previewShape: pt.category || pt.slot,
    desc: `Walker component (${RARITIES[pt.rarity]?.name || "Basic"}). Extract to install in Forge.`
  };
}

export function getItemDef(itemId) {
  return ITEMS[itemId] || null;
}

export function getItemRarityRank(itemId) {
  const def = ITEMS[itemId];
  return RARITIES[def?.rarity]?.rank || 1;
}

export function getHighestRarityOfItems(items = []) {
  let best = "common", bestRank = 0;
  for (const it of (items || [])) {
    if (!it || (it.qty || 0) <= 0) continue;
    const def = ITEMS[it.itemId];
    if (!def) continue;
    const rank = RARITIES[def.rarity]?.rank || 1;
    if (rank > bestRank) { bestRank = rank; best = def.rarity; }
  }
  return best;
}

// Add item stack into a slot-limited container array (returns leftover qty that didn't fit)
export function addItemToSlots(slots, itemId, qty, maxSlots) {
  const def = ITEMS[itemId];
  if (!def || qty <= 0) return qty;
  let rem = qty;
  const maxStack = def.maxStack || 1;

  for (let i = 0; i < slots.length && rem > 0; i++) {
    if (slots[i].itemId === itemId && slots[i].qty < maxStack) {
      const add = Math.min(rem, maxStack - slots[i].qty);
      slots[i].qty += add;
      rem -= add;
    }
  }
  while (rem > 0 && slots.length < maxSlots) {
    const add = Math.min(rem, maxStack);
    slots.push({ itemId, qty: add });
    rem -= add;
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

// Emergency Retreat Split: Saves 50% of total items, prioritizing LOWEST RARITY (non-rare) items!
// Rarer items go into `dropped` to remain in the desert loot box!
export function splitEmergencyRetreatLoot(allItems) {
  const flat = [];
  for (const it of (allItems || [])) {
    if (!it || !ITEMS[it.itemId] || it.qty <= 0) continue;
    flat.push({ itemId: it.itemId, qty: it.qty, rank: getItemRarityRank(it.itemId) });
  }
  // Sort ascending by rarity rank (common first, mythic last!)
  flat.sort((a, b) => a.rank - b.rank);

  let totalUnits = 0;
  for (const f of flat) totalUnits += f.qty;
  let saveQuota = Math.floor(totalUnits / 2);

  const saved = [];
  const dropped = [];
  for (const f of flat) {
    if (saveQuota <= 0) {
      addItemToSlots(dropped, f.itemId, f.qty, 999);
    } else if (f.qty <= saveQuota) {
      addItemToSlots(saved, f.itemId, f.qty, 999);
      saveQuota -= f.qty;
    } else {
      addItemToSlots(saved, f.itemId, saveQuota, 999);
      addItemToSlots(dropped, f.itemId, f.qty - saveQuota, 999);
      saveQuota = 0;
    }
  }
  return { saved, dropped };
}

// ==================== STARTER BLUEPRINT & INVENTORY ====================
export function createStarterBlueprint() {
  const ts = ODNR_CONFIG.deckTileSize;
  const modules = [];

  // 3x5 starter floor inside the 5x5 build grid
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
    { uid: "m_cannon", partId: "cannon_common",   lx: 0,        ly: 0, lz: -2 * ts, rotRad: 0 },
    { uid: "m_helm",   partId: "helm_common",     lx: 0,        ly: 0, lz: -1 * ts, rotRad: 0 },
    { uid: "m_gen",    partId: "gen_common",      lx: -1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_engine", partId: "engine_common",   lx:  1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_cargo",  partId: "cargo_common",    lx: 0,        ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_bed",    partId: "bed_wood",        lx: -1 * ts,  ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_ladder", partId: "ladder_common",   lx: 1.5 * ts, ly: 0, lz: 0,       rotRad: Math.PI * 0.5 },
    { uid: "m_win_l",  partId: "windshield_wood", lx: -1.5 * ts, ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 },
    { uid: "m_win_r",  partId: "windshield_wood", lx:  1.5 * ts, ly: 0, lz: -1 * ts, rotRad: -Math.PI * 0.5 }
  );

  return { name: "Rustbucket Mk I", legsId: "legs_common", modules };
}

export function createStarterPartInventory() {
  return {
    legs_common: 1,
    panel_wood: 25,
    panel_iron: 5,
    wall_wood: 8,
    wall_metal: 2,
    window_wood: 2,
    window_metal: 1,
    windshield_wood: 3,
    windshield_metal: 1,
    door_wood: 2,
    door_metal: 1,
    fence_wood: 6,
    fence_metal: 2,
    roof_wood: 8,
    roof_metal: 2,
    roof_hatch_wood: 2,
    roof_hatch_metal: 1,
    stairs_wood: 2,
    stairs_metal: 1,
    ladder_common: 2,
    ladder_interior: 2,
    bed_wood: 1,
    bed_metal: 0,
    engine_common: 1,
    gen_common: 1,
    cannon_common: 1,
    autocannon_common: 1,
    helm_common: 1,
    cargo_common: 2
  };
}

export function createStarterHangarStash() {
  return {
    scrap_metal: 45,
    scrap_wood: 45,
    scrap_plastic: 18,
    scrap_brass: 20,
    scrap_cores: 4,
    ammo_heavy_common: 30,
    ammo_auto_common: 60,
    food_common: 3,
    med_common: 3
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
  const lim = ODNR_CONFIG.cannonMaxYawRad;
  return Math.max(-lim, Math.min(lim, a));
}

// ==================== ORIENTED COLLISION (PLAYERS, JUMPABLE FENCES, 0-HP GHOSTS) ====================
export function testModuleCollision(lx, ly, lz, mod, radius, height, isDoorOpen = false, forProjectile = false, isAlive = true) {
  // 100% Destroyed (0 HP) parts become GHOSTS with ZERO collision for players & shells!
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
    // Walkable diagonal ramp: never blocks walking players; blocks shells hitting the ramp body!
    if (!forProjectile) return false;
    return Math.abs(mx) <= 1.2 + radius && Math.abs(mz) <= ts * 0.5 + radius && y1 >= 0 && y0 <= ODNR_CONFIG.storyHeight;
  }

  if (spec.category === "ladder") {
    if (!forProjectile) return false;
    const minY = spec.ladderType === "interior" ? 0 : -ODNR_CONFIG.deckHeight;
    const maxY = spec.ladderType === "interior" ? (wh + rt + 0.35) : 0.75;
    return Math.abs(mx) <= 0.58 + radius && Math.abs(mz) <= 0.28 + radius && y1 >= minY && y0 <= maxY;
  }

  if (spec.category === "fence") {
    // Safety guardrail: blocks walking off edge (height 1.05), but jumping raises y0 > 0.92 so players hop cleanly over!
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
    // Beds are low enough to jump over (0.75h) and solid to shells/walking
    if (!forProjectile && y0 >= 0.65) return false;
    return Math.abs(mx) <= 0.75 + radius && Math.abs(mz) <= 1.25 + radius && y1 >= 0 && y0 <= 0.85;
  }

  let hx = 0.85, hz = 0.85, maxH = 1.9;
  if (spec.category === "engine")         { hx = 1.15; hz = 1.25; maxH = 3.9; }
  else if (spec.category === "generator") { hx = 1.00; hz = 1.00; maxH = 2.25; }
  else if (spec.category === "cannon")    { hx = 0.88; hz = 0.90; maxH = 1.85; }
  else if (spec.category === "helm")      { hx = 0.52; hz = 0.45; maxH = 1.65; }
  else if (spec.category === "cargo")     { hx = 0.92; hz = 0.64; maxH = 1.48; }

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

// Compute exact supporting floor height (Panels, Roofs, AND Diagonal Stairs/Ramps!) at (lx, curLy, lz).
// Returns `null` if there is NO alive supporting floor beneath the player (so they fall off the Walker!).
export function getWalkerFloorHeightAt(lx, curLy, lz, blueprint, moduleHps = null) {
  const ts = ODNR_CONFIG.deckTileSize;
  const half = ts * 0.5 + 0.14;
  const storyH = ODNR_CONFIG.storyHeight;
  let bestY = null;

  // Central under-chassis top (small 2.6x3.4 core at y=0) is always solid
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
        const surfY = 0;
        if (surfY <= curLy + 1.15 && (bestY === null || surfY > bestY)) bestY = surfY;
      }
    } else if (spec.category === "roof") {
      if (Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) {
        // Hatch opening drops through if standing right over the center hole
        if (spec.roofType === "hatch" && Math.abs(lx - p.lx) < 0.65 && Math.abs(lz - p.lz) < 0.65) continue;
        const surfY = p.ly + storyH;
        if (surfY <= curLy + 1.15 && (bestY === null || surfY > bestY)) bestY = surfY;
      }
    } else if (spec.category === "stairs") {
      // Smooth walkable diagonal slope along module local Z: +ts/2 (bottom p.ly) -> -ts/2 (top p.ly + storyH)
      const rot = getModuleRotRad(mod);
      const dx = lx - p.lx, dz = lz - p.lz;
      const c = Math.cos(rot), s = Math.sin(rot);
      const mx = dx * c - dz * s;
      const mz = dx * s + dz * c;
      if (Math.abs(mx) <= 1.38 && Math.abs(mz) <= ts * 0.5 + 0.25) {
        const frac = Math.max(0, Math.min(1, (ts * 0.5 - mz) / ts));
        const surfY = p.ly + frac * storyH;
        if (surfY <= curLy + 1.45 && (bestY === null || surfY > bestY)) bestY = surfY;
      }
    }
  }
  return bestY;
}

// ==================== 3D MODULE AABB, STRICT 5x5/3-FLOOR BOUNDS & WELL-ATTACHED BFS ====================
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
  else if (spec.category === "cannon")    { w = 2.0; d = 2.1; minY = p.ly; maxY = p.ly + 1.85; }
  else if (spec.category === "helm")      { w = 1.2; d = 1.0; minY = p.ly; maxY = p.ly + 1.65; }
  else if (spec.category === "cargo")     { w = 1.9; d = 1.3; minY = p.ly; maxY = p.ly + 1.5; }

  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hx = (w * c + d * s) * 0.5;
  const hz = (w * s + d * c) * 0.5;
  return { minX: p.lx - hx, maxX: p.lx + hx, minY, maxY, minZ: p.lz - hz, maxZ: p.lz + hz };
}

function boxesOverlapStrict(a, b, modA, modB) {
  const sA = PARTS[modA.partId], sB = PARTS[modB.partId];
  // Allow interior ladder to pass through ladder-hatch roof, and stairs to meet upper hatch roof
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
  return ox && oy && oz;
}

// STRICT WELL-ATTACHED CHECK: Corner/tip kisses fail! Must share real face/edge overlap!
function boxesWellAttached(a, b, tol = 0.28) {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox < -tol || oy < -tol || oz < -tol) return false;

  const maxOv = Math.max(ox, oy, oz);
  const strongAxes = (ox >= 0.22 ? 1 : 0) + (oy >= 0.22 ? 1 : 0) + (oz >= 0.22 ? 1 : 0);
  // Needs at least 0.72 overlap along one primary axis AND >= 0.22 along a second axis (solid seam, zero corner-tip hacks!)
  return maxOv >= 0.72 && strongAxes >= 2;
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
  const maxDeckEdge = (ODNR_CONFIG.maxDeckTilesHalf + 0.5) * ts; // 2.5 * 3.4 = 8.5 (5x5 platform outer perimeter!)
  const maxFloorY = (ODNR_CONFIG.maxStories - 1) * ODNR_CONFIG.storyHeight + 0.35; // Floor 0, 1, 2 (3 stories max!)

  let weight = 0, powerUse = 0, powerOut = 0, totalTorque = 0;
  let hasHelm = false, hasEngine = false, hasLadder = false, panelCount = 0, chestCount = 0;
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
    if (spec.category === "engine") totalEngineCount++;
    if (spec.category === "generator") totalGenCount++;

    // Enforce 5x5 horizontal limit and 3-story vertical limit!
    if (!liveModuleHps && box) {
      const p = getModulePos(m);
      const allowEdgePad = spec.category === "ladder" ? 0.55 : 0.25;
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

  // 1. Anti-Clipping Check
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

  // 2. Strict Well-Attached Connectivity BFS from Central Core (No floating & no corner-tip hacks!)
  const floatingSet = new Set();
  if (!liveModuleHps && mods.length > 0) {
    const coreBox = { minX: -2.6, maxX: 2.6, minY: -0.9, maxY: 0.15, minZ: -3.6, maxZ: 3.6 };
    const visited = new Array(mods.length).fill(false);
    const queue = [];
    for (let i = 0; i < mods.length; i++) {
      if (boxes[i] && boxesWellAttached(boxes[i], coreBox, 0.28)) { visited[i] = true; queue.push(i); }
    }
    while (queue.length > 0) {
      const cur = queue.shift();
      for (let j = 0; j < mods.length; j++) {
        if (visited[j] || !boxes[j]) continue;
        if (boxesWellAttached(boxes[cur], boxes[j], 0.28)) { visited[j] = true; queue.push(j); }
      }
    }
    for (let i = 0; i < mods.length; i++) { if (!visited[i]) floatingSet.add(mods[i].uid); }
  }

  // 3. Real Part Inventory Quantity Check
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
  if (floatingSet.size > 0) issues.push(`${floatingSet.size} floating/weakly-attached part(s)!`);
  if (overStockParts.length > 0) issues.push(`Not enough stock: ${overStockParts[0]}`);

  const loadRatio = Math.min(1, weight / Math.max(1, legs.maxWeight));
  const effSpeed = (overweight || underpowered || lowTorque || !hasEngine)
    ? 0
    : Math.round((legs.maxSpeed * (1 - loadRatio * 0.25)) * 10) / 10;

  return {
    legs, footprint, panelCount, chestCount, weight, maxWeight: legs.maxWeight,
    powerUse, powerOut, torque: totalTorque, reqTorque: legs.reqTorque,
    maxSpeed: effSpeed, turnRate: legs.turnRate,
    smokeRarity: bestEngineRarity,
    smokeColor: RARITIES[bestEngineRarity]?.color || "#22c55e",
    smokeHex: RARITIES[bestEngineRarity]?.smokeHex || 0x4ade80,
    totalEngineCount, totalGenCount, aliveEngineCount, aliveGenCount,
    overlappingUids: Array.from(overlappingSet),
    floatingUids: Array.from(floatingSet),
    outOfBoundsUids: Array.from(outOfBoundsSet),
    hasHelm, hasEngine, hasLadder,
    canDeploy: issues.length === 0, issues
  };
}

// ==================== EXPANDED PROCEDURAL DESERT WORLD GENERATOR ====================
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

export function getDesertHeight(x, z, worldSeed = "DEFAULT") {
  const h = hashSeed(worldSeed);
  const p1 = (h % 628) * 0.01, p2 = ((h >>> 8) % 628) * 0.01, p3 = ((h >>> 16) % 628) * 0.01;
  const raw =
    Math.sin(x * 0.0095 + p1) * Math.cos(z * 0.0090 + p2) * 10.2 +
    Math.sin((x + z) * 0.019 + p3) * 3.3 +
    Math.cos((x - z) * 0.014 - p1) * 2.1;
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 52) / 58));
  return Math.round(raw * flatBlend * 100) / 100;
}

export function generateProceduralDesertWorld(worldSeed) {
  const rng = mulberry32(hashSeed(worldSeed + "|WORLD_LAYOUT_V2"));

  // 1. 4 Extraction Beacons (Center + 3 Outer Frontier Beacons across expanded map)
  const extractions = [
    { id: "ext_center", name: "Central Spire Beacon", x: 0, z: 0, y: getDesertHeight(0, 0, worldSeed), radius: ODNR_CONFIG.extractionRadius }
  ];
  const extNames = ["North-Rim Airship Beacon", "East-Canyon Beacon", "West-Dune Airship Beacon"];
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + rng() * 0.6;
    const rad = 430 + rng() * 170;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    extractions.push({
      id: `ext_${i + 1}`, name: extNames[i],
      x, z, y: getDesertHeight(x, z, worldSeed), radius: ODNR_CONFIG.extractionRadius
    });
  }

  // 2. 7 Desert Villages / Outposts with Houses, Workshops & Watchtowers
  const villageNames = [
    "Rusthollow Village", "Brasswell Outpost", "Cinderwatch Ruins",
    "Gearford Hamlet", "Iron Mesa", "Dusthaven Settlement", "Boiler Gorge"
  ];
  const villages = [], buildings = [], initialCrates = [];
  let crateSeq = 1;

  for (let v = 0; v < 7; v++) {
    const ang = (v / 7) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const rad = 185 + rng() * 390;
    const vx = Math.round(Math.cos(ang) * rad), vz = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(vx - e.x, vz - e.z) < 82)) continue;

    villages.push({ id: `vil_${v}`, name: villageNames[v % villageNames.length], x: vx, z: vz });
    const bCount = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < bCount; b++) {
      const ba = (b / bCount) * Math.PI * 2 + rng() * 0.5;
      const bd = 15 + rng() * 28;
      const bx = Math.round(vx + Math.cos(ba) * bd), bz = Math.round(vz + Math.sin(ba) * bd);
      const kind = b === 0 ? "tower" : b === 1 ? "workshop" : "house";
      const w = kind === "tower" ? 8.5 : kind === "workshop" ? 13.5 : 10.0;
      const d = kind === "tower" ? 8.5 : kind === "workshop" ? 11.5 : 9.0;
      const h = kind === "tower" ? 17.5 : kind === "workshop" ? 8.0 : 6.2;
      const radius = Math.hypot(w, d) * 0.52;

      buildings.push({
        id: `bld_${v}_${b}`, kind, x: bx, z: bz, y: getDesertHeight(bx, bz, worldSeed),
        w, d, h, radius: Math.round(radius * 10) / 10, rotY: rng() * Math.PI * 2
      });

      const lx = Math.round(bx + Math.cos(ba + 1.2) * (radius + 2.8));
      const lz = Math.round(bz + Math.sin(ba + 1.2) * (radius + 2.8));
      initialCrates.push({
        id: `cr_${crateSeq++}`, tier: kind === "tower" || kind === "workshop" ? "village_high" : "village",
        x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed)
      });
    }
  }

  // 3. Fallen Ancient Walker Wreckages across the desert (High-value randomized loot!)
  const wrecks = [];
  for (let wk = 0; wk < 8; wk++) {
    const ang = (wk / 8) * Math.PI * 2 + rng() * 0.55;
    const rad = 160 + rng() * 520;
    const wx = Math.round(Math.cos(ang) * rad), wz = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(wx - e.x, wz - e.z) < 75)) continue;
    if (buildings.some((b) => Math.hypot(wx - b.x, wz - b.z) < b.radius + 22)) continue;
    const wy = getDesertHeight(wx, wz, worldSeed);
    wrecks.push({
      id: `wrk_${wk}`, x: wx, y: wy, z: wz,
      radius: 11.5, rotY: rng() * Math.PI * 2, tiltZ: (rng() - 0.5) * 0.36
    });
    // 1–2 salvage crates right beside the downed Walker hulk
    for (let c = 0; c < (wk % 2 === 0 ? 2 : 1); c++) {
      const ca = rng() * Math.PI * 2;
      const lx = Math.round(wx + Math.cos(ca) * 13.5), lz = Math.round(wz + Math.sin(ca) * 13.5);
      initialCrates.push({
        id: `cr_${crateSeq++}`, tier: "walker_wreck",
        x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed)
      });
    }
  }

  // 4. Solid Rocks & Scrap Towers
  const obstacles = [];
  for (let i = 0; i < 82; i++) {
    const ang = rng() * Math.PI * 2, rad = 76 + rng() * 680;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(x - e.x, z - e.z) < 62)) continue;
    if (buildings.some((b) => Math.hypot(x - b.x, z - b.z) < b.radius + 15)) continue;
    if (wrecks.some((wk) => Math.hypot(x - wk.x, z - wk.z) < wk.radius + 15)) continue;

    const isTower = i % 4 === 0;
    const scale = 5.5 + rng() * 9.8;
    const radius = isTower ? scale * 0.56 : scale * 1.02;
    obstacles.push({
      id: `obs_${i}`, kind: isTower ? "scrap_tower" : "rock",
      x, z, y: getDesertHeight(x, z, worldSeed),
      scale: Math.round(scale * 10) / 10, radius: Math.round(radius * 10) / 10, rotY: rng() * Math.PI * 2
    });

    if (i % 4 === 0) {
      const lx = Math.round(x + Math.cos(ang + 1.5) * (radius + 3.5));
      const lz = Math.round(z + Math.sin(ang + 1.5) * (radius + 3.5));
      initialCrates.push({ id: `cr_${crateSeq++}`, tier: "dune", x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed) });
    }
  }

  // 5. Sparse Armored Fortress Bots patrolling far outer dunes
  const botSpawns = [];
  const botNames = ["Ironclad Warden", "Brass Citadel", "Dreadnought Marauder"];
  const botCount = rng() < 0.45 ? 2 : 1;
  const baseAng = rng() * Math.PI * 2;
  for (let i = 0; i < botCount; i++) {
    const ang = baseAng + i * Math.PI + (rng() - 0.5) * 0.5;
    const rad = 460 + rng() * 210;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    const isGolden = i === 1 || rng() < 0.35;
    botSpawns.push({
      id: `bot_${i + 1}`,
      name: botNames[(i + Math.floor(rng() * botNames.length)) % botNames.length],
      rarity: isGolden ? "legendary" : "epic",
      x, z, maxHp: isGolden ? 740 : 540
    });
  }

  return { worldSeed, extractions, villages, buildings, wrecks, obstacles, initialCrates, botSpawns };
}
