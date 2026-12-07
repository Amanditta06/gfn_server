// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math (Props & Jets Tiers I–VIII),
// IR & Radar Missiles, Sonic Mach Threshold, 6-Nation Tech Trees & O(1) Cache (Part 1/2)
// =========================================================================

export const HA_CONFIG = {
  mapHalfSize: 3600,         // 7.2km x 7.2km airspace (room for supersonic jets)
  maxCeiling: 3200,          // Expanded ceiling for modern jets (m)
  maxTier: 8,                // Tiers I–IV (Props) & Tiers V–VIII (Early to Modern Jets)
  machSpeed: 285,            // Gameplay Mach 1.0 (~1026 km/h at altitude)
  vaporMinMach: 0.95,        // Prandtl-Glauert condensation cone entry
  vaporMaxMach: 1.07,        // Prandtl-Glauert condensation cone exit
  teamSize: 5,               // 5 vs 5
  queueDurationSec: 120,     // 2 minutes PvP queue before bot backfill
  matchDurationSec: 600,     // 10-minute air battle
  teamTickets: 15,
  basesPerTeam: 4,           // 4 strategic bases per squadron
  baseMaxHp: 650,
  respawnDelaySec: 5.0,
  repairDurationSec: 10.0,   // Stay stopped on friendly runway for 10s to repair & rearm
  ejectHoldSec: 2.0,         // Hold J for 2s to eject
  botModeRewardMult: 0.30,   // Instant Solo vs Bots pays 30% Silver
  bomberSpawnAltOffset: 540,
  interceptorSpawnAltOffset: 290,
  bombGravity: 9.81,
  bombDrag: 0.00018,
  runways: {
    blue: { team: "blue", x: 0, z:  2250, heading: Math.PI, length: 540, width: 68, y: 14 }, // Faces North (-Z)
    red:  { team: "red",  x: 0, z: -2250, heading: 0,       length: 540, width: 68, y: 14 }  // Faces South (+Z)
  }
};

// 4 strategic bases per team positioned along the frontline corridor
export const TEAM_BASES = {
  blue: [
    { id: "b_base_1", name: "Base Alpha",   x: -1200, z: 1300, radius: 46 },
    { id: "b_base_2", name: "Base Bravo",   x:  -400, z: 1460, radius: 46 },
    { id: "b_base_3", name: "Base Charlie", x:   400, z: 1460, radius: 46 },
    { id: "b_base_4", name: "Base Delta",   x:  1200, z: 1300, radius: 46 }
  ],
  red: [
    { id: "r_base_1", name: "Base Alpha",   x: -1200, z: -1300, radius: 46 },
    { id: "r_base_2", name: "Base Bravo",   x:  -400, z: -1460, radius: 46 },
    { id: "r_base_3", name: "Base Charlie", x:   400, z: -1460, radius: 46 },
    { id: "r_base_4", name: "Base Delta",   x:  1200, z: -1300, radius: 46 }
  ]
};

export const NATIONS = [
  { id: "usa",     label: "USA",         flag: "🇺🇸" },
  { id: "germany", label: "Germany",     flag: "🇩🇪" },
  { id: "ussr",    label: "USSR",        flag: "🇷🇺" },
  { id: "britain", label: "Britain",     flag: "🇬🇧" },
  { id: "japan",   label: "Japan",       flag: "🇯🇵" },
  { id: "china",   label: "China",       flag: "🇨🇳" }
];

export const CLASSES = [
  { id: "fighter",     label: "Fighters",        short: "FTR" },
  { id: "interceptor", label: "Interceptors",    short: "INT" },
  { id: "bomber",      label: "Attack / Bomber", short: "BMB" }
];

export const TIER_ROMAN = {
  1: "I", 2: "II", 3: "III", 4: "IV",
  5: "V", 6: "VI", 7: "VII", 8: "VIII"
};

// ==================== MISSILE DEFINITIONS (IR HEAT-SEEKING & RADAR-GUIDED) ====================
export const MISSILE_TYPES = {
  ir_early: {
    id: "ir_early", name: "Early IR (Rear-Aspect)", guidance: "ir", allAspect: false,
    maxRange: 1450, lockConeCos: 0.945, lockTimeSec: 1.55,
    speed: 440, turnRate: 2.35, lifeSec: 7.5, damage: 255, blastRadius: 15, flareResist: 0.12
  },
  ir_mid: {
    id: "ir_mid", name: "Improved IR Missile", guidance: "ir", allAspect: false,
    maxRange: 1950, lockConeCos: 0.930, lockTimeSec: 1.20,
    speed: 520, turnRate: 3.45, lifeSec: 8.5, damage: 295, blastRadius: 16, flareResist: 0.28
  },
  ir_modern: {
    id: "ir_modern", name: "All-Aspect IR Missile", guidance: "ir", allAspect: true,
    maxRange: 2500, lockConeCos: 0.905, lockTimeSec: 0.85,
    speed: 610, turnRate: 5.10, lifeSec: 9.5, damage: 340, blastRadius: 18, flareResist: 0.48
  },
  radar_sarh: {
    id: "radar_sarh", name: "Radar SARH Missile", guidance: "radar", allAspect: true,
    maxRange: 3000, lockConeCos: 0.890, lockTimeSec: 1.35,
    speed: 620, turnRate: 3.65, lifeSec: 11.5, damage: 350, blastRadius: 19, chaffResist: 0.35
  },
  radar_modern: {
    id: "radar_modern", name: "Active Radar Fox-3", guidance: "radar", allAspect: true,
    maxRange: 3800, lockConeCos: 0.855, lockTimeSec: 0.90,
    speed: 720, turnRate: 5.40, lifeSec: 13.0, damage: 390, blastRadius: 21, chaffResist: 0.52
  }
};

// ==================== 10 HISTORICAL MAPS (5 BIOMES x FLAT / MOUNTAINOUS) ====================
export const MAPS = {
  kursk_fields: {
    id: "kursk_fields", name: "Kursk Farmlands", region: "Eastern Front",
    biome: "fields", mountainous: false, waterLevel: null, seed: 11.3,
    skyColor: 0x7cb8e4, fogColor: 0x9ec8e6, fogDensity: 0.00020, sunColor: 0xfffbeb,
    waterColor: 0x2563eb, radarBg: "#122216",
    desc: "Flat steppe patchwork of wheat fields, plowed earth, meadows & dirt roads."
  },
  ardennes_hills: {
    id: "ardennes_hills", name: "Ardennes Highlands", region: "Western Front",
    biome: "fields", mountainous: true, waterLevel: null, seed: 27.9,
    skyColor: 0x75a6cf, fogColor: 0x9cb9cf, fogDensity: 0.00021, sunColor: 0xfff5d6,
    waterColor: 0x1d4ed8, radarBg: "#122218",
    desc: "Rolling forest ridges, deep valleys, winding supply roads & highland farms."
  },
  normandy_coast: {
    id: "normandy_coast", name: "Normandy Coast", region: "English Channel",
    biome: "coast", mountainous: false, waterLevel: 7.5, seed: 41.7,
    skyColor: 0x79b2dc, fogColor: 0xa2c6e0, fogDensity: 0.00020, sunColor: 0xfff7e2,
    waterColor: 0x1c5d8c, radarBg: "#0d1f2a",
    desc: "Bocage farmlands, coastal roads, sandy landing beaches & Channel sea."
  },
  norway_fjords: {
    id: "norway_fjords", name: "Norway Fjords", region: "North Sea",
    biome: "coast", mountainous: true, waterLevel: 7.5, seed: 58.2,
    skyColor: 0x6f9ec4, fogColor: 0x9bb7cf, fogDensity: 0.00022, sunColor: 0xeef6ff,
    waterColor: 0x14456b, radarBg: "#0b1b28",
    desc: "Steep rocky fjord cliffs plunging into icy coastal waters & offshore islands."
  },
  midway_atoll: {
    id: "midway_atoll", name: "Midway Atoll", region: "Central Pacific",
    biome: "ocean", mountainous: false, waterLevel: 8.0, seed: 73.4,
    skyColor: 0x5caee8, fogColor: 0x8cc9f0, fogDensity: 0.00018, sunColor: 0xfffdf0,
    waterColor: 0x0e5c8a, radarBg: "#071a2b",
    desc: "Vast blue Pacific ocean with flat coral atolls & opposing airbase islands."
  },
  guadalcanal_peaks: {
    id: "guadalcanal_peaks", name: "Guadalcanal Peaks", region: "Solomon Islands",
    biome: "ocean", mountainous: true, waterLevel: 8.0, seed: 89.6,
    skyColor: 0x66b3e3, fogColor: 0x94c7e6, fogDensity: 0.00020, sunColor: 0xfff7db,
    waterColor: 0x0f547d, radarBg: "#081c29",
    desc: "Jungle volcanic islands rising sharply from the Pacific between opposing airbases."
  },
  el_alamein: {
    id: "el_alamein", name: "El Alamein", region: "North Africa",
    biome: "desert", mountainous: false, waterLevel: null, seed: 104.5,
    skyColor: 0x8ec5e8, fogColor: 0xd9c6a3, fogDensity: 0.00020, sunColor: 0xfff1c4,
    waterColor: 0x1d4ed8, radarBg: "#241d11",
    desc: "Sun-baked Egyptian desert flats, sweeping dunes, convoy tracks & dry salt pans."
  },
  kasserine_pass: {
    id: "kasserine_pass", name: "Kasserine Pass", region: "Tunisia",
    biome: "desert", mountainous: true, waterLevel: null, seed: 121.8,
    skyColor: 0x89bee0, fogColor: 0xd4be9b, fogDensity: 0.00021, sunColor: 0xffecc2,
    waterColor: 0x1d4ed8, radarBg: "#261b12",
    desc: "Towering desert mesas, rocky canyons, sand corridors & mountain supply roads."
  },
  karelia_tundra: {
    id: "karelia_tundra", name: "Karelia Tundra", region: "Arctic Front",
    biome: "arctic", mountainous: false, waterLevel: 7.5, seed: 139.2,
    skyColor: 0x9cb8d1, fogColor: 0xc2d4e3, fogDensity: 0.00021, sunColor: 0xf0f7ff,
    waterColor: 0x1b435e, radarBg: "#13202b",
    desc: "Snow-covered plains, dark pine tundra, icy frozen sea inlets & cleared winter roads."
  },
  narvik_arctic: {
    id: "narvik_arctic", name: "Narvik Alps", region: "Arctic Norway",
    biome: "arctic", mountainous: true, waterLevel: 7.5, seed: 157.1,
    skyColor: 0x92b0cc, fogColor: 0xbdcfe0, fogDensity: 0.00022, sunColor: 0xedf6ff,
    waterColor: 0x153952, radarBg: "#101d29",
    desc: "Jagged glacial peaks, deep snow valleys & frigid Arctic channels."
  }
};

export const MAP_LIST = Object.values(MAPS);

export function getMapDef(mapId) {
  return MAPS[mapId] || MAPS.kursk_fields;
}

// ==================== DETERMINISTIC MULTI-BIOME TERRAIN + O(1) HEIGHT CACHE ====================
function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function noise2D(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, seed = 0) {
  return (
    noise2D(x + seed, z - seed * 0.7) * 0.56 +
    noise2D(x * 2.13 - seed * 0.4, z * 2.13 + seed * 1.1) * 0.29 +
    noise2D(x * 4.41 + seed * 1.3, z * 4.41 - seed * 0.5) * 0.15
  );
}

function smoothstep01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: x / l, y: y / l, z: z / l };
}

export const OCEAN_ISLANDS = [
  { x: -1150, z:  -520, r: 440, hFlat: 24, hPeak: 215 },
  { x:  1180, z:   460, r: 470, hFlat: 26, hPeak: 235 },
  { x:   -80, z:    80, r: 390, hFlat: 22, hPeak: 190 },
  { x: -1250, z:  1020, r: 350, hFlat: 20, hPeak: 155 },
  { x:  1240, z: -1080, r: 360, hFlat: 20, hPeak: 165 },
  { x:   720, z:  -120, r: 240, hFlat: 17, hPeak: 115 }
];

export function getRunwayAt(x, z, padX = 0, padZ = 0) {
  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    if (
      Math.abs(x - rw.x) <= rw.width * 0.5 + padX &&
      Math.abs(z - rw.z) <= rw.length * 0.5 + padZ
    ) {
      return rw;
    }
  }
  return null;
}

export function sampleRoadMask(x, z, mapId = "kursk_fields") {
  const m = getMapDef(mapId);
  if (m.biome === "ocean") return 0;

  const nsCenter = -420 + Math.sin(z * 0.0014 + m.seed * 0.1) * 190 + Math.cos(z * 0.0006) * 90;
  const dNS = Math.abs(x - nsCenter);

  const ewCenter = 120 + Math.sin(x * 0.0013 - m.seed * 0.2) * 210;
  const dEW = Math.abs(z - ewCenter);

  const dSpurB = (x < 40 && x > nsCenter - 40) ? Math.abs(z - 2250) : 9999;
  const dSpurR = (x < 40 && x > nsCenter - 40) ? Math.abs(z + 2250) : 9999;

  const diagCenter = -x * 0.52 + 480 + Math.sin(x * 0.0018) * 140;
  const dDiag = Math.abs(z - diagCenter);

  const dMin = Math.min(dNS, dEW, dSpurB, dSpurR, dDiag * 1.15);
  if (dMin < 18) return 1.0;
  if (dMin < 32) return 1.0 - (dMin - 18) / 14;
  return 0;
}

