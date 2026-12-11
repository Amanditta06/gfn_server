// =========================================================================
// ha/shipWeapons.js — HEAVY AIR Naval: torpedoes (blind and guided), anti-ship missiles and ship radars — DATA + pure helpers (no THREE, no imports).
// Every item below is only offered to the ships that REALLY used it (nation + years + class, or an explicit list of hulls): a Fletcher never gets an acoustic
// torpedo (the US Navy had none for surface-ship tubes), the Type 93 is blind but almost wakeless, the Zaunkoenig-era German boats get the pattern runner...
// Numbers are "simcade": real proportions and real ordering, scaled to the size of the map (same idea as the aircraft).
// =========================================================================

export const WEAPON_SCALE = { torpSpeed: 2.4, torpDamageK: 16 };

// ------------------------------------------------------------------ torpedoes -----------------------------------------------------------------
// cal mm • kn real speed • range real m • warhead kg • guid: straight | pattern | lut | acoustic | wake | wire
// trail 0..1: how visible the track is (steam = white wake that gives the launcher away and warns the target; electric / oxygen = nearly wakeless)
// seekR m: where the seeker "hears"  • cone rad half-angle of the seeker  • arm m: safe run before the seeker opens  • turn rad/s  • noise: minimum target noise (speed x loudness) it can hear
export const TORPEDO_TYPES = {
  // ---- blind (straight runners)
  mk8:    { name: "Mk 8",          cal: 533, kn: 36, range: 4000,  warhead: 200, guid: "straight", trail: 0.90, pros: "Cheap and reliable", cons: "Slow, short, steam track warns the target" },
  t18:    { name: "18-inch",       cal: 457, kn: 35, range: 3500,  warhead: 180, guid: "straight", trail: 0.85, pros: "Light: small craft can carry it", cons: "Slow and short ranged" },
  mk15:   { name: "Mk 15",         cal: 533, kn: 45, range: 5500,  warhead: 374, guid: "straight", trail: 0.85, pros: "Fast and heavy: the best US destroyer torpedo", cons: "Visible steam track, blind" },
  g7a:    { name: "G7a (steam)",   cal: 533, kn: 44, range: 6000,  warhead: 280, guid: "straight", trail: 1.00, pros: "Fast, good range", cons: "Bubbling steam track: easy to spot and dodge" },
  g7e:    { name: "G7e (electric)",cal: 533, kn: 30, range: 5000,  warhead: 280, guid: "straight", trail: 0.15, pros: "Wakeless: the target sees it late", cons: "Slow: a fast ship can outrun it" },
  "45_36":{ name: "45-36N",        cal: 450, kn: 44, range: 4000,  warhead: 285, guid: "straight", trail: 0.80, pros: "Fast", cons: "Small warhead and short range" },
  "53_38":{ name: "53-38",         cal: 533, kn: 44, range: 4000,  warhead: 400, guid: "straight", trail: 0.80, pros: "Heavy warhead", cons: "Short range, blind" },
  mk9:    { name: "Mk IX",         cal: 533, kn: 41, range: 7000,  warhead: 340, guid: "straight", trail: 0.85, pros: "Long run, strong warhead", cons: "Blind, visible track" },
  type8:  { name: "Type 8",        cal: 533, kn: 40, range: 5000,  warhead: 300, guid: "straight", trail: 0.90, pros: "Balanced", cons: "Visible track" },
  type93: { name: "Type 93 Long Lance", cal: 610, kn: 49, range: 11000, warhead: 490, guid: "straight", trail: 0.20, pros: "Longest run, fastest, huge warhead, almost no wake", cons: "Blind; dangerous to the ship that carries it" },
  mk16:   { name: "Mk 16 (hot-run)", cal: 533, kn: 46, range: 9000,  warhead: 397, guid: "straight", trail: 0.35, pros: "Fast, long and nearly wakeless", cons: "Blind" },
  type90: { name: "Type 90",       cal: 610, kn: 46, range: 7000,  warhead: 400, guid: "straight", trail: 0.40, pros: "Heavy warhead and low wake", cons: "Blind" },
  "53_56":{ name: "53-56",         cal: 533, kn: 50, range: 8000,  warhead: 400, guid: "straight", trail: 0.50, pros: "Very fast", cons: "Blind" },
  // ---- guided
  fat:    { name: "G7a FaT (pattern runner)", cal: 533, kn: 30, range: 5200, warhead: 280, guid: "pattern", trail: 1.00, runIn: 650, leg: 1150, rad: 95,
            pros: "After the run-in it zig-zags across the course: a spread for convoys and crowded sea lanes", cons: "Slow, bubbling track, wastes itself on a lone fast target" },
  fate:   { name: "G7e FaT (pattern, electric)", cal: 533, kn: 30, range: 4600, warhead: 280, guid: "pattern", trail: 0.15, runIn: 600, leg: 1100, rad: 90,
            pros: "Zig-zag net and a nearly invisible track", cons: "Slow and short ranged" },
  lut:    { name: "G7e LuT (programmed turn)", cal: 533, kn: 30, range: 4800, warhead: 280, guid: "lut", trail: 0.15, runIn: 350, leg: 1000, rad: 90,
            pros: "Can be fired at ANY bearing: it turns on its own towards the aimed point, then zig-zags", cons: "Slow; the zig-zag only covers a narrow band" },
  sst4:   { name: "AEG SST-4 (wire-guided)", cal: 533, kn: 35, range: 12000, warhead: 260, guid: "wire", trail: 0.20, wire: 6500, seekR: 650, cone: 0.50, arm: 400, turn: 0.55, noise: 5,
            pros: "You steer it with the sight while the wire holds; passive homing at the end", cons: "Slow; the wire is cut when you are sunk or the run is long" },
  saet50: { name: "SAET-50 (passive acoustic)", cal: 533, kn: 29, range: 4400, warhead: 100, guid: "acoustic", trail: 0.30, seekR: 750, cone: 0.50, arm: 650, turn: 0.45, noise: 7,
            pros: "Homes on engine noise: fire at a fast target and let it find it", cons: "Slow, small warhead; a ship stopped or slow is deaf to it" },
  set53:  { name: "SET-53 (electric acoustic)", cal: 533, kn: 23, range: 8000, warhead: 100, guid: "acoustic", trail: 0.10, seekR: 900, cone: 0.58, arm: 600, turn: 0.50, noise: 6,
            pros: "Wakeless, wide listening cone", cons: "Very slow: only catches a slow or turning ship" },
  set65:  { name: "SET-65 (acoustic)", cal: 533, kn: 40, range: 8000, warhead: 205, guid: "acoustic", trail: 0.20, seekR: 1100, cone: 0.58, arm: 800, turn: 0.62, noise: 5,
            pros: "Fast acoustic hunter with a wide cone", cons: "Fooled by a fast manoeuvre; modest warhead" },
  "53_65":{ name: "53-65K (wake-homing)", cal: 533, kn: 50, range: 12000, warhead: 307, guid: "wake", trail: 0.25, seekR: 800, cone: 0.58, arm: 1000, turn: 0.85, noise: 9,
            pros: "Follows the wake of a moving ship all the way to the stern: no sonar to jam", cons: "Needs speed on the target; a ship at rest leaves no wake" },
  yu1:    { name: "Yu-1 (SAET-50 copy)", cal: 533, kn: 29, range: 4400, warhead: 100, guid: "acoustic", trail: 0.30, seekR: 700, cone: 0.48, arm: 650, turn: 0.42, noise: 7,
            pros: "Passive acoustic homing", cons: "Slow, small warhead" },
  yu4:    { name: "Yu-4 (SET-65 copy)", cal: 533, kn: 36, range: 7500, warhead: 205, guid: "acoustic", trail: 0.25, seekR: 1100, cone: 0.62, arm: 800, turn: 0.62, noise: 5,
            pros: "Fast acoustic hunter", cons: "Slower than the Soviet original" }
};
export const GUIDE_LABEL = { straight: "Straight runner", pattern: "Pattern runner", lut: "Programmed turn", acoustic: "Passive acoustic homing", wake: "Wake homing", wire: "Wire-guided + homing" };
export const isGuidedTorp = (id) => !!TORPEDO_TYPES[id] && TORPEDO_TYPES[id].guid !== "straight";

