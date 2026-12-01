// =========================================================================
// wfs/worldGen.js — Web Farmer Simulation Shared Config, Catalogs & Terrain
// (Shared by Node.js server & Three.js browser client)
// =========================================================================

const WFS_CONFIG = {
  gridCols: 32,                 // Max farm width in tiles (X: 0..31)
  gridRows: 32,                 // Max farm depth in tiles (Z: 0..31, South = 31)
  tileSize: 28,                 // World units per tile (total 896 x 896)
  hillThreshold: 3.5,           // Tiles taller than 3.5 cannot be tilled/built/dug until leveled
  inactivityWipeDays: 30,       // Accounts inactive > 30 days wipe non-paid items
  maxTownInstancePlayers: 10,   // Max 10 players per 3D Town Zone instance
  waterPerHole: 4,              // Water units needed per 1x1 dug pond tile to be full
  fishPerHole: 3                // Fish capacity added by each connected full pond tile
};

// Seed drop chances on harvest (0 to 3 seeds), boosted by Watering Can tier!
const SEED_DROP_TABLE = [
  { canLevel: 0, p1: 0.16, p2: 0.04, p3: 0.01 },
  { canLevel: 1, p1: 0.22, p2: 0.08, p3: 0.03 },
  { canLevel: 2, p1: 0.27, p2: 0.13, p3: 0.06 },
  { canLevel: 3, p1: 0.30, p2: 0.18, p3: 0.11 }
];

// 5 Global Multiplayer 3D Town Locations (each supports dynamic 10-player instances)
const TOWN_ZONES = {
  cityhall: {
    id: "cityhall",
    name: "Valley City Hall",
    subtitle: "Licenses, Land & Farm Expansions",
    w: 440, d: 340,
    spawnX: 220, spawnZ: 280,
    doorX: 220, doorZ: 318,
    counterX: 220, counterZ: 88,
    npcName: "Mayor Helena",
    npcColor: "#1d4ed8",
    floorColor: "#d6dce5",
    wallColor: "#cbd5e1",
    accentColor: "#eab308"
  },
  materials: {
    id: "materials",
    name: "Valley Materials Yard",
    subtitle: "Timber, Nails, Stone, Glass, Concrete & Steel",
    w: 480, d: 360,
    spawnX: 240, spawnZ: 300,
    doorX: 240, doorZ: 338,
    counterX: 240, counterZ: 96,
    npcName: "Foreman Bruno",
    npcColor: "#ea580c",
    floorColor: "#9c8d79",
    wallColor: "#78573c",
    accentColor: "#f59e0b"
  },
  supplies: {
    id: "supplies",
    name: "Seed, Feed & Bait Co.",
    subtitle: "Crop Seeds, Livestock Feed & Fishing Baits",
    w: 440, d: 340,
    spawnX: 220, spawnZ: 280,
    doorX: 220, doorZ: 318,
    counterX: 220, counterZ: 88,
    npcName: "Clara",
    npcColor: "#16a34a",
    floorColor: "#8f6745",
    wallColor: "#d9ccb8",
    accentColor: "#22c55e"
  },
  animals: {
    id: "animals",
    name: "Valley Animal & Fish Market",
    subtitle: "Chickens, Pigs, Dairy Cows & Live Pond Fish",
    w: 480, d: 360,
    spawnX: 240, spawnZ: 300,
    doorX: 240, doorZ: 338,
    counterX: 240, counterZ: 96,
    npcName: "Rancher Mateo",
    npcColor: "#b45309",
    floorColor: "#5c8c4c",
    wallColor: "#854d27",
    accentColor: "#4ade80"
  },
  tools: {
    id: "tools",
    name: "Hardware & Tractor Dealership",
    subtitle: "Upgraded Tools, Shovels, Rods & End-Game Universal Tractor",
    w: 500, d: 380,
    spawnX: 250, spawnZ: 320,
    doorX: 250, doorZ: 358,
    counterX: 250, counterZ: 100,
    npcName: "Mechanic Otto",
    npcColor: "#0284c7",
    floorColor: "#64748b",
    wallColor: "#475569",
    accentColor: "#38bdf8"
  }
};

