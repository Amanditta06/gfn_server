// =========================================================================
// ha/navalPhysics.js — HEAVY AIR Naval shared physics (server authority + client prediction + bots)
//   * ship kinematics: engine telegraph, inertia, rudder, turning radius per hull, speed bleed in turns, groundings
//   * navigability: coast-distance field per map, naval map planning (spawns + capture spots)
//   * ballistics helpers: gun elevation for a target range, shell flight, segment-vs-ship hit test
// =========================================================================
import { HA_CONFIG, getMapDef, sampleTerrainHeight, isWaterAt } from "./catalog.js";
import { NAVAL_CONFIG } from "./ships.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const HALF = HA_CONFIG.mapHalfSize;
const CELL = 100;                                  // coast field cell (m)
const GN = Math.ceil((2 * HALF) / CELL);

// ------------------------------------------------------------------ coast distance field -------------------------------------------------
const fieldCache = new Map();
export function mapHasSea(mapId) { const m = getMapDef(mapId); return m && m.waterLevel !== null && m.waterLevel !== undefined; }
export function getSeaField(mapId) {
  if (fieldCache.has(mapId)) return fieldCache.get(mapId);
  const water = new Uint8Array(GN * GN);
  let nWater = 0;
  if (mapHasSea(mapId)) {
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
      if (isWaterAt(x, z, mapId)) { water[j * GN + i] = 1; nWater++; }
    }
  }
  // chamfer distance transform: distance (in cells) from every water cell to the nearest land cell; the map edge counts as land
  const d = new Float32Array(GN * GN);
  const INF = 1e6;
  for (let k = 0; k < d.length; k++) d[k] = water[k] ? INF : 0;
  const A = 1, Bd = 1.4142;
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const k = j * GN + i; if (!water[k]) continue;
    let v = d[k];
    v = Math.min(v, (i === 0 || j === 0 ? 0 : 0) + (i === 0 ? A : d[k - 1] + A), (j === 0 ? A : d[k - GN] + A));
    if (i > 0 && j > 0) v = Math.min(v, d[k - GN - 1] + Bd);
    if (i < GN - 1 && j > 0) v = Math.min(v, d[k - GN + 1] + Bd);
    d[k] = v;
  }
  for (let j = GN - 1; j >= 0; j--) for (let i = GN - 1; i >= 0; i--) {
    const k = j * GN + i; if (!water[k]) continue;
    let v = d[k];
    v = Math.min(v, (i === GN - 1 ? A : d[k + 1] + A), (j === GN - 1 ? A : d[k + GN] + A));
    if (i < GN - 1 && j < GN - 1) v = Math.min(v, d[k + GN + 1] + Bd);
    if (i > 0 && j < GN - 1) v = Math.min(v, d[k + GN - 1] + Bd);
    d[k] = v;
  }
  const f = {
    mapId, water, d, nWater, frac: nWater / (GN * GN),
    // metres to the nearest coast (0 on land)
    dist(x, z) {
      const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
      if (i < 0 || j < 0 || i >= GN || j >= GN) return 0;
      const k = j * GN + i; return water[k] ? d[k] * CELL : 0;
    }
  };
  fieldCache.set(mapId, f);
  return f;
}
export function shipMargin(def) { return 24 + def.length * 0.42 + def.draft * 3; }     // m of open water a hull needs around its centre
export function canSailAt(field, x, z, def) { return field.dist(x, z) >= shipMargin(def); }

