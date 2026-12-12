// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math (Props & Jets Tiers I–X),
// Bomb Weight Physics, Airfield AAA Config, Clouds, Terrain LOS & O(1) Cache (Part 1/2)
// =========================================================================

import { REALPERF } from "./realperf.js";
import { REAL_PAYLOAD } from "./payloadReal.js";
import { buildTerrainGrid, TERRAIN_SEGS, TERRAIN_HALF } from "./mapterrain.js";

const RUNWAY_LENGTH = 2000;   // m (was 560): a believable airfield - landing rolls are now long enough to need it
const TAKEOFF_REF_RUNWAY = 560;   // the take-off acceleration guarantee below keeps using the OLD length, so take-offs feel exactly as before
export const HA_CONFIG = {
  mapHalfSize: 12288,        // 24.6 km x 24.6 km real-world map windows (1:1), 24 m height grid
  maxCeiling: 3800,          // High-altitude ceiling for Tier IX–X modern jets (m)
  maxTier: 10,               // Tiers I–IV (Props) & Tiers V–X (Early to 5th-Gen Jets)
  maxSquadSize: 3,           // Party / Squad up to 3 pilots (Leader + 2 friends)
  briefingCountdownMs: 10000,   // pre-match countdown shared by everybody (starts when all humans have loaded)
  machSpeed: 285,            // Gameplay Mach 1.0 (~1026 km/h at altitude)
  vaporMinMach: 0.95,        // Prandtl-Glauert condensation cone entry
  vaporMaxMach: 1.07,        // Prandtl-Glauert condensation cone exit
  rwrAlertRange: 9500,       // Early missile warning range (m) - covers the longest radar missile shots
  teamSize: 5,               // 5 vs 5
  queueDurationSec: 120,     // 2 minutes PvP queue before bot backfill
  matchDurationSec: 600,     // 10-minute air battle
  teamTickets: 15,
  basesPerTeam: 4,           // 4 strategic bases per squadron
  baseMaxHp: 650,
  respawnDelaySec: 5.0,
  repairDurationSec: 10.0,   // Stay stopped on friendly runway for 10s to repair & rearm
  ejectHoldSec: 2.0,         // Hold J for 2s to eject
  botModeRewardMult: 0.60,   // Instant Solo/Squad vs Bots pays 60% Silver and XP
  bomberSpawnAltOffset: 540,
  interceptorSpawnAltOffset: 300,
  bombGravity: 9.81,
  bombDrag: 0.00018,
  aaBaseRange: 1080,         // Base airfield AAA protection radius (scales up in Jet Tiers)
  runways: {
    blue: { team: "blue", x: 0, z:  6528, heading: Math.PI, length: RUNWAY_LENGTH, width: 68, y: 14 }, // Faces North (-Z)
    red:  { team: "red",  x: 0, z: -6528, heading: 0,       length: RUNWAY_LENGTH, width: 68, y: 14 }  // Faces South (+Z)
  },
  aaBatteries: {
    blue: [
      { id: "b_aa_1", x: -135, z:  6298 },
      { id: "b_aa_2", x:  135, z:  6298 },
      { id: "b_aa_3", x: -135, z:  6758 },
      { id: "b_aa_4", x:  135, z:  6758 }
    ],
    red: [
      { id: "r_aa_1", x: -135, z: -6298 },
      { id: "r_aa_2", x:  135, z: -6298 },
      { id: "r_aa_3", x: -135, z: -6758 },
      { id: "r_aa_4", x:  135, z: -6758 }
    ]
  }
};

