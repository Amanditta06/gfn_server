// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math, 17 WWI/WWII Aircraft,
// 10 Historical WWII Maps (5 Biomes x Flat/Mountainous), O(1) Height Cache
// & Shared Authoritative/Client-Predicted Flight Kinematics
// =========================================================================

export const HA_CONFIG = {
  mapHalfSize: 3200,         // 6.4km x 6.4km airspace
  maxCeiling: 1750,          // Max flight altitude (m)
  teamSize: 5,               // 5 vs 5
  queueDurationSec: 120,     // 2 minutes PvP queue before bot backfill
  matchDurationSec: 600,     // 10-minute air battle
  teamTickets: 15,
  respawnDelaySec: 5.0,
  repairDurationSec: 10.0,   // Must stay stopped on friendly runway for 10s
  ejectHoldSec: 2.0,         // Hold J for 2s to eject
  botModeRewardMult: 0.30,   // Instant Solo vs Bots pays 30% Silver
  runways: {
    blue: { team: "blue", x: 0, z:  2150, heading: Math.PI, length: 480, width: 64, y: 14 }, // Faces North (-Z)
    red:  { team: "red",  x: 0, z: -2150, heading: 0,       length: 480, width: 64, y: 14 }  // Faces South (+Z)
  }
};

export const NATIONS = [
  { id: "all",     label: "All Nations", flag: "🌍" },
  { id: "usa",     label: "USA",         flag: "🇺🇸" },
  { id: "germany", label: "Germany",     flag: "🇩🇪" },
  { id: "ussr",    label: "USSR",        flag: "🇷🇺" },
  { id: "britain", label: "Britain",     flag: "🇬🇧" },
  { id: "japan",   label: "Japan",       flag: "🇯🇵" }
];

export const TIER_ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV" };

// ==================== 10 HISTORICAL WWII MAPS (5 BIOMES x FLAT / MOUNTAINOUS) ====================
export const MAPS = {
  // 1. FIELDS & FARMLANDS (Flat & Mountainous)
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

  // 2. COASTAL FRONTS (Flat & Mountainous)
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

  // 3. OCEAN & ISLANDS (Flat & Mountainous)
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

  // 4. DESERT THEATERS (Flat & Mountainous)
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

  // 5. ARCTIC FRONTS (Flat & Mountainous)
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

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 85));
    const dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 95));
    const dist = Math.hypot(dx, dz);
    if (dist < 280) {
      const smooth = smoothstep01(1 - dist / 280);
      h = h * (1 - smooth) + rw.y * smooth;
    }
  }

  return Math.max(1.5, h);
}

// O(1) Bilinear Height Grid Cache (129x129 = exact match to 128-seg 3D terrain mesh, ~100x faster!)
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

// Local frame: +Z = Nose Forward, +Y = Cockpit Up, +X = Left Wing
export function getPlaneBasis(q) {
  const fwd  = quatRotateVec(q, 0, 0, 1);
  const up   = quatRotateVec(q, 0, 1, 0);
  const left = quatRotateVec(q, 1, 0, 0);
  return { fwd, up, left };
}

export function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// ==================== SHARED FLIGHT KINEMATICS (SERVER AUTHORITATIVE + 0MS CLIENT PREDICTION) ====================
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

  // 1. REALISTIC G-FORCE PHYSIOLOGY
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

  // 2. PROGRESSIVE REALISTIC STALL & DIVE RECOVERY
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

  // 3. WAR THUNDER MOUSE-AIM: STRONGER TURN BANK + GENTLE RETURN + ORGANIC A/D ROLL PRIORITY
  const aimDir = normalize3(
    Number.isFinite(inp.aimX) ? inp.aimX : basis.fwd.x,
    Number.isFinite(inp.aimY) ? inp.aimY : basis.fwd.y,
    Number.isFinite(inp.aimZ) ? inp.aimZ : basis.fwd.z
  );

  const localAimX = dot3(aimDir, basis.left);
  const localAimY = dot3(aimDir, basis.up);
  const localAimZ = dot3(aimDir, basis.fwd);

  const manualRoll = clamp(Number.isFinite(inp.rollInput) ? inp.rollInput : 0, -1, 1);

  let pitchCmd = 0; // + = Nose UP
  let yawCmd   = 0; // + = Yaw RIGHT
  let rollCmd  = 0; // + = Roll RIGHT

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

  // 4. PART DAMAGE AUTHORITY, REALISTIC TURN CEILING & G-LOAD CONTROL RESPONSE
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
  const rotResp = clamp(6.0 - (def.mass / 3000), 3.4, 5.4) * gRespScale;
  const rotBlend = 1 - Math.exp(-rotResp * dt);
  plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
  plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
  plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

  const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
  const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
  const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
  plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

  const nb = getPlaneBasis(plane.q);

  // 5. REALISTIC PROGRESSIVE LIFT, THRUST, TURN ENERGY BLEED & INERTIA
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
        return { touchedDown: true, bellyY, rw, sinkRate, upright, nosePitch, finalSpd };
      }
      return { touchedDown: true, bellyY, rw, sinkRate, upright, nosePitch, finalSpd };
    }

    // Already rolling on ground (shared identical taildragger pitch, braking & liftoff!)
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