// Land Expansion Tiers
const LAND_TIERS = [
  {
    level: 0, name: "Inherited Starter Lot (10×10)",
    minX: 11, maxX: 20, minZ: 22, maxZ: 31,
    price: 0, materials: {}
  },
  {
    level: 1, name: "Small Homestead (16×14)",
    minX: 8, maxX: 23, minZ: 18, maxZ: 31,
    price: 1200, materials: { wood: 14, nails: 10 }
  },
  {
    level: 2, name: "Country Acreage (22×20)",
    minX: 5, maxX: 26, minZ: 12, maxZ: 31,
    price: 4500, materials: { wood: 32, nails: 24, stone: 18 }
  },
  {
    level: 3, name: "Valley Estate (28×26)",
    minX: 2, maxX: 29, minZ: 6, maxZ: 31,
    price: 14000, materials: { wood: 60, nails: 45, stone: 35, concrete: 20 }
  },
  {
    level: 4, name: "Grand Ranch (32×32)",
    minX: 0, maxX: 31, minZ: 0, maxZ: 31,
    price: 38000, materials: { wood: 110, nails: 80, stone: 65, concrete: 45, steel: 25 }
  }
];

// Home Upgrades (3x3 footprint — freely movable anywhere inside your owned land!)
const HOUSE_TIERS = [
  {
    level: 0, name: "Father's Rusty Trailer", reqLand: 0,
    price: 0, materials: {},
    desc: "Weathered old trailer inherited from your father. Has a sink faucet and wardrobe."
  },
  {
    level: 1, name: "Timber Cabin", reqLand: 1,
    price: 1800, materials: { wood: 24, nails: 18, glass: 6 },
    desc: "Cozy wooden farmhouse with proper insulation and fresh timber porch."
  },
  {
    level: 2, name: "Brick Country House", reqLand: 2,
    price: 6800, materials: { wood: 40, nails: 30, stone: 28, concrete: 16, glass: 14 },
    desc: "Two-story brick home with tiled roof and spacious country interior."
  },
  {
    level: 3, name: "Grand Ranch Villa", reqLand: 3,
    price: 22000, materials: { wood: 75, stone: 55, concrete: 40, glass: 28, steel: 18 },
    desc: "Luxury rural estate overlooking your entire valley."
  }
];

// Roadside Farm Stand Upgrades (FIXED by the front gate — cannot be moved)
const STAND_TIERS = [
  {
    level: 0, name: "Wooden Crate Table", reqLand: 0,
    price: 0, materials: {},
    slots: 6, maxStack: 25, npcIntervalSec: 18, priceMult: 1.0,
    desc: "Simple wooden table by the gate. Attracts occasional passing locals."
  },
  {
    level: 1, name: "Canopy Market Stall", reqLand: 0,
    price: 650, materials: { wood: 12, nails: 8 },
    slots: 12, maxStack: 45, npcIntervalSec: 12, priceMult: 1.12,
    desc: "Striped awning stall. More foot traffic and +12% sale prices."
  },
  {
    level: 2, name: "Artisan Farm Shop", reqLand: 1,
    price: 2800, materials: { wood: 28, nails: 20, glass: 8, stone: 10 },
    slots: 18, maxStack: 80, npcIntervalSec: 8, priceMult: 1.25,
    desc: "Roadside timber shop with display shelves. Fast customers & +25% prices."
  },
  {
    level: 3, name: "Country Farmers Market", reqLand: 2,
    price: 9500, materials: { wood: 50, nails: 36, stone: 26, concrete: 18, glass: 16 },
    slots: 24, maxStack: 150, npcIntervalSec: 5, priceMult: 1.45,
    desc: "Bustling regional market attracting buyers nonstop (+45% prices)."
  }
];

// Building Materials (Sold at Materials Yard)
const MATERIALS = {
  wood:     { id: "wood",     name: "Timber Planks",   price: 28,  icon: "🪵" },
  nails:    { id: "nails",    name: "Iron Nails Box",  price: 22,  icon: "🔩" },
  stone:    { id: "stone",    name: "Quarry Stone",    price: 48,  icon: "🪨" },
  glass:    { id: "glass",    name: "Window Glass",    price: 65,  icon: "🪟" },
  concrete: { id: "concrete", name: "Concrete Bags",   price: 95,  icon: "🧱" },
  steel:    { id: "steel",    name: "Steel Beams",     price: 185, icon: "⚙" }
};

