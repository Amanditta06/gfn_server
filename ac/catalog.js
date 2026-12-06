// =========================================================================
// ac/catalog.js — ACROSS LANDS Shared World, RPG Items, Crafting & NPCs
// Single Seamless Map (North Snow • South Grasslands • Rocky Mountains)
// Stone Roads & Crossroads • Lakes, Rivers & Waterfalls • Instanced Interiors
// =========================================================================

export const AC_CONFIG = {
  arenaHalfSize: 850,          // 1700m x 1700m seamless open world
  dayDurationSec: 1440,        // 24 real minutes = 24 in-game hours (1 min = 1 hr)
  baseCarryWeight: 110,
  affinityRecruitMin: 45,      // Trust/Affinity needed to recruit NPC into party
  affinityRomanceMin: 85,      // Trust/Affinity needed to date / marry NPC
  maxPartySize: 3,
  coldThresholdNorthZ: -140,   // North of Z = -140 is permanent snowy tundra
  freezeTickSec: 3.0
};

// ==================== DETERMINISTIC TERRAIN, BIOMES, ROADS & RIVERS ====================
function hash2(ix, iz, seed = 17) {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, z, seed = 17) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, seed = 17) {
  return (
    noise2D(x, z, seed) * 0.56 +
    noise2D(x * 2.1 + 13.7, z * 2.1 - 9.2, seed + 19) * 0.30 +
    noise2D(x * 4.3 - 6.4, z * 4.3 + 11.8, seed + 43) * 0.14
  );
}

// Medieval Stone Road Network (Main North-South King's Road + East-West Crossroads)
export const ROAD_SEGMENTS = [
  // Main North-South King's Road (Frosthold North <-> Crossroads <-> Oakvale South)
  { x1: -40, z1: -660, x2: -10, z2: -260, width: 11 },
  { x1: -10, z1: -260, x2:   0, z2:    0, width: 12 }, // Central Crossroads
  { x1:   0, z1:    0, x2:  25, z2:  320, width: 12 },
  { x1:  25, z1:  320, x2:  15, z2:  640, width: 11 },
  // West-East Trade Road crossing at (0, 0)
  { x1: -620, z1: -45, x2: -280, z2: -15, width: 10 },
  { x1: -280, z1: -15, x2:    0, z2:   0, width: 11 },
  { x1:    0, z1:   0, x2:  290, z2:  20, width: 11 },
  { x1:  290, z1:  20, x2:  610, z2: -35, width: 10 },
  // Spur to Northern Iron Mine & Highland Cave
  { x1: -10, z1: -260, x2: -340, z2: -430, width: 9 },
  { x1:  25, z1:  320, x2:  370, z2:  430, width: 9 }
];

function distToSegment(px, pz, x1, z1, x2, z2) {
  const vx = x2 - x1, vz = z2 - z1;
  const wx = px - x1, wz = pz - z1;
  const lenSq = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const cx = x1 + vx * t;
  const cz = z1 + vz * t;
  return Math.hypot(px - cx, pz - cz);
}

export function getRoadDistance(x, z) {
  let minD = Infinity;
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const s = ROAD_SEGMENTS[i];
    const d = distToSegment(x, z, s.x1, s.z1, s.x2, s.z2) - s.width * 0.5;
    if (d < minD) minD = d;
  }
  return minD;
}

export function isPointOnRoad(x, z, extraPad = 0) {
  return getRoadDistance(x, z) <= extraPad;
}

// River & Mountain Waterfall Path (flows from Northern Mountain Lake down to Southern Valley Lake)
export function getRiverCenterX(z) {
  return 210 + Math.sin(z * 0.0085) * 85 + Math.cos(z * 0.0035) * 45;
}

export const WATER_FEATURES = {
  northLake: { x: 225, z: -470, r: 78, waterY: 16.5 },
  waterfall: { x: 215, z: -385, topY: 16.5, bottomY: 0.0, width: 22 },
  southLake: { x: 245, z:  475, r: 96, waterY: 0.0 }
};

