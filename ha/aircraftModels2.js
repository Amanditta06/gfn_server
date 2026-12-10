// =========================================================================
// ha/aircraftModels2.js — HEAVY AIR data-driven SCULPTED (smooth lofted) aircraft builder (client only)
// One generic builder (props, twins, bombers, jets) driven by per-airframe specs (aircraftSpecs.js).
// Returns the exact same object shape as the legacy builders so the rest of the client is unchanged.
// =========================================================================
import * as THREE from "three";
import { MODEL_OF, SPECS, resolveSpec } from "./aircraftSpecs2.js";
import { hasAirbrake } from "./catalog.js";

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
    gearGroup: new THREE.Group(), gearLegs: []
  };
  root.add(ctx.wingLTip, ctx.wingRTip, ctx.tailFin);
  return ctx;
}

// ------------------------------------------------------------------ QA: label every mesh with the build step that created it (used by test/audit.mjs)
function tagNew(ctx, name) {
  const f = (m) => { if (m.isMesh && !m.userData.part) m.userData.part = name; };
  ctx.root.traverse(f); ctx.gearGroup.traverse(f);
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
// closed solids must wind counter-clockwise seen from OUTSIDE (three.js front faces). A negative signed volume means the loft came
// out inside-out (glass showing its far side, flipped lighting) -> reverse the triangles. Open ribbons / panels are left as built.
function orientOutward(pos, idx) {
  const nV = pos.length / 3, edges = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], k = a < b ? a * nV + b : b * nV + a;
    edges.set(k, (edges.get(k) || 0) + 1);
  }
  let open = 0; for (const c of edges.values()) if (c !== 2) open++;
  if (open > edges.size * 0.04) return false;
  let V = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    V += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (V >= 0) return false;
  for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  return true;
}
function meshFrom(ctx, parent, mat, pos, idx, crease = 0.62) {
  orientOutward(pos, idx);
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
  const ch = (key, d = 0) => st.map((s) => [s.z, s[key] ?? d]);
  const cw = ch("w"), cH = ch("h"), cy = ch("y"), cx = ch("x");
  // optional per-station section shape: eU / eD = squareness of the upper / lower half (1 = diamond, 2 = ellipse, 6 = flat slab with sharp chine), k = chine height as a fraction of the section height from the bottom
  const shaped = st.some((s) => s.eU !== undefined || s.eD !== undefined || s.k !== undefined);
  const cEU = ch("eU", exp), cED = ch("eD", opt.expB ?? exp), cK = ch("k", 0.5);
  const z0 = st[0].z, z1 = st[st.length - 1].z;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const z = z0 + (z1 - z0) * i / N;
    const w = Math.max(0.03, crSample(cw, z)) / 2, h = Math.max(0.03, crSample(cH, z)) / 2, y = crSample(cy, z), x = crSample(cx, z);
    const eU = shaped ? Math.max(1.05, crSample(cEU, z)) : exp, eD = shaped ? Math.max(1.05, crSample(cED, z)) : (opt.expB ?? exp);
    const kk = shaped ? clamp(crSample(cK, z), 0.08, 0.92) : 0.5;
    const yb = y - h, yc = yb + kk * 2 * h, hU = y + h - yc, hD = yc - yb;
    const ring = [];
    for (let k = 0; k < K; k++) {
      const a = (k / K) * TAU, c = Math.cos(a), sn = Math.sin(a);
      const up = sn >= 0, ex = 2 / (up ? eU : eD);
      const wk = sn > 0 && opt.topW ? lerp(1, opt.topW, Math.pow(sn, 0.8)) : 1;
      ring.push([x + w * wk * Math.sign(c) * Math.pow(Math.abs(c), ex), yc + (up ? hU : -hD) * Math.pow(Math.abs(sn), ex), z]);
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
  // boxy flat-roofed hood with near-vertical flanks and a steeply raked screen (Bf 109, Hurricane, Yak-1 ...)
  box109:         { hp: [[0, .05], [.06, .6], [.15, .94], [.3, 1], [.7, 1], [.86, .92], [.95, .55], [1, .1]], wp: [[0, .4], [.06, .84], [.2, 1], [.72, 1], [.9, .9], [1, .38]], ex: 5.2, fr: [0.22, 0.5, 0.76], spine: 0.8 },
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
  const glass = C.glass === "clear" ? M.MAT_GLASS : (style.startsWith("stealth") || C.glass === "stealth") ? M.MAT_STEALTH_GLASS : M.MAT_GLASS;
  if (style === "open") {
    // open cockpit: coaming + small windscreen + head
    sculptPod(ctx, ctx.root, ctx.base, 0, topY, z - 0.55, z + 0.5, f.w * 0.78, 0.2, { nose: 0.3, tail: 0.5, exp: 3 });
    bx(ctx, ctx.root, glass, f.w * 0.62, 0.34, 0.07, 0, topY + 0.22, z + 0.46, -0.45);
    bx(ctx, ctx.root, ctx.base, f.w * 0.66, 0.06, 0.07, 0, topY + 0.372, z + 0.4, -0.45);
    ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.3, 0.32, 0.32, 0, topY + 0.2, z - 0.08, 0, 10);
    if (C.rear) {
      sculptPod(ctx, ctx.root, ctx.base, 0, topY, z - 1.5, z - 0.62, f.w * 0.74, 0.2, { nose: 0.3, tail: 0.5, exp: 3 });
      ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.3, 0.32, 0.32, 0, topY + 0.2, z - 1.05, 0, 10);
    }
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
  if (style !== "twin_glaze") {
    const hy = topY + h * 0.26, hz = z - len * 0.06, ta = Math.max(0.16, hy - topY - 0.02);
    ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.26, 0.28, 0.28, 0, hy, hz, 0, 10);
    // shoulders / torso: seats the head on the fuselage so it does not hover inside the glass
    ellipsoid(ctx, ctx.root, FLAT(ctx, "#5b5240"), 0.38, ta * 2, 0.34, 0, topY - 0.02, hz - 0.05, 0, 10);
  }
}

// ------------------------------------------------------------------ anchoring helpers: everything that hangs on the airframe must really touch it
function fuseSec(ctx, z) {
  const f = ctx.fuseCh; if (!f || z < f.z0 || z > f.z1) return null;
  return { w: Math.max(0.03, crSample(f.w, z)), h: Math.max(0.03, crSample(f.h, z)), y: crSample(f.y, z) };
}
// is (x,y,z) inside the fuselage skin (shrunk by m)?
function inFuse(ctx, x, y, z, m = 0) {
  const s = fuseSec(ctx, z); if (!s) return false;
  const e = ctx.fuseExp || 2.3, o = ctx.fuseOpt || {}, dy = y - s.y;
  const ex = dy < 0 && o.expB ? o.expB : e, hw = s.w * 0.5 - m, hh = s.h * 0.5 - m;
  if (hw <= 0.01 || hh <= 0.01) return false;
  const wk = dy > 0 && o.topW ? lerp(1, o.topW, Math.pow(clamp(dy / hh, 0, 1), 0.8)) : 1;
  return Math.pow(Math.abs(x) / (hw * wk), ex) + Math.pow(Math.abs(dy) / hh, ex) <= 1;
}
// upper skin of the fuselage at (x, z): where something sitting on the top of the body (probe, antenna, IRST) must root
function fuseTopAt(ctx, x, z) {
  if (!ctx.fuseAt || !ctx.fuseZ) return null;
  const t = (z - ctx.fuseZ[0]) / ctx.fuseZ[1];
  if (t < 0.02 || t > 0.98) return null;
  const f = ctx.fuseAt(t), e = ctx.fuseExp || 2.3, r = Math.abs(x) / Math.max(0.05, f.w * 0.5);
  if (r >= 0.97) return null;
  return f.y + f.h * 0.5 * Math.pow(1 - Math.pow(r, e), 1 / e);
}
// walking back from zFrom: first z at which the line (x,y) is inside the fuselage skin (the surface the barrel / antenna / probe pokes out of)
function fuseFrontAt(ctx, x, y, zFrom, zTo, m = 0.03) {
  for (let z = zFrom; z >= zTo; z -= 0.04) if (inFuse(ctx, x, y, z, m)) return z;
  return null;
}
// point on the real wing surface: ax = |span coord|, u = chord fraction from the leading edge, v = 0 (lower skin) .. 1 (upper skin)
function wingPt(ctx, ax, u, v = 0.5) {
  const wf = ctx.wingFn; if (!wf) return null;
  const x = clamp(ax, 0, wf.half * 0.985), b = wf.bot(x, u), t = wf.top(x, u);
  return { x, y: lerp(b, t, v), z: wf.zAt(x, u), bot: b, top: t, le: wf.leZ(x), c: wf.chord(x) };
}

// catalog barrels (def.gunOffsets = where the bullets spawn). The visual barrel is rooted INSIDE the airframe and pokes out of the
// wing leading edge / nose surface near that spot - never floating in front of a tapered nose or beside a thin wing.
const GUN_EX_WING = ["wing_guns", "cannon_wing", "gun_bulges"], GUN_EX_NOSE = ["nose_guns", "gun_nose", "ventral_gun_pod", "cowl_inline"];
function buildCatalogGuns(ctx, S, zTail, zNose, L, jet) {
  const offs = ctx.def.gunOffsets || [];
  if (!offs.length || S.guns === "none") return;
  if (jet && S.guns !== "nose" && (ctx.def.tier ?? 1) >= 7) return;       // modern jets: cannon is internal, no barrel sticks out of the skin
  const M = ctx.M, names = new Set((S.ex || []).map((e) => (Array.isArray(e) ? e[0] : e)));
  const hasWing = GUN_EX_WING.some((n) => names.has(n)), hasNose = GUN_EX_NOSE.some((n) => names.has(n));
  const heavy = ctx.def.damage >= 36, r = heavy ? 0.045 : 0.03;
  const fh = ctx.fuseHalf ?? 0.5;
  for (const off of offs) {
    const ox = off[0], oy = off[1], sg = ox < 0 ? -1 : 1, ax = Math.abs(ox);
    const wingType = ax > fh * 1.25 + 0.15 && !!ctx.wingFn;
    if (wingType ? hasWing : hasNose) continue;
    if (wingType) {
      const a = Math.min(ax, ctx.wingFn.half * 0.9);
      const p0 = wingPt(ctx, a, 0.1, 0.5), pL = wingPt(ctx, a, 0.0, 0.5);
      cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * p0.x, p0.y, p0.z], [sg * p0.x, pL.y, pL.z + (heavy ? 0.55 : 0.34)], r, 7);
    } else {
      const sec = fuseSec(ctx, zNose - 0.6) || { w: 1, h: 1, y: 0 };
      const x = Math.min(ax, sec.w * 0.34), y = clamp(oy, sec.y - sec.h * 0.28, sec.y + sec.h * 0.4);
      let zF = fuseFrontAt(ctx, x, y, zNose + 0.02, zTail + L * 0.6, 0.04);
      if (zF === null) continue;
      cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * x, y, zF - 0.32], [sg * x, y, zF + (jet ? (heavy ? 0.3 : 0.2) : (heavy ? 0.45 : 0.3))], r, 7);
    }
  }
}

