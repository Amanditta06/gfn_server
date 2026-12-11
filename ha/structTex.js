// HEAVY AIR — procedural textures for hangars, towers, tanks, pads, crates, sandbags and the houses of the towns.
// Boxes carry no UVs worth using (a 40 m wall and a 1 m crate would get the same stretched image), so the materials are mapped in WORLD space
// ("triplanar": walls project along X / Z, roofs and pads along Y) with a texel period given in metres. Near the camera a second, finer octave
// adds grain; far away the texture fades to its average colour, so nothing shimmers and distant buildings cost nothing extra.
import * as THREE from "three";
import { Q } from "./quality.js";

function rnd32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const TEXSIZE = () => ((Q.mapTex || 1024) >= 1280 ? 512 : 256);

function canvas(S) { const c = document.createElement("canvas"); c.width = c.height = S; return [c, c.getContext("2d")]; }
function speckle(g, S, R, n, alo, ahi, light, dark) {
  for (let i = 0; i < n; i++) { const v = R() < 0.5; g.fillStyle = v ? rgba(255, 255, 255, alo + R() * (ahi - alo)) : rgba(0, 0, 0, alo + R() * (ahi - alo)); const s = 1 + R() * (S / 128); g.fillRect(R() * S, R() * S, s, s * (0.5 + R())); }
}
function stainsDown(g, S, R, n, col) {
  for (let i = 0; i < n; i++) {
    const x = R() * S, w = 2 + R() * S * 0.03, h = S * (0.1 + R() * 0.5), y = R() * S * 0.7;
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, rgba(col[0], col[1], col[2], 0.0)); gr.addColorStop(0.2, rgba(col[0], col[1], col[2], 0.16 + R() * 0.12)); gr.addColorStop(1, rgba(col[0], col[1], col[2], 0));
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
}

