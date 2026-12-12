// =========================================================================
// ha/shipFlood.js — HEAVY AIR Naval: hull armour vs penetration -> holes, ballast compartments, progressive flooding with trim / list,
// repair kits, bilge pump and broken propellers. Pure logic (no THREE, no I/O): the server runs it, the client only reads its snapshot.
//
// Units:  hole size s  ~ (calibre/100 mm)^1.7 * type factor   (127 mm AP ~ 1.2, 203 mm HE ~ 4.2, 406 mm ~ 10, torpedo ~ 12-20)
//         w  = fill fraction of a compartment (0..1);  cap = share of the hull's buoyancy volume (sum of all cap = 1)
//         F  = sum(w * cap)  = how much of the hull is flooded (0..1)
// Frame: local z = bow(+), x = port(+), y above the waterline.  pitch > 0 = bow down; roll > 0 = port UP (three.js rotation.z) so water on the port side gives roll < 0.
// =========================================================================
import { hullHW, deckY } from "./shipLayout.js";
import { createMods, modsDamaged } from "./shipModules.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const FLOOD = {
  K: 0.0026,                 // inflow constant (see inflowRate)
  SUNK_AT: -0.10,            // the ship is SUNK when the lowest edge of the deck is this far below the water (a thin sheet of water over the deck, m)
  SINK_K: 1.8,               // bodily sinkage = F * freeboard * SINK_K (the deck is level with the water at F ~ 0.5 with no trim)
  HOLE_K: 1.7,               // overall scale of the holes made by shells (tuning knob: how fast shellfire sinks a ship)
  SPILL_LONG: 0.014,         // water crossing the bulkheads between neighbouring compartments of the same side (1/s), faster when the compartment is nearly full
  PUMP_TIME: { pt: 40, dd: 55, ca: 70, bb: 95 },     // s to empty a totally full ship (empties proportionally less water faster)
  PUMP_COOLDOWN: 30,
  KITS: 10,                  // repair kits per ship (come back on resupply)
  KIT_COOLDOWN: 20,          // s between the end of one repair and the start of the next
  REPAIR_SPEED: 0.5,         // multiplier of the repair durations (smaller = faster)
  MAX_HOLES_PER_COMP: 7
};


// ------------------------------------------------------------------ deck clearance (the ONLY thing that sinks a ship) ----------------------------------
const DECK_SAMPLES = [-0.47, -0.34, -0.18, 0, 0.18, 0.34, 0.47];
/** height (m) of the deck edge above the water at 7 stations x 2 sides, for the given attitude. Order: 7 port, 7 starboard. pitch > 0 = bow down, roll > 0 = port up */
export function deckEdgeHeights(def, pose) {
  const out = [];
  for (const side of [1, -1]) for (const f of DECK_SAMPLES) {
    const z = f * def.length, x = side * hullHW(def, z) * 0.94;
    out.push(deckY(def, z) - pose.sink - pose.pitch * z + pose.roll * x);
  }
  return out;
}
export function deckClearance(def, pose) { let m = 1e9; for (const h of deckEdgeHeights(def, pose)) if (h < m) m = h; return m; }
/** fraction of the freeboard that is left (0 = deck awash / sunk, 1 = dry ship) */
export function deckFrac(fs) { return clamp((fs.dk - FLOOD.SUNK_AT) / Math.max(0.5, fs.dk0 - FLOOD.SUNK_AT), 0, 1); }

