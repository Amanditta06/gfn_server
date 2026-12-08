// =========================================================================
// ha/aircraftModels2.js — HEAVY AIR data-driven SCULPTED (smooth lofted) aircraft builder (client only)
// One generic builder (props, twins, bombers, jets) driven by per-airframe specs (aircraftSpecs.js).
// Returns the exact same object shape as the legacy builders so the rest of the client is unchanged.
// =========================================================================
import * as THREE from "three";
import { MODEL_OF, SPECS, resolveSpec } from "./aircraftSpecs.js";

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
      const ex = 2 / exp;
      ring.push([x + w * Math.sign(c) * Math.pow(Math.abs(c), ex), y + h * Math.sign(sn) * Math.pow(Math.abs(sn), ex), z]);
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
function buildFuselage(ctx, S, zTail, L) {
  const st = resolveProfile(S.prof);
  const fw = S.fw, fh = S.fh;
  const flip = S.yFlip ? -1 : 1;
  const sts = st.map((a) => ({ z: zTail + a[0] * L, w: fw * a[1], h: fh * a[2], y: fh * a[3] * flip }));
  const isJet = ctx.spec.k === "j";
  sts[0].w *= isJet ? 0.4 : 0.5; sts[0].h *= isJet ? 0.4 : 0.5;
  {   // ogive nose closure (few extra rings only where the surface really curves)
    const n = sts.length, la = sts[n - 1], pv = sts[n - 2];
    const c = Math.min((isJet ? 0.9 : 0.5) * Math.max(la.w, la.h) + (isJet ? 0.3 : 0), 0.6 * (la.z - pv.z));
    const zn = la.z; la.z -= c;
    sts.push({ z: zn - c * 0.4, w: la.w * 0.82, h: la.h * 0.82, y: la.y }, { z: zn - c * 0.1, w: la.w * (isJet ? 0.45 : 0.72), h: la.h * (isJet ? 0.45 : 0.72), y: la.y }, { z: zn, w: la.w * (isJet ? 0.12 : 0.5), h: la.h * (isJet ? 0.12 : 0.5), y: la.y });
  }
  const stealth = String(ctx.spec.canopy?.style || "").startsWith("stealth");
  const expF = S.exp ?? (stealth ? 4.6 : isJet ? 3.3 : 2.3);
  sculptBody(ctx, ctx.root, ctx.base, sts, { exp: expF, K: 24, N: Math.max(14, st.length * 3) });
  const at = (t) => {
    let i = 0;
    while (i < st.length - 2 && t > st[i + 1][0]) i++;
    const a = st[i], b = st[i + 1];
    const u = clamp((t - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1);
    return { w: fw * lerp(a[1], b[1], u), h: fh * lerp(a[2], b[2], u), y: fh * lerp(a[3], b[3], u) * flip };
  };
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
  const chordAt = (x) => {
    const t = clamp(x / half, 0, 1);
    if (W.ell) return Math.max(tipC, rootC * Math.sqrt(Math.max(0, 1 - Math.pow(t * 0.97, 2.2))));
    if (k) return t < k ? lerp(rootC, kc, t / k) : lerp(kc, tipC, (t - k) / (1 - k));
    return lerp(rootC, tipC, t);
  };
  const leBack = (x) => {
    let b = k ? (x <= kx ? x * tIn : kx * tIn + (x - kx) * tOut) : x * tOut;
    if (W.ell) b += (rootC - chordAt(x)) * 0.25;
    return b;
  };
  const zMid = (x) => W.z + rootC * 0.5 - leBack(x) - chordAt(x) * 0.5;
  const out = [];
  const insI = Math.max(1, Math.round(n * 0.4));
  const tipFrom = Math.max(1, Math.ceil(n * 0.25));
  const dK = (W.dihK ?? 0.5) * half, dO = W.dihOut || 0;
  const yAt = (x) => W.y + (W.yprof ? W.yprof[Math.min(W.yprof.length - 1, Math.floor((x / half) * W.yprof.length * 0.999))] : 0) + Math.tan(dih) * x + (dO ? Math.tan(dO) * Math.max(0, x - dK) : 0);
  const leZ = (x) => W.z + rootC * 0.5 - leBack(x);
  const thAt = (x) => th * 1.25 * (1 - 0.45 * (x / half));
  const sec = (x, sg, scale = 1, tw = 1) => ({ o: [sg * x, yAt(x), leZ(x)], c: chordAt(x) * scale, t: thAt(x) * tw, n: [0, 1, 0] });
  const hasTip = !W.rootOnly && tipFrom < n;
  const xTip = (tipFrom / n) * half;
  // sculpt: only as many panels as the planform really has breaks (root, crank, dihedral kink, tip group split, tip)
  const brk = new Set([0, half]);
  if (hasTip) brk.add(+xTip.toFixed(4));
  if (k) brk.add(+kx.toFixed(4));
  if (dO) brk.add(+dK.toFixed(4));
  if (W.ell || W.yprof) for (const f of (W.ell ? [0.3, 0.55, 0.78, 0.92] : [0.25, 0.5, 0.75])) brk.add(+(f * half).toFixed(4));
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
        const secs = [sec(xa, sg, 1.0, 1.04), sec(half + 0.02, sg, 1.0, 1.04)];
        loftSections(ctx, tp, ctx.teamMat, secs, sg < 0, 8);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * half, x1 = ((i + 1) / n) * half, xm = (x0 + x1) / 2;
    const c = chordAt(xm), zc = (zMid(x0) + zMid(x1)) / 2, yo = yAt(xm) - W.y;
    const thick = th * (1 - 0.42 * (xm / half));
    if (!W.noMarks && i === insI) for (const sg of sgnList) {
      const parent = (W.rootOnly || i < tipFrom) ? ctx.root : (sg > 0 ? ctx.wingLTip : ctx.wingRTip);
      ctx.H.addWingInsignia(parent, ctx.def.nation, sg * xm, W.y + yo + thick * 0.55, zc, thick);
    }
    out.push({ xm, cm: c, zc, y: W.y + yo, len: x1 - x0, thick });
  }
  if (!W.noInfo) ctx.wingInfo = { half, y: W.y, z: W.z, segs: out, root: rootC };
  return out;
}