export function sampleWorldTerrain(x, z) {
  // 1. Biome blend: North (z < -120) = Snow, Transition (-120..+40), South (z > 40) = Lush Grass
  const snowFactor = Math.max(0, Math.min(1, (-40 - z) / 220));

  // 2. Base rolling terrain
  let h = (fbm2D(x * 0.0045 + 3.1, z * 0.0045 - 2.4, 21) - 0.35) * 18.0;

  // 3. Rocky mountain ranges on outer flanks & northern ridge
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimMountain = Math.max(0, (edgeDist - 610) / 220);
  const nwMountain = Math.max(0, 1 - Math.hypot(x + 440, z + 470) / 260);
  const neMountain = Math.max(0, 1 - Math.hypot(x - 450, z + 450) / 250);
  const seMountain = Math.max(0, 1 - Math.hypot(x - 460, z - 440) / 240);
  const ridgeFactor = Math.min(1.4, rimMountain * 1.15 + nwMountain * 1.1 + neMountain * 1.05 + seMountain * 0.95);

  if (ridgeFactor > 0.02) {
    const crag = fbm2D(x * 0.016, z * 0.016, 77);
    h += Math.pow(ridgeFactor, 1.35) * (36 + crag * 34);
  }

  // 4. Northern plateau feeding the mountain lake & waterfall
  const dNorthLake = Math.hypot(x - WATER_FEATURES.northLake.x, z - WATER_FEATURES.northLake.z);
  if (dNorthLake < WATER_FEATURES.northLake.r + 45) {
    const blend = Math.max(0, Math.min(1, 1 - (dNorthLake - WATER_FEATURES.northLake.r) / 45));
    const basinY = dNorthLake < WATER_FEATURES.northLake.r ? 13.8 : 17.2;
    h = h * (1 - blend) + basinY * blend;
  }

  // 5. Flatten village plazas gently so houses sit cleanly
  const dFrosthold = Math.hypot(x + 35, z + 490);
  if (dFrosthold < 135) {
    const b = Math.max(0, Math.min(1, 1 - (dFrosthold - 95) / 40));
    h = h * (1 - b) + 6.0 * b;
  }
  const dOakvale = Math.hypot(x - 20, z - 490);
  if (dOakvale < 145) {
    const b = Math.max(0, Math.min(1, 1 - (dOakvale - 105) / 40));
    h = h * (1 - b) + 2.4 * b;
  }

  // 6. Carve River & Southern Lake channel
  const rx = getRiverCenterX(z);
  const distRiver = Math.abs(x - rx);
  let isWater = false;
  let waterY = 0.0;

  if (z >= -390 && z <= 560 && distRiver < 24) {
    const riverBlend = Math.max(0, Math.min(1, 1 - (distRiver - 11) / 13));
    const bedY = z < -355 ? 6.0 : -1.8;
    h = h * (1 - riverBlend) + bedY * riverBlend;
    if (distRiver < 13) {
      isWater = true;
      waterY = z < -365 ? 8.0 : 0.0;
    }
  }

  const dSouthLake = Math.hypot(x - WATER_FEATURES.southLake.x, z - WATER_FEATURES.southLake.z);
  if (dSouthLake < WATER_FEATURES.southLake.r + 22) {
    const b = Math.max(0, Math.min(1, 1 - (dSouthLake - WATER_FEATURES.southLake.r) / 22));
    h = h * (1 - b) + (-2.4) * b;
    if (dSouthLake < WATER_FEATURES.southLake.r) {
      isWater = true;
      waterY = 0.0;
    }
  }
  if (dNorthLake < WATER_FEATURES.northLake.r) {
    isWater = true;
    waterY = WATER_FEATURES.northLake.waterY;
  }

  // 7. Smooth stone road grading
  const roadDist = getRoadDistance(x, z);
  const onRoad = roadDist <= 0;
  if (roadDist < 8) {
    const rb = Math.max(0, Math.min(1, 1 - Math.max(0, roadDist) / 8));
    const smoothH = (fbm2D(x * 0.002 + 3.1, z * 0.002 - 2.4, 21) - 0.35) * 12.0;
    const baseRoadH = z < -360 ? 6.0 : z > 360 ? 2.4 : Math.max(1.2, smoothH);
    h = h * (1 - rb * 0.75) + baseRoadH * (rb * 0.75);
    if (onRoad && isWater) {
      // Stone bridge over river!
      h = waterY + 1.15;
      isWater = false;
    }
  }

  const isRock = ridgeFactor > 0.38 || h > 22;
  const biome = onRoad ? "road" : isWater ? "water" : isRock ? "rock" : snowFactor > 0.52 ? "snow" : "grass";

  return { y: h, biome, snowFactor, isWater, waterY, onRoad, isRock };
}