const MAKERS = {
  // corrugated hangar cladding, 8 x 8 m: vertical ribs, panel seams, grime running down from the top of every panel
  wall(S) {
    const [c, g] = canvas(S), R = rnd32(11);
    g.fillStyle = rgba(150, 158, 170); g.fillRect(0, 0, S, S);
    const ribs = 20;
    for (let i = 0; i < ribs; i++) { const x = (i / ribs) * S, w = S / ribs; const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, rgba(255, 255, 255, 0.20)); gr.addColorStop(0.5, rgba(255, 255, 255, 0.0)); gr.addColorStop(1, rgba(0, 0, 0, 0.26)); g.fillStyle = gr; g.fillRect(x, 0, w, S); }
    for (let k = 0; k < 2; k++) { const y = (k / 2) * S; g.fillStyle = rgba(0, 0, 0, 0.30); g.fillRect(0, y, S, Math.max(1.5, S / 170)); g.fillStyle = rgba(255, 255, 255, 0.12); g.fillRect(0, y + Math.max(1.5, S / 170), S, 1); }
    stainsDown(g, S, R, 26, [60, 48, 36]); speckle(g, S, R, S * 3, 0.03, 0.10);
    for (let k = 0; k < 2; k++) for (let i = 0; i < 12; i++) { g.fillStyle = rgba(40, 44, 52, 0.55); g.fillRect((i / 12) * S + S / 30, (k / 2) * S + S * 0.02, 2, 2); }   // fasteners
    return c;
  },
  // standing-seam metal roof, 8 x 8 m
  roof(S) {
    const [c, g] = canvas(S), R = rnd32(23);
    g.fillStyle = rgba(120, 128, 138); g.fillRect(0, 0, S, S);
    const seams = 10;
    for (let i = 0; i < seams; i++) { const x = (i / seams) * S; g.fillStyle = rgba(0, 0, 0, 0.30); g.fillRect(x, 0, Math.max(2, S / 120), S); g.fillStyle = rgba(255, 255, 255, 0.22); g.fillRect(x + Math.max(2, S / 120), 0, 1.5, S);
      const v = (R() - 0.5) * 0.12; g.fillStyle = v > 0 ? rgba(255, 255, 255, v) : rgba(0, 0, 0, -v); g.fillRect(x + 4, 0, S / seams - 6, S); }
    for (let k = 0; k < 2; k++) { g.fillStyle = rgba(0, 0, 0, 0.18); g.fillRect(0, (k / 2) * S, S, 2); }
    for (let i = 0; i < 9; i++) { const x = R() * S, y = R() * S, r = S * (0.03 + R() * 0.07); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(120, 78, 44, 0.30)); gr.addColorStop(1, rgba(120, 78, 44, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    speckle(g, S, R, S * 3, 0.03, 0.09);
    return c;
  },
  // poured concrete slabs, 12 x 12 m: joints, cracks, oil stains, tyre marks
  concrete(S) {
    const [c, g] = canvas(S), R = rnd32(37);
    g.fillStyle = rgba(168, 168, 164); g.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { const x = R() * S, y = R() * S, r = S * (0.04 + R() * 0.16), v = R() < 0.5 ? 255 : 0; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(v, v, v, 0.07)); gr.addColorStop(1, rgba(v, v, v, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    speckle(g, S, R, S * 7, 0.04, 0.16);
    g.strokeStyle = rgba(40, 40, 40, 0.55); g.lineWidth = Math.max(1.5, S / 150); g.strokeRect(0, 0, S, S);
    g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.lineWidth = Math.max(1, S / 260); g.strokeStyle = rgba(40, 40, 40, 0.32); g.stroke();
    g.strokeStyle = rgba(30, 30, 30, 0.42); g.lineWidth = 1;
    for (let k = 0; k < 4; k++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 7; j++) { x += (R() - 0.5) * S * 0.12; y += (R() - 0.3) * S * 0.1; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 5; i++) { const x = R() * S, y = R() * S, r = S * (0.03 + R() * 0.05); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(20, 18, 14, 0.5)); gr.addColorStop(1, rgba(20, 18, 14, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    return c;
  },
  // riveted steel plate, 6 x 6 m: weld seams every 1.5 m, rust and grime (tanks, doors, drums, pylons)
  steel(S) {
    const [c, g] = canvas(S), R = rnd32(51);
    g.fillStyle = rgba(150, 156, 164); g.fillRect(0, 0, S, S);
    for (let k = 0; k < 4; k++) { const y = (k / 4) * S; g.fillStyle = rgba(0, 0, 0, 0.35); g.fillRect(0, y, S, Math.max(2, S / 110)); g.fillStyle = rgba(255, 255, 255, 0.14); g.fillRect(0, y + Math.max(2, S / 110), S, 1.5);
      for (let i = 0; i < 24; i++) { g.fillStyle = rgba(30, 34, 40, 0.5); g.beginPath(); g.arc((i + 0.5) * S / 24, y + S / 70, Math.max(1, S / 300), 0, 6.3); g.fill(); } }
    for (let k = 0; k < 3; k++) { const x = R() * S; g.fillStyle = rgba(0, 0, 0, 0.16); g.fillRect(x, 0, Math.max(1.5, S / 200), S); }
    stainsDown(g, S, R, 22, [110, 62, 30]); speckle(g, S, R, S * 4, 0.04, 0.12);
    for (let i = 0; i < 14; i++) { const x = R() * S, y = R() * S, r = S * (0.02 + R() * 0.05); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(140, 78, 36, 0.45)); gr.addColorStop(1, rgba(140, 78, 36, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    return c;
  },
  // sandbags, 3 x 3 m: staggered rows of stuffed bags
  sandbag(S) {
    const [c, g] = canvas(S), R = rnd32(63);
    g.fillStyle = rgba(96, 82, 58); g.fillRect(0, 0, S, S);
    const rows = 7, bw = S / 3;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 4; i++) {
      const x = i * bw + (r % 2) * bw * 0.5, y = (r / rows) * S, h = S / rows, v = 0.82 + R() * 0.32;
      g.fillStyle = rgba(176 * v, 152 * v, 108 * v); g.beginPath(); g.ellipse(x + bw * 0.5, y + h * 0.5, bw * 0.5, h * 0.52, 0, 0, 6.3); g.fill();
      g.strokeStyle = rgba(60, 48, 30, 0.7); g.lineWidth = 1.2; g.stroke();
      g.strokeStyle = rgba(255, 240, 200, 0.18); g.beginPath(); g.moveTo(x + bw * 0.22, y + h * 0.35); g.lineTo(x + bw * 0.78, y + h * 0.3); g.stroke();
    }
    speckle(g, S, R, S * 2, 0.03, 0.1);
    return c;
  },
  // wooden planks, 2 x 2 m (crates)
  wood(S) {
    const [c, g] = canvas(S), R = rnd32(71);
    g.fillStyle = rgba(150, 110, 70); g.fillRect(0, 0, S, S);
    const n = 6;
    for (let i = 0; i < n; i++) { const y = (i / n) * S, v = 0.8 + R() * 0.4; g.fillStyle = rgba(150 * v, 108 * v, 66 * v); g.fillRect(0, y, S, S / n);
      for (let k = 0; k < 14; k++) { g.strokeStyle = rgba(70, 44, 24, 0.22); g.beginPath(); const yy = y + R() * S / n; g.moveTo(0, yy); g.lineTo(S, yy + (R() - 0.5) * 3); g.stroke(); }
      g.fillStyle = rgba(36, 22, 12, 0.6); g.fillRect(0, y, S, 1.5); }
    g.fillStyle = rgba(40, 26, 14, 0.5); g.fillRect(S * 0.06, 0, S * 0.06, S); g.fillRect(S * 0.88, 0, S * 0.06, S);
    speckle(g, S, R, S * 2, 0.03, 0.1);
    return c;
  },
  // plastered house wall, 6 x 6 m: two floors, two windows per floor bay, sills, a few stains
  house(S) {
    const [c, g] = canvas(S), R = rnd32(83);
    g.fillStyle = rgba(214, 208, 196); g.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) { const x = R() * S, y = R() * S, r = S * (0.03 + R() * 0.1), v = R() < 0.5 ? 255 : 90; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(v, v, v, 0.10)); gr.addColorStop(1, rgba(v, v, v, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    const ww = S * 0.17, wh = S * 0.24;
    for (let fl = 0; fl < 2; fl++) for (let b = 0; b < 2; b++) {
      const x = (b + 0.5) * S / 2 - ww / 2, y = (fl + 0.5) * S / 2 - wh / 2 + S * 0.02;
      g.fillStyle = rgba(60, 56, 52); g.fillRect(x - 3, y - 3, ww + 6, wh + 6);
      const gr = g.createLinearGradient(x, y, x + ww, y + wh); gr.addColorStop(0, rgba(86, 112, 138)); gr.addColorStop(1, rgba(28, 40, 56)); g.fillStyle = gr; g.fillRect(x, y, ww, wh);
      g.fillStyle = rgba(255, 255, 255, 0.28); g.fillRect(x + 2, y + 2, ww * 0.38, wh * 0.30);
      g.fillStyle = rgba(60, 56, 52); g.fillRect(x + ww / 2 - 1.2, y, 2.4, wh); g.fillRect(x, y + wh * 0.45, ww, 2.4);
      g.fillStyle = rgba(150, 146, 138); g.fillRect(x - 5, y + wh + 3, ww + 10, 4);
    }
    g.fillStyle = rgba(0, 0, 0, 0.14); g.fillRect(0, S * 0.5 - 1.5, S, 3);
    stainsDown(g, S, R, 12, [70, 60, 48]); speckle(g, S, R, S * 3, 0.03, 0.09);
    return c;
  },
  // clay roof tiles, 4 x 4 m
  tiles(S) {
    const [c, g] = canvas(S), R = rnd32(97);
    g.fillStyle = rgba(150, 82, 60); g.fillRect(0, 0, S, S);
    const rows = 16, cols = 12;
    for (let r = 0; r < rows; r++) for (let i = -1; i < cols; i++) {
      const x = (i + (r % 2) * 0.5) * S / cols, y = (r / rows) * S, v = 0.78 + R() * 0.38;
      g.fillStyle = rgba(160 * v, 86 * v, 60 * v); g.fillRect(x, y, S / cols, S / rows + 1);
      g.fillStyle = rgba(0, 0, 0, 0.35); g.fillRect(x, y + S / rows - 2, S / cols, 2); g.fillRect(x, y, 1.2, S / rows);
    }
    speckle(g, S, R, S * 2, 0.03, 0.09);
    return c;
  },
  // burnt rubble / soot (destroyed bases)
  scorch(S) {
    const [c, g] = canvas(S), R = rnd32(103);
    g.fillStyle = rgba(40, 38, 36); g.fillRect(0, 0, S, S);
    for (let i = 0; i < 120; i++) { const x = R() * S, y = R() * S, r = S * (0.01 + R() * 0.07), v = R() * 70; g.fillStyle = rgba(v, v * 0.95, v * 0.9, 0.5); g.beginPath(); g.ellipse(x, y, r, r * (0.4 + R() * 0.6), R() * 3, 0, 6.3); g.fill(); }
    for (let i = 0; i < 40; i++) { g.fillStyle = rgba(230, 90 + R() * 70, 20, 0.12 + R() * 0.3); g.fillRect(R() * S, R() * S, 1.5, 1.5); }
    speckle(g, S, R, S * 4, 0.05, 0.15);
    return c;
  }
};
// texture period in metres (u, v) and average colour (used for the far fade)
const SPEC = {
  wall: { s: [8, 8], avg: [0.50, 0.53, 0.57] },
  roof: { s: [8, 8], avg: [0.44, 0.46, 0.5] },
  concrete: { s: [12, 12], avg: [0.60, 0.60, 0.58] },
  steel: { s: [6, 6], avg: [0.50, 0.52, 0.55] },
  sandbag: { s: [3, 3], avg: [0.55, 0.47, 0.34] },
  wood: { s: [2, 2], avg: [0.52, 0.37, 0.23] },
  house: { s: [6, 6], avg: [0.78, 0.76, 0.72] },
  tiles: { s: [4, 4], avg: [0.52, 0.28, 0.2] },
  scorch: { s: [8, 8], avg: [0.16, 0.15, 0.14] }
};
const TEX = new Map();
function tex(name) {
  let t = TEX.get(name);
  if (!t) {
    t = new THREE.CanvasTexture(MAKERS[name](TEXSIZE()));
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    TEX.set(name, t);
  }
  return t;
}

const FAR_FADE = 1500;   // m: beyond this a surface is just its average colour
/** world-space textured Lambert material. side/top are texture names (see MAKERS); tint multiplies the result. */
const MATS = new Map();
export function structMat(side, top = side, tint = 0xffffff, opts = {}) {
  const key = `${side}|${top}|${tint}|${opts.far || 0}`;
  let m = MATS.get(key);
  if (m) return m;
  const sp = SPEC[side], tp = SPEC[top];
  m = new THREE.MeshLambertMaterial({ color: tint });
  const uni = { tSide: { value: tex(side) }, tTop: { value: tex(top) }, uSideS: { value: new THREE.Vector2(sp.s[0], sp.s[1]) }, uTopS: { value: new THREE.Vector2(tp.s[0], tp.s[1]) },
    uAvgS: { value: new THREE.Vector3(...sp.avg) }, uAvgT: { value: new THREE.Vector3(...tp.avg) }, uFar: { value: opts.far || FAR_FADE } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      { vec4 _wp = vec4(transformed, 1.0); vec3 _n = objectNormal;
        #ifdef USE_INSTANCING
          _wp = instanceMatrix * _wp; _n = mat3(instanceMatrix) * _n;
        #endif
        vWP = (modelMatrix * _wp).xyz; vWN = mat3(modelMatrix) * _n; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D tSide; uniform sampler2D tTop; uniform vec2 uSideS; uniform vec2 uTopS; uniform vec3 uAvgS; uniform vec3 uAvgT; uniform float uFar;")
      .replace("#include <map_fragment>", `
      {
        vec3 an = abs(vWN); float dist = length(vWP - cameraPosition);
        vec3 tc; vec3 avg;
        if (an.y > max(an.x, an.z)) {
          vec2 uv = vWP.xz / uTopS; tc = texture2D(tTop, uv).rgb; avg = uAvgT;
          float nd = 1.0 - smoothstep(40.0, 220.0, dist); tc *= 1.0 + nd * (texture2D(tTop, uv * 4.7 + 0.31).r - 0.5) * 0.6;
        } else {
          vec2 uv = (an.x > an.z ? vec2(vWP.z, vWP.y) : vec2(vWP.x, vWP.y)) / uSideS; tc = texture2D(tSide, uv).rgb; avg = uAvgS;
          float nd = 1.0 - smoothstep(40.0, 220.0, dist); tc *= 1.0 + nd * (texture2D(tSide, uv * 4.7 + 0.31).r - 0.5) * 0.6;
        }
        tc = mix(tc, avg, smoothstep(uFar * 0.5, uFar, dist));
        diffuseColor.rgb *= tc * 1.55;
      }`);
  };
  m.customProgramCacheKey = () => "structTex";
  MATS.set(key, m);
  return m;
}
export function disposeStructTextures() { for (const t of TEX.values()) t.dispose(); TEX.clear(); for (const m of MATS.values()) m.dispose(); MATS.clear(); }
