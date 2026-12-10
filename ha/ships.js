// =========================================================================
// ha/ships.js — HEAVY AIR Naval catalog (shared by server, client and bots)
// Ship definitions are DERIVED from real data (shipData.js) with the same "simcade" scaling idea as the aircraft: real proportions and real
// ordering of classes / eras, but speeds, ranges and damage are scaled to the size of the map and to the economy of the game.
// Tabs are future-proof: every class x tier slot exists (SHIP_CLASSES x SHIP_TIERS) even when a nation has no ship there yet.
// =========================================================================
import { SHIP_ROWS } from "./shipData.js";
import { SHIP_BALANCE } from "./shipBalance.js";

export const NAVAL_CONFIG = {
  speedScale: 1.7,              // real knots -> game m/s multiplier (same idea as the aircraft's REAL_SPEED_SCALE)
  torpSpeedScale: 2.4,
  matchDurationSec: 900,
  teamSize: 5,                  // ships per team (humans + bots)
  teamTickets: 10,              // a lost ship costs the team one ticket
  respawnDelaySec: 8,
  captureRadius: 900,           // m, circle around a sea spot
  captureTimeSec: 24,           // one ship, uncontested; more ships on the spot capture faster
  pointsToWin: 1000,
  pointsPerSpotPerSec: 1.0,     // each owned spot gives this many team points / s
  killPoints: 12,               // team points for sinking an enemy ship
  maxTier: 10,
  gravity: 9.81,
  fleetSeparation: 10000,       // m between the two fleets at the start (capped by the basin size)
  spotCount: 3,
  resupply: { spotCooldownSec: 60, baseCooldownSec: 15, channelSec: 3, repairFrac: 0.30, maxSpeedFrac: 0.6, spotRadiusFrac: 0.85 },   // rearm + repair at the own base (short anti-spam delay) or at a spot the team owns (60 s per ship, per spot)
  torpDamageK: 16               // torpedo damage = warhead kg x this (a torpedo hit is a big event, the answer of small ships to big guns)
};

export const SHIP_CLASSES = [
  { id: "pt", label: "Patrol / PT / Missile Boats", short: "PT" },
  { id: "dd", label: "Destroyers / Frigates", short: "DD" },
  { id: "ca", label: "Cruisers", short: "CA" }
  // future: { id: "bb", ... }, { id: "cv", ... }, { id: "ss", ... } — the shipyard tabs are built from this list
];
export const SHIP_TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const SHIP_NATIONS = ["usa", "germany", "ussr", "britain", "japan", "china"];
export const SHIP_TIER_ERA = {
  1: "WWI / Interwar", 2: "Early WWII", 3: "Mid WWII", 4: "Late WWII", 5: "Post-war",
  6: "Cold War I", 7: "Cold War II", 8: "Missile Age", 9: "Modern", 10: "Next-Gen"
};
const CLASS_ROLE = { pt: "Fast Attack Craft", dd: "Escort / Destroyer", ca: "Cruiser" };

// ------------------------------------------------------------------ weapon tables (real-ish, game-scaled) ----------------------------------
// guns: [calibre mm, rate of fire (rpm per barrel), muzzle velocity m/s, game range m, turret traverse deg/s, dispersion (rad, 1 sigma)]
const GUN_TABLE = [
  [7.7, 600, 740, 600, 90, 0.016], [12.7, 450, 880, 900, 90, 0.014], [14.5, 600, 1000, 1000, 80, 0.014], [20, 450, 830, 1200, 80, 0.013],
  [25, 250, 900, 1500, 70, 0.012], [30, 700, 1000, 1700, 70, 0.011], [37, 160, 880, 2000, 60, 0.010], [40, 120, 880, 2300, 60, 0.010],
  [45, 140, 960, 2600, 50, 0.009], [57, 170, 1000, 3000, 45, 0.008], [76, 28, 900, 5200, 30, 0.0065], [88, 15, 800, 5600, 25, 0.006],
  [100, 18, 880, 6000, 22, 0.0058], [105, 15, 900, 6200, 22, 0.0058], [113, 14, 750, 6500, 20, 0.0056], [120, 12, 800, 6800, 20, 0.0055],
  [127, 16, 810, 7200, 20, 0.0052], [130, 11, 850, 7400, 18, 0.0052], [133, 12, 760, 7400, 18, 0.0052], [140, 10, 835, 7600, 16, 0.005],
  [150, 8, 840, 8000, 14, 0.0048], [152, 8, 850, 8200, 14, 0.0048], [155, 8, 850, 8400, 14, 0.0048], [180, 6, 920, 9600, 12, 0.0045],
  [203, 3.5, 820, 10500, 10, 0.0042], [305, 2, 850, 12500, 8, 0.004]
];
// modern autoloaders fire much faster than their WWII ancestors
const MODERN_ROF = { 25: 200, 30: 900, 40: 240, 57: 220, 76: 80, 100: 60, 114: 25, 127: 20, 130: 35, 155: 10 };
// AA: damage per hit vs aircraft (same scale as the bombers' gunners), effective range m
const AA_TABLE = [[7.7, 14, 550], [12.7, 21, 750], [14.5, 24, 800], [20, 30, 950], [25, 36, 1150], [30, 42, 1350], [37, 50, 1500], [40, 56, 1650],
  [45, 62, 1800], [57, 78, 2200], [76, 115, 3200], [88, 135, 3600], [100, 150, 4000], [105, 150, 4000], [113, 165, 4200], [120, 170, 4300], [127, 180, 4500],
  [130, 185, 4500], [133, 185, 4500], [140, 190, 4600], [150, 200, 4800], [152, 200, 4800], [155, 200, 4800], [180, 220, 5000], [203, 220, 5000]];