// City Hall Licenses (Required for animals & aquaculture fish stocking, NOT for crops!)
const LICENSES = {
  coop:   { id: "coop",   name: "Poultry License (Chickens)", price: 450,  reqLand: 0, desc: "Legal permit to build a Chicken Coop and raise hens." },
  pond:   { id: "pond",   name: "Aquaculture Permit (Fish)",  price: 650,  reqLand: 0, desc: "Permit to buy live fish fry and stock your custom shovel-dug ponds." },
  pigpen: { id: "pigpen", name: "Swine Permit (Pigs)",        price: 1600, reqLand: 1, desc: "Permit to construct a Pig Pen and raise hogs." },
  barn:   { id: "barn",   name: "Dairy & Cattle License",     price: 3800, reqLand: 2, desc: "Permit to build a Cattle Barn and raise dairy cows." }
};

// Freely Placeable & Movable Livestock Structures (Ponds are custom-dug with the Shovel!)
const STRUCTURES = {
  coop: {
    id: "coop", name: "Chicken Coop", license: "coop", animalType: "chicken",
    w: 3, h: 3, defaultPos: { x: 18, z: 24 },
    tiers: [
      { level: 1, name: "Small Coop",  reqLand: 0, capacity: 8,  price: 350,  materials: { wood: 10, nails: 8 } },
      { level: 2, name: "Large Coop",  reqLand: 1, capacity: 18, price: 1600, materials: { wood: 24, nails: 18, stone: 8 } },
      { level: 3, name: "Deluxe Coop", reqLand: 2, capacity: 32, price: 4800, materials: { wood: 42, nails: 30, concrete: 12, glass: 8 } }
    ]
  },
  pigpen: {
    id: "pigpen", name: "Pig Pen", license: "pigpen", animalType: "pig",
    w: 4, h: 4, defaultPos: { x: 8, z: 20 },
    tiers: [
      { level: 1, name: "Muddy Pen",      reqLand: 1, capacity: 6,  price: 1100, materials: { wood: 18, nails: 12, stone: 10 } },
      { level: 2, name: "Fenced Sty",     reqLand: 2, capacity: 14, price: 3600, materials: { wood: 36, nails: 24, stone: 20, concrete: 10 } },
      { level: 3, name: "Modern Piggery", reqLand: 3, capacity: 24, price: 9200, materials: { wood: 55, concrete: 28, steel: 12 } }
    ]
  },
  barn: {
    id: "barn", name: "Cattle Barn", license: "barn", animalType: "cow",
    w: 5, h: 5, defaultPos: { x: 22, z: 13 },
    tiers: [
      { level: 1, name: "Red Timber Barn", reqLand: 2, capacity: 6,  price: 3200,  materials: { wood: 40, nails: 30, stone: 22, concrete: 12 } },
      { level: 2, name: "Dairy Barn",      reqLand: 3, capacity: 14, price: 8800,  materials: { wood: 70, nails: 50, concrete: 28, steel: 14 } },
      { level: 3, name: "Ranch Mega-Barn", reqLand: 4, capacity: 24, price: 19500, materials: { wood: 110, concrete: 55, steel: 32, glass: 16 } }
    ]
  }
};

// Crops (Idle real-proportion scaled growth times: 2 min up to 90 min!)
const CROPS = {
  radish:     { id: "radish",     name: "Radish",     seedPrice: 12,  sellPrice: 34,   growSec: 120,  yieldQty: 1, color: "#e11d48", leaf: "#22c55e", height: 9  },
  lettuce:    { id: "lettuce",    name: "Lettuce",    seedPrice: 22,  sellPrice: 58,   growSec: 240,  yieldQty: 1, color: "#84cc16", leaf: "#4ade80", height: 10 },
  carrot:     { id: "carrot",     name: "Carrot",     seedPrice: 36,  sellPrice: 95,   growSec: 420,  yieldQty: 1, color: "#f97316", leaf: "#22c55e", height: 12 },
  wheat:      { id: "wheat",      name: "Wheat",      seedPrice: 48,  sellPrice: 130,  growSec: 600,  yieldQty: 2, color: "#eab308", leaf: "#ca8a04", height: 22 },
  potato:     { id: "potato",     name: "Potato",     seedPrice: 62,  sellPrice: 165,  growSec: 900,  yieldQty: 2, color: "#b45309", leaf: "#16a34a", height: 13 },
  tomato:     { id: "tomato",     name: "Tomato",     seedPrice: 88,  sellPrice: 245,  growSec: 1200, yieldQty: 2, color: "#dc2626", leaf: "#15803d", height: 24 },
  corn:       { id: "corn",       name: "Sweet Corn", seedPrice: 120, sellPrice: 340,  growSec: 1800, yieldQty: 2, color: "#facc15", leaf: "#22c55e", height: 34 },
  strawberry: { id: "strawberry", name: "Strawberry", seedPrice: 165, sellPrice: 470,  growSec: 2700, yieldQty: 3, color: "#f43f5e", leaf: "#16a34a", height: 14 },
  pumpkin:    { id: "pumpkin",    name: "Pumpkin",    seedPrice: 240, sellPrice: 720,  growSec: 3600, yieldQty: 1, color: "#ea580c", leaf: "#15803d", height: 18 },
  watermelon: { id: "watermelon", name: "Watermelon", seedPrice: 360, sellPrice: 1150, growSec: 5400, yieldQty: 1, color: "#15803d", leaf: "#22c55e", height: 19 }
};