// ==================== RPG ITEMS (WEIGHT, DAMAGE, ARMOR, COLD RESISTANCE) ====================
export const ITEMS = {
  // --- WEAPONS & GATHERING TOOLS (slot: "weapon") ---
  rusty_dagger: {
    id: "rusty_dagger", category: "weapon", slot: "weapon",
    name: "Rusty Iron Dagger", weight: 2.0, damage: 14, range: 3.2, cooldown: 0.45,
    armor: 0, coldRes: 0, value: 18, color: "#94a3b8",
    desc: "Light worn blade. Fast strikes, minimal reach."
  },
  woodcutters_axe: {
    id: "woodcutters_axe", category: "weapon", slot: "weapon", tool: "chop",
    name: "Woodcutter's Axe", weight: 4.5, damage: 22, range: 3.8, cooldown: 0.75,
    armor: 0, coldRes: 0, value: 35, color: "#d97706",
    desc: "Fells pine and oak trees for timber logs and doubles as a sturdy hatchet."
  },
  iron_pickaxe: {
    id: "iron_pickaxe", category: "weapon", slot: "weapon", tool: "mine",
    name: "Iron Miner's Pickaxe", weight: 5.5, damage: 20, range: 3.8, cooldown: 0.80,
    armor: 0, coldRes: 0, value: 40, color: "#38bdf8",
    desc: "Breaks stone boulders and iron/silver ore veins inside mines and cliffs."
  },
  iron_sword: {
    id: "iron_sword", category: "weapon", slot: "weapon",
    name: "Forged Iron Broadsword", weight: 6.0, damage: 34, range: 4.4, cooldown: 0.65,
    armor: 0, coldRes: 0, value: 85, color: "#cbd5e1",
    desc: "Balanced Nordic-style broadsword forged from smelted iron ingots."
  },
  steel_greatsword: {
    id: "steel_greatsword", category: "weapon", slot: "weapon",
    name: "Frost-Steel Claymore", weight: 11.5, damage: 56, range: 5.4, cooldown: 0.95,
    armor: 0, coldRes: 2, value: 210, color: "#38bdf8",
    desc: "Heavy two-handed greatsword with sweeping cleave damage."
  },
  hunters_bow: {
    id: "hunters_bow", category: "weapon", slot: "weapon", ranged: true,
    name: "Ashwood Hunter's Bow", weight: 3.5, damage: 30, range: 36.0, cooldown: 0.85,
    armor: 0, coldRes: 0, value: 75, color: "#eab308",
    desc: "Silent longbow favored by Northern hunters to take down deer, wolves, and bandits."
  },

  // --- BODY CLOTHING & ARMOR (slot: "body") ---
  tattered_rags: {
    id: "tattered_rags", category: "armor", slot: "body",
    name: "Tattered Prisoner Tunic", weight: 1.5, damage: 0,
    armor: 2, coldRes: 4, value: 5, color: "#78716c",
    desc: "Thin worn cloth offering almost no protection from blades or freezing winds."
  },
  wool_tunic: {
    id: "wool_tunic", category: "armor", slot: "body",
    name: "Woven Wool Villager Coat", weight: 3.5, damage: 0,
    armor: 8, coldRes: 24, value: 45, color: "#3b82f6",
    desc: "Warm everyday tunic stitched by village tailors."
  },
  leather_scout_armor: {
    id: "leather_scout_armor", category: "armor", slot: "body",
    name: "Cured Leather Cuirass", weight: 7.0, damage: 0,
    armor: 22, coldRes: 22, value: 115, color: "#b45309",
    desc: "Supple boiled leather offering solid protection without weighing you down."
  },
  wolf_pelt_parka: {
    id: "wolf_pelt_parka", category: "armor", slot: "body",
    name: "Northern Wolf-Pelt Parka", weight: 8.5, damage: 0,
    armor: 24, coldRes: 52, value: 165, color: "#e2e8f0",
    desc: "Thick fur-lined hunter coat built to withstand Frosthold blizzards."
  },
  iron_plate_armor: {
    id: "iron_plate_armor", category: "armor", slot: "body",
    name: "Heavy Iron Plate Armor", weight: 19.0, damage: 0,
    armor: 46, coldRes: 14, value: 260, color: "#94a3b8",
    desc: "Master-forged iron breastplate providing superior melee & arrow resistance."
  },

  // --- HEADGEAR (slot: "head") ---
  fur_hood: {
    id: "fur_hood", category: "armor", slot: "head",
    name: "Warm Fur-Lined Hood", weight: 1.5, damage: 0,
    armor: 6, coldRes: 22, value: 42, color: "#d6d3d1",
    desc: "Keeps head and ears warm during freezing nights."
  },
  iron_helm: {
    id: "iron_helm", category: "armor", slot: "head",
    name: "Horned Nordic Iron Helm", weight: 4.5, damage: 0,
    armor: 16, coldRes: 8, value: 95, color: "#cbd5e1",
    desc: "Heavy iron helmet deflecting blows in close combat."
  },

  // --- BOOTS / LEGS (slot: "legs") ---
  fur_boots: {
    id: "fur_boots", category: "armor", slot: "legs",
    name: "Insulated Fur Boots", weight: 2.0, damage: 0,
    armor: 6, coldRes: 24, value: 40, color: "#a8a29e",
    desc: "Prevents frostbite when trekking through deep northern snow."
  },
  iron_greaves: {
    id: "iron_greaves", category: "armor", slot: "legs",
    name: "Steel-Shod Greaves", weight: 5.5, damage: 0,
    armor: 16, coldRes: 10, value: 90, color: "#94a3b8",
    desc: "Armored shin guards and heavy marching boots."
  },

  // --- RESOURCES, FOOD & POTIONS ---
  wood_log: {
    id: "wood_log", category: "resource", name: "Timber Log",
    weight: 3.0, value: 8, color: "#92400e",
    desc: "Chopped timber used for carpentry, campfires, cabins, and houses."
  },
  stone_block: {
    id: "stone_block", category: "resource", name: "Cut Stone Block",
    weight: 4.5, value: 10, color: "#64748b",
    desc: "Quarried stone blocks for foundations, walls, and manors."
  },
  iron_ore: {
    id: "iron_ore", category: "resource", name: "Raw Iron Ore",
    weight: 4.0, value: 14, color: "#475569",
    desc: "Unrefined iron ore mined from caves and mountain veins."
  },
  silver_ore: {
    id: "silver_ore", category: "resource", name: "Silver Vein Ore",
    weight: 3.5, value: 32, color: "#e2e8f0",
    desc: "Precious silver ore sought after by jewelers and nobles."
  },
  iron_ingot: {
    id: "iron_ingot", category: "resource", name: "Smelted Iron Ingot",
    weight: 3.0, value: 26, color: "#cbd5e1",
    desc: "Refined metal bar used to forge weapons, armor, and tools."
  },
  animal_pelt: {
    id: "animal_pelt", category: "resource", name: "Thick Animal Pelt",
    weight: 2.0, value: 18, color: "#d6d3d1",
    desc: "Warm fur hide harvested from wolves, deer, or bought from hunters."
  },
  wool_cloth: {
    id: "wool_cloth", category: "resource", name: "Bolt of Wool Cloth",
    weight: 1.5, value: 15, color: "#60a5fa",
    desc: "Spun fabric used at the tailor loom to sew warm garments."
  },
  wheat_bundle: {
    id: "wheat_bundle", category: "food", name: "Golden Wheat Sheaf",
    weight: 1.0, heal: 8, warmth: 2, value: 7, color: "#facc15",
    desc: "Harvested farm wheat. Can be eaten or sold to villagers."
  },
  milk_jug: {
    id: "milk_jug", category: "food", name: "Fresh Jug of Milk",
    weight: 1.2, heal: 16, warmth: 4, value: 12, color: "#f8fafc",
    desc: "Fresh cow milk restoring stamina and health."
  },
  fresh_egg: {
    id: "fresh_egg", category: "food", name: "Farm Chicken Egg",
    weight: 0.4, heal: 10, warmth: 2, value: 8, color: "#fef08a",
    desc: "Fresh egg gathered from village chicken coops."
  },
  raw_meat: {
    id: "raw_meat", category: "food", name: "Raw Venison Cut",
    weight: 1.5, heal: 8, warmth: 0, value: 11, color: "#f43f5e",
    desc: "Raw game meat. Cook over a campfire for hearty warmth and healing."
  },
  cooked_steak: {
    id: "cooked_steak", category: "food", name: "Roasted Herb Venison",
    weight: 1.2, heal: 38, warmth: 28, value: 24, color: "#fb923c",
    desc: "Hot roasted meat that restores 38 HP and warms you up (+28 Warmth)."
  },
  health_potion: {
    id: "health_potion", category: "food", name: "Crimson Healing Draught",
    weight: 0.8, heal: 65, warmth: 10, value: 45, color: "#ef4444",
    desc: "Alchemical elixir instantly restoring 65 HP."
  },

  // --- CAMPING, FURNITURE & PLAYER HOUSE CONSTRUCTION KITS ---
  campfire_kit: {
    id: "campfire_kit", category: "build", placeKind: "campfire",
    name: "Field Campfire Bundle", weight: 5.0, value: 20, color: "#f97316",
    desc: "Place anywhere off-road to create a warm hearth and cook food."
  },
  camping_tent: {
    id: "camping_tent", category: "build", placeKind: "tent",
    name: "Fur Traveler's Tent", weight: 9.0, value: 65, color: "#eab308",
    desc: "Portable shelter protecting you from snowstorms and night frost."
  },
  wooden_chest: {
    id: "wooden_chest", category: "build", placeKind: "chest",
    name: "Oak Storage Chest", weight: 10.0, value: 55, color: "#b45309",
    desc: "Sturdy chest for storing extra gear, ores, and furs."
  },
  oak_bed: {
    id: "oak_bed", category: "build", placeKind: "bed",
    name: "Carved Oak Bed", weight: 14.0, value: 75, color: "#38bdf8",
    desc: "Comfortable bed to rest and recover warmth and vitality."
  },
  wooden_cabin_kit: {
    id: "wooden_cabin_kit", category: "build", placeKind: "cabin",
    name: "Timber Chalet Kit (Exterior)", weight: 28.0, value: 180, color: "#d97706",
    desc: "Builds a cozy wooden chalet on grass, rock, or snow (never on roads) for your bed & chests."
  },
  stone_manor_kit: {
    id: "stone_manor_kit", category: "build", placeKind: "player_house_2f",
    name: "2-Story Stone & Timber House Deed", weight: 42.0, value: 520, color: "#4ade80",
    desc: "Builds a full 2-story enterable home with its own matching 2-floor interior instance!"
  }
};

