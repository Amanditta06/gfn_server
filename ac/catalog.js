// =========================================================================
// ac/catalog.js — ACROSS LANDS Shared World, Mesh-Synced Terrain,
// Collisions (Houses + Interior Furniture), Wardrobe, RPG Items & NPCs
// =========================================================================

export const AC_CONFIG = {
  arenaHalfSize: 850,          // 1700m x 1700m seamless open world
  terrainSegs: 170,            // Exact 10m grid shared by server & 3D mesh
  dayDurationSec: 1440,        // 24 real minutes = 24 in-game hours
  baseCarryWeight: 110,
  affinityRecruitMin: 45,
  affinityRomanceMin: 85,
  maxPartySize: 3,
  coldThresholdNorthZ: -140,
  freezeTickSec: 3.0
};

// ==================== PLAYER & NPC WARDROBE / CUSTOM SKINS ====================
export const WARDROBE_OPTIONS = {
  skins: [
    { id: "fair",   label: "Fair",   hex: "#f3cfb3" },
    { id: "peach",  label: "Peach",  hex: "#e5b58d" },
    { id: "tan",    label: "Tan",    hex: "#cfa074" },
    { id: "olive",  label: "Olive",  hex: "#b88458" },
    { id: "brown",  label: "Brown",  hex: "#8c5b3c" },
    { id: "deep",   label: "Deep",   hex: "#5c3824" }
  ],
  hairs: [
    { id: "raven",   label: "Raven Black", hex: "#1f242c" },
    { id: "chestnut",label: "Chestnut",    hex: "#5a351e" },
    { id: "auburn",  label: "Auburn",      hex: "#9a4321" },
    { id: "blonde",  label: "Nord Blonde", hex: "#d9b45a" },
    { id: "silver",  label: "Frost Silver",hex: "#cbd5e1" },
    { id: "ash",     label: "Ash Gray",    hex: "#5c6470" }
  ],
  hairStyles: [
    { id: "short",  label: "Short Crop" },
    { id: "long",   label: "Long Flowing" },
    { id: "braid",  label: "Nordic Braid" },
    { id: "hooded", label: "Swept Fringe" }
  ],
  eyes: [
    { id: "blue",  label: "Ice Blue",   hex: "#38bdf8" },
    { id: "green", label: "Emerald",    hex: "#22c55e" },
    { id: "amber", label: "Amber Gold", hex: "#d97706" },
    { id: "brown", label: "Dark Brown", hex: "#4a2e1b" },
    { id: "violet",label: "Mystic",     hex: "#a855f7" }
  ],
  shirts: [
    { id: "linen",  label: "Natural Linen",  hex: "#c2b29b" },
    { id: "forest", label: "Ranger Green",   hex: "#2f5d3a" },
    { id: "cobalt", label: "Frosthold Blue", hex: "#2b5280" },
    { id: "crimson",label: "Crimson Tunic",  hex: "#7f232c" },
    { id: "ochre",  label: "Ochre Wool",     hex: "#9e6b2b" },
    { id: "slate",  label: "Charcoal",       hex: "#374151" }
  ],
  pants: [
    { id: "bark",   label: "Dark Leather", hex: "#423024" },
    { id: "slate",  label: "Iron Slate",   hex: "#334155" },
    { id: "moss",   label: "Forest Wool",  hex: "#354a36" },
    { id: "indigo", label: "Deep Indigo",  hex: "#26334d" },
    { id: "sand",   label: "Tanned Hide",  hex: "#6e553b" }
  ]
};

export const DEFAULT_APPEARANCE = {
  skin: "#e5b58d",
  hair: "#5a351e",
  hairStyle: "short",
  eyes: "#38bdf8",
  shirt: "#c2b29b",
  pants: "#423024"
};

