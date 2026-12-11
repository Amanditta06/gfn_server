// =========================================================================
// ha/mapterrain.js — HEAVY AIR deterministic terrain generator for the real-world 24.6 km maps.
//
// HYBRID model (no SRTM / DEM data was reachable when this was written):
//   * coastline / lakes / rivers .......... REAL  (GSHHG + WDBII, see mapgeo.js), rasterised with sub-cell accuracy
//   * roads / railways / towns / airports . REAL  (Natural Earth 1:10m) + modelled airfield access roads
//   * relief (heights) .................... MODELLED from the real coast / river layout and the known character of each
//                                           region (fjord walls, Ardennes plateau, Kasserine mesas, Midway's 13 m coral islands …)
// The generator is pure (no THREE / DOM) so the server (physics) and every client build the very same grid.
// A real heightmap can be swapped in later by returning it from `buildTerrainGrid` (same Float32Array layout).
// =========================================================================
import { MAPGEO } from "./mapgeo.js";

export const TERRAIN_HALF = 12288;
export const TERRAIN_SEGS = 1024;                  // 24 m cells
export const TERRAIN_DIM = TERRAIN_SEGS + 1;

// ---------------------------------------------------------------- noise (integer hash: bit-exact on every JS engine)
function h2(ix, iz, s) {
  let n = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s, 1274126177)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
