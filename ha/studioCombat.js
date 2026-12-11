// =========================================================================
// ha/studioCombat.js — HEAVY AIR "Cinema Studio": the combat brain of the scripted bots.
//
// Every vehicle with `ent.ai` is a bot that plays the match by itself. The brain only decides the stick / throttle / rudder / trigger:
// the bodies still move with the game's real physics (stepFlightKinematics / stepShipKinematics), run by studioScene.js.
// It runs INSIDE the scene pre-simulation (all vehicles in lock-step at 30 Hz), so the result is a plain list of actions
// (guns, missiles, flares, bombs, kills) that the player renders with the real effects and that can be scrubbed / rewound like any other action.
//
// ai = { mode: "attack" | "chase", tgt: id | null (nearest enemy), engage: metres, skill: 0.1..1,
//        guns, missiles, flares, bombs: booleans, ammo overrides optional }
//   "chase"  : hunts the target but never shoots (still pops flares against incoming missiles when `flares` is on)
//   "attack" : hunts and shoots with whatever the toggles allow
// Weapons use the vehicle's real data (gun damage / rate / range, missile loadout, flare count, ship main guns / anti-ship missiles, bomb load).
// Hits and misses are rolled from a seeded generator: the same scene always plays out the same way.
// =========================================================================
import { gunEffectiveRange, gunDamageFalloff, sampleSurfaceHeight, getMapDef, HA_CONFIG } from "./catalog.js";

