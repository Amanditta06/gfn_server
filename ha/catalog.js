// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math, 17 WWI/WWII Aircraft,
// 10 Historical WWII Maps (5 Biomes x Flat/Mountainous), Terrain & Water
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

// ==================== DETERMINISTIC MULTI-BIOME TERRAIN, ROADS & WATER ====================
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

// Combat islands for Ocean maps (central islands outside the 2 airbase islands)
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

// Deterministic winding road network (used visually on Fields, Coast, Desert & Arctic maps)
export function sampleRoadMask(x, z, mapId = "kursk_fields") {
  const m = getMapDef(mapId);
  if (m.biome === "ocean") return 0;

  // Main North-South highway connecting airfields via a gentle western curve
  const nsCenter = -420 + Math.sin(z * 0.0014 + m.seed * 0.1) * 190 + Math.cos(z * 0.0006) * 90;
  const dNS = Math.abs(x - nsCenter);

  // Secondary East-West supply road crossing the center valley
  const ewCenter = 120 + Math.sin(x * 0.0013 - m.seed * 0.2) * 210;
  const dEW = Math.abs(z - ewCenter);

  // Access spur roads leading into both Blue & Red airfields
  const dSpurB = (x < 40 && x > nsCenter - 40) ? Math.abs(z - 2150) : 9999;
  const dSpurR = (x < 40 && x > nsCenter - 40) ? Math.abs(z + 2150) : 9999;

  // Diagonal country lane
  const diagCenter = -x * 0.52 + 480 + Math.sin(x * 0.0018) * 140;
  const dDiag = Math.abs(z - diagCenter);

  const dMin = Math.min(dNS, dEW, dSpurB, dSpurR, dDiag * 1.15);
  if (dMin < 18) return 1.0;
  if (dMin < 32) return 1.0 - (dMin - 18) / 14;
  return 0;
}

export function sampleTerrainHeight(x, z, mapId = "kursk_fields") {
  const m = getMapDef(mapId);
  const s = m.seed || 11.3;
  const nLow = fbm2D(x * 0.00055, z * 0.00055, s);
  const nMid = noise2D(x * 0.0018 + s, z * 0.0018 - s);
  const ridgeRaw = 1 - Math.abs(noise2D(x * 0.00085 - s * 0.5, z * 0.00085 + s * 0.3) * 2 - 1);
  const ridge = ridgeRaw * ridgeRaw;

  let h = 14;

  if (m.biome === "ocean") {
    // Deep Pacific ocean floor around y = 1..4, islands rise cleanly above waterLevel (8.0)
    h = 2.0 + nLow * 3.0;

    // Central combat islands / volcanic peaks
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

    // Solid airbase islands under Blue & Red runways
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
    // Mainland on West (x < coastX), Ocean on East (x > coastX) + offshore islands
    const coastX = 560 + Math.sin(z * 0.0011 + s) * 280 + (nLow - 0.5) * 440;
    const inland = coastX - x; // >0 land, <0 sea

    if (inland > 0) {
      const landFactor = smoothstep01(inland / 360);
      if (m.mountainous) {
        // Dramatic Norway Fjord cliffs & coastal peaks
        h = 7.5 + landFactor * (22 + nLow * 58 + ridge * 175);
      } else {
        // Normandy gentle cliffs & rolling coastal bocage
        h = 7.5 + landFactor * (14 + nLow * 26 + nMid * 9);
      }
    } else {
      const seaDepth = smoothstep01((-inland) / 280);
      h = 7.5 - seaDepth * 5.8;
      // Two offshore coastal islands out in the sea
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
      // Kasserine Pass: stepped flat-top desert mesas & canyon ridges
      const rawH = 12 + nLow * 52 + ridge * 185;
      h = rawH > 72 ? 72 + Math.floor((rawH - 72) / 26) * 24 + (rawH - 72) % 26 * 0.35 : rawH;
    } else {
      // El Alamein: sweeping sand dunes & flat desert basins
      const dune = Math.sin(x * 0.0055 + z * 0.0032 + nLow * 4.0) * 5.5;
      h = 13 + nLow * 18 + dune;
    }
  }
  else if (m.biome === "arctic") {
    // Frozen sea channel slicing through the eastern flank + icy lakes
    const fjordX = 940 + Math.sin(z * 0.0014 + s) * 340 + (nLow - 0.5) * 380;
    const inland = fjordX - x;
    if (inland > 0) {
      const lf = smoothstep01(inland / 290);
      if (m.mountainous) {
        h = 7.5 + lf * (18 + nLow * 52 + Math.pow(ridge, 1.15) * 215);
      } else {
        h = 7.5 + lf * (10 + nLow * 24 + nMid * 8);
      }
    } else {
      h = 7.5 - smoothstep01((-inland) / 220) * 5.2;
    }
  }
  else {
    // FIELDS & COUNTRYSIDE (kursk_fields flat / ardennes_hills mountainous)
    if (m.mountainous) {
      h = 14 + nLow * 54 + ridge * 170 + nMid * 12;
    } else {
      h = 12 + nLow * 22 + nMid * 7;
    }
  }

  // Gentle outer map border mountains on non-ocean maps
  if (m.biome !== "ocean") {
    const edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge > 2500) {
      const t = smoothstep01((edge - 2500) / 700);
      const isSeaSide = (m.biome === "coast" || m.biome === "arctic") && x > 700;
      if (!isSeaSide) h += t * (m.mountainous ? 135 : 68);
    }
  }

  // Flatten both opposing runways cleanly at y = 14 so takeoff & landing always work smoothly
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
