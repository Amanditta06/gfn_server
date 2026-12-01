// =========================================================================
// fskies/universeGen.js — Frontierless Skies Shared Universe & Catalogs
// Pure ES Module (imported directly by both Node.js server & Browser client)
// =========================================================================

export const FSKIES_CONFIG = {
  planetHalfSize: 240,       // Playable surface area: -240..+240 (480x480 units)
  terrainCellSize: 4,        // Heightfield resolution (120x120 grid, smooth & deformable)
  maxTerrainDelta: 18,       // Max dig depth / mound height per vertex
  seasonDurationDays: 30,    // Monthly universe wipe (preserves paidLedger items)
  maxBattery: 100,
  maxHealth: 100,
  maxShield: 100,
  startGalaxy: 1
};

// ==================== PERIODIC TABLE ELEMENTS ====================
export const ELEMENTS = {
  H: {
    symbol: "H", name: "Hydrogen", atomic: 1, color: "#38bdf8",
    source: "Blue Crystal Clusters & Ice",
    use: "Thruster fuel, pulse propellant & warp ignition."
  },
  C: {
    symbol: "C", name: "Carbon", atomic: 6, color: "#4ade80",
    source: "Planetary Flora & Organic Trees",
    use: "Multi-tool battery recharge (+30%) & bio-crafting."
  },
  O: {
    symbol: "O", name: "Oxygen", atomic: 8, color: "#f87171",
    source: "Gas Flora & Atmospheric Vents",
    use: "Suit life-support & thermal storm shield recharge."
  },
  Li: {
    symbol: "Li", name: "Lithium", atomic: 3, color: "#e879f9",
    source: "Violet Crystal Spires (Rare)",
    use: "High-density Multi-tool battery (+100%) & pulse cells."
  },
  Si: {
    symbol: "Si", name: "Silicate", atomic: 14, color: "#eab308",
    source: "Terrain Excavation (Digging)",
    use: "Glass canopies, concrete blocks & raising terrain mounds."
  },
  Fe: {
    symbol: "Fe", name: "Iron (Ferrite)", atomic: 26, color: "#94a3b8",
    source: "Surface Rocks & Boulders",
    use: "Ship hull repairs, metal frames & structural blocks."
  },
  Cu: {
    symbol: "Cu", name: "Copper", atomic: 29, color: "#f97316",
    source: "Metallic Ore Boulders",
    use: "Ship wiring, pulse coils & hyperdrive electronics."
  },
  Ti: {
    symbol: "Ti", name: "Titanium", atomic: 22, color: "#cbd5e1",
    source: "Dense Deep-Core Rocks (Rare)",
    use: "Reinforced armor plating, hyperdrive casing & heavy blocks."
  },
  U: {
    symbol: "U", name: "Uranium", atomic: 92, color: "#a3e635",
    source: "Glowing Isotope Nodes (Rare)",
    use: "Warp fuel cells, hyperdrive core & reactor upgrades."
  }
};

export const ELEMENT_ORDER = ["H", "C", "O", "Li", "Si", "Fe", "Cu", "Ti", "U"];