function lookupRow(table, cal) {
  let best = table[0], bd = Infinity;
  for (const r of table) { const d = Math.abs(Math.log(r[0] / cal)); if (d < bd) { bd = d; best = r; } }
  return best;
}
export function gunStats(cal, year = 1940) {
  const r = lookupRow(GUN_TABLE, cal);
  let rof = r[1];
  if (year >= 1960 && MODERN_ROF[Math.round(r[0])] !== undefined) rof = MODERN_ROF[Math.round(r[0])];
  else if (year >= 1960 && cal <= 130 && cal >= 70) rof = Math.max(rof, 25);
  const shellKg = 1.2e-5 * Math.pow(r[0], 3);
  return {
    cal, rof, muzzleV: r[2], range: r[3], traverse: r[4], sigma: r[5], shellKg,
    dmgHE: Math.max(3, Math.round(shellKg * 14)),          // blast damage of a direct HE hit (before armour)
    penHE: Math.round(r[0] * 0.2),                          // mm
    penAP: Math.round(r[0] * 0.95),                         // mm, at short range
    dmgAP: Math.max(2, Math.round(shellKg * 9))              // AP does less blast, but goes through armour
  };
}
export function aaStats(cal, year = 1940) {
  const r = lookupRow(AA_TABLE, cal);
  const g = gunStats(cal, year);
  return { cal, damage: r[1], range: r[2], rof: g.rof, muzzleV: Math.max(700, g.muzzleV), sigma: g.sigma * 1.4 };
}

// torpedoes: cal mm, speed kn, real range m, warhead kg
export const TORPEDO_TYPES = {
  mk8:    { name: "Mk 8",          cal: 533, kn: 36, range: 4000,  warhead: 200 },
  t18:    { name: "18-inch",       cal: 457, kn: 35, range: 3500,  warhead: 180 },
  mk15:   { name: "Mk 15",         cal: 533, kn: 45, range: 5500,  warhead: 374 },
  g7a:    { name: "G7a (steam)",   cal: 533, kn: 44, range: 6000,  warhead: 280 },
  g7e:    { name: "G7e (electric)",cal: 533, kn: 30, range: 5000,  warhead: 280 },
  "45_36":{ name: "45-36N",        cal: 450, kn: 44, range: 4000,  warhead: 285 },
  "53_38":{ name: "53-38",         cal: 533, kn: 44, range: 4000,  warhead: 400 },
  mk9:    { name: "Mk IX",         cal: 533, kn: 41, range: 7000,  warhead: 340 },
  type8:  { name: "Type 8",        cal: 533, kn: 40, range: 5000,  warhead: 300 },
  type93: { name: "Type 93 Long Lance", cal: 610, kn: 49, range: 11000, warhead: 490 }
};
export function torpedoStats(typeId) {
  const t = TORPEDO_TYPES[typeId] || TORPEDO_TYPES.mk15;
  return {
    id: typeId, name: t.name, cal: t.cal,
    speed: t.kn * 0.5144 * NAVAL_CONFIG.torpSpeedScale,
    range: Math.min(7800, Math.max(3300, t.range * 0.7)),
    damage: Math.round(t.warhead * NAVAL_CONFIG.torpDamageK),
    armTime: 1.2
  };
}

