// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog & Physics)
// 30-Min Worlds • OTO Melara Autocannons • Full OBB Part Collision & Doors
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 640,
  maxSquadSize: 4,
  deckTileSize: 3.4,
  wallHeight: 3.2,
  roofThickness: 0.32,
  deckHeight: 9.8,
  chassisHipY: 5.5,
  maxBuildRadius: 22.0,
  cannonMaxYawDeg: 70,
  cannonMaxYawRad: (70 * Math.PI) / 180,
  extractionRadius: 40,
  worldRotateMs: 30 * 60 * 1000,    // New procedural desert world every 30 minutes
  worldStormDelayMs: 5 * 60 * 1000, // Old world gets lethal sandstorm 5 min after rotation
  extractDurationSec: 120,
  retreatDurationSec: 60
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

// ==================== COMPLETE PARTS CATALOG ====================
export const PARTS = {
  // --- 4-LEGGED MECHANICAL SPIDER CHASSIS LEGS ---
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 540, reqTorque: 40, maxSpeed: 20, turnRate: 0.65, hp: 360,
    craft: { metal: 12, wood: 6 }, craftQty: 1
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 820, reqTorque: 75, maxSpeed: 23, turnRate: 0.72, hp: 520,
    craft: { metal: 24, brass: 10, plastic: 6 }, craftQty: 1
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 1150, reqTorque: 120, maxSpeed: 26, turnRate: 0.80, hp: 720,
    craft: { metal: 40, brass: 22, plastic: 14, cores: 4 }, craftQty: 1
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 1550, reqTorque: 175, maxSpeed: 29, turnRate: 0.88, hp: 980,
    craft: { metal: 65, brass: 38, plastic: 22, cores: 12 }, craftQty: 1
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 2100, reqTorque: 240, maxSpeed: 33, turnRate: 0.96, hp: 1400,
    craft: { metal: 100, brass: 60, plastic: 35, cores: 24 }, craftQty: 1
  },

  // --- FLOOR PANELS (WOOD & METAL) ---
  panel_wood: {
    id: "panel_wood", slot: "deck", category: "panel", material: "wood", rarity: "common",
    name: "Wood Deck Panel", weight: 5, powerUse: 0, hp: 140, craft: { wood: 2 }, craftQty: 2
  },
  panel_iron: {
    id: "panel_iron", slot: "deck", category: "panel", material: "metal", rarity: "rare",
    name: "Metal Deck Panel", weight: 9, powerUse: 0, hp: 290, craft: { metal: 3, brass: 1 }, craftQty: 2
  },

  // --- WALLS: SOLID, WINDOW, WIDE WINDSHIELD (NO BARS!) & INTERACTIVE DOORS ---
  wall_wood: {
    id: "wall_wood", slot: "deck", category: "wall", wallType: "solid", material: "wood", rarity: "common",
    name: "Wood Wall", weight: 7, powerUse: 0, hp: 160, craft: { wood: 3 }, craftQty: 2
  },
  wall_metal: {
    id: "wall_metal", slot: "deck", category: "wall", wallType: "solid", material: "metal", rarity: "rare",
    name: "Metal Wall", weight: 13, powerUse: 0, hp: 340, craft: { metal: 4 }, craftQty: 2
  },
  window_wood: {
    id: "window_wood", slot: "deck", category: "wall", wallType: "window", material: "wood", rarity: "common",
    name: "Wood Window Wall", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, plastic: 1 }, craftQty: 1
  },
  window_metal: {
    id: "window_metal", slot: "deck", category: "wall", wallType: "window", material: "metal", rarity: "rare",
    name: "Metal Window Wall", weight: 11, powerUse: 0, hp: 300, craft: { metal: 4, plastic: 1 }, craftQty: 1
  },
  windshield_wood: {
    id: "windshield_wood", slot: "deck", category: "wall", wallType: "windshield", material: "wood", rarity: "common",
    name: "Wood Wide Windshield", weight: 6, powerUse: 0, hp: 135, craft: { wood: 3, plastic: 2 }, craftQty: 1
  },
  windshield_metal: {
    id: "windshield_metal", slot: "deck", category: "wall", wallType: "windshield", material: "metal", rarity: "rare",
    name: "Metal Wide Windshield", weight: 10, powerUse: 0, hp: 280, craft: { metal: 4, plastic: 2 }, craftQty: 1
  },
  door_wood: {
    id: "door_wood", slot: "deck", category: "door", wallType: "door", material: "wood", rarity: "common",
    name: "Wood Door Wall", weight: 7, powerUse: 0, hp: 150, craft: { wood: 3, metal: 1 }, craftQty: 1
  },
  door_metal: {
    id: "door_metal", slot: "deck", category: "door", wallType: "door", material: "metal", rarity: "rare",
    name: "Metal Door Wall", weight: 13, powerUse: 0, hp: 320, craft: { metal: 5, brass: 1 }, craftQty: 1
  },

  // --- ROOFS / CEILINGS: SOLID & LADDER HATCH ---
  roof_wood: {
    id: "roof_wood", slot: "deck", category: "roof", roofType: "solid", material: "wood", rarity: "common",
    name: "Wood Roof", weight: 5, powerUse: 0, hp: 130, craft: { wood: 3 }, craftQty: 2
  },
  roof_metal: {
    id: "roof_metal", slot: "deck", category: "roof", roofType: "solid", material: "metal", rarity: "rare",
    name: "Metal Roof", weight: 10, powerUse: 0, hp: 280, craft: { metal: 4 }, craftQty: 2
  },
  roof_hatch_wood: {
    id: "roof_hatch_wood", slot: "deck", category: "roof", roofType: "hatch", material: "wood", rarity: "common",
    name: "Wood Ladder-Hatch Roof", weight: 5, powerUse: 0, hp: 120, craft: { wood: 3, metal: 1 }, craftQty: 1
  },
  roof_hatch_metal: {
    id: "roof_hatch_metal", slot: "deck", category: "roof", roofType: "hatch", material: "metal", rarity: "rare",
    name: "Metal Ladder-Hatch Roof", weight: 9, powerUse: 0, hp: 260, craft: { metal: 4, brass: 1 }, craftQty: 1
  },

  // --- LADDERS ---
  ladder_common: {
    id: "ladder_common", slot: "deck", category: "ladder", ladderType: "boarding", rarity: "common",
    name: "Boarding Ladder (Ground)", weight: 10, powerUse: 0, hp: 160, craft: { wood: 4, metal: 4 }, craftQty: 1
  },
  ladder_interior: {
    id: "ladder_interior", slot: "deck", category: "ladder", ladderType: "interior", rarity: "common",
    name: "Interior Roof Ladder", weight: 6, powerUse: 0, hp: 140, craft: { wood: 3, metal: 2 }, craftQty: 1
  },

  // --- STEAM ENGINES (MAX 1 PER WALKER!) ---
  engine_common: {
    id: "engine_common", slot: "deck", category: "engine", rarity: "common", name: "Coal Boiler Mk I",
    torque: 55, weight: 65, powerUse: 12, hp: 240, craft: { metal: 10, wood: 8 }, craftQty: 1
  },
  engine_rare: {
    id: "engine_rare", slot: "deck", category: "engine", rarity: "rare", name: "Pressurized Steam Drive",
    torque: 95, weight: 95, powerUse: 20, hp: 330, craft: { metal: 22, brass: 12, plastic: 6 }, craftQty: 1
  },
  engine_epic: {
    id: "engine_epic", slot: "deck", category: "engine", rarity: "epic", name: "Aether-Turbine Engine",
    torque: 145, weight: 130, powerUse: 32, hp: 450, craft: { metal: 36, brass: 24, cores: 6 }, craftQty: 1
  },
  engine_legendary: {
    id: "engine_legendary", slot: "deck", category: "engine", rarity: "legendary", name: "Solar-Brass Reactor",
    torque: 205, weight: 170, powerUse: 46, hp: 600, craft: { metal: 55, brass: 40, plastic: 18, cores: 14 }, craftQty: 1
  },
  engine_mythic: {
    id: "engine_mythic", slot: "deck", category: "engine", rarity: "mythic", name: "Crimson Inferno Core",
    torque: 280, weight: 215, powerUse: 62, hp: 780, craft: { metal: 85, brass: 65, plastic: 30, cores: 28 }, craftQty: 1
  },

  // --- POWER GENERATORS (MAX 1 PER WALKER!) ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 45, weight: 50, powerUse: 0, hp: 200, craft: { metal: 8, wood: 6, brass: 4 }, craftQty: 1
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 80, weight: 78, powerUse: 0, hp: 280, craft: { metal: 18, brass: 14, plastic: 8 }, craftQty: 1
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 130, weight: 112, powerUse: 0, hp: 380, craft: { metal: 30, brass: 24, plastic: 16, cores: 6 }, craftQty: 1
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 195, weight: 150, powerUse: 0, hp: 520, craft: { metal: 50, brass: 40, cores: 15 }, craftQty: 1
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 285, weight: 195, powerUse: 0, hp: 680, craft: { metal: 75, brass: 60, plastic: 28, cores: 28 }, craftQty: 1
  },

  // --- WW2 HEAVY DECK CANNONS (±70° ROTATION ARC!) ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", cannonType: "heavy", rarity: "common",
    name: "WW2 75mm Field Cannon", damage: 64, range: 240, reloadSec: 2.4, projSpeed: 155,
    weight: 45, powerUse: 10, hp: 160, craft: { metal: 10, wood: 4 }, craftQty: 1
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", cannonType: "heavy", rarity: "rare",
    name: "WW2 88mm Rifled Gun", damage: 96, range: 275, reloadSec: 2.1, projSpeed: 165,
    weight: 62, powerUse: 16, hp: 220, craft: { metal: 18, brass: 12, plastic: 4 }, craftQty: 1
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", cannonType: "heavy", rarity: "epic",
    name: "WW2 105mm Siege Howitzer", damage: 136, range: 315, reloadSec: 1.85, projSpeed: 175,
    weight: 84, powerUse: 24, hp: 300, craft: { metal: 32, brass: 22, cores: 5 }, craftQty: 1
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", cannonType: "heavy", rarity: "legendary",
    name: "WW2 128mm Naval Turret", damage: 184, range: 360, reloadSec: 1.6, projSpeed: 185,
    weight: 108, powerUse: 34, hp: 400, craft: { metal: 50, brass: 35, plastic: 16, cores: 12 }, craftQty: 1
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", cannonType: "heavy", rarity: "mythic",
    name: "Crimson 155mm Dreadnought", damage: 256, range: 410, reloadSec: 1.35, projSpeed: 195,
    weight: 140, powerUse: 48, hp: 520, craft: { metal: 80, brass: 55, plastic: 26, cores: 24 }, craftQty: 1
  },

  // --- RAPID-FIRE NAVAL AUTOCANNONS (OTO MELARA CADENCE • 25% DMG • 15 MAG • 2s RELOAD • FASTER SHELLS) ---
  autocannon_common: {
    id: "autocannon_common", slot: "deck", category: "cannon", cannonType: "auto", rarity: "common",
    name: "Rusty 40mm Autocannon", damage: 16, range: 260, magSize: 15, fireIntervalSec: 0.42, reloadSec: 2.0, projSpeed: 245,
    weight: 38, powerUse: 12, hp: 145, craft: { metal: 12, brass: 6 }, craftQty: 1
  },
  autocannon_rare: {
    id: "autocannon_rare", slot: "deck", category: "cannon", cannonType: "auto", rarity: "rare",
    name: "Naval 57mm Autocannon", damage: 24, range: 290, magSize: 15, fireIntervalSec: 0.40, reloadSec: 2.0, projSpeed: 255,
    weight: 54, powerUse: 18, hp: 200, craft: { metal: 22, brass: 14, plastic: 6 }, craftQty: 1
  },
  autocannon_epic: {
    id: "autocannon_epic", slot: "deck", category: "cannon", cannonType: "auto", rarity: "epic",
    name: "OTO-76 Rapid Autocannon", damage: 34, range: 325, magSize: 15, fireIntervalSec: 0.38, reloadSec: 2.0, projSpeed: 270,
    weight: 74, powerUse: 26, hp: 275, craft: { metal: 36, brass: 24, cores: 6 }, craftQty: 1
  },
  autocannon_legendary: {
    id: "autocannon_legendary", slot: "deck", category: "cannon", cannonType: "auto", rarity: "legendary",
    name: "Gilded Super-Rapid 76mm", damage: 46, range: 365, magSize: 15, fireIntervalSec: 0.36, reloadSec: 2.0, projSpeed: 285,
    weight: 96, powerUse: 36, hp: 365, craft: { metal: 54, brass: 38, plastic: 18, cores: 12 }, craftQty: 1
  },
  autocannon_mythic: {
    id: "autocannon_mythic", slot: "deck", category: "cannon", cannonType: "auto", rarity: "mythic",
    name: "Crimson Flak-Melara Mk V", damage: 64, range: 410, magSize: 15, fireIntervalSec: 0.34, reloadSec: 2.0, projSpeed: 300,
    weight: 124, powerUse: 50, hp: 480, craft: { metal: 82, brass: 58, plastic: 28, cores: 24 }, craftQty: 1
  },

  // --- ESSENTIAL DECK MODULES ---
  helm_common: {
    id: "helm_common", slot: "deck", category: "helm", rarity: "common", name: "Brass Ship's Helm",
    weight: 20, powerUse: 4, hp: 220, craft: { wood: 8, brass: 4 }, craftQty: 1
  },
  cargo_common: {
    id: "cargo_common", slot: "deck", category: "cargo", rarity: "common", name: "Iron Loot Chest",
    weight: 22, powerUse: 0, hp: 240, craft: { wood: 8, metal: 8 }, craftQty: 1
  }
};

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
    { uid: "m_cannon", partId: "cannon_common",   lx: 0,        ly: 0, lz: -2 * ts, rotRad: 0 },
    { uid: "m_helm",   partId: "helm_common",     lx: 0,        ly: 0, lz: -1 * ts, rotRad: 0 },
    { uid: "m_gen",    partId: "gen_common",      lx: -1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_engine", partId: "engine_common",   lx:  1 * ts,  ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_cargo",  partId: "cargo_common",    lx: 0,        ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_ladder", partId: "ladder_common",   lx: 1.5 * ts, ly: 0, lz: 0,       rotRad: Math.PI * 0.5 },
    { uid: "m_win_l",  partId: "windshield_wood", lx: -1.5 * ts, ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 },
    { uid: "m_win_r",  partId: "windshield_wood", lx:  1.5 * ts, ly: 0, lz: -1 * ts, rotRad: -Math.PI * 0.5 }
  );

  return { name: "Rustbucket Mk I", legsId: "legs_common", modules };
}