function computeRawTerrainHeight(x, z, mapId) {
  const m = getMapDef(mapId);
  const s = m.seed || 11.3;
  const nLow = fbm2D(x * 0.00055, z * 0.00055, s);
  const nMid = noise2D(x * 0.0018 + s, z * 0.0018 - s);
  const ridgeRaw = 1 - Math.abs(noise2D(x * 0.00085 - s * 0.5, z * 0.00085 + s * 0.3) * 2 - 1);
  const ridge = ridgeRaw * ridgeRaw;

  let h = 14;

  if (m.biome === "ocean") {
    h = 2.0 + nLow * 3.0;
    for (const isl of OCEAN_ISLANDS) {
      const dist = Math.hypot(x - isl.x, z - isl.z);
      const jitter = (nMid - 0.5) * isl.r * 0.36;
      const effR = isl.r + jitter;
      if (dist < effR) {
        const t = 1 - dist / effR;
        const sm = smoothstep01(t);
        const peakH = m.mountainous
          ? (11 + Math.pow(sm, 1.35) * isl.hPeak * (0.78 + 0.35 * ridge))
          : (11 + sm * isl.hFlat);
        h = Math.max(h, peakH);
      }
    }
    for (const key of ["blue", "red"]) {
      const rw = HA_CONFIG.runways[key];
      const dx = Math.max(0, Math.abs(x - rw.x) - 140);
      const dz = Math.max(0, Math.abs(z - rw.z) - 360);
      const dist = Math.hypot(dx, dz) + (nMid - 0.5) * 85;
      if (dist < 320) {
        const sm = smoothstep01(1 - dist / 320);
        h = Math.max(h, 2 + sm * 15);
      }
    }
    for (const team of ["blue", "red"]) {
      for (const b of TEAM_BASES[team]) {
        const d = Math.hypot(x - b.x, z - b.z);
        if (d < 130) {
          const sm = smoothstep01(1 - d / 130);
          h = Math.max(h, 2 + sm * 13);
        }
      }
    }
  }
  else if (m.biome === "coast") {
    const coastX = 560 + Math.sin(z * 0.0011 + s) * 280 + (nLow - 0.5) * 440;
    const inland = coastX - x;
    if (inland > 0) {
      const landFactor = smoothstep01(inland / 360);
      h = m.mountainous
        ? (7.5 + landFactor * (22 + nLow * 58 + ridge * 175))
        : (7.5 + landFactor * (14 + nLow * 26 + nMid * 9));
    } else {
      const seaDepth = smoothstep01((-inland) / 280);
      h = 7.5 - seaDepth * 5.8;
      for (const [ix, iz, ir] of [[1750, -680, 380], [1620, 820, 340]]) {
        const d = Math.hypot(x - ix, z - iz) + (nMid - 0.5) * 90;
        if (d < ir) {
          const sm = smoothstep01(1 - d / ir);
          h = Math.max(h, 6 + sm * (m.mountainous ? 128 : 22));
        }
      }
    }
  }
  else if (m.biome === "desert") {
    if (m.mountainous) {
      const rawH = 12 + nLow * 52 + ridge * 185;
      h = rawH > 72 ? 72 + Math.floor((rawH - 72) / 26) * 24 + (rawH - 72) % 26 * 0.35 : rawH;
    } else {
      const dune = Math.sin(x * 0.0055 + z * 0.0032 + nLow * 4.0) * 5.5;
      h = 13 + nLow * 18 + dune;
    }
  }
  else if (m.biome === "arctic") {
    const fjordX = 940 + Math.sin(z * 0.0014 + s) * 340 + (nLow - 0.5) * 380;
    const inland = fjordX - x;
    if (inland > 0) {
      const lf = smoothstep01(inland / 290);
      h = m.mountainous
        ? (7.5 + lf * (18 + nLow * 52 + Math.pow(ridge, 1.15) * 215))
        : (7.5 + lf * (10 + nLow * 24 + nMid * 8));
    } else {
      h = 7.5 - smoothstep01((-inland) / 220) * 5.2;
    }
  }
  else {
    h = m.mountainous
      ? (14 + nLow * 54 + ridge * 170 + nMid * 12)
      : (12 + nLow * 22 + nMid * 7);
  }

  if (m.biome !== "ocean") {
    const edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge > 2800) {
      const t = smoothstep01((edge - 2800) / 800);
      const isSeaSide = (m.biome === "coast" || m.biome === "arctic") && x > 700;
      if (!isSeaSide) h += t * (m.mountainous ? 135 : 68);
    }
  }

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 85));
    const dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 105));
    const dist = Math.hypot(dx, dz);
    if (dist < 280) {
      const smooth = smoothstep01(1 - dist / 280);
      h = h * (1 - smooth) + rw.y * smooth;
    }

    for (const b of TEAM_BASES[key]) {
      const bd = Math.hypot(x - b.x, z - b.z);
      if (bd < 110) {
        const bGround = Math.max(12, h);
        const sm = smoothstep01(1 - bd / 110);
        h = h * (1 - sm) + bGround * sm;
      }
    }
  }

  return Math.max(1.5, h);
}

const GRID_SEGS = 128;
const GRID_DIM  = GRID_SEGS + 1;
const HEIGHT_GRIDS = new Map();

function getHeightGrid(mapId) {
  const id = MAPS[mapId] ? mapId : "kursk_fields";
  let grid = HEIGHT_GRIDS.get(id);
  if (grid) return grid;

  grid = new Float32Array(GRID_DIM * GRID_DIM);
  const half = HA_CONFIG.mapHalfSize;
  const step = (half * 2) / GRID_SEGS;

  for (let gz = 0; gz < GRID_DIM; gz++) {
    const wz = -half + gz * step;
    const rowOff = gz * GRID_DIM;
    for (let gx = 0; gx < GRID_DIM; gx++) {
      const wx = -half + gx * step;
      grid[rowOff + gx] = computeRawTerrainHeight(wx, wz, id);
    }
  }
  HEIGHT_GRIDS.set(id, grid);
  return grid;
}

export function sampleTerrainHeight(x, z, mapId = "kursk_fields") {
  const grid = getHeightGrid(mapId);
  const half = HA_CONFIG.mapHalfSize;
  const invFull = GRID_SEGS / (half * 2);

  const fx = clamp((x + half) * invFull, 0, GRID_SEGS - 0.0001);
  const fz = clamp((z + half) * invFull, 0, GRID_SEGS - 0.0001);

  const ix = fx | 0;
  const iz = fz | 0;
  const tx = fx - ix;
  const tz = fz - iz;

  const r0 = iz * GRID_DIM + ix;
  const r1 = r0 + GRID_DIM;
  const h00 = grid[r0];
  const h10 = grid[r0 + 1];
  const h01 = grid[r1];
  const h11 = grid[r1 + 1];

  const a = h00 + (h10 - h00) * tx;
  const b = h01 + (h11 - h01) * tx;
  return a + (b - a) * tz;
}

export function isWaterAt(x, z, mapId = "kursk_fields") {
  const m = getMapDef(mapId);
  if (m.waterLevel === null || m.waterLevel === undefined) return false;
  if (getRunwayAt(x, z, 12, 18)) return false;
  return sampleTerrainHeight(x, z, mapId) <= m.waterLevel + 0.15;
}

export function sampleSurfaceHeight(x, z, mapId = "kursk_fields") {
  const m = getMapDef(mapId);
  const h = sampleTerrainHeight(x, z, mapId);
  if (m.waterLevel !== null && m.waterLevel !== undefined) {
    return Math.max(h, m.waterLevel);
  }
  return h;
}

// ==================== BALLISTIC BOMB TRAJECTORY SOLVER (INERTIA + GRAVITY) ====================
export function computeBombImpactPoint(startX, startY, startZ, vx, vy, vz, mapId = "kursk_fields", drag = HA_CONFIG.bombDrag, grav = HA_CONFIG.bombGravity) {
  let x = startX, y = startY, z = startZ;
  let bvx = vx, bvy = vy, bvz = vz;
  const dt = 0.05;
  let flightTime = 0;

  for (let i = 0; i < 400; i++) {
    const spd = Math.hypot(bvx, bvy, bvz);
    if (spd > 0.1 && drag > 0) {
      const f = Math.max(0, 1 - drag * spd * dt);
      bvx *= f; bvy *= f; bvz *= f;
    }
    bvy -= grav * dt;
    const nx = x + bvx * dt;
    const ny = y + bvy * dt;
    const nz = z + bvz * dt;
    flightTime += dt;

    const surfY = sampleSurfaceHeight(nx, nz, mapId);
    if (ny <= surfY) {
      const denom = Math.max(0.001, (y - ny));
      const frac = clamp((y - surfY) / denom, 0, 1);
      return {
        x: x + (nx - x) * frac,
        y: surfY,
        z: z + (nz - z) * frac,
        time: Math.max(0.05, flightTime - dt * (1 - frac))
      };
    }
    x = nx; y = ny; z = nz;
  }

  return { x, y: sampleSurfaceHeight(x, z, mapId), z, time: flightTime };
}

// ==================== PURE-JS QUATERNION & 3D FLIGHT MATH ====================
export function quatIdentity() {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatNormalize(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

export function quatMultiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}

export function quatFromAxisAngle(ax, ay, az, angle) {
  const half = angle * 0.5;
  const s = Math.sin(half);
  const len = Math.hypot(ax, ay, az) || 1;
  return { x: (ax / len) * s, y: (ay / len) * s, z: (az / len) * s, w: Math.cos(half) };
}

export function quatFromHeading(yaw) {
  return quatFromAxisAngle(0, 1, 0, yaw);
}

export function quatRotateVec(q, vx, vy, vz) {
  const ix =  q.w * vx + q.y * vz - q.z * vy;
  const iy =  q.w * vy + q.z * vx - q.x * vz;
  const iz =  q.w * vz + q.x * vy - q.y * vx;
  const iw = -q.x * vx - q.y * vy - q.z * vz;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  };
}

export function getPlaneBasis(q) {
  const fwd  = quatRotateVec(q, 0, 0, 1);
  const up   = quatRotateVec(q, 0, 1, 0);
  const left = quatRotateVec(q, 1, 0, 0);
  return { fwd, up, left };
}

