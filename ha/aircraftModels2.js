// =========================================================================
// ha/aircraftModels2.js — HEAVY AIR data-driven SCULPTED (smooth lofted) aircraft builder (client only)
// One generic builder (props, twins, bombers, jets) driven by per-airframe specs (aircraftSpecs.js).
// Returns the exact same object shape as the legacy builders so the rest of the client is unchanged.
// =========================================================================
import * as THREE from "three";
import { MODEL_OF, SPECS, resolveSpec } from "./aircraftSpecs2.js";

const TAU = Math.PI * 2;
const sgnList = [-1, 1];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function hasAircraftModel(id) { return Boolean(MODEL_OF[id]); }

// ------------------------------------------------------------------ fuselage profiles
// stations: [t (0 tail .. 1 nose), width mul, height mul, y-centre mul]
const PROFILES = {
  slim:   [[0, .08, .14, .42], [.10, .16, .26, .36], [.24, .36, .5, .24], [.40, .66, .8, .08], [.54, .9, .98, .0], [.66, 1, 1, 0], [.80, .92, .9, -.02], [.92, .78, .78, -.03], [1, .62, .64, -.03]],
  round:  [[0, .08, .12, .42], [.12, .16, .24, .38], [.28, .42, .56, .22], [.44, .78, .9, .05], [.58, 1, 1, 0], [.74, 1, 1, 0], [.88, 1, 1, 0], [1, .98, .98, 0]],
  deep:   [[0, .10, .14, .45], [.14, .22, .32, .38], [.30, .56, .66, .2], [.46, .9, .95, .03], [.58, 1, 1, 0], [.78, 1, 1, 0], [1, 1, 1, 0]],
  stocky: [[0, .14, .18, .4], [.16, .3, .42, .3], [.34, .66, .78, .14], [.52, 1, 1, 0], [.72, 1, 1, 0], [1, .96, .96, 0]],
  boom:   [[0, .10, .14, .35], [.3, .2, .3, .3], [.62, .5, .6, .16], [.82, .85, .95, .02], [1, 1, 1, 0]],
  tube:   [[0, .10, .16, .3], [.14, .22, .34, .22], [.32, .6, .74, .06], [.5, .94, .98, 0], [.7, 1, 1, 0], [.88, .92, .92, 0], [1, .78, .8, 0]],
  bomber: [[0, .10, .16, .3], [.12, .24, .36, .2], [.28, .58, .72, .06], [.44, .92, .98, 0], [.72, 1, 1, 0], [.9, .94, .96, 0], [1, .76, .8, 0]],
  // jets
  needle: [[0, .35, .45, 0], [.18, .62, .7, 0], [.40, .86, .92, 0], [.62, 1, 1, 0], [.80, .78, .76, 0], [.92, .5, .5, 0], [1, .22, .22, 0]],
  jetA:   [[0, .55, .6, 0], [.2, .8, .85, 0], [.45, 1, 1, 0], [.65, 1, 1, 0], [.82, .74, .76, 0], [.94, .44, .46, 0], [1, .2, .22, 0]],
  jetB:   [[0, .6, .7, 0], [.22, .86, .92, 0], [.48, 1, 1, 0], [.7, .98, 1, 0], [.86, .8, .82, 0], [1, .42, .42, 0]],
  jetPod: [[0, .46, .54, 0], [.22, .76, .84, 0], [.5, 1, 1, 0], [.76, .96, .98, 0], [.92, .7, .7, 0], [1, .3, .3, 0]],
  slab:   [[0, .8, .75, 0], [.3, 1, 1, 0], [.7, 1, 1, 0], [.9, .86, .9, 0], [1, .6, .66, 0]]
};

function resolveProfile(p) { return Array.isArray(p) ? p : (PROFILES[p] || PROFILES.round); }

// ------------------------------------------------------------------ context
function makeCtx(H, def, team, mats, spec) {
  const root = new THREE.Group();
  const ctx = {
    H, def, spec, root,
    M: H.M,
    base: mats.base,
    accent: mats.accent,
    teamMat: H.getSolidMat(team === "red" ? "#ef4444" : "#3b82f6"),
    wingLTip: new THREE.Group(), wingRTip: new THREE.Group(), tailFin: new THREE.Group(),
    propPivots: [], smoke: [], ab: [], extraSmoke: [],
    swing: null,
    gearGroup: new THREE.Group()
  };
  root.add(ctx.wingLTip, ctx.wingRTip, ctx.tailFin);
  return ctx;
}

// ------------------------------------------------------------------ SCULPT helpers (smooth lofted geometry)
const _v = new THREE.Vector3();
// monotone-ish cubic (Catmull-Rom) sampling of a list of [t, value]
function crSample(pts, t) {
  const n = pts.length;
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0; while (i < n - 2 && t > pts[i + 1][0]) i++;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
  const u = (t - p1[0]) / Math.max(1e-6, p2[0] - p1[0]);
  const m1 = (p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0]) * (p2[0] - p1[0]);
  const m2 = (p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0]) * (p2[0] - p1[0]);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p1[1] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2[1] + (u3 - u2) * m2;
}
// normals smoothed only across faces whose angle is below `crease` (sharp panel lines / leading edges stay sharp)
function creasedGeometry(pos, idx, crease) {
  const nT = idx.length / 3;
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  const fn = new Float32Array(nT * 3);
  const key = (i) => Math.round(pos[i * 3] * 500) + "," + Math.round(pos[i * 3 + 1] * 500) + "," + Math.round(pos[i * 3 + 2] * 500);
  const byPos = new Map();
  for (let f = 0; f < nT; f++) {
    const a = P(idx[f * 3]), b = P(idx[f * 3 + 1]), c = P(idx[f * 3 + 2]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    fn[f * 3] = nx / l; fn[f * 3 + 1] = ny / l; fn[f * 3 + 2] = nz / l;
    for (let k = 0; k < 3; k++) { const kk = key(idx[f * 3 + k]); let arr = byPos.get(kk); if (!arr) byPos.set(kk, arr = []); arr.push(f); }
  }
  const cosT = Math.cos(crease);
  const outP = new Float32Array(nT * 9), outN = new Float32Array(nT * 9);
  for (let f = 0; f < nT; f++) for (let k = 0; k < 3; k++) {
    const vi = idx[f * 3 + k];
    let nx = 0, ny = 0, nz = 0;
    for (const g of byPos.get(key(vi))) {
      const d = fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2];
      if (d >= cosT) { nx += fn[g * 3]; ny += fn[g * 3 + 1]; nz += fn[g * 3 + 2]; }
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    const o = (f * 3 + k) * 3;
    outP[o] = pos[vi * 3]; outP[o + 1] = pos[vi * 3 + 1]; outP[o + 2] = pos[vi * 3 + 2];
    outN[o] = nx / l; outN[o + 1] = ny / l; outN[o + 2] = nz / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(outP, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(outN, 3));
  return g;
}
function meshFrom(ctx, parent, mat, pos, idx, crease = 0.62) {
  const g = creasedGeometry(pos, idx, crease);
  const m = new THREE.Mesh(g, mat);
  parent.add(m);
  return m;
}
// loft closed rings (each ring = array of [x,y,z]) into a capped, smooth surface
function loftRings(ctx, parent, mat, rings, flip = false) {
  const pos = [], idx = [];
  const K = rings[0].length;
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < K; k++) {
    const a = i * K + k, b = i * K + (k + 1) % K, c = (i + 1) * K + k, d = (i + 1) * K + (k + 1) % K;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  for (const [ri, rev] of [[0, true], [rings.length - 1, false]]) {
    const r = rings[ri]; let cx = 0, cy = 0, cz = 0;
    for (const p of r) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const ci = pos.length / 3; pos.push(cx / K, cy / K, cz / K);
    for (let k = 0; k < K; k++) {
      const a = ri * K + k, b = ri * K + (k + 1) % K;
      if (rev === flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  }
  return meshFrom(ctx, parent, mat, pos, idx);
}
// Smooth body of revolution-like shape along z. st: [{z, w, h, y, x?}] (full width / height)
function sculptBody(ctx, parent, mat, st, opt = {}) {
  const exp = opt.exp ?? 2.6, K = opt.K ?? 18, N = opt.N ?? Math.max(10, st.length * 3);
  const zs = st.map((s) => [s.z, 0]);
  const ch = (key) => st.map((s) => [s.z, s[key] ?? 0]);
  const cw = ch("w"), cH = ch("h"), cy = ch("y"), cx = ch("x");
  const z0 = st[0].z, z1 = st[st.length - 1].z;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const z = z0 + (z1 - z0) * i / N;
    const w = Math.max(0.03, crSample(cw, z)) / 2, h = Math.max(0.03, crSample(cH, z)) / 2, y = crSample(cy, z), x = crSample(cx, z);
    const ring = [];
    for (let k = 0; k < K; k++) {
      const a = (k / K) * TAU, c = Math.cos(a), sn = Math.sin(a);
      const ex = 2 / (sn < 0 && opt.expB ? opt.expB : exp);
      const wk = sn > 0 && opt.topW ? lerp(1, opt.topW, Math.pow(sn, 0.8)) : 1;
      ring.push([x + w * wk * Math.sign(c) * Math.pow(Math.abs(c), ex), y + h * Math.sign(sn) * Math.pow(Math.abs(sn), ex), z]);
    }
    rings.push(ring);
  }
  return loftRings(ctx, parent, mat, rings, z1 > z0);
}
const NACA = (u) => 1.9 * Math.sqrt(Math.max(0, u)) * Math.pow(1 - u, 1.35) * (1 - 0.1 * u) * 1.0; // 0..~1 thickness shape
// secs: [{o:[x,y,z] leading edge, c: chord (along -z), t: thickness, n:[nx,ny,nz] thickness axis (unit), tw?: twist}]
function loftSections(ctx, parent, mat, secs, flip = false, K = 8) {
  const rings = [];
  for (const s of secs) {
    const ring = [];
    const n = s.n || [0, 1, 0];
    for (let k = 0; k <= K; k++) {           // upper surface LE -> TE
      const u = 0.5 - 0.5 * Math.cos((k / K) * Math.PI), tt = NACA(u) * s.t * 0.5;
      ring.push([s.o[0] + n[0] * tt, s.o[1] + n[1] * tt, s.o[2] - s.c * u + n[2] * tt]);
    }
    for (let k = K - 1; k >= 1; k--) {       // lower surface TE -> LE
      const u = 0.5 - 0.5 * Math.cos((k / K) * Math.PI), tt = NACA(u) * s.t * 0.5 * (s.flat ?? 0.7);
      ring.push([s.o[0] - n[0] * tt, s.o[1] - n[1] * tt, s.o[2] - s.c * u - n[2] * tt]);
    }
    rings.push(ring);
  }
  return loftRings(ctx, parent, mat, rings, flip);
}
function ellipsoid(ctx, parent, mat, w, h, d, x, y, z, rx = 0, seg = 14) {
  const g = new THREE.SphereGeometry(0.5, seg, Math.max(8, seg - 4));
  const m = new THREE.Mesh(g, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.x = rx;
  parent.add(m);
  return m;
}
function podBox(ctx, parent, mat, w, h, d, x, y, z, rx, ry, rz) {
  return sculptPod(ctx, parent, mat, x, y, z - d / 2, z + d / 2, w, h, { nose: 0.2, tail: 0.85, exp: 3.0, K: 14 });
}
function podRound(ctx, parent, mat, w, h, d, x, y, z) {
  return sculptPod(ctx, parent, mat, x, y, z - d / 2, z + d / 2, w, h, { nose: 0.1, tail: 1.0, exp: 2.0, K: 14 });
}
// rounded pod (nacelle / boom / pod): length z0..z1, nose rounded toward +z, tail taper
function sculptPod(ctx, parent, mat, x, y, z0, z1, w, h, o = {}) {
  const L = z1 - z0, noseR = o.nose ?? 0.22, tail = o.tail ?? 0.5, ty = o.dy ?? 0;
  const st = [
    { z: z0, x, w: w * tail, h: h * tail, y: y + ty },
    { z: z0 + L * 0.2, x, w: w * (0.5 + tail * 0.5), h: h * (0.5 + tail * 0.5), y: y + ty * 0.7 },
    { z: z0 + L * 0.5, x, w, h, y },
    { z: z1 - L * noseR, x, w, h, y },
    { z: z1 - L * noseR * 0.4, x, w: w * 0.88, h: h * 0.88, y },
    { z: z1, x, w: w * 0.5, h: h * 0.5, y }
  ];
  return sculptBody(ctx, parent, mat, st, { exp: o.exp ?? 2.4, K: o.K ?? 16, N: 18 });
}

const bx = (ctx, parent, mat, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  ctx.H.addBox(parent || ctx.root, mat, Math.max(0.02, w), Math.max(0.02, h), Math.max(0.02, d), x, y, z, rx, ry, rz);

// ------------------------------------------------------------------ fuselage (stepped by stations)
// returns helper to query fuselage half-height/centre at a given t

// ------------------------------------------------------------------ DETAIL KIT (surface lines, roundels, props, gear, canopies)
const FLAT = (ctx, hex, sh = 0) => ctx.H.getSolidMat(hex, sh);

// two-sided ribbon between polylines A and B (arrays of [x,y,z])
function quadStrip(ctx, parent, mat, A, B) {
  const n = A.length, pos = [], idx = [];
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < n; i++) pos.push(A[i][0], A[i][1], A[i][2]);
    for (let i = 0; i < n; i++) pos.push(B[i][0], B[i][1], B[i][2]);
    const o = side * 2 * n;
    for (let i = 0; i < n - 1; i++) {
      const a = o + i, b = o + i + 1, c = o + n + i, d = o + n + i + 1;
      if (side === 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  parent.add(m);
  return m;
}
function lineMat(ctx) { return ctx.lineMat || (ctx.lineMat = FLAT(ctx, "#27303a")); }

// cylinder from p0 to p1
function cylBetween(ctx, parent, mat, p0, p1, r, seg = 8, r1) {
  const a = new THREE.Vector3(p0[0], p0[1], p0[2]), b = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const len = Math.max(0.01, a.distanceTo(b));
  const g = new THREE.CylinderGeometry(r1 ?? r, r, len, seg);   // top (toward p1) radius r1, bottom r
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  parent.add(m);
  return m;
}
// wheel with axis along x
function wheelMesh(ctx, parent, x, y, z, d, wdt) {
  const M = ctx.M;
  const t = new THREE.Mesh(new THREE.CylinderGeometry(d / 2, d / 2, wdt, 18), M.MAT_TIRE); t.geometry.rotateZ(Math.PI / 2);
  t.position.set(x, y, z); parent.add(t);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(d * 0.27, d * 0.27, wdt * 1.06, 12), FLAT(ctx, "#8e98a4", 30)); h.geometry.rotateZ(Math.PI / 2);
  h.position.set(x, y, z); parent.add(h);
}
// flat disc / star decals lying on a surface (up=+1 top, -1 bottom)
function roundel(ctx, parent, nation, x, y, z, r, up = 1) {
  const gm = (c) => FLAT(ctx, c);
  const yy = (k) => y + up * (0.012 + k * 0.008);
  const disc = (rr, col, k) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 0.012, 26), gm(col)); m.position.set(x, yy(k), z); parent.add(m); };
  const star = (ro, ri, pts, col, k, rot = 0) => {
    const sh = new THREE.Shape();
    for (let i = 0; i < pts * 2; i++) { const a = rot + (i / (pts * 2)) * TAU, rr = i % 2 ? ri : ro; const px = Math.sin(a) * rr, py = Math.cos(a) * rr; if (i) sh.lineTo(px, py); else sh.moveTo(px, py); }
    sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), gm(col));
    m.rotation.x = up > 0 ? -Math.PI / 2 : Math.PI / 2;
    m.position.set(x, yy(k) + up * 0.008, z); parent.add(m);
  };
  const rect = (w, d, col, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, d), gm(col)); m.position.set(x, yy(k), z); parent.add(m); };
  const jet = ctx.spec.k === "j";
  switch (nation) {
    case "japan": disc(r, "#f1f5f9", 0); disc(r * 0.86, "#c1121f", 1); break;
    case "germany": rect(r * 2.05, r * 0.7, "#f1f5f9", 0); rect(r * 0.7, r * 2.05, "#f1f5f9", 0); rect(r * 1.85, r * 0.5, "#0f172a", 1); rect(r * 0.5, r * 1.85, "#0f172a", 1); break;
    case "britain": disc(r, "#1e40af", 0); disc(r * 0.7, "#f1f5f9", 1); disc(r * 0.4, "#b91c1c", 2); break;
    case "ussr": star(r * 1.08, r * 0.42, 5, "#f1f5f9", 0, Math.PI); star(r * 0.92, r * 0.36, 5, "#b91c1c", 1, Math.PI); break;
    case "china": disc(r, "#f1f5f9", 0); disc(r * 0.9, "#1e3a8a", 1); star(r * 0.66, r * 0.42, 12, "#f1f5f9", 2); break;
    default:
      disc(r, "#1e3a8a", 0); star(r * 0.84, r * 0.33, 5, "#f1f5f9", 1, Math.PI);
      if (!jet) { const b = (sx) => { const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.95, 0.012, r * 0.42), gm("#f1f5f9")); m.position.set(x + sx * r * 1.45, yy(0), z); parent.add(m); const m2 = new THREE.Mesh(new THREE.BoxGeometry(r * 1.0, 0.012, r * 0.14), gm("#1e3a8a")); m2.position.set(x + sx * r * 1.45, yy(1), z); parent.add(m2); }; b(1); b(-1); }
  }
}