// stores (tanks / bombs / rockets / missiles) hang from a pylon that is rooted in the structure above them (wing skin or fuselage belly)
const STORE_R = { tank: 0.24, bomb: 0.17, missile: 0.075, rocket: 0.05 };
function storeShape(ctx, kind, x, y, z, o = {}) {
  const M = ctx.M, dark = M.MAT_DARK_STEEL, col = o.col, R = o.R ?? STORE_R[kind] ?? 0.1, k = R / (STORE_R[kind] ?? R);
  if (kind === "tank") {
    const hl = (o.len ?? 1.9) / 2;
    sculptBody(ctx, ctx.root, col || ctx.accent, [{ z: z - hl, w: 0.12 * k, h: 0.12 * k, y, x }, { z: z - hl * 0.58, w: 0.44 * k, h: 0.44 * k, y, x }, { z: z + hl * 0.52, w: 0.48 * k, h: 0.48 * k, y, x }, { z: z + hl, w: 0.14 * k, h: 0.14 * k, y, x }], { exp: 2.0, K: 12, N: 10 });
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) bx(ctx, ctx.root, dark, 0.04, 0.2 * k, 0.3, x + Math.sin(a) * 0.22 * k, y + Math.cos(a) * 0.22 * k, z - hl * 0.82, 0, 0, -a);
  } else if (kind === "bomb") {
    const hl = (o.len ?? 1.0) / 2;
    sculptBody(ctx, ctx.root, col || FLAT(ctx, "#4b5563"), [{ z: z - hl, w: 0.16 * k, h: 0.16 * k, y, x }, { z: z - hl * 0.5, w: 0.3 * k, h: 0.3 * k, y, x }, { z: z + hl * 0.5, w: 0.34 * k, h: 0.34 * k, y, x }, { z: z + hl, w: 0.1 * k, h: 0.1 * k, y, x }], { exp: 2.0, K: 10, N: 8 });
  } else if (kind === "rocket") {
    cylBetween(ctx, ctx.root, col || M.MAT_WHITE, [x, y, z - 0.45], [x, y, z + 0.5], 0.05, 6, 0.035);
  } else {
    cylBetween(ctx, ctx.root, col || M.MAT_WHITE, [x, y, z - 0.7], [x, y, z + 0.75], 0.07, 8);
    for (const a of [0, Math.PI / 2]) { bx(ctx, ctx.root, dark, 0.03, 0.34, 0.26, x, y, z - 0.6, 0, 0, a); bx(ctx, ctx.root, dark, 0.03, 0.26, 0.2, x, y, z + 0.45, 0, 0, a); }
    ellipsoid(ctx, ctx.root, dark, 0.12, 0.12, 0.2, x, y, z + 0.8, 0, 8);
  }
}
function hangStore(ctx, kind, x, z, o = {}) {
  const sy = structUnder(ctx, x, z); if (sy === null) return false;
  const R = o.R ?? STORE_R[kind] ?? 0.1;
  const gap = o.gap ?? (kind === "missile" || kind === "rocket" ? 0.1 : 0.16);
  const yc = sy - gap - R, yTop = sy + 0.07, yLow = yc + R * 0.55;
  sculptPod(ctx, ctx.root, ctx.base, x, (yTop + yLow) / 2, z - 0.5, z + 0.5, 0.1, yTop - yLow, { nose: 0.3, tail: 0.6 });   // pylon: from inside the skin down into the store
  storeShape(ctx, kind, x, yc, z, o);
  return true;
}
function hangStoreAt(ctx, kind, x, z, o = {}) {
  if (hangStore(ctx, kind, x, z, o)) return true;
  const wf = ctx.wingFn;
  if (wf && Math.abs(x) < wf.half * 0.95) return hangStore(ctx, kind, x, wf.zAt(Math.abs(x), 0.45), o);
  return false;
}

