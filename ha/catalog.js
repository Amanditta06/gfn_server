// =========================================================================
// ha/catalog.js — HEAVY AIR Shared Flight Math, WWI/WWII Aircraft Catalog,
// Simple Terrain & Twin Opposite Runways (5v5 • War Thunder Style)
// =========================================================================

export const HA_CONFIG = {
  mapHalfSize: 3200,         // 6.4km x 6.4km airspace
  maxCeiling: 1650,          // Max flight altitude (m)
  teamSize: 5,               // 5 vs 5
  queueDurationSec: 120,     // 2 minutes matchmaking queue before bot backfill
  matchDurationSec: 600,     // 10-minute air battle
  teamTickets: 15,           // Respawn tickets per team (first to 0 loses)
  respawnDelaySec: 5.0,
  runways: {
    blue: { team: "blue", x: 0, z:  2150, heading: Math.PI, length: 460, width: 62, y: 12 }, // Faces North (-Z)
    red:  { team: "red",  x: 0, z: -2150, heading: 0,       length: 460, width: 62, y: 12 }  // Faces South (+Z)
  }
};

// ==================== SIMPLE DETERMINISTIC TERRAIN & TWIN RUNWAYS ====================
function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, z) {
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

export function sampleTerrainHeight(x, z) {
  // Base gentle valley height
  let h = 10 + (noise2D(x * 0.0009 + 4.1, z * 0.0009 - 2.7) - 0.35) * 44
             + (noise2D(x * 0.0024 - 1.3, z * 0.0024 + 5.2) - 0.5) * 16;

  // Mild framing hills near outer borders
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge > 2300) {
    const t = Math.min(1, (edge - 2300) / 900);
    h += t * t * 145;
  }

  // Smoothly flatten both airfield plateaus (Blue at Z=+2150, Red at Z=-2150)
  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 80));
    const dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 90));
    const dist = Math.hypot(dx, dz);
    if (dist < 260) {
      const blend = 1 - dist / 260;
      const smooth = blend * blend * (3 - 2 * blend);
      h = h * (1 - smooth) + rw.y * smooth;
    }
  }

  return Math.max(2, h);
}

// ==================== PURE-JS QUATERNION & 3D FLIGHT MATH (NO GIMBAL LOCK) ====================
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
  // Heading 0 = +Z, Heading PI = -Z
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

// Local frame: +Z = Nose Forward, +Y = Cockpit Up, +X = Left Wing (Right-handed: X x Y = Z)
export function getPlaneBasis(q) {
  const fwd  = quatRotateVec(q, 0, 0, 1);
  const up   = quatRotateVec(q, 0, 1, 0);
  const left = quatRotateVec(q, 1, 0, 0);
  return { fwd, up, left };
}

