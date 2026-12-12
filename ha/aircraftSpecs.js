// =========================================================================
// ha/aircraftSpecs.js — airframe families + per-aircraft mapping for aircraftModels.js
// k:"p" = propeller aircraft, k:"j" = jet. Units: blocks (1 ≈ 1 m of game-scale).
// =========================================================================
const mix = (a, b) => {
  if (!b) return a;
  const o = { ...a };
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" && !Array.isArray(a[k])) o[k] = { ...a[k], ...v };
    else o[k] = v;
  }
  return o;
};

const F = {};
// ---------------------------------------------------------------- PROP FAMILIES
const gearT = { k: "tail", x: 1.25, y: -1.05, h: 1.25 };
F.bi_a = { k: "p", L: 7.2, fw: 1.0, fh: 1.15, prof: "round", wingT: 0.70, bi: { gap: 1.45, stagger: 0.35 },
  wing: { span: 9.2, root: 2.1, tip: 1.8, th: 0.2, y: -0.05, segs: 3 }, tail: { hs: 3.2, hc: 1.1, hy: 0.2, fin: 1.3, fc: 1.1, hz: 0.7 },
  canopy: { style: "open", t: 0.58 }, eng: { k: "nose" }, prop: { n: 2, s: 0.95 }, gear: { k: "fixed", x: 1.15, y: -1.05, h: 1.1, z: 1.3 }, ex: [["cowl_ring"], ["nose_guns"]] };
F.bi_heavy = mix(F.bi_a, { L: 8.6, fw: 1.25, fh: 1.4, wing: { span: 11.5, root: 2.7 }, prop: { n: 2, s: 1.1 }, ex: [["cowl_ring"], "bomb_rack"] });
F.bi_torp = mix(F.bi_heavy, { L: 8.8, fh: 1.5, canopy: { style: "open", t: 0.58, rear: true }, ex: [["cowl_ring"], "drop_tank"], gear: { k: "fixed", x: 1.4, y: -1.2 } });
F.bi_gull = mix(F.bi_a, { wing: { span: 8.8, root: 2.0 }, gear: { k: "fixed", x: 1.0, y: -1.0 }, ex: [["cowl_ring"], ["nose_guns"], "tailhook"] });
F.bi_fury = mix(F.bi_a, { L: 7.6, prof: "slim", prop: { n: 2, s: 0.95 }, ex: [["cowl_inline"], ["nose_guns"]], gear: { k: "spat", x: 1.15, y: -1.05 } });
F.tri = mix(F.bi_a, { L: 6.4, wingT: 0.68, canopy: { style: "open", t: 0.58 }, bi: { gap: 1.05, stagger: 0.2, tri: true }, wing: { span: 7.8, root: 1.7, tip: 1.5 }, prop: { n: 2, s: 0.95 }, ex: [["cowl_ring"], ["nose_guns"]] });

const monoBase = { k: "p", L: 8.4, fw: 1.05, fh: 1.2, prof: "round", wingT: 0.5,
  wing: { span: 9.8, root: 2.5, tip: 1.2, th: 0.26, segs: 4, y: -0.3 }, tail: { hs: 3.6, hc: 1.15, hy: 0.25, fin: 1.6, fc: 1.2, hz: 0.8 },
  canopy: { style: "framed", t: 0.56 }, eng: { k: "nose" }, prop: { n: 3, s: 1.0 }, gear: gearT, ex: [] };
F.mono_early = mix(monoBase, { L: 7.2, fw: 1.0, fh: 1.1, wing: { span: 8.6, root: 2.1, tip: 1.3, y: -0.35 }, canopy: { style: "open", t: 0.56 }, gear: { k: "spat", x: 1.1, y: -1.05 }, ex: [["cowl_ring"], ["nose_guns"]], prop: { n: 2, s: 0.95 } });
F.p26 = mix(F.mono_early, { L: 6.8, wing: { span: 8.4, root: 2.0, tip: 1.4, y: -0.4 }, canopy: { style: "open", t: 0.58 }, gear: { k: "spat" } });
F.i16 = mix(F.mono_early, { L: 5.9, fw: 1.15, fh: 1.3, prof: "stocky", wing: { span: 8.2, root: 2.2, tip: 1.2, y: -0.2 }, gear: { k: "fixed", x: 1.0, y: -0.95 }, tail: { hs: 3.0, hc: 1.0, fin: 1.3, hz: 0.5 }, canopy: { style: "open", t: 0.5 } });
F.a5m = mix(F.mono_early, { L: 7.2, wing: { span: 8.8, root: 2.0, tip: 1.2, dih: 0.1 }, canopy: { style: "open", t: 0.54 }, gear: { k: "spat", x: 1.1 } });
F.ki27 = mix(F.mono_early, { L: 7.0, wing: { span: 9.0, root: 2.1, tip: 1.3 }, gear: { k: "spat" }, canopy: { style: "open", t: 0.54 }, ex: [["cowl_ring"]] });
F.he112 = mix(monoBase, { L: 8.0, prof: "slim", wing: { span: 9.4, ell: true, root: 2.5, tip: 0.8, y: -0.28 }, canopy: { style: "greenhouse", t: 0.54 }, ex: [["cowl_inline"], "wing_guns"] });
F.p36 = mix(monoBase, { L: 8.2, wing: { span: 9.6, root: 2.4, tip: 1.3 }, canopy: { style: "razor", t: 0.56 }, gear: { k: "tail", x: 1.2, y: -1.0 }, ex: [["cowl_ring"], ["nose_guns"]] });
F.p40 = mix(monoBase, { L: 8.8, prof: "deep", wing: { span: 10.0, root: 2.7, tip: 1.2 }, canopy: { style: "razor", t: 0.54, len: 1.9 }, ex: [["chin_rad"], ["wing_guns", 3]], tail: { hs: 3.7, fin: 1.7, fc: 1.2, finSweep: -0.15 } });
F.p40w = mix(F.p40, { ex: [["chin_rad"], ["wing_guns", 3], "mast"] });
F.p39 = mix(monoBase, { L: 8.4, prof: "deep", wing: { span: 9.8, root: 2.4, tip: 1.2, y: -0.2 }, canopy: { style: "greenhouse", t: 0.6, len: 1.5 }, eng: { k: "nose" }, gear: { k: "tri", x: 1.2, y: -1.15, z: 0.5, nz: 3.0 }, ex: [["cannon_wing"], ["nose_guns"]], tail: { hs: 3.4, hy: 0.4, hz: 0.8, fin: 1.7, fc: 1.3 } });
F.p63 = mix(F.p39, { L: 9.0, wing: { span: 10.2, root: 2.6, tip: 1.2 }, canopy: { style: "bubble", t: 0.6, len: 1.7 }, prop: { n: 4, s: 1.0 } });
F.p51 = mix(monoBase, { L: 8.8, prof: "slim", wingT: 0.46, wing: { span: 10.4, root: 2.6, tip: 1.1, y: -0.3, sweep: 0.0 }, canopy: { style: "bubble", t: 0.5, len: 2.0, h: 0.62 }, ex: [["belly_scoop"], ["wing_guns", 3]], tail: { hs: 3.7, hc: 1.15, fin: 1.65, fc: 1.2, finSweep: -0.3, fillet: 1.2 }, prop: { n: 4, s: 1.0 }, gear: { k: "tail", x: 1.5, y: -1.05, h: 1.2 } });
F.p51_early = mix(F.p51, { canopy: { style: "framed", t: 0.5, len: 1.9 }, tail: { fillet: 0 }, prop: { n: 3 } });
F.spit = mix(monoBase, { L: 8.2, prof: "slim", wingT: 0.5, wing: { span: 10.0, ell: true, root: 3.0, tip: 0.9, y: -0.28 }, canopy: { style: "framed", t: 0.54, len: 1.7 }, ex: [["wing_rad"], ["wing_guns", 2]], tail: { hs: 3.2, hc: 1.15, fin: 1.7, fc: 1.2, finSweep: -0.12, hz: 0.7 }, gear: { k: "tail", x: 1.75, y: -1.0 }, prop: { n: 3 } });
F.spit_late = mix(F.spit, { L: 8.8, canopy: { style: "bubble", t: 0.54, len: 1.8 }, prop: { n: 5 }, ex: [["wing_rad"], ["cannon_wing"]], tail: { fin: 2.0, fc: 1.4 } });
F.hurri = mix(monoBase, { L: 8.4, prof: "deep", wing: { span: 10.2, root: 3.0, tip: 1.3, y: -0.3 }, canopy: { style: "greenhouse", t: 0.5 }, ex: [["hump"], ["chin_rad"], ["wing_guns", 4]], gear: { k: "tail", x: 1.7, y: -1.0 }, tail: { hs: 3.6, fin: 1.5, fc: 1.4 } });
F.bf109 = mix(monoBase, { L: 8.2, prof: "slim", wing: { span: 9.4, root: 2.2, tip: 1.2, y: -0.4 }, canopy: { style: "greenhouse", t: 0.5, len: 1.5, h: 0.56 }, ex: [["cowl_inline"], ["nose_guns"], ["wing_guns", 1]], gear: { k: "tail", x: 1.1, y: -1.0, splay: 0.28, h: 1.1 }, tail: { hs: 3.2, hc: 1.0, fin: 1.7, fc: 1.1, finSweep: -0.1, hy: 0.4 }, prop: { n: 3 } });
F.bf109_g = mix(F.bf109, { L: 8.6, prof: "deep", ex: [["cowl_inline"], ["nose_guns"], ["wing_guns", 1], "dorsal_fin"], canopy: { style: "greenhouse", t: 0.5, len: 1.6 }, tail: { fin: 1.8 } });
F.ta152 = mix(F.bf109, { L: 9.2, wing: { span: 11.6, root: 2.4, tip: 1.2, y: -0.38 }, canopy: { style: "bubble", t: 0.5, len: 1.7 }, tail: { hs: 3.4, fin: 2.0, fc: 1.4 }, ex: [["cowl_inline"], ["nose_guns"], ["wing_guns", 1]], prop: { n: 4 } });
F.fw190 = mix(monoBase, { L: 8.6, prof: "round", wingT: 0.46, wing: { span: 10.2, root: 2.4, tip: 1.3, y: -0.4 }, canopy: { style: "bubble", t: 0.52, len: 1.8, h: 0.58 }, eng: { k: "nose" }, ex: [["cowl_ring"], ["wing_guns", 2], ["nose_guns"]], gear: { k: "tail", x: 1.6, y: -1.05, splay: 0.12 }, tail: { hs: 3.8, hc: 1.2, fin: 1.7, fc: 1.2, finSweep: -0.18 }, prop: { n: 3, s: 1.05 } });
F.fw190d = mix(F.fw190, { L: 9.2, prof: "slim", ex: [["cowl_inline"], ["wing_guns", 2], ["nose_guns"]], wing: { span: 10.6 } });
F.zero = mix(monoBase, { L: 8.4, prof: "slim", wing: { span: 11.0, root: 2.4, tip: 1.0, y: -0.3, dih: 0.04 }, canopy: { style: "bubble", t: 0.52, len: 2.0, h: 0.58 }, ex: [["cowl_ring"], ["nose_guns"], ["wing_guns", 1]], gear: { k: "tail", x: 1.35, y: -1.1 }, tail: { hs: 3.4, hc: 1.1, fin: 1.6, fc: 1.1 }, prop: { n: 3 } });
F.ki43 = mix(F.zero, { L: 7.8, wing: { span: 10.2, root: 2.3 }, canopy: { style: "framed", t: 0.52, len: 1.6 }, gear: { k: "tail", x: 1.2 } });
F.ki61 = mix(F.zero, { L: 9.0, prof: "slim", wing: { span: 10.6, root: 2.6, tip: 1.0 }, canopy: { style: "bubble", t: 0.5, len: 1.8 }, ex: [["cowl_inline"], ["chin_rad"], ["wing_guns", 1]] });
F.ki84 = mix(F.zero, { L: 8.8, prof: "round", wing: { span: 10.6, root: 2.5, tip: 1.1 }, canopy: { style: "bubble", t: 0.52, len: 1.8 }, ex: [["cowl_ring"], ["wing_guns", 2], ["cannon_wing"]] });
F.ki44 = mix(F.ki84, { L: 8.6, prof: "stocky", wing: { span: 9.4, root: 2.6, tip: 1.2 }, canopy: { style: "framed", t: 0.52, len: 1.6 } });
F.shiden = mix(F.ki84, { L: 9.0, prof: "deep", wing: { span: 11.8, root: 3.0, tip: 1.2, y: -0.15 }, canopy: { style: "bubble", t: 0.54, len: 1.9 }, ex: [["cowl_ring"], ["cannon_wing"], ["wing_guns", 1]], gear: { k: "tail", x: 1.75, y: -1.2 } });
F.raiden = mix(F.shiden, { L: 9.4, prof: "stocky", wing: { span: 10.8 }, ex: [["cowl_ring"], ["cannon_wing"]], tail: { hs: 3.6 } });
F.shinden = { k: "p", L: 8.4, fw: 1.0, fh: 1.1, prof: "slim", wingT: 0.62, wing: { span: 11.2, root: 2.4, tip: 1.1, y: -0.2, sweep: 0.2 }, tail: { hs: 3.6, hc: 1.0, hy: 0.1, fin: 1.4, fc: 1.0, hz: 4.0, kind: "none" }, canopy: { style: "bubble", t: 0.66, len: 1.8 }, eng: { k: "pusher" }, prop: { n: 6, s: 0.95 }, gear: { k: "tri", x: 1.4, y: -1.1, nz: 3.2 }, ex: [], canards: true };
F.yak = mix(monoBase, { L: 8.0, prof: "slim", wing: { span: 9.6, root: 2.4, tip: 1.2, y: -0.3 }, canopy: { style: "bubble", t: 0.5, len: 1.7 }, ex: [["cowl_inline"], ["nose_guns"]], gear: { k: "tail", x: 1.35, y: -1.0 }, tail: { hs: 3.2, hc: 1.0, fin: 1.7, fc: 1.1 }, prop: { n: 3 } });
F.yak1 = mix(F.yak, { canopy: { style: "razor", t: 0.52 } });
F.yak9 = mix(F.yak, { L: 8.4, ex: [["cowl_inline"], ["nose_guns"], "ventral_gun_pod"] });
F.lagg = mix(F.yak, { L: 8.4, prof: "deep", wing: { span: 9.8, root: 2.5, tip: 1.2 }, canopy: { style: "razor", t: 0.52 } });
F.la5 = mix(monoBase, { L: 8.4, prof: "deep", wing: { span: 9.8, root: 2.5, tip: 1.2, y: -0.2 }, canopy: { style: "razor", t: 0.52 }, ex: [["cowl_ring"], ["nose_guns"]], gear: { k: "tail", x: 1.5, y: -1.05 } });
F.mig3 = mix(F.p40, { L: 9.0, prof: "slim", wing: { span: 10.2 }, ex: [["chin_rad"], ["nose_guns"]], canopy: { style: "framed", t: 0.5, len: 1.9 } });
F.i185 = mix(F.la5, { L: 9.0, wing: { span: 10.0 }, canopy: { style: "bubble", t: 0.5, len: 1.8 }, ex: [["cowl_ring"], ["cannon_wing"]], prop: { n: 4 } });
F.corsair = mix(monoBase, { L: 9.6, prof: "round", wingT: 0.44, wing: { span: 12.0, root: 2.8, tip: 1.3, y: -0.5, yprof: [0.0, 0.0, 0.5, 0.5], segs: 4 }, canopy: { style: "framed", t: 0.5, len: 1.9, h: 0.6 }, ex: [["cowl_ring"], ["wing_guns", 3]], gear: { k: "tail", x: 1.9, y: -1.3, h: 1.4 }, tail: { hs: 3.8, hc: 1.2, fin: 1.7, fc: 1.2 }, prop: { n: 3, s: 1.2 } });
F.f4f = mix(monoBase, { L: 7.2, fw: 1.3, fh: 1.5, prof: "stocky", wing: { span: 10.0, root: 2.4, tip: 1.3, y: 0.0 }, canopy: { style: "razor", t: 0.52 }, gear: { k: "tail", x: 1.2, y: -1.15 }, ex: [["cowl_ring"], ["wing_guns", 2], "tailhook"], prop: { n: 3 }, tail: { hs: 3.4, fin: 1.4 } });
F.buffalo = mix(F.f4f, { L: 7.6, fw: 1.4, fh: 1.6, wing: { span: 9.6, root: 2.4, y: -0.1 }, canopy: { style: "framed", t: 0.5 }, ex: [["cowl_ring"], ["nose_guns"]] });
F.p47 = mix(monoBase, { L: 10.0, fw: 1.5, fh: 1.7, prof: "tube", wing: { span: 11.8, root: 3.1, tip: 1.5, ell: true, y: -0.35, segs: 4 }, canopy: { style: "bubble", t: 0.55, len: 2.1, h: 0.62 }, ex: [["cowl_ring"], ["supercharger"], ["wing_guns", 4]], gear: { k: "tail", x: 1.8, y: -1.4, h: 1.6, wh: 0.9 }, tail: { hs: 4.2, hc: 1.4, fin: 2.0, fc: 1.5, hz: 0.9 }, prop: { n: 4, s: 1.25 } });
F.p47_early = mix(F.p47, { canopy: { style: "razor", t: 0.55, len: 2.0 } });
F.typhoon = mix(monoBase, { L: 9.6, fw: 1.4, fh: 1.6, prof: "deep", wing: { span: 12.0, root: 3.1, tip: 1.3, y: -0.3 }, canopy: { style: "razor", t: 0.54, len: 2.0 }, ex: [["chin_rad"], ["cannon_wing"], "rockets"], gear: { k: "tail", x: 1.9, y: -1.2 }, tail: { hs: 4.0, fin: 1.9, fc: 1.4 }, prop: { n: 4, s: 1.15 } });
F.tempest = mix(F.typhoon, { L: 10.0, wing: { span: 12.4, ell: true, root: 3.2, tip: 1.0 }, canopy: { style: "bubble", t: 0.54, len: 2.0 }, ex: [["chin_rad"], ["cannon_wing"]], prop: { n: 4 } });
F.boomerang = mix(F.corsair, { L: 8.2, wingT: 0.5, wing: { span: 11.0, y: -0.3, yprof: [0, 0, 0, 0] }, ex: [["cowl_ring"], ["wing_guns", 3]], gear: { k: "tail", x: 1.5, y: -1.1 } });
F.do335 = { k: "p", L: 11.0, fw: 1.3, fh: 1.45, prof: "slim", wingT: 0.52, wing: { span: 11.0, root: 2.8, tip: 1.3, y: -0.4, segs: 4 }, tail: { kind: "triple", hs: 3.2, hc: 1.1, hy: 0.2, fin: 1.7, fc: 1.2, hz: 0.7 }, canopy: { style: "bubble", t: 0.6, len: 2.1 }, eng: { k: "mid_push", front: true }, prop: { n: 3, s: 1.1 }, gear: { k: "tri", x: 1.7, y: -1.2, z: -0.3, nz: 3.8 }, ex: [["cowl_inline"], ["nose_guns"]] };
F.ho_aircraft = F.do335;
F.dive = mix(monoBase, { L: 8.8, fw: 1.2, fh: 1.4, wing: { span: 12.2, root: 2.8, tip: 1.5, y: -0.25 }, canopy: { style: "twin_glaze", t: 0.55, len: 2.0, h: 0.7 }, ex: [["cowl_ring"], "wing_tanks"], gear: { k: "fixed", x: 1.5, y: -1.2 }, turrets: [["tail", 0.04]], tail: { hs: 3.8, fin: 1.7 } });
F.sbd = mix(F.dive, { L: 9.0, wing: { span: 12.4, root: 2.9, y: -0.15 }, gear: { k: "tail", x: 1.7, y: -1.15 }, ex: [["cowl_ring"], ["wing_guns", 1]], turrets: [["tail", 0.12]] });
F.devastator = mix(F.dive, { L: 9.4, fh: 1.35, wing: { span: 13.4, root: 3.0, y: -0.1 }, gear: { k: "fixed", x: 1.5, y: -1.1 }, canopy: { style: "twin_glaze", t: 0.56, len: 2.4, h: 0.6 } });
F.stuka = mix(F.dive, { L: 9.0, prof: "deep", wing: { span: 12.4, root: 2.9, tip: 1.6, y: -0.15, yprof: [0.0, 0.0, 0.6, 0.6], segs: 4 }, gear: { k: "spat", x: 1.8, y: -1.4 }, ex: [["cowl_inline"], "bomb_rack"], canopy: { style: "twin_glaze", t: 0.5, len: 2.0, h: 0.68 }, tail: { kind: "conv", hs: 4.0, fin: 1.6 } });
F.stuka_d = mix(F.stuka, { ex: [["cowl_inline"], ["cannon_wing"]], gear: { k: "spat", x: 1.8, y: -1.4 } });
F.kate = mix(F.dive, { L: 9.0, wing: { span: 12.4, root: 2.8, y: -0.2 }, gear: { k: "fixed", x: 1.4, y: -1.15 }, turrets: [["dorsal", 0.34]] });
F.val = mix(F.dive, { L: 8.4, gear: { k: "spat", x: 1.5, y: -1.1 }, wing: { span: 11.6, root: 2.4, tip: 1.6, y: -0.2 }, turrets: [["tail", 0.14]] });
F.ryusei = mix(F.shiden, { L: 10.0, wing: { span: 12.2, y: -0.45, yprof: [0, 0, 0.5, 0.5] }, ex: [["cowl_ring"], ["cannon_wing"], "wing_tanks"] });
F.il2 = mix(monoBase, { L: 9.4, fw: 1.5, fh: 1.55, prof: "boom", wing: { span: 12.6, root: 3.4, tip: 1.7, y: -0.38 }, canopy: { style: "twin_glaze", t: 0.5, len: 2.4, h: 0.6 }, ex: [["cowl_inline"], ["wing_guns", 2], "rockets"], gear: { k: "fixed", x: 1.5, y: -1.1 }, tail: { hs: 3.8, fin: 1.6, fc: 1.2 }, prop: { n: 3, s: 1.1 }, turrets: [["tail", 0.18]] });
F.bb1 = mix(F.i16, { L: 8.0, fh: 1.4, wing: { span: 11.2, root: 2.8, tip: 1.6, y: -0.2 }, canopy: { style: "twin_glaze", t: 0.5, len: 2.2 }, tail: { hs: 3.4, fin: 1.5 }, ex: [["cowl_ring"], "bomb_rack"] });