// ------------------------------------------------------------------ landing gear v2 (cylinders, real wheels, doors)
// lowest underside of the airframe directly above (x, z): wing planform first, then the fuselage belly — landing legs hang from it
function structUnder(ctx, x, z) {
  const ax = Math.abs(x); let best = null;
  const wf = ctx.wingFn;
  if (wf && ax <= wf.half * 0.97) {
    const zl = wf.leZ(ax), c = wf.chord(ax), u = (zl - z) / Math.max(c, 0.05);
    if (u > 0.1 && u < 0.9) best = wf.bot(ax, clamp(u, 0.25, 0.75));
  }
  if (ctx.fuseAt && ctx.fuseZ) {
    const t = (z - ctx.fuseZ[0]) / ctx.fuseZ[1];
    if (t >= 0.02 && t <= 0.98) {
      const f = ctx.fuseAt(t), e = ctx.fuseExp || 2.3, r = ax / Math.max(0.05, f.w * 0.5);
      if (r < 0.9) { const yb = f.y - f.h * 0.5 * Math.pow(1 - Math.pow(r, e), 1 / e); best = best === null ? yb : Math.min(best, yb); }
    }
  }
  return best;
}
function structUnderNear(ctx, x, z) {
  for (let k = 0; k <= 14; k++) { const y = structUnder(ctx, x, z - k * 0.25); if (y !== null) return y; }
  return null;
}
// find a main-gear station (x, z, y of the structure above) that really has airframe above it: try the asked one, then the chord centre, then walk inboard
function mainGearSpot(ctx, gx, gz) {
  let ty = structUnder(ctx, gx, gz);
  if (ty !== null) return { x: gx, z: gz, ty };
  const wf = ctx.wingFn;
  for (let k = 0; k <= 16; k++) {
    const x = Math.max(0.2, gx - k * 0.2);
    const zc = wf && x <= wf.half * 0.95 ? wf.zAt(x, 0.5) : gz;
    for (const z of [gz, zc]) { const y = structUnder(ctx, x, z); if (y !== null) return { x, z, ty: y }; }
  }
  return { x: gx, z: gz, ty: null };
}
// each gear leg (strut + wheel + door) lives in its own pivot group whose origin is the strut top: the client folds it by rotating the
// pivot and tucks it away by shrinking it uniformly (no more squashing the whole gear); a wing-mounted leg also goes with a broken wing
function legPivot(ctx, name, px, py, pz, info) {
  const pivot = new THREE.Group(); pivot.name = name; pivot.position.set(px, py, pz);
  const inner = new THREE.Group(); inner.position.set(-px, -py, -pz);
  pivot.add(inner); ctx.gearGroup.add(pivot);
  pivot.userData.leg = info; ctx.gearLegs.push(pivot);
  return inner;
}
function buildGear(ctx, G, zWing, L, zTail, zNose) {
  const M = ctx.M, gg = ctx.gearGroup;
  const kind = G.k || "tail";
  const gx0 = G.x ?? 1.2, gz0 = G.z ?? zWing + 0.4, gy = G.y ?? -1.1;
  const d = G.wh ?? 0.66;
  const steel = M.MAT_DARK_STEEL, chrome = FLAT(ctx, "#a9b1bb", 40);
  const wy = gy - 0.34 - (d - 0.66) * 0.5;               // wheel centre (ground contact stays where the original gear touched)
  const spot = mainGearSpot(ctx, gx0, gz0);
  const gx = spot.x, gz = spot.z;
  const topY = Math.max(wy + 0.5, (spot.ty ?? (gy + 0.55)) + 0.12);   // leg top is buried inside the wing / belly it hangs from
  const mainLeg = (P, sg, x, z, fork) => {
    const mid = (topY + wy) * 0.5 + 0.1;
    cylBetween(ctx, P, steel, [sg * x, topY, z], [sg * x, mid, z], 0.085, 8);
    cylBetween(ctx, P, chrome, [sg * x, mid, z], [sg * x, wy + 0.05, z], 0.055, 8);
    cylBetween(ctx, P, steel, [sg * x, topY - 0.12, z - 0.14], [sg * x, mid - 0.04, z + 0.12], 0.03, 5);   // torque link
    if (fork) { for (const sd of sgnList) bx(ctx, P, steel, 0.04, d * 0.62, 0.07, sg * x + sd * 0.17, wy + 0.06, z); }
  };
  const door = (P, sg, x, z, w, rz) => {                 // outer gear door: rides on the leg, spans most of its length
    const h = clamp((topY - wy) * 0.62, 0.3, 0.9);
    bx(ctx, P, ctx.base, 0.04, h, w, sg * (x + 0.17), (topY + wy) * 0.5 + 0.1, z, 0, 0, sg * rz);
  };
  // fold description read by the client: axis/dir/ang of the pivot rotation, wing = torn off with a broken wing, fixed = never folds
  const fixedGear = kind === "fixed" || kind === "spat";
  const jetGear = ctx.spec && ctx.spec.k === "j";
  const legInfo = (lk, sg, gxLeg) => {
    const o = { kind: lk, side: sg, fixed: fixedGear, wing: lk === "main" && !G.fuse && Math.abs(gxLeg) > (ctx.fuseHalf ?? 0.5) + 0.12, axis: "x", dir: 1, ang: 1.45 };
    if (lk === "main") {
      const r = G.ret || "in";        // in / out (roll toward / away from the centre-line) | back / fwd (swing along the fuselage)
      if (r === "in" || r === "out") { o.axis = "z"; o.dir = (r === "in" ? -sg : sg); o.ang = 1.5; } else { o.axis = "x"; o.dir = r === "fwd" ? -1 : 1; o.ang = 1.45; }
    } else if (lk === "nose") { o.axis = "x"; o.dir = (G.nret === "fwd") ? -1 : 1; o.ang = 1.5; }
    else { o.axis = "x"; o.dir = -1; o.ang = 1.35; }       // tail wheel folds forward into the fuselage
    return o;
  };
  if (kind === "tri") {
    const nz = G.nz ?? zNose - 1.2;
    const nty = structUnderNear(ctx, 0, nz), nTop = Math.max(wy + 0.45, (nty ?? (gy + 0.45)) + 0.12);
    const nMid = (nTop + wy) * 0.5;
    const NP = legPivot(ctx, "gearN", 0, nTop, nz, legInfo("nose", 0, 0));
    cylBetween(ctx, NP, steel, [0, nTop, nz], [0, nMid + 0.05, nz], 0.07, 8);
    cylBetween(ctx, NP, chrome, [0, nMid + 0.05, nz], [0, wy + 0.02, nz], 0.05, 8);
    wheelMesh(ctx, NP, 0, wy + 0.02, nz, d * 0.78, 0.22);
    bx(ctx, NP, ctx.base, 0.04, clamp((nTop - wy) * 0.6, 0.3, 0.7), 0.36, 0.075, nMid + 0.12, nz - 0.05);
    for (const sg of sgnList) {
      const P = legPivot(ctx, sg > 0 ? "gearL" : "gearR", sg * gx, topY, gz, legInfo("main", sg, gx));
      mainLeg(P, sg, gx, gz, true);
      wheelMesh(ctx, P, sg * gx, wy, gz, d, 0.28);
      door(P, sg, gx, gz, 0.4, 0.08);
    }
    if (G.out) {   // wing outriggers (Harrier): slim fairing pod under each wing + a small wheel on a short strut that folds aft into it
      const ox = G.out.x, od = d * (G.out.d ?? 0.66), gnd = gy - 0.01 - d;            // ground plane the main wheels touch
      const owy = gnd + od / 2;
      for (const sg of sgnList) {
        const oz = G.out.z ?? gz, oty = structUnder(ctx, sg * ox, oz);
        if (oty === null) continue;
        const wf = ctx.wingFn, ax = Math.abs(ox);
        const zA = wf ? wf.zAt(ax, 0.16) : oz - 0.8, zB = wf ? wf.zAt(ax, 1.0) - (G.out.aft ?? 0.9) : oz + 0.8;
        const pw = G.out.w ?? 0.34, py = oty - pw * 0.42;
        sculptBody(ctx, ctx.root, ctx.base, [
          { z: zB - 0.02, w: pw * 0.18, h: pw * 0.2, y: py + 0.02, x: sg * ox }, { z: zB + 0.22, w: pw * 0.62, h: pw * 0.66, y: py, x: sg * ox },
          { z: (zA + zB) / 2, w: pw, h: pw, y: py, x: sg * ox }, { z: zA + 0.3, w: pw * 0.9, h: pw * 0.9, y: py + 0.02, x: sg * ox },
          { z: zA, w: pw * 0.4, h: pw * 0.4, y: py + 0.06, x: sg * ox }], { exp: 2.1, K: 16, N: 10 });
        const topO = py - pw * 0.25;
        const P = legPivot(ctx, sg > 0 ? "gearOL" : "gearOR", sg * ox, topO, oz, { kind: "main", side: sg, fixed: false, wing: true, axis: "x", dir: 1, ang: 1.5 });
        cylBetween(ctx, P, steel, [sg * ox, topO, oz], [sg * ox, owy + 0.04, oz], 0.045, 7);
        wheelMesh(ctx, P, sg * ox, owy, oz, od, 0.14);
      }
    }
    if (G.tailw) {   // tail bumper wheel under the tail boom (Harrier)
      const tz = G.tailw.z ?? zTail + 1.6, tf = ctx.fuseAt ? ctx.fuseAt(clamp((tz - zTail) / L, 0, 1)) : { y: 0, h: 0.4 }, tb = tf.y - tf.h * 0.5;
      const TP = legPivot(ctx, "gearT", 0, tb + 0.06, tz, legInfo("tail", 0, 0));
      cylBetween(ctx, TP, steel, [0, tb + 0.06, tz], [0, tb - (G.tailw.h ?? 0.34), tz], 0.04, 6);
      wheelMesh(ctx, TP, 0, tb - (G.tailw.h ?? 0.34) - 0.06, tz, 0.26, 0.12);
    }
  } else if (kind === "fixed" || kind === "spat") {
    for (const sg of sgnList) {
      const gg = legPivot(ctx, sg > 0 ? "gearL" : "gearR", sg * gx, topY, gz, legInfo("main", sg, gx));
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
        // open struts: V from the fuselage belly + axle
        const ax = sg * (gx + 0.15), fy = (structUnder(ctx, 0.3, gz) ?? (gy + 0.4)) + 0.1;
        cylBetween(ctx, gg, steel, [sg * 0.3, fy, gz - 0.28], [ax, wy, gz], 0.05, 6);
        cylBetween(ctx, gg, steel, [sg * 0.3, fy, gz + 0.28], [ax, wy, gz], 0.05, 6);
        cylBetween(ctx, gg, steel, [sg * Math.min(gx * 0.9, 0.9), (structUnder(ctx, Math.min(gx * 0.9, 0.9), gz) ?? fy) + 0.1, gz], [ax, wy + 0.04, gz], 0.045, 6);
        wheelMesh(ctx, gg, ax, wy, gz, d * 1.0, 0.2);
      }
    }
    const tz = zTail + 0.35, tf = ctx.fuseAt ? ctx.fuseAt(clamp((tz - zTail) / L, 0, 1)) : { y: 0, h: 0.4 }, tb = tf.y - tf.h * 0.5;
    const TP = legPivot(ctx, "gearT", 0, tb + 0.05, tz, legInfo("tail", 0, 0));
    cylBetween(ctx, TP, steel, [0, tb + 0.05, tz], [0, tb - 0.28, tz], 0.04, 6);
    wheelMesh(ctx, TP, 0, tb - 0.33, tz, 0.26, 0.12);
  } else {   // tail-dragger
    for (const sg of sgnList) {
      const P = legPivot(ctx, sg > 0 ? "gearL" : "gearR", sg * gx, topY, gz, legInfo("main", sg, gx));
      mainLeg(P, sg, gx, gz, true);
      wheelMesh(ctx, P, sg * gx, wy - 0.02, gz, d, 0.26);
      door(P, sg, gx, gz, 0.36, 0.06);
    }
    const tz = zTail + 0.45, tf = ctx.fuseAt ? ctx.fuseAt(clamp((tz - zTail) / L, 0, 1)) : { y: 0, h: 0.4 }, tb = tf.y - tf.h * 0.5;
    const TP = legPivot(ctx, "gearT", 0, tb + 0.05, tz, legInfo("tail", 0, 0));
    cylBetween(ctx, TP, steel, [0, tb + 0.05, tz], [0, tb - 0.3, tz], 0.045, 6);
    wheelMesh(ctx, TP, 0, tb - 0.36, tz, 0.3, 0.14);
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
  const sts = st.map((a) => {
    const o = { z: zTail + a[0] * L, w: fw * a[1], h: fh * a[2], y: fh * a[3] * flip };
    if (a.length > 4 && a[4] !== undefined) o.eU = a[4];
    if (a.length > 5 && a[5] !== undefined) o.eD = a[5];
    if (a.length > 6 && a[6] !== undefined) o.k = a[6];
    return o;
  });
  const isJet = ctx.spec.k === "j";
  if (!S.keepTail) { sts[0].w *= isJet ? 0.4 : 0.5; sts[0].h *= isJet ? 0.4 : 0.5; }
  {   // ogive nose closure (few extra rings only where the surface really curves)
    const n = sts.length, la = sts[n - 1], pv = sts[n - 2];
    const noseInt = ctx.spec.intake && ctx.spec.intake.k === "nose";
    const c = S.noseLen ?? (noseInt ? Math.min(0.22, 0.6 * (la.z - pv.z)) : Math.min((isJet ? 0.9 : 0.5) * Math.max(la.w, la.h) + (isJet ? 0.3 : 0), 0.6 * (la.z - pv.z)));
    const zn = la.z; la.z -= c;
    if (noseInt) sts.push({ z: zn - c * 0.4, w: la.w * 1.0, h: la.h * 1.0, y: la.y }, { z: zn, w: la.w * 0.9, h: la.h * 0.9, y: la.y });
    else sts.push({ z: zn - c * 0.4, w: la.w * 0.82, h: la.h * 0.82, y: la.y }, { z: zn - c * 0.1, w: la.w * (isJet ? 0.45 : 0.72), h: la.h * (isJet ? 0.45 : 0.72), y: la.y }, { z: zn, w: la.w * (isJet ? 0.12 : 0.5), h: la.h * (isJet ? 0.12 : 0.5), y: la.y });
  }
  const stealth = String(ctx.spec.canopy?.style || "").startsWith("stealth");
  const expF = S.exp ?? (stealth ? 4.6 : isJet ? 3.3 : 2.3);
  ctx.fuseExp = expF;
  const fMesh = sculptBody(ctx, ctx.root, ctx.base, sts, { exp: expF, expB: S.expB, topW: S.topW, K: 24, N: Math.max(14, st.length * 3) });
  fMesh.name = "fuselage";
  {   // station tables kept for anchoring queries (guns, pylons, antennas must start INSIDE the skin)
    const ch = (k) => sts.map((q) => [q.z, q[k] ?? 0]);
    ctx.fuseCh = { w: ch("w"), h: ch("h"), y: ch("y"), z0: sts[0].z, z1: sts[sts.length - 1].z };
    ctx.fuseOpt = { expB: S.expB, topW: S.topW };
  }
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
  // the loft is ruled between the section stations, so surface queries must interpolate linearly between them (the exact functions
  // curve away from the skin on rounded tips and leave ribbons hovering)
  const lin = (fn) => (x) => {
    let i = 0; while (i < xs.length - 2 && x > xs[i + 1]) i++;
    const a = xs[i], b = xs[i + 1], f = b > a ? clamp((x - a) / (b - a), 0, 1) : 0;
    return lerp(fn(a), fn(b), f);
  };
  const yL = lin(yAt), thL = lin(thAt), leL = lin(leZ), chL = lin(chordAt);
  const topAt = (x, u) => yL(x) + NACA(u) * thL(x) * 0.5;
  const botAt = (x, u) => yL(x) - NACA(u) * thL(x) * 0.5 * 0.7;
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
        const us = Array.from({ length: 7 }, (_, i) => u0 + ((u1 - u0) * i) / 6);
        const A = us.map((u) => [sg * x, yf(u), leL(x) - chL(x) * u]);
        const B = us.map((u) => [sg * (x + 0.05), yf(u), leL(x + 0.05) - chL(x + 0.05) * u]);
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
  if (!W.noInfo || W.keepFn) {
    // exact wing surface queries (x = |span coordinate|, u = chord fraction from the leading edge) so that gear / pylons / tanks / guns can be anchored to it
    ctx.wingFn = { half, root: rootC, tip: tipC, y: yAt, leZ, chord: chordAt, th: thAt, bot: botAt, top: topAt, zAt: (x, u) => leZ(x) - chordAt(x) * u };
  }
  return out;
}