// ==================== 6 PROCEDURAL PLANET BIOMES ====================
export const BIOMES = {
  lush: {
    id: "lush", name: "Verdant Paradise",
    skyDay: "#67b7f7", skyNight: "#0a1628", fogDay: "#88c9f9",
    groundA: "#3c7a47", groundB: "#4e9453", rockCol: "#64748b",
    floraColors: ["#22c55e", "#16a34a", "#10b981", "#eab308", "#f472b6"],
    hazard: "Mild Rain Squalls", stormDrain: 2.0, stormColor: "#64748b",
    hillAmp: 12, hillFreq: 0.016,
    commonOre: "Fe", rareOre: "Cu", crystalElem: "H"
  },
  volcanic: {
    id: "volcanic", name: "Scorched Basalt",
    skyDay: "#c25934", skyNight: "#1a0b08", fogDay: "#a64526",
    groundA: "#3b2c2a", groundB: "#573228", rockCol: "#292524",
    floraColors: ["#ea580c", "#dc2626", "#f59e0b", "#78350f"],
    hazard: "Superheated Ash Storm", stormDrain: 6.5, stormColor: "#ea580c",
    hillAmp: 20, hillFreq: 0.022,
    commonOre: "Fe", rareOre: "Ti", crystalElem: "Li"
  },
  frozen: {
    id: "frozen", name: "Cryo Tundra",
    skyDay: "#9fd4f5", skyNight: "#081424", fogDay: "#bfe3fa",
    groundA: "#cbd5e1", groundB: "#94b4cc", rockCol: "#475569",
    floraColors: ["#0ea5e9", "#38bdf8", "#0f766e", "#e2e8f0"],
    hazard: "Sub-Zero Blizzard", stormDrain: 5.0, stormColor: "#e0f2fe",
    hillAmp: 15, hillFreq: 0.018,
    commonOre: "Fe", rareOre: "Cu", crystalElem: "H"
  },
  toxic: {
    id: "toxic", name: "Sulfur Mire",
    skyDay: "#7d9c4b", skyNight: "#111a0b", fogDay: "#8ca858",
    groundA: "#4d5932", groundB: "#6b7338", rockCol: "#3f4733",
    floraColors: ["#84cc16", "#a3e635", "#65a30d", "#c084fc"],
    hazard: "Corrosive Acid Rain", stormDrain: 5.5, stormColor: "#a3e635",
    hillAmp: 11, hillFreq: 0.020,
    commonOre: "Cu", rareOre: "U", crystalElem: "Li"
  },
  irradiated: {
    id: "irradiated", name: "Gamma Wastes",
    skyDay: "#b59b4c", skyNight: "#1a1608", fogDay: "#cbb365",
    groundA: "#7c653a", groundB: "#947a46", rockCol: "#574a35",
    floraColors: ["#eab308", "#a3e635", "#f97316", "#fde047"],
    hazard: "Ionizing Radiation Surge", stormDrain: 6.0, stormColor: "#facc15",
    hillAmp: 16, hillFreq: 0.017,
    commonOre: "Fe", rareOre: "U", crystalElem: "U"
  },
  airless: {
    id: "airless", name: "Barren Crater Moon",
    skyDay: "#090d16", skyNight: "#04060a", fogDay: "#0d1321",
    groundA: "#525866", groundB: "#3e4452", rockCol: "#333945",
    floraColors: ["#64748b", "#94a3b8"],
    hazard: "Micrometeorite Squall", stormDrain: 4.0, stormColor: "#94a3b8",
    hillAmp: 18, hillFreq: 0.025,
    commonOre: "Ti", rareOre: "Li", crystalElem: "H"
  }
};

export const BIOME_KEYS = Object.keys(BIOMES);

// ==================== 3 FACTIONS + PIRATES ====================
export const FACTIONS = {
  aegis: {
    id: "aegis", name: "Aegis Directorate", focus: "Technology",
    color: "#38bdf8", hostile: false,
    desc: "Advanced engineering collective specializing in hyperdrives, shields & multi-tool optics."
  },
  horizon: {
    id: "horizon", name: "Horizon Cartographers", focus: "Exploration",
    color: "#a855f7", hostile: false,
    desc: "Deep-space surveyors mapping star corridors, alien biology & intergalactic jumps."
  },
  deepcore: {
    id: "deepcore", name: "DeepCore Syndicate", focus: "Mining",
    color: "#f59e0b", hostile: false,
    desc: "Industrial mineral guild trading periodic elements, heavy alloys & ore extractors."
  },
  pirates: {
    id: "pirates", name: "Void Corsairs", focus: "Outlaw Pirates",
    color: "#ef4444", hostile: true,
    desc: "Aggressive raiders hostile to outsiders. Rarely drop a Station Command Keycard to seize their star system."
  }
};