const GX = [1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071, 0.9239, -0.9239, 0.3827, -0.3827, 0.9239, -0.9239, 0.3827, -0.3827];
const GZ = [0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071, 0.3827, 0.3827, 0.9239, 0.9239, -0.3827, -0.3827, -0.9239, -0.9239];
// gradient (Perlin) noise remapped to 0..1 — no lattice-aligned creases like value noise has
function vn(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const g00 = (h2(ix, iz, s) * 16) | 0, g10 = (h2(ix + 1, iz, s) * 16) | 0, g01 = (h2(ix, iz + 1, s) * 16) | 0, g11 = (h2(ix + 1, iz + 1, s) * 16) | 0;
  const n00 = GX[g00] * fx + GZ[g00] * fz;
  const n10 = GX[g10] * (fx - 1) + GZ[g10] * fz;
  const n01 = GX[g01] * fx + GZ[g01] * (fz - 1);
  const n11 = GX[g11] * (fx - 1) + GZ[g11] * (fz - 1);
  const a = n00 + (n10 - n00) * ux, b = n01 + (n11 - n01) * ux;
  const v = 0.5 + (a + (b - a) * uz) * 0.78;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
// fractal noise 0..1 with a rotation per octave (kills axis-aligned look)
function fbm(x, z, s, oct, gain = 0.5) {
  let amp = 1, sum = 0, norm = 0, fx = x, fz = z;
  for (let o = 0; o < oct; o++) {
    sum += vn(fx, fz, s + o * 17) * amp; norm += amp;
    const nx = fx * 1.6 + fz * 1.2 + 31.7, nz = -fx * 1.2 + fz * 1.6 - 17.3;
    fx = nx; fz = nz; amp *= gain;
  }
  return sum / norm;
}
// ridged multifractal 0..1 (sharp crests, broad saddles)
function ridged(x, z, s, oct) {
  let amp = 1, sum = 0, norm = 0, fx = x, fz = z, w = 1;
  for (let o = 0; o < oct; o++) {
    let r = 1 - Math.abs(vn(fx, fz, s + o * 29) * 2 - 1);
    r *= r; r *= w;
    sum += r * amp; norm += amp; w = Math.min(1, r * 1.6);
    const nx = fx * 1.9 + fz * 1.1 + 13.1, nz = -fx * 1.1 + fz * 1.9 - 7.9;
    fx = nx; fz = nz; amp *= 0.52;
  }
  return sum / norm;
}
const sm01 = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const smooth = (a, b, x) => sm01((x - a) / (b - a));

// ---------------------------------------------------------------- relief profiles (metres) — modelled from regional knowledge
// base: flat inland land height (absolute, only for maps without sea level; with sea the land is wl + relief)
// roll/hill: [amplitude, wavelength]; mnt: mountains; beach: {w width, rise}; bluff: coastal cliffs; valley: river valley; ramp: how far inland relief reaches full strength
export const TERRAIN_PROFILES = {
  kursk_fields:      { base: 18, roll: [24, 3800], hill: [11, 950], valley: { w: 520, depth: 26, chan: 34, cd: 3.5 }, ramp: 1 },
  ardennes_hills:    { base: 30, roll: [80, 5200], hill: [40, 1700], mnt: { amp: 150, L: 3300, rise: 0, ridge: 0.85, power: 1.0 }, valley: { w: 260, depth: 22, chan: 22, cd: 3.0 }, ramp: 1 },
  normandy_coast:    { base: 12, roll: [20, 2600], hill: [9, 700], beach: { w: 130, rise: 3.6 }, bluff: { amp: 36, w: 520, L: 2600 }, ramp: 220 },
  norway_fjords:     { base: 12, roll: [14, 1500], hill: [10, 500], mnt: { amp: 1050, L: 3600, rise: 1500, ridge: 0.78, power: 1.18 }, beach: { w: 18, rise: 1.4 }, ramp: 90 },
  midway_atoll:      { base: 0, roll: [2.2, 420], hill: [0.9, 110], beach: { w: 90, rise: 2.4 }, ramp: 60, cap: 6.4 },
  guadalcanal_peaks: { base: 12, roll: [16, 2400], hill: [9, 650], mnt: { amp: 900, L: 5200, rise: 6200, ridge: 0.82, power: 1.2 }, beach: { w: 60, rise: 2.6 }, ramp: 250 },
  el_alamein:        { base: 13, roll: [26, 3600], hill: [8, 820], dune: [3.2, 150], beach: { w: 160, rise: 3.0 }, pans: true, ramp: 200 },
  kasserine_pass:    { base: 14, roll: [28, 4200], hill: [14, 1100], mnt: { amp: 560, L: 4600, rise: 0, ridge: 0.62, power: 1.05, mask: [0.40, 0.62], terrace: 26 }, ramp: 1 },
  karelia_tundra:    { base: 12, roll: [14, 2700], hill: [7, 640], moraine: [13, 950], beach: { w: 110, rise: 2.6 }, ramp: 160 },
  narvik_arctic:     { base: 12, roll: [16, 1700], hill: [12, 520], mnt: { amp: 1150, L: 3700, rise: 1100, ridge: 0.82, power: 1.15 }, beach: { w: 18, rise: 1.4 }, ramp: 90 },
};

// ---------------------------------------------------------------- rasterisation helpers
function fillPolys(mask, polys, value, half, step, dim) {
  const xs = [];
  for (const P of polys) {
    const n = P.length / 2;
    if (n < 3) continue;
    let zmin = 1e18, zmax = -1e18;
    for (let k = 0; k < n; k++) { const z = P[k * 2 + 1]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
    const j0 = Math.max(0, Math.ceil((zmin + half) / step)), j1 = Math.min(dim - 1, Math.floor((zmax + half) / step));
    for (let j = j0; j <= j1; j++) {
      const z = -half + j * step + 1e-4;
      xs.length = 0;
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        const x0 = P[k * 2], z0 = P[k * 2 + 1], x1 = P[k2 * 2], z1 = P[k2 * 2 + 1];
        if ((z0 <= z && z1 > z) || (z1 <= z && z0 > z)) xs.push(x0 + (z - z0) / (z1 - z0) * (x1 - x0));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] + half) / step)), i1 = Math.min(dim - 1, Math.floor((xs[q + 1] + half) / step));
        const row = j * dim;
        for (let i = i0; i <= i1; i++) mask[row + i] = value;
      }
    }
  }
}