// ------------------------------------------------------------------ canopy

// ------------------------------------------------------------------ tail surfaces
function buildTail(ctx, T, zTail, fuseAtTail) {
  const M = ctx.M;
  const hs = T.hs ?? 3.6, hc = T.hc ?? 1.1, hy = T.hy ?? 0.3;
  const fin = T.fin ?? 1.5, fc = T.fc ?? 1.1;
  const kind = T.kind || "conv";
  const Lc = ctx.spec.L, isJ = ctx.spec.k === "j";
  const finH = Math.min(fin, Lc * (T.cap ?? (isJ ? 0.17 : 0.2)));
  const finC = Math.min(fc, Lc * (T.ccap ?? (isJ ? 0.15 : 0.17)));
  const fSw = T.fsw ?? (isJ ? 0.72 : (Lc > 12 ? 0.5 : 0.38));
  const fTaper = T.ftaper ?? (isJ ? 0.42 : 0.55);
  const sweepFin = T.finSweep ?? -0.22;
  const fz0 = zTail + (T.fz ?? (T.hz ?? 0.9));   // fin z can differ from tailplane z (Shinden: canard + rear fin)
  const stabY = kind === "T" ? hy + finH * 0.95 : hy;
  let hz = zTail + (T.hz ?? 0.9);
  if (kind === "T") {   // T-tail: the tailplane sits on the TOP of the swept fin, centred on the fin-tip chord (otherwise it hovers aft of it)
    const zLEt = fz0 - 0.12 - finC * 0.5 + finC - Math.tan(fSw) * finH;
    hz = zLEt - finC * fTaper * 0.5 + hc * 0.1;
  }
  if (hs > 0 && kind !== "vee") {
    buildWing(ctx, { span: hs, root: hc, tip: hc * (T.taper ?? 0.5), sweep: T.sw ?? 0.3, y: stabY, z: hz, th: 0.14, segs: 3, rootOnly: true, noMarks: true, noInfo: true, ell: !!T.hell, round: T.hround ?? 0, dih: T.hdih ?? 0 }, null);
    if (kind === "T") bx(ctx, ctx.tailFin, ctx.teamMat, 0.2, 0.1, 0.1, 0, stabY, hz);
  }
  if (hs > 0 && (kind === "twin" || kind === "twinc") && !ctx.finSupport) {
    // no centre-line fin to carry the tailplane: if it hovers above (or below) the tapering rear body, a pedestal of the fuselage joins them
    const sec = fuseSec(ctx, clamp(hz, zTail + 0.1, zTail + 4));
    if (sec) {
      const top = sec.y + sec.h * 0.5, bot = sec.y - sec.h * 0.5;
      let y0 = null, y1 = null;
      if (stabY - 0.09 > top - 0.03) { y0 = top - 0.14; y1 = stabY + 0.06; }
      else if (stabY + 0.09 < bot + 0.03) { y0 = stabY - 0.06; y1 = bot + 0.14; }
      if (y0 !== null) sculptPod(ctx, ctx.root, ctx.base, 0, (y0 + y1) / 2, hz - hc * 0.45, hz + hc * 0.5, clamp(sec.w * 0.7, 0.28, 0.7), y1 - y0, { nose: 0.3, tail: 0.5, exp: 2.4 });
    }
  }
  // swept, tapered vertical fin built from stacked slabs (no more square plates)
  const finBox = (x, y, rzTilt, h0) => {
    const rnd = T.round ?? 0;                       // rounded fin tip (Spitfire / Zero / P-47 / Wildcat…)
    let H = h0 * (finH / fin);
    const n = rnd ? 8 : 5;
    {   // the fin root must stand ON something: sink it into the fuselage (or tail boom) below, keeping the fin tip where it was
      const zq = clamp(fz0 - 0.12, zTail + 0.15, zTail + 3.0);
      let yTop = null, hw = 0;
      if (ctx.finSupport) yTop = ctx.finSupport(x, zq);
      else {
        const sec = fuseSec(ctx, zq);
        if (sec) {
          hw = sec.w * 0.5;
          if (hs <= 0 && Math.abs(x) > hw * 0.8) x = Math.sign(x) * hw * 0.8;      // no tailplane to stand on: the fin sits on the body itself
          const r = Math.abs(x) / hw, e = ctx.fuseExp || 2.3;
          if (r < 0.98) yTop = sec.y + sec.h * 0.5 * Math.pow(Math.max(0, 1 - Math.pow(r, e)), 1 / e);
        }
      }
      if (yTop !== null && y > yTop - 0.08) { H += (y - (yTop - 0.08)); y = yTop - 0.08; }
    }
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
    let fx = (hs || 3) * 0.5 * (T.fx ?? 0.78);
    if (!(hs > 0) && !ctx.finSupport) { const sec = fuseSec(ctx, clamp(fz0 - 0.12, zTail + 0.15, zTail + 3.0)); if (sec) fx = Math.min(fx, sec.w * 0.4); }   // no tailplane: fins stand on the body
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
  const wf = ctx.wingFn, halfW = wf ? wf.half : 4.5;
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
        const wp = wingPt(ctx, halfW * 0.28, 0.5);
        if (!wp) break;
        const x = wp.x, y = wp.bot - 0.1, z = wp.z - 0.05;          // pod top is buried 0.1 into the lower skin
        sculptPod(ctx, ctx.root, ctx.base, x, y, z - 0.55, z + 0.6, 0.58, 0.4, { nose: 0.2, tail: 0.5 });
        ellipsoid(ctx, ctx.root, rad, 0.44, 0.28, 0.08, x, y, z + 0.58, 0, 8);
        sculptPod(ctx, ctx.root, ctx.base, -x, y, z - 0.5, z + 0.5, 0.5, 0.36, { nose: 0.2, tail: 0.5 });
        ellipsoid(ctx, ctx.root, rad, 0.38, 0.24, 0.08, -x, y, z + 0.48, 0, 8);
        break; }
      case "wing_bulges": {       // Bf 109 G wheel-well blisters on the upper wing skin
        const wq = wingPt(ctx, halfW * 0.2, 0.36, 1);
        if (!wq) break;
        for (const sg of sgnList) ellipsoid(ctx, ctx.root, ctx.base, 0.3, 0.16, 0.95, sg * wq.x, wq.y - 0.02, wq.z, 0, 8);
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
        const zq = zTail + L * 0.93, sec = fuseSec(ctx, zq);
        if (!sec) break;
        const gx = Math.min(0.3, sec.w * 0.3), e = ctx.fuseExp || 2.3;
        const yT = sec.y + sec.h * 0.5 * Math.pow(Math.max(0, 1 - Math.pow(gx / (sec.w * 0.5), e)), 1 / e);   // upper skin at the gun's x
        for (const sg of sgnList) cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * gx, yT - 0.05, zq - 0.15], [sg * gx, yT - 0.03, Math.min(zNose + 0.03, zq + 0.42)], 0.03, 6);
        break; }
      case "wing_guns": {         // barrels poking from the wing leading edge
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const p0 = wingPt(ctx, halfW * (0.2 + i * 0.1), 0.1, 0.5), pL = wingPt(ctx, halfW * (0.2 + i * 0.1), 0.0, 0.5);
          if (!p0) continue;
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * p0.x, p0.y, p0.z], [sg * p0.x, pL.y, pL.z + 0.34], 0.03, 6);
        }
        break; }
      case "cannon_wing": {       // 20 mm cannon barrels + fairing bulges
        for (const sg of sgnList) for (const fx of [0.24, 0.4]) {
          const p0 = wingPt(ctx, halfW * fx, 0.12, 0.45), pL = wingPt(ctx, halfW * fx, 0.0, 0.5), pT = wingPt(ctx, halfW * fx, 0.3, 1);
          if (!p0) continue;
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * p0.x, p0.y, p0.z], [sg * pL.x, pL.y, pL.z + 0.52], 0.045, 7);
          ellipsoid(ctx, ctx.root, ctx.base, 0.26, 0.17, 0.9, sg * pT.x, pT.y, pT.z, 0, 8);        // breech fairing on the upper skin
        }
        break; }
      case "gun_bulges": {        // Bf 109G / Fw 190 wing gondola cannon bulges (under the wing)
        const wp = wingPt(ctx, halfW * 0.34, 0.4);
        if (!wp) break;
        for (const sg of sgnList) {
          const yb = wp.bot - 0.06, zl = wp.z;
          sculptPod(ctx, ctx.root, ctx.base, sg * wp.x, yb, zl - 0.55, zl + 0.75, 0.34, 0.3, { nose: 0.25, tail: 0.4 });
          cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [sg * wp.x, yb, zl + 0.6], [sg * wp.x, yb, zl + 1.15], 0.04, 6);
        }
        break; }
      case "drop_tank": {
        const f = at(0.5), z = zTail + L * 0.5, y = f.y - f.h * 0.5 - 0.34;
        sculptBody(ctx, ctx.root, ctx.accent, [{ z: z - 0.85, w: 0.1, h: 0.1, y }, { z: z - 0.5, w: 0.44, h: 0.44, y }, { z: z + 0.45, w: 0.48, h: 0.48, y }, { z: z + 0.85, w: 0.14, h: 0.14, y }], { exp: 2.0, K: 12, N: 10 });
        bx(ctx, ctx.root, dark, 0.06, 0.36, 0.6, 0, y + 0.3, z);
        break; }
      case "wing_tanks": {
        const wp = wingPt(ctx, halfW * 0.38, 0.45);
        if (!wp) break;
        for (const sg of sgnList) hangStore(ctx, "tank", sg * wp.x, wp.z, { col: ctx.accent, R: 0.21, len: 1.5 });
        break; }
      case "bomb_rack": {         // wing bomb racks with real bombs
        const wp = wingPt(ctx, halfW * 0.3, 0.45);
        if (!wp) break;
        for (const sg of sgnList) hangStore(ctx, "bomb", sg * wp.x, wp.z, { col: FLAT(ctx, "#4b5563") });
        break; }
      case "rockets": {
        for (const sg of sgnList) for (const fx of [0.4, 0.55, 0.7]) {
          const wp = wingPt(ctx, halfW * fx, 0.45);
          if (wp) hangStore(ctx, "rocket", sg * wp.x, wp.z + 0.05);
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
        const wp = wingPt(ctx, (ctx.fuseHalf ?? 0.5) + 0.25, 0.4);
        if (!wp) break;
        const sec = fuseSec(ctx, wp.z) || { w: (ctx.fuseHalf ?? 0.5) * 2 };
        for (const sg of sgnList) {
          const x = sg * (sec.w * 0.5 + 0.14), y = (wp.bot + wp.top) * 0.5 - 0.06, z = wp.z + 0.1;     // straddles fuselage side and wing root
          sculptPod(ctx, ctx.root, ctx.base, x, y, z - 0.6, z + 0.7, 0.4, 0.36, { nose: 0.25, tail: 0.5 });
          ellipsoid(ctx, ctx.root, rad, 0.3, 0.26, 0.08, x, y, z + 0.68, 0, 8);
        }
        break; }
      case "wires": {            // kingpost + bracing wires (P-26)
        const a = (arg && typeof arg === "object") ? arg : {};
        const t = a.t ?? 0.56, z = zTail + L * t, ty = top(t), kh = a.h ?? 0.4, kz = z - 0.35;
        cylBetween(ctx, ctx.root, dark, [0, ty - 0.02, kz + 0.12], [0, ty + kh, kz - 0.1], 0.03, 5);
        for (const sg of sgnList) for (const fx of (a.at || [0.55, 0.9])) {
          const wp = wingPt(ctx, halfW * fx, 0.5); if (!wp) continue;
          const hwF = (fuseSec(ctx, z)?.w ?? 1.0) * 0.5;
          cylBetween(ctx, ctx.root, dark, [0, ty + kh, kz - 0.1], [sg * wp.x, wp.top - 0.01, wp.z], 0.011, 4);
          cylBetween(ctx, ctx.root, dark, [sg * hwF * 0.8, belly(t) + 0.12, z], [sg * wp.x, wp.bot + 0.01, wp.z], 0.011, 4);
        }
        break; }
      case "dive_cradle": {      // swing-arm bomb cradle under the fuselage (SBD / Ju 87 / D3A)
        const a = (arg && typeof arg === "object") ? arg : {};
        const t = a.t ?? 0.5, z = zTail + L * t, by = belly(t), r = a.r ?? 0.27, ln = a.len ?? 1.5, yb = by - 0.78;
        // swing arms run from the belly down to the bomb's shoulders (they end ON the bomb, not beside it)
        for (const sg of sgnList) cylBetween(ctx, ctx.root, dark, [sg * 0.1, by + 0.04, z - 0.1], [sg * r * 0.8, yb + r * 0.55, z + 0.12], 0.032, 5);
        sculptBody(ctx, ctx.root, FLAT(ctx, "#4b5563"), [{ z: z - ln * 0.5, w: r * 0.5, h: r * 0.5, y: yb }, { z: z - ln * 0.28, w: r * 1.7, h: r * 1.7, y: yb }, { z: z + ln * 0.2, w: r * 2, h: r * 2, y: yb }, { z: z + ln * 0.5, w: r * 0.6, h: r * 0.6, y: yb }], { exp: 2.0, K: 12, N: 10 });
        cylBetween(ctx, ctx.root, dark, [0, by + 0.04, z - ln * 0.36], [0, yb + r * 0.7, z - ln * 0.36], 0.03, 5);     // sway brace in front of the arms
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
        const p0 = wingPt(ctx, halfW * 0.5, 0.1, 0.5), pL = wingPt(ctx, halfW * 0.5, 0.0, 0.5);
        if (p0) cylBetween(ctx, ctx.root, dark, [p0.x, p0.y, p0.z], [pL.x, pL.y + 0.03, pL.z + 0.55], 0.018, 5);
        break; }
      case "mast": {
        cylBetween(ctx, ctx.root, dark, [0, top(0.4) - 0.05, zTail + L * 0.38], [0, top(0.4) + 0.42, zTail + L * 0.38 - 0.05], 0.025, 5);
        break; }
      case "radar_bulge": {       // under-nose or wing radome (night fighters/bombers)
        const t = 0.5, f = at(t);
        sculptPod(ctx, ctx.root, ctx.base, 0, f.y - f.h * 0.5 - 0.1, zTail + L * t - 0.8, zTail + L * t + 0.7, f.w * 0.7, 0.46, { nose: 0.4, tail: 0.3 });
        break; }
      case "antenna_array": {     // Bf 110 / Ju 88 nose Lichtenstein antennas: a mast rooted in the nose + four dipole arms
        const f = at(1), zA = zNose - 0.12;
        cylBetween(ctx, ctx.root, dark, [0, f.y, zA - 0.35], [0, f.y, zA + 0.55], 0.03, 6);
        for (const sx of [-0.3, 0.3]) for (const sy of [-0.15, 0.15]) cylBetween(ctx, ctx.root, dark, [0, f.y, zA + 0.4], [sx, f.y + sy, zA + 0.72], 0.02, 5);
        break; }
      case "supercharger": {      // P-47 turbo duct under the fuselage + exhaust gate
        const t = 0.4, f = at(t), y = f.y - f.h * 0.5 + 0.02, z = zTail + L * 0.42;
        sculptPod(ctx, ctx.root, ctx.base, 0, y, z - 1.9, z + 1.6, 0.52, 0.4, { nose: 0.4, tail: 0.5, exp: 2.4 });
        { const tg = 0.14, fb = belly(tg); bx(ctx, ctx.root, M.MAT_EXHAUST, 0.42, 0.1, 0.55, 0, fb - 0.02, zTail + L * tg); }
        break; }
      case "ventral_gun_pod": {
        const t = 0.58, f = at(t);
        sculptPod(ctx, ctx.root, dark, 0, f.y - f.h * 0.5 - 0.2, zTail + L * t - 0.6, zTail + L * t + 0.7, 0.46, 0.4, { nose: 0.3, tail: 0.4 });
        break; }
      default: break;
    }
    tagNew(ctx, "ex:" + name);
  }
}

