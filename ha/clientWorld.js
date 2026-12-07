// =========================================================================
// ha/clientWorld.js — HEAVY AIR 3D Engine (Three.js • Zero-Lag Blocky Style)
// Full 3D Airfield Hangar • Hover 3D Tech-Tree Miniatures • 10 WWII Maps
// 4 Destructible Bases per Team • Twin & 4-Engine Heavy Bombers with Turrets
// Ballistic Bomb Sight (Ground Circle + X) • Zero-GC Pools (Part 1/2)
// =========================================================================

import * as THREE from "three";
import {
  HA_CONFIG,
  TEAM_BASES,
  AIRCRAFT,
  getMapDef,
  getRunwayAt,
  noise2D,
  sampleRoadMask,
  sampleTerrainHeight,
  sampleSurfaceHeight,
  isWaterAt,
  computeBombImpactPoint
} from "./catalog.js";

const GEO_BOX = new THREE.BoxGeometry(1, 1, 1);

const SOLID_MAT_CACHE = new Map();
function getSolidMat(hex, shininess = 0) {
  const key = `${hex}_${shininess}`;
  let m = SOLID_MAT_CACHE.get(key);
  if (!m) {
    m = shininess > 0
      ? new THREE.MeshPhongMaterial({ color: hex, specular: 0x94a3b8, shininess })
      : new THREE.MeshLambertMaterial({ color: hex });
    SOLID_MAT_CACHE.set(key, m);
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

// ==================== PROCEDURAL RUNWAY, HANGAR FLOOR & BLOCKY MATERIALS ====================
function makeRunwayTex(teamColorHex) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 512;
  const g = c.getContext("2d");

  g.fillStyle = "#333942";
  g.fillRect(0, 0, 128, 512);

  for (let i = 0; i < 650; i++) {
    const shade = 44 + (i * 19) % 24;
    g.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
    g.fillRect((i * 37) % 128, (i * 73) % 512, 3, 5);
  }

  g.fillStyle = "#cbd5e1";
  g.fillRect(6, 0, 4, 512);
  g.fillRect(118, 0, 4, 512);

  g.fillStyle = "#f8fafc";
  for (let y = 38; y < 474; y += 36) g.fillRect(61, y, 6, 20);

  for (let x = 16; x <= 104; x += 14) {
    g.fillRect(x, 12, 8, 22);
    g.fillRect(x, 478, 8, 22);
  }

  g.fillStyle = teamColorHex;
  g.fillRect(12, 40, 104, 8);
  g.fillRect(12, 464, 104, 8);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHangarFloorTex() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d");

  g.fillStyle = "#2b323c";
  g.fillRect(0, 0, 256, 256);

  // Concrete slab grid + subtle oil stains
  g.strokeStyle = "rgba(15, 23, 42, 0.55)";
  g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  for (let i = 0; i < 480; i++) {
    const shade = 36 + (i * 13) % 18;
    g.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
    g.fillRect((i * 53) % 256, (i * 97) % 256, 3, 3);
  }

  // Yellow safety bay circle & parking guide lines
  g.strokeStyle = "rgba(245, 158, 11, 0.65)";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(128, 128, 88, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = "rgba(245, 158, 11, 0.55)";
  g.fillRect(125, 16, 6, 42);
  g.fillRect(125, 198, 6, 42);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAT_RUNWAY_BLUE = new THREE.MeshLambertMaterial({
  map: makeRunwayTex("#3b82f6"),
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2
});
const MAT_RUNWAY_RED = new THREE.MeshLambertMaterial({
  map: makeRunwayTex("#ef4444"),
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2
});

const MAT_HANGAR_WALL = getSolidMat("#525b68");
const MAT_HANGAR_ROOF = getSolidMat("#333d4b");
const MAT_HANGAR_BEAM = getSolidMat("#242c37", 25);
const MAT_GLASS = new THREE.MeshPhongMaterial({
  color: "#7dd3fc",
  specular: 0xffffff,
  shininess: 95,
  transparent: true,
  opacity: 0.78,
  depthWrite: true
});
const MAT_DARK_STEEL = getSolidMat("#1e293b", 40);
const MAT_RADIATOR   = getSolidMat("#0b0f17");
const MAT_EXHAUST    = getSolidMat("#451a03");
const MAT_TIRE       = getSolidMat("#111827");
const MAT_PROP_BLADE = getSolidMat("#292524");
const MAT_PROP_TIP   = getSolidMat("#facc15");
const MAT_GUN_BARREL = getSolidMat("#0f172a", 50);
const MAT_WHITE      = getSolidMat("#f1f5f9");
const MAT_BLACK      = getSolidMat("#0f172a");
const MAT_CRIMSON    = getSolidMat("#b91c1c");
const MAT_YELLOW     = getSolidMat("#eab308");
const MAT_RAF_BLUE   = getSolidMat("#1d4ed8");
const MAT_ROC_BLUE   = getSolidMat("#1e40af");
const MAT_WOOD       = getSolidMat("#5c3d24");
const MAT_CRATE      = getSolidMat("#7c5a38");
const MAT_DRUM_RED   = getSolidMat("#991b1b");
const MAT_DRUM_OLIVE = getSolidMat("#4d5d3b");
const MAT_RUINS      = getSolidMat("#1f242c");
const MAT_SCORCH     = getSolidMat("#14171c");
const MAT_CLOUD      = new THREE.MeshLambertMaterial({ color: "#f8fafc", transparent: true, opacity: 0.90 });
const MAT_CHUTE      = getSolidMat("#f8fafc");
const MAT_CHUTE_TRIM = getSolidMat("#f97316");
const MAT_CHUTE_CORD = getSolidMat("#cbd5e1");

// ==================== PROCEDURAL 512x512 MULTI-BIOME MAP TEXTURE ====================
function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }
function lerpRgb(out, r1, g1, b1, r2, g2, b2, t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = r1 + (r2 - r1) * c;
  out[1] = g1 + (g2 - g1) * c;
  out[2] = b1 + (b2 - b1) * c;
}

function plotHash(ix, iz, seed) {
  const n = Math.sin(ix * 73.17 + iz * 191.31 + seed * 13.7) * 43758.5453;
  return n - Math.floor(n);
}

function generateMapSurfaceTexture(mapId) {
  const m = getMapDef(mapId);
  const res = 512;
  const half = HA_CONFIG.mapHalfSize;
  const full = half * 2;
  const seed = m.seed || 11.3;

  const canvas = document.createElement("canvas");
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(res, res);
  const data = img.data;
  const rgb = [0, 0, 0];

  const hasWater = m.waterLevel !== null && m.waterLevel !== undefined;
  const wl = hasWater ? m.waterLevel : -99;

  for (let py = 0; py < res; py++) {
    const wz = -half + ((py + 0.5) / res) * full;

    for (let px = 0; px < res; px++) {
      const wx = -half + ((px + 0.5) / res) * full;
      const h = sampleTerrainHeight(wx, wz, mapId);
      const nMicro = noise2D(wx * 0.0085 + seed, wz * 0.0085 - seed);
      const nPatch = noise2D(wx * 0.0022 - seed, wz * 0.0022 + seed);
      const road = sampleRoadMask(wx, wz, mapId);

      if (m.biome === "fields") {
        const rx = wx * 0.92 + wz * 0.39;
        const rz = -wx * 0.39 + wz * 0.92;
        const cellX = Math.floor(rx / 270);
        const cellZ = Math.floor(rz / 210);
        const fx = ((rx % 270) + 270) % 270;
        const fz = ((rz % 210) + 210) % 210;
        const border = (fx < 9 || fx > 261 || fz < 9 || fz > 201);
        const pVal = plotHash(cellX, cellZ, seed);

        const farmable = h < (m.mountainous ? 56 : 44) && !getRunwayAt(wx, wz, 45, 55);
        if (farmable && pVal < 0.72) {
          const furrow = (Math.sin((pVal < 0.36 ? fx : fz) * 0.42) * 0.5 + 0.5) * 14 - 7;
          if (pVal < 0.17) {
            rgb[0] = 178 + furrow; rgb[1] = 154 + furrow * 0.8; rgb[2] = 74;
          } else if (pVal < 0.31) {
            rgb[0] = 112 + furrow * 0.7; rgb[1] = 86 + furrow * 0.6; rgb[2] = 58;
          } else if (pVal < 0.48) {
            rgb[0] = 104 + furrow * 0.6; rgb[1] = 146 + furrow * 0.7; rgb[2] = 66;
          } else if (pVal < 0.62) {
            rgb[0] = 66 + furrow * 0.5; rgb[1] = 114 + furrow * 0.7; rgb[2] = 56;
          } else {
            rgb[0] = 142 + furrow * 0.6; rgb[1] = 138 + furrow * 0.6; rgb[2] = 76;
          }
          if (border) {
            rgb[0] *= 0.68; rgb[1] *= 0.76; rgb[2] *= 0.68;
          }
        } else {
          lerpRgb(rgb, 62, 102, 54, 110, 134, 68, nPatch);
          if (h > 62) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 102, 108, 102, (h - 62) / 55);
          if (h > 118) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 132, 136, 142, (h - 118) / 65);
        }

        if (road > 0.05 && h < 95) {
          lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 144, 134, 112, road * 0.92);
          if (road > 0.75) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 108, 104, 96, 0.55);
        }
      }
      else if (m.biome === "coast") {
        if (h <= wl + 0.15) {
          const depthT = Math.min(1, (wl - h) / 4.5);
          lerpRgb(rgb, 48, 138, 162, 14, 52, 88, depthT);
        } else if (h < wl + (m.mountainous ? 4.2 : 6.2)) {
          if (m.mountainous) lerpRgb(rgb, 98, 102, 106, 128, 122, 110, nMicro);
          else lerpRgb(rgb, 198, 182, 134, 168, 152, 108, nMicro);
        } else {
          if (!m.mountainous && h < 42) {
            const cellX = Math.floor(wx / 250);
            const cellZ = Math.floor(wz / 220);
            const pVal = plotHash(cellX, cellZ, seed);
            if (pVal < 0.25) { rgb[0] = 166; rgb[1] = 148; rgb[2] = 78; }
            else if (pVal < 0.50) { rgb[0] = 88; rgb[1] = 128; rgb[2] = 64; }
            else if (pVal < 0.72) { rgb[0] = 114; rgb[1] = 94; rgb[2] = 64; }
            else { rgb[0] = 66; rgb[1] = 104; rgb[2] = 56; }
          } else {
            lerpRgb(rgb, 56, 86, 58, 92, 106, 76, nPatch);
            if (h > 55) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 104, 110, 118, (h - 55) / 55);
            if (h > 145) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 215, 224, 232, (h - 145) / 55);
          }
          if (road > 0.05 && h > wl + 3.5 && h < 90) {
            lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 124, 118, 106, road * 0.90);
          }
        }
      }
      else if (m.biome === "ocean") {
        if (h <= wl + 0.15) {
          const depthT = Math.min(1, (wl - h) / 4.8);
          lerpRgb(rgb, 36, 162, 178, 10, 48, 86, depthT);
        } else if (h < wl + 4.4) {
          lerpRgb(rgb, 218, 204, 152, 194, 178, 128, nMicro);
        } else {
          lerpRgb(rgb, 44, 106, 48, 86, 134, 58, nPatch);
          if (h > 92) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 92, 88, 82, (h - 92) / 68);
          if (h > 165) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 128, 122, 116, (h - 165) / 55);
        }
      }
      else if (m.biome === "desert") {
        const duneStripe = Math.sin(wx * 0.011 + wz * 0.006 + nPatch * 5.0) * 10;
        lerpRgb(rgb, 198, 166, 112, 222, 196, 142, nPatch);
        rgb[0] += duneStripe; rgb[1] += duneStripe * 0.8; rgb[2] += duneStripe * 0.5;

        if (!m.mountainous && nPatch > 0.72) {
          lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 216, 206, 176, (nPatch - 0.72) * 2.4);
        }
        if (h > 46) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 164, 116, 78, (h - 46) / 42);
        if (h > 105) lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 132, 92, 68, (h - 105) / 60);

        if (road > 0.05 && h < 85) {
          lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 138, 112, 78, road * 0.88);
        }
      }
      else {
        if (h <= wl + 0.15) {
          const depthT = Math.min(1, (wl - h) / 4.2);
          lerpRgb(rgb, 72, 118, 146, 18, 44, 68, depthT);
        } else if (h < wl + 3.0) {
          lerpRgb(rgb, 176, 204, 222, 212, 228, 238, nMicro);
        } else {
          lerpRgb(rgb, 212, 224, 236, 238, 244, 250, nPatch);
          if (!m.mountainous && nPatch < 0.34 && h < 42) {
            lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 74, 92, 78, (0.34 - nPatch) * 2.2);
          }
          if (h > 72 && h < 148) {
            lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 94, 104, 116, Math.min(0.85, (h - 72) / 55));
          }
          if (road > 0.05 && h > wl + 3.0 && h < 90) {
            lerpRgb(rgb, rgb[0], rgb[1], rgb[2], 108, 114, 118, road * 0.82);
          }
        }
      }

      const grain = (nMicro - 0.5) * 16;
      const idx = (py * res + px) * 4;
      data[idx]     = clamp255(rgb[0] + grain);
      data[idx + 1] = clamp255(rgb[1] + grain);
      data[idx + 2] = clamp255(rgb[2] + grain);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ==================== STRATEGIC BASE 3D COMPLEX (INTACT & DESTROYED RUINS) ====================