// ------------------------------------------------------------------ hull armour at a point -------------------------------------------------
// Real-ship logic in simcade clothes: only the central citadel carries the belt; the bow / stern have thin plating behind a partial armoured bulkhead; above the
// belt (upper works) it is plating again.  Modern missile ships have 0 belt = plating everywhere (as in real life: steel plate 6-12 mm, aluminium superstructure).
export function platingMm(def) { return clamp(4 + def.length * 0.06, 5, 24); }
export function hullArmourAt(def, localZ, y) {
  const L = def.length, FB = def.freeboard, belt = def.armor || 0, pl = platingMm(def);
  const zn = Math.abs(localZ) / (L * 0.5);
  if (belt <= 0) return { mm: pl, zone: "plate" };
  const beltEnd = def.cls === "bb" ? 0.68 : def.cls === "ca" ? 0.64 : 0.54;
  if (y > FB * 0.62 + 0.5) return { mm: pl * 1.25 + belt * 0.06, zone: "upper" };                       // above the belt: upper works + casemate plating
  if (zn <= beltEnd) return { mm: belt, zone: "belt" };
  if (zn <= beltEnd + 0.14) { const f = (zn - beltEnd) / 0.14; return { mm: belt * (1 - f) + (pl + belt * 0.14) * f, zone: "belt-end" }; }   // taper to the armoured bulkhead
  return { mm: pl + belt * 0.14, zone: "ends" };
}

// ------------------------------------------------------------------ ricochet -----------------------------------------------------------------------
/** cosine of the angle between the flight path and the normal of the plate that is hit (1 = square on, 0 = grazing) */
export function impactCos(def, p) {
  const endOn = Math.abs(p.localZ) > def.length * 0.5 * 0.9;
  let cos = endOn ? Math.abs(p.dir[2]) : Math.abs(p.dir[0]);
  if (p.y > def.freeboard * 0.9) cos = Math.max(cos, Math.abs(p.dir[1]));            // deck / roof: plunging fire meets a horizontal plate
  return clamp(cos, 0.04, 1);
}
/**
 * Chance that a shell glances off the plate instead of biting (no damage worth the name, no hole).
 * It grows with the OBLIQUITY (angle between the flight path and the plate normal: an enemy that is angled to the shooter shows plates at a steep angle),
 * and it shrinks when the calibre is big compared with the plate (overmatch: a 127 mm shell bites a 12 mm plate at almost any angle, a 40 mm one
 * bounces off a 100 mm belt as soon as it is angled).  AP shells are the ones that skip; contact-fuzed HE mostly bursts on the plate, so much less.
 * p = { cal, ap, pen, vr, dir: [dx,dy,dz] unit velocity in the SHIP frame, localZ, y }.   returns { p, deg, ov }
 */
export function ricochetChance(def, p) {
  const A = hullArmourAt(def, p.localZ, p.y);
  const cos = impactCos(def, p);
  const deg = Math.acos(cos) * 180 / Math.PI;
  const t = Math.max(3, A.mm);
  const ov = p.cal / t;                                                              // overmatch: calibre against plate thickness
  const th0 = clamp(58 + 13 * Math.log2(Math.max(0.08, ov)), 22, 80);               // obliquity where the skipping starts
  const x = clamp((deg - th0) / 24, 0, 1);
  let pr = 0.9 * Math.pow(x, 1.2);
  const m = (p.pen * Math.pow(clamp(p.vr ?? 1, 0.3, 1.05), 1.35)) / (t / cos);       // penetration margin along the slanted path
  if (m > 2.5) pr *= 0.35; else if (m < 0.7) pr = Math.min(0.95, pr * 1.25);
  if (!p.ap) pr *= 0.45;
  return { p: pr, deg, ov };
}

// ------------------------------------------------------------------ penetration -> hole -----------------------------------------------------
/**
 * Does this shell open the hull, and how big is the hole?
 * p = { cal, ap, pen (nominal mm at muzzle), vr (retained velocity fraction, 0..1), dir: [dx,dy,dz] unit velocity in the SHIP frame (x port, z bow),
 *       localZ, localX, y (m above waterline) }
 * returns null (no hole) or { s, y, zone, thick, margin, partial }.   ricochet -> { ricochet: true }
 */