// 4 strategic bases per team positioned along the frontline corridor
export const TEAM_BASES = {
  blue: [
    { id: "b_base_1", name: "Base Alpha",   x: -3456, z: 3789, radius: 46 },
    { id: "b_base_2", name: "Base Bravo",   x: -1152, z: 4198, radius: 46 },
    { id: "b_base_3", name: "Base Charlie", x:  1152, z: 4198, radius: 46 },
    { id: "b_base_4", name: "Base Delta",   x:  3456, z: 3789, radius: 46 }
  ],
  red: [
    { id: "r_base_1", name: "Base Alpha",   x: -3456, z: -3789, radius: 46 },
    { id: "r_base_2", name: "Base Bravo",   x: -1152, z: -4198, radius: 46 },
    { id: "r_base_3", name: "Base Charlie", x:  1152, z: -4198, radius: 46 },
    { id: "r_base_4", name: "Base Delta",   x:  3456, z: -3789, radius: 46 }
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
  1: "I", 2: "II", 3: "III", 4: "IV", 5: "V",
  6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X"
};

export function getAirfieldAaRange(tier = 1) {
  if (tier >= 8) return 1650;
  if (tier >= 5) return 1350;
  return HA_CONFIG.aaBaseRange;
}

// ==================== DODGEABLE MISSILE DEFINITIONS (REALISTIC IR & RADAR) ====================
// Radar missile illumination classes (see gameServer stepMissiles and MISSILE_BRAIN below):
//  semi   = SARH: launcher must keep the target in its radar cone for the whole flight (beam riders: on the nose)
//  term   = long-range SARH mid-course, goes active (pitbull) ~2.0-2.2 km from the predicted target position
//  active = datalink from the launcher (silent on the RWR), then its own radar goes active (pitbull) ~2.4-3.1 km out
// speed = peak speed in m/s (= MISSILE_BRAIN mach x 285, the game's speed-compressed Mach, same as the aircraft). lifeSec is legacy: the server now derives the flight time from the
// propulsion (booster + sustainer sized to the peak speed) and the kinematic range.
export const MISSILE_TYPES = {
  ir_early: {
    id: "ir_early", name: "Early IR (AIM-9B / R-3S)", guidance: "ir", allAspect: false,
    maxRange: 2200, lockConeCos: 0.955, lockTimeSec: 1.65,
    burnSec: 1.8, speed: 627, turnRate: 1.05, gimbalCos: 0.62, lifeSec: 8.0,
    damage: 255, blastRadius: 14, flareResist: 0.08, heatSensitivity: 1.0,
    pros: "Simple and light • Deadly against a target that flies straight ahead",
    cons: "Rear-aspect only • Low-gain guidance lags crossing targets • Slow seeker: break hard at ~1 s, turn into the sun, or flare"
  },
  ir_mid: {
    id: "ir_mid", name: "Mid-Gen IR (AIM-9J / R-60)", guidance: "ir", allAspect: false,
    maxRange: 2800, lockConeCos: 0.940, lockTimeSec: 1.25,
    burnSec: 2.3, speed: 656, turnRate: 1.55, gimbalCos: 0.56, lifeSec: 9.0,
    damage: 295, blastRadius: 15, flareResist: 0.20, heatSensitivity: 0.85,
    pros: "Proportional navigation leads the target • Cooled seeker sees hot tailpipes further",
    cons: "Rear-aspect only • A well-timed break or a few flares still beat it • Can be pulled off by the sun"
  },
  ir_modern: {
    id: "ir_modern", name: "All-Aspect IR (AIM-9X / R-73)", guidance: "ir", allAspect: true,
    maxRange: 3600, lockConeCos: 0.915, lockTimeSec: 0.90,
    burnSec: 3.1, speed: 712, turnRate: 2.15, gimbalCos: 0.46, lifeSec: 10.0,
    damage: 340, blastRadius: 16, flareResist: 0.36, heatSensitivity: 0.68,
    pros: "All-aspect • Augmented PN keeps leading a hard-turning target • Fast seeker, almost sun-proof",
    cons: "Flares + throttle cut + break together can still spoof it • Bleeds energy fast on long shots"
  },
  radar_sarh: {
    id: "radar_sarh", name: "Radar SARH (AIM-7 / R-24R)", guidance: "radar", illum: "semi", allAspect: true,
    maxRange: 4800, lockConeCos: 0.900, lockTimeSec: 1.45,
    burnSec: 3.0, speed: 884, turnRate: 1.45, gimbalCos: 0.55, lifeSec: 12.5,
    damage: 350, blastRadius: 17, chaffResist: 0.28, multipathSens: 1.05, cloudSens: 0.95,
    pros: "All-weather medium range • Head-on capable",
    cons: "You must keep the target in your radar cone the whole flight • Laggy seeker: notch, chaff and ground clutter break it"
  },
  radar_phoenix: {
    id: "radar_phoenix", name: "Long-Range Radar (AIM-54 / R-33)", guidance: "radar", illum: "term", allAspect: true,
    maxRange: 8000, lockConeCos: 0.885, lockTimeSec: 1.65,
    burnSec: 5.5, speed: 998, turnRate: 1.25, gimbalCos: 0.58, lifeSec: 15.5,
    damage: 410, blastRadius: 19, chaffResist: 0.34, multipathSens: 1.15, cloudSens: 0.85,
    pros: "Longest reach • Lofts high and dives • Goes active near the target, launcher can turn away late",
    cons: "Heavy, ~17 g airframe: a hard turn close in beats it • Mid-course needs your radar on the target"
  },
  radar_modern: {
    id: "radar_modern", name: "Active Radar Fox-3 (AMRAAM / R-77)", guidance: "radar", illum: "active", allAspect: true,
    maxRange: 6800, lockConeCos: 0.870, lockTimeSec: 0.98,
    burnSec: 4.0, speed: 912, turnRate: 2.05, gimbalCos: 0.48, lifeSec: 14.0,
    damage: 385, blastRadius: 18, chaffResist: 0.44, multipathSens: 0.90, cloudSens: 0.72,
    pros: "Fire-and-forget after pitbull • Silent on the enemy RWR while on datalink • Strong vs notch & chaff",
    cons: "Keep the target within ~60° until pitbull or it flies blind • A beaming target at pitbull may never be found"
  }
};

// ==================== 10 HISTORICAL MAPS (5 BIOMES x FLAT / MOUNTAINOUS) ====================
export const MAPS = {
  kursk_fields: {
    id: "kursk_fields", name: "Kursk Farmlands", region: "Eastern Front",
    biome: "fields", mountainous: false, waterLevel: null, seed: 11.3,
    skyColor: 0x7cb8e4, fogColor: 0x9ec8e6, fogDensity: 0.00016, sunColor: 0xfffbeb,
    waterColor: 0x2563eb, radarBg: "#122216",
    desc: "Flat steppe patchwork of wheat fields, plowed earth, meadows & dirt roads."
  },
  ardennes_hills: {
    id: "ardennes_hills", name: "Ardennes Highlands", region: "Western Front",
    biome: "fields", mountainous: true, waterLevel: null, seed: 27.9,
    skyColor: 0x75a6cf, fogColor: 0x9cb9cf, fogDensity: 0.00017, sunColor: 0xfff5d6,
    waterColor: 0x1d4ed8, radarBg: "#122218",
    desc: "Rolling forest ridges, deep valleys, winding supply roads & highland farms."
  },
  normandy_coast: {
    id: "normandy_coast", name: "Normandy Coast", region: "English Channel",
    biome: "coast", mountainous: false, waterLevel: 7.5, seed: 41.7,
    skyColor: 0x79b2dc, fogColor: 0xa2c6e0, fogDensity: 0.00016, sunColor: 0xfff7e2,
    waterColor: 0x1c5d8c, radarBg: "#0d1f2a",
    desc: "Bocage farmlands, coastal roads, sandy landing beaches & Channel sea."
  },
  norway_fjords: {
    id: "norway_fjords", name: "Norway Fjords", region: "North Sea",
    biome: "coast", mountainous: true, waterLevel: 7.5, seed: 58.2,
    skyColor: 0x6f9ec4, fogColor: 0x9bb7cf, fogDensity: 0.00018, sunColor: 0xeef6ff,
    waterColor: 0x14456b, radarBg: "#0b1b28",
    desc: "Steep rocky fjord cliffs plunging into icy coastal waters & offshore islands."
  },
  midway_atoll: {
    id: "midway_atoll", name: "Midway Atoll", region: "Central Pacific",
    biome: "ocean", mountainous: false, waterLevel: 8.0, seed: 73.4,
    skyColor: 0x5caee8, fogColor: 0x8cc9f0, fogDensity: 0.00014, sunColor: 0xfffdf0,
    waterColor: 0x0e5c8a, radarBg: "#071a2b",
    desc: "Vast blue Pacific ocean with flat coral atolls & opposing airbase islands."
  },
  guadalcanal_peaks: {
    id: "guadalcanal_peaks", name: "Guadalcanal Peaks", region: "Solomon Islands",
    biome: "ocean", mountainous: true, waterLevel: 8.0, seed: 89.6,
    skyColor: 0x66b3e3, fogColor: 0x94c7e6, fogDensity: 0.00016, sunColor: 0xfff7db,
    waterColor: 0x0f547d, radarBg: "#081c29",
    desc: "Jungle volcanic islands rising sharply from the Pacific between opposing airbases."
  },
  el_alamein: {
    id: "el_alamein", name: "El Alamein", region: "North Africa",
    biome: "desert", mountainous: false, waterLevel: 7.5, seed: 104.5,
    skyColor: 0x8ec5e8, fogColor: 0xd9c6a3, fogDensity: 0.00016, sunColor: 0xfff1c4,
    waterColor: 0x1d4ed8, radarBg: "#241d11",
    desc: "Sun-baked Egyptian desert flats, sweeping dunes, convoy tracks & dry salt pans."
  },
  kasserine_pass: {
    id: "kasserine_pass", name: "Kasserine Pass", region: "Tunisia",
    biome: "desert", mountainous: true, waterLevel: null, seed: 121.8,
    skyColor: 0x89bee0, fogColor: 0xd4be9b, fogDensity: 0.00017, sunColor: 0xffecc2,
    waterColor: 0x1d4ed8, radarBg: "#261b12",
    desc: "Towering desert mesas, rocky canyons, sand corridors & mountain supply roads."
  },
  karelia_tundra: {
    id: "karelia_tundra", name: "Karelia Tundra", region: "Arctic Front",
    biome: "arctic", mountainous: false, waterLevel: 7.5, seed: 139.2,
    skyColor: 0x9cb8d1, fogColor: 0xc2d4e3, fogDensity: 0.00017, sunColor: 0xf0f7ff,
    waterColor: 0x1b435e, radarBg: "#13202b",
    desc: "Snow-covered plains, dark pine tundra, icy frozen sea inlets & cleared winter roads."
  },
  narvik_arctic: {
    id: "narvik_arctic", name: "Narvik Alps", region: "Arctic Norway",
    biome: "arctic", mountainous: true, waterLevel: 7.5, seed: 157.1,
    skyColor: 0x92b0cc, fogColor: 0xbdcfe0, fogDensity: 0.00018, sunColor: 0xedf6ff,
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

export const OCEAN_ISLANDS = [];   // (legacy export) the real islands now come from the coastline data in mapgeo.js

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

const GRID_SEGS = TERRAIN_SEGS;
const GRID_DIM  = GRID_SEGS + 1;
const HEIGHT_GRIDS = new Map();
const TERRAIN_AUX = new Map();

function terrainSpec(id, keepAux) {
  const m = MAPS[id];
  const rws = [HA_CONFIG.runways.blue, HA_CONFIG.runways.red].map((r) => ({ x: r.x, z: r.z, width: r.width, length: r.length, y: r.y }));
  const bases = [...TEAM_BASES.blue, ...TEAM_BASES.red].map((b) => ({ x: b.x, z: b.z }));
  return { id, half: HA_CONFIG.mapHalfSize, segs: GRID_SEGS, waterLevel: m.waterLevel, biome: m.biome, mountainous: m.mountainous, seed: m.seed, runways: rws, bases, keepAux };
}

function getHeightGrid(mapId) {
  const id = MAPS[mapId] ? mapId : "kursk_fields";
  let grid = HEIGHT_GRIDS.get(id);
  if (grid) return grid;
  const built = buildTerrainGrid(terrainSpec(id, false));
  grid = built.h;
  HEIGHT_GRIDS.set(id, grid);
  return grid;
}

/** Client only: the full terrain build (heights + signed coast distance + river distance) for textures / meshes. */
export function getTerrainBuild(mapId) {
  const id = MAPS[mapId] ? mapId : "kursk_fields";
  let b = TERRAIN_AUX.get(id);
  if (b) return b;
  b = buildTerrainGrid(terrainSpec(id, true));
  TERRAIN_AUX.set(id, b);
  HEIGHT_GRIDS.set(id, b.h);        // one shared copy of the heights
  return b;
}
export function getTerrainGridInfo() { return { half: HA_CONFIG.mapHalfSize, segs: GRID_SEGS, dim: GRID_DIM, step: (HA_CONFIG.mapHalfSize * 2) / GRID_SEGS }; }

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

// ==================== WEATHER + SHARED DETERMINISTIC CLOUDS & TERRAIN LOS (FOR RADAR & VISUALS) ====================
// One weather id per match (picked by the server, sent in match_start). Server and client build the SAME cloud list from
// (mapId, weather), so what you see is exactly what blocks radar / seekers.
//   cover  : multiplier of the cloud count        size : multiplier of cloud width/depth       thick : multiplier of cloud height
//   base   : vertical shift of the cloud layer    dark : 0..1 how grey/dark the clouds, sky and fog get
//   rain   : 0..1 rain intensity                  fog  : multiplier of the fog density          light: multiplier of sun/sky light
//   bolt   : thunder & lightning
export const WEATHER = {
  clear:    { id: "clear",    name: "Clear Skies",      icon: "☀️", cover: 0.30, size: 0.75, thick: 0.85, base:    0, dark: 0.00, rain: 0.00, fog: 1.0, light: 1.00, sun: 1.00, bolt: false, w: 30 },
  partly:   { id: "partly",   name: "Scattered Clouds", icon: "⛅", cover: 1.00, size: 1.00, thick: 1.00, base:    0, dark: 0.05, rain: 0.00, fog: 1.0, light: 0.97, sun: 0.90, bolt: false, w: 30 },
  overcast: { id: "overcast", name: "Overcast",         icon: "☁️", cover: 1.75, size: 1.55, thick: 1.25, base: -140, dark: 0.38, rain: 0.00, fog: 1.9, light: 0.78, sun: 0.30, bolt: false, w: 16 },
  rain:     { id: "rain",     name: "Rain",             icon: "🌧️", cover: 1.90, size: 1.75, thick: 1.40, base: -200, dark: 0.58, rain: 0.60, fog: 3.2, light: 0.64, sun: 0.12, bolt: false, w: 15 },
  storm:    { id: "storm",    name: "Thunderstorm",     icon: "⛈️", cover: 2.00, size: 2.15, thick: 2.00, base: -250, dark: 0.82, rain: 1.00, fog: 5.0, light: 0.50, sun: 0.00, bolt: true,  w: 9 }
};
export const WEATHER_LIST = Object.values(WEATHER);

export function getWeatherDef(id) {
  return WEATHER[id] || WEATHER.partly;
}

/** "random"/unknown -> a weighted random pick (deserts lean clear, arctic leans grey). `rand` is injectable for tests. */
export function resolveWeather(pref, mapDef = null, rand = Math.random) {
  if (typeof pref === "string" && WEATHER[pref]) return pref;
  const biome = mapDef && mapDef.biome;
  let total = 0;
  const ws = WEATHER_LIST.map((w) => {
    let k = w.w;
    if (biome === "desert") k *= (w.id === "clear" ? 2.4 : w.id === "partly" ? 1.2 : w.id === "storm" ? 0.5 : w.id === "rain" ? 0.35 : 0.6);
    else if (biome === "arctic") k *= (w.id === "overcast" ? 1.8 : w.id === "clear" ? 0.8 : 1.0);
    else if (biome === "ocean" || biome === "coast") k *= (w.id === "storm" ? 1.4 : w.id === "rain" ? 1.25 : 1.0);
    total += k;
    return k;
  });
  let r = rand() * total;
  for (let i = 0; i < ws.length; i++) { r -= ws[i]; if (r <= 0) return WEATHER_LIST[i].id; }
  return "partly";
}

// ==================== TIME OF DAY (independent of the weather) ====================
// One time per match, picked by the server (bot mode: the player's choice, PVP: always random) and sent in match_start /
// nv_match_start as `timeOfDay`. The weather says WHAT the sky does (clouds, rain, fog); the time says WHERE the light comes from and
// what colour it has. Both are combined on the client (weatherFx.js).
//   sun     : direction of the key light (the sun by day, the MOON at night) — server (IR sun glare) and client use the same vector
//   moon    : draw a moon disc instead of the sun          glowDir: where the twilight glow sits on the horizon (default = sun)
//   light   : x sun / moon light      amb: x sky light       exp: tone-mapping exposure      mapK: how much of the map's own palette is kept (1 = untouched)
//   sunCol  : key light colour        skyCol: hemisphere sky colour       gnd: x hemisphere ground colour
//   sky / fog / deep: sky colour, horizon haze, colour the zenith is pulled to      glow / glowK: halo around the sun / twilight band, strength
//   stars   : 0..1 star field         fogK: x fog density     grey: brightness of the weather's grey (overcast / rain) at this hour
//   cloudTop / cloudBelly / haze: lit top, shaded underside and distance haze of the clouds        fx: brightness of smoke / spray (unlit effects)
//   glare   : IR seekers blinded by the sun (0 = no sun)      shadow: strength of the blob shadows      lights: 0..1 airfield lights
export const TIME_OF_DAY = {
  dawn:     { id: "dawn",     name: "Sunrise",  pt: "Nascer do sol", icon: "🌅", hour: "06:00", w: 16,
              sun: [1.0, 0.12, 0.42], moon: false, light: 0.86, amb: 0.74, exp: 1.04, mapK: 0.12,
              sunCol: 0xffb36a, skyCol: 0xf0c4a4, gnd: 0.80, sky: 0x5b7fbe, fog: 0xffbe8a, deep: 0x2a4a8c, glow: 0xff9238, glowK: 0.95, stars: 0.06, fogK: 1.15, grey: 0.78,
              cloudTop: 0xffd4ae, cloudBelly: 0x8a7a96, haze: 0xf4c9a8, fx: 0.86, glare: 1.15, shadow: 0.70, lights: 0.25 },
  noon:     { id: "noon",     name: "Noon",     pt: "Meio-dia",      icon: "☀️", hour: "12:00", w: 24,
              sun: [800, 1400, 600], moon: false, light: 1.00, amb: 1.00, exp: 1.00, mapK: 1,
              sunCol: null, skyCol: 0xe0f2fe, gnd: 1.00, sky: null, fog: null, deep: 0x24569a, glow: 0xfffbeb, glowK: 0, stars: 0, fogK: 1.0, grey: 1.0,
              cloudTop: 0xffffff, cloudBelly: 0xc4cddb, haze: 0xf7f9fd, fx: 1.0, glare: 1.0, shadow: 1.0, lights: 0 },
  dusk:     { id: "dusk",     name: "Sunset",   pt: "Entardecer",    icon: "🌇", hour: "18:00", w: 18,
              sun: [-1.0, 0.105, -0.34], moon: false, light: 0.92, amb: 0.66, exp: 1.05, mapK: 0.08,
              sunCol: 0xff8a38, skyCol: 0xf2a476, gnd: 0.72, sky: 0x3f5f9e, fog: 0xff9a4e, deep: 0x1b2858, glow: 0xff5e12, glowK: 1.20, stars: 0.0, fogK: 1.15, grey: 0.70,
              cloudTop: 0xffae74, cloudBelly: 0x6c5878, haze: 0xf3a77a, fx: 0.80, glare: 1.15, shadow: 0.65, lights: 0.45 },
  night:    { id: "night",    name: "Night",    pt: "Noite",         icon: "🌙", hour: "21:00", w: 14,
              sun: [0.35, 0.55, -0.75], moon: true, light: 0.52, amb: 0.62, exp: 1.20, mapK: 0,
              sunCol: 0xa4bbe9, skyCol: 0x3a5684, gnd: 0.36, sky: 0x13213d, fog: 0x1c2d4e, deep: 0x050b1c, glow: 0x41639a, glowK: 0.30, stars: 0.85, fogK: 0.90, grey: 0.24,
              cloudTop: 0x5d7194, cloudBelly: 0x1e283b, haze: 0x223352, fx: 0.46, glare: 0, shadow: 0.28, lights: 1 },
  midnight: { id: "midnight", name: "Midnight", pt: "Meia-noite",    icon: "🌑", hour: "00:00", w: 10,
              sun: [-0.15, 0.92, -0.35], moon: true, light: 0.45, amb: 0.55, exp: 1.24, mapK: 0,
              sunCol: 0x98aedc, skyCol: 0x2e4470, gnd: 0.30, sky: 0x0a1428, fog: 0x121e36, deep: 0x02050f, glow: 0x2e4a78, glowK: 0.22, stars: 1.0, fogK: 0.85, grey: 0.17,
              cloudTop: 0x4c5d7c, cloudBelly: 0x151d2c, haze: 0x182540, fx: 0.38, glare: 0, shadow: 0.30, lights: 1 },
  predawn:  { id: "predawn",  name: "Pre-dawn", pt: "Madrugada",     icon: "🌌", hour: "04:30", w: 12,
              sun: [-0.80, 0.32, 0.50], moon: true, glowDir: [1.0, 0.02, 0.40], light: 0.50, amb: 0.60, exp: 1.20, mapK: 0,
              sunCol: 0xaabbe2, skyCol: 0x3e5280, gnd: 0.34, sky: 0x162343, fog: 0x2c3a63, deep: 0x060d24, glow: 0xb2746a, glowK: 0.55, stars: 0.60, fogK: 0.95, grey: 0.26,
              cloudTop: 0x6b7194, cloudBelly: 0x232a3e, haze: 0x2f3b62, fx: 0.50, glare: 0, shadow: 0.25, lights: 1 }
};
export const TIME_LIST = Object.values(TIME_OF_DAY);
export function getTimeDef(id) { return TIME_OF_DAY[id] || TIME_OF_DAY.noon; }
/** "random" / unknown -> weighted random hour. `rand` is injectable for tests. */
export function resolveTimeOfDay(pref, rand = Math.random) {
  if (typeof pref === "string" && TIME_OF_DAY[pref]) return pref;
  let total = 0; for (const t of TIME_LIST) total += t.w;
  let r = rand() * total;
  for (const t of TIME_LIST) { r -= t.w; if (r <= 0) return t.id; }
  return "noon";
}
/** unit vector of the key light (sun or moon) at this hour */
export function timeSunDir(id) {
  const s = getTimeDef(id).sun, l = Math.hypot(s[0], s[1], s[2]) || 1;
  return { x: s[0] / l, y: s[1] / l, z: s[2] / l };
}

const CLOUD_CACHE = new Map();
const MAX_CLOUDS = 360;

export function getMapClouds(mapId = "kursk_fields", weather = "partly") {
  const id = MAPS[mapId] ? mapId : "kursk_fields";
  const wd = getWeatherDef(weather);
  const key = id + "|" + wd.id;
  let list = CLOUD_CACHE.get(key);
  if (list) return list;

  const m = getMapDef(id);
  const s = m.seed || 11.3;
  const baseCount = m.biome === "desert" ? 95 : 190;      // 24.6 km windows: ~2.4x the cloud count of the old 9.6 km map
  const cloudCount = Math.min(MAX_CLOUDS, Math.max(6, Math.round(baseCount * wd.cover)));
  list = [];
  let minY = Infinity, maxY = -Infinity;

  for (let i = 0; i < cloudCount; i++) {
    const h1 = Math.sin(i * 41.3 + s) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const h2 = Math.sin(i * 93.7 - s * 0.5) * 29143.112;
    const r2 = h2 - Math.floor(h2);
    const h3 = Math.sin(i * 19.9 + s * 0.8) * 18421.77;
    const r3 = h3 - Math.floor(h3);
    const h4 = Math.sin(i * 7.3 + s * 1.7) * 9871.337;
    const r4 = h4 - Math.floor(h4);

    // a few clouds per layer are much bigger than the rest (towering cells in a storm, wide banks when overcast)
    const giant = r4 > 0.84 ? 1 + (wd.size - 0.7) * 0.55 : 1;
    const cx = (r1 - 0.5) * 23600;
    const cz = (r2 - 0.5) * 23600;
    const cy = Math.max(260, 540 + r3 * 980 + wd.base) + (m.mountainous ? 380 : 0);
    const cw = (115 + r1 * 160) * wd.size * giant * 1.35;
    const cd = (95 + r2 * 140) * wd.size * giant * 1.35;
    const ch = (30 + r3 * 34) * wd.thick * Math.sqrt(wd.size) * (giant > 1 ? 1.25 : 1);

    list.push({ cx, cy, cz, cw, ch, cd });
    if (cy - ch * 1.0 < minY) minY = cy - ch * 1.0;
    if (cy + ch * 1.5 > maxY) maxY = cy + ch * 1.5;
  }
  list.minY = minY;
  list.maxY = maxY;
  CLOUD_CACHE.set(key, list);
  return list;
}

export function isPointInCloud(x, y, z, mapId = "kursk_fields", weather = "partly") {
  const clouds = getMapClouds(mapId, weather);
  if (y < clouds.minY || y > clouds.maxY) return false;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (
      Math.abs(x - c.cx) <= c.cw * 0.60 &&
      Math.abs(z - c.cz) <= c.cd * 0.60 &&
      Math.abs(y - (c.cy + c.ch * 0.3)) <= c.ch * 1.15
    ) {
      return true;
    }
  }
  return false;
}

export function isSegmentInCloud(ax, ay, az, bx, by, bz, mapId = "kursk_fields", weather = "partly") {
  if (isPointInCloud(bx, by, bz, mapId, weather)) return true;
  for (const t of [0.35, 0.65, 0.85]) {
    if (isPointInCloud(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, mapId, weather)) {
      return true;
    }
  }
  return false;
}

export function hasTerrainLineOfSight(ax, ay, az, bx, by, bz, mapId = "kursk_fields") {
  const dist = Math.hypot(bx - ax, by - ay, bz - az);
  if (dist < 60) return true;
  const steps = Math.min(20, Math.max(5, Math.ceil(dist / 220)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    const sz = az + (bz - az) * t;
    if (sy < sampleTerrainHeight(sx, sz, mapId) + 3.0) {
      return false;
    }
  }
  return true;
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

// ==================== FLAPS / RUDDER / COBRA / GROUND CONTACT HELPERS ====================
export const FLAP_UP = 0, FLAP_LAND = 1, FLAP_COMBAT = 2;
const COMBAT_FLAP_SHAPES = new Set(["monoplane", "monoplane_angular", "heavy_monoplane", "twin_engine", "jet_supersonic", "jet_modern"]);
/** biplanes / triplanes have no (trailing edge) flaps; every other airframe does */
export function hasFlaps(def) { return Boolean(def) && def.shape !== "biplane" && def.shape !== "triplane"; }
/** "combat" (manoeuvre) flaps: only on fighters / interceptors where a partial setting makes sense */
export function hasCombatFlaps(def) {
  return hasFlaps(def) && (def.roleClass === "fighter" || def.roleClass === "interceptor") && COMBAT_FLAP_SHAPES.has(def.shape);
}
/** how far (0..1) each stage lowers the flap */
export function flapStageTarget(stage) { return stage === FLAP_LAND ? 1.0 : stage === FLAP_COMBAT ? 0.34 : 0; }
/** Flap key: gear down -> UP <-> TAKEOFF/LANDING.  Gear up -> UP <-> COMBAT (airframes without a combat setting: UP <-> TAKEOFF/LANDING).
 *  From any lowered setting the first press always retracts them.
 *  Fixed-gear airframes (ctx.retractable === false) have no gear lever to tell the flap what is wanted, so SPEED / ground contact decide:
 *  on the ground or at landing / take-off speed -> TAKEOFF/LANDING flaps; faster in the air -> COMBAT flaps (if the airframe has them). */
export function nextFlapStage(def, stage, gearDown, ctx = null) {
  if (stage !== FLAP_UP) return FLAP_UP;
  if (ctx && ctx.retractable === false) {
    if (ctx.onGround || (ctx.speed || 0) <= def.takeoffSpeed * 1.4) return FLAP_LAND;
    return hasCombatFlaps(def) ? FLAP_COMBAT : FLAP_LAND;
  }
  if (gearDown) return FLAP_LAND;
  return hasCombatFlaps(def) ? FLAP_COMBAT : FLAP_LAND;
}
/** speed (m/s) above which a lowered flap is torn off */
export function flapSpeedLimit(def, stage) {
  if (stage === FLAP_LAND) return def.takeoffSpeed * 1.85;
  if (stage === FLAP_COMBAT) return Math.max(def.takeoffSpeed * 2.4, def.maxSpeed * 0.55);
  return Infinity;
}
/** airframes that can do a (realistic) Pugachev cobra: strong post-stall pitch authority + stable nose-down recovery */
const COBRA_CAPABLE = new Set(["ussr_su27sm", "ussr_su35s", "ussr_su57_felon", "ussr_prem_su30sm", "ussr_prem_su47", "ussr_mig29_913", "ger_mig29a_nva", "ger_mig29g", "usa_f22_raptor", "chn_j11a", "chn_j16_red_eagle", "chn_prem_j11b_ace"]);
export function canCobra(acId) { return COBRA_CAPABLE.has(acId); }
/** airframes with air / dive brakes: combat jets (not the heavy strategic ones), attack jets and the classic dive bombers */
export function hasAirbrake(def) {
  if (!def) return false;
  const id = def.id || "", sh = String(def.shape || "");
  if (/ju87|ju88|sbd|d3a|pe2|pe8|sb2c|he118|a24|il2_/.test(id)) return true;
  if (!(def.isJet || sh.startsWith("jet_"))) return false;
  if (/b1b|tu160|nimrod|il28|b52|vulcan|tu22|b58/.test(id)) return false;
  return sh !== "jet_early";
}
/** how readily hard braking at speed tips the nose over (tail-wheel biplanes worst, nose-wheel jets / heavies almost never) */
export function noseOverRisk(def) {
  if (!def) return 0;
  const sh = String(def.shape || "");
  if (sh === "biplane" || sh === "triplane") return 1.1;
  if (def.isJet || sh.startsWith("jet_")) return 0.025;
  if (sh === "heavy_bomber") return 0.03;
  if (sh === "twin_bomber" || sh === "twin_engine") return 0.07;
  if (sh === "armored_monoplane") return 0.3;
  if (sh === "heavy_monoplane") return 0.26;
  return 0.40;   // light tail-wheel fighters
}
const RUNWAY_TOP = 0.26;   // the drawn runway slab is 0.36 m thick centred at rw.y + 0.08 -> its top is 0.26 m above the terrain grid

// ==================== SHARED FLIGHT KINEMATICS (WITH LIVE BOMB WEIGHT & SAFE TAKEOFF) ====================
// Approach sink tuning (see the "APPROACH SINK" block in stepFlightKinematics)
const SINK_APPROACH_EXP = 0.27;      // approach speed = clean stall * (vMax / stall) ^ this      (~1.2x stall for a slow biplane ... ~1.65x for a Mach 1.4 fighter)
const SINK_APPROACH_ANGLE = 0.05;    // flight path below the nose at the approach speed (rad, ~3 deg)
const JET_IDLE_DRAG = 0.017, JET_IDLE_DRAG_VCAP = 150;   // jets at idle: extra decel (m/s2 per m/s of speed, speed capped) - raise to slow jets faster
const FLAP_PITCH_GND_RELIEF = 0.6;   // fraction of the flap nose-down moment removed right at the ground (0 = off, 1 = none at all)
const BELLY_MAX_REBOUND = 0.45;   // m/s: the most a belly-sliding aircraft can be pushed UP by the ground (0 = it can never hop)
const GROUND_BRAKE_JET = 3.4, GROUND_BRAKE_PROP = 2.8;   // m/s2 at full wheel brakes (was 8.5 / 6.5)
const BELLY_SLIDE_DECEL = 6.5;   // m/s2 belly / skid friction (was 11.5)
const BRAKE_TIP_SCALE = 0.42;
const SINK_MAX_ANGLE = 0.14;         // ... and at the stall speed (rad, ~8 deg)
const SINK_FADE_TOP = 1.30;          // above approach speed x this the sink is gone
const SINK_THROTTLE_RELIEF_JET = 0.5;   // sink reduced by this x throttle (jets)
const SINK_THROTTLE_RELIEF_PROP = 0.85;  // ... (propellers: the slipstream keeps the wing flying at full power, e.g. a climb-out)

export function stepFlightKinematics(plane, def, inp, dt, mapId, clientPredict = false) {
  const basis = getPlaneBasis(plane.q);
  const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };

  const engineRatio = clamp(parts.engine / 100, 0, 1);
  const engineDead = parts.engine <= 0 || Boolean(plane.propBroken);   // a prop that struck the ground is as good as a dead engine (no fire, no explosion)
  const isUnconscious = (plane.glocTimer || 0) > 0;
  const isJet = Boolean(def.isJet);

  // Flaps: each side moves toward the selected setting at its own pace; a broken (torn off) flap stays up. Left wing = +x.
  const flapTgt = hasFlaps(def) ? flapStageTarget(plane.flapStage || 0) : 0;
  const flapStep = 0.42 * dt;
  plane.flapL = plane.flapBrokenL ? 0 : (plane.flapL || 0) + clamp(flapTgt - (plane.flapL || 0), -flapStep, flapStep);
  plane.flapR = plane.flapBrokenR ? 0 : (plane.flapR || 0) + clamp(flapTgt - (plane.flapR || 0), -flapStep, flapStep);
  const flapAvg = (plane.flapL + plane.flapR) * 0.5;
  const flapDiff = plane.flapL - plane.flapR;
  const cobraK = COBRA_CAPABLE.has(def.id) ? 1 : 0;

  // Air / dive brakes: toggled with their own key, or deployed automatically while the throttle sits at idle and the throttle-down key is held
  const abOk = hasAirbrake(def);
  const abWant = abOk && ((plane.glocTimer || 0) <= 0) && (Boolean(plane.abOn) || (Boolean(inp.brake) && !(inp.throttle > 0.02)));
  plane.brk = (plane.brk || 0) + clamp((abWant ? 1 : 0) - (plane.brk || 0), -2.2 * dt, 2.2 * dt);

  // Live Bomb Weight & Drag Impact (heavier until dropped — lightens immediately on bomb release!)
  const remBombs = Math.max(0, plane.bombs || 0);
  const unitBombMass = Number.isFinite(plane.bombUnitMass) ? plane.bombUnitMass : (def.defaultBombMass || 0);
  const unitBombDrag = Number.isFinite(plane.bombUnitDrag) ? plane.bombUnitDrag : (def.defaultBombDrag || 0);
  const extraBombMass = remBombs * unitBombMass + (plane.gunMassKg || 0);
  const weightRatio = clamp((def.mass + extraBombMass) / Math.max(1, def.mass), 1.0, 1.48);
  const loadAgiMult = 1 / Math.pow(weightRatio, 0.72);
  const loadStallMult = Math.sqrt(Math.min(1.22, weightRatio));
  const bombDrag = remBombs * unitBombDrag;

  const targetThrottle = engineDead
    ? 0
    : isUnconscious
      ? plane.throttle
      : clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);

  const upSpool = def.spoolUp || (isJet ? (def.tier === 5 ? 0.34 : def.tier === 6 ? 0.50 : def.tier <= 8 ? 0.76 : 1.05) : 0.68);
  const dnSpool = isJet ? 0.78 : 0.92;
  const spoolRate = targetThrottle > plane.throttle ? upSpool : dnSpool;
  plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

  const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
  const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
  const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
  const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));
  const aCrit = isJet ? 0.46 : 0.40; // critical angle of attack (rad) — wing stalls beyond this

  // Power plant: a single engine loses power progressively; on multi-engine aircraft the engines quit ONE AT A TIME as the power plant is hit
  // (the last one keeps running until the part is destroyed), and a dead engine out on a wing yaws / rolls the aircraft toward it.
  const nEng = def.engines || 1;
  let engineMult, engAsym = 0;
  if (engineDead) engineMult = 0;
  else if (nEng <= 1) engineMult = 0.28 + 0.72 * engineRatio;
  else {
    const lost = Math.min(nEng - 1, Math.floor((1 - engineRatio) * nEng + 1e-6));
    engineMult = ((nEng - lost) / nEng) * (0.85 + 0.15 * engineRatio);
    if (lost % 2 === 1) engAsym = 1 / nEng;              // an odd number out: one side has less thrust
  }
  plane.engOut = engineDead ? nEng : (nEng > 1 ? Math.min(nEng - 1, Math.floor((1 - engineRatio) * nEng + 1e-6)) : 0);

  // lifting-body airframes (F-15, Flankers, MiG-29, F-14...) keep part of their lift in the fuselage when a wing is shot away
  const bodyLift = def.bodyLift || 0;
  // Organic, gradual lift loss per wing: bullet holes cost little, structural damage a lot, a wing that is gone gives nothing. How fast the
  // lift goes with damage depends on the real structure (def.wingRobust: ~2 sturdy P-47 / IL-2 / A-10 / heavy bombers, ~1.3 fragile
  // A6M / Ki-43 / F-104; biplanes have two wings to share the load).
  const wRob = def.wingRobust || 1.6;
  const hL = clamp(parts.wingL / 100, 0, 1), hR = clamp(parts.wingR / 100, 0, 1);
  const liftL = hL <= 0 ? 0 : 1 - Math.pow(1 - hL, wRob), liftR = hR <= 0 ? 0 : 1 - Math.pow(1 - hR, wRob);
  plane.wingLiftL = liftL; plane.wingLiftR = liftR;
  const wingIntegrity = clamp(bodyLift + (1 - bodyLift) * (liftL + liftR) / 2, 0.25, 1.0);
  const effStallSpeed = (def.stallSpeed * loadStallMult) / Math.sqrt(Math.max(0.45, wingIntegrity)) / Math.sqrt(1 + 0.55 * flapAvg);   // flaps lower the stall speed
  const effTakeoffSpeed = def.takeoffSpeed * Math.min(1.07, loadStallMult) * (1 - 0.13 * flapAvg);

  // 1. G-FORCE PHYSIOLOGY (Gradual G-tolerance scaling across Tiers I–X within the nation)
  const rawG = plane.onGround
    ? 1.0
    : clamp(basis.up.y + (fwdSpeed * plane.angVel.p) / (9.81 * (def.gLimit ? REAL_SPEED_SCALE : 1)), -7.2, 13.5);   // g felt by the pilot in real-world terms
  plane.gForce = (plane.gForce ?? 1.0) + (rawG - (plane.gForce ?? 1.0)) * Math.min(1, 8.5 * dt);

  const tierStep = clamp((def.tier || 1) - 1, 0, 9);
  const gOnset = 4.9 + tierStep * 0.42;
  const negOnset = -(2.1 + tierStep * 0.22);
  const gRateScale = clamp(0.76 - tierStep * 0.042, 0.36, 0.80);
  const gRecScale = 1.15 + tierStep * 0.15;
  const glocDurScale = clamp(0.88 - tierStep * 0.055, 0.35, 0.90);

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
      plane.gBlack = clamp(0.92 - tierStep * 0.035, 0.58, 0.92);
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
        plane.glocTimer = clamp(rawGloc * glocDurScale, 0.42, 2.0);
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
    // Stall is an angle-of-attack phenomenon. Speed matters because less speed (or more load factor) needs more
    // AoA to make the same lift ("accelerated stall": stall speed rises with sqrt of load factor).
    const absAoa = Math.abs(aoa);
    const loadN = clamp(Math.abs(plane.gForce ?? 1.0), 1.0, 7.0);
    const vStallN = effStallSpeed * Math.sqrt(1 + 0.55 * (loadN - 1));
    const speedRatioN = fwdSpeed / Math.max(1, vStallN);

    // Smooth, continuous ramps (buffet starts early and builds) instead of a single threshold line.
    const aoaStallTarget = smoothstep(aCrit * 0.80, aCrit * 1.32, absAoa);
    const speedStallRaw = 1 - smoothstep(0.80, 1.22, speedRatioN);
    // At low AoA a slow aircraft is only "mushy" (low control, weak lift); real stall needs the AoA to follow.
    const speedWeight = 0.28 + 0.72 * smoothstep(aCrit * 0.35, aCrit * 0.85, absAoa);
    const targetStall = Math.max(aoaStallTarget, speedStallRaw * speedWeight);

    if (targetStall > plane.stalling) {
      // Flow separation spreads over the wing: quick when deep in the stall, gentle at the buffet onset.
      const onsetRate = (0.45 + 1.05 * targetStall) * dt;
      plane.stalling = clamp(plane.stalling + Math.min(targetStall - plane.stalling, onsetRate), 0, 1);
    } else {
      // Recovery needs the AoA to come back below critical (unload the wing) AND airspeed to rebuild.
      const attached = 1 - smoothstep(aCrit * 0.55, aCrit * 0.95, absAoa);
      const excess = Math.max(0, speedRatioN - 0.85);
      const recRate = (0.18 + attached * (0.95 + excess * 2.4)) * dt;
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

  // KNIFE-EDGE: with the wings (near) vertical the rudder / fuselage lift becomes the "elevator" of the turn, so the yaw axis must be able to bend the flight path
  // about as hard as the pitch axis does in a normal turn (not at the small yaw-damper rate used for coordinating turns)
  const knifeF = (!plane.onGround && def.gLimit) ? smoothstep(0.30, 0.92, Math.abs(basis.left.y)) : 0;
  const yawRateEff = def.yawRate + Math.max(0, def.pitchRate * 0.95 - def.yawRate) * knifeF;

  let pitchCmd = 0;
  let yawCmd   = 0;
  let rollCmd  = 0;

  if ((plane.glocTimer || 0) <= 0) {
    if (Math.abs(manualRoll) > 0.05) {
      rollCmd = manualRoll;
      plane.manualRollBlend = clamp((plane.manualRollBlend || 0) + 5.5 * dt, 0, 1);
    }

    if (!inp.freeLook) {
      // a real-performance aircraft has a (much) lower maximum pitch / yaw rate than the old arcade values: keep the small-error loop gain so the nose still tracks the cursor crisply, and just saturate sooner
      const kP = def.gLimit ? clamp(1.4 / Math.max(0.12, def.pitchRate), 1, 6) : 1;
      const kY = def.gLimit ? clamp(0.8 / Math.max(0.08, yawRateEff), 1, 6) : 1;
      pitchCmd = clamp(localAimY * 2.55 * kP, -1, 1);
      yawCmd   = clamp(-localAimX * 1.45 * kY, -1, 1);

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

  // Keyboard elevator (S = pitch up, W = pitch down by default): overrides the mouse pitch while held, so loops / pull-throughs and the rotation on take-off are possible
  const pitchKey = (plane.glocTimer || 0) > 0 ? 0 : clamp(Number.isFinite(inp.pitch) ? inp.pitch : 0, -1, 1);
  if (Math.abs(pitchKey) > 0.05) pitchCmd = pitchKey * 0.96;

  // COBRA (Pugachev): cobra-capable airframes only. A hard, sustained pull at a moderate speed commits the pitch-up past the vertical (the mouse
  // cursor cannot go "over the top"); once the nose is ~110 deg up, or after ~1.5 s, the stick is released and the airframe's own stability
  // pitches it back down while the post-stall drag eats the speed - it is NOT free: energy is lost and the aircraft is vulnerable.
  if (cobraK && !plane.onGround && (plane.glocTimer || 0) <= 0) {
    const spdNow = Math.hypot(plane.vx, plane.vy, plane.vz);
    const inWindow = spdNow < def.maxSpeed * 0.50 && spdNow > def.stallSpeed * 1.15;
    if (!(plane.cobraT > 0) && pitchCmd > 0.82 && inWindow && !plane.cobraCool) { plane.cobraT = 1.9; plane.cobraCool = 4.5; }
    if (plane.cobraCool > 0) plane.cobraCool = Math.max(0, plane.cobraCool - dt);
    if (plane.cobraT > 0) {
      plane.cobraT -= dt;
      if (basis.up.y < -0.34 || pitchCmd < -0.3 || spdNow < def.stallSpeed * 0.55) plane.cobraT = 0;
      else pitchCmd = Math.max(pitchCmd, 0.96);
    }
  } else if (plane.cobraT) { plane.cobraT = 0; }

  // 4. PART DAMAGE + BOMB WEIGHT CONTROL RESPONSE
  const tailRatio = clamp(parts.tail / 100, 0, 1);
  // Tail: conventional / V-tails pitch AND yaw with the tail; tailless (delta / canard-delta / flying wing) airframes pitch with elevons on
  // the wing, so losing the "tail" (the fin) costs yaw but not pitch - wing damage costs them pitch instead.
  const tailless = def.tailType === "n";
  const yawPartMult   = parts.tail <= 0 ? (tailless ? 0.25 : 0.0) : (0.20 + 0.80 * tailRatio);
  const pitchPartMult = tailless
    ? (0.50 + 0.50 * clamp((parts.wingL + parts.wingR) / 200, 0, 1)) * (parts.tail <= 0 ? 0.9 : 1)
    : (parts.tail <= 0 ? 0.28 : (0.45 + 0.55 * tailRatio));
  // ailerons ride on the wings: each side's authority goes with what is left of that wing (a lost wing takes its aileron along)
  const rollPartMult  = 0.30 + 0.35 * Math.pow(liftL, 1.3) + 0.35 * Math.pow(liftR, 1.3);

  const speedRatio = fwdSpeed / effStallSpeed;
  const ctrlAuth = plane.onGround
    ? clamp(fwdSpeed / effTakeoffSpeed, 0.18, 0.90)
    : clamp(Math.pow(Math.max(0.18, speedRatio), 1.10), 0.18, 1.08) * (1 - plane.stalling * 0.52);

  const highSpeedStiff = speed > def.maxSpeed * 0.82
    ? clamp(1 - (speed - def.maxSpeed * 0.82) / (def.diveMaxSpeed * 1.25), def.tier >= 9 ? 0.82 : 0.68, 1.0)
    : 1.0;

  const maxGCap = def.gLimit ? def.gLimit * REAL_SPEED_SCALE : (def.tier >= 10 ? 12.2 : def.tier >= 9 ? 11.4 : def.tier >= 7 ? 10.5 : 9.8);   // real g-limit, expressed in the speed-compressed world
  // Lift-limited turn rate: the wing can only make n = (V / Vstall)^2 g, so a slow aircraft cannot turn hard however strong the elevator is
  // (real-performance aircraft only). Expressed in the speed-compressed world (REAL_SPEED_SCALE), omega = g * sqrt(n^2 - 1) / V.
  const nLift = (def.gLimit && !plane.onGround)
    ? ((cobraK && plane.cobraT > 0) ? def.gLimit : Math.min(def.gLimit, 1.12 * (fwdSpeed / Math.max(1, effStallSpeed)) ** 2))   // a cobra-capable airframe holds its (thrust / high-alpha) pitch authority past the lift limit
    : 0;
  const maxAeroPitch = plane.onGround
    ? def.pitchRate
    : def.gLimit
      ? Math.max(0.10, AGILITY_FEEL * (9.81 * REAL_SPEED_SCALE * Math.sqrt(Math.max(0, nLift * nLift - 1))) / Math.max(24, fwdSpeed))
      : Math.max(0.46, (maxGCap * 9.81) / Math.max(24, fwdSpeed));

  // elevator authority normally follows the speed ALONG the nose, which collapses at 80 deg AoA; a cobra-capable airframe keeps its (thrust / high-alpha) control power
  const ctrlAuthP = plane.onGround ? ctrlAuth : Math.max(ctrlAuth, 0.8 * cobraK * smoothstep(0.15, 0.55, pitchCmd) * clamp(Math.pow(Math.max(0.18, speed / effStallSpeed), 1.1), 0.18, 1.08) * (1 - plane.stalling * 0.3));
  // Cobra window: cobra-capable airframes, stick held back, at a moderate speed (not too slow to fly, not so fast that the airframe is g-limited)
  const cobraGate = (plane.cobraT > 0 ? cobraK : 0) * smoothstep(0.15, 0.55, pitchCmd) * (1 - smoothstep(def.maxSpeed * 0.30, def.maxSpeed * 0.55, speed)) * smoothstep(def.stallSpeed * 0.9, def.stallSpeed * 1.5, speed) * (plane.onGround ? 0 : 1);
  let targetP = clamp(
    pitchCmd * ((cobraK ? def.pitchRate + Math.max(0, 1.5 - def.pitchRate) * cobraGate : def.pitchRate * (def.gLimit ? AGILITY_FEEL : 1)) * 0.86) * (1 + 0.9 * cobraGate) * ctrlAuthP * highSpeedStiff * pitchPartMult * gCtrlMult * loadAgiMult,
    -maxAeroPitch * 0.65,
    maxAeroPitch * (1 + 1.3 * cobraGate)
  );
  let targetR = rollCmd * (def.rollRate * 1.18) * ctrlAuth * highSpeedStiff * rollPartMult * gCtrlMult * loadAgiMult;
  let targetY = yawCmd  * (yawRateEff * 0.84) * ctrlAuth * yawPartMult * gCtrlMult * loadAgiMult;
  if (knifeF > 0) { const yLim = maxAeroPitch * (0.5 + 0.5 * knifeF); targetY = clamp(targetY, -yLim, yLim); }   // same lift-limited ceiling as the pitch axis

  if (!plane.onGround) {
    // the roll moment comes from the LIFT difference between the wings: light damage needs a touch of stick, a lost wing rolls the aircraft
    // harder than the remaining aileron can hold (unless the fuselage carries a good part of the lift)
    const liftDiff = (liftL - liftR) * (1 - 0.85 * bodyLift);
    let imbR = 0;   // uncommanded roll from the damage (wing lift difference + a dead engine on one side)
    if (Math.abs(liftDiff) > 0.02) {
      const flowScale = clamp(fwdSpeed / def.stallSpeed, 0.35, 1.6);
      const rollK = Math.max(1.55, def.rollRate * 0.75);
      const wingImbalance = Math.sign(liftDiff) * Math.pow(Math.abs(liftDiff), 1.15);
      imbR += wingImbalance * rollK * flowScale;
      targetY += wingImbalance * 0.22 * flowScale;
    }
    if (engAsym > 0) {
      // engine out on one side (plane.engSide: +1 = a left engine is dead): the live side yaws the nose and drops the dead wing toward it.
      // Sized against the rudder / aileron the type has: holdable at normal speed, out of control near the stall (real "Vmc").
      const k = def.engLayout === "w" ? 1 : def.engLayout === "c" ? 0.15 : 0;
      const es = plane.engSide || 1;
      const slowK = clamp((1.35 * effStallSpeed) / Math.max(1, fwdSpeed), 0.35, 1.25);
      const asym = engAsym * 2 * plane.throttle * k * slowK;     // 1.0 = a twin with one dead engine at full power near the stall
      targetY -= es * asym * yawRateEff * 0.84 * 0.75;
      imbR -= es * asym * def.rollRate * 0.12;
    }
    targetR += imbR;
    // Mouse-aim flying: the "pilot" instinctively holds the stick against the damage roll - up to ~80% of the aileron that is left.
    // Light / moderate damage is held, heavy damage overpowers it (manual A/D roll can still use the full aileron).
    if (imbR !== 0 && !inp.freeLook && Math.abs(manualRoll) <= 0.05) {
      const avail = def.rollRate * 1.18 * ctrlAuth * rollPartMult * gCtrlMult * 0.8;
      targetR -= Math.sign(imbR) * Math.min(Math.abs(imbR), avail);
    }
  }

  // Flap effects in the air: nose-down pitching moment, and a rolling / yawing moment when the two flaps differ (broken on one side)
  const flowScaleF = clamp(fwdSpeed / def.stallSpeed, 0.35, 1.7);
  const sideSlipV = plane.vx * basis.left.x + plane.vy * basis.left.y + plane.vz * basis.left.z;
  const betaAir = clamp(Math.atan2(sideSlipV, Math.max(8, fwdSpeed)), -0.6, 0.6);   // + = air from the left
  if (!plane.onGround) {
    // take-off / landing flaps: the nose-down moment is mostly cancelled near the ground (the pilot is rotating or flaring and needs the elevator, not a fight)
    const flapNearGnd = plane.y < 400 ? 1 - FLAP_PITCH_GND_RELIEF * (1 - smoothstep(6, 50, plane.y - sampleSurfaceHeight(plane.x, plane.z, mapId))) : 1;
    targetP -= flapAvg * 0.11 * flapNearGnd * Math.min(1.4, flowScaleF) * (def.gLimit ? clamp(def.pitchRate * 0.78 / 1.1, 0.12, 1) : 1);
    if (Math.abs(flapDiff) > 0.015) {
      targetR += flapDiff * 1.35 * flowScaleF;      // the side with more flap lifts more: left flap lower -> left wing rises (+roll)
      targetY -= flapDiff * 0.45 * flowScaleF;     // ...and drags more -> the nose swings toward that side
    }
    // dihedral effect: air from the left lifts the left wing (so rudder-induced slip rolls the aircraft the way the nose points)
    targetR += betaAir * 1.1 * clamp(flowScaleF, 0.3, 1.4) * (0.4 + 0.6 * wingIntegrity);
  }

  if (plane.onGround) {
    targetR = clamp(-basis.left.y * 3.5, -1, 1);
    if (fwdSpeed < effTakeoffSpeed * 0.72) targetP = Math.min(targetP, 0);
    targetY = clamp(-localAimX * 1.25, -0.7, 0.7) * clamp(speed / 12, 0.1, 1.0) * Math.max(0.25, yawPartMult);
  } else if (plane.stalling > 0.03) {
    const S = plane.stalling;
    const aoaN = clamp(aoa / aCrit, -1.7, 1.7);               // + = nose above the flight path, - = below
    const slipVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.left);
    const beta = clamp(Math.atan2(slipVel, Math.max(8, fwdSpeed)), -0.6, 0.6); // sideslip, + = air from the left

    // (a) The elevator cannot raise AoA past critical: pulling deeper into the stall does nothing.
    // Cobra-capable airframes keep their elevator authority past the critical AoA while the pilot holds the pull.
    const cobraHold = Math.max(cobraGate, cobraK * smoothstep(0.15, 0.55, pitchCmd) * smoothstep(def.stallSpeed * 0.55, def.stallSpeed * 0.9, speed) * 0.85);
    if (aoaN * targetP > 0 && Math.abs(aoaN) > 0.8) {
      targetP *= 1 - 0.80 * S * smoothstep(0.8, 1.15, Math.abs(aoaN)) * (1 - 0.92 * cobraHold);
    }

    // (b) Stall pitch break: the airframe's static stability swings the nose toward the relative wind, i.e. toward
    //     where the aircraft is actually going. Nose-high -> nose falls; inverted/negative-AoA stall -> the nose
    //     moves the other way in the body frame. Direction comes from the actual AoA, never a fixed "pitch down".
    const breakRate = def.pitchRate * 0.62;
    targetP -= aoaN * (0.10 * S + 1.05 * S * S) * breakRate * (1 - 0.90 * cobraHold);   // released stick -> full nose-down break: the cobra comes back by itself

    // (c) Weathervane: sideslip yaws the nose toward the relative wind.
    targetY -= beta * (0.9 * S + 1.7 * S * S);

    // (d) Departure: past the stall the wing that is more stalled drops. The direction is not scripted: it comes from
    //     the existing roll rate (autorotation), sideslip, wing damage and only a tiny tie-breaker.
    if (S > 0.32) {
      const deep = (S - 0.32) / 0.68;
      const dmg = (parts.wingL - parts.wingR) / 100;                 // negative -> left wing weaker -> drops (roll < 0)
      const torque = isJet ? 0 : -0.12 * plane.throttle;             // prop torque: left wing tends to drop under power
      const seed = plane.angVel.r * 0.55 + beta * 2.2 + dmg * 1.6 + torque + (plane.stallDropSign || 1) * 0.04;
      const dir = Math.sign(seed || 1) * Math.max(0.22, Math.min(1, Math.abs(seed)));
      const gain = deep * deep;
      targetR += dir * gain * 1.30;
      targetY += dir * gain * (0.35 + 0.35 * Math.max(0, Math.abs(aoaN) - 0.9)); // yaw builds into a spin when AoA stays high
    }
  }

  // RUDDER (Q / E): independent yaw. +1 = nose left. Works on the ground as nose-wheel / tail-wheel steering.
  const rudderIn = (plane.glocTimer || 0) > 0 ? 0 : clamp(Number.isFinite(inp.rudder) ? inp.rudder : 0, -1, 1);
  if (Math.abs(rudderIn) > 0.01) {
    const rudAuth = plane.onGround ? clamp(speed / 14, 0.15, 1.0) : ctrlAuth * (1 - plane.stalling * 0.45);
    targetY -= rudderIn * yawRateEff * 0.95 * rudAuth * yawPartMult * gCtrlMult * loadAgiMult;
  }

  const gRespScale = (plane.glocTimer || 0) > 0 ? 0.32 : (0.45 + 0.55 * gCtrlMult);
  const rotResp = clamp(9.0 - 0.85 * ((def.mass + extraBombMass * 0.65) / (isJet ? (def.gLimit ? 17000 : 7600) : (def.gLimit ? 8000 : 3400))), 5.4, 8.2) * gRespScale;   // real-mass aircraft: the mass scale is larger (they are heavier than the old class values)
  const rotBlend = 1 - Math.exp(-rotResp * dt);
  plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
  plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
  plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

  const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
  const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
  const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
  plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

  const nb = getPlaneBasis(plane.q);

  // 5. LIFT, THRUST (WITH SAFE RUNWAY TAKEOFF UNDER HEAVY BOMBS), DRAG & INERTIA
  const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
  const airDensity = Math.max(0.28, 1 - altRatio * (isJet ? 0.42 : 0.62));

  // Protect runway takeoff acceleration even under max bomb load so bombers always lift off safely
  const effMass = plane.onGround
    ? (def.mass * Math.min(weightRatio, 1.10))
    : (def.mass + extraBombMass);

  // Propeller thrust falls with airspeed (P = T*V): static / slow-speed thrust is several times the thrust at top speed. Jets are ~constant.
  const staticBoost = isJet
    ? (def.tier === 5 && !def.gLimit ? (0.84 + 0.20 * clamp(fwdSpeed / def.maxSpeed, 0, 1)) : 1.0)
    : (def.gLimit
        ? clamp(Math.pow(def.maxSpeed / Math.max(fwdSpeed, def.maxSpeed * 0.33), 0.8), 1.0, 2.4)
        : (1.0 + 0.44 * clamp(1 - fwdSpeed / (effTakeoffSpeed * 1.25), 0, 1)));
  const afterburnerBoost = (def.afterburner && plane.throttle > 0.88)
    ? (1.0 + ((plane.throttle - 0.88) / 0.12) * 0.28)
    : 1.0;

  let thrustAcc = (def.maxThrust / effMass) * plane.throttle * engineMult * staticBoost * afterburnerBoost * (isJet ? (0.62 + 0.38 * airDensity) : (0.45 + 0.55 * airDensity));
  if (plane.onGround && def.gLimit && fwdSpeed < def.takeoffSpeed * 1.05) {
    // the runways are short (airspace is compressed): guarantee a take-off roll of ~40% of the runway whatever the real-world field length of the type
    const aTo = (def.takeoffSpeed * def.takeoffSpeed) / (2 * TAKEOFF_REF_RUNWAY * 0.40);
    thrustAcc = Math.max(thrustAcc, aTo * plane.throttle * engineMult);
  }
  let ax = nb.fwd.x * thrustAcc;
  let ay = nb.fwd.y * thrustAcc - 9.81;
  let az = nb.fwd.z * thrustAcc;

  const stallLiftMult = 1 - Math.pow(plane.stalling, 1.35) * 0.64;
  const speedSupport = clamp(Math.pow(fwdSpeed / (effStallSpeed * 1.02), 2), 0, 1.08);
  const baseLift = 9.81 * speedSupport * wingIntegrity * airDensity * stallLiftMult;

  const dynQ = Math.pow(fwdSpeed / (effStallSpeed * 1.15), 2);
  const aoaCl = Math.abs(aoa) <= 0.48
    ? (aoa * 3.05)
    : Math.sign(aoa) * Math.max(0.24, 1.46 - (Math.abs(aoa) - 0.48) * 2.2);
  const flapManeuver = 0.20 * Math.min(1, flapAvg / 0.34) + 0.10 * Math.max(0, (flapAvg - 0.34) / 0.66);   // combat flaps: more lift for the turn; landing flaps: a bit more again
  const maneuverLift = 9.81 * dynQ * def.liftCoeff * (1 + flapManeuver) * wingIntegrity * airDensity * stallLiftMult * aoaCl * loadAgiMult;
  // on the ground the wing only carries the aircraft once it is really at rotation speed (otherwise a fast touchdown would float on its own lift)
  const groundLiftK = plane.onGround
    ? smoothstep(0.015, 0.07, Math.asin(clamp(nb.fwd.y, -0.95, 0.95)) - ((plane.gearDown && !plane.gearBroken) ? (def.groundPitch || 0) : 0)) * smoothstep(0.85, 1.0, fwdSpeed / Math.max(1, effTakeoffSpeed))
    : 1;
  const liftAcc = clamp((baseLift + maneuverLift) * groundLiftK, -28, isJet ? 60 : 42);

  if (!plane.onGround || fwdSpeed > effTakeoffSpeed * 0.85) {
    ax += nb.up.x * liftAcc;
    ay += nb.up.y * liftAcc;
    az += nb.up.z * liftAcc;
  }

  // lowered gear adds ~half of the clean airframe's parasitic drag (was a fixed value that tripled the drag of small, clean jets)
  const gearDrag = (!plane.onGround && plane.gearRetractable && plane.gearDown && !plane.gearBroken) ? (def.gLimit ? def.dragCoeff * 0.55 : 0.00028) : 0;
  const flapDrag = def.dragCoeff * 0.95 * Math.pow(flapAvg, 1.7);
  const brakeDrag = (plane.brk || 0) * (isJet ? 0.00027 : 0.00046);
  const damageDrag = 1 + (2 - hL - hR) * 0.18 + (2 - liftL - liftR) * 0.12 + (1 - tailRatio) * 0.15;   // torn skin + a broken lifting surface
  const wingLossInduced = 1 / Math.max(0.45, wingIntegrity);   // a shot-up wing has to work at a higher lift coefficient: more induced drag
  const turnLoad = Math.abs(plane.angVel.p) + Math.abs(plane.angVel.y) * 0.45;
  const mach = speed / HA_CONFIG.machSpeed;
  // Wave drag: rises through the transonic band and STAYS high when supersonic (easing off slowly), so the drag curve keeps growing with
  // speed - every jet has one stable top speed (the old hump fell away right after Mach 1 and left no stable speed between ~M1.0 and M1.16).
  // Older (pre area-rule / less refined) airframes pay more than modern ones.
  const waveK = def.tier >= 8 ? 0.22 : def.tier >= 7 ? 0.30 : 0.38;
  const waveDrag = mach > 0.82 ? 1 + waveK * smoothstep(0.82, 1.04, mach) * (1 - 0.35 * smoothstep(1.04, 1.7, mach)) : 1.0;

  const runwayBombDrag = plane.onGround ? bombDrag * 0.25 : bombDrag;
  // post-stall form drag (a wing at 40-90 deg AoA is a flat plate) and sideslip drag; this is what makes a cobra bleed its speed
  const absAoaD = Math.abs(aoa);
  const aoaPost = smoothstep(aCrit * 1.05, aCrit * 2.0, absAoaD);
  const postStallDrag = Math.min(60, 0.0065 * Math.pow(Math.sin(Math.min(absAoaD, 1.5708)), 2) * aoaPost * speed * speed * airDensity);
  const slipDrag = 1 + 2.2 * Math.pow(Math.sin(Math.min(Math.abs(betaAir), 0.6)), 2);
  const turnLoadI = Math.min(turnLoad, maxAeroPitch * 1.1) * (1 - 0.9 * aoaPost);   // induced drag follows the achievable (lift) turn rate, not a nose that is merely rotating post-stall
  // Level-flight (1 g) induced drag c*g^2/(rho*v^2): with the parasitic d*rho*v^2 it gives each aircraft its real best glide ratio at the
  // best-glide speed, and more sink when slower or faster (before, slow flight was almost free of drag and a dead-engine glide went on too long).
  // (the AoA-tilted lift vector already makes some induced drag; glideCi is the calibrated remainder that brings the best glide to the real L/D)
  const gCi = def.glideCi || 0;
  // ground effect: within about one wingspan of the ground the induced drag drops (up to ~half) - weak aircraft can build speed after lift-off
  let groundEff = 1;
  if (gCi > 0 && !plane.onGround && plane.y < 400) {
    const aglG = plane.y - sampleSurfaceHeight(plane.x, plane.z, mapId);
    groundEff = 0.5 + 0.5 * clamp(aglG / 14, 0, 1);
  }
  const inducedLevel = (gCi > 0 && !plane.onGround)
    ? (gCi * 96.24 * weightRatio * weightRatio * wingLossInduced * groundEff) / (Math.max(0.3, airDensity) * Math.max(fwdSpeed, effStallSpeed * 0.8, 15) ** 2) * (1 - 0.9 * aoaPost)
    : 0;
  // a dead / idling propeller windmills (single-engine props cannot feather it; multi-engine aircraft feather the dead ones); a jet windmills a little
  const idleProp = engineDead || plane.throttle < 0.06;
  const windmill = !idleProp ? 1 : isJet ? 1.04 : nEng > 1 ? 1.10 : engineDead ? 1.30 : 1.12;
  // jets at idle: the engine is a big windmilling air brake (ram drag + spooled-down compressor) and the airframe is clean: without this a modern jet
  // glided for a minute+ before slowing to approach speed. Fades out as soon as the throttle is opened; capped so it never adds sink (no lift change).
  const jetIdleDrag = (isJet && !plane.onGround && !plane.afterburner) ? JET_IDLE_DRAG * (1 - smoothstep(0.05, 0.4, plane.throttle)) * Math.min(speed, JET_IDLE_DRAG_VCAP) * weightRatio * airDensity : 0;
  const dragAcc = jetIdleDrag + inducedLevel + ((def.dragCoeff + gearDrag + flapDrag + brakeDrag + runwayBombDrag) * speed * speed * airDensity * damageDrag * waveDrag * slipDrag * windmill) + (def.inducedK ? (def.inducedK * turnLoadI * turnLoadI * weightRatio / Math.max(0.5, airDensity)) : (turnLoad * speed * (def.turnBleed || 0.082) * weightRatio)) + postStallDrag;   // induced drag of a turn: decel ~ k * omega^2 (independent of speed, grows with weight, thin air)
  if (speed > 0.2) {
    ax -= (plane.vx / speed) * dragAcc;
    ay -= (plane.vy / speed) * dragAcc;
    az -= (plane.vz / speed) * dragAcc;
  }

  plane.vx += ax * dt;
  plane.vy += ay * dt;
  plane.vz += az * dt;

  if (!plane.onGround && speed > 4) {
    // In a stall the flight path no longer follows the nose: the aircraft is mostly ballistic (it mushes / falls).
    const alignRate = (def.inertiaLerp * 0.96) * airDensity * (1 - plane.stalling * 0.88) * (1 - 0.8 * aoaPost) * (1 - 0.75 * cobraGate) * clamp(fwdSpeed / effStallSpeed, 0.35, 1.25) * loadAgiMult;
    const alignBlend = clamp(alignRate * dt, 0, 0.44);
    const curSpd = Math.hypot(plane.vx, plane.vy, plane.vz);

    // ---- APPROACH SINK (relative to THIS aircraft's stall speed and top speed) ----
    // The velocity used to be pulled straight onto the nose, so the aircraft kept its altitude at ANY speed above the stall and only fell once
    // `stalling` kicked in. Now the flight path sits below the nose when the aircraft is slow (the angle of attack grows as the speed drops):
    //   fwdSpeed >= vApp * SINK_FADE_TOP : no sink (cruise, combat)
    //   fwdSpeed == vApp                 : SINK_APPROACH_ANGLE below the nose (a normal ~3 deg approach glide with a level nose)
    //   fwdSpeed == stall speed          : SINK_MAX_ANGLE below the nose, then the real stall takes over
    // vApp = clean stall speed * (vMax / stall) ^ SINK_APPROACH_EXP, i.e. it follows each aircraft's own speed envelope (flaps do not move it;
    // they lower the stall speed, so the sink is spread over a wider speed range = a gentler descent).
    // Per aircraft overrides in the definition:  def.approachMult (vApp / stall)   def.sinkMax (rad)   def.sinkApproach (rad)
    const stallClean = effStallSpeed * Math.sqrt(1 + 0.55 * flapAvg);
    const envRatio = Math.max(1.15, def.maxSpeed / Math.max(1, stallClean));
    const vApp = def.approachMult ? stallClean * def.approachMult : stallClean * Math.pow(envRatio, SINK_APPROACH_EXP);
    const aApp = def.sinkApproach !== undefined ? def.sinkApproach : SINK_APPROACH_ANGLE;
    const aMax = def.sinkMax !== undefined ? def.sinkMax : SINK_MAX_ANGLE;
    let sagA = 0;
    if (fwdSpeed < vApp * SINK_FADE_TOP) {
      if (fwdSpeed >= vApp) sagA = aApp * smoothstep(vApp * SINK_FADE_TOP, vApp, fwdSpeed);
      else sagA = aApp + (aMax - aApp) * clamp((vApp - fwdSpeed) / Math.max(1, vApp - effStallSpeed), 0, 1);
      sagA *= 1 - (isJet ? SINK_THROTTLE_RELIEF_JET : SINK_THROTTLE_RELIEF_PROP) * plane.throttle;   // engine thrust carries part of the weight (a propeller also blows the wing: power-on stall is lower)
      sagA *= 1 - cobraGate;                                   // the cobra has its own model
      if ((plane.liftGrace || 0) > 0) sagA = 0;                // just lifted off: no sink while the wheels are still leaving the runway
      if (sagA > 0 && plane.y < 400) {                         // ground effect: the cushion under the wing softens the sink in the flare
        const aglS = plane.y - sampleSurfaceHeight(plane.x, plane.z, mapId);
        sagA *= 0.3 + 0.7 * clamp(aglS / 40, 0, 1);
      }
    }
    const cs = Math.cos(sagA), sn = Math.sin(sagA);            // target = the nose rotated by sagA towards the belly
    const tdx = nb.fwd.x * cs - nb.up.x * sn, tdy = nb.fwd.y * cs - nb.up.y * sn, tdz = nb.fwd.z * cs - nb.up.z * sn;

    plane.vx += (tdx * curSpd - plane.vx) * alignBlend;
    plane.vy += (tdy * curSpd - plane.vy) * alignBlend;
    plane.vz += (tdz * curSpd - plane.vz) * alignBlend;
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

  // 6. SURFACE / WATER / RUNWAY CONTACT
  // The gear is a spring + damper at the MEASURED wheel height of this airframe (not a fixed height): a touchdown compresses the struts
  // and the aircraft settles by itself (weight), and attitude changes are rate limited - there is no snap to the runway any more.
  const surfaceY = sampleSurfaceHeight(plane.x, plane.z, mapId);
  const overWater = isWaterAt(plane.x, plane.z, mapId);
  if (overWater && plane.y <= surfaceY + 1.55) {
    plane.y = surfaceY;
    if (clientPredict) { plane.vy = 0; }
    return { hitWater: true, surfaceY };
  }

  const rw = getRunwayAt(plane.x, plane.z, 8, 16);
  const rwSlab = getRunwayAt(plane.x, plane.z, 0, 0);
  // closing speed on the terrain along its NORMAL (a mountain slope hit head-on has almost no vertical sink rate but a huge closing speed)
  const terrNormalClosing = () => {
    const e = 5;
    const gx = (sampleTerrainHeight(plane.x + e, plane.z, mapId) - sampleTerrainHeight(plane.x - e, plane.z, mapId)) / (2 * e);
    const gz = (sampleTerrainHeight(plane.x, plane.z + e, mapId) - sampleTerrainHeight(plane.x, plane.z - e, mapId)) / (2 * e);
    const nl = Math.hypot(gx, 1, gz);
    const nx = -gx / nl, ny = 1 / nl, nz = -gz / nl;
    return { closing: Math.max(0, -(plane.vx * nx + plane.vy * ny + plane.vz * nz)), slope: Math.atan(Math.hypot(gx, gz)) };
  };
  const terrainY = sampleTerrainHeight(plane.x, plane.z, mapId);
  const groundY = rwSlab ? Math.max(terrainY, rwSlab.y + RUNWAY_TOP) : terrainY;       // the wheels roll on the DRAWN slab
  const wingGearLost = gearMountedOnWing(def.id) && ((parts.wingL ?? 100) <= 0 || (parts.wingR ?? 100) <= 0);
  const gearOut = Boolean(plane.gearDown) && !plane.gearBroken && !wingGearLost;
  const wheelH = gearWheelH(def.id);
  const curPitch = Math.asin(clamp(nb.fwd.y, -0.95, 0.95));
  // the airframe pivots about its main wheels: nose up -> the origin rides higher (wheels stay on the runway, tail comes down)
  const contactH = gearOut ? gearDepthAt(def.id, clamp(curPitch, -0.3, 1.2)) : Math.max(0.6, wheelH * 0.46);   // gear up / torn off: the belly is what touches
  const bellyY = groundY + contactH;
  const hAbove = plane.y - groundY;

  if (!plane.onGround) {
    plane.liftGrace = Math.max(0, (plane.liftGrace || 0) - dt);
    if (hAbove <= contactH && plane.liftGrace > 0 && plane.vy > 0.3 && plane.vy >= -0.2) {
      // just rotated off the runway and still climbing: as the nose comes up the wheels' contact height grows (the airframe pivots about the main gear),
      // which used to re-"touch" the runway every frame, reset the take-off timer and push the plane back down (the hop-and-fight at lift-off).
      // While climbing right after lift-off the plane simply rides up along that pivot instead.
      plane.y = groundY + contactH + 0.02;
      return {};
    }
    if (hAbove <= contactH) {
      const sinkRate = Math.max(0, -plane.vy);
      const upright = nb.up.y;
      const nosePitch = nb.fwd.y;
      plane.onGround = true;                  // the vertical speed is KEPT: the struts absorb it below
      plane.touchT = 0;
      plane.hardNoted = false;
      if (plane.liftGrace <= 0 || plane.vy < -1.2) {
        const tn = rw ? { closing: sinkRate, slope: 0 } : terrNormalClosing();
        return { touchedDown: true, bellyY, rw, sinkRate, upright, nosePitch, finalSpd, wheelH, contactH, closing: Math.max(sinkRate, tn.closing), slope: tn.slope };
      }
    } else {
      // just off the runway (or flaring to land): the tail scrapes the ground instead of sinking into it - no damage, the nose is held down
      if (hAbove < 16 && nb.up.y > 0.4 && curPitch > 0.02) {
        const lim = tailPitchLimit(def.id, () => hAbove, 0);
        if (curPitch > lim) {
          plane.q = quatNormalize(quatMultiply(plane.q, quatFromAxisAngle(1, 0, 0, curPitch - lim)));
          // closing speed of the tail on the surface: the sink rate plus the nose-up rotation acting on the tail's lever arm (server turns it into damage)
          const tailHit = Math.max(0, -plane.vy) + Math.max(0, plane.angVel.p) * tailArm(def.id);
          if (plane.angVel.p > 0) plane.angVel.p = 0;
          return { tailScrape: true, tailHit };
        }
      }
      return {};
    }
  }

  // ---- rolling on the ground / settling on the struts
  plane.touchT = (plane.touchT || 0) + dt;
  const stiff = gearOut ? 72 : 650, damp = gearOut ? 13.5 : 85;
  const smax = gearOut ? Math.max(0.34, 0.26 * wheelH + 0.1) : 0.34;
  let comp = contactH - hAbove;                // compression (m); > 0 = the wheels are loaded
  let hardImpact = 0;
  if (comp > 0) {
    plane.vy += Math.max(0, stiff * comp - damp * plane.vy) * dt;
    if (comp > smax) {                         // bottomed out
      hardImpact = Math.max(0, -plane.vy);
      plane.y = groundY + contactH - smax;
      if (plane.vy < 0) plane.vy *= gearOut ? -0.12 : 0;      // a belly / skid does not spring back
      comp = smax;
    }
    // belly landing (gear up / broken): the fuselage skids and DISSIPATES the impact - it never throws the aircraft back into the air
    // (the stiff belly spring + the lift-off rule below used to make it hop, each hop landing harder, until it blew up)
    if (!gearOut && plane.vy > BELLY_MAX_REBOUND) plane.vy = BELLY_MAX_REBOUND;
  }
  const loaded = comp > -0.04;                 // wheels (still) touching: only then do friction / steering / attitude hold apply

  if (!loaded && hAbove > contactH + 0.35 && plane.vy > (gearOut ? 0.1 : 0.9 * BELLY_MAX_REBOUND) && (gearOut || fwdSpeed > effTakeoffSpeed * 0.95)) {      // bounced / rotated clear of the surface
    plane.onGround = false;
    plane.landStatus = "air";
    plane.liftGrace = 0.9;
    return { liftedOff: true };
  }

  const flatHeading = Math.atan2(nb.fwd.x, nb.fwd.z);
  const restPitch = gearOut ? (def.groundPitch || 0) : 0.0;
  const tailLiftFrac = clamp((fwdSpeed - effTakeoffSpeed * 0.32) / Math.max(8, effTakeoffSpeed * 0.45), 0, 1);
  const minGroundPitch = restPitch * (1 - tailLiftFrac);
  // tail clearance: the nose cannot come up past the angle where the rear fuselage touches the runway (it scrapes there, harmlessly)
  const tailLim = Math.max(restPitch, tailPitchLimit(def.id, gearOut ? ((t) => gearDepthAt(def.id, t) - comp) : (() => hAbove), 0));
  const maxGroundPitch = Math.min(Math.max(restPitch + 0.06, 0.28), tailLim);

  let pitchNow = Math.asin(clamp(nb.fwd.y, -0.95, 0.95));
  let rollNow = Math.atan2(-nb.left.y, nb.up.y);
  const desiredGroundPitch = tailLiftFrac < 0.25
    ? restPitch
    : clamp(pitchNow, minGroundPitch - 0.02, maxGroundPitch);
  // the nose settles at a gentle rate (heavier airframes slower), main wheels first - not instantly
  let settleRate = clamp(0.62 - def.mass / 60000, 0.28, 0.6);
  let groundPitchGoal = desiredGroundPitch;
  if (plane.noseOver) {                        // tipped onto the nose: tail up, prop in the dirt, then it slowly drops back
    plane.noseOverT = (plane.noseOverT || 0) + dt;
    groundPitchGoal = -0.36;
    settleRate = plane.noseOverT < 1.1 ? 1.1 : 0.55;
    if (plane.noseOverT > 2.6 && Math.hypot(plane.vx, plane.vz) < 1.6) { plane.noseOver = 0; plane.noseOverT = 0; }
  }
  pitchNow += clamp(groundPitchGoal - pitchNow, -settleRate * dt, settleRate * dt);
  let tailScrape = false, tailHit = 0;
  if (pitchNow > tailLim) {
    tailScrape = pitchNow > tailLim + 0.004 && fwdSpeed > 3;
    if (tailScrape) tailHit = Math.max(0, plane.angVel.p) * tailArm(def.id) + Math.max(0, -plane.vy);
    pitchNow = tailLim;
    if (plane.angVel.p > 0) plane.angVel.p = 0;
  }
  // safety net: a bounce / hard settle can still push the tail under the surface: the tail skid then carries it (no damage, no extra sink)
  {
    const needY = groundY - tailLowAt(def.id, pitchNow) + TAIL_MARGIN * 0.5;
    if (Number.isFinite(needY) && plane.y < needY && needY - plane.y < 2.5) {
      plane.y = needY;
      if (plane.vy < 0) { tailHit = Math.max(tailHit, -plane.vy); plane.vy = 0; }
      tailScrape = tailScrape || fwdSpeed > 6;
    }
  }
  // wings come level as the struts take the load, limited to a believable roll rate
  rollNow *= Math.exp(-3.2 * dt);
  plane.q = quatNormalize(quatMultiply(quatMultiply(quatFromHeading(flatHeading), quatFromAxisAngle(1, 0, 0, -pitchNow)), quatFromAxisAngle(0, 0, 1, -rollNow)));

  const horizSpd = Math.hypot(plane.vx, plane.vz);
  // wheel brakes: only while the throttle-down key is held with the throttle at idle (AI aircraft without that input keep the old idle braking)
  const wantBrake = inp.brake === undefined ? plane.throttle < 0.14 : (Boolean(inp.brake) && !(inp.throttle > 0.03));
  plane.wbk = clamp((plane.wbk || 0) + (wantBrake ? 2.6 : -4.0) * dt, 0, 1);
  const braking = wantBrake;
  let noseOverStart = false;
  if (loaded) {
    const rollRes = rw ? 0.45 : 1.8;
    // wheel brakes: a realistic ~0.35-0.4 g at best (was 0.65-0.87 g = the plane stopped almost on the spot). They bite less at high speed (the wing still
    // carries part of the weight) and big, heavy airframes have less brake energy. The rest of the stop comes from drag, rolling resistance and time.
    const brakeSpdFade = 1 - 0.35 * smoothstep(0.6, 1.6, horizSpd / Math.max(20, effTakeoffSpeed));
    const brakeMassK = clamp(1.12 - def.mass / 90000, 0.72, 1.0);
    const brakeDec = (isJet ? GROUND_BRAKE_JET : GROUND_BRAKE_PROP) * brakeSpdFade * brakeMassK;
    let decel = !gearOut
      ? BELLY_SLIDE_DECEL
      : rollRes + plane.wbk * (brakeDec - rollRes) + (plane.brk || 0) * horizSpd * horizSpd * 0.00022;
    if (plane.noseOver) decel = Math.max(decel, 9.5);
    // hard braking at speed can tip a tail-wheel aircraft onto its nose (server decides; the client just follows the flag)
    if (gearOut && !plane.noseOver && inp.brake !== undefined) {      // human pilots only (AI keeps its old idle braking and never tips)
      if (plane.wbk > 0.3 && horizSpd > 9) {
        plane.tipStress = (plane.tipStress || 0) + dt * noseOverRisk(def) * plane.wbk * (horizSpd / Math.max(20, def.takeoffSpeed)) * BRAKE_TIP_SCALE;   // weaker brakes take longer: scaled so the nose-over chance per stop stays what players know
        if (!clientPredict && plane.tipStress > (plane.tipLuck || 1)) {
          plane.noseOver = 1; plane.noseOverT = 0; plane.tipStress = 0;
          if (!isJet) plane.propBroken = true;
          noseOverStart = true;
        }
      } else plane.tipStress = Math.max(0, (plane.tipStress || 0) - 0.5 * dt);
    }
    if (horizSpd > 0.05) {
      const newSpd = Math.max(0, horizSpd - decel * dt);
      const ratio = newSpd / horizSpd;
      plane.vx *= ratio;
      plane.vz *= ratio;
    } else if (braking || engineDead || plane.throttle < 0.14) {
      plane.vx = 0;
      plane.vz = 0;
    }
  }

  const postHoriz = Math.hypot(plane.vx, plane.vz);
  if (loaded && postHoriz > 0.5 && gearOut) {
    // tyres pull the velocity into the rolling direction (cross-slip scrubs speed, so a crabbed touchdown is felt)
    const hx = Math.sin(flatHeading);
    const hz = Math.cos(flatHeading);
    const steerBlend = Math.min(1, 3.2 * dt);
    const cross = Math.abs(plane.vx * hz - plane.vz * hx) / postHoriz;
    const scrub = 1 - Math.min(0.5, cross * 1.2) * dt;
    plane.vx = (plane.vx + (hx * postHoriz - plane.vx) * steerBlend) * scrub;
    plane.vz = (plane.vz + (hz * postHoriz - plane.vz) * steerBlend) * scrub;
  }

  let liftedOff = false;
  if (gearOut && !engineDead && !plane.noseOver && plane.touchT > 1.2 && postHoriz >= effTakeoffSpeed * 0.96 && (pitchCmd > 0.06 || postHoriz >= effTakeoffSpeed * 1.10)) {
    plane.onGround = false;                    // rotation: the wheels leave the runway under real lift - no teleport
    plane.landStatus = "air";
    plane.liftGrace = 0.9;
    plane.vy = Math.max(plane.vy, isJet ? 2.0 : 1.5);
    liftedOff = true;
  }

  const rollTn = (!rw && postHoriz > 25) ? terrNormalClosing() : null;      // rolling (belly or wheels) into a mountain side
  return { onGroundRoll: true, rw, postHoriz, liftedOff, bellyY, hardImpact, comp, noseOverStart, tailScrape, tailHit, closing: rollTn ? rollTn.closing : 0, slope: rollTn ? rollTn.slope : 0 };
}
// ==================== REAL-WORLD NATION-SPECIFIC MISSILES (STRENGTHS & WEAKNESSES) ====================
Object.assign(MISSILE_TYPES, {
  // --- USA / NATO IR MISSILES ---
  aim9b: {
    id: "aim9b", name: "AIM-9B Sidewinder", nation: "usa", guidance: "ir", allAspect: false,
    price: 0, maxRange: 2200, lockConeCos: 0.962, lockTimeSec: 1.75,
    burnSec: 1.8, speed: 627, turnRate: 0.95, gimbalCos: 0.65, lifeSec: 7.5,
    damage: 245, blastRadius: 14, flareResist: 0.06, heatSensitivity: 1.15,
    pros: "Light, cheap • Kills a target that flies straight ahead from behind",
    cons: "Rear-aspect only • ~18 g & lazy low-gain guidance: a hard break ~1-2 s out defeats it • Seeker loves the sun and any flare"
  },
  aim9j: {
    id: "aim9j", name: "AIM-9J Sidewinder", nation: "usa", guidance: "ir", allAspect: false,
    price: 2400, maxRange: 2800, lockConeCos: 0.942, lockTimeSec: 1.25,
    burnSec: 2.3, speed: 656, turnRate: 1.48, gimbalCos: 0.56, lifeSec: 8.5,
    damage: 285, blastRadius: 15, flareResist: 0.18, heatSensitivity: 0.95,
    pros: "Proportional nav: leads crossing targets • Faster motor than the 9B • Better seeker tracking",
    cons: "Still rear-aspect • Break at the right moment or flare + throttle cut • Sun can still steal it"
  },
  aim9l: {
    id: "aim9l", name: "AIM-9L All-Aspect", nation: "usa", guidance: "ir", allAspect: true,
    price: 4800, maxRange: 3400, lockConeCos: 0.922, lockTimeSec: 1.00,
    burnSec: 2.8, speed: 712, turnRate: 1.82, gimbalCos: 0.50, lifeSec: 9.5,
    damage: 320, blastRadius: 16, flareResist: 0.28, heatSensitivity: 0.78,
    pros: "All-aspect (head-on lock) • Snappy PN guidance & 32 g airframe • Seeker barely cares about the sun",
    cons: "Pre-flaring before the merge spoofs it • Short-ish motor: long shots lose their bite"
  },
  aim9x: {
    id: "aim9x", name: "AIM-9X Block II", nation: "usa", guidance: "ir", allAspect: true,
    price: 8500, maxRange: 3800, lockConeCos: 0.895, lockTimeSec: 0.75,
    burnSec: 3.2, speed: 741, turnRate: 2.35, gimbalCos: 0.40, lifeSec: 10.5,
    damage: 345, blastRadius: 16, flareResist: 0.44, heatSensitivity: 0.65,
    pros: "Imaging seeker: ignores the sun & often rejects flares • Augmented PN, 50 g, huge off-boresight",
    cons: "Short motor — best inside ~3 km • Flares + throttle cut + a last-second break together still work"
  },

  // --- USA / NATO RADAR MISSILES ---
  aim7e: {
    id: "aim7e", name: "AIM-7E-2 Sparrow", nation: "usa", guidance: "radar", illum: "semi", allAspect: true,
    price: 0, maxRange: 4800, lockConeCos: 0.905, lockTimeSec: 1.50,
    burnSec: 2.8, speed: 884, turnRate: 1.32, gimbalCos: 0.58, lifeSec: 12.0,
    damage: 345, blastRadius: 17, chaffResist: 0.24, multipathSens: 1.15, cloudSens: 1.0,
    pros: "All-weather medium range • Head-on capable",
    cons: "Semi-active: keep your nose on the target until impact • Laggy 1960s seeker: chaff, notch & low targets defeat it"
  },
  aim7m: {
    id: "aim7m", name: "AIM-7M Monopulse", nation: "usa", guidance: "radar", illum: "semi", allAspect: true,
    price: 4200, maxRange: 5600, lockConeCos: 0.890, lockTimeSec: 1.25,
    burnSec: 3.4, speed: 940, turnRate: 1.62, gimbalCos: 0.52, lifeSec: 13.0,
    damage: 365, blastRadius: 18, chaffResist: 0.36, multipathSens: 0.92, cloudSens: 0.82,
    pros: "Monopulse seeker: better look-down & chaff rejection • Short loft for range • Re-acquires after brief losses",
    cons: "Still semi-active: your radar must stay on the target • Beaming + chaff, or hugging the deck, beats it"
  },
  aim54a: {
    id: "aim54a", name: "AIM-54A Phoenix", nation: "usa", guidance: "radar", illum: "term", allAspect: true,
    price: 6800, maxRange: 8800, lockConeCos: 0.885, lockTimeSec: 1.75,
    burnSec: 5.8, speed: 998, turnRate: 1.15, gimbalCos: 0.60, lifeSec: 17.5,
    damage: 430, blastRadius: 21, chaffResist: 0.32, multipathSens: 1.20, cloudSens: 0.85,
    pros: "Huge 8.8 km reach & warhead, Mach 3.5 • Lofts high, goes active at ~2.2 km: you can turn away late",
    cons: "Mid-course needs your radar on the target • Heavy 17 g airframe — a close-range break out-turns it"
  },
  aim120c: {
    id: "aim120c", name: "AIM-120C AMRAAM", nation: "usa", guidance: "radar", illum: "active", allAspect: true,
    price: 9200, maxRange: 7000, lockConeCos: 0.865, lockTimeSec: 0.92,
    burnSec: 4.1, speed: 912, turnRate: 2.02, gimbalCos: 0.46, lifeSec: 14.5,
    damage: 385, blastRadius: 18, chaffResist: 0.46, multipathSens: 0.85, cloudSens: 0.68,
    pros: "Fire-and-forget after pitbull (~2.7 km) • Silent on datalink • Strong ECCM, re-acquires after notches",
    cons: "Keep the target within ~60° until pitbull or it flies blind • Notch it at pitbull, or beam low with chaff"
  },

  // --- USSR / RUSSIA MISSILES ---
  r3s: {
    id: "r3s", name: "R-3S Atoll", nation: "ussr", guidance: "ir", allAspect: false,
    price: 0, maxRange: 2100, lockConeCos: 0.962, lockTimeSec: 1.75,
    burnSec: 1.8, speed: 627, turnRate: 0.95, gimbalCos: 0.65, lifeSec: 7.5,
    damage: 245, blastRadius: 14, flareResist: 0.06, heatSensitivity: 1.15,
    pros: "Standard early Soviet heat-seeker • Kills a target that flies straight ahead",
    cons: "Rear-aspect only • ~18 g & lazy guidance: break hard ~1-2 s out • Seeker easily pulled by the sun or one flare"
  },
  r60: {
    id: "r60", name: "R-60 Aphid", nation: "ussr", guidance: "ir", allAspect: false,
    price: 2200, maxRange: 2400, lockConeCos: 0.935, lockTimeSec: 1.10,
    burnSec: 1.6, speed: 656, turnRate: 1.85, gimbalCos: 0.50, lifeSec: 7.5,
    damage: 260, blastRadius: 13, flareResist: 0.12, heatSensitivity: 1.05,
    pros: "Tiny & very agile (28 g) • Fast lock • Proportional nav",
    cons: "Very short 1.6 s burn & small warhead • Rear-aspect • Sensitive to flares and the sun"
  },
  r60m: {
    id: "r60m", name: "R-60M All-Aspect", nation: "ussr", guidance: "ir", allAspect: true,
    price: 4400, maxRange: 2700, lockConeCos: 0.920, lockTimeSec: 0.95,
    burnSec: 1.8, speed: 656, turnRate: 1.95, gimbalCos: 0.48, lifeSec: 8.0,
    damage: 270, blastRadius: 14, flareResist: 0.16, heatSensitivity: 0.95,
    pros: "All-aspect head-on lock • Agile 28 g dogfighter",
    cons: "Short range & short burn • Falls for flares easily • Can still be pulled by the sun"
  },
  r73: {
    id: "r73", name: "R-73 Archer", nation: "ussr", guidance: "ir", allAspect: true,
    price: 8200, maxRange: 3500, lockConeCos: 0.890, lockTimeSec: 0.75,
    burnSec: 2.9, speed: 712, turnRate: 2.45, gimbalCos: 0.38, lifeSec: 9.8,
    damage: 340, blastRadius: 16, flareResist: 0.38, heatSensitivity: 0.70,
    pros: "Thrust-vector agility (40 g) & wide helmet gimbal • Augmented PN leads hard turns • All-aspect",
    cons: "Burns out fast: weak past ~2.8 km • A stream of flares + break can still spoof it"
  },
  r24r: {
    id: "r24r", name: "R-24R Apex SARH", nation: "ussr", guidance: "radar", illum: "semi", allAspect: true,
    price: 3800, maxRange: 5000, lockConeCos: 0.898, lockTimeSec: 1.40,
    burnSec: 3.2, speed: 884, turnRate: 1.48, gimbalCos: 0.55, lifeSec: 12.5,
    damage: 365, blastRadius: 18, chaffResist: 0.28, multipathSens: 1.05, cloudSens: 0.95,
    pros: "High top speed & heavy warhead • Head-on capable",
    cons: "Semi-active: you must illuminate the target all the way • Laggy seeker: notch, chaff, clouds & clutter"
  },
  r27er: {
    id: "r27er", name: "R-27ER Alamo-C", nation: "ussr", guidance: "radar", illum: "semi", allAspect: true,
    price: 6600, maxRange: 7000, lockConeCos: 0.885, lockTimeSec: 1.25,
    burnSec: 4.8, speed: 1026, turnRate: 1.65, gimbalCos: 0.52, lifeSec: 15.0,
    damage: 405, blastRadius: 19, chaffResist: 0.36, multipathSens: 0.98, cloudSens: 0.85,
    pros: "Blistering Mach 3.3 & long 4.8 s burn • Lofts on long shots • Monopulse-class seeker",
    cons: "Semi-active: radar must stay on the target • Big 24 g airframe struggles vs a last-second break"
  },
  r77: {
    id: "r77", name: "R-77-1 Adder", nation: "ussr", guidance: "radar", illum: "active", allAspect: true,
    price: 9000, maxRange: 6800, lockConeCos: 0.865, lockTimeSec: 0.92,
    burnSec: 3.9, speed: 912, turnRate: 2.12, gimbalCos: 0.45, lifeSec: 14.0,
    damage: 385, blastRadius: 18, chaffResist: 0.44, multipathSens: 0.86, cloudSens: 0.70,
    pros: "Fire-and-forget after pitbull • Grid fins: agile at high angle of attack • Silent on datalink",
    cons: "Grid-fin drag bleeds speed after burnout • Needs datalink until pitbull • Beaming at pitbull hides you"
  },

  // --- BRITAIN / EUROPE / JAPAN / CHINA SPECIALIZED MISSILES ---
  sraam: {
    id: "sraam", name: "SRAAM Thrust-Vector", nation: "britain", guidance: "ir", allAspect: false,
    price: 3400, maxRange: 2000, lockConeCos: 0.925, lockTimeSec: 0.95,
    burnSec: 1.5, speed: 627, turnRate: 2.30, gimbalCos: 0.45, lifeSec: 6.5,
    damage: 290, blastRadius: 15, flareResist: 0.16, heatSensitivity: 0.95,
    pros: "Thrust vectoring: unmatched turn inside ~1.8 km • Quick-reacting seeker",
    cons: "Very short range & 1.5 s burn • Rear-aspect • Flares and the sun still fool it"
  },
  skyflash: {
    id: "skyflash", name: "Skyflash Dogfight", nation: "britain", guidance: "radar", illum: "semi", allAspect: true,
    price: 4200, maxRange: 5500, lockConeCos: 0.892, lockTimeSec: 1.25,
    burnSec: 3.3, speed: 940, turnRate: 1.65, gimbalCos: 0.52, lifeSec: 12.8,
    damage: 365, blastRadius: 18, chaffResist: 0.36, multipathSens: 0.88, cloudSens: 0.80,
    pros: "Inverse-monopulse seeker: much better look-down than AIM-7E • Re-acquires after brief losses",
    cons: "Semi-active: keep the target in your radar cone • Beam + chaff still defeats it"
  },
  irist: {
    id: "irist", name: "IRIS-T / ASRAAM", nation: "germany", guidance: "ir", allAspect: true,
    price: 8600, maxRange: 3800, lockConeCos: 0.890, lockTimeSec: 0.74,
    burnSec: 3.1, speed: 741, turnRate: 2.42, gimbalCos: 0.39, lifeSec: 10.2,
    damage: 345, blastRadius: 16, flareResist: 0.45, heatSensitivity: 0.64,
    pros: "Imaging IR: sun-proof, rejects most flares • Thrust-vector 50 g dogfighter • Augmented PN",
    cons: "Short-to-medium range • Must close in vs BVR jets • Flares + throttle cut + break still a chance"
  },
  meteor: {
    id: "meteor", name: "MBDA Meteor Ramjet", nation: "britain", guidance: "radar", illum: "active", allAspect: true,
    price: 9800, maxRange: 9000, lockConeCos: 0.865, lockTimeSec: 0.95,
    burnSec: 7.2, speed: 940, turnRate: 2.00, gimbalCos: 0.46, lifeSec: 16.5,
    damage: 400, blastRadius: 19, chaffResist: 0.48, multipathSens: 0.84, cloudSens: 0.66,
    pros: "Ramjet thrust for 7.2 s — still fast at the end of a 9 km shot • Fire-and-forget, best ECCM • Silent on datalink",
    cons: "Expensive • Still needs datalink until pitbull • Terrain masking & notch-at-pitbull break it"
  },
  aam3: {
    id: "aam3", name: "Type 90 AAM-3", nation: "japan", guidance: "ir", allAspect: true,
    price: 6200, maxRange: 3500, lockConeCos: 0.905, lockTimeSec: 0.85,
    burnSec: 2.9, speed: 712, turnRate: 2.18, gimbalCos: 0.44, lifeSec: 9.8,
    damage: 335, blastRadius: 16, flareResist: 0.38, heatSensitivity: 0.70,
    pros: "Canard-agile all-aspect IR (38 g) • Strong flare rejection • Augmented PN",
    cons: "Medium range • Outranged by active radar missiles • Flare stream + break can still work"
  },
  aam4: {
    id: "aam4", name: "Type 99 AAM-4B", nation: "japan", guidance: "radar", illum: "active", allAspect: true,
    price: 9200, maxRange: 7200, lockConeCos: 0.865, lockTimeSec: 0.92,
    burnSec: 4.2, speed: 912, turnRate: 2.04, gimbalCos: 0.46, lifeSec: 14.5,
    damage: 390, blastRadius: 18, chaffResist: 0.46, multipathSens: 0.84, cloudSens: 0.66,
    pros: "AESA seeker: early pitbull (~3 km), hard to notch or chaff • Fire-and-forget",
    cons: "Needs datalink until pitbull • A sharp break inside ~900 m can still beat it"
  },
  pl5b: {
    id: "pl5b", name: "PL-5B Sidewinder", nation: "china", guidance: "ir", allAspect: false,
    price: 2300, maxRange: 2700, lockConeCos: 0.942, lockTimeSec: 1.25,
    burnSec: 2.2, speed: 656, turnRate: 1.52, gimbalCos: 0.56, lifeSec: 8.5,
    damage: 285, blastRadius: 15, flareResist: 0.18, heatSensitivity: 0.95,
    pros: "Proportional nav, quick lock • Solid Tier VII–VIII dogfight missile",
    cons: "Rear-aspect heat seeker • Flares or a well-timed break beat it • Sun-sensitive"
  },
  pl10: {
    id: "pl10", name: "PL-10 High-AoA IR", nation: "china", guidance: "ir", allAspect: true,
    price: 8500, maxRange: 3800, lockConeCos: 0.892, lockTimeSec: 0.75,
    burnSec: 3.1, speed: 741, turnRate: 2.40, gimbalCos: 0.39, lifeSec: 10.2,
    damage: 345, blastRadius: 16, flareResist: 0.44, heatSensitivity: 0.65,
    pros: "Imaging IR: sun-proof, rejects flares • Thrust-vector 48 g & wide helmet cone",
    cons: "Short burn window — best inside ~3 km • Flares + throttle cut + break still a chance"
  },
  pl15: {
    id: "pl15", name: "PL-15 Dual-Pulse BVR", nation: "china", guidance: "radar", illum: "active", allAspect: true,
    price: 9600, maxRange: 8500, lockConeCos: 0.865, lockTimeSec: 0.94,
    burnSec: 5.5, speed: 998, turnRate: 1.98, gimbalCos: 0.46, lifeSec: 16.0,
    damage: 395, blastRadius: 19, chaffResist: 0.47, multipathSens: 0.85, cloudSens: 0.67,
    pros: "Dual-pulse motor + high loft: longest-reaching Fox-3 • AESA seeker pitbulls at ~3.1 km",
    cons: "Big airframe turns wide at high speed • Datalink needed until pitbull • Low + beaming still beats it"
  },

  // --- missiles of the real payload table (payloadReal.js) ---
  redtop: {
    id: "redtop", name: "Red Top / Firestreak", nation: "britain", guidance: "ir", allAspect: false,
    price: 0, maxRange: 2500, lockConeCos: 0.955, lockTimeSec: 1.5,
    burnSec: 2.0, speed: 656, turnRate: 1.0, gimbalCos: 0.62, lifeSec: 8.0,
    damage: 290, blastRadius: 15, flareResist: 0.10, heatSensitivity: 1.0,
    pros: "Big warhead • Better seeker than Firestreak • Lightning's fuselage-pylon missile",
    cons: "Mostly rear-aspect • Slow, laggy guidance: break hard or flare • Sun can steal the seeker"
  },
  fireflash: {
    id: "fireflash", name: "Fireflash (beam rider)", nation: "britain", guidance: "radar", illum: "semi", allAspect: true,
    price: 0, maxRange: 2800, lockConeCos: 0.95, lockTimeSec: 1.8,
    burnSec: 2.0, speed: 542, turnRate: 0.9, gimbalCos: 0.62, lifeSec: 8.5,
    damage: 300, blastRadius: 15, chaffResist: 0.2, multipathSens: 1.3, cloudSens: 1.0,
    pros: "Britain's first air-to-air missile • Can't be decoyed by flares or chaff",
    cons: "Beam rider: keep your nose exactly on the target • Hopeless vs crossing or turning targets • Short range"
  },
  r40rd: {
    id: "r40rd", name: "R-40RD Acrid", nation: "ussr", guidance: "radar", illum: "semi", allAspect: true,
    price: 0, maxRange: 6000, lockConeCos: 0.95, lockTimeSec: 1.8,
    burnSec: 4.2, speed: 912, turnRate: 0.95, gimbalCos: 0.6, lifeSec: 15.0,
    damage: 450, blastRadius: 21, chaffResist: 0.26, multipathSens: 1.25, cloudSens: 0.95,
    pros: "Huge 450-dmg bomber-killer • Long reach for the MiG-25",
    cons: "Barely turns (10 g) — any fighter out-turns it • Semi-active, laggy seeker hates low targets"
  },
  r33: {
    id: "r33", name: "R-33 Amos", nation: "ussr", guidance: "radar", illum: "term", allAspect: true,
    price: 7200, maxRange: 8500, lockConeCos: 0.95, lockTimeSec: 1.6,
    burnSec: 5.8, speed: 998, turnRate: 1.15, gimbalCos: 0.58, lifeSec: 16.5,
    damage: 430, blastRadius: 20, chaffResist: 0.34, multipathSens: 1.05, cloudSens: 0.84,
    pros: "MiG-31's long-range missile • Lofts and goes active at ~2 km",
    cons: "Very heavy 15 g airframe: weak vs hard-turning fighters • Mid-course needs the launcher's radar"
  },
  pl8: {
    id: "pl8", name: "PL-8 (Python 3)", nation: "china", guidance: "ir", allAspect: true,
    price: 4600, maxRange: 3300, lockConeCos: 0.92, lockTimeSec: 1.0,
    burnSec: 2.8, speed: 712, turnRate: 1.9, gimbalCos: 0.5, lifeSec: 9.5,
    damage: 320, blastRadius: 16, flareResist: 0.30, heatSensitivity: 0.76,
    pros: "All-aspect lock • Snappy PN & 32 g • China's 1990s dogfight standard (Python 3)",
    cons: "Pre-flaring in head-on merges spoofs it • Loses bite on long shots"
  },
  pl11: {
    id: "pl11", name: "PL-11 (Aspide)", nation: "china", guidance: "radar", illum: "semi", allAspect: true,
    price: 4000, maxRange: 5000, lockConeCos: 0.95, lockTimeSec: 1.4,
    burnSec: 3.2, speed: 884, turnRate: 1.5, gimbalCos: 0.55, lifeSec: 12.5,
    damage: 360, blastRadius: 18, chaffResist: 0.3, multipathSens: 1.0, cloudSens: 0.9,
    pros: "Semi-active medium range (Aspide) for the J-8B • Head-on capable",
    cons: "Your radar must stay on the target • Notch, chaff and low flying defeat it"
  },
  pl12: {
    id: "pl12", name: "PL-12 (SD-10)", nation: "china", guidance: "radar", illum: "active", allAspect: true,
    price: 8600, maxRange: 6400, lockConeCos: 0.875, lockTimeSec: 1.0,
    burnSec: 3.8, speed: 884, turnRate: 1.95, gimbalCos: 0.5, lifeSec: 13.5,
    damage: 380, blastRadius: 18, chaffResist: 0.42, multipathSens: 0.95, cloudSens: 0.75,
    pros: "China's first fire-and-forget active missile • Silent on datalink until pitbull",
    cons: "Shorter reach & earlier-gen seeker than PL-15 • Notch at pitbull or beam low with chaff"
  },
  aam5: {
    id: "aam5", name: "Type 04 AAM-5", nation: "japan", guidance: "ir", allAspect: true,
    price: 8600, maxRange: 3900, lockConeCos: 0.89, lockTimeSec: 0.72,
    burnSec: 3.3, speed: 741, turnRate: 2.4, gimbalCos: 0.38, lifeSec: 10.5,
    damage: 345, blastRadius: 16, flareResist: 0.46, heatSensitivity: 0.62,
    pros: "Imaging IR: sun-proof, rejects most flares • Thrust vector 50 g, very high off-boresight",
    cons: "Short burn — best inside ~3 km • Flares + throttle cut + last-second break still a chance"
  }
});

// ==================== MISSILE "BRAINS": HOW EACH SEEKER / AUTOPILOT REALLY BEHAVES (simcade) ====================
// nav      pursuit = points at the target (small fixed lead) -> tail chases, wastes energy vs crossing targets, can't "think ahead"
//          pn      = proportional navigation: kills the line-of-sight rotation -> flies a lead-collision course on its own
//          apn     = augmented PN: also feeds in the target's acceleration -> keeps leading a hard-turning target
//          beam    = beam rider: flies along the launcher's radar beam (the launcher must keep its nose on the target)
// navN      PN gain (higher = reacts harder to the target's movement)
// seekLag   s: how late the seeker/autopilot sees a change (late reaction = a well-timed break makes it overshoot)
// trackRate rad/s (IR): fastest line-of-sight rotation the seeker head can follow; faster = it loses the target (break turn!)
// sunDeg    IR: target within this many degrees of the sun -> the seeker may lock onto the sun instead (0 = imaging seeker, immune)
// reacq     IR imaging / modern radar: can pick the real target up again after being decoyed for a moment
// loft      long-range radar shots climb first (thin air = less drag) and dive on the target
// pitbull   m (active / term): the missile's own radar switches on this close to where it expects the target. Before that it flies
//           on datalink updates from the launcher (or blind on inertial if the launcher stops tracking) and is SILENT on the RWR
// memSec    radar: after losing the echo (notch / clutter) it keeps flying to the predicted point for this long and may re-acquire
// dlCone    cos of the launcher radar cone that still feeds datalink / illumination
// mach      peak speed in game Mach (x 285 m/s, as the aircraft), launched from a ~230 m/s fighter at low altitude: the server sizes booster + sustainer to it
// gMax      structural / fin g limit (old missiles ~12-20 g, modern ~30-50 g): out-turn it at the end and it overshoots
const MB = (nav, navN, seekLag, extra) => Object.assign({ nav, navN, seekLag }, extra);
export const MISSILE_BRAIN = {
  // ---- 1st gen IR: pure-ish pursuit, slow seekers, see the sun ----
  ir_early: MB("pn", 2.3, 0.32, { mach: 2.2, gMax: 28, trackRate: 0.46, sunDeg: 12, guideTxt: "Low-gain PN • slow seeker" }),
  aim9b:    MB("pn", 2.2, 0.34, { mach: 2.2, gMax: 28, trackRate: 0.46, sunDeg: 12, guideTxt: "Low-gain PN • slow seeker" }),
  r3s:      MB("pn", 2.2, 0.34, { mach: 2.2, gMax: 28, trackRate: 0.46, sunDeg: 12, guideTxt: "Low-gain PN • slow seeker" }),
  redtop:   MB("pn", 2.4, 0.32, { mach: 2.3, gMax: 28, trackRate: 0.5, sunDeg: 10, guideTxt: "Low-gain PN • slow seeker" }),
  // ---- 2nd gen IR: proportional navigation, cooled seeker, still sun-sensitive ----
  ir_mid:   MB("pn", 3.0, 0.30, { mach: 2.3, gMax: 24, trackRate: 0.52, sunDeg: 7, guideTxt: "Proportional nav" }),
  aim9j:    MB("pn", 3.0, 0.30, { mach: 2.3, gMax: 24, trackRate: 0.50, sunDeg: 7, guideTxt: "Proportional nav" }),
  pl5b:     MB("pn", 3.0, 0.30, { mach: 2.3, gMax: 24, trackRate: 0.52, sunDeg: 7, guideTxt: "Proportional nav" }),
  r60:      MB("pn", 3.2, 0.28, { mach: 2.3, gMax: 28, trackRate: 0.62, sunDeg: 7, guideTxt: "Proportional nav • agile" }),
  r60m:     MB("pn", 3.2, 0.27, { mach: 2.3, gMax: 28, trackRate: 0.66, sunDeg: 6, guideTxt: "Proportional nav • agile" }),
  sraam:    MB("pn", 3.6, 0.26, { mach: 2.2, gMax: 32, trackRate: 0.80, sunDeg: 7, guideTxt: "Proportional nav • thrust vector" }),
  // ---- 3rd gen all-aspect IR ----
  aim9l:    MB("pn", 3.5, 0.22, { mach: 2.5, gMax: 32, trackRate: 1.0, sunDeg: 4, guideTxt: "Proportional nav • all-aspect" }),
  pl8:      MB("pn", 3.5, 0.22, { mach: 2.5, gMax: 32, trackRate: 1.0, sunDeg: 4, guideTxt: "Proportional nav • all-aspect" }),
  ir_modern:MB("apn", 3.8, 0.2, { mach: 2.5, gMax: 36, trackRate: 0.95, sunDeg: 3, guideTxt: "Augmented PN" }),
  r73:      MB("apn", 4.0, 0.19, { mach: 2.5, gMax: 40, trackRate: 1.05, sunDeg: 3, guideTxt: "Augmented PN • thrust vector" }),
  aam3:     MB("apn", 4.0, 0.2, { mach: 2.5, gMax: 38, trackRate: 0.98, sunDeg: 3, guideTxt: "Augmented PN" }),
  // ---- 4th gen imaging IR: sun-proof, re-acquires after flares ----
  aim9x:    MB("apn", 4.2, 0.14, { mach: 2.6, gMax: 50, trackRate: 1.40, sunDeg: 0, reacq: true, guideTxt: "Augmented PN • imaging IR" }),
  irist:    MB("apn", 4.2, 0.14, { mach: 2.6, gMax: 50, trackRate: 1.40, sunDeg: 0, reacq: true, guideTxt: "Augmented PN • imaging IR" }),
  aam5:     MB("apn", 4.2, 0.14, { mach: 2.6, gMax: 50, trackRate: 1.40, sunDeg: 0, reacq: true, guideTxt: "Augmented PN • imaging IR" }),
  pl10:     MB("apn", 4.2, 0.15, { mach: 2.6, gMax: 48, trackRate: 1.35, sunDeg: 0, reacq: true, guideTxt: "Augmented PN • imaging IR" }),
  // ---- radar: beam rider ----
  fireflash:MB("beam", 0, 0.5, { mach: 1.9, gMax: 18, dlCone: 0.966, guideTxt: "Beam rider" }),
  // ---- radar: early SARH (lagging conical-scan seekers, no memory) ----
  radar_sarh: MB("pn", 3.0, 0.42, { mach: 3.1, gMax: 18, memSec: 0.5, dlCone: 0.78, guideTxt: "SARH • proportional nav" }),
  aim7e:    MB("pn", 3.0, 0.46, { mach: 3.1, gMax: 16, memSec: 0.4, dlCone: 0.78, guideTxt: "SARH • proportional nav" }),
  r24r:     MB("pn", 3.0, 0.42, { mach: 3.1, gMax: 18, memSec: 0.5, dlCone: 0.78, guideTxt: "SARH • proportional nav" }),
  r40rd:    MB("pn", 2.6, 0.5, { mach: 3.2, gMax: 10, memSec: 0.4, dlCone: 0.78, loft: 0.25, guideTxt: "SARH • proportional nav" }),
  pl11:     MB("pn", 3.2, 0.36, { mach: 3.1, gMax: 20, memSec: 0.7, dlCone: 0.78, guideTxt: "SARH • proportional nav" }),
  // ---- radar: monopulse SARH ----
  aim7m:    MB("pn", 3.5, 0.32, { mach: 3.3, gMax: 24, memSec: 0.9, dlCone: 0.78, loft: 0.2, guideTxt: "Monopulse SARH • PN" }),
  skyflash: MB("pn", 3.5, 0.32, { mach: 3.3, gMax: 24, memSec: 0.9, dlCone: 0.78, loft: 0.15, guideTxt: "Monopulse SARH • PN" }),
  r27er:    MB("pn", 3.5, 0.33, { mach: 3.6, gMax: 24, memSec: 0.9, dlCone: 0.78, loft: 0.35, guideTxt: "SARH + inertial • PN" }),
  // ---- radar: long-range, SARH mid-course then active ----
  radar_phoenix: MB("apn", 3.0, 0.34, { mach: 3.5, gMax: 20, memSec: 1.0, dlCone: 0.78, loft: 1.0, pitbull: 2200, guideTxt: "SARH mid-course • active terminal" }),
  aim54a:   MB("apn", 3.0, 0.34, { mach: 3.5, gMax: 20, memSec: 1.0, dlCone: 0.78, loft: 1.0, pitbull: 2200, guideTxt: "SARH mid-course • active terminal" }),
  r33:      MB("apn", 3.0, 0.36, { mach: 3.5, gMax: 18, memSec: 0.9, dlCone: 0.78, loft: 0.9, pitbull: 2000, guideTxt: "SARH mid-course • active terminal" }),
  // ---- radar: fire-and-forget active (datalink until pitbull) ----
  radar_modern: MB("apn", 4.0, 0.22, { mach: 3.2, gMax: 30, memSec: 1.4, dlCone: 0.5, loft: 0.6, pitbull: 2700, guideTxt: "Datalink • active (pitbull)" }),
  aim120c:  MB("apn", 4.0, 0.21, { mach: 3.2, gMax: 30, memSec: 1.5, dlCone: 0.5, loft: 0.6, pitbull: 2700, guideTxt: "Datalink • active (pitbull)" }),
  r77:      MB("apn", 4.0, 0.22, { mach: 3.2, gMax: 30, memSec: 1.3, dlCone: 0.5, loft: 0.5, pitbull: 2600, guideTxt: "Datalink • active (pitbull)" }),
  pl12:     MB("apn", 3.8, 0.24, { mach: 3.1, gMax: 28, memSec: 1.1, dlCone: 0.5, loft: 0.5, pitbull: 2400, guideTxt: "Datalink • active (pitbull)" }),
  aam4:     MB("apn", 4.0, 0.21, { mach: 3.2, gMax: 30, memSec: 1.6, dlCone: 0.5, loft: 0.6, pitbull: 3000, guideTxt: "Datalink • AESA active (pitbull)" }),
  pl15:     MB("apn", 4.0, 0.21, { mach: 3.5, gMax: 30, memSec: 1.5, dlCone: 0.5, loft: 0.8, pitbull: 3100, guideTxt: "Datalink • AESA active (pitbull)" }),
  meteor:   MB("apn", 4.0, 0.2, { mach: 3.3, gMax: 30, memSec: 1.6, dlCone: 0.5, loft: 0.4, pitbull: 3000, guideTxt: "Datalink • ramjet • active (pitbull)" })
};
for (const [mid, b] of Object.entries(MISSILE_BRAIN)) if (MISSILE_TYPES[mid]) MISSILE_TYPES[mid].brain = b;
for (const m of Object.values(MISSILE_TYPES)) {
  if (m.brain) continue;   // safety net for any missile added later without a brain entry
  m.brain = m.guidance === "ir"
    ? MB("pn", 3.0, 0.24, { trackRate: 0.55, sunDeg: 6, guideTxt: "Proportional nav" })
    : (m.illum === "active" ? MB("apn", 4.0, 0.18, { memSec: 1.4, dlCone: 0.5, loft: 0.5, pitbull: 2000, guideTxt: "Datalink • active (pitbull)" })
      : m.illum === "term" ? MB("apn", 3.0, 0.3, { memSec: 1.0, dlCone: 0.78, loft: 1.0, pitbull: 1600, guideTxt: "SARH mid-course • active terminal" })
      : MB("pn", 3.0, 0.35, { memSec: 0.6, dlCone: 0.78, guideTxt: "SARH • proportional nav" }));
}

// ==================== REAL-WORLD NATION-SPECIFIC BOMBS (LIGHT, MEDIUM, HEAVY & SUPERHEAVY) ====================
// Bomb massKg & drag directly affect speed, climb & turn rate until dropped!
export const BOMB_TYPES = {
  // --- USA ---
  us_100lb:  { id: "us_100lb",  name: "AN-M30 (100 lb)",  nation: "usa",     tierClass: "Light",      price: 0,    massKg: 50,   drag: 0.000010, damage: 95,  radius: 26, pros: "Very light • High drop count, minimal drag", cons: "Small blast — needs multiple direct hits" },
  us_500lb:  { id: "us_500lb",  name: "AN-M64 (500 lb)",  nation: "usa",     tierClass: "Medium",     price: 1200, massKg: 230,  drag: 0.000024, damage: 235, radius: 36, pros: "Balanced WWII workhorse • Good base damage", cons: "Noticeable wing weight until dropped" },
  us_1000lb: { id: "us_1000lb", name: "AN-M65 (1000 lb)", nation: "usa",     tierClass: "Heavy",      price: 2800, massKg: 460,  drag: 0.000042, damage: 390, radius: 46, pros: "2 direct hits destroy a base", cons: "Heavy load reduces climb & turn speed" },
  us_2000lb: { id: "us_2000lb", name: "AN-M66 (2000 lb)", nation: "usa",     tierClass: "Superheavy", price: 4800, massKg: 910,  drag: 0.000068, damage: 660, radius: 58, pros: "Single direct hit obliterates a base!", cons: "Very heavy — fly sluggish until released" },
  us_mk82:   { id: "us_mk82",   name: "Mk.82 (500 lb LDGP)", nation: "usa",  tierClass: "Jet Med",    price: 2200, massKg: 230,  drag: 0.000014, damage: 255, radius: 38, pros: "Low-drag jet body • Carry many for carpet runs", cons: "Takes 3 hits per base" },
  us_mk83:   { id: "us_mk83",   name: "Mk.83 (1000 lb)",  nation: "usa",     tierClass: "Jet Heavy",  price: 4200, massKg: 455,  drag: 0.000024, damage: 425, radius: 48, pros: "Streamlined heavy jet bomb • 2 hits kill base", cons: "Moderate weight slows supersonic dash" },
  us_mk84:   { id: "us_mk84",   name: "Mk.84 / GBU-10 (2000 lb)", nation: "usa", tierClass: "Jet Super", price: 6800, massKg: 910, drag: 0.000040, damage: 690, radius: 60, pros: "1-hit base killer • Huge shockwave", cons: "Heavy jet payload until released" },

  // --- GERMANY ---
  de_sc50:   { id: "de_sc50",   name: "SC50 (50 kg)",     nation: "germany", tierClass: "Light",      price: 0,    massKg: 50,   drag: 0.000010, damage: 92,  radius: 25, pros: "Light & agile dive-bombing load", cons: "Low explosive filler per bomb" },
  de_sc250:  { id: "de_sc250",  name: "SC250 (250 kg)",   nation: "germany", tierClass: "Medium",     price: 1200, massKg: 250,  drag: 0.000025, damage: 245, radius: 36, pros: "Standard Luftwaffe medium bomb", cons: "Moderate speed penalty when full" },
  de_sc500:  { id: "de_sc500",  name: "SC500 (500 kg)",   nation: "germany", tierClass: "Heavy",      price: 2800, massKg: 500,  drag: 0.000044, damage: 410, radius: 47, pros: "Strong blast — 2 hits flatten a base", cons: "Heavy under-fuselage drag" },
  de_sc1000: { id: "de_sc1000", name: "SC1000 Hermann (1000 kg)", nation: "germany", tierClass: "Superheavy", price: 5000, massKg: 1000, drag: 0.000072, damage: 685, radius: 60, pros: "Massive 1-ton blast destroys a base in 1 hit!", cons: "Severe weight penalty until dropped" },
  de_mk82:   { id: "de_mk82",   name: "Mk.82 NATO (250 kg)", nation: "germany", tierClass: "Jet Med", price: 2400, massKg: 240,  drag: 0.000014, damage: 260, radius: 38, pros: "Low-drag supersonic strike bomb", cons: "Needs 3 hits per base" },
  de_mk84:   { id: "de_mk84",   name: "Mk.84 / GBU-24 (900 kg)", nation: "germany", tierClass: "Jet Super", price: 6800, massKg: 910, drag: 0.000040, damage: 690, radius: 60, pros: "1-hit base destroyer for Tornado/Alpha Jet", cons: "Heavy load reduces climb rate" },

  // --- USSR ---
  ru_fab100: { id: "ru_fab100", name: "FAB-100 (100 kg)", nation: "ussr",    tierClass: "Light",      price: 0,    massKg: 100,  drag: 0.000014, damage: 135, radius: 29, pros: "Light & flexible multi-drop load", cons: "Requires 5 hits to finish a base" },
  ru_fab250: { id: "ru_fab250", name: "FAB-250 (250 kg)", nation: "ussr",    tierClass: "Medium",     price: 1200, massKg: 250,  drag: 0.000024, damage: 245, radius: 36, pros: "Reliable Soviet medium bomb", cons: "Adds drag on early frames" },
  ru_fab500: { id: "ru_fab500", name: "FAB-500 (500 kg)", nation: "ussr",    tierClass: "Heavy",      price: 2900, massKg: 500,  drag: 0.000040, damage: 415, radius: 48, pros: "High explosive yield • 2 hits destroy a base", cons: "Heavy load slows turns until released" },
  ru_fab1500:{ id: "ru_fab1500",name: "FAB-1500 (1500 kg)",nation: "ussr",   tierClass: "Superheavy", price: 5400, massKg: 1350, drag: 0.000078, damage: 760, radius: 66, pros: "Colossal blast radius — 1-hit base eraser!", cons: "Extremely heavy • Few drops" },
  ru_fab500m:{ id: "ru_fab500m",name: "FAB-500M-62 (Low-Drag)", nation: "ussr", tierClass: "Jet Heavy", price: 4200, massKg: 500, drag: 0.000024, damage: 435, radius: 49, pros: "Supersonic low-drag casing • 2 hits per base", cons: "Moderate weight until released" },
  ru_kab1500:{ id: "ru_kab1500",name: "KAB-1500L (1500 kg)", nation: "ussr", tierClass: "Jet Super",  price: 7200, massKg: 1350, drag: 0.000048, damage: 790, radius: 68, pros: "Devastating 1-hit modern bunker buster", cons: "Very heavy — drops maneuverability while loaded" },

  // --- BRITAIN ---
  uk_250lb:  { id: "uk_250lb",  name: "250 lb GP Mk.IV",  nation: "britain", tierClass: "Light",      price: 0,    massKg: 115,  drag: 0.000015, damage: 145, radius: 30, pros: "Light RAF general-purpose bomb", cons: "Needs 5 hits per base" },
  uk_500lb:  { id: "uk_500lb",  name: "500 lb MC Mk.II",  nation: "britain", tierClass: "Medium",     price: 1200, massKg: 230,  drag: 0.000024, damage: 240, radius: 36, pros: "High-capacity RAF medium bomb", cons: "Moderate wing drag" },
  uk_1000lb: { id: "uk_1000lb", name: "1000 lb MC Mk.I",  nation: "britain", tierClass: "Heavy",      price: 2900, massKg: 460,  drag: 0.000040, damage: 405, radius: 47, pros: "Classic RAF base-buster • 2 hits per base", cons: "Heavy load reduces climb rate" },
  uk_4000lb: { id: "uk_4000lb", name: "4000 lb HC Cookie",nation: "britain", tierClass: "Superheavy", price: 5600, massKg: 1650, drag: 0.000084, damage: 850, radius: 72, pros: "Legendary Lancaster blockbuster — 1-hit base wipe!", cons: "Massive weight • Very sluggish until dropped" },
  uk_paveway:{ id: "uk_paveway",name: "Paveway IV (1000 lb)", nation: "britain", tierClass: "Jet Heavy", price: 4800, massKg: 460, drag: 0.000022, damage: 445, radius: 50, pros: "Low-drag modern RAF strike bomb", cons: "Needs 2 hits per base" },

  // --- JAPAN ---
  jp_60kg:   { id: "jp_60kg",   name: "Type 97 (60 kg)",  nation: "japan",   tierClass: "Light",      price: 0,    massKg: 60,   drag: 0.000011, damage: 100, radius: 26, pros: "Ultra-light • Preserves Japanese agility", cons: "Small warhead per drop" },
  jp_250kg:  { id: "jp_250kg",  name: "Type 98 (250 kg)", nation: "japan",   tierClass: "Medium",     price: 1200, massKg: 250,  drag: 0.000025, damage: 245, radius: 36, pros: "Iconic Val/Betty medium bomb", cons: "Slows light Japanese airframes" },
  jp_500kg:  { id: "jp_500kg",  name: "Type 92 (500 kg)", nation: "japan",   tierClass: "Heavy",      price: 2800, massKg: 500,  drag: 0.000042, damage: 410, radius: 47, pros: "Strong armor-piercing & base blast", cons: "Heavy penalty until released" },
  jp_800kg:  { id: "jp_800kg",  name: "Type 99 No.80 (800 kg)", nation: "japan", tierClass: "Superheavy", price: 4800, massKg: 800, drag: 0.000064, damage: 660, radius: 58, pros: "Single direct hit kills a base!", cons: "Heavy load reduces turn rate" },
  jp_gcs1:   { id: "jp_gcs1",   name: "JM117 / GCS-1 (750 lb)", nation: "japan", tierClass: "Jet Heavy", price: 4400, massKg: 360, drag: 0.000020, damage: 370, radius: 45, pros: "JASDF low-drag strike ordnance", cons: "2 hits per base" },

  // --- CHINA ---
  cn_100kg:  { id: "cn_100kg",  name: "Type 100 (100 kg)",nation: "china",   tierClass: "Light",      price: 0,    massKg: 100,  drag: 0.000014, damage: 135, radius: 29, pros: "Light bomb load with many drops", cons: "Low damage per individual bomb" },
  cn_250kg:  { id: "cn_250kg",  name: "Type 250-3 (250 kg)", nation: "china", tierClass: "Medium",    price: 1200, massKg: 250,  drag: 0.000024, damage: 245, radius: 36, pros: "Balanced PLAAF/ROC medium bomb", cons: "Adds weight & drag until dropped" },
  cn_500kg:  { id: "cn_500kg",  name: "Type 500-3 (500 kg)", nation: "china", tierClass: "Heavy",     price: 2800, massKg: 500,  drag: 0.000040, damage: 415, radius: 48, pros: "2 hits flatten an enemy base", cons: "Heavy load slows climb" },
  cn_ls500:  { id: "cn_ls500",  name: "LS-500J (500 kg LD)", nation: "china", tierClass: "Jet Heavy", price: 4200, massKg: 500,  drag: 0.000022, damage: 440, radius: 50, pros: "Low-drag precision jet strike bomb", cons: "Moderate weight until dropped" },
  cn_1500kg: { id: "cn_1500kg", name: "GB-1000 / 1500 kg",nation: "china",   tierClass: "Jet Super",  price: 6800, massKg: 1200, drag: 0.000046, damage: 760, radius: 65, pros: "1-hit base killer for JH-7A & H-6K", cons: "Heavy strategic load" }
};

export function resolveBombLoadoutSpec(acDef, requestedBombId = null, countOverride = null) {
  if (!acDef) return { bombId: "none", bombDef: null, count: 0, damage: 0, radius: 0, unitMass: 0, unitDrag: 0, totalMass: 0 };
  const pool = acDef.bombPool || [];
  if (pool.length === 0) {
    return { bombId: "none", bombDef: null, count: 0, damage: 0, radius: 0, unitMass: 0, unitDrag: 0, totalMass: 0 };
  }

  let bombId = requestedBombId;
  if (!bombId) bombId = acDef.defaultBombType || (acDef.allowCleanBombs ? "none" : pool[0]);
  if (bombId === "none" && acDef.allowCleanBombs) {
    return { bombId: "none", bombDef: null, count: 0, damage: 0, radius: 0, unitMass: 0, unitDrag: 0, totalMass: 0 };
  }
  if (!pool.includes(bombId) || !BOMB_TYPES[bombId]) {
    bombId = acDef.defaultBombType && BOMB_TYPES[acDef.defaultBombType] ? acDef.defaultBombType : pool[0];
  }

  const bDef = BOMB_TYPES[bombId];
  const capKg = acDef.bombCapacityKg || 600;
  const maxDrops = acDef.maxBombHardpoints || 12;
  const maxCount = clamp(Math.floor(capKg / Math.max(40, bDef.massKg)), 1, maxDrops);
  const count = Number.isFinite(countOverride) ? clamp(Math.floor(countOverride), 1, maxCount) : maxCount;
  // bombs carried inside a bomb bay (bomber airframes) hardly add any drag
  const bayN = Math.round((acDef.bombBayFrac || 0) * maxDrops);
  const bayShare = count > 0 ? Math.min(1, bayN / count) : 0;

  return {
    bombId,
    bombDef: bDef,
    count,
    maxCount,
    damage: bDef.damage,
    radius: bDef.radius,
    unitMass: bDef.massKg,
    unitDrag: bDef.drag * (1 - 0.6 * bayShare),
    totalMass: count * bDef.massKg
  };
}

// Non-bomber airframes that historically carried bombs (fighter-bombers / multirole). Their load is much
// smaller than a real bomber's: see NON_BOMBER_BOMB_TABLE.
const FIGHTER_BOMBER_IDS = new Set([
  "p40e_warhawk", "usa_p38g_lightning", "usa_prem_p40c_tiger", "usa_p80a_star", "usa_f84b_thunder", "usa_f86f_sabre",
  "usa_f9f8_cougar", "usa_prem_f86f35", "usa_f22_raptor",
  "hurricane_mk2", "uk_spitfire_mk5c", "spitfire_mk9", "uk_beaufighter_6c", "uk_mosquito_fb6", "uk_prem_wyvern_mb5",
  "uk_tempest_mk5", "uk_vampire_fb5", "uk_hunter_f6", "uk_phantom_fgr2", "uk_sea_harrier_fa2", "uk_gripen_c",
  "uk_prem_gripen_uk", "uk_prem_bison_cf188", "uk_f35b_raf", "uk_prem_phantom_fg1",
  "bf109_e", "ger_bf109_f4", "ger_bf110_c7", "ger_me410_a1", "bf109_g6", "ger_cl13a_sabre", "ger_mig15bis_gdr",
  "ger_mig21mf", "ger_prem_mig21_lazur", "ger_prem_seahawk", "ger_prem_ef_tiger",
  "a6m2_zero", "jpn_ki43_iii", "jpn_ki45_tei", "ki61_hien", "jpn_n1k2_shiden", "jpn_ki84_ko", "jpn_kikka",
  "jpn_f86f40", "jpn_prem_f86f40_jas", "jpn_t2_early", "jpn_prem_t2_early", "jpn_f16aj", "jpn_f35a_jasdf", "jpn_prem_f35b_izumo",
  "ussr_la5", "ussr_la7", "ussr_pe3_bis", "ussr_prem_p39k", "ussr_mig15bis", "ussr_mig17", "ussr_prem_mig17as",
  "ussr_mig21smt", "ussr_mig23mld", "ussr_prem_mig23ml", "ussr_prem_su30sm", "ussr_su35s", "ussr_su57_felon", "ussr_prem_su47",
  "chn_i16_type10", "chn_p40e_roc", "chn_p38l_roc", "chn_p51k", "chn_prem_a6m2_roc", "chn_f84g_roc", "chn_prem_f84g_ace",
  "chn_j5_shenyang", "chn_j7e", "chn_j10a_dragon", "chn_j10c", "chn_j11a", "chn_prem_j11b_ace", "chn_j35a_gyrfalcon"
]);

// Fighter/interceptor ordnance: [capacity kg, hardpoints] by tier. Bombers keep their (much larger) values.
const NON_BOMBER_BOMB_TABLE = {
  1: [150, 2], 2: [250, 2], 3: [350, 2], 4: [600, 3], 5: [500, 2],
  6: [700, 2], 7: [1000, 4], 8: [1400, 4], 9: [1800, 6], 10: [1800, 6]
};

// Attackers / strike jets that carry every bomb on external pylons (no internal bomb bay), even though their model shape is a bomber.
const NO_BOMB_BAY_IDS = new Set([
  "usa_a4b_skyhawk", "usa_a10a_warthog", "ussr_su25_frog", "ussr_prem_su39", "ger_su22_um3k", "ger_tornado_ids", "ger_tornado_ecr",
  "ger_prem_tornado_mfg", "uk_tornado_gr4", "uk_jaguar_gr1", "chn_q5l", "chn_jh7_early", "chn_jh7a", "jpn_f1_strike", "ussr_su24m", "ger_ar234_b2"
]);
function resolveNationBombDefaults(nation, roleClass, tier, shape, cfg) {
  const isBomber = roleClass === "bomber";
  const isJet = tier >= 5;
  const isHeavyProp = shape === "heavy_bomber";
  const isTwinProp = shape === "twin_bomber";
  const id = cfg.id || "";
  const isStratJet = id.includes("b1b") || id.includes("tu160") || id.includes("h6k") || id.includes("vulcan");
  const isFighterBomber = !isBomber && (cfg.bombCount > 0 || FIGHTER_BOMBER_IDS.has(id) ||
    id.includes("p47") || id.includes("f4u") || id.includes("p51d") || id.includes("fw190") ||
    id.includes("fa18") || id.includes("f16c") || id.includes("f4e") || id.includes("f4f") ||
    id.includes("typhoon") || id.includes("ef2000") || id.includes("mig29") || id.includes("su27") ||
    id.includes("j16") || id.includes("jf17"));

  if (!isBomber && !isFighterBomber) {
    return {
      bombPool: [],
      allowCleanBombs: true,
      defaultBombType: "none",
      bombCapacityKg: 0,
      maxBombHardpoints: 0,
      bombBayFrac: 0,
      bombCount: 0,
      bombDamage: 0,
      bombRadius: 0,
      defaultBombMass: 0,
      defaultBombDrag: 0
    };
  }

  // Realistic payload capacities (kg) & hardpoint limits
  let capKg = cfg.bombCapacityKg;
  let maxHp = cfg.maxBombHardpoints;
  if (!capKg) {
    if (!isBomber) {
      const row = NON_BOMBER_BOMB_TABLE[clamp(tier, 1, 10)];
      capKg = row[0]; maxHp = row[1];
    } else if (isStratJet) {
      capKg = 7200; maxHp = 18;
    } else if (isHeavyProp) {
      capKg = tier >= 4 ? 3800 : 2600; maxHp = 14;
    } else if (isTwinProp) {
      capKg = tier <= 1 ? 800 : tier === 2 ? 1300 : tier === 3 ? 1900 : 2400; maxHp = 10;
    } else if (isJet) {
      capKg = tier === 5 ? 1800 : tier === 6 ? 2200 : tier === 7 ? 3200 : tier === 8 ? 3800 : 4800;
      maxHp = tier <= 6 ? 8 : tier <= 8 ? 12 : 16;
    } else {
      capKg = tier === 1 ? 520 : tier === 2 ? 950 : 1250; maxHp = 6;
    }
  }
  if (!isBomber) {
    const row = NON_BOMBER_BOMB_TABLE[clamp(tier, 1, 10)];
    capKg = Math.min(capKg || row[0], row[0]);
    maxHp = Math.min(maxHp || row[1], row[1]);
  }
  if (!maxHp) maxHp = isBomber ? 12 : 6;

  let pool = Array.isArray(cfg.bombPool) ? cfg.bombPool.slice() : null;
  if (!pool) {
    if (nation === "usa") {
      if (isJet && tier >= 7) pool = ["us_mk82", "us_mk83", "us_mk84"];
      else if (isJet) pool = ["us_500lb", "us_1000lb", "us_mk82"];
      else if (capKg >= 2400) pool = ["us_500lb", "us_1000lb", "us_2000lb"];
      else if (capKg >= 900) pool = ["us_100lb", "us_500lb", "us_1000lb"];
      else pool = ["us_100lb", "us_500lb"];
    } else if (nation === "germany") {
      if (isJet && tier >= 7) pool = ["de_mk82", "de_sc500", "de_mk84"];
      else if (capKg >= 2200) pool = ["de_sc250", "de_sc500", "de_sc1000"];
      else if (capKg >= 900) pool = ["de_sc50", "de_sc250", "de_sc500"];
      else pool = ["de_sc50", "de_sc250"];
    } else if (nation === "ussr") {
      if (isJet && tier >= 7) pool = ["ru_fab250", "ru_fab500m", "ru_kab1500"];
      else if (capKg >= 2400) pool = ["ru_fab250", "ru_fab500", "ru_fab1500"];
      else if (capKg >= 900) pool = ["ru_fab100", "ru_fab250", "ru_fab500"];
      else pool = ["ru_fab100", "ru_fab250"];
    } else if (nation === "britain") {
      if (isJet && tier >= 7) pool = ["uk_500lb", "uk_paveway", "uk_4000lb"];
      else if (capKg >= 2400) pool = ["uk_500lb", "uk_1000lb", "uk_4000lb"];
      else if (capKg >= 900) pool = ["uk_250lb", "uk_500lb", "uk_1000lb"];
      else pool = ["uk_250lb", "uk_500lb"];
    } else if (nation === "japan") {
      if (isJet && tier >= 7) pool = ["jp_250kg", "jp_gcs1", "jp_800kg"];
      else if (capKg >= 1600) pool = ["jp_250kg", "jp_500kg", "jp_800kg"];
      else if (capKg >= 800) pool = ["jp_60kg", "jp_250kg", "jp_500kg"];
      else pool = ["jp_60kg", "jp_250kg"];
    } else {
      if (isJet && tier >= 7) pool = ["cn_250kg", "cn_ls500", "cn_1500kg"];
      else if (capKg >= 1800) pool = ["cn_250kg", "cn_500kg", "cn_1500kg"];
      else if (capKg >= 800) pool = ["cn_100kg", "cn_250kg", "cn_500kg"];
      else pool = ["cn_100kg", "cn_250kg"];
    }
  }

  pool = pool.filter((bid) => Boolean(BOMB_TYPES[bid]) && BOMB_TYPES[bid].massKg <= capKg * 1.15
    && (isBomber || BOMB_TYPES[bid].tierClass !== "Superheavy"));
  if (pool.length === 0) pool = [nation === "germany" ? "de_sc50" : nation === "ussr" ? "ru_fab100" : nation === "britain" ? "uk_250lb" : nation === "japan" ? "jp_60kg" : nation === "china" ? "cn_100kg" : "us_100lb"];

  const allowCleanBombs = !isBomber;
  const defaultBombType = allowCleanBombs ? "none" : pool[0];
  const spec = resolveBombLoadoutSpec({ bombPool: pool, allowCleanBombs, defaultBombType, bombCapacityKg: capKg, maxBombHardpoints: maxHp }, defaultBombType);

  return {
    bombPool: pool,
    allowCleanBombs,
    defaultBombType,
    bombCapacityKg: capKg,
    maxBombHardpoints: maxHp,
    bombBayFrac: (isBomber && !NO_BOMB_BAY_IDS.has(id) && (shape === "twin_bomber" || shape === "heavy_bomber" || shape === "jet_bomber")) ? 0.6 : 0,
    bombCount: spec.count,
    bombDamage: spec.damage,
    bombRadius: spec.radius,
    defaultBombMass: spec.unitMass,
    defaultBombDrag: spec.unitDrag
  };
}

// ==================== PURCHASABLE SILVER SKINS (FAMOUS ICONIC AIRCRAFT ONLY) ====================
export const AIRCRAFT_SKINS = {
  p51d_mustang: [
    { id: "red_tails",    name: "Crimson Tail Squadron",     price: 3500, colorBase: "#d8dee9", colorAccent: "#dc2626" },
    { id: "big_beautiful",name: "Checkered Nose Ace",     price: 5500, colorBase: "#cbd5e1", colorAccent: "#1d4ed8" }
  ],
  usa_f4u1d_corsair: [
    { id: "jolly_corsair",name: "Black Skull Squadron",     price: 4200, colorBase: "#1e3a5f", colorAccent: "#f8fafc" }
  ],
  usa_f14a_tomcat: [
    { id: "jolly_rogers", name: "Silver Skull Squadron",     price: 12000, colorBase: "#94a3b8", colorAccent: "#0f172a" },
    { id: "topgun_aggr",  name: "Desert Adversary Tan",price: 16000, colorBase: "#b59b72", colorAccent: "#5c4932" }
  ],
  usa_fa18c_hornet: [
    { id: "blue_angels",  name: "Azure Demo Team #1",         price: 15000, colorBase: "#1e3a8a", colorAccent: "#facc15" },
    { id: "vfa_night",    name: "Golden Wyvern Squadron", price: 18000, colorBase: "#334155", colorAccent: "#eab308" }
  ],
  usa_f22_raptor: [
    { id: "raptor_gold",  name: "Stealth Chrome Gold",      price: 24000, colorBase: "#475569", colorAccent: "#f59e0b" }
  ],
  bf109_e: [
    { id: "galland_ace",  name: "Yellow Nose Wing",      price: 3200, colorBase: "#4b5563", colorAccent: "#facc15" }
  ],
  ger_me262_a1a: [
    { id: "jg7_nowotny",  name: "Jet Wing Kommando",  price: 8500, colorBase: "#3f4b44", colorAccent: "#dc2626" }
  ],
  ger_ef2000: [
    { id: "bronze_tiger", name: "Bavarian Bronze Tiger",  price: 22000, colorBase: "#374151", colorAccent: "#f97316" }
  ],
  yak3: [
    { id: "normandie",    name: "Free Eastern Regiment",       price: 4800, colorBase: "#4c6642", colorAccent: "#ef4444" }
  ],
  ussr_mig15bis: [
    { id: "red_23",       name: "Red 23 Alley Ace",       price: 7500, colorBase: "#e2e8f0", colorAccent: "#dc2626" }
  ],
  ussr_su57_felon: [
    { id: "shark_pixel",  name: "Arctic Pixel Shark",     price: 24000, colorBase: "#334155", colorAccent: "#38bdf8" }
  ],
  spitfire_mk9: [
    { id: "dday_stripes", name: "D-Day Invasion Ace",     price: 5200, colorBase: "#3f5740", colorAccent: "#f8fafc" }
  ],
  uk_typhoon_fgr4: [
    { id: "blackjack",    name: "Black Jack Display",  price: 22000, colorBase: "#111827", colorAccent: "#ef4444" }
  ],
  a6m2_zero: [
    { id: "pearl_red",    name: "Carrier Strike Leader",    price: 3600, colorBase: "#d6d3c4", colorAccent: "#dc2626" }
  ],
  jpn_f15j_eagle: [
    { id: "jasdf_aggr",   name: "Blue Adversary Squadron", price: 21000, colorBase: "#1e3a5f", colorAccent: "#38bdf8" }
  ],
  chn_j20_dragon: [
    { id: "golden_dragon",name: "PLAAF Gold Stealth",     price: 24000, colorBase: "#1f2937", colorAccent: "#eab308" }
  ]
};

// ---- Paint-system extension: every skin gets a full procedural `paint` (pattern + colours + markings) so skins look truly different.
// pat: 0 solid 1 splinter 2 mottle 3 waves 4 blotch 5 ghost 6 pixel 7 stripes 8 metal 9 scallop
(function extendSkins() {
  const PN = (pat, c, o = {}) => ({ pat, c, scale: 1, wear: 0.5, panel: 1, shine: 14, ...o });
  const add = (ac, id, name, price, base, accent, paint) => {
    (AIRCRAFT_SKINS[ac] = AIRCRAFT_SKINS[ac] || []).push({ id, name, price, colorBase: base, colorAccent: accent, paint });
  };
  const setPaint = (ac, id, paint) => { const s = (AIRCRAFT_SKINS[ac] || []).find((k) => k.id === id); if (s) s.paint = paint; };
  // ---- upgrade the existing skins (same ids/prices)
  setPaint("p51d_mustang", "red_tails", PN(8, ["#cfd5dc", "#a9b0b8", "#e1e6eb", "#8f969e"], { shine: 40, belly: "#d7dce2", wear: 0.35, nose: { col: "#b91c1c", frac: 0.8 }, tail: { col: "#b91c1c", frac: 0.22 }, accent: "#b91c1c" }));
  setPaint("p51d_mustang", "big_beautiful", PN(8, ["#cbd5e1", "#9aa5b4", "#dde4ec", "#7f8a99"], { shine: 40, belly: "#d3dbe4", nose: { col: "#1d4ed8", frac: 0.82, checker: true }, band: { z0: 0.18, z1: 0.3, n: 1, a: "#1d4ed8", b: "#1d4ed8" }, accent: "#1d4ed8" }));
  setPaint("usa_f4u1d_corsair", "jolly_corsair", PN(0, ["#1c2f4f", "#16253f", "#27406a", "#101c33"], { belly: "#1c2f4f", shine: 20, wear: 0.55, band: { z0: 0.1, z1: 0.2, n: 1, a: "#f8fafc", b: "#f8fafc" }, nose: { col: "#f8fafc", frac: 0.9 }, accent: "#f8fafc" }));
  setPaint("usa_f14a_tomcat", "jolly_rogers", PN(0, ["#0f172a", "#1b2438", "#2a3550", "#0a1020"], { belly: "#1b2438", shine: 22, wear: 0.5, tail: { col: "#f8fafc", frac: 0.2 }, band: { z0: 0.1, z1: 0.22, n: 1, a: "#f8fafc", b: "#f8fafc" }, accent: "#f8fafc" }));
  setPaint("usa_f14a_tomcat", "topgun_aggr", PN(4, ["#c2a878", "#8a7350", "#6f5e3a", "#d3bd8f"], { scale: 0.9, belly: "#c9b88e", wear: 0.7, shine: 8, accent: "#5c4932" }));
  setPaint("usa_fa18c_hornet", "blue_angels", PN(0, ["#173d8f", "#122f70", "#2455b8", "#0e2456"], { belly: "#f5c814", shine: 38, wear: 0.2, belt: { y0: -0.1, y1: 0.12, col: "#facc15" }, tail: { col: "#facc15", frac: 0.2 }, accent: "#facc15" }));
  setPaint("usa_fa18c_hornet", "vfa_night", PN(5, ["#1f2933", "#2b3640", "#171e25", "#394652"], { belly: "#2b3640", shine: 18, wear: 0.4, tail: { col: "#eab308", frac: 0.2 }, belt: { y0: 0.04, y1: 0.1, col: "#eab308" }, accent: "#eab308" }));
  setPaint("usa_f22_raptor", "raptor_gold", PN(8, ["#d8dde3", "#b3bac2", "#eef1f4", "#8f98a2"], { shine: 80, wear: 0.15, panel: 1.6, belly: "#c9ced5", nose: { col: "#f59e0b", frac: 0.9 }, accent: "#f59e0b" }));
  setPaint("bf109_e", "galland_ace", PN(1, ["#7c8a96", "#5d6c78", "#a7b3bc", "#4a5a66"], { belly: "#b8c4cf", scale: 1.1, wear: 0.7, nose: { col: "#facc15", frac: 0.88 }, band: { z0: 0.08, z1: 0.14, n: 1, a: "#facc15", b: "#facc15" }, accent: "#facc15" }));
  setPaint("ger_me262_a1a", "jg7_nowotny", PN(1, ["#5d6a5a", "#44503f", "#7a8a73", "#33402f"], { belly: "#9fb0c2", scale: 1.0, wear: 0.65, band: { z0: 0.3, z1: 0.36, n: 1, a: "#dc2626", b: "#dc2626" }, nose: { col: "#dc2626", frac: 0.93 }, accent: "#dc2626" }));
  setPaint("ger_ef2000", "bronze_tiger", PN(5, ["#3b3f45", "#2c3036", "#4f545b", "#1f2328"], { belly: "#555b63", shine: 24, wear: 0.4, tail: { col: "#f97316", frac: 0.22 }, shark: { z0: 0.78, z1: 0.97, y: -0.1, mouth: "#f97316" }, accent: "#f97316" }));
  setPaint("yak3", "normandie", PN(1, ["#5a7048", "#3e5233", "#7d6a45", "#4a5c3c"], { belly: "#b7c5d1", scale: 1.0, wear: 0.65, nose: { col: "#ef4444", frac: 0.9 }, band: { z0: 0.12, z1: 0.18, n: 1, a: "#ef4444", b: "#ef4444" }, tail: { col: "#f1f5f9", frac: 0.2 }, accent: "#ef4444" }));
  setPaint("ussr_mig15bis", "red_23", PN(8, ["#d7dde4", "#aab2bb", "#e9edf1", "#8a929c"], { shine: 38, belly: "#d7dde4", belt: { y0: 0.0, y1: 0.14, col: "#dc2626" }, nose: { col: "#dc2626", frac: 0.86 }, tail: { col: "#dc2626", frac: 0.2 }, accent: "#dc2626" }));
  setPaint("ussr_su57_felon", "shark_pixel", PN(6, ["#c7d2dc", "#8da3b6", "#e4ebf1", "#5f7589"], { scale: 1.0, belly: "#e4ebf1", shine: 22, wear: 0.3, shark: { z0: 0.78, z1: 0.97, y: -0.12, mouth: "#38bdf8" }, accent: "#38bdf8" }));
  setPaint("spitfire_mk9", "dday_stripes", PN(4, ["#3f5a3f", "#5a4a32", "#2d422d", "#4b3d28"], { scale: 1.5, belly: "#a9b8aa", wear: 0.7, band: { z0: 0.3, z1: 0.62, n: 3, a: "#f8fafc", b: "#161a1e" }, accent: "#f8fafc" }));
  setPaint("uk_typhoon_fgr4", "blackjack", PN(0, ["#14181d", "#0d1014", "#1f252c", "#0a0c10"], { belly: "#1a1f25", shine: 40, wear: 0.15, tail: { col: "#ef4444", frac: 0.25 }, belt: { y0: 0.02, y1: 0.08, col: "#ef4444" }, accent: "#ef4444" }));
  setPaint("a6m2_zero", "pearl_red", PN(0, ["#d9d8c4", "#bdbca6", "#ece9d6", "#a09f8a"], { belly: "#d9d8c4", wear: 0.55, nose: { col: "#0b0f17", frac: 0.88 }, tail: { col: "#dc2626", frac: 0.2 }, band: { z0: 0.3, z1: 0.36, n: 1, a: "#dc2626", b: "#dc2626" }, accent: "#dc2626" }));
  setPaint("jpn_f15j_eagle", "jasdf_aggr", PN(4, ["#2a4a78", "#4a6fa0", "#8fb0d4", "#1d3558"], { scale: 0.8, belly: "#9bb6d4", shine: 24, wear: 0.45, tail: { col: "#38bdf8", frac: 0.2 }, accent: "#38bdf8" }));
  setPaint("chn_j20_dragon", "golden_dragon", PN(5, ["#2a2e35", "#1c2026", "#3a3f48", "#14171b"], { belly: "#353b44", shine: 40, wear: 0.2, shark: { z0: 0.7, z1: 0.97, y: 0.0, mouth: "#eab308" }, belt: { y0: 0.05, y1: 0.12, col: "#eab308" }, accent: "#eab308" }));

  // ---- NEW camouflage / livery skins
  const S = (ac, id, name, price, c, accent, paint) => add(ac, id, name, price, c, accent, paint);
  // WWII US
  S("p51d_mustang", "olive_drab", "Olive Drab Theatre Scheme", 3000, "#5a6040", "#f8fafc", PN(4, ["#5a6040", "#44492f", "#6b7249", "#3a3e28"], { scale: 1.5, belly: "#9ea39a", wear: 0.75, band: { z0: 0.15, z1: 0.2, n: 1, a: "#f8fafc", b: "#f8fafc" } }));
  S("p51d_mustang", "d_day_inv", "D-Day Invasion Stripes", 4000, "#9aa3ad", "#f8fafc", PN(8, ["#c7ccd3", "#9aa3ad", "#dde1e6", "#7f8892"], { shine: 36, wear: 0.5, band: { z0: 0.28, z1: 0.62, n: 3, a: "#f8fafc", b: "#111418" } }));
  S("usa_f4u1d_corsair", "tri_color", "Tri-Colour Sea Scheme", 3600, "#1e4a7a", "#f8fafc", PN(4, ["#1e4a7a", "#3b6fa5", "#8fb4d6", "#183b61"], { scale: 1.3, belly: "#f1f5f9", wear: 0.6 }));
  S("usa_f4u1d_corsair", "pacific_gloss", "Glossy Sea Blue", 3200, "#14304f", "#facc15", PN(0, ["#14304f", "#102740", "#1b4068", "#0b1c31"], { shine: 38, belly: "#14304f", wear: 0.3, tail: { col: "#facc15", frac: 0.2 } }));
  S("p47_thunderbolt", "razorback_ao", "Natural Metal Razorback", 3800, "#cbd2d9", "#dc2626", PN(8, ["#cbd2d9", "#a5adb6", "#dde2e8", "#8a939d"], { shine: 40, nose: { col: "#dc2626", frac: 0.88 } }));
  S("p47_thunderbolt", "od_blotch", "Olive & Grey Camo", 3400, "#5f6844", "#facc15", PN(4, ["#5f6844", "#4a5233", "#8d9186", "#3b4228"], { scale: 1.5, belly: "#a8adab", wear: 0.7 }));
  S("usa_f4f_wildcat", "tri_wild", "Tri-Colour Wildcat", 3000, "#1e4a7a", "#f8fafc", PN(4, ["#1e4a7a", "#3b6fa5", "#8fb4d6", "#183b61"], { scale: 1.3, belly: "#f1f5f9" }));
  // Germany
  S("bf109_e", "battle_blotch", "Battle of Britain Splinter", 3000, "#6b7a4a", "#facc15", PN(1, ["#5f6b3e", "#42503a", "#8a8d63", "#7f8b95"], { scale: 1.2, belly: "#a8b8c6", wear: 0.75, nose: { col: "#facc15", frac: 0.9 } }));
  S("bf109_e", "africa_tan", "Afrika Korps Sand", 3500, "#c2a46d", "#f8fafc", PN(2, ["#c2a46d", "#a3865a", "#8a9aa8", "#d3b987"], { scale: 1.4, belly: "#b5c6d4", wear: 0.8, band: { z0: 0.16, z1: 0.22, n: 1, a: "#f8fafc", b: "#f8fafc" } }));
  S("bf109_e", "winter_ger", "Winter Whitewash", 3300, "#e5e9ec", "#dc2626", PN(4, ["#e9edf0", "#cdd4d9", "#7b8a7a", "#f5f7f8"], { scale: 1.6, belly: "#e9edf0", wear: 0.8, nose: { col: "#dc2626", frac: 0.9 } }));
  S("bf109_g6", "g6_waves", "Reichsverteidigung Waves", 4000, "#6a7a8a", "#facc15", PN(3, ["#5d6b78", "#7a8a96", "#434f59", "#8e9ea9"], { belly: "#b4c2cc", wear: 0.65, band: { z0: 0.12, z1: 0.17, n: 1, a: "#facc15", b: "#facc15" } }));
  S("fw190_a5", "a5_mottle", "Mottled Grey Wurger", 4000, "#6e7a82", "#dc2626", PN(2, ["#6e7a82", "#566067", "#8f9aa1", "#434b52"], { scale: 1.5, belly: "#b3bfc8", wear: 0.7, band: { z0: 0.1, z1: 0.16, n: 1, a: "#dc2626", b: "#dc2626" }, nose: { col: "#facc15", frac: 0.9 } }));
  S("fw190_a5", "a5_desert", "Desert Wurger", 4200, "#c4a770", "#111827", PN(4, ["#c4a770", "#9b8657", "#6f8a6a", "#d6bf8a"], { scale: 1.4, belly: "#b8cad6", wear: 0.8 }));
  S("ger_me262_a1a", "me262_green", "Black Green Hoodlum", 5500, "#3f5237", "#f8fafc", PN(2, ["#3f5237", "#2d3b29", "#59704f", "#222c20"], { scale: 1.3, belly: "#8fa5bb", wear: 0.7 }));
  S("ger_me262_a1a", "me262_nat", "Natural Metal Silver", 6500, "#cbd2d9", "#111827", PN(8, ["#cbd2d9", "#a5adb6", "#dde2e8", "#8a939d"], { shine: 38, wear: 0.5, nose: { col: "#111827", frac: 0.92 } }));
  // USSR / Britain
  S("yak3", "yak3_winter", "Winter Whitewash", 3300, "#e3e8eb", "#ef4444", PN(4, ["#e3e8eb", "#c8d0d5", "#5f6b4a", "#f3f6f7"], { scale: 1.5, belly: "#e3e8eb", wear: 0.8, nose: { col: "#ef4444", frac: 0.9 } }));
  S("yak3", "yak3_blue", "Guards Blue Sky", 3800, "#7aa0c4", "#f8fafc", PN(0, ["#7aa0c4", "#5f86ab", "#93b5d3", "#4a6f94"], { belly: "#b9cfe0", shine: 22, wear: 0.5, nose: { col: "#f8fafc", frac: 0.9 }, band: { z0: 0.1, z1: 0.16, n: 1, a: "#ef4444", b: "#ef4444" } }));
  S("ussr_mig15bis", "mig15_camo", "Korea Green Camo", 7000, "#5b6a4a", "#dc2626", PN(4, ["#5b6a4a", "#7d8a66", "#3e4a34", "#6b7358"], { scale: 1.0, belly: "#9fb0c2", wear: 0.7, nose: { col: "#dc2626", frac: 0.86 } }));
  S("ussr_mig15bis", "mig15_blue_nose", "Parade Blue Stripe", 7200, "#d7dde4", "#1d4ed8", PN(8, ["#d7dde4", "#aab2bb", "#e9edf1", "#8a929c"], { shine: 38, belt: { y0: -0.02, y1: 0.12, col: "#1d4ed8" }, tail: { col: "#1d4ed8", frac: 0.2 } }));
  S("spitfire_mk9", "spit_dg", "Dark Green & Earth", 4000, "#4a5d3e", "#1d4ed8", PN(4, ["#44563a", "#5d4a30", "#2d3d27", "#6b5a3c"], { scale: 1.5, belly: "#a8c0bd", wear: 0.7, nose: { col: "#facc15", frac: 0.88 } }));
  S("spitfire_mk9", "spit_ocean", "Ocean Grey Fleet", 4500, "#6a7c86", "#dc2626", PN(4, ["#6a7c86", "#4a5c4a", "#86979f", "#3c4b45"], { scale: 1.6, belly: "#c9d4d6", wear: 0.7, band: { z0: 0.18, z1: 0.24, n: 1, a: "#dc2626", b: "#dc2626" } }));
  S("spitfire_mk9", "spit_silver", "PR Silver Recon", 5000, "#c7ccd2", "#1d4ed8", PN(8, ["#c7ccd2", "#9fa6ae", "#dde1e6", "#838b94"], { shine: 38, wear: 0.4, nose: { col: "#1d4ed8", frac: 0.88 } }));
  S("hurricane_mk2", "hurri_desert", "Desert Hurricane", 3200, "#b79e66", "#1d4ed8", PN(4, ["#b79e66", "#8f7a4f", "#6b7a5d", "#caba88"], { scale: 1.4, belly: "#b7c7cf", wear: 0.8 }));
  // Japan
  S("a6m2_zero", "zero_green", "Green Over Grey Camo", 3600, "#5d6e42", "#f8fafc", PN(4, ["#5d6e42", "#47562f", "#7a8a58", "#38442a"], { scale: 1.3, belly: "#cbc9b4", wear: 0.7, nose: { col: "#0b0f17", frac: 0.88 }, tail: { col: "#f8fafc", frac: 0.18 } }));
  S("a6m2_zero", "zero_blue", "Black Navy Night", 4200, "#1d2733", "#facc15", PN(0, ["#1d2733", "#151d27", "#2a3948", "#0f151d"], { shine: 20, belly: "#1d2733", wear: 0.5, band: { z0: 0.28, z1: 0.34, n: 1, a: "#facc15", b: "#facc15" } }));
  S("ki61_hien", "ki61_blotch", "Sentai Blotch", 3800, "#59673f", "#dc2626", PN(4, ["#59673f", "#3f4a2d", "#7a8756", "#9aa27a"], { scale: 1.3, belly: "#c2c6b0", wear: 0.7, tail: { col: "#dc2626", frac: 0.2 } }));
  // Jets USA
  S("usa_f4e_phantom", "f4_sea", "Navy Gull Grey", 8000, "#a9b2ba", "#f8fafc", PN(0, ["#a9b2ba", "#8e98a2", "#c3cad0", "#78828c"], { belly: "#f1f5f9", shine: 20, wear: 0.5, tail: { col: "#1d4ed8", frac: 0.2 }, belt: { y0: 0.02, y1: 0.08, col: "#1d4ed8" } }));
  S("usa_f4e_phantom", "f4_sea_camo", "SEA Camouflage", 9000, "#5f6e4a", "#facc15", PN(4, ["#5f6e4a", "#7c6a4a", "#4a5a3a", "#8d8a6a"], { scale: 0.9, belly: "#c5c9cc", wear: 0.7, tail: { col: "#facc15", frac: 0.15 } }));
  S("usa_f16c_viper", "f16_splinter", "Splinter Adversary", 12000, "#8a9ab0", "#f8fafc", PN(1, ["#8f9fb0", "#5f6f82", "#b7c3cf", "#3f4f63"], { scale: 0.9, belly: "#b7c3cf", wear: 0.5, shine: 22 }));
  S("usa_f16c_viper", "f16_snow", "Arctic Adversary", 12500, "#c9d3da", "#1d4ed8", PN(4, ["#d8dfe4", "#9fb0be", "#6f8296", "#eef2f4"], { scale: 0.9, belly: "#e6ebee", wear: 0.5, shine: 22 }));
  S("usa_f16c_viper", "f16_desert", "Desert Flanker", 13000, "#b8a57a", "#5c4932", PN(4, ["#c2ad82", "#8a7a56", "#a1946f", "#6c5e3e"], { scale: 0.9, belly: "#d0c4a4", wear: 0.6, shine: 12 }));
  S("usa_f15c_eagle", "f15_ghost", "Ghost Grey Eagle", 14000, "#8a95a0", "#f8fafc", PN(5, ["#8a95a0", "#6a7681", "#a6b0b9", "#505b66"], { belly: "#a6b0b9", wear: 0.5 }));
  S("usa_f15c_eagle", "f15_blue_flag", "Blue Exercise Adversary", 15500, "#5c7aa0", "#facc15", PN(4, ["#4a6a96", "#7e9bc0", "#a9bdd6", "#35507a"], { scale: 0.9, belly: "#a9bdd6", wear: 0.5, tail: { col: "#facc15", frac: 0.18 } }));
  S("usa_a10a_warthog", "a10_shark", "Sharkmouth Volunteer", 9000, "#5e6e4a", "#dc2626", PN(4, ["#5e6e4a", "#39422d", "#7a7f84", "#4d5a3f"], { scale: 0.8, belly: "#7a8084", wear: 0.7, shine: 8, shark: { z0: 0.82, z1: 0.99, y: -0.05, mouth: "#dc2626" } }));
  S("usa_b1b_lancer", "b1_black", "Midnight Black Lancer", 24000, "#1c2128", "#ef4444", PN(0, ["#1c2128", "#14181d", "#272e36", "#0e1115"], { shine: 28, belly: "#14181d", wear: 0.3, tail: { col: "#ef4444", frac: 0.15 } }));
  // Jets other
  S("ger_ef2000", "ef_tiger_meet", "Tiger Stripes Event", 24000, "#41484f", "#f97316", PN(7, ["#41484f", "#2a3036", "#f97316", "#1c2025"], { belly: "#555d66", shine: 22, wear: 0.4, accent: "#f97316" }));
  S("ger_ef2000", "ef_splinter", "Tarnschema Splinter", 23000, "#7a8793", "#f8fafc", PN(1, ["#7a8793", "#515d68", "#9fabb5", "#38424c"], { scale: 0.9, belly: "#a8b3bc", wear: 0.5 }));
  S("ussr_su57_felon", "su57_ghost", "Midnight Phantom", 24000, "#2a3038", "#dc2626", PN(5, ["#2a3038", "#1e242a", "#3a424b", "#12161a"], { shine: 36, wear: 0.2, belly: "#2a3038", accent: "#dc2626" }));
  S("ussr_su27sm", "su27_flanker", "Blue Wave Flanker", 16000, "#5c86b8", "#f8fafc", PN(3, ["#6f98c4", "#4a74a8", "#9fbbd8", "#355a88"], { scale: 0.9, belly: "#b5c9de", wear: 0.5 }));
  S("ussr_su27sm", "su27_digi", "Digital Pixel Camo", 17000, "#6a7a8c", "#f8fafc", PN(6, ["#7e8da0", "#55657a", "#a8b6c5", "#3a4a5e"], { scale: 1.0, belly: "#b5c1cd", wear: 0.4 }));
  S("ussr_mig21smt", "mig21_camo", "Warsaw Pact Camo", 8500, "#6a7a52", "#dc2626", PN(4, ["#6a7a52", "#8a7b55", "#4a5a3a", "#a09a78"], { scale: 1.0, belly: "#b3c4d0", wear: 0.7, tail: { col: "#dc2626", frac: 0.18 } }));
  S("uk_typhoon_fgr4", "ty_sand", "Desert Typhoon", 22000, "#c2ad82", "#1d4ed8", PN(4, ["#c2ad82", "#8f7f5c", "#a6967a", "#d4c39b"], { scale: 0.9, belly: "#d9cfb4", wear: 0.5 }));
  S("uk_typhoon_fgr4", "ty_tiger", "Tiger Stripe Typhoon", 23000, "#8b97a1", "#f97316", PN(5, ["#8b97a1", "#6c7882", "#a7b1ba", "#515c66"], { shark: { z0: 0.78, z1: 0.97, y: -0.1, mouth: "#f97316" }, tail: { col: "#f97316", frac: 0.2 } }));
  S("jpn_f15j_eagle", "f15j_misty", "Misty Grey Splinter", 21000, "#7d8e9e", "#f8fafc", PN(1, ["#7d8e9e", "#566676", "#a3b2c0", "#3c4a58"], { scale: 0.9, belly: "#a3b2c0", wear: 0.5 }));
  S("chn_j20_dragon", "j20_red", "Crimson Dragon", 24000, "#5a1f24", "#facc15", PN(5, ["#5a1f24", "#43171b", "#7a2a31", "#2f1013"], { shine: 36, wear: 0.25, belly: "#5a1f24", accent: "#facc15", shark: { z0: 0.72, z1: 0.97, y: 0.0, mouth: "#facc15" } }));
  S("usa_f22_raptor", "f22_pixel", "Digital Ghost", 25000, "#707d8b", "#38bdf8", PN(6, ["#7b8896", "#5a6773", "#9ba7b3", "#3f4a55"], { shine: 30, wear: 0.3, belly: "#8f9ba7", accent: "#38bdf8" }));
  S("usa_f14a_tomcat", "tomcat_grey_sea", "Pale Ghost Grey", 13000, "#8d98a3", "#f8fafc", PN(5, ["#8d98a3", "#6c7782", "#adb7c0", "#525d68"], { belly: "#adb7c0", shine: 20, tail: { col: "#facc15", frac: 0.2 } }));
})();


// ==================== TECH TREE AIRCRAFT BUILDER (TIERS I–X • 6 NATIONS) ====================
const CLASS_BASE_STATS = {
  fighter: {
    mass:      [  720,   2750,   3450,   4100,     5400,     7100,     10200,      13800,     15400,     16800],
    thrust:    [ 4600,  15600,  20200,  25800,    25500,    51000,     98000,     158000,    198000,    236000],
    maxSpd:    [   65,    105,    119,    133,      164,      232,       308,        346,       376,       404],
    diveSpd:   [   98,    154,    176,    194,      226,      305,       385,        428,       460,       492],
    stallSpd:  [   22,     35,     39,     42,       52,       60,        68,         66,        64,        62],
    pitch:     [ 1.86,   1.50,   1.38,   1.42,     1.16,     1.28,      1.32,       1.48,      1.60,      1.72],
    roll:      [ 2.28,   2.10,   2.35,   2.36,     2.05,     2.42,      2.58,       2.85,      3.05,      3.22],
    yaw:       [ 0.94,   0.76,   0.70,   0.72,     0.60,     0.66,      0.68,       0.78,      0.84,      0.90],
    lift:      [ 1.60,   1.30,   1.20,   1.24,     1.08,     1.16,      1.20,       1.32,      1.40,      1.48],
    drag:      [0.00120, 0.00072, 0.00062, 0.00053, 0.000180, 0.000138, 0.000126, 0.000120, 0.000115, 0.000110],
    inertia:   [  4.9,   3.45,   3.10,   3.10,     2.55,     2.75,      2.88,       3.22,      3.48,      3.72],
    hp:        [  115,    180,    210,    225,      235,      265,       300,        335,       360,       390],
    dmg:       [   12,     24,     36,     40,       44,       48,        50,         54,        58,        62],
    fireRate:  [ 11.2,    9.8,    8.4,    9.6,      9.8,     11.2,      12.4,       13.8,      14.8,      15.8],
    muzzle:    [  395,    460,    480,    505,      545,      590,       640,        680,       715,       750],
    spread:    [0.014,  0.013,  0.011,  0.011,    0.011,    0.010,     0.009,      0.009,     0.008,     0.007],
    ammo:      [  580,    520,    440,    540,      480,      520,       540,        580,       620,       660]
  },
  interceptor: {
    mass:      [  860,   3500,   4500,   5350,     6200,     8400,     12200,      16800,     19200,     20800],
    thrust:    [ 5600,  19800,  27200,  33600,    31500,    64000,    128000,     208000,    256000,    298000],
    maxSpd:    [   71,    112,    125,    138,      174,      248,       332,        374,       404,       430],
    diveSpd:   [  108,    168,    188,    206,      242,      322,       412,        455,       488,       518],
    stallSpd:  [   25,     40,     43,     46,       56,       64,        74,         72,        70,        68],
    pitch:     [ 1.56,   1.24,   1.20,   1.18,     1.02,     1.12,      1.14,       1.28,      1.38,      1.48],
    roll:      [ 2.12,   2.18,   2.26,   2.14,     1.95,     2.32,      2.46,       2.68,      2.85,      3.00],
    yaw:       [ 0.82,   0.66,   0.64,   0.60,     0.54,     0.58,      0.60,       0.68,      0.74,      0.80],
    lift:      [ 1.42,   1.14,   1.12,   1.06,     0.98,     1.04,      1.08,       1.18,      1.26,      1.34],
    drag:      [0.00108, 0.00063, 0.00057, 0.00049, 0.000168, 0.000130, 0.000118, 0.000112, 0.000106, 0.000102],
    inertia:   [  4.2,   2.85,   2.60,   2.35,     2.25,     2.45,      2.55,       2.85,      3.10,      3.32],
    hp:        [  135,    215,    255,    295,      285,      315,       355,        395,       430,       465],
    dmg:       [   16,     34,     44,     54,       56,       60,        62,         66,        70,        74],
    fireRate:  [  9.8,    7.8,    7.6,    7.2,      8.2,      9.4,      10.8,       12.2,      13.2,      14.2],
    muzzle:    [  410,    475,    495,    515,      560,      610,       660,        705,       740,       775],
    spread:    [0.013,  0.012,  0.011,  0.010,    0.010,    0.009,     0.009,      0.008,     0.008,     0.007],
    ammo:      [  520,    420,    400,    440,      420,      460,       500,        540,       580,       620]
  },
  bomber: {
    mass:      [ 1450,   5600,   8200,  12200,    13800,    17500,     20500,      23500,     26000,     28500],
    thrust:    [ 8400,  26500,  38500,  56000,    54000,   102000,    162000,     225000,    285000,    335000],
    maxSpd:    [   58,     88,    100,    112,      146,      208,       278,        312,       345,       372],
    diveSpd:   [   88,    132,    148,    162,      205,      275,       345,        385,       420,       452],
    stallSpd:  [   23,     36,     40,     44,       54,       62,        68,         66,        66,        64],
    pitch:     [ 1.14,   0.90,   0.80,   0.72,     0.78,     0.86,      0.92,       1.04,      1.14,      1.22],
    roll:      [ 1.36,   1.18,   1.05,   0.92,     1.12,     1.34,      1.55,       1.78,      1.95,      2.10],
    yaw:       [ 0.64,   0.54,   0.48,   0.44,     0.46,     0.50,      0.52,       0.58,      0.64,      0.68],
    lift:      [ 1.55,   1.24,   1.18,   1.12,     1.04,     1.08,      1.12,       1.20,      1.26,      1.32],
    drag:      [0.00138, 0.00088, 0.00078, 0.00068, 0.000188, 0.000152, 0.000140, 0.000132, 0.000126, 0.000120],
    inertia:   [  3.4,   2.25,   1.95,   1.70,     1.85,     2.05,      2.20,       2.45,      2.65,      2.85],
    hp:        [  185,    325,    420,    540,      470,      510,       540,        580,       620,       660],
    dmg:       [   14,     36,     46,     26,       46,       52,        56,         60,        64,        68],
    fireRate:  [  8.5,    6.0,    5.6,    6.5,      7.6,      8.8,      10.0,       11.4,      12.4,      13.4],
    muzzle:    [  390,    455,    465,    470,      540,      580,       630,        670,       700,       735],
    spread:    [0.016,  0.014,  0.014,  0.015,    0.013,    0.012,     0.011,      0.010,     0.010,     0.009],
    ammo:      [  480,    320,    280,    220,      340,      380,       420,        460,       500,       540]
  }
};

const TREE_XP_COST     = [0, 0, 1200, 2300, 4400, 8600, 15000, 26000, 44000, 72000, 115000, 175000];
const TREE_PRICE       = [0, 0, 1450, 2600, 4600, 7800, 13500, 23000, 38000, 62000,  96000, 145000];
const TREE_REPAIR_COST = [0, 0,  210,  340,  580,  940,  1400,  2000,  2800,  3750,   4900,   6200];

const TIER_XP_MULT     = { 1: 1.00, 2: 1.30, 3: 1.65, 4: 2.05, 5: 2.55, 6: 3.15, 7: 3.85, 8: 4.65, 9: 5.55, 10: 6.50 };
const TIER_SILVER_MULT = { 1: 1.00, 2: 1.32, 3: 1.70, 4: 2.15, 5: 2.70, 6: 3.35, 7: 4.10, 8: 4.95, 9: 5.90, 10: 6.95 };
const PREMIUM_USD      = { 1: 1.99, 2: 2.99, 3: 4.99, 4: 6.99, 5: 9.99, 6: 12.99, 7: 16.99, 8: 20.99, 9: 24.99, 10: 29.99 };
const PREMIUM_REPAIR   = { 1: 110,  2: 180,  3: 290,   4: 440,   5: 650,   6: 950,   7: 1350,  8: 1850,  9: 2450,  10: 3150 };

function buildGunnersForBomber(tier, heavyBomber, isJet) {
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

// ---------- real payloads (payloadReal.js): explicit stations, weapon pools, missile counts and bomb weight ----------
function resolveRealMissiles(rp, legacy) {
  const irPool = (rp.ir || []).filter((id) => Boolean(MISSILE_TYPES[id]));
  const radPool = (rp.rd || []).filter((id) => Boolean(MISSILE_TYPES[id]));
  const ir = irPool[0] || null, rad = radPool[0] || null;
  return {
    irPool, radPool,
    irMissileType: ir, irMissileCount: ir ? (rp.ni || 0) : 0,
    radarMissileType: rad, radarMissileCount: rad ? (rp.nr || 0) : 0,
    // flares / chaff stay as before (an aircraft that now has missiles but had none gets the era's standard dispenser)
    flares: legacy.flares || ((ir || rad) ? 12 : 0)
  };
}
function resolveRealBombs(rp, roleClass) {
  const st = rp.st || [];
  const pool = (rp.b || []).filter((id) => Boolean(BOMB_TYPES[id]));
  let bombStations = 0, bayStations = 0;
  for (const g of st) {
    if (!g.a || !g.a.includes("b")) continue;
    const n = g.g === "w" ? 2 : g.g === "bay" ? (g.n || 1) : 1;
    bombStations += n; if (g.g === "bay") bayStations += n;
  }
  if (pool.length === 0 || bombStations === 0 || !(rp.kg > 0)) {
    return { bombPool: [], allowCleanBombs: true, defaultBombType: "none", bombCapacityKg: 0, maxBombHardpoints: 0, bombBayFrac: 0,
      bombCount: 0, bombDamage: 0, bombRadius: 0, defaultBombMass: 0, defaultBombDrag: 0 };
  }
  const maxHp = Math.min(bombStations, rp.nb || bombStations);
  const allowCleanBombs = roleClass !== "bomber";
  const defaultBombType = allowCleanBombs ? "none" : pool[0];
  const spec = resolveBombLoadoutSpec({ bombPool: pool, allowCleanBombs, defaultBombType, bombCapacityKg: rp.kg, maxBombHardpoints: maxHp }, defaultBombType);
  return {
    bombPool: pool, allowCleanBombs, defaultBombType,
    bombCapacityKg: rp.kg, maxBombHardpoints: maxHp,
    bombBayFrac: maxHp > 0 ? Math.min(1, bayStations / maxHp) : 0,
    bombCount: spec.count, bombDamage: spec.damage, bombRadius: spec.radius, defaultBombMass: spec.unitMass, defaultBombDrag: spec.unitDrag
  };
}

function resolveNationMissileDefaults(nation, roleClass, tier, cfg) {
  let irPool = Array.isArray(cfg.irPool) ? cfg.irPool.slice() : null;
  let radPool = Array.isArray(cfg.radPool) ? cfg.radPool.slice() : null;
  let irSlots = cfg.irSlots !== undefined ? cfg.irSlots : 0;
  let radSlots = cfg.radSlots !== undefined ? cfg.radSlots : 0;
  let flares = cfg.flares !== undefined ? cfg.flares : 0;

  if (!irPool && !radPool && tier >= 6) {
    const isRu = nation === "ussr";
    const isUk = nation === "britain";
    const isDe = nation === "germany";
    const isJp = nation === "japan";
    const isCn = nation === "china";

    if (tier === 6 && roleClass !== "bomber") {
      irPool = isRu ? ["r3s"] : isCn ? ["pl5b"] : ["aim9b"];
      irSlots = 2;
      flares = 10;
    } else if (tier === 7) {
      irPool = isRu ? ["r3s", "r60"] : isUk ? ["aim9b", "sraam"] : isCn ? ["pl5b"] : ["aim9b", "aim9j"];
      irSlots = 2;
      if (roleClass !== "bomber") {
        radPool = isRu ? ["r24r"] : isUk ? ["skyflash"] : ["aim7e"];
        radSlots = roleClass === "interceptor" ? 4 : 2;
      }
      flares = 24;
    } else if (tier === 8) {
      irPool = isRu ? ["r60", "r60m"] : isUk ? ["aim9j", "sraam"] : isJp ? ["aim9j", "aam3"] : isCn ? ["pl5b"] : ["aim9j", "aim9l"];
      irSlots = roleClass === "bomber" ? 2 : 4;
      if (roleClass !== "bomber") {
        radPool = isRu ? ["r24r", "r27er"] : isUk ? ["skyflash"] : ["aim7e", "aim7m"];
        radSlots = roleClass === "interceptor" ? 4 : 2;
      }
      flares = 36;
    } else if (tier === 9) {
      irPool = isRu ? ["r60m", "r73"] : (isDe || isUk) ? ["aim9l", "irist"] : isJp ? ["aim9l", "aam3"] : isCn ? ["pl5b", "pl10"] : ["aim9l", "aim9x"];
      irSlots = roleClass === "bomber" ? 2 : 4;
      radPool = isRu ? ["r27er", "r77"] : isDe ? ["aim7m", "meteor"] : isUk ? ["skyflash", "meteor"] : isJp ? ["aim7m", "aam4"] : isCn ? ["pl15"] : ["aim7m", "aim120c"];
      radSlots = roleClass === "interceptor" ? 6 : roleClass === "fighter" ? 4 : 2;
      flares = 48;
    } else if (tier >= 10) {
      irPool = isRu ? ["r73"] : (isDe || isUk) ? ["irist"] : isJp ? ["aam3"] : isCn ? ["pl10"] : ["aim9x"];
      irSlots = roleClass === "bomber" ? 2 : 4;
      radPool = isRu ? ["r77"] : (isDe || isUk) ? ["meteor"] : isJp ? ["aam4"] : isCn ? ["pl15"] : ["aim120c"];
      radSlots = roleClass === "interceptor" ? 6 : roleClass === "fighter" ? 4 : 2;
      flares = 64;
    }
  }

  irPool = (irPool || []).filter((id) => Boolean(MISSILE_TYPES[id]));
  radPool = (radPool || []).filter((id) => Boolean(MISSILE_TYPES[id]));

  const defaultIr = irPool.length > 0 ? irPool[0] : null;
  const defaultRadar = radPool.length > 0 ? radPool[0] : null;

  return {
    irPool,
    radPool,
    irMissileType: defaultIr,
    irMissileCount: defaultIr ? irSlots : 0,
    radarMissileType: defaultRadar,
    radarMissileCount: defaultRadar ? radSlots : 0,
    flares
  };
}

/** The world is speed-compressed against real life: 1 real Mach = HA_CONFIG.machSpeed game m/s (real Mach 1 = 340 m/s at ~3 km), i.e. ~0.84 x. Angular rates (turn / roll deg/s) stay REAL. */
// Game-feel allowance on top of the real-performance turn authority: the mouse-aim / fly-by-wire controller lets the pilot use the airframe a little harder than the book instantaneous rate (kept small so the data stays recognisable)
export const AGILITY_FEEL = 1.4;
export const REAL_SPEED_SCALE = HA_CONFIG.machSpeed / 340;

/** Real gun ranges (the map is 1:1 now). Effective range = where the burst still hits reliably and keeps its full punch:
 *  rifle-calibre MGs ~400 m, .50 / 20 mm ~560-700 m, 30 mm and rotary cannon ~800-1000 m. The shell flies on to ~1.7x that with a falling
 *  hit-damage, then it is gone. */
export function gunEffectiveRange(def) {
  const d = def && def.damage ? def.damage : 12;
  return Math.round(Math.max(380, Math.min(1050, 260 + d * 11.5)));
}
export const GUN_MAX_RANGE_K = 1.7;
/** hit-damage multiplier after a bullet has travelled `d` metres (effective range `eff`) */
export function gunDamageFalloff(d, eff) {
  if (d <= eff * 0.6) return 1;
  if (d <= eff) return 1 - 0.4 * (d - eff * 0.6) / (eff * 0.4);
  return Math.max(0.2, 0.6 - 0.4 * (d - eff) / (eff * (GUN_MAX_RANGE_K - 1)));
}
/** Apply a calibrated real-world performance record (generated by tools/realperf/calibrate.mjs) to an aircraft definition. */
export function applyRealPerf(def, ov) {
  if (!def.base0) def.base0 = { maxThrust: def.maxThrust, dragCoeff: def.dragCoeff, pitchRate: def.pitchRate, rollRate: def.rollRate, yawRate: def.yawRate, maxSpeed: def.maxSpeed, mass: def.mass };   // class-table values before calibration (used by tools/realperf)
  def.maxThrust = ov.t; def.dragCoeff = ov.d; def.inducedK = ov.b;
  def.pitchRate = ov.p; def.rollRate = ov.r; def.yawRate = ov.y;
  def.maxSpeed = ov.v; def.diveMaxSpeed = ov.dv;
  def.stallSpeed = ov.s; def.takeoffSpeed = Math.round(ov.s * 1.12 * 100) / 100;
  def.mass = ov.m; def.gLimit = ov.g;
  if (ov.ab !== undefined) def.afterburner = Boolean(ov.ab);
  // real-model profile: glide ratio, engines (count / layout), tail type, fuselage lift
  def.glideLD = ov.ld || 0; def.glideCi = ov.ci || 0; def.engines = ov.ne || 1; def.wingRobust = ov.wr || 1.6; def.engLayout = ov.el || "c"; def.tailType = ov.tl || "c"; def.bodyLift = ov.bl || 0;
  def.real = ov.re ? { vmax: ov.re[0], stallKmh: ov.re[1], turnSust: ov.re[2], turnInst: ov.re[3], roll: ov.re[4], climb: ov.re[5], massKg: ov.re[6], g: ov.re[7] } : null;
  return def;
}

function makeAircraft(cfg) {
  const roleClass = cfg.roleClass || "fighter";
  const tier = cfg.tier || 1;
  const tIdx = clamp(tier - 1, 0, 9);
  const b = CLASS_BASE_STATS[roleClass];
  const isStarter = Boolean(cfg.starter);
  const isPremium = Boolean(cfg.premium);
  const isBomber = roleClass === "bomber";
  const isJet = cfg.isJet !== undefined ? Boolean(cfg.isJet) : tier >= 5;
  const afterburner = cfg.afterburner !== undefined ? Boolean(cfg.afterburner) : (isJet && tier >= 7);

  const defaultShape =
    tier >= 9 ? (isBomber ? "jet_bomber" : "jet_modern") :
    tier >= 7 ? (isBomber ? "jet_bomber" : "jet_supersonic") :
    tier === 6 ? (isBomber ? "jet_bomber" : "jet_swept") :
    tier === 5 ? (isBomber ? "jet_bomber" : "jet_early") :
    tier === 1 ? "biplane" :
    isBomber ? "twin_bomber" : "monoplane";

  const shape = cfg.shape || defaultShape;
  const isHeavyBomber = shape === "heavy_bomber" || shape === "twin_bomber";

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
      : shape === "twin_engine" || shape === "twin_bomber"
        ? [[-0.35, 0.05, 2.5], [0.35, 0.05, 2.5]]
        : tier === 1
          ? [[-0.40, 0.36, 2.1], [0.40, 0.36, 2.1]]
          : [[-1.9, -0.05, 1.3], [1.9, -0.05, 1.3]];

  const gunners = isBomber && !cfg.noGunners
    ? buildGunnersForBomber(tier, isHeavyBomber, isJet)
    : (cfg.gunners || []);

  const realPl = REAL_PAYLOAD[cfg.id] || null;
  const msl = realPl ? resolveRealMissiles(realPl, resolveNationMissileDefaults(cfg.nation, roleClass, tier, cfg)) : resolveNationMissileDefaults(cfg.nation, roleClass, tier, cfg);
  const bombInfo = realPl ? resolveRealBombs(realPl, roleClass) : resolveNationBombDefaults(cfg.nation, roleClass, tier, shape, cfg);

  const stepIdx = cfg.stepIdx || 0;
  const xpCost = isPremium ? 0 : (cfg.xpCost !== undefined ? cfg.xpCost : (TREE_XP_COST[stepIdx] || 175000));
  const price  = isPremium ? 0 : (cfg.price  !== undefined ? cfg.price  : (TREE_PRICE[stepIdx] || 145000));
  const repairCost = isStarter
    ? 0
    : isPremium
      ? (PREMIUM_REPAIR[tier] || 3150)
      : (cfg.repairCost !== undefined ? cfg.repairCost : Math.round((TREE_REPAIR_COST[stepIdx] || 6200) * (isBomber ? 1.15 : 1.0)));

  const xpMult     = Number(((TIER_XP_MULT[tier] || 1) * (isPremium ? 1.85 : 1.0)).toFixed(2));
  const silverMult = Number(((TIER_SILVER_MULT[tier] || 1) * (isPremium ? 1.80 : 1.0)).toFixed(2));

  const eraByTier = {
    1: (shape === "biplane" || shape === "triplane") ? "Interwar / WWI Prop" : "Early Prop",
    2: "Early WWII",
    3: "Mid WWII",
    4: "Late WWII",
    5: "1st-Gen Early Jet",
    6: "Transonic Swept Jet",
    7: "Early Supersonic",
    8: "4th-Gen Jet Fighter",
    9: "4.5-Gen Advanced Jet",
    10: "5th-Gen Stealth Apex"
  };

  const isJetGround = isJet || shape === "twin_engine";

  const _def = {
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
    spoolUp: cfg.spoolUp || (isJet ? (tier === 5 ? 0.32 : tier === 6 ? 0.50 : tier <= 8 ? 0.76 : 1.05) : 0.68),
    turnBleed: cfg.turnBleed || (isJet ? (tier >= 9 ? 0.068 : 0.084) : 0.086),
    realPriceUsd: isPremium ? (PREMIUM_USD[tier] || 29.99) : 0,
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
    bombDropInterval: isJet ? 0.20 : isHeavyBomber ? 0.26 : 0.30,
    gunners,
    ...bombInfo,
    ...msl,
    stationLayout: realPl ? realPl.st : null,
    pros: cfg.pros || (isJet ? "Jet speed & climb • Custom missile/bomb payloads" : isBomber ? "High-altitude airspawn • Custom bomb loadouts" : "Responsive prop agility"),
    cons: cfg.cons || (isJet && tier === 5 ? "Sluggish early turbine spool-up • High stall speed" : isJet ? "High stall speed • Higher repair cost" : "Slower than jet aircraft")
  };
  const _ov = REALPERF[cfg.id];
  if (_ov) applyRealPerf(_def, _ov);
  return _def;
}

function registerNationTree(store, nation, palette, lines, premiums) {
  const tiers = [1, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  for (const roleClass of ["fighter", "interceptor", "bomber"]) {
    const entries = lines[roleClass] || [];
    let prevId = null;
    entries.forEach((e, idx) => {
      const tier = tiers[idx] || 10;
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

// ==================== 1. USA TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
registerNationTree(AIRCRAFT, "usa", {
  fighter: "#54634f", interceptor: "#5d6975", bomber: "#4b5a46", accent: "#dc2626",
  jetBase: "#94a3b8", jetAccent: "#2563eb", premiumBase: "#b8c4d0", premiumAccent: "#f59e0b"
}, {
  fighter: [
    { id: "usa_p26_peashooter", name: "P-26A Peashooter", shape: "monoplane", agiM: 1.05, weaponName: "2x 7.62mm Browning" },
    { id: "usa_f3f2",           name: "F3F-2 Flying Barrel", shape: "biplane", agiM: 1.08, spdM: 0.96, weaponName: "1x 12.7mm + 1x 7.62mm" },
    { id: "p40e_warhawk",       name: "P-40E Warhawk", shape: "monoplane_angular", hpM: 1.15, spdM: 1.02, agiM: 0.92, weaponName: "6x 12.7mm .50 Cal" },
    { id: "usa_f4f_wildcat",    name: "F4F-4 Wildcat", shape: "heavy_monoplane", hpM: 1.18, agiM: 0.98, weaponName: "6x 12.7mm .50 Cal" },
    { id: "usa_f4u1d_corsair",  name: "F4U-1D Corsair", shape: "heavy_monoplane", colorBase: "#243b55", spdM: 1.05, hpM: 1.10, weaponName: "6x 12.7mm M2 .50 Cal" },
    { id: "p51d_mustang",       name: "P-51D Mustang", shape: "monoplane_angular", colorBase: "#cbd5e1", spdM: 1.06, rollM: 1.08, weaponName: "6x 12.7mm M2 Late" },
    { id: "usa_p80a_star",      name: "P-80A Shooting Star", shape: "jet_early", spdM: 0.95, spoolUp: 0.29, weaponName: "6x 12.7mm M2 Browning" },
    { id: "usa_f86f_sabre",     name: "F-86F-25 Sabre", shape: "jet_swept", colorBase: "#cbd5e1", agiM: 1.10, irPool: ["aim9b"], irSlots: 2, flares: 10, weaponName: "6x 12.7mm M3 + AIM-9B" },
    { id: "usa_f4e_phantom",    name: "F-4E Phantom II", shape: "jet_supersonic", colorBase: "#7c858e", hpM: 1.12, agiM: 0.94, irPool: ["aim9b", "aim9j"], irSlots: 4, radPool: ["aim7e"], radSlots: 4, flares: 28, weaponName: "20mm M61 Vulcan + Sidewinder/Sparrow" },
    { id: "usa_fa18c_hornet",   name: "F/A-18C Hornet", shape: "jet_modern", colorBase: "#64748b", colorAccent: "#2563eb", agiM: 1.15, spdM: 0.97, turnBleed: 0.062, irPool: ["aim9j", "aim9l", "aim9x"], irSlots: 4, radPool: ["aim7m", "aim120c"], radSlots: 4, flares: 48, weaponName: "20mm Vulcan + High-AoA Hornet Loadout", role: "4th-Gen High-AoA Carrier Fighter" },
    { id: "usa_f16c_viper",     name: "F-16C Fighting Falcon", shape: "jet_modern", colorBase: "#7c8694", colorAccent: "#eab308", agiM: 1.16, spdM: 1.02, irPool: ["aim9l", "aim9x"], irSlots: 4, radPool: ["aim7m", "aim120c"], radSlots: 4, flares: 54, weaponName: "20mm Vulcan + AIM-9X / AMRAAM", role: "4.5-Gen Lightweight Dogfighter" },
    { id: "usa_f22_raptor",     name: "F-22A Raptor", shape: "jet_modern", colorBase: "#475569", colorAccent: "#94a3b8", spdM: 1.06, agiM: 1.14, irPool: ["aim9x"], irSlots: 4, radPool: ["aim120c"], radSlots: 6, flares: 68, weaponName: "20mm Vulcan + Stealth Internal Bays", role: "5th-Gen Stealth Air Dominance" }
  ],
  interceptor: [
    { id: "usa_p36a_hawk",      name: "P-36A Hawk", shape: "monoplane", spdM: 1.02, weaponName: "1x 12.7mm + 1x 7.62mm" },
    { id: "usa_f2a_buffalo",    name: "F2A-1 Buffalo", shape: "heavy_monoplane", agiM: 1.04, weaponName: "2x 12.7mm Browning" },
    { id: "usa_p39n_airacobra", name: "P-39N Airacobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm M4 + 4x 7.62mm" },
    { id: "usa_p38g_lightning", name: "P-38G Lightning", shape: "twin_engine", groundPitch: 0.02, spdM: 1.04, weaponName: "1x 20mm + 4x 12.7mm" },
    { id: "usa_p63a_kingcobra", name: "P-63A Kingcobra", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.15, spdM: 1.03, weaponName: "1x 37mm M10 + 4x 12.7mm" },
    { id: "p47_thunderbolt",    name: "P-47D Jug", shape: "heavy_monoplane", colorBase: "#717c89", hpM: 1.14, spdM: 1.02, weaponName: "8x 12.7mm .50 Cal HMG" },
    { id: "usa_f84b_thunder",   name: "F-84B Thunderjet", shape: "jet_early", spdM: 1.00, spoolUp: 0.31, weaponName: "6x 12.7mm M3" },
    { id: "usa_f9f8_cougar",    name: "F9F-8 Cougar", shape: "jet_swept", colorBase: "#1e3a5f", irPool: ["aim9b"], irSlots: 4, flares: 12, weaponName: "4x 20mm M3 + 4x AIM-9B" },
    { id: "usa_f104a_star",     name: "F-104A Starfighter", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.09, agiM: 0.84, irPool: ["aim9b", "aim9j"], irSlots: 2, radPool: ["aim7e"], radSlots: 2, flares: 20, weaponName: "20mm M61 + Mach-2 Dart" },
    { id: "usa_f14a_tomcat",    name: "F-14A Tomcat", shape: "jet_supersonic", colorBase: "#94a3b8", colorAccent: "#dc2626", spdM: 1.05, agiM: 1.04, hpM: 1.14, irPool: ["aim9j", "aim9l"], irSlots: 2, radPool: ["aim7e", "aim7m", "aim54a"], radSlots: 6, flares: 52, weaponName: "20mm Vulcan + AIM-54 Phoenix BVR", role: "4th-Gen Variable-Sweep Fleet Defender" },
    { id: "usa_f15c_eagle",     name: "F-15C Eagle", shape: "jet_modern", colorBase: "#7c8899", spdM: 1.07, agiM: 1.06, irPool: ["aim9l", "aim9x"], irSlots: 4, radPool: ["aim7m", "aim120c"], radSlots: 6, flares: 56, weaponName: "20mm Vulcan + 10x Air-to-Air Missiles" },
    { id: "usa_yf23_widow",     name: "YF-23A Black Widow II", shape: "jet_modern", colorBase: "#1e293b", colorAccent: "#64748b", spdM: 1.09, agiM: 1.08, irPool: ["aim9x"], irSlots: 4, radPool: ["aim120c"], radSlots: 6, flares: 68, weaponName: "20mm + Ultra-Fast Stealth Interceptor" }
  ],
  bomber: [
    { id: "usa_sbd3_dauntless", name: "SBD-3 Dauntless", shape: "monoplane", hasFrontGuns: true, bombCapacityKg: 540, weaponName: "2x 12.7mm + Rear Gunner" },
    { id: "usa_tbd1_devastator",name: "TBD-1 Devastator", shape: "monoplane", hasFrontGuns: true, bombCapacityKg: 560, weaponName: "1x 7.62mm + Rear Gunner" },
    { id: "usa_a20g_havoc",     name: "A-20G Havoc", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1100, weaponName: "6x 12.7mm + 2 Turrets" },
    { id: "usa_b25j_mitchell",  name: "B-25J Mitchell", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1500, weaponName: "5x 12.7mm + 2 Turrets" },
    { id: "usa_b17e_fortress",  name: "B-17E Flying Fortress", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.25, bombCapacityKg: 2800, weaponName: "3x .50 Cal Turrets" },
    { id: "usa_b24d_liberator", name: "B-24D Liberator", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.28, bombCapacityKg: 3800, weaponName: "3x Heavy .50 Cal Turrets" },
    { id: "usa_b57a_canberra",  name: "B-57A Canberra", shape: "jet_bomber", hasFrontGuns: false, bombCapacityKg: 2400, weaponName: "Unarmed Early Jet Bomber" },
    { id: "usa_a4b_skyhawk",    name: "A-4B Skyhawk", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.12, bombCapacityKg: 2200, irPool: ["aim9b"], irSlots: 2, flares: 16, weaponName: "2x 20mm + Bombs + AIM-9B" },
    { id: "usa_a10a_warthog",   name: "A-10A Thunderbolt II", shape: "jet_bomber", colorBase: "#4d5d4e", spdM: 0.82, hpM: 1.38, dmgM: 1.45, hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 3600, irPool: ["aim9j", "aim9l"], irSlots: 2, flares: 60, weaponName: "30mm GAU-8 Avenger + Heavy Strike" },
    { id: "usa_f105d_thud",     name: "F-105D Thunderchief", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 3800, irPool: ["aim9j", "aim9l"], irSlots: 2, flares: 36, weaponName: "20mm Vulcan + Supersonic Bomb Run" },
    { id: "usa_f15e_strike",    name: "F-15E Strike Eagle", shape: "jet_modern", colorBase: "#374151", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.05, bombCapacityKg: 5000, irPool: ["aim9l", "aim9x"], irSlots: 2, radPool: ["aim120c"], radSlots: 2, flares: 56, weaponName: "20mm Vulcan + Heavy Bombs + AMRAAM" },
    { id: "usa_b1b_lancer",     name: "B-1B Lancer", shape: "jet_bomber", colorBase: "#334155", hasFrontGuns: false, hpM: 1.35, spdM: 1.06, bombCapacityKg: 7400, flares: 72, weaponName: "Supersonic Strategic Bomb Bays" }
  ]
}, [
  { id: "usa_prem_f3f_galer",  name: "Galer's F3F-2 ★",       tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.12, weaponName: "2x 12.7mm Custom MG" },
  { id: "usa_prem_p40c_tiger", name: "Volunteer Tiger P-40C ★",  tier: 2, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 12.7mm + 4x 7.62mm" },
  { id: "xp50",                name: "XP-50 Skyrocket ★",     tier: 3, roleClass: "interceptor", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x .50 Cal" },
  { id: "usa_prem_btd1",       name: "BTD-1 Destroyer ★",     tier: 4, roleClass: "bomber",      shape: "heavy_monoplane", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1850, weaponName: "2x 20mm AN/M2 + Gunner" },
  { id: "usa_prem_f89b",       name: "F-89B Scorpion ★",      tier: 5, roleClass: "interceptor", shape: "jet_early", hpM: 1.12, weaponName: "6x 20mm T-31 Cannons" },
  { id: "usa_prem_f86f35",     name: "F-86F-35 Skyblazers ★", tier: 6, roleClass: "fighter",     shape: "jet_swept", colorBase: "#e2e8f0", colorAccent: "#ef4444", agiM: 1.10, irPool: ["aim9b"], irSlots: 2, flares: 12, weaponName: "6x 12.7mm M3 + AIM-9B" },
  { id: "usa_prem_f5c",        name: "F-5C Little Tiger ★",   tier: 7, roleClass: "fighter",     shape: "jet_supersonic", agiM: 1.14, irPool: ["aim9j"], irSlots: 2, flares: 30, weaponName: "2x 20mm M39 + AIM-9J" },
  { id: "usa_prem_f14b_iran",  name: "F-14B Bombcat Ace ★",   tier: 8, roleClass: "interceptor", shape: "jet_supersonic", agiM: 1.08, bombCapacityKg: 2400, bombCount: 4, irPool: ["aim9l"], irSlots: 2, radPool: ["aim7m", "aim54a"], radSlots: 6, flares: 56, weaponName: "20mm + Phoenix + Bombs" },
  { id: "usa_prem_f16xl",      name: "F-16XL Cranked-Arrow ★",tier: 9, roleClass: "bomber",      shape: "jet_modern", agiM: 1.14, bombCapacityKg: 4800, irPool: ["aim9x"], irSlots: 2, radPool: ["aim120c"], radSlots: 4, flares: 60, weaponName: "20mm + Heavy Bombs + AMRAAM" },
  { id: "usa_prem_f35a",       name: "F-35A Lightning II ★",  tier: 10, roleClass: "fighter",    shape: "jet_modern", colorBase: "#334155", agiM: 1.12, bombCapacityKg: 2200, bombCount: 4, irPool: ["aim9x"], irSlots: 2, radPool: ["aim120c"], radSlots: 6, flares: 68, weaponName: "25mm + Beast Mode Stealth" }
]);

// ==================== 2. GERMANY TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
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
    { id: "ger_he162_a2",       name: "He 162 A-2 Salamander", shape: "jet_early", spdM: 0.93, hpM: 0.84, spoolUp: 0.28, weaponName: "2x 20mm MG 151" },
    { id: "ger_cl13a_sabre",    name: "CL-13A Sabre Mk.5", shape: "jet_swept", spdM: 1.04, agiM: 1.08, irPool: ["aim9b"], irSlots: 2, flares: 10, weaponName: "6x 12.7mm M3 + AIM-9B" },
    { id: "ger_f4f_phantom",    name: "F-4F Phantom II", shape: "jet_supersonic", hpM: 1.10, irPool: ["aim9b", "aim9j"], irSlots: 4, radPool: ["aim7e"], radSlots: 2, flares: 28, weaponName: "20mm Vulcan + Sidewinder/Sparrow" },
    { id: "ger_mig29a_nva",     name: "MiG-29A (9.12A)", shape: "jet_modern", agiM: 1.14, spdM: 1.02, irPool: ["r60m", "r73"], irSlots: 4, radPool: ["r24r", "r27er"], radSlots: 2, flares: 42, weaponName: "30mm GSh-30-1 + R-73 / R-27ER" },
    { id: "ger_mig29g",         name: "MiG-29G Luftwaffe", shape: "jet_modern", agiM: 1.15, spdM: 1.04, irPool: ["r73", "irist"], irSlots: 4, radPool: ["r27er", "r77"], radSlots: 4, flares: 54, weaponName: "30mm + R-73 / R-77" },
    { id: "ger_ef2000",         name: "Eurofighter Typhoon", shape: "jet_modern", colorBase: "#6b7280", agiM: 1.16, spdM: 1.06, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 64, weaponName: "27mm Mauser + IRIS-T / Meteor" }
  ],
  interceptor: [
    { id: "ger_he112_a0",       name: "He 112 A-0", shape: "monoplane", dmgM: 1.15, weaponName: "1x 20mm MG C/30L" },
    { id: "ger_bf109_b1",       name: "Bf 109 B-1", shape: "monoplane_angular", spdM: 1.04, weaponName: "2x 7.92mm MG 17" },
    { id: "ger_bf110_c7",       name: "Bf 110 C-7", shape: "twin_engine", dmgM: 1.18, hpM: 1.15, weaponName: "2x 20mm + 4x 7.92mm" },
    { id: "ger_me410_a1",       name: "Me 410 A-1", shape: "twin_engine", spdM: 1.05, dmgM: 1.15, weaponName: "2x 20mm + 2x 13mm" },
    { id: "ger_do335_a0",       name: "Do 335 A-0 Pfeil", shape: "heavy_monoplane", groundPitch: 0.02, spdM: 1.08, dmgM: 1.20, weaponName: "1x 30mm + 2x 20mm" },
    { id: "ger_ta152_h1",       name: "Ta 152 H-1", shape: "monoplane_angular", spdM: 1.06, agiM: 1.08, weaponName: "1x 30mm + 2x 20mm" },
    { id: "ger_me262_a1a",      name: "Me 262 A-1a Schwalbe", shape: "jet_early", dmgM: 1.18, spoolUp: 0.30, weaponName: "4x 30mm MK 108" },
    { id: "ger_mig15bis_gdr",   name: "MiG-15bis (NVA)", shape: "jet_swept", dmgM: 1.16, irPool: ["r3s"], irSlots: 2, flares: 10, weaponName: "1x 37mm + 2x 23mm + R-3S" },
    { id: "ger_mig21mf",        name: "MiG-21MF (NVA)", shape: "jet_supersonic", spdM: 1.05, agiM: 1.04, irPool: ["r3s", "r60"], irSlots: 4, radPool: ["r24r"], radSlots: 2, flares: 24, weaponName: "23mm GSh-23 + R-60 / R-24R" },
    { id: "ger_f4f_ice",        name: "F-4F ICE Phantom", shape: "jet_supersonic", colorBase: "#475569", hpM: 1.14, irPool: ["aim9l"], irSlots: 4, radPool: ["aim7m", "aim120c"], radSlots: 4, flares: 44, weaponName: "20mm Vulcan + AIM-120 AMRAAM" },
    { id: "ger_tornado_adv",    name: "Tornado F.3 Luftwaffe", shape: "jet_supersonic", spdM: 1.07, irPool: ["aim9l", "irist"], irSlots: 4, radPool: ["skyflash", "aim120c"], radSlots: 4, flares: 52, weaponName: "27mm Mauser + Skyflash / AMRAAM" },
    { id: "ger_ef2000_tranche4",name: "Typhoon Tranche 4", shape: "jet_modern", colorBase: "#334155", spdM: 1.08, agiM: 1.14, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 64, weaponName: "27mm + 6x Meteor Ramjet BVR" }
  ],
  bomber: [
    { id: "ger_hs123_a1",       name: "Hs 123 A-1", shape: "biplane", hasFrontGuns: true, bombCapacityKg: 450, weaponName: "2x 7.92mm + Rear MG" },
    { id: "ger_ju87_b2",        name: "Ju 87 B-2 Stuka", shape: "monoplane_angular", hasFrontGuns: true, bombCapacityKg: 600, weaponName: "2x 7.92mm + Rear Gunner" },
    { id: "ger_ju87_d5",        name: "Ju 87 D-5", shape: "monoplane_angular", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1050, weaponName: "2x 20mm + Rear Gunner" },
    { id: "ger_he111_h6",       name: "He 111 H-6", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.14, bombCapacityKg: 2050, weaponName: "2x Defensive Turrets" },
    { id: "ger_ju88_a4",        name: "Ju 88 A-4", shape: "twin_bomber", hasFrontGuns: false, spdM: 1.06, bombCapacityKg: 2250, weaponName: "3x Defensive Turrets" },
    { id: "ger_he177_a5",       name: "He 177 A-5 Greif", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCapacityKg: 4050, weaponName: "3x 13mm/20mm Turrets" },
    { id: "ger_ar234_b2",       name: "Ar 234 B-2 Blitz", shape: "jet_bomber", hasFrontGuns: false, bombCapacityKg: 1550, weaponName: "1st-Gen Jet Bomber" },
    { id: "ger_g91_r3",         name: "G.91 R/3 Gina", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1400, weaponName: "2x 30mm DEFA + Bombs" },
    { id: "ger_su22_um3k",      name: "Su-22UM3K (NVA)", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 3200, irPool: ["r60"], irSlots: 2, flares: 28, weaponName: "2x 30mm NR-30 + Bombs + R-60" },
    { id: "ger_alpha_jet",      name: "Alpha Jet A", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.16, bombCapacityKg: 2400, irPool: ["aim9l"], irSlots: 2, flares: 36, weaponName: "27mm Mauser + Agile Strike Load" },
    { id: "ger_tornado_ids",    name: "Tornado IDS ASSTA", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 4800, irPool: ["aim9l", "irist"], irSlots: 2, flares: 54, weaponName: "2x 27mm + Heavy Strike Bombs" },
    { id: "ger_tornado_ecr",    name: "Tornado ECR Strike", shape: "jet_bomber", colorBase: "#374151", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.07, bombCapacityKg: 5600, irPool: ["irist"], irSlots: 2, radPool: ["meteor"], radSlots: 2, flares: 64, weaponName: "2x 27mm + Heavy Bombs + IRIS-T" }
  ]
}, [
  { id: "ger_prem_flegel_109", name: "Flegel's Bf 109A ★",    tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 7.92mm MG 17" },
  { id: "ger_prem_bv238_mini", name: "He 111 H-16 Ace ★",     tier: 2, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 2100, weaponName: "2x Heavy Turrets" },
  { id: "ger_prem_ta154",      name: "Ta 154 A-1 Moskito ★",  tier: 3, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm" },
  { id: "ger_prem_fw190_d13",  name: "Fw 190 D-13 Dora ★",    tier: 4, roleClass: "fighter",     shape: "heavy_monoplane", spdM: 1.06, rollM: 1.20, weaponName: "3x 20mm MG 151/20" },
  { id: "ger_prem_ho229",      name: "Ho 229 V3 Flying Wing ★", tier: 5, roleClass: "fighter",   shape: "jet_early", agiM: 1.15, dmgM: 1.18, weaponName: "2x 30mm MK 103" },
  { id: "ger_prem_seahawk",    name: "Sea Hawk Mk.100 ★",     tier: 6, roleClass: "fighter",     shape: "jet_swept", irPool: ["aim9b"], irSlots: 2, flares: 12, weaponName: "4x 20mm Hispano + AIM-9B" },
  { id: "ger_prem_mig21_lazur",name: "MiG-21bis Lazur-M ★",   tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.06, irPool: ["r60", "r60m"], irSlots: 4, flares: 28, weaponName: "23mm GSh-23 + R-60M" },
  { id: "ger_prem_tornado_mfg",name: "Tornado Marineflieger ★", tier: 8, roleClass: "bomber",    shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 4600, irPool: ["aim9l"], irSlots: 2, flares: 48, weaponName: "2x 27mm + Heavy Bombs" },
  { id: "ger_prem_f4f_kw",     name: "F-4F KWS LV Ace ★",     tier: 9, roleClass: "fighter",     shape: "jet_supersonic", irPool: ["aim9l"], irSlots: 4, radPool: ["aim120c"], radSlots: 4, flares: 52, weaponName: "20mm Vulcan + AMRAAM" },
  { id: "ger_prem_ef_tiger",   name: "Typhoon Ghost Tiger ★", tier: 10, roleClass: "fighter",    shape: "jet_modern", agiM: 1.16, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 68, weaponName: "27mm + IRIS-T / Meteor" }
]);

// ==================== 3. USSR TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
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
    { id: "ussr_yak15",         name: "Yak-15 Feather", shape: "jet_early", spdM: 0.92, agiM: 1.12, spoolUp: 0.28, weaponName: "2x 23mm NS-23" },
    { id: "ussr_mig15bis",      name: "MiG-15bis Fagot", shape: "jet_swept", colorBase: "#cbd5e1", dmgM: 1.16, irPool: ["r3s"], irSlots: 2, flares: 10, weaponName: "1x 37mm + 2x 23mm + R-3S" },
    { id: "ussr_mig21smt",      name: "MiG-21SMT Fishbed", shape: "jet_supersonic", spdM: 1.05, irPool: ["r3s", "r60"], irSlots: 4, radPool: ["r24r"], radSlots: 2, flares: 24, weaponName: "23mm GSh-23 + R-60 / R-24R" },
    { id: "ussr_mig29_913",     name: "MiG-29 (9.13) Fulcrum", shape: "jet_modern", agiM: 1.14, irPool: ["r60m", "r73"], irSlots: 4, radPool: ["r24r", "r27er"], radSlots: 2, flares: 42, weaponName: "30mm GSh-30-1 + R-73 / R-27ER" },
    { id: "ussr_su27sm",        name: "Su-27SM Flanker", shape: "jet_modern", colorBase: "#4f7096", agiM: 1.15, spdM: 1.04, irPool: ["r73"], irSlots: 4, radPool: ["r27er", "r77"], radSlots: 6, flares: 58, weaponName: "30mm + 10x Flanker Missiles" },
    { id: "ussr_su57_felon",    name: "Su-57 Felon", shape: "jet_modern", colorBase: "#3b4959", colorAccent: "#38bdf8", agiM: 1.18, spdM: 1.06, irPool: ["r73"], irSlots: 4, radPool: ["r77"], radSlots: 6, flares: 68, weaponName: "30mm GSh-30-1 + Stealth Bays" }
  ],
  interceptor: [
    { id: "ussr_i153_chaika",   name: "I-153 M-62 Chaika", shape: "biplane", agiM: 1.10, weaponName: "4x 7.62mm ShKAS" },
    { id: "ussr_mig3_15",       name: "MiG-3-15", shape: "monoplane_angular", spdM: 1.08, weaponName: "1x 12.7mm + 2x 7.62mm" },
    { id: "ussr_lagg3_35",      name: "LaGG-3-35", shape: "monoplane", hpM: 1.06, dmgM: 1.05, weaponName: "1x 20mm + 1x 12.7mm" },
    { id: "ussr_pe3_bis",       name: "Pe-3 bis", shape: "twin_engine", hpM: 1.14, weaponName: "1x 20mm + 2x 12.7mm" },
    { id: "ussr_la7",           name: "La-7", shape: "heavy_monoplane", spdM: 1.04, agiM: 1.06, weaponName: "2x 20mm ShVAK" },
    { id: "ussr_i185_m71",      name: "I-185 (M-71)", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.16, weaponName: "3x 20mm ShVAK" },
    { id: "ussr_mig9",          name: "MiG-9 Fargo", shape: "jet_early", dmgM: 1.16, spoolUp: 0.31, weaponName: "1x 37mm + 2x 23mm" },
    { id: "ussr_mig17",         name: "MiG-17 Fresco", shape: "jet_swept", spdM: 1.03, agiM: 1.06, irPool: ["r3s"], irSlots: 2, flares: 10, weaponName: "1x 37mm + 2x 23mm + R-3S" },
    { id: "ussr_mig23mld",      name: "MiG-23MLD Flogger", shape: "jet_supersonic", spdM: 1.08, irPool: ["r60", "r60m"], irSlots: 4, radPool: ["r24r"], radSlots: 2, flares: 32, weaponName: "23mm + R-60M / R-24R" },
    { id: "ussr_mig25pd",       name: "MiG-25PD Foxbat", shape: "jet_supersonic", colorBase: "#94a3b8", spdM: 1.12, agiM: 0.82, irPool: ["r60m"], irSlots: 2, radPool: ["r24r", "r27er"], radSlots: 4, flares: 40, weaponName: "Mach-2.8 High-Altitude Interceptor" },
    { id: "ussr_mig31bm",       name: "MiG-31BM Foxhound", shape: "jet_modern", spdM: 1.10, hpM: 1.16, irPool: ["r73"], irSlots: 2, radPool: ["r27er", "r77"], radSlots: 6, flares: 54, weaponName: "23mm Rotary + 6x Long-Range BVR" },
    { id: "ussr_su35s",         name: "Su-35S Super Flanker", shape: "jet_modern", colorBase: "#334155", spdM: 1.08, agiM: 1.16, irPool: ["r73"], irSlots: 4, radPool: ["r77"], radSlots: 6, flares: 64, weaponName: "30mm + 10x R-73 / R-77-1" }
  ],
  bomber: [
    { id: "ussr_bb1",           name: "BB-1 (Su-2)", shape: "monoplane", hasFrontGuns: true, bombCapacityKg: 550, weaponName: "4x 7.62mm + Rear Gunner" },
    { id: "ussr_sb2m_100",      name: "SB 2M-100", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 650, weaponName: "2x ShKAS Turrets" },
    { id: "ussr_pe2_1",         name: "Pe-2-1 Peshka", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 1100, weaponName: "2x 7.62mm + 2 Turrets" },
    { id: "ussr_il4",           name: "IL-4", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 1900, weaponName: "2x Defensive Turrets" },
    { id: "il2_sturmovik",      name: "IL-2 Sturmovik", shape: "armored_monoplane", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.15, dmgM: 1.22, bombCapacityKg: 1050, weaponName: "2x 23mm VYa + Rear Gunner" },
    { id: "ussr_pe8",           name: "Pe-8", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.30, bombCapacityKg: 4100, weaponName: "3x 20mm/12.7mm Turrets" },
    { id: "ussr_il28",          name: "Il-28 Beagle", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2600, weaponName: "2x 23mm + Rear 23mm Turret" },
    { id: "ussr_su7b",          name: "Su-7B Fitter", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 2100, weaponName: "2x 30mm NR-30 + Bombs" },
    { id: "ussr_su25_frog",     name: "Su-25 Frogfoot", shape: "jet_bomber", colorBase: "#4d5e48", spdM: 0.86, hpM: 1.32, hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 3500, irPool: ["r60", "r60m"], irSlots: 2, flares: 56, weaponName: "30mm Twin-Barrel + R-60M + Bombs" },
    { id: "ussr_su24m",         name: "Su-24M Fencer", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.05, bombCapacityKg: 4400, irPool: ["r60m"], irSlots: 2, flares: 48, weaponName: "23mm Rotary + Heavy Bombs" },
    { id: "ussr_su34_fullback", name: "Su-34 Fullback", shape: "jet_modern", colorBase: "#3b5875", hasFrontGuns: true, forceFrontGuns: true, hpM: 1.20, bombCapacityKg: 5400, irPool: ["r73"], irSlots: 2, radPool: ["r77"], radSlots: 2, flares: 60, weaponName: "30mm + Heavy Bombs + R-77" },
    { id: "ussr_tu160_swan",    name: "Tu-160 Blackjack", shape: "jet_bomber", colorBase: "#e2e8f0", hasFrontGuns: false, hpM: 1.38, spdM: 1.08, bombCapacityKg: 7600, flares: 76, weaponName: "Supersonic Strategic Bomb Bays" }
  ]
}, [
  { id: "ussr_prem_zhukovsky", name: "Zhukovsky's I-153 ★",   tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.14, weaponName: "4x 7.62mm Rapid ShKAS" },
  { id: "ussr_prem_p39k",      name: "P-39K-1 Lend-Lease ★",  tier: 2, roleClass: "interceptor", shape: "monoplane_angular", groundPitch: 0.02, dmgM: 1.18, weaponName: "1x 37mm + 4x 7.62mm" },
  { id: "ussr_prem_be6_b25",   name: "B-25J-30 Soviet ★",     tier: 3, roleClass: "bomber",      shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1900, weaponName: "5x 12.7mm + 2 Turrets" },
  { id: "ussr_prem_yak3_vk107",name: "Yak-3 (VK-107) ★",      tier: 4, roleClass: "fighter",     shape: "monoplane", spdM: 1.06, agiM: 1.12, weaponName: "2x 20mm B-20S" },
  { id: "ussr_prem_su11",      name: "Su-11 Prototype ★",     tier: 5, roleClass: "fighter",     shape: "jet_early", spdM: 1.06, weaponName: "1x 37mm + 2x 23mm" },
  { id: "ussr_prem_mig17as",   name: "MiG-17AS Cuban ★",      tier: 6, roleClass: "fighter",     shape: "jet_swept", agiM: 1.10, irPool: ["r3s"], irSlots: 2, flares: 12, weaponName: "1x 37mm + 2x 23mm + R-3S" },
  { id: "ussr_prem_mig23ml",   name: "MiG-23ML Ace ★",        tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.07, irPool: ["r60m"], irSlots: 4, radPool: ["r24r"], radSlots: 2, flares: 34, weaponName: "23mm + R-60M / R-24R" },
  { id: "ussr_prem_su39",      name: "Su-39 Tank-Buster ★",   tier: 8, roleClass: "bomber",      shape: "jet_bomber", hpM: 1.34, hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 4200, irPool: ["r60m", "r73"], irSlots: 2, flares: 56, weaponName: "30mm + Heavy Bombs + R-73" },
  { id: "ussr_prem_su30sm",    name: "Su-30SM Flanker-H ★",   tier: 9, roleClass: "fighter",     shape: "jet_modern", agiM: 1.16, irPool: ["r73"], irSlots: 4, radPool: ["r77"], radSlots: 6, flares: 62, weaponName: "30mm + R-73 / R-77" },
  { id: "ussr_prem_su47",      name: "Su-47 Berkut ★",         tier: 10, roleClass: "fighter",    shape: "jet_modern", colorBase: "#111827", colorAccent: "#ef4444", agiM: 1.20, irPool: ["r73"], irSlots: 4, radPool: ["r77"], radSlots: 6, flares: 68, weaponName: "30mm + Forward-Swept Stealth" }
]);

// ==================== 4. BRITAIN TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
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
    { id: "uk_meteor_f3",       name: "Meteor F Mk.3", shape: "jet_early", spdM: 0.94, agiM: 1.06, spoolUp: 0.30, weaponName: "4x 20mm Hispano" },
    { id: "uk_hunter_f6",       name: "Hunter F.6", shape: "jet_swept", dmgM: 1.16, irPool: ["aim9b", "sraam"], irSlots: 2, flares: 12, weaponName: "4x 30mm ADEN + SRAAM" },
    { id: "uk_phantom_fgr2",    name: "Phantom FGR.2", shape: "jet_supersonic", hpM: 1.10, irPool: ["aim9j"], irSlots: 4, radPool: ["skyflash"], radSlots: 4, flares: 32, weaponName: "20mm Pod + AIM-9J / Skyflash" },
    { id: "uk_sea_harrier_fa2", name: "Sea Harrier FA.2", shape: "jet_swept", colorBase: "#334155", agiM: 1.14, spdM: 0.94, irPool: ["aim9l"], irSlots: 4, radPool: ["aim120c"], radSlots: 4, flares: 48, weaponName: "2x 30mm ADEN + AMRAAM" },
    { id: "uk_gripen_c",        name: "JAS39C Gripen", shape: "jet_modern", agiM: 1.17, spdM: 1.03, irPool: ["aim9l", "irist"], irSlots: 4, radPool: ["aim120c", "meteor"], radSlots: 4, flares: 58, weaponName: "27mm Mauser + IRIS-T / Meteor" },
    { id: "uk_typhoon_fgr4",    name: "Typhoon FGR.4", shape: "jet_modern", colorBase: "#4b5563", agiM: 1.16, spdM: 1.06, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 66, weaponName: "27mm Mauser + Meteor BVR" }
  ],
  interceptor: [
    { id: "uk_gladiator_mk2",   name: "Gladiator Mk.II", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning" },
    { id: "uk_nimrod_mk2",      name: "Nimrod Mk.II", shape: "biplane", spdM: 1.02, weaponName: "2x 7.7mm Vickers" },
    { id: "uk_beaufighter_6c",  name: "Beaufighter Mk.VIc", shape: "twin_engine", hpM: 1.20, dmgM: 1.20, weaponName: "4x 20mm + 6x 7.7mm" },
    { id: "uk_typhoon_mk1b",    name: "Typhoon Mk.Ib", shape: "heavy_monoplane", spdM: 1.05, dmgM: 1.15, weaponName: "4x 20mm Hispano" },
    { id: "uk_mosquito_fb6",    name: "Mosquito FB Mk.VI", shape: "twin_engine", spdM: 1.04, dmgM: 1.18, weaponName: "4x 20mm + 4x 7.7mm" },
    { id: "uk_tempest_mk5",     name: "Tempest Mk.V", shape: "heavy_monoplane", spdM: 1.06, hpM: 1.08, weaponName: "4x 20mm Hispano Mk.V" },
    { id: "uk_vampire_fb5",     name: "Vampire FB.5", shape: "jet_early", agiM: 1.12, spdM: 0.94, spoolUp: 0.30, weaponName: "4x 20mm Hispano" },
    { id: "uk_swift_f7",        name: "Swift F.7", shape: "jet_swept", spdM: 1.04, irPool: ["aim9b"], irSlots: 2, flares: 10, weaponName: "2x 30mm ADEN + AIM-9B" },
    { id: "uk_lightning_f6",    name: "Lightning F.6", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.09, irPool: ["aim9j", "sraam"], irSlots: 2, radPool: ["skyflash"], radSlots: 2, flares: 24, weaponName: "2x 30mm ADEN + Mach-2 Climb" },
    { id: "uk_tornado_f3",      name: "Tornado F.3 ADV", shape: "jet_supersonic", spdM: 1.06, irPool: ["aim9l"], irSlots: 4, radPool: ["skyflash", "aim120c"], radSlots: 4, flares: 48, weaponName: "27mm Mauser + Skyflash / AMRAAM" },
    { id: "uk_tornado_f3_late", name: "Tornado F.3 CSP", shape: "jet_modern", spdM: 1.07, irPool: ["irist"], irSlots: 4, radPool: ["aim120c", "meteor"], radSlots: 6, flares: 56, weaponName: "27mm + 6x AMRAAM / Meteor" },
    { id: "uk_f35b_raf",        name: "F-35B Lightning (RAF)", shape: "jet_modern", colorBase: "#334155", agiM: 1.13, spdM: 1.02, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 68, weaponName: "25mm + STOVL Stealth Interceptor" }
  ],
  bomber: [
    { id: "uk_swordfish_mk1",   name: "Swordfish Mk.I", shape: "biplane", hasFrontGuns: true, bombCapacityKg: 520, weaponName: "1x 7.7mm + Rear Gunner" },
    { id: "uk_blenheim_mk4",    name: "Blenheim Mk.IV", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 650, weaponName: "1x 7.7mm + Dorsal Turret" },
    { id: "uk_beaufort_mk8",    name: "Beaufort Mk.VIII", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 1100, weaponName: "2x 12.7mm Turrets" },
    { id: "uk_wellington_mk1",  name: "Wellington Mk.Ic", shape: "twin_bomber", hasFrontGuns: false, hpM: 1.16, bombCapacityKg: 2050, weaponName: "2x Defensive Turrets" },
    { id: "uk_halifax_b3",      name: "Halifax B Mk.IIIa", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.22, bombCapacityKg: 3200, weaponName: "3x Quad-MG Turrets" },
    { id: "uk_lancaster_b1",    name: "Lancaster B Mk.I", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.26, bombCapacityKg: 4600, weaponName: "3x Quad-7.7mm Turrets" },
    { id: "uk_canberra_b2",     name: "Canberra B Mk.2", shape: "jet_bomber", hasFrontGuns: false, bombCapacityKg: 2500, weaponName: "Unarmed Early Jet Bomber" },
    { id: "uk_buccaneer_s2",    name: "Buccaneer S.2", shape: "jet_bomber", hasFrontGuns: false, bombCapacityKg: 3200, irPool: ["aim9b"], irSlots: 2, flares: 24, weaponName: "Low-Level Strike Bomber" },
    { id: "uk_jaguar_gr1",      name: "Jaguar GR.1A", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 3000, irPool: ["aim9j"], irSlots: 2, flares: 32, weaponName: "2x 30mm ADEN + Bombs + AIM-9J" },
    { id: "uk_harrier_gr7",     name: "Harrier GR.7", shape: "jet_swept", colorBase: "#3f533e", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.12, bombCapacityKg: 3200, irPool: ["aim9l"], irSlots: 2, flares: 48, weaponName: "2x 25mm ADEN + Heavy Strike" },
    { id: "uk_tornado_gr4",     name: "Tornado GR.4", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.05, bombCapacityKg: 5000, irPool: ["irist"], irSlots: 2, flares: 58, weaponName: "27mm + Paveway Strike Load" },
    { id: "uk_vulcan_b2",       name: "Avro Vulcan B.2", shape: "jet_bomber", colorBase: "#e2e8f0", hasFrontGuns: false, hpM: 1.38, bombCapacityKg: 7400, flares: 72, weaponName: "Heavy Delta-Wing Strategic Bays" }
  ]
}, [
  { id: "uk_prem_tuck_glad",  name: "Tuck's Gladiator ★",     tier: 1, roleClass: "fighter",     shape: "biplane", agiM: 1.12, weaponName: "4x 7.7mm Ace Belt" },
  { id: "uk_prem_boomerang",  name: "Boomerang Mk.I ★",       tier: 2, roleClass: "fighter",     shape: "heavy_monoplane", agiM: 1.08, dmgM: 1.14, weaponName: "2x 20mm + 4x 7.7mm" },
  { id: "uk_prem_wyvern_mb5", name: "Hornet Prototype ★",     tier: 3, roleClass: "interceptor", shape: "twin_engine", spdM: 1.08, weaponName: "4x 20mm Hispano" },
  { id: "uk_prem_spit_14c",   name: "Spitfire Mk.XIVc ★",     tier: 4, roleClass: "fighter",     shape: "monoplane", spdM: 1.05, agiM: 1.12, weaponName: "2x 20mm + 4x 7.7mm" },
  { id: "uk_prem_meteor_reap",name: "Meteor F.8 Reaper ★",    tier: 5, roleClass: "fighter",     shape: "jet_early", spdM: 1.05, bombCapacityKg: 1000, bombCount: 4, weaponName: "4x 20mm Hispano + Bombs" },
  { id: "uk_prem_harrier_gr1",name: "Harrier GR.1 ★",         tier: 6, roleClass: "bomber",      shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2100, irPool: ["sraam"], irSlots: 2, flares: 16, weaponName: "2x 30mm ADEN + SRAAM" },
  { id: "uk_prem_phantom_fg1",name: "Phantom F-4J(UK) ★",     tier: 7, roleClass: "interceptor", shape: "jet_supersonic", irPool: ["aim9j"], irSlots: 4, radPool: ["skyflash"], radSlots: 4, flares: 34, weaponName: "20mm Pod + Skyflash" },
  { id: "uk_prem_bison_cf188",name: "CF-188A Hornet (RCAF) ★",tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.14, irPool: ["aim9l"], irSlots: 4, radPool: ["aim7m"], radSlots: 4, flares: 48, weaponName: "20mm Vulcan + RCAF Hornet" },
  { id: "uk_prem_gripen_uk",  name: "JAS39C Gripen (SAAF) ★", tier: 9, roleClass: "fighter",     shape: "jet_modern", agiM: 1.17, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 4, flares: 60, weaponName: "27mm Mauser + Meteor" },
  { id: "uk_prem_tempest_6",  name: "BAE Tempest FCAS ★",     tier: 10, roleClass: "fighter",    shape: "jet_modern", colorBase: "#1e293b", agiM: 1.18, spdM: 1.08, irPool: ["irist"], irSlots: 4, radPool: ["meteor"], radSlots: 6, flares: 70, weaponName: "27mm + 6th-Gen Stealth" }
]);

// ==================== 5. JAPAN TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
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
    { id: "jpn_kikka",          name: "Kikka Prototype", shape: "jet_early", spdM: 0.92, spoolUp: 0.28, weaponName: "2x 30mm Type 5" },
    { id: "jpn_f86f40",         name: "F-86F-40 Sabre (JASDF)", shape: "jet_swept", agiM: 1.10, irPool: ["aim9b"], irSlots: 2, flares: 10, weaponName: "6x 12.7mm M3 + AIM-9B" },
    { id: "jpn_f4ej_kai",       name: "F-4EJ Phantom II", shape: "jet_supersonic", hpM: 1.10, irPool: ["aim9j"], irSlots: 4, radPool: ["aim7e"], radSlots: 4, flares: 30, weaponName: "20mm Vulcan + Sidewinder/Sparrow" },
    { id: "jpn_f4ej_super",     name: "F-4EJ Kai Super Phantom", shape: "jet_supersonic", colorBase: "#64748b", irPool: ["aim9l", "aam3"], irSlots: 4, radPool: ["aim7m", "aam4"], radSlots: 4, flares: 46, weaponName: "20mm Vulcan + AAM-3 / AAM-4" },
    { id: "jpn_f15j_eagle",     name: "F-15J(M) Eagle", shape: "jet_modern", colorBase: "#7c8999", spdM: 1.06, agiM: 1.10, irPool: ["aam3"], irSlots: 4, radPool: ["aim7m", "aam4"], radSlots: 6, flares: 58, weaponName: "20mm Vulcan + AAM-3 / AAM-4" },
    { id: "jpn_f35a_jasdf",     name: "F-35A Lightning (JASDF)", shape: "jet_modern", colorBase: "#334155", agiM: 1.14, spdM: 1.05, irPool: ["aim9x", "aam3"], irSlots: 4, radPool: ["aam4", "aim120c"], radSlots: 6, flares: 68, weaponName: "25mm + JASDF 5th-Gen Stealth" }
  ],
  interceptor: [
    { id: "jpn_ki27_otsu",      name: "Ki-27 Otsu", shape: "monoplane", agiM: 1.12, weaponName: "2x 7.7mm Type 89" },
    { id: "jpn_ki44_i",         name: "Ki-44-I Shoki", shape: "heavy_monoplane", spdM: 1.06, weaponName: "2x 12.7mm + 2x 7.7mm" },
    { id: "jpn_ki45_tei",       name: "Ki-45 Toryu", shape: "twin_engine", dmgM: 1.20, weaponName: "1x 37mm + 2x 20mm" },
    { id: "jpn_j2m2_raiden",    name: "J2M2 Raiden", shape: "heavy_monoplane", spdM: 1.05, agiM: 1.02, weaponName: "2x 20mm + 2x 7.7mm" },
    { id: "jpn_ki84_ko",        name: "Ki-84 Ko Hayate", shape: "monoplane", spdM: 1.05, agiM: 1.08, weaponName: "2x 20mm + 2x 12.7mm" },
    { id: "jpn_j7w1_shinden",   name: "J7W1 Shinden", shape: "monoplane_angular", groundPitch: 0.02, spdM: 1.08, dmgM: 1.30, weaponName: "4x 30mm Type 5" },
    { id: "jpn_ki200",          name: "Ki-200 Shusui", shape: "jet_early", spdM: 1.04, agiM: 1.14, hpM: 0.80, spoolUp: 0.36, weaponName: "2x 30mm Type 5" },
    { id: "jpn_t2_early",       name: "T-2 Trainer Early", shape: "jet_swept", spdM: 1.06, irPool: ["aim9b"], irSlots: 2, flares: 12, weaponName: "20mm JM61 + AIM-9B" },
    { id: "jpn_f104j",          name: "F-104J Eiko", shape: "jet_supersonic", colorBase: "#cbd5e1", spdM: 1.08, irPool: ["aim9j"], irSlots: 4, flares: 22, weaponName: "20mm Vulcan + 4x AIM-9J" },
    { id: "jpn_f16aj",          name: "F-16AJ Viper", shape: "jet_modern", agiM: 1.15, spdM: 1.03, irPool: ["aim9l", "aam3"], irSlots: 4, radPool: ["aim7m"], radSlots: 2, flares: 46, weaponName: "20mm Vulcan + AAM-3 / Sparrow" },
    { id: "jpn_f15j_kai",       name: "F-15J JSI Super", shape: "jet_modern", spdM: 1.08, agiM: 1.10, irPool: ["aam3"], irSlots: 4, radPool: ["aam4", "aim120c"], radSlots: 6, flares: 60, weaponName: "20mm + 10x AAM-4B / AMRAAM" },
    { id: "jpn_x2_shinshin",    name: "X-2 Shinshin Stealth", shape: "jet_modern", colorBase: "#f8fafc", colorAccent: "#dc2626", agiM: 1.18, spdM: 1.06, irPool: ["aam3"], irSlots: 4, radPool: ["aam4"], radSlots: 6, flares: 68, weaponName: "Thrust-Vectoring Stealth Fighter" }
  ],
  bomber: [
    { id: "jpn_d3a1_val",       name: "D3A1 Val", shape: "monoplane", hasFrontGuns: true, bombCapacityKg: 480, weaponName: "2x 7.7mm + Rear Gunner" },
    { id: "jpn_b5n2_kate",      name: "B5N2 Kate", shape: "monoplane", hasFrontGuns: false, bombCapacityKg: 820, weaponName: "Rear Defensive Gunner" },
    { id: "jpn_b7a2_ryusei",    name: "B7A2 Ryusei", shape: "monoplane", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.15, bombCapacityKg: 850, weaponName: "2x 20mm + Rear Gunner" },
    { id: "jpn_ki49_donryu",    name: "Ki-49-II Donryu", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 1400, weaponName: "2x 20mm/7.7mm Turrets" },
    { id: "jpn_g4m1_betty",     name: "G4M1 Betty", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 1700, weaponName: "3x 20mm/7.7mm Turrets" },
    { id: "jpn_g8n1_renzan",    name: "G8N1 Renzan", shape: "heavy_bomber", hasFrontGuns: false, hpM: 1.24, bombCapacityKg: 3400, weaponName: "3x Twin-20mm Turrets" },
    { id: "jpn_r2y2_v1",        name: "R2Y2 Keiun-Kai V1", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1650, weaponName: "4x 30mm Type 5 + Bombs" },
    { id: "jpn_r2y2_v3",        name: "R2Y2 Keiun-Kai V3", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.04, bombCapacityKg: 1900, weaponName: "4x 30mm + Swept Intake" },
    { id: "jpn_f1_strike",      name: "Mitsubishi F-1", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2600, irPool: ["aim9j"], irSlots: 2, flares: 28, weaponName: "20mm JM61 + Bombs + AIM-9J" },
    { id: "jpn_f2b_kai",        name: "Mitsubishi F-2B", shape: "jet_modern", colorBase: "#1e3a5f", colorAccent: "#60a5fa", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.12, bombCapacityKg: 3400, irPool: ["aim9l", "aam3"], irSlots: 2, radPool: ["aam4"], radSlots: 2, flares: 48, weaponName: "20mm + Bombs + AAM-3" },
    { id: "jpn_f2a_viperzero",  name: "Mitsubishi F-2A Super", shape: "jet_modern", colorBase: "#1e3a5f", colorAccent: "#38bdf8", hasFrontGuns: true, forceFrontGuns: true, agiM: 1.14, bombCapacityKg: 4200, irPool: ["aam3"], irSlots: 2, radPool: ["aam4"], radSlots: 4, flares: 60, weaponName: "20mm + Heavy Bombs + AAM-4" },
    { id: "jpn_gcap_tempest",   name: "GCAP Strike Stealth", shape: "jet_modern", colorBase: "#334155", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 5200, irPool: ["aam3"], irSlots: 2, radPool: ["aam4", "meteor"], radSlots: 4, flares: 68, weaponName: "20mm + Stealth Strike + Meteor" }
  ]
}, [
  { id: "jpn_prem_hagiri_a5m", name: "Hagiri's A5M4 ★",       tier: 1, roleClass: "fighter",     shape: "monoplane", agiM: 1.15, weaponName: "2x 7.7mm Ace MG" },
  { id: "jpn_prem_ki44_ii",    name: "Ki-44-II Otsu ★",       tier: 2, roleClass: "interceptor", shape: "heavy_monoplane", dmgM: 1.24, weaponName: "2x 40mm + 2x 12.7mm" },
  { id: "jpn_prem_a6m5_ko",    name: "A6M5 Ko Zero ★",        tier: 3, roleClass: "fighter",     shape: "monoplane", agiM: 1.16, weaponName: "2x 20mm + 2x 7.7mm" },
  { id: "jpn_prem_ki87",       name: "Ki-87 High-Alt ★",      tier: 4, roleClass: "interceptor", shape: "heavy_monoplane", spdM: 1.07, dmgM: 1.22, weaponName: "2x 30mm + 2x 20mm" },
  { id: "jpn_prem_f86f40_jas", name: "F-86F-40 Blue Impulse ★", tier: 5, roleClass: "fighter",   shape: "jet_early", colorBase: "#f8fafc", colorAccent: "#2563eb", agiM: 1.12, weaponName: "6x 12.7mm M3" },
  { id: "jpn_prem_t2_early",   name: "T-2 CCV Prototype ★",   tier: 6, roleClass: "interceptor", shape: "jet_swept", agiM: 1.12, irPool: ["aim9b"], irSlots: 2, flares: 14, weaponName: "20mm JM61 + AIM-9B" },
  { id: "jpn_prem_f4ej_adtw",  name: "F-4EJ ADTW Test ★",     tier: 7, roleClass: "fighter",     shape: "jet_supersonic", irPool: ["aim9j"], irSlots: 4, radPool: ["aim7e"], radSlots: 4, flares: 34, weaponName: "20mm Vulcan + AIM-9J/7E" },
  { id: "jpn_prem_f2a_adtw",   name: "F-2A ADTW Special ★",   tier: 8, roleClass: "bomber",      shape: "jet_modern", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 3800, irPool: ["aam3"], irSlots: 2, flares: 48, weaponName: "20mm + Bombs + AAM-3" },
  { id: "jpn_prem_f15j_aggr",  name: "F-15DJ Adversary ★",    tier: 9, roleClass: "fighter",     shape: "jet_modern", colorBase: "#1e293b", colorAccent: "#ef4444", agiM: 1.14, irPool: ["aam3"], irSlots: 4, radPool: ["aam4"], radSlots: 6, flares: 60, weaponName: "20mm + AAM-3 / AAM-4" },
  { id: "jpn_prem_f35b_izumo", name: "F-35B JS Izumo ★",      tier: 10, roleClass: "fighter",    shape: "jet_modern", colorBase: "#334155", agiM: 1.15, irPool: ["aim9x"], irSlots: 4, radPool: ["aam4"], radSlots: 6, flares: 70, weaponName: "25mm + Naval Stealth" }
]);

// ==================== 6. CHINA TECH TREE (46 AIRCRAFT • TIERS I–X) ====================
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
    { id: "chn_mig9_plaaf",     name: "MiG-9 (PLAAF)", shape: "jet_early", spdM: 0.96, spoolUp: 0.30, weaponName: "1x 37mm + 2x 23mm" },
    { id: "chn_j5_shenyang",    name: "Shenyang J-5", shape: "jet_swept", agiM: 1.08, irPool: ["pl5b"], irSlots: 2, flares: 10, weaponName: "1x 37mm + 2x 23mm + PL-5B" },
    { id: "chn_j7e",            name: "Chengdu J-7E", shape: "jet_supersonic", agiM: 1.12, spdM: 1.04, irPool: ["pl5b"], irSlots: 4, flares: 28, weaponName: "30mm Type 30 + 4x PL-5B" },
    { id: "chn_j10a_dragon",    name: "Chengdu J-10A Vigorous", shape: "jet_modern", agiM: 1.15, spdM: 1.03, irPool: ["pl5b", "pl10"], irSlots: 4, radPool: ["r77", "pl15"], radSlots: 4, flares: 48, weaponName: "23mm Twin + PL-10 / PL-15" },
    { id: "chn_j10c",           name: "Chengdu J-10C", shape: "jet_modern", colorBase: "#64748b", agiM: 1.16, spdM: 1.05, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 58, weaponName: "23mm + AESA PL-10 / PL-15" },
    { id: "chn_j20_dragon",     name: "Chengdu J-20 Mighty Dragon", shape: "jet_modern", colorBase: "#374151", colorAccent: "#94a3b8", spdM: 1.07, agiM: 1.15, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 68, weaponName: "30mm + Stealth PL-10 / PL-15" }
  ],
  interceptor: [
    { id: "chn_gladiator_i",    name: "Gladiator Mk.I (ROC)", shape: "biplane", agiM: 1.06, weaponName: "4x 7.7mm Browning" },
    { id: "chn_cw21",           name: "CW-21 Demon", shape: "monoplane", spdM: 1.06, agiM: 1.08, weaponName: "2x 12.7mm + 2x 7.62mm" },
    { id: "chn_p43_lancer",     name: "P-43A-1 Lancer", shape: "heavy_monoplane", spdM: 1.04, weaponName: "4x 12.7mm Browning" },
    { id: "chn_ki61_captured",  name: "Ki-61-I (PLAAF)", shape: "monoplane_angular", agiM: 1.04, weaponName: "2x 20mm + 2x 12.7mm" },
    { id: "chn_p38l_roc",       name: "P-38L-1 (ROC)", shape: "twin_engine", groundPitch: 0.02, spdM: 1.05, weaponName: "1x 20mm + 4x 12.7mm" },
    { id: "chn_la9_plaaf",      name: "La-9 (PLAAF)", shape: "heavy_monoplane", spdM: 1.06, dmgM: 1.24, weaponName: "4x 23mm NS-23" },
    { id: "chn_f84g_roc",       name: "F-84G-21 (ROC)", shape: "jet_early", spdM: 1.01, spoolUp: 0.32, weaponName: "6x 12.7mm M3" },
    { id: "chn_j6a",            name: "Shenyang J-6A", shape: "jet_swept", spdM: 1.07, irPool: ["pl5b"], irSlots: 2, flares: 12, weaponName: "3x 30mm NR-30 + PL-5B" },
    { id: "chn_j8b_finback",    name: "Shenyang J-8B Finback", shape: "jet_supersonic", spdM: 1.08, irPool: ["pl5b"], irSlots: 4, radPool: ["r24r"], radSlots: 2, flares: 30, weaponName: "23mm Twin + PL-5B / Radar" },
    { id: "chn_j11a",           name: "Shenyang J-11A Flanker", shape: "jet_modern", spdM: 1.06, agiM: 1.12, irPool: ["r73", "pl10"], irSlots: 4, radPool: ["r27er", "r77"], radSlots: 6, flares: 54, weaponName: "30mm + R-73 / R-77" },
    { id: "chn_j16_red_eagle",  name: "Shenyang J-16", shape: "jet_modern", spdM: 1.07, agiM: 1.13, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 60, weaponName: "30mm + 10x PL-10 / PL-15" },
    { id: "chn_j35a_gyrfalcon", name: "Shenyang J-35A Stealth", shape: "jet_modern", colorBase: "#334155", spdM: 1.08, agiM: 1.16, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 68, weaponName: "30mm + Naval/Air 5th-Gen Stealth" }
  ],
  bomber: [
    { id: "chn_v11_vultee",     name: "V-11G Vultee", shape: "monoplane", hasFrontGuns: true, bombCapacityKg: 540, weaponName: "4x 7.62mm + Rear Gunner" },
    { id: "chn_martin_b10",     name: "Martin 139WC", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 750, weaponName: "2x Defensive Turrets" },
    { id: "chn_sb2m_103",       name: "SB 2M-103U (ROC)", shape: "twin_bomber", hasFrontGuns: false, bombCapacityKg: 1100, weaponName: "2x ShKAS Turrets" },
    { id: "chn_b25j_roc",       name: "B-25J-30 (ROC)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 1550, weaponName: "5x 12.7mm + 2 Turrets" },
    { id: "chn_mosquito_fb",    name: "Mosquito FB.26", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.08, bombCapacityKg: 1650, weaponName: "4x 20mm + 4x 7.7mm" },
    { id: "chn_tu2s_44",        name: "Tu-2S-44 (PLAAF)", shape: "twin_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 2500, weaponName: "2x 20mm + 3 Turrets" },
    { id: "chn_h5_harbin",      name: "Harbin H-5", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2600, weaponName: "2x 23mm + Tail 23mm Turret" },
    { id: "chn_q5_early",       name: "Nanchang Q-5 Early", shape: "jet_swept", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2000, weaponName: "2x 23mm Type 23 + Bombs" },
    { id: "chn_q5l",            name: "Nanchang Q-5L", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, bombCapacityKg: 2800, irPool: ["pl5b"], irSlots: 2, flares: 32, weaponName: "2x 23mm + Bombs + PL-5B" },
    { id: "chn_jh7_early",      name: "Xian JH-7 Leopard", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.04, bombCapacityKg: 3800, irPool: ["pl5b", "pl10"], irSlots: 2, flares: 44, weaponName: "23mm Twin + Heavy Bombs" },
    { id: "chn_jh7a",           name: "Xian JH-7A Flounder", shape: "jet_bomber", hasFrontGuns: true, forceFrontGuns: true, spdM: 1.06, bombCapacityKg: 5000, irPool: ["pl10"], irSlots: 2, radPool: ["pl15"], radSlots: 2, flares: 58, weaponName: "23mm Twin + Heavy Strike Bombs" },
    { id: "chn_h6k_badger",     name: "Xian H-6K Strategic", shape: "jet_bomber", colorBase: "#475569", hasFrontGuns: false, hpM: 1.38, bombCapacityKg: 7200, flares: 72, weaponName: "Heavy Strategic Bomb Bays" }
  ]
}, [
  { id: "chn_prem_h81a2",      name: "H-81A-2 Volunteer Tiger ★", tier: 1, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.06, weaponName: "2x 12.7mm + 4x 7.62mm" },
  { id: "chn_prem_ki45_hei",   name: "Ki-45 Hei (ROC) ★",      tier: 2, roleClass: "interceptor", shape: "twin_engine", dmgM: 1.22, weaponName: "1x 37mm + 1x 20mm" },
  { id: "chn_prem_a6m2_roc",   name: "A6M2 Zero (ROC) ★",      tier: 3, roleClass: "fighter",     shape: "monoplane", agiM: 1.15, weaponName: "2x 20mm + 2x 7.7mm" },
  { id: "chn_prem_p51d20",     name: "P-51D-20 Ace ★",         tier: 4, roleClass: "fighter",     shape: "monoplane_angular", spdM: 1.07, weaponName: "6x 12.7mm M2 Late" },
  { id: "chn_prem_f84g_ace",   name: "F-84G Thunder Tiger ★",  tier: 5, roleClass: "fighter",     shape: "jet_early", colorBase: "#cbd5e1", colorAccent: "#ef4444", spdM: 1.05, weaponName: "6x 12.7mm M3" },
  { id: "chn_prem_shenyang_f5",name: "Shenyang F-5 ★",         tier: 6, roleClass: "fighter",     shape: "jet_swept", agiM: 1.10, irPool: ["pl5b"], irSlots: 2, flares: 12, weaponName: "1x 37mm + 2x 23mm + PL-5B" },
  { id: "chn_prem_j7d",        name: "Chengdu J-7D ★",         tier: 7, roleClass: "interceptor", shape: "jet_supersonic", spdM: 1.06, irPool: ["pl5b"], irSlots: 4, flares: 30, weaponName: "23mm + 4x PL-5B" },
  { id: "chn_prem_jf17",       name: "JF-17 Thunder ★",        tier: 8, roleClass: "fighter",     shape: "jet_modern", agiM: 1.13, irPool: ["pl5b", "pl10"], irSlots: 2, radPool: ["r77", "pl15"], radSlots: 4, flares: 48, weaponName: "23mm + PL-10 / PL-15" },
  { id: "chn_prem_j11b_ace",   name: "Shenyang J-11B Ace ★",   tier: 9, roleClass: "fighter",     shape: "jet_modern", agiM: 1.15, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 60, weaponName: "30mm + PL-10 / PL-15" },
  { id: "chn_prem_j20s_twin",  name: "Chengdu J-20S Twin ★",   tier: 10, roleClass: "fighter",    shape: "jet_modern", colorBase: "#1e293b", agiM: 1.17, irPool: ["pl10"], irSlots: 4, radPool: ["pl15"], radSlots: 6, flares: 70, weaponName: "30mm + Twin-Seat Stealth" }
]);

export const AIRCRAFT_LIST = Object.values(AIRCRAFT);

// ==================== BASE DURABILITY BALANCE ====================
// A base must survive more than the best bomber's best payload can deal to two... i.e. the strongest bomber with its
// strongest payload can wipe out only ~2 bases. Computed from the real data so it stays in step with any edit.
export function computeBestBomberStrike() {
  let best = { total: 0, id: null, bombId: null, count: 0 };
  for (const a of AIRCRAFT_LIST) {
    if (a.roleClass !== "bomber") continue;
    for (const bid of a.bombPool || []) {
      const sp = resolveBombLoadoutSpec(a, bid);
      const total = sp.count * sp.damage;
      if (total > best.total) best = { total, id: a.id, bombId: bid, count: sp.count };
    }
  }
  return best;
}
export const BEST_BOMBER_STRIKE = computeBestBomberStrike();
HA_CONFIG.baseMaxHp = Math.max(1200, Math.round(BEST_BOMBER_STRIKE.total / 2 / 50) * 50);

// Rewrite bomb pros/cons so they quote the real number of hits a base takes at this durability.
(function refreshBombTexts() {
  const bad = /hit|base|obliter|erase|eraser|wipe|flatten|destroy|killer|buster|blockbuster/i;
  for (const b of Object.values(BOMB_TYPES)) {
    const hits = Math.ceil(HA_CONFIG.baseMaxHp / b.damage);
    const keep = (txt) => String(txt || "").split(/\s[•—]\s/).map((x) => x.trim()).filter((x) => x && !bad.test(x));
    const pk = keep(b.pros);
    const ck = keep(b.cons);
    b.baseHits = hits;
    b.pros = [pk[0] || `Blast radius ${b.radius} m`, hits <= 30 ? `${hits} direct hits destroy a base` : `${hits} hits per base`].join(" • ");
    b.cons = [ck[0] || (b.massKg >= 400 ? "Heavy load reduces climb & turn rate until dropped" : b.massKg >= 200 ? "Adds weight & drag until released" : "Small warhead per drop"),
      b.damage < 200 ? "Needs many hits to hurt a base" : null].filter(Boolean).join(" • ");
  }
})();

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
// Spotting range (m) by aircraft — shared by client HUD/visibility and the server's per-team interest management.
export function getSpotRangeForAircraft(acId) {
  const def = AIRCRAFT[acId];
  const tier = def?.tier || 1;
  // x1.5 on the 24.6 km real-world maps (the old values were tuned for a 9.6 km airspace)
  if (tier >= 9) return 6900;
  if (tier >= 7) return 5250;
  if (tier >= 5) return 3830;
  return def?.roleClass === "interceptor" ? 3000 : 2700;
}

// Landing gear that hangs from the wing is torn off together with a broken wing (the model builder folds each leg on its own pivot and
// the client hides a wing-mounted leg when its wing is gone; the server turns it into a forced belly landing). Aircraft listed here keep
// their main gear in the fuselage, so a broken wing does not take the gear with it. (generated: tools/gen_gear_table.mjs)
const GEAR_IN_FUSELAGE = new Set(["usa_f4e_phantom","usa_fa18c_hornet","usa_f16c_viper","usa_f22_raptor","usa_f104a_star","usa_f14a_tomcat","usa_f15c_eagle","usa_yf23_widow","usa_f105d_thud","usa_f15e_strike","usa_prem_f5c","usa_prem_f14b_iran","usa_prem_f16xl","usa_prem_f35a","ger_he162_a2","ger_f4f_phantom","ger_mig29a_nva","ger_mig29g","ger_ef2000","ger_f4f_ice","ger_tornado_adv","ger_ef2000_tranche4","ger_alpha_jet","ger_tornado_ids","ger_tornado_ecr","ger_prem_tornado_mfg","ger_prem_f4f_kw","ger_prem_ef_tiger","ussr_mig29_913","ussr_su27sm","ussr_su57_felon","ussr_mig9","ussr_mig23mld","ussr_mig25pd","ussr_mig31bm","ussr_su35s","ussr_su24m","ussr_su34_fullback","ussr_prem_mig23ml","ussr_prem_su30sm","ussr_prem_su47","uk_phantom_fgr2","uk_sea_harrier_fa2","uk_gripen_c","uk_typhoon_fgr4","uk_tornado_f3","uk_tornado_f3_late","uk_f35b_raf","uk_buccaneer_s2","uk_jaguar_gr1","uk_harrier_gr7","uk_tornado_gr4","uk_prem_harrier_gr1","uk_prem_phantom_fg1","uk_prem_bison_cf188","uk_prem_gripen_uk","uk_prem_tempest_6","jpn_f4ej_kai","jpn_f4ej_super","jpn_f15j_eagle","jpn_f35a_jasdf","jpn_t2_early","jpn_f104j","jpn_f16aj","jpn_f15j_kai","jpn_x2_shinshin","jpn_f1_strike","jpn_f2b_kai","jpn_f2a_viperzero","jpn_gcap_tempest","jpn_prem_t2_early","jpn_prem_f4ej_adtw","jpn_prem_f2a_adtw","jpn_prem_f15j_aggr","jpn_prem_f35b_izumo","chn_mig9_plaaf","chn_j10a_dragon","chn_j10c","chn_j20_dragon","chn_j8b_finback","chn_j11a","chn_j16_red_eagle","chn_j35a_gyrfalcon","chn_jh7_early","chn_jh7a","chn_prem_jf17","chn_prem_j11b_ace","chn_prem_j20s_twin"]);
export function gearMountedOnWing(acId) { return !GEAR_IN_FUSELAGE.has(acId); }

// ==================== GROUND CONTACT: measured wheel height per airframe ====================
// Distance (m) from the aircraft origin down to the lowest point of the extended landing gear at its resting pitch, measured on the real models
// (tools: test/gearh.mjs). The old fixed 1.85 m sank the wheels of big bombers into the runway and left small jets floating.
// GEAR_H = sculpted models (default), GEAR_HB = blocky models (Low quality): the client only shifts the blocky mesh by the difference.
const GEAR_H = {"usa_p26_peashooter":1.61,"usa_f3f2":1.4,"p40e_warhawk":1.64,"usa_f4f_wildcat":1.74,"usa_f4u1d_corsair":1.87,"p51d_mustang":1.66,"usa_p80a_star":1.35,"usa_f86f_sabre":1.48,"usa_f4e_phantom":1.58,"usa_fa18c_hornet":1.62,"usa_f16c_viper":1.6,"usa_f22_raptor":1.68,"usa_p36a_hawk":1.59,"usa_f2a_buffalo":1.79,"usa_p39n_airacobra":1.81,"usa_p38g_lightning":1.94,"usa_p63a_kingcobra":1.81,"p47_thunderbolt":2.22,"usa_f84b_thunder":1.53,"usa_f9f8_cougar":1.46,"usa_f104a_star":1.07,"usa_f14a_tomcat":1.58,"usa_f15c_eagle":1.57,"usa_yf23_widow":1.46,"usa_sbd3_dauntless":1.85,"usa_tbd1_devastator":1.67,"usa_a20g_havoc":2.65,"usa_b25j_mitchell":2.65,"usa_b17e_fortress":3.13,"usa_b24d_liberator":3.11,"usa_b57a_canberra":1.67,"usa_a4b_skyhawk":1.64,"usa_a10a_warthog":1.65,"usa_f105d_thud":1.78,"usa_f15e_strike":1.6,"usa_b1b_lancer":2.33,"usa_prem_f3f_galer":1.4,"usa_prem_p40c_tiger":1.64,"xp50":1.94,"usa_prem_btd1":1.87,"usa_prem_f89b":1.21,"usa_prem_f86f35":1.48,"usa_prem_f5c":1.19,"usa_prem_f14b_iran":1.58,"usa_prem_f16xl":1.73,"usa_prem_f35a":1.6,"fokker_dr1":1.45,"ger_he51_b1":1.45,"bf109_e":1.59,"ger_bf109_f4":1.59,"fw190_a5":1.66,"bf109_g6":1.59,"ger_he162_a2":1.45,"ger_cl13a_sabre":1.48,"ger_f4f_phantom":1.24,"ger_mig29a_nva":1.36,"ger_mig29g":1.81,"ger_ef2000":1.77,"ger_he112_a0":1.64,"ger_bf109_b1":1.59,"ger_bf110_c7":1.97,"ger_me410_a1":1.95,"ger_do335_a0":1.87,"ger_ta152_h1":1.59,"ger_me262_a1a":1.65,"ger_mig15bis_gdr":1.4,"ger_mig21mf":1.17,"ger_f4f_ice":1.58,"ger_tornado_adv":1.51,"ger_ef2000_tranche4":1.77,"ger_hs123_a1":1.45,"ger_ju87_b2":1.96,"ger_ju87_d5":1.96,"ger_he111_h6":2.59,"ger_ju88_a4":2.59,"ger_he177_a5":3.23,"ger_ar234_b2":1.94,"ger_g91_r3":1.73,"ger_su22_um3k":1.52,"ger_alpha_jet":1.6,"ger_tornado_ids":1.59,"ger_tornado_ecr":1.59,"ger_prem_flegel_109":1.59,"ger_prem_bv238_mini":3.13,"ger_prem_ta154":1.95,"ger_prem_fw190_d13":1.66,"ger_prem_ho229":1.54,"ger_prem_seahawk":1.46,"ger_prem_mig21_lazur":1.17,"ger_prem_tornado_mfg":1.59,"ger_prem_f4f_kw":1.49,"ger_prem_ef_tiger":1.77,"ussr_i15_m22":1.45,"ussr_i16_type5":1.52,"yak1":1.59,"ussr_la5":1.64,"ussr_yak9t":1.59,"yak3":1.59,"ussr_yak15":1.65,"ussr_mig15bis":1.4,"ussr_mig21smt":1.17,"ussr_mig29_913":1.36,"ussr_su27sm":1.88,"ussr_su57_felon":1.35,"ussr_i153_chaika":1.4,"ussr_mig3_15":1.64,"ussr_lagg3_35":1.59,"ussr_pe3_bis":1.97,"ussr_la7":1.64,"ussr_i185_m71":1.64,"ussr_mig9":1.22,"ussr_mig17":1.45,"ussr_mig23mld":1.38,"ussr_mig25pd":1.59,"ussr_mig31bm":1.93,"ussr_su35s":1.76,"ussr_bb1":1.73,"ussr_sb2m_100":2.4,"ussr_pe2_1":2.44,"ussr_il4":2.59,"il2_sturmovik":1.99,"ussr_pe8":3.13,"ussr_il28":1.72,"ussr_su7b":1.5,"ussr_su25_frog":1.66,"ussr_su24m":1.42,"ussr_su34_fullback":1.84,"ussr_tu160_swan":2.33,"ussr_prem_zhukovsky":1.45,"ussr_prem_p39k":1.81,"ussr_prem_be6_b25":2.65,"ussr_prem_yak3_vk107":1.59,"ussr_prem_su11":1.65,"ussr_prem_mig17as":1.45,"ussr_prem_mig23ml":1.38,"ussr_prem_su39":1.66,"ussr_prem_su30sm":1.76,"ussr_prem_su47":1.73,"sopwith_camel":1.45,"uk_fury_mk1":1.44,"hurricane_mk2":1.59,"spitfire_mk1":1.59,"uk_spitfire_mk5c":1.59,"spitfire_mk9":1.59,"uk_meteor_f3":1.39,"uk_hunter_f6":1.34,"uk_phantom_fgr2":1.54,"uk_sea_harrier_fa2":1.4,"uk_gripen_c":1.35,"uk_typhoon_fgr4":1.77,"uk_gladiator_mk2":1.44,"uk_nimrod_mk2":1.4,"uk_beaufighter_6c":1.97,"uk_typhoon_mk1b":1.79,"uk_mosquito_fb6":1.97,"uk_tempest_mk5":1.79,"uk_vampire_fb5":1.65,"uk_swift_f7":1.54,"uk_lightning_f6":2.06,"uk_tornado_f3":1.51,"uk_tornado_f3_late":1.51,"uk_f35b_raf":1.57,"uk_swordfish_mk1":1.6,"uk_blenheim_mk4":2.48,"uk_beaufort_mk8":2.48,"uk_wellington_mk1":2.61,"uk_halifax_b3":3.13,"uk_lancaster_b1":3.13,"uk_canberra_b2":1.67,"uk_buccaneer_s2":1.61,"uk_jaguar_gr1":1.56,"uk_harrier_gr7":1.4,"uk_tornado_gr4":1.58,"uk_vulcan_b2":2.15,"uk_prem_tuck_glad":1.44,"uk_prem_boomerang":1.67,"uk_prem_wyvern_mb5":1.97,"uk_prem_spit_14c":1.59,"uk_prem_meteor_reap":1.39,"uk_prem_harrier_gr1":1.4,"uk_prem_phantom_fg1":1.54,"uk_prem_bison_cf188":1.62,"uk_prem_gripen_uk":1.39,"uk_prem_tempest_6":2.11,"jpn_ki10_ii":1.45,"jpn_a5m4":1.61,"a6m2_zero":1.69,"jpn_ki43_iii":1.69,"ki61_hien":1.69,"jpn_n1k2_shiden":2.13,"jpn_kikka":1.65,"jpn_f86f40":1.48,"jpn_f4ej_kai":1.58,"jpn_f4ej_super":1.58,"jpn_f15j_eagle":1.57,"jpn_f35a_jasdf":1.6,"jpn_ki27_otsu":1.61,"jpn_ki44_i":1.69,"jpn_ki45_tei":1.97,"jpn_j2m2_raiden":1.79,"jpn_ki84_ko":1.69,"jpn_j7w1_shinden":1.75,"jpn_ki200":1.65,"jpn_t2_early":1.41,"jpn_f104j":1.07,"jpn_f16aj":1.6,"jpn_f15j_kai":1.56,"jpn_x2_shinshin":1.89,"jpn_d3a1_val":1.8,"jpn_b5n2_kate":1.79,"jpn_b7a2_ryusei":1.79,"jpn_ki49_donryu":2.59,"jpn_g4m1_betty":2.58,"jpn_g8n1_renzan":3.13,"jpn_r2y2_v1":1.72,"jpn_r2y2_v3":1.72,"jpn_f1_strike":1.45,"jpn_f2b_kai":1.66,"jpn_f2a_viperzero":1.66,"jpn_gcap_tempest":2.1,"jpn_prem_hagiri_a5m":1.61,"jpn_prem_ki44_ii":1.69,"jpn_prem_a6m5_ko":1.69,"jpn_prem_ki87":1.79,"jpn_prem_f86f40_jas":1.48,"jpn_prem_t2_early":1.41,"jpn_prem_f4ej_adtw":1.58,"jpn_prem_f2a_adtw":1.66,"jpn_prem_f15j_aggr":1.56,"jpn_prem_f35b_izumo":1.57,"chn_hawk_iii":1.59,"chn_i15bis":1.45,"chn_i16_type10":1.52,"chn_p40e_roc":1.64,"chn_p47d_roc":2.22,"chn_p51k":1.66,"chn_mig9_plaaf":1.22,"chn_j5_shenyang":1.45,"chn_j7e":1.17,"chn_j10a_dragon":1.73,"chn_j10c":1.73,"chn_j20_dragon":1.51,"chn_gladiator_i":1.44,"chn_cw21":1.59,"chn_p43_lancer":1.59,"chn_ki61_captured":1.69,"chn_p38l_roc":1.94,"chn_la9_plaaf":1.64,"chn_f84g_roc":1.53,"chn_j6a":1.17,"chn_j8b_finback":1.79,"chn_j11a":1.88,"chn_j16_red_eagle":1.8,"chn_j35a_gyrfalcon":1.55,"chn_v11_vultee":2.48,"chn_martin_b10":2.48,"chn_sb2m_103":2.4,"chn_b25j_roc":2.65,"chn_mosquito_fb":1.93,"chn_tu2s_44":2.65,"chn_h5_harbin":1.72,"chn_q5_early":1.63,"chn_q5l":1.67,"chn_jh7_early":1.5,"chn_jh7a":1.5,"chn_h6k_badger":2.86,"chn_prem_h81a2":1.66,"chn_prem_ki45_hei":1.97,"chn_prem_a6m2_roc":1.69,"chn_prem_p51d20":1.66,"chn_prem_f84g_ace":1.53,"chn_prem_shenyang_f5":1.45,"chn_prem_j7d":1.17,"chn_prem_jf17":1.31,"chn_prem_j11b_ace":1.8,"chn_prem_j20s_twin":1.51};
const GEAR_HB = {"usa_p26_peashooter":1.85,"usa_f3f2":1.63,"p40e_warhawk":1.95,"usa_f4f_wildcat":2.05,"usa_f4u1d_corsair":2.18,"p51d_mustang":1.97,"usa_p80a_star":1.74,"usa_f86f_sabre":1.74,"usa_f4e_phantom":1.95,"usa_fa18c_hornet":1.75,"usa_f16c_viper":1.75,"usa_f22_raptor":1.75,"usa_p36a_hawk":1.9,"usa_f2a_buffalo":2.05,"usa_p39n_airacobra":1.88,"usa_p38g_lightning":1.99,"usa_p63a_kingcobra":1.88,"p47_thunderbolt":2.44,"usa_f84b_thunder":1.74,"usa_f9f8_cougar":1.74,"usa_f104a_star":1.77,"usa_f14a_tomcat":1.76,"usa_f15c_eagle":1.77,"usa_yf23_widow":1.75,"usa_sbd3_dauntless":2.05,"usa_tbd1_devastator":1.9,"usa_a20g_havoc":2.67,"usa_b25j_mitchell":2.67,"usa_b17e_fortress":3.26,"usa_b24d_liberator":3.05,"usa_b57a_canberra":2.15,"usa_a4b_skyhawk":1.74,"usa_a10a_warthog":1.75,"usa_f105d_thud":1.75,"usa_f15e_strike":1.77,"usa_b1b_lancer":2.43,"usa_prem_f3f_galer":1.63,"usa_prem_p40c_tiger":1.95,"xp50":1.99,"usa_prem_btd1":2.18,"usa_prem_f89b":1.74,"usa_prem_f86f35":1.74,"usa_prem_f5c":1.75,"usa_prem_f14b_iran":1.76,"usa_prem_f16xl":1.72,"usa_prem_f35a":1.77,"fokker_dr1":1.68,"ger_he51_b1":1.68,"bf109_e":1.9,"ger_bf109_f4":1.9,"fw190_a5":1.97,"bf109_g6":1.9,"ger_he162_a2":1.59,"ger_cl13a_sabre":1.74,"ger_f4f_phantom":1.95,"ger_mig29a_nva":1.75,"ger_mig29g":1.75,"ger_ef2000":1.75,"ger_he112_a0":1.95,"ger_bf109_b1":1.9,"ger_bf110_c7":2.24,"ger_me410_a1":2.02,"ger_do335_a0":1.94,"ger_ta152_h1":1.9,"ger_me262_a1a":1.74,"ger_mig15bis_gdr":1.74,"ger_mig21mf":1.75,"ger_f4f_ice":1.95,"ger_tornado_adv":1.72,"ger_ef2000_tranche4":1.75,"ger_hs123_a1":1.68,"ger_ju87_b2":2.2,"ger_ju87_d5":2.2,"ger_he111_h6":2.81,"ger_ju88_a4":2.81,"ger_he177_a5":3.32,"ger_ar234_b2":1.74,"ger_g91_r3":1.74,"ger_su22_um3k":1.72,"ger_alpha_jet":1.74,"ger_tornado_ids":1.72,"ger_tornado_ecr":1.72,"ger_prem_flegel_109":1.9,"ger_prem_bv238_mini":3.26,"ger_prem_ta154":2.02,"ger_prem_fw190_d13":1.97,"ger_prem_ho229":1.63,"ger_prem_seahawk":1.74,"ger_prem_mig21_lazur":1.75,"ger_prem_tornado_mfg":1.72,"ger_prem_f4f_kw":1.95,"ger_prem_ef_tiger":1.75,"ussr_i15_m22":1.68,"ussr_i16_type5":1.75,"yak1":1.9,"ussr_la5":1.95,"ussr_yak9t":1.9,"yak3":1.9,"ussr_yak15":1.74,"ussr_mig15bis":1.74,"ussr_mig21smt":1.75,"ussr_mig29_913":1.75,"ussr_su27sm":1.76,"ussr_su57_felon":1.75,"ussr_i153_chaika":1.63,"ussr_mig3_15":1.95,"ussr_lagg3_35":1.9,"ussr_pe3_bis":2.24,"ussr_la7":1.95,"ussr_i185_m71":1.95,"ussr_mig9":1.74,"ussr_mig17":1.74,"ussr_mig23mld":1.72,"ussr_mig25pd":1.77,"ussr_mig31bm":1.78,"ussr_su35s":1.76,"ussr_bb1":1.75,"ussr_sb2m_100":2.56,"ussr_pe2_1":2.65,"ussr_il4":2.81,"il2_sturmovik":1.9,"ussr_pe8":3.26,"ussr_il28":2.15,"ussr_su7b":1.75,"ussr_su25_frog":1.75,"ussr_su24m":1.72,"ussr_su34_fullback":1.76,"ussr_tu160_swan":2.42,"ussr_prem_zhukovsky":1.68,"ussr_prem_p39k":1.88,"ussr_prem_be6_b25":2.67,"ussr_prem_yak3_vk107":1.9,"ussr_prem_su11":1.74,"ussr_prem_mig17as":1.74,"ussr_prem_mig23ml":1.72,"ussr_prem_su39":1.75,"ussr_prem_su30sm":1.76,"ussr_prem_su47":1.78,"sopwith_camel":1.68,"uk_fury_mk1":1.68,"hurricane_mk2":1.9,"spitfire_mk1":1.9,"uk_spitfire_mk5c":1.9,"spitfire_mk9":1.9,"uk_meteor_f3":1.74,"uk_hunter_f6":1.74,"uk_phantom_fgr2":1.95,"uk_sea_harrier_fa2":1.75,"uk_gripen_c":1.76,"uk_typhoon_fgr4":1.75,"uk_gladiator_mk2":1.68,"uk_nimrod_mk2":1.63,"uk_beaufighter_6c":2.24,"uk_typhoon_mk1b":2.1,"uk_mosquito_fb6":2.24,"uk_tempest_mk5":2.1,"uk_vampire_fb5":1.74,"uk_swift_f7":1.74,"uk_lightning_f6":1.76,"uk_tornado_f3":1.72,"uk_tornado_f3_late":1.72,"uk_f35b_raf":1.77,"uk_swordfish_mk1":1.83,"uk_blenheim_mk4":2.69,"uk_beaufort_mk8":2.69,"uk_wellington_mk1":2.83,"uk_halifax_b3":3.26,"uk_lancaster_b1":3.26,"uk_canberra_b2":2.15,"uk_buccaneer_s2":1.75,"uk_jaguar_gr1":1.75,"uk_harrier_gr7":1.74,"uk_tornado_gr4":1.72,"uk_vulcan_b2":2.61,"uk_prem_tuck_glad":1.68,"uk_prem_boomerang":1.98,"uk_prem_wyvern_mb5":2.24,"uk_prem_spit_14c":1.9,"uk_prem_meteor_reap":1.74,"uk_prem_harrier_gr1":1.74,"uk_prem_phantom_fg1":1.95,"uk_prem_bison_cf188":1.75,"uk_prem_gripen_uk":1.76,"uk_prem_tempest_6":1.77,"jpn_ki10_ii":1.68,"jpn_a5m4":1.85,"a6m2_zero":2,"jpn_ki43_iii":2,"ki61_hien":2,"jpn_n1k2_shiden":2.1,"jpn_kikka":1.74,"jpn_f86f40":1.74,"jpn_f4ej_kai":1.95,"jpn_f4ej_super":1.95,"jpn_f15j_eagle":1.77,"jpn_f35a_jasdf":1.77,"jpn_ki27_otsu":1.85,"jpn_ki44_i":2,"jpn_ki45_tei":2.24,"jpn_j2m2_raiden":2.1,"jpn_ki84_ko":2,"jpn_j7w1_shinden":1.82,"jpn_ki200":1.74,"jpn_t2_early":1.75,"jpn_f104j":1.77,"jpn_f16aj":1.75,"jpn_f15j_kai":1.77,"jpn_x2_shinshin":1.76,"jpn_d3a1_val":1.9,"jpn_b5n2_kate":1.95,"jpn_b7a2_ryusei":2.1,"jpn_ki49_donryu":2.81,"jpn_g4m1_betty":2.79,"jpn_g8n1_renzan":3.26,"jpn_r2y2_v1":2.15,"jpn_r2y2_v3":2.15,"jpn_f1_strike":1.75,"jpn_f2b_kai":1.75,"jpn_f2a_viperzero":1.75,"jpn_gcap_tempest":1.76,"jpn_prem_hagiri_a5m":1.85,"jpn_prem_ki44_ii":2,"jpn_prem_a6m5_ko":2,"jpn_prem_ki87":2.1,"jpn_prem_f86f40_jas":1.74,"jpn_prem_t2_early":1.75,"jpn_prem_f4ej_adtw":1.95,"jpn_prem_f2a_adtw":1.75,"jpn_prem_f15j_aggr":1.77,"jpn_prem_f35b_izumo":1.77,"chn_hawk_iii":1.9,"chn_i15bis":1.68,"chn_i16_type10":1.75,"chn_p40e_roc":1.95,"chn_p47d_roc":2.44,"chn_p51k":1.97,"chn_mig9_plaaf":1.74,"chn_j5_shenyang":1.74,"chn_j7e":1.75,"chn_j10a_dragon":1.77,"chn_j10c":1.77,"chn_j20_dragon":1.75,"chn_gladiator_i":1.68,"chn_cw21":1.9,"chn_p43_lancer":1.9,"chn_ki61_captured":2,"chn_p38l_roc":1.99,"chn_la9_plaaf":1.95,"chn_f84g_roc":1.74,"chn_j6a":1.74,"chn_j8b_finback":1.8,"chn_j11a":1.76,"chn_j16_red_eagle":1.76,"chn_j35a_gyrfalcon":1.76,"chn_v11_vultee":2.69,"chn_martin_b10":2.69,"chn_sb2m_103":2.56,"chn_b25j_roc":2.67,"chn_mosquito_fb":2.08,"chn_tu2s_44":2.67,"chn_h5_harbin":2.15,"chn_q5_early":1.75,"chn_q5l":1.75,"chn_jh7_early":1.75,"chn_jh7a":1.75,"chn_h6k_badger":2.44,"chn_prem_h81a2":1.97,"chn_prem_ki45_hei":2.24,"chn_prem_a6m2_roc":2,"chn_prem_p51d20":1.97,"chn_prem_f84g_ace":1.74,"chn_prem_shenyang_f5":1.74,"chn_prem_j7d":1.75,"chn_prem_jf17":1.76,"chn_prem_j11b_ace":1.76,"chn_prem_j20s_twin":1.75};
const GEAR_GEO = {"usa_p26_peashooter":[1.71,0.4,[[-3.64,0.2],[-3.74,0.43]]],"usa_f3f2":[1.67,1.3,[[-4.15,0.21]]],"p40e_warhawk":[1.74,0.4,[[-4.76,0.2]]],"usa_f4f_wildcat":[1.83,0.4,[[-4.15,0.21]]],"usa_f4u1d_corsair":[1.99,0.5,[[-5.47,0.23]]],"p51d_mustang":[1.74,0.31,[[-4.84,0.05]]],"usa_p80a_star":[1.33,-0.67,[[-6.28,-0.41]]],"usa_f86f_sabre":[1.47,-0.84,[[-6.72,-0.38]]],"usa_f4e_phantom":[1.54,-2.09,[[-8.28,-0.45]]],"usa_fa18c_hornet":[1.59,-1.33,[[-7.26,-0.48],[-7.84,-0.36]]],"usa_f16c_viper":[1.56,-2.13,[[-7.49,-0.45]]],"usa_f22_raptor":[1.62,-2.81,[[-8.58,-0.63],[-9.16,-0.35]]],"usa_p36a_hawk":[1.69,0.4,[[-4.48,0.2]]],"usa_f2a_buffalo":[1.89,0.4,[[-4.15,0.2]]],"usa_p39n_airacobra":[1.81,0.5,[[-4.62,0.02]]],"usa_p38g_lightning":[1.96,0.75,[[-5.7,-0.09],[-6.14,0.19],[-6.8,2.52]]],"usa_p63a_kingcobra":[1.81,0.5,[[-4.95,0.02]]],"p47_thunderbolt":[2.32,0.4,[[-5.47,0.2]]],"usa_f84b_thunder":[1.52,-0.57,[[-6.83,-0.41]]],"usa_f9f8_cougar":[1.44,-0.84,[[-6.83,-0.4]]],"usa_f104a_star":[1.04,-1.08,[[-8.26,-0.37],[-9.08,2.33]]],"usa_f14a_tomcat":[1.53,-2.18,[[-8.4,-1.12],[-9.38,-0.57]]],"usa_f15c_eagle":[1.53,-2.26,[[-9.05,-0.52]]],"usa_yf23_widow":[1.4,-3.12,[[-8.94,-0.21]]],"usa_sbd3_dauntless":[1.97,0.4,[[-0.9,-1.62],[-4.87,0.2]]],"usa_tbd1_devastator":[1.76,0.4,[[-2.14,-1.17],[-5.09,0.2]]],"usa_a20g_havoc":[2.8,0.6,[[-7.75,0.35]]],"usa_b25j_mitchell":[2.8,0.6,[[-9.41,0.5]]],"usa_b17e_fortress":[3.32,0.8,[[-12.72,0.55],[-13.16,0.81]]],"usa_b24d_liberator":[3.3,0.8,[[-11.97,0.85],[-12.63,1.17]]],"usa_b57a_canberra":[1.66,-0.87,[[-9.35,-0.31]]],"usa_a4b_skyhawk":[1.62,-1.11,[[-5.84,-0.33]]],"usa_a10a_warthog":[1.66,0.62,[[-7.7,-0.34]]],"usa_f105d_thud":[1.73,-2.42,[[-9.91,-0.65]]],"usa_f15e_strike":[1.56,-2.26,[[-9.05,-0.52]]],"usa_b1b_lancer":[2.33,-0.1,[[-17.08,-0.34],[-18.88,4.55]]],"usa_prem_f3f_galer":[1.67,1.3,[[-4.15,0.21]]],"usa_prem_p40c_tiger":[1.74,0.4,[[-4.76,0.2]]],"xp50":[1.96,0.75,[[-5.7,-0.09],[-6.14,0.19],[-6.8,2.52]]],"usa_prem_btd1":[1.99,0.5,[[-5.47,0.23]]],"usa_prem_f89b":[1.2,-0.65,[[-6.3,-0.24]]],"usa_prem_f86f35":[1.47,-0.84,[[-6.72,-0.38]]],"usa_prem_f5c":[1.16,-1.46,[[-7.4,-0.3]]],"usa_prem_f14b_iran":[1.53,-2.18,[[-8.4,-1.12],[-9.38,-0.57]]],"usa_prem_f16xl":[1.67,-2.82,[[-8.15,-0.47]]],"usa_prem_f35a":[1.55,-2.56,[[-8.37,-0.53]]],"fokker_dr1":[1.72,1.3,[[-3.48,0.15]]],"ger_he51_b1":[1.72,1.3,[[-3.93,0.15]]],"bf109_e":[1.69,0.4,[[-4.51,0.05]]],"ger_bf109_f4":[1.69,0.4,[[-4.51,0.05]]],"fw190_a5":[1.74,0.31,[[-4.65,0.2],[-4.73,0.47]]],"bf109_g6":[1.69,0.4,[[-4.73,0.05]]],"ger_he162_a2":[1.44,-0.62,[[-4.95,-0.2]]],"ger_cl13a_sabre":[1.47,-0.84,[[-6.72,-0.38]]],"ger_f4f_phantom":[1.2,-2.09,[[-8.28,-0.45]]],"ger_mig29a_nva":[1.33,-1.46,[[-8.28,-0.49]]],"ger_mig29g":[1.78,-1.46,[[-8.28,-0.49]]],"ger_ef2000":[1.72,-2.53,[[-8.47,-0.68],[-9.05,-0.51]]],"ger_he112_a0":[1.74,0.4,[[-4.4,0.05]]],"ger_bf109_b1":[1.69,0.4,[[-4.51,0.05]]],"ger_bf110_c7":[1.99,1,[[-6.27,0.25],[-6.29,0.3]]],"ger_me410_a1":[1.97,1,[[-6.6,0.25],[-6.62,0.3]]],"ger_do335_a0":[1.86,-0.3,[[-5.91,-1.52]]],"ger_ta152_h1":[1.69,0.4,[[-5.08,0.35]]],"ger_me262_a1a":[1.62,-1.25,[[-5.8,0.1],[-6.42,1.8]]],"ger_mig15bis_gdr":[1.39,-0.7,[[-6.39,-0.36]]],"ger_mig21mf":[1.15,-1.16,[[-7.71,-0.43]]],"ger_f4f_ice":[1.54,-2.09,[[-8.28,-0.45]]],"ger_tornado_adv":[1.48,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"ger_ef2000_tranche4":[1.72,-2.53,[[-8.47,-0.68],[-9.05,-0.51]]],"ger_hs123_a1":[1.72,1.3,[[-4.7,0.15]]],"ger_ju87_b2":[2.06,0.4,[[-0.96,-1.7],[-4.95,0.06]]],"ger_ju87_d5":[2.06,0.4,[[-0.96,-1.68],[-6.09,0.57]]],"ger_he111_h6":[2.72,0.5,[[-2.65,-1.81],[-9.07,0.35]]],"ger_ju88_a4":[2.72,0.5,[[-8.19,0.35]]],"ger_he177_a5":[3.42,0.8,[[-12.1,0.7]]],"ger_ar234_b2":[1.94,-0.28,[[-6.27,-0.27]]],"ger_g91_r3":[1.71,-1.08,[[-6.28,-0.34]]],"ger_su22_um3k":[1.48,-1.94,[[-7.81,-0.58],[-8.37,-0.44]]],"ger_alpha_jet":[1.58,-1.14,[[-6.6,-0.67],[-7.18,-0.36]]],"ger_tornado_ids":[1.56,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"ger_tornado_ecr":[1.56,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"ger_prem_flegel_109":[1.69,0.4,[[-4.51,0.05]]],"ger_prem_bv238_mini":[3.32,0.8,[[-9.98,0.64]]],"ger_prem_ta154":[1.97,0.6,[[-6.49,0.25],[-6.51,0.3]]],"ger_prem_fw190_d13":[1.74,0.31,[[-4.98,0.2],[-5.06,0.46]]],"ger_prem_ho229":[1.52,-0.65,[[-4.17,0]]],"ger_prem_seahawk":[1.44,-0.84,[[-6.83,-0.4]]],"ger_prem_mig21_lazur":[1.15,-1.16,[[-7.71,-0.43]]],"ger_prem_tornado_mfg":[1.56,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"ger_prem_f4f_kw":[1.45,-2.09,[[-8.28,-0.45]]],"ger_prem_ef_tiger":[1.72,-2.53,[[-8.47,-0.68],[-9.05,-0.51]]],"ussr_i15_m22":[1.72,1.3,[[-3.93,0.15]]],"ussr_i16_type5":[1.61,0.4,[[-3.37,0.2]]],"yak1":[1.69,0.4,[[-4.27,0.2],[-4.4,0.46]]],"ussr_la5":[1.74,0.4,[[-4.54,0.2]]],"ussr_yak9t":[1.69,0.4,[[-4.49,0.2],[-4.62,0.46]]],"yak3":[1.69,0.4,[[-4.4,0.05]]],"ussr_yak15":[1.62,-1.15,[[-5.73,-0.52]]],"ussr_mig15bis":[1.39,-0.7,[[-6.39,-0.36]]],"ussr_mig21smt":[1.15,-1.16,[[-7.71,-0.43]]],"ussr_mig29_913":[1.33,-1.46,[[-8.28,-0.49]]],"ussr_su27sm":[1.84,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"ussr_su57_felon":[1.3,-2.57,[[-9.27,-0.66]]],"ussr_i153_chaika":[1.67,1.3,[[-4.15,0.21]]],"ussr_mig3_15":[1.74,0.4,[[-4.95,0.05]]],"ussr_lagg3_35":[1.69,0.4,[[-4.62,0.05]]],"ussr_pe3_bis":[1.99,1,[[-5.94,0.25],[-5.96,0.3]]],"ussr_la7":[1.74,0.4,[[-4.54,0.2]]],"ussr_i185_m71":[1.74,0.4,[[-4.87,0.2]]],"ussr_mig9":[1.21,-0.5,[[-6.3,-0.26]]],"ussr_mig17":[1.44,-0.63,[[-6.72,-0.38]]],"ussr_mig23mld":[1.35,-1.56,[[-7.63,-0.81],[-8.59,-0.56]]],"ussr_mig25pd":[1.53,-2.93,[[-9.38,-0.65]]],"ussr_mig31bm":[1.87,-3.11,[[-9.93,-0.69]]],"ussr_su35s":[1.72,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"ussr_bb1":[1.82,0.4,[[-4.62,0.2]]],"ussr_sb2m_100":[2.59,0.8,[[-6.45,0.35],[-6.48,0.4]]],"ussr_pe2_1":[2.62,0.8,[[-6.55,0.35]]],"ussr_il4":[2.72,0.5,[[-7.42,0.35]]],"il2_sturmovik":[2.08,0.4,[[-5.09,0.2]]],"ussr_pe8":[3.32,0.8,[[-11.04,0.64]]],"ussr_il28":[1.72,-0.32,[[-8.8,-0.36]]],"ussr_su7b":[1.46,-2.03,[[-7.7,-0.58],[-8.26,-0.47]]],"ussr_su25_frog":[1.62,-1.56,[[-7.7,-0.2],[-8.85,2.73]]],"ussr_su24m":[1.39,-1.76,[[-8.14,-0.54],[-8.72,-0.41]]],"ussr_su34_fullback":[1.8,-1.9,[[-8.67,-0.48],[-9.68,-0.11]]],"ussr_tu160_swan":[2.33,0.06,[[-19.28,-0.34],[-21.52,5.35]]],"ussr_prem_zhukovsky":[1.72,1.3,[[-3.93,0.15]]],"ussr_prem_p39k":[1.81,0.5,[[-4.62,0.02]]],"ussr_prem_be6_b25":[2.8,0.6,[[-9.41,0.5]]],"ussr_prem_yak3_vk107":[1.69,0.4,[[-4.4,0.05]]],"ussr_prem_su11":[1.62,-1.15,[[-5.73,-0.52]]],"ussr_prem_mig17as":[1.44,-0.63,[[-6.72,-0.38]]],"ussr_prem_mig23ml":[1.35,-1.56,[[-7.63,-0.81],[-8.59,-0.56]]],"ussr_prem_su39":[1.62,-1.56,[[-7.7,-0.2],[-8.85,2.73]]],"ussr_prem_su30sm":[1.72,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"ussr_prem_su47":[1.69,-1.98,[[-8.73,-0.52],[-9.35,-0.11]]],"sopwith_camel":[1.72,1.3,[[-3.93,0.15]]],"uk_fury_mk1":[1.71,1.3,[[-4.15,0.15]]],"hurricane_mk2":[1.69,0.4,[[-4.62,0.05]]],"spitfire_mk1":[1.69,0.4,[[-4.51,0.05],[-4.53,0.11]]],"uk_spitfire_mk5c":[1.69,0.4,[[-4.51,0.05],[-4.53,0.11]]],"spitfire_mk9":[1.69,0.4,[[-4.51,0.05],[-4.53,0.11]]],"uk_meteor_f3":[1.38,-0.5,[[-6.38,-0.23]]],"uk_hunter_f6":[1.33,-0.78,[[-7.16,-0.33]]],"uk_phantom_fgr2":[1.5,-2.09,[[-8.28,-0.45]]],"uk_sea_harrier_fa2":[1.36,-0.15,[[-6.91,-0.35],[-7.04,-0.26]]],"uk_gripen_c":[1.32,-1.81,[[-7.38,-0.41]]],"uk_typhoon_fgr4":[1.72,-2.53,[[-8.47,-0.68],[-9.05,-0.51]]],"uk_gladiator_mk2":[1.71,1.3,[[-4.15,0.15]]],"uk_nimrod_mk2":[1.67,1.3,[[-4.15,0.21]]],"uk_beaufighter_6c":[1.99,1,[[-2.6,-0.95],[-6.59,0.25]]],"uk_typhoon_mk1b":[1.89,0.4,[[-5.28,0.07]]],"uk_mosquito_fb6":[1.99,1,[[-6.6,0.25]]],"uk_tempest_mk5":[1.89,0.4,[[-5.5,0.07]]],"uk_vampire_fb5":[1.62,-1.11,[[-5.51,-0.52]]],"uk_swift_f7":[1.52,-0.72,[[-7.38,-0.38]]],"uk_lightning_f6":[2.03,-1.5,[[-5.76,-1.43],[-8.38,-0.91],[-8.58,-0.85],[-8.82,-0.67],[-9.18,0.03]]],"uk_tornado_f3":[1.48,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"uk_tornado_f3_late":[1.48,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"uk_f35b_raf":[1.52,-2.55,[[-8.15,-0.52]]],"uk_swordfish_mk1":[1.86,1.3,[[-0.95,-1.22],[-4.81,0.15]]],"uk_blenheim_mk4":[2.62,0.6,[[-6.61,0.35]]],"uk_beaufort_mk8":[2.62,0.6,[[-7.26,0.35]]],"uk_wellington_mk1":[2.72,0.4,[[-10.78,0.54]]],"uk_halifax_b3":[3.32,0.8,[[-12.07,0.55],[-12.63,0.77]]],"uk_lancaster_b1":[3.32,0.8,[[-12.07,0.55],[-12.63,0.77]]],"uk_canberra_b2":[1.66,-0.87,[[-9.35,-0.31]]],"uk_buccaneer_s2":[1.57,-2.32,[[-8.8,-0.62],[-9.38,-0.38]]],"uk_jaguar_gr1":[1.53,-1.77,[[-7.48,-0.65],[-8.06,-0.41]]],"uk_harrier_gr7":[1.36,-0.31,[[-6.69,-0.34],[-6.82,-0.26]]],"uk_tornado_gr4":[1.55,-1.29,[[-8.03,-0.57],[-8.61,-0.48],[-10.08,3.45]]],"uk_vulcan_b2":[2.02,-6.71,[[-15.4,-0.46]]],"uk_prem_tuck_glad":[1.71,1.3,[[-4.15,0.15]]],"uk_prem_boomerang":[1.78,0.48,[[-4.43,0.2],[-4.51,0.47]]],"uk_prem_wyvern_mb5":[1.99,0.6,[[-6.2,0.19]]],"uk_prem_spit_14c":[1.69,0.4,[[-4.84,0.05],[-4.96,0.11]]],"uk_prem_meteor_reap":[1.38,-0.5,[[-6.38,-0.23]]],"uk_prem_harrier_gr1":[1.36,-0.31,[[-6.69,-0.34],[-6.82,-0.26]]],"uk_prem_phantom_fg1":[1.5,-2.09,[[-8.28,-0.45]]],"uk_prem_bison_cf188":[1.59,-1.33,[[-7.26,-0.48],[-7.84,-0.36]]],"uk_prem_gripen_uk":[1.36,-1.81,[[-7.38,-0.41]]],"uk_prem_tempest_6":[2.04,-3.06,[[-9.9,-0.7],[-10.48,-0.58]]],"jpn_ki10_ii":[1.72,1.3,[[-3.93,0.15]]],"jpn_a5m4":[1.71,0.4,[[-3.88,0.2],[-3.96,0.43]]],"a6m2_zero":[1.78,0.4,[[-4.49,0.2],[-4.62,0.46]]],"jpn_ki43_iii":[1.78,0.4,[[-4.21,0.2],[-4.29,0.46]]],"ki61_hien":[1.78,0.4,[[-4.95,0.05]]],"jpn_n1k2_shiden":[2.23,0.4,[[-4.97,0.2]]],"jpn_kikka":[1.62,-1.06,[[-4.62,-0.17]]],"jpn_f86f40":[1.47,-0.84,[[-6.72,-0.38]]],"jpn_f4ej_kai":[1.54,-2.09,[[-8.28,-0.45]]],"jpn_f4ej_super":[1.54,-2.09,[[-8.28,-0.45]]],"jpn_f15j_eagle":[1.53,-2.26,[[-9.05,-0.52]]],"jpn_f35a_jasdf":[1.55,-2.56,[[-8.37,-0.53]]],"jpn_ki27_otsu":[1.71,0.4,[[-3.77,0.2],[-3.85,0.43]]],"jpn_ki44_i":[1.78,0.4,[[-4.6,0.2],[-4.73,0.43]]],"jpn_ki45_tei":[1.99,1,[[-5.5,0.25]]],"jpn_j2m2_raiden":[1.89,0.4,[[-5.17,0]]],"jpn_ki84_ko":[1.78,0.4,[[-4.71,0.2],[-4.84,0.47]]],"jpn_j7w1_shinden":[1.76,0.99,[[-4.51,-1.13],[-4.6,-0.9]]],"jpn_ki200":[1.62,-1.06,[[-4.62,-0.17]]],"jpn_t2_early":[1.38,-1.63,[[-7.15,-0.6],[-7.73,-0.36]]],"jpn_f104j":[1.04,-1.08,[[-8.26,-0.37],[-9.08,2.33]]],"jpn_f16aj":[1.56,-2.13,[[-7.49,-0.45]]],"jpn_f15j_kai":[1.52,-2.26,[[-9.05,-0.52]]],"jpn_x2_shinshin":[1.84,-2.21,[[-7.81,-0.7],[-8.39,-0.51]]],"jpn_d3a1_val":[1.91,0.4,[[-0.87,-1.58],[-4.59,0.2]]],"jpn_b5n2_kate":[1.89,0.4,[[-2.12,-1.19],[-4.87,0.2]]],"jpn_b7a2_ryusei":[1.89,0.4,[[-5.37,0.2],[-5.5,0.5]]],"jpn_ki49_donryu":[2.72,0.5,[[-8.6,0.53]]],"jpn_g4m1_betty":[2.72,0.6,[[-9.24,0.54]]],"jpn_g8n1_renzan":[3.32,0.8,[[-14.37,0.55],[-14.75,0.81]]],"jpn_r2y2_v1":[1.72,-0.32,[[-8.8,-0.36]]],"jpn_r2y2_v3":[1.72,-0.32,[[-8.8,-0.36]]],"jpn_f1_strike":[1.42,-1.67,[[-7.37,-0.62],[-7.95,-0.37]]],"jpn_f2b_kai":[1.62,-2.26,[[-7.93,-0.48]]],"jpn_f2a_viperzero":[1.62,-2.26,[[-7.93,-0.48]]],"jpn_gcap_tempest":[2.04,-2.89,[[-9.93,-0.58]]],"jpn_prem_hagiri_a5m":[1.71,0.4,[[-3.88,0.2],[-3.96,0.43]]],"jpn_prem_ki44_ii":[1.78,0.4,[[-4.6,0.2],[-4.73,0.43]]],"jpn_prem_a6m5_ko":[1.78,0.4,[[-4.49,0.2],[-4.62,0.46]]],"jpn_prem_ki87":[1.89,0.4,[[-5.17,0]]],"jpn_prem_f86f40_jas":[1.47,-0.84,[[-6.72,-0.38]]],"jpn_prem_t2_early":[1.38,-1.63,[[-7.15,-0.6],[-7.73,-0.36]]],"jpn_prem_f4ej_adtw":[1.54,-2.09,[[-8.28,-0.45]]],"jpn_prem_f2a_adtw":[1.62,-2.26,[[-7.93,-0.48]]],"jpn_prem_f15j_aggr":[1.52,-2.26,[[-9.05,-0.52]]],"jpn_prem_f35b_izumo":[1.52,-2.55,[[-8.15,-0.52]]],"chn_hawk_iii":[1.69,0.4,[[-4.48,0.2]]],"chn_i15bis":[1.72,1.3,[[-3.93,0.15]]],"chn_i16_type10":[1.61,0.4,[[-3.37,0.2]]],"chn_p40e_roc":[1.74,0.4,[[-4.76,0.2]]],"chn_p47d_roc":[2.32,0.4,[[-5.47,0.2]]],"chn_p51k":[1.74,0.31,[[-4.84,0.05]]],"chn_mig9_plaaf":[1.21,-0.5,[[-6.3,-0.26]]],"chn_j5_shenyang":[1.44,-0.63,[[-6.72,-0.38]]],"chn_j7e":[1.15,-1.16,[[-7.71,-0.43]]],"chn_j10a_dragon":[1.68,-2.23,[[-8.59,-0.53]]],"chn_j10c":[1.68,-2.23,[[-8.59,-0.53]]],"chn_j20_dragon":[1.46,-2.4,[[-9.93,-0.51]]],"chn_gladiator_i":[1.71,1.3,[[-4.15,0.15]]],"chn_cw21":[1.69,0.4,[[-4.48,0.2]]],"chn_p43_lancer":[1.69,0.4,[[-4.48,0.2]]],"chn_ki61_captured":[1.78,0.4,[[-4.95,0.05]]],"chn_p38l_roc":[1.96,0.75,[[-5.7,-0.09],[-6.14,0.19],[-6.8,2.52]]],"chn_la9_plaaf":[1.74,0.4,[[-4.54,0.2]]],"chn_f84g_roc":[1.52,-0.57,[[-6.83,-0.41]]],"chn_j6a":[1.16,-0.85,[[-5.76,-0.8],[-6.74,-0.26]]],"chn_j8b_finback":[1.75,-1.93,[[-11,-0.78],[-11.58,-0.53]]],"chn_j11a":[1.84,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"chn_j16_red_eagle":[1.76,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"chn_j35a_gyrfalcon":[1.5,-2.3,[[-8.83,-0.46]]],"chn_v11_vultee":[2.62,0.6,[[-3.3,-1.53],[-6.83,0.35]]],"chn_martin_b10":[2.62,0.6,[[-3.3,-1.53],[-6.83,0.35]]],"chn_sb2m_103":[2.59,0.8,[[-6.45,0.35],[-6.48,0.4]]],"chn_b25j_roc":[2.8,0.6,[[-9.41,0.5]]],"chn_mosquito_fb":[2.15,1,[[-6.6,0.25]]],"chn_tu2s_44":[2.8,0.6,[[-7.54,0.35]]],"chn_h5_harbin":[1.72,-0.32,[[-8.8,-0.36]]],"chn_q5_early":[1.61,-1.3,[[-7.7,-0.52],[-8.28,-0.33]]],"chn_q5l":[1.64,-1.4,[[-8.25,-0.56],[-8.83,-0.35]]],"chn_jh7_early":[1.46,-2.03,[[-8.8,-0.62],[-9.38,-0.43]]],"chn_jh7a":[1.46,-2.03,[[-8.8,-0.62],[-9.38,-0.43]]],"chn_h6k_badger":[2.75,-5.37,[[-17.6,-0.46]]],"chn_prem_h81a2":[1.74,0.31,[[-4.84,0.05]]],"chn_prem_ki45_hei":[1.99,1,[[-5.5,0.25]]],"chn_prem_a6m2_roc":[1.78,0.4,[[-4.49,0.2],[-4.62,0.46]]],"chn_prem_p51d20":[1.74,0.31,[[-4.84,0.05]]],"chn_prem_f84g_ace":[1.52,-0.57,[[-6.83,-0.41]]],"chn_prem_shenyang_f5":[1.44,-0.63,[[-6.72,-0.38]]],"chn_prem_j7d":[1.15,-1.16,[[-7.71,-0.43]]],"chn_prem_jf17":[1.27,-2.08,[[-7.08,-0.78],[-8.04,-0.46]]],"chn_prem_j11b_ace":[1.76,-1.96,[[-8.3,-0.48],[-9.35,-0.11]]],"chn_prem_j20s_twin":[1.46,-2.4,[[-9.93,-0.51]]]};
// GEAR_GEO[id] = [W, zw, tailPts]: W = depth of the extended wheels below the origin with the airframe level, zw = z of the main wheels
// (nose = +z), tailPts = the rear-lower hull points (z, y relative to the origin) that touch the ground first as the nose comes up.
// (generated by test/gearh4.mjs from the real models; the 16 airframes whose belly hung lower than their wheels got longer legs: GEAR_LEN_FIX in aircraftSpecs2.js)
/** depth (m) of the main wheels below the origin when the nose is pitched up by theta: the airframe pivots about the wheels */
export function gearDepthAt(acId, theta) {
  const g = GEAR_GEO[acId];
  const base = gearWheelH(acId);
  if (!g) return base;
  const gp = (AIRCRAFT[acId] && AIRCRAFT[acId].groundPitch) || 0;
  const d = (t) => g[0] * Math.cos(t) - g[1] * Math.sin(t);
  return base + d(theta) - d(gp);
}
/** lowest point (m, relative to the origin) of the rear hull at nose-up pitch theta */
export function tailLowAt(acId, theta) {
  const g = GEAR_GEO[acId];
  if (!g || !g[2].length) return -1e3;
  const c = Math.cos(theta), s = Math.sin(theta);
  let low = 1e9;
  for (const pt of g[2]) { const h = pt[1] * c + pt[0] * s; if (h < low) low = h; }
  return low;
}
/** the rear hull point that touches first (z, y relative to the origin), or null */
export function tailContactPoint(acId) { const g = GEAR_GEO[acId]; return g && g[2].length ? g[2][0] : null; }
/** lever arm (m) from the main wheels back to the point of the tail that touches first */
export function tailArm(acId) { const g = GEAR_GEO[acId]; return g && g[2].length ? Math.max(1, Math.abs(g[2][0][0] - g[1])) : 4; }
const TAIL_MARGIN = 0.03;
/** largest nose-up pitch (rad) at which the tail still clears the ground. hFn(theta) = height of the origin above the ground at that pitch */
export function tailPitchLimit(acId, hFn, fromPitch) {
  if (!GEAR_GEO[acId]) return 1.4;
  const clearAt = (t) => hFn(t) + tailLowAt(acId, t) - TAIL_MARGIN;
  let lo = Math.max(0, fromPitch);
  if (clearAt(lo) < 0) return lo;
  let hi = lo;
  while (hi < 1.4) { const nx = Math.min(1.4, hi + 0.04); if (clearAt(nx) < 0) { hi = nx; break; } hi = nx; lo = nx; if (nx >= 1.4) return 1.4; }
  for (let k = 0; k < 7; k++) { const mid = (lo + hi) * 0.5; if (clearAt(mid) >= 0) lo = mid; else hi = mid; }
  return lo;
}
export function gearWheelH(acId) { return GEAR_H[acId] || 1.7; }
/** y of the aircraft origin when parked on a runway slab with the struts settled under the aircraft's weight */
export function runwayRestY(acId, rwY) { return rwY + RUNWAY_TOP + gearWheelH(acId) - 0.14; }
/** how far the struts are compressed (m) for a parked / rolling aircraft: the client shortens the visible legs by this much so the tyres stay on the surface */
export function gearCompression(acId, y, groundSurfaceY, gearOut, pitch = 0) {
  const wheelH = gearWheelH(acId);
  const contactH = gearOut ? gearDepthAt(acId, Math.max(-0.3, Math.min(1.2, pitch))) : Math.max(0.6, wheelH * 0.46);
  const smax = gearOut ? Math.max(0.34, 0.26 * wheelH + 0.1) : 0.34;
  return Math.max(0, Math.min(smax, contactH - (y - groundSurfaceY)));
}
export function gearWheelHBlocky(acId) { return GEAR_HB[acId] || GEAR_H[acId] || 1.7; }

// ---------- missile seeker lock cones (half-angle of the circle the target has to be inside to be locked) ----------
// Gameplay-tuned per missile type: old rear-aspect IR heads see a narrow cone, modern all-aspect / high-off-boresight IR missiles and
// the newest radar missiles see a wide one. The HUD draws this exact circle around the nose reticle.
// every cone is scaled by the same factor (the full-size cones covered almost the whole screen)
export const LOCK_CONE_SCALE = 0.5;
export const LOCK_CONE_DEG = {
  aim9b: 14, r3s: 14, ir_early: 16, aim9j: 18, pl5b: 18, ir_mid: 19, r60: 20, r60m: 23, aim9l: 24, ir_modern: 25, sraam: 32, aam3: 30,
  aim9x: 38, pl10: 38, r73: 40, irist: 40,
  aim7e: 22, radar_sarh: 23, r24r: 24, radar_phoenix: 24, aim54a: 24, skyflash: 25, aim7m: 26, r27er: 28,
  radar_modern: 30, aim120c: 32, r77: 32, aam4: 32, meteor: 34, pl15: 34,
  redtop: 16, pl8: 25, aam5: 40, fireflash: 18, r40rd: 22, r33: 24, pl11: 24, pl12: 31
};
for (const [mid, deg] of Object.entries(LOCK_CONE_DEG)) {
  if (MISSILE_TYPES[mid]) MISSILE_TYPES[mid].lockConeCos = Math.cos((deg * LOCK_CONE_SCALE * Math.PI) / 180);
}