// twins
F.p38 = { k: "p38", L: 9.0, fw: 1.3, fh: 1.5 };
F.xp50 = { k: "p38", L: 9.0, fw: 1.3, fh: 1.5, wing: { span: 13.0 } };
F.p38l = F.p38;
F.bf110 = { k: "p", L: 11.0, fw: 1.35, fh: 1.5, prof: "slim", wingT: 0.5, wing: { span: 15.8, root: 3.0, tip: 1.6, y: -0.25, segs: 4 }, tail: { kind: "twin", hs: 5.4, hc: 1.4, hy: 0.3, fin: 2.0, fc: 1.4, hz: 0.6, fx: 0.7 }, canopy: { style: "greenhouse", t: 0.58, len: 2.2, h: 0.6 }, eng: { k: "twin", x: [3.4], len: 3.4, w: 1.0, h: 1.1, tail: 1.2 }, prop: { n: 3, s: 1.0 }, gear: { k: "tail", x: 3.4, y: -1.3, z: 1.0 }, ex: [["nose_guns"], "antenna_array"] };
F.me410 = mix(F.bf110, { L: 11.6, wing: { span: 16.0, root: 3.2, tip: 1.8 }, ex: [["cannon_wing"], "antenna_array"], gear: { k: "tri", x: 3.4, y: -1.3, z: 1.0, nz: 4.2 } });
F.ta154 = mix(F.bf110, { L: 11.4, wing: { span: 16.0, y: -0.1 }, gear: { k: "tri", x: 3.4, y: -1.3, z: 0.6, nz: 4.4 }, ex: [["nose_guns"], "antenna_array"] });
F.beau = mix(F.bf110, { L: 11.4, fh: 1.7, prof: "deep", wing: { span: 17.6, root: 3.6, tip: 1.8, y: -0.5 }, tail: { kind: "conv", hs: 5.8, fin: 2.2, fc: 1.6 }, eng: { k: "twin", x: [3.3], len: 3.6, w: 1.2, h: 1.2 }, prop: { n: 3, s: 1.15 }, canopy: { style: "bubble", t: 0.56, len: 2.0 }, ex: [["cannon_wing"]] });
F.mosq = mix(F.bf110, { L: 11.6, prof: "slim", fh: 1.5, wing: { span: 16.0, root: 3.2, tip: 1.6, y: -0.35 }, tail: { kind: "conv", hs: 5.0, fin: 1.9, fc: 1.4 }, canopy: { style: "bubble", t: 0.62, len: 2.0 }, ex: [["cannon_wing"]], eng: { k: "twin", x: [3.2], len: 3.8, w: 1.0, h: 1.1, tail: 0.8 } });
F.ki45 = mix(F.bf110, { L: 9.6, wing: { span: 14.6 }, tail: { kind: "conv", hs: 5.0, fin: 2.0 }, eng: { k: "twin", x: [3.2], len: 3.2, w: 1.0, h: 1.1 }, canopy: { style: "bubble", t: 0.56, len: 2.2 }, gear: { k: "tail", x: 3.2, y: -1.3, z: 1.0 } });
F.pe3 = mix(F.bf110, { L: 10.4, wing: { span: 15.2 }, canopy: { style: "bubble", t: 0.58, len: 2.2 }, tail: { kind: "twin", fx: 0.6 }, ex: [["nose_guns"]] });
F.wyvern = mix(F.bf110, { L: 10.2, wing: { span: 14.6 }, tail: { kind: "conv", hs: 5.0, fin: 2.0, fc: 1.5 }, canopy: { style: "bubble", t: 0.56 }, ex: [["cannon_wing"]], gear: { k: "tail", x: 3.2, y: -1.3, z: 1.0 } });

