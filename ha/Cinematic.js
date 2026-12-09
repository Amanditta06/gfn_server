// ============================================================================================================
//  HEAVY AIR — intro cinematic (plays after every login / new account, before the hangar appears)
//
//  An F-14A Tomcat (default skin) hunts a Russian MiG-29 across the desert at the same altitude: low pass, chase,
//  the MiG's break + "cobra", the Tomcat overshoots, gets a missile fired at it, drops flares, kills speed with the
//  airbrake so the MiG overshoots in turn, gets behind it, fires a missile (decoyed by flares) and finishes it with the
//  cannon. Everything is rendered live with the game's own world / aircraft models / FX / sound effects.
//
//  The two flights are pre-simulated once (kinematics only, 120 Hz), then the scene is played back on a timeline with a
//  list of camera shots (ground whoosh, wing cam, long-lens chase, cockpit POV, mirror view, missile cam, slow motion...).
//
//  Public API:   const cin = createIntroCinematic({ world, SFX, onReveal, onDone });
//                cin.start();  cin.frame(dt)  (every animation frame while cin.worldActive)  cin.skip();
//                cin.active / cin.worldActive
//  Order at the end of the film:  scene darkens -> "HEAVY AIR" fades in -> onReveal() (the caller swaps to the hangar behind
//  the black overlay) -> the overlay fades out and the hangar appears gradually -> onDone().
// ============================================================================================================
import * as THREE from "three";
import { sampleTerrainHeight } from "./catalog.js";

export const CIN_MAP = "el_alamein";
export const CIN_WEATHER = "clear";
const F14_ID = "usa_f14a_tomcat";
const MIG_ID = "ussr_mig29_913";

const D2R = Math.PI / 180;
const T0 = -4;                 // flight tracks start 4 s before the film starts (so the chase already has history)
const T_FILM = 60.5;           // last second of "scene" time (the fade to black starts a bit earlier)
const DT = 1 / 120;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const Yv = new THREE.Vector3(0, 1, 0);
const ground = (x, z) => sampleTerrainHeight(x, z, CIN_MAP);

// ------------------------------------------------------------------------------------------------ flight simulation
function rotateToward(dir, target, maxAng) {
  const d = clamp(dir.dot(target), -1, 1);
  const ang = Math.acos(d);
  if (ang < 1e-6) return dir;
  const axis = new THREE.Vector3().crossVectors(dir, target);
  if (axis.lengthSq() < 1e-12) axis.set(0, 1, 0);
  axis.normalize();
  return dir.clone().applyAxisAngle(axis, Math.min(ang, maxAng));
}

function makeTrack(n) {
  return { n, p: new Float32Array(n * 3), q: new Float32Array(n * 4), spd: new Float32Array(n) };
}