// Livestock & Live Pond Fish (Fish Fry go to your inventory when bought!)
const ANIMALS = {
  chicken: {
    id: "chicken", name: "Farm Hen", structure: "coop", price: 180, feedType: "poultry_feed",
    produceId: "egg", produceName: "Fresh Eggs", produceValue: 55, produceSec: 300, breedSec: 900, color: "#f8fafc"
  },
  pig: {
    id: "pig", name: "Country Hog", structure: "pigpen", price: 580, feedType: "livestock_feed",
    produceId: "truffle", produceName: "Farm Truffles", produceValue: 210, produceSec: 600, breedSec: 1500, color: "#f9a8d4"
  },
  cow: {
    id: "cow", name: "Dairy Cow", structure: "barn", price: 1450, feedType: "livestock_feed",
    produceId: "milk", produceName: "Fresh Milk Jug", produceValue: 390, produceSec: 720, breedSec: 2100, color: "#e2e8f0"
  },
  fish: {
    id: "fish", name: "Live Pond Fish Fry (x3)", structure: "pond", price: 240, qtyPerBuy: 3, feedType: "fish_feed",
    breedSec: 420, color: "#38bdf8"
  }
};

// Animal & Fish Feeds
const FEEDS = {
  poultry_feed:   { id: "poultry_feed",   name: "Chicken Grain Bag (10)",   price: 65,  amount: 10, icon: "🌾" },
  livestock_feed: { id: "livestock_feed", name: "Livestock Feed Bale (10)", price: 130, amount: 10, icon: "🌿" },
  fish_feed:      { id: "fish_feed",      name: "Pond Fish Pellets (10)",   price: 85,  amount: 10, icon: "🐟" }
};

// Caught Pond Fish Species
const FISH_SPECIES = {
  tilapia:  { id: "tilapia",  name: "Silver Tilapia", sellPrice: 95,  speed: 1.0,  rarity: 0.45, color: "#94a3b8" },
  catfish:  { id: "catfish",  name: "Mud Catfish",    sellPrice: 175, speed: 1.35, rarity: 0.30, color: "#78716c" },
  bass:     { id: "bass",     name: "Emerald Bass",   sellPrice: 290, speed: 1.65, rarity: 0.17, color: "#22c55e" },
  koi:      { id: "koi",      name: "Golden Koi",     sellPrice: 640, speed: 2.05, rarity: 0.08, color: "#f59e0b" }
};

// Fishing Baits (Better bait = faster bite!)
const BAITS = {
  worm:   { id: "worm",   name: "Earthworms (10)",    price: 50,  amount: 10, biteMinSec: 5.5, biteMaxSec: 9.0, rareBoost: 0.00 },
  bread:  { id: "bread",  name: "Spiced Dough (10)",  price: 115, amount: 10, biteMinSec: 3.2, biteMaxSec: 5.8, rareBoost: 0.06 },
  shrimp: { id: "shrimp", name: "Fresh Shrimp (10)",  price: 230, amount: 10, biteMinSec: 1.8, biteMaxSec: 3.4, rareBoost: 0.14 },
  lure:   { id: "lure",   name: "Pro Glow Lure (10)", price: 420, amount: 10, biteMinSec: 0.9, biteMaxSec: 2.0, rareBoost: 0.24 }
};