// ==================== CRASHED SHIP REPAIR & UPGRADE CATALOG ====================
export const SHIP_REPAIRS = [
  {
    id: "thrusters",
    name: "Launch Thrusters",
    desc: "Restores vertical takeoff engines and atmospheric stabilizers.",
    cost: { Fe: 18, H: 14 },
    order: 1
  },
  {
    id: "hull",
    name: "Hull Plating & Glass Canopy",
    desc: "Seals pressure hull fractures and replaces shattered silicate cockpit glass.",
    cost: { Fe: 22, Si: 18 },
    order: 2
  },
  {
    id: "pulse",
    name: "Orbital Pulse Engine",
    desc: "Enables seamless planetary escape and interplanetary flight to the Space Station.",
    cost: { Fe: 16, Cu: 12, Li: 6 },
    order: 3
  },
  {
    id: "hyperdrive",
    name: "Hyperdrive Core",
    desc: "Unlocks the Galactic Star Map [M] to warp between procedural star systems.",
    cost: { Cu: 18, Ti: 12, U: 6 },
    order: 4
  }
];

export const SHIP_UPGRADES = {
  hyperdrive: [
    { level: 0, name: "Damaged Drive",        warpRangeLy: 0,    canJumpGalaxy: false, cost: {} },
    { level: 1, name: "Mk I Warp Core",       warpRangeLy: 120,  canJumpGalaxy: false, cost: {} }, // Unlocked upon repairing hyperdrive
    { level: 2, name: "Mk II Quantum Coil",   warpRangeLy: 280,  canJumpGalaxy: false, cost: { Cu: 28, Ti: 22, U: 12 } },
    { level: 3, name: "Mk III Singularity",   warpRangeLy: 550,  canJumpGalaxy: false, cost: { Ti: 42, Li: 24, U: 24 } },
    { level: 4, name: "Aether Rift Engine",   warpRangeLy: 1200, canJumpGalaxy: true,  cost: { Ti: 70, Li: 40, U: 45, Cu: 40 } }
  ],
  fuelTank: [
    { level: 0, name: "Standard Cell (100 H)",   maxFuel: 100, cost: {} },
    { level: 1, name: "Dual Cryo Tank (220 H)",  maxFuel: 220, cost: { Fe: 35, H: 25, Cu: 12 } },
    { level: 2, name: "Pressurized Vault (420 H)", maxFuel: 420, cost: { Ti: 30, H: 50, Li: 15 } },
    { level: 3, name: "Galactic Reservoir (800 H)", maxFuel: 800, cost: { Ti: 60, U: 25, H: 90 } }
  ]
};

export const MULTITOOL_MODES = [
  { id: "mine",    key: "1", name: "Mining Beam",    desc: "Extracts periodic elements from rocks, flora & crystals." },
  { id: "dig",     key: "2", name: "Excavator",      desc: "Digs holes in planetary terrain and collects Silicate (Si)." },
  { id: "raise",   key: "3", name: "Terrain Raiser", desc: "Consumes Silicate (Si) to fill holes or raise mounds." },
  { id: "blaster", key: "4", name: "Plasma Bolt",    desc: "Defensive energy weapon against hostile fauna & pirates." },
  { id: "build",   key: "5", name: "Fabricator",     desc: "Places structural blocks (toggle Grid Snap with [G])." }
];

// Craftable Structural Blocks (Phase 4 ready, usable in inventory/fabricator)
export const BLOCK_CATALOG = {
  ferrite_block:  { id: "ferrite_block",  name: "Ferrite Alloy Block",  color: "#64748b", cost: { Fe: 4 } },
  silicate_block: { id: "silicate_block", name: "Silicate Concrete",    color: "#b8a88a", cost: { Si: 4 } },
  glass_block:    { id: "glass_block",    name: "Reinforced Glass",     color: "#7dd3fc", transparent: true, cost: { Si: 5 } },
  titanium_block: { id: "titanium_block", name: "Titanium Hull Block",  color: "#cbd5e1", cost: { Ti: 3, Fe: 2 } },
  glow_block:     { id: "glow_block",     name: "Lithium Lamp Block",   color: "#facc15", emissive: true, cost: { Li: 2, Si: 2 } },
  wardrobe_block: { id: "wardrobe_block", name: "Suit Wardrobe Unit",   color: "#38bdf8", interactive: "wardrobe", cost: { Fe: 8, Si: 4, Cu: 2 } }
};