function buildStrategicBaseMesh(baseDef, groundY) {
  const root = new THREE.Group();
  root.position.set(baseDef.x, groundY, baseDef.z);

  const isBlue = baseDef.team === "blue";
  const teamMat = getSolidMat(isBlue ? "#3b82f6" : "#ef4444");
  const padMat  = getSolidMat("#3b424d");
  const tankMat = getSolidMat("#cbd5e1", 20);

  // Concrete base foundation pad (always visible)
  addBox(root, padMat, 82, 0.8, 82, 0, 0.25, 0);
  // Team perimeter beacon stripes
  addBox(root, teamMat, 84, 0.9, 3.0, 0, 0.5, -41);
  addBox(root, teamMat, 84, 0.9, 3.0, 0, 0.5,  41);

  const intactGroup = new THREE.Group();
  // Main munitions warehouse
  addBox(intactGroup, MAT_HANGAR_WALL, 34, 13, 24, -14, 6.8, -10);
  addBox(intactGroup, MAT_HANGAR_ROOF, 36,  2.5, 26, -14, 14.5, -10);
  addBox(intactGroup, teamMat,         36.4, 2.2, 6, -14, 16.2, -10);

  // Secondary command barracks
  addBox(intactGroup, MAT_HANGAR_WALL, 22, 10, 32,  22, 5.3,  6);
  addBox(intactGroup, MAT_HANGAR_ROOF, 24,  2.2, 34,  22, 11.4,  6);

  // 3 Fuel Storage Tanks + Radio Mast
  addBox(intactGroup, tankMat, 12, 9, 12, -18, 4.8, 20);
  addBox(intactGroup, tankMat, 12, 9, 12,  -2, 4.8, 20);
  addBox(intactGroup, MAT_DRUM_RED, 10, 7, 10, 14, 3.8, -22);
  addBox(intactGroup, MAT_DARK_STEEL, 2.5, 26, 2.5, 22, 13, -18);
  addBox(intactGroup, teamMat, 6, 3.5, 6, 22, 26, -18);
  root.add(intactGroup);

  const ruinsGroup = new THREE.Group();
  ruinsGroup.visible = false;
  addBox(ruinsGroup, MAT_SCORCH, 74, 0.9, 74, 0, 0.45, 0);
  addBox(ruinsGroup, MAT_RUINS,  26, 3.2, 16, -14, 1.8, -10, 0.08, 0.2, 0.05);
  addBox(ruinsGroup, MAT_RUINS,  16, 2.4, 22,  22, 1.4,   6, -0.05, -0.15, 0.06);
  addBox(ruinsGroup, MAT_RUINS,  11, 2.0, 11, -10, 1.2,  20, 0, 0.4, 0);
  root.add(ruinsGroup);

  return { root, intactGroup, ruinsGroup };
}

// ==================== MULTI-BIOME MAP BUILDER ====================
function buildAirspaceMap(mapId) {
  const m = getMapDef(mapId);
  const group = new THREE.Group();
  const disposables = [];

  const half = HA_CONFIG.mapHalfSize;
  const full = half * 2;
  const segs = 128;

  const geo = new THREE.PlaneGeometry(full, full, segs, segs);
  geo.rotateX(-Math.PI * 0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, sampleTerrainHeight(pos.getX(i), pos.getZ(i), mapId));
  }
  geo.computeVertexNormals();

  const surfaceTex = generateMapSurfaceTexture(mapId);
  const terrainMat = new THREE.MeshLambertMaterial({ map: surfaceTex });
  group.add(new THREE.Mesh(geo, terrainMat));
  disposables.push(geo, surfaceTex, terrainMat);

  if (m.waterLevel !== null && m.waterLevel !== undefined) {
    const wGeo = new THREE.PlaneGeometry(full + 1600, full + 1600, 1, 1);
    wGeo.rotateX(-Math.PI * 0.5);
    const wMat = new THREE.MeshPhongMaterial({
      color: m.waterColor || 0x165682,
      specular: 0xbae6fd,
      shininess: 70,
      transparent: true,
      opacity: 0.84
    });
    const wMesh = new THREE.Mesh(wGeo, wMat);
    wMesh.position.y = m.waterLevel;
    group.add(wMesh);
    disposables.push(wGeo, wMat);
  }

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const isBlue = key === "blue";
    const teamMat = getSolidMat(isBlue ? "#3b82f6" : "#ef4444");

    addBox(group, isBlue ? MAT_RUNWAY_BLUE : MAT_RUNWAY_RED, rw.width, 0.36, rw.length, rw.x, rw.y + 0.08, rw.z);

    const sideX = isBlue ? 80 : -80;
    for (const zOff of [-125, 45]) {
      const hz = rw.z + zOff;
      addBox(group, MAT_HANGAR_WALL, 34, 15, 44, sideX, rw.y + 7.5, hz);
      addBox(group, MAT_HANGAR_ROOF, 38, 3.2, 48, sideX, rw.y + 16.6, hz);
      addBox(group, teamMat, 38.4, 2.0, 6.0, sideX, rw.y + 18.4, hz);
      addBox(group, MAT_DARK_STEEL, 1.4, 11, 28, sideX + (isBlue ? -17.7 : 17.7), rw.y + 5.5, hz);
    }

    const tz = rw.z - 40;
    addBox(group, MAT_HANGAR_WALL, 12, 24, 12, sideX, rw.y + 12.0, tz);
    addBox(group, MAT_GLASS,       15,  6, 15, sideX, rw.y + 27.0, tz);
    addBox(group, MAT_HANGAR_ROOF, 17,  2, 17, sideX, rw.y + 31.0, tz);
    addBox(group, teamMat,          3,  6,  3, sideX, rw.y + 35.0, tz);

    for (let dz = -rw.length * 0.45; dz <= rw.length * 0.45; dz += 55) {
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x - rw.width * 0.5 - 3, rw.y + 0.7, rw.z + dz);
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x + rw.width * 0.5 + 3, rw.y + 0.7, rw.z + dz);
    }
  }

  // Strategic 4 bases per team (kept in baseMeshes map for live intact -> ruins switching)
  const baseMeshes = new Map();
  for (const team of ["blue", "red"]) {
    for (const b of TEAM_BASES[team]) {
      const gy = sampleSurfaceHeight(b.x, b.z, mapId);
      const bm = buildStrategicBaseMesh({ ...b, team }, gy);
      group.add(bm.root);
      baseMeshes.set(b.id, { ...bm, x: b.x, y: gy, z: b.z, team, alive: true, hp: HA_CONFIG.baseMaxHp, maxHp: HA_CONFIG.baseMaxHp });
    }
  }

  const trunkMats = [];
  const crownMats = [];
  const dummy = new THREE.Object3D();
  const s = m.seed || 11.3;
  const maxProps = 220;

  for (let i = 0; i < 420 && crownMats.length < maxProps; i++) {
    const h1 = Math.sin(i * 53.7 + s * 2.1) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const h2 = Math.sin(i * 119.3 - s * 1.7) * 29143.112;
    const r2 = h2 - Math.floor(h2);
    const h3 = Math.sin(i * 31.1 + s * 3.3) * 18421.77;
    const r3 = h3 - Math.floor(h3);

    const px = (r1 - 0.5) * 5200;
    const pz = (r2 - 0.5) * 5200;
    if (getRunwayAt(px, pz, 110, 120)) continue;
    if (sampleRoadMask(px, pz, mapId) > 0.15) continue;

    // Keep clear of all 8 strategic bases
    let nearBase = false;
    for (const team of ["blue", "red"]) {
      for (const b of TEAM_BASES[team]) {
        if (Math.hypot(px - b.x, pz - b.z) < 95) { nearBase = true; break; }
      }
      if (nearBase) break;
    }
    if (nearBase) continue;

    const py = sampleTerrainHeight(px, pz, mapId);
    const inWater = isWaterAt(px, pz, mapId);

    if (m.biome === "arctic" && inWater) {
      if (r3 < 0.35) {
        dummy.position.set(px, m.waterLevel + 4 + r3 * 12, pz);
        dummy.rotation.set(0, r1 * 6.28, 0);
        dummy.scale.set(22 + r2 * 28, 9 + r3 * 16, 18 + r1 * 24);
        dummy.updateMatrix();
        crownMats.push(dummy.matrix.clone());
      }
      continue;
    }

    if (inWater || py > 135) continue;

    if (m.biome === "desert") {
      const sc = 8 + r3 * 14;
      dummy.position.set(px, py + sc * 0.35, pz);
      dummy.rotation.set(0, r1 * 6.28, 0);
      dummy.scale.set(sc * 1.4, sc * 0.85, sc * 1.1);
      dummy.updateMatrix();
      crownMats.push(dummy.matrix.clone());
    } else {
      const treeH = m.biome === "ocean" ? (12 + r3 * 10) : (10 + r3 * 9);
      const canopyW = m.biome === "arctic" ? (7 + r2 * 4) : (10 + r2 * 8);

      dummy.position.set(px, py + treeH * 0.35, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(2.4, treeH * 0.72, 2.4);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      dummy.position.set(px, py + treeH * 0.88, pz);
      dummy.rotation.set(0, r1 * 1.57, 0);
      dummy.scale.set(canopyW, treeH * 0.65, canopyW);
      dummy.updateMatrix();
      crownMats.push(dummy.matrix.clone());
    }
  }

  if (trunkMats.length > 0) {
    const tInst = new THREE.InstancedMesh(GEO_BOX, MAT_WOOD, trunkMats.length);
    trunkMats.forEach((mat, idx) => tInst.setMatrixAt(idx, mat));
    tInst.instanceMatrix.needsUpdate = true;
    group.add(tInst);
    disposables.push(tInst);
  }
  if (crownMats.length > 0) {
    const crownHex =
      m.biome === "desert" ? "#b88a58" :
      m.biome === "arctic" ? "#3b5949" :
      m.biome === "ocean"  ? "#2d7a36" : "#3a6e34";
    const cInst = new THREE.InstancedMesh(GEO_BOX, getSolidMat(crownHex), crownMats.length);
    crownMats.forEach((mat, idx) => cInst.setMatrixAt(idx, mat));
    cInst.instanceMatrix.needsUpdate = true;
    group.add(cInst);
    disposables.push(cInst);
  }

  const cloudMats = [];
  const cloudCount = m.biome === "desert" ? 32 : 65;
  for (let i = 0; i < cloudCount; i++) {
    const h1 = Math.sin(i * 41.3 + s) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const h2 = Math.sin(i * 93.7 - s * 0.5) * 29143.112;
    const r2 = h2 - Math.floor(h2);
    const h3 = Math.sin(i * 19.9 + s * 0.8) * 18421.77;
    const r3 = h3 - Math.floor(h3);

    const cx = (r1 - 0.5) * 5600;
    const cz = (r2 - 0.5) * 5600;
    const cy = 580 + r3 * 520;
    const cw = 90 + r1 * 130;
    const cd = 70 + r2 * 110;
    const ch = 22 + r3 * 24;

    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cw, ch, cd);
    dummy.updateMatrix();
    cloudMats.push(dummy.matrix.clone());

    dummy.position.set(cx + cw * 0.14, cy + ch * 0.875, cz - cd * 0.1);
    dummy.scale.set(cw * 0.62, ch * 0.75, cd * 0.65);
    dummy.updateMatrix();
    cloudMats.push(dummy.matrix.clone());
  }

  const cloudInst = new THREE.InstancedMesh(GEO_BOX, MAT_CLOUD, cloudMats.length);
  cloudMats.forEach((mat, idx) => cloudInst.setMatrixAt(idx, mat));
  cloudInst.instanceMatrix.needsUpdate = true;
  group.add(cloudInst);
  disposables.push(cloudInst);

  return {
    group,
    baseMeshes,
    dispose: () => {
      for (const d of disposables) {
        if (d && typeof d.dispose === "function") d.dispose();
      }
    }
  };
}