// ------------------------------------------------------------------ canopy
function buildCanopy(ctx, C, at, zTail, L) {
  const M = ctx.M;
  const f = at(C.t);
  const topY = f.y + f.h * 0.5;
  const z = zTail + C.t * L;
  const len = C.len || 1.7, h = C.h || 0.55, w = (C.w || 0.62) * f.w;
  const style = C.style || "framed";
  const glass = style.startsWith("stealth") ? M.MAT_STEALTH_GLASS : M.MAT_GLASS;
  if (style === "open") {
    bx(ctx, ctx.root, M.MAT_DARK_STEEL, f.w * 0.7, 0.12, 0.9, 0, topY + 0.04, z);
    bx(ctx, ctx.root, glass, f.w * 0.62, 0.34, 0.07, 0, topY + 0.22, z + 0.46, -0.45);
    bx(ctx, ctx.root, M.MAT_WOOD, 0.36, 0.34, 0.34, 0, topY + 0.26, z - 0.08);
    if (C.rear) bx(ctx, ctx.root, M.MAT_WOOD, 0.34, 0.32, 0.32, 0, topY + 0.26, z - 1.05);
    return;
  }
  const dome = (len_, h_, w_, zz, dy = 0, mat = glass) => ellipsoid(ctx, ctx.root, mat, w_, h_ * 1.25, len_, 0, topY + h_ * 0.28 + dy, zz, 0, 16);
  const spineMat = ctx.base;
  if (style === "twin_glaze") {
    dome(len * 1.05, h, w, z);
    return;
  }
  if (style === "bubble" || style === "stealth_bubble" || style === "jet_bubble") {
    dome(len, h * 0.95, w, z);
    if (C.tandem) dome(len * 0.8, h * 0.85, w * 0.95, z - len * 0.95);
    if (C.spine !== false) {
      sculptPod(ctx, ctx.root, spineMat, 0, topY + h * 0.12, z - len * (C.tandem ? 2.5 : 1.9), z - len * 0.4, w * 0.5, h * 0.42, { nose: 0.4, tail: 0.15 });
    }
    return;
  }
  if (style === "razor") {
    ellipsoid(ctx, ctx.root, glass, w, h * 0.95, len * 1.05, 0, topY + h * 0.3, z, 0.12, 16);
    sculptPod(ctx, ctx.root, spineMat, 0, topY + h * 0.14, z - len * 1.7, z - len * 0.3, w * 0.55, h * 0.5, { nose: 0.4, tail: 0.15 });
    return;
  }
  if (style === "greenhouse") {
    ellipsoid(ctx, ctx.root, glass, w, h * 0.9, len * 1.05, 0, topY + h * 0.3, z, 0.05, 16);
    sculptPod(ctx, ctx.root, spineMat, 0, topY + h * 0.1, z - len * 1.5, z - len * 0.35, w * 0.5, h * 0.4, { nose: 0.4, tail: 0.15 });
    return;
  }
  ellipsoid(ctx, ctx.root, glass, w, h * 0.95, len * 1.05, 0, topY + h * 0.3, z, 0.08, 16);
  sculptPod(ctx, ctx.root, spineMat, 0, topY + h * 0.1, z - len * 1.5, z - len * 0.35, w * 0.5, h * 0.4, { nose: 0.4, tail: 0.15 });
}