// Genderless Astronaut Suit Customization Options (Wardrobe + Paid cosmetics ready)
export const SUIT_COSMETICS = {
  helmets: [
    { id: "dome",     name: "Classic Dome" },
    { id: "tactical", name: "Aegis Visor" },
    { id: "explorer", name: "Horizon Wide" },
    { id: "miner",    name: "DeepCore Heavy" }
  ],
  suitStyles: [
    { id: "standard", name: "EXO-Mk1 Standard" },
    { id: "armored",  name: "Orbital Armored" },
    { id: "scout",    name: "Lightweight Scout" }
  ],
  suitColors: ["#e2e8f0", "#f97316", "#38bdf8", "#22c55e", "#a855f7", "#ef4444", "#facc15", "#1e293b"],
  visorColors: ["#0ea5e9", "#f59e0b", "#22c55e", "#e879f9", "#ef4444", "#0f172a"],
  accentColors: ["#f59e0b", "#38bdf8", "#ef4444", "#4ade80", "#cbd5e1", "#ec4899"]
};

// ==================== OPENING LORE & GUIDED QUESTLINE (ALL ENGLISH) ====================
export const OPENING_LORE = {
  title: "SIGNAL IN THE DUST — YEAR 3184",
  paragraphs: [
    "Your long-range survey vessel 'Aether-9' was torn from slipstream by an uncharted gravimetric pulse at the edge of Galaxy #1.",
    "You survived emergency atmospheric entry, but your ship lies crippled on an alien world. Your Multi-tool runs on rechargeable battery cells, and every repair requires raw elements from the periodic table.",
    "Extract elements from rocks, alien flora, and the soil beneath your boots. Rebuild your thrusters, hull, pulse engine, and hyperdrive—then claim the frontier skies."
  ]
};

export const QUESTS = [
  {
    id: "gather_basics",
    title: "1. First Extraction",
    desc: "Use your Mining Beam [1] on rocks for Iron (Fe) and alien flora for Carbon (C). Gather at least 10 Fe and 10 C.",
    check: (p) => (p.inv.Fe || 0) >= 10 && (p.inv.C || 0) >= 10,
    rewardCredits: 150
  },
  {
    id: "terrain_and_power",
    title: "2. Silicate & Power Cells",
    desc: "Switch to Excavator [2] to dig terrain for 10 Silicate (Si), and recharge your Multi-tool battery once using [R] (Carbon or Lithium).",
    check: (p) => (p.inv.Si || 0) >= 10 && (p.stats?.recharges || 0) >= 1,
    rewardCredits: 200
  },
  {
    id: "repair_thrusters",
    title: "3. Ignition Sequence",
    desc: "Approach your crashed starship, press [E], and repair the Launch Thrusters (18 Fe, 14 H). Look for glowing blue Hydrogen crystals!",
    check: (p) => Boolean(p.ship.repairs.thrusters),
    rewardCredits: 300
  },
  {
    id: "repair_hull",
    title: "4. Seal the Breach",
    desc: "Repair the Ship Hull Plating & Glass Canopy (22 Fe, 18 Si) so the cockpit can withstand atmospheric launch.",
    check: (p) => Boolean(p.ship.repairs.hull),
    rewardCredits: 350
  },
  {
    id: "repair_pulse",
    title: "5. Escape Velocity",
    desc: "Find Copper (Cu) & rare Lithium (Li) crystals to repair the Orbital Pulse Engine (16 Fe, 12 Cu, 6 Li).",
    check: (p) => Boolean(p.ship.repairs.pulse),
    rewardCredits: 500
  },
  {
    id: "repair_hyperdrive",
    title: "6. Beyond the Frontier",
    desc: "Gather Copper (Cu), Titanium (Ti) & Uranium (U) to assemble the Hyperdrive Core and unlock interstellar jumps.",
    check: (p) => Boolean(p.ship.repairs.hyperdrive),
    rewardCredits: 1000
  },
  {
    id: "seize_pirate_system",
    title: "7. Hostile Takeover",
    desc: "Defeat Void Corsair pirates to obtain a rare Station Command Keycard and claim control of a pirate star system.",
    check: (p) => (p.stats?.systemsClaimed || 0) >= 1,
    rewardCredits: 2500
  },
  {
    id: "intergalactic_jump",
    title: "8. The Next Sky",
    desc: "Upgrade to the Aether Rift Engine & Galactic Reservoir, then warp into Galaxy #2.",
    check: (p) => (p.galaxy || 1) >= 2,
    rewardCredits: 5000
  }
];