// ------------------------------------------------------------------ propeller aircraft
function buildProp(ctx, S) {
  const M = ctx.M, H = ctx.H;
  const L = S.L, zTail = -L * 0.55, zNose = zTail + L;
  const at = buildFuselage(ctx, S, zTail, L);
  tagNew(ctx, "fuselage");
  const wingZ = zTail + L * (S.wingT ?? 0.52);
  const W = { span: 9.8, root: 2.4, tip: 1.2, th: 0.26, y: -0.18, round: S.bi ? 0 : 0.08, ...S.wing };
  W.z = wingZ + (S.wing?.dz ?? 0);
  const fAtWing = at(S.wingT ?? 0.52);
  if (S.wing && S.wing.y === undefined) W.y = fAtWing.y - fAtWing.h * 0.18;
  if (S.bi) buildBiplaneWings(ctx, S, W, fAtWing, wingZ);
  else buildWing(ctx, W, S);
  // wing root fillet
  if (!S.bi) for (const sg of sgnList) sculptPod(ctx, ctx.root, ctx.base, sg * Math.max(0.1, fAtWing.w * 0.5 - 0.05), W.y + 0.03, W.z - W.root * 0.5 + 0.25, W.z + W.root * 0.5 - 0.35, 0.6, Math.max(0.34, (W.th || 0.26) * 1.5), { nose: 0.25, tail: 0.3, exp: 2.6 });

  tagNew(ctx, "wing");
  if (S.canopy) buildCanopy(ctx, S.canopy, at, zTail, L);
  tagNew(ctx, "canopy");
  buildTail(ctx, { hz: 0.8, round: 0.3, ...S.tail }, zTail, at(0.1));
  tagNew(ctx, "tail");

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
    const pv = buildPropSculpt(ctx, ctx.accent, 0, at(0.02).y, zTail + 0.1, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.2));
    if (eng.front) {
      const pv2 = buildPropSculpt(ctx, ctx.accent, 0, at(1).y, zNose + 0.02, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
      ctx.root.add(pv2); ctx.propPivots.push(pv2);
    }
  } else if (eng.k === "pusher") {
    const pv = buildPropSculpt(ctx, ctx.accent, 0, at(0.05).y, zTail + 0.1, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv); ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.3));
  }

  tagNew(ctx, "engine");
  // guns from catalog (barrels rooted in the wing / nose near the firing positions)
  buildCatalogGuns(ctx, S, zTail, zNose, L, false);
  tagNew(ctx, "catalog_guns");

  buildExtras(ctx, S, { zTail, zNose, L, at });
  if (S.turrets) buildTurrets(ctx, S, at, zTail, L);
  tagNew(ctx, "turrets");
  if (S.glazedNose) buildGlazedNose(ctx, S, at, zNose);
  tagNew(ctx, "glazedNose");
  buildGear(ctx, S.gear || { k: "tail" }, wingZ, L, zTail, zNose);
  tagNew(ctx, "gear");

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
    const pv = buildPropSculpt(ctx, ctx.accent, sg * x, wy, zF + 0.42, S.prop?.n ?? 3, S.prop?.s ?? 0.95);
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
  {
    const zb = z0 + len * 0.45, hh = crSample(st.map((s_) => [s_.z, s_.h]), zb), yy = crSample(st.map((s_) => [s_.z, s_.y]), zb);
    ellipsoid(ctx, ctx.root, FLAT(ctx, "#7c6a4f"), 0.26, 0.28, 0.3, 0, y - h * 0.12, zb, 0, 8);
    cylBetween(ctx, ctx.root, FLAT(ctx, "#6b5b43"), [0, y - h * 0.12 - 0.08, zb], [0, yy - hh * 0.5 + 0.03, zb], 0.11, 6);      // torso down to the glass floor
  }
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
      { const pw = Math.min(0.72, f.w * 1.1 + 0.1), ph = Math.min(0.72, f.h + 0.2); frameRing(ctx, ctx.root, ctx.base, z - 0.4, Math.min(0.62, pw * 0.96), Math.min(0.62, ph * 0.96), f.y + 0.02, 0.035, 12); }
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
  tagNew(ctx, "fuselage");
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
    buildWing(ctx, { span: innerHalf * 2, root: R0, tip: Ct, sweep: Math.atan(gloveTan), y: W.y, z: W.z, th: W.th * 1.05, segs: 3, rootOnly: true, noMarks: true, noInfo: true, keepFn: true }, S);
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

  tagNew(ctx, "wing");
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

  tagNew(ctx, "lerx/canards");
  // intakes
  buildIntakes(ctx, S, at, zTail, L, fW);
  tagNew(ctx, "intake");

  // cockpit
  if (S.canopy) buildCanopy(ctx, S.canopy, at, zTail, L);
  tagNew(ctx, "canopy");

  // tail
  const tailT = { hz: 0.9, ...S.tail };
  buildTail(ctx, tailT, zTail, at(0.1));
  tagNew(ctx, "tail");

  // engine(s) / nozzles / afterburner
  const useBlue = ctx.def.tier >= 9;
  const N = S.noz || { n: 1 };
  const nzY = N.y ?? at(0.02).y;
  let nzX = N.x ?? (N.n === 2 ? S.fw * 0.3 : 0);
  if (N.n === 2 || N.n === 4) {
    // side-by-side nozzles must overlap the rear fuselage; a pair hovering beside the tail cone is moved inward until its inner edge touches
    const Nw0 = N.w ?? 0.7, sec = fuseSec(ctx, zTail + 0.06);
    const hwT = sec ? sec.w * 0.5 : 0.5, inner = hwT * 0.8;
    if (nzX - Nw0 * 0.5 > inner) nzX = Math.max(Nw0 * 0.45, inner + Nw0 * 0.5 - 0.07);
  }
  const nOff = N.off ?? 0;             // nozzle plane ahead of the tail tip (stinger / boom tails)
  const abScale = N.s ?? (N.n === 2 ? 0.95 : 1.1);
  const bodyTailZ = zTail + 0.1;
  const nozPod = (w, h, d, x, y, z) => (N.exp ? sculptPod(ctx, ctx.root, M.MAT_NOZZLE, x, y, z - d / 2, z + d / 2, w, h, { nose: 0.1, tail: 1.0, exp: N.exp, K: 16 }) : podRound(ctx, ctx.root, M.MAT_NOZZLE, w, h, d, x, y, z));
  if (N.n === 0) {
    // rocket planes: no nozzle plume offset needed
  } else if (N.list) {
    // explicit nozzle stations (stacked engines of the Lightning, the rear pair of the Harrier): { x, y, dz (forward of the tail tip), w, h }
    for (const q of N.list) {
      const w = q.w ?? N.w ?? 0.8, h = q.h ?? w, z = zTail - 0.24 + nOff + (q.dz ?? 0), y = q.y ?? nzY;
      nozPod(w, h, q.len ?? 0.72, q.x ?? 0, y, z);
      const ab = H.buildAfterburnerPlume(q.x ?? 0, y, z - 0.26, useBlue, q.s ?? abScale);
      ctx.root.add(ab); ctx.ab.push(ab);
      ctx.smoke.push(new THREE.Vector3(q.x ?? 0, y, z - 0.2));
    }
  } else if (N.n === 1) {
    nozPod(N.w ?? 0.86, N.h ?? 0.86, 0.72, 0, nzY, zTail - 0.2 + nOff);
    const ab = H.buildAfterburnerPlume(0, nzY, zTail - 0.46 + nOff, useBlue, abScale);
    ctx.root.add(ab); ctx.ab.push(ab);
    ctx.smoke.push(new THREE.Vector3(0, nzY, zTail - 0.4 + nOff));
  } else {
    for (const sg of sgnList) {
      nozPod(N.w ?? 0.7, N.h ?? 0.7, 0.68, sg * nzX, nzY, zTail - 0.24 + nOff);
      const ab = H.buildAfterburnerPlume(sg * nzX, nzY, zTail - 0.5 + nOff, useBlue, abScale);
      ctx.root.add(ab); ctx.ab.push(ab);
      ctx.smoke.push(new THREE.Vector3(sg * nzX, nzY, zTail - 0.45 + nOff));
    }
    if (N.n === 4) {
      for (const sg of sgnList) {
        podRound(ctx, ctx.root, M.MAT_NOZZLE, 0.7, 0.7, 0.68, sg * (nzX + 1.0), nzY, zTail - 0.24 + nOff);
        const ab = H.buildAfterburnerPlume(sg * (nzX + 1.0), nzY, zTail - 0.5 + nOff, useBlue, abScale);
        ctx.root.add(ab); ctx.ab.push(ab);
        ctx.smoke.push(new THREE.Vector3(sg * (nzX + 1.0), nzY, zTail - 0.45 + nOff));
      }
    }
  }
  tagNew(ctx, "nozzles");
  // fuselage aft section for twin engines (separate tail booms look)
  if (S.twinTail) {
    const TT = S.twinTail, tl = TT.len ?? 2.4, tz1 = zTail + tl - 0.1 + (TT.off ?? 0);
    for (const sg of sgnList) sculptPod(ctx, ctx.root, ctx.base, sg * (TT.x ?? nzX), TT.y ?? (nzY + 0.04), tz1 - tl, tz1, TT.w ?? 0.8, TT.h ?? 0.8, { nose: TT.nose ?? 0.2, tail: TT.tail ?? 0.85, exp: TT.exp ?? 3.0, K: 16 });
  }

  // underwing engine pods (Me 262, Meteor, Canberra, Il-28, Ar 234 …): lipped intake with centre bullet, bulged body, tail cone + nozzle
  if (S.pods) {
    for (const sg of (S.pods.x === 0 ? [1] : sgnList)) {      // x = 0: a single centre-line pod (He 162 dorsal engine)
      const px = S.pods.x ?? 2.4, py = S.pods.y ?? (W.y + (S.pods.dy ?? -0.34)), pz = S.pods.z ?? (W.z + (S.pods.dz ?? 0.2));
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
      if (S.pods.link) {      // pylon plate from the fuselage side to the nacelle (A-10 style engine pods)
        const sec = fuseSec(ctx, pz - pl * 0.1), hwF = sec ? sec.w * 0.5 : 0.5, x0 = Math.min(hwF * 0.7, px - pw * 0.5 - 0.1), x1 = px - pw * 0.3;
        bx(ctx, ctx.root, ctx.base, x1 - x0, pw * 0.5, pl * 0.5, sg * (x0 + x1) / 2, py - pw * 0.05, pz - pl * 0.1);
      }
    }
  }

  tagNew(ctx, "pods/twinTail");
  // guns / catalog barrels (jets: short muzzles — cannons are mostly internal)
  buildCatalogGuns(ctx, S, zTail, zNose, L, true);

  tagNew(ctx, "catalog_guns");
  // jet extras
  buildJetExtras(ctx, S, at, zTail, zNose, L, W);

  // landing gear
  const gw = S.gear || {};
  const gxMain = gw.x ?? Math.max(1.5, S.fw * 0.9);
  buildGear(ctx, { k: "tri", x: gxMain, z: gw.z ?? (W.z - 0.3), y: gw.y ?? -1.0, nz: gw.nz ?? (zNose - 1.4), wh: gw.wh ?? 0.62, fuse: gw.fuse, ret: gw.ret, nret: gw.nret, out: gw.out, tailw: gw.tailw }, W.z, L, zTail, zNose);
  tagNew(ctx, "gear");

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
  const ov = (sg, d) => {                      // explicit blueprint values replace the family defaults
    const o = { ...d };
    if (I.x !== undefined) o.x = sg * I.x;
    for (const key of ["y", "w", "h", "exp", "rake", "inward", "merge", "rearY"]) if (I[key] !== undefined) o[key] = I[key];
    if (I.cant !== undefined) o.cant = sg * I.cant;
    if (I.yaw !== undefined) o.yaw = -sg * I.yaw;
    return o;
  };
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
      const dd = ov(sg, { x: sg * (f.w * 0.5 + iw * 0.3), y: f.y - 0.04, z: zl, len, w: iw, h: ih, sg, exp: 4.2, rake: I.ramp ? 0.16 : 0.08, yaw: -sg * 0.1, inward: 0.34 });
      duct(ctx, dd);
      if (I.ramp) {                                // F-4 / F-15 style angled ramp above the mouth
        bx(ctx, ctx.root, ctx.base, dd.w * 0.92, 0.07, 0.8, dd.x, dd.y + dd.h * 0.5 + 0.035, zl - 0.4, 0.14);
      }
    }
  } else if (kind === "chin") {   // F-16 / MiG-29 chin: oval mouth under the nose, rear merges into the belly
    const w = f.w * (I.wMul ?? 0.74), h = 0.64;
    duct(ctx, ov(1, { x: 0, y: f.y - f.h * 0.5 - 0.2, z: zl, len, w, h, sg: 1, exp: 2.7, rake: 0.1, inward: 0, rearY: h * 0.42, merge: 0.62 }));
  } else if (kind === "cheek") {  // F/A-18 / Su-27 under-LERX D-shaped intakes
    const iw = I.w ?? 0.75;
    for (const sg of sgnList) duct(ctx, ov(sg, { x: sg * (f.w * 0.5 + iw * 0.3), y: f.y - f.h * 0.2, z: zl, len, w: iw, h: f.h * 0.72, sg, exp: 3.2, cant: sg * 0.13, rake: 0.14, yaw: -sg * 0.18, inward: 0.3 }));
  } else if (kind === "wingroot") {  // Vampire / Hunter / G.91 / A-4: oval wing-root / fuselage-side intakes
    const iw = I.w ?? 0.6, lip = zc + 0.62, wi = ctx.wingInfo;
    for (const sg of sgnList) duct(ctx, { x: sg * (fW.w * 0.5 + iw * 0.22), y: fW.y + 0.06, z: lip, len: 1.7, w: iw, h: Math.min(fW.h * 0.7, 0.62), sg, exp: 2.4, rake: 0.1, yaw: -sg * 0.12, inward: 0.28 });
  } else if (kind === "dorsal") {  // buried dorsal scoop
    duct(ctx, { x: 0, y: f.y + f.h * 0.5 + 0.16, z: zl, len, w: f.w * 0.6, h: 0.5, sg: 1, exp: 2.8, inward: 0, rearY: -0.18, merge: 0.6 });
  } else if (kind === "diamond") { // F-22 / F-35 / J-20 / Su-57: canted, swept-lip intakes
    const iw = I.w ?? 0.7;
    for (const sg of sgnList) duct(ctx, { x: sg * (I.x ?? (f.w * 0.5 + iw * 0.22)), y: I.y ?? (f.y - 0.05), z: zl, len, w: iw, h: I.h ?? f.h * 0.74, sg, exp: I.exp ?? 3.6, cant: sg * (I.cant ?? 0.2), rake: I.rake ?? 0.12, yaw: -sg * (I.yaw ?? 0.4), inward: I.inward ?? 0.26, merge: I.merge });
  } else if (kind === "twin_belly") {   // Typhoon / Tornado under-fuselage twin intakes
    for (const sg of sgnList) duct(ctx, ov(sg, { x: sg * 0.44, y: f.y - f.h * 0.5 - 0.18, z: zl, len, w: 0.7, h: 0.62, sg, exp: 2.8, rake: 0.1, inward: 0, rearY: 0.26, merge: 0.7 }));
  }
}

