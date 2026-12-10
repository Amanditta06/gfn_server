// ============================================================================================================
//  HEAVY AIR — intro cinematic (plays after every login / new account, before the hangar appears). ~10 seconds.
//
//  An F-14A Tomcat (default skin) runs down a MiG-29 across the desert at the same altitude. Low supersonic fly-by,
//  the MiG pops flares and throws a cobra, the Tomcat rakes it with the cannon in passing and it blows up.
//  Everything is rendered live with the game's own world / aircraft models / FX, and all sound is the game's own
//  positional (3D) audio: engines are heard only when a jet is near (with Doppler), sonic booms on the fly-bys,
//  cannon / flares / explosions are placed in space. No music, no dialogue, no subtitles.
//
//  The two flights are pre-simulated once (kinematics only, 120 Hz) and played back on a timeline with a list of camera
//  shots. The camera never gets inside an aircraft (it is pushed out of a safety sphere around each jet) or under the dunes.
//
//  Public API:   const cin = createIntroCinematic({ world, SFX, onReveal, onDone });
//                cin.start();  cin.frame(dt)  (every animation frame while cin.active)  cin.skip();  cin.cancel();
//                cin.active / cin.worldActive
//  Timeline (about 10 s real time): scene 0-6.9 s (storyboard time); the scene starts darkening at 5.9 s and "HEAVY AIR" starts fading in right then;
//  about 1.2 s later onReveal() fires (caller swaps to the hangar behind the black overlay) and the hangar fades in; everything is over by ~10 s of real time.
// ============================================================================================================
import * as THREE from "three";
import { sampleTerrainHeight } from "./catalog.js";

export const CIN_MAP = "el_alamein";
export const CIN_WEATHER = "clear";
const F14_ID = "usa_f14a_tomcat";
const MIG_ID = "ussr_mig29_913";

const D2R = Math.PI / 180;
const T0 = -3;                 // flight tracks start 3 s before the film starts (so the chase already has history)
const T_FILM = 6.9;            // end of the scene (full black here)
const FADE_START = 5.9;        // the scene starts darkening and the title starts appearing
const TITLE_HOLD = 1.15;       // seconds of full black + title after the scene ends, then the hangar is swapped in behind the overlay
const REVEAL_LEN = 1.2;        // hangar fade-in length  (whole intro is about 10 s of real time)
const GS = 1.12;               // global playback speed of the storyboard
const DT = 1 / 120;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const Yv = new THREE.Vector3(0, 1, 0);
const ground = (x, z) => sampleTerrainHeight(x, z, CIN_MAP);

// storyboard (scene seconds)
const TS = {
  cobra0: 2.7, cobra1: 4.4,        // MiG cobra
  flare0: 2.62,                    // first flare burst
  gun0: 3.45, gun1: 4.3,           // Tomcat cannon burst
  hit: 3.75,                       // first hits: the MiG starts burning
  kill: 4.55,                      // MiG explodes
};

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