// ---- sculpted propeller (same pivot contract as H.buildPropellerPivot: rotates around z)
function buildPropSculpt(ctx, spinMat, x, y, z, blades = 3, scale = 1.0, o = {}) {
  const piv = new THREE.Group(); piv.position.set(x, y, z);
  const s = scale, M = ctx.M;
  sculptBody(ctx, piv, spinMat, [
    { z: 0.0, w: 0.5 * s, h: 0.5 * s }, { z: 0.14 * s, w: 0.54 * s, h: 0.54 * s }, { z: 0.32 * s, w: 0.44 * s, h: 0.44 * s },
    { z: 0.5 * s, w: 0.21 * s, h: 0.21 * s }, { z: 0.62 * s, w: 0.03 * s, h: 0.03 * s }], { exp: 2.0, K: 16, N: 12 });
  const bladeMat = FLAT(ctx, o.blade || "#2b2e33", 30);
  const nat = ctx.def.nation;
  const tipCol = o.tip || (nat === "usa" || nat === "britain" || nat === "china" ? "#f5c518" : nat === "japan" ? "#c9a227" : null);
  const tipMat = tipCol ? FLAT(ctx, tipCol) : bladeMat;
  const R = 1.12 * s, r0 = 0.3 * s, bz = 0.14 * s;
  const secs = [0, 0.22, 0.5, 0.78, 1.0].map((f, i) => {
    const r = r0 + (R - r0) * f;
    return { r, c: [0.15, 0.22, 0.29, 0.27, 0.19][i] * s, t: [0.075, 0.06, 0.048, 0.036, 0.026][i] * s, ph: (38 - 26 * f) * Math.PI / 180 };
  });
  const ringAt = (q, scaleC = 1) => {
    const e1 = [Math.cos(q.ph), 0, Math.sin(q.ph)], nn = [-Math.sin(q.ph), 0, Math.cos(q.ph)];
    const ring = [], K = 6;
    for (let k = 0; k <= K; k++) { const u = 0.5 - 0.5 * Math.cos((k / K) * Math.PI), tt = NACA(u) * q.t * 0.5, a = (u - 0.4) * q.c * scaleC; ring.push([e1[0] * a + nn[0] * tt, q.r, bz + e1[2] * a + nn[2] * tt]); }
    for (let k = K - 1; k >= 1; k--) { const u = 0.5 - 0.5 * Math.cos((k / K) * Math.PI), tt = NACA(u) * q.t * 0.5 * 0.8, a = (u - 0.4) * q.c * scaleC; ring.push([e1[0] * a - nn[0] * tt, q.r, bz + e1[2] * a - nn[2] * tt]); }
    return ring;
  };
  const nB = Math.max(2, blades);
  for (let i = 0; i < nB; i++) {
    const h = new THREE.Group(); h.rotation.z = (i / nB) * TAU; piv.add(h);
    const rings = secs.map((q) => ringAt(q));
    const cut = rings.length - 2;
    loftRings(ctx, h, bladeMat, rings.slice(0, cut + 1), false);
    loftRings(ctx, h, tipMat, rings.slice(cut), false);
    ellipsoid(ctx, h, M.MAT_DARK_STEEL, 0.15 * s, 0.26 * s, 0.17 * s, 0, 0.32 * s, bz, 0, 8);
  }
  const bp = new THREE.Mesh(new THREE.CylinderGeometry(0.27 * s, 0.27 * s, 0.05 * s, 14), M.MAT_DARK_STEEL); bp.rotation.x = Math.PI / 2; bp.position.z = 0.02 * s; piv.add(bp);
  return piv;
}

// ------------------------------------------------------------------ canopy v2 (sculpted glass + frames + faired spine)
const CANOPY_STYLES = {
  bubble:         { hp: [[0, .05], [.1, .42], [.25, .86], [.45, 1], [.68, .95], [.85, .62], [.95, .26], [1, .05]], wp: [[0, .25], [.1, .68], [.3, .97], [.5, 1], [.7, .96], [.86, .76], [.96, .42], [1, .14]], ex: 2.2, fr: [0.3, 0.62], spine: 1.0 },
  razor:          { hp: [[0, .06], [.1, .5], [.25, .84], [.5, .94], [.72, .9], [.86, .6], [.95, .28], [1, .06]], wp: [[0, .3], [.1, .74], [.3, .98], [.5, 1], [.72, .96], [.88, .78], [.97, .46], [1, .16]], ex: 2.9, fr: [0.22, 0.48, 0.72], spine: 1.2 },
  framed:         { hp: [[0, .06], [.1, .54], [.25, .86], [.5, .94], [.74, .9], [.88, .62], [.96, .3], [1, .06]], wp: [[0, .32], [.1, .76], [.3, .98], [.5, 1], [.74, .96], [.9, .78], [.97, .46], [1, .18]], ex: 3.3, fr: [0.2, 0.4, 0.6, 0.8], spine: 1.0 },
  greenhouse:     { hp: [[0, .08], [.08, .6], [.2, .9], [.5, 1], [.78, .94], [.9, .62], [.97, .3], [1, .08]], wp: [[0, .36], [.08, .82], [.3, 1], [.5, 1], [.78, .96], [.92, .78], [.98, .48], [1, .2]], ex: 3.8, fr: [0.18, 0.38, 0.58, 0.8], spine: 0.7 },
  jet_bubble:     { hp: [[0, .04], [.14, .38], [.35, .84], [.55, 1], [.78, .9], [.9, .55], [.97, .24], [1, .06]], wp: [[0, .2], [.14, .6], [.35, .92], [.55, 1], [.78, .9], [.92, .62], [.98, .34], [1, .12]], ex: 2.1, fr: [0.7, 0.9], spine: 1.2 },
  stealth_bubble: { hp: [[0, .05], [.16, .5], [.38, .88], [.58, 1], [.8, .86], [.93, .5], [1, .1]], wp: [[0, .2], [.16, .66], [.4, .96], [.58, 1], [.8, .86], [.94, .55], [1, .18]], ex: 2.0, fr: [0.9], spine: 0.9 },
  twin_glaze:     { hp: [[0, .2], [.1, .72], [.3, 1], [.7, .98], [.9, .7], [1, .24]], wp: [[0, .5], [.1, .86], [.3, 1], [.7, 1], [.9, .86], [1, .6]], ex: 3.0, fr: [0.25, 0.5, 0.75], spine: 0 }
};
function canopyRings(st, zA, zB, at, zTail, L, hMax, wMax, ex, embed, hp, wp, N = 16, K = 12) {
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = zA + (zB - zA) * u;
    const f = at(clamp((z - zTail) / L, 0, 1));
    const base = f.y + f.h * 0.5 - embed * f.h;
    const hh = hMax * crSample(hp, u), hw = Math.min(wMax * 0.5 * crSample(wp, u), f.w * 0.48);
    const ring = [];
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * Math.PI, c = Math.cos(a), sn = Math.sin(a);
      ring.push([hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / ex), base + hh * Math.pow(Math.abs(sn), 2 / ex), z]);
    }
    rings.push(ring);
  }
  return rings;
}
function buildCanopy(ctx, C, at, zTail, L) {
  const M = ctx.M;
  const f = at(C.t);
  const topY = f.y + f.h * 0.5;
  const z = zTail + C.t * L;
  const len = C.len || 1.7, h = C.h || 0.55, w = (C.w || 0.62) * f.w;
  const style = C.style || "framed";
  const glass = style.startsWith("stealth") ? M.MAT_STEALTH_GLASS : M.MAT_GLASS;
  if (style === "open") {
    // open cockpit: coaming + small windscreen + head
    sculptPod(ctx, ctx.root, ctx.base, 0, topY, z - 0.55, z + 0.5, f.w * 0.78, 0.2, { nose: 0.3, tail: 0.5, exp: 3 });
    bx(ctx, ctx.root, glass, f.w * 0.62, 0.34, 0.07, 0, topY + 0.22, z + 0.46, -0.45);
    bx(ctx, ctx.root, ctx.base, f.w * 0.66, 0.05, 0.06, 0, topY + 0.4, z + 0.55, -0.45);
    ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.3, 0.32, 0.32, 0, topY + 0.28, z - 0.08, 0, 10);
    if (C.rear) ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.3, 0.32, 0.32, 0, topY + 0.28, z - 1.05, 0, 10);
    return;
  }
  const P = CANOPY_STYLES[style] || CANOPY_STYLES.framed;
  const embed = 0.16;
  const build = (zc, ln, hh, ww, frames) => {
    const zA = zc - ln * 0.5, zB = zc + ln * 0.5;
    const rings = canopyRings(P, zA, zB, at, zTail, L, hh, ww, P.ex, embed, P.hp, P.wp);
    loftRings(ctx, ctx.root, glass, rings, false);
    // frames: thin arcs made of small slats + sill rails
    const arc = (u, thick) => {
      const q = rings[Math.round(u * (rings.length - 1))];
      for (let k = 0; k < q.length - 1; k++) {
        const a = q[k], b = q[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        bx(ctx, ctx.root, ctx.base, Math.hypot(dx, dy) * 1.08, thick, 0.07, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.01, (a[2] + b[2]) / 2, 0, 0, Math.atan2(dy, dx));
      }
    };
    for (const u of frames) arc(u, 0.045);
    arc(0.94, 0.075);   // windscreen arch (heavier)
    const q0 = rings[Math.floor(rings.length * 0.5)];
    for (const sg of sgnList) bx(ctx, ctx.root, ctx.base, 0.05, 0.07, ln * 0.96, sg * Math.abs(q0[0][0]) * 0.99, q0[0][1] + 0.01, zc);
    return rings;
  };
  const rings = build(z, len, h, w, P.fr);
  if (C.tandem) build(z - len * 1.0, len * 0.85, h * 0.92, w * 0.96, P.fr.slice(0, 2));
  // faired spine / turtleback behind the canopy
  if (C.spine !== false && P.spine > 0) {
    const zE = z - len * (C.tandem ? 1.45 : 0.5), sl = (C.spineLen ?? len * 1.15) * P.spine;
    const sp = canopyRings(P, zE - sl, zE + 0.05, at, zTail, L, h * 0.5, w * 0.62, 2.4, embed, [[0, 0.04], [0.45, 0.2], [1, 0.62]], [[0, 0.14], [0.5, 0.42], [1, 0.62]], 8, 10);
    loftRings(ctx, ctx.root, ctx.base, sp, false);
  }
  // pilot's head
  if (style !== "twin_glaze") ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.26, 0.28, 0.28, 0, topY + h * 0.26, z - len * 0.06, 0, 10);
}

// ------------------------------------------------------------------ landing gear v2 (cylinders, real wheels, doors)
function buildGear(ctx, G, zWing, L, zTail, zNose) {
  const M = ctx.M, gg = ctx.gearGroup;
  const kind = G.k || "tail";
  const gx = G.x ?? 1.2, gz = G.z ?? zWing + 0.4, gy = G.y ?? -1.1;
  const d = G.wh ?? 0.66;
  const steel = M.MAT_DARK_STEEL, chrome = FLAT(ctx, "#a9b1bb", 40);
  const topY = gy + 0.66, wy = gy - 0.34 - (d - 0.66) * 0.5;
  const mainLeg = (sg, x, z, fork) => {
    cylBetween(ctx, gg, steel, [sg * x, topY, z], [sg * x, (topY + wy) * 0.5 + 0.1, z], 0.085, 8);
    cylBetween(ctx, gg, chrome, [sg * x, (topY + wy) * 0.5 + 0.1, z], [sg * x, wy + 0.05, z], 0.055, 8);
    cylBetween(ctx, gg, steel, [sg * x, topY - 0.12, z - 0.14], [sg * x, (topY + wy) * 0.5, z + 0.12], 0.03, 5);   // torque link
    if (fork) { for (const sd of sgnList) bx(ctx, gg, steel, 0.04, d * 0.62, 0.07, sg * x + sd * 0.17, wy + 0.06, z); }
  };
  if (kind === "tri") {
    const nz = G.nz ?? zNose - 1.2;
    cylBetween(ctx, gg, steel, [0, gy + 0.55, nz], [0, gy - 0.12, nz], 0.07, 8);
    cylBetween(ctx, gg, chrome, [0, gy - 0.12, nz], [0, wy + 0.02, nz], 0.05, 8);
    wheelMesh(ctx, gg, 0, wy + 0.02, nz, d * 0.78, 0.22);
    bx(ctx, gg, ctx.base, 0.04, 0.5, 0.36, 0.15, gy + 0.38, nz - 0.05);
    for (const sg of sgnList) {
      mainLeg(sg, gx, gz, true);
      wheelMesh(ctx, gg, sg * gx, wy, gz, d, 0.28);
      bx(ctx, gg, ctx.base, 0.04, 0.7, 0.4, sg * (gx + 0.19), gy + 0.3, gz, 0, 0, sg * 0.08);
    }
  } else if (kind === "fixed" || kind === "spat") {
    for (const sg of sgnList) {
      if (kind === "spat") {
        const sx = sg * (gx + 0.08);
        {   // streamlined leg fairing ("trouser"): thin vertical lens from the wing underside down to the wheel pant
          const lt = topY + 0.1, lb = wy + 0.22, lh = Math.max(0.3, lt - lb), lyc = (lt + lb) * 0.5;
          sculptBody(ctx, gg, ctx.base, [
            { z: gz - d * 0.78, w: 0.03, h: lh * 0.3, y: lyc + lh * 0.22, x: sx },
            { z: gz - d * 0.42, w: 0.15, h: lh * 0.82, y: lyc + lh * 0.06, x: sx },
            { z: gz + d * 0.1, w: 0.19, h: lh, y: lyc, x: sx },
            { z: gz + d * 0.55, w: 0.12, h: lh * 0.86, y: lyc + lh * 0.04, x: sx },
            { z: gz + d * 0.78, w: 0.03, h: lh * 0.4, y: lyc + lh * 0.2, x: sx }], { exp: 2.2, K: 14, N: 10 });
        }
        sculptBody(ctx, gg, ctx.base, [
          { z: gz - d * 0.95, w: 0.07, h: 0.14, y: wy + 0.16, x: sx },
          { z: gz - d * 0.55, w: 0.28, h: d * 0.78, y: wy + 0.14, x: sx },
          { z: gz + d * 0.0, w: 0.36, h: d * 0.98, y: wy + 0.1, x: sx },
          { z: gz + d * 0.6, w: 0.3, h: d * 0.8, y: wy + 0.07, x: sx },
          { z: gz + d * 1.15, w: 0.12, h: d * 0.4, y: wy + 0.05, x: sx },
          { z: gz + d * 1.5, w: 0.03, h: d * 0.1, y: wy + 0.05, x: sx }], { exp: 2.6, K: 18, N: 12 });
        wheelMesh(ctx, gg, sx, wy - 0.02, gz, d * 0.92, 0.18);
      } else {
        // open struts: V from the fuselage + axle
        const ax = sg * (gx + 0.15);
        cylBetween(ctx, gg, steel, [sg * 0.35, topY + 0.15, gz - 0.28], [ax, wy, gz], 0.05, 6);
        cylBetween(ctx, gg, steel, [sg * 0.35, topY + 0.15, gz + 0.28], [ax, wy, gz], 0.05, 6);
        cylBetween(ctx, gg, steel, [sg * gx * 0.9, topY + 0.2, gz], [ax, wy + 0.04, gz], 0.045, 6);
        wheelMesh(ctx, gg, ax, wy, gz, d * 1.0, 0.2);
      }
    }
    const tz = zTail + 0.35, tf = ctx.fuseAt ? ctx.fuseAt(clamp((tz - zTail) / L, 0, 1)) : { y: 0, h: 0.4 }, tb = tf.y - tf.h * 0.5;
    cylBetween(ctx, gg, steel, [0, tb + 0.05, tz], [0, tb - 0.28, tz], 0.04, 6);
    wheelMesh(ctx, gg, 0, tb - 0.33, tz, 0.26, 0.12);
  } else {   // tail-dragger
    for (const sg of sgnList) {
      mainLeg(sg, gx, gz, true);
      wheelMesh(ctx, gg, sg * gx, wy - 0.02, gz, d, 0.26);
      bx(ctx, gg, ctx.base, 0.04, 0.62, 0.36, sg * (gx + 0.19), gy + 0.32, gz, 0, 0, sg * 0.06);   // outer gear door
    }
    const tz = zTail + 0.45, tf = ctx.fuseAt ? ctx.fuseAt(clamp((tz - zTail) / L, 0, 1)) : { y: 0, h: 0.4 }, tb = tf.y - tf.h * 0.5;
    cylBetween(ctx, gg, steel, [0, tb + 0.05, tz], [0, tb - 0.3, tz], 0.045, 6);
    wheelMesh(ctx, gg, 0, tb - 0.36, tz, 0.3, 0.14);
  }
  ctx.root.add(gg);
}