// ==================== FULL 3D AIRFIELD HANGAR INTERIOR SCENE ====================
function buildFullHangarScene() {
  const hScene = new THREE.Scene();
  hScene.background = new THREE.Color(0x131b26);
  hScene.fog = new THREE.FogExp2(0x131b26, 0.011);

  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.05);
  const keyLight = new THREE.DirectionalLight(0xfff4d6, 1.45);
  keyLight.position.set(16, 22, 18);
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
  rimLight.position.set(-18, 12, -16);
  const bayLight = new THREE.PointLight(0xfef3c7, 2.0, 48, 1.4);
  bayLight.position.set(0, 12, 0);
  hScene.add(hemi, keyLight, rimLight, bayLight);

  // Tarmac / Concrete Hangar Floor
  const floorTex = makeHangarFloorTex();
  const floorGeo = new THREE.PlaneGeometry(46, 46);
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  hScene.add(new THREE.Mesh(floorGeo, floorMat));

  // Extended apron ground outside the open hangar door
  const apronGeo = new THREE.PlaneGeometry(180, 180);
  apronGeo.rotateX(-Math.PI * 0.5);
  const apronMesh = new THREE.Mesh(apronGeo, getSolidMat("#222933"));
  apronMesh.position.y = -0.06;
  hScene.add(apronMesh);

  // Blocky WWII Steel-Frame Hangar Walls & Roof Beams (open front toward +Z camera)
  const wL = -19, wR = 19, backZ = -17;
  addBox(hScene, MAT_HANGAR_WALL, 1.4, 15, 34, wL, 7.5, -1);
  addBox(hScene, MAT_HANGAR_WALL, 1.4, 15, 34, wR, 7.5, -1);
  addBox(hScene, MAT_HANGAR_WALL, 39,  15, 1.4, 0, 7.5, backZ);

  // Back hangar window strip (warm airfield sunset glow)
  addBox(hScene, new THREE.MeshBasicMaterial({ color: 0xfde68a }), 26, 2.2, 0.3, 0, 11.2, backZ + 0.8);

  // Steel Pillars & Overhead Roof Trusses
  for (const bz of [-15, -7, 1, 9, 15]) {
    addBox(hScene, MAT_HANGAR_BEAM, 1.2, 15.2, 1.2, wL + 1.0, 7.6, bz);
    addBox(hScene, MAT_HANGAR_BEAM, 1.2, 15.2, 1.2, wR - 1.0, 7.6, bz);
    addBox(hScene, MAT_HANGAR_BEAM, 38,  0.9,  1.0, 0, 15.1, bz);
    // Overhead hangar lamp fixtures
    if (bz === -7 || bz === 1 || bz === 9) {
      addBox(hScene, MAT_DARK_STEEL, 3.4, 0.35, 1.0, 0, 14.4, bz);
      addBox(hScene, new THREE.MeshBasicMaterial({ color: 0xfffbeb }), 2.8, 0.16, 0.7, 0, 14.15, bz);
    }
  }
  addBox(hScene, MAT_HANGAR_ROOF, 40, 0.8, 36, 0, 15.9, -1);

  // Ground Crew Props: Fuel Drums, Ammo Crates, Tool Cart, Fire Extinguishers
  addBox(hScene, MAT_CRATE, 2.6, 1.6, 2.0, -12.5, 0.8, -8.5, 0, 0.3, 0);
  addBox(hScene, MAT_CRATE, 1.8, 1.3, 1.8, -11.4, 2.25, -8.8, 0, -0.2, 0);
  addBox(hScene, MAT_DRUM_RED,   1.1, 1.6, 1.1, -14.2, 0.8, -5.2);
  addBox(hScene, MAT_DRUM_OLIVE, 1.1, 1.6, 1.1, -13.0, 0.8, -4.4);
  addBox(hScene, MAT_DRUM_OLIVE, 1.1, 1.6, 1.1, -14.4, 0.8, -3.5);

  addBox(hScene, MAT_CRATE, 3.0, 1.4, 1.6, 13.0, 0.7, -7.0, 0, -0.25, 0);
  addBox(hScene, MAT_DRUM_RED, 1.0, 1.5, 1.0, 14.2, 0.75, -3.5);
  addBox(hScene, MAT_DRUM_OLIVE, 1.0, 1.5, 1.0, 13.0, 0.75, -2.8);
  addBox(hScene, MAT_YELLOW, 2.4, 0.25, 0.4, -4.5, 0.125, 9.5, 0, 0.1, 0);
  addBox(hScene, MAT_YELLOW, 2.4, 0.25, 0.4,  4.5, 0.125, 9.5, 0, -0.1, 0);

  const planeHolder = new THREE.Group();
  hScene.add(planeHolder);

  return { hScene, planeHolder };
}

// ==================== BLOCKY AIRCRAFT COMPONENT HELPERS ====================
function buildPropellerPivot(spinnerMat, x, y, z, blades = 2, scale = 1.0) {
  const piv = new THREE.Group();
  piv.position.set(x, y, z);

  addBox(piv, spinnerMat, 0.42 * scale, 0.42 * scale, 0.30 * scale, 0, 0, 0.15 * scale);
  addBox(piv, spinnerMat, 0.26 * scale, 0.26 * scale, 0.22 * scale, 0, 0, 0.41 * scale);

  const bZ = 0.14 * scale;
  if (blades === 3) {
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const bHolder = new THREE.Group();
      bHolder.rotation.z = ang;
      addBox(bHolder, MAT_PROP_BLADE, 0.18 * scale, 0.96 * scale, 0.06 * scale, 0, 0.56 * scale, bZ);
      addBox(bHolder, MAT_PROP_TIP,   0.19 * scale, 0.16 * scale, 0.07 * scale, 0, 1.12 * scale, bZ);
      piv.add(bHolder);
    }
  } else {
    addBox(piv, MAT_PROP_BLADE, 0.19 * scale, 2.02 * scale, 0.06 * scale, 0,  0,            bZ);
    addBox(piv, MAT_PROP_TIP,   0.20 * scale, 0.16 * scale, 0.07 * scale, 0,  1.09 * scale, bZ);
    addBox(piv, MAT_PROP_TIP,   0.20 * scale, 0.16 * scale, 0.07 * scale, 0, -1.09 * scale, bZ);
    if (blades === 4) {
      const bZ2 = bZ + 0.07 * scale;
      addBox(piv, MAT_PROP_BLADE, 2.02 * scale, 0.19 * scale, 0.06 * scale,  0,            0, bZ2);
      addBox(piv, MAT_PROP_TIP,   0.16 * scale, 0.20 * scale, 0.07 * scale,  1.09 * scale, 0, bZ2);
      addBox(piv, MAT_PROP_TIP,   0.16 * scale, 0.20 * scale, 0.07 * scale, -1.09 * scale, 0, bZ2);
    }
  }
  return piv;
}

function addWingInsignia(parent, nation, x, y, z, wingH) {
  const h1 = wingH + 0.03;
  const h2 = wingH + 0.05;
  if (nation === "japan") {
    addBox(parent, MAT_CRIMSON, 0.92, h1, 0.92, x, y, z);
  } else if (nation === "germany") {
    addBox(parent, MAT_WHITE, 0.88, h1, 0.30, x, y, z);
    addBox(parent, MAT_WHITE, 0.30, h1, 0.88, x, y, z);
    addBox(parent, MAT_BLACK, 0.72, h2, 0.18, x, y, z);
    addBox(parent, MAT_BLACK, 0.18, h2, 0.72, x, y, z);
  } else if (nation === "britain") {
    addBox(parent, MAT_RAF_BLUE, 0.92, h1, 0.92, x, y, z);
    addBox(parent, MAT_CRIMSON,  0.48, h2, 0.48, x, y, z);
  } else if (nation === "ussr") {
    addBox(parent, MAT_CRIMSON, 0.80, h1, 0.80, x, y, z);
    addBox(parent, MAT_WHITE,   0.32, h2, 0.32, x, y, z);
  } else if (nation === "china") {
    addBox(parent, MAT_ROC_BLUE, 0.92, h1, 0.92, x, y, z);
    addBox(parent, MAT_WHITE,    0.46, h2, 0.46, x, y, z);
  } else {
    addBox(parent, MAT_RAF_BLUE, 1.15, h1, 0.48, x, y, z);
    addBox(parent, MAT_WHITE,    0.95, h2, 0.22, x, y, z);
  }
}

function addCanopy(parent, frameMat, style, fuseW, fuseTopY, zCenter) {
  if (style === "open") {
    addBox(parent, MAT_DARK_STEEL, fuseW * 0.64, 0.14, 0.92, 0, fuseTopY + 0.07, zCenter);
    addBox(parent, MAT_GLASS,      fuseW * 0.56, 0.34, 0.08, 0, fuseTopY + 0.24, zCenter + 0.46, -0.45, 0, 0);
    addBox(parent, MAT_WOOD,       0.38,         0.36, 0.38, 0, fuseTopY + 0.28, zCenter - 0.10);
    return;
  }

  if (style === "bubble") {
    const cw = fuseW * 0.60;
    addBox(parent, MAT_GLASS, cw,        0.54, 1.48, 0, fuseTopY + 0.27, zCenter);
    addBox(parent, MAT_GLASS, cw * 0.82, 0.20, 1.04, 0, fuseTopY + 0.64, zCenter - 0.04);
    addBox(parent, frameMat,  cw + 0.04, 0.10, 0.12, 0, fuseTopY + 0.52, zCenter + 0.56);
    addBox(parent, frameMat,  cw + 0.04, 0.10, 0.12, 0, fuseTopY + 0.52, zCenter - 0.42);
    return;
  }

  if (style === "il2_twin") {
    const cw = fuseW * 0.58;
    addBox(parent, MAT_GLASS,      cw,        0.52, 1.85, 0, fuseTopY + 0.26, zCenter + 0.15);
    addBox(parent, frameMat,       cw + 0.05, 0.12, 0.16, 0, fuseTopY + 0.50, zCenter + 0.65);
    addBox(parent, frameMat,       cw + 0.05, 0.12, 0.16, 0, fuseTopY + 0.50, zCenter - 0.05);
    addBox(parent, frameMat,       cw + 0.05, 0.12, 0.16, 0, fuseTopY + 0.50, zCenter - 0.68);
    addBox(parent, frameMat,       cw * 0.90, 0.34, 0.72, 0, fuseTopY + 0.17, zCenter - 1.12);
    addBox(parent, MAT_GUN_BARREL, 0.10,      0.10, 0.88, 0, fuseTopY + 0.44, zCenter - 1.48, -0.22, 0, 0);
    return;
  }

  const cw = fuseW * 0.60;
  const isAngular = style === "angular";
  const cLen = isAngular ? 1.56 : 1.72;
  addBox(parent, MAT_GLASS, cw,        0.52, cLen, 0, fuseTopY + 0.26, zCenter);
  addBox(parent, frameMat,  cw + 0.04, 0.10, 0.14, 0, fuseTopY + 0.50, zCenter + cLen * 0.25);
  addBox(parent, frameMat,  cw + 0.04, 0.10, 0.14, 0, fuseTopY + 0.50, zCenter - cLen * 0.22);
  addBox(parent, frameMat,  cw * 0.78, 0.36, 1.05, 0, fuseTopY + 0.18, zCenter - cLen * 0.5 - 0.52);
}

