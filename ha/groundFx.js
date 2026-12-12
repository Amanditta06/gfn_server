// =========================================================================
// ha/groundFx.js — HEAVY AIR ground / water detail + jet-blast spray (client only)
//  1) Procedural tileable detail textures (normal + noise), generated once (no downloads)
//  2) patchTerrainMaterial(): multi-scale detail colour + micro-relief lighting + slope rock + animated shoreline foam.
//     The 1024px map texture is ~9 m/texel, which is blind from low altitude (snow = a white sheet): this adds detail at 128 m, 32 m, 8 m, 2 m and 0.5 m,
//     so ground speed and height above the surface are readable at any altitude.
//  3) patchWaterMaterial(): animated multi-scale waves (swell + ripples), whitecaps and sun glints through perturbed normals
//  4) createGroundFx(): spray / dust / snow blown up by engine exhaust and propeller wash, plus foam scars on the water.
//     The blast is a momentum jet:  u(d) = ve * r0 / (r0 + 0.21 d)   (exhaust velocity ve, nozzle radius r0, distance d along the plume)
//     The plume axis is the exhaust velocity relative to the AIR, so it depends on the aircraft attitude AND speed (gas ground speed = |V - ve*fwd|):
//     a climbing aircraft blasts the surface from higher up, a fast one lays the plume behind itself and hits the surface weaker, power sets ve and r0.
// =========================================================================
import * as THREE from "three";
import { sampleTerrainHeight, getMapDef, REAL_SPEED_SCALE, HA_CONFIG } from "./catalog.js";
import { FX_LIGHT } from "./particleFx.js";

export const FX_TIME = { value: 0 };
const sm01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- textures
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function latticeNoise(res, freq, rand) {
  const g = new Float32Array(freq * freq);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const out = new Float32Array(res * res);
  for (let y = 0; y < res; y++) {
    const fy = (y / res) * freq, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = iy % freq, y1 = (iy + 1) % freq;
    for (let x = 0; x < res; x++) {
      const fx = (x / res) * freq, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % freq, x1 = (ix + 1) % freq;
      const a = g[y0 * freq + x0], b = g[y0 * freq + x1], c = g[y1 * freq + x0], d = g[y1 * freq + x1];
      out[y * res + x] = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    }
  }
  return out;
}
function fbm(res, rand, baseFreq, octaves, gain) {
  const out = new Float32Array(res * res); let amp = 1, tot = 0, f = baseFreq;
  for (let o = 0; o < octaves; o++) {
    const n = latticeNoise(res, f, rand);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    tot += amp; amp *= gain; f *= 2;
  }
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < out.length; i++) { out[i] /= tot; if (out[i] < mn) mn = out[i]; if (out[i] > mx) mx = out[i]; }
  const k = 1 / Math.max(1e-6, mx - mn);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) * k;   // stretched to 0..1 (contrast)
  return out;
}
function dataTex(data, res) {
  const t = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
let TEX = null;
export function getDetailTextures() {
  if (TEX) return TEX;
  const res = 256, rand = mulberry32(90210);
  // height field -> tangent-space style gradient (R,G) + height (B)
  const h = fbm(res, rand, 4, 5, 0.55);
  const nrm = new Uint8Array(res * res * 4);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const xm = (x + res - 1) % res, xp = (x + 1) % res, ym = (y + res - 1) % res, yp = (y + 1) % res;
    const gx = (h[y * res + xp] - h[y * res + xm]) * 9, gy = (h[yp * res + x] - h[ym * res + x]) * 9;
    const i = (y * res + x) * 4;
    nrm[i] = Math.max(0, Math.min(255, Math.round((0.5 - gx * 0.5) * 255)));
    nrm[i + 1] = Math.max(0, Math.min(255, Math.round((0.5 - gy * 0.5) * 255)));
    nrm[i + 2] = Math.round(h[y * res + x] * 255); nrm[i + 3] = 255;
  }
  // noise pack: R = macro patches, G = speckle (sharp, for rocks / caps / pebbles), B = ridges (streaks / waves)
  const r = fbm(res, rand, 3, 4, 0.5);
  const sp = latticeNoise(res, 96, rand), sp2 = latticeNoise(res, 32, rand);
  const rg = fbm(res, rand, 5, 3, 0.5);
  const noi = new Uint8Array(res * res * 4);
  for (let i = 0; i < res * res; i++) {
    const s = Math.pow(Math.min(1, sp[i] * 0.55 + sp2[i] * 0.45 + (r[i] - 0.5) * 0.25), 1.6);
    noi[i * 4] = Math.round(r[i] * 255);
    noi[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, (s - 0.12) * 1.9)) * 255);
    noi[i * 4 + 2] = Math.round((1 - Math.abs(2 * rg[i] - 1)) * 255);
    noi[i * 4 + 3] = 255;
  }
  TEX = { nrm: dataTex(nrm, res), noi: dataTex(noi, res) };
  return TEX;
}