// ==================== 17 WWI & WWII AIRCRAFT (5 NATIONS • TIERS I–IV) ====================
export const AIRCRAFT = {
  // ---------------- TIER I (WWI STARTERS — FREE) ----------------
  sopwith_camel: {
    id: "sopwith_camel", name: "Camel F.1", nation: "britain", tier: 1,
    era: "WWI Biplane", role: "Ultra-Light Dogfighter", price: 0,
    shape: "biplane", colorBase: "#6b705c", colorAccent: "#d4a373",
    groundPitch: 0.21,
    mass: 660, maxThrust: 4250, maxSpeed: 64, diveMaxSpeed: 96,
    stallSpeed: 22, takeoffSpeed: 25,
    pitchRate: 1.84, rollRate: 2.35, yawRate: 0.94,
    liftCoeff: 1.58, dragCoeff: 0.00122, inertiaLerp: 4.9,
    maxHp: 115, weaponName: "2x 7.7mm Vickers MG",
    gunOffsets: [[-0.42, 0.36, 2.2], [0.42, 0.36, 2.2]],
    damage: 11, fireRate: 11.5, muzzleSpeed: 390, spread: 0.014, ammo: 600,
    pros: "Tightest turn radius • Very low stall speed • Easy runway landing",
    cons: "Slow top speed • Fragile wood & canvas frame • Light MG damage"
  },

  fokker_dr1: {
    id: "fokker_dr1", name: "Dr.I Triplane", nation: "germany", tier: 1,
    era: "WWI Triplane", role: "Vertical Climb & Turn Specialist", price: 0,
    shape: "triplane", colorBase: "#991b1b", colorAccent: "#1f2937",
    groundPitch: 0.22,
    mass: 585, maxThrust: 4050, maxSpeed: 61, diveMaxSpeed: 90,
    stallSpeed: 20, takeoffSpeed: 23,
    pitchRate: 1.96, rollRate: 2.15, yawRate: 1.04,
    liftCoeff: 1.74, dragCoeff: 0.00135, inertiaLerp: 5.2,
    maxHp: 105, weaponName: "2x 7.92mm Spandau MG",
    gunOffsets: [[-0.36, 0.42, 2.0], [0.36, 0.42, 2.0]],
    damage: 13, fireRate: 10.5, muzzleSpeed: 395, spread: 0.015, ammo: 550,
    pros: "Unmatched low-speed turn & climb • Extremely forgiving stall",
    cons: "Slowest aircraft in level flight • Weakest armor • Poor dive speed"
  },

  // ---------------- TIER II (EARLY WWII FIGHTERS) ----------------
  hurricane_mk2: {
    id: "hurricane_mk2", name: "Hurricane Mk.II", nation: "britain", tier: 2,
    era: "Early WWII Fighter", role: "Forgiving Gun Platform", price: 1150,
    shape: "monoplane", colorBase: "#576847", colorAccent: "#b59b6d",
    groundPitch: 0.19,
    mass: 3050, maxThrust: 14900, maxSpeed: 96, diveMaxSpeed: 142,
    stallSpeed: 34, takeoffSpeed: 38,
    pitchRate: 1.48, rollRate: 1.85, yawRate: 0.78,
    liftCoeff: 1.32, dragCoeff: 0.00084, inertiaLerp: 3.4,
    maxHp: 195, weaponName: "12x 7.7mm Browning MG",
    gunOffsets: [[-2.7, -0.05, 1.1], [-1.9, -0.05, 1.2], [1.9, -0.05, 1.2], [2.7, -0.05, 1.1]],
    damage: 16, fireRate: 14.5, muzzleSpeed: 445, spread: 0.018, ammo: 1100,
    pros: "Huge wall of lead • Sturdy fabric/steel frame • Very forgiving stall",
    cons: "Slower than Bf 109 & Spitfire • Wing MGs lack heavy punch"
  },

  p40e_warhawk: {
    id: "p40e_warhawk", name: "P-40E Warhawk", nation: "usa", tier: 2,
    era: "Early WWII Fighter", role: "Rugged Dive & Energy Fighter", price: 1280,
    shape: "monoplane_angular", colorBase: "#4f6148", colorAccent: "#dc2626",
    groundPitch: 0.19,
    mass: 3750, maxThrust: 18600, maxSpeed: 104, diveMaxSpeed: 162,
    stallSpeed: 39, takeoffSpeed: 43,
    pitchRate: 1.26, rollRate: 2.02, yawRate: 0.68,
    liftCoeff: 1.14, dragCoeff: 0.00072, inertiaLerp: 2.85,
    maxHp: 215, weaponName: "6x 12.7mm .50 Cal Browning",
    gunOffsets: [[-2.3, -0.06, 1.2], [-1.7, -0.06, 1.3], [1.7, -0.06, 1.3], [2.3, -0.06, 1.2]],
    damage: 21, fireRate: 10.5, muzzleSpeed: 485, spread: 0.014, ammo: 820,
    pros: "Heavy .50 cal firepower at Tier II • Great dive speed • Tough airframe",
    cons: "Turns wider than Zero/Yak • Heavy nose bleeds energy in steep climbs"
  },

  yak1: {
    id: "yak1", name: "Yak-1", nation: "ussr", tier: 2,
    era: "Early WWII Fighter", role: "Low-Altitude All-Rounder", price: 1380,
    shape: "monoplane", colorBase: "#4c6642", colorAccent: "#ef4444",
    groundPitch: 0.18,
    mass: 2850, maxThrust: 15100, maxSpeed: 105, diveMaxSpeed: 152,
    stallSpeed: 36, takeoffSpeed: 40,
    pitchRate: 1.44, rollRate: 2.08, yawRate: 0.76,
    liftCoeff: 1.26, dragCoeff: 0.00072, inertiaLerp: 3.45,
    maxHp: 170, weaponName: "1x 20mm ShVAK + 2x 7.62mm",
    gunOffsets: [[0, 0.28, 2.2], [-0.4, 0.34, 2.0], [0.4, 0.34, 2.0]],
    damage: 24, fireRate: 9.2, muzzleSpeed: 465, spread: 0.011, ammo: 420,
    pros: "Nose-mounted 20mm laser accuracy • Agile & snappy at low altitude",
    cons: "Low ammo count • Loses power above 1000m • Light wooden tail"
  },

  spitfire_mk1: {
    id: "spitfire_mk1", name: "Spitfire Mk.I", nation: "britain", tier: 2,
    era: "Early WWII Fighter", role: "Balanced Turn & Energy Fighter", price: 1450,
    shape: "monoplane", colorBase: "#4d6b47", colorAccent: "#d6c39c",
    groundPitch: 0.20,
    mass: 2600, maxThrust: 14100, maxSpeed: 107, diveMaxSpeed: 156,
    stallSpeed: 36, takeoffSpeed: 40,
    pitchRate: 1.52, rollRate: 2.04, yawRate: 0.74,
    liftCoeff: 1.30, dragCoeff: 0.00070, inertiaLerp: 3.4,
    maxHp: 175, weaponName: "8x 7.7mm Browning MG",
    gunOffsets: [[-2.4, 0.0, 1.1], [-1.7, 0.0, 1.2], [1.7, 0.0, 1.2], [2.4, 0.0, 1.1]],
    damage: 14, fireRate: 14.0, muzzleSpeed: 450, spread: 0.016, ammo: 900,
    pros: "Superb turning & handling • High fire density • Crisp stall warning",
    cons: "Small-caliber 7.7mm MGs • Moderate top speed vs Bf 109"
  },

  a6m2_zero: {
    id: "a6m2_zero", name: "A6M2 Zero", nation: "japan", tier: 2,
    era: "WWII Naval Fighter", role: "Ultimate WWII Turn Fighter", price: 1550,
    shape: "monoplane", colorBase: "#c7c9bc", colorAccent: "#b91c1c",
    groundPitch: 0.19,
    mass: 2200, maxThrust: 12100, maxSpeed: 101, diveMaxSpeed: 138,
    stallSpeed: 30, takeoffSpeed: 34,
    pitchRate: 1.72, rollRate: 2.12, yawRate: 0.88,
    liftCoeff: 1.48, dragCoeff: 0.00076, inertiaLerp: 4.15,
    maxHp: 135, weaponName: "2x 20mm Type 99 + 2x 7.7mm",
    gunOffsets: [[-1.6, -0.05, 1.4], [1.6, -0.05, 1.4]],
    damage: 32, fireRate: 6.8, muzzleSpeed: 425, spread: 0.013, ammo: 320,
    pros: "Out-turns every WWII monoplane • Very low stall speed • Punchy 20mm",
    cons: "Paper-thin 135 HP frame • Flammable wing fuel tanks • Low dive speed"
  },

  bf109_e: {
    id: "bf109_e", name: "Bf 109 E-4", nation: "germany", tier: 2,
    era: "Early WWII Interceptor", role: "Boom & Zoom Energy Fighter", price: 1600,
    shape: "monoplane_angular", colorBase: "#4b5563", colorAccent: "#eab308",
    groundPitch: 0.21,
    mass: 2550, maxThrust: 15400, maxSpeed: 114, diveMaxSpeed: 168,
    stallSpeed: 40, takeoffSpeed: 44,
    pitchRate: 1.28, rollRate: 2.24, yawRate: 0.66,
    liftCoeff: 1.14, dragCoeff: 0.00062, inertiaLerp: 3.0,
    maxHp: 185, weaponName: "2x 20mm MG FF/M + 2x 7.92mm",
    gunOffsets: [[-1.5, -0.05, 1.5], [1.5, -0.05, 1.5]],
    damage: 34, fireRate: 7.2, muzzleSpeed: 465, spread: 0.011, ammo: 340,
    pros: "Fast climb & dive • Hard-hitting 20mm cannons • Strong energy retention",
    cons: "Wider turn circle • Higher stall speed • Tight cannon ammo"
  },

  // ---------------- TIER III (MID-WAR WORKHORSES & INTERCEPTORS) ----------------
  ki61_hien: {
    id: "ki61_hien", name: "Ki-61-I Hien", nation: "japan", tier: 3,
    era: "Mid-WWII Fighter", role: "Fast Inline Energy Fighter", price: 2550,
    shape: "monoplane_angular", colorBase: "#495e42", colorAccent: "#dc2626",
    groundPitch: 0.19,
    mass: 3150, maxThrust: 17900, maxSpeed: 116, diveMaxSpeed: 172,
    stallSpeed: 39, takeoffSpeed: 43,
    pitchRate: 1.40, rollRate: 2.18, yawRate: 0.72,
    liftCoeff: 1.22, dragCoeff: 0.00064, inertiaLerp: 3.25,
    maxHp: 190, weaponName: "2x 20mm MG 151 + 2x 12.7mm",
    gunOffsets: [[-1.6, -0.05, 1.4], [1.6, -0.05, 1.4]],
    damage: 36, fireRate: 7.5, muzzleSpeed: 475, spread: 0.011, ammo: 380,
    pros: "Much tougher & faster than the Zero • Balanced turn & dive",
    cons: "Heavier than A6M2 • Average climb vs late interceptors"
  },

  il2_sturmovik: {
    id: "il2_sturmovik", name: "IL-2 Sturmovik", nation: "ussr", tier: 3,
    era: "WWII Armored Attacker", role: "Flying Tank & Heavy Gunship", price: 2650,
    shape: "armored_monoplane", colorBase: "#3f5338", colorAccent: "#b91c1c",
    groundPitch: 0.18,
    mass: 5200, maxThrust: 23200, maxSpeed: 100, diveMaxSpeed: 148,
    stallSpeed: 42, takeoffSpeed: 45,
    pitchRate: 1.02, rollRate: 1.45, yawRate: 0.56,
    liftCoeff: 1.08, dragCoeff: 0.00080, inertiaLerp: 2.25,
    maxHp: 360, weaponName: "2x 23mm VYa Heavy Cannons",
    gunOffsets: [[-1.65, -0.1, 1.5], [1.65, -0.1, 1.5]],
    damage: 54, fireRate: 5.5, muzzleSpeed: 465, spread: 0.012, ammo: 260,
    pros: "Armored 360 HP bathtub • Shreds airframes with 23mm • Self-sealing tanks",
    cons: "Slow roll & heavy inertia • Bleeds energy fast in climbs"
  },

  fw190_a5: {
    id: "fw190_a5", name: "Fw 190 A-5", nation: "germany", tier: 3,
    era: "Mid-WWII Fighter", role: "Roll-Rate Butcher Bird", price: 2900,
    shape: "heavy_monoplane", colorBase: "#525a63", colorAccent: "#facc15",
    groundPitch: 0.21,
    mass: 3980, maxThrust: 22400, maxSpeed: 121, diveMaxSpeed: 184,
    stallSpeed: 44, takeoffSpeed: 48,
    pitchRate: 1.18, rollRate: 2.85, yawRate: 0.62,
    liftCoeff: 1.06, dragCoeff: 0.00060, inertiaLerp: 2.55,
    maxHp: 235, weaponName: "4x 20mm MG 151/20 Cannons",
    gunOffsets: [[-2.1, -0.05, 1.3], [-1.1, -0.05, 1.5], [1.1, -0.05, 1.5], [2.1, -0.05, 1.3]],
    damage: 38, fireRate: 8.6, muzzleSpeed: 485, spread: 0.012, ammo: 440,
    pros: "Fastest roll rate in the game • Devastating quad 20mm burst • Blazing dive",
    cons: "Sluggish flat turn • Punishing stall if forced slow"
  },

  xp50: {
    id: "xp50", name: "XP-50 Skyrocket", nation: "usa", tier: 3,
    era: "WWII Twin-Engine", role: "High-Climb Twin Interceptor", price: 3100,
    shape: "twin_engine", colorBase: "#64748b", colorAccent: "#f59e0b",
    groundPitch: 0.02,
    mass: 4700, maxThrust: 28800, maxSpeed: 124, diveMaxSpeed: 180,
    stallSpeed: 43, takeoffSpeed: 46,
    pitchRate: 1.30, rollRate: 1.92, yawRate: 0.66,
    liftCoeff: 1.18, dragCoeff: 0.00062, inertiaLerp: 2.65,
    maxHp: 245, weaponName: "2x 20mm AN/M2 + 2x .50 Cal (Nose)",
    gunOffsets: [[-0.32, 0.0, 2.5], [0.32, 0.0, 2.5]],
    damage: 40, fireRate: 8.0, muzzleSpeed: 495, spread: 0.010, ammo: 360,
    pros: "Rocket-like twin-engine climb • Centerline nose cannons • Level tricycle gear",
    cons: "Wide target silhouette • Heavy twin-engine inertia in hard dives"
  },

  // ---------------- TIER IV (LATE-WAR ACES & SUPERPROPS) ----------------
  p47_thunderbolt: {
    id: "p47_thunderbolt", name: "P-47D Jug", nation: "usa", tier: 4,
    era: "Late WWII Heavy Fighter", role: "High-Speed Dive Brawler", price: 4200,
    shape: "heavy_monoplane", colorBase: "#717c89", colorAccent: "#dc2626",
    groundPitch: 0.19,
    mass: 5600, maxThrust: 30600, maxSpeed: 130, diveMaxSpeed: 198,
    stallSpeed: 47, takeoffSpeed: 50,
    pitchRate: 1.08, rollRate: 1.94, yawRate: 0.58,
    liftCoeff: 0.98, dragCoeff: 0.00054, inertiaLerp: 2.15,
    maxHp: 295, weaponName: "8x 12.7mm .50 Cal HMG",
    gunOffsets: [[-2.6, -0.05, 1.2], [-2.0, -0.05, 1.3], [2.0, -0.05, 1.3], [2.6, -0.05, 1.2]],
    damage: 26, fireRate: 11.4, muzzleSpeed: 505, spread: 0.013, ammo: 900,
    pros: "Tanky 295 HP radial engine • Unbeatable dive speed • Relentless 8x .50 cal",
    cons: "Very heavy inertia • High stall speed • Weak low-speed turn"
  },

  bf109_g6: {
    id: "bf109_g6", name: "Bf 109 G-6", nation: "germany", tier: 4,
    era: "Late WWII Fighter", role: "Heavy-Gunned Energy Ace", price: 4500,
    shape: "monoplane_angular", colorBase: "#57616b", colorAccent: "#f8fafc",
    groundPitch: 0.21,
    mass: 3150, maxThrust: 20400, maxSpeed: 129, diveMaxSpeed: 186,
    stallSpeed: 43, takeoffSpeed: 46,
    pitchRate: 1.28, rollRate: 2.28, yawRate: 0.66,
    liftCoeff: 1.15, dragCoeff: 0.00057, inertiaLerp: 2.95,
    maxHp: 215, weaponName: "1x 30mm MK108 + 2x 20mm Pods",
    gunOffsets: [[0, 0.15, 2.3], [-1.5, -0.15, 1.4], [1.5, -0.15, 1.4]],
    damage: 56, fireRate: 6.4, muzzleSpeed: 455, spread: 0.011, ammo: 260,
    pros: "Brutal 30mm/20mm airframe breaker • Elite climb rate • High speed",
    cons: "Small ammo reserve • Heavy gunpods increase stall speed"
  },

  yak3: {
    id: "yak3", name: "Yak-3", nation: "ussr", tier: 4,
    era: "Late WWII Fighter", role: "Lightweight Energy Brawler", price: 4650,
    shape: "monoplane", colorBase: "#5c6e78", colorAccent: "#dc2626",
    groundPitch: 0.18,
    mass: 2660, maxThrust: 18400, maxSpeed: 131, diveMaxSpeed: 176,
    stallSpeed: 37, takeoffSpeed: 41,
    pitchRate: 1.54, rollRate: 2.34, yawRate: 0.78,
    liftCoeff: 1.32, dragCoeff: 0.00054, inertiaLerp: 3.65,
    maxHp: 195, weaponName: "1x 20mm ShVAK + 2x 12.7mm",
    gunOffsets: [[0, 0.22, 2.3], [-0.36, 0.30, 2.1], [0.36, 0.30, 2.1]],
    damage: 34, fireRate: 9.8, muzzleSpeed: 485, spread: 0.010, ammo: 380,
    pros: "Featherlight late-war agility • Explosive acceleration • Laser nose guns",
    cons: "Fragile compared to P-47 • Moderate dive redline • Limited ammo"
  },

  spitfire_mk9: {
    id: "spitfire_mk9", name: "Spitfire LF Mk.IX", nation: "britain", tier: 4,
    era: "Late WWII Fighter", role: "Supreme Climb & Turn Ace", price: 4800,
    shape: "monoplane", colorBase: "#475c48", colorAccent: "#e2e8f0",
    groundPitch: 0.20,
    mass: 3300, maxThrust: 22200, maxSpeed: 132, diveMaxSpeed: 184,
    stallSpeed: 38, takeoffSpeed: 42,
    pitchRate: 1.56, rollRate: 2.22, yawRate: 0.76,
    liftCoeff: 1.34, dragCoeff: 0.00055, inertiaLerp: 3.45,
    maxHp: 210, weaponName: "2x 20mm Hispano + 2x .50 Cal",
    gunOffsets: [[-1.9, -0.05, 1.4], [-1.3, -0.05, 1.5], [1.3, -0.05, 1.5], [1.9, -0.05, 1.4]],
    damage: 38, fireRate: 8.8, muzzleSpeed: 505, spread: 0.012, ammo: 460,
    pros: "Best balance of climb, speed & tight turning • High-velocity 20mm Hispanos",
    cons: "Average armor • Wings clip fast if over-G'd in collisions"
  },

  p51d_mustang: {
    id: "p51d_mustang", name: "P-51D Mustang", nation: "usa", tier: 4,
    era: "Late WWII Escort", role: "Fastest High-Speed Superprop", price: 4950,
    shape: "monoplane_angular", colorBase: "#cbd5e1", colorAccent: "#dc2626",
    groundPitch: 0.19,
    mass: 4580, maxThrust: 26600, maxSpeed: 137, diveMaxSpeed: 196,
    stallSpeed: 44, takeoffSpeed: 47,
    pitchRate: 1.24, rollRate: 2.38, yawRate: 0.66,
    liftCoeff: 1.12, dragCoeff: 0.00049, inertiaLerp: 2.60,
    maxHp: 245, weaponName: "6x 12.7mm M2 .50 Cal (Late)",
    gunOffsets: [[-2.4, -0.05, 1.2], [-1.8, -0.05, 1.3], [1.8, -0.05, 1.3], [2.4, -0.05, 1.2]],
    damage: 28, fireRate: 11.2, muzzleSpeed: 520, spread: 0.011, ammo: 960,
    pros: "Highest top speed in Heavy Air • Ultra-low drag energy retention • Deep .50 cal belt",
    cons: "Must stay fast — sluggish & stalls easily if dragged into slow turnfights"
  }
};

export const AIRCRAFT_LIST = Object.values(AIRCRAFT);

export function getAircraftForTierBand(anchorTier) {
  const minT = Math.max(1, anchorTier - 1);
  const maxT = Math.min(4, anchorTier + 1);
  return AIRCRAFT_LIST.filter((a) => a.tier >= minT && a.tier <= maxT);
}