// ==================== DETERMINISTIC PROCEDURAL RNG & GENERATORS ====================
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "FSKIES");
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

const SYL_A = ["Aet", "Vex", "Kyr", "Sol", "Nyx", "Zor", "Cal", "Ori", "Thal", "Drak", "Vael", "Lyr", "Xan", "Kor", "Eos", "Myr"];
const SYL_B = ["ar", "en", "is", "on", "um", "ix", "os", "al", "ur", "ea", "or", "ia", "ul", "as"];
const SYL_C = ["Prime", "Minor", "IV", "IX", "Reach", "Drift", "Gate", "V", "VII", "Outpost", "Verge", "II"];

function makeName(rng, withSuffix = false) {
  const a = SYL_A[Math.floor(rng() * SYL_A.length)];
  const b = SYL_B[Math.floor(rng() * SYL_B.length)];
  const c = SYL_B[Math.floor(rng() * SYL_B.length)];
  const base = a + b + (rng() > 0.45 ? c : "");
  return withSuffix ? `${base} ${SYL_C[Math.floor(rng() * SYL_C.length)]}` : base;
}

export function generateGalaxySystems(seasonSeed, galaxyIndex = 1, count = 28) {
  const rng = mulberry32(hashSeed(`${seasonSeed}|GALAXY|${galaxyIndex}`));
  const factionPool = ["aegis", "horizon", "deepcore", "pirates"];
  const systems = [];

  for (let i = 0; i < count; i++) {
    const id = `G${galaxyIndex}-S${i}`;
    // System 0 is the guaranteed safe starter system for new arrivals in Galaxy 1
    const isStarter = galaxyIndex === 1 && i === 0;
    const angle = (i / count) * Math.PI * 2 + rng() * 0.6;
    const rad = isStarter ? 0 : (75 + rng() * 520);
    const x = Math.round(Math.cos(angle) * rad);
    const y = Math.round((rng() - 0.5) * 180);
    const z = Math.round(Math.sin(angle) * rad);
    const planetCount = isStarter ? 4 : (1 + Math.floor(rng() * 5)); // 1..5 planets per system!
    const faction = isStarter ? "horizon" : factionPool[Math.floor(rng() * factionPool.length)];
    const starColors = ["#fff4cc", "#bae6fd", "#fed7aa", "#fca5a5", "#e9d5ff"];

    systems.push({
      id,
      index: i,
      galaxy: galaxyIndex,
      name: isStarter ? "Aether Cradle" : makeName(rng, false),
      x, y, z,
      starColor: starColors[Math.floor(rng() * starColors.length)],
      faction,
      planetCount
    });
  }
  return systems;
}