// ---------------------------------------------------------------- terrain
const TERRAIN_PARS = `
uniform sampler2D tDN; uniform sampler2D tNZ; uniform float uTime; uniform float uWL; uniform float uMode; uniform float uDetail; uniform float uFarm;
varying vec3 vWP; varying float vNY;
vec3 nzG(vec2 uv, vec2 gx, vec2 gy) { return textureGrad(tNZ, uv, gx, gy).rgb; }
vec2 dnG(vec2 uv, vec2 gx, vec2 gy) { return textureGrad(tDN, uv, gx, gy).xy * 2.0 - 1.0; }
#define HR1(p) vec2(0.8 * (p).x + 0.6 * (p).y, -0.6 * (p).x + 0.8 * (p).y)
#define HR2(p) vec2(0.28 * (p).x + 0.96 * (p).y, -0.96 * (p).x + 0.28 * (p).y)
#define HR3(p) vec2(0.96 * (p).x - 0.28 * (p).y, 0.28 * (p).x + 0.96 * (p).y)
`;
const TERRAIN_COLOR = `
vec2 dtG = vec2(0.0);
{
  float dC = distance(vWP, cameraPosition);
  float kNear = 1.0 - smoothstep(50.0, 420.0, dC);
  float kMid  = 1.0 - smoothstep(250.0, 2200.0, dC);
  float kFar  = 1.0 - smoothstep(1200.0, 6500.0, dC);
  float kVN   = 1.0 - smoothstep(14.0, 150.0, dC);
  vec2 P = vWP.xz;
  // distance tiers: the detail layers are only SAMPLED inside the radius where they are visible (a branch on distance is coherent
  // across a pixel quad, so far terrain — most of the screen — pays for one or two fetches instead of a dozen)
  vec2 dPx = dFdx(P), dPy = dFdy(P);
  vec3 n1 = vec3(0.5), n2 = vec3(0.5), n3 = vec3(0.5), n4 = vec3(0.5), n5 = vec3(0.5);
  if (dC < 6500.0) n1 = nzG(P * 0.0078, dPx * 0.0078, dPy * 0.0078);
  if (dC < 2200.0) {
    n2 = nzG(HR1(P) * 0.031 + 0.37, HR1(dPx) * 0.031, HR1(dPy) * 0.031);
    n3 = nzG(HR2(P) * 0.125 + 0.71, HR2(dPx) * 0.125, HR2(dPy) * 0.125);
  }
  if (dC < 420.0) n4 = nzG(HR3(P) * 0.5 + 0.13, HR3(dPx) * 0.5, HR3(dPy) * 0.5);
  if (dC < 150.0) n5 = nzG(HR1(P) * 2.0 + 0.55, HR1(dPx) * 2.0, HR1(dPy) * 2.0);
  float above = smoothstep(uWL - 0.2, uWL + 1.2, vWP.y);
  float slope = 1.0 - vNY;
  vec3 base = diffuseColor.rgb;
  vec3 tint = vec3(1.0);
  float tone = 1.0;
  vec3 rockC = vec3(0.17, 0.165, 0.16);
  float rockAmt = 0.7;
  if (uMode > 0.5 && uMode < 1.5) {
    // SNOW: soft sastrugi, blue hollows, wind-scoured dark patches and rock specks (a white sheet has no depth cues without them)
    tone += (n1.r - 0.5) * 0.12 * kFar + (n2.r - 0.5) * 0.20 * kMid + (n3.r - 0.5) * 0.26 * kNear + (n4.r - 0.5) * 0.30 * kVN + (n5.g - 0.5) * 0.26 * kVN;
    if (dC < 2200.0) { float sr = nzG(vec2(P.x * 0.018 + n2.r * 0.18, P.y * 0.15), vec2(dPx.x * 0.018, dPx.y * 0.15), vec2(dPy.x * 0.018, dPy.y * 0.15)).b; tone -= smoothstep(0.50, 0.95, sr) * 0.17 * kMid; }
    if (dC < 420.0) { float sr2 = nzG(vec2(P.x * 0.07 + n3.r * 0.2, P.y * 0.55), vec2(dPx.x * 0.07, dPx.y * 0.55), vec2(dPy.x * 0.07, dPy.y * 0.55)).b; tone -= smoothstep(0.60, 0.98, sr2) * 0.13 * kNear; }
    float hollow = smoothstep(0.55, 0.15, n2.r * 0.55 + n3.r * 0.45);
    tint = mix(tint, vec3(0.78, 0.88, 1.0), hollow * 0.6 * kMid);
    float rock = smoothstep(0.86, 0.95, n4.g) + smoothstep(0.90, 0.985, n3.g) * 0.9;
    base = mix(base, vec3(0.045, 0.043, 0.042) * (0.7 + 0.8 * n3.r), clamp(rock, 0.0, 1.0) * kNear * 0.85 * above);
    rockC = vec3(0.10, 0.105, 0.12); rockAmt = 0.88;
  } else if (uMode > 1.5) {
    // DESERT: wind-aligned dune bands (visible from altitude), ripples at two scales, hard-pan and salt-flat patches with cracks, scrub, gravel
    float band = sin(dot(P, vec2(0.97, 0.26)) * 0.047 + n1.r * 9.0 + n2.r * 1.6);
    tone += band * 0.12 * kFar + (n1.r - 0.5) * 0.18 * kFar;
    float rip1 = sin(dot(P, vec2(0.86, 0.50)) * 0.55 + n2.r * 11.0 + n1.r * 6.0);
    float rip2 = sin(dot(P, vec2(0.84, 0.54)) * 2.1 + n3.r * 9.0 + n2.r * 5.0);
    tone += rip1 * 0.07 * kMid + rip2 * 0.09 * kNear + (n2.r - 0.5) * 0.22 * kMid + (n3.r - 0.5) * 0.26 * kNear + (n4.g - 0.5) * 0.28 * kVN + (n5.g - 0.5) * 0.24 * kVN;
    float pan = smoothstep(0.56, 0.78, n1.r) * (0.6 + 0.4 * n2.r);
    base = mix(base, base * vec3(0.72, 0.56, 0.44), pan * 0.55 * kMid);
    float salt = smoothstep(0.30, 0.12, n1.r);
    float crack = dC < 420.0 ? smoothstep(0.80, 0.97, nzG(HR3(P) * 0.16, HR3(dPx) * 0.16, HR3(dPy) * 0.16).b) : 0.0;
    base = mix(base, vec3(0.88, 0.84, 0.74), salt * 0.5 * kMid);
    tone -= crack * (pan + salt) * 0.20 * kNear;
    float scrub = smoothstep(0.90, 0.975, n3.g) * smoothstep(0.35, 0.6, n2.r);
    base = mix(base, vec3(0.10, 0.11, 0.045), scrub * 0.75 * kMid);
    float peb = smoothstep(0.86, 0.97, n4.g);
    base = mix(base, base * vec3(0.42, 0.34, 0.28), peb * kNear * 0.85);
    rockC = vec3(0.26, 0.12, 0.075);
  } else {
    // GRASS / FIELDS / SAND: tufts, mottling, darker damp hollows
    tone += (n1.r - 0.5) * 0.16 * kFar + (n2.r - 0.5) * 0.24 * kMid + (n3.r - 0.5) * 0.30 * kNear + (n4.g - 0.5) * 0.30 * kVN + (n5.g - 0.5) * 0.28 * kVN;
    float hol = smoothstep(0.5, 0.12, n2.r * 0.5 + n3.r * 0.5);
    tint = mix(tint, vec3(0.80, 0.86, 0.74), hol * 0.4 * kNear);
    if (uFarm > 0.5 && dC < 2200.0) {
      // crop rows / furrows (each plot gets its own direction) — the main near-ground speed & height cue over farmland
      vec2 pc = floor(P / 130.0);
      float ph = fract(sin(dot(pc, vec2(12.9898, 78.233))) * 43758.5453);
      vec2 rd = ph < 0.5 ? vec2(0.97, 0.26) : vec2(-0.26, 0.97);
      float lum = base.r * 0.5 + base.g * 0.5;
      float farmW = smoothstep(0.30, 0.42, lum) * (1.0 - smoothstep(0.62, 0.8, base.g));
      float rows = sin(dot(P, rd) * 2.1 + ph * 40.0);
      float rowsF = sin(dot(P, rd) * 0.62 + ph * 9.0);
      tone += (rows * 0.075 * kNear + rowsF * 0.05 * kMid * (1.0 - kNear)) * farmW;
    }
    float stone = smoothstep(0.90, 0.985, n4.g);
    base = mix(base, vec3(0.30, 0.28, 0.26), stone * kNear * 0.5 * above);
    rockC = vec3(0.13, 0.12, 0.105);
  }
  float rockM = smoothstep(0.22, 0.50, slope + (n2.r - 0.5) * 0.15 + (n3.g - 0.5) * 0.08) * smoothstep(uWL + 1.5, uWL + 5.0, vWP.y);
  base = mix(base, rockC * (0.75 + 0.55 * n3.r) * (0.85 + 0.3 * n1.r), rockM * rockAmt);
  tone = mix(1.0 + (tone - 1.0) * 0.35, tone, above);
  tone = 1.0 + (tone - 1.0) * uDetail;
  diffuseColor.rgb = base * tint * tone;
  if (uWL > -9000.0 && abs(vWP.y - uWL) < 0.7 && dC < 4500.0) {
    float dy = vWP.y - uWL;
    float band = smoothstep(-0.55, -0.05, dy) * (1.0 - smoothstep(0.05, 0.50, dy));
    float wave = 0.5 + 0.5 * sin(uTime * 1.1 + n2.r * 18.0 + n3.g * 6.0);
    float lace = smoothstep(0.28, 0.72, n4.g * 0.55 + n3.r * 0.5 + wave * 0.45);
    float foam = band * lace * (0.5 + 0.5 * wave) * (1.0 - smoothstep(1200.0, 4500.0, dC));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.94, 1.0), clamp(foam, 0.0, 1.0) * 0.9);
  }
  if (dC < 2200.0) {
    vec2 g = dnG(HR2(P) * 0.0625, HR2(dPx) * 0.0625, HR2(dPy) * 0.0625) * 0.55 * kMid * kMid;
    if (dC < 420.0) g += dnG(HR3(P) * 0.25 + 0.3, HR3(dPx) * 0.25, HR3(dPy) * 0.25) * 0.75 * kNear;
    if (dC < 150.0) g += dnG(HR1(P) * 1.0 + 0.7, HR1(dPx), HR1(dPy)) * 0.8 * kVN;
    dtG = g * uDetail;
  }
}
`;
const TERRAIN_NORMAL = `
normal = normalize(normal + mat3(viewMatrix) * vec3(dtG.x, 0.0, dtG.y));
`;