function buildFuselage(ctx, S, zTail, L) {
  let st = resolveProfile(S.prof);
  if (ctx.spec.k === "j" && ctx.spec.intake && ctx.spec.intake.k === "nose" && !ctx.spec.keepNose) {
    // nose-intake jets (MiG-15/17/21, F-86, F-84, Su-7, Lightning…): the mouth is ~3/4 of the body diameter, not a tapered point
    st = st.map((r) => r.slice());
    const n = st.length, mw = ctx.spec.intake.cone ? 0.66 : 0.76, last = st[n - 1];
    if (last[1] < mw) { last[1] = mw; last[2] = mw; }
    if (n >= 2 && st[n - 2][1] < mw + 0.1) { st[n - 2][1] = mw + 0.1; st[n - 2][2] = mw + 0.1; }
  }
  const fw = S.fw, fh = S.fh;
  ctx.fuseHalf = fw * 0.5;
  const flip = S.yFlip ? -1 : 1;
  const sts = st.map((a) => ({ z: zTail + a[0] * L, w: fw * a[1], h: fh * a[2], y: fh * a[3] * flip }));
  const isJet = ctx.spec.k === "j";
  sts[0].w *= isJet ? 0.4 : 0.5; sts[0].h *= isJet ? 0.4 : 0.5;
  {   // ogive nose closure (few extra rings only where the surface really curves)
    const n = sts.length, la = sts[n - 1], pv = sts[n - 2];
    const noseInt = ctx.spec.intake && ctx.spec.intake.k === "nose";
    const c = noseInt ? Math.min(0.22, 0.6 * (la.z - pv.z)) : Math.min((isJet ? 0.9 : 0.5) * Math.max(la.w, la.h) + (isJet ? 0.3 : 0), 0.6 * (la.z - pv.z));
    const zn = la.z; la.z -= c;
    if (noseInt) sts.push({ z: zn - c * 0.4, w: la.w * 1.0, h: la.h * 1.0, y: la.y }, { z: zn, w: la.w * 0.9, h: la.h * 0.9, y: la.y });
    else sts.push({ z: zn - c * 0.4, w: la.w * 0.82, h: la.h * 0.82, y: la.y }, { z: zn - c * 0.1, w: la.w * (isJet ? 0.45 : 0.72), h: la.h * (isJet ? 0.45 : 0.72), y: la.y }, { z: zn, w: la.w * (isJet ? 0.12 : 0.5), h: la.h * (isJet ? 0.12 : 0.5), y: la.y });
  }
  const stealth = String(ctx.spec.canopy?.style || "").startsWith("stealth");
  const expF = S.exp ?? (stealth ? 4.6 : isJet ? 3.3 : 2.3);
  ctx.fuseExp = expF;
  const fMesh = sculptBody(ctx, ctx.root, ctx.base, sts, { exp: expF, expB: S.expB, topW: S.topW, K: 24, N: Math.max(14, st.length * 3) });
  fMesh.name = "fuselage";
  const at = (t) => {
    let i = 0;
    while (i < st.length - 2 && t > st[i + 1][0]) i++;
    const a = st[i], b = st[i + 1];
    const u = clamp((t - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1);
    return { w: fw * lerp(a[1], b[1], u), h: fh * lerp(a[2], b[2], u), y: fh * lerp(a[3], b[3], u) * flip };
  };
  ctx.fuseAt = at; ctx.fuseZ = [zTail, L];
  return at;
}

// ------------------------------------------------------------------ wings
// Planform-accurate: leading-edge sweep (tan), piecewise chord (root -> kink -> tip), real segment yaw so edges are straight.
// W: { span, root, tip, y, z, th, sweep, sweepIn, sweepOut, crank, kc, dih, ell, segs, yprof }
function buildWing(ctx, W, S) {
  const half = W.span * 0.5;
  const th = W.th || 0.24;
  const rootC = W.root, tipC = W.tip;
  const dih = W.dih || 0;
  const k = W.crank || 0, kx = k * half;
  const kc = W.kc ?? (k ? clamp(rootC - kx * Math.tan(W.sweepIn ?? W.sweep ?? 0), tipC * 1.2, rootC) : rootC * 0.62);
  const n = Math.min(12, Math.max(W.segs || 4, Math.ceil(half / 1.3)));
  const tIn = Math.tan(W.sweepIn ?? W.sweep ?? 0);
  const tOut = Math.tan(k ? (W.sweepOut ?? W.sweep ?? 0) : (W.sweep ?? 0));
  const rt = W.round || 0;                         // rounded tip: fraction of the half-span over which the chord rolls off
  const chordBase = (x) => {
    const t = clamp(x / half, 0, 1);
    if (W.ell) return Math.max(tipC, rootC * Math.sqrt(Math.max(0, 1 - Math.pow(t * 0.97, 2.2))));
    if (k) return t < k ? lerp(rootC, kc, t / k) : lerp(kc, tipC, (t - k) / (1 - k));
    return lerp(rootC, tipC, t);
  };
  const tipSc = (x) => {
    if (!rt) return 1;
    const t = clamp(x / half, 0, 1), s0 = 1 - rt;
    if (t <= s0) return 1;
    const u = (t - s0) / rt;
    return Math.sqrt(Math.max(0.03, 1 - 0.9 * Math.pow(u, 2.1)));
  };
  const chordAt = (x) => chordBase(x) * tipSc(x);
  const leBack = (x) => {
    let b = k ? (x <= kx ? x * tIn : kx * tIn + (x - kx) * tOut) : x * tOut;
    if (W.ell) b += (rootC - chordBase(x)) * 0.25;
    if (rt) b += (chordBase(x) - chordAt(x)) * 0.42;
    return b;
  };
  const zMid = (x) => W.z + rootC * 0.5 - leBack(x) - chordAt(x) * 0.5;
  const out = [];
  const insI = Math.max(1, Math.round(n * 0.4));
  const tipFrom = Math.max(1, Math.ceil(n * 0.25));
  const dK = (W.dihK ?? 0.5) * half, dO = W.dihOut || 0;
  const yAt = (x) => W.y + (W.yprof ? W.yprof[Math.min(W.yprof.length - 1, Math.floor((x / half) * W.yprof.length * 0.999))] : 0) + Math.tan(dih) * x + (dO ? Math.tan(dO) * Math.max(0, x - dK) : 0);
  const leZ = (x) => W.z + rootC * 0.5 - leBack(x);
  const thAt = (x) => th * 1.25 * (1 - 0.45 * (x / half)) * (rt ? Math.pow(tipSc(x), 0.6) : 1);
  const sec = (x, sg, scale = 1, tw = 1) => ({ o: [sg * x, yAt(x), leZ(x)], c: chordAt(x) * scale, t: thAt(x) * tw, n: [0, 1, 0] });
  const hasTip = !W.rootOnly && tipFrom < n;
  const xTip = (tipFrom / n) * half;
  // sculpt: only as many panels as the planform really has breaks (root, crank, dihedral kink, tip group split, tip)
  const brk = new Set([0, half]);
  if (hasTip) brk.add(+xTip.toFixed(4));
  if (k) brk.add(+kx.toFixed(4));
  if (dO) brk.add(+dK.toFixed(4));
  if (W.ell || W.yprof) for (const f of (W.ell ? [0.3, 0.55, 0.78, 0.92] : [0.25, 0.5, 0.75])) brk.add(+(f * half).toFixed(4));
  if (rt) for (const f of [1 - rt, 1 - rt * 0.62, 1 - rt * 0.34, 1 - rt * 0.14]) brk.add(+(f * half).toFixed(4));
  const xs = [...brk].sort((p, q) => p - q);
  const ixTip = hasTip ? xs.indexOf(+xTip.toFixed(4)) : xs.length - 1;
  for (const sg of sgnList) {
    const mat = W.mat || ctx.base;
    const mk = (i0, i1, parent, m, scale = 1) => {
      const secs = [];
      for (let i = i0; i <= i1; i++) secs.push(sec(xs[i], sg, scale));
      loftSections(ctx, parent, m, secs, sg < 0, 8);
    };
    mk(0, ixTip, ctx.root, mat);
    if (hasTip) {
      const tp = sg > 0 ? ctx.wingLTip : ctx.wingRTip;
      mk(ixTip, xs.length - 1, tp, mat);
      if (!W.noMarks) {
        const xa = Math.max(xs[ixTip], half - Math.max(0.5, half * 0.07));
        const secs = [sec(xa, sg, 1.0, 1.04)];
        for (const xq of xs) if (xq > xa + 1e-3 && xq < half - 1e-3) secs.push(sec(xq, sg, 1.0, 1.04));
        secs.push(sec(half + 0.02, sg, 1.0, 1.04));
        loftSections(ctx, tp, ctx.teamMat, secs, sg < 0, 8);
      }
    }
  }
  const topAt = (x, u) => yAt(x) + NACA(u) * thAt(x) * 0.5;
  const botAt = (x, u) => yAt(x) - NACA(u) * thAt(x) * 0.5 * 0.7;
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * half, x1 = ((i + 1) / n) * half, xm = (x0 + x1) / 2;
    const c = chordAt(xm), zc = (zMid(x0) + zMid(x1)) / 2, yo = yAt(xm) - W.y;
    const thick = th * (1 - 0.42 * (xm / half));
    out.push({ xm, cm: c, zc, y: W.y + yo, len: x1 - x0, thick });
  }
  // national markings on the upper (and lower) surface
  if (!W.noMarks) {
    const xr = half * 0.42, cr = chordAt(xr), rr = Math.min(0.62, cr * 0.2, half * 0.12);
    for (const sg of sgnList) {
      const parent = (W.rootOnly || xr < xTip) ? ctx.root : (sg > 0 ? ctx.wingLTip : ctx.wingRTip);
      const zr = leZ(xr) - cr * 0.45;
      roundel(ctx, parent, ctx.def.nation, sg * xr, topAt(xr, 0.45) + 0.004, zr, rr, 1);
      if (W.markBottom !== false) roundel(ctx, parent, ctx.def.nation, sg * xr, botAt(xr, 0.45) - 0.004, zr, rr, -1);
    }
  }
  // control-surface lines: flaps / ailerons / slats / elevators (dark ribbons on the lofted surface)
  if (!W.noLines) {
    const isJ = ctx.spec.k === "j";
    const kind = W.ctrl ?? (W.noMarks ? "stab" : (isJ ? ((tipC / rootC < 0.22) ? "delta" : "jet") : "prop"));
    const lm = lineMat(ctx);
    const rootX = Math.max((ctx.fuseHalf ?? 0.5) + 0.08, half * 0.1);
    const par = (sg, xa, xb) => ((W.rootOnly || !hasTip || xb <= xTip + 1e-3) ? ctx.root : (xa >= xTip - 1e-3 ? (sg > 0 ? ctx.wingLTip : ctx.wingRTip) : null));
    const spanLine = (xa, xb, u, wd, dir) => {
      if (xb - xa < 0.1) return;
      const cuts = [xa];
      if (hasTip && xa < xTip - 1e-3 && xb > xTip + 1e-3) cuts.push(xTip);
      cuts.push(xb);
      for (let ci = 0; ci < cuts.length - 1; ci++) {
        const a = cuts[ci], b = cuts[ci + 1];
        const pts = [a]; for (const bx_ of xs) if (bx_ > a + 1e-3 && bx_ < b - 1e-3) pts.push(bx_); pts.push(b);
        for (const sg of sgnList) {
          const parent = par(sg, a, b); if (!parent) continue;
          const yf = (x) => (dir > 0 ? topAt(x, u) + 0.013 : botAt(x, u) - 0.013);
          const A = pts.map((x) => [sg * x, yf(x), leZ(x) - chordAt(x) * u]);
          const B = pts.map((x) => [sg * x, yf(x), leZ(x) - chordAt(x) * u - wd]);
          quadStrip(ctx, parent, lm, A, B);
        }
      }
    };
    const sepLine = (x, u0, u1, dir) => {
      for (const sg of sgnList) {
        const parent = par(sg, x, x + 0.05) || (sg > 0 ? ctx.wingLTip : ctx.wingRTip); if (!parent) continue;
        const yf = (u) => (dir > 0 ? topAt(x, u) + 0.013 : botAt(x, u) - 0.013);
        const A = [u0, u1].map((u) => [sg * x, yf(u), leZ(x) - chordAt(x) * u]);
        const B = [u0, u1].map((u) => [sg * (x + 0.05), yf(u), leZ(x + 0.05) - chordAt(x + 0.05) * u]);
        quadStrip(ctx, parent, lm, A, B);
      }
    };
    const hx = (f) => half * f;
    if (kind === "prop") {
      spanLine(rootX, hx(0.5), 0.74, 0.05, 1); spanLine(hx(0.53), hx(0.94), 0.76, 0.05, 1);
      spanLine(rootX, hx(0.94), 0.76, 0.05, -1);
      sepLine(hx(0.51), 0.74, 0.985, 1); sepLine(hx(0.94), 0.76, 0.985, 1);
      spanLine(hx(0.5), hx(0.92), 0.1, 0.035, 1);     // leading-edge panel seam
    } else if (kind === "jet") {
      spanLine(hx(0.18), hx(0.96), 0.1, 0.04, 1);      // slat
      spanLine(rootX, hx(0.5), 0.76, 0.05, 1); spanLine(hx(0.54), hx(0.93), 0.78, 0.05, 1);
      spanLine(rootX, hx(0.93), 0.78, 0.05, -1);
      sepLine(hx(0.52), 0.76, 0.985, 1); sepLine(hx(0.93), 0.78, 0.985, 1);
    } else if (kind === "delta") {
      spanLine(rootX, hx(0.94), 0.82, 0.05, 1); spanLine(rootX, hx(0.94), 0.82, 0.05, -1);
      sepLine(hx(0.5), 0.82, 0.985, 1); sepLine(hx(0.7), 0.82, 0.985, 1);
    } else if (kind === "stab") {
      spanLine(hx(0.05), hx(0.97), 0.7, 0.045, 1); spanLine(hx(0.05), hx(0.97), 0.7, 0.045, -1);
    }
  }
  if (!W.noInfo) ctx.wingInfo = { half, y: W.y, z: W.z, segs: out, root: rootC };
  return out;
}

