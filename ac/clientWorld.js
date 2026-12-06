// =========================================================================
// ac/clientWorld.js — ACROSS LANDS 3D Engine (Three.js)
// Rounded Organic Terrain, Peaks & Rocks • Zero-Void Lakes, River & Waterfall
// Minecraft-Style Detailed Voxel Houses, Interiors, Furniture, Trees & Animals
// Stone-Block Instanced Roads • 2-Joint Blocky Characters + Custom Pixel Skins
// =========================================================================

import * as THREE from "three";
import {
  AC_CONFIG,
  DEFAULT_APPEARANCE,
  ITEMS,
  WORLD_LOCATIONS,
  ROAD_SEGMENTS,
  WATER_FEATURES,
  sampleWorldTerrain,
  getGroundHeight,
  getInteriorChestPos,
  getRiverCenterX,
  isPointOnRoad,
  fbm2D
} from "./catalog.js";

export { getInteriorChestPos };

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ==================== CRISP PIXEL-ART PROCEDURAL TEXTURES ====================
function makePixelTex(size, drawFn, rx = 1, ry = 1) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  drawFn(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSmoothTex(size, drawFn, rx = 1, ry = 1) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  drawFn(c.getContext("2d"), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function pxRand(x, y, seed = 1) {
  const n = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

// 16x16 Cobblestone Block Texture (for Stone Road Blocks & Foundations)
const TEX_COBBLE = makePixelTex(16, (g, s) => {
  g.fillStyle = "#4b515c";
  g.fillRect(0, 0, s, s);
  const stones = [
    [1, 1, 6, 4], [8, 1, 7, 5],
    [1, 6, 4, 4], [6, 7, 5, 4], [12, 7, 3, 4],
    [1, 11, 7, 4], [9, 12, 6, 3]
  ];
  stones.forEach(([x, y, w, h], i) => {
    const v = 104 + Math.floor(pxRand(x, y, i + 3) * 34);
    g.fillStyle = `rgb(${v}, ${v + 2}, ${v + 5})`;
    g.fillRect(x, y, w, h);
    g.fillStyle = `rgb(${v + 20}, ${v + 22}, ${v + 24})`;
    g.fillRect(x, y, w, 1);
    g.fillStyle = `rgb(${v - 24}, ${v - 22}, ${v - 20})`;
    g.fillRect(x, y + h - 1, w, 1);
  });
}, 1, 1);

const TEX_STONE_WALL = makePixelTex(16, (g, s) => {
  g.fillStyle = "#3f4650";
  g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    const off = (row % 2) * 4;
    for (let col = -1; col < 3; col++) {
      const bx = col * 8 + off;
      const by = row * 4;
      const v = 96 + Math.floor(pxRand(col + 5, row + 2, 9) * 28);
      g.fillStyle = `rgb(${v}, ${v + 3}, ${v + 7})`;
      g.fillRect(bx + 1, by + 1, 7, 3);
      g.fillStyle = `rgb(${v + 16}, ${v + 18}, ${v + 22})`;
      g.fillRect(bx + 1, by + 1, 7, 1);
    }
  }
}, 3, 2);

const TEX_OAK_PLANKS = makePixelTex(16, (g, s) => {
  g.fillStyle = "#8a623c";
  g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    const y = row * 4;
    const base = 122 + (row % 2) * 10;
    g.fillStyle = `rgb(${base + 18}, ${base - 14}, ${base - 52})`;
    g.fillRect(0, y, s, 3);
    g.fillStyle = "#4b3019";
    g.fillRect(0, y + 3, s, 1);
    const seam = ((row * 5 + 3) % 14) + 1;
    g.fillRect(seam, y, 1, 4);
    for (let x = 0; x < s; x++) {
      if (pxRand(x, row, 12) > 0.65) {
        g.fillStyle = "rgba(40, 22, 8, 0.22)";
        g.fillRect(x, y + 1, 1, 1);
      }
    }
  }
}, 3, 2);

const TEX_PLANK_FLOOR = makePixelTex(16, (g, s) => {
  g.fillStyle = "#7a5432";
  g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    const y = row * 4;
    g.fillStyle = row % 2 === 0 ? "#825a36" : "#724e2d";
    g.fillRect(0, y, s, 3);
    g.fillStyle = "#3f2612";
    g.fillRect(0, y + 3, s, 1);
    g.fillRect(((row * 7 + 4) % 14) + 1, y, 1, 4);
  }
}, 5, 5);

const TEX_LOG_BARK = makePixelTex(16, (g, s) => {
  g.fillStyle = "#4f341d";
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x++) {
    for (let y = 0; y < s; y++) {
      const r = pxRand(x, y, 21);
      g.fillStyle = r > 0.66 ? "#664427" : r < 0.30 ? "#382312" : "#4f341d";
      g.fillRect(x, y, 1, 1);
    }
  }
}, 1, 2);

const TEX_ROOF_SHINGLE = makePixelTex(16, (g, s) => {
  g.fillStyle = "#2d3748";
  g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    const y = row * 4;
    const off = (row % 2) * 2;
    for (let x = -2; x < s; x += 4) {
      const shade = 52 + Math.floor(pxRand(x, row, 44) * 24);
      g.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
      g.fillRect(x + off, y, 3, 3);
      g.fillStyle = `rgb(${shade + 16}, ${shade + 22}, ${shade + 32})`;
      g.fillRect(x + off, y, 3, 1);
    }
  }
}, 3, 2);

const TEX_ROOF_THATCH = makePixelTex(16, (g, s) => {
  g.fillStyle = "#96743c";
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x++) {
    for (let y = 0; y < s; y++) {
      const r = pxRand(x, y, 61);
      g.fillStyle = r > 0.68 ? "#b5904e" : r < 0.32 ? "#75582b" : "#96743c";
      g.fillRect(x, y, 1, 2);
    }
  }
}, 3, 2);

const TEX_ROOF_SNOW = makePixelTex(16, (g, s) => {
  g.fillStyle = "#dbeafe";
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x++) {
    for (let y = 0; y < s; y++) {
      const r = pxRand(x, y, 81);
      g.fillStyle = r > 0.72 ? "#f8fafc" : r < 0.25 ? "#bfdbfe" : "#e2effa";
      g.fillRect(x, y, 1, 1);
    }
  }
}, 2, 2);

const TEX_LEAVES_OAK = makePixelTex(16, (g, s) => {
  g.fillStyle = "#2e6b32";
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x++) {
    for (let y = 0; y < s; y++) {
      const r = pxRand(x, y, 101);
      g.fillStyle = r > 0.70 ? "#488f44" : r < 0.28 ? "#1c4720" : "#2e6b32";
      g.fillRect(x, y, 1, 1);
    }
  }
}, 1, 1);

const TEX_LEAVES_PINE = makePixelTex(16, (g, s) => {
  g.fillStyle = "#1d4a3b";
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x++) {
    for (let y = 0; y < s; y++) {
      const r = pxRand(x, y, 111);
      g.fillStyle = r > 0.76 ? "#dbeafe" : r > 0.50 ? "#28614e" : r < 0.25 ? "#123026" : "#1d4a3b";
      g.fillRect(x, y, 1, 1);
    }
  }
}, 1, 1);

const TEX_CHEST_FRONT = makePixelTex(16, (g, s) => {
  g.fillStyle = "#8a5a2b";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "#4d2f14";
  g.fillRect(0, 0, s, 2); g.fillRect(0, s - 2, s, 2);
  g.fillRect(0, 0, 2, s); g.fillRect(s - 2, 0, 2, s);
  g.fillStyle = "#2b1c0e";
  g.fillRect(0, 6, s, 2);
  g.fillStyle = "#e2e8f0";
  g.fillRect(2, 6, 2, 2); g.fillRect(12, 6, 2, 2);
  g.fillStyle = "#facc15";
  g.fillRect(6, 5, 4, 4);
  g.fillStyle = "#a16207";
  g.fillRect(7, 6, 2, 2);
}, 1, 1);

const TEX_DOOR_OAK = makePixelTex(16, (g, s) => {
  g.fillStyle = "#694121";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "#422712";
  for (let x = 0; x < s; x += 4) g.fillRect(x, 0, 1, s);
  g.fillRect(0, 0, s, 1); g.fillRect(0, s - 1, s, 1);
  g.fillStyle = "#334155";
  g.fillRect(1, 3, 14, 2);
  g.fillRect(1, 11, 14, 2);
  g.fillStyle = "#facc15";
  g.fillRect(12, 7, 2, 2);
}, 1, 1);

const TEX_WINDOW = makePixelTex(16, (g, s) => {
  g.fillStyle = "#422712";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "#fef08a";
  g.fillRect(2, 2, 5, 5);
  g.fillRect(9, 2, 5, 5);
  g.fillRect(2, 9, 5, 5);
  g.fillRect(9, 9, 5, 5);
}, 1, 1);

const TEX_WATER = makeSmoothTex(256, (g, s) => {
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, "#1d6d8f");
  grad.addColorStop(0.5, "#2884a8");
  grad.addColorStop(1, "#185a78");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(224, 242, 254, 0.22)";
  g.lineWidth = 2;
  for (let y = 16; y < s; y += 28) {
    g.beginPath();
    for (let x = 0; x <= s; x += 12) {
      const wy = y + Math.sin((x / s) * Math.PI * 4 + y) * 3.5;
      if (x === 0) g.moveTo(x, wy); else g.lineTo(x, wy);
    }
    g.stroke();
  }
}, 18, 18);

const TEX_WATERFALL = makeSmoothTex(128, (g, s) => {
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, "#e0f2fe");
  grad.addColorStop(0.5, "#7dd3fc");
  grad.addColorStop(1, "#e0f2fe");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.fillStyle = "rgba(255, 255, 255, 0.55)";
  for (let i = 0; i < 28; i++) g.fillRect((i * 19) % s, (i * 29) % s, 6, 36);
}, 2, 2);

// ==================== SHARED GEOMETRIES & MATERIALS ====================
const GEO_BOX = new THREE.BoxGeometry(1, 1, 1);

// Rounded organic boulder geometry (for rocky mountains, bluffs & cliff boulders ONLY!)
const GEO_BOULDER = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 0.80 + 0.34 * Math.sin(x * 3.1 + y * 2.7 + z * 3.9);
    pos.setXYZ(i, x * n, y * n * 0.82, z * n);
  }
  g.computeVertexNormals();
  return g;
})();

