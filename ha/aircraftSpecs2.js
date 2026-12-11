// =========================================================================
// ha/aircraftSpecs2.js — SCULPT overrides on top of aircraftSpecs.js (client only)
// aircraftModels2.js reads specs from here. Every family starts from the blocky spec and is then
// refined with real-airframe detail: side/top outlines (prof2), nose/cowl type, canopy, tail shape...
// Units: blocks (≈ metres at game scale); +z nose, y up. Profiles: see prof2().
// =========================================================================
import { MODEL_OF, SPECS, resolveSpec as resolveBase } from "./aircraftSpecs.js";

// side/top outline helper: rows of [t (0 tail..1 nose), top, bottom, halfWidth]
//   top/bottom are fuselage outline heights in units of fh measured from the thrust axis (y=0),
//   halfWidth is the half-width in units of fw/2 (1 = max). Returns the [t,w,h,y] station list used by the builder.
export const prof2 = (rows) => rows.map(([t, top, bot, wd]) => [t, wd, +(top - bot).toFixed(4), +((top + bot) / 2).toFixed(4)]);

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const stripNew = (v) => { if (!isObj(v)) return v; const { $new, ...r } = v; return r; };
function deepMix(a, b) {
  if (!b) return a;
  const o = { ...a };
  for (const k of Object.keys(b)) {
    if (k === "$new") continue;
    const v = b[k];
    if (isObj(v) && isObj(a[k]) && !v.$new) o[k] = deepMix(a[k], v); else o[k] = stripNew(v);   // {$new:true} replaces the blocky sub-spec instead of merging into it
  }
  return o;
}

// ---- per-family sculpt overrides (merged over the blocky spec)
// ---- reusable side/top outlines [t, top, bottom, halfWidth] (heights in fh from the thrust axis, widths in fw)
const OUT = {
  // liquid-cooled fighter: slender tapering nose, deep cockpit section, long rear taper
  inline: [[0, .10, .02, .10], [.08, .17, 0, .20], [.18, .28, -.10, .40], [.30, .40, -.28, .66], [.42, .48, -.42, .90], [.54, .50, -.46, 1], [.66, .48, -.46, .96], [.78, .42, -.42, .84], [.88, .37, -.36, .72], [.96, .32, -.30, .60], [1, .28, -.26, .52]],
  // mid-engine (P-39 / P-63): short pointed nose, cockpit forward, long engine deck behind
  // deep-chested inline fighter (Hurricane / P-40 / LaGG-3 / Typhoon): big chin, heavier top line
  inlineDeep: [[0, .12, .02, .10], [.08, .20, 0, .20], [.18, .30, -.10, .40], [.30, .42, -.28, .68], [.42, .52, -.44, .92], [.54, .56, -.50, 1], [.66, .54, -.52, .98], [.78, .46, -.50, .88], [.88, .40, -.46, .78], [.96, .34, -.40, .66], [1, .30, -.34, .58]],
  midengine: [[0, .08, 0, .10], [.10, .14, -.06, .26], [.22, .26, -.20, .50], [.36, .42, -.40, .80], [.48, .52, -.50, .96], [.60, .60, -.54, 1], [.70, .52, -.52, .86], [.80, .42, -.46, .68], [.92, .32, -.36, .50], [1, .26, -.26, .38]]
};

// real-metre outline -> station rows. pts: [z from the nose tip (m), top, bottom (m from the thrust axis, up +), halfWidth (m), eU, eD, chine k]
// Lm = real length, k = metres -> game units, hwMax = widest half-width in metres (fw = 2*hwMax*k, fh = 1 so heights are game units)
export const bodyRows = (Lm, k, hwMax, pts) => pts.slice().reverse().map(([z, top, bot, hw, eU, eD, kc]) => [+((Lm - z) / Lm).toFixed(4), +(hw / hwMax).toFixed(4), +((top - bot) * k).toFixed(4), +(((top + bot) / 2) * k).toFixed(4), eU, eD, kc]);

// ---- F-22A Raptor (18.9 m x 13.56 m): chined rounded-diamond forebody, wide flat body, 42-degree trapezoid wing, big all-moving stabs, 27-degree canted fins
const F22 = (() => {
  const Lm = 18.9, k = 15.6 / 18.9, hw = 2.0;
  return {
    L: 15.6, fw: 2 * hw * k, fh: 1, keepTail: true, noseLen: 0.35, exp: 3.2,
    prof: bodyRows(Lm, k, hw, [
      [0.0, 0.26, 0.04, 0.05, 1.6, 1.6, .5], [0.6, 0.46, -0.04, 0.26, 1.6, 1.7, .48], [1.8, 0.72, -0.34, 0.54, 1.7, 1.9, .45],
      [3.0, 0.92, -0.58, 0.80, 1.9, 2.2, .42], [4.4, 1.02, -0.80, 0.96, 2.3, 2.8, .40], [6.0, 1.00, -1.00, 1.06, 2.7, 3.8, .40],
      [7.5, 0.96, -1.06, 1.40, 3.2, 5.0, .38], [9.5, 0.92, -1.06, 1.62, 3.8, 6.0, .37], [11.0, 0.90, -1.04, 1.80, 4.2, 6.5, .37],
      [12.5, 0.88, -1.02, 1.95, 4.6, 7.0, .37], [14.5, 0.86, -0.97, 2.00, 4.8, 7.0, .37], [16.5, 0.82, -0.90, 1.98, 4.8, 7.0, .38],
      [18.0, 0.74, -0.84, 1.82, 4.4, 6.0, .40], [18.9, 0.64, -0.76, 1.62, 3.8, 5.0, .40]]),
    wing: { span: 13.56 * k, root: 9.7 * k, tip: 2.0 * k, sweep: Math.atan(0.9), th: 0.2, y: -0.35 * k, te: 2.5 * k, segs: 4 },
    tail: { kind: "twinc", hs: 8.84 * k, hc: 5.4 * k, hy: 0.02, hz: 3.7 * k, sw: Math.atan(0.9), taper: 0.24, fin: 2.35, fc: 3.5, ccap: 0.3, cap: 0.2, fx: 0.36, fsw: 0.8, ftaper: 0.4, finTilt: 0.47, fz: 3.4 * k + 0.12 },
    canopy: { style: "stealth_bubble", t: 0.73, len: 3.6, h: 0.95, spine: true },
    intake: { k: "diamond", t: 0.602, len: 2.5, w: 0.84, x: 1.25 * k, y: -0.3 * k, h: 1.5 * k, cant: 0.08, rake: 0.1, yaw: 0.3, inward: 0.3, merge: 0.85, exp: 4.4 },
    noz: { n: 2, s: 1, x: 1.0 * k, w: 1.1 * k, h: 0.85 * k, y: 0, exp: 3.4 },
    gear: { x: 1.35, nz: 0.45 * 15.6 - 2.6 }, ex: []
  };
})();


// ---- real-metre planform helpers (z measured from the nose tip, x from the centre-line, k = game units per metre)
// a lifting surface is given by two stations: at the fuselage side (xr: leR/teR) and at the tip (half: leT/teT)
const planform = (Lm, k, { half, xr, leR, teR, leT, teT }) => {
  const sLE = (leT - leR) / (half - xr), sTE = (teT - teR) / (half - xr);
  const le0 = leR - xr * sLE, te0 = teR - xr * sTE;
  return { span: 2 * half * k, root: (te0 - le0) * k, tip: (teT - leT) * k, sweep: Math.atan(sLE), te: (Lm - te0) * k, zc: (Lm - (le0 + te0) / 2) * k, taper: (teT - leT) / (te0 - le0) };
};
const wingBP = (Lm, k, p, extra = {}) => { const q = planform(Lm, k, p); return { $new: true, span: q.span, root: q.root, tip: q.tip, sweep: q.sweep, te: q.te, th: 0.22, segs: 4, ...extra }; };
const stabBP = (Lm, k, p) => { const q = planform(Lm, k, p); return { hs: q.span, hc: q.root, sw: q.sweep, taper: q.taper, hz: q.zc }; };
// fin: root chord leR..teR (m from the nose), tip chord tipC, rise (m above hy at the root), cant = tilt (rad), x = lateral station (m)
const finBP = (Lm, k, { leR, teR, tipC, tipY, hy, tilt = 0, x, hs, lesw }) => {
  const rootC = teR - leR, H = ((tipY - hy) * k + 0.05) / Math.cos(tilt);
  return { fin: +H.toFixed(3), fc: +(rootC * k).toFixed(3), ftaper: +(tipC / rootC).toFixed(3), fsw: lesw, fz: +((Lm - (leR + teR) / 2) * k + 0.12).toFixed(3), fx: hs ? +(x / (hs * 0.5)).toFixed(3) : +((x * k) / 1.5).toFixed(3), finTilt: tilt, cap: 0.6, ccap: 0.6 };
};
const mz = (Lm, k, Lg, zM) => -0.55 * Lg + (Lm - zM) * k;                     // model-space z of a point zM metres behind the nose tip
const tOf = (Lm, k, Lg, zLip, len) => ((Lm - zLip) * k - len * k * 0.5) / Lg;   // intake / canopy centre fraction (0 tail .. 1 nose) for a lip at zLip
const tC = (Lm, Lg, zc) => (Lm - zc) / Lm;                                       // canopy centre fraction

// ---- F-35A/B Lightning II (15.7 m x 10.7 m): short fat body, 34-degree trapezoid wing, big stabs, 20-degree canted fins, DSI bumps, single nozzle
const F35 = (Lg, Lm = 15.7, lift = false) => {
  const k = Lg / Lm, hw = 1.54;
  const stab = stabBP(Lm, k, { half: 3.3, xr: 1.3, leR: 12.5, teR: 14.9, leT: 14.0, teT: 14.9 });
  const hy = -0.15 * k;
  return {
    L: Lg, fw: 2 * hw * k, fh: 1, keepTail: true, noseLen: 0.22, exp: 2.9,
    prof: bodyRows(Lm, k, hw, [
      [0.0, -0.02, -0.30, 0.10, 1.9, 1.9, .5], [0.5, 0.20, -0.52, 0.38, 2.0, 2.1, .5], [1.3, 0.46, -0.70, 0.68, 2.1, 2.3, .48],
      [2.3, 0.66, -0.82, 0.92, 2.2, 2.5, .46], [3.3, 0.80, -0.88, 1.04, 2.4, 2.8, .44], [4.5, 0.90, -0.92, 1.10, 2.5, 3.0, .42],
      [6.0, 0.92, -0.92, 1.14, 2.6, 3.2, .42], [6.9, 0.92, -0.92, 1.30, 2.8, 3.4, .42], [7.6, 0.92, -0.92, 1.46, 2.8, 3.4, .42], [9.2, 0.90, -0.92, 1.54, 3.0, 3.6, .42],
      [10.8, 0.86, -0.88, 1.50, 3.2, 3.8, .42], [12.3, 0.80, -0.82, 1.42, 3.4, 4.0, .42], [13.7, 0.70, -0.74, 1.22, 3.4, 4.0, .42],
      [14.8, 0.56, -0.62, 0.96, 3.4, 4.0, .42], [15.7, 0.46, -0.52, 0.74, 3.4, 4.0, .42]]),
    wing: wingBP(Lm, k, { half: 5.35, xr: 1.5, leR: 6.6, teR: 11.8, leT: 9.2, teT: 10.6 }, { y: -0.2 * k, th: 0.26 }),
    tail: { $new: true, kind: "twinc", ...stab, hy, ...finBP(Lm, k, { leR: 10.9, teR: 14.1, tipC: 1.5, tipY: 2.66, hy: -0.15, tilt: 0.35, x: 1.05, hs: stab.hs / k, lesw: 0.61 }) },
    canopy: { $new: true, style: "stealth_bubble", glass: "stealth", t: tC(Lm, Lg, 4.8), len: 3.2 * k, h: 1.25 * k, spine: true },
    intake: { $new: true, k: "diamond", t: tOf(Lm, k, Lg, 7.0, 2.3), len: 2.3 * k, w: 0.95 * k, h: 1.4 * k, x: 1.33 * k, y: -0.1 * k, cant: 0.1, rake: 0.08, yaw: 0.3, inward: 0.3, merge: 0.9, exp: 4.2 },
    noz: { $new: true, n: 1, w: 1.15 * k, h: 1.15 * k, s: 1.3 },
    gear: { $new: true, x: 1.3 * k, z: mz(Lm, k, Lg, 9.9), nz: mz(Lm, k, Lg, 3.3), y: -1.72 * k + 0.63 },
    ex: lift ? [["lift_fan", { t: tC(Lm, Lg, 6.6), r: 0.55 * k + 0.1 }]] : []
  };
};

// ---- F-14A Tomcat (19.1 m, 19.55 m spread / 11.65 m swept): wide flat body between two engine nacelles, glove + swing wing, tandem canopy, twin fins
const F14 = (() => {
  const Lm = 19.1, Lg = 16, k = Lg / Lm, hw = 1.96;
  const stab = stabBP(Lm, k, { half: 4.9, xr: 1.9, leR: 14.2, teR: 18.4, leT: 18.0, teT: 19.1 });
  const hy = -0.25 * k;
  return {
    L: Lg, fw: 2 * hw * k, fh: 1, keepTail: true, noseLen: 0.4, exp: 3.2,
    prof: bodyRows(Lm, k, hw, [
      [0.0, -0.18, -0.34, 0.07, 1.8, 1.8, .5], [0.8, 0.0, -0.50, 0.30, 1.9, 2.0, .5], [2.0, 0.24, -0.68, 0.52, 2.0, 2.2, .5],
      [3.2, 0.42, -0.82, 0.72, 2.1, 2.4, .5], [4.4, 0.52, -0.88, 0.96, 2.3, 2.8, .5], [5.6, 0.58, -0.90, 1.20, 2.6, 3.4, .48],
      [6.8, 0.60, -0.92, 1.40, 3.0, 4.2, .46], [8.0, 0.64, -0.94, 1.78, 3.4, 5.0, .44], [9.5, 0.66, -0.94, 1.96, 3.8, 5.5, .44],
      [11.5, 0.60, -0.94, 1.96, 3.8, 5.5, .44], [13.0, 0.30, -0.92, 1.80, 3.6, 5.0, .44], [14.5, 0.05, -0.86, 1.40, 3.2, 4.0, .44],
      [15.8, -0.05, -0.78, 0.90, 2.8, 3.0, .45], [17.0, -0.08, -0.70, 0.62, 2.4, 2.6, .45], [18.4, -0.10, -0.62, 0.50, 2.2, 2.4, .5]]),
    wing: { $new: true, span: 20.4 * k, root: 8.2 * k, tip: 1.2 * k, sweep: 0.3, th: 0.22, segs: 4, y: 0.35 * k, swing: true, te: 5.8 * k },
    swing: { $new: true, inner: 2.65 * k, root: 8.2 * k, pivotChord: 4.4 * k, base: 0.35, max: 1.15 },
    tail: { $new: true, kind: "twin", ...stab, hy, ...finBP(Lm, k, { leR: 14.6, teR: 18.8, tipC: 1.3, tipY: 3.1, hy: -0.25, tilt: 0.09, x: 1.55, hs: stab.hs / k, lesw: 0.9 }) },
    canopy: { $new: true, style: "framed", glass: "clear", t: tC(Lm, Lg, 5.5), len: 3.4 * k, h: 1.05 * k, w: 0.5, spine: true },
    intake: { $new: true, k: "side", t: tOf(Lm, k, Lg, 7.9, 2.9), len: 2.9 * k, w: 0.95 * k, h: 1.3 * k, x: 1.55 * k, y: -0.08 * k, rake: 0.1, yaw: 0.04, inward: 0.3, ramp: true, exp: 4.4 },
    twinTail: { $new: true, w: 1.85 * k, h: 1.6 * k, len: 9.0 * k, x: 1.25 * k, y: 0.0, nose: 0.25, tail: 0.92, exp: 2.8 },
    noz: { $new: true, n: 2, x: 1.25 * k, w: 1.4 * k, h: 1.4 * k, y: 0, s: 1.15 },
    gear: { $new: true, x: 1.5 * k, z: mz(Lm, k, Lg, 11.2), nz: mz(Lm, k, Lg, 3.9), y: -1.8 * k + 0.63 },
    ex: [["pylons", 1], "ventral_fins"]
  };
})();


// one-call blueprint: real-metre body rows + planforms -> game-unit spec (z from the nose tip; y from the thrust axis, up +)
const BP = ({ Lm, Lg, hw, rows, wing, swing, wingY = 0, th = 0.22, stab, stabY = 0, fin, tailKind = "twinc", canopy, intake, noz, gear, ex, noseLen = 0.25, exp = 3.0, extra = {}, wingEx = {}, tailEx = {} }) => {
  const k = Lg / Lm;
  const S = { L: Lg, fw: 2 * hw * k, fh: 1, keepTail: true, noseLen, exp, prof: bodyRows(Lm, k, hw, rows), ...extra };
  if (wing) S.wing = wingBP(Lm, k, wing, { y: wingY * k, th, ...wingEx });
  if (swing) {   // variable-geometry: fixed glove (root chord R0 at the centre-line, Ct at the pivot x=inner) + pivoting outer panels
    const sw = swing, outer = (sw.half - sw.inner) / Math.cos(sw.base);
    S.wing = { $new: true, span: 2 * (sw.inner + outer) * k, root: sw.R0 * k, tip: sw.tip * k, sweep: 0.3, th, segs: 4, y: wingY * k, swing: true, te: (Lm - sw.teZ) * k };
    S.swing = { $new: true, inner: sw.inner * k, root: sw.R0 * k, pivotChord: sw.Ct * k, base: sw.base, max: sw.max ?? 1.15 };
  }
  const st = stab ? stabBP(Lm, k, stab) : { hs: 0 };
  const fb = fin && fin.baseY !== undefined ? fin.baseY : stabY;           // fin root height (m) when it is not the tailplane height
  S.tail = { $new: true, kind: tailKind, ...st, hy: stabY * k, ...(fin ? finBP(Lm, k, { hy: fb, hs: stab ? st.hs / k : 0, ...fin }) : {}), ...(fin && fin.baseY !== undefined ? { finY: (fb - stabY) * k } : {}), ...tailEx };
  if (canopy) S.canopy = { $new: true, style: "jet_bubble", glass: "clear", spine: true, ...canopy, t: tC(Lm, Lg, canopy.zc), len: canopy.len * k, h: canopy.h * k };
  if (intake) {
    const I = { ...intake }; const zl = I.zl, ln = I.len; delete I.zl;
    S.intake = { $new: true, ...I, t: tOf(Lm, k, Lg, zl, ln), len: ln * k };
    for (const key of ["w", "h", "x", "y"]) if (I[key] !== undefined) S.intake[key] = I[key] * k;
  }
  if (noz) S.noz = { $new: true, ...noz, ...(noz.x !== undefined ? { x: noz.x * k } : {}), w: (noz.w ?? 1.2) * k, h: (noz.h ?? noz.w ?? 1.2) * k, ...(noz.y !== undefined ? { y: noz.y * k } : {}), ...(noz.off !== undefined ? { off: noz.off * k } : {}),
    ...(noz.list ? { n: "list", list: noz.list.map((q) => ({ x: q.x * k, y: q.y * k, dz: (q.dz ?? 0) * k, w: (q.w ?? noz.w ?? 1.0) * k, h: (q.h ?? q.w ?? noz.h ?? noz.w ?? 1.0) * k, s: q.s, len: q.len && q.len * k })) } : {}) };
  if (gear) S.gear = { $new: true, x: gear.x * k, z: mz(Lm, k, Lg, gear.z), nz: mz(Lm, k, Lg, gear.nz), y: -gear.ground * k + 0.01 + (gear.wh ?? 0.62),
    ...(gear.fuse ? { fuse: true } : {}), ...(gear.ret ? { ret: gear.ret } : {}), ...(gear.nret ? { nret: gear.nret } : {}), ...(gear.wh ? { wh: gear.wh } : {}),
    ...(gear.out ? { out: { x: gear.out.x * k, z: mz(Lm, k, Lg, gear.out.z), w: gear.out.w, d: gear.out.d, aft: gear.out.aft } } : {}),
    ...(gear.tailw ? { tailw: { z: mz(Lm, k, Lg, gear.tailw.z), h: gear.tailw.h } } : {}) };
  if (ex) S.ex = ex;
  return S;
};

// ---- F-15C/E Eagle (19.43 m x 13.05 m): big 38-degree trapezoid wing, tall vertical fins, box intakes with ramps, twin nozzles
const F15 = (Lg = 15.4, ex) => BP({
  Lm: 19.43, Lg, hw: 1.75, ex, wingY: 0.2, stabY: -0.05, th: 0.22,
  rows: [
    [0.0, 0.30, 0.10, 0.06, 1.9, 1.9, .5], [1.0, 0.52, -0.05, 0.28, 2.0, 2.1, .5], [2.6, 0.72, -0.28, 0.50, 2.1, 2.3, .5],
    [4.0, 0.84, -0.55, 0.72, 2.3, 2.6, .5], [5.5, 0.96, -0.80, 0.88, 2.4, 2.8, .5], [7.0, 1.04, -0.92, 1.0, 2.6, 3.0, .48],
    [9.0, 1.06, -0.95, 1.1, 2.8, 3.4, .46], [10.5, 1.02, -0.95, 1.45, 3.0, 3.8, .46], [12.0, 0.96, -0.95, 1.72, 3.0, 4.0, .46],
    [14.5, 0.86, -0.90, 1.72, 3.0, 4.0, .46], [16.5, 0.74, -0.84, 1.56, 3.0, 3.6, .46], [18.2, 0.64, -0.76, 1.42, 3.0, 3.4, .46],
    [19.43, 0.58, -0.70, 1.26, 3.0, 3.2, .46]],
  wing: { half: 6.525, xr: 1.75, leR: 9.4, teR: 14.7, leT: 12.9, teT: 14.8 },
  stab: { half: 4.3, xr: 1.9, leR: 15.5, teR: 18.9, leT: 17.9, teT: 19.1 },
  fin: { leR: 12.9, teR: 17.3, tipC: 1.7, tipY: 3.9, tilt: 0.03, x: 1.9, lesw: 0.65 },
  canopy: { zc: 4.8, len: 3.2, h: 1.05 },
  intake: { k: "side", zl: 7.1, len: 3.3, w: 0.95, h: 1.5, x: 1.5, y: -0.1, rake: 0.1, yaw: 0.03, inward: 0.2, ramp: true, exp: 4.8 },
  noz: { n: 2, x: 0.98, w: 1.35, s: 1, y: 0 },
  gear: { x: 1.15, z: 11.6, nz: 3.7, ground: 1.78 }
});