// twin bombers
F.twinb = { k: "p", L: 13.0, fw: 1.7, fh: 2.0, prof: "bomber", wingT: 0.5, wing: { span: 19.0, root: 3.8, tip: 1.9, y: -0.2, segs: 4 }, tail: { kind: "twin", hs: 6.0, hc: 1.7, hy: 0.4, fin: 2.4, fc: 1.7, hz: 0.8, fx: 0.8 }, canopy: { style: "twin_glaze", t: 0.9, len: 1.8, h: 0.7 }, eng: { k: "twin", x: [3.7], len: 3.6, w: 1.4, h: 1.4, tail: 1.0 }, prop: { n: 3, s: 1.3 }, gear: { k: "tri", x: 3.7, y: -1.9, z: 0.6, nz: 4.4, wh: 0.9 }, turrets: [["dorsal", 0.52], ["tail", 0.04]], glazedNose: { w: 1.4, h: 1.2, len: 1.3 }, ex: [] };
F.b25 = mix(F.twinb, { wing: { span: 20.0, y: 0.3 }, tail: { kind: "twin", hs: 6.4, hc: 1.7, fin: 2.5, fx: 0.86 }, eng: { k: "twin", x: [3.8], len: 3.8, w: 1.4, h: 1.5 }, canopy: { style: "twin_glaze", t: 0.74, len: 1.9, h: 0.7 }, ex: [["nose_guns"]], gear: { k: "tri", x: 3.8, y: -1.9, nz: 4.4 } });
F.a20 = mix(F.twinb, { L: 12.0, fh: 1.8, fw: 1.5, wing: { span: 17.4, y: 0.1 }, tail: { kind: "conv", hs: 6.2, fin: 2.8, fc: 1.9 }, canopy: { style: "twin_glaze", t: 0.62, len: 1.8 }, glazedNose: { w: 1.3, h: 1.0, len: 1.4 }, turrets: [["dorsal", 0.5], ["ball", 0.3]] });
F.he111 = mix(F.twinb, { L: 13.4, fh: 2.1, prof: "bomber", wing: { span: 22.0, root: 4.4, tip: 2.0, ell: true, y: -0.4 }, tail: { kind: "conv", hs: 7.0, fin: 2.6, fc: 1.9 }, glazedNose: { w: 1.9, h: 1.9, len: 1.8, y: 0.0 }, canopy: { style: "twin_glaze", t: 0.82, len: 1.2 }, turrets: [["dorsal", 0.5], ["ball", 0.4]], gear: { k: "tail", x: 3.9, y: -1.8, z: 0.5, wh: 0.9 } });
F.ju88 = mix(F.twinb, { L: 13.0, wing: { span: 20.0, root: 4.2, tip: 2.0, y: 0.0 }, tail: { kind: "conv", hs: 6.8, fin: 2.8, fc: 1.9 }, canopy: { style: "twin_glaze", t: 0.84, len: 2.2, h: 0.9 }, glazedNose: undefined, gear: { k: "tail", x: 3.9, y: -1.8, z: 0.5 }, turrets: [["dorsal", 0.5], ["ball", 0.46]], ex: [["nose_guns"]] });
F.blenheim = mix(F.twinb, { L: 11.8, fh: 1.8, wing: { span: 17.2, y: 0.5 }, tail: { kind: "conv", hs: 5.8, fin: 2.2, fc: 1.6 }, canopy: { style: "twin_glaze", t: 0.82, len: 1.4 }, glazedNose: { w: 1.1, h: 1.0, len: 1.3, y: -0.1 }, turrets: [["dorsal", 0.5]], gear: { k: "tail", x: 3.5, y: -1.7, z: 0.6 } });
F.welling = mix(F.twinb, { L: 14.0, fh: 2.0, prof: "tube", wing: { span: 22.0, root: 4.4, tip: 2.2, y: -0.3 }, tail: { kind: "conv", hs: 7.2, fin: 3.0, fc: 2.0 }, canopy: { style: "twin_glaze", t: 0.82 }, turrets: [["dorsal", 0.5], ["tail", 0.02], ["nose", 0.96]], glazedNose: undefined, gear: { k: "tail", x: 4.0, y: -1.8, z: 0.4 } });
F.beaufort = mix(F.twinb, { L: 12.8, wing: { span: 18.0, y: 0.1 }, tail: { kind: "conv", hs: 6.2, fin: 2.6, fc: 1.8 }, glazedNose: { w: 1.1, h: 1.0, len: 1.4, y: -0.1 }, ex: [["nose_guns"], "drop_tank"], gear: { k: "tail", x: 3.5, y: -1.7, z: 0.6 }, turrets: [["dorsal", 0.5]] });
F.sb2 = mix(F.twinb, { L: 11.6, fh: 1.7, wing: { span: 17.8, y: 0.0 }, tail: { kind: "conv", hs: 5.8, fin: 2.0, fc: 1.5 }, glazedNose: { w: 1.0, h: 1.0, len: 1.3, y: -0.1 }, gear: { k: "spat", x: 3.4, y: -1.7, z: 0.8 }, turrets: [["dorsal", 0.54]] });
F.pe2 = mix(F.twinb, { L: 11.6, fh: 1.7, wing: { span: 17.6, y: 0.0 }, tail: { kind: "twin", hs: 5.4, fin: 2.4, fx: 0.62 }, glazedNose: { w: 1.1, h: 1.0, len: 1.2, y: -0.1 }, gear: { k: "tail", x: 3.4, y: -1.7, z: 0.8 }, turrets: [["dorsal", 0.54]] });
F.il4 = mix(F.twinb, { L: 13.0, wing: { span: 21.0, ell: true, root: 4.4, y: -0.3 }, tail: { kind: "conv", hs: 6.6, fin: 2.8, fc: 1.9 }, canopy: { style: "twin_glaze", t: 0.84 }, glazedNose: { w: 1.4, h: 1.4, len: 1.8, y: 0.0 }, gear: { k: "tail", x: 3.7, y: -1.8, z: 0.5 }, turrets: [["dorsal", 0.46], ["ball", 0.44]] });
F.ki49 = mix(F.twinb, { L: 13.4, wing: { span: 21.4, y: -0.1 }, tail: { kind: "conv", hs: 6.4, fin: 2.8, fc: 1.9 }, glazedNose: { w: 1.4, h: 1.4, len: 1.8, y: 0.0 }, gear: { k: "tail", x: 3.7, y: -1.8, z: 0.5 }, turrets: [["dorsal", 0.5], ["tail", 0.02]] });
F.g4m = mix(F.twinb, { L: 14.6, fh: 2.0, prof: "tube", wing: { span: 22.6, root: 4.6, tip: 2.2, y: 0.0 }, tail: { kind: "conv", hs: 7.0, fin: 3.0, fc: 2.0 }, glazedNose: { w: 1.4, h: 1.6, len: 2.0 }, gear: { k: "tail", x: 3.9, y: -1.8, z: 0.6 }, turrets: [["dorsal", 0.5], ["tail", 0.02], ["waist", 0.4]] });
F.tu2 = mix(F.twinb, { L: 13.4, wing: { span: 20.6, y: -0.2 }, tail: { kind: "twin", hs: 6.0, fin: 2.6, fx: 0.64 }, glazedNose: { w: 1.2, h: 1.2, len: 1.5 }, gear: { k: "tri", x: 3.8, y: -1.9, z: 0.6, nz: 4.6 }, turrets: [["dorsal", 0.56]] });
F.b10 = mix(F.twinb, { L: 12.2, wing: { span: 19.0, y: 0.1 }, tail: { kind: "conv", hs: 6.0, fin: 2.4, fc: 1.6 }, glazedNose: { w: 1.1, h: 1.0, len: 1.4 }, gear: { k: "tail", x: 3.6, y: -1.7, z: 0.6 }, turrets: [["dorsal", 0.5], ["ball", 0.3]] });
F.ju_prem = mix(F.twinb, { L: 11.0, fh: 1.6, wing: { span: 16.0 }, ex: [["nose_guns"]] });
// heavy bombers
F.heavy = { k: "p", L: 18.0, fw: 2.1, fh: 2.4, prof: "bomber", wingT: 0.46, wing: { span: 30.0, root: 5.4, tip: 2.6, y: 0.4, segs: 5 }, tail: { kind: "conv", hs: 9.0, hc: 2.2, hy: 0.6, fin: 3.4, fc: 2.6, hz: 1.0 }, canopy: { style: "twin_glaze", t: 0.88, len: 2.0, h: 0.8 }, eng: { k: "twin", x: [3.8, 8.4], len: 3.8, w: 1.5, h: 1.5 }, prop: { n: 3, s: 1.3 }, gear: { k: "tail", x: 3.8, y: -2.2, z: 0.8, wh: 1.1, h: 1.6 }, turrets: [["dorsal", 0.66], ["ball", 0.5], ["tail", 0.02], ["waist", 0.3]], glazedNose: { w: 1.6, h: 1.5, len: 1.4, y: -0.1 }, ex: [] };
F.b17 = mix(F.heavy, { wing: { span: 31.0, root: 5.6, tip: 2.6 }, tail: { kind: "conv", fin: 4.2, fc: 3.0, hs: 9.4 }, ex: [["nose_guns"]] });
F.b24 = mix(F.heavy, { prof: "deep", fh: 2.6, wing: { span: 33.0, root: 4.6, tip: 2.4, y: 0.9, ell: true }, tail: { kind: "twin", hs: 8.4, hy: 0.9, fin: 3.4, fc: 2.6, fx: 0.9 }, gear: { k: "tri", x: 4.0, y: -2.2, z: 0.8, nz: 7.0, wh: 1.1 }, canopy: { style: "twin_glaze", t: 0.84, len: 2.2 } });
F.he177 = mix(F.heavy, { L: 19.4, wing: { span: 31.0, y: 0.1 }, tail: { kind: "conv", hs: 9.6, fin: 3.6, fc: 2.8 }, eng: { k: "twin", x: [3.8], len: 4.4, w: 2.0, h: 1.8 }, glazedNose: { w: 1.9, h: 1.8, len: 1.7, y: -0.1 }, canopy: { style: "twin_glaze", t: 0.84 }, gear: { k: "tail", x: 4.0, y: -2.2, z: 0.8, wh: 1.2 } });
F.lanc = mix(F.heavy, { L: 20.0, fh: 2.5, wing: { span: 31.0, root: 5.4, tip: 2.4, y: 0.4, segs: 5 }, tail: { kind: "twin", hs: 9.0, fin: 3.4, fc: 2.8, fx: 0.86 }, eng: { k: "twin", x: [3.6, 8.2], len: 4.4, w: 1.4, h: 1.4 }, prop: { n: 3, s: 1.25 }, turrets: [["dorsal", 0.7], ["ball", 0.5], ["tail", 0.02]] });
F.halifax = mix(F.lanc, { L: 19.0, wing: { span: 30.0, root: 5.8, y: 0.8 }, tail: { kind: "twin", hs: 8.4, fin: 3.2, fc: 2.8, fx: 0.9 } });
F.pe8 = mix(F.heavy, { L: 17.4, wing: { span: 30.0, y: 0.2 }, tail: { kind: "twin", hs: 8.2, fin: 3.2, fx: 0.9, fc: 2.4 }, eng: { k: "twin", x: [4.0, 8.6], len: 4.0, w: 1.5, h: 1.5 }, glazedNose: undefined });
F.g8n = mix(F.heavy, { L: 20.0, fh: 2.8, wing: { span: 34.0, root: 5.6, tip: 2.8 }, eng: { k: "twin", x: [4.4, 8.8], len: 4.0, w: 1.5, h: 1.6 }, tail: { kind: "twin", hs: 9.0, fin: 4.4, fc: 3.0, fx: 0.86 }, prop: { n: 4, s: 1.3 } });
F.bv238 = mix(F.heavy, { L: 16.0, wing: { span: 26.0 }, ex: [] });

// ---------------------------------------------------------------- JET FAMILIES
const jetBase = { k: "j", L: 11.0, fw: 1.25, fh: 1.3, prof: "jetA", wingT: 0.46, wing: { span: 9.6, root: 3.2, tip: 1.4, sweep: 0.5, th: 0.24, segs: 4 },
  tail: { kind: "conv", hs: 4.4, hc: 1.7, hy: 0.15, fin: 2.2, fc: 1.8, hz: 0.9, finSweep: -0.5 },
  canopy: { style: "bubble", t: 0.7, len: 2.2, h: 0.6 }, intake: { k: "side", t: 0.66, len: 2.4 }, noz: { n: 1, s: 1.1 }, gear: {}, ex: [] };