export function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// ==================== SHARED FLIGHT KINEMATICS (PROPS & EARLY-TO-MODERN JETS) ====================
export function stepFlightKinematics(plane, def, inp, dt, mapId, clientPredict = false) {
  const basis = getPlaneBasis(plane.q);
  const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };

  const engineRatio = clamp(parts.engine / 100, 0, 1);
  const engineDead = parts.engine <= 0;
  const isUnconscious = (plane.glocTimer || 0) > 0;
  const isJet = Boolean(def.isJet);

  const targetThrottle = engineDead
    ? 0
    : isUnconscious
      ? plane.throttle
      : clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);

  // Early jets (Tier V) have noticeably sluggish turbine spool-up; modern jets spool crisply
  const upSpool = def.spoolUp || (isJet ? (def.tier === 5 ? 0.34 : def.tier === 6 ? 0.52 : 0.78) : 0.68);
  const dnSpool = isJet ? 0.75 : 0.92;
  const spoolRate = targetThrottle > plane.throttle ? upSpool : dnSpool;
  plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

  const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
  const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
  const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
  const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));

  const engineMult = engineDead ? 0 : (0.28 + 0.72 * engineRatio);

  const wingIntegrity = clamp((parts.wingL + parts.wingR) / 200, 0.25, 1.0);
  const effStallSpeed = def.stallSpeed / Math.sqrt(Math.max(0.45, wingIntegrity));

  // 1. G-FORCE PHYSIOLOGY (Gradual G-tolerance scaling by aircraft Tier within the nation)
  const rawG = plane.onGround
    ? 1.0
    : clamp(basis.up.y + (fwdSpeed * plane.angVel.p) / 9.81, -6.8, 12.5);
  plane.gForce = (plane.gForce ?? 1.0) + (rawG - (plane.gForce ?? 1.0)) * Math.min(1, 8.5 * dt);

  const tierStep = clamp((def.tier || 1) - 1, 0, 7); // 0 (Tier I) -> 7 (Tier VIII)
  const gOnset = 4.2 + tierStep * 0.45;            // 4.2 G (T-I) up to 7.35 G (T-VIII)
  const negOnset = -(1.6 + tierStep * 0.25);        // -1.6 G (T-I) up to -3.35 G (T-VIII)
  const gRateScale = clamp(1.0 - tierStep * 0.09, 0.34, 1.0);
  const gRecScale = 1.0 + tierStep * 0.16;
  const glocDurScale = clamp(1.0 - tierStep * 0.08, 0.44, 1.0);

  if (plane.onGround || plane.isBot) {
    plane.gBlack = Math.max(0, (plane.gBlack || 0) - 0.55 * gRecScale * dt);
    plane.gRed   = Math.max(0, (plane.gRed || 0) - 0.55 * gRecScale * dt);
    plane.glocTimer = 0;
    plane.peakG = 1.0;
  } else if (plane.glocTimer > 0) {
    plane.glocTimer = Math.max(0, plane.glocTimer - dt);
    plane.gBlack = 1.0;
    plane.gRed = Math.max(0, (plane.gRed || 0) - 0.35 * gRecScale * dt);
    if (plane.glocTimer <= 0) {
      plane.gBlack = clamp(0.92 - tierStep * 0.04, 0.62, 0.92);
      plane.peakG = 1.0;
    }
  } else {
    if (plane.gForce > gOnset) {
      const excessG = plane.gForce - gOnset;
      plane.peakG = Math.max(plane.peakG || gOnset, plane.gForce);
      const blackRate = (0.080 + excessG * 0.085 + Math.max(0, excessG - 3.0) * 0.045) * gRateScale;
      plane.gBlack = clamp((plane.gBlack || 0) + blackRate * dt, 0, 1);

      if (plane.gBlack >= 1.0) {
        const rawGloc = clamp(1.0 + Math.max(0, plane.peakG - (gOnset + 1.0)) * 0.20, 1.0, 2.0);
        plane.glocTimer = clamp(rawGloc * glocDurScale, 0.45, 2.0);
      }
    } else if (plane.gForce < gOnset - 0.6) {
      const recRate = (0.20 + clamp((gOnset - 0.6 - plane.gForce) * 0.055, 0, 0.24)) * gRecScale;
      plane.gBlack = Math.max(0, (plane.gBlack || 0) - recRate * dt);
      if (plane.gBlack < 0.08) plane.peakG = 1.0;
    }

    if (plane.gForce < negOnset) {
      const negExcess = negOnset - plane.gForce;
      const redRate = (0.11 + negExcess * 0.14) * gRateScale;
      plane.gRed = clamp((plane.gRed || 0) + redRate * dt, 0, 1);
    } else if (plane.gForce > negOnset + 0.6) {
      const redRec = (0.20 + clamp((plane.gForce - (negOnset + 0.6)) * 0.055, 0, 0.20)) * gRecScale;
      plane.gRed = Math.max(0, (plane.gRed || 0) - redRec * dt);
    }
  }

  const gCtrlMult = (plane.glocTimer || 0) > 0
    ? 0.0
    : Math.min(1.0 - (plane.gBlack || 0) * 0.75, 1.0 - (plane.gRed || 0) * 0.50);

  // 2. PROGRESSIVE STALL & DIVE RECOVERY
  if (plane.onGround) {
    plane.stalling = 0;
    plane.manualRollBlend = 0;
  } else {
    const noseDown = basis.fwd.y < -0.10;
    const speedStallTarget = clamp((effStallSpeed * 1.12 - fwdSpeed) / (effStallSpeed * 0.62), 0, 1);
    const aoaStallTarget = (Math.abs(aoa) > 0.64 && fwdSpeed < effStallSpeed * 1.32)
      ? clamp((Math.abs(aoa) - 0.64) / 0.36, 0, 0.75)
      : 0;
    let targetStall = Math.max(speedStallTarget, aoaStallTarget);

    if (noseDown && fwdSpeed >= effStallSpeed * 0.82 && Math.abs(aoa) < 0.56) {
      targetStall *= 0.22;
    }

    if (targetStall > plane.stalling) {
      const onsetRate = (noseDown ? 0.35 : 0.72) * dt;
      plane.stalling = clamp(plane.stalling + Math.min(targetStall - plane.stalling, onsetRate), 0, 1);
    } else {
      const excess = Math.max(0, (fwdSpeed - effStallSpeed * 0.85) / Math.max(10, effStallSpeed));
      const recRate = (1.30 + excess * 2.1 + (noseDown ? 0.65 : 0)) * dt;
      plane.stalling = clamp(plane.stalling - Math.min(plane.stalling - targetStall, recRate), 0, 1);
    }
  }

  // 3. MOUSE-AIM TURN BANK + ORGANIC A/D ROLL PRIORITY
  const aimDir = normalize3(
    Number.isFinite(inp.aimX) ? inp.aimX : basis.fwd.x,
    Number.isFinite(inp.aimY) ? inp.aimY : basis.fwd.y,
    Number.isFinite(inp.aimZ) ? inp.aimZ : basis.fwd.z
  );

  const localAimX = dot3(aimDir, basis.left);
  const localAimY = dot3(aimDir, basis.up);
  const localAimZ = dot3(aimDir, basis.fwd);

  const manualRoll = clamp(Number.isFinite(inp.rollInput) ? inp.rollInput : 0, -1, 1);

  let pitchCmd = 0;
  let yawCmd   = 0;
  let rollCmd  = 0;

  if ((plane.glocTimer || 0) <= 0) {
    if (Math.abs(manualRoll) > 0.05) {
      rollCmd = manualRoll;
      plane.manualRollBlend = clamp((plane.manualRollBlend || 0) + 5.5 * dt, 0, 1);
    }

    if (!inp.freeLook) {
      pitchCmd = clamp(localAimY * 2.55, -1, 1);
      yawCmd   = clamp(-localAimX * 1.45, -1, 1);

      if (localAimZ < 0) {
        const bankPull = clamp(0.42 + Math.abs(localAimY) * 0.58, 0.45, 0.88);
        pitchCmd = localAimY >= -0.25 ? bankPull : -0.68;
      }

      if (Math.abs(manualRoll) <= 0.05 && !plane.onGround) {
        const tx = aimDir.x - basis.fwd.x * localAimZ;
        const ty = aimDir.y - basis.fwd.y * localAimZ;
        const tz = aimDir.z - basis.fwd.z * localAimZ;
        const tMag = Math.hypot(tx, ty, tz);

        const manualDecay = 0.28 + smoothstep(0.42, 0.90, tMag) * 0.48;
        plane.manualRollBlend = Math.max(0, (plane.manualRollBlend || 0) - manualDecay * dt);

        const turnFactor = smoothstep(0.11, 0.44, tMag);
        const turnAssistScale = 1 - plane.manualRollBlend * 0.86;

        let turnRollCmd = 0;
        if (turnFactor > 0.001 && tMag > 1e-4) {
          const tnx = tx / tMag;
          const tny = ty / tMag;
          const tnz = tz / tMag;
          const turnUp = normalize3(tnx * 2.15, 0.26 + tny * 1.65, tnz * 2.15);
          const rollErr = Math.atan2(-dot3(turnUp, basis.left), dot3(turnUp, basis.up));
          turnRollCmd = clamp(rollErr * 2.35, -1.0, 1.0) * turnFactor * turnAssistScale;
        }

        const levelErr = Math.atan2(-basis.left.y, basis.up.y);
        const levelScale = (1 - turnFactor) * (1 - plane.manualRollBlend * 0.92);
        const levelRollCmd = clamp(levelErr * 0.095, -0.095, 0.095) * levelScale;

        rollCmd = clamp(turnRollCmd + levelRollCmd, -1.0, 1.0);
      }
    } else if (Math.abs(manualRoll) <= 0.05) {
      plane.manualRollBlend = Math.max(0, (plane.manualRollBlend || 0) - 0.25 * dt);
    }
  }

  // 4. PART DAMAGE AUTHORITY & CONTROL RESPONSE
  const tailRatio = clamp(parts.tail / 100, 0, 1);
  const yawPartMult   = parts.tail <= 0 ? 0.0 : (0.20 + 0.80 * tailRatio);
  const pitchPartMult = parts.tail <= 0 ? 0.28 : (0.45 + 0.55 * tailRatio);
  const rollPartMult  = 0.35 + 0.65 * wingIntegrity;

  const speedRatio = fwdSpeed / effStallSpeed;
  const ctrlAuth = plane.onGround
    ? clamp(fwdSpeed / def.takeoffSpeed, 0.18, 0.90)
    : clamp(Math.pow(Math.max(0.18, speedRatio), 1.10), 0.18, 1.08) * (1 - plane.stalling * 0.52);

  const highSpeedStiff = speed > def.maxSpeed * 0.82
    ? clamp(1 - (speed - def.maxSpeed * 0.82) / (def.diveMaxSpeed * 1.25), def.tier >= 8 ? 0.68 : 0.54, 1.0)
    : 1.0;

  const maxGCap = def.tier >= 8 ? 11.2 : def.tier >= 7 ? 10.4 : 9.8;
  const maxAeroPitch = plane.onGround
    ? def.pitchRate
    : Math.max(0.46, (maxGCap * 9.81) / Math.max(24, fwdSpeed));

  let targetP = clamp(
    pitchCmd * (def.pitchRate * 0.78) * ctrlAuth * highSpeedStiff * pitchPartMult * gCtrlMult,
    -maxAeroPitch * 0.65,
    maxAeroPitch
  );
  let targetR = rollCmd * (def.rollRate * 1.08) * ctrlAuth * highSpeedStiff * rollPartMult * gCtrlMult;
  let targetY = yawCmd  * (def.yawRate  * 0.84) * ctrlAuth * yawPartMult * gCtrlMult;

  if (!plane.onGround) {
    const wingImbalance = (parts.wingL - parts.wingR) / 100;
    if (Math.abs(wingImbalance) > 0.05) {
      const flowScale = clamp(fwdSpeed / def.stallSpeed, 0.35, 1.6);
      targetR += wingImbalance * 1.55 * flowScale;
      targetY += wingImbalance * 0.22 * flowScale;
    }
  }

  if (plane.onGround) {
    targetR = clamp(-basis.left.y * 3.5, -1, 1);
    if (fwdSpeed < def.takeoffSpeed * 0.72) targetP = Math.min(targetP, 0);
    targetY = clamp(-localAimX * 1.25, -0.7, 0.7) * clamp(speed / 12, 0.1, 1.0) * Math.max(0.25, yawPartMult);
  } else if (plane.stalling > 0.05) {
    const sCurve = Math.pow(plane.stalling, 1.85);
    const diveAlign = clamp(1 + basis.fwd.y * 1.25, 0.15, 1.25);
    targetP -= sCurve * 0.95 * diveAlign;
    if (plane.stalling > 0.38) {
      const deepStall = (plane.stalling - 0.38) / 0.62;
      const biasSign = parts.wingL < parts.wingR - 15 ? -1 : parts.wingR < parts.wingL - 15 ? 1 : (plane.stallDropSign || 1);
      targetR += biasSign * (deepStall * deepStall) * 1.35 * diveAlign;
      targetY += biasSign * (deepStall * deepStall) * 0.35 * diveAlign;
    }
  }

  const gRespScale = (plane.glocTimer || 0) > 0 ? 0.32 : (0.45 + 0.55 * gCtrlMult);
  const rotResp = clamp(6.0 - (def.mass / (isJet ? 7200 : 3400)), 3.1, 5.6) * gRespScale;
  const rotBlend = 1 - Math.exp(-rotResp * dt);
  plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
  plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
  plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

  const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
  const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
  const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
  plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

  const nb = getPlaneBasis(plane.q);

  // 5. LIFT, THRUST (PROP vs TURBOJET / AFTERBURNER), DRAG & INERTIA
  const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
  const airDensity = Math.max(0.28, 1 - altRatio * (isJet ? 0.44 : 0.62));

  // Props get extra static thrust at low speeds; early jets are weak at low speed and shine at speed
  const staticBoost = isJet
    ? (def.tier === 5 ? (0.84 + 0.20 * clamp(fwdSpeed / def.maxSpeed, 0, 1)) : 1.0)
    : (1.0 + 0.42 * clamp(1 - fwdSpeed / (def.takeoffSpeed * 1.25), 0, 1));
  const afterburnerBoost = (def.afterburner && plane.throttle > 0.88)
    ? (1.0 + ((plane.throttle - 0.88) / 0.12) * 0.28)
    : 1.0;

  const thrustAcc = (def.maxThrust / def.mass) * plane.throttle * engineMult * staticBoost * afterburnerBoost * (isJet ? (0.62 + 0.38 * airDensity) : (0.45 + 0.55 * airDensity));
  let ax = nb.fwd.x * thrustAcc;
  let ay = nb.fwd.y * thrustAcc - 9.81;
  let az = nb.fwd.z * thrustAcc;

  const stallLiftMult = 1 - Math.pow(plane.stalling, 1.35) * 0.64;
  const speedSupport = clamp(Math.pow(fwdSpeed / (effStallSpeed * 1.02), 2), 0, 1.08);
  const baseLift = 9.81 * speedSupport * wingIntegrity * airDensity * stallLiftMult;

  const dynQ = Math.pow(fwdSpeed / (def.stallSpeed * 1.15), 2);
  const aoaCl = Math.abs(aoa) <= 0.48
    ? (aoa * 3.05)
    : Math.sign(aoa) * Math.max(0.24, 1.46 - (Math.abs(aoa) - 0.48) * 2.2);
  const maneuverLift = 9.81 * dynQ * def.liftCoeff * wingIntegrity * airDensity * stallLiftMult * aoaCl;
  const liftAcc = clamp(baseLift + maneuverLift, -28, isJet ? 56 : 42);

  if (!plane.onGround || fwdSpeed > def.takeoffSpeed * 0.85) {
    ax += nb.up.x * liftAcc;
    ay += nb.up.y * liftAcc;
    az += nb.up.z * liftAcc;
  }

  const gearDrag = (!plane.onGround && plane.gearRetractable && plane.gearDown && !plane.gearBroken) ? 0.00028 : 0;
  const damageDrag = 1 + (1 - wingIntegrity) * 0.45 + (1 - tailRatio) * 0.15;
  const turnLoad = Math.abs(plane.angVel.p) + Math.abs(plane.angVel.y) * 0.45;
  // Subtle transonic wave drag bump around Mach 1.0 (smaller on modern supersonic jets)
  const mach = speed / HA_CONFIG.machSpeed;
  const waveDrag = (mach > 0.90 && mach < 1.12)
    ? (1 + (1 - Math.abs(mach - 1.0) / 0.12) * (def.tier >= 7 ? 0.12 : 0.34))
    : 1.0;

  const dragAcc = ((def.dragCoeff + gearDrag) * speed * speed * airDensity * damageDrag * waveDrag) + (turnLoad * speed * 0.082);
  if (speed > 0.2) {
    ax -= (plane.vx / speed) * dragAcc;
    ay -= (plane.vy / speed) * dragAcc;
    az -= (plane.vz / speed) * dragAcc;
  }

  plane.vx += ax * dt;
  plane.vy += ay * dt;
  plane.vz += az * dt;

  if (!plane.onGround && speed > 4) {
    const alignRate = (def.inertiaLerp * 0.96) * airDensity * (1 - plane.stalling * 0.68) * clamp(fwdSpeed / def.stallSpeed, 0.35, 1.25);
    const alignBlend = clamp(alignRate * dt, 0, 0.44);
    const curSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
    plane.vx += (nb.fwd.x * curSpd - plane.vx) * alignBlend;
    plane.vy += (nb.fwd.y * curSpd - plane.vy) * alignBlend;
    plane.vz += (nb.fwd.z * curSpd - plane.vz) * alignBlend;
  }

  const finalSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
  if (finalSpd > def.diveMaxSpeed) {
    const s = def.diveMaxSpeed / finalSpd;
    plane.vx *= s; plane.vy *= s; plane.vz *= s;
  }

  plane.x += plane.vx * dt;
  plane.y += plane.vy * dt;
  plane.z += plane.vz * dt;

  const lim = HA_CONFIG.mapHalfSize - 120;
  if (Math.abs(plane.x) > lim) { plane.x = clamp(plane.x, -lim, lim); plane.vx *= -0.4; }
  if (Math.abs(plane.z) > lim) { plane.z = clamp(plane.z, -lim, lim); plane.vz *= -0.4; }
  if (plane.y > HA_CONFIG.maxCeiling) {
    plane.y = HA_CONFIG.maxCeiling;
    if (plane.vy > 0) plane.vy *= 0.3;
  }

  // 6. SURFACE / WATER / RUNWAY ROLL & LIFTOFF
  const surfaceY = sampleSurfaceHeight(plane.x, plane.z, mapId);
  const overWater = isWaterAt(plane.x, plane.z, mapId);
  if (overWater && plane.y <= surfaceY + 1.55) {
    plane.y = surfaceY;
    if (clientPredict) { plane.vy = 0; }
    return { hitWater: true, surfaceY };
  }

  const groundY = sampleTerrainHeight(plane.x, plane.z, mapId);
  const bellyY = groundY + 1.85;
  const rw = getRunwayAt(plane.x, plane.z, 8, 16);

  if (plane.y <= bellyY) {
    const sinkRate = -plane.vy;
    const upright = nb.up.y;
    const nosePitch = nb.fwd.y;

    if (!plane.onGround) {
      if (clientPredict) {
        plane.y = bellyY;
        if (plane.vy < 0) plane.vy = 0;
      }
      return { touchedDown: true, bellyY, rw, sinkRate, upright, nosePitch, finalSpd };
    }

    plane.y = bellyY;
    if (plane.vy < 0) plane.vy = 0;

    const flatHeading = Math.atan2(nb.fwd.x, nb.fwd.z);
    const restPitch = (plane.gearBroken || !plane.gearDown) ? 0.0 : (def.groundPitch || 0);
    const tailLiftFrac = clamp((fwdSpeed - def.takeoffSpeed * 0.32) / Math.max(8, def.takeoffSpeed * 0.45), 0, 1);
    const minGroundPitch = restPitch * (1 - tailLiftFrac);
    const maxGroundPitch = Math.max(restPitch + 0.06, 0.28);

    const curPitch = Math.asin(clamp(nosePitch, -0.95, 0.95));
    const desiredGroundPitch = tailLiftFrac < 0.25
      ? restPitch
      : clamp(curPitch, minGroundPitch - 0.02, maxGroundPitch);
    const smoothPitch = curPitch + (desiredGroundPitch - curPitch) * Math.min(1, 7.5 * dt);

    plane.q = quatNormalize(
      quatMultiply(quatFromHeading(flatHeading), quatFromAxisAngle(1, 0, 0, -smoothPitch))
    );

    const horizSpd = Math.hypot(plane.vx, plane.vz);
    const braking = plane.throttle < 0.14;
    const decel = (plane.gearBroken || !plane.gearDown)
      ? 11.5
      : rw
        ? (braking ? (isJet ? 14.0 : 8.2) : 0.22)
        : (braking ? 12.5 : 1.35);

    if (horizSpd > 0.05) {
      const newSpd = Math.max(0, horizSpd - decel * dt);
      const ratio = newSpd / horizSpd;
      plane.vx *= ratio;
      plane.vz *= ratio;
    } else if (braking || engineDead) {
      plane.vx = 0;
      plane.vz = 0;
    }

    const postHoriz = Math.hypot(plane.vx, plane.vz);
    if (postHoriz > 0.5 && !plane.gearBroken && plane.gearDown) {
      const hx = Math.sin(flatHeading);
      const hz = Math.cos(flatHeading);
      const steerBlend = Math.min(1, 5.5 * dt);
      plane.vx += (hx * postHoriz - plane.vx) * steerBlend;
      plane.vz += (hz * postHoriz - plane.vz) * steerBlend;
    }

    let liftedOff = false;
    if (!plane.gearBroken && plane.gearDown && !engineDead && postHoriz >= def.takeoffSpeed * 0.96 && (pitchCmd > 0.06 || postHoriz >= def.takeoffSpeed * 1.10)) {
      plane.onGround = false;
      plane.landStatus = "air";
      plane.vy = Math.max(plane.vy, isJet ? 6.2 : 4.4);
      plane.y = bellyY + 0.65;
      liftedOff = true;
    }

    return { onGroundRoll: true, rw, postHoriz, liftedOff, bellyY };
  }

  if (plane.onGround && plane.y > bellyY + 1.2) {
    plane.onGround = false;
    plane.landStatus = "air";
    return { liftedOff: true };
  }

  return {};
}
// ==================== TECH TREE AIRCRAFT BUILDER (228 AIRCRAFT • 6 NATIONS • TIERS I–VIII) ====================
// Each nation has:
//   - Fighter line:     2 T1 Free + 2 T2 + T3 + T4 (Props) + T5 Early Jet + T6 Swept + T7 Supersonic + T8 Modern
//   - Interceptor line: 2 T1 Free + 2 T2 + T3 + T4 (Props) + T5 Early Jet + T6 Swept + T7 Supersonic + T8 Modern
//   - Bomber/Atk line:  2 T1 Free + 2 T2 + T3 + T4 (Props) + T5 Early Jet + T6 Jet Bmb + T7 Supersonic Strike + T8 Modern Strike
//   - Premium side col: 1 Premium per Tier (I through VIII) — unlocked automatically on DEV account