// ---- F-16C Fighting Falcon (15.0 m x 9.45 m): blended wing/body + LERX, chin intake, single fin, bubble canopy
const F16 = (Lg = 12.6, ex) => BP({
  Lm: 15.03, Lg, hw: 1.06, ex, wingY: -0.15, stabY: -0.1, th: 0.2,
  rows: [
    [0.0, 0.26, 0.10, 0.06, 1.9, 1.9, .5], [0.8, 0.46, -0.04, 0.24, 2.0, 2.1, .5], [2.2, 0.62, -0.26, 0.44, 2.1, 2.3, .5],
    [3.4, 0.72, -0.44, 0.58, 2.3, 2.6, .5], [4.5, 0.82, -0.66, 0.70, 2.4, 2.8, .5], [5.7, 0.92, -0.86, 0.82, 2.5, 3.0, .45],
    [7.0, 0.96, -0.88, 1.0, 2.6, 3.2, .45], [8.5, 0.96, -0.82, 1.06, 2.6, 3.2, .45], [10.0, 0.90, -0.78, 1.04, 2.6, 3.2, .45],
    [12.0, 0.82, -0.74, 0.94, 2.6, 3.0, .45], [13.5, 0.72, -0.68, 0.84, 2.6, 3.0, .45], [15.03, 0.60, -0.60, 0.72, 2.6, 3.0, .45]],
  wing: { half: 4.72, xr: 0.95, leR: 7.8, teR: 12.1, leT: 11.0, teT: 12.0 },
  stab: { half: 2.79, xr: 0.8, leR: 12.2, teR: 14.9, leT: 13.9, teT: 14.9 },
  tailKind: "conv", fin: { leR: 10.5, teR: 14.5, tipC: 1.5, tipY: 3.45, tilt: 0, x: 0, lesw: 0.82 },
  canopy: { zc: 4.6, len: 2.7, h: 0.95, spineLen: 3 },
  intake: { k: "chin", zl: 5.0, len: 2.9, w: 1.15, h: 0.85 },
  noz: { n: 1, w: 1.1 },
  gear: { x: 1.0, z: 9.3, nz: 3.9, ground: 1.45 }
});

// ---- F/A-18C Hornet (17.07 m x 11.1 m): LEX, 20-degree canted twin fins, D-shaped intakes under the LEX, big stabs
const F18 = (Lg = 13.2, ex) => BP({
  Lm: 17.07, Lg, hw: 1.45, ex, wingY: -0.05, stabY: -0.25, th: 0.22,
  rows: [
    [0.0, 0.14, -0.04, 0.06, 1.9, 1.9, .5], [0.9, 0.34, -0.20, 0.30, 2.0, 2.1, .5], [2.6, 0.62, -0.50, 0.58, 2.1, 2.3, .5],
    [3.9, 0.78, -0.70, 0.74, 2.3, 2.6, .5], [5.0, 0.90, -0.80, 0.92, 2.4, 2.8, .5], [6.2, 0.96, -0.84, 1.18, 2.6, 3.0, .48],
    [7.4, 0.98, -0.84, 1.36, 2.7, 3.2, .46], [9.0, 0.98, -0.82, 1.45, 2.8, 3.4, .46], [11.0, 0.92, -0.80, 1.40, 2.8, 3.4, .46],
    [13.0, 0.84, -0.78, 1.30, 2.8, 3.2, .46], [15.0, 0.74, -0.72, 1.18, 2.8, 3.2, .46], [17.07, 0.62, -0.62, 1.0, 2.8, 3.0, .46]],
  wing: { half: 5.57, xr: 1.2, leR: 8.6, teR: 13.2, leT: 10.8, teT: 12.4 },
  stab: { half: 3.29, xr: 1.0, leR: 13.1, teR: 16.4, leT: 15.0, teT: 16.6 },
  fin: { leR: 11.0, teR: 15.2, tipC: 1.6, tipY: 3.2, tilt: 0.36, x: 1.0, lesw: 0.75 },
  canopy: { zc: 4.6, len: 2.9, h: 1.0 },
  intake: { k: "cheek", zl: 7.1, len: 2.7, w: 0.95, h: 1.3, x: 1.08, y: -0.25 },
  noz: { n: 2, x: 0.55, w: 0.95, s: 0.9 },
  gear: { x: 1.2, z: 9.4, nz: 3.5, ground: 1.5 }
});

// ---- Su-27 Flanker (21.9 m with the tail sting x 14.7 m): long ogive nose, LERX, twin engine nacelles, outboard fins, MAD boom
const SU27 = (Lg = 17, ex = [["tip_rails"], ["pylons", 2], "irst"], canard = false) => BP({
  Lm: 21.94, Lg, hw: 2.1, ex, wingY: 0.05, stabY: -0.1, th: 0.22, noseLen: 0.3,
  rows: [
    [0.0, 0.15, -0.05, 0.06, 1.9, 1.9, .5], [1.2, 0.40, -0.22, 0.34, 2.0, 2.1, .5], [3.0, 0.68, -0.50, 0.62, 2.1, 2.3, .5],
    [4.5, 0.86, -0.70, 0.88, 2.3, 2.6, .5], [6.0, 0.96, -0.86, 1.30, 2.6, 3.0, .48], [7.5, 1.0, -0.90, 1.75, 2.8, 3.6, .46],
    [9.0, 1.0, -0.92, 2.0, 3.0, 4.0, .46], [12.0, 0.96, -0.92, 2.1, 3.0, 4.2, .46], [13.8, 0.55, -0.90, 1.6, 3.0, 4.0, .46],
    [15.5, 0.25, -0.85, 1.0, 2.6, 3.0, .46], [17.5, 0.12, -0.78, 0.8, 2.4, 2.6, .46], [19.2, 0.06, -0.55, 0.45, 2.2, 2.4, .5],
    [20.4, 0.18, -0.14, 0.2, 2.0, 2.0, .5], [21.94, 0.16, -0.14, 0.13, 2.0, 2.0, .5]],
  wing: { half: 7.35, xr: 2.0, leR: 9.4, teR: 15.6, leT: 14.2, teT: 15.6 },
  stab: { half: 4.95, xr: 2.0, leR: 17.7, teR: 20.9, leT: 20.0, teT: 21.2 },
  fin: { leR: 15.4, teR: 20.0, tipC: 1.8, tipY: 4.15, tilt: 0.03, x: 2.05, lesw: 0.8 },
  canopy: { zc: 4.9, len: 3.4, h: 1.1 },
  intake: { k: "cheek", zl: 7.3, len: 3.2, w: 1.1, h: 1.5, x: 1.3, y: -0.3, exp: 3.6, cant: 0.1, rake: 0.1, yaw: 0.1 },
  noz: { n: 2, x: 1.15, w: 1.3, s: 1, off: 2.1 },
  gear: { x: 1.3, z: 12.4, nz: 4.3, ground: 1.8 },
  extra: { twinTail: { $new: true, w: 1.9 * Lg / 21.94, h: 1.6 * Lg / 21.94, len: 8.6 * Lg / 21.94, x: 1.2 * Lg / 21.94, y: 0, nose: 0.25, tail: 0.92, exp: 2.8, off: 2.1 * Lg / 21.94 }, ...(canard ? { canards: { t: 0.7, span: 2.4, chord: 1.5, y: 0.5, dih: 0.05 } } : {}) }
});

// ---- MiG-29 Fulcrum (17.3 m x 11.4 m): wide flat body, LERX, rectangular intakes under the strake, nearly vertical twin fins
const MIG29 = () => BP({
  Lm: 17.32, Lg: 14, hw: 1.68, wingY: -0.05, stabY: -0.1, th: 0.22,
  rows: [
    [0.0, 0.18, -0.02, 0.06, 1.9, 1.9, .5], [1.0, 0.40, -0.20, 0.30, 2.0, 2.1, .5], [2.4, 0.66, -0.50, 0.56, 2.1, 2.3, .5],
    [3.8, 0.82, -0.70, 0.78, 2.3, 2.6, .5], [5.0, 0.92, -0.80, 1.02, 2.5, 3.0, .48], [6.2, 0.98, -0.84, 1.30, 2.7, 3.4, .46],
    [7.5, 1.0, -0.86, 1.58, 2.9, 3.8, .46], [9.0, 0.98, -0.86, 1.68, 3.0, 4.0, .46], [11.5, 0.92, -0.86, 1.68, 3.0, 4.0, .46],
    [13.5, 0.84, -0.82, 1.55, 3.0, 3.6, .46], [15.4, 0.72, -0.74, 1.42, 3.0, 3.4, .46], [17.32, 0.62, -0.66, 1.2, 3.0, 3.2, .46]],
  wing: { half: 5.68, xr: 1.6, leR: 7.8, teR: 13.0, leT: 11.1, teT: 12.9 },
  stab: { half: 3.5, xr: 1.55, leR: 13.4, teR: 16.4, leT: 15.2, teT: 16.8 },
  fin: { leR: 12.2, teR: 16.0, tipC: 1.4, tipY: 3.2, tilt: 0.1, x: 1.5, lesw: 0.8 },
  canopy: { zc: 4.3, len: 2.5, h: 0.95 },
  intake: { k: "side", zl: 6.6, len: 3.0, w: 0.95, h: 1.2, x: 1.35, y: -0.3, rake: 0.1, yaw: 0.0, inward: 0.3, exp: 4.2 },
  noz: { n: 2, x: 0.85, w: 1.2, s: 0.95 },
  gear: { x: 1.25, z: 9.6, nz: 3.5, ground: 1.65 }
});

// ---- Eurofighter Typhoon (16.0 m x 10.95 m): cropped delta (53 deg), close-coupled canards, single tall fin, chin intake, no stabs
const TYPH = () => BP({
  Lm: 15.96, Lg: 15.4, hw: 1.24, wingY: -0.05, th: 0.22,
  rows: [
    [0.0, 0.14, -0.04, 0.06, 1.9, 1.9, .5], [1.0, 0.36, -0.22, 0.28, 2.0, 2.1, .5], [2.5, 0.62, -0.50, 0.50, 2.1, 2.3, .5],
    [4.0, 0.80, -0.70, 0.68, 2.3, 2.6, .5], [5.5, 0.90, -0.84, 0.86, 2.4, 2.8, .48], [7.0, 0.94, -0.90, 1.0, 2.6, 3.0, .46],
    [9.0, 0.94, -0.92, 1.14, 2.8, 3.2, .46], [11.0, 0.90, -0.92, 1.24, 2.8, 3.2, .46], [13.0, 0.82, -0.88, 1.2, 2.8, 3.2, .46],
    [14.8, 0.72, -0.80, 1.08, 2.8, 3.0, .46], [15.96, 0.62, -0.70, 0.96, 2.8, 3.0, .46]],
  wing: { half: 5.475, xr: 1.1, leR: 8.0, teR: 15.2, leT: 13.8, teT: 15.2 },
  tailKind: "conv", fin: { leR: 11.0, teR: 15.2, tipC: 1.4, tipY: 3.6, tilt: 0, x: 0, lesw: 0.9 },
  canopy: { zc: 4.5, len: 2.7, h: 1.0 },
  intake: { k: "twin_belly", zl: 6.6, len: 3.0, w: 0.95, h: 0.8, x: 0.5, y: undefined },
  noz: { n: 2, x: 0.55, w: 1.0, s: 0.9 },
  gear: { x: 1.2, z: 9.8, nz: 3.6, ground: 1.6 },
  extra: { canards: { t: (15.96 - 6.1) / 15.96, span: 1.9 * 15.4 / 15.96, chord: 1.5 * 15.4 / 15.96, y: 0.35, dih: 0.05 } }
});

