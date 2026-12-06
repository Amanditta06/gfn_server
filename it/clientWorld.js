// =========================================================================
// it/clientWorld.js — IRON TIDES Sculpted 3D Naval Engine (Three.js)
// Solid Closed Lofted Hulls • Single-H Helipad • Grounded Weapon Plinths
// Organic Mesh Terrain Islands • Real 3D Part Thumbnail Renderer (Zero-Lag)
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  IT_CONFIG,
  HULLS,
  ENGINES,
  ARMORS,
  WEAPONS,
  AIRCRAFT,
  NAVAL_MAPS
} from "./catalog.js";

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ==================== DETERMINISTIC 2D NOISE FOR ORGANIC TERRAIN ====================
function hash2(ix, iz, seed) {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, seed) {
  return (
    noise2D(x, z, seed) * 0.56 +
    noise2D(x * 2.15 + 11.3, z * 2.15 - 7.1, seed + 17) * 0.30 +
    noise2D(x * 4.4 - 5.2, z * 4.4 + 9.4, seed + 41) * 0.14
  );
}

// ==================== RICH PROCEDURAL NAVAL TEXTURES ====================
function makeTex(size, drawFn, rx = 1, ry = 1, clamp = false) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  drawFn(c.getContext("2d"), size);
  const tex = new THREE.CanvasTexture(c);
  if (clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TEX_OCEAN = makeTex(256, (g, s) => {
  const bg = g.createLinearGradient(0, 0, s, s);
  bg.addColorStop(0, "#145374");
  bg.addColorStop(0.5, "#1b6a91");
  bg.addColorStop(1, "#124966");
  g.fillStyle = bg;
  g.fillRect(0, 0, s, s);

  for (let i = 0; i < 64; i++) {
    const cx = (i * 59) % s;
    const cy = (i * 43) % s;
    const rx = 20 + (i % 5) * 8;
    const ry = 5 + (i % 3) * 3;
    g.fillStyle = i % 2 === 0 ? "rgba(186, 230, 253, 0.11)" : "rgba(6, 30, 52, 0.18)";
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0.25, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "rgba(186, 230, 253, 0.12)";
  g.lineWidth = 1.6;
  for (let y = 16; y < s; y += 32) {
    g.beginPath();
    for (let x = 0; x <= s; x += 12) {
      const wy = y + Math.sin((x / s) * Math.PI * 4 + y * 0.2) * 3.8;
      if (x === 0) g.moveTo(x, wy);
      else g.lineTo(x, wy);
    }
    g.stroke();
  }
}, 44, 44);

const TEX_HULL_STEEL = makeTex(128, (g, s) => {
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, "#e2e8f0");
  grad.addColorStop(0.55, "#cbd5e1");
  grad.addColorStop(1, "#94a3b8");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(15, 23, 42, 0.24)";
  g.lineWidth = 1.5;
  for (let y = 32; y < s; y += 32) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
  }
  for (let x = 32; x < s; x += 64) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke();
  }
  g.fillStyle = "rgba(255, 255, 255, 0.10)";
  for (let i = 0; i < 16; i++) {
    g.fillRect((i * 19) % s, (i * 27) % s, 2, 18);
  }
}, 3, 1);

const TEX_FLIGHT_DECK = makeTex(256, (g, s) => {
  g.fillStyle = "#242e3b";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "rgba(255,255,255,0.035)";
  for (let i = 0; i < 140; i++) g.fillRect((i * 41) % s, (i * 23) % s, 4, 4);
  g.fillStyle = "#eab308";
  g.fillRect(10, 0, 6, s);
  g.fillRect(s - 16, 0, 6, s);
  g.fillStyle = "#dc2626";
  g.fillRect(20, 0, 3, s);
  g.fillRect(s - 23, 0, 3, s);
  g.fillStyle = "#f8fafc";
  for (let y = 10; y < s; y += 34) g.fillRect(s * 0.5 - 4, y, 8, 20);
  g.fillStyle = "#64748b";
  g.fillRect(s * 0.32, 0, 4, s);
  g.fillRect(s * 0.68, 0, 4, s);
}, 1, 2);

// Single crisp H helipad texture (ClampToEdgeWrapping so it NEVER tiles!)
const TEX_HELIPAD = makeTex(256, (g, s) => {
  g.fillStyle = "#1c2635";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(148, 163, 184, 0.35)";
  g.lineWidth = 6;
  g.strokeRect(8, 8, s - 16, s - 16);
  g.strokeStyle = "#facc15";
  g.lineWidth = 10;
  g.beginPath(); g.arc(s * 0.5, s * 0.5, s * 0.39, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(248, 250, 252, 0.38)";
  g.lineWidth = 4;
  g.beginPath(); g.arc(s * 0.5, s * 0.5, s * 0.31, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#f8fafc";
  g.fillRect(s * 0.33, s * 0.27, 20, s * 0.46);
  g.fillRect(s * 0.67 - 20, s * 0.27, 20, s * 0.46);
  g.fillRect(s * 0.33, s * 0.5 - 10, s * 0.34, 20);
}, 1, 1, true);

const TEX_DRYDOCK_CONCRETE = makeTex(256, (g, s) => {
  g.fillStyle = "#2b3545";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(15, 23, 42, 0.45)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.fillStyle = "#eab308";
  g.fillRect(0, s - 14, s, 10);
  g.fillStyle = "#111827";
  for (let x = 0; x < s; x += 32) g.fillRect(x, s - 14, 14, 10);
}, 4, 4);

// ==================== SCULPTED PROCEDURAL GEOMETRY GENERATORS ====================
const BEVEL_GEO_CACHE = new Map();
function getBeveledGeo(w, h, d, r = 0.22, bevel = 0.14) {
  const key = `${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}_${r.toFixed(2)}_${bevel.toFixed(2)}`;
  let geo = BEVEL_GEO_CACHE.get(key);
  if (geo) return geo;

  const hw = Math.max(0.06, w * 0.5 - bevel);
  const hd = Math.max(0.06, d * 0.5 - bevel);
  const rad = Math.min(r, hw * 0.85, hd * 0.85);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + rad, -hd);
  shape.lineTo(hw - rad, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + rad);
  shape.lineTo(hw, hd - rad);
  shape.quadraticCurveTo(hw, hd, hw - rad, hd);
  shape.lineTo(-hw + rad, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - rad);
  shape.lineTo(-hw, -hd + rad);
  shape.quadraticCurveTo(-hw, -hd, -hw + rad, -hd);

  const extrudeDepth = Math.max(0.05, h - bevel * 2);
  geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.center();
  geo.computeVertexNormals();
  BEVEL_GEO_CACHE.set(key, geo);
  return geo;
}

const GEO_TURRET_CUPOLA = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(-0.75, 1.15);
  sh.lineTo(0.75, 1.15);
  sh.lineTo(1.05, 0.30);
  sh.lineTo(0.68, -1.05);
  sh.lineTo(-0.68, -1.05);
  sh.lineTo(-1.05, 0.30);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.24,
    bevelSize: 0.22,
    bevelSegments: 3
  });
  g.rotateX(-Math.PI * 0.5);
  g.center();
  g.computeVertexNormals();
  return g;
})();

const GEO_NAVAL_BARREL = (() => {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.22, 0.0),
    new THREE.Vector2(0.20, 0.65),
    new THREE.Vector2(0.24, 0.85),
    new THREE.Vector2(0.24, 1.35),
    new THREE.Vector2(0.16, 1.50),
    new THREE.Vector2(0.12, 3.65),
    new THREE.Vector2(0.15, 3.85),
    new THREE.Vector2(0.11, 3.92),
    new THREE.Vector2(0.001, 3.92)
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.rotateX(-Math.PI * 0.5);
  g.computeVertexNormals();
  return g;
})();

const GEO_MISSILE_BODY = (() => {
  const pts = [
    new THREE.Vector2(0.001, -1.35),
    new THREE.Vector2(0.22, -1.35),
    new THREE.Vector2(0.26, -1.05),
    new THREE.Vector2(0.26, 0.65),
    new THREE.Vector2(0.22, 1.05),
    new THREE.Vector2(0.12, 1.42),
    new THREE.Vector2(0.001, 1.65)
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.computeVertexNormals();
  return g;
})();

const GEO_TORPEDO_BODY = (() => {
  const pts = [
    new THREE.Vector2(0.001, -1.65),
    new THREE.Vector2(0.14, -1.55),
    new THREE.Vector2(0.32, -1.15),
    new THREE.Vector2(0.34, 0.95),
    new THREE.Vector2(0.28, 1.35),
    new THREE.Vector2(0.14, 1.58),
    new THREE.Vector2(0.001, 1.65)
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.computeVertexNormals();
  return g;
})();

const GEO_CIWS_DOME = (() => {
  const pts = [
    new THREE.Vector2(0.66, 0.0),
    new THREE.Vector2(0.56, 0.35),
    new THREE.Vector2(0.52, 1.35),
    new THREE.Vector2(0.46, 1.65),
    new THREE.Vector2(0.30, 1.90),
    new THREE.Vector2(0.001, 2.02)
  ];
  const g = new THREE.LatheGeometry(pts, 14);
  g.computeVertexNormals();
  return g;
})();

const GEO_HELI_FUSELAGE = (() => {
  const pts = [
    new THREE.Vector2(0.001, -1.75),
    new THREE.Vector2(0.24, -1.55),
    new THREE.Vector2(0.56, -0.95),
    new THREE.Vector2(0.66, -0.15),
    new THREE.Vector2(0.60, 0.85),
    new THREE.Vector2(0.32, 1.50),
    new THREE.Vector2(0.16, 3.15),
    new THREE.Vector2(0.001, 3.35)
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.rotateX(Math.PI * 0.5);
  g.scale(0.95, 0.86, 1.0);
  g.computeVertexNormals();
  return g;
})();

const GEO_JET_FUSELAGE = (() => {
  const pts = [
    new THREE.Vector2(0.001, -2.75),
    new THREE.Vector2(0.18, -2.20),
    new THREE.Vector2(0.42, -1.15),
    new THREE.Vector2(0.54, 0.15),
    new THREE.Vector2(0.48, 1.55),
    new THREE.Vector2(0.34, 2.15),
    new THREE.Vector2(0.001, 2.25)
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.rotateX(Math.PI * 0.5);
  g.scale(1.05, 0.66, 1.0);
  g.computeVertexNormals();
  return g;
})();

const GEO_JET_WINGS = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.95);
  sh.lineTo(3.25, -0.95);
  sh.lineTo(3.10, -1.55);
  sh.lineTo(0.85, -1.30);
  sh.lineTo(0, -1.45);
  sh.lineTo(-0.85, -1.30);
  sh.lineTo(-3.10, -1.55);
  sh.lineTo(-3.25, -0.95);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.06,
    bevelSegments: 2
  });
  g.rotateX(-Math.PI * 0.5);
  g.center();
  g.computeVertexNormals();
  return g;
})();

const GEO_TREE_CANOPY = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const bump = 0.85 + 0.30 * Math.sin(x * 3.7 + z * 2.9 + y * 2.1);
    pos.setXYZ(i, x * bump, y * (bump * 0.78), z * bump);
  }
  g.computeVertexNormals();
  return g;
})();

const GEO_HELIPAD_PLANE = (() => {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI * 0.5);
  return g;
})();

const GEO_SPHERE_SMOOTH = new THREE.SphereGeometry(1, 14, 10);
const GEO_PLUME_SMOOTH  = new THREE.ConeGeometry(1, 1, 14);
const GEO_CYL_SMOOTH    = new THREE.CylinderGeometry(1, 1, 1, 16);
const GEO_TORUS_SMOOTH  = new THREE.TorusGeometry(1, 0.12, 8, 28);
const GEO_RING_FLAT     = new THREE.RingGeometry(0.84, 1.0, 40);
GEO_RING_FLAT.rotateX(-Math.PI * 0.5);

// ==================== LOFTED CLOSED CURVED WARSHIP HULL GENERATOR ====================
const HULL_GEO_CACHE = new Map();