/** Detail colour / relief for the big terrain mesh (Lambert). `detail` 0..1 scales everything (quality). */
export function patchTerrainMaterial(mat, m, detail = 1) {
  const mode = m.biome === "arctic" ? 1 : m.biome === "desert" ? 2 : 0;
  const farm = (m.id === "kursk_fields" || m.id === "ardennes_hills" || m.id === "normandy_coast") ? 1 : 0;
  const wl = (m.waterLevel === null || m.waterLevel === undefined) ? -99999 : m.waterLevel;
  const T = getDetailTextures();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tDN = { value: T.nrm }; sh.uniforms.tNZ = { value: T.noi };
    sh.uniforms.uTime = FX_TIME; sh.uniforms.uWL = { value: wl }; sh.uniforms.uMode = { value: mode }; sh.uniforms.uDetail = { value: detail }; sh.uniforms.uFarm = { value: farm };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying float vNY;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vNY = normalize(normal).y;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + TERRAIN_PARS)
      .replace("#include <map_fragment>", "#include <map_fragment>\n" + TERRAIN_COLOR)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + TERRAIN_NORMAL);
  };
  mat.customProgramCacheKey = () => "haTerrain" + mode + "_" + detail + "_" + farm;
  return mat;
}

// ---------------------------------------------------------------- water
const WATER_PARS = `
uniform sampler2D tDN; uniform sampler2D tNZ; uniform float uTime;
varying vec3 vWP;
#define HR1(p) vec2(0.8 * (p).x + 0.6 * (p).y, -0.6 * (p).x + 0.8 * (p).y)
#define HR2(p) vec2(0.28 * (p).x + 0.96 * (p).y, -0.96 * (p).x + 0.28 * (p).y)
#define HR3(p) vec2(0.96 * (p).x - 0.28 * (p).y, 0.28 * (p).x + 0.96 * (p).y)
`;
const WATER_COLOR = `
vec2 wvG = vec2(0.0);
{
  float dC = distance(vWP, cameraPosition);
  float kN = 1.0 - smoothstep(25.0, 260.0, dC);
  float kM = 1.0 - smoothstep(150.0, 1500.0, dC);
  float kV = 1.0 - smoothstep(8.0, 90.0, dC);
  vec2 P = vWP.xz;
  vec2 dPx = dFdx(P), dPy = dFdy(P);
  vec2 q1 = P + vec2(0.9, 0.35) * 3.0 * uTime;
  vec2 q2 = P + vec2(-0.5, 0.8) * 2.2 * uTime;
  vec2 q3 = P + vec2(0.6, -0.7) * 1.5 * uTime;
  vec2 q4 = P + vec2(-0.8, -0.3) * 1.0 * uTime;
  // distance tiers (textureGrad keeps the mip level correct inside the branches): far water only pays for the swell layer
  vec3 a = textureGrad(tNZ, q1 * 0.0078, dPx * 0.0078, dPy * 0.0078).rgb;
  vec3 b = vec3(0.5), c = vec3(0.5), d = vec3(0.5);
  vec2 g1 = vec2(0.0), g2 = vec2(0.0), g3 = vec2(0.0), g4 = vec2(0.0);
  if (dC < 1500.0) {
    b = textureGrad(tNZ, HR1(q2) * 0.031 + 0.4, HR1(dPx) * 0.031, HR1(dPy) * 0.031).rgb;
    g1 = textureGrad(tDN, HR1(q2) * 0.031 + 0.4, HR1(dPx) * 0.031, HR1(dPy) * 0.031).xy * 2.0 - 1.0;
  }
  if (dC < 260.0) {
    c = textureGrad(tNZ, HR2(q3) * 0.14 + 0.2, HR2(dPx) * 0.14, HR2(dPy) * 0.14).rgb;
    g2 = textureGrad(tDN, HR2(q3) * 0.14 + 0.2, HR2(dPx) * 0.14, HR2(dPy) * 0.14).xy * 2.0 - 1.0;
  }
  if (dC < 90.0) {
    d = textureGrad(tNZ, HR3(q4) * 0.6 + 0.6, HR3(dPx) * 0.6, HR3(dPy) * 0.6).rgb;
    g3 = textureGrad(tDN, HR3(q4) * 0.6 + 0.6, HR3(dPx) * 0.6, HR3(dPy) * 0.6).xy * 2.0 - 1.0;
    g4 = textureGrad(tDN, HR1(q1) * 1.9 + 0.1, HR1(dPx) * 1.9, HR1(dPy) * 1.9).xy * 2.0 - 1.0;
  }
  float shade = 1.0 + (a.r - 0.5) * 0.18 + (b.r - 0.5) * 0.20 * kM + (c.r - 0.5) * 0.20 * kN + (d.r - 0.5) * 0.16 * kV;
  float cap = smoothstep(0.84, 0.97, b.g * 0.45 + c.g * 0.55 + (a.r - 0.5) * 0.45);
  diffuseColor.rgb *= shade;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 1.0), clamp(cap * 0.5, 0.0, 1.0) * kM);
  diffuseColor.a = min(1.0, diffuseColor.a + cap * 0.3 * kM);
  wvG = g1 * 0.45 * kM + g2 * 0.75 * kN + g3 * 0.6 * kV + g4 * 0.4 * kV;
}
`;
const WATER_NORMAL = `
normal = normalize(normal + mat3(viewMatrix) * vec3(wvG.x, 0.0, wvG.y) * 0.9);
`;

