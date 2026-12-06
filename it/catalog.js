// =========================================================================
// it/catalog.js — IRON TIDES Modular Modern Naval Warfare Catalog
// Hulls (PT Boat -> Carrier & Submarine) • Engines • Armor • Weapons • Air
// Weight & Energy Limits • Dynamic Tier (1-10) for ±1 Tier Matchmaking
// =========================================================================

export const IT_CONFIG = {
  teamSize: 5,
  maxShips: 3,
  queueMaxWaitSec: 120,      // Waits up to 2 minutes before backfilling with Tier-matched AI bots
  tierSpread: 1,             // Matchmaking allows ±1 Tier difference
  matchDurationSec: 900,     // 15-minute strategic naval battle
  sectorCaptureSec: 18.0,    // Calm tactical capture speed for sectors
  baseCaptureSec: 26.0,      // Capturing Enemy Main Base = Instant Victory!
  sectorRadius: 52.0,
  baseRadius: 58.0,
  sectorTickPoints: 2,       // +2 pts per held sector every 3 seconds
  killPointsTdm: 100,
  killPointsDom: 65,
  arenaHalfSize: 650,        // 1300m x 1300m naval theater
  subMaxDepth: -18.0,        // Submarine max dive depth
  subPeriscopeDepth: -7.5,
  subBatteryMax: 100
};

export const SLOT_LABELS = {
  gun: "MAIN GUN",
  missile: "MISSILE / VLS",
  torp: "TORPEDO / ASW",
  aa: "SECONDARY / AA",
  heli: "HELIPAD",
  air: "AIR WING"
};

export const SLOT_COLORS = {
  gun: "#f97316",
  missile: "#38bdf8",
  torp: "#22d3ee",
  aa: "#facc15",
  heli: "#4ade80",
  air: "#c084fc"
};

