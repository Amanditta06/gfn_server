// =========================================================================
// ac/clientWorld.js — ACROSS LANDS 3D Fantasy RPG Engine (Three.js)
// Seamless Organic Terrain (North Snow • South Grass • Rocky Peaks)
// Medieval Stone Roads • Lakes, River & Animated Waterfall
// Enterable 1 & 2-Story Houses (Matching Instanced Interiors) • Caves/Mines
// Living Villagers with Swappable Visible Outfits • Animals • 24h Day/Night
// =========================================================================

import * as THREE from "three";
import {
  AC_CONFIG,
  ITEMS,
  WORLD_LOCATIONS,
  WATER_FEATURES,
  sampleWorldTerrain,
  getRiverCenterX,
  fbm2D
} from "./catalog.js";

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Deterministic interior chest position shared with clientMain.js
export function getInteriorChestPos(locDef) {
  const w = locDef?.interior?.w || 18;
  const d = locDef?.interior?.d || 15;
  return { x: -w * 0.5 + 2.4, y: 0, z: d * 0.5 - 3.2 };
}

// ==================== PROCEDURAL MEDIEVAL TEXTURES ====================
function makeTex(size, drawFn, rx = 1, ry = 1) {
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

const TEX_TIMBER = makeTex(128, (g, s) => {
  g.fillStyle = "#5c3d24";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(25, 14, 6, 0.45)";
  g.lineWidth = 2;
  for (let y = 0; y < s; y += 16) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
  }
  g.fillStyle = "rgba(255, 224, 180, 0.06)";
  for (let i = 0; i < 40; i++) g.fillRect((i * 23) % s, (i * 19) % s, 18, 3);
}, 2, 2);