/** Animated wave detail for the flat water plane (Phong). */
export function patchWaterMaterial(mat) {
  const T = getDetailTextures();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tDN = { value: T.nrm }; sh.uniforms.tNZ = { value: T.noi }; sh.uniforms.uTime = FX_TIME;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + WATER_PARS)
      .replace("#include <map_fragment>", "#include <map_fragment>\n" + WATER_COLOR)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + WATER_NORMAL);
  };
  mat.customProgramCacheKey = () => "haWater";
  return mat;
}

// ---------------------------------------------------------------- spray / dust / foam (jet blast + prop wash)
const SPRAY_VS = `
attribute vec3 iPos; attribute vec4 iData; attribute vec3 iCol;
varying vec2 vUv; varying float vA; varying vec3 vC; varying float vSeed;
void main() {
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  mv.xy += position.xy * iData.x;
  mv.z += iData.x * 0.75;   // pull the puff toward the camera so it is not cut by the water plane / terrain
  gl_Position = projectionMatrix * mv;
  vUv = position.xy * 2.0; vA = iData.y; vC = iCol; vSeed = iData.z;
}`;
const SPRAY_FS = `
uniform sampler2D tNZ; uniform vec3 uLight;
varying vec2 vUv; varying float vA; varying vec3 vC; varying float vSeed;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  // soft billowy puff: two octaves of low-frequency noise break up the outline, no hard speckle
  float n1 = texture2D(tNZ, vUv * 0.22 + vSeed * 0.31).r, n2 = texture2D(tNZ, vUv * 0.55 - vSeed * 0.17).r;
  float n = n1 * 0.62 + n2 * 0.38;
  float edge = 1.0 - smoothstep(0.35 + 0.35 * n, 1.0, r);
  float core = 1.0 - smoothstep(0.0, 0.8, r);
  float a = (edge * 0.78 + core * 0.35) * (0.62 + 0.62 * n) * vA;
  vec3 c = vC * (0.80 + 0.28 * n) * (0.9 + 0.1 * core) * uLight;
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
}`;
const DECAL_VS = `
attribute vec3 iPos; attribute vec4 iData;
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
  float c = cos(iData.z), s = sin(iData.z);
  vec2 q = position.xy;
  vec2 rq = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  vec3 wp = iPos + vec3(rq.x, 0.0, rq.y) * iData.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vUv = position.xy * 2.0; vA = iData.y * (1.0 - smoothstep(1800.0, 5000.0, distance(wp, cameraPosition))); vSeed = iData.z;
}`;
const DECAL_FS = `
uniform sampler2D tNZ; uniform vec3 uLight;
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float tx = texture2D(tNZ, vUv * 0.4 + vSeed * 0.37).g * 0.6 + texture2D(tNZ, vUv * 0.9 - vSeed).b * 0.5;
  float a = smoothstep(1.0, 0.25, r) * smoothstep(0.22, 0.62, tx) * vA;
  gl_FragColor = vec4(vec3(0.94, 0.97, 1.0) * uLight, clamp(a, 0.0, 1.0));
}`;