// ==================== HULLS (PT BOAT, CORVETTE, FRIGATE, SUB, DDG, CRUISER, LHD, CVN) ====================
export const HULLS = {
  hull_pt: {
    id: "hull_pt",
    name: "PT-88 Viper Boat",
    shipClass: "PT Boat",
    maxWeight: 180,
    basePower: 45,
    baseHp: 620,
    speedMult: 1.48,
    turnRate: 0.92,
    detectRange: 250,
    length: 14, beam: 4.4, freeboard: 1.9,
    isSub: false,
    tierPts: 6,
    cost: 0,
    style: "pt",
    slots: [
      { key: "G0", type: "gun",  label: "Bow Mount",      lx: 0, lz: -4.2, ly: 2.0 },
      { key: "T0", type: "torp", label: "Deck Torp/ASW",  lx: 0, lz:  2.8, ly: 1.8 },
      { key: "A0", type: "aa",   label: "Stern AA/MG",    lx: 0, lz:  5.2, ly: 2.2 }
    ],
    desc: "Fast patrol torpedo boat. Tiny silhouette and blistering agility, ideal for ambushes and rapid cap contests."
  },
  hull_corvette: {
    id: "hull_corvette",
    name: "Kestrel-class Corvette",
    shipClass: "Corvette",
    maxWeight: 380,
    basePower: 65,
    baseHp: 1180,
    speedMult: 1.22,
    turnRate: 0.72,
    detectRange: 310,
    length: 23, beam: 6.4, freeboard: 2.8,
    isSub: false,
    tierPts: 14,
    cost: 0,
    style: "corvette",
    slots: [
      { key: "G0", type: "gun",     label: "Bow Gun",        lx: 0, lz: -7.5, ly: 2.9 },
      { key: "M0", type: "missile", label: "Mid VLS Cell",   lx: 0, lz: -2.2, ly: 3.1 },
      { key: "T0", type: "torp",    label: "ASW / Torp Bay", lx: 0, lz:  3.0, ly: 2.8 },
      { key: "A0", type: "aa",      label: "Bridge AA",      lx: 0, lz:  1.2, ly: 5.4 },
      { key: "H0", type: "heli",    label: "Stern Helipad",  lx: 0, lz:  8.4, ly: 2.9 }
    ],
    desc: "Stealth coastal combatant combining nimble handling with a compact helipad and anti-submarine capability."
  },
  hull_frigate: {
    id: "hull_frigate",
    name: "Horizon-M Frigate",
    shipClass: "Frigate",
    maxWeight: 620,
    basePower: 90,
    baseHp: 1850,
    speedMult: 1.04,
    turnRate: 0.56,
    detectRange: 370,
    length: 32, beam: 8.2, freeboard: 3.4,
    isSub: false,
    tierPts: 22,
    cost: 0,
    style: "frigate",
    slots: [
      { key: "G0", type: "gun",     label: "Bow Turret",     lx: 0,    lz: -11.5, ly: 3.5 },
      { key: "M0", type: "missile", label: "Fwd VLS Bank",   lx: 0,    lz:  -6.8, ly: 3.6 },
      { key: "M1", type: "missile", label: "Mid Missile Pod",lx: 0,    lz:   2.6, ly: 3.8 },
      { key: "T0", type: "torp",    label: "Torp / ASW Deck",lx: 0,    lz:   6.4, ly: 3.4 },
      { key: "A0", type: "aa",      label: "Fwd AA Mount",   lx: 0,    lz:  -4.2, ly: 5.8 },
      { key: "A1", type: "aa",      label: "Hangar Roof AA", lx: 0,    lz:   5.5, ly: 6.2 },
      { key: "H0", type: "heli",    label: "Stern Helipad",  lx: 0,    lz:  12.2, ly: 3.5 }
    ],
    desc: "Multi-role modern guided-missile frigate. Balanced firepower, dual AA stations, ASW gear, and helipad."
  },
  hull_sub: {
    id: "hull_sub",
    name: "SSN-04 Abyss Sub",
    shipClass: "Submarine",
    maxWeight: 480,
    basePower: 80,
    baseHp: 1260,
    speedMult: 0.96,
    turnRate: 0.64,
    detectRange: 190,
    length: 28, beam: 5.8, freeboard: 2.0,
    isSub: true,
    tierPts: 22,
    cost: 0,
    style: "sub",
    slots: [
      { key: "T0", type: "torp",    label: "Bow Tubes Port", lx: -1.3, lz: -11.0, ly: 1.0 },
      { key: "T1", type: "torp",    label: "Bow Tubes Stbd", lx:  1.3, lz: -11.0, ly: 1.0 },
      { key: "M0", type: "missile", label: "VLS Silo Tube",  lx:  0,   lz:   3.2, ly: 2.2 }
    ],
    desc: "Stealth attack submarine. Submerge to evade guns & missiles, ambush with torpedoes, beware ASW & depth charges!"
  },
  hull_ddg: {
    id: "hull_ddg",
    name: "Arleigh-X Stealth DDG",
    shipClass: "Destroyer (DDG)",
    maxWeight: 880,
    basePower: 125,
    baseHp: 2650,
    speedMult: 0.95,
    turnRate: 0.46,
    detectRange: 420,
    length: 39, beam: 9.8, freeboard: 3.9,
    isSub: false,
    tierPts: 34,
    cost: 1200,
    style: "ddg",
    slots: [
      { key: "G0", type: "gun",     label: "Bow Gun A",      lx: 0, lz: -14.8, ly: 4.0 },
      { key: "G1", type: "gun",     label: "Superfiring B",  lx: 0, lz: -10.2, ly: 5.6 },
      { key: "M0", type: "missile", label: "Fwd VLS Array",  lx: 0, lz:  -6.5, ly: 4.1 },
      { key: "M1", type: "missile", label: "Aft VLS Array",  lx: 0, lz:   5.2, ly: 4.2 },
      { key: "T0", type: "torp",    label: "Mid Torp/ASW",   lx: 0, lz:   1.5, ly: 3.9 },
      { key: "A0", type: "aa",      label: "Fwd CIWS/Flak",  lx: 0, lz:  -4.2, ly: 7.4 },
      { key: "A1", type: "aa",      label: "Aft CIWS/Flak",  lx: 0, lz:   9.2, ly: 6.8 },
      { key: "H0", type: "heli",    label: "Stern Helipad",  lx: 0, lz:  15.6, ly: 4.0 }
    ],
    desc: "Heavy guided-missile destroyer with twin main guns, dual VLS arrays, strong fleet air defense, and helipad."
  },
  hull_cruiser: {
    id: "hull_cruiser",
    name: "Valkyrie Heavy Cruiser",
    shipClass: "Cruiser (CG)",
    maxWeight: 1220,
    basePower: 165,
    baseHp: 3850,
    speedMult: 0.82,
    turnRate: 0.36,
    detectRange: 470,
    length: 46, beam: 11.4, freeboard: 4.4,
    isSub: false,
    tierPts: 46,
    cost: 2400,
    style: "cruiser",
    slots: [
      { key: "G0", type: "gun",     label: "Bow Heavy A",    lx: 0,    lz: -17.5, ly: 4.5 },
      { key: "G1", type: "gun",     label: "Stern Heavy X",  lx: 0,    lz:  11.5, ly: 4.5 },
      { key: "M0", type: "missile", label: "Fwd Silo Bank",  lx: 0,    lz: -11.5, ly: 4.6 },
      { key: "M1", type: "missile", label: "Mid Silo Bank",  lx: 0,    lz:   2.5, ly: 4.8 },
      { key: "M2", type: "missile", label: "Aft Silo Bank",  lx: 0,    lz:   6.8, ly: 4.8 },
      { key: "T0", type: "torp",    label: "Torp / ASW Deck",lx: 0,    lz:  -1.5, ly: 4.4 },
      { key: "A0", type: "aa",      label: "Bridge AA",      lx: 0,    lz:  -6.5, ly: 8.6 },
      { key: "A1", type: "aa",      label: "Port AA",        lx: -4.2, lz:   1.0, ly: 5.4 },
      { key: "A2", type: "aa",      label: "Stbd AA",        lx:  4.2, lz:   1.0, ly: 5.4 },
      { key: "H0", type: "heli",    label: "Stern Helipad",  lx: 0,    lz:  18.8, ly: 4.5 }
    ],
    desc: "Flagship missile cruiser built to anchor battle lines with massive armor, 3 missile silos, and triple AA."
  },
  hull_lhd: {
    id: "hull_lhd",
    name: "Wasp-V Hybrid Carrier",
    shipClass: "Heli / Hybrid Carrier",
    maxWeight: 1120,
    basePower: 155,
    baseHp: 3350,
    speedMult: 0.78,
    turnRate: 0.34,
    detectRange: 480,
    length: 48, beam: 13.6, freeboard: 5.2,
    isSub: false,
    tierPts: 48,
    cost: 2800,
    style: "lhd",
    slots: [
      { key: "G0", type: "gun",     label: "Bow Defense Gun",lx: -3.6, lz: -18.5, ly: 5.3 },
      { key: "M0", type: "missile", label: "Island VLS",     lx:  4.8, lz:  -6.0, ly: 5.5 },
      { key: "A0", type: "aa",      label: "Fwd Island AA",  lx:  4.8, lz:  -9.5, ly: 8.8 },
      { key: "A1", type: "aa",      label: "Aft Deck AA",    lx:  4.8, lz:  14.0, ly: 6.2 },
      { key: "W0", type: "air",     label: "Air Wing 1",     lx: -2.0, lz:  -4.0, ly: 5.4 },
      { key: "W1", type: "air",     label: "Air Wing 2",     lx: -2.0, lz:   8.0, ly: 5.4 }
    ],
    desc: "Amphibious hybrid assault carrier. Launches 2 mixed helicopter or jet squadrons while retaining direct guns & VLS."
  },
  hull_cvn: {
    id: "hull_cvn",
    name: "Sovereign Fleet Carrier",
    shipClass: "Aircraft Carrier (CVN)",
    maxWeight: 1480,
    basePower: 210,
    baseHp: 4400,
    speedMult: 0.72,
    turnRate: 0.28,
    detectRange: 530,
    length: 56, beam: 16.5, freeboard: 5.8,
    isSub: false,
    tierPts: 62,
    cost: 4200,
    style: "cvn",
    slots: [
      { key: "M0", type: "missile", label: "Self-Def VLS",   lx:  6.2, lz:  -4.0, ly: 6.0 },
      { key: "A0", type: "aa",      label: "Bow Port AA",    lx: -6.8, lz: -19.0, ly: 6.0 },
      { key: "A1", type: "aa",      label: "Bow Stbd AA",    lx:  6.8, lz: -19.0, ly: 6.0 },
      { key: "A2", type: "aa",      label: "Island AA",      lx:  6.2, lz:   2.0, ly: 10.2 },
      { key: "A3", type: "aa",      label: "Stern AA",       lx:  6.2, lz:  21.0, ly: 6.0 },
      { key: "W0", type: "air",     label: "Squadron Alpha", lx: -2.4, lz: -11.0, ly: 6.0 },
      { key: "W1", type: "air",     label: "Squadron Bravo", lx: -2.4, lz:   2.0, ly: 6.0 },
      { key: "W2", type: "air",     label: "Squadron Charlie",lx: -2.4, lz:  15.0, ly: 6.0 }
    ],
    desc: "Command fleet supercarrier deploying 3 full aviation squadrons across the entire ocean theater."
  }
};