// ---- JAS 39 Gripen C (14.1 m x 8.4 m): compact delta + canards, side intakes, single fin
const GRIPEN = () => BP({
  Lm: 14.1, Lg: 12.4, hw: 0.9, wingY: -0.05, th: 0.2,
  rows: [
    [0.0, 0.16, -0.02, 0.06, 1.9, 1.9, .5], [0.8, 0.34, -0.16, 0.24, 2.0, 2.1, .5], [2.0, 0.56, -0.38, 0.42, 2.1, 2.3, .5],
    [3.4, 0.74, -0.58, 0.62, 2.3, 2.6, .5], [4.6, 0.86, -0.72, 0.80, 2.4, 2.8, .48], [6.0, 0.90, -0.80, 0.90, 2.6, 3.0, .46],
    [8.0, 0.88, -0.82, 0.90, 2.6, 3.0, .46], [10.0, 0.80, -0.78, 0.86, 2.6, 3.0, .46], [12.0, 0.70, -0.70, 0.78, 2.6, 3.0, .46],
    [14.1, 0.56, -0.56, 0.64, 2.6, 3.0, .46]],
  wing: { half: 4.2, xr: 0.8, leR: 7.1, teR: 13.1, leT: 10.5, teT: 11.6 },
  tailKind: "conv", fin: { leR: 9.4, teR: 13.2, tipC: 1.2, tipY: 3.1, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { zc: 3.8, len: 2.4, h: 0.95 },
  intake: { k: "side", zl: 4.6, len: 3.0, w: 0.7, h: 1.0, x: 0.85, y: -0.15, inward: 0.3 },
  noz: { n: 1, w: 0.95 },
  gear: { x: 1.0, z: 8.4, nz: 3.2, ground: 1.4 },
  extra: { canards: { t: (14.1 - 5.2) / 14.1, span: 1.5, chord: 1.3, y: 0.3, dih: 0.05 } }
});

// ---- J-20 (20.3 m x 13.8 m): long chined body, big canards, DSI intakes, cropped delta, canted fins and ventral strakes (no horizontal tail)
const J20 = (Lg = 17, ex) => BP({
  Lm: 20.3, Lg, hw: 1.7, ex, wingY: -0.1, th: 0.2,
  rows: [
    [0.0, 0.14, -0.10, 0.06, 1.8, 1.8, .5], [1.4, 0.44, -0.40, 0.36, 2.0, 2.0, .5], [3.0, 0.72, -0.62, 0.62, 2.2, 2.6, .46],
    [4.6, 0.92, -0.80, 0.88, 2.5, 3.2, .44], [6.2, 1.0, -0.90, 1.12, 2.8, 4.0, .42], [8.0, 1.0, -0.95, 1.40, 3.0, 5.0, .40],
    [10.0, 0.98, -0.95, 1.65, 3.2, 6.0, .38], [12.5, 0.92, -0.92, 1.7, 3.4, 6.0, .38], [15.0, 0.84, -0.86, 1.6, 3.4, 5.0, .4],
    [17.5, 0.76, -0.78, 1.45, 3.4, 4.0, .4], [20.3, 0.64, -0.68, 1.2, 3.4, 3.4, .42]],
  wing: { half: 6.9, xr: 1.7, leR: 10.6, teR: 17.2, leT: 15.8, teT: 17.8 },
  fin: { leR: 14.8, teR: 19.2, tipC: 2.0, tipY: 3.2, tilt: 0.35, x: 1.1, lesw: 0.75 },
  canopy: { zc: 5.6, len: 3.4, h: 1.0, style: "stealth_bubble", glass: "stealth" },
  intake: { k: "diamond", zl: 8.2, len: 3.0, w: 1.0, h: 1.3, x: 1.12, y: -0.35, cant: 0.1, rake: 0.08, yaw: 0.3, inward: 0.3, merge: 0.9, exp: 4.2 },
  noz: { n: 2, x: 0.85, w: 1.2, s: 1 },
  gear: { x: 1.3, z: 12.0, nz: 5.2, ground: 1.75 },
  extra: { canards: { t: (20.3 - 8.2) / 20.3, span: 2.3, chord: 2.0, y: 0.1, dih: -0.2 } }
});

// ---- YF-23 Black Widow (20.6 m x 13.3 m): diamond wing, long beaver-tail rear body, 50-degree V-tail, diamond intakes
const YF23 = (Lg = 15.2) => BP({
  Lm: 20.6, Lg, hw: 1.4, wingY: -0.1, th: 0.22, tailKind: "twinc",
  rows: [
    [0.0, 0.12, -0.08, 0.06, 1.8, 1.8, .5], [1.5, 0.42, -0.42, 0.40, 2.0, 2.2, .5], [3.5, 0.76, -0.62, 0.70, 2.3, 2.8, .46],
    [5.5, 0.92, -0.80, 0.98, 2.6, 3.4, .44], [8.0, 0.96, -0.92, 1.26, 3.0, 4.4, .42], [11.0, 0.94, -0.94, 1.40, 3.2, 5.0, .4],
    [14.0, 0.90, -0.90, 1.40, 3.2, 5.0, .4], [17.0, 0.76, -0.76, 1.1, 3.2, 4.0, .42], [19.5, 0.52, -0.52, 0.7, 3.0, 3.4, .45],
    [20.6, 0.40, -0.40, 0.5, 3.0, 3.0, .5]],
  wing: { half: 6.65, xr: 1.4, leR: 9.5, teR: 18.0, leT: 14.2, teT: 15.7 },
  fin: { leR: 14.2, teR: 18.7, tipC: 2.2, tipY: 2.1, tilt: 0.87, x: 0.9, lesw: 0.9 },
  canopy: { zc: 6.6, len: 3.0, h: 0.9, style: "stealth_bubble", glass: "stealth" },
  intake: { k: "diamond", zl: 9.6, len: 3.4, w: 1.0, h: 1.2, x: 1.15, y: -0.25, cant: 0.08, rake: 0.08, yaw: 0.25, inward: 0.3, merge: 0.9, exp: 4.2 },
  noz: { n: 2, x: 0.6, w: 1.0, s: 1, y: 0.2 },
  gear: { x: 1.4, z: 13.5, nz: 5.5, ground: 1.9 }
});

// ---- Su-57 Felon (20.1 m x 14.1 m): LERX body, two nacelles with a tunnel, diamond intakes, canted fins + all-moving stabs
const SU57 = (Lg = 16.4) => BP({
  Lm: 20.1, Lg, hw: 1.95, wingY: -0.05, stabY: -0.1, th: 0.2,
  rows: [
    [0.0, 0.14, -0.08, 0.06, 1.8, 1.8, .5], [1.4, 0.44, -0.40, 0.38, 2.0, 2.2, .5], [3.0, 0.72, -0.62, 0.64, 2.2, 2.6, .46],
    [4.6, 0.90, -0.80, 0.90, 2.5, 3.2, .44], [6.2, 0.98, -0.90, 1.30, 2.8, 4.0, .42], [8.0, 1.0, -0.94, 1.75, 3.0, 5.0, .40],
    [10.0, 0.98, -0.95, 1.95, 3.2, 5.5, .38], [12.5, 0.92, -0.92, 1.95, 3.2, 5.5, .38], [14.5, 0.55, -0.9, 1.7, 3.2, 5.0, .4],
    [16.5, 0.25, -0.82, 1.2, 3.0, 4.0, .42], [18.5, 0.12, -0.68, 0.8, 2.8, 3.0, .45], [20.1, 0.1, -0.45, 0.5, 2.6, 2.6, .5]],
  wing: { half: 7.05, xr: 1.9, leR: 9.6, teR: 16.0, leT: 14.75, teT: 16.4 },
  stab: { half: 3.55, xr: 2.1, leR: 15.9, teR: 19.0, leT: 18.1, teT: 19.5 },
  fin: { leR: 14.3, teR: 18.6, tipC: 1.7, tipY: 3.15, tilt: 0.4, x: 2.0, lesw: 0.85 },
  canopy: { zc: 5.4, len: 3.6, h: 1.1, style: "stealth_bubble", glass: "stealth" },
  intake: { k: "diamond", zl: 7.8, len: 3.2, w: 1.0, h: 1.35, x: 1.3, y: -0.3, cant: 0.08, rake: 0.08, yaw: 0.2, inward: 0.3, merge: 0.9, exp: 4.0 },
  noz: { n: 2, x: 1.15, w: 1.25, s: 1, off: 0.4 },
  gear: { x: 1.4, z: 12.2, nz: 4.4, ground: 1.6 },
  extra: { twinTail: { $new: true, w: 1.9 * Lg / 20.1, h: 1.55 * Lg / 20.1, len: 6.0 * Lg / 20.1, x: 1.2 * Lg / 20.1, y: 0, nose: 0.25, tail: 0.92, exp: 2.8, off: 0.4 * Lg / 20.1 } }
});


// ---- F-4E Phantom II (19.2 m x 11.7 m): long nose, big ramp intakes, tandem canopy, 12-degree up-folded outer wing, 23-degree drooped stabilator
const F4 = (Lg = 14, ex) => BP({
  Lm: 19.2, Lg, hw: 1.45, ex, wingY: -0.05, stabY: -0.35, th: 0.24, tailKind: "conv",
  rows: [
    [0.0, 0.34, 0.14, 0.07, 1.9, 1.9, .5], [1.0, 0.62, -0.06, 0.32, 2.0, 2.1, .5], [2.4, 0.88, -0.40, 0.55, 2.1, 2.3, .5],
    [3.6, 1.0, -0.62, 0.72, 2.3, 2.6, .5], [5.0, 1.08, -0.80, 0.90, 2.4, 2.8, .5], [6.5, 1.08, -0.90, 1.15, 2.6, 3.0, .48],
    [8.0, 1.06, -0.92, 1.30, 2.8, 3.4, .46], [10.0, 1.0, -0.92, 1.40, 2.9, 3.6, .46], [12.5, 0.95, -0.9, 1.45, 3.0, 3.6, .46],
    [14.5, 0.85, -0.86, 1.38, 3.0, 3.4, .46], [16.5, 0.75, -0.8, 1.22, 3.0, 3.2, .46], [18.2, 0.66, -0.72, 1.05, 3.0, 3.0, .46],
    [19.2, 0.6, -0.66, 0.9, 3.0, 3.0, .46]],
  wing: { half: 5.85, xr: 1.3, leR: 7.6, teR: 14.6, leT: 12.1, teT: 14.5 },
  stab: { half: 2.75, xr: 1.0, leR: 15.4, teR: 18.5, leT: 17.4, teT: 18.9 },
  fin: { leR: 12.4, teR: 17.6, tipC: 1.9, tipY: 3.4, tilt: 0, x: 0, lesw: 0.93 },
  canopy: { zc: 4.2, len: 1.95, h: 0.95, tandem: true, style: "bubble" },
  intake: { k: "side", zl: 6.4, len: 3.6, w: 0.95, h: 1.4, x: 1.2, y: -0.1, rake: 0.1, yaw: 0.0, inward: 0.25, ramp: true, exp: 4.6 },
  noz: { n: 2, x: 0.75, w: 1.2, s: 1 },
  gear: { x: 1.3, z: 11.5, nz: 5.0, ground: 1.65 }
});

// ---- MiG-21 (14.1 m x 7.15 m): needle fuselage, nose intake with shock cone, 57-degree delta wing, delta stabs, tall swept fin
const MIG21 = (Lg = 13, ex) => BP({
  Lm: 14.1, Lg, hw: 0.68, ex, wingY: -0.1, stabY: -0.1, th: 0.16, tailKind: "conv", noseLen: 0.1,
  rows: [
    [0.0, 0.46, -0.46, 0.46, 2.0, 2.0, .5], [0.8, 0.5, -0.5, 0.52, 2.0, 2.0, .5], [2.5, 0.58, -0.62, 0.62, 2.1, 2.2, .5],
    [4.0, 0.64, -0.66, 0.68, 2.2, 2.4, .5], [5.5, 0.64, -0.66, 0.66, 2.3, 2.5, .5], [7.5, 0.6, -0.64, 0.62, 2.3, 2.5, .5],
    [9.5, 0.56, -0.62, 0.58, 2.3, 2.5, .5], [11.5, 0.52, -0.55, 0.52, 2.3, 2.4, .5], [13.0, 0.46, -0.48, 0.44, 2.3, 2.4, .5],
    [14.1, 0.42, -0.42, 0.40, 2.3, 2.4, .5]],
  wing: { half: 3.575, xr: 0.55, leR: 5.0, teR: 10.5, leT: 9.7, teT: 10.5 },
  stab: { half: 2.2, xr: 0.5, leR: 11.0, teR: 13.4, leT: 12.3, teT: 13.6 },
  fin: { leR: 9.4, teR: 13.4, tipC: 1.3, tipY: 2.85, tilt: 0, x: 0, lesw: 0.96 },
  canopy: { zc: 5.0, len: 2.2, h: 0.8, style: "bubble", spine: true },
  noz: { n: 1, w: 0.95 },
  gear: { x: 0.9, z: 7.6, nz: 2.9, ground: 1.25 },
  extra: { keepNose: true }
});

// ---- F-104A Starfighter (16.7 m x 6.6 m): needle body, tiny razor wing, T-tail, side intakes with shock bodies
const F104 = (Lg = 14, ex) => BP({
  Lm: 16.7, Lg, hw: 0.78, ex, wingY: -0.1, th: 0.1, tailKind: "T", stabY: 0.35, noseLen: 0.3,
  rows: [
    [0.0, 0.14, -0.10, 0.05, 1.9, 1.9, .5], [1.2, 0.38, -0.32, 0.26, 2.0, 2.0, .5], [3.0, 0.58, -0.54, 0.44, 2.1, 2.2, .5],
    [4.6, 0.68, -0.66, 0.58, 2.2, 2.4, .5], [6.2, 0.72, -0.72, 0.74, 2.3, 2.6, .5], [8.0, 0.72, -0.72, 0.78, 2.3, 2.6, .5],
    [10.5, 0.68, -0.68, 0.74, 2.3, 2.6, .5], [13.0, 0.6, -0.6, 0.66, 2.3, 2.6, .5], [15.2, 0.5, -0.5, 0.56, 2.3, 2.6, .5],
    [16.7, 0.42, -0.42, 0.48, 2.3, 2.6, .5]],
  wing: { half: 3.3, xr: 0.7, leR: 7.9, teR: 12.0, leT: 9.2, teT: 10.8 },
  stab: { half: 1.85, xr: 0.0, leR: 14.0, teR: 16.4, leT: 15.4, teT: 16.5 },
  fin: { leR: 12.4, teR: 16.4, tipC: 1.8, tipY: 2.85, tilt: 0, x: 0, lesw: 1.0 },
  canopy: { zc: 4.6, len: 2.0, h: 0.75, style: "bubble", spine: false },
  intake: { k: "side", zl: 6.2, len: 2.6, w: 0.7, h: 0.95, x: 0.8, y: -0.05, rake: 0.05, inward: 0.3, exp: 3.6 },
  noz: { n: 1, w: 0.9 },
  gear: { x: 0.8, z: 8.8, nz: 3.8, ground: 1.25 }
});

// ---- Panavia Tornado (16.7 m, 13.9 m spread / 8.6 m swept): wide flat body, glove + swing wing, tailerons, tall fin, side intakes, tandem canopy
const TORNADO = (Lg = 14.6, ex) => BP({
  Lm: 16.72, Lg, hw: 1.5, ex, wingY: 0.15, stabY: -0.4, th: 0.24, tailKind: "conv",
  rows: [
    [0.0, 0.18, -0.12, 0.07, 1.9, 1.9, .5], [1.0, 0.42, -0.38, 0.32, 2.0, 2.1, .5], [2.5, 0.72, -0.62, 0.55, 2.1, 2.3, .5],
    [4.0, 0.9, -0.8, 0.78, 2.3, 2.6, .5], [5.5, 1.0, -0.9, 1.0, 2.5, 3.0, .48], [7.0, 1.0, -0.92, 1.3, 2.8, 3.4, .46],
    [9.0, 0.96, -0.92, 1.5, 3.0, 3.6, .46], [11.5, 0.92, -0.9, 1.5, 3.0, 3.6, .46], [14.0, 0.82, -0.84, 1.4, 3.0, 3.4, .46],
    [16.72, 0.62, -0.65, 1.1, 3.0, 3.0, .46]],
  swing: { half: 6.95, inner: 2.45, R0: 7.0, Ct: 4.0, tip: 1.2, teZ: 13.0, base: 0.44, max: 1.17 },
  stab: { half: 3.4, xr: 0.9, leR: 13.4, teR: 16.4, leT: 15.4, teT: 16.6 },
  fin: { leR: 11.4, teR: 16.0, tipC: 1.5, tipY: 3.95, tilt: 0, x: 0, lesw: 0.95 },
  canopy: { zc: 4.2, len: 3.4, h: 0.95, style: "framed" },
  intake: { k: "side", zl: 6.2, len: 3.4, w: 0.9, h: 1.25, x: 1.2, y: -0.2, rake: 0.1, inward: 0.3, exp: 4.2 },
  noz: { n: 2, x: 0.6, w: 1.1, s: 0.9 },
  gear: { x: 1.3, z: 9.0, nz: 3.9, ground: 1.7 }
});

// ---- MiG-23 (16.7 m, 14.0 m spread / 7.8 m swept): swing wing, huge glove, side intakes, single nozzle, tall fin + dorsal fillet
const MIG23 = (Lg = 14.6, ex) => BP({
  Lm: 16.7, Lg, hw: 1.55, ex, wingY: 0.0, stabY: -0.35, th: 0.24, tailKind: "conv",
  rows: [
    [0.0, 0.30, 0.05, 0.07, 1.9, 1.9, .5], [1.2, 0.6, -0.25, 0.35, 2.0, 2.1, .5], [3.0, 0.88, -0.6, 0.6, 2.2, 2.4, .5],
    [4.5, 0.98, -0.82, 0.8, 2.4, 2.8, .5], [6.0, 1.0, -0.9, 1.0, 2.6, 3.0, .48], [7.5, 1.0, -0.92, 1.3, 2.8, 3.4, .46],
    [9.5, 0.96, -0.92, 1.5, 3.0, 3.6, .46], [12.0, 0.9, -0.9, 1.55, 3.0, 3.6, .46], [14.5, 0.8, -0.82, 1.3, 3.0, 3.4, .46],
    [16.7, 0.7, -0.7, 0.95, 3.0, 3.0, .46]],
  swing: { half: 6.98, inner: 1.8, R0: 7.5, Ct: 3.4, tip: 1.8, teZ: 13.0, base: 0.28, max: 1.26 },
  stab: { half: 2.9, xr: 0.9, leR: 13.6, teR: 16.6, leT: 15.4, teT: 16.7 },
  fin: { leR: 10.6, teR: 15.8, tipC: 1.6, tipY: 3.1, tilt: 0, x: 0, lesw: 0.95 },
  canopy: { zc: 3.9, len: 2.3, h: 0.9 },
  intake: { k: "side", zl: 5.6, len: 3.4, w: 0.9, h: 1.3, x: 1.25, y: -0.1, rake: 0.08, inward: 0.3, exp: 4.2 },
  noz: { n: 1, w: 1.3 },
  gear: { x: 1.3, z: 9.3, nz: 4.0, ground: 1.55 }
});

// ---- MiG-25/31 Foxbat/Foxhound (19.8 m x 14.0 m): huge fixed wing, wedge intakes, twin canted fins, big twin nozzles
const MIG25 = (Lg = 16, ex, tandem = false) => BP({
  Lm: 19.75, Lg, hw: 1.9, ex, wingY: 0.1, stabY: -0.1, th: 0.2,
  rows: [
    [0.0, 0.2, -0.2, 0.08, 1.9, 1.9, .5], [1.2, 0.52, -0.45, 0.34, 2.0, 2.1, .5], [3.0, 0.82, -0.72, 0.62, 2.2, 2.4, .5],
    [4.5, 0.98, -0.9, 0.85, 2.4, 2.8, .5], [6.0, 1.02, -0.98, 1.1, 2.6, 3.2, .48], [7.5, 1.02, -1.0, 1.35, 2.8, 3.6, .46],
    [9.5, 1.0, -1.0, 1.6, 3.0, 4.0, .46], [12.0, 0.96, -0.98, 1.8, 3.0, 4.0, .46], [14.5, 0.9, -0.95, 1.9, 3.0, 4.0, .46],
    [17.0, 0.8, -0.88, 1.75, 3.0, 3.6, .46], [19.0, 0.7, -0.8, 1.5, 3.0, 3.4, .46], [19.75, 0.64, -0.74, 1.35, 3.0, 3.2, .46]],
  wing: { half: 7.0, xr: 1.9, leR: 9.0, teR: 15.8, leT: 13.5, teT: 15.9 },
  stab: { half: 3.6, xr: 1.8, leR: 15.8, teR: 18.8, leT: 17.8, teT: 19.3 },
  fin: { leR: 14.0, teR: 18.6, tipC: 2.0, tipY: 4.6, tilt: 0.14, x: 2.0, lesw: 0.8 },
  canopy: { zc: 4.0, len: tandem ? 1.7 : 1.6, h: 0.75, tandem, style: "bubble" },
  intake: { k: "side", zl: 7.8, len: 3.6, w: 1.0, h: 1.7, x: 1.55, y: 0.0, rake: 0.12, inward: 0.25, ramp: true, exp: 4.6 },
  noz: { n: 2, x: 1.05, w: 1.55, s: 1 },
  gear: { x: 1.5, z: 12.5, nz: 4.5, ground: 1.9 }
});

// ---- J-10A/C Vigorous Dragon (16.4 m x 9.75 m): cropped delta + canards, F-16-like chin intake, single fin
const J10 = (Lg = 14.6, ex) => BP({
  Lm: 16.43, Lg, hw: 1.15, ex, wingY: -0.1, th: 0.2, tailKind: "conv",
  rows: [
    [0.0, 0.26, 0.04, 0.06, 1.9, 1.9, .5], [1.0, 0.5, -0.14, 0.28, 2.0, 2.1, .5], [2.6, 0.72, -0.4, 0.5, 2.1, 2.3, .5],
    [4.0, 0.86, -0.62, 0.7, 2.3, 2.6, .5], [5.5, 0.94, -0.82, 0.88, 2.4, 2.8, .46], [7.0, 0.98, -0.9, 1.05, 2.6, 3.0, .46],
    [9.0, 0.98, -0.88, 1.15, 2.6, 3.2, .46], [11.5, 0.92, -0.84, 1.12, 2.6, 3.2, .46], [14.0, 0.8, -0.76, 1.0, 2.6, 3.0, .46],
    [16.43, 0.64, -0.62, 0.8, 2.6, 3.0, .46]],
  wing: { half: 4.875, xr: 1.0, leR: 8.1, teR: 13.9, leT: 11.35, teT: 12.4 },
  fin: { leR: 10.4, teR: 14.8, tipC: 1.4, tipY: 3.88, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { zc: 4.3, len: 2.7, h: 0.95 },
  intake: { k: "chin", zl: 6.4, len: 3.2, w: 1.3, h: 0.95 },
  noz: { n: 1, w: 1.25 },
  gear: { x: 1.1, z: 9.9, nz: 4.2, ground: 1.55 },
  extra: { canards: { t: (16.43 - 6.1) / 16.43, span: 1.9 * Lg / 16.43, chord: 1.4 * Lg / 16.43, y: 0.3, dih: 0.1 } }
});

// ---- J-35A / FC-31 (16.9 m x 11.5 m): twin-engine stealth fighter, DSI intakes, 28-degree fins
const J35 = (Lg = 15) => BP({
  Lm: 16.9, Lg, hw: 1.5, wingY: -0.15, stabY: -0.1, th: 0.22,
  rows: [
    [0.0, 0.0, -0.28, 0.1, 1.9, 1.9, .5], [1.0, 0.3, -0.55, 0.45, 2.0, 2.1, .5], [2.4, 0.62, -0.78, 0.8, 2.2, 2.5, .46],
    [4.0, 0.84, -0.88, 1.05, 2.4, 2.8, .44], [5.6, 0.94, -0.92, 1.2, 2.6, 3.2, .42], [7.4, 0.96, -0.92, 1.38, 2.8, 3.4, .42],
    [9.5, 0.94, -0.92, 1.5, 3.0, 3.6, .42], [12.0, 0.86, -0.86, 1.46, 3.2, 3.8, .42], [14.5, 0.72, -0.74, 1.2, 3.2, 3.8, .42],
    [16.9, 0.58, -0.6, 0.9, 3.2, 3.6, .42]],
  wing: { half: 5.75, xr: 1.4, leR: 7.4, teR: 13.0, leT: 10.9, teT: 12.4 },
  stab: { half: 3.1, xr: 1.5, leR: 13.2, teR: 15.6, leT: 14.7, teT: 15.8 },
  fin: { leR: 11.6, teR: 15.4, tipC: 1.6, tipY: 3.0, tilt: 0.49, x: 1.2, lesw: 0.8 },
  canopy: { zc: 4.8, len: 3.0, h: 1.0, style: "stealth_bubble", glass: "stealth" },
  intake: { k: "diamond", zl: 7.3, len: 2.6, w: 0.9, h: 1.3, x: 1.3, y: -0.2, cant: 0.1, rake: 0.08, yaw: 0.3, inward: 0.3, merge: 0.9, exp: 4.2 },
  noz: { n: 2, x: 0.65, w: 1.05, s: 1 },
  gear: { x: 1.25, z: 10.2, nz: 3.6, ground: 1.7 }
});


// ---- Su-30 / Su-35 / Su-34 / Su-47 variants of the Flanker layout
const SU30 = (Lg = 17) => { const S = SU27(Lg, undefined, true); S.canopy = { ...S.canopy, len: S.canopy.len * 1.22 }; return S; };
const SU34 = (Lg = 17.6) => BP({
  Lm: 23.3, Lg, hw: 2.1, wingY: 0.05, stabY: -0.1, th: 0.22, noseLen: 0.3,
  rows: [
    [0.0, 0.06, -0.30, 0.22, 2.0, 2.4, .5], [0.9, 0.32, -0.58, 0.70, 2.4, 3.2, .5], [2.0, 0.55, -0.80, 1.02, 2.8, 3.8, .5],
    [3.4, 0.80, -0.92, 1.18, 3.0, 3.8, .5], [4.8, 1.00, -0.95, 1.28, 3.0, 3.6, .5], [6.2, 1.04, -0.95, 1.45, 3.0, 3.6, .48],
    [8.0, 1.0, -0.95, 1.85, 3.0, 3.8, .46], [10.0, 1.0, -0.95, 2.05, 3.0, 4.0, .46], [13.0, 0.96, -0.95, 2.1, 3.0, 4.2, .46],
    [14.6, 0.55, -0.92, 1.6, 3.0, 4.0, .46], [16.5, 0.25, -0.85, 1.0, 2.6, 3.0, .46], [18.5, 0.12, -0.78, 0.8, 2.4, 2.6, .46],
    [20.5, 0.08, -0.55, 0.5, 2.2, 2.4, .5], [22.0, 0.15, -0.15, 0.22, 2.0, 2.0, .5], [23.3, 0.14, -0.14, 0.14, 2.0, 2.0, .5]],
  wing: { half: 7.35, xr: 2.0, leR: 10.0, teR: 16.4, leT: 14.8, teT: 16.4 },
  stab: { half: 4.95, xr: 2.0, leR: 18.3, teR: 21.5, leT: 20.6, teT: 21.8 },
  fin: { leR: 15.9, teR: 20.6, tipC: 1.8, tipY: 4.3, tilt: 0.03, x: 2.05, lesw: 0.8 },
  canopy: { zc: 4.3, len: 3.7, h: 1.0, w: 0.92, style: "greenhouse", glass: "clear", spine: true },
  intake: { k: "cheek", zl: 7.9, len: 3.2, w: 1.1, h: 1.5, x: 1.35, y: -0.3, exp: 3.6, cant: 0.1, rake: 0.1, yaw: 0.1 },
  noz: { n: 2, x: 1.15, w: 1.3, s: 1, off: 2.1 },
  gear: { x: 1.3, z: 13.0, nz: 4.7, ground: 1.8 },
  ex: [["tip_rails"], ["pylons", 2]],
  extra: { twinTail: { $new: true, w: 1.9 * Lg / 23.3, h: 1.6 * Lg / 23.3, len: 9.0 * Lg / 23.3, x: 1.2 * Lg / 23.3, y: 0, nose: 0.25, tail: 0.92, exp: 2.8, off: 2.1 * Lg / 23.3 }, canards: { t: (23.3 - 8.2) / 23.3, span: 2.3 * Lg / 23.3, chord: 1.8 * Lg / 23.3, y: 0.45, dih: 0.05 } }
});
const SU47 = (Lg = 17) => BP({
  Lm: 22.6, Lg, hw: 2.0, wingY: 0.0, stabY: -0.1, th: 0.2, noseLen: 0.3,
  rows: [
    [0.0, 0.15, -0.05, 0.06, 1.9, 1.9, .5], [1.2, 0.40, -0.22, 0.34, 2.0, 2.1, .5], [3.0, 0.68, -0.50, 0.62, 2.1, 2.3, .5],
    [4.5, 0.86, -0.70, 0.88, 2.3, 2.6, .5], [6.0, 0.96, -0.86, 1.30, 2.6, 3.0, .48], [8.0, 1.0, -0.90, 1.75, 2.8, 3.6, .46],
    [10.0, 1.0, -0.92, 1.95, 3.0, 4.0, .46], [13.0, 0.96, -0.92, 2.0, 3.0, 4.2, .46], [15.0, 0.55, -0.9, 1.5, 3.0, 4.0, .46],
    [17.0, 0.25, -0.85, 1.0, 2.6, 3.0, .46], [19.0, 0.12, -0.78, 0.8, 2.4, 2.6, .46], [21.0, 0.08, -0.55, 0.45, 2.2, 2.4, .5],
    [22.6, 0.16, -0.14, 0.13, 2.0, 2.0, .5]],
  wing: { half: 8.35, xr: 1.9, leR: 12.0, teR: 17.8, leT: 9.6, teT: 11.4 },
  stab: { half: 3.6, xr: 2.2, leR: 18.2, teR: 21.5, leT: 20.6, teT: 21.9 },
  fin: { leR: 16.0, teR: 21.0, tipC: 2.0, tipY: 4.2, tilt: 0.03, x: 2.3, lesw: 0.8 },
  canopy: { zc: 4.9, len: 3.4, h: 1.1 },
  intake: { k: "cheek", zl: 7.6, len: 3.2, w: 1.1, h: 1.5, x: 1.3, y: -0.3, exp: 3.6, cant: 0.1, rake: 0.1, yaw: 0.1 },
  noz: { n: 2, x: 1.15, w: 1.3, s: 1, off: 1.6 },
  gear: { x: 1.3, z: 12.8, nz: 4.4, ground: 1.8 },
  ex: [["tip_rails"], ["pylons", 1]],
  extra: { twinTail: { $new: true, w: 1.9 * Lg / 22.6, h: 1.6 * Lg / 22.6, len: 9.0 * Lg / 22.6, x: 1.2 * Lg / 22.6, y: 0, nose: 0.25, tail: 0.92, exp: 2.8, off: 1.6 * Lg / 22.6 }, canards: { t: (22.6 - 8.2) / 22.6, span: 1.9 * Lg / 22.6, chord: 1.9 * Lg / 22.6, y: 0.4, dih: 0.05 } }
});

// ---- A-10A Thunderbolt II (16.3 m x 17.5 m): straight thick wing, engine pods on pylons high on the rear fuselage, twin fins on the tailplane tips, big bubble canopy
const A10 = (Lg = 14) => { const Lm = 16.26, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.95, wingY: -0.25, stabY: 0.6, th: 0.34, tailKind: "twin", noseLen: 0.35,
  rows: [
    [0.0, 0.12, -0.2, 0.08, 1.9, 1.9, .5], [1.5, 0.36, -0.42, 0.40, 2.0, 2.1, .5], [3.0, 0.62, -0.66, 0.66, 2.1, 2.3, .5],
    [4.5, 0.92, -0.85, 0.85, 2.3, 2.6, .5], [6.0, 1.05, -0.85, 0.95, 2.4, 2.8, .5], [8.0, 0.95, -0.80, 0.92, 2.4, 2.8, .5],
    [10.0, 0.85, -0.72, 0.84, 2.4, 2.8, .5], [12.0, 0.78, -0.64, 0.72, 2.4, 2.8, .5], [14.0, 0.66, -0.54, 0.56, 2.4, 2.6, .5],
    [16.26, 0.5, -0.4, 0.34, 2.4, 2.4, .5]],
  wing: { half: 8.765, xr: 1.0, leR: 5.9, teR: 9.6, leT: 6.6, teT: 8.5 },
  stab: { half: 2.8, xr: 0.4, leR: 13.0, teR: 14.9, leT: 13.2, teT: 14.9 },
  fin: { leR: 12.6, teR: 15.0, tipC: 1.6, tipY: 3.0, tilt: 0.0, x: 2.5, lesw: 0.4 },
  canopy: { zc: 3.9, len: 2.7, h: 1.05, w: 0.8, style: "bubble", spine: true },
  noz: { n: 0 },
  gear: { x: 2.6, z: 6.6, nz: 2.8, ground: 1.45 },
  extra: { pods: { $new: true, x: 1.7 * k, len: 5.0 * k, w: 1.35 * k, y: 0.9 * k, z: mz(Lm, k, Lg, 11.2), link: true, ab: false } }
}); };

