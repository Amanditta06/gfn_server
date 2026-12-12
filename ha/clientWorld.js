// =========================================================================
// ha/clientWorld.js — HEAVY AIR 3D Engine (Three.js • Zero-Lag Blocky Style)
// Tiers I–X • Airfield AAA 3D Batteries • Synced Radar Clouds • Silver Skins
// Authentic Prop Silhouettes (Gull-Wing Corsair/Stuka, Twin-Boom P-38, Pusher Shinden)
// Differentiated Jets & Swing-Wings • Live Projectile Origin Anchoring (Part 1/2)
// =========================================================================

import * as THREE from "three";
import { optimizeAircraftMesh, disposeAircraftMesh } from "./meshOptimize.js";
import { applyGearLegs } from "./gearAnim.js";
import { getPaintMaterials } from "./aircraftPaint.js";
import { buildAircraftFromSpec as buildSpecBlocky, specDims, hasAircraftModel } from "./aircraftModels.js";
import { buildAircraftFromSpec as buildSpecSculpt } from "./aircraftModels2.js";
// Sculpt (smooth) models are the DEFAULT now. Force the old blocky models with ?sculpt=0 (or localStorage.ha_sculpt = "0").
const USE_SCULPT = (() => { try { if (/[?&]sculpt=0/.test(location.search) || localStorage.getItem("ha_sculpt") === "0") return false; if (/[?&]sculpt=1/.test(location.search)) return true; } catch (e) {} return Q.sculpt; })();
const buildAircraftFromSpec = (...a) => (USE_SCULPT ? buildSpecSculpt : buildSpecBlocky)(...a);
import { patchLitShaders, applyToneMapping, createSkyDome, createBlobShadows } from "./shaderBoost.js";
import { patchTerrainMaterial, patchWaterMaterial, createGroundFx } from "./groundFx.js";
import { createWeatherFx } from "./weatherFx.js";
import { structMat } from "./structTex.js";
import { buildOrdnance, updateOrdnance, removeOrdnance } from "./ordnanceVis.js";
import { createParticleRenderer, setFxTime, buildExhaustPlume, setExhaustPlume, buildVaporCone as buildVaporConeFx } from "./particleFx.js";
import { Q } from "./quality.js";
import { buildSurfaceCanvas, createChunkedTerrain, createRibbons, createForestField, createTowns, buildRoadDistGrid, setTreeNearRadius } from "./terrainRender.js";
import { buildRoadNetwork } from "./maproads.js";
import { MAPGEO } from "./mapgeo.js";

if (Q.boost) patchLitShaders(); // top/bottom shading + rim light on every Lambert/Phong material (must precede first compile; skipped on Low)
import {
  HA_CONFIG,
  TEAM_BASES,
  AIRCRAFT,
  AIRCRAFT_SKINS,
  getMapDef,
  getAirfieldAaRange,
  getRunwayAt,
  gearCompression,
  gearDepthAt,
  tailPitchLimit,
  tailContactPoint,
  flapStageTarget,
  noise2D,
  getTerrainBuild,
  sampleTerrainHeight,
  sampleSurfaceHeight,
  isWaterAt,
  computeBombImpactPoint
} from "./catalog.js";

const GEO_BOX = new THREE.BoxGeometry(1, 1, 1);

// Shared geometries for Jet Afterburners & Prandtl-Glauert Transonic Vapor Cloud Cone
const GEO_AB_OUTER = new THREE.ConeGeometry(0.42, 3.2, 8, 1, true);
GEO_AB_OUTER.rotateX(-Math.PI * 0.5);
GEO_AB_OUTER.translate(0, 0, -1.6);

const GEO_AB_INNER = new THREE.ConeGeometry(0.24, 2.0, 8, 1, true);
GEO_AB_INNER.rotateX(-Math.PI * 0.5);
GEO_AB_INNER.translate(0, 0, -1.0);

const GEO_VAPOR_OUTER = new THREE.ConeGeometry(5.8, 7.6, 18, 1, true);
GEO_VAPOR_OUTER.rotateX(Math.PI * 0.5);

const GEO_VAPOR_INNER = new THREE.ConeGeometry(4.0, 5.2, 16, 1, true);
GEO_VAPOR_INNER.rotateX(Math.PI * 0.5);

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

function resolveAircraftColors(def, skinId = "default") {
  let colorBase = def.colorBase || (def.isJet ? "#64748b" : "#576574");
  let colorAccent = def.colorAccent || "#eab308";

  if (skinId && skinId !== "default") {
    const skins = AIRCRAFT_SKINS[def.id];
    if (Array.isArray(skins)) {
      const found = skins.find((s) => s.id === skinId);
      if (found) {
        if (found.colorBase) colorBase = found.colorBase;
        if (found.colorAccent) colorAccent = found.colorAccent;
      }
    }
  }
  return { colorBase, colorAccent };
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

const MAT_HANGAR_WALL = structMat("wall", "roof", 0xf4f7fb);       // corrugated cladding (world-space textured, see structTex.js)
const MAT_HANGAR_ROOF = structMat("roof", "roof", 0xc9d1dd);
const MAT_CONCRETE    = structMat("concrete", "concrete", 0xffffff);
const MAT_PAD         = structMat("concrete", "concrete", 0xb4bbc6);
const MAT_STEEL_PLATE = structMat("steel", "steel", 0x7a889c);     // doors, pylons
const MAT_TANK        = structMat("steel", "steel", 0xffffff);
const MAT_CONTAINER_A = structMat("wall", "roof", 0xe0654a);
const MAT_CONTAINER_B = structMat("wall", "roof", 0x4f8fb4);
const MAT_CONTAINER_C = structMat("wall", "roof", 0x8da05a);
const MAT_HANGAR_BEAM = getSolidMat("#242c37", 25);
const MAT_GLASS = new THREE.MeshPhongMaterial({
  color: "#7dd3fc",
  specular: 0xffffff,
  shininess: 95,
  transparent: true,
  opacity: 0.78,
  depthWrite: true
});
const MAT_STEALTH_GLASS = new THREE.MeshPhongMaterial({
  color: "#f59e0b",
  specular: 0xfef3c7,
  shininess: 110,
  transparent: true,
  opacity: 0.80,
  depthWrite: true
});
const MAT_DARK_STEEL = getSolidMat("#1e293b", 40);
const MAT_NOZZLE     = getSolidMat("#0f172a", 65);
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
const MAT_CRATE      = structMat("wood", "wood", 0xd8c0a0);
const MAT_SANDBAG    = structMat("sandbag", "sandbag", 0xffffff);
const MAT_DRUM_RED   = structMat("steel", "steel", 0xb8473c);
const MAT_DRUM_OLIVE = structMat("steel", "steel", 0x6c7e4f);
const MAT_RUINS      = structMat("scorch", "scorch", 0x9a9a9a);
const MAT_SCORCH     = structMat("scorch", "scorch", 0x777777);
const MAT_CHUTE      = getSolidMat("#f8fafc");
const MAT_CHUTE_TRIM = getSolidMat("#f97316");
const MAT_CHUTE_CORD = getSolidMat("#cbd5e1");

const MAT_AB_ORANGE = new THREE.MeshBasicMaterial({
  color: 0xf97316, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false
});
const MAT_AB_BLUE = new THREE.MeshBasicMaterial({
  color: 0x38bdf8, transparent: true, opacity: 0.90, side: THREE.DoubleSide, depthWrite: false
});
const MAT_AB_CORE = new THREE.MeshBasicMaterial({
  color: 0xfef9c3, transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: false
});

// ==================== PROCEDURAL 512x512 MULTI-BIOME MAP TEXTURE (CACHED FOR 3D & BRIEFING MAP) ====================
function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }
function lerpRgb(out, r1, g1, b1, r2, g2, b2, t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = r1 + (r2 - r1) * c;
  out[1] = g1 + (g2 - g1) * c;
  out[2] = b1 + (b2 - b1) * c;
}

// Shoreline colouring WITHOUT a hard colour step at the water line (the 3D water plane draws the exact shore where it cuts the terrain):
// under water the beach colour continues (wet), fades to the shallow tint over ~1.6 m of depth and to the deep tint over `deepAt` m.
const SHORE_TMP = [0, 0, 0];
function shoreUnder(out, depth, sr, sg, sb, shR, shG, shB, dpR, dpG, dpB, deepAt) {
  const k = Math.min(1, depth / 1.6), a = k * k * (3 - 2 * k);
  const d = Math.min(1, depth / deepAt);
  out[0] = (sr * 0.82) + (shR - sr * 0.82) * a; out[1] = (sg * 0.82) + (shG - sg * 0.82) * a; out[2] = (sb * 0.82) + (shB - sb * 0.82) * a;
  out[0] += (dpR - out[0]) * d; out[1] += (dpG - out[1]) * d; out[2] += (dpB - out[2]) * d;
}
// damp (wet sand) just above the water line, fading out over ~1.5 m of height
function shoreWet(out, h, wl) {
  const t = 1 - Math.min(1, Math.max(0, (h - wl) / 1.5));
  const f = 1 - 0.16 * t * t * (3 - 2 * t);
  out[0] *= f; out[1] *= f; out[2] *= f;
}

function plotHash(ix, iz, seed) {
  const n = Math.sin(ix * 73.17 + iz * 191.31 + seed * 13.7) * 43758.5453;
  return n - Math.floor(n);
}

function getOrBuildMapSurfaceCanvas(mapId, res = 1024) {
  const m = getMapDef(mapId);
  const geo = MAPGEO[m.id] || {};
  return buildSurfaceCanvas(getTerrainBuild(m.id), m, res, geo.places || []);
}

function generateMapSurfaceTexture(mapId) {
  const canvas = getOrBuildMapSurfaceCanvas(mapId, Q.mapTex || 1536);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Render 2D Tactical Briefing Map (shows real terrain/water/snow/desert + runways + AAA domes + 4 bases!)
export function renderBriefingTacticalMap(destCanvas, mapId, myTeam = "blue", tierMax = 1) {
  if (!destCanvas) return;
  const ctx = destCanvas.getContext("2d");
  if (!ctx) return;

  const w = destCanvas.width || 380;
  const h = destCanvas.height || 380;
  const half = HA_CONFIG.mapHalfSize;
  const full = half * 2;
  const surfCanvas = getOrBuildMapSurfaceCanvas(mapId);

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(surfCanvas, 0, 0, w, h);

  // Subtle tactical grid
  ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const gx = (w / 6) * i;
    const gy = (h / 6) * i;
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  const toPx = (wx, wz) => ({
    x: ((wx + half) / full) * w,
    y: ((wz + half) / full) * h
  });

  // Draw Airfield AAA protection domes & runways
  const aaRangePx = (getAirfieldAaRange(tierMax) / full) * w;
  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const pt = toPx(rw.x, rw.z);
    const isAlly = key === myTeam;

    ctx.fillStyle = isAlly ? "rgba(59, 130, 246, 0.16)" : "rgba(239, 68, 68, 0.16)";
    ctx.strokeStyle = isAlly ? "rgba(96, 165, 250, 0.65)" : "rgba(248, 113, 113, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, aaRangePx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Runway strip
    const rwLenPx = Math.max(12, (rw.length / full) * h);
    ctx.fillStyle = isAlly ? "#3b82f6" : "#ef4444";
    ctx.fillRect(pt.x - 3, pt.y - rwLenPx * 0.5, 6, rwLenPx);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 1;
    ctx.strokeRect(pt.x - 3, pt.y - rwLenPx * 0.5, 6, rwLenPx);

    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(isAlly ? "ALLY AIRFIELD + AAA" : "ENEMY AIRFIELD + AAA", pt.x, pt.y + (key === "blue" ? 19 : -12));
  }

  // Draw 4 Strategic Bases per Team
  for (const team of ["blue", "red"]) {
    const isAlly = team === myTeam;
    for (const b of TEAM_BASES[team]) {
      const pt = toPx(b.x, b.z);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = isAlly ? "#38bdf8" : "#facc15";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }
  }
}

// ==================== STRATEGIC BASE & AIRFIELD AAA 3D STRUCTURES ====================
function buildStrategicBaseMesh(baseDef, groundY) {
  const root = new THREE.Group();
  root.position.set(baseDef.x, groundY, baseDef.z);

  const isBlue = baseDef.team === "blue";
  const teamMat = getSolidMat(isBlue ? "#3b82f6" : "#ef4444");
  const padMat  = MAT_PAD;
  const tankMat = MAT_TANK;

  addBox(root, padMat, 82, 0.8, 82, 0, 0.25, 0);
  addBox(root, teamMat, 84, 0.9, 3.0, 0, 0.5, -41);
  addBox(root, teamMat, 84, 0.9, 3.0, 0, 0.5,  41);
  // low concrete kerb all round the pad, with corner watch-posts
  addBox(root, MAT_CONCRETE, 82, 1.1, 0.9, 0, 0.95, -39.6); addBox(root, MAT_CONCRETE, 82, 1.1, 0.9, 0, 0.95, 39.6);
  addBox(root, MAT_CONCRETE, 0.9, 1.1, 78, -39.6, 0.95, 0); addBox(root, MAT_CONCRETE, 0.9, 1.1, 78, 39.6, 0.95, 0);
  for (const [cx, cz] of [[-39, -39], [39, -39], [-39, 39], [39, 39]]) {
    addBox(root, MAT_CONCRETE, 3.4, 5.5, 3.4, cx, 3.0, cz); addBox(root, MAT_HANGAR_ROOF, 4.4, 0.5, 4.4, cx, 6.0, cz); addBox(root, MAT_GLASS, 3.5, 1.0, 3.5, cx, 4.6, cz);
  }

  const intactGroup = new THREE.Group();
  // main hangar: ribbed walls, roof with ridge vents, big door with frame, glazed strip
  addBox(intactGroup, MAT_HANGAR_WALL, 34, 13, 24, -14, 6.8, -10);
  addBox(intactGroup, MAT_HANGAR_ROOF, 36,  2.5, 26, -14, 14.5, -10);
  addBox(intactGroup, teamMat,         36.4, 2.2, 6, -14, 16.2, -10);
  addBox(intactGroup, MAT_STEEL_PLATE, 22, 10.5, 0.5, -14, 5.4, 2.1);
  addBox(intactGroup, MAT_CONCRETE, 1.0, 11.2, 0.8, -25.2, 5.7, 2.3); addBox(intactGroup, MAT_CONCRETE, 1.0, 11.2, 0.8, -2.8, 5.7, 2.3);
  addBox(intactGroup, MAT_GLASS, 30, 0.9, 0.2, -14, 11.0, 2.15);
  for (let i = 0; i < 4; i++) addBox(intactGroup, MAT_STEEL_PLATE, 1.6, 0.9, 1.6, -26 + i * 8, 16.2, -10);
  // second hangar + yard
  addBox(intactGroup, MAT_HANGAR_WALL, 22, 10, 32,  22, 5.3,  6);
  addBox(intactGroup, MAT_HANGAR_ROOF, 24,  2.2, 34,  22, 11.4,  6);
  addBox(intactGroup, MAT_STEEL_PLATE, 0.5, 8, 18, 10.8, 4.2, 6);
  addBox(intactGroup, MAT_GLASS, 0.2, 0.8, 26, 10.9, 8.6, 6);

  // fuel tanks: cylinders-as-boxes with a cap ring, ladder and a pipe run
  for (const tx of [-18, -2]) {
    addBox(intactGroup, tankMat, 12, 9, 12, tx, 4.8, 20);
    addBox(intactGroup, MAT_STEEL_PLATE, 12.6, 0.7, 12.6, tx, 9.4, 20);
    addBox(intactGroup, MAT_STEEL_PLATE, 0.5, 9.5, 0.5, tx + 6.2, 4.8, 20);
  }
  addBox(intactGroup, MAT_STEEL_PLATE, 20, 0.6, 0.6, -10, 1.6, 14.2);
  addBox(intactGroup, MAT_DRUM_RED, 10, 7, 10, 14, 3.8, -22);
  // shipping containers
  addBox(intactGroup, MAT_CONTAINER_A, 12, 2.6, 2.6, -28, 1.7, 22);
  addBox(intactGroup, MAT_CONTAINER_B, 12, 2.6, 2.6, -28, 1.7, 25.4);
  addBox(intactGroup, MAT_CONTAINER_C, 12, 2.6, 2.6, -28, 4.4, 23.7);
  addBox(intactGroup, MAT_CONTAINER_C, 2.6, 2.6, 12, 30, 1.7, -26);
  addBox(intactGroup, MAT_CONTAINER_A, 2.6, 2.6, 12, 33.2, 1.7, -26);
  // control mast with antenna array
  addBox(intactGroup, MAT_STEEL_PLATE, 2.5, 26, 2.5, 22, 13, -18);
  addBox(intactGroup, MAT_DARK_STEEL, 0.5, 8, 0.5, 22, 30, -18);
  addBox(intactGroup, MAT_DARK_STEEL, 5, 0.4, 0.4, 22, 27.5, -18);
  addBox(intactGroup, teamMat, 6, 3.5, 6, 22, 26, -18);
  // sandbag bunker at the gate
  addBox(intactGroup, MAT_SANDBAG, 8, 1.8, 1.4, 0, 1.4, -34); addBox(intactGroup, MAT_SANDBAG, 1.4, 1.8, 5, -4.3, 1.4, -32); addBox(intactGroup, MAT_SANDBAG, 1.4, 1.8, 5, 4.3, 1.4, -32);
  root.add(intactGroup);

  const ruinsGroup = new THREE.Group();
  ruinsGroup.visible = false;
  addBox(ruinsGroup, MAT_SCORCH, 74, 0.9, 74, 0, 0.45, 0);
  addBox(ruinsGroup, MAT_RUINS,  26, 3.2, 16, -14, 1.8, -10, 0.08, 0.2, 0.05);
  addBox(ruinsGroup, MAT_RUINS,  16, 2.4, 22,  22, 1.4,   6, -0.05, -0.15, 0.06);
  addBox(ruinsGroup, MAT_RUINS,  11, 2.0, 11, -10, 1.2,  20, 0, 0.4, 0);
  addBox(ruinsGroup, MAT_STEEL_PLATE, 0.6, 6, 0.6, -20, 3, -8, 0.3, 0, 0.5); addBox(ruinsGroup, MAT_STEEL_PLATE, 0.6, 5, 0.6, 28, 2.5, 2, -0.4, 0, -0.35);
  root.add(ruinsGroup);

  return { root, intactGroup, ruinsGroup };
}

