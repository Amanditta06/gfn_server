// =========================================================================
// ha/terrainRender.js — client-side rendering of the real-world 24.6 km maps (three.js):
//   * buildSurfaceCanvas ... land-cover albedo texture (2048² .. 1024²) from the height grid, the real coastline and biome rules
//   * createChunkedTerrain . 16x16 chunks of 64 cells (24 m grid) with 4 LOD levels + skirts, one shared patched Lambert material
//   * createRibbons ........ roads / railways / rivers as terrain-draped ribbons (crisp at any zoom, bridges over rivers)
//   * createForestField .... trees streamed around the camera from the same land-cover rules
//   * createTowns .......... box buildings on the real populated places
// =========================================================================
import * as THREE from "three";
import { noise2D, HA_CONFIG, TEAM_BASES } from "./catalog.js";
import { MAPGEO } from "./mapgeo.js";
import { distToLines } from "./mapterrain.js";
import { ROAD_WIDTH, chaikin } from "./maproads.js";
import { structMat } from "./structTex.js";

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const mixTo = (o, r, g, b, t) => { o[0] += (r - o[0]) * t; o[1] += (g - o[1]) * t; o[2] += (b - o[2]) * t; };
const hash2 = (ix, iz, seed) => { const n = Math.sin(ix * 73.17 + iz * 191.31 + seed * 13.7) * 43758.5453; return n - Math.floor(n); };

// ---------------------------------------------------------------- land cover
/** tree / forest density 0..1 at a point (shared by the albedo texture and the streamed trees) */
export function forestDensity(id, x, z, h, slope, sd, wl, dRiver) {
  if (wl !== null && h <= wl + 1.2) return 0;
  const f = noise2D(x * 0.0017 + 5.3, z * 0.0017 - 2.1) * 0.62 + noise2D(x * 0.0058 - 1.7, z * 0.0058 + 8.4) * 0.38;
  let d = 0;
  switch (id) {
    case "kursk_fields": d = sm(0.60, 0.72, f); if (dRiver < 260) d = Math.max(d, 0.85 * sm(260, 90, dRiver)); break;
    case "ardennes_hills": d = sm(0.36, 0.52, f) * (0.55 + 0.45 * sm(0.04, 0.2, slope)) + sm(0.05, 0.3, slope) * 0.5; d = Math.min(1, d); break;
    case "normandy_coast": d = sm(0.64, 0.78, f) * sm(80, 220, sd); break;
    case "norway_fjords": d = sm(0.30, 0.52, f) * sm(480, 240, h) * sm(10, 60, sd) * (1 - 0.6 * sm(0.7, 1.4, slope)); break;
    case "midway_atoll": d = sm(0.50, 0.66, f) * sm(25, 120, sd); break;
    case "guadalcanal_peaks": d = sm(0.20, 0.36, f) * sm(760, 480, h) * sm(25, 120, sd) * (1 - 0.5 * sm(0.8, 1.5, slope)); break;
    case "el_alamein": d = 0; break;
    case "kasserine_pass": d = sm(0.78, 0.9, f) * 0.35 * sm(0.3, 0.1, slope); break;
    case "karelia_tundra": d = sm(0.30, 0.44, f) * sm(10, 70, sd); break;
    case "narvik_arctic": d = sm(0.34, 0.5, f) * sm(300, 130, h) * sm(20, 90, sd) * (1 - 0.7 * sm(0.5, 1.2, slope)); break;
    default: d = sm(0.55, 0.7, f);
  }
  return d;
}

const PLOT = {
  kursk_fields: [270, 210, 0.92, 0.39, 0.72, 9],
  ardennes_hills: [190, 150, 0.8, 0.6, 0.62, 6],
  normandy_coast: [120, 92, 0.97, 0.24, 0.8, 5]
};