// ---- F-89 Scorpion (16.4 m, wing 15.2 m + tip tanks): thin straight wing with wing-root intakes, T-tail, long radome nose, tandem canopy
const F89 = (Lg = 10.4) => BP({
  Lm: 16.4, Lg, hw: 0.95, wingY: -0.2, stabY: 0.0, th: 0.16, tailKind: "T", noseLen: 0.35,
  rows: [
    [0.0, 0.06, -0.06, 0.05, 1.9, 1.9, .5], [1.0, 0.42, -0.40, 0.40, 2.0, 2.0, .5], [2.5, 0.66, -0.62, 0.64, 2.1, 2.2, .5],
    [4.0, 0.86, -0.74, 0.80, 2.2, 2.3, .5], [5.6, 0.98, -0.80, 0.92, 2.3, 2.5, .5], [7.5, 0.98, -0.84, 0.95, 2.4, 2.6, .5],
    [10.0, 0.90, -0.84, 0.95, 2.4, 2.6, .5], [12.5, 0.80, -0.78, 0.88, 2.4, 2.6, .5], [14.6, 0.66, -0.66, 0.76, 2.4, 2.6, .5],
    [16.4, 0.5, -0.5, 0.64, 2.4, 2.6, .5]],
  wing: { half: 7.6, xr: 0.95, leR: 6.4, teR: 10.2, leT: 8.2, teT: 9.9 },
  stab: { half: 3.2, xr: 0.0, leR: 14.4, teR: 16.1, leT: 15.4, teT: 16.2 },
  fin: { leR: 11.6, teR: 16.2, tipC: 1.7, tipY: 3.5, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { zc: 5.0, len: 3.0, h: 0.9, style: "bubble", tandem: true },
  intake: { k: "wingroot", zl: 6.5, len: 2.6, w: 0.8, h: 0.9, x: 1.2, y: -0.2, exp: 3.0 },
  noz: { n: 2, x: 0.42, w: 0.78, s: 0.9 },
  gear: { x: 1.9, z: 8.4, nz: 3.4, ground: 1.9 },
  ex: [["tip_tanks"], ["pylons", 1]]
});

// ---- F-5E/A Tiger II (14.5 m x 8.1 m): small mid-wing trapezoid with LERX, twin engines side by side, side intakes
const F5 = (Lg = 12.4) => BP({
  Lm: 14.45, Lg, hw: 0.78, wingY: -0.15, stabY: -0.05, th: 0.14, tailKind: "conv", noseLen: 0.3,
  rows: [
    [0.0, 0.16, -0.06, 0.06, 1.9, 1.9, .5], [1.0, 0.36, -0.22, 0.24, 2.0, 2.1, .5], [2.6, 0.56, -0.46, 0.46, 2.1, 2.3, .5],
    [4.0, 0.68, -0.6, 0.62, 2.2, 2.4, .5], [5.6, 0.72, -0.66, 0.74, 2.3, 2.6, .5], [7.5, 0.72, -0.66, 0.78, 2.4, 2.6, .5],
    [9.5, 0.66, -0.62, 0.76, 2.4, 2.6, .5], [11.5, 0.6, -0.56, 0.68, 2.4, 2.6, .5], [13.2, 0.5, -0.46, 0.56, 2.4, 2.6, .5],
    [14.45, 0.42, -0.4, 0.46, 2.4, 2.6, .5]],
  wing: { half: 4.07, xr: 0.7, leR: 6.6, teR: 9.9, leT: 8.7, teT: 9.6 },
  stab: { half: 2.15, xr: 0.5, leR: 11.4, teR: 13.3, leT: 12.4, teT: 13.4 },
  fin: { leR: 10.4, teR: 13.6, tipC: 1.3, tipY: 2.8, tilt: 0, x: 0, lesw: 0.95 },
  canopy: { zc: 4.2, len: 2.2, h: 0.8, style: "bubble" },
  intake: { k: "side", zl: 5.4, len: 2.6, w: 0.7, h: 0.85, x: 0.75, y: -0.1, rake: 0.06, inward: 0.3, exp: 3.8 },
  noz: { n: 2, x: 0.38, w: 0.75, s: 0.8 },
  gear: { x: 0.9, z: 8.2, nz: 3.2, ground: 1.25 },
  ex: [["tip_rails"], ["pylons", 1]]
});

// ---- A-4B Skyhawk (12.2 m x 8.38 m): small cropped delta wing, slim drooped nose, tall fin, oval intakes at the wing roots, long bubble canopy with a spine hump
const A4 = (Lg = 9.6) => BP({
  Lm: 12.2, Lg, hw: 0.78, wingY: -0.3, stabY: 0.1, th: 0.2, tailKind: "conv", noseLen: 0.3,
  rows: [
    [0.0, 0.10, -0.10, 0.06, 2.0, 2.0, .5], [0.9, 0.34, -0.40, 0.28, 2.0, 2.1, .5], [2.0, 0.58, -0.64, 0.48, 2.1, 2.3, .5],
    [3.2, 0.72, -0.80, 0.62, 2.2, 2.5, .5], [4.6, 0.78, -0.86, 0.76, 2.3, 2.7, .5], [6.4, 0.76, -0.86, 0.78, 2.3, 2.7, .5],
    [8.4, 0.72, -0.80, 0.72, 2.3, 2.6, .5], [10.2, 0.58, -0.64, 0.58, 2.3, 2.5, .5], [11.6, 0.46, -0.48, 0.46, 2.3, 2.4, .5], [12.2, 0.42, -0.44, 0.40, 2.3, 2.4, .5]],
  wing: { half: 4.19, xr: 0.7, leR: 5.15, teR: 9.44, leT: 7.42, teT: 8.63 },
  stab: { half: 1.8, xr: 0.4, leR: 9.9, teR: 11.8, leT: 10.9, teT: 11.8 },
  fin: { leR: 8.3, teR: 11.7, tipC: 1.4, tipY: 3.2, baseY: 0.7, tilt: 0, x: 0, lesw: 0.66 },
  canopy: { zc: 3.3, len: 2.3, h: 0.7, spine: true, spineLen: 4 },
  intake: { k: "side", zl: 3.7, len: 1.9, w: 0.58, h: 0.86, x: 0.64, y: -0.06, rake: 0.05, inward: 0.15, exp: 2.5 },
  noz: { n: 1, w: 0.85 },
  gear: { x: 1.2, z: 6.9, nz: 2.0, ground: 1.45 },
  ex: [["pylons", 1], "probe", "hook"]
});

// ---- F-105D Thunderchief (19.6 m x 10.65 m): long "Coke-bottle" body, big wing-root intakes behind the cockpit, 45-degree wing, low stabilators, tall fin, huge nozzle
const F105 = (Lg = 17) => BP({
  Lm: 19.58, Lg, hw: 1.0, wingY: -0.32, stabY: -0.3, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: [["bombs", 3], ["pylons", 1]],
  rows: [
    [0.0, 0.08, -0.12, 0.06, 2.0, 2.0, .5], [1.2, 0.40, -0.48, 0.34, 2.0, 2.1, .5], [2.8, 0.72, -0.80, 0.58, 2.1, 2.3, .5],
    [4.4, 0.94, -0.98, 0.74, 2.3, 2.6, .5], [6.2, 1.02, -1.04, 0.80, 2.4, 2.8, .5], [8.0, 1.02, -1.10, 0.88, 2.4, 2.8, .5],
    [10.0, 1.0, -1.12, 0.92, 2.4, 2.8, .5], [12.0, 0.95, -1.08, 0.82, 2.4, 2.8, .5], [14.0, 0.92, -1.0, 0.76, 2.4, 2.6, .5],
    [16.0, 0.9, -0.95, 0.82, 2.4, 2.6, .5], [18.0, 0.86, -0.9, 0.86, 2.4, 2.6, .5], [19.58, 0.8, -0.82, 0.82, 2.4, 2.6, .5]],
  wing: { half: 5.325, xr: 0.85, leR: 8.7, teR: 13.6, leT: 13.2, teT: 14.8 },
  stab: { half: 2.95, xr: 0.85, leR: 16.6, teR: 19.1, leT: 18.5, teT: 19.55 },
  fin: { leR: 13.4, teR: 18.9, tipC: 1.9, tipY: 4.2, baseY: 0.8, tilt: 0, x: 0, lesw: 0.78 },
  canopy: { zc: 4.6, len: 2.7, h: 0.9, spine: true, spineLen: 5 },
  intake: { k: "side", zl: 6.3, len: 3.2, w: 0.9, h: 1.35, x: 1.25, y: 0.0, rake: 0.08, inward: 0.2, exp: 3.2 },
  noz: { n: 1, w: 1.5, s: 1.3 },
  gear: { x: 1.9, z: 11.6, nz: 4.2, ground: 2.0, fuse: true }
});

// ---- SEPECAT Jaguar GR.1 (15.5 m + probe x 8.69 m): long drooped nose, high swept wing, side intakes ahead of the wing, twin Adours, anhedral all-moving tail
const JAGUAR = (Lg = 13.6) => BP({
  Lm: 15.52, Lg, hw: 0.95, wingY: 0.45, stabY: -0.3, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: [["pylons", 2], "probe"],
  wingEx: { dih: -0.05 }, tailEx: { hdih: -0.2 },
  rows: [
    [0.0, 0.18, -0.12, 0.06, 2.0, 2.0, .5], [1.0, 0.42, -0.42, 0.30, 2.0, 2.1, .5], [2.3, 0.62, -0.70, 0.50, 2.1, 2.3, .5],
    [3.6, 0.76, -0.86, 0.62, 2.2, 2.5, .5], [5.0, 0.82, -0.92, 0.74, 2.3, 2.7, .5], [6.6, 0.84, -0.96, 0.84, 2.4, 2.8, .5],
    [8.4, 0.84, -0.96, 0.90, 2.4, 2.8, .5], [10.2, 0.82, -0.94, 0.90, 2.4, 2.8, .5], [12.0, 0.78, -0.90, 0.88, 2.4, 2.8, .5],
    [13.8, 0.72, -0.82, 0.84, 2.4, 2.6, .5], [15.52, 0.64, -0.74, 0.78, 2.4, 2.6, .5]],
  wing: { half: 4.345, xr: 0.85, leR: 6.6, teR: 10.5, leT: 9.54, teT: 10.9 },
  stab: { half: 2.18, xr: 0.95, leR: 13.3, teR: 15.3, leT: 14.7, teT: 15.5 },
  fin: { leR: 10.9, teR: 15.4, tipC: 1.7, tipY: 3.25, baseY: 0.7, tilt: 0, x: 0, lesw: 0.745 },
  canopy: { zc: 3.9, len: 2.2, h: 0.7, spine: true, spineLen: 4 },
  intake: { k: "side", zl: 5.3, len: 2.4, w: 0.7, h: 1.0, x: 1.05, y: -0.05, rake: 0.08, inward: 0.2, exp: 3.0 },
  noz: { n: 2, x: 0.56, w: 0.85, s: 0.85 },
  gear: { x: 1.25, z: 9.0, nz: 3.3, ground: 1.75, fuse: true }
});

// ---- Hawker Siddeley Harrier GR.7 (14.1 m x 9.25 m): bulky mid body with big round intakes, high anhedral wing, 4 vectored nozzles, tail boom with drooped tailplane, wing-tip outrigger wheels
const HARRIER = (Lg = 12.4, sea = false) => { const Lm = sea ? 14.5 : 14.1, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.82, wingY: 0.42, stabY: -0.05, th: 0.22, tailKind: "conv", noseLen: 0.3, wingEx: { dih: -0.2 }, tailEx: { hdih: -0.16 },
  ex: [["pylons", 2], "pitot", ["vtol_noz", { z: mz(Lm, k, Lg, 5.75), len: 1.1 * k, r: 0.37 * k, x: 1.0 * k, y: -0.14 * k }]],
  rows: sea ? [
    [0.0, 0.30, -0.34, 0.14, 2.0, 2.0, .5], [0.8, 0.52, -0.56, 0.40, 2.0, 2.1, .5], [1.8, 0.66, -0.68, 0.56, 2.1, 2.3, .5],
    [3.0, 0.76, -0.80, 0.64, 2.3, 2.6, .5], [4.5, 0.80, -0.90, 0.70, 2.4, 2.8, .5], [6.0, 0.80, -0.94, 0.72, 2.4, 3.0, .5],
    [8.0, 0.78, -0.92, 0.72, 2.4, 3.0, .5], [9.7, 0.68, -0.82, 0.66, 2.4, 3.0, .5], [10.8, 0.54, -0.64, 0.52, 2.4, 2.6, .5],
    [12.3, 0.44, -0.46, 0.36, 2.4, 2.4, .5], [14.5, 0.34, -0.30, 0.22, 2.4, 2.4, .5]] : [
    [0.0, 0.20, -0.22, 0.08, 2.0, 2.0, .5], [0.8, 0.42, -0.44, 0.30, 2.0, 2.1, .5], [1.8, 0.62, -0.64, 0.50, 2.1, 2.3, .5],
    [3.0, 0.72, -0.80, 0.62, 2.3, 2.6, .5], [4.4, 0.78, -0.88, 0.68, 2.4, 2.8, .5], [6.0, 0.78, -0.92, 0.72, 2.4, 3.0, .5],
    [8.0, 0.76, -0.90, 0.72, 2.4, 3.0, .5], [9.6, 0.66, -0.80, 0.66, 2.4, 3.0, .5], [10.6, 0.52, -0.62, 0.52, 2.4, 2.6, .5],
    [12.0, 0.42, -0.45, 0.36, 2.4, 2.4, .5], [14.1, 0.34, -0.30, 0.22, 2.4, 2.4, .5]],
  wing: { half: 4.625, xr: 0.85, leR: 5.0, teR: 8.7, leT: 8.0, teT: 9.5 },
  stab: { half: 2.12, xr: 0.3, leR: Lm - 1.75, teR: Lm - 0.2, leT: Lm - 1.0, teT: Lm - 0.15 },
  fin: { leR: Lm - 3.5, teR: Lm - 0.3, tipC: 1.2, tipY: 2.0, baseY: 0.4, tilt: 0, x: 0, lesw: 0.86 },
  canopy: { zc: 3.0, len: 2.4, h: 0.72, spine: true, spineLen: 4 },
  intake: { k: "side", zl: 3.5, len: 2.3, w: 0.84, h: 1.14, x: 0.8, y: -0.04, rake: 0.1, inward: 0.1, exp: 2.6 },
  noz: { list: [{ x: 0.88, y: -0.05, dz: Lm - 10.3 + 0.6 / k, w: 0.6 }, { x: -0.88, y: -0.05, dz: Lm - 10.3 + 0.6 / k, w: 0.6 }] },
  gear: { x: 0.34, z: 6.7, nz: 2.4, ground: 1.55, fuse: true, out: { x: 3.2, z: 8.3, w: 0.36 }, tailw: { z: Lm - 2.0 } }
}); };

// ---- English Electric Lightning F.6 (16.8 m x 10.6 m): nose-intake with shock cone, two Avons stacked in a deep body, 57-degree wing, low tailplane, tall fin, kinked belly tank
const LIGHTNING = (Lg = 15.6) => { const Lm = 16.84, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.98, wingY: -0.12, stabY: -0.72, th: 0.16, tailKind: "conv", noseLen: 0.12,
  rows: [
    [0.0, 0.58, -0.54, 0.58, 2.0, 2.0, .5], [0.7, 0.70, -0.64, 0.68, 2.0, 2.0, .5], [2.0, 0.90, -0.80, 0.76, 2.1, 2.2, .5],
    [3.6, 1.06, -0.94, 0.84, 2.2, 2.4, .5], [5.4, 1.14, -1.02, 0.90, 2.3, 2.6, .5], [7.6, 1.18, -1.10, 0.96, 2.4, 2.8, .5],
    [9.8, 1.16, -1.12, 0.98, 2.4, 2.8, .5], [12.0, 1.08, -1.08, 0.94, 2.4, 2.8, .5], [14.0, 1.0, -1.0, 0.88, 2.4, 2.6, .5],
    [15.6, 0.94, -0.97, 0.80, 2.4, 2.6, .5], [16.84, 0.9, -0.92, 0.70, 2.4, 2.5, .5]],
  wing: { half: 5.31, xr: 0.9, leR: 5.4, teR: 10.9, leT: 12.2, teT: 13.6 },
  stab: { half: 2.6, xr: 0.8, leR: 14.5, teR: 16.9, leT: 16.2, teT: 17.1 },
  fin: { leR: 10.8, teR: 16.6, tipC: 2.0, tipY: 3.9, baseY: 1.0, tilt: 0, x: 0, lesw: 0.91 },
  canopy: { zc: 3.7, len: 2.6, h: 0.82, spine: true, spineLen: 5 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", cone: true } },
  noz: { list: [{ x: 0, y: 0.5, dz: 0, w: 0.95 }, { x: 0, y: -0.5, dz: 0.8 / k, w: 1.0 }], s: 1.0 },
  gear: { x: 1.9, z: 9.2, nz: 3.3, ground: 2.2, ret: "out" },
  ex: [["belly_pack", { z0: mz(Lm, k, Lg, 13.8), z1: mz(Lm, k, Lg, 6.4), w: 1.1 * k, h: 0.8 * k, dy: 0.0 }], "pitot"]
}); };

// ---- Mitsubishi F-2A (15.5 m x 11.1 m): stretched F-16 with a much bigger composite wing, chin intake, bubble canopy, tip rails
const F2 = (Lg = 13.4) => BP({
  Lm: 15.52, Lg, hw: 1.08, wingY: -0.15, stabY: -0.1, th: 0.2, tailKind: "conv", ex: [["tip_rails"], ["pylons", 1], "probe"],
  rows: [
    [0.0, 0.26, 0.10, 0.06, 1.9, 1.9, .5], [0.9, 0.46, -0.04, 0.24, 2.0, 2.1, .5], [2.3, 0.62, -0.26, 0.44, 2.1, 2.3, .5],
    [3.5, 0.72, -0.44, 0.58, 2.3, 2.6, .5], [4.7, 0.82, -0.66, 0.70, 2.4, 2.8, .5], [5.9, 0.92, -0.86, 0.82, 2.5, 3.0, .45],
    [7.2, 0.96, -0.88, 1.0, 2.6, 3.2, .45], [8.8, 0.96, -0.82, 1.06, 2.6, 3.2, .45], [10.3, 0.90, -0.78, 1.04, 2.6, 3.2, .45],
    [12.4, 0.82, -0.74, 0.94, 2.6, 3.0, .45], [13.9, 0.72, -0.68, 0.84, 2.6, 3.0, .45], [15.52, 0.60, -0.60, 0.72, 2.6, 3.0, .45]],
  wing: { half: 5.565, xr: 0.95, leR: 7.4, teR: 12.4, leT: 11.0, teT: 12.55 },
  stab: { half: 2.95, xr: 0.8, leR: 12.6, teR: 15.3, leT: 14.3, teT: 15.3 },
  fin: { leR: 10.7, teR: 15.0, tipC: 1.6, tipY: 3.5, baseY: 0.8, tilt: 0, x: 0, lesw: 0.82 },
  canopy: { zc: 4.8, len: 2.8, h: 0.95, spineLen: 3 },
  intake: { k: "chin", zl: 5.2, len: 3.0, w: 1.2, h: 0.9 },
  noz: { n: 1, w: 1.15 },
  gear: { x: 1.0, z: 9.6, nz: 4.0, ground: 1.45, fuse: true }
});