// first-gen
F.p80 = mix(jetBase, { L: 10.4, fw: 1.35, fh: 1.4, prof: "jetB", wing: { span: 11.8, root: 3.0, tip: 1.6, sweep: 0.0, y: -0.2, th: 0.28 }, tail: { kind: "conv", hs: 4.4, hc: 1.5, hy: 0.7, fin: 2.0, fc: 1.7, finSweep: -0.2 }, intake: { k: "wingroot", t: 0.62 }, ex: [["tip_tanks"]], noz: { n: 1, s: 0.9 } });
F.f84 = mix(F.p80, { L: 11.4, fw: 1.5, fh: 1.5, prof: "jetPod", wing: { span: 11.2, root: 3.1, tip: 1.6, sweep: 0.2 }, intake: { k: "nose" }, tail: { kind: "conv", hs: 4.2, hy: 0.4, fin: 2.2, finSweep: -0.4 }, ex: [["tip_tanks"]] });
F.f84_late = mix(F.f84, { ex: [["tip_tanks"], ["pylons", 1]] });
F.he162 = { ...mix(jetBase, { L: 9.0, fw: 1.1, fh: 1.3, prof: "jetB", wing: { span: 7.2, root: 2.6, tip: 1.3, sweep: 0.0, y: 0.3, dih: -0.14 }, tail: { kind: "twin", hs: 3.0, hc: 1.3, hy: 0.4, fin: 1.7, fc: 1.2, fx: 0.9, finSweep: -0.2 }, canopy: { style: "bubble", t: 0.78, len: 1.5 }, intake: { k: "dorsal", t: 0.5, len: 1.5 }, noz: { n: 1, s: 0.8, y: 0.55 }, gear: { y: -0.85 } }) };
F.me262 = mix(jetBase, { L: 10.6, fw: 1.35, fh: 1.1, prof: "round", wing: { span: 12.6, root: 3.2, tip: 1.4, sweep: 0.3, y: -0.35, th: 0.26 }, tail: { kind: "conv", hs: 4.4, hy: 0.15, fin: 1.7, fc: 1.5, finSweep: -0.3 }, pods: { x: 2.6, len: 3.0, w: 1.0, dy: -0.5, dz: 0.3 }, intake: null, noz: { n: 0 }, canopy: { style: "bubble", t: 0.7, len: 1.9, h: 0.5 }, ex: [["cannon_nose"]] });
F.me262 = { ...F.me262, ex: [] };
F.yak15 = mix(jetBase, { L: 9.4, fw: 1.3, fh: 1.4, prof: "round", wing: { span: 9.2, root: 2.6, tip: 1.5, sweep: 0.0, y: -0.2 }, canopy: { style: "bubble", t: 0.62, len: 1.7 }, tail: { kind: "conv", hs: 4.0, hy: 0.15, fin: 1.7, fc: 1.4 }, intake: { k: "nose" }, noz: { n: 1, s: 0.9, y: -0.1 }, gear: { k: "spat" } });
F.mig9 = mix(jetBase, { L: 10.4, fw: 1.4, fh: 1.4, prof: "jetB", wing: { span: 10.0, root: 3.0, tip: 1.6, sweep: 0.2, y: 0.0 }, intake: { k: "nose", split: true }, noz: { n: 2, x: 0.5, s: 0.6 }, canopy: { style: "bubble", t: 0.65, len: 1.8 }, tail: { kind: "conv", hs: 4.0, hy: 0.3, fin: 2.0, finSweep: -0.4 } });
F.meteor = mix(jetBase, { L: 11.6, fw: 1.4, fh: 1.4, prof: "round", wing: { span: 11.6, root: 3.2, tip: 1.7, sweep: 0.0, y: -0.3 }, pods: { x: 2.2, len: 3.4, w: 1.15, dy: -0.28, dz: 0.3 }, intake: null, noz: { n: 0 }, canopy: { style: "bubble", t: 0.7, len: 2.0 }, tail: { kind: "conv", hs: 4.6, hy: 0.45, fin: 2.2, fc: 1.7, finSweep: -0.25 }, ex: [] });
F.vampire = { ...mix(jetBase, { L: 9.0, fw: 1.4, fh: 1.4, prof: "jetPod", wing: { span: 11.2, root: 2.8, tip: 1.6, sweep: 0.0, y: 0.0 }, intake: { k: "wingroot", t: 0.7 }, canopy: { style: "bubble", t: 0.72, len: 1.6 }, tail: { kind: "twin", hs: 4.4, hy: 0.55, fin: 1.9, fc: 1.5, hz: 4.2, fx: 0.92, finSweep: -0.3 }, twinTail: { w: 0.62, h: 0.62, len: 5.0, x: 1.8 }, noz: { n: 1, s: 0.8, y: -0.1 }, ex: [] }) };
F.canberra = mix(jetBase, { L: 14.0, fw: 1.6, fh: 1.7, prof: "tube", wing: { span: 19.4, root: 4.6, tip: 2.4, sweep: 0.0, y: 0.0, th: 0.34, segs: 4 }, pods: { x: 2.8, len: 3.6, w: 1.2, dy: 0.0, dz: 0.0 }, tail: { kind: "conv", hs: 6.4, hy: 0.35, fin: 2.4, fc: 2.0, finSweep: -0.3 }, intake: null, noz: { n: 0 }, canopy: { style: "bubble", t: 0.76, len: 2.0 }, ex: [["bomb_bay_glass"]], gear: { x: 3.0, y: -1.4 }, heavy: false, bomber: true });
F.ar234 = mix(jetBase, { L: 11.4, fw: 1.3, fh: 1.4, prof: "tube", wing: { span: 14.4, root: 3.2, tip: 1.6, sweep: 0.2, y: 0.5, th: 0.26 }, pods: { x: 2.6, len: 3.0, w: 1.0, dy: -0.45 }, intake: null, noz: { n: 0 }, canopy: { style: "twin_glaze", t: 0.9, len: 1.6, h: 0.9 }, tail: { kind: "conv", hs: 4.6, hy: 0.6, fin: 2.0, fc: 1.7, finSweep: -0.3 }, bomber: true });
F.il28 = mix(F.canberra, { L: 14.6, wing: { span: 18.2, root: 4.2, tip: 2.0, sweep: 0.2, y: 0.6 }, pods: { x: 3.0, len: 3.6, w: 1.2, dy: -0.4 }, canopy: { style: "twin_glaze", t: 0.9, len: 2.0 }, tail: { kind: "conv", hs: 6.0, hy: 0.4, fin: 2.8, fc: 2.2, finSweep: -0.4 }, ex: [["tip_tanks"]] });
F.ho229 = { k: "j", L: 7.0, fw: 2.8, fh: 0.8, prof: "slab", flyingWing: true, wingT: 0.5, wing: { span: 16.0, root: 7.0, tip: 2.4, sweep: 0.55, y: 0.0, th: 0.3, segs: 5 }, tail: { kind: "none", hs: 0 }, canopy: { style: "bubble", t: 0.55, len: 1.6, h: 0.5 }, intake: null, pods: { x: 1.3, len: 2.4, w: 0.9, dy: -0.15, dz: -1.0, ab: true }, noz: { n: 0 }, gear: { x: 1.8, y: -0.9, nz: 2.2 }, ex: [] };
F.kikka = mix(jetBase, { L: 8.4, fw: 1.1, fh: 1.2, prof: "jetB", wing: { span: 8.6, root: 2.4, tip: 1.2, sweep: 0.4, y: 0.4 }, pods: { x: 1.2, len: 2.4, w: 0.8, dy: 0.2, dz: -0.5 }, intake: null, noz: { n: 0 }, tail: { kind: "conv", hs: 3.4, hy: 0.15, fin: 1.7, fc: 1.4 }, canopy: { style: "bubble", t: 0.72, len: 1.4, h: 0.5 } });
F.sabre = mix(jetBase, { L: 11.2, fw: 1.45, fh: 1.45, prof: "jetPod", wing: { span: 10.4, root: 3.6, tip: 1.8, sweep: 0.6, y: -0.2 }, intake: { k: "nose" }, canopy: { style: "bubble", t: 0.68, len: 2.0 }, tail: { kind: "conv", hs: 4.4, hy: 0.15, fin: 2.2, fc: 1.9, finSweep: -0.7 }, noz: { n: 1, s: 0.95 }, ex: [["wing_guns", 0]] });
F.mig15 = mix(F.sabre, { L: 10.6, fw: 1.5, fh: 1.5, wing: { span: 10.2, root: 3.4, tip: 1.8, sweep: 0.6, y: 0.1 }, tail: { kind: "T", hs: 4.2, hy: 0.15, fin: 2.2, fc: 1.9, finSweep: -0.6 }, canopy: { style: "bubble", t: 0.68, len: 1.9 }, ex: [] });   // the real MiG-15 had no tip tanks
F.mig17 = mix(F.mig15, { L: 11.2, wing: { sweep: 0.75, span: 10.4, root: 3.8 }, ex: [["airbrake"]], noz: { n: 1, s: 1.1 } });
F.cougar = mix(F.sabre, { L: 11.4, wing: { span: 10.6, root: 3.8, tip: 2.0, sweep: 0.6, y: -0.15 }, tail: { kind: "conv", hs: 4.6, hy: 0.3, fin: 2.2, finSweep: -0.6 }, ex: [["probe"], "hook"] });
F.hunter = mix(F.sabre, { L: 12.0, prof: "jetA", wing: { span: 10.6, root: 3.8, tip: 1.8, sweep: 0.62, y: -0.1 }, intake: { k: "wingroot", t: 0.62, w: 0.7 }, ex: [["pylons", 1]], noz: { n: 1, s: 1.0 } });
F.swift = mix(F.hunter, { L: 12.4, canopy: { style: "bubble", t: 0.7, len: 2.0 }, wing: { sweep: 0.7 }, tail: { kind: "conv", hs: 4.6, hy: 0.1 } });
F.g91 = mix(F.sabre, { L: 10.4, fw: 1.3, fh: 1.35, wing: { span: 9.0, root: 3.3, tip: 1.5, sweep: 0.5 }, intake: { k: "wingroot", t: 0.62, w: 0.65 }, ex: [["pylons", 1], "pitot"], tail: { kind: "conv", hs: 4.0, hy: 0.15 } });
F.cl13 = F.sabre;
F.alpha = mix(jetBase, { L: 12.0, fw: 1.3, fh: 1.4, prof: "jetB", wing: { span: 9.0, root: 3.4, tip: 1.7, sweep: 0.4, y: 0.5, th: 0.22 }, pods: undefined, intake: { k: "side", t: 0.58, len: 2.0, w: 0.6, h: 0.9 }, noz: { n: 2, x: 0.4, s: 0.7 }, canopy: { style: "bubble", t: 0.7, len: 2.8, tandem: true }, tail: { kind: "conv", hs: 4.2, hy: 0.35, fin: 2.2, fc: 1.8, finSweep: -0.5 }, ex: [["pylons", 1]], twinTail: { w: 0.5, h: 0.5, len: 1.0, x: 0.4 } });
F.su7 = mix(jetBase, { L: 14.0, fw: 1.55, fh: 1.55, prof: "jetPod", wing: { span: 9.6, root: 5.2, tip: 2.2, sweep: 0.95, y: -0.3 }, intake: { k: "nose", cone: true }, tail: { kind: "conv", hs: 4.8, hy: 0.2, fin: 2.6, fc: 2.4, finSweep: -0.9 }, canopy: { style: "bubble", t: 0.68, len: 2.0 }, noz: { n: 1, s: 1.2 }, ex: [["pylons", 2], "drag_chute"] });
F.t2 = mix(jetBase, { L: 13.0, fw: 1.3, fh: 1.35, prof: "jetA", wing: { span: 9.6, root: 4.4, tip: 1.9, sweep: 0.5, y: 0.45 }, intake: { k: "side", t: 0.6, len: 2.2, w: 0.6 }, canopy: { style: "bubble", t: 0.7, len: 2.8, tandem: true }, noz: { n: 2, x: 0.45, s: 0.75 }, tail: { kind: "conv", hs: 4.6, hy: 0.15, fin: 2.2, fc: 2.0, finSweep: -0.6 }, ex: [["pylons", 1]] });
// supersonic
F.f4 = mix(jetBase, { L: 14.0, fw: 1.55, fh: 1.55, prof: "jetA", wingT: 0.46, wing: { span: 11.8, root: 5.0, tip: 2.0, sweep: 0.62, y: -0.1, th: 0.3, segs: 5, dih: 0.0 }, intake: { k: "side", t: 0.6, len: 3.0, w: 1.05, ramp: true }, canopy: { style: "bubble", t: 0.7, len: 3.2, h: 0.64, tandem: true }, noz: { n: 2, x: 0.5, s: 0.95 }, tail: { kind: "conv", hs: 5.8, hc: 2.0, hy: -0.3, fin: 2.6, fc: 2.3, finSweep: -0.8 }, ex: [["pylons", 2], "probe", "hook", "radome"], gear: { y: -1.2 } });
F.f4e = mix(F.f4, { ex: [["pylons", 2], "hook", "radome"], L: 14.4 });
F.f4_fgr = mix(F.f4, { ex: [["pylons", 2], "hook"] });
F.f104 = mix(jetBase, { L: 14.0, fw: 1.2, fh: 1.25, prof: "needle", wing: { span: 6.4, root: 3.2, tip: 1.8, sweep: 0.08, y: -0.2, th: 0.12, segs: 3 }, tail: { kind: "T", hs: 4.4, hc: 1.8, hy: 0.0, fin: 2.4, fc: 2.2, finSweep: -0.9 }, intake: { k: "side", t: 0.58, len: 2.4, w: 0.55, h: 0.95 }, canopy: { style: "bubble", t: 0.72, len: 2.0, h: 0.5 }, noz: { n: 1, s: 1.0 }, ex: [], gear: { x: 1.2 } });   // no fixed tip tanks: the F-104 hangs its AIM-9s on the wing tips (payload)
F.mig21 = mix(jetBase, { L: 13.0, fw: 1.3, fh: 1.35, prof: "jetB", wing: { span: 8.0, root: 5.2, tip: 1.3, sweep: 0.95, y: -0.1, th: 0.2, segs: 3 }, intake: { k: "nose", cone: true, t: 1 }, canopy: { style: "bubble", t: 0.7, len: 2.0 }, tail: { kind: "conv", hs: 4.4, hc: 2.2, hy: 0.0, fin: 3.0, fc: 2.8, finSweep: -0.95 }, noz: { n: 1, s: 1.0 }, ex: [["pylons", 1], "spine", "drag_chute"] });
F.mig23 = mix(jetBase, { L: 14.6, fw: 1.55, fh: 1.5, prof: "jetA", wing: { span: 12.8, root: 5.6, tip: 2.2, sweep: 0.3, y: 0.0, swing: true }, swing: { inner: 1.8, max: 1.1 }, intake: { k: "side", t: 0.58, len: 2.8, w: 0.9 }, canopy: { style: "bubble", t: 0.7, len: 2.2 }, tail: { kind: "conv", hs: 5.6, hy: -0.2, fin: 3.0, fc: 2.6, finSweep: -0.8 }, noz: { n: 1, s: 1.15 }, ex: [["pylons", 1], "ventral_fins", "drag_chute"] });
F.mig25 = mix(jetBase, { L: 16.0, fw: 1.9, fh: 1.5, prof: "jetA", wing: { span: 13.4, root: 5.8, tip: 2.0, sweep: 0.5, y: 0.45, th: 0.22, dih: -0.1 }, intake: { k: "side", t: 0.56, len: 3.4, w: 1.2, ramp: true }, canopy: { style: "bubble", t: 0.72, len: 2.4 }, tail: { kind: "twin", hs: 5.6, hy: 0.4, fin: 3.0, fc: 2.6, fx: 0.62, finSweep: -0.7 }, noz: { n: 2, x: 0.8, s: 1.2 }, ex: [["pylons", 1]] });
F.mig31 = mix(F.mig25, { L: 17.0, wing: { span: 14.2 }, canopy: { style: "bubble", t: 0.74, len: 3.2, tandem: true }, ex: [["pylons", 2]], intake: { k: "side", t: 0.56, len: 3.4, w: 1.2 } });
F.f14 = mix(jetBase, { L: 16.0, fw: 2.2, fh: 1.3, prof: "jetB", wing: { span: 14.0, root: 5.2, tip: 2.2, sweep: 0.3, y: 0.3, swing: true }, swing: { inner: 2.2, max: 1.15 }, intake: { k: "side", t: 0.54, len: 3.2, w: 1.0 }, canopy: { style: "bubble", t: 0.72, len: 3.0, tandem: true }, tail: { kind: "twin", hs: 4.0, hy: 0.35, fin: 2.8, fc: 2.4, fx: 0.62, finSweep: -0.5 }, noz: { n: 2, x: 1.15, s: 1.0 }, ex: [["pylons", 1], "ventral_fins"] });
F.tornado = mix(jetBase, { L: 14.6, fw: 1.55, fh: 1.4, prof: "jetA", wing: { span: 13.0, root: 5.4, tip: 2.2, sweep: 0.3, y: 0.3, swing: true }, swing: { inner: 1.7, max: 1.1 }, intake: { k: "side", t: 0.54, len: 3.0, w: 0.9 }, canopy: { style: "bubble", t: 0.7, len: 3.2, tandem: true }, tail: { kind: "conv", hs: 5.4, hy: 0.0, fin: 3.0, fc: 2.4, finSweep: -0.8 }, noz: { n: 2, x: 0.5, s: 0.9 }, ex: [["pylons", 2], "probe"] });
F.lightning = mix(jetBase, { L: 15.6, fw: 1.9, fh: 1.9, prof: "jetPod", wing: { span: 9.6, root: 6.0, tip: 2.0, sweep: 1.0, y: 0.15, th: 0.2, dih: 0.0 }, intake: { k: "nose", cone: true }, canopy: { style: "bubble", t: 0.72, len: 1.8 }, tail: { kind: "conv", hs: 5.0, hy: -0.3, fin: 3.0, fc: 2.8, finSweep: -0.9 }, noz: { n: 2, x: 0.6, s: 1.0, y: -0.5 }, ex: [["pylons", 0]], pods: undefined });
F.lightning = { ...F.lightning, tail: { kind: "conv", hs: 5.0, hy: -0.3, fin: 3.0, fc: 2.8, finSweep: -0.9 } };
// modern
F.f16 = mix(jetBase, { L: 12.6, fw: 1.3, fh: 1.35, prof: "jetA", wing: { span: 9.8, root: 4.8, tip: 1.2, sweep: 0.62, y: -0.1, th: 0.2, segs: 3 }, intake: { k: "chin", t: 0.62, len: 2.4, wMul: 0.8 }, canopy: { style: "jet_bubble", t: 0.7, len: 2.8, h: 0.66, spine: true, spineLen: 3.0 }, tail: { kind: "conv", hs: 5.4, hc: 2.2, hy: -0.1, fin: 2.6, fc: 2.2, finSweep: -0.7 }, noz: { n: 1, s: 1.1 }, ex: [["tip_rails"], ["pylons", 2], "pitot"], lerx: { w: 0.9, len: 3.0 } });
F.f16xl = mix(F.f16, { wing: { crank: 0.4, span: 10.2, root: 8.0, tip: 1.6, sweep: 0.9, sweepIn: 1.15, sweepOut: 0.6, y: -0.1 }, lerx: undefined });
F.hornet = mix(jetBase, { L: 13.2, fw: 1.5, fh: 1.35, prof: "jetA", wing: { span: 11.4, root: 4.4, tip: 1.6, sweep: 0.4, y: 0.0 }, intake: { k: "cheek", t: 0.64, len: 2.6, w: 0.75 }, canopy: { style: "jet_bubble", t: 0.72, len: 2.8, h: 0.62 }, tail: { kind: "twin", hs: 5.0, hy: 0.0, fin: 2.6, fc: 2.2, fx: 0.5, finSweep: -0.6, finTilt: 0.35 }, tail2: undefined, noz: { n: 2, x: 0.5, s: 0.9 }, ex: [["tip_rails"], ["pylons", 2], "probe", "hook"], lerx: { w: 1.1, len: 3.6 } });
F.tail_twinc = { tail: { kind: "twinc", fx: 0.5 } };
F.eagle = mix(jetBase, { L: 15.4, fw: 2.1, fh: 1.35, prof: "jetA", wing: { span: 13.0, root: 5.6, tip: 2.2, sweep: 0.6, y: 0.35, th: 0.24 }, intake: { k: "side", t: 0.58, len: 3.2, w: 1.0, ramp: true }, canopy: { style: "jet_bubble", t: 0.72, len: 3.0, h: 0.66 }, tail: { kind: "twin", hs: 5.6, hy: 0.35, fin: 3.2, fc: 2.6, fx: 0.78, finSweep: -0.6 }, noz: { n: 2, x: 0.95, s: 1.0 }, ex: [["airbrake"], ["pylons", 1], "conformal"] });
F.eagle_c = mix(F.eagle, { ex: [["airbrake"], ["pylons", 1]] });
F.strike = mix(F.eagle, { ex: [["airbrake"], ["pylons", 2], "conformal"] });
F.f22 = mix(jetBase, { L: 15.6, fw: 2.1, fh: 1.2, prof: "jetB", wing: { span: 12.2, root: 6.2, tip: 1.6, sweep: 0.7, y: 0.1, th: 0.2, segs: 4 }, intake: { k: "diamond", t: 0.6, len: 3.0, w: 0.8 }, canopy: { style: "stealth_bubble", t: 0.7, len: 3.2, h: 0.6, spine: true }, tail: { kind: "twinc", hs: 6.0, hy: 0.15, fin: 2.4, fc: 2.4, fx: 0.52, finSweep: -0.6 }, noz: { n: 2, x: 0.68, s: 1.0 }, ex: [] });
F.f35 = mix(F.f22, { L: 14.2, fw: 1.8, fh: 1.5, prof: "jetA", wing: { span: 10.8, root: 5.2, tip: 1.8, sweep: 0.55 }, intake: { k: "diamond", t: 0.6, len: 2.6, w: 0.75 }, tail: { kind: "twinc", hs: 5.2, fin: 2.2, fx: 0.5 }, noz: { n: 1, s: 1.3 }, canopy: { style: "stealth_bubble", t: 0.72, len: 2.6 } });
F.f35b = mix(F.f35, { L: 13.8, noz: { n: 1, s: 1.3 } });
F.yf23 = mix(F.f22, { L: 15.2, fw: 2.0, fh: 1.1, wing: { span: 12.4, root: 7.0, tip: 1.2, sweep: 0.85 }, tail: { kind: "vee", hs: 0, fin: 2.2, fc: 2.8, vs: 0.8, hy: 0.4 }, intake: { k: "diamond", t: 0.55, len: 3.0, w: 0.8 }, noz: { n: 2, x: 0.7, s: 1.0, y: 0.2 }, canopy: { style: "stealth_bubble", t: 0.7, len: 3.2 } });
F.j20 = mix(F.f22, { L: 17.0, fw: 2.0, fh: 1.3, wing: { span: 12.8, root: 6.8, tip: 1.4, sweep: 0.8, y: 0.0 }, tail: { kind: "twinc", hs: 0, hy: 0.25, fin: 2.0, fc: 2.2, fx: 0.5 }, canards: { t: 0.62, span: 2.0, chord: 1.4, y: 0.3, dih: -0.2 }, intake: { k: "diamond", t: 0.6, len: 3.0, w: 0.8 }, canopy: { style: "stealth_bubble", t: 0.72, len: 3.2 }, noz: { n: 2, x: 0.7, s: 1.0 } });
F.j35 = mix(F.f22, { L: 15.0, wing: { span: 11.6, root: 6.2, tip: 1.4, sweep: 0.8 }, tail: { kind: "twinc", hs: 0, hy: 0.0, fin: 2.2, fc: 2.2, fx: 0.5 }, noz: { n: 1, s: 1.3 } });
F.su57 = mix(F.f22, { L: 16.4, fw: 2.1, fh: 1.2, wing: { span: 12.6, root: 6.0, tip: 1.6, sweep: 0.6, y: 0.2 }, tail: { kind: "twinc", hs: 5.8, hy: 0.15, fin: 2.5, fc: 2.3, fx: 0.8 }, lerx: { w: 1.0, len: 3.2 }, noz: { n: 2, x: 0.9, s: 1.0 }, intake: { k: "diamond", t: 0.58, len: 3.0, w: 0.8 }, ex: [] });
F.su47 = mix(F.f22, { L: 17.0, fw: 2.1, fh: 1.2, wing: { span: 13.2, root: 6.4, tip: 2.0, sweep: -0.5, y: 0.2 }, tail: { kind: "twin", hs: 4.0, hy: 0.2, fin: 2.4, fc: 2.2, fx: 0.7, finSweep: -0.4 }, canards: { t: 0.64, span: 2.4, chord: 1.4, y: 0.35 }, noz: { n: 2, x: 0.9, s: 1.0 }, intake: { k: "side", t: 0.56, len: 3.0, w: 0.8 }, canopy: { style: "stealth_bubble", t: 0.7, len: 3.0 } });
F.mig29 = mix(jetBase, { L: 14.0, fw: 2.2, fh: 1.35, prof: "jetA", wing: { span: 11.4, root: 5.2, tip: 1.8, sweep: 0.7, y: 0.1 }, intake: { k: "side", t: 0.54, len: 3.0, w: 0.9 }, canopy: { style: "jet_bubble", t: 0.72, len: 2.8, h: 0.6 }, tail: { kind: "twinc", hs: 5.6, hy: 0.2, fin: 2.7, fc: 2.3, fx: 0.64, finSweep: -0.6 }, noz: { n: 2, x: 0.8, s: 0.95 }, lerx: { w: 1.1, len: 3.6 }, ex: [["pylons", 2], "irst"] });
F.su27 = mix(jetBase, { L: 17.0, fw: 2.3, fh: 1.35, prof: "jetA", wing: { span: 14.0, root: 6.4, tip: 2.0, sweep: 0.7, y: 0.2 }, intake: { k: "cheek", t: 0.6, len: 3.0, w: 0.9 }, canopy: { style: "jet_bubble", t: 0.7, len: 3.2, h: 0.66 }, tail: { kind: "twin", hs: 5.2, hy: 0.2, fin: 3.0, fc: 2.6, fx: 0.8, finSweep: -0.6 }, noz: { n: 2, x: 0.95, s: 1.0 }, lerx: { w: 1.2, len: 4.0 }, ex: [["boom_tail"], ["tip_rails"], ["pylons", 2], "irst"] });
F.su30 = mix(F.su27, { canards: { t: 0.62, span: 2.2, chord: 1.2, y: 0.35 }, canopy: { style: "jet_bubble", t: 0.7, len: 3.4, tandem: true } });
F.su35 = mix(F.su27, { ex: [["boom_tail"], ["pylons", 2], "irst"] });
F.su34 = mix(F.su27, { L: 17.6, fw: 2.6, fh: 1.8, canopy: { style: "jet_bubble", t: 0.72, len: 3.0, tandem: true }, canards: { t: 0.62, span: 2.0, chord: 1.1, y: 0.3 }, ex: [["pylons", 2], "boom_tail"], bomber: true });
F.su24 = mix(jetBase, { L: 14.8, fw: 1.9, fh: 1.4, prof: "jetA", wing: { span: 13.2, root: 5.6, tip: 2.4, sweep: 0.3, y: 0.3, swing: true }, swing: { inner: 1.7, max: 1.1 }, intake: { k: "side", t: 0.54, len: 3.0, w: 1.0 }, canopy: { style: "bubble", t: 0.72, len: 3.0, tandem: true }, tail: { kind: "conv", hs: 5.4, hy: -0.1, fin: 3.0, fc: 2.6, finSweep: -0.8 }, noz: { n: 2, x: 0.5, s: 0.9 }, ex: [["pylons", 2]], bomber: true });
F.su25 = mix(jetBase, { L: 14.0, fw: 1.4, fh: 1.4, prof: "jetB", wing: { span: 14.6, root: 3.6, tip: 2.2, sweep: 0.1, y: 0.3, th: 0.3 }, pods: { x: 1.4, len: 2.8, w: 0.9, dy: 0.3, dz: -0.8 }, intake: null, noz: { n: 0 }, canopy: { style: "bubble", t: 0.76, len: 2.2 }, tail: { kind: "twin", hs: 4.4, hy: 0.4, fin: 2.4, fc: 2.0, fx: 0.86, finSweep: -0.5 }, ex: [["pylons", 3], "gun_nose"], bomber: true });
F.su22 = mix(F.su7, { wing: { span: 10.4, root: 5.4, tip: 2.2, sweep: 0.3, swing: true }, swing: { inner: 1.7, max: 1.0 }, intake: { k: "nose", cone: true }, ex: [["pylons", 2]], canopy: { style: "bubble", t: 0.68, len: 2.0 } });
F.su39 = F.su25;
F.a10 = mix(jetBase, { L: 14.0, fw: 1.5, fh: 1.5, prof: "jetB", wing: { span: 17.0, root: 4.2, tip: 2.6, sweep: 0.0, y: 0.1, th: 0.34 }, pods: { x: 1.6, len: 2.8, w: 1.0, dy: 0.65, dz: -1.5 }, intake: null, noz: { n: 0 }, canopy: { style: "bubble", t: 0.7, len: 2.8, h: 0.64 }, tail: { kind: "twin", hs: 6.2, hy: 0.7, fin: 2.8, fc: 2.0, fx: 0.7, finSweep: -0.2 }, ex: [["pylons", 3], "gun_nose"], bomber: true });
F.a4 = mix(jetBase, { L: 9.6, fw: 1.2, fh: 1.3, prof: "jetB", wing: { span: 8.4, root: 4.6, tip: 2.0, sweep: 0.45, y: -0.1, th: 0.2 }, intake: { k: "wingroot", t: 0.6, w: 0.6 }, canopy: { style: "bubble", t: 0.7, len: 2.0 }, tail: { kind: "conv", hs: 3.8, hy: 0.2, fin: 2.2, fc: 2.0, finSweep: -0.6 }, noz: { n: 1, s: 0.9 }, ex: [["pylons", 1], "probe", "hook"] });
F.f105 = mix(jetBase, { L: 17.0, fw: 1.7, fh: 1.6, prof: "jetA", wing: { span: 10.6, root: 5.8, tip: 2.2, sweep: 0.7, y: -0.2 }, intake: { k: "side", t: 0.56, len: 3.2, w: 0.9 }, canopy: { style: "bubble", t: 0.68, len: 2.4 }, tail: { kind: "conv", hs: 6.0, hy: 0.1, fin: 3.0, fc: 2.6, finSweep: -0.9 }, noz: { n: 1, s: 1.2 }, ex: [["bombs", 3]], bomber: true });
F.b1 = { k: "j", L: 30.0, fw: 2.8, fh: 2.0, prof: "needle", wingT: 0.52, wing: { span: 28.0, root: 9.0, tip: 3.2, sweep: 0.35, y: 0.0, th: 0.5, segs: 5, swing: true }, swing: { inner: 3.0, max: 1.0 }, tail: { kind: "conv", hs: 8.8, hc: 3.0, hy: 0.3, fin: 4.0, fc: 3.4, finSweep: -0.6, hz: 1.4 }, canopy: { style: "bubble", t: 0.88, len: 3.0, h: 0.7 }, intake: { k: "twin_belly", t: 0.4, len: 3.0 }, noz: { n: 4, x: 1.0, s: 1.2 }, gear: { x: 3.0, y: -1.7 }, ex: [], heavy: true, bomber: true };
F.tu160 = mix(F.b1, { L: 34.0, wing: { span: 30.0, root: 12.0, tip: 3.0, y: 0.0 }, tail: { kind: "conv", hs: 9.6, fin: 5.0, fc: 4.0, finSweep: -0.8 }, intake: { k: "side", t: 0.4, len: 3.6, w: 1.2 }, noz: { n: 4, x: 1.4, s: 1.3 } });
F.vulcan = { k: "j", L: 16.0, fw: 2.4, fh: 1.4, prof: "slab", wingT: 0.5, wing: { crank: 0.4, span: 30.0, root: 18.0, tip: 3.0, sweep: 0.6, sweepIn: 1.05, sweepOut: 0.5, y: 0.0, th: 0.46, segs: 6 }, tail: { kind: "conv", hs: 0, hc: 0, fin: 4.0, fc: 5.0, finSweep: -0.7, hz: 2.0 }, canopy: { style: "bubble", t: 0.88, len: 2.2 }, intake: { k: "wingroot", t: 0.5, w: 1.0 }, noz: { n: 2, x: 1.0, s: 1.2 }, gear: { x: 2.8, y: -1.8 }, ex: [], heavy: true, bomber: true };
F.h6 = mix(F.b1, { L: 32.0, wing: { span: 34.0, root: 8.0, tip: 3.2, sweep: 0.5, swing: false }, swing: undefined, tail: { kind: "conv", hs: 8.6, fin: 5.0, fc: 4.0 }, intake: { k: "wingroot", t: 0.5, w: 1.2 }, noz: { n: 2, x: 1.6, s: 1.4 } });
F.buccaneer = mix(jetBase, { L: 16.0, fw: 1.8, fh: 1.7, prof: "jetPod", wing: { span: 13.4, root: 5.0, tip: 2.6, sweep: 0.5, y: 0.2, th: 0.3 }, intake: { k: "side", t: 0.54, len: 2.6, w: 0.9 }, canopy: { style: "bubble", t: 0.7, len: 3.0, tandem: true }, tail: { kind: "T", hs: 4.6, hy: 0.0, fin: 2.4, fc: 2.4, finSweep: -0.7 }, noz: { n: 2, x: 0.5, s: 0.9 }, ex: [["pylons", 2], "probe"], bomber: true });
F.jaguar = mix(jetBase, { L: 13.6, fw: 1.4, fh: 1.4, prof: "jetA", wing: { span: 9.0, root: 4.6, tip: 1.8, sweep: 0.7, y: 0.5, th: 0.2 }, intake: { k: "side", t: 0.58, len: 2.6, w: 0.7 }, canopy: { style: "bubble", t: 0.72, len: 2.6, tandem: true }, tail: { kind: "conv", hs: 4.8, hy: 0.0, fin: 2.5, fc: 2.2, finSweep: -0.7 }, noz: { n: 2, x: 0.5, s: 0.85 }, ex: [["pylons", 2], "probe"], bomber: true });
F.harrier = mix(jetBase, { L: 12.4, fw: 1.4, fh: 1.4, prof: "jetB", wing: { span: 9.0, root: 3.6, tip: 1.6, sweep: 0.3, y: 0.55, th: 0.2, dih: -0.14 }, intake: { k: "side", t: 0.64, len: 2.2, w: 0.8 }, canopy: { style: "bubble", t: 0.7, len: 2.4 }, tail: { kind: "conv", hs: 4.8, hy: 0.2, fin: 2.2, fc: 1.8, finSweep: -0.6 }, noz: { n: 2, x: 0.95, s: 0.6, y: -0.35 }, ex: [["pylons", 2], "pitot"], gear: { x: 1.2, y: -1.0 } });
F.seaharrier = mix(F.harrier, { L: 12.8, canopy: { style: "bubble", t: 0.7, len: 2.4 }, ex: [["pylons", 1], "pitot", "probe"] });
F.gripen = mix(jetBase, { L: 12.4, fw: 1.3, fh: 1.3, prof: "jetA", wing: { crank: 0.0, span: 8.2, root: 5.0, tip: 1.6, sweep: 0.9, y: 0.0, th: 0.18, segs: 3 }, canards: { t: 0.68, span: 1.8, chord: 1.3, y: 0.3, dih: 0.1 }, intake: { k: "side", t: 0.6, len: 2.2, w: 0.7 }, canopy: { style: "jet_bubble", t: 0.72, len: 2.6, h: 0.6 }, tail: { kind: "conv", hs: 0, fin: 2.8, fc: 2.8, finSweep: -0.7 }, noz: { n: 1, s: 1.1 }, ex: [["tip_rails"], ["pylons", 2], "probe"] });
F.typhoon_ef = mix(F.gripen, { L: 15.4, fw: 1.6, fh: 1.4, wing: { span: 10.8, root: 7.0, tip: 1.6, sweep: 0.9, y: 0.0, th: 0.18, segs: 3 }, canards: { t: 0.64, span: 2.2, chord: 1.2, y: 0.4, dih: 0.1 }, intake: { k: "twin_belly", t: 0.5, len: 2.6 }, canopy: { style: "jet_bubble", t: 0.72, len: 2.8 }, tail: { kind: "conv", hs: 0, fin: 3.2, fc: 3.2 }, noz: { n: 2, x: 0.6, s: 0.9 }, ex: [["pylons", 2], "probe"] });
F.dragon = mix(F.gripen, { L: 14.6, wing: { span: 9.6, root: 5.6 }, intake: { k: "side", t: 0.62, len: 2.6, w: 0.8 }, canopy: { style: "jet_bubble", t: 0.72, len: 2.6 }, tail: { kind: "conv", hs: 0, fin: 3.0, fc: 3.0, finSweep: -0.7 }, noz: { n: 1, s: 1.2 }, ex: [["tip_rails"], ["pylons", 2]], intake: { k: "chin", t: 0.6, len: 2.4, wMul: 0.8 } });
F.jf17 = mix(F.f16, { L: 13.6, intake: { k: "side", t: 0.62, len: 2.4, w: 0.7 }, lerx: { w: 0.8, len: 3.0 }, tail: { kind: "conv", hs: 5.2, hy: -0.1, fin: 2.8 } });
F.j7 = mix(F.mig21, { ex: [["pylons", 1]] });
F.j6 = mix(F.mig17, {});
F.q5 = mix(F.mig15, { wing: { sweep: 0.6, root: 3.6 }, L: 14.0, intake: { k: "side", t: 0.6, len: 2.0, w: 0.7 }, noz: { n: 2, x: 0.4, s: 0.8 }, tail: { kind: "conv", hs: 4.6, hy: 0.2, fin: 2.4, finSweep: -0.7 }, ex: [["pylons", 1]], bomber: true });
F.q5l = mix(F.q5, { L: 15.0, ex: [["pylons", 2], "probe"], wing: { span: 10.2, root: 4.6 } });
F.jh7 = mix(F.tornado, { L: 16.0, wing: { span: 12.6, swing: false, sweep: 0.55, root: 5.0, tip: 2.0 }, swing: undefined, canopy: { style: "bubble", t: 0.7, len: 3.2, tandem: true }, tail: { kind: "conv", hs: 5.4, fin: 3.0, fc: 2.8 }, ex: [["pylons", 2], "probe"] });
F.j8 = mix(F.mig21, { L: 20.0, fw: 1.9, fh: 1.5, wing: { span: 9.6, root: 5.6, tip: 1.6 }, intake: { k: "side", t: 0.56, len: 3.0, w: 0.8 }, noz: { n: 2, x: 0.6, s: 1.0 }, tail: { kind: "conv", hs: 4.8, fin: 3.0, fc: 2.6 }, ex: [["pylons", 1]] });
F.j11 = F.su27;
F.j16 = F.su30;
F.f15j = F.eagle;
F.f2 = mix(F.f16, { L: 13.4, wing: { span: 11.2, root: 5.4, tip: 1.6, sweep: 0.55, y: 0.1 }, ex: [["tip_rails"], ["pylons", 2], "probe"], intake: { k: "chin", t: 0.62, len: 2.6, wMul: 0.8 } });
F.gcap = mix(F.f22, { L: 17.0, wing: { span: 14.0, root: 8.0, tip: 1.8, sweep: 0.9 }, tail: { kind: "vee", hs: 0, fin: 2.4, fc: 2.8, vs: 0.75, hy: 0.3 }, noz: { n: 2, x: 0.8, s: 1.0 }, canopy: { style: "stealth_bubble", t: 0.7, len: 3.4 } });
F.x2 = mix(F.f22, { L: 14.2, wing: { span: 9.4, root: 5.8, tip: 1.6, sweep: 0.8 }, noz: { n: 2, x: 0.6, s: 0.9 } });
F.tempest6 = mix(F.gcap, { L: 18.0, tail: { kind: "twin", hs: 0, fin: 2.8, fc: 3.0, fx: 0.8, finSweep: -0.6 }, ex: [] });
F.tornado_adv = F.tornado;