function buildJetExtras(ctx, S, at, zTail, zNose, L, W) {
  const M = ctx.M;
  const wi = ctx.wingInfo;
  const half = wi ? wi.half : 5;
  const dark = M.MAT_DARK_STEEL;
  for (const e of (S.ex || [])) {
    const name = Array.isArray(e) ? e[0] : e, arg = Array.isArray(e) ? e[1] : null;
    switch (name) {
      case "tip_tanks": {          // fixed tip tanks (F-84, Meteor, Sabre-late): centred on the real wing tip, overlapping it
        const wf = ctx.wingFn; if (!wf) break;
        for (const sg of sgnList) {
          const x = sg * (wf.half + 0.1), y = wf.y(wf.half), z = wf.zAt(wf.half, 0.45) - 0.1;
          sculptBody(ctx, ctx.root, ctx.base, [{ z: z - 1.5, w: 0.1, h: 0.1, y, x }, { z: z - 0.9, w: 0.5, h: 0.5, y, x }, { z: z + 0.9, w: 0.62, h: 0.62, y, x }, { z: z + 1.6, w: 0.12, h: 0.12, y, x }], { exp: 2.0, K: 14, N: 12 });
          cylBetween(ctx, ctx.root, ctx.accent, [x, y, z - 0.12], [x, y, z + 0.34], 0.325, 14);      // painted band round the tank (a ring, not a box)
        }
        break; }
      case "tip_rails": {          // wing-tip missile rails (F-16, F-18, F-5): a launch rail bridges the tip rib and the missile body
        const wf = ctx.wingFn; if (!wf) break;
        for (const sg of sgnList) {
          const hx = wf.half, y = wf.y(hx), zc = wf.zAt(hx - 0.03, 0.5), x = sg * (hx + 0.1), rl = Math.max(0.5, Math.min(1.2, wf.chord(hx - 0.05) * 0.9 + 0.3));
          cylBetween(ctx, ctx.root, M.MAT_WHITE, [x, y, zc - 1.2], [x, y, zc + 0.9], 0.065, 8);
          for (const a of [0, Math.PI / 2]) bx(ctx, ctx.root, dark, 0.03, 0.34, 0.22, x, y, zc - 1.1, 0, 0, a);
          ellipsoid(ctx, ctx.root, dark, 0.12, 0.12, 0.22, x, y, zc + 0.95, 0, 8);
          bx(ctx, ctx.root, dark, 0.34, 0.06, rl, sg * (hx + 0.02), y, zc);
        }
        break; }
      case "pylons": {             // under-wing stores on pylons rooted in the real lower skin
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const wp = wingPt(ctx, half * (0.28 + i * 0.2), 0.45); if (!wp) continue;
          hangStore(ctx, i % 2 ? "missile" : "tank", sg * wp.x, wp.z);
        }
        break; }
      case "bombs": {
        const n = arg || 3, ref = Math.min(1, half * 0.3);
        for (const sg of sgnList) for (let i = 0; i < n; i++) hangStoreAt(ctx, "bomb", sg * (0.45 + i * 0.4) * ref, W.z - 0.2 + (i % 2) * 0.4);
        break; }
      case "belly_tank": {
        hangStoreAt(ctx, "tank", 0, zTail + L * 0.45);
        break; }
      case "probe": {              // refuelling probe: boom with a bend
        const f = at(0.82), x = f.w * 0.34, z0 = zTail + L * 0.82;
        const ys = fuseTopAt(ctx, x, z0 - 0.4) ?? (f.y + f.h * 0.5 - 0.06), y0 = ys + 0.02;
        cylBetween(ctx, ctx.root, dark, [x, y0 - 0.1, z0 - 0.4], [x, y0 + 0.16, z0 + 0.4], 0.04, 6);
        cylBetween(ctx, ctx.root, dark, [x, y0 + 0.16, z0 + 0.4], [x, y0 + 0.16, z0 + 1.1], 0.03, 6);
        break; }
      case "pitot": {
        const f = at(1), ext = (typeof arg === "number" ? arg : Math.max(0.5, 0.05 * L));      // ~5 % of the length (real pitots are short)
        cylBetween(ctx, ctx.root, dark, [0, f.y, zNose - 0.2], [0, f.y, zNose + ext], 0.022, 6, 0.012);
        break; }
      case "radome": {             // big nose radome (dark cap with a slight reveal line)
        const f = at(0.93);
        ellipsoid(ctx, ctx.root, M.MAT_STEALTH_GLASS, f.w * 0.78, f.h * 0.76, 1.1, 0, f.y, zTail + L * 0.96, 0, 14);
        break; }
      case "irst": {
        const f = at(0.88);
        ellipsoid(ctx, ctx.root, M.MAT_GLASS, 0.3, 0.3, 0.36, 0, f.y + f.h * 0.5 + 0.1, zTail + L * 0.9, 0, 10);
        break; }
      case "lift_fan": {           // F-35B: lift-fan door on the spine behind the cockpit
        const a = (arg && typeof arg === "object") ? arg : {}, t = a.t ?? 0.55, f = at(t), z = zTail + L * t, r = a.r ?? 0.5;
        const y = f.y + f.h * 0.5 - 0.02;
        sculptPod(ctx, ctx.root, ctx.base, 0, y + 0.02, z - r * 1.5, z + r * 1.5, r * 1.9, 0.1, { nose: 0.3, tail: 0.3, exp: 3 });
        const d1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.03, 22), M.MAT_RADIATOR); d1.position.set(0, y + 0.075, z); ctx.root.add(d1);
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
      case "bomb_bay_glass": {     // canberra / Il-28 glazed bombardier nose: a glass skin laid over the front of the fuselage (flush, not a pod stuck on the tip)
        const a = (arg && typeof arg === "object") ? arg : {}, len = Math.min(a.len ?? 2.4, L * 0.22), t0 = 1 - len / L;
        const st = [];
        for (let i = 0; i <= 5; i++) { const t = t0 + (0.985 - t0) * (i / 5), f = at(t); st.push({ z: zTail + t * L, w: f.w * 1.02, h: f.h * 1.02, y: f.y }); }
        const fl = at(0.985), zl = st[st.length - 1].z;
        st.push({ z: zl + 0.05, w: fl.w * 0.6, h: fl.h * 0.6, y: fl.y }, { z: zl + 0.12, w: fl.w * 0.2, h: fl.h * 0.2, y: fl.y });
        sculptBody(ctx, ctx.root, M.MAT_GLASS, st, { exp: ctx.fuseExp || 2.3, K: 20, N: 14 });
        break; }
      case "tail_gun": {
        cylBetween(ctx, ctx.root, M.MAT_GUN_BARREL, [0, at(0.02).y, zTail - 0.1], [0, at(0.02).y, zTail - 1.1], 0.05, 7);
        break; }
      case "vtol_noz": {           // Harrier front (cold-stream) nozzle pair: barrel-shaped cheeks on the fuselage sides with a dark exit ring
        const a = (arg && typeof arg === "object") ? arg : {}, z = a.z ?? zTail + L * 0.55, len = a.len ?? 1.2, r = a.r ?? 0.36;
        const y = a.y ?? at(clamp((z - zTail) / L, 0, 1)).y - 0.1, x0 = a.x ?? 1.0;
        for (const sg of sgnList) {
          const x = sg * x0;
          sculptPod(ctx, ctx.root, ctx.base, x, y, z - len / 2, z + len / 2, r * 2, r * 2, { nose: 0.45, tail: 0.92, exp: 2.1, K: 18 });
          sculptBody(ctx, ctx.root, M.MAT_NOZZLE, [{ z: z - len / 2 - 0.1, w: r * 1.66, h: r * 1.66, y, x }, { z: z - len / 2 + 0.02, w: r * 1.8, h: r * 1.8, y, x }, { z: z - len / 2 + 0.12, w: r * 1.9, h: r * 1.9, y, x }], { exp: 2.0, K: 14, N: 4 });
        }
        break; }
      case "wing_intakes": {       // buried-engine intakes in the wing leading edge (Vulcan: two ovals per side): [{x, w, h, len}] lateral stations
        const wf = ctx.wingFn; if (!wf) break;
        const a = (arg && typeof arg === "object") ? arg : {};
        for (const sg of sgnList) for (const xs of (a.xs || [2.4, 4.0])) {
          const zl = wf.leZ(xs) + (a.fwd ?? 0.0), y = wf.y(xs) + (a.dy ?? 0.0);
          duct(ctx, { x: sg * xs, y, z: zl, len: a.len ?? 3.2, w: a.w ?? 1.2, h: a.h ?? 1.0, sg, exp: a.exp ?? 2.4, rake: 0.0, yaw: 0, inward: 0.0, merge: 0.8 });
        }
        break; }
      case "belly_pack": {         // ventral fairing / fuel pack under the fuselage (Lightning F.6 kinked belly tank)
        const a = (arg && typeof arg === "object") ? arg : {}, z0 = a.z0 ?? zTail + L * 0.4, z1 = a.z1 ?? zTail + L * 0.7;
        const f = at(clamp(((z0 + z1) / 2 - zTail) / L, 0, 1)), w = a.w ?? 0.8, h = a.h ?? 0.5, y = f.y - f.h * 0.5 + (a.dy ?? 0.0) - h * 0.28;
        sculptPod(ctx, ctx.root, ctx.base, 0, y, z0, z1, w, h, { nose: a.nose ?? 0.4, tail: a.tail ?? 0.5, exp: a.exp ?? 2.2, K: 16 });
        break; }
      default: break;
    }
    tagNew(ctx, "ex:" + name);
  }
}