// ---- F-16XL (16.5 m x 10.4 m): F-16 fuselage stretched 1.4 m with a huge cranked-arrow delta wing (70/50 deg), no tailplane, single fin, chin intake
const F16XL = (Lg = 13.8) => { const Lm = 16.5, k = Lg / Lm; return BP({
  Lm, Lg, hw: 1.06, th: 0.5, tailKind: "conv", ex: [["pylons", 1]],
  rows: [
    [0.0, 0.26, 0.10, 0.06, 1.9, 1.9, .5], [0.9, 0.46, -0.04, 0.24, 2.0, 2.1, .5], [2.4, 0.62, -0.26, 0.44, 2.1, 2.3, .5],
    [3.7, 0.72, -0.44, 0.58, 2.3, 2.6, .5], [4.9, 0.82, -0.66, 0.70, 2.4, 2.8, .5], [6.3, 0.92, -0.86, 0.82, 2.5, 3.0, .45],
    [7.7, 0.96, -0.88, 1.0, 2.6, 3.2, .45], [9.3, 0.96, -0.82, 1.06, 2.6, 3.2, .45], [11.0, 0.90, -0.78, 1.04, 2.6, 3.2, .45],
    [13.2, 0.82, -0.74, 0.94, 2.6, 3.0, .45], [14.8, 0.72, -0.68, 0.84, 2.6, 3.0, .45], [16.5, 0.60, -0.60, 0.72, 2.6, 3.0, .45]],
  fin: { leR: 11.3, teR: 16.0, tipC: 1.5, tipY: 3.5, baseY: 0.8, tilt: 0, x: 0, lesw: 0.82 },
  canopy: { zc: 5.0, len: 2.9, h: 0.95, spineLen: 3 },
  intake: { k: "chin", zl: 5.6, len: 3.2, w: 1.2, h: 0.9 },
  noz: { n: 1, w: 1.15 },
  gear: { x: 1.1, z: 10.8, nz: 4.2, ground: 1.5, fuse: true },
  extra: { wing: { $new: true, span: 10.44 * k, root: 12.65 * k, tip: 2.4 * k, sweep: 0.87, sweepIn: 1.22, sweepOut: 0.87, crank: 0.5, kc: 5.4 * k, th: 0.5, segs: 6, y: -0.3 * k, te: (Lm - 15.4) * k } }
}); };

// ---- Shenyang J-8B Finback (21.6 m x 9.3 m): nose intake with shock cone, long twin-engine body, 60-degree delta wing, mid-set stabs, tall fin, ventral fins
const J8 = (Lg = 20) => { const Lm = 21.6, k = Lg / Lm; return BP({
  Lm, Lg, hw: 1.1, wingY: -0.15, stabY: -0.15, th: 0.18, tailKind: "conv", noseLen: 0.12, ex: [["pylons", 1], "ventral_fins"],
  rows: [
    [0.0, 0.50, -0.50, 0.50, 2.0, 2.0, .5], [1.2, 0.62, -0.62, 0.62, 2.0, 2.0, .5], [3.0, 0.84, -0.78, 0.78, 2.2, 2.3, .5],
    [5.0, 0.98, -0.92, 0.90, 2.3, 2.5, .5], [7.5, 1.02, -0.98, 0.96, 2.4, 2.7, .5], [10.0, 1.0, -1.0, 1.0, 2.4, 2.8, .5],
    [13.0, 0.98, -1.0, 1.06, 2.4, 2.8, .5], [16.0, 0.94, -0.96, 1.08, 2.4, 2.8, .5], [19.0, 0.88, -0.9, 1.06, 2.4, 2.8, .5], [21.6, 0.82, -0.84, 1.0, 2.4, 2.8, .5]],
  wing: { half: 4.67, xr: 0.9, leR: 9.4, teR: 16.4, leT: 16.0, teT: 17.6 },
  stab: { half: 2.95, xr: 1.0, leR: 17.2, teR: 20.4, leT: 19.8, teT: 21.0 },
  fin: { leR: 13.2, teR: 20.2, tipC: 2.6, tipY: 3.6, baseY: 0.9, tilt: 0, x: 0, lesw: 1.02 },
  canopy: { zc: 5.6, len: 2.9, h: 0.88, spine: true, spineLen: 5 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", cone: true } },
  noz: { n: 2, x: 0.78, w: 1.15, s: 1.0 },
  gear: { x: 1.4, z: 11.8, nz: 4.4, ground: 1.9, fuse: true }
}); };

// ---- Sukhoi Su-24M Fencer (22.5 m, 17.6 m spread / 10.4 m swept): wide flat body, side-by-side cockpit, big box intakes under the glove, swing wing, tall fin, low stabs
const SU24 = (Lg = 14.8) => BP({
  Lm: 22.5, Lg, hw: 1.6, wingY: 0.25, stabY: -0.3, th: 0.3, tailKind: "conv", noseLen: 0.3, ex: [["pylons", 2], "pitot"],
  tailEx: { hdih: -0.1 },
  rows: [
    [0.0, 0.22, -0.20, 0.07, 2.0, 2.0, .5], [1.5, 0.58, -0.50, 0.44, 2.1, 2.2, .5], [3.0, 0.84, -0.74, 0.76, 2.3, 2.5, .5],
    [4.6, 1.0, -0.90, 1.0, 2.5, 2.8, .5], [6.5, 1.08, -0.96, 1.2, 2.7, 3.2, .48], [8.5, 1.08, -1.0, 1.4, 2.9, 3.6, .46],
    [11.0, 1.04, -1.0, 1.55, 3.0, 3.8, .46], [14.0, 1.0, -1.0, 1.6, 3.0, 3.8, .46], [17.0, 0.95, -0.96, 1.5, 3.0, 3.6, .46],
    [20.0, 0.86, -0.88, 1.3, 3.0, 3.4, .46], [22.5, 0.8, -0.82, 1.1, 3.0, 3.2, .46]],
  swing: { half: 8.82, inner: 3.4, R0: 14.0, Ct: 5.2, tip: 1.8, teZ: 16.7, base: 0.28, max: 1.2 },
  stab: { half: 3.15, xr: 1.2, leR: 18.4, teR: 21.8, leT: 20.8, teT: 22.3 },
  fin: { leR: 15.5, teR: 22.2, tipC: 2.4, tipY: 3.0, baseY: 1.0, tilt: 0, x: 0, lesw: 1.0 },
  canopy: { zc: 4.7, len: 3.2, h: 0.85, w: 0.92, spine: true, spineLen: 6 },
  intake: { k: "side", zl: 7.6, len: 3.8, w: 1.0, h: 1.3, x: 1.55, y: -0.12, rake: 0.1, inward: 0.25, ramp: true, exp: 4.2 },
  noz: { n: 2, x: 0.8, w: 1.25, s: 1.0 },
  gear: { x: 1.6, z: 12.8, nz: 4.4, ground: 1.9, fuse: true }
});

// ---- Sukhoi Su-7B (17.4 m x 8.9 m): needle fuselage with nose intake + shock cone, 62-degree wing with fences, low stabs, big fin
const SU7 = (Lg = 14) => BP({
  Lm: 16.8, Lg, hw: 0.88, wingY: -0.3, stabY: -0.2, th: 0.2, tailKind: "conv", noseLen: 0.12, ex: [["fences", [0.5]], ["pylons", 2], "drag_chute"],
  rows: [
    [0.0, 0.46, -0.46, 0.46, 2.0, 2.0, .5], [1.5, 0.62, -0.62, 0.62, 2.0, 2.0, .5], [3.0, 0.78, -0.74, 0.76, 2.2, 2.3, .5],
    [4.5, 0.86, -0.82, 0.84, 2.3, 2.5, .5], [6.5, 0.88, -0.86, 0.86, 2.3, 2.5, .5], [9.0, 0.86, -0.84, 0.86, 2.3, 2.5, .5],
    [11.5, 0.8, -0.80, 0.82, 2.3, 2.5, .5], [14.0, 0.74, -0.74, 0.76, 2.3, 2.5, .5], [16.8, 0.68, -0.70, 0.70, 2.3, 2.5, .5]],
  wing: { half: 4.465, xr: 0.85, leR: 6.2, teR: 12.8, leT: 13.0, teT: 14.2 },
  stab: { half: 2.3, xr: 0.8, leR: 14.2, teR: 16.4, leT: 15.8, teT: 16.8 },
  fin: { leR: 11.8, teR: 16.5, tipC: 2.2, tipY: 3.2, baseY: 0.8, tilt: 0, x: 0, lesw: 0.8 },
  canopy: { zc: 4.0, len: 2.2, h: 0.7, spine: true, spineLen: 4 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", cone: true } },
  noz: { n: 1, w: 1.15, s: 1.2 },
  gear: { x: 1.35, z: 10.0, nz: 3.5, ground: 1.55 }
});

// ---- Sukhoi Su-22UM3K (Su-17 family, 18.8 m, 13.8 m spread / 10.0 m swept): nose intake with cone, fixed glove + swing panels, dorsal spine, tandem canopy
const SU22 = (Lg = 14.2) => BP({
  Lm: 18.75, Lg, hw: 0.95, wingY: -0.15, stabY: -0.15, th: 0.24, tailKind: "conv", noseLen: 0.12, ex: [["pylons", 2], "drag_chute"],
  rows: [
    [0.0, 0.52, -0.52, 0.52, 2.0, 2.0, .5], [1.5, 0.66, -0.66, 0.66, 2.0, 2.0, .5], [3.2, 0.84, -0.80, 0.82, 2.2, 2.3, .5],
    [5.0, 0.94, -0.90, 0.92, 2.3, 2.5, .5], [7.5, 0.96, -0.94, 0.96, 2.3, 2.6, .5], [10.5, 0.94, -0.94, 0.96, 2.3, 2.6, .5],
    [13.5, 0.88, -0.88, 0.92, 2.3, 2.6, .5], [16.0, 0.82, -0.82, 0.86, 2.3, 2.6, .5], [18.75, 0.76, -0.76, 0.80, 2.3, 2.6, .5]],
  swing: { half: 6.9, inner: 2.4, R0: 8.6, Ct: 4.4, tip: 1.5, teZ: 13.3, base: 0.49, max: 1.1 },
  stab: { half: 2.5, xr: 0.9, leR: 15.8, teR: 18.2, leT: 17.4, teT: 18.6 },
  fin: { leR: 11.0, teR: 18.5, tipC: 2.3, tipY: 3.4, baseY: 0.9, tilt: 0, x: 0, lesw: 1.0 },
  canopy: { zc: 4.6, len: 2.1, h: 0.68, tandem: true, spine: true, spineLen: 5 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", cone: true } },
  noz: { n: 1, w: 1.2, s: 1.2 },
  gear: { x: 1.5, z: 11.0, nz: 3.8, ground: 1.7 }
});

// ---- Mitsubishi T-2 / F-1 (17.9 m incl. probe x 7.9 m): Jaguar-like twin Adour layout: shoulder swept wing, D-shaped side intakes, tandem (T-2) or single (F-1) canopy
const T2 = (Lg = 13, single = false) => BP({
  Lm: 16.0, Lg, hw: 0.92, wingY: 0.4, stabY: -0.3, th: 0.2, tailKind: "conv", noseLen: 0.3, wingEx: { dih: -0.03 }, tailEx: { hdih: -0.15 },
  ex: single ? [["pylons", 2], "probe"] : [["pylons", 1], "pitot"],
  rows: [
    [0.0, 0.14, -0.10, 0.06, 2.0, 2.0, .5], [1.2, 0.42, -0.40, 0.30, 2.0, 2.1, .5], [2.6, 0.66, -0.70, 0.52, 2.1, 2.3, .5],
    [4.0, 0.78, -0.88, 0.64, 2.2, 2.5, .5], [5.5, 0.82, -0.92, 0.74, 2.3, 2.7, .5], [7.2, 0.84, -0.94, 0.82, 2.4, 2.8, .5],
    [9.0, 0.84, -0.94, 0.88, 2.4, 2.8, .5], [11.0, 0.82, -0.92, 0.90, 2.4, 2.8, .5], [13.0, 0.76, -0.86, 0.88, 2.4, 2.8, .5],
    [14.8, 0.70, -0.80, 0.84, 2.4, 2.6, .5], [16.0, 0.64, -0.74, 0.78, 2.4, 2.6, .5]],
  wing: { half: 3.94, xr: 0.8, leR: 6.9, teR: 11.0, leT: 9.7, teT: 11.2 },
  stab: { half: 2.1, xr: 0.85, leR: 13.4, teR: 15.5, leT: 14.9, teT: 15.7 },
  fin: { leR: 11.2, teR: 15.7, tipC: 1.8, tipY: 3.0, baseY: 0.7, tilt: 0, x: 0, lesw: 0.75 },
  canopy: single ? { zc: 4.4, len: 2.3, h: 0.7, spine: true, spineLen: 4 } : { zc: 4.4, len: 1.9, h: 0.68, tandem: true, spine: true, spineLen: 3 },
  intake: { k: "side", zl: 5.4, len: 2.4, w: 0.62, h: 0.9, x: 0.98, y: -0.05, rake: 0.08, inward: 0.2, exp: 3.0 },
  noz: { n: 2, x: 0.5, w: 0.8, s: 0.8 },
  gear: { x: 1.15, z: 9.2, nz: 3.6, ground: 1.7, fuse: true }
});

// ---- Avro Vulcan B.2 (30.5 m x 33.8 m): compound-sweep delta (52/42 deg) with the wing root thicker than the body, four Olympus in the roots (2 intakes per side), single tall fin, no tailplane
const VULCAN = (Lg = 28) => { const Lm = 30.45, k = Lg / Lm; return BP({
  Lm, Lg, hw: 1.45, th: 1.0, tailKind: "conv", noseLen: 0.3, ex: ["probe", ["wing_intakes", { xs: [2.5 * k, 4.2 * k], w: 1.25 * k, h: 1.15 * k, len: 3.6 * k, dy: -0.05 }]],
  rows: [
    [0.0, 0.34, -0.6, 0.30, 2.0, 2.0, .5], [1.0, 0.85, -0.92, 0.78, 2.0, 2.1, .5], [2.5, 1.18, -1.02, 1.08, 2.1, 2.3, .5],
    [4.5, 1.3, -1.04, 1.22, 2.3, 2.6, .5], [7.0, 1.32, -1.02, 1.32, 2.4, 2.8, .5], [10.0, 1.22, -1.0, 1.42, 2.4, 2.8, .5],
    [15.0, 1.14, -0.98, 1.45, 2.4, 2.8, .5], [20.0, 1.1, -0.96, 1.42, 2.4, 2.8, .5], [25.0, 1.0, -0.92, 1.3, 2.4, 2.8, .5],
    [28.5, 0.85, -0.8, 1.0, 2.4, 2.8, .5], [30.45, 0.5, -0.5, 0.45, 2.4, 2.4, .5]],
  fin: { leR: 20.5, teR: 29.2, tipC: 3.0, tipY: 6.0, baseY: 1.0, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { style: "framed", zc: 5.3, len: 3.0, h: 0.72, w: 0.62, spine: true, spineLen: 5 },
  noz: { list: [{ x: 2.0, y: -0.1, dz: 1.25 + 0.6 / k, w: 1.1 }, { x: -2.0, y: -0.1, dz: 1.25 + 0.6 / k, w: 1.1 }, { x: 3.7, y: -0.1, dz: 1.25 + 0.6 / k, w: 1.1 }, { x: -3.7, y: -0.1, dz: 1.25 + 0.6 / k, w: 1.1 }], s: 1.2 },
  gear: { x: 3.6, z: 21.0, nz: 3.4, ground: 2.2, wh: 1.0 },
  extra: { wing: { $new: true, span: 33.83 * k, root: 20.5 * k, tip: 2.4 * k, sweep: 0.733, sweepIn: 0.907, sweepOut: 0.733, crank: 0.45, kc: 10.8 * k, th: 1.0, segs: 6, y: 0.0, te: (Lm - 29.0) * k }, heavy: true, bomber: true }
}); };

// ---- Xian H-6K (34.8 m x 33 m): Tu-16 airframe with big turbofan nacelles in the wing roots, 35-degree wing, glazed/radome nose, tall fin, high tailplane
const H6 = (Lg = 32) => { const Lm = 34.8, k = Lg / Lm; return BP({
  Lm, Lg, hw: 1.35, wingY: 0.3, stabY: 0.9, th: 0.55, tailKind: "conv", noseLen: 0.35, ex: [["pylons", 2], "probe"],
  rows: [
    [0.0, 0.2, -0.3, 0.12, 2.0, 2.0, .5], [1.5, 0.7, -0.75, 0.6, 2.1, 2.2, .5], [3.5, 1.05, -1.05, 0.98, 2.2, 2.3, .5],
    [6.0, 1.3, -1.25, 1.2, 2.3, 2.5, .5], [10.0, 1.4, -1.3, 1.3, 2.4, 2.6, .5], [16.0, 1.38, -1.3, 1.35, 2.4, 2.6, .5],
    [22.0, 1.3, -1.25, 1.3, 2.4, 2.6, .5], [28.0, 1.1, -1.1, 1.1, 2.4, 2.6, .5], [32.0, 0.8, -0.85, 0.75, 2.4, 2.6, .5], [34.8, 0.5, -0.5, 0.42, 2.4, 2.4, .5]],
  wing: { half: 16.5, xr: 1.3, leR: 14.8, teR: 22.5, leT: 27.0, teT: 29.8 },
  stab: { half: 5.9, xr: 0.6, leR: 29.8, teR: 33.0, leT: 33.0, teT: 34.6 },
  fin: { leR: 25.5, teR: 34.4, tipC: 3.4, tipY: 7.0, baseY: 1.2, tilt: 0, x: 0, lesw: 0.82 },
  canopy: { style: "framed", zc: 5.2, len: 3.2, h: 0.8, w: 0.6, spine: true, spineLen: 3 },
  noz: { n: 0 },
  gear: { x: 4.9, z: 21.5, nz: 5.0, ground: 3.0, wh: 1.15 },
  extra: { pods: { $new: true, x: 2.9 * k, len: 10.5 * k, w: 2.0 * k, dy: -0.2, z: mz(Lm, k, Lg, 20.0), link: true, ab: true }, heavy: true, bomber: true }
}); };

// ---- Ilyushin Il-28 (17.7 m x 21.5 m): straight mid wing with the engines in long under-wing nacelles, glazed nose, tip tanks, tall fin with a mid-set tailplane
const IL28 = (Lg = 16) => { const Lm = 17.65, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.95, wingY: -0.1, stabY: 0.3, th: 0.4, tailKind: "conv", noseLen: 0.4, ex: [["tip_tanks"], ["bomb_bay_glass"]],
  rows: [
    [0.0, 0.3, -0.4, 0.28, 2.0, 2.0, .5], [1.0, 0.7, -0.75, 0.62, 2.1, 2.2, .5], [2.4, 0.92, -0.92, 0.82, 2.2, 2.3, .5],
    [4.5, 1.0, -0.96, 0.92, 2.3, 2.4, .5], [7.0, 0.98, -0.96, 0.95, 2.3, 2.4, .5], [10.0, 0.92, -0.9, 0.9, 2.3, 2.4, .5],
    [13.0, 0.8, -0.78, 0.76, 2.3, 2.4, .5], [15.5, 0.62, -0.6, 0.55, 2.3, 2.3, .5], [17.65, 0.4, -0.4, 0.3, 2.3, 2.3, .5]],
  wing: { half: 10.725, xr: 1.0, leR: 6.8, teR: 11.3, leT: 9.2, teT: 11.4 },
  stab: { half: 3.4, xr: 0.45, leR: 14.6, teR: 16.6, leT: 15.7, teT: 16.7 },
  fin: { leR: 12.2, teR: 17.4, tipC: 1.5, tipY: 4.6, baseY: 0.6, tilt: 0, x: 0, lesw: 0.62 },
  canopy: { style: "framed", zc: 4.4, len: 2.3, h: 0.62, spine: true, spineLen: 3 },
  noz: { n: 0 },
  gear: { x: 3.1, z: 8.3, nz: 3.2, ground: 1.9, wh: 0.8 },
  extra: { pods: { $new: true, x: 3.1 * k, len: 6.8 * k, w: 1.15 * k, dy: -0.3, z: mz(Lm, k, Lg, 9.2), ab: false }, bomber: true }
}); };

// ---- English Electric Canberra B.2 / B-57A (20 m x 19.5 m): thick broad straight wing with forward-swept trailing edge, Avons in mid-wing nacelles, slim round fuselage, glazed nose
const CANBERRA = (Lg = 17) => { const Lm = 19.96, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.95, wingY: -0.05, stabY: 0.3, th: 0.5, tailKind: "conv", noseLen: 0.4, ex: [["bomb_bay_glass"]],
  rows: [
    [0.0, 0.3, -0.4, 0.26, 2.0, 2.0, .5], [1.2, 0.66, -0.72, 0.6, 2.1, 2.2, .5], [2.8, 0.9, -0.92, 0.82, 2.2, 2.3, .5],
    [5.0, 0.96, -0.96, 0.92, 2.3, 2.4, .5], [8.0, 0.95, -0.95, 0.95, 2.3, 2.4, .5], [11.0, 0.92, -0.92, 0.9, 2.3, 2.4, .5],
    [14.0, 0.82, -0.82, 0.78, 2.3, 2.4, .5], [17.0, 0.62, -0.6, 0.55, 2.3, 2.3, .5], [19.96, 0.36, -0.36, 0.28, 2.3, 2.3, .5]],
  wing: { half: 9.75, xr: 0.95, leR: 7.9, teR: 12.6, leT: 9.0, teT: 11.4 },
  stab: { half: 3.2, xr: 0.4, leR: 16.9, teR: 18.9, leT: 18.1, teT: 19.2 },
  fin: { leR: 14.8, teR: 19.6, tipC: 1.6, tipY: 3.1, baseY: 0.6, tilt: 0, x: 0, lesw: 0.6 },
  canopy: { style: "bubble", zc: 4.0, len: 2.4, h: 0.62, spine: true, spineLen: 3 },
  noz: { n: 0 },
  gear: { x: 2.8, z: 10.0, nz: 3.3, ground: 1.95, wh: 0.75 },
  extra: { pods: { $new: true, x: 2.8 * k, len: 5.6 * k, w: 1.3 * k, dy: -0.15, z: mz(Lm, k, Lg, 10.4), ab: false }, bomber: true }
}); };