// ------------------------------------------------------------------ tail surfaces
function buildTail(ctx, T, zTail, fuseAtTail) {
  const M = ctx.M;
  const hs = T.hs ?? 3.6, hc = T.hc ?? 1.1, hy = T.hy ?? 0.3;
  const hz = zTail + (T.hz ?? 0.9);
  const fin = T.fin ?? 1.5, fc = T.fc ?? 1.1;
  const kind = T.kind || "conv";
  const stabY = kind === "T" ? hy + fin * 0.95 : hy;
  if (hs > 0 && kind !== "vee") {
    buildWing(ctx, { span: hs, root: hc, tip: hc * (T.taper ?? 0.5), sweep: T.sw ?? 0.3, y: stabY, z: hz, th: 0.14, segs: 3, rootOnly: true, noMarks: true, noInfo: true }, null);
    if (kind === "T") bx(ctx, ctx.tailFin, ctx.teamMat, 0.2, 0.1, 0.1, 0, stabY, hz);
  }
  const sweepFin = T.finSweep ?? -0.22;
  const Lc = ctx.spec.L, isJ = ctx.spec.k === "j";
  const finH = Math.min(fin, Lc * (T.cap ?? (isJ ? 0.17 : 0.2)));
  const finC = Math.min(fc, Lc * (isJ ? 0.15 : 0.17));
  const fSw = T.fsw ?? (isJ ? 0.72 : (Lc > 12 ? 0.5 : 0.38));
  const fTaper = T.ftaper ?? (isJ ? 0.42 : 0.55);
  // swept, tapered vertical fin built from stacked slabs (no more square plates)
  const finBox = (x, y, rzTilt, h0) => {
    const H = h0 * (finH / fin), n = 5;
    const zTE = hz - 0.12 - finC * 0.5;
    const zLE0 = zTE + finC;
    const secs = [];
    for (let i = 0; i <= n; i++) {
      const hm = i / n;
      const c = lerp(finC, finC * fTaper, hm);
      const zLE = zLE0 - Math.tan(fSw) * hm * H;
      const px = x - Math.sin(rzTilt) * hm * H, py = y + Math.cos(rzTilt) * hm * H;
      secs.push({ o: [px, py, zLE], c, t: 0.2 * (1 - 0.4 * hm) + 0.04, n: [Math.cos(rzTilt), Math.sin(rzTilt), 0] });
    }
    const cut = Math.floor(n * 0.78);
    loftSections(ctx, ctx.tailFin, ctx.accent, secs.slice(0, cut + 1), false, 8);
    loftSections(ctx, ctx.tailFin, ctx.teamMat, secs.slice(cut), false, 8);
  };
  if (kind === "twin" || kind === "twinc") {
    const fx = (hs || 3) * 0.5 * (T.fx ?? 0.78);
    for (const sg of sgnList) {
      finBox(sg * fx, hy - 0.05, kind === "twinc" ? -sg * 0.26 : 0, fin);
      if (kind === "twin") bx(ctx, ctx.tailFin, ctx.base, 0.2, 0.14, hc * 0.7, sg * fx, hy, hz);
    }
  } else if (kind === "vee") {
    const vs = T.vs ?? 0.7;
    for (const sg of sgnList) {
      bx(ctx, ctx.tailFin, ctx.accent, 0.2, fin * 1.5, fc, sg * (fin * 0.55), hy + fin * 0.62, hz - 0.1, sweepFin, 0, -sg * vs);
      bx(ctx, ctx.tailFin, ctx.teamMat, 0.22, fin * 0.4, fc * 0.5, sg * (fin * 0.88), hy + fin * 1.04, hz - 0.3, sweepFin, 0, -sg * vs);
    }
  } else if (kind === "none") {
    // tailless / flying wing
  } else if (kind === "triple") {
    finBox(0, hy - 0.1, 0, fin);
    for (const sg of sgnList) finBox(sg * hs * 0.38, hy - 0.05, 0, fin * 0.85);
  } else {
    finBox(0, hy - 0.05 + (T.finY ?? 0), 0, fin);
    if (T.fillet) bx(ctx, ctx.root, ctx.base, 0.14, T.fillet * 0.45, T.fillet * 1.8, 0, hy + 0.25, hz + T.fillet * 0.55, 0.12);
  }
}

// ------------------------------------------------------------------ landing gear
function buildGear(ctx, G, zWing, L, zTail, zNose) {
  const M = ctx.M, gg = ctx.gearGroup;
  const kind = G.k || "tail";
  const gx = G.x ?? 1.2, gz = G.z ?? zWing + 0.4, gy = G.y ?? -1.1;
  const wheel = G.wh ?? 0.66;
  if (kind === "tri") {
    bx(ctx, gg, M.MAT_DARK_STEEL, 0.16, 1.05, 0.16, 0, gy + 0.18, G.nz ?? zNose - 1.2);
    bx(ctx, gg, M.MAT_TIRE, 0.24, 0.54, 0.54, 0, gy - 0.32, G.nz ?? zNose - 1.2);
    for (const sg of sgnList) {
      bx(ctx, gg, M.MAT_DARK_STEEL, 0.18, 1.1, 0.18, sg * gx, gy + 0.15, gz);
      bx(ctx, gg, M.MAT_TIRE, 0.28, wheel, wheel, sg * gx, gy - 0.4, gz);
    }
  } else if (kind === "fixed" || kind === "spat") {
    for (const sg of sgnList) {
      bx(ctx, gg, M.MAT_DARK_STEEL, 0.12, 1.0, 0.12, sg * gx, gy + 0.2, gz, 0, 0, sg * 0.18);
      if (kind === "spat") bx(ctx, gg, ctx.base, 0.36, 0.78, 0.98, sg * (gx + 0.14), gy - 0.15, gz);
      bx(ctx, gg, M.MAT_TIRE, 0.28, wheel, wheel, sg * (gx + 0.18), gy - 0.52, gz);
    }
    bx(ctx, gg, M.MAT_DARK_STEEL, 0.1, 0.3, 0.1, 0, -0.34, zTail + 0.25);
    bx(ctx, gg, M.MAT_TIRE, 0.16, 0.26, 0.26, 0, -0.5, zTail + 0.25);
  } else {   // tail-dragger
    const splay = G.splay ?? 0.0;
    for (const sg of sgnList) {
      bx(ctx, gg, M.MAT_DARK_STEEL, 0.15, G.h ?? 1.3, 0.15, sg * gx, gy + 0.1, gz, 0, 0, -sg * splay);
      bx(ctx, gg, M.MAT_TIRE, 0.28, wheel, wheel, sg * (gx + splay * 0.7), gy - 0.62, gz);
    }
    bx(ctx, gg, M.MAT_DARK_STEEL, 0.1, 0.34, 0.1, 0, -0.34, zTail + 0.3);
    bx(ctx, gg, M.MAT_TIRE, 0.16, 0.3, 0.3, 0, -0.52, zTail + 0.3);
  }
  ctx.root.add(gg);
}