// Builds both flights + both missiles + flare paths. Pure maths (also runnable in node for tuning).
export function buildIntroScript() {
  const N = Math.ceil((T_FILM + 4 - T0) / DT) + 1;
  const mig = makeTrack(N), f14 = makeTrack(N);
  const P = (tr, i, out) => out.set(tr.p[i * 3], tr.p[i * 3 + 1], tr.p[i * 3 + 2]);
  const info = { events: {} };

  // ---- shared helpers
  const migS = { p: new THREE.Vector3(4000, 100, -1700), dir: new THREE.Vector3(0, 0, 1), speed: 250 };
  const f14S = { p: new THREE.Vector3(4000, 100, -2400), dir: new THREE.Vector3(0, 0, 1), speed: 250 };
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3();

  function trackPosAt(tr, t, out) {            // position of a recorded track at (possibly earlier) time t
    const f = (t - T0) / DT;
    if (f <= 0) { // before the track starts: extrapolate backwards along the initial straight line
      P(tr, 0, out); out.z -= (0 - f) * DT * 250; return out;
    }
    const i = Math.min(N - 2, Math.floor(f)), k = f - i;
    out.set(lerp(tr.p[i * 3], tr.p[i * 3 + 3], k), lerp(tr.p[i * 3 + 1], tr.p[i * 3 + 4], k), lerp(tr.p[i * 3 + 2], tr.p[i * 3 + 5], k));
    return out;
  }

  function advance(st, cmd, dt, t) {
    // speed
    if (cmd.speed !== undefined) {
      const dv = cmd.speed - st.speed;
      st.speed += clamp(dv, -(cmd.dec || 60) * dt, (cmd.acc || 40) * dt);
    }
    if (cmd.pursue) {
      const tgt = cmd.pursue.clone().sub(st.p);
      const dist = tgt.length();
      if (dist > 1e-3) st.dir = rotateToward(st.dir, tgt.divideScalar(dist), (cmd.omega || 0.5) * dt);
    } else {
      if (cmd.turnL) st.dir.applyAxisAngle(Yv, cmd.turnL * dt);
      let pr = cmd.pitch || 0;
      if (cmd.alt !== undefined) {            // altitude hold: gentle climb/descent angle toward the target altitude
        const gd = clamp((cmd.alt - st.p.y) * 0.004, -0.2, 0.2);
        pr += (gd - Math.asin(clamp(st.dir.y, -1, 1))) * 2.2;
      }
      if (pr) {
        const ax = new THREE.Vector3().crossVectors(st.dir, Yv);
        if (ax.lengthSq() > 1e-6) st.dir.applyAxisAngle(ax.normalize(), pr * dt);
      }
    }
    // ground-collision avoidance: never let a flight path get close to the dunes
    if (!cmd.noGcas) {
      const gnd = ground(st.p.x, st.p.z);
      const look = st.p.y + st.dir.y * st.speed * 1.3 - gnd;
      if (look < (cmd.minAgl || 75) && st.dir.y < 0.6) {
        const ax = new THREE.Vector3().crossVectors(st.dir, Yv);
        if (ax.lengthSq() > 1e-6) st.dir.applyAxisAngle(ax.normalize(), 0.7 * dt);
      }
    }
    st.dir.normalize();
    st.p.addScaledVector(st.dir, st.speed * dt);
  }

  function record(tr, st, i) {
    tr.p[i * 3] = st.p.x; tr.p[i * 3 + 1] = st.p.y; tr.p[i * 3 + 2] = st.p.z; tr.spd[i] = st.speed;
  }

  // ---- storyboard (all times in film seconds) -------------------------------------------------------------
  const T = {
    break0: 14.0, break1: 18.2,           // MiG's hard right break
    cobra0: 22.0, cobra1: 25.2,           // MiG cobra
    evade0: 25.4,                         // F-14 starts evading (he's been overshot)
    brake0: 33.2, brake1: 36.0,           // F-14 airbrake scissors
    jink0: 37.6,                          // MiG starts jinking (F-14 is now behind him)
    mFire: 29.4,                          // MiG fires at the F-14
    fFire: 44.6,                          // F-14 fires at the MiG
    gun0: 48.6, gun1: 50.6,               // F-14 cannon burst
    kill: 52.3,                           // MiG explodes
  };
  info.T = T;

  // MiG commands -----------------------------------------------------------------------------------------------------------
  let hitSpiral = false;
  function migCmd(t) {
    if (t < T.break0) return { speed: 250, turnL: 5 * D2R * Math.sin(0.55 * t + 0.4), alt: 110 + 14 * Math.sin(0.4 * t) };
    if (t < T.break1) { const r = smooth(T.break0, T.break0 + 0.5, t) * (1 - smooth(T.break1 - 0.5, T.break1, t)); return { speed: 250, turnL: -33 * D2R * r, alt: 170 }; }
    if (t < T.cobra0) return { speed: 250, alt: 210 };
    if (t < T.cobra1) {
      const k = t - T.cobra0;
      return { speed: 62, dec: 130, pitch: k < 1.6 ? 9 * D2R * (1 - k / 1.6) : 0 };
    }
    if (t < T.jink0 - 1.6) {
      // hunting the Tomcat: aims at a point beside it (never right through it), a little lead
      const f = f14S;
      const side = new THREE.Vector3().crossVectors(f.dir, Yv).normalize().multiplyScalar(t > T.brake0 ? 95 : 20);
      const target = f.p.clone().addScaledVector(f.dir, f.speed * 0.25).add(side);
      return { speed: t < T.brake0 ? 272 : 262, acc: 70, pursue: target, omega: (t < T.cobra1 + 1.5 ? 55 : 34) * D2R };
    }
    if (t < T.kill) {
      if (t >= T.gun0 + 0.9) hitSpiral = true;
      // post-hit: drops a wing and goes down burning
      if (hitSpiral) return { speed: 235, turnL: -18 * D2R, pitch: -9 * D2R, minAgl: 120 };
      const ph = Math.floor((t - T.jink0) / 1.45);
      const sgn = ph % 2 === 0 ? 1 : -1;
      const ramp = smooth(0, 0.35, ((t - T.jink0) % 1.45 + 1.45) % 1.45);
      return { speed: 282, acc: 40, turnL: sgn * 30 * D2R * ramp, alt: 330 };
    }
    return { speed: 200, noGcas: true };
  }
  // F-14 commands -----------------------------------------------------------------------------------------------------------
  const rangeWanted = (t) => t < 44.6 ? 470 : t < T.gun0 ? lerp(470, 235, smooth(44.6, T.gun0, t)) : 225;
  function f14Cmd(t) {
    if (t < T.evade0) return { speed: 262, alt: 240 };
    if (t < T.brake0 - 3.4) {
      const k = t - T.evade0;
      const seg = k < 1.7 ? -1 : k < 4.1 ? 1 : -1;
      const kk = k < 1.7 ? k : (k < 4.1 ? k - 1.7 : k - 4.1);
      return { speed: 262, turnL: seg * 30 * D2R * smooth(0, 0.3, kk), alt: 300 };
    }
    if (t < T.brake0) return { speed: 262, turnL: -6 * D2R, alt: 300 };
    if (t < T.brake1) {
      // airbrake + hard turn toward the MiG's side while he is shooting past
      return { speed: 95, dec: 105, pursue: migS.p.clone().add(new THREE.Vector3(0, 75, 0)), omega: 62 * D2R };
    }
    if (t < T.kill) {
      const rng = migS.p.distanceTo(f14S.p);
      const lead = migS.p.clone().addScaledVector(migS.dir, migS.speed * 0.3);
      const sp = t < T.brake1 + 1.4 ? 160 : clamp(migS.speed + (rng - rangeWanted(t)) * 0.7, 200, 370);
      return { speed: sp, acc: 90, dec: 60, pursue: lead, omega: (t < T.jink0 + 2 ? 62 : 38) * D2R };
    }
    // after the kill: pull up and bank away
    const k = t - T.kill;
    return { speed: 285, pitch: (k < 2.2 ? 14 : 5) * D2R, turnL: (k > 0.8 ? -12 : 0) * D2R, noGcas: true };
  }

  // live-view helpers over the recorded history (used by the controllers)
  let curI = 0;
  const mHist = { p: new THREE.Vector3(), dir: new THREE.Vector3(), speed: 0 };
  
  // ---- main integration loop
  let ghostLast = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const t = T0 + i * DT;
    curI = i;
    const mc = migCmd(t);
    advance(migS, mc, DT, t);
    record(mig, migS, i);

    if (t < T.cobra0 - 0.0) {
      // ghost flight: the Tomcat flies MiG's path with a lag that closes from 2.7 s to 0.8 s and an offset that opens up
      const lag = lerp(2.7, 0.8, smooth(0, T.cobra0, t)) + 0.1 * Math.sin(t * 0.9);
      trackPosAt(mig, t - lag, tmpA);
      const hd = trackPosAt(mig, t - lag + 0.05, tmpB).sub(tmpA); hd.y = 0;
      if (hd.lengthSq() < 1e-9) hd.set(0, 0, 1);
      hd.normalize();
      const right = tmpC.crossVectors(hd, Yv).normalize();            // right-hand side of the heading
      const off = smooth(9, 21, t);
      tmpA.addScaledVector(right, 6 + 62 * off); tmpA.y += 4 + 18 * off;
      if (i > 0) {
        tmpB.copy(tmpA).sub(f14S.p);
        const sp = tmpB.length() / DT;
        if (sp > 1) { f14S.dir.copy(tmpB).normalize(); f14S.speed = sp; }
      }
      f14S.p.copy(tmpA);
    } else {
      advance(f14S, f14Cmd(t), DT, t);
    }
    record(f14, f14S, i);
  }

  // ---- attitude (from the path: nose along velocity, lift vector from the acceleration -> bank follows the turn)
  function attitude(tr) {
    const v = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      for (let k = 0; k < 3; k++) v[i * 3 + k] = (tr.p[b * 3 + k] - tr.p[a * 3 + k]) / ((b - a) * DT);
    }
    tr.v = v;
    const q = new THREE.Quaternion(), prev = new THREE.Quaternion(), m = new THREE.Matrix4();
    const f = new THREE.Vector3(), u = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), acc = new THREE.Vector3();
    const K = 8;
    for (let i = 0; i < N; i++) {
      f.set(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).normalize();
      const a = Math.max(0, i - K), b = Math.min(N - 1, i + K);
      acc.set((v[b * 3] - v[a * 3]) / ((b - a) * DT), (v[b * 3 + 1] - v[a * 3 + 1]) / ((b - a) * DT), (v[b * 3 + 2] - v[a * 3 + 2]) / ((b - a) * DT));
      acc.addScaledVector(f, -acc.dot(f));                           // component perpendicular to the flight path
      u.set(0, 9.81, 0).addScaledVector(acc, 0.55);
      u.addScaledVector(f, -u.dot(f));
      if (u.lengthSq() < 1e-4) u.copy(Yv).addScaledVector(f, -Yv.dot(f));
      u.normalize();
      x.crossVectors(u, f).normalize(); y.crossVectors(f, x);
      m.makeBasis(x, y, f); q.setFromRotationMatrix(m);
      if (i > 0) q.premultiply(new THREE.Quaternion()); // (no-op, keeps the flow explicit)
      if (i === 0) prev.copy(q); else { prev.slerp(q, 1 - Math.exp(-DT / 0.085)); q.copy(prev); }
      tr.q[i * 4] = q.x; tr.q[i * 4 + 1] = q.y; tr.q[i * 4 + 2] = q.z; tr.q[i * 4 + 3] = q.w;
    }
  }
  attitude(mig); attitude(f14);

  // ---- missiles ------------------------------------------------------------------------------------------------------------------
  function sampleP(tr, t, out) { return trackPosAt(tr, t, out); }
  function flarePath(tr, tf, nBursts) {
    // matches the world's flare physics closely enough (drag 0.85/s on x,z; 14.5 m/s² gravity)
    const out = [];
    const q = new THREE.Quaternion(), back = new THREE.Vector3();
    const idx = Math.round((tf - T0) / DT);
    q.set(tr.q[idx * 4], tr.q[idx * 4 + 1], tr.q[idx * 4 + 2], tr.q[idx * 4 + 3]);
    back.set(0, -0.7, -2.4).applyQuaternion(q);
    const p = new THREE.Vector3(tr.p[idx * 3], tr.p[idx * 3 + 1], tr.p[idx * 3 + 2]).add(back);
    const upv = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const vel = new THREE.Vector3(tr.v[idx * 3], tr.v[idx * 3 + 1], tr.v[idx * 3 + 2]).multiplyScalar(0.45).addScaledVector(upv, -16); vel.y -= 10;
    const start = { p: p.clone(), v: vel.clone(), t: tf };
    const n = Math.ceil((8) / DT);
    for (let i = 0; i < n; i++) {
      vel.x *= Math.max(0, 1 - 0.85 * DT); vel.z *= Math.max(0, 1 - 0.85 * DT); vel.y -= 14.5 * DT;
      p.addScaledVector(vel, DT);
      out.push(p.clone());
    }
    return { start, pos: (t) => out[clamp(Math.round((t - tf) / DT), 0, out.length - 1)] };
  }

  function simMissile(shooter, target, tLaunch, tDecoy, flares) {
    // returns { t0, t1, p: Vector3[], v: Vector3[] }  — proportional-ish pursuit with a turn-rate limit; switches to the flares after tDecoy
    const pos = new THREE.Vector3(), dir = new THREE.Vector3(), tmp = new THREE.Vector3(), tv = new THREE.Vector3();
    const i0 = Math.round((tLaunch - T0) / DT);
    const sq = new THREE.Quaternion(shooter.q[i0 * 4], shooter.q[i0 * 4 + 1], shooter.q[i0 * 4 + 2], shooter.q[i0 * 4 + 3]);
    const belly = new THREE.Vector3(0.0, -0.8, 2.0).applyQuaternion(sq);
    pos.set(shooter.p[i0 * 3], shooter.p[i0 * 3 + 1], shooter.p[i0 * 3 + 2]).add(belly);
    dir.set(shooter.v[i0 * 3], shooter.v[i0 * 3 + 1], shooter.v[i0 * 3 + 2]).normalize();
    const ps = [], vs = [];
    let t = tLaunch, spd = 0;
    let tEnd = tLaunch;
    let hit = false;
    for (let s = 0; s < 6 / DT; s++, t += DT) {
      spd = Math.min(560, 230 + (t - tLaunch) * 420);
      const useFlare = flares && t >= tDecoy;
      const idx = clamp(Math.round((t - T0) / DT), 0, N - 1);
      if (useFlare) tmp.copy(flares.pos(t)); else tmp.set(target.p[idx * 3], target.p[idx * 3 + 1], target.p[idx * 3 + 2]);
      tv.copy(tmp).sub(pos);
      const dist = tv.length();
      const vOff = (t - tLaunch) < 0.35 ? 0 : 1;                       // first moments: ballistic along the rail
      if (vOff) dir.copy(rotateToward(dir, tv.clone().divideScalar(dist || 1), 2.6 * DT));
      pos.addScaledVector(dir, spd * DT);
      ps.push(pos.clone()); vs.push(dir.clone().multiplyScalar(spd));
      tEnd = t;
      if (dist < 16 && vOff) { hit = true; break; }
    }
    return { t0: tLaunch, t1: tEnd, p: ps, v: vs, hit };
  }

  // 1st missile (MiG -> Tomcat): find its natural arrival time, then time the flare so it is decoyed ~1 s before arrival
  const m1plain = simMissile(mig, f14, T.mFire, 999, null);
  info.m1plain = m1plain.t1;
  const tf1 = clamp(m1plain.t1 - 1.15, T.mFire + 0.8, 40);
  const fl1 = flarePath(f14, tf1);
  const m1 = simMissile(mig, f14, T.mFire, tf1 + 0.45, fl1);
  // 2nd missile (Tomcat -> MiG)
  const m2plain = simMissile(f14, mig, T.fFire, 999, null);
  info.m2plain = m2plain.t1;
  const tf2 = clamp(m2plain.t1 - 1.1, T.fFire + 0.8, 60);
  const fl2 = flarePath(mig, tf2);
  const m2 = simMissile(f14, mig, T.fFire, tf2 + 0.45, fl2);

  info.tf1 = tf1; info.tf2 = tf2;
  return { N, mig, f14, m1, m2, fl1, fl2, tf1, tf2, info };
}