// ==================== ENGINES / PROPULSION (SPEED vs WEIGHT vs POWER OUTPUT) ====================
export const ENGINES = {
  eng_diesel: {
    id: "eng_diesel",
    name: "MTU Marine Diesel",
    weight: 35,
    powerOut: 65,
    baseSpeed: 18.0,
    accel: 0.42,
    tierPts: 3,
    cost: 0,
    desc: "Lightweight economical diesel drive. Saves tonnage for extra weapons at modest power output."
  },
  eng_diesel_elec: {
    id: "eng_diesel_elec",
    name: "Whisper Diesel-Electric",
    weight: 85,
    powerOut: 145,
    baseSpeed: 19.5,
    accel: 0.46,
    tierPts: 6,
    cost: 0,
    desc: "Quiet electric-hybrid drive ideal for submarines, corvettes, and stealth hulls."
  },
  eng_turbine: {
    id: "eng_turbine",
    name: "LM-2500 Gas Turbine",
    weight: 115,
    powerOut: 175,
    baseSpeed: 22.5,
    accel: 0.54,
    tierPts: 9,
    cost: 0,
    desc: "Standard NATO naval gas turbine delivering dependable cruising speed and strong weapon power."
  },
  eng_codag: {
    id: "eng_codag",
    name: "Twin CODAG Overdrive",
    weight: 185,
    powerOut: 255,
    baseSpeed: 26.0,
    accel: 0.62,
    tierPts: 14,
    cost: 950,
    desc: "Heavy combined diesel-and-turbine plant for fast destroyers and aggressive flanking cruisers."
  },
  eng_nuclear: {
    id: "eng_nuclear",
    name: "A4W Naval Nuclear Plant",
    weight: 260,
    powerOut: 380,
    baseSpeed: 24.5,
    accel: 0.50,
    tierPts: 20,
    cost: 2100,
    desc: "Massive reactor delivering huge electrical power for railguns, ballistic silos, and carrier operations."
  }
};

// ==================== ARMOR / HULL PLATING (SURVIVABILITY vs WEIGHT) ====================
export const ARMORS = {
  arm_light: {
    id: "arm_light",
    name: "Composite Light Plating",
    weight: 22,
    hpBonus: 160,
    dmgRed: 0.04,
    tierPts: 2,
    cost: 0,
    desc: "Minimal composite shell keeping displacement low for maximum speed."
  },
  arm_steel: {
    id: "arm_steel",
    name: "HY-80 Naval Steel",
    weight: 85,
    hpBonus: 540,
    dmgRed: 0.12,
    tierPts: 6,
    cost: 0,
    desc: "Standard modern warship steel belt absorbing 12% of incoming fire."
  },
  arm_kevlar: {
    id: "arm_kevlar",
    name: "Kevlar-Ceramic Belt",
    weight: 145,
    hpBonus: 980,
    dmgRed: 0.20,
    tierPts: 11,
    cost: 850,
    desc: "Layered modern armor significantly mitigating missile and autocannon damage."
  },
  arm_reactive: {
    id: "arm_reactive",
    name: "Citadel Heavy Reactive",
    weight: 240,
    hpBonus: 1680,
    dmgRed: 0.28,
    tierPts: 17,
    cost: 1850,
    desc: "Massive fortress belt reducing incoming damage by 28% at a heavy weight penalty."
  }
};