// ---- Blackburn Buccaneer S.2 (19.3 m x 13.4 m): area-ruled body with a big drooping radome nose, tandem bubble canopy, thin 40-degree shoulder wing, two Speys, tailplane with anhedral
const BUCCANEER = (Lg = 16) => BP({
  Lm: 19.33, Lg, hw: 1.0, wingY: 0.35, stabY: 0.25, th: 0.22, tailKind: "conv", noseLen: 0.35, ex: [["pylons", 2], "probe"], tailEx: { hdih: -0.12 },
  rows: [
    [0.0, 0.25, -0.30, 0.12, 2.0, 2.0, .5], [1.5, 0.75, -0.72, 0.62, 2.1, 2.2, .5], [3.0, 1.0, -0.92, 0.88, 2.3, 2.5, .5],
    [4.5, 1.1, -1.0, 0.95, 2.4, 2.7, .5], [6.0, 1.1, -1.05, 0.95, 2.4, 2.8, .5], [8.0, 1.0, -1.0, 0.85, 2.4, 2.8, .5],
    [10.0, 0.95, -1.08, 0.82, 2.4, 3.0, .5], [12.0, 0.95, -1.1, 0.86, 2.4, 3.0, .5], [14.0, 0.95, -0.98, 0.9, 2.4, 2.8, .5],
    [16.0, 0.92, -0.92, 0.9, 2.4, 2.8, .5], [18.0, 0.85, -0.85, 0.85, 2.4, 2.6, .5], [19.33, 0.75, -0.75, 0.78, 2.4, 2.6, .5]],
  wing: { half: 6.705, xr: 0.9, leR: 8.0, teR: 12.6, leT: 12.9, teT: 14.9 },
  stab: { half: 2.5, xr: 0.8, leR: 16.6, teR: 18.7, leT: 18.2, teT: 19.1 },
  fin: { leR: 13.4, teR: 19.1, tipC: 2.0, tipY: 3.1, baseY: 0.9, tilt: 0, x: 0, lesw: 0.8 },
  canopy: { zc: 4.8, len: 2.2, h: 0.82, tandem: true, spine: true, spineLen: 3 },
  intake: { k: "side", zl: 3.7, len: 2.6, w: 0.7, h: 0.85, x: 1.0, y: -0.2, rake: 0.08, inward: 0.2, exp: 2.8 },
  noz: { n: 2, x: 0.55, w: 0.95, s: 0.9 },
  gear: { x: 1.8, z: 11.5, nz: 3.8, ground: 1.9, fuse: true }
});

// ---- GCAP / Tempest (6th-gen concept, ~17-18 m): tailless cropped delta with a lozenge body, twin canted fins, diamond intakes, twin nozzles
const GCAP = (Lg = 17, tempest = false) => BP({
  Lm: Lg, Lg, hw: 1.7, wingY: -0.25, th: 0.3, tailKind: "twinc", noseLen: 0.35, ex: [],
  rows: [
    [0.0, 0.14, -0.06, 0.05, 1.7, 1.7, .5], [0.9, 0.42, -0.30, 0.28, 1.7, 1.8, .48], [2.4, 0.66, -0.58, 0.56, 1.9, 2.1, .45],
    [4.0, 0.82, -0.78, 0.82, 2.2, 2.6, .42], [6.0, 0.88, -0.88, 1.1, 2.7, 3.4, .4], [8.2, 0.86, -0.9, 1.45, 3.2, 4.4, .38],
    [10.4, 0.84, -0.9, 1.68, 3.6, 5.2, .38], [12.6, 0.8, -0.86, 1.7, 3.8, 5.4, .38], [14.6, 0.74, -0.8, 1.52, 3.6, 5.0, .4],
    [Lg, 0.64, -0.7, 1.05, 3.2, 4.2, .42]],
  wing: { half: 6.4, xr: 1.2, leR: Lg * 0.34, teR: Lg * 0.9, leT: Lg * 0.78, teT: Lg * 0.9 },
  fin: { leR: Lg * 0.76, teR: Lg * 0.99, tipC: 1.1, tipY: 2.3, baseY: 0.4, tilt: tempest ? 0.3 : 0.45, x: 1.5, lesw: 0.75 },
  canopy: { style: "stealth_bubble", glass: "stealth", zc: Lg * 0.3, len: 3.4, h: 1.0, spine: true, spineLen: 3.5 },
  intake: { k: "diamond", zl: Lg * 0.32, len: 2.8, w: 0.9, h: 1.25, x: 1.15, y: -0.28, cant: 0.08, rake: 0.1, yaw: 0.3, inward: 0.3, merge: 0.9, exp: 4.2 },
  noz: { n: 2, x: 0.85, w: 1.1, s: 1.0, exp: 3.4 },
  gear: { x: 1.4, z: Lg * 0.62, nz: Lg * 0.24, ground: 1.6, fuse: true }
});

// ---- Mitsubishi X-2 Shinshin / ATD-X (14.2 m x 9.1 m): small stealth demonstrator: diamond-ish 45-degree wing, all-moving stabs, twin 25-degree canted fins, 3D-vectoring nozzles
const X2 = (Lg = 14.2) => BP({
  Lm: 14.2, Lg, hw: 1.3, wingY: -0.3, stabY: 0.0, th: 0.26, tailKind: "twinc", noseLen: 0.35, ex: [],
  rows: [
    [0.0, 0.20, 0.0, 0.05, 1.7, 1.7, .5], [0.8, 0.42, -0.2, 0.26, 1.8, 1.9, .48], [2.0, 0.62, -0.46, 0.5, 1.9, 2.1, .45],
    [3.2, 0.78, -0.64, 0.7, 2.1, 2.5, .42], [4.6, 0.84, -0.78, 0.84, 2.4, 3.0, .4], [6.4, 0.86, -0.82, 0.96, 2.7, 3.6, .4],
    [8.2, 0.84, -0.84, 1.15, 3.0, 4.2, .38], [10.2, 0.8, -0.84, 1.28, 3.2, 4.6, .38], [12.2, 0.74, -0.8, 1.25, 3.2, 4.4, .38], [14.2, 0.62, -0.7, 1.05, 3.0, 4.0, .4]],
  wing: { half: 4.55, xr: 1.0, leR: 5.6, teR: 11.4, leT: 9.3, teT: 10.9 },
  stab: { half: 2.6, xr: 1.0, leR: 11.2, teR: 13.4, leT: 12.6, teT: 13.6 },
  fin: { leR: 10.4, teR: 13.5, tipC: 1.0, tipY: 2.0, baseY: 0.2, tilt: 0.44, x: 1.0, lesw: 0.78 },
  canopy: { style: "stealth_bubble", glass: "stealth", zc: 4.0, len: 2.8, h: 0.88, spine: true, spineLen: 3 },
  intake: { k: "diamond", zl: 5.4, len: 2.4, w: 0.8, h: 1.2, x: 1.05, y: -0.25, cant: 0.08, rake: 0.1, yaw: 0.3, inward: 0.3, merge: 0.9, exp: 4.0 },
  noz: { n: 2, x: 0.62, w: 0.95, s: 0.9, exp: 3.4 },
  gear: { x: 1.15, z: 8.6, nz: 3.2, ground: 1.4, fuse: true }
});

// ---- Shenyang J-6 / MiG-19S (12.5 m x 9.0 m): 55-degree wing with fences, nose intake with centre bullet, twin engines in the rear body, mid tailplane, ventral fin
const J6 = (Lg = 11.2) => BP({
  Lm: 12.54, Lg, hw: 0.78, wingY: -0.15, stabY: -0.05, th: 0.2, tailKind: "conv", noseLen: 0.12, ex: [["fences", [0.5]], ["pylons", 1], "ventral_fins"],
  rows: [
    [0.0, 0.46, -0.46, 0.46, 2.0, 2.0, .5], [1.2, 0.58, -0.58, 0.58, 2.0, 2.0, .5], [2.8, 0.72, -0.7, 0.72, 2.2, 2.3, .5],
    [4.4, 0.78, -0.76, 0.78, 2.3, 2.5, .5], [6.4, 0.78, -0.76, 0.8, 2.3, 2.5, .5], [8.4, 0.74, -0.72, 0.8, 2.3, 2.5, .5],
    [10.4, 0.66, -0.66, 0.74, 2.3, 2.5, .5], [12.54, 0.58, -0.58, 0.68, 2.3, 2.5, .5]],
  wing: { half: 4.5, xr: 0.7, leR: 4.3, teR: 8.3, leT: 8.5, teT: 10.1 },
  stab: { half: 2.1, xr: 0.5, leR: 9.6, teR: 11.5, leT: 10.9, teT: 12.0 },
  fin: { leR: 8.1, teR: 12.4, tipC: 1.6, tipY: 2.7, baseY: 0.6, tilt: 0, x: 0, lesw: 0.88 },
  canopy: { zc: 3.2, len: 2.0, h: 0.66, spine: true, spineLen: 3 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", cone: false, split: true } },
  noz: { n: 2, x: 0.34, w: 0.6, s: 0.8 },
  gear: { x: 2.0, z: 6.6, nz: 2.5, ground: 1.3 }
});

// ---- Nanchang Q-5 Fantan (15.6 m x 9.7 m): MiG-19 derivative with a long pointed nose, side intakes behind the cockpit, 50-degree wing, twin nozzles
const Q5 = (Lg = 14, long = false) => BP({
  Lm: 15.65, Lg, hw: 0.9, wingY: -0.2, stabY: 0.0, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: long ? [["pylons", 2], "probe", ["fences", [0.5]]] : [["pylons", 1], ["fences", [0.5]]],
  rows: [
    [0.0, 0.10, -0.10, 0.06, 2.0, 2.0, .5], [1.5, 0.46, -0.44, 0.34, 2.0, 2.1, .5], [3.2, 0.72, -0.70, 0.56, 2.2, 2.3, .5],
    [5.0, 0.82, -0.86, 0.70, 2.3, 2.6, .5], [7.0, 0.86, -0.90, 0.78, 2.3, 2.6, .5], [9.0, 0.86, -0.90, 0.82, 2.3, 2.6, .5],
    [11.0, 0.82, -0.86, 0.80, 2.3, 2.6, .5], [13.0, 0.74, -0.78, 0.72, 2.3, 2.5, .5], [15.0, 0.62, -0.66, 0.60, 2.3, 2.5, .5], [15.65, 0.55, -0.58, 0.52, 2.3, 2.5, .5]],
  wing: { half: 4.84, xr: 0.7, leR: 6.0, teR: 10.4, leT: 10.6, teT: 12.2 },
  stab: { half: 2.3, xr: 0.5, leR: 12.4, teR: 14.4, leT: 13.8, teT: 14.9 },
  fin: { leR: 10.8, teR: 15.4, tipC: 1.7, tipY: 3.0, baseY: 0.6, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { zc: 4.4, len: 2.2, h: 0.7, spine: true, spineLen: 3 },
  intake: { k: "side", zl: 5.2, len: 2.4, w: 0.62, h: 0.9, x: 0.85, y: -0.1, rake: 0.06, inward: 0.15, exp: 2.8 },
  noz: { n: 2, x: 0.42, w: 0.72, s: 0.8 },
  gear: { x: 1.65, z: 8.5, nz: 3.4, ground: 1.5 }
});

// ---- Xian JH-7 Flying Leopard (22.3 m incl. probe x 12.8 m): big twin-Spey fighter-bomber, tandem canopy, side intakes behind the cockpit, 45-degree shoulder wing, tall fin with a dorsal spine
const JH7 = (Lg = 16) => BP({
  Lm: 20.8, Lg, hw: 1.4, wingY: 0.3, stabY: -0.3, th: 0.26, tailKind: "conv", noseLen: 0.3, ex: [["pylons", 2], "probe"],
  rows: [
    [0.0, 0.22, -0.14, 0.08, 2.0, 2.0, .5], [1.5, 0.6, -0.5, 0.5, 2.1, 2.2, .5], [3.5, 0.96, -0.85, 0.85, 2.3, 2.5, .5],
    [5.5, 1.1, -1.0, 1.0, 2.5, 2.8, .5], [8.0, 1.12, -1.05, 1.28, 2.8, 3.4, .48], [11.0, 1.1, -1.05, 1.4, 3.0, 3.6, .46],
    [14.0, 1.06, -1.04, 1.4, 3.0, 3.6, .46], [17.0, 1.0, -1.0, 1.35, 3.0, 3.4, .46], [19.0, 0.9, -0.9, 1.2, 3.0, 3.2, .46], [20.8, 0.8, -0.8, 1.0, 3.0, 3.0, .46]],
  wing: { half: 6.4, xr: 1.3, leR: 8.6, teR: 14.6, leT: 13.7, teT: 15.9 },
  stab: { half: 3.0, xr: 1.3, leR: 16.8, teR: 19.8, leT: 18.7, teT: 20.3 },
  fin: { leR: 14.2, teR: 20.6, tipC: 2.4, tipY: 3.6, baseY: 1.0, tilt: 0, x: 0, lesw: 0.95 },
  canopy: { zc: 5.6, len: 2.3, h: 0.82, tandem: true, spine: true, spineLen: 4 },
  intake: { k: "side", zl: 7.6, len: 3.2, w: 0.9, h: 1.2, x: 1.45, y: -0.1, rake: 0.08, inward: 0.25, exp: 3.2 },
  noz: { n: 2, x: 0.7, w: 1.15, s: 1.0 },
  gear: { x: 1.5, z: 12.0, nz: 4.4, ground: 1.9, fuse: true }
});

// ---- Dassault/Dornier Alpha Jet (11.8 m x 9.1 m): high swept wing, twin Larzacs, D-shaped side intakes behind a tandem canopy, tailplane low on the body
const ALPHA = (Lg = 12) => BP({
  Lm: 11.75, Lg, hw: 0.84, wingY: 0.45, stabY: -0.1, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: [["pylons", 1]],
  rows: [
    [0.0, 0.12, -0.10, 0.06, 2.0, 2.0, .5], [1.0, 0.38, -0.40, 0.30, 2.0, 2.1, .5], [2.2, 0.60, -0.66, 0.50, 2.1, 2.3, .5],
    [3.6, 0.75, -0.85, 0.64, 2.2, 2.5, .5], [5.0, 0.80, -0.88, 0.74, 2.3, 2.7, .5], [6.6, 0.80, -0.90, 0.80, 2.4, 2.8, .5],
    [8.2, 0.78, -0.88, 0.82, 2.4, 2.8, .5], [9.8, 0.72, -0.80, 0.78, 2.4, 2.6, .5], [11.0, 0.64, -0.72, 0.72, 2.4, 2.6, .5], [11.75, 0.60, -0.66, 0.68, 2.4, 2.6, .5]],
  wing: { half: 4.555, xr: 0.75, leR: 4.8, teR: 8.3, leT: 7.1, teT: 8.5 },
  stab: { half: 1.9, xr: 0.5, leR: 9.3, teR: 10.9, leT: 10.4, teT: 11.2 },
  fin: { leR: 7.6, teR: 11.6, tipC: 1.4, tipY: 2.9, baseY: 0.6, tilt: 0, x: 0, lesw: 0.72 },
  canopy: { zc: 3.4, len: 1.8, h: 0.62, tandem: true, spine: true, spineLen: 3 },
  intake: { k: "side", zl: 4.6, len: 2.2, w: 0.55, h: 0.85, x: 0.85, y: -0.1, rake: 0.06, inward: 0.15, exp: 2.8 },
  noz: { n: 2, x: 0.45, w: 0.65, s: 0.8 },
  gear: { x: 1.45, z: 6.4, nz: 2.2, ground: 1.55, fuse: true }
});

// ---- JF-17 Thunder (14.9 m x 9.45 m): small F-16-like fighter, big LERX, DSI-style intake bumps under it, single fin, ventral fins
const JF17 = (Lg = 13.6) => BP({
  Lm: 14.93, Lg, hw: 1.0, wingY: -0.15, stabY: -0.1, th: 0.2, tailKind: "conv", ex: [["tip_rails"], ["pylons", 1], "ventral_fins"],
  rows: [
    [0.0, 0.26, 0.10, 0.06, 1.9, 1.9, .5], [0.8, 0.46, -0.04, 0.24, 2.0, 2.1, .5], [2.2, 0.62, -0.26, 0.44, 2.1, 2.3, .5],
    [3.4, 0.72, -0.44, 0.58, 2.3, 2.6, .5], [4.5, 0.82, -0.62, 0.70, 2.4, 2.8, .5], [5.7, 0.90, -0.80, 0.82, 2.5, 3.0, .45],
    [7.0, 0.94, -0.84, 0.96, 2.6, 3.2, .45], [8.5, 0.94, -0.80, 1.0, 2.6, 3.2, .45], [10.0, 0.88, -0.76, 0.96, 2.6, 3.2, .45],
    [12.0, 0.80, -0.72, 0.88, 2.6, 3.0, .45], [13.5, 0.70, -0.66, 0.78, 2.6, 3.0, .45], [14.93, 0.60, -0.60, 0.68, 2.6, 3.0, .45]],
  wing: { half: 4.725, xr: 0.75, leR: 6.6, teR: 10.8, leT: 9.7, teT: 10.9 },
  stab: { half: 2.35, xr: 0.6, leR: 11.3, teR: 13.7, leT: 12.9, teT: 13.9 },
  fin: { leR: 10.2, teR: 14.4, tipC: 1.4, tipY: 3.35, baseY: 0.8, tilt: 0, x: 0, lesw: 0.85 },
  canopy: { zc: 4.4, len: 2.6, h: 0.9, spineLen: 3 },
  intake: { k: "cheek", zl: 5.8, len: 2.4, w: 0.78 },
  noz: { n: 1, w: 1.05 },
  gear: { x: 0.95, z: 9.0, nz: 3.6, ground: 1.4, fuse: true },
  extra: { lerx: { w: 0.75, len: 2.9 } }
});

// ================================================================= first-generation jets (1944-1960) =================================================================
// ---- North American F-86F Sabre (11.43 m x 11.31 m): oval nose intake, bubble canopy, 35-degree wing, all-moving tailplane at mid height, swept fin
const SABRE = (Lg = 11.2) => BP({
  Lm: 11.43, Lg, hw: 0.78, wingY: -0.25, stabY: 0.1, th: 0.2, tailKind: "conv", noseLen: 0.12, ex: [["pylons", 1]],
  rows: [
    [0.0, 0.42, -0.42, 0.42, 2.0, 2.0, .5], [1.0, 0.56, -0.56, 0.56, 2.0, 2.0, .5], [2.4, 0.74, -0.70, 0.68, 2.1, 2.2, .5],
    [4.0, 0.84, -0.80, 0.76, 2.2, 2.4, .5], [5.6, 0.84, -0.82, 0.78, 2.3, 2.5, .5], [7.2, 0.78, -0.80, 0.74, 2.3, 2.5, .5],
    [8.6, 0.68, -0.70, 0.64, 2.3, 2.5, .5], [10.0, 0.54, -0.54, 0.52, 2.3, 2.4, .5], [11.43, 0.40, -0.40, 0.36, 2.3, 2.3, .5]],
  wing: { half: 5.65, xr: 0.75, leR: 4.0, teR: 6.95, leT: 7.7, teT: 9.3 },
  stab: { half: 2.2, xr: 0.4, leR: 9.0, teR: 10.8, leT: 10.2, teT: 11.2 },
  fin: { leR: 7.9, teR: 11.3, tipC: 1.2, tipY: 3.0, baseY: 0.5, tilt: 0, x: 0, lesw: 0.84 },
  canopy: { style: "bubble", zc: 2.9, len: 2.2, h: 0.6, spine: true, spineLen: 3 },
  noz: { n: 1, w: 0.8 },
  gear: { x: 1.55, z: 6.0, nz: 2.0, ground: 1.5 },
  extra: { keepNose: true, intake: { $new: true, k: "nose" } }
});

// ---- MiG-15bis (11.05 m x 10.08 m) / MiG-17 (11.26 m x 9.63 m): fat round body with a split nose intake, 35-45 degree shoulder wing with fences, tailplane half-way up the fin
const MIG15 = (Lg = 10.6, v17 = false) => BP({
  Lm: v17 ? 11.26 : 11.05, Lg, hw: 0.82, wingY: 0.05, stabY: 0.7, th: 0.2, tailKind: "conv", noseLen: 0.12,
  ex: v17 ? [["pylons", 1], ["fences", [0.36, 0.64]]] : [["pylons", 1], ["fences", [0.52]]],
  rows: [
    [0.0, 0.5, -0.5, 0.5, 2.0, 2.0, .5], [0.9, 0.62, -0.62, 0.62, 2.0, 2.0, .5], [2.3, 0.80, -0.74, 0.74, 2.1, 2.2, .5],
    [3.8, 0.88, -0.82, 0.80, 2.2, 2.4, .5], [5.3, 0.88, -0.84, 0.82, 2.3, 2.5, .5], [6.8, 0.82, -0.82, 0.78, 2.3, 2.5, .5],
    [8.2, 0.72, -0.72, 0.68, 2.3, 2.5, .5], [9.6, 0.58, -0.58, 0.56, 2.3, 2.4, .5], [11.05, 0.42, -0.42, 0.4, 2.3, 2.3, .5]],
  wing: v17 ? { half: 4.815, xr: 0.8, leR: 4.0, teR: 7.2, leT: 7.75, teT: 9.05 } : { half: 5.04, xr: 0.8, leR: 4.0, teR: 7.2, leT: 7.2, teT: 8.6 },
  stab: { half: 1.95, xr: 0.3, leR: 9.2, teR: 10.9, leT: 10.3, teT: 11.2 },
  fin: { leR: 7.7, teR: 10.9, tipC: 1.1, tipY: 2.45, baseY: 0.3, tilt: 0, x: 0, lesw: 0.95 },
  canopy: { style: "bubble", zc: 3.0, len: 2.0, h: 0.56, spine: true, spineLen: 3 },
  noz: { n: 1, w: 0.78 },
  gear: { x: 1.9, z: 5.7, nz: 1.9, ground: 1.45 },
  extra: { keepNose: true, intake: { $new: true, k: "nose", split: true } }
});

// ---- Republic F-84G Thunderjet (11.6 m x 11.1 m): fat round body, big nose intake, straight tapered wing with tip tanks, swept fin, tailplane on the fuselage
const F84 = (Lg = 11.4) => BP({
  Lm: 11.6, Lg, hw: 0.85, wingY: -0.15, stabY: 0.45, th: 0.22, tailKind: "conv", noseLen: 0.12, ex: [["tip_tanks"]],
  rows: [
    [0.0, 0.50, -0.50, 0.50, 2.0, 2.0, .5], [1.2, 0.68, -0.68, 0.68, 2.0, 2.0, .5], [2.8, 0.82, -0.78, 0.78, 2.1, 2.2, .5],
    [4.4, 0.86, -0.84, 0.82, 2.2, 2.4, .5], [6.0, 0.86, -0.86, 0.82, 2.3, 2.5, .5], [7.6, 0.82, -0.82, 0.78, 2.3, 2.5, .5],
    [9.0, 0.72, -0.72, 0.68, 2.3, 2.5, .5], [10.4, 0.58, -0.58, 0.52, 2.3, 2.4, .5], [11.6, 0.42, -0.42, 0.36, 2.3, 2.3, .5]],
  wing: { half: 5.55, xr: 0.85, leR: 4.6, teR: 7.5, leT: 5.8, teT: 7.3 },
  stab: { half: 2.3, xr: 0.4, leR: 9.2, teR: 10.8, leT: 9.9, teT: 10.9 },
  fin: { leR: 8.0, teR: 11.4, tipC: 1.3, tipY: 3.1, baseY: 0.5, tilt: 0, x: 0, lesw: 0.7 },
  canopy: { style: "bubble", zc: 3.3, len: 2.3, h: 0.6, spine: true, spineLen: 3 },
  noz: { n: 1, w: 0.85 },
  gear: { x: 1.7, z: 5.8, nz: 2.2, ground: 1.55 },
  extra: { keepNose: true, intake: { $new: true, k: "nose" } }
});

// ---- Lockheed P-80A Shooting Star (10.5 m x 11.8 m): slim round body, big NACA side scoops, thin straight wing with tip tanks, tailplane high on a tall fin
const P80 = (Lg = 10.4) => { const Lm = 10.5, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.76, wingY: -0.2, stabY: 1.0, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: [["tip_tanks"]],
  rows: [
    [0.0, 0.2, -0.2, 0.18, 2.0, 2.0, .5], [1.0, 0.5, -0.5, 0.46, 2.0, 2.0, .5], [2.4, 0.68, -0.66, 0.62, 2.1, 2.2, .5],
    [3.8, 0.76, -0.76, 0.7, 2.2, 2.4, .5], [5.2, 0.78, -0.8, 0.74, 2.3, 2.5, .5], [6.6, 0.74, -0.78, 0.72, 2.3, 2.5, .5],
    [8.0, 0.66, -0.7, 0.62, 2.3, 2.5, .5], [9.4, 0.52, -0.54, 0.46, 2.3, 2.4, .5], [10.5, 0.36, -0.36, 0.3, 2.3, 2.3, .5]],
  wing: { half: 5.9, xr: 0.7, leR: 4.4, teR: 6.9, leT: 4.9, teT: 6.2 },
  stab: { half: 2.2, xr: 0.2, leR: 9.0, teR: 10.5, leT: 9.2, teT: 10.4 },
  fin: { leR: 8.2, teR: 10.5, tipC: 1.2, tipY: 2.3, baseY: 0.4, tilt: 0, x: 0, lesw: 0.75 },
  canopy: { style: "bubble", zc: 3.2, len: 2.2, h: 0.55, spine: true, spineLen: 3 },
  intake: { k: "wingroot", zl: 4.5, len: 1.24 / k, w: 0.7 },
  noz: { n: 1, w: 0.85 },
  gear: { x: 1.35, z: 5.4, nz: 2.2, ground: 1.35 }
}); };