function buildAirfieldAaBatteryMesh(x, groundY, z, team) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  const teamMat = getSolidMat(team === "blue" ? "#3b82f6" : "#ef4444");

  // Concrete pad & sandbag pit walls
  addBox(g, MAT_PAD, 14, 0.8, 14, 0, 0.4, 0);
  addBox(g, MAT_SANDBAG, 14, 2.4, 1.4,  0, 1.6,  6.3);
  addBox(g, MAT_SANDBAG, 14, 2.4, 1.4,  0, 1.6, -6.3);
  addBox(g, MAT_SANDBAG, 1.4, 2.4, 11.4,  6.3, 1.6, 0);
  addBox(g, MAT_SANDBAG, 1.4, 2.4, 11.4, -6.3, 1.6, 0);

  // AAA Pedestal, armored shield & twin elevated flak barrels
  addBox(g, MAT_STEEL_PLATE, 4.2, 3.2, 4.2, 0, 2.4, 0);
  addBox(g, teamMat,        4.5, 0.9, 4.5, 0, 3.6, 0);
  addBox(g, MAT_GUN_BARREL, 0.55, 0.55, 7.6, -0.85, 5.6, team === "blue" ? -1.4 : 1.4, team === "blue" ? 0.72 : -0.72, 0, 0);
  addBox(g, MAT_GUN_BARREL, 0.55, 0.55, 7.6,  0.85, 5.6, team === "blue" ? -1.4 : 1.4, team === "blue" ? 0.72 : -0.72, 0, 0);
  return g;
}