// ==================== MODULAR WEAPONS (GUNS, MISSILES, TORPS/ASW, AA) ====================
export const WEAPONS = {
  // --- MAIN GUNS (type: "gun") ---
  gun_30_auto: {
    id: "gun_30_auto",
    slotType: "gun",
    name: "30mm Bushmaster Auto",
    weight: 16, powerUse: 14, tierPts: 3, cost: 0,
    damage: 24, fireRate: 0.24, salvo: 1, reloadSec: 0,
    range: 330, projSpeed: 210, arc: 0.04, splash: 0, spread: 0.020,
    kind: "autocannon", color: "#fbbf24",
    desc: "Rapid-fire 30mm autocannon. Shreds PT boats and lightly armored hulls at short-medium range."
  },
  gun_57_auto: {
    id: "gun_57_auto",
    slotType: "gun",
    name: "57mm Bofors Stealth",
    weight: 34, powerUse: 22, tierPts: 5, cost: 0,
    damage: 54, fireRate: 0.55, salvo: 1, reloadSec: 0,
    range: 430, projSpeed: 225, arc: 0.06, splash: 2.5, spread: 0.015,
    kind: "autocannon", color: "#facc15",
    desc: "Versatile stealth naval autocannon balancing steady fire rate and solid mid-range accuracy."
  },
  gun_127_naval: {
    id: "gun_127_naval",
    slotType: "gun",
    name: "127mm Mk-45 Naval Gun",
    weight: 56, powerUse: 28, tierPts: 7, cost: 0,
    damage: 165, fireRate: 2.8, salvo: 1, reloadSec: 0,
    range: 560, projSpeed: 200, arc: 0.14, splash: 5.0, spread: 0.010,
    kind: "cannon", color: "#fb923c",
    desc: "Classic modern destroyer deck gun. Reliable arcing shell trajectory and dependable punch."
  },
  gun_155_dual: {
    id: "gun_155_dual",
    slotType: "gun",
    name: "Dual 155mm AGS Turret",
    weight: 108, powerUse: 46, tierPts: 12, cost: 1150,
    damage: 175, fireRate: 4.4, salvo: 2, reloadSec: 0,
    range: 640, projSpeed: 195, arc: 0.16, splash: 7.0, spread: 0.012,
    kind: "dual_cannon", color: "#f97316",
    desc: "Heavy twin-barrel 155mm turret delivering devastating broadside salvos with longer reload."
  },
  gun_railgun: {
    id: "gun_railgun",
    slotType: "gun",
    name: "EM-64 Naval Railgun",
    weight: 125, powerUse: 82, tierPts: 18, cost: 2400,
    damage: 340, fireRate: 5.2, salvo: 1, reloadSec: 0,
    range: 760, projSpeed: 420, arc: 0.02, splash: 4.0, spread: 0.003,
    kind: "railgun", color: "#38bdf8",
    desc: "Hyper-velocity electromagnetic cannon. Flat trajectory across the map, extreme power consumption."
  },

  // --- MISSILES (type: "missile") ---
  msl_harpoon: {
    id: "msl_harpoon",
    slotType: "missile",
    name: "Harpoon-X Sea-Skimmer",
    weight: 42, powerUse: 26, tierPts: 7, cost: 0,
    damage: 210, fireRate: 7.5, salvo: 2, reloadSec: 0,
    range: 680, projSpeed: 98, arc: 0.08, splash: 6.5, spread: 0.02,
    homing: true, turnRate: 2.2, hp: 35,
    kind: "asm", color: "#38bdf8",
    desc: "Low-altitude guided anti-ship missiles. Fires a twin salvo that hugs the waves."
  },
  msl_tomahawk: {
    id: "msl_tomahawk",
    slotType: "missile",
    name: "Tomahawk Cruise Missile",
    weight: 58, powerUse: 38, tierPts: 10, cost: 0,
    damage: 360, fireRate: 11.5, salvo: 1, reloadSec: 0,
    range: 880, projSpeed: 74, arc: 0.34, splash: 10.0, spread: 0.01,
    homing: true, turnRate: 1.8, hp: 55,
    kind: "cruise", color: "#a855f7",
    desc: "Long-range high-arc cruise missile capable of arcing over islands. Slower flight can be intercepted by AA."
  },
  msl_brahmos: {
    id: "msl_brahmos",
    slotType: "missile",
    name: "Typhoon Supersonic ASM",
    weight: 78, powerUse: 52, tierPts: 15, cost: 1650,
    damage: 310, fireRate: 9.8, salvo: 1, reloadSec: 0,
    range: 640, projSpeed: 158, arc: 0.09, splash: 7.5, spread: 0.01,
    homing: true, turnRate: 2.4, hp: 50,
    kind: "asm", color: "#f43f5e",
    desc: "Mach-3 sea-skimming anti-ship missile. Extremely difficult for enemy CIWS to shoot down."
  },
  msl_ballistic: {
    id: "msl_ballistic",
    slotType: "missile",
    name: "Trident-M Ballistic Silo",
    weight: 138, powerUse: 88, tierPts: 22, cost: 3100,
    damage: 680, fireRate: 22.0, salvo: 1, reloadSec: 0,
    range: 1050, projSpeed: 84, arc: 0.82, splash: 22.0, spread: 0.01,
    homing: true, turnRate: 1.5, hp: 95,
    kind: "ballistic", color: "#facc15",
    desc: "Sub-orbital tactical ballistic missile. Climbs high into the sky before plunging down with massive blast radius."
  },

  // --- TORPEDOES & ANTI-SUBMARINE WARFARE (type: "torp") ---
  torp_heavy: {
    id: "torp_heavy",
    slotType: "torp",
    name: "Mk-48 Heavy Torpedo",
    weight: 36, powerUse: 16, tierPts: 6, cost: 0,
    damage: 420, fireRate: 9.0, salvo: 2, reloadSec: 0,
    range: 520, projSpeed: 42, arc: 0, splash: 8.0, spread: 0.05,
    homing: false, hitsSubs: true,
    kind: "torpedo", color: "#22d3ee",
    desc: "Devastating straight-running naval torpedoes. Slow travel, massive hull damage on impact."
  },
  torp_asw: {
    id: "torp_asw",
    slotType: "torp",
    name: "MU90 ASW Homing Torp",
    weight: 24, powerUse: 14, tierPts: 6, cost: 0,
    damage: 215, fireRate: 7.5, salvo: 2, reloadSec: 0,
    range: 440, projSpeed: 48, arc: 0, splash: 6.0, spread: 0.04,
    homing: true, turnRate: 1.9, hitsSubs: true, aswBonus: 1.6,
    kind: "asw_torp", color: "#4ade80",
    desc: "Acoustic anti-submarine homing torpedoes. Tracks submerged submarines (+60% bonus dmg vs subs) and surface ships."
  },
  asw_depth: {
    id: "asw_depth",
    slotType: "torp",
    name: "RBU-6000 Depth Charges",
    weight: 26, powerUse: 12, tierPts: 5, cost: 0,
    damage: 145, fireRate: 5.5, salvo: 4, reloadSec: 0,
    range: 240, projSpeed: 95, arc: 0.35, splash: 15.0, spread: 0.08,
    homing: false, hitsSubs: true, aswBonus: 1.85,
    kind: "depth_charge", color: "#34d399",
    desc: "Short-range rocket-thrown depth charge salvo. Detonates underwater with huge shockwaves against subs & PT boats."
  },
  torp_supercav: {
    id: "torp_supercav",
    slotType: "torp",
    name: "Shkval Supercav Torp",
    weight: 46, powerUse: 24, tierPts: 11, cost: 1300,
    damage: 340, fireRate: 10.5, salvo: 1, reloadSec: 0,
    range: 340, projSpeed: 92, arc: 0, splash: 7.0, spread: 0.01,
    homing: false, hitsSubs: true,
    kind: "torpedo", color: "#f43f5e",
    desc: "Rocket-propelled underwater torpedo moving at blinding speed with shorter range."
  },

  // --- SECONDARIES & ANTI-AIR (type: "aa" — AUTO-ENGAGES PLANES, MISSILES & CLOSE BOATS!) ---
  aa_mg_50: {
    id: "aa_mg_50",
    slotType: "aa",
    name: "Twin .50 Cal MGs",
    weight: 10, powerUse: 6, tierPts: 2, cost: 0,
    aaDps: 18, surfaceDps: 24, range: 210, fireRate: 0.22,
    aaSplash: 0, kind: "aa_mg", color: "#fde047",
    desc: "Light rapid machineguns. Auto-fires at nearby PT boats, helicopters, and low-flying drones."
  },
  aa_flak_40: {
    id: "aa_flak_40",
    slotType: "aa",
    name: "40mm Bofors Airburst Flak",
    weight: 26, powerUse: 16, tierPts: 6, cost: 0,
    aaDps: 42, surfaceDps: 22, range: 310, fireRate: 0.65,
    aaSplash: 16, kind: "aa_flak", color: "#fb923c",
    desc: "Proximity-fused flak clouds dealing area damage to entire enemy aircraft squadrons."
  },
  aa_ciws: {
    id: "aa_ciws",
    slotType: "aa",
    name: "Phalanx 20mm CIWS",
    weight: 30, powerUse: 24, tierPts: 8, cost: 0,
    aaDps: 58, surfaceDps: 18, range: 260, fireRate: 0.16,
    aaSplash: 0, missileBonus: 1.7, kind: "aa_ciws", color: "#38bdf8",
    desc: "Radar-guided rotary cannon specialized in shooting down incoming anti-ship & cruise missiles."
  },
  aa_sam: {
    id: "aa_sam",
    slotType: "aa",
    name: "SeaRAM AA Missile Pod",
    weight: 42, powerUse: 32, tierPts: 12, cost: 1100,
    aaDps: 72, surfaceDps: 0, range: 430, fireRate: 1.5,
    aaSplash: 6, missileBonus: 1.4, kind: "aa_sam", color: "#c084fc",
    desc: "Long-range surface-to-air interceptor missiles shutting down jets and high-altitude cruise strikes."
  }
};

