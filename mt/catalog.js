// =========================================================================
// mt/catalog.js — MECHSTRIKE Tactical Catalog, Weight/Inertia & Homing Missiles
// Calm & Strategic Pacing • Articulated Legs • Weight/Energy/Armor Balance
// =========================================================================

export const MT_CONFIG = {
  teamSize: 5,
  maxMechs: 3,
  queueMaxWaitSec: 120,
  matchDurationSec: 1200,
  tdmRespawnCooldownSec: 40,
  sectorCaptureSec: 8.5,
  sectorRadius: 15.5,
  sectorTickPoints: 1,
  killPointsTdm: 1,
  killPointsDom: 2,
  shieldRegenDelaySec: 6.5,
  shieldRegenPerSecPct: 0.10,
  missileLockTimeSec: 1.0,     // 1.0s center-screen lock-on for homing missiles
  missileLockConeRad: 0.24,    // ~13.7° around screen center
  arenaHalfSize: 210,
  gravity: 28.0
};

export const SLOT_RANK = { light: 1, medium: 2, heavy: 3 };
export const SLOT_LABELS = { light: "LIGHT", medium: "MEDIUM", heavy: "HEAVY" };
export const SLOT_COLORS = { light: "#38bdf8", medium: "#facc15", heavy: "#f97316" };

export function canWeaponFitSlot(weaponSize, slotSize) {
  if (!weaponSize || !slotSize) return false;
  return (SLOT_RANK[weaponSize] || 99) <= (SLOT_RANK[slotSize] || 0);
}

// ==================== LEGS (WEIGHT CAPACITY • TACTICAL SPEED • INERTIA) ====================
export const LEGS = {
  legs_strider: {
    id: "legs_strider",
    name: "Strider-X Agile",
    tier: "light",
    role: "Hit & Run",
    maxWeight: 340,
    speed: 22.0,
    accel: 6.2,
    dashSpeed: 40.0,
    jumpVel: 19.5,
    fuelMax: 120,
    armor: 210,
    hp: 300,
    style: "agile",
    color: "#38bdf8",
    cost: 0,
    desc: "Fast, responsive light legs with quick acceleration and agile dashes, but fragile armor."
  },
  legs_vanguard: {
    id: "legs_vanguard",
    name: "Vanguard Mk.II",
    tier: "medium",
    role: "Warrior",
    maxWeight: 520,
    speed: 16.5,
    accel: 4.1,
    dashSpeed: 31.0,
    jumpVel: 17.0,
    fuelMax: 100,
    armor: 380,
    hp: 540,
    style: "balanced",
    color: "#94a3b8",
    cost: 0,
    desc: "Balanced medium bipedal chassis with steady traction, solid plating, and versatile payload."
  },
  legs_titan: {
    id: "legs_titan",
    name: "Titan Siege Legs",
    tier: "heavy",
    role: "Tank",
    maxWeight: 760,
    speed: 11.8,
    accel: 2.5,
    dashSpeed: 22.5,
    jumpVel: 13.5,
    fuelMax: 85,
    armor: 680,
    hp: 940,
    style: "heavy",
    color: "#f97316",
    cost: 0,
    desc: "Heavy hydraulic legs with strong inertia. Slow to accelerate, massive armor and payload."
  },
  legs_hover: {
    id: "legs_hover",
    name: "Valkyrie Hover Thrusters",
    tier: "medium",
    role: "Skirmisher",
    maxWeight: 440,
    speed: 19.5,
    accel: 3.4,
    dashSpeed: 36.0,
    jumpVel: 21.5,
    fuelMax: 135,
    armor: 280,
    hp: 400,
    style: "hover",
    color: "#22d3ee",
    cost: 900,
    desc: "Repulsor-assisted legs with smooth gliding drift and extended booster fuel."
  },
  legs_colossus: {
    id: "legs_colossus",
    name: "Colossus Quad-Fortress",
    tier: "heavy",
    role: "Juggernaut",
    maxWeight: 920,
    speed: 10.2,
    accel: 2.0,
    dashSpeed: 18.5,
    jumpVel: 12.0,
    fuelMax: 80,
    armor: 900,
    hp: 1240,
    style: "quad",
    color: "#eab308",
    cost: 1800,
    desc: "Four-legged walking fortress platform. Heavy momentum, unstoppable frontline firepower."
  }
};