// ------------------------------------------------------------------ canopy

// ------------------------------------------------------------------ tail surfaces
function buildTail(ctx, T, zTail, fuseAtTail) {
  const M = ctx.M;
  const hs = T.hs ?? 3.6, hc = T.hc ?? 1.1, hy = T.hy ?? 0.3;
  const hz = zTail + (T.hz ?? 0.9);
  const fin = T.fin ?? 1.5, fc = T.fc ?? 1.1;
  const kind = T.kind || "conv";
  const stabY = kind === "T" ? hy + fin * 0.95 : hy;
  if (hs > 0 && kind !== "vee") {
    buildWing(ctx, { span: hs, root: hc, tip: hc * (T.taper ?? 0.5), sweep: T.sw ?? 0.3, y: stabY, z: hz, th: 0.14, segs: 3, rootOnly: true, noMarks: true, noInfo: true, ell: !!T.hell, round: T.hround ?? 0, dih: T.hdih ?? 0 }, null);
    if (kind === "T") bx(ctx, ctx.tailFin, ctx.teamMat, 0.2, 0.1, 0.1, 0, stabY, hz);
  }
  const sweepFin = T.finSweep ?? -0.22;
  const fz0 = zTail + (T.fz ?? (T.hz ?? 0.9));   // fin z can differ from tailplane z (Shinden: canard + rear fin)
  const Lc = ctx.spec.L, isJ = ctx.spec.k === "j";
  const finH = Math.min(fin, Lc * (T.cap ?? (isJ ? 0.17 : 0.2)));
  const finC = Math.min(fc, Lc * (isJ ? 0.15 : 0.17));
  const fSw = T.fsw ?? (isJ ? 0.72 : (Lc > 12 ? 0.5 : 0.38));
  const fTaper = T.ftaper ?? (isJ ? 0.42 : 0.55);
  // swept, tapered vertical fin built from stacked slabs (no more square plates)
  const finBox = (x, y, rzTilt, h0) => {
    const rnd = T.round ?? 0;                       // rounded fin tip (Spitfire / Zero / P-47 / Wildcat…)
    const H = h0 * (finH / fin), n = rnd ? 8 : 5;
    const zTE = fz0 - 0.12 - finC * 0.5;
    const zLE0 = zTE + finC;
    const secs = [];
    for (let i = 0; i <= n; i++) {
      const hm = rnd ? (i <= 4 ? i / 4 * 0.74 : 0.74 + (i - 4) / (n - 4) * 0.26) : i / n;
      const rs = rnd && hm > 0.7 ? Math.sqrt(Math.max(0.05, 1 - 0.9 * Math.pow((hm - 0.7) / 0.3, 2) * rnd)) : 1;
      const c = lerp(finC, finC * fTaper, hm) * rs;
      const zLE = zLE0 - Math.tan(fSw) * hm * H - (rnd ? (lerp(finC, finC * fTaper, hm) - c) * 0.35 : 0);
      const px = x - Math.sin(rzTilt) * hm * H, py = y + Math.cos(rzTilt) * hm * H;
      secs.push({ o: [px, py, zLE], c, t: 0.2 * (1 - 0.4 * hm) + 0.04, n: [Math.cos(rzTilt), Math.sin(rzTilt), 0] });
    }
    const cut = rnd ? 5 : Math.floor(n * 0.78);
    loftSections(ctx, ctx.tailFin, ctx.accent, secs.slice(0, cut + 1), false, 8);
    loftSections(ctx, ctx.tailFin, ctx.teamMat, secs.slice(cut), false, 8);
    // rudder hinge line on both faces
    const lm = lineMat(ctx), hu = 0.68;
    for (const sd of [1, -1]) {
      const A = [], B = [];
      for (let i = 0; i <= secs.length - 2; i++) {
        const q = secs[i], off = sd * (q.t * NACA(hu) * 0.5 + 0.014);
        A.push([q.o[0] + q.n[0] * off, q.o[1] + q.n[1] * off, q.o[2] - q.c * hu]);
        B.push([q.o[0] + q.n[0] * off, q.o[1] + q.n[1] * off, q.o[2] - q.c * hu - 0.05]);
      }
      quadStrip(ctx, ctx.tailFin, lm, A, B);
    }
  };
  if (kind === "twin" || kind === "twinc") {
    const fx = (hs || 3) * 0.5 * (T.fx ?? 0.78);
    const tilt = T.finTilt ?? (kind === "twinc" ? 0.26 : 0);
    for (const sg of sgnList) {
      finBox(sg * fx, hy - 0.05, -sg * tilt, fin);
      if (kind === "twin") bx(ctx, ctx.tailFin, ctx.base, 0.2, 0.14, hc * 0.7, sg * fx, hy, hz);
    }
  } else if (kind === "vee") {
    const vs = T.vs ?? 0.7;
    for (const sg of sgnList) {
      bx(ctx, ctx.tailFin, ctx.accent, 0.2, fin * 1.5, fc, sg * (fin * 0.55), hy + fin * 0.62, hz - 0.1, sweepFin, 0, -sg * vs);
      bx(ctx, ctx.tailFin, ctx.teamMat, 0.22, fin * 0.4, fc * 0.5, sg * (fin * 0.88), hy + fin * 1.04, hz - 0.3, sweepFin, 0, -sg * vs);
    }
  } else if (kind === "cross") {         // cruciform: top fin + smaller ventral fin (Do 335, Shinden)
    finBox(0, hy - 0.05, 0, fin);
    finBox(0, hy - 0.05, Math.PI, fin * (T.vent ?? 0.72));
  } else if (kind === "none") {
    // tailless / flying wing
  } else if (kind === "triple") {
    finBox(0, hy - 0.1, 0, fin);
    for (const sg of sgnList) finBox(sg * hs * 0.38, hy - 0.05, 0, fin * 0.85);
  } else {
    finBox(0, hy - 0.05 + (T.finY ?? 0), 0, fin);
    if (T.fillet) sculptPod(ctx, ctx.root, ctx.base, 0, hy + 0.12, hz - 0.3, hz + T.fillet * 2.6, 0.2, T.fillet * 0.9, { nose: 0.5, tail: 0.1 });
  }
}

// ------------------------------------------------------------------ landing gear