export function createStarterPartInventory() {
  return {
    legs_common: 1,
    panel_wood: 20,
    panel_iron: 4,
    wall_wood: 6,
    wall_metal: 2,
    window_wood: 2,
    window_metal: 1,
    windshield_wood: 3,
    windshield_metal: 1,
    door_wood: 2,
    door_metal: 1,
    roof_wood: 6,
    roof_metal: 2,
    roof_hatch_wood: 2,
    roof_hatch_metal: 1,
    ladder_common: 2,
    ladder_interior: 2,
    engine_common: 1,
    gen_common: 1,
    cannon_common: 1,
    autocannon_common: 1,
    helm_common: 1,
    cargo_common: 1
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

// ==================== ORIENTED COLLISION FOR PLAYERS & PROJECTILES ON WALKER ====================
// Tests point/cylinder (lx, ly..ly+height, lz) in Walker-local space against ANY module's exact rotated OBB!
// Closed doors block completely; OPEN doors allow players & shells cleanly through the doorway!
export function testModuleCollision(lx, ly, lz, mod, radius, height, isDoorOpen = false, forProjectile = false) {
  const spec = PARTS[mod.partId];
  if (!spec) return false;

  const p = getModulePos(mod);
  const rot = getModuleRotRad(mod);
  const dx = lx - p.lx;
  const dz = lz - p.lz;
  const dy = ly - p.ly;

  // Transform Walker-local offset into Module-local space (inverse of Three.js Y rotation)
  const c = Math.cos(rot), s = Math.sin(rot);
  const mx = dx * c - dz * s;
  const mz = dx * s + dz * c;

  const ts = ODNR_CONFIG.deckTileSize;
  const wh = ODNR_CONFIG.wallHeight;
  const rt = ODNR_CONFIG.roofThickness;
  const y0 = dy;
  const y1 = dy + height;

  if (spec.category === "panel") {
    if (!forProjectile) return false;
    return Math.abs(mx) <= ts * 0.5 + radius && Math.abs(mz) <= ts * 0.5 + radius && y1 >= -0.72 && y0 <= 0.04;
  }

  if (spec.category === "roof") {
    if (!forProjectile) return false;
    if (y1 < wh - radius || y0 > wh + rt + radius) return false;
    if (Math.abs(mx) > ts * 0.5 + radius || Math.abs(mz) > ts * 0.5 + radius) return false;
    // Hatch opening lets shells pass straight through the central hatch
    if (spec.roofType === "hatch" && Math.abs(mx) < 0.76 && Math.abs(mz) < 0.76) return false;
    return true;
  }

  if (spec.category === "ladder") {
    if (!forProjectile) return false; // Ladders stay smooth to approach & climb
    const minY = spec.ladderType === "interior" ? 0 : -ODNR_CONFIG.deckHeight;
    const maxY = spec.ladderType === "interior" ? (wh + rt + 0.35) : 0.75;
    return Math.abs(mx) <= 0.58 + radius && Math.abs(mz) <= 0.28 + radius && y1 >= minY && y0 <= maxY;
  }

  if (spec.category === "wall") {
    return Math.abs(mx) <= ts * 0.5 + radius && Math.abs(mz) <= 0.18 + radius && y1 >= 0 && y0 <= wh;
  }

  if (spec.category === "door") {
    if (Math.abs(mx) > ts * 0.5 + radius || Math.abs(mz) > 0.20 + radius || y1 < 0 || y0 > wh) return false;
    if (!isDoorOpen) return true; // Closed door blocks players & shots completely!
    // Open door: doorway [-0.82..+0.82, y 0..2.52] is passable! Side pillars & header still collide!
    if (y0 >= 2.52 || (forProjectile && y1 > 2.58)) return true;
    return Math.abs(mx) >= (0.82 - radius);
  }

  // Solid Deck Machinery (Engine, Generator, Cannons, Helm, Cargo)
  let hx = 0.85, hz = 0.85, maxH = 1.9;
  if (spec.category === "engine")         { hx = 1.15; hz = 1.25; maxH = 3.9; }
  else if (spec.category === "generator") { hx = 1.00; hz = 1.00; maxH = 2.25; }
  else if (spec.category === "cannon")    { hx = 0.88; hz = 0.90; maxH = 1.85; }
  else if (spec.category === "helm")      { hx = 0.65; hz = 0.55; maxH = 1.85; }
  else if (spec.category === "cargo")     { hx = 0.92; hz = 0.64; maxH = 1.48; }

  return Math.abs(mx) <= hx + radius && Math.abs(mz) <= hz + radius && y1 >= 0 && y0 <= maxH;
}

export function isPlayerBlockedByModules(lx, ly, lz, blueprint, moduleHps, doorStates, playerRadius = 0.36) {
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    const spec = PARTS[mod.partId];
    if (!spec) continue;
    const isOpen = Boolean(doorStates && doorStates[mod.uid]);
    if (testModuleCollision(lx, ly, lz, mod, playerRadius, 2.05, isOpen, false)) {
      return true;
    }
  }
  return false;
}

// ==================== 3D MODULE AABB (ANTI-CLIP & CONNECTIVITY BFS IN HANGAR) ====================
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
  else if (spec.category === "roof")      { w = ts; d = ts; minY = p.ly + wh; maxY = p.ly + wh + rt; }
  else if (spec.category === "ladder") {
    if (spec.ladderType === "interior")   { w = 1.0; d = 0.45; minY = p.ly; maxY = p.ly + wh + 0.35; }
    else                                  { w = 1.15; d = 0.55; minY = p.ly - 0.65; maxY = p.ly + 0.75; }
  }
  else if (spec.category === "engine")    { w = 2.4; d = 2.6; minY = p.ly; maxY = p.ly + 3.9; }
  else if (spec.category === "generator") { w = 2.1; d = 2.1; minY = p.ly; maxY = p.ly + 2.25; }
  else if (spec.category === "cannon")    { w = 2.0; d = 2.1; minY = p.ly; maxY = p.ly + 1.85; }
  else if (spec.category === "helm")      { w = 1.5; d = 1.3; minY = p.ly; maxY = p.ly + 1.85; }
  else if (spec.category === "cargo")     { w = 1.9; d = 1.3; minY = p.ly; maxY = p.ly + 1.5; }

  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hx = (w * c + d * s) * 0.5;
  const hz = (w * s + d * c) * 0.5;
  return { minX: p.lx - hx, maxX: p.lx + hx, minY, maxY, minZ: p.lz - hz, maxZ: p.lz + hz };
}