// ==================== BLOCKY AIRCRAFT MODELS (FIGHTERS, INTERCEPTORS, TWIN & 4-ENGINE BOMBERS) ====================
function buildBlockyPlaneMesh(aircraftId, team = "blue") {
  const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
  const id = def.id;
  const root = new THREE.Group();

  const baseMat   = getSolidMat(def.colorBase || "#64748b", 14);
  const accentMat = getSolidMat(def.colorAccent || "#eab308", 20);
  const teamMat   = getSolidMat(team === "red" ? "#ef4444" : "#3b82f6");
  const bellyMat  = getSolidMat(
    id === "p51d_mustang" || id === "chn_p51k" ? "#e2e8f0" :
    id === "a6m2_zero"    ? "#b8bdb0" :
    def.nation === "germany" ? "#94a3b8" :
    def.nation === "ussr"    ? "#7dd3fc" : "#9ca3af",
    10
  );

  // ---------------- DEDICATED TWIN-ENGINE & 4-ENGINE HEAVY BOMBER BUILDER ----------------
  if (def.shape === "twin_bomber" || def.shape === "heavy_bomber") {
    const isHeavy = def.shape === "heavy_bomber";
    const fuseW = isHeavy ? 2.15 : 1.52;
    const fuseH = isHeavy ? 2.25 : 1.62;
    const mainL = isHeavy ? 5.60 : 3.90;
    const noseL = isHeavy ? 2.30 : 1.80;
    const rearL = isHeavy ? 3.80 : 2.75;
    const tailL = isHeavy ? 1.85 : 1.35;

    const mainZ = 0.2;
    const mainFront = mainZ + mainL * 0.5;
    const mainBack  = mainZ - mainL * 0.5;
    const noseZ = mainFront + noseL * 0.5;
    const rearZ = mainBack - rearL * 0.5;
    const tailZ = mainBack - rearL - tailL * 0.5;

    const wingLTip = new THREE.Group();
    const wingRTip = new THREE.Group();
    const tailFin  = new THREE.Group();
    root.add(wingLTip, wingRTip, tailFin);

    // Fuselage + Greenhouse Bombardier Nose + Cockpit
    addBox(root, baseMat,  fuseW,        fuseH * 0.78, mainL, 0,  fuseH * 0.11, mainZ);
    addBox(root, bellyMat, fuseW * 0.94, fuseH * 0.22, mainL, 0, -fuseH * 0.39, mainZ);
    addBox(root, baseMat,  fuseW * 0.88, fuseH * 0.82, noseL * 0.65, 0, 0.0, mainFront + noseL * 0.32);
    addBox(root, MAT_GLASS, fuseW * 0.76, fuseH * 0.68, noseL * 0.42, 0, 0.0, mainFront + noseL * 0.84);

    // Raised Bomber Flight Deck
    addBox(root, MAT_GLASS, fuseW * 0.84, 0.62, 1.55, 0, fuseH * 0.50 + 0.31, mainFront - 0.55);
    addBox(root, baseMat,   fuseW * 0.88, 0.14, 0.18, 0, fuseH * 0.50 + 0.60, mainFront - 0.15);

    addBox(root, baseMat, fuseW * 0.72, fuseH * 0.72, rearL, 0, 0.12, rearZ);
    addBox(root, baseMat, fuseW * 0.46, fuseH * 0.48, tailL, 0, 0.20, tailZ);
    addBox(root, teamMat, fuseW * 0.76, fuseH * 0.76, 0.65,  0, 0.12, rearZ + 0.3);

    // Wide Bomber Wings
    const wingSpan = isHeavy ? 18.6 : 13.8;
    const wingChord = isHeavy ? 2.85 : 2.18;
    const wingY = isHeavy ? 0.08 : 0.05;
    const wingZ = mainZ + 0.55;
    const innerSpan = wingSpan * 0.48;
    const innerHalf = innerSpan * 0.5;
    const outerLen  = (wingSpan - innerSpan) * 0.5;
    const outerMidX = innerHalf + outerLen * 0.5 + 0.02;

    addBox(root, baseMat, innerSpan, 0.36, wingChord, 0, wingY, wingZ);
    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      addBox(grp, baseMat, outerLen * 0.65, 0.30, wingChord * 0.86, sgn * (innerHalf + outerLen * 0.325 + 0.02), wingY + 0.08, wingZ - 0.08);
      addBox(grp, baseMat, outerLen * 0.35, 0.24, wingChord * 0.64, sgn * (innerHalf + outerLen * 0.825 + 0.04), wingY + 0.14, wingZ - 0.16);
      addBox(grp, teamMat, 0.95, 0.28, wingChord * 0.60, sgn * (wingSpan * 0.47), wingY + 0.14, wingZ - 0.16);
      addWingInsignia(grp, def.nation, sgn * outerMidX, wingY + 0.08, wingZ - 0.08, 0.30);
    }

    // Engines (2 for twin_bomber, 4 for heavy_bomber)
    const propPivots = [];
    const engineSmokeOffsets = [];
    const engineXs = isHeavy ? [-5.6, -2.9, 2.9, 5.6] : [-3.1, 3.1];
    for (const sx of engineXs) {
      const inner = Math.abs(sx) < 4.0;
      const ez = wingZ + (inner ? 1.15 : 0.85);
      addBox(root, baseMat,      1.05, 1.05, 2.45, sx, wingY - 0.10, ez - 0.45);
      addBox(root, accentMat,    1.00, 1.00, 0.55, sx, wingY - 0.10, ez + 1.05);
      addBox(root, MAT_RADIATOR, 0.72, 0.72, 0.12, sx, wingY - 0.10, ez + 1.35);
      const pv = buildPropellerPivot(accentMat, sx, wingY - 0.10, ez + 1.38, 3, isHeavy ? 0.96 : 0.92);
      root.add(pv);
      propPivots.push(pv);
      engineSmokeOffsets.push(new THREE.Vector3(sx, wingY, ez));
    }

    // Tailplane (Twin Rudders on B-24/B-25/Lancaster/Halifax/Tu-2, Single Tall Fin on B-17/Pe-8/He177)
    const hSpan = isHeavy ? 6.8 : 4.9;
    addBox(root, baseMat, hSpan, 0.22, 1.25, 0, 0.26, tailZ - 0.10);
    const twinTail = id.includes("b24") || id.includes("b25") || id.includes("lancaster") || id.includes("halifax") || id.includes("tu2");
    if (twinTail) {
      for (const tx of [-hSpan * 0.46, hSpan * 0.46]) {
        addBox(tailFin, accentMat, 0.22, 1.95, 1.35, tx, 0.55, tailZ - 0.15);
        addBox(tailFin, teamMat,   0.26, 0.65, 0.65, tx, 1.10, tailZ - 0.45);
      }
    } else {
      const fh = isHeavy ? 2.65 : 1.85;
      addBox(tailFin, accentMat, 0.24, fh, 1.65, 0, 0.26 + fh * 0.5, tailZ - 0.15);
      addBox(tailFin, teamMat,   0.28, fh * 0.34, 0.72, 0, 0.26 + fh * 0.70, tailZ - 0.52);
    }

    // Defensive Gunner Turret Bubbles
    addBox(root, MAT_GLASS,      0.78, 0.58, 0.78, 0, fuseH * 0.50 + 0.28, mainZ - 0.75);
    addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 1.05, 0, fuseH * 0.50 + 0.38, mainZ - 1.45);
    addBox(root, MAT_GLASS,      0.66, 0.52, 0.66, 0, 0.32, tailZ - 0.95);
    addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 0.95, 0, 0.32, tailZ - 1.55);
    if (isHeavy) {
      // Ventral Ball Turret
      addBox(root, MAT_GLASS,      0.74, 0.56, 0.74, 0, -fuseH * 0.50 - 0.26, mainZ - 0.85);
      addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 0.90, 0, -fuseH * 0.50 - 0.36, mainZ - 1.42);
    }

    // Optional forward gun barrels
    if (def.hasFrontGuns) {
      for (const off of (def.gunOffsets || [])) {
        addBox(root, MAT_GUN_BARREL, 0.14, 0.14, 1.05, off[0], off[1], mainFront + noseL * 0.95);
      }
    }

    // Heavy Landing Gear
    const gearGroup = new THREE.Group();
    const gx = isHeavy ? 2.9 : 3.1;
    addBox(gearGroup, MAT_DARK_STEEL, 0.22, 1.55, 0.22,  gx, -1.25, wingZ + 0.45);
    addBox(gearGroup, MAT_DARK_STEEL, 0.22, 1.55, 0.22, -gx, -1.25, wingZ + 0.45);
    addBox(gearGroup, MAT_TIRE,       0.42, 0.86, 0.86,  gx, -1.95, wingZ + 0.45);
    addBox(gearGroup, MAT_TIRE,       0.42, 0.86, 0.86, -gx, -1.95, wingZ + 0.45);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.46, 0.46,   0, -0.68, tailZ);
    root.add(gearGroup);

    const fireOffsets = {
      wingL: new THREE.Vector3(innerHalf * 0.85, wingY + 0.15, wingZ),
      wingR: new THREE.Vector3(-innerHalf * 0.85, wingY + 0.15, wingZ),
      tail:  new THREE.Vector3(0, 0.5, tailZ + 0.5),
      engine: engineSmokeOffsets
    };

    return {
      root,
      propPivots,
      engineSmokeOffsets,
      fireOffsets,
      gearGroup,
      wingLTip,
      wingRTip,
      tailFin,
      retractableGear: true
    };
  }

  // ---------------- FIGHTERS, INTERCEPTORS, BIPLANES & ATTACKERS ----------------
  const isBiplane  = def.shape === "biplane";
  const isTriplane = def.shape === "triplane";
  const isTwin     = def.shape === "twin_engine";
  const isSpit     = id.includes("spitfire");
  const is109      = id.includes("bf109") || id.includes("ta152");
  const isYak      = id.includes("yak");
  const isRadial   = def.shape === "heavy_monoplane" || id.includes("zero") || id.includes("la5") || id.includes("la7") || id.includes("la9");
  const isJug      = id.includes("p47");
  const isP51      = id.includes("p51");
  const isP40      = id.includes("p40");
  const isIL2      = def.shape === "armored_monoplane";
  const isHurri    = id.includes("hurricane");
  const isZero     = id.includes("zero") || id.includes("a6m");
  const isFw190    = id.includes("fw190");
  const isKi61     = id.includes("ki61");
  const isTricycle = (def.groundPitch || 0) < 0.08;

  const fuseW = isJug ? 1.56 : isIL2 ? 1.44 : isFw190 ? 1.34 : isHurri ? 1.24 : isZero ? 1.08 :
                (isBiplane || isTriplane) ? 0.94 : is109 ? 1.02 : isSpit ? 1.04 : isYak ? 1.06 : 1.14;
  const fuseH = isJug ? 1.62 : isIL2 ? 1.40 : isP40 ? 1.32 : isFw190 ? 1.32 : isHurri ? 1.28 :
                (isBiplane || isTriplane) ? 1.00 : is109 ? 1.12 : isSpit ? 1.10 : isYak ? 1.16 : 1.16;
  const mainL = isJug ? 2.85 : isIL2 ? 3.10 : isTwin ? 2.85 : (isBiplane || isTriplane) ? 2.20 :
                id === "spitfire_mk9" ? 2.95 : isP51 ? 2.85 : 2.65;
  const noseL = isTwin ? 1.55 : isRadial ? 0.92 : (isBiplane || isTriplane) ? 0.72 :
                id === "spitfire_mk9" ? 1.38 : isKi61 ? 1.32 : isP51 ? 1.26 : 1.12;
  const rearL = (isBiplane || isTriplane) ? 1.55 : isIL2 ? 2.25 : 2.05;
  const tailL = (isBiplane || isTriplane) ? 0.85 : 1.10;

  const mainCenterZ = 0.25;
  const mainFrontZ  = mainCenterZ + mainL * 0.5;
  const mainBackZ   = mainCenterZ - mainL * 0.5;
  const noseCenterZ = mainFrontZ + noseL * 0.5;
  const noseTipZ    = mainFrontZ + noseL;
  const rearCenterZ = mainBackZ - rearL * 0.5;
  const rearBackZ   = mainBackZ - rearL;
  const tailCenterZ = rearBackZ - tailL * 0.5;

  const wingLTip = new THREE.Group();
  const wingRTip = new THREE.Group();
  const tailFin  = new THREE.Group();
  root.add(wingLTip, wingRTip, tailFin);

  addBox(root, baseMat,  fuseW,        fuseH * 0.78, mainL, 0,  fuseH * 0.11, mainCenterZ);
  addBox(root, bellyMat, fuseW * 0.94, fuseH * 0.22, mainL, 0, -fuseH * 0.39, mainCenterZ);

  if (isRadial) {
    const cowlMat = isZero ? MAT_BLACK : accentMat;
    addBox(root, cowlMat,      fuseW * 0.96, fuseH * 0.96, noseL, 0, 0.04, noseCenterZ);
    addBox(root, MAT_RADIATOR, fuseW * 0.70, fuseH * 0.70, 0.14,  0, 0.04, noseTipZ + 0.02);
    if (isJug) {
      addBox(root, accentMat,    fuseW * 0.72, 0.42, noseL + 0.45, 0, -fuseH * 0.48, noseCenterZ - 0.15);
      addBox(root, MAT_RADIATOR, fuseW * 0.56, 0.26, 0.12,         0, -fuseH * 0.48, noseTipZ + 0.08);
    }
    if (isFw190) {
      addBox(root, MAT_YELLOW,  fuseW * 0.92, 0.32, noseL * 0.95, 0, -fuseH * 0.44, noseCenterZ);
      addBox(root, MAT_EXHAUST, 0.10, 0.18, 0.65,  fuseW * 0.50, -0.05, mainFrontZ - 0.35);
      addBox(root, MAT_EXHAUST, 0.10, 0.18, 0.65, -fuseW * 0.50, -0.05, mainFrontZ - 0.35);
    }
  } else if (isTwin) {
    addBox(root, baseMat,   fuseW * 0.88, fuseH * 0.84, noseL * 0.62, 0, 0.02, mainFrontZ + noseL * 0.31);
    addBox(root, accentMat, fuseW * 0.62, fuseH * 0.60, noseL * 0.38, 0, 0.00, mainFrontZ + noseL * 0.81);
  } else {
    const noseMat = (is109 || isP51 || isP40 || id === "yak3") ? accentMat : baseMat;
    addBox(root, noseMat, fuseW * 0.86, fuseH * 0.82, noseL, 0, 0.02, noseCenterZ);
    if (!isBiplane && !isTriplane) {
      addBox(root, MAT_EXHAUST, 0.09, 0.14, noseL * 0.72,  fuseW * 0.46, 0.14, noseCenterZ);
      addBox(root, MAT_EXHAUST, 0.09, 0.14, noseL * 0.72, -fuseW * 0.46, 0.14, noseCenterZ);
    }
  }

  addBox(root, baseMat, fuseW * 0.74, fuseH * 0.74, rearL, 0, 0.08, rearCenterZ);
  addBox(root, baseMat, fuseW * 0.48, fuseH * 0.50, tailL, 0, 0.14, tailCenterZ);
  addBox(root, teamMat, fuseW * 0.78, fuseH * 0.78, 0.42,  0, 0.08, rearCenterZ + 0.12);

  if (isP40) {
    addBox(root, MAT_CRIMSON,  fuseW * 0.74, 0.56, noseL * 0.92, 0, -fuseH * 0.48, noseCenterZ - 0.04);
    addBox(root, MAT_RADIATOR, fuseW * 0.56, 0.38, 0.10,         0, -fuseH * 0.48, noseTipZ - 0.04);
    addBox(root, MAT_WHITE,    fuseW * 0.78, 0.12, 0.62,         0, -fuseH * 0.46, noseCenterZ + 0.10);
  }
  if (isP51) {
    addBox(root, MAT_DARK_STEEL, fuseW * 0.62, 0.10, noseL * 0.90, 0, fuseH * 0.46, noseCenterZ);
    addBox(root, bellyMat,       fuseW * 0.68, 0.46, 1.38,         0, -fuseH * 0.62, mainCenterZ - 0.52);
    addBox(root, MAT_RADIATOR,   fuseW * 0.52, 0.30, 0.10,         0, -fuseH * 0.62, mainCenterZ + 0.20);
  }
  if (isHurri) {
    addBox(root, baseMat,      0.74, 0.42, 1.15, 0, -fuseH * 0.60, mainCenterZ - 0.25);
    addBox(root, MAT_RADIATOR, 0.58, 0.26, 0.10, 0, -fuseH * 0.60, mainCenterZ + 0.36);
  }
  if (isYak || isKi61) {
    const rLen = id === "yak3" ? 0.95 : 1.25;
    addBox(root, bellyMat,     0.58, 0.34, rLen, 0, -fuseH * 0.56, mainCenterZ - 0.35);
    addBox(root, MAT_RADIATOR, 0.44, 0.22, 0.10, 0, -fuseH * 0.56, mainCenterZ - 0.35 + rLen * 0.5 + 0.03);
  }
  if (isZero) addBox(root, bellyMat, 0.46, 0.42, 1.95, 0, -fuseH * 0.66, mainCenterZ + 0.15);
  if (id === "bf109_g6") {
    addBox(root, baseMat, 0.24, 0.28, 0.72,  fuseW * 0.48, 0.26, mainFrontZ + 0.22);
    addBox(root, baseMat, 0.24, 0.28, 0.72, -fuseW * 0.48, 0.26, mainFrontZ + 0.22);
  }
  if (id === "spitfire_mk9") {
    addBox(root, MAT_WHITE, fuseW * 0.78, fuseH * 0.78, 0.24, 0, 0.08, rearCenterZ - 0.28);
    addBox(root, MAT_BLACK, fuseW * 0.79, fuseH * 0.79, 0.22, 0, 0.08, rearCenterZ - 0.52);
    addBox(root, MAT_WHITE, fuseW * 0.78, fuseH * 0.78, 0.24, 0, 0.08, rearCenterZ - 0.76);
  }
  if (isIL2) {
    addBox(root, MAT_DARK_STEEL, 0.88, 0.40, 1.35, 0, -fuseH * 0.58, mainCenterZ + 0.45);
    addBox(root, MAT_RADIATOR,   0.70, 0.26, 0.10, 0, -fuseH * 0.58, mainCenterZ + 1.15);
  }

  const fuseTopY = fuseH * 0.50;
  const canopyStyle =
    (isBiplane || isTriplane) ? "open" :
    (isIL2 || def.roleClass === "bomber") ? "il2_twin" :
    (isP51 || isJug || isFw190 || id === "yak3") ? "bubble" :
    is109 ? "angular" : "greenhouse";
  const canopyZ = isFw190 ? -0.35 : isSpit ? -0.25 : isTwin ? 0.10 : -0.10;
  addCanopy(root, baseMat, canopyStyle, fuseW, fuseTopY, canopyZ);

  const wingSpan = isTwin ? 11.4 : isIL2 ? 11.0 : isJug ? 10.4 : (isBiplane || isTriplane) ? 8.2 :
                   isSpit ? 9.8 : isZero ? 10.2 : isP51 ? 9.6 : is109 ? 9.0 : 9.4;
  const wingChord = isIL2 ? 2.00 : isJug ? 1.92 : isTwin ? 1.82 : isHurri ? 1.75 :
                    (isBiplane || isTriplane) ? 1.24 : is109 ? 1.46 : 1.62;
  const wingY = (isBiplane || isTriplane) ? -0.36 : isJug ? -0.26 : isIL2 ? -0.22 : -0.16;
  const wingZ = 0.68;

  const innerSpan = wingSpan * 0.44;
  const innerHalf = innerSpan * 0.5;
  const outerLen  = (wingSpan - innerSpan) * 0.5;
  const outerMidX = innerHalf + outerLen * 0.5 + 0.01;

  if (isBiplane || isTriplane) {
    addBox(root, baseMat, innerSpan, 0.20, wingChord, 0, -0.36, 0.65);
    addBox(root, baseMat, innerSpan, 0.20, wingChord, 0,  1.14, 0.85);
    if (isTriplane) addBox(root, baseMat, innerSpan, 0.20, wingChord * 0.92, 0, 0.39, 0.75);
    for (const sx of [-1.15, 1.15]) addBox(root, MAT_WOOD, 0.11, 1.48, 0.11, sx, 0.39, 0.75);

    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      addBox(grp, baseMat, outerLen * 0.92, 0.18, wingChord,        sgn * outerMidX, -0.36, 0.65);
      addBox(grp, baseMat, outerLen,        0.18, wingChord,        sgn * outerMidX,  1.14, 0.85);
      addBox(grp, teamMat, 0.86,            0.22, wingChord + 0.04, sgn * (wingSpan * 0.455), 1.14, 0.85);
      addBox(grp, MAT_WOOD, 0.11,           1.48, 0.11,             sgn * 2.85, 0.39, 0.75);
      addWingInsignia(grp, def.nation, sgn * (wingSpan * 0.34), 1.14, 0.85, 0.18);
      if (isTriplane) addBox(grp, baseMat, outerLen * 0.86, 0.18, wingChord * 0.92, sgn * outerMidX, 0.39, 0.75);
    }
  } else if (isSpit) {
    addBox(root, baseMat, innerSpan, 0.28, wingChord * 1.18, 0, wingY, wingZ);
    const midLen = outerLen * 0.56;
    const tipLen = outerLen * 0.44;
    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      const mx = innerHalf + midLen * 0.5 + 0.01;
      const tx = innerHalf + midLen + tipLen * 0.5 + 0.02;
      addBox(grp, baseMat, midLen, 0.24, wingChord * 0.92, sgn * mx, wingY + 0.04, wingZ - 0.05);
      addBox(grp, baseMat, tipLen, 0.20, wingChord * 0.58, sgn * tx, wingY + 0.10, wingZ - 0.14);
      addBox(grp, teamMat, 0.58,   0.22, wingChord * 0.42, sgn * (tx + tipLen * 0.35), wingY + 0.10, wingZ - 0.14);
      addWingInsignia(grp, def.nation, sgn * mx, wingY + 0.04, wingZ - 0.05, 0.24);
    }
  } else {
    addBox(root, baseMat, innerSpan, 0.28, wingChord * 1.12, 0, wingY, wingZ);
    const midLen = outerLen * 0.62;
    const tipLen = outerLen * 0.38;
    const dihedralY = (isP40 || isZero || isIL2) ? 0.10 : 0.04;

    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      const mx = innerHalf + midLen * 0.5 + 0.01;
      const tx = innerHalf + midLen + tipLen * 0.5 + 0.02;
      const tipChord = is109 ? wingChord * 0.78 : (isP51 || isFw190) ? wingChord * 0.72 : wingChord * 0.80;

      addBox(grp, baseMat, midLen, 0.24, wingChord * 0.94, sgn * mx, wingY + dihedralY * 0.5, wingZ - 0.04);
      addBox(grp, baseMat, tipLen, 0.20, tipChord,         sgn * tx, wingY + dihedralY,       wingZ - 0.10);
      addBox(grp, teamMat, 0.78,   0.23, tipChord * 0.86,  sgn * (tx + tipLen * 0.22), wingY + dihedralY, wingZ - 0.10);
      addWingInsignia(grp, def.nation, sgn * mx, wingY + dihedralY * 0.5, wingZ - 0.04, 0.24);
    }
  }

  const tailZ = tailCenterZ - 0.05;
  const hStabSpan = isTwin ? 4.4 : isIL2 ? 4.1 : wingSpan * 0.36;
  addBox(root, baseMat, hStabSpan, 0.16, 0.92, 0, 0.22, tailZ);

  const finMat = (isP51 || id === "bf109_e" || isTriplane) ? accentMat : baseMat;
  const finH   = isJug ? 1.65 : isP51 ? 1.56 : isTwin ? 1.60 : 1.42;
  addBox(tailFin, finMat,  0.18, finH,       1.12, 0, 0.22 + finH * 0.5, tailZ - 0.06);
  addBox(tailFin, teamMat, 0.22, finH * 0.34, 0.54, 0, 0.22 + finH * 0.72, tailZ - 0.38);
  if (isP51 || isJug) addBox(tailFin, baseMat, 0.14, 0.42, 0.95, 0, 0.58, tailZ + 0.92);

  for (const off of (def.gunOffsets || [])) {
    const barrelLen = def.damage >= 36 ? 1.15 : 0.78;
    const barrelW   = def.damage >= 36 ? 0.14 : 0.10;
    addBox(root, MAT_GUN_BARREL, barrelW, barrelW, barrelLen, off[0], off[1], off[2] + barrelLen * 0.25);
  }

  const propPivots = [];
  const engineSmokeOffsets = [];

  if (isTwin) {
    for (const sx of [-2.28, 2.28]) {
      addBox(root, baseMat,      1.02, 1.02, 2.60, sx, -0.10, 1.25);
      addBox(root, accentMat,    0.96, 0.96, 0.62, sx, -0.10, 2.86);
      addBox(root, MAT_RADIATOR, 0.72, 0.72, 0.12, sx, -0.10, 3.18);
      const pv = buildPropellerPivot(accentMat, sx, -0.10, 3.22, 3, 0.94);
      root.add(pv);
      propPivots.push(pv);
      engineSmokeOffsets.push(new THREE.Vector3(sx, -0.05, 1.9));
    }
  } else {
    const blades = (isJug || isP51 || id === "spitfire_mk9") ? 4 :
                   (isBiplane || isTriplane) ? 2 : 3;
    const spinMat = (isZero || id === "spitfire_mk1") ? MAT_DARK_STEEL : accentMat;
    const pv = buildPropellerPivot(spinMat, 0, 0.04, noseTipZ + 0.04, blades, isJug ? 1.12 : 1.0);
    root.add(pv);
    propPivots.push(pv);
    engineSmokeOffsets.push(new THREE.Vector3(0, 0.10, noseCenterZ));
  }

  const gearGroup = new THREE.Group();
  if (isTricycle) {
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.08, 0.16,  0,    -0.96,  2.35);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.54, 0.54,  0,    -1.48,  2.35);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.08, 0.18,  2.28, -0.96,  0.52);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.08, 0.18, -2.28, -0.96,  0.52);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62,  2.28, -1.48,  0.52);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62, -2.28, -1.48,  0.52);
  } else {
    const gearX = (isFw190 || isJug || isP51 || isIL2) ? 1.62 : is109 ? 0.96 : 1.15;
    const splay = is109 ? 0.18 : 0.0;
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.38, 0.16,  gearX, -1.16, 1.12, 0, 0, -splay);
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.38, 0.16, -gearX, -1.16, 1.12, 0, 0,  splay);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.68, 0.68,  gearX + splay * 0.6, -1.78, 1.12);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.68, 0.68, -gearX - splay * 0.6, -1.78, 1.12);
    addBox(gearGroup, MAT_DARK_STEEL, 0.12, 0.36, 0.12,  0, -0.36, tailZ);
    addBox(gearGroup, MAT_TIRE,       0.18, 0.32, 0.32,  0, -0.54, tailZ);
  }
  root.add(gearGroup);

  const fireOffsets = {
    wingL: new THREE.Vector3(innerHalf + 0.35, wingY + 0.12, wingZ),
    wingR: new THREE.Vector3(-(innerHalf + 0.35), wingY + 0.12, wingZ),
    tail:  new THREE.Vector3(0, 0.32, tailZ + 0.45),
    engine: engineSmokeOffsets
  };

  return {
    root,
    propPivots,
    engineSmokeOffsets,
    fireOffsets,
    gearGroup,
    wingLTip,
    wingRTip,
    tailFin,
    retractableGear: !(isBiplane || isTriplane)
  };
}
// ==================== BLOCKY EJECTION PARACHUTE & BALLISTIC BOMB SIGHT ====================
function buildParachuteMesh() {
  const g = new THREE.Group();
  addBox(g, MAT_CHUTE,      3.6, 0.35, 3.6,  0,    3.6, 0);
  addBox(g, MAT_CHUTE_TRIM, 2.4, 0.25, 2.4,  0,    3.9, 0);
  addBox(g, MAT_CHUTE,      0.35, 0.85, 3.6,  1.85, 3.15, 0);
  addBox(g, MAT_CHUTE,      0.35, 0.85, 3.6, -1.85, 3.15, 0);
  addBox(g, MAT_CHUTE,      3.6, 0.85, 0.35,  0,    3.15,  1.85);
  addBox(g, MAT_CHUTE,      3.6, 0.85, 0.35,  0,    3.15, -1.85);
  for (const [cx, cz] of [[1.1, 1.1], [-1.1, 1.1], [1.1, -1.1], [-1.1, -1.1]]) {
    addBox(g, MAT_CHUTE_CORD, 0.07, 2.6, 0.07, cx * 0.55, 1.9, cz * 0.55, cz * 0.28, 0, -cx * 0.28);
  }
  addBox(g, getSolidMat("#78350f"), 0.55, 0.78, 0.36, 0, 0.35, 0);
  addBox(g, getSolidMat("#e5b58d"), 0.42, 0.42, 0.42, 0, 0.94, 0);
  addBox(g, getSolidMat("#1e293b"), 0.22, 0.55, 0.24, -0.15, -0.28, 0);
  addBox(g, getSolidMat("#1e293b"), 0.22, 0.55, 0.24,  0.15, -0.28, 0);
  return g;
}