export function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// ==================== WWI & WWII PROPELLER AIRCRAFT ROSTER ====================
// Speeds in m/s (1 m/s = 3.6 km/h). Realistic relative handling, weight, stall & firepower!
export const AIRCRAFT = {
  sopwith_camel: {
    id: "sopwith_camel",
    name: "Camel F.1",
    era: "WWI Biplane",
    role: "Ultra-Light Dogfighter",
    price: 0,
    shape: "biplane",
    colorBase: "#6b705c",
    colorAccent: "#d4a373",
    // Aerodynamics & Weight
    mass: 660,              // kg — featherlight, instant response, low dive momentum
    maxThrust: 4100,        // N
    maxSpeed: 64,           // ~230 km/h
    diveMaxSpeed: 96,       // ~345 km/h
    stallSpeed: 23,         // ~83 km/h (very forgiving low stall!)
    takeoffSpeed: 26,
    pitchRate: 1.82,        // rad/s — sharpest elevator turn in the game
    rollRate: 2.35,         // rad/s
    yawRate: 0.92,          // rad/s
    liftCoeff: 1.55,        // High biplane lift
    dragCoeff: 0.00125,     // High biplane drag -> bleeds speed quickly
    inertiaLerp: 4.8,       // Snappy velocity alignment (low drift)
    // Durability & Armament
    maxHp: 115,
    weaponName: "2x 7.7mm Vickers MG",
    gunCount: 2,
    gunOffsets: [[-0.42, 0.36, 2.2], [0.42, 0.36, 2.2]],
    damage: 11,
    fireRate: 11.5,         // shots/sec (total volleys/sec)
    muzzleSpeed: 390,
    spread: 0.014,
    ammo: 600,
    pros: "Tightest turn radius • Very low stall speed • Easy runway landing",
    cons: "Slow top speed • Fragile wood & canvas frame • Light MG damage"
  },

  fokker_dr1: {
    id: "fokker_dr1",
    name: "Dr.I Triplane",
    era: "WWI Triplane",
    role: "Vertical Climb & Turn Specialist",
    price: 0,
    shape: "triplane",
    colorBase: "#991b1b",
    colorAccent: "#1f2937",
    mass: 585,              // Lightest frame
    maxThrust: 3950,
    maxSpeed: 61,           // ~220 km/h
    diveMaxSpeed: 90,
    stallSpeed: 21,         // ~76 km/h — lowest stall speed!
    takeoffSpeed: 24,
    pitchRate: 1.95,        // Extreme turn agility
    rollRate: 2.15,
    yawRate: 1.02,
    liftCoeff: 1.72,        // Triple-wing immense lift
    dragCoeff: 0.00138,
    inertiaLerp: 5.1,
    maxHp: 105,
    weaponName: "2x 7.92mm Spandau MG",
    gunCount: 2,
    gunOffsets: [[-0.36, 0.42, 2.0], [0.36, 0.42, 2.0]],
    damage: 13,
    fireRate: 10.5,
    muzzleSpeed: 395,
    spread: 0.015,
    ammo: 550,
    pros: "Unmatched low-speed turn & climb • Almost impossible to stall accidentally",
    cons: "Slowest aircraft in level flight • Weakest armor • Poor dive speed"
  },

  spitfire_mk1: {
    id: "spitfire_mk1",
    name: "Spitfire Mk.I",
    era: "WWII Fighter",
    role: "Balanced Turn & Energy Fighter",
    price: 250,
    shape: "monoplane",
    colorBase: "#4d6b47",
    colorAccent: "#d6c39c",
    mass: 2600,
    maxThrust: 13800,
    maxSpeed: 108,          // ~388 km/h (scaled fun prop combat)
    diveMaxSpeed: 158,
    stallSpeed: 38,         // ~137 km/h
    takeoffSpeed: 42,
    pitchRate: 1.46,
    rollRate: 2.05,
    yawRate: 0.72,
    liftCoeff: 1.24,
    dragCoeff: 0.00072,
    inertiaLerp: 3.3,
    maxHp: 175,
    weaponName: "8x 7.7mm Browning MG",
    gunCount: 4,            // 4 twin-linked streams
    gunOffsets: [[-2.4, 0.0, 1.1], [-1.7, 0.0, 1.2], [1.7, 0.0, 1.2], [2.4, 0.0, 1.1]],
    damage: 14,
    fireRate: 14.0,
    muzzleSpeed: 450,
    spread: 0.016,
    ammo: 900,
    pros: "Great balance of speed & turn • High bullet density • Crisp handling",
    cons: "Wing-mounted MGs lack heavy punch • Stalls hard if yanked vertically"
  },

  bf109_e: {
    id: "bf109_e",
    name: "Bf 109 E-4",
    era: "WWII Interceptor",
    role: "Boom & Zoom Energy Fighter",
    price: 380,
    shape: "monoplane_angular",
    colorBase: "#4b5563",
    colorAccent: "#eab308",
    mass: 2550,
    maxThrust: 15200,
    maxSpeed: 118,          // ~425 km/h
    diveMaxSpeed: 172,
    stallSpeed: 42,         // ~151 km/h — punishes slow turning!
    takeoffSpeed: 46,
    pitchRate: 1.24,
    rollRate: 2.25,
    yawRate: 0.65,
    liftCoeff: 1.10,
    dragCoeff: 0.00062,     // Sleek low drag -> retains energy in climbs/dives
    inertiaLerp: 2.9,
    maxHp: 185,
    weaponName: "2x 20mm Cannon + 2x 7.92mm",
    gunCount: 2,
    gunOffsets: [[-1.5, -0.05, 1.5], [1.5, -0.05, 1.5]],
    damage: 34,
    fireRate: 7.2,
    muzzleSpeed: 470,
    spread: 0.011,
    ammo: 340,
    pros: "Fast climb & dive speed • Deadly 20mm cannons • Excellent energy retention",
    cons: "Wider turn radius • High stall speed • Limited cannon ammo"
  },

  p47_thunderbolt: {
    id: "p47_thunderbolt",
    name: "P-47D Jug",
    era: "WWII Heavy Fighter",
    role: "High-Speed Dive Brawler",
    price: 550,
    shape: "heavy_monoplane",
    colorBase: "#64748b",
    colorAccent: "#dc2626",
    mass: 5600,             // Very heavy -> strong inertia & massive dive momentum!
    maxThrust: 27800,
    maxSpeed: 126,          // ~454 km/h
    diveMaxSpeed: 192,      // Fastest diver
    stallSpeed: 48,         // ~173 km/h — dangerous if slow!
    takeoffSpeed: 52,
    pitchRate: 1.05,
    rollRate: 1.88,
    yawRate: 0.56,
    liftCoeff: 0.96,
    dragCoeff: 0.00056,
    inertiaLerp: 2.05,      // Noticeable heavy drift/inertia in turns
    maxHp: 280,
    weaponName: "8x 12.7mm .50 Cal HMG",
    gunCount: 4,
    gunOffsets: [[-2.6, -0.05, 1.2], [-2.0, -0.05, 1.3], [2.0, -0.05, 1.3], [2.6, -0.05, 1.2]],
    damage: 25,
    fireRate: 11.0,
    muzzleSpeed: 495,
    spread: 0.013,
    ammo: 850,
    pros: "Massive firepower • Tanky 280 HP frame • Unbeatable dive speed",
    cons: "Very heavy inertia • Sluggish low-speed turns • High stall speed"
  },

  il2_sturmovik: {
    id: "il2_sturmovik",
    name: "IL-2 Sturmovik",
    era: "WWII Armored Attacker",
    role: "Flying Tank & Gunship",
    price: 520,
    shape: "armored_monoplane",
    colorBase: "#3f5338",
    colorAccent: "#b91c1c",
    mass: 5200,
    maxThrust: 22400,
    maxSpeed: 98,           // ~353 km/h
    diveMaxSpeed: 146,
    stallSpeed: 44,         // ~158 km/h
    takeoffSpeed: 47,
    pitchRate: 0.98,
    rollRate: 1.42,
    yawRate: 0.54,
    liftCoeff: 1.04,
    dragCoeff: 0.00084,
    inertiaLerp: 2.15,
    maxHp: 350,             // Toughest plane in Heavy Air
    weaponName: "2x 23mm VYa Heavy Cannons",
    gunCount: 2,
    gunOffsets: [[-1.65, -0.1, 1.5], [1.65, -0.1, 1.5]],
    damage: 52,
    fireRate: 5.4,
    muzzleSpeed: 460,
    spread: 0.012,
    ammo: 240,
    pros: "Extreme 350 HP armor • Shreds planes with 23mm cannons • Survives hard forced landings",
    cons: "Heavy & slow to roll/turn • Bleeds energy fast in climbs • High stall risk"
  }
};

export const AIRCRAFT_LIST = Object.values(AIRCRAFT);