class QuadPool {
  constructor(n, vs, fs, withColor, scene, order) {
    this.n = n; this.cursor = 0;
    this.pos = new Float32Array(n * 3); this.data = new Float32Array(n * 4); this.col = new Float32Array(n * 3);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n); this.vz = new Float32Array(n);
    this.age = new Float32Array(n); this.life = new Float32Array(n).fill(1); this.size0 = new Float32Array(n); this.grow = new Float32Array(n);
    this.a0 = new Float32Array(n); this.grav = new Float32Array(n); this.alive = new Uint8Array(n);
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.uv = base.attributes.uv;
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(this.data, 4); this.aData.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("iPos", this.aPos); geo.setAttribute("iData", this.aData);
    if (withColor) { this.aCol = new THREE.InstancedBufferAttribute(this.col, 3); this.aCol.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("iCol", this.aCol); }
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, uniforms: { tNZ: { value: getDetailTextures().noi }, uLight: FX_LIGHT },
      polygonOffset: !withColor, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.geo = geo; this.mat = mat;
    scene.add(this.mesh);
  }
  spawn(x, y, z, vx, vy, vz, size, grow, alpha, life, grav, r, g, b, rot) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.size0[i] = size; this.grow[i] = grow; this.a0[i] = alpha; this.life[i] = life; this.age[i] = 0; this.grav[i] = grav; this.alive[i] = 1;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.data[i * 4 + 2] = rot;
  }
  update(dt, moves) {
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) { this.alive[i] = 0; this.data[i * 4 + 1] = 0; continue; }
      if (moves) {
        const drag = Math.exp(-0.9 * dt);
        this.vx[i] *= drag; this.vz[i] *= drag; this.vy[i] = this.vy[i] * drag - this.grav[i] * dt;
        this.pos[i * 3] += this.vx[i] * dt; this.pos[i * 3 + 1] += this.vy[i] * dt; this.pos[i * 3 + 2] += this.vz[i] * dt;
      }
      this.data[i * 4] = this.size0[i] * (1 + this.grow[i] * t);
      const fadeIn = Math.min(1, this.age[i] / 0.08);
      this.data[i * 4 + 1] = this.a0[i] * (1 - t) * (1 - t) * fadeIn;
      n++;
    }
    this.aPos.needsUpdate = true; this.aData.needsUpdate = true; if (this.aCol) this.aCol.needsUpdate = true;
    this.geo.instanceCount = this.n;   // dead instances have alpha 0
    return n;
  }
}

