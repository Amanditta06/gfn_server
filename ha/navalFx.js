// =========================================================================
// ha/navalFx.js — HEAVY AIR naval effects: the SAME particle stack the aircraft use (particleFx.js soft shader billboards + exhaust plume,
// groundFx.js water spray / foam decals), driven by naval events: gun blast, tracers, shell splashes, explosions, torpedo bubble trails,
// missile plumes + smoke trails and the persistent foam wake of every ship (bow wave, hull foam, propeller churn, Kelvin V).
// Client only. Never touches the aircraft pools (it creates its own pools in the same scene).
// =========================================================================
import * as THREE from "three";
import { createParticleRenderer, buildExhaustPlume, setExhaustPlume } from "./particleFx.js";
import { createGroundFx } from "./groundFx.js";

const rnd = Math.random;
const rr = (a) => (rnd() - 0.5) * a;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _c = new THREE.Color();

export function createNavalFx(scene, opts = {}) {
  const Q = clamp(opts.scale ?? 1, 0.35, 1.6);
  const MAXP = Math.round((opts.max || 1200) * Q);
  const gfx = createGroundFx(scene, { sprayMax: Math.round(1000 * Q), decalMax: Math.round(1300 * Q), quality: 1 });
  const R = createParticleRenderer(scene, MAXP);
  const pool = [];
  for (let i = 0; i < MAXP; i++) pool.push({ active: false, kind: 0, seed: 0, spin: 0, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, vx: 0, vy: 0, vz: 0, size: 1, grow: 1.5, grav: 0, drag: 0, age: 0, life: 1, a0: 1, alpha: 0, scale: 1 });
  let cursor = 0, activeN = 0, waterY = opts.waterY || 0;
  const camLike = { position: { x: 0, y: 0, z: 0 } };

  /** core billboard spawn — kind 1 = glowing (additive fire/sparks), 0 = smoke / mist (sorted normal blending) */
  function spawn(kind, x, y, z, vx, vy, vz, size, hex, life, grow, grav, alpha, drag = 0) {
    const p = pool[cursor]; cursor = (cursor + 1) % MAXP;
    _c.setHex(hex); p.r = _c.r; p.g = _c.g; p.b = _c.b;
    p.kind = kind; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size; p.scale = size; p.grow = grow; p.grav = grav; p.drag = drag; p.a0 = alpha; p.alpha = alpha;
    p.seed = rnd(); p.spin = (rnd() - 0.5) * 2.4; p.age = 0; p.life = life; p.active = true;
  }
  const smoke = (x, y, z, vx, vy, vz, size, hex, life, grow = 2.2, grav = 0, alpha = 0.7, drag = 0.3) => spawn(0, x, y, z, vx, vy, vz, size, hex, life, grow, grav, alpha, drag);
  const fire = (x, y, z, vx, vy, vz, size, hex, life, grow = 1.4, grav = 0, alpha = 0.95, drag = 0.5) => spawn(1, x, y, z, vx, vy, vz, size, hex, life, grow, grav, alpha, drag);
  const WATER = [0.92, 0.96, 1.0];
  const droplet = (x, y, z, vx, vy, vz, size, grow, alpha, life, grav) => gfx.spray.spawn(x, y, z, vx, vy, vz, size, grow, alpha, life, grav, WATER[0], WATER[1], WATER[2], rnd() * 6.28);
  const foam = (x, z, size, grow, alpha, life) => gfx.decals.spawn(x, waterY + 0.12, z, 0, 0, 0, size, grow, alpha, life, 0, 1, 1, 1, rnd() * 6.28);

  // ---- compatibility layers for the old call-sites: emit(x,y,z,vx,vy,vz,life,s0,s1,a0,hex,grav,drag) --------------------------------------------
  const layer = (kind) => ({
    emit(x, y, z, vx, vy, vz, life, s0, s1, a0, hex, grav = 0, drag = 0.4) { spawn(kind, x, y, z, vx, vy, vz, s0 / (kind ? 1.35 : 1.55), hex, life, Math.max(0, s1 / s0 - 1), grav, a0, drag); },
    update() {}, dispose() {},
    get free() { return { length: MAXP - activeN }; }
  });

  function update(dt, camPos) {
    let n = 0;
    for (let i = 0; i < MAXP; i++) {
      const p = pool[i]; if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) { p.active = false; continue; }
      n++;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vz *= d; p.vy *= d; }
      if (p.grav) p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const f = p.age / p.life;
      p.scale = p.size * (1 + f * p.grow);
      p.alpha = Math.max(0, p.a0 * (1 - f) * (p.kind ? (1 - f * 0.3) : 1));
    }
    activeN = n;
    gfx.spray.update(dt, true); gfx.decals.update(dt, false);
    if (camPos) { camLike.position.x = camPos.x; camLike.position.y = camPos.y; camLike.position.z = camPos.z; }
    R.flush(pool, camLike);
  }
  function setWaterY(y) { waterY = y; }
  function clear() { for (const p of pool) p.active = false; gfx.spray.alive.fill(0); gfx.decals.alive.fill(0); gfx.spray.update(0, false); gfx.decals.update(0, false); R.clear(); activeN = 0; }
  function dispose() {
    clear();
    try { scene.remove(gfx.spray.mesh); scene.remove(gfx.decals.mesh); gfx.spray.mesh.geometry.dispose(); gfx.decals.mesh.geometry.dispose(); } catch (e) { /* ignore */ }
  }

  // =========================================================================================================================================
  // ship wake — persistent foam on the sea (decals stay where the hull passed), bow wave, propeller churn, Kelvin V
  // =========================================================================================================================================
  /** s: { x, z, hdg, u, L, B, sp (0..1 of top speed), camD } — call every frame for every floating ship; st is a per-ship scratch object */
  function shipWake(st, dt, s) {
    if (s.camD > 4300 || s.sp < 0.035) return;
    const lod = s.camD > 2300 ? 0.55 : 1;
    const sp = s.sp, L = s.L, B = s.B;
    const sh = Math.sin(s.hdg), ch = Math.cos(s.hdg), px = ch, pz = -sh;
    st.d = (st.d || 0) + Math.abs(s.u) * dt;
    const step = Math.max(3.2, B * 0.6) / lod;
    let guard = 0;
    while (st.d >= step && guard++ < 4) {
      st.d -= step;
      const stx = s.x - sh * L * 0.46, stz = s.z - ch * L * 0.46;                             // stern
      // propeller churn right behind the transom: wide, bright, short-lived turbulent foam
      foam(stx + rr(B * 0.25) * px, stz + rr(B * 0.25) * pz, B * (0.85 + 0.9 * sp), 1.5, clamp(0.38 + 0.5 * sp, 0, 0.9), 7 + 8 * sp);
      // foam streaks along both sides of the hull
      for (const sd of [-1, 1]) {
        const zz = L * (0.12 - 0.34 * rnd()), hw = B * (0.5 + 0.06 * sp);
        foam(s.x + sh * zz + px * sd * hw, s.z + ch * zz + pz * sd * hw, B * (0.45 + 0.35 * sp), 1.2, 0.20 + 0.28 * sp, 5 + 6 * sp);
      }
      // Kelvin V (19.5 deg half angle): soft patches strewn along the two arms
      if (sp > 0.18) {
        for (const sd of [-1, 1]) {
          const d = L * (0.55 + (0.6 + 2.6 * sp) * rnd()), lat = B * 0.45 + d * 0.34;
          foam(s.x - sh * (L * 0.46 + d) + px * sd * lat, s.z - ch * (L * 0.46 + d) + pz * sd * lat, B * (0.55 + 0.5 * rnd()), 1.7, 0.16 + 0.22 * sp, 4.5 + 4 * sp);
        }
      }
      // bow wave: foam at the stem + curling spray thrown outward
      const bx = s.x + sh * L * 0.47, bz = s.z + ch * L * 0.47;
      foam(bx, bz, B * (0.7 + 0.8 * sp), 1.3, 0.28 + 0.4 * sp, 4 + 3 * sp);
      const nSpray = Math.round((1 + 5 * sp * sp) * lod);
      for (let i = 0; i < nSpray; i++) {
        const sd = rnd() < 0.5 ? -1 : 1, out = (1.6 + 4.2 * sp) * (0.6 + rnd() * 0.8), up = (1.4 + 5.5 * sp) * (0.5 + rnd() * 0.7);
        droplet(bx + px * sd * B * 0.12, waterY + 0.35, bz + pz * sd * B * 0.12,
          px * sd * out + sh * Math.abs(s.u) * 0.22, up, pz * sd * out + ch * Math.abs(s.u) * 0.22,
          B * (0.12 + 0.14 * rnd()) * (0.6 + sp), 1.9, 0.78, 0.6 + 0.7 * rnd(), 8.5);
      }
      // rising wash + mist off the screws at speed
      if (sp > 0.25) {
        droplet(stx + rr(B * 0.3) * px, waterY + 0.3, stz + rr(B * 0.3) * pz, -sh * Math.abs(s.u) * 0.1, 1.5 + 4 * sp * rnd(), -ch * Math.abs(s.u) * 0.1, B * (0.2 + 0.2 * rnd()), 2.2, 0.55, 0.8 + 0.8 * rnd(), 5.5);
      }
    }
  }

  // =========================================================================================================================================
  // torpedoes — bubble trail (continuous foam line + rising bubbles) and the surface disturbance at the nose
  // =========================================================================================================================================
  function torpedoTrail(t, dt, dx, dz) {
    t.fxD = (t.fxD || 0) + t.v * dt;
    const tk = t.trail == null ? 1 : t.trail;                                    // steam torpedoes leave a bright track, electric / oxygen ones almost none
    if (tk < 0.06) { t.fxD = t.fxD % 2.4; return; }
    let g = 0;
    while (t.fxD >= 2.4 && g++ < 6) {
      t.fxD -= 2.4;
      const bx = t.x - dx * (t.fxD), bz = t.z - dz * (t.fxD);
      foam(bx + rr(0.5), bz + rr(0.5), 2.0 + rnd() * 0.8, 1.3, 0.50 * (0.25 + 0.75 * tk), 6.5 * (0.5 + 0.5 * tk));
      if (rnd() < 0.5 * tk) droplet(bx, waterY + 0.25, bz, rr(0.8), 0.6 + rnd() * 1.4, rr(0.8), 0.9 + rnd() * 0.6, 1.6, 0.55, 0.9 + rnd() * 0.6, 3.5);
    }
  }
  /** inverted triangle marker above the water: red = enemy torpedo, green = allied (constant size on screen) */
  const markerTex = {};
  function torpedoMarker(friendly) {
    const key = friendly ? "g" : "r";
    if (!markerTex[key]) {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d");
      g.beginPath(); g.moveTo(6, 10); g.lineTo(58, 10); g.lineTo(32, 56); g.closePath();
      g.fillStyle = friendly ? "#22c55e" : "#ef4444"; g.fill();
      g.lineWidth = 5; g.lineJoin = "round"; g.strokeStyle = "rgba(10,12,16,0.92)"; g.stroke();
      g.beginPath(); g.moveTo(15, 15); g.lineTo(49, 15); g.lineTo(32, 44); g.closePath(); g.fillStyle = friendly ? "rgba(187,247,208,0.45)" : "rgba(254,202,202,0.45)"; g.fill();
      const tex = new THREE.CanvasTexture(c); tex.needsUpdate = true; markerTex[key] = tex;
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTex[key], transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
    sp.scale.set(0.0125, 0.0125, 1); sp.renderOrder = 60; sp.userData.friendly = friendly;
    return sp;
  }

  // =========================================================================================================================================
  // missiles — shader plume (the aircraft afterburner) + billowing smoke trail laid by distance travelled
  // =========================================================================================================================================
  function missilePlume(group, scale = 0.75) {
    const p = buildExhaustPlume(0, 0, -2.7, false, scale);
    p.visible = true; setExhaustPlume(p, 1, 2.4, 1.0); group.add(p);
    return p;
  }
  function missileTrail(m, dt, x, y, z, dirx, dirz, spd) {
    m.fxD = (m.fxD || 0) + spd * dt;
    let g = 0;
    while (m.fxD >= 4.5 && g++ < 6) {
      m.fxD -= 4.5;
      const bx = x - dirx * (3 + m.fxD), bz = z - dirz * (3 + m.fxD);
      smoke(bx + rr(0.4), y + rr(0.4), bz + rr(0.4), rr(0.8), 0.3 + rnd() * 0.6, rr(0.8), 1.5, 0xe9edf0, 5.5 + rnd() * 1.5, 2.8, -0.15, 0.62, 0.5);
      if (rnd() < 0.5) fire(bx, y, bz, 0, 0, 0, 1.0, 0xffb040, 0.14, 0.5, 0, 0.9, 0);
    }
  }
  function missileLaunch(x, y, z, hdg) {
    const sh = Math.sin(hdg), ch = Math.cos(hdg);
    for (let i = 0; i < 3; i++) fire(x - sh * 2 + rr(1.5), y + 0.5, z - ch * 2 + rr(1.5), -sh * 6 + rr(3), 1 + rnd() * 3, -ch * 6 + rr(3), 4 + rnd() * 2, rnd() < 0.5 ? 0xfef08a : 0xf97316, 0.4 + rnd() * 0.25, 1.5, 0, 0.95, 1);
    for (let i = 0; i < 10; i++) smoke(x - sh * 3 + rr(3), y + rnd() * 1.5, z - ch * 3 + rr(3), -sh * (2 + 6 * rnd()) + rr(5), 1 + rnd() * 4, -ch * (2 + 6 * rnd()) + rr(5), 2.8 + rnd() * 2, 0xe4e8ea, 3 + rnd() * 3, 2.8, -0.2, 0.75, 0.5);
    for (let i = 0; i < 6; i++) droplet(x + rr(8), waterY + 0.4, z + rr(8), rr(14), 3 + rnd() * 6, rr(14), 3, 2, 0.55, 1.2, 8);
  }

  // =========================================================================================================================================
  // guns — blast, flash, sparks, drifting smoke + the blast ring on the sea; tracer + faint trail while in flight
  // =========================================================================================================================================
  function muzzle(x, y, z, dx, dy, dz, cal) {
    const big = cal >= 100, mid = cal >= 57, k = clamp(Math.pow(cal / 100, 0.8), 0.18, 3.6);
    const nF = big ? 3 : mid ? 2 : 1;
    for (let i = 0; i < nF; i++) fire(x + dx * (2 + i * 2.2 * k) + rr(0.5 * k), y + dy * 2 + rr(0.5 * k), z + dz * (2 + i * 2.2 * k) + rr(0.5 * k), dx * 9 + rr(2), dy * 9 + rr(1), dz * 9 + rr(2),
      (3.4 - i * 0.7) * k, i === 0 ? 0xfff0b0 : 0xf97316, 0.13 + 0.09 * k * (1 - i * 0.2), 1.1, 0, 0.98, 2);
    const nS = big ? 9 : mid ? 4 : 1;
    for (let i = 0; i < nS; i++) fire(x + dx * 2, y, z + dz * 2, dx * (14 + 26 * rnd()) + rr(10), dy * 12 + rr(8), dz * (14 + 26 * rnd()) + rr(10), 0.5 * (0.6 + k * 0.3), 0xfef08a, 0.22 + rnd() * 0.18, 0.4, 12, 0.95, 1.2);
    const nM = big ? 7 : mid ? 3 : 1;
    for (let i = 0; i < nM; i++) smoke(x + dx * (3 + 3 * i * rnd()) + rr(1), y + dy * 2 + rr(1), z + dz * (3 + 3 * i * rnd()) + rr(1), dx * (5 + 7 * rnd()) + rr(2.5), 0.5 + rnd() * 2.2 + dy * 4, dz * (5 + 7 * rnd()) + rr(2.5),
      (1.6 + 1.1 * rnd()) * k, big ? 0xb7bcc0 : 0xcfd3d6, (big ? 3.4 : 1.8) + rnd() * 1.4, 2.6, -0.15, big ? 0.62 : 0.4, 0.8);
    if (big && y - waterY < 40) {                                              // blast pressure on the sea next to the hull
      foam(x + dx * 5, z + dz * 5, 7 * k, 2.4, 0.5, 2.6);
      for (let i = 0; i < 5; i++) { const a = rnd() * 6.28, sp = 5 + 9 * rnd(); droplet(x + dx * 4, waterY + 0.4, z + dz * 4, Math.cos(a) * sp, 0.6 + rnd() * 1.8, Math.sin(a) * sp, 2.2 * k, 2.4, 0.5, 1 + rnd() * 0.6, 4); }
    }
  }
  function tracer(s, dt, camD) {
    const big = s.cal >= 100;
    const spd = Math.hypot(s.vx, s.vy, s.vz);
    s.fxD = (s.fxD || 0) + spd * dt;
    const stepD = clamp(camD * 0.012, 10, 90);
    let g = 0;
    while (s.fxD >= stepD && g++ < 4) {
      s.fxD -= stepD;
      const f = s.fxD / (spd || 1);
      const x = s.x - s.vx * f, y = s.y - s.vy * f, z = s.z - s.vz * f;
      fire(x, y, z, 0, 0, 0, clamp(0.4 + camD * 0.0035, 0.5, 5) * (big ? 1.4 : 0.8), s.ap ? 0xe5f0ff : 0xffc86a, 0.35, 0.3, 0, 0.8, 0);
      if (big && camD < 4200) smoke(x, y, z, rr(0.4), rr(0.4), rr(0.4), clamp(0.5 + camD * 0.003, 0.6, 3.6), 0xdfe3e6, 2.4, 2.0, 0, 0.14, 0.3);
    }
  }

  // =========================================================================================================================================
  // impacts
  // =========================================================================================================================================
  /** shell falling into the sea: a rising, collapsing white column + droplets + spreading foam ring. cal in mm */
  function splash(x, z, cal) {
    const k = clamp(Math.pow(cal / 100, 0.9), 0.15, 3.2), y = waterY;
    const n = Math.round(clamp(6 + 10 * k, 5, 36));
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28, hz = (1.5 + 7 * rnd()) * (0.5 + 0.55 * k), vy = (9 + 20 * rnd() * (0.6 + 0.4 * k)) * (0.55 + 0.45 * Math.sqrt(k));
      smoke(x + rr(1.4 * k), y + 0.5, z + rr(1.4 * k), Math.cos(a) * hz, vy, Math.sin(a) * hz, (1.1 + 1.5 * rnd()) * (0.5 + 0.5 * k), rnd() < 0.5 ? 0xffffff : 0xe3f2fd, 0.9 + rnd() * 0.8 + 0.25 * k, 2.1, 17, 0.82, 0.05);
    }
    const nd = Math.round(clamp(12 + 20 * k, 8, 70));
    for (let i = 0; i < nd; i++) { const a = rnd() * 6.28, hz = (2 + 9 * rnd()) * (0.5 + 0.5 * k); droplet(x + rr(k), y + 0.4, z + rr(k), Math.cos(a) * hz, (10 + 24 * rnd()) * (0.5 + 0.5 * Math.sqrt(k)), Math.sin(a) * hz, (0.5 + 0.8 * rnd()) * (0.5 + 0.5 * k), 1.5, 0.8, 0.9 + rnd() * 0.9, 17); }
    foam(x, z, 6 + 11 * k, 2.8, 0.8, 5 + 2 * k); foam(x + rr(2), z + rr(2), 3 + 6 * k, 1.8, 0.7, 7 + 3 * k);
  }
  /** big water burst (torpedo, mine, near miss of a heavy bomb) */
  function waterColumn(x, z, big) {
    const k = big ? 2.4 : 1.2, y = waterY;
    for (let i = 0; i < Math.round(26 * k); i++) {
      const a = rnd() * 6.28, hz = (1 + 9 * rnd()) * (0.6 + 0.4 * k), vy = (22 + 40 * rnd()) * (0.7 + 0.3 * k);
      smoke(x + rr(2.5 * k), y + 0.5, z + rr(2.5 * k), Math.cos(a) * hz, vy, Math.sin(a) * hz, (2.2 + 3.2 * rnd()) * (0.6 + 0.4 * k), rnd() < 0.6 ? 0xffffff : 0xdbeafe, 1.5 + rnd() * 1.4, 2.4, 22, 0.85, 0.05);
    }
    for (let i = 0; i < Math.round(36 * k); i++) { const a = rnd() * 6.28, hz = (2 + 11 * rnd()); droplet(x + rr(2 * k), y + 0.4, z + rr(2 * k), Math.cos(a) * hz, 18 + 40 * rnd(), Math.sin(a) * hz, 1 + 1.4 * rnd(), 1.4, 0.85, 1.4 + rnd() * 1.2, 22); }
    foam(x, z, 20 * k, 3.2, 0.9, 9); foam(x, z, 10 * k, 2.0, 0.8, 11);
  }
  /** fireball + oil-black smoke column; y = height of the blast */
  function explosion(x, y, z, size = 1) {
    const s = clamp(size, 0.3, 3);
    fire(x, y, z, 0, 1, 0, 9 * s, 0xfff2c0, 0.28, 1.2, 0, 1, 0);
    for (let i = 0; i < Math.round(9 * s); i++) fire(x + rr(4 * s), y + rnd() * 3 * s, z + rr(4 * s), rr(9 * s), 2 + rnd() * 9 * s, rr(9 * s), (3 + 3.2 * rnd()) * s, rnd() < 0.45 ? 0xfef08a : 0xf97316, 0.55 + rnd() * 0.6, 1.5, -1.2, 0.95, 0.6);
    for (let i = 0; i < Math.round(11 * s); i++) fire(x, y + 1, z, rr(30 * s), 6 + rnd() * 24, rr(30 * s), 0.7 + 0.6 * rnd(), 0xfef08a, 0.5 + rnd() * 0.7, 0.4, 14, 0.95, 0.3);   // sparks / embers
    for (let i = 0; i < Math.round(9 * s); i++) smoke(x + rr(4 * s), y + 1 + rnd() * 3, z + rr(4 * s), rr(5 * s), 3 + rnd() * 6, rr(5 * s), (3 + 3 * rnd()) * s, rnd() < 0.5 ? 0x18181b : 0x2b2b2b, 4 + rnd() * 5 + 2 * s, 3.2, -0.5, 0.78, 0.25);
    if (y - waterY < 25) foam(x, z, 12 * s, 3, 0.55, 5);
  }
  /** shell / bomb / cannon hit on the hull: flash, sparks, a puff of smoke */
  function hit(x, y, z, cal) {
    const k = clamp(Math.pow(cal / 100, 0.8), 0.3, 2.4);
    fire(x, y, z, 0, 1, 0, 2.6 * k, 0xfff0b0, 0.14, 1.0, 0, 1, 0);
    for (let i = 0; i < Math.round(4 + 4 * k); i++) fire(x, y, z, rr(26), 3 + rnd() * 14, rr(26), 0.45 + 0.4 * rnd(), 0xfef08a, 0.25 + rnd() * 0.25, 0.4, 14, 0.95, 0.3);
    for (let i = 0; i < 2; i++) fire(x + rr(1.5 * k), y + rr(1 * k), z + rr(1.5 * k), rr(4), 2 + rnd() * 4, rr(4), (1.6 + 1.0 * rnd()) * k, 0xf97316, 0.3 + rnd() * 0.2, 1.4, 0, 0.9, 0.6);
    smoke(x, y + 0.5, z, rr(2), 2.5 + rnd() * 2, rr(2), (1.6 + 0.8 * rnd()) * k, 0x2c2c30, 1.6 + rnd() * 1.2 + k, 2.6, -0.3, 0.6, 0.3);
  }
  /** a flame + dark smoke wisp on a burning ship (call at your own cadence) */
  function burn(x, y, z, k, drift) {
    fire(x + rr(0.5), y, z + rr(0.5), (drift?.x || 0) * 0.2 + rr(2), 2.4 + rnd() * 2.2, (drift?.z || 0) * 0.2 + rr(2), (1.0 + 0.7 * rnd()) * k, rnd() < 0.45 ? 0xfef08a : 0xf97316, 0.28 + rnd() * 0.18, 1.35, 0, 0.95, 0.5);
    if (rnd() < 0.7) smoke(x, y + 0.4, z, (drift?.x || 0) * 0.2 + rr(3), 3 + rnd() * 2.6, (drift?.z || 0) * 0.2 + rr(3), 1.5 * k, 0x18181b, 2.6 + rnd() * 1.3, 2.4, -0.2, 0.72, 0.3);
  }
  /** funnel exhaust — light grey when healthy, thick black when burning / hit */
  function funnel(x, y, z, vx, vz, k, dark) {
    smoke(x + rr(0.6), y, z + rr(0.6), vx + rr(0.8), 2.2 + rnd() * 1.8, vz + rr(0.8), 1.6 * k, dark ? 0x141416 : 0x6f7479, 6 + 3 * rnd(), 3.4, -0.1, dark ? 0.7 : 0.38, 0.28);
  }
  /** water pouring from a hole / spurting steam — optional damage cue */
  function leak(x, y, z, k) {
    droplet(x, y, z, rr(3), 1 + rnd() * 2, rr(3), 0.9 * k, 1.5, 0.6, 0.7, 8);
  }

  return { smoke: layer(0), fire: layer(1), gfx, update, clear, dispose, setWaterY, spawn, puff: smoke, flame: fire, droplet, foam,
    shipWake, torpedoTrail, torpedoMarker, missilePlume, missileTrail, missileLaunch, muzzle, tracer, splash, waterColumn, explosion, hit, burn, funnel, leak };
}