export function sanitizeAppearance(raw, fallback = DEFAULT_APPEARANCE) {
  const pickHex = (arr, val, def) => (arr.some((o) => o.hex === val) ? val : def);
  const pickId  = (arr, val, def) => (arr.some((o) => o.id === val) ? val : def);
  const src = raw || {};
  return {
    skin:      pickHex(WARDROBE_OPTIONS.skins,  src.skin,  fallback.skin),
    hair:      pickHex(WARDROBE_OPTIONS.hairs,  src.hair,  fallback.hair),
    hairStyle: pickId(WARDROBE_OPTIONS.hairStyles, src.hairStyle, fallback.hairStyle),
    eyes:      pickHex(WARDROBE_OPTIONS.eyes,   src.eyes,  fallback.eyes),
    shirt:     pickHex(WARDROBE_OPTIONS.shirts, src.shirt, fallback.shirt),
    pants:     pickHex(WARDROBE_OPTIONS.pants,  src.pants, fallback.pants)
  };
}

// ==================== DETERMINISTIC NOISE, ROADS, RIVERS & LANDSCAPE ====================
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

// Medieval Stone Block Road Network
export const ROAD_SEGMENTS = [
  { x1: -40, z1: -640, x2: -10, z2: -260, width: 10 },
  { x1: -10, z1: -260, x2:   0, z2:    0, width: 11 },
  { x1:   0, z1:    0, x2:  25, z2:  320, width: 11 },
  { x1:  25, z1:  320, x2:  15, z2:  620, width: 10 },
  { x1: -600, z1: -45, x2: -280, z2: -15, width: 9.5 },
  { x1: -280, z1: -15, x2:    0, z2:   0, width: 10 },
  { x1:    0, z1:   0, x2:  290, z2:  20, width: 10 },
  { x1:  290, z1:  20, x2:  590, z2: -35, width: 9.5 },
  { x1: -10, z1: -260, x2: -340, z2: -430, width: 9 },
  { x1:  25, z1:  320, x2:  370, z2:  430, width: 9 }
];

