// HEAVY AIR Naval - procedural, photo-style textures for the shipyard harbour scenery (navalPort.js).
// Everything is painted once on 2D canvases (per-pixel fractal noise + vector details), tileable, and every surface also gets a bump map
// derived from its own luminance so the lighting picks up grain, joints, corrugation and mortar.
import * as THREE from "three";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm01 = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hexRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const col = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const shade = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ------------------------------------------------------------------ tileable fractal noise (lattice tables, bilinear smoothstep) -------------------------
function fbm(w, h, cells, oct, gain, rand, aspect = 1) {
  const out = new Float32Array(w * h); let amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    const px = cells << o, py = Math.max(1, Math.round(cells * aspect)) << o, tb = new Float32Array(px * py); for (let i = 0; i < tb.length; i++) tb[i] = rand();
    const xa = new Int32Array(w), xb = new Int32Array(w), xu = new Float32Array(w);
    for (let x = 0; x < w; x++) { const fx = (x / w) * px, x0 = Math.floor(fx), t = fx - x0; xa[x] = x0 % px; xb[x] = (x0 + 1) % px; xu[x] = t * t * (3 - 2 * t); }
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * py, y0 = Math.floor(fy), t = fy - y0, s = t * t * (3 - 2 * t), ra = (y0 % py) * px, rb = ((y0 + 1) % py) * px, row = y * w;
      for (let x = 0; x < w; x++) { const u = xu[x], a = tb[ra + xa[x]], b = tb[ra + xb[x]], c = tb[rb + xa[x]], d = tb[rb + xb[x]]; out[row + x] += amp * (a + (b - a) * u + (c - a) * s + (a - b - c + d) * u * s); }
    }
    norm += amp; amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