// Hand Tools (Hoe, Watering Can, Rake, Shovel, Fishing Rod)
const TOOLS = {
  hoe: [
    { level: 0, name: "Rusty Hoe",    area: 1, price: 0,    desc: "Tills 1 tile at a time." },
    { level: 1, name: "Iron Hoe",     area: 2, price: 320,  desc: "Tills 2 tiles in a row at once." },
    { level: 2, name: "Steel Hoe",    area: 4, price: 1150, desc: "Tills a 2×2 patch (4 tiles) per swing." },
    { level: 3, name: "Titanium Hoe", area: 9, price: 3800, desc: "Tills a huge 3×3 patch (9 tiles) per swing." }
  ],
  can: [
    { level: 0, name: "Tin Watering Can", capacity: 8,  area: 1, price: 0,    desc: "Holds 8 water. 1 tile/use • Base seed drop chance." },
    { level: 1, name: "Copper Can",       capacity: 18, area: 2, price: 290,  desc: "Holds 18 water. 2 tiles/use • Better seed drop chance." },
    { level: 2, name: "Galvanized Can",   capacity: 36, area: 4, price: 1100, desc: "Holds 36 water. 2×2 tiles/use • High seed drop chance." },
    { level: 3, name: "Pressure Sprayer", capacity: 72, area: 9, price: 3600, desc: "Holds 72 water. 3×3 tiles/use • Best 0–3 seed drop rate!" }
  ],
  rake: [
    { level: 0, name: "Rickety Rake",  area: 1, price: 0,    desc: "Harvests 1 tile at a time." },
    { level: 1, name: "Wooden Rake",   area: 2, price: 300,  desc: "Harvests 2 tiles per sweep." },
    { level: 2, name: "Steel Rake",    area: 4, price: 1200, desc: "Harvests a 2×2 patch (4 tiles) per sweep." },
    { level: 3, name: "Master Scythe", area: 9, price: 3900, desc: "Harvests a 3×3 patch (9 tiles) per sweep." }
  ],
  shovel: [
    { level: 0, name: "None",          price: 0,   desc: "Buy a Shovel at the Hardware Shop to dig custom fish ponds!" },
    { level: 1, name: "Garden Shovel", price: 180, desc: "Digs or fills 1×1 pond holes anywhere on flat farm ground." }
  ],
  rod: [
    { level: 0, name: "None",              circleScale: 1.0,  drainMult: 1.0,  price: 0,    desc: "Buy your first fishing rod at the Hardware Shop!" },
    { level: 1, name: "Bamboo Rod",        circleScale: 1.0,  drainMult: 1.0,  price: 380,  desc: "Starter bamboo fishing rod." },
    { level: 2, name: "Fiberglass Rod",    circleScale: 1.2,  drainMult: 0.80, price: 1450, desc: "Larger green target circle & slower line drain." },
    { level: 3, name: "Carbon Master Rod", circleScale: 1.42, drainMult: 0.62, price: 4200, desc: "Wide forgiving circle & pro drag control." }
  ]
};

// End-Game Universal Tractor + Front-Mount Attachments + Rear Harvester Bag Upgrades
const TRACTOR_CATALOG = {
  chassis: {
    id: "tractor", name: "GFN Universal Tractor", price: 32000,
    maxSpeed: 175, turnSpeed: 2.3,
    desc: "Heavy end-game agricultural tractor with universal front implement hitch & rear bag rack."
  },
  attachments: {
    excavator: {
      id: "excavator", name: "Front Dozer / Excavator Blade", price: 14000,
      widthTiles: 2,
      desc: "Excavates and flattens natural hills on your farm so every tile becomes farmable!"
    },
    plow: {
      id: "plow", name: "Heavy Disc Plow", price: 12500,
      widthTiles: 3,
      desc: "Automatically plows a 3-tile wide swath as you drive across flat ground."
    },
    harvester: {
      id: "harvester", name: "Front Combine Harvester", price: 18500,
      widthTiles: 3,
      desc: "Harvests a 3-tile wide swath directly into your tractor's rear collector bag."
    }
  },
  bags: [
    { level: 0, name: "Canvas Rear Bag",     capacity: 40,  price: 0,     desc: "Included with Harvester. Holds 40 harvested crops." },
    { level: 1, name: "Reinforced Hopper",   capacity: 110, price: 6500,  desc: "Holds 110 harvested crops before unloading." },
    { level: 2, name: "Industrial Silo Bag", capacity: 260, price: 16000, desc: "Massive 260-crop rear storage capacity." }
  ]
};