// ---------------------------------------------------------------- albedo canvas
const SURF_CACHE = new Map();
export function buildSurfaceCanvas(build, m, res = 1536, places = []) {
  const key = m.id + "|" + res;
  if (SURF_CACHE.has(key)) return SURF_CACHE.get(key);
  const { h, sd, dRiver, dim, half, step } = build;
  const full = half * 2, id = m.id, seed = m.seed || 11.3;
  const hasWater = m.waterLevel !== null && m.waterLevel !== undefined, wl = hasWater ? m.waterLevel : -9999;
  const canvas = document.createElement("canvas"); canvas.width = res; canvas.height = res;
  const ctx = canvas.getContext("2d"), img = ctx.createImageData(res, res), data = img.data;
  const rgb = [0, 0, 0], tmp = [0, 0, 0];
  const plot = PLOT[id];
  const towns = places.filter((p) => p.pop > 4000).map((p) => ({ x: p.x, z: p.z, r: 140 + Math.sqrt(p.pop) * 2.6 }));
  const biome = m.biome, texW = full / res;

  for (let py = 0; py < res; py++) {
    const wz = -half + ((py + 0.5) / res) * full;
    const gz = (wz + half) / step, jz = Math.min(dim - 2, gz | 0), tz = gz - jz;
    for (let px = 0; px < res; px++) {
      const wx = -half + ((px + 0.5) / res) * full;
      const gx = (wx + half) / step, ix = Math.min(dim - 2, gx | 0), tx = gx - ix;
      const o = jz * dim + ix;
      const hh = (h[o] * (1 - tx) + h[o + 1] * tx) * (1 - tz) + (h[o + dim] * (1 - tx) + h[o + dim + 1] * tx) * tz;
      let s0 = 1e5, rd = 1e5;
      if (sd) { s0 = (sd[o] * (1 - tx) + sd[o + 1] * tx) * (1 - tz) + (sd[o + dim] * (1 - tx) + sd[o + dim + 1] * tx) * tz; }
      if (dRiver) rd = Math.min(dRiver[o], dRiver[o + 1], dRiver[o + dim], dRiver[o + dim + 1]);
      const ic = Math.max(1, Math.min(dim - 2, ix + (tx > 0.5 ? 1 : 0))), jc = Math.max(1, Math.min(dim - 2, jz + (tz > 0.5 ? 1 : 0)));
      const q = jc * dim + ic;
      const slope = Math.hypot(h[q + 1] - h[q - 1], h[q + dim] - h[q - dim]) / (2 * step);
      const nP = noise2D(wx * 0.0022 - seed, wz * 0.0022 + seed);
      const nM = noise2D(wx * 0.0085 + seed, wz * 0.0085 - seed);
      const nF = noise2D(wx * 0.021 + 3.1, wz * 0.021 - 7.7);       // forest speckle (~50 m)
      const under = hasWater && hh <= wl + 0.1;
      const forest = (!under) ? forestDensity(id, wx, wz, hh, slope, s0, hasWater ? wl : null, rd) : 0;

      if (under) {
        const depth = wl - hh;
        // sea floor seen through the water plane
        if (biome === "arctic") lerpC(rgb, 176, 204, 222, 212, 228, 238, nM);
        else if (biome === "ocean") lerpC(rgb, 214, 202, 152, 188, 176, 128, nM);
        else if (m.mountainous) lerpC(rgb, 98, 102, 106, 128, 122, 110, nM);
        else if (biome === "desert") lerpC(rgb, 222, 206, 160, 196, 180, 132, nM);
        else lerpC(rgb, 198, 182, 134, 168, 152, 108, nM);
        const dk = sm(0.0, 5.0, depth);
        mixTo(rgb, 20, 78, 108, dk * 0.82);
      } else {
        if (s0 < 0.5) s0 = 0.5 + Math.max(0, hh - wl) * 6;      // artificial land (pads in the open sea): treat the pad as a sandy island
        const beachW = biome === "ocean" ? 60 : m.mountainous ? 14 : 70;
        switch (biome) {
          case "fields": {
            const pl = plot || PLOT.kursk_fields;
            const farmOK = slope < 0.1 && hh < (id === "ardennes_hills" ? 135 : 70) && forest < 0.5;
            if (farmOK) {
              // 4 sub-samples per texel: the rotated plot grid would otherwise show saw-tooth edges
              let ar = 0, ag = 0, ab = 0, nf = 0;
              for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
                const sxw = wx + (sx - 0.5) * texW * 0.5, szw = wz + (sy - 0.5) * texW * 0.5;
                const f = plotColor(sxw, szw, pl, seed, tmp);
                if (f) { ar += tmp[0]; ag += tmp[1]; ab += tmp[2]; nf++; }
              }
              lerpC(rgb, 62, 102, 54, 110, 134, 68, nP);
              if (nf > 0) { const w = nf / 4; rgb[0] = rgb[0] * (1 - w) + (ar / nf) * w; rgb[1] = rgb[1] * (1 - w) + (ag / nf) * w; rgb[2] = rgb[2] * (1 - w) + (ab / nf) * w; }
            } else lerpC(rgb, 62, 102, 54, 110, 134, 68, nP);
            if (forest > 0.04) mixTo(rgb, 34 + nF * 16, 64 + nF * 22, 34 + nF * 8, Math.min(1, forest * 1.3));
            if (hh > 150) mixTo(rgb, 118, 120, 116, sm(150, 215, hh) * 0.8);
            if (slope > 0.32) mixTo(rgb, 112, 106, 96, sm(0.32, 0.7, slope) * 0.85);
            if (rd < 28) mixTo(rgb, 84, 104, 80, 0.5);
            break;
          }
          case "coast": {
            if (m.mountainous) {   // Norway: bare rock, moss, forest in the lowlands, snow high up
              lerpC(rgb, 96, 100, 98, 128, 124, 112, nP);
              mixTo(rgb, 74, 96, 60, sm(0.35, 0.6, nP) * sm(500, 200, hh) * 0.75);
              if (forest > 0.04) mixTo(rgb, 32 + nF * 12, 58 + nF * 16, 38 + nF * 8, Math.min(1, forest * 1.35));
              mixTo(rgb, 236, 240, 246, sm(560, 760, hh + (nP - 0.5) * 120) * (0.75 + 0.25 * nM) * (1 - sm(0.8, 1.5, slope) * 0.55));
              if (slope > 0.55) mixTo(rgb, 86, 88, 90, sm(0.55, 1.1, slope) * 0.8);
              if (s0 < beachW) mixTo(rgb, 92, 94, 96, 0.9 * (1 - s0 / beachW));
            } else {               // Normandy: bocage fields, hedgerows, beaches, chalk bluffs
              const pl = PLOT.normandy_coast;
              const rx = wx * pl[2] + wz * pl[3], rz = -wx * pl[3] + wz * pl[2];
              const cx = Math.floor(rx / pl[0]), cz = Math.floor(rz / pl[1]);
              const fx = ((rx % pl[0]) + pl[0]) % pl[0], fz = ((rz % pl[1]) + pl[1]) % pl[1];
              const hedge = fx < 4 || fx > pl[0] - 4 || fz < 4 || fz > pl[1] - 4;
              const pv = hash2(cx, cz, seed);
              if (pv < 0.22) setC(rgb, 168, 150, 80); else if (pv < 0.5) setC(rgb, 92, 132, 66); else if (pv < 0.74) setC(rgb, 116, 98, 66); else setC(rgb, 70, 108, 58);
              rgb[0] += (nM - 0.5) * 16; rgb[1] += (nM - 0.5) * 16;
              if (hedge && slope < 0.5) mixTo(rgb, 40, 70, 36, 0.8);
              if (forest > 0.04) mixTo(rgb, 38 + nF * 14, 70 + nF * 18, 38, Math.min(1, forest * 1.2));
              if (slope > 0.3) mixTo(rgb, 176, 168, 148, sm(0.3, 0.7, slope) * 0.85);   // chalk / clay bluffs
            }
            break;
          }
          case "ocean": {
            if (m.mountainous) {   // Guadalcanal
              const plain = sm(0.1, 0.04, slope) * sm(3000, 800, s0) * (1 - forest);
              lerpC(rgb, 40, 92, 44, 70, 118, 52, nP);
              mixTo(rgb, 158, 152, 76, plain * 0.8 * sm(0.45, 0.3, nP + 0.1));
              if (forest > 0.04) mixTo(rgb, 22 + nF * 10, 62 + nF * 20, 30 + nF * 6, Math.min(1, forest * 1.4));
              mixTo(rgb, 96, 100, 84, sm(700, 1050, hh) * 0.6);
              if (slope > 0.6) mixTo(rgb, 90, 84, 72, sm(0.6, 1.2, slope) * 0.6);
            } else {               // Midway
              lerpC(rgb, 218, 206, 160, 196, 182, 132, nM);
              mixTo(rgb, 86, 120, 66, sm(30, 160, s0) * (0.45 + 0.4 * nP));
              if (forest > 0.04) mixTo(rgb, 52, 96, 48, Math.min(1, forest));
            }
            break;
          }
          case "desert": {
            if (m.mountainous) {   // Kasserine
              const stripe = Math.sin(hh * 0.45 + nP * 6) * 0.5 + 0.5;
              lerpC(rgb, 206, 176, 122, 222, 196, 142, nP);
              if (hh > 40) { mixTo(rgb, 168 - stripe * 22, 112 - stripe * 12, 78, sm(40, 90, hh) * 0.95); }
              if (hh > 200) mixTo(rgb, 138, 100, 76, sm(200, 330, hh) * 0.85);
              if (slope > 0.5) mixTo(rgb, 120, 92, 72, sm(0.5, 1.0, slope) * 0.8);
              if (hh < 40 && nP > 0.62) mixTo(rgb, 150, 148, 96, 0.35);       // dry scrub
              if (forest > 0.04) mixTo(rgb, 90 + nF * 18, 98 + nF * 12, 58, forest);
            } else {               // El Alamein: sand, limestone, salt pans, white coastal sand
              lerpC(rgb, 214, 184, 128, 230, 204, 150, nP);
              rgb[0] += Math.sin(wx * 0.011 + wz * 0.006 + nP * 5) * 8; rgb[1] += Math.sin(wx * 0.011 + wz * 0.006 + nP * 5) * 6;
              mixTo(rgb, 184, 168, 132, sm(30, 52, hh) * 0.6);
              if (hh < 15 && nP < 0.4) mixTo(rgb, 228, 220, 196, 0.7);        // sabkha / salt pans
              if (slope > 0.22) mixTo(rgb, 176, 150, 116, sm(0.22, 0.5, slope) * 0.8);
              if (hasWater && s0 < 260) mixTo(rgb, 238, 228, 196, 0.8 * (1 - s0 / 260));
            }
            break;
          }
          default: {               // arctic
            lerpC(rgb, 232, 238, 246, 244, 247, 251, nP);
            if (forest > 0.04) mixTo(rgb, 38 + nF * 12, 56 + nF * 14, 52 + nF * 8, Math.min(1, forest * 1.25) * 0.92);
            if (m.mountainous) {
              if (slope > 0.5) mixTo(rgb, 84, 88, 96, sm(0.5, 1.0, slope) * 0.85);
              mixTo(rgb, 222, 234, 246, sm(500, 800, hh) * 0.4);
            } else {
              if (slope > 0.2) mixTo(rgb, 96, 100, 100, sm(0.2, 0.45, slope) * 0.6);
              if (nP < 0.3 && hh < 25) mixTo(rgb, 150, 158, 150, 0.35);       // bare bog / lichen
            }
            if (hasWater && s0 < 120) mixTo(rgb, 200, 220, 236, 0.5 * (1 - s0 / 120));    // shore ice
          }
        }
        // beach / shore band (sand, or ice) right at the real coastline
        if (hasWater && s0 < beachW && biome !== "arctic" && !(biome === "coast" && m.mountainous) && !(biome === "desert" && m.mountainous)) {
          const sandMain = biome === "ocean" ? [226, 212, 164] : biome === "desert" ? [238, 226, 190] : [208, 192, 142];
          const t = 1 - sm(beachW * 0.55, beachW, s0);
          mixTo(rgb, sandMain[0] + (nM - 0.5) * 18, sandMain[1] + (nM - 0.5) * 16, sandMain[2] + (nM - 0.5) * 14, t);
        }
        if (hasWater && s0 < 5) { const t = Math.max(0, Math.min(1, 1 - s0 / 5)); rgb[0] *= 1 - 0.18 * t; rgb[1] *= 1 - 0.18 * t; rgb[2] *= 1 - 0.14 * t; }   // wet sand
        // river banks
        if (rd < 40) { const t = 1 - sm(14, 40, rd); mixTo(rgb, biome === "arctic" ? 150 : 112, biome === "arctic" ? 160 : 110, biome === "arctic" ? 160 : 84, t * 0.55); }
        // towns
        for (let k = 0; k < towns.length; k++) {
          const T = towns[k], d = Math.hypot(wx - T.x, wz - T.z);
          if (d < T.r) { const t = (1 - sm(T.r * 0.55, T.r, d)) * (0.55 + 0.45 * nM); mixTo(rgb, 142 + nM * 20, 134 + nM * 18, 120 + nM * 14, t); }
        }
      }
      const grain = (nM - 0.5) * 12;
      const idx = (py * res + px) * 4;
      data[idx] = clamp255(rgb[0] + grain); data[idx + 1] = clamp255(rgb[1] + grain); data[idx + 2] = clamp255(rgb[2] + grain); data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  SURF_CACHE.set(key, canvas);
  return canvas;
}
/** colour of the crop plot under a point (rotated grid); returns false when this plot is left as meadow */
function plotColor(wx, wz, pl, seed, o) {
  const rx = wx * pl[2] + wz * pl[3], rz = -wx * pl[3] + wz * pl[2];
  const cx = Math.floor(rx / pl[0]), cz = Math.floor(rz / pl[1]);
  const fx = ((rx % pl[0]) + pl[0]) % pl[0], fz = ((rz % pl[1]) + pl[1]) % pl[1];
  const border = fx < pl[5] || fx > pl[0] - pl[5] || fz < pl[5] || fz > pl[1] - pl[5];
  const pv = hash2(cx, cz, seed);
  if (pv >= pl[4]) return false;
  const furrow = (Math.sin((pv < 0.36 ? fx : fz) * 0.42) * 0.5 + 0.5) * 14 - 7;
  if (pv < 0.17) setC(o, 178 + furrow, 154 + furrow * 0.8, 74);
  else if (pv < 0.31) setC(o, 112 + furrow * 0.7, 86 + furrow * 0.6, 58);
  else if (pv < 0.48) setC(o, 104 + furrow * 0.6, 146 + furrow * 0.7, 66);
  else if (pv < 0.62) setC(o, 66 + furrow * 0.5, 114 + furrow * 0.7, 56);
  else setC(o, 142 + furrow * 0.6, 138 + furrow * 0.6, 76);
  if (border) { o[0] *= 0.68; o[1] *= 0.76; o[2] *= 0.68; }
  return true;
}
function setC(o, r, g, b) { o[0] = r; o[1] = g; o[2] = b; }
function lerpC(o, r0, g0, b0, r1, g1, b1, t) { o[0] = r0 + (r1 - r0) * t; o[1] = g0 + (g1 - g0) * t; o[2] = b0 + (b1 - b0) * t; }

// ---------------------------------------------------------------- chunked LOD terrain
export function createChunkedTerrain(build, material, { lodK = 1 } = {}) {
  const { h, dim, step, half, segs } = build;
  const CH = 64, nC = segs / CH, full = half * 2;
  const group = new THREE.Group();
  const chunks = [];
  const LOD_N = 4;
  const cache = new Map();        // key -> geometry (only the currently used one per chunk is kept alive)

  function makeGeo(cx, cz, lod) {
    const st = 1 << lod, n = CH / st, vc = (n + 1) * (n + 1), skirt = 4 * (n + 1);
    const pos = new Float32Array((vc + skirt) * 3), nor = new Float32Array((vc + skirt) * 3), uv = new Float32Array((vc + skirt) * 2);
    const gi0 = cx * CH, gj0 = cz * CH, cell = step * st, drop = 14 + cell * 0.55;
    let v = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++, v++) {
      const gi = gi0 + i * st, gj = gj0 + j * st;
      const y = h[gj * dim + gi];
      const hx = h[gj * dim + Math.min(segs, gi + st)] - h[gj * dim + Math.max(0, gi - st)];
      const hz = h[Math.min(segs, gj + st) * dim + gi] - h[Math.max(0, gj - st) * dim + gi];
      const dx = (Math.min(segs, gi + st) - Math.max(0, gi - st)) * step, dz = (Math.min(segs, gj + st) - Math.max(0, gj - st)) * step;
      let nx = -hx / dx, nz = -hz / dz; const il = 1 / Math.hypot(nx, 1, nz); nx *= il; nz *= il;
      const x = -half + gi * step, z = -half + gj * step;
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3] = nx; nor[v * 3 + 1] = il; nor[v * 3 + 2] = nz;
      uv[v * 2] = (x + half) / full; uv[v * 2 + 1] = 1 - (z + half) / full;
    }
    const idx = [];
    const vi = (i, j) => j * (n + 1) + i;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = vi(i, j), b = vi(i + 1, j), c = vi(i, j + 1), d = vi(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    // skirts: duplicate the border vertices lower down and stitch (hides LOD cracks)
    let s = vc;
    const edge = (list) => {
      const base = s;
      for (const src of list) { pos[s * 3] = pos[src * 3]; pos[s * 3 + 1] = pos[src * 3 + 1] - drop; pos[s * 3 + 2] = pos[src * 3 + 2]; nor[s * 3] = nor[src * 3]; nor[s * 3 + 1] = nor[src * 3 + 1]; nor[s * 3 + 2] = nor[src * 3 + 2]; uv[s * 2] = uv[src * 2]; uv[s * 2 + 1] = uv[src * 2 + 1]; s++; }
      for (let k = 0; k < list.length - 1; k++) { idx.push(list[k], base + k, list[k + 1], list[k + 1], base + k, base + k + 1); idx.push(list[k], list[k + 1], base + k, list[k + 1], base + k + 1, base + k); }
    };
    const top = [], bot = [], lef = [], rig = [];
    for (let i = 0; i <= n; i++) { top.push(vi(i, 0)); bot.push(vi(i, n)); }
    for (let j = 0; j <= n; j++) { lef.push(vi(0, j)); rig.push(vi(n, j)); }
    edge(top); edge(bot); edge(lef); edge(rig);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    geo.computeBoundingSphere();
    return geo;
  }

  for (let cz = 0; cz < nC; cz++) for (let cx = 0; cx < nC; cx++) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = true; mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    const wx = -half + (cx + 0.5) * CH * step, wz = -half + (cz + 0.5) * CH * step;
    chunks.push({ cx, cz, mesh, lod: -1, wx, wz });
    group.add(mesh);
  }
  const T = [1500, 3600, 8000];
  let lastX = 1e9, lastZ = 1e9, acc = 99;
  function lodFor(d, cur) {
    const hy = cur >= 0 ? 1.08 : 1;       // hysteresis
    for (let k = 0; k < 3; k++) {
      const t = T[k] * lodK * (cur === k ? hy : cur > k ? 0.94 : 1);
      if (d < t) return k;
    }
    return 3;
  }
  function update(camPos, dt, force = false) {
    acc += dt;
    if (!force && acc < 0.3 && Math.abs(camPos.x - lastX) < 120 && Math.abs(camPos.z - lastZ) < 120) return;
    acc = 0; lastX = camPos.x; lastZ = camPos.z;
    let budget = force ? 9999 : 7;
    // nearest chunks first
    const order = chunks.map((c) => ({ c, d: Math.hypot(camPos.x - c.wx, camPos.z - c.wz) - CH * step * 0.5 })).sort((a, b) => a.d - b.d);
    for (const { c, d } of order) {
      const want = lodFor(Math.max(0, d), c.lod);
      if (want === c.lod) continue;
      if (budget-- <= 0) { acc = 99; break; }
      const old = c.mesh.geometry;
      const geo = makeGeo(c.cx, c.cz, want);
      c.mesh.geometry = geo; c.lod = want; c.mesh.visible = true;
      if (old && old.attributes.position) old.dispose();
    }
  }
  return { group, update, dispose() { for (const c of chunks) c.mesh.geometry.dispose(); } };
}