// Generate procedural planet properties + procedural fauna species & flora styles
export function generatePlanetData(seasonSeed, galaxyIndex, systemId, planetIdx) {
  const seedKey = `${seasonSeed}|G${galaxyIndex}|${systemId}|P${planetIdx}`;
  const rng = mulberry32(hashSeed(seedKey));

  // Starter planet (G1-S0, P0) is always Lush so new players get a vibrant welcome!
  const isStarterPlanet = galaxyIndex === 1 && systemId === "G1-S0" && planetIdx === 0;
  const biomeKey = isStarterPlanet ? "lush" : BIOME_KEYS[Math.floor(rng() * BIOME_KEYS.length)];
  const biome = BIOMES[biomeKey];

  const orbitRadius = 380 + planetIdx * 260 + Math.round(rng() * 80);
  const orbitAngle = rng() * Math.PI * 2;
  const sphereRadius = 56 + Math.round(rng() * 34);

  // Terrain noise parameters
  const p1 = rng() * 100, p2 = rng() * 100, p3 = rng() * 100;
  const f1 = biome.hillFreq * (0.85 + rng() * 0.35);
  const f2 = f1 * 2.15;

  // Procedural Fauna Species (2-3 species per habitable planet; 0 on airless moons)
  const dietPool = ["C", "O", "Si", "H"];
  const produceNames = ["Bio-Resin", "Chitin Plate", "Lumen Nectar", "Mineral Pearl", "Xeno Fiber", "Amber Gel"];
  const bodyShapes = ["quadruped", "biped", "hopper", "floater"];
  const species = [];
  const speciesCount = biomeKey === "airless" ? 0 : (2 + Math.floor(rng() * 2));

  for (let s = 0; s < speciesCount; s++) {
    const diet = dietPool[Math.floor(rng() * dietPool.length)];
    const hue = Math.floor(rng() * 360);
    species.push({
      id: `sp_${planetIdx}_${s}`,
      name: makeName(rng, false) + (s === 0 ? " Strider" : s === 1 ? " Grazer" : " Drifter"),
      bodyShape: bodyShapes[Math.floor(rng() * bodyShapes.length)],
      scale: Math.round((0.75 + rng() * 0.9) * 100) / 100,
      colorPrimary: `hsl(${hue}, 58%, 54%)`,
      colorAccent: `hsl(${(hue + 145) % 360}, 70%, 62%)`,
      hasHorns: rng() > 0.45,
      hasTail: rng() > 0.35,
      hostile: !isStarterPlanet && rng() < 0.22,
      dietElement: diet,
      produceName: produceNames[Math.floor(rng() * produceNames.length)],
      produceValue: 65 + Math.floor(rng() * 90)
    });
  }

  return {
    key: `${galaxyIndex}|${systemId}|${planetIdx}`,
    seedKey,
    galaxy: galaxyIndex,
    systemId,
    planetIdx,
    name: isStarterPlanet ? "Aether-IV" : makeName(rng, true),
    biomeId: biomeKey,
    biome,
    orbitRadius,
    orbitAngle,
    sphereRadius,
    gravity: biomeKey === "airless" ? 0.55 : (0.85 + Math.round(rng() * 30) / 100),
    stormChance: isStarterPlanet ? 0.20 : (0.25 + rng() * 0.45),
    noise: { p1, p2, p3, f1, f2, amp: biome.hillAmp },
    species
  };
}

// Smooth deterministic planet surface elevation (shared identically by server & client!)
// Keeps a gentle landing/crash clearing around (0, 0)
export function getPlanetBaseHeight(planet, x, z) {
  if (!planet || !planet.noise) return 0;
  const { p1, p2, p3, f1, f2, amp } = planet.noise;
  const raw =
    Math.sin(x * f1 + p1) * Math.cos(z * f1 + p2) * amp +
    Math.sin((x + z) * f2 + p3) * (amp * 0.36) +
    Math.cos((x - z) * f2 * 0.7 + p1) * (amp * 0.22);

  // Smooth flat clearing around crash site (0, 0) radius 28..56
  const d = Math.hypot(x, z);
  const clearBlend = Math.max(0, Math.min(1, (d - 26) / 32));
  return raw * clearBlend;
}

export function worldToTerrainGrid(x, z) {
  const cs = FSKIES_CONFIG.terrainCellSize;
  return { gx: Math.round(x / cs), gz: Math.round(z / cs) };
}

export function getEffectivePlanetHeight(planet, terrainDeltas, x, z) {
  const base = getPlanetBaseHeight(planet, x, z);
  if (!terrainDeltas) return base;
  const cs = FSKIES_CONFIG.terrainCellSize;
  const fx = x / cs, fz = z / cs;
  const x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = fx - x0, tz = fz - z0;

  const d00 = terrainDeltas[`${x0},${z0}`] || 0;
  const d10 = terrainDeltas[`${x0 + 1},${z0}`] || 0;
  const d01 = terrainDeltas[`${x0},${z0 + 1}`] || 0;
  const d11 = terrainDeltas[`${x0 + 1},${z0 + 1}`] || 0;

  const dx0 = d00 + (d10 - d00) * tx;
  const dx1 = d01 + (d11 - d01) * tx;
  return base + dx0 + (dx1 - dx0) * tz;
}