// ---- Grumman F9F-6/8 Cougar (12.6 m x 10.5 m): swept Panther, solid gun nose with wing-root intakes, bubble canopy, tailplane at mid height, big fin
const COUGAR = (Lg = 11.4) => { const Lm = 12.6, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.82, wingY: -0.15, stabY: 0.35, th: 0.22, tailKind: "conv", noseLen: 0.3, ex: [["probe"], "hook"],
  rows: [
    [0.0, 0.24, -0.26, 0.22, 2.0, 2.0, .5], [1.0, 0.56, -0.56, 0.52, 2.0, 2.0, .5], [2.4, 0.74, -0.72, 0.68, 2.1, 2.2, .5],
    [4.0, 0.86, -0.84, 0.78, 2.2, 2.4, .5], [5.6, 0.88, -0.88, 0.82, 2.3, 2.5, .5], [7.4, 0.84, -0.86, 0.8, 2.3, 2.5, .5],
    [9.2, 0.74, -0.76, 0.7, 2.3, 2.5, .5], [11.0, 0.58, -0.6, 0.54, 2.3, 2.4, .5], [12.6, 0.4, -0.4, 0.34, 2.3, 2.3, .5]],
  wing: { half: 5.25, xr: 0.8, leR: 4.6, teR: 8.3, leT: 7.8, teT: 9.7 },
  stab: { half: 2.1, xr: 0.4, leR: 10.2, teR: 11.9, leT: 11.2, teT: 12.2 },
  fin: { leR: 8.9, teR: 12.5, tipC: 1.3, tipY: 2.7, baseY: 0.4, tilt: 0, x: 0, lesw: 0.8 },
  canopy: { style: "bubble", zc: 3.3, len: 2.3, h: 0.6, spine: true, spineLen: 3 },
  intake: { k: "wingroot", zl: 4.6, len: 1.24 / k, w: 0.72 },
  noz: { n: 1, w: 0.9 },
  gear: { x: 1.6, z: 6.6, nz: 2.4, ground: 1.6 }
}); };

// ---- Hawker Hunter F.6 (13.98 m x 10.26 m) / Supermarine Swift F.7 (12.6 m x 9.85 m): 35-degree wing, wing-root intakes, round nose, long tail pipe, tailplane at the fin root
const HUNTER = (Lg = 12.0, swift = false) => { const Lm = swift ? 12.6 : 13.98, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.8, wingY: -0.1, stabY: 0.45, th: 0.2, tailKind: "conv", noseLen: swift ? 0.5 : 0.18, ex: [["pylons", 1]],
  rows: swift ? [
    [0.0, 0.14, -0.16, 0.12, 2.0, 2.0, .5], [0.9, 0.46, -0.46, 0.42, 2.0, 2.0, .5], [2.2, 0.68, -0.66, 0.62, 2.1, 2.2, .5],
    [3.6, 0.80, -0.80, 0.74, 2.2, 2.4, .5], [5.0, 0.84, -0.86, 0.80, 2.3, 2.5, .5], [6.6, 0.82, -0.86, 0.80, 2.3, 2.5, .5],
    [8.4, 0.76, -0.8, 0.74, 2.3, 2.5, .5], [10.2, 0.64, -0.66, 0.6, 2.3, 2.5, .5], [11.6, 0.48, -0.48, 0.42, 2.3, 2.4, .5], [12.6, 0.34, -0.34, 0.28, 2.3, 2.3, .5]]
  : [
    [0.0, 0.30, -0.34, 0.28, 2.0, 2.0, .5], [0.9, 0.58, -0.58, 0.54, 2.0, 2.0, .5], [2.2, 0.74, -0.72, 0.68, 2.1, 2.2, .5],
    [3.6, 0.84, -0.84, 0.76, 2.2, 2.4, .5], [5.2, 0.86, -0.9, 0.82, 2.3, 2.5, .5], [7.0, 0.84, -0.88, 0.82, 2.3, 2.5, .5],
    [9.0, 0.8, -0.84, 0.78, 2.3, 2.5, .5], [10.8, 0.7, -0.72, 0.66, 2.3, 2.5, .5], [12.4, 0.52, -0.5, 0.48, 2.3, 2.4, .5], [13.98, 0.34, -0.34, 0.3, 2.3, 2.3, .5]],
  wing: swift ? { half: 4.925, xr: 0.85, leR: 4.4, teR: 8.3, leT: 8.0, teT: 9.8 } : { half: 5.13, xr: 0.9, leR: 4.9, teR: 9.1, leT: 8.2, teT: 10.1 },
  stab: swift ? { half: 1.9, xr: 0.4, leR: 10.4, teR: 12.0, leT: 11.5, teT: 12.4 } : { half: 1.95, xr: 0.4, leR: 11.0, teR: 13.1, leT: 12.5, teT: 13.6 },
  fin: swift ? { leR: 9.0, teR: 12.5, tipC: 1.4, tipY: 2.9, baseY: 0.5, tilt: 0, x: 0, lesw: 0.85 } : { leR: 10.2, teR: 13.9, tipC: 1.5, tipY: 2.7, baseY: 0.5, tilt: 0, x: 0, lesw: 0.9 },
  canopy: { style: "bubble", zc: 3.2, len: 2.3, h: 0.55, spine: true, spineLen: 3 },
  intake: { k: "wingroot", zl: swift ? 4.2 : 4.5, len: 1.24 / k, w: 0.7 },
  noz: { n: 1, w: 0.8 },
  gear: { x: 1.8, z: swift ? 6.4 : 7.2, nz: 2.6, ground: 1.55 }
}); };

// ---- Fiat G.91R (10.3 m x 8.56 m): Sabre-like small body with a drooping chisel nose, 37-degree wing, wing-root intakes, mid-set tailplane
const G91 = (Lg = 10.4) => { const Lm = 10.3, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.62, wingY: -0.1, stabY: 0.3, th: 0.2, tailKind: "conv", noseLen: 0.3, ex: [["pylons", 1], "pitot"],
  rows: [
    [0.0, 0.14, -0.14, 0.1, 2.0, 2.0, .5], [0.8, 0.34, -0.36, 0.3, 2.0, 2.0, .5], [2.0, 0.55, -0.56, 0.48, 2.1, 2.2, .5],
    [3.4, 0.7, -0.7, 0.58, 2.2, 2.4, .5], [4.8, 0.72, -0.74, 0.64, 2.3, 2.5, .5], [6.2, 0.7, -0.74, 0.64, 2.3, 2.5, .5],
    [7.6, 0.62, -0.64, 0.56, 2.3, 2.5, .5], [9.0, 0.5, -0.5, 0.44, 2.3, 2.4, .5], [10.3, 0.36, -0.36, 0.3, 2.3, 2.3, .5]],
  wing: { half: 4.28, xr: 0.64, leR: 3.8, teR: 6.9, leT: 6.6, teT: 8.05 },
  stab: { half: 1.7, xr: 0.3, leR: 8.3, teR: 9.8, leT: 9.2, teT: 9.95 },
  fin: { leR: 7.8, teR: 10.2, tipC: 1.0, tipY: 2.4, baseY: 0.3, tilt: 0, x: 0, lesw: 0.8 },
  canopy: { style: "bubble", zc: 3.0, len: 2.0, h: 0.55, spine: true, spineLen: 3 },
  intake: { k: "wingroot", zl: 4.0, len: 1.24 / k, w: 0.55 },
  noz: { n: 1, w: 0.7 },
  gear: { x: 1.3, z: 5.7, nz: 2.0, ground: 1.7, wh: 0.55 }
}); };

// ---- Gloster Meteor F.3 (12.57 m x 13.1 m): slim round body, thick straight mid wing with two Derwents in long nacelles, bubble canopy, small rounded fin
const METEOR = (Lg = 11.6) => { const Lm = 12.57, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.76, wingY: -0.2, stabY: 0.55, th: 0.3, tailKind: "conv", noseLen: 0.3, ex: [],
  rows: [
    [0.0, 0.18, -0.15, 0.1, 2.0, 2.0, .5], [1.0, 0.5, -0.48, 0.42, 2.0, 2.0, .5], [2.5, 0.72, -0.72, 0.62, 2.1, 2.2, .5],
    [4.5, 0.78, -0.78, 0.70, 2.2, 2.4, .5], [6.5, 0.78, -0.76, 0.74, 2.3, 2.5, .5], [8.5, 0.70, -0.70, 0.66, 2.3, 2.5, .5],
    [10.5, 0.55, -0.5, 0.48, 2.3, 2.4, .5], [12.57, 0.32, -0.25, 0.22, 2.3, 2.3, .5]],
  wing: { half: 6.55, xr: 0.8, leR: 4.2, teR: 7.9, leT: 5.5, teT: 7.1 },
  stab: { half: 2.05, xr: 0.3, leR: 10.4, teR: 12.1, leT: 11.2, teT: 12.2 },
  fin: { leR: 9.2, teR: 12.2, tipC: 1.3, tipY: 2.4, baseY: 0.4, tilt: 0, x: 0, lesw: 0.5 },
  canopy: { style: "bubble", zc: 3.1, len: 2.6, h: 0.5, spine: true, spineLen: 3 },
  noz: { n: 0 },
  gear: { x: 2.0, z: 6.2, nz: 2.0, ground: 1.5, wh: 0.55 },
  extra: { pods: { $new: true, x: 2.0 * k, len: 6.0 * k, w: 1.05 * k, dy: -0.12, z: mz(Lm, k, Lg, 6.5) }, intake: null }
}); };

// ---- Arado Ar 234 B-2 (12.64 m x 14.41 m): slim tube body with a stepped glazed nose, shoulder wing, Jumo 004s in nacelles under the wing, tall single fin
const AR234 = (Lg = 11.4) => { const Lm = 12.64, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.78, wingY: 0.5, stabY: 0.4, th: 0.26, tailKind: "conv", noseLen: 0.3, ex: [],
  rows: [
    [0.0, 0.3, -0.3, 0.16, 2.0, 2.0, .5], [0.8, 0.62, -0.62, 0.52, 2.0, 2.0, .5], [2.0, 0.85, -0.82, 0.72, 2.1, 2.2, .5],
    [3.5, 0.9, -0.9, 0.78, 2.2, 2.4, .5], [6.0, 0.9, -0.9, 0.8, 2.3, 2.5, .5], [8.0, 0.82, -0.8, 0.74, 2.3, 2.5, .5],
    [10.0, 0.62, -0.6, 0.52, 2.3, 2.4, .5], [12.0, 0.38, -0.36, 0.28, 2.3, 2.3, .5], [12.64, 0.3, -0.3, 0.22, 2.3, 2.3, .5]],
  wing: { half: 7.2, xr: 0.8, leR: 4.8, teR: 7.3, leT: 5.8, teT: 7.0 },
  stab: { half: 2.5, xr: 0.3, leR: 10.4, teR: 11.9, leT: 11.2, teT: 12.2 },
  fin: { leR: 9.4, teR: 12.4, tipC: 1.3, tipY: 2.3, baseY: 0.3, tilt: 0, x: 0, lesw: 0.55 },
  canopy: { style: "twin_glaze", zc: 1.7, len: 2.6, h: 0.8, spine: true, spineLen: 3 },
  noz: { n: 0 },
  gear: { x: 1.8, z: 6.0, nz: 2.4, ground: 2.15, wh: 0.55 },
  extra: { pods: { $new: true, x: 2.75 * k, len: 4.2 * k, w: 0.95 * k, dy: -0.46, z: mz(Lm, k, Lg, 5.6) }, bomber: true, intake: null }
}); };

// ---- Heinkel He 162 A-2 Volksjaeger (9.05 m x 7.2 m): short body with the BMW 003 riding on its back, drooping wing, twin fins on the tailplane tips
const HE162 = (Lg = 9.0) => { const Lm = 9.05, k = Lg / Lm; return BP({
  Lm, Lg, hw: 0.6, wingY: 0.2, stabY: 0.45, th: 0.24, tailKind: "twin", noseLen: 0.3, ex: [], wingEx: { dih: -0.14 },
  rows: [
    [0.0, 0.25, -0.30, 0.12, 2.0, 2.0, .5], [0.7, 0.45, -0.48, 0.38, 2.0, 2.0, .5], [1.8, 0.62, -0.62, 0.52, 2.1, 2.2, .5],
    [3.2, 0.66, -0.66, 0.56, 2.2, 2.4, .5], [4.6, 0.64, -0.62, 0.55, 2.3, 2.5, .5], [6.2, 0.62, -0.44, 0.42, 2.3, 2.4, .5],
    [7.8, 0.56, -0.28, 0.3, 2.3, 2.3, .5], [9.05, 0.44, -0.2, 0.2, 2.3, 2.3, .5]],
  wing: { half: 3.6, xr: 0.6, leR: 3.2, teR: 5.6, leT: 3.9, teT: 5.2 },
  stab: { half: 1.5, xr: 0.3, leR: 7.6, teR: 8.9, leT: 8.1, teT: 8.9 },
  fin: { leR: 7.4, teR: 8.95, tipC: 0.7, tipY: 1.55, baseY: 0.45, tilt: 0, x: 1.4, lesw: 0.35 },
  canopy: { style: "bubble", zc: 1.9, len: 1.7, h: 0.55, spine: false },
  noz: { n: 0 },
  gear: { x: 0.95, z: 4.7, nz: 1.8, ground: 1.45, wh: 0.5, fuse: true },
  extra: { pods: { $new: true, x: 0, len: 4.4 * k, w: 0.86 * k, y: 0.74 * k, z: mz(Lm, k, Lg, 5.6) }, intake: null }
}); };

// ---- Mikoyan-Gurevich MiG-9 (9.83 m x 10.0 m): round body with a nose intake (centre gun bullet), mid wing, two RD-20s side by side, tailplane on the fuselage
const MIG9 = (Lg = 10.4) => BP({
  Lm: 9.83, Lg, hw: 0.78, wingY: 0.0, stabY: 0.05, th: 0.22, tailKind: "conv", noseLen: 0.12, ex: [],
  rows: [
    [0.0, 0.52, -0.52, 0.52, 2.0, 2.0, .5], [0.8, 0.62, -0.62, 0.62, 2.0, 2.0, .5], [2.2, 0.76, -0.74, 0.72, 2.1, 2.2, .5],
    [3.8, 0.80, -0.78, 0.76, 2.2, 2.4, .5], [5.4, 0.80, -0.78, 0.78, 2.3, 2.5, .5], [7.0, 0.72, -0.7, 0.72, 2.3, 2.5, .5],
    [8.4, 0.52, -0.5, 0.52, 2.3, 2.4, .5], [9.83, 0.26, -0.26, 0.24, 2.3, 2.3, .5]],
  wing: { half: 5.0, xr: 0.78, leR: 3.6, teR: 6.2, leT: 4.7, teT: 5.9 },
  stab: { half: 1.9, xr: 0.3, leR: 8.0, teR: 9.4, leT: 8.6, teT: 9.4 },
  fin: { leR: 6.8, teR: 9.7, tipC: 1.2, tipY: 2.3, baseY: 0.4, tilt: 0, x: 0, lesw: 0.75 },
  canopy: { style: "bubble", zc: 2.9, len: 1.8, h: 0.5, spine: true, spineLen: 3 },
  noz: { n: 2, x: 0.35, w: 0.5, s: 0.7 },
  gear: { x: 1.3, z: 4.9, nz: 1.6, ground: 1.15, fuse: true },
  extra: { keepNose: true, intake: { $new: true, k: "nose", split: true } }
});