// ==================== TORSOS (CORE + HEAD: ENERGY vs WEIGHT + OPTIONAL TOP SLOT) ====================
export const TORSOS = {
  torso_spectre: {
    id: "torso_spectre",
    name: "Spectre-9 Recon Core",
    tier: "light",
    weight: 70,
    powerOut: 135,
    armor: 140,
    hp: 220,
    topSlot: "medium",
    style: "sleek",
    color: "#f43f5e",
    cost: 0,
    desc: "Featherweight recon core with a dorsal Medium weapon mount."
  },
  torso_vanguard: {
    id: "torso_vanguard",
    name: "Vanguard Strike Core",
    tier: "medium",
    weight: 120,
    powerOut: 165,
    armor: 290,
    hp: 420,
    topSlot: "medium",
    style: "standard",
    color: "#38bdf8",
    cost: 0,
    desc: "Standard cyber reactor core with balanced armor and a dorsal Medium hardpoint."
  },
  torso_bastion: {
    id: "torso_bastion",
    name: "Bastion Heavy Reactor",
    tier: "heavy",
    weight: 190,
    powerOut: 210,
    armor: 520,
    hp: 700,
    topSlot: "heavy",
    style: "armored",
    color: "#f97316",
    cost: 0,
    desc: "Heavily plated reactor torso providing high energy output and a Heavy dorsal mount."
  },
  torso_aegis: {
    id: "torso_aegis",
    name: "Aegis Shield Core",
    tier: "medium",
    weight: 155,
    powerOut: 195,
    armor: 620,
    hp: 580,
    topSlot: null,
    style: "shielded",
    color: "#22c55e",
    cost: 1050,
    desc: "Sacrifices the top weapon hardpoint for reinforced energy shields and armor plating."
  },
  torso_nova: {
    id: "torso_nova",
    name: "Nova Overdrive Core",
    tier: "heavy",
    weight: 225,
    powerOut: 265,
    armor: 460,
    hp: 640,
    topSlot: "heavy",
    style: "reactor",
    color: "#c084fc",
    cost: 2100,
    desc: "Experimental fusion core delivering extreme energy output for full 5-weapon builds."
  }
};

// ==================== SHOULDERS / ARMS (1-2 WEAPON HARDPOINTS EACH) ====================
export const SHOULDERS = {
  sh_viper: {
    id: "sh_viper",
    name: "Viper Twin-Light Pod",
    tier: "light",
    weight: 45,
    powerUse: 12,
    armor: 80,
    hp: 120,
    slots: ["light", "light"],
    style: "sleek",
    color: "#f43f5e",
    cost: 0,
    desc: "Ultra-lightweight shoulder housing 2 Light weapon hardpoints for rapid-fire builds."
  },
  sh_striker: {
    id: "sh_striker",
    name: "Striker Tactical Arm",
    tier: "medium",
    weight: 80,
    powerUse: 18,
    armor: 165,
    hp: 240,
    slots: ["medium", "light"],
    style: "angled",
    color: "#38bdf8",
    cost: 0,
    desc: "Versatile medium shoulder mounting 1 Medium and 1 Light weapon."
  },
  sh_bulwark: {
    id: "sh_bulwark",
    name: "Bulwark Heavy Pauldron",
    tier: "heavy",
    weight: 135,
    powerUse: 25,
    armor: 310,
    hp: 410,
    slots: ["heavy", "light"],
    style: "heavy",
    color: "#f97316",
    cost: 0,
    desc: "Armored assault shoulder supporting 1 Heavy cannon plus 1 Light auxiliary weapon."
  },
  sh_twin_med: {
    id: "sh_twin_med",
    name: "Valkyrie Dual-Medium",
    tier: "medium",
    weight: 105,
    powerUse: 24,
    armor: 210,
    hp: 290,
    slots: ["medium", "medium"],
    style: "twin",
    color: "#a855f7",
    cost: 950,
    desc: "Dual-rack medium shoulder carrying 2 Medium weapons simultaneously."
  },
  sh_juggernaut: {
    id: "sh_juggernaut",
    name: "Juggernaut Riot Shield",
    tier: "heavy",
    weight: 145,
    powerUse: 20,
    armor: 450,
    hp: 520,
    slots: ["heavy"],
    style: "shield",
    color: "#22c55e",
    cost: 1250,
    desc: "Single Heavy weapon mount paired with massive directional blast plating."
  },
  sh_annihilator: {
    id: "sh_annihilator",
    name: "Annihilator Dual-Heavy",
    tier: "heavy",
    weight: 185,
    powerUse: 34,
    armor: 350,
    hp: 460,
    slots: ["heavy", "heavy"],
    style: "heavy",
    color: "#eab308",
    cost: 2300,
    desc: "Apex siege shoulder capable of mounting 2 Heavy weapons. Extreme weight and energy draw."
  }
};