// ==================== CRAFTING RECIPES BY STATION ====================
export const RECIPES = [
  // Campfire / Hand
  { id: "r_campfire", station: "hand", outId: "campfire_kit", count: 1, req: { wood_log: 2 } },
  { id: "r_steak", station: "campfire", outId: "cooked_steak", count: 1, req: { raw_meat: 1 } },
  // Forge / Anvil
  { id: "r_ingot", station: "forge", outId: "iron_ingot", count: 1, req: { iron_ore: 2 } },
  { id: "r_axe", station: "forge", outId: "woodcutters_axe", count: 1, req: { wood_log: 1, iron_ingot: 1 } },
  { id: "r_pick", station: "forge", outId: "iron_pickaxe", count: 1, req: { wood_log: 1, iron_ingot: 2 } },
  { id: "r_sword", station: "forge", outId: "iron_sword", count: 1, req: { iron_ingot: 2, animal_pelt: 1 } },
  { id: "r_greatsword", station: "forge", outId: "steel_greatsword", count: 1, req: { iron_ingot: 4, silver_ore: 1 } },
  { id: "r_plate", station: "forge", outId: "iron_plate_armor", count: 1, req: { iron_ingot: 5, animal_pelt: 2 } },
  { id: "r_helm", station: "forge", outId: "iron_helm", count: 1, req: { iron_ingot: 2 } },
  { id: "r_greaves", station: "forge", outId: "iron_greaves", count: 1, req: { iron_ingot: 2 } },
  // Tailor Loom
  { id: "r_wool_tunic", station: "tailor", outId: "wool_tunic", count: 1, req: { wool_cloth: 2 } },
  { id: "r_leather", station: "tailor", outId: "leather_scout_armor", count: 1, req: { animal_pelt: 3 } },
  { id: "r_parka", station: "tailor", outId: "wolf_pelt_parka", count: 1, req: { animal_pelt: 4, wool_cloth: 1 } },
  { id: "r_hood", station: "tailor", outId: "fur_hood", count: 1, req: { animal_pelt: 2 } },
  { id: "r_boots", station: "tailor", outId: "fur_boots", count: 1, req: { animal_pelt: 2 } },
  { id: "r_tent", station: "tailor", outId: "camping_tent", count: 1, req: { animal_pelt: 3, wood_log: 2 } },
  // Carpentry Workbench
  { id: "r_bow", station: "carpentry", outId: "hunters_bow", count: 1, req: { wood_log: 2, wool_cloth: 1 } },
  { id: "r_chest", station: "carpentry", outId: "wooden_chest", count: 1, req: { wood_log: 3 } },
  { id: "r_bed", station: "carpentry", outId: "oak_bed", count: 1, req: { wood_log: 4, wool_cloth: 2 } },
  { id: "r_cabin", station: "carpentry", outId: "wooden_cabin_kit", count: 1, req: { wood_log: 10, stone_block: 4 } },
  { id: "r_manor", station: "carpentry", outId: "stone_manor_kit", count: 1, req: { wood_log: 18, stone_block: 14, iron_ingot: 4 } }
];