function buildLoftedSurfaceHull(L, B, H, style) {
  const stations = 18;
  const profilePts = 9;
  const positions = [];
  const uvs = [];
  const indices = [];

  const isCarrier = style === "lhd" || style === "cvn";
  const isPt = style === "pt";

  function stationParams(t) {
    let halfB;
    if (t <= 0.0001) {
      halfB = 0.0;
    } else if (t < 0.38) {
      const u = t / 0.38;
      halfB = (B * 0.5) * Math.pow(Math.sin(u * Math.PI * 0.5), isCarrier ? 0.72 : 0.85);
    } else if (t < 0.76) {
      const u = (t - 0.38) / 0.38;
      halfB = (B * 0.5) * (1.0 + Math.sin(u * Math.PI) * 0.02);
    } else {
      const u = (t - 0.76) / 0.24;
      const sternRatio = isCarrier ? 0.82 : isPt ? 0.80 : 0.68;
      halfB = (B * 0.5) * (1.0 - (1 - sternRatio) * (u * u));
    }

    const sheer = t < 0.28 ? Math.pow(1 - t / 0.28, 1.8) * (isCarrier ? 0.32 : 0.65) : 0;
    const deckY = H + sheer;
    const draft = isCarrier ? -2.2 : isPt ? -0.9 : -1.55;
    const flare = isCarrier ? 1.08 : style === "ddg" || style === "frigate" ? 0.94 : 1.04;
    return { halfB, deckY, draft, flare };
  }

  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const z = -L * 0.5 + t * L;
    const { halfB, deckY, draft, flare } = stationParams(t);
    const wlB = halfB * (1.0 / flare);
    const bilgeB = wlB * 0.72;
    const midY = deckY * 0.42;

    const ring = [
      [ halfB,      deckY],
      [ wlB,        midY],
      [ wlB * 0.96, 0.0],
      [ bilgeB,     draft * 0.72],
      [ 0.0,        draft],
      [-bilgeB,     draft * 0.72],
      [-wlB * 0.96, 0.0],
      [-wlB,        midY],
      [-halfB,      deckY]
    ];

    for (let j = 0; j < profilePts; j++) {
      const [px, py] = ring[j];
      positions.push(px, py, z);
      uvs.push(t * 2.5, j / (profilePts - 1));
    }
  }

  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < profilePts - 1; j++) {
      const a = i * profilePts + j;
      const b = a + 1;
      const c = (i + 1) * profilePts + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(c, d, b);
    }
  }

  // Completely closed transom stern cap (including top closing triangle!)
  const lastP = stationParams(1.0);
  const lastWlB = lastP.halfB * (1.0 / lastP.flare);
  const lastBilgeB = lastWlB * 0.72;
  const lastMidY = lastP.deckY * 0.42;
  const sternRing = [
    [ lastP.halfB,    lastP.deckY],
    [ lastWlB,        lastMidY],
    [ lastWlB * 0.96, 0.0],
    [ lastBilgeB,     lastP.draft * 0.72],
    [ 0.0,            lastP.draft],
    [-lastBilgeB,     lastP.draft * 0.72],
    [-lastWlB * 0.96, 0.0],
    [-lastWlB,        lastMidY],
    [-lastP.halfB,    lastP.deckY]
  ];

  const sternRingStart = positions.length / 3;
  for (let j = 0; j < profilePts; j++) {
    const [px, py] = sternRing[j];
    positions.push(px, py, L * 0.5);
    uvs.push(0.5 + px / Math.max(1, B), (py - lastP.draft) / Math.max(1, lastP.deckY - lastP.draft));
  }
  const sternCenterIdx = positions.length / 3;
  positions.push(0, (lastP.deckY + lastP.draft) * 0.48, L * 0.5);
  uvs.push(0.5, 0.5);

  for (let j = 0; j < profilePts - 1; j++) {
    indices.push(sternCenterIdx, sternRingStart + j + 1, sternRingStart + j);
  }
  indices.push(sternCenterIdx, sternRingStart + 0, sternRingStart + (profilePts - 1));

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  hullGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  hullGeo.setIndex(indices);
  hullGeo.computeVertexNormals();

  // Flush armored weather deck cap + solid vertical gunwale rim (zero invisible edges)
  const dPos = [];
  const dUvs = [];
  const dIdx = [];

  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const z = -L * 0.5 + t * L;
    const { halfB, deckY } = stationParams(t);
    const w = halfB * 1.015;
    dPos.push( w, deckY + 0.08, z); dUvs.push(1, t * 2);
    dPos.push(-w, deckY + 0.08, z); dUvs.push(0, t * 2);
    dPos.push( w, deckY - 0.18, z); dUvs.push(1, t * 2);
    dPos.push(-w, deckY - 0.18, z); dUvs.push(0, t * 2);
  }

  for (let i = 0; i < stations; i++) {
    const a = i * 4;
    const c = (i + 1) * 4;
    dIdx.push(a + 0, a + 1, c + 0);
    dIdx.push(a + 1, c + 1, c + 0);
    dIdx.push(a + 0, c + 0, a + 2);
    dIdx.push(c + 0, c + 2, a + 2);
    dIdx.push(a + 1, a + 3, c + 1);
    dIdx.push(c + 1, a + 3, c + 3);
  }
  const lastRow = stations * 4;
  dIdx.push(lastRow + 0, lastRow + 2, lastRow + 1);
  dIdx.push(lastRow + 2, lastRow + 3, lastRow + 1);

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute("position", new THREE.Float32BufferAttribute(dPos, 3));
  deckGeo.setAttribute("uv", new THREE.Float32BufferAttribute(dUvs, 2));
  deckGeo.setIndex(dIdx);
  deckGeo.computeVertexNormals();

  return { hullGeo, deckGeo };
}

function buildHydrodynamicSubHull(L, B) {
  const pts = [];
  const steps = 22;
  const rMax = B * 0.50;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = -L * 0.5 + t * L;
    let rad;
    if (t < 0.22) {
      const u = t / 0.22;
      rad = rMax * Math.pow(Math.sin(u * Math.PI * 0.5), 0.62);
    } else if (t < 0.66) {
      rad = rMax;
    } else {
      const u = (t - 0.66) / 0.34;
      rad = rMax * Math.cos(u * Math.PI * 0.5);
    }
    pts.push(new THREE.Vector2(Math.max(0.01, rad), y));
  }
  const hullGeo = new THREE.LatheGeometry(pts, 20);
  hullGeo.rotateX(Math.PI * 0.5);
  hullGeo.scale(1.0, 0.84, 1.0);
  hullGeo.computeVertexNormals();

  const sailSh = new THREE.Shape();
  sailSh.moveTo(0, -2.9);
  sailSh.quadraticCurveTo(0.88, -2.5, 0.82, -0.5);
  sailSh.lineTo(0.62, 2.2);
  sailSh.quadraticCurveTo(0, 2.9, -0.62, 2.2);
  sailSh.lineTo(-0.82, -0.5);
  sailSh.quadraticCurveTo(-0.88, -2.5, 0, -2.9);
  const sailGeo = new THREE.ExtrudeGeometry(sailSh, {
    depth: 3.1,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.16,
    bevelSegments: 2,
    curveSegments: 8
  });
  sailGeo.rotateX(-Math.PI * 0.5);
  sailGeo.center();
  sailGeo.computeVertexNormals();

  return { hullGeo, sailGeo };
}

function buildCarrierFlightDeckGeo(L, B, isCvn) {
  const sh = new THREE.Shape();
  const hl = L * 0.5;
  const hb = B * 0.5;
  sh.moveTo(-hb * 0.62, hl);
  sh.quadraticCurveTo(0, hl + 1.2, hb * 0.68, hl);
  sh.lineTo(hb * 0.96, hl * 0.45);
  sh.lineTo(hb * 0.98, -hl * 0.72);
  sh.quadraticCurveTo(hb * 0.90, -hl, hb * 0.68, -hl);
  sh.lineTo(-hb * 0.76, -hl);
  sh.quadraticCurveTo(-hb * 0.96, -hl * 0.85, -hb * (isCvn ? 1.12 : 0.98), -hl * 0.18);
  sh.lineTo(-hb * 0.88, hl * 0.55);
  sh.closePath();

  const g = new THREE.ExtrudeGeometry(sh, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.18,
    bevelSegments: 2,
    curveSegments: 6
  });
  g.rotateX(-Math.PI * 0.5);
  g.center();
  g.computeVertexNormals();
  return g;
}

function getCachedHullGeos(hullDef) {
  let cached = HULL_GEO_CACHE.get(hullDef.id);
  if (cached) return cached;
  if (hullDef.style === "sub") {
    cached = buildHydrodynamicSubHull(hullDef.length, hullDef.beam);
  } else {
    cached = buildLoftedSurfaceHull(hullDef.length, hullDef.beam, hullDef.freeboard, hullDef.style);
    if (hullDef.style === "lhd" || hullDef.style === "cvn") {
      cached.flightDeckGeo = buildCarrierFlightDeckGeo(hullDef.length, hullDef.beam, hullDef.style === "cvn");
    }
  }
  HULL_GEO_CACHE.set(hullDef.id, cached);
  return cached;
}

// ==================== SHARED MATERIAL CACHE ====================
const MAT_DECK_DARK    = new THREE.MeshPhongMaterial({ color: "#1c2738", specular: 0x334155, shininess: 22, side: THREE.DoubleSide });
const MAT_BRIDGE_GLASS = new THREE.MeshPhongMaterial({ color: "#0c4a6e", specular: 0xbae6fd, shininess: 110 });
const MAT_STEEL_LIGHT  = new THREE.MeshPhongMaterial({ color: "#94a3b8", specular: 0xe2e8f0, shininess: 52 });
const MAT_STEEL_DARK   = new THREE.MeshPhongMaterial({ color: "#334155", specular: 0x64748b, shininess: 36 });
const MAT_RADOME_WHITE = new THREE.MeshPhongMaterial({ color: "#f1f5f9", specular: 0xffffff, shininess: 60 });
const MAT_FLIGHT_DECK  = new THREE.MeshPhongMaterial({ map: TEX_FLIGHT_DECK, specular: 0x334155, shininess: 18 });
const MAT_HELIPAD      = new THREE.MeshLambertMaterial({ map: TEX_HELIPAD });
const MAT_DRYDOCK      = new THREE.MeshLambertMaterial({ map: TEX_DRYDOCK_CONCRETE });
const MAT_CRANE_AMBER  = new THREE.MeshPhongMaterial({ color: "#d97706", specular: 0xfde68a, shininess: 30 });
const MAT_LIGHTHOUSE_W = new THREE.MeshLambertMaterial({ color: "#f8fafc" });
const MAT_LIGHTHOUSE_R = new THREE.MeshLambertMaterial({ color: "#dc2626" });
const MAT_RHIB_ORANGE  = new THREE.MeshPhongMaterial({ color: "#ea580c", specular: 0xfdba74, shininess: 32 });
const MAT_TERRAIN_VC   = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x22303c, shininess: 10 });

const HULL_MAT_CACHE  = new Map();
const GLOW_MAT_CACHE  = new Map();
const SOLID_MAT_CACHE = new Map();

function getHullMat(hex) {
  const k = String(hex || "#475569").toLowerCase();
  let m = HULL_MAT_CACHE.get(k);
  if (!m) {
    m = new THREE.MeshPhongMaterial({
      map: TEX_HULL_STEEL,
      color: k,
      specular: 0x64748b,
      shininess: 34,
      side: THREE.DoubleSide
    });
    HULL_MAT_CACHE.set(k, m);
  }
  return m;
}

function getGlowMat(hex) {
  const k = String(hex || "#38bdf8").toLowerCase();
  let m = GLOW_MAT_CACHE.get(k);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: k });
    GLOW_MAT_CACHE.set(k, m);
  }
  return m;
}

function getSolidMat(hex, shininess = 20) {
  const k = `${hex}_${shininess}`;
  let m = SOLID_MAT_CACHE.get(k);
  if (!m) {
    m = shininess > 0
      ? new THREE.MeshPhongMaterial({ color: hex, specular: 0x475569, shininess })
      : new THREE.MeshLambertMaterial({ color: hex });
    SOLID_MAT_CACHE.set(k, m);
  }
  return m;
}