// anti-ship missiles: speed m/s (game), range m (game), warhead kg (damage = x9), reload s per missile, realistic names
export const AShM_TYPES = {
  harpoon: { name: "RGM-84 Harpoon", speed: 240, range: 9000, warhead: 221 },
  exocet:  { name: "MM38/MM40 Exocet", speed: 310, range: 8500, warhead: 165 },
  rbs15:   { name: "RBS-15", speed: 280, range: 9000, warhead: 200 },
  nsm:     { name: "Naval Strike Missile", speed: 270, range: 10000, warhead: 125 },
  p15:     { name: "P-15 Termit (Styx)", speed: 300, range: 7000, warhead: 480 },
  p35:     { name: "P-35 Progress", speed: 380, range: 9500, warhead: 560 },
  p100:    { name: "P-1000 Vulkan", speed: 520, range: 11000, warhead: 500 },
  p1000:   { name: "P-1000 Vulkan", speed: 520, range: 11000, warhead: 500 },
  p700:    { name: "P-700 Granit", speed: 620, range: 11000, warhead: 750 },
  moskit:  { name: "3M80 Moskit", speed: 700, range: 9500, warhead: 320 },
  kalibr:  { name: "3M-54 Kalibr", speed: 330, range: 11000, warhead: 450 },
  metel:   { name: "RPK-2 Metel", speed: 280, range: 8000, warhead: 100 },
  yj1:     { name: "YJ-1 (C-801)", speed: 270, range: 8000, warhead: 165 },
  yj83:    { name: "YJ-83 (C-802)", speed: 290, range: 9000, warhead: 165 },
  yj62:    { name: "YJ-62", speed: 320, range: 10000, warhead: 300 },
  yj18:    { name: "YJ-18", speed: 500, range: 11000, warhead: 300 },
  ssm:     { name: "Type 90 SSM", speed: 290, range: 9500, warhead: 225 }
};
export const SAM_TYPES = {
  tartar: { name: "RIM-24 Tartar", range: 6500, speed: 750, damage: 380 }, talos: { name: "RIM-8 Talos", range: 9000, speed: 800, damage: 600 },
  sm1: { name: "RIM-66 SM-1MR", range: 7000, speed: 800, damage: 420 }, sm2: { name: "RIM-66 SM-2MR", range: 9000, speed: 900, damage: 460 },
  sm6: { name: "RIM-174 SM-6", range: 11000, speed: 1100, damage: 520 }, essm: { name: "RIM-162 ESSM", range: 7500, speed: 1000, damage: 380 },
  seasparrow: { name: "RIM-7 Sea Sparrow", range: 5500, speed: 800, damage: 330 }, ram: { name: "RIM-116 RAM", range: 4500, speed: 700, damage: 260 },
  stinger: { name: "FIM-92 Stinger", range: 3500, speed: 600, damage: 200 }, strela: { name: "Strela-2", range: 3000, speed: 500, damage: 180 },
  seacat: { name: "Seacat", range: 4000, speed: 400, damage: 240 }, seaslug: { name: "Sea Slug", range: 7500, speed: 650, damage: 450 },
  seadart: { name: "Sea Dart", range: 8000, speed: 800, damage: 430 }, seawolf: { name: "Sea Wolf", range: 5000, speed: 900, damage: 340 },
  seaviper: { name: "Aster 30 (Sea Viper)", range: 9500, speed: 1000, damage: 480 }, seaceptor: { name: "Sea Ceptor (CAMM)", range: 7000, speed: 900, damage: 360 },
  volna: { name: "M-1 Volna (S-125)", range: 7000, speed: 800, damage: 420 }, osam: { name: "Osa-M", range: 5000, speed: 700, damage: 300 },
  s300f: { name: "S-300F Fort", range: 10000, speed: 1200, damage: 600 }, shtil: { name: "Shtil", range: 8000, speed: 900, damage: 420 },
  kinzhal: { name: "Kinzhal", range: 5500, speed: 800, damage: 320 }, redut: { name: "Redut", range: 9000, speed: 900, damage: 460 },
  pantsir: { name: "Pantsir-M", range: 4500, speed: 800, damage: 280 }, hq7: { name: "HQ-7", range: 5500, speed: 700, damage: 300 },
  hq16: { name: "HQ-16", range: 8000, speed: 900, damage: 400 }, hq10: { name: "HQ-10", range: 4500, speed: 700, damage: 260 },
  hhq9: { name: "HHQ-9", range: 10000, speed: 1100, damage: 560 }
};
const AShM_KEYS = Object.keys(AShM_TYPES).sort((a, b) => b.length - a.length);
const SAM_KEYS = Object.keys(SAM_TYPES).sort((a, b) => b.length - a.length);
function splitTypeCount(token, keys, defCount) {
  for (const k of keys) if (token.startsWith(k)) { const rest = token.slice(k.length); return { type: k, count: rest ? parseInt(rest, 10) : defCount }; }
  return null;
}

