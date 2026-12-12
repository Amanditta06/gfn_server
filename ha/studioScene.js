// =========================================================================
// ha/studioScene.js — HEAVY AIR "Cinema Studio": the pure scene engine (no DOM, no three.js, no audio).
//
// A scene is plain JSON: a map + weather + time of day, up to MAX_ENT vehicles (aircraft / ships) that follow routes, timed actions (guns, missiles, flares, explosions ...),
// up to 3 cameras (free keyframes / follow-and-alternate / orbit) and a cut list that says which camera is live when.
//
// EVERYTHING that moves is simulated with the game's OWN physics, driven by a bot-like pilot:
//   * aircraft : catalog.js stepFlightKinematics (the same function the server and the client prediction run) fed with the same inputs the bots use
//                (aim vector + throttle). Nothing is "protected": climb straight up on low power and the aircraft will stall, exactly as in a match.
//   * ships    : navalPhysics.js stepShipKinematics (engine telegraph, rudder, turning circle, speed bleed, shoals) + the sea field of the map.
// The whole scene is pre-simulated at 30 Hz into tracks, so the film is a pure function of the clock T: scrub, rewind, edit and replay freely.
// =========================================================================
import { AIRCRAFT, MAPS, getMapDef, sampleSurfaceHeight, stepFlightKinematics, quatFromHeading, quatNormalize, quatMultiply, quatFromAxisAngle, quatRotateVec, HA_CONFIG, TIME_OF_DAY } from "./catalog.js";
import { SHIPS } from "./ships.js";
import { createCombat, bombFall, MISSILE_SPEED as MSP } from "./studioCombat.js";
import { createShipState, stepShipKinematics, getSeaField, mapHasSea, toKnots } from "./navalPhysics.js";

export const STUDIO_VERSION = 1;
export const MAX_ENT = 16, MAX_CAM = 3, MAX_WP = 40, MAX_KEYS = 60, MAX_ACT = 200, MAX_CUTS = 80;
export const MAX_DURATION = 600, DT = 1 / 30;
export const CAM_COLORS = ["#38bdf8", "#f59e0b", "#a78bfa"];
export const WEATHERS = ["clear", "partly", "overcast", "rain", "storm"];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const smooth01 = (k) => k * k * (3 - 2 * k);
const D2R = Math.PI / 180;
const THR_RATE = 0.4;          // power lever travel per second when a waypoint changes the engine setting (0 -> 100 % in 2.5 s)

// ------------------------------------------------------------------------------------------------ catalogues
export const KNOT = 0.5144;
export function aircraftDef(id) { return AIRCRAFT[id] || null; }
export function shipDef(id) { return SHIPS[id] || null; }
export function mapIds() { return Object.keys(MAPS); }
export function seaMaps() { return mapIds().filter((m) => mapHasSea(m)); }
export function waterLevel(mapId) { const d = getMapDef(mapId); return d && d.waterLevel != null ? d.waterLevel : 0; }

/** speed limits of a vehicle in game m/s: { min, max, dive, stall } (ships: min = reverse) */
export function speedLimits(kind, type) {
  if (kind === "air") { const d = AIRCRAFT[type]; if (!d) return { min: 0, max: 300, dive: 300, stall: 0 }; return { min: Math.round(d.stallSpeed), max: d.maxSpeed, dive: d.diveMaxSpeed || d.maxSpeed, stall: d.stallSpeed }; }
  const d = SHIPS[type]; if (!d) return { min: 0, max: 15, dive: 15, stall: 0 };
  return { min: 0, max: d.maxSpeed, dive: d.maxSpeed, stall: 0 };
}

// ------------------------------------------------------------------------------------------------ scene construction / sanitising
let uid = 0;
const newId = (p) => p + (++uid).toString(36) + Math.floor(Math.random() * 1296).toString(36);

export function newCamera(i) {
  return { id: "c" + (i + 1), name: "Câmera " + (i + 1), mode: "keys", fov: 55, shake: 0,
    keys: [{ t: 0, x: 0, y: 200, z: -600, look: null, lx: 0, ly: 100, lz: 0, at: null, fov: 55, roll: 0, ease: "smooth" }],
    follow: { ents: [], every: 0, azim: 0, dist: 60, height: 14, lookAhead: 0, lag: 0.25 },
    orbit: { ent: null, radius: 90, height: 25, speed: 12, start: 0 } };
}
export function newScene(mapId = "midway_atoll") {
  return { v: STUDIO_VERSION, name: "Nova cena", map: mapId, weather: "clear", time: "noon", duration: 30, loop: false, fadeIn: 0.6, fadeOut: 0.6, letterbox: 0,
    ents: [], cams: [newCamera(0), newCamera(1), newCamera(2)], cuts: [{ t: 0, cam: 0, trans: "cut", dur: 0.5 }], actions: [] };
}
export function newEntity(kind, type, x, z, hdgDeg = 0) {
  const lim = speedLimits(kind, type);
  const e = { id: newId("e"), kind, type, name: "", team: 0, x, z, y: 0, hdg: hdgDeg, spd: kind === "air" ? Math.round(Math.max(lim.stall * 1.6, lim.max * 0.7)) : Math.round(lim.max * 0.6),
    t0: 0, route: [], loop: false };
  if (kind === "air") e.y = 900;
  return e;
}
export function newWaypoint(kind, type, x, z, y, spd) { const w = { x, z, spd }; if (kind === "air") w.y = y == null ? 900 : y; return w; }

function cleanWp(w, kind, lim) {
  const o = { x: clamp(num(w.x, 0), -HA_CONFIG.mapHalfSize, HA_CONFIG.mapHalfSize), z: clamp(num(w.z, 0), -HA_CONFIG.mapHalfSize, HA_CONFIG.mapHalfSize) };
  if (kind === "air") o.y = clamp(num(w.y, 900), 5, HA_CONFIG.maxCeiling + 400);
  if (w.thr != null && Number.isFinite(w.thr)) o.thr = kind === "air" ? clamp(w.thr, 0, 1) : clamp(w.thr, -1, 1);
  else o.spd = clamp(num(w.spd, kind === "air" ? lim.max * 0.7 : lim.max * 0.6), 0, kind === "air" ? lim.dive : lim.max);
  if (w.rad != null && Number.isFinite(w.rad)) o.rad = clamp(w.rad, 10, 5000);        // capture radius: how close it must pass to take the waypoint (absent = automatic, from the turning circle)
  if (kind === "air") { if (w.gear === 0 || w.gear === 1) o.gear = w.gear; if (w.flaps === 0 || w.flaps === 1 || w.flaps === 2) o.flaps = w.flaps; }
  return o;
}
/** Combat brain of one vehicle. mode "chase" = hunt the target and hold formation distance WITHOUT firing anything; "attack" = hunt and fire what is enabled.
 *  Everything is per-vehicle: guns / missiles (IR, radar or both, how many) / flares / evasive break, the fire window (scene seconds) and the distances. */