function addMesh(parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// ==================== OVERHEAD SHIP TACTICAL PLATE ====================
function createShipOverheadPlate(name, hullClass, tier, team) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 72;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(22, 6.2, 1);

  let lastSig = "";
  function update(hp, maxHp, locked = false) {
    const r = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const sig = `${Math.round(r * 40)}_${locked ? 1 : 0}`;
    if (sig === lastSig) return;
    lastSig = sig;

    g.clearRect(0, 0, 256, 72);
    g.fillStyle = "rgba(5, 13, 24, 0.84)";
    g.fillRect(6, 4, 244, 64);
    g.strokeStyle = locked ? "#facc15" : team === "blue" ? "#38bdf8" : "#f43f5e";
    g.lineWidth = locked ? 5 : 3;
    g.strokeRect(6, 4, 244, 64);

    g.fillStyle = locked ? "#fef08a" : team === "blue" ? "#bae6fd" : "#fecdd3";
    g.font = "bold 17px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(name || "WARSHIP").slice(0, 19), 128, 22);

    g.fillStyle = "#94a3b8";
    g.font = "bold 12px sans-serif";
    g.fillText(`T${tier} • ${hullClass}${locked ? " [LOCKED]" : ""}`, 128, 39);

    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fillRect(16, 51, 224, 11);
    g.fillStyle = team === "blue" ? "#4ade80" : "#fb7185";
    g.fillRect(16, 51, Math.round(224 * r), 11);

    tex.needsUpdate = true;
  }

  update(100, 100, false);
  return { sprite: sp, update, dispose() { tex.dispose(); mat.dispose(); } };
}

// ==================== SCULPTED WEAPONS, ENGINES, ARMOR & AIRCRAFT BUILDERS ====================
function buildNavalWeaponMesh(weaponId, hullMat) {
  const w = WEAPONS[weaponId];
  const g = new THREE.Group();
  if (!w) return g;
  const glow = getGlowMat(w.color || "#38bdf8");

  if (w.slotType === "gun") {
    // Anchored barbette pedestal extending slightly downward so turrets NEVER float on curved decks!
    addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, -0.10, 0, 1.18, 0.72, 1.18);
    if (w.kind === "railgun") {
      addMesh(g, GEO_TURRET_CUPOLA, hullMat, 0, 0.85, 0.1, 1.25, 1.35, 1.35);
      addMesh(g, getBeveledGeo(0.28, 0.42, 4.4, 0.08, 0.05), MAT_STEEL_DARK, -0.44, 0.92, -2.55);
      addMesh(g, getBeveledGeo(0.28, 0.42, 4.4, 0.08, 0.05), MAT_STEEL_DARK,  0.44, 0.92, -2.55);
      addMesh(g, GEO_CYL_SMOOTH, glow, 0, 0.92, -2.45, 0.11, 4.2, 0.11, Math.PI * 0.5, 0, 0);
    } else if (w.kind === "dual_cannon") {
      addMesh(g, GEO_TURRET_CUPOLA, hullMat, 0, 0.92, 0.1, 1.38, 1.45, 1.42);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT, -0.48, 0.98, -0.75, 1.12, 1.12, 1.15, 0.09, 0, 0);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT,  0.48, 0.98, -0.75, 1.12, 1.12, 1.15, 0.09, 0, 0);
    } else if (w.kind === "cannon") {
      addMesh(g, GEO_TURRET_CUPOLA, hullMat, 0, 0.78, 0.05, 1.05, 1.20, 1.12);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT, 0, 0.88, -0.65, 0.95, 0.95, 1.02, 0.09, 0, 0);
    } else {
      const sc = w.id === "gun_30_auto" ? 0.68 : 0.86;
      addMesh(g, GEO_TURRET_CUPOLA, hullMat, 0, 0.55 * sc, 0, 0.82 * sc, 0.92 * sc, 0.88 * sc);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT, 0, 0.62 * sc, -0.45 * sc, 0.65 * sc, 0.65 * sc, 0.72 * sc, 0.08, 0, 0);
    }
  } else if (w.slotType === "missile") {
    if (w.kind === "ballistic") {
      addMesh(g, getBeveledGeo(3.6, 1.35, 4.2, 0.45, 0.16), MAT_STEEL_DARK, 0, 0.36, 0);
      for (const ox of [-0.92, 0.92]) {
        for (const oz of [-1.05, 1.05]) {
          addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, ox, 1.12, oz, 0.68, 0.34, 0.68);
          addMesh(g, GEO_SPHERE_SMOOTH, glow, ox, 1.26, oz, 0.44, 0.16, 0.44);
        }
      }
    } else if (w.kind === "cruise") {
      addMesh(g, getBeveledGeo(3.1, 0.78, 3.7, 0.30, 0.10), MAT_STEEL_DARK, 0, 0.12, 0);
      for (const ox of [-0.72, 0.72]) {
        for (const oz of [-1.02, 0, 1.02]) {
          addMesh(g, getBeveledGeo(0.96, 0.16, 0.80, 0.14, 0.04), MAT_STEEL_LIGHT, ox, 0.52, oz);
        }
      }
      addMesh(g, GEO_CYL_SMOOTH, glow, 0, 0.54, 0, 0.14, 3.2, 0.14, Math.PI * 0.5, 0, 0);
    } else {
      addMesh(g, getBeveledGeo(2.7, 0.92, 2.5, 0.32, 0.12), MAT_STEEL_DARK, 0, 0.16, 0);
      for (const ox of [-0.72, 0, 0.72]) {
        addMesh(g, GEO_CYL_SMOOTH, hullMat, ox, 1.02, -0.1, 0.27, 2.7, 0.27, Math.PI * 0.32, 0, 0);
        addMesh(g, GEO_SPHERE_SMOOTH, glow, ox, 1.72, -1.18, 0.25, 0.25, 0.25);
      }
    }
  } else if (w.slotType === "torp") {
    if (w.kind === "depth_charge") {
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, 0.30, 0, 0.98, 1.25, 0.98);
      addMesh(g, GEO_TORUS_SMOOTH, glow, 0, 1.18, -0.25, 0.74, 0.74, 0.74, -0.45, 0, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, Math.cos(a) * 0.50, 1.18 + Math.sin(a) * 0.40, -0.45, 0.12, 1.65, 0.12, Math.PI * 0.35, 0, 0);
      }
    } else {
      addMesh(g, getBeveledGeo(2.2, 0.85, 2.5, 0.30, 0.10), MAT_STEEL_DARK, 0, 0.16, 0);
      for (const ox of [-0.52, 0, 0.52]) {
        addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, ox, 0.86, 0, 0.21, 3.0, 0.21, Math.PI * 0.5, 0, 0);
        addMesh(g, GEO_SPHERE_SMOOTH, glow, ox, 0.86, -1.48, 0.18, 0.18, 0.18);
      }
    }
  } else if (w.slotType === "aa") {
    // Grounded mounting collar for all AA/CIWS stations
    addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, -0.10, 0, 0.82, 0.65, 0.82);
    if (w.kind === "aa_ciws") {
      addMesh(g, GEO_CIWS_DOME, MAT_RADOME_WHITE, 0, 0.05, 0);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_DARK, 0, 0.95, -0.25, 0.52, 0.52, 0.45, 0.18, 0, 0);
    } else if (w.kind === "aa_sam") {
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, 0.45, 0, 0.78, 0.86, 0.78);
      addMesh(g, getBeveledGeo(1.60, 1.05, 1.85, 0.26, 0.12), hullMat, 0, 1.22, -0.1, 1, 1, 1, -0.35, 0, 0);
      addMesh(g, getBeveledGeo(1.18, 0.52, 0.20, 0.10, 0.04), glow, 0, 1.48, -0.96, 1, 1, 1, -0.35, 0, 0);
    } else if (w.kind === "aa_flak") {
      addMesh(g, GEO_TURRET_CUPOLA, hullMat, 0, 0.58, 0, 0.68, 0.82, 0.72);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT, -0.22, 0.82, -0.2, 0.45, 0.45, 0.55, 0.34, 0, 0);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT,  0.22, 0.82, -0.2, 0.45, 0.45, 0.55, 0.34, 0, 0);
    } else {
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, 0.42, 0, 0.38, 0.82, 0.38);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT, -0.16, 0.82, -0.1, 0.30, 0.30, 0.38, 0.08, 0, 0);
      addMesh(g, GEO_NAVAL_BARREL, MAT_STEEL_LIGHT,  0.16, 0.82, -0.1, 0.30, 0.30, 0.38, 0.08, 0, 0);
    }
  }
  return g;
}

// 3D Miniature Models for Engines & Armor (for Visual Inventory & Shop Thumbnails)
function buildEnginePreviewMesh(engineId) {
  const def = ENGINES[engineId] || ENGINES.eng_diesel;
  const g = new THREE.Group();
  const accent = getGlowMat(def.color || "#38bdf8");
  if (engineId === "eng_nuclear") {
    addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, 0.4, 0, 1.45, 2.2, 1.45);
    addMesh(g, GEO_TORUS_SMOOTH, accent, 0, 0.85, 0, 1.55, 1.55, 1.55, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_TORUS_SMOOTH, accent, 0, -0.05, 0, 1.55, 1.55, 1.55, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_SPHERE_SMOOTH, MAT_STEEL_LIGHT, 0, 1.5, 0, 1.35, 0.75, 1.35);
  } else if (engineId === "eng_codag" || engineId === "eng_turbine") {
    const dual = engineId === "eng_codag";
    const xs = dual ? [-0.95, 0.95] : [0];
    for (const x of xs) {
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, x, 0.4, 0, 0.72, 3.0, 0.72, Math.PI * 0.5, 0, 0);
      addMesh(g, GEO_TORUS_SMOOTH, accent, x, 0.4, -1.2, 0.74, 0.74, 0.74);
      addMesh(g, GEO_PLUME_SMOOTH, MAT_STEEL_DARK, x, 0.4, 1.85, 0.65, 0.85, 0.65, Math.PI * 0.5, 0, 0);
    }
  } else {
    addMesh(g, getBeveledGeo(2.2, 1.45, 3.0, 0.35, 0.16), MAT_STEEL_DARK, 0, 0.4, 0);
    for (const oz of [-0.9, 0, 0.9]) {
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, -0.55, 1.25, oz, 0.28, 0.65, 0.28, 0, 0, 0.35);
      addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT,  0.55, 1.25, oz, 0.28, 0.65, 0.28, 0, 0, -0.35);
    }
    addMesh(g, getBeveledGeo(2.35, 0.24, 2.2, 0.1, 0.05), accent, 0, 0.4, 0);
  }
  return g;
}

function buildArmorPreviewMesh(armorId) {
  const def = ARMORS[armorId] || ARMORS.arm_steel;
  const g = new THREE.Group();
  const accent = getGlowMat(def.color || "#38bdf8");
  const layers = armorId === "arm_reactive" ? 3 : armorId === "arm_kevlar" ? 2 : 1;
  for (let i = 0; i < layers; i++) {
    addMesh(g, getBeveledGeo(2.8 - i * 0.28, 2.4 - i * 0.22, 0.42, 0.35, 0.10), i % 2 === 0 ? MAT_STEEL_DARK : MAT_STEEL_LIGHT, 0, 0.3, i * 0.48 - 0.35);
  }
  addMesh(g, getBeveledGeo(2.1, 0.28, 0.22, 0.1, 0.04), accent, 0, 0.3, layers * 0.48 - 0.25);
  return g;
}

