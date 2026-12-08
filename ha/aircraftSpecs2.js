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
function deepMix(a, b) {
  if (!b) return a;
  const o = { ...a };
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (isObj(v) && isObj(a[k])) o[k] = deepMix(a[k], v); else o[k] = v;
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

const SC = {
  // ---------------------------------------------------------------- JETS (early)
  me262: { exp: 2.1, expB: 5.0, topW: 0.7, gunLen: 0.7, wing: { th: 0.3, round: 0.04 } },
  // MiG-15/17: underwing tanks (not tip tanks) and boundary-layer fences
  mig15: { ex: [["pylons", 1], ["fences", [0.52]]] },
  mig17: { ex: [["pylons", 1], ["fences", [0.36, 0.64]], ["airbrake"]] },
  su25:  { ex: [["pylons", 3], ["gun_nose", { n: 2, x: -0.28, y: -0.34, ext: 0.28, len: 1.2 }]] },
  a10:   { ex: [["pylons", 3], ["gun_nose", { n: 7, ext: 0.3, len: 1.5, y: -0.3 }]] },
  // twin-fin cant (real airframes): F/A-18 20°, F-22 27°, F-35 20°, MiG-29 6°, MiG-25 8°, F-14 5°
  hornet: { tail: { kind: "twinc", finTilt: 0.36 } },
  f22:   { tail: { finTilt: 0.47 } },
  f35:   { tail: { finTilt: 0.36 } },
  f35b:  { tail: { finTilt: 0.36 } },
  mig29: { tail: { finTilt: 0.1 } },
  mig25: { tail: { finTilt: 0.14 } },
  mig31: { tail: { finTilt: 0.14 } },
  f14:   { tail: { finTilt: 0.09 } },
  // F-4 Phantom: drooping (anhedral) stabilator
  f4:    { tail: { hdih: -0.42 } },
  f4e:   { tail: { hdih: -0.42 } },
  f4_fgr: { tail: { hdih: -0.42 } },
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
  hurri: { prof: prof2(OUT.inlineDeep), wing: { round: 0.05 }, tail: { round: 0.3 }, ex: [["hump"], ["chin_rad", { w: 0.5, h: 0.5, len: 1.3 }], ["wing_guns", 4], ["stacks", 6]] },
  typhoon: { prof: prof2(OUT.inlineDeep), wing: { round: 0.06 }, tail: { round: 0.25 }, ex: [["chin_rad", { w: 0.7, h: 0.75, len: 1.8 }], ["cannon_wing"], "rockets"] },
  tempest: { prof: prof2(OUT.inlineDeep), tail: { round: 0.3 }, ex: [["chin_rad", { w: 0.7, h: 0.75, len: 1.8 }], ["cannon_wing"]] },
  // ---------------------------------------------------------------- GERMANY
  bf109: { prof: prof2(OUT.inline), wing: { round: 0.05 }, ex: [["cowl_inline"], ["nose_guns"], ["wing_guns", 1], ["wing_rad"], "stab_struts"] },
  bf109_g: { prof: prof2(OUT.inline), wing: { round: 0.05 }, ex: [["cowl_inline", { big: true }], ["nose_guns"], ["gun_bulges"], ["wing_rad"], "dorsal_fin"] },
  he112: { prof: prof2(OUT.inline), ex: [["cowl_inline"], ["wing_guns", 2]] },
  // ---------------------------------------------------------------- USSR
  yak:   { prof: prof2(OUT.inline), wing: { round: 0.08 }, tail: { round: 0.4 }, ex: [["cowl_inline"], ["nose_guns"], ["chin_rad", { w: 0.45, h: 0.4, len: 1.0 }]] },
  yak1:  { },
  yak9:  { ex: [["cowl_inline"], ["nose_guns"], ["chin_rad", { w: 0.45, h: 0.45, len: 1.1 }]] },
  lagg:  { prof: prof2(OUT.inlineDeep), wing: { round: 0.06 }, tail: { round: 0.3 }, ex: [["cowl_inline"], ["chin_rad", { w: 0.55, h: 0.5, len: 1.2 }], ["wing_guns", 1]] },
  mig3:  { prof: prof2(OUT.inlineDeep), wing: { round: 0.05 }, ex: [["belly_scoop"], ["nose_guns"], ["cowl_inline"]] },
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
  p40:   { wing: { round: 0.12 }, canopy: { style: "framed", t: 0.54, len: 1.9 }, tail: { round: 0.2 }, ex: [["chin_rad", { w: 0.55, h: 0.62, len: 1.6 }], ["wing_guns", 3], ["stacks", 3]] },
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
const SCID = {};

export { SC as SCULPT_FAMILY, SCID as SCULPT_ID };
export { MODEL_OF, SPECS };
export function resolveSpec(id) {
  const m = MODEL_OF[id];
  if (!m) return null;
  const fam = Array.isArray(m) ? m[0] : m;
  let spec = resolveBase(id);
  if (!spec) return null;
  if (SC[fam]) spec = deepMix(spec, SC[fam]);
  if (SCID[id]) spec = deepMix(spec, SCID[id]);
  return spec;
}
export function familyOf(id) { const m = MODEL_OF[id]; return m ? (Array.isArray(m) ? m[0] : m) : null; }