// ------------------------------------------------------------------ extras (small recognisable details)
function buildExtras(ctx, S, geo) {
  const M = ctx.M;
  const { zTail, zNose, L, at, wing } = geo;
  const wi = ctx.wingInfo;
  const xAt = (frac) => (wi ? wi.half * frac : 2);
  const wyAt = (frac) => (wi ? (wi.segs[Math.min(wi.segs.length - 1, Math.floor(frac * wi.segs.length))].y) : 0);
  const wzAt = (frac) => (wi ? (wi.segs[Math.min(wi.segs.length - 1, Math.floor(frac * wi.segs.length))].zc) : 0);
  for (const e of (S.ex || [])) {
    const name = Array.isArray(e) ? e[0] : e, arg = Array.isArray(e) ? e[1] : null;
    switch (name) {
      case "belly_scoop": {       // P-51 style big radiator scoop under the rear of the wing
        bx(ctx, ctx.root, ctx.base, 0.78, 0.52, 1.7, 0, at(0.44).y - at(0.44).h * 0.5 - 0.12, zTail + L * 0.44);
        bx(ctx, ctx.root, M.MAT_RADIATOR, 0.6, 0.38, 0.1, 0, at(0.44).y - at(0.44).h * 0.5 - 0.12, zTail + L * 0.44 + 0.86);
        break; }
      case "chin_rad": {          // chin radiator under the engine
        const f = at(0.86), z = zTail + L * 0.88;
        bx(ctx, ctx.root, ctx.base, f.w * 0.62, 0.42, 1.1, 0, f.y - f.h * 0.5 - 0.12, z);
        bx(ctx, ctx.root, M.MAT_RADIATOR, f.w * 0.46, 0.3, 0.08, 0, f.y - f.h * 0.5 - 0.12, z + 0.56);
        break; }
      case "wing_rad": {          // Spitfire-style radiators under each wing (left big, right smaller)
        const x = xAt(0.28), y = wyAt(0.1) - 0.32, z = wzAt(0.1) - 0.05;
        bx(ctx, ctx.root, ctx.base, 0.56, 0.4, 0.96, x, y, z); bx(ctx, ctx.root, M.MAT_RADIATOR, 0.44, 0.3, 0.07, x, y, z + 0.5);
        bx(ctx, ctx.root, ctx.base, 0.5, 0.36, 0.84, -x, y, z); bx(ctx, ctx.root, M.MAT_RADIATOR, 0.38, 0.26, 0.07, -x, y, z + 0.44);
        break; }
      case "stacks": {            // exhaust stacks along the cowl
        const f = at(0.84), z = zTail + L * 0.84;
        const n = arg || 3;
        for (const sg of sgnList) for (let i = 0; i < n; i++) bx(ctx, ctx.root, M.MAT_EXHAUST, 0.1, 0.2, 0.22, sg * (f.w * 0.5 + 0.03), f.y + 0.02, z + 0.2 - i * 0.34);
        break; }
      case "cowl_ring": {         // radial cowling front ring + cooling gills
        const f = at(1.0), z = zTail + L;
        bx(ctx, ctx.root, ctx.accent, f.w * 1.04, f.h * 1.04, 0.3, 0, f.y, z - 0.08);
        bx(ctx, ctx.root, M.MAT_RADIATOR, f.w * 0.62, f.h * 0.62, 0.1, 0, f.y, z + 0.1);
        for (const sg of sgnList) for (let i = 0; i < 3; i++) bx(ctx, ctx.root, M.MAT_RADIATOR, 0.06, f.h * 0.5, 0.2, sg * (f.w * 0.52), f.y, z - 0.55 - i * 0.2);
        break; }
      case "cowl_inline": {       // inline engine nose: dark intake lip on top + chin
        const f = at(0.92), z = zTail + L * 0.94;
        bx(ctx, ctx.root, M.MAT_RADIATOR, f.w * 0.46, 0.16, 0.4, 0, f.y + f.h * 0.5 + 0.02, z);
        break; }
      case "nose_guns": {         // two small barrels over the nose
        for (const sg of sgnList) bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.6, sg * 0.32, at(0.9).y + at(0.9).h * 0.5 - 0.02, zTail + L * 0.97);
        break; }
      case "wing_guns": {         // barrels poking from the wing leading edge
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const fx = 0.2 + i * 0.12;
          bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.09, 0.09, 0.66, sg * xAt(fx), wyAt(fx), wzAt(fx) + (wi.segs[0].cm * 0.5) + 0.12);
        }
        break; }
      case "cannon_wing": {
        for (const sg of sgnList) for (const fx of [0.24, 0.4]) bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.13, 0.13, 0.95, sg * xAt(fx), wyAt(fx) - 0.04, wzAt(fx) + (wi.segs[0].cm * 0.5) + 0.2);
        break; }
      case "drop_tank": {
        const f = at(0.5);
        bx(ctx, ctx.root, ctx.accent, 0.46, 0.46, 1.5, 0, f.y - f.h * 0.5 - 0.4, zTail + L * 0.5);
        break; }
      case "wing_tanks": {
        for (const sg of sgnList) bx(ctx, ctx.root, ctx.accent, 0.4, 0.4, 1.4, sg * xAt(0.38), wyAt(0.38) - 0.38, wzAt(0.38) + 0.1);
        break; }
      case "bomb_rack": {
        for (const sg of sgnList) bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.34, 0.34, 0.9, sg * xAt(0.3), wyAt(0.3) - 0.3, wzAt(0.3));
        break; }
      case "rockets": {
        for (const sg of sgnList) for (const fx of [0.4, 0.55, 0.7]) bx(ctx, ctx.root, M.MAT_WHITE, 0.08, 0.08, 0.95, sg * xAt(fx), wyAt(fx) - 0.2, wzAt(fx) + 0.1);
        break; }
      case "turtle": {            // fairing behind a bubble canopy
        const f = at(0.62), z = zTail + L * 0.5;
        bx(ctx, ctx.root, ctx.base, f.w * 0.5, 0.3, 1.9, 0, f.y + f.h * 0.5 + 0.1, z);
        break; }
      case "dorsal_fin": {
        bx(ctx, ctx.root, ctx.base, 0.13, 0.5, 2.0, 0, at(0.16).y + at(0.16).h * 0.5 + 0.2, zTail + L * 0.2, 0.15);
        break; }
      case "hump": {              // Hurricane-style humpback
        const f = at(0.55);
        bx(ctx, ctx.root, ctx.base, f.w * 0.82, 0.4, 2.8, 0, f.y + f.h * 0.5 + 0.05, zTail + L * 0.52);
        break; }
      case "tailhook": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.07, 0.07, 0.8, 0, at(0.04).y - 0.15, zTail + 0.2, 0.15);
        break; }
      case "pitot": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.05, 0.05, 0.9, xAt(0.5), wyAt(0.5) + 0.05, wzAt(0.5) + (wi.segs[0].cm * 0.5) + 0.35);
        break; }
      case "mast": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.05, 0.5, 0.05, 0, at(0.4).y + at(0.4).h * 0.5 + 0.3, zTail + L * 0.38);
        break; }
      case "radar_bulge": {       // under-nose or wing radome (night fighters/bombers)
        const f = at(0.5);
        bx(ctx, ctx.root, ctx.base, f.w * 0.7, 0.4, 1.4, 0, f.y - f.h * 0.5 - 0.1, zTail + L * 0.5);
        break; }
      case "antenna_array": {     // Bf 110 / Ju 88 nose Lichtenstein antennas
        const z = zNose + 0.1;
        for (const sx of [-0.3, 0.3]) for (const sy of [-0.15, 0.15]) bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.05, 0.05, 0.7, sx, sy, z + 0.3);
        break; }
      case "supercharger": {      // P-47 style turbo duct beneath fuselage
        const f = at(0.5);
        bx(ctx, ctx.root, ctx.base, 0.5, 0.34, 3.6, 0, f.y - f.h * 0.5 - 0.12, zTail + L * 0.42);
        bx(ctx, ctx.root, M.MAT_EXHAUST, 0.5, 0.36, 0.5, 0, f.y - f.h * 0.5 - 0.12, zTail + L * 0.12);
        break; }
      case "ventral_gun_pod": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.5, 0.45, 1.2, 0, at(0.5).y - at(0.5).h * 0.5 - 0.22, zTail + L * 0.58);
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
  const W = { span: 9.8, root: 2.4, tip: 1.2, th: 0.26, y: -0.18, ...S.wing };
  W.z = wingZ + (S.wing?.dz ?? 0);
  const fAtWing = at(S.wingT ?? 0.52);
  if (S.wing && S.wing.y === undefined) W.y = fAtWing.y - fAtWing.h * 0.18;
  if (S.bi) buildBiplaneWings(ctx, S, W, fAtWing, wingZ);
  else buildWing(ctx, W, S);
  // wing root fillet
  if (!S.bi) bx(ctx, ctx.root, ctx.base, fAtWing.w * 1.08, 0.26, W.root * 0.96, 0, W.y + 0.02, W.z - 0.05);

  if (S.canopy) buildCanopy(ctx, S.canopy, at, zTail, L);
  buildTail(ctx, { hz: 0.8, ...S.tail }, zTail, at(0.1));

  // engine(s)
  const eng = S.eng || { k: "nose" };
  if (eng.k === "nose") {
    const blades = S.prop?.n ?? 3, ps = S.prop?.s ?? 1.0;
    const pv = H.buildPropellerPivot(S.prop?.dark ? M.MAT_DARK_STEEL : ctx.accent, 0, at(1).y, zNose + (S.prop?.dz ?? 0.02), blades, ps);
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.9).y + 0.1, zNose - 0.6));
  } else if (eng.k === "twin" || eng.k === "quad") {
    buildWingEngines(ctx, S, eng, wingZ, at);
  } else if (eng.k === "mid_push") {   // Do 335 / P-39 style rear or mid engine: prop at tail
    const pv = H.buildPropellerPivot(ctx.accent, 0, at(0.02).y + 0.1, zTail - 0.3, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.2));
    if (eng.front) {
      const pv2 = H.buildPropellerPivot(ctx.accent, 0, at(1).y, zNose + 0.02, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
      ctx.root.add(pv2); ctx.propPivots.push(pv2);
    }
  } else if (eng.k === "pusher") {
    const pv = H.buildPropellerPivot(ctx.accent, 0, at(0.05).y, zTail - 0.2, S.prop?.n ?? 3, S.prop?.s ?? 1.0);
    pv.rotation.y = Math.PI;
    ctx.root.add(pv); ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(0, at(0.1).y, zTail + 0.3));
  }

  // guns from catalog (barrels at the exact firing positions)
  for (const off of (ctx.def.gunOffsets || [])) {
    const heavy = ctx.def.damage >= 36;
    const bl = heavy ? 1.05 : 0.72, bw = heavy ? 0.13 : 0.09;
    bx(ctx, ctx.root, M.MAT_GUN_BARREL, bw, bw, bl, off[0], off[1], off[2] + bl * 0.25);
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
    const pv = H.buildPropellerPivot(ctx.accent, sg * x, wy, zF + 0.5, S.prop?.n ?? 3, S.prop?.s ?? 0.95);
    ctx.root.add(pv);
    ctx.propPivots.push(pv);
    ctx.smoke.push(new THREE.Vector3(sg * x, wy + 0.05, nz));
  }
}