// ------------------------------------------------------------------ extras (small recognisable details)
function buildExtras(ctx, S, geo) {
  const M = ctx.M;
  const { zTail, zNose, L, at } = geo;
  const wi = ctx.wingInfo;
  const xAt = (frac) => (wi ? wi.half * frac : 2);
  const segAt = (frac) => (wi ? wi.segs[Math.min(wi.segs.length - 1, Math.floor(frac * wi.segs.length))] : { y: 0, zc: 0, cm: 2 });
  const wyAt = (frac) => segAt(frac).y;
  const wzAt = (frac) => segAt(frac).zc;
  const wcAt = (frac) => segAt(frac).cm;
  const dark = M.MAT_DARK_STEEL;
  const rad = M.MAT_RADIATOR;
  const belly = (t) => { const f = at(t); return f.y - f.h * 0.5; };
  const top = (t) => { const f = at(t); return f.y + f.h * 0.5; };
  for (const e of (S.ex || [])) {
    const name = Array.isArray(e) ? e[0] : e, arg = Array.isArray(e) ? e[1] : null;
    switch (name) {
      case "belly_scoop": {       // P-51 style radiator scoop under the rear of the wing
        const t = 0.44, z = zTail + L * t, by = belly(t);
        sculptPod(ctx, ctx.root, ctx.base, 0, by - 0.05, z - 1.0, z + 0.9, 0.74, 0.62, { nose: 0.2, tail: 0.5, exp: 2.6 });
        ellipsoid(ctx, ctx.root, rad, 0.52, 0.34, 0.12, 0, by - 0.08, z + 0.88, 0, 10);
        break; }
      case "chin_rad": {          // chin radiator / oil cooler under the engine (Hurricane, P-40, Bf 109, Fw 190D…)
        const t = 0.84, f = at(t), z = zTail + L * 0.88, a = arg || {};
        const w = (a.w ?? 0.6) * f.w, hh = a.h ?? 0.5, ln = a.len ?? 1.35;
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y - f.h * 0.5 - hh * 0.2, z - ln * 0.5, z + ln * 0.5, w, hh, { nose: 0.25, tail: 0.5, exp: 2.6 });
        ellipsoid(ctx, ctx.root, rad, w * 0.8, hh * 0.65, 0.1, 0, f.y - f.h * 0.5 - hh * 0.2, z + ln * 0.5 - 0.02, 0, 10);
        break; }
      case "wing_rad": {          // Spitfire-style radiators under each wing (left big/right smaller)
        const x = xAt(0.28), y = wyAt(0.28) - 0.26, z = wzAt(0.28) - 0.05;
        sculptPod(ctx, ctx.root, ctx.base, x, y, z - 0.55, z + 0.6, 0.58, 0.4, { nose: 0.2, tail: 0.5 });
        ellipsoid(ctx, ctx.root, rad, 0.44, 0.28, 0.08, x, y, z + 0.58, 0, 8);
        sculptPod(ctx, ctx.root, ctx.base, -x, y, z - 0.5, z + 0.5, 0.5, 0.36, { nose: 0.2, tail: 0.5 });
        ellipsoid(ctx, ctx.root, rad, 0.38, 0.24, 0.08, -x, y, z + 0.48, 0, 8);
        break; }
      case "stacks": {            // exhaust stacks along the cowl (angled stubs)
        const f = at(0.84), z = zTail + L * 0.84;
        const n = arg || 3;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const zz = z + 0.2 - i * (n > 4 ? 0.17 : 0.3), x0 = sg * (f.w * 0.5 - 0.03), y0 = f.y + 0.04;
          cylBetween(ctx, ctx.root, M.MAT_EXHAUST, [x0, y0, zz + 0.08], [x0 + sg * 0.12, y0 - 0.02, zz - 0.12], 0.028, 6, 0.04);
        }
        break; }
      case "cowl_ring": {         // radial engine: "naca" = closed cowling with annular intake + cowl flaps; "open" = bare cylinders in a Townend ring
        const a = (arg && typeof arg === "object") ? arg : {};
        const open = (a.k ?? S.cowl ?? "naca") === "open";
        const f = at(1.0), zn = zTail + L;
        const rw = f.w * 0.5, rh = f.h * 0.5, ex = ctx.fuseExp || 2.3;
        const sp = (ang, g, sc = 1) => [rw * (g.w / f.w) * sc * Math.sign(Math.cos(ang)) * Math.pow(Math.abs(Math.cos(ang)), 2 / ex), g.y + rh * (g.h / f.h) * sc * Math.sign(Math.sin(ang)) * Math.pow(Math.abs(Math.sin(ang)), 2 / ex)];
        const lipW = open ? 1.0 : 1.05;
        sculptBody(ctx, ctx.root, ctx.base, [
          { z: zn - 0.42, w: f.w * 1.01, h: f.h * 1.01, y: f.y }, { z: zn - 0.12, w: f.w * lipW, h: f.h * lipW, y: f.y },
          { z: zn - 0.01, w: f.w * 0.93, h: f.h * 0.93, y: f.y }, { z: zn + 0.04, w: f.w * 0.7, h: f.h * 0.7, y: f.y }], { exp: 2.1, K: 22, N: 8 });
        if (open) {
          // crankcase + exposed cylinder pots
          const face = new THREE.Mesh(new THREE.CylinderGeometry(rw * 0.64, rw * 0.64, 0.03, 22), rad);
          face.rotation.x = Math.PI / 2; face.scale.set(1, 1, rh / rw); face.position.set(0, f.y, zn + 0.0); ctx.root.add(face);
          const nC = a.n ?? 9;
          for (let i = 0; i < nC; i++) {
            const ag = (i / nC) * TAU + 0.2, cx = Math.cos(ag), cy = Math.sin(ag);
            cylBetween(ctx, ctx.root, dark, [cx * rw * 0.3, f.y + cy * rh * 0.3, zn + 0.01], [cx * rw * 0.66, f.y + cy * rh * 0.66, zn + 0.03], 0.075 * Math.max(0.8, rw), 7, 0.06 * Math.max(0.8, rw));
          }
        } else {
          const face = new THREE.Mesh(new THREE.CylinderGeometry(rw * 0.78, rw * 0.78, 0.02, 22), rad);
          face.rotation.x = Math.PI / 2; face.scale.set(1, 1, rh / rw); face.position.set(0, f.y, zn + 0.045); ctx.root.add(face);
          // cowl flaps: proud segments of base colour with dark gaps showing through
          const nF = a.flaps ?? 16, zf = zn - 0.74, g = at(clamp((zf - zTail) / L, 0, 1));
          sculptBody(ctx, ctx.root, dark, [{ z: zf - 0.17, w: g.w * 0.992, h: g.h * 0.992, y: g.y }, { z: zf + 0.17, w: g.w * 0.992, h: g.h * 0.992, y: g.y }], { exp: ex, K: 28, N: 1 });
          for (let i = 0; i < nF; i++) {
            const ag = (i / nF) * TAU + 0.05, p0 = sp(ag, g, 1.004), p1 = sp(ag + 0.02, g, 1.004);
            const tx = p1[0] - p0[0], ty2 = p1[1] - p0[1], tl = Math.hypot(tx, ty2) || 1;
            const spacing = (Math.PI * (rw + rh) * (g.w / f.w + g.h / f.h) * 0.5) / nF;
            const nx = ty2 / tl, ny = -tx / tl;
            bx(ctx, ctx.root, ctx.base, spacing * 0.78, 0.04, 0.27, p0[0] + nx * 0.012, p0[1] + ny * 0.012, zf, 0, 0, Math.atan2(ty2, tx));
          }
        }
        break; }
      case "cowl_inline": {       // inline engine: twin gun troughs / bulges on the nose
        const big = arg && arg.big, f = at(0.92), z = zTail + L * 0.94;
        for (const sg of sgnList) ellipsoid(ctx, ctx.root, ctx.base, big ? 0.24 : 0.16, big ? 0.17 : 0.12, big ? 1.15 : 0.9, sg * f.w * (big ? 0.24 : 0.2), f.y + f.h * 0.5 - (big ? 0.0 : 0.02), z - 0.1, 0, 8);
        break; }
      case "nose_guns": {         // two small barrels over the nose
        for (const sg of sgnList) { const f = at(0.9); cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * 0.3, f.y + f.h * 0.5 - 0.04, zTail + L * 0.93], [sg * 0.3, f.y + f.h * 0.5 - 0.04, zTail + L * 0.93 + 0.42], 0.03, 6); }
        break; }
      case "wing_guns": {         // barrels poking from the wing leading edge
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const fx = 0.2 + i * 0.1, zl = wzAt(fx) + wcAt(fx) * 0.5 - 0.18;
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * xAt(fx), wyAt(fx), zl], [sg * xAt(fx), wyAt(fx), zl + 0.42], 0.03, 6);
        }
        break; }
      case "cannon_wing": {       // 20 mm cannon barrels + fairing bulges
        for (const sg of sgnList) for (const fx of [0.24, 0.4]) {
          const zl = wzAt(fx) + wcAt(fx) * 0.5 - 0.2;
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * xAt(fx), wyAt(fx) - 0.02, zl], [sg * xAt(fx), wyAt(fx) - 0.02, zl + 0.62], 0.05, 7);
          ellipsoid(ctx, ctx.root, ctx.base, 0.26, 0.17, 0.9, sg * xAt(fx), wyAt(fx) + 0.14, zl - 0.3, 0, 8);
        }
        break; }
      case "gun_bulges": {        // Bf 109G / Fw 190 wing gondola cannon bulges (under the wing)
        for (const sg of sgnList) {
          const fx = 0.34, zl = wzAt(fx);
          sculptPod(ctx, ctx.root, ctx.base, sg * xAt(fx), wyAt(fx) - 0.28, zl - 0.55, zl + 0.75, 0.34, 0.3, { nose: 0.25, tail: 0.4 });
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * xAt(fx), wyAt(fx) - 0.28, zl + 0.6], [sg * xAt(fx), wyAt(fx) - 0.28, zl + 1.15], 0.04, 6);
        }
        break; }
      case "drop_tank": {
        const f = at(0.5), z = zTail + L * 0.5, y = f.y - f.h * 0.5 - 0.34;
        sculptBody(ctx, ctx.root, ctx.accent, [{ z: z - 0.85, w: 0.1, h: 0.1, y }, { z: z - 0.5, w: 0.44, h: 0.44, y }, { z: z + 0.45, w: 0.48, h: 0.48, y }, { z: z + 0.85, w: 0.14, h: 0.14, y }], { exp: 2.0, K: 12, N: 10 });
        bx(ctx, ctx.root, dark, 0.06, 0.36, 0.6, 0, y + 0.3, z);
        break; }
      case "wing_tanks": {
        for (const sg of sgnList) {
          const x = sg * xAt(0.38), y = wyAt(0.38) - 0.4, z = wzAt(0.38) + 0.1;
          sculptBody(ctx, ctx.root, ctx.accent, [{ z: z - 0.75, w: 0.08, h: 0.08, y }, { z: z - 0.4, w: 0.4, h: 0.4, y, x }, { z: z + 0.4, w: 0.42, h: 0.42, y, x }, { z: z + 0.75, w: 0.1, h: 0.1, y, x }].map((q) => ({ ...q, x })), { exp: 2.0, K: 12, N: 8 });
          bx(ctx, ctx.root, dark, 0.06, 0.3, 0.5, x, y + 0.26, z);
        }
        break; }
      case "bomb_rack": {         // wing bomb racks with real bombs
        for (const sg of sgnList) {
          const x = sg * xAt(0.3), y = wyAt(0.3) - 0.4, z = wzAt(0.3);
          bx(ctx, ctx.root, dark, 0.06, 0.34, 0.5, x, y + 0.22, z);
          sculptBody(ctx, ctx.root, FLAT(ctx, "#4b5563"), [{ z: z - 0.5, w: 0.2, h: 0.2, y, x }, { z: z - 0.25, w: 0.3, h: 0.3, y, x }, { z: z + 0.25, w: 0.34, h: 0.34, y, x }, { z: z + 0.5, w: 0.1, h: 0.1, y, x }], { exp: 2.0, K: 10, N: 8 });
        }
        break; }
      case "rockets": {
        for (const sg of sgnList) for (const fx of [0.4, 0.55, 0.7]) {
          const x = sg * xAt(fx), y = wyAt(fx) - 0.22, z = wzAt(fx) + 0.1;
          cylBetween(ctx, ctx.root, M.MAT_WHITE, [x, y, z - 0.45], [x, y, z + 0.5], 0.05, 6, 0.035);
          bx(ctx, ctx.root, dark, 0.04, 0.18, 0.3, x, y + 0.1, z);
        }
        break; }
      case "turtle": {            // fairing behind a bubble canopy
        const f = at(0.62), z = zTail + L * 0.5;
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y + f.h * 0.5 + 0.06, z - 1.0, z + 0.9, f.w * 0.5, 0.34, { nose: 0.4, tail: 0.15 });
        break; }
      case "dorsal_fin": {
        const t = 0.18, z = zTail + L * t;
        sculptPod(ctx, ctx.root, ctx.base, 0, top(t) + 0.02, z - 1.0, z + 1.0, 0.16, 0.5, { nose: 0.5, tail: 0.1 });
        break; }
      case "hump": {              // Hurricane-style humpback
        const t = 0.55, f = at(t);
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y + f.h * 0.5 - 0.02, zTail + L * 0.52 - 1.4, zTail + L * 0.52 + 1.2, f.w * 0.82, 0.55, { nose: 0.4, tail: 0.2, exp: 2.4 });
        break; }
      case "dorsal_scoop": {      // P-39 engine air intake: mouth faces forward, fairing tapers into the spine
        const t = arg || 0.46, z = zTail + L * t, ty = top(t);
        sculptBody(ctx, ctx.root, ctx.base, [
          { z: z - 1.15, w: 0.08, h: 0.03, y: ty - 0.02 }, { z: z - 0.7, w: 0.26, h: 0.16, y: ty + 0.04 },
          { z: z - 0.1, w: 0.4, h: 0.3, y: ty + 0.11 }, { z: z + 0.36, w: 0.4, h: 0.32, y: ty + 0.12 }, { z: z + 0.44, w: 0.34, h: 0.27, y: ty + 0.11 }], { exp: 2.6, K: 14, N: 10 });
        sculptBody(ctx, ctx.root, rad, [{ z: z + 0.4, w: 0.28, h: 0.22, y: ty + 0.11 }, { z: z + 0.46, w: 0.28, h: 0.22, y: ty + 0.11 }], { exp: 2.6, K: 14, N: 1 });
        break; }
      case "root_scoops": {       // P-39/P-63 wing-root radiator scoops
        for (const sg of sgnList) {
          const x = sg * (at(0.5).w * 0.5 + 0.22), y = wyAt(0.1) - 0.05, z = wzAt(0.1) + 0.2;
          sculptPod(ctx, ctx.root, ctx.base, x, y, z - 0.6, z + 0.7, 0.4, 0.36, { nose: 0.25, tail: 0.5 });
          ellipsoid(ctx, ctx.root, rad, 0.3, 0.26, 0.08, x, y, z + 0.68, 0, 8);
        }
        break; }
      case "wires": {            // kingpost + bracing wires (P-26)
        const a = (arg && typeof arg === "object") ? arg : {};
        const t = a.t ?? 0.56, z = zTail + L * t, ty = top(t), kh = a.h ?? 0.4, kz = z - 0.35;
        cylBetween(ctx, ctx.root, dark, [0, ty - 0.02, kz + 0.12], [0, ty + kh, kz - 0.1], 0.03, 5);
        for (const sg of sgnList) for (const fx of (a.at || [0.55, 0.9])) {
          const x = sg * xAt(fx), y = wyAt(fx) + 0.12, zz = wzAt(fx);
          cylBetween(ctx, ctx.root, dark, [0, ty + kh, kz - 0.1], [x, y, zz], 0.011, 4);
          cylBetween(ctx, ctx.root, dark, [sg * 0.8, belly(t) - 0.04, z], [x, y - 0.14, zz], 0.011, 4);
        }
        break; }
      case "dive_cradle": {      // swing-arm bomb cradle under the fuselage (SBD / Ju 87 / D3A)
        const a = (arg && typeof arg === "object") ? arg : {};
        const t = a.t ?? 0.5, z = zTail + L * t, by = belly(t), r = a.r ?? 0.27, ln = a.len ?? 1.5, yb = by - 0.78;
        for (const sg of sgnList) cylBetween(ctx, ctx.root, dark, [sg * 0.1, by + 0.02, z - 0.1], [sg * (r + 0.2), yb + 0.06, z + 0.12], 0.032, 5);
        sculptBody(ctx, ctx.root, FLAT(ctx, "#4b5563"), [{ z: z - ln * 0.5, w: r * 0.5, h: r * 0.5, y: yb }, { z: z - ln * 0.28, w: r * 1.7, h: r * 1.7, y: yb }, { z: z + ln * 0.2, w: r * 2, h: r * 2, y: yb }, { z: z + ln * 0.5, w: r * 0.6, h: r * 0.6, y: yb }], { exp: 2.0, K: 12, N: 10 });
        for (const sg of sgnList) bx(ctx, ctx.root, dark, 0.03, 0.26, 0.3, sg * 0.1, yb + 0.1, z - ln * 0.4, 0, 0, sg * 0.5);
        break; }
      case "torpedo": {          // aerial torpedo slung under the fuselage
        const a = (arg && typeof arg === "object") ? arg : {};
        const t = a.t ?? 0.5, z = zTail + L * t, by = belly(t), ln = a.len ?? 3.3, r = a.r ?? 0.24, yb = by - 0.32;
        sculptBody(ctx, ctx.root, FLAT(ctx, "#59636e"), [{ z: z - ln * 0.5, w: r * 0.6, h: r * 0.6, y: yb }, { z: z - ln * 0.4, w: r * 1.8, h: r * 1.8, y: yb }, { z: z + ln * 0.32, w: r * 2, h: r * 2, y: yb }, { z: z + ln * 0.5, w: r * 0.7, h: r * 0.7, y: yb }], { exp: 2.0, K: 12, N: 10 });
        for (const sg of sgnList) bx(ctx, ctx.root, dark, 0.03, 0.5, 0.3, sg * 0.0, yb + 0.28, z, 0, 0, 0);
        bx(ctx, ctx.root, dark, 0.5, 0.03, 0.3, 0, yb, z - ln * 0.46);
        bx(ctx, ctx.root, dark, 0.03, 0.5, 0.3, 0, yb, z - ln * 0.46);
        break; }
      case "stab_struts": {       // braced tailplane (Bf 109 E)
        const T = S.tail || {}, hs = T.hs ?? 3.2, hy = T.hy ?? 0.3, hz = zTail + (T.hz ?? 0.8);
        for (const sg of sgnList) cylBetween(ctx, ctx.root, dark, [sg * 0.12, hy - 0.5, hz + 0.05], [sg * hs * 0.34, hy - 0.04, hz + 0.1], 0.02, 5);
        break; }
      case "tailhook": {
        cylBetween(ctx, ctx.root, dark, [0, belly(0.05) + 0.05, zTail + 0.9], [0, belly(0.05) - 0.12, zTail - 0.2], 0.035, 6);
        break; }
      case "pitot": {
        cylBetween(ctx, ctx.root, dark, [xAt(0.5), wyAt(0.5) - 0.02, wzAt(0.5) + wcAt(0.5) * 0.5 - 0.1], [xAt(0.5), wyAt(0.5) + 0.03, wzAt(0.5) + wcAt(0.5) * 0.5 + 0.55], 0.018, 5);
        break; }
      case "mast": {
        cylBetween(ctx, ctx.root, dark, [0, top(0.4) - 0.05, zTail + L * 0.38], [0, top(0.4) + 0.42, zTail + L * 0.38 - 0.05], 0.025, 5);
        break; }
      case "radar_bulge": {       // under-nose or wing radome (night fighters/bombers)
        const t = 0.5, f = at(t);
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y - f.h * 0.5 - 0.1, zTail + L * t - 0.8, zTail + L * t + 0.7, f.w * 0.7, 0.46, { nose: 0.4, tail: 0.3 });
        break; }
      case "antenna_array": {     // Bf 110 / Ju 88 nose Lichtenstein antennas
        const z = zNose + 0.1;
        for (const sx of [-0.3, 0.3]) for (const sy of [-0.15, 0.15]) cylBetween(ctx, ctx.root, dark, [sx, sy, z], [sx, sy, z + 0.7], 0.02, 5);
        break; }
      case "supercharger": {      // P-47 turbo duct under the fuselage + exhaust gate
        const t = 0.4, f = at(t), y = f.y - f.h * 0.5 + 0.02, z = zTail + L * 0.42;
        sculptPod(ctx, ctx.root, ctx.base, 0, y, z - 1.9, z + 1.6, 0.52, 0.4, { nose: 0.4, tail: 0.5, exp: 2.4 });
        bx(ctx, ctx.root, M.MAT_EXHAUST, 0.42, 0.06, 0.55, 0, y - 0.18, zTail + L * 0.14);
        break; }
      case "ventral_gun_pod": {
        const t = 0.58, f = at(t);
        sculptPod(ctx, ctx.root, dark, 0, f.y - f.h * 0.5 - 0.2, zTail + L * t - 0.6, zTail + L * t + 0.7, 0.46, 0.4, { nose: 0.3, tail: 0.4 });
        break; }
      default: break;
    }
  }
}

// ------------------------------------------------------------------ propeller aircraft
function buildProp(ctx, S) {
  const M = ctx.M, H = ctx.H;
  const L = S.L, zTail = -L * 0.55, zNose = zTail + L;
  const at = buildFuselage(ctx, S, zTail, L);
  const wingZ = zTail + L * (S.wingT ?? 0.52);
  const W = { span: 9.8, root: 2.4, tip: 1.2, th: 0.26, y: -0.18, round: S.bi ? 0 : 0.08, ...S.wing };
  W.z = wingZ + (S.wing?.dz ?? 0);
  const fAtWing = at(S.wingT ?? 0.52);
  if (S.wing && S.wing.y === undefined) W.y = fAtWing.y - fAtWing.h * 0.18;
  if (S.bi) buildBiplaneWings(ctx, S, W, fAtWing, wingZ);
  else buildWing(ctx, W, S);
  // wing root fillet
  if (!S.bi) for (const sg of sgnList) sculptPod(ctx, ctx.root, ctx.base, sg * Math.max(0.1, fAtWing.w * 0.5 - 0.05), W.y + 0.03, W.z - W.root * 0.5 + 0.25, W.z + W.root * 0.5 - 0.35, 0.6, Math.max(0.34, (W.th || 0.26) * 1.5), { nose: 0.25, tail: 0.3, exp: 2.6 });

  if (S.canopy) buildCanopy(ctx, S.canopy, at, zTail, L);
  buildTail(ctx, { hz: 0.8, round: 0.3, ...S.tail }, zTail, at(0.1));

  // engine(s)
  const eng = S.eng || { k: "nose" };
  if (eng.k === "nose") {
    const blades = S.prop?.n ?? 3, ps = S.prop?.s ?? 1.0;
    const pv = buildPropSculpt(ctx, S.prop?.dark ? M.MAT_DARK_STEEL : ctx.accent, 0, at(1).y, zNose + (S.prop?.dz ?? 0.02), blades, ps);
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.9).y + 0.1, zNose - 0.6));
  } else if (eng.k === "twin" || eng.k === "quad") {
    buildWingEngines(ctx, S, eng, wingZ, at);
  } else if (eng.k === "mid_push") {   // Do 335 / P-39 style rear or mid engine: prop at tail
    const pv = buildPropSculpt(ctx, ctx.accent, 0, at(0.02).y + 0.1, zTail - 0.3, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.2));
    if (eng.front) {
      const pv2 = buildPropSculpt(ctx, ctx.accent, 0, at(1).y, zNose + 0.02, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
      ctx.root.add(pv2); ctx.propPivots.push(pv2);
    }
  } else if (eng.k === "pusher") {
    const pv = buildPropSculpt(ctx, ctx.accent, 0, at(0.05).y, zTail - 0.2, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv); ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.3));
  }

  // guns from catalog (barrels at the exact firing positions)
  for (const off of (ctx.def.gunOffsets || [])) {
    const heavy = ctx.def.damage >= 36;
    const bl = heavy ? 1.05 : 0.72, bw = heavy ? 0.07 : 0.045;
    cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [off[0], off[1], off[2] - 0.2], [off[0], off[1], off[2] - 0.2 + bl], bw, 7);
  }

  buildExtras(ctx, S, { zTail, zNose, L, at });
  if (S.turrets) buildTurrets(ctx, S, at, zTail, L);
  if (S.glazedNose) buildGlazedNose(ctx, S, at, zNose);
  buildGear(ctx, S.gear || { k: "tail" }, wingZ, L, zTail, zNose);

  const wi = ctx.wingInfo || { half: 4.5, y: 0, z: wingZ };
  const fireOffsets = {
    wingL: new THREE.Vector3(wi.half * 0.45, wi.y + 0.12, wi.z),
    wingR: new THREE.Vector3(-wi.half * 0.45, wi.y + 0.12, wi.z),
    tail: new THREE.Vector3(0, 0.32, zTail + 0.5),
    engine: ctx.smoke
  };
  return finish(ctx, fireOffsets, !(S.bi || S.gear?.k === "spat" || S.gear?.k === "fixed"));
}