// ------------------------------------------------------------------------------------------------ track sampling
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
export function sampleTrack(tr, t, out) {
  const f = clamp((t - T0) / DT, 0, tr.n - 2);
  const i = Math.floor(f), k = f - i;
  out.p.set(lerp(tr.p[i * 3], tr.p[i * 3 + 3], k), lerp(tr.p[i * 3 + 1], tr.p[i * 3 + 4], k), lerp(tr.p[i * 3 + 2], tr.p[i * 3 + 5], k));
  out.v.set(lerp(tr.v[i * 3], tr.v[i * 3 + 3], k), lerp(tr.v[i * 3 + 1], tr.v[i * 3 + 4], k), lerp(tr.v[i * 3 + 2], tr.v[i * 3 + 5], k));
  _q0.set(tr.q[i * 4], tr.q[i * 4 + 1], tr.q[i * 4 + 2], tr.q[i * 4 + 3]);
  _q1.set(tr.q[i * 4 + 4], tr.q[i * 4 + 5], tr.q[i * 4 + 6], tr.q[i * 4 + 7]);
  out.q.copy(_q0).slerp(_q1, k);
  out.spd = lerp(tr.spd[i], tr.spd[i + 1], k);
  return out;
}
export const CIN_TIMES = { T0, T_FILM, DT };