// ==================== WEAPONS (LIGHT / MEDIUM / HEAVY + BALANCED HOMING MISSILES) ====================
export const WEAPONS = {
  // LIGHT
  wpn_pulse_smg: {
    id: "wpn_pulse_smg",
    name: "Pulse SMG-9",
    size: "light",
    weight: 22,
    powerUse: 14,
    damage: 17,
    fireRate: 0.16,
    mag: 32,
    reloadSec: 1.9,
    range: 145,
    projSpeed: 260,
    pellets: 1,
    spread: 0.020,
    splash: 0,
    kind: "plasma",
    color: "#38bdf8",
    cost: 0,
    desc: "Steady light plasma submachine gun for sustained suppression."
  },
  wpn_spark_blaster: {
    id: "wpn_spark_blaster",
    name: "Crimson Fang Blaster",
    size: "light",
    weight: 24,
    powerUse: 18,
    damage: 38,
    fireRate: 0.38,
    mag: 14,
    reloadSec: 1.8,
    range: 125,
    projSpeed: 285,
    pellets: 2,
    spread: 0.024,
    splash: 0,
    kind: "laser",
    color: "#f43f5e",
    cost: 0,
    desc: "Twin-pulse cyber blaster with high burst damage for Hit & Run ambushes."
  },
  wpn_micro_missiles: {
    id: "wpn_micro_missiles",
    name: "Hornet Micro-Pods",
    size: "light",
    weight: 28,
    powerUse: 20,
    damage: 58,
    fireRate: 0.78,
    mag: 8,
    reloadSec: 2.5,
    range: 185,
    projSpeed: 155,
    pellets: 1,
    spread: 0.018,
    splash: 4.8,
    kind: "missile",
    color: "#facc15",
    cost: 700,
    desc: "Compact unguided high-explosive micro-rockets with splash radius."
  },

  // MEDIUM
  wpn_kinetic_rifle: {
    id: "wpn_kinetic_rifle",
    name: "Valkyrie Autocannon",
    size: "medium",
    weight: 46,
    powerUse: 24,
    damage: 42,
    fireRate: 0.28,
    mag: 24,
    reloadSec: 2.2,
    range: 195,
    projSpeed: 280,
    pellets: 1,
    spread: 0.012,
    splash: 0,
    kind: "kinetic",
    color: "#fbbf24",
    cost: 0,
    desc: "Accurate mid-range kinetic rifle. Consistent and reliable in tactical firefights."
  },
  wpn_seeker_missiles: {
    id: "wpn_seeker_missiles",
    name: "Seeker-4 Homing Pod",
    size: "medium",
    weight: 52,
    powerUse: 28,
    damage: 92,
    fireRate: 0.55,
    mag: 4,
    reloadSec: 3.4,
    range: 255,
    projSpeed: 108,
    pellets: 1,
    spread: 0.015,
    splash: 4.5,
    homing: true,
    turnRate: 2.6,
    kind: "missile",
    color: "#22d3ee",
    cost: 0,
    desc: "Guided homing missile pod. Hold enemy near center for 1.0s to lock on, then launch. Can be blocked by cover."
  },
  wpn_plasma_scatter: {
    id: "wpn_plasma_scatter",
    name: "Vortex Plasma Scatter",
    size: "medium",
    weight: 50,
    powerUse: 28,
    damage: 30,
    fireRate: 0.72,
    mag: 8,
    reloadSec: 2.2,
    range: 92,
    projSpeed: 235,
    pellets: 6,
    spread: 0.064,
    splash: 0,
    kind: "plasma",
    color: "#c084fc",
    cost: 0,
    desc: "Six-bolt close-quarters plasma shotgun capable of shredding shields up close."
  },
  wpn_ion_lance: {
    id: "wpn_ion_lance",
    name: "Ion Rail-Carbine",
    size: "medium",
    weight: 54,
    powerUse: 32,
    damage: 120,
    fireRate: 1.02,
    mag: 6,
    reloadSec: 2.4,
    range: 270,
    projSpeed: 440,
    pellets: 1,
    spread: 0.003,
    splash: 0,
    kind: "rail",
    color: "#22d3ee",
    cost: 1100,
    desc: "Precision electromagnetic carbine firing hyper-velocity cyan slugs."
  },

  // HEAVY
  wpn_thunder_shotgun: {
    id: "wpn_thunder_shotgun",
    name: "Thunderbreaker Flak",
    size: "heavy",
    weight: 88,
    powerUse: 38,
    damage: 38,
    fireRate: 0.98,
    mag: 6,
    reloadSec: 2.7,
    range: 88,
    projSpeed: 215,
    pellets: 7,
    spread: 0.074,
    splash: 0,
    kind: "kinetic",
    color: "#f97316",
    cost: 0,
    desc: "Devastating 7-pellet close-range heavy shotgun designed for frontline Tanks."
  },
  wpn_vulcan_gatling: {
    id: "wpn_vulcan_gatling",
    name: "Hyperion Rotary Vulcan",
    size: "heavy",
    weight: 96,
    powerUse: 42,
    damage: 31,
    fireRate: 0.14,
    mag: 60,
    reloadSec: 3.0,
    range: 185,
    projSpeed: 280,
    pellets: 1,
    spread: 0.026,
    splash: 0,
    kind: "kinetic",
    color: "#fb923c",
    cost: 1350,
    desc: "Six-barrel heavy gatling cannon delivering relentless walls of lead."
  },
  wpn_nova_mortar: {
    id: "wpn_nova_mortar",
    name: "Nova Plasma Cannon",
    size: "heavy",
    weight: 98,
    powerUse: 46,
    damage: 175,
    fireRate: 1.48,
    mag: 5,
    reloadSec: 2.9,
    range: 230,
    projSpeed: 180,
    pellets: 1,
    spread: 0.010,
    splash: 8.0,
    kind: "missile",
    color: "#ec4899",
    cost: 1650,
    desc: "Heavy plasma launcher firing unstable spheres with massive area blast damage."
  },
  wpn_rail_cannon: {
    id: "wpn_rail_cannon",
    name: "Helios Heavy Railgun",
    size: "heavy",
    weight: 108,
    powerUse: 52,
    damage: 245,
    fireRate: 1.95,
    mag: 4,
    reloadSec: 3.2,
    range: 340,
    projSpeed: 500,
    pellets: 1,
    spread: 0.002,
    splash: 0,
    kind: "rail",
    color: "#38bdf8",
    cost: 1950,
    desc: "Long-range siege railgun punching through heavy armor across the entire arena."
  }
};