// ------------------------------------------------------------------ armament parser -----------------------------------------------------
export function parseArmament(str, year) {
  const out = { guns: [], aa: [], torp: null, asm: [], sam: [] };
  for (const raw of String(str || "").split(";")) {
    const tk = raw.trim(); if (!tk) continue;
    let m;
    if ((m = /^G([\d.]+)x(\d+)x(\d+)(d?)$/.exec(tk))) {
      out.guns.push({ cal: +m[1], barrels: +m[2], mounts: +m[3], dp: m[4] === "d" });
    } else if ((m = /^A([\d.]+)x(\d+)x(\d+)$/.exec(tk))) {
      out.aa.push({ cal: +m[1], barrels: +m[2], mounts: +m[3] });
    } else if ((m = /^T(\d+)x(\d+)x(\d+)(?::(\w+))?$/.exec(tk))) {
      const prev = out.torp;
      const tubes = +m[2] * +m[3];
      if (!prev || prev.tubes < tubes) out.torp = { cal: +m[1], tubes, perMount: +m[2], mounts: +m[3], type: m[4] || "mk15" };
    } else if (tk.startsWith("M:")) {
      const r = splitTypeCount(tk.slice(2), AShM_KEYS, 8); if (r) out.asm.push(r);
    } else if (tk.startsWith("S:")) {
      const r = splitTypeCount(tk.slice(2), SAM_KEYS, 8); if (r) out.sam.push(r);
    }
  }
  return out;
}

// ------------------------------------------------------------------ mount layout (shared: server fire arcs + client models) ------------------
// Local frame: +z = bow, +x = PORT (left when looking at the bow), y up. Returns arrays of mounts for each weapon group.
function spreadZ(n, lo, hi) { if (n <= 1) return [(lo + hi) / 2]; const a = []; for (let i = 0; i < n; i++) a.push(lo + (hi - lo) * i / (n - 1)); return a; }
export function layoutMounts(def) {
  const L = def.length, B = def.beam, H = def.freeboard;
  const res = { main: [], sec: [], aa: [], torp: [], asm: [], sam: [] };
  const G = def.weapons.guns;
  const sorted = G.slice().sort((a, b) => b.cal - a.cal);
  // primary = the biggest calibre group (>= 76 mm if any); everything else is secondary battery
  sorted.forEach((g, gi) => {
    const isMain = gi === 0;
    const list = isMain ? res.main : res.sec;
    const n = g.mounts;
    const cls = def.cls;
    if (isMain) {
      // classic centre-line layouts: super-firing forward / aft groups
      const fwd = n === 1 ? 1 : n === 2 ? 1 : Math.ceil(n / 2) - (n === 5 || n === 3 ? 0 : 0);
      const nf = n === 1 ? 1 : n === 2 ? 1 : n === 3 ? 2 : n === 4 ? 2 : n === 5 ? 2 : n === 6 ? 3 : Math.ceil(n / 2);
      const na = n - nf;
      const zf = spreadZ(nf, 0.34 * L, 0.20 * L), za = spreadZ(na, -0.24 * L, -0.36 * L);
      for (let i = 0; i < nf; i++) list.push({ x: 0, y: H + 1.2 + i * 1.6 * (g.cal > 100 ? 1 : 0.7), z: zf[i], center: 0, half: 2.55, gi: g.i });
      for (let i = 0; i < na; i++) list.push({ x: 0, y: H + 1.2 + (na - 1 - i) * 1.6 * (g.cal > 100 ? 1 : 0.7), z: za[i], center: Math.PI, half: 2.55, gi: g.i });
      if (n >= 8) { /* casemate / broadside cruisers: re-spread along the sides */
        list.length = 0;
        const zs = spreadZ(Math.ceil(n / 2), 0.30 * L, -0.30 * L);
        for (let i = 0; i < n; i++) { const side = i % 2 === 0 ? 1 : -1; list.push({ x: side * 0.36 * B, y: H + 0.8, z: zs[Math.floor(i / 2)], center: side * Math.PI / 2, half: 1.9, gi: g.i }); }
      }
    } else {
      const zs = spreadZ(Math.max(1, Math.ceil(n / 2)), 0.22 * L, -0.22 * L);
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        list.push({ x: n === 1 ? 0 : side * 0.38 * B, y: H + 0.9, z: n === 1 ? (g.cal >= 76 ? 0.16 * L : -0.1 * L) : zs[Math.floor(i / 2)], center: n === 1 ? 0 : side * Math.PI / 2, half: n === 1 ? 2.7 : 1.9, gi: g.i });
      }
    }
  });
  // anti-aircraft mounts (dedicated groups): all round the superstructure, wide arcs
  for (const a of def.weapons.aa) {
    const zs = spreadZ(Math.max(1, Math.ceil(a.mounts / 2)), 0.26 * L, -0.30 * L);
    for (let i = 0; i < a.mounts; i++) {
      const side = a.mounts === 1 ? 0 : (i % 2 === 0 ? 1 : -1);
      res.aa.push({ x: side * 0.34 * B, y: H + 2.2 + (i % 3) * 0.7, z: zs[Math.floor(i / 2)] ?? 0, center: side === 0 ? Math.PI : side * Math.PI / 2, half: side === 0 ? Math.PI : 2.3, ai: a.i });
    }
  }
  const T = def.weapons.torp;
  if (T) {
    const zs = spreadZ(T.mounts, 0.04 * L, -0.12 * L);
    for (let i = 0; i < T.mounts; i++) { const side = T.mounts === 1 ? 0 : (i % 2 === 0 ? 1 : -1); res.torp.push({ x: side * 0.22 * B, y: H + 0.9, z: T.mounts <= 2 ? [0.02 * L, -0.12 * L][i] ?? 0 : zs[Math.floor(i / 2)], center: 0, half: Math.PI / 2 * 0.98, side }); }
  }
  const nA = def.weapons.asm.reduce((s, a) => s + a.count, 0);
  if (nA > 0) { const pods = Math.min(4, Math.max(1, Math.ceil(nA / 4))); for (let i = 0; i < pods; i++) res.asm.push({ x: ((i % 2) ? 1 : -1) * 0.22 * B, y: H + 1.6, z: -0.05 * L - i * 0.06 * L }); }
  return res;
}