function buildAircraftModel(airId, scale = 1.0) {
  const def = AIRCRAFT[airId] || AIRCRAFT.heli_asw;
  const g = new THREE.Group();
  const bodyMat = getSolidMat(def.isHeli ? "#334155" : "#475569", 40);
  const glow = getGlowMat(def.color || "#38bdf8");

  if (def.isHeli) {
    addMesh(g, GEO_HELI_FUSELAGE, bodyMat, 0, 0.78, 0);
    addMesh(g, GEO_SPHERE_SMOOTH, MAT_BRIDGE_GLASS, 0, 0.92, -1.05, 0.50, 0.36, 0.65);
    addMesh(g, getBeveledGeo(0.16, 0.92, 0.65, 0.06, 0.03), glow, 0, 1.24, 3.05, 1, 1, 1, -0.25, 0, 0);
    addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK, -0.62, 0.14, -0.1, 0.07, 2.4, 0.07, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_CYL_SMOOTH, MAT_STEEL_DARK,  0.62, 0.14, -0.1, 0.07, 2.4, 0.07, Math.PI * 0.5, 0, 0);
    const rotor = new THREE.Group();
    rotor.position.set(0, 1.48, -0.18);
    addMesh(rotor, GEO_SPHERE_SMOOTH, MAT_STEEL_DARK, 0, 0, 0, 0.24, 0.18, 0.24);
    addMesh(rotor, getBeveledGeo(4.8, 0.05, 0.22, 0.04, 0.01), MAT_STEEL_LIGHT, 0, 0.04, 0);
    addMesh(rotor, getBeveledGeo(0.22, 0.05, 4.8, 0.04, 0.01), MAT_STEEL_LIGHT, 0, 0.04, 0);
    g.add(rotor);
    g.userData.rotor = rotor;
  } else {
    addMesh(g, GEO_JET_FUSELAGE, bodyMat, 0, 0.58, 0);
    addMesh(g, GEO_JET_WINGS, bodyMat, 0, 0.52, 0.18);
    addMesh(g, GEO_SPHERE_SMOOTH, MAT_BRIDGE_GLASS, 0, 0.88, -0.82, 0.28, 0.24, 0.78);
    addMesh(g, getBeveledGeo(0.12, 1.05, 0.95, 0.05, 0.02), glow, -0.58, 1.05, 1.55, 1, 1, 1, -0.22, 0,  0.30);
    addMesh(g, getBeveledGeo(0.12, 1.05, 0.95, 0.05, 0.02), glow,  0.58, 1.05, 1.55, 1, 1, 1, -0.22, 0, -0.30);
    addMesh(g, GEO_SPHERE_SMOOTH, glow, 0, 0.56, 2.28, 0.30, 0.26, 0.50);
  }

  g.scale.setScalar(scale);
  return g;
}

// ==================== MODULAR SCULPTED 3D WARSHIP BUILDER ====================
function buildModularShipVisual(build, teamTag = null, captainName = null, tier = 1) {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";

  const hullDef = HULLS[build?.hullId] || HULLS.hull_frigate;
  const hullMat = getHullMat(build?.paint || "#475569");
  const accentMat = getGlowMat(build?.accent || "#38bdf8");
  const teamGlow = teamTag ? getGlowMat(teamTag === "blue" ? "#38bdf8" : "#f43f5e") : accentMat;

  const L = hullDef.length;
  const B = hullDef.beam;
  const H = hullDef.freeboard;
  const style = hullDef.style || "frigate";
  const geos = getCachedHullGeos(hullDef);

  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  if (style === "sub") {
    addMesh(hullGroup, geos.hullGeo, hullMat, 0, 0.2, 0);
    addMesh(hullGroup, geos.sailGeo, hullMat, 0, 2.95, -3.2);
    addMesh(hullGroup, getBeveledGeo(4.8, 0.22, 1.15, 0.35, 0.06), hullMat, 0, 3.15, -3.6);
    addMesh(hullGroup, getBeveledGeo(4.5, 0.24, 1.65, 0.40, 0.06), MAT_DECK_DARK, 0, 0.20, L * 0.40);
    addMesh(hullGroup, getBeveledGeo(0.28, 3.6, 1.95, 0.45, 0.06), MAT_DECK_DARK, 0, 1.35, L * 0.40);
    addMesh(hullGroup, getBeveledGeo(1.05, 0.26, 0.22, 0.08, 0.04), teamGlow, 0, 4.45, -5.65);
    addMesh(hullGroup, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, 0, 5.65, -3.0, 0.13, 2.3, 0.13);
    addMesh(hullGroup, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, 0, 6.82, -3.0, 0.24, 0.24, 0.24);
  } else if (style === "lhd" || style === "cvn") {
    const isCvn = style === "cvn";
    addMesh(hullGroup, geos.hullGeo, hullMat, 0, 0, 0);
    addMesh(hullGroup, geos.deckGeo, MAT_DECK_DARK, 0, 0, 0);
    addMesh(hullGroup, geos.flightDeckGeo, MAT_FLIGHT_DECK, 0, H + 0.42, 0);
    addMesh(hullGroup, getBeveledGeo(B * 0.56, 0.16, 0.45, 0.12, 0.04), teamGlow, 0, H + 0.72, -L * 0.48);

    const islX = B * 0.35;
    const islZ = isCvn ? 3.5 : -2.5;
    const islW = B * 0.21;
    const islL = L * 0.26;
    addMesh(hullGroup, getBeveledGeo(islW, 5.8, islL, 0.75, 0.32), hullMat, islX, H + 3.1, islZ);
    addMesh(hullGroup, getBeveledGeo(islW * 0.92, 1.15, 1.35, 0.35, 0.10), MAT_BRIDGE_GLASS, islX, H + 4.7, islZ - islL * 0.46);
    addMesh(hullGroup, getBeveledGeo(1.5, 3.8, 2.0, 0.40, 0.18), MAT_STEEL_DARK, islX, H + 7.5, islZ + 0.6);
    addMesh(hullGroup, getBeveledGeo(3.2, 0.62, 0.52, 0.18, 0.08), MAT_RADOME_WHITE, islX, H + 9.6, islZ + 0.6);
    addMesh(hullGroup, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, islX, H + 6.4, islZ - 2.6, 0.82, 0.82, 0.82);
  } else {
    addMesh(hullGroup, geos.hullGeo, hullMat, 0, 0, 0);
    addMesh(hullGroup, geos.deckGeo, MAT_DECK_DARK, 0, 0, 0);

    addMesh(hullGroup, getBeveledGeo(B * 0.86, 0.26, L * 0.22, 0.25, 0.06), teamGlow, 0, H * 0.78, -L * 0.12);

    const supW = B * 0.64;
    const supH = style === "pt" ? 1.95 : style === "corvette" ? 3.1 : style === "cruiser" ? 4.9 : 4.0;
    const supL = L * (style === "pt" ? 0.30 : 0.35);
    const supZ = style === "pt" ? 0.5 : -L * 0.05;

    addMesh(hullGroup, getBeveledGeo(supW, supH, supL, 0.95, 0.34), hullMat, 0, H + supH * 0.46, supZ);
    addMesh(hullGroup, getBeveledGeo(supW * 0.78, supH * 0.45, supL * 0.56, 0.72, 0.22), hullMat, 0, H + supH * 0.98, supZ - supL * 0.10);
    addMesh(hullGroup, getBeveledGeo(supW * 0.76, supH * 0.24, supL * 0.24, 0.42, 0.08), MAT_BRIDGE_GLASS, 0, H + supH * 1.02, supZ - supL * 0.34);

    const mastH = style === "pt" ? 2.4 : style === "cruiser" ? 7.0 : 5.2;
    addMesh(hullGroup, GEO_PLUME_SMOOTH, hullMat, 0, H + supH * 1.15 + mastH * 0.45, supZ - 0.6, supW * 0.24, mastH, supW * 0.28);
    addMesh(hullGroup, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, 0, H + supH * 1.15 + mastH * 0.88, supZ - 0.6, 0.62, 0.62, 0.62);
    addMesh(hullGroup, getBeveledGeo(supW * 0.56, 0.34, 0.34, 0.10, 0.05), MAT_RADOME_WHITE, 0, H + supH * 1.15 + mastH * 0.62, supZ - 0.6);

    if (style !== "pt") {
      addMesh(hullGroup, getBeveledGeo(supW * 0.48, supH * 0.78, L * 0.09, 0.55, 0.20), MAT_STEEL_DARK, 0, H + supH * 0.88, supZ + supL * 0.42);
      addMesh(hullGroup, getBeveledGeo(supW * 0.84, 2.65, L * 0.16, 0.75, 0.26), hullMat, 0, H + 1.32, L * 0.23);
      addMesh(hullGroup, GEO_HELI_FUSELAGE, MAT_RHIB_ORANGE, -supW * 0.55, H + 0.65, supZ + 1.2, 0.55, 0.55, 0.65);
      addMesh(hullGroup, GEO_HELI_FUSELAGE, MAT_RHIB_ORANGE,  supW * 0.55, H + 0.65, supZ + 1.2, 0.55, 0.55, 0.65);
    }
  }

  // MOUNT ALL MODULAR WEAPONS, AA, SINGLE-H HELIPADS & PARKED AIRCRAFT
  const turretPivots = [];
  const deckRotors = [];
  const sMap = build?.slots || {};

  for (const sl of (hullDef.slots || [])) {
    if (sl.type === "heli") {
      // Raised beveled pad rim + single crisp 1:1 UV PlaneGeometry with ONE 'H'
      const padW = Math.min(B * 0.74, 7.0);
      const padL = Math.min(L * 0.24, 7.0);
      addMesh(hullGroup, getBeveledGeo(padW + 0.4, 0.16, padL + 0.4, 0.45, 0.05), MAT_STEEL_DARK, sl.lx, sl.ly + 0.05, sl.lz);
      addMesh(hullGroup, GEO_HELIPAD_PLANE, MAT_HELIPAD, sl.lx, sl.ly + 0.15, sl.lz, padW, 1, padL);
    }

    const itemId = sMap[sl.key];
    if (!itemId) continue;

    if (sl.type === "heli" || sl.type === "air") {
      const airMesh = buildAircraftModel(itemId, sl.type === "heli" ? 1.05 : 1.15);
      airMesh.position.set(sl.lx, sl.ly + 0.18, sl.lz);
      hullGroup.add(airMesh);
      if (airMesh.userData.rotor) deckRotors.push(airMesh.userData.rotor);
    } else {
      const wMesh = buildNavalWeaponMesh(itemId, hullMat);
      wMesh.position.set(sl.lx, sl.ly, sl.lz);
      hullGroup.add(wMesh);
      if (sl.type === "gun") turretPivots.push(wMesh);
    }
  }

  let overheadPlate = null;
  if (captainName && teamTag) {
    overheadPlate = createShipOverheadPlate(captainName, hullDef.shipClass, tier, teamTag);
    overheadPlate.sprite.position.set(0, H + 14.5, 0);
    root.add(overheadPlate.sprite);
  }

  return {
    root,
    hullGroup,
    hullDef,
    turretPivots,
    deckRotors,
    overheadPlate,
    dispose() { if (overheadPlate) overheadPlate.dispose(); }
  };
}