// ------------------------------------------------------------------ canvas -> texture (+ bump) ---------------------------------------------------------------
function makeCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; try { c.getContext("2d", { willReadFrequently: true }); } catch (e) { /* default context */ } return c; }
function bumpCanvas(c, contrast = 1.4, invert = false) {
  try {
    const w = c.width, h = c.height, g = c.getContext("2d"), im = g.getImageData(0, 0, w, h), d = im.data, b = makeCanvas(w, h), bg = b.getContext("2d"), o = bg.getImageData(0, 0, w, h), od = o.data;
    for (let i = 0; i < w * h; i++) { let l = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11); l = clamp(128 + (l - 128) * contrast, 0, 255); if (invert) l = 255 - l; od[i * 4] = od[i * 4 + 1] = od[i * 4 + 2] = l; od[i * 4 + 3] = 255; }
    bg.putImageData(o, 0, 0); return b;
  } catch (e) { return null; }
}
function toTexture(c, o = {}) {
  const t = new THREE.CanvasTexture(c);
  if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.aniso || 8;
  if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true; return t;
}
function make(w, h, paint, o = {}) {
  try {
    const c = makeCanvas(w, h), g = c.getContext("2d"); paint(g, w, h);
    const t = toTexture(c, o);
    if (o.bump) { const bc = bumpCanvas(c, o.bump === true ? 1.4 : o.bump, !!o.bumpInv); if (bc) { const bt = new THREE.CanvasTexture(bc); if (o.repeat !== false) bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.anisotropy = 4; bt.needsUpdate = true; t.bumpTex = bt; } }
    return t;
  } catch (e) { return null; }
}
function wrap(w, h, x, y, r, fn) { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) if (x + dx > -r && x + dx < w + r && y + dy > -r && y + dy < h + r) fn(x + dx, y + dy); }
function blot(g, w, h, n, rmin, rmax, colFn, rand) {
  for (let i = 0; i < n; i++) {
    const x = rand() * w, y = rand() * h, r = rmin + rand() * (rmax - rmin), c = colFn(rand);
    wrap(w, h, x, y, r, (px, py) => { const gr = g.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, c); gr.addColorStop(1, c.replace(/[\d.]+\)$/, "0)")); g.fillStyle = gr; g.fillRect(px - r, py - r, r * 2, r * 2); });
  }
}
function dots(g, w, h, n, rmin, rmax, colFn, rand) { for (let i = 0; i < n; i++) { const r = rmin + rand() * (rmax - rmin); g.fillStyle = colFn(rand); g.fillRect(Math.floor(rand() * w), Math.floor(rand() * h), Math.max(1, Math.round(r)), Math.max(1, Math.round(r * (0.6 + rand() * 0.8)))); } }
function crack(g, w, h, rand, x, y, len, ang, wd, a) {
  g.strokeStyle = `rgba(28,28,30,${a})`; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y);
  for (let s = 0; s < len; s++) { ang += (rand() - 0.5) * 0.9; x += Math.cos(ang) * (3 + rand() * 4); y += Math.sin(ang) * (3 + rand() * 4); g.lineTo(x, y); if (rand() < 0.05 && wd > 0.8) crack(g, w, h, rand, x, y, Math.floor(len * 0.4), ang + (rand() - 0.5) * 1.6, wd * 0.7, a * 0.8); }
  g.stroke();
}
function grain(g, w, h, amp, rand) { const im = g.getImageData(0, 0, w, h), d = im.data; for (let i = 0; i < w * h; i++) { const v = (rand() - 0.5) * amp * 2; d[i * 4] = clamp(d[i * 4] + v, 0, 255); d[i * 4 + 1] = clamp(d[i * 4 + 1] + v, 0, 255); d[i * 4 + 2] = clamp(d[i * 4 + 2] + v, 0, 255); } g.putImageData(im, 0, 0); }
/** fills the whole canvas with a mottled colour (fbm) + fine grain */
function mottled(g, w, h, base, rand, o = {}) {
  const f1 = fbm(w, h, o.cells || 4, o.oct || 4, 0.55, rand), im = g.getImageData(0, 0, w, h), d = im.data, big = o.mott ?? 24, fine = o.fine ?? 8, tint = o.tint || [0, 0, 0];
  for (let i = 0; i < w * h; i++) { const v = (f1[i] - 0.5) * big * 2 + (rand() - 0.5) * fine * 2; d[i * 4] = base[0] + v + tint[0]; d[i * 4 + 1] = base[1] + v + tint[1]; d[i * 4 + 2] = base[2] + v + tint[2]; d[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0); return f1;
}
/** asphalt: bitumen mix with light/dark aggregate stones of several sizes, patches, oil and hairline cracks */
function paintAsphalt(g, w, h, seed, o = {}) {
  const rand = mulberry32(seed), f1 = fbm(w, h, 4, 4, 0.55, rand), f2 = fbm(w, h, 32, 2, 0.5, rand), im = g.getImageData(0, 0, w, h), d = im.data, base = o.base || 62;
  for (let i = 0; i < w * h; i++) {
    let v = base + (f1[i] - 0.5) * 30 + (f2[i] - 0.5) * 12, r = rand();
    if (r < 0.07) v += 26 + rand() * 46; else if (r < 0.2) v -= 10 + rand() * 14; else v += (rand() - 0.5) * 10;
    d[i * 4] = v; d[i * 4 + 1] = v + 1; d[i * 4 + 2] = v + 4; d[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const s = o.scale || 1;
  dots(g, w, h, Math.floor(w * h / 900), 2 * s, 3.4 * s, (r) => `rgba(${150 + r() * 70 | 0},${150 + r() * 60 | 0},${145 + r() * 60 | 0},${0.35 + r() * 0.35})`, rand);
  dots(g, w, h, Math.floor(w * h / 1400), 2 * s, 3 * s, (r) => `rgba(20,20,22,${0.35 + r() * 0.3})`, rand);
  blot(g, w, h, Math.floor(w / 40), 18 * s, 60 * s, (r) => `rgba(${r() < 0.5 ? "14,14,16" : "92,70,40"},${0.1 + r() * 0.12})`, rand);      // oil / moisture
  for (let k = 0; k < Math.floor(w / 90); k++) crack(g, w, h, rand, rand() * w, rand() * h, 8 + (rand() * 14 | 0), rand() * 6.28, 0.8 + rand() * 0.8 * s, 0.5);
  return rand;
}
/** pass that erodes a painted rect (road markings) with the fbm noise so the paint looks worn and chipped */
function wear(g, w, h, x0, y0, x1, y1, rand, amount, back) {
  x0 = clamp(Math.floor(x0), 0, w - 1); y0 = clamp(Math.floor(y0), 0, h - 1); x1 = clamp(Math.ceil(x1), 1, w); y1 = clamp(Math.ceil(y1), 1, h);
  const bw = x1 - x0, bh = y1 - y0; if (bw <= 0 || bh <= 0) return;
  const im = g.getImageData(x0, y0, bw, bh), d = im.data, f = fbm(Math.max(2, bw), Math.max(2, bh), 6, 3, 0.55, rand);
  for (let i = 0; i < bw * bh; i++) { const k = f[i] + (rand() - 0.5) * 0.35; if (k > 1 - amount) { const t = clamp((k - (1 - amount)) / 0.1, 0, 1) * 0.85, v = back + (rand() - 0.5) * 18; d[i * 4] = lerp(d[i * 4], v, t); d[i * 4 + 1] = lerp(d[i * 4 + 1], v + 1, t); d[i * 4 + 2] = lerp(d[i * 4 + 2], v + 4, t); } }
  g.putImageData(im, x0, y0);
}

// ================================================================== the texture set ==================================================================
export const T = {
  /** quay apron: poured slabs (2.5 m), sealed joints, spalled edges, hairline cracks, oil, rust and tyre marks.  1 repeat = 10 m */
  concrete() {
    return make(1024, 1024, (g, w, h) => {
      const rand = mulberry32(11), f1 = fbm(w, h, 3, 4, 0.55, rand), f2 = fbm(w, h, 24, 2, 0.5, rand), f3 = fbm(w, h, 96, 1, 0.5, rand), slab = w / 4, im = g.getImageData(0, 0, w, h), d = im.data;
      const so = []; for (let i = 0; i < 16; i++) so.push([(rand() - 0.5) * 16, (rand() - 0.5) * 5]);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, s = so[((y / slab) | 0) * 4 + ((x / slab) | 0)];
        const v = 150 + (f1[i] - 0.5) * 48 + (f2[i] - 0.5) * 20 + (f3[i] - 0.5) * 18 + (rand() - 0.5) * 16 + s[0];
        d[i * 4] = v + 3 + s[1]; d[i * 4 + 1] = v + 2; d[i * 4 + 2] = v - 1 - s[1]; d[i * 4 + 3] = 255;
      }
      g.putImageData(im, 0, 0);
      dots(g, w, h, 3200, 1, 2.4, (r) => `rgba(${r() < 0.7 ? "52,52,54" : "225,225,222"},${0.25 + r() * 0.4})`, rand);                    // aggregate pits and sparkles
      blot(g, w, h, 16, 40, 140, (r) => `rgba(${r() < 0.5 ? "98,72,48" : "40,34,30"},${0.08 + r() * 0.12})`, rand);                            // rust and oil stains
      for (let k = 0; k < 9; k++) {                                                                                                          // dark tyre rubber
        const x = rand() * w, y = rand() * h, a = rand() * 3.14; g.strokeStyle = `rgba(18,18,20,${0.04 + rand() * 0.05})`; g.lineWidth = 4 + rand() * 8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 240, y + Math.sin(a) * 240); g.stroke();
      }
      for (let j = 0; j < 4; j++) {                                                                                                          // saw-cut joints with sealant
        const p = j * slab;
        g.fillStyle = "rgba(60,60,62,0.55)"; g.fillRect(p - 3, 0, 6, h); g.fillRect(0, p - 3, w, 6);
        g.fillStyle = "rgba(18,18,20,0.92)"; g.fillRect(p - 1, 0, 2, h); g.fillRect(0, p - 1, w, 2);
        g.fillStyle = "rgba(226,226,222,0.30)"; g.fillRect(p + 2, 0, 1, h); g.fillRect(0, p + 2, w, 1);
        for (let n = 0; n < 50; n++) { const a = rand() * w; g.fillStyle = `rgba(${rand() < 0.5 ? "44,44,46" : "196,196,192"},0.55)`; const sz = 1.5 + rand() * 3; g.fillRect(p - 4 + rand() * 8, a, sz, sz * 1.5); g.fillRect(a, p - 4 + rand() * 8, sz * 1.5, sz); }   // chipped arrises
      }
      for (let k = 0; k < 14; k++) crack(g, w, h, rand, rand() * w, rand() * h, 14 + (rand() * 24 | 0), rand() * 6.28, 1 + rand() * 1.2, 0.5);
      for (let k = 0; k < 8; k++) { const cx = (rand() * 4 | 0) * slab + slab * (0.2 + rand() * 0.6), cy = (rand() * 4 | 0) * slab + slab * (0.2 + rand() * 0.6); g.fillStyle = "rgba(30,30,32,0.35)"; g.beginPath(); g.arc(cx, cy, 5 + rand() * 4, 0, 6.28); g.fill(); g.fillStyle = "rgba(210,210,206,0.4)"; g.fillRect(cx - 1, cy - 1, 2, 2); }   // dowel / lifting-eye plugs
    }, { bump: 1.6 });
  },
  asphalt() { return make(512, 512, (g, w, h) => { paintAsphalt(g, w, h, 21, { scale: 1 }); }, { bump: 1.6 }); },
  /** vehicle lane (u across 14 m, v along, 1 repeat = 12 m): worn white edge lines, yellow dashes, polished tyre tracks, oil drips, potholes */
  lane() {
    return make(512, 512, (g, w, h) => {
      const rand = paintAsphalt(g, w, h, 31, { scale: 1 }), m = w / 14;
      const tr = (x0, x1) => { const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.3, "rgba(8,8,10,0.28)"); gr.addColorStop(0.7, "rgba(8,8,10,0.28)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x0, 0, x1 - x0, h); };
      tr(w * 0.22, w * 0.36); tr(w * 0.62, w * 0.78);
      for (let k = 0; k < 7; k++) { const x = (0.3 + rand() * 0.4) * w, y = rand() * h; g.fillStyle = "rgba(16,12,10,0.45)"; g.beginPath(); g.arc(x, y, 3 + rand() * 4, 0, 6.28); g.fill(); }
      const wl = Math.round(0.16 * m);
      g.fillStyle = "#e6e4d6"; g.fillRect(Math.round(0.5 * m), 0, wl, h); g.fillRect(w - Math.round(0.5 * m) - wl, 0, wl, h);
      g.fillStyle = "#efc632"; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - Math.round(0.09 * m), y + 12, Math.round(0.18 * m), 72);
      wear(g, w, h, Math.round(0.4 * m), 0, Math.round(0.8 * m), h, rand, 0.4, 66); wear(g, w, h, w - Math.round(0.8 * m), 0, w - Math.round(0.4 * m), h, rand, 0.4, 66); wear(g, w, h, w / 2 - 6, 0, w / 2 + 6, h, rand, 0.45, 66);
      blot(g, w, h, 5, 20, 46, () => "rgba(8,8,9,0.5)", rand);
      g.fillStyle = "rgba(150,148,140,0.18)"; g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h);   // kerb dust
    }, { bump: 1.6 });
  },
  /** one 80 m city cell: asphalt streets on the border (12 m wide when two cells meet), kerbs, paved sidewalks, zebra crossings, manholes and a plaza in the block */
  cityGround() {
    return make(1024, 1024, (g, w, h) => {
      const rand = paintAsphalt(g, w, h, 41, { scale: 0.8, base: 58 }), m = w / 80, sw = Math.round(6 * m), sd = Math.round(3 * m);
      const im = g.getImageData(0, 0, w, h), d = im.data, f = fbm(w, h, 8, 3, 0.55, rand), tile = Math.round(0.9 * m), tile2 = Math.round(1.6 * m);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const ex = Math.min(x, w - 1 - x), ey = Math.min(y, h - 1 - y), i = y * w + x, k = i * 4, e = Math.min(ex, ey);
        if (ex < sw || ey < sw) continue;                                                       // road
        const noise = (rand() - 0.5) * 14 + (f[i] - 0.5) * 22;
        if (ex < sw + sd || ey < sw + sd) {                                                      // sidewalk: concrete slabs
          const sx = (x / tile) | 0, sy = (y / tile) | 0, hsh = ((sx * 73856093) ^ (sy * 19349663)) & 255, jx = x % tile, jy = y % tile;
          let v = 168 + (hsh / 255 - 0.5) * 18 + noise; if (jx < 1 || jy < 1) v -= 44; else if (jx === 1 || jy === 1) v += 10;
          if (e === sw || e === sw + 1) v = 206 + noise * 0.3; else if (e === sw + 2) v = 120;       // kerb stone + its shadow
          d[k] = v + 2; d[k + 1] = v + 1; d[k + 2] = v - 3;
        } else {                                                                                 // block interior: plaza with grass
          const sx = (x / tile2) | 0, sy = (y / tile2) | 0, hsh = ((sx * 73856093) ^ (sy * 19349663)) & 255, jx = x % tile2, jy = y % tile2, gr = f[i] > 0.56 ? clamp((f[i] - 0.56) * 9, 0, 1) : 0;
          let v = 120 + (hsh / 255 - 0.5) * 22 + noise; if (jx < 1 || jy < 1) v -= 30;
          d[k] = lerp(v, 62 + rand() * 24, gr); d[k + 1] = lerp(v, 106 + rand() * 30, gr); d[k + 2] = lerp(v - 4, 48 + rand() * 18, gr);
        }
      }
      g.putImageData(im, 0, 0);
      // painted lines on the border of the cell: centre of the 12 m street
      g.fillStyle = "#e6e2d2"; for (let k = 0; k < 8; k++) { g.fillRect(0, k * 10 * m + 2 * m, 3, 5 * m); g.fillRect(w - 3, k * 10 * m + 2 * m, 3, 5 * m); }
      g.fillStyle = "#dcc650"; for (let k = 0; k < 8; k++) { g.fillRect(k * 10 * m + 2 * m, 0, 5 * m, 3); g.fillRect(k * 10 * m + 2 * m, h - 3, 5 * m, 3); }
      // zebra crossings at the four corners (bars run with the traffic)
      g.fillStyle = "rgba(236,234,226,0.92)";
      const zb = Math.round(0.5 * m), zl = Math.round(3.2 * m), z0 = sw + Math.round(0.8 * m);
      for (let b = 0; b < 6; b++) {
        const o = Math.round(b * 1.0 * m + 0.4 * m);
        for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
          const sx = cx === 0 ? 1 : -1, sy = cy === 0 ? 1 : -1;
          g.fillRect(cx + sx * z0 - (sx < 0 ? zl : 0), cy + sy * o - (sy < 0 ? zb : 0), zl, zb);
          g.fillRect(cx + sx * o - (sx < 0 ? zb : 0), cy + sy * z0 - (sy < 0 ? zl : 0), zb, zl);
        }
      }
      wear(g, w, h, 0, 0, w, sw, rand, 0.18, 62); wear(g, w, h, 0, h - sw, w, h, rand, 0.18, 62); wear(g, w, h, 0, 0, sw, h, rand, 0.18, 62); wear(g, w, h, w - sw, 0, w, h, rand, 0.18, 62);
      // manholes + gutter drains
      for (const [x, y] of [[0.18, 0.04], [0.62, 0.96], [0.04, 0.55], [0.96, 0.27], [0.43, 0.03]]) { const px = x * w, py = y * h; g.fillStyle = "rgba(30,30,32,0.9)"; g.beginPath(); g.arc(px, py, 0.5 * m, 0, 6.28); g.fill(); g.strokeStyle = "rgba(120,118,112,0.8)"; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, 0.45 * m, 0, 6.28); g.stroke(); g.beginPath(); g.moveTo(px - 0.4 * m, py); g.lineTo(px + 0.4 * m, py); g.moveTo(px, py - 0.4 * m); g.lineTo(px, py + 0.4 * m); g.stroke(); }
      g.fillStyle = "rgba(24,24,26,0.9)"; for (const t of [0.2, 0.5, 0.8]) { g.fillRect(t * w, sw - 5, 0.7 * m, 4); g.fillRect(t * w, h - sw + 1, 0.7 * m, 4); g.fillRect(sw - 5, t * h, 4, 0.7 * m); g.fillRect(w - sw + 1, t * h, 4, 0.7 * m); }
      blot(g, w, h, 12, 10, 30, () => "rgba(8,8,9,0.35)", rand);
    }, { bump: 1.4 });
  },

  /** building skin, 1 repeat = 8 m x 7.2 m (2 bays x 2 floors).  style: glass | office | brick | stucco | industrial, v = palette variant */
  facade(style, v = 0) {
    return make(512, 512, (g, w, h) => {
      const rand = mulberry32(300 + style.length * 31 + style.charCodeAt(0) * 7 + v * 101), FL = h / 2, BAY = w / 2;
      const win = (x, y, pw, ph, o = {}) => {                                                               // one window: reveal shadow, frame, glass with sky reflection and interior hints
        const fr = o.fr ?? 3, fc = o.frame || [236, 232, 220];
        g.fillStyle = "rgba(0,0,0,0.30)"; g.fillRect(x - fr - 2, y - fr - 2, pw + fr * 2 + 5, ph + fr * 2 + 5);
        g.fillStyle = col(fc); g.fillRect(x - fr, y - fr, pw + fr * 2, ph + fr * 2);
        const gl = o.glass || [[132, 170, 196], [52, 84, 108]], gr = g.createLinearGradient(0, y, 0, y + ph); gr.addColorStop(0, col(gl[0])); gr.addColorStop(1, col(gl[1])); g.fillStyle = gr; g.fillRect(x, y, pw, ph);
        const r = rand();
        if (r < 0.34 && !o.noInterior) { const cc = [[222, 210, 180], [190, 80, 70], [90, 120, 160], [230, 230, 224], [150, 170, 120]][rand() * 5 | 0], cw = pw * (0.28 + rand() * 0.2); g.fillStyle = col(cc, 0.82); g.fillRect(x, y, cw, ph); g.fillRect(x + pw - cw, y, cw, ph); g.fillStyle = "rgba(0,0,0,0.18)"; for (let k = 1; k < 4; k++) g.fillRect(x + (cw / 4) * k, y, 1.3, ph); }
        else if (r < 0.62 && !o.noInterior) { const bh = ph * (0.25 + rand() * 0.7); g.fillStyle = "rgba(236,232,218,0.78)"; g.fillRect(x, y, pw, bh); g.fillStyle = "rgba(0,0,0,0.20)"; for (let yy = y + 3; yy < y + bh; yy += 4) g.fillRect(x, yy, pw, 1); }
        else if (r < 0.74 && !o.noInterior) { g.fillStyle = "rgba(255,226,150,0.30)"; g.fillRect(x, y, pw, ph); }
        g.fillStyle = "rgba(255,255,255,0.20)"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + pw * 0.62, y); g.lineTo(x, y + ph * 0.72); g.closePath(); g.fill();
        g.fillStyle = "rgba(255,255,255,0.10)"; g.beginPath(); g.moveTo(x + pw * 0.72, y + ph); g.lineTo(x + pw, y + ph); g.lineTo(x + pw, y + ph * 0.45); g.closePath(); g.fill();
        g.fillStyle = col(fc); const cols = o.cols ?? 1, rows = o.rows ?? 1;
        for (let k = 1; k < cols; k++) g.fillRect(x + (pw / cols) * k - 1.2, y, 2.4, ph);
        for (let k = 1; k < rows; k++) g.fillRect(x, y + (ph / rows) * k - 1.2, pw, 2.4);
        if (o.sill !== false) { g.fillStyle = col(o.sillCol || shade(fc, 0.85)); g.fillRect(x - fr - 4, y + ph + fr, pw + fr * 2 + 8, 6); g.fillStyle = "rgba(0,0,0,0.30)"; g.fillRect(x - fr - 4, y + ph + fr + 6, pw + fr * 2 + 8, 3); g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(x - fr - 4, y + ph + fr, pw + fr * 2 + 8, 1.2); }
        if (o.lintel) { g.fillStyle = col(o.lintel); g.fillRect(x - fr - 5, y - fr - 9, pw + fr * 2 + 10, 8); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x - fr - 5, y - fr - 1, pw + fr * 2 + 10, 2); }
      };
      const streaks = (n, ymin, a) => { for (let i = 0; i < n; i++) { const x = rand() * w, y = rand() * h, len = 30 + rand() * 120, wd = 1.5 + rand() * 4; for (const oy of [-h, 0, h]) { const gr = g.createLinearGradient(0, y + oy, 0, y + oy + len); gr.addColorStop(0, `rgba(30,26,22,${a * (0.4 + rand() * 0.7)})`); gr.addColorStop(1, "rgba(30,26,22,0)"); g.fillStyle = gr; g.fillRect(x, y + oy, wd, len); } } };
      const floorDirt = () => { for (let f = 0; f < 2; f++) { const gr = g.createLinearGradient(0, (f + 1) * FL - 70, 0, (f + 1) * FL); gr.addColorStop(0, "rgba(40,34,28,0)"); gr.addColorStop(1, "rgba(40,34,28,0.17)"); g.fillStyle = gr; g.fillRect(0, (f + 1) * FL - 70, w, 70); } };
      if (style === "glass") {
        const tints = v ? [[18, 62, 74], [38, 92, 104]] : [[24, 52, 84], [64, 120, 160]];
        mottled(g, w, h, [40, 66, 86], rand, { mott: 6, fine: 4 });
        const COLS = 8, cw = w / COLS, spandrel = FL * 0.40;
        for (let f = 0; f < 2; f++) for (let c = 0; c < COLS; c++) {
          const x = c * cw, y = f * FL, t = rand(), pick = t < 0.5 ? 0 : 1, a = tints[pick], b = mix(a, [190, 218, 235], 0.42 + rand() * 0.25);
          const gr = g.createLinearGradient(0, y, 0, y + FL - spandrel); gr.addColorStop(0, col(mix(b, [230, 244, 252], 0.35))); gr.addColorStop(0.55, col(b)); gr.addColorStop(1, col(shade(a, 0.7))); g.fillStyle = gr; g.fillRect(x + 2, y + 3, cw - 4, FL - spandrel - 3);
          const sp = g.createLinearGradient(0, y + FL - spandrel, 0, y + FL); sp.addColorStop(0, col(shade(a, 0.62))); sp.addColorStop(1, col(shade(a, 0.4))); g.fillStyle = sp; g.fillRect(x + 2, y + FL - spandrel, cw - 4, spandrel);
          if (rand() < 0.5) { g.fillStyle = "rgba(255,255,255,0.20)"; g.beginPath(); g.moveTo(x + 2, y + 3); g.lineTo(x + cw * 0.7, y + 3); g.lineTo(x + 2, y + (FL - spandrel) * 0.8); g.closePath(); g.fill(); }
          if (rand() < 0.22) { g.fillStyle = "rgba(230,230,220,0.55)"; g.fillRect(x + 4, y + 5, cw - 8, (FL - spandrel) * (0.2 + rand() * 0.5)); }
        }
        g.fillStyle = "#c3ccd2"; for (let c = 0; c <= COLS; c++) g.fillRect(c * cw - 1.5, 0, 3, h); for (let f = 0; f <= 2; f++) { g.fillRect(0, f * FL - 2, w, 4); g.fillRect(0, f * FL - FL * 0.40 - 1.5, w, 3); }
        g.fillStyle = "rgba(255,255,255,0.35)"; for (let c = 0; c <= COLS; c++) g.fillRect(c * cw - 1.5, 0, 1, h);
        const cl = fbm(w, h, 3, 3, 0.55, rand), im = g.getImageData(0, 0, w, h), dd = im.data; for (let i = 0; i < w * h; i++) { const k = 0.86 + cl[i] * 0.34; dd[i * 4] *= k; dd[i * 4 + 1] *= k; dd[i * 4 + 2] = Math.min(255, dd[i * 4 + 2] * (k + 0.03)); } g.putImageData(im, 0, 0);
      } else if (style === "office") {
        const pal = [[200, 196, 186], [172, 178, 184], [208, 190, 168]][v % 3];
        mottled(g, w, h, pal, rand, { mott: 12, fine: 7 });
        g.fillStyle = "rgba(60,58,54,0.55)"; for (let f = 0; f <= 2; f++) g.fillRect(0, f * FL - 2, w, 4); for (let k = 0; k < 8; k++) g.fillRect(k * 64 - 1, 0, 2, h);          // precast panel joints
        g.fillStyle = "rgba(255,255,255,0.16)"; for (let k = 0; k < 8; k++) g.fillRect(k * 64 + 1, 0, 1.2, h);
        for (let f = 0; f < 2; f++) for (let b = 0; b < 2; b++) {
          const x = b * BAY + 28, y = f * FL + 58, pw = BAY - 56, ph = 112;
          g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x - 6, y + ph + 6, pw + 12, 64);                                                       // darker spandrel panel under the ribbon window
          win(x, y, pw, ph, { fr: 4, frame: [74, 80, 86], cols: 3, rows: 1, sillCol: [150, 148, 140], glass: rand() < 0.7 ? [[118, 156, 184], [46, 76, 98]] : [[72, 100, 120], [28, 46, 60]] });
        }
        g.fillStyle = "rgba(0,0,0,0.20)"; g.fillRect(0, FL - 10, w, 6); g.fillRect(0, h - 10, w, 6);
      } else if (style === "brick") {
        const pal = [[150, 72, 54], [124, 86, 64], [186, 158, 112]][v % 3], CH = 6, BL = 16;
        const f1 = fbm(w, h, 5, 3, 0.55, rand), im = g.getImageData(0, 0, w, h), dd = im.data, bv = []; for (let i = 0; i < 4096; i++) bv.push(rand());
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const row = (y / CH) | 0, off = row % 2 ? BL / 2 : 0, bx = (((x + off) / BL) | 0), my = y % CH, mx = (x + off) % BL, i = (y * w + x) * 4, id = ((Math.imul(row, 73856093) ^ Math.imul(bx, 19349663)) >>> 7) & 4095, t = bv[id];
          if (my === 0 || mx === 0) { const m = 168 + (rand() - 0.5) * 24 + (f1[y * w + x] - 0.5) * 26; dd[i] = m; dd[i + 1] = m - 4; dd[i + 2] = m - 14; }
          else { const k = 0.78 + t * 0.44 + (f1[y * w + x] - 0.5) * 0.3 + (rand() - 0.5) * 0.12 - (my === 1 ? -0.1 : my === CH - 1 ? 0.1 : 0); dd[i] = pal[0] * k; dd[i + 1] = pal[1] * k; dd[i + 2] = pal[2] * k; }
          dd[i + 3] = 255;
        }
        g.putImageData(im, 0, 0);
        const stone = [218, 212, 196];
        for (let f = 0; f < 2; f++) { g.fillStyle = col(stone); g.fillRect(0, f * FL + FL - 22, w, 10); g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0, f * FL + FL - 12, w, 3); }
        for (let f = 0; f < 2; f++) for (let b = 0; b < 2; b++) {
          const x = b * BAY + 70, y = f * FL + 46, pw = 116, ph = 150;
          win(x, y, pw, ph, { fr: 5, frame: [244, 240, 230], cols: 2, rows: 3, sillCol: stone, lintel: stone, glass: [[120, 150, 170], [40, 58, 72]] });
          if (rand() < 0.25) { g.fillStyle = "#cfd2d4"; g.fillRect(x + 10, y + ph + 22, 52, 34); g.fillStyle = "rgba(0,0,0,0.3)"; for (let k = 0; k < 6; k++) g.fillRect(x + 12 + k * 8, y + ph + 26, 2, 26); }     // wall mounted AC unit
        }
        g.fillStyle = "rgba(40,36,32,0.65)"; g.fillRect(2, 0, 7, h); g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(2, 0, 2, h);         // drainpipe
      } else if (style === "stucco") {
        const pal = [[222, 204, 164], [206, 146, 104], [176, 194, 166]][v % 3], sh = [[102, 124, 92], [78, 100, 126], [120, 72, 54]][v % 3];
        mottled(g, w, h, pal, rand, { mott: 9, fine: 11, cells: 6 });
        for (let k = 0; k < 6; k++) crack(g, w, h, rand, rand() * w, rand() * h, 8 + (rand() * 10 | 0), rand() * 6.28, 0.8, 0.28);
        for (let f = 0; f < 2; f++) for (let b = 0; b < 2; b++) {
          const x = b * BAY + 92, y = f * FL + 48, pw = 72, ph = 142;
          g.fillStyle = col(sh); g.fillRect(x - 46, y - 2, 40, ph + 4); g.fillRect(x + pw + 6, y - 2, 40, ph + 4);                                 // louvred shutters
          g.fillStyle = "rgba(0,0,0,0.30)"; for (let yy = y + 3; yy < y + ph; yy += 6) { g.fillRect(x - 46, yy, 40, 1.6); g.fillRect(x + pw + 6, yy, 40, 1.6); }
          win(x, y, pw, ph, { fr: 4, frame: [244, 240, 228], cols: 2, rows: 3, sillCol: [236, 230, 214], glass: [[126, 158, 178], [44, 62, 76]] });
          if (f === 1) { g.fillStyle = "rgba(20,20,22,0.95)"; g.fillRect(x - 54, y + ph + 12, pw + 108, 4); for (let xx = x - 54; xx <= x + pw + 54; xx += 7) g.fillRect(xx, y + ph - 30, 2, 44); g.fillRect(x - 54, y + ph - 30, pw + 108, 2.5); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x - 56, y + ph + 16, pw + 112, 8); }   // wrought-iron balcony
          else { g.fillStyle = col(shade(sh, 0.9)); g.fillRect(x - 6, y - 26, pw + 12, 20); g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x - 6, y - 8, pw + 12, 3); }       // awning
        }
      } else {
        const pal = [[158, 166, 172], [188, 178, 158]][v % 2], RIB = 12;
        mottled(g, w, h, pal, rand, { mott: 9, fine: 5 });
        const im = g.getImageData(0, 0, w, h), dd = im.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, ph = ((x % RIB) / RIB) * 6.283, k = 0.84 + 0.2 * Math.cos(ph) + 0.06 * Math.sin(ph * 2); dd[i] *= k; dd[i + 1] *= k; dd[i + 2] *= k; } g.putImageData(im, 0, 0);
        g.fillStyle = "rgba(30,30,30,0.5)"; for (let k = 0; k < 4; k++) g.fillRect(k * 128 - 1, 0, 3, h);
        g.fillStyle = "rgba(120,126,130,0.95)"; g.fillRect(0, h - 56, w, 56); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, h - 56, w, 3);      // concrete plinth
        for (let f = 0; f < 1; f++) for (let k = 0; k < 5; k++) win(24 + k * 100, 40, 72, 40, { fr: 3, frame: [96, 102, 106], sill: false, noInterior: true, glass: [[86, 120, 132], [36, 56, 64]] });
        g.fillStyle = "#6f777c"; g.fillRect(40, 280, 150, 176); g.fillStyle = "rgba(0,0,0,0.35)"; for (let yy = 284; yy < 454; yy += 8) g.fillRect(40, yy, 150, 1.6);
        g.fillStyle = "#e6c029"; g.fillRect(30, 360, 6, 96); g.fillRect(194, 360, 6, 96);
        g.fillStyle = "#555b60"; for (let k = 0; k < 4; k++) g.fillRect(280 + k * 10, 300, 6, 60); g.fillRect(272, 296, 50, 4);
        blot(g, w, h, 18, 14, 40, () => "rgba(120,72,40,0.20)", rand);
      }
      streaks(34, 0, 0.14); floorDirt(); grain(g, w, h, 4, rand);
    }, { bump: 1.2 });
  },
  /** flat roof: gravel ballast with membrane patches, seams and stains.  1 repeat = 6 m */
  roof() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(5), f = fbm(w, h, 4, 3, 0.55, rand), im = g.getImageData(0, 0, w, h), d = im.data;
      for (let i = 0; i < w * h; i++) { let v = 112 + (f[i] - 0.5) * 40; const r = rand(); if (r < 0.16) v += 34 + rand() * 40; else if (r < 0.34) v -= 18 + rand() * 18; d[i * 4] = v; d[i * 4 + 1] = v + 1; d[i * 4 + 2] = v + 2; d[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
      g.fillStyle = "rgba(28,30,32,0.5)"; g.fillRect(0, 64, w, 3); g.fillRect(128, 0, 3, h); g.fillStyle = "rgba(210,212,210,0.25)"; g.fillRect(0, 67, w, 1.4); g.fillRect(131, 0, 1.4, h);
      blot(g, w, h, 6, 14, 40, () => "rgba(26,28,30,0.30)", rand); blot(g, w, h, 4, 10, 30, () => "rgba(88,60,34,0.14)", rand);
    }, { bump: 1.8 });
  },
  /** corrugated steel roof / shed roof: ribs along v, rust, patched sheets.  1 repeat = 6 m */
  metalRoof() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(7), f = fbm(w, h, 5, 4, 0.55, rand), im = g.getImageData(0, 0, w, h), d = im.data, RIB = 12.8;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, ph = ((x % RIB) / RIB) * 6.283, k = 0.8 + 0.26 * Math.cos(ph), v = (150 + (f[i] - 0.5) * 36 + (rand() - 0.5) * 8) * k; d[i * 4] = v; d[i * 4 + 1] = v + 3; d[i * 4 + 2] = v + 6; d[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
      g.fillStyle = "rgba(40,44,48,0.55)"; g.fillRect(0, 126, w, 3); g.fillStyle = "rgba(230,236,240,0.3)"; g.fillRect(0, 129, w, 1.5);
      for (let k = 0; k < 14; k++) { const x = rand() * w, y = rand() * h, len = 20 + rand() * 90; const gr = g.createLinearGradient(0, y, 0, y + len); gr.addColorStop(0, "rgba(110,60,30,0.34)"); gr.addColorStop(1, "rgba(110,60,30,0)"); g.fillStyle = gr; g.fillRect(x, y, 3 + rand() * 6, len); }
      blot(g, w, h, 10, 14, 40, (r) => `rgba(${r() < 0.6 ? "120,66,34" : "36,38,40"},0.2)`, rand);
      g.fillStyle = "rgba(190,215,225,0.35)"; for (let k = 0; k < 2; k++) g.fillRect(k * 128 + 30, 0, 26, h);        // translucent skylight sheets
    }, { bump: 1.5 });
  },
  /** painted steel for cranes / vehicles (neutral, tinted by vertex colour): chipped paint, rust bleed, grime streaks, weld lines.  1 repeat = 3 m */
  steel() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(13); mottled(g, w, h, [228, 228, 226], rand, { mott: 10, fine: 6, cells: 6 });
      for (let k = 0; k < 30; k++) { const x = rand() * w, y = rand() * h, len = 20 + rand() * 120; const gr = g.createLinearGradient(x, 0, x + len, 0); gr.addColorStop(0, `rgba(40,36,30,${0.06 + rand() * 0.12})`); gr.addColorStop(1, "rgba(40,36,30,0)"); g.fillStyle = gr; g.fillRect(x, y, len, 1 + rand() * 3); }
      for (let k = 0; k < 16; k++) { const x = rand() * w, y = rand() * h; g.fillStyle = `rgba(${130 + rand() * 40 | 0},${70 + rand() * 20 | 0},${34},${0.3 + rand() * 0.3})`; g.fillRect(x, y, 2 + rand() * 6, 1 + rand() * 3); }
      g.fillStyle = "rgba(40,40,44,0.35)"; g.fillRect(0, 0, w, 2); g.fillRect(0, h / 2 - 1, w, 2); g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(0, 2, w, 1.2);
      g.fillStyle = "rgba(70,70,74,0.45)"; for (let x = 12; x < w; x += 32) { g.beginPath(); g.arc(x, 8, 2.2, 0, 6.28); g.fill(); g.beginPath(); g.arc(x, h / 2 + 8, 2.2, 0, 6.28); g.fill(); }
      blot(g, w, h, 8, 10, 30, () => "rgba(34,30,26,0.20)", rand);
    }, { bump: 1.4 });
  },
  /** tank shell: welded plates (1.6 m courses), bolt rows, rust bleeding from the seams.  1 repeat = 8 m x 8 m */
  tank() {
    return make(512, 512, (g, w, h) => {
      const rand = mulberry32(17); mottled(g, w, h, [232, 230, 224], rand, { mott: 9, fine: 5, cells: 5 });
      const CH = h / 5;
      for (let c = 0; c < 5; c++) {
        const y = c * CH, off = (c % 2) * (w / 4);
        g.fillStyle = "rgba(60,60,64,0.55)"; g.fillRect(0, y - 1.5, w, 3); g.fillStyle = "rgba(255,255,255,0.4)"; g.fillRect(0, y + 1.5, w, 1.2);
        for (let k = 0; k < 2; k++) { const x = off + k * (w / 2); g.fillStyle = "rgba(60,60,64,0.5)"; g.fillRect(x - 1.2, y, 2.4, CH); g.fillStyle = "rgba(255,255,255,0.3)"; g.fillRect(x + 1.2, y, 1, CH); }
        g.fillStyle = "rgba(80,80,84,0.45)"; for (let x = 6; x < w; x += 18) { g.beginPath(); g.arc(x, y + 8, 1.5, 0, 6.28); g.fill(); }
        for (let k = 0; k < 7; k++) { const x = rand() * w, len = 30 + rand() * 90, wd = 2 + rand() * 6; const gr = g.createLinearGradient(0, y, 0, y + len); gr.addColorStop(0, `rgba(122,66,32,${0.18 + rand() * 0.25})`); gr.addColorStop(1, "rgba(122,66,32,0)"); g.fillStyle = gr; g.fillRect(x, y, wd, len); }
      }
      blot(g, w, h, 10, 20, 60, (r) => `rgba(${r() < 0.5 ? "70,66,58" : "190,190,184"},0.12)`, rand);
    }, { bump: 1.6 });
  },
  /** painted traffic-yellow/black kerb edge, scuffed.  1 repeat = 1.3 m */
  hazard() {
    return make(128, 128, (g, w, h) => {
      const rand = mulberry32(19), im = g.getImageData(0, 0, w, h), d = im.data, f = fbm(w, h, 4, 3, 0.55, rand);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, s = (((x + y) % 64) + 64) % 64, yel = s < 32, e = Math.min(Math.abs(s - 32), s < 32 ? s : 64 - s), k = clamp(e / 1.2, 0, 1), v = (f[y * w + x] - 0.5) * 40 + (rand() - 0.5) * 18; const a = yel ? [244, 196, 14] : [22, 24, 28], b = yel ? [190, 150, 12] : [34, 36, 40]; d[i] = a[0] * k + b[0] * (1 - k) + v; d[i + 1] = a[1] * k + b[1] * (1 - k) + v; d[i + 2] = a[2] * k + b[2] * (1 - k) + v * 0.5; d[i + 3] = 255; }
      g.putImageData(im, 0, 0); blot(g, w, h, 8, 10, 28, () => "rgba(30,26,22,0.35)", rand); dots(g, w, h, 160, 1, 3, () => "rgba(150,150,146,0.55)", rand);
    }, { bump: 1.4 });
  },
  /** short lawn / verge.  1 repeat = 4 m */
  grass() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(23), f = fbm(w, h, 5, 4, 0.55, rand), im = g.getImageData(0, 0, w, h), d = im.data;
      for (let i = 0; i < w * h; i++) { const dry = clamp((f[i] - 0.55) * 4, 0, 1), r = rand(); d[i * 4] = lerp(58, 128, dry) + r * 34 - 14 + (f[i] - 0.5) * 30; d[i * 4 + 1] = lerp(104, 128, dry) + r * 44 - 18 + (f[i] - 0.5) * 36; d[i * 4 + 2] = lerp(44, 62, dry) + r * 22 - 8; d[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
      for (let k = 0; k < 900; k++) { const x = rand() * w, y = rand() * h, L = 3 + rand() * 6, a = -1.57 + (rand() - 0.5) * 1.1; g.strokeStyle = `rgba(${rand() < 0.5 ? "30,70,24" : "150,184,80"},${0.35 + rand() * 0.35})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
    }, { bump: 1.4 });
  },
  /** tree crowns: clumped leaves with sunlit tops and dark gaps.  1 repeat = 6 m */
  leaves() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(29); g.fillStyle = "#274d22"; g.fillRect(0, 0, w, h);
      const pal = [[40, 88, 36], [58, 112, 44], [84, 138, 56], [30, 66, 30], [112, 150, 62]];
      for (let k = 0; k < 1300; k++) { const x = rand() * w, y = rand() * h, r = 3 + rand() * 7, c = pal[rand() * pal.length | 0]; wrap(w, h, x, y, r, (px, py) => { g.fillStyle = col(c, 0.85); g.beginPath(); g.ellipse(px, py, r, r * 0.7, rand() * 3.14, 0, 6.28); g.fill(); g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(px + r * 0.3, py + r * 0.3, r * 0.7, r * 0.45, 0, 0, 6.28); g.fill(); g.fillStyle = col(mix(c, [210, 230, 130], 0.45), 0.5); g.beginPath(); g.ellipse(px - r * 0.3, py - r * 0.3, r * 0.45, r * 0.3, 0, 0, 6.28); g.fill(); }); }
      grain(g, w, h, 8, rand);
    }, { bump: 1.8 });
  },
  /** far hills: grass, scrub, bare earth and rock outcrops.  1 repeat = 200 m */
  terrain() {
    return make(512, 512, (g, w, h) => {
      const rand = mulberry32(37), f1 = fbm(w, h, 3, 5, 0.55, rand), f2 = fbm(w, h, 16, 3, 0.5, rand), im = g.getImageData(0, 0, w, h), d = im.data;
      for (let i = 0; i < w * h; i++) { const rock = clamp((f1[i] - 0.62) * 5, 0, 0.8), dirt = clamp((f2[i] - 0.56) * 5, 0, 1), n = (rand() - 0.5) * 16; let r = lerp(72, 118, dirt) + n, gg = lerp(108, 96, dirt) + n * 1.2, b = lerp(52, 70, dirt) + n * 0.6; r = lerp(r, 128, rock); gg = lerp(gg, 124, rock); b = lerp(b, 118, rock); const sh = 0.78 + f2[i] * 0.45; d[i * 4] = r * sh; d[i * 4 + 1] = gg * sh; d[i * 4 + 2] = b * sh; d[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
    }, { bump: 1.6 });
  },
  /** painted-and-weathered container side, ribbed, 1 repeat = 12.0 m x 2.6 m.  Colour, name and numbers baked per colour. */
  containerSide(hex, seed, name, owner) {
    return make(1024, 192, (g, w, h) => {
      const rand = mulberry32(61 + seed * 13), C = hexRGB(hex), lum = C[0] * 0.3 + C[1] * 0.59 + C[2] * 0.11, ink = lum > 128 ? [28, 30, 34] : [244, 244, 240];
      g.fillStyle = col(C); g.fillRect(0, 0, w, h);
      g.fillStyle = col(ink); g.font = "bold 74px Arial, Helvetica, sans-serif"; g.textBaseline = "alphabetic"; try { g.letterSpacing = "6px"; } catch (e) { /* older canvases */ } g.textAlign = "left"; g.fillText(name, 74, 108);
      g.fillStyle = col(ink); g.font = "bold 26px Arial, Helvetica, sans-serif"; try { g.letterSpacing = "2px"; } catch (e) { /* ignore */ }
      const id = `${owner} ${String(100000 + (rand() * 899999 | 0))} ${rand() * 9 | 0}`; g.fillText(id, 680, 62); g.fillText(["22G1", "42G1", "45G1"][seed % 3], 758, 94);
      g.font = "12px Arial, sans-serif"; try { g.letterSpacing = "1px"; } catch (e) { /* ignore */ }
      g.fillText("MAX GROSS 30480 KG  67200 LB", 680, 126); g.fillText("TARE 3800 KG   NET 26680 KG   CU CAP 33.2 M3", 680, 142);
      g.fillRect(664, 28, 4, 128); g.fillRect(66, 150, 380, 3);
      const im = g.getImageData(0, 0, w, h), d = im.data, f1 = fbm(w, h, 5, 4, 0.55, rand), f2 = fbm(w, h, 24, 3, 0.55, rand), RIBS = 96, pw = w / RIBS, rail = 18, post = 20;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, n = y * w + x, isRail = y < rail || y >= h - rail, isPost = x < post || x >= w - post;
        let k, ribv = 0;
        if (isRail || isPost) { k = 1.04 + (y < 5 ? 0.14 : 0) - (y >= h - 5 ? 0.18 : 0) - (isPost && (x === post - 1 || x === w - post) ? 0.18 : 0); }
        else { const ph = ((x % pw) / pw) * 6.283; ribv = Math.cos(ph); k = 0.9 + 0.2 * ribv; }
        // dust / grime heavier toward the bottom, fbm mottling, dents
        k *= 0.9 + (f1[n] - 0.5) * 0.32 + (f2[n] - 0.5) * 0.12 - (y / h) * (y / h) * 0.12 + (rand() - 0.5) * 0.06;
        let r = d[i] * k, gg = d[i + 1] * k, b = d[i + 2] * k;
        // worn paint on the rib crests (bare steel) and rust, mostly low on the box and under the top rail
        const low = y / h, wearK = f2[n] + (rand() - 0.5) * 0.25;
        if (!isRail && ribv > 0.55 && wearK > 0.64 - low * 0.12) { const t = clamp((wearK - 0.62) * 6, 0, 0.7); r = lerp(r, 128, t); gg = lerp(gg, 124, t); b = lerp(b, 118, t); }
        const rustK = f1[n] * 0.5 + f2[n] * 0.5 + low * 0.22 + (y >= h - rail ? 0.08 : 0);
        if (rustK > 0.9) { const t = clamp((rustK - 0.9) * 6, 0, 0.7); r = lerp(r, 140 + rand() * 24, t); gg = lerp(gg, 72 + rand() * 16, t); b = lerp(b, 36, t); }
        d[i] = r; d[i + 1] = gg; d[i + 2] = b;
      }
      g.putImageData(im, 0, 0);
      for (let k = 0; k < 16; k++) { const x = post + rand() * (w - post * 2), len = 30 + rand() * 90, wd = 2 + rand() * 7; const gr = g.createLinearGradient(0, rail, 0, rail + len); gr.addColorStop(0, `rgba(116,62,30,${0.15 + rand() * 0.25})`); gr.addColorStop(1, "rgba(116,62,30,0)"); g.fillStyle = gr; g.fillRect(x, rail, wd, len); }
      g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(post - 1, 0, 2, h); g.fillRect(w - post - 1, 0, 2, h); g.fillRect(0, rail - 1, w, 2); g.fillRect(0, h - rail - 1, w, 2);
      g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(post + 1, rail, 1.5, h - rail * 2);
      g.fillStyle = "rgba(20,20,22,0.82)"; for (const [x, y] of [[0, 0], [w - post, 0], [0, h - 28], [w - post, h - 28]]) g.fillRect(x, y, post, 28);       // corner castings
      blot(g, w, h, 9, 20, 60, () => "rgba(20,18,16,0.2)", rand);
    }, { bump: 1.8, aniso: 8 });
  },
  /** container door end (2.4 m x 2.6 m): two leaves, four locking rods with cams, hinges, frame, ids */
  containerEnd(hex, seed) {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(91 + seed * 17), C = hexRGB(hex), lum = C[0] * 0.3 + C[1] * 0.59 + C[2] * 0.11, ink = lum > 128 ? [28, 30, 34] : [244, 244, 240];
      g.fillStyle = col(C); g.fillRect(0, 0, w, h);
      const im0 = g.getImageData(0, 0, w, h), d0 = im0.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, k = 0.96 + 0.05 * Math.cos((x / 8) * 6.283 * 0.5); d0[i] *= k; d0[i + 1] *= k; d0[i + 2] *= k; } g.putImageData(im0, 0, 0);
      g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14); g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h);
      g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(14, 14, w - 28, 2);
      g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(w / 2 - 2, 14, 4, h - 28);
      g.fillStyle = "rgba(255,255,255,0.15)"; g.fillRect(w / 2 + 2, 14, 1.5, h - 28);
      for (const rx of [w * 0.2, w * 0.38, w * 0.62, w * 0.8]) {
        g.fillStyle = "#b8bcc0"; g.fillRect(rx - 3, 20, 6, h - 40); g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(rx - 3, 20, 1.6, h - 40); g.fillStyle = "rgba(0,0,0,0.4)"; g.fillRect(rx + 2, 20, 1.5, h - 40);
        for (const cy of [30, h - 38]) { g.fillStyle = "#8d9296"; g.fillRect(rx - 9, cy, 18, 10); g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(rx - 9, cy + 9, 18, 2); }
        g.fillStyle = "#9aa0a4"; g.fillRect(rx - 11, h / 2 - 3, 22, 7);
      }
      g.fillStyle = "rgba(20,20,22,0.85)"; for (const hy of [40, h / 2, h - 52]) { g.fillRect(2, hy, 12, 14); g.fillRect(w - 14, hy, 12, 14); }
      g.fillStyle = "rgba(20,20,22,0.82)"; for (const [x, y] of [[0, 0], [w - 24, 0], [0, h - 28], [w - 24, h - 28]]) g.fillRect(x, y, 24, 28);
      g.fillStyle = col(ink); g.font = "bold 14px Arial, sans-serif"; g.fillText("SEAU 482915 6", 30, h - 22); g.fillText("22G1", w - 70, h - 22);
      const im = g.getImageData(0, 0, w, h), d = im.data, f1 = fbm(w, h, 4, 4, 0.55, rand);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, n = y * w + x, k = 0.9 + (f1[n] - 0.5) * 0.34 + (rand() - 0.5) * 0.07 - (y / h) * 0.1; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; const rk = f1[n] * 0.7 + (y / h) * 0.35; if (rk > 0.9) { const t = clamp((rk - 0.9) * 6, 0, 0.7); d[i] = lerp(d[i], 138, t); d[i + 1] = lerp(d[i + 1], 70, t); d[i + 2] = lerp(d[i + 2], 34, t); } }
      g.putImageData(im, 0, 0);
      for (let k = 0; k < 9; k++) { const x = 20 + rand() * (w - 40), len = 20 + rand() * 60; const gr = g.createLinearGradient(0, 14, 0, 14 + len); gr.addColorStop(0, "rgba(116,62,30,0.3)"); gr.addColorStop(1, "rgba(116,62,30,0)"); g.fillStyle = gr; g.fillRect(x, 14, 2 + rand() * 5, len); }
    }, { bump: 1.6 });
  },
  foam() {
    return make(256, 256, (g, w, h) => {
      const rand = mulberry32(71), f = fbm(w, h, 6, 5, 0.6, rand, 3), f2 = fbm(w, h, 16, 3, 0.5, rand, 3), im = g.getImageData(0, 0, w, h), d = im.data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, u = x / w, edge = Math.pow(1 - u, 1.1), lace = clamp((f[i] * 0.7 + f2[i] * 0.5 - 0.5) * 3.2 + 0.2, 0, 1), a = lace * edge * (0.6 + 0.4 * rand()); d[i * 4] = 244; d[i * 4 + 1] = 249; d[i * 4 + 2] = 252; d[i * 4 + 3] = clamp(a * 255, 0, 255); }
      g.putImageData(im, 0, 0);
    });
  },
  sky(sunU, sunV) {                                 // equirectangular; v from lat -12 deg (bottom) to +90 (top)
    return make(2048, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#14508f"); gr.addColorStop(0.25, "#2f7bbd"); gr.addColorStop(0.55, "#74b0df"); gr.addColorStop(0.78, "#b6d6ec"); gr.addColorStop(0.88, "#d6e6ee"); gr.addColorStop(1, "#d3e0e6");
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      const sx = sunU * w, sy = (1 - sunV) * h;
      for (const [r, a] of [[700, 0.14], [300, 0.26], [110, 0.5], [30, 1]]) { const rg = g.createRadialGradient(sx, sy, 0, sx, sy, r); rg.addColorStop(0, `rgba(255,248,226,${a})`); rg.addColorStop(1, "rgba(255,248,226,0)"); g.fillStyle = rg; g.fillRect(sx - r, sy - r, r * 2, r * 2); }
      const rand = mulberry32(3), im = g.getImageData(0, 0, w, h), d = im.data; for (let i = 0; i < w * h; i++) { const v = (rand() - 0.5) * 3; d[i * 4] = clamp(d[i * 4] + v, 0, 255); d[i * 4 + 1] = clamp(d[i * 4 + 1] + v, 0, 255); d[i * 4 + 2] = clamp(d[i * 4 + 2] + v, 0, 255); } g.putImageData(im, 0, 0);   // dither: no banding
    }, { repeat: false });
  },
  /** cumulus layer: fractal density, bright sun-facing tops, grey flat bases, soft edges.  Wraps around the dome horizontally. */
  clouds(sunU = 0.2, sunV = 0.7) {
    return make(1024, 256, (g, w, h) => {
      const rand = mulberry32(81), f = fbm(w, h, 6, 6, 0.55, rand, 0.4), f2 = fbm(w, h, 14, 3, 0.5, rand, 0.4), im = g.getImageData(0, 0, w, h), d = im.data, dx = Math.round((sunU > 0.5 ? -1 : 1) * 0), sx = 3, sy = -4;
      const dens = (x, y) => { x = ((x % w) + w) % w; y = clamp(y, 0, h - 1); const i = y * w + x; return f[i] * 0.78 + f2[i] * 0.3; };
      for (let y = 0; y < h; y++) {
        const lat = y / h, band = sm01(lat / 0.12) * (1 - sm01((lat - 0.55) / 0.3));            // lat is dome height from the top: keep clouds at mid/low elevations
        for (let x = 0; x < w; x++) {
          const i = y * w + x, D = dens(x, y), cover = 0.5, a = sm01((D - cover) / 0.2) * band;
          const lit = clamp(0.62 + (D - dens(x + sx, y + sy)) * 5.5 + (1 - lat) * 0.1, 0.35, 1.15), base = mix([132, 148, 172], [255, 255, 252], clamp(lit, 0, 1));
          d[i * 4] = base[0]; d[i * 4 + 1] = base[1]; d[i * 4 + 2] = base[2]; d[i * 4 + 3] = clamp(a * 255 * 0.96, 0, 255);
        }
      }
      g.putImageData(im, 0, 0);
    }, { aniso: 2 });
  }
};