// ------------------------------------------------------------------ flat list of gun mounts (server fire control + client turret visuals) ----
// kind: "main" (biggest gun group), "sec" (the other gun groups), "light" (the AA-calibre mounts: they also fire at surface targets, weakly).
// battery: 1 = primary (left mouse button), 2 = secondary (right mouse button / key). On boats without real guns the biggest light mounts become the primary.
export function buildMounts(def) {
  const mounts = [];
  const W = def.weapons;
  const mkStats = (cal) => gunStats(cal, def.year);
  const pushList = (list, kind, statsFor, aaFor) => {
    for (const m of list) mounts.push({ idx: mounts.length, kind, cal: statsFor(m).cal, barrels: statsFor(m).barrels, stats: statsFor(m).stats, aa: aaFor(m), x: m.x, y: m.y, z: m.z, center: m.center, half: m.half });
  };
  const gunInfo = (m) => { const g = W.guns[m.gi]; return { cal: g.cal, barrels: g.barrels, stats: mkStats(g.cal) }; };
  const aaInfo = (m) => { const a = W.aa[m.ai]; return { cal: a.cal, barrels: a.barrels, stats: mkStats(a.cal) }; };
  const gAA = (m) => { const g = W.guns[m.gi]; return (g.dp || (g.cal <= 76 && def.year >= 1960)) ? aaStats(g.cal, def.year) : null; };
  pushList(def.layout.main, "main", gunInfo, gAA);
  pushList(def.layout.sec, "sec", gunInfo, gAA);
  pushList(def.layout.aa, "light", aaInfo, (m) => aaStats(W.aa[m.ai].cal, def.year));
  const hasMain = mounts.some((m) => m.kind === "main");
  const hasSec = mounts.some((m) => m.kind === "sec");
  for (const m of mounts) {
    if (hasMain) m.battery = m.kind === "main" ? 1 : 2;
    else if (hasSec) m.battery = m.kind === "sec" ? 1 : 2;
    else m.battery = (m.cal >= 25 ? 1 : 2);
  }
  if (!mounts.some((m) => m.battery === 1) && mounts.length) { const mx = Math.max(...mounts.map((m) => m.cal)); for (const m of mounts) m.battery = m.cal >= mx ? 1 : 2; }
  return mounts;
}