// Wardrobe Character Customization Options
const WARDROBE = {
  genders: ["feminine", "masculine"],
  skinTones: ["#fde2c8", "#f3c59f", "#dfa374", "#b87a4b", "#8a5330", "#59341d"],
  hairStyles: ["short", "long", "ponytail", "bob", "curly", "mohawk"],
  hairColors: ["#1c1917", "#451a03", "#92400e", "#eab308", "#dc2626", "#f472b6", "#38bdf8", "#e2e8f0"],
  outfits: [
    { id: "overalls", name: "Denim Overalls" },
    { id: "flannel",  name: "Country Flannel" },
    { id: "sundress", name: "Farm Sundress" },
    { id: "rancher",  name: "Rancher Jacket" }
  ],
  outfitColors: ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#9333ea", "#ec4899", "#0f172a", "#f8fafc"],
  hats: [
    { id: "none",   name: "No Hat" },
    { id: "straw",  name: "Straw Sun Hat" },
    { id: "cowboy", name: "Cowboy Hat" },
    { id: "cap",    name: "Farm Cap" }
  ]
};

// Build Sellable Produce Lookup
const ALL_PRODUCE = {};
for (const c of Object.values(CROPS)) {
  ALL_PRODUCE[c.id] = { id: c.id, name: c.name, sellPrice: c.sellPrice, kind: "crop", color: c.color };
}
for (const a of Object.values(ANIMALS)) {
  if (a.produceId) {
    ALL_PRODUCE[a.produceId] = { id: a.produceId, name: a.produceName, sellPrice: a.produceValue, kind: "animal", color: a.color };
  }
}
for (const f of Object.values(FISH_SPECIES)) {
  ALL_PRODUCE[f.id] = { id: f.id, name: f.name, sellPrice: f.sellPrice, kind: "fish", color: f.color };
}

// Fixed Farm Landmarks (ONLY Gate Path & Roadside Stand are fixed; House & Pens move freely!)
const FARM_LAYOUT = {
  defaultHousePos: { x: 11, z: 27, w: 3, h: 3 },
  gateTile:        { x: 15.5, z: 31.5 },
  standTile:       { x: 18, z: 31.3 },
  roadZMin:        32,
  roadZMax:        36.5,
  tractorSpawn:    { x: 16, z: 29 }
};

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tileToWorld(tx, tz) {
  const ts = WFS_CONFIG.tileSize;
  return { x: (tx + 0.5) * ts, z: (tz + 0.5) * ts };
}

function worldToTile(wx, wz) {
  const ts = WFS_CONFIG.tileSize;
  return { tx: Math.floor(wx / ts), tz: Math.floor(wz / ts) };
}

function isTileInRect(tx, tz, r, pad = 0) {
  return tx >= r.x - pad && tx < r.x + r.w + pad && tz >= r.z - pad && tz < r.z + r.h + pad;
}

function getHouseRect(farm) {
  const hp = (farm && farm.housePos) ? farm.housePos : FARM_LAYOUT.defaultHousePos;
  return { x: hp.x, z: hp.z, w: 3, h: 3 };
}

// Outdoor water faucet attached right to the front-right exterior wall of the house/trailer!
function getHouseFaucetPos(farm) {
  const hr = getHouseRect(farm);
  const ts = WFS_CONFIG.tileSize;
  return {
    x: (hr.x + hr.w - 0.25) * ts,
    z: (hr.z + hr.h + 0.12) * ts
  };
}

function getHouseDoorPos(farm) {
  const hr = getHouseRect(farm);
  const ts = WFS_CONFIG.tileSize;
  return {
    x: (hr.x + hr.w * 0.5) * ts,
    z: (hr.z + hr.h) * ts
  };
}

function getBuildingSize(buildingId) {
  if (buildingId === "house") return { w: 3, h: 3 };
  const st = STRUCTURES[buildingId];
  return st ? { w: st.w, h: st.h } : null;
}

// Only the front Gate path & Roadside Stand (Feirinha) are permanent fixed landmarks
function isTileFixedLandmark(tx, tz) {
  if (tx >= 15 && tx <= 16 && tz >= 30) return "gate_path";
  if (tx >= 17 && tx <= 19 && tz === 31) return "stand";
  return null;
}