const CLASS_BASE_STATS = {
  fighter: {
    //             T1      T2      T3      T4      T5(Early) T6(Swept) T7(Super) T8(Modern)
    mass:      [  720,   2750,   3450,   4100,     5400,     7100,    10800,    15800],
    thrust:    [ 4600,  15600,  20200,  25800,    25500,    51000,   106000,   212000],
    maxSpd:    [   65,    105,    119,    133,      164,      232,      322,      386],
    diveSpd:   [   98,    154,    176,    194,      226,      305,      400,      465],
    stallSpd:  [   22,     35,     39,     42,       52,       60,       68,       64],
    pitch:     [ 1.86,   1.50,   1.38,   1.42,     1.16,     1.28,     1.36,     1.64],
    roll:      [ 2.28,   2.10,   2.35,   2.36,     2.05,     2.42,     2.65,     3.10],
    yaw:       [ 0.94,   0.76,   0.70,   0.72,     0.60,     0.66,     0.70,     0.86],
    lift:      [ 1.60,   1.30,   1.20,   1.24,     1.08,     1.16,     1.22,     1.42],
    drag:      [0.00120, 0.00072, 0.00062, 0.00053, 0.000180, 0.000138, 0.000124, 0.000116],
    inertia:   [  4.9,   3.45,   3.10,   3.10,     2.55,     2.75,     2.95,     3.55],
    hp:        [  115,    180,    210,    225,      235,      265,      310,      365],
    dmg:       [   12,     24,     36,     40,       44,       48,       52,       58],
    fireRate:  [ 11.2,    9.8,    8.4,    9.6,      9.8,     11.2,     13.0,     15.0],
    muzzle:    [  395,    460,    480,    505,      545,      590,      650,      720],
    spread:    [0.014,  0.013,  0.011,  0.011,    0.011,    0.010,    0.009,    0.008],
    ammo:      [  580,    520,    440,    540,      480,      520,      560,      620]
  },
  interceptor: {
    mass:      [  860,   3500,   4500,   5350,     6200,     8400,    12800,    18500],
    thrust:    [ 5600,  19800,  27200,  33600,    31500,    64000,   138000,   262000],
    maxSpd:    [   71,    112,    125,    138,      174,      248,      345,      412],
    diveSpd:   [  108,    168,    188,    206,      242,      322,      425,      490],
    stallSpd:  [   25,     40,     43,     46,       56,       64,       74,       70],
    pitch:     [ 1.56,   1.24,   1.20,   1.18,     1.02,     1.12,     1.18,     1.44],
    roll:      [ 2.12,   2.18,   2.26,   2.14,     1.95,     2.32,     2.52,     2.88],
    yaw:       [ 0.82,   0.66,   0.64,   0.60,     0.54,     0.58,     0.62,     0.76],
    lift:      [ 1.42,   1.14,   1.12,   1.06,     0.98,     1.04,     1.10,     1.28],
    drag:      [0.00108, 0.00063, 0.00057, 0.00049, 0.000168, 0.000130, 0.000116, 0.000108],
    inertia:   [  4.2,   2.85,   2.60,   2.35,     2.25,     2.45,     2.60,     3.15],
    hp:        [  135,    215,    255,    295,      285,      315,      365,      425],
    dmg:       [   16,     34,     44,     54,       56,       60,       64,       70],
    fireRate:  [  9.8,    7.8,    7.6,    7.2,      8.2,      9.4,     11.4,     13.4],
    muzzle:    [  410,    475,    495,    515,      560,      610,      670,      740],
    spread:    [0.013,  0.012,  0.011,  0.010,    0.010,    0.009,    0.009,    0.008],
    ammo:      [  520,    420,    400,    440,      420,      460,      520,      580]
  },
  bomber: {
    mass:      [ 1450,   5600,   8200,  12200,    13800,    17500,    21500,    26500],
    thrust:    [ 8400,  26500,  38500,  56000,    54000,   102000,   182000,   295000],
    maxSpd:    [   58,     88,    100,    112,      146,      208,      298,      352],
    diveSpd:   [   88,    132,    148,    162,      205,      275,      365,      425],
    stallSpd:  [   23,     36,     40,     44,       54,       62,       70,       68],
    pitch:     [ 1.14,   0.90,   0.80,   0.72,     0.78,     0.86,     0.96,     1.14],
    roll:      [ 1.36,   1.18,   1.05,   0.92,     1.12,     1.34,     1.65,     1.98],
    yaw:       [ 0.64,   0.54,   0.48,   0.44,     0.46,     0.50,     0.54,     0.64],
    lift:      [ 1.55,   1.24,   1.18,   1.12,     1.04,     1.08,     1.12,     1.24],
    drag:      [0.00138, 0.00088, 0.00078, 0.00068, 0.000188, 0.000152, 0.000136, 0.000126],
    inertia:   [  3.4,   2.25,   1.95,   1.70,     1.85,     2.05,     2.25,     2.65],
    hp:        [  185,    325,    420,    540,      470,      510,      540,      600],
    dmg:       [   14,     36,     46,     26,       46,       52,       58,       64],
    fireRate:  [  8.5,    6.0,    5.6,    6.5,      7.6,      8.8,     10.4,     12.2],
    muzzle:    [  390,    455,    465,    470,      540,      580,      640,      700],
    spread:    [0.016,  0.014,  0.014,  0.015,    0.013,    0.012,    0.011,    0.010],
    ammo:      [  480,    320,    280,    220,      340,      380,      440,      500]
  }
};

// Escalating XP, Silver & Repair tables per tree step (steps 0–1 are free T1 starters; steps 6–9 are Jets T5–T8!)
const TREE_XP_COST     = [0, 0, 1200, 2300, 4400, 8600, 16500, 31000, 58000, 105000];
const TREE_PRICE       = [0, 0, 1450, 2600, 4600, 7800, 14500, 26000, 46000,  78000];
const TREE_REPAIR_COST = [0, 0,  210,  340,  580,  940,  1480,  2200,  3250,   4600];

const TIER_XP_MULT     = { 1: 1.00, 2: 1.32, 3: 1.68, 4: 2.15, 5: 2.75, 6: 3.45, 7: 4.30, 8: 5.25 };
const TIER_SILVER_MULT = { 1: 1.00, 2: 1.35, 3: 1.75, 4: 2.25, 5: 2.85, 6: 3.55, 7: 4.45, 8: 5.50 };
const PREMIUM_USD      = { 1: 4.99, 2: 9.99, 3: 19.99, 4: 29.99, 5: 39.99, 6: 49.99, 7: 59.99, 8: 69.99 };
const PREMIUM_REPAIR   = { 1: 110,  2: 180,  3: 290,   4: 440,   5: 680,   6: 1020,  7: 1480,  8: 2100 };

function buildGunnersForBomber(tier, heavyBomber, isJet) {
  // Modern supersonic strike jets (Tier 7+) rely on speed, missiles & flares instead of manned tail turrets
  if (isJet && tier >= 7) return [];
  const gDmg  = tier === 1 ? 10 : tier === 2 ? 15 : tier === 3 ? 21 : tier === 4 ? 28 : 30;
  const gRate = tier === 1 ? 6.5 : tier === 2 ? 7.8 : tier === 3 ? 8.8 : 9.8;
  const gRange = 460 + Math.min(4, tier) * 75;
  const turrets = [
    { name: "Rear Gunner", pos: [0, 0.55, -2.2], arc: "rear", damage: gDmg, fireRate: gRate, muzzleSpeed: 470, range: gRange }
  ];
  if (!isJet && (tier >= 2 || heavyBomber)) {
    turrets.push(
      { name: "Dorsal Turret", pos: [0, 1.05, -0.4], arc: "dorsal", damage: gDmg, fireRate: gRate, muzzleSpeed: 480, range: gRange }
    );
  }
  if (!isJet && heavyBomber && tier >= 3) {
    turrets.push(
      { name: "Ventral Turret", pos: [0, -0.95, -0.6], arc: "ventral", damage: gDmg, fireRate: gRate, muzzleSpeed: 480, range: gRange }
    );
  }
  return turrets;
}

function defaultMissilesForAircraft(roleClass, tier, cfg) {
  let irType = cfg.irMissileType !== undefined ? cfg.irMissileType : null;
  let irCount = cfg.irMissileCount !== undefined ? cfg.irMissileCount : 0;
  let radarType = cfg.radarMissileType !== undefined ? cfg.radarMissileType : null;
  let radarCount = cfg.radarMissileCount !== undefined ? cfg.radarMissileCount : 0;
  let flares = cfg.flares !== undefined ? cfg.flares : 0;

  if (tier === 6 && cfg.irMissileType === undefined && roleClass !== "bomber") {
    irType = "ir_early";
    irCount = roleClass === "interceptor" ? 2 : 2;
    flares = cfg.flares !== undefined ? cfg.flares : 10;
  } else if (tier === 7) {
    if (cfg.irMissileType === undefined) {
      irType = "ir_mid";
      irCount = roleClass === "bomber" ? 2 : 2;
    }
    if (cfg.radarMissileType === undefined && roleClass !== "bomber") {
      radarType = "radar_sarh";
      radarCount = roleClass === "interceptor" ? 4 : 2;
    }
    if (cfg.flares === undefined) flares = roleClass === "bomber" ? 24 : 28;
  } else if (tier >= 8) {
    if (cfg.irMissileType === undefined) {
      irType = "ir_modern";
      irCount = roleClass === "bomber" ? 2 : 4;
    }
    if (cfg.radarMissileType === undefined) {
      radarType = "radar_modern";
      radarCount = roleClass === "interceptor" ? 6 : roleClass === "fighter" ? 4 : 2;
    }
    if (cfg.flares === undefined) flares = 48;
  }

  return { irMissileType: irType, irMissileCount: irCount, radarMissileType: radarType, radarMissileCount: radarCount, flares };
}