// ---------------------------------------------------------------- real-world proportions (wingspan / fuselage length)
// Wings are re-sized so span = ratio * L for each family (ratios from the real aircraft, spread wings for swing-wing types).
const SPAN_RATIO = {
  p80: 1.1, f84: 0.97, f84_late: 0.97, he162: 0.8, me262: 1.15, yak15: 0.95, mig9: 0.9, meteor: 0.96, vampire: 1.22, canberra: 1.0, ar234: 1.1, il28: 1.2,
  kikka: 1.1, sabre: 0.99, mig15: 0.92, mig17: 0.87, cougar: 0.85, hunter: 0.74, swift: 0.8, g91: 0.83, alpha: 0.77, su7: 0.53, t2: 0.61,
  f4: 0.62, f4e: 0.62, f4_fgr: 0.62, f104: 0.42, mig21: 0.46, mig23: 0.8, mig25: 0.72, mig31: 0.62, f14: 0.95, tornado: 0.8, lightning: 0.63,
  f16: 0.66, f16xl: 0.63, hornet: 0.72, eagle: 0.67, eagle_c: 0.67, strike: 0.67, f22: 0.72, f35: 0.68, f35b: 0.68, yf23: 0.65, j20: 0.64, j35: 0.66,
  su57: 0.7, su47: 0.74, mig29: 0.66, su27: 0.68, su30: 0.68, su35: 0.68, su34: 0.63, su24: 0.77, su25: 0.93, su22: 0.6, a10: 1.07, a4: 0.68, f105: 0.54,
  harrier: 0.58, seaharrier: 0.58, gripen: 0.62, typhoon_ef: 0.69, dragon: 0.6, jf17: 0.67, buccaneer: 0.69, jaguar: 0.54, f2: 0.7,
  b1: 0.93, tu160: 1.0, h6: 0.95, vulcan: 1.08, j8: 0.45, q5: 0.63, q5l: 0.63, jh7: 0.58, x2: 0.64, gcap: 0.66, tempest6: 0.66, jh7x: 0.58
};
// lengths fixed for proportion: [family, L]
const LEN_FIX = { b17: 22, b24: 21, lanc: 21, halifax: 21, he177: 20, g8n: 25, pe8: 18, heavy: 22, he111: 16, ju88: 14.4, b25: 15.5, a20: 13.6, welling: 17.5, vulcan: 28, canberra: 17, il28: 16, twinb: 14 };
for (const [fam, L] of Object.entries(LEN_FIX)) if (F[fam]) F[fam] = { ...F[fam], L };
const seen = new Set();
for (const [fam, r] of Object.entries(SPAN_RATIO)) {
  const f = F[fam]; if (!f || seen.has(f)) continue; seen.add(f);
  F[fam] = { ...f, wing: { ...f.wing, span: +(r * f.L).toFixed(2) } };
}