// ------------------------------------------------------------------ derived ship definition ------------------------------------------------
function tierPrice(t) { return [0, 0, 1450, 4600, 7800, 13500, 23000, 38000, 62000, 96000, 145000][t] ?? 0; }
function tierXp(t) { return [0, 0, 1200, 4400, 8600, 15000, 26000, 44000, 72000, 115000, 175000][t] ?? 0; }
function tierRepair(t) { return [0, 0, 210, 580, 940, 1400, 2000, 2800, 3750, 4900, 6200][t] ?? 0; }
function tierXpMult(t) { return [0, 1, 1.3, 1.65, 2.05, 2.55, 3.15, 3.85, 4.65, 5.55, 6.5][t] ?? 1; }
function tierSilverMult(t) { return [0, 1, 1.32, 1.7, 2.15, 2.7, 3.35, 4.1, 4.95, 5.9, 6.95][t] ?? 1; }

const RMIN_K = { pt: 3.8, dd: 3.0, ca: 2.1 };           // minimum turning radius in ship lengths
const FREEBOARD = { pt: 1.3, dd: 5.0, ca: 6.5 };

function buildShip(nation, row, idx) {
  const [tier, cls, id, name, year, disp, L, B, draft, kn, arm, armor] = row;
  const w = parseArmament(arm, year);
  const speed = kn * 0.5144 * NAVAL_CONFIG.speedScale;
  const mass = disp * 1000;
  const def = {
    id, name, nation, tier, cls, year, era: SHIP_TIER_ERA[tier], role: CLASS_ROLE[cls], roleClass: cls,
    premium: false, starter: false, prevId: null, treeCol: cls, stepIdx: 0,
    displacement: disp, length: L, beam: B, draft, freeboard: FREEBOARD[cls] * (cls === "pt" ? 1 : Math.min(1.25, 0.85 + L / 600)), realKnots: kn,
    mass, maxSpeed: speed, reverseSpeed: speed * (cls === "pt" ? 0.18 : 0.22),
    accelTime: 6 + 0.11 * L,                                // s to ~90 % of top speed
    rMin: RMIN_K[cls] * L,                                   // m (game turning radius at top speed)
    turnBleed: cls === "pt" ? 0.10 : cls === "dd" ? 0.14 : 0.16,   // fraction of speed lost per rad of turn
    armor,
    maxHp: Math.round(28 * Math.pow(disp, 0.72)),
    xpMult: tierXpMult(tier), silverMult: tierSilverMult(tier),
    price: tierPrice(tier), xpCost: tierXp(tier), repairCost: tierRepair(tier),
    armorText: armor ? `${armor} mm` : "none"
  };
  // ---- weapons ----
  const guns = w.guns.map((g, i) => ({ ...g, i, ...gunStats(g.cal, year) }));
  const aa = w.aa.map((a, i) => ({ ...a, i, ...aaStats(a.cal, year) }));
  // dual purpose guns also act as AA (bigger damage, slower rate)
  const dpAA = guns.filter((g) => g.dp || (g.cal <= 76 && year >= 1960)).map((g) => ({ ...aaStats(g.cal, year), cal: g.cal, barrels: g.barrels, mounts: g.mounts, rof: g.rof * 0.7, dp: true, i: -1 }));
  def.weapons = {
    guns, aa, dpAA,
    torp: w.torp ? { ...w.torp, ...torpedoStats(w.torp.type), reload: 38 + (w.torp.tubes <= 4 ? 0 : 14) } : null,
    asm: w.asm.map((m) => ({ ...m, ...AShM_TYPES[m.type], damage: Math.min(5200, Math.round(AShM_TYPES[m.type].warhead * 7)) })),
    sam: w.sam.map((m) => ({ ...m, ...SAM_TYPES[m.type] }))
  };
  // missiles per class: salvo reload (s) between launches
  def.weapons.asmReload = 7;
  def.mainCal = guns.length ? Math.max(...guns.map((g) => g.cal)) : 0;
  def.mainGuns = guns.length ? guns.slice().sort((a, b) => b.cal - a.cal)[0] : null;
  def.hasTorp = !!def.weapons.torp;
  def.hasAsm = def.weapons.asm.length > 0;
  def.hasSam = def.weapons.sam.length > 0;
  def.layout = layoutMounts(def);
  def.mounts = buildMounts(def);
  // sustained gun power (for the economy / bot level hints and the shipyard card)
  def.firepower = Math.round(guns.reduce((s, g) => s + g.barrels * g.mounts * g.rof * g.dmgHE / 60, 0));
  def.armamentText = armamentText(def);
  def.pros = prosFor(def); def.cons = consFor(def);
  return def;
}