export function holeFromHit(def, p, rnd = Math.random) {
  const band = 0.7 + 0.16 * def.freeboard;                    // a hole floods fully if it is near / under the waterline (spray + roll of a real hull)
  if (p.cal < (def.cls === "pt" ? 12 : 20)) return null;                                // MG / autocannon rounds do not hole a hull in this game scale
  if (p.y > def.freeboard * 1.05) return null;                // superstructure: no effect on the buoyancy
  const high = p.y > band + 0.4 * def.freeboard * (p.cal >= 150 ? 1 : 0);   // a hit on the hull side ABOVE the waterline: blast and splinters open the seams below (smaller hole)
  let r = holeFromHit2(def, p, rnd);
  if (!r && rnd() < 0.4) r = { s: Math.pow(p.cal / 100, 1.7) * 0.22, y: p.y, zone: "shock", thick: 0, margin: 0, partial: true };   // plate held, but the blow springs rivets and seams: a slow leak
  if (r && !r.ricochet) r.s *= (high ? 0.3 : 1) * FLOOD.HOLE_K;
  return r;
}
function holeFromHit2(def, p, rnd) {
  const A = hullArmourAt(def, p.localZ, p.y);
  const endOn = Math.abs(p.localZ) > def.length * 0.5 * 0.9;
  const cos = clamp(endOn ? Math.abs(p.dir[2]) : Math.abs(p.dir[0]), 0.12, 1);      // angle between the flight path and the plate normal
  const thick = A.mm / Math.pow(cos, 0.85);                                          // effective thickness along the path
  const penNow = p.pen * Math.pow(clamp(p.vr ?? 1, 0.3, 1.05), 1.35);
  const sBase = Math.pow(p.cal / 100, 1.7);
  if (p.ap) {
    const m = penNow / thick;
    if (m >= 1) return { s: sBase * 0.8 * clamp(0.78 + 0.2 * (m - 1), 0.78, 1.3), y: p.y, zone: A.zone, thick, margin: m, partial: false };
    if (m >= 0.72 && rnd() < 0.45 * (m - 0.72) / 0.28) return { s: sBase * 0.2, y: p.y, zone: A.zone, thick, margin: m, partial: true };    // plates sprung, seams open
    return null;
  }
  // contact-fuzed HE: bursts ON the plate. Pen is only ~20 % of the calibre, so it holes plating and only dents a belt
  const m = penNow / thick;
  if (m >= 0.8) { if (rnd() < 0.78) return { s: sBase * 1.15 * clamp(0.8 + 0.3 * (m - 0.8), 0.8, 1.5), y: p.y, zone: A.zone, thick, margin: m, partial: false }; return null; }
  if (m >= 0.4 && rnd() < 0.5 * (m - 0.4) / 0.4) return { s: sBase * 0.35, y: p.y, zone: A.zone, thick, margin: m, partial: true };
  return null;
}
/** torpedo / mine warhead (kg): a big hole in the nearest compartments; armoured hulls have anti-torpedo bulges */
export function torpedoHoleSize(def, warheadKg) {
  const red = 1 - Math.min(0.35, (def.armor || 0) / 450);
  return clamp(Math.pow(warheadKg / 280, 0.8) * 13, 4, 30) * red;
}
/** missile / bomb warhead: only low sea-skimming hits reach the waterline */
export function missileHoleSize(def, warheadKg) { return clamp(Math.pow(warheadKg / 180, 0.9) * 2.2, 0.4, 6); }