function buildGlazedNose(ctx, S, at, zNose) {
  const M = ctx.M, G = S.glazedNose;
  const w = G.w ?? 1.5, h = G.h ?? 1.3, len = G.len ?? 1.6, y = G.y ?? 0.0;
  bx(ctx, ctx.root, M.MAT_GLASS, w, h, len, 0, y, zNose + len * 0.5 - 0.15);
  bx(ctx, ctx.root, ctx.base, w + 0.04, 0.08, 0.1, 0, y + h * 0.3, zNose + len * 0.5 - 0.15);
  bx(ctx, ctx.root, ctx.base, 0.08, h + 0.04, 0.1, 0, y, zNose + len * 0.5 - 0.15);
  bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.7, 0.18, y - 0.1, zNose + len + 0.1);
}

function buildTurrets(ctx, S, at, zTail, L) {
  const M = ctx.M;
  for (const t of S.turrets) {
    const kind = t[0], tt = t[1];
    const f = at(tt), z = zTail + tt * L;
    if (kind === "dorsal") {
      bx(ctx, ctx.root, M.MAT_GLASS, 0.9, 0.62, 1.0, 0, f.y + f.h * 0.5 + 0.28, z);
      bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.7, 0.14, f.y + f.h * 0.5 + 0.3, z - 0.7);
    } else if (kind === "ball") {
      bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.9, 0.9, 0.9, 0, f.y - f.h * 0.5 - 0.3, z);
      bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.5, 0.08, 0.14, f.y - f.h * 0.5 - 0.8, z);
    } else if (kind === "tail") {
      bx(ctx, ctx.root, M.MAT_GLASS, 0.62, 0.62, 0.9, 0, f.y, z - 0.3);
      bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.7, 0.12, f.y, z - 0.95);
      bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.7, -0.12, f.y, z - 0.95);
    } else if (kind === "waist") {
      for (const sg of sgnList) bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.1, 0.42, 0.62, sg * (f.w * 0.5 + 0.02), f.y + 0.05, z);
    } else if (kind === "nose") {
      bx(ctx, ctx.root, M.MAT_GLASS, 0.7, 0.6, 0.8, 0, f.y + 0.1, z);
      bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.08, 0.08, 0.7, 0.1, f.y + 0.1, z + 0.7);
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
      H.addWingInsignia(grp, ctx.def.nation, sg * outer * 0.35, W.th * 0.02, Ct * 0.35 - lerp(Ct, tipC, 0.35) * 0.5, W.th);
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

  // underwing engine pods (Me 262, Meteor, Canberra, Il-28, Ar 234 …)
  if (S.pods) {
    for (const sg of sgnList) {
      const px = S.pods.x ?? 2.4, py = W.y + (S.pods.dy ?? -0.34), pz = W.z + (S.pods.dz ?? 0.2);
      const pl = S.pods.len ?? 2.6, pw = S.pods.w ?? 0.92;
      podRound(ctx, ctx.root, ctx.base, pw, pw, pl, sg * px, py, pz);
      bx(ctx, ctx.root, M.MAT_RADIATOR, pw * 0.7, pw * 0.7, 0.1, sg * px, py, pz + pl * 0.5 + 0.02);
      podRound(ctx, ctx.root, M.MAT_NOZZLE, pw * 0.7, pw * 0.7, 0.34, sg * px, py, pz - pl * 0.5 - 0.1);
      if (S.pods.ab !== false) { const ab = H.buildAfterburnerPlume(sg * px, py, pz - pl * 0.5 - 0.3, false, 0.7); ctx.root.add(ab); ctx.ab.push(ab); }
      ctx.smoke.push(new THREE.Vector3(sg * px, py, pz - pl * 0.5));
    }
  }

  // guns / catalog barrels
  for (const off of (ctx.def.gunOffsets || [])) {
    const heavy = ctx.def.damage >= 36;
    bx(ctx, ctx.root, M.MAT_GUN_BARREL, heavy ? 0.14 : 0.1, heavy ? 0.14 : 0.1, heavy ? 1.0 : 0.7, off[0], off[1], off[2] + 0.2);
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

function buildIntakes(ctx, S, at, zTail, L, fW) {
  const M = ctx.M;
  const I = S.intake;
  if (!I) return;
  const kind = I.k;
  const t = I.t ?? 0.72, f = at(t), z = zTail + t * L;
  const len = I.len ?? 2.4;
  if (kind === "nose") {
    // open nose intake: lip + dark hole (MiG-15/F-86/Meteor-style)
    const fn = at(1.0), zn = zTail + L;
    bx(ctx, ctx.root, ctx.accent, fn.w * 0.92, fn.h * 0.92, 0.3, 0, fn.y, zn - 0.1);
    bx(ctx, ctx.root, M.MAT_RADIATOR, fn.w * 0.58, fn.h * 0.58, 0.08, 0, fn.y, zn + 0.08);
    if (I.cone) podBox(ctx, ctx.root, ctx.base, fn.w * 0.28, fn.h * 0.28, 0.55, 0, fn.y, zn + 0.28);   // shock cone (MiG-21)
  } else if (kind === "side") {  // F-4 / F-15 / MiG-25 / Tornado: rectangular side intakes
    const iw = I.w ?? 0.82, ih = I.h ?? f.h * 0.78;
    for (const sg of sgnList) {
      const x = sg * (f.w * 0.5 + iw * 0.36);
      podBox(ctx, ctx.root, ctx.base, iw, ih, len, x, f.y - 0.04, z);
      bx(ctx, ctx.root, M.MAT_RADIATOR, iw * 0.78, ih * 0.74, 0.1, x, f.y - 0.04, z + len * 0.5 + 0.02);
      if (I.ramp) bx(ctx, ctx.root, ctx.accent, iw * 0.9, 0.08, 0.7, x, f.y + ih * 0.5 + 0.03, z + len * 0.35);
    }
  } else if (kind === "chin") {   // F-16 / MiG-29 chin
    const fy = f.y - f.h * 0.5 - 0.22;
    podBox(ctx, ctx.root, ctx.base, f.w * (I.wMul ?? 0.74), 0.62, len, 0, fy, z);
    bx(ctx, ctx.root, M.MAT_RADIATOR, f.w * (I.wMul ?? 0.74) * 0.82, 0.48, 0.1, 0, fy, z + len * 0.5 + 0.02);
  } else if (kind === "cheek") {  // F/A-18 / Su-27 under-LERX
    const iw = I.w ?? 0.75;
    for (const sg of sgnList) {
      podBox(ctx, ctx.root, ctx.base, iw, f.h * 0.7, len, sg * (f.w * 0.5 + iw * 0.3), f.y - f.h * 0.22, z);
      bx(ctx, ctx.root, M.MAT_RADIATOR, iw * 0.78, f.h * 0.54, 0.1, sg * (f.w * 0.5 + iw * 0.3), f.y - f.h * 0.22, z + len * 0.5 + 0.02);
    }
  } else if (kind === "wingroot") {  // Meteor / Vampire / Hunter / Canberra / Swift: wing-root intakes
    const iw = I.w ?? 0.6;
    for (const sg of sgnList) {
      bx(ctx, ctx.root, ctx.accent, iw, 0.5, 0.5, sg * (fW.w * 0.5 + 0.05), fW.y + 0.1, z + 0.4);
      bx(ctx, ctx.root, M.MAT_RADIATOR, iw * 0.7, 0.36, 0.08, sg * (fW.w * 0.5 + 0.05), fW.y + 0.1, z + 0.66);
    }
  } else if (kind === "dorsal") {  // buried dorsal (A-10 style engines are separate)
    podBox(ctx, ctx.root, ctx.base, f.w * 0.6, 0.5, len, 0, f.y + f.h * 0.5 + 0.2, z);
    bx(ctx, ctx.root, M.MAT_RADIATOR, f.w * 0.5, 0.36, 0.1, 0, f.y + f.h * 0.5 + 0.2, z + len * 0.5 + 0.02);
  } else if (kind === "diamond") { // F-22 / F-35 / J-20 style, shaped cheek intakes
    const iw = I.w ?? 0.7;
    for (const sg of sgnList) {
      podBox(ctx, ctx.root, ctx.base, iw, f.h * 0.72, len, sg * (f.w * 0.5 + iw * 0.2), f.y - 0.05, z, 0, 0, sg * 0.18);
      bx(ctx, ctx.root, M.MAT_RADIATOR, iw * 0.72, f.h * 0.5, 0.08, sg * (f.w * 0.5 + iw * 0.2), f.y - 0.05, z + len * 0.5 + 0.02, 0, 0, sg * 0.18);
    }
  } else if (kind === "twin_belly") {   // Typhoon / Tornado under-fuselage twin
    for (const sg of sgnList) {
      podBox(ctx, ctx.root, ctx.base, 0.66, 0.66, len, sg * 0.42, f.y - f.h * 0.5 - 0.2, z);
      bx(ctx, ctx.root, M.MAT_RADIATOR, 0.5, 0.5, 0.1, sg * 0.42, f.y - f.h * 0.5 - 0.2, z + len * 0.5 + 0.02);
    }
  }
}

function buildJetExtras(ctx, S, at, zTail, zNose, L, W) {
  const M = ctx.M;
  const wi = ctx.wingInfo;
  const half = wi ? wi.half : 5;
  for (const e of (S.ex || [])) {
    const name = Array.isArray(e) ? e[0] : e, arg = Array.isArray(e) ? e[1] : null;
    switch (name) {
      case "tip_tanks": {          // F-84 / Meteor / Sabre fixed tip tanks
        for (const sg of sgnList) bx(ctx, ctx.root, ctx.accent, 0.6, 0.6, 2.6, sg * (half + 0.15), W.y, W.z - 0.4);
        break; }
      case "tip_rails": {          // Sidewinder wing-tip rails (F-16, F-18, F-5)
        for (const sg of sgnList) { bx(ctx, ctx.root, M.MAT_WHITE, 0.14, 0.14, 2.1, sg * (half + 0.1), W.y, W.z - 0.4); bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.12, 0.12, 0.3, sg * (half + 0.1), W.y, W.z + 0.7); }
        break; }
      case "pylons": {             // under-wing stores
        const n = arg || 2;
        for (const sg of sgnList) for (let i = 0; i < n; i++) {
          const fx = 0.28 + i * 0.2;
          bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.14, 0.4, 0.9, sg * half * fx, W.y - 0.28, W.z - fx * 0.8);
          bx(ctx, ctx.root, i % 2 ? M.MAT_WHITE : ctx.accent, 0.24, 0.24, 1.6, sg * half * fx, W.y - 0.58, W.z - fx * 0.8);
        }
        break; }
      case "bombs": {
        const n = arg || 3;
        for (const sg of sgnList) for (let i = 0; i < n; i++) bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.26, 0.26, 0.9, sg * (0.45 + i * 0.4) * Math.min(1, half * 0.3), W.y - 0.55, W.z - 0.2 + (i % 2) * 0.4);
        break; }
      case "belly_tank": {
        bx(ctx, ctx.root, ctx.accent, 0.5, 0.5, 2.2, 0, at(0.5).y - at(0.5).h * 0.5 - 0.35, zTail + L * 0.45);
        break; }
      case "probe": {              // refuelling probe
        const f = at(0.82);
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.07, 0.07, 1.1, f.w * 0.34, f.y + f.h * 0.5 + 0.05, zTail + L * 0.86);
        break; }
      case "pitot": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.06, 0.06, 1.1, 0, at(1).y, zNose + 0.5);
        break; }
      case "radome": {             // big nose radome
        const f = at(0.93);
        bx(ctx, ctx.root, M.MAT_STEALTH_GLASS, f.w * 0.84, f.h * 0.82, 0.9, 0, f.y, zTail + L * 0.97);
        break; }
      case "irst": {
        const f = at(0.88);
        bx(ctx, ctx.root, M.MAT_GLASS, 0.3, 0.3, 0.3, 0, f.y + f.h * 0.5 + 0.15, zTail + L * 0.9);
        break; }
      case "airbrake": {           // dorsal airbrake (F-15 / Su-27 / F-4)
        const f = at(0.4);
        bx(ctx, ctx.root, ctx.base, f.w * 0.5, 0.18, 1.5, 0, f.y + f.h * 0.5 + 0.1, zTail + L * 0.38);
        break; }
      case "spine": {              // dorsal spine (Su-27 / Su-30 / F-16)
        const f = at(0.45);
        bx(ctx, ctx.root, ctx.base, f.w * 0.55, 0.36, L * 0.38, 0, f.y + f.h * 0.5 + 0.1, zTail + L * 0.36);
        break; }
      case "boom_tail": {          // MiG-29/Su-27 style tail stinger / Su-30 boom
        bx(ctx, ctx.root, ctx.base, 0.3, 0.3, 2.1, 0, at(0.2).y + 0.1, zTail - 1.0);
        break; }
      case "ventral_fins": {
        for (const sg of sgnList) bx(ctx, ctx.root, ctx.base, 0.1, 0.8, 1.2, sg * 0.7, at(0.1).y - 0.45, zTail + 0.9, 0, 0, sg * 0.3);
        break; }
      case "hook": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.07, 0.07, 0.9, 0, at(0.06).y - 0.2, zTail + 0.3, 0.18);
        break; }
      case "drag_chute": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.34, 0.3, 0.5, 0, at(0.1).y + 0.2, zTail - 0.3);
        break; }
      case "gun_nose": {            // A-10 gigantic cannon
        bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.34, 0.34, 1.6, 0.14, at(1).y - 0.35, zNose + 0.55);
        break; }
      case "conformal": {
        for (const sg of sgnList) bx(ctx, ctx.root, ctx.base, 0.4, 0.34, L * 0.28, sg * (at(0.5).w * 0.5 + 0.2), at(0.5).y + at(0.5).h * 0.32, zTail + L * 0.4);
        break; }
      case "pod_belly": {
        bx(ctx, ctx.root, M.MAT_DARK_STEEL, 0.3, 0.3, 1.5, 0, at(0.55).y - at(0.55).h * 0.5 - 0.22, zTail + L * 0.5);
        break; }
      case "bomb_bay_glass": {     // canberra / bombers glazed nose
        bx(ctx, ctx.root, M.MAT_GLASS, at(1).w * 0.9, at(1).h * 0.7, 0.8, 0, at(1).y - 0.1, zNose + 0.2);
        break; }
      case "tail_gun": {
        bx(ctx, ctx.root, M.MAT_GUN_BARREL, 0.1, 0.1, 0.9, 0, at(0.02).y, zTail - 0.9);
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
    const pv = H.buildPropellerPivot(ctx.accent, sg * nx, ny, nfront + 0.5, 3, 1.15);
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