// Dynamic rects of all currently placed buildings (House + placed Coop/Pigpen/Barn)
function getPlacedBuildingRects(farm, excludeId = null) {
  const rects = [];
  if (!farm) return rects;
  if (excludeId !== "house") {
    const hr = getHouseRect(farm);
    rects.push({ id: "house", x: hr.x, z: hr.z, w: hr.w, h: hr.h });
  }
  for (const [sid, stSpec] of Object.entries(STRUCTURES)) {
    if (excludeId === sid) continue;
    const st = farm.structures && farm.structures[sid];
    if (st && st.level > 0 && st.placed && Number.isFinite(st.x) && Number.isFinite(st.z)) {
      rects.push({ id: sid, x: st.x, z: st.z, w: stSpec.w, h: stSpec.h });
    }
  }
  return rects;
}

// Checks if a single tile is blocked by a fixed landmark OR any placed building
function isTileBlockedByBuilding(tx, tz, farm, excludeId = null) {
  const fixed = isTileFixedLandmark(tx, tz);
  if (fixed) return fixed;
  const rects = getPlacedBuildingRects(farm, excludeId);
  for (let i = 0; i < rects.length; i++) {
    if (isTileInRect(tx, tz, rects[i], 0)) return rects[i].id;
  }
  return null;
}

// Shared authoritative placement validator (runs identically on Server & Client green/red ghost!)
function canPlaceBuilding(farm, baseHeights, buildingId, tx, tz) {
  const sz = getBuildingSize(buildingId);
  if (!sz || !farm || !baseHeights) return { ok: false, reason: "Invalid building." };
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) return { ok: false, reason: "Invalid coordinates." };

  const others = getPlacedBuildingRects(farm, buildingId);

  for (let dz = 0; dz < sz.h; dz++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cx = tx + dx, cz = tz + dz;
      const key = `${cx},${cz}`;

      if (!isTileInLandTier(cx, cz, farm.landLevel)) {
        return { ok: false, reason: "Must be completely inside your owned land!" };
      }
      if (getEffectiveTileHeight(baseHeights, farm.flattened, cx, cz) > WFS_CONFIG.hillThreshold) {
        return { ok: false, reason: "Ground is too steep! Flatten hills with the Tractor Dozer first." };
      }
      if (isTileFixedLandmark(cx, cz)) {
        return { ok: false, reason: "Cannot block the front Gate path or Roadside Stand!" };
      }
      for (let i = 0; i < others.length; i++) {
        if (isTileInRect(cx, cz, others[i], 0)) {
          return { ok: false, reason: "Cannot overlap another building!" };
        }
      }
      if (farm.holes && farm.holes[key]) {
        return { ok: false, reason: "Cannot place on top of a dug pond/hole! Fill it with the Shovel first." };
      }
      const tile = farm.tiles && farm.tiles[key];
      if (tile && (tile.crop || tile.c)) {
        return { ok: false, reason: "Cannot place on top of planted crops!" };
      }
    }
  }
  return { ok: true, reason: "" };
}

// 4-way Connected Pond Cluster BFS (works on both server & client holes maps!)
function getPondCluster(holesMap, startTx, startTz) {
  const startKey = `${startTx},${startTz}`;
  if (!holesMap || !holesMap[startKey]) return null;

  const visited = new Set([startKey]);
  const queue = [[startTx, startTz]];
  const tiles = [];
  let totalWater = 0, totalFish = 0, maxFedUntil = 0, maxFedSec = 0;

  while (queue.length > 0) {
    const [cx, cz] = queue.shift();
    const key = `${cx},${cz}`;
    const h = holesMap[key];
    if (!h) continue;

    tiles.push({ tx: cx, tz: cz, key, data: h });
    totalWater += (h.water !== undefined ? h.water : (h.w || 0));
    totalFish  += (h.fish  !== undefined ? h.fish  : (h.f || 0));
    if (h.fedUntil && h.fedUntil > maxFedUntil) maxFedUntil = h.fedUntil;
    if (h.fedSec && h.fedSec > maxFedSec) maxFedSec = h.fedSec;

    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz, nk = `${nx},${nz}`;
      if (!visited.has(nk) && holesMap[nk]) {
        visited.add(nk);
        queue.push([nx, nz]);
      }
    }
  }

  tiles.sort((a, b) => (a.tz - b.tz) || (a.tx - b.tx));
  const size = tiles.length;
  const waterReq = size * WFS_CONFIG.waterPerHole;
  const fishCap = size * WFS_CONFIG.fishPerHole;

  return {
    id: tiles[0].key,
    tiles,
    size,
    water: totalWater,
    waterReq,
    isFull: totalWater >= waterReq,
    fish: totalFish,
    fishCap,
    fedUntil: maxFedUntil,
    fedSec: maxFedSec
  };
}

