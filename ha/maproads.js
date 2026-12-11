// =========================================================================
// ha/maproads.js — road / rail network of a map (client visuals only).
//   * REAL roads and railways (Natural Earth 1:10m, see mapgeo.js)
//   * MODELLED airfield roads: each airfield is linked to its four bases, to the nearest real road and to the enemy airfield with a
//     terrain-aware (A*) route that avoids water and steep ground — flagged real:false.
// =========================================================================
import { MAPGEO } from "./mapgeo.js";

/** road kinds: 3 highway, 2 secondary, 1 minor road, 0 track; "rail" = railway */
export const ROAD_WIDTH = { 3: 15, 2: 11.5, 1: 8.5, 0: 6 };
export const RAIL_WIDTH = 5.5;

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

function chaikin(pts, iters) {
  let p = pts;
  for (let it = 0; it < iters; it++) {
    if (p.length < 4) break;
    const q = [p[0], p[1]];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
      q.push(x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25, x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75);
    }
    q.push(p[p.length - 2], p[p.length - 1]);
    p = q;
  }
  return p;
}
export { chaikin };

/**
 * build: { h, dRiver, dim, step, half }  (from catalog.getTerrainBuild)    layout: { runways:[{x,z,length,team}], bases:{blue:[],red:[]} }   wl: water level | null
 * returns [{ k: 0..3 | "rail", w, p:[x,z,...], real }]
 */
export function buildRoadNetwork(id, build, layout, wl) {
  const geo = MAPGEO[id] || MAPGEO.kursk_fields;
  const out = [];
  const realPts = [];
  for (const r of geo.roads) { out.push({ k: r.k, w: ROAD_WIDTH[r.k] || 8.5, p: chaikin(r.p, 2), real: true }); for (let i = 0; i < r.p.length; i += 2) realPts.push(r.p[i], r.p[i + 1]); }
  for (const r of geo.rails) out.push({ k: "rail", w: RAIL_WIDTH, p: chaikin(r, 2), real: true });

  // ---- coarse cost grid (96 m cells)
  const { h, dRiver, dim, step, half } = build;
  const SUB = 4, cdim = ((dim - 1) / SUB | 0) + 1, cs = step * SUB;
  const ch = new Float32Array(cdim * cdim), blocked = new Uint8Array(cdim * cdim), extra = new Float32Array(cdim * cdim);
  for (let j = 0; j < cdim; j++) for (let i = 0; i < cdim; i++) {
    const gi = Math.min(dim - 1, i * SUB), gj = Math.min(dim - 1, j * SUB), v = h[gj * dim + gi];
    ch[j * cdim + i] = v;
    if (wl !== null && wl !== undefined && v <= wl + 0.4) blocked[j * cdim + i] = 1;
    if (dRiver && dRiver[gj * dim + gi] < 70) extra[j * cdim + i] = 2.2;
  }
  const toCell = (x, z) => [Math.max(0, Math.min(cdim - 1, Math.round((x + half) / cs))), Math.max(0, Math.min(cdim - 1, Math.round((z + half) / cs)))];
  function nearestFree(ci, cj) {
    if (!blocked[cj * cdim + ci]) return [ci, cj];
    for (let r = 1; r < 40; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const a = ci + di, b = cj + dj;
      if (a < 0 || b < 0 || a >= cdim || b >= cdim || blocked[b * cdim + a]) continue;
      return [a, b];
    }
    return null;
  }
  function route(ax, az, bx, bz) {
    let [si, sj] = toCell(ax, az), [ti, tj] = toCell(bx, bz);
    const s = nearestFree(si, sj), t = nearestFree(ti, tj);
    if (!s || !t) return null;
    if (Math.hypot((s[0] - si) * cs, (s[1] - sj) * cs) > 500 || Math.hypot((t[0] - ti) * cs, (t[1] - tj) * cs) > 500) return null;   // endpoint on an island / in the sea
    [si, sj] = s; [ti, tj] = t;
    const N = cdim * cdim, g = new Float32Array(N).fill(1e30), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const heap = new MinHeap(), si0 = sj * cdim + si, ti0 = tj * cdim + ti;
    g[si0] = 0; heap.push(0, si0);
    const hf = (i, j) => Math.hypot(i - ti, j - tj) * cs;
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue; closed[cur] = 1;
      if (cur === ti0) break;
      const ci = cur % cdim, cj = (cur / cdim) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = ci + di, b = cj + dj;
        if (a < 0 || b < 0 || a >= cdim || b >= cdim) continue;
        const n = b * cdim + a;
        if (blocked[n] || closed[n]) continue;
        const d = Math.hypot(di, dj) * cs, slope = Math.abs(ch[n] - ch[cur]) / d;
        const cost = d * (1 + 26 * slope * slope + extra[n]) + (slope > 0.32 ? d * 40 : 0);
        const ng = g[cur] + cost;
        if (ng < g[n]) { g[n] = ng; from[n] = cur; heap.push(ng + hf(a, b), n); }
      }
    }
    if (from[ti0] < 0 && ti0 !== si0) return null;
    const pts = [];
    for (let c = ti0; c >= 0; c = from[c]) { pts.push(-half + (c % cdim) * cs, -half + ((c / cdim) | 0) * cs); if (c === si0) break; }
    pts.reverse();
    pts[0] = ax; pts[1] = az; pts[pts.length - 2] = bx; pts[pts.length - 1] = bz;
    return chaikin(pts, 3);
  }
  const link = (a, b, k) => { const p = route(a.x, a.z, b.x, b.z); if (p && p.length >= 4) out.push({ k, w: ROAD_WIDTH[k], p, real: false }); };

  const aprons = {};
  for (const rw of layout.runways) {
    const side = rw.team === "blue" ? 84 : -84;
    aprons[rw.team] = { x: rw.x + side, z: rw.z };
    // a short connector from the runway edge to the apron
    out.push({ k: 2, w: ROAD_WIDTH[2], p: [rw.x + (rw.team === "blue" ? 40 : -40), rw.z + 20, rw.x + side, rw.z], real: false, keep: true });
  }
  for (const team of ["blue", "red"]) {
    const A = aprons[team], B = layout.bases[team];
    if (!A || !B) continue;
    link(A, B[1], 2); link(A, B[2], 2); link(B[1], B[0], 1); link(B[2], B[3], 1);
    // nearest real road point -> access road
    if (realPts.length) {
      let best = -1, bd = 1e18;
      for (let i = 0; i < realPts.length; i += 2) { const d = Math.hypot(realPts[i] - A.x, realPts[i + 1] - A.z); if (d < bd) { bd = d; best = i; } }
      if (best >= 0 && bd < 7000 && bd > 250) link(A, { x: realPts[best], z: realPts[best + 1] }, 2);
    }
  }
  if (aprons.blue && aprons.red) link(aprons.blue, aprons.red, 3);
  return clipRoadsFromRunways(out, layout);
}