export function torpedoStats(typeId) {
  const t = TORPEDO_TYPES[typeId] || TORPEDO_TYPES.mk15;
  return {
    id: typeId, name: t.name, cal: t.cal,
    speed: t.kn * 0.5144 * WEAPON_SCALE.torpSpeed,
    range: Math.min(7800, Math.max(3300, t.range * 0.7)),
    damage: Math.round(t.warhead * WEAPON_SCALE.torpDamageK),
    armTime: 1.2,
    guid: t.guid || "straight", trail: t.trail == null ? 0.8 : t.trail,
    seekR: t.seekR || 0, cone: t.cone || 0, arm: t.arm || 0, turn: t.turn || 0, noise: t.noise || 0, wire: t.wire || 0,
    runIn: t.runIn || 0, leg: t.leg || 0, rad: t.rad || 0
  };
}

// which torpedoes a HULL may carry (stock one is always the free default).  `ships` = only these hulls (refits); otherwise nation + years (+ class) + calibre window.
const TORP_ROWS = [
  { id: "mk8", nations: ["usa"], from: 1915, to: 1946 }, { id: "mk15", nations: ["usa"], from: 1938, to: 1992 }, { id: "mk16", nations: ["usa"], from: 1945, to: 1992 },
  { id: "t18", nations: ["usa", "britain", "germany", "japan", "ussr", "china"], from: 1895, to: 1938 },
  { id: "g7a", nations: ["germany"], from: 1935, to: 1946 }, { id: "g7e", nations: ["germany"], from: 1939, to: 1946 },
  { id: "fat", nations: ["germany"], from: 1943, to: 1946, classes: ["dd", "pt"], minYear: 1936 },
  { id: "fate", nations: ["germany"], from: 1943, to: 1946, classes: ["dd", "pt"], minYear: 1938 },
  { id: "lut", nations: ["germany"], from: 1944, to: 1946, classes: ["dd", "pt"], minYear: 1939 },
  { id: "sst4", ships: ["ger_albatros", "ger_hamburg", "ger_jaguar"] },
  { id: "mk9", nations: ["britain"], from: 1920, to: 1962 },
  { id: "type8", nations: ["japan"], from: 1919, to: 1938 }, { id: "type90", nations: ["japan"], from: 1930, to: 1946 }, { id: "type93", nations: ["japan"], from: 1933, to: 1946 },
  { id: "45_36", nations: ["ussr"], from: 1936, to: 1962 }, { id: "53_38", nations: ["ussr", "china"], from: 1938, to: 1968 },
  { id: "53_56", nations: ["ussr", "china"], from: 1956, to: 1995 },
  { id: "saet50", nations: ["ussr"], from: 1950, to: 1975, minYear: 1945 }, { id: "set53", nations: ["ussr"], from: 1953, to: 1980, minYear: 1945 },
  { id: "set65", ships: ["ussr_kotlin", "ussr_krivak", "ussr_kresta1", "ussr_sovremenny", "ussr_slava", "ussr_kirov1144"] },
  { id: "53_65", ships: ["ussr_kotlin", "ussr_krivak", "ussr_kresta1", "ussr_sovremenny", "ussr_slava", "ussr_kirov1144", "chn_gordy"] },
  { id: "yu1", ships: ["chn_anshan", "chn_p6", "chn_gordy", "chn_huchuan"] },
  { id: "yu4", ships: ["chn_luda", "chn_gordy"] }
];
export function torpedoOptions(def) {
  const T = def.weapons && def.weapons.torp; if (!T) return [];
  const stock = T.id || T.type, scal = (TORPEDO_TYPES[stock] || {}).cal || T.cal || 533;
  const out = [stock];
  for (const r of TORP_ROWS) {
    if (r.id === stock || !TORPEDO_TYPES[r.id]) continue;
    if (r.ships) { if (!r.ships.includes(def.id)) continue; }
    else {
      if (!r.nations.includes(def.nation)) continue;
      if (r.classes && !r.classes.includes(def.cls)) continue;
      if (r.minYear && def.year < r.minYear) continue;
      if (r.from > def.year + 8 || r.to < def.year) continue;
    }
    if (Math.abs(TORPEDO_TYPES[r.id].cal - scal) / scal > 0.12) continue;
    out.push(r.id);
  }
  return out;
}