function buildBiplaneWings(ctx, S, W, fAtWing, wingZ) {
  const B = S.bi;
  const gap = B.gap ?? 1.35;
  const upper = { ...W, y: W.y + gap * 0.55, z: wingZ + (B.stagger ?? 0.25), span: W.span, root: W.root, tip: W.tip * 0.95, segs: 3 };
  const lower = { ...W, y: W.y - gap * 0.45, z: wingZ - (B.stagger ?? 0.25) * 0.5, span: W.span * (B.lowerSpan ?? 0.92), root: W.root * (B.lowerChord ?? 0.86), tip: W.tip * 0.8, segs: 3 };
  const infoU = buildWing(ctx, upper, S);
  const wiU = ctx.wingInfo;
  const infoL = buildWing(ctx, lower, S);
  const wiL = ctx.wingInfo;
  ctx.wingInfo = wiU;
  // interplane struts + cabane
  for (const sg of sgnList) {
    for (const fx of [0.46, 0.9]) {
      const x = sg * wiL.half * fx;
      bx(ctx, ctx.root, ctx.M.MAT_DARK_STEEL, 0.07, gap + 0.15, 0.1, x, (upper.y + lower.y) * 0.5, wingZ + 0.1, 0, 0, 0);
      bx(ctx, ctx.root, ctx.M.MAT_DARK_STEEL, 0.07, gap + 0.15, 0.1, x, (upper.y + lower.y) * 0.5, wingZ - 0.22, 0, 0, 0);
    }
    bx(ctx, ctx.root, ctx.M.MAT_DARK_STEEL, 0.06, gap * 0.9, 0.08, sg * 0.5, (upper.y + lower.y) * 0.5 + 0.1, wingZ + 0.1, 0, 0, sg * 0.45);
  }
  // flying / landing wires (X between the struts) + cabane wires to the fuselage
  {
    const wm = ctx.M.MAT_DARK_STEEL;
    for (const sg of sgnList) {
      const xa = sg * wiL.half * 0.46, xb = sg * wiL.half * 0.9, zA = wingZ + 0.1, zB = wingZ - 0.22;
      const yu = upper.y - 0.06, yl = lower.y + 0.06;
      for (const zz of [zA, zB]) {
        cylBetween(ctx, ctx.root, wm, [xa, yl, zz], [xb, yu, zz], 0.012, 4);
        cylBetween(ctx, ctx.root, wm, [xa, yu, zz], [xb, yl, zz], 0.012, 4);
      }
      cylBetween(ctx, ctx.root, wm, [sg * 0.45, (upper.y + lower.y) * 0.5 + 0.35, wingZ + 0.1], [xa, yl, zA], 0.012, 4);
      cylBetween(ctx, ctx.root, wm, [sg * 0.2, lower.y + 0.1, wingZ], [xa, yu, zA], 0.012, 4);
    }
  }
  if (B.tri) {
    const mid = { ...W, y: W.y + gap * 0.05, z: wingZ, span: W.span * 0.82, root: W.root * 0.8, tip: W.tip * 0.7, segs: 3 };
    buildWing(ctx, mid, S);
    ctx.wingInfo = wiU;
  }
}

function buildWingEngines(ctx, S, eng, wingZ, at) {
  const M = ctx.M, H = ctx.H;
  const wi = ctx.wingInfo;
  const xs = eng.x || (eng.k === "quad" ? [1.5, 3.2] : [2.4]);
  const wy = wi.y + (eng.dy ?? -0.12);
  const nl = eng.len ?? 3.0, nw = eng.w ?? 1.02, nh = eng.h ?? 1.0;
  for (const x of xs) for (const sg of sgnList) {
    const nz = wi.z + (eng.dz ?? 0.4);
    const zF = nz + nl * 0.5, zR = nz - nl * 0.5;
    const tailLen = eng.boom || eng.tail || 0;
    sculptPod(ctx, ctx.root, ctx.base, sg * x, wy, zR - (tailLen ? tailLen : nl * 0.2), zF, nw, nh, { nose: 0.12, tail: tailLen ? 0.55 : 0.5 });
    ellipsoid(ctx, ctx.root, ctx.accent, nw * 0.98, nh * 0.98, 0.7, sg * x, wy, zF - 0.1, 0, 14);
    ellipsoid(ctx, ctx.root, ctx.M.MAT_RADIATOR, nw * 0.5, nh * 0.5, 0.35, sg * x, wy, zF + 0.28, 0, 10);
    const pv = buildPropSculpt(ctx, ctx.accent, sg * x, wy, zF + 0.5, S.prop?.n ?? 3, S.prop?.s ?? 0.95);
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(sg * x, wy + 0.05, nz));
  }
}

// full-circle frame ring (glazing bars) made of slats
function frameRing(ctx, parent, mat, z, w, h, y, thick = 0.045, n = 16, x0 = 0) {
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU;
    const p0 = [x0 + Math.cos(a0) * w / 2, y + Math.sin(a0) * h / 2], p1 = [x0 + Math.cos(a1) * w / 2, y + Math.sin(a1) * h / 2];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    bx(ctx, parent, mat, Math.hypot(dx, dy) * 1.1, thick, 0.06, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, z, 0, 0, Math.atan2(dy, dx));
  }
}
function buildGlazedNose(ctx, S, at, zNose) {
  const M = ctx.M, G = S.glazedNose;
  const f = at(1);
  const w = G.w ?? f.w, h = G.h ?? f.h, len = G.len ?? 1.6, y = G.y ?? f.y;
  const z0 = zNose - 0.2;
  const tip = G.tip ?? 0.4;
  const st = [
    { z: z0, w: f.w * 0.98, h: f.h * 0.98, y: f.y },
    { z: z0 + len * 0.3, w: w * 0.96, h: h * 0.92, y: lerp(f.y, y, 0.4) },
    { z: z0 + len * 0.65, w: w * 0.78, h: h * 0.74, y: lerp(f.y, y, 0.8) },
    { z: z0 + len * 0.9, w: w * 0.46, h: h * 0.46, y },
    { z: z0 + len, w: w * tip, h: h * tip, y }
  ];
  sculptBody(ctx, ctx.root, M.MAT_GLASS, st, { exp: 2.2, K: 20, N: 14 });
  // glazing bars
  for (const t of [0.42, 0.78]) {
    const zz = z0 + len * t;
    const ww = crSample(st.map((s_) => [s_.z, s_.w]), zz), hh = crSample(st.map((s_) => [s_.z, s_.h]), zz), yy = crSample(st.map((s_) => [s_.z, s_.y]), zz);
    frameRing(ctx, ctx.root, ctx.base, zz, ww * 1.02, hh * 1.02, yy, 0.03, 14);
  }
  for (const a of [Math.PI * 0.5, 0, Math.PI]) {   // longitudinal bars (top, sides)
    const ww = st[1].w * 0.51, hh = st[1].h * 0.51;
    cylBetween(ctx, ctx.root, ctx.base, [Math.cos(a) * ww, st[1].y + Math.sin(a) * hh, z0], [Math.cos(a) * ww * 0.3, y + Math.sin(a) * hh * 0.3, z0 + len * 0.95], 0.025, 5);
  }
  // bombardier / gun
  ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.26, 0.28, 0.3, 0, y - h * 0.12, z0 + len * 0.45, 0, 8);
  if (G.gun !== false) cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [0.1, y - h * 0.05, z0 + len * 0.7], [0.1, y - h * 0.05, z0 + len + 0.35], 0.03, 6);
}

function buildTurrets(ctx, S, at, zTail, L) {
  const M = ctx.M, glass = M.MAT_GLASS, gun = M.MAT_GUN_BARREL;
  for (const t of S.turrets) {
    const kind = t[0], tt = t[1];
    const f = at(tt), z = zTail + tt * L;
    const topY = f.y + f.h * 0.5, botY = f.y - f.h * 0.5;
    if (kind === "dorsal") {         // Sperry-style top turret: base ring + glass dome + twin guns
      sculptBody(ctx, ctx.root, ctx.base, [{ z: z - 0.5, w: 0.7, h: 0.18, y: topY - 0.02 }, { z: z, w: 0.82, h: 0.22, y: topY + 0.03 }, { z: z + 0.5, w: 0.7, h: 0.18, y: topY - 0.02 }], { exp: 2.0, K: 14, N: 6 });
      ellipsoid(ctx, ctx.root, glass, 0.78, 0.7, 0.9, 0, topY + 0.3, z, 0, 14);
      frameRing(ctx, ctx.root, ctx.base, z, 0.8, 0.72, topY + 0.28, 0.035, 14);
      for (const sg of sgnList) cylBetween(ctx, ctx.root, gun, [sg * 0.12, topY + 0.38, z + 0.1], [sg * 0.12, topY + 0.42, z - 0.78], 0.035, 6);
    } else if (kind === "ball") {    // ball turret below the fuselage
      ellipsoid(ctx, ctx.root, M.MAT_DARK_STEEL, 0.9, 0.9, 0.9, 0, botY - 0.22, z, 0, 14);
      ellipsoid(ctx, ctx.root, glass, 0.4, 0.3, 0.3, 0, botY - 0.4, z + 0.28, 0, 8);
      for (const sg of sgnList) cylBetween(ctx, ctx.root, gun, [sg * 0.12, botY - 0.5, z], [sg * 0.12, botY - 0.86, z - 0.28], 0.035, 6);
    } else if (kind === "tail") {    // tail gunner cone with twin guns
      sculptPod(ctx, ctx.root, glass, 0, f.y + 0.02, z - 1.05, z + 0.25, Math.min(0.72, f.w * 1.1 + 0.1), Math.min(0.72, f.h + 0.2), { nose: 0.1, tail: 0.1, exp: 2.2 });
      frameRing(ctx, ctx.root, ctx.base, z - 0.5, 0.62, 0.62, f.y + 0.02, 0.035, 12);
      for (const sg of sgnList) cylBetween(ctx, ctx.root, gun, [sg * 0.12, f.y, z - 0.7], [sg * 0.12, f.y, z - 1.5], 0.035, 6);
    } else if (kind === "waist") {   // open waist gun windows
      for (const sg of sgnList) {
        bx(ctx, ctx.root, M.MAT_RADIATOR, 0.05, 0.42, 0.66, sg * (f.w * 0.5 - 0.01), f.y + 0.1, z);
        cylBetween(ctx, ctx.root, gun, [sg * (f.w * 0.5 - 0.05), f.y + 0.1, z + 0.1], [sg * (f.w * 0.5 + 0.22), f.y + 0.14, z + 0.45], 0.03, 6);
      }
    } else if (kind === "nose") {    // small nose turret
      ellipsoid(ctx, ctx.root, glass, 0.7, 0.6, 0.8, 0, f.y + 0.12, z, 0, 12);
      frameRing(ctx, ctx.root, ctx.base, z, 0.72, 0.62, f.y + 0.12, 0.035, 12);
      for (const sg of sgnList) cylBetween(ctx, ctx.root, gun, [sg * 0.1, f.y + 0.1, z + 0.3], [sg * 0.1, f.y + 0.1, z + 0.95], 0.03, 6);
    } else if (kind === "rear_gun") { // dive-bomber / light-bomber rear gunner position (glazed hood + flexible gun)
      sculptPod(ctx, ctx.root, glass, 0, topY + 0.1, z - 0.7, z + 0.55, f.w * 0.82, 0.5, { nose: 0.4, tail: 0.3, exp: 2.4 });
      frameRing(ctx, ctx.root, ctx.base, z, f.w * 0.84, 0.5, topY + 0.1, 0.04, 12);
      cylBetween(ctx, ctx.root, gun, [0, topY + 0.28, z - 0.2], [0, topY + 0.34, z - 1.0], 0.03, 6);
    }
  }
}