function armamentText(def) {
  const parts = [];
  for (const g of def.weapons.guns) parts.push(`${g.mounts * g.barrels}× ${g.cal} mm${g.dp ? " DP" : ""}`);
  for (const a of def.weapons.aa) parts.push(`${a.mounts * a.barrels}× ${a.cal} mm AA`);
  if (def.weapons.torp) parts.push(`${def.weapons.torp.tubes}× ${def.weapons.torp.cal} mm torp (${def.weapons.torp.name})`);
  for (const m of def.weapons.asm) parts.push(`${m.count}× ${AShM_TYPES[m.type].name}`);
  for (const m of def.weapons.sam) parts.push(`${m.count}× ${SAM_TYPES[m.type].name}`);
  return parts.join(" • ");
}
function prosFor(d) { const p = []; if (d.cls === "pt") p.push("Very fast and nimble"); if (d.hasTorp) p.push("Torpedoes"); if (d.hasAsm) p.push("Anti-ship missiles"); if (d.mainCal >= 150) p.push("Heavy guns"); if (d.hasSam || d.weapons.aa.length > 3) p.push("Strong air defence"); if (d.armor >= 100) p.push("Armoured belt"); return p; }
function consFor(d) { const c = []; if (d.cls === "pt") c.push("Fragile: machine guns hurt"); if (d.cls === "ca") c.push("Slow to turn"); if (d.armor === 0) c.push("No armour"); if (!d.hasTorp && !d.hasAsm && d.cls === "pt") c.push("Short-ranged guns only"); if (d.weapons.aa.length === 0 && !d.hasSam && d.weapons.dpAA.length === 0) c.push("Weak air defence"); return c; }

export const SHIPS = {};
export const SHIP_LIST = [];
for (const nation of SHIP_NATIONS) {
  const rows = (SHIP_ROWS[nation] || []).slice().sort((a, b) => a[0] - b[0]);
  const lastByClass = {};
  let anyPrev = null;
  rows.forEach((row, i) => {
    const d = buildShip(nation, row, i);
    // research chain: previous tier of the same class; otherwise the previous hull of any class (so every branch stays connected)
    const prevSame = lastByClass[d.cls];
    d.prevId = d.tier === 1 ? null : (prevSame && prevSame.tier < d.tier ? prevSame.id : (anyPrev && anyPrev.tier < d.tier ? anyPrev.id : null));
    d.starter = d.tier === 1;
    if (d.starter) { d.price = 0; d.xpCost = 0; d.repairCost = 0; }
    SHIPS[d.id] = d; SHIP_LIST.push(d);
    if (!lastByClass[d.cls] || lastByClass[d.cls].tier <= d.tier) lastByClass[d.cls] = d;
    if (!anyPrev || anyPrev.tier < d.tier) anyPrev = d;
  });
  // stepIdx = rank inside its class column
  for (const c of SHIP_CLASSES) { let k = 0; for (const d of SHIP_LIST) if (d.nation === nation && d.cls === c.id) d.stepIdx = k++; }
}

// ------------------------------------------------------------------ balance pass ----------------------------------------------------------
// 1) class durability multipliers (the raw displacement-based hit points make a cruiser worth ~10 destroyers; a cruiser should be worth ~2-3)
// 2) soft normalisation inside every tier x class group: ships whose (firepower x hit points) is far from the group median are pulled towards it
//    (hit points AND gun damage are scaled by the same factor, so a historically weak hull stays weaker, but not hopeless).
export const BALANCE = { hpMult: { pt: 2.4, dd: 1.25, ca: 0.55 }, dmgMult: { pt: 1.0, dd: 1.15, ca: 0.62 }, normK: 0.5, normMin: 0.78, normMax: 1.32 };
(function balancePass() {
  for (const d of SHIP_LIST) { d.maxHp = Math.round(d.maxHp * BALANCE.hpMult[d.cls]); d.dmgMult = BALANCE.dmgMult[d.cls]; }
  for (let t = 1; t <= 10; t++) for (const c of ["dd", "ca"]) {
    const g = SHIP_LIST.filter((d) => d.tier === t && d.cls === c && d.firepower > 40);
    if (g.length < 2) continue;
    const Ps = g.map((d) => d.firepower * d.maxHp).sort((a, b) => a - b);
    const med = Ps[Math.floor(Ps.length / 2)];
    for (const d of g) {
      const f = Math.min(BALANCE.normMax, Math.max(BALANCE.normMin, Math.pow(med / (d.firepower * d.maxHp), BALANCE.normK)));
      d.maxHp = Math.round(d.maxHp * f); d.dmgMult = Number((d.dmgMult * f).toFixed(3));
    }
  }
  // data-driven fine tuning (bot round-robin calibration / manual edits)
  for (const d of SHIP_LIST) { const f = SHIP_BALANCE[d.id]; if (f && f !== 1) { d.maxHp = Math.round(d.maxHp * f); d.dmgMult = Number((d.dmgMult * f).toFixed(3)); } }
})();