// ==================== HELICOPTERS (HELIPAD) & AIRCRAFT SQUADRONS (CARRIERS) ====================
export const AIRCRAFT = {
  // HELICOPTERS (fit "heli" OR "air" slots!)
  heli_asw: {
    id: "heli_asw",
    isHeli: true,
    name: "MH-60R Seahawk ASW",
    role: "Sub-Hunter / Sonar",
    weight: 36, powerUse: 18, tierPts: 7, cost: 0,
    squadSize: 1, hpEach: 260, speed: 68, cooldownSec: 22,
    attackKind: "asw_torp", damage: 240, salvo: 2, hitsSubs: true, spotsSubs: true,
    color: "#4ade80",
    desc: "Anti-submarine helicopter equipped with dipping sonar (reveals subs) and homing ASW torpedoes."
  },
  heli_gunship: {
    id: "heli_gunship",
    isHeli: true,
    name: "AH-1Z Viper Gunship",
    role: "Guided Missile Heli",
    weight: 38, powerUse: 20, tierPts: 8, cost: 0,
    squadSize: 1, hpEach: 240, speed: 74, cooldownSec: 20,
    attackKind: "guided_msl", damage: 155, salvo: 3, hitsSubs: false,
    color: "#f97316",
    desc: "Naval attack helicopter firing precision Hellfire missiles at surface vessels."
  },
  heli_recon: {
    id: "heli_recon",
    isHeli: true,
    name: "MQ-8X Recon / AA Heli",
    role: "Fast Spotter & Escort",
    weight: 24, powerUse: 14, tierPts: 5, cost: 650,
    squadSize: 1, hpEach: 210, speed: 88, cooldownSec: 16,
    attackKind: "air_to_air", damage: 135, salvo: 2, airToAir: true, spotsSubs: true,
    color: "#38bdf8",
    desc: "Ultra-fast recon helicopter that spots hidden enemies and intercepts hostile helicopters & drones."
  },

  // CARRIER AIRCRAFT SQUADRONS (fit "air" slots on LHD / CVN)
  jet_rocket: {
    id: "jet_rocket",
    isHeli: false,
    name: "A-10N Rocket Strikers",
    role: "Dumb-Rocket Barrage",
    weight: 68, powerUse: 32, tierPts: 11, cost: 0,
    squadSize: 3, hpEach: 220, speed: 108, cooldownSec: 22,
    attackKind: "dumb_rocket", damage: 95, salvo: 4, hitsSubs: false,
    color: "#facc15",
    desc: "3-plane attack wing unleashing dense salvos of unguided rockets. Fast turnaround, lethal vs destroyers & PT boats."
  },
  jet_torp: {
    id: "jet_torp",
    isHeli: false,
    name: "S-3X Torpedo Bombers",
    role: "Aerial Torpedo Wing",
    weight: 76, powerUse: 36, tierPts: 13, cost: 1200,
    squadSize: 3, hpEach: 250, speed: 94, cooldownSec: 26,
    attackKind: "torpedo", damage: 260, salvo: 1, hitsSubs: true,
    color: "#22d3ee",
    desc: "Drops aerial torpedoes into the water ahead of capital ships. High hull damage, slower approach."
  },
  jet_asm: {
    id: "jet_asm",
    isHeli: false,
    name: "F-35N Strike Fighters",
    role: "Guided Standoff Missiles",
    weight: 86, powerUse: 46, tierPts: 16, cost: 1950,
    squadSize: 2, hpEach: 300, speed: 124, cooldownSec: 28,
    attackKind: "guided_msl", damage: 240, salvo: 2, hitsSubs: false,
    color: "#c084fc",
    desc: "Stealth carrier jets launching standoff guided anti-ship missiles from outside short-range AA."
  },
  jet_cap: {
    id: "jet_cap",
    isHeli: false,
    name: "F-22N Air-to-Air Interceptors",
    role: "Air Superiority (CAP)",
    weight: 72, powerUse: 38, tierPts: 13, cost: 1400,
    squadSize: 3, hpEach: 260, speed: 136, cooldownSec: 20,
    attackKind: "air_to_air", damage: 210, salvo: 2, airToAir: true,
    color: "#38bdf8",
    desc: "Air-to-air missile fighters that hunt down enemy bomber wings and helicopters across the skies."
  }
};