// ------------------------------------------------------------------ state ------------------------------------------------------------------
export function propLayout(def) {
  const L = def.length, B = def.beam;
  const n = def.cls === "pt" || L < 30 ? 3 : ((def.cls === "ca" || def.cls === "bb") && def.year < 1960 ? 4 : 2);
  const xs = n === 2 ? [B * 0.2, -B * 0.2] : n === 3 ? [B * 0.25, 0, -B * 0.25] : [B * 0.3, B * 0.12, -B * 0.12, -B * 0.3];
  return xs.map((x) => ({ x, z: -L * 0.46, alive: true }));
}
export function createFlood(def) {
  const L = def.length, B = def.beam, DR = Math.max(1, def.draft);
  const n = clamp(Math.round(L / 28), 3, 8);
  const comps = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const z = -L / 2 + L * (i + 0.5) / n, zn = 2 * z / L;
    const dK = 1 - 0.6 * Math.pow(Math.abs(zn), 2.6);
    for (const side of [1, -1]) {
      const w = hullHW(def, z) * dK;
      comps.push({ i, side, z, zn, cap: w, w: 0, holes: [] }); sum += w;
    }
  }
  const volRef = 756, vol = L * B * DR * 0.55;
  for (const c of comps) { c.cap /= sum; c.volK = clamp(volRef / (vol * c.cap), 0.25, 4); }
  const dk0 = deckClearance(def, { sink: 0, pitch: 0, roll: 0 });
  const sf = clamp(Math.pow(100 / L, 0.9), 1, 3.5);                       // small hulls take the water in much faster (less volume, thin plating) and have little reserve buoyancy
  return { n, comps, sf, props: propLayout(def), dk0, dk: dk0, dkv: deckEdgeHeights(def, { sink: 0, pitch: 0, roll: 0 }), F: 0, trim: 0, list: 0, pitch: 0, roll: 0, sink: 0, speedMult: 1, thrustMult: 1, founder: 0, holeCount: 0,
    repair: null, pump: null, kits: FLOOD.KITS, pumpCd: 0, kitCd: 0, mods: createMods(def) };
}
const compAt = (fs, localZ, localX, def) => {
  const n = fs.n, st = clamp(Math.floor((localZ / def.length + 0.5) * n), 0, n - 1);
  return fs.comps[st * 2 + (localX >= 0 ? 0 : 1)];
};
/** punch a hole of size s at (localZ, localX); returns the compartment (or null) */
export function addHole(fs, def, localZ, localX, s) {
  const c = compAt(fs, localZ, localX, def);
  if (!c) return null;
  if (c.holes.length >= FLOOD.MAX_HOLES_PER_COMP) { // merge into the smallest
    let k = 0; for (let i = 1; i < c.holes.length; i++) if (c.holes[i].s < c.holes[k].s) k = i;
    c.holes[k].s += s * 0.6;
  } else c.holes.push({ s, z: localZ, x: localX });
  fs.holeCount = countHoles(fs);
  return c;
}
/** torpedo: full hole in the struck compartment, half in the neighbours along the keel, a quarter on the other side (shock) */
export function addTorpedoHole(fs, def, localZ, localX, s) {
  const c = addHole(fs, def, localZ, localX, s);
  if (!c) return null;
  const i0 = c.i, side = c.side;
  for (const di of [-1, 1]) { const i = i0 + di; if (i < 0 || i >= fs.n) continue; const q = fs.comps[i * 2 + (side > 0 ? 0 : 1)]; q.holes.push({ s: s * 0.5, z: q.z, x: side * def.beam * 0.35 }); }
  const o = fs.comps[i0 * 2 + (side > 0 ? 1 : 0)]; o.holes.push({ s: s * 0.25, z: o.z, x: -side * def.beam * 0.35 });
  fs.holeCount = countHoles(fs);
  return c;
}
export function countHoles(fs) { let n = 0; for (const c of fs.comps) n += c.holes.length; return n; }
export function totalHoleSize(fs) { let n = 0; for (const c of fs.comps) for (const h of c.holes) n += h.s; return n; }