/** no road or railway may run over a runway (the real road data knows nothing about our airfields): every line is cut where it enters the
 *  runway rectangle (+ margin) and the stretch inside is dropped. The deliberate apron connectors are kept. */
function clipRoadsFromRunways(lines, layout) {
  const rects = layout.runways.map((rw) => ({ x0: rw.x - (rw.width || 68) * 0.5 - 26, x1: rw.x + (rw.width || 68) * 0.5 + 26, z0: rw.z - rw.length * 0.5 - 34, z1: rw.z + rw.length * 0.5 + 34 }));
  const inside = (x, z) => { for (const r of rects) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true; return false; };
  const out = [];
  for (const ln of lines) {
    if (ln.keep) { out.push(ln); continue; }
    const p = ln.p;
    // densify only the segments that come close to a runway rectangle
    const d = [];
    for (let i = 0; i + 1 < p.length; i += 2) {
      const x = p[i], z = p[i + 1];
      d.push(x, z);
      if (i + 3 >= p.length) break;
      const nx = p[i + 2], nz = p[i + 3];
      let near = false;
      for (const r of rects) if (Math.max(x, nx) > r.x0 - 60 && Math.min(x, nx) < r.x1 + 60 && Math.max(z, nz) > r.z0 - 60 && Math.min(z, nz) < r.z1 + 60) { near = true; break; }
      if (near) { const L = Math.hypot(nx - x, nz - z), n = Math.min(400, Math.ceil(L / 16)); for (let k = 1; k < n; k++) d.push(x + (nx - x) * k / n, z + (nz - z) * k / n); }
    }
    let hit = false;
    for (let i = 0; i < d.length; i += 2) if (inside(d[i], d[i + 1])) { hit = true; break; }
    if (!hit) { out.push(ln); continue; }
    let cur = [];
    const flush = () => { if (cur.length >= 4) out.push({ ...ln, p: cur }); cur = []; };
    for (let i = 0; i < d.length; i += 2) { if (inside(d[i], d[i + 1])) flush(); else cur.push(d[i], d[i + 1]); }
    flush();
  }
  return out;
}