// ==================== SCULPTED 3D NAVAL DRYDOCK BAY ====================
function buildNavalDrydockBay() {
  const dock = new THREE.Group();

  const waterGeo = new THREE.PlaneGeometry(240, 240);
  waterGeo.rotateX(-Math.PI * 0.5);
  const waterMat = new THREE.MeshPhongMaterial({ map: TEX_OCEAN, color: "#0b4a6f", specular: 0x7dd3fc, shininess: 62 });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = -0.15;
  dock.add(water);

  addMesh(dock, getBeveledGeo(12, 8.5, 94, 1.4, 0.45), MAT_DRYDOCK, -24, 3.2, 0);
  addMesh(dock, getBeveledGeo(12, 8.5, 94, 1.4, 0.45), MAT_DRYDOCK,  24, 3.2, 0);
  addMesh(dock, getBeveledGeo(60, 8.5, 14, 1.6, 0.45), MAT_DRYDOCK,   0, 3.2, -52);

  const cyanGlow = getGlowMat("#38bdf8");
  for (let z = -36; z <= 36; z += 18) {
    addMesh(dock, getBeveledGeo(0.35, 0.40, 5.2, 0.12, 0.05), cyanGlow, -17.9, 7.1, z);
    addMesh(dock, getBeveledGeo(0.35, 0.40, 5.2, 0.12, 0.05), cyanGlow,  17.9, 7.1, z);
    addMesh(dock, GEO_CYL_SMOOTH, MAT_STEEL_DARK, -19.2, 7.8, z + 6, 0.45, 0.9, 0.45);
    addMesh(dock, GEO_CYL_SMOOTH, MAT_STEEL_DARK,  19.2, 7.8, z + 6, 0.45, 0.9, 0.45);
  }

  for (const sx of [-24, 24]) {
    for (const sz of [-22, 22]) {
      addMesh(dock, getBeveledGeo(2.6, 18.0, 2.6, 0.4, 0.16), MAT_CRANE_AMBER, sx, 16.0, sz);
      addMesh(dock, getBeveledGeo(18.5, 1.8, 2.0, 0.35, 0.14), MAT_CRANE_AMBER, sx * 0.65, 24.5, sz);
      addMesh(dock, GEO_CYL_SMOOTH, MAT_STEEL_DARK, sx * 0.35, 20.0, sz, 0.24, 7.5, 0.24);
    }
  }

  for (const sx of [-48, 0, 48]) {
    addMesh(dock, getBeveledGeo(3.0, 30.0, 3.0, 0.5, 0.18), MAT_STEEL_DARK, sx, 15, -56);
    addMesh(dock, getBeveledGeo(4.4, 1.4, 0.7, 0.25, 0.08), getGlowMat("#e0f2fe"), sx, 30.5, -54.5);
  }

  return { dock, water };
}
// ==================== ORGANIC ROUNDED MESH ISLAND GENERATOR ====================
function buildOrganicIslandGeo(isl, mapDef) {
  const rings = 14;
  const segs = 28;
  const seed = Math.abs(isl.x * 0.031 + isl.z * 0.047) + 1.37;
  const isHarbor = isl.style === "harbor";
  const isFlatTop = isl.style === "radar_base" || isl.style === "lighthouse";

  function sampleIslandPoint(t, angle) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const coastVar = 0.90 + 0.14 * fbm2D(ca * 1.45 + seed, sa * 1.45 - seed, seed);
    const rEdge = isl.r * Math.min(1.03, coastVar);
    const rad = rEdge * (t * 1.14);
    const lx = ca * rad;
    const lz = sa * rad;

    const dome = Math.pow(Math.max(0, Math.cos(Math.min(1, t) * Math.PI * 0.5)), 1.25);
    const hillNoise = fbm2D(lx * 0.032 + seed * 2.1, lz * 0.032 - seed * 1.7, seed + 9);
    const detailNoise = fbm2D(lx * 0.085 - seed, lz * 0.085 + seed, seed + 33);

    let y = dome * isl.h * (0.68 + hillNoise * 0.58) + (detailNoise - 0.5) * (dome * 4.5);

    if (isFlatTop && t < 0.24) {
      const flatBlend = 1 - (t / 0.24);
      const targetPeak = isl.h * 0.78;
      y = y * (1 - flatBlend * 0.65) + targetPeak * (flatBlend * 0.65);
    }

    if (isHarbor && ca > 0.35 && t > 0.45) {
      const cove = Math.min(1, (ca - 0.35) / 0.55) * Math.min(1, (t - 0.45) / 0.35);
      y *= (1 - cove * 0.78);
    }

    if (t > 0.86) {
      const u = (t - 0.86) / 0.14;
      y = y * (1 - u) - 4.8 * u;
    } else if (t > 0.74) {
      const u = (t - 0.74) / 0.12;
      y = Math.max(0.3, y * (1 - u * 0.55));
    }

    return { x: lx, y, z: lz };
  }

  const positions = [];
  const indices = [];

  const centerPt = sampleIslandPoint(0, 0);
  positions.push(centerPt.x, centerPt.y, centerPt.z);

  for (let ri = 1; ri <= rings; ri++) {
    const t = ri / rings;
    for (let si = 0; si < segs; si++) {
      const ang = (si / segs) * Math.PI * 2;
      const pt = sampleIslandPoint(t, ang);
      positions.push(pt.x, pt.y, pt.z);
    }
  }

  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    indices.push(0, 1 + next, 1 + si);
  }

  for (let ri = 1; ri < rings; ri++) {
    const rowA = 1 + (ri - 1) * segs;
    const rowB = 1 + ri * segs;
    for (let si = 0; si < segs; si++) {
      const next = (si + 1) % segs;
      const a = rowA + si;
      const b = rowA + next;
      const c = rowB + si;
      const d = rowB + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);

  const cSand = new THREE.Color(mapDef.sandCol || "#d6b98c");
  const cRock = new THREE.Color(mapDef.islandRockCol || "#475569");
  const cTop  = new THREE.Color(mapDef.islandTopCol || "#3f7a4c");
  const cDeep = new THREE.Color("#1e3a4c");
  const tmpC  = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const ny = Math.max(0, Math.min(1, normAttr.getY(i)));
    const shade = 0.90 + 0.18 * fbm2D(vx * 0.07 + seed, vz * 0.07 - seed, seed + 55);

    if (vy < -0.4) {
      const u = Math.min(1, (-0.4 - vy) / 3.8);
      tmpC.copy(cSand).lerp(cDeep, u);
    } else if (vy < 2.6) {
      const u = Math.max(0, Math.min(1, (vy + 0.4) / 3.0));
      tmpC.copy(cSand).lerp(cRock, Math.max(0, (1 - ny) * 1.4) * u);
    } else {
      const altFactor = Math.min(1, (vy - 2.6) / Math.max(6, isl.h * 0.35));
      const slopeGrass = Math.max(0, Math.min(1, (ny - 0.56) / 0.28));
      tmpC.copy(cRock).lerp(cTop, altFactor * slopeGrass);
    }

    tmpC.multiplyScalar(shade);
    colors[i * 3]     = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const foamPos = [];
  const foamIdx = [];
  for (let si = 0; si < segs; si++) {
    const ang = (si / segs) * Math.PI * 2;
    const inner = sampleIslandPoint(0.84, ang);
    const outer = sampleIslandPoint(0.95, ang);
    foamPos.push(inner.x, 0.16, inner.z);
    foamPos.push(outer.x, 0.14, outer.z);
  }
  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    const a = si * 2, b = a + 1;
    const c = next * 2, d = c + 1;
    foamIdx.push(a, c, d);
    foamIdx.push(a, d, b);
  }
  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute("position", new THREE.Float32BufferAttribute(foamPos, 3));
  foamGeo.setIndex(foamIdx);
  foamGeo.computeVertexNormals();

  return { geo, foamGeo, peakY: centerPt.y, sampleIslandPoint, seed };
}

// ==================== SECTOR & MAIN BASE BEACON SPRITE ====================
function createSectorBadgeSprite(label, isBase = false) {
  const c = document.createElement("canvas");
  c.width = isBase ? 220 : 128;
  c.height = 128;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(isBase ? 28 : 16, 16, 1);

  let lastKey = "";
  function update(owner, progress, contested) {
    const col = contested ? "#facc15" : owner === "blue" ? "#38bdf8" : owner === "red" ? "#fb7185" : "#cbd5e1";
    const key = `${col}_${Math.round((progress || 0) / 5)}`;
    if (key === lastKey) return;
    lastKey = key;

    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);

    if (isBase) {
      g.fillStyle = "rgba(5, 13, 24, 0.86)";
      g.fillRect(8, 22, w - 16, 84);
      g.lineWidth = 5;
      g.strokeStyle = col;
      g.strokeRect(8, 22, w - 16, 84);

      g.fillStyle = "#f8fafc";
      g.font = "900 24px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(label, w * 0.5, 52);

      const pct = Math.min(1, Math.abs(progress || 0) / 100);
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.fillRect(22, 76, w - 44, 14);
      g.fillStyle = (progress || 0) >= 0 ? "#38bdf8" : "#f43f5e";
      g.fillRect(22, 76, Math.round((w - 44) * pct), 14);
    } else {
      g.beginPath();
      g.arc(64, 64, 52, 0, Math.PI * 2);
      g.fillStyle = "rgba(5, 13, 24, 0.84)";
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = col;
      g.stroke();

      const pct = Math.min(1, Math.abs(progress || 0) / 100);
      if (pct > 0.02) {
        g.beginPath();
        g.arc(64, 64, 42, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * pct);
        g.lineWidth = 7;
        g.strokeStyle = progress >= 0 ? "#38bdf8" : "#f43f5e";
        g.stroke();
      }

      g.fillStyle = "#f8fafc";
      g.font = "900 46px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(label, 64, 66);
    }
    tex.needsUpdate = true;
  }

  update("neutral", 0, false);
  return { sprite: sp, update, dispose() { tex.dispose(); mat.dispose(); } };
}