/** a shell fragment / hit near the stern can break a screw. Returns the index broken (or -1) */
export function maybeBreakProp(fs, def, p, rnd = Math.random) {
  const zn = p.localZ / (def.length * 0.5);
  if (zn > -0.6) return -1;
  if (p.y > 0.8 + 0.1 * def.freeboard) return -1;                       // screws are below the waterline
  const alive = fs.props.filter((q) => q.alive).length; if (!alive) return -1;
  const chance = p.torpedo ? 0.65 : clamp(0.12 + p.cal / 180, 0.1, 0.85) * (p.ap ? 0.8 : 1);
  if (rnd() > chance) return -1;
  let best = -1, bd = 1e9;
  fs.props.forEach((q, i) => { if (!q.alive) return; const d = Math.abs(q.x - p.localX); if (d < bd) { bd = d; best = i; } });
  if (best >= 0) fs.props[best].alive = false;
  return best;
}
export function propsAlive(fs) { let n = 0; for (const q of fs.props) if (q.alive) n++; return n; }

// ------------------------------------------------------------------ repair kit -----------------------------------------------------------------
const CLS_REPAIR = { pt: 0.7, dd: 1.0, ca: 1.25, bb: 1.5 };
export function repairPlan(fs, def) {
  const k = CLS_REPAIR[def.cls] || 1;
  const items = [];
  for (const c of fs.comps) for (const h of c.holes) items.push({ kind: "hole", ref: h, comp: c, dur: (1.2 + 1.4 * Math.pow(h.s, 0.6)) * k });
  items.sort((a, b) => a.ref.s - b.ref.s);
  fs.props.forEach((q, i) => { if (!q.alive) items.push({ kind: "prop", ref: q, idx: i, dur: 6 * k }); });
  // weapons and sensors: destroyed modules first (a bigger job), then the merely damaged ones
  const mods = fs.mods || [];
  mods.forEach((q, i) => { if (q.dead) items.push({ kind: "mod", ref: q, idx: i, dur: (3.5 + 1.8 * Math.sqrt(q.max / 400)) * k }); });
  mods.forEach((q, i) => { if (!q.dead && q.hp < q.max - 0.5) items.push({ kind: "mod", ref: q, idx: i, dur: (1.2 + 0.8 * Math.sqrt(q.max / 400)) * k * (1 - q.hp / q.max * 0.5) }); });
  for (const it of items) it.dur *= FLOOD.REPAIR_SPEED;
  let t = 2.5 * k * FLOOD.REPAIR_SPEED;                                 // setting up the damage-control party
  for (const it of items) { t += it.dur; it.at = t; }
  return { items, total: t, t: 0 };
}
export function canUseKit(fs) { return fs.kits > 0 && !fs.repair && fs.kitCd <= 0 && needsKit(fs); }
/** something a kit can fix: holes, screws, broken or damaged modules */
export function needsKit(fs) { return fs.holeCount > 0 || propsAlive(fs) < fs.props.length || modsDamaged(fs.mods || []); }
export function startKit(fs, def) {
  if (!canUseKit(fs)) return false;
  fs.kits--; fs.repair = repairPlan(fs, def);
  return true;
}
/** advances the repair; returns the list of {kind, ref} that were fixed this step */
export function stepRepair(fs, dt) {
  const R = fs.repair; if (!R) return [];
  R.t += dt;
  const done = [];
  for (const it of R.items) {
    if (it.fixed || R.t < it.at) continue;
    it.fixed = true;
    if (it.kind === "hole") { const a = it.comp.holes.indexOf(it.ref); if (a >= 0) it.comp.holes.splice(a, 1); }
    else if (it.kind === "mod") { it.ref.hp = it.ref.dead ? it.ref.max * 0.75 : it.ref.max; it.ref.dead = false; }
    else it.ref.alive = true;
    done.push(it);
  }
  if (done.length) fs.holeCount = countHoles(fs);
  if (R.t >= R.total || R.items.every((i) => i.fixed)) { fs.repair = null; fs.kitCd = FLOOD.KIT_COOLDOWN; }
  return done;
}