// ------------------------------------------------------------------ anti-ship missiles ----------------------------------------------------------
// speed m/s (game) • range m (game) • warhead kg (damage = x7) • prof: skim (sea-skimmer) | high (high-altitude cruise + dive) | mixed (high-low)
// alt m cruise altitude • seekR m: where the seeker switches on • cone: seeker half-angle (rad) • turn rad/s • aaK: how easy it is for the AA to shoot it down (x)
// guid: active radar | ir (imaging infra-red) | inertial (then active)
export const AShM_TYPES = {
  harpoon: { name: "RGM-84 Harpoon", speed: 240, range: 9000, warhead: 221, prof: "skim", alt: 6, guid: "active", seekR: 2800, cone: 0.34, turn: 1.3, aaK: 0.75, minR: 900,
             pros: "All-weather sea-skimmer: low and hard to see", cons: "Subsonic: close-in guns get time to react" },
  exocet:  { name: "MM38/MM40 Exocet", speed: 310, range: 8500, warhead: 165, prof: "skim", alt: 3.5, guid: "active", seekR: 2200, cone: 0.30, turn: 1.4, aaK: 0.55, minR: 700,
             pros: "Skims the waves at 2 m: the AA sees it last", cons: "Small warhead" },
  rbs15:   { name: "RBS-15", speed: 280, range: 9000, warhead: 200, prof: "skim", alt: 5, guid: "active", seekR: 3000, cone: 0.36, turn: 1.3, aaK: 0.65, minR: 900,
             pros: "Heavy for a sea-skimmer, good seeker", cons: "Subsonic" },
  nsm:     { name: "Naval Strike Missile", speed: 270, range: 10000, warhead: 125, prof: "mixed", alt: 8, guid: "ir", seekR: 3500, cone: 0.26, turn: 1.6, aaK: 0.60, minR: 1000,
             pros: "Imaging IR seeker: no radar to jam, evasive terminal weave", cons: "Narrow cone: a fast turning ship can leave it; modest warhead" },
  tasm:    { name: "BGM-109B TASM (Tomahawk)", speed: 250, range: 11000, warhead: 454, prof: "skim", alt: 14, guid: "inertial", seekR: 3600, cone: 0.20, turn: 0.9, aaK: 0.90, minR: 1500,
             pros: "Longest reach and a huge warhead", cons: "Slow and ponderous: a narrow seeker that a fast ship can slip" },
  p15:     { name: "P-15 Termit (Styx)", speed: 300, range: 7000, warhead: 480, prof: "high", alt: 110, guid: "active", seekR: 2400, cone: 0.36, turn: 1.0, aaK: 1.35, minR: 1200,
             pros: "Massive warhead for a boat", cons: "High-altitude cruise and a steep dive: easy for the AA to see" },
  p35:     { name: "P-35 Progress", speed: 380, range: 9500, warhead: 560, prof: "high", alt: 160, guid: "active", seekR: 2800, cone: 0.34, turn: 0.9, aaK: 1.20, minR: 1500,
             pros: "Fast, heavy, long range", cons: "Flies high: radar and AA see it early" },
  p100:    { name: "P-500 Bazalt", speed: 480, range: 11000, warhead: 500, prof: "high", alt: 300, guid: "active", seekR: 3200, cone: 0.32, turn: 0.8, aaK: 0.95, minR: 2000,
             pros: "Supersonic salvo missile", cons: "High profile: it can be seen coming" },
  p1000:   { name: "P-1000 Vulkan", speed: 520, range: 11000, warhead: 500, prof: "mixed", alt: 120, guid: "active", seekR: 3400, cone: 0.32, turn: 0.8, aaK: 0.80, minR: 2000,
             pros: "Supersonic and heavy, with a low terminal profile", cons: "Big launcher: few salvos" },
  p700:    { name: "P-700 Granit", speed: 620, range: 11000, warhead: 750, prof: "mixed", alt: 150, guid: "active", seekR: 3600, cone: 0.30, turn: 0.7, aaK: 0.70, minR: 2500,
             pros: "Mach 2.5 and a monster warhead", cons: "Cannot turn hard: a manoeuvring ship may dodge it" },
  moskit:  { name: "3M80 Moskit", speed: 700, range: 9500, warhead: 320, prof: "skim", alt: 5, guid: "active", seekR: 2000, cone: 0.28, turn: 0.6, aaK: 0.45, minR: 1800,
             pros: "Supersonic at wave-top height: almost unstoppable by AA", cons: "Very poor turn rate: it needs a clean line to the target" },
  kalibr:  { name: "3M-54 Kalibr", speed: 330, range: 11000, warhead: 450, prof: "mixed", alt: 12, guid: "active", seekR: 3200, cone: 0.28, turn: 1.0, aaK: 0.60, minR: 1500,
             pros: "Long reach, supersonic sprint at the end", cons: "Slow cruise stage" },
  kh35:    { name: "Kh-35 Uran", speed: 290, range: 9000, warhead: 145, prof: "skim", alt: 4, guid: "active", seekR: 2600, cone: 0.32, turn: 1.4, aaK: 0.60, minR: 800,
             pros: "Cheap sea-skimmer, good turn", cons: "Small warhead" },
  metel:   { name: "RPK-2 Metel (rocket-delivered)", speed: 280, range: 8000, warhead: 100, prof: "high", alt: 80, guid: "inertial", seekR: 2000, cone: 0.30, turn: 0.9, aaK: 1.20, minR: 800,
             pros: "Cheap, ballistic arc", cons: "Light warhead" },
  hy2:     { name: "HY-2 (Silkworm)", speed: 260, range: 7000, warhead: 500, prof: "high", alt: 100, guid: "active", seekR: 2300, cone: 0.34, turn: 0.9, aaK: 1.30, minR: 1200,
             pros: "Heavy warhead", cons: "Slow and high: the AA loves it" },
  yj1:     { name: "YJ-1 (C-801)", speed: 270, range: 8000, warhead: 165, prof: "skim", alt: 7, guid: "active", seekR: 2400, cone: 0.32, turn: 1.2, aaK: 0.75, minR: 900,
             pros: "Sea-skimmer", cons: "Small warhead" },
  yj83:    { name: "YJ-83 (C-802)", speed: 290, range: 9000, warhead: 165, prof: "skim", alt: 6, guid: "active", seekR: 2800, cone: 0.34, turn: 1.3, aaK: 0.70, minR: 900,
             pros: "Turbojet sea-skimmer with a good seeker", cons: "Small warhead" },
  yj62:    { name: "YJ-62", speed: 320, range: 10000, warhead: 300, prof: "skim", alt: 8, guid: "active", seekR: 3200, cone: 0.32, turn: 1.1, aaK: 0.70, minR: 1200,
             pros: "Long range, bigger warhead", cons: "Subsonic" },
  yj18:    { name: "YJ-18", speed: 500, range: 11000, warhead: 300, prof: "mixed", alt: 25, guid: "active", seekR: 3000, cone: 0.28, turn: 0.8, aaK: 0.55, minR: 1800,
             pros: "Supersonic terminal sprint", cons: "Poor turn rate while sprinting" },
  ssm:     { name: "Type 90 SSM", speed: 290, range: 9500, warhead: 225, prof: "skim", alt: 5, guid: "active", seekR: 2900, cone: 0.34, turn: 1.3, aaK: 0.70, minR: 900,
             pros: "Reliable sea-skimmer", cons: "Subsonic" }
};
export const missileDamage = (t) => Math.min(5200, Math.round((AShM_TYPES[t] || AShM_TYPES.harpoon).warhead * 7));
const ASM_ROWS = [
  { id: "harpoon", nations: ["usa", "britain", "germany", "japan"], from: 1977 },
  { id: "exocet", nations: ["britain", "germany"], from: 1974 },
  { id: "nsm", ships: ["usa_zumwalt", "ger_f125", "uk_type26", "usa_burke1", "uk_type45", "ger_sachsen", "ger_braunschweig"] },
  { id: "rbs15", ships: ["ger_braunschweig", "ger_sachsen", "ger_gepard"] },
  { id: "tasm", ships: ["usa_ticonderoga", "usa_burke1", "usa_zumwalt"] },
  { id: "p15", nations: ["ussr"], from: 1958, to: 1985, classes: ["pt"] },
  { id: "p35", ships: ["ussr_kresta1"] }, { id: "p100", ships: ["ussr_slava"] },
  { id: "moskit", ships: ["ussr_molniya", "ussr_sovremenny"] },
  { id: "kh35", ships: ["ussr_karakurt", "ussr_gorshkov"] }, { id: "kalibr", ships: ["ussr_karakurt", "ussr_gorshkov"] },
  { id: "hy2", ships: ["chn_huangfeng", "chn_luda"] }, { id: "yj1", ships: ["chn_luda", "chn_huangfeng"] },
  { id: "yj83", ships: ["chn_luhu", "chn_houxin", "chn_type054a", "chn_houbei", "chn_type052c", "chn_type052d", "chn_type055"] },
  { id: "yj62", ships: ["chn_type052c", "chn_type052d", "chn_type055"] }, { id: "yj18", ships: ["chn_type052d", "chn_type055"] },
  { id: "ssm", nations: ["japan"], from: 1999 }
];
/** the stock missile of the hull is the free default; the others are research + purchase.  Salvo / count stay those of the hull. */
export function missileOptions(def) {
  const A = def.weapons && def.weapons.asm; if (!A || !A.length) return [];
  const stock = A[0].type, out = [stock];
  for (const r of ASM_ROWS) {
    if (r.id === stock || !AShM_TYPES[r.id]) continue;
    if (r.ships) { if (!r.ships.includes(def.id)) continue; }
    else {
      if (!r.nations.includes(def.nation)) continue;
      if (r.classes && !r.classes.includes(def.cls)) continue;
      if (r.from && def.year < r.from) continue;
      if (r.to && def.year > r.to) continue;
    }
    out.push(r.id);
  }
  return out;
}