function getAllPondClusters(holesMap) {
  if (!holesMap) return [];
  const seen = new Set();
  const clusters = [];
  for (const key of Object.keys(holesMap)) {
    if (seen.has(key)) continue;
    const [tx, tz] = key.split(",").map(Number);
    const cl = getPondCluster(holesMap, tx, tz);
    if (cl) {
      for (const t of cl.tiles) seen.add(t.key);
      clusters.push(cl);
    }
  }
  return clusters;
}

// Deterministic Rolling Hills Heightmap (keeps starter 10x10 core & gate/stand flat)
function generateBaseTerrain(seedString) {
  const cols = WFS_CONFIG.gridCols;
  const rows = WFS_CONFIG.gridRows;
  const rng = mulberry32(hashSeed("WFS-TERRAIN-" + String(seedString || "default")));

  const hills = [];
  for (let i = 0; i < 14; i++) {
    hills.push({
      cx: 2 + rng() * (cols - 4),
      cz: 2 + rng() * (rows - 7),
      rx: 2.2 + rng() * 3.4,
      rz: 2.2 + rng() * 3.4,
      peak: 11 + rng() * 19
    });
  }
  hills.push({ cx: 9.5, cz: 25.5, rx: 2.2, rz: 2.2, peak: 14 });
  hills.push({ cx: 23.5, cz: 25.5, rx: 2.4, rz: 2.4, peak: 16 });

  const heights = new Array(cols * rows).fill(0);
  for (let tz = 0; tz < rows; tz++) {
    for (let tx = 0; tx < cols; tx++) {
      const inStarterCore = tx >= 11 && tx <= 20 && tz >= 22 && tz <= 31;
      if (inStarterCore || isTileFixedLandmark(tx, tz)) { heights[tz * cols + tx] = 0; continue; }

      let h = 0;
      for (let i = 0; i < hills.length; i++) {
        const hl = hills[i];
        const dx = (tx - hl.cx) / hl.rx, dz = (tz - hl.cz) / hl.rz;
        const d2 = dx * dx + dz * dz;
        if (d2 < 1.0) {
          const smooth = Math.cos(Math.sqrt(d2) * Math.PI * 0.5);
          h += hl.peak * smooth * smooth;
        }
      }
      const distCoreX = Math.max(0, 11 - tx, tx - 20);
      const distCoreZ = Math.max(0, 22 - tz);
      const blend = Math.min(1, Math.hypot(distCoreX, distCoreZ) / 2.2);
      heights[tz * cols + tx] = Math.round(h * blend * 10) / 10;
    }
  }
  return heights;
}

function getEffectiveTileHeight(baseHeights, flattenedMap, tx, tz) {
  const cols = WFS_CONFIG.gridCols, rows = WFS_CONFIG.gridRows;
  if (tx < 0 || tx >= cols || tz < 0 || tz >= rows) return 0;
  if (flattenedMap && flattenedMap[`${tx},${tz}`]) return 0;
  return baseHeights[tz * cols + tx] || 0;
}

function isTileInLandTier(tx, tz, landLevel) {
  const tier = LAND_TIERS[Math.max(0, Math.min(LAND_TIERS.length - 1, landLevel || 0))];
  return tx >= tier.minX && tx <= tier.maxX && tz >= tier.minZ && tz <= tier.maxZ;
}

globalThis.WFSWorld = {
  WFS_CONFIG,
  SEED_DROP_TABLE,
  TOWN_ZONES,
  LAND_TIERS,
  HOUSE_TIERS,
  STAND_TIERS,
  MATERIALS,
  LICENSES,
  STRUCTURES,
  CROPS,
  ANIMALS,
  FEEDS,
  FISH_SPECIES,
  BAITS,
  TOOLS,
  TRACTOR_CATALOG,
  WARDROBE,
  ALL_PRODUCE,
  FARM_LAYOUT,
  tileToWorld,
  worldToTile,
  isTileInRect,
  getHouseRect,
  getHouseFaucetPos,
  getHouseDoorPos,
  getBuildingSize,
  isTileFixedLandmark,
  getPlacedBuildingRects,
  isTileBlockedByBuilding,
  canPlaceBuilding,
  getPondCluster,
  getAllPondClusters,
  generateBaseTerrain,
  getEffectiveTileHeight,
  isTileInLandTier
};