// ==================== MULTI-BIOME MAP BUILDER (RUNWAYS + AAA BATTERIES + SYNCED CLOUDS) ====================
function buildAirspaceMap(mapId) {
  const m = getMapDef(mapId);
  const group = new THREE.Group();
  const disposables = [];

  const half = HA_CONFIG.mapHalfSize;
  const full = half * 2;
  const build = getTerrainBuild(mapId);
  const getH = (x, z) => sampleTerrainHeight(x, z, mapId);

  const surfaceTex = generateMapSurfaceTexture(mapId);
  const terrainMat = new THREE.MeshLambertMaterial({ map: surfaceTex });
  patchTerrainMaterial(terrainMat, m, Q.detail == null ? 1 : Q.detail);   // multi-scale ground detail (height / speed cues) + shoreline foam
  const terrain = createChunkedTerrain(build, terrainMat, { lodK: Q.lodK || 1 });
  terrain.update({ x: 0, z: HA_CONFIG.runways.blue.z }, 0, true);
  group.add(terrain.group);
  disposables.push(terrain, surfaceTex, terrainMat);

  if (m.waterLevel !== null && m.waterLevel !== undefined) {
    const wGeo = new THREE.PlaneGeometry(full + 9000, full + 9000, 1, 1);
    wGeo.rotateX(-Math.PI * 0.5);
    const wMat = new THREE.MeshPhongMaterial({
      color: m.waterColor || 0x165682,
      specular: 0xbae6fd,
      shininess: 70,
      transparent: true,
      opacity: 0.84,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2    // no z-fighting where the flat water meets the flat beach
    });
    patchWaterMaterial(wMat);   // animated waves, whitecaps, glints
    const wMesh = new THREE.Mesh(wGeo, wMat);
    wMesh.renderOrder = -10;          // the sea is drawn before every other transparent thing, whatever the distance sort says (spray, trails, glass ...)
    wMesh.position.y = m.waterLevel;
    group.add(wMesh);
    disposables.push(wGeo, wMat);
  }

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const isBlue = key === "blue";
    const teamMat = getSolidMat(isBlue ? "#3b82f6" : "#ef4444");

    addBox(group, isBlue ? MAT_RUNWAY_BLUE : MAT_RUNWAY_RED, rw.width, 0.36, rw.length, rw.x, rw.y + 0.08, rw.z);

    const sideX = isBlue ? 84 : -84;
    for (const zOff of [-145, 55]) {
      const hz = rw.z + zOff;
      addBox(group, MAT_HANGAR_WALL, 34, 15, 44, sideX, rw.y + 7.5, hz);
      addBox(group, MAT_HANGAR_ROOF, 38, 3.2, 48, sideX, rw.y + 16.6, hz);
      addBox(group, teamMat, 38.4, 2.0, 6.0, sideX, rw.y + 18.4, hz);
      const dX = sideX + (isBlue ? -17.7 : 17.7);
      addBox(group, MAT_STEEL_PLATE, 1.4, 11, 28, dX, rw.y + 5.5, hz);
      addBox(group, MAT_CONCRETE, 1.9, 12, 1.4, dX, rw.y + 6.0, hz - 14.6); addBox(group, MAT_CONCRETE, 1.9, 12, 1.4, dX, rw.y + 6.0, hz + 14.6);
      for (let k = -1; k <= 1; k++) addBox(group, MAT_GLASS, 0.3, 0.9, 7, sideX + (isBlue ? -17.3 : 17.3), rw.y + 12.6, hz + k * 10);   // clerestory windows
      for (const vx of [-9, 0, 9]) addBox(group, MAT_STEEL_PLATE, 2.0, 1.3, 2.0, sideX + vx, rw.y + 18.7, hz);                           // roof vents
      addBox(group, MAT_PAD, 40, 0.34, 52, sideX, rw.y + 0.07, hz);                                                                      // hangar apron slab
    }

    const tz = rw.z - 42;
    addBox(group, MAT_CONCRETE, 12, 24, 12, sideX, rw.y + 12.0, tz);
    addBox(group, MAT_STEEL_PLATE, 12.4, 0.8, 12.4, sideX, rw.y + 20.0, tz);
    addBox(group, MAT_GLASS,       15,  6, 15, sideX, rw.y + 27.0, tz);
    addBox(group, MAT_HANGAR_ROOF, 17,  2, 17, sideX, rw.y + 31.0, tz);
    addBox(group, teamMat,          3,  6,  3, sideX, rw.y + 35.0, tz);
    addBox(group, MAT_DARK_STEEL, 0.5, 9, 0.5, sideX + 4, rw.y + 36.5, tz); addBox(group, MAT_DARK_STEEL, 4, 0.4, 0.4, sideX + 4, rw.y + 39, tz);   // mast

    for (let dz = -rw.length * 0.45; dz <= rw.length * 0.45; dz += 55) {
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x - rw.width * 0.5 - 3, rw.y + 0.7, rw.z + dz);
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x + rw.width * 0.5 + 3, rw.y + 0.7, rw.z + dz);
    }

    // 4 Visible Anti-Aircraft (AAA) Defense Emplacements around each Runway
    for (const bat of (HA_CONFIG.aaBatteries[key] || [])) {
      const gy = sampleTerrainHeight(bat.x, bat.z, mapId);
      group.add(buildAirfieldAaBatteryMesh(bat.x, gy, bat.z, key));
    }
  }

  const baseMeshes = new Map();
  for (const team of ["blue", "red"]) {
    for (const b of TEAM_BASES[team]) {
      const gy = sampleSurfaceHeight(b.x, b.z, mapId);
      const bm = buildStrategicBaseMesh({ ...b, team }, gy);
      group.add(bm.root);
      baseMeshes.set(b.id, { ...bm, x: b.x, y: gy, z: b.z, team, alive: true, hp: HA_CONFIG.baseMaxHp, maxHp: HA_CONFIG.baseMaxHp });
    }
  }

  // ---- roads / railways / rivers (real data + modelled airfield roads), towns and streamed forests
  const geoData = MAPGEO[m.id] || {};
  const layout = { runways: [HA_CONFIG.runways.blue, HA_CONFIG.runways.red], bases: TEAM_BASES };
  const roadNet = buildRoadNetwork(m.id, build, layout, m.waterLevel);
  const rvArr = build.dRiver, dimB = build.dim, stepB = build.step;
  const dRiverAt = (x, z) => (rvArr ? rvArr[Math.max(0, Math.min(dimB - 1, Math.round((z + half) / stepB))) * dimB + Math.max(0, Math.min(dimB - 1, Math.round((x + half) / stepB)))] : 1e9);
  const riverMat = new THREE.MeshPhongMaterial({ color: m.waterColor || 0x165682, specular: 0xbae6fd, shininess: 70, transparent: true, opacity: 0.88 });
  patchWaterMaterial(riverMat);
  const ribbons = createRibbons(roadNet, geoData.rivers || [], getH, dRiverAt, m, { waterMat: riverMat });
  group.add(ribbons.group); disposables.push(ribbons);
  const towns = createTowns(geoData.places || [], getH, m);
  group.add(towns.group); disposables.push(towns);
  const roadDist = buildRoadDistGrid(roadNet, half, build.dim - 1);
  const roadDistAt = (x, z) => roadDist[Math.max(0, Math.min(dimB - 1, Math.round((z + half) / stepB))) * dimB + Math.max(0, Math.min(dimB - 1, Math.round((x + half) / stepB)))];
  const padAt = (x, z) => {
    if (getRunwayAt(x, z, 150, 190)) return true;
    for (const team of ["blue", "red"]) for (const b of TEAM_BASES[team]) if (Math.hypot(x - b.x, z - b.z) < 120) return true;
    return false;
  };
  setTreeNearRadius(Q.treeNear == null ? 260 : Q.treeNear);
  const forest = createForestField(build, m, getH, Q.trees || 2200, roadDistAt, padAt);
  group.add(forest.group); disposables.push(forest);

  // Clouds are no longer part of the static map: weatherFx.js builds them (round sphere clusters) from the same shared volumes.

  return {
    group,
    baseMeshes,
    roadNet,
    update: (dt, camPos) => { terrain.update(camPos, dt); forest.update(camPos, dt); },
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

  const floorTex = makeHangarFloorTex();
  const floorGeo = new THREE.PlaneGeometry(46, 46);
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  hScene.add(new THREE.Mesh(floorGeo, floorMat));

  const apronGeo = new THREE.PlaneGeometry(180, 180);
  apronGeo.rotateX(-Math.PI * 0.5);
  const apronMesh = new THREE.Mesh(apronGeo, getSolidMat("#222933"));
  apronMesh.position.y = -0.06;
  hScene.add(apronMesh);

  const wL = -19, wR = 19, backZ = -17;
  addBox(hScene, MAT_HANGAR_WALL, 1.4, 15, 34, wL, 7.5, -1);
  addBox(hScene, MAT_HANGAR_WALL, 1.4, 15, 34, wR, 7.5, -1);
  addBox(hScene, MAT_HANGAR_WALL, 39,  15, 1.4, 0, 7.5, backZ);
  addBox(hScene, new THREE.MeshBasicMaterial({ color: 0xfde68a }), 26, 2.2, 0.3, 0, 11.2, backZ + 0.8);

  for (const bz of [-15, -7, 1, 9, 15]) {
    addBox(hScene, MAT_HANGAR_BEAM, 1.2, 15.2, 1.2, wL + 1.0, 7.6, bz);
    addBox(hScene, MAT_HANGAR_BEAM, 1.2, 15.2, 1.2, wR - 1.0, 7.6, bz);
    addBox(hScene, MAT_HANGAR_BEAM, 38,  0.9,  1.0, 0, 15.1, bz);
    if (bz === -7 || bz === 1 || bz === 9) {
      addBox(hScene, MAT_DARK_STEEL, 3.4, 0.35, 1.0, 0, 14.4, bz);
      addBox(hScene, new THREE.MeshBasicMaterial({ color: 0xfffbeb }), 2.8, 0.16, 0.7, 0, 14.15, bz);
    }
  }
  addBox(hScene, MAT_HANGAR_ROOF, 40, 0.8, 36, 0, 15.9, -1);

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

// ==================== BLOCKY AIRCRAFT & JET COMPONENT HELPERS ====================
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

function buildAfterburnerPlume(x, y, z, useBlue = false, scale = 1.0) {
  return buildExhaustPlume(x, y, z, useBlue, scale);          // shader flame with shock diamonds (particleFx.js)
}

function buildVaporCone(scale = 1.0) {
  return buildVaporConeFx(scale);                             // single shader cone, far wall then near wall (particleFx.js)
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

  if (style === "jet_bubble" || style === "stealth_bubble") {
    const gMat = style === "stealth_bubble" ? MAT_STEALTH_GLASS : MAT_GLASS;
    const cw = fuseW * 0.60;
    addBox(parent, gMat,     cw,        0.56, 2.15, 0, fuseTopY + 0.26, zCenter);
    addBox(parent, gMat,     cw * 0.78, 0.22, 1.40, 0, fuseTopY + 0.62, zCenter - 0.08);
    addBox(parent, frameMat, cw + 0.04, 0.10, 0.14, 0, fuseTopY + 0.48, zCenter + 0.64);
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

// ==================== REAL-WORLD DIFFERENTIATED JET BUILDER (TIERS V–X) ====================
function buildBlockyJetMesh(def, baseMat, accentMat, teamMat, bellyMat) {
  const root = new THREE.Group();
  const shape = def.shape || "jet_early";
  const id = def.id;

  const isA10       = id.includes("a10a");
  const isF104      = id.includes("f104");
  const isF4        = id.includes("f4e") || id.includes("f4f") || id.includes("f4ej") || id.includes("phantom");
  const isF14       = id.includes("f14");
  const isF16Family = id.includes("f16") || id.includes("f2a") || id.includes("f2b") || id.includes("j10") || id.includes("jf17");
  const isHornet    = id.includes("fa18") || id.includes("cf188");
  const isEagle     = id.includes("f15");
  const isFlanker   = id.includes("su27") || id.includes("su30") || id.includes("su34") || id.includes("su35") || id.includes("j11") || id.includes("j16");
  const isStealth5  = id.includes("f22") || id.includes("f35") || id.includes("su57") || id.includes("j20") || id.includes("j35") || id.includes("yf23") || id.includes("x2_") || id.includes("tempest") || id.includes("gcap");
  const isYf23      = id.includes("yf23");
  const isSu47      = id.includes("su47");
  const isHo229     = id.includes("ho229");
  const isVulcan    = id.includes("vulcan");
  const isHeavyStrat= id.includes("b1b") || id.includes("tu160") || id.includes("h6k");
  const isSwingWing = isF14 || id.includes("mig23") || id.includes("tornado") || id.includes("su24") || id.includes("su22") || id.includes("b1b") || id.includes("tu160");
  const isDelta     = isVulcan || isHo229 || id.includes("mig21") || id.includes("j7") || id.includes("f16xl") || id.includes("ef2000") || id.includes("typhoon") || id.includes("gripen") || id.includes("j20") || id.includes("j10");
  const hasCanards  = id.includes("ef2000") || id.includes("typhoon") || id.includes("gripen") || id.includes("j20") || id.includes("j10") || id.includes("su30") || id.includes("su34") || id.includes("su47");
  const isSingleNoseIntake = id.includes("f86") || id.includes("cl13") || id.includes("mig15") || id.includes("mig17") || id.includes("mig9") || id.includes("f84") || id.includes("yak15") || id.includes("j5_") || id.includes("j6") || id.includes("su7") || id.includes("su11") || id.includes("shenyang_f5");
  const isUnderwingPodJet = id.includes("me262") || id.includes("meteor") || id.includes("ar234") || id.includes("il28") || id.includes("b57") || id.includes("canberra") || id.includes("kikka") || id.includes("h5_") || id.includes("h6k");
  const isSingleNozzle = isF16Family || isF104 || isSingleNoseIntake || id.includes("f35") || id.includes("mig21") || id.includes("mig23") || id.includes("j7") || id.includes("p80") || id.includes("he162") || id.includes("vampire") || id.includes("hunter") || id.includes("swift") || id.includes("harrier") || id.includes("gripen") || id.includes("a4b") || id.includes("f105") || id.includes("g91") || id.includes("q5") || id.includes("su22") || id.includes("f9f") || id.includes("seahawk") || id.includes("ki200") || id.includes("r2y2");

  const twinNozzle = !isSingleNozzle;
  const cantedTwinFin =
    isF14 || isHornet || isEagle || isFlanker || isStealth5 || isSu47 || isA10 ||
    id.includes("mig29") || id.includes("mig25") || id.includes("mig31") || id.includes("f89");

  const isJetBmb = shape === "jet_bomber";
  const isModern = shape === "jet_modern";
  const isSuper  = shape === "jet_supersonic";
  const isSwept  = shape === "jet_swept";

  const fuseW = isHeavyStrat ? 2.15 : isF14 || isStealth5 || isFlanker ? 2.05 : isJetBmb ? 1.65 : isF104 ? 1.04 : isModern ? 1.72 : 1.30;
  const fuseH = isHeavyStrat ? 1.75 : isJetBmb ? 1.48 : isStealth5 ? 1.12 : isF104 ? 1.10 : 1.24;
  const mainL = isHeavyStrat ? 7.60 : isF104 ? 6.20 : isF14 || isFlanker || isStealth5 ? 5.90 : isJetBmb ? 5.30 : isSuper ? 5.20 : 4.10;
  const noseL = isHeavyStrat ? 3.20 : isF104 ? 2.95 : isSuper || isModern ? 2.65 : isJetBmb ? 2.05 : 1.55;
  const rearL = isHeavyStrat ? 3.40 : isModern || isSuper ? 2.65 : 2.35;

  const mainZ = 0.0;
  const mainFront = mainZ + mainL * 0.5;
  const mainBack  = mainZ - mainL * 0.5;
  const rearZ = mainBack - rearL * 0.5;
  const tailEndZ = mainBack - rearL;

  const wingLTip = new THREE.Group();
  const wingRTip = new THREE.Group();
  const tailFin  = new THREE.Group();
  root.add(tailFin);

  if (isHo229) {
    addBox(root, baseMat, 3.2, 0.95, 4.4, 0, 0.0, 0.3);
    addBox(root, accentMat, 2.2, 0.65, 1.4, 0, -0.05, 2.8);
  } else {
    addBox(root, baseMat,  fuseW,        fuseH * 0.72, mainL, 0,  fuseH * 0.14, mainZ);
    addBox(root, bellyMat, fuseW * 0.94, fuseH * 0.28, mainL, 0, -fuseH * 0.36, mainZ);

    if (isSingleNoseIntake) {
      addBox(root, baseMat,      fuseW * 0.86, fuseH * 0.84, noseL, 0, 0.02, mainFront + noseL * 0.5);
      addBox(root, MAT_RADIATOR, fuseW * 0.58, fuseH * 0.58, 0.18,  0, 0.02, mainFront + noseL + 0.02);
    } else if (isA10) {
      addBox(root, baseMat,        fuseW * 0.88, fuseH * 0.82, noseL, 0, 0.0, mainFront + noseL * 0.5);
      addBox(root, MAT_GUN_BARREL, 0.32,         0.32,         1.55,  0.14, -0.35, mainFront + noseL + 0.55);
    } else {
      addBox(root, baseMat,        fuseW * 0.74, fuseH * 0.74, noseL * 0.54, 0,  0.00, mainFront + noseL * 0.27);
      addBox(root, accentMat,      fuseW * 0.44, fuseH * 0.46, noseL * 0.46, 0, -0.02, mainFront + noseL * 0.77);
      addBox(root, MAT_DARK_STEEL, 0.16,         0.16,         0.76,         0, -0.02, mainFront + noseL + 0.30);

      if (isF16Family) {
        addBox(root, baseMat,      fuseW * 0.72, 0.58, 2.35, 0, -fuseH * 0.62, mainFront - 0.55);
        addBox(root, MAT_RADIATOR, fuseW * 0.58, 0.44, 0.14, 0, -fuseH * 0.62, mainFront + 0.65);
      } else if (!isUnderwingPodJet && !isVulcan) {
        const inW = isF14 || isEagle || isFlanker ? 0.82 : 0.62;
        const inZ = isF14 || isEagle ? (mainFront - 0.45) : (mainFront - 0.85);
        for (const sx of [-1, 1]) {
          addBox(root, baseMat,      inW,        fuseH * 0.74, 2.55, sx * (fuseW * 0.5 + inW * 0.36), -0.04, inZ);
          addBox(root, MAT_RADIATOR, inW * 0.78, fuseH * 0.56, 0.14, sx * (fuseW * 0.5 + inW * 0.36), -0.04, inZ + 1.28);
        }
      }
    }

    addBox(root, baseMat, fuseW * (twinNozzle ? 0.92 : 0.74), fuseH * 0.78, rearL, 0, 0.04, rearZ);
    addBox(root, teamMat, fuseW * (twinNozzle ? 0.96 : 0.78), fuseH * 0.82, 0.52,  0, 0.04, rearZ + 0.35);

    if (isF14 || isFlanker || id.includes("su57")) {
      for (const sx of [-1, 1]) {
        addBox(root, baseMat, 0.82, 0.84, rearL + 1.2, sx * (fuseW * 0.44), -0.06, rearZ + 0.25);
      }
    }
  }

  addCanopy(
    root, baseMat,
    isStealth5 ? "stealth_bubble" : "jet_bubble",
    fuseW, fuseH * 0.50, isHeavyStrat ? (mainFront + 0.35) : (mainFront - 0.55)
  );

  const wingSpan = isHeavyStrat ? 17.8 : isA10 ? 14.6 : isVulcan ? 15.6 : isF14 ? 13.6 : isF104 ? 6.6 : isJetBmb ? 13.2 : isFlanker || isEagle ? 12.2 : isStealth5 ? 11.8 : isHornet ? 11.2 : 10.4;
  const wingChord = isVulcan ? 6.2 : isHo229 ? 4.4 : isDelta ? 3.6 : isF104 ? 1.85 : isA10 ? 2.15 : isStealth5 ? 3.2 : 2.35;
  const wingY = isF14 || isA10 ? 0.06 : isJetBmb ? 0.14 : -0.08;
  const wingZ = isDelta ? -0.65 : -0.25;

  const innerSpan = isF104 ? (fuseW + 0.8) : isSwingWing ? (fuseW + 2.4) : wingSpan * 0.40;
  const innerHalf = innerSpan * 0.5;
  const outerLen  = Math.max(1.8, (wingSpan - innerSpan) * 0.5);

  addBox(root, baseMat, innerSpan, 0.24, wingChord, 0, wingY, wingZ);

  if (isHornet || isF16Family || id.includes("mig29")) {
    for (const sx of [-1, 1]) {
      addBox(root, baseMat, 0.68, 0.14, 2.45, sx * (fuseW * 0.5 + 0.22), wingY + 0.10, mainFront - 0.85, 0, -sx * 0.14, 0);
    }
  }

  if (hasCanards) {
    for (const sx of [-1, 1]) {
      addBox(root, baseMat, 1.85, 0.14, 0.82, sx * (fuseW * 0.5 + 0.88), 0.14, mainFront - 0.25, 0, -sx * 0.36, 0);
    }
  }

  let swingPivots = null;
  if (isSwingWing) {
    const pivL = new THREE.Group();
    const pivR = new THREE.Group();
    pivL.position.set(innerHalf, wingY, wingZ + 0.35);
    pivR.position.set(-innerHalf, wingY, wingZ + 0.35);
    root.add(pivL, pivR);

    pivL.add(wingLTip);
    pivR.add(wingRTip);

    const baseSweep = 0.26;
    const maxSweep  = isF14 || isHeavyStrat ? 0.94 : 0.86;
    pivL.rotation.y =  baseSweep;
    pivR.rotation.y = -baseSweep;
    swingPivots = { left: pivL, right: pivR, baseSweep, maxSweep, curSweep: baseSweep };

    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      const midLen = outerLen * 0.62;
      const tipLen = outerLen * 0.38;
      addBox(grp, baseMat, midLen + 0.25, 0.20, wingChord * 0.68, sgn * (midLen * 0.5), 0, -0.35);
      addBox(grp, baseMat, tipLen + 0.20, 0.16, wingChord * 0.44, sgn * (midLen + tipLen * 0.5), 0, -0.45);
      addBox(grp, teamMat, 0.72,          0.20, wingChord * 0.40, sgn * (midLen + tipLen * 0.72), 0, -0.48);
      addWingInsignia(grp, def.nation, sgn * (midLen * 0.55), 0, -0.35, 0.20);
    }
  } else {
    root.add(wingLTip, wingRTip);

    const sweepAngle =
      isSu47 ? -0.46 :
      isA10 ? 0.04 :
      isF104 ? 0.14 :
      isDelta ? 0.68 :
      isStealth5 ? 0.52 :
      isSuper ? 0.56 :
      isSwept ? 0.44 : 0.14;

    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      const midLen = outerLen * 0.60;
      const tipLen = outerLen * 0.40;
      const mx = innerHalf + midLen * 0.5;
      const mz = wingZ - Math.tan(sweepAngle) * (midLen * 0.48);
      const tx = innerHalf + midLen + tipLen * 0.5;
      const tz = wingZ - Math.tan(sweepAngle) * (midLen + tipLen * 0.42);
      const tipDihedral = isF4 ? 0.34 : isF104 ? -0.18 : 0.0;

      addBox(grp, baseMat, midLen + 0.35, 0.20, wingChord * (isDelta ? 0.82 : 0.74), sgn * mx, wingY, mz, 0, -sgn * sweepAngle * 0.45, 0);
      addBox(grp, baseMat, tipLen + 0.25, 0.16, wingChord * (isDelta ? 0.46 : 0.48), sgn * tx, wingY + tipDihedral * 0.5, tz, 0, -sgn * sweepAngle * 0.55, sgn * tipDihedral);
      addBox(grp, teamMat, 0.68,          0.20, wingChord * 0.42, sgn * (tx + tipLen * 0.28), wingY + tipDihedral * 0.7, tz - 0.12);
      addWingInsignia(grp, def.nation, sgn * mx, wingY, mz, 0.20);

      if (isUnderwingPodJet) {
        addBox(root, baseMat,      0.92, 0.92, 2.55, sgn * 2.55, wingY - 0.35, wingZ + 0.15);
        addBox(root, MAT_RADIATOR, 0.68, 0.68, 0.12, sgn * 2.55, wingY - 0.35, wingZ + 1.44);
        addBox(root, MAT_NOZZLE,   0.64, 0.64, 0.35, sgn * 2.55, wingY - 0.35, wingZ - 1.20);
      }

      if (def.tier >= 6 && !isHo229 && !isVulcan && !isHeavyStrat) {
        addBox(grp, MAT_WHITE,      0.18, 0.18, 2.15, sgn * (innerHalf + midLen * 0.7), wingY - 0.32, mz - 0.1);
        addBox(grp, MAT_DARK_STEEL, 0.24, 0.24, 0.35, sgn * (innerHalf + midLen * 0.7), wingY - 0.32, mz + 0.95);
      }
    }
  }

  const hSpan = isHo229 || isVulcan ? 0 : isA10 ? 5.8 : wingSpan * 0.44;
  const hZ = tailEndZ + 0.45;
  const hY = isF104 ? 2.25 : 0.12;
  const hAnhedral = isF4 ? -0.28 : 0.0;

  if (hSpan > 0 && !isDelta) {
    if (Math.abs(hAnhedral) > 0.01) {
      for (const sgn of [-1, 1]) {
        addBox(root, baseMat, hSpan * 0.5, 0.16, 1.15, sgn * hSpan * 0.26, hY - 0.18, hZ, 0, 0, sgn * hAnhedral);
      }
    } else {
      addBox(root, baseMat, hSpan, 0.16, 1.18, 0, hY, hZ);
    }
  } else if (isF14 || isFlanker || isStealth5 || isF16Family) {
    addBox(root, baseMat, wingSpan * 0.42, 0.16, 1.25, 0, 0.10, hZ);
  }

  if (!isHo229) {
    if (isYf23) {
      for (const sgn of [-1, 1]) {
        addBox(tailFin, baseMat, 0.18, 2.45, 1.85, sgn * 1.15, 0.95, hZ - 0.15, 0, 0, -sgn * 0.72);
        addBox(tailFin, teamMat, 0.22, 0.65, 0.65, sgn * 1.65, 1.45, hZ - 0.42, 0, 0, -sgn * 0.72);
      }
    } else if (isA10) {
      for (const sgn of [-1, 1]) {
        addBox(tailFin, baseMat, 0.20, 2.25, 1.55, sgn * 2.85, 0.75, hZ - 0.10);
        addBox(tailFin, teamMat, 0.24, 0.62, 0.62, sgn * 2.85, 1.48, hZ - 0.35);
      }
    } else if (cantedTwinFin) {
      const finX = isF14 || isFlanker ? (fuseW * 0.58) : (fuseW * 0.46);
      const cant = isHornet || isStealth5 ? 0.34 : isF14 || isEagle || isFlanker ? 0.10 : 0.22;
      for (const sgn of [-1, 1]) {
        addBox(tailFin, baseMat, 0.18, 2.20, 1.68, sgn * finX, 1.15, hZ - 0.15, 0, 0, -sgn * cant);
        addBox(tailFin, teamMat, 0.22, 0.65, 0.65, sgn * (finX + cant * 0.55), 1.68, hZ - 0.42, 0, 0, -sgn * cant);
      }
    } else {
      const finH = isHeavyStrat ? 3.20 : isVulcan ? 3.10 : isJetBmb ? 2.40 : 2.15;
      addBox(tailFin, accentMat, 0.20, finH,       1.68, 0, 0.22 + finH * 0.5, hZ - 0.15, -0.22, 0, 0);
      addBox(tailFin, teamMat,   0.24, finH * 0.32, 0.65, 0, 0.22 + finH * 0.72, hZ - 0.55, -0.22, 0, 0);
    }
  }

  const afterburnerMeshes = [];
  const engineSmokeOffsets = [];
  const useBlueFlame = def.tier >= 9;

  if (isA10) {
    for (const sgn of [-1, 1]) {
      addBox(root, baseMat,      1.05, 1.05, 2.75, sgn * 1.48, 0.92, mainBack - 0.45);
      addBox(root, MAT_RADIATOR, 0.80, 0.80, 0.12, sgn * 1.48, 0.92, mainBack + 0.95);
      addBox(root, MAT_NOZZLE,   0.74, 0.74, 0.45, sgn * 1.48, 0.92, mainBack - 1.92);
      const ab = buildAfterburnerPlume(sgn * 1.48, 0.92, mainBack - 2.18, false, 0.75);
      root.add(ab);
      afterburnerMeshes.push(ab);
      engineSmokeOffsets.push(new THREE.Vector3(sgn * 1.48, 0.92, mainBack - 2.1));
    }
  } else if (twinNozzle) {
    const nx = isF14 || isFlanker || id.includes("su57") ? (fuseW * 0.44) : isModern ? 0.58 : 0.46;
    for (const sgn of [-1, 1]) {
      addBox(root, MAT_NOZZLE, 0.70, 0.70, 0.68, sgn * nx, 0.02, tailEndZ - 0.24);
      const ab = buildAfterburnerPlume(sgn * nx, 0.02, tailEndZ - 0.50, useBlueFlame, isModern ? 1.18 : 0.96);
      root.add(ab);
      afterburnerMeshes.push(ab);
      engineSmokeOffsets.push(new THREE.Vector3(sgn * nx, 0.02, tailEndZ - 0.45));
    }
  } else {
    addBox(root, MAT_NOZZLE, 0.86, 0.86, 0.72, 0, 0.02, tailEndZ - 0.25);
    const ab = buildAfterburnerPlume(0, 0.02, tailEndZ - 0.52, useBlueFlame, 1.08);
    root.add(ab);
    afterburnerMeshes.push(ab);
    engineSmokeOffsets.push(new THREE.Vector3(0, 0.02, tailEndZ - 0.5));
  }

  const gearGroup = new THREE.Group();
  addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.12, 0.16,  0,    -0.98,  mainFront + 0.55);
  addBox(gearGroup, MAT_TIRE,       0.26, 0.56, 0.56,  0,    -1.52,  mainFront + 0.55);
  addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.12, 0.18,  2.10, -0.98, -0.45);
  addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.12, 0.18, -2.10, -0.98, -0.45);
  addBox(gearGroup, MAT_TIRE,       0.30, 0.64, 0.64,  2.10, -1.52, -0.45);
  addBox(gearGroup, MAT_TIRE,       0.30, 0.64, 0.64, -2.10, -1.52, -0.45);
  root.add(gearGroup);

  const vaporCone = buildVaporCone(isHeavyStrat ? 1.45 : isJetBmb ? 1.25 : 1.0);
  root.add(vaporCone.group);

  const fireOffsets = {
    wingL: new THREE.Vector3(innerHalf + 0.4, wingY + 0.12, wingZ),
    wingR: new THREE.Vector3(-(innerHalf + 0.4), wingY + 0.12, wingZ),
    tail:  new THREE.Vector3(0, 0.45, tailEndZ + 0.5),
    engine: engineSmokeOffsets
  };

  return {
    root,
    propPivots: [],
    afterburnerMeshes,
    vaporCone,
    swingPivots,
    engineSmokeOffsets,
    fireOffsets,
    gearGroup,
    wingLTip,
    wingRTip,
    tailFin,
    retractableGear: true
  };
}