// Builds both flights. Pure maths (also runnable in node for tuning).
export function buildIntroScript() {
  const N = Math.ceil((T_FILM + 2.2 - T0) / DT) + 1;
  const mig = makeTrack(N), f14 = makeTrack(N);
  const migS = { p: new THREE.Vector3(4000, 95, -1000), dir: new THREE.Vector3(0, 0, 1), speed: 250 };
  const f14S = { p: new THREE.Vector3(4000, 95, -1400), dir: new THREE.Vector3(0, 0, 1), speed: 250 };
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3();

  function trackPosAt(tr, t, out) {            // position of a recorded track at (possibly earlier) time t
    const f = (t - T0) / DT;
    if (f <= 0) { out.set(tr.p[0], tr.p[1], tr.p[2]); out.z -= (0 - f) * DT * 250; return out; }
    const i = Math.min(N - 2, Math.floor(f)), k = f - i;
    out.set(lerp(tr.p[i * 3], tr.p[i * 3 + 3], k), lerp(tr.p[i * 3 + 1], tr.p[i * 3 + 4], k), lerp(tr.p[i * 3 + 2], tr.p[i * 3 + 5], k));
    return out;
  }

  function advance(st, cmd, dt) {
    if (cmd.speed !== undefined) {
      const dv = cmd.speed - st.speed;
      st.speed += clamp(dv, -(cmd.dec || 60) * dt, (cmd.acc || 40) * dt);
    }
    if (cmd.turnL) st.dir.applyAxisAngle(Yv, cmd.turnL * dt);
    let pr = cmd.pitch || 0;
    if (cmd.alt !== undefined) {            // altitude hold
      const gd = clamp((cmd.alt - st.p.y) * 0.004, -0.2, 0.2);
      pr += (gd - Math.asin(clamp(st.dir.y, -1, 1))) * 2.2;
    }
    if (pr) {
      const ax = new THREE.Vector3().crossVectors(st.dir, Yv);
      if (ax.lengthSq() > 1e-6) st.dir.applyAxisAngle(ax.normalize(), pr * dt);
    }
    st.dir.normalize();
    st.p.addScaledVector(st.dir, st.speed * dt);
  }
  const record = (tr, st, i) => { tr.p[i * 3] = st.p.x; tr.p[i * 3 + 1] = st.p.y; tr.p[i * 3 + 2] = st.p.z; tr.spd[i] = st.speed; };

  function migCmd(t) {
    if (t < TS.cobra0) return { speed: 250, turnL: 3.5 * D2R * Math.sin(1.3 * t + 0.4), alt: 95 + 9 * Math.sin(1.1 * t) };
    if (t < TS.cobra1) {
      const k = t - TS.cobra0;
      return { speed: 62, dec: 135, pitch: k < 1.1 ? 12 * D2R * (1 - k / 1.1) : 0 };
    }
    return { speed: 80, acc: 20, pitch: -7 * D2R };
  }
  function f14Cmd(t) {
    if (t < TS.kill) return { speed: 262 };
    const k = t - TS.kill;
    return { speed: 290, acc: 60, pitch: (k < 1.4 ? 17 : 6) * D2R, turnL: (k > 0.5 ? -15 : 0) * D2R };
  }

  for (let i = 0; i < N; i++) {
    const t = T0 + i * DT;
    advance(migS, migCmd(t), DT);
    record(mig, migS, i);
    if (t < TS.cobra0) {
      // ghost flight: the Tomcat flies the MiG's path with a lag that closes (1.5 s -> 0.75 s) and an offset that opens up
      const lag = lerp(1.5, 0.75, smooth(0, TS.cobra0, t));
      trackPosAt(mig, t - lag, tmpA);
      const hd = trackPosAt(mig, t - lag + 0.05, tmpB).sub(tmpA); hd.y = 0;
      if (hd.lengthSq() < 1e-9) hd.set(0, 0, 1);
      hd.normalize();
      const right = tmpC.crossVectors(hd, Yv).normalize();
      const off = smooth(0.4, 2.6, t);
      tmpA.addScaledVector(right, 7 + 52 * off); tmpA.y += 3 + 14 * off;
      if (i > 0) {
        tmpB.copy(tmpA).sub(f14S.p);
        const sp = tmpB.length() / DT;
        if (sp > 1) { f14S.dir.copy(tmpB).normalize(); f14S.speed = sp; }
      }
      f14S.p.copy(tmpA);
    } else {
      advance(f14S, f14Cmd(t), DT);
    }
    record(f14, f14S, i);
  }

  // attitude from the path: nose along velocity, lift vector from the acceleration (bank follows the turn)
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
      acc.addScaledVector(f, -acc.dot(f));
      u.set(0, 9.81, 0).addScaledVector(acc, 0.55);
      u.addScaledVector(f, -u.dot(f));
      if (u.lengthSq() < 1e-4) u.copy(Yv).addScaledVector(f, -Yv.dot(f));
      u.normalize();
      x.crossVectors(u, f).normalize(); y.crossVectors(f, x);
      m.makeBasis(x, y, f); q.setFromRotationMatrix(m);
      if (i === 0) prev.copy(q); else { prev.slerp(q, 1 - Math.exp(-DT / 0.085)); q.copy(prev); }
      tr.q[i * 4] = q.x; tr.q[i * 4 + 1] = q.y; tr.q[i * 4 + 2] = q.z; tr.q[i * 4 + 3] = q.w;
    }
  }
  attitude(mig); attitude(f14);
  return { N, mig, f14 };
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
export const CIN_TIMES = { T0, T_FILM, DT, TS };