// ------------------------------------------------------------------ naval map plan ------------------------------------------------------
const planCache = new Map();
export function planNavalMap(mapId) {
  if (planCache.has(mapId)) return planCache.get(mapId);
  const f = getSeaField(mapId);
  const plan = { mapId, ok: false, spawns: { blue: [], red: [] }, spots: [], frac: f.frac };
  if (!mapHasSea(mapId) || f.frac < 0.12) { planCache.set(mapId, plan); return plan; }
  const OPEN = 7;                                    // cells (700 m) of clearance for "open water"
  // largest connected component of "open water" (4-connected flood fill)
  const label = new Int32Array(GN * GN);
  let best = 0, bestId = 0, id = 0;
  const stack = [];
  for (let s = 0; s < GN * GN; s++) {
    if (label[s] || f.d[s] < OPEN || !f.water[s]) continue;
    id++; let cnt = 0; stack.length = 0; stack.push(s); label[s] = id;
    while (stack.length) {
      const k = stack.pop(); cnt++;
      const i = k % GN, j = (k / GN) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
        const nk = nj * GN + ni;
        if (!label[nk] && f.water[nk] && f.d[nk] >= OPEN) { label[nk] = id; stack.push(nk); }
      }
    }
    if (cnt > best) { best = cnt; bestId = id; }
  }
  if (best < 400) { planCache.set(mapId, plan); return plan; }
  const cells = [];
  for (let k = 0; k < GN * GN; k++) if (label[k] === bestId) cells.push(k);
  const cx = (k) => -HALF + ((k % GN) + 0.5) * CELL, cz = (k) => -HALF + (((k / GN) | 0) + 0.5) * CELL;
  // team ends: north (red, -z) and south (blue, +z) like the airfields; use the 6 % extreme cells along z, then the centroid of those
  const sortedZ = cells.slice().sort((a, b) => cz(a) - cz(b));
  const take = Math.max(30, Math.floor(cells.length * 0.04));
  const endOf = (arr) => { let sx = 0, sz = 0; for (const k of arr) { sx += cx(k); sz += cz(k); } return { x: sx / arr.length, z: sz / arr.length }; };
  const redEnd = endOf(sortedZ.slice(0, take)), blueEnd = endOf(sortedZ.slice(-take));
  const nearestOpen = (x, z, clearance = OPEN, avoid = null) => {
    let bk = -1, bd = Infinity;
    for (const k of cells) { if (f.d[k] < clearance) continue; const dx = cx(k) - x, dz = cz(k) - z; const dd = dx * dx + dz * dz; if (dd < bd && (!avoid || avoid(cx(k), cz(k)))) { bd = dd; bk = k; } }
    return bk < 0 ? null : { x: cx(bk), z: cz(bk) };
  };
  const attempt = (redEnd, blueEnd) => {
    const out = { spawns: { blue: [], red: [] }, spots: [], lanesOk: true };
    const axX = blueEnd.x - redEnd.x, axZ = blueEnd.z - redEnd.z, axL = Math.hypot(axX, axZ) || 1;
    const ux = axX / axL, uz = axZ / axL;               // red -> blue
    const nx = -uz, nz = ux;                             // lateral
    const heading = (dx, dz) => Math.atan2(dx, dz);
    const midX = (redEnd.x + blueEnd.x) / 2, midZ = (redEnd.z + blueEnd.z) / 2;
    const sep = Math.min(axL, NAVAL_CONFIG.fleetSeparation);      // distance between the two fleets at the start
    const lineClear = (a, b, minD = 450) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 150); for (let i = 0; i <= n; i++) { if (f.dist(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n) < minD) return false; } return true; };
    const seeds = {};
    for (const [team, sgn] of [["red", -1], ["blue", 1]]) {
      const c0 = nearestOpen(midX + ux * sgn * sep / 2, midZ + uz * sgn * sep / 2, 9) || nearestOpen(midX + ux * sgn * sep / 2, midZ + uz * sgn * sep / 2);
      seeds[team] = c0;
      const h = heading(-sgn * ux, -sgn * uz);
      for (let n = 0; n < 8; n++) {
        const off = (n - 3.5) * 260;
        let p = { x: c0.x + nx * off, z: c0.z + nz * off };
        if (f.dist(p.x, p.z) < 500) p = nearestOpen(p.x, p.z, 6) || c0;
        out.spawns[team].push({ x: p.x, z: p.z, h });
      }
    }
    // capture spots between the two fleets, snapped to open water of the main basin
    const names = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO"];
    const used = [];
    [0.25, 0.5, 0.75].slice(0, NAVAL_CONFIG.spotCount).forEach((t, n) => {
      const tx = seeds.red.x + (seeds.blue.x - seeds.red.x) * t, tz = seeds.red.z + (seeds.blue.z - seeds.red.z) * t;
      const p = nearestOpen(tx, tz, 8, (x, z) => used.every((u) => Math.hypot(u.x - x, u.z - z) > 1800));
      if (p) { used.push(p); out.spots.push({ id: `sp${n}`, name: names[n], x: p.x, z: p.z }); }
    });
    // every fleet start must have a clear sea lane to every spot (bots steer by line of sight + coast avoidance, they do not path-find)
    for (const team of ["blue", "red"]) for (const sp of out.spots) if (!lineClear(seeds[team], sp)) out.lanesOk = false;
    out.axis = { redEnd, blueEnd, len: axL, sep };
    out.ok = out.spots.length >= 2 && out.lanesOk && sep >= 6000;
    return out;
  };
  const cands = [[redEnd, blueEnd]];
  if (f.frac > 0.6) for (const off of [0, 4200, -4200, 6500, -6500]) for (const ang of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
    const ux = Math.sin(ang), uz = Math.cos(ang), r = HALF * 0.7, lx = -uz * off, lz = ux * off;
    cands.push([{ x: -ux * r + lx, z: -uz * r + lz }, { x: ux * r + lx, z: uz * r + lz }]);
  }
  let chosen = null;
  for (const [re, be] of cands) { const o = attempt(re, be); if (o.ok) { chosen = o; break; } if (!chosen) chosen = o; }
  Object.assign(plan, chosen);
  planCache.set(mapId, plan);
  return plan;
}
export function navalMapIds() {
  return Object.keys(getMapDefAll()).filter((id) => planNavalMap(id).ok);
}
import { MAPS } from "./catalog.js";
function getMapDefAll() { return MAPS; }