// Deterministic surface resource nodes (Rocks -> Fe/Cu/Ti, Flora -> C/O, Crystals -> H/Li/U)
export function generatePlanetNodes(planet) {
  const rng = mulberry32(hashSeed(planet.seedKey + "|NODES"));
  const nodes = [];
  const half = FSKIES_CONFIG.planetHalfSize - 18;
  const isAirless = planet.biomeId === "airless";

  const addNode = (id, kind, element, x, z, scale, color, yieldAmt, hp) => {
    nodes.push({ id, kind, element, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, scale, color, yieldAmt, hp });
  };

  // Guarantee starter crash-site vicinity has immediate Fe, C, H, Cu, Li, Ti, U scattered within reach!
  const guaranteed = [
    ["rock",    "Fe", 26, -14, 1.1], ["rock",    "Fe", -28, -18, 1.2], ["rock", "Fe", 34, 20, 1.0],
    ["flora",   "C",  20,  22, 1.1], ["flora",   "C",  -24,  16, 1.0], ["flora", "O", -32, 26, 1.0],
    ["crystal", "H",  18, -32, 1.1], ["crystal", "H",  -16, -34, 1.0],
    ["rock",    "Cu", 52, -36, 1.2], ["rock",    "Cu", -56,  38, 1.1],
    ["crystal", "Li", 64,  48, 1.0], ["rock",    "Ti", -78, -58, 1.3],
    ["crystal", "U",  92, -74, 1.1]
  ];

  let idx = 0;
  for (const [kind, elem, gx, gz, sc] of guaranteed) {
    if (isAirless && kind === "flora") continue;
    const col = kind === "flora"
      ? planet.biome.floraColors[idx % planet.biome.floraColors.length]
      : kind === "crystal" ? ELEMENTS[elem].color
      : elem === "Cu" ? "#b45309" : elem === "Ti" ? "#cbd5e1" : planet.biome.rockCol;
    addNode(`n_${idx++}`, kind, elem, gx, gz, sc, col, kind === "crystal" ? 8 : 10, 100);
  }

  // Procedural scatter across the entire 480x480 planet zone
  for (let i = 0; i < 165; i++) {
    const x = (rng() * 2 - 1) * half;
    const z = (rng() * 2 - 1) * half;
    if (Math.hypot(x, z) < 28) continue; // Keep crash landing pad clear!

    const roll = rng();
    if (!isAirless && roll < 0.40) {
      const elem = rng() < 0.72 ? "C" : "O";
      const col = planet.biome.floraColors[Math.floor(rng() * planet.biome.floraColors.length)];
      addNode(`n_${idx++}`, "flora", elem, x, z, 0.8 + rng() * 1.1, col, 9, 80);
    } else if (roll < 0.78) {
      const oreRoll = rng();
      const elem = oreRoll < 0.58 ? planet.biome.commonOre
        : oreRoll < 0.82 ? "Cu"
        : oreRoll < 0.94 ? planet.biome.rareOre : "Ti";
      const col = elem === "Cu" ? "#9a4e24" : elem === "Ti" ? "#94a3b8" : elem === "U" ? "#65a30d" : planet.biome.rockCol;
      addNode(`n_${idx++}`, "rock", elem, x, z, 0.75 + rng() * 1.25, col, 10, 100);
    } else {
      const crRoll = rng();
      const elem = crRoll < 0.55 ? "H" : crRoll < 0.82 ? "Li" : "U";
      addNode(`n_${idx++}`, "crystal", elem, x, z, 0.75 + rng() * 0.9, ELEMENTS[elem].color, 8, 90);
    }
  }
  return nodes;
}

// Deterministic initial creature spawn positions on a planet
export function generatePlanetFaunaSpawns(planet) {
  if (!planet.species || planet.species.length === 0) return [];
  const rng = mulberry32(hashSeed(planet.seedKey + "|FAUNA"));
  const creatures = [];
  const half = FSKIES_CONFIG.planetHalfSize - 35;

  let cid = 0;
  for (const sp of planet.species) {
    const herdCount = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < herdCount; i++) {
      let x = (rng() * 2 - 1) * half;
      let z = (rng() * 2 - 1) * half;
      if (Math.hypot(x, z) < 34) { x += 48; z -= 36; }
      creatures.push({
        id: `cr_${cid++}`,
        speciesId: sp.id,
        x: Math.round(x * 10) / 10,
        z: Math.round(z * 10) / 10,
        hp: 100
      });
    }
  }
  return creatures;
}