// ------------------------------------------------------------------ jets
function buildJet(ctx, S) {
  const M = ctx.M, H = ctx.H;
  const L = S.L, zTail = -L * 0.55, zNose = zTail + L;
  const at = buildFuselage(ctx, S, zTail, L);
  const wingZ = zTail + L * (S.wingT ?? 0.46);
  const W = { span: 10.5, root: 3.0, tip: 1.2, th: 0.24, y: 0, sweep: 0.5, segs: 4, ...S.wing };
  W.z = wingZ + (S.wing?.dz ?? 0);
  if (W.te !== undefined) W.z = zTail + W.te + (S.swing ? (S.swing.root ?? W.root) : W.root) * 0.5;
  const fW = at(S.wingT ?? 0.46);
  if (S.wing && S.wing.y === undefined) W.y = fW.y + (S.high ? fW.h * 0.2 : S.wing.low ? -fW.h * 0.3 : -fW.h * 0.05);
  if (S.flyingWing) { /* body is the wing */ }

  // swing wing: fixed glove (real planform) + pivoting outer panels
  if (S.swing) {
    const sw = S.swing;
    const half = W.span * 0.5;
    const innerHalf = sw.inner ?? (S.fw * 0.5 + 1.2);
    const R0 = sw.root ?? W.root, Ct = sw.pivotChord ?? W.root * 0.55, tipC = W.tip;
    const base = sw.base ?? 0.26;
    const gloveTan = (R0 - Ct) / innerHalf;
    buildWing(ctx, { span: innerHalf * 2, root: R0, tip: Ct, sweep: Math.atan(gloveTan), y: W.y, z: W.z, th: W.th * 1.05, segs: 3, rootOnly: true, noMarks: true, noInfo: true }, S);
    const teZ = W.z - R0 * 0.5;                  // glove trailing edge (straight)
    const pivZ = teZ + Ct * 0.65;                // pivot sits at 35% of the outer-panel root chord
    const pivL = new THREE.Group(), pivR = new THREE.Group();
    pivL.position.set(innerHalf, W.y, pivZ); pivR.position.set(-innerHalf, W.y, pivZ);
    ctx.root.add(pivL, pivR);
    pivL.add(ctx.wingLTip); pivR.add(ctx.wingRTip);
    pivL.rotation.y = base; pivR.rotation.y = -base;
    ctx.swing = { left: pivL, right: pivR, baseSweep: base, maxSweep: sw.max ?? 0.9, curSweep: base };
    const outer = half - innerHalf, nS = 5;
    for (const [grp, sg] of [[ctx.wingLTip, 1], [ctx.wingRTip, -1]]) {
      const lz = Ct * 0.35;
      const mk = (x, c, t) => ({ o: [sg * x, 0, lz], c, t, n: [0, 1, 0] });
      loftSections(ctx, grp, ctx.base, [mk(-0.12, Ct, W.th * 1.2), mk(outer - 0.55, lerp(Ct, tipC, 0.92), W.th * 0.78)], sg < 0, 8);
      loftSections(ctx, grp, ctx.teamMat, [mk(outer - 0.55, lerp(Ct, tipC, 0.92), W.th * 0.8), mk(outer, tipC, W.th * 0.62)], sg < 0, 8);
      roundel(ctx, grp, ctx.def.nation, sg * outer * 0.35, W.th * 0.3, Ct * 0.35 - lerp(Ct, tipC, 0.35) * 0.45, 0.42, 1);
    }
    ctx.wingInfo = { half, y: W.y, z: W.z, segs: [{ xm: innerHalf * 0.5, cm: R0, zc: W.z, y: W.y, len: 1, thick: W.th }, { xm: half * 0.6, cm: Ct, zc: pivZ - Ct * 0.15, y: W.y, len: 1, thick: W.th }], root: R0 };
  } else if (!S.flyingWing) {
    buildWing(ctx, W, S);
  } else {
    // pure flying wing (Ho 229): wide body + tapered wings
    buildWing(ctx, { ...W, th: 0.42 }, S);
    ctx.wingInfo = ctx.wingInfo;
  }

  // leading-edge root extension (F-16/F/A-18/Su-27 LERX/strakes)
  if (S.lerx) {
    const lw = S.lerx.w ?? 0.8, ll = S.lerx.len ?? 2.6, zLe = W.z + W.root * 0.5;
    for (const sg of sgnList) {
      const x0 = fW.w * 0.32, x1 = fW.w * 0.5 + lw;
      loftSections(ctx, ctx.root, ctx.base, [
        { o: [sg * x0, W.y + 0.05, zLe + ll], c: ll + W.root * 0.45, t: 0.2, n: [0, 1, 0], flat: 1 },
        { o: [sg * x1, W.y + 0.05, zLe - 0.1], c: 0.8, t: 0.12, n: [0, 1, 0], flat: 1 }], sg < 0, 8);
    }
  }
  if (S.canards) {
    const cz = zTail + L * (S.canards.t ?? 0.7);
    const cf = at(S.canards.t ?? 0.7);
    const cs = S.canards.span ?? 1.9, cc = S.canards.chord ?? 0.9, cy = cf.y + (S.canards.y ?? 0.15), cd = S.canards.dih ?? 0;
    for (const sg of sgnList) loftSections(ctx, ctx.root, ctx.base, [
      { o: [sg * cf.w * 0.4, cy, cz + cc * 0.5], c: cc, t: 0.14, n: [0, 1, 0] },
      { o: [sg * (cf.w * 0.5 + cs), cy + cd * cs, cz - cc * 0.1], c: cc * 0.5, t: 0.08, n: [0, 1, 0] }], sg < 0, 8);
  }

  // intakes
  buildIntakes(ctx, S, at, zTail, L, fW);

  // cockpit
  if (S.canopy) buildCanopy(ctx, S.canopy, at, zTail, L);

  // tail
  const tailT = { hz: 0.9, ...S.tail };
  buildTail(ctx, tailT, zTail, at(0.1));

  // engine(s) / nozzles / afterburner
  const useBlue = ctx.def.tier >= 9;
  const N = S.noz || { n: 1 };
  const nzY = N.y ?? at(0.02).y;
  const nzX = N.x ?? (N.n === 2 ? S.fw * 0.3 : 0);
  const abScale = N.s ?? (N.n === 2 ? 0.95 : 1.1);
  const bodyTailZ = zTail + 0.1;
  if (N.n === 0) {
    // rocket planes: no nozzle plume offset needed
  } else if (N.n === 1) {
    podRound(ctx, ctx.root, M.MAT_NOZZLE, N.w ?? 0.86, N.h ?? 0.86, 0.72, 0, nzY, zTail - 0.2);
    const ab = H.buildAfterburnerPlume(0, nzY, zTail - 0.46, useBlue, abScale);
    ctx.root.add(ab); ctx.ab.push(ab);
    ctx.smoke.push(new THREE.Vector3(0, nzY, zTail - 0.4));
  } else {
    for (const sg of sgnList) {
      podRound(ctx, ctx.root, M.MAT_NOZZLE, N.w ?? 0.7, N.h ?? 0.7, 0.68, sg * nzX, nzY, zTail - 0.24);
      const ab = H.buildAfterburnerPlume(sg * nzX, nzY, zTail - 0.5, useBlue, abScale);
      ctx.root.add(ab); ctx.ab.push(ab);
      ctx.smoke.push(new THREE.Vector3(sg * nzX, nzY, zTail - 0.45));
    }
    if (N.n === 4) {
      for (const sg of sgnList) {
        podRound(ctx, ctx.root, M.MAT_NOZZLE, 0.7, 0.7, 0.68, sg * (nzX + 1.0), nzY, zTail - 0.24);
        const ab = H.buildAfterburnerPlume(sg * (nzX + 1.0), nzY, zTail - 0.5, useBlue, abScale);
        ctx.root.add(ab); ctx.ab.push(ab);
        ctx.smoke.push(new THREE.Vector3(sg * (nzX + 1.0), nzY, zTail - 0.45));
      }
    }
  }
  // fuselage aft section for twin engines (separate tail booms look)
  if (S.twinTail) {
    for (const sg of sgnList) podBox(ctx, ctx.root, ctx.base, S.twinTail.w ?? 0.8, S.twinTail.h ?? 0.8, S.twinTail.len ?? 2.4, sg * (S.twinTail.x ?? nzX), nzY + 0.04, zTail + (S.twinTail.len ?? 2.4) * 0.5 - 0.1);
  }

  // underwing engine pods (Me 262, Meteor, Canberra, Il-28, Ar 234 …): lipped intake with centre bullet, bulged body, tail cone + nozzle
  if (S.pods) {
    for (const sg of sgnList) {
      const px = S.pods.x ?? 2.4, py = W.y + (S.pods.dy ?? -0.34), pz = W.z + (S.pods.dz ?? 0.2);
      const pl = S.pods.len ?? 2.6, pw = S.pods.w ?? 0.92, x = sg * px, zF = pz + pl * 0.5, zR = pz - pl * 0.5;
      sculptBody(ctx, ctx.root, ctx.base, [
        { z: zR - 0.06, w: pw * 0.46, h: pw * 0.46, y: py, x }, { z: zR + pl * 0.2, w: pw * 0.86, h: pw * 0.86, y: py, x },
        { z: pz, w: pw, h: pw, y: py, x }, { z: zF - 0.3, w: pw * 1.0, h: pw * 1.0, y: py, x },
        { z: zF - 0.07, w: pw * 1.07, h: pw * 1.07, y: py, x }, { z: zF, w: pw * 0.97, h: pw * 0.97, y: py, x }], { exp: 2.0, K: 22, N: 14 });
      const mouth = new THREE.Mesh(new THREE.CylinderGeometry(pw * 0.39, pw * 0.39, 0.03, 20), M.MAT_RADIATOR);
      mouth.rotation.x = Math.PI / 2; mouth.position.set(x, py, zF + 0.012); ctx.root.add(mouth);
      sculptBody(ctx, ctx.root, ctx.base, [{ z: zF - 0.04, w: pw * 0.3, h: pw * 0.3, y: py, x }, { z: zF + 0.14, w: pw * 0.2, h: pw * 0.2, y: py, x }, { z: zF + 0.3, w: 0.04, h: 0.04, y: py, x }], { exp: 2.0, K: 12, N: 6 });
      sculptBody(ctx, ctx.root, M.MAT_NOZZLE, [{ z: zR - 0.4, w: pw * 0.38, h: pw * 0.38, y: py, x }, { z: zR - 0.2, w: pw * 0.44, h: pw * 0.44, y: py, x }, { z: zR - 0.02, w: pw * 0.46, h: pw * 0.46, y: py, x }], { exp: 2.0, K: 16, N: 4 });
      if (S.pods.ab !== false) { const ab = H.buildAfterburnerPlume(x, py, zR - 0.55, false, 0.7); ctx.root.add(ab); ctx.ab.push(ab); }
      ctx.smoke.push(new THREE.Vector3(x, py, zR - 0.3));
    }
  }

  // guns / catalog barrels (jets: short muzzles — cannons are mostly internal)
  for (const off of (ctx.def.gunOffsets || [])) {
    const heavy = ctx.def.damage >= 36;
    cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [off[0], off[1], off[2] - 0.15], [off[0], off[1], off[2] - 0.15 + (S.gunLen ?? (heavy ? 0.42 : 0.3))], heavy ? 0.06 : 0.045, 7);
  }

  // jet extras
  buildJetExtras(ctx, S, at, zTail, zNose, L, W);

  // landing gear
  const gw = S.gear || {};
  const gxMain = gw.x ?? Math.max(1.5, S.fw * 0.9);
  buildGear(ctx, { k: "tri", x: gxMain, z: gw.z ?? (W.z - 0.3), y: gw.y ?? -1.0, nz: gw.nz ?? (zNose - 1.4), wh: 0.62 }, W.z, L, zTail, zNose);

  const vaporCone = H.buildVaporCone(S.heavy ? 1.45 : S.bomber ? 1.2 : 1.0);
  ctx.root.add(vaporCone.group);
  ctx.vapor = vaporCone;
  const wi = ctx.wingInfo || { half: 4.5, y: 0, z: W.z };
  const fireOffsets = {
    wingL: new THREE.Vector3(wi.half * 0.45, W.y + 0.12, W.z),
    wingR: new THREE.Vector3(-wi.half * 0.45, W.y + 0.12, W.z),
    tail: new THREE.Vector3(0, 0.45, zTail + 0.5),
    engine: ctx.smoke
  };
  return finish(ctx, fireOffsets, true);
}

// sculpted intake duct. Group origin = centre of the lip; the body runs back along -z and blends into the fuselage.
//  o: {x,y,z (lip), len, w, h, sg, exp, cant (roll, rad), rake (tilt of the mouth), yaw (sweep of the mouth), merge, inward, rearY, mat, dark}
function duct(ctx, o) {
  const M = ctx.M, sg = o.sg || 1, w = o.w, h = o.h, len = o.len, exp = o.exp ?? 3.0;
  const g = new THREE.Group();
  g.position.set(o.x, o.y, o.z);
  g.rotation.z = o.cant || 0;
  ctx.root.add(g);
  const mx = -sg * w * (o.inward ?? 0.3), ry = o.rearY ?? 0;
  sculptBody(ctx, g, o.mat || ctx.base, [
    { z: -len, w: w * (o.merge ?? 0.34), h: h * 0.82, y: ry, x: mx },
    { z: -len * 0.62, w: w * 0.84, h: h * 0.95, y: ry * 0.45, x: mx * 0.42 },
    { z: -0.16, w, h, y: 0, x: 0 },
    { z: 0, w: w * 0.97, h: h * 0.97, y: 0, x: 0 }
  ], { exp, K: 20, N: 10 });
  // dark mouth (slightly proud of the lip so the rim stays in base colour)
  const m = new THREE.Group();
  m.position.set(0, 0, 0.01); m.rotation.x = o.rake || 0; m.rotation.y = o.yaw || 0;
  g.add(m);
  sculptBody(ctx, m, o.dark || M.MAT_RADIATOR, [
    { z: 0, w: w * 0.78, h: h * 0.76, y: 0 }, { z: 0.035, w: w * 0.78, h: h * 0.76, y: 0 }
  ], { exp: exp + 0.3, K: 20, N: 1 });
  return g;
}

function buildIntakes(ctx, S, at, zTail, L, fW) {
  const M = ctx.M;
  const I = S.intake;
  if (!I) return;
  const kind = I.k;
  const t = I.t ?? 0.72, f = at(t), zc = zTail + t * L;
  const len = I.len ?? 2.4;
  const zl = zc + len * 0.5;                   // lip z for the intakes that were specified by centre
  if (kind === "nose") {
    // open nose intake: rounded lip + dark duct (MiG-15/F-86/Meteor/F-104/MiG-21 style)
    const fn = at(1.0), zn = zTail + L;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(fn.w * 0.36, fn.w * 0.36, 0.05, 20), M.MAT_RADIATOR);
    face.rotation.x = Math.PI / 2; face.scale.set(1, 1, fn.h / fn.w); face.position.set(0, fn.y, zn + 0.02); ctx.root.add(face);
    sculptBody(ctx, ctx.root, ctx.base, [{ z: zn - 0.18, w: fn.w * 0.98, h: fn.h * 0.98, y: fn.y }, { z: zn, w: fn.w * 0.9, h: fn.h * 0.9, y: fn.y }, { z: zn + 0.05, w: fn.w * 0.74, h: fn.h * 0.74, y: fn.y }], { exp: 2.1, K: 20, N: 6 });
    const face2 = new THREE.Mesh(new THREE.CylinderGeometry(fn.w * 0.34, fn.w * 0.34, 0.02, 20), M.MAT_RADIATOR);
    face2.rotation.x = Math.PI / 2; face2.scale.set(1, 1, fn.h / fn.w); face2.position.set(0, fn.y, zn + 0.075); ctx.root.add(face2);
    if (I.cone) sculptBody(ctx, ctx.root, ctx.base, [{ z: zn, w: fn.w * 0.3, h: fn.w * 0.3, y: fn.y }, { z: zn + 0.35, w: fn.w * 0.26, h: fn.w * 0.26, y: fn.y }, { z: zn + 0.9, w: 0.04, h: 0.04, y: fn.y }], { exp: 2.0, K: 12, N: 8 });   // shock cone (MiG-21)
    if (I.split) {                              // central splitter / bullet (MiG-9 style twin-barrel nose)
      sculptBody(ctx, ctx.root, ctx.base, [{ z: zn - 0.1, w: fn.w * 0.16, h: fn.h * 0.7, y: fn.y }, { z: zn + 0.06, w: fn.w * 0.12, h: fn.h * 0.66, y: fn.y }], { exp: 2.4, K: 12, N: 2 });
    }
  } else if (kind === "side") {  // F-4 / F-15 / MiG-25 / Tornado: rectangular side intakes (raked mouth)
    const iw = I.w ?? 0.82, ih = I.h ?? f.h * 0.78;
    for (const sg of sgnList) {
      duct(ctx, { x: sg * (f.w * 0.5 + iw * 0.3), y: f.y - 0.04, z: zl, len, w: iw, h: ih, sg, exp: 4.2, rake: I.ramp ? 0.16 : 0.08, yaw: -sg * 0.1, inward: 0.34 });
      if (I.ramp) {                                // F-4 / F-15 style angled ramp above the mouth
        const x = sg * (f.w * 0.5 + iw * 0.3);
        bx(ctx, ctx.root, ctx.base, iw * 0.92, 0.07, 0.8, x, f.y - 0.04 + ih * 0.5 + 0.035, zl - 0.4, 0.14);
      }
    }
  } else if (kind === "chin") {   // F-16 / MiG-29 chin: oval mouth under the nose, rear merges into the belly
    const w = f.w * (I.wMul ?? 0.74), h = 0.64;
    duct(ctx, { x: 0, y: f.y - f.h * 0.5 - 0.2, z: zl, len, w, h, sg: 1, exp: 2.7, rake: 0.1, inward: 0, rearY: h * 0.42, merge: 0.62 });
  } else if (kind === "cheek") {  // F/A-18 / Su-27 under-LERX D-shaped intakes
    const iw = I.w ?? 0.75;
    for (const sg of sgnList) duct(ctx, { x: sg * (f.w * 0.5 + iw * 0.3), y: f.y - f.h * 0.2, z: zl, len, w: iw, h: f.h * 0.72, sg, exp: 3.2, cant: sg * 0.13, rake: 0.14, yaw: -sg * 0.18, inward: 0.3 });
  } else if (kind === "wingroot") {  // Vampire / Hunter / G.91 / A-4: oval wing-root / fuselage-side intakes
    const iw = I.w ?? 0.6, lip = zc + 0.62, wi = ctx.wingInfo;
    for (const sg of sgnList) duct(ctx, { x: sg * (fW.w * 0.5 + iw * 0.22), y: fW.y + 0.06, z: lip, len: 1.7, w: iw, h: Math.min(fW.h * 0.7, 0.62), sg, exp: 2.4, rake: 0.1, yaw: -sg * 0.12, inward: 0.28 });
  } else if (kind === "dorsal") {  // buried dorsal scoop
    duct(ctx, { x: 0, y: f.y + f.h * 0.5 + 0.16, z: zl, len, w: f.w * 0.6, h: 0.5, sg: 1, exp: 2.8, inward: 0, rearY: -0.18, merge: 0.6 });
  } else if (kind === "diamond") { // F-22 / F-35 / J-20 / Su-57: canted, swept-lip intakes
    const iw = I.w ?? 0.7;
    for (const sg of sgnList) duct(ctx, { x: sg * (f.w * 0.5 + iw * 0.22), y: f.y - 0.05, z: zl, len, w: iw, h: f.h * 0.74, sg, exp: 3.6, cant: sg * 0.2, rake: 0.12, yaw: -sg * 0.4, inward: 0.26 });
  } else if (kind === "twin_belly") {   // Typhoon / Tornado under-fuselage twin intakes
    for (const sg of sgnList) duct(ctx, { x: sg * 0.44, y: f.y - f.h * 0.5 - 0.18, z: zl, len, w: 0.7, h: 0.62, sg, exp: 2.8, rake: 0.1, inward: 0, rearY: 0.26, merge: 0.7 });
  }
}