// ------------------------------------------------------------------ ship kinematics -----------------------------------------------------
export function createShipState(def, x, z, hdg = 0) {
  return { x, z, hdg, u: 0, r: 0, rud: 0, thr: 0, thrCmd: 0, roll: 0, pitch: 0, grounded: 0 };
}
export function shipForward(s) { return { x: Math.sin(s.hdg), z: Math.cos(s.hdg) }; }

const CAP_R = { pt: 0.68, dd: 0.23, ca: 0.195, bb: 0.15 };       // max yaw rate rad/s per class

// inp: { thr: -1..1 (target telegraph setting), rud: -1..1 (+1 = turn LEFT / port = heading increases, -1 = turn right / starboard) }
// World convention (same as the aircraft): heading 0 = +z, forward = (sin h, cos h), "left" = (cos h, -sin h); relative bearings are positive towards port.
export function stepShipKinematics(s, def, inp, dt, field, opts = {}) {
  const maxU = def.maxSpeed;
  const dmg = opts.speedMult === undefined ? 1 : opts.speedMult;            // engine damage / flooding slow the ship down
  s.thrCmd = clamp(inp.thr ?? 0, -1, 1);
  const rudCmd = clamp(inp.rud ?? 0, -1, 1);
  // ---- engine telegraph -> target surge speed (non-linear at the top: the last knots need a lot of power)
  const t = s.thrCmd;
  const thrust = opts.thrust === undefined ? 1 : clamp(opts.thrust, 0, 1);      // share of the propellers still turning (broken screws): 0 = dead in the water
  const uTarget = (t >= 0 ? Math.pow(t, 0.92) * maxU : -Math.pow(-t, 0.9) * def.reverseSpeed) * dmg * thrust;
  const tau = def.accelTime / 2.3;
  if (thrust <= 0.001) {
    // no screw: the ship only COASTS. Hull drag grows with the square of the speed, so a fast ship sheds speed quickly at first and then creeps to a stop
    const c = 1 / (tau * 5.5 * maxU), au = Math.abs(s.u);
    s.u -= Math.sign(s.u) * Math.min(au, (c * au * au + 0.004 * au) * dt);
  } else {
    const braking = Math.abs(uTarget) < Math.abs(s.u) || uTarget * s.u < 0;
    const k = braking ? (uTarget * s.u < 0 || Math.abs(uTarget) < 0.1 * maxU ? 1.0 / (tau * 0.9) : 1.0 / (tau * 1.8)) : 1.0 / tau;
    s.u += (uTarget - s.u) * Math.min(1, k * dt);
  }
  // ---- rudder
  const rudRate = 1 / (0.9 + def.length / 110);                   // full travel in ~1-3 s
  s.rud += clamp(rudCmd - s.rud, -rudRate * dt, rudRate * dt);
  // ---- yaw rate: rudder x (speed / turning radius), with prop-wash authority at low speed
  const speedAbs = Math.abs(s.u);
  const wMax = Math.min(CAP_R[def.cls] || 0.2, (speedAbs / def.rMin) * 1.35);
  const authority = clamp(0.30 + 0.70 * speedAbs / Math.max(1, 0.30 * maxU), 0.30, 1);
  const lowSpeedBoost = speedAbs < 0.12 * maxU && Math.abs(s.thrCmd) > 0.05 && thrust > 0.001 ? 0.5 * (CAP_R[def.cls] || 0.2) * 0.25 : 0;
  let rTarget = s.rud * (wMax * authority + lowSpeedBoost) * (s.u >= -0.01 ? 1 : -1);
  if (opts.yawBias && thrust > 0.001) rTarget += opts.yawBias * 0.30 * (CAP_R[def.cls] || 0.2) * clamp(s.u / (0.3 * maxU), 0, 1);   // lopsided thrust (one side's screws gone) pulls the bow round
  const tauR = 0.45 + def.length / 140;
  s.r += (rTarget - s.r) * Math.min(1, dt / tauR);
  // ---- speed bleed in turns (rudder drag)
  if (speedAbs > 1) s.u *= 1 - Math.min(0.6, def.turnBleed * Math.abs(s.r) * dt * (1 + 0.6 * Math.abs(s.rud)));
  // ---- integrate
  const prevX = s.x, prevZ = s.z, prevH = s.hdg;
  s.hdg += s.r * dt;
  if (s.hdg > Math.PI * 2) s.hdg -= Math.PI * 2; else if (s.hdg < 0) s.hdg += Math.PI * 2;
  const fx = Math.sin(s.hdg), fz = Math.cos(s.hdg);
  let nx = s.x + fx * s.u * dt, nz = s.z + fz * s.u * dt;
  // ---- coast / map edge: slide along the shore, stop if wedged; grounding damage scales with the impact speed
  s.grounded = 0;
  let impact = 0;
  const lim = HALF - 150;
  if (field) {
    const bowOff = def.length * 0.5, m = shipMargin(def) * 0.55;
    const okAt = (px, pz) => Math.abs(px) < lim && Math.abs(pz) < lim && field.dist(px, pz) >= m && field.dist(px + fx * bowOff, pz + fz * bowOff) >= m * 0.75 && field.dist(px - fx * bowOff, pz - fz * bowOff) >= m * 0.75;
    if (!okAt(nx, nz)) {
      if (okAt(nx, s.z)) nz = s.z;
      else if (okAt(s.x, nz)) nx = s.x;
      else { nx = prevX; nz = prevZ; s.hdg = prevH; }
      impact = Math.abs(s.u);
      s.grounded = 1;
      s.u *= 0.55;                                            // scraping the shoal
      if (okAt(prevX, prevZ) === false) { /* already wedged: let the player reverse out */ }
    }
  } else {
    nx = clamp(nx, -lim, lim); nz = clamp(nz, -lim, lim);
  }
  s.x = nx; s.z = nz;
  // visual attitude (server does not need it): heel into / out of the turn
  const heel = -s.r * speedAbs * (def.cls === "pt" ? 0.020 : 0.010);
  s.roll += (clamp(heel, -0.35, 0.35) - s.roll) * Math.min(1, dt * 2.5);
  return { impact };
}