export function canEquipInSlot(slotType, itemId) {
  if (!itemId) return true;
  if (slotType === "heli") {
    const a = AIRCRAFT[itemId];
    return Boolean(a && a.isHeli);
  }
  if (slotType === "air") {
    return Boolean(AIRCRAFT[itemId]); // Carriers/Hybrids can carry BOTH helicopters & jets!
  }
  const w = WEAPONS[itemId];
  return Boolean(w && w.slotType === slotType);
}

// ==================== 3 STARTER WARSHIPS (PT BOAT • MODERN FRIGATE • SUBMARINE) ====================
export function createStarterShips() {
  return [
    {
      id: "ship_1",
      name: "FFG-01 HORIZON",
      hullId: "hull_frigate",
      engineId: "eng_turbine",
      armorId: "arm_steel",
      paint: "#475569",
      accent: "#38bdf8",
      slots: {
        G0: "gun_127_naval",
        M0: "msl_harpoon",
        M1: "msl_tomahawk",
        T0: "torp_asw",
        A0: "aa_flak_40",
        A1: "aa_ciws",
        H0: "heli_asw"
      }
    },
    {
      id: "ship_2",
      name: "PT-88 VIPER",
      hullId: "hull_pt",
      engineId: "eng_diesel",
      armorId: "arm_light",
      paint: "#334155",
      accent: "#facc15",
      slots: {
        G0: "gun_30_auto",
        T0: "asw_depth",
        A0: "aa_mg_50"
      }
    },
    {
      id: "ship_3",
      name: "SSN-04 ABYSS",
      hullId: "hull_sub",
      engineId: "eng_diesel_elec",
      armorId: "arm_steel",
      paint: "#1e293b",
      accent: "#22d3ee",
      slots: {
        T0: "torp_heavy",
        T1: "torp_asw",
        M0: "msl_tomahawk"
      }
    }
  ];
}

export function createStarterUnlocked() {
  return {
    hulls:   Object.values(HULLS).filter((p) => p.cost === 0).map((p) => p.id),
    engines: Object.values(ENGINES).filter((p) => p.cost === 0).map((p) => p.id),
    armors:  Object.values(ARMORS).filter((p) => p.cost === 0).map((p) => p.id),
    weapons: Object.values(WEAPONS).filter((p) => p.cost === 0).map((p) => p.id),
    air:     Object.values(AIRCRAFT).filter((p) => p.cost === 0).map((p) => p.id)
  };
}