// ==================== VILLAGES, HOUSES (1 & 2 FLOORS), CAVES & MINES ====================
// Each building has a matching instanced interior layout (floors, partitions, furniture, loot chests)!
export const WORLD_LOCATIONS = [
  // --- NORTHERN SNOW VILLAGE: FROSTHOLD ---
  {
    id: "house_fh_smith",
    name: "Frosthold Forge & Hearth",
    village: "Frosthold (North)",
    kind: "house",
    floors: 1,
    x: -78, z: -475, rotY: 0.4,
    w: 14, d: 12,
    ownership: "npc",
    ownerFamily: "Torvald & Astrid",
    interior: {
      theme: "nordic_timber",
      floors: 1,
      w: 18, d: 15,
      rooms: ["Main Hall", "Smithy Quarters"],
      stations: ["forge", "campfire"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -6.2 },
        { kind: "bed", x: -6.2, y: 0, z: -4.2 },
        { kind: "bed", x: -6.2, y: 0, z:  2.2 },
        { kind: "table", x: 2.5, y: 0, z: 0 },
        { kind: "anvil", x: 6.2, y: 0, z: -3.5 }
      ],
      chestLoot: { iron_ingot: 3, wood_log: 4, cooked_steak: 2 }
    }
  },
  {
    id: "house_fh_hunter",
    name: "Snowpelt Hunter's Lodge",
    village: "Frosthold (North)",
    kind: "house",
    floors: 2,
    x: 12, z: -515, rotY: -0.2,
    w: 15, d: 13,
    ownership: "npc",
    ownerFamily: "Soren & Freya",
    interior: {
      theme: "nordic_timber",
      floors: 2,
      w: 19, d: 16,
      rooms: ["Ground Tannery & Hearth", "Upstairs Loft Bedroom"],
      stations: ["tailor", "campfire"],
      furniture: [
        { kind: "hearth", x: -5.5, y: 0, z: -6.5 },
        { kind: "loom", x: 5.8, y: 0, z: -4.0 },
        { kind: "table", x: 0, y: 0, z: 1.5 },
        { kind: "stairs", x: 6.5, y: 0, z: 3.5 },
        { kind: "bed", x: -5.5, y: 4.2, z: -4.5 },
        { kind: "bed", x:  5.5, y: 4.2, z: -4.5 }
      ],
      chestLoot: { animal_pelt: 4, wolf_pelt_parka: 1, cooked_steak: 2 }
    }
  },
  {
    id: "house_fh_rent",
    name: "Frosthold Timber Cottage (For Sale / Rent)",
    village: "Frosthold (North)",
    kind: "house",
    floors: 1,
    x: -22, z: -435, rotY: 1.4,
    w: 12, d: 10,
    ownership: "market",
    buyPrice: 380,
    rentPrice: 65,
    interior: {
      theme: "nordic_timber",
      floors: 1,
      w: 16, d: 13,
      rooms: ["Cozy Living Quarters"],
      stations: ["campfire"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -5.2 },
        { kind: "bed", x: -5.2, y: 0, z: -2.5 },
        { kind: "table", x: 4.0, y: 0, z: 1.5 }
      ],
      chestLoot: { wood_log: 3, fur_hood: 1 }
    }
  },

  // --- SOUTHERN MEADOW VILLAGE: OAKVALE ---
  {
    id: "house_ov_farm",
    name: "Oakvale Farmhouse",
    village: "Oakvale (South)",
    kind: "house",
    floors: 2,
    x: -36, z: 470, rotY: 0.5,
    w: 16, d: 13,
    ownership: "npc",
    ownerFamily: "Rowan, Clara & Pip",
    interior: {
      theme: "meadow_oak",
      floors: 2,
      w: 20, d: 16,
      rooms: ["Farm Kitchen & Parlour", "Second Floor Family Bedrooms"],
      stations: ["campfire", "tailor"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -6.8 },
        { kind: "table", x: -4.2, y: 0, z: 0 },
        { kind: "loom", x: 5.5, y: 0, z: -3.5 },
        { kind: "stairs", x: 7.0, y: 0, z: 3.5 },
        { kind: "bed", x: -6.0, y: 4.2, z: -4.5 },
        { kind: "bed", x:  0.0, y: 4.2, z: -4.5 },
        { kind: "bed", x:  5.8, y: 4.2, z: -4.5 }
      ],
      chestLoot: { wheat_bundle: 5, milk_jug: 2, fresh_egg: 4, wool_cloth: 2 }
    }
  },
  {
    id: "house_ov_carp",
    name: "Oakvale Guildhall & Carpentry",
    village: "Oakvale (South)",
    kind: "house",
    floors: 1,
    x: 68, z: 495, rotY: -0.6,
    w: 15, d: 12,
    ownership: "npc",
    ownerFamily: "Garrick & Elena",
    interior: {
      theme: "meadow_oak",
      floors: 1,
      w: 18, d: 15,
      rooms: ["Workshop & Living Hall"],
      stations: ["carpentry", "forge"],
      furniture: [
        { kind: "hearth", x: -5.8, y: 0, z: -6.0 },
        { kind: "workbench", x: 5.5, y: 0, z: -3.0 },
        { kind: "anvil", x: 5.5, y: 0, z: 3.0 },
        { kind: "bed", x: -5.8, y: 0, z: 3.2 }
      ],
      chestLoot: { wood_log: 6, stone_block: 4, woodcutters_axe: 1 }
    }
  },
  {
    id: "house_ov_rent",
    name: "Meadowview 2-Story Townhouse (For Sale / Rent)",
    village: "Oakvale (South)",
    kind: "house",
    floors: 2,
    x: 55, z: 430, rotY: 2.6,
    w: 14, d: 12,
    ownership: "market",
    buyPrice: 460,
    rentPrice: 80,
    interior: {
      theme: "meadow_oak",
      floors: 2,
      w: 18, d: 15,
      rooms: ["Downstairs Salon", "Upper Master Suite"],
      stations: ["campfire", "carpentry"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -6.2 },
        { kind: "table", x: -4.5, y: 0, z: 1.2 },
        { kind: "stairs", x: 6.2, y: 0, z: 3.0 },
        { kind: "bed", x: -5.0, y: 4.2, z: -4.0 }
      ],
      chestLoot: { wool_tunic: 1, health_potion: 1 }
    }
  },

  // --- ABANDONED RUINED HOUSE NEAR CROSSROADS ---
  {
    id: "house_abandoned_1",
    name: "Abandoned Crossroads Manor",
    village: "Central Crossroads",
    kind: "abandoned",
    floors: 2,
    x: -92, z: 48, rotY: 0.8,
    w: 15, d: 13,
    ownership: "abandoned",
    interior: {
      theme: "abandoned_stone",
      floors: 2,
      w: 19, d: 16,
      rooms: ["Dusty Ground Hall", "Collapsed Rafters Loft"],
      stations: ["campfire"],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: -6.5 },
        { kind: "table", x: -4.5, y: 0, z: 2.0 },
        { kind: "stairs", x: 6.5, y: 0, z: 3.5 },
        { kind: "bed", x: -5.5, y: 4.2, z: -4.5 }
      ],
      chestLoot: { rusty_dagger: 1, fur_boots: 1, health_potion: 1, iron_ore: 2 }
    }
  },

  // --- INSTANCED ORE MINE & TREASURE CAVE ---
  {
    id: "mine_iron_north",
    name: "Deepvein Iron & Silver Mine",
    village: "Northern Peaks",
    kind: "mine",
    floors: 1,
    x: -355, z: -435, rotY: 0.7,
    w: 12, d: 10,
    ownership: "public",
    interior: {
      theme: "cavern_mine",
      floors: 1,
      w: 28, d: 28,
      rooms: ["Main Shaft", "Silver Cavern"],
      stations: ["forge"],
      oreNodes: [
        { id: "m_ore_1", kind: "iron", x: -8, z: -6 },
        { id: "m_ore_2", kind: "iron", x:  7, z: -8 },
        { id: "m_ore_3", kind: "iron", x: -9, z:  6 },
        { id: "m_ore_4", kind: "silver", x: 9, z: 7 },
        { id: "m_ore_5", kind: "stone", x: 0, z: -10 }
      ],
      furniture: [
        { kind: "anvil", x: -3, y: 0, z: 9 }
      ],
      chestLoot: { iron_pickaxe: 1, iron_ore: 3, silver_ore: 1 }
    }
  },
  {
    id: "cave_waterfall",
    name: "Whispering Waterfall Cavern",
    village: "Highland Falls",
    kind: "cave",
    floors: 1,
    x: 255, z: -375, rotY: -0.9,
    w: 11, d: 9,
    ownership: "public",
    interior: {
      theme: "cavern_crystal",
      floors: 1,
      w: 26, d: 26,
      rooms: ["Echo Grotto", "Smuggler's Cache"],
      stations: ["campfire"],
      oreNodes: [
        { id: "c_ore_1", kind: "silver", x: -7, z: -7 },
        { id: "c_ore_2", kind: "iron", x: 8, z: -4 }
      ],
      furniture: [
        { kind: "hearth", x: 0, y: 0, z: 6 }
      ],
      chestLoot: { iron_sword: 1, wolf_pelt_parka: 1, health_potion: 2, silver_ore: 2 }
    }
  }
];