const SC = {
  // ---------------------------------------------------------------- JETS (early)
  me262: { exp: 2.1, expB: 5.0, topW: 0.7, gunLen: 0.7, wing: { th: 0.3, round: 0.04 } },
  // MiG-15/17: underwing tanks (not tip tanks) and boundary-layer fences
  sabre: SABRE(11.2),
  mig15: MIG15(10.6),
  mig17: MIG15(11.2, true),
  f84:   F84(11.4),
  cougar: COUGAR(11.4),
  hunter: HUNTER(12.0),
  swift: HUNTER(12.4, true),
  g91:   G91(10.4),
  meteor: METEOR(11.6),
  ar234: AR234(11.4),
  he162: HE162(9.0),
  mig9:  MIG9(10.4),
  su25:  { ex: [["pylons", 3], ["gun_nose", { n: 2, x: -0.28, y: -0.34, ext: 0.28, len: 1.2 }]] },
  // twin-fin cant (real airframes): F/A-18 20°, F-22 27°, F-35 20°, MiG-29 6°, MiG-25 8°, F-14 5°
  f22:   F22,
  f35:   F35(14.2),
  f35b:  F35(13.8, 15.6, true),
  f14:   F14,
  eagle_c: F15(15.4),
  strike:  F15(15.4),
  f16:   F16(12.6),
  hornet: F18(13.2),
  su27:  SU27(17),
  mig29: MIG29(),
  typhoon_ef: TYPH(),
  gripen: GRIPEN(),
  j20:   J20(17),
  yf23:  YF23(15.2),
  su57:  SU57(16.4),
  su30:  SU30(17),
  su35:  SU27(17),
  su34:  SU34(17.6),
  su47:  SU47(17),
  a10:   A10(14),
  f4:    F4(14),
  f4e:   F4(14),
  f4_fgr: F4(14),
  mig21: MIG21(13),
  f104:  F104(14),
  a4:    A4(9.6),
  f105:  F105(17),
  jaguar: JAGUAR(13.6),
  harrier: HARRIER(12.4),
  seaharrier: HARRIER(12.8, true),
  lightning: LIGHTNING(15.6),
  f2:    F2(13.4),
  f16xl: F16XL(13.8),
  j8:    J8(20),
  su24:  SU24(14.8),
  su7:   SU7(14),
  su22:  SU22(14.2),
  t2:    T2(13),
  gcap:  GCAP(17),
  tempest6: GCAP(18, true),
  x2:    X2(14.2),
  j6:    J6(11.2),
  q5:    Q5(14),
  q5l:   Q5(15, true),
  jh7:   JH7(16),
  alpha: ALPHA(12),
  jf17:  JF17(13.6),
  vulcan: VULCAN(28),
  h6:    H6(32),
  il28:  IL28(16),
  canberra: CANBERRA(17),
  buccaneer: BUCCANEER(16),
  tornado: TORNADO(14.6),
  mig23: MIG23(14.6),
  mig25: MIG25(16),
  mig31: MIG25(17, undefined, true),
  dragon: J10(14.6),
  j35:   J35(15),
  // F-4 Phantom: drooping (anhedral) stabilator
  // ---------------------------------------------------------------- SPECIAL LAYOUTS (props)
  wyvern: { eng: { k: "nose" }, prop: { n: 6, s: 1.05 }, L: 10.6, fw: 1.5, fh: 1.7, prof: prof2(OUT.inlineDeep), wingT: 0.52,
            wing: { span: 13.4, root: 3.4, tip: 1.8, th: 0.36, y: -0.2, round: 0.05 }, canopy: { style: "bubble", t: 0.7, len: 2.0 },
            tail: { kind: "conv", hs: 5.0, hc: 1.6, hy: 0.45, fin: 2.3, fc: 1.7, round: 0.3 }, gear: { k: "tail", x: 1.9, y: -1.3, z: 0.6, h: 1.4 }, ex: [["cannon_wing"]], twinTail: null },
  shinden: { prof: prof2([[0, .32, -.04, .26], [.1, .42, -.14, .44], [.24, .5, -.3, .74], [.4, .5, -.44, .96], [.56, .52, -.46, 1], [.72, .46, -.42, .86], [.86, .36, -.34, .66], [.96, .26, -.26, .46], [1, .2, -.2, .34]]),
             tail: { kind: "cross", hs: 3.6, hc: 1.0, hy: 0.1, hz: 4.0, fz: 0.7, fin: 1.7, fc: 1.4, vent: 0.7 }, wing: { round: 0.05 } },
  do335: { tail: { kind: "cross", hs: 3.6, hc: 1.2, hy: 0.15, fin: 1.8, fc: 1.4, hz: 0.9, vent: 0.9 } },
  stuka: { prof: prof2(OUT.inlineDeep), ex: [["cowl_inline"], ["chin_rad", { w: 0.5, h: 0.5, len: 1.2 }], ["dive_cradle", { r: 0.3, len: 1.7 }]], turrets: [["rear_gun", 0.47]], wing: { round: 0.03 } },
  stuka_d: { ex: [["cowl_inline"], ["chin_rad", { w: 0.5, h: 0.5, len: 1.2 }], ["cannon_wing"], ["dive_cradle", { r: 0.3, len: 1.7 }]] },
  // ---------------------------------------------------------------- BOMBERS (jet)
  b1:    { prof: prof2([[0, .22, -.22, .34], [.12, .36, -.34, .56], [.28, .5, -.46, .84], [.46, .56, -.5, 1], [.62, .5, -.46, .96], [.76, .36, -.4, .72], [.88, .22, -.3, .46], [.96, .1, -.2, .26], [1, .04, -.12, .12]]), fw: 3.1, fh: 2.0,
           wing: { span: 28.0, root: 13.0, tip: 3.4, th: 0.52, y: 0.1, round: 0.0 }, swing: { inner: 3.8, root: 13.0, pivotChord: 5.6, max: 1.0, base: 0.28 },
           tail: { fin: 4.2, fc: 3.6, hs: 8.4, hc: 3.0, hy: 0.4, hz: 1.2 }, canopy: { style: "bubble", t: 0.9, len: 2.8, h: 0.6 } },
  tu160: { prof: prof2([[0, .22, -.22, .34], [.12, .36, -.34, .56], [.28, .5, -.46, .84], [.46, .56, -.5, 1], [.62, .5, -.46, .96], [.76, .36, -.4, .72], [.88, .2, -.3, .44], [.96, .08, -.2, .24], [1, .03, -.12, .1]]), fw: 3.3, fh: 2.1,
           wing: { span: 30.0, root: 15.0, tip: 3.6, th: 0.54, y: 0.1 }, swing: { inner: 4.2, root: 15.0, pivotChord: 6.2, max: 1.0, base: 0.3 },
           tail: { fin: 5.0, fc: 4.2, hs: 9.4, hc: 3.4, hy: 0.4, hz: 1.4 } },
  // ---------------------------------------------------------------- BRITAIN
  spit:  { prof: prof2(OUT.inline), tail: { round: 0.9, hell: true }, ex: [["wing_rad"], ["wing_guns", 2], ["stacks", 6]] },
  spit_late: { prof: prof2(OUT.inline), tail: { round: 0.1, fin: 2.1 }, ex: [["wing_rad"], ["cannon_wing"], ["stacks", 6]] },
  hurri: { prof: prof2(OUT.inlineDeep), canopy: { style: "box109", t: 0.5, len: 1.7, h: 0.55, w: 0.66 }, wing: { round: 0.05 }, tail: { round: 0.3 }, ex: [["hump"], ["chin_rad", { w: 0.5, h: 0.5, len: 1.3 }], ["wing_guns", 4], ["stacks", 6]] },
  typhoon: { prof: prof2(OUT.inlineDeep), wing: { round: 0.06 }, tail: { round: 0.25 }, ex: [["chin_rad", { w: 0.7, h: 0.75, len: 1.8 }], ["cannon_wing"], "rockets"] },
  tempest: { prof: prof2(OUT.inlineDeep), tail: { round: 0.3 }, ex: [["chin_rad", { w: 0.7, h: 0.75, len: 1.8 }], ["cannon_wing"]] },
  // ---------------------------------------------------------------- GERMANY
  // Bf 109: boxy flat-roofed hood, slim nose, strut-braced tailplane on the early marks. The wing tip is the quick tell:
  // A/B/C/D/E square-cut, F/G rounded off (F the roundest).
  bf109: { prof: prof2(OUT.inline), wingT: 0.55, canopy: { style: "box109", t: 0.575, len: 1.42, h: 0.5, w: 0.64 },
           wing: { span: 9.4, root: 2.1, tip: 0.95, round: 0.0 }, tail: { hs: 3.1, hc: 1.0, taper: 0.6, sw: 0.22, fin: 1.7, fc: 1.15, finSweep: -0.2, round: 0.0 },
           ex: [["cowl_inline"], ["nose_guns"], ["wing_guns", 1], ["wing_rad"], "stab_struts"] },
  bf109_g: { prof: prof2(OUT.inline), wingT: 0.55, canopy: { style: "box109", t: 0.575, len: 1.5, h: 0.5, w: 0.64 },
             wing: { span: 9.4, root: 2.1, tip: 0.95, round: 0.16 }, tail: { hs: 3.2, hc: 1.0, taper: 0.6, sw: 0.25, fin: 1.9, fc: 1.2, finSweep: -0.2, round: 0.1 },
             ex: [["cowl_inline", { big: true }], ["nose_guns"], ["gun_bulges"], ["wing_rad"], ["wing_bulges"], "dorsal_fin"] },
  he112: { prof: prof2(OUT.inline), ex: [["cowl_inline"], ["wing_guns", 2]] },
  // ---------------------------------------------------------------- USSR
  yak:   { prof: prof2(OUT.inline), wing: { round: 0.08 }, tail: { round: 0.4 }, ex: [["cowl_inline"], ["nose_guns"], ["chin_rad", { w: 0.45, h: 0.4, len: 1.0 }]] },
  yak1:  { },
  yak9:  { ex: [["cowl_inline"], ["nose_guns"], ["chin_rad", { w: 0.45, h: 0.45, len: 1.1 }]] },
  lagg:  { prof: prof2(OUT.inlineDeep), wing: { round: 0.06 }, tail: { round: 0.3 }, ex: [["cowl_inline"], ["chin_rad", { w: 0.55, h: 0.5, len: 1.2 }], ["wing_guns", 1]] },
  mig3:  { prof: prof2(OUT.inlineDeep), canopy: { style: "box109", t: 0.5, len: 2.0, h: 0.52 }, wing: { round: 0.05 }, ex: [["belly_scoop"], ["nose_guns"], ["cowl_inline"]] },
  // ---------------------------------------------------------------- JAPAN
  ki61:  { prof: prof2(OUT.inline), wing: { round: 0.05 }, tail: { round: 0.3 }, ex: [["cowl_inline"], ["belly_scoop"], ["wing_guns", 1]] },
  // Ki-27 "Nate": long thin wing (span/length 1.5), enclosed rounded canopy, big trouser spats, small narrow cowling
  ki27:  { wing: { span: 10.4, root: 2.3, tip: 1.2, th: 0.24, round: 0.24 }, canopy: { style: "framed", t: 0.54, len: 1.5, h: 0.5 }, tail: { round: 0.7, fin: 1.5 } },
  ki43:  { wing: { round: 0.2 }, tail: { round: 0.5, fin: 1.8, fc: 1.2 } },
  ki44:  { wing: { round: 0.14 }, tail: { round: 0.3 } },
  ki84:  { wing: { round: 0.12 }, tail: { round: 0.3 } },
  // N1K "Shiden": mid-wing (long telescoping legs), deep "pregnant" fuselage, tall fin
  shiden: { wing: { y: 0.02, round: 0.1 }, gear: { k: "tail", x: 1.8, y: -1.55, h: 1.7 }, tail: { round: 0.25, fin: 1.9, fc: 1.4 } },
  // J2M "Raiden": cigar fuselage — fat mid section behind a long tapered nose that carries a spinner on an extension shaft
  raiden: { fw: 1.5, fh: 1.55, prop: { n: 4, s: 1.15 },
            prof: prof2([[0, .12, -.04, .07], [.1, .2, -.1, .16], [.24, .34, -.28, .42], [.38, .5, -.46, .74], [.5, .6, -.52, .94], [.6, .55, -.54, 1], [.7, .5, -.52, .96], [.8, .45, -.47, .86], [.9, .38, -.4, .7], [1, .26, -.28, .44]]),
            wing: { y: 0.0, round: 0.08, th: 0.3 }, tail: { round: 0.25, fin: 1.7, fc: 1.3 }, ex: [["cowl_ring", { flaps: 10 }], ["cannon_wing"]] },
  // D3A "Val": elliptical wing, long trouser spats, 3-bay greenhouse, tall narrow fin
  val:   { wing: { ell: true, span: 11.8, root: 2.7, tip: 0.8, round: 0 }, tail: { round: 0.35, fin: 2.0, fc: 1.3, hs: 3.4, hc: 1.1 }, canopy: { style: "twin_glaze", t: 0.55, len: 2.4, h: 0.6 }, ex: [["cowl_ring"], ["dive_cradle", { r: 0.22, len: 1.5 }]], turrets: [["rear_gun", 0.47]] },
  // B5N "Kate": long continuous greenhouse, rear flexible gun, torpedo
  kate:  { wing: { round: 0.12 }, tail: { round: 0.5 }, gear: { k: "tail", x: 1.5, y: -1.2, h: 1.3 }, turrets: [["rear_gun", 0.44]], ex: [["cowl_ring"], ["torpedo"]] },
  // ---------------------------------------------------------------- USA
  p26:   { cowl: "open", wing: { round: 0.1, th: 0.3 }, ex: [["cowl_ring", { k: "open", n: 9 }], ["wires"]], tail: { round: 0.6 } },
  f4f:   { wing: { round: 0.16, th: 0.3 }, canopy: { style: "greenhouse", t: 0.5, len: 1.7, h: 0.6 }, tail: { round: 0.45, fin: 1.6, fc: 1.3, hs: 3.6, hc: 1.2 }, gear: { k: "tail", x: 0.95, y: -1.15 }, ex: [["cowl_ring"], ["wing_guns", 3], "tailhook"] },
  buffalo: { wing: { round: 0.16, th: 0.3 }, canopy: { style: "greenhouse", t: 0.5, len: 1.5, h: 0.66 }, tail: { round: 0.9, fin: 1.9, fc: 1.5, hs: 3.6, hc: 1.3 }, ex: [["cowl_ring"], ["nose_guns"]], gear: { k: "tail", x: 1.25, y: -1.2 } },
  p36:   { wing: { round: 0.12 }, tail: { round: 0.7, fin: 1.7, fc: 1.3 }, canopy: { style: "framed", t: 0.55, len: 2.1, h: 0.55 } },
  p39:   { prof: prof2(OUT.midengine), wing: { round: 0.08 }, tail: { round: 0.5 }, ex: [["nose_guns"], ["dorsal_scoop", 0.4], ["root_scoops"], ["wing_guns", 1]] },
  p63:   { prof: prof2(OUT.midengine), wing: { round: 0.06 }, tail: { round: 0.4 }, ex: [["nose_guns"], ["dorsal_scoop", 0.4], ["root_scoops"]] },
  p40:   { wing: { round: 0.12 }, canopy: { style: "box109", t: 0.54, len: 1.9, h: 0.56 }, tail: { round: 0.2 }, ex: [["chin_rad", { w: 0.55, h: 0.62, len: 1.6 }], ["wing_guns", 3], ["stacks", 3]] },
  p40w:  { ex: [["chin_rad", { w: 0.55, h: 0.62, len: 1.6 }], ["wing_guns", 3], ["stacks", 3], "mast"] },
  p47:   { wing: { round: 0.06 }, tail: { round: 0.5 } },
  p51:   { prof: prof2(OUT.inline), wing: { round: 0.07 }, ex: [["belly_scoop"], ["wing_guns", 3], ["stacks", 6]], tail: { round: 0.15 } },
  p51_early: { prof: prof2(OUT.inline), ex: [["belly_scoop"], ["wing_guns", 2], ["stacks", 6]] },
  corsair: { wing: { dih: -0.2, dihK: 0.28, dihOut: 0.34, round: 0.05 }, ex: [["cowl_ring"], ["wing_guns", 3], "tailhook"], tail: { round: 0.2 } },
  sbd:   { wing: { round: 0.07 }, ex: [["cowl_ring"], ["wing_guns", 1], ["dive_cradle"]], tail: { round: 0.4 }, turrets: [["rear_gun", 0.46]] },
  devastator: { wing: { round: 0.08 }, ex: [["cowl_ring", { k: "open" }], ["torpedo"]], tail: { round: 0.4 }, turrets: [["rear_gun", 0.46]] },
  a20:   { glazedNose: null, ex: [["nose_guns"]], tail: { round: 0.3 }, turrets: [["dorsal", 0.52]] },
  b17:   { wing: { round: 0.05 }, tail: { round: 0.3 } },
  b24:   { tail: { round: 0.8 } },
  b25:   { wing: { dihK: 0.3, dihOut: 0.16, round: 0.05 }, tail: { round: 0.3 } }
};
// ---- per-aircraft-id sculpt overrides (merged after the family)
const SCID = {
  spitfire_mk1: { ex: [["wing_rad"], ["wing_guns", 4], ["stacks", 6]] },
  uk_spitfire_mk5c: { ex: [["wing_rad"], ["wing_guns", 2], ["gun_bulges"], ["stacks", 6]] },
  spitfire_mk9: { prop: { n: 4, s: 1.02 }, ex: [["wing_rad"], ["wing_guns", 2], ["gun_bulges"], ["stacks", 6]] },
  // A6M5 "Zoku": clipped (square-cut) wing tips, shorter span than the A6M2 with its folding tips
  jpn_prem_a6m5_ko: { wing: { span: 10.2, round: 0.03 }, ex: [["cowl_ring"], ["nose_guns"], ["wing_guns", 2], ["stacks", 4]] },
  // Bf 109 F-4: rounded wing tips, cantilever (strut-free) tailplane, nose cannon only (no wing guns)
  ger_bf109_f4: { wing: { round: 0.24 }, tail: { hs: 3.3, sw: 0.3, round: 0.4 }, canopy: { len: 1.5, h: 0.48 }, prop: { n: 3, s: 1.06 },
                  ex: [["cowl_inline"], ["nose_guns"], ["wing_rad"], ["chin_rad", { w: 0.36, h: 0.3, len: 0.9 }]] },
  // Bf 109 B-1 / early A: two-blade prop, braced tailplane, square tips, no wing guns
  ger_bf109_b1: { prop: { n: 2, s: 1.0 }, canopy: { len: 1.32, h: 0.46 }, ex: [["cowl_inline"], ["nose_guns"], ["wing_rad"], "stab_struts"] },
  ger_prem_flegel_109: { prop: { n: 2, s: 0.96 }, canopy: { len: 1.3, h: 0.45 }, tail: { hs: 3.0 }, ex: [["cowl_inline"], ["nose_guns"], ["wing_rad"], "stab_struts"] },
  jpn_f1_strike: T2(13.4, true),
  usa_prem_f5c: F5(12.4),
  usa_prem_f89b: F89(10.4),
  usa_p80a_star: P80(10.4)
};

export { SC as SCULPT_FAMILY, SCID as SCULPT_ID };
export { MODEL_OF, SPECS };
// Longer main-gear legs (m) for airframes whose belly / intake / belly-and-wing missiles hung lower than (or too close to) the wheels: they sat in the ground.
// Measured with test/gearh3.mjs (belly clearance = wheel depth - lowest fuselage point, wanted >= 0.28 m).
export const GEAR_LEN_FIX = {"usa_f16c_viper":0.35,"usa_sbd3_dauntless":0.13,"usa_a4b_skyhawk":0.48,"usa_prem_f5c":0.09,"usa_prem_f16xl":0.42,"ger_ef2000":0.18,"ger_ef2000_tranche4":0.18,"ger_prem_ef_tiger":0.18,"uk_typhoon_fgr4":0.18,"jpn_f16aj":0.35,"jpn_d3a1_val":0.15,"jpn_f2b_kai":0.37,"jpn_f2a_viperzero":0.37,"jpn_prem_f2a_adtw":0.37,"chn_j10a_dragon":0.31,"chn_j10c":0.31,"usa_f4e_phantom":0.34,"usa_fa18c_hornet":0.44,"usa_f14a_tomcat":0.03,"usa_f15c_eagle":0.12,"usa_a10a_warthog":0.42,"usa_f15e_strike":0.15,"usa_prem_f14b_iran":0.03,"ger_mig29g":0.45,"ger_f4f_ice":0.34,"ger_su22_um3k":0.2,"ger_tornado_ids":0.08,"ger_tornado_ecr":0.08,"ger_prem_tornado_mfg":0.08,"ger_prem_f4f_kw":0.25,"ussr_su27sm":0.45,"ussr_mig31bm":0.24,"ussr_su35s":0.33,"ussr_bb1":0.21,"il2_sturmovik":0.32,"ussr_su7b":0.17,"ussr_su24m":0.14,"ussr_su34_fullback":0.45,"ussr_prem_su30sm":0.33,"ussr_prem_su47":0.34,"uk_phantom_fgr2":0.3,"uk_gripen_c":0.09,"uk_tornado_gr4":0.07,"uk_prem_phantom_fg1":0.3,"uk_prem_bison_cf188":0.44,"uk_prem_gripen_uk":0.13,"uk_prem_tempest_6":0.45,"jpn_f4ej_kai":0.34,"jpn_f4ej_super":0.34,"jpn_f15j_eagle":0.12,"jpn_f15j_kai":0.11,"jpn_x2_shinshin":0.45,"jpn_gcap_tempest":0.45,"jpn_prem_f4ej_adtw":0.34,"jpn_prem_f15j_aggr":0.11,"chn_j11a":0.45,"chn_j16_red_eagle":0.37,"chn_mosquito_fb":0.16,"chn_q5_early":0.27,"chn_q5l":0.21,"chn_prem_j11b_ace":0.37};

export function resolveSpec(id) {
  const m = MODEL_OF[id];
  if (!m) return null;
  const fam = Array.isArray(m) ? m[0] : m;
  let spec = resolveBase(id);
  if (!spec) return null;
  if (SC[fam]) spec = deepMix(spec, SC[fam]);
  if (SCID[id]) spec = deepMix(spec, SCID[id]);
  const gf = GEAR_LEN_FIX[id];
  if (gf && spec.gear) spec = { ...spec, gear: { ...spec.gear, y: (spec.gear.y ?? -1.0) - gf } };
  return spec;
}
export function familyOf(id) { const m = MODEL_OF[id]; return m ? (Array.isArray(m) ? m[0] : m) : null; }