// ================================================================================================ the film
const V3 = THREE.Vector3, QT = THREE.Quaternion;
const mkSt = () => ({ p: new V3(), v: new V3(), q: new QT(), spd: 0, fwd: new V3(), up: new V3(), left: new V3() });
function axes(s) { s.fwd.set(0, 0, 1).applyQuaternion(s.q); s.up.set(0, 1, 0).applyQuaternion(s.q); s.left.set(1, 0, 0).applyQuaternion(s.q); }
// world point relative to an aircraft's body frame: f = ahead, u = above, r = to the RIGHT
const rel = (s, f, u, r, out = new V3()) => out.copy(s.p).addScaledVector(s.fwd, f).addScaledVector(s.up, u).addScaledVector(s.left, -r);

// slow motion (explosions): scene-time per real-time
function timeScale(T) {
  let k = 1;
  k = Math.min(k, 1 - 0.62 * smooth(30.95, 31.15, T) * (1 - smooth(32.1, 32.5, T)));       // missile eaten by the flares
  k = Math.min(k, 1 - 0.58 * smooth(46.15, 46.35, T) * (1 - smooth(47.2, 47.6, T)));       // second missile eaten by the flares
  k = Math.min(k, 1 - 0.68 * smooth(52.25, 52.45, T) * (1 - smooth(53.6, 54.3, T)));       // the kill
  return k;
}