// ---------------------------------------------------------------- road / rail / river ribbons
function roadTexture(kind, biome) {
  const W = 128, Hh = 128;
  const c = document.createElement("canvas"); c.width = W; c.height = Hh;
  const g = c.getContext("2d");
  const arctic = biome === "arctic", desert = biome === "desert";
  g.clearRect(0, 0, W, Hh);
  const grain = (base, amp) => { for (let i = 0; i < 520; i++) { const v = Math.random() * amp - amp / 2; g.fillStyle = `rgba(${base + v},${base + v},${base + v},0.22)`; g.fillRect(Math.random() * W, Math.random() * Hh, 2, 2); } };
  if (kind === "rail") {
    g.fillStyle = "rgba(120,112,98,0.96)"; g.fillRect(W * 0.12, 0, W * 0.76, Hh);
    g.fillStyle = "rgba(84,70,56,0.95)"; for (let y = 4; y < Hh; y += 16) g.fillRect(W * 0.16, y, W * 0.68, 5);   // sleepers
    g.fillStyle = "rgba(48,50,54,1)"; g.fillRect(W * 0.34, 0, 5, Hh); g.fillRect(W * 0.62, 0, 5, Hh);
    g.fillStyle = "rgba(170,172,176,0.8)"; g.fillRect(W * 0.34, 0, 1.6, Hh); g.fillRect(W * 0.62, 0, 1.6, Hh);
  } else if (kind === 0 || kind === 1) {
    const col = arctic ? [96, 94, 92] : desert ? [176, 148, 104] : [150, 128, 96];
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},0)`); gr.addColorStop(0.14, `rgba(${col[0]},${col[1]},${col[2]},0.92)`); gr.addColorStop(0.86, `rgba(${col[0]},${col[1]},${col[2]},0.92)`); gr.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
    g.fillStyle = "rgba(0,0,0,0.16)"; g.fillRect(W * 0.3, 0, 9, Hh); g.fillRect(W * 0.62, 0, 9, Hh);      // wheel ruts
    if (arctic) { g.fillStyle = "rgba(246,249,252,0.92)"; g.fillRect(0, 0, W * 0.08, Hh); g.fillRect(W * 0.92, 0, W * 0.08, Hh); }
    grain(col[0], 40);
  } else {
    // asphalt: soft shoulder, tarmac, edge lines, dashed centre line
    const sh = arctic ? [236, 240, 246] : desert ? [196, 170, 126] : [128, 118, 96];
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, `rgba(${sh[0]},${sh[1]},${sh[2]},0)`); gr.addColorStop(0.07, `rgba(${sh[0]},${sh[1]},${sh[2]},0.85)`); gr.addColorStop(0.16, `rgba(${sh[0]},${sh[1]},${sh[2]},0.9)`);
    gr.addColorStop(0.17, "rgba(66,68,72,1)"); gr.addColorStop(0.83, "rgba(66,68,72,1)"); gr.addColorStop(0.84, `rgba(${sh[0]},${sh[1]},${sh[2]},0.9)`); gr.addColorStop(0.93, `rgba(${sh[0]},${sh[1]},${sh[2]},0.85)`); gr.addColorStop(1, `rgba(${sh[0]},${sh[1]},${sh[2]},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
    grain(70, 30);
    g.fillStyle = "rgba(236,236,226,0.85)"; g.fillRect(W * 0.2, 0, 3, Hh); g.fillRect(W * 0.8 - 3, 0, 3, Hh);
    g.fillStyle = kind === 3 ? "rgba(246,236,150,0.95)" : "rgba(236,236,226,0.9)";
    for (let y = 0; y < Hh; y += 64) g.fillRect(W * 0.5 - 2, y, 4, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapT = THREE.RepeatWrapping; tex.wrapS = THREE.ClampToEdgeWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
function riverTexture() {
  const W = 64, Hh = 8, c = document.createElement("canvas"); c.width = W; c.height = Hh;
  const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.16, "rgba(255,255,255,0.78)"); gr.addColorStop(0.3, "rgba(255,255,255,1)"); gr.addColorStop(0.7, "rgba(255,255,255,1)"); gr.addColorStop(0.84, "rgba(255,255,255,0.78)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
  const tex = new THREE.CanvasTexture(c); tex.wrapS = THREE.ClampToEdgeWrapping; tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

// resample a polyline to ~spacing metres, return flat [x,z,...] and cumulative length
function resample(p, spacing) {
  const out = [p[0], p[1]];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / spacing));
    for (let k = 1; k <= n; k++) out.push(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n);
  }
  return out;
}