function boxesOverlapStrict(a, b, modA, modB) {
  const sA = PARTS[modA.partId], sB = PARTS[modB.partId];
  if (
    (sA?.ladderType === "interior" && sB?.roofType === "hatch") ||
    (sB?.ladderType === "interior" && sA?.roofType === "hatch")
  ) return false;

  const epsXZ = 0.24;
  const epsYA = Math.min(0.14, (a.maxY - a.minY) * 0.28);
  const epsYB = Math.min(0.14, (b.maxY - b.minY) * 0.28);

  const ox = (a.minX + epsXZ) < (b.maxX - epsXZ) && (a.maxX - epsXZ) > (b.minX + epsXZ);
  const oy = (a.minY + epsYA) < (b.maxY - epsYB) && (a.maxY - epsYA) > (b.minY + epsYB);
  const oz = (a.minZ + epsXZ) < (b.maxZ - epsXZ) && (a.maxZ - epsXZ) > (b.minZ + epsXZ);
  return ox && oy && oz;
}

function boxesTouch(a, b, tol = 0.36) {
  return (
    a.minX <= b.maxX + tol && a.maxX >= b.minX - tol &&
    a.minY <= b.maxY + tol && a.maxY >= b.minY - tol &&
    a.minZ <= b.maxZ + tol && a.maxZ >= b.minZ - tol
  );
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
  const roofWalkY = ODNR_CONFIG.wallHeight + ODNR_CONFIG.roofThickness;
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
      panels.push({ lx: p.lx, ly: p.ly + roofWalkY, lz: p.lz });
    }
  }
  return { panels, halfW: maxX, halfD: maxZ, collisionRadius: Math.max(9.8, Math.round((maxR + 3.0) * 10) / 10) };
}

