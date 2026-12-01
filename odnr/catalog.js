// =========================================================================
// odnr/catalog.js — Outlaw Desert: No Return (Shared Catalog, Rules & World)
// Pure ES Module (imported by both Node.js server & Browser Three.js client)
// =========================================================================

export const ODNR_CONFIG = {
  worldHalfSize: 640,     // Open steampunk desert: -640..+640
  maxSquadSize: 4,        // Solo or host + up to 3 friends
  deckTileSize: 3.4,      // Size of 1 modular deck floor panel (3.4 x 3.4 units)
  deckHeight: 7.6,        // Platform elevation above desert floor on spider legs
  maxBuildRadius: 22.0,   // Max distance from center core that panels/modules can reach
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
export const PARTS = {
  // --- 4-LEGGED MECHANICAL SPIDER CHASSIS LEGS ---
  legs_common: {
    id: "legs_common", slot: "legs", rarity: "common", name: "Iron Strider Legs",
    maxWeight: 420, reqTorque: 40, maxSpeed: 20, turnRate: 0.65, hp: 320,
    craft: { metal: 12, wood: 6 }
  },
  legs_rare: {
    id: "legs_rare", slot: "legs", rarity: "rare", name: "Riveted Steel Legs",
    maxWeight: 660, reqTorque: 75, maxSpeed: 23, turnRate: 0.72, hp: 480,
    craft: { metal: 24, brass: 10, plastic: 6 }
  },
  legs_epic: {
    id: "legs_epic", slot: "legs", rarity: "epic", name: "Hydraulic Arachnid Legs",
    maxWeight: 940, reqTorque: 120, maxSpeed: 26, turnRate: 0.80, hp: 680,
    craft: { metal: 40, brass: 22, plastic: 14, cores: 4 }
  },
  legs_legendary: {
    id: "legs_legendary", slot: "legs", rarity: "legendary", name: "Gilded Piston Legs",
    maxWeight: 1280, reqTorque: 175, maxSpeed: 29, turnRate: 0.88, hp: 920,
    craft: { metal: 65, brass: 38, plastic: 22, cores: 12 }
  },
  legs_mythic: {
    id: "legs_mythic", slot: "legs", rarity: "mythic", name: "Crimson Dreadnought Legs",
    maxWeight: 1750, reqTorque: 240, maxSpeed: 33, turnRate: 0.96, hp: 1300,
    craft: { metal: 100, brass: 60, plastic: 35, cores: 24 }
  },

  // --- EXPANDABLE FLOOR DECK PANELS (BUILD PLATFORM PANEL BY PANEL!) ---
  panel_wood: {
    id: "panel_wood", slot: "deck", category: "panel", rarity: "common", name: "Timber Deck Panel",
    weight: 6, powerUse: 0, hp: 150,
    craft: { wood: 2, metal: 1 }
  },
  panel_iron: {
    id: "panel_iron", slot: "deck", category: "panel", rarity: "rare", name: "Riveted Iron Panel",
    weight: 10, powerUse: 0, hp: 280,
    craft: { metal: 4, brass: 2 }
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

  // --- POWER GENERATORS ---
  gen_common: {
    id: "gen_common", slot: "deck", category: "generator", rarity: "common", name: "Brass Dynamo",
    powerOut: 45, weight: 50, powerUse: 0, hp: 180,
    craft: { metal: 8, wood: 6, brass: 4 }
  },
  gen_rare: {
    id: "gen_rare", slot: "deck", category: "generator", rarity: "rare", name: "Twin-Coil Dynamo",
    powerOut: 80, weight: 78, powerUse: 0, hp: 260,
    craft: { metal: 18, brass: 14, plastic: 8 }
  },
  gen_epic: {
    id: "gen_epic", slot: "deck", category: "generator", rarity: "epic", name: "Tesla Capacitor Bank",
    powerOut: 130, weight: 112, powerUse: 0, hp: 360,
    craft: { metal: 30, brass: 24, plastic: 16, cores: 6 }
  },
  gen_legendary: {
    id: "gen_legendary", slot: "deck", category: "generator", rarity: "legendary", name: "Gilded Arc Generator",
    powerOut: 195, weight: 150, powerUse: 0, hp: 480,
    craft: { metal: 50, brass: 40, cores: 15 }
  },
  gen_mythic: {
    id: "gen_mythic", slot: "deck", category: "generator", rarity: "mythic", name: "Crimson Aether Furnace",
    powerOut: 285, weight: 195, powerUse: 0, hp: 640,
    craft: { metal: 75, brass: 60, plastic: 28, cores: 28 }
  },

  // --- DECK CANNONS (Operated directly with [F] when close & looking at them) ---
  cannon_common: {
    id: "cannon_common", slot: "deck", category: "cannon", rarity: "common", name: "Cast-Iron Cannon",
    damage: 45, range: 220, reloadSec: 2.6, weight: 45, powerUse: 10, hp: 150,
    craft: { metal: 10, wood: 4 }
  },
  cannon_rare: {
    id: "cannon_rare", slot: "deck", category: "cannon", rarity: "rare", name: "Rifled Brass Cannon",
    damage: 70, range: 260, reloadSec: 2.2, weight: 62, powerUse: 16, hp: 210,
    craft: { metal: 18, brass: 12, plastic: 4 }
  },
  cannon_epic: {
    id: "cannon_epic", slot: "deck", category: "cannon", rarity: "epic", name: "Steam Siege Howitzer",
    damage: 105, range: 300, reloadSec: 1.9, weight: 84, powerUse: 24, hp: 290,
    craft: { metal: 32, brass: 22, cores: 5 }
  },
  cannon_legendary: {
    id: "cannon_legendary", slot: "deck", category: "cannon", rarity: "legendary", name: "Gilded Rail-Mortar",
    damage: 150, range: 345, reloadSec: 1.6, weight: 108, powerUse: 34, hp: 380,
    craft: { metal: 50, brass: 35, plastic: 16, cores: 12 }
  },
  cannon_mythic: {
    id: "cannon_mythic", slot: "deck", category: "cannon", rarity: "mythic", name: "Crimson Leviathan Gun",
    damage: 215, range: 400, reloadSec: 1.4, weight: 140, powerUse: 48, hp: 500,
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
    id: "wall_common", slot: "deck", category: "wall", rarity: "common", name: "Armored Bulwark",
    weight: 16, powerUse: 0, hp: 240,
    craft: { metal: 6, wood: 4 }
  }
};

// Starter blueprint built from REAL attachable deck panels (3x5 = 15 panels) + core steampunk modules!
// Convention: Local -Z is BOW (Front), Local +Z is STERN (Rear), Local +X is RIGHT (Starboard).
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
    { uid: "m_cannon", partId: "cannon_common", lx: 0,       ly: 0, lz: -2 * ts, rotRad: 0 },
    { uid: "m_helm",   partId: "helm_common",   lx: 0,       ly: 0, lz: -1 * ts, rotRad: 0 },
    { uid: "m_gen",    partId: "gen_common",    lx: -1 * ts, ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_engine", partId: "engine_common", lx:  1 * ts, ly: 0, lz:  1 * ts, rotRad: 0 },
    { uid: "m_cargo",  partId: "cargo_common",  lx: 0,       ly: 0, lz:  2 * ts, rotRad: 0 },
    { uid: "m_ladder", partId: "ladder_common", lx:  1.45 * ts, ly: 0, lz: 0, rotRad: Math.PI * 0.5 },
    { uid: "m_wall_l", partId: "wall_common",   lx: -1.42 * ts, ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 },
    { uid: "m_wall_r", partId: "wall_common",   lx:  1.42 * ts, ly: 0, lz: -1 * ts, rotRad: Math.PI * 0.5 }
  );

  return {
    name: "Rustbucket Mk I",
    legsId: "legs_common",
    modules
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

// Compute dynamic footprint & collision radius from all placed floor panels
export function getWalkerFootprint(blueprint) {
  const ts = ODNR_CONFIG.deckTileSize;
  const half = ts * 0.5;
  const panels = [{ lx: 0, lz: 0 }]; // Central core under the 4 legs is always solid
  let maxX = half, maxZ = half, maxR = half * 1.42;

  for (const m of (blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec || spec.category !== "panel") continue;
    const p = getModulePos(m);
    panels.push({ lx: p.lx, lz: p.lz });
    maxX = Math.max(maxX, Math.abs(p.lx) + half);
    maxZ = Math.max(maxZ, Math.abs(p.lz) + half);
    maxR = Math.max(maxR, Math.hypot(p.lx, p.lz) + half);
  }

  return {
    panels,
    halfW: maxX,
    halfD: maxZ,
    collisionRadius: Math.max(9.5, Math.round((maxR + 3.2) * 10) / 10)
  };
}

// Check if a Walker-local point (lx, lz) stands on top of any placed deck panel
export function isPointOnDeckPanels(lx, lz, panels) {
  const half = ODNR_CONFIG.deckTileSize * 0.5 + 0.18;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    if (Math.abs(lx - p.lx) <= half && Math.abs(lz - p.lz) <= half) return true;
  }
  return false;
}

export function computeWalkerStats(blueprint, liveModuleHps = null) {
  const legs = PARTS[blueprint?.legsId] || PARTS.legs_common;
  const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  const footprint = getWalkerFootprint(blueprint);

  let weight = 0;
  let powerUse = 0;
  let powerOut = 0;
  let totalTorque = 0;
  let hasHelm = false;
  let hasEngine = false;
  let hasLadder = false;
  let panelCount = 0;
  let bestEngineRarity = "common";
  let bestEngineRank = 0;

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
    legs,
    footprint,
    panelCount,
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

// ==================== DETERMINISTIC DESERT TERRAIN & SOLID OBSTACLES ====================
export function getDesertHeight(x, z) {
  const raw =
    Math.sin(x * 0.011 + 0.7) * Math.cos(z * 0.010 - 0.4) * 9.5 +
    Math.sin((x + z) * 0.022 + 1.3) * 3.4 +
    Math.cos((x - z) * 0.016 - 0.9) * 2.2;
  const dCenter = Math.hypot(x, z);
  const flatBlend = Math.max(0, Math.min(1, (dCenter - 55) / 55));
  return Math.round(raw * flatBlend * 100) / 100;
}

// Shared exact list of solid rocks & scrap ruins used by BOTH Server (collision) & Client (3D render)!
export const DESERT_OBSTACLES = (() => {
  const list = [];
  for (let i = 0; i < 88; i++) {
    const ang = i * 2.3999632; // Golden angle spread
    const rad = 74 + ((i * 23.7) % 500);
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    // Keep spawn safe corridor around (0, 120) and extraction (0, 0) clear
    if (Math.hypot(x, z) < 62) continue;
    const isPillar = i % 4 === 0;
    const scale = 5.5 + (i % 5) * 2.8;
    const radius = isPillar ? scale * 0.58 : scale * 1.05;
    list.push({
      id: `obs_${i}`,
      kind: isPillar ? "scrap_tower" : "rock",
      x,
      z,
      y: getDesertHeight(x, z),
      scale,
      radius: Math.round(radius * 10) / 10,
      rotY: (i * 0.73) % (Math.PI * 2)
    });
  }
  return list;
})();