// speed (m/s) -> real knots shown on the HUD
export function toKnots(u) { return Math.abs(u) / NAVAL_CONFIG.speedScale / 0.5144; }

// ------------------------------------------------------------------ ballistics -----------------------------------------------------------
// elevation (rad) for a flat-fire shot at horizontal range R with muzzle velocity v and height difference dh (target - muzzle); low trajectory.
export function gunElevation(v, R, dh = 0) {
  const g = NAVAL_CONFIG.gravity;
  // solve  dh = R tan(a) - g R^2 / (2 v^2 cos^2 a)   for the low solution (iterate on the flat solution)
  let a = 0.5 * Math.asin(clamp(g * R / (v * v), 0, 1));
  for (let i = 0; i < 4; i++) {
    const c = Math.cos(a), tn = Math.tan(a);
    const f = R * tn - g * R * R / (2 * v * v * c * c) - dh;
    const df = R / (c * c) - g * R * R * tn / (v * v * c * c);
    if (Math.abs(df) < 1e-9) break;
    a -= f / df;
    a = clamp(a, 0.0005, 0.9);
  }
  return a;
}
export function shellFlightTime(v, a, R) { return R / (v * Math.cos(a)); }

// Lead solution: where to aim at a target that moves with constant velocity so that a shell of speed v lands on it. Returns {x,z,t,R}.
export function leadPoint(sx, sz, tx, tz, tvx, tvz, v) {
  let px = tx, pz = tz, t = 0;
  for (let i = 0; i < 6; i++) {
    const R = Math.hypot(px - sx, pz - sz);
    const a = gunElevation(v, Math.max(20, R));
    t = shellFlightTime(v, a, Math.max(20, R));
    px = tx + tvx * t; pz = tz + tvz * t;
  }
  return { x: px, z: pz, t, R: Math.hypot(px - sx, pz - sz) };
}