export function isPointOnWalkableSurface(lx, ly, lz, panels) {
  const half = ODNR_CONFIG.deckTileSize * 0.5 + 0.25;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    if (Math.abs(ly - p.ly) <= 0.8 && Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) return true;
  }
  return false;
}

export function computeWalkerStats(blueprint, liveModuleHps = null, partInventory = null) {
  const legs = PARTS[blueprint?.legsId] || PARTS.legs_common;
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  const footprint = getWalkerFootprint(blueprint);

  let weight = 0, powerUse = 0, powerOut = 0, totalTorque = 0;
  let hasHelm = false, hasEngine = false, hasLadder = false, panelCount = 0;
  let totalEngineCount = 0, totalGenCount = 0;
  let aliveEngineCount = 0, aliveGenCount = 0;
  let bestEngineRarity = "common", bestEngineRank = 0;

  const boxes = [];
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const spec = PARTS[m.partId];
    boxes.push(spec ? getPartLocalBox(m) : null);
    if (!spec) continue;

    weight += spec.weight || 0;
    if (spec.category === "panel") panelCount++;
    if (spec.category === "engine") totalEngineCount++;
    if (spec.category === "generator") totalGenCount++;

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
    const coreBox = { minX: -3.2, maxX: 3.2, minY: -0.9, maxY: 0.25, minZ: -4.4, maxZ: 4.4 };
    const visited = new Array(mods.length).fill(false);
    const queue = [];
    for (let i = 0; i < mods.length; i++) {
      if (boxes[i] && boxesTouch(boxes[i], coreBox, 0.35)) { visited[i] = true; queue.push(i); }
    }
    while (queue.length > 0) {
      const cur = queue.shift();
      for (let j = 0; j < mods.length; j++) {
        if (visited[j] || !boxes[j]) continue;
        if (boxesTouch(boxes[cur], boxes[j], 0.36)) { visited[j] = true; queue.push(j); }
      }
    }
    for (let i = 0; i < mods.length; i++) { if (!visited[i]) floatingSet.add(mods[i].uid); }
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
  if (totalEngineCount > 1) issues.push("Max 1 Steam Engine allowed per Walker!");
  if (totalGenCount > 1) issues.push("Max 1 Power Generator allowed per Walker!");
  if (!hasHelm) issues.push("Needs a Brass Ship's Helm");
  if (!hasEngine) issues.push("Needs 1 Steam Engine");
  if (overweight) issues.push(`Overweight (${weight}/${legs.maxWeight} kg) — upgrade Legs!`);
  if (underpowered) issues.push(`Insufficient Energy (${powerUse}/${powerOut} W) — upgrade Generator!`);
  if (lowTorque) issues.push(`Engine too weak for Legs (${totalTorque}/${legs.reqTorque} Nm) — upgrade Engine!`);
  if (overlappingSet.size > 0) issues.push(`${overlappingSet.size} part(s) clipping inside each other — separate them!`);
  if (floatingSet.size > 0) issues.push(`${floatingSet.size} floating part(s) — attach everything to the platform!`);
  if (overStockParts.length > 0) issues.push(`Not enough stock: ${overStockParts[0]}`);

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
    totalEngineCount, totalGenCount, aliveEngineCount, aliveGenCount,
    overlappingUids: Array.from(overlappingSet),
    floatingUids: Array.from(floatingSet),
    hasHelm, hasEngine, hasLadder,
    canDeploy: issues.length === 0, issues
  };
}