/** roads: [{k,w,p,real}] ; sampleH(x,z) terrain height ; dRiverAt(x,z) metres to the nearest river or 1e9 */
export function createRibbons(roads, rivers, sampleH, dRiverAt, m, { waterMat = null, half = HA_CONFIG.mapHalfSize } = {}) {
  const group = new THREE.Group(), disposables = [];
  const kinds = [3, 2, 1, 0, "rail"];
  function ribbon(pts, width, lift, bridge) {
    const q = resample(pts, 18), n = q.length / 2;
    if (n < 2) return null;
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) ys[i] = sampleH(q[i * 2], q[i * 2 + 1]);
    if (bridge) {
      // flat decks over river valleys: take the bank height around the crossing and smooth it
      const over = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (dRiverAt(q[i * 2], q[i * 2 + 1]) < width * 0.5 + 38) over[i] = 1;
      for (let i = 0; i < n; i++) if (over[i]) {
        let a = i, b = i; while (a > 0 && over[a - 1]) a--; while (b < n - 1 && over[b + 1]) b++;
        const ya = ys[Math.max(0, a - 2)], yb = ys[Math.min(n - 1, b + 2)];
        for (let k = a; k <= b; k++) ys[k] = ya + (yb - ya) * ((k - a + 1) / (b - a + 2)) + 0.6;
        i = b;
      }
    }
    const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), side = new Float32Array(n * 2 * 2), idx = [];
    let s = 0;
    for (let i = 0; i < n; i++) {
      const x = q[i * 2], z = q[i * 2 + 1];
      const ax = q[Math.min(n - 1, i + 1) * 2] - q[Math.max(0, i - 1) * 2], az = q[Math.min(n - 1, i + 1) * 2 + 1] - q[Math.max(0, i - 1) * 2 + 1];
      const l = Math.hypot(ax, az) || 1, nx = -az / l, nz = ax / l, hw = width * 0.5;
      side.set([nx, nz, -nx, -nz], i * 4);
      if (i > 0) s += Math.hypot(x - q[i * 2 - 2], z - q[i * 2 - 1]);
      pos.set([x + nx * hw, ys[i] + lift, z + nz * hw, x - nx * hw, ys[i] + lift, z - nz * hw], i * 6);
      uv.set([0, s / (width * 3.2), 1, s / (width * 3.2)], i * 4);
      if (i < n - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    return { pos, uv, idx, side };
  }
  function merge(list) {
    let vc = 0, ic = 0; for (const r of list) { vc += r.pos.length / 3; ic += r.idx.length; }
    const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2), sideA = new Float32Array(vc * 2), idx = new Uint32Array(ic);
    let vo = 0, io = 0;
    for (const r of list) { pos.set(r.pos, vo * 3); uv.set(r.uv, vo * 2); if (r.side) sideA.set(r.side, vo * 2); for (let i = 0; i < r.idx.length; i++) idx[io + i] = r.idx[i] + vo; vo += r.pos.length / 3; io += r.idx.length; }
    for (let i = 0; i < vc; i++) nor[i * 3 + 1] = 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("aSide", new THREE.BufferAttribute(sideA, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
    return g;
  }
  const liftPatch = (mat, widen) => {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
      if (prev) prev(sh);
      // terrain far away is drawn at a coarser LOD: lift the ribbon with distance so it never sinks into it, and widen it a little
      // so that roads stay readable from altitude (a 10 m road would be < 1 px wide at 8 km)
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aSide;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat rbD = distance(cameraPosition, transformed);\ntransformed.y += min(15.0, 0.28 + rbD * 0.0017);\ntransformed.xz += aSide * min(" + widen.toFixed(1) + ", rbD * 0.0009);");
    };
    mat.customProgramCacheKey = () => "haRibbon" + widen + (prev ? "W" : "");
  };
  for (const kind of kinds) {
    const list = [];
    for (const r of roads) if (r.k === kind) { const rb = ribbon(r.p, r.w * (kind === "rail" ? 1.15 : 1.25), 0.32, true); if (rb) list.push(rb); }
    if (!list.length) continue;
    const geo = merge(list), tex = roadTexture(kind, m.biome);
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    liftPatch(mat, kind === "rail" ? 3.0 : kind === 3 ? 9.0 : kind === 2 ? 7.0 : 5.0);
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 2; mesh.frustumCulled = false;
    group.add(mesh); disposables.push(geo, tex, mat);
  }
  if (rivers && rivers.length) {
    const list = [];
    for (const r of rivers) {
      const p = chaikin(r, 2), q = resample(p, 20), n = q.length / 2;
      // water surface: smoothed channel height (the channel is carved into the terrain)
      const raw = new Float32Array(n); for (let i = 0; i < n; i++) raw[i] = sampleH(q[i * 2], q[i * 2 + 1]);
      const sm2 = new Float32Array(n);
      for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = -6; k <= 6; k++) { const j = Math.max(0, Math.min(n - 1, i + k)); a += raw[j]; c++; } sm2[i] = a / c; }
      const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
      const hw = 27;
      let s = 0;
      for (let i = 0; i < n; i++) {
        const x = q[i * 2], z = q[i * 2 + 1];
        const ax = q[Math.min(n - 1, i + 1) * 2] - q[Math.max(0, i - 1) * 2], az = q[Math.min(n - 1, i + 1) * 2 + 1] - q[Math.max(0, i - 1) * 2 + 1];
        const l = Math.hypot(ax, az) || 1, nx = -az / l, nz = ax / l;
        const y = Math.min(raw[i], sm2[i]) + 1.2;
        if (i > 0) s += Math.hypot(x - q[i * 2 - 2], z - q[i * 2 - 1]);
        pos.set([x + nx * hw, y, z + nz * hw, x - nx * hw, y, z - nz * hw], i * 6); uv.set([0, s / 60, 1, s / 60], i * 4);
        if (i < n - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      list.push({ pos, uv, idx, side: new Float32Array(n * 4) });
    }
    const geo = merge(list), tex = riverTexture();
    const mat = waterMat || new THREE.MeshPhongMaterial({ color: m.waterColor || 0x1d4ed8, specular: 0xbae6fd, shininess: 70, transparent: true, opacity: 0.86 });
    mat.map = tex; mat.transparent = true; mat.depthWrite = false; mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -4;
    liftPatch(mat, 2.0);
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 1; mesh.frustumCulled = false;
    group.add(mesh); disposables.push(geo, tex, mat);
  }
  return { group, dispose() { for (const d of disposables) if (d && d.dispose) d.dispose(); } };
}

