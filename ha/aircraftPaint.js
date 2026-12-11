// =========================================================================
// ha/aircraftPaint.js — HEAVY AIR procedural aircraft paint (client only)
// One shader-patched Phong material per (aircraft, skin): camouflage patterns, panel lines, per-panel
// tone variation, weathering/soot streaks, light undersides, and markings (nose/tail colours, stripes,
// belt, shark mouth, checkers). Everything is computed from model-space position/normal, so it works
// on merged geometry and costs zero extra textures or draw calls.
// =========================================================================
import * as THREE from "three";

// ---------------------------------------------------------------- colour helpers
function hexToRgb(h) {
  const s = String(h || "#808080").replace("#", "");
  const v = parseInt(s.length === 3 ? s.split("").map((c) => c + c).join("") : s, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function rgbToHex(r, g, b) {
  const c = (x) => Math.max(0, Math.min(255, Math.round(x)));
  return "#" + [r, g, b].map((x) => c(x).toString(16).padStart(2, "0")).join("");
}
export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}
const darker = (h, t = 0.25) => mixHex(h, "#000000", t);
const lighter = (h, t = 0.25) => mixHex(h, "#ffffff", t);

// ---------------------------------------------------------------- historical colour palette (slightly lifted for readability)
export const COL = {
  // USA
  od: "#5a6340", odDark: "#454c32", neutral: "#a4a9a3", seaBlue: "#2a4262", intBlue: "#4f6f93", lightGrey: "#bcc1c3", white: "#eceeee",
  usnGrey: "#8a939b", usnWhite: "#e5e8ea", vietTan: "#a18a5a", vietGreen: "#4e6a3a", vietDark: "#38512c", ghost1: "#8a949f", ghost2: "#6a7480", ghost3: "#aab3bb",
  // Germany
  rlm70: "#33432f", rlm71: "#45583a", rlm02: "#82866c", rlm65: "#93b6c9", rlm74: "#62696a", rlm75: "#4b5256", rlm76: "#acbcc4",
  rlm81: "#6e5c3d", rlm82: "#4c5c36", rlm79: "#b8975a", rlm83: "#3c5637", rlm04: "#e6c400",
  // USSR / Russia
  sovGreen: "#4a5c3c", sovDark: "#2d302b", sovBrown: "#5e4c36", sovBelly: "#a4c6dc", sovGrey: "#7a8590", sovBlueGrey: "#8f9eac", sovOlive: "#5f6b4a",
  // Britain
  ukGreen: "#37492f", ukEarth: "#625038", ukSky: "#a3bda7", ukOcean: "#5c6973", ukDsg: "#4b5761", ukBlack: "#26292b", ukBarley: "#8f969b", ukHemp: "#a89d7c",
  // Japan
  jpAme: "#adb09c", jpGreen: "#41523a", jpBelly: "#c8cbb8", jpBlack: "#1c1e1e", jpDkGrn: "#33432c", jpOrange: "#d9902b", jpBlue: "#4d6b8f",
  // generic
  metal: "#c9ced3", metalDark: "#9ba2a9", silver: "#d2d6da", sand: "#b39a68", sandDark: "#7a6540", snow: "#e8edf0", red: "#c52a2a", yellow: "#e8c120", black: "#202326"
};

// ---------------------------------------------------------------- pattern ids (match the shader)
const PAT = { solid: 0, splinter: 1, mottle: 2, waves: 3, blotch: 4, ghost: 5, pixel: 6, stripes: 7, metal: 8, scallop: 9 };

// ---------------------------------------------------------------- default paint schemes
const P = (pat, c, extra = {}) => ({ pat, c, belly: null, scale: 1, wear: 0.5, panel: 1, shine: 12, ...extra });

function isJetDef(def) { return Boolean(def.isJet) || String(def.shape || "").startsWith("jet_"); }

export function defaultPaintFor(def) {
  const id = def.id, n = def.nation, jet = isJetDef(def), shape = def.shape || "";
  const has = (...k) => k.some((s) => id.includes(s));
  const base = def.colorBase || "#5a6572", acc = def.colorAccent || "#eab308";

  // ------------- premium (★) aircraft: bright polished scheme with an accent livery
  if (def.premium) {
    const body = jet ? mixHex(base, "#cfd5da", 0.25) : mixHex(base, "#d4d9de", 0.45);
    return P(jet ? PAT.ghost : PAT.metal, [body, darker(body, 0.12), lighter(body, 0.1), darker(body, 0.22)], {
      belly: lighter(body, 0.2), shine: 34, wear: 0.25, panel: 1.2,
      nose: { col: acc, frac: 0.86 }, tail: { col: acc, frac: 0.16 }, belt: { y0: -0.02, y1: 0.16, col: acc }
    });
  }

  // ------------- explicit iconic schemes first
  if (has("p51", "chn_p51")) return P(PAT.metal, [COL.silver, COL.metalDark, COL.metal, COL.od], { shine: 38, wear: 0.4, belly: COL.silver, panel: 1.3, nose: { col: COL.od, frac: 0.8 } });
  if (has("fokker_dr1")) return P(PAT.solid, [COL.red, "#8c1f1f", "#a52424", "#6f1717"], { belly: "#a52424", wear: 0.5, panel: 1.1 });
  if (has("tu160")) return P(PAT.solid, [COL.snow, "#d5dde2", "#c4ced4", "#b0bcc4"], { belly: "#d7dfe4", wear: 0.35, panel: 1.1, shine: 24 });
  if (has("vulcan")) return P(PAT.solid, [COL.snow, "#d9dfe3", "#c8d0d6", "#b3bdc5"], { belly: "#d9dfe3", wear: 0.5, panel: 1.1, nose: { col: "#8a9096", frac: 0.97 } });
  if (has("ho229")) return P(PAT.mottle, ["#72777b", "#5b6064", "#868b8e", "#4a4f52"], { belly: "#8c9195", scale: 1.0 });
  if (has("f22", "yf23", "j20", "j35", "su57", "f35", "x2_", "gcap", "tempest", "su47"))
    return P(PAT.ghost, [COL.ghost2, COL.ghost1, "#5a636d", COL.ghost3], { belly: "#7b8590", shine: 30, wear: 0.3, panel: 1.5 });
  if (has("a10a")) return P(PAT.blotch, [COL.vietGreen, "#7a7f84", "#3f4f36", "#6a7a5c"], { belly: "#7a8084", shine: 8, wear: 0.7, scale: 0.8 });

  if (n === "usa") {
    if (!jet) {
      if (has("p26")) return P(PAT.solid, ["#2c4e8c", "#d6a419", "#e0b32a", "#243f72"], { belly: "#e0b32a", panel: 1.1, nose: { col: "#e0b32a", frac: 0.78 }, tail: { col: "#c52a2a", frac: 0.18 }, wear: 0.5 });
      if (has("f3f")) return P(PAT.solid, ["#c9ced2", "#d6a419", "#e0b32a", "#b8bec4"], { belly: "#d4d8dc", panel: 1.1, nose: { col: "#e0b32a", frac: 0.84 }, tail: { col: "#c52a2a", frac: 0.2 }, band: { z0: 0.55, z1: 0.62, n: 1, a: "#c52a2a", b: "#c52a2a" }, wear: 0.45 });
      if (has("f4f", "f2a", "f4u", "sbd", "tbd", "btd")) return P(PAT.blotch, [COL.seaBlue, COL.intBlue, "#35547a", COL.seaBlue], { belly: COL.usnWhite, wear: 0.6, scale: 1.4, shine: 14 });
      return P(PAT.blotch, [COL.od, COL.odDark, "#68724a", COL.od], { belly: COL.neutral, wear: 0.7, scale: 1.6 });
    }
    if (has("f4e", "f4f", "phantom")) return P(PAT.blotch, [COL.vietGreen, COL.vietTan, COL.vietDark, COL.vietGreen], { belly: "#b9bec0", wear: 0.7, scale: 0.7, shine: 10 });
    if (has("f105", "a4b", "f84", "f9f", "f86", "p80", "b57", "f89", "f5c", "f104")) return P(PAT.metal, [COL.silver, COL.metalDark, COL.metal, "#b6bcc2"], { belly: COL.silver, shine: 40, wear: 0.4, panel: 1.3 });
    if (has("fa18", "f14", "f15", "f16", "b1b")) return P(PAT.ghost, [COL.ghost1, COL.ghost2, COL.ghost3, "#5d6872"], { belly: "#9aa4ad", shine: 20, wear: 0.55, panel: 1.3 });
    return P(PAT.ghost, [COL.ghost1, COL.ghost2, COL.ghost3, "#5d6872"], { belly: "#9aa4ad", shine: 20 });
  }

  if (n === "germany") {
    if (!jet) {
      if (has("he51")) return P(PAT.solid, ["#8e9aa0", "#7a8890", "#a4aeb3", "#6a767c"], { belly: "#a4aeb3", panel: 1.1, nose: { col: "#3a3f43", frac: 0.86 }, wear: 0.55 });
      if (has("hs123")) return P(PAT.mottle, [COL.rlm71, COL.rlm70, COL.rlm02, COL.rlm71], { belly: COL.rlm65, scale: 1.2, wear: 0.7 });
      if (has("do335", "ta152", "d13", "ta154", "he177")) return P(PAT.waves, [COL.rlm75, COL.rlm74, COL.rlm76, COL.rlm75], { belly: COL.rlm76, wear: 0.65, scale: 1.1 });
      if (has("bf109_g", "bf109_f", "fw190", "bf110", "me410", "ju88", "he111", "bv238"))
        return P(PAT.mottle, [COL.rlm74, COL.rlm75, COL.rlm02, COL.rlm76], { belly: COL.rlm76, scale: 1.4, wear: 0.65, nose: has("bf109_g", "fw190") ? { col: COL.rlm04, frac: 0.9 } : null });
      return P(PAT.splinter, [COL.rlm71, COL.rlm70, COL.rlm02, COL.rlm71], { belly: COL.rlm65, scale: 1.0, wear: 0.65, nose: has("bf109") ? { col: COL.rlm04, frac: 0.9 } : null });
    }
    if (has("me262", "he162", "ar234")) return P(PAT.splinter, [COL.rlm82, COL.rlm81, COL.rlm83, COL.rlm76], { belly: COL.rlm76, scale: 1.1, wear: 0.6 });
    if (has("mig15", "mig21", "mig9", "cl13", "f86", "seahawk", "g91", "alpha")) return P(PAT.metal, [COL.metal, COL.metalDark, COL.silver, "#b4bac0"], { belly: COL.silver, shine: 38, wear: 0.45, panel: 1.3 });
    if (has("f4f", "tornado", "ef2000", "typhoon")) return P(PAT.ghost, ["#7e8891", "#6a737b", "#98a1a9", "#5d666e"], { belly: "#9aa3aa", shine: 22, wear: 0.5, panel: 1.4 });
    return P(PAT.ghost, ["#7a8691", "#66717b", "#939ea8", "#59636c"], { belly: "#9aa4ad", shine: 22 });
  }

  if (n === "ussr") {
    if (!jet) {
      if (has("i15", "i153", "i16", "bb1")) return P(PAT.solid, ["#5b6e48", "#4a5c3c", "#6f7e58", "#3e4e33"], { belly: COL.sovBelly, wear: 0.65, panel: 1.1, nose: { col: "#b0b4b6", frac: 0.86 } });
      if (has("yak3", "yak9", "yak1", "la5", "la7", "la9", "lagg", "mig3", "i185", "pe3", "pe2", "il4", "sb2m", "pe8", "il2", "p39", "be6", "b25", "su2"))
        return P(PAT.splinter, [COL.sovGreen, COL.sovDark, COL.sovBrown, COL.sovGreen], { belly: COL.sovBelly, scale: 1.0, wear: 0.7, nose: has("yak3", "la7") ? { col: "#cfd3d6", frac: 0.9 } : null });
      return P(PAT.splinter, [COL.sovGreen, COL.sovDark, COL.sovBrown, COL.sovGreen], { belly: COL.sovBelly, wear: 0.7 });
    }
    if (has("yak15", "mig15", "mig17", "mig9", "su7", "su11", "il28", "mig21")) return P(PAT.metal, [COL.metal, COL.metalDark, COL.silver, "#b0b6bc"], { belly: COL.silver, shine: 38, wear: 0.55, panel: 1.35 });
    if (has("mig23", "mig25", "mig31")) return P(PAT.blotch, [COL.sovGrey, "#6a7580", COL.sovBlueGrey, "#59626c"], { belly: "#99a3ad", wear: 0.7, scale: 0.9, shine: 18 });
    if (has("su25", "su39", "su24")) return P(PAT.blotch, [COL.sovOlive, "#8b8f78", "#4a5640", "#6e7860"], { belly: "#8f948a", wear: 0.8, scale: 0.8, shine: 8 });
    if (has("mig29", "su27", "su30", "su34", "su35")) return P(PAT.blotch, [COL.sovBlueGrey, COL.sovGrey, "#a9b6c2", "#6d7984"], { belly: "#a9b4be", wear: 0.55, scale: 0.8, shine: 20 });
    return P(PAT.blotch, [COL.sovBlueGrey, COL.sovGrey, "#a9b6c2", "#6d7984"], { belly: "#a9b4be", shine: 18 });
  }

  if (n === "britain") {
    if (!jet) {
      if (has("camel")) return P(PAT.solid, ["#b8a97e", "#a19068", "#cdbf96", "#8c7d58"], { belly: "#cdbf96", wear: 0.6, panel: 0.9, nose: { col: "#3d4a36", frac: 0.86 } });
      if (has("fury", "gladiator", "nimrod", "swordfish")) return P(has("swordfish", "gladiator") ? PAT.blotch : PAT.solid, has("fury") || has("nimrod") ? ["#c4c9cd", "#b0b6bb", "#d6dadd", "#9aa0a6"] : [COL.ukGreen, COL.ukEarth, "#4a5c3f", COL.ukGreen], { belly: has("fury", "nimrod") ? "#d6dadd" : COL.ukSky, wear: 0.6, scale: 1.4, tail: has("fury", "nimrod") ? { col: "#c52a2a", frac: 0.2 } : null });
      if (has("lancaster", "halifax", "wellington", "blenheim", "beaufort", "beaufighter", "mosquito"))
        return P(PAT.blotch, [COL.ukGreen, COL.ukEarth, "#2d3d27", COL.ukGreen], { belly: COL.ukBlack, wear: 0.7, scale: 1.5 });
      return P(PAT.blotch, [COL.ukGreen, COL.ukEarth, "#2d3d27", COL.ukGreen], { belly: COL.ukSky, wear: 0.65, scale: 1.5 });
    }
    if (has("meteor", "vampire", "swift", "hunter", "canberra", "lightning")) return P(has("lightning", "canberra") ? PAT.metal : PAT.blotch, has("lightning", "canberra") ? [COL.metal, COL.metalDark, COL.silver, "#b4bac0"] : [COL.ukOcean, COL.ukGreen, "#3e4a3a", COL.ukOcean], { belly: has("lightning", "canberra") ? COL.silver : COL.ukSky, shine: 36, wear: 0.55, scale: 1.0, panel: 1.3 });
    if (has("harrier", "jaguar", "buccaneer", "gripen")) return P(PAT.blotch, [COL.ukDsg, "#3d4a3a", "#586670", COL.ukDsg], { belly: "#7e8a93", wear: 0.7, scale: 1.0, shine: 14 });
    return P(PAT.ghost, [COL.ukBarley, "#7c848a", "#a5abaf", "#6a7278"], { belly: "#a9afb3", shine: 20, wear: 0.55, panel: 1.4 });
  }

  if (n === "japan") {
    if (!jet) {
      if (has("a6m", "a5m", "ki27", "ki10")) return P(PAT.solid, [COL.jpAme, "#9b9e8a", "#bfc2ae", "#8a8d79"], { belly: COL.jpAme, wear: 0.6, panel: 1.2, nose: { col: COL.jpBlack, frac: 0.86 }, tail: has("a5m", "ki27", "ki10") ? { col: "#c52a2a", frac: 0.1 } : null, shine: 14 });
      if (has("ki43", "ki44", "ki61", "ki84", "ki87")) return P(PAT.blotch, [COL.jpGreen, "#66704a", "#33442b", COL.jpGreen], { belly: COL.jpBelly, wear: 0.7, scale: 1.4 });
      if (has("g4m", "ki49", "g8n", "b7a", "b5n", "d3a")) return P(PAT.solid, has("g4m", "ki49", "g8n") ? [COL.jpGreen, "#3a4a33", "#4b5a40", "#2f3d29"] : [COL.jpAme, "#9b9e8a", "#bfc2ae", "#8a8d79"], { belly: COL.jpBelly, wear: 0.65, panel: 1.1 });
      return P(PAT.blotch, [COL.jpDkGrn, "#4d5a3a", "#33442b", COL.jpDkGrn], { belly: COL.jpBelly, wear: 0.7, scale: 1.4 });
    }
    if (has("f86", "f104", "kikka", "ki200", "t2_", "f1_")) return P(has("t2_", "f1_") ? PAT.blotch : PAT.metal, has("t2_", "f1_") ? [COL.jpGreen, COL.sovGrey, "#506a47", COL.jpGreen] : [COL.metal, COL.metalDark, COL.silver, "#b4bac0"], { belly: COL.silver, shine: 30, wear: 0.55, scale: 0.9, panel: 1.3 });
    return P(PAT.blotch, ["#7f8c9a", "#5c6b7b", "#9aa7b3", "#4f5d6c"], { belly: "#9aa6b2", shine: 22, wear: 0.5, scale: 0.8, panel: 1.3 });
  }

  if (n === "china") {
    if (!jet) {
      if (has("hawk", "i15", "gladiator")) return P(PAT.solid, ["#b9c0c6", "#a6adb3", "#cdd3d8", "#8f969c"], { belly: "#cdd3d8", wear: 0.6, panel: 1.1, tail: { col: "#2a58b5", frac: 0.2 } });
      if (has("p40", "p43", "p47", "p38", "cw21", "v11", "b25", "martin", "p51")) return P(PAT.blotch, [COL.od, COL.odDark, "#68724a", COL.od], { belly: COL.neutral, wear: 0.75, scale: 1.5, tail: { col: "#f1f1f1", frac: 0.15 } });
      if (has("ki61", "ki45", "a6m")) return P(PAT.blotch, [COL.jpGreen, "#66704a", "#33442b", COL.jpGreen], { belly: COL.jpBelly, wear: 0.7, scale: 1.4 });
      return P(PAT.splinter, [COL.sovGreen, COL.sovDark, COL.sovBrown, COL.sovGreen], { belly: COL.sovBelly, wear: 0.7 });
    }
    if (has("mig9", "j5", "j6", "q5_early", "f84g", "h5", "f5")) return P(PAT.metal, [COL.metal, COL.metalDark, COL.silver, "#b0b6bc"], { belly: COL.silver, shine: 38, wear: 0.55, panel: 1.3 });
    return P(PAT.blotch, ["#7b8995", "#5b6975", "#97a4af", "#4d5a66"], { belly: "#98a4af", wear: 0.55, scale: 0.8, shine: 20, panel: 1.3 });
  }

  return P(PAT.solid, [base, darker(base, 0.18), lighter(base, 0.12), darker(base, 0.3)], { belly: lighter(base, 0.2) });
}

// ---------------------------------------------------------------- skin -> paint
// A skin may carry a full `paint` object, or only colorBase/colorAccent (legacy -> simple repaint of the default scheme).
export function resolvePaint(def, skinId, skinsTable) {
  const dflt = defaultPaintFor(def);
  if (!skinId || skinId === "default") return dflt;
  const list = skinsTable && skinsTable[def.id];
  const sk = Array.isArray(list) ? list.find((s) => s.id === skinId) : null;
  if (!sk) return dflt;
  if (sk.paint) return { ...dflt, ...sk.paint, c: sk.paint.c || dflt.c };
  if (sk.colorBase) {
    const b = sk.colorBase;
    return { ...dflt, pat: PAT.solid, c: [b, darker(b, 0.16), lighter(b, 0.1), darker(b, 0.3)], belly: lighter(b, 0.2),
      tail: sk.colorAccent ? { col: sk.colorAccent, frac: 0.18 } : null };
  }
  return dflt;
}

// ---------------------------------------------------------------- shader
const GLSL_COMMON = /* glsl */`
varying vec3 vMP; varying vec3 vMN;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec3 uBelly;
uniform vec4 uP;    // x pattern, y scale, z wear, w panel strength
uniform vec4 uZ;    // x zBack, y zFront, z decals enabled, w metal tone variation
uniform vec4 uNT;   // x noseFrac, y tailFrac, z checker, w unused
uniform vec3 uNoseCol; uniform vec3 uTailCol;
uniform vec4 uBand; // z0frac, z1frac, count, enabled
uniform vec3 uBandA; uniform vec3 uBandB;
uniform vec4 uBelt; // y0, y1, enabled, unused
uniform vec3 uBeltCol;
uniform vec4 uShark; // z0frac, z1frac, ylevel, enabled

float pHash(vec3 p){ p = fract(p*0.3183099 + vec3(0.11,0.21,0.31)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float pNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(pHash(i),pHash(i+vec3(1,0,0)),f.x), mix(pHash(i+vec3(0,1,0)),pHash(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(pHash(i+vec3(0,0,1)),pHash(i+vec3(1,0,1)),f.x), mix(pHash(i+vec3(0,1,1)),pHash(i+vec3(1,1,1)),f.x), f.y), f.z);
}
float pFbm(vec3 p){ return pNoise(p)*0.55 + pNoise(p*2.07+vec3(7.3,1.9,4.1))*0.30 + pNoise(p*4.31+vec3(2.7,8.1,3.3))*0.15; }
vec3 pHash3(vec3 p){ return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6))))*43758.5453); }
// jittered 3D cells -> angular "splinter" patches (returns id 0..1 of the nearest cell)
float pCell(vec3 p){
  vec3 ip = floor(p); vec3 fp = fract(p);
  float best = 9.0; float id = 0.0;
  for (int k=-1;k<=1;k++) for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec3 g = vec3(float(i),float(j),float(k));
    vec3 r = pHash3(ip+g);
    float d = dot(g + r - fp, g + r - fp);
    if (d < best){ best = d; id = fract(r.x*7.31 + r.y*3.17); }
  }
  return id;
}
vec3 pPick(float t){ // 0..1 -> colour index with hard edges
  if (t < 0.34) return uC0; if (t < 0.62) return uC1; if (t < 0.86) return uC2; return uC3;
}
vec3 paintColor(){
  vec3 p = vMP; vec3 n = normalize(vMN);
  float pat = uP.x; float sc = uP.y;
  vec3 col = uC0;
  if (pat > 0.5 && pat < 1.5) {                       // splinter
    vec3 q = p*vec3(0.55,0.9,0.42)*sc; q += vec3(pNoise(p*0.6)*0.9);
    float id = pCell(q);
    col = id < 0.45 ? uC0 : (id < 0.78 ? uC1 : uC2);
  } else if (pat > 1.5 && pat < 2.5) {                // mottle (dense small spots over a base)
    float a = pFbm(p*2.6*sc), b = pNoise(p*7.5*sc+3.0);
    col = a > 0.56 ? (b > 0.5 ? uC1 : uC2) : (a < 0.40 ? uC3 : uC0);
  } else if (pat > 2.5 && pat < 3.5) {                // soft waves
    float w = sin(p.z*1.55*sc + p.y*2.1 + pFbm(p*1.1)*4.2) + 0.5*sin(p.x*1.7*sc + p.z*0.8);
    col = w > 0.55 ? uC1 : (w < -0.45 ? uC2 : uC0);
  } else if (pat > 3.5 && pat < 4.5) {                // disruptive blotches
    float a = pFbm(p*0.62*sc + vec3(3.0,1.0,2.0)); float b = pFbm(p*0.9*sc + vec3(11.0,5.0,7.0));
    col = a > 0.56 ? uC1 : (b > 0.60 ? uC2 : uC0);
  } else if (pat > 4.5 && pat < 5.5) {                // ghost: subtle large tonal patches
    float a = pFbm(p*0.45*sc); col = mix(uC0, uC1, smoothstep(0.38,0.62,a)); col = mix(col, uC2, smoothstep(0.58,0.72,pFbm(p*0.8*sc+9.0))*0.55);
  } else if (pat > 5.5 && pat < 6.5) {                // pixel / digital
    vec3 q = floor(p*vec3(1.6,1.9,1.4)*sc); float h = pHash(q) * 0.65 + pNoise(q*0.37)*0.55;
    col = h > 0.78 ? uC2 : (h > 0.52 ? uC1 : uC0);
  } else if (pat > 6.5 && pat < 7.5) {                // tiger stripes
    float s = sin(p.z*2.4*sc + pFbm(p*0.9)*5.0 + p.y*0.6);
    col = s > 0.35 ? uC1 : uC0;
  } else if (pat > 7.5 && pat < 8.5) {                // natural metal: panel tone variation only
    col = uC0;
  } else if (pat > 8.5) {                             // scalloped two-tone (upper colour curving down the sides)
    float edge = 0.28 + 0.16*sin(p.z*1.9*sc) + 0.10*sin(p.z*4.7*sc+1.3);
    col = (n.y > 0.0 || p.y > edge) ? uC0 : uC1;
  }
  return col;
}
void paintApply(inout vec4 diffuseColor){
  vec3 p = vMP; vec3 n = normalize(vMN);
  vec3 col = paintColor();
  float zn = (p.z - uZ.x) / max(0.001, (uZ.y - uZ.x));

  // lighter underside (countershading)
  float under = smoothstep(-0.18, -0.55, n.y);
  col = mix(col, uBelly, under);

  // panel grid projected on the dominant face axis
  vec2 g; vec3 an = abs(n);
  if (an.y > an.x && an.y > an.z) g = p.xz / vec2(1.55, 1.85);
  else if (an.x > an.z) g = p.zy / vec2(1.85, 1.15);
  else g = p.xy / vec2(1.55, 1.15);
  vec2 cell = floor(g); vec2 fg = fract(g);
  float cv = pHash(vec3(cell, 3.7));
  vec2 fw = fwidth(g);
  vec2 edge = min(fg, 1.0 - fg);
  float lw = 0.020 + 1.0*max(fw.x, fw.y);
  float line = 1.0 - smoothstep(0.0, lw, min(edge.x, edge.y));
  // rivet-ish dots next to the panel lines
  vec2 rv = abs(fract(g*vec2(7.0,7.0)) - 0.5);
  float rivet = (1.0 - smoothstep(0.0, 0.13 + fw.x*3.0, max(rv.x, rv.y)*1.0 - 0.34)) * step(min(edge.x, edge.y), 0.11) * (1.0 - line);
  col *= 1.0 + (cv - 0.5) * (0.05 + 0.10*uZ.w) * uP.w;           // per-panel tone
  col = mix(col, col*0.55, line * 0.55 * uP.w);                   // panel lines
  col *= 1.0 - rivet * 0.10 * uP.w;

  // weathering: soot streaks along the airflow + grime in low areas
  float streak = pFbm(vec3(p.x*2.6, p.y*2.6, p.z*0.28));
  float wear = uP.z;
  col *= 1.0 - wear * (0.34 * smoothstep(0.52, 0.80, streak));
  col = mix(col, col*0.72, wear * 0.45 * smoothstep(0.30, -0.35, p.y) * smoothstep(0.35, 0.0, zn));    // rear/low soot
  float scuff = pNoise(p*vec3(6.0,6.0,4.0)); col = mix(col, col*1.18, wear * 0.30 * step(0.82, scuff));  // paint chips lighter

  if (uZ.z > 0.5) {
    // markings
    if (uNT.x < 0.99 && zn > uNT.x) {
      vec3 nc = uNoseCol;
      if (uNT.z > 0.5) { vec3 q = floor(vec3(p.x*2.6, p.y*2.6, p.z*2.6)); nc = mod(q.x+q.y+q.z, 2.0) < 0.5 ? uNoseCol : vec3(0.95); }
      col = nc * (0.92 + (cv-0.5)*0.08*uP.w);
    }
    if (uNT.y > 0.01 && zn < uNT.y) col = uTailCol * (0.92 + (cv-0.5)*0.08*uP.w);
    if (uBand.w > 0.5 && zn > uBand.x && zn < uBand.y) {
      float s = fract((zn - uBand.x) / (uBand.y - uBand.x) * uBand.z);
      col = s < 0.5 ? uBandA : uBandB;
    }
    if (uBelt.z > 0.5 && an.x > 0.6 && p.y > uBelt.x && p.y < uBelt.y) col = uBeltCol;
    if (uShark.w > 0.5 && an.x > 0.55) {
      float zz = (zn - uShark.x) / (uShark.y - uShark.x);
      if (zz > 0.0 && zz < 1.0) {
        float top = uShark.z + 0.30 - 0.22*zz;
        float teeth = abs(fract(zz*4.0) - 0.5) * 2.0;
        float low = uShark.z - 0.30 + 0.14*teeth;
        if (p.y < top && p.y > low) col = (p.y > top - 0.11) ? vec3(0.95) : uBandA;
      }
    }
  }
  diffuseColor.rgb = col;
}
`;

function applyUniforms(shader, u) {
  for (const k of Object.keys(u)) shader.uniforms[k] = { value: u[k] };
}

const PAINT_CACHE = new Map();
const col3 = (h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };

function makeUniforms(paint, dims, isBase) {
  const c = paint.c || ["#808080"];
  const pick = (i) => c[Math.min(i, c.length - 1)];
  const u = {
    uC0: col3(pick(0)), uC1: col3(pick(1)), uC2: col3(pick(2)), uC3: col3(pick(3)),
    uBelly: col3(paint.belly || lighter(pick(0), 0.18)),
    uP: new THREE.Vector4(isBase ? (typeof paint.pat === "number" ? paint.pat : (PAT[paint.pat] ?? 0)) : 0, paint.scale || 1, paint.wear ?? 0.5, paint.panel ?? 1),
    uZ: new THREE.Vector4(dims.zBack, dims.zFront, isBase ? 1 : 0, (typeof paint.pat === "number" ? paint.pat : (PAT[paint.pat] ?? 0)) === PAT.metal ? 1 : 0),
    uNT: new THREE.Vector4(paint.nose ? paint.nose.frac : 1.0, paint.tail ? paint.tail.frac : 0.0, paint.nose && paint.nose.checker ? 1 : 0, 0),
    uNoseCol: col3(paint.nose ? paint.nose.col : "#ffffff"), uTailCol: col3(paint.tail ? paint.tail.col : "#ffffff"),
    uBand: new THREE.Vector4(paint.band ? paint.band.z0 : 0, paint.band ? paint.band.z1 : 0, paint.band ? paint.band.n : 1, paint.band ? 1 : 0),
    uBandA: col3(paint.band ? paint.band.a : (paint.shark ? paint.shark.mouth : "#ffffff")), uBandB: col3(paint.band ? paint.band.b : "#000000"),
    uBelt: new THREE.Vector4(paint.belt ? paint.belt.y0 : 0, paint.belt ? paint.belt.y1 : 0, paint.belt ? 1 : 0, 0),
    uBeltCol: col3(paint.belt ? paint.belt.col : "#ffffff"),
    uShark: new THREE.Vector4(paint.shark ? paint.shark.z0 : 0.7, paint.shark ? paint.shark.z1 : 0.95, paint.shark ? paint.shark.y : -0.1, paint.shark ? 1 : 0)
  };
  if (paint.shark && paint.shark.mouth) u.uBandA = col3(paint.shark.mouth);
  return u;
}

function makePaintMaterial(paint, dims, isBase, shine) {
  const mat = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x94a3b8, shininess: shine });
  const uni = makeUniforms(paint, dims, isBase);
  mat.userData.paint = true;
  mat.customProgramCacheKey = () => "haPaint1";
  mat.onBeforeCompile = (shader) => {
    applyUniforms(shader, uni);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vMP; varying vec3 vMN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMP = position; vMN = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + GLSL_COMMON)
      .replace("#include <color_fragment>", "#include <color_fragment>\npaintApply(diffuseColor);");
  };
  return mat;
}