// ==================== BLOCKY AIRCRAFT MODELS (PROPS WITH REAL SILHOUETTES + HEAVY BOMBERS + JETS) ====================
function buildBlockyPlaneMeshRaw(aircraftId, team = "blue", skinId = "default") {
  const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
  const id = def.id;
  const { colorBase, colorAccent } = resolveAircraftColors(def, skinId);

  const isJetModel = def.isJet || String(def.shape || "").startsWith("jet_");
  const heavyModel = /b1b|tu160|h6k|vulcan|b17|b24|lancaster|halifax|he177|pe8|g8n/.test(id);
  const paintDims = isJetModel ? (heavyModel ? { zBack: -7.6, zFront: 7.4 } : { zBack: -5.6, zFront: 5.4 }) : (heavyModel ? { zBack: -6.5, zFront: 6.0 } : { zBack: -4.5, zFront: 4.0 });
  const specD = hasAircraftModel(id) ? specDims(id) : null;
  const paintMats = getPaintMaterials(def, skinId, AIRCRAFT_SKINS, specD || paintDims);
  if (specD) {
    const H = { addBox, getSolidMat, buildPropellerPivot, buildAfterburnerPlume, buildVaporCone, addWingInsignia,
      M: { MAT_GLASS, MAT_STEALTH_GLASS, MAT_DARK_STEEL, MAT_NOZZLE, MAT_RADIATOR, MAT_EXHAUST, MAT_TIRE, MAT_GUN_BARREL, MAT_WHITE, MAT_WOOD } };
    try {
      const built = buildAircraftFromSpec(H, def, team, () => paintMats);
      if (built) return built;
    } catch (e) { console.warn("spec model failed", id, e); }
  }
  const baseMat   = paintMats.base;
  const accentMat = paintMats.accent;
  const teamMat   = getSolidMat(team === "red" ? "#ef4444" : "#3b82f6");
  const bellyMat  = paintMats.base;

  if (def.isJet || String(def.shape || "").startsWith("jet_")) {
    return buildBlockyJetMesh(def, baseMat, accentMat, teamMat, bellyMat);
  }

  const root = new THREE.Group();

  // ---------------- SPECIAL ICONIC PROP: P-38 LIGHTNING (TWIN-BOOM FUSELAGE!) ----------------
  if (id.includes("p38")) {
    const wingLTip = new THREE.Group();
    const wingRTip = new THREE.Group();
    const tailFin  = new THREE.Group();
    root.add(wingLTip, wingRTip, tailFin);

    // Central cockpit pod & gun nose
    addBox(root, baseMat,   1.32, 1.18, 3.65, 0,  0.04, 0.85);
    addBox(root, accentMat, 0.96, 0.88, 1.15, 0, -0.02, 3.15);
    addCanopy(root, baseMat, "bubble", 1.32, 0.62, 0.45);
    addBox(root, MAT_GUN_BARREL, 0.16, 0.16, 0.95, 0, 0.10, 3.95);

    // Twin engine booms stretching all the way back to the twin tails!
    const boomX = 2.45;
    const propPivots = [];
    const engineSmokeOffsets = [];
    for (const sx of [-boomX, boomX]) {
      addBox(root, baseMat,      0.92, 0.92, 2.55, sx, -0.02,  1.25);
      addBox(root, accentMat,    0.86, 0.86, 0.58, sx, -0.02,  2.82);
      addBox(root, MAT_RADIATOR, 0.66, 0.66, 0.12, sx, -0.02,  3.12);
      addBox(root, baseMat,      0.66, 0.66, 4.95, sx,  0.02, -2.15);
      addBox(root, teamMat,      0.70, 0.70, 0.48, sx,  0.02, -3.25);
      // Twin vertical tail fins at boom tips
      addBox(tailFin, accentMat, 0.18, 1.75, 1.25, sx, 0.35, -4.35);
      addBox(tailFin, teamMat,   0.22, 0.56, 0.55, sx, 0.88, -4.55);

      const pv = buildPropellerPivot(accentMat, sx, -0.02, 3.16, 3, 0.94);
      root.add(pv);
      propPivots.push(pv);
      engineSmokeOffsets.push(new THREE.Vector3(sx, 0.0, 2.0));
    }

    // Horizontal tail bridge connecting the twin booms
    addBox(root, baseMat, boomX * 2.0, 0.18, 0.96, 0, 0.25, -4.35);

    // Inner wing spanning between booms + tapered outer wings
    addBox(root, baseMat, boomX * 2.08, 0.28, 1.92, 0, -0.08, 0.55);
    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      addBox(grp, baseMat, 2.65, 0.22, 1.56, sgn * (boomX + 1.38), -0.04, 0.45);
      addBox(grp, baseMat, 1.65, 0.18, 1.05, sgn * (boomX + 3.45),  0.02, 0.35);
      addBox(grp, teamMat, 0.72, 0.20, 0.95, sgn * (boomX + 4.05),  0.02, 0.35);
      addWingInsignia(grp, def.nation, sgn * (boomX + 1.55), -0.04, 0.45, 0.22);
    }

    const gearGroup = new THREE.Group();
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.10, 0.16,  0,     -0.96, 2.35);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.54, 0.54,  0,     -1.48, 2.35);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.10, 0.18,  boomX, -0.96, 0.45);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.10, 0.18, -boomX, -0.96, 0.45);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62,  boomX, -1.48, 0.45);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62, -boomX, -1.48, 0.45);
    root.add(gearGroup);

    return {
      root,
      propPivots,
      afterburnerMeshes: [],
      vaporCone: null,
      swingPivots: null,
      engineSmokeOffsets,
      fireOffsets: {
        wingL: new THREE.Vector3(boomX + 0.8, 0.1, 0.5),
        wingR: new THREE.Vector3(-(boomX + 0.8), 0.1, 0.5),
        tail:  new THREE.Vector3(0, 0.35, -4.3),
        engine: engineSmokeOffsets
      },
      gearGroup,
      wingLTip,
      wingRTip,
      tailFin,
      retractableGear: true
    };
  }

  // ---------------- SPECIAL ICONIC PROP: J7W1 SHINDEN (CANARD + REAR PUSHER PROPELLER!) ----------------
  if (id.includes("shinden") || id.includes("j7w1")) {
    const wingLTip = new THREE.Group();
    const wingRTip = new THREE.Group();
    const tailFin  = new THREE.Group();
    root.add(wingLTip, wingRTip, tailFin);

    // Long pointed nose fuselage with 4x 30mm nose cannons
    addBox(root, baseMat,   1.18, 1.16, 3.90, 0,  0.04, -0.30);
    addBox(root, accentMat, 0.82, 0.86, 2.25, 0, -0.02,  2.75);
    addBox(root, teamMat,   1.22, 1.20, 0.48, 0,  0.04, -1.45);
    addCanopy(root, baseMat, "angular", 1.18, 0.60, 0.55);

    // Forward nose Canard wings!
    addBox(root, baseMat, 3.65, 0.16, 0.84, 0, 0.04, 3.15);

    // Rear-mounted swept main wings + mid-wing twin vertical tail fins
    addBox(root, baseMat, 4.0, 0.26, 2.10, 0, -0.14, -1.20);
    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      addBox(grp, baseMat, 2.95, 0.22, 1.65, sgn * 3.35, -0.08, -1.55, 0, -sgn * 0.24, 0);
      addBox(grp, teamMat, 0.72, 0.24, 1.20, sgn * 4.75, -0.04, -1.85);
      addWingInsignia(grp, def.nation, sgn * 3.35, -0.08, -1.55, 0.22);
      // Iconic mid-wing vertical stabilizers!
      addBox(tailFin, accentMat, 0.16, 1.48, 1.18, sgn * 2.35, 0.48, -1.85);
      addBox(tailFin, teamMat,   0.20, 0.46, 0.50, sgn * 2.35, 0.92, -2.08);
    }

    // Rear-facing 4-blade PUSHER propeller!
    const pusherPivot = buildPropellerPivot(accentMat, 0, 0.02, -2.35, 4, 1.06);
    pusherPivot.rotation.y = Math.PI;
    root.add(pusherPivot);

    const gearGroup = new THREE.Group();
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.12, 0.16,  0,    -0.96,  2.75);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.54, 0.54,  0,    -1.48,  2.75);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.12, 0.18,  2.05, -0.96, -1.25);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.12, 0.18, -2.05, -0.96, -1.25);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62,  2.05, -1.48, -1.25);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62, -2.05, -1.48, -1.25);
    root.add(gearGroup);

    const engOff = [new THREE.Vector3(0, 0.02, -2.1)];
    return {
      root,
      propPivots: [pusherPivot],
      afterburnerMeshes: [],
      vaporCone: null,
      swingPivots: null,
      engineSmokeOffsets: engOff,
      fireOffsets: {
        wingL: new THREE.Vector3(2.8, 0.0, -1.4),
        wingR: new THREE.Vector3(-2.8, 0.0, -1.4),
        tail:  new THREE.Vector3(0, 0.4, -2.0),
        engine: engOff
      },
      gearGroup,
      wingLTip,
      wingRTip,
      tailFin,
      retractableGear: true
    };
  }

  // ---------------- TWIN-ENGINE & 4-ENGINE HEAVY PROP BOMBERS ----------------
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
    const rearZ = mainBack - rearL * 0.5;
    const tailZ = mainBack - rearL - tailL * 0.5;

    const wingLTip = new THREE.Group();
    const wingRTip = new THREE.Group();
    const tailFin  = new THREE.Group();
    root.add(wingLTip, wingRTip, tailFin);

    addBox(root, baseMat,  fuseW,        fuseH * 0.78, mainL, 0,  fuseH * 0.11, mainZ);
    addBox(root, bellyMat, fuseW * 0.94, fuseH * 0.22, mainL, 0, -fuseH * 0.39, mainZ);
    addBox(root, baseMat,  fuseW * 0.88, fuseH * 0.82, noseL * 0.65, 0, 0.0, mainFront + noseL * 0.32);
    addBox(root, MAT_GLASS, fuseW * 0.76, fuseH * 0.68, noseL * 0.42, 0, 0.0, mainFront + noseL * 0.84);

    addBox(root, MAT_GLASS, fuseW * 0.84, 0.62, 1.55, 0, fuseH * 0.50 + 0.31, mainFront - 0.55);
    addBox(root, baseMat,   fuseW * 0.88, 0.14, 0.18, 0, fuseH * 0.50 + 0.60, mainFront - 0.15);

    addBox(root, baseMat, fuseW * 0.72, fuseH * 0.72, rearL, 0, 0.12, rearZ);
    addBox(root, baseMat, fuseW * 0.46, fuseH * 0.48, tailL, 0, 0.20, tailZ);
    addBox(root, teamMat, fuseW * 0.76, fuseH * 0.76, 0.65,  0, 0.12, rearZ + 0.3);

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

    addBox(root, MAT_GLASS,      0.78, 0.58, 0.78, 0, fuseH * 0.50 + 0.28, mainZ - 0.75);
    addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 1.05, 0, fuseH * 0.50 + 0.38, mainZ - 1.45);
    addBox(root, MAT_GLASS,      0.66, 0.52, 0.66, 0, 0.32, tailZ - 0.95);
    addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 0.95, 0, 0.32, tailZ - 1.55);
    if (isHeavy) {
      addBox(root, MAT_GLASS,      0.74, 0.56, 0.74, 0, -fuseH * 0.50 - 0.26, mainZ - 0.85);
      addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 0.90, 0, -fuseH * 0.50 - 0.36, mainZ - 1.42);
    }

    if (def.hasFrontGuns) {
      for (const off of (def.gunOffsets || [])) {
        addBox(root, MAT_GUN_BARREL, 0.14, 0.14, 1.05, off[0], off[1], mainFront + noseL * 0.95);
      }
    }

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
      afterburnerMeshes: [],
      vaporCone: null,
      swingPivots: null,
      engineSmokeOffsets,
      fireOffsets,
      gearGroup,
      wingLTip,
      wingRTip,
      tailFin,
      retractableGear: true
    };
  }

  // ---------------- PROP FIGHTERS, INTERCEPTORS, BIPLANES, CORSAIR/STUKA GULL-WINGS & ATTACKERS ----------------
  const isBiplane  = def.shape === "biplane";
  const isTriplane = def.shape === "triplane";
  const isTwin     = def.shape === "twin_engine";
  const isCorsair  = id.includes("f4u") || id.includes("corsair");
  const isStuka    = id.includes("ju87") || id.includes("stuka");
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

  const fuseW = isJug ? 1.56 : isIL2 ? 1.44 : isCorsair ? 1.38 : isFw190 ? 1.34 : isHurri ? 1.24 : isZero ? 1.08 :
                (isBiplane || isTriplane) ? 0.94 : is109 ? 1.02 : isSpit ? 1.04 : isYak ? 1.06 : 1.14;
  const fuseH = isJug ? 1.62 : isIL2 ? 1.40 : isCorsair ? 1.44 : isP40 ? 1.32 : isFw190 ? 1.32 : isHurri ? 1.28 :
                (isBiplane || isTriplane) ? 1.00 : is109 ? 1.12 : isSpit ? 1.10 : isYak ? 1.16 : 1.16;
  const mainL = isCorsair ? 3.25 : isJug ? 2.85 : isIL2 ? 3.10 : isTwin ? 2.85 : (isBiplane || isTriplane) ? 2.20 :
                id === "spitfire_mk9" ? 2.95 : isP51 ? 2.85 : 2.65;
  const noseL = isTwin ? 1.55 : isCorsair ? 1.18 : isRadial ? 0.92 : (isBiplane || isTriplane) ? 0.72 :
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
    const cowlMat = isZero ? MAT_BLACK : isCorsair ? baseMat : accentMat;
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
    if (isStuka) {
      // Iconic Stuka deep chin radiator scoop
      addBox(root, baseMat,      fuseW * 0.74, 0.52, 0.95, 0, -fuseH * 0.54, noseCenterZ + 0.10);
      addBox(root, MAT_RADIATOR, fuseW * 0.58, 0.36, 0.10, 0, -fuseH * 0.54, noseTipZ + 0.02);
    }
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
    (isIL2 || isStuka || def.roleClass === "bomber") ? "il2_twin" :
    (isP51 || isJug || isFw190 || isCorsair || id === "yak3") ? "bubble" :
    is109 ? "angular" : "greenhouse";
  const canopyZ = isCorsair ? -0.58 : isFw190 ? -0.35 : isSpit ? -0.25 : isTwin ? 0.10 : -0.10;
  addCanopy(root, baseMat, canopyStyle, fuseW, fuseTopY, canopyZ);

  const wingSpan = isTwin ? 11.4 : isIL2 || isStuka ? 11.0 : isCorsair ? 10.6 : isJug ? 10.4 : (isBiplane || isTriplane) ? 8.2 :
                   isSpit ? 9.8 : isZero ? 10.2 : isP51 ? 9.6 : is109 ? 9.0 : 9.4;
  const wingChord = isIL2 ? 2.00 : isJug || isCorsair ? 1.92 : isTwin ? 1.82 : isHurri ? 1.75 :
                    (isBiplane || isTriplane) ? 1.24 : is109 ? 1.46 : 1.62;
  const wingY = (isBiplane || isTriplane) ? -0.36 : isJug ? -0.26 : isIL2 ? -0.22 : -0.16;
  const wingZ = isCorsair ? 0.92 : 0.68;

  const innerSpan = wingSpan * 0.44;
  const innerHalf = innerSpan * 0.5;
  const outerLen  = (wingSpan - innerSpan) * 0.5;
  const outerMidX = innerHalf + outerLen * 0.5 + 0.01;

  if (isCorsair || isStuka) {
    // ICONIC INVERTED GULL WINGS (F4U Corsair & Ju 87 Stuka — angled down to knee, then angled up!)
    const kneeX = isCorsair ? 1.95 : 1.85;
    const kneeDrop = isCorsair ? 0.58 : 0.42;
    const innerDropAngle = Math.atan2(kneeDrop, kneeX - fuseW * 0.35);
    const outerRiseAngle = isCorsair ? 0.22 : 0.16;
    const innerSegLen = Math.hypot(kneeX - fuseW * 0.35, kneeDrop) + 0.18;

    addBox(root, baseMat, fuseW * 1.02, 0.26, wingChord * 1.08, 0, wingY, wingZ);
    for (const [grp, sgn] of [[wingLTip, 1], [wingRTip, -1]]) {
      // Inner wing sloping DOWN to the gull-wing bend (knee)
      addBox(
        root, baseMat,
        innerSegLen, 0.26, wingChord * 1.04,
        sgn * (fuseW * 0.35 + (kneeX - fuseW * 0.35) * 0.5),
        wingY - kneeDrop * 0.5,
        wingZ,
        0, 0, -sgn * innerDropAngle
      );

      // Outer wing rising UP from the gull-wing bend (breakable wingtip!)
      const outTotal = Math.max(2.6, wingSpan * 0.5 - kneeX);
      const midLen = outTotal * 0.62;
      const tipLen = outTotal * 0.38;
      const midRise = Math.sin(outerRiseAngle) * (midLen * 0.5);
      const tipRise = Math.sin(outerRiseAngle) * (midLen + tipLen * 0.5);

      const mx = kneeX + Math.cos(outerRiseAngle) * (midLen * 0.5);
      const tx = kneeX + Math.cos(outerRiseAngle) * (midLen + tipLen * 0.5);

      addBox(grp, baseMat, midLen + 0.14, 0.24, wingChord * 0.92, sgn * mx, wingY - kneeDrop + midRise, wingZ - 0.05, 0, 0, sgn * outerRiseAngle);
      addBox(grp, baseMat, tipLen + 0.10, 0.20, wingChord * 0.68, sgn * tx, wingY - kneeDrop + tipRise, wingZ - 0.12, 0, 0, sgn * outerRiseAngle);
      addBox(grp, teamMat, 0.72,          0.22, wingChord * 0.62, sgn * (tx + tipLen * 0.28), wingY - kneeDrop + tipRise + 0.08, wingZ - 0.12, 0, 0, sgn * outerRiseAngle);
      addWingInsignia(grp, def.nation, sgn * mx, wingY - kneeDrop + midRise + 0.02, wingZ - 0.05, 0.24);
    }
  } else if (isBiplane || isTriplane) {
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
  const finH   = isJug ? 1.65 : isP51 || isCorsair ? 1.58 : isTwin ? 1.60 : 1.42;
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
    const propScale = isCorsair ? 1.18 : isJug ? 1.12 : 1.0;
    const pv = buildPropellerPivot(spinMat, 0, 0.04, noseTipZ + 0.04, blades, propScale);
    root.add(pv);
    propPivots.push(pv);
    engineSmokeOffsets.push(new THREE.Vector3(0, 0.10, noseCenterZ));
  }

  const gearGroup = new THREE.Group();
  if (isStuka) {
    // Iconic Stuka fixed spatted landing gear ("trousers") hanging from the gull-wing bends!
    for (const gx of [1.85, -1.85]) {
      addBox(gearGroup, baseMat,  0.34, 1.05, 0.56, gx, -1.08, wingZ + 0.25);
      addBox(gearGroup, baseMat,  0.40, 0.56, 1.12, gx, -1.62, wingZ + 0.20);
      addBox(gearGroup, MAT_TIRE, 0.24, 0.42, 0.46, gx, -1.78, wingZ + 0.25);
    }
    addBox(gearGroup, MAT_DARK_STEEL, 0.12, 0.36, 0.12, 0, -0.36, tailZ);
    addBox(gearGroup, MAT_TIRE,       0.18, 0.32, 0.32, 0, -0.54, tailZ);
  } else if (isTricycle) {
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.08, 0.16,  0,    -0.96,  2.35);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.54, 0.54,  0,    -1.48,  2.35);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.08, 0.18,  2.28, -0.96,  0.52);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.08, 0.18, -2.28, -0.96,  0.52);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62,  2.28, -1.48,  0.52);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62, -2.28, -1.48,  0.52);
  } else {
    const gearX = isCorsair ? 1.92 : (isFw190 || isJug || isP51 || isIL2) ? 1.62 : is109 ? 0.96 : 1.15;
    const splay = is109 ? 0.18 : 0.0;
    const strutH = isCorsair ? 0.96 : 1.38;
    const strutY = isCorsair ? -1.22 : -1.16;
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, strutH, 0.16,  gearX, strutY, 1.12, 0, 0, -splay);
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, strutH, 0.16, -gearX, strutY, 1.12, 0, 0,  splay);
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
    afterburnerMeshes: [],
    vaporCone: null,
    swingPivots: null,
    engineSmokeOffsets,
    fireOffsets,
    gearGroup,
    wingLTip,
    wingRTip,
    tailFin,
    retractableGear: !(isBiplane || isTriplane || isStuka)
  };
}
// ---- Distance LOD: when an aircraft is only a few pixels on screen it is swapped for a 3-box proxy (1 draw call, ~100 tris).
//      All original children move under `holder` (so every animation keeps working on them) and the holder is simply hidden.
const LOD_PROXY_MATS = new Map();
function mergeBoxes(parts) {
  let vn = 0, inn = 0;
  const gs = parts.map(([w, h, l, x, y, z]) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); vn += g.attributes.position.count; inn += g.index.count; return g; });
  const pos = new Float32Array(vn * 3), nor = new Float32Array(vn * 3), idx = new Uint16Array(inn);
  let vo = 0, io = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3);
    for (let k = 0; k < g.index.count; k++) idx[io++] = g.index.array[k] + vo;
    vo += g.attributes.position.count; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}