export function cleanAi(a, kind) {
  const air = kind === "air";
  const o = { mode: a.mode === "chase" ? "chase" : "attack", tgt: a.tgt ? String(a.tgt).slice(0, 24) : null,
    engage: clamp(num(a.engage, air ? 5000 : 12000), 200, 40000),            // the brain wakes up (leaves the route) when the target is closer than this
    skill: clamp(num(a.skill, 0.7), 0.1, 1),
    guns: a.guns !== false, missiles: a.missiles !== false, flares: a.flares !== false, evade: a.evade !== false,
    msl: a.msl === "ir" || a.msl === "rad" ? a.msl : "both",                  // air: which missile family may be fired
    maxMsl: clamp(Math.round(num(a.maxMsl, 99)), 0, 99),                       // missile salvo limit for this vehicle
    gunRate: clamp(num(a.gunRate, 1), 0.2, 1),                                 // 1 = fires whenever aligned, lower = shorter / rarer bursts
    dist: clamp(num(a.dist, air ? 450 : 0), 0, 20000),                         // chase: distance kept to the target (ships: 0 = automatic from gun range)
    from: clamp(num(a.from, 0), 0, MAX_DURATION), to: clamp(num(a.to, 0), 0, MAX_DURATION),   // fire window (to = 0: until the end)
    bombs: a.bombs !== false, stick: clamp(Math.round(num(a.stick, 4)), 1, 12) };                  // air: drop bombs on ships (stick = bombs per pass)
  for (const k of ["gunAmmo", "irN", "radN", "flareN", "bombN", "asmN"]) if (a[k] != null && Number.isFinite(a[k])) o[k] = clamp(Math.round(a[k]), 0, 5000);   // optional loadout overrides (absent = the vehicle's real loadout)
  return o;
}
const ACT_KINDS = ["fire", "missile", "flare", "bomb", "blast", "destroy", "burn"];
export function newAction(kind, ent, t) {
  const a = { id: newId("a"), kind, t, dur: kind === "fire" ? 3 : kind === "flare" ? 2 : 0, ent: ent || null, tgt: null, hit: true, kill: false, tx: 0, tz: 0, ty: 0, size: 1 };
  return a;
}

/** Returns a fresh, safe copy of any scene-like object (imports, localStorage, editor state). Unknown vehicles / maps are dropped or replaced. */
export function sanitizeScene(src) {
  const s = newScene();
  if (!src || typeof src !== "object") return s;
  s.name = String(src.name || "Cena").slice(0, 60);
  s.map = MAPS[src.map] ? src.map : s.map;
  s.weather = WEATHERS.includes(src.weather) ? src.weather : "clear";
  s.time = typeof src.time === "string" && TIME_OF_DAY[src.time] ? src.time : "noon";      // scenes saved before the time of day existed play at noon
  s.duration = clamp(num(src.duration, 30), 2, MAX_DURATION);
  s.loop = Boolean(src.loop);
  s.fadeIn = clamp(num(src.fadeIn, 0.6), 0, 5); s.fadeOut = clamp(num(src.fadeOut, 0.6), 0, 5); s.letterbox = clamp(num(src.letterbox, 0), 0, 0.2);
  const ids = new Set();
  s.ents = [];
  for (const e of Array.isArray(src.ents) ? src.ents.slice(0, MAX_ENT) : []) {
    if (!e || (e.kind !== "air" && e.kind !== "ship")) continue;
    if (e.kind === "air" ? !AIRCRAFT[e.type] : !SHIPS[e.type]) continue;
    let id = String(e.id || newId("e")).slice(0, 24); while (ids.has(id)) id = newId("e"); ids.add(id);
    const lim = speedLimits(e.kind, e.type);
    const o = { id, kind: e.kind, type: e.type, name: String(e.name || "").slice(0, 40), team: e.team === 1 ? 1 : 0,
      x: clamp(num(e.x, 0), -HA_CONFIG.mapHalfSize, HA_CONFIG.mapHalfSize), z: clamp(num(e.z, 0), -HA_CONFIG.mapHalfSize, HA_CONFIG.mapHalfSize), y: e.kind === "air" ? clamp(num(e.y, 900), 5, HA_CONFIG.maxCeiling + 400) : 0,
      hdg: num(e.hdg, 0) % 360, spd: clamp(num(e.spd, lim.max * 0.6), 0, e.kind === "air" ? lim.dive : lim.max), t0: clamp(num(e.t0, 0), 0, MAX_DURATION), loop: Boolean(e.loop),
      route: (Array.isArray(e.route) ? e.route.slice(0, MAX_WP) : []).filter((w) => w && typeof w === "object").map((w) => cleanWp(w, e.kind, lim)) };
    if (e.thr0 != null && Number.isFinite(e.thr0)) o.thr0 = clamp(e.thr0, 0, 1);
    if (e.kind === "air") {                                                    // starting attitude (degrees): pitch + = nose up, roll + = right wing down. Ships: heading only
      if (Number.isFinite(e.pitch) && e.pitch) o.pitch = clamp(e.pitch, -89, 89);
      if (Number.isFinite(e.roll) && e.roll) { let r = e.roll % 360; if (r > 180) r -= 360; if (r <= -180) r += 360; o.roll = r; }
    }
    if (e.ai && typeof e.ai === "object" && (e.ai.mode === "attack" || e.ai.mode === "chase")) o.ai = cleanAi(e.ai, e.kind);
    s.ents.push(o);
  }
  const has = (id) => id && ids.has(id);
  const hasT = (id) => has(id) || Boolean((() => { const p = parseProj(id); return p && (p.from === "*" || ids.has(p.from)); })());   // camera targets may also be projectile specs
  for (const o of s.ents) if (o.ai && o.ai.tgt && (!has(o.ai.tgt) || o.ai.tgt === o.id)) o.ai.tgt = null;
  const cams = Array.isArray(src.cams) ? src.cams.slice(0, MAX_CAM) : [];
  s.cams = [0, 1, 2].map((i) => {
    const c = cams[i], d = newCamera(i);
    if (!c || typeof c !== "object") return d;
    d.name = String(c.name || d.name).slice(0, 30);
    d.mode = c.mode === "follow" || c.mode === "orbit" ? c.mode : "keys";
    d.fov = clamp(num(c.fov, 55), 8, 110); d.shake = clamp(num(c.shake, 0), 0, 6);
    const keys = (Array.isArray(c.keys) ? c.keys.slice(0, MAX_KEYS) : []).filter((k) => k && typeof k === "object").map((k) => ({
      t: clamp(num(k.t, 0), 0, MAX_DURATION), x: num(k.x, 0), y: num(k.y, 100), z: num(k.z, 0), look: hasT(k.look) ? k.look : null, lx: num(k.lx, 0), ly: num(k.ly, 50), lz: num(k.lz, 0),
      at: hasT(k.at) ? k.at : null, fov: clamp(num(k.fov, d.fov), 8, 110), roll: clamp(num(k.roll, 0), -180, 180), ease: k.ease === "linear" || k.ease === "hold" ? k.ease : "smooth" }));
    keys.sort((a, b) => a.t - b.t);
    if (keys.length) d.keys = keys;
    const f = c.follow || {};
    d.follow = { ents: (Array.isArray(f.ents) ? f.ents : []).filter(hasT).slice(0, MAX_ENT), every: clamp(num(f.every, 0), 0, 120), azim: num(f.azim, 0), dist: clamp(num(f.dist, 60), 4, 4000),
      height: clamp(num(f.height, 14), -500, 2000), lookAhead: clamp(num(f.lookAhead, 0), -500, 2000), lag: clamp(num(f.lag, 0.25), 0, 3) };
    const o = c.orbit || {};
    d.orbit = { ent: hasT(o.ent) ? o.ent : null, radius: clamp(num(o.radius, 90), 5, 4000), height: clamp(num(o.height, 25), -500, 3000), speed: clamp(num(o.speed, 12), -180, 180), start: num(o.start, 0) };
    return d;
  });
  const cuts = (Array.isArray(src.cuts) ? src.cuts.slice(0, MAX_CUTS) : []).filter((k) => k && typeof k === "object").map((k) => ({
    t: clamp(num(k.t, 0), 0, MAX_DURATION), cam: clamp(Math.round(num(k.cam, 0)), 0, 2), trans: k.trans === "fade" ? "fade" : "cut", dur: clamp(num(k.dur, 0.5), 0.1, 4) }));
  cuts.sort((a, b) => a.t - b.t);
  if (!cuts.length || cuts[0].t > 0) cuts.unshift({ t: 0, cam: cuts.length ? cuts[0].cam : 0, trans: "cut", dur: 0.5 });
  s.cuts = cuts;
  s.actions = (Array.isArray(src.actions) ? src.actions.slice(0, MAX_ACT) : []).filter((a) => a && ACT_KINDS.includes(a.kind) && (a.kind === "blast" || has(a.ent))).map((a) => ({
    id: String(a.id || newId("a")).slice(0, 24), kind: a.kind, t: clamp(num(a.t, 0), 0, MAX_DURATION), dur: clamp(num(a.dur, 0), 0, 120), ent: has(a.ent) ? a.ent : null, tgt: has(a.tgt) ? a.tgt : null,
    hit: a.hit !== false, kill: Boolean(a.kill), n: clamp(Math.round(num(a.n, 1)), 1, 12), gap: clamp(num(a.gap, 0.2), 0.08, 3), tx: num(a.tx, 0), tz: num(a.tz, 0), ty: num(a.ty, 0), size: clamp(num(a.size, 1), 0.2, 6) }));
  return s;
}
export function sceneToJSON(scene) { return JSON.stringify(sanitizeScene(scene), null, 1); }
export function sceneFromJSON(text) { return sanitizeScene(JSON.parse(text)); }