function buildJetExtras(ctx, S, at, zTail, zNose, L, W) {
  const M = ctx.M;
  const wi = ctx.wingInfo;
  const half = wi ? wi.half : 5;
  const dark = M.MAT_DARK_STEEL;
  const store = (kind, x, y, z, col) => {      // under-wing / belly store: kind tank | bomb | missile
    if (kind === "tank") {
      sculptBody(ctx, ctx.root, col || ctx.accent, [{ z: z - 0.95, w: 0.12, h: 0.12, y, x }, { z: z - 0.55, w: 0.44, h: 0.44, y, x }, { z: z + 0.5, w: 0.48, h: 0.48, y, x }, { z: z + 0.95, w: 0.14, h: 0.14, y, x }], { exp: 2.0, K: 12, N: 10 });
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) bx(ctx, ctx.root, dark, 0.04, 0.2, 0.3, x + Math.sin(a) * 0.22, y + Math.cos(a) * 0.22, z - 0.78, 0, 0, -a);
    } else if (kind === "bomb") {
      sculptBody(ctx, ctx.root, col || FLAT(ctx, "#4b5563"), [{ z: z - 0.5, w: 0.16, h: 0.16, y, x }, { z: z - 0.25, w: 0.3, h: 0.3, y, x }, { z: z + 0.25, w: 0.34, h: 0.34, y, x }, { z: z + 0.5, w: 0.1, h: 0.1, y, x }], { exp: 2.0, K: 10, N: 8 });
    } else {
      cylBetween(ctx, ctx.root, col || M.MAT_WHITE, [x, y, z - 0.7], [x, y, z + 0.75], 0.07, 8);
      for (const a of [0, Math.PI / 2]) { bx(ctx, ctx.root, dark, 0.03, 0.34, 0.26, x, y, z - 0.6, 0, 0, a); bx(ctx, ctx.root, dark, 0.03, 0.26, 0.2, x, y, z + 0.45, 0, 0, a); }
      ellipsoid(ctx, ctx.root, dark, 0.12, 0.12, 0.2, x, y, z + 0.8, 0, 8);
    }
  };
  for (const e of (S.ex || [])) {
    const name = Array.isArray(e) ? e[0] : e, arg = Array.isArray(e) ? e[1] : null;
    switch (name) {
      case "tip_tanks": {          // fixed tip tanks (F-84, Meteor, Sabre-late)
        for (const sg of sgnList) {
          const x = sg * (half + 0.12), y = W.y, z = W.z - 0.5;
          sculptBody(ctx, ctx.root, ctx.base, [{ z: z - 1.5, w: 0.1, h: 0.1, y, x }, { z: z - 0.9, w: 0.5, h: 0.5, y, x }, { z: z + 0.9, w: 0.62, h: 0.62, y, x }, { z: z + 1.6, w: 0.12, h: 0.12, y, x }], { exp: 2.0, K: 14, N: 12 });
          bx(ctx, ctx.root, ctx.accent, 0.64, 0.64, 0.5, x, y, z + 0.1);
        }
        break; }
      case "tip_rails": {          // wing-tip missile rails (F-16, F-18, F-5)
        for (const sg of sgnList) {
          const x = sg * (half + 0.1), y = W.y;
          cylBetween(ctx, ctx.root, M.MAT_WHITE, [x, y, W.z - 1.3], [x, y, W.z + 0.8], 0.065, 8);
          for (const a of [0, Math.PI / 2]) bx(ctx, ctx.root, dark, 0.03, 0.34, 0.22, x, y, W.z - 1.2, 0, 0, a);
          ellipsoid(ctx, ctx.root, dark, 0.12, 0.12, 0.22, x, y, W.z + 0.85, 0, 8);
        }
        break; }
      case "pylons": {             // under-wing stores
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const fx = 0.28 + i * 0.2, x = sg * half * fx, y = W.y - 0.62, z = W.z - fx * 0.8;
          sculptPod(ctx, ctx.root, ctx.base, x, W.y - 0.28, z - 0.5, z + 0.5, 0.12, 0.42, { nose: 0.3, tail: 0.6 });
          store(i % 2 ? "missile" : "tank", x, y, z, i % 2 ? null : undefined);
        }
        break; }
      case "bombs": {
        const n = arg || 3;
        for (const sg of sgnList) for (let i = 0; i < n; i++) store("bomb", sg * (0.45 + i * 0.4) * Math.min(1, half * 0.3), W.y - 0.55, W.z - 0.2 + (i % 2) * 0.4);
        break; }
      case "belly_tank": {
        const f = at(0.5);
        store("tank", 0, f.y - f.h * 0.5 - 0.4, zTail + L * 0.45);
        break; }
      case "probe": {              // refuelling probe: boom with a bend
        const f = at(0.82), x = f.w * 0.34, y0 = f.y + f.h * 0.5 + 0.05, z0 = zTail + L * 0.82;
        cylBetween(ctx, ctx.root, dark, [x, y0, z0 - 0.4], [x, y0 + 0.12, z0 + 0.4], 0.04, 6);
        cylBetween(ctx, ctx.root, dark, [x, y0 + 0.12, z0 + 0.4], [x, y0 + 0.12, z0 + 1.1], 0.03, 6);
        break; }
      case "pitot": {
        const f = at(1);
        cylBetween(ctx, ctx.root, dark, [0, f.y, zNose - 0.2], [0, f.y, zNose + 0.95], 0.022, 6, 0.012);
        break; }
      case "radome": {             // big nose radome (dark cap with a slight reveal line)
        const f = at(0.93);
        ellipsoid(ctx, ctx.root, M.MAT_STEALTH_GLASS, f.w * 0.78, f.h * 0.76, 1.1, 0, f.y, zTail + L * 0.96, 0, 14);
        break; }
      case "irst": {
        const f = at(0.88);
        ellipsoid(ctx, ctx.root, M.MAT_GLASS, 0.3, 0.3, 0.36, 0, f.y + f.h * 0.5 + 0.1, zTail + L * 0.9, 0, 10);
        break; }
      case "airbrake": {           // dorsal airbrake
        const f = at(0.4);
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y + f.h * 0.5 + 0.06, zTail + L * 0.38 - 0.8, zTail + L * 0.38 + 0.8, f.w * 0.5, 0.16, { nose: 0.3, tail: 0.4, exp: 3 });
        break; }
      case "spine": {              // dorsal spine
        const f = at(0.45), z = zTail + L * 0.36;
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y + f.h * 0.5 + 0.1, z - L * 0.2, z + L * 0.2, f.w * 0.55, 0.4, { nose: 0.4, tail: 0.3, exp: 2.6 });
        break; }
      case "boom_tail": {          // tail stinger
        sculptPod(ctx, ctx.root, ctx.base, 0, at(0.2).y + 0.1, zTail - 2.0, zTail + 0.1, 0.34, 0.34, { nose: 0.1, tail: 0.15 });
        break; }
      case "ventral_fins": {
        for (const sg of sgnList) loftSections(ctx, ctx.root, ctx.base, [
          { o: [sg * 0.7, at(0.1).y - 0.1, zTail + 1.6], c: 1.4, t: 0.12, n: [1, 0, 0] },
          { o: [sg * 0.95, at(0.1).y - 0.8, zTail + 1.2], c: 0.8, t: 0.08, n: [1, 0, 0] }], sg < 0, 6);
        break; }
      case "hook": {
        cylBetween(ctx, ctx.root, dark, [0, at(0.06).y - 0.05, zTail + 0.9], [0, at(0.06).y - 0.25, zTail - 0.1], 0.035, 6);
        break; }
      case "drag_chute": {
        sculptPod(ctx, ctx.root, dark, 0, at(0.1).y + 0.2, zTail - 0.5, zTail + 0.3, 0.34, 0.3, { nose: 0.3, tail: 0.7 });
        break; }
      case "gun_nose": {           // A-10 GAU-8 (7-barrel cluster) / Su-25 GSh-30-2 (twin barrels)
        const a = (arg && typeof arg === "object") ? arg : {};
        const gx0 = a.x ?? 0, gy0 = at(1).y + (a.y ?? -0.3), ext = a.ext ?? 0.3, back = a.len ?? 1.4;
        if ((a.n ?? 7) === 2) {
          for (const sd of sgnList) cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [gx0 + sd * 0.07, gy0, zNose - back], [gx0 + sd * 0.07, gy0, zNose + ext], 0.04, 8);
        } else {
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [gx0, gy0, zNose - back], [gx0, gy0, zNose + ext], 0.05, 8);
          for (let i = 0; i < 6; i++) { const ag = (i / 6) * TAU; cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [gx0 + Math.cos(ag) * 0.088, gy0 + Math.sin(ag) * 0.088, zNose - back], [gx0 + Math.cos(ag) * 0.088, gy0 + Math.sin(ag) * 0.088, zNose + ext], 0.036, 6); }
        }
        break; }
      case "fences": {             // boundary-layer fences on the upper wing (MiG-15/17/19, Su-7, Hunter…)
        if (!wi) break;
        const fr = Array.isArray(arg) ? arg : [0.5];
        for (const sg of sgnList) for (const f of fr) {
          const s = wi.segs[Math.min(wi.segs.length - 1, Math.floor(f * wi.segs.length))];
          const x = sg * wi.half * f, zl = s.zc + s.cm * 0.5, c = s.cm * 0.9, y0 = s.y + (s.thick || 0.2) * 0.3;
          loftSections(ctx, ctx.root, ctx.base, [
            { o: [x, y0, zl + 0.03], c, t: 0.05, n: [1, 0, 0] },
            { o: [x, y0 + 0.3, zl - 0.05], c: c * 0.82, t: 0.04, n: [1, 0, 0] }], sg < 0, 6);
        }
        break; }
      case "conformal": {
        for (const sg of sgnList) sculptPod(ctx, ctx.root, ctx.base, sg * (at(0.5).w * 0.5 + 0.2), at(0.5).y + at(0.5).h * 0.32, zTail + L * 0.4 - L * 0.14, zTail + L * 0.4 + L * 0.14, 0.4, 0.34, { nose: 0.3, tail: 0.5 });
        break; }
      case "pod_belly": {
        const f = at(0.55);
        sculptPod(ctx, ctx.root, dark, 0, f.y - f.h * 0.5 - 0.22, zTail + L * 0.5 - 0.75, zTail + L * 0.5 + 0.75, 0.3, 0.3, { nose: 0.3, tail: 0.4 });
        break; }
      case "bomb_bay_glass": {     // canberra / bombers glazed nose
        const f = at(1);
        sculptPod(ctx, ctx.root, M.MAT_GLASS, 0, f.y - 0.1, zNose - 0.4, zNose + 0.8, f.w * 0.9, f.h * 0.7, { nose: 0.5, tail: 0.9, exp: 2.2 });
        break; }
      case "tail_gun": {
        cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [0, at(0.02).y, zTail - 0.1], [0, at(0.02).y, zTail - 1.1], 0.05, 7);
        break; }
      default: break;
    }
  }
}

// ------------------------------------------------------------------ finish
function finish(ctx, fireOffsets, retractable) {
  ctx.root.add(ctx.gearGroup.parent ? new THREE.Group() : ctx.gearGroup);
  return {
    root: ctx.root,
    propPivots: ctx.propPivots,
    afterburnerMeshes: ctx.ab,
    vaporCone: ctx.vapor || null,
    swingPivots: ctx.swing,
    engineSmokeOffsets: ctx.smoke,
    fireOffsets,
    gearGroup: ctx.gearGroup,
    wingLTip: ctx.wingLTip,
    wingRTip: ctx.wingRTip,
    tailFin: ctx.tailFin,
    retractableGear: retractable
  };
}


// ------------------------------------------------------------------ P-38 style twin-boom layout
function buildP38(ctx, S) {
  const M = ctx.M, H = ctx.H;
  const P = { zT: -2.3, L: 6.7, fw: 1.3, fh: 1.5, ...S.pod };
  const zTail = P.zT, L = P.L, zNose = zTail + L;
  const podS = { fw: P.fw, fh: P.fh, prof: [[0, .16, .26, .1], [.2, .62, .74, .06], [.4, 1, 1, 0], [.68, 1, 1, 0], [.86, .78, .66, -.04], [1, .42, .4, -.07]] };
  const at = buildFuselage(ctx, podS, zTail, L);
  const nx = S.nx ?? 2.6;
  const WG = { span: 13.6, root: 3.3, tip: 1.5, sweep: 0.05, th: 0.3, y: -0.1, z: 0.9, segs: 6, ...S.wing };
  buildWing(ctx, WG, S);
  bx(ctx, ctx.root, ctx.base, P.fw * 1.1, 0.3, WG.root * 0.95, 0, WG.y + 0.02, WG.z + WG.root * 0.5 - WG.root * 0.5);
  buildCanopy(ctx, { style: "bubble", t: 0.56, len: 2.2, h: 0.7, spine: false, ...S.canopy }, at, zTail, L);
  // engine nacelles ahead of the wing, with radiators/cowl and props
  const ny = S.ny ?? -0.05, nl = S.nl ?? 4.6, nw = 1.05, nh = 1.15;
  const nrear = WG.z - WG.root * 0.5 + 0.6;       // nacelle rear end near wing trailing edge
  const nz = nrear + nl * 0.5, nfront = nrear + nl;
  const bz0 = nrear;                              // boom starts here
  const bEnd = S.boomEnd ?? -5.7;
  for (const sg of sgnList) {
    sculptPod(ctx, ctx.root, ctx.base, sg * nx, ny, nrear - 0.4, nfront, nw, nh, { nose: 0.14, tail: 0.55 });
    ellipsoid(ctx, ctx.root, ctx.accent, nw * 0.98, nh * 0.98, 0.8, sg * nx, ny, nfront - 0.1, 0, 14);
    ellipsoid(ctx, ctx.root, M.MAT_RADIATOR, nw * 0.5, nh * 0.5, 0.35, sg * nx, ny, nfront + 0.3, 0, 10);
    ellipsoid(ctx, ctx.root, ctx.base, 0.55, 0.36, 1.3, sg * nx, ny + nh * 0.5, nz + 0.1, 0, 10);
    const bl = bz0 - bEnd;
    sculptPod(ctx, ctx.root, ctx.base, sg * nx, ny + 0.12, bEnd, bz0, 0.62, 0.62, { nose: 0.1, tail: 0.5 });
    const pv = buildPropSculpt(ctx, ctx.accent, sg * nx, ny, nfront + 0.5, 3, 1.15);
    pv.rotation.z = 0;
    ctx.root.add(pv); ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(sg * nx, ny + 0.05, nz));
  }
  // twin fins at boom ends + stabilizer between them
  buildTail(ctx, { kind: "twin", hs: nx * 2, hc: 1.7, taper: 0.75, sw: 0.1, hy: ny + 0.62, hz: bEnd + 0.45 - zTail, fin: 2.0, fc: 1.6, fx: 1.0, fsw: 0.5, ftaper: 0.6, cap: 0.3, ...S.tail }, zTail, null);
  // nose armament
  const offs = (ctx.def.gunOffsets && ctx.def.gunOffsets.length) ? ctx.def.gunOffsets : [[0, 0.0, zNose], [0.2, -0.05, zNose], [-0.2, -0.05, zNose], [0.1, -0.12, zNose], [-0.1, -0.12, zNose]];
  for (const o of offs) bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.09, 0.09, 0.8, Math.max(-0.4, Math.min(0.4, o[0])), o[1], zNose + 0.25);
  buildGear(ctx, { k: "tri", x: nx, y: -1.25, z: nrear + 0.9, nz: zNose - 1.6, wh: 0.7 }, WG.z, L, zTail, zNose);
  const wi = ctx.wingInfo;
  const fireOffsets = {
    wingL: new THREE.Vector3(wi.half * 0.5, wi.y + 0.12, wi.z),
    wingR: new THREE.Vector3(-wi.half * 0.5, wi.y + 0.12, wi.z),
    tail: new THREE.Vector3(0, 0.4, bEnd + 0.6),
    engine: ctx.smoke
  };
  return finish(ctx, fireOffsets, true);
}

// ------------------------------------------------------------------ public API
export function specDims(id) {
  const spec = resolveSpec(id);
  if (!spec) return null;
  const L = spec.L;
  return { zBack: -L * 0.55, zFront: -L * 0.55 + L + 0.5 };
}

/**
 * H: helper bundle from clientWorld { addBox, getSolidMat, buildPropellerPivot, buildAfterburnerPlume, buildVaporCone, addWingInsignia, M:{materials} }
 * getMats(dims) -> { base, accent }
 */
export function buildAircraftFromSpec(H, def, team, getMats) {
  const spec = resolveSpec(def.id);
  if (!spec) return null;
  const mats = getMats(specDims(def.id));
  const ctx = makeCtx(H, def, team, mats, spec);
  return spec.k === "p38" ? buildP38(ctx, spec) : spec.k === "j" ? buildJet(ctx, spec) : buildProp(ctx, spec);
}