// bombs / missiles hanging on the aircraft: follow the loadout string, the station mask and the wings that are still attached
function syncEntOrdnance(ent, p) {
  const bt = p.bt && p.bt !== "none" ? p.bt : null;
  let o = ent.ord;
  if (!o || o.mesh !== ent.meshObj || o.ld !== p.ld || o.bt !== bt || o.irt !== p.irt || o.radt !== p.radt) {
    if (o && o.h) removeOrdnance(o.h);
    const def = AIRCRAFT[p.ac];
    let h = null;
    try { h = p.ld && def ? buildOrdnance(ent.meshObj, p.ac, p.ld, { b: bt, i: p.irt || null, r: p.radt || null }, def) : null; } catch (e) { h = null; }
    o = ent.ord = { h, mesh: ent.meshObj, ld: p.ld, bt, irt: p.irt, radt: p.radt };
  }
  if (o.h) updateOrdnance(o.h, p.stm | 0, (p.pt ? p.pt[0] : 100) > 0, (p.pt ? p.pt[1] : 100) > 0);
}

function attachPlaneLod(meshObj) {
  const root = meshObj.root;
  if (!root || meshObj.lod) return meshObj;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  if (!(size.x > 0.1 && size.z > 0.1)) return meshObj;
  // colour of the biggest paint material (so the dot matches the aircraft)
  let best = null, bestN = 0;
  root.traverse((o) => { if (o.isMesh && o.material && o.material.color && o.geometry.attributes.position.count > bestN) { bestN = o.geometry.attributes.position.count; best = o.material.color; } });
  const hex = best ? best.getHex() : 0x667788;
  let mat = LOD_PROXY_MATS.get(hex);
  if (!mat) { mat = new THREE.MeshLambertMaterial({ color: hex }); LOD_PROXY_MATS.set(hex, mat); }
  const L = size.z, span = size.x, H = Math.max(size.y, L * 0.12);
  const geo = mergeBoxes([
    [Math.max(span * 0.09, 0.5), H * 0.55, L, c.x, c.y, c.z],                          // fuselage
    [span, H * 0.07, L * 0.26, c.x, c.y, c.z + L * 0.06],                               // wing
    [span * 0.34, H * 0.06, L * 0.13, c.x, c.y, c.z - L * 0.42],                        // tailplane
    [Math.max(span * 0.03, 0.2), H * 0.8, L * 0.15, c.x, c.y + H * 0.3, c.z - L * 0.42] // fin
  ]);
  const proxy = new THREE.Mesh(geo, mat);
  proxy.visible = false;
  const holder = new THREE.Group();
  for (const k of root.children.slice()) holder.add(k);
  root.add(holder, proxy);
  (meshObj.mergedGeometries = meshObj.mergedGeometries || []).push(geo);
  meshObj.lod = { holder, proxy, size: Math.max(L, span), lite: false };
  return meshObj;
}
// called every frame per remote aircraft: px = approximate size on screen
function updatePlaneLod(meshObj, distance, focalPx, thresholdPx) {
  const lod = meshObj.lod;
  if (!lod) return;
  const px = (lod.size * focalPx) / Math.max(1, distance);
  if (!lod.lite && px < thresholdPx) { lod.lite = true; lod.holder.visible = false; lod.proxy.visible = true; }
  else if (lod.lite && px > thresholdPx * 1.35) { lod.lite = false; lod.holder.visible = true; lod.proxy.visible = false; }
}

function buildBlockyPlaneMesh(aircraftId, team = "blue", skinId = "default") {
  return attachPlaneLod(optimizeAircraftMesh(buildBlockyPlaneMeshRaw(aircraftId, team, skinId)));
}

// ==================== BLOCKY EJECTION PARACHUTE, MISSILE & BALLISTIC BOMB SIGHT ====================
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

function buildMissileMesh() {
  const g = new THREE.Group();
  addBox(g, MAT_WHITE,      0.24, 0.24, 2.65, 0, 0,  0.0);
  addBox(g, MAT_DARK_STEEL, 0.20, 0.20, 0.48, 0, 0,  1.52);
  addBox(g, MAT_CRIMSON,    0.76, 0.06, 0.52, 0, 0, -1.05);
  addBox(g, MAT_CRIMSON,    0.06, 0.76, 0.52, 0, 0, -1.05);
  const glow = addBox(g, new THREE.MeshBasicMaterial({ color: 0xfef08a }), 0.34, 0.34, 0.95, 0, 0, -1.75);
  g.visible = false;
  g.frustumCulled = false;
  return { group: g, glow };
}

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

  const ringGeo = new THREE.RingGeometry(24, 28, 36);
  ringGeo.rotateX(-Math.PI * 0.5);
  g.add(new THREE.Mesh(ringGeo, mat));

  const innerGeo = new THREE.RingGeometry(4.5, 6.2, 24);
  innerGeo.rotateX(-Math.PI * 0.5);
  g.add(new THREE.Mesh(innerGeo, mat));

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

function isLargeStrategicJet(def) {
  if (!def) return false;
  const id = def.id || "";
  return id.includes("b1b") || id.includes("tu160") || id.includes("h6k") || id.includes("vulcan");
}

// ==================== AIRFIELD NIGHT LIGHTS ====================
// Runway edge lights (white, amber on the last 600 m), green threshold / red end bars and a white approach-light row beyond each end of both runways.
// One THREE.Points draw call; the glow keeps a few pixels at any distance so a pilot finds the field at night. setLevel(0) hides it (daytime).
const AFL_VS = `
attribute vec3 aCol; varying vec3 vC; varying float vF; uniform float uLevel, uPx;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = -mv.z;
  gl_PointSize = clamp(uPx * 46.0 / max(d, 1.0), 2.2, 9.0 * uPx / 1.5) * (0.55 + 0.45 * uLevel);
  vC = aCol; vF = clamp(1.0 - d / 16000.0, 0.25, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const AFL_FS = `