export function getShipsForTierBand(anchorTier, minTier = null, maxTier = null) {
  const lo = minTier ?? Math.max(1, anchorTier - 1), hi = maxTier ?? Math.min(NAVAL_CONFIG.maxTier, anchorTier + 1);
  return SHIP_LIST.filter((s) => s.tier >= lo && s.tier <= hi);
}
export function getShipTreeColumns(nation) {
  const cols = {};
  for (const c of SHIP_CLASSES) cols[c.id] = SHIP_LIST.filter((s) => s.nation === nation && s.cls === c.id).sort((a, b) => a.tier - b.tier);
  return cols;
}
export function getDefaultShipStarterIds() { return SHIP_LIST.filter((s) => s.starter).map((s) => s.id); }
// Engine telegraph (the throttle of a ship is NOT analog): ahead 1/4, 2/4, 3/4, FULL; astern 1/2 and FULL on older hulls, 4 steps on modern ones (>= 1960).
// Returns every legal setting from FULL ASTERN to FULL AHEAD, plus STOP, as { v: -1..1, label, short }.
export function getTelegraphSteps(def) {
  const modern = (def && def.year >= 1960);
  const back = modern ? [[-1, "FULL ASTERN", "F-AST"], [-0.75, "3/4 ASTERN", "3/4-AST"], [-0.5, "1/2 ASTERN", "1/2-AST"], [-0.25, "1/4 ASTERN", "1/4-AST"]]
                      : [[-1, "FULL ASTERN", "F-AST"], [-0.5, "1/2 ASTERN", "1/2-AST"]];
  const fwd = [[0.25, "1/4 AHEAD", "1/4"], [0.5, "2/4 AHEAD", "2/4"], [0.75, "3/4 AHEAD", "3/4"], [1, "FULL AHEAD", "FULL"]];
  return [...back, [0, "STOP", "STOP"], ...fwd].map(([v, label, short]) => ({ v, label, short }));
}
export function snapTelegraph(def, v) {
  const steps = getTelegraphSteps(def);
  let best = steps[0], bd = Infinity;
  for (const st of steps) { const d = Math.abs(st.v - v); if (d < bd - 1e-9) { bd = d; best = st; } }
  return best.v;
}
export function calcShipRepairCost(def, damageFraction = 1.0) {
  if (!def || def.starter || !def.repairCost) return 0;
  return Math.max(0, Math.round(def.repairCost * Math.min(1.5, Math.max(0, damageFraction))));
}
export function defaultShipForNation(nation) {
  return (SHIP_LIST.find((s) => s.nation === nation && s.starter && s.cls === "dd") || SHIP_LIST.find((s) => s.nation === nation && s.starter) || SHIP_LIST[0]).id;
}
// Spotting range (m): the farthest a ship can be seen by the other team (smaller / lower ships are harder to spot)
export function getShipSpotRange(def) {
  return Math.round(4200 + Math.min(4200, def.length * 22));
}

// ------------------------------------------------------------------ armour & damage (simcade) ---------------------------------------------
// A hit has a penetration (mm) and a base damage. The ship has an armour value (mm). Hits on superstructure see only a fraction of it.
// ratio = pen / armour:  >= 1 full damage; between 0.45 and 1 partial; below 0.45 almost nothing ("machine guns do not even tickle a heavy ship").
export function armourDamageMult(pen, armor, kind = "ap") {
  if (!(armor > 0)) return 1.0;
  const ratio = pen / armor;
  let k;
  if (ratio >= 1) k = 1;
  else if (ratio >= 0.45) k = 0.3 + 0.7 * ((ratio - 0.45) / 0.55);
  else k = 0.02 + 0.28 * Math.pow(ratio / 0.45, 2);
  if (kind === "he") k = Math.max(k, Math.min(1, 0.22 + 0.5 * (pen / Math.max(1, armor)) ));
  return Math.max(0.02, Math.min(1, k));
}
// aircraft bullet -> penetration estimate (mm) from its per-bullet damage (the aircraft gun table stores damage, not calibre)
export function aircraftGunPenMm(damagePerBullet) {
  return Math.max(4, 5.5 + damagePerBullet * 0.62);   // 24 dmg (.50 cal) ~ 20 mm, 81 dmg (30 mm GAU-8) ~ 56 mm
}
