// =========================================================================
// ha/shipModels.js — HEAVY AIR procedural ship builder (client only, same "simcade" art direction as the aircraft models, but with real ship anatomy)
// The hull is LOFTED from stations (sheer line, flared bow, rounded bilge, transom stern, bulwark); every other part is placed from the DECK PLAN in
// shipLayout.js — the same data the server's fire control uses — so nothing floats, nothing is inside anything else and every gun, torpedo tube and
// missile pod stands exactly where the physics thinks it stands.
// Local frame: +z = bow, +x = PORT (same as the server), y up, y = 0 at the waterline.
// =========================================================================
import * as THREE from "three";
import { Q } from "./quality.js";
import { hullHW, deckY, mountDims, torpDims, isPomPom, bbSpec } from "./shipLayout.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ paint ---------------------------------------------------------------
const NATION_PAINT = {
  usa:     { hull: 0x7f8c96, upper: 0x8f9ba4, dark: 0x4f5a63, deck: 0x6a6e70, accent: 0xb9c3ca },
  germany: { hull: 0x6e7884, upper: 0x7d8792, dark: 0x464f5a, deck: 0x5f6468, accent: 0xa9b3bd },
  ussr:    { hull: 0x77828a, upper: 0x8a949b, dark: 0x4c565c, deck: 0x666b6c, accent: 0xb5c0c6 },
  britain: { hull: 0x7b878f, upper: 0x8c979e, dark: 0x4d5760, deck: 0x686d70, accent: 0xb8c2c9 },
  japan:   { hull: 0x767f84, upper: 0x869094, dark: 0x4b5357, deck: 0x6b6a62, accent: 0xb0b8bb },
  china:   { hull: 0x85909a, upper: 0x95a0a8, dark: 0x535d66, deck: 0x6c7173, accent: 0xc2ccd2 }
};
const BOOT = 0x5a2b25;
export function nationPaint(def) { return NATION_PAINT[def.nation] || NATION_PAINT.usa; }
const matCache = new Map();
function mat(color, rough = 0.86, metal = 0.12, double = false) {
  const k = color + "_" + rough + "_" + double;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true, side: double ? THREE.DoubleSide : THREE.FrontSide }); matCache.set(k, m); }
  return m;
}
// painted-plate texture for the hull sides (same procedural-canvas approach as the aircraft textures): panel seams, rivet rows, grime streaks, boot-top grime.
const hullTexCache = new Map();
function hullMaterial(paint) {
  let m = hullTexCache.get(paint.hull);
  if (m) return m;
  let tex = null;
  try {
    const W = 512, H = 128, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const hex = (c) => "#" + c.toString(16).padStart(6, "0");
    g.fillStyle = hex(paint.hull); g.fillRect(0, 0, W, H);
    let seed = 91; const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? "255,255,255" : "0,0,0"},${0.02 + R() * 0.035})`; g.fillRect(R() * W, R() * H, 8 + R() * 60, 4 + R() * 26); }      // paint mottling
    g.strokeStyle = "rgba(20,26,32,0.38)"; g.lineWidth = 1.1;
    for (let x = 0; x <= W; x += W / 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }                                                   // frames / vertical plate seams
    for (const y of [H * 0.34, H * 0.68]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }                                                  // strakes
    g.fillStyle = "rgba(25,30,36,0.30)";
    for (let y = 8; y < H; y += H / 3) for (let x = 3; x < W; x += 6) g.fillRect(x, y, 1.4, 1.4);                                                      // rivet rows
    for (let i = 0; i < 38; i++) { const x = R() * W, h = 10 + R() * 50, gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(40,28,20,0.34)"); gr.addColorStop(1, "rgba(40,28,20,0)"); g.fillStyle = gr; g.fillRect(x, 0, 2 + R() * 3, h); }   // rust / grime streaks from the deck edge
    const bt = g.createLinearGradient(0, H * 0.78, 0, H); bt.addColorStop(0, "rgba(10,14,18,0)"); bt.addColorStop(1, "rgba(10,14,18,0.55)"); g.fillStyle = bt; g.fillRect(0, H * 0.78, W, H * 0.22);   // waterline staining
    tex = new THREE.CanvasTexture(cv);
    if (THREE.RepeatWrapping !== undefined) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; }
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  } catch (e) { tex = null; }
  m = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : paint.hull, map: tex || null, roughness: 0.82, metalness: 0.14, flatShading: false, side: THREE.DoubleSide });
  hullTexCache.set(paint.hull, m);
  return m;
}
// ------------------------------------------------------------------ plating textures: superstructure (cabins, bridge, deckhouses, turrets, funnels) and decks ----------
// The lofted parts carry no UVs, so these materials are BOX-MAPPED in the shader from the OBJECT-space position (the pattern stays glued to the ship while it rolls,
// walls get (horizontal, height), roofs / decks get (x, z)). Each surface kind is one RGB data texture: R = paint tone (divided by its average, so the ship keeps its
// colour), G = height (bump: weld beads, rivets, the "hungry horse" dishing of the plates between the frames, non-skid grain, the caulked seams of a planked deck),
// B = rust. Close up the bump gives real relief; far away it fades to the plain paint (no shimmer, same silhouette colour).
const PT_N = () => ((Q.mapTex || 1024) >= 1280 ? 1024 : 512);
const ptTex = new Map();
function ptRng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function ptLayers(n) {                                                       // three grey canvases: tone (128 = average), height (128 = flat), rust (0 = none)
  const mk = (fill) => { const c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d"); g.fillStyle = fill; g.fillRect(0, 0, n, n); return g; };
  return { T: mk("rgb(128,128,128)"), H: mk("rgb(128,128,128)"), R: mk("rgb(0,0,0)") };
}
const ptGrey = (v, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
function ptLine(g, x0, y0, x1, y1, w, col) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
function ptWrapRect(g, n, x, y, w, h) { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) if (x + ox < n && x + ox + w > 0 && y + oy < n && y + oy + h > 0) g.fillRect(x + ox, y + oy, w, h); }
function ptBlob(g, n, x, y, r, col0, col1) {                                 // soft round stain, wrapped across the tile edges
  for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
    const cx = x + ox, cy = y + oy; if (cx + r < 0 || cx - r > n || cy + r < 0 || cy - r > n) continue;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, col0); gr.addColorStop(1, col1); g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}
function ptStreak(g, n, x, y, w, len, rgb, a) {                              // a run-down streak (canvas down = world down), fading out
  const gr = g.createLinearGradient(0, y, 0, y + len); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; ptWrapRect(g, n, x - w / 2, y, w, len);
}
// pack the three layers into one texture; extra(h, i, x, y) can add analytic relief; the height gets a 1-texel blur so the bump is smooth
function ptPack(L, n, extra, noiseT, noiseH, seed) {
  const R = ptRng(seed), t = L.T.getImageData(0, 0, n, n).data, hD = L.H.getImageData(0, 0, n, n).data, r = L.R.getImageData(0, 0, n, n).data;
  const h = new Float32Array(n * n), tmp = new Float32Array(n * n);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) h[i] = hD[i * 4] + (extra ? extra(x, y) : 0) + (R() - 0.5) * noiseH;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; tmp[i] = (h[y * n + ((x + n - 1) % n)] + h[i] * 2 + h[y * n + ((x + 1) % n)]) * 0.25; }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; h[i] = (tmp[((y + n - 1) % n) * n + x] + tmp[i] * 2 + tmp[((y + 1) % n) * n + x]) * 0.25; }
  const cv = document.createElement("canvas"); cv.width = cv.height = n;
  const g = cv.getContext("2d"), img = g.createImageData(n, n), o = img.data;
  let sum = 0;
  for (let i = 0; i < n * n; i++) {
    const tv = clamp(t[i * 4] + (R() - 0.5) * noiseT, 1, 255);
    o[i * 4] = tv; o[i * 4 + 1] = clamp(h[i], 0, 255); o[i * 4 + 2] = r[i * 4]; o[i * 4 + 3] = 255; sum += tv;
  }
  g.putImageData(img, 0, 0);
  return { cv, avg: sum / (n * n) / 255 };
}
// --- walls: welded (or riveted) steel plates on vertical frames ---
function ptWall(n, riv) {
  const L = ptLayers(n), R = ptRng(riv ? 4711 : 1307), k = n / 9.6, rowH = 2.4 * k, rows = 4;    // tile = 9.6 m; plate rows 2.4 m high (one deck)
  for (let i = 0; i < 260; i++) { const v = R() < 0.5 ? 255 : 0; ptBlob(L.T, n, R() * n, R() * n, (0.4 + R() * 2.2) * k, ptGrey(v, 0.035 + R() * 0.05), ptGrey(v, 0)); }   // paint mottling / touch-ups
  const seamsV = [];
  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH, m = 4 + Math.floor(R() * 2); let x = R() * n * 0.2;
    const xs = []; for (let j = 0; j < m; j++) { xs.push(x); x += n / m * (0.8 + R() * 0.4); }
    for (let j = 0; j < m; j++) {                                            // per-plate tone (each plate was painted / touched up separately)
      const a = xs[j], b = j + 1 < m ? xs[j + 1] : xs[0] + n, v = R() < 0.5 ? 255 : 0;
      L.T.fillStyle = ptGrey(v, 0.02 + R() * 0.045); ptWrapRect(L.T, n, a, y0, b - a, rowH);
      seamsV.push([a, y0]);
    }
  }
  const bead = Math.max(1.4, 0.016 * k);
  for (let r = 0; r <= rows; r++) {                                          // horizontal seams (one per deck level): grime collects on the lap, runs down below it
    const y = r * rowH;
    if (r > 0) { const gr = L.T.createLinearGradient(0, y - 0.35 * k, 0, y); gr.addColorStop(0, ptGrey(0, 0)); gr.addColorStop(1, ptGrey(0, 0.16)); L.T.fillStyle = gr; L.T.fillRect(0, y - 0.35 * k, n, 0.35 * k); }
    ptLine(L.T, 0, y, n, y, bead * 2.2, ptGrey(70, 0.55)); ptLine(L.H, 0, y, n, y, bead * 2.4, ptGrey(205)); ptLine(L.H, 0, y + bead * 1.6, n, y + bead * 1.6, bead, ptGrey(150));
  }
  for (const [x, y0] of seamsV) for (const ox of [-n, 0, n]) {              // vertical butt seams
    ptLine(L.T, x + ox, y0, x + ox, y0 + rowH, bead * 1.8, ptGrey(78, 0.5)); ptLine(L.H, x + ox, y0, x + ox, y0 + rowH, bead * 2, ptGrey(200));
  }
  if (riv) {                                                                 // riveted ship: double rows of round heads along every seam
    const pitch = 0.085 * k, rr = Math.max(1.1, 0.012 * k);
    const dot = (x, y) => { L.H.fillStyle = ptGrey(240); L.H.beginPath(); L.H.arc(x, y, rr, 0, 6.2832); L.H.fill(); L.T.fillStyle = ptGrey(96, 0.35); L.T.fillRect(x - rr * 0.4, y + rr * 0.5, rr * 0.8, rr); };
    for (let r = 0; r < rows; r++) for (const dy of [-0.045, 0.045]) for (let x = 0; x < n; x += pitch) dot(x, (r * rowH + dy * k + n) % n);
    for (const [x, y0] of seamsV) for (const dx of [-0.045, 0.045]) for (let y = y0 + pitch; y < y0 + rowH - pitch * 0.5; y += pitch) dot((x + dx * k + n) % n, y);
  }
  for (let i = 0; i < 150; i++) {                                            // rain grime: long faint dark streaks below the seams
    const y = Math.floor(R() * rows) * rowH + bead, x = R() * n;
    ptStreak(L.T, n, x, y, (0.03 + R() * 0.16) * k, (0.4 + R() * 1.9) * k, "20,22,24", 0.05 + R() * 0.12);
  }
  for (let i = 0; i < 46; i++) {                                             // rust: weeping from a seam or a fitting, a few blooms
    const s = seamsV[Math.floor(R() * seamsV.length)], onV = R() < 0.5;
    const x = onV ? s[0] + (R() - 0.5) * 0.06 * k : R() * n, y = onV ? s[1] + R() * rowH : Math.floor(R() * rows) * rowH + bead;
    const w = (0.012 + R() * 0.035) * k, len = (0.25 + R() * 1.3) * k;
    ptBlob(L.R, n, x, y, w * 1.6, ptGrey(255, 0.55), ptGrey(255, 0)); ptStreak(L.R, n, x, y, w, len, "255,255,255", 0.25 + R() * 0.4);
  }
  for (let i = 0; i < 220; i++) {                                            // chipped paint: tiny pits with a fleck of rust, scuffs a shade lighter
    const x = R() * n, y = R() * n, s = (0.006 + R() * 0.02) * k;
    L.H.fillStyle = ptGrey(100); L.H.fillRect(x, y, s, s * (0.6 + R()));
    if (R() < 0.35) { L.R.fillStyle = ptGrey(255, 0.7); L.R.fillRect(x, y, s, s); } else { L.T.fillStyle = ptGrey(255, 0.12); L.T.fillRect(x - s, y, s * 3, s * 0.8); }
  }
  // the frames behind the plating (every 0.6 m) make each plate dish in slightly between them ("hungry horse" look) — strongest mid-row
  const fr = 0.6 * k;
  return ptPack(L, n, (x, y) => -26 * Math.sin(Math.PI * ((x % fr) / fr)) * (0.55 + 0.45 * Math.sin(Math.PI * ((y % rowH) / rowH))), 5, 4, 99);
}
// --- roofs / deck steel: welded plates with a non-skid grain, scuffs and puddle stains ---
function ptNonSkid(n, plateW, plateL, tileM, seed) {
  const L = ptLayers(n), R = ptRng(seed), k = n / tileM, bead = Math.max(1.3, 0.014 * k);
  for (let i = 0; i < 180; i++) { const v = R() < 0.55 ? 255 : 0; ptBlob(L.T, n, R() * n, R() * n, (0.3 + R() * 1.8) * k, ptGrey(v, 0.03 + R() * 0.05), ptGrey(v, 0)); }
  for (let i = 0; i < 40; i++) ptBlob(L.T, n, R() * n, R() * n, (0.4 + R() * 1.2) * k, ptGrey(10, 0.05 + R() * 0.05), ptGrey(10, 0));       // dried puddles / oil
  const cols = Math.round(tileM / plateW), rows = Math.round(tileM / plateL);
  for (let c = 0; c <= cols; c++) { const x = c * n / cols; ptLine(L.T, x, 0, x, n, bead * 2, ptGrey(70, 0.45)); ptLine(L.H, x, 0, x, n, bead * 2, ptGrey(196)); }
  for (let c = 0; c < cols; c++) for (let r = 0; r <= rows; r++) {
    const x0 = c * n / cols, y = (r + (c % 2) * 0.5) * n / rows;                                                                             // staggered butts
    ptLine(L.T, x0, y, x0 + n / cols, y, bead * 2, ptGrey(70, 0.45)); ptLine(L.H, x0, y, x0 + n / cols, y, bead * 2, ptGrey(196));
    if (R() < 0.45) { ptBlob(L.R, n, x0 + R() * n / cols, y, (0.03 + R() * 0.12) * k, ptGrey(255, 0.55), ptGrey(255, 0)); }
  }
  for (let i = 0; i < 26; i++) {                                             // worn walkways: lighter, smoother scuff bands
    const x = R() * n, y = R() * n, w = (0.3 + R() * 0.6) * k, l = (1 + R() * 3) * k;
    L.T.fillStyle = ptGrey(255, 0.035 + R() * 0.035); ptWrapRect(L.T, n, x, y, w, l);
  }
  return ptPack(L, n, null, 9, 34, seed + 7);
}
// --- planked wood deck (teak / hinoki): planks run fore-and-aft (canvas y = ship z), caulked seams, staggered butts ---
function ptWood(n) {
  const L = ptLayers(n), R = ptRng(2024), cols = 40, pw = n / cols, caulk = Math.max(1.6, pw * 0.09);
  for (let c = 0; c < cols; c++) {
    const x0 = c * pw; let y = R() * n * 0.6; const plen = n * (0.5 + R() * 0.25);
    for (let seg = 0; y < n * 1.6; seg++) {
      const v = R() < 0.5 ? 255 : 0, a = 0.04 + R() * 0.12, h0 = 128 + (R() - 0.5) * 16;
      L.T.fillStyle = ptGrey(v, a); ptWrapRect(L.T, n, x0, y, pw, plen);
      L.H.fillStyle = ptGrey(h0); ptWrapRect(L.H, n, x0 + caulk * 0.5, y, pw - caulk, plen);
      for (let gi = 0; gi < 7; gi++) {                                        // grain: long thin wavering lines along the plank
        const gx = x0 + caulk + R() * (pw - caulk * 2), dark = R() < 0.6;
        L.T.strokeStyle = ptGrey(dark ? 30 : 255, 0.06 + R() * 0.08); L.T.lineWidth = 0.6 + R() * 1.1; L.T.beginPath();
        for (let t = 0; t <= 8; t++) { const yy = y + plen * t / 8, xx = gx + Math.sin(t * 1.3 + gi) * pw * 0.05; if (t === 0) L.T.moveTo(xx, ((yy % n) + n) % n); else L.T.lineTo(xx, ((yy % n) + n) % n); }
        L.T.stroke();
      }
      if (R() < 0.25) ptBlob(L.T, n, x0 + R() * pw, y + R() * plen, pw * (0.12 + R() * 0.2), ptGrey(25, 0.45), ptGrey(25, 0));                       // knot
      for (const by of [y + pw * 0.35, y + plen - pw * 0.35]) for (const bx of [x0 + pw * 0.3, x0 + pw * 0.7]) { L.T.fillStyle = ptGrey(255, 0.22); L.T.beginPath(); L.T.arc(bx, ((by % n) + n) % n, pw * 0.07, 0, 6.2832); L.T.fill(); }   // bungs over the bolts
      const yb = ((y % n) + n) % n;
      L.T.fillStyle = ptGrey(18, 0.9); L.T.fillRect(x0, yb - caulk * 0.5, pw, caulk); L.H.fillStyle = ptGrey(40); L.H.fillRect(x0, yb - caulk * 0.5, pw, caulk);   // butt joint
      y += plen;
    }
    L.T.fillStyle = ptGrey(18, 0.92); L.T.fillRect(x0 - caulk * 0.5, 0, caulk, n); L.H.fillStyle = ptGrey(36); L.H.fillRect(x0 - caulk * 0.5, 0, caulk, n);     // caulked seam (pitch)
    if (c === 0) { L.T.fillRect(n - caulk * 0.5, 0, caulk, n); L.H.fillRect(n - caulk * 0.5, 0, caulk, n); }
  }
  for (let i = 0; i < 70; i++) { const v = R() < 0.6 ? 255 : 0; ptBlob(L.T, n, R() * n, R() * n, (0.05 + R() * 0.2) * n, ptGrey(v, 0.04 + R() * 0.05), ptGrey(v, 0)); }   // sun bleaching / scrubbing
  return ptPack(L, n, (x) => { const f = (x % pw) / pw; return 7 * Math.sin(Math.PI * f); }, 8, 5, 77);   // a slight crown on every plank
}
function ptTexture(kind) {                                                   // cached THREE texture + its tone average (null when there is no canvas)
  let e = ptTex.get(kind);
  if (e !== undefined) return e;
  e = null;
  try {
    const n = PT_N();
    const r = kind === "wallR" ? ptWall(n, true) : kind === "wallW" ? ptWall(n, false) : kind === "roof" ? ptNonSkid(n, 2.4, 3.6, 7.2, 311)
      : kind === "deckS" ? ptNonSkid(n, 2.0, 6.0, 12, 913) : ptWood(n);
    const t = new THREE.CanvasTexture(r.cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    if (THREE.NoColorSpace !== undefined) t.colorSpace = THREE.NoColorSpace;      // data, not colour
    t.needsUpdate = true;
    e = { t, avg: r.avg };
  } catch (err) { e = null; }
  ptTex.set(kind, e);
  return e;
}
const PT_VS_COMMON = "\nvarying vec3 vHsP;";
const PT_VS_BEGIN = "\nvHsP = transformed;";
const PT_FS_COMMON = `
varying vec3 vHsP;
uniform sampler2D tHsSide; uniform sampler2D tHsTop;
uniform vec3 uHsS;          // wall tile (m), roof tile across (x), roof tile along (z)
uniform vec4 uHsK;          // bump strength, rust strength, wall tone average, roof tone average
uniform vec3 uHsRust;
vec3 hsPerturb(vec3 sp, vec3 sn, vec2 dH) {
  vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp));
  vec3 r1 = cross(sy, sn), r2 = cross(sn, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * sn - sign(det) * (dH.x * r1 + dH.y * r2));
}`;
const PT_FS_MAP = `
  vec3 hsN = abs(normalize(cross(dFdx(vHsP), dFdy(vHsP))));
  bool hsTop = hsN.y > 0.72;
  vec3 hsA = texture2D(tHsTop, vHsP.xz / uHsS.yz).rgb;
  vec3 hsB = texture2D(tHsSide, (hsN.x > hsN.z ? vHsP.zy : vHsP.xy) / uHsS.x).rgb;
  vec3 hsT = hsTop ? hsA : hsB;
  float hsDist = length(vViewPosition);
  float hsNear = 1.0 - smoothstep(300.0, 1100.0, hsDist);
  diffuseColor.rgb *= mix(1.0, hsT.r / (hsTop ? uHsK.w : uHsK.z), hsNear);
  float hsRust = clamp(hsT.b * uHsK.y * hsNear, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uHsRust * (0.55 + 0.7 * hsT.r), hsRust);
  vec2 hsD = vec2(dFdx(hsT.g), dFdy(hsT.g)) * uHsK.x * (1.0 - smoothstep(50.0, 420.0, hsDist));`;
const PT_FS_ROUGH = "\nroughnessFactor = clamp(roughnessFactor + hsRust * 0.12, 0.04, 1.0);";
const PT_FS_NORMAL = "\nnormal = hsPerturb(-vViewPosition, normal, hsD);";
// MeshStandardMaterial with the plating patch. A subclass (not an onBeforeCompile closure) so material.clone() — used by the ship skins — keeps the texture.
class PlateMaterial extends THREE.MeshStandardMaterial {
  constructor(params) { super(params); this.hsU = null; }
  copy(src) { super.copy(src); this.hsU = src.hsU || null; return this; }
  onBeforeCompile(sh) {
    if (!this.hsU) return;
    Object.assign(sh.uniforms, this.hsU);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>" + PT_VS_COMMON).replace("#include <begin_vertex>", "#include <begin_vertex>" + PT_VS_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>" + PT_FS_COMMON)
      .replace("#include <map_fragment>", "#include <map_fragment>" + PT_FS_MAP)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>" + PT_FS_ROUGH)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>" + PT_FS_NORMAL);
  }
  customProgramCacheKey() { return this.hsU ? "haPlate1" : ""; }
}
// side / top: texture kinds; bump, rust: strengths. Same colour = same role for the skins (shipSkinPaint matches materials by their colour).
const plateCache = new Map();
function plateMat(color, side, top, rough = 0.86, metal = 0.12, double = false, bump = 3.0, rust = 0.85) {
  const key = `${color}_${side}_${top}_${rough}_${metal}_${double}`;
  let m = plateCache.get(key);
  if (m) return m;
  const S = ptTexture(side), T = ptTexture(top);
  if (!S || !T) { m = mat(color, rough, metal, double); plateCache.set(key, m); return m; }
  m = new PlateMaterial({ color, roughness: rough, metalness: metal, flatShading: true, side: double ? THREE.DoubleSide : THREE.FrontSide });
  const tile = (k) => (k === "wood" ? [6, 12] : k === "deckS" ? [12, 12] : [7.2, 7.2]);
  const tt = tile(top);
  m.hsU = {
    tHsSide: { value: S.t }, tHsTop: { value: T.t },
    uHsS: { value: new THREE.Vector3(9.6, tt[0], tt[1]) },
    uHsK: { value: new THREE.Vector4(bump, rust, S.avg, T.avg) },
    uHsRust: { value: new THREE.Color(0x6b3a1c) }
  };
  plateCache.set(key, m);
  return m;
}
const wallKind = (def) => ((def.year || 1945) < 1950 ? "wallR" : "wallW");     // riveted plating up to the end of the war era, welded after
const deckMat = (paint) => (isWoodDeck(paint.deck) ? plateMat(paint.deck, "wallW", "wood", 0.95, 0.05, true, 2.6, 0) : plateMat(paint.deck, "wallW", "deckS", 0.95, 0.05, true, 2.0, 0.5));
const isWoodDeck = (c) => (((c >> 16) & 255) - (c & 255)) > 18;          // warm brown deck colour = planked (the battleship specs); grey = painted steel
const MAT_GUN = () => mat(0x2d343b, 0.6, 0.45);
const MAT_TUBE = () => mat(0x39424a, 0.65, 0.4);
const MAT_GLASS = () => mat(0x1b2733, 0.3, 0.2);
const MAT_SMOKE_STACK = () => mat(0x1d2024, 0.9, 0.05);

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

// ------------------------------------------------------------------ lofted hull ---------------------------------------------------------
function meshFrom(pos, idx, material, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  if (uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
function hullMeshes(def, paint) {
  const L = def.length, B = def.beam, DR = Math.max(1.0, def.draft), cls = def.cls;
  const bsp = bbSpec(def);
  const N = cls === "pt" ? 16 : cls === "bb" && L > 150 ? 40 : 26;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = -L / 2 + L * (0.5 - 0.5 * Math.cos(Math.PI * u)), zn = 2 * z / L;
    const wD = hullHW(def, z), yD = deckY(def, z);
    let half;
    if (cls === "pt") {
      const dK = 1 - 0.5 * Math.pow(Math.max(0, zn), 1.3) - 0.12 * Math.pow(Math.max(0, -zn), 2);
      half = [[wD, yD], [wD * 0.985, 0], [wD * 0.90, -DR * 0.52 * dK], [0, -DR * dK]];
    } else {
      const dK = 1 - 0.6 * Math.pow(Math.abs(zn), 2.6);
      const flare = (bsp ? bsp.flare : cls === "ca" || cls === "bb" ? 0.11 : 0.14) * Math.pow(Math.max(0, zn), 1.5) + 0.03 * Math.pow(Math.max(0, -zn), 2);
      const wW = wD * (1 - flare);
      half = [[wD, yD], [wW, 0], [wW * 0.95, -DR * dK * 0.42], [wW * 0.72, -DR * dK * 0.82], [0, -DR * dK]];
    }
    // raked stem and a slightly raked transom: the keel line sits further aft at the bow than the deck edge does
    const bowK = Math.pow(Math.max(0, (zn - 0.50) / 0.50), 1.15), sternK = Math.pow(Math.max(0, (-zn - 0.8) / 0.2), 1.2);
    const rk = (y) => -(yD - y) * (cls === "pt" ? 0.22 : bsp ? bsp.rake : def.year >= 1960 ? 0.46 : 0.40) * bowK + (yD - y) * 0.08 * sternK;
    const left = half.map(([w, y]) => [w, y, z + rk(y)]);
    const right = half.slice(0, -1).reverse().map(([w, y]) => [-w, y, z + rk(y)]);
    rings.push(left.concat(right));
  }
  const M = rings[0].length, pos = [], uvs = [];
  for (let i = 0; i < rings.length; i++) for (let j = 0; j < M; j++) { const p = rings[i][j]; pos.push(p[0], p[1], p[2]); uvs.push(i / N * (L / 30), (j === 0 || j === M - 1) ? 0 : 1); }
  const up = [], lo = [], quad = (arr, a, b, c, d) => { arr.push(a, b, c, a, c, d); };
  for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) {
    const a = i * M + j, b = (i + 1) * M + j, c = (i + 1) * M + j + 1, d = i * M + j + 1;
    quad(j === 0 || j === M - 2 ? up : lo, a, b, c, d);
  }
  // transom (stern cap)
  const cIdx = pos.length / 3; { let cx = 0, cy = 0, cz = 0; for (const p of rings[0]) { cx += p[0]; cy += p[1]; cz += p[2]; } pos.push(cx / M, cy / M, cz / M); }
  for (let j = 0; j < M - 1; j++) up.push(cIdx, j, j + 1);
  up.push(cIdx, M - 1, 0);
  const hullUp = meshFrom(pos, up, hullMaterial(paint), uvs);
  const hullLo = meshFrom(pos, lo, mat(BOOT, 0.95, 0.05, true));
  // deck (with a little camber) and the bulwark rim
  const dp = [], di = [], rp = [], ri = [];
  const bul = cls === "pt" ? 0.22 : 0.5;
  for (let i = 0; i <= N; i++) {
    const z = rings[i][0][2], wD = rings[i][0][0], yD = rings[i][0][1];
    dp.push(wD, yD, z, 0, yD + 0.10, z, -wD, yD, z);
    const wi = Math.max(0, wD - 0.14);
    rp.push(wD, yD, z, wD, yD + bul, z, wi, yD + bul, z, wi, yD, z);                    // port rim: outer bottom, outer top, inner top, inner bottom
    rp.push(-wD, yD, z, -wD, yD + bul, z, -wi, yD + bul, z, -wi, yD, z);                // starboard rim
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3, b = (i + 1) * 3;
    quad(di, a, b, b + 1, a + 1); quad(di, a + 1, b + 1, b + 2, a + 2);
    for (const side of [0, 4]) for (let k = 0; k < 3; k++) {
      const p0 = i * 8 + side + k, p1 = i * 8 + side + k + 1, q0 = (i + 1) * 8 + side + k, q1 = (i + 1) * 8 + side + k + 1;
      quad(ri, p0, q0, q1, p1);
    }
  }
  const deck = meshFrom(dp, di, deckMat(paint));
  const rim = meshFrom(rp, ri, mat(paint.accent, 0.85, 0.1, true));
  return [hullLo, hullUp, deck, rim];
}


// ------------------------------------------------------------------ geometry accumulator ------------------------------------------------------
// Every static part of a ship (superstructure, funnels, masts, rails, vents ...) is emitted as plain triangles into ONE bucket per material, so a ship with
// hundreds of parts is only ~12 draw calls. Primitives are lofts between rings, which makes tapered / raked / faceted shapes as cheap as boxes.
// Winding is fixed automatically (every face is oriented away from the primitive's own centre), so no primitive can come out inside-out.
const PI = Math.PI;
class Acc {
  constructor() { this.map = new Map(); this.xf = null; }
  with(t, fn) {                                           // local transform: Rz, then Rx, then Ry, then translate (nestable)
    const prev = this.xf, x = t.x || 0, y = t.y || 0, z = t.z || 0, rx = t.rx || 0, ry = t.ry || 0, rz = t.rz || 0;
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    const loc = (p) => {
      const a1 = p[0] * cz - p[1] * sz, b1 = p[0] * sz + p[1] * cz, c1 = p[2];
      const b2 = b1 * cx - c1 * sx, c2 = b1 * sx + c1 * cx;
      return [a1 * cy + c2 * sy + x, b2 + y, -a1 * sy + c2 * cy + z];
    };
    this.xf = prev ? (p) => prev(loc(p)) : loc;
    fn();
    this.xf = prev;
  }
  _b(m) { let b = this.map.get(m); if (!b) { b = []; this.map.set(m, b); } return b; }
  tri(m, a, b, c, ref) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-12) return;
    if (nx * (a[0] - ref[0]) + ny * (a[1] - ref[1]) + nz * (a[2] - ref[2]) < 0) { const t = b; b = c; c = t; }
    const out = this._b(m), f = this.xf;
    for (const p of [a, b, c]) { const q = f ? f(p) : p; out.push(q[0], q[1], q[2]); }
  }
  quad(m, a, b, c, d, ref) { this.tri(m, a, b, c, ref); this.tri(m, a, c, d, ref); }
  fan(m, R, ref) {
    let cx = 0, cy = 0, cz = 0; for (const q of R) { cx += q[0]; cy += q[1]; cz += q[2]; } const c = [cx / R.length, cy / R.length, cz / R.length];
    for (let i = 0; i < R.length; i++) this.tri(m, c, R[i], R[(i + 1) % R.length], ref);
  }
  loft(m, A, B, caps = 3, ref = null) {                   // side faces between two rings with the same point count (+ optional end caps)
    const n = A.length;
    if (!ref) { ref = [0, 0, 0]; for (const q of A.concat(B)) { ref[0] += q[0]; ref[1] += q[1]; ref[2] += q[2]; } ref = [ref[0] / (2 * n), ref[1] / (2 * n), ref[2] / (2 * n)]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.quad(m, A[i], A[j], B[j], B[i], ref); }
    if (caps & 1) this.fan(m, A, ref);
    if (caps & 2) this.fan(m, B, ref);
  }
  hex(m, p) { this.loft(m, p.slice(0, 4), p.slice(4)); }  // 8 corners: 0..3 bottom ring, 4..7 top ring (same order)
  box(m, cx, cy, cz, w, h, d) { this.bx(m, cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2, cz - d / 2, cz + d / 2); }
  bx(m, x0, x1, y0, y1, z0, z1) { this.hex(m, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]); }
  cyl(m, x, y, z, rb, rt, h, seg = 10, sx = 1, sz = 1, slant = 0, caps = 2) {          // vertical (optionally elliptic, optionally cut at a slant) frustum standing on y
    const A = [], B = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * PI * 2, c = Math.cos(a), s = Math.sin(a); A.push([x + c * rb * sx, y, z + s * rb * sz]); B.push([x + c * rt * sx, y + h + slant * s * rt * sz, z + s * rt * sz]); }
    this.loft(m, A, B, caps);
  }
  cylZ(m, cx, cy, cz, r, len, seg = 8, rt = null) { this.with({ x: cx, y: cy, z: cz, rx: PI / 2 }, () => this.cyl(m, 0, -len / 2, 0, r, rt == null ? r : rt, len, seg)); }
  cylX(m, cx, cy, cz, r, len, seg = 8) { this.with({ x: cx, y: cy, z: cz, rz: -PI / 2 }, () => this.cyl(m, 0, -len / 2, 0, r, r, len, seg)); }
  sph(m, x, y, z, r, seg = 9, rings = 5, sx = 1, sy = 1, sz = 1) {
    const R = [];
    for (let k = 0; k <= rings; k++) { const th = k / rings * PI, ry = Math.sin(th) * r, yy = Math.cos(th) * r, ring = []; for (let i = 0; i < seg; i++) { const a = i / seg * PI * 2; ring.push([x + Math.cos(a) * ry * sx, y + yy * sy, z + Math.sin(a) * ry * sz]); } R.push(ring); }
    for (let k = 0; k < rings; k++) this.loft(m, R[k], R[k + 1], 0, [x, y, z]);
  }
  poly(m, pts, y0, y1, pts1 = null) {                      // convex polygon [x,z] extruded from y0 to y1 (pts1 = a different outline on top -> a frustum)
    const A = pts.map((p) => [p[0], y0, p[1]]), B = (pts1 || pts).map((p) => [p[0], y1, p[1]]);
    this.loft(m, A, B);
  }
  rail(m, x0, z0, x1, z1, y, h = 0.9, th = 0.045, post = 2.6) {   // stanchions + a top and a mid rail along a deck line
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz); if (len < 0.2) return;
    const ry = Math.atan2(dx, dz), n = Math.max(1, Math.round(len / post));
    this.with({ x: (x0 + x1) / 2, y, z: (z0 + z1) / 2, ry }, () => {
      this.box(m, 0, h, 0, th, th, len); this.box(m, 0, h * 0.5, 0, th, th, len);
      for (let i = 0; i <= n; i++) this.box(m, 0, h / 2, -len / 2 + len * i / n, th * 1.2, h, th * 1.2);
    });
  }
  build(parent) {
    const meshes = [];
    for (const [m, arr] of this.map) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(arr), 3));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); parent.add(mesh); meshes.push(mesh);
    }
    return meshes;
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
const ringXZ = (y, zb, zf, hw) => [[-hw, y, zb], [hw, y, zb], [hw, y, zf], [-hw, y, zf]];

// ------------------------------------------------------------------ what each ship looks like ---------------------------------------------------
const PANEL_SHIPS = new Set(["usa_ticonderoga", "usa_burke1", "usa_burke2a", "usa_burke3", "jpn_kongo", "jpn_atago", "jpn_maya", "chn_type052c", "chn_type052d", "chn_type055"]);
const STEALTH_SHIPS = new Set(["usa_zumwalt", "uk_type45", "uk_type26", "uk_type31", "ger_f125", "ger_sachsen", "ger_braunschweig", "chn_type054a", "chn_type055", "chn_type052d", "jpn_mogamiffm", "usa_burke3", "jpn_maya", "chn_type056a", "ussr_gorshkov", "ussr_karakurt", "chn_houbei"]);
function looksOf(def) {
  const y = def.year, n = def.nation, cls = def.cls, modern = y >= 1960;
  const era = y < 1930 ? "ww1" : y < 1950 ? "ww2" : y < 1975 ? "cold" : "late";
  const panels = PANEL_SHIPS.has(def.id), stealth = STEALTH_SHIPS.has(def.id);
  let bridge, mast, funnel;
  if (cls === "pt") bridge = "pt";
  else if (stealth) bridge = "stealth";
  else if (modern) bridge = cls === "ca" ? "mod_ca" : "mod_dd";
  else bridge = cls === "bb" ? (y < 1900 ? "ww_ca" : "ww_bb") : cls === "ca" ? "ww_ca" : "ww_dd";
  if (cls === "pt") mast = "pole";
  else if (stealth) mast = "stealth";
  else if (modern) mast = n === "ussr" || n === "china" ? (def.id === "ussr_slava" || def.id === "ussr_kirov1144" || def.id === "ussr_peter" ? "pylon" : "plated") : "plated";
  else if (n === "japan" && (cls === "ca" || cls === "bb")) mast = "pagoda";
  else if (n === "japan") mast = "pole";
  else if (cls === "ca" || cls === "bb") mast = n === "germany" || n === "britain" || n === "ussr" ? "tower" : (y < 1930 ? "tripod" : "lattice");
  else mast = y < 1930 ? "pole" : n === "germany" ? "tower" : "pole";
  if (y < 1930 && (cls === "ca" || cls === "bb") && n !== "japan") mast = "tripod";
  const bsp = bbSpec(def);
  if (bsp) { bridge = bsp.style; mast = bsp.mastKind; }                      // the real arrangement of the famous battleships
  if (modern) funnel = stealth ? "stealth" : (n === "ussr" || n === "china") && cls !== "pt" ? "sovbox" : "box";
  else funnel = n === "japan" ? "jp" : n === "germany" ? "ger" : n === "britain" ? "uk" : n === "ussr" ? "oval" : "oval";
  return { era, modern, panels, stealth, bridge, mast, funnel };
}
// tiers of the deckhouse, bottom -> top. f = [from, to] as a fraction of the house height, len / hw = footprint (fraction of the reserved block), rk = rake of the front face
const TIERS = {
  ww_dd:  [{ f: [0, 0.34], len: 1, hw: 1, rk: 0.05 }, { f: [0.34, 0.71], len: 0.84, hw: 0.88, rk: 0.30, win: 1, wing: 1 }, { f: [0.71, 1], len: 0.52, hw: 0.62, rk: 0.22, win: 1, open: 1 }],
  ww_ca:  [{ f: [0, 0.30], len: 1, hw: 1, rk: 0.04 }, { f: [0.30, 0.60], len: 0.88, hw: 0.9, rk: 0.26, win: 1, wing: 1 }, { f: [0.60, 0.80], len: 0.64, hw: 0.72, rk: 0.22, win: 1, wing: 1 }, { f: [0.80, 1], len: 0.42, hw: 0.52, rk: 0.15, win: 1 }],
  mod_dd: [{ f: [0, 0.32], len: 1, hw: 1, rk: 0.0 }, { f: [0.32, 0.64], len: 0.92, hw: 0.95, rk: 0.12 }, { f: [0.64, 0.90], len: 0.72, hw: 0.84, rk: 0.40, win: 1, wing: 1 }, { f: [0.90, 1], len: 0.55, hw: 0.66, rk: 0.15 }],
  bb_us:  [{ f: [0, 0.17], len: 1, hw: 1, rk: 0.02 }, { f: [0.17, 0.34], len: 0.92, hw: 0.92, rk: 0.04, win: 1, wing: 1 }, { f: [0.34, 0.48], len: 0.86, hw: 0.88, rk: 0.05, win: 1, wing: 1 }, { f: [0.48, 0.61], len: 0.80, hw: 0.82, rk: 0.07, win: 1, wing: 1 },
           { f: [0.61, 0.74], len: 0.70, hw: 0.72, rk: 0.08, win: 1, wing: 1 }, { f: [0.74, 0.87], len: 0.56, hw: 0.58, rk: 0.08, win: 1 }, { f: [0.87, 1], len: 0.40, hw: 0.44, rk: 0.06, win: 1 }],
  bb_jp:  [{ f: [0, 0.13], len: 1, hw: 1, rk: 0.03 }, { f: [0.13, 0.25], len: 0.74, hw: 0.70, rk: 0.05 }, { f: [0.25, 0.35], len: 0.97, hw: 0.94, rk: 0.08, win: 1, wing: 1 }, { f: [0.35, 0.47], len: 0.68, hw: 0.62, rk: 0.06, win: 1 },
           { f: [0.47, 0.57], len: 0.90, hw: 0.86, rk: 0.08, win: 1, wing: 1 }, { f: [0.57, 0.69], len: 0.62, hw: 0.56, rk: 0.06, win: 1 }, { f: [0.69, 0.79], len: 0.78, hw: 0.74, rk: 0.08, win: 1, wing: 1 },
           { f: [0.79, 0.90], len: 0.50, hw: 0.46, rk: 0.06, win: 1 }, { f: [0.90, 1], len: 0.64, hw: 0.60, rk: 0.05 }],
  bb_de:  [{ f: [0, 0.18], len: 1, hw: 1, rk: 0.03 }, { f: [0.18, 0.36], len: 0.84, hw: 0.86, rk: 0.22, win: 1, wing: 1 }, { f: [0.36, 0.53], len: 0.68, hw: 0.72, rk: 0.28, win: 1, wing: 1 }, { f: [0.53, 0.70], len: 0.54, hw: 0.58, rk: 0.24, win: 1, wing: 1 },
           { f: [0.70, 0.85], len: 0.44, hw: 0.48, rk: 0.18, win: 1 }, { f: [0.85, 1], len: 0.36, hw: 0.40, rk: 0.10 }],
  bb_uk:  [{ f: [0, 0.28], len: 1, hw: 1, rk: 0.03 }, { f: [0.28, 0.52], len: 0.82, hw: 0.88, rk: 0.12, win: 1, wing: 1 }, { f: [0.52, 0.76], len: 0.64, hw: 0.70, rk: 0.15, win: 1, wing: 1 }, { f: [0.76, 1], len: 0.46, hw: 0.52, rk: 0.10, win: 1 }],
  bb_ru:  [{ f: [0, 0.22], len: 1, hw: 1, rk: 0.03 }, { f: [0.22, 0.40], len: 0.80, hw: 0.82, rk: 0.06, win: 1, wing: 1 }, { f: [0.40, 0.56], len: 0.66, hw: 0.68, rk: 0.08, win: 1 }, { f: [0.56, 0.70], len: 0.54, hw: 0.56, rk: 0.08, win: 1, wing: 1 },
           { f: [0.70, 0.84], len: 0.44, hw: 0.46, rk: 0.06, win: 1 }, { f: [0.84, 1], len: 0.36, hw: 0.38, rk: 0.05 }],
  ww_bb:  [{ f: [0, 0.17], len: 1, hw: 1, rk: 0.03 }, { f: [0.17, 0.34], len: 0.90, hw: 0.92, rk: 0.10, win: 1, wing: 1 }, { f: [0.34, 0.50], len: 0.78, hw: 0.80, rk: 0.12, win: 1, wing: 1 },
           { f: [0.50, 0.66], len: 0.64, hw: 0.67, rk: 0.15, win: 1, wing: 1 }, { f: [0.66, 0.82], len: 0.50, hw: 0.54, rk: 0.14, win: 1, wing: 1 }, { f: [0.82, 1], len: 0.36, hw: 0.42, rk: 0.10, win: 1 }],
  mod_ca: [{ f: [0, 0.30], len: 1, hw: 1, rk: 0.0 }, { f: [0.30, 0.60], len: 0.93, hw: 0.95, rk: 0.12 }, { f: [0.60, 0.88], len: 0.74, hw: 0.85, rk: 0.40, win: 1, wing: 1 }, { f: [0.88, 1], len: 0.55, hw: 0.66, rk: 0.15 }],
  stealth:[{ f: [0, 0.50], len: 1, hw: 1, rk: 0.30, ins: 0.16 }, { f: [0.50, 1], len: 0.80, hw: 0.78, rk: 0.50, ins: 0.22, win: 1 }]
};

// ------------------------------------------------------------------ parts ---------------------------------------------------------------------
function director(A, M, x, y, z, k = 1, withRadar = false) {           // a gun director: drum, hood and the rangefinder tube across it
  A.cyl(M.up, x, y, z, 0.85 * k, 0.78 * k, 0.75 * k, 10);
  A.hex(M.dk, [[x - 0.95 * k, y + 0.75 * k, z - 0.9 * k], [x + 0.95 * k, y + 0.75 * k, z - 0.9 * k], [x + 0.95 * k, y + 0.75 * k, z + 0.9 * k], [x - 0.95 * k, y + 0.75 * k, z + 0.9 * k],
                [x - 0.8 * k, y + 1.45 * k, z - 0.85 * k], [x + 0.8 * k, y + 1.45 * k, z - 0.85 * k], [x + 0.8 * k, y + 1.45 * k, z + 0.45 * k], [x - 0.8 * k, y + 1.45 * k, z + 0.45 * k]]);
  A.cylX(M.steel, x, y + 1.0 * k, z - 0.1 * k, 0.09 * k, 3.4 * k, 6);
  for (const sx of [-1, 1]) A.sph(M.steel, x + sx * 1.7 * k, y + 1.0 * k, z - 0.1 * k, 0.17 * k, 6, 3);
  if (withRadar) A.box(M.dk, x, y + 1.0 * k, z + 1.0 * k, 1.1 * k, 0.7 * k, 0.16 * k);
}
function searchlight(A, M, x, y, z, k = 1) {
  A.box(M.dk, x, y + 0.2 * k, z, 0.3 * k, 0.4 * k, 0.3 * k);
  A.cylZ(M.steel, x, y + 0.6 * k, z, 0.3 * k, 0.5 * k, 8);
}
function radarGroup(M, kind, w) {                                           // rotating antennas (a Group so navalClient can spin them)
  const A = new Acc(), g = new THREE.Group();
  if (kind === "bed") {                                                      // WWII air-search "bedstead": a wide wire mattress on a hub
    const h = w * 0.55;
    A.box(M.dk, 0, h * 0.5 + 0.1, 0, w, 0.07, 0.12); A.box(M.dk, 0, h + 0.1, 0, w, 0.07, 0.12);
    for (const sx of [-1, 1]) A.box(M.dk, sx * w * 0.5, h * 0.5 + 0.1, 0, 0.07, h, 0.12);
    A.box(M.dk, 0, h * 0.5 + 0.1, 0, 0.05, h, 0.1);
    for (let i = 1; i < 4; i++) A.box(M.steel, 0, 0.1 + h * i / 4, -0.04, w * 0.98, 0.025, 0.04);
    A.cyl(M.dk, 0, 0, 0, 0.16, 0.2, 0.15, 6);
  } else if (kind === "dish") {                                              // surface-search drum + a short bar
    A.cyl(M.dk, 0, 0, 0, 0.18, 0.22, 0.25, 6); A.box(M.wh, 0, 0.45, 0, w, w * 0.22, w * 0.07);
  } else if (kind === "bar") {                                               // modern 2-D air-search: a curved bar on a pedestal
    A.cyl(M.dk, 0, 0, 0, 0.22, 0.3, 0.45, 8);
    A.hex(M.wh, [[-w / 2, 0.45, -0.2], [w / 2, 0.45, -0.2], [w / 2, 0.45, 0.25], [-w / 2, 0.45, 0.25], [-w / 2, 0.45 + w * 0.42, -0.08], [w / 2, 0.45 + w * 0.42, -0.08], [w / 2, 0.45 + w * 0.42, 0.2], [-w / 2, 0.45 + w * 0.42, 0.2]]);
  } else if (kind === "top") {                                               // Soviet 3-D "Top Sail / Top Plate": an inclined plate array
    A.cyl(M.dk, 0, 0, 0, 0.25, 0.32, 0.5, 8);
    A.with({ y: 0.5 + w * 0.18, rx: -0.45 }, () => A.box(M.wh, 0, 0, 0, w, w * 0.62, 0.22));
  } else { A.cyl(M.dk, 0, 0, 0, 0.14, 0.18, 0.2, 6); A.box(M.wh, 0, 0.25, 0, w, 0.12, 0.2); }
  A.build(g); return g;
}
// ---- masts ---------------------------------------------------------------------------------------------------------------------------------------
function whip(A, M, x, y, z, h) { A.cyl(M.dk, x, y, z, 0.025, 0.012, h, 4); }
function buildMast(C, m, main) {
  const { A, M, B, def, look, sup, ud } = C, x = m.x, z = m.z, y0 = m.base, h = m.h, cls = def.cls;
  const k = clamp(def.length / 120, 0.55, 1.7);
  const kind = m.kind || (main ? look.mast : "pole");
  const topRadar = (y, kindR, w) => { const r = radarGroup(M, kindR, w); r.position.set(x, y, z); sup.add(r); ud.radars.push(r); };
  const pennant = (y) => A.box(M.team, x, y, z - 0.5, 0.05, 0.55, 1.1);
  if (kind === "pole" || kind === "lattice") {
    const r0 = kind === "lattice" ? 0.24 : 0.16;
    A.cyl(M.dk, x, y0 - 0.2, z, r0, 0.07, h * 0.84 + 0.2, 7);
    A.cyl(M.dk, x, y0 + h * 0.84, z, 0.06, 0.025, h * 0.2, 5);
    if (!main) { A.box(M.dk, x, y0 + h * 0.62, z, Math.max(1.4, B * 0.24), 0.09, 0.09); whip(A, M, x, y0 + h, z, 1.8); pennant(y0 + h + 0.3); return; }
    A.box(M.dk, x, y0 + h * 0.60, z, Math.max(2.0, B * 0.40), 0.11, 0.11);
    A.box(M.dk, x, y0 + h * 0.74, z, Math.max(1.2, B * 0.22), 0.09, 0.09);
    if (!look.modern && cls !== "pt") {
      A.cyl(M.dk, x, y0 + h * 0.40, z, 0.5, 0.6, 0.75, 8);                       // crow's nest / fire-control top
      A.cyl(M.steel, x, y0 + h * 0.40 + 0.75, z, 0.62, 0.62, 0.06, 8);
    }
    if (kind === "lattice") { for (const sx of [-1, 1]) A.cyl(M.dk, x + sx * 0.5, y0 - 0.2, z - 0.1, 0.07, 0.04, h * 0.5, 5); }
    topRadar(y0 + h * 0.86, "bed", clamp(B * (kind === "lattice" ? 0.20 : 0.16), 1.5, 3.4) * clamp(k, 0.8, 1.2));
    if (cls !== "pt") topRadar(y0 + h * 0.62 + 0.1, "dish", 1.0 * clamp(k, 0.7, 1.3));
    whip(A, M, x, y0 + h * 1.02, z, 2.0); pennant(y0 + h * 1.04 + 0.3);
  } else if (kind === "tripod") {
    const sp = clamp(B * 0.10, 0.9, 2.2), top = y0 + h * 0.52;
    for (const [lx, lz] of [[-sp, -sp * 0.8], [sp, -sp * 0.8], [0, sp * 1.1]]) {
      A.loft(M.dk, [[x + lx - 0.1, y0, z + lz], [x + lx + 0.1, y0, z + lz], [x + lx + 0.1, y0, z + lz + 0.1], [x + lx - 0.1, y0, z + lz + 0.1]],
                   [[x - 0.07, top, z - 0.07], [x + 0.07, top, z - 0.07], [x + 0.07, top, z + 0.07], [x - 0.07, top, z + 0.07]]);
    }
    A.cyl(M.dk, x, top - 0.1, z, 0.9, 1.0, 0.55, 8); A.cyl(M.steel, x, top + 0.45, z, 1.05, 1.05, 0.07, 8);
    A.cyl(M.dk, x, top, z, 0.12, 0.05, h * 0.5, 6);
    A.box(M.dk, x, y0 + h * 0.8, z, Math.max(2.0, B * 0.36), 0.1, 0.1);
    if (main) topRadar(y0 + h * 0.9, "bed", clamp(B * 0.16, 1.4, 3.0));
    whip(A, M, x, y0 + h, z, 1.6); pennant(y0 + h + 0.2);
  } else if (kind === "tower") {
    const w = clamp(B * 0.11 + 0.5, 1.2, 3.0) * clamp(k, 0.8, 1.3);
    A.loft(M.up, ringXZ(y0 - 0.2, z - w * 0.8, z + w * 0.8, w * 0.8), ringXZ(y0 + h * 0.30, z - w * 0.62, z + w * 0.62, w * 0.62));
    A.bx(M.dk, x - w * 1.25, x + w * 1.25, y0 + h * 0.30, y0 + h * 0.33, z - w * 1.0, z + w * 1.0);
    A.rail(M.dk, x - w * 1.25, z - w * 1.0, x - w * 1.25, z + w * 1.0, y0 + h * 0.33, 0.8); A.rail(M.dk, x + w * 1.25, z - w * 1.0, x + w * 1.25, z + w * 1.0, y0 + h * 0.33, 0.8);
    A.loft(M.up, ringXZ(y0 + h * 0.33, z - w * 0.62, z + w * 0.62, w * 0.62), ringXZ(y0 + h * 0.58, z - w * 0.5, z + w * 0.5, w * 0.5));
    A.bx(M.dk, x - w * 1.4, x + w * 1.4, y0 + h * 0.58, y0 + h * 0.61, z - w * 1.1, z + w * 1.1);
    A.loft(M.gl, ringXZ(y0 + h * 0.61, z - w * 0.8, z + w * 0.9, w * 0.8), ringXZ(y0 + h * 0.74, z - w * 0.75, z + w * 0.85, w * 0.75));
    director(A, M, x, y0 + h * 0.74, z, clamp(w * 0.7, 0.7, 1.3), false);
    A.cyl(M.dk, x, y0 + h * 0.78, z, 0.1, 0.045, h * 0.28, 5);
    if (main) topRadar(y0 + h * 0.80, "bed", clamp(B * 0.15, 1.4, 3.0));
    pennant(y0 + h * 1.0);
  } else if (kind === "pagoda") {
    const w = clamp(B * 0.12 + 0.6, 1.3, 3.2);
    const lv = [[0, 0.16, 1.0], [0.16, 0.26, 1.7], [0.26, 0.42, 1.05], [0.42, 0.52, 1.9], [0.52, 0.66, 1.15], [0.66, 0.74, 2.2]];
    for (const [a, b, s] of lv) {
      A.loft(a === 0.16 || a === 0.42 || a === 0.66 ? M.dk : M.up, ringXZ(y0 + h * a, z - w * s * 0.9, z + w * s * 0.9, w * s * 0.85), ringXZ(y0 + h * b, z - w * s * 0.85, z + w * s * 0.85, w * s * 0.8));
      if (s > 1.5) A.rail(M.dk, x - w * s * 0.9, z - w * s * 0.9, x - w * s * 0.9, z + w * s * 0.9, y0 + h * b, 0.7);
    }
    A.loft(M.gl, ringXZ(y0 + h * 0.30, z + w * 0.05, z + w * 1.0, w * 0.9), ringXZ(y0 + h * 0.38, z + w * 0.05, z + w * 0.95, w * 0.88));
    director(A, M, x, y0 + h * 0.74, z, clamp(w * 0.62, 0.7, 1.4), true);
    A.cyl(M.dk, x, y0 + h * 0.8, z, 0.1, 0.04, h * 0.25, 5);
    for (const sx of [-1, 1]) searchlight(A, M, x + sx * w * 1.8, y0 + h * 0.52, z, 0.9);
    if (main) topRadar(y0 + h * 0.84, "bed", clamp(B * 0.13, 1.3, 2.6));
    pennant(y0 + h * 1.0);
  } else if (kind === "plated" || kind === "pylon") {
    const w = clamp(B * 0.09 + 0.7, 1.0, 3.4);
    A.loft(M.up, ringXZ(y0 - 0.2, z - w * 1.2, z + w * 1.1, w * 0.95), ringXZ(y0 + h * 0.62, z - w * 0.75, z + w * 0.55, w * 0.6));
    A.bx(M.dk, x - w * 1.2, x + w * 1.2, y0 + h * 0.30, y0 + h * 0.34, z - w * 1.0, z + w * 0.9);
    A.rail(M.dk, x - w * 1.2, z - w * 1.0, x - w * 1.2, z + w * 0.9, y0 + h * 0.34, 0.8); A.rail(M.dk, x + w * 1.2, z - w * 1.0, x + w * 1.2, z + w * 0.9, y0 + h * 0.34, 0.8);
    A.bx(M.dk, x - w * 1.0, x + w * 1.0, y0 + h * 0.62, y0 + h * 0.65, z - w * 0.9, z + w * 0.7);
    if (kind === "pylon") {                                                   // Slava / Kirov: two stacked radar tables + big fire-control arrays
      A.loft(M.up, ringXZ(y0 + h * 0.65, z - w * 0.7, z + w * 0.5, w * 0.55), ringXZ(y0 + h * 0.8, z - w * 0.5, z + w * 0.35, w * 0.4));
      A.with({ x: x, y: y0 + h * 0.50, z: z + w * 0.8, rx: -0.25 }, () => A.box(M.wh, 0, 0, 0, w * 1.5, w * 1.2, 0.3));
    }
    A.sph(M.wh, x + w * 0.45, y0 + h * 0.2, z + w * 0.95, clamp(w * 0.55, 0.6, 1.4), 9, 5);                  // fire-control / satcom radome
    A.cyl(M.dk, x, y0 + h * 0.80, z, 0.09, 0.035, h * 0.3, 5);
    topRadar(y0 + h * 0.66 + 0.15, look.mast === "pylon" || def.nation === "ussr" ? "top" : "bar", clamp(B * (look.mast === "pylon" ? 0.2 : 0.26), 2.0, 5.0));
    whip(A, M, x - w * 0.5, y0 + h * 0.65, z, h * 0.4); whip(A, M, x + w * 0.6, y0 + h * 0.65, z - 0.2, h * 0.34);
    pennant(y0 + h * 1.0);
  } else if (kind === "stealth") {
    const w = clamp(B * 0.16 + 0.9, 1.6, 4.6);
    A.loft(M.up, ringXZ(y0 - 0.2, z - w * 0.85, z + w * 0.8, w * 0.62), ringXZ(y0 + h * 0.66, z - w * 0.5, z + w * 0.4, w * 0.44));
    A.loft(M.up, ringXZ(y0 + h * 0.66, z - w * 0.5, z + w * 0.4, w * 0.44), ringXZ(y0 + h * 0.84, z - w * 0.3, z + w * 0.25, w * 0.3));
    if (def.id === "uk_type45") A.sph(M.wh, x, y0 + h * 0.70, z, w * 0.5, 12, 6);
    else for (const sx of [-1, 1]) A.with({ x: x + sx * w * 0.4, y: y0 + h * 0.34, z: z + w * 0.4, ry: sx * 0.5 }, () => A.box(M.panel, 0, 0, 0, w * 0.6, w * 0.7, 0.12));
    topRadar(y0 + h * 0.86, "dish", clamp(w * 0.5, 0.9, 1.6));
    A.cyl(M.dk, x, y0 + h * 0.84, z, 0.08, 0.03, h * 0.24, 5);
    whip(A, M, x + w * 0.3, y0 + h * 0.82, z - w * 0.2, h * 0.26);
    pennant(y0 + h * 1.0);
  }
}
// ---- funnels ------------------------------------------------------------------------------------------------------------------------------------
function buildFunnel(C, s, idx) {
  const { A, M, def, look, B } = C, ang = Math.atan2(s.lean, s.h), h = s.h + 0.25, r = s.r, kind = look.funnel;
  A.with({ x: 0, y: s.base, z: s.z, rx: -ang }, () => {
    if (kind === "box" || kind === "sovbox" || kind === "stealth") {                 // gas-turbine uptakes: a raked, tapered box with intake louvres and a dark exhaust
      const zf = r * (kind === "stealth" ? 1.5 : 1.3), zb = r * 1.7, hwb = r * (kind === "sovbox" ? 1.25 : 1.4), hwt = hwb * (kind === "stealth" ? 0.62 : 0.78);
      A.loft(M.dk, ringXZ(0, -zb, zf, hwb), ringXZ(h * 0.86, -zb * 0.82, zf * 0.55, hwt));
      A.loft(M.blk, ringXZ(h * 0.86, -zb * 0.82, zf * 0.55, hwt), ringXZ(h, -zb * 0.8, zf * 0.5, hwt * 0.96));
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) A.box(M.blk, sx * (lerp(hwb, hwt, 0.4) + 0.03), h * (0.28 + i * 0.16), -zb * 0.2, 0.05, h * 0.07, zb * 0.9);   // louvres
      if (kind === "sovbox") { A.box(M.team, 0, h * 0.62, zf * 0.6 + 0.04, hwt * 1.4, 0.35, 0.06); A.cyl(M.blk, 0, h * 0.99, -zb * 0.35, 0.28, 0.28, 0.4, 6); }
    } else {                                                                          // steam-ship stacks: oval (fore-aft) cylinders, banded caps, steam pipe, siren
      const sz = kind === "ger" ? 1.45 : kind === "jp" ? 1.0 : kind === "uk" ? 1.1 : 1.3;
      const rt = r * (kind === "ger" ? 0.82 : 0.86);
      const slant = kind === "ger" ? -0.55 : kind === "jp" ? -0.30 : 0;
      const rAt = (t) => lerp(r, rt, t);
      A.cyl(M.dk, 0, 0, 0, r, rAt(0.86), h * 0.86, 12, 1, sz);
      A.cyl(M.blk, 0, h * 0.86, 0, rAt(0.86) * 1.03, rt * 1.03, h * 0.14, 12, 1, sz, slant);
      A.cyl(M.team, 0, h * 0.60, 0, rAt(0.6) * 1.025, rAt(0.66) * 1.025, h * 0.055, 12, 1, sz);
      A.cyl(M.steel, 0, h * 0.40, 0, rAt(0.4) * 1.08, rAt(0.4) * 1.08, 0.08, 12, 1, sz);                                 // platform / ring
      A.cyl(M.dk, 0, h * 0.2, -r * sz * 1.02, 0.11, 0.08, h * 0.80, 6);                                                  // steam escape pipe
      A.cyl(M.steel, r * 0.5, h * 0.68, r * sz * 0.9, 0.09, 0.09, 0.45, 6);                                              // whistle
      if (def.cls === "ca" || def.cls === "bb") for (const sx of [-1, 1]) A.cyl(M.dk, sx * r * 0.98, h * 0.12, 0, 0.07, 0.07, h * 0.7, 5);   // uptake guy rods
    }
  });
  C.ud.funnels.push(new THREE.Vector3(0, s.base + h * Math.cos(ang) + 0.4, s.z - h * Math.sin(ang)));
}

// ---- deckhouses ----------------------------------------------------------------------------------------------------------------------------------
function windowsOn(A, M, T, a, b) {                                          // a row of individual window panes on the front and both sides of one tier
  const at = (t) => ({ y: lerp(T.y0, T.y1, t), zf: lerp(T.zf0, T.zf1, t), zb: lerp(T.zb0, T.zb1, t), hw: lerp(T.hw0, T.hw1, t) });
  const pa = at(a), pb = at(b), th = 0.07, G = M.gl;
  const W = 2 * Math.min(pa.hw, pb.hw) - 0.6, nF = Math.max(2, Math.round(W / 1.55)), gw = W / nF * 0.78;
  for (let i = 0; i < nF; i++) {
    const xc = -W / 2 + (i + 0.5) * W / nF, x0 = xc - gw / 2, x1 = xc + gw / 2;
    A.loft(G, [[x0, pa.y, pa.zf], [x1, pa.y, pa.zf], [x1, pa.y, pa.zf + th], [x0, pa.y, pa.zf + th]], [[x0, pb.y, pb.zf], [x1, pb.y, pb.zf], [x1, pb.y, pb.zf + th], [x0, pb.y, pb.zf + th]]);
  }
  const z1 = Math.min(pa.zf, pb.zf) - 0.6, z0 = Math.max(pa.zb, pb.zb) + 0.6, Ws = z1 - z0;
  if (Ws < 1.3) return;
  const nS = Math.max(2, Math.round(Ws / 1.7)), sw = Ws / nS * 0.74;
  for (const sx of [-1, 1]) for (let i = 0; i < nS; i++) {
    const zc = z0 + (i + 0.5) * Ws / nS, za = zc - sw / 2, zb = zc + sw / 2;
    A.loft(G, [[sx * pa.hw, pa.y, za], [sx * (pa.hw + th), pa.y, za], [sx * (pa.hw + th), pa.y, zb], [sx * pa.hw, pa.y, zb]], [[sx * pb.hw, pb.y, za], [sx * (pb.hw + th), pb.y, za], [sx * (pb.hw + th), pb.y, zb], [sx * pb.hw, pb.y, zb]]);
  }
}
function panelArray(A, M, x, y, z, ry, rx, size) {                           // flat phased-array face (SPY-1 / Type 346 / SAMPSON)
  A.with({ x, y, z, ry, rx }, () => { A.box(M.panelEdge, 0, 0, 0, size, size, 0.12); A.box(M.panel, 0, 0, 0.05, size * 0.84, size * 0.84, 0.14); });
}
function buildBridge(C, s) {
  const { A, M, def, look, B, L } = C, key = look.bridge, tiers = TIERS[key], yb = s.base, Ht = s.h + 0.25, hw = s.hw, len = s.len;
  const Ts = [];
  tiers.forEach((t) => {
    const y0 = yb + Ht * t.f[0], y1 = yb + Ht * t.f[1], dy = y1 - y0;
    const zf0 = s.z + len / 2 - (1 - t.len) * len * 0.25, zb0 = zf0 - t.len * len, hw0 = hw * t.hw;
    const T = { y0, y1, zf0, zb0, hw0, zf1: zf0 - t.rk * dy, zb1: zb0 + (key === "stealth" ? 0.35 : 0.06) * dy, hw1: hw0 * (1 - (t.ins ?? 0.03)), t };
    A.loft(M.up, ringXZ(y0, T.zb0, T.zf0, T.hw0), ringXZ(y1, T.zb1, T.zf1, T.hw1));
    if (key !== "stealth") A.bx(M.dk, -T.hw1 - 0.14, T.hw1 + 0.14, y1 - 0.02, y1 + 0.12, T.zb1 - 0.14, T.zf1 + 0.18);        // roof slab with a little overhang
    else A.bx(M.dk, -T.hw1, T.hw1, y1 - 0.02, y1 + 0.06, T.zb1, T.zf1);
    if (t.win) windowsOn(A, M, T, t.open ? 0.34 : 0.30, t.open ? 0.82 : 0.78);
    if (t.wing) {                                                                // bridge wings: a slab out to the side, a dodger and railings, a brace underneath
      const wx = Math.min(hw0 + B * (key === "ww_ca" || key === "ww_bb" || key.startsWith("bb_") ? 0.07 : 0.10), (C.hullHW ? C.hullHW(s.z) : B * 0.5) - 0.15), wl = clamp(len * 0.42, 2, 5.4);
      for (const sx of [-1, 1]) {
        const x0 = sx * (T.hw0 - 0.3), x1 = sx * wx, zf = T.zf0 - 0.3, zb = zf - wl, yy = y0 + 0.05;
        A.bx(M.dk, Math.min(x0, x1), Math.max(x0, x1), yy, yy + 0.18, zb, zf);
        A.bx(M.up, Math.min(x1, x1 - sx * 0.08), Math.max(x1, x1 - sx * 0.08), yy + 0.18, yy + 1.05, zb, zf);                  // dodger (solid screen)
        A.bx(M.up, Math.min(x0, x1), Math.max(x0, x1), yy + 0.18, yy + 1.05, zf - 0.08, zf);
        A.loft(M.dk, [[sx * T.hw0, yy - 0.95, zf - wl * 0.3], [sx * T.hw0, yy - 0.95, zf - wl * 0.3 + 0.1], [sx * (T.hw0 + 0.1), yy - 0.95, zf - wl * 0.3 + 0.1], [sx * (T.hw0 + 0.1), yy - 0.95, zf - wl * 0.3]],
                          [[sx * wx, yy, zf - wl * 0.3], [sx * wx, yy, zf - wl * 0.3 + 0.1], [sx * (wx - 0.1), yy, zf - wl * 0.3 + 0.1], [sx * (wx - 0.1), yy, zf - wl * 0.3]]);
      }
    }
    if (t.open) {                                                                // open compass platform: railings around the roof edge
      const y = y1 + 0.12;
      A.rail(M.dk, -T.hw1, T.zb1, T.hw1, T.zb1, y, 0.8, 0.04, 2.5); A.rail(M.dk, -T.hw1, T.zb1, -T.hw1, T.zf1, y, 0.8, 0.04, 2.5); A.rail(M.dk, T.hw1, T.zb1, T.hw1, T.zf1, y, 0.8, 0.04, 2.5);
    }
    Ts.push(T);
  });
  const top = Ts[Ts.length - 1], g = (i) => Ts[Math.min(i, Ts.length - 1)], k = clamp(L / 120, 0.6, 1.6), roofY = top.y1 + 0.12;
  const bbKey = key.startsWith("bb_");
  if (key === "ww_dd" || key === "ww_ca" || key === "ww_bb" || bbKey) {
    director(A, M, 0, roofY, top.zf1 - 1.0 * k, 0.8 * k, true);
    const mid = g(Ts.length - 2);
    for (const sx of [-1, 1]) searchlight(A, M, sx * (mid.hw1 - 0.4), mid.y1 + 0.12, mid.zb1 + 1.0, k);
    if (key === "ww_ca" || key === "ww_bb" || bbKey) { director(A, M, 0, roofY, top.zb1 + 0.2, 0.55 * k, false); for (const sx of [-1, 1]) A.cylZ(M.dk, sx * (top.hw1 + 0.3), roofY + 0.6, top.zf1 - 0.4, 0.14, 1.5, 6); }
    whip(A, M, top.hw1 * 0.6, roofY, top.zb1 + 0.5, 2.0);
  } else if (key === "mod_dd" || key === "mod_ca") {
    for (const sx of [-1, 1]) { A.box(M.dk, sx * top.hw1 * 0.6, roofY + 0.35, top.zf1 - 0.8, 0.9, 0.7, 0.9); A.sph(M.wh, sx * top.hw1 * 0.55, roofY + 0.35, top.zb1 + 1.0, 0.55 * k, 8, 4); }
    A.cylZ(M.steel, 0, roofY + 0.9, top.zf1 - 0.6, 0.28, 0.9, 8); A.box(M.dk, 0, roofY + 0.45, top.zf1 - 0.6, 0.7, 0.5, 0.7);              // electro-optical director
    whip(A, M, -top.hw1 * 0.8, roofY, top.zb1 + 0.4, 3.0); whip(A, M, top.hw1 * 0.8, roofY, top.zb1 + 0.4, 2.4);
  } else {
    A.sph(M.wh, top.hw1 * 0.4, roofY, top.zb1 + 1.0, 0.7 * k, 8, 4); whip(A, M, -top.hw1 * 0.5, roofY, top.zb1 + 0.5, 3.2);
    A.box(M.dk, 0, roofY + 0.3, top.zf1 - 0.7, 0.8, 0.55, 0.9);
  }
  const bsp = bbSpec(def);
  if (bsp && (bsp.topDrum || bsp.style === "bb_jp")) {                           // the big main-battery director on the very top (Bismarck: the forward range-finder; Yamato: the 15 m range-finder)
    const rz = top.zb1 + (top.zf1 - top.zb1) * 0.5, rl = bsp.style === "bb_jp" ? 15 : 11.5;
    A.cyl(M.dk, 0, roofY, rz, 2.1, 1.9, 2.4, 14); A.cyl(M.up, 0, roofY + 2.4, rz, 1.9, 1.5, 0.7, 14);
    A.cylX(M.steel, 0, roofY + 1.3, rz, 0.24, rl, 8);
    for (const sx of [-1, 1]) { A.sph(M.steel, sx * rl / 2, roofY + 1.3, rz, 0.55, 8, 4); A.box(M.dk, sx * (rl / 2 - 0.9), roofY + 1.3, rz, 1.3, 0.9, 1.1); }
  }
  if (look.panels) {
    const ps = clamp(B * 0.165, 2.0, 3.8), t1 = look.bridge === "stealth" ? Ts[0] : Ts[1], tt = 0.5, y = lerp(t1.y0, t1.y1, tt), zf = lerp(t1.zf0, t1.zf1, tt) + 0.04, hwm = lerp(t1.hw0, t1.hw1, tt) + 0.04;
    const tilt = -Math.atan(t1.t.rk);
    for (const sx of [-1, 1]) {
      panelArray(A, M, sx * (ps * 0.55 + 0.1), y, zf, 0, tilt, ps);
      panelArray(A, M, sx * hwm, y, lerp(t1.zb0, t1.zf0, 0.55), sx * PI / 2, 0, ps);
    }
    if (look.bridge !== "stealth") { const t2 = Ts[2], y2 = lerp(t2.y0, t2.y1, 0.45), z2 = lerp(t2.zf0, t2.zf1, 0.45) + 0.04; for (const sx of [-1, 1]) panelArray(A, M, sx * ps * 0.5, y2, z2, 0, -Math.atan(t2.t.rk), ps * 0.7); }
  }
  C.bridgeT = Ts;
}
function buildSmallHouse(C, s) {                                             // hangar / aft deckhouse
  const { A, M, def, look } = C, yb = s.base, h = s.h + 0.25, hw = s.hw, z0 = s.z - s.len / 2, z1 = s.z + s.len / 2, stealth = look.bridge === "stealth";
  A.loft(M.up, ringXZ(yb, z0, z1, hw), ringXZ(yb + h, z0 + (stealth ? h * 0.35 : 0.1), z1 - (stealth ? h * 0.3 : 0.1), hw * (stealth ? 0.84 : 0.95)));
  A.bx(M.dk, -hw, hw, yb + h - 0.02, yb + h + 0.1, z0 + 0.1, z1 - 0.1);
  if (s.id === "hangar") {
    const dz = z0 - 0.02 + (stealth ? h * 0.1 : 0);
    A.box(M.dk, 0, yb + h * 0.45, dz, hw * 1.55, h * 0.72, 0.1);                                   // hangar door (faces aft, towards the flight deck)
    for (let i = 1; i < 4; i++) A.box(M.steel, -hw * 0.78 + i * hw * 1.56 / 4, yb + h * 0.45, dz - 0.03, 0.05, h * 0.72, 0.05);
    A.box(M.red, 0, yb + h * 0.88, dz, hw * 1.5, h * 0.06, 0.08);
    A.sph(M.wh, hw * 0.35, yb + h + 0.1, s.z, 0.5, 8, 4); whip(A, M, -hw * 0.5, yb + h + 0.1, s.z, 2.6);
  } else {
    if (C.def.cls === "bb") { director(A, M, 0, yb + h + 0.1, s.z + s.len * 0.15, clamp(hw * 0.28, 0.8, 1.5), true); if (C.def.nation === "germany" || C.def.nation === "japan") A.cyl(M.dk, 0, yb + h + 0.1, s.z - s.len * 0.2, hw * 0.4, hw * 0.34, 1.6, 10); }
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) A.box(M.gl, sx * (hw + 0.02), yb + h * 0.62, s.z - s.len * 0.3 + i * s.len * 0.3, 0.05, h * 0.2, s.len * 0.14);
    A.box(M.dk, 0, yb + h * 0.4, z1 + 0.02, hw * 0.9, h * 0.62, 0.08);
  }
}
function buildPTHouse(C, s) {                                                // motor-boat wheelhouse: raked screen, side windows, a roof hatch
  const { A, M, def, L } = C, yb = s.base, h = s.h + 0.25, hw = s.hw, z0 = s.z - s.len / 2, z1 = s.z + s.len / 2, modern = def.year >= 1960;
  const T = { y0: yb, y1: yb + h, zb0: z0, zf0: z1, hw0: hw, zb1: z0 + h * 0.2, zf1: z1 - h * (modern ? 0.7 : 0.55), hw1: hw * 0.86 };
  A.loft(M.up, ringXZ(T.y0, T.zb0, T.zf0, T.hw0), ringXZ(T.y1, T.zb1, T.zf1, T.hw1));
  A.bx(M.dk, -T.hw1 - 0.06, T.hw1 + 0.06, T.y1 - 0.02, T.y1 + 0.08, T.zb1 - 0.06, T.zf1 + 0.1);
  windowsOn(A, M, T, 0.38, 0.88);
  A.box(M.dk, 0, T.y1 + 0.22, T.zb1 + (T.zf1 - T.zb1) * 0.35, hw * 0.7, 0.28, (T.zf1 - T.zb1) * 0.35);
  if (def.weapons.asm.length && def.year >= 1955) A.sph(M.wh, 0, T.y1 + 0.55, T.zf1 - 0.6, Math.min(0.9, hw * 0.55), 9, 5, 1, 0.8, 1.3);       // fire-control radome of a missile boat
  const dz = z0 - 0.7;                                                        // open cockpit behind the house: a low coaming
  A.bx(M.dk, -hw * 0.78, hw * 0.78, yb - 0.1, yb + 0.55, dz - 0.9, dz + 0.9);
}
function buildHelideck(C, s) {
  const { A, M } = C, r = Math.min(s.hw, s.len / 2);
  A.bx(M.deck, -s.hw, s.hw, s.base + 0.1, s.base + 0.36, s.z - s.len / 2, s.z + s.len / 2);
  A.cyl(M.wh, 0, s.base + 0.36, s.z, r * 0.64, r * 0.64, 0.03, 20, 1, 1, 0, 1);
  A.cyl(M.dk, 0, s.base + 0.36, s.z, r * 0.58, r * 0.58, 0.04, 20, 1, 1, 0, 1);
  for (const sx of [-1, 1]) A.box(M.wh, sx * r * 0.2, s.base + 0.4, s.z, 0.14, 0.03, r * 0.5);
  A.box(M.wh, 0, s.base + 0.4, s.z, r * 0.4, 0.03, 0.14);
  A.rail(M.dk, -s.hw, s.z - s.len / 2, -s.hw, s.z + s.len / 2, s.base + 0.36, 0.6); A.rail(M.dk, s.hw, s.z - s.len / 2, s.hw, s.z + s.len / 2, s.base + 0.36, 0.6);
}
function buildCatapult(C, s) {                                               // a catapult: truss rail on a turntable
  const { A, M } = C, len = s.len, y = s.base + 0.45;
  A.with({ x: s.x, y, z: s.z, ry: s.athwart ? PI / 2 : 0 }, () => {
    A.box(M.dk, 0, 0, 0, 0.9, 0.5, len);
    A.box(M.steel, 0, 0.32, 0, 0.26, 0.12, len * 0.98);
    for (let i = 0; i < 6; i++) A.box(M.dk, 0, -0.34, -len / 2 + len * (i + 0.5) / 6, 0.55, 0.5, 0.22);
    A.cyl(M.dk, 0, -0.9, 0, 0.8, 1.0, 0.55, 10);
  });
}
function buildFloatplane(C, s) {                                             // a floatplane on its catapult: fuselage, wings, tail, floats (Ar 196 / E7K / OS2U)
  const { A, M } = C, twin = s.nation !== "usa";
  A.with({ x: s.x, y: s.base + 1.55, z: s.z, ry: s.athwart ? PI / 2 : 0 }, () => {
    A.cylZ(M.up, 0, 0, 0, 0.30, 8.6, 8, 0.78);                                // fuselage, slim tail -> fat engine bay
    A.sph(M.dk, 0, 0, 4.3, 0.8, 8, 4, 1, 1, 0.8);                             // engine cowl
    A.box(M.steel, 0, 0, 4.95, 0.12, 2.5, 0.08);                              // propeller disc edge-on
    A.box(M.up, 0, 0.55, 0.4, 11.2, 0.16, 1.9);                               // wing
    A.box(M.org, 5.0, 0.58, 0.4, 1.0, 0.17, 1.92); A.box(M.org, -5.0, 0.58, 0.4, 1.0, 0.17, 1.92);   // wing tips (marking)
    A.box(M.up, 0, 0.2, -3.9, 3.6, 0.12, 1.1);                                // tailplane
    A.box(M.up, 0, 0.9, -3.9, 0.12, 1.7, 1.2);                                // fin
    if (twin) { for (const sx of [-1, 1]) { A.cylZ(M.dk, sx * 2.0, -1.25, 0.2, 0.35, 6.4, 8, 0.2); for (const dz of [-1.4, 1.5]) A.box(M.dk, sx * 2.0, -0.7, dz, 0.1, 1.2, 0.1); } }
    else { A.cylZ(M.dk, 0, -1.3, 0.3, 0.55, 7.8, 8, 0.25); for (const dz of [-1.6, 1.8]) A.box(M.dk, 0, -0.75, dz, 0.12, 1.2, 0.12); }
  });
}
function buildCrane(C, s) {                                                  // a boat / aircraft crane: a post and a tilted boom
  const { A, M } = C;
  A.cyl(M.dk, s.x, s.base, s.z, 0.38, 0.30, 6.5, 8);
  A.with({ x: s.x, y: s.base + 6.4, z: s.z, rx: 0.9 }, () => A.box(M.dk, 0, 0, -5.5, 0.26, 0.26, 11));
  A.box(M.dk, s.x, s.base + 6.6, s.z + 1.6, 0.14, 0.14, 4.4);
}
function buildBoat(C, s) {                                                   // a whaleboat on davits
  const { A, M } = C, y = s.base + 1.5;
  A.with({ x: s.x, y, z: s.z }, () => {
    A.hex(M.wh, [[-0.42, 0, -2.2], [0.42, 0, -2.2], [0.08, 0, 2.3], [-0.08, 0, 2.3], [-0.72, 0.85, -2.3], [0.72, 0.85, -2.3], [0.16, 0.85, 2.5], [-0.16, 0.85, 2.5]]);
    A.box(M.dk, 0, 0.78, -0.2, 0.9, 0.1, 3.6);
    for (const dz of [-1.5, 1.6]) { A.box(M.dk, 0.55, -0.7, dz, 0.07, 1.8, 0.07); A.box(M.dk, -0.55, -0.7, dz, 0.07, 1.8, 0.07); }
  });
}
// ---- SAM launchers: one model per real launcher family (see samLaunchers() in shipLayout.js) -----------------------------------------------
function missileAt(A, M, x, y, z, len, r, o = {}) {                                  // a missile lying along +z (nose forward), centred on (x, y, z)
  const bl = len * 0.84, nl = len - bl;
  A.cylZ(M.wh, x, y, z - len / 2 + bl / 2, r, bl, 8);
  A.cylZ(M.steel, x, y, z - len / 2 + bl + nl / 2, r, nl, 8, r * 0.1);
  const fz = z - len / 2 + len * 0.1, fw = r * 3.4;
  A.box(M.dk, x, y, fz, fw, r * 0.12, len * 0.1); A.box(M.dk, x, y, fz, r * 0.12, fw, len * 0.1);
  if (o.boost) for (const [bx, by] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) A.cylZ(M.wh, x + bx * r * 1.3, y + by * r * 1.3, z - len / 2 + len * 0.2, r * 0.62, len * 0.4, 6, r * 0.4);
}
function armLauncher(A, M, z0, base, hw, len, o, n) {                                   // blockhouse (the magazine's roof) + one or two rail arms with a missile each
  const ml = Math.min(o.ml, len * 0.82), sc = ml / o.ml, mr = Math.max(0.08, o.mr * Math.max(0.6, sc));
  const sp = n === 2 ? clamp(mr * 2.9 + 0.35, 0.6, hw * 0.55) : 0;
  const bw = Math.min(hw * 1.9, Math.max(1.9, (n === 2 ? sp * 2 : 0) + mr * 5 + 0.9)), bh = 1.3 + mr * 2.2, y0 = base + 0.1;
  const zb = z0 - ml * 0.42, bl = ml * 0.52;
  A.cyl(M.dk, 0, y0, zb + bl / 2, bw * 0.58, bw * 0.6, 0.2, 14);                      // training ring
  if (o.drum) A.cyl(M.up, 0, y0 + 0.2, zb + bl / 2, bw * 0.46, bw * 0.5, bh * 1.2, 14);
  else {
    A.bx(M.up, -bw / 2, bw / 2, y0 + 0.2, y0 + 0.2 + bh, zb, zb + bl);
    A.bx(M.dk, -bw / 2 * 0.96, bw / 2 * 0.96, y0 + 0.2 + bh, y0 + 0.2 + bh + 0.1, zb + 0.05, zb + bl - 0.05);
  }
  const ry = y0 + 0.2 + bh * 0.82;                                                       // rail height
  const xs = n === 2 ? [-sp, sp] : [0];
  for (const x of xs) {
    A.box(M.dk, x, ry, zb + bl * 0.5 + ml * 0.3, 0.26, 0.3, ml * 0.95);                // the arm
    A.box(M.dk, x, ry - bh * 0.4, zb + bl + 0.12, 0.5, bh * 0.8, 0.35);                // support under the arm's front end
    missileAt(A, M, x, ry + 0.15 + mr, zb + bl * 0.5 + ml * 0.3 + ml * 0.04, ml, mr, { boost: o.boost });
  }
  if (o.big) for (const x of xs) A.box(M.steel, x, ry - 0.12, zb + bl * 0.5 + ml * 0.3, mr * 2.4, 0.08, ml * 0.8);   // heavier cradle for the big Talos
}
function quadLauncher(A, M, z0, base, o) {                                               // Seacat GWS 20: four missiles on a square frame
  const y0 = base + 0.1;
  A.cyl(M.dk, 0, y0, z0, 0.62, 0.78, 1.0, 10);
  A.with({ y: y0 + 1.35, z: z0, rx: -0.38 }, () => {
    A.box(M.dk, 0, 0, 0.1, 1.5, 0.1, 1.3); A.box(M.dk, 0, 0, 0.1, 0.1, 1.5, 1.3);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { A.box(M.steel, sx * 0.4, sy * 0.4 - 0.12, 0.1, 0.08, 0.06, 1.3); missileAt(A, M, sx * 0.4, sy * 0.4, 0.15, 1.5, 0.095); }
  });
}
function boxLauncher(A, M, z0, base, hw, o) {                                            // Mk 29 / GWS 25 / HQ-7: a box of canisters, front face a grid of cells
  const y0 = base + 0.1, cell = Math.min(0.62, (hw * 1.8 - 0.2) / o.cols), bw = o.cols * cell + 0.22, bh = o.rows * cell + 0.22, bl = o.ml + 0.35;
  A.cyl(M.dk, 0, y0, z0, 0.85, 1.05, 0.7, 10);
  A.with({ y: y0 + 0.7 + bh * 0.5, z: z0 - 0.3, rx: -0.42 }, () => {
    A.box(M.dk, 0, 0, 0, bw, bh, bl); A.box(M.up, 0, bh / 2 + 0.02, 0, bw * 0.96, 0.05, bl * 0.9);
    for (const sx of [-1, 1]) A.box(M.steel, sx * (bw / 2 + 0.02), 0, -bl * 0.1, 0.05, bh * 0.8, bl * 0.4);
    for (let a = 0; a < o.cols; a++) for (let b = 0; b < o.rows; b++) A.box(M.vlsCell, (a - (o.cols - 1) / 2) * cell, (b - (o.rows - 1) / 2) * cell, bl / 2 + 0.02, cell * 0.84, cell * 0.84, 0.05);
  });
}
function ramLauncher(A, M, z0, base, o) {                                                // RAM Mk 49 / HQ-10: a rotating box with a grid of round tubes
  const y0 = base + 0.1, p = 0.2, bw = o.cols * p + 0.3, bh = o.rows * p + 0.3, bl = 1.5;
  A.cyl(M.dk, 0, y0, z0, 0.6, 0.78, 0.9, 10);
  A.with({ y: y0 + 0.9 + bh * 0.5, z: z0, rx: -0.3 }, () => {
    A.box(M.up, 0, 0, 0, bw, bh, bl); A.box(M.dk, 0, 0, -bl * 0.45, bw * 1.06, bh * 1.06, 0.3);
    for (let a = 0; a < o.cols; a++) for (let b = 0; b < o.rows; b++) A.cylZ(M.vlsCell, (a - (o.cols - 1) / 2) * p, (b - (o.rows - 1) / 2) * p, bl / 2 + 0.01, p * 0.42, 0.06, 7);
  });
}
function rotaryHatches(A, M, z0, base, hw, len, o) {                                     // S-300F "Fort" / Kinzhal: round hatches over revolver magazines
  const y0 = base + 0.1, rh = clamp(Math.min(o.r, hw * 0.46), 0.4, 1.0), pitch = rh * 2.28;
  const cols = Math.max(1, Math.min(2, Math.floor(hw * 2 / pitch))), rows = Math.max(1, Math.min(o.rows, Math.floor(len / pitch)));
  A.bx(M.vls, -cols * pitch / 2, cols * pitch / 2, y0, y0 + 0.08, z0 - rows * pitch / 2, z0 + rows * pitch / 2);
  for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
    const x = (a - (cols - 1) / 2) * pitch, z = z0 + (b - (rows - 1) / 2) * pitch;
    A.cyl(M.steel, x, y0 + 0.06, z, rh, rh * 0.96, 0.1, 14);
    A.cyl(M.vlsCell, x, y0 + 0.16, z, rh * 0.84, rh * 0.84, 0.02, 14);
    A.box(M.steel, x, y0 + 0.19, z, rh * 1.5, 0.02, 0.07); A.box(M.steel, x, y0 + 0.19, z, 0.07, 0.02, rh * 1.5);
  }
}
function pantsirLauncher(A, M, z0, base) {                                               // Pantsir-M: a turret with two boxes of 6 missile tubes and a tracking radar
  const y0 = base + 0.1;
  A.cyl(M.dk, 0, y0, z0, 0.85, 1.0, 0.7, 12);
  A.cyl(M.up, 0, y0 + 0.7, z0, 0.9, 0.85, 0.8, 12);
  for (const sx of [-1, 1]) A.with({ x: sx * 1.05, y: y0 + 1.3, z: z0, rx: -0.3 }, () => {
    A.box(M.dk, 0, 0, 0, 0.8, 1.0, 1.7);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) A.cylZ(M.vlsCell, (a - 0.5) * 0.36, (b - 1) * 0.3, 0.86, 0.13, 0.06, 7);
  });
  A.box(M.dk, 0, y0 + 1.9, z0 + 0.1, 0.9, 0.7, 0.6); A.cylZ(M.steel, 0, y0 + 1.9, z0 + 0.45, 0.32, 0.08, 10);
}
function manpadPosts(A, M, z0, base, hw) {                                               // Stinger / Strela: a couple of pedestal-mounted tube clusters and a locker
  const y0 = base + 0.1, x0 = Math.min(1.3, hw * 0.55);
  A.box(M.dk, 0, y0 + 0.4, z0, 1.0, 0.8, 0.7);
  for (const sx of [-1, 1]) {
    A.cyl(M.dk, sx * x0, y0, z0, 0.16, 0.22, 1.0, 8);
    A.with({ x: sx * x0, y: y0 + 1.2, z: z0, rx: -0.75 }, () => { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { A.cylZ(M.tube, a * 0.1, b * 0.1, 0.1, 0.065, 1.5, 6); A.cylZ(M.tubeCap, a * 0.1, b * 0.1, 0.86, 0.06, 0.06, 6); } A.box(M.dk, 0, 0, -0.35, 0.4, 0.4, 0.3); });
  }
}
function vlsBlock(A, M, z0, base, hw, len) {                                             // flush hatches in 8-cell modules, hinge strip on every cover
  const pitch = 0.88, nx = Math.max(2, Math.floor(hw * 2 / pitch)), nz = Math.max(2, Math.floor(len / pitch));
  const gap = 0.16, grp = 4, groups = Math.ceil(nz / grp), tz = nz * pitch + (groups - 1) * gap, y0 = base + 0.1;
  A.bx(M.vls, -hw, hw, y0, y0 + 0.28, z0 - len / 2, z0 + len / 2);
  for (let b = 0; b < nz; b++) {
    const z = z0 + (b - (nz - 1) / 2) * pitch + (Math.floor(b / grp) - (groups - 1) / 2) * gap;
    for (let a = 0; a < nx; a++) {
      const x = (a - (nx - 1) / 2) * pitch;
      A.box(M.vlsCell, x, y0 + 0.3, z, 0.64, 0.04, 0.64);
      A.box(M.steel, x, y0 + 0.33, z - 0.3, 0.64, 0.025, 0.06);
    }
  }
}
const SAM_WEIGHT = { vls: 3, arm1: 2.2, arm2: 2.6, quad: 1.1, box: 1.5, ram: 1.2, rotary: 2.6, pantsir: 1.4, manpad: 1 };
function buildSamLaunchers(C, s) {
  const { A, M } = C, ks = s.kinds && s.kinds.length ? s.kinds : [{ k: "vls" }];
  const wsum = ks.reduce((a, k) => a + (SAM_WEIGHT[k.k] || 1), 0);
  let zc = s.z - s.len / 2;
  for (const k of ks) {
    const len = s.len * (SAM_WEIGHT[k.k] || 1) / wsum, z0 = zc + len / 2; zc += len;
    let base = s.base; for (let q = 0; q <= 4; q++) base = Math.max(base, deckY(C.def, z0 - len / 2 + len * q / 4) - 0.1);     // the foredeck rises towards the bow: never bury the launcher
    if (k.k === "arm1") armLauncher(A, M, z0, base, s.hw, len, k, 1);
    else if (k.k === "arm2") armLauncher(A, M, z0, base, s.hw, len, k, 2);
    else if (k.k === "quad") quadLauncher(A, M, z0, base, k);
    else if (k.k === "box") boxLauncher(A, M, z0, base, s.hw, k);
    else if (k.k === "ram") ramLauncher(A, M, z0, base, k);
    else if (k.k === "rotary") rotaryHatches(A, M, z0, base, s.hw, len, k);
    else if (k.k === "pantsir") pantsirLauncher(A, M, z0, base);
    else if (k.k === "manpad") manpadPosts(A, M, z0, base, s.hw);
    else vlsBlock(A, M, z0, base, s.hw, len);
  }
}
// ---- small deck fittings ----------------------------------------------------------------------------------------------------------------------
function deckDetails(C) {
  const { A, M, def, L, B, plan, look } = C, cls = def.cls;
  let seed = 7; for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const blockers = plan.O.slice();
  for (const m of def.mounts) blockers.push({ kind: "circle", x: m.x, z: m.z, r: mountDims(m.cal, m.barrels).r * (m.scale ?? 1) });
  const T = def.weapons.torp;
  if (T) { const td = torpDims(T, cls); for (const tm of def.layout.torp) blockers.push(tm.fixed ? { kind: "rect", x: tm.x, z: tm.z, hx: td.width * 0.5 + 0.1, hz: td.tl * 0.5 } : { kind: "circle", x: tm.x, z: tm.z, r: td.tl * 0.5 * (tm.scale ?? 1) }); }
  for (const am of def.layout.asm) blockers.push({ kind: "rect", x: am.x, z: am.z, hx: am.pw * 0.65, hz: am.pl * 0.55 });
  const hit = (x, z, rx, rz) => blockers.some((o) => o.kind === "circle" ? Math.hypot(Math.max(Math.abs(x - o.x) - rx, 0), Math.max(Math.abs(z - o.z) - rz, 0)) < o.r + 0.2 : Math.abs(x - o.x) < o.hx + rx + 0.2 && Math.abs(z - o.z) < o.hz + rz + 0.2);
  const free = (x, z, rx, rz) => { if (Math.abs(z) + rz > L * 0.5 - 0.6) return false; let w = 1e9; for (const f of [-1, 0, 1]) w = Math.min(w, hullHW(def, z + f * rz)); return Math.abs(x) + rx < w - 0.35 && !hit(x, z, rx, rz); };
  const put = (x, z, rx, rz) => { if (free(x, z, rx, rz)) { blockers.push({ kind: "rect", x, z, hx: rx, hz: rz }); return true; } return false; };
  const dY = (z) => deckY(def, z);
  const ww = !look.modern;
  if (cls === "pt") {
    const z = -L * 0.5 + 0.7; A.cyl(M.dk, 0, dY(z), z, 0.03, 0.03, 2.2, 4);
    for (const sx of [-1, 1]) for (const f of [0.34, -0.1, -0.34]) { const zz = f * L; if (put(sx * (hullHW(def, zz) - 0.45), zz, 0.15, 0.15)) A.cyl(M.dk, sx * (hullHW(def, zz) - 0.45), dY(zz), zz, 0.12, 0.1, 0.28, 6); }
    if (def.year < 1950 && !def.weapons.asm.length) { const zz = -L * 0.38; if (free(0, zz, 0.9, 0.5)) { A.cylZ(M.dk, -0.5, dY(zz) + 0.3, zz, 0.18, 1.0, 6); A.cylZ(M.dk, 0.5, dY(zz) + 0.3, zz, 0.18, 1.0, 6); } }          // depth charges
    for (const f of [0.28, 0.2]) { const zz = L * f; if (put(0, zz, 0.45, 0.45)) A.box(M.dk, 0, dY(zz) + 0.12, zz, 0.7, 0.16, 0.7); }
    const bz = L * 0.5 - 1.6; if (put(0, bz, 0.4, 0.5)) A.box(M.dk, 0, dY(bz) + 0.2, bz, 0.5, 0.3, 0.55);
    for (const sx of [-1, 1]) for (let z = -L * 0.44; z < L * 0.40; z += 2.4) {
      const z2 = Math.min(L * 0.40, z + 2.4), x0 = sx * (hullHW(def, z) - 0.2), x1 = sx * (hullHW(def, z2) - 0.2);
      if (hit((x0 + x1) / 2, (z + z2) / 2, 0.12, 1.2)) continue;
      A.rail(M.dk, x0, z, x1, z2, dY((z + z2) / 2) + 0.18, 0.5, 0.03, 2.4);
    }
    return;
  }
  // -- lifelines along both sides, skipped wherever something stands at the rail
  const step = 3.0, rz0 = -L * 0.46, rz1 = L * 0.43;
  for (const sx of [-1, 1]) for (let z = rz0; z < rz1; z += step) {
    const z2 = Math.min(rz1, z + step), x0 = sx * (hullHW(def, z) - 0.22), x1 = sx * (hullHW(def, z2) - 0.22);
    if (hit((x0 + x1) / 2, (z + z2) / 2, 0.15, step / 2)) continue;
    A.rail(M.dk, x0, z, x1, z2, dY((z + z2) / 2) + 0.4, 0.75, 0.035, step);
  }
  // -- bow: windlass + anchors + bollards + jackstaff;  stern: flagstaff, bollards
  const bz = L * 0.5 - 5.0; if (put(0, bz, 0.9, 0.8)) { A.cylX(M.steel, 0, dY(bz) + 0.4, bz, 0.35, 1.7, 8); A.box(M.dk, 0, dY(bz) + 0.15, bz, 1.1, 0.3, 0.9); }
  for (const sx of [-1, 1]) {
    const zz = L * 0.5 - 2.6, xx = sx * (hullHW(def, zz) - 0.35);
    A.box(M.blk, sx * (hullHW(def, zz - 1.5) - 0.08), dY(zz - 1.5) - 1.3, zz - 1.5, 0.28, 0.8, 1.5);                       // hawse pipe / anchor stowed in its pocket
    A.box(M.steel, sx * (hullHW(def, zz - 1.5) - 0.01), dY(zz - 1.5) - 1.7, zz - 1.5, 0.12, 0.9, 0.5);
    for (const q of [zz, -L * 0.5 + 3.2, -L * 0.12]) { if (free(xx, q, 0.2, 0.2)) { A.cyl(M.steel, xx, dY(q), q, 0.2, 0.16, 0.5, 6); } }
  }
  A.cyl(M.dk, 0, dY(L * 0.5 - 1.1), L * 0.5 - 1.1, 0.04, 0.025, 2.5, 4);
  A.cyl(M.dk, 0, dY(-L * 0.5 + 0.8), -L * 0.5 + 0.8, 0.04, 0.03, 3.2, 4); A.box(M.team, 0, dY(-L * 0.5 + 0.8) + 2.9, -L * 0.5 + 0.55, 0.04, 0.5, 0.9);
  // -- hatches and ventilators scattered on the free deck
  const nH = Math.round(clamp(L / 12, 4, 14));
  for (let i = 0; i < nH * 3 && nH > 0; i++) {
    const z = (R() - 0.5) * L * 0.8, side = R() < 0.5 ? -1 : 1, x = R() < 0.4 ? 0 : side * (hullHW(def, z) * (0.35 + R() * 0.4));
    if (R() < 0.5) { if (put(x, z, 0.55, 0.55)) A.box(M.dk, x, dY(z) + 0.1, z, 1.0, 0.2, 1.0); }
    else if (ww) { if (put(x, z, 0.3, 0.3)) { const h = 0.85 + R() * 0.4; A.cyl(M.dk, x, dY(z), z, 0.14, 0.12, h, 6); A.with({ x, y: dY(z) + h, z, rx: -0.9 }, () => A.cyl(M.dk, 0, 0, 0, 0.3, 0.2, 0.35, 8)); } }
    else if (put(x, z, 0.45, 0.45)) A.box(M.dk, x, dY(z) + 0.22, z, 0.8, 0.44, 0.8);
  }
  // -- life rafts / canisters beside the bridge + funnels
  const b = plan.bridge;
  if (b) for (const sx of [-1, 1]) {
    for (let j = 0; j < 2; j++) {
      const zz = b.z - b.len / 2 - 1.0 - j * 1.1, xx = sx * (b.hw + 0.55);
      if (ww) { if (free(xx, zz, 0.5, 1.0)) A.cylZ(M.org, xx, dY(zz) + 0.55, zz, 0.45, 2.3, 8); }
      else if (free(xx, zz, 0.4, 0.8)) A.cylZ(M.wh, xx, dY(zz) + 0.45, zz, 0.32, 1.4, 8);
    }
  }
  if ((cls === "ca" || cls === "bb") && ww) {                                                  // a low galley / workshop deckhouse between the funnels and the after turrets
    const fz = plan.funnels.length ? plan.funnels[plan.funnels.length - 1].z - plan.funnels[plan.funnels.length - 1].r * 2.3 - L * 0.03 : -L * 0.2;
    for (const f of [0, -0.06]) { const z = fz + f * L, hl = L * 0.025, hwx = B * 0.2; if (put(0, z, hwx, hl)) { A.bx(M.up, -hwx, hwx, dY(z), dY(z) + 2.2, z - hl, z + hl); A.bx(M.dk, -hwx - 0.1, hwx + 0.1, dY(z) + 2.2, dY(z) + 2.32, z - hl - 0.1, z + hl + 0.1); } }
  }
  if (ww && cls === "dd" && def.year >= 1935 && def.year < 1962) {           // depth-charge racks on the fantail
    for (const sx of [-1, 1]) { const zz = -L * 0.5 + 2.4, xx = sx * Math.min(1.5, hullHW(def, zz) * 0.5); if (put(xx, zz, 0.4, 1.0)) for (let i = 0; i < 3; i++) A.cylX(M.dk, xx, dY(zz) + 0.4, zz - 0.7 + i * 0.7, 0.26, 0.7, 8); }
  }
  if (look.modern && cls !== "pt") {                                          // chaff launchers + SATCOM on the sides of the bridge block
    for (const sx of [-1, 1]) { const zz = b ? b.z - b.len * 0.2 : 0, xx = sx * ((b ? b.hw : 2) + 0.5); if (b && free(xx, zz, 0.45, 0.9)) A.box(M.dk, xx, dY(zz) + 0.45, zz, 0.7, 0.9, 1.5); }
  }
}

// ---- gun mounts ----------------------------------------------------------------------------------------------------------------------------------
function barrelPattern(nb, gap, bR, grid = false) {                           // barrel centres (x,y) in the cradle plane
  if (nb <= 3) return Array.from({ length: nb }, (_, k) => [(k - (nb - 1) / 2) * gap, 0]);
  if (nb === 4) return [[-gap * 0.5, -gap * 0.5], [gap * 0.5, -gap * 0.5], [-gap * 0.5, gap * 0.5], [gap * 0.5, gap * 0.5]];
  if (grid || nb === 8) { const cols = Math.ceil(nb / 2), out = []; for (let k = 0; k < nb; k++) out.push([((k % cols) - (cols - 1) / 2) * gap, (Math.floor(k / cols) - 0.5) * gap * 1.1]); return out; }   // 2 rows of nb/2 (pom-pom)
  const rr = bR * 2.1 + 0.05; return Array.from({ length: nb }, (_, k) => [Math.cos(k / nb * PI * 2) * rr, Math.sin(k / nb * PI * 2) * rr]);
}
// real barrel length: calibre-length from the gun's model name (5in/38, 130 mm/70, L/60, 76/62 ...) or a typical value for its calibre; the visible part is ~82 % of it
function boreLen(m, def) {
  const mod = (m.stats && m.stats.model) || "", cal = m.cal;
  let n = 0;
  const r = /\b(?:cm|mm|in)\s*\/\s*(\d{2})\b(?!\.)/.exec(mod) || /\b\d{2,3}\/(\d{2})\b/.exec(mod) || /\bL\/(\d{2})\b/.exec(mod);
  if (r) n = +r[1];
  if (!(n >= 20 && n <= 90)) {
    n = cal <= 15 ? 80 : cal <= 26 ? 65 : cal <= 50 ? 60 : cal <= 60 ? 70 : cal <= 80 ? 50 : cal <= 135 ? 45 : cal <= 160 ? 50 : 55;
    if (def.year < 1925) n *= 0.85;
  }
  if (isPomPom(cal, m.barrels)) n = 40;                                        // the 2-pdr was a short, light tube
  return clamp(cal * n / 1000 * 0.82, 0.8, 22);
}
function buildMount(C, m, i) {
  const { A, M, def, look, ud, mountsRoot, paint } = C;
  const d = mountDims(m.cal, m.barrels), s = m.scale ?? 1;
  const w = d.w * s, h = d.h * s, big = d.big, mid = d.mid, nb = m.barrels, modern = look.modern;
  const pom = isPomPom(m.cal, nb), ciws = nb >= 6 && m.cal <= 40 && !pom, heavy = m.cal >= 150;
  const westCiws = ciws && def.nation !== "ussr" && def.nation !== "china";
  const rise = m.y - m.base + 0.3;
  const drumR = pom ? w * 0.34 : ciws ? w * 0.4 : big ? w * 0.56 : mid ? w * 0.5 : w * 0.34;
  A.cyl(M.up, m.x, m.base - 0.3, m.z, drumR * 1.04, drumR, rise, 12);          // barbette / pedestal (stays still)
  const pv = new THREE.Group(); pv.position.set(m.x, m.y, m.z);
  const Tb = new Acc();                                                         // everything that turns with the gun house
  let trY, trZ;
  if (pom) {                                                                    // octuple pom-pom: an armoured platform, open at the back, a sloped front shield, ammunition bins
    Tb.bx(M.dk, -w * 0.5, w * 0.5, 0, h * 0.22, -w * 0.5, w * 0.42);
    Tb.loft(M.up, [[-w * 0.5, h * 0.22, w * 0.30], [w * 0.5, h * 0.22, w * 0.30], [w * 0.5, h * 0.22, w * 0.42], [-w * 0.5, h * 0.22, w * 0.42]],
                  [[-w * 0.44, h * 0.92, w * 0.18], [w * 0.44, h * 0.92, w * 0.18], [w * 0.44, h * 0.92, w * 0.28], [-w * 0.44, h * 0.92, w * 0.28]]);       // the shield
    for (const sx of [-1, 1]) {
      Tb.bx(M.up, sx * w * 0.5 - (sx > 0 ? 0.12 : 0), sx * w * 0.5 + (sx < 0 ? 0.12 : 0), h * 0.22, h * 0.78, -w * 0.5, w * 0.3);                             // side plates
      Tb.box(M.steel, sx * w * 0.3, h * 0.5, -w * 0.28, w * 0.2, h * 0.28, w * 0.26);                                                                     // ammunition hoppers
    }
    Tb.box(M.dk, 0, h * 0.4, -w * 0.38, w * 0.5, h * 0.2, w * 0.18);
    trY = h * 0.56; trZ = w * 0.22;
  } else if (ciws) {
    Tb.cyl(M.wh, 0, 0, 0, w * 0.46, w * 0.5, h * 0.5, 12);
    if (westCiws) {                                                             // Phalanx / Goalkeeper: the radome on top of the barrel housing
      Tb.sph(M.wh, 0, h * 0.5, 0, w * 0.47, 12, 5, 1, 0.8, 1);
      Tb.box(M.blk, 0, h * 0.62, w * 0.42, w * 0.34, w * 0.3, 0.12);
    } else {                                                                    // AK-630 / Type 730 / 1130: a squat turret with a sloped roof and a sighting box
      Tb.loft(M.up, ringXZ(h * 0.5, -w * 0.46, w * 0.46, w * 0.46), ringXZ(h * 0.78, -w * 0.36, w * 0.3, w * 0.34));
      Tb.box(M.dk, w * 0.34, h * 0.82, -w * 0.05, w * 0.3, h * 0.22, w * 0.4);
    }
    trY = h * 0.62; trZ = w * 0.4;
  } else if (big) {
    const hz0 = w * 0.55, hz1 = w * 0.5, hwB = w * (heavy ? 0.5 : 0.46);
    if (modern && nb === 1) {                                                   // Mk 45 / A-192: a faceted, sloped gun house
      const oct = (r, y) => Array.from({ length: 8 }, (_, k) => [Math.cos(k / 8 * PI * 2 + PI / 8) * r, Math.sin(k / 8 * PI * 2 + PI / 8) * r]);
      Tb.poly(M.up, oct(w * 0.52), 0, h * 0.7, oct(w * 0.42).map((p) => [p[0], p[1] + w * 0.07]));
      Tb.poly(M.up, oct(w * 0.42).map((p) => [p[0], p[1] + w * 0.07]), h * 0.7, h, oct(w * 0.22).map((p) => [p[0], p[1] + w * 0.2]));
      trY = h * 0.5; trZ = w * 0.46;
    } else {                                                                    // WWII turret: sloped face, flat sides, rear overhang for the counterweights, ears for the rangefinder
      Tb.loft(M.up, ringXZ(0, -hz0, hz1, hwB), ringXZ(h, -hz0 * 0.92, hz1 * 0.55, hwB * 0.9));
      Tb.bx(M.dk, -hwB * 0.96, hwB * 0.96, h - 0.02, h + 0.14, -hz0 * 0.95, hz1 * 0.58);
      for (let k = 0; k < Math.min(nb, 3); k++) Tb.box(M.blk, (k - (Math.min(nb, 3) - 1) / 2) * w * 0.28, h * 0.5, hz1 * 0.97 - h * 0.14 * 0.5, w * 0.17, h * 0.2, 0.06);   // gun ports
      if (heavy) for (const sx of [-1, 1]) Tb.cylX(M.dk, sx * (hwB + 0.4), h * 0.78, -hz0 * 0.75, 0.2, 1.1, 6);
      else Tb.box(M.dk, 0, h * 0.86, -hz0 * 0.9, w * 0.5, h * 0.2, w * 0.2);
      trY = h * 0.48; trZ = hz1 * 0.8;
    }
  } else if (mid) {
    if (modern) { Tb.sph(M.up, 0, 0.1, 0, w * 0.52, 12, 5, 1, h / (w * 0.9), 1.05); Tb.cyl(M.dk, 0, 0, 0, w * 0.5, w * 0.5, 0.2, 10); trY = h * 0.52; trZ = w * 0.38; }
    else { Tb.loft(M.up, ringXZ(0, -w * 0.5, w * 0.5, w * 0.46), ringXZ(h, -w * 0.45, w * 0.22, w * 0.36)); Tb.bx(M.dk, -w * 0.38, w * 0.38, h - 0.02, h + 0.1, -w * 0.46, w * 0.24); trY = h * 0.56; trZ = w * 0.42; }
  } else {                                                                      // light mount: a gun tub with a shield (Oerlikon / Bofors / Breda / ZU)
    Tb.cyl(M.dk, 0, 0, 0, w * 0.40, w * 0.44, h * 0.34, 10);
    Tb.loft(M.up, [[-w * 0.4, h * 0.34, w * 0.16], [w * 0.4, h * 0.34, w * 0.16], [w * 0.34, h * 0.34, w * 0.26], [-w * 0.34, h * 0.34, w * 0.26]], [[-w * 0.42, h * 0.9, w * 0.2], [w * 0.42, h * 0.9, w * 0.2], [w * 0.36, h * 0.9, w * 0.3], [-w * 0.36, h * 0.9, w * 0.3]]);   // the shield
    if (nb >= 2) Tb.box(M.dk, 0, h * 0.5, -w * 0.18, w * 0.7, h * 0.28, w * 0.28);                                      // ammunition drum / receivers
    trY = h * 0.62; trZ = w * 0.22;
  }
  Tb.build(pv);
  const bLen = boreLen(m, def) * s, bR = d.bR * Math.sqrt(s);
  const gap0 = pom ? 0.34 : nb === 4 && !big && !mid ? clamp(w * 0.3, bR * 4.6, 0.9) : clamp(w * 0.55 / Math.max(1, nb), bR * 2.6, m.cal >= 280 ? 2.9 : 1.3);
  const trun = new THREE.Group(); trun.position.set(0, trY, trZ);
  const brl = new THREE.Group();
  const Bb = new Acc(), pat = barrelPattern(nb, gap0 * (nb > 3 && !ciws && !pom && (big || mid) ? 0.62 : 1), bR, pom);
  const bm = ciws ? M.steel : M.gun;
  for (const [bx, by] of pat) {
    const r = ciws ? bR * 0.55 : bR, tp = big || mid;
    if (tp) Bb.cylZ(bm, bx, by, (bLen - 0.5) / 2, r * 1.12, bLen + 0.5, 8, r * 0.74);                                                                  // tapered tube
    else Bb.cylZ(bm, bx, by, (bLen - 0.5) / 2, r, bLen + 0.5, 7);
    if (big && !ciws) { Bb.cylZ(bm, bx, by, bLen * 0.55, r * 1.3, bLen * 0.07, 7); Bb.cylZ(bm, bx, by, bLen - bLen * 0.03, r * 1.2, bLen * 0.06, 7); }   // bore evacuator + muzzle brake
    else if (mid && !ciws) Bb.cylZ(bm, bx, by, bLen - 0.12, r * 1.1, 0.24, 7);                                                                       // flash hider
    if (!big && !mid && !ciws) Bb.cylZ(bm, bx, by, bLen * (pom ? 0.18 : 0.28), r * 1.45, bLen * (pom ? 0.3 : 0.16), 7);                              // cooling jacket
  }
  if (nb > 1 && !ciws && (big || mid || pom)) Bb.box(M.dk, 0, 0, 0.1, gap0 * (pom ? 3 : nb - 1) + bR * 3.4, (pom ? gap0 * 1.1 : 0) + bR * 3.2, 0.5);   // the cradle that holds the barrels
  if (big && !ciws) Bb.cylZ(M.dk, 0, 0, 0.1, bR * 2.0, 0.5, 8);
  Bb.build(brl);
  trun.add(brl); pv.add(trun);
  const muz = new THREE.Object3D(); muz.position.set(0, 0, bLen + 0.2); brl.add(muz);
  pv.rotation.y = m.center;
  mountsRoot.add(pv);
  ud.turrets[i] = pv; ud.muzzles[i] = muz; ud.recoil[i] = brl; ud.elev[i] = trun;
}
// ---- torpedo mounts + missile pods ---------------------------------------------------------------------------------------------------------------
function buildTorpMount(C, T, td, tm) {
  const { A, M, def, body, ud } = C, sc = tm.scale ?? 1;
  const g = new THREE.Group(); g.position.set(tm.x, tm.y, tm.z);
  const rot = new THREE.Group(); g.add(rot);
  const Ab = new Acc();
  if (tm.fixed) {                                                               // rack on a boat: a cradle on legs, tubes slightly outboard
    const legH = tm.y - tm.base + 0.2;
    for (const lz of [-0.32, 0.32]) Ab.box(M.dk, 0, -legH / 2 + 0.05, lz * td.tl * sc, td.width * sc, legH, 0.3);
    Ab.box(M.dk, 0, 0.02, 0, td.width * sc, 0.16, td.tl * sc * 0.82);
    g.rotation.y = tm.aim != null ? tm.aim : tm.side * 0.10;
  } else {                                                                      // trainable mount on a ship: pedestal + swivel + a splinter shield
    const ph = tm.y - tm.base + 0.3;
    A.cyl(M.up, tm.x, tm.base - 0.3, tm.z, td.width * 0.5 * sc, td.width * 0.42 * sc, ph, 8);
    Ab.box(M.dk, 0, 0.08, 0, td.width * sc, 0.2, td.tl * sc * 0.8);
    if (def.year < 1960) for (const sx of [-1, 1]) Ab.box(M.up, sx * td.width * sc * 0.52, 0.8, 0, 0.06, 1.3, td.tl * sc * 0.5);
  }
  let n = 0;
  for (let r = 0; r < td.rows; r++) for (let c = 0; c < td.cols && n < td.per; c++, n++) {
    const x = (c - (td.cols - 1) / 2) * td.tr * 2.3 * sc, y = 0.22 + td.tr * sc + r * td.tr * (td.cols === 1 ? 2.2 : 2.1) * sc;
    Ab.cylZ(M.tube, x, y, 0, td.tr * sc, td.tl * sc, 8);
    Ab.cylZ(M.tubeCap, x, y, td.tl * sc * 0.5 + 0.02, td.tr * sc * 0.88, 0.18, 8);
    Ab.cylZ(M.dk, x, y, td.tl * sc * 0.18, td.tr * sc * 1.12, 0.12, 8);
  }
  Ab.build(rot);
  body.add(g);
  ud.torps.push({ pivot: rot, fixed: !!tm.fixed, side: tm.side || 1, x: tm.x, z: tm.z, aim: tm.fixed ? (tm.aim != null ? tm.aim : tm.side * 0.10) : 0, tl: td.tl * sc });
  if (!tm.fixed) rot.rotation.y = (tm.side || 1) * Math.PI / 2;                                  // trainable mount at rest: tubes on the broadside
}
function buildMissilePod(C, am) {
  const { M, def, body } = C, boxy = def.nation === "ussr" || def.nation === "china";
  const g = new THREE.Group(); g.position.set(am.x, am.base, am.z); g.rotation.y = am.side >= 0 ? 0.20 : -0.20;
  const Ab = new Acc(), pw = am.pw, pl = am.pl, tilt = 0.52;
  Ab.box(M.dk, 0, 0.1, 0, pw * 1.1, 0.5, pl * 0.9);
  const per = Math.max(1, Math.ceil(def.weapons.asm.reduce((s, a) => s + a.count, 0) / Math.max(1, def.layout.asm.length)));
  Ab.with({ y: 0.55 + pw * 0.3, rx: -tilt }, () => {
    if (boxy) {                                                                 // Soviet / Chinese launcher: a closed container with a hinged cap
      Ab.box(M.dk, 0, 0, 0, pw, pw * 0.9, pl * 0.92);
      Ab.box(M.red, 0, 0, pl * 0.46, pw * 0.82, pw * 0.7, 0.22);
      for (let i = 1; i < 4; i++) Ab.box(M.steel, 0, pw * 0.46, -pl * 0.46 + pl * 0.92 * i / 4, pw * 0.9, 0.06, 0.1);
    } else {                                                                    // Western canister launcher: a frame holding round tubes
      const cols = per >= 2 ? 2 : 1, rows = Math.ceil(Math.min(per, 4) / cols), r = Math.min(0.3, pw / (cols * 2.4));
      for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) { const x = (a - (cols - 1) / 2) * r * 2.3, y = (b - (rows - 1) / 2) * r * 2.3; Ab.cylZ(M.dk, x, y, 0, r, pl * 0.92, 8); Ab.cylZ(M.red, x, y, pl * 0.46, r * 0.9, 0.2, 8); }
      Ab.box(M.steel, 0, -rows * r * 1.3, 0, cols * r * 2.4 + 0.1, 0.12, pl * 0.5);
    }
  });
  Ab.build(g); body.add(g);
}

// ------------------------------------------------------------------ main builder ---------------------------------------------------------
export function buildShipModel(def, opts = {}) {
  const L = def.length, B = def.beam, FB = def.freeboard;
  const cls = def.cls;
  const bspP = bbSpec(def);
  const paint = bspP && bspP.paint ? { ...(NATION_PAINT[def.nation] || NATION_PAINT.usa), ...bspP.paint } : (NATION_PAINT[def.nation] || NATION_PAINT.usa);
  const plan = def.layout.plan, look = looksOf(def);
  const root = new THREE.Group();
  const body = new THREE.Group();                 // everything that heels / pitches with the waves
  root.add(body);
  const ud = { turrets: [], muzzles: [], recoil: [], elev: [], torps: [], funnels: [], radars: [], teamMats: [], length: L, beam: B, height: FB, bowZ: L * 0.5, sternZ: -L * 0.5, draft: Math.max(1, def.draft) };
  root.userData = ud;
  for (const m of hullMeshes(def, paint)) body.add(m);
  const teamMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  ud.teamMats.push(teamMat);
  const M = {
    up: plateMat(paint.upper, wallKind(def), "roof"), dk: plateMat(paint.dark, wallKind(def), "roof", 0.9), ac: mat(paint.accent, 0.7, 0.2), gl: MAT_GLASS(), blk: MAT_SMOKE_STACK(), wh: mat(0xdfe6ea, 0.55, 0.1),
    deck: deckMat(paint), steel: mat(0x39424a, 0.6, 0.4), org: mat(0xc9692a, 0.8), red: mat(0x9a3b32, 0.7), gun: MAT_GUN(), tube: MAT_TUBE(),
    tubeCap: mat(0x1d2429, 0.7, 0.4), panel: mat(0x27323d, 0.45, 0.35), panelEdge: mat(0x56677a, 0.6, 0.3), vls: mat(0x20262c, 0.7, 0.3), vlsCell: mat(0x59636b), team: teamMat
  };
  const A = new Acc(), sup = new THREE.Group(); body.add(sup);
  const mountsRoot = new THREE.Group(); body.add(mountsRoot);
  const C = { A, M, def, look, B, L, FB, sup, ud, plan, paint, body, mountsRoot, hullHW: (z) => hullHW(def, z) };
  // team colour stripe along each side of the deck (inside the bulwark)
  for (const sx of [-1, 1]) { const zc = -L * 0.04, hw = hullHW(def, zc) - 0.5; A.box(teamMat, sx * hw, deckY(def, zc) + 0.14, zc, 0.22, 0.05, L * (cls === "pt" ? 0.30 : 0.42)); }
  // ---- structures from the deck plan -------------------------------------------------------------------------------------------------------
  let fi = 0;
  for (const s of plan.S) {
    if (s.t === "house") {
      if (s.id === "cab") buildPTHouse(C, s);
      else if (s.id === "bridge") buildBridge(C, s);
      else buildSmallHouse(C, s);
    } else if (s.t === "funnel") buildFunnel(C, s, fi++);
    else if (s.t === "exhaust") { A.loft(M.blk, ringXZ(s.base, s.z - 0.55, s.z + 0.55, 0.34), ringXZ(s.base + 0.55, s.z - 0.5, s.z + 0.35, 0.28)); }
    else if (s.t === "helideck") buildHelideck(C, s);
    else if (s.t === "boat") buildBoat(C, s);
    else if (s.t === "vls") buildSamLaunchers(C, s);
    else if (s.t === "catapult") buildCatapult(C, s);
    else if (s.t === "plane") buildFloatplane(C, s);
    else if (s.t === "crane") buildCrane(C, s);
  }
  if (bspP && bspP.ram) { A.cylZ(M.dk, 0, -0.9, L * 0.5 + 0.2, 0.55, 5.2, 8, 0.12); A.sph(M.dk, 0, -0.9, L * 0.5 + 2.7, 0.2, 6, 3); }       // the ram of the ironclad
  // pedestal / conning tower between the bridge roof and the foot of the mast (the plan's "stem")
  if (plan.mast && plan.mast.stem > 0.2 && C.bridgeT) {
    const top = C.bridgeT[C.bridgeT.length - 1], m = plan.mast, y1 = m.base, y0 = y1 - m.stem, w = Math.min(top.hw1 * 0.8, 2.6 + B * 0.04);
    A.loft(look.bridge === "stealth" ? M.up : M.dk, ringXZ(y0 - 0.1, m.z - w, m.z + w, w * 0.92), ringXZ(y1, m.z - w * 0.7, m.z + w * 0.6, w * 0.7));
    if (!look.modern) { A.loft(M.gl, ringXZ(y0 + m.stem * 0.55, m.z + w * 0.1, m.z + w * 0.95, w * 0.8), ringXZ(y0 + m.stem * 0.8, m.z + w * 0.1, m.z + w * 0.8, w * 0.74)); }
  }
  if (plan.mast) buildMast(C, plan.mast, true);
  if (plan.mast2) buildMast(C, plan.mast2, false);
  deckDetails(C);
  // ---- gun mounts: barbette + gun house + trunnioned barrels, exactly at the server's mount positions ----------------------------------------
  def.mounts.forEach((m, i) => buildMount(C, m, i));
  // ---- torpedo tubes + missile pods --------------------------------------------------------------------------------------------------------
  const T = def.weapons.torp;
  if (T) { const td = torpDims(T, cls); def.layout.torp.forEach((tm) => buildTorpMount(C, T, td, tm)); }
  for (const am of def.layout.asm) buildMissilePod(C, am);
  A.build(sup);
  return root;
}

// ------------------------------------------------------------------ wake: now fully handled by navalFx.js (persistent foam decals + spray); these stubs keep old call-sites alive --------
export function buildWake() { const g = new THREE.Group(); g.visible = false; return g; }
export function updateWake() { /* see navalFx.shipWake */ }
