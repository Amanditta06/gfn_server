// =========================================================================
// ha/shipSkinPaint.js — HEAVY AIR Naval: paints a SKIN onto a ship model built by shipModels.js (client only).
// No custom shaders: the hull sides get a procedural canvas texture (camouflage, or dark armour + an emissive glow map for the sci-fi finishes), the
// superstructure / deck / trim materials are cloned with the skin's colours. Sci-fi glow is animated by tickShipSkins(t) (pulse + a light that
// runs along the hull). Anything that fails leaves the stock paint untouched.
// =========================================================================
import * as THREE from "three";
import { SKIN_BY_ID } from "./shipSkins.js";
import { nationPaint } from "./shipModels.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hexN = (c) => parseInt(String(c).replace("#", ""), 16);
const texCache = new Map(), matCache = new Map();
const animated = [];                                            // { mat, base, phase, tex, speed }

function rngOf(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function seedOf(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function poly(g, pts, fill) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); g.fillStyle = fill; g.fill(); }

// ------------------------------------------------------------------ camouflage patterns (W x H canvas = the whole hull side, bow on the right) --------
function drawCamo(g, W, H, sk, R) {
  const [c0, c1, c2, c3] = sk.c;
  g.fillStyle = c0; g.fillRect(0, 0, W, H);
  if (sk.pat === "blotch") {                                    // big angular disruptive shapes in two more tones
    const n = Math.round(W / H * 5.5);
    for (let i = 0; i < n * 2; i++) {
      const cx = R() * W, cy = R() * H * 1.1, rx = H * (0.7 + R() * 2.4), ry = H * (0.35 + R() * 0.8), k = 5 + Math.floor(R() * 4), pts = [];
      const rot = (R() - 0.5) * 0.7;
      for (let j = 0; j < k; j++) { const a = j / k * 6.2832 + R() * 0.5, rr = 0.6 + R() * 0.5; const px = Math.cos(a) * rx * rr, py = Math.sin(a) * ry * rr; pts.push([cx + px * Math.cos(rot) - py * Math.sin(rot), cy + px * Math.sin(rot) + py * Math.cos(rot)]); }
      poly(g, pts, i % 3 === 0 ? c2 : c1);
    }
  } else if (sk.pat === "dazzle") {                             // razzle dazzle: slanted wedges of 4 colours with hard black edges
    let x = -H;
    const cols = [c0, c1, c2, c3];
    while (x < W + H) {
      const w = H * (0.35 + R() * 1.1), sl = (R() < 0.5 ? -1 : 1) * H * (0.5 + R() * 1.1), col = cols[Math.floor(R() * 4)];
      poly(g, [[x, 0], [x + w, 0], [x + w + sl, H], [x + sl, H]], col);
      if (R() < 0.55) poly(g, [[x + w * 0.2, 0], [x + w * 0.65, 0], [x + w * 0.65 + sl * 0.6, H * 0.6], [x + w * 0.2 + sl * 0.6, H * 0.6]], cols[Math.floor(R() * 4)]);
      g.strokeStyle = "rgba(8,12,18,0.85)"; g.lineWidth = Math.max(1.5, H * 0.045); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + sl, H); g.stroke();
      x += w * (0.55 + R() * 0.5);
    }
  } else if (sk.pat === "wave") {                               // long wave bands
    for (let b = 0; b < 7; b++) {
      const y0 = (b + 0.5) / 7 * H, amp = H * (0.07 + R() * 0.1), f = (2 + R() * 3) * 6.2832 / W * 3, ph = R() * 6.28, th = H * (0.07 + R() * 0.09);
      g.beginPath(); for (let x = 0; x <= W; x += 6) { const y = y0 + Math.sin(x * f + ph) * amp; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      for (let x = W; x >= 0; x -= 6) g.lineTo(x, y0 + Math.sin(x * f + ph) * amp + th);
      g.closePath(); g.fillStyle = b % 2 ? c1 : c2; g.fill();
    }
  } else if (sk.pat === "tiger") {                              // diagonal jagged stripes
    const step = H * 0.8;
    for (let x = -H * 2; x < W + H; x += step * (0.9 + R() * 0.7)) {
      const w = step * (0.28 + R() * 0.35), sl = H * (0.9 + R() * 0.3), pts = [];
      pts.push([x, 0]);
      for (let y = 0; y <= H; y += H / 4) pts.push([x + sl * y / H + (R() - 0.5) * w * 0.55, y]);
      for (let y = H; y >= 0; y -= H / 4) pts.push([x + w + sl * y / H + (R() - 0.5) * w * 0.55, y]);
      poly(g, pts, R() < 0.28 ? c2 : c1);
    }
  }
}
// plate detail common to all hull paint: frames, strakes, rivets, grime, waterline staining (the same language as the stock hull texture)
function drawPlates(g, W, H, R, light) {
  g.strokeStyle = light ? "rgba(255,255,255,0.10)" : "rgba(10,14,20,0.30)"; g.lineWidth = Math.max(1, H * 0.012);
  for (let x = 0; x <= W; x += W / 28) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (const y of [H * 0.34, H * 0.68]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(${R() < 0.5 ? "255,255,255" : "0,0,0"},${0.02 + R() * 0.035})`; g.fillRect(R() * W, R() * H, 6 + R() * 50, 3 + R() * H * 0.2); }
  const bt = g.createLinearGradient(0, H * 0.78, 0, H); bt.addColorStop(0, "rgba(10,14,18,0)"); bt.addColorStop(1, "rgba(10,14,18,0.5)"); g.fillStyle = bt; g.fillRect(0, H * 0.78, W, H * 0.22);
}

// ------------------------------------------------------------------ sci-fi: diffuse (dark armour) + emissive (the glow) ----------------------------------
function drawSciFi(g, ge, W, H, sk, R) {
  const [c0, c1, c2] = sk.c, glow = sk.glow;
  g.fillStyle = c0; g.fillRect(0, 0, W, H);
  ge.fillStyle = "#000"; ge.fillRect(0, 0, W, H);
  // armour plates: slightly different tones with bevelled seams (the lines also glow faintly)
  const pw = W / 24;
  for (let i = 0; i < 24; i++) for (let j = 0; j < 3; j++) {
    g.fillStyle = (i + j) % 2 ? c2 : c1; g.globalAlpha = 0.28 + R() * 0.2; g.fillRect(i * pw + 1, j * H / 3 + 1, pw - 2, H / 3 - 2); g.globalAlpha = 1;
  }
  g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(0, 0, W, H * 0.06);
  const line = (a, b, c, d, w, col, alpha) => { ge.strokeStyle = col; ge.globalAlpha = alpha; ge.lineWidth = w; ge.lineCap = "round"; ge.beginPath(); ge.moveTo(a, b); ge.lineTo(c, d); ge.stroke(); ge.globalAlpha = 1; };
  if (sk.pat === "circuit") {
    for (let i = 0; i <= 24; i++) line(i * pw, 0, i * pw, H, 1, glow, 0.25);
    for (let j = 1; j < 3; j++) line(0, j * H / 3, W, j * H / 3, 1, glow, 0.2);
    for (let t = 0; t < 26; t++) {                              // traces with right angles and node pads
      let x = Math.floor(R() * 24) * pw, y = Math.floor(R() * 4) * H / 3; ge.strokeStyle = glow; ge.lineWidth = Math.max(2, H * 0.03); ge.globalAlpha = 0.9; ge.shadowColor = glow; ge.shadowBlur = H * 0.08;
      ge.beginPath(); ge.moveTo(x, y);
      for (let k = 0; k < 4; k++) { if (k % 2) y = clamp(y + (R() < 0.5 ? -1 : 1) * H / 3, 0, H); else x += (R() < 0.5 ? -1 : 1) * pw * (1 + Math.floor(R() * 3)); ge.lineTo(x, y); }
      ge.stroke(); ge.fillStyle = glow; ge.beginPath(); ge.arc(x, y, H * 0.045, 0, 6.2832); ge.fill(); ge.shadowBlur = 0; ge.globalAlpha = 1;
    }
  } else if (sk.pat === "hex") {
    const r = H * 0.2, hx = r * 1.5, hy = r * 1.732;
    for (let cx = 0, col = 0; cx < W + r; cx += hx, col++) for (let cy = (col % 2 ? hy / 2 : 0); cy < H + r; cy += hy) {
      const pts = []; for (let k = 0; k < 6; k++) pts.push([cx + Math.cos(k * 1.0472) * r * 0.9, cy + Math.sin(k * 1.0472) * r * 0.9]);
      ge.beginPath(); pts.forEach((p, i) => (i ? ge.lineTo(p[0], p[1]) : ge.moveTo(p[0], p[1]))); ge.closePath();
      const lv = R(); ge.strokeStyle = glow; ge.globalAlpha = 0.35; ge.lineWidth = 1.5; ge.stroke();
      if (lv > 0.55) { const gr = ge.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, "#ffd9a0"); gr.addColorStop(0.45, glow); gr.addColorStop(1, "rgba(0,0,0,0)"); ge.globalAlpha = 0.35 + lv * 0.65; ge.fillStyle = gr; ge.fill(); }
      ge.globalAlpha = 1;
    }
  } else {                                                      // nebula
    for (let i = 0; i < 70; i++) {
      const cx = R() * W, cy = R() * H, rr = H * (0.5 + R() * 1.6), col = R() < 0.6 ? sk.glow : sk.glow2 || sk.glow;
      let gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr); gr.addColorStop(0, i % 2 ? "rgba(120,70,220,0.30)" : "rgba(40,170,190,0.22)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      gr = ge.createRadialGradient(cx, cy, 0, cx, cy, rr); gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)"); ge.globalAlpha = 0.16 + R() * 0.2; ge.fillStyle = gr; ge.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); ge.globalAlpha = 1;
    }
    for (let i = 0; i < 420; i++) { ge.fillStyle = R() < 0.5 ? "#ffffff" : (R() < 0.5 ? sk.glow : sk.glow2 || "#ffffff"); ge.globalAlpha = 0.5 + R() * 0.5; const rs = 0.8 + R() * H * 0.018; ge.beginPath(); ge.arc(R() * W, R() * H, rs, 0, 6.2832); ge.fill(); }
    ge.globalAlpha = 1;
  }
  // the waterline fades the glow out
  const fade = ge.createLinearGradient(0, H * 0.8, 0, H); fade.addColorStop(0, "rgba(0,0,0,0)"); fade.addColorStop(1, "rgba(0,0,0,0.85)"); ge.fillStyle = fade; ge.fillRect(0, H * 0.8, W, H * 0.2);
}

function makeTex(cv, def) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.flipY = false;                                               // hull v = 0 at the deck edge, 1 at the waterline: canvas top = deck edge
  t.repeat.set(30 / def.length, 1);                              // the stock hull UVs run L / 30 times along the ship: one canvas = the whole hull side
  if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function hullTextures(def, sk) {
  const FBv = def.freeboard * 0.8 + 0.6, W = 1536, H = clamp(Math.round(W * FBv / def.length), 48, 256);
  const key = `${sk.id}|${W}x${H}`;
  let r = texCache.get(key);
  if (r) return r;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d"), R = rngOf(seedOf(sk.id + def.id));
  let ev = null;
  if (sk.kind === "scifi") {
    const ce = document.createElement("canvas"); ce.width = W; ce.height = H;
    drawSciFi(g, ce.getContext("2d"), W, H, sk, R);
    drawPlates(g, W, H, R, true);
    ev = ce;
  } else { drawCamo(g, W, H, sk, R); drawPlates(g, W, H, R, sk.id === "arctic_wave"); }
  r = { map: makeTex(cv, def), emi: ev ? makeTex(ev, def) : null };
  texCache.set(key, r);
  return r;
}

function cloneMat(base, key, setup) {
  let m = matCache.get(key);
  if (m) return m;
  m = base.clone(); setup(m); m.needsUpdate = true; matCache.set(key, m);
  return m;
}

/** paints the skin on the model. Safe to call once per freshly built model; unknown skin / any failure = stock paint. */
export function applyShipSkin(root, def, skinId) {
  try {
    const sk = SKIN_BY_ID[skinId];
    if (!sk || !root || !root.children[0]) return false;
    const body = root.children[0], paint = nationPaint(def), scifi = sk.kind === "scifi";
    const role = (mt) => {
      if (mt.map) return "hull";
      const h = mt.color ? mt.color.getHex() : -1;
      if (h === paint.upper) return "up";
      if (h === paint.dark) return "dk";
      if (h === paint.deck) return "dc";
      if (h === paint.accent) return "ac";
      return null;
    };
    const identity = (o) => o.position.lengthSq() < 1e-9 && Math.abs(o.rotation.x) + Math.abs(o.rotation.y) + Math.abs(o.rotation.z) < 1e-6 && Math.abs(o.scale.x - 1) + Math.abs(o.scale.y - 1) + Math.abs(o.scale.z - 1) < 1e-6;
    const solid = (o) => { if (!identity(o)) return false; for (let p = o.parent; p && p !== body; p = p.parent) if (!identity(p)) return false; return true; };
    let tex = null;
    body.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const rl = role(o.material);
      if (!rl || (rl !== "hull" && !solid(o))) return;
      const key = `${def.id}|${sk.id}|${rl}|${o.material.uuid}`;
      let m;
      if (rl === "hull") {
        if (!tex) tex = hullTextures(def, sk);
        m = cloneMat(o.material, key, (x) => {
          x.map = tex.map; x.color.setHex(0xffffff);
          if (scifi) { x.metalness = 0.55; x.roughness = 0.38; x.emissive.setHex(0xffffff); x.emissiveMap = tex.emi; x.emissiveIntensity = 1; animated.push({ mat: x, base: 1, phase: seedOf(def.id) % 7, tex: tex.emi, speed: sk.pat === "circuit" ? 0.045 : sk.pat === "hex" ? 0.02 : 0.012 }); }
        });
      } else {
        const col = { up: sk.up, dk: sk.dk, dc: sk.dc, ac: scifi ? sk.c[2] : sk.c[2] }[rl];
        m = cloneMat(o.material, key, (x) => {
          x.color.setHex(hexN(col));
          if (scifi) { x.metalness = 0.5; x.roughness = 0.4; if (rl === "ac") { x.emissive.setHex(hexN(sk.glow)); x.emissiveIntensity = 1.4; animated.push({ mat: x, base: 1.4, phase: 1.3, tex: null, speed: 0 }); } }
        });
      }
      o.material = m;
    });
    root.userData.skin = sk.id;
    return true;
  } catch (e) { console.warn("[naval] skin failed", skinId, e); return false; }
}

/** call every frame (any ship view): pulses the sci-fi glow and slides the light along the hulls */
export function tickShipSkins(t) {
  for (const a of animated) {
    a.mat.emissiveIntensity = a.base * (0.72 + 0.28 * Math.sin(t * 1.9 + a.phase));
    if (a.tex && a.speed) a.tex.offset.x = (t * a.speed) % 1;
  }
}