// ------------------------------------------------------------------ air / dive brakes
// jets: a dorsal brake plate on the rear fuselage that swings up from its front edge; dive bombers: a plate under each wing that swings down.
// Each is its own pivot (userData.axis, userData.dir * maxAng * deployment); hidden while stowed.
function hexPivot(ctx, c, name, axisSign) {
  const h0 = c[0].clone().add(c[1]).multiplyScalar(0.5), h1 = c[4].clone().add(c[5]).multiplyScalar(0.5);
  const origin = h0.clone().add(h1).multiplyScalar(0.5);
  const axis = h1.clone().sub(h0); axis.y = 0; if (axis.x < 0) axis.negate(); if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0); axis.normalize();
  const v = c.map((q) => q.clone().sub(origin));
  const cen = new THREE.Vector3(); for (const q of v) cen.add(q); cen.multiplyScalar(1 / 8);
  const quads = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6]];
  const pos = [];
  for (const q of quads) {
    const [a, b, cc, d] = q.map((i) => v[i]);
    const n = b.clone().sub(a).cross(cc.clone().sub(a));
    const fc = a.clone().add(b).add(cc).add(d).multiplyScalar(0.25).sub(cen);
    const ord = n.dot(fc) >= 0 ? [a, b, cc, d] : [a, d, cc, b];
    for (const t of [[0, 1, 2], [0, 2, 3]]) for (const i of t) pos.push(ord[i].x, ord[i].y, ord[i].z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  const piv = new THREE.Group(); piv.name = name; piv.position.copy(origin);
  piv.add(new THREE.Mesh(g, ctx.base)); piv.visible = false;
  piv.userData.axis = axis;
  ctx.root.add(piv);
  return piv;
}
function buildAirbrakes(ctx) {
  const def = ctx.def || {}, shape = String(def.shape || "");
  if (!hasAirbrake(def)) return null;
  const isJet = Boolean(def.isJet) || shape.startsWith("jet_");
  const out = [];
  if (isJet) {
    const f = ctx.fuseCh; if (!f) return null;
    const L = f.z1 - f.z0, zr = f.z0 + L * 0.17, zf = f.z0 + L * 0.31;
    const sr = fuseSec(ctx, zr), sf = fuseSec(ctx, zf); if (!sr || !sf) return null;
    const topR = sr.y + sr.h * 0.5 + 0.03, topF = sf.y + sf.h * 0.5 + 0.03;
    const w = Math.max(0.5, Math.min(sr.w, sf.w) * 0.42), t = 0.07;
    const c = [new THREE.Vector3(-w, topF + t, zf), new THREE.Vector3(-w, topF, zf), new THREE.Vector3(-w, topR + t, zr), new THREE.Vector3(-w, topR, zr),
               new THREE.Vector3(w, topF + t, zf), new THREE.Vector3(w, topF, zf), new THREE.Vector3(w, topR + t, zr), new THREE.Vector3(w, topR, zr)];
    out.push({ pivot: hexPivot(ctx, c, "airbrake", 1), dir: 1, maxAng: 1.0 });
  } else {
    const wf = ctx.wingFn; if (!wf || ctx.swing) return null;
    const xa = wf.half * 0.26, xb = wf.half * 0.5, u0 = 0.52, u1 = 0.78, t = 0.06;
    for (const sg of [1, -1]) {
      const P = (x, u, dy) => { const xx = Math.abs(x); return new THREE.Vector3(sg * xx, wf.bot(xx, u) - 0.015 + dy, wf.zAt(xx, u)); };
      const c = [P(xa, u0, 0), P(xa, u0, -t), P(xa, u1, 0), P(xa, u1, -t), P(xb, u0, 0), P(xb, u0, -t), P(xb, u1, 0), P(xb, u1, -t)];
      out.push({ pivot: hexPivot(ctx, c, sg > 0 ? "dbrakeL" : "dbrakeR", sg), dir: -1, maxAng: 1.35 });
    }
  }
  return out.length ? out : null;
}

// ------------------------------------------------------------------ trailing-edge flaps
// Two hinged flap panels (one per wing) cut from the exact wing planform: the client rotates each pivot about its hinge line, so a
// torn flap / wing can be hidden and an asymmetric deployment really looks asymmetric. Hidden until deployed (the wing's own skin shows).
function buildFlaps(ctx) {
  const wf = ctx.wingFn, shape = ctx.def && ctx.def.shape;
  if (!wf || ctx.swing || shape === "biplane" || shape === "triplane" || wf.half < 1.6) return null;
  const xa = wf.half * 0.2, xb = wf.half * 0.63, u0 = 0.7, u1 = 0.995, e = 0.012;
  const mk = (sg) => {
    const P = (x, u, top) => { const xx = Math.abs(x); return new THREE.Vector3(sg * xx, (top ? wf.top(xx, u) + e : wf.bot(xx, u) - e), wf.zAt(xx, u)); };
    const c = [P(xa, u0, 1), P(xa, u0, 0), P(xa, u1, 1), P(xa, u1, 0), P(xb, u0, 1), P(xb, u0, 0), P(xb, u1, 1), P(xb, u1, 0)];
    // hinge = front edge mid line; axis points towards +x so a negative rotation always drops the trailing edge
    const h0 = c[0].clone().add(c[1]).multiplyScalar(0.5), h1 = c[4].clone().add(c[5]).multiplyScalar(0.5);
    const origin = h0.clone().add(h1).multiplyScalar(0.5);
    const axis = (sg > 0 ? h1.clone().sub(h0) : h0.clone().sub(h1)); axis.y = 0; axis.normalize();
    const v = c.map((q) => q.clone().sub(origin));
    const cen = new THREE.Vector3(); for (const q of v) cen.add(q); cen.multiplyScalar(1 / 8);
    const quads = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6]];   // top, bottom, root end, tip end, front, rear
    const pos = [];
    for (const q of quads) {
      let [a, b, cc, d] = q.map((i) => v[i]);
      const n = b.clone().sub(a).cross(cc.clone().sub(a));
      const fc = a.clone().add(b).add(cc).add(d).multiplyScalar(0.25).sub(cen);
      const ord = n.dot(fc) >= 0 ? [a, b, cc, d] : [a, d, cc, b];
      for (const t of [[0, 1, 2], [0, 2, 3]]) for (const i of t) pos.push(ord[i].x, ord[i].y, ord[i].z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, ctx.base);
    const piv = new THREE.Group(); piv.name = sg > 0 ? "flapL" : "flapR"; piv.position.copy(origin);
    piv.add(mesh); piv.visible = false;
    piv.userData.axis = axis;
    ctx.root.add(piv);
    return piv;
  };
  return { left: mk(1), right: mk(-1) };
}