// Ground Circle with an "X" in the center showing exact inertia+gravity bomb impact point
function buildBombSightMarker() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });

  // Outer aiming circle
  const ringGeo = new THREE.RingGeometry(24, 28, 36);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMesh = new THREE.Mesh(ringGeo, mat);
  g.add(ringMesh);

  // Inner reference ring
  const innerGeo = new THREE.RingGeometry(4.5, 6.2, 24);
  innerGeo.rotateX(-Math.PI * 0.5);
  g.add(new THREE.Mesh(innerGeo, mat));

  // Crisp "X" right in the middle of the circle
  const barGeo = new THREE.PlaneGeometry(34, 3.0);
  barGeo.rotateX(-Math.PI * 0.5);
  const bar1 = new THREE.Mesh(barGeo, mat);
  bar1.rotation.y = Math.PI * 0.25;
  const bar2 = new THREE.Mesh(barGeo, mat);
  bar2.rotation.y = -Math.PI * 0.25;
  g.add(bar1, bar2);

  g.visible = false;
  return { group: g, mat };
}

// ==================== MAIN EXPORTED 3D FLIGHT & HANGAR WORLD CONTROLLER ====================
export function createHeavyAirWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.5, 5400);
  const hangarCamera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.2, 240);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7cb8e4);
  scene.fog = new THREE.FogExp2(0x9ec8e6, 0.00022);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x3b4d38, 1.15);
  const sun  = new THREE.DirectionalLight(0xfffbeb, 1.35);
  sun.position.set(800, 1400, 600);
  scene.add(hemi, sun);

  // Ballistic Bomb Sight (only shown to local bomber pilot)
  const bombSight = buildBombSightMarker();
  scene.add(bombSight.group);

  // Full 3D Airfield Hangar Scene (rendered directly onto main canvas while in Lobby)
  const fullHangar = buildFullHangarScene();
  let hangarPlaneId = null;
  let hangarBuiltObj = null;
  let hangarBrokenSmokeCd = 0;

  // Dynamic WWII Map Management
  let currentMapId = null;
  let currentMapObj = null;

  function setMap(mapId) {
    const m = getMapDef(mapId);
    if (currentMapId === m.id && currentMapObj) return;

    if (currentMapObj) {
      scene.remove(currentMapObj.group);
      currentMapObj.dispose();
      currentMapObj = null;
    }

    currentMapId = m.id;
    scene.background = new THREE.Color(m.skyColor || 0x7cb8e4);
    scene.fog = new THREE.FogExp2(m.fogColor || 0x9ec8e6, m.fogDensity || 0.00023);
    sun.color.setHex(m.sunColor || 0xfffbeb);

    const groundHex =
      m.biome === "desert" ? 0x8c734b :
      m.biome === "arctic" ? 0x7b90a6 :
      m.biome === "ocean"  ? 0x1e4d6b : 0x3b4d38;
    hemi.groundColor.setHex(groundHex);

    currentMapObj = buildAirspaceMap(m.id);
    scene.add(currentMapObj.group);
  }

  setMap("kursk_fields");

  // Offscreen Hover Miniature 3D Renderer (for Tech Tree corner tooltip!)
  let miniRenderer = null;
  let miniScene = null;
  let miniCamera = null;
  let miniHolder = null;
  let miniPlaneId = null;
  let miniProps = [];

  function renderHoverMiniPreview(destCanvas, aircraftId, yaw = 0.65) {
    if (!destCanvas || !aircraftId) return;
    const pw = destCanvas.width || 220;
    const ph = destCanvas.height || 140;
    if (!miniRenderer) {
      miniRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      miniRenderer.setPixelRatio(1);
      miniRenderer.setSize(pw, ph);
      miniScene = new THREE.Scene();
      miniScene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.50));
      const dl = new THREE.DirectionalLight(0xfffbeb, 1.35);
      dl.position.set(8, 12, 10);
      miniScene.add(dl);
      miniCamera = new THREE.PerspectiveCamera(38, pw / ph, 0.1, 120);
      miniHolder = new THREE.Group();
      miniScene.add(miniHolder);
    }

    if (miniPlaneId !== aircraftId) {
      miniPlaneId = aircraftId;
      miniHolder.clear();
      const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
      const built = buildBlockyPlaneMesh(aircraftId, "blue");
      miniProps = built.propPivots || [];
      miniHolder.add(built.root);

      const dist = def.shape === "heavy_bomber" ? 24.0 : def.shape === "twin_bomber" ? 18.2 : def.shape === "twin_engine" ? 14.5 : 12.4;
      miniCamera.position.set(0, dist * 0.30, dist);
      miniCamera.lookAt(0, 0.1, 0);
    }

    miniHolder.rotation.y = yaw;
    for (const pv of miniProps) pv.rotation.z += 0.25;
    miniRenderer.render(miniScene, miniCamera);

    const ctx = destCanvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(miniRenderer.domElement, 0, 0, pw, ph);
    }
  }

  // ==================== FULL-SCREEN 3D HANGAR RENDERER ====================
  function renderFullHangar(dt, aircraftId, orbitYaw = 0.65, orbitPitch = 0.22, isBroken = false) {
    const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;

    if (hangarPlaneId !== def.id || !hangarBuiltObj) {
      hangarPlaneId = def.id;
      fullHangar.planeHolder.clear();
      hangarBuiltObj = buildBlockyPlaneMesh(def.id, "blue");

      const isBomberMulti = def.shape === "heavy_bomber" || def.shape === "twin_bomber";
      const isTricycle = (def.groundPitch || 0) < 0.08;
      const sitY = isBomberMulti ? 2.38 : isTricycle ? 1.82 : 2.12;
      hangarBuiltObj.root.position.set(0, sitY, 0);
      hangarBuiltObj.root.rotation.x = -(def.groundPitch || 0);
      fullHangar.planeHolder.add(hangarBuiltObj.root);
    }

    // Idle gentle prop spin when airworthy; halted & tilted slightly if broken
    if (hangarBuiltObj) {
      if (!isBroken) {
        for (const pv of hangarBuiltObj.propPivots) pv.rotation.z += 5.5 * dt;
        hangarBuiltObj.root.rotation.z = 0;
      } else {
        hangarBuiltObj.root.rotation.z = 0.07; // Slight damaged lean on tarmac
        hangarBrokenSmokeCd -= dt;
      }
    }

    const radius =
      def.shape === "heavy_bomber" ? 21.5 :
      def.shape === "twin_bomber"  ? 16.8 :
      def.shape === "twin_engine"  ? 13.8 : 11.8;
    const clampedPitch = Math.max(0.08, Math.min(0.75, orbitPitch));
    const camX = Math.sin(orbitYaw) * Math.cos(clampedPitch) * radius;
    const camY = Math.max(1.8, Math.sin(clampedPitch) * radius + 2.1);
    const camZ = Math.cos(orbitYaw) * Math.cos(clampedPitch) * radius;

    hangarCamera.position.set(camX, camY, camZ);
    hangarCamera.lookAt(0, 1.8, 0);
    renderer.render(fullHangar.hScene, hangarCamera);
  }

  // ==================== ZERO-GC REUSABLE TRACER, BOMB & PARTICLE POOLS ====================
  const MAT_TRACER_BLUE   = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const MAT_TRACER_RED    = new THREE.MeshBasicMaterial({ color: 0xfb923c });
  const MAT_TRACER_CANNON = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const MAT_BOMB_BODY     = getSolidMat("#1e293b", 35);
  const MAT_BOMB_FIN      = getSolidMat("#eab308");

  const MAX_TRACERS = 160;
  const tracerPool = [];
  let tracerCursor = 0;
  for (let i = 0; i < MAX_TRACERS; i++) {
    const mesh = new THREE.Mesh(GEO_BOX, MAT_TRACER_BLUE);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    tracerPool.push({ mesh, active: false, vx: 0, vy: 0, vz: 0, age: 0, life: 1.85 });
  }

  const MAX_BOMBS = 48;
  const bombPool = [];
  let bombCursor = 0;
  for (let i = 0; i < MAX_BOMBS; i++) {
    const g = new THREE.Group();
    addBox(g, MAT_BOMB_BODY, 0.45, 0.45, 1.65, 0, 0, 0);
    addBox(g, MAT_BOMB_FIN,  0.70, 0.08, 0.45, 0, 0, -0.78);
    addBox(g, MAT_BOMB_FIN,  0.08, 0.70, 0.45, 0, 0, -0.78);
    g.visible = false;
    g.frustumCulled = false;
    scene.add(g);
    bombPool.push({ mesh: g, active: false, vx: 0, vy: 0, vz: 0, age: 0 });
  }

  const MAX_PARTICLES = 240;
  const particlePool = [];
  let particleCursor = 0;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.90 });
    const mesh = new THREE.Mesh(GEO_BOX, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    particlePool.push({ mesh, mat, active: false, vx: 0, vy: 0, vz: 0, size: 1, grow: 1.5, grav: 0, age: 0, life: 1 });
  }

  // Server-clock synchronized interpolation (immune to TCP burst bunching!)
  const INTERP_DELAY_MS = 120;
  let srvClockInit = false;
  let srvClockOffset = 0;

  const planeEnts  = new Map();
  const parachutes = [];
  let baseSmokeCd = 0;

  const camDirSmooth = new THREE.Vector3(0, 0, -1);
  let camDirInit = false;
  let buffetClock = 0;

  const tmpVec   = new THREE.Vector3();
  const tmpFwd   = new THREE.Vector3();
  const tmpUp    = new THREE.Vector3();
  const tmpAim   = new THREE.Vector3();
  const tmpLook  = new THREE.Vector3();
  const tmpFxPos = new THREE.Vector3();
  const tmpV0    = new THREE.Vector3();
  const tmpV1    = new THREE.Vector3();
  const tmpQ0    = new THREE.Quaternion();
  const tmpQ1    = new THREE.Quaternion();

  function resetMatch() {
    for (const ent of planeEnts.values()) scene.remove(ent.meshObj.root);
    planeEnts.clear();
    camDirInit = false;
    srvClockInit = false;
    srvClockOffset = 0;
    bombSight.group.visible = false;

    if (currentMapObj && currentMapObj.baseMeshes) {
      for (const bm of currentMapObj.baseMeshes.values()) {
        bm.alive = true;
        bm.hp = bm.maxHp;
        bm.intactGroup.visible = true;
        bm.ruinsGroup.visible = false;
      }
    }

    for (let i = 0; i < MAX_TRACERS; i++) {
      tracerPool[i].active = false;
      tracerPool[i].mesh.visible = false;
    }
    for (let i = 0; i < MAX_BOMBS; i++) {
      bombPool[i].active = false;
      bombPool[i].mesh.visible = false;
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      particlePool[i].active = false;
      particlePool[i].mesh.visible = false;
    }
    for (const ch of parachutes) scene.remove(ch.mesh);
    parachutes.length = 0;
  }

  function spawnTracer(teamIdx, isHeavy, x, y, z, vx, vy, vz) {
    const slot = tracerPool[tracerCursor];
    tracerCursor = (tracerCursor + 1) % MAX_TRACERS;

    const m = slot.mesh;
    m.material = isHeavy ? MAT_TRACER_CANNON : (teamIdx === 0 ? MAT_TRACER_BLUE : MAT_TRACER_RED);
    m.scale.set(isHeavy ? 0.28 : 0.16, isHeavy ? 0.28 : 0.16, isHeavy ? 5.6 : 4.2);
    m.position.set(x, y, z);
    m.lookAt(x + vx, y + vy, z + vz);
    m.visible = true;

    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = 1.85;
  }

  function spawnBomb(x, y, z, vx, vy, vz) {
    const slot = bombPool[bombCursor];
    bombCursor = (bombCursor + 1) % MAX_BOMBS;

    slot.mesh.position.set(x, y, z);
    slot.mesh.lookAt(x + vx, y + vy, z + vz);
    slot.mesh.visible = true;
    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
  }

  function spawnParticle(x, y, z, vx, vy, vz, size, hex, life, grow = 1.6, grav = 0) {
    const slot = particlePool[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;

    slot.mat.color.setHex(hex);
    slot.mat.opacity = 0.90;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(size);
    slot.mesh.visible = true;

    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.size = size;
    slot.grow = grow;
    slot.grav = grav;
    slot.age = 0;
    slot.life = life;
  }

  function spawnParachute(x, y, z) {
    if (parachutes.length > 10) {
      const old = parachutes.shift();
      scene.remove(old.mesh);
    }
    const mesh = buildParachuteMesh();
    mesh.position.set(x, y, z);
    scene.add(mesh);
    parachutes.push({
      mesh,
      vx: (Math.random() - 0.5) * 4,
      vz: (Math.random() - 0.5) * 4,
      phase: Math.random() * Math.PI * 2,
      age: 0,
      life: 16.0
    });
  }

  function spawnExplosion(x, y, z) {
    for (let i = 0; i < 18; i++) {
      const isFire = i < 10;
      const spd = isFire ? (12 + Math.random() * 24) : (16 + Math.random() * 34);
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.35) * Math.PI;
      const vx = Math.cos(a) * Math.cos(el) * spd;
      const vy = Math.sin(el) * spd + 8;
      const vz = Math.sin(a) * Math.cos(el) * spd;
      spawnParticle(
        x, y, z, vx, vy, vz,
        isFire ? (1.8 + Math.random() * 2.4) : (1.1 + Math.random() * 1.6),
        isFire ? (i % 2 === 0 ? 0xf97316 : 0xfef08a) : 0x27272a,
        isFire ? (0.65 + Math.random() * 0.45) : (1.3 + Math.random() * 0.8),
        isFire ? 2.4 : 1.5,
        0
      );
    }
  }

  function spawnBombExplosion(x, y, z, isWater = false) {
    if (isWater) {
      spawnWaterSplash(x, y, z);
      return;
    }
    for (let i = 0; i < 28; i++) {
      const isFire = i < 14;
      const a = Math.random() * Math.PI * 2;
      const horiz = (isFire ? 8 : 14) + Math.random() * 28;
      const vy = (isFire ? 18 : 26) + Math.random() * 34;
      spawnParticle(
        x + (Math.random() - 0.5) * 6,
        y + 1.5,
        z + (Math.random() - 0.5) * 6,
        Math.cos(a) * horiz,
        vy,
        Math.sin(a) * horiz,
        isFire ? (4.2 + Math.random() * 3.8) : (3.6 + Math.random() * 3.2),
        isFire ? (i % 2 === 0 ? 0xf97316 : 0xfef08a) : 0x1c1917,
        isFire ? (0.95 + Math.random() * 0.55) : (2.2 + Math.random() * 1.1),
        isFire ? 2.2 : 2.6,
        isFire ? 10 : 6
      );
    }
  }

  function spawnWaterSplash(x, y, z) {
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const horiz = 4 + Math.random() * 18;
      const vy = i < 10 ? (22 + Math.random() * 24) : (10 + Math.random() * 16);
      const col = i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xe0f2fe : 0x7dd3fc;
      spawnParticle(
        x + (Math.random() - 0.5) * 3,
        y + 0.5,
        z + (Math.random() - 0.5) * 3,
        Math.cos(a) * horiz,
        vy,
        Math.sin(a) * horiz,
        1.6 + Math.random() * 2.2,
        col,
        0.95 + Math.random() * 0.65,
        1.8,
        24.0
      );
    }
  }

  function emitPartFireFx(ent, localOffset) {
    tmpFxPos.copy(localOffset).applyQuaternion(ent.curQuat).add(ent.curPos);
    const flameHex = Math.random() < 0.45 ? 0xfef08a : 0xf97316;
    spawnParticle(
      tmpFxPos.x + (Math.random() - 0.5) * 0.45,
      tmpFxPos.y + (Math.random() - 0.5) * 0.35,
      tmpFxPos.z + (Math.random() - 0.5) * 0.45,
      ent.vel.x * 0.12 + (Math.random() - 0.5) * 3,
      ent.vel.y * 0.12 + 2.5 + Math.random() * 2,
      ent.vel.z * 0.12 + (Math.random() - 0.5) * 3,
      0.92 + Math.random() * 0.45,
      flameHex,
      0.26 + Math.random() * 0.14,
      1.35,
      0
    );
    if (Math.random() < 0.65) {
      spawnParticle(
        tmpFxPos.x, tmpFxPos.y + 0.2, tmpFxPos.z,
        (Math.random() - 0.5) * 4, 3.0 + Math.random() * 2.5, (Math.random() - 0.5) * 4,
        1.15,
        0x18181b,
        1.15 + Math.random() * 0.35,
        2.3,
        0
      );
    }
  }

  function syncBasesVisual(basesList) {
    if (!currentMapObj || !currentMapObj.baseMeshes || !Array.isArray(basesList)) return;
    for (const b of basesList) {
      const bm = currentMapObj.baseMeshes.get(b.id);
      if (!bm) continue;
      bm.hp = b.hp;
      bm.maxHp = b.maxHp || HA_CONFIG.baseMaxHp;
      bm.alive = b.hp > 0;
      bm.intactGroup.visible = bm.alive;
      bm.ruinsGroup.visible = !bm.alive;
    }
  }

  function syncFrame(frame) {
    if (!frame || !Array.isArray(frame.planes)) return;
    const rxNow = performance.now();

    if (Array.isArray(frame.bases)) {
      syncBasesVisual(frame.bases);
    }

    const snapTime = Number.isFinite(frame.st) ? frame.st : rxNow;
    const measuredOffset = rxNow - snapTime;
    if (!srvClockInit || Math.abs(measuredOffset - srvClockOffset) > 650) {
      srvClockOffset = measuredOffset;
      srvClockInit = true;
    } else {
      srvClockOffset += (measuredOffset - srvClockOffset) * 0.06;
    }

    const seen = new Set();
    for (const p of frame.planes) {
      seen.add(p.id);
      const qLen = Math.hypot(p.qx, p.qy, p.qz, p.qw) || 1;
      const snap = {
        t: snapTime,
        x: p.x, y: p.y, z: p.z,
        qx: p.qx / qLen, qy: p.qy / qLen, qz: p.qz / qLen, qw: p.qw / qLen,
        vx: p.vx, vy: p.vy, vz: p.vz
      };

      let ent = planeEnts.get(p.id);
      if (!ent) {
        const meshObj = buildBlockyPlaneMesh(p.ac, p.team);
        meshObj.root.position.set(p.x, p.y, p.z);
        const q = new THREE.Quaternion(snap.qx, snap.qy, snap.qz, snap.qw);
        meshObj.root.quaternion.copy(q);
        scene.add(meshObj.root);
        ent = {
          id: p.id,
          meshObj,
          data: p,
          curPos: new THREE.Vector3(p.x, p.y, p.z),
          curQuat: q.clone(),
          vel: new THREE.Vector3(p.vx, p.vy, p.vz),
          snaps: [snap],
          smokeCd: 0,
          fireCd: 0,
          gearAnim: p.gd ? 1 : 0
        };
        planeEnts.set(p.id, ent);
      } else {
        const prevSnap = ent.snaps[ent.snaps.length - 1];
        const jumpDist = prevSnap ? Math.hypot(p.x - prevSnap.x, p.z - prevSnap.z) : 0;
        const respawned = (!ent.data.alive && p.alive) || jumpDist > 220;

        ent.data = p;
        ent.vel.set(p.vx, p.vy, p.vz);

        if (respawned) {
          ent.snaps.length = 0;
          ent.snaps.push(snap);
          ent.curPos.set(p.x, p.y, p.z);
          ent.curQuat.set(snap.qx, snap.qy, snap.qz, snap.qw);
          ent.gearAnim = p.gd ? 1 : 0;
        } else if (!prevSnap || snap.t > prevSnap.t) {
          ent.snaps.push(snap);
          while (ent.snaps.length > 14 || (ent.snaps.length > 2 && snapTime - ent.snaps[0].t > 900)) {
            ent.snaps.shift();
          }
        }
      }
      ent.meshObj.root.visible = Boolean(p.alive);
    }

    for (const [id, ent] of Array.from(planeEnts.entries())) {
      if (!seen.has(id)) {
        scene.remove(ent.meshObj.root);
        planeEnts.delete(id);
      }
    }

    // Compact events: [0=shot], [1=hit], [2=eject], [3=bomb_drop], [4=bomb_explode]
    for (const ev of (frame.events || [])) {
      if (Array.isArray(ev)) {
        const kind = ev[0];
        if (kind === 0) {
          spawnTracer(ev[1], ev[2] === 1, ev[3], ev[4], ev[5], ev[6], ev[7], ev[8]);
        } else if (kind === 1) {
          for (let i = 0; i < 4; i++) {
            spawnParticle(
              ev[1], ev[2], ev[3],
              (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18,
              0.55, i % 2 === 0 ? 0xfef08a : 0xf97316, 0.35, 1.4, 0
            );
          }
        } else if (kind === 2) {
          spawnParachute(ev[1], ev[2], ev[3]);
        } else if (kind === 3) {
          spawnBomb(ev[2], ev[3], ev[4], ev[5], ev[6], ev[7]);
        } else if (kind === 4) {
          spawnBombExplosion(ev[1], ev[2], ev[3], ev[4] === 1);
        }
      }
    }
  }

  function sampleRemoteEntityPose(ent, renderTime, dt) {
    const snaps = ent.snaps;
    const len = snaps.length;
    if (len === 0) return;
    if (len === 1) {
      const s = snaps[0];
      ent.curPos.set(s.x, s.y, s.z);
      ent.curQuat.set(s.qx, s.qy, s.qz, s.qw);
      return;
    }

    const first = snaps[0];
    const last = snaps[len - 1];

    if (renderTime <= first.t) {
      ent.curPos.set(first.x, first.y, first.z);
      ent.curQuat.set(first.qx, first.qy, first.qz, first.qw);
      return;
    }

    if (renderTime >= last.t) {
      const extraSec = Math.min((renderTime - last.t) / 1000, 0.22);
      tmpV0.set(
        last.x + last.vx * extraSec,
        last.y + last.vy * extraSec,
        last.z + last.vz * extraSec
      );
      tmpQ0.set(last.qx, last.qy, last.qz, last.qw);
      const blend = 1 - Math.exp(-15 * dt);
      ent.curPos.lerp(tmpV0, blend);
      ent.curQuat.slerp(tmpQ0, blend);
      return;
    }

    for (let i = len - 2; i >= 0; i--) {
      const s0 = snaps[i];
      const s1 = snaps[i + 1];
      if (renderTime >= s0.t && renderTime <= s1.t) {
        const span = Math.max(1, s1.t - s0.t);
        const alpha = (renderTime - s0.t) / span;
        tmpV0.set(s0.x, s0.y, s0.z);
        tmpV1.set(s1.x, s1.y, s1.z);
        ent.curPos.lerpVectors(tmpV0, tmpV1, alpha);

        tmpQ0.set(s0.qx, s0.qy, s0.qz, s0.qw);
        tmpQ1.set(s1.qx, s1.qy, s1.qz, s1.qw);
        ent.curQuat.slerpQuaternions(tmpQ0, tmpQ1, alpha);
        return;
      }
    }
  }

  function render(dt, myId, aimDir, camControl = {}, localPred = null) {
    const mapId = currentMapId || "kursk_fields";
    const renderTime = (srvClockInit ? (performance.now() - srvClockOffset) : performance.now()) - INTERP_DELAY_MS;
    buffetClock += dt;

    // 1. Update all planes
    for (const ent of planeEnts.values()) {
      const p = ent.data;
      if (!p.alive) continue;

      const isLocalPred = Boolean(localPred && ent.id === myId && localPred.alive);

      if (isLocalPred) {
        ent.curPos.set(localPred.x, localPred.y, localPred.z);
        ent.curQuat.set(localPred.q.x, localPred.q.y, localPred.q.z, localPred.q.w).normalize();
        ent.vel.set(localPred.vx, localPred.vy, localPred.vz);
      } else {
        sampleRemoteEntityPose(ent, renderTime, dt);
      }

      ent.meshObj.root.position.copy(ent.curPos);
      ent.meshObj.root.quaternion.copy(ent.curQuat);

      const pt = Array.isArray(p.pt) ? p.pt : [100, 100, 100, 100];
      const wingLHp  = pt[0];
      const wingRHp  = pt[1];
      const tailHp   = pt[2];
      const engineHp = pt[3];

      ent.meshObj.wingLTip.visible = wingLHp > 0;
      ent.meshObj.wingRTip.visible = wingRHp > 0;
      ent.meshObj.tailFin.visible  = tailHp > 0;

      const thrVal = isLocalPred ? localPred.throttle : (p.thr || 0);
      const rpm = engineHp <= 0 ? 2.2 : (8 + thrVal * 44 * (0.4 + 0.6 * (engineHp / 100)));
      for (const pv of ent.meshObj.propPivots) pv.rotation.z += rpm * dt;

      const gearDownVal = isLocalPred ? localPred.gearDown : Boolean(p.gd);
      if (p.gb) {
        ent.gearAnim = 0;
        ent.meshObj.gearGroup.visible = false;
      } else if (!ent.meshObj.retractableGear) {
        ent.gearAnim = 1;
        ent.meshObj.gearGroup.visible = true;
        ent.meshObj.gearGroup.scale.y = 1;
        ent.meshObj.gearGroup.position.y = 0;
      } else {
        const tgtG = gearDownVal ? 1 : 0;
        const stepG = 1.65 * dt;
        if (ent.gearAnim < tgtG) ent.gearAnim = Math.min(tgtG, ent.gearAnim + stepG);
        else if (ent.gearAnim > tgtG) ent.gearAnim = Math.max(tgtG, ent.gearAnim - stepG);

        ent.meshObj.gearGroup.visible = ent.gearAnim > 0.04;
        ent.meshObj.gearGroup.scale.y = Math.max(0.05, ent.gearAnim);
        ent.meshObj.gearGroup.position.y = (1 - ent.gearAnim) * 0.65;
      }

      const fm = p.fm || 0;
      if (fm > 0) {
        ent.fireCd -= dt;
        if (ent.fireCd <= 0) {
          ent.fireCd = 0.052;
          const fo = ent.meshObj.fireOffsets;
          if (fm & 1) emitPartFireFx(ent, fo.wingL);
          if (fm & 2) emitPartFireFx(ent, fo.wingR);
          if (fm & 4) emitPartFireFx(ent, fo.tail);
          if (fm & 8) {
            const engArr = fo.engine;
            emitPartFireFx(ent, engArr[Math.floor(Math.random() * engArr.length)]);
          }
        }
      } else {
        const hpRatio = p.hp / Math.max(1, p.mhp);
        const engineBad = engineHp < 65;
        if (hpRatio < 0.58 || engineBad) {
          ent.smokeCd -= dt;
          if (ent.smokeCd <= 0) {
            const critical = hpRatio < 0.30 || engineHp <= 25;
            ent.smokeCd = critical ? 0.065 : 0.12;
            const smokeOffs = ent.meshObj.engineSmokeOffsets;
            const chosenOff = smokeOffs[Math.floor(Math.random() * smokeOffs.length)];
            tmpFxPos.copy(chosenOff).applyQuaternion(ent.curQuat).add(ent.curPos);
            spawnParticle(
              tmpFxPos.x + (Math.random() - 0.5) * 0.5,
              tmpFxPos.y + (Math.random() - 0.5) * 0.4,
              tmpFxPos.z + (Math.random() - 0.5) * 0.5,
              (Math.random() - 0.5) * 3, 2.2 + Math.random() * 2, (Math.random() - 0.5) * 3,
              1.05, critical ? 0x1f2937 : 0x94a3b8, 1.25, 2.4, 0
            );
          }
        }
      }
    }

    // 2. Emit rising dark smoke from damaged / destroyed strategic bases
    if (currentMapObj && currentMapObj.baseMeshes) {
      baseSmokeCd -= dt;
      if (baseSmokeCd <= 0) {
        baseSmokeCd = 0.24;
        for (const bm of currentMapObj.baseMeshes.values()) {
          if (!bm.alive || bm.hp < bm.maxHp * 0.65) {
            spawnParticle(
              bm.x + (Math.random() - 0.5) * 26,
              bm.y + 4,
              bm.z + (Math.random() - 0.5) * 26,
              (Math.random() - 0.5) * 4,
              10 + Math.random() * 8,
              (Math.random() - 0.5) * 4,
              bm.alive ? 3.5 : 5.5,
              bm.alive ? 0x374151 : 0x18181b,
              2.6,
              2.4,
              0
            );
          }
        }
      }
    }

    // 3. Step Pooled Bullet Tracers
    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = tracerPool[i];
      if (!tr.active) continue;
      tr.age += dt;
      if (tr.age >= tr.life) {
        tr.active = false;
        tr.mesh.visible = false;
      } else {
        tr.vy -= 9.81 * dt;
        const pos = tr.mesh.position;
        pos.x += tr.vx * dt;
        pos.y += tr.vy * dt;
        pos.z += tr.vz * dt;
        if (pos.y <= sampleSurfaceHeight(pos.x, pos.z, mapId)) {
          tr.active = false;
          tr.mesh.visible = false;
        }
      }
    }

    // 4. Step Pooled Falling Inertia Bombs (pitching downward along velocity vector)
    const bDrag = HA_CONFIG.bombDrag;
    const bGrav = HA_CONFIG.bombGravity;
    for (let i = 0; i < MAX_BOMBS; i++) {
      const b = bombPool[i];
      if (!b.active) continue;
      b.age += dt;
      const spd = Math.hypot(b.vx, b.vy, b.vz);
      if (spd > 0.1 && bDrag > 0) {
        const f = Math.max(0, 1 - bDrag * spd * dt);
        b.vx *= f; b.vy *= f; b.vz *= f;
      }
      b.vy -= bGrav * dt;
      const pos = b.mesh.position;
      pos.x += b.vx * dt;
      pos.y += b.vy * dt;
      pos.z += b.vz * dt;
      b.mesh.lookAt(pos.x + b.vx, pos.y + b.vy, pos.z + b.vz);
      if (b.age > 24 || pos.y <= sampleSurfaceHeight(pos.x, pos.z, mapId)) {
        b.active = false;
        b.mesh.visible = false;
      }
    }

    // 5. Step Pooled Particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const pt = particlePool[i];
      if (!pt.active) continue;
      pt.age += dt;
      if (pt.age >= pt.life) {
        pt.active = false;
        pt.mesh.visible = false;
      } else {
        const frac = pt.age / pt.life;
        if (pt.grav) pt.vy -= pt.grav * dt;
        const pos = pt.mesh.position;
        pos.x += pt.vx * dt;
        pos.y += pt.vy * dt;
        pos.z += pt.vz * dt;
        pt.mesh.scale.setScalar(pt.size * (1 + frac * pt.grow));
        pt.mat.opacity = Math.max(0, 0.90 * (1 - frac));
      }
    }

    // 6. Step Descending Parachutes
    for (let i = parachutes.length - 1; i >= 0; i--) {
      const ch = parachutes[i];
      ch.age += dt;
      const gY = sampleSurfaceHeight(ch.mesh.position.x, ch.mesh.position.z, mapId) + 1.0;
      if (ch.mesh.position.y > gY) {
        ch.mesh.position.y = Math.max(gY, ch.mesh.position.y - 8.5 * dt);
        ch.mesh.position.x += ch.vx * dt;
        ch.mesh.position.z += ch.vz * dt;
        ch.mesh.rotation.z = Math.sin(ch.age * 2.2 + ch.phase) * 0.14;
      } else {
        ch.mesh.rotation.z *= 0.85;
      }
      if (ch.age >= ch.life) {
        scene.remove(ch.mesh);
        parachutes.splice(i, 1);
      }
    }

    // 7. Ballistic Ground Bomb Sight Circle + "X" (ONLY visible for the bomber owner!)
    const myEnt = planeEnts.get(myId);
    if (myEnt && myEnt.data.alive && !myEnt.data.onG && (myEnt.data.bombs || 0) > 0) {
      const pPos = myEnt.curPos;
      const pVel = myEnt.vel;
      tmpUp.set(0, 1, 0).applyQuaternion(myEnt.curQuat).normalize();
      const imp = computeBombImpactPoint(
        pPos.x - tmpUp.x * 1.4,
        pPos.y - tmpUp.y * 1.4,
        pPos.z - tmpUp.z * 1.4,
        pVel.x,
        pVel.y - 1.5,
        pVel.z,
        mapId
      );
      bombSight.group.position.set(imp.x, imp.y + 0.75, imp.z);
      // Scale slightly at high altitudes so the circle + X stays crystal clear
      const agl = Math.max(20, pPos.y - imp.y);
      const sightScale = Math.max(0.85, Math.min(2.1, 0.85 + (agl / 650) * 0.95));
      bombSight.group.scale.setScalar(sightScale);
      bombSight.group.visible = true;

      // Turn bright green when impact circle locks onto an alive enemy base!
      let onEnemyBase = false;
      if (currentMapObj && currentMapObj.baseMeshes) {
        for (const bm of currentMapObj.baseMeshes.values()) {
          if (bm.alive && bm.team !== myEnt.data.team) {
            if (Math.hypot(imp.x - bm.x, imp.z - bm.z) <= 68) {
              onEnemyBase = true;
              break;
            }
          }
        }
      }
      bombSight.mat.color.setHex(onEnemyBase ? 0x4ade80 : 0xfacc15);
    } else {
      bombSight.group.visible = false;
    }

    // 8. Chase / Cockpit / Defensive Gunner Camera
    if (myEnt) {
      const pPos = myEnt.curPos;
      const pQuat = myEnt.curQuat;
      const myDef = AIRCRAFT[myEnt.data.ac] || AIRCRAFT.sopwith_camel;
      const isAlive = Boolean(myEnt.data.alive);
      const isGunner = Boolean(camControl.gunnerMode) && isAlive;
      const isCockpit = Boolean(camControl.cockpit) && isAlive && !isGunner;
      myEnt.meshObj.root.visible = isAlive && !isCockpit;

      tmpFwd.set(0, 0, 1).applyQuaternion(pQuat).normalize();
      tmpUp.set(0, 1, 0).applyQuaternion(pQuat).normalize();

      if (isCockpit) {
        camera.position.copy(pPos).addScaledVector(tmpUp, 1.08).addScaledVector(tmpFwd, 0.45);
        camera.up.copy(tmpUp);
        tmpLook.copy(camera.position).addScaledVector(tmpFwd, 250);
        camera.lookAt(tmpLook);
      } else {
        const lookVec = camControl.freeLookDir || aimDir || { x: tmpFwd.x, y: tmpFwd.y, z: tmpFwd.z };
        tmpAim.set(lookVec.x, lookVec.y, lookVec.z).normalize();

        if (!camDirInit) {
          camDirSmooth.copy(tmpAim);
          camDirInit = true;
        } else {
          const dirBlend = 1 - Math.exp(-26 * dt);
          camDirSmooth.lerp(tmpAim, dirBlend).normalize();
        }

        const baseDist =
          myDef.shape === "heavy_bomber" ? 26.5 :
          myDef.shape === "twin_bomber"  ? 21.0 : 16.5;
        const chaseDist = !isAlive ? 30.0 : isGunner ? (baseDist * 0.78) : baseDist;
        const yOff = isGunner ? 5.2 : (myDef.shape === "heavy_bomber" ? 5.0 : 3.6);

        let camX = pPos.x - camDirSmooth.x * chaseDist;
        let camY = pPos.y - camDirSmooth.y * chaseDist + yOff;
        let camZ = pPos.z - camDirSmooth.z * chaseDist;

        const gY = sampleSurfaceHeight(camX, camZ, mapId) + 2.2;
        if (camY < gY) camY = gY;

        const stlVal = isAlive ? (localPred ? (localPred.stalling || 0) : (myEnt.data.stl || 0)) : 0;
        if (stlVal > 0.30) {
          const amp = (stlVal - 0.30) * 0.24;
          camX += Math.sin(buffetClock * 23.0) * amp;
          camY += Math.cos(buffetClock * 29.0) * amp;
        }

        camera.position.set(camX, camY, camZ);
        camera.up.set(0, 1, 0);
        tmpLook.copy(pPos).addScaledVector(camDirSmooth, 120);
        camera.lookAt(tmpLook);
      }
    }

    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  function projectToScreen(wx, wy, wz) {
    tmpVec.set(wx, wy, wz);
    const dist = camera.position.distanceTo(tmpVec);
    tmpVec.project(camera);
    const inFront = tmpVec.z >= -1 && tmpVec.z <= 1;
    return {
      x: (tmpVec.x * 0.5 + 0.5) * window.innerWidth,
      y: (-tmpVec.y * 0.5 + 0.5) * window.innerHeight,
      visible: inFront,
      dist
    };
  }

  function getPlaneRenderState(id) {
    const ent = planeEnts.get(id);
    if (!ent) return null;
    tmpFwd.set(0, 0, 1).applyQuaternion(ent.curQuat).normalize();
    return {
      x: ent.curPos.x,
      y: ent.curPos.y,
      z: ent.curPos.z,
      fwdX: tmpFwd.x,
      fwdY: tmpFwd.y,
      fwdZ: tmpFwd.z,
      data: ent.data
    };
  }

  function resize() {
    const aspect = window.innerWidth / window.innerHeight;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    hangarCamera.aspect = aspect;
    hangarCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    setMap,
    resetMatch,
    syncFrame,
    spawnTracer,
    spawnBomb,
    spawnExplosion,
    spawnBombExplosion,
    spawnWaterSplash,
    spawnParachute,
    render,
    renderFullHangar,
    renderHoverMiniPreview,
    projectToScreen,
    getPlaneRenderState,
    resize
  };
}