// 3D segment vs ship hull test. The hull is a rounded box in the ship's local frame. Returns {t, hitHeightFrac, localZ} or null.
export function segmentHitsShip(ship, def, ax, ay, az, bx, by, bz, waterY) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz); if (len < 1e-6) return null;
  const steps = Math.max(1, Math.ceil(len / Math.max(2.5, def.beam * 0.35)));
  const sh = Math.sin(ship.hdg), ch = Math.cos(ship.hdg);
  const halfL = def.length * 0.5, halfB = def.beam * 0.5;
  const top = waterY + def.freeboard + def.length * 0.06 + 2;          // superstructure top
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const px = ax + dx * f - ship.x, pz = az + dz * f - ship.z, py = ay + dy * f;
    const lz = px * sh + pz * ch, lx = px * ch - pz * sh;            // lz along the keel (+bow), lx to port (+x, like the models)
    if (py < waterY - def.draft * 0.9 || py > top) continue;
    const taper = Math.abs(lz) > halfL * 0.72 ? 1 - ((Math.abs(lz) - halfL * 0.72) / (halfL * 0.28)) * 0.75 : 1;
    if (Math.abs(lz) <= halfL && Math.abs(lx) <= halfB * Math.max(0.2, taper)) {
      return { t: f, localZ: lz, localX: lx, y: py - waterY, hFrac: clamp((py - (waterY - def.draft * 0.5)) / (top - (waterY - def.draft * 0.5)), 0, 1) };
    }
  }
  return null;
}