// ==================== SHIP STAT & DYNAMIC TIER (1–10) CALCULATOR ====================
export function computeShipStats(ship) {
  const hull   = HULLS[ship?.hullId] || HULLS.hull_frigate;
  const engine = ENGINES[ship?.engineId] || ENGINES.eng_turbine;
  const armor  = ARMORS[ship?.armorId] || ARMORS.arm_steel;

  const equipped = [];
  const issues = [];

  let weight = engine.weight + armor.weight;
  let powerUse = 0;
  let tierPts = hull.tierPts + engine.tierPts + armor.tierPts;
  let offensiveCount = 0;
  let aaScore = 0;

  const sMap = ship?.slots || {};
  for (const sl of (hull.slots || [])) {
    const itemId = sMap[sl.key];
    if (!itemId) continue;

    if (sl.type === "heli" || sl.type === "air") {
      const aDef = AIRCRAFT[itemId];
      if (!aDef || (sl.type === "heli" && !aDef.isHeli)) {
        issues.push(`Invalid aircraft in ${sl.label}`);
        continue;
      }
      weight += aDef.weight;
      powerUse += aDef.powerUse;
      tierPts += aDef.tierPts;
      offensiveCount++;
      equipped.push({ slotKey: sl.key, slotType: sl.type, def: aDef, isAir: true, slot: sl });
    } else {
      const wDef = WEAPONS[itemId];
      if (!wDef || wDef.slotType !== sl.type) {
        issues.push(`Invalid weapon in ${sl.label}`);
        continue;
      }
      weight += wDef.weight;
      powerUse += wDef.powerUse;
      tierPts += wDef.tierPts;
      if (sl.type === "aa") aaScore += (wDef.aaDps || 0);
      else offensiveCount++;
      equipped.push({ slotKey: sl.key, slotType: sl.type, def: wDef, isAir: false, slot: sl });
    }
  }

  const maxWeight = hull.maxWeight;
  const powerOut = hull.basePower + engine.powerOut;
  const maxHp = hull.baseHp + armor.hpBonus;
  const dmgRed = armor.dmgRed || 0;

  // Weight affects final cruise speed & turning responsiveness
  const loadRatio = Math.min(1.25, weight / Math.max(1, maxWeight));
  const maxSpeed = Math.round((engine.baseSpeed * hull.speedMult * (1.12 - loadRatio * 0.24)) * 10) / 10;
  const turnRate = Math.round((hull.turnRate * (1.08 - loadRatio * 0.18)) * 100) / 100;
  const accel = Math.max(0.18, Math.round((engine.accel * (1.12 - loadRatio * 0.28)) * 100) / 100);

  // Dynamic Ship Tier (1 to 10) based on combined combat impact of hull + modules!
  const tier = Math.max(1, Math.min(10, Math.round(tierPts / 13.5)));

  if (weight > maxWeight) issues.push(`Overweight (${weight} / ${maxWeight} t)`);
  if (powerUse > powerOut) issues.push(`Low Power (${powerUse} / ${powerOut} MW)`);
  if (offensiveCount === 0) issues.push("Equip at least 1 weapon or air wing");

  return {
    hull, engine, armor,
    equipped,
    weight, maxWeight,
    powerUse, powerOut,
    maxHp, dmgRed,
    maxSpeed, turnRate, accel,
    aaScore: Math.round(aaScore),
    tierPts, tier,
    isSub: Boolean(hull.isSub),
    valid: issues.length === 0,
    issues
  };
}