// ==================== 3 STARTER MECH PRESETS (TANK, HIT & RUN, WARRIOR) ====================
export function createStarterMechs() {
  return [
    {
      id: "mech_1",
      name: "TITAN-X (Tank)",
      role: "Close-Range Tank",
      paint: "#ea580c",
      accent: "#facc15",
      legsId: "legs_titan",
      torsoId: "torso_bastion",
      leftShoulderId: "sh_bulwark",
      rightShoulderId: "sh_bulwark",
      weapons: {
        L0: "wpn_thunder_shotgun",
        L1: "wpn_pulse_smg",
        R0: "wpn_thunder_shotgun",
        R1: "wpn_pulse_smg",
        TOP: "wpn_plasma_scatter"
      }
    },
    {
      id: "mech_2",
      name: "PHANTOM-9 (Hit & Run)",
      role: "Fast Assassin",
      paint: "#e11d48",
      accent: "#38bdf8",
      legsId: "legs_strider",
      torsoId: "torso_spectre",
      leftShoulderId: "sh_viper",
      rightShoulderId: "sh_viper",
      weapons: {
        L0: "wpn_spark_blaster",
        L1: "wpn_spark_blaster",
        R0: "wpn_spark_blaster",
        R1: "wpn_spark_blaster",
        TOP: "wpn_plasma_scatter"
      }
    },
    {
      id: "mech_3",
      name: "VANGUARD-01 (Warrior)",
      role: "Balanced All-Rounder",
      paint: "#2563eb",
      accent: "#22d3ee",
      legsId: "legs_vanguard",
      torsoId: "torso_vanguard",
      leftShoulderId: "sh_striker",
      rightShoulderId: "sh_striker",
      weapons: {
        L0: "wpn_kinetic_rifle",
        L1: "wpn_pulse_smg",
        R0: "wpn_kinetic_rifle",
        R1: "wpn_pulse_smg",
        TOP: "wpn_seeker_missiles"
      }
    }
  ];
}

export function createStarterUnlocked() {
  const legs = Object.values(LEGS).filter((p) => p.cost === 0).map((p) => p.id);
  const torsos = Object.values(TORSOS).filter((p) => p.cost === 0).map((p) => p.id);
  const shoulders = Object.values(SHOULDERS).filter((p) => p.cost === 0).map((p) => p.id);
  const weapons = Object.values(WEAPONS).filter((p) => p.cost === 0).map((p) => p.id);
  return { legs, torsos, shoulders, weapons };
}