// ------------------------------------------------------------------ pump -------------------------------------------------------------------------
export function canUsePump(fs) { return !fs.pump && fs.pumpCd <= 0 && fs.F > 0.004; }
export function startPump(fs, def) {
  if (!canUsePump(fs)) return false;
  const T = FLOOD.PUMP_TIME[def.cls] || 55;
  fs.pump = { t: 0, max: T * 2.4, rate: 1 / T, F0: fs.F };          // rate: fraction of a totally full ship removed per second
  return true;
}
function drain(fs, amount) {
  // take the water from the fullest compartments first-ish (proportional to the water they hold)
  let held = 0; for (const c of fs.comps) held += c.w * c.cap;
  if (held <= 1e-9) return 0;
  const take = Math.min(amount, held);
  const k = take / held;
  for (const c of fs.comps) c.w = Math.max(0, c.w - c.w * k);
  return take;
}

// ------------------------------------------------------------------ the physics step -------------------------------------------------------------------
/** ctx = { sp: speed / top speed (0..1), dt }. Returns the events { founder, pumpDone } */
export function stepFlood(fs, def, dt, ctx = {}) {
  const sp = clamp(ctx.sp || 0, 0, 1.2);
  const out = { pumpDone: false, kitDone: false };
  const F0 = fs.F;
  // inflow (fills the compartment through its holes; slower as it fills; faster when the ship is low in the water or moving fast)
  for (const c of fs.comps) {
    if (!c.holes.length || c.w >= 1) continue;
    let S = 0; for (const h of c.holes) S += h.s;
    const head = 1 + 0.8 * F0 + 0.35 * sp;
    c.w = Math.min(1, c.w + FLOOD.K * S * Math.pow(1 - c.w, 0.6) * head * c.volK * fs.sf * dt);
  }
  // water spills across the centreline slowly (cross-flooding of the ballast tanks, keeps the list from running away)
  for (let i = 0; i < fs.n; i++) {
    const a = fs.comps[i * 2], b = fs.comps[i * 2 + 1], d = (a.w - b.w) * 0.02 * dt;
    a.w = clamp(a.w - d, 0, 1); b.w = clamp(b.w + d, 0, 1);
  }
  // water creeps over the bulkheads towards the neighbouring compartments (leaky / damaged bulkheads): the faster the fuller the compartment is
  for (let side = 0; side < 2; side++) for (let i = 0; i < fs.n - 1; i++) {
    const a = fs.comps[i * 2 + side], b = fs.comps[(i + 1) * 2 + side];
    const hi = Math.max(a.w, b.w); if (hi < 0.12) continue;
    const d = (a.w - b.w) * FLOOD.SPILL_LONG * (0.6 + 5 * hi * hi) * dt;
    a.w = clamp(a.w - d, 0, 1); b.w = clamp(b.w + d, 0, 1);
  }
  // pump
  if (fs.pump) {
    const P = fs.pump; P.t += dt;
    drain(fs, P.rate * dt);
    let F = 0; for (const c of fs.comps) F += c.w * c.cap;
    if (F < 0.0015 || P.t >= P.max) { fs.pump = null; fs.pumpCd = FLOOD.PUMP_COOLDOWN; out.pumpDone = true; for (const c of fs.comps) if (c.w < 0.003) c.w = 0; }
  } else if (fs.pumpCd > 0) fs.pumpCd = Math.max(0, fs.pumpCd - dt);
  if (!fs.repair && fs.kitCd > 0) fs.kitCd = Math.max(0, fs.kitCd - dt);
  out.fixed = stepRepair(fs, dt);
  if (out.fixed.length && !fs.repair) out.kitDone = true;
  // integrate the state
  let F = 0, T = 0, Lw = 0;
  for (const c of fs.comps) { const m = c.w * c.cap; F += m; T += m * c.zn; Lw += m * c.side; }
  fs.F = F; fs.trim = T; fs.list = Lw;
  const target = { pitch: 0.75 * T, roll: -1.0 * Lw, sink: F * def.freeboard * FLOOD.SINK_K * (1 + 0.45 * (fs.sf - 1)) };
  const k = 1 - Math.exp(-dt * 0.9);                                    // the hull takes a few seconds to settle
  fs.pitch += (target.pitch - fs.pitch) * k; fs.roll += (target.roll - fs.roll) * k; fs.sink += (target.sink - fs.sink) * k;
  fs.speedMult = 1 - 0.45 * Math.pow(F, 1.2);
  fs.thrustMult = propsAlive(fs) === 0 ? 0 : Math.pow(propsAlive(fs) / fs.props.length, 1 / 3);
  const heights = deckEdgeHeights(def, fs); let dk = 1e9; for (const h of heights) if (h < dk) dk = h;
  fs.dk = dk; fs.dkv = heights;
  out.warn = !fs.warned && dk < fs.dk0 * 0.35 ? (fs.warned = true) : false;           // the deck edge is close to the water: warning
  if (fs.warned && dk > fs.dk0 * 0.55) fs.warned = false;
  if (!fs.founder && dk <= FLOOD.SUNK_AT) { fs.founder = 1; out.founder = true; }   // a thin sheet of water over the deck = sunk
  return out;
}
/** after resupply: kits back, pump ready again (water and holes stay: they are damage, not supplies) */
export function rearmFlood(fs) { fs.kits = FLOOD.KITS; fs.pumpCd = 0; fs.kitCd = 0; }
/** resupply: the damage-control teams seal a share of the holes and the pumps take a share of the water out */
export function resupplyFlood(fs, holeFrac = 0.5, waterFrac = 0.4) {
  const all = []; for (const c of fs.comps) for (const h of c.holes) all.push({ c, h });
  all.sort((a, b) => a.h.s - b.h.s);
  const n = Math.ceil(all.length * holeFrac);
  for (let i = 0; i < n; i++) { const k = all[i].c.holes.indexOf(all[i].h); if (k >= 0) all[i].c.holes.splice(k, 1); }
  fs.holeCount = countHoles(fs);
  for (const c of fs.comps) c.w *= 1 - waterFrac;
  // the yard crews also patch up the weapons: every damaged module is mended, half of the destroyed ones come back (the cheapest first)
  const dead = (fs.mods || []).filter((q) => q.dead).sort((a, b) => a.max - b.max);
  for (let i = 0; i < Math.ceil(dead.length * holeFrac); i++) { dead[i].dead = false; dead[i].hp = dead[i].max * 0.75; }
  for (const q of fs.mods || []) if (!q.dead) q.hp = q.max;
}
/** a wreck-free reset (respawn) */
export function resetFlood(fs, def) { const n = createFlood(def); for (const k of Object.keys(n)) fs[k] = n[k]; }

/** compact network form: fill % per compartment, holes per compartment, props alive mask, kits, pump/repair progress (client HUD + 3D feedback) */
export function snapFlood(fs) {
  let mask = 0; fs.props.forEach((q, i) => { if (q.alive) mask |= 1 << i; });
  return {
    w: fs.comps.map((c) => Math.round(c.w * 100)), h: fs.comps.map((c) => c.holes.length),
    p: mask, pn: fs.props.length, k: fs.kits, F: Math.round(fs.F * 1000) / 1000, dk: Math.round(fs.dk * 10) / 10, d0: Math.round(fs.dk0 * 10) / 10, v: (fs.dkv || []).map((h) => Math.round(h * 10)),
    rp: fs.repair ? Math.round(clamp(fs.repair.t / fs.repair.total, 0, 1) * 100) : -1,
    pp: fs.pump ? Math.round(clamp(1 - fs.F / Math.max(0.001, fs.pump.F0 || fs.F || 1), 0, 1) * 100) : -1, pc: Math.ceil(fs.pumpCd), kc: Math.ceil(fs.kitCd),
    md: (fs.mods || []).map((q) => (q.dead ? 0 : Math.max(1, Math.round(q.hp / q.max * 100))))
  };
}