export const MISSILE_SPEED = { air: 760, ship: 330 };
const G = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (Number.isFinite(v) ? v : d);
const wrapPi = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
const rngOf = (str) => { let a = 2166136261; for (let i = 0; i < str.length; i++) { a ^= str.charCodeAt(i); a = Math.imul(a, 16777619); } return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** ballistic fall of a released bomb (no drag): where and when it reaches the ground / sea */
export function bombFall(mapId, sx, sy, sz, vx, vy, vz) {
  const md = getMapDef(mapId), wl = md && md.waterLevel != null ? md.waterLevel : -1e9;
  let tau = 0;
  for (let i = 0; i < 4000; i++) {
    tau += 0.05;
    const x = sx + vx * tau, z = sz + vz * tau, y = sy + vy * tau - 0.5 * G * tau * tau;
    const gh = Math.max(sampleSurfaceHeight(x, z, mapId), wl);
    if (y <= gh) { const water = gh <= wl + 0.2 && md.waterLevel != null; return { tau: Math.max(0.05, tau), x, y: gh, z, water }; }
  }
  return { tau: 200, x: sx + vx * 200, y: 0, z: sz + vz * 200, water: false };
}

/**
 * views: [{ ent, kind, team, def, x,y,z, vx,vy,vz, fx,fy,fz, spd, hp, maxHp, deadAt }] — kept up to date by the simulation loop.
 * Returns { control(view, tt), post(tt), auto: [actions], missiles: [...] }.
 */
export function createCombat(scene, views, { DT }) {
  const mapId = scene.map, md = getMapDef(mapId), wl = md && md.waterLevel != null ? md.waterLevel : 0;
  const byId = new Map(views.map((v) => [v.ent.id, v]));
  const auto = [], pend = [], flights = [];            // flights = missiles in the air, for evasion and for hit resolution
  let seq = 0;
  const S = new Map();
  for (const v of views) {
    if (!v.ent.ai) continue;
    const d = v.def, ai = v.ent.ai, r = rngOf(v.ent.id + "|" + scene.map);
    const st = { r, tgt: null, engaged: false, nextPick: 0, burst: null, lastFlare: -9, side: r() < 0.5 ? -1 : 1, extendUntil: 0, nextMsl: 0, nextSalvo: 0, fireAct: null, stickLeft: 0, stickNext: 0, bombCool: 0, evadeUntil: 0, mslN: 0, bombN: 0, salvoN: 0, fired: 0, burstEnd: 0, burstPause: 0, egressUntil: 0 };
    if (v.kind === "air") {
      st.gun = ai.gunAmmo != null ? ai.gunAmmo : (d.ammo || 0); st.ir = ai.irN != null ? ai.irN : (d.irMissileCount || 0); st.rad = ai.radN != null ? ai.radN : (d.radarMissileCount || 0);
      st.flares = ai.flareN != null ? ai.flareN : (d.flares || 0); st.bombs = ai.bombN != null ? ai.bombN : (d.bombCount || 0);
    } else {
      const asm = (d.weapons && d.weapons.asm) || [];
      st.asm = ai.asmN != null ? ai.asmN : asm.reduce((s, q) => s + (q.count || 0), 0); st.asmRange = asm.length ? Math.max(...asm.map((q) => q.range || 0)) : 0; st.asmMin = asm.length ? Math.min(...asm.map((q) => q.minR || 600)) : 0;
    }
    S.set(v.ent.id, st);
  }
  const alive = (u, tt) => u.hp > 0 && tt < u.deadAt && tt >= u.ent.t0;
  const canShoot = (ai, tt) => ai.mode === "attack" && tt >= (ai.from || 0) && (!ai.to || tt <= ai.to);
  const isEnemy = (a, b) => a.ent.team !== b.ent.team;

  function pickTarget(v, st, tt) {
    const ai = v.ent.ai;
    if (ai.tgt) { const t = byId.get(ai.tgt); return t && alive(t, tt) ? t : null; }
    let best = null, bs = Infinity;
    for (const u of views) {
      if (u === v || !isEnemy(v, u) || !alive(u, tt)) continue;
      const d = Math.hypot(u.x - v.x, u.z - v.z, v.kind === "air" && u.kind === "air" ? u.y - v.y : 0);
      // aircraft prefer aircraft, ships prefer ships; the other kind is only taken when nothing of the preferred kind is left
      const s = d + (u.kind === v.kind ? 0 : 1e6) + (u === st.tgt ? -250 : 0);
      if (s < bs) { bs = s; best = u; }
    }
    return best;
  }

  function addAct(o) { const a = Object.assign({ id: "auto_" + (seq++), t: 0, dur: 0, ent: null, tgt: null, hit: true, kill: false, tx: 0, tz: 0, ty: 0, size: 1, auto: true }, o); auto.push(a); return a; }
  function damage(u, dmg, tt, act, deathAt) {
    if (u.hp <= 0) return;
    u.hp -= dmg;
    if (u.hp <= 0) { u.deadAt = deathAt; if (act) act.kill = true; }
    else if (u.hp < u.maxHp * 0.4 && !u.burning) { u.burning = true; addAct({ kind: "burn", t: tt, ent: u.ent.id }); }
  }

  // ---------------------------------------------------------------- aircraft
  function airControl(v, st, tt) {
    const ai = v.ent.ai, d = v.def, spd = v.spd, T = st.tgt;
    const stallV = d.stallSpeed || 60, maxV = d.maxSpeed || 300;
    let ax, ay, az, want = null, thr = null;
    const fwd = { x: v.fx, y: v.fy, z: v.fz };
    // ---- 1. a missile on the way to me: break and dump flares (all-aspect "notch" turn, nose low)
    const thr1 = flights.find((m) => m.tgt === v.ent.id && m.t1 > tt && m.t1 - tt < 7 && !m.done);
    if (thr1 && (ai.flares || ai.evade)) {
      if (ai.flares && st.flares > 0 && tt - st.lastFlare > 2.2) { st.lastFlare = tt; const n = Math.min(st.flares, 6); st.flares -= n; addAct({ kind: "flare", t: tt, dur: 1.4, ent: v.ent.id }); thr1.flared = true; }
      if (ai.evade) {
        const o = byId.get(thr1.from), bx = o ? o.x - v.x : v.vx, bz = o ? o.z - v.z : v.vz, L = Math.hypot(bx, bz) || 1;
        const px = -bz / L * st.side, pz = bx / L * st.side;
        ax = px * 0.9; az = pz * 0.9; ay = -0.35; thr = 1;
      } else if (T) { ax = v.fx; az = v.fz; ay = 0; }
      else { ax = v.fx; az = v.fz; ay = 0; }
    } else if (T) {
      const rx = T.x - v.x, ry = T.y - v.y, rz = T.z - v.z, dist = Math.hypot(rx, ry, rz) || 1;
      const eff = gunEffectiveRange(d), vb = (d.muzzleSpeed || 700);
      if (T.kind === "air") {
        const closing = (v.vx * rx + v.vy * ry + v.vz * rz) / dist;
        const tl = clamp(dist / Math.max(200, vb + closing), 0.03, 2.2) * (0.6 + 0.4 * ai.skill);
        const px = T.x + T.vx * tl, py = T.y + T.vy * tl + 0.5 * G * tl * tl * 0.6, pz = T.z + T.vz * tl;
        let lx = px - v.x, ly = py - v.y, lz = pz - v.z; const LL = Math.hypot(lx, ly, lz) || 1; lx /= LL; ly /= LL; lz /= LL;
        ax = lx; ay = ly; az = lz;
        want = clamp(T.spd + clamp((dist - (ai.dist || 450)) * 0.12, -70, 140), stallV * 1.4, maxV * 0.97);
        // overshoot: too close and the nose is not on him -> extend straight and a little up for a few seconds, then re-engage
        if (tt < st.extendUntil) { ax = fwd.x; az = fwd.z; ay = 0.18; const h = Math.hypot(ax, az) || 1; ax /= h * 1.0; az /= h; want = maxV * 0.95; }
        else if (dist < 110 && closing > 40 && (fwd.x * lx + fwd.y * ly + fwd.z * lz) < 0.9) st.extendUntil = tt + 2.6 + 1.5 * (1 - ai.skill);
        const dotAim = fwd.x * lx + fwd.y * ly + fwd.z * lz, ang = Math.acos(clamp(dotAim, -1, 1));
        // ---- guns
        const lim = (1.6 + 2.2 * ai.skill + (dist < 250 ? 2 : 0)) * Math.PI / 180;
        let trig = canShoot(ai, tt) && ai.guns && st.gun > 0 && dist < eff * 1.1 && ang < lim && tt >= st.extendUntil && tt >= st.burstPause;
        if (trig && ai.gunRate < 1) {                      // shorter bursts, longer pauses as the rate goes down
          if (!st.burstEnd || tt > st.burstEnd + 5) st.burstEnd = tt + 0.4 + 2.2 * ai.gunRate;
          if (tt > st.burstEnd) { st.burstPause = tt + 0.3 + 2.4 * (1 - ai.gunRate); st.burstEnd = 0; trig = false; }
        }
        if (trig) {
          if (!st.burst || tt - (st.burst.t + st.burst.dur) > 0.3) st.burst = addAct({ kind: "fire", t: tt, dur: DT, ent: v.ent.id, tgt: T.ent.id, hit: true });
          else st.burst.dur = tt + DT - st.burst.t;
          const fr = d.fireRate || 10; st.gun -= fr * DT;
          const frac = (0.07 + 0.2 * ai.skill) * gunDamageFalloff(dist, eff) * (1 - 0.5 * ang / lim);
          const was = T.hp; T.hp -= (d.damage || 20) * fr * DT * frac;
          if (was > 0 && T.hp <= 0) { st.burst.kill = true; T.deadAt = st.burst.t + st.burst.dur + 0.6; }
          else if (T.hp > 0 && T.hp < T.maxHp * 0.4 && !T.burning) { T.burning = true; addAct({ kind: "burn", t: tt, ent: T.ent.id }); }
        }
        // ---- missiles
        if (canShoot(ai, tt) && ai.missiles && st.fired < ai.maxMsl && tt >= st.nextMsl && tt >= st.extendUntil) {
          let kind = null;
          if (ai.msl !== "rad" && st.ir > 0 && dist > 450 && dist < 5200 && dotAim > 0.9) kind = "ir";
          else if (ai.msl !== "ir" && st.rad > 0 && dist > 2500 && dist < 14000 && dotAim > 0.77) kind = "rad";
          if (kind) {
            st.fired++; if (kind === "ir") st.ir--; else st.rad--;
            st.nextMsl = tt + 5.5 + 2 * (1 - ai.skill);
            const tAi = T.ent.ai, willFlare = tAi && tAi.flares && S.get(T.ent.id) && S.get(T.ent.id).flares >= 6;
            let p = (kind === "ir" ? 0.45 : 0.4) + 0.3 * ai.skill; if (dist > (kind === "ir" ? 3600 : 9000)) p *= 0.7; if (willFlare) p *= 0.42;
            const hit = st.r() < p, m = launchMissile(v, T, tt, hit, MISSILE_SPEED.air, 0.75 * T.maxHp);
            m.act.kind = "missile";
          }
        }
      } else {
        // a ship: attack run — level pass over it for the bombs, a shallow dive for the missiles
        const alt = Math.max(v.ent.y || 600, 350);
        if (dist < 260 && tt >= st.egressUntil) st.egressUntil = tt + 16;      // flew over it: keep going, then turn back for another pass
        ax = rx; az = rz; const h = Math.hypot(ax, az) || 1; ax /= h; az /= h;
        const diveOk = dist > 2500; ay = diveOk ? clamp((alt + wl - v.y) / Math.max(1500, dist), -0.12, 0.12) : clamp((alt * 0.6 + wl - v.y) / 1800, -0.1, 0.06);
        want = clamp((d.maxSpeed || 300) * 0.62, stallV * 1.5, maxV * 0.9);
        if (tt < st.egressUntil) { const h = Math.hypot(fwd.x, fwd.z) || 1; ax = fwd.x / h; az = fwd.z / h; ay = clamp((alt + wl - v.y) / 1500, -0.05, 0.1); }
        if (canShoot(ai, tt) && ai.missiles && st.fired < ai.maxMsl && tt >= st.nextMsl && (st.rad > 0 || st.ir > 0) && dist > 1500 && dist < 9000 && ax * fwd.x + az * fwd.z > 0.93) {
          st.fired++; if (st.rad > 0) st.rad--; else st.ir--;
          st.nextMsl = tt + 6;
          launchMissile(v, T, tt, st.r() < 0.55 + 0.3 * ai.skill, MISSILE_SPEED.air, 0.14 * T.maxHp);
        }
        // bombs: drop when the fall point (own velocity carried) lands on the ship's predicted position
        if (canShoot(ai, tt) && ai.bombs && st.bombs > 0) {
          const h2 = v.y - Math.max(wl, 0);
          const f0 = Math.hypot(T.x - v.x, T.z - v.z) < 2600 ? bombFall(mapId, v.x, v.y, v.z, v.vx, v.vy, v.vz) : null;
          const tf = f0 ? f0.tau : Math.sqrt(2 * Math.max(10, h2) / G);
          const ix = f0 ? f0.x : v.x + v.vx * tf, iz = f0 ? f0.z : v.z + v.vz * tf, tx = T.x + T.vx * tf, tz = T.z + T.vz * tf;
          const hs = Math.hypot(v.vx, v.vz) || 1, ux = v.vx / hs, uz = v.vz / hs, ex = tx - ix, ez = tz - iz;
          const along = ex * ux + ez * uz, lateral = Math.abs(-ex * uz + ez * ux), half = (Math.min(st.bombs, ai.stick || 4) - 1) * 0.22 * hs * 0.5;
          if (st.stickLeft <= 0 && tt >= st.bombCool && Math.abs(along - half) < 12 + 10 * (1 - ai.skill) && lateral < 14 + 26 * (1 - ai.skill) && h2 > 60) { st.stickLeft = Math.min(st.bombs, ai.stick || 4); st.stickNext = tt; st.bombCool = tt + 25; st.egressUntil = tt + 0.22 * st.stickLeft + 16; }
        }
      }
    } else { ax = fwd.x; az = fwd.z; ay = 0.02; const h = Math.hypot(ax, az) || 1; ax /= h; az /= h; }
    // ---- bomb stick in progress (one bomb every 0.22 s)
    if (st.stickLeft > 0 && tt >= st.stickNext) {
      st.stickLeft--; st.bombs--; st.stickNext = tt + 0.22;
      const T2 = T && !T.dead ? T : null;
      const act = addAct({ kind: "bomb", t: tt, dur: 0, ent: v.ent.id, tgt: T2 ? T2.ent.id : null, n: 1, gap: 0.2, rel: { x: v.x, y: v.y, z: v.z, vx: v.vx, vy: v.vy, vz: v.vz } });
      const f = bombFall(mapId, v.x, v.y, v.z, v.vx, v.vy, v.vz);
      if (T2) pend.push({ t: tt + f.tau, kind: "bomb", from: v.ent.id, tgt: T2, act, fx: f.x, fz: f.z, water: f.water });
    }
    // ---- terrain / ceiling / stall safety (every real bot has it)
    const gh = Math.max(sampleSurfaceHeight(v.x, v.z, mapId), wl), agl = v.y - gh;
    if (agl < 160 + Math.max(0, -v.vy) * 3.2 || (v.vy < 0 && v.y + v.vy * 3.5 < gh + 90)) { const h = Math.hypot(v.fx, v.fz) || 1; ax = v.fx / h * 0.8; az = v.fz / h * 0.8; ay = 0.6; thr = 1; }
    else if (v.y > HA_CONFIG.maxCeiling - 150 && ay > 0) ay = 0;
    if (spd < stallV * 1.15) { ay = Math.min(ay, -0.12); thr = 1; }
    const L = Math.hypot(ax, ay, az) || 1;
    return { aim: { x: ax / L, y: ay / L, z: az / L }, spd: want, thr };
  }

  function launchMissile(v, T, tt, hit, sp, dmg) {
    const dist = Math.hypot(T.x - v.x, T.z - v.z, v.kind === "air" && T.kind === "air" ? T.y - v.y : 0);
    const t1 = tt + Math.max(0.8, dist / sp);
    const act = addAct({ kind: "missile", t: tt, ent: v.ent.id, tgt: T.ent.id, hit: Boolean(hit) });
    const m = { id: act.id, act, from: v.ent.id, tgt: T.ent.id, t0: tt, t1, hit: Boolean(hit), dmg, done: false, flared: false };
    flights.push(m); return m;
  }

  // ---------------------------------------------------------------- ships
  function shipControl(v, st, tt) {
    const ai = v.ent.ai, d = v.def, T = st.tgt;
    if (!T) return null;
    const rx = T.x - v.x, rz = T.z - v.z, dist = Math.hypot(rx, rz) || 1, bear = Math.atan2(rx, rz);
    const mg = d.mainGuns, R = mg ? mg.range : 0, useAsm = ai.missiles && st.asm > 0 && st.asmRange > 0;
    const reach = Math.max(ai.guns && mg ? R : 0, useAsm ? st.asmRange : 0, 3000);
    const desired = ai.dist > 0 ? ai.dist : reach * 0.72;
    let hdg, thr;
    if (dist > desired * 1.08) { hdg = bear; thr = 0.95; }
    else {
      const rel = wrapPi(bear - v.hdg); if (Math.abs(rel) > 0.2 && st.side === 0) st.side = rel > 0 ? 1 : -1;
      const k = dist < desired * 0.5 ? 0.75 : 0.5; hdg = bear - st.side * Math.PI * k; thr = dist < desired * 0.5 ? 0.9 : 0.5;
    }
    // ---- main guns
    if (canShoot(ai, tt) && ai.guns && mg && T.kind === "ship" && dist < R * 0.97 && tt >= st.nextSalvo) {
      const rof = mg.rof || 3, period = clamp(60 / Math.max(0.5, rof), 2.2, 14), shells = Math.max(1, (mg.barrels || 1) * (mg.mounts || 1));
      st.nextSalvo = tt + period; st.salvoN++;
      const flight = Math.max(0.6, dist / 560);
      const pH = clamp(0.5 - 0.45 * dist / R, 0.04, 0.5) * (0.6 + 0.4 * ai.skill);
      let hits = 0; for (let i = 0; i < shells; i++) if (st.r() < pH) hits++;
      if (st.fireAct && st.fireAct.tgt === T.ent.id && tt - (st.fireAct.t + st.fireAct.dur) < period * 1.7) { st.fireAct.dur = tt - st.fireAct.t + 0.05; st.fireAct.lag = flight; }
      else st.fireAct = addAct({ kind: "fire", t: tt, dur: 0.05, ent: v.ent.id, tgt: T.ent.id, hit: false, lag: flight });
      if (hits > 0) st.fireAct.hit = true;
      if (hits > 0) pend.push({ t: tt + flight, kind: "shell", tgt: T, dmg: hits * (mg.dmgHE || 300) * (d.dmgMult || 1), act: st.fireAct });
    }
    // ---- anti-ship missiles
    if (canShoot(ai, tt) && useAsm && st.fired < ai.maxMsl && T.kind === "ship" && tt >= st.nextMsl && dist > st.asmMin && dist < st.asmRange * 0.96) {
      st.asm--; st.fired++; st.nextMsl = tt + 6;
      launchMissile(v, T, tt, st.r() < (0.55 + 0.35 * ai.skill) * (dist > st.asmRange * 0.75 ? 0.8 : 1), MISSILE_SPEED.ship, 0.13 * T.maxHp);
    }
    return { hdg, thr };
  }

  // ---------------------------------------------------------------- per-tick entry points
  function control(v, tt) {
    const st = S.get(v.ent.id); if (!st) return null;
    if (v.hp <= 0 || tt >= v.deadAt) return { dead: true };
    const ai = v.ent.ai;
    if (tt >= st.nextPick) { st.tgt = pickTarget(v, st, tt); st.nextPick = tt + 1.2; }
    if (st.tgt && !alive(st.tgt, tt)) st.tgt = null;
    const T = st.tgt;
    if (T) {
      const dist = Math.hypot(T.x - v.x, T.z - v.z, v.kind === "air" && T.kind === "air" ? T.y - v.y : 0);
      st.engaged = dist < ai.engage * (st.engaged ? 1.25 : 1);
    } else st.engaged = false;
    // the flare reflex works whenever a missile is inbound, even while following the route or when only chasing
    const threatened = v.kind === "air" && (ai.flares || ai.evade) && flights.some((m) => m.tgt === v.ent.id && m.t1 > tt && m.t1 - tt < 7 && !m.done);
    if (!st.engaged && !threatened) return null;
    if (!st.engaged) { const sv = st.tgt; st.tgt = null; const o = airControl(v, st, tt); st.tgt = sv; return o; }
    return v.kind === "air" ? airControl(v, st, tt) : shipControl(v, st, tt);
  }

  function post(tt) {
    // missiles reaching their targets, shells landing, bombs impacting
    for (const m of flights) {
      if (m.done || tt < m.t1) continue;
      m.done = true;
      const T = byId.get(m.tgt); if (!T) continue;
      if (m.hit) damage(T, m.dmg, m.t1, m.act, m.t1);
    }
    for (let i = pend.length - 1; i >= 0; i--) {
      const p = pend[i]; if (tt < p.t) continue; pend.splice(i, 1);
      const T = p.tgt;
      if (p.kind === "shell") damage(T, p.dmg, p.t, p.act, p.act.t + p.act.dur + 0.6 + (p.act.lag || 0));
      else if (p.kind === "bomb") { const off = Math.hypot(p.fx - T.x, p.fz - T.z); const r = T.kind === "ship" ? Math.max(20, (T.def.beam || 20) * 0.9 + (T.def.length || 100) * 0.12) : 30; p.act.hit = off < r; if (off < r) damage(T, 0.035 * T.maxHp, p.t, p.act, p.t); }
    }
  }
  return { control, post, auto, flights, S };
}
