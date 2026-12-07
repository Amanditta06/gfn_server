// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math, Tech Trees, Ballistic Bombs,
// 4-Base Airfield Warfare, 10 WWII Maps & O(1) Height Cache (Part 1/2)
// =========================================================================

export const HA_CONFIG = {
  mapHalfSize: 3200,         // 6.4km x 6.4km airspace
  maxCeiling: 2100,          // Max flight altitude (m)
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
  bomberSpawnAltOffset: 540, // High altitude above terrain for bombers
  interceptorSpawnAltOffset: 290, // Medium-high altitude for interceptors
  bombGravity: 9.81,
  bombDrag: 0.00018,
  runways: {
    blue: { team: "blue", x: 0, z:  2150, heading: Math.PI, length: 480, width: 64, y: 14 }, // Faces North (-Z)
    red:  { team: "red",  x: 0, z: -2150, heading: 0,       length: 480, width: 64, y: 14 }  // Faces South (+Z)
  }
};

// 4 strategic bases per team positioned along the frontline corridor
export const TEAM_BASES = {
  blue: [
    { id: "b_base_1", name: "Base Alpha",   x: -1150, z: 1250, radius: 46 },
    { id: "b_base_2", name: "Base Bravo",   x:  -380, z: 1420, radius: 46 },
    { id: "b_base_3", name: "Base Charlie", x:   380, z: 1420, radius: 46 },
    { id: "b_base_4", name: "Base Delta",   x:  1150, z: 1250, radius: 46 }
  ],
  red: [
    { id: "r_base_1", name: "Base Alpha",   x: -1150, z: -1250, radius: 46 },
    { id: "r_base_2", name: "Base Bravo",   x:  -380, z: -1420, radius: 46 },
    { id: "r_base_3", name: "Base Charlie", x:   380, z: -1420, radius: 46 },
    { id: "r_base_4", name: "Base Delta",   x:  1150, z: -1250, radius: 46 }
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
  { id: "fighter",     label: "Fighters",       short: "FTR" },
  { id: "interceptor", label: "Interceptors",   short: "INT" },
  { id: "bomber",      label: "Attack / Bomber", short: "BMB" }
];

export const TIER_ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV" };

// ==================== 10 HISTORICAL WWII MAPS (5 BIOMES x FLAT / MOUNTAINOUS) ====================
export const MAPS = {
  kursk_fields: {
    id: "kursk_fields", name: "Kursk Farmlands", region: "Eastern Front",
    biome: "fields", mountainous: false, waterLevel: null, seed: 11.3,
    skyColor: 0x7cb8e4, fogColor: 0x9ec8e6, fogDensity: 0.00022, sunColor: 0xfffbeb,
    waterColor: 0x2563eb, radarBg: "#122216",
    desc: "Flat steppe patchwork of wheat fields, plowed earth, meadows & dirt roads."
  },
  ardennes_hills: {
    id: "ardennes_hills", name: "Ardennes Highlands", region: "Western Front",
    biome: "fields", mountainous: true, waterLevel: null, seed: 27.9,
    skyColor: 0x75a6cf, fogColor: 0x9cb9cf, fogDensity: 0.00024, sunColor: 0xfff5d6,
    waterColor: 0x1d4ed8, radarBg: "#122218",
    desc: "Rolling forest ridges, deep valleys, winding supply roads & highland farms."
  },
  normandy_coast: {
    id: "normandy_coast", name: "Normandy Coast", region: "English Channel",
    biome: "coast", mountainous: false, waterLevel: 7.5, seed: 41.7,
    skyColor: 0x79b2dc, fogColor: 0xa2c6e0, fogDensity: 0.00023, sunColor: 0xfff7e2,
    waterColor: 0x1c5d8c, radarBg: "#0d1f2a",
    desc: "Bocage farmlands, coastal roads, sandy landing beaches & Channel sea."
  },
  norway_fjords: {
    id: "norway_fjords", name: "Norway Fjords", region: "North Sea",
    biome: "coast", mountainous: true, waterLevel: 7.5, seed: 58.2,
    skyColor: 0x6f9ec4, fogColor: 0x9bb7cf, fogDensity: 0.00025, sunColor: 0xeef6ff,
    waterColor: 0x14456b, radarBg: "#0b1b28",
    desc: "Steep rocky fjord cliffs plunging into icy coastal waters & offshore islands."
  },
  midway_atoll: {
    id: "midway_atoll", name: "Midway Atoll", region: "Central Pacific",
    biome: "ocean", mountainous: false, waterLevel: 8.0, seed: 73.4,
    skyColor: 0x5caee8, fogColor: 0x8cc9f0, fogDensity: 0.00019, sunColor: 0xfffdf0,
    waterColor: 0x0e5c8a, radarBg: "#071a2b",
    desc: "Vast blue Pacific ocean with flat coral atolls & opposing airbase islands."
  },
  guadalcanal_peaks: {
    id: "guadalcanal_peaks", name: "Guadalcanal Peaks", region: "Solomon Islands",
    biome: "ocean", mountainous: true, waterLevel: 8.0, seed: 89.6,
    skyColor: 0x66b3e3, fogColor: 0x94c7e6, fogDensity: 0.00022, sunColor: 0xfff7db,
    waterColor: 0x0f547d, radarBg: "#081c29",
    desc: "Jungle volcanic islands rising sharply from the Pacific between opposing airbases."
  },
  el_alamein: {
    id: "el_alamein", name: "El Alamein", region: "North Africa",
    biome: "desert", mountainous: false, waterLevel: null, seed: 104.5,
    skyColor: 0x8ec5e8, fogColor: 0xd9c6a3, fogDensity: 0.00023, sunColor: 0xfff1c4,
    waterColor: 0x1d4ed8, radarBg: "#241d11",
    desc: "Sun-baked Egyptian desert flats, sweeping dunes, convoy tracks & dry salt pans."
  },
  kasserine_pass: {
    id: "kasserine_pass", name: "Kasserine Pass", region: "Tunisia",
    biome: "desert", mountainous: true, waterLevel: null, seed: 121.8,
    skyColor: 0x89bee0, fogColor: 0xd4be9b, fogDensity: 0.00024, sunColor: 0xffecc2,
    waterColor: 0x1d4ed8, radarBg: "#261b12",
    desc: "Towering desert mesas, rocky canyons, sand corridors & mountain supply roads."
  },
  karelia_tundra: {
    id: "karelia_tundra", name: "Karelia Tundra", region: "Arctic Front",
    biome: "arctic", mountainous: false, waterLevel: 7.5, seed: 139.2,
    skyColor: 0x9cb8d1, fogColor: 0xc2d4e3, fogDensity: 0.00024, sunColor: 0xf0f7ff,
    waterColor: 0x1b435e, radarBg: "#13202b",
    desc: "Snow-covered plains, dark pine tundra, icy frozen sea inlets & cleared winter roads."
  },
  narvik_arctic: {
    id: "narvik_arctic", name: "Narvik Alps", region: "Arctic Norway",
    biome: "arctic", mountainous: true, waterLevel: 7.5, seed: 157.1,
    skyColor: 0x92b0cc, fogColor: 0xbdcfe0, fogDensity: 0.00025, sunColor: 0xedf6ff,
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

  const dSpurB = (x < 40 && x > nsCenter - 40) ? Math.abs(z - 2150) : 9999;
  const dSpurR = (x < 40 && x > nsCenter - 40) ? Math.abs(z + 2150) : 9999;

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
      const dz = Math.max(0, Math.abs(z - rw.z) - 340);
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
    if (edge > 2500) {
      const t = smoothstep01((edge - 2500) / 700);
      const isSeaSide = (m.biome === "coast" || m.biome === "arctic") && x > 700;
      if (!isSeaSide) h += t * (m.mountainous ? 135 : 68);
    }
  }

  // Flatten runways and base pads so targets & runways sit cleanly
  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 85));
    const dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 95));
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
// Computes exact ground/water impact coordinates accounting for aircraft velocity (inertia) & gravity
export function computeBombImpactPoint(startX, startY, startZ, vx, vy, vz, mapId = "kursk_fields", drag = HA_CONFIG.bombDrag, grav = HA_CONFIG.bombGravity) {
  let x = startX;
  let y = startY;
  let z = startZ;
  let bvx = vx;
  let bvy = vy;
  let bvz = vz;
  const dt = 0.05;
  let flightTime = 0;

  for (let i = 0; i < 400; i++) {
    const spd = Math.hypot(bvx, bvy, bvz);
    if (spd > 0.1 && drag > 0) {
      const f = Math.max(0, 1 - drag * spd * dt);
      bvx *= f;
      bvy *= f;
      bvz *= f;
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

    x = nx;
    y = ny;
    z = nz;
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

// ==================== SHARED FLIGHT KINEMATICS (SERVER + 0MS CLIENT PREDICTION) ====================
export function stepFlightKinematics(plane, def, inp, dt, mapId, clientPredict = false) {
  const basis = getPlaneBasis(plane.q);
  const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };

  const engineRatio = clamp(parts.engine / 100, 0, 1);
  const engineDead = parts.engine <= 0;
  const isUnconscious = (plane.glocTimer || 0) > 0;

  const targetThrottle = engineDead
    ? 0
    : isUnconscious
      ? plane.throttle
      : clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);
  const spoolRate = targetThrottle > plane.throttle ? 0.68 : 0.92;
  plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

  const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
  const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
  const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
  const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));

  const engineMult = engineDead ? 0 : (0.28 + 0.72 * engineRatio);

  const wingIntegrity = clamp((parts.wingL + parts.wingR) / 200, 0.25, 1.0);
  const effStallSpeed = def.stallSpeed / Math.sqrt(Math.max(0.45, wingIntegrity));

  // 1. G-FORCE PHYSIOLOGY
  const rawG = plane.onGround
    ? 1.0
    : clamp(basis.up.y + (fwdSpeed * plane.angVel.p) / 9.81, -6.8, 12.0);
  plane.gForce = (plane.gForce ?? 1.0) + (rawG - (plane.gForce ?? 1.0)) * Math.min(1, 8.5 * dt);

  if (plane.onGround || plane.isBot) {
    plane.gBlack = Math.max(0, (plane.gBlack || 0) - 0.55 * dt);
    plane.gRed   = Math.max(0, (plane.gRed || 0) - 0.55 * dt);
    plane.glocTimer = 0;
    plane.peakG = 1.0;
  } else if (plane.glocTimer > 0) {
    plane.glocTimer = Math.max(0, plane.glocTimer - dt);
    plane.gBlack = 1.0;
    plane.gRed = Math.max(0, (plane.gRed || 0) - 0.35 * dt);
    if (plane.glocTimer <= 0) {
      plane.gBlack = 0.92;
      plane.peakG = 1.0;
    }
  } else {
    if (plane.gForce > 4.2) {
      const excessG = plane.gForce - 4.2;
      plane.peakG = Math.max(plane.peakG || 4.2, plane.gForce);
      const blackRate = 0.085 + excessG * 0.088 + Math.max(0, excessG - 3.0) * 0.045;
      plane.gBlack = clamp((plane.gBlack || 0) + blackRate * dt, 0, 1);

      if (plane.gBlack >= 1.0) {
        plane.glocTimer = clamp(1.0 + Math.max(0, plane.peakG - 5.2) * 0.22, 1.0, 2.0);
      }
    } else if (plane.gForce < 3.6) {
      const recRate = 0.20 + clamp((3.6 - plane.gForce) * 0.055, 0, 0.22);
      plane.gBlack = Math.max(0, (plane.gBlack || 0) - recRate * dt);
      if (plane.gBlack < 0.08) plane.peakG = 1.0;
    }

    if (plane.gForce < -1.6) {
      const negExcess = -1.6 - plane.gForce;
      const redRate = 0.11 + negExcess * 0.145;
      plane.gRed = clamp((plane.gRed || 0) + redRate * dt, 0, 1);
    } else if (plane.gForce > -1.0) {
      const redRec = 0.20 + clamp((plane.gForce + 1.0) * 0.055, 0, 0.20);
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

  // 3. MOUSE-AIM TURN BANK + GENTLE RETURN + ORGANIC A/D ROLL PRIORITY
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
    ? clamp(1 - (speed - def.maxSpeed * 0.82) / (def.diveMaxSpeed * 1.25), 0.54, 1.0)
    : 1.0;

  const maxAeroPitch = plane.onGround
    ? def.pitchRate
    : Math.max(0.46, (9.8 * 9.81) / Math.max(24, fwdSpeed));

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
  const rotResp = clamp(6.0 - (def.mass / 3400), 3.1, 5.4) * gRespScale;
  const rotBlend = 1 - Math.exp(-rotResp * dt);
  plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
  plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
  plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

  const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
  const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
  const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
  plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

  const nb = getPlaneBasis(plane.q);

  // 5. LIFT, THRUST, TURN ENERGY BLEED & INERTIA
  const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
  const airDensity = Math.max(0.28, 1 - altRatio * 0.62);

  const staticPropBoost = 1.0 + 0.42 * clamp(1 - fwdSpeed / (def.takeoffSpeed * 1.25), 0, 1);
  const thrustAcc = (def.maxThrust / def.mass) * plane.throttle * engineMult * staticPropBoost * (0.45 + 0.55 * airDensity);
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
  const liftAcc = clamp(baseLift + maneuverLift, -24, 42);

  if (!plane.onGround || fwdSpeed > def.takeoffSpeed * 0.85) {
    ax += nb.up.x * liftAcc;
    ay += nb.up.y * liftAcc;
    az += nb.up.z * liftAcc;
  }

  const gearDrag = (!plane.onGround && plane.gearRetractable && plane.gearDown && !plane.gearBroken) ? 0.00028 : 0;
  const damageDrag = 1 + (1 - wingIntegrity) * 0.45 + (1 - tailRatio) * 0.15;
  const turnLoad = Math.abs(plane.angVel.p) + Math.abs(plane.angVel.y) * 0.45;
  const dragAcc = ((def.dragCoeff + gearDrag) * speed * speed * airDensity * damageDrag) + (turnLoad * speed * 0.086);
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
        ? (braking ? 8.2 : 0.22)
        : (braking ? 10.5 : 1.35);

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
      plane.vy = Math.max(plane.vy, 4.4);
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
// ==================== TECH TREE AIRCRAFT BUILDER (132 HISTORICAL AIRCRAFT • 6 NATIONS) ====================
// Each nation has:
//   - Fighter line:     2 Tier I free starters + 2 Tier II + 1 Tier III + 1 Tier IV
//   - Interceptor line: 2 Tier I free starters + 2 Tier II + 1 Tier III + 1 Tier IV
//   - Bomber/Atk line:  2 Tier I free starters + 2 Tier II + 1 Tier III + 1 Tier IV
//   - Premium side col: 1 Premium per Tier (I, II, III, IV) — real-money spoiler (disabled for now)

const CLASS_BASE_STATS = {
  fighter: {
    mass:      [720,   2750,  3450,  4100],
    thrust:    [4600,  15600, 20200, 25800],
    maxSpd:    [65,    105,   119,   133],
    diveSpd:   [98,    154,   176,   194],
    stallSpd:  [22,    35,    39,    42],
    pitch:     [1.86,  1.50,  1.38,  1.42],
    roll:      [2.28,  2.10,  2.35,  2.36],
    yaw:       [0.94,  0.76,  0.70,  0.72],
    lift:      [1.60,  1.30,  1.20,  1.24],
    drag:      [0.00120, 0.00072, 0.00062, 0.00053],
    inertia:   [4.9,   3.45,  3.10,  3.10],
    hp:        [115,   180,   210,   225],
    dmg:       [12,    24,    36,    40],
    fireRate:  [11.2,  9.8,   8.4,   9.6],
    muzzle:    [395,   460,   480,   505],
    spread:    [0.014, 0.013, 0.011, 0.011],
    ammo:      [580,   520,   440,   540]
  },
  interceptor: {
    mass:      [860,   3500,  4500,  5350],
    thrust:    [5600,  19800, 27200, 33600],
    maxSpd:    [71,    112,   125,   138],
    diveSpd:   [108,   168,   188,   206],
    stallSpd:  [25,    40,    43,    46],
    pitch:     [1.56,  1.24,  1.20,  1.18],
    roll:      [2.12,  2.18,  2.26,  2.14],
    yaw:       [0.82,  0.66,  0.64,  0.60],
    lift:      [1.42,  1.14,  1.12,  1.06],
    drag:      [0.00108, 0.00063, 0.00057, 0.00049],
    inertia:   [4.2,   2.85,  2.60,  2.35],
    hp:        [135,   215,   255,   295],
    dmg:       [16,    34,    44,    54],
    fireRate:  [9.8,   7.8,   7.6,   7.2],
    muzzle:    [410,   475,   495,   515],
    spread:    [0.013, 0.012, 0.011, 0.010],
    ammo:      [520,   420,   400,   440]
  },
  bomber: {
    mass:      [1450,  5600,  8200,  12200],
    thrust:    [8400,  26500, 38500, 56000],
    maxSpd:    [58,    88,    100,   112],
    diveSpd:   [88,    132,   148,   162],
    stallSpd:  [23,    36,    40,    44],
    pitch:     [1.14,  0.90,  0.80,  0.72],
    roll:      [1.36,  1.18,  1.05,  0.92],
    yaw:       [0.64,  0.54,  0.48,  0.44],
    lift:      [1.55,  1.24,  1.18,  1.12],
    drag:      [0.00138, 0.00088, 0.00078, 0.00068],
    inertia:   [3.4,   2.25,  1.95,  1.70],
    hp:        [185,   325,   420,   540],
    dmg:       [14,    36,    46,    26],
    fireRate:  [8.5,   6.0,   5.6,   6.5],
    muzzle:    [390,   455,   465,   470],
    spread:    [0.016, 0.014, 0.014, 0.015],
    ammo:      [480,   320,   280,   220]
  }
};

// Escalating XP, Silver & Repair tables per tree step (slot 0 & 1 are free starters!)
const TREE_XP_COST     = [0, 0, 1200, 2300, 4400, 8600];
const TREE_PRICE       = [0, 0, 1450, 2600, 4600, 7800];
const TREE_REPAIR_COST = [0, 0,  210,  340,  580,  940];

const TIER_XP_MULT     = { 1: 1.00, 2: 1.32, 3: 1.68, 4: 2.15 };
const TIER_SILVER_MULT = { 1: 1.00, 2: 1.35, 3: 1.75, 4: 2.25 };
const PREMIUM_USD      = { 1: 4.99, 2: 9.99, 3: 19.99, 4: 29.99 };
const PREMIUM_REPAIR   = { 1: 110,  2: 180,  3: 290,   4: 440 };

function buildGunnersForBomber(tier, heavyBomber) {
  const gDmg  = tier === 1 ? 10 : tier === 2 ? 15 : tier === 3 ? 21 : 28;
  const gRate = tier === 1 ? 6.5 : tier === 2 ? 7.8 : tier === 3 ? 8.8 : 9.8;
  const gRange = 460 + tier * 75;
  const turrets = [
    { name: "Rear Gunner", pos: [0, 0.55, -2.1], arc: "rear", damage: gDmg, fireRate: gRate, muzzleSpeed: 460, range: gRange }
  ];
  if (tier >= 2 || heavyBomber) {
    turrets.push(
      { name: "Dorsal Turret", pos: [0, 1.05, -0.4], arc: "dorsal", damage: gDmg, fireRate: gRate, muzzleSpeed: 470, range: gRange }
    );
  }
  if (heavyBomber && tier >= 3) {
    turrets.push(
      { name: "Ventral Turret", pos: [0, -0.95, -0.6], arc: "ventral", damage: gDmg, fireRate: gRate, muzzleSpeed: 470, range: gRange }
    );
  }
  return turrets;
}

function makeAircraft(cfg) {
  const roleClass = cfg.roleClass || "fighter";
  const tier = cfg.tier || 1;
  const tIdx = clamp(tier - 1, 0, 3);
  const b = CLASS_BASE_STATS[roleClass];
  const isStarter = Boolean(cfg.starter);
  const isPremium = Boolean(cfg.premium);
  const isBomber = roleClass === "bomber";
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
    : !(isHeavyBomber && tier >= 3 && !cfg.forceFrontGuns);

  const defaultOffsets = !hasFrontGuns
    ? []
    : cfg.shape === "twin_engine" || cfg.shape === "twin_bomber"
      ? [[-0.35, 0.05, 2.5], [0.35, 0.05, 2.5]]
      : tier === 1
        ? [[-0.40, 0.36, 2.1], [0.40, 0.36, 2.1]]
        : [[-1.9, -0.05, 1.3], [1.9, -0.05, 1.3]];

  const bombCount = isBomber
    ? (cfg.bombCount || (tier === 1 ? 4 : tier === 2 ? 6 : tier === 3 ? 10 : 14))
    : (cfg.bombCount || 0);
  const bombDamage = isBomber
    ? (cfg.bombDamage || (tier === 1 ? 120 : tier === 2 ? 175 : tier === 3 ? 230 : 290))
    : (cfg.bombDamage || 0);
  const bombRadius = isBomber ? (32 + tier * 5) : 0;

  const gunners = isBomber
    ? buildGunnersForBomber(tier, isHeavyBomber)
    : (cfg.gunners || []);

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
    4: "Late WWII"
  };

  return {
    id: cfg.id,
    name: cfg.name,
    nation: cfg.nation,
    roleClass,                                   // "fighter" | "interceptor" | "bomber"
    treeCol: isPremium ? "premium" : roleClass,  // Column in Tech Tree UI
    tier,
    stepIdx,
    starter: isStarter,
    premium: isPremium,
    realPriceUsd: isPremium ? PREMIUM_USD[tier] : 0,
    prevId: cfg.prevId || null,
    xpCost,
    price,
    repairCost,
    xpMult,
    silverMult,
    era: cfg.era || eraByTier[tier],
    role: cfg.role || (roleClass === "fighter" ? "Air Superiority Fighter" : roleClass === "interceptor" ? "High-Altitude Interceptor" : "Tactical Bomber / Attacker"),
    shape: cfg.shape || (tier === 1 ? "biplane" : roleClass === "bomber" ? "twin_bomber" : "monoplane"),
    colorBase: cfg.colorBase || "#576574",
    colorAccent: cfg.colorAccent || "#eab308",
    groundPitch: cfg.groundPitch !== undefined ? cfg.groundPitch : (cfg.shape === "twin_engine" ? 0.02 : 0.19),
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
    weaponName: cfg.weaponName || (hasFrontGuns ? (tier >= 3 ? "2x 20mm + 2x 12.7mm" : "4x 7.7mm MG") : "Defensive Turrets Only"),
    gunOffsets: cfg.gunOffsets || defaultOffsets,
    damage: hasFrontGuns ? Math.round(b.dmg[tIdx] * dmgM) : 0,
    fireRate: hasFrontGuns ? Number((b.fireRate[tIdx] * (cfg.roFM || 1.0)).toFixed(1)) : 0,
    muzzleSpeed: Math.round(b.muzzle[tIdx]),
    spread: b.spread[tIdx],
    ammo: hasFrontGuns ? Math.round(b.ammo[tIdx] * (cfg.ammoM || 1.0)) : 0,
    bombCount,
    bombDamage,
    bombRadius,
    bombDropInterval: isHeavyBomber ? 0.24 : 0.30,
    gunners,
    pros: cfg.pros || (isBomber ? "High-altitude airspawn • Heavy base bomb load • Auto/Manual defensive gunners" : roleClass === "interceptor" ? "Airspawn altitude advantage • High climb & heavy burst cannons" : "Agile dogfighter • Responsive turn & roll handling"),
    cons: cfg.cons || (isBomber ? "Heavy & sluggish turn rate • Vulnerable without fighter escort" : roleClass === "interceptor" ? "Wider turn circle • Higher stall speed" : "Lighter armor than attackers & heavy interceptors")
  };
}

// Helper to wire a nation's 3 regular tech lines (2 free T1 starters + 2 T2 + 1 T3 + 1 T4) + 4 Tier Premiums
function registerNationTree(store, nation, palette, lines, premiums) {
  const tiers = [1, 1, 2, 2, 3, 4];
  for (const roleClass of ["fighter", "interceptor", "bomber"]) {
    const entries = lines[roleClass] || [];
    let prevId = null;
    entries.forEach((e, idx) => {
      const tier = tiers[idx] || 4;
      const isStarter = idx < 2;
      const obj = makeAircraft({
        ...e,
        nation,
        roleClass,
        tier,
        stepIdx: idx,
        starter: isStarter,
        premium: false,
        prevId: idx >= 2 ? prevId : null,
        colorBase: e.colorBase || palette[roleClass] || palette.base,
        colorAccent: e.colorAccent || palette.accent
      });
      store[obj.id] = obj;
      prevId = obj.id;
    });
  }

  (premiums || []).forEach((p, idx) => {
    const obj = makeAircraft({
      ...p,
      nation,
      tier: p.tier || (idx + 1),
      starter: false,
      premium: true,
      prevId: null,
      colorBase: p.colorBase || palette.premiumBase,
      colorAccent: p.colorAccent || palette.premiumAccent
    });
    store[obj.id] = obj;
  });
}

export const AIRCRAFT = {};

// ==================== 1. USA TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "usa", {
  fighter: "#54634f", interceptor: "#5d6975", bomber: "#4b5a46", accent: "#dc2626",
  premiumBase: "#b8c4d0", premiumAccent: "#f59e0b"
}, {
  fighter: [
    { id: "usa_p26_peashooter", name: "P-26A Peashooter", shape: "monoplane", agiM: 1.05, weaponName: "2x 7.62mm Browning", role: "Starter Light Fighter" },
    { id: "usa_f3f2",           name: "F3F-2 Flying Barrel", shape: "biplane", agiM: 1.08, spdM: 0.96, weaponName: "1x 12.7mm + 1x 7.62mm", role: "Naval Biplane Dogfighter" },
    { id: "p40e_warhawk",       name: "P-40E Warhawk", shape: "monoplane_angular", hpM: 1.15, spdM: 1.02, agiM: 0.92, weaponName: "6x 12.7mm .50 Cal", role: "Rugged Dive Fighter" },
    { id: "usa_f4f_wildcat",    name: "F4F-4 Wildcat", shape: "heavy_monoplane", hpM: 1.18, agiM: 0.98, weaponName: "6x 12.7mm .50 Cal", role: "Sturdy Carrier Fighter" },
    { id: "usa_f4u1d_corsair",  name: "F4U-1D Corsair", shape: "heavy_monoplane", spdM: 1.05, hpM: 1.10, weaponName: "6x 12.7mm M2 .50 Cal", role: "High-Speed Naval Fighter" },
    { id: "p51d_mustang",       name: "P-51D Mustang", shape: "monoplane_angular", colorBase: "#cbd5e1", spdM: 1.06, rollM: 1.08, weaponName: "6x 12.7mm M2 Late", role: "Fastest Escort Superprop" }
  ],
  interceptor: [
    { id: "usa_p36a_hawk",      name: "P-36A Hawk", shape: "monoplane", spdM: 1.02, weaponName: "1x 12.7mm + 1x 7.62mm", role: "Starter Airspawn Interceptor" },
    { id: "usa_f2a_buffalo",    name: "F2A-1 Buffalo", shape: "heavy_monoplane", agiM: 1.04, weaponName: "2x 12.7mm Browning", role: "Compact Naval Interceptor" },
    { id: "usa_p39n_airacobra", name: "P-39N Airacobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm M4 + 4x 7.62mm", role: "37mm Bomber Hunter" },
    { id: "usa_p38g_lightning", name: "P-38G Lightning", shape: "twin_engine", groundPitch: 0.02, spdM: 1.04, weaponName: "1x 20mm + 4x 12.7mm (Nose)", role: "Twin-Boom High Interceptor" },
    { id: "usa_p63a_kingcobra", name: "P-63A Kingcobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.15, spdM: 1.03, weaponName: "1x 37mm M10 + 4x 12.7mm", role: "Heavy Cannon Interceptor" },
    { id: "p47_thunderbolt",    name: "P-47D Jug", shape: "heavy_monoplane", colorBase: "#717c89", hpM: 1.14, spdM: 1.02, weaponName: "8x 12.7mm .50 Cal HMG", role: "Armored Dive Brawler" }
  ],
  bomber: [
    { id: "usa_sbd3_dauntless", name: "SBD-3 Dauntless", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 125, weaponName: "2x 12.7mm + Rear Gunner", role: "Starter Dive Bomber" },
    { id: "usa_tbd1_devastator",name: "TBD-1 Devastator", shape: "monoplane", hasFrontGuns: true, bombCount: 5, bombDamage: 115, weaponName: "1x 7.62mm + Rear Gunner", role: "Naval Light Bomber" },
    { id: "usa_a20g_havoc",     name: "A-20G Havoc", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 6, bombDamage: 165, weaponName: "6x 12.7mm + 2 Turrets", role: "Fast Twin Attack Bomber" },
    { id: "usa_b25j_mitchell",  name: "B-25J Mitchell", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 185, weaponName: "5x 12.7mm + 2 Turrets", role: "Medium Tactical Bomber" },
    { id: "usa_b17e_fortress",  name: "B-17E Flying Fortress", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.25, bombCount: 12, bombDamage: 235, weaponName: "3x .50 Cal Defensive Turrets", role: "Heavy Strategic Fortress" },
    { id: "usa_b24d_liberator", name: "B-24D Liberator", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.28, bombCount: 16, bombDamage: 280, weaponName: "3x Heavy .50 Cal Turrets", role: "Long-Range Heavy Bomber" }
  ]
}, [
  { id: "usa_prem_f3f_galer",  name: "Galer's F3F-2 ★",   tier: 1, roleClass: "fighter",     shape: "biplane",     agiM: 1.12, weaponName: "2x 12.7mm Custom MG", role: "Premium Ace Biplane" },
  { id: "usa_prem_p40c_tiger", name: "Flying Tiger P-40C ★", tier: 2, roleClass: "fighter",  shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 12.7mm + 4x 7.62mm", role: "Premium AVG Fighter" },
  { id: "xp50",                name: "XP-50 Skyrocket ★", tier: 3, roleClass: "interceptor", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x .50 Cal", role: "Premium Rocket-Climb Twin" },
  { id: "usa_prem_btd1",       name: "BTD-1 Destroyer ★", tier: 4, roleClass: "bomber",      shape: "heavy_monoplane", hasFrontGuns: true, forceFrontGuns: true, bombCount: 10, bombDamage: 295, weaponName: "2x 20mm AN/M2 + Gunner", role: "Premium Heavy Dive Bomber" }
]);

// ==================== 2. GERMANY TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "germany", {
  fighter: "#4b5563", interceptor: "#525b66", bomber: "#3f4a41", accent: "#eab308",
  premiumBase: "#374151", premiumAccent: "#f59e0b"
}, {
  fighter: [
    { id: "fokker_dr1",         name: "Dr.I Triplane", shape: "triplane", colorBase: "#991b1b", colorAccent: "#1f2937", agiM: 1.08, spdM: 0.94, weaponName: "2x 7.92mm Spandau", role: "Starter Triplane Dogfighter" },
    { id: "ger_he51_b1",        name: "He 51 B-1", shape: "biplane", agiM: 1.04, weaponName: "2x 7.92mm MG 17", role: "Starter Biplane Fighter" },
    { id: "bf109_e",            name: "Bf 109 E-4", shape: "monoplane_angular", spdM: 1.04, dmgM: 1.10, weaponName: "2x 20mm MG FF + 2x 7.92mm", role: "Energy Boom & Zoom Fighter" },
    { id: "ger_bf109_f4",       name: "Bf 109 F-4", shape: "monoplane_angular", spdM: 1.06, agiM: 1.02, weaponName: "1x 20mm MG 151 + 2x 7.92mm", role: "Refined Energy Fighter" },
    { id: "fw190_a5",           name: "Fw 190 A-5", shape: "heavy_monoplane", rollM: 1.24, dmgM: 1.12, weaponName: "4x 20mm MG 151/20", role: "Roll-Rate Butcher Bird" },
    { id: "bf109_g6",           name: "Bf 109 G-6", shape: "monoplane_angular", colorAccent: "#f8fafc", dmgM: 1.25, weaponName: "1x 30mm MK108 + 2x 20mm", role: "Heavy-Gunned Late Ace" }
  ],
  interceptor: [
    { id: "ger_he112_a0",       name: "He 112 A-0", shape: "monoplane", dmgM: 1.15, weaponName: "1x 20mm MG C/30L", role: "Starter Cannon Interceptor" },
    { id: "ger_bf109_b1",       name: "Bf 109 B-1", shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 7.92mm MG 17", role: "Fast Early Interceptor" },
    { id: "ger_bf110_c7",       name: "Bf 110 C-7", shape: "twin_engine", dmgM: 1.18, hpM: 1.15, weaponName: "2x 20mm + 4x 7.92mm", role: "Twin-Engine Zerstörer" },
    { id: "ger_me410_a1",       name: "Me 410 A-1", shape: "twin_engine", spdM: 1.05, dmgM: 1.15, weaponName: "2x 20mm + 2x 13mm", role: "High-Speed Heavy Hunter" },
    { id: "ger_do335_a0",       name: "Do 335 A-0 Pfeil", shape: "heavy_monoplane", groundPitch: 0.02, spdM: 1.08, dmgM: 1.20, weaponName: "1x 30mm + 2x 20mm", role: "Push-Pull Bomber Killer" },
    { id: "ger_ta152_h1",       name: "Ta 152 H-1", shape: "monoplane_angular", spdM: 1.06, agiM: 1.08, weaponName: "1x 30mm + 2x 20mm", role: "High-Altitude Superprop" }
  ],
  bomber: [
    { id: "ger_hs123_a1",       name: "Hs 123 A-1", shape: "biplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "2x 7.92mm + Rear MG", role: "Starter Biplane Dive Bomber" },
    { id: "ger_ju87_b2",        name: "Ju 87 B-2 Stuka", shape: "monoplane_angular", hasFrontGuns: true, bombCount: 5, bombDamage: 135, weaponName: "2x 7.92mm + Rear Gunner", role: "Iconic Dive Bomber" },
    { id: "ger_ju87_d5",        name: "Ju 87 D-5", shape: "monoplane_angular", hasFrontGuns: true, forceFrontGuns: true, bombCount: 6, bombDamage: 175, weaponName: "2x 20mm MG 151 + Rear Gunner", role: "Cannon Dive Attacker" },
    { id: "ger_he111_h6",       name: "He 111 H-6", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.14, bombCount: 10, bombDamage: 180, weaponName: "2x Defensive Turrets", role: "Medium Level Bomber" },
    { id: "ger_ju88_a4",        name: "Ju 88 A-4", shape: "twin_bomber", hasFrontGuns: false, spdM: 1.06, bombCount: 12, bombDamage: 225, weaponName: "3x Defensive Turrets", role: "Fast Multi-Role Bomber" },
    { id: "ger_he177_a5",       name: "He 177 A-5 Greif", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCount: 16, bombDamage: 290, weaponName: "3x 13mm/20mm Turrets", role: "Heavy Strategic Bomber" }
  ]
}, [
  { id: "ger_prem_flegel_109", name: "Flegel's Bf 109A ★", tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 7.92mm MG 17", role: "Premium Legion Condor Ace" },
  { id: "ger_prem_bv238_mini", name: "He 111 H-16 Ace ★",  tier: 2, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 195, weaponName: "2x Heavy Defensive Turrets", role: "Premium Medium Bomber" },
  { id: "ger_prem_ta154",      name: "Ta 154 A-1 Moskito ★", tier: 3, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm", role: "Premium Night Interceptor" },
  { id: "ger_prem_fw190_d13",  name: "Fw 190 D-13 Dora ★", tier: 4, roleClass: "fighter",     shape: "heavy_monoplane", spdM: 1.06, rollM: 1.20, weaponName: "3x 20mm MG 151/20", role: "Premium Long-Nose Ace" }
]);

// ==================== 3. USSR TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "ussr", {
  fighter: "#4c6642", interceptor: "#52636b", bomber: "#3f5338", accent: "#dc2626",
  premiumBase: "#64748b", premiumAccent: "#ef4444"
}, {
  fighter: [
    { id: "ussr_i15_m22",       name: "I-15 M-22", shape: "biplane", agiM: 1.08, weaponName: "4x 7.62mm PV-1", role: "Starter Agile Biplane" },
    { id: "ussr_i16_type5",     name: "I-16 Type 5 Ishak", shape: "monoplane", agiM: 1.05, rollM: 1.12, weaponName: "2x 7.62mm ShKAS", role: "Starter Stubby Monoplane" },
    { id: "yak1",               name: "Yak-1", shape: "monoplane", agiM: 1.02, weaponName: "1x 20mm ShVAK + 2x 7.62mm", role: "Low-Altitude All-Rounder" },
    { id: "ussr_la5",           name: "La-5", shape: "heavy_monoplane", spdM: 1.04, dmgM: 1.10, weaponName: "2x 20mm ShVAK", role: "Radial Energy Brawler" },
    { id: "ussr_yak9t",         name: "Yak-9T", shape: "monoplane", dmgM: 1.24, weaponName: "1x 37mm NS-37 + 1x 12.7mm", role: "37mm Sniper Fighter" },
    { id: "yak3",               name: "Yak-3", shape: "monoplane", colorBase: "#5c6e78", agiM: 1.10, spdM: 1.02, weaponName: "1x 20mm + 2x 12.7mm", role: "Featherlight Late Ace" }
  ],
  interceptor: [
    { id: "ussr_i153_chaika",   name: "I-153 M-62 Chaika", shape: "biplane", agiM: 1.10, weaponName: "4x 7.62mm ShKAS", role: "Starter Rapid-Fire Biplane" },
    { id: "ussr_mig3_15",       name: "MiG-3-15", shape: "monoplane_angular", spdM: 1.08, weaponName: "1x 12.7mm + 2x 7.62mm", role: "High-Altitude Starter" },
    { id: "ussr_lagg3_35",      name: "LaGG-3-35", shape: "monoplane", hpM: 1.06, dmgM: 1.05, weaponName: "1x 20mm + 1x 12.7mm", role: "Nose-Cannon Interceptor" },
    { id: "ussr_pe3_bis",       name: "Pe-3 bis", shape: "twin_engine", hpM: 1.14, weaponName: "1x 20mm + 2x 12.7mm", role: "Twin-Engine Heavy Hunter" },
    { id: "ussr_la7",           name: "La-7", shape: "heavy_monoplane", spdM: 1.04, agiM: 1.06, weaponName: "2x 20mm ShVAK", role: "Low-Alt Speed Demon" },
    { id: "ussr_i185_m71",      name: "I-185 (M-71)", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.16, weaponName: "3x 20mm ShVAK", role: "High-Climb Rocket Radial" }
  ],
  bomber: [
    { id: "ussr_bb1",           name: "BB-1 (Su-2)", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 125, weaponName: "4x 7.62mm + Rear Gunner", role: "Starter Light Attacker" },
    { id: "ussr_sb2m_100",      name: "SB 2M-100", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 115, weaponName: "2x ShKAS Defensive Turrets", role: "Starter Twin Bomber" },
    { id: "ussr_pe2_1",         name: "Pe-2-1 Peshka", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 6, bombDamage: 175, weaponName: "2x 7.62mm + 2 Turrets", role: "Fast Dive Bomber" },
    { id: "ussr_il4",           name: "IL-4", shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 185, weaponName: "2x Defensive Turrets", role: "Long-Range Medium Bomber" },
    { id: "il2_sturmovik",      name: "IL-2 Sturmovik", shape: "armored_monoplane", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.15, dmgM: 1.22, bombCount: 6, bombDamage: 205, weaponName: "2x 23mm VYa + Rear Gunner", role: "Armored Flying Tank" },
    { id: "ussr_pe8",           name: "Pe-8", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.30, bombCount: 14, bombDamage: 320, weaponName: "3x 20mm/12.7mm Turrets", role: "4-Engine Strategic Giant" }
  ]
}, [
  { id: "ussr_prem_zhukovsky", name: "Zhukovsky's I-153 ★", tier: 1, roleClass: "fighter",     shape: "biplane",     agiM: 1.14, weaponName: "4x 7.62mm Rapid ShKAS", role: "Premium Ace Chaika" },
  { id: "ussr_prem_p39k",      name: "P-39K-1 Lend-Lease ★", tier: 2, roleClass: "interceptor", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm + 4x 7.62mm", role: "Premium Soviet Cobra" },
  { id: "ussr_prem_be6_b25",   name: "B-25J-30 Soviet ★",   tier: 3, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 10, bombDamage: 235, weaponName: "5x 12.7mm + 2 Turrets", role: "Premium Lend-Lease Bomber" },
  { id: "ussr_prem_yak3_vk107",name: "Yak-3 (VK-107) ★",    tier: 4, roleClass: "fighter",     shape: "monoplane",   spdM: 1.06, agiM: 1.12, weaponName: "2x 20mm B-20S", role: "Premium Super-Yak Ace" }
]);

// ==================== 4. BRITAIN TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "britain", {
  fighter: "#4d6b47", interceptor: "#526659", bomber: "#455442", accent: "#d4a373",
  premiumBase: "#3b5949", premiumAccent: "#facc15"
}, {
  fighter: [
    { id: "sopwith_camel",      name: "Camel F.1", shape: "biplane", colorBase: "#6b705c", agiM: 1.06, weaponName: "2x 7.7mm Vickers MG", role: "Starter WWI Dogfighter" },
    { id: "uk_fury_mk1",        name: "Fury Mk.I", shape: "biplane", agiM: 1.04, spdM: 1.02, weaponName: "2x 7.7mm Vickers", role: "Starter Interwar Biplane" },
    { id: "hurricane_mk2",      name: "Hurricane Mk.II", shape: "monoplane", colorBase: "#576847", hpM: 1.12, agiM: 1.02, weaponName: "12x 7.7mm Browning", role: "Forgiving Gun Platform" },
    { id: "spitfire_mk1",       name: "Spitfire Mk.I", shape: "monoplane", agiM: 1.06, spdM: 1.03, weaponName: "8x 7.7mm Browning", role: "Iconic Turn & Energy Fighter" },
    { id: "uk_spitfire_mk5c",   name: "Spitfire Mk.Vc", shape: "monoplane", agiM: 1.08, dmgM: 1.12, weaponName: "4x 20mm Hispano", role: "Quad-Cannon Turn Fighter" },
    { id: "spitfire_mk9",       name: "Spitfire LF Mk.IX", shape: "monoplane", colorBase: "#475c48", colorAccent: "#e2e8f0", agiM: 1.10, spdM: 1.02, weaponName: "2x 20mm + 2x .50 Cal", role: "Supreme Climb & Turn Ace" }
  ],
  interceptor: [
    { id: "uk_gladiator_mk2",   name: "Gladiator Mk.II", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning", role: "Starter Armored Biplane" },
    { id: "uk_nimrod_mk2",      name: "Nimrod Mk.II", shape: "biplane", spdM: 1.02, weaponName: "2x 7.7mm Vickers", role: "Naval Fleet Interceptor" },
    { id: "uk_beaufighter_6c",  name: "Beaufighter Mk.VIc", shape: "twin_engine", hpM: 1.20, dmgM: 1.20, weaponName: "4x 20mm + 6x 7.7mm", role: "Twin-Engine Heavy Destroyer" },
    { id: "uk_typhoon_mk1b",    name: "Typhoon Mk.Ib", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.15, weaponName: "4x 20mm Hispano", role: "Low-Alt Speed Interceptor" },
    { id: "uk_mosquito_fb6",    name: "Mosquito FB Mk.VI", shape: "twin_engine", spdM: 1.04, dmgM: 1.18, weaponName: "4x 20mm + 4x 7.7mm", role: "Wooden Wonder Striker" },
    { id: "uk_tempest_mk5",     name: "Tempest Mk.V", shape: "heavy_monoplane", spdM: 1.06, hpM: 1.08, weaponName: "4x 20mm Hispano Mk.V", role: "Late-War Speed Monster" }
  ],
  bomber: [
    { id: "uk_swordfish_mk1",   name: "Swordfish Mk.I", shape: "biplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "1x 7.7mm + Rear Gunner", role: "Starter Biplane Striker" },
    { id: "uk_blenheim_mk4",    name: "Blenheim Mk.IV", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 5, bombDamage: 125, weaponName: "1x 7.7mm + Dorsal Turret", role: "Starter Light Twin Bomber" },
    { id: "uk_beaufort_mk8",    name: "Beaufort Mk.VIII", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 175, weaponName: "2x 12.7mm Turrets", role: "Coastal Medium Bomber" },
    { id: "uk_wellington_mk1",  name: "Wellington Mk.Ic", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.16, bombCount: 10, bombDamage: 185, weaponName: "2x Defensive Turrets", role: "Geodesic Night Bomber" },
    { id: "uk_halifax_b3",      name: "Halifax B Mk.IIIa", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.22, bombCount: 12, bombDamage: 245, weaponName: "3x Quad-MG Turrets", role: "4-Engine Heavy Bomber" },
    { id: "uk_lancaster_b1",    name: "Lancaster B Mk.I", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.26, bombCount: 16, bombDamage: 300, weaponName: "3x Quad-7.7mm Turrets", role: "Grand Slam Heavy Bomber" }
  ]
}, [
  { id: "uk_prem_tuck_glad",  name: "Tuck's Gladiator ★", tier: 1, roleClass: "fighter",     shape: "biplane",     agiM: 1.12, weaponName: "4x 7.7mm Ace Belt", role: "Premium RAF Biplane" },
  { id: "uk_prem_boomerang",  name: "Boomerang Mk.I ★",   tier: 2, roleClass: "fighter",     shape: "heavy_monoplane", agiM: 1.08, dmgM: 1.14, weaponName: "2x 20mm + 4x 7.7mm", role: "Premium RAAF Brawler" },
  { id: "uk_prem_wyvern_mb5", name: "Hornet Prototype ★", tier: 3, roleClass: "interceptor", shape: "twin_engine", spdM: 1.08, weaponName: "4x 20mm Hispano", role: "Premium Twin Interceptor" },
  { id: "uk_prem_spit_14c",   name: "Spitfire Mk.XIVc ★", tier: 4, roleClass: "fighter",     shape: "monoplane",   spdM: 1.05, agiM: 1.12, weaponName: "2x 20mm + 4x 7.7mm", role: "Premium Griffon Ace" }
]);

// ==================== 5. JAPAN TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "japan", {
  fighter: "#c7c9bc", interceptor: "#556b4e", bomber: "#3d5440", accent: "#b91c1c",
  premiumBase: "#d6d3c4", premiumAccent: "#dc2626"
}, {
  fighter: [
    { id: "jpn_ki10_ii",        name: "Ki-10-II Perry", shape: "biplane", agiM: 1.12, weaponName: "2x 7.7mm Type 89", role: "Starter Helicopter Biplane" },
    { id: "jpn_a5m4",           name: "A5M4 Claude", shape: "monoplane", agiM: 1.10, weaponName: "2x 7.7mm Type 97", role: "Starter Agile Naval Monoplane" },
    { id: "a6m2_zero",          name: "A6M2 Zero", shape: "monoplane", agiM: 1.15, hpM: 0.80, weaponName: "2x 20mm + 2x 7.7mm", role: "Ultimate WWII Turn Fighter" },
    { id: "jpn_ki43_iii",       name: "Ki-43-III Hayabusa", shape: "monoplane", colorBase: "#4f6647", agiM: 1.14, hpM: 0.86, weaponName: "2x 20mm Ho-5", role: "Ultra-Nimble Army Fighter" },
    { id: "ki61_hien",          name: "Ki-61-I Hien", shape: "monoplane_angular", colorBase: "#495e42", spdM: 1.02, agiM: 1.04, weaponName: "2x 20mm + 2x 12.7mm", role: "Tough Inline Energy Fighter" },
    { id: "jpn_n1k2_shiden",    name: "N1K2-J Shiden-Kai", shape: "heavy_monoplane", colorBase: "#3b523b", agiM: 1.08, dmgM: 1.14, weaponName: "4x 20mm Type 99", role: "Late-War Naval Superprop" }
  ],
  interceptor: [
    { id: "jpn_ki27_otsu",      name: "Ki-27 Otsu", shape: "monoplane", agiM: 1.12, weaponName: "2x 7.7mm Type 89", role: "Starter Turn Interceptor" },
    { id: "jpn_ki44_i",         name: "Ki-44-I Shoki", shape: "heavy_monoplane", spdM: 1.06, weaponName: "2x 12.7mm + 2x 7.7mm", role: "Starter Climb Rocket" },
    { id: "jpn_ki45_tei",       name: "Ki-45 Toryu", shape: "twin_engine", dmgM: 1.20, weaponName: "1x 37mm + 2x 20mm", role: "Twin-Engine Bomber Killer" },
    { id: "jpn_j2m2_raiden",    name: "J2M2 Raiden", shape: "heavy_monoplane", spdM: 1.05, agiM: 1.02, weaponName: "2x 20mm + 2x 7.7mm", role: "High-Climb Naval Interceptor" },
    { id: "jpn_ki84_ko",        name: "Ki-84 Ko Hayate", shape: "monoplane", spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x 12.7mm", role: "Fast Agile Army Ace" },
    { id: "jpn_j7w1_shinden",   name: "J7W1 Shinden", shape: "monoplane_angular", groundPitch: 0.02, spdM: 1.08, dmgM: 1.30, weaponName: "4x 30mm Type 5", role: "Quad-30mm Bomber Shredder" }
  ],
  bomber: [
    { id: "jpn_d3a1_val",       name: "D3A1 Val", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "2x 7.7mm + Rear Gunner", role: "Starter Carrier Dive Bomber" },
    { id: "jpn_b5n2_kate",      name: "B5N2 Kate", shape: "monoplane", hasFrontGuns: false, bombCount: 5, bombDamage: 130, weaponName: "Rear Defensive Gunner", role: "Starter Naval Level Bomber" },
    { id: "jpn_b7a2_ryusei",    name: "B7A2 Ryusei", shape: "monoplane", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.15, bombCount: 6, bombDamage: 175, weaponName: "2x 20mm + Rear Gunner", role: "Agile Torpedo/Dive Bomber" },
    { id: "jpn_ki49_donryu",    name: "Ki-49-II Donryu", shape: "twin_bomber", hasFrontGuns: false, bombCount: 10, bombDamage: 185, weaponName: "2x 20mm/7.7mm Turrets", role: "Fast Medium Bomber" },
    { id: "jpn_g4m1_betty",     name: "G4M1 Betty", shape: "twin_bomber", hasFrontGuns: false, bombCount: 12, bombDamage: 230, weaponName: "3x 20mm/7.7mm Turrets", role: "Long-Range Naval Bomber" },
    { id: "jpn_g8n1_renzan",    name: "G8N1 Renzan", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCount: 14, bombDamage: 290, weaponName: "3x Twin-20mm Death Star", role: "Heavily Armed 4-Engine Bomber" }
  ]
}, [
  { id: "jpn_prem_hagiri_a5m", name: "Hagiri's A5M4 ★",  tier: 1, roleClass: "fighter",     shape: "monoplane", agiM: 1.15, weaponName: "2x 7.7mm Ace MG", role: "Premium Naval Ace" },
  { id: "jpn_prem_ki44_ii",    name: "Ki-44-II Otsu ★",  tier: 2, roleClass: "interceptor", shape: "heavy_monoplane", dmgM: 1.24, weaponName: "2x 40mm + 2x 12.7mm", role: "Premium Heavy Cannon Climber" },
  { id: "jpn_prem_a6m5_ko",    name: "A6M5 Ko Zero ★",   tier: 3, roleClass: "fighter",     shape: "monoplane", agiM: 1.16, weaponName: "2x 20mm + 2x 7.7mm", role: "Premium Carrier Legend" },
  { id: "jpn_prem_ki87",       name: "Ki-87 High-Alt ★", tier: 4, roleClass: "interceptor", shape: "heavy_monoplane", spdM: 1.07, dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm", role: "Premium Turbo Interceptor" }
]);

// ==================== 6. CHINA TECH TREE (22 AIRCRAFT) ====================
registerNationTree(AIRCRAFT, "china", {
  fighter: "#546b54", interceptor: "#4d5d6b", bomber: "#465744", accent: "#2563eb",
  premiumBase: "#64748b", premiumAccent: "#38bdf8"
}, {
  fighter: [
    { id: "chn_hawk_iii",       name: "Hawk III (BF2C)", shape: "biplane", agiM: 1.06, weaponName: "1x 12.7mm + 1x 7.62mm", role: "Starter ROC Biplane" },
    { id: "chn_i15bis",         name: "I-15bis (ROC)", shape: "biplane", agiM: 1.08, weaponName: "4x 7.62mm PV-1", role: "Starter Agile Biplane" },
    { id: "chn_i16_type10",     name: "I-16 Type 10", shape: "monoplane", agiM: 1.06, rollM: 1.12, weaponName: "4x 7.62mm ShKAS", role: "Agile Early Monoplane" },
    { id: "chn_p40e_roc",       name: "P-40E (ROC)", shape: "monoplane_angular", hpM: 1.14, weaponName: "6x 12.7mm .50 Cal", role: "Rugged AVG Warhawk" },
    { id: "chn_p47d_roc",       name: "P-47D-28 (ROC)", shape: "heavy_monoplane", hpM: 1.16, spdM: 1.04, weaponName: "8x 12.7mm .50 Cal", role: "Heavy Dive Fighter" },
    { id: "chn_p51k",           name: "P-51K Mustang", shape: "monoplane_angular", colorBase: "#cbd5e1", spdM: 1.06, weaponName: "6x 12.7mm M2 Late", role: "High-Speed Late Escort" }
  ],
  interceptor: [
    { id: "chn_gladiator_i",    name: "Gladiator Mk.I (ROC)", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning", role: "Starter Biplane Interceptor" },
    { id: "chn_cw21",           name: "CW-21 Demon", shape: "monoplane", spdM: 1.06, agiM: 1.08, weaponName: "2x 12.7mm + 2x 7.62mm", role: "Lightweight Rocket Climber" },
    { id: "chn_p43_lancer",     name: "P-43A-1 Lancer", shape: "heavy_monoplane", spdM: 1.04, weaponName: "4x 12.7mm Browning", role: "High-Alt Turbo Interceptor" },
    { id: "chn_ki61_captured",  name: "Ki-61-I (PLAAF)", shape: "monoplane_angular", agiM: 1.04, weaponName: "2x 20mm + 2x 12.7mm", role: "Balanced Energy Interceptor" },
    { id: "chn_p38l_roc",       name: "P-38L-1 (ROC)", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, weaponName: "1x 20mm + 4x 12.7mm", role: "Twin-Boom High Hunter" },
    { id: "chn_la9_plaaf",      name: "La-9 (PLAAF)", shape: "heavy_monoplane", spdM: 1.06, dmgM: 1.24, weaponName: "4x 23mm NS-23", role: "Quad-23mm Superprop" }
  ],
  bomber: [
    { id: "chn_v11_vultee",     name: "V-11G Vultee", shape: "monoplane", hasFrontGuns: true, bombCount: 4, bombDamage: 120, weaponName: "4x 7.62mm + Rear Gunner", role: "Starter Light Attack Bomber" },
    { id: "chn_martin_b10",     name: "Martin 139WC", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 120, weaponName: "2x Defensive Turrets", role: "Starter Twin Bomber" },
    { id: "chn_sb2m_103",       name: "SB 2M-103U (ROC)", shape: "twin_bomber", hasFrontGuns: false, bombCount: 6, bombDamage: 175, weaponName: "2x ShKAS Turrets", role: "Medium Tactical Bomber" },
    { id: "chn_b25j_roc",       name: "B-25J-30 (ROC)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCount: 8, bombDamage: 185, weaponName: "5x 12.7mm + 2 Turrets", role: "Twin-Engine Gunship Bomber" },
    { id: "chn_mosquito_fb",    name: "Mosquito FB.26", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.08, bombCount: 8, bombDamage: 230, weaponName: "4x 20mm + 4x 7.7mm", role: "High-Speed Strike Bomber" },
    { id: "chn_tu2s_44",        name: "Tu-2S-44 (PLAAF)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCount: 12, bombDamage: 285, weaponName: "2x 20mm + 3 Turrets", role: "Elite Late Tactical Bomber" }
  ]
}, [
  { id: "chn_prem_h81a2",      name: "H-81A-2 Flying Tiger ★", tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 12.7mm + 4x 7.62mm", role: "Premium AVG Legend" },
  { id: "chn_prem_ki45_hei",   name: "Ki-45 Hei (ROC) ★",      tier: 2, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "1x 37mm + 1x 20mm", role: "Premium Captured Hunter" },
  { id: "chn_prem_a6m2_roc",   name: "A6M2 Zero (ROC) ★",      tier: 3, roleClass: "fighter",     shape: "monoplane",   agiM: 1.15, weaponName: "2x 20mm + 2x 7.7mm", role: "Premium Trophy Zero" },
  { id: "chn_prem_p51d20",     name: "P-51D-20 Ace ★",         tier: 4, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.07, weaponName: "6x 12.7mm M2 Late", role: "Premium High-Alt Escort" }
]);

export const AIRCRAFT_LIST = Object.values(AIRCRAFT);

export function getDefaultStarterIds() {
  return AIRCRAFT_LIST.filter((a) => a.starter).map((a) => a.id);
}

export function getAircraftForTierBand(anchorTier) {
  const minT = Math.max(1, anchorTier - 1);
  const maxT = Math.min(4, anchorTier + 1);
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

  // Class match check (flying bomber to research fighter reduces XP!)
  if (sourceDef.roleClass !== targetDef.roleClass) {
    eff *= sourceDef.premium ? 0.85 : 0.55;
    notes.push("Cross-class penalty");
  }

  // Tier difference check (researching higher tier from lower tier reduces XP!)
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