const TEX_STONE_WALL = makeTex(128, (g, s) => {
  g.fillStyle = "#5b626c";
  g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    const y = row * 32;
    const off = (row % 2) * 24;
    for (let x = -24; x < s; x += 48) {
      const shade = 78 + ((row * 17 + x * 13) & 31);
      g.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 9})`;
      g.fillRect(x + off + 2, y + 2, 44, 28);
    }
  }
}, 2, 2);

const TEX_WATER = makeTex(256, (g, s) => {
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
}, 14, 14);

const TEX_WATERFALL = makeTex(128, (g, s) => {
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, "#e0f2fe");
  grad.addColorStop(0.5, "#7dd3fc");
  grad.addColorStop(1, "#e0f2fe");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.fillStyle = "rgba(255, 255, 255, 0.45)";
  for (let i = 0; i < 24; i++) {
    g.fillRect((i * 19) % s, (i * 29) % s, 5, 34);
  }
}, 2, 2);

const TEX_PLANK_FLOOR = makeTex(128, (g, s) => {
  g.fillStyle = "#6c4a2d";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(30, 16, 6, 0.42)";
  g.lineWidth = 2;
  for (let x = 0; x < s; x += 22) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke();
  }
}, 4, 4);

// ==================== SHARED SMOOTH & SCULPTED GEOMETRIES ====================
const GEO_SPHERE = new THREE.SphereGeometry(1, 14, 10);
const GEO_CYL    = new THREE.CylinderGeometry(1, 1, 1, 12);
const GEO_CONE   = new THREE.ConeGeometry(1, 1, 12);
const GEO_CAPSULE = new THREE.CapsuleGeometry(0.45, 0.7, 6, 10);
const GEO_RING   = new THREE.RingGeometry(0.75, 1.0, 28);
GEO_RING.rotateX(-Math.PI * 0.5);

// Organic rounded rock / ore boulder
const GEO_BOULDER = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 0.82 + 0.34 * Math.sin(x * 3.1 + y * 2.7 + z * 3.9);
    pos.setXYZ(i, x * n, y * n * 0.82, z * n);
  }
  g.computeVertexNormals();
  return g;
})();

// Organic rounded foliage cluster for oaks
const GEO_OAK_CANOPY = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 0.86 + 0.26 * Math.cos(x * 2.8 - z * 3.2 + y * 2.1);
    pos.setXYZ(i, x * n, y * n * 0.85, z * n);
  }
  g.computeVertexNormals();
  return g;
})();

// Cached beveled block for rounded architectural timbers, roofs, walls & furniture
const BEVEL_CACHE = new Map();
function getBevelBox(w, h, d, r = 0.14, bevel = 0.08) {
  const key = `${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}_${r.toFixed(2)}_${bevel.toFixed(2)}`;
  let g = BEVEL_CACHE.get(key);
  if (g) return g;
  const hw = Math.max(0.05, w * 0.5 - bevel);
  const hd = Math.max(0.05, d * 0.5 - bevel);
  const rad = Math.min(r, hw * 0.8, hd * 0.8);

  const sh = new THREE.Shape();
  sh.moveTo(-hw + rad, -hd);
  sh.lineTo(hw - rad, -hd);
  sh.quadraticCurveTo(hw, -hd, hw, -hd + rad);
  sh.lineTo(hw, hd - rad);
  sh.quadraticCurveTo(hw, hd, hw - rad, hd);
  sh.lineTo(-hw + rad, hd);
  sh.quadraticCurveTo(-hw, hd, -hw, hd - rad);
  sh.lineTo(-hw, -hd + rad);
  sh.quadraticCurveTo(-hw, -hd, -hw + rad, -hd);

  g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(0.04, h - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4
  });
  g.rotateX(-Math.PI * 0.5);
  g.center();
  g.computeVertexNormals();
  BEVEL_CACHE.set(key, g);
  return g;
}

// Pitched medieval triangular gable roof geometry
const ROOF_CACHE = new Map();
function getGableRoofGeo(w, h, d) {
  const key = `${w.toFixed(1)}_${h.toFixed(1)}_${d.toFixed(1)}`;
  let g = ROOF_CACHE.get(key);
  if (g) return g;
  const sh = new THREE.Shape();
  sh.moveTo(-w * 0.5, 0);
  sh.lineTo(w * 0.5, 0);
  sh.lineTo(0, h);
  sh.closePath();
  g = new THREE.ExtrudeGeometry(sh, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 1
  });
  g.translate(0, 0, -d * 0.5);
  g.computeVertexNormals();
  ROOF_CACHE.set(key, g);
  return g;
}

// ==================== SHARED MATERIALS ====================
const MAT_TERRAIN     = new THREE.MeshLambertMaterial({ vertexColors: true });
const MAT_TIMBER      = new THREE.MeshLambertMaterial({ map: TEX_TIMBER });
const MAT_TIMBER_DARK = new THREE.MeshLambertMaterial({ map: TEX_TIMBER, color: "#6b5039" });
const MAT_STONE       = new THREE.MeshLambertMaterial({ map: TEX_STONE_WALL });
const MAT_STONE_DARK  = new THREE.MeshLambertMaterial({ map: TEX_STONE_WALL, color: "#4b525c" });
const MAT_PLANK_FLOOR = new THREE.MeshLambertMaterial({ map: TEX_PLANK_FLOOR });
const MAT_ROOF_SLATE  = new THREE.MeshLambertMaterial({ color: "#364152" });
const MAT_ROOF_SNOW   = new THREE.MeshLambertMaterial({ color: "#dbeafe" });
const MAT_ROOF_THATCH = new THREE.MeshLambertMaterial({ color: "#8c6d3f" });
const MAT_DOOR_OAK    = new THREE.MeshLambertMaterial({ color: "#4a2e16" });
const MAT_WINDOW_WARM = new THREE.MeshBasicMaterial({ color: "#fbbf24" });
const MAT_FIRE_GLOW   = new THREE.MeshBasicMaterial({ color: "#fb923c" });
const MAT_FIRE_CORE   = new THREE.MeshBasicMaterial({ color: "#fef08a" });
const MAT_IRON        = new THREE.MeshPhongMaterial({ color: "#94a3b8", specular: 0xe2e8f0, shininess: 48 });
const MAT_SILVER      = new THREE.MeshPhongMaterial({ color: "#e2e8f0", specular: 0xffffff, shininess: 85 });
const MAT_GOLD        = new THREE.MeshPhongMaterial({ color: "#eab308", specular: 0xfef08a, shininess: 70 });
const MAT_TRUNK       = new THREE.MeshLambertMaterial({ color: "#543822" });
const MAT_OAK_LEAF    = new THREE.MeshLambertMaterial({ color: "#2f6b35" });
const MAT_PINE_LEAF   = new THREE.MeshLambertMaterial({ color: "#1e4b3c" });
const MAT_SNOW_CAP    = new THREE.MeshLambertMaterial({ color: "#e2effa" });
const MAT_WHEAT_RIPE  = new THREE.MeshLambertMaterial({ color: "#eab308" });
const MAT_WHEAT_YOUNG = new THREE.MeshLambertMaterial({ color: "#4d7c0f" });
const MAT_FUR_CREAM   = new THREE.MeshLambertMaterial({ color: "#d6d3d1" });
const MAT_FUR_BROWN   = new THREE.MeshLambertMaterial({ color: "#7c4a26" });
const MAT_WATER       = new THREE.MeshPhongMaterial({ map: TEX_WATER, specular: 0xbae6fd, shininess: 65, transparent: true, opacity: 0.86 });
const MAT_WATERFALL   = new THREE.MeshBasicMaterial({ map: TEX_WATERFALL, transparent: true, opacity: 0.85, side: THREE.DoubleSide });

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
    g.fillStyle = "rgba(10, 12, 18, 0.82)";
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

// ==================== SEAMLESS ORGANIC TERRAIN MESH (NORTH SNOW • SOUTH GRASS • ROADS • WATER) ====================
function buildSeamlessWorldTerrain() {
  const group = new THREE.Group();
  const half = AC_CONFIG.arenaHalfSize;
  const full = half * 2;
  const segs = 170; // 10m grid spacing -> super smooth hills & zero lag

  const geo = new THREE.PlaneGeometry(full, full, segs, segs);
  geo.rotateX(-Math.PI * 0.5);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cGrassA = new THREE.Color("#3a6e38");
  const cGrassB = new THREE.Color("#4f8442");
  const cSnowA  = new THREE.Color("#dce8f2");
  const cSnowB  = new THREE.Color("#f1f5f9");
  const cRockA  = new THREE.Color("#525864");
  const cRockB  = new THREE.Color("#6b7280");
  const cRoad   = new THREE.Color("#857b6d");
  const cSand   = new THREE.Color("#8c7a5b");
  const tmpC    = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const sample = sampleWorldTerrain(x, z);
    pos.setY(i, sample.y);

    const n = fbm2D(x * 0.035, z * 0.035, 91);
    if (sample.onRoad) {
      tmpC.copy(cRoad).multiplyScalar(0.84 + n * 0.28);
    } else if (sample.isWater) {
      tmpC.copy(cSand).multiplyScalar(0.70 + n * 0.22);
    } else if (sample.isRock) {
      tmpC.copy(cRockA).lerp(cRockB, n);
      if (sample.snowFactor > 0.45 && sample.y > 26) {
        tmpC.lerp(cSnowB, (sample.snowFactor - 0.35) * 0.75);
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

  // North Mountain Lake (y = 16.5)
  const nl = WATER_FEATURES.northLake;
  const nLakeGeo = new THREE.CircleGeometry(nl.r + 4, 32);
  nLakeGeo.rotateX(-Math.PI * 0.5);
  addMesh(group, nLakeGeo, MAT_WATER, nl.x, nl.waterY, nl.z);

  // South Valley Lake (y = 0.0)
  const sl = WATER_FEATURES.southLake;
  const sLakeGeo = new THREE.CircleGeometry(sl.r + 6, 36);
  sLakeGeo.rotateX(-Math.PI * 0.5);
  addMesh(group, sLakeGeo, MAT_WATER, sl.x, sl.waterY, sl.z);

  // Winding River Ribbon following getRiverCenterX(z)
  const rPos = [], rUvs = [], rIdx = [];
  const rSteps = 75;
  for (let i = 0; i <= rSteps; i++) {
    const t = i / rSteps;
    const z = -378 + t * (485 - (-378));
    const cx = getRiverCenterX(z);
    const wy = z < -364 ? 6.5 : 0.0;
    const hw = 14.5;
    rPos.push(cx - hw, wy, z); rUvs.push(0, t * 24);
    rPos.push(cx + hw, wy, z); rUvs.push(1, t * 24);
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

  // Mountain Waterfall Cascade & Foam Pool
  const wf = WATER_FEATURES.waterfall;
  const wfGeo = new THREE.PlaneGeometry(wf.width, wf.topY - wf.bottomY + 3.5);
  const wfMesh = addMesh(group, wfGeo, MAT_WATERFALL, wf.x, (wf.topY + wf.bottomY) * 0.5, wf.z, 1, 1, 1, -0.35, 0, 0);
  addMesh(group, GEO_SPHERE, MAT_SNOW_CAP, wf.x, 0.3, wf.z + 5, 11, 1.4, 5.5);

  // Medieval Crossroads Signpost at (0, 0)
  const signPost = new THREE.Group();
  const st0 = sampleWorldTerrain(10, 10);
  signPost.position.set(10, st0.y, 10);
  addMesh(signPost, GEO_CYL, MAT_TIMBER_DARK, 0, 2.2, 0, 0.22, 4.4, 0.22);
  addMesh(signPost, getBevelBox(2.4, 0.45, 0.18, 0.05, 0.02), MAT_TIMBER, 0.8, 3.8, 0, 1, 1, 1, 0, 0.3, 0);
  addMesh(signPost, getBevelBox(2.4, 0.45, 0.18, 0.05, 0.02), MAT_TIMBER, -0.8, 3.2, 0, 1, 1, 1, 0, -0.4, 0);
  group.add(signPost);

  // Outdoor Village Crafting Stations (Frosthold Forge, Tailor Rack, Oakvale Carpentry Bench)
  const addOutdoorStation = (x, z, kind) => {
    const y = sampleWorldTerrain(x, z).y;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    if (kind === "forge") {
      addMesh(g, getBevelBox(2.8, 1.3, 2.2, 0.2, 0.1), MAT_STONE_DARK, 0, 0.65, 0);
      addMesh(g, GEO_SPHERE, MAT_FIRE_GLOW, 0, 1.35, 0, 0.75, 0.45, 0.65);
      addMesh(g, getBevelBox(1.5, 0.9, 0.8, 0.15, 0.08), MAT_IRON, 2.2, 0.45, 0.4);
    } else if (kind === "tailor") {
      addMesh(g, getBevelBox(2.4, 0.95, 1.2, 0.12, 0.06), MAT_TIMBER, 0, 0.48, 0);
      addMesh(g, getBevelBox(1.8, 0.18, 0.9, 0.06, 0.02), getSolidMat("#3b82f6"), 0, 1.02, 0);
    } else {
      addMesh(g, getBevelBox(3.0, 1.0, 1.3, 0.12, 0.06), MAT_TIMBER, 0, 0.5, 0);
      addMesh(g, GEO_CYL, MAT_TRUNK, -1.6, 0.45, 0.5, 0.42, 0.9, 0.42);
    }
    group.add(g);
  };
  addOutdoorStation(-66, -464, "forge");
  addOutdoorStation(-54, -482, "tailor");
  addOutdoorStation(84, 512, "carpentry");

  return { group, wfMesh };
}

// ==================== EXTERIOR HOUSES (1 & 2 FLOORS), MINES, CAVES & PLAYER BUILDS ====================
function buildExteriorLocationMesh(loc, isNorth) {
  const g = new THREE.Group();
  const baseTerrain = sampleWorldTerrain(loc.x, loc.z);
  g.position.set(loc.x, baseTerrain.y, loc.z);
  g.rotation.y = loc.rotY || 0;

  if (loc.kind === "mine" || loc.kind === "cave") {
    const isMine = loc.kind === "mine";
    // Rocky hillside mound framing cavern/mine tunnel mouth
    addMesh(g, GEO_BOULDER, MAT_STONE_DARK, 0, 3.6, -1.5, 7.6, 5.4, 6.2);
    addMesh(g, GEO_BOULDER, MAT_STONE, -5.2, 2.2, 1.4, 3.6, 3.2, 3.4);
    addMesh(g, GEO_BOULDER, MAT_STONE,  5.2, 2.2, 1.4, 3.6, 3.2, 3.4);
    // Dark tunnel archway
    addMesh(g, getBevelBox(3.6, 4.2, 2.2, 0.8, 0.1), getSolidMat("#090b10"), 0, 2.1, 3.4);
    if (isMine) {
      addMesh(g, getBevelBox(0.5, 4.6, 0.5, 0.08, 0.04), MAT_TIMBER_DARK, -2.0, 2.3, 4.4);
      addMesh(g, getBevelBox(0.5, 4.6, 0.5, 0.08, 0.04), MAT_TIMBER_DARK,  2.0, 2.3, 4.4);
      addMesh(g, getBevelBox(5.2, 0.55, 0.6, 0.08, 0.04), MAT_TIMBER_DARK, 0, 4.6, 4.4);
      addMesh(g, GEO_SPHERE, MAT_FIRE_GLOW, -2.0, 3.8, 4.9, 0.28, 0.35, 0.28);
      addMesh(g, GEO_SPHERE, MAT_FIRE_GLOW,  2.0, 3.8, 4.9, 0.28, 0.35, 0.28);
    }
    const plate = createNameplateSprite(loc.name, isMine ? "Ore Mine [E]" : "Cavern [E]", "#38bdf8");
    plate.sprite.position.set(0, 8.2, 2.5);
    g.add(plate.sprite);
    return { group: g, plate, windows: [] };
  }

  // 1-STORY OR 2-STORY MEDIEVAL HOUSE (exterior floors visually match interior!)
  const w = loc.w || 14;
  const d = loc.d || 12;
  const floors = loc.floors || 1;
  const isAbandoned = loc.kind === "abandoned";
  const wallMat = isAbandoned ? MAT_STONE_DARK : MAT_TIMBER;
  const roofMat = isNorth ? MAT_ROOF_SNOW : isAbandoned ? MAT_ROOF_SLATE : MAT_ROOF_THATCH;
  const windows = [];

  // Stone foundation plinth (sunk slightly below terrain so it NEVER floats on slopes)
  addMesh(g, getBevelBox(w + 0.8, 2.4, d + 0.8, 0.25, 0.12), MAT_STONE_DARK, 0, -0.3, 0);

  // Ground floor walls (y = 0.8 .. 4.8)
  addMesh(g, getBevelBox(w, 4.2, d, 0.2, 0.1), isAbandoned ? MAT_STONE_DARK : MAT_STONE, 0, 2.8, 0);

  let roofBaseY = 4.9;
  if (floors >= 2) {
    // Timber-framed overhanging second floor (clearly 2 stories from outside!)
    addMesh(g, getBevelBox(w + 0.6, 3.8, d + 0.6, 0.22, 0.10), wallMat, 0, 6.7, 0);
    // Horizontal decorative beam belt between 1st & 2nd floor
    addMesh(g, getBevelBox(w + 0.9, 0.38, d + 0.9, 0.1, 0.05), MAT_TIMBER_DARK, 0, 4.85, 0);
    roofBaseY = 8.6;
  }

  // Pitched medieval gable roof + stone chimney
  addMesh(g, getGableRoofGeo(w + 2.0, floors >= 2 ? 4.0 : 3.6, d + 1.8), roofMat, 0, roofBaseY, 0);
  addMesh(g, getBevelBox(1.5, floors >= 2 ? 5.2 : 4.2, 1.5, 0.15, 0.08), MAT_STONE, w * 0.28, roofBaseY + 2.0, -d * 0.24);

  // Front wooden door (+Z face) + doorstep
  addMesh(g, getBevelBox(2.2, 3.1, 0.36, 0.10, 0.04), MAT_DOOR_OAK, 0, 2.35, d * 0.5 + 0.05);
  addMesh(g, getBevelBox(2.9, 0.4, 1.5, 0.12, 0.05), MAT_STONE, 0, 0.95, d * 0.5 + 0.75);

  // Windows on ground floor (and 2nd floor if 2-story!)
  const addWin = (wx, wy, wz) => {
    const m = addMesh(g, getBevelBox(1.5, 1.5, 0.28, 0.12, 0.04), isAbandoned ? MAT_STONE : MAT_WINDOW_WARM, wx, wy, wz);
    if (!isAbandoned) windows.push(m);
  };
  addWin(-w * 0.30, 3.1, d * 0.5 + 0.06);
  addWin( w * 0.30, 3.1, d * 0.5 + 0.06);
  if (floors >= 2) {
    addWin(-w * 0.28, 6.8, d * 0.5 + 0.34);
    addWin( 0,        6.8, d * 0.5 + 0.34);
    addWin( w * 0.28, 6.8, d * 0.5 + 0.34);
  }

  const sub = loc.ownership === "market"
    ? `For Sale/Rent (${floors}F) [E]`
    : loc.ownership === "abandoned"
      ? `Abandoned (${floors}F) [E]`
      : `${loc.ownerFamily || "Residence"} (${floors}F) [E]`;
  const plate = createNameplateSprite(loc.name, sub, loc.ownership === "market" ? "#4ade80" : "#d4af6a");
  plate.sprite.position.set(0, roofBaseY + 5.2, 0);
  g.add(plate.sprite);

  return { group: g, plate, windows };
}

function buildPlayerStructureMesh(b) {
  const g = new THREE.Group();
  g.position.set(b.x, b.y, b.z);
  g.rotation.y = b.rotY || 0;
  let flame = null;

  if (b.kind === "campfire") {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      addMesh(g, GEO_BOULDER, MAT_STONE_DARK, Math.cos(a) * 0.85, 0.22, Math.sin(a) * 0.85, 0.34, 0.24, 0.34);
    }
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 0.26, 0, 0.15, 1.4, 0.15, 0, 0.4, Math.PI * 0.5);
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 0.28, 0, 0.15, 1.4, 0.15, 0, -0.5, Math.PI * 0.5);
    flame = new THREE.Group();
    addMesh(flame, GEO_CONE, MAT_FIRE_GLOW, 0, 0.72, 0, 0.48, 1.15, 0.48);
    addMesh(flame, GEO_CONE, MAT_FIRE_CORE, 0, 0.62, 0, 0.26, 0.75, 0.26);
    g.add(flame);
    const lt = new THREE.PointLight(0xf97316, 2.4, 16);
    lt.position.set(0, 1.2, 0);
    g.add(lt);
  } else if (b.kind === "tent") {
    addMesh(g, getGableRoofGeo(3.4, 2.3, 4.0), MAT_FUR_BROWN, 0, 0.05, 0);
    addMesh(g, getBevelBox(2.4, 0.16, 3.6, 0.1, 0.04), MAT_FUR_CREAM, 0, 0.10, 0);
  } else if (b.kind === "chest") {
    addMesh(g, getBevelBox(1.5, 0.95, 1.0, 0.12, 0.05), MAT_TIMBER_DARK, 0, 0.48, 0);
    addMesh(g, getBevelBox(1.54, 0.12, 1.04, 0.06, 0.02), MAT_IRON, 0, 0.62, 0);
    addMesh(g, getBevelBox(0.24, 0.28, 0.14, 0.04, 0.02), MAT_GOLD, 0, 0.56, 0.52);
  } else if (b.kind === "bed") {
    addMesh(g, getBevelBox(1.8, 0.52, 2.6, 0.12, 0.05), MAT_TIMBER, 0, 0.34, 0);
    addMesh(g, getBevelBox(1.6, 0.28, 2.2, 0.12, 0.04), MAT_FUR_CREAM, 0, 0.68, 0.1);
    addMesh(g, getBevelBox(1.4, 0.24, 0.55, 0.12, 0.04), getSolidMat("#e2e8f0"), 0, 0.82, -0.82);
  } else if (b.kind === "cabin") {
    // Cozy walk-in open-front timber chalet for chests & bed
    addMesh(g, getBevelBox(6.8, 0.5, 6.2, 0.15, 0.08), MAT_TIMBER_DARK, 0, 0.22, 0);
    addMesh(g, getBevelBox(6.6, 3.2, 0.45, 0.1, 0.05), MAT_TIMBER, 0, 1.9, -2.9);
    addMesh(g, getBevelBox(0.45, 3.2, 6.0, 0.1, 0.05), MAT_TIMBER, -3.1, 1.9, 0);
    addMesh(g, getBevelBox(0.45, 3.2, 6.0, 0.1, 0.05), MAT_TIMBER,  3.1, 1.9, 0);
    addMesh(g, getGableRoofGeo(7.8, 2.5, 7.0), MAT_ROOF_THATCH, 0, 3.55, 0);
    const plate = createNameplateSprite(b.name || "Timber Chalet", "Chalet Shelter", "#eab308");
    plate.sprite.position.set(0, 6.8, 0);
    g.add(plate.sprite);
    return { group: g, flame, plate };
  } else if (b.kind === "player_house_2f") {
    const built = buildExteriorLocationMesh({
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

// ==================== INSTANCED INTERIOR SCENE BUILDER (1 & 2 FLOORS / CAVES / MINES) ====================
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
  const wallMat  = isCavern ? MAT_STONE_DARK : intDef.theme === "abandoned_stone" ? MAT_STONE_DARK : MAT_TIMBER;

  // Ground floor
  const fGeo = new THREE.PlaneGeometry(w, d);
  fGeo.rotateX(-Math.PI * 0.5);
  addMesh(g, fGeo, floorMat, 0, 0, 0);

  // Ceiling
  const cGeo = new THREE.PlaneGeometry(w, d);
  cGeo.rotateX(Math.PI * 0.5);
  addMesh(g, cGeo, isCavern ? MAT_STONE_DARK : MAT_TIMBER_DARK, 0, wallH, 0);

  // 4 enclosing walls
  addMesh(g, getBevelBox(w + 0.6, wallH, 0.6, 0.1, 0.05), wallMat, 0, wallH * 0.5, -d * 0.5);
  addMesh(g, getBevelBox(w + 0.6, wallH, 0.6, 0.1, 0.05), wallMat, 0, wallH * 0.5,  d * 0.5);
  addMesh(g, getBevelBox(0.6, wallH, d + 0.6, 0.1, 0.05), wallMat, -w * 0.5, wallH * 0.5, 0);
  addMesh(g, getBevelBox(0.6, wallH, d + 0.6, 0.1, 0.05), wallMat,  w * 0.5, wallH * 0.5, 0);

  // Exit Door on South Wall (+Z)
  addMesh(g, getBevelBox(2.2, 3.2, 0.4, 0.1, 0.04), isCavern ? getSolidMat("#38bdf8") : MAT_DOOR_OAK, 0, 1.6, d * 0.5 - 0.25);

  // If 2-story house, build matching upper loft floor (y = 4.2) + railing!
  if (floors >= 2) {
    const stairs = (intDef.furniture || []).find((f) => f.kind === "stairs") || { x: 6.2, z: 3.0 };
    const loftMaxZ = stairs.z - 1.2;
    const loftMinZ = -d * 0.5 + 0.2;
    const loftD = Math.max(4, loftMaxZ - loftMinZ);
    const loftCz = (loftMaxZ + loftMinZ) * 0.5;
    addMesh(g, getBevelBox(w - 0.6, 0.36, loftD, 0.08, 0.04), MAT_TIMBER_DARK, 0, 4.02, loftCz);
    // Wooden railing along open mezzanine edge
    addMesh(g, getBevelBox(w - 4.8, 0.9, 0.18, 0.04, 0.02), MAT_TIMBER, -1.8, 4.65, loftMaxZ);
  }

  // Interior Furniture (Hearth, Beds, Tables, Anvils, Looms, Workbenches, Stairs)
  for (const fn of (intDef.furniture || [])) {
    if (fn.kind === "hearth") {
      addMesh(g, getBevelBox(3.4, 3.8, 1.4, 0.2, 0.08), MAT_STONE, fn.x, fn.y + 1.9, fn.z);
      const fl = addMesh(g, GEO_CONE, MAT_FIRE_GLOW, fn.x, fn.y + 0.85, fn.z + 0.45, 0.65, 1.25, 0.65);
      flames.push(fl);
      const lt = new THREE.PointLight(0xfb923c, 2.8, 22);
      lt.position.set(fn.x, fn.y + 1.8, fn.z + 1.2);
      g.add(lt);
    } else if (fn.kind === "bed") {
      addMesh(g, getBevelBox(1.8, 0.52, 2.6, 0.12, 0.05), MAT_TIMBER, fn.x, fn.y + 0.32, fn.z);
      addMesh(g, getBevelBox(1.6, 0.28, 2.2, 0.12, 0.04), getSolidMat("#991b1b"), fn.x, fn.y + 0.64, fn.z + 0.1);
      addMesh(g, getBevelBox(1.4, 0.24, 0.55, 0.10, 0.04), MAT_FUR_CREAM, fn.x, fn.y + 0.78, fn.z - 0.8);
    } else if (fn.kind === "table") {
      addMesh(g, getBevelBox(3.2, 0.24, 1.7, 0.12, 0.04), MAT_TIMBER, fn.x, fn.y + 1.05, fn.z);
      addMesh(g, GEO_CYL, MAT_TIMBER_DARK, fn.x - 1.2, fn.y + 0.52, fn.z - 0.55, 0.12, 1.0, 0.12);
      addMesh(g, GEO_CYL, MAT_TIMBER_DARK, fn.x + 1.2, fn.y + 0.52, fn.z - 0.55, 0.12, 1.0, 0.12);
      addMesh(g, GEO_CYL, MAT_TIMBER_DARK, fn.x - 1.2, fn.y + 0.52, fn.z + 0.55, 0.12, 1.0, 0.12);
      addMesh(g, GEO_CYL, MAT_TIMBER_DARK, fn.x + 1.2, fn.y + 0.52, fn.z + 0.55, 0.12, 1.0, 0.12);
    } else if (fn.kind === "anvil") {
      addMesh(g, getBevelBox(1.4, 0.9, 0.85, 0.15, 0.08), MAT_IRON, fn.x, fn.y + 0.45, fn.z);
      addMesh(g, getBevelBox(2.0, 0.32, 0.72, 0.10, 0.05), MAT_IRON, fn.x, fn.y + 1.0, fn.z);
    } else if (fn.kind === "loom" || fn.kind === "workbench") {
      addMesh(g, getBevelBox(2.6, 1.0, 1.2, 0.12, 0.06), MAT_TIMBER, fn.x, fn.y + 0.5, fn.z);
      if (fn.kind === "loom") {
        addMesh(g, getBevelBox(1.8, 1.8, 0.18, 0.06, 0.02), getSolidMat("#3b82f6"), fn.x, fn.y + 1.6, fn.z - 0.3);
      }
    } else if (fn.kind === "stairs") {
      // 9 climbing wooden steps rising from z+2.4 (y=0) to z-2.4 (y=4.2)
      for (let st = 0; st < 9; st++) {
        const frac = (st + 0.5) / 9;
        const sz = fn.z + 2.4 - frac * 4.8;
        const sy = frac * 4.2;
        addMesh(g, getBevelBox(2.6, 0.34, 0.65, 0.06, 0.02), MAT_TIMBER, fn.x, sy, sz);
      }
    }
  }

  // Interior Storage Chest (at deterministic position matching clientMain.js)
  const cp = getInteriorChestPos(locDef);
  addMesh(g, getBevelBox(1.6, 0.98, 1.05, 0.12, 0.05), MAT_TIMBER_DARK, cp.x, 0.49, cp.z);
  addMesh(g, getBevelBox(1.64, 0.12, 1.08, 0.06, 0.02), MAT_IRON, cp.x, 0.64, cp.z);
  addMesh(g, getBevelBox(0.24, 0.28, 0.14, 0.04, 0.02), MAT_GOLD, cp.x, 0.58, cp.z + 0.54);

  // Interior ambient lighting (warm hearth glow or crystal cave glow)
  if (isCavern) {
    for (const [cx, cz] of [[-8, -8], [8, -8], [0, 8]]) {
      addMesh(g, GEO_CONE, getSolidMat(intDef.theme === "cavern_crystal" ? "#38bdf8" : "#f59e0b"), cx, 1.1, cz, 0.45, 2.2, 0.45);
      const cl = new THREE.PointLight(intDef.theme === "cavern_crystal" ? 0x38bdf8 : 0xf59e0b, 1.8, 24);
      cl.position.set(cx, 2.6, cz);
      g.add(cl);
    }
  } else {
    const lamp = new THREE.PointLight(0xffedd5, 1.6, 30);
    lamp.position.set(0, wallH - 0.8, 0);
    g.add(lamp);
  }

  return { group: g, flames };
}

// ==================== HUMANOID RIG (PLAYERS & VILLAGERS WITH SWAPPABLE VISIBLE OUTFITS) ====================
function buildWeaponProp(itemId) {
  const g = new THREE.Group();
  const def = ITEMS[itemId];
  if (!def) return g;

  if (itemId === "woodcutters_axe") {
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 0.45, 0, 0.055, 1.25, 0.055);
    addMesh(g, getBevelBox(0.55, 0.36, 0.08, 0.06, 0.02), MAT_IRON, 0.22, 0.92, 0);
  } else if (itemId === "iron_pickaxe") {
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 0.45, 0, 0.055, 1.25, 0.055);
    addMesh(g, getBevelBox(0.95, 0.14, 0.12, 0.04, 0.02), MAT_IRON, 0, 1.0, 0, 1, 1, 1, 0, 0, 0.18);
  } else if (itemId === "hunters_bow") {
    addMesh(g, GEO_CYL, MAT_TIMBER, 0, 0.35, 0.18, 0.045, 1.35, 0.045, 0.2, 0, 0);
  } else if (itemId === "steel_greatsword") {
    addMesh(g, GEO_CYL, MAT_TIMBER_DARK, 0, 0.10, 0, 0.05, 0.45, 0.05);
    addMesh(g, getBevelBox(0.45, 0.10, 0.10, 0.03, 0.01), MAT_GOLD, 0, 0.34, 0);
    addMesh(g, getBevelBox(0.14, 1.55, 0.06, 0.04, 0.01), MAT_SILVER, 0, 1.15, 0);
  } else {
    const len = itemId === "rusty_dagger" ? 0.65 : 1.15;
    addMesh(g, GEO_CYL, MAT_TIMBER_DARK, 0, 0.05, 0, 0.045, 0.3, 0.045);
    addMesh(g, getBevelBox(0.32, 0.08, 0.08, 0.02, 0.01), MAT_IRON, 0, 0.22, 0);
    addMesh(g, getBevelBox(0.11, len, 0.05, 0.03, 0.01), MAT_IRON, 0, 0.25 + len * 0.5, 0);
  }
  g.rotation.x = Math.PI * 0.35;
  return g;
}

function buildHumanoidRig({ skin = "#e0ac69", hair = "#475569", name = "", sub = "", borderHex = "#d4af6a" } = {}) {
  const root = new THREE.Group();
  const skinMat = getSolidMat(skin);
  const hairMat = getSolidMat(hair);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Legs
  const legL = new THREE.Group(); legL.position.set(-0.20, 0.85, 0); bodyPivot.add(legL);
  const legR = new THREE.Group(); legR.position.set( 0.20, 0.85, 0); bodyPivot.add(legR);
  const legLMesh = addMesh(legL, GEO_CAPSULE, skinMat, 0, -0.42, 0, 0.36, 0.58, 0.36);
  const legRMesh = addMesh(legR, GEO_CAPSULE, skinMat, 0, -0.42, 0, 0.36, 0.58, 0.36);

  // Torso
  const torsoMesh = addMesh(bodyPivot, GEO_CAPSULE, skinMat, 0, 1.28, 0, 0.78, 0.68, 0.52);

  // Arms
  const armL = new THREE.Group(); armL.position.set(-0.48, 1.56, 0); bodyPivot.add(armL);
  const armR = new THREE.Group(); armR.position.set( 0.48, 1.56, 0); bodyPivot.add(armR);
  const armLMesh = addMesh(armL, GEO_CAPSULE, skinMat, 0, -0.34, 0, 0.28, 0.52, 0.28);
  const armRMesh = addMesh(armR, GEO_CAPSULE, skinMat, 0, -0.34, 0, 0.28, 0.52, 0.28);

  const weaponHolder = new THREE.Group();
  weaponHolder.position.set(0, -0.64, 0.14);
  armR.add(weaponHolder);

  // Head & Hair
  const headGrp = new THREE.Group(); headGrp.position.set(0, 1.88, 0); bodyPivot.add(headGrp);
  addMesh(headGrp, GEO_SPHERE, skinMat, 0, 0, 0, 0.29, 0.31, 0.29);
  const hairMesh = addMesh(headGrp, GEO_SPHERE, hairMat, 0, 0.08, -0.04, 0.31, 0.24, 0.31);
  const headGearHolder = new THREE.Group();
  headGrp.add(headGearHolder);

  let plate = null;
  if (name) {
    plate = createNameplateSprite(name, sub, borderHex);
    plate.sprite.position.set(0, 2.75, 0);
    root.add(plate.sprite);
  }

  let lastEquipSig = "";
  function applyOutfit(eq = {}) {
    const sig = `${eq.weapon || ""}|${eq.body || ""}|${eq.head || ""}|${eq.legs || ""}`;
    if (sig === lastEquipSig) return;
    lastEquipSig = sig;

    // Body garment / armor (if null, shows simple bare/undershirt skin!)
    const bodyDef = eq.body ? ITEMS[eq.body] : null;
    const bodyMat = bodyDef
      ? getSolidMat(bodyDef.color || "#64748b", bodyDef.id === "iron_plate_armor" ? 45 : 0)
      : getSolidMat("#d6b593");
    torsoMesh.material = bodyMat;
    armLMesh.material = bodyDef ? bodyMat : skinMat;
    armRMesh.material = bodyDef ? bodyMat : skinMat;
    torsoMesh.scale.set(
      bodyDef?.id === "iron_plate_armor" || bodyDef?.id === "wolf_pelt_parka" ? 0.90 : 0.76,
      0.68,
      bodyDef?.id === "wolf_pelt_parka" ? 0.62 : 0.52
    );

    // Legs / Boots
    const legsDef = eq.legs ? ITEMS[eq.legs] : null;
    const legsMat = legsDef
      ? getSolidMat(legsDef.color || "#78716c", legsDef.id === "iron_greaves" ? 45 : 0)
      : getSolidMat("#57534e");
    legLMesh.material = legsMat;
    legRMesh.material = legsMat;

    // Headgear (Fur Hood or Horned Nordic Iron Helm)
    headGearHolder.clear();
    const headDef = eq.head ? ITEMS[eq.head] : null;
    hairMesh.visible = !headDef;
    if (headDef) {
      if (headDef.id === "iron_helm") {
        addMesh(headGearHolder, GEO_SPHERE, MAT_IRON, 0, 0.06, 0, 0.34, 0.28, 0.34);
        addMesh(headGearHolder, GEO_CONE, MAT_FUR_CREAM, -0.32, 0.24, 0, 0.07, 0.32, 0.07, 0, 0,  0.65);
        addMesh(headGearHolder, GEO_CONE, MAT_FUR_CREAM,  0.32, 0.24, 0, 0.07, 0.32, 0.07, 0, 0, -0.65);
      } else {
        addMesh(headGearHolder, GEO_SPHERE, getSolidMat(headDef.color || "#d6d3d1"), 0, 0.05, -0.02, 0.35, 0.34, 0.35);
      }
    }

    // Held Weapon
    weaponHolder.clear();
    if (eq.weapon && ITEMS[eq.weapon]) {
      weaponHolder.add(buildWeaponProp(eq.weapon));
    }
  }

  return {
    root, legL, legR, armL, armR, plate, applyOutfit,
    dispose() { if (plate) plate.dispose(); }
  };
}

// ==================== TREES, ORES, CROPS & ANIMALS ====================
function buildTreeMesh(kind) {
  const g = new THREE.Group();
  if (kind === "pine") {
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 1.8, 0, 0.42, 3.6, 0.42);
    addMesh(g, GEO_CONE, MAT_PINE_LEAF, 0, 4.2, 0, 2.5, 4.2, 2.5);
    addMesh(g, GEO_CONE, MAT_PINE_LEAF, 0, 6.4, 0, 1.9, 3.5, 1.9);
    addMesh(g, GEO_CONE, MAT_SNOW_CAP,  0, 7.6, 0, 1.25, 2.2, 1.25);
  } else {
    addMesh(g, GEO_CYL, MAT_TRUNK, 0, 2.1, 0, 0.48, 4.2, 0.48);
    addMesh(g, GEO_OAK_CANOPY, MAT_OAK_LEAF, 0, 5.2, 0, 2.6, 2.3, 2.6);
    addMesh(g, GEO_OAK_CANOPY, MAT_OAK_LEAF, 1.3, 4.6, 0.8, 1.6, 1.4, 1.6);
    addMesh(g, GEO_OAK_CANOPY, MAT_OAK_LEAF, -1.2, 4.7, -0.7, 1.5, 1.4, 1.5);
  }
  return g;
}

function buildOreVeinMesh(kind) {
  const g = new THREE.Group();
  addMesh(g, GEO_BOULDER, MAT_STONE_DARK, 0, 0.85, 0, 1.55, 1.15, 1.45);
  const glintMat = kind === "silver" ? MAT_SILVER : kind === "iron" ? MAT_IRON : MAT_STONE;
  addMesh(g, GEO_BOULDER, glintMat,  0.55, 1.15,  0.42, 0.55, 0.48, 0.55);
  addMesh(g, GEO_BOULDER, glintMat, -0.48, 1.05, -0.35, 0.50, 0.42, 0.48);
  return g;
}

function buildAnimalMesh(kind) {
  if (kind === "bandit") {
    const rig = buildHumanoidRig({
      skin: "#d2996c", hair: "#1f2937", name: "Road Bandit", sub: "Hostile", borderHex: "#fb7185"
    });
    rig.applyOutfit({ weapon: "iron_sword", body: "leather_scout_armor", head: "fur_hood", legs: "fur_boots" });
    return { root: rig.root, rig, dispose: () => rig.dispose() };
  }

  const g = new THREE.Group();
  if (kind === "cow") {
    addMesh(g, GEO_CAPSULE, MAT_FUR_CREAM, 0, 1.15, 0, 1.0, 0.9, 1.25, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_SPHERE, getSolidMat("#1c1917"), 0.25, 1.28, -0.1, 0.45, 0.35, 0.55);
    addMesh(g, GEO_SPHERE, MAT_FUR_CREAM, 0, 1.35, 1.05, 0.38, 0.34, 0.42);
    for (const [lx, lz] of [[-0.36, -0.52], [0.36, -0.52], [-0.36, 0.52], [0.36, 0.52]]) {
      addMesh(g, GEO_CYL, MAT_FUR_CREAM, lx, 0.5, lz, 0.12, 1.0, 0.12);
    }
  } else if (kind === "chicken") {
    addMesh(g, GEO_SPHERE, MAT_FUR_CREAM, 0, 0.42, 0, 0.28, 0.24, 0.34);
    addMesh(g, GEO_SPHERE, MAT_FUR_CREAM, 0, 0.65, 0.24, 0.15, 0.15, 0.16);
    addMesh(g, GEO_CONE, getSolidMat("#f59e0b"), 0, 0.63, 0.40, 0.05, 0.14, 0.05, Math.PI * 0.5, 0, 0);
  } else if (kind === "deer") {
    addMesh(g, GEO_CAPSULE, MAT_FUR_BROWN, 0, 1.2, 0, 0.72, 0.85, 0.95, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_CYL, MAT_FUR_BROWN, 0, 1.62, 0.62, 0.16, 0.62, 0.16, 0.35, 0, 0);
    addMesh(g, GEO_SPHERE, MAT_FUR_BROWN, 0, 1.92, 0.82, 0.22, 0.20, 0.30);
    for (const [lx, lz] of [[-0.24, -0.45], [0.24, -0.45], [-0.24, 0.45], [0.24, 0.45]]) {
      addMesh(g, GEO_CYL, MAT_FUR_BROWN, lx, 0.55, lz, 0.075, 1.1, 0.075);
    }
  } else {
    // Snow Wolf
    const wMat = getSolidMat("#cbd5e1");
    addMesh(g, GEO_CAPSULE, wMat, 0, 0.78, 0, 0.62, 0.72, 0.82, Math.PI * 0.5, 0, 0);
    addMesh(g, GEO_SPHERE, wMat, 0, 0.92, 0.78, 0.25, 0.22, 0.32);
    for (const [lx, lz] of [[-0.22, -0.38], [0.22, -0.38], [-0.22, 0.38], [0.22, 0.38]]) {
      addMesh(g, GEO_CYL, wMat, lx, 0.38, lz, 0.08, 0.76, 0.08);
    }
  }
  return { root: g, rig: null, dispose() {} };
}
// ==================== WHEAT CROP CLUSTER BUILDER ====================
function buildCropMesh(ready = true) {
  const g = new THREE.Group();
  const mat = ready ? MAT_WHEAT_RIPE : MAT_WHEAT_YOUNG;
  const h = ready ? 1.15 : 0.42;
  const offsets = [[-0.45, -0.45], [0.45, -0.42], [0, 0], [-0.42, 0.45], [0.46, 0.42]];
  for (const [ox, oz] of offsets) {
    addMesh(g, GEO_CONE, mat, ox, h * 0.5, oz, 0.28, h, 0.28);
  }
  return g;
}

// ==================== MAIN EXPORTED 3D WORLD CONTROLLER ====================
export function createAcrossLandsWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.15, 1600);

  // SCENE 1: SEAMLESS OPEN WORLD (NORTH SNOW • SOUTH GRASS • ROADS • WATERFALL)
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

  // Visible Sun & Moon Orbs orbiting across the 24-minute sky
  const sunOrb  = addMesh(worldScene, GEO_SPHERE, new THREE.MeshBasicMaterial({ color: 0xfef08a }), 0, 400, 0, 18, 18, 18);
  const moonOrb = addMesh(worldScene, GEO_SPHERE, new THREE.MeshBasicMaterial({ color: 0xdbeafe }), 0, -400, 0, 13, 13, 13);

  const terrainBuilt = buildSeamlessWorldTerrain();
  worldScene.add(terrainBuilt.group);

  // Static World Locations (Villages, Market Houses, Abandoned Manor, Mine & Cave)
  const locationVisuals = new Map();
  for (const loc of WORLD_LOCATIONS) {
    const built = buildExteriorLocationMesh(loc, loc.z < -120);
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

  // Entity Maps (scoped cleanly to active scene / world)
  const treeMeshes   = new Map(); // world-only trees
  const cropMeshes   = new Map(); // world-only wheat crops
  const animalEnts   = new Map(); // world-only farm livestock, deer, wolves, bandits
  const playerEnts   = new Map(); // active instance players
  const npcEnts      = new Map(); // active instance NPCs
  const buildEnts    = new Map(); // active instance player-built structures
  const oreEnts      = new Map(); // active instance ore veins
  const fxList       = [];        // active instance short-lived particle bursts

  // Camera & Day/Night State
  const camState = {
    yaw: 0,
    pitch: -0.18,
    firstPerson: false,
    dist: 6.4
  };
  let curGameHour = 8.0;
  let mySmoothPos = { x: -48, y: 2.5, z: 68 };

  const cNight  = new THREE.Color(0x091122);
  const cDawn   = new THREE.Color(0xc97b4b);
  const cDay    = new THREE.Color(0x78b2db);
  const cNorth  = new THREE.Color(0xa6c4d9);
  const cSkyTmp = new THREE.Color();

  function getActiveScene() {
    return activeInstanceId === "world" ? worldScene : interiorScene;
  }

  function clearDynamicInstanceEntities(sceneRef) {
    for (const ent of playerEnts.values()) {
      sceneRef.remove(ent.rig.root);
      ent.rig.dispose();
    }
    playerEnts.clear();

    for (const ent of npcEnts.values()) {
      sceneRef.remove(ent.rig.root);
      ent.rig.dispose();
    }
    npcEnts.clear();

    for (const ent of buildEnts.values()) {
      sceneRef.remove(ent.group);
      if (ent.plate) ent.plate.dispose();
    }
    buildEnts.clear();

    for (const mesh of oreEnts.values()) {
      sceneRef.remove(mesh);
    }
    oreEnts.clear();

    for (const fx of fxList) {
      sceneRef.remove(fx.mesh);
      fx.mat.dispose();
    }
    fxList.length = 0;
  }

  // ==================== WORLD INITIALIZATION & PROPERTY LABELS ====================
  function initWorld(treesData = [], propertiesMap = {}) {
    for (const m of treeMeshes.values()) worldScene.remove(m);
    treeMeshes.clear();

    for (const tr of treesData) {
      const m = buildTreeMesh(tr.kind);
      m.position.set(tr.x, tr.y, tr.z);
      m.rotation.y = ((tr.x * 13 + tr.z * 7) % 628) * 0.01;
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

  // ==================== SWITCH BETWEEN SEAMLESS WORLD & INSTANCED INTERIOR ====================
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

  // ==================== SYNC SERVER WORLD FRAME (10 HZ) ====================
  function syncFrame(frame, myId) {
    if (!frame || frame.instanceId !== activeInstanceId) return;
    if (typeof frame.gameHour === "number") curGameHour = frame.gameHour;

    const scene = getActiveScene();

    // 1. Sync Players
    const seenP = new Set();
    for (const p of (frame.players || [])) {
      seenP.add(p.id);
      let ent = playerEnts.get(p.id);
      if (!ent) {
        const isMe = p.id === myId;
        const rig = buildHumanoidRig({
          skin: "#e8be92",
          hair: isMe ? "#27272a" : "#78350f",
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

    // 2. Sync Living Villagers / Companions (with live outfit updates!)
    const seenN = new Set();
    for (const n of (frame.npcs || [])) {
      seenN.add(n.id);
      let ent = npcEnts.get(n.id);
      const bHex = n.recruitedBy === myId ? "#4ade80" : "#d4af6a";
      if (!ent) {
        const rig = buildHumanoidRig({
          skin: n.skin || "#e0ac69",
          hair: n.hair || "#475569",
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
      ent.rig.applyOutfit(n.outfit || {});
    }
    for (const [id, ent] of Array.from(npcEnts.entries())) {
      if (!seenN.has(id)) {
        scene.remove(ent.rig.root);
        ent.rig.dispose();
        npcEnts.delete(id);
      }
    }

    // 3. Sync Player-Built Structures (Campfires, Tents, Chests, Beds, Chalets, 2-Story Houses)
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

    // 4. Sync Active Ore Veins (World cliffs OR Instanced Mine/Cave)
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
      if (!seenO.has(id)) {
        scene.remove(m);
        oreEnts.delete(id);
      }
    }

    // 5. Open-World Only: Felled Trees, Wheat Crops & Animals/Wildlife
    if (activeInstanceId === "world") {
      const felledSet = new Set(frame.felledTrees || []);
      for (const [tid, m] of treeMeshes.entries()) {
        m.visible = !felledSet.has(tid);
      }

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
          const built = buildAnimalMesh(a.kind);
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

  // ==================== COMBAT & GATHERING FX PARTICLES ====================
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
      const mesh = new THREE.Mesh(GEO_SPHERE, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.16);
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
    // 06:00 sunrise -> 12:00 zenith -> 18:00 sunset -> 00:00 midnight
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
    if (northBlend > 0.05 && dayAmt > 0.2) {
      cSkyTmp.lerp(cNorth, northBlend * 0.42 * dayAmt);
    }
    if (twilight > 0.02) {
      cSkyTmp.lerp(cDawn, twilight * 0.58);
    }

    worldScene.background.copy(cSkyTmp);
    worldScene.fog.color.copy(cSkyTmp);
    worldScene.fog.density = 0.00125 + northBlend * 0.00055 + (1 - dayAmt) * 0.00045;

    worldSun.intensity = 0.05 + dayAmt * 1.40;
    worldMoon.intensity = (1 - dayAmt) * 0.44;
    worldHemi.intensity = 0.34 + dayAmt * 0.80;

    // Warm village windows glow amber at dusk & night
    MAT_WINDOW_WARM.color.setHex(dayAmt < 0.35 ? 0xfbbf24 : 0x64748b);

    // Animate river, lake & waterfall flow
    TEX_WATER.offset.y = (nowSec * 0.09) % 1;
    TEX_WATER.offset.x = Math.sin(nowSec * 0.2) * 0.02;
    TEX_WATERFALL.offset.y = (nowSec * 0.95) % 1;
  }

  function animateRigMotion(ent, dt, isPlayer = false) {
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

    const moving = speed > 0.35;
    if (moving) {
      ent.walkPhase += dt * Math.min(14, 5.5 + speed * 0.7);
      const sw = Math.sin(ent.walkPhase) * 0.58;
      ent.rig.legL.rotation.x =  sw;
      ent.rig.legR.rotation.x = -sw;
      ent.rig.armL.rotation.x = -sw * 0.7;
      if (!isPlayer || (ent.swingTimer || 0) <= 0) {
        ent.rig.armR.rotation.x = sw * 0.7;
      }
    } else {
      ent.rig.legL.rotation.x *= 0.82;
      ent.rig.legR.rotation.x *= 0.82;
      ent.rig.armL.rotation.x *= 0.82;
      if (!isPlayer || (ent.swingTimer || 0) <= 0) {
        ent.rig.armR.rotation.x *= 0.82;
      }
    }

    if (isPlayer && (ent.swingTimer || 0) > 0) {
      ent.swingTimer = Math.max(0, ent.swingTimer - dt);
      const p = 1 - (ent.swingTimer / 0.28);
      ent.rig.armR.rotation.x = -1.65 * Math.sin(p * Math.PI);
    }
  }

  // ==================== MAIN FRAME RENDER LOOP ====================
  function render(nowMs, dt, myId) {
    const nowSec = nowMs * 0.001;
    const scene = getActiveScene();

    // 1. Interpolate Players & Own Avatar
    let myEnt = null;
    for (const ent of playerEnts.values()) {
      animateRigMotion(ent, dt, true);
      if (ent.id === myId) {
        myEnt = ent;
        mySmoothPos.x = ent.curX;
        mySmoothPos.y = ent.curY;
        mySmoothPos.z = ent.curZ;
        ent.rig.root.visible = !camState.firstPerson;
      }
    }

    // 2. Interpolate Living Villagers
    for (const ent of npcEnts.values()) {
      animateRigMotion(ent, dt, false);
    }

    // 3. Interpolate World Animals & Flicker Campfire/Hearth Flames
    if (activeInstanceId === "world") {
      updateDayNightAtmosphere(nowSec);
      const lerpA = 1 - Math.exp(-10 * dt);
      for (const ent of animalEnts.values()) {
        const dx = ent.tgtX - ent.curX, dz = ent.tgtZ - ent.curZ;
        if (Math.hypot(dx, dz) > 25) {
          ent.curX = ent.tgtX; ent.curY = ent.tgtY; ent.curZ = ent.tgtZ;
        } else {
          ent.curX += dx * lerpA;
          ent.curY += (ent.tgtY - ent.curY) * lerpA;
          ent.curZ += dz * lerpA;
        }
        ent.curYaw = wrapAngle(ent.curYaw + wrapAngle(ent.tgtYaw - ent.curYaw) * lerpA);
        ent.built.root.position.set(ent.curX, ent.curY, ent.curZ);
        ent.built.root.rotation.y = ent.curYaw;
        if (ent.built.rig) {
          ent.walkPhase += dt * (Math.hypot(dx, dz) > 0.05 ? 7.5 : 0);
          const sw = Math.sin(ent.walkPhase) * 0.45;
          ent.built.rig.legL.rotation.x = sw;
          ent.built.rig.legR.rotation.x = -sw;
        }
      }
    } else if (interiorGroupObj) {
      for (const fl of interiorGroupObj.flames) {
        const s = 0.90 + Math.sin(nowSec * 14 + fl.position.x) * 0.14;
        fl.scale.set(0.65 * s, 1.25 * (0.88 + Math.cos(nowSec * 17) * 0.18), 0.65 * s);
      }
    }

    for (const b of buildEnts.values()) {
      if (b.flame) {
        const s = 0.90 + Math.sin(nowSec * 15) * 0.15;
        b.flame.scale.set(s, 0.85 + Math.cos(nowSec * 18) * 0.22, s);
      }
    }

    // 4. Step Combat & Mining FX Particles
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

    // 5. Smooth Skyrim-Style 1st / 3rd Person Camera (Wall & Terrain Clamped)
    const px = myEnt ? myEnt.curX : mySmoothPos.x;
    const py = myEnt ? myEnt.curY : mySmoothPos.y;
    const pz = myEnt ? myEnt.curZ : mySmoothPos.z;

    const cp = Math.cos(camState.pitch);
    const sp = Math.sin(camState.pitch);
    const fwdX = Math.sin(camState.yaw) * cp;
    const fwdY = sp;
    const fwdZ = Math.cos(camState.yaw) * cp;

    if (camState.firstPerson) {
      const eyeY = py + 1.72;
      camera.position.set(px, eyeY, pz);
      camera.lookAt(px + fwdX * 12, eyeY + fwdY * 12, pz + fwdZ * 12);
    } else {
      const dist = activeInstanceId === "world" ? camState.dist : Math.min(4.6, camState.dist);
      let cx = px - fwdX * dist;
      let cy = py + 2.05 - fwdY * dist;
      let cz = pz - fwdZ * dist;

      if (activeInstanceId === "world") {
        const groundY = sampleWorldTerrain(cx, cz).y;
        if (cy < groundY + 0.75) cy = groundY + 0.75;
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
    resize
  };
}