// ==================== HARDPOINT SCHEMA & MECH STAT CALCULATOR ====================
export function getMechHardpoints(mech) {
  const torso = TORSOS[mech?.torsoId] || TORSOS.torso_vanguard;
  const shL   = SHOULDERS[mech?.leftShoulderId] || SHOULDERS.sh_striker;
  const shR   = SHOULDERS[mech?.rightShoulderId] || SHOULDERS.sh_striker;

  const list = [];
  (shL.slots || []).forEach((sz, idx) => {
    list.push({ key: `L${idx}`, side: "L", idx, size: sz, label: `Left Arm #${idx + 1} (${SLOT_LABELS[sz]})` });
  });
  (shR.slots || []).forEach((sz, idx) => {
    list.push({ key: `R${idx}`, side: "R", idx, size: sz, label: `Right Arm #${idx + 1} (${SLOT_LABELS[sz]})` });
  });
  if (torso.topSlot) {
    list.push({ key: "TOP", side: "TOP", idx: 0, size: torso.topSlot, label: `Torso Top (${SLOT_LABELS[torso.topSlot]})` });
  }
  return list;
}

export function computeMechStats(mech) {
  const legs  = LEGS[mech?.legsId] || LEGS.legs_vanguard;
  const torso = TORSOS[mech?.torsoId] || TORSOS.torso_vanguard;
  const shL   = SHOULDERS[mech?.leftShoulderId] || SHOULDERS.sh_striker;
  const shR   = SHOULDERS[mech?.rightShoulderId] || SHOULDERS.sh_striker;

  const hardpoints = getMechHardpoints(mech);
  const equipped = [];
  const issues = [];

  let weight = torso.weight + shL.weight + shR.weight;
  let powerUse = shL.powerUse + shR.powerUse;
  let estDps = 0;

  const wMap = mech?.weapons || {};
  for (const hp of hardpoints) {
    const wid = wMap[hp.key];
    if (!wid) continue;
    const wDef = WEAPONS[wid];
    if (!wDef) continue;
    if (!canWeaponFitSlot(wDef.size, hp.size)) {
      issues.push(`${wDef.name} (${wDef.size}) does not fit ${hp.label}`);
      continue;
    }
    weight += wDef.weight;
    powerUse += wDef.powerUse;
    estDps += ((wDef.damage * (wDef.pellets || 1)) / Math.max(0.08, wDef.fireRate));
    equipped.push({ slotKey: hp.key, side: hp.side, idx: hp.idx, slotSize: hp.size, weapon: wDef });
  }

  const maxWeight = legs.maxWeight;
  const powerOut = torso.powerOut;
  const maxArmor = legs.armor + torso.armor + shL.armor + shR.armor;
  const maxHp    = legs.hp + torso.hp + shL.hp + shR.hp;

  const loadRatio = Math.min(1.25, weight / Math.max(1, maxWeight));
  const speed = Math.round((legs.speed * (1.06 - loadRatio * 0.16)) * 10) / 10;
  // Heavier load = stronger inertia (slower acceleration & braking)
  const accel = Math.max(1.4, Math.round(((legs.accel || 3.8) * (1.12 - loadRatio * 0.34)) * 100) / 100);

  if (weight > maxWeight) issues.push(`Overweight (${weight} / ${maxWeight} t)`);
  if (powerUse > powerOut) issues.push(`Insufficient Energy (${powerUse} / ${powerOut} GW)`);
  if (equipped.length === 0) issues.push("Equip at least 1 weapon");

  return {
    legs, torso, shL, shR,
    hardpoints, equipped,
    weaponCount: equipped.length,
    maxSlots: hardpoints.length,
    weight, maxWeight,
    powerUse, powerOut,
    maxArmor, maxHp,
    speed,
    accel,
    dashSpeed: legs.dashSpeed,
    jumpVel: legs.jumpVel,
    fuelMax: legs.fuelMax,
    estDps: Math.round(estDps),
    hasHoming: equipped.some((e) => Boolean(e.weapon.homing)),
    valid: issues.length === 0,
    issues
  };
}