function makeAircraft(cfg) {
  const roleClass = cfg.roleClass || "fighter";
  const tier = cfg.tier || 1;
  const tIdx = clamp(tier - 1, 0, 7);
  const b = CLASS_BASE_STATS[roleClass];
  const isStarter = Boolean(cfg.starter);
  const isPremium = Boolean(cfg.premium);
  const isBomber = roleClass === "bomber";
  const isJet = cfg.isJet !== undefined ? Boolean(cfg.isJet) : tier >= 5;
  const afterburner = cfg.afterburner !== undefined ? Boolean(cfg.afterburner) : (isJet && tier >= 7);
  const isHeavyBomber = cfg.shape === "heavy_bomber" || cfg.shape === "twin_bomber";

  const spdM = cfg.spdM || 1.0;
  const agiM = cfg.agiM || 1.0;
  const hpM  = cfg.hpM  || 1.0;
  const dmgM = cfg.dmgM || 1.0;

  const maxSpeed     = Math.round(b.maxSpd[tIdx] * spdM);
  const diveMaxSpeed = Math.round(b.diveSpd[tIdx] * spdM);
  const stallSpeed   = Math.round(b.stallSpd[tIdx] * (cfg.stallM || 1.0));
  const takeoffSpeed = Math.round(stallSpeed * 1.12);
  const mass         = Math.round(b.mass[tIdx] * (cfg.massM || 1.0));
  const maxThrust    = Math.round(b.thrust[tIdx] * spdM * (cfg.massM || 1.0));
  const maxHp        = Math.round(b.hp[tIdx] * hpM);

  const hasFrontGuns = cfg.hasFrontGuns !== undefined
    ? Boolean(cfg.hasFrontGuns)
    : (isJet ? !(isBomber && tier <= 6 && !cfg.forceFrontGuns) : !(isHeavyBomber && tier >= 3 && !cfg.forceFrontGuns));

  const defaultOffsets = !hasFrontGuns
    ? []
    : isJet
      ? [[-0.45, -0.15, 3.2], [0.45, -0.15, 3.2]]
      : cfg.shape === "twin_engine" || cfg.shape === "twin_bomber"
        ? [[-0.35, 0.05, 2.5], [0.35, 0.05, 2.5]]
        : tier === 1
          ? [[-0.40, 0.36, 2.1], [0.40, 0.36, 2.1]]
          : [[-1.9, -0.05, 1.3], [1.9, -0.05, 1.3]];

  const bombCount = isBomber
    ? (cfg.bombCount || (tier === 1 ? 4 : tier === 2 ? 6 : tier === 3 ? 10 : tier === 4 ? 14 : tier === 5 ? 6 : tier === 6 ? 10 : tier === 7 ? 12 : 16))
    : (cfg.bombCount || 0);
  const bombDamage = isBomber
    ? (cfg.bombDamage || (tier === 1 ? 120 : tier === 2 ? 175 : tier === 3 ? 230 : tier === 4 ? 290 : tier === 5 ? 260 : tier === 6 ? 310 : tier === 7 ? 360 : 420))
    : (cfg.bombDamage || 0);
  const bombRadius = isBomber ? (32 + Math.min(5, tier) * 5) : 0;

  const gunners = isBomber && !cfg.noGunners
    ? buildGunnersForBomber(tier, isHeavyBomber, isJet)
    : (cfg.gunners || []);

  const msl = defaultMissilesForAircraft(roleClass, tier, cfg);

  const stepIdx = cfg.stepIdx || 0;
  const xpCost = isPremium ? 0 : (cfg.xpCost !== undefined ? cfg.xpCost : TREE_XP_COST[stepIdx]);
  const price  = isPremium ? 0 : (cfg.price  !== undefined ? cfg.price  : TREE_PRICE[stepIdx]);
  const repairCost = isStarter
    ? 0
    : isPremium
      ? PREMIUM_REPAIR[tier]
      : (cfg.repairCost !== undefined ? cfg.repairCost : Math.round(TREE_REPAIR_COST[stepIdx] * (isBomber ? 1.15 : 1.0)));

  const xpMult     = Number(((TIER_XP_MULT[tier] || 1) * (isPremium ? 1.85 : 1.0)).toFixed(2));
  const silverMult = Number(((TIER_SILVER_MULT[tier] || 1) * (isPremium ? 1.80 : 1.0)).toFixed(2));

  const eraByTier = {
    1: (cfg.shape === "biplane" || cfg.shape === "triplane") ? "Interwar / WWI Prop" : "Early Prop",
    2: "Early WWII",
    3: "Mid WWII",
    4: "Late WWII",
    5: "1st-Gen Early Jet",
    6: "Transonic Swept Jet",
    7: "Supersonic Cold War",
    8: "Modern 4.5 / 5th Gen"
  };

  const defaultShape =
    tier >= 8 ? (isBomber ? "jet_bomber" : "jet_modern") :
    tier === 7 ? (isBomber ? "jet_bomber" : "jet_supersonic") :
    tier === 6 ? (isBomber ? "jet_bomber" : "jet_swept") :
    tier === 5 ? (isBomber ? "jet_bomber" : "jet_early") :
    tier === 1 ? "biplane" :
    isBomber ? "twin_bomber" : "monoplane";

  const shape = cfg.shape || defaultShape;
  const isJetGround = isJet || shape === "twin_engine";

  return {
    id: cfg.id,
    name: cfg.name,
    nation: cfg.nation,
    roleClass,
    treeCol: isPremium ? "premium" : roleClass,
    tier,
    stepIdx,
    starter: isStarter,
    premium: isPremium,
    isJet,
    afterburner,
    spoolUp: cfg.spoolUp || (isJet ? (tier === 5 ? 0.32 : tier === 6 ? 0.52 : tier === 7 ? 0.78 : 1.05) : 0.68),
    realPriceUsd: isPremium ? PREMIUM_USD[tier] : 0,
    prevId: cfg.prevId || null,
    xpCost,
    price,
    repairCost,
    xpMult,
    silverMult,
    era: cfg.era || eraByTier[tier],
    role: cfg.role || (roleClass === "fighter" ? (isJet ? "Jet Fighter" : "Air Superiority Fighter") : roleClass === "interceptor" ? (isJet ? "Supersonic Interceptor" : "High-Altitude Interceptor") : (isJet ? "Jet Strike Bomber" : "Tactical Bomber / Attacker")),
    shape,
    colorBase: cfg.colorBase || (isJet ? "#64748b" : "#576574"),
    colorAccent: cfg.colorAccent || "#eab308",
    groundPitch: cfg.groundPitch !== undefined ? cfg.groundPitch : (isJetGround ? 0.02 : 0.19),
    mass,
    maxThrust,
    maxSpeed,
    diveMaxSpeed,
    stallSpeed,
    takeoffSpeed,
    pitchRate: Number((b.pitch[tIdx] * agiM).toFixed(2)),
    rollRate:  Number((b.roll[tIdx] * (cfg.rollM || agiM)).toFixed(2)),
    yawRate:   Number((b.yaw[tIdx] * agiM).toFixed(2)),
    liftCoeff: Number((b.lift[tIdx] * (cfg.liftM || 1.0)).toFixed(2)),
    dragCoeff: b.drag[tIdx],
    inertiaLerp: b.inertia[tIdx],
    maxHp,
    hasFrontGuns,
    weaponName: cfg.weaponName || (hasFrontGuns ? (isJet ? (tier >= 7 ? "20mm/30mm Rotary Cannon" : "4x 20mm Jet Cannons") : (tier >= 3 ? "2x 20mm + 2x 12.7mm" : "4x 7.7mm MG")) : "Defensive Turrets / Bombs"),
    gunOffsets: cfg.gunOffsets || defaultOffsets,
    damage: hasFrontGuns ? Math.round(b.dmg[tIdx] * dmgM) : 0,
    fireRate: hasFrontGuns ? Number((b.fireRate[tIdx] * (cfg.roFM || 1.0)).toFixed(1)) : 0,
    muzzleSpeed: Math.round(b.muzzle[tIdx]),
    spread: b.spread[tIdx],
    ammo: hasFrontGuns ? Math.round(b.ammo[tIdx] * (cfg.ammoM || 1.0)) : 0,
    bombCount,
    bombDamage,
    bombRadius,
    bombDropInterval: isJet ? 0.18 : isHeavyBomber ? 0.24 : 0.30,
    gunners,
    ...msl,
    pros: cfg.pros || (isJet ? (tier === 5 ? "First-gen jet speed • High dive energy" : tier >= 7 ? "Supersonic afterburner • IR & Radar Missiles • Flares/Chaff" : "Swept-wing transonic speed • Early IR missiles") : isBomber ? "High-altitude airspawn • Heavy base bomb load" : "Responsive prop agility"),
    cons: cfg.cons || (isJet && tier === 5 ? "Very sluggish early turbine acceleration • Bleeds speed in turns" : isJet ? "High stall speed • Expensive high-tech repair cost" : "Slower than jet-era aircraft")
  };
}

// Wire 10 steps per line: [T1, T1, T2, T2, T3, T4, T5, T6, T7, T8] + 8 Premiums (1 per Tier I–VIII)
function registerNationTree(store, nation, palette, lines, premiums) {
  const tiers = [1, 1, 2, 2, 3, 4, 5, 6, 7, 8];
  for (const roleClass of ["fighter", "interceptor", "bomber"]) {
    const entries = lines[roleClass] || [];
    let prevId = null;
    entries.forEach((e, idx) => {
      const tier = tiers[idx] || 8;
      const isStarter = idx < 2;
      const isJet = tier >= 5;
      const obj = makeAircraft({
        ...e,
        nation,
        roleClass,
        tier,
        stepIdx: idx,
        starter: isStarter,
        premium: false,
        prevId: idx >= 2 ? prevId : null,
        colorBase: e.colorBase || (isJet ? (palette.jetBase || "#64748b") : (palette[roleClass] || palette.base)),
        colorAccent: e.colorAccent || (isJet ? (palette.jetAccent || "#38bdf8") : palette.accent)
      });
      store[obj.id] = obj;
      prevId = obj.id;
    });
  }

  (premiums || []).forEach((p, idx) => {
    const tier = p.tier || (idx + 1);
    const obj = makeAircraft({
      ...p,
      nation,
      tier,
      starter: false,
      premium: true,
      prevId: null,
      colorBase: p.colorBase || (tier >= 5 ? "#475569" : palette.premiumBase),
      colorAccent: p.colorAccent || palette.premiumAccent
    });
    store[obj.id] = obj;
  });
}

export const AIRCRAFT = {};