// ------------------------------------------------------------------------------------------------ vehicles: the real physics, driven like a bot
// A flight state with every field stepFlightKinematics reads, initialised like the server's airborne spawn.
export function makeFlightState(def, x, y, z, hdgRad, speed, throttle, gearDown = false, pitchRad = 0, rollRad = 0) {
  // attitude = heading (about +y), then pitch (nose up = a NEGATIVE turn about the body x axis, +x = left wing), then roll (about the nose, + = right wing down)
  let q = quatFromHeading(hdgRad);
  if (pitchRad) q = quatMultiply(q, quatFromAxisAngle(1, 0, 0, -pitchRad));
  if (rollRad) q = quatMultiply(q, quatFromAxisAngle(0, 0, 1, rollRad));
  q = quatNormalize(q);
  const f = quatRotateVec(q, 0, 0, 1);                                        // the aircraft starts flying along its nose
  return { x, y, z, vx: f.x * speed, vy: f.y * speed, vz: f.z * speed, q, throttle, onGround: false, landStatus: "air", gearDown, gearRetractable: !(def.shape === "biplane" || def.shape === "triplane"),
    angVel: { p: 0, r: 0, y: 0 }, engSide: 0, parts: { wingL: 100, wingR: 100, tail: 100, engine: 100 }, fires: { wingL: 0, wingR: 0, tail: 0, engine: 0 }, flapStage: 0, flapL: 0, flapR: 0, flapBrokenL: false, flapBrokenR: false,
    abOn: false, brk: 0, wbk: 0, noseOver: 0, noseOverT: 0, tipStress: 0, propBroken: false, tipLuck: 1, cobraT: 0, cobraCool: 0, touchT: 0, liftGrace: 0, stalling: 0, stallDropSign: 1, manualRollBlend: 0,
    gForce: 1, gBlack: 0, gRed: 0, glocTimer: 0, peakG: 1, bombs: 0, gunMassKg: 0, input: null };
}

function trackAlloc(n, air) {
  const t = { n, dt: DT, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), hdg: new Float32Array(n), spd: new Float32Array(n), thr: new Float32Array(n) };
  if (air) { t.q = new Float32Array(n * 4); t.vx = new Float32Array(n); t.vy = new Float32Array(n); t.vz = new Float32Array(n); t.gd = new Uint8Array(n); t.fs = new Uint8Array(n); t.stall = new Float32Array(n); t.g = new Float32Array(n); }
  else { t.roll = new Float32Array(n); t.pitch = new Float32Array(n); t.rud = new Float32Array(n); t.r = new Float32Array(n); }
  return t;
}

/** The pilot: points the mouse-aim vector at the route (exactly the inputs the server bots send) and holds speed with the throttle — unless the waypoint gives a manual throttle.
 *  `view` + `combat` (optional): when the combat brain wants control it overrides the aim / speed / throttle; the physics call is the same. */