const SURF = {
  // rate = particles per second factor, up = rise factor, life / size = multipliers, grav = fall-back pull (light dust and powder hang in the air much longer than water)
  water: { r: 0.92, g: 0.96, b: 1.0, rate: 1.0, up: 1.0, life: 1.0, grav: 6.5, size: 1.0 },
  snow: { r: 0.96, g: 0.98, b: 1.0, rate: 1.25, up: 0.95, life: 1.7, grav: 2.2, size: 1.35 },
  sand: { r: 0.84, g: 0.72, b: 0.50, rate: 1.4, up: 1.0, life: 1.6, grav: 2.6, size: 1.45 },
  dust: { r: 0.50, g: 0.45, b: 0.36, rate: 0.8, up: 0.8, life: 1.35, grav: 3.0, size: 1.2 },
  // asphalt / concrete: pale grey dust, grit and tyre / exhaust haze — never the colour of the soil next to it
  pave: { r: 0.66, g: 0.66, b: 0.68, rate: 0.75, up: 0.85, life: 1.25, grav: 3.6, size: 1.15 }
};

export function createGroundFx(scene, opts = {}) {
  const sprayMax = opts.sprayMax || 260, decalMax = opts.decalMax || 110, quality = opts.quality == null ? 1 : opts.quality;
  const spray = new QuadPool(sprayMax, SPRAY_VS, SPRAY_FS, true, scene, 30);
  const decals = new QuadPool(decalMax, DECAL_VS, DECAL_FS, false, scene, 6);
  let mapId = "kursk_fields", mapDef = getMapDef(mapId), wl = null;
  const roadHash = { cell: 160, map: new Map(), on: false };
  const _fwd = new THREE.Vector3(), _noz = new THREE.Vector3(), _vg = new THREE.Vector3(), _hit = new THREE.Vector3();
  const SS = REAL_SPEED_SCALE;

  function setMap(id) { mapId = id; mapDef = getMapDef(id); wl = (mapDef.waterLevel === null || mapDef.waterLevel === undefined) ? null : mapDef.waterLevel; spray.alive.fill(0); decals.alive.fill(0); }
  /** register the road network (lines {w, p:[x,z,...]}) so spray over asphalt looks like asphalt dust */
  function setPaved(net) {
    roadHash.map.clear(); roadHash.on = false;
    if (!net) return;
    const C = roadHash.cell;
    for (const ln of net) {
      if (ln.k === "rail") continue;
      const p = ln.p, hw = (ln.w || 8) * 0.5 + 1.5;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
        const i0 = Math.floor((Math.min(x0, x1) - hw) / C), i1 = Math.floor((Math.max(x0, x1) + hw) / C), j0 = Math.floor((Math.min(z0, z1) - hw) / C), j1 = Math.floor((Math.max(z0, z1) + hw) / C);
        for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) { const k = ii * 100003 + j; let a = roadHash.map.get(k); if (!a) roadHash.map.set(k, a = []); a.push(x0, z0, x1, z1, hw); }
      }
    }
    roadHash.on = roadHash.map.size > 0;
  }
  function onPavement(x, z) {
    for (const rw of [HA_CONFIG.runways.blue, HA_CONFIG.runways.red]) {
      if (rw && Math.abs(x - rw.x) < (rw.width || 68) * 0.5 + 40 && Math.abs(z - rw.z) < (rw.length || 560) * 0.5 + 30) return true;     // runway + the paved apron around it
    }
    if (!roadHash.on) return false;
    const a = roadHash.map.get(Math.floor(x / roadHash.cell) * 100003 + Math.floor(z / roadHash.cell));
    if (!a) return false;
    for (let i = 0; i < a.length; i += 5) {
      const x0 = a[i], z0 = a[i + 1], dx = a[i + 2] - x0, dz = a[i + 3] - z0, L2 = dx * dx + dz * dz;
      const t = L2 > 1e-6 ? Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2)) : 0;
      const ex = x0 + dx * t - x, ez = z0 + dz * t - z;
      if (ex * ex + ez * ez < a[i + 4] * a[i + 4]) return true;
    }
    return false;
  }
  function surfaceAt(x, z) {
    const h = sampleTerrainHeight(x, z, mapId);
    if (wl !== null && h <= wl + 0.15) return { y: wl, type: "water" };
    if (onPavement(x, z)) return { y: h, type: "pave" };
    if (mapDef.biome === "arctic") return { y: h, type: "snow" };
    if (mapDef.biome === "desert") return { y: h, type: "sand" };
    if ((mapDef.biome === "ocean" || mapDef.biome === "coast") && wl !== null && h < wl + 5) return { y: h, type: "sand" };
    return { y: h, type: "dust" };
  }

  /** Blast of one aircraft on the surface under it (call once per frame per visible aircraft). */
  function planeFx(dt, ent, def, thr, engineHp, onGround, camPos) {
    if (onGround || engineHp <= 0 || thr < 0.12 || !def) return;
    const pos = ent.curPos;
    if (Math.abs(pos.x - camPos.x) > 2600 || Math.abs(pos.z - camPos.z) > 2600) return;
    const s0 = surfaceAt(pos.x, pos.z);
    const hAbove = pos.y - s0.y;
    if (hAbove > 175) return;
    _fwd.set(0, 0, 1).applyQuaternion(ent.curQuat);
    const isJet = Boolean(def.isJet);
    const Vr = ent.vel.length() / SS;                             // real-world speed (the game compresses speeds, not distances)
    let ve, r0, spreadK, noz;
    if (isJet) {
      const T = Math.min(def.maxThrust || 30000, (def.mass || 8000) * 9.81 * 1.25) * Math.max(0.2, thr);
      const ab = def.afterburner && thr > 0.72 ? (thr - 0.72) / 0.28 : 0;
      ve = 270 + 270 * Math.min(1, thr / 0.72) + 320 * ab;      // 270 idle .. 540 military .. 860 afterburner (m/s)
      r0 = Math.max(0.28, Math.min(0.95, Math.sqrt(T / (0.6 * Math.PI * ve * ve))));
      spreadK = 0.21; noz = -6.5;
    } else {
      const T = (def.maxThrust || 6000) * Math.max(0.2, thr);
      const rp = def.roleClass === "bomber" ? 2.1 : 1.7;
      const A = Math.PI * rp * rp, rho = 1.2;
      const dv = Math.sqrt(Vr * Vr + 2 * T / (rho * A)) - Vr;   // slipstream velocity increment (momentum theory)
      ve = Math.max(6, dv); r0 = rp; spreadK = 0.16; noz = -2.2;
    }
    _noz.copy(pos).addScaledVector(_fwd, noz);
    // exhaust velocity in the GROUND frame: aircraft velocity (real units) minus the gas velocity relative to the aircraft
    if (isJet) _vg.copy(ent.vel).multiplyScalar(1 / SS).addScaledVector(_fwd, -ve);
    else _vg.copy(_fwd).multiplyScalar(-ve);
    const vgl = _vg.length(); if (vgl < 1) return;
    _vg.multiplyScalar(1 / vgl);
    const f = Math.min(1, vgl / (isJet ? ve : Math.max(ve, 1)));   // gas ground speed relative to the exhaust speed
    // march the plume axis until its lower edge reaches the surface
    const LMAX = isJet ? 150 : 75;
    let hit = null;
    for (let s = 2; s <= LMAX; s += 3) {
      const x = _noz.x + _vg.x * s, y = _noz.y + _vg.y * s, z = _noz.z + _vg.z * s;
      const sf = surfaceAt(x, z);
      const edge = spreadK * s;
      if (y - edge <= sf.y + 0.4) { hit = { s, x, z, sf, y: Math.max(sf.y, Math.min(y, sf.y + 0.1)) }; break; }
    }
    // ground-effect disturbance directly below, when very low (wing / fuselage pressure field, scales with speed)
    let nadir = 0;
    if (hAbove < 9) nadir = (1 - hAbove / 9) * Math.min(1, Vr / 120) * 14;
    let Us = 0, spreadR = 2, px = pos.x, pz = pos.z, ptype = s0.type, py = s0.y, dirHx = _vg.x, dirHz = _vg.z;
    if (hit) {
      const u = ve * r0 / (r0 + spreadK * hit.s);
      const graze = Math.max(0, -_vg.y);
      // gradual onset: the effect fades in over the last ~45% of the reach instead of switching on at a fixed height
      Us = u * f * (0.55 + 0.45 * Math.min(1, graze * 2.2)) * (1 - sm01(0.55, 1.0, hit.s / LMAX));
      spreadR = r0 + spreadK * hit.s; px = hit.x; pz = hit.z; ptype = hit.sf.type; py = hit.sf.y;
    }
    if (nadir > Us) { Us = nadir; spreadR = 4 + hAbove * 0.4; px = pos.x - _fwd.x * 3; pz = pos.z - _fwd.z * 3; ptype = s0.type; py = s0.y; dirHx = -_fwd.x; dirHz = -_fwd.z; }
    if (Us < 6) return;
    const S = SURF[ptype] || SURF.dust;
    const strength = Math.min(1.7, (Us - 5) / 16);
    ent.fxAcc = (ent.fxAcc || 0) + strength * 160 * S.rate * quality * dt;
    const hl = Math.hypot(dirHx, dirHz) || 1; dirHx /= hl; dirHz /= hl;
    const rad = Math.min(16, spreadR);
    while (ent.fxAcc >= 1) {
      ent.fxAcc -= 1;
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * rad;
      const cx = Math.cos(a), cz = Math.sin(a);
      const u = Math.min(40, Us);
      const along = u * (0.25 + Math.random() * 0.5);
      const mist = Math.random() < 0.4;                                  // low sheet hugging the surface vs. a rising column
      const out = u * (mist ? 0.18 + Math.random() * 0.25 : 0.06 + Math.random() * 0.16);
      const vy = mist ? 0.6 + Math.random() * 1.6 : (3 + u * 0.30 * Math.random() * S.up) + (Math.random() < 0.18 ? u * 0.3 : 0);
      const s0 = (mist ? 3.4 : 2.2) * S.size * (0.7 + Math.random() * 0.8) * (0.8 + rad * 0.07);   // starts as a soft puff right ON the surface...
      spray.spawn(px + cx * rr, py + s0 * 0.5, pz + cz * rr,
        dirHx * along + cx * out + ent.vel.x * 0.08, vy, dirHz * along + cz * out + ent.vel.z * 0.08,
        s0, mist ? 2.6 + Math.random() * 1.2 : 3.4 + Math.random() * 2.0,                       // ...and grows as it rises
        (ptype === "water" ? 0.78 : 0.85), ((mist ? 1.0 : 1.3) + Math.random() * 1.0) * S.life, mist ? S.grav * 0.25 : S.grav,
        S.r, S.g, S.b, Math.random() * 6.28);
    }
    if (ptype === "water") {
      ent.fxDecal = (ent.fxDecal || 0) + dt;
      if (ent.fxDecal > 0.05) {
        ent.fxDecal = 0;
        decals.spawn(px, py + 0.12, pz, 0, 0, 0, rad * 2.2 + 3, 0.7, Math.min(0.95, 0.4 + strength * 0.6), 3.2 + strength * 1.6, 0, 1, 1, 1, Math.random() * 6.28);
      }
    }
  }

  function tick(dt) {
    FX_TIME.value += dt;
    spray.update(dt, true);
    decals.update(dt, false);
  }
  return { planeFx, tick, setMap, setPaved, spray, decals };
}