// exact distance (m) from every grid node to a set of polylines, limited to radius R (others stay at 1e9)
export function distToLines(lines, R, half = TERRAIN_HALF, segs = TERRAIN_SEGS, closed = false, out = null) {
  const dim = segs + 1, step = (half * 2) / segs;
  const d2 = out || new Float32Array(dim * dim).fill(1e9);
  const R2 = R * R;
  for (const P of lines) {
    const n = P.length / 2;
    const m = closed ? n : n - 1;
    for (let k = 0; k < m; k++) {
      const k2 = (k + 1) % n;
      const x0 = P[k * 2], z0 = P[k * 2 + 1], x1 = P[k2 * 2], z1 = P[k2 * 2 + 1];
      const minx = Math.min(x0, x1) - R, maxx = Math.max(x0, x1) + R, minz = Math.min(z0, z1) - R, maxz = Math.max(z0, z1) + R;
      if (maxx < -half || minx > half || maxz < -half || minz > half) continue;
      const i0 = Math.max(0, Math.ceil((minx + half) / step)), i1 = Math.min(dim - 1, Math.floor((maxx + half) / step));
      const j0 = Math.max(0, Math.ceil((minz + half) / step)), j1 = Math.min(dim - 1, Math.floor((maxz + half) / step));
      const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9;
      for (let j = j0; j <= j1; j++) {
        const pz = -half + j * step, row = j * dim;
        for (let i = i0; i <= i1; i++) {
          const px = -half + i * step;
          let t = ((px - x0) * dx + (pz - z0) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - (x0 + dx * t), ez = pz - (z0 + dz * t);
          const e2 = ex * ex + ez * ez;
          if (e2 < R2 && e2 < d2[row + i] * d2[row + i]) d2[row + i] = Math.sqrt(e2);
        }
      }
    }
  }
  return d2;
}

// Felzenszwalb squared-distance transform of a 2-D grid (feature nodes have f = 0)
function edt(f, dim) {
  const INF = 1e12, n = dim, d = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n);
  const tmp = new Float64Array(n);
  const pass = (getter, setter) => {
    for (let line = 0; line < n; line++) {
      for (let q = 0; q < n; q++) tmp[q] = getter(line, q);
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) {
        let s;
        for (;;) {
          const p = v[k];
          s = ((tmp[q] + q * q) - (tmp[p] + p * p)) / (2 * q - 2 * p);
          if (s <= z[k] && k > 0) k--; else break;
        }
        if (s <= z[k]) { v[k] = q; z[k] = -INF; z[k + 1] = INF; continue; }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++;
        const p = v[k];
        d[q] = (q - p) * (q - p) + tmp[p];
      }
      for (let q = 0; q < n; q++) setter(line, q, d[q]);
    }
  };
  pass((line, q) => f[q * n + line], (line, q, val) => { f[q * n + line] = val; });   // columns
  pass((line, q) => f[line * n + q], (line, q, val) => { f[line * n + q] = val; });   // rows
  return f;
}