// ==================== DETAILED ZERO-LAG ORGANIC NAVAL THEATER BUILDER ====================
function buildNavalTheater(scene, mapDef) {
  const group = new THREE.Group();
  scene.add(group);
  const ownedGeos = [];
  const ownedMats = [];
  const sectorVisuals = new Map();
  const radarSpinners = [];

  const half = IT_CONFIG.arenaHalfSize;
  const full = half * 2;
  const isTropical = mapDef.id === "pacific_atoll";

  const oceanGeo = new THREE.PlaneGeometry(full + 700, full + 700);
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMat = new THREE.MeshPhongMaterial({
    map: TEX_OCEAN,
    color: mapDef.waterHex || "#0b4a6f",
    specular: 0xbae6fd,
    shininess: 68,
    transparent: true,
    opacity: 0.90
  });
  ownedGeos.push(oceanGeo);
  ownedMats.push(oceanMat);
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0;
  group.add(oceanMesh);

  const seabedGeo = new THREE.PlaneGeometry(full + 700, full + 700);
  seabedGeo.rotateX(-Math.PI * 0.5);
  const seabedMat = new THREE.MeshBasicMaterial({ color: 0x041524 });
  ownedGeos.push(seabedGeo);
  ownedMats.push(seabedMat);
  const seabed = new THREE.Mesh(seabedGeo, seabedMat);
  seabed.position.y = -24;
  group.add(seabed);

  const borderMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.30 });
  ownedMats.push(borderMat);
  addMesh(group, GEO_CYL_SMOOTH, borderMat,  0, 0.4, -half, 0.7, full, 0.7, 0, 0, Math.PI * 0.5);
  addMesh(group, GEO_CYL_SMOOTH, borderMat,  0, 0.4,  half, 0.7, full, 0.7, 0, 0, Math.PI * 0.5);
  addMesh(group, GEO_CYL_SMOOTH, borderMat, -half, 0.4,  0, 0.7, full, 0.7, Math.PI * 0.5, 0, 0);
  addMesh(group, GEO_CYL_SMOOTH, borderMat,  half, 0.4,  0, 0.7, full, 0.7, Math.PI * 0.5, 0, 0);

  const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.34, side: THREE.DoubleSide });
  const canopyMat = getSolidMat(isTropical ? "#2d6a3e" : "#475569", 6);
  const trunkMat  = getSolidMat("#5c4033", 4);
  ownedMats.push(foamMat);

  for (const isl of (mapDef.islands || [])) {
    const ig = new THREE.Group();
    ig.position.set(isl.x, 0, isl.z);
    group.add(ig);

    const built = buildOrganicIslandGeo(isl, mapDef);
    ownedGeos.push(built.geo, built.foamGeo);

    ig.add(new THREE.Mesh(built.geo, MAT_TERRAIN_VC));
    ig.add(new THREE.Mesh(built.foamGeo, foamMat));

    const groveCount = isl.r > 52 ? 12 : 7;
    for (let k = 0; k < groveCount; k++) {
      const ang = (k / groveCount) * Math.PI * 2 + (built.seed * 0.7);
      const t = 0.28 + ((k * 37) % 10) * 0.036;
      const pt = built.sampleIslandPoint(t, ang);
      if (pt.y < 3.2) continue;
      if (isl.style === "harbor" && Math.cos(ang) > 0.35) continue;

      if (isTropical) {
        const sc = 2.6 + (k % 3) * 1.1;
        addMesh(ig, GEO_CYL_SMOOTH, trunkMat, pt.x, pt.y + sc * 0.35, pt.z, 0.42, sc * 0.9, 0.42);
        addMesh(ig, GEO_TREE_CANOPY, canopyMat, pt.x, pt.y + sc * 0.95, pt.z, sc, sc * 0.85, sc, 0, k * 1.1, 0);
      } else {
        const sc = 2.4 + (k % 3) * 1.0;
        addMesh(ig, GEO_TREE_CANOPY, canopyMat, pt.x, pt.y + sc * 0.25, pt.z, sc * 1.2, sc * 0.72, sc, k, k * 0.7, 0);
      }
    }

    const topY = Math.max(4, built.peakY - 1.2);
    if (isl.style === "radar_base") {
      addMesh(ig, getBeveledGeo(12.5, 4.4, 12.5, 1.4, 0.36), MAT_STEEL_DARK, 0, topY + 1.6, 0);
      addMesh(ig, GEO_CYL_SMOOTH, MAT_STEEL_LIGHT, 0, topY + 7.2, 0, 1.35, 8.2, 1.35);
      addMesh(ig, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, -4.6, topY + 4.8, 4.2, 2.9, 2.9, 2.9);
      const dish = new THREE.Group();
      dish.position.set(0, topY + 11.8, 0);
      addMesh(dish, getBeveledGeo(8.8, 1.45, 0.95, 0.35, 0.14), MAT_RADOME_WHITE, 0, 0, 0);
      addMesh(dish, GEO_SPHERE_SMOOTH, getGlowMat("#f43f5e"), 0, 1.45, 0, 0.65, 0.65, 0.65);
      ig.add(dish);
      radarSpinners.push(dish);
    } else if (isl.style === "lighthouse") {
      addMesh(ig, getBeveledGeo(8.2, 3.0, 8.2, 1.2, 0.30), MAT_STEEL_DARK, 0, topY + 0.8, 0);
      addMesh(ig, GEO_CYL_SMOOTH, MAT_LIGHTHOUSE_W, 0, topY + 4.2, 0, 2.5, 6.2, 2.5);
      addMesh(ig, GEO_CYL_SMOOTH, MAT_LIGHTHOUSE_R, 0, topY + 9.2, 0, 2.1, 4.4, 2.1);
      addMesh(ig, GEO_CYL_SMOOTH, MAT_LIGHTHOUSE_W, 0, topY + 13.0, 0, 1.8, 3.6, 1.8);
      addMesh(ig, GEO_SPHERE_SMOOTH, getGlowMat("#fef08a"), 0, topY + 15.8, 0, 1.75, 1.75, 1.75);
      addMesh(ig, GEO_PLUME_SMOOTH, MAT_LIGHTHOUSE_R, 0, topY + 18.2, 0, 2.1, 2.4, 2.1);
    } else if (isl.style === "harbor") {
      addMesh(ig, getBeveledGeo(18, 3.4, 26, 1.2, 0.35), MAT_STEEL_DARK, isl.r * 0.78, 1.5, 0);
      addMesh(ig, getBeveledGeo(9.2, 4.6, 10.4, 0.9, 0.25), MAT_STEEL_LIGHT, isl.r * 0.72, 5.1, -5.5);
      addMesh(ig, GEO_CYL_SMOOTH, MAT_RADOME_WHITE, isl.r * 0.68, 4.6, 6.5, 3.8, 4.4, 3.8);
      addMesh(ig, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, isl.r * 0.68, 6.8, 6.5, 3.8, 1.2, 3.8);
      addMesh(ig, getBeveledGeo(1.9, 13.0, 1.9, 0.3, 0.12), MAT_CRANE_AMBER, isl.r * 0.92, 9.4, 0);
      addMesh(ig, getBeveledGeo(11.5, 1.4, 1.5, 0.28, 0.10), MAT_CRANE_AMBER, isl.r * 0.98, 15.2, 0);
    }
  }

  const allZones = [
    ...(mapDef.sectors || []).map((s) => ({ ...s, isBase: false })),
    ...(mapDef.bases ? [
      { ...mapDef.bases.blue, isBase: true },
      { ...mapDef.bases.red,  isBase: true }
    ] : [])
  ];

  for (const z of allZones) {
    const sg = new THREE.Group();
    sg.position.set(z.x, 0, z.z);
    group.add(sg);

    const rad = z.isBase ? IT_CONFIG.baseRadius : IT_CONFIG.sectorRadius;
    const initCol = z.owner === "blue" ? 0x38bdf8 : z.owner === "red" ? 0xf43f5e : 0x94a3b8;
    const ringMat = new THREE.MeshBasicMaterial({ color: initCol, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    const beamMat = new THREE.MeshBasicMaterial({ color: initCol, transparent: true, opacity: 0.14, depthWrite: false });
    ownedMats.push(ringMat, beamMat);

    addMesh(sg, GEO_RING_FLAT, ringMat, 0, 0.28, 0, rad, 1, rad);
    if (z.isBase) {
      addMesh(sg, GEO_CYL_SMOOTH, MAT_STEEL_DARK, 0, 2.0, 0, 4.4, 4.2, 4.4);
      addMesh(sg, GEO_SPHERE_SMOOTH, MAT_RADOME_WHITE, 0, 4.3, 0, 2.4, 1.4, 2.4);
      addMesh(sg, GEO_CYL_SMOOTH, beamMat, 0, 38, 0, 2.4, 76, 2.4);
    } else {
      addMesh(sg, GEO_CYL_SMOOTH, beamMat, 0, 28, 0, 1.6, 56, 1.6);
    }

    const badge = createSectorBadgeSprite(z.label, z.isBase);
    badge.sprite.position.set(0, z.isBase ? 32 : 24, 0);
    sg.add(badge.sprite);

    sectorVisuals.set(z.id, { group: sg, ringMat, beamMat, badge });
  }

  return {
    group,
    oceanMat,
    sectorVisuals,
    radarSpinners,
    dispose() {
      scene.remove(group);
      for (const sv of sectorVisuals.values()) sv.badge.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    }
  };
}

// ==================== MAIN EXPORTED 3D NAVAL WORLD CONTROLLER ====================
export function createNavalWorld3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.5, 2400);
  camera.position.set(28, 18, 38);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 16;
  controls.maxDistance = 85;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0, 3.5, 0);

  // Offscreen mini-renderer for real 3D part thumbnails (Inventory & Shop)
  let thumbRenderer = null;
  let thumbScene = null;
  let thumbCamera = null;
  const thumbCache = new Map();

  function renderPartThumbnail(cat, partId) {
    const key = `${cat}:${partId}`;
    if (thumbCache.has(key)) return thumbCache.get(key);

    if (!thumbRenderer) {
      thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      thumbRenderer.setPixelRatio(1);
      thumbRenderer.setSize(128, 84);
      thumbScene = new THREE.Scene();
      thumbScene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.4));
      const dl = new THREE.DirectionalLight(0xffffff, 1.5);
      dl.position.set(8, 12, 10);
      thumbScene.add(dl);
      thumbCamera = new THREE.PerspectiveCamera(44, 128 / 84, 0.1, 220);
    }

    const holder = new THREE.Group();
    thumbScene.add(holder);

    let dist = 8.5;
    let lookY = 0.4;

    if (cat === "hulls") {
      const hDef = HULLS[partId] || HULLS.hull_frigate;
      const mini = buildModularShipVisual({
        hullId: hDef.id,
        paint: "#52657a",
        accent: "#38bdf8",
        slots: {}
      }, null, null, 1);
      mini.root.rotation.y = Math.PI * 0.28;
      holder.add(mini.root);
      dist = Math.max(22, hDef.length * 1.32);
      lookY = hDef.freeboard * 0.55;
    } else if (cat === "engines") {
      const m = buildEnginePreviewMesh(partId);
      m.rotation.y = Math.PI * 0.25;
      holder.add(m);
      dist = 6.2;
      lookY = 0.45;
    } else if (cat === "armors") {
      const m = buildArmorPreviewMesh(partId);
      m.rotation.y = Math.PI * 0.22;
      holder.add(m);
      dist = 5.4;
      lookY = 0.35;
    } else if (cat === "air") {
      const aDef = AIRCRAFT[partId] || AIRCRAFT.heli_asw;
      const m = buildAircraftModel(partId, 1.15);
      m.rotation.y = -Math.PI * 0.32;
      holder.add(m);
      dist = aDef.isHeli ? 8.2 : 9.2;
      lookY = 0.85;
    } else {
      const wDef = WEAPONS[partId] || WEAPONS.gun_127_naval;
      const m = buildNavalWeaponMesh(partId, getHullMat("#52657a"));
      m.rotation.y = -Math.PI * 0.28;
      holder.add(m);
      dist = wDef.slotType === "gun" ? 7.8 : 6.4;
      lookY = 0.75;
    }

    thumbCamera.position.set(dist * 0.65, lookY + dist * 0.42, dist * 0.78);
    thumbCamera.lookAt(0, lookY, 0);
    thumbRenderer.render(thumbScene, thumbCamera);

    const url = thumbRenderer.domElement.toDataURL("image/png");
    thumbScene.remove(holder);
    thumbCache.set(key, url);
    return url;
  }

  // SCENE 1: 3D NAVAL DRYDOCK
  const dockScene = new THREE.Scene();
  dockScene.background = new THREE.Color(0x0b1c2e);
  dockScene.fog = new THREE.FogExp2(0x0b1c2e, 0.0045);

  dockScene.add(new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.28));
  const dSun = new THREE.DirectionalLight(0xfef3c7, 1.50);
  dSun.position.set(35, 55, 40);
  dockScene.add(dSun);
  const dRim = new THREE.DirectionalLight(0x38bdf8, 0.80);
  dRim.position.set(-40, 26, -30);
  dockScene.add(dRim);

  const drydockBay = buildNavalDrydockBay();
  dockScene.add(drydockBay.dock);
  let drydockShipVis = null;
  let lastDrydockSig = "";

  // SCENE 2: 5v5 NAVAL THEATER BATTLE
  const battleScene = new THREE.Scene();
  battleScene.background = new THREE.Color(0x3878a8);
  battleScene.fog = new THREE.FogExp2(0x6ba2c8, 0.00055);

  const battleHemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f2b3f, 1.32);
  const battleSun  = new THREE.DirectionalLight(0xfffbeb, 1.50);
  battleSun.position.set(260, 380, 180);
  battleScene.add(battleHemi, battleSun);

  const aimRingMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
  const aimInnerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.60, side: THREE.DoubleSide });
  const aimMarker = new THREE.Group();
  addMesh(aimMarker, GEO_RING_FLAT, aimRingMat,  0, 0.35, 0, 12.5, 1, 12.5);
  addMesh(aimMarker, GEO_RING_FLAT, aimInnerMat, 0, 0.36, 0, 4.2,  1, 4.2);
  aimMarker.visible = false;
  battleScene.add(aimMarker);

  const battleCam = {
    yaw: 0,
    pitch: 0.36,
    dist: 95,
    focusX: 0,
    focusZ: 0
  };

  let mode = "drydock";
  let theaterEnv = null;

  const battleShips = new Map();
  const projMeshes = new Map();
  const squadMeshes = new Map();
  const fxBursts = [];
  const aaBeams = [];

  const raycaster = new THREE.Raycaster();
  const mouseNdc = new THREE.Vector2();
  const oceanPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const rayHit = new THREE.Vector3();
  const camPosOut = new THREE.Vector3();
  const camFwdOut = new THREE.Vector3();
  const camLookAt = new THREE.Vector3();

  function shipSignature(b) {
    if (!b) return "";
    return `${b.hullId}|${b.paint}|${b.accent}|${JSON.stringify(b.slots || {})}`;
  }

  function clearBattleEntities() {
    for (const ent of battleShips.values()) {
      battleScene.remove(ent.vis.root);
      ent.vis.dispose();
    }
    battleShips.clear();

    for (const pm of projMeshes.values()) battleScene.remove(pm.group);
    projMeshes.clear();

    for (const sq of squadMeshes.values()) battleScene.remove(sq.group);
    squadMeshes.clear();

    for (const fx of fxBursts) {
      battleScene.remove(fx.mesh);
      fx.mat.dispose();
    }
    fxBursts.length = 0;

    for (const bm of aaBeams) {
      battleScene.remove(bm.mesh);
      bm.mat.dispose();
    }
    aaBeams.length = 0;
  }

  function setMode(nextMode) {
    mode = nextMode === "battle" ? "battle" : "drydock";
    controls.enabled = mode === "drydock";
    aimMarker.visible = mode === "battle";
    if (mode === "drydock") {
      camera.fov = 50;
      camera.updateProjectionMatrix();
      camera.position.set(26, 16, 36);
      controls.target.set(0, 3.5, 0);
      controls.update();
    } else {
      camera.fov = 58;
      camera.updateProjectionMatrix();
    }
  }

  function setDrydockShip(build) {
    const sig = shipSignature(build);
    if (sig === lastDrydockSig && drydockShipVis) return;
    lastDrydockSig = sig;
    if (drydockShipVis) {
      dockScene.remove(drydockShipVis.root);
      drydockShipVis.dispose();
      drydockShipVis = null;
    }
    if (!build) return;
    drydockShipVis = buildModularShipVisual(build, null, null, 1);
    drydockShipVis.root.position.set(0, 0, 0);
    drydockShipVis.root.rotation.y = Math.PI * 0.25;
    dockScene.add(drydockShipVis.root);

    const hullLen = (HULLS[build.hullId] || HULLS.hull_frigate).length || 32;
    const idealDist = Math.max(24, Math.min(68, hullLen * 1.35));
    controls.target.set(0, 3.5, 0);
    camera.position.set(idealDist * 0.72, idealDist * 0.42, idealDist * 0.82);
    controls.update();
  }

  function loadTheater(mapId, initialYaw = 0) {
    clearBattleEntities();
    if (theaterEnv) { theaterEnv.dispose(); theaterEnv = null; }
    const mapDef = NAVAL_MAPS[mapId] || NAVAL_MAPS.pacific_atoll;
    battleScene.background = new THREE.Color(mapDef.skyHex);
    battleScene.fog = new THREE.FogExp2(mapDef.fogHex, mapDef.fogDensity);
    theaterEnv = buildNavalTheater(battleScene, mapDef);

    battleCam.yaw = initialYaw;
    battleCam.pitch = 0.38;
    battleCam.dist = 92;
  }

  function buildProjectileMesh(kind, colorHex) {
    const g = new THREE.Group();
    const glow = getGlowMat(colorHex || "#38bdf8");

    if (kind === "ballistic" || kind === "cruise" || kind === "asm") {
      const sc = kind === "ballistic" ? 2.1 : kind === "cruise" ? 1.45 : 1.15;
      addMesh(g, GEO_MISSILE_BODY, MAT_RADOME_WHITE, 0, 0, 0, sc, sc, sc);
      addMesh(g, GEO_SPHERE_SMOOTH, glow, 0, 1.35 * sc, 0, 0.26 * sc, 0.42 * sc, 0.26 * sc);
      addMesh(g, GEO_PLUME_SMOOTH, getGlowMat("#facc15"), 0, -1.85 * sc, 0, 0.36 * sc, 1.35 * sc, 0.36 * sc, Math.PI, 0, 0);
    } else if (kind === "torpedo" || kind === "asw_torp") {
      addMesh(g, GEO_TORPEDO_BODY, glow, 0, 0, 0, 1.15, 1.15, 1.15);
      addMesh(g, GEO_SPHERE_SMOOTH, getGlowMat("#e0f2fe"), 0, -1.9, 0, 0.52, 0.52, 0.52);
    } else if (kind === "railgun") {
      addMesh(g, GEO_CYL_SMOOTH, glow, 0, 0, 0, 0.24, 9.5, 0.24);
    } else if (kind === "depth_charge") {
      addMesh(g, GEO_CYL_SMOOTH, glow, 0, 0, 0, 0.55, 1.4, 0.55);
    } else {
      addMesh(g, GEO_MISSILE_BODY, glow, 0, 0, 0, 0.85, 1.25, 0.85);
    }
    return g;
  }

  function buildSquadronGroup(airId, planesCount, team) {
    const g = new THREE.Group();
    const rotors = [];
    const offsets = planesCount <= 1
      ? [[0, 0]]
      : planesCount === 2
        ? [[-5.2, 2.5], [5.2, 2.5]]
        : [[0, -3.5], [-6.8, 3.8], [6.8, 3.8]];

    for (const [ox, oz] of offsets) {
      const m = buildAircraftModel(airId, 1.35);
      m.position.set(ox, 0, oz);
      g.add(m);
      if (m.userData.rotor) rotors.push(m.userData.rotor);
    }

    const ringMat = getGlowMat(team === "blue" ? "#38bdf8" : "#f43f5e");
    addMesh(g, GEO_RING_FLAT, ringMat, 0, -2.5, 0, 7.5, 1, 7.5);
    return { group: g, rotors };
  }

  function syncBattleFrame(frame, myId) {
    if (!frame) return;

    if (theaterEnv && Array.isArray(frame.sectors)) {
      const showZones = frame.mode === "domination";
      for (const [sid, sv] of theaterEnv.sectorVisuals.entries()) {
        sv.group.visible = showZones;
        if (!showZones) continue;
        const data = frame.sectors.find((s) => s.id === sid);
        if (!data) continue;
        const colHex = data.contested ? 0xfacc15 : data.owner === "blue" ? 0x38bdf8 : data.owner === "red" ? 0xf43f5e : 0x94a3b8;
        sv.ringMat.color.setHex(colHex);
        sv.beamMat.color.setHex(colHex);
        sv.beamMat.opacity = data.owner === "neutral" ? 0.12 : 0.24;
        sv.badge.update(data.owner, data.progress, data.contested);
      }
    }

    const seenShips = new Set();
    for (const sh of (frame.ships || [])) {
      seenShips.add(sh.id);
      const sig = shipSignature(sh.build);
      let ent = battleShips.get(sh.id);

      if (!ent || ent.sig !== sig) {
        if (ent) {
          battleScene.remove(ent.vis.root);
          ent.vis.dispose();
        }
        const vis = buildModularShipVisual(sh.build, sh.team, sh.id === myId ? null : sh.name, sh.tier);
        vis.root.position.set(sh.x, sh.depth || 0, sh.z);
        vis.root.rotation.y = sh.yaw;
        battleScene.add(vis.root);
        ent = {
          id: sh.id,
          team: sh.team,
          isSub: sh.isSub,
          sig,
          vis,
          curX: sh.x, curZ: sh.z, curDepth: sh.depth || 0,
          curYaw: sh.yaw, curTurret: sh.turretYaw ?? sh.yaw,
          tgtX: sh.x, tgtZ: sh.z, tgtDepth: sh.depth || 0,
          tgtYaw: sh.yaw, tgtTurret: sh.turretYaw ?? sh.yaw,
          speed: sh.speed || 0,
          wakeTimer: 0
        };
        battleShips.set(sh.id, ent);
      } else {
        ent.tgtX = sh.x; ent.tgtZ = sh.z;
        ent.tgtDepth = sh.depth || 0;
        ent.tgtYaw = sh.yaw;
        ent.tgtTurret = sh.turretYaw ?? sh.yaw;
        ent.speed = sh.speed || 0;
      }

      if (ent.vis.overheadPlate) {
        ent.vis.overheadPlate.update(sh.hp, sh.maxHp, frame.myLockTargetId === sh.id);
      }
    }

    for (const [id, ent] of Array.from(battleShips.entries())) {
      if (!seenShips.has(id)) {
        battleScene.remove(ent.vis.root);
        ent.vis.dispose();
        battleShips.delete(id);
      }
    }

    const seenP = new Set();
    for (const pr of (frame.projectiles || [])) {
      seenP.add(pr.id);
      let pm = projMeshes.get(pr.id);
      if (!pm) {
        const g = buildProjectileMesh(pr.kind, pr.color);
        g.position.set(pr.x, pr.y, pr.z);
        battleScene.add(g);
        pm = {
          group: g,
          kind: pr.kind,
          color: pr.color,
          curX: pr.x, curY: pr.y, curZ: pr.z,
          tgtX: pr.x, tgtY: pr.y, tgtZ: pr.z,
          vx: pr.vx, vy: pr.vy, vz: pr.vz,
          trailTimer: 0
        };
        projMeshes.set(pr.id, pm);
      } else {
        pm.tgtX = pr.x; pm.tgtY = pr.y; pm.tgtZ = pr.z;
        pm.vx = pr.vx; pm.vy = pr.vy; pm.vz = pr.vz;
      }
    }
    for (const [id, pm] of Array.from(projMeshes.entries())) {
      if (!seenP.has(id)) {
        battleScene.remove(pm.group);
        projMeshes.delete(id);
      }
    }

    const seenSq = new Set();
    for (const sq of (frame.squadrons || [])) {
      seenSq.add(sq.id);
      let ent = squadMeshes.get(sq.id);
      if (!ent || ent.planes !== sq.planes) {
        if (ent) battleScene.remove(ent.group);
        const built = buildSquadronGroup(sq.airId, sq.planes, sq.team);
        built.group.position.set(sq.x, sq.y, sq.z);
        built.group.rotation.y = sq.yaw;
        battleScene.add(built.group);
        ent = {
          group: built.group,
          rotors: built.rotors,
          airId: sq.airId,
          planes: sq.planes,
          curX: sq.x, curY: sq.y, curZ: sq.z, curYaw: sq.yaw,
          tgtX: sq.x, tgtY: sq.y, tgtZ: sq.z, tgtYaw: sq.yaw
        };
        squadMeshes.set(sq.id, ent);
      } else {
        ent.tgtX = sq.x; ent.tgtY = sq.y; ent.tgtZ = sq.z; ent.tgtYaw = sq.yaw;
      }
    }
    for (const [id, ent] of Array.from(squadMeshes.entries())) {
      if (!seenSq.has(id)) {
        battleScene.remove(ent.group);
        squadMeshes.delete(id);
      }
    }
  }

  function pushFx(mesh, mat, life, maxScale, vy = 0, isRing = false) {
    if (fxBursts.length > 90) {
      const old = fxBursts.shift();
      battleScene.remove(old.mesh);
      old.mat.dispose();
    }
    battleScene.add(mesh);
    fxBursts.push({ mesh, mat, age: 0, life, maxScale, vy, isRing });
  }

  function spawnImpact(x, y, z, colorHex = "#38bdf8", scale = 4.0, water = false) {
    if (mode !== "battle") return;
    if (water) {
      const colMat = new THREE.MeshBasicMaterial({ color: colorHex === "#4ade80" ? 0x86efac : 0xe0f2fe, transparent: true, opacity: 0.84 });
      const colMesh = new THREE.Mesh(GEO_PLUME_SMOOTH, colMat);
      colMesh.position.set(x, 0.5, z);
      pushFx(colMesh, colMat, 0.65, scale * 1.6, 5.5, false);

      const rMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
      const rMesh = new THREE.Mesh(GEO_RING_FLAT, rMat);
      rMesh.position.set(x, 0.22, z);
      pushFx(rMesh, rMat, 0.75, scale * 2.2, 0, true);
    } else {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.90 });
      const mesh = new THREE.Mesh(GEO_SPHERE_SMOOTH, mat);
      mesh.position.set(x, Math.max(1.0, y), z);
      pushFx(mesh, mat, 0.45, scale * 1.35, 2.2, false);
    }
  }

  function spawnShipSunk(x, z, team) {
    if (mode !== "battle") return;
    const cols = [0xffffff, 0xfacc15, 0xf97316, team === "blue" ? 0x38bdf8 : 0xf43f5e];
    cols.forEach((c, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92 });
      const mesh = new THREE.Mesh(GEO_SPHERE_SMOOTH, mat);
      mesh.position.set(x + (idx - 1.5) * 3.5, 2.5 + idx * 1.4, z);
      pushFx(mesh, mat, 1.15 + idx * 0.18, 13 + idx * 5.5, 4.5, false);
    });
    const rMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
    const rMesh = new THREE.Mesh(GEO_RING_FLAT, rMat);
    rMesh.position.set(x, 0.25, z);
    pushFx(rMesh, rMat, 1.4, 34, 0, true);
  }

  function spawnAaFx(items) {
    if (!Array.isArray(items) || mode !== "battle") return;
    for (const it of items) {
      if (aaBeams.length > 40) {
        const old = aaBeams.shift();
        battleScene.remove(old.mesh);
        old.mat.dispose();
      }
      const dx = it.tx - it.ox, dy = it.ty - it.oy, dz = it.tz - it.oz;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1) continue;

      const mat = new THREE.MeshBasicMaterial({ color: it.color || "#facc15", transparent: true, opacity: 0.80 });
      const mesh = new THREE.Mesh(GEO_CYL_SMOOTH, mat);
      mesh.position.set((it.ox + it.tx) * 0.5, (it.oy + it.ty) * 0.5, (it.oz + it.tz) * 0.5);
      tmpDir.set(dx / len, dy / len, dz / len);
      tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
      mesh.quaternion.copy(tmpQuat);
      mesh.scale.set(it.kind === "aa_sam" ? 0.24 : 0.12, len, it.kind === "aa_sam" ? 0.24 : 0.12);
      battleScene.add(mesh);
      aaBeams.push({ mesh, mat, age: 0, life: it.kind === "aa_sam" ? 0.28 : 0.14 });

      if (it.flak) {
        const fMat = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.75 });
        const fMesh = new THREE.Mesh(GEO_SPHERE_SMOOTH, fMat);
        fMesh.position.set(it.tx + (Math.random() - 0.5) * 8, it.ty + (Math.random() - 0.5) * 4, it.tz + (Math.random() - 0.5) * 8);
        pushFx(fMesh, fMat, 0.55, 6.2, 0.8, false);
      }
    }
  }

  function spawnSonarPing(x, z, team) {
    if (mode !== "battle") return;
    const mat = new THREE.MeshBasicMaterial({
      color: team === "blue" ? 0x22d3ee : 0xfacc15,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(GEO_RING_FLAT, mat);
    mesh.position.set(x, 0.35, z);
    pushFx(mesh, mat, 1.85, 290, 0, true);
  }

  function adjustBattleCamera(dYaw, dPitch, dDist) {
    battleCam.yaw = wrapAngle(battleCam.yaw + dYaw);
    battleCam.pitch = Math.max(0.14, Math.min(1.18, battleCam.pitch + dPitch));
    battleCam.dist = Math.max(36, Math.min(340, battleCam.dist + dDist));
  }

  function getOceanPointFromScreen(clientX, clientY) {
    if (mode !== "battle") return null;
    const rect = canvas.getBoundingClientRect();
    mouseNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    mouseNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera(mouseNdc, camera);
    if (!raycaster.ray.intersectPlane(oceanPlane, rayHit)) return null;
    const lim = IT_CONFIG.arenaHalfSize;
    return {
      x: Math.max(-lim, Math.min(lim, rayHit.x)),
      z: Math.max(-lim, Math.min(lim, rayHit.z))
    };
  }

  function setAimMarker(x, z, colorHex = "#facc15") {
    aimMarker.visible = mode === "battle";
    aimMarker.position.set(x, 0, z);
    aimRingMat.color.set(colorHex);
  }

  function renderDrydock(nowMs, dt) {
    const nowSec = nowMs * 0.001;
    TEX_OCEAN.offset.x = (nowSec * 0.015) % 1;
    TEX_OCEAN.offset.y = (nowSec * 0.010) % 1;

    if (drydockShipVis) {
      drydockShipVis.hullGroup.position.y = Math.sin(nowSec * 1.4) * 0.16;
      drydockShipVis.hullGroup.rotation.z = Math.sin(nowSec * 1.05) * 0.012;
      for (const r of drydockShipVis.deckRotors) r.rotation.y += dt * 4.5;
    }

    controls.update();
    renderer.render(dockScene, camera);
  }

  function renderBattle(nowMs, dt, frame, myId) {
    const nowSec = nowMs * 0.001;
    const lerpA = 1 - Math.exp(-12 * dt);

    TEX_OCEAN.offset.x = (nowSec * 0.018) % 1;
    TEX_OCEAN.offset.y = (nowSec * 0.012) % 1;
    if (theaterEnv) {
      for (const sp of theaterEnv.radarSpinners) sp.rotation.y += dt * 1.4;
    }

    for (const ent of battleShips.values()) {
      const jump = Math.hypot(ent.tgtX - ent.curX, ent.tgtZ - ent.curZ);
      if (jump > 65) {
        ent.curX = ent.tgtX; ent.curZ = ent.tgtZ; ent.curDepth = ent.tgtDepth;
      } else {
        ent.curX += (ent.tgtX - ent.curX) * lerpA;
        ent.curZ += (ent.tgtZ - ent.curZ) * lerpA;
        ent.curDepth += (ent.tgtDepth - ent.curDepth) * lerpA;
      }
      ent.curYaw = wrapAngle(ent.curYaw + wrapAngle(ent.tgtYaw - ent.curYaw) * lerpA);
      ent.curTurret = wrapAngle(ent.curTurret + wrapAngle(ent.tgtTurret - ent.curTurret) * lerpA);

      ent.vis.root.position.set(ent.curX, ent.curDepth, ent.curZ);
      ent.vis.root.rotation.y = ent.curYaw;

      const waveAmp = ent.curDepth < -3 ? 0.004 : 0.016;
      ent.vis.hullGroup.rotation.z = Math.sin(nowSec * 1.3 + ent.curX * 0.05) * waveAmp;
      ent.vis.hullGroup.rotation.x = Math.cos(nowSec * 1.1 + ent.curZ * 0.05) * (waveAmp * 0.6);

      const relTurret = wrapAngle(ent.curTurret - ent.curYaw);
      for (const tp of ent.vis.turretPivots) tp.rotation.y = relTurret;
      for (const dr of ent.vis.deckRotors) dr.rotation.y += dt * 5.0;

      if (Math.abs(ent.speed) > 2.2 && ent.curDepth > -3.5) {
        ent.wakeTimer += dt;
        if (ent.wakeTimer >= 0.16) {
          ent.wakeTimer = 0;
          const sternDist = (ent.vis.hullDef.length || 28) * 0.45;
          const wx = ent.curX + Math.sin(ent.curYaw) * sternDist;
          const wz = ent.curZ + Math.cos(ent.curYaw) * sternDist;
          const wMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
          const wMesh = new THREE.Mesh(GEO_RING_FLAT, wMat);
          wMesh.position.set(wx, 0.15, wz);
          pushFx(wMesh, wMat, 1.35, Math.max(5.5, (ent.vis.hullDef.beam || 8) * 1.15), 0, true);
        }
      }
    }

    for (const pm of projMeshes.values()) {
      pm.curX += (pm.tgtX - pm.curX) * Math.min(1, dt * 16);
      pm.curY += (pm.tgtY - pm.curY) * Math.min(1, dt * 16);
      pm.curZ += (pm.tgtZ - pm.curZ) * Math.min(1, dt * 16);
      pm.group.position.set(pm.curX, pm.curY, pm.curZ);

      tmpDir.set(pm.vx, pm.vy, pm.vz);
      if (tmpDir.lengthSq() > 0.01) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        pm.group.quaternion.copy(tmpQuat);
      }

      const hasSmoke = pm.kind === "ballistic" || pm.kind === "cruise" || pm.kind === "asm" || pm.kind === "torpedo" || pm.kind === "asw_torp";
      if (hasSmoke) {
        pm.trailTimer += dt;
        if (pm.trailTimer >= 0.08) {
          pm.trailTimer = 0;
          const isTorp = pm.kind === "torpedo" || pm.kind === "asw_torp";
          const tMat = new THREE.MeshBasicMaterial({ color: isTorp ? 0xbae6fd : 0xe2e8f0, transparent: true, opacity: 0.40 });
          const puff = new THREE.Mesh(GEO_SPHERE_SMOOTH, tMat);
          puff.position.set(pm.curX, isTorp ? 0.2 : pm.curY, pm.curZ);
          pushFx(puff, tMat, isTorp ? 0.85 : 0.65, pm.kind === "ballistic" ? 4.2 : 2.0, isTorp ? 0 : 1.0, false);
        }
      }
    }

    for (const sq of squadMeshes.values()) {
      sq.curX += (sq.tgtX - sq.curX) * lerpA;
      sq.curY += (sq.tgtY - sq.curY) * lerpA;
      sq.curZ += (sq.tgtZ - sq.curZ) * lerpA;
      sq.curYaw = wrapAngle(sq.curYaw + wrapAngle(sq.tgtYaw - sq.curYaw) * lerpA);
      sq.group.position.set(sq.curX, sq.curY, sq.curZ);
      sq.group.rotation.y = sq.curYaw;
      for (const r of sq.rotors) r.rotation.y += dt * 18;
    }

    for (let i = fxBursts.length - 1; i >= 0; i--) {
      const fx = fxBursts[i];
      fx.age += dt;
      const u = fx.age / fx.life;
      if (u >= 1) {
        battleScene.remove(fx.mesh);
        fx.mat.dispose();
        fxBursts.splice(i, 1);
      } else if (fx.isRing) {
        const sc = 1.0 + u * fx.maxScale;
        fx.mesh.scale.set(sc, 1, sc);
        fx.mat.opacity = (1 - u) * 0.65;
      } else {
        const sc = 0.4 + u * fx.maxScale;
        fx.mesh.scale.setScalar(sc);
        fx.mesh.position.y += fx.vy * dt;
        fx.mat.opacity = (1 - u) * 0.88;
      }
    }

    for (let i = aaBeams.length - 1; i >= 0; i--) {
      const bm = aaBeams[i];
      bm.age += dt;
      if (bm.age >= bm.life) {
        battleScene.remove(bm.mesh);
        bm.mat.dispose();
        aaBeams.splice(i, 1);
      } else {
        bm.mat.opacity = (1 - bm.age / bm.life) * 0.85;
      }
    }

    const selfEnt = frame?.myAlive ? battleShips.get(myId) : null;
    const specEnt = (!selfEnt && frame?.spectateTargetId) ? battleShips.get(frame.spectateTargetId) : null;
    const focus = selfEnt || specEnt;

    if (focus) {
      battleCam.focusX += (focus.curX - battleCam.focusX) * Math.min(1, dt * 10);
      battleCam.focusZ += (focus.curZ - battleCam.focusZ) * Math.min(1, dt * 10);
    }

    const cp = Math.cos(battleCam.pitch);
    const sp = Math.sin(battleCam.pitch);
    const cx = battleCam.focusX + Math.sin(battleCam.yaw) * cp * battleCam.dist;
    const cy = Math.max(8, 5 + sp * battleCam.dist);
    const cz = battleCam.focusZ + Math.cos(battleCam.yaw) * cp * battleCam.dist;

    camera.position.set(cx, cy, cz);
    camLookAt.set(battleCam.focusX, 3.5, battleCam.focusZ);
    camera.lookAt(camLookAt);

    if (aimMarker.visible) {
      aimMarker.rotation.y = nowSec * 0.85;
    }

    renderer.render(battleScene, camera);

    camPosOut.copy(camera.position);
    camFwdOut.subVectors(camLookAt, camera.position).normalize();
    return { camPos: camPosOut, camFwd: camFwdOut };
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    setMode,
    setDrydockShip,
    loadTheater,
    syncBattleFrame,
    spawnImpact,
    spawnShipSunk,
    spawnAaFx,
    spawnSonarPing,
    adjustBattleCamera,
    getOceanPointFromScreen,
    setAimMarker,
    renderPartThumbnail,
    renderDrydock,
    renderBattle,
    resize
  };
}