// ---------------------------------------------------------------- trees streamed around the camera
// Procedural tree atlas (bark / broadleaf foliage / conifer needles / palm frond cut-out), built once per map biome.
const ATLAS = new Map();
function rnd32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function treeAtlas(kind, tint) {
  const key = kind + tint;
  if (ATLAS.has(key)) return ATLAS.get(key);
  const S = 512, H = S / 2, cv = document.createElement("canvas"); cv.width = cv.height = S;
  const g = cv.getContext("2d"), R = rnd32(0xA11A5 ^ kind.length * 977);
  const rgba = (r, gg, b, a = 1) => `rgba(${r | 0},${gg | 0},${b | 0},${a})`;
  const fol = kind === "conifer" ? [100, 160, 112] : kind === "palm" ? [112, 186, 78] : [134, 180, 86];
  // [0,0] bark: vertical furrows
  g.fillStyle = rgba(86, 66, 48); g.fillRect(0, 0, H, H);
  for (let i = 0; i < 260; i++) { const x = R() * H, w = 1 + R() * 3, l = 20 + R() * 90, y = R() * H; const v = 40 + R() * 70; g.fillStyle = rgba(v * 0.95, v * 0.72, v * 0.5, 0.55); g.fillRect(x, y, w, l); }
  for (let i = 0; i < 90; i++) { g.fillStyle = rgba(150, 126, 100, 0.25); g.fillRect(R() * H, R() * H, 2, 6 + R() * 18); }
  // [1,0] broadleaf foliage: overlapping leaf clusters, light on top of dark
  g.fillStyle = rgba(fol[0] * 0.72, fol[1] * 0.72, fol[2] * 0.72); g.fillRect(H, 0, H, H);
  for (let i = 0; i < 1500; i++) {
    const x = H + R() * H, y = R() * H, r = 3 + R() * 9, l = 0.55 + R() * 0.85;
    g.fillStyle = rgba(fol[0] * l * 1.08, fol[1] * l * 1.12, fol[2] * l * 0.9, 0.55 + R() * 0.4);
    g.beginPath(); g.ellipse(x, y, r, r * (0.6 + R() * 0.5), R() * 3, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = rgba(20, 38, 20, 0.30); g.beginPath(); g.arc(H + R() * H, R() * H, 2 + R() * 4, 0, 6.3); g.fill(); }
  // [0,1] conifer: horizontal drooping boughs and needle streaks
  g.fillStyle = rgba(58, 102, 72); g.fillRect(0, H, H, H);
  for (let i = 0; i < 900; i++) {
    const x = R() * H, y = H + R() * H, l = 10 + R() * 26, a = (R() - 0.5) * 1.1 + 1.45, v = 0.5 + R() * 0.9;
    g.strokeStyle = rgba(62 * v, 118 * v, 82 * v, 0.7); g.lineWidth = 1 + R() * 2.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  for (let i = 0; i < 120; i++) { g.fillStyle = rgba(120, 150, 120, 0.12); g.fillRect(R() * H, H + R() * H, 6 + R() * 14, 1.5); }
  // [1,1] palm frond (transparent background): rachis + leaflets
  g.clearRect(H, H, H, H);
  {   // solid leaf blade underneath the leaflets: a frond that is only thin strokes disappears into dots at any distance
    const cy = H + H / 2;
    g.fillStyle = rgba(fol[0] * 0.78, fol[1] * 0.80, fol[2] * 0.7, 1);
    g.beginPath(); g.moveTo(H + 6, cy);
    for (let k = 0; k <= 24; k++) { const t = k / 24, hw = H * 0.40 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.9)) * (1 - t * 0.35) * (0.86 + 0.14 * Math.sin(k * 5.1)); g.lineTo(H + 10 + t * (H - 22), cy - hw); }
    for (let k = 24; k >= 0; k--) { const t = k / 24, hw = H * 0.40 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.9)) * (1 - t * 0.35) * (0.86 + 0.14 * Math.sin(k * 4.3 + 1)); g.lineTo(H + 10 + t * (H - 22), cy + hw); }
    g.closePath(); g.fill();
  }
  g.strokeStyle = rgba(70, 92, 40); g.lineWidth = 5; g.beginPath(); g.moveTo(H + 8, H + H / 2); g.lineTo(S - 10, H + H / 2); g.stroke();
  for (let i = 0; i < 34; i++) {
    const t = i / 33, x = H + 14 + t * (H - 34), len = (1 - Math.abs(t - 0.35) * 0.9) * 108 * (0.7 + R() * 0.3);
    for (const sgn of [-1, 1]) {
      g.strokeStyle = rgba(52 + R() * 36, 118 + R() * 40, 48 + R() * 20, 0.96); g.lineWidth = 4.2 - t * 2.4;
      g.beginPath(); g.moveTo(x, H + H / 2); g.lineTo(x + 18 + t * 8, H + H / 2 + sgn * len); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  ATLAS.set(key, tex);
  return tex;
}
// atlas rectangles (u0,v0,u1,v1), inset against mip bleeding; v is flipped (canvas y down)
const AT = { bark: [0.01, 0.51, 0.49, 0.99], broad: [0.51, 0.51, 0.99, 0.99], conifer: [0.01, 0.01, 0.49, 0.49], frond: [0.52, 0.01, 0.98, 0.49] };

/** tiny indexed-geometry builder (positions / normals / uvs / vertex colours) */
function geoBuilder() {
  const P = [], N = [], U = [], C = [], I = [];
  return {
    P, N, U, C, I,
    v(x, y, z, nx, ny, nz, u, vv, c) { P.push(x, y, z); N.push(nx, ny, nz); U.push(u, vv); C.push(c, c, c); return P.length / 3 - 1; },
    build() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g; }
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
function addTube(B, rect, r0, r1, y0, y1, sides, bend, c0, c1) {
  const ring = []; const base = B.P.length / 3;
  for (let k = 0; k <= 4; k++) {
    const t = k / 4, y = lerp(y0, y1, t), r = lerp(r0, r1, t), bx = bend * t * t;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
      B.v(nx * r + bx, y, nz * r, nx, 0.1, nz, lerp(rect[0], rect[2], i / sides), lerp(rect[1], rect[3], t), lerp(c0, c1, t));
    }
  }
  for (let k = 0; k < 4; k++) for (let i = 0; i < sides; i++) { const a = base + k * (sides + 1) + i, b = a + sides + 1; B.I.push(a, a + 1, b, a + 1, b + 1, b); }
}
function addCone(B, rect, rb, y0, h, sides, rag, seed, cBase, cTop, droop) {
  const R = rnd32(seed), base = B.P.length / 3, apex = B.v(0, y0 + h, 0, 0, 1, 0, (rect[0] + rect[2]) * 0.5, rect[3], cTop);
  const ringIdx = [];
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2, rr = rb * (1 - rag + rag * 2 * R()), nx = Math.cos(a) * h, nz = Math.sin(a) * h, ny = rb, nl = Math.hypot(nx, ny, nz);
    ringIdx.push(B.v(Math.cos(a) * rr, y0 - droop, Math.sin(a) * rr, nx / nl, ny / nl, nz / nl, lerp(rect[0], rect[2], i / sides), rect[1], cBase));
  }
  for (let i = 0; i < sides; i++) B.I.push(apex, ringIdx[i + 1], ringIdx[i]);
  // underside disc
  const c = B.v(0, y0 - droop, 0, 0, -1, 0, (rect[0] + rect[2]) * 0.5, (rect[1] + rect[3]) * 0.5, cBase * 0.6);
  for (let i = 0; i < sides; i++) { const a = ringIdx[i], b = ringIdx[i + 1]; const A = B.v(B.P[a * 3], B.P[a * 3 + 1], B.P[a * 3 + 2], 0, -1, 0, B.U[a * 2], B.U[a * 2 + 1], cBase * 0.6), Bv = B.v(B.P[b * 3], B.P[b * 3 + 1], B.P[b * 3 + 2], 0, -1, 0, B.U[b * 2], B.U[b * 2 + 1], cBase * 0.6); B.I.push(c, A, Bv); }
}
function addBlob(B, rect, cx, cy, cz, rx, ry, rz, detail, seed, cLo, cHi) {
  const R = rnd32(seed), ico = new THREE.IcosahedronGeometry(1, detail), pa = ico.attributes.position, idx = ico.index ? ico.index.array : null, base = B.P.length / 3;
  const off = new Map();
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!off.has(key)) off.set(key, 0.82 + R() * 0.36);
    const k = off.get(key), l = Math.hypot(x, y, z), nx = x / l, ny = y / l, nz = z / l;
    const u = 0.5 + Math.atan2(nz, nx) / (Math.PI * 2), v = 0.5 + ny * 0.5;
    B.v(cx + nx * rx * k, cy + ny * ry * k, cz + nz * rz * k, nx, ny, nz, lerp(rect[0], rect[2], u), lerp(rect[1], rect[3], v), lerp(cLo, cHi, ny * 0.5 + 0.5));
  }
  if (idx) for (let i = 0; i < idx.length; i++) B.I.push(base + idx[i]); else for (let i = 0; i < pa.count; i++) B.I.push(base + i);
  ico.dispose();
}
function addFrond(B, rect, ang, len, wid, rise, droop, y0, c) {
  const segs = 5, base = B.P.length / 3, ca = Math.cos(ang), sa = Math.sin(ang);
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, d = t * len, y = y0 + rise * Math.sin(Math.min(1, t * 1.6) * 1.2) - droop * t * t, w = wid * (1 - t * 0.35) * Math.sin(Math.PI * Math.min(1, 0.25 + t * 0.9));
    const px = ca * d, pz = sa * d;
    for (const sgn of [-1, 1]) B.v(px - sa * w * sgn, y, pz + ca * w * sgn, 0, 1, 0, lerp(rect[0], rect[2], t), sgn > 0 ? rect[1] : rect[3], lerp(c * 0.8, c, t));
  }
  for (let k = 0; k < segs; k++) { const a = base + k * 2; B.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }    // material is DoubleSide: a second, reversed copy z-fights and turns half the frond black
}
function treeGeometry(kind, lod) {
  const B = geoBuilder(), hi = lod === 0;
  if (kind === "conifer") {
    addTube(B, AT.bark, 0.038, 0.02, 0, 0.5, hi ? 6 : 4, 0, 0.75, 0.9);
    const tiers = hi ? 6 : 3;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1 || 1), rb = 0.5 * (1 - f * 0.78) * (hi ? 1 : 1.0), y0 = 0.16 + f * 0.56, h = (hi ? 0.34 : 0.55) * (1 - f * 0.35);
      addCone(B, AT.conifer, rb, y0, h, hi ? 11 : 6, hi ? 0.22 : 0.1, 311 + t * 17, 0.55 + f * 0.25, 1.0, hi ? 0.07 : 0.0);
    }
  } else if (kind === "palm") {
    addTube(B, AT.bark, 0.066, 0.036, 0, 0.84, hi ? 7 : 4, 0.07, 1.25, 1.6);
    const n = hi ? 10 : 6, R = rnd32(77);
    for (let i = 0; i < n; i++) addFrond(B, AT.frond, (i / n) * Math.PI * 2 + R() * 0.4, hi ? 0.78 : 0.72, hi ? 0.24 : 0.32, 0.08 + R() * 0.07, 0.2 + R() * 0.12, 0.84, 1.25);
    if (hi) addBlob(B, AT.bark, 0.07, 0.83, 0, 0.05, 0.04, 0.05, 1, 9, 0.7, 1.0);
  } else {
    addTube(B, AT.bark, 0.055, 0.03, 0, hi ? 0.6 : 0.5, hi ? 7 : 4, 0, 0.75, 0.95);
    if (hi) {
      const R = rnd32(55);
      addBlob(B, AT.broad, 0, 0.62, 0, 0.5, 0.34, 0.5, 2, 21, 0.62, 1.0);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + R(), r = 0.22 + R() * 0.12; addBlob(B, AT.broad, Math.cos(a) * r, 0.58 + R() * 0.2, Math.sin(a) * r, 0.3 + R() * 0.1, 0.24 + R() * 0.08, 0.3 + R() * 0.1, 1, 30 + i, 0.6, 1.0); }
      addBlob(B, AT.broad, 0, 0.82, 0, 0.3, 0.2, 0.3, 1, 61, 0.8, 1.0);
    } else addBlob(B, AT.broad, 0, 0.62, 0, 0.5, 0.38, 0.5, 1, 21, 0.6, 1.0);
  }
  return B.build();
}