// ---------------------------------------------------------------- mountain islands in the open sea (naval maps)
// The real coastlines leave huge stretches of open water; every sea map listed here gets a few invented mountain islands, picked
// deterministically from the map seed (server and every client get the same ones). They keep clear of the real coast, of the airfields and
// of the two spawn ends, and they are spaced out so that ships always find a lane between them.
//   n: islands wanted   r: [min,max] radius (m)   amp: [min,max] summit height above the sea (m)   clr: clear water kept around each island (m)
export const SEA_ISLANDS = {
  midway_atoll:      { n: 30, r: [430, 1100], amp: [90, 210], clr: 950, sp: 0.9, v: 0, fleets: [[-4238, -5038], [-4238, 4962]], spots: [[-4238, -2538], [-4238, -38], [-4238, 2462]] },
  normandy_coast:    { n: 11, r: [380, 760],  amp: [55, 115], clr: 1150, sp: 1.0, v: 0, fleets: [[8026, -4939], [8126, 5061]], spots: [[7962, -2438], [8162, 62], [8162, 2662]] },
  guadalcanal_peaks: { n: 11, r: [380, 820],  amp: [150, 300], clr: 1150, sp: 1.0, v: 0, fleets: [[8562, -5038], [9162, 4862]], spots: [[8662, -2538], [8862, -138], [8962, 2362]] },
  el_alamein:        { n: 8,  r: [340, 650],  amp: [60, 125], clr: 1050, sp: 1.0, v: 0, fleets: [[9862, -1138], [7162, 8462]], spots: [[9162, 1262], [8462, 3662], [7862, 6062]] },
  narvik_arctic:     { n: 4,  r: [300, 460],  amp: [140, 260], clr: 800, sp: 1.0, v: 0, fleets: [[-3638, -9738], [-9679, -1744]], spots: [[-5138, -7738], [-6638, -5738], [-8138, -3738]] },
};
// fleets / spots: where the naval plan puts the two fleets and the capture points on the plain map; the sailing lanes between them
// (the bots steer by line of sight) are kept free of islands.
const segDist = (px, pz, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1; let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t)); };
const seaIslandCache = new Map();
function seaIslandsFor(id, geo, half, seed, rws, bases) {
  const key = id + ":" + half;
  if (seaIslandCache.has(key)) return seaIslandCache.get(key);
  const out = { list: [], polys: [] };
  seaIslandCache.set(key, out);
  const cfg = SEA_ISLANDS[id]; if (!cfg) return out;
  // coarse land mask (192 m) of the REAL coast -> distance from every point to the nearest real land
  const cs = 192, cdim = Math.round((half * 2) / cs) + 1, cN = cdim * cdim;
  const m = new Uint8Array(cN);
  fillPolys(m, geo.land, 1, half, cs, cdim); fillPolys(m, geo.lakes, 0, half, cs, cdim); fillPolys(m, geo.isl, 1, half, cs, cdim);
  const f = new Float64Array(cN); let anyL = false;
  for (let i = 0; i < cN; i++) { if (m[i]) { f[i] = 0; anyL = true; } else f[i] = 1e12; }
  if (anyL) edt(f, cdim);
  const dLand = (x, z) => {
    const i = Math.max(0, Math.min(cdim - 1, Math.round((x + half) / cs))), j = Math.max(0, Math.min(cdim - 1, Math.round((z + half) / cs)));
    return Math.min(99999, Math.sqrt(f[j * cdim + i]) * cs);
  };
  let k = 0; const variant = ((typeof globalThis !== 'undefined' && globalThis.__SEA_VARIANT !== undefined ? globalThis.__SEA_VARIANT : cfg.v) | 0); const rnd = () => h2(k++, 977, seed + 31 + variant * 977);
  const zLim = 9000;                                              // the two spawn ends (|z| > 9 km) stay open
  for (let tries = 0; tries < 9000 && out.list.length < cfg.n; tries++) {
    const t = rnd(), R = cfg.r[0] + (cfg.r[1] - cfg.r[0]) * t * t;
    const asp = 1 + 0.55 * rnd(), rot = rnd() * Math.PI, ra = R * asp * 1.35;          // ra: outer reach of the (elongated, lumpy) outline
    const x = (rnd() * 2 - 1) * (half - ra - cfg.clr), z = (rnd() * 2 - 1) * (zLim - ra);
    const amp = cfg.amp[0] + (cfg.amp[1] - cfg.amp[0]) * rnd();
    if (dLand(x, z) < ra + cfg.clr) continue;
    let bad = false;
    for (const rw of rws) { const dx = Math.max(0, Math.abs(x - rw.x) - rw.width * 0.5), dz = Math.max(0, Math.abs(z - rw.z) - rw.length * 0.5); if (Math.hypot(dx, dz) < ra + 3000) { bad = true; break; } }
    if (!bad) for (const b of bases) if (Math.hypot(x - b.x, z - b.z) < ra + 3000) { bad = true; break; }
    if (!bad) for (const o of out.list) if (Math.hypot(x - o.x, z - o.z) < ra + o.ra + cfg.clr * (cfg.sp || 1.3)) { bad = true; break; }
    if (!bad && cfg.fleets) { for (const fl of cfg.fleets) { if (Math.hypot(x - fl[0], z - fl[1]) < ra + 2600) { bad = true; break; } for (const sp of cfg.spots) if (segDist(x, z, fl, sp) < ra + 1100) { bad = true; break; } if (bad) break; } if (!bad) for (const sp of cfg.spots) if (Math.hypot(x - sp[0], z - sp[1]) < ra + 1800) { bad = true; break; } }
    if (bad) continue;
    const idx = out.list.length, N = 30, poly = [], ox = 11.3 * idx + 5.1, oz = 7.7 * idx + 2.3, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let q = 0; q < N; q++) {
      const a = (q / N) * Math.PI * 2, lump = vn(Math.cos(a) * 1.5 + ox, Math.sin(a) * 1.5 + oz, seed + 211 + idx);
      const rr = R * (0.62 + 0.78 * lump), lx = Math.cos(a) * rr * asp, lz = Math.sin(a) * rr / Math.sqrt(asp);
      poly.push(x + lx * cr - lz * sr, z + lx * sr + lz * cr);
    }
    out.list.push({ x, z, R, ra, amp, idx, r2: (ra * 1.15) * (ra * 1.15) });
    out.polys.push(poly);
  }
  return out;
}