// ---------------------------------------------------------------- real planforms (root chord at centreline, tip chord, LE sweep rad, te = wing root trailing-edge offset from tail end)
const fixW = (names, ov) => { for (const n of names.split(/\s+/).filter(Boolean)) if (F[n]) F[n] = mix(F[n], ov); };
const W_ = (root, tip, sweep, te, x = {}) => ({ wing: { root, tip, sweep, ...(te !== undefined ? { te } : {}), ...x } });
const ST = { tail: { sw: 0.7, hc: 2.4, taper: 0.45 } };
// stealth / 5th gen (fat wings, TE forward-swept, TE at the rudder line)
fixW("f22", { ...W_(8.2, 1.4, 0.73, 1.3), tail: { sw: 0.7, hs: 5.6, hc: 2.6, taper: 0.45, hz: 0.9 } });
fixW("yf23", W_(7.4, 1.3, 0.7, 1.0));
fixW("j20", W_(7.5, 1.5, 0.78, 1.2));
fixW("j35", W_(6.6, 1.4, 0.62, 1.2));
fixW("f35 f35b", { ...W_(5.8, 1.4, 0.58, 1.2), tail: { sw: 0.6, hs: 5.0, hc: 2.0, taper: 0.5 } });
fixW("su57", { ...W_(7.0, 1.3, 0.8, 1.6), tail: { sw: 0.6, hc: 2.2 } });
fixW("su47", W_(7.2, 3.0, -0.35, 1.2));
fixW("x2", W_(6.0, 1.3, 0.7, 1.2));
fixW("gcap tempest6", W_(8.2, 1.4, 0.82, 1.0));
// 4th/4.5 gen
fixW("eagle eagle_c strike", { ...W_(4.9, 1.7, 0.76, 1.9), tail: { sw: 0.7, hs: 5.6, hc: 1.9, taper: 0.5 } });
fixW("f16 f2 jf17", { ...W_(4.1, 1.0, 0.70, 0.8), tail: { sw: 0.7, hc: 1.9, taper: 0.45 } });
fixW("f16xl", W_(7.0, 1.4, 0.62, 0.7, { crank: 0.4, sweepIn: 1.15, sweepOut: 0.62 }));
fixW("hornet", { ...W_(4.6, 1.4, 0.36, 1.5), tail: { sw: 0.5 } });
fixW("f4 f4e f4_fgr", { ...W_(5.3, 1.6, 0.78, 2.0, { dihOut: 0.2, dihK: 0.45 }), tail: { sw: 0.5, hc: 2.2 } });
fixW("f104", W_(3.4, 1.35, 0.45, 1.6));
fixW("mig21 j7", W_(4.6, 0.9, 0.99, 0.9));
fixW("j8", W_(5.8, 1.0, 0.99, 1.0));
fixW("mig25 mig31", W_(5.4, 2.0, 0.73, 2.0));
fixW("mig29", W_(5.0, 1.5, 0.73, 1.5));
fixW("su27 su30 su35 su34", W_(6.0, 1.4, 0.73, 1.2));
fixW("typhoon_ef", W_(8.0, 1.0, 0.93, 0.4));
fixW("gripen", W_(5.5, 0.9, 0.9, 0.4));
fixW("dragon", W_(5.3, 1.2, 0.85, 0.6));
fixW("lightning", W_(5.6, 1.2, 1.0, 0.8));
fixW("su7", W_(6.0, 1.3, 1.08, 1.0));
fixW("t2", W_(3.8, 1.6, 0.73));
fixW("alpha", W_(3.6, 1.7, 0.55));
fixW("sabre cl13", W_(3.6, 1.5, 0.61));
fixW("mig15", W_(3.3, 1.3, 0.61));
fixW("mig17 j6", W_(3.6, 1.4, 0.75));
fixW("cougar", W_(3.8, 1.7, 0.6));
fixW("hunter swift", W_(4.0, 1.4, 0.64));
fixW("a4", W_(4.2, 1.5, 0.58));
fixW("f105", W_(4.8, 1.1, 0.78));
fixW("harrier seaharrier", W_(3.6, 1.4, 0.5));
fixW("buccaneer", W_(5.0, 2.1, 0.62));
fixW("q5 q5l", W_(4.2, 1.4, 0.8));
fixW("jh7", W_(5.0, 2.0, 0.75, undefined, { swing: false }));
fixW("vulcan", W_(19.5, 1.6, 0.5, 0.3, { crank: 0.4, sweepIn: 1.0, sweepOut: 0.5 }));
fixW("h6", W_(8.0, 3.2, 0.5));
// swing-wing: fixed glove + pivoting panel
fixW("f14", { wing: { tip: 1.4, te: 5.6, th: 0.22 }, swing: { inner: 2.3, root: 7.6, pivotChord: 3.8, max: 1.15, base: 0.35 } });
fixW("tornado", { wing: { tip: 1.4, te: 4.0 }, swing: { inner: 1.8, root: 6.2, pivotChord: 3.2, max: 1.1, base: 0.44 } });
fixW("mig23", { wing: { tip: 1.6, te: 3.4 }, swing: { inner: 1.8, root: 6.4, pivotChord: 3.4, max: 1.1, base: 0.28 } });
fixW("su24", { wing: { tip: 1.8, te: 3.2 }, swing: { inner: 1.7, root: 6.4, pivotChord: 3.3, max: 1.1, base: 0.35 } });
fixW("su22", { wing: { tip: 1.6, te: 3.4 }, swing: { inner: 1.7, root: 6.0, pivotChord: 3.4, max: 1.0, base: 0.3 } });
fixW("b1", { wing: { tip: 2.6, te: 10 }, swing: { inner: 3.0, root: 12, pivotChord: 6.0, max: 1.0, base: 0.26 } });
fixW("tu160", { wing: { tip: 3.0, te: 11 }, swing: { inner: 3.4, root: 14, pivotChord: 6.5, max: 1.0, base: 0.26 } });