export function sanitizeMechBuild(incoming, fallback, unlocked = null) {
  const base = fallback || createStarterMechs()[2];
  const has = (cat, id) => !unlocked || !Array.isArray(unlocked[cat]) || unlocked[cat].includes(id);

  const legsId = (LEGS[incoming?.legsId] && has("legs", incoming.legsId)) ? incoming.legsId : base.legsId;
  const torsoId = (TORSOS[incoming?.torsoId] && has("torsos", incoming.torsoId)) ? incoming.torsoId : base.torsoId;
  const leftShoulderId = (SHOULDERS[incoming?.leftShoulderId] && has("shoulders", incoming.leftShoulderId)) ? incoming.leftShoulderId : base.leftShoulderId;
  const rightShoulderId = (SHOULDERS[incoming?.rightShoulderId] && has("shoulders", incoming.rightShoulderId)) ? incoming.rightShoulderId : base.rightShoulderId;

  const temp = { legsId, torsoId, leftShoulderId, rightShoulderId, weapons: {} };
  const hps = getMechHardpoints(temp);
  const rawW = incoming?.weapons || {};
  for (const hp of hps) {
    const wid = rawW[hp.key];
    if (wid && WEAPONS[wid] && has("weapons", wid) && canWeaponFitSlot(WEAPONS[wid].size, hp.size)) {
      temp.weapons[hp.key] = wid;
    } else {
      temp.weapons[hp.key] = null;
    }
  }

  const paintOk = /^#[0-9a-fA-F]{6}$/.test(String(incoming?.paint || "")) ? incoming.paint : (base.paint || "#2563eb");
  const accentOk = /^#[0-9a-fA-F]{6}$/.test(String(incoming?.accent || "")) ? incoming.accent : (base.accent || "#22d3ee");
  const cleanName = String(incoming?.name || base.name || "Mech Unit").replace(/[<>&"'|]/g, "").trim().slice(0, 26) || "Mech Unit";

  return {
    id: base.id,
    name: cleanName,
    role: base.role || "Custom Mech",
    paint: paintOk,
    accent: accentOk,
    legsId, torsoId, leftShoulderId, rightShoulderId,
    weapons: temp.weapons
  };
}

// ==================== 3 CYBER SCI-FI ARENA MAPS ====================
export const MAPS = {
  neo_foundry: {
    id: "neo_foundry",
    name: "Neo-Tokyo Foundry",
    subtitle: "Neon Megacity Reactor District",
    skyHex: 0x0b1224,
    fogHex: 0x101c36,
    fogDensity: 0.0022,
    groundCol: "#1e293b",
    gridCol: "#38bdf8",
    accentCol: "#f43f5e",
    ambientCol: 0x7dd3fc,
    sunCol: 0xfde68a,
    blueSpawns: [
      { x: -162, z: -26 }, { x: -162, z: -13 }, { x: -162, z: 0 }, { x: -162, z: 13 }, { x: -162, z: 26 }
    ],
    redSpawns: [
      { x: 162, z: -26 }, { x: 162, z: -13 }, { x: 162, z: 0 }, { x: 162, z: 13 }, { x: 162, z: 26 }
    ],
    sectors: [
      { id: "A", label: "A", x: -92, z: -76, y: 0 },
      { id: "B", label: "B", x: -92, z:  76, y: 0 },
      { id: "C", label: "C", x:   0, z:   0, y: 0 },
      { id: "D", label: "D", x:  92, z: -76, y: 0 },
      { id: "E", label: "E", x:  92, z:  76, y: 0 }
    ],
    obstacles: [
      { x: -24, y: 0, z: -24, w: 12, h: 28, d: 12, style: "tower_neon" },
      { x:  24, y: 0, z: -24, w: 12, h: 28, d: 12, style: "tower_neon" },
      { x: -24, y: 0, z:  24, w: 12, h: 28, d: 12, style: "tower_neon" },
      { x:  24, y: 0, z:  24, w: 12, h: 28, d: 12, style: "tower_neon" },
      { x: -64, y: 0, z:   0, w: 14, h: 12, d: 34, style: "bunker" },
      { x:  64, y: 0, z:   0, w: 14, h: 12, d: 34, style: "bunker" },
      { x:   0, y: 0, z: -68, w: 42, h: 14, d: 14, style: "bunker" },
      { x:   0, y: 0, z:  68, w: 42, h: 14, d: 14, style: "bunker" },
      { x: -48, y: 0, z: -110, w: 28, h: 36, d: 24, style: "skyscraper" },
      { x:  48, y: 0, z: -110, w: 28, h: 36, d: 24, style: "skyscraper" },
      { x: -48, y: 0, z:  110, w: 28, h: 36, d: 24, style: "skyscraper" },
      { x:  48, y: 0, z:  110, w: 28, h: 36, d: 24, style: "skyscraper" },
      { x: -130, y: 0, z: -42, w: 12, h: 14, d: 26, style: "wall_cyber" },
      { x: -130, y: 0, z:  42, w: 12, h: 14, d: 26, style: "wall_cyber" },
      { x:  130, y: 0, z: -42, w: 12, h: 14, d: 26, style: "wall_cyber" },
      { x:  130, y: 0, z:  42, w: 12, h: 14, d: 26, style: "wall_cyber" },
      { x: -102, y: 0, z:   0, w: 16, h: 7, d: 14, style: "crate_cyber" },
      { x:  102, y: 0, z:   0, w: 16, h: 7, d: 14, style: "crate_cyber" },
      { x:  -54, y: 0, z: -56, w: 14, h: 8, d: 14, style: "crate_cyber" },
      { x:   54, y: 0, z: -56, w: 14, h: 8, d: 14, style: "crate_cyber" },
      { x:  -54, y: 0, z:  56, w: 14, h: 8, d: 14, style: "crate_cyber" },
      { x:   54, y: 0, z:  56, w: 14, h: 8, d: 14, style: "crate_cyber" }
    ]
  },

  helios_orbital: {
    id: "helios_orbital",
    name: "Helios Orbital Deck",
    subtitle: "High-Orbit Titanium Shipyard",
    skyHex: 0x060b16,
    fogHex: 0x0a1326,
    fogDensity: 0.0017,
    groundCol: "#cbd5e1",
    gridCol: "#0284c7",
    accentCol: "#38bdf8",
    ambientCol: 0xe0f2fe,
    sunCol: 0xffffff,
    blueSpawns: [
      { x: -165, z: -28 }, { x: -165, z: -14 }, { x: -165, z: 0 }, { x: -165, z: 14 }, { x: -165, z: 28 }
    ],
    redSpawns: [
      { x: 165, z: -28 }, { x: 165, z: -14 }, { x: 165, z: 0 }, { x: 165, z: 14 }, { x: 165, z: 28 }
    ],
    sectors: [
      { id: "A", label: "A", x: -104, z: -64, y: 0 },
      { id: "B", label: "B", x: -104, z:  64, y: 0 },
      { id: "C", label: "C", x:    0, z:   0, y: 8 },
      { id: "D", label: "D", x:  104, z: -64, y: 0 },
      { id: "E", label: "E", x:  104, z:  64, y: 0 }
    ],
    obstacles: [
      { x:   0, y: 0, z:   0, w: 46, h: 8, d: 46, style: "platform_white" },
      { x: -32, y: 0, z:   0, w: 18, h: 4, d: 22, style: "platform_white" },
      { x:  32, y: 0, z:   0, w: 18, h: 4, d: 22, style: "platform_white" },
      { x: -64, y: 0, z: -38, w: 10, h: 15, d: 34, style: "bulkhead" },
      { x: -64, y: 0, z:  38, w: 10, h: 15, d: 34, style: "bulkhead" },
      { x:  64, y: 0, z: -38, w: 10, h: 15, d: 34, style: "bulkhead" },
      { x:  64, y: 0, z:  38, w: 10, h: 15, d: 34, style: "bulkhead" },
      { x:   0, y: 0, z: -96, w: 34, h: 24, d: 26, style: "orbital_hangar" },
      { x:   0, y: 0, z:  96, w: 34, h: 24, d: 26, style: "orbital_hangar" },
      { x: -124, y: 0, z:  0, w: 16, h: 16, d: 36, style: "bulkhead" },
      { x:  124, y: 0, z:  0, w: 16, h: 16, d: 36, style: "bulkhead" },
      { x: -72, y: 0, z: -96, w: 18, h: 10, d: 18, style: "crate_white" },
      { x:  72, y: 0, z: -96, w: 18, h: 10, d: 18, style: "crate_white" },
      { x: -72, y: 0, z:  96, w: 18, h: 10, d: 18, style: "crate_white" },
      { x:  72, y: 0, z:  96, w: 18, h: 10, d: 18, style: "crate_white" }
    ]
  },

  aether_canyon: {
    id: "aether_canyon",
    name: "Aether Canyon Base",
    subtitle: "Red-Rock Energy Relay Outpost",
    skyHex: 0x3b1f1a,
    fogHex: 0x5c2e22,
    fogDensity: 0.0020,
    groundCol: "#8c4a32",
    gridCol: "#f97316",
    accentCol: "#facc15",
    ambientCol: 0xffedd5,
    sunCol: 0xfdba74,
    blueSpawns: [
      { x: -164, z: -26 }, { x: -164, z: -13 }, { x: -164, z: 0 }, { x: -164, z: 13 }, { x: -164, z: 26 }
    ],
    redSpawns: [
      { x: 164, z: -26 }, { x: 164, z: -13 }, { x: 164, z: 0 }, { x: 164, z: 13 }, { x: 164, z: 26 }
    ],
    sectors: [
      { id: "A", label: "A", x: -86, z: -86, y: 0 },
      { id: "B", label: "B", x: -86, z:  86, y: 0 },
      { id: "C", label: "C", x:   0, z:   0, y: 0 },
      { id: "D", label: "D", x:  86, z: -86, y: 0 },
      { id: "E", label: "E", x:  86, z:  86, y: 0 }
    ],
    obstacles: [
      { x: -46, y: 0, z: -46, w: 24, h: 32, d: 24, style: "mesa_rock" },
      { x:  46, y: 0, z: -46, w: 24, h: 32, d: 24, style: "mesa_rock" },
      { x: -46, y: 0, z:  46, w: 24, h: 32, d: 24, style: "mesa_rock" },
      { x:  46, y: 0, z:  46, w: 24, h: 32, d: 24, style: "mesa_rock" },
      { x:   0, y: 0, z: -32, w: 26, h: 10, d: 8, style: "bunker" },
      { x:   0, y: 0, z:  32, w: 26, h: 10, d: 8, style: "bunker" },
      { x: -32, y: 0, z:   0, w: 8,  h: 10, d: 22, style: "bunker" },
      { x:  32, y: 0, z:   0, w: 8,  h: 10, d: 22, style: "bunker" },
      { x: -128, y: 0, z: -54, w: 20, h: 22, d: 24, style: "mesa_rock" },
      { x: -128, y: 0, z:  54, w: 20, h: 22, d: 24, style: "mesa_rock" },
      { x:  128, y: 0, z: -54, w: 20, h: 22, d: 24, style: "mesa_rock" },
      { x:  128, y: 0, z:  54, w: 20, h: 22, d: 24, style: "mesa_rock" },
      { x: -94, y: 0, z:   0, w: 18, h: 7, d: 18, style: "crate_cyber" },
      { x:  94, y: 0, z:   0, w: 18, h: 7, d: 18, style: "crate_cyber" },
      { x:   0, y: 0, z: -96, w: 28, h: 12, d: 14, style: "wall_cyber" },
      { x:   0, y: 0, z:  96, w: 28, h: 12, d: 14, style: "wall_cyber" }
    ]
  }
};

export const MAP_ORDER = ["neo_foundry", "helios_orbital", "aether_canyon"];

// ==================== SHARED ARENA COLLISION & LINE-OF-SIGHT HELPERS ====================
export function getArenaFloorAt(x, z, curY, mapDef, radius = 2.0) {
  let floorY = 0;
  const obs = mapDef?.obstacles || [];
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    const topY = o.y + o.h;
    if (curY + 1.2 < topY) continue;
    if (
      Math.abs(x - o.x) <= (o.w * 0.5 + radius * 0.65) &&
      Math.abs(z - o.z) <= (o.d * 0.5 + radius * 0.65)
    ) {
      if (topY > floorY) floorY = topY;
    }
  }
  return floorY;
}

export function resolveArenaHorizontalCollision(x, y, z, mapDef, radius = 2.6, height = 7.4) {
  let rx = x, rz = z;
  const obs = mapDef?.obstacles || [];
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    const topY = o.y + o.h;
    if (y >= topY - 0.65 || (y + height) <= o.y + 0.2) continue;

    const hx = o.w * 0.5 + radius;
    const hz = o.d * 0.5 + radius;
    const dx = rx - o.x;
    const dz = rz - o.z;
    if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
      const penX = hx - Math.abs(dx);
      const penZ = hz - Math.abs(dz);
      if (penX < penZ) rx += dx >= 0 ? penX : -penX;
      else rz += dz >= 0 ? penZ : -penZ;
    }
  }
  const lim = MT_CONFIG.arenaHalfSize - radius - 2;
  rx = Math.max(-lim, Math.min(lim, rx));
  rz = Math.max(-lim, Math.min(lim, rz));
  return { x: rx, z: rz };
}

export function pointHitsArenaObstacle(x, y, z, mapDef, pad = 0.25) {
  const obs = mapDef?.obstacles || [];
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    if (y < o.y - pad || y > o.y + o.h + pad) continue;
    if (Math.abs(x - o.x) <= o.w * 0.5 + pad && Math.abs(z - o.z) <= o.d * 0.5 + pad) {
      return true;
    }
  }
  return false;
}

export function hasArenaLineOfSight(ox, oy, oz, tx, ty, tz, mapDef) {
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 2.0) return true;
  const steps = Math.min(64, Math.max(6, Math.ceil(dist / 3.5)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (pointHitsArenaObstacle(ox + dx * t, oy + dy * t, oz + dz * t, mapDef, 0.15)) {
      return false;
    }
  }
  return true;
}