const MAT_TERRAIN      = new THREE.MeshLambertMaterial({ vertexColors: true });
const MAT_COBBLE       = new THREE.MeshLambertMaterial({ map: TEX_COBBLE });
const MAT_STONE_WALL   = new THREE.MeshLambertMaterial({ map: TEX_STONE_WALL });
const MAT_STONE_DARK   = new THREE.MeshLambertMaterial({ map: TEX_STONE_WALL, color: "#646d7a" });
const MAT_ROCK_ROUND   = new THREE.MeshLambertMaterial({ color: "#5c6470" });
const MAT_ROCK_SNOW    = new THREE.MeshLambertMaterial({ color: "#9fb0c4" });
const MAT_OAK_PLANKS   = new THREE.MeshLambertMaterial({ map: TEX_OAK_PLANKS });
const MAT_PLANK_DARK   = new THREE.MeshLambertMaterial({ map: TEX_OAK_PLANKS, color: "#9e856d" });
const MAT_PLANK_FLOOR  = new THREE.MeshLambertMaterial({ map: TEX_PLANK_FLOOR });
const MAT_LOG_BARK     = new THREE.MeshLambertMaterial({ map: TEX_LOG_BARK });
const MAT_ROOF_SHINGLE = new THREE.MeshLambertMaterial({ map: TEX_ROOF_SHINGLE });
const MAT_ROOF_THATCH  = new THREE.MeshLambertMaterial({ map: TEX_ROOF_THATCH });
const MAT_ROOF_SNOW    = new THREE.MeshLambertMaterial({ map: TEX_ROOF_SNOW });
const MAT_LEAVES_OAK   = new THREE.MeshLambertMaterial({ map: TEX_LEAVES_OAK });
const MAT_LEAVES_PINE  = new THREE.MeshLambertMaterial({ map: TEX_LEAVES_PINE });
const MAT_CHEST        = new THREE.MeshLambertMaterial({ map: TEX_CHEST_FRONT });
const MAT_DOOR         = new THREE.MeshLambertMaterial({ map: TEX_DOOR_OAK });
const MAT_WINDOW_GLOW  = new THREE.MeshBasicMaterial({ map: TEX_WINDOW, color: "#fff8dc" });
const MAT_FIRE_OUTER   = new THREE.MeshBasicMaterial({ color: "#fb923c" });
const MAT_FIRE_CORE    = new THREE.MeshBasicMaterial({ color: "#fef08a" });
const MAT_IRON         = new THREE.MeshPhongMaterial({ color: "#94a3b8", specular: 0xe2e8f0, shininess: 48 });
const MAT_SILVER       = new THREE.MeshPhongMaterial({ color: "#e2e8f0", specular: 0xffffff, shininess: 85 });
const MAT_GOLD         = new THREE.MeshPhongMaterial({ color: "#eab308", specular: 0xfef08a, shininess: 70 });
const MAT_WATER        = new THREE.MeshPhongMaterial({ map: TEX_WATER, specular: 0xbae6fd, shininess: 65, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
const MAT_WATERFALL    = new THREE.MeshBasicMaterial({ map: TEX_WATERFALL, transparent: true, opacity: 0.88, side: THREE.DoubleSide });

const SOLID_MAT_CACHE = new Map();
function getSolidMat(hex, shininess = 0) {
  const k = `${hex}_${shininess}`;
  let m = SOLID_MAT_CACHE.get(k);
  if (!m) {
    m = shininess > 0
      ? new THREE.MeshPhongMaterial({ color: hex, specular: 0x94a3b8, shininess })
      : new THREE.MeshLambertMaterial({ color: hex });
    SOLID_MAT_CACHE.set(k, m);
  }
  return m;
}

function addBox(parent, mat, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(GEO_BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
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

// ==================== OVERHEAD NAMEPLATES ====================
function createNameplateSprite(title, sub, borderHex = "#d4af6a") {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 68;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(3.8, 1.0, 1);

  let lastSig = "";
  function update(t, s, bHex = borderHex) {
    const sig = `${t}|${s}|${bHex}`;
    if (sig === lastSig) return;
    lastSig = sig;
    g.clearRect(0, 0, 256, 68);
    g.fillStyle = "rgba(10, 12, 18, 0.84)";
    g.fillRect(6, 4, 244, 60);
    g.strokeStyle = bHex;
    g.lineWidth = 3;
    g.strokeRect(6, 4, 244, 60);

    g.fillStyle = "#f5f5f4";
    g.font = "bold 18px Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(t || "").slice(0, 22), 128, 24);

    g.fillStyle = "#d4af6a";
    g.font = "bold 13px sans-serif";
    g.fillText(String(s || "").slice(0, 28), 128, 46);
    tex.needsUpdate = true;
  }

  update(title, sub, borderHex);
  return { sprite: sp, update, dispose() { tex.dispose(); mat.dispose(); } };
}

// ==================== SEAMLESS ROUNDED TERRAIN + ZERO-VOID WATER + STONE-BLOCK ROADS ====================
function buildSeamlessWorldTerrain() {
  const group = new THREE.Group();
  const half = AC_CONFIG.arenaHalfSize;
  const full = half * 2;
  const segs = AC_CONFIG.terrainSegs; // 170 -> 100% synced with getGroundHeight()!

  const geo = new THREE.PlaneGeometry(full, full, segs, segs);
  geo.rotateX(-Math.PI * 0.5);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cGrassA = new THREE.Color("#3a6e38");
  const cGrassB = new THREE.Color("#528744");
  const cSnowA  = new THREE.Color("#dce8f2");
  const cSnowB  = new THREE.Color("#f1f5f9");
  const cRockA  = new THREE.Color("#525864");
  const cRockB  = new THREE.Color("#6e7685");
  const cRoad   = new THREE.Color("#5d564c");
  const cBed    = new THREE.Color("#42545c");
  const tmpC    = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const sample = sampleWorldTerrain(x, z);
    pos.setY(i, sample.y);

    const n = fbm2D(x * 0.035, z * 0.035, 91);
    if (sample.onRoad) {
      tmpC.copy(cRoad).multiplyScalar(0.84 + n * 0.24);
    } else if (sample.isWater) {
      tmpC.copy(cBed).multiplyScalar(0.80 + n * 0.28);
    } else if (sample.isRock) {
      tmpC.copy(cRockA).lerp(cRockB, n);
      if (sample.snowFactor > 0.40 && sample.y > 22) {
        tmpC.lerp(cSnowB, Math.min(0.85, (sample.snowFactor - 0.30) * 0.85));
      }
    } else {
      const grassCol = tmpC.copy(cGrassA).lerp(cGrassB, n).clone();
      const snowCol = new THREE.Color().copy(cSnowA).lerp(cSnowB, n);
      tmpC.copy(grassCol).lerp(snowCol, sample.snowFactor);
    }

    colors[i * 3]     = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, MAT_TERRAIN));

  // --- ZERO-VOID SEAMLESS WATER LAYERS (outer edges tucked firmly inside rising banks!) ---
  const nl = WATER_FEATURES.northLake;
  const nLakeGeo = new THREE.CircleGeometry(nl.r + 18, 40);
  nLakeGeo.rotateX(-Math.PI * 0.5);
  addMesh(group, nLakeGeo, MAT_WATER, nl.x, nl.waterY, nl.z);

  const sl = WATER_FEATURES.southLake;
  const sLakeGeo = new THREE.CircleGeometry(sl.r + 22, 44);
  sLakeGeo.rotateX(-Math.PI * 0.5);
  addMesh(group, sLakeGeo, MAT_WATER, sl.x, sl.waterY, sl.z);

  // Main Winding River Ribbon (tucked inside both banks & connecting waterfall -> south lake!)
  const rPos = [], rUvs = [], rIdx = [];
  const rSteps = 90;
  for (let i = 0; i <= rSteps; i++) {
    const t = i / rSteps;
    const z = -376 + t * (485 - (-376));
    const cx = getRiverCenterX(z);
    const hw = 21.5; // Overlaps banks cleanly so water edges NEVER float or expose void
    rPos.push(cx - hw, 0.0, z); rUvs.push(0, t * 28);
    rPos.push(cx + hw, 0.0, z); rUvs.push(1, t * 28);
  }
  for (let i = 0; i < rSteps; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    rIdx.push(a, c, b, b, c, d);
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute("position", new THREE.Float32BufferAttribute(rPos, 3));
  riverGeo.setAttribute("uv", new THREE.Float32BufferAttribute(rUvs, 2));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();
  group.add(new THREE.Mesh(riverGeo, MAT_WATER));

  // Curved Waterfall Cascade seamlessly connecting North Lake (y=14, z=-396) to River (y=0, z=-366)
  const wf = WATER_FEATURES.waterfall;
  const wfPos = [], wfUvs = [], wfIdx = [];
  const wfSteps = 12;
  for (let i = 0; i <= wfSteps; i++) {
    const t = i / wfSteps;
    const z = -398 + t * 34;
    const y = wf.topY * (1 - t * t) - 0.8 * t;
    const hw = wf.width * 0.56;
    wfPos.push(wf.x - hw, y, z); wfUvs.push(0, t * 2);
    wfPos.push(wf.x + hw, y, z); wfUvs.push(1, t * 2);
  }
  for (let i = 0; i < wfSteps; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    wfIdx.push(a, c, b, b, c, d);
  }
  const wfGeo = new THREE.BufferGeometry();
  wfGeo.setAttribute("position", new THREE.Float32BufferAttribute(wfPos, 3));
  wfGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wfUvs, 2));
  wfGeo.setIndex(wfIdx);
  wfGeo.computeVertexNormals();
  group.add(new THREE.Mesh(wfGeo, MAT_WATERFALL));

  // Plunge-pool foam blocks & framing cliff boulders at waterfall base
  for (let i = -3; i <= 3; i++) {
    addBox(group, MAT_ROOF_SNOW, 3.6, 0.7, 3.6, wf.x + i * 3.1, 0.25, -365 + Math.abs(i) * 0.9);
  }
  addMesh(group, GEO_BOULDER, MAT_ROCK_SNOW, wf.x - 16, 6.5, -384, 8.5, 9.5, 11.0);
  addMesh(group, GEO_BOULDER, MAT_ROCK_SNOW, wf.x + 16, 6.5, -384, 8.5, 9.5, 11.0);

  // --- MEDIEVAL STONE-BLOCK ROADS (INSTANCED TEXTURED STONE CUBES!) ---
  const roadMatrices = [];
  const dummy = new THREE.Object3D();
  const blockStep = 2.4;

  for (const seg of ROAD_SEGMENTS) {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const px = -uz;
    const pz = ux;
    const rotY = Math.atan2(ux, uz);
    const steps = Math.max(1, Math.floor(len / blockStep));
    const lanes = Math.max(3, Math.round(seg.width / blockStep));

    for (let i = 0; i <= steps; i++) {
      const distAlong = i * blockStep;
      const bx0 = seg.x1 + ux * distAlong;
      const bz0 = seg.z1 + uz * distAlong;
      const stagger = (i % 2) * 0.45;

      for (let j = 0; j < lanes; j++) {
        const lat = (j - (lanes - 1) * 0.5) * blockStep + stagger * 0.25;
        const bx = bx0 + px * lat;
        const bz = bz0 + pz * lat;
        const gy = getGroundHeight(bx, bz);

        // Compute local road slope pitch so stone cubes lie smoothly on inclines
        const gyAhead = getGroundHeight(bx + ux * 1.2, bz + uz * 1.2);
        const gyBack  = getGroundHeight(bx - ux * 1.2, bz - uz * 1.2);
        const pitch = -Math.atan2(gyAhead - gyBack, 2.4);

        const jitterY = (pxRand(bx * 0.3, bz * 0.3, 5) - 0.5) * 0.06;
        dummy.position.set(bx, gy - 0.14 + jitterY, bz);
        dummy.rotation.set(pitch, rotY, 0, "YXZ");
        dummy.scale.set(blockStep * 0.96, 0.52, blockStep * 0.96);
        dummy.updateMatrix();
        roadMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const roadInst = new THREE.InstancedMesh(GEO_BOX, MAT_COBBLE, roadMatrices.length);
  for (let i = 0; i < roadMatrices.length; i++) roadInst.setMatrixAt(i, roadMatrices[i]);
  roadInst.instanceMatrix.needsUpdate = true;
  group.add(roadInst);

  // --- SCENIC ROUNDED ROCKY OUTCROPS & CLIFF BOULDERS (HORIZON FILLING!) ---
  const rockNorthMats = [];
  const rockSouthMats = [];
  for (let i = 0; i < 160; i++) {
    const a = pxRand(i, 1, 77) * Math.PI * 2;
    const rad = 105 + pxRand(i, 2, 77) * 590;
    const rx = Math.cos(a) * rad;
    const rz = Math.sin(a) * rad;
    if (isPointOnRoad(rx, rz, 14)) continue;
    if (Math.hypot(rx + 35, rz + 490) < 102 || Math.hypot(rx - 20, rz - 490) < 108) continue;
    if (WORLD_LOCATIONS.some((l) => Math.hypot(l.x - rx, l.z - rz) < 30)) continue;
    const st = sampleWorldTerrain(rx, rz);
    if (st.isWater) continue;

    const gy = getGroundHeight(rx, rz);
    const sc = 3.2 + pxRand(i, 3, 77) * 7.5;
    dummy.position.set(rx, gy + sc * 0.25, rz);
    dummy.rotation.set(0, pxRand(i, 4, 77) * Math.PI * 2, 0);
    dummy.scale.set(sc * 1.15, sc * (0.7 + pxRand(i, 5, 77) * 0.7), sc);
    dummy.updateMatrix();
    if (st.snowFactor > 0.48) rockNorthMats.push(dummy.matrix.clone());
    else rockSouthMats.push(dummy.matrix.clone());
  }

  if (rockSouthMats.length > 0) {
    const instS = new THREE.InstancedMesh(GEO_BOULDER, MAT_ROCK_ROUND, rockSouthMats.length);
    rockSouthMats.forEach((m, idx) => instS.setMatrixAt(idx, m));
    instS.instanceMatrix.needsUpdate = true;
    group.add(instS);
  }
  if (rockNorthMats.length > 0) {
    const instN = new THREE.InstancedMesh(GEO_BOULDER, MAT_ROCK_SNOW, rockNorthMats.length);
    rockNorthMats.forEach((m, idx) => instN.setMatrixAt(idx, m));
    instN.instanceMatrix.needsUpdate = true;
    group.add(instN);
  }

  // Crossroads Medieval Voxel Signpost at (10, 10)
  const spY = getGroundHeight(10, 10);
  const signPost = new THREE.Group();
  signPost.position.set(10, spY, 10);
  addBox(signPost, MAT_COBBLE, 1.2, 0.6, 1.2, 0, 0.2, 0);
  addBox(signPost, MAT_LOG_BARK, 0.36, 4.2, 0.36, 0, 2.2, 0);
  addBox(signPost, MAT_OAK_PLANKS, 2.2, 0.42, 0.16, 0.9, 3.7, 0, 0, 0.25, 0);
  addBox(signPost, MAT_OAK_PLANKS, 2.2, 0.42, 0.16, -0.9, 3.1, 0, 0, -0.35, 0);
  group.add(signPost);

  // Outdoor Village Crafting Stations (Minecraft-Style Voxel Forge, Tailor & Carpentry Bench)
  const addOutdoorStation = (x, z, kind) => {
    const y = getGroundHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    if (kind === "forge") {
      addBox(g, MAT_COBBLE, 2.8, 1.3, 2.2, 0, 0.65, 0);
      addBox(g, MAT_FIRE_OUTER, 1.2, 0.6, 1.0, 0, 1.4, 0);
      addBox(g, MAT_FIRE_CORE,  0.7, 0.45, 0.6, 0, 1.5, 0);
      addBox(g, MAT_IRON, 1.4, 0.55, 0.75, 2.2, 0.72, 0.4);
      addBox(g, MAT_IRON, 0.8, 0.45, 0.65, 2.2, 0.22, 0.4);
    } else if (kind === "tailor") {
      addBox(g, MAT_OAK_PLANKS, 2.4, 0.95, 1.2, 0, 0.48, 0);
      addBox(g, getSolidMat("#2563eb"), 1.8, 0.18, 0.9, 0, 1.04, 0);
      addBox(g, MAT_LOG_BARK, 0.2, 1.8, 0.2, -1.0, 1.5, -0.45);
      addBox(g, MAT_LOG_BARK, 0.2, 1.8, 0.2,  1.0, 1.5, -0.45);
    } else {
      addBox(g, MAT_OAK_PLANKS, 3.0, 0.28, 1.3, 0, 0.88, 0);
      addBox(g, MAT_LOG_BARK, 0.3, 0.85, 0.3, -1.2, 0.42, -0.45);
      addBox(g, MAT_LOG_BARK, 0.3, 0.85, 0.3,  1.2, 0.42, -0.45);
      addBox(g, MAT_LOG_BARK, 0.3, 0.85, 0.3, -1.2, 0.42,  0.45);
      addBox(g, MAT_LOG_BARK, 0.3, 0.85, 0.3,  1.2, 0.42,  0.45);
      addBox(g, MAT_LOG_BARK, 0.85, 0.85, 0.85, -1.9, 0.42, 0.4);
    }
    group.add(g);
  };
  addOutdoorStation(-66, -464, "forge");
  addOutdoorStation(-54, -482, "tailor");
  addOutdoorStation(84, 512, "carpentry");

  return { group };
}

// ==================== DETAILED MINECRAFT-STYLE HOUSES (1 & 2 FLOORS), MINES & PLAYER BUILDS ====================
function buildVoxelHouseMesh(loc, isNorth) {
  const g = new THREE.Group();
  const baseY = getGroundHeight(loc.x, loc.z);
  g.position.set(loc.x, baseY, loc.z);
  g.rotation.y = loc.rotY || 0;

  if (loc.kind === "mine" || loc.kind === "cave") {
    const isMine = loc.kind === "mine";
    // Rounded rocky mountain mouth with Minecraft timber mine supports
    addMesh(g, GEO_BOULDER, isNorth ? MAT_ROCK_SNOW : MAT_ROCK_ROUND, 0, 3.8, -1.8, 7.6, 5.6, 6.4);
    addMesh(g, GEO_BOULDER, MAT_ROCK_ROUND, -5.2, 2.2, 1.2, 3.8, 3.2, 3.4);
    addMesh(g, GEO_BOULDER, MAT_ROCK_ROUND,  5.2, 2.2, 1.2, 3.8, 3.2, 3.4);
    addBox(g, getSolidMat("#090b10"), 3.6, 4.2, 2.4, 0, 2.1, 3.2);
    if (isMine) {
      addBox(g, MAT_LOG_BARK, 0.55, 4.6, 0.55, -2.0, 2.3, 4.4);
      addBox(g, MAT_LOG_BARK, 0.55, 4.6, 0.55,  2.0, 2.3, 4.4);
      addBox(g, MAT_LOG_BARK, 5.2,  0.55, 0.65, 0, 4.6, 4.4);
      addBox(g, MAT_FIRE_OUTER, 0.32, 0.42, 0.32, -2.0, 3.7, 4.85);
      addBox(g, MAT_FIRE_OUTER, 0.32, 0.42, 0.32,  2.0, 3.7, 4.85);
    }
    const plate = createNameplateSprite(loc.name, isMine ? "Ore Mine [E]" : "Cavern [E]", "#38bdf8");
    plate.sprite.position.set(0, 8.4, 2.5);
    g.add(plate.sprite);
    return { group: g, plate };
  }

  // DETAILED MINECRAFT MEDIEVAL HOUSE (1-Story or 2-Story!)
  const w = loc.w || 14;
  const d = loc.d || 12;
  const floors = loc.floors || 1;
  const isAbandoned = loc.kind === "abandoned";
  const roofMat = isNorth ? MAT_ROOF_SNOW : isAbandoned ? MAT_ROOF_SHINGLE : MAT_ROOF_THATCH;

  // 1. Deep cobblestone foundation (sunk -2.0m into ground so NEVER floats on slopes)
  addBox(g, MAT_COBBLE, w + 0.8, 3.0, d + 0.8, 0, -0.5, 0);

  // 2. Ground floor cobblestone/plank walls + 4 corner timber log pillars
  addBox(g, isAbandoned ? MAT_STONE_DARK : MAT_STONE_WALL, w, 4.0, d, 0, 2.9, 0);
  for (const sx of [-w * 0.5, w * 0.5]) {
    for (const sz of [-d * 0.5, d * 0.5]) {
      addBox(g, MAT_LOG_BARK, 0.72, floors >= 2 ? 8.2 : 4.2, 0.72, sx, floors >= 2 ? 4.9 : 2.9, sz);
    }
  }

  // Mid-wall horizontal timber frame beam
  addBox(g, MAT_LOG_BARK, w + 0.6, 0.48, d + 0.6, 0, 4.9, 0);

  let roofStartY = 5.15;
  if (floors >= 2) {
    // Overhanging 2nd floor in detailed oak planks + vertical half-timber studs!
    addBox(g, isAbandoned ? MAT_PLANK_DARK : MAT_OAK_PLANKS, w + 0.4, 3.7, d + 0.4, 0, 6.9, 0);
    addBox(g, MAT_LOG_BARK, w + 0.8, 0.45, d + 0.8, 0, 8.8, 0);
    for (const bx of [-w * 0.25, 0, w * 0.25]) {
      addBox(g, MAT_LOG_BARK, 0.38, 3.7, 0.28, bx, 6.9, d * 0.5 + 0.24);
      addBox(g, MAT_LOG_BARK, 0.38, 3.7, 0.28, bx, 6.9, -d * 0.5 - 0.24);
    }
    roofStartY = 9.05;
  }

  // 3. Stepped Minecraft Voxel Gable Roof (6 crisp tiered plank/shingle/snow layers!)
  const roofTiers = 6;
  for (let i = 0; i < roofTiers; i++) {
    const frac = i / roofTiers;
    const tw = (w + 2.6) * (1 - frac * 0.86);
    const ry = roofStartY + i * 0.68;
    addBox(g, roofMat, tw, 0.72, d + 2.2, 0, ry, 0);
    // Wooden gable wall triangle infill
    if (i < roofTiers - 1) {
      addBox(g, MAT_OAK_PLANKS, Math.max(1.2, tw - 1.6), 0.70, d + 0.2, 0, ry, 0);
    }
  }

  // Stone Chimney on roof
  addBox(g, MAT_COBBLE, 1.5, 4.6, 1.5, w * 0.28, roofStartY + 2.2, -d * 0.24);
  addBox(g, MAT_STONE_DARK, 1.8, 0.4, 1.8, w * 0.28, roofStartY + 4.5, -d * 0.24);

  // Front Porch, Pixel Oak Door & Lantern Block (+Z face)
  addBox(g, MAT_COBBLE, 3.2, 0.45, 1.8, 0, 1.0, d * 0.5 + 0.9);
  addBox(g, MAT_DOOR, 2.0, 3.1, 0.26, 0, 2.6, d * 0.5 + 0.08);
  addBox(g, MAT_LOG_BARK, 2.6, 0.32, 1.1, 0, 4.35, d * 0.5 + 0.55);
  addBox(g, MAT_FIRE_CORE, 0.34, 0.42, 0.34, 1.35, 3.85, d * 0.5 + 0.75);

  // Recessed Framed Windows (Ground floor + 2nd floor!)
  const addWindow = (wx, wy, wz) => {
    addBox(g, MAT_LOG_BARK, 1.75, 1.75, 0.20, wx, wy, wz);
    addBox(g, isAbandoned ? MAT_STONE_DARK : MAT_WINDOW_GLOW, 1.35, 1.35, 0.26, wx, wy, wz + 0.03);
    addBox(g, MAT_OAK_PLANKS, 1.9, 0.22, 0.40, wx, wy - 0.92, wz + 0.14);
  };
  addWindow(-w * 0.30, 3.1, d * 0.5 + 0.06);
  addWindow( w * 0.30, 3.1, d * 0.5 + 0.06);
  if (floors >= 2) {
    addWindow(-w * 0.28, 7.0, d * 0.5 + 0.25);
    addWindow( 0,        7.0, d * 0.5 + 0.25);
    addWindow( w * 0.28, 7.0, d * 0.5 + 0.25);
  }

  const sub = loc.ownership === "market"
    ? `For Sale/Rent (${floors}F) [E]`
    : loc.ownership === "abandoned"
      ? `Abandoned (${floors}F) [E]`
      : `${loc.ownerFamily || "Residence"} (${floors}F) [E]`;
  const plate = createNameplateSprite(loc.name, sub, loc.ownership === "market" ? "#4ade80" : "#d4af6a");
  plate.sprite.position.set(0, roofStartY + 5.6, 0);
  g.add(plate.sprite);

  return { group: g, plate };
}

function buildPlayerStructureMesh(b) {
  const g = new THREE.Group();
  g.position.set(b.x, b.y, b.z);
  g.rotation.y = b.rotY || 0;
  let flame = null;

  if (b.kind === "campfire") {
    addBox(g, MAT_COBBLE, 1.5, 0.32, 1.5, 0, 0.14, 0);
    addBox(g, MAT_LOG_BARK, 1.25, 0.26, 0.28, 0, 0.34, 0, 0, 0.5, 0);
    addBox(g, MAT_LOG_BARK, 1.25, 0.26, 0.28, 0, 0.36, 0, 0, -0.5, 0);
    flame = new THREE.Group();
    addBox(flame, MAT_FIRE_OUTER, 0.55, 0.85, 0.55, 0, 0.72, 0);
    addBox(flame, MAT_FIRE_CORE,  0.32, 0.58, 0.32, 0, 0.65, 0);
    g.add(flame);
    const lt = new THREE.PointLight(0xf97316, 2.4, 16);
    lt.position.set(0, 1.2, 0);
    g.add(lt);
  } else if (b.kind === "tent") {
    const peltMat = getSolidMat("#855830");
    addBox(g, MAT_OAK_PLANKS, 3.2, 0.20, 3.8, 0, 0.10, 0);
    addBox(g, peltMat, 3.4, 0.45, 4.0, 0, 0.65, 0);
    addBox(g, peltMat, 2.5, 0.55, 4.0, 0, 1.15, 0);
    addBox(g, peltMat, 1.5, 0.55, 4.0, 0, 1.65, 0);
    addBox(g, MAT_LOG_BARK, 0.22, 2.1, 0.22, 0, 1.05, -1.9);
    addBox(g, MAT_LOG_BARK, 0.22, 2.1, 0.22, 0, 1.05,  1.9);
  } else if (b.kind === "chest") {
    addBox(g, MAT_CHEST, 1.45, 0.96, 1.0, 0, 0.48, 0);
  } else if (b.kind === "bed") {
    addBox(g, MAT_LOG_BARK, 1.8, 0.42, 2.6, 0, 0.28, 0);
    addBox(g, getSolidMat("#991b1b"), 1.64, 0.30, 1.9, 0, 0.62, 0.26);
    addBox(g, getSolidMat("#f1f5f9"), 1.56, 0.28, 0.58, 0, 0.66, -0.88);
    addBox(g, MAT_LOG_BARK, 1.8, 0.95, 0.24, 0, 0.55, -1.24);
  } else if (b.kind === "cabin") {
    // Cozy walk-in Minecraft Timber Chalet (open +Z front, solid back/left/right walls!)
    addBox(g, MAT_COBBLE, 7.2, 1.4, 6.6, 0, -0.45, 0);
    addBox(g, MAT_PLANK_FLOOR, 6.8, 0.30, 6.2, 0, 0.15, 0);
    addBox(g, MAT_OAK_PLANKS, 6.6, 3.2, 0.45, 0, 1.9, -2.9);
    addBox(g, MAT_OAK_PLANKS, 0.45, 3.2, 6.0, -3.1, 1.9, 0);
    addBox(g, MAT_OAK_PLANKS, 0.45, 3.2, 6.0,  3.1, 1.9, 0);
    for (const [cx, cz] of [[-3.1, -2.9], [3.1, -2.9], [-3.1, 2.9], [3.1, 2.9]]) {
      addBox(g, MAT_LOG_BARK, 0.62, 3.5, 0.62, cx, 1.95, cz);
    }
    for (let i = 0; i < 4; i++) {
      addBox(g, MAT_ROOF_THATCH, 7.8 - i * 1.6, 0.60, 7.0, 0, 3.8 + i * 0.56, 0);
    }
    const plate = createNameplateSprite(b.name || "Timber Chalet", "Chalet Shelter", "#eab308");
    plate.sprite.position.set(0, 6.6, 0);
    g.add(plate.sprite);
    return { group: g, flame, plate };
  } else if (b.kind === "player_house_2f") {
    const built = buildVoxelHouseMesh({
      name: b.name || `${b.ownerName}'s House`,
      kind: "house",
      floors: 2,
      x: 0, z: 0, rotY: 0,
      w: 14, d: 12,
      ownership: "player_built",
      ownerFamily: b.ownerName
    }, b.z < -120);
    built.group.position.set(b.x, b.y, b.z);
    built.group.rotation.y = b.rotY || 0;
    return { group: built.group, flame: null, plate: built.plate };
  }

  return { group: g, flame, plate: null };
}

// ==================== MINECRAFT-STYLE INSTANCED INTERIORS (1 & 2 FLOORS / CAVES / MINES) ====================
function buildInstancedInteriorGroup(locDef) {
  const g = new THREE.Group();
  const intDef = locDef?.interior || { theme: "nordic_timber", floors: 1, w: 18, d: 15, furniture: [] };
  const w = intDef.w || 18;
  const d = intDef.d || 15;
  const floors = intDef.floors || 1;
  const isCavern = intDef.theme === "cavern_mine" || intDef.theme === "cavern_crystal";
  const wallH = floors >= 2 ? 8.6 : 4.8;
  const flames = [];

  const floorMat = isCavern ? MAT_STONE_DARK : MAT_PLANK_FLOOR;
  const wallMat  = isCavern ? MAT_STONE_DARK : intDef.theme === "abandoned_stone" ? MAT_STONE_DARK : MAT_OAK_PLANKS;

  // Ground floor & ceiling
  const fGeo = new THREE.PlaneGeometry(w, d);
  fGeo.rotateX(-Math.PI * 0.5);
  addMesh(g, fGeo, floorMat, 0, 0, 0);

  const cGeo = new THREE.PlaneGeometry(w, d);
  cGeo.rotateX(Math.PI * 0.5);
  addMesh(g, cGeo, isCavern ? MAT_STONE_DARK : MAT_PLANK_DARK, 0, wallH, 0);

  // 4 solid enclosing walls + corner log pillars
  addBox(g, wallMat, w + 0.6, wallH, 0.6, 0, wallH * 0.5, -d * 0.5);
  addBox(g, wallMat, w + 0.6, wallH, 0.6, 0, wallH * 0.5,  d * 0.5);
  addBox(g, wallMat, 0.6, wallH, d + 0.6, -w * 0.5, wallH * 0.5, 0);
  addBox(g, wallMat, 0.6, wallH, d + 0.6,  w * 0.5, wallH * 0.5, 0);

  if (!isCavern) {
    for (const sx of [-w * 0.5 + 0.3, w * 0.5 - 0.3]) {
      for (const sz of [-d * 0.5 + 0.3, d * 0.5 - 0.3]) {
        addBox(g, MAT_LOG_BARK, 0.55, wallH, 0.55, sx, wallH * 0.5, sz);
      }
    }
    // Ceiling timber crossbeams
    for (let bz = -d * 0.35; bz <= d * 0.35; bz += d * 0.35) {
      addBox(g, MAT_LOG_BARK, w - 0.5, 0.38, 0.38, 0, wallH - 0.2, bz);
    }
  }

  // Exit Door on South Wall (+Z)
  addBox(g, isCavern ? getSolidMat("#38bdf8") : MAT_DOOR, 2.2, 3.2, 0.35, 0, 1.6, d * 0.5 - 0.25);

  // Matching 2nd Floor Loft (y = 4.2) + Fence Railing!
  if (floors >= 2) {
    const stairs = (intDef.furniture || []).find((f) => f.kind === "stairs") || { x: 6.2, z: 3.0 };
    const loftMaxZ = stairs.z - 1.2;
    const loftMinZ = -d * 0.5 + 0.2;
    const loftD = Math.max(4, loftMaxZ - loftMinZ);
    const loftCz = (loftMaxZ + loftMinZ) * 0.5;
    addBox(g, MAT_PLANK_FLOOR, w - 0.6, 0.36, loftD, 0, 4.02, loftCz);
    // Railing bar & vertical wooden posts
    addBox(g, MAT_LOG_BARK, w - 4.6, 0.18, 0.18, -1.9, 5.05, loftMaxZ);
    for (let px = -w * 0.5 + 1.0; px <= stairs.x - 2.0; px += 1.8) {
      addBox(g, MAT_LOG_BARK, 0.16, 0.95, 0.16, px, 4.62, loftMaxZ);
    }
  }

  // Detailed Voxel Furniture (coordinates match resolveInteriorCollisions!)
  for (const fn of (intDef.furniture || [])) {
    if (fn.kind === "hearth") {
      addBox(g, MAT_COBBLE, 3.4, 3.8, 1.4, fn.x, fn.y + 1.9, fn.z);
      addBox(g, getSolidMat("#0c0a09"), 1.6, 1.3, 0.9, fn.x, fn.y + 0.72, fn.z + 0.35);
      const fl = addBox(g, MAT_FIRE_OUTER, 0.85, 0.95, 0.65, fn.x, fn.y + 0.65, fn.z + 0.45);
      flames.push(fl);
      const lt = new THREE.PointLight(0xfb923c, 2.8, 22);
      lt.position.set(fn.x, fn.y + 1.8, fn.z + 1.2);
      g.add(lt);
    } else if (fn.kind === "bed") {
      addBox(g, MAT_LOG_BARK, 1.8, 0.42, 2.6, fn.x, fn.y + 0.26, fn.z);
      addBox(g, getSolidMat("#991b1b"), 1.64, 0.30, 1.9, fn.x, fn.y + 0.60, fn.z + 0.26);
      addBox(g, getSolidMat("#f1f5f9"), 1.56, 0.28, 0.58, fn.x, fn.y + 0.64, fn.z - 0.88);
      addBox(g, MAT_LOG_BARK, 1.8, 0.95, 0.24, fn.x, fn.y + 0.52, fn.z - 1.22);
    } else if (fn.kind === "table") {
      addBox(g, MAT_OAK_PLANKS, 3.2, 0.24, 1.7, fn.x, fn.y + 1.05, fn.z);
      for (const [lx, lz] of [[-1.3, -0.6], [1.3, -0.6], [-1.3, 0.6], [1.3, 0.6]]) {
        addBox(g, MAT_LOG_BARK, 0.22, 1.0, 0.22, fn.x + lx, fn.y + 0.50, fn.z + lz);
      }
      addBox(g, MAT_GOLD, 0.32, 0.36, 0.32, fn.x - 0.6, fn.y + 1.35, fn.z);
    } else if (fn.kind === "anvil") {
      addBox(g, MAT_IRON, 1.2, 0.40, 0.80, fn.x, fn.y + 0.20, fn.z);
      addBox(g, MAT_IRON, 0.65, 0.45, 0.55, fn.x, fn.y + 0.60, fn.z);
      addBox(g, MAT_IRON, 1.95, 0.38, 0.78, fn.x, fn.y + 0.98, fn.z);
    } else if (fn.kind === "loom" || fn.kind === "workbench") {
      addBox(g, MAT_OAK_PLANKS, 2.6, 0.95, 1.2, fn.x, fn.y + 0.48, fn.z);
      if (fn.kind === "loom") {
        addBox(g, MAT_LOG_BARK, 0.2, 1.8, 0.2, fn.x - 1.1, fn.y + 1.5, fn.z - 0.4);
        addBox(g, MAT_LOG_BARK, 0.2, 1.8, 0.2, fn.x + 1.1, fn.y + 1.5, fn.z - 0.4);
        addBox(g, getSolidMat("#2563eb"), 1.9, 1.35, 0.14, fn.x, fn.y + 1.55, fn.z - 0.4);
      }
    } else if (fn.kind === "stairs") {
      for (let st = 0; st < 9; st++) {
        const frac = (st + 0.5) / 9;
        const sz = fn.z + 2.4 - frac * 4.8;
        const sy = frac * 4.2;
        addBox(g, MAT_OAK_PLANKS, 2.6, 0.38, 0.62, fn.x, sy, sz);
      }
    }
  }

  // Built-in Pixel-Textured Storage Chest
  const cp = getInteriorChestPos(locDef);
  addBox(g, MAT_CHEST, 1.55, 0.98, 1.05, cp.x, 0.49, cp.z);

  if (isCavern) {
    for (const [cx, cz] of [[-8, -8], [8, -8], [0, 8]]) {
      addBox(g, getSolidMat(intDef.theme === "cavern_crystal" ? "#38bdf8" : "#f59e0b"), 0.55, 1.8, 0.55, cx, 0.9, cz);
      const cl = new THREE.PointLight(intDef.theme === "cavern_crystal" ? 0x38bdf8 : 0xf59e0b, 1.8, 24);
      cl.position.set(cx, 2.6, cz);
      g.add(cl);
    }
  } else {
    const lamp = new THREE.PointLight(0xffedd5, 1.55, 30);
    lamp.position.set(0, wallH - 0.8, 0);
    g.add(lamp);
  }

  return { group: g, flames };
}

// ==================== MINECRAFT-STYLE TREES, ORES, CROPS & BLOCKY ANIMALS ====================
function buildTreeMesh(kind) {
  const g = new THREE.Group();
  if (kind === "pine") {
    addBox(g, MAT_LOG_BARK, 0.85, 5.2, 0.85, 0, 2.5, 0);
    addBox(g, MAT_LEAVES_PINE, 4.4, 1.5, 4.4, 0, 3.6, 0);
    addBox(g, MAT_LEAVES_PINE, 3.4, 1.5, 3.4, 0, 5.0, 0);
    addBox(g, MAT_LEAVES_PINE, 2.2, 1.4, 2.2, 0, 6.4, 0);
    addBox(g, MAT_ROOF_SNOW,   1.3, 0.9, 1.3, 0, 7.5, 0);
  } else {
    addBox(g, MAT_LOG_BARK, 0.95, 4.4, 0.95, 0, 2.1, 0);
    addBox(g, MAT_LEAVES_OAK, 4.4, 1.8, 4.4, 0, 4.8, 0);
    addBox(g, MAT_LEAVES_OAK, 3.2, 1.5, 3.2, 0, 6.3, 0);
    addBox(g, MAT_LEAVES_OAK, 1.8, 0.8, 1.8, 0, 7.3, 0);
  }
  return g;
}

function buildOreVeinMesh(kind) {
  // Rocks are rounded as requested, with bright ore crystals protruding
  const g = new THREE.Group();
  addMesh(g, GEO_BOULDER, MAT_ROCK_ROUND, 0, 0.82, 0, 1.55, 1.15, 1.45);
  const glintMat = kind === "silver" ? MAT_SILVER : kind === "iron" ? MAT_IRON : MAT_COBBLE;
  addBox(g, glintMat, 0.65, 0.55, 0.65,  0.55, 1.12,  0.42, 0.2, 0.4, 0);
  addBox(g, glintMat, 0.55, 0.48, 0.55, -0.48, 1.04, -0.35, -0.2, 0.3, 0.1);
  return g;
}

function buildCropMesh(ready = true) {
  const g = new THREE.Group();
  const mat = ready ? getSolidMat("#eab308") : getSolidMat("#4d7c0f");
  const h = ready ? 1.05 : 0.38;
  for (const [ox, oz] of [[-0.45, -0.45], [0.45, -0.45], [0, 0], [-0.45, 0.45], [0.45, 0.45]]) {
    addBox(g, mat, 0.22, h, 0.22, ox, h * 0.5, oz);
  }
  return g;
}

function buildBlockyAnimalMesh(kind, buildRigFn) {
  if (kind === "bandit") {
    const rig = buildRigFn({
      appearance: { skin: "#cfa074", hair: "#1f242c", hairStyle: "short", eyes: "#ef4444", shirt: "#374151", pants: "#1f2937" },
      name: "Road Bandit", sub: "Hostile", borderHex: "#fb7185"
    });
    rig.applyOutfit({ weapon: "iron_sword", body: "leather_scout_armor", head: "fur_hood", legs: "fur_boots" });
    return { root: rig.root, rig, legs: null, dispose: () => rig.dispose() };
  }

  const g = new THREE.Group();
  const legs = [];

  if (kind === "cow") {
    const bodyMat = getSolidMat("#f5f5f4");
    const spotMat = getSolidMat("#292524");
    addBox(g, bodyMat, 0.92, 0.84, 1.55, 0, 1.05, 0);
    addBox(g, spotMat, 0.96, 0.42, 0.55, 0, 1.15, -0.22);
    addBox(g, spotMat, 0.96, 0.35, 0.42, 0, 0.95,  0.42);
    addBox(g, bodyMat, 0.62, 0.58, 0.58, 0, 1.32, 0.96);
    addBox(g, getSolidMat("#d6b593"), 0.52, 0.28, 0.22, 0, 1.16, 1.28);
    addBox(g, getSolidMat("#111827"), 0.10, 0.10, 0.08, -0.22, 1.38, 1.26);
    addBox(g, getSolidMat("#111827"), 0.10, 0.10, 0.08,  0.22, 1.38, 1.26);
    addBox(g, getSolidMat("#d6d3d1"), 0.10, 0.22, 0.10, -0.34, 1.66, 0.92);
    addBox(g, getSolidMat("#d6d3d1"), 0.10, 0.22, 0.10,  0.34, 1.66, 0.92);
    for (const [lx, lz] of [[-0.28, 0.52], [0.28, 0.52], [-0.28, -0.52], [0.28, -0.52]]) {
      const piv = new THREE.Group(); piv.position.set(lx, 0.68, lz); g.add(piv);
      addBox(piv, spotMat, 0.24, 0.68, 0.24, 0, -0.34, 0);
      legs.push(piv);
    }
  } else if (kind === "chicken") {
    const wMat = getSolidMat("#f8fafc");
    addBox(g, wMat, 0.42, 0.36, 0.50, 0, 0.46, 0);
    addBox(g, wMat, 0.28, 0.34, 0.26, 0, 0.72, 0.24);
    addBox(g, getSolidMat("#f59e0b"), 0.18, 0.10, 0.18, 0, 0.70, 0.44);
    addBox(g, getSolidMat("#dc2626"), 0.10, 0.12, 0.14, 0, 0.60, 0.40);
    addBox(g, getSolidMat("#dc2626"), 0.08, 0.10, 0.18, 0, 0.92, 0.24);
    for (const lx of [-0.11, 0.11]) {
      const piv = new THREE.Group(); piv.position.set(lx, 0.28, 0); g.add(piv);
      addBox(piv, getSolidMat("#f59e0b"), 0.08, 0.28, 0.08, 0, -0.14, 0);
      legs.push(piv);
    }
  } else if (kind === "deer") {
    const fur = getSolidMat("#9a6337");
    const belly = getSolidMat("#e5d3b3");
    addBox(g, fur,   0.62, 0.64, 1.32, 0, 1.18, 0);
    addBox(g, belly, 0.32, 0.26, 0.22, 0, 1.24, -0.70);
    addBox(g, fur,   0.30, 0.68, 0.30, 0, 1.66, 0.58);
    addBox(g, fur,   0.38, 0.34, 0.52, 0, 2.02, 0.72);
    addBox(g, getSolidMat("#57534e"), 0.08, 0.44, 0.08, -0.20, 2.36, 0.64, 0, 0,  0.32);
    addBox(g, getSolidMat("#57534e"), 0.08, 0.44, 0.08,  0.20, 2.36, 0.64, 0, 0, -0.32);
    for (const [lx, lz] of [[-0.20, 0.48], [0.20, 0.48], [-0.20, -0.48], [0.20, -0.48]]) {
      const piv = new THREE.Group(); piv.position.set(lx, 0.90, lz); g.add(piv);
      addBox(piv, fur, 0.16, 0.90, 0.16, 0, -0.45, 0);
      legs.push(piv);
    }
  } else {
    // Minecraft-style Snow Wolf
    const wFur = getSolidMat("#cbd5e1");
    const wDark = getSolidMat("#64748b");
    addBox(g, wFur,  0.54, 0.52, 1.10, 0, 0.76, 0);
    addBox(g, wFur,  0.64, 0.58, 0.42, 0, 0.80, 0.38);
    addBox(g, wFur,  0.46, 0.44, 0.42, 0, 0.84, 0.78);
    addBox(g, wDark, 0.26, 0.20, 0.24, 0, 0.76, 1.06);
    addBox(g, wDark, 0.14, 0.18, 0.10, -0.16, 1.12, 0.74);
    addBox(g, wDark, 0.14, 0.18, 0.10,  0.16, 1.12, 0.74);
    addBox(g, wFur,  0.16, 0.16, 0.52, 0, 0.86, -0.75, -0.45, 0, 0);
    for (const [lx, lz] of [[-0.18, 0.36], [0.18, 0.36], [-0.18, -0.36], [0.18, -0.36]]) {
      const piv = new THREE.Group(); piv.position.set(lx, 0.54, lz); g.add(piv);
      addBox(piv, wFur, 0.16, 0.54, 0.16, 0, -0.27, 0);
      legs.push(piv);
    }
  }

  return { root: g, rig: null, legs, dispose() {} };
}
// ==================== CUSTOM PIXEL-ART CHARACTER SKIN GENERATOR ====================
const SKIN_MAT_CACHE = new Map();

function shadeHex(hex, factor) {
  const c = new THREE.Color(hex || "#e5b58d");
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function makeSkinBoxTex(size, drawFn) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  drawFn(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getHeadMaterialArray(app) {
  const key = `head|${app.skin}|${app.hair}|${app.hairStyle}|${app.eyes}`;
  if (SKIN_MAT_CACHE.has(key)) return SKIN_MAT_CACHE.get(key);

  const skinDark = shadeHex(app.skin, 0.86);
  const hairDark = shadeHex(app.hair, 0.78);
  const hairLit  = shadeHex(app.hair, 1.15);

  // Front face (+Z in Three.js BoxGeometry material index 4)
  const faceTex = makeSkinBoxTex(8, (g) => {
    g.fillStyle = app.skin;
    g.fillRect(0, 0, 8, 8);
    // Subtle cheek/nose shading
    g.fillStyle = skinDark;
    g.fillRect(3, 4, 2, 1);
    g.fillRect(2, 6, 4, 1);
    // Hairline fringe based on hairStyle
    g.fillStyle = app.hair;
    g.fillRect(0, 0, 8, 2);
    if (app.hairStyle === "hooded") {
      g.fillRect(0, 2, 3, 1);
      g.fillRect(5, 2, 3, 1);
      g.fillRect(0, 3, 1, 2);
    } else if (app.hairStyle === "long" || app.hairStyle === "braid") {
      g.fillRect(0, 2, 1, 6);
      g.fillRect(7, 2, 1, 6);
      g.fillRect(1, 2, 1, 1);
      g.fillRect(6, 2, 1, 1);
    } else {
      g.fillRect(0, 2, 1, 2);
      g.fillRect(7, 2, 1, 2);
    }
    g.fillStyle = hairLit;
    g.fillRect(2, 0, 4, 1);
    // Crisp Minecraft eyes
    g.fillStyle = "#f8fafc";
    g.fillRect(1, 4, 1, 1);
    g.fillRect(6, 4, 1, 1);
    g.fillStyle = app.eyes;
    g.fillRect(2, 4, 1, 1);
    g.fillRect(5, 4, 1, 1);
    // Eyebrows
    g.fillStyle = hairDark;
    g.fillRect(1, 3, 2, 1);
    g.fillRect(5, 3, 2, 1);
  });

  // Side of head (Right / Left)
  const sideTex = makeSkinBoxTex(8, (g) => {
    g.fillStyle = app.skin;
    g.fillRect(0, 0, 8, 8);
    g.fillStyle = app.hair;
    g.fillRect(0, 0, 8, 3);
    if (app.hairStyle === "long" || app.hairStyle === "braid") {
      g.fillRect(0, 3, 8, 5);
      g.fillStyle = hairDark;
      g.fillRect(2, 4, 1, 4);
      g.fillRect(5, 3, 1, 5);
    } else {
      g.fillRect(0, 3, 5, 3);
      g.fillStyle = hairDark;
      g.fillRect(1, 1, 6, 1);
    }
  });

  // Back & Top of head
  const backTex = makeSkinBoxTex(8, (g) => {
    g.fillStyle = app.hair;
    g.fillRect(0, 0, 8, 8);
    g.fillStyle = hairDark;
    g.fillRect(0, 6, 8, 2);
    g.fillRect(2, 1, 1, 5);
    g.fillRect(5, 2, 1, 4);
    if (app.hairStyle === "short") {
      g.fillStyle = app.skin;
      g.fillRect(1, 7, 6, 1);
    }
  });

  const topTex = makeSkinBoxTex(8, (g) => {
    g.fillStyle = app.hair;
    g.fillRect(0, 0, 8, 8);
    g.fillStyle = hairLit;
    g.fillRect(2, 2, 4, 4);
    g.fillStyle = hairDark;
    g.fillRect(0, 0, 8, 1);
    g.fillRect(0, 7, 8, 1);
  });

  const matSide = new THREE.MeshLambertMaterial({ map: sideTex });
  const matTop  = new THREE.MeshLambertMaterial({ map: topTex });
  const matBot  = getSolidMat(skinDark);
  const matFace = new THREE.MeshLambertMaterial({ map: faceTex });
  const matBack = new THREE.MeshLambertMaterial({ map: backTex });

  // Three.js BoxGeometry order: +X, -X, +Y, -Y, +Z (front), -Z (back)
  const arr = [matSide, matSide, matTop, matBot, matFace, matBack];
  SKIN_MAT_CACHE.set(key, arr);
  return arr;
}

function getTorsoMaterial(baseHex, armorId = null) {
  const key = `torso|${baseHex}|${armorId || "none"}`;
  if (SKIN_MAT_CACHE.has(key)) return SKIN_MAT_CACHE.get(key);

  const dark = shadeHex(baseHex, 0.72);
  const lit  = shadeHex(baseHex, 1.18);
  const isPlate = armorId === "iron_plate_armor";
  const isParka = armorId === "wolf_pelt_parka";
  const isLeather = armorId === "leather_scout_armor";

  const tex = makeSkinBoxTex(16, (g) => {
    g.fillStyle = baseHex;
    g.fillRect(0, 0, 16, 16);
    // Pixel weave / armor plate shading
    g.fillStyle = dark;
    g.fillRect(0, 0, 2, 16);
    g.fillRect(14, 0, 2, 16);
    g.fillRect(0, 14, 16, 2);

    if (isPlate) {
      g.fillStyle = "#e2e8f0";
      g.fillRect(3, 2, 10, 4);
      g.fillStyle = "#64748b";
      g.fillRect(2, 6, 12, 1);
      g.fillRect(7, 2, 2, 9);
      g.fillStyle = "#facc15";
      g.fillRect(6, 11, 4, 2);
    } else if (isParka) {
      g.fillStyle = "#f8fafc";
      g.fillRect(0, 0, 16, 3);
      g.fillRect(6, 3, 4, 13);
      g.fillRect(0, 13, 16, 3);
      g.fillStyle = "#78350f";
      g.fillRect(0, 10, 16, 2);
    } else if (isLeather) {
      g.fillStyle = "#451a03";
      g.fillRect(0, 11, 16, 2);
      g.fillRect(3, 1, 2, 10);
      g.fillRect(11, 1, 2, 10);
      g.fillStyle = "#eab308";
      g.fillRect(7, 11, 2, 2);
    } else {
      // Medieval tunic neckline + leather waist belt
      g.fillStyle = lit;
      g.fillRect(6, 0, 4, 3);
      g.fillStyle = "#3f2714";
      g.fillRect(0, 11, 16, 2);
      g.fillStyle = "#d4af6a";
      g.fillRect(7, 11, 2, 2);
    }
  });

  const mat = isPlate
    ? new THREE.MeshPhongMaterial({ map: tex, specular: 0xe2e8f0, shininess: 48 })
    : new THREE.MeshLambertMaterial({ map: tex });
  SKIN_MAT_CACHE.set(key, mat);
  return mat;
}

// ==================== MINECRAFT-STYLE VOXEL WEAPONS & TOOLS ====================
function buildVoxelWeaponProp(itemId) {
  const g = new THREE.Group();
  const def = ITEMS[itemId];
  if (!def) return g;

  if (itemId === "woodcutters_axe") {
    addBox(g, MAT_LOG_BARK, 0.08, 0.92, 0.08, 0, 0.36, 0);
    addBox(g, MAT_IRON,     0.38, 0.28, 0.09, 0.18, 0.72, 0);
    addBox(g, MAT_SILVER,   0.10, 0.32, 0.07, 0.36, 0.72, 0);
  } else if (itemId === "iron_pickaxe") {
    addBox(g, MAT_LOG_BARK, 0.08, 0.92, 0.08, 0, 0.36, 0);
    addBox(g, MAT_IRON,     0.78, 0.14, 0.10, 0, 0.80, 0);
    addBox(g, MAT_SILVER,   0.12, 0.18, 0.08, -0.40, 0.72, 0);
    addBox(g, MAT_SILVER,   0.12, 0.18, 0.08,  0.40, 0.72, 0);
  } else if (itemId === "hunters_bow") {
    addBox(g, MAT_OAK_PLANKS, 0.08, 0.72, 0.08, 0, 0.30, 0.14);
    addBox(g, MAT_OAK_PLANKS, 0.08, 0.28, 0.08, 0, 0.72, 0.04, -0.45, 0, 0);
    addBox(g, MAT_OAK_PLANKS, 0.08, 0.28, 0.08, 0, -0.12, 0.04, 0.45, 0, 0);
    addBox(g, getSolidMat("#f8fafc"), 0.025, 1.02, 0.025, 0, 0.30, -0.06);
  } else if (itemId === "steel_greatsword") {
    addBox(g, MAT_LOG_BARK, 0.08, 0.34, 0.08, 0, 0.06, 0);
    addBox(g, MAT_GOLD,     0.44, 0.10, 0.12, 0, 0.24, 0);
    addBox(g, MAT_SILVER,   0.16, 1.24, 0.06, 0, 0.90, 0);
    addBox(g, getSolidMat("#38bdf8"), 0.06, 0.96, 0.075, 0, 0.88, 0);
  } else {
    const len = itemId === "rusty_dagger" ? 0.56 : 0.98;
    addBox(g, MAT_LOG_BARK, 0.08, 0.24, 0.08, 0, 0.02, 0);
    addBox(g, MAT_IRON,     0.32, 0.08, 0.10, 0, 0.16, 0);
    addBox(g, MAT_SILVER,   0.12, len,  0.05, 0, 0.20 + len * 0.5, 0);
  }
  g.rotation.x = Math.PI * 0.38;
  return g;
}

// ==================== 2-JOINT MINECRAFT-STYLE ARTICULATED CHARACTER RIG ====================
// Each leg has 2 joints (Hip + Knee) and each arm has 2 joints (Shoulder + Elbow)!
function buildMinecraftCharacterRig({ appearance = DEFAULT_APPEARANCE, name = "", sub = "", borderHex = "#d4af6a" } = {}) {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const initSkin = getSolidMat(appearance.skin || DEFAULT_APPEARANCE.skin);

  // --- LEGS (2 JOINTS EACH: HIP -> THIGH -> KNEE -> SHIN/BOOT) ---
  const legL = new THREE.Group(); legL.position.set(-0.15, 0.80, 0); bodyPivot.add(legL);
  const thighL = addBox(legL, initSkin, 0.27, 0.42, 0.27, 0, -0.20, 0);
  const kneeL = new THREE.Group(); kneeL.position.set(0, -0.40, 0); legL.add(kneeL);
  const shinL = addBox(kneeL, initSkin, 0.26, 0.42, 0.26, 0, -0.20, 0);

  const legR = new THREE.Group(); legR.position.set( 0.15, 0.80, 0); bodyPivot.add(legR);
  const thighR = addBox(legR, initSkin, 0.27, 0.42, 0.27, 0, -0.20, 0);
  const kneeR = new THREE.Group(); kneeR.position.set(0, -0.40, 0); legR.add(kneeR);
  const shinR = addBox(kneeR, initSkin, 0.26, 0.42, 0.26, 0, -0.20, 0);

  // --- TORSO ---
  const torsoMesh = addBox(bodyPivot, initSkin, 0.58, 0.74, 0.32, 0, 1.17, 0);

  // --- ARMS (2 JOINTS EACH: SHOULDER -> UPPER ARM -> ELBOW -> FOREARM/HAND) ---
  const armL = new THREE.Group(); armL.position.set(-0.42, 1.50, 0); bodyPivot.add(armL);
  const upperArmL = addBox(armL, initSkin, 0.23, 0.38, 0.23, 0, -0.17, 0);
  const elbowL = new THREE.Group(); elbowL.position.set(0, -0.36, 0); armL.add(elbowL);
  const foreArmL = addBox(elbowL, initSkin, 0.21, 0.38, 0.21, 0, -0.17, 0);

  const armR = new THREE.Group(); armR.position.set( 0.42, 1.50, 0); bodyPivot.add(armR);
  const upperArmR = addBox(armR, initSkin, 0.23, 0.38, 0.23, 0, -0.17, 0);
  const elbowR = new THREE.Group(); elbowR.position.set(0, -0.36, 0); armR.add(elbowR);
  const foreArmR = addBox(elbowR, initSkin, 0.21, 0.38, 0.21, 0, -0.17, 0);

  const weaponHolder = new THREE.Group();
  weaponHolder.position.set(0, -0.34, 0.14);
  elbowR.add(weaponHolder);

  // --- BLOCKY HEAD + 3D HAIR ACCENTS + HEADGEAR ---
  const headGrp = new THREE.Group(); headGrp.position.set(0, 1.80, 0); bodyPivot.add(headGrp);
  const headMesh = addBox(headGrp, initSkin, 0.52, 0.52, 0.52, 0, 0, 0);
  const hairAccentHolder = new THREE.Group();
  headGrp.add(hairAccentHolder);
  const headGearHolder = new THREE.Group();
  headGrp.add(headGearHolder);

  let plate = null;
  if (name) {
    plate = createNameplateSprite(name, sub, borderHex);
    plate.sprite.position.set(0, 2.68, 0);
    root.add(plate.sprite);
  }

  let curAppearance = { ...DEFAULT_APPEARANCE, ...(appearance || {}) };
  let curEquip = { weapon: null, body: null, head: null, legs: null };
  let lastVisualSig = "";

  function rebuildVisuals() {
    const app = curAppearance;
    const eq = curEquip;
    const sig = JSON.stringify([app.skin, app.hair, app.hairStyle, app.eyes, app.shirt, app.pants, eq.weapon, eq.body, eq.head, eq.legs]);
    if (sig === lastVisualSig) return;
    lastVisualSig = sig;

    // 1. Head pixel-art face & hair
    headMesh.material = getHeadMaterialArray(app);

    // Extra 3D voxel hair details (long hair back, Nordic braid, fringe)
    hairAccentHolder.clear();
    const hairMat = getSolidMat(app.hair);
    if (!eq.head) {
      if (app.hairStyle === "long") {
        addBox(hairAccentHolder, hairMat, 0.54, 0.44, 0.14, 0, -0.22, -0.25);
      } else if (app.hairStyle === "braid") {
        addBox(hairAccentHolder, hairMat, 0.18, 0.52, 0.16, 0, -0.26, -0.26);
        addBox(hairAccentHolder, MAT_GOLD, 0.20, 0.08, 0.18, 0, -0.44, -0.26);
      } else if (app.hairStyle === "hooded") {
        addBox(hairAccentHolder, hairMat, 0.56, 0.14, 0.56, 0, 0.24, 0.03);
      }
    }

    // 2. Body garment / armor vs Wardrobe base shirt
    const bodyDef = eq.body ? ITEMS[eq.body] : null;
    const bodyHex = bodyDef ? (bodyDef.color || "#64748b") : (app.shirt || DEFAULT_APPEARANCE.shirt);
    const skinMat = getSolidMat(app.skin || DEFAULT_APPEARANCE.skin);

    torsoMesh.material = getTorsoMaterial(bodyHex, bodyDef?.id || null);
    const sleeveMat = bodyDef
      ? getSolidMat(bodyHex, bodyDef.id === "iron_plate_armor" ? 42 : 0)
      : getSolidMat(bodyHex);
    upperArmL.material = sleeveMat;
    upperArmR.material = sleeveMat;

    // Forearms show full sleeves for heavy armor/parka, or bare skin below elbow for light tunics!
    const longSleeves = Boolean(bodyDef && bodyDef.id !== "tattered_rags");
    foreArmL.material = longSleeves ? getSolidMat(shadeHex(bodyHex, 0.88), bodyDef?.id === "iron_plate_armor" ? 42 : 0) : skinMat;
    foreArmR.material = longSleeves ? getSolidMat(shadeHex(bodyHex, 0.88), bodyDef?.id === "iron_plate_armor" ? 42 : 0) : skinMat;

    // Slight chunky armor silhouette for plate & parka
    const bulky = bodyDef && (bodyDef.id === "iron_plate_armor" || bodyDef.id === "wolf_pelt_parka");
    torsoMesh.scale.set(bulky ? 0.64 : 0.58, 0.74, bulky ? 0.37 : 0.32);

    // 3. Legs & Boots (thighs use Wardrobe pants or greaves; shins show boots!)
    const legsDef = eq.legs ? ITEMS[eq.legs] : null;
    const pantsMat = getSolidMat(app.pants || DEFAULT_APPEARANCE.pants);
    const bootMat = legsDef
      ? getSolidMat(legsDef.color || "#78716c", legsDef.id === "iron_greaves" ? 45 : 0)
      : getSolidMat(shadeHex(app.pants || DEFAULT_APPEARANCE.pants, 0.72));
    thighL.material = legsDef?.id === "iron_greaves" ? bootMat : pantsMat;
    thighR.material = legsDef?.id === "iron_greaves" ? bootMat : pantsMat;
    shinL.material = bootMat;
    shinR.material = bootMat;

    // 4. Blocky Headgear (Fur Hood or Horned Nordic Iron Helm)
    headGearHolder.clear();
    const headDef = eq.head ? ITEMS[eq.head] : null;
    if (headDef) {
      if (headDef.id === "iron_helm") {
        addBox(headGearHolder, MAT_IRON, 0.58, 0.26, 0.58, 0, 0.18, 0);
        addBox(headGearHolder, MAT_IRON, 0.10, 0.24, 0.10, 0, 0.04, 0.29);
        addBox(headGearHolder, getSolidMat("#e7e5e4"), 0.14, 0.12, 0.10, -0.34, 0.22, 0.04);
        addBox(headGearHolder, getSolidMat("#e7e5e4"), 0.10, 0.22, 0.10, -0.40, 0.34, 0.04);
        addBox(headGearHolder, getSolidMat("#e7e5e4"), 0.14, 0.12, 0.10,  0.34, 0.22, 0.04);
        addBox(headGearHolder, getSolidMat("#e7e5e4"), 0.10, 0.22, 0.10,  0.40, 0.34, 0.04);
      } else {
        // Warm Fur-Lined Hood framing the face
        const hoodMat = getSolidMat(headDef.color || "#d6d3d1");
        addBox(headGearHolder, hoodMat, 0.60, 0.16, 0.60, 0, 0.24, -0.02);
        addBox(headGearHolder, hoodMat, 0.60, 0.58, 0.16, 0, 0.02, -0.26);
        addBox(headGearHolder, hoodMat, 0.12, 0.54, 0.56, -0.26, 0.02, -0.02);
        addBox(headGearHolder, hoodMat, 0.12, 0.54, 0.56,  0.26, 0.02, -0.02);
      }
    }

    // 5. Held Voxel Weapon / Tool
    weaponHolder.clear();
    if (eq.weapon && ITEMS[eq.weapon]) {
      weaponHolder.add(buildVoxelWeaponProp(eq.weapon));
    }
  }

  function applyAppearance(nextApp) {
    if (!nextApp) return;
    curAppearance = { ...DEFAULT_APPEARANCE, ...nextApp };
    rebuildVisuals();
  }

  function applyOutfit(nextEq) {
    if (!nextEq) return;
    curEquip = { weapon: nextEq.weapon || null, body: nextEq.body || null, head: nextEq.head || null, legs: nextEq.legs || null };
    rebuildVisuals();
  }

  rebuildVisuals();

  return {
    root, bodyPivot, headGrp,
    legL, kneeL, legR, kneeR,
    armL, elbowL, armR, elbowR,
    plate,
    applyAppearance,
    applyOutfit,
    dispose() { if (plate) plate.dispose(); }
  };
}

// ==================== MAIN EXPORTED 3D WORLD CONTROLLER ====================
export function createAcrossLandsWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.15, 1600);

  // Offscreen mini-renderer for live spinning Wardrobe character preview
  let wardRenderer = null;
  let wardScene = null;
  let wardCamera = null;
  let wardRig = null;

  function renderWardrobePreview(destCanvas, appearance, equip, yaw = 0.35) {
    if (!destCanvas) return;
    if (!wardRenderer) {
      wardRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      wardRenderer.setPixelRatio(1);
      wardRenderer.setSize(220, 280);
      wardScene = new THREE.Scene();
      wardScene.add(new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 1.45));
      const dl = new THREE.DirectionalLight(0xffffff, 1.35);
      dl.position.set(4, 7, 6);
      wardScene.add(dl);
      wardCamera = new THREE.PerspectiveCamera(36, 220 / 280, 0.1, 40);
      wardCamera.position.set(0, 1.25, 4.35);
      wardCamera.lookAt(0, 1.05, 0);
      wardRig = buildMinecraftCharacterRig({ appearance: appearance || DEFAULT_APPEARANCE });
      wardScene.add(wardRig.root);
    }

    wardRig.applyAppearance(appearance || DEFAULT_APPEARANCE);
    wardRig.applyOutfit(equip || {});
    wardRig.root.rotation.y = yaw;
    // Slight heroic natural pose using the 2-joint elbows & knees
    wardRig.armL.rotation.x = 0.08;
    wardRig.elbowL.rotation.x = -0.22;
    wardRig.armR.rotation.x = -0.14;
    wardRig.elbowR.rotation.x = -0.28;
    wardRig.legL.rotation.x = -0.05;
    wardRig.kneeL.rotation.x = 0.08;
    wardRig.legR.rotation.x = 0.05;
    wardRig.kneeR.rotation.x = 0.08;

    wardRenderer.render(wardScene, wardCamera);
    const ctx = destCanvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, destCanvas.width, destCanvas.height);
      ctx.drawImage(wardRenderer.domElement, 0, 0, destCanvas.width, destCanvas.height);
    }
  }

  // SCENE 1: SEAMLESS OPEN WORLD (ROUNDED TERRAIN + BLOCKY MINECRAFT WORLD)
  const worldScene = new THREE.Scene();
  const skyColor = new THREE.Color(0x7cb4dc);
  worldScene.background = skyColor.clone();
  worldScene.fog = new THREE.FogExp2(0x7cb4dc, 0.00145);

  const worldHemi = new THREE.HemisphereLight(0xe0f2fe, 0x3b4d3b, 1.05);
  const worldSun  = new THREE.DirectionalLight(0xfffbeb, 1.35);
  const worldMoon = new THREE.DirectionalLight(0x60a5fa, 0.0);
  worldSun.position.set(160, 260, 120);
  worldMoon.position.set(-160, 220, -120);
  worldScene.add(worldHemi, worldSun, worldMoon);

  // Classic Minecraft Square Sun & Moon across the 24-minute sky
  const sunOrb  = addBox(worldScene, new THREE.MeshBasicMaterial({ color: 0xfef08a }), 34, 34, 34, 0, 420, 0);
  const moonOrb = addBox(worldScene, new THREE.MeshBasicMaterial({ color: 0xdbeafe }), 26, 26, 26, 0, -420, 0);

  const terrainBuilt = buildSeamlessWorldTerrain();
  worldScene.add(terrainBuilt.group);

  // Static World Locations (Villages, Market Houses, Abandoned Manor, Mine & Cave)
  const locationVisuals = new Map();
  for (const loc of WORLD_LOCATIONS) {
    const built = buildVoxelHouseMesh(loc, loc.z < -120);
    worldScene.add(built.group);
    locationVisuals.set(loc.id, { loc, ...built });
  }

  // SCENE 2: INSTANCED INTERIORS (1 & 2 STORY HOUSES, MINES & CAVES)
  const interiorScene = new THREE.Scene();
  interiorScene.background = new THREE.Color(0x0b0e14);
  interiorScene.fog = new THREE.FogExp2(0x0b0e14, 0.012);
  interiorScene.add(new THREE.HemisphereLight(0xfde68a, 0x1c1917, 0.72));
  const intDirLight = new THREE.DirectionalLight(0xffedd5, 0.55);
  intDirLight.position.set(8, 14, 10);
  interiorScene.add(intDirLight);

  let activeInstanceId = "world";
  let activeInteriorDef = null;
  let interiorGroupObj = null;

  const treeMeshes = new Map();
  const cropMeshes = new Map();
  const animalEnts = new Map();
  const playerEnts = new Map();
  const npcEnts    = new Map();
  const buildEnts  = new Map();
  const oreEnts    = new Map();
  const fxList     = [];

  const camState = { yaw: 0, pitch: -0.18, firstPerson: false, dist: 6.4 };
  let curGameHour = 8.0;
  let mySmoothPos = { x: -48, y: getGroundHeight(-48, 68), z: 68 };

  const cNight  = new THREE.Color(0x091122);
  const cDawn   = new THREE.Color(0xc97b4b);
  const cDay    = new THREE.Color(0x78b2db);
  const cNorth  = new THREE.Color(0xa6c4d9);
  const cSkyTmp = new THREE.Color();

  function getActiveScene() {
    return activeInstanceId === "world" ? worldScene : interiorScene;
  }

  function clearDynamicInstanceEntities(sceneRef) {
    for (const ent of playerEnts.values()) { sceneRef.remove(ent.rig.root); ent.rig.dispose(); }
    playerEnts.clear();
    for (const ent of npcEnts.values()) { sceneRef.remove(ent.rig.root); ent.rig.dispose(); }
    npcEnts.clear();
    for (const ent of buildEnts.values()) { sceneRef.remove(ent.group); if (ent.plate) ent.plate.dispose(); }
    buildEnts.clear();
    for (const mesh of oreEnts.values()) sceneRef.remove(mesh);
    oreEnts.clear();
    for (const fx of fxList) { sceneRef.remove(fx.mesh); fx.mat.dispose(); }
    fxList.length = 0;
  }

  function initWorld(treesData = [], propertiesMap = {}) {
    for (const m of treeMeshes.values()) worldScene.remove(m);
    treeMeshes.clear();

    for (const tr of treesData) {
      const m = buildTreeMesh(tr.kind);
      m.position.set(tr.x, tr.y, tr.z);
      m.rotation.y = (((tr.x * 13 + tr.z * 7) & 3) * Math.PI) * 0.5;
      worldScene.add(m);
      treeMeshes.set(tr.id, m);
    }
    updateProperties(propertiesMap);
  }

  function updateProperties(propertiesMap = {}) {
    for (const [locId, vis] of locationVisuals.entries()) {
      if (vis.loc.ownership !== "market") continue;
      const p = propertiesMap[locId];
      const fl = vis.loc.floors || 1;
      if (p && p.ownerName) {
        const tag = p.mode === "rented" ? "Rented" : "Owned";
        vis.plate.update(vis.loc.name, `${tag} by ${p.ownerName} (${fl}F) [E]`, "#38bdf8");
      } else {
        vis.plate.update(vis.loc.name, `Buy ${vis.loc.buyPrice}g / Rent ${vis.loc.rentPrice}g (${fl}F) [E]`, "#4ade80");
      }
    }
  }

  function setInstance(nextId, instanceDef = null) {
    const targetId = nextId || "world";
    if (targetId === activeInstanceId && (targetId === "world" || activeInteriorDef?.id === instanceDef?.id)) {
      return;
    }

    const prevScene = getActiveScene();
    clearDynamicInstanceEntities(prevScene);

    if (interiorGroupObj) {
      interiorScene.remove(interiorGroupObj.group);
      interiorGroupObj = null;
    }

    activeInstanceId = targetId;
    activeInteriorDef = instanceDef;

    if (activeInstanceId !== "world" && instanceDef) {
      interiorGroupObj = buildInstancedInteriorGroup(instanceDef);
      interiorScene.add(interiorGroupObj.group);
      const isCavern = instanceDef.kind === "mine" || instanceDef.kind === "cave";
      interiorScene.background = new THREE.Color(isCavern ? 0x070a10 : 0x110d0a);
      interiorScene.fog.color.setHex(isCavern ? 0x070a10 : 0x110d0a);
    }
  }

  function syncFrame(frame, myId) {
    if (!frame || frame.instanceId !== activeInstanceId) return;
    if (typeof frame.gameHour === "number") curGameHour = frame.gameHour;

    const scene = getActiveScene();

    // 1. Sync Players (with custom Wardrobe skins + outfits!)
    const seenP = new Set();
    for (const p of (frame.players || [])) {
      seenP.add(p.id);
      let ent = playerEnts.get(p.id);
      if (!ent) {
        const isMe = p.id === myId;
        const rig = buildMinecraftCharacterRig({
          appearance: p.appearance || DEFAULT_APPEARANCE,
          name: isMe ? "" : p.name,
          sub: isMe ? "" : "Adventurer",
          borderHex: "#38bdf8"
        });
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw || 0;
        scene.add(rig.root);
        ent = {
          id: p.id, isMe, rig,
          curX: p.x, curY: p.y, curZ: p.z, curYaw: p.yaw || 0,
          tgtX: p.x, tgtY: p.y, tgtZ: p.z, tgtYaw: p.yaw || 0,
          walkPhase: 0, swingTimer: 0
        };
        playerEnts.set(p.id, ent);
        if (isMe) mySmoothPos = { x: p.x, y: p.y, z: p.z };
      } else {
        ent.tgtX = p.x; ent.tgtY = p.y; ent.tgtZ = p.z;
        ent.tgtYaw = p.yaw || 0;
      }
      if (p.appearance) ent.rig.applyAppearance(p.appearance);
      ent.rig.applyOutfit(p.equip || {});
      if (p.swing) ent.swingTimer = 0.28;
    }
    for (const [id, ent] of Array.from(playerEnts.entries())) {
      if (!seenP.has(id)) {
        scene.remove(ent.rig.root);
        ent.rig.dispose();
        playerEnts.delete(id);
      }
    }

    // 2. Sync Living Villagers / Companions (unique pixel skins + swappable outfits!)
    const seenN = new Set();
    for (const n of (frame.npcs || [])) {
      seenN.add(n.id);
      let ent = npcEnts.get(n.id);
      const bHex = n.recruitedBy === myId ? "#4ade80" : "#d4af6a";
      if (!ent) {
        const rig = buildMinecraftCharacterRig({
          appearance: n.appearance || DEFAULT_APPEARANCE,
          name: n.name,
          sub: n.activity || n.profLabel,
          borderHex: bHex
        });
        rig.root.position.set(n.x, n.y, n.z);
        rig.root.rotation.y = n.yaw || 0;
        scene.add(rig.root);
        ent = {
          id: n.id, rig,
          curX: n.x, curY: n.y, curZ: n.z, curYaw: n.yaw || 0,
          tgtX: n.x, tgtY: n.y, tgtZ: n.z, tgtYaw: n.yaw || 0,
          walkPhase: 0
        };
        npcEnts.set(n.id, ent);
      } else {
        ent.tgtX = n.x; ent.tgtY = n.y; ent.tgtZ = n.z;
        ent.tgtYaw = n.yaw || 0;
        if (ent.rig.plate) ent.rig.plate.update(n.name, n.activity || n.profLabel, bHex);
      }
      if (n.appearance) ent.rig.applyAppearance(n.appearance);
      ent.rig.applyOutfit(n.outfit || {});
    }
    for (const [id, ent] of Array.from(npcEnts.entries())) {
      if (!seenN.has(id)) {
        scene.remove(ent.rig.root);
        ent.rig.dispose();
        npcEnts.delete(id);
      }
    }

    // 3. Sync Player-Built Structures
    const seenB = new Set();
    for (const b of (frame.builds || [])) {
      seenB.add(b.id);
      if (!buildEnts.has(b.id)) {
        const built = buildPlayerStructureMesh(b);
        scene.add(built.group);
        buildEnts.set(b.id, built);
      }
    }
    for (const [id, ent] of Array.from(buildEnts.entries())) {
      if (!seenB.has(id)) {
        scene.remove(ent.group);
        if (ent.plate) ent.plate.dispose();
        buildEnts.delete(id);
      }
    }

    // 4. Sync Active Ore Veins
    const seenO = new Set();
    for (const o of (frame.ores || [])) {
      seenO.add(o.id);
      if (!oreEnts.has(o.id)) {
        const m = buildOreVeinMesh(o.kind);
        m.position.set(o.x, o.y, o.z);
        scene.add(m);
        oreEnts.set(o.id, m);
      }
    }
    for (const [id, m] of Array.from(oreEnts.entries())) {
      if (!seenO.has(id)) { scene.remove(m); oreEnts.delete(id); }
    }

    // 5. Open-World Only: Trees, Crops & Blocky Animals
    if (activeInstanceId === "world") {
      const felledSet = new Set(frame.felledTrees || []);
      for (const [tid, m] of treeMeshes.entries()) m.visible = !felledSet.has(tid);

      for (const cr of (frame.crops || [])) {
        let entry = cropMeshes.get(cr.id);
        if (!entry || entry.ready !== cr.ready) {
          if (entry) worldScene.remove(entry.mesh);
          const m = buildCropMesh(cr.ready);
          m.position.set(cr.x, cr.y, cr.z);
          worldScene.add(m);
          cropMeshes.set(cr.id, { mesh: m, ready: cr.ready });
        }
      }

      const seenA = new Set();
      for (const a of (frame.animals || [])) {
        seenA.add(a.id);
        let ent = animalEnts.get(a.id);
        if (!ent) {
          const built = buildBlockyAnimalMesh(a.kind, buildMinecraftCharacterRig);
          built.root.position.set(a.x, a.y, a.z);
          built.root.rotation.y = a.yaw || 0;
          worldScene.add(built.root);
          ent = {
            id: a.id, kind: a.kind, built,
            curX: a.x, curY: a.y, curZ: a.z, curYaw: a.yaw || 0,
            tgtX: a.x, tgtY: a.y, tgtZ: a.z, tgtYaw: a.yaw || 0,
            walkPhase: 0
          };
          animalEnts.set(a.id, ent);
        } else {
          ent.tgtX = a.x; ent.tgtY = a.y; ent.tgtZ = a.z;
          ent.tgtYaw = a.yaw || 0;
        }
      }
      for (const [id, ent] of Array.from(animalEnts.entries())) {
        if (!seenA.has(id)) {
          worldScene.remove(ent.built.root);
          ent.built.dispose();
          animalEnts.delete(id);
        }
      }
    }
  }

  function spawnFx(kind, x, y, z) {
    const scene = getActiveScene();
    const colHex = kind === "blood" ? 0xdc2626
      : kind === "spark" ? 0xfef08a
      : kind === "wood"  ? 0xb45309
      : kind === "arrow" ? 0x38bdf8
      : 0xe2e8f0;
    const count = kind === "blood" ? 6 : 5;
    for (let i = 0; i < count; i++) {
      if (fxList.length > 65) {
        const old = fxList.shift();
        scene.remove(old.mesh);
        old.mat.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.92 });
      const mesh = new THREE.Mesh(GEO_BOX, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.18);
      scene.add(mesh);
      fxList.push({
        mesh, mat,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 1.5 + Math.random() * 3.2,
        vz: (Math.random() - 0.5) * 4.5,
        age: 0,
        life: 0.42 + Math.random() * 0.22
      });
    }
  }

  function setCameraControl(yaw, pitch, firstPerson) {
    camState.yaw = yaw;
    camState.pitch = Math.max(-1.15, Math.min(1.05, pitch));
    camState.firstPerson = Boolean(firstPerson);
  }

  function updateDayNightAtmosphere(nowSec) {
    const sunPhase = ((curGameHour - 6.0) / 24.0) * Math.PI * 2;
    const elev = Math.sin(sunPhase);
    const horiz = Math.cos(sunPhase);

    const cx = mySmoothPos.x;
    const cz = mySmoothPos.z;
    sunOrb.position.set(cx + horiz * 540, elev * 480, cz - 140);
    moonOrb.position.set(cx - horiz * 540, -elev * 480, cz + 140);
    sunOrb.visible = elev > -0.18;
    moonOrb.visible = elev < 0.18;

    worldSun.position.set(cx + horiz * 220, Math.max(25, elev * 280), cz - 90);
    worldMoon.position.set(cx - horiz * 200, Math.max(30, -elev * 240), cz + 90);

    const dayAmt = Math.max(0, Math.min(1, (elev + 0.12) / 0.55));
    const twilight = Math.max(0, 1 - Math.abs(elev) / 0.34);
    const northBlend = Math.max(0, Math.min(1, (-40 - cz) / 240));

    cSkyTmp.copy(cNight).lerp(cDay, dayAmt);
    if (northBlend > 0.05 && dayAmt > 0.2) cSkyTmp.lerp(cNorth, northBlend * 0.42 * dayAmt);
    if (twilight > 0.02) cSkyTmp.lerp(cDawn, twilight * 0.58);

    worldScene.background.copy(cSkyTmp);
    worldScene.fog.color.copy(cSkyTmp);
    worldScene.fog.density = 0.00145 + northBlend * 0.00055 + (1 - dayAmt) * 0.00045;

    worldSun.intensity = 0.05 + dayAmt * 1.40;
    worldMoon.intensity = (1 - dayAmt) * 0.44;
    worldHemi.intensity = 0.34 + dayAmt * 0.80;

    MAT_WINDOW_GLOW.color.setHex(dayAmt < 0.35 ? 0xfff3b0 : 0x7c8aa0);

    TEX_WATER.offset.y = (nowSec * 0.09) % 1;
    TEX_WATER.offset.x = Math.sin(nowSec * 0.2) * 0.02;
    TEX_WATERFALL.offset.y = (nowSec * 0.95) % 1;
  }

  // Smooth 2-Joint Limb Kinematics (Hips + Knees, Shoulders + Elbows!)
  function animateTwoJointRig(ent, dt, isPlayer = false) {
    const lerpA = 1 - Math.exp(-13 * dt);
    const jump = Math.hypot(ent.tgtX - ent.curX, ent.tgtZ - ent.curZ);
    let speed = 0;

    if (jump > 22) {
      ent.curX = ent.tgtX; ent.curY = ent.tgtY; ent.curZ = ent.tgtZ;
    } else {
      const dx = ent.tgtX - ent.curX;
      const dz = ent.tgtZ - ent.curZ;
      speed = Math.hypot(dx, dz) / Math.max(0.01, dt);
      ent.curX += dx * lerpA;
      ent.curY += (ent.tgtY - ent.curY) * lerpA;
      ent.curZ += dz * lerpA;
    }
    ent.curYaw = wrapAngle(ent.curYaw + wrapAngle(ent.tgtYaw - ent.curYaw) * lerpA);

    ent.rig.root.position.set(ent.curX, ent.curY, ent.curZ);
    ent.rig.root.rotation.y = ent.curYaw;

    const r = ent.rig;
    const moving = speed > 0.35;

    if (moving) {
      ent.walkPhase += dt * Math.min(14, 5.8 + speed * 0.65);
      const ph = ent.walkPhase;
      const stride = Math.min(0.72, 0.46 + speed * 0.025);

      // Hip swing + natural backward knee bend when each leg lifts/trails!
      const sL = Math.sin(ph);
      const sR = -sL;
      r.legL.rotation.x = sL * stride;
      r.legR.rotation.x = sR * stride;
      r.kneeL.rotation.x = Math.max(0, -Math.cos(ph) * 0.72 + 0.14);
      r.kneeR.rotation.x = Math.max(0,  Math.cos(ph) * 0.72 + 0.14);

      // Opposite shoulder swing + forward elbow flexion!
      r.armL.rotation.x = sR * stride * 0.85;
      r.elbowL.rotation.x = -(0.18 + Math.max(0, sL) * 0.48);

      if (!isPlayer || (ent.swingTimer || 0) <= 0) {
        r.armR.rotation.x = sL * stride * 0.85;
        r.elbowR.rotation.x = -(0.18 + Math.max(0, sR) * 0.48);
      }

      // Subtle vertical walk bob
      r.bodyPivot.position.y = Math.abs(Math.cos(ph)) * 0.045;
    } else {
      r.legL.rotation.x *= 0.80;
      r.legR.rotation.x *= 0.80;
      r.kneeL.rotation.x *= 0.80;
      r.kneeR.rotation.x *= 0.80;
      r.armL.rotation.x *= 0.80;
      r.elbowL.rotation.x = r.elbowL.rotation.x * 0.80 - 0.12 * 0.20;
      if (!isPlayer || (ent.swingTimer || 0) <= 0) {
        r.armR.rotation.x *= 0.80;
        r.elbowR.rotation.x = r.elbowR.rotation.x * 0.80 - 0.14 * 0.20;
      }
      r.bodyPivot.position.y *= 0.80;
    }

    if (isPlayer && (ent.swingTimer || 0) > 0) {
      ent.swingTimer = Math.max(0, ent.swingTimer - dt);
      const p = 1 - (ent.swingTimer / 0.28);
      r.armR.rotation.x = -1.45 * Math.sin(p * Math.PI);
      r.elbowR.rotation.x = -0.85 * Math.sin(p * Math.PI);
    }
  }

  function render(nowMs, dt, myId) {
    const nowSec = nowMs * 0.001;
    const scene = getActiveScene();

    let myEnt = null;
    for (const ent of playerEnts.values()) {
      animateTwoJointRig(ent, dt, true);
      if (ent.id === myId) {
        myEnt = ent;
        mySmoothPos.x = ent.curX;
        mySmoothPos.y = ent.curY;
        mySmoothPos.z = ent.curZ;
        ent.rig.root.visible = !camState.firstPerson;
      }
    }

    for (const ent of npcEnts.values()) {
      animateTwoJointRig(ent, dt, false);
    }

    if (activeInstanceId === "world") {
      updateDayNightAtmosphere(nowSec);
      const lerpA = 1 - Math.exp(-10 * dt);
      for (const ent of animalEnts.values()) {
        if (ent.built.rig) {
          animateTwoJointRig({ ...ent, rig: ent.built.rig }, dt, false);
          ent.curX = ent.built.rig.root.position.x;
          ent.curY = ent.built.rig.root.position.y;
          ent.curZ = ent.built.rig.root.position.z;
          ent.curYaw = ent.built.rig.root.rotation.y;
          continue;
        }
        const dx = ent.tgtX - ent.curX, dz = ent.tgtZ - ent.curZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 25) {
          ent.curX = ent.tgtX; ent.curY = ent.tgtY; ent.curZ = ent.tgtZ;
        } else {
          ent.curX += dx * lerpA;
          ent.curY += (ent.tgtY - ent.curY) * lerpA;
          ent.curZ += dz * lerpA;
        }
        ent.curYaw = wrapAngle(ent.curYaw + wrapAngle(ent.tgtYaw - ent.curYaw) * lerpA);
        ent.built.root.position.set(ent.curX, ent.curY, ent.curZ);
        ent.built.root.rotation.y = ent.curYaw;
        if (ent.built.legs && ent.built.legs.length > 0) {
          if (dist > 0.04) {
            ent.walkPhase += dt * 9.0;
            const sw = Math.sin(ent.walkPhase) * 0.50;
            ent.built.legs.forEach((lg, idx) => { lg.rotation.x = idx % 2 === 0 ? sw : -sw; });
          } else {
            ent.built.legs.forEach((lg) => { lg.rotation.x *= 0.82; });
          }
        }
      }
    } else if (interiorGroupObj) {
      for (const fl of interiorGroupObj.flames) {
        const s = 0.88 + Math.sin(nowSec * 14 + fl.position.x) * 0.16;
        fl.scale.set(0.85 * s, 0.95 * (0.85 + Math.cos(nowSec * 17) * 0.20), 0.65 * s);
      }
    }

    for (const b of buildEnts.values()) {
      if (b.flame) {
        const s = 0.88 + Math.sin(nowSec * 15) * 0.16;
        b.flame.scale.set(s, 0.85 + Math.cos(nowSec * 18) * 0.22, s);
      }
    }

    for (let i = fxList.length - 1; i >= 0; i--) {
      const fx = fxList[i];
      fx.age += dt;
      if (fx.age >= fx.life) {
        scene.remove(fx.mesh);
        fx.mat.dispose();
        fxList.splice(i, 1);
      } else {
        fx.vy -= 9.5 * dt;
        fx.mesh.position.x += fx.vx * dt;
        fx.mesh.position.y += fx.vy * dt;
        fx.mesh.position.z += fx.vz * dt;
        fx.mat.opacity = Math.max(0, 1 - fx.age / fx.life);
      }
    }

    // Smooth 1st / 3rd Person Camera (using exact mesh-synced getGroundHeight!)
    const px = myEnt ? myEnt.curX : mySmoothPos.x;
    const py = myEnt ? myEnt.curY : mySmoothPos.y;
    const pz = myEnt ? myEnt.curZ : mySmoothPos.z;

    const cp = Math.cos(camState.pitch);
    const sp = Math.sin(camState.pitch);
    const fwdX = Math.sin(camState.yaw) * cp;
    const fwdY = sp;
    const fwdZ = Math.cos(camState.yaw) * cp;

    if (camState.firstPerson) {
      const eyeY = py + 1.76;
      camera.position.set(px, eyeY, pz);
      camera.lookAt(px + fwdX * 12, eyeY + fwdY * 12, pz + fwdZ * 12);
    } else {
      const dist = activeInstanceId === "world" ? camState.dist : Math.min(4.6, camState.dist);
      let cx = px - fwdX * dist;
      let cy = py + 2.05 - fwdY * dist;
      let cz = pz - fwdZ * dist;

      if (activeInstanceId === "world") {
        const groundY = getGroundHeight(cx, cz);
        if (cy < groundY + 0.78) cy = groundY + 0.78;
      } else if (activeInteriorDef?.interior) {
        const hw = (activeInteriorDef.interior.w || 18) * 0.5 - 0.65;
        const hd = (activeInteriorDef.interior.d || 15) * 0.5 - 0.65;
        const maxH = (activeInteriorDef.interior.floors >= 2 ? 8.1 : 4.3);
        cx = Math.max(-hw, Math.min(hw, cx));
        cz = Math.max(-hd, Math.min(hd, cz));
        cy = Math.max(0.75, Math.min(maxH, cy));
      }

      camera.position.set(cx, cy, cz);
      camera.lookAt(px + Math.sin(camState.yaw) * 2.4, py + 1.55 + sp * 2.2, pz + Math.cos(camState.yaw) * 2.4);
    }

    renderer.render(scene, camera);
  }

  function getMySmoothPos() {
    return mySmoothPos;
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    initWorld,
    updateProperties,
    setInstance,
    syncFrame,
    spawnFx,
    setCameraControl,
    render,
    getMySmoothPos,
    renderWardrobePreview,
    resize
  };
}