function makeAir(ent, scene, N, warn, view, combat) {
  const def = AIRCRAFT[ent.type], lim = speedLimits("air", ent.type);
  const route = ent.route, hdg0 = ent.hdg * D2R;
  const tr = trackAlloc(N, true); tr.t0 = ent.t0; tr.kind = "air"; tr.crashAt = -1; tr.crashKind = "";
  const st = makeFlightState(def, ent.x, ent.y, ent.z, hdg0, clamp(ent.spd, 0, lim.dive), ent.thr0 != null ? ent.thr0 : clamp(ent.spd / lim.max, 0.2, 1), false, (ent.pitch || 0) * D2R, (ent.roll || 0) * D2R);
  st.gearDown = !st.gearRetractable;                                                   // fixed-gear airframes always have the wheels out, like in a match
  let wi = 0, thrI = st.throttle, stallRun = 0, stallWarned = false, lastN = N, done = false;
  // Engine / speed orders: the vehicle starts with the entity's own setting; each waypoint's setting takes effect AFTER it is captured, and the
  // power lever moves towards it at THR_RATE (full travel in ~2.5 s: gradual, but not slow)
  const cmd = { thr: ent.thr0 != null ? ent.thr0 : null, spd: ent.spd };
  let thrLever = st.throttle;
  const reach = (w) => { if (w.thr != null) cmd.thr = w.thr; else if (w.spd != null) { cmd.thr = null; cmd.spd = w.spd; } if (w.gear != null) st.gearDown = Boolean(w.gear); if (w.flaps != null) st.flapStage = w.flaps; };
  const sync = () => { const q = st.q; view.x = st.x; view.y = st.y; view.z = st.z; view.vx = st.vx; view.vy = st.vy; view.vz = st.vz; view.spd = Math.hypot(st.vx, st.vy, st.vz);
    view.fx = 2 * (q.x * q.z + q.w * q.y); view.fy = 2 * (q.y * q.z - q.w * q.x); view.fz = 1 - 2 * (q.x * q.x + q.y * q.y); };
  sync();
  function step(i) {
    if (done) return;
    const tt = ent.t0 + i * DT;
    const w = route[wi];
    const spd = Math.hypot(st.vx, st.vy, st.vz);
    const ov = combat ? combat.control(view, tt) : null;
    let aim, ovSpd = null, ovThr = null;
    if (ov && ov.dead) { aim = { x: st.vx / (spd || 1), y: -0.15, z: st.vz / (spd || 1) }; ovThr = 0; }
    else if (ov) { aim = ov.aim; ovSpd = ov.spd; ovThr = ov.thr; }
    else if (w) {
      const dx = w.x - st.x, dy = (w.y != null ? w.y : st.y) - st.y, dz = w.z - st.z, hd = Math.hypot(dx, dz);
      const rArr = w.rad != null ? w.rad : Math.max(150, spd * spd / (9.81 * 4.5) * 1.1);       // always aims at the CENTRE; the radius only decides when it counts as reached
      if (hd < rArr) { reach(w); wi++; if (wi >= route.length && ent.loop) wi = 0; }
      const L = Math.hypot(dx, dy, dz) || 1; aim = { x: dx / L, y: dy / L, z: dz / L };
    } else {
      const L = spd || 1; aim = { x: st.vx / L, y: 0.0, z: st.vz / L };                      // end of the route: keep the heading, wings level
      const h = Math.hypot(aim.x, aim.z) || 1; aim.x /= h; aim.z /= h;
    }
    let thrWant;
    if (ovThr != null) thrWant = ovThr;
    else if (ovSpd != null) { thrI = clamp(thrI + clamp((ovSpd - spd) * 0.06, -0.8, 0.8) * DT, 0, 1); thrWant = thrI; }
    else if (cmd.thr != null) thrWant = cmd.thr;
    else { thrI = clamp(thrI + clamp((cmd.spd - spd) * 0.045, -0.7, 0.7) * DT, 0, 1); thrWant = thrI; }
    thrLever += clamp(thrWant - thrLever, -THR_RATE * DT * (ov ? 2 : 1), THR_RATE * DT * (ov ? 2 : 1));
    if (cmd.thr != null || ovThr != null) thrI = thrLever;                 // hand over smoothly if the next order is a speed again
    st.input = { aimX: aim.x, aimY: aim.y, aimZ: aim.z, rollInput: 0, throttle: thrLever, firing: false, bombing: false, freeLook: false, gunnerMode: false };
    const res = stepFlightKinematics(st, def, st.input, DT, scene.map, false);
    const q = st.q;
    tr.x[i] = st.x; tr.y[i] = st.y; tr.z[i] = st.z; tr.vx[i] = st.vx; tr.vy[i] = st.vy; tr.vz[i] = st.vz;
    tr.q[i * 4] = q.x; tr.q[i * 4 + 1] = q.y; tr.q[i * 4 + 2] = q.z; tr.q[i * 4 + 3] = q.w;
    const sp = Math.hypot(st.vx, st.vy, st.vz);
    tr.spd[i] = sp; tr.thr[i] = st.throttle; tr.hdg[i] = Math.atan2(st.vx, st.vz); tr.gd[i] = st.gearDown ? 1 : 0; tr.fs[i] = st.flapStage || 0; tr.stall[i] = st.stalling || 0; tr.g[i] = st.gForce || 1;
    sync();
    if ((st.stalling || 0) > 0.55 && !st.onGround && !(ov && ov.dead)) { stallRun += DT; if (stallRun > 0.6 && !stallWarned) { stallWarned = true; warn(ent, `estolou em ${tt.toFixed(1)} s (física real do jogo)`); } } else stallRun = Math.max(0, stallRun - DT);
    if (res.hitWater || res.touchedDown || st.onGround) { tr.crashAt = tt; tr.crashKind = res.hitWater ? "água" : "terreno"; lastN = i + 1; done = true; if (!(ov && ov.dead)) warn(ent, `bateu na ${tr.crashKind} em ${tt.toFixed(1)} s`); }
  }
  function finish() {
    if (route.length && wi < route.length && lastN === N && !ent.loop && !ent.ai) warn(ent, `não chegou ao waypoint ${wi + 1} até o fim da cena (raio pequeno demais para o círculo de curva, ou sem tempo)`);
    for (let i = lastN; i < N; i++) {                                                  // freeze after a crash
      const j = lastN - 1;
      tr.x[i] = tr.x[j]; tr.y[i] = tr.y[j]; tr.z[i] = tr.z[j]; tr.hdg[i] = tr.hdg[j]; tr.spd[i] = 0; tr.thr[i] = 0; tr.vx[i] = tr.vy[i] = tr.vz[i] = 0; tr.gd[i] = tr.gd[j]; tr.fs[i] = tr.fs[j];
      for (let k = 0; k < 4; k++) tr.q[i * 4 + k] = tr.q[j * 4 + k];
    }
    return tr;
  }
  return { tr, step, finish, N };
}