varying vec3 vC; varying float vF; uniform float uLevel;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p);
  if (r > 1.0) discard;
  float core = exp(-r * 9.0), halo = exp(-r * 2.6) * 0.45;
  vec3 c = vC * (core * 1.6 + halo) * uLevel * vF + vec3(1.0) * core * core * 0.6 * uLevel;
  gl_FragColor = vec4(c, (core + halo) * uLevel);
}`;
function buildAirfieldLights(mapId) {
  const pos = [], col = [];
  const add = (x, z, hex, lift = 0.7) => { const c = new THREE.Color(hex); pos.push(x, sampleSurfaceHeight(x, z, mapId) + lift, z); col.push(c.r, c.g, c.b); };
  for (const rw of [HA_CONFIG.runways.blue, HA_CONFIG.runways.red]) {
    if (!rw) continue;
    const L = rw.length, hw = (rw.width || 68) * 0.5 + 2.5;
    const n = Math.max(2, Math.round(L / 55));
    for (let i = 0; i <= n; i++) {
      const dz = -L / 2 + (L * i) / n;
      const amber = Math.abs(dz) > L / 2 - 600;
      for (const sx of [-1, 1]) add(rw.x + sx * hw, rw.z + dz, amber ? 0xffc36a : 0xfff6e2);
    }
    for (const end of [-1, 1]) {
      for (let x = -hw; x <= hw + 0.1; x += 6) { add(rw.x + x, rw.z + end * (L / 2 + 2), 0x46ff7a); add(rw.x + x, rw.z + end * (L / 2 + 7), 0xff3b2e); }
      for (let k = 1; k <= 6; k++) for (let x = -12; x <= 12.1; x += 6) add(rw.x + x, rw.z + end * (L / 2 + 30 + k * 60), 0xfff3d8, 1.2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.ShaderMaterial({
    vertexShader: AFL_VS, fragmentShader: AFL_FS, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { uLevel: { value: 0 }, uPx: { value: Math.min(2, window.devicePixelRatio || 1) } }
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 8; points.visible = false;
  return {
    points,
    setLevel(k) { mat.uniforms.uLevel.value = k; points.visible = k > 0.02; },
    dispose() { geo.dispose(); mat.dispose(); }
  };
}

// ==================== MAIN EXPORTED 3D FLIGHT & HANGAR WORLD CONTROLLER ====================
export function createHeavyAirWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.maxPR));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (Q.tone) applyToneMapping(renderer, 1.0);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.6, 26000);
  const hangarCamera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.2, 260);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7cb8e4);
  scene.fog = new THREE.FogExp2(0x9ec8e6, 0.00016);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x3b4d38, 1.15);
  const sun  = new THREE.DirectionalLight(0xfffbeb, 1.35);
  sun.position.set(800, 1400, 600);
  scene.add(hemi, sun);

  const skyDome = createSkyDome(sun.position);
  scene.add(skyDome.mesh);
  let audioHooks = null;
  let airfieldLights = null, timeLightsK = 0;                 // runway / approach lights, switched on by the time of day (dusk .. pre-dawn)
  const blobShadows = createBlobShadows(scene, 24);
  const weatherFx = createWeatherFx(scene, hemi, sun, skyDome, {
    groundAt: (x, z) => sampleSurfaceHeight(x, z, currentMapId || "kursk_fields"),
    setExposure: (e) => { if (Q.tone) renderer.toneMappingExposure = e; },
    onTime: (T, dir, wd) => {
      blobShadows.setSun(dir, (T.shadow == null ? 1 : T.shadow) * (1 - wd.dark * 0.5 * (1 - T.mapK)));
      timeLightsK = T.lights || 0;
      if (airfieldLights) airfieldLights.setLevel(timeLightsK);
    },
    onThunder: (level, delaySec) => { if (audioHooks && audioHooks.thunder) audioHooks.thunder(level, delaySec); },
    onRain: (level) => { if (audioHooks && audioHooks.rain) audioHooks.rain(level); }
  });
  const shadowEntries = [];

  const bombSight = buildBombSightMarker();
  scene.add(bombSight.group);

  const fullHangar = buildFullHangarScene();
  let hangarPlaneId = null;
  let hangarLoadSig = "";
  let hangarSkinId = "default";
  let hangarBuiltObj = null;

  let currentMapId = null;
  let currentMapObj = null;
  // jet blast / prop wash spray, dust and snow + foam scars on the water (see groundFx.js)
  const groundFx = createGroundFx(scene, { sprayMax: Math.round(Q.particles * 0.9), decalMax: Math.round(Q.particles * 0.4), quality: Q.spray == null ? 1 : Q.spray });

  let currentWeatherId = "partly", currentTimeId = "noon";
  /** timeId: TIME_OF_DAY id (catalog.js); omitted = noon (hangar views, intro film, studio) */
  function setMap(mapId, weatherId, timeId) {
    const m = getMapDef(mapId);
    const wx = weatherId || currentWeatherId || "partly";
    const tod = timeId || "noon";
    if (currentMapId === m.id && currentMapObj) {
      if (wx !== currentWeatherId || tod !== currentTimeId) { currentWeatherId = wx; currentTimeId = tod; weatherFx.apply(m, wx, tod); }   // same theatre, new weather / hour
      return;
    }

    if (currentMapObj) {
      scene.remove(currentMapObj.group);
      currentMapObj.dispose();
      currentMapObj = null;
    }
    if (airfieldLights) { scene.remove(airfieldLights.points); airfieldLights.dispose(); airfieldLights = null; }

    currentMapId = m.id;
    groundFx.setMap(m.id);
    scene.background = new THREE.Color(m.skyColor || 0x7cb8e4);
    scene.fog = new THREE.FogExp2(m.fogColor || 0x9ec8e6, m.fogDensity || 0.00016);
    sun.color.setHex(m.sunColor || 0xfffbeb);
    skyDome.setColors(m.skyColor || 0x7cb8e4, m.fogColor || 0x9ec8e6, m.sunColor || 0xfffbeb);

    // (the hemisphere ground colour of the biome is set by weatherFx.apply, darkened by the time of day)

    currentMapObj = buildAirspaceMap(m.id);
    groundFx.setPaved(currentMapObj.roadNet);          // spray over roads / runways is asphalt dust, not terrain
    scene.add(currentMapObj.group);
    airfieldLights = buildAirfieldLights(m.id);
    scene.add(airfieldLights.points);
    currentWeatherId = wx; currentTimeId = tod;
    weatherFx.apply(m, wx, tod);
  }

  setMap("kursk_fields");

  // Offscreen Hover Miniature 3D Renderer (for Tech Tree corner tooltip)
  let miniRenderer = null;
  let miniScene = null;
  let miniCamera = null;
  let miniHolder = null;
  let miniPlaneKey = null;
  let miniProps = [];
  let miniBuilt = null;

  function renderHoverMiniPreview(destCanvas, aircraftId, yaw = 0.65, skinId = "default") {
    if (!destCanvas || !aircraftId) return;
    const pw = destCanvas.width || 246;
    const ph = destCanvas.height || 138;
    if (!miniRenderer) {
      miniRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      applyToneMapping(miniRenderer, 1.0);
      miniRenderer.setPixelRatio(1);
      miniRenderer.setSize(pw, ph);
      miniScene = new THREE.Scene();
      miniScene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.50));
      const dl = new THREE.DirectionalLight(0xfffbeb, 1.35);
      dl.position.set(8, 12, 10);
      miniScene.add(dl);
      miniCamera = new THREE.PerspectiveCamera(38, pw / ph, 0.1, 160);
      miniHolder = new THREE.Group();
      miniScene.add(miniHolder);
    }

    const key = `${aircraftId}|${skinId || "default"}`;
    if (miniPlaneKey !== key) {
      miniPlaneKey = key;
      miniHolder.clear();
      disposeAircraftMesh(miniBuilt);
      const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
      const built = buildBlockyPlaneMesh(aircraftId, "blue", skinId || "default");
      miniBuilt = built;
      if (built.swingPivots) {
        built.swingPivots.left.rotation.y  =  built.swingPivots.baseSweep;
        built.swingPivots.right.rotation.y = -built.swingPivots.baseSweep;
      }
      miniProps = built.propPivots || [];
      miniHolder.add(built.root);

      const dist =
        def.shape === "heavy_bomber" || isLargeStrategicJet(def) ? 24.5 :
        def.shape === "twin_bomber" || def.shape === "jet_bomber" ? 18.5 :
        def.shape === "jet_modern" || def.shape === "jet_supersonic" ? 16.0 :
        def.shape === "twin_engine" || def.isJet ? 14.5 : 12.4;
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

  // ==================== FULL-SCREEN 3D HANGAR RENDERER (SUPPORTS SKINS) ====================
  function renderFullHangar(dt, aircraftId, orbitYaw = 0.65, orbitPitch = 0.22, isBroken = false, skinId = "default", loadout = null) {
    const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
    const reqSkin = skinId || "default";

    const loadSig = loadout ? `${loadout.st}|${loadout.bomb}|${loadout.ir}|${loadout.radar}` : "";
    if (hangarPlaneId !== def.id || hangarSkinId !== reqSkin || !hangarBuiltObj || hangarLoadSig !== loadSig) {
      hangarLoadSig = loadSig;
      hangarPlaneId = def.id;
      hangarSkinId = reqSkin;
      fullHangar.planeHolder.clear();
      disposeAircraftMesh(hangarBuiltObj);
      hangarBuiltObj = buildBlockyPlaneMesh(def.id, "blue", reqSkin);

      if (hangarBuiltObj.swingPivots) {
        hangarBuiltObj.swingPivots.left.rotation.y  =  hangarBuiltObj.swingPivots.baseSweep;
        hangarBuiltObj.swingPivots.right.rotation.y = -hangarBuiltObj.swingPivots.baseSweep;
      }

      const isBomberMulti = def.shape === "heavy_bomber" || def.shape === "twin_bomber";
      const isTricycle = (def.groundPitch || 0) < 0.08;
      const sitY = isBomberMulti ? 2.38 : isTricycle ? 1.85 : 2.12;
      hangarBuiltObj.root.position.set(0, sitY, 0);
      hangarBuiltObj.root.rotation.x = -(def.groundPitch || 0);
      fullHangar.planeHolder.add(hangarBuiltObj.root);
      // hanging bombs / missiles exactly as equipped
      try {
        const h = loadout && loadout.st ? buildOrdnance(hangarBuiltObj, def.id, loadout.st, { b: loadout.bomb && loadout.bomb !== "none" ? loadout.bomb : null, i: loadout.ir || null, r: loadout.radar || null }, def) : null;
        if (h) updateOrdnance(h, 0x3fffffff, true, true);
      } catch (e) { /* visuals only */ }
    }

    if (hangarBuiltObj) {
      if (!isBroken) {
        for (const pv of (hangarBuiltObj.propPivots || [])) pv.rotation.z += 5.5 * dt;
        hangarBuiltObj.root.rotation.z = 0;
      } else {
        hangarBuiltObj.root.rotation.z = 0.07;
      }
    }

    const radius =
      def.shape === "heavy_bomber" || isLargeStrategicJet(def) ? 22.5 :
      def.shape === "twin_bomber" || def.shape === "jet_bomber" ? 17.5 :
      def.shape === "jet_modern" || def.shape === "jet_supersonic" ? 15.2 :
      def.shape === "twin_engine" || def.isJet ? 13.8 : 11.8;
    const clampedPitch = Math.max(0.08, Math.min(0.75, orbitPitch));
    const camX = Math.sin(orbitYaw) * Math.cos(clampedPitch) * radius;
    const camY = Math.max(1.8, Math.sin(clampedPitch) * radius + 2.1);
    const camZ = Math.cos(orbitYaw) * Math.cos(clampedPitch) * radius;

    hangarCamera.position.set(camX, camY, camZ);
    hangarCamera.lookAt(0, 1.8, 0);
    renderer.render(fullHangar.hScene, hangarCamera);
  }

  // ==================== ZERO-GC REUSABLE TRACER, BOMB, MISSILE, FLARE & PARTICLE POOLS ====================
  const MAT_TRACER_BLUE   = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const MAT_TRACER_RED    = new THREE.MeshBasicMaterial({ color: 0xfb923c });
  const MAT_TRACER_CANNON = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const MAT_BOMB_BODY     = getSolidMat("#1e293b", 35);
  const MAT_BOMB_FIN      = getSolidMat("#eab308");
  const MAT_FLARE_ORB     = new THREE.MeshBasicMaterial({ color: 0xfffbeb });

  const MAX_TRACERS = 180;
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

  const MAX_MISSILES = 36;
  const missilePool = [];
  for (let i = 0; i < MAX_MISSILES; i++) {
    const built = buildMissileMesh();
    scene.add(built.group);
    missilePool.push({ ...built, inUse: false });
  }
  const activeMissiles = new Map();

  const MAX_FLARES = 64;
  const flarePool = [];
  let flareCursor = 0;
  for (let i = 0; i < MAX_FLARES; i++) {
    const mesh = new THREE.Mesh(GEO_BOX, MAT_FLARE_ORB);
    mesh.scale.setScalar(0.72);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    flarePool.push({ mesh, active: false, vx: 0, vy: 0, vz: 0, age: 0, life: 2.2, smokeCd: 0 });
  }

  // Particles: two instanced soft-billboard layers (smoke = sorted normal blending, fire = additive), see particleFx.js
  const MAX_PARTICLES = Q.particles;
  const particlePool = [];
  let particleCursor = 0;
  const particleR = createParticleRenderer(scene, MAX_PARTICLES);
  const _pColor = new THREE.Color();
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particlePool.push({ active: false, kind: 0, seed: 0, spin: 0, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, vx: 0, vy: 0, vz: 0, size: 1, grow: 1.5, grav: 0, age: 0, life: 1, alpha: 0, scale: 1 });
  }
  function flushParticleInstances() { particleR.flush(particlePool, camera); }

  // Interpolation delay is adaptive: 110 ms on a clean link, growing with measured arrival jitter (max 300 ms) so a shaky connection
  // keeps interpolating between real snapshots instead of freezing / extrapolating; it slews slowly so the world never lurches.
  const INTERP_MIN_MS = 110, INTERP_MAX_MS = 300;
  let interpDelayMs = 120;
  let netJitterMs = 0;
  let srvClockInit = false;
  let srvClockOffset = 0;

  const planeEnts      = new Map();
  const planeEntsByIdx = new Map();
  const parachutes     = [];
  let baseSmokeCd = 0;

  const camDirSmooth = new THREE.Vector3(0, 0, -1);
  let camDirInit = false;
  let buffetClock = 0;

  const tmpVec       = new THREE.Vector3();
  const tmpFwd       = new THREE.Vector3();
  const tmpUp        = new THREE.Vector3();
  const tmpAim       = new THREE.Vector3();
  const tmpLook      = new THREE.Vector3();
  const tmpFxPos     = new THREE.Vector3();
  const tmpPitchV    = new THREE.Vector3();
  const tmpV0        = new THREE.Vector3();
  // (audioHooks is declared above, next to the weather fx)
  const tmpCamFwd = new THREE.Vector3(), tmpCamUp = new THREE.Vector3();
  function setAudioHooks(h) { audioHooks = h || null; }
  function getCameraPose() {
    camera.getWorldDirection(tmpCamFwd);
    tmpCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    return { x: camera.position.x, y: camera.position.y, z: camera.position.z,
      fx: tmpCamFwd.x, fy: tmpCamFwd.y, fz: tmpCamFwd.z, ux: tmpCamUp.x, uy: tmpCamUp.y, uz: tmpCamUp.z };
  }
  function getMissileAudioStates() {
    const out = [];
    for (const e of activeMissiles.values()) if (!e.own) out.push({ x: e.x, y: e.y, z: e.z, vx: e.vx, vy: e.vy, vz: e.vz });
    return out;
  }
  const tmpV1        = new THREE.Vector3();
  const tmpQ0        = new THREE.Quaternion();
  const tmpQ1        = new THREE.Quaternion();
  const tmpMountOff  = new THREE.Vector3();
  const tmpOwnerPos  = new THREE.Vector3();
  const tmpOwnerQuat = new THREE.Quaternion();
  const tmpOwnerVel  = new THREE.Vector3();

  function getLiveOwnerPose(ownerNetIdx, localPred, myId) {
    if (ownerNetIdx === undefined || ownerNetIdx === null || ownerNetIdx < 0) return null;
    const ent = planeEntsByIdx.get(ownerNetIdx);
    if (!ent) return null;
    if (localPred && localPred.alive && ent.id === myId) {
      tmpOwnerPos.set(localPred.x, localPred.y, localPred.z);
      tmpOwnerQuat.set(localPred.q.x, localPred.q.y, localPred.q.z, localPred.q.w).normalize();
      tmpOwnerVel.set(localPred.vx, localPred.vy, localPred.vz);
    } else {
      tmpOwnerPos.copy(ent.curPos);
      tmpOwnerQuat.copy(ent.curQuat);
      tmpOwnerVel.copy(ent.vel);
    }
    return { ent, pos: tmpOwnerPos, quat: tmpOwnerQuat, vel: tmpOwnerVel };
  }

  function releaseMissileSlot(ent) {
    if (ent && ent.slot) {
      ent.slot.inUse = false;
      ent.slot.group.visible = false;
    }
  }

  function resetMatch() {
    for (const ent of planeEnts.values()) { scene.remove(ent.meshObj.root); disposeAircraftMesh(ent.meshObj); }
    planeEnts.clear();
    planeEntsByIdx.clear();

    for (const mEnt of activeMissiles.values()) releaseMissileSlot(mEnt);
    activeMissiles.clear();

    aqSkipUntil = performance.now() + 5000; aqEma = 16; aqBad = 0; aqGood = 0;
    camDirInit = false;
    srvClockInit = false;
    srvClockOffset = 0;
    interpDelayMs = 120; netJitterMs = 0;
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
    for (let i = 0; i < MAX_FLARES; i++) {
      flarePool[i].active = false;
      flarePool[i].mesh.visible = false;
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      particlePool[i].active = false;
    }
    particleR.clear();
    for (const ch of parachutes) scene.remove(ch.mesh);
    parachutes.length = 0;
  }

  function spawnTracer(teamIdx, isHeavy, x, y, z, vx, vy, vz, rMax) {
    const slot = tracerPool[tracerCursor];
    tracerCursor = (tracerCursor + 1) % MAX_TRACERS;

    const m = slot.mesh;
    m.material = isHeavy ? MAT_TRACER_CANNON : (teamIdx === 0 ? MAT_TRACER_BLUE : MAT_TRACER_RED);
    m.scale.set(isHeavy ? 0.28 : 0.16, isHeavy ? 0.28 : 0.16, isHeavy ? 5.6 : 4.2);
    m.position.set(x, y, z);
    m.lookAt(x + vx, y + vy, z + vz);
    m.visible = true;

    slot.active = true;
    slot.vx = vx; slot.vy = vy; slot.vz = vz;
    slot.age = 0;
    slot.life = rMax > 0 ? Math.max(0.35, Math.min(3.2, rMax / Math.max(60, Math.hypot(vx, vy, vz)))) : 1.85;   // the round is gone at its real maximum range
  }

  function spawnBomb(x, y, z, vx, vy, vz) {
    const slot = bombPool[bombCursor];
    bombCursor = (bombCursor + 1) % MAX_BOMBS;

    slot.mesh.position.set(x, y, z);
    slot.mesh.lookAt(x + vx, y + vy, z + vz);
    slot.mesh.visible = true;
    slot.active = true;
    slot.vx = vx; slot.vy = vy; slot.vz = vz;
    slot.age = 0;
  }

  function spawnFlareBurst(x, y, z, vx, vy, vz) {
    for (let k = 0; k < 4; k++) {
      const slot = flarePool[flareCursor];
      flareCursor = (flareCursor + 1) % MAX_FLARES;

      slot.mesh.position.set(x, y, z);
      slot.mesh.scale.setScalar(0.75 + Math.random() * 0.25);
      slot.mesh.visible = true;
      slot.active = true;
      slot.vx = vx + (Math.random() - 0.5) * 28;
      slot.vy = vy - 4 - Math.random() * 14;
      slot.vz = vz + (Math.random() - 0.5) * 28;
      slot.age = 0;
      slot.life = 1.9 + Math.random() * 0.7;
      slot.smokeCd = 0;
    }
  }

  function spawnParticle(x, y, z, vx, vy, vz, size, hex, life, grow = 1.6, grav = 0) {
    const slot = particlePool[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;

    _pColor.setHex(hex);
    slot.r = _pColor.r; slot.g = _pColor.g; slot.b = _pColor.b;
    slot.x = x; slot.y = y; slot.z = z;
    slot.scale = size;
    slot.alpha = 0.90;
    slot.kind = (hex === 0xf97316 || hex === 0xfef08a || hex === 0xfef3c7) ? 1 : 0;      // flames / sparks / flares glow (additive), the rest is smoke
    slot.seed = Math.random();
    slot.spin = (Math.random() - 0.5) * 2.4;

    slot.active = true;
    slot.vx = vx; slot.vy = vy; slot.vz = vz;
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
      spawnParticle(
        x, y, z,
        Math.cos(a) * Math.cos(el) * spd,
        Math.sin(el) * spd + 8,
        Math.sin(a) * Math.cos(el) * spd,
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

  function syncMissiles(missilesList, localPred = null, myId = null) {
    if (!Array.isArray(missilesList)) return;
    const seen = new Set();

    for (const m of missilesList) {
      const id       = Array.isArray(m) ? m[0] : m.id;
      const isRadar  = Array.isArray(m) ? (m[1] === 1) : Boolean(m.isRadar);
      const x        = Array.isArray(m) ? m[2] : m.x;
      const y        = Array.isArray(m) ? m[3] : m.y;
      const z        = Array.isArray(m) ? m[4] : m.z;
      const vx       = Array.isArray(m) ? m[5] : m.vx;
      const vy       = Array.isArray(m) ? m[6] : m.vy;
      const vz       = Array.isArray(m) ? m[7] : m.vz;
      const ownerIdx = Array.isArray(m) && m.length > 8 ? m[8] : -1;
      const side     = Array.isArray(m) && m.length > 9 ? m[9] : 0;

      seen.add(id);
      let ent = activeMissiles.get(id);
      if (!ent) {
        const slot = missilePool.find((s) => !s.inUse);
        if (!slot) continue;
        slot.inUse = true;

        let visOffX = 0, visOffY = 0, visOffZ = 0;
        const pose = getLiveOwnerPose(ownerIdx, localPred, myId);
        if (pose) {
          const srvP = pose.ent.data;
          const distFromSrvLauncher = Math.hypot(x - srvP.x, y - srvP.y, z - srvP.z);
          if (distFromSrvLauncher < 380) {
            tmpMountOff.set(side || 0, -0.65, 1.8).applyQuaternion(pose.quat).add(pose.pos);
            visOffX = tmpMountOff.x - x;
            visOffY = tmpMountOff.y - y;
            visOffZ = tmpMountOff.z - z;
          }
        }

        slot.group.position.set(x + visOffX, y + visOffY, z + visOffZ);
        slot.group.lookAt(x + visOffX + vx, y + visOffY + vy, z + visOffZ + vz);
        slot.group.visible = true;
        ent = {
          id,
          slot,
          isRadar,
          x, y, z,
          tx: x, ty: y, tz: z,
          vx, vy, vz,
          visOffX, visOffY, visOffZ,
          smokeCd: 0,
          own: Boolean(pose && pose.ent.id === myId)
        };
        activeMissiles.set(id, ent);
        if (!ent.own && audioHooks && audioHooks.missileLaunch) audioHooks.missileLaunch(x, y, z);
      } else {
        ent.tx = x; ent.ty = y; ent.tz = z;
        ent.vx = vx; ent.vy = vy; ent.vz = vz;
      }
    }

    for (const [id, ent] of Array.from(activeMissiles.entries())) {
      if (!seen.has(id)) {
        releaseMissileSlot(ent);
        activeMissiles.delete(id);
      }
    }
  }

  function syncFrame(frame, localPred = null, myId = null) {
    if (!frame || !Array.isArray(frame.planes)) return;
    const rxNow = performance.now();

    if (Array.isArray(frame.bases)) syncBasesVisual(frame.bases);

    const snapTime = Number.isFinite(frame.st) ? frame.st : rxNow;
    const measuredOffset = rxNow - snapTime;
    if (!srvClockInit || Math.abs(measuredOffset - srvClockOffset) > 650) {
      srvClockOffset = measuredOffset;
      srvClockInit = true;
    } else {
      const dev = Math.abs(measuredOffset - srvClockOffset);
      netJitterMs += (dev - netJitterMs) * (dev > netJitterMs ? 0.25 : 0.04);          // jumps up fast, relaxes slowly
      const want = Math.min(INTERP_MAX_MS, Math.max(INTERP_MIN_MS, 85 + netJitterMs * 3.2));
      interpDelayMs += Math.max(-1.5, Math.min(3, want - interpDelayMs));          // per-frame slew limit (ms)
      srvClockOffset += (measuredOffset - srvClockOffset) * 0.06;
    }

    const seen = new Set();
    for (const p of frame.planes) {
      seen.add(p.id);
      if (p.hid) {
        // Server withheld this enemy's position (not spotted by anyone on my team): keep scoreboard data only.
        const hEnt = planeEnts.get(p.id);
        if (hEnt) {
          hEnt.hidden = true;
          hEnt.data = { ...hEnt.data, alive: 0, wd: 1, hid: 1, k: p.k, d: p.d, resp: p.resp, assists: p.assists, hp: p.hp };
          hEnt.meshObj.root.visible = false;
        }
        continue;
      }
      const qLen = Math.hypot(p.qx, p.qy, p.qz, p.qw) || 1;
      const snap = {
        t: snapTime,
        x: p.x, y: p.y, z: p.z,
        qx: p.qx / qLen, qy: p.qy / qLen, qz: p.qz / qLen, qw: p.qw / qLen,
        vx: p.vx, vy: p.vy, vz: p.vz
      };
      const reqSkin = p.sk || "default";

      let ent = planeEnts.get(p.id);
      if (!ent) {
        const meshObj = buildBlockyPlaneMesh(p.ac, p.team, reqSkin);
        if (meshObj.swingPivots) {
          meshObj.swingPivots.left.rotation.y  =  meshObj.swingPivots.baseSweep;
          meshObj.swingPivots.right.rotation.y = -meshObj.swingPivots.baseSweep;
        }
        meshObj.root.position.set(p.x, p.y, p.z);
        const q = new THREE.Quaternion(snap.qx, snap.qy, snap.qz, snap.qw);
        meshObj.root.quaternion.copy(q);
        scene.add(meshObj.root);
        ent = {
          id: p.id,
          skinId: reqSkin,
          meshObj,
          data: p,
          curPos: new THREE.Vector3(p.x, p.y, p.z),
          curQuat: q.clone(),
          vel: new THREE.Vector3(p.vx, p.vy, p.vz),
          snaps: [snap],
          smokeCd: 0,
          fireCd: 0,
          vaporPuffCd: 0,
          gearAnim: p.gd ? 1 : 0
        };
        planeEnts.set(p.id, ent);
      } else {
        // Dynamically swap 3D aircraft skin if pilot changed camouflage in Pre-Match Briefing!
        if (ent.skinId !== reqSkin) {
          scene.remove(ent.meshObj.root); disposeAircraftMesh(ent.meshObj);
          const rebuilt = buildBlockyPlaneMesh(p.ac, p.team, reqSkin);
          if (rebuilt.swingPivots) {
            rebuilt.swingPivots.left.rotation.y  =  rebuilt.swingPivots.baseSweep;
            rebuilt.swingPivots.right.rotation.y = -rebuilt.swingPivots.baseSweep;
          }
          rebuilt.root.position.copy(ent.curPos);
          rebuilt.root.quaternion.copy(ent.curQuat);
          scene.add(rebuilt.root);
          ent.meshObj = rebuilt;
          ent.skinId = reqSkin;
        }

        const prevSnap = ent.snaps[ent.snaps.length - 1];
        const jumpDist = prevSnap ? Math.hypot(p.x - prevSnap.x, p.z - prevSnap.z) : 0;
        const respawned = ((!ent.data.alive || ent.data.wd) && p.alive && !p.wd) || jumpDist > 260 || ent.hidden;
        ent.hidden = false;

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
      if (p.netIdx !== undefined) planeEntsByIdx.set(p.netIdx, ent);
      ent.meshObj.root.visible = Boolean(p.alive && !p.wd);
      syncEntOrdnance(ent, p);
    }

    for (const [id, ent] of Array.from(planeEnts.entries())) {
      if (!seen.has(id)) {
        if (ent.data?.netIdx !== undefined) planeEntsByIdx.delete(ent.data.netIdx);
        scene.remove(ent.meshObj.root); disposeAircraftMesh(ent.meshObj);
        planeEnts.delete(id);
      }
    }

    if (Array.isArray(frame.missiles)) syncMissiles(frame.missiles, localPred, myId);

    // Compact events: [0=shot/AAA], [1=hit], [2=eject], [3=bomb_drop], [4=bomb_explode], [5=flare_burst]
    for (const ev of (frame.events || [])) {
      if (Array.isArray(ev)) {
        const kind = ev[0];
        if (kind === 0) {
          let sx = ev[3], sy = ev[4], sz = ev[5];
          const pose = ev.length > 9 ? getLiveOwnerPose(ev[9], localPred, myId) : null;
          if (pose) {
            const lx = Number.isFinite(ev[10]) ? ev[10] : 0;
            const ly = Number.isFinite(ev[11]) ? ev[11] : 0;
            const lz = Number.isFinite(ev[12]) ? ev[12] : 2.0;
            tmpMountOff.set(lx, ly, lz > 0 ? lz + 2.4 : lz).applyQuaternion(pose.quat).add(pose.pos);
            sx = tmpMountOff.x; sy = tmpMountOff.y; sz = tmpMountOff.z;
          }
          spawnTracer(ev[1], ev[2] === 1, sx, sy, sz, ev[6], ev[7], ev[8], ev[13]);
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
          let bx = ev[2], by = ev[3], bz = ev[4], bvx = ev[5], bvy = ev[6], bvz = ev[7];
          const pose = ev.length > 8 ? getLiveOwnerPose(ev[8], localPred, myId) : null;
          if (pose) {
            tmpMountOff.set(0, -1.4, 0).applyQuaternion(pose.quat).add(pose.pos);
            bx = tmpMountOff.x; by = tmpMountOff.y; bz = tmpMountOff.z;
            bvx = pose.vel.x; bvy = pose.vel.y - 1.5; bvz = pose.vel.z;
          }
          spawnBomb(bx, by, bz, bvx, bvy, bvz);
        } else if (kind === 4) {
          spawnBombExplosion(ev[1], ev[2], ev[3], ev[4] === 1);
          if (audioHooks && audioHooks.explosion) audioHooks.explosion(ev[1], ev[2], ev[3], ev[4] === 1);
        } else if (kind === 5) {
          let fx = ev[1], fy = ev[2], fz = ev[3], fvx = ev[4], fvy = ev[5], fvz = ev[6];
          const pose = ev.length > 7 ? getLiveOwnerPose(ev[7], localPred, myId) : null;
          if (pose) {
            tmpMountOff.set(0, -0.7, -2.4).applyQuaternion(pose.quat).add(pose.pos);
            tmpUp.set(0, 1, 0).applyQuaternion(pose.quat);
            fx = tmpMountOff.x; fy = tmpMountOff.y; fz = tmpMountOff.z;
            fvx = pose.vel.x * 0.45 - tmpUp.x * 16;
            fvy = pose.vel.y * 0.45 - tmpUp.y * 16 - 10;
            fvz = pose.vel.z * 0.45 - tmpUp.z * 16;
          }
          spawnFlareBurst(fx, fy, fz, fvx, fvy, fvz);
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

  // ---- Adaptive render resolution: if the GPU cannot hold ~40 fps, lower the pixel ratio step by step (and thin the weather
  //      effects); creep back up when there is headroom. A slow GPU then costs sharpness, never responsiveness / net-sync.
  //      Disable with ?aq=0 or localStorage.ha_aq = "0".
  const AQ_ON = Q.adaptive && (() => { try { return !(/[?&]aq=0/.test(location.search) || localStorage.getItem("ha_aq") === "0"); } catch (e) { return true; } })();
  const AQ_MAX = Math.min(window.devicePixelRatio || 1, Q.maxPR);
  const AQ_STEPS = [AQ_MAX, AQ_MAX * 0.88, AQ_MAX * 0.77, AQ_MAX * 0.67].map((v) => Math.max(0.6, Math.round(v * 100) / 100));
  let aqLevel = 0, aqEma = 16, aqLast = 0, aqSince = 0, aqBad = 0, aqGood = 0, aqSkipUntil = 0;
  function aqFrame(nowMs) {
    if (!AQ_ON) return;
    if (aqLast) aqEma += (Math.min(66, nowMs - aqLast) - aqEma) * 0.06;     // single hitches (shader compiles, model builds) are clipped
    aqLast = nowMs;
    if (nowMs - aqSince < 1000) return;
    aqSince = nowMs;
    if (nowMs < aqSkipUntil) return;                                      // warm-up after a match starts
    if (aqEma > 34 && aqLevel < AQ_STEPS.length - 1) { aqGood = 0; if (++aqBad >= 3) { aqBad = 0; aqLevel++; applyAq(); } }   // < ~29 fps for 3 s
    else if (aqEma < 19 && aqLevel > 0) { aqBad = 0; if (++aqGood >= 3) { aqGood = 0; aqLevel--; applyAq(); } }                  // comfortably > 52 fps for 3 s
    else { aqBad = 0; aqGood = 0; }
  }
  function applyAq() {
    renderer.setPixelRatio(AQ_STEPS[aqLevel]);
    renderer.setSize(window.innerWidth, window.innerHeight);
    weatherFx.setQuality(1 - aqLevel / (AQ_STEPS.length - 1));
    resize();
  }

  function render(dt, myId, aimDir, camControl = {}, localPred = null) {
    const mapId = currentMapId || "kursk_fields";
    aqFrame(performance.now());
    const renderTime = (srvClockInit ? (performance.now() - srvClockOffset) : performance.now()) - interpDelayMs;
    const lodFocalPx = (window.innerHeight * 0.5) / Math.tan((camera.fov * Math.PI / 180) * 0.5);
    buffetClock += dt;
    setFxTime(buffetClock);

    // 1. Update all visible active planes
    for (const ent of planeEnts.values()) {
      const p = ent.data;
      if (!p.alive || p.wd) {
        ent.meshObj.root.visible = false;
        continue;
      }

      const def = AIRCRAFT[p.ac] || AIRCRAFT.sopwith_camel;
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

      if (ent.meshObj.lod) {   // own aircraft always full detail; others drop to the proxy when only a few pixels wide
        if (isLocalPred || ent.id === myId) updatePlaneLod(ent.meshObj, 1, 1e9, 1);
        else updatePlaneLod(ent.meshObj, camera.position.distanceTo(ent.curPos), lodFocalPx, Q.lodPx);
      }

      const pt = Array.isArray(p.pt) ? p.pt : [100, 100, 100, 100];
      const wingLHp  = pt[0];
      const wingRHp  = pt[1];
      const tailHp   = pt[2];
      const engineHp = pt[3];

      ent.meshObj.wingLTip.visible = wingLHp > 0;
      ent.meshObj.wingRTip.visible = wingRHp > 0;
      ent.meshObj.tailFin.visible  = tailHp > 0;

      const thrVal = isLocalPred ? localPred.throttle : (p.thr || 0);
      const onG = isLocalPred ? Boolean(localPred.onGround) : Boolean(p.onG);
      const spd = ent.vel.length();
      const mach = spd / HA_CONFIG.machSpeed;

      // Spin propellers
      if (ent.meshObj.propPivots && ent.meshObj.propPivots.length > 0) {
        const rpm = engineHp <= 0 ? 2.2 : (8 + thrVal * 44 * (0.4 + 0.6 * (engineHp / 100)));
        for (const pv of ent.meshObj.propPivots) pv.rotation.z += rpm * dt;
      }

      // Dynamic Variable-Geometry Swing-Wings
      const sp = ent.meshObj.swingPivots;
      if (sp) {
        const sweepFrac = onG ? 0 : Math.max(0, Math.min(1, (mach - 0.36) / 0.62));
        const targetSweep = sp.baseSweep + (sp.maxSweep - sp.baseSweep) * sweepFrac;
        sp.curSweep += (targetSweep - sp.curSweep) * Math.min(1, 3.2 * dt);
        sp.left.rotation.y  =  sp.curSweep;
        sp.right.rotation.y = -sp.curSweep;
      }

      // Jet Afterburner Plumes
      if (ent.meshObj.afterburnerMeshes && ent.meshObj.afterburnerMeshes.length > 0) {
        const abMinThr = def.afterburner ? 0.72 : 0.85;
        const showAb = engineHp > 0 && thrVal > abMinThr;
        const abFrac = showAb ? Math.min(1, (thrVal - abMinThr) / (1 - abMinThr)) : 0;
        const flicker = 0.86 + Math.sin(buffetClock * 58 + ent.curPos.x * 0.1) * 0.16;
        const lenScale = (def.afterburner ? (0.55 + abFrac * 1.15) : (0.30 + abFrac * 0.45)) * flicker;
        const radScale = (def.afterburner ? (0.72 + abFrac * 0.45) : (0.55 + abFrac * 0.25));

        const abPow = def.afterburner ? 0.38 + abFrac * 0.62 : 0.22 + abFrac * 0.30;     // dry thrust is a faint hot haze, afterburner is the full flame
        for (const ab of ent.meshObj.afterburnerMeshes) {
          ab.visible = showAb;
          if (showAb) setExhaustPlume(ab, abPow, lenScale, radScale);
        }
      }

      // Engine blast on the surface (spray over water, dust / snow over land): depends on power, attitude and speed
      if (!isLocalPred || localPred.alive) groundFx.planeFx(dt, ent, def, thrVal, engineHp, onG, camera.position);

      // Prandtl-Glauert Transonic Vapor Cone
      const vc = ent.meshObj.vaporCone;
      if (vc) {
        const inZone = !onG && mach >= HA_CONFIG.vaporMinMach && mach <= HA_CONFIG.vaporMaxMach;
        if (inZone) {
          const halfSpan = (HA_CONFIG.vaporMaxMach - HA_CONFIG.vaporMinMach) * 0.5;
          const midMach  = (HA_CONFIG.vaporMinMach + HA_CONFIG.vaporMaxMach) * 0.5;
          const rawU = Math.max(0, 1 - Math.abs(mach - midMach) / Math.max(0.01, halfSpan));
          const intensity = rawU * rawU * (3 - 2 * rawU);

          vc.group.visible = intensity > 0.02;
          vc.setIntensity(intensity);

          const shimmer = 0.92 + intensity * 0.24 + Math.sin(buffetClock * 42 + ent.curPos.z * 0.05) * 0.04;
          vc.group.scale.set(shimmer, shimmer, 0.88 + intensity * 0.28);

          ent.vaporPuffCd -= dt;
          if (intensity > 0.30 && ent.vaporPuffCd <= 0) {
            ent.vaporPuffCd = 0.055;
            tmpFxPos.set((Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 1.6, -2.8)
              .applyQuaternion(ent.curQuat)
              .add(ent.curPos);
            spawnParticle(
              tmpFxPos.x, tmpFxPos.y, tmpFxPos.z,
              ent.vel.x * 0.15, ent.vel.y * 0.15, ent.vel.z * 0.15,
              2.2 + intensity * 2.4,
              0xf1f5f9,
              0.55,
              1.9,
              0
            );
          }
        } else {
          vc.group.visible = false;
        }
      }

      // Landing gear animation: each leg folds on its own pivot (see applyGearLegs); wing-mounted legs go with a broken wing
      const gearDownVal = isLocalPred ? localPred.gearDown : Boolean(p.gd);
      const gLegs = ent.meshObj.gearLegs;
      if (p.gb) {
        ent.gearAnim = 0;
        ent.meshObj.gearGroup.visible = false;
      } else if (!ent.meshObj.retractableGear) {
        ent.gearAnim = 1;
        ent.meshObj.gearGroup.visible = true;
        ent.meshObj.gearGroup.scale.y = 1;
        ent.meshObj.gearGroup.position.y = 0;
        if (gLegs && gLegs.length) applyGearLegs(gLegs, 1, wingLHp > 0, wingRHp > 0);
      } else {
        const tgtG = gearDownVal ? 1 : 0;
        const stepG = 0.5 * dt;                    // ~2 s stroke, in step with the actuator sound
        if (ent.gearAnim < tgtG) ent.gearAnim = Math.min(tgtG, ent.gearAnim + stepG);
        else if (ent.gearAnim > tgtG) ent.gearAnim = Math.max(tgtG, ent.gearAnim - stepG);

        if (gLegs && gLegs.length) {
          ent.meshObj.gearGroup.visible = ent.gearAnim > 0.02;
          ent.meshObj.gearGroup.scale.y = 1;
          ent.meshObj.gearGroup.position.y = 0;
          applyGearLegs(gLegs, ent.gearAnim, wingLHp > 0, wingRHp > 0);
        } else {        // legacy blocky models (no leg pivots): old squash animation
          ent.meshObj.gearGroup.visible = ent.gearAnim > 0.04;
          ent.meshObj.gearGroup.scale.y = Math.max(0.05, ent.gearAnim);
          ent.meshObj.gearGroup.position.y = (1 - ent.gearAnim) * 0.65;
        }
      }

      // Strut compression: the legs shorten by the physics compression so the tyres stay on the surface instead of sinking into it
      {
        let tgtComp = 0;
        if (onG && !p.gb) {
          const rwS = getRunwayAt(ent.curPos.x, ent.curPos.z, 0, 0);
          const terr = sampleTerrainHeight(ent.curPos.x, ent.curPos.z, mapId);
          const gY = rwS ? Math.max(terr, rwS.y + 0.26) : terr;
          tmpPitchV.set(0, 0, 1).applyQuaternion(ent.curQuat);          // nose-up pitch: the airframe pivots about its main wheels
          tgtComp = gearCompression(p.ac, ent.curPos.y, gY, ent.gearAnim > 0.95, Math.asin(Math.max(-0.95, Math.min(0.95, tmpPitchV.y))));
          // tail scrape: nose held at the tail-strike angle while rolling fast -> a little spark trail from the tail (no damage, just visual)
          if (ent.gearAnim > 0.95 && ent.vel && Math.hypot(ent.vel.x, ent.vel.z) > 9) {
            const pitchN = Math.asin(Math.max(-0.95, Math.min(0.95, tmpPitchV.y)));
            if (pitchN > 0.03) {
              const cmpN = gearCompression(p.ac, ent.curPos.y, gY, true, pitchN);
              const lim = tailPitchLimit(p.ac, (t) => gearDepthAt(p.ac, t) - cmpN, 0);
              const tp = tailContactPoint(p.ac);
              if (tp && pitchN >= lim - 0.012 && Math.random() < 0.85) {
                tmpFxPos.set(0, tp[1], tp[0]).applyQuaternion(ent.curQuat).add(ent.curPos);
                for (let k = 0; k < 2; k++) {
                  spawnParticle(
                    tmpFxPos.x + (Math.random() - 0.5) * 0.3, gY + 0.08, tmpFxPos.z + (Math.random() - 0.5) * 0.3,
                    ent.vel.x * 0.55 + (Math.random() - 0.5) * 5, 1.2 + Math.random() * 2.6, ent.vel.z * 0.55 + (Math.random() - 0.5) * 5,
                    0.10 + Math.random() * 0.07, Math.random() < 0.5 ? 0xfef08a : 0xf97316, 0.35 + Math.random() * 0.3, 1.0, 12.0
                  );
                }
              }
            }
          }
        }
        ent.gearComp = (ent.gearComp || 0) + (tgtComp - (ent.gearComp || 0)) * Math.min(1, 14 * dt);
        const cmp = ent.gearComp < 0.004 ? 0 : Math.min(ent.gearComp, 0.17);
        const gLg = ent.meshObj.gearLegs;
        if (gLg && gLg.length) {
          // the strut telescopes: each leg is shortened from its TOP (which stays buried in the wing / fuselage), so nothing pokes through the skin
          for (const pv of gLg) {
            if (pv.userData.legLen === undefined) {
              let minY = 0;
              try {
                pv.updateWorldMatrix(true, true);
                const inv = pv.matrixWorld.clone().invert();
                pv.traverse((o) => {
                  if (!o.isMesh || !o.geometry) return;
                  if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
                  const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld.clone().premultiply(inv));
                  if (bb.min.y < minY) minY = bb.min.y;
                });
              } catch (e) {}
              pv.userData.legLen = Math.max(0.6, -minY);
            }
            pv.scale.y = pv.scale.x * ((pv.userData.leg && pv.userData.leg.fixed) || ent.gearAnim > 0.95 ? 1 - cmp / pv.userData.legLen : 1);
          }
        } else if (cmp > 0 && (ent.meshObj.retractableGear === false || ent.gearAnim >= 0.99)) ent.meshObj.gearGroup.scale.y *= 1 - cmp / 1.7;
      }

      // Trailing-edge flaps: one hinged panel per wing, rotated about its hinge; hidden when retracted or when that wing / flap is gone
      const fl = ent.meshObj.flaps;
      if (fl) {
        let posL, posR, brL, brR;
        if (isLocalPred) { posL = localPred.flapL; posR = localPred.flapR; brL = localPred.flapBrokenL; brR = localPred.flapBrokenR; }
        else {
          const tgt = flapStageTarget(p.fs || 0), st = 0.42 * dt;
          ent.flapPosL = ent.flapPosL ?? tgt; ent.flapPosR = ent.flapPosR ?? tgt;
          ent.flapPosL += Math.max(-st, Math.min(st, (p.fbl ? 0 : tgt) - ent.flapPosL));
          ent.flapPosR += Math.max(-st, Math.min(st, (p.fbr ? 0 : tgt) - ent.flapPosR));
          posL = ent.flapPosL; posR = ent.flapPosR; brL = p.fbl; brR = p.fbr;
        }
        for (const [pv, pos, br, hp] of [[fl.left, posL, brL, wingLHp], [fl.right, posR, brR, wingRHp]]) {
          const a = br || hp <= 0 ? 0 : pos;
          pv.visible = a > 0.03;
          if (pv.visible) pv.quaternion.setFromAxisAngle(pv.userData.axis, -a * 0.74);
        }
      }

      // Air / dive brakes: the panels swing out with the deployment (0..1); dive-brake plates go with a broken wing
      const abk = ent.meshObj.airbrakes;
      if (abk) {
        let tgtB;
        if (isLocalPred) ent.brkPos = localPred.brk || 0;
        else { tgtB = p.ba ? 1 : 0; ent.brkPos = (ent.brkPos || 0) + Math.max(-2.2 * dt, Math.min(2.2 * dt, tgtB - (ent.brkPos || 0))); }
        for (let i = 0; i < abk.length; i++) {
          const a = abk[i];
          const wingGone = abk.length > 1 && ((i === 0 && wingLHp <= 0) || (i === 1 && wingRHp <= 0));
          a.pivot.visible = ent.brkPos > 0.03 && !wingGone;
          if (a.pivot.visible) a.pivot.quaternion.setFromAxisAngle(a.pivot.userData.axis, a.dir * a.maxAng * ent.brkPos);
        }
      }
      // a propeller that struck the ground when the aircraft nosed over is gone
      if (ent.meshObj.propPivots && ent.meshObj.propPivots.length) {
        const pb = isLocalPred ? Boolean(localPred.propBroken) : Boolean(p.pb);
        for (const pv of ent.meshObj.propPivots) pv.visible = !pb;
      }

      // Onboard fires & engine smoke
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

    // 2. Step Active Guided Missiles (pylon launch anchor smoothly converging to authoritative path)
    const mVisDecay = Math.exp(-3.4 * dt);
    for (const mEnt of activeMissiles.values()) {
      mEnt.tx += mEnt.vx * dt;
      mEnt.ty += mEnt.vy * dt;
      mEnt.tz += mEnt.vz * dt;
      const b = 1 - Math.exp(-18 * dt);
      mEnt.x += (mEnt.tx - mEnt.x) * b;
      mEnt.y += (mEnt.ty - mEnt.y) * b;
      mEnt.z += (mEnt.tz - mEnt.z) * b;

      mEnt.visOffX *= mVisDecay;
      mEnt.visOffY *= mVisDecay;
      mEnt.visOffZ *= mVisDecay;

      const rx = mEnt.x + mEnt.visOffX;
      const ry = mEnt.y + mEnt.visOffY;
      const rz = mEnt.z + mEnt.visOffZ;

      mEnt.slot.group.position.set(rx, ry, rz);
      mEnt.slot.group.lookAt(rx + mEnt.vx, ry + mEnt.vy, rz + mEnt.vz);

      mEnt.smokeCd -= dt;
      if (mEnt.smokeCd <= 0) {
        mEnt.smokeCd = 0.025;
        spawnParticle(
          rx, ry, rz,
          (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3,
          1.25,
          mEnt.isRadar ? 0xe0f2fe : 0xf8fafc,
          1.35,
          2.6,
          0
        );
      }
    }

    // 3. Step Bright Magnesium Flares / Chaff
    for (let i = 0; i < MAX_FLARES; i++) {
      const fl = flarePool[i];
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.life) {
        fl.active = false;
        fl.mesh.visible = false;
        continue;
      }
      fl.vx *= Math.max(0, 1 - 0.85 * dt);
      fl.vz *= Math.max(0, 1 - 0.85 * dt);
      fl.vy -= 14.5 * dt;
      const pos = fl.mesh.position;
      pos.x += fl.vx * dt;
      pos.y += fl.vy * dt;
      pos.z += fl.vz * dt;

      fl.smokeCd -= dt;
      if (fl.smokeCd <= 0) {
        fl.smokeCd = 0.055;
        spawnParticle(pos.x, pos.y, pos.z, 0, 1.2, 0, 0.85, 0xfef3c7, 0.75, 2.0, 0);
      }
      if (pos.y <= sampleSurfaceHeight(pos.x, pos.z, mapId)) {
        fl.active = false;
        fl.mesh.visible = false;
      }
    }

    // 4. Emit rising dark smoke from damaged / destroyed strategic bases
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

    // 5. Step Pooled Bullet Tracers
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

    // 6. Step Pooled Falling Inertia Bombs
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

    // 7. Step Pooled Particles (written into the single particle InstancedMesh)
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const pt = particlePool[i];
      if (!pt.active) continue;
      pt.age += dt;
      if (pt.age >= pt.life) {
        pt.active = false;
      } else {
        if (pt.grav) pt.vy -= pt.grav * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        const frac = pt.age / pt.life;
        pt.scale = pt.size * (1 + frac * pt.grow);
        pt.alpha = Math.max(0, 0.90 * (1 - frac));
      }
    }
    flushParticleInstances();
    groundFx.tick(dt);
    if (currentMapObj && currentMapObj.update) currentMapObj.update(dt, camera.position);

    // 8. Step Descending Parachutes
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

    // 9. Ballistic Ground Bomb Sight Circle + "X"
    const myEnt = planeEnts.get(myId);
    if (myEnt && myEnt.data.alive && !myEnt.data.wd && !myEnt.data.onG && (myEnt.data.bombs || 0) > 0) {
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
      const agl = Math.max(20, pPos.y - imp.y);
      const sightScale = Math.max(0.85, Math.min(2.2, 0.85 + (agl / 650) * 0.95));
      bombSight.group.scale.setScalar(sightScale);
      bombSight.group.visible = true;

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

    // 10. Pre-Match Briefing Overview Camera OR Active Flight Camera
    if (camControl.briefing || (myEnt && myEnt.data.wd)) {
      const rw = HA_CONFIG.runways[camControl.team || myEnt?.data?.team || "blue"];
      const ang = buffetClock * 0.08;
      const orbitR = 720;
      const cx = rw.x + Math.sin(ang) * orbitR;
      const cz = rw.z + Math.cos(ang) * orbitR;
      const cy = Math.max(sampleSurfaceHeight(cx, cz, mapId) + 280, 420);
      camera.position.set(cx, cy, cz);
      camera.up.set(0, 1, 0);
      camera.lookAt(rw.x, rw.y + 15, rw.z * 0.55);
    } else if (myEnt) {
      const pPos = myEnt.curPos;
      const pQuat = myEnt.curQuat;
      const myDef = AIRCRAFT[myEnt.data.ac] || AIRCRAFT.sopwith_camel;
      const isAlive = Boolean(myEnt.data.alive && !myEnt.data.wd);
      const isGunner = Boolean(camControl.gunnerMode) && isAlive;
      const isCockpit = Boolean(camControl.cockpit) && isAlive && !isGunner;
      myEnt.meshObj.root.visible = isAlive && !isCockpit;

      tmpFwd.set(0, 0, 1).applyQuaternion(pQuat).normalize();
      tmpUp.set(0, 1, 0).applyQuaternion(pQuat).normalize();

      if (isCockpit) {
        camera.position.copy(pPos).addScaledVector(tmpUp, 1.08).addScaledVector(tmpFwd, 0.65);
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
          myDef.shape === "heavy_bomber" || isLargeStrategicJet(myDef) ? 27.5 :
          myDef.shape === "twin_bomber" || myDef.shape === "jet_bomber" ? 21.5 :
          myDef.shape === "jet_modern" || myDef.shape === "jet_supersonic" ? 19.5 : 16.5;
        const chaseDist = !isAlive ? 30.0 : isGunner ? (baseDist * 0.78) : baseDist;
        const yOff = isGunner ? 5.2 : (myDef.shape === "heavy_bomber" || isLargeStrategicJet(myDef) ? 5.4 : 3.8);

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
    skyDome.follow(camera.position);
    let si = 0;
    for (const ent of planeEnts.values()) {
      let se = shadowEntries[si];
      if (!se) { se = { root: null, x: 0, y: 0, z: 0, ent: null }; shadowEntries[si] = se; }
      se.root = ent.meshObj.root; se.ent = ent;
      se.x = ent.curPos.x; se.y = ent.curPos.y; se.z = ent.curPos.z;
      si++;
    }
    shadowEntries.length = si;
    blobShadows.update(shadowEntries, (x, z) => sampleSurfaceHeight(x, z, mapId), true);
    if (debugCam) {         // scripted camera (test hook / intro cinematic): an object, or a function evaluated AFTER this frame's aircraft poses are final
      const dc = typeof debugCam === "function" ? debugCam() : debugCam;
      if (dc) {
        camera.position.set(dc.x, dc.y, dc.z); camera.up.set(0, 1, 0); camera.lookAt(dc.lx, dc.ly, dc.lz);
        if (dc.roll) camera.rotateZ(dc.roll);
        const wantFov = dc.fov || 68;
        if (Math.abs(camera.fov - wantFov) > 0.01) { camera.fov = wantFov; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld(); skyDome.follow(camera.position);
      }
    }
    {   // depth precision: the near plane grows with altitude (0.5 m on the ground / in the cockpit -> 3 m high up). Far objects such as the
        // flat sea meeting the flat beach otherwise z-fight and flicker.
      const wantNear = camControl.cockpit ? Math.min(1.1, Math.max(0.5, 0.5 + (camera.position.y - 25) * 0.004)) : Math.min(5.0, Math.max(0.5, 0.5 + (camera.position.y - 25) * 0.025));
      if (Math.abs(wantNear - camera.near) > 0.08) { camera.near = wantNear; camera.updateProjectionMatrix(); }
    }
    weatherFx.update(dt, camera);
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
      vx: ent.vel.x,
      vy: ent.vel.y,
      vz: ent.vel.z,
      fwdX: tmpFwd.x,
      fwdY: tmpFwd.y,
      fwdZ: tmpFwd.z,
      qx: ent.curQuat.x, qy: ent.curQuat.y, qz: ent.curQuat.z, qw: ent.curQuat.w,
      data: ent.data
    };
  }

  function getAllPlaneRenderStates() {
    const out = [];
    for (const ent of planeEnts.values()) {
      const spd = ent.vel.length();
      out.push({
        id: ent.id,
        x: ent.curPos.x,
        y: ent.curPos.y,
        z: ent.curPos.z,
        vx: ent.vel.x,
        vy: ent.vel.y,
        vz: ent.vel.z,
        speed: spd,
        mach: spd / HA_CONFIG.machSpeed,
        alive: Boolean(ent.data.alive && !ent.data.wd),
        data: ent.data
      });
    }
    return out;
  }

  let debugCam = null;   // test hook: fixed camera (window.__haWorld.setDebugCamera({x,y,z,lx,ly,lz}) / null)
  function setDebugCamera(c) { debugCam = c || null; if (!c && Math.abs(camera.fov - 68) > 0.01) { camera.fov = 68; camera.updateProjectionMatrix(); } }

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
    spawnFlareBurst,
    spawnExplosion,
    spawnBombExplosion,
    spawnWaterSplash,
    spawnParachute,
    render,
    renderFullHangar,
    renderHoverMiniPreview,
    projectToScreen,
    getPlaneRenderState,
    getAllPlaneRenderStates,
    setAudioHooks,
    getCameraPose,
    getMissileAudioStates,
    getWeatherInfo: () => weatherFx.info,
    getTimeId: () => currentTimeId,
    setDebugCamera,
    getScene: () => scene,
    getRendererInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, aqLevel, pixelRatio: renderer.getPixelRatio(), ema: Math.round(aqEma) }),
    resize
  };
}