// ------------------------------------------------------------------ radars ----------------------------------------------------------------------
// range m (game) at which a large ship shows up • small 0..1: how well it sees small boats (clutter) • air: also warns of aircraft (for the combined mode)
const R = (id, name, from, range, small, extra) => ({ id, name, from, range, small, air: false, pros: "", cons: "", ...(extra || {}) });
export const RADAR_TYPES = {
  none:    R("none", "Optical only", 0, 0, 0),
  // USA
  sc:      R("sc", "SC-2 search radar", 1941, 8500, 0.50, { pros: "First radar at sea", cons: "Short, poor against small boats", air: true }),
  sg:      R("sg", "SG microwave surface radar", 1943, 11000, 0.85, { pros: "Sees small craft well", cons: "Surface only" }),
  sps6:    R("sps6", "SPS-6 air/surface radar", 1950, 14000, 0.65, { pros: "Long range", cons: "Weak against low small targets", air: true }),
  sps10:   R("sps10", "SPS-10 surface radar", 1957, 15500, 0.92, { pros: "Excellent surface picture", cons: "Surface only" }),
  sps40:   R("sps40", "SPS-40 + SPS-55", 1972, 18500, 0.90, { pros: "Long and reliable", cons: "", air: true }),
  sps67:   R("sps67", "SPS-67(V)", 1982, 20000, 0.95, { pros: "Very good against small contacts", cons: "" }),
  spy1:    R("spy1", "AN/SPY-1 (Aegis)", 1983, 24000, 0.90, { pros: "Huge range, tracks everything", cons: "Emitter is loud", air: true }),
  spy6:    R("spy6", "AN/SPY-6 / SPY-3", 2014, 26000, 1.00, { pros: "The best picture in the game", cons: "", air: true }),
  // Britain
  t271:    R("t271", "Type 271 centimetric radar", 1941, 9000, 0.75, { pros: "Excellent for its day", cons: "Short" }),
  t281:    R("t281", "Type 281 air warning", 1940, 10500, 0.40, { pros: "Long reach", cons: "Weak against small boats", air: true }),
  t293:    R("t293", "Type 293 target indication", 1944, 12000, 0.88, { pros: "Sees small craft", cons: "" }),
  t965:    R("t965", "Type 965 air search", 1957, 17000, 0.55, { pros: "Long reach", cons: "Misses small boats", air: true }),
  t992:    R("t992", "Type 992 surface/air", 1959, 15500, 0.90, { pros: "Fine surface picture", cons: "" }),
  t1022:   R("t1022", "Type 1022 / 996", 1975, 19000, 0.90, { pros: "Long and reliable", cons: "", air: true }),
  s1850:   R("s1850", "S1850M / Sampson", 2008, 25000, 0.95, { pros: "Huge range", cons: "", air: true }),
  // Germany
  fumo22:  R("fumo22", "FuMO 22 Seetakt", 1941, 8500, 0.55, { pros: "Fire-control grade", cons: "Short, poor against small boats" }),
  fumo24:  R("fumo24", "FuMO 24/25 Seetakt", 1942, 10500, 0.60, { pros: "Better reach", cons: "" }),
  fumo81:  R("fumo81", "FuMO 81 Hohentwiel", 1944, 11500, 0.85, { pros: "Sees small craft", cons: "" }),
  tris:    R("tris", "TRS-3 / DA-08", 1964, 16000, 0.80, { pros: "Good all-round", cons: "", air: true }),
  tsr:     R("tsr", "SMA / TRS-3D", 1990, 21000, 0.92, { pros: "Long range, good against small contacts", cons: "", air: true }),
  trs4d:   R("trs4d", "TRS-4D / SMART-L", 2008, 25000, 0.95, { pros: "Modern long range", cons: "", air: true }),
  // USSR
  gyuys:   R("gyuys", "Gyuys-1 (Redut-K)", 1941, 7500, 0.45, { pros: "First Soviet naval radar", cons: "Short, poor on small targets" }),
  rifma:   R("rifma", "Rif / Gyuys-2", 1944, 10000, 0.60, { pros: "Better reach", cons: "", air: true }),
  fut:     R("fut", "Fut-N / Neptun", 1953, 13500, 0.70, { pros: "Good all-round", cons: "", air: true }),
  angara:  R("angara", "Angara / Fregat", 1964, 17000, 0.85, { pros: "Long and capable", cons: "", air: true }),
  podkat:  R("podkat", "Podkat / Positiv", 1980, 21000, 0.90, { pros: "Modern surface picture", cons: "", air: true }),
  fregatm: R("fregatm", "Fregat-M2 / Furke", 1995, 24000, 0.92, { pros: "Long range", cons: "", air: true }),
  // Japan
  type21:  R("type21", "Type 21 radar", 1942, 8500, 0.50, { pros: "Air warning", cons: "Short", air: true }),
  type22:  R("type22", "Type 22 surface radar", 1943, 10500, 0.78, { pros: "Sees surface targets well", cons: "" }),
  ops:     R("ops", "OPS-11 / OPS-17", 1960, 16000, 0.88, { pros: "Capable", cons: "", air: true }),
  ops14:   R("ops14", "OPS-14 / OPS-28", 1975, 19000, 0.92, { pros: "Long and good vs small boats", cons: "", air: true }),
  fcs:     R("fcs", "OPS-24 / FCS-3", 1993, 24000, 0.94, { pros: "Modern phased array", cons: "", air: true }),
  // China
  t354:    R("t354", "Type 354 radar", 1955, 12000, 0.60, { pros: "Copied Soviet set", cons: "", air: true }),
  t517:    R("t517", "Type 517 / 363", 1965, 15500, 0.75, { pros: "Good", cons: "", air: true }),
  t360:    R("t360", "Type 360 surface radar", 1985, 18500, 0.88, { pros: "Good small-target performance", cons: "" }),
  t346:    R("t346", "Type 346 active array", 2004, 24000, 0.92, { pros: "Modern long-range array", cons: "", air: true }),
  sea:     R("sea", "Sea Eagle (Type 382)", 1995, 21000, 0.90, { pros: "Long range", cons: "", air: true })
};
const NAVY_RADARS = {
  usa: ["sc", "sg", "sps6", "sps10", "sps40", "sps67", "spy1", "spy6"],
  britain: ["t281", "t271", "t293", "t965", "t992", "t1022", "s1850"],
  germany: ["fumo22", "fumo24", "fumo81", "tris", "tsr", "trs4d"],
  ussr: ["gyuys", "rifma", "fut", "angara", "podkat", "fregatm"],
  japan: ["type21", "type22", "ops", "ops14", "fcs"],
  china: ["t354", "t517", "t360", "t346", "sea"]
};
/** the radars a hull can fit: the stock set is the best one of her own year (free), the later sets are research + purchase (they are "refits": up to 12 years ahead) */
export function radarOptions(def) {
  const list = (NAVY_RADARS[def.nation] || []).map((id) => RADAR_TYPES[id]).sort((a, b) => a.from - b.from);
  const era = list.filter((r) => r.from <= def.year);
  if (!era.length) return ["none"];
  const small = def.cls === "pt";
  // a boat of < 60 m cannot carry the big air-search sets
  const fits = (r) => !(small && r.range > 20000);
  const stock = era.filter(fits).sort((a, b) => b.from - a.from)[0] || era[0];
  const out = [stock.id];
  for (const r of list) {
    if (r.id === stock.id || !fits(r)) continue;
    if (r.from > def.year + 12) continue;
    if (r.from < stock.from && r.range <= stock.range && r.small <= stock.small) continue;       // older and not better in any way: nothing to buy
    out.push(r.id);
  }
  return out;
}
export const defaultRadarId = (def) => radarOptions(def)[0];

/** detection of ship `tgt` (length m, cls) by a radar of a given type at distance d (m) */
export function radarSees(radarId, tgtLen, tgtCls, d) {
  const r = RADAR_TYPES[radarId]; if (!r || !r.range) return false;
  const size = tgtCls === "pt" ? r.small * 0.75 : tgtCls === "dd" ? (0.78 + 0.22 * r.small) : 1.0;
  const lenK = Math.min(1.12, 0.84 + tgtLen / 800);
  return d <= r.range * size * lenK;
}