// ==================== 1. USA TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "usa", {
  fighter: "#54634f", interceptor: "#5d6975", bomber: "#4b5a46", accent: "#dc2626",
  jetBase: "#94a3b8", jetAccent: "#2563eb", premiumBase: "#b8c4d0", premiumAccent: "#f59e0b"
}, {
  fighter: [
    { id: "usa_p26_peashooter", name: "P-26A Peashooter", shape: "monoplane", agiM: 1.05, weaponName: "2x 7.62mm Browning" },
    { id: "usa_f3f2",           name: "F3F-2 Flying Barrel", shape: "biplane", agiM: 1.08, spdM: 0.96, weaponName: "1x 12.7mm + 1x 7.62mm" },
    { id: "p40e_warhawk",       name: "P-40E Warhawk", shape: "monoplane_angular", hpM: 1.15, spdM: 1.02, agiM: 0.92, weaponName: "6x 12.7mm .50 Cal" },
    { id: "usa_f4f_wildcat",    name: "F4F-4 Wildcat", shape: "heavy_monoplane", hpM: 1.18, agiM: 0.98, weaponName: "6x 12.7mm .50 Cal" },
    { id: "usa_f4u1d_corsair",  name: "F4U-1D Corsair", shape: "heavy_monoplane", spdM: 1.05, hpM: 1.10, weaponName: "6x 12.7mm M2 .50 Cal" },
    { id: "p51d_mustang",       name: "P-51D Mustang", shape: "monoplane_angular", colorBase: "#cbd5e1", spdM: 1.06, rollM: 1.08, weaponName: "6x 12.7mm M2 Late" },
    { id: "usa_p80a_star",      name: "P-80A Shooting Star", shape: "jet_early", spdM: 0.96, spoolUp: 0.30, weaponName: "6x 12.7mm M2 Browning", role: "1st-Gen Early Jet" },
    { id: "usa_f86f_sabre",     name: "F-86F-25 Sabre", shape: "jet_swept", colorBase: "#cbd5e1", agiM: 1.08, weaponName: "6x 12.7mm M3 + 2x AIM-9B", role: "Korean War Swept Fighter" },
    { id: "usa_f4e_phantom",    name: "F-4E Phantom II", shape: "jet_supersonic", colorBase: "#7c858e", hpM: 1.12, weaponName: "20mm M61 Vulcan + AIM-9J/AIM-7E", role: "Supersonic Missile Fighter" },
    { id: "usa_f22_raptor",     name: "F-22A Raptor", shape: "jet_modern", colorBase: "#64748b", colorAccent: "#94a3b8", spdM: 1.05, agiM: 1.12, weaponName: "20mm Vulcan + AIM-9X/AIM-120", role: "5th-Gen Stealth Air Superiority" }
  ],
  interceptor: [
    { id: "usa_p36a_hawk",      name: "P-36A Hawk", shape: "monoplane", spdM: 1.02, weaponName: "1x 12.7mm + 1x 7.62mm" },
    { id: "usa_f2a_buffalo",    name: "F2A-1 Buffalo", shape: "heavy_monoplane", agiM: 1.04, weaponName: "2x 12.7mm Browning" },
    { id: "usa_p39n_airacobra", name: "P-39N Airacobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm M4 + 4x 7.62mm" },
    { id: "usa_p38g_lightning", name: "P-38G Lightning", shape: "twin_engine", groundPitch: 0.02, spdM: 1.04, weaponName: "1x 20mm + 4x 12.7mm" },
    { id: "usa_p63a_kingcobra", name: "P-63A Kingcobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.15, spdM: 1.03, weaponName: "1x 37mm M10 + 4x 12.7mm" },
    { id: "p47_thunderbolt",    name: "P-47D Jug", shape: "heavy_monoplane", colorBase: "#717c89", hpM: 1.14, spdM: 1.02, weaponName: "8x 12.7mm .50 Cal HMG" },
    { id: "usa_f84b_thunder",   name: "F-84B Thunderjet", shape: "jet_early", spdM: 1.00, spoolUp: 0.32, weaponName: "6x 12.7mm M3", role: "Early Straight-Wing Jet" },
    { id: "usa_f9f8_cougar",    name: "F9F-8 Cougar", shape: "jet_swept", colorBase: "#334155", weaponName: "4x 20mm M3 + 2x AIM-9B", role: "Swept Naval Interceptor" },
    { id: "usa_f104a_star",     name: "F-104A Starfighter", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.08, agiM: 0.86, weaponName: "20mm M61 + AIM-9J/AIM-7", role: "Mach-2 Missile Dart" },
    { id: "usa_f15c_eagle",     name: "F-15C Eagle", shape: "jet_modern", colorBase: "#7c8899", spdM: 1.07, weaponName: "20mm Vulcan + 4x IR / 6x Fox-3", role: "Modern Fleet Interceptor" }
  ],
  bomber: [
    { id: "usa_sbd3_dauntless", name: "SBD-3 Dauntless", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 125, weaponName: "2x 12.7mm + Rear Gunner" },
    { id: "usa_tbd1_devastator",name: "TBD-1 Devastator", shape: "monoplane", hasFrontGuns: true, bombCount: 5, bombDamage: 115, weaponName: "1x 7.62mm + Rear Gunner" },
    { id: "usa_a20g_havoc",     name: "A-20G Havoc", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 6, bombDamage: 165, weaponName: "6x 12.7mm + 2 Turrets" },
    { id: "usa_b25j_mitchell",  name: "B-25J Mitchell", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 185, weaponName: "5x 12.7mm + 2 Turrets" },
    { id: "usa_b17e_fortress",  name: "B-17E Flying Fortress", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.25, bombCount: 12, bombDamage: 235, weaponName: "3x .50 Cal Turrets" },
    { id: "usa_b24d_liberator", name: "B-24D Liberator", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.28, bombCount: 16, bombDamage: 280, weaponName: "3x Heavy .50 Cal Turrets" },
    { id: "usa_b57a_canberra",  name: "B-57A Canberra", shape: "jet_bomber", hasFrontGuns: false, bombCount: 8, bombDamage: 265, weaponName: "Unarmed Early Jet Bomber" },
    { id: "usa_a4b_skyhawk",    name: "A-4B Skyhawk", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 10, bombDamage: 305, irMissileType: "ir_early", irMissileCount: 2, weaponName: "2x 20mm + Bombs + 2x IR" },
    { id: "usa_f105d_thud",     name: "F-105D Thunderchief", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 12, bombDamage: 365, weaponName: "20mm Vulcan + Heavy Bombs" },
    { id: "usa_f15e_strike",    name: "F-15E Strike Eagle", shape: "jet_modern", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 16, bombDamage: 425, weaponName: "20mm Vulcan + 16x Bombs + Missiles" }
  ]
}, [
  { id: "usa_prem_f3f_galer",  name: "Galer's F3F-2 ★",      tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.12, weaponName: "2x 12.7mm Custom MG" },
  { id: "usa_prem_p40c_tiger", name: "Flying Tiger P-40C ★", tier: 2, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 12.7mm + 4x 7.62mm" },
  { id: "xp50",                name: "XP-50 Skyrocket ★",    tier: 3, roleClass: "interceptor", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x .50 Cal" },
  { id: "usa_prem_btd1",       name: "BTD-1 Destroyer ★",    tier: 4, roleClass: "bomber",      shape: "heavy_monoplane", hasFrontGuns: true, forceFrontGuns: true, bombCount: 10, bombDamage: 295, weaponName: "2x 20mm AN/M2 + Gunner" },
  { id: "usa_prem_f89b",       name: "F-89B Scorpion ★",     tier: 5, roleClass: "interceptor", shape: "jet_early", hpM: 1.12, weaponName: "6x 20mm T-31 Cannons" },
  { id: "usa_prem_f86f35",     name: "F-86F-35 Skyblazers ★",tier: 6, roleClass: "fighter",     shape: "jet_swept", colorBase: "#e2e8f0", colorAccent: "#ef4444", agiM: 1.10, weaponName: "6x 12.7mm M3 + 2x AIM-9B" },
  { id: "usa_prem_f5c",        name: "F-5C Skoshi Tiger ★",  tier: 7, roleClass: "fighter",     shape: "jet_supersonic", agiM: 1.14, weaponName: "2x 20mm M39 + IR/Radar" },
  { id: "usa_prem_f18c",       name: "F/A-18C Hornet Ace ★", tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.10, bombCount: 6, bombDamage: 380, weaponName: "20mm Vulcan + Fox-2/Fox-3" }
]);

// ==================== 2. GERMANY TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "germany", {
  fighter: "#4b5563", interceptor: "#525b66", bomber: "#3f4a41", accent: "#eab308",
  jetBase: "#57616b", jetAccent: "#facc15", premiumBase: "#374151", premiumAccent: "#f59e0b"
}, {
  fighter: [
    { id: "fokker_dr1",         name: "Dr.I Triplane", shape: "triplane", colorBase: "#991b1b", colorAccent: "#1f2937", agiM: 1.08, spdM: 0.94, weaponName: "2x 7.92mm Spandau" },
    { id: "ger_he51_b1",        name: "He 51 B-1", shape: "biplane", agiM: 1.04, weaponName: "2x 7.92mm MG 17" },
    { id: "bf109_e",            name: "Bf 109 E-4", shape: "monoplane_angular", spdM: 1.04, dmgM: 1.10, weaponName: "2x 20mm MG FF + 2x 7.92mm" },
    { id: "ger_bf109_f4",       name: "Bf 109 F-4", shape: "monoplane_angular", spdM: 1.06, agiM: 1.02, weaponName: "1x 20mm MG 151 + 2x 7.92mm" },
    { id: "fw190_a5",           name: "Fw 190 A-5", shape: "heavy_monoplane", rollM: 1.24, dmgM: 1.12, weaponName: "4x 20mm MG 151/20" },
    { id: "bf109_g6",           name: "Bf 109 G-6", shape: "monoplane_angular", colorAccent: "#f8fafc", dmgM: 1.25, weaponName: "1x 30mm MK108 + 2x 20mm" },
    { id: "ger_he162_a2",       name: "He 162 A-2 Salamander", shape: "jet_early", spdM: 0.93, hpM: 0.84, spoolUp: 0.28, weaponName: "2x 20mm MG 151", role: "Fragile 1st-Gen Volksjäger" },
    { id: "ger_cl13a_sabre",    name: "CL-13A Sabre Mk.5", shape: "jet_swept", spdM: 1.04, agiM: 1.08, weaponName: "6x 12.7mm M3 + 2x AIM-9B" },
    { id: "ger_f4f_phantom",    name: "F-4F Phantom II", shape: "jet_supersonic", hpM: 1.10, weaponName: "20mm Vulcan + AIM-9J/SARH" },
    { id: "ger_ef2000",         name: "Eurofighter Typhoon", shape: "jet_modern", colorBase: "#6b7280", agiM: 1.14, spdM: 1.05, weaponName: "27mm Mauser + IRIS-T/Meteor" }
  ],
  interceptor: [
    { id: "ger_he112_a0",       name: "He 112 A-0", shape: "monoplane", dmgM: 1.15, weaponName: "1x 20mm MG C/30L" },
    { id: "ger_bf109_b1",       name: "Bf 109 B-1", shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 7.92mm MG 17" },
    { id: "ger_bf110_c7",       name: "Bf 110 C-7", shape: "twin_engine", dmgM: 1.18, hpM: 1.15, weaponName: "2x 20mm + 4x 7.92mm" },
    { id: "ger_me410_a1",       name: "Me 410 A-1", shape: "twin_engine", spdM: 1.05, dmgM: 1.15, weaponName: "2x 20mm + 2x 13mm" },
    { id: "ger_do335_a0",       name: "Do 335 A-0 Pfeil", shape: "heavy_monoplane", groundPitch: 0.02, spdM: 1.08, dmgM: 1.20, weaponName: "1x 30mm + 2x 20mm" },
    { id: "ger_ta152_h1",       name: "Ta 152 H-1", shape: "monoplane_angular", spdM: 1.06, agiM: 1.08, weaponName: "1x 30mm + 2x 20mm" },
    { id: "ger_me262_a1a",      name: "Me 262 A-1a Schwalbe", shape: "jet_early", dmgM: 1.18, spoolUp: 0.30, weaponName: "4x 30mm MK 108", role: "1st-Gen Twin-Jet Interceptor" },
    { id: "ger_mig15bis_gdr",   name: "MiG-15bis (NVA)", shape: "jet_swept", dmgM: 1.16, weaponName: "1x 37mm + 2x 23mm + 2x IR" },
    { id: "ger_mig21mf",        name: "MiG-21MF (NVA)", shape: "jet_supersonic", spdM: 1.05, agiM: 1.04, weaponName: "23mm GSh-23 + R-60/R-3R" },
    { id: "ger_mig29g",         name: "MiG-29G Fulcrum", shape: "jet_modern", agiM: 1.12, spdM: 1.04, weaponName: "30mm GSh-30-1 + R-73/R-77" }
  ],
  bomber: [
    { id: "ger_hs123_a1",       name: "Hs 123 A-1", shape: "biplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "2x 7.92mm + Rear MG" },
    { id: "ger_ju87_b2",        name: "Ju 87 B-2 Stuka", shape: "monoplane_angular", hasFrontGuns: true, bombCount: 5, bombDamage: 135, weaponName: "2x 7.92mm + Rear Gunner" },
    { id: "ger_ju87_d5",        name: "Ju 87 D-5", shape: "monoplane_angular", hasFrontGuns: true, forceFrontGuns: true, bombCount: 6, bombDamage: 175, weaponName: "2x 20mm + Rear Gunner" },
    { id: "ger_he111_h6",       name: "He 111 H-6", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.14, bombCount: 10, bombDamage: 180, weaponName: "2x Defensive Turrets" },
    { id: "ger_ju88_a4",        name: "Ju 88 A-4", shape: "twin_bomber", hasFrontGuns: false, spdM: 1.06, bombCount: 12, bombDamage: 225, weaponName: "3x Defensive Turrets" },
    { id: "ger_he177_a5",       name: "He 177 A-5 Greif", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCount: 16, bombDamage: 290, weaponName: "3x 13mm/20mm Turrets" },
    { id: "ger_ar234_b2",       name: "Ar 234 B-2 Blitz", shape: "jet_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 270, weaponName: "1st-Gen Jet Reconnaissance Bomber" },
    { id: "ger_g91_r3",         name: "G.91 R/3 Gina", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 295, weaponName: "2x 30mm DEFA + Bombs" },
    { id: "ger_su22_um3k",      name: "Su-22UM3K (NVA)", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 12, bombDamage: 365, weaponName: "2x 30mm NR-30 + Bombs + 2x IR" },
    { id: "ger_tornado_ids",    name: "Tornado IDS ASSTA", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 16, bombDamage: 430, weaponName: "2x 27mm + 16x Bombs + Missiles" }
  ]
}, [
  { id: "ger_prem_flegel_109", name: "Flegel's Bf 109A ★",    tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 7.92mm MG 17" },
  { id: "ger_prem_bv238_mini", name: "He 111 H-16 Ace ★",     tier: 2, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 195, weaponName: "2x Heavy Turrets" },
  { id: "ger_prem_ta154",      name: "Ta 154 A-1 Moskito ★",  tier: 3, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm" },
  { id: "ger_prem_fw190_d13",  name: "Fw 190 D-13 Dora ★",    tier: 4, roleClass: "fighter",     shape: "heavy_monoplane", spdM: 1.06, rollM: 1.20, weaponName: "3x 20mm MG 151/20" },
  { id: "ger_prem_ho229",      name: "Ho 229 V3 Flying Wing ★", tier: 5, roleClass: "fighter",   shape: "jet_early", agiM: 1.15, dmgM: 1.18, weaponName: "2x 30mm MK 103" },
  { id: "ger_prem_seahawk",    name: "Sea Hawk Mk.100 ★",     tier: 6, roleClass: "fighter",     shape: "jet_swept", weaponName: "4x 20mm Hispano + 2x AIM-9B" },
  { id: "ger_prem_mig21_lazur",name: "MiG-21bis Lazur-M ★",   tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.06, weaponName: "23mm GSh-23 + R-60M/Radar" },
  { id: "ger_prem_tornado_mfg",name: "Tornado Marineflieger ★", tier: 8, roleClass: "bomber",    shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 16, bombDamage: 435, weaponName: "2x 27mm + Heavy Load + Missiles" }
]);

// ==================== 3. USSR TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "ussr", {
  fighter: "#4c6642", interceptor: "#52636b", bomber: "#3f5338", accent: "#dc2626",
  jetBase: "#7a8694", jetAccent: "#ef4444", premiumBase: "#64748b", premiumAccent: "#ef4444"
}, {
  fighter: [
    { id: "ussr_i15_m22",       name: "I-15 M-22", shape: "biplane", agiM: 1.08, weaponName: "4x 7.62mm PV-1" },
    { id: "ussr_i16_type5",     name: "I-16 Type 5 Ishak", shape: "monoplane", agiM: 1.05, rollM: 1.12, weaponName: "2x 7.62mm ShKAS" },
    { id: "yak1",               name: "Yak-1", shape: "monoplane", agiM: 1.02, weaponName: "1x 20mm + 2x 7.62mm" },
    { id: "ussr_la5",           name: "La-5", shape: "heavy_monoplane", spdM: 1.04, dmgM: 1.10, weaponName: "2x 20mm ShVAK" },
    { id: "ussr_yak9t",         name: "Yak-9T", shape: "monoplane", dmgM: 1.24, weaponName: "1x 37mm NS-37 + 1x 12.7mm" },
    { id: "yak3",               name: "Yak-3", shape: "monoplane", colorBase: "#5c6e78", agiM: 1.10, spdM: 1.02, weaponName: "1x 20mm + 2x 12.7mm" },
    { id: "ussr_yak15",         name: "Yak-15 Feather", shape: "jet_early", spdM: 0.92, agiM: 1.12, spoolUp: 0.28, weaponName: "2x 23mm NS-23", role: "Slow 1st-Gen Prop-Frame Jet" },
    { id: "ussr_mig15bis",      name: "MiG-15bis Fagot", shape: "jet_swept", colorBase: "#cbd5e1", dmgM: 1.16, weaponName: "1x 37mm + 2x 23mm + 2x IR" },
    { id: "ussr_mig21smt",      name: "MiG-21SMT Fishbed", shape: "jet_supersonic", spdM: 1.05, weaponName: "23mm GSh-23 + R-60/R-3R" },
    { id: "ussr_su57_felon",    name: "Su-57 Felon", shape: "jet_modern", colorBase: "#475569", colorAccent: "#38bdf8", agiM: 1.16, spdM: 1.06, weaponName: "30mm GSh-30-1 + R-74M/R-77M", role: "5th-Gen Super-Maneuverable Stealth" }
  ],
  interceptor: [
    { id: "ussr_i153_chaika",   name: "I-153 M-62 Chaika", shape: "biplane", agiM: 1.10, weaponName: "4x 7.62mm ShKAS" },
    { id: "ussr_mig3_15",       name: "MiG-3-15", shape: "monoplane_angular", spdM: 1.08, weaponName: "1x 12.7mm + 2x 7.62mm" },
    { id: "ussr_lagg3_35",      name: "LaGG-3-35", shape: "monoplane", hpM: 1.06, dmgM: 1.05, weaponName: "1x 20mm + 1x 12.7mm" },
    { id: "ussr_pe3_bis",       name: "Pe-3 bis", shape: "twin_engine", hpM: 1.14, weaponName: "1x 20mm + 2x 12.7mm" },
    { id: "ussr_la7",           name: "La-7", shape: "heavy_monoplane", spdM: 1.04, agiM: 1.06, weaponName: "2x 20mm ShVAK" },
    { id: "ussr_i185_m71",      name: "I-185 (M-71)", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.16, weaponName: "3x 20mm ShVAK" },
    { id: "ussr_mig9",          name: "MiG-9 Fargo", shape: "jet_early", dmgM: 1.16, spoolUp: 0.31, weaponName: "1x 37mm + 2x 23mm", role: "Early Twin-Turbojet" },
    { id: "ussr_mig17",         name: "MiG-17 Fresco", shape: "jet_swept", spdM: 1.03, agiM: 1.06, weaponName: "1x 37mm + 2x 23mm + 2x IR" },
    { id: "ussr_mig23mld",      name: "MiG-23MLD Flogger", shape: "jet_supersonic", spdM: 1.08, weaponName: "23mm + R-60M / R-24R SARH" },
    { id: "ussr_mig31bm",       name: "MiG-31BM Foxhound", shape: "jet_modern", spdM: 1.10, hpM: 1.15, weaponName: "23mm Rotary + 6x Long-Range Fox-3" }
  ],
  bomber: [
    { id: "ussr_bb1",           name: "BB-1 (Su-2)", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 125, weaponName: "4x 7.62mm + Rear Gunner" },
    { id: "ussr_sb2m_100",      name: "SB 2M-100", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 115, weaponName: "2x ShKAS Turrets" },
    { id: "ussr_pe2_1",         name: "Pe-2-1 Peshka", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 6, bombDamage: 175, weaponName: "2x 7.62mm + 2 Turrets" },
    { id: "ussr_il4",           name: "IL-4", shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 185, weaponName: "2x Defensive Turrets" },
    { id: "il2_sturmovik",      name: "IL-2 Sturmovik", shape: "armored_monoplane", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.15, dmgM: 1.22, bombCount: 6, bombDamage: 205, weaponName: "2x 23mm VYa + Rear Gunner" },
    { id: "ussr_pe8",           name: "Pe-8", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.30, bombCount: 14, bombDamage: 320, weaponName: "3x 20mm/12.7mm Turrets" },
    { id: "ussr_il28",          name: "Il-28 Beagle", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 270, weaponName: "2x 23mm + Rear 23mm Turret" },
    { id: "ussr_su7b",          name: "Su-7B Fitter", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 8, bombDamage: 315, weaponName: "2x 30mm NR-30 + Bombs" },
    { id: "ussr_su25_frog",     name: "Su-25 Frogfoot", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.22, bombCount: 12, bombDamage: 375, weaponName: "30mm Twin-Barrel + R-60M + Bombs" },
    { id: "ussr_su34_fullback", name: "Su-34 Fullback", shape: "jet_modern", colorBase: "#3b5875", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.18, bombCount: 16, bombDamage: 435, weaponName: "30mm + 16x Heavy Bombs + Missiles" }
  ]
}, [
  { id: "ussr_prem_zhukovsky", name: "Zhukovsky's I-153 ★",   tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.14, weaponName: "4x 7.62mm Rapid ShKAS" },
  { id: "ussr_prem_p39k",      name: "P-39K-1 Lend-Lease ★",  tier: 2, roleClass: "interceptor", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm + 4x 7.62mm" },
  { id: "ussr_prem_be6_b25",   name: "B-25J-30 Soviet ★",     tier: 3, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 10, bombDamage: 235, weaponName: "5x 12.7mm + 2 Turrets" },
  { id: "ussr_prem_yak3_vk107",name: "Yak-3 (VK-107) ★",      tier: 4, roleClass: "fighter",     shape: "monoplane", spdM: 1.06, agiM: 1.12, weaponName: "2x 20mm B-20S" },
  { id: "ussr_prem_su11",      name: "Su-11 Prototype ★",     tier: 5, roleClass: "fighter",     shape: "jet_early", spdM: 1.06, weaponName: "1x 37mm + 2x 23mm" },
  { id: "ussr_prem_mig17as",   name: "MiG-17AS Cuban ★",      tier: 6, roleClass: "fighter",     shape: "jet_swept", agiM: 1.10, weaponName: "1x 37mm + 2x 23mm + 2x R-3S" },
  { id: "ussr_prem_mig23ml",   name: "MiG-23ML Ace ★",        tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.07, weaponName: "23mm + R-60M/R-24R" },
  { id: "ussr_prem_su30sm",    name: "Su-30SM Flanker-H ★",   tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.14, weaponName: "30mm + Fox-2/Fox-3" }
]);

// ==================== 4. BRITAIN TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "britain", {
  fighter: "#4d6b47", interceptor: "#526659", bomber: "#455442", accent: "#d4a373",
  jetBase: "#6b7280", jetAccent: "#1d4ed8", premiumBase: "#3b5949", premiumAccent: "#facc15"
}, {
  fighter: [
    { id: "sopwith_camel",      name: "Camel F.1", shape: "biplane", colorBase: "#6b705c", agiM: 1.06, weaponName: "2x 7.7mm Vickers MG" },
    { id: "uk_fury_mk1",        name: "Fury Mk.I", shape: "biplane", agiM: 1.04, spdM: 1.02, weaponName: "2x 7.7mm Vickers" },
    { id: "hurricane_mk2",      name: "Hurricane Mk.II", shape: "monoplane", colorBase: "#576847", hpM: 1.12, agiM: 1.02, weaponName: "12x 7.7mm Browning" },
    { id: "spitfire_mk1",       name: "Spitfire Mk.I", shape: "monoplane", agiM: 1.06, spdM: 1.03, weaponName: "8x 7.7mm Browning" },
    { id: "uk_spitfire_mk5c",   name: "Spitfire Mk.Vc", shape: "monoplane", agiM: 1.08, dmgM: 1.12, weaponName: "4x 20mm Hispano" },
    { id: "spitfire_mk9",       name: "Spitfire LF Mk.IX", shape: "monoplane", colorBase: "#475c48", colorAccent: "#e2e8f0", agiM: 1.10, spdM: 1.02, weaponName: "2x 20mm + 2x .50 Cal" },
    { id: "uk_meteor_f3",       name: "Meteor F Mk.3", shape: "jet_early", spdM: 0.94, agiM: 1.06, spoolUp: 0.30, weaponName: "4x 20mm Hispano", role: "1st-Gen RAF Twin Jet" },
    { id: "uk_hunter_f6",       name: "Hunter F.6", shape: "jet_swept", dmgM: 1.16, weaponName: "4x 30mm ADEN + 2x SRAAM" },
    { id: "uk_phantom_fgr2",    name: "Phantom FGR.2", shape: "jet_supersonic", hpM: 1.10, weaponName: "20mm Pod + AIM-9G/Skyflash" },
    { id: "uk_typhoon_fgr4",    name: "Typhoon FGR.4", shape: "jet_modern", colorBase: "#64748b", agiM: 1.14, spdM: 1.05, weaponName: "27mm Mauser + ASRAAM/Meteor" }
  ],
  interceptor: [
    { id: "uk_gladiator_mk2",   name: "Gladiator Mk.II", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning" },
    { id: "uk_nimrod_mk2",      name: "Nimrod Mk.II", shape: "biplane", spdM: 1.02, weaponName: "2x 7.7mm Vickers" },
    { id: "uk_beaufighter_6c",  name: "Beaufighter Mk.VIc", shape: "twin_engine", hpM: 1.20, dmgM: 1.20, weaponName: "4x 20mm + 6x 7.7mm" },
    { id: "uk_typhoon_mk1b",    name: "Typhoon Mk.Ib", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.15, weaponName: "4x 20mm Hispano" },
    { id: "uk_mosquito_fb6",    name: "Mosquito FB Mk.VI", shape: "twin_engine", spdM: 1.04, dmgM: 1.18, weaponName: "4x 20mm + 4x 7.7mm" },
    { id: "uk_tempest_mk5",     name: "Tempest Mk.V", shape: "heavy_monoplane", spdM: 1.06, hpM: 1.08, weaponName: "4x 20mm Hispano Mk.V" },
    { id: "uk_vampire_fb5",     name: "Vampire FB.5", shape: "jet_early", agiM: 1.12, spdM: 0.94, spoolUp: 0.30, weaponName: "4x 20mm Hispano" },
    { id: "uk_swift_f7",        name: "Swift F.7", shape: "jet_swept", spdM: 1.04, weaponName: "2x 30mm ADEN + 2x Fireflash" },
    { id: "uk_lightning_f6",    name: "Lightning F.6", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.09, weaponName: "2x 30mm ADEN + Red Top/Radar" },
    { id: "uk_tornado_f3",      name: "Tornado F.3 Late", shape: "jet_modern", spdM: 1.06, weaponName: "27mm + 4x IR / 6x AMRAAM" }
  ],
  bomber: [
    { id: "uk_swordfish_mk1",   name: "Swordfish Mk.I", shape: "biplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "1x 7.7mm + Rear Gunner" },
    { id: "uk_blenheim_mk4",    name: "Blenheim Mk.IV", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 5, bombDamage: 125, weaponName: "1x 7.7mm + Dorsal Turret" },
    { id: "uk_beaufort_mk8",    name: "Beaufort Mk.VIII", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 175, weaponName: "2x 12.7mm Turrets" },
    { id: "uk_wellington_mk1",  name: "Wellington Mk.Ic", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.16, bombCount: 10, bombDamage: 185, weaponName: "2x Defensive Turrets" },
    { id: "uk_halifax_b3",      name: "Halifax B Mk.IIIa", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.22, bombCount: 12, bombDamage: 245, weaponName: "3x Quad-MG Turrets" },
    { id: "uk_lancaster_b1",    name: "Lancaster B Mk.I", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.26, bombCount: 16, bombDamage: 300, weaponName: "3x Quad-7.7mm Turrets" },
    { id: "uk_canberra_b2",     name: "Canberra B Mk.2", shape: "jet_bomber", hasFrontGuns: false, bombCount: 8, bombDamage: 270, weaponName: "Unarmed Early Jet Bomber" },
    { id: "uk_buccaneer_s2",    name: "Buccaneer S.2", shape: "jet_bomber", hasFrontGuns: false, bombCount: 12, bombDamage: 310, weaponName: "Low-Level Strike Bomber" },
    { id: "uk_jaguar_gr1",      name: "Jaguar GR.1A", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 12, bombDamage: 365, weaponName: "2x 30mm ADEN + Bombs + 2x IR" },
    { id: "uk_tornado_gr4",     name: "Tornado GR.4", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.05, bombCount: 16, bombDamage: 430, weaponName: "27mm + 16x Paveway + Missiles" }
  ]
}, [
  { id: "uk_prem_tuck_glad",  name: "Tuck's Gladiator ★",     tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.12, weaponName: "4x 7.7mm Ace Belt" },
  { id: "uk_prem_boomerang",  name: "Boomerang Mk.I ★",       tier: 2, roleClass: "fighter",     shape: "heavy_monoplane", agiM: 1.08, dmgM: 1.14, weaponName: "2x 20mm + 4x 7.7mm" },
  { id: "uk_prem_wyvern_mb5", name: "Hornet Prototype ★",     tier: 3, roleClass: "interceptor", shape: "twin_engine", spdM: 1.08, weaponName: "4x 20mm Hispano" },
  { id: "uk_prem_spit_14c",   name: "Spitfire Mk.XIVc ★",     tier: 4, roleClass: "fighter",     shape: "monoplane", spdM: 1.05, agiM: 1.12, weaponName: "2x 20mm + 4x 7.7mm" },
  { id: "uk_prem_meteor_reap",name: "Meteor F.8 Reaper ★",    tier: 5, roleClass: "fighter",     shape: "jet_early", spdM: 1.05, bombCount: 4, bombDamage: 230, weaponName: "4x 20mm Hispano + Bombs" },
  { id: "uk_prem_harrier_gr1",name: "Harrier GR.1 ★",         tier: 6, roleClass: "bomber",      shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 300, irMissileType: "ir_early", irMissileCount: 2, weaponName: "2x 30mm ADEN + SRAAM" },
  { id: "uk_prem_phantom_fg1",name: "Phantom F-4J(UK) ★",     tier: 7, roleClass: "interceptor", shape: "jet_supersonic", weaponName: "20mm Pod + AIM-9G/Skyflash" },
  { id: "uk_prem_gripen_uk",  name: "JAS39C Gripen (SAAF) ★", tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.16, weaponName: "27mm Mauser + Fox-2/Fox-3" }
]);

// ==================== 5. JAPAN TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "japan", {
  fighter: "#c7c9bc", interceptor: "#556b4e", bomber: "#3d5440", accent: "#b91c1c",
  jetBase: "#9ca3af", jetAccent: "#dc2626", premiumBase: "#d6d3c4", premiumAccent: "#dc2626"
}, {
  fighter: [
    { id: "jpn_ki10_ii",        name: "Ki-10-II Perry", shape: "biplane", agiM: 1.12, weaponName: "2x 7.7mm Type 89" },
    { id: "jpn_a5m4",           name: "A5M4 Claude", shape: "monoplane", agiM: 1.10, weaponName: "2x 7.7mm Type 97" },
    { id: "a6m2_zero",          name: "A6M2 Zero", shape: "monoplane", agiM: 1.15, hpM: 0.80, weaponName: "2x 20mm + 2x 7.7mm" },
    { id: "jpn_ki43_iii",       name: "Ki-43-III Hayabusa", shape: "monoplane", colorBase: "#4f6647", agiM: 1.14, hpM: 0.86, weaponName: "2x 20mm Ho-5" },
    { id: "ki61_hien",          name: "Ki-61-I Hien", shape: "monoplane_angular", colorBase: "#495e42", spdM: 1.02, agiM: 1.04, weaponName: "2x 20mm + 2x 12.7mm" },
    { id: "jpn_n1k2_shiden",    name: "N1K2-J Shiden-Kai", shape: "heavy_monoplane", colorBase: "#3b523b", agiM: 1.08, dmgM: 1.14, weaponName: "4x 20mm Type 99" },
    { id: "jpn_kikka",          name: "Kikka Prototype", shape: "jet_early", spdM: 0.92, spoolUp: 0.28, weaponName: "2x 30mm Type 5", role: "1st-Gen Experimental Jet" },
    { id: "jpn_f86f40",         name: "F-86F-40 Sabre (JASDF)", shape: "jet_swept", agiM: 1.10, weaponName: "6x 12.7mm M3 + 2x AIM-9B" },
    { id: "jpn_f4ej_kai",       name: "F-4EJ Phantom II", shape: "jet_supersonic", hpM: 1.10, weaponName: "20mm Vulcan + AIM-9P/AIM-7" },
    { id: "jpn_f15j_eagle",     name: "F-15J(M) Eagle", shape: "jet_modern", colorBase: "#7c8999", spdM: 1.06, agiM: 1.10, weaponName: "20mm Vulcan + AAM-3/AAM-4" }
  ],
  interceptor: [
    { id: "jpn_ki27_otsu",      name: "Ki-27 Otsu", shape: "monoplane", agiM: 1.12, weaponName: "2x 7.7mm Type 89" },
    { id: "jpn_ki44_i",         name: "Ki-44-I Shoki", shape: "heavy_monoplane", spdM: 1.06, weaponName: "2x 12.7mm + 2x 7.7mm" },
    { id: "jpn_ki45_tei",       name: "Ki-45 Toryu", shape: "twin_engine", dmgM: 1.20, weaponName: "1x 37mm + 2x 20mm" },
    { id: "jpn_j2m2_raiden",    name: "J2M2 Raiden", shape: "heavy_monoplane", spdM: 1.05, agiM: 1.02, weaponName: "2x 20mm + 2x 7.7mm" },
    { id: "jpn_ki84_ko",        name: "Ki-84 Ko Hayate", shape: "monoplane", spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x 12.7mm" },
    { id: "jpn_j7w1_shinden",   name: "J7W1 Shinden", shape: "monoplane_angular", groundPitch: 0.02, spdM: 1.08, dmgM: 1.30, weaponName: "4x 30mm Type 5" },
    { id: "jpn_ki200",          name: "Ki-200 Shusui", shape: "jet_early", spdM: 1.04, agiM: 1.14, hpM: 0.80, spoolUp: 0.36, weaponName: "2x 30mm Type 5" },
    { id: "jpn_t2_early",       name: "T-2 Trainer Early", shape: "jet_swept", spdM: 1.06, weaponName: "20mm JM61 + 2x AIM-9B" },
    { id: "jpn_f104j",          name: "F-104J Eiko", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.08, weaponName: "20mm Vulcan + AIM-9P/SARH" },
    { id: "jpn_f16aj",          name: "F-16AJ Viper", shape: "jet_modern", agiM: 1.16, spdM: 1.04, weaponName: "20mm Vulcan + AAM-3/AIM-120" }
  ],
  bomber: [
    { id: "jpn_d3a1_val",       name: "D3A1 Val", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "2x 7.7mm + Rear Gunner" },
    { id: "jpn_b5n2_kate",      name: "B5N2 Kate", shape: "monoplane", hasFrontGuns: false, bombCount: 5, bombDamage: 130, weaponName: "Rear Defensive Gunner" },
    { id: "jpn_b7a2_ryusei",    name: "B7A2 Ryusei", shape: "monoplane", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.15, bombCount: 6, bombDamage: 175, weaponName: "2x 20mm + Rear Gunner" },
    { id: "jpn_ki49_donryu",    name: "Ki-49-II Donryu", shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 185, weaponName: "2x 20mm/7.7mm Turrets" },
    { id: "jpn_g4m1_betty",     name: "G4M1 Betty", shape: "twin_bomber", hasFrontGuns: false, bombCount: 12, bombDamage: 230, weaponName: "3x 20mm/7.7mm Turrets" },
    { id: "jpn_g8n1_renzan",    name: "G8N1 Renzan", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCount: 14, bombDamage: 290, weaponName: "3x Twin-20mm Turrets" },
    { id: "jpn_r2y2_v1",        name: "R2Y2 Keiun-Kai V1", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 6, bombDamage: 265, weaponName: "4x 30mm Type 5 + Bombs" },
    { id: "jpn_r2y2_v3",        name: "R2Y2 Keiun-Kai V3", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.04, bombCount: 8, bombDamage: 300, weaponName: "4x 30mm + Swept Intake" },
    { id: "jpn_f1_strike",      name: "Mitsubishi F-1", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 12, bombDamage: 365, weaponName: "20mm JM61 + Bombs + 2x IR" },
    { id: "jpn_f2a_viperzero",  name: "Mitsubishi F-2A", shape: "jet_modern", colorBase: "#1e3a5f", colorAccent: "#60a5fa", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.12, bombCount: 14, bombDamage: 425, weaponName: "20mm + Heavy Bombs + AAM-4" }
  ]
}, [
  { id: "jpn_prem_hagiri_a5m", name: "Hagiri's A5M4 ★",       tier: 1, roleClass: "fighter",     shape: "monoplane", agiM: 1.15, weaponName: "2x 7.7mm Ace MG" },
  { id: "jpn_prem_ki44_ii",    name: "Ki-44-II Otsu ★",       tier: 2, roleClass: "interceptor", shape: "heavy_monoplane", dmgM: 1.24, weaponName: "2x 40mm + 2x 12.7mm" },
  { id: "jpn_prem_a6m5_ko",    name: "A6M5 Ko Zero ★",        tier: 3, roleClass: "fighter",     shape: "monoplane", agiM: 1.16, weaponName: "2x 20mm + 2x 7.7mm" },
  { id: "jpn_prem_ki87",       name: "Ki-87 High-Alt ★",      tier: 4, roleClass: "interceptor", shape: "heavy_monoplane", spdM: 1.07, dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm" },
  { id: "jpn_prem_f86f40_jas", name: "F-86F-40 Blue Impulse ★", tier: 5, roleClass: "fighter",   shape: "jet_early", colorBase: "#f8fafc", colorAccent: "#2563eb", agiM: 1.12, weaponName: "6x 12.7mm M3" },
  { id: "jpn_prem_t2_early",   name: "T-2 CCV Prototype ★",   tier: 6, roleClass: "interceptor", shape: "jet_swept", agiM: 1.12, weaponName: "20mm JM61 + 2x AIM-9B" },
  { id: "jpn_prem_f4ej_adtw",  name: "F-4EJ ADTW Test ★",     tier: 7, roleClass: "fighter",     shape: "jet_supersonic", weaponName: "20mm Vulcan + AIM-9P/AIM-7" },
  { id: "jpn_prem_f2a_adtw",   name: "F-2A ADTW Special ★",   tier: 8, roleClass: "bomber",      shape: "jet_modern", hasFrontGuns: true, forceFrontGuns: true, bombCount: 14, bombDamage: 430, weaponName: "20mm + Bombs + AAM-4" }
]);

// ==================== 6. CHINA TECH TREE (38 AIRCRAFT • TIERS I–VIII) ====================
registerNationTree(AIRCRAFT, "china", {
  fighter: "#546b54", interceptor: "#4d5d6b", bomber: "#465744", accent: "#2563eb",
  jetBase: "#718096", jetAccent: "#ef4444", premiumBase: "#64748b", premiumAccent: "#38bdf8"
}, {
  fighter: [
    { id: "chn_hawk_iii",       name: "Hawk III (BF2C)", shape: "biplane", agiM: 1.06, weaponName: "1x 12.7mm + 1x 7.62mm" },
    { id: "chn_i15bis",         name: "I-15bis (ROC)", shape: "biplane", agiM: 1.08, weaponName: "4x 7.62mm PV-1" },
    { id: "chn_i16_type10",     name: "I-16 Type 10", shape: "monoplane", agiM: 1.06, rollM: 1.12, weaponName: "4x 7.62mm ShKAS" },
    { id: "chn_p40e_roc",       name: "P-40E (ROC)", shape: "monoplane_angular", hpM: 1.14, weaponName: "6x 12.7mm .50 Cal" },
    { id: "chn_p47d_roc",       name: "P-47D-28 (ROC)", shape: "heavy_monoplane", hpM: 1.16, spdM: 1.04, weaponName: "8x 12.7mm .50 Cal" },
    { id: "chn_p51k",           name: "P-51K Mustang", shape: "monoplane_angular", colorBase: "#cbd5e1", spdM: 1.06, weaponName: "6x 12.7mm M2 Late" },
    { id: "chn_mig9_plaaf",     name: "MiG-9 (PLAAF)", shape: "jet_early", spdM: 0.96, spoolUp: 0.30, weaponName: "1x 37mm + 2x 23mm", role: "1st-Gen PLAAF Jet" },
    { id: "chn_j5_shenyang",    name: "Shenyang J-5", shape: "jet_swept", agiM: 1.08, weaponName: "1x 37mm + 2x 23mm + 2x PL-2" },
    { id: "chn_j7e",            name: "Chengdu J-7E", shape: "jet_supersonic", agiM: 1.10, spdM: 1.04, weaponName: "30mm Type 30 + PL-5B/Radar" },
    { id: "chn_j20_dragon",     name: "Chengdu J-20 Mighty Dragon", shape: "jet_modern", colorBase: "#4b5563", colorAccent: "#94a3b8", spdM: 1.06, agiM: 1.14, weaponName: "30mm + PL-10 / PL-15 Fox-3", role: "5th-Gen Stealth Air Superiority" }
  ],
  interceptor: [
    { id: "chn_gladiator_i",    name: "Gladiator Mk.I (ROC)", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning" },
    { id: "chn_cw21",           name: "CW-21 Demon", shape: "monoplane", spdM: 1.06, agiM: 1.08, weaponName: "2x 12.7mm + 2x 7.62mm" },
    { id: "chn_p43_lancer",     name: "P-43A-1 Lancer", shape: "heavy_monoplane", spdM: 1.04, weaponName: "4x 12.7mm Browning" },
    { id: "chn_ki61_captured",  name: "Ki-61-I (PLAAF)", shape: "monoplane_angular", agiM: 1.04, weaponName: "2x 20mm + 2x 12.7mm" },
    { id: "chn_p38l_roc",       name: "P-38L-1 (ROC)", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, weaponName: "1x 20mm + 4x 12.7mm" },
    { id: "chn_la9_plaaf",      name: "La-9 (PLAAF)", shape: "heavy_monoplane", spdM: 1.06, dmgM: 1.24, weaponName: "4x 23mm NS-23" },
    { id: "chn_f84g_roc",       name: "F-84G-21 (ROC)", shape: "jet_early", spdM: 1.01, spoolUp: 0.32, weaponName: "6x 12.7mm M3" },
    { id: "chn_j6a",            name: "Shenyang J-6A", shape: "jet_swept", spdM: 1.07, weaponName: "3x 30mm NR-30 + 2x PL-2" },
    { id: "chn_j8b_finback",    name: "Shenyang J-8B Finback", shape: "jet_supersonic", spdM: 1.08, weaponName: "23mm Twin + PL-5/Aspide SARH" },
    { id: "chn_j11a",           name: "Shenyang J-11A", shape: "jet_modern", spdM: 1.06, agiM: 1.10, weaponName: "30mm + PL-8 / PL-12 Fox-3" }
  ],
  bomber: [
    { id: "chn_v11_vultee",     name: "V-11G Vultee", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "4x 7.62mm + Rear Gunner" },
    { id: "chn_martin_b10",     name: "Martin 139WC", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 120, weaponName: "2x Defensive Turrets" },
    { id: "chn_sb2m_103",       name: "SB 2M-103U (ROC)", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 175, weaponName: "2x ShKAS Turrets" },
    { id: "chn_b25j_roc",       name: "B-25J-30 (ROC)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 185, weaponName: "5x 12.7mm + 2 Turrets" },
    { id: "chn_mosquito_fb",    name: "Mosquito FB.26", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.08, bombCount: 8, bombDamage: 230, weaponName: "4x 20mm + 4x 7.7mm" },
    { id: "chn_tu2s_44",        name: "Tu-2S-44 (PLAAF)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 12, bombDamage: 285, weaponName: "2x 20mm + 3 Turrets" },
    { id: "chn_h5_harbin",      name: "Harbin H-5", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 270, weaponName: "2x 23mm + Tail 23mm Turret" },
    { id: "chn_q5_early",       name: "Nanchang Q-5 Early", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 305, weaponName: "2x 23mm Type 23 + Bombs" },
    { id: "chn_q5l",            name: "Nanchang Q-5L", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 12, bombDamage: 365, weaponName: "2x 23mm + Heavy Bombs + 2x IR" },
    { id: "chn_jh7a",           name: "Xian JH-7A Flounder", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 16, bombDamage: 430, weaponName: "23mm Twin + 16x Bombs + Missiles" }
  ]
}, [
  { id: "chn_prem_h81a2",      name: "H-81A-2 Flying Tiger ★", tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 12.7mm + 4x 7.62mm" },
  { id: "chn_prem_ki45_hei",   name: "Ki-45 Hei (ROC) ★",      tier: 2, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "1x 37mm + 1x 20mm" },
  { id: "chn_prem_a6m2_roc",   name: "A6M2 Zero (ROC) ★",      tier: 3, roleClass: "fighter",     shape: "monoplane", agiM: 1.15, weaponName: "2x 20mm + 2x 7.7mm" },
  { id: "chn_prem_p51d20",     name: "P-51D-20 Ace ★",         tier: 4, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.07, weaponName: "6x 12.7mm M2 Late" },
  { id: "chn_prem_f84g_ace",   name: "F-84G Thunder Tiger ★",  tier: 5, roleClass: "fighter",     shape: "jet_early", colorBase: "#cbd5e1", colorAccent: "#ef4444", spdM: 1.05, weaponName: "6x 12.7mm M3" },
  { id: "chn_prem_shenyang_f5",name: "Shenyang F-5 ★",         tier: 6, roleClass: "fighter",     shape: "jet_swept", agiM: 1.10, weaponName: "1x 37mm + 2x 23mm + 2x PL-2" },
  { id: "chn_prem_j7d",        name: "Chengdu J-7D ★",         tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.06, weaponName: "23mm + PL-5B/Radar" },
  { id: "chn_prem_jf17",       name: "JF-17 Thunder ★",        tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.12, weaponName: "23mm + PL-5EII / SD-10 Fox-3" }
]);

export const AIRCRAFT_LIST = Object.values(AIRCRAFT);

export function getDefaultStarterIds() {
  return AIRCRAFT_LIST.filter((a) => a.starter).map((a) => a.id);
}

export function getAircraftForTierBand(anchorTier) {
  const minT = Math.max(1, anchorTier - 1);
  const maxT = Math.min(HA_CONFIG.maxTier, anchorTier + 1);
  return AIRCRAFT_LIST.filter((a) => !a.premium && a.tier >= minT && a.tier <= maxT);
}

export function getNationTreeColumns(nationId) {
  const list = AIRCRAFT_LIST.filter((a) => a.nation === nationId);
  return {
    fighter:     list.filter((a) => a.treeCol === "fighter").sort((a, b) => a.stepIdx - b.stepIdx),
    interceptor: list.filter((a) => a.treeCol === "interceptor").sort((a, b) => a.stepIdx - b.stepIdx),
    bomber:      list.filter((a) => a.treeCol === "bomber").sort((a, b) => a.stepIdx - b.stepIdx),
    premium:     list.filter((a) => a.treeCol === "premium").sort((a, b) => a.tier - b.tier)
  };
}

// ==================== RESEARCH XP EFFICIENCY & REPAIR COST FORMULAS ====================
export function calcResearchEfficiency(sourceDef, targetDef) {
  if (!sourceDef || !targetDef) return { eff: 0, reason: "No target" };
  if (sourceDef.nation !== targetDef.nation) {
    return { eff: 0, reason: "Different nation (0%)" };
  }
  if (targetDef.premium || targetDef.starter) {
    return { eff: 0, reason: "Not researchable" };
  }

  let eff = sourceDef.xpMult || 1.0;
  const notes = [];

  if (sourceDef.roleClass !== targetDef.roleClass) {
    eff *= sourceDef.premium ? 0.85 : 0.55;
    notes.push("Cross-class penalty");
  }

  const tierDiff = targetDef.tier - sourceDef.tier;
  if (tierDiff > 0) {
    if (sourceDef.premium && tierDiff === 1) {
      eff *= 0.90;
    } else {
      const mult = tierDiff === 1 ? 0.65 : tierDiff === 2 ? 0.35 : 0.18;
      eff *= mult;
      notes.push(`Higher tier (-${Math.round((1 - mult) * 100)}%)`);
    }
  } else if (tierDiff < -1 && !sourceDef.premium) {
    eff *= 0.72;
    notes.push("Lower tier penalty");
  }

  return {
    eff: Number(Math.max(0.05, eff).toFixed(2)),
    reason: notes.length ? notes.join(" • ") : "Optimal line match"
  };
}

export function calcRepairCost(def, damageFraction = 1.0) {
  if (!def || def.starter || !def.repairCost) return 0;
  const f = clamp(damageFraction, 0, 1.5);
  return Math.max(0, Math.round(def.repairCost * f));
}