// ---------------------------------------------------------------- wing longitudinal position (real aircraft)
// jets with `te`: wing-root trailing edge as a fraction of length measured from the NOSE
const TEF = { f22: .846, f35: .85, f35b: .85, yf23: .80, j20: .80, j35: .78, su57: .78, su47: .78, x2: .78, gcap: .80, tempest6: .80,
  eagle: .76, eagle_c: .76, strike: .76, f16: .72, f2: .72, jf17: .72, f16xl: .76, hornet: .70, f4: .70, f4e: .70, f4_fgr: .70, f104: .72,
  mig21: .74, j7: .74, j8: .78, mig25: .75, mig31: .76, mig29: .70, su27: .72, su30: .72, su35: .72, su34: .72, typhoon_ef: .80, gripen: .80,
  dragon: .78, lightning: .75, su7: .72, f14: .80, tornado: .66, mig23: .66, su24: .66, su22: .66, b1: .66, tu160: .66 };
for (const [n, fr] of Object.entries(TEF)) if (F[n]) F[n] = mix(F[n], { wing: { te: +((1 - fr) * F[n].L).toFixed(2) } });
for (const n of ["typhoon_ef", "gripen", "j20", "su47", "su30", "su34"]) if (F[n] && F[n].canards) F[n] = mix(F[n], { canards: { t: 0.76 } });
// propeller aircraft: move the wing forward (real wing centre ~45% of length from the nose; bombers ~44%)
{
  const done = new Set();
  const skip = new Set(["shinden", "do335", "ho_aircraft"]);
  for (const [n, f] of Object.entries(F)) {
    if (!f || f.k !== "p" || f.bi || skip.has(n) || done.has(f)) continue;
    done.add(f);
    let wt = (f.wingT ?? 0.52) + (f.L >= 16 ? 0.10 : 0.05);
    if (n === "p51" || n === "p51_early" || n === "fw190" || n === "fw190d") wt = 0.54;
    if (n === "corsair" || n === "boomerang") wt = 0.56;
    F[n] = { ...f, wingT: Math.min(0.64, wt) };
  }
}

// ---------------------------------------------------------------- fuselage thickness (min body width/height as a fraction of length, from the real aircraft)
const BODY = { // [fh/L, fw/L]
  f22: [0.105, 0.17], f35: [0.13, 0.15], f35b: [0.13, 0.15], yf23: [0.095, 0.17], j20: [0.105, 0.15], j35: [0.12, 0.14],
  su57: [0.11, 0.16], su47: [0.105, 0.15], su27: [0.115, 0.15], su30: [0.115, 0.15], su35: [0.115, 0.15], su34: [0.12, 0.17], mig29: [0.115, 0.16],
  eagle: [0.115, 0.14], eagle_c: [0.115, 0.14], strike: [0.115, 0.14], hornet: [0.11, 0.13], typhoon_ef: [0.10, 0.11], gripen: [0.105, 0.11],
  dragon: [0.11, 0.11], jf17: [0.12, 0.105], f16: [0.12, 0.105], f2: [0.12, 0.105], f16xl: [0.12, 0.105], f4: [0.115, 0.105], f4e: [0.115, 0.105],
  f4_fgr: [0.115, 0.105], mig23: [0.11, 0.11], mig25: [0.10, 0.12], mig31: [0.10, 0.12], su24: [0.105, 0.12], su22: [0.11, 0.10], tornado: [0.105, 0.11],
  mig21: [0.105, 0.095], j7: [0.105, 0.095], j8: [0.10, 0.1], f104: [0.09, 0.085], lightning: [0.12, 0.12], su7: [0.10, 0.10], buccaneer: [0.11, 0.10],
  a4: [0.115, 0.11], f105: [0.105, 0.10], jaguar: [0.105, 0.1], harrier: [0.115, 0.11], seaharrier: [0.115, 0.11], mig15: [0.12, 0.12], mig17: [0.12, 0.12],
  sabre: [0.12, 0.12], hunter: [0.115, 0.11], b1: [0.085, 0.10], tu160: [0.09, 0.10], vulcan: [0.07, 0.085], h6: [0.085, 0.1], q5: [0.11, 0.1], q5l: [0.11, 0.1], jh7: [0.105, 0.11],
  b17: [0.135, 0.115], b24: [0.13, 0.115], lanc: [0.135, 0.115], halifax: [0.135, 0.115], he177: [0.13, 0.11], g8n: [0.12, 0.10], pe8: [0.13, 0.115]
};
for (const [n, [rh, rw]] of Object.entries(BODY)) {
  const f = F[n]; if (!f) continue;
  F[n] = { ...f, fh: Math.max(f.fh, +(rh * f.L).toFixed(2)), fw: Math.max(f.fw, +(rw * f.L).toFixed(2)) };
}
// twin-fin placement follows the (wider) body
// F-14: flat "pancake" body, needle nose, widest at the tail (engine nacelles), wing glove blended in, tall fins on the nacelles
fixW("f14", { fw: 4.0, fh: 1.95, prof: [[0, 0.82, 0.55, 0], [0.12, 1, 0.6, 0], [0.34, 1, 0.64, 0], [0.52, 0.8, 0.76, 0.04], [0.66, 0.42, 0.84, 0.06], [0.78, 0.35, 0.72, 0.04], [0.9, 0.32, 0.66, 0.02], [0.955, 0.30, 0.62, 0]],
  tail: { hs: 8.2, hc: 2.6, sw: 0.75, taper: 0.4, hz: 1.6, fx: 0.30, fin: 3.5, fc: 2.6, hy: 0.0, fsw: 0.55, cap: 0.23 }, noz: { x: 1.15, y: 0.0, w: 1.0, h: 1.0, s: 1.15 }, swing: { inner: 2.5 }, intake: { k: "side", t: 0.5, len: 2.6, w: 0.8, h: 0.95 },
  canopy: { style: "bubble", t: 0.74, len: 3.0, h: 0.6, tandem: true, w: 1.0 }, wing: { y: 0.05 } });
fixW("f22", { tail: { fx: 0.62 } });

// ---------------------------------------------------------------- wing area vs real aircraft
// REAL: [real length m, real wing area m2]. Chords are scaled so that wing area / length^2 matches the real aircraft
// (sweep is scaled with the chords so trailing-edge diagonals stay the same). BOOST: extra visual size for wings that
// are partly hidden by wide bodies (stealth fighters).
const REAL = { f22: [18.9, 78], f35: [15.7, 42.7], f35b: [15.6, 42.7], f16: [15, 27.9], f16xl: [16.5, 61.1], f2: [15.5, 34.8], jf17: [14.9, 24.4], hornet: [17.1, 37.2],
  eagle: [19.43, 56.5], eagle_c: [19.43, 56.5], strike: [19.43, 56.5], f4: [19.2, 49.2], f4e: [19.2, 49.2], f4_fgr: [19.2, 49.2], f104: [16.7, 18.2], mig21: [15.8, 23], mig25: [19.75, 61.4], mig31: [22.7, 61.6],
  mig29: [17.3, 38], su27: [21.9, 62], su30: [21.9, 62], su35: [21.9, 62], su34: [23.3, 62], su57: [20.1, 78.8], su47: [22.6, 56], typhoon_ef: [15.96, 51.2], gripen: [14.1, 30], dragon: [16.4, 33.1],
  j20: [20.3, 78], j35: [16.9, 45], sabre: [11.4, 26.8], mig15: [11.05, 20.6], mig17: [11.26, 22.6], hunter: [14, 32.4], lightning: [16.8, 35.3], su7: [17.4, 34], a4: [12.3, 24.15],
  f105: [19.6, 35.8], harrier: [14.1, 18.7], seaharrier: [14.5, 18.7], buccaneer: [19.3, 47.8], jaguar: [16.8, 24.2], su25: [15.5, 33.7], a10: [16.3, 47], canberra: [19.9, 89], il28: [17.65, 60.8],
  vulcan: [30.5, 368], me262: [10.6, 21.7], meteor: [13.6, 34.7], vampire: [9.4, 24.3], p80: [10.5, 22.1], f84: [11.4, 24.1], ar234: [12.6, 26.4], he162: [9.05, 14.5],
  p51: [9.83, 21.8], spit: [9.12, 22.5], zero: [9.06, 22.4], bf109: [8.95, 16.4], fw190: [8.84, 18.3], p47: [11.0, 27.9], corsair: [10.2, 29.2], hurri: [9.55, 24.2], il2: [11.6, 38.5], b24: [20.5, 97.4] };