export function createForestField(build, m, getH, maxTrees, roadDist, padFn) {
  const group = new THREE.Group();
  const id = m.id, wl = m.waterLevel === undefined ? null : m.waterLevel;
  const conifer = id === "karelia_tundra" || id === "narvik_arctic" || id === "norway_fjords" || id === "ardennes_hills";
  const palm = id === "midway_atoll" || id === "guadalcanal_peaks";
  const kind = conifer ? "conifer" : palm ? "palm" : "broad";
  const tint = id === "kursk_fields" ? 0xe6f2d4 : id === "normandy_coast" ? 0xf0f4e0 : id === "narvik_arctic" ? 0xcfe0e6 : id === "norway_fjords" ? 0xdbeadf : 0xffffff;
  const tex = treeAtlas(kind, "");
  const swayU = { value: 0 };
  const mk = (nearLod) => {
    const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, color: tint, alphaTest: kind === "palm" ? 0.45 : 0, side: kind === "palm" ? THREE.DoubleSide : THREE.FrontSide });
    if (!nearLod && kind === "palm") mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0")); };
    if (nearLod) mat.onBeforeCompile = (sh) => {
      if (kind === "palm") sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));   // fronds are lit from above on both faces (no black underside)
      sh.uniforms.uSway = swayU;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uSway;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
        { float ph = instanceMatrix[3].x * 0.071 + instanceMatrix[3].z * 0.053;
          float k = position.y * position.y * 0.05;
          transformed.x += sin(uSway * 1.6 + ph) * k + sin(uSway * 3.1 + ph * 2.0) * k * 0.35;
          transformed.z += cos(uSway * 1.3 + ph * 1.3) * k * 0.7; }`);
    };
    return mat;
  };
  const geoNear = treeGeometry(kind, 0), geoFar = treeGeometry(kind, 1);
  const matNear = mk(true), matFar = mk(false);
  const near = new THREE.InstancedMesh(geoNear, matNear, maxTrees), far = new THREE.InstancedMesh(geoFar, matFar, maxTrees);
  for (const im of [near, far]) {
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.count = 0;
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxTrees * 3), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    group.add(im);
  }
  const NEAR_R = Math.max(0, Q_TREE_NEAR(maxTrees));
  const CELL = 40, R = Math.round(Math.min(1200, 600 + (maxTrees || 2200) * 0.25));
  const { sd: sdArr, dRiver: rvArr, dim, step, half } = build;
  const sdAt = (x, z) => {
    if (!sdArr) return 1e5;
    const gx = Math.max(0, Math.min(dim - 1.001, (x + half) / step)), gz = Math.max(0, Math.min(dim - 1.001, (z + half) / step)), i = gx | 0, j = gz | 0, tx = gx - i, tz = gz - j, o = j * dim + i;
    return (sdArr[o] * (1 - tx) + sdArr[o + 1] * tx) * (1 - tz) + (sdArr[o + dim] * (1 - tx) + sdArr[o + dim + 1] * tx) * tz;
  };
  const riverAt = (x, z) => (rvArr ? rvArr[Math.max(0, Math.min(dim - 1, Math.round((z + half) / step))) * dim + Math.max(0, Math.min(dim - 1, Math.round((x + half) / step)))] : 1e5);
  let lx = 1e9, lz = 1e9, acc = 99;
  const na = near.instanceMatrix.array, fa = far.instanceMatrix.array, nc = near.instanceColor.array, fc = far.instanceColor.array;
  const nearMax = Math.round(maxTrees * 0.55);
  function update(cam, dt) {
    swayU.value += dt;
    acc += dt;
    if (acc < 0.4 && Math.abs(cam.x - lx) < 60 && Math.abs(cam.z - lz) < 60) return;
    if (cam.y - getH(cam.x, cam.z) > 1100) { near.count = far.count = 0; acc = 0; lx = cam.x; lz = cam.z; return; }
    acc = 0; lx = cam.x; lz = cam.z;
    const i0 = Math.floor((cam.x - R) / CELL), i1 = Math.floor((cam.x + R) / CELL), j0 = Math.floor((cam.z - R) / CELL), j1 = Math.floor((cam.z + R) / CELL);
    let nN = 0, nF = 0;
    for (let j = j0; j <= j1 && nF < maxTrees; j++) for (let i = i0; i <= i1 && nF < maxTrees; i++) {
      const r1 = hash2(i, j, 1.7), r2 = hash2(i, j, 5.9), r3 = hash2(i, j, 9.3), r4 = hash2(i, j, 3.1);
      const x = (i + r1) * CELL, z = (j + r2) * CELL;
      const d = Math.hypot(x - cam.x, z - cam.z);
      if (d > R) continue;
      if (Math.abs(x) > 12100 || Math.abs(z) > 12100) continue;
      const y = getH(x, z);
      const hx = getH(x + 8, z) - getH(x - 8, z), hz = getH(x, z + 8) - getH(x, z - 8), slope = Math.hypot(hx, hz) / 16;
      const dens = forestDensity(id, x, z, y, slope, sdAt(x, z), wl, riverAt(x, z));
      if (dens < 0.05 || r3 > dens * 1.12) continue;
      if (roadDist(x, z) < 20 || (padFn && padFn(x, z))) continue;
      const fade = 1 - sm(R * 0.72, R, d);
      const hgt = (conifer ? 15 + r3 * 12 : palm ? 9 + r3 * 7 : 11 + r3 * 9) * fade * (0.8 + 0.4 * r2);
      if (hgt < 1.2) continue;
      const w = (conifer ? 5 + r1 * 3 : palm ? 7 + r1 * 3 : 8 + r1 * 5) * fade;
      const isNear = d < NEAR_R && nN < nearMax;
      const A = isNear ? na : fa, C = isNear ? nc : fc, n = isNear ? nN : nF;
      const o = n * 16, ang = r4 * 6.2832, cs = Math.cos(ang), sn = Math.sin(ang);
      A[o] = cs * w; A[o + 1] = 0; A[o + 2] = -sn * w; A[o + 3] = 0; A[o + 4] = 0; A[o + 5] = hgt; A[o + 6] = 0; A[o + 7] = 0;
      A[o + 8] = sn * w; A[o + 9] = 0; A[o + 10] = cs * w; A[o + 11] = 0; A[o + 12] = x; A[o + 13] = y - 0.3; A[o + 14] = z; A[o + 15] = 1;
      const br = 1.22 + r2 * 0.5, warm = (r1 - 0.5) * 0.18;
      C[n * 3] = br * (1 + warm); C[n * 3 + 1] = br; C[n * 3 + 2] = br * (1 - warm * 1.4);
      if (isNear) nN++; else nF++;
    }
    near.count = nN; far.count = nF;
    for (const im of [near, far]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
  }
  return { group, update, dispose() { near.dispose(); far.dispose(); geoNear.dispose(); geoFar.dispose(); matNear.dispose(); matFar.dispose(); } };
}
let TREE_NEAR_RADIUS = 260;
export function setTreeNearRadius(v) { TREE_NEAR_RADIUS = v; }
function Q_TREE_NEAR() { return TREE_NEAR_RADIUS; }

// ---------------------------------------------------------------- towns on real populated places
function onAirfield(x, z, pad) {
  for (const rw of [HA_CONFIG.runways.blue, HA_CONFIG.runways.red]) if (rw && Math.abs(x - rw.x) < 150 + pad && Math.abs(z - rw.z) < rw.length * 0.5 + 220 + pad) return true;
  for (const t of ["blue", "red"]) for (const b of TEAM_BASES[t]) if (Math.hypot(x - b.x, z - b.z) < 180 + pad) return true;
  return false;
}
export function createTowns(places, getH, m) {
  const group = new THREE.Group();
  const boxes = [];
  for (const p of places) {
    if (!p.pop || p.pop < 3000) continue;
    const R = 120 + Math.sqrt(p.pop) * 2.2, cnt = Math.min(420, Math.round(Math.sqrt(p.pop) * 1.9));
    for (let i = 0; i < cnt; i++) {
      const a = hash2(i, p.x, 3.3) * 6.283, r = Math.sqrt(hash2(i, p.z, 7.1)) * R;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const gx = Math.round(x / 38) * 38 + (hash2(i, 1, 2) - 0.5) * 6, gz = Math.round(z / 30) * 30 + (hash2(i, 2, 4) - 0.5) * 6;
      const w = 10 + hash2(i, 3, 5) * 12, d = 9 + hash2(i, 4, 6) * 11, hh = 5 + hash2(i, 5, 8) * (r < R * 0.35 ? 22 : 9);
      const y = getH(gx, gz);
      if (m.waterLevel !== null && m.waterLevel !== undefined && y < m.waterLevel + 1.5) continue;
      if (onAirfield(gx, gz, w + 20)) continue;       // no houses on runways, aprons or team bases
      boxes.push([gx, y, gz, w, hh, d, hash2(i, 6, 9)]);
    }
  }
  if (!boxes.length) return { group, dispose() {} };
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = structMat("house", "tiles", 0xffffff, { far: 1100 });          // plastered walls with windows, tiled roofs (world-space mapped)
  const im = new THREE.InstancedMesh(geo, mat, boxes.length);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const pal = m.biome === "arctic" ? [0xb8bec6, 0x9aa0aa, 0xc9b9a6] : m.biome === "desert" ? [0xd8c29a, 0xc9b088, 0xe2d2b0] : [0xcfc3b0, 0xb8a58c, 0xa89684, 0xd6d0c4];
  boxes.forEach((b, i) => {
    dummy.position.set(b[0], b[1] + b[4] * 0.5, b[2]); dummy.scale.set(b[3], b[4], b[5]); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    im.setMatrixAt(i, dummy.matrix); col.setHex(pal[Math.floor(b[6] * pal.length) % pal.length]); im.setColorAt(i, col);
  });
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  group.add(im);
  // gabled roofs on the lower buildings (tall blocks keep flat roofs): a prism along the longer side of the house
  const pr = new THREE.BufferGeometry();
  pr.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, -0.5, 0, 1, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, 0.5, 0, -0.5, 0, 1, 0.5, 0.5, 0, 0.5], 3));
  pr.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1, -0.894, 0.447, 0, -0.894, 0.447, 0, -0.894, 0.447, -0.894, 0.447, 0, -0.894, 0.447, 0, -0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0], 3));
  { // the triangle list above is wound the other way round: flip each triangle so the faces point outwards
    for (const nm of ["position", "normal"]) { const a = pr.attributes[nm].array; for (let t = 0; t < 6; t++) for (let c = 0; c < 3; c++) { const i1 = t * 9 + 3 + c, i2 = t * 9 + 6 + c, tmp = a[i1]; a[i1] = a[i2]; a[i2] = tmp; } }
  }
  const roofs = boxes.filter((b) => b[4] < 13);
  let rim = null, rmat = null;
  if (roofs.length) {
    rmat = structMat("tiles", "tiles", 0xffffff, { far: 1100 });
    rim = new THREE.InstancedMesh(pr, rmat, roofs.length);
    const rc = new THREE.Color(), RP = [0x9a4f3a, 0x7d4a3a, 0x59616b, 0x8a5a44, 0x4d5560];
    roofs.forEach((b, i) => {
      const rh = Math.min(b[3], b[5]) * 0.34;
      dummy.position.set(b[0], b[1] + b[4], b[2]); dummy.scale.set(b[3] * 1.08, rh, b[5] * 1.08); dummy.rotation.set(0, b[3] >= b[5] ? 0 : Math.PI * 0.5, 0);
      if (b[3] < b[5]) dummy.scale.set(b[5] * 1.08, rh, b[3] * 1.08);
      dummy.updateMatrix(); rim.setMatrixAt(i, dummy.matrix); rc.setHex(RP[Math.floor(b[6] * 97) % RP.length]); rim.setColorAt(i, rc);
    });
    rim.instanceMatrix.needsUpdate = true; if (rim.instanceColor) rim.instanceColor.needsUpdate = true;
    group.add(rim);
  }
  return { group, dispose() { geo.dispose(); mat.dispose(); im.dispose(); pr.dispose(); if (rim) rim.dispose(); } };
}

/** distance-to-road grid (24 m nodes, limited to 60 m) for tree / prop placement */
export function buildRoadDistGrid(roads, half, segs) {
  const lines = roads.map((r) => resample(r.p, 40));
  return distToLines(lines, 60, half, segs, false);
}