// ---------------------------------------------------------------- the generator
const geoCache = new Map();
export function getMapGeo(id) { return MAPGEO[id] || MAPGEO.kursk_fields; }

/**
 * spec: { id, half, segs, waterLevel|null, biome, mountainous, seed, runways:[{x,z,width,length,y}], bases:[{x,z}] , keepAux }
 * returns { h: Float32Array(dim*dim), sd: Float32Array (signed coast distance, + = land) | null, dRiver: Float32Array | null, dim, step }
 */
export function buildTerrainGrid(spec) {
  const half = spec.half || TERRAIN_HALF, segs = spec.segs || TERRAIN_SEGS, dim = segs + 1, step = (half * 2) / segs;
  const geo = getMapGeo(spec.id), P = TERRAIN_PROFILES[spec.id] || TERRAIN_PROFILES.kursk_fields;
  const wl = spec.waterLevel === null || spec.waterLevel === undefined ? null : spec.waterLevel;
  const seed = Math.floor((spec.seed || 11.3) * 10);
  const N = dim * dim;
  const synth = wl !== null ? seaIslandsFor(spec.id, geo, half, seed, spec.runways || [], spec.bases || []) : { list: [], polys: [] };
  const isl = synth.polys.length ? geo.isl.concat(synth.polys) : geo.isl;
  const sIsl = synth.list;

  const T0 = (typeof performance !== 'undefined' ? performance.now() : 0);
  // 1) land mask + signed distance to the real coastline
  const mask = new Uint8Array(N);
  if (wl === null) mask.fill(1);
  else {
    fillPolys(mask, geo.land, 1, half, step, dim);
    fillPolys(mask, geo.lakes, 0, half, step, dim);
    fillPolys(mask, isl, 1, half, step, dim);
  }
  let sd = new Float32Array(N);
  if (wl === null) sd.fill(99999);
  else {
    const coast = [...geo.land, ...geo.lakes, ...isl];
    const dEx = distToLines(coast, 520, half, segs, true);
    // coarse distance elsewhere: transform of the node classes
    const fw = new Float64Array(N), fl = new Float64Array(N);
    let anyW = false, anyL = false;
    for (let i = 0; i < N; i++) { if (mask[i]) { fw[i] = 1e12; fl[i] = 0; anyL = true; } else { fw[i] = 0; fl[i] = 1e12; anyW = true; } }
    // fw: distance to nearest water node (for land nodes); fl: distance to nearest land node (for water nodes)
    if (anyW) edt(fw, dim); else fw.fill(1e12);
    if (anyL) edt(fl, dim); else fl.fill(1e12);
    for (let i = 0; i < N; i++) {
      const land = mask[i] === 1;
      const dApprox = Math.min(99999, Math.sqrt(land ? fw[i] : fl[i]) * step);
      const de = dEx[i];
      let d;
      if (de < 380) d = de;
      else if (de < 520) { const t = (de - 380) / 140; d = de * (1 - t) + Math.max(de, dApprox) * t; }
      else d = Math.max(dApprox, 520);
      sd[i] = land ? Math.max(d, 0.5) : -Math.max(d, 0.5);
    }
  }

  // 2) rivers
  let dRiver = null;
  const rivR = P.valley ? P.valley.w + 80 : 300;
  if (geo.rivers && geo.rivers.length) dRiver = distToLines(geo.rivers, rivR, half, segs, false);

  const T1 = (typeof performance !== 'undefined' ? performance.now() : 0);
  // 3) pads: runway rectangles and base discs are flattened (and raised out of the sea)
  const rws = spec.runways || [], bases = spec.bases || [];

  const hg = new Float32Array(N);
  const L1 = P.roll ? P.roll[1] : 3000, L2 = P.hill ? P.hill[1] : 900;
  const mnt = P.mnt || null;
  const seaSlope = 0.026, seaMax = 5.8;

  // pass 1 — the expensive broad relief (rolling land, mountains, bluffs, pans …) on a 48 m grid, bilinearly upsampled in pass 2
  const cdim = (segs >> 1) + 1, cstep = step * 2;
  const coarse = new Float32Array(cdim * cdim), warp = P.dune ? new Float32Array(cdim * cdim) : null;
  for (let cj = 0; cj < cdim; cj++) {
    const z = -half + cj * cstep;
    for (let ci = 0; ci < cdim; ci++) {
      const x = -half + ci * cstep, s = sd[(cj * 2) * dim + ci * 2];
      if (wl !== null && s <= 0) continue;
      const dl = s > 99990 ? 99999 : s;
      let rel = 0;
      if (P.roll) rel += (fbm(x / L1, z / L1, seed, 4) - 0.38) * P.roll[0] * 2.0;
      if (warp) warp[cj * cdim + ci] = fbm(x / 900, z / 900, seed + 9, 2) * 9;
      if (P.moraine) rel += Math.pow(ridged(x / P.moraine[1], z / P.moraine[1], seed + 23, 3), 1.3) * P.moraine[0];
      if (P.pans) {
        const pn = fbm(x / 2600, z / 2600, seed + 61, 3);
        if (pn < 0.36) rel = rel * (0.35 + (pn / 0.36) * 0.65) - (0.36 - pn) * 26;   // dry salt pans / sabkha
      }
      if (P.bluff) {
        const bl = P.bluff;
        const bm = smooth(0.50, 0.66, fbm(x / bl.L, z / bl.L, seed + 83, 3));
        rel += bm * bl.amp * smooth(10, 120, dl) * (1 - smooth(bl.w * 0.55, bl.w * 1.5, dl));   // coastal bluffs, falling back inland
      }
      if (mnt) {
        let m = 1;
        if (mnt.rise > 0) m *= Math.pow(smooth(0, mnt.rise, dl), 1.25);
        if (m > 0.002) {
          if (mnt.mask) m *= smooth(mnt.mask[0], mnt.mask[1], fbm(x / (mnt.L * 1.7), z / (mnt.L * 1.7), seed + 151, 3));
          if (m > 0.002) {
            let mm = ridged(x / mnt.L, z / mnt.L, seed + 101, 5) * mnt.ridge + fbm(x / mnt.L, z / mnt.L, seed + 131, 4) * (1 - mnt.ridge);
            mm = Math.pow(Math.max(0, mm), mnt.power);
            let mh = mm * mnt.amp * m;
            if (mnt.terrace && mh > 40) { const t = mnt.terrace; const q = (mh - 40) / t; mh = 40 + (Math.floor(q) + sm01((q - Math.floor(q)) * 3.2)) * t; }
            rel += mh;
          }
        }
      }
      coarse[cj * cdim + ci] = rel;
    }
  }

  // pass 2 — per 24 m node: upsample, add the finer hills, coast profile, river valleys, pads
  for (let j = 0; j < dim; j++) {
    const z = -half + j * step;
    const cjf = j * 0.5, cj0 = Math.min(cdim - 2, cjf | 0), ty = cjf - cj0;
    for (let i = 0; i < dim; i++) {
      const x = -half + i * step, idx = j * dim + i;
      const s = sd[idx];

      let h;
      if (wl !== null && s <= 0) {
        // open water: gentle shelf (the visual sea floor never matters for gameplay, only "below water level")
        h = wl - Math.min(seaMax, -s * 0.034 + 0.9);      // the sea floor drops away from the shoreline at once, so the flat water plane never z-fights with it
        h += (vn(x / 380, z / 380, seed + 5) - 0.5) * 0.7;      // shoals
      } else {
        // distance to airfields / bases (relief is calmed near them so the real mountains do not sit on the runway)
        let dPad = 1e9;
        for (let r = 0; r < rws.length; r++) {
          const rw = rws[r];
          const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 140)), dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 120));
          const d = dx * dx + dz * dz; if (d < dPad) dPad = d;
        }
        dPad = Math.sqrt(dPad);
        let dBase = 1e9;
        for (let r = 0; r < bases.length; r++) { const b = bases[r], dx = x - b.x, dz = z - b.z, d = dx * dx + dz * dz; if (d < dBase) dBase = d; }
        dBase = Math.sqrt(dBase);
        // wide calm zone around the airfields (and a clear take-off / landing corridor along the runway axis) so that the real
        // mountains never block a climb-out: full relief only ~5 km from an airfield
        let corr = 1;
        for (let r = 0; r < rws.length; r++) {
          const rw = rws[r], cz = 1 - smooth(4500, 7500, Math.abs(z - rw.z));
          corr = Math.min(corr, 1 - cz * (1 - smooth(300, 2000, Math.abs(x - rw.x))));
        }
        const cm = Math.min(smooth(500, 6200, dPad), smooth(120, 1500, dBase), 0.25 + 0.75 * corr);
        const calm = 0.012 + 0.988 * cm * cm;

        const dl = s > 99990 ? 99999 : s;
        const ci0 = Math.min(cdim - 2, (i * 0.5) | 0), tx = i * 0.5 - ci0;
        const c00 = cj0 * cdim + ci0;
        const bil = (arr) => { const a = arr[c00], b2 = arr[c00 + 1], c = arr[c00 + cdim], d = arr[c00 + cdim + 1]; const t1 = a + (b2 - a) * tx, t2 = c + (d - c) * tx; return t1 + (t2 - t1) * ty; };
        let rel = bil(coarse);
        if (P.hill) rel += (fbm(x / L2, z / L2, seed + 40, 2) - 0.5) * P.hill[0] * 2.0;
        if (P.dune) rel += (Math.sin(x * 0.0052 + z * 0.0031 + bil(warp)) * 0.5 + 0.5) * P.dune[0] + (vn(x / P.dune[1], z / P.dune[1], seed + 3) - 0.5) * P.dune[0];
        rel = Math.max(rel, -P.base * 0.6);
        if (P.cap !== undefined) rel = Math.min(rel, P.cap);
        const ramp = P.ramp > 1 ? smooth(0, P.ramp, dl) : 1;
        h = (wl === null ? P.base : wl) + rel * calm * ramp;
        if (wl !== null) {
          // coast profile: the land comes up out of the sea exactly at the real shoreline
          const b = P.beach || { w: 40, rise: 1.8 };
          h += Math.min(b.rise, dl * (b.rise / b.w));
          h += Math.min(P.base > 0 ? 4.5 : 0, dl * 0.02);     // farmland sits a few metres above the sea
          h += 0.4;                                            // the beach starts clearly above the water plane (depth-buffer separation)
          for (let q = 0; q < sIsl.length; q++) {              // the invented mountain islands: the summit rises from the shore, rugged ridges on top
            const I = sIsl[q], dx = x - I.x, dz = z - I.z;
            if (dx * dx + dz * dz > I.r2) continue;
            const tt = smooth(0, Math.max(110, I.R * 0.5), dl), rg = ridged(x / (I.R * 0.75), z / (I.R * 0.75), seed + 301 + I.idx * 7, 4);
            h += I.amp * Math.pow(tt, 1.1) * (0.42 + 0.95 * rg) + (vn(x / 60, z / 60, seed + 9 + q) - 0.5) * 5 * tt;
            break;
          }
        }
        // river valleys
        if (dRiver && P.valley) {
          const dv = dRiver[idx];
          if (dv < rivR) {
            const v = P.valley;
            h -= v.depth * (1 - smooth(v.chan * 0.5, v.w, dv));
            if (dv < v.chan) h -= v.cd * (1 - smooth(v.chan * 0.25, v.chan, dv));
          }
        }
        h = Math.max(h, wl === null ? 4 : wl + 0.55);
      }

      // airfield / base pads
      for (let r = 0; r < rws.length; r++) {
        const rw = rws[r];
        const dx = Math.max(0, Math.abs(x - rw.x) - (rw.width * 0.5 + 140)), dz = Math.max(0, Math.abs(z - rw.z) - (rw.length * 0.5 + 120));
        const d2 = dx * dx + dz * dz;
        if (d2 < 90000) { const k = sm01(1 - Math.sqrt(d2) / 300); h = h * (1 - k) + rw.y * k; }
      }
      for (let r = 0; r < bases.length; r++) {
        const b = bases[r], dx = x - b.x, dz = z - b.z, d2 = dx * dx + dz * dz;
        if (d2 < 14400) { const k = sm01(1 - Math.sqrt(d2) / 120); const g = Math.max(12, h, wl !== null ? wl + 5 : 0); h = h * (1 - k) + g * k; }
      }
      hg[idx] = Math.max(1.5, h);
    }
  }
  if (spec.profile) console.log('terrain prep', Math.round(T1 - T0), 'loop', Math.round(performance.now() - T1));
  return { h: hg, sd: spec.keepAux ? sd : null, dRiver: spec.keepAux ? dRiver : null, dim, step, half, segs };
}