export function sanitizeShipBuild(incoming, fallback, unlocked = null) {
  const base = fallback || createStarterShips()[0];
  const has = (cat, id) => !unlocked || !Array.isArray(unlocked[cat]) || unlocked[cat].includes(id);

  const hullId   = (HULLS[incoming?.hullId] && has("hulls", incoming.hullId)) ? incoming.hullId : base.hullId;
  const engineId = (ENGINES[incoming?.engineId] && has("engines", incoming.engineId)) ? incoming.engineId : base.engineId;
  const armorId  = (ARMORS[incoming?.armorId] && has("armors", incoming.armorId)) ? incoming.armorId : base.armorId;

  const hull = HULLS[hullId];
  const rawS = incoming?.slots || {};
  const cleanSlots = {};
  for (const sl of (hull.slots || [])) {
    const itemId = rawS[sl.key];
    if (!itemId) { cleanSlots[sl.key] = null; continue; }
    if (sl.type === "heli" || sl.type === "air") {
      cleanSlots[sl.key] = (has("air", itemId) && canEquipInSlot(sl.type, itemId)) ? itemId : null;
    } else {
      cleanSlots[sl.key] = (has("weapons", itemId) && canEquipInSlot(sl.type, itemId)) ? itemId : null;
    }
  }

  const paintOk = /^#[0-9a-fA-F]{6}$/.test(String(incoming?.paint || "")) ? incoming.paint : (base.paint || "#475569");
  const accentOk = /^#[0-9a-fA-F]{6}$/.test(String(incoming?.accent || "")) ? incoming.accent : (base.accent || "#38bdf8");
  const cleanName = String(incoming?.name || base.name || "Warship").replace(/[<>&"'|]/g, "").trim().slice(0, 26) || "Warship";

  return {
    id: base.id,
    name: cleanName,
    hullId, engineId, armorId,
    paint: paintOk,
    accent: accentOk,
    slots: cleanSlots
  };
}

// ==================== 2 RICH NAVAL ARCHIPELAGO MAPS (ZERO-LAG CIRCLE ISLANDS) ====================
export const NAVAL_MAPS = {
  pacific_atoll: {
    id: "pacific_atoll",
    name: "Coral Atoll Theater",
    subtitle: "Tropical Archipelago & Naval Bases",
    skyHex: 0x3878a8,
    fogHex: 0x6ba2c8,
    fogDensity: 0.00055,
    waterHex: "#0b4a6f",
    islandRockCol: "#475569",
    islandTopCol: "#3f7a4c",
    sandCol: "#d6b98c",
    blueSpawns: [
      { x: -535, z: -130 }, { x: -555, z: -65 }, { x: -565, z: 0 }, { x: -555, z: 65 }, { x: -535, z: 130 }
    ],
    redSpawns: [
      { x: 535, z: -130 }, { x: 555, z: -65 }, { x: 565, z: 0 }, { x: 555, z: 65 }, { x: 535, z: 130 }
    ],
    bases: {
      blue: { id: "BASE_B", label: "BLUE BASE", x: -495, z: 0, owner: "blue" },
      red:  { id: "BASE_R", label: "RED BASE",  x:  495, z: 0, owner: "red" }
    },
    sectors: [
      { id: "A", label: "A", x:   0, z: -310 },
      { id: "B", label: "B", x:   0, z:    0 },
      { id: "C", label: "C", x:   0, z:  310 }
    ],
    islands: [
      { x: -190, z: -165, r: 58, h: 36, style: "radar_base" },
      { x:  190, z: -165, r: 58, h: 36, style: "radar_base" },
      { x: -190, z:  165, r: 58, h: 34, style: "lighthouse" },
      { x:  190, z:  165, r: 58, h: 34, style: "lighthouse" },
      { x:  -95, z:  -78, r: 34, h: 24, style: "rock" },
      { x:   95, z:   78, r: 34, h: 24, style: "rock" },
      { x: -340, z: -260, r: 66, h: 42, style: "harbor" },
      { x:  340, z:  260, r: 66, h: 42, style: "harbor" },
      { x: -340, z:  260, r: 52, h: 30, style: "rock" },
      { x:  340, z: -260, r: 52, h: 30, style: "rock" },
      { x:    0, z: -485, r: 68, h: 46, style: "radar_base" },
      { x:    0, z:  485, r: 68, h: 46, style: "radar_base" }
    ]
  },

  arctic_fjord: {
    id: "arctic_fjord",
    name: "North Sea Fjords",
    subtitle: "Cold Storm Basalt Islands",
    skyHex: 0x263547,
    fogHex: 0x3b4d63,
    fogDensity: 0.00070,
    waterHex: "#0f2b3f",
    islandRockCol: "#334155",
    islandTopCol: "#cbd5e1",
    sandCol: "#64748b",
    blueSpawns: [
      { x: -535, z: -120 }, { x: -555, z: -60 }, { x: -565, z: 0 }, { x: -555, z: 60 }, { x: -535, z: 120 }
    ],
    redSpawns: [
      { x: 535, z: -120 }, { x: 555, z: -60 }, { x: 565, z: 0 }, { x: 555, z: 60 }, { x: 535, z: 120 }
    ],
    bases: {
      blue: { id: "BASE_B", label: "BLUE BASE", x: -490, z: 0, owner: "blue" },
      red:  { id: "BASE_R", label: "RED BASE",  x:  490, z: 0, owner: "red" }
    },
    sectors: [
      { id: "A", label: "A", x: -115, z: -285 },
      { id: "B", label: "B", x:    0, z:    0 },
      { id: "C", label: "C", x:  115, z:  285 }
    ],
    islands: [
      { x: -245, z:    0, r: 54, h: 40, style: "radar_base" },
      { x:  245, z:    0, r: 54, h: 40, style: "radar_base" },
      { x:  -95, z:  150, r: 48, h: 38, style: "lighthouse" },
      { x:   95, z: -150, r: 48, h: 38, style: "lighthouse" },
      { x: -310, z: -230, r: 62, h: 46, style: "harbor" },
      { x:  310, z:  230, r: 62, h: 46, style: "harbor" },
      { x:  260, z: -275, r: 56, h: 42, style: "rock" },
      { x: -260, z:  275, r: 56, h: 42, style: "rock" },
      { x:    0, z: -420, r: 60, h: 52, style: "rock" },
      { x:    0, z:  420, r: 60, h: 52, style: "rock" }
    ]
  }
};

export const NAVAL_MAP_ORDER = ["pacific_atoll", "arctic_fjord"];

// ==================== SHARED ZERO-LAG ISLAND COLLISION & LINE-OF-SIGHT ====================
export function resolveNavalIslandCollision(x, z, mapDef, shipRadius = 10) {
  let rx = x, rz = z;
  let grounded = false;
  const islands = mapDef?.islands || [];
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const minD = isl.r + shipRadius;
    const dx = rx - isl.x, dz = rz - isl.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minD * minD) {
      const d = Math.sqrt(dSq) || 0.01;
      rx = isl.x + (dx / d) * minD;
      rz = isl.z + (dz / d) * minD;
      grounded = true;
    }
  }
  const lim = IT_CONFIG.arenaHalfSize - shipRadius - 4;
  if (rx < -lim) { rx = -lim; grounded = true; }
  if (rx >  lim) { rx =  lim; grounded = true; }
  if (rz < -lim) { rz = -lim; grounded = true; }
  if (rz >  lim) { rz =  lim; grounded = true; }
  return { x: rx, z: rz, grounded };
}

export function pointHitsNavalIsland(x, y, z, mapDef, pad = 1.0) {
  const islands = mapDef?.islands || [];
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const dx = x - isl.x, dz = z - isl.z;
    const r = isl.r + pad;
    const dSq = dx * dx + dz * dz;
    if (dSq <= r * r) {
      // Conical island height profile: cruise & ballistic missiles can fly OVER islands!
      const dist = Math.sqrt(dSq);
      const frac = Math.max(0, 1 - dist / r);
      const terrainH = Math.max(2.0, isl.h * (0.25 + frac * 0.75));
      if (y <= terrainH) return true;
    }
  }
  return false;
}

export function hasNavalLineOfSight(ox, oz, tx, tz, mapDef) {
  const dx = tx - ox, dz = tz - oz;
  const dist = Math.hypot(dx, dz);
  if (dist < 10) return true;
  const steps = Math.min(48, Math.max(5, Math.ceil(dist / 16)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (pointHitsNavalIsland(ox + dx * t, 4.0, oz + dz * t, mapDef, 0)) return false;
  }
  return true;
}