/**
 * Returns { base, accent } paint materials for an aircraft + skin.
 * dims: { zBack, zFront } model-space extent of the aircraft along its length (for nose/tail/stripe zones).
 */
export function getPaintMaterials(def, skinId, skinsTable, dims) {
  const key = `${def.id}|${skinId || "default"}|${Math.round(dims.zBack * 10)}|${Math.round(dims.zFront * 10)}`;
  let m = PAINT_CACHE.get(key);
  if (m) return m;
  const paint = resolvePaint(def, skinId, skinsTable);
  const accentCol = (paint.accent) || def.colorAccent || "#eab308";
  const accentPaint = { pat: 0, c: [accentCol, darker(accentCol, 0.2), lighter(accentCol, 0.1), accentCol], belly: darker(accentCol, 0.1), scale: 1, wear: paint.wear ?? 0.5, panel: paint.panel ?? 1 };
  m = {
    base: makePaintMaterial(paint, dims, true, paint.shine ?? 14),
    accent: makePaintMaterial(accentPaint, dims, false, 20),
    paint
  };
  PAINT_CACHE.set(key, m);
  return m;
}

export function getPaintSwatch(def, skinId, skinsTable) {
  const p = resolvePaint(def, skinId, skinsTable);
  return { a: p.c[0], b: p.c[1] || p.c[0], c: p.c[2] || p.c[0] };
}