// ==================== DETERMINISTIC PROCEDURAL WORLD GENERATOR ====================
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
    Math.sin(x * 0.0105 + p1) * Math.cos(z * 0.0098 + p2) * 9.8 +
    Math.sin((x + z) * 0.021 + p3) * 3.2 +
    Math.cos((x - z) * 0.015 - p1) * 2.1;
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 50) / 55));
  return Math.round(raw * flatBlend * 100) / 100;
}

export function generateProceduralDesertWorld(worldSeed) {
  const rng = mulberry32(hashSeed(worldSeed + "|WORLD_LAYOUT"));

  const extractions = [
    { id: "ext_center", name: "Central Spire Beacon", x: 0, z: 0, y: getDesertHeight(0, 0, worldSeed), radius: ODNR_CONFIG.extractionRadius }
  ];
  for (let i = 0; i < 2; i++) {
    const ang = rng() * Math.PI * 2 + i * Math.PI;
    const rad = 320 + rng() * 110;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    extractions.push({
      id: `ext_${i + 1}`,
      name: i === 0 ? "North-Rim Airship Beacon" : "South-Dune Airship Beacon",
      x, z, y: getDesertHeight(x, z, worldSeed), radius: ODNR_CONFIG.extractionRadius
    });
  }

  const villageNames = ["Rusthollow Village", "Brasswell Outpost", "Cinderwatch Ruins", "Gearford Hamlet", "Iron Mesa"];
  const villages = [], buildings = [], initialCrates = [];
  let crateSeq = 1;

  for (let v = 0; v < 5; v++) {
    const ang = (v / 5) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const rad = 165 + rng() * 240;
    const vx = Math.round(Math.cos(ang) * rad), vz = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(vx - e.x, vz - e.z) < 75)) continue;

    villages.push({ id: `vil_${v}`, name: villageNames[v % villageNames.length], x: vx, z: vz });
    const bCount = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < bCount; b++) {
      const ba = (b / bCount) * Math.PI * 2 + rng() * 0.5;
      const bd = 14 + rng() * 26;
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

      const lx = Math.round(bx + Math.cos(ba + 1.2) * (radius + 2.6));
      const lz = Math.round(bz + Math.sin(ba + 1.2) * (radius + 2.6));
      initialCrates.push({
        id: `cr_${crateSeq++}`, tier: kind === "tower" || kind === "workshop" ? "village_high" : "village",
        x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed)
      });
    }
  }

  const obstacles = [];
  for (let i = 0; i < 62; i++) {
    const ang = rng() * Math.PI * 2, rad = 72 + rng() * 480;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    if (extractions.some((e) => Math.hypot(x - e.x, z - e.z) < 60)) continue;
    if (buildings.some((b) => Math.hypot(x - b.x, z - b.z) < b.radius + 14)) continue;

    const isTower = i % 4 === 0;
    const scale = 5.5 + rng() * 9.5;
    const radius = isTower ? scale * 0.56 : scale * 1.02;
    obstacles.push({
      id: `obs_${i}`, kind: isTower ? "scrap_tower" : "rock",
      x, z, y: getDesertHeight(x, z, worldSeed),
      scale: Math.round(scale * 10) / 10, radius: Math.round(radius * 10) / 10, rotY: rng() * Math.PI * 2
    });

    if (i % 3 === 0) {
      const lx = Math.round(x + Math.cos(ang + 1.5) * (radius + 3.5));
      const lz = Math.round(z + Math.sin(ang + 1.5) * (radius + 3.5));
      initialCrates.push({ id: `cr_${crateSeq++}`, tier: "dune", x: lx, z: lz, y: getDesertHeight(lx, lz, worldSeed) });
    }
  }

  const botSpawns = [];
  const botNames = ["Ironclad Warden", "Brass Citadel", "Dreadnought Marauder"];
  const botCount = rng() < 0.40 ? 2 : 1;
  const baseAng = rng() * Math.PI * 2;
  for (let i = 0; i < botCount; i++) {
    const ang = baseAng + i * Math.PI + (rng() - 0.5) * 0.5;
    const rad = 380 + rng() * 140;
    const x = Math.round(Math.cos(ang) * rad), z = Math.round(Math.sin(ang) * rad);
    const isGolden = i === 1 || rng() < 0.35;
    botSpawns.push({
      id: `bot_${i + 1}`,
      name: botNames[(i + Math.floor(rng() * botNames.length)) % botNames.length],
      rarity: isGolden ? "legendary" : "epic",
      x, z, maxHp: isGolden ? 720 : 520
    });
  }

  return { worldSeed, extractions, villages, buildings, obstacles, initialCrates, botSpawns };
}