// ------------------------------------------------------------------ finish
function finish(ctx, fireOffsets, retractable) {
  ctx.root.add(ctx.gearGroup.parent ? new THREE.Group() : ctx.gearGroup);
  let flaps = null; try { flaps = buildFlaps(ctx); } catch (e) { flaps = null; }
  let airbrakes = null; try { airbrakes = buildAirbrakes(ctx); } catch (e) { airbrakes = null; }
  return {
    flaps,
    airbrakes,
    root: ctx.root,
    propPivots: ctx.propPivots,
    afterburnerMeshes: ctx.ab,
    vaporCone: ctx.vapor || null,
    swingPivots: ctx.swing,
    engineSmokeOffsets: ctx.smoke,
    fireOffsets,
    gearGroup: ctx.gearGroup,
    gearLegs: ctx.gearLegs,
    wingLTip: ctx.wingLTip,
    wingRTip: ctx.wingRTip,
    tailFin: ctx.tailFin,
    wingInfo: ctx.wingInfo ? { half: ctx.wingInfo.half, y: ctx.wingInfo.y, z: ctx.wingInfo.z, segs: ctx.wingInfo.segs } : null,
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
  tagNew(ctx, "fuselage");
  const nx = S.nx ?? 2.6;
  const WG = { span: 13.6, root: 3.3, tip: 1.5, sweep: 0.05, th: 0.3, y: -0.1, z: 0.9, segs: 6, ...S.wing };
  buildWing(ctx, WG, S);
  bx(ctx, ctx.root, ctx.base, P.fw * 1.1, 0.3, WG.root * 0.95, 0, WG.y + 0.02, WG.z + WG.root * 0.5 - WG.root * 0.5);
  tagNew(ctx, "wing");
  buildCanopy(ctx, { style: "bubble", t: 0.56, len: 2.2, h: 0.7, spine: false, ...S.canopy }, at, zTail, L);
  tagNew(ctx, "canopy");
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
    const pv = buildPropSculpt(ctx, ctx.accent, sg * nx, ny, nfront + 0.42, 3, 1.15);
    pv.rotation.z = 0;
    ctx.root.add(pv); ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(sg * nx, ny + 0.05, nz));
  }
  tagNew(ctx, "nacelles/booms");
  // twin fins at boom ends + stabilizer between them; the fins stand on the booms (top of the tapering boom at the fin station)
  ctx.finSupport = (x, z) => {
    const dx = Math.abs(Math.abs(x) - nx);
    if (dx > 0.2 || z > bz0 || z < bEnd) return null;
    return ny + 0.12 + 0.2;
  };
  buildTail(ctx, { kind: "twin", hs: nx * 2, hc: 1.7, taper: 0.75, sw: 0.1, hy: ny + 0.62, hz: bEnd + 0.45 - zTail, fin: 2.0, fc: 1.6, fx: 1.0, fsw: 0.5, ftaper: 0.6, cap: 0.3, ...S.tail }, zTail, null);
  // nose armament
  tagNew(ctx, "tail");
  buildCatalogGuns(ctx, S, zTail, zNose, L, false);       // barrels rooted in the nose pod (nose guns are centreline on the P-38)
  tagNew(ctx, "catalog_guns");
  buildGear(ctx, { k: "tri", x: nx, y: -1.25, z: nrear + 0.9, nz: zNose - 1.6, wh: 0.7 }, WG.z, L, zTail, zNose);
  tagNew(ctx, "gear");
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