const BOOST = { f22: 1.14, f35: 1.08, f35b: 1.08, yf23: 1.06, j20: 1.06, su57: 1.04, f16xl: 1.0 };
const wingArea = (W) => {
  const half = W.span / 2, k = W.crank || 0;
  const kc = W.kc ?? (k ? Math.max(W.tip * 1.2, Math.min(W.root, W.root - k * half * Math.tan(W.sweepIn ?? W.sweep ?? 0))) : W.root * 0.62);
  let a = 0; const N = 120;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N; let c;
    if (W.ell) c = Math.max(W.tip, W.root * Math.sqrt(Math.max(0, 1 - Math.pow(t * 0.97, 2.2))));
    else if (k) c = t < k ? W.root + (kc - W.root) * t / k : kc + (W.tip - kc) * (t - k) / (1 - k);
    else c = W.root + (W.tip - W.root) * t;
    a += c * half / N;
  }
  return 2 * a;
};
for (const [n, [Lr, Ar]] of Object.entries(REAL)) {
  const f = F[n]; if (!f || !f.wing || f.swing) continue;
  const W = f.wing, mine = wingArea(W), want = (Ar / (Lr * Lr)) * f.L * f.L * (BOOST[n] || 1);
  const sc = Math.max(0.74, Math.min(1.22, want / mine));
  if (Math.abs(sc - 1) < 0.03) continue;
  const nw = { ...W, root: +(W.root * sc).toFixed(2), tip: +(W.tip * sc).toFixed(2) };
  if (W.kc !== undefined) nw.kc = +(W.kc * sc).toFixed(2);
  for (const key of ["sweep", "sweepIn", "sweepOut"]) if (W[key] !== undefined) nw[key] = +Math.atan(Math.tan(W[key]) * sc).toFixed(3);
  F[n] = { ...f, wing: nw };
}
if (F.f22) F.f22 = mix(F.f22, { wing: { th: 0.26 } });

// ---------------------------------------------------------------- MAPPING
// id -> family (string) or [family, override]
const M = {};
const put = (fam, ids, ov) => { for (const id of ids.split(/\s+/).filter(Boolean)) M[id] = ov ? [fam, ov] : fam; };

// USA
put("p26", "usa_p26_peashooter");
put("bi_gull", "usa_f3f2 usa_prem_f3f_galer");
put("p40", "p40e_warhawk chn_p40e_roc");
put("p40w", "usa_prem_p40c_tiger");
put("f4f", "usa_f4f_wildcat");
put("corsair", "usa_f4u1d_corsair");
put("p51", "p51d_mustang chn_p51k chn_prem_p51d20");
put("p36", "usa_p36a_hawk chn_hawk_iii chn_cw21 chn_p43_lancer", { _noop: 1 });
put("buffalo", "usa_f2a_buffalo");
put("p39", "usa_p39n_airacobra ussr_prem_p39k");
put("p38", "usa_p38g_lightning chn_p38l_roc");
put("p63", "usa_p63a_kingcobra");
put("p47", "p47_thunderbolt chn_p47d_roc");
put("sbd", "usa_sbd3_dauntless");
put("devastator", "usa_tbd1_devastator");
put("a20", "usa_a20g_havoc");
put("b25", "usa_b25j_mitchell chn_b25j_roc ussr_prem_be6_b25");
put("b17", "usa_b17e_fortress");
put("b24", "usa_b24d_liberator");
put("xp50", "xp50");
put("corsair", "usa_prem_btd1", { wing: { span: 11.4 }, ex: [["cowl_ring"], "bomb_rack"] });
put("p80", "usa_p80a_star");
put("f84", "usa_f84b_thunder chn_f84g_roc chn_prem_f84g_ace");
put("p80", "usa_prem_f89b", { ex: [["tip_tanks"], ["pylons", 1]] });
put("sabre", "usa_f86f_sabre usa_prem_f86f35 jpn_f86f40 jpn_prem_f86f40_jas ger_cl13a_sabre");
put("cougar", "usa_f9f8_cougar ger_prem_seahawk");
put("f4", "usa_f4e_phantom ger_f4f_phantom ger_f4f_ice jpn_f4ej_kai jpn_f4ej_super jpn_prem_f4ej_adtw ger_prem_f4f_kw");
put("f4_fgr", "uk_phantom_fgr2 uk_prem_phantom_fg1");
put("f104", "usa_f104a_star jpn_f104j");
put("mig21", "usa_prem_f5c", { wing: { span: 7.4, root: 4.2, sweep: 0.5, tip: 1.8 }, L: 12.4, intake: { k: "side", t: 0.58, len: 2.2, w: 0.6 }, noz: { n: 2, x: 0.4, s: 0.8 }, tail: { kind: "conv", hs: 4.2, hy: 0.0, fin: 2.4, fc: 2.0, finSweep: -0.7 } });
put("f14", "usa_f14a_tomcat usa_prem_f14b_iran");
put("hornet", "usa_fa18c_hornet uk_prem_bison_cf188");
put("f16", "usa_f16c_viper jpn_f16aj");
put("f16xl", "usa_prem_f16xl");
put("eagle_c", "usa_f15c_eagle jpn_f15j_eagle jpn_f15j_kai jpn_prem_f15j_aggr");
put("strike", "usa_f15e_strike");
put("f22", "usa_f22_raptor");
put("yf23", "usa_yf23_widow");
put("f35", "usa_prem_f35a jpn_f35a_jasdf");
put("f35b", "uk_f35b_raf jpn_prem_f35b_izumo");
put("a4", "usa_a4b_skyhawk");
put("a10", "usa_a10a_warthog");
put("f105", "usa_f105d_thud");
put("canberra", "usa_b57a_canberra uk_canberra_b2");
put("b1", "usa_b1b_lancer");
// Germany
put("tri", "fokker_dr1");
put("bi_a", "ger_he51_b1");
put("bf109", "bf109_e ger_bf109_f4 ger_bf109_b1 ger_prem_flegel_109");
put("bf109_g", "bf109_g6");
put("fw190", "fw190_a5");
put("fw190d", "ger_prem_fw190_d13");
put("ta152", "ger_ta152_h1");
put("he112", "ger_he112_a0");
put("bf110", "ger_bf110_c7");
put("me410", "ger_me410_a1");
put("ta154", "ger_prem_ta154");
put("do335", "ger_do335_a0");
put("bi_heavy", "ger_hs123_a1");
put("stuka", "ger_ju87_b2");
put("stuka_d", "ger_ju87_d5");
put("he111", "ger_he111_h6");
put("ju88", "ger_ju88_a4");
put("he177", "ger_he177_a5");
put("bv238", "ger_prem_bv238_mini");
put("he162", "ger_he162_a2");
put("me262", "ger_me262_a1a");
put("ar234", "ger_ar234_b2");
put("ho229", "ger_prem_ho229");
put("mig15", "ger_mig15bis_gdr ussr_mig15bis");
put("mig21", "ger_mig21mf ussr_mig21smt ger_prem_mig21_lazur chn_j7e chn_prem_j7d");
put("mig29", "ger_mig29a_nva ger_mig29g ussr_mig29_913");
put("typhoon_ef", "ger_ef2000 ger_ef2000_tranche4 ger_prem_ef_tiger uk_typhoon_fgr4");
put("tornado", "ger_tornado_adv uk_tornado_f3 uk_tornado_f3_late ger_tornado_ids uk_tornado_gr4 ger_tornado_ecr ger_prem_tornado_mfg");
put("su22", "ger_su22_um3k");
put("g91", "ger_g91_r3");
put("alpha", "ger_alpha_jet");
// USSR
put("bi_a", "ussr_i15_m22 ussr_prem_zhukovsky chn_i15bis");
put("bi_fury", "chn_gladiator_i");
put("i16", "ussr_i16_type5 chn_i16_type10");
put("yak1", "yak1");
put("la5", "ussr_la5 ussr_la7 chn_la9_plaaf");
put("yak9", "ussr_yak9t");
put("yak", "yak3 ussr_prem_yak3_vk107");
put("bi_gull", "ussr_i153_chaika");
put("mig3", "ussr_mig3_15");
put("lagg", "ussr_lagg3_35");
put("pe3", "ussr_pe3_bis");
put("i185", "ussr_i185_m71");
put("bb1", "ussr_bb1");
put("sb2", "ussr_sb2m_100 chn_sb2m_103");
put("pe2", "ussr_pe2_1");
put("il4", "ussr_il4");
put("il2", "il2_sturmovik");
put("pe8", "ussr_pe8");
put("yak15", "ussr_yak15 ussr_prem_su11");
put("mig9", "ussr_mig9 chn_mig9_plaaf");
put("mig17", "ussr_mig17 ussr_prem_mig17as chn_j5_shenyang chn_prem_shenyang_f5");
put("mig23", "ussr_mig23mld ussr_prem_mig23ml");
put("mig25", "ussr_mig25pd");
put("mig31", "ussr_mig31bm");
put("su27", "ussr_su27sm chn_j11a");
put("su35", "ussr_su35s");
put("su30", "ussr_prem_su30sm chn_j16_red_eagle chn_prem_j11b_ace");
put("su57", "ussr_su57_felon");
put("su47", "ussr_prem_su47");
put("su7", "ussr_su7b");
put("su25", "ussr_su25_frog ussr_prem_su39");
put("su24", "ussr_su24m");
put("su34", "ussr_su34_fullback");
put("il28", "ussr_il28 chn_h5_harbin");
put("tu160", "ussr_tu160_swan");
// Britain
put("bi_a", "sopwith_camel");
put("bi_fury", "uk_fury_mk1 uk_gladiator_mk2 uk_prem_tuck_glad");
put("bi_gull", "uk_nimrod_mk2");
put("bi_torp", "uk_swordfish_mk1");
put("hurri", "hurricane_mk2");
put("spit", "spitfire_mk1 uk_spitfire_mk5c spitfire_mk9");
put("spit_late", "uk_prem_spit_14c");
put("typhoon", "uk_typhoon_mk1b");
put("tempest", "uk_tempest_mk5");
put("boomerang", "uk_prem_boomerang");
put("beau", "uk_beaufighter_6c");
put("mosq", "uk_mosquito_fb6 chn_mosquito_fb");
put("wyvern", "uk_prem_wyvern_mb5");
put("blenheim", "uk_blenheim_mk4");
put("beaufort", "uk_beaufort_mk8");
put("welling", "uk_wellington_mk1");
put("halifax", "uk_halifax_b3");
put("lanc", "uk_lancaster_b1");
put("meteor", "uk_meteor_f3 uk_prem_meteor_reap");
put("vampire", "uk_vampire_fb5");
put("hunter", "uk_hunter_f6");
put("swift", "uk_swift_f7");
put("lightning", "uk_lightning_f6");
put("seaharrier", "uk_sea_harrier_fa2");
put("harrier", "uk_harrier_gr7 uk_prem_harrier_gr1");
put("gripen", "uk_gripen_c uk_prem_gripen_uk");
put("buccaneer", "uk_buccaneer_s2");
put("jaguar", "uk_jaguar_gr1 jpn_f1_strike");
put("vulcan", "uk_vulcan_b2");
put("tempest6", "uk_prem_tempest_6");
// Japan
put("bi_a", "jpn_ki10_ii");
put("a5m", "jpn_a5m4 jpn_prem_hagiri_a5m");
put("zero", "a6m2_zero jpn_prem_a6m5_ko chn_prem_a6m2_roc");
put("ki43", "jpn_ki43_iii");
put("ki61", "ki61_hien chn_ki61_captured");
put("shiden", "jpn_n1k2_shiden");
put("shinden", "jpn_j7w1_shinden");
put("ki27", "jpn_ki27_otsu");
put("ki44", "jpn_ki44_i jpn_prem_ki44_ii");
put("ki45", "jpn_ki45_tei chn_prem_ki45_hei");
put("raiden", "jpn_j2m2_raiden");
put("ki84", "jpn_ki84_ko");
put("raiden", "jpn_prem_ki87");
put("val", "jpn_d3a1_val");
put("kate", "jpn_b5n2_kate");
put("ryusei", "jpn_b7a2_ryusei");
put("ki49", "jpn_ki49_donryu");
put("g4m", "jpn_g4m1_betty");
put("g8n", "jpn_g8n1_renzan");
put("kikka", "jpn_kikka jpn_ki200");
put("t2", "jpn_t2_early jpn_prem_t2_early");
put("il28", "jpn_r2y2_v1 jpn_r2y2_v3");
put("f2", "jpn_f2b_kai jpn_f2a_viperzero jpn_prem_f2a_adtw");
put("gcap", "jpn_gcap_tempest");
put("x2", "jpn_x2_shinshin");
// China
put("b10", "chn_martin_b10 chn_v11_vultee");
put("tu2", "chn_tu2s_44");
put("q5", "chn_q5_early");
put("q5l", "chn_q5l");
put("jh7", "chn_jh7_early chn_jh7a");
put("h6", "chn_h6k_badger");
put("j6", "chn_j6a");
put("j8", "chn_j8b_finback");
put("dragon", "chn_j10a_dragon chn_j10c");
put("jf17", "chn_prem_jf17");
put("j20", "chn_j20_dragon chn_prem_j20s_twin");
put("j35", "chn_j35a_gyrfalcon");
put("p51_early", "chn_prem_h81a2");
put("ki61", "chn_ki61_captured");
put("p36", "usa_p36a_hawk chn_hawk_iii chn_cw21 chn_p43_lancer");
put("mig17", "chn_j6a_dummy");
delete M.chn_j6a_dummy;

export const MODEL_OF = M;

export function resolveSpec(id) {
  const m = M[id];
  if (!m) return null;
  const fam = Array.isArray(m) ? m[0] : m;
  const ov = Array.isArray(m) ? m[1] : null;
  const base = F[fam];
  if (!base) return null;
  return ov ? mix(base, ov) : base;
}
export const SPECS = F;