export function createIntroCinematic({ world, SFX, onReveal, onDone } = {}) {
  let script = null;
  let active = false, worldActive = false;
  let phase = "idle";          // play | title | skipfade | reveal | idle
  let T = 0, lastT = 0, phaseClock = 0, postClock = 0;
  let skipHold = 0, holding = false, lineIdx = -1;
  let el = null, music = null;
  let revealCalled = false;
  const debug = { hold: false };

  const M = mkSt(), F = mkSt();
  const mis = { p: new V3(), v: new V3() };
  const cam = { pos: new V3(), look: new V3(), fov: 50, roll: 0 };
  const smLook = new V3();
  const camOut = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, roll: 0, fov: 50 };
  let curShot = -1;
  const tmp = new V3(), tmp2 = new V3(), tmp3 = new V3();
  const events = [];
  let gunAcc = 0, gunSfx = 0, hitAcc = 0;
  const fired = new Set();

  // ------------------------------------------------------------------------------------------------ shots
  let SH = null;
  function buildShots() {
    const A = new V3(), B = new V3();
    const sM = mkSt(), sF = mkSt();
    const at = (tr, t, st) => { sampleTrack(tr, t, st); axes(st); return st; };
    // fixed camera anchors computed once from the recorded flights
    const anc = {};
    at(script.mig, 2.9, sM);
    anc.ground = sM.p.clone().addScaledVector(sM.left, -300); anc.ground.y = ground(anc.ground.x, anc.ground.z) + 1.7;
    at(script.mig, 15.8, sM); anc.brk = sM.p.clone().addScaledVector(sM.left, -85); anc.brk.y -= 15;
    at(script.mig, 22.0, sM); anc.cobra = sM.p.clone().addScaledVector(sM.left, -125); anc.cobra.y -= 10;
    at(script.mig, 35.6, sM); at(script.f14, 35.6, sF); anc.scis = sM.p.clone().add(sF.p).multiplyScalar(0.5).addScaledVector(sM.left, 330); anc.scis.y -= 10;
    anc.m1end = script.m1.p[script.m1.p.length - 1].clone();
    anc.m2end = script.m2.p[script.m2.p.length - 1].clone();
    at(script.mig, 46.2, sM); anc.m2view = anc.m2end.clone().addScaledVector(sM.left, 190); anc.m2view.y += 20;
    at(script.mig, script.info.T.kill, sM); anc.kill = sM.p.clone(); anc.killView = sM.p.clone().addScaledVector(sM.left, -170); anc.killView.y += 12;
    at(script.f14, 57.4, sF); anc.outro = sF.p.clone().addScaledVector(sF.left, 70).addScaledVector(sF.fwd, 20); anc.outro.y -= 10;
    at(script.mig, 31.05, sM); at(script.f14, 31.05, sF); anc.m1view = anc.m1end.clone().addScaledVector(sF.left, -75).addScaledVector(sF.fwd, -70); anc.m1view.y += 14;
    const shot = (t0, t1, fn, o = {}) => ({ t0, t1, fn, ...o });
    return [
      // 0  ground whoosh: both jets scream over the dune
      shot(0, 5.7, (T, c) => {
        c.pos.copy(anc.ground);
        const kF = smooth(3.7, 4.7, T);
        c.look.copy(M.p).lerp(F.p, kF);
        c.look.y -= c.pos.distanceTo(c.look) * 0.17;          // jets in the upper third, dunes and horizon below
        c.fov = lerp(22, 40, smooth(1.6, 3.4, T));
      }, { k: 26, shake: 0.03 }),
      // 1  wing cam on the Tomcat
      shot(5.7, 9.3, (T, c, u) => {
        rel(F, lerp(30, 16, u), 4, 36 - 8 * u, c.pos);
        c.look.copy(F.p).addScaledVector(F.fwd, 3);
        c.fov = 44;
      }, { k: 30, shake: 0.05 }),
      // 2  long lens chase (MiG compressed in front of the Tomcat's tail)
      shot(9.3, 12.2, (T, c, u) => {
        rel(F, -30, 7, 9, c.pos);
        c.look.copy(M.p); c.fov = lerp(22, 15, u);
      }, { k: 20, shake: 0.08 }),
      // 3  cockpit POV, target locked
      shot(12.2, 14.0, (T, c) => {
        rel(F, 4.2, 1.45, 0, c.pos);
        c.look.copy(M.p); c.fov = 28; c.upv = F.up;
      }, { k: 14, shake: 0.06, hud: "lock" }),
      // 4  the break (fixed camera inside the turn, whip pan)
      shot(14.0, 17.8, (T, c, u) => {
        c.pos.copy(anc.brk); c.look.copy(M.p).lerp(F.p, smooth(0.45, 0.8, u)); c.fov = 40;
      }, { k: 9, shake: 0.03 }),
      // 5  MiG pilot's mirror: the Tomcat swells behind him
      shot(17.8, 20.5, (T, c, u) => {
        rel(M, 2.2, 1.7, 0.5, c.pos); c.look.copy(F.p); c.fov = lerp(24, 16, u); c.upv = M.up;
      }, { k: 18, shake: 0.12 }),
      // 6  Tomcat hero close-up, nose-quarter
      shot(20.5, 22.0, (T, c, u) => {
        rel(F, lerp(20, 13, u), 1.8, 6.5, c.pos); c.look.copy(F.p).addScaledVector(F.fwd, 1.5).addScaledVector(F.up, 0.8); c.fov = 34;
      }, { k: 40, shake: 0.1 }),
      // 7  the cobra, side-on; the Tomcat streaks across the foreground
      shot(22.0, 23.9, (T, c) => {
        c.pos.copy(anc.cobra); c.look.copy(M.p); c.fov = 32;
      }, { k: 16, shake: 0.03 }),
      // 8  over the shoulder: the MiG hangs behind as we overshoot
      shot(23.9, 25.5, (T, c) => {
        rel(F, 1.0, 1.5, 0, c.pos); c.look.copy(M.p); c.fov = 62; c.upv = F.up;
      }, { k: 10, shake: 0.1 }),
      // 9  predator view: the MiG pilot sights the fleeing Tomcat
      shot(25.5, 27.9, (T, c, u) => {
        rel(M, 5, 2.2, 0, c.pos); c.look.copy(F.p); c.fov = lerp(13, 9, u); c.upv = M.up;
      }, { k: 14, shake: 0.14, hud: "lock", hudTarget: "F" }),
      // 10 tail-end look back: the MiG closes
      shot(27.9, 29.4, (T, c, u) => {
        rel(F, -12, 3.0, 2.0, c.pos); c.look.copy(M.p); c.fov = lerp(16, 11, u);
      }, { k: 14, shake: 0.1 }),
      // 11 missile leaves the rail
      shot(29.4, 30.15, (T, c) => {
        rel(M, -20, 2, 20, c.pos); c.look.copy(M.p).addScaledVector(M.fwd, 3); c.fov = 38;
      }, { k: 12, shake: 0.08 }),
      // 12 missile cam
      shot(30.15, 31.05, (T, c) => {
        c.pos.copy(mis.p).addScaledVector(tmp.copy(mis.v).normalize(), -16); c.pos.y += 5; c.pos.x += 4;
        c.look.copy(F.p); c.fov = 34;
      }, { k: 22, shake: 0.12 }),
      // 13 slow motion: the missile dies in the flares behind the Tomcat
      shot(31.05, 32.9, (T, c, u) => {
        c.pos.copy(anc.m1view); c.look.copy(anc.m1end).lerp(F.p, smooth(0.15, 1.0, u) * 0.55); c.fov = 44;
      }, { k: 8, shake: 0.06 }),
      // 14 MiG cockpit: the Tomcat suddenly balloons (airbrake)
      shot(32.9, 35.0, (T, c, u) => {
        rel(M, 3.6, 1.5, 0, c.pos); c.look.copy(F.p); c.fov = lerp(16, 42, u * u); c.upv = M.up;
      }, { k: 16, shake: 0.12 }),
      // 15 the scissors, fixed
      shot(35.0, 36.7, (T, c) => {
        c.pos.copy(anc.scis); c.look.copy(M.p).lerp(F.p, 0.5); c.fov = 42;
      }, { k: 10, shake: 0.03 }),
      // 16 Tomcat cockpit as the MiG shoots past
      shot(36.7, 38.3, (T, c) => {
        rel(F, 3.8, 1.5, 0, c.pos); c.look.copy(M.p); c.fov = 46; c.upv = F.up;
      }, { k: 9, shake: 0.14 }),
      // 17 wing-high chase
      shot(38.3, 41.2, (T, c, u) => {
        rel(F, -9, 5, 17 - 4 * u, c.pos); c.look.copy(M.p); c.fov = 26;
      }, { k: 18, shake: 0.08 }),
      // 18 MiG mirror, the Tomcat is right there
      shot(41.2, 42.9, (T, c, u) => {
        rel(M, 2.2, 1.7, -0.5, c.pos); c.look.copy(F.p); c.fov = lerp(14, 10, u); c.upv = M.up;
      }, { k: 18, shake: 0.14 }),
      // 19 Tomcat cockpit with the lock tone
      shot(42.9, 44.6, (T, c) => {
        rel(F, 4.2, 1.45, 0, c.pos); c.look.copy(M.p); c.fov = 16; c.upv = F.up;
      }, { k: 14, shake: 0.08, hud: "lock" }),
      // 20 launch, external
      shot(44.6, 45.55, (T, c, u) => {
        rel(F, 30, 3, 17 - 4 * u, c.pos); c.look.copy(F.p).addScaledVector(F.fwd, -2); c.fov = 46;
      }, { k: 20, shake: 0.08 }),
      // 21 flares burst at the MiG's tail
      shot(45.55, 46.2, (T, c) => {
        rel(M, -24, 5.5, 8, c.pos); c.look.copy(M.p).addScaledVector(M.fwd, -8); c.fov = 52;
      }, { k: 20, shake: 0.12 }),
      // 22 slow motion: missile detonates in the flares
      shot(46.2, 47.7, (T, c) => {
        c.pos.copy(anc.m2view); c.look.copy(anc.m2end).lerp(M.p, smooth(46.9, 47.6, T)); c.fov = 40;
      }, { k: 10, shake: 0.03 }),
      // 23 lock again
      shot(47.7, 48.6, (T, c) => {
        rel(F, 4.2, 1.45, 0, c.pos); c.look.copy(M.p); c.fov = 18; c.upv = F.up;
      }, { k: 14, shake: 0.1, hud: "lock" }),
      // 24 guns
      shot(48.6, 50.35, (T, c, u) => {
        rel(F, 4.0, 1.5, 0.3, c.pos); c.look.copy(M.p); c.fov = lerp(30, 22, u); c.upv = F.up;
      }, { k: 14, shake: 0.26, hud: "lock" }),
      // 25 the MiG burns
      shot(50.35, 52.3, (T, c, u) => {
        rel(M, -46 + 8 * u, 8, 15, c.pos); c.look.copy(M.p); c.fov = 38;
      }, { k: 20, shake: 0.12 }),
      // 26 explosion, slow motion, the Tomcat punches through
      shot(52.3, 55.2, (T, c, u) => {
        c.pos.copy(anc.killView); c.look.copy(anc.kill).lerp(F.p, smooth(0.35, 0.8, u)); c.fov = 46;
      }, { k: 7, shake: 0.03 }),
      // 27 outro, part 1: wing-camera as the Tomcat banks away
      shot(55.2, 57.4, (T, c, u) => {
        rel(F, -26 + 6 * u, 5, 22, c.pos); c.look.copy(F.p); c.fov = 38;
      }, { k: 16, shake: 0.05 }),
      // 28 outro, part 2: camera stays behind, the Tomcat shrinks into the sky
      shot(57.4, 61, (T, c, u) => {
        c.pos.copy(anc.outro); c.look.copy(F.p); c.fov = lerp(34, 12, u);
      }, { k: 24, shake: 0.0 }),
    ];
  }

  // ------------------------------------------------------------------------------------------------ DOM overlays
  function buildOverlay() {
    if (!document.getElementById("haCinStyle")) {
      const st = document.createElement("style"); st.id = "haCinStyle";
      st.textContent = `
      #haCin{position:fixed;inset:0;z-index:99990;pointer-events:none;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
      #haCin .bar{position:absolute;left:0;right:0;background:#000;height:0;transition:height 1.1s cubic-bezier(.2,.7,.2,1)}
      #haCin .bar.t{top:0}#haCin .bar.b{bottom:0}
      #haCin.on .bar{height:11.5vh}
      #haCin .vig{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
      #haCin .black{position:absolute;inset:0;background:#000;opacity:1}
      #haCin .skip{position:absolute;right:20px;bottom:calc(5.75vh - 17px);display:flex;align-items:center;gap:10px;color:#e8e4d8;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.82;pointer-events:auto;cursor:pointer;user-select:none;transition:opacity .5s}
      #haCin .skip.hide{opacity:0;pointer-events:none}
      #haCin .skip svg{width:34px;height:34px;flex:none}
      #haCin .skip .key{font-weight:800;color:#fff;border:1px solid rgba(255,255,255,.55);border-radius:4px;padding:1px 6px;margin:0 2px}
      #haCin .title{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0}
      #haCin .title h1{margin:0;font-size:clamp(40px,9.5vw,132px);font-weight:800;letter-spacing:.24em;padding-left:.24em;color:#f6f1e3;text-shadow:0 0 28px rgba(255,170,70,.45),0 0 90px rgba(255,120,30,.25)}
      #haCin .title .rule{height:2px;width:min(46vw,520px);margin-top:14px;background:linear-gradient(90deg,transparent,#e9b15a,transparent)}
      #haCin .lock{position:absolute;width:74px;height:74px;margin:-37px 0 0 -37px;border:2px solid #7dff9a;box-shadow:0 0 10px rgba(80,255,130,.55);opacity:0;display:none}
      #haCin .lock::before,#haCin .lock::after{content:"";position:absolute;background:#7dff9a}
      #haCin .lock::before{left:50%;top:-12px;width:2px;height:10px}
      #haCin .lock::after{left:50%;bottom:-12px;width:2px;height:10px}
      #haCin .lock .lt{position:absolute;left:84px;top:2px;white-space:nowrap;color:#7dff9a;font:700 12px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.12em;text-shadow:0 0 6px rgba(80,255,130,.7)}
      #haCin .lock.blink{animation:haCinBlink .5s steps(2,end) infinite}
      @keyframes haCinBlink{50%{opacity:.25}}`;
      document.head.appendChild(st);
    }
    el = document.createElement("div"); el.id = "haCin";
    el.innerHTML = `<div class="vig"></div><div class="bar t"></div><div class="bar b"></div>
      <div class="lock"><div class="lt"></div></div>
      <div class="black"></div>
      <div class="title"><h1>HEAVY AIR</h1><div class="rule"></div></div>
      <div class="skip"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.28)" stroke-width="3"/><circle class="ring" cx="18" cy="18" r="15" fill="none" stroke="#ffd37a" stroke-width="3" stroke-linecap="round" stroke-dasharray="94.25" stroke-dashoffset="94.25" transform="rotate(-90 18 18)"/></svg><span>Segure <span class="key">ESPAÇO</span> para pular</span></div>`;
    document.body.appendChild(el);
    el._black = el.querySelector(".black"); el._ring = el.querySelector(".ring"); el._skip = el.querySelector(".skip"); el._title = el.querySelector(".title"); el._lock = el.querySelector(".lock"); el._lt = el.querySelector(".lt");
    requestAnimationFrame(() => el && el.classList.add("on"));
    el._skip.addEventListener("pointerdown", (e) => { holding = true; e.preventDefault(); });
    window.addEventListener("pointerup", onPtrUp, true);
  }
  const onPtrUp = () => { holding = false; };
  function onKeyDown(e) {
    if (!active) return;
    if (e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); holding = true; }
  }
  function onKeyUp(e) { if (!active) return; if (e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); holding = false; } }
  function onBlur() { holding = false; }

  // (no music and no dialogue: only the game's own sound effects play during the film)

  // ------------------------------------------------------------------------------------------------ frame building
  const planeA = { id: "cin_f14", ac: F14_ID, team: 0, sk: "default", alive: 1, wd: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, thr: 0.95, onG: 0, pt: [100, 100, 100, 100], gd: 0, fs: 0, ba: 0, fm: 0, hp: 100, mhp: 100, netIdx: 0, nm: "FALCÃO 1", k: 0, d: 0 };
  const planeB = { id: "cin_mig", ac: MIG_ID, team: 1, sk: "default", alive: 1, wd: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, thr: 0.95, onG: 0, pt: [100, 100, 100, 100], gd: 0, fs: 0, ba: 0, fm: 0, hp: 100, mhp: 100, netIdx: 1, nm: "BANDIDO", k: 0, d: 0 };
  const frame = { st: 0, planes: [planeA, planeB], missiles: [], events: [], bases: undefined };

  function poseFor(Tc, mig) {                  // pose of a plane at scene time Tc (incl. cobra / death-roll extras)
    const st = mig ? M : F;
    sampleTrack(mig ? script.mig : script.f14, Tc, st);
    if (mig) {
      const k0 = script.info.T.cobra0;
      const al = (smooth(k0, k0 + 0.85, Tc) * (1 - smooth(24.1, 25.3, Tc))) * 100 * D2R;
      if (al > 0.001) st.q.multiply(_q0.setFromAxisAngle(new V3(1, 0, 0), -al));
      const th = script.info.T.gun0 + 1.0;
      if (Tc > th) st.q.multiply(_q0.setFromAxisAngle(new V3(0, 0, 1), -(Tc - th) * 2.3));
    }
    axes(st);
    return st;
  }
  function fillPlane(p, st, Tc, mig) {
    p.x = st.p.x; p.y = st.p.y; p.z = st.p.z; p.qx = st.q.x; p.qy = st.q.y; p.qz = st.q.z; p.qw = st.q.w; { const sp = st.v.length(), kc = sp > 256 ? 256 / sp : 1; p.vx = st.v.x * kc; p.vy = st.v.y * kc; p.vz = st.v.z * kc; }   // (reported speed stays below the transonic vapour-cone band so the jets stay clearly visible)
    const TT = script.info.T;
    if (mig) {
      p.thr = Tc > TT.gun0 + 1 ? 0.3 : 0.97;
      const hit = Tc > TT.gun0 + 0.95;
      p.fm = hit ? 1 | 8 : 0; p.hp = hit ? 22 : 100; p.pt = hit ? [30, 100, 90, 20] : [100, 100, 100, 100];
      p.alive = Tc < TT.kill ? 1 : 0;
    } else {
      const brake = Tc > TT.brake0 && Tc < TT.brake1 + 1.6;
      p.thr = brake ? 0.35 : 0.97; p.ba = brake ? 1 : 0; p.fs = (Tc > TT.brake0 + 0.2 && Tc < TT.brake1 + 1.8) ? 2 : 0;
    }
  }

  function trackIdx(arr, tStart, Tq) { return clamp(Math.round((Tq - tStart) / DT), 0, arr.length - 1); }

  function pushEvents(Tn) {
    const TT = script.info.T;
    const once = (key, t, fn) => { if (!fired.has(key) && lastT < t && Tn >= t) { fired.add(key); fn(); } };
    const sfx = (n, v = 0.9) => { try { SFX.play(n, v); } catch (e) { /* ignore */ } };
    once("m1", TT.mFire, () => sfx("missile_launch", 1));
    for (let i = 0; i < 3; i++) once("fl1" + i, script.tf1 + i * 0.22, () => { sfx("flare", 1); flareBurst(F, 0.45); });
    once("m1x", script.m1.t1, () => { const p = script.m1.p[script.m1.p.length - 1]; world.spawnExplosion(p.x, p.y, p.z); world.spawnExplosion(p.x + 4, p.y + 2, p.z); sfx("explode", 1); });
    once("m2", TT.fFire, () => sfx("missile_launch", 1));
    for (let i = 0; i < 3; i++) once("fl2" + i, script.tf2 + i * 0.22, () => { sfx("flare", 1); flareBurst(M, 0.45); });
    once("m2x", script.m2.t1, () => { const p = script.m2.p[script.m2.p.length - 1]; world.spawnExplosion(p.x, p.y, p.z); world.spawnExplosion(p.x - 3, p.y + 3, p.z + 2); sfx("explode", 1); });
    once("kill", TT.kill, () => {
      const p = M.p;
      world.spawnBombExplosion(p.x, p.y, p.z, false); world.spawnExplosion(p.x, p.y, p.z); world.spawnExplosion(p.x + 7, p.y + 3, p.z - 5);
      sfx("explode", 1); setTimeout(() => sfx("explode", 0.8), 180);
    });
  }
  function flareBurst(st, kick) {
    tmp.set(0, -0.7, -2.4).applyQuaternion(st.q).add(st.p);
    world.spawnFlareBurst(tmp.x, tmp.y, tmp.z, st.v.x * kick - st.up.x * 16, st.v.y * kick - st.up.y * 16 - 10, st.v.z * kick - st.up.z * 16);
  }
  function gunFire(dt) {
    const TT = script.info.T;
    if (T < TT.gun0 || T > TT.gun1) return;
    gunAcc += dt; gunSfx += dt; hitAcc += dt;
    while (gunAcc >= 1 / 50) {
      gunAcc -= 1 / 50;
      const rng = M.p.distanceTo(F.p), tof = rng / 1050;
      tmp.copy(M.p).addScaledVector(M.v, tof).sub(F.p).normalize();
      tmp.x += (Math.random() - 0.5) * 0.004; tmp.y += (Math.random() - 0.5) * 0.004; tmp.z += (Math.random() - 0.5) * 0.004;
      tmp2.copy(F.p).addScaledVector(F.fwd, 8.5).addScaledVector(F.left, 0.9).addScaledVector(F.up, -0.15);
      world.spawnTracer(0, true, tmp2.x, tmp2.y, tmp2.z, F.v.x + tmp.x * 1050, F.v.y + tmp.y * 1050, F.v.z + tmp.z * 1050);
    }
    if (gunSfx >= 0.085) { gunSfx = 0; try { SFX.play("cannon", 1); } catch (e) { /* ignore */ } }
    if (T > TT.gun0 + 0.85 && hitAcc >= 0.07) {
      hitAcc = 0;
      frame.events.push([1, M.p.x + (Math.random() - 0.5) * 8, M.p.y + (Math.random() - 0.5) * 2, M.p.z + (Math.random() - 0.5) * 8]);
    }
  }

  // ------------------------------------------------------------------------------------------------ public control
  function start() {
    if (active) return;
    script = buildIntroScript();
    SH = buildShots();
    active = true; worldActive = true; phase = "play"; T = 0; lastT = -1; phaseClock = 0; postClock = 0; lineIdx = -1; skipHold = 0; holding = false; revealCalled = false; curShot = -1;
    fired.clear(); gunAcc = gunSfx = hitAcc = 0; events.length = 0; frame.events.length = 0;
    buildOverlay();
    window.addEventListener("keydown", onKeyDown, true); window.addEventListener("keyup", onKeyUp, true); window.addEventListener("blur", onBlur);
    world.setMap(CIN_MAP, CIN_WEATHER); world.resetMatch();
    // first sync (builds both aircraft models while the screen is still black)
    poseFor(0.1, false); poseFor(0.1, true);
    feed(0, true);
    world.setDebugCamera(() => { camOut.x = cam.pos.x; camOut.y = cam.pos.y; camOut.z = cam.pos.z; camOut.lx = cam.look.x; camOut.ly = cam.look.y; camOut.lz = cam.look.z; camOut.roll = cam.roll; camOut.fov = cam.fov; return camOut; });
  }

  function feed(scale, force) {
    const now = performance.now();
    const Tc = T + (debug.hold ? 0 : 0.115 * scale);       // (the world renders remote aircraft ~115 ms behind the newest snapshot)
    poseFor(Tc, true); fillPlane(planeB, M, Tc, true);
    poseFor(Tc, false); fillPlane(planeA, F, Tc, false);
    // missiles
    frame.missiles.length = 0;
    const addMis = (id, ms) => {
      const Tm = T + 0.05;
      if (Tm >= ms.t0 && Tm < ms.t1) {
        const i = trackIdx(ms.p, ms.t0, Tm);
        frame.missiles.push([id, 0, ms.p[i].x, ms.p[i].y, ms.p[i].z, ms.v[i].x, ms.v[i].y, ms.v[i].z, -1, 0]);
      }
    };
    addMis(1, script.m1); addMis(2, script.m2);
    frame.st = now;
    world.syncFrame(frame, null, null);
    frame.events.length = 0;
    // camera-facing states for exactly time T (what the world shows)
    poseFor(T, true); poseFor(T, false);
    for (const [ms, key] of [[script.m1, "m1"], [script.m2, "m2"]]) {
      if (T >= ms.t0 && T < ms.t1) { const i = trackIdx(ms.p, ms.t0, T); mis.p.copy(ms.p[i]); mis.v.copy(ms.v[i]); curMisKey = key; }
    }
  }
  let curMisKey = "";

  function updateCamera(dt) {
    let si = SH.findIndex((s) => T >= s.t0 && T < s.t1);
    if (si < 0) si = SH.length - 1;
    const s = SH[si];
    const u = clamp((T - s.t0) / (s.t1 - s.t0), 0, 1);
    const c = { pos: tmp3, look: tmp2, fov: 50, upv: null };
    s.fn(T, c, u);
    if (si !== curShot) { curShot = si; smLook.copy(c.look); }
    else smLook.lerp(c.look, 1 - Math.exp(-(s.k || 12) * Math.max(dt, 1 / 240)));
    cam.pos.copy(c.pos);
    const sh = s.shake || 0;
    if (sh) {
      const a = T * 23.1, b = T * 37.7;
      cam.pos.x += (Math.sin(a) + Math.sin(b * 1.3)) * sh; cam.pos.y += (Math.sin(a * 1.1 + 1) + Math.sin(b + 2)) * sh; cam.pos.z += (Math.sin(a * 0.9 + 2) + Math.sin(b * 0.8)) * sh;
    }
    const g = ground(cam.pos.x, cam.pos.z) + 1.5; if (cam.pos.y < g) cam.pos.y = g;
    cam.look.copy(smLook); cam.fov = c.fov;
    cam.roll = 0;
    if (c.upv) {
      tmp.copy(cam.look).sub(cam.pos).normalize();
      tmp2.copy(Yv).addScaledVector(tmp, -Yv.dot(tmp)).normalize();                      // natural up
      tmp3.copy(c.upv).addScaledVector(tmp, -c.upv.dot(tmp)).normalize();                // wanted up
      cam.roll = clamp(-Math.atan2(tmp.dot(new V3().crossVectors(tmp2, tmp3)), tmp2.dot(tmp3)) * 0.5, -0.95, 0.95);
    }
    return s;
  }

  function updateOverlayScene(shot) {
    // lock-on brackets (cockpit shots)
    const lock = el._lock;
    if (shot && shot.hud === "lock") {
      const tgt = shot.hudTarget === "F" ? F : M, org = shot.hudTarget === "F" ? M : F;
      const sc = world.projectToScreen(tgt.p.x, tgt.p.y, tgt.p.z);
      if (sc.visible) {
        const rng = Math.round(tgt.p.distanceTo(org.p));
        lock.style.display = "block"; lock.style.opacity = "1";
        lock.style.left = sc.x + "px"; lock.style.top = sc.y + "px";
        const sz = clamp(5200 / Math.max(80, sc.dist), 34, 110); lock.style.width = lock.style.height = sz + "px"; lock.style.margin = `${-sz / 2}px 0 0 ${-sz / 2}px`;
        el._lt.style.left = sz + 10 + "px";
        el._lt.textContent = "LOCK  " + rng + " m";
        lock.classList.toggle("blink", shot.hudTarget === "F" || T < 13.0);
      } else lock.style.display = "none";
    } else lock.style.display = "none";
    // fade in at the start, fade out at the end
    const aIn = 1 - smooth(0.0, 1.4, T), aOut = smooth(T_FILM - 2.7, T_FILM, T);
    el._black.style.opacity = String(Math.max(aIn, aOut));
  }

  function beginSkip() {
    if (phase !== "play" && phase !== "title") return;
    phase = "skipfade"; phaseClock = 0;
    if (music) music.stop(0.5);
    try { SFX.updateEngine(false); } catch (e) { /* ignore */ }
    el._skip.classList.add("hide");
  }

  function doReveal() {
    if (revealCalled) return; revealCalled = true;
    worldActive = false;
    try { SFX.updateEngine(false); } catch (e) { /* ignore */ }
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    try { if (onReveal) onReveal(); } catch (e) { console.error(e); }
  }

  function finish() {
    if (!active) return;
    active = false; worldActive = false; phase = "idle";
    window.removeEventListener("keydown", onKeyDown, true); window.removeEventListener("keyup", onKeyUp, true); window.removeEventListener("blur", onBlur); window.removeEventListener("pointerup", onPtrUp, true);
    if (music) { music.stop(0.6); music = null; }
    if (el) { el.remove(); el = null; }
    try { if (onDone) onDone(); } catch (e) { console.error(e); }
  }

  function frameStep(dtReal) {
    if (!active) return;
    const dt = Math.min(0.1, Math.max(0, dtReal));
    // skip button (hold SPACE for 2 s)
    if (phase === "play" || phase === "title") {
      skipHold = holding ? Math.min(2, skipHold + dt) : Math.max(0, skipHold - dt * 2.5);
      el._ring.style.strokeDashoffset = String(94.25 * (1 - skipHold / 2));
      if (skipHold >= 2) { beginSkip(); }
    }
    if (phase === "play") {
      const sc = timeScale(T);
      if (!debug.hold) { lastT = T; T += dt * sc; } else lastT = T;
      if (T >= T_FILM) { T = T_FILM; phase = "title"; postClock = 0; if (music) music.duck(0.12); el._skip.classList.add("hide"); try { SFX.updateEngine(false); } catch (e) { /* */ } }
      else {
        pushEvents(T);
        feed(sc, false);
        gunFire(dt * sc);
        const shot = updateCamera(dt);
        updateOverlayScene(shot);
        try { SFX.updateEngine(true, 0.92, 0.82, 0, false, true, true); } catch (e) { /* ignore */ }
        world.render(dt * sc, null, null, {}, null);
        return;
      }
    }
    if (phase === "title") {
      postClock += dt;
      el._black.style.opacity = "1";
      el._lock.style.display = "none";
      const ti = smooth(0.7, 3.2, postClock);
      el._title.style.opacity = String(ti);
      el._title.style.transform = `scale(${1 + (1 - ti) * 0.04 + postClock * 0.004})`;
      if (postClock >= 6.4) { phase = "reveal"; phaseClock = 0; doReveal(); }
      return;
    }
    if (phase === "skipfade") {
      phaseClock += dt;
      el._black.style.opacity = String(smooth(0, 0.4, phaseClock));
      if (phaseClock >= 0.5) { phase = "reveal"; phaseClock = 0; el._title.style.opacity = "0"; doReveal(); }
      return;
    }
    if (phase === "reveal") {
      phaseClock += dt;
      const total = revealTotal();
      const k = smooth(0, total, phaseClock);
      el._black.style.opacity = String(1 - k);
      el._title.style.opacity = String(Math.min(parseFloat(el._title.style.opacity || "0"), 1 - smooth(0, total * 0.5, phaseClock)));
      if (phaseClock >= total + 0.1) finish();
    }
  }
  function cancel() {             // abort at once (ban, match start...) — no callbacks
    if (!active) return;
    worldActive = false;
    try { SFX.updateEngine(false); } catch (e) { /* ignore */ }
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    const od = onDone; onDone = null; finish(); onDone = od;
  }
  const revealTotal = () => (postClock > 0 ? 2.8 : 1.3);

  function debugSeek(t) { T = t; lastT = t; curShot = -1; fired.clear(); for (let i = 0; i < 0; i++); }

  return {
    start, frame: frameStep, skip: beginSkip, cancel,
    get active() { return active; },
    get worldActive() { return worldActive; },
    get time() { return T; },
    get phase() { return phase; },
    _debug: debug, _seek: debugSeek, _state: () => ({ cam: cam.pos.toArray(), look: cam.look.toArray(), fov: cam.fov, F: F.p.toArray(), M: M.p.toArray(), Ff: F.fwd.toArray(), shot: curShot }), _shots: () => SH, _script: () => script,
  };
}