// ================================================================================================ the film
const V3 = THREE.Vector3, QT = THREE.Quaternion;
const mkSt = () => ({ p: new V3(), v: new V3(), q: new QT(), spd: 0, fwd: new V3(), up: new V3(), left: new V3() });
function axes(s) { s.fwd.set(0, 0, 1).applyQuaternion(s.q); s.up.set(0, 1, 0).applyQuaternion(s.q); s.left.set(1, 0, 0).applyQuaternion(s.q); }
// world point relative to an aircraft's body frame: f = ahead, u = above, r = to the RIGHT
const rel = (s, f, u, r, out = new V3()) => out.copy(s.p).addScaledVector(s.fwd, f).addScaledVector(s.up, u).addScaledVector(s.left, -r);

// slow motion on the explosion
function timeScale(T) {
  return GS * (1 - 0.62 * smooth(TS.kill - 0.04, TS.kill + 0.08, T) * (1 - smooth(TS.kill + 0.45, TS.kill + 0.95, T)));
}

const SAFE_RADIUS = 17;        // camera never gets closer than this to an aircraft's centre (no clipping into the models)

export function createIntroCinematic({ world, SFX, onReveal, onDone } = {}) {
  let script = null;
  let active = false, worldActive = false;
  let phase = "idle";          // play | title | skipfade | reveal | idle
  let T = 0, lastT = 0, phaseClock = 0, postClock = 0;
  let skipHold = 0, holding = false;
  let el = null;
  let revealCalled = false;
  const debug = { hold: false };

  const M = mkSt(), F = mkSt();
  const cam = { pos: new V3(), look: new V3(), fov: 50, roll: 0 };
  const camPrev = new V3(), camVel = new V3();
  const camOut = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, roll: 0, fov: 50 };
  const smLook = new V3();
  let curShot = -1;
  const tmp = new V3(), tmp2 = new V3(), tmp3 = new V3(), tmp4 = new V3();
  const fired = new Set();
  let gunAcc = 0, gunSfx = 0, hitAcc = 0;
  const boomState = { m: { passed: false, at: 0 }, f: { passed: false, at: 0 }, last: 0 };
  let whistle = { at: 0, dist: 0 };

  // ------------------------------------------------------------------------------------------------ shots
  let SH = null;
  function buildShots() {
    const sM = mkSt(), sF = mkSt();
    const at = (tr, t, st) => { sampleTrack(tr, t, st); axes(st); return st; };
    const anc = {};
    at(script.mig, 0.5, sM);
    anc.ground = sM.p.clone().addScaledVector(sM.left, -125); anc.ground.y = ground(anc.ground.x, anc.ground.z) + 1.8;
    at(script.mig, TS.cobra0, sM); anc.cobra = sM.p.clone().addScaledVector(sM.left, -125); anc.cobra.y -= 8;
    at(script.mig, TS.kill, sM); anc.kill = sM.p.clone(); anc.killView = sM.p.clone().addScaledVector(sM.left, -175); anc.killView.y += 14;
    at(script.f14, 6.0, sF); anc.out = sF.p.clone().addScaledVector(sF.fwd, -45).addScaledVector(sF.left, -32); anc.out.y -= 6;
    const shot = (t0, t1, fn, o = {}) => ({ t0, t1, fn, ...o });
    return [
      // 0  ground whoosh: both jets scream overhead (sonic booms follow each pass)
      shot(0, 1.9, (T, c) => {
        c.pos.copy(anc.ground);
        c.look.copy(M.p).lerp(F.p, smooth(1.05, 1.5, T));
        c.look.y -= c.pos.distanceTo(c.look) * 0.12;
        c.fov = lerp(52, 36, smooth(0, 1.6, T));
      }, { k: 30, shake: 0.06 }),
      // 1  long-lens chase over the Tomcat's tail, target locked
      shot(1.9, 2.7, (T, c, u) => {
        rel(F, -36, 7, 9, c.pos); c.look.copy(M.p); c.fov = lerp(22, 15, u);
      }, { k: 22, shake: 0.1, hud: "lock" }),
      // 2  the cobra, side-on: flares fly, the Tomcat streaks across the foreground
      shot(2.7, 3.45, (T, c) => {
        c.pos.copy(anc.cobra); c.look.copy(M.p); c.fov = 38;
      }, { k: 16, shake: 0.04 }),
      // 3  gun run: camera off the Tomcat's shoulder, tracers into the MiG
      shot(3.45, 4.15, (T, c, u) => {
        rel(F, -20, 6, 22, c.pos); c.look.copy(F.p).lerp(M.p, 0.72); c.fov = lerp(44, 34, u); c.roll = 0.07;
      }, { k: 20, shake: 0.16 }),
      // 4  the MiG, burning and standing on its tail
      shot(4.15, TS.kill, (T, c, u) => {
        rel(M, -34 + 6 * u, 14, 34, c.pos); c.look.copy(M.p); c.fov = 36;
      }, { k: 22, shake: 0.12 }),
      // 5  slow motion: the explosion, the Tomcat punches out of the fireball
      shot(TS.kill, 6.05, (T, c, u) => {
        c.pos.copy(anc.killView); c.look.copy(anc.kill).lerp(F.p, smooth(0.30, 0.85, u)); c.fov = 46;
      }, { k: 7, shake: 0.03 }),
      // 6  the Tomcat climbs away, shrinking into the sky
      shot(6.05, 9, (T, c, u) => {
        c.pos.copy(anc.out); c.look.copy(F.p); c.fov = lerp(40, 14, smooth(0, 1, u));
      }, { k: 24, shake: 0 }),
    ];
  }

  // ------------------------------------------------------------------------------------------------ DOM overlays
  function buildOverlay() {
    if (!document.getElementById("haCinStyle")) {
      const st = document.createElement("style"); st.id = "haCinStyle";
      st.textContent = `
      #haCin{position:fixed;inset:0;z-index:99990;pointer-events:none;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
      #haCin .bar{position:absolute;left:0;right:0;background:#000;height:0;transition:height .6s cubic-bezier(.2,.7,.2,1)}
      #haCin .bar.t{top:0}#haCin .bar.b{bottom:0}
      #haCin.on .bar{height:11.5vh}
      #haCin .vig{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
      #haCin .black{position:absolute;inset:0;background:#000;opacity:1}
      #haCin .skip{position:absolute;right:20px;bottom:calc(5.75vh - 17px);display:flex;align-items:center;gap:10px;color:#e8e4d8;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.85;pointer-events:auto;cursor:pointer;user-select:none;transition:opacity .4s}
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
      #haCin .lock.blink{animation:haCinBlink .22s steps(2,end) infinite}
      @keyframes haCinBlink{50%{opacity:.25}}`;
      document.head.appendChild(st);
    }
    el = document.createElement("div"); el.id = "haCin";
    el.innerHTML = `<div class="vig"></div><div class="bar t"></div><div class="bar b"></div>
      <div class="lock"><div class="lt"></div></div>
      <div class="black"></div>
      <div class="title"><h1>HEAVY AIR</h1><div class="rule"></div></div>
      <div class="skip"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.28)" stroke-width="3"/><circle class="ring" cx="18" cy="18" r="15" fill="none" stroke="#ffd37a" stroke-width="3" stroke-linecap="round" stroke-dasharray="94.25" stroke-dashoffset="94.25" transform="rotate(-90 18 18)"/></svg><span>Hold <span class="key">SPACE</span> to skip</span></div>`;
    document.body.appendChild(el);
    el._black = el.querySelector(".black");
    el._ring = el.querySelector(".ring"); el._skip = el.querySelector(".skip"); el._title = el.querySelector(".title"); el._lock = el.querySelector(".lock"); el._lt = el.querySelector(".lt");
    requestAnimationFrame(() => el && el.classList.add("on"));
    el._skip.addEventListener("pointerdown", (e) => { holding = true; e.preventDefault(); });
    window.addEventListener("pointerup", onPtrUp, true);
  }
  const onPtrUp = () => { holding = false; };
  function onKeyDown(e) { if (!active) return; if (e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); holding = true; } }
  function onKeyUp(e) { if (!active) return; if (e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); holding = false; } }
  function onBlur() { holding = false; }

  // ------------------------------------------------------------------------------------------------ frame building
  const planeA = { id: "cin_f14", ac: F14_ID, team: 0, sk: "default", alive: 1, wd: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, thr: 0.95, onG: 0, pt: [100, 100, 100, 100], gd: 0, fs: 0, ba: 0, fm: 0, hp: 100, mhp: 100, netIdx: 0, nm: "FALCON 1", k: 0, d: 0 };
  const planeB = { id: "cin_mig", ac: MIG_ID, team: 1, sk: "default", alive: 1, wd: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, thr: 0.95, onG: 0, pt: [100, 100, 100, 100], gd: 0, fs: 0, ba: 0, fm: 0, hp: 100, mhp: 100, netIdx: 1, nm: "BANDIT", k: 0, d: 0 };
  const frame = { st: 0, planes: [planeA, planeB], missiles: [], events: [], bases: undefined };
  const _ax = new V3(1, 0, 0), _az = new V3(0, 0, 1);

  function poseFor(Tc, mig) {                  // pose of a plane at scene time Tc (incl. the MiG's cobra pitch-up and death roll)
    const st = mig ? M : F;
    sampleTrack(mig ? script.mig : script.f14, Tc, st);
    if (mig) {
      const al = (smooth(TS.cobra0, TS.cobra0 + 0.5, Tc) * (1 - smooth(3.95, 4.45, Tc))) * 102 * D2R;
      if (al > 0.001) st.q.multiply(_q0.setFromAxisAngle(_ax, -al));
      if (Tc > TS.hit) st.q.multiply(_q0.setFromAxisAngle(_az, -(Tc - TS.hit) * 2.6));
    }
    axes(st);
    return st;
  }
  function fillPlane(p, st, Tc, mig) {
    p.x = st.p.x; p.y = st.p.y; p.z = st.p.z; p.qx = st.q.x; p.qy = st.q.y; p.qz = st.q.z; p.qw = st.q.w;
    // reported speed stays below the transonic vapour-cone band so the jets stay clearly visible
    const sp = st.v.length(), kc = sp > 256 ? 256 / sp : 1; p.vx = st.v.x * kc; p.vy = st.v.y * kc; p.vz = st.v.z * kc;
    if (mig) {
      const hit = Tc > TS.hit;
      p.thr = hit ? 0.35 : 0.98;
      p.fm = hit ? 1 | 8 : 0; p.hp = hit ? 22 : 100; p.pt = hit ? [30, 100, 90, 20] : [100, 100, 100, 100];
      p.alive = Tc < TS.kill ? 1 : 0;
    } else p.thr = 0.98;
  }

  const playAt = (kind, p, vol = 1, delay = 0) => { try { SFX.playAt(kind, p.x, p.y, p.z, vol, delay); } catch (e) { /* ignore */ } };
  function flareBurst(st) {
    tmp.set(0, -0.7, -2.4).applyQuaternion(st.q).add(st.p);
    world.spawnFlareBurst(tmp.x, tmp.y, tmp.z, st.v.x * 0.45 - st.up.x * 16, st.v.y * 0.45 - st.up.y * 16 - 10, st.v.z * 0.45 - st.up.z * 16);
    playAt("flare", tmp, 1);
  }
  function pushEvents(Tn) {
    const once = (key, t, fn) => { if (!fired.has(key) && lastT < t && Tn >= t) { fired.add(key); fn(); } };
    for (let i = 0; i < 3; i++) once("fl" + i, TS.flare0 + i * 0.2, () => flareBurst(M));
    once("kill", TS.kill, () => {
      const p = M.p;
      world.spawnBombExplosion(p.x, p.y, p.z, false); world.spawnExplosion(p.x, p.y, p.z); world.spawnExplosion(p.x + 7, p.y + 3, p.z - 5);
      playAt("explode", p, 1); playAt("explode", p, 0.9, 0.14);
    });
  }
  function gunFire(dt) {
    if (T < TS.gun0 || T > TS.gun1) return;
    gunAcc += dt; gunSfx += dt; hitAcc += dt;
    while (gunAcc >= 1 / 55) {
      gunAcc -= 1 / 55;
      const rng = M.p.distanceTo(F.p), tof = rng / 1050;
      tmp.copy(M.p).addScaledVector(M.v, tof).sub(F.p).normalize();
      tmp.x += (Math.random() - 0.5) * 0.004; tmp.y += (Math.random() - 0.5) * 0.004; tmp.z += (Math.random() - 0.5) * 0.004;
      tmp2.copy(F.p).addScaledVector(F.fwd, 8.5).addScaledVector(F.left, 0.9).addScaledVector(F.up, -0.15);
      world.spawnTracer(0, true, tmp2.x, tmp2.y, tmp2.z, F.v.x + tmp.x * 1050, F.v.y + tmp.y * 1050, F.v.z + tmp.z * 1050);
    }
    if (gunSfx >= 0.075) { gunSfx = 0; tmp3.copy(F.p).addScaledVector(F.fwd, 8); playAt("cannon", tmp3, 1); }
    if (T > TS.hit - 0.1 && hitAcc >= 0.06) {
      hitAcc = 0;
      frame.events.push([1, M.p.x + (Math.random() - 0.5) * 8, M.p.y + (Math.random() - 0.5) * 2, M.p.z + (Math.random() - 0.5) * 8]);
    }
  }

  // ------------------------------------------------------------------------------------------------ positional sound
  // Engines are NOT a looping bed: each jet is heard through the game's "nearby engine" voice only when it is close to the camera
  // (distance attenuation, Doppler from the relative velocity, brighter when coming at you). Sonic booms fire when a jet blasts
  // past the camera; the falling squeal follows each boom.
  function updateAudio(dt) {
    try {
      const f = tmp.copy(cam.look).sub(cam.pos).normalize();
      SFX.setListener(cam.pos.x, cam.pos.y, cam.pos.z, f.x, f.y, f.z, 0, 1, 0);
      const C = 285;
      let bestL = 0, bestD = 1, bestB = 0.5, bestW = 0, bestWD = 1;
      const nowT = T;
      for (const [st, key, alive] of [[M, "m", T < TS.kill], [F, "f", true]]) {
        if (!alive) continue;
        const dx = st.p.x - cam.pos.x, dy = st.p.y - cam.pos.y, dz = st.p.z - cam.pos.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const rvx = st.v.x - camVel.x, rvy = st.v.y - camVel.y, rvz = st.v.z - camVel.z;
        const vToward = -((rvx * dx + rvy * dy + rvz * dz) / dist);
        const doppler = clamp(C / Math.max(C * 0.12, C - vToward), 0.55, 1.5);
        const spd = st.v.length() || 1;
        const along = (dx * st.v.x + dy * st.v.y + dz * st.v.z) / spd;       // <0 : camera is ahead of the jet
        const maxHear = 1500;
        if (dist < maxHear) {
          let lvl = Math.pow(1 - dist / maxHear, 1.4) * 1.25;
          const rear = clamp(-vToward / (0.5 * C), 0, 1), front = clamp(vToward / (0.8 * C), 0, 1);
          if (lvl > bestL) { bestL = lvl; bestD = doppler; bestB = clamp(0.5 + 0.5 * rear - 0.35 * front, 0, 1); }
        }
        // fly-by boom: the jet crosses abeam of a (nearly) static camera
        const bs = boomState[key];
        if (nowT < 2.0 && dist < 900) {
          if (!bs.passed && bs.prevAlong !== undefined && bs.prevAlong < 0 && along >= 0) {
            bs.passed = true; bs.at = nowT;
            const vol = clamp(1.1 - dist / 1100, 0.45, 1);
            setTimeout(() => { try { SFX.play("sonic_boom", vol); } catch (e) { /* ignore */ } }, 120);
            whistle = { at: performance.now() + 260, dist };
          }
        }
        bs.prevAlong = along;
      }
      if (whistle.at) {
        const el_ = (performance.now() - whistle.at) / 1000;
        if (el_ > 1.5) whistle.at = 0;
        else if (el_ >= 0) { bestW = Math.exp(-el_ / 0.65) * clamp(1.1 - whistle.dist / 1500, 0.3, 1) * Math.min(1, el_ / 0.05 + 0.2); bestWD = 1 - 0.3 * clamp(el_ / 1.4, 0, 1); }
      }
      SFX.updateNearbyEngines(0, 1, bestL, bestD, bestW, bestWD, bestB);
    } catch (e) { /* audio must never break the film */ }
  }
  function silence() { try { SFX.updateNearbyEngines(0, 1, 0, 1); SFX.updateEngine(false); } catch (e) { /* ignore */ } }

  // ------------------------------------------------------------------------------------------------ public control
  function start() {
    if (active) return;
    script = buildIntroScript();
    SH = buildShots();
    active = true; worldActive = true; phase = "play"; T = 0; lastT = -1; phaseClock = 0; postClock = 0; skipHold = 0; holding = false; revealCalled = false; curShot = -1;
    fired.clear(); gunAcc = gunSfx = hitAcc = 0; frame.events.length = 0;
    boomState.m = { passed: false }; boomState.f = { passed: false }; whistle = { at: 0, dist: 0 };
    buildOverlay();
    window.addEventListener("keydown", onKeyDown, true); window.addEventListener("keyup", onKeyUp, true); window.addEventListener("blur", onBlur);
    world.setMap(CIN_MAP, CIN_WEATHER); world.resetMatch();
    poseFor(0.1, false); poseFor(0.1, true);
    feed(0);                      // builds both aircraft models while the screen is still black
    world.setDebugCamera(() => { camOut.x = cam.pos.x; camOut.y = cam.pos.y; camOut.z = cam.pos.z; camOut.lx = cam.look.x; camOut.ly = cam.look.y; camOut.lz = cam.look.z; camOut.roll = cam.roll; camOut.fov = cam.fov; return camOut; });
  }

  function feed(scale) {
    const now = performance.now();
    const Tc = T + (debug.hold ? 0 : 0.115 * scale);       // (the world renders remote aircraft ~115 ms behind the newest snapshot)
    poseFor(Tc, true); fillPlane(planeB, M, Tc, true);
    poseFor(Tc, false); fillPlane(planeA, F, Tc, false);
    frame.st = now;
    world.syncFrame(frame, null, null);
    frame.events.length = 0;
    poseFor(T, true); poseFor(T, false);                   // exact poses for what the camera frames
  }

  function updateCamera(dt) {
    let si = SH.findIndex((s) => T >= s.t0 && T < s.t1);
    if (si < 0) si = SH.length - 1;
    const s = SH[si];
    const u = clamp((T - s.t0) / (s.t1 - s.t0), 0, 1);
    const c = { pos: tmp3, look: tmp2, fov: 50, roll: 0 };
    s.fn(T, c, u);
    if (si !== curShot) { curShot = si; smLook.copy(c.look); }
    else smLook.lerp(c.look, 1 - Math.exp(-(s.k || 12) * Math.max(dt, 1 / 240)));
    cam.pos.copy(c.pos);
    const sh = s.shake || 0;
    if (sh) {
      const a = T * 23.1, b = T * 37.7;
      cam.pos.x += (Math.sin(a) + Math.sin(b * 1.3)) * sh; cam.pos.y += (Math.sin(a * 1.1 + 1) + Math.sin(b + 2)) * sh; cam.pos.z += (Math.sin(a * 0.9 + 2) + Math.sin(b * 0.8)) * sh;
    }
    // --- no clipping: stay out of both aircraft (safety spheres) and above the dunes
    for (const st of (T < TS.kill + 0.02 ? [M, F] : [F])) {
      tmp4.copy(cam.pos).sub(st.p);
      const d = tmp4.length();
      if (d < SAFE_RADIUS) { if (d < 1e-3) tmp4.set(0, 1, 0); else tmp4.divideScalar(d); cam.pos.copy(st.p).addScaledVector(tmp4, SAFE_RADIUS); }
    }
    const g = ground(cam.pos.x, cam.pos.z) + 1.6; if (cam.pos.y < g) cam.pos.y = g;
    cam.look.copy(smLook); cam.fov = c.fov; cam.roll = c.roll || 0;
    if (dt > 0) { camVel.copy(cam.pos).sub(camPrev).divideScalar(Math.max(dt, 1e-3)); camVel.clampLength(0, 400); }
    camPrev.copy(cam.pos);
    return s;
  }

  function updateOverlayScene(shot) {
    const lock = el._lock;
    if (shot && shot.hud === "lock") {
      const sc = world.projectToScreen(M.p.x, M.p.y, M.p.z);
      if (sc.visible) {
        const rng = Math.round(M.p.distanceTo(F.p));
        lock.style.display = "block"; lock.style.opacity = "1";
        lock.style.left = sc.x + "px"; lock.style.top = sc.y + "px";
        const sz = clamp(5200 / Math.max(80, sc.dist), 34, 110); lock.style.width = lock.style.height = sz + "px"; lock.style.margin = `${-sz / 2}px 0 0 ${-sz / 2}px`;
        el._lt.style.left = sz + 10 + "px";
        el._lt.textContent = "LOCK  " + rng + " m";
        lock.classList.add("blink");
      } else lock.style.display = "none";
    } else lock.style.display = "none";
    // fade in at the start; darken + title in at the end
    const aIn = 1 - smooth(0.0, 0.55, T), aOut = smooth(FADE_START, T_FILM, T);
    el._black.style.opacity = String(Math.max(aIn, aOut));
    const ti = smooth(FADE_START + 0.05, T_FILM + 0.2, T);       // the title starts the moment the screen starts to darken
    el._title.style.opacity = String(ti);
    el._title.style.transform = `scale(${1 + (1 - ti) * 0.05})`;
  }

  function beginSkip() {
    if (phase !== "play" && phase !== "title") return;
    phase = "skipfade"; phaseClock = 0;
    silence();
    el._skip.classList.add("hide");
  }

  function doReveal() {
    if (revealCalled) return; revealCalled = true;
    worldActive = false;
    silence();
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    try { if (onReveal) onReveal(); } catch (e) { console.error(e); }
  }

  function finish() {
    if (!active) return;
    active = false; worldActive = false; phase = "idle";
    window.removeEventListener("keydown", onKeyDown, true); window.removeEventListener("keyup", onKeyUp, true); window.removeEventListener("blur", onBlur); window.removeEventListener("pointerup", onPtrUp, true);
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
      if (skipHold >= 2) beginSkip();
    }
    if (phase === "play") {
      const sc = timeScale(T);
      if (!debug.hold) { lastT = T; T += dt * sc; } else lastT = T;
      if (T >= T_FILM) { T = T_FILM; phase = "title"; postClock = 0; silence(); el._skip.classList.add("hide"); }
      else {
        pushEvents(T);
        feed(sc);
        gunFire(dt * sc);
        const shot = updateCamera(dt);
        updateOverlayScene(shot);
        updateAudio(dt);
        world.render(dt * sc, null, null, {}, null);
        return;
      }
    }
    if (phase === "title") {
      postClock += dt;
      el._black.style.opacity = "1"; el._title.style.opacity = "1"; el._title.style.transform = "scale(1)";
      el._lock.style.display = "none";
      if (postClock >= TITLE_HOLD) { phase = "reveal"; phaseClock = 0; doReveal(); }
      return;
    }
    if (phase === "skipfade") {
      phaseClock += dt;
      el._black.style.opacity = String(smooth(0, 0.35, phaseClock));
      el._title.style.opacity = String(1 - smooth(0, 0.3, phaseClock) > 0 ? parseFloat(el._title.style.opacity || "0") * (1 - smooth(0, 0.3, phaseClock)) : 0);
      if (phaseClock >= 0.45) { phase = "reveal"; phaseClock = 0; postClock = 0; el._title.style.opacity = "0"; doReveal(); }
      return;
    }
    if (phase === "reveal") {
      phaseClock += dt;
      const total = postClock > 0 || T >= T_FILM ? REVEAL_LEN : 1.0;
      const k = smooth(0, total, phaseClock);
      el._black.style.opacity = String(1 - k);
      el._title.style.opacity = String(Math.min(parseFloat(el._title.style.opacity || "0"), 1 - smooth(0, total * 0.55, phaseClock)));
      if (phaseClock >= total + 0.05) finish();
    }
  }

  function cancel() {             // abort at once (ban, match start...) — no callbacks
    if (!active) return;
    worldActive = false;
    silence();
    try { world.setDebugCamera(null); world.resetMatch(); } catch (e) { /* ignore */ }
    const od = onDone; onDone = null; finish(); onDone = od;
  }

  function debugSeek(t) { T = t; lastT = t; curShot = -1; fired.clear(); camPrev.copy(cam.pos); }

  return {
    start, frame: frameStep, skip: beginSkip, cancel,
    get active() { return active; },
    get worldActive() { return worldActive; },
    get time() { return T; },
    get phase() { return phase; },
    _debug: debug, _seek: debugSeek, _state: () => ({ cam: cam.pos.toArray(), look: cam.look.toArray(), fov: cam.fov, F: F.p.toArray(), M: M.p.toArray(), shot: curShot }),
    _shots: () => SH, _script: () => script,
  };
}