function distToSegment(px, pz, x1, z1, x2, z2) {
  const vx = x2 - x1, vz = z2 - z1;
  const wx = px - x1, wz = pz - z1;
  const lenSq = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  return Math.hypot(px - (x1 + vx * t), pz - (z1 + vz * t));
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

export function getRiverCenterX(z) {
  return 210 + Math.sin(z * 0.0085) * 85 + Math.cos(z * 0.0035) * 45;
}

export const WATER_FEATURES = {
  northLake: { x: 225, z: -470, r: 76, waterY: 14.0 },
  waterfall: { x: 215, z: -386, topY: 14.0, bottomY: 0.0, width: 24 },
  southLake: { x: 245, z:  475, r: 94, waterY: 0.0 }
};

// Scenic enclosing hills & small rocky bluffs around roads/villages (horizon blocking!)
const SCENIC_HILLS = [
  // Framing Central Crossroads & roads so you feel surrounded by valleys
  { x: -175, z: -150, r: 95,  h: 28, craggy: true },
  { x:  125, z: -145, r: 85,  h: 24, craggy: true },
  { x: -185, z:  185, r: 100, h: 25, craggy: false },
  { x:  130, z:  185, r: 80,  h: 21, craggy: false },
  { x: -245, z:  355, r: 115, h: 32, craggy: true },
  { x:  420, z:  215, r: 120, h: 36, craggy: true },
  { x: -390, z: -185, r: 125, h: 38, craggy: true },
  { x:  435, z: -200, r: 120, h: 40, craggy: true },
  // Flanking Frosthold North & Oakvale South
  { x: -215, z: -555, r: 110, h: 42, craggy: true },
  { x:  120, z: -595, r: 105, h: 38, craggy: true },
  { x: -195, z:  615, r: 115, h: 34, craggy: true },
  { x:  175, z:  640, r: 105, h: 30, craggy: false },
  // Waterfall cliff shoulders (encloses the waterfall seamlessly — zero water void!)
  { x:  172, z: -388, r: 44,  h: 24, craggy: true },
  { x:  258, z: -388, r: 44,  h: 24, craggy: true }
];

export function sampleWorldTerrain(x, z) {
  const snowFactor = Math.max(0, Math.min(1, (-40 - z) / 220));

  // 1. Base rolling valleys
  let h = 2.6 + (fbm2D(x * 0.0052 + 3.1, z * 0.0052 - 2.4, 21) - 0.42) * 16.0;

  // 2. Enclosing mountain rim (blocks the horizon from every direction!)
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimMountain = Math.max(0, (edgeDist - 545) / 260);
  const nwPeak = Math.max(0, 1 - Math.hypot(x + 460, z + 490) / 280);
  const nePeak = Math.max(0, 1 - Math.hypot(x - 470, z + 470) / 270);
  const sePeak = Math.max(0, 1 - Math.hypot(x - 480, z - 460) / 260);
  const swPeak = Math.max(0, 1 - Math.hypot(x + 470, z - 470) / 260);
  let ridgeFactor = Math.min(1.65, rimMountain * 1.45 + nwPeak * 1.1 + nePeak * 1.1 + sePeak * 1.0 + swPeak * 1.0);

  if (ridgeFactor > 0.02) {
    const crag = fbm2D(x * 0.017, z * 0.017, 77);
    h += Math.pow(ridgeFactor, 1.32) * (42 + crag * 38);
  }

  // 3. Scenic valley hills & cliff bluffs around roads/villages
  for (let i = 0; i < SCENIC_HILLS.length; i++) {
    const sh = SCENIC_HILLS[i];
    const d = Math.hypot(x - sh.x, z - sh.z);
    if (d < sh.r) {
      const u = 1 - d / sh.r;
      const dome = u * u * (3 - 2 * u);
      const rough = sh.craggy ? (0.78 + fbm2D(x * 0.028, z * 0.028, 53 + i) * 0.44) : 1.0;
      h += dome * sh.h * rough;
      if (sh.craggy && dome > 0.42) ridgeFactor = Math.max(ridgeFactor, dome * 0.85);
    }
  }

  // 4. Northern highland plateau & enclosed North Lake basin (waterY = 14.0)
  const nl = WATER_FEATURES.northLake;
  const dNorthLake = Math.hypot(x - nl.x, z - nl.z);
  if (dNorthLake < nl.r + 54) {
    const rimBlend = Math.max(0, Math.min(1, 1 - (dNorthLake - nl.r) / 54));
    const inner = Math.max(0, Math.min(1, (nl.r + 6 - dNorthLake) / 24));
    const targetY = inner > 0 ? (11.2 + (1 - inner) * 5.2) : 16.4;
    h = h * (1 - rimBlend) + targetY * rimBlend;
  }

  // 5. Village terrace grading
  const dFrosthold = Math.hypot(x + 35, z + 490);
  if (dFrosthold < 132) {
    const b = Math.max(0, Math.min(1, 1 - (dFrosthold - 90) / 42));
    h = h * (1 - b) + 6.0 * b;
  }
  const dOakvale = Math.hypot(x - 20, z - 490);
  if (dOakvale < 142) {
    const b = Math.max(0, Math.min(1, 1 - (dOakvale - 100) / 42));
    h = h * (1 - b) + 2.6 * b;
  }

  // 6. Cleanly carved River & South Lake basins (zero void edges!)
  const rx = getRiverCenterX(z);
  const distRiver = Math.abs(x - rx);
  let isWater = false;
  let waterY = 0.0;

  // Waterfall notch connecting North Lake (z = -396) down to river (z = -364)
  if (z >= -402 && z <= -364 && Math.abs(x - WATER_FEATURES.waterfall.x) < 22) {
    const tWf = Math.max(0, Math.min(1, (z - (-402)) / 38));
    const wfY = 13.5 * (1 - tWf) + (-1.5) * tWf;
    const wBlend = Math.max(0, Math.min(1, 1 - (Math.abs(x - WATER_FEATURES.waterfall.x) - 11) / 11));
    h = h * (1 - wBlend) + wfY * wBlend;
    if (Math.abs(x - WATER_FEATURES.waterfall.x) < 12) {
      isWater = true;
      waterY = Math.max(0, 14.0 * (1 - tWf));
    }
  }

  // Main River channel (z = -368 .. 515, waterY = 0.0)
  if (z >= -368 && z <= 515 && distRiver < 28) {
    const bankBlend = Math.max(0, Math.min(1, 1 - (distRiver - 12) / 16));
    const bedY = -2.8;
    h = h * (1 - bankBlend) + bedY * bankBlend;
    if (distRiver < 16) {
      isWater = true;
      waterY = 0.0;
    }
  }

  // South Lake basin (waterY = 0.0)
  const sl = WATER_FEATURES.southLake;
  const dSouthLake = Math.hypot(x - sl.x, z - sl.z);
  if (dSouthLake < sl.r + 32) {
    const b = Math.max(0, Math.min(1, 1 - (dSouthLake - sl.r) / 32));
    const basinY = dSouthLake < sl.r - 4 ? -3.0 : -0.6;
    h = h * (1 - b) + basinY * b;
    if (dSouthLake < sl.r + 2) {
      isWater = true;
      waterY = 0.0;
    }
  }
  if (dNorthLake < nl.r + 2) {
    isWater = true;
    waterY = nl.waterY;
  }

  // 7. Medieval Stone Road grading & river bridges
  const roadDist = getRoadDistance(x, z);
  const onRoad = roadDist <= 0;
  if (roadDist < 10) {
    const rb = Math.max(0, Math.min(1, 1 - Math.max(0, roadDist) / 10));
    const gentle = 2.6 + (fbm2D(x * 0.0024 + 3.1, z * 0.0024 - 2.4, 21) - 0.42) * 11.0;
    const roadBase = z < -360 ? 6.0 : z > 360 ? 2.6 : Math.max(1.8, gentle);
    h = h * (1 - rb * 0.84) + roadBase * (rb * 0.84);
    if (roadDist <= 2.5 && isWater) {
      // Solid stone bridge decking over the river!
      h = waterY + 1.35;
      isWater = false;
    }
  }

  const isRock = ridgeFactor > 0.36 || h > 22;
  const biome = onRoad ? "road" : isWater ? "water" : isRock ? "rock" : snowFactor > 0.52 ? "snow" : "grass";

  return { y: h, biome, snowFactor, isWater, waterY, onRoad, isRock };
}

// ==================== EXACT MESH-SYNCED TERRAIN HEIGHT (ZERO SINKING / ZERO FLOATING!) ====================
// Mirrors Three.js PlaneGeometry(1700, 1700, 170, 170) triangulation identically!
const TERRAIN_GRID_CACHE = new Float32Array((AC_CONFIG.terrainSegs + 1) * (AC_CONFIG.terrainSegs + 1));
let terrainCacheBuilt = false;

function ensureTerrainGridCache() {
  if (terrainCacheBuilt) return;
  const half = AC_CONFIG.arenaHalfSize;
  const segs = AC_CONFIG.terrainSegs;
  const step = (half * 2) / segs;
  const stride = segs + 1;
  for (let iz = 0; iz <= segs; iz++) {
    const vz = -half + iz * step;
    for (let ix = 0; ix <= segs; ix++) {
      const vx = -half + ix * step;
      TERRAIN_GRID_CACHE[iz * stride + ix] = sampleWorldTerrain(vx, vz).y;
    }
  }
  terrainCacheBuilt = true;
}

export function getGroundHeight(x, z) {
  ensureTerrainGridCache();
  const half = AC_CONFIG.arenaHalfSize;
  const segs = AC_CONFIG.terrainSegs;
  const step = (half * 2) / segs;
  const stride = segs + 1;

  const gx = Math.max(0, Math.min(segs - 0.0001, (x + half) / step));
  const gz = Math.max(0, Math.min(segs - 0.0001, (z + half) / step));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;

  const hA = TERRAIN_GRID_CACHE[iz * stride + ix];             // (0,0)
  const hD = TERRAIN_GRID_CACHE[iz * stride + (ix + 1)];       // (1,0)
  const hB = TERRAIN_GRID_CACHE[(iz + 1) * stride + ix];       // (0,1)
  const hC = TERRAIN_GRID_CACHE[(iz + 1) * stride + (ix + 1)]; // (1,1)

  if (u + v <= 1.0) {
    return hA + u * (hD - hA) + v * (hB - hA);
  }
  return hC + (1 - u) * (hB - hC) + (1 - v) * (hD - hC);
}

// ==================== SHARED INTERIOR CHEST POSITION & FULL COLLISIONS ====================
export function getInteriorChestPos(locDef) {
  const w = locDef?.interior?.w || 18;
  const d = locDef?.interior?.d || 15;
  return { x: -w * 0.5 + 2.4, y: 0, z: d * 0.5 - 3.2 };
}

function resolveCircleRotatedBox(px, pz, pr, bx, bz, bw, bd, rotY = 0) {
  const dx = px - bx;
  const dz = pz - bz;
  const c = Math.cos(-rotY);
  const s = Math.sin(-rotY);
  let lx = dx * c - dz * s;
  let lz = dx * s + dz * c;

  const hx = bw * 0.5;
  const hz = bd * 0.5;
  const cx = Math.max(-hx, Math.min(hx, lx));
  const cz = Math.max(-hz, Math.min(hz, lz));

  const rx = lx - cx;
  const rz = lz - cz;
  const distSq = rx * rx + rz * rz;

  if (distSq >= pr * pr) return { x: px, z: pz, hit: false };

  if (distSq > 0.00001) {
    const d = Math.sqrt(distSq);
    const push = pr - d;
    lx += (rx / d) * push;
    lz += (rz / d) * push;
  } else {
    // Center is inside box -> push out along nearest face
    const penX = hx - Math.abs(lx);
    const penZ = hz - Math.abs(lz);
    if (penX < penZ) lx = lx >= 0 ? hx + pr : -hx - pr;
    else lz = lz >= 0 ? hz + pr : -hz - pr;
  }

  const c2 = Math.cos(rotY);
  const s2 = Math.sin(rotY);
  return {
    x: bx + (lx * c2 - lz * s2),
    z: bz + (lx * s2 + lz * c2),
    hit: true
  };
}

export function resolveExteriorCollisions(x, z, playerBuilds = [], radius = 0.65) {
  let rx = x, rz = z;

  // 1. Static Village Houses, Abandoned Manor, Mine & Cave Mounds
  for (let i = 0; i < WORLD_LOCATIONS.length; i++) {
    const loc = WORLD_LOCATIONS[i];
    const bw = (loc.w || 14) + 0.6;
    const bd = (loc.d || 12) + 0.6;
    const res = resolveCircleRotatedBox(rx, rz, radius, loc.x, loc.z, bw, bd, loc.rotY || 0);
    rx = res.x; rz = res.z;
  }

  // 2. Player-Built Structures & Outdoor Furniture
  for (let i = 0; i < playerBuilds.length; i++) {
    const b = playerBuilds[i];
    if (b.instanceId !== "world") continue;
    const rot = b.rotY || 0;

    if (b.kind === "player_house_2f") {
      const res = resolveCircleRotatedBox(rx, rz, radius, b.x, b.z, 14.6, 12.6, rot);
      rx = res.x; rz = res.z;
    } else if (b.kind === "cabin") {
      // Open-front Timber Chalet: 3 solid walls (back -Z, left -X, right +X), open +Z front!
      const c = Math.cos(rot), s = Math.sin(rot);
      const toW = (lx, lz) => ({ x: b.x + lx * c - lz * s, z: b.z + lx * s + lz * c });
      const backW = toW(0, -2.9);
      const leftW = toW(-3.1, 0);
      const rightW = toW(3.1, 0);
      let r1 = resolveCircleRotatedBox(rx, rz, radius, backW.x, backW.z, 6.8, 0.75, rot);
      let r2 = resolveCircleRotatedBox(r1.x, r1.z, radius, leftW.x, leftW.z, 0.75, 6.2, rot);
      let r3 = resolveCircleRotatedBox(r2.x, r2.z, radius, rightW.x, rightW.z, 0.75, 6.2, rot);
      rx = r3.x; rz = r3.z;
    } else if (b.kind === "chest") {
      const res = resolveCircleRotatedBox(rx, rz, radius, b.x, b.z, 1.6, 1.1, rot);
      rx = res.x; rz = res.z;
    } else if (b.kind === "bed") {
      const res = resolveCircleRotatedBox(rx, rz, radius, b.x, b.z, 1.9, 2.7, rot);
      rx = res.x; rz = res.z;
    } else if (b.kind === "campfire") {
      const res = resolveCircleRotatedBox(rx, rz, radius, b.x, b.z, 1.5, 1.5, 0);
      rx = res.x; rz = res.z;
    }
  }

  return { x: rx, z: rz };
}

export function resolveInteriorCollisions(x, y, z, locDef, playerBuilds = [], radius = 0.58) {
  const intDef = locDef?.interior || { w: 18, d: 15, floors: 1, furniture: [] };
  const hw = (intDef.w || 18) * 0.5 - 0.85;
  const hd = (intDef.d || 15) * 0.5 - 0.85;

  let rx = Math.max(-hw, Math.min(hw, x));
  let rz = Math.max(-hd, Math.min(hd, z));

  // 1. Interior Furniture Collisions (floor-aware!)
  const furnDims = {
    hearth:    [3.5, 1.6],
    bed:       [1.9, 2.7],
    table:     [3.3, 1.8],
    anvil:     [2.1, 1.1],
    loom:      [2.7, 1.3],
    workbench: [2.7, 1.3]
  };

  for (const fn of (intDef.furniture || [])) {
    if (fn.kind === "stairs") continue;
    const dims = furnDims[fn.kind];
    if (!dims) continue;
    if (Math.abs((y || 0) - (fn.y || 0)) > 2.2) continue;
    const res = resolveCircleRotatedBox(rx, rz, radius, fn.x, fn.z, dims[0], dims[1], 0);
    rx = res.x; rz = res.z;
  }

  // 2. Built-in Interior Storage Chest (ground floor)
  if ((y || 0) < 2.1) {
    const cp = getInteriorChestPos(locDef);
    const res = resolveCircleRotatedBox(rx, rz, radius, cp.x, cp.z, 1.7, 1.2, 0);
    rx = res.x; rz = res.z;
  }

  // 3. Player-Placed Furniture inside this interior
  const instId = locDef?.id;
  for (let i = 0; i < playerBuilds.length; i++) {
    const b = playerBuilds[i];
    if (b.instanceId !== instId) continue;
    if (Math.abs((y || 0) - (b.y || 0)) > 2.2) continue;
    const bw = b.kind === "bed" ? 1.9 : 1.6;
    const bd = b.kind === "bed" ? 2.7 : 1.2;
    const res = resolveCircleRotatedBox(rx, rz, radius, b.x, b.z, bw, bd, b.rotY || 0);
    rx = res.x; rz = res.z;
  }

  // 4. Second-floor mezzanine safety railing (can only exit loft via stairs!)
  if (intDef.floors >= 2 && (y || 0) >= 3.2) {
    const stairs = (intDef.furniture || []).find((f) => f.kind === "stairs");
    if (stairs) {
      const loftEdgeZ = stairs.z - 1.35;
      const inStairOpening = Math.abs(rx - stairs.x) <= 1.85;
      if (!inStairOpening && rz > loftEdgeZ - radius) {
        rz = loftEdgeZ - radius;
      }
    }
  }

  rx = Math.max(-hw, Math.min(hw, rx));
  rz = Math.max(-hd, Math.min(hd, rz));
  return { x: rx, z: rz };
}

// ==================== RPG ITEMS (WEIGHT, DAMAGE, ARMOR, COLD RESISTANCE) ====================
export const ITEMS = {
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
  { id: "r_campfire", station: "hand", outId: "campfire_kit", count: 1, req: { wood_log: 2 } },
  { id: "r_steak", station: "campfire", outId: "cooked_steak", count: 1, req: { raw_meat: 1 } },
  { id: "r_ingot", station: "forge", outId: "iron_ingot", count: 1, req: { iron_ore: 2 } },
  { id: "r_axe", station: "forge", outId: "woodcutters_axe", count: 1, req: { wood_log: 1, iron_ingot: 1 } },
  { id: "r_pick", station: "forge", outId: "iron_pickaxe", count: 1, req: { wood_log: 1, iron_ingot: 2 } },
  { id: "r_sword", station: "forge", outId: "iron_sword", count: 1, req: { iron_ingot: 2, animal_pelt: 1 } },
  { id: "r_greatsword", station: "forge", outId: "steel_greatsword", count: 1, req: { iron_ingot: 4, silver_ore: 1 } },
  { id: "r_plate", station: "forge", outId: "iron_plate_armor", count: 1, req: { iron_ingot: 5, animal_pelt: 2 } },
  { id: "r_helm", station: "forge", outId: "iron_helm", count: 1, req: { iron_ingot: 2 } },
  { id: "r_greaves", station: "forge", outId: "iron_greaves", count: 1, req: { iron_ingot: 2 } },
  { id: "r_wool_tunic", station: "tailor", outId: "wool_tunic", count: 1, req: { wool_cloth: 2 } },
  { id: "r_leather", station: "tailor", outId: "leather_scout_armor", count: 1, req: { animal_pelt: 3 } },
  { id: "r_parka", station: "tailor", outId: "wolf_pelt_parka", count: 1, req: { animal_pelt: 4, wool_cloth: 1 } },
  { id: "r_hood", station: "tailor", outId: "fur_hood", count: 1, req: { animal_pelt: 2 } },
  { id: "r_boots", station: "tailor", outId: "fur_boots", count: 1, req: { animal_pelt: 2 } },
  { id: "r_tent", station: "tailor", outId: "camping_tent", count: 1, req: { animal_pelt: 3, wood_log: 2 } },
  { id: "r_bow", station: "carpentry", outId: "hunters_bow", count: 1, req: { wood_log: 2, wool_cloth: 1 } },
  { id: "r_chest", station: "carpentry", outId: "wooden_chest", count: 1, req: { wood_log: 3 } },
  { id: "r_bed", station: "carpentry", outId: "oak_bed", count: 1, req: { wood_log: 4, wool_cloth: 2 } },
  { id: "r_cabin", station: "carpentry", outId: "wooden_cabin_kit", count: 1, req: { wood_log: 10, stone_block: 4 } },
  { id: "r_manor", station: "carpentry", outId: "stone_manor_kit", count: 1, req: { wood_log: 18, stone_block: 14, iron_ingot: 4 } }
];

// ==================== VILLAGES, HOUSES (1 & 2 FLOORS), CAVES & MINES ====================
export const WORLD_LOCATIONS = [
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
    x: 16, z: -515, rotY: -0.2,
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
    x: 26, z: -435, rotY: -1.35,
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
    x: 268, z: -362, rotY: -1.1,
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

// ==================== LIVING VILLAGERS WITH UNIQUE CUSTOM SKINS ====================
export const NPC_BLUEPRINTS = [
  {
    id: "npc_torvald",
    name: "Torvald Ironhand",
    profession: "blacksmith",
    profLabel: "Master Blacksmith",
    homeId: "house_fh_smith",
    workX: -66, workZ: -464,
    appearance: { skin: "#cfa074", hair: "#5c6470", hairStyle: "short", eyes: "#d97706", shirt: "#374151", pants: "#334155" },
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
    appearance: { skin: "#f3cfb3", hair: "#d9b45a", hairStyle: "braid", eyes: "#38bdf8", shirt: "#2b5280", pants: "#26334d" },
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
    appearance: { skin: "#b88458", hair: "#5a351e", hairStyle: "hooded", eyes: "#22c55e", shirt: "#2f5d3a", pants: "#423024" },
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
    appearance: { skin: "#f3cfb3", hair: "#9a4321", hairStyle: "long", eyes: "#22c55e", shirt: "#7f232c", pants: "#423024" },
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
    appearance: { skin: "#e5b58d", hair: "#5a351e", hairStyle: "short", eyes: "#4a2e1b", shirt: "#9e6b2b", pants: "#6e553b" },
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
    appearance: { skin: "#f3cfb3", hair: "#9a4321", hairStyle: "braid", eyes: "#a855f7", shirt: "#c2b29b", pants: "#354a36" },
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
    appearance: { skin: "#8c5b3c", hair: "#1f242c", hairStyle: "short", eyes: "#4a2e1b", shirt: "#9e6b2b", pants: "#423024" },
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
    appearance: { skin: "#cfa074", hair: "#1f242c", hairStyle: "long", eyes: "#38bdf8", shirt: "#374151", pants: "#334155" },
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
  let damage = 8;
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