function makeShip(ent, scene, N, warn, view, combat) {
  const def = SHIPS[ent.type];
  const tr = trackAlloc(N, false); tr.t0 = ent.t0; tr.kind = "ship";
  const wl = waterLevel(scene.map), field = mapHasSea(scene.map) ? getSeaField(scene.map) : null;
  const s = createShipState(def, ent.x, ent.z, ((ent.hdg * D2R) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
  s.u = clamp(ent.spd, 0, def.maxSpeed); s.thrCmd = Math.pow(s.u / def.maxSpeed, 1 / 0.92); s.thr = s.thrCmd;
  const route = ent.route; let wi = 0, groundedT = 0, groundedWarned = false;
  const cmd = { thr: ent.thr0 != null ? ent.thr0 : null, spd: ent.spd };
  let lever = s.thrCmd;
  const reach = (w) => { if (w.thr != null) cmd.thr = w.thr; else if (w.spd != null) { cmd.thr = null; cmd.spd = w.spd; } };
  tr.groundedAt = -1;
  const sync = () => { view.x = s.x; view.y = wl; view.z = s.z; view.hdg = s.hdg; view.spd = s.u; view.vx = Math.sin(s.hdg) * s.u; view.vy = 0; view.vz = Math.cos(s.hdg) * s.u; view.fx = Math.sin(s.hdg); view.fy = 0; view.fz = Math.cos(s.hdg); };
  sync();
  function step(i) {
    const tt = ent.t0 + i * DT;
    const w = route[wi]; let thr = 0, rud = 0;
    const ov = combat ? combat.control(view, tt) : null;
    if (ov && ov.dead) { thr = 0; rud = 0; }
    else if (ov) { rud = clamp(wrapPi(ov.hdg - s.hdg) * 2.4, -1, 1); thr = ov.thr; }
    else if (w) {
      const dx = w.x - s.x, dz = w.z - s.z, d = Math.hypot(dx, dz);
      const fx = Math.sin(s.hdg), fz = Math.cos(s.hdg);
      const rArr = w.rad != null ? w.rad : Math.max(60, def.rMin * 0.9);
      if (d < rArr || (w.rad == null && d < rArr * 3 && dx * fx + dz * fz < 0)) { reach(w); wi++; if (wi >= route.length && ent.loop) wi = 0; }
      const want = Math.atan2(dx, dz);
      rud = clamp(wrapPi(want - s.hdg) * 2.4, -1, 1);
      thr = cmd.thr != null ? cmd.thr : Math.pow(clamp(cmd.spd / def.maxSpeed, 0, 1), 1 / 0.92);
    } else if (route.length && !ent.loop) { thr = 0; rud = 0; }                        // route finished: all stop (a ship with no route just keeps its course)
    else thr = cmd.thr != null ? cmd.thr : Math.pow(clamp(cmd.spd / def.maxSpeed, 0, 1), 1 / 0.92);
    lever += clamp(thr - lever, -THR_RATE * DT, THR_RATE * DT); thr = lever;
    const res = stepShipKinematics(s, def, { thr, rud }, DT, field); void res;
    tr.x[i] = s.x; tr.z[i] = s.z; tr.y[i] = wl; tr.hdg[i] = s.hdg; tr.spd[i] = s.u; tr.thr[i] = s.thrCmd; tr.roll[i] = s.roll; tr.rud[i] = s.rud; tr.r[i] = s.r;
    sync();
    if (s.grounded) { groundedT += DT; if (tr.groundedAt < 0) tr.groundedAt = tt; if (groundedT > 1.0 && !groundedWarned) { groundedWarned = true; warn(ent, `encalhou perto de ${tt.toFixed(1)} s (costa)`); } }
  }
  function finish() {
    if (route.length && wi < route.length && !ent.loop && !ent.ai) warn(ent, `não chegou ao waypoint ${wi + 1} até o fim da cena (raio pequeno demais para o círculo de curva, ou sem tempo)`);
    return tr;
  }
  return { tr, step, finish, N };
}

function makeView(ent, scene) {
  const def = ent.kind === "air" ? AIRCRAFT[ent.type] : SHIPS[ent.type];
  return { ent, kind: ent.kind, team: ent.team, def, x: ent.x, y: ent.y, z: ent.z, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 1, spd: 0, hdg: ent.hdg * D2R, hp: def.maxHp || 100, maxHp: def.maxHp || 100, deadAt: Infinity, burning: false };
}

/** Pre-simulates every vehicle for the whole scene. Returns { tracks: Map, warnings: [{ent,msg}], N } */
export function simulateScene(scene, cache) {
  const warnings = [], tracks = new Map();
  const warn = (e, msg) => warnings.push({ ent: e.id, msg: (e.name || (e.kind === "air" ? (AIRCRAFT[e.type] || {}).name : (SHIPS[e.type] || {}).name) || e.type) + ": " + msg });
  const seaOk = mapHasSea(scene.map);
  const nOf = (e) => Math.max(2, Math.ceil((scene.duration + 2 - e.t0) / DT) + 1);
  const mk = (e, view, combat) => (e.kind === "air" ? makeAir(e, scene, nOf(e), warn, view, combat) : makeShip(e, scene, nOf(e), warn, view, combat));
  const runnable = scene.ents.filter((e) => !(e.kind === "ship" && !seaOk));
  for (const e of scene.ents) if (e.kind === "ship" && !seaOk) warn(e, "o mapa não tem mar — escolha um mapa naval");
  let auto = [];
  if (runnable.some((e) => e.ai)) {
    // ---- combat scene: everybody is stepped together (the bots look at each other every tick), cached as one block
    const sig = cache ? JSON.stringify(["combat1", scene.map, scene.duration, runnable]) : "";
    const hit = cache && cache.get("__combat");
    if (hit && hit.sig === sig) { for (const [id, tr] of hit.tracks) tracks.set(id, tr); for (const w of hit.warns) warnings.push(w); auto = hit.auto; }
    else {
      const w0 = warnings.length, views = runnable.map((e) => makeView(e, scene));
      const combat = createCombat(scene, views, { DT });
      const sims = runnable.map((e, k) => { try { return mk(e, views[k], combat); } catch (err) { warn(e, "falha ao simular: " + (err && err.message ? err.message : err)); return null; } });
      let maxN = 0; for (const q of sims) if (q) maxN = Math.max(maxN, Math.ceil(q.tr.t0 / DT) + q.N);
      for (let g = 0; g < maxN; g++) {
        const tt = g * DT;
        for (let k = 0; k < sims.length; k++) {
          const q = sims[k]; if (!q) continue;
          const i = Math.round((tt - runnable[k].t0) / DT); if (i < 0 || i >= q.N) continue;
          try { q.step(i); } catch (err) { warn(runnable[k], "falha ao simular: " + (err && err.message ? err.message : err)); sims[k] = null; }
        }
        combat.post(tt);
      }
      runnable.forEach((e, k) => { if (sims[k]) tracks.set(e.id, sims[k].finish()); });
      auto = combat.auto;
      if (cache) cache.set("__combat", { sig, tracks: new Map(tracks), warns: warnings.slice(w0), auto });
    }
  } else {
    for (const e of runnable) {
      // per-vehicle cache: editing one route only re-simulates that vehicle (the signature covers everything the physics reads)
      const sig = cache ? JSON.stringify([scene.map, scene.duration, e]) : "";
      const hit = cache && cache.get(e.id);
      if (hit && hit.sig === sig) { tracks.set(e.id, hit.tr); for (const m of hit.warns) warn(e, m); }
      else {
        const w0 = warnings.length;
        try { const q = mk(e, makeView(e, scene), null); for (let i = 0; i < q.N; i++) q.step(i); tracks.set(e.id, q.finish()); }
        catch (err) { warn(e, "falha ao simular: " + (err && err.message ? err.message : err)); }
        if (cache && tracks.get(e.id)) cache.set(e.id, { sig, tr: tracks.get(e.id), warns: warnings.slice(w0).map((x) => x.msg.replace(/^[^:]*: /, "")) });
      }
    }
  }
  for (const e of runnable) {
    if (e.kind === "ship") { const tr = tracks.get(e.id); if (tr && tr.groundedAt < 0 && field(scene.map, e.x, e.z) < 1) warn(e, "ponto de partida em terra"); }
  }
  const t = { tracks, warnings, auto, actions: scene.actions.concat(auto) };
  t.resolved = resolveActions(scene, tracks, auto);
  return t;
}
function field(mapId, x, z) { try { return getSeaField(mapId).dist(x, z); } catch (e) { return 99; } }

// ------------------------------------------------------------------------------------------------ sampling
const _o = () => ({ alive: false, started: false, x: 0, y: 0, z: 0, hdg: 0, spd: 0, thr: 0, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, lx: 1, ly: 0, lz: 0,
  roll: 0, gd: 0, fs: 0, stall: 0, g: 1, rud: 0, r: 0, dead: false });
export const makePose = _o;
function angLerp(a, b, k) { return a + wrapPi(b - a) * k; }
/** Pose of a vehicle at scene time T (linear interpolation of the 30 Hz track). out.started=false before its t0. */
export function samplePose(tr, ent, T, out = _o(), deathAt = Infinity) {
  out.dead = T >= deathAt;
  const f = (T - tr.t0) / DT;
  out.started = f >= -1e-6; out.alive = out.started;
  const fc = clamp(f, 0, tr.n - 1.0001), i = Math.floor(fc), k = fc - i, j = i + 1;
  out.x = lerp(tr.x[i], tr.x[j], k); out.y = lerp(tr.y[i], tr.y[j], k); out.z = lerp(tr.z[i], tr.z[j], k); out.spd = lerp(tr.spd[i], tr.spd[j], k); out.thr = lerp(tr.thr[i], tr.thr[j], k);
  if (tr.kind === "air") {
    out.vx = lerp(tr.vx[i], tr.vx[j], k); out.vy = lerp(tr.vy[i], tr.vy[j], k); out.vz = lerp(tr.vz[i], tr.vz[j], k);
    let ax = tr.q[i * 4], ay = tr.q[i * 4 + 1], az = tr.q[i * 4 + 2], aw = tr.q[i * 4 + 3], bx = tr.q[j * 4], by = tr.q[j * 4 + 1], bz = tr.q[j * 4 + 2], bw = tr.q[j * 4 + 3];
    if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let qx = lerp(ax, bx, k), qy = lerp(ay, by, k), qz = lerp(az, bz, k), qw = lerp(aw, bw, k); const L = Math.hypot(qx, qy, qz, qw) || 1; qx /= L; qy /= L; qz /= L; qw /= L;
    out.qx = qx; out.qy = qy; out.qz = qz; out.qw = qw;
    rot(qx, qy, qz, qw, 0, 0, 1, out, "f"); rot(qx, qy, qz, qw, 0, 1, 0, out, "u"); rot(qx, qy, qz, qw, 1, 0, 0, out, "l");
    out.hdg = Math.atan2(out.fx, out.fz); out.gd = tr.gd[i]; out.fs = tr.fs[i]; out.stall = lerp(tr.stall[i], tr.stall[j], k); out.g = lerp(tr.g[i], tr.g[j], k);
  } else {
    const h = angLerp(tr.hdg[i], tr.hdg[j], k); out.hdg = h; out.roll = lerp(tr.roll[i], tr.roll[j], k); out.rud = lerp(tr.rud[i], tr.rud[j], k); out.r = lerp(tr.r[i], tr.r[j], k);
    out.fx = Math.sin(h); out.fy = 0; out.fz = Math.cos(h); out.ux = 0; out.uy = 1; out.uz = 0; out.lx = Math.cos(h); out.ly = 0; out.lz = -Math.sin(h);
    out.vx = out.fx * out.spd; out.vy = 0; out.vz = out.fz * out.spd;
    out.qx = 0; out.qy = Math.sin(h / 2); out.qz = 0; out.qw = Math.cos(h / 2);
  }
  return out;
}
function rot(qx, qy, qz, qw, vx, vy, vz, o, p) {
  const ix = qw * vx + qy * vz - qz * vy, iy = qw * vy + qz * vx - qx * vz, iz = qw * vz + qx * vy - qy * vx, iw = -qx * vx - qy * vy - qz * vz;
  o[p === "f" ? "fx" : p === "u" ? "ux" : "lx"] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  o[p === "f" ? "fy" : p === "u" ? "uy" : "ly"] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  o[p === "f" ? "fz" : p === "u" ? "uz" : "lz"] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
}
/** point the camera looks at when "looking at" a vehicle (hull centre / aircraft centre) */
export function focusOf(ent, p, out) {
  out.x = p.x; out.z = p.z; out.y = ent.kind === "ship" ? p.y + Math.max(6, (SHIPS[ent.type] ? SHIPS[ent.type].freeboard * 1.8 : 8)) : p.y;
  return out;
}
export function vehicleRadius(ent) { if (ent.kind === "air") return 9; const d = SHIPS[ent.type]; return d ? Math.max(14, d.beam * 0.8) : 14; }

// ------------------------------------------------------------------------------------------------ actions (guns / missiles / flares / explosions / deaths)
const rngOf = (str) => { let a = 2166136261; for (let i = 0; i < str.length; i++) { a ^= str.charCodeAt(i); a = Math.imul(a, 16777619); } return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const MISSILE_SPEED = MSP;

/** Derived, deterministic data of the actions: missile launch/impact geometry, bomb falls and the time each vehicle dies. `extra` = the actions the combat brain generated. */
export function resolveActions(scene, tracks, extra) {
  const byId = new Map(scene.ents.map((e) => [e.id, e]));
  const acts = extra && extra.length ? scene.actions.concat(extra) : scene.actions;
  const deaths = new Map(), missiles = [], bombs = [];
  const die = (id, t, kind) => { const o = deaths.get(id); if (!o || t < o.t) deaths.set(id, { t, kind }); };
  const P = makePose();
  for (const [id, tr] of tracks) if (tr.kind === "air" && tr.crashAt >= 0) die(id, tr.crashAt, "crash");
  for (const a of acts) {
    const e = byId.get(a.ent), tgt = byId.get(a.tgt);
    if (a.kind === "destroy" && e) die(e.id, a.t, "destroy");
    else if (a.kind === "fire" && a.kill && tgt) die(tgt.id, a.t + a.dur + 0.6 + (a.lag || 0), "kill");
    else if (a.kind === "bomb" && e) {
      const tre = tracks.get(e.id); if (!tre || e.kind !== "air") continue;
      const n = a.n || 1, gap = a.gap || 0.2;
      for (let k = 0; k < n; k++) {
        const t0 = a.t + k * gap; samplePose(tre, e, t0, P);
        const rel = a.rel && k === 0 ? a.rel : { x: P.x, y: P.y - 1.5, z: P.z, vx: P.vx, vy: P.vy, vz: P.vz };
        const f = bombFall(scene.map, rel.x, rel.y, rel.z, rel.vx, rel.vy, rel.vz);
        let hit = false;
        if (tgt) { const trt = tracks.get(tgt.id); if (trt) { samplePose(trt, tgt, t0 + f.tau, P); const r = tgt.kind === "ship" ? Math.max(20, vehicleRadius(tgt) * 0.9 + ((SHIPS[tgt.type] || {}).length || 100) * 0.12) : 30; hit = Math.hypot(P.x - f.x, P.z - f.z) < r; } }
        const b = { id: a.id + (k ? "_" + k : ""), act: a, from: e.id, tgt: tgt ? tgt.id : null, t0, t1: t0 + f.tau, tau: f.tau, sx: rel.x, sy: rel.y, sz: rel.z, vx: rel.vx, vy: rel.vy, vz: rel.vz, ex: f.x, ey: f.y, ez: f.z, water: f.water, hit };
        bombs.push(b);
        if (a.kill && hit && tgt && k === n - 1) die(tgt.id, b.t1, "kill");
      }
    }
    else if (a.kind === "missile" && e) {
      const tre = tracks.get(e.id); if (!tre) continue;
      samplePose(tre, e, a.t, P); const sx = P.x, sy = e.kind === "ship" ? P.y + (SHIPS[e.type] ? SHIPS[e.type].freeboard + 3 : 8) : P.y - 1.2, sz = P.z;
      const sp = MISSILE_SPEED[e.kind] || 500;
      let ex = a.tx, ez = a.tz, ey = a.ty, tof = 3, arrive = a.t + 3, hit = a.hit;
      const trt = tgt ? tracks.get(tgt.id) : null;
      if (trt) {
        let T2 = a.t + Math.hypot(trt.x[0] - sx, trt.z[0] - sz) / sp;
        for (let it = 0; it < 6; it++) { samplePose(trt, tgt, T2, P); T2 = a.t + Math.hypot(P.x - sx, P.z - sz, tgt.kind === "air" ? P.y - sy : 0) / sp; }
        samplePose(trt, tgt, T2, P); tof = Math.max(0.5, T2 - a.t); arrive = T2; ex = P.x; ez = P.z; ey = tgt.kind === "ship" ? P.y + 6 : P.y;
        if (!hit) { const r = rngOf(a.id)(); const ang = r * Math.PI * 2; ex += Math.cos(ang) * 220; ez += Math.sin(ang) * 220; if (tgt.kind === "ship") ey = P.y + 40; else ey += 40; }
      } else { tof = Math.max(0.5, Math.hypot(ex - sx, ez - sz) / sp); arrive = a.t + tof; }
      const m = { id: a.id, act: a, from: e.id, tgt: tgt ? tgt.id : null, t0: a.t, tof, t1: arrive, sx, sy, sz, ex, ey, ez, hit: Boolean(hit && trt), sea: e.kind === "ship" || (tgt && tgt.kind === "ship") };
      missiles.push(m);
      if (a.kill && m.hit && tgt) die(tgt.id, arrive, "kill");
    }
  }
  return { deaths, missiles, bombs, byId };
}
/** position of a bomb at scene time T (null before release / after impact) */
export function bombPos(b, T, out) {
  if (T < b.t0 || T > b.t1) return null;
  const tau = T - b.t0;
  out.x = b.sx + b.vx * tau; out.z = b.sz + b.vz * tau; out.y = b.sy + b.vy * tau - 0.5 * 9.81 * tau * tau;
  const vy = b.vy - 9.81 * tau; out.hdg = Math.atan2(b.vx, b.vz) || 0; out.pitch = Math.atan2(vy, Math.hypot(b.vx, b.vz) || 1); out.k = tau / b.tau;
  return out;
}
/** position of a missile at scene time T (null before launch / after impact) */
export function missilePos(m, T, out) {
  if (T < m.t0 || T > m.t1) return null;
  const k = clamp((T - m.t0) / m.tof, 0, 1);
  let y;
  if (m.sea) { const cruise = Math.max(m.sy, m.ey, 0) ; const ya = lerp(m.sy, m.sy + 40, smooth01(clamp(k / 0.18, 0, 1))); const yb = lerp(m.sy + 40, m.ey, smooth01(clamp((k - 0.3) / 0.65, 0, 1))); y = k < 0.25 ? ya : yb; void cruise; }
  else y = lerp(m.sy, m.ey, k) + Math.sin(k * Math.PI) * Math.min(60, m.tof * 8);
  out.x = lerp(m.sx, m.ex, k); out.y = y; out.z = lerp(m.sz, m.ez, k);
  const k2 = Math.min(1, k + 0.01); const x2 = lerp(m.sx, m.ex, k2), z2 = lerp(m.sz, m.ez, k2);
  out.hdg = Math.atan2(x2 - out.x, z2 - out.z) || 0; out.k = k;
  return out;
}

// ------------------------------------------------------------------------------------------------ cameras
function ease(kind, u) { return kind === "linear" ? u : smooth01(u); }
function cr(p0, p1, p2, p3, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); }

/** A camera target is a vehicle id, or a projectile spec "proj:<vehicle id | *>:<missile | bomb | any>" = the projectile that vehicle (or anybody) launched. */
export const PROJ_HOLD = 1.6;
export function parseProj(id) {
  if (typeof id !== "string" || id.indexOf("proj:") !== 0) return null;
  const i = id.lastIndexOf(":"); if (i < 6) return null;
  const from = id.slice(5, i), type = id.slice(i + 1);
  return type === "missile" || type === "bomb" || type === "any" ? { from, type } : null;
}
export function projSpec(from, type) { return "proj:" + (from || "*") + ":" + (type || "any"); }
export function createCamEval(scene, sim) {
  const byId = new Map(scene.ents.map((e) => [e.id, e]));
  const deaths = sim.resolved ? sim.resolved.deaths : new Map();
  const pa = makePose(), pb = makePose(), f1 = { x: 0, y: 0, z: 0 }, f2 = { x: 0, y: 0, z: 0 };
  const projList = [];
  if (sim.resolved) { for (const m of sim.resolved.missiles) projList.push({ k: "missile", o: m }); for (const b of sim.resolved.bombs || []) projList.push({ k: "bomb", o: b }); projList.sort((a, b) => a.o.t0 - b.o.t0); }
  const _pp = {};
  /** the projectile of a spec that is the current "star" at T: the earliest-launched one still in flight (or still smoking at the impact point) */
  const projPick = (spec, T) => {
    for (const q of projList) {
      if (q.o.t0 > T) break;
      if (T > q.o.t1 + PROJ_HOLD) continue;
      if (spec.type !== "any" && q.k !== spec.type) continue;
      if (spec.from !== "*" && q.o.from !== spec.from) continue;
      return q;
    }
    return null;
  };
  const projPose = (spec, T, out) => {
    const q = projPick(spec, T); if (!q) return null;
    const o = q.o, t = clamp(T, o.t0, o.t1), t2 = Math.min(o.t1, t + 0.05), t1b = Math.max(o.t0, t2 - 0.05);
    const A = {}, B = {}, C = {};
    if (q.k === "missile") { missilePos(o, t1b, A); missilePos(o, t2, B); missilePos(o, t, C); } else { bombPos(o, t1b, A); bombPos(o, t2, B); bombPos(o, t, C); }
    let dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z; let L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) { const h = A.hdg || 0; dx = Math.sin(h); dy = 0; dz = Math.cos(h); L = 1; }
    dx /= L; dy /= L; dz /= L;
    const sp = L / Math.max(1e-3, t2 - t1b), h = Math.atan2(dx, dz);
    out.alive = true; out.started = true; out.x = C.x; out.y = C.y; out.z = C.z; out.hdg = h; out.spd = sp; out.vx = dx * sp; out.vy = dy * sp; out.vz = dz * sp;
    out.fx = dx; out.fy = dy; out.fz = dz; out.lx = Math.cos(h); out.ly = 0; out.lz = -Math.sin(h);
    out.ux = -dy * Math.sin(h); out.uy = Math.hypot(dx, dz); out.uz = -dy * Math.cos(h);
    out.qx = 0; out.qy = Math.sin(h / 2); out.qz = 0; out.qw = Math.cos(h / 2); out.proj = q.o.from;
    return out;
  };
  const poseOf = (id, T, out) => { const sp = parseProj(id); if (sp) return projPose(sp, T, out); const e = byId.get(id), tr = sim.tracks.get(id); if (!e || !tr) return null; samplePose(tr, e, Math.max(T, tr.t0), out, deaths.has(id) ? deaths.get(id).t : Infinity); return out; };
  const keyPos = (k, T, out) => {
    if (k.at) { const p = poseOf(k.at, T, pa); if (p) { out.x = p.x + p.lx * k.x + p.ux * k.y + p.fx * k.z; out.y = p.y + p.ly * k.x + p.uy * k.y + p.fy * k.z; out.z = p.z + p.lz * k.x + p.uz * k.y + p.fz * k.z; return out; } }
    out.x = k.x; out.y = k.y; out.z = k.z; return out;
  };
  const keyLook = (k, T, out) => {
    if (k.look) { const e = byId.get(k.look), p = poseOf(k.look, T, pb); if (p && (e || parseProj(k.look))) return e ? focusOf(e, p, out) : (out.x = p.x, out.y = p.y, out.z = p.z, out); }
    out.x = k.lx; out.y = k.ly; out.z = k.lz; return out;
  };
  const P0 = { x: 0, y: 0, z: 0 }, P1 = { x: 0, y: 0, z: 0 }, P2 = { x: 0, y: 0, z: 0 }, P3 = { x: 0, y: 0, z: 0 }, L0 = { x: 0, y: 0, z: 0 }, L1 = { x: 0, y: 0, z: 0 };

  function evalKeys(c, T, out) {
    const ks = c.keys; const n = ks.length;
    let i = 0; while (i + 1 < n && ks[i + 1].t <= T) i++;
    const a = ks[i], b = ks[Math.min(n - 1, i + 1)];
    keyPos(a, T, P1); keyLook(a, T, L0);
    if (a === b || T <= a.t || b.t <= a.t) { out.x = P1.x; out.y = P1.y; out.z = P1.z; out.lx = L0.x; out.ly = L0.y; out.lz = L0.z; out.fov = a.fov; out.roll = a.roll; return; }
    const u = clamp((T - a.t) / (b.t - a.t), 0, 1);
    if (a.ease === "hold") { out.x = P1.x; out.y = P1.y; out.z = P1.z; out.lx = L0.x; out.ly = L0.y; out.lz = L0.z; out.fov = a.fov; out.roll = a.roll; return; }
    const e = ease(a.ease, u);
    keyPos(b, T, P2); keyLook(b, T, L1);
    keyPos(ks[Math.max(0, i - 1)], T, P0); keyPos(ks[Math.min(n - 1, i + 2)], T, P3);
    if (a.ease === "linear") { out.x = cr(P0.x, P1.x, P2.x, P3.x, e); out.y = cr(P0.y, P1.y, P2.y, P3.y, e); out.z = cr(P0.z, P1.z, P2.z, P3.z, e); }
    else { out.x = lerp(P1.x, P2.x, e); out.y = lerp(P1.y, P2.y, e); out.z = lerp(P1.z, P2.z, e); }
    out.lx = lerp(L0.x, L1.x, e); out.ly = lerp(L0.y, L1.y, e); out.lz = lerp(L0.z, L1.z, e);
    out.fov = lerp(a.fov, b.fov, e); out.roll = lerp(a.roll, b.roll, e);
  }
  const resolvable = (id, T) => (byId.has(id) ? true : Boolean(parseProj(id) && projPick(parseProj(id), T)));
  function followTarget(c, T) {
    const l = c.follow.ents.filter((id) => byId.has(id) || parseProj(id)); if (!l.length) return null;
    // alternation: the list rotates every `every` s; otherwise the list is a priority order (e.g. [the missile, then its launcher before it is fired])
    const start = c.follow.every > 0 ? Math.floor(T / c.follow.every) % l.length : 0;
    for (let k = 0; k < l.length; k++) { const id = l[(start + k) % l.length]; if (resolvable(id, T)) return id; }
    return null;
  }
  function evalFollow(c, T, out) {
    const id = followTarget(c, T); const e = id ? (byId.get(id) || (parseProj(id) ? { kind: "proj" } : null)) : null;
    if (!e) { out.x = 0; out.y = 200; out.z = -500; out.lx = 0; out.ly = 100; out.lz = 0; out.fov = c.fov; out.roll = 0; return; }
    const f = c.follow;
    // when the followed vehicle changes (alternation) the lag must not drag the camera across the map: the lag only applies inside one segment
    const segStart = f.every > 0 && f.ents.length > 1 ? Math.floor(T / f.every) * f.every : 0;
    const Tl = Math.max(segStart, T - f.lag);
    const p = poseOf(id, T, pb); const pl = poseOf(id, Tl, pa) || p; if (!p) return;
    const yaw = Math.atan2(pl.fx, pl.fz) + Math.PI + f.azim * D2R;       // azim 0 = straight behind, +90 = to the vehicle's left
    const e0 = e.kind === "ship" ? focusOf(e, pl, f1) : { x: pl.x, y: pl.y, z: pl.z };
    out.x = e0.x + Math.sin(yaw) * f.dist; out.z = e0.z + Math.cos(yaw) * f.dist; out.y = e0.y + f.height;
    const fe = e.kind === "ship" ? focusOf(e, p, f2) : { x: p.x, y: p.y, z: p.z };
    out.lx = fe.x + p.fx * f.lookAhead; out.ly = fe.y + p.fy * f.lookAhead; out.lz = fe.z + p.fz * f.lookAhead; out.fov = c.fov; out.roll = 0;
  }
  function evalOrbit(c, T, out) {
    const o = c.orbit, e = o.ent ? (byId.get(o.ent) || (parseProj(o.ent) ? { kind: "proj" } : null)) : null; const p = e ? poseOf(o.ent, T, pb) : null;
    if (!e || !p) { out.x = 0; out.y = 200; out.z = -500; out.lx = 0; out.ly = 100; out.lz = 0; out.fov = c.fov; out.roll = 0; return; }
    const fe = e.kind === "ship" ? focusOf(e, p, f2) : { x: p.x, y: p.y, z: p.z };
    const a = (o.start + o.speed * T) * D2R;
    out.x = fe.x + Math.sin(a) * o.radius; out.z = fe.z + Math.cos(a) * o.radius; out.y = fe.y + o.height; out.lx = fe.x; out.ly = fe.y; out.lz = fe.z; out.fov = c.fov; out.roll = 0;
  }
  /** evaluates camera #idx at time T into out {x,y,z,lx,ly,lz,fov,roll,fent} */
  function evalCamera(idx, T, out = {}) {
    const c = scene.cams[idx]; out.fent = null;
    if (c.mode === "follow") { evalFollow(c, T, out); { const ft = followTarget(c, T), pp = parseProj(ft); out.fent = pp ? (pp.from === "*" ? null : pp.from) : ft; } }
    else if (c.mode === "orbit") { evalOrbit(c, T, out); out.fent = c.orbit.ent; }
    else evalKeys(c, T, out);
    if (c.shake > 0) { const a = T * 23.1, b = T * 37.7, s = c.shake; out.x += (Math.sin(a) + Math.sin(b * 1.3)) * s * 0.5; out.y += (Math.sin(a * 1.1 + 1) + Math.sin(b + 2)) * s * 0.5; out.z += (Math.sin(a * 0.9 + 2) + Math.sin(b * 0.8)) * s * 0.5; }
    if (!Number.isFinite(out.x + out.y + out.z + out.lx + out.ly + out.lz)) { out.x = 0; out.y = 200; out.z = -500; out.lx = 0; out.ly = 100; out.lz = 0; }
    // never inside the terrain / sea
    try { const g = sampleSurfaceHeight(out.x, out.z, scene.map) + 1.6; if (out.y < g) out.y = g; } catch (e) { /* ignore */ }
    // never inside a vehicle
    for (const e of scene.ents) {
      const tr = sim.tracks.get(e.id); if (!tr || T < tr.t0) continue;
      samplePose(tr, e, T, pa); const fo = e.kind === "ship" ? focusOf(e, pa, f1) : { x: pa.x, y: pa.y, z: pa.z };
      const dx = out.x - fo.x, dy = out.y - fo.y, dz = out.z - fo.z, d = Math.hypot(dx, dy, dz), R = vehicleRadius(e);
      if (d < R && d > 1e-4) { const k = R / d; out.x = fo.x + dx * k; out.y = fo.y + dy * k; out.z = fo.z + dz * k; }
    }
    return out;
  }
  return { evalCamera, poseOf, followTarget };
}

/** which camera is live at T and how black the screen is (fades between cuts, scene fade in / out) */
export function programAt(scene, T, out = {}) {
  const cuts = scene.cuts; let cam = cuts[0].cam, black = 0;
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    if (c.t <= T) cam = c.cam;
    if (i > 0 && c.trans === "fade") { const half = c.dur * 0.5; const a = 1 - Math.abs(T - c.t) / half; if (a > 0) black = Math.max(black, smooth01(clamp(a, 0, 1))); }
  }
  if (scene.fadeIn > 0) black = Math.max(black, 1 - smooth01(clamp(T / scene.fadeIn, 0, 1)));
  if (scene.fadeOut > 0) black = Math.max(black, smooth01(clamp((T - (scene.duration - scene.fadeOut)) / scene.fadeOut, 0, 1)));
  out.cam = cam; out.black = black; return out;
}

// ------------------------------------------------------------------------------------------------ editor helpers
export function describeVehicle(kind, type) {
  if (kind === "air") { const d = AIRCRAFT[type]; return d ? `${d.name} — máx ${Math.round(d.maxSpeed * 3.6)} km/h · stall ${Math.round(d.stallSpeed * 3.6)} km/h` : type; }
  const d = SHIPS[type]; return d ? `${d.name} — máx ${Math.round(toKnots(d.maxSpeed))} nós` : type;
}
export function displaySpeed(kind, v) { return kind === "air" ? Math.round(v * 3.6) : Math.round(toKnots(v)); }
export function speedUnit(kind) { return kind === "air" ? "km/h" : "nós"; }
export function parseSpeed(kind, disp) { return kind === "air" ? disp / 3.6 : disp * KNOT * ((SHIPS_SCALE()) || 1); }
function SHIPS_SCALE() { const d = Object.values(SHIPS)[0]; return d ? d.maxSpeed / (d.realKnots * KNOT) : 1; }