// ==================== LIVING VILLAGERS & PROFESSIONS ====================
export const NPC_BLUEPRINTS = [
  {
    id: "npc_torvald",
    name: "Torvald Ironhand",
    profession: "blacksmith",
    profLabel: "Master Blacksmith",
    homeId: "house_fh_smith",
    workX: -66, workZ: -464,
    skin: "#e0ac69", hair: "#475569",
    defaultOutfit: { weapon: "iron_sword", body: "iron_plate_armor", head: "iron_helm", legs: "iron_greaves" },
    shopStock: ["iron_sword", "steel_greatsword", "iron_plate_armor", "iron_helm", "iron_greaves", "iron_pickaxe", "woodcutters_axe", "iron_ingot"],
    questItem: "iron_ore", questCount: 3, questText: "Bring me 3 Raw Iron Ore from Deepvein Mine to stoke the Frosthold forge."
  },
  {
    id: "npc_astrid",
    name: "Astrid Hearthweaver",
    profession: "tailor",
    profLabel: "Northern Tailor",
    homeId: "house_fh_smith",
    workX: -54, workZ: -482,
    skin: "#f1c27d", hair: "#facc15",
    defaultOutfit: { weapon: "rusty_dagger", body: "wolf_pelt_parka", head: "fur_hood", legs: "fur_boots" },
    shopStock: ["wolf_pelt_parka", "fur_hood", "fur_boots", "wool_tunic", "camping_tent", "wool_cloth"],
    questItem: "animal_pelt", questCount: 2, questText: "I need 2 Thick Animal Pelts to stitch warm winter cloaks."
  },
  {
    id: "npc_soren",
    name: "Soren Frostbow",
    profession: "hunter",
    profLabel: "Wilderness Hunter",
    homeId: "house_fh_hunter",
    workX: 48, workZ: -440,
    skin: "#d2996c", hair: "#3f2e21",
    defaultOutfit: { weapon: "hunters_bow", body: "wolf_pelt_parka", head: "fur_hood", legs: "fur_boots" },
    shopStock: ["hunters_bow", "raw_meat", "cooked_steak", "animal_pelt", "leather_scout_armor"],
    questItem: "wood_log", questCount: 3, questText: "Gather 3 Timber Logs so I can fletch new ashwood arrows."
  },
  {
    id: "npc_freya",
    name: "Freya Timberfall",
    profession: "lumberjack",
    profLabel: "Lumberjack & Forester",
    homeId: "house_fh_hunter",
    workX: -115, workZ: -380,
    skin: "#f1c27d", hair: "#b45309",
    defaultOutfit: { weapon: "woodcutters_axe", body: "leather_scout_armor", head: "fur_hood", legs: "fur_boots" },
    shopStock: ["wood_log", "woodcutters_axe", "campfire_kit"],
    questItem: "cooked_steak", questCount: 2, questText: "Chopping pines in the snow works up a fierce hunger — bring 2 Roasted Venison!"
  },
  {
    id: "npc_rowan",
    name: "Rowan Greenhill",
    profession: "farmer",
    profLabel: "Grain Farmer",
    homeId: "house_ov_farm",
    workX: -68, workZ: 515,
    skin: "#e0ac69", hair: "#78350f",
    defaultOutfit: { weapon: "woodcutters_axe", body: "wool_tunic", head: null, legs: "fur_boots" },
    shopStock: ["wheat_bundle", "cooked_steak", "health_potion"],
    questItem: "wood_log", questCount: 2, questText: "Help repair my field fences with 2 Timber Logs."
  },
  {
    id: "npc_clara",
    name: "Clara Meadowbrook",
    profession: "rancher",
    profLabel: "Livestock Rancher",
    homeId: "house_ov_farm",
    workX: -18, workZ: 535,
    skin: "#f1c27d", hair: "#92400e",
    defaultOutfit: { weapon: "rusty_dagger", body: "wool_tunic", head: null, legs: "fur_boots" },
    shopStock: ["milk_jug", "fresh_egg", "wool_cloth", "cooked_steak"],
    questItem: "wheat_bundle", questCount: 3, questText: "My cows and hens need 3 Golden Wheat Sheaves for feed!"
  },
  {
    id: "npc_garrick",
    name: "Garrick Oakwright",
    profession: "carpenter",
    profLabel: "Master Carpenter",
    homeId: "house_ov_carp",
    workX: 84, workZ: 512,
    skin: "#c68642", hair: "#334155",
    defaultOutfit: { weapon: "woodcutters_axe", body: "leather_scout_armor", head: null, legs: "iron_greaves" },
    shopStock: ["wooden_chest", "oak_bed", "wooden_cabin_kit", "stone_manor_kit", "hunters_bow"],
    questItem: "wood_log", questCount: 4, questText: "Bring 4 Timber Logs and I'll have plenty of planks for new cottages."
  },
  {
    id: "npc_elena",
    name: "Elena Stonecutter",
    profession: "stonemason",
    profLabel: "Stonemason",
    homeId: "house_ov_carp",
    workX: 112, workZ: 472,
    skin: "#e0ac69", hair: "#1e293b",
    defaultOutfit: { weapon: "iron_pickaxe", body: "leather_scout_armor", head: null, legs: "iron_greaves" },
    shopStock: ["stone_block", "iron_pickaxe", "stone_manor_kit"],
    questItem: "stone_block", questCount: 3, questText: "Quarry 3 Cut Stone Blocks for the Oakvale road repairs."
  }
];

export function computePlayerLoadoutStats(equip = {}, inventory = {}) {
  let weight = 0;
  for (const [itemId, qty] of Object.entries(inventory || {})) {
    const def = ITEMS[itemId];
    if (def && qty > 0) weight += (def.weight || 0) * qty;
  }

  let armor = 0;
  let coldRes = 0;
  let damage = 8; // Unarmed punch
  let range = 2.8;
  let cooldown = 0.55;
  let weaponDef = null;

  for (const slot of ["weapon", "body", "head", "legs"]) {
    const id = equip?.[slot];
    const def = id ? ITEMS[id] : null;
    if (!def) continue;
    weight += def.weight || 0;
    armor += def.armor || 0;
    coldRes += def.coldRes || 0;
    if (slot === "weapon") {
      weaponDef = def;
      damage = def.damage || 10;
      range = def.range || 3.2;
      cooldown = def.cooldown || 0.6;
    }
  }

  return {
    weight: Math.round(weight * 10) / 10,
    maxWeight: AC_CONFIG.baseCarryWeight,
    overencumbered: weight > AC_CONFIG.baseCarryWeight,
    armor,
    coldRes,
    damage,
    range,
    cooldown,
    weaponDef
  };
}
