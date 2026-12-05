// =========================================================================
// odnr/clientWorld.js — Outlaw Desert: No Return 3D Engine (Clean & Smooth)
// Anti-ESP Walker Visibility Sync • Client-Driven 60FPS Fade-In/Out Motion
// Concrete Hangar Interior + Captive Struggling Red Bot • Castle Vault 3D
// 1P & 3P Visible Arms + 3D Held Tools (Sniper, Pistol, Wrench, Binoculars)
// Zero Z-Fighting Chest & Compact Bertha-X • Supply Crates & Metal Racks
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  ODNR_CONFIG,
  RACK_SLOT_OFFSETS,
  BIOMES,
  PARTS,
  ITEMS,
  RARITIES,
  getModulePos,
  getModuleRotRad,
  getPartLocalBox,
  isPlayerBlockedByModules,
  getWalkerFloorHeightAt,
  resolveOnFootBuildingCollision,
  resolveKingdomWallCollision,
  resolveKingdomRampCollision,
  clampCannonRelativeYaw,
  getDesertHeight
} from "./catalog.js";

const UNIT_BOX  = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL  = new THREE.CylinderGeometry(1, 1, 1, 12);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 10);
const UNIT_SPH  = new THREE.SphereGeometry(1, 10, 8);
const UNIT_TOR  = new THREE.TorusGeometry(1, 0.14, 8, 18);
const UNIT_ROCK = new THREE.DodecahedronGeometry(1, 1);

// ==================== LIGHTWEIGHT PROCEDURAL CANVAS TEXTURES ====================
function makeProcTex(size, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const g = c.getContext("2d");
  drawFn(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TEX_CONCRETE = makeProcTex(256, (g, s) => {
  g.fillStyle = "#5c6066";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 1200; i++) {
    const v = i % 3 === 0 ? "rgba(255,255,255,0.06)" : i % 3 === 1 ? "rgba(18,20,24,0.12)" : "rgba(110,114,120,0.08)";
    g.fillStyle = v;
    g.fillRect((i * 71) % s, (i * 113) % s, 5, 4);
  }
  g.strokeStyle = "rgba(24,26,30,0.42)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke();
}, 14, 14);

const TEX_SAND = makeProcTex(256, (g, s) => {
  g.fillStyle = "#d6a464";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 8) {
    g.fillStyle = y % 16 === 0 ? "rgba(255,232,185,0.16)" : "rgba(130,82,34,0.13)";
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x * 0.05 + y * 0.1) * 3.5);
    g.lineTo(s, y + 4); g.lineTo(0, y + 4); g.closePath(); g.fill();
  }
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(255,244,214,0.22)" : "rgba(110,68,28,0.18)";
    g.fillRect((i * 73) % s, (i * 137) % s, 2, 2);
  }
}, 68, 68);

const TEX_GRASS = makeProcTex(256, (g, s) => {
  g.fillStyle = "#5b8940";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 59) % s, y = (i * 103) % s;
    g.fillStyle = i % 3 === 0 ? "rgba(148,195,88,0.28)" : i % 3 === 1 ? "rgba(42,74,28,0.26)" : "rgba(96,122,58,0.22)";
    g.fillRect(x, y, 2, 6);
  }
}, 68, 68);

const TEX_SNOW = makeProcTex(256, (g, s) => {
  g.fillStyle = "#dde9f5";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 12) {
    g.fillStyle = y % 24 === 0 ? "rgba(255,255,255,0.34)" : "rgba(135,168,198,0.16)";
    g.fillRect(0, y, s, 6);
  }
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.45)" : "rgba(148,178,205,0.22)";
    g.fillRect((i * 83) % s, (i * 127) % s, 2, 2);
  }
}, 68, 68);

const TEX_WOOD = makeProcTex(128, (g, s) => {
  g.fillStyle = "#7a4e2d";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 4; i++) {
    const x = i * (s / 4);
    g.fillStyle = i % 2 === 0 ? "rgba(255,215,170,0.08)" : "rgba(40,20,8,0.10)";
    g.fillRect(x, 0, s / 4, s);
    g.fillStyle = "rgba(35,18,8,0.55)";
    g.fillRect(x, 0, 2, s);
  }
  for (let i = 0; i < 140; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(45,24,10,0.16)" : "rgba(210,155,105,0.10)";
    g.fillRect((i * 29) % s, (i * 47) % s, 2, 18);
  }
}, 1, 1);

const TEX_STEEL = makeProcTex(128, (g, s) => {
  g.fillStyle = "#5b6778";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(20,26,34,0.5)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  g.fillStyle = "rgba(220,232,245,0.45)";
  for (const rx of [10, 42, 86, 118]) {
    for (const ry of [10, 56, 72, 118]) {
      g.beginPath(); g.arc(rx, ry, 2.5, 0, Math.PI * 2); g.fill();
    }
  }
  for (let i = 0; i < 55; i++) {
    g.fillStyle = "rgba(130,62,28,0.20)";
    g.fillRect((i * 53) % s, (i * 89) % s, 8, 5);
  }
}, 1, 1);

const TEX_TANK_ARMOR = makeProcTex(128, (g, s) => {
  g.fillStyle = "#48543c";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(32,38,26,0.28)" : "rgba(116,132,96,0.16)";
    g.fillRect((i * 37) % s, (i * 71) % s, 10, 7);
  }
  g.strokeStyle = "rgba(22,26,20,0.68)";
  g.lineWidth = 4;
  g.strokeRect(3, 3, s - 6, s - 6);
  g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke();
  for (const bx of [12, 54, 74, 116]) {
    for (const by of [12, 54, 74, 116]) {
      g.fillStyle = "#1e231c";
      g.beginPath(); g.arc(bx, by, 3.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#6c7662";
      g.beginPath(); g.arc(bx - 0.8, by - 0.8, 1.9, 0, Math.PI * 2); g.fill();
    }
  }
}, 1, 1);

const TEX_RAW_IRON = makeProcTex(128, (g, s) => {
  g.fillStyle = "#4b4f54";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(24,26,30,0.26)" : "rgba(150,158,166,0.16)";
    g.fillRect((i * 43) % s, (i * 67) % s, 6, 4);
  }
  g.strokeStyle = "rgba(200,208,216,0.24)";
  g.lineWidth = 2;
  for (let y = 8; y < s; y += 16) {
    for (let x = 8; x < s; x += 16) {
      g.beginPath();
      if (((x + y) / 16) % 2 === 0) {
        g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4);
      } else {
        g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4);
      }
      g.stroke();
    }
  }
  g.strokeStyle = "rgba(18,20,24,0.55)";
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, s - 3, s - 3);
}, 1, 1);

const TEX_ROCK = makeProcTex(128, (g, s) => {
  g.fillStyle = "#875333";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 10) {
    g.fillStyle = y % 20 === 0 ? "rgba(58,31,16,0.28)" : "rgba(214,158,108,0.16)";
    g.fillRect(0, y, s, 5);
  }
  for (let i = 0; i < 360; i++) {
    g.fillStyle = i % 3 === 0 ? "rgba(42,22,12,0.25)" : "rgba(195,134,82,0.18)";
    g.fillRect((i * 37) % s, (i * 61) % s, 4, 3);
  }
}, 2, 2);

const TEX_STONE = makeProcTex(128, (g, s) => {
  g.fillStyle = "#8a8d8e";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = "rgba(24,26,30,0.48)";
    g.fillRect(0, y, s, 2);
    const off = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = off; x < s; x += 32) {
      g.fillStyle = "rgba(24,26,30,0.42)";
      g.fillRect(x, y, 2, 16);
      g.fillStyle = ((x + y) % 48 === 0) ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.08)";
      g.fillRect(x + 2, y + 2, 28, 12);
    }
  }
}, 2, 2);

const TEX_COBBLE = makeProcTex(128, (g, s) => {
  g.fillStyle = "#5c5750";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    const off = (y / 16) % 2 === 0 ? 0 : 8;
    for (let x = off; x < s; x += 16) {
      g.fillStyle = (x + y) % 32 === 0 ? "#857d73" : "#706a61";
      g.fillRect(x + 2, y + 2, 12, 12);
    }
  }
}, 2, 6);

const TEX_PLASTER = makeProcTex(128, (g, s) => {
  g.fillStyle = "#dfd3bd";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "#4b321d";
  g.fillRect(0, 0, s, 8);
  g.fillRect(0, s - 8, s, 8);
  g.fillRect(0, 0, 8, s);
  g.fillRect(s - 8, 0, 8, s);
  g.fillRect(s * 0.5 - 4, 0, 8, s);
  g.fillRect(0, s * 0.5 - 4, s, 8);
  for (let i = 0; i < 140; i++) {
    g.fillStyle = "rgba(90,72,48,0.10)";
    g.fillRect((i * 41) % s, (i * 67) % s, 4, 3);
  }
}, 1, 1);

const TEX_ADOBE = makeProcTex(128, (g, s) => {
  g.fillStyle = "#bc8f5e";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = "rgba(85,54,28,0.18)";
    g.fillRect(0, y, s, 2);
    const off = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = off; x < s; x += 32) g.fillRect(x, y, 2, 16);
  }
  for (let i = 0; i < 180; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(255,235,200,0.12)" : "rgba(92,55,26,0.14)";
    g.fillRect((i * 41) % s, (i * 71) % s, 5, 4);
  }
}, 2, 2);

const TEX_WW2 = makeProcTex(128, (g, s) => {
  g.fillStyle = "#484d3e";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(128,58,24,0.34)" : "rgba(35,32,28,0.30)";
    g.fillRect((i * 47) % s, (i * 83) % s, 10, 6);
  }
}, 1, 1);

// ==================== SHARED MATERIALS (CLEAN, NO BUMP / NO PBR) ====================
const MAT_IRON          = new THREE.MeshPhongMaterial({ map: TEX_STEEL, color: "#9098a3", specular: 0x383e46, shininess: 22 });
const MAT_STEEL         = new THREE.MeshPhongMaterial({ map: TEX_STEEL, color: "#cbd5e1", specular: 0x4b5563, shininess: 28 });
const MAT_BRASS         = new THREE.MeshPhongMaterial({ color: "#d49b38", specular: 0x6e5c30, shininess: 32 });
const MAT_COPPER        = new THREE.MeshPhongMaterial({ color: "#b85d38", specular: 0x66402c, shininess: 26 });
const MAT_RAW_IRON      = new THREE.MeshPhongMaterial({ map: TEX_RAW_IRON, color: "#787e85", specular: 0x424850, shininess: 22 });
const MAT_CHROMIUM      = new THREE.MeshPhongMaterial({ color: "#d4dce6", emissive: "#475569", emissiveIntensity: 0.16, specular: 0x9aa6b5, shininess: 50 });
const MAT_BERTHA_BODY   = new THREE.MeshPhongMaterial({ map: TEX_RAW_IRON, color: "#525861", specular: 0x4e5662, shininess: 28 });
const MAT_WW2_GUN       = new THREE.MeshPhongMaterial({ map: TEX_WW2, color: "#5c6060", specular: 0x383e45, shininess: 20 });
const MAT_VAULT_STEEL   = new THREE.MeshPhongMaterial({ map: TEX_RAW_IRON, color: "#3b424c", specular: 0x64748b, shininess: 30 });
const MAT_GLASS         = new THREE.MeshPhongMaterial({ color: "#bae6fd", specular: 0x7c9cb5, shininess: 40, transparent: true, opacity: 0.26, depthWrite: false });
const MAT_SHELL_BODY    = new THREE.MeshPhongMaterial({ color: "#d4a028", emissive: "#b45309", emissiveIntensity: 0.45, specular: 0x6b5a2e, shininess: 26 });
const MAT_CRIMSON_ARMOR = new THREE.MeshPhongMaterial({ map: TEX_STEEL, color: "#991b1b", specular: 0x7f1d1d, shininess: 26 });

// Matte surfaces: pure Lambert
const MAT_CONCRETE      = new THREE.MeshLambertMaterial({ map: TEX_CONCRETE, color: "#767b82" });
const MAT_CONCRETE_WALL = new THREE.MeshLambertMaterial({ map: TEX_CONCRETE, color: "#4e535a" });
const MAT_CONCRETE_DARK = new THREE.MeshLambertMaterial({ color: "#32363c" });
const MAT_HANGAR_YELLOW = new THREE.MeshLambertMaterial({ color: "#eab308" });
const MAT_HANGAR_LAMP   = new THREE.MeshBasicMaterial({ color: "#fef3c7" });
const MAT_LASER_CYAN    = new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.52 });
const MAT_RED_EYE       = new THREE.MeshBasicMaterial({ color: "#ef4444" });
const MAT_DARK          = new THREE.MeshLambertMaterial({ color: "#22201e" });
const MAT_WOOD          = new THREE.MeshLambertMaterial({ map: TEX_WOOD, color: "#d6b08c" });
const MAT_WOOD_D        = new THREE.MeshLambertMaterial({ map: TEX_WOOD, color: "#8c6244" });
const MAT_CRATE_WOOD    = new THREE.MeshLambertMaterial({ map: TEX_WOOD, color: "#c99b66" });
const MAT_TANK          = new THREE.MeshLambertMaterial({ map: TEX_TANK_ARMOR, color: "#92a47c" });
const MAT_TANK_TRIM     = new THREE.MeshLambertMaterial({ color: "#2d3238" });
const MAT_WW2_OLIVE     = new THREE.MeshLambertMaterial({ map: TEX_WW2, color: "#8e967d" });
const MAT_RUST          = new THREE.MeshLambertMaterial({ color: "#783c20" });
const MAT_RUST_DARK     = new THREE.MeshLambertMaterial({ color: "#4d2715" });
const MAT_FABRIC        = new THREE.MeshLambertMaterial({ color: "#991b1b" });
const MAT_BANNER        = new THREE.MeshLambertMaterial({ color: "#b91c1c" });
const MAT_PILLOW        = new THREE.MeshLambertMaterial({ color: "#f5efe6" });
const MAT_TOWER_RED     = new THREE.MeshLambertMaterial({ color: "#dc2626" });
const MAT_TOWER_WHT     = new THREE.MeshLambertMaterial({ color: "#f1f5f9" });
const MAT_SNOW_CAP      = new THREE.MeshLambertMaterial({ color: "#eef6fc" });
const MAT_PINE_DARK     = new THREE.MeshLambertMaterial({ color: "#224a2b" });
const MAT_CACTUS        = new THREE.MeshLambertMaterial({ color: "#3d6b35" });
const MAT_ROPE          = new THREE.MeshLambertMaterial({ color: "#b5915b" });
const MAT_SKIN          = new THREE.MeshLambertMaterial({ color: "#e6b891" });
const MAT_SLEEVE        = new THREE.MeshLambertMaterial({ color: "#78350f" });
const MAT_MONEY_GREEN   = new THREE.MeshLambertMaterial({ color: "#6ee7b7" });

// Unlit / Emissive / Outline / Utility
const MAT_BORE_DARK     = new THREE.MeshBasicMaterial({ color: "#090a0c" });
const MAT_GLOW          = new THREE.MeshBasicMaterial({ color: "#ff8c24" });
const MAT_TOWER_BEAC    = new THREE.MeshBasicMaterial({ color: 0xef4444 });
const MAT_EXTRACT_BM    = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22, depthWrite: false });
const MAT_EXTRACT_RG    = new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });
const MAT_GHOST         = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24, depthWrite: false });
const MAT_DMG_WARN      = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.72 });
const MAT_DMG_BROKEN    = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.80 });
const MAT_HITBOX_INVIS  = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
const MAT_SHELL_TIP     = new THREE.MeshBasicMaterial({ color: "#fef08a" });
const MAT_SHELL_BOT     = new THREE.MeshBasicMaterial({ color: "#e879f9" });
const MAT_CRATE_OUTLINE = new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.BackSide });
const MAT_CRATE_EDGE    = new THREE.LineBasicMaterial({ color: 0x4ade80 });
const CRATE_OUTLINE_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.58, 0.68));
const VAULT_OUTLINE_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.58, 2.74, 1.98));
const MAT_VAULT_EDGE    = new THREE.LineBasicMaterial({ color: 0xd4dce6 });

const WARN_WIRE_OVER   = new THREE.MeshBasicMaterial({ color: 0xef4444, wireframe: true, transparent: true, opacity: 0.92 });
const WARN_WIRE_OOB    = new THREE.MeshBasicMaterial({ color: 0xc084fc, wireframe: true, transparent: true, opacity: 0.92 });
const WARN_WIRE_FLOAT  = new THREE.MeshBasicMaterial({ color: 0xf97316, wireframe: true, transparent: true, opacity: 0.92 });

const SOLID_MAT_CACHE = new Map();
function getSolidMat(col) {
  const key = String(col);
  let m = SOLID_MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: col });
    SOLID_MAT_CACHE.set(key, m);
  }
  return m;
}

const RARITY_MAT_CACHE = new Map();
function getRarityGlowMat(rarityId) {
  const key = rarityId || "common";
  let m = RARITY_MAT_CACHE.get(key);
  if (!m) {
    const col = RARITIES[key]?.color || "#22c55e";
    m = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: key === "chromium" ? 0.55 : 0.42 });
    RARITY_MAT_CACHE.set(key, m);
  }
  return m;
}

const CRATE_GLOW_CACHE = new Map();
const CRATE_BEAM_CACHE = new Map();
function getCrateGlowMat(rarityId) {
  const key = rarityId || "common";
  let m = CRATE_GLOW_CACHE.get(key);
  if (!m) {
    const col = RARITIES[key]?.color || "#22c55e";
    m = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.85 });
    CRATE_GLOW_CACHE.set(key, m);
  }
  return m;
}
function getCrateBeamMat(rarityId) {
  const key = rarityId || "common";
  let m = CRATE_BEAM_CACHE.get(key);
  if (!m) {
    const col = RARITIES[key]?.color || "#22c55e";
    m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: key === "chromium" ? 0.34 : 0.25, depthWrite: false });
    CRATE_BEAM_CACHE.set(key, m);
  }
  return m;
}

function addPart(parent, geo, colOrMat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const mat = (typeof colOrMat === "string" || typeof colOrMat === "number") ? getSolidMat(colOrMat) : colOrMat;
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function isObjVisible(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function captureGroupOrigMats(group) {
  const list = [];
  group.traverse((o) => {
    if (o.isMesh && !o.userData.isInvisHitbox) {
      list.push({ mesh: o, mat: o.material });
    }
  });
  group.userData.origMats = list;
  group.userData.isGhost = false;
}

function setGroupGhostVisual(group, isGhost) {
  if (!group || group.userData.isGhost === isGhost) return;
  group.userData.isGhost = isGhost;
  for (const item of (group.userData.origMats || [])) {
    item.mesh.material = isGhost ? MAT_GHOST : item.mat;
  }
}

function makeNameTag(text, borderCol = "#facc15", w = 4.6, h = 1.0) {
  const c = document.createElement("canvas");
  c.width = 340; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(22, 15, 10, 0.86)";
  g.fillRect(4, 4, 332, 56);
  g.strokeStyle = borderCol;
  g.lineWidth = 4;
  g.strokeRect(4, 4, 332, 56);
  g.fillStyle = "#fef3c7";
  g.font = "bold 21px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 170, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(w, h, 1);
  return sp;
}

function disposeSprite(sp) {
  if (!sp || !sp.material) return;
  if (sp.material.map) sp.material.map.dispose();
  sp.material.dispose();
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpWp = new THREE.Vector3();

function orientSegment(group, pA, pB) {
  tmpDir.subVectors(pB, pA);
  const len = Math.max(0.01, tmpDir.length());
  group.position.copy(pA);
  tmpDir.multiplyScalar(1 / len);
  tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
  group.quaternion.copy(tmpQuat);
  group.scale.set(1, len, 1);
}

// ==================== GEOMETRY BAKING & CACHED SUB-MESH COMPACTOR ====================
function prepareGeoForMerge(obj) {
  let g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const cnt = g.attributes.position.count;
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== "position" && attrName !== "normal" && attrName !== "uv") {
      g.deleteAttribute(attrName);
    }
  }
  g.applyMatrix4(obj.matrixWorld);
  return g;
}

const BAKED_PART_CACHE = new Map();
function addBakedCached(targetGroup, cacheKey, buildFn) {
  let entries = BAKED_PART_CACHE.get(cacheKey);
  if (!entries) {
    const staging = new THREE.Group();
    buildFn(staging);
    staging.updateMatrixWorld(true);
    const buckets = new Map();
    staging.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry || !obj.material || Array.isArray(obj.material)) return;
      const g = prepareGeoForMerge(obj);
      let list = buckets.get(obj.material);
      if (!list) { list = []; buckets.set(obj.material, list); }
      list.push(g);
    });
    entries = [];
    for (const [mat, geoList] of buckets.entries()) {
      const merged = mergeGeometries(geoList, false);
      for (let i = 0; i < geoList.length; i++) geoList[i].dispose();
      if (merged) {
        merged.computeBoundingSphere();
        entries.push({ geo: merged, mat });
      }
    }
    BAKED_PART_CACHE.set(cacheKey, entries);
  }
  for (let i = 0; i < entries.length; i++) {
    const mesh = new THREE.Mesh(entries[i].geo, entries[i].mat);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    targetGroup.add(mesh);
  }
}

function bakeStaticGroupInto(stagingGroup, targetGroup, disposableGeos, freezeMatrix = true) {
  stagingGroup.updateMatrixWorld(true);
  const buckets = new Map();
  const sprites = [];

  stagingGroup.traverse((obj) => {
    if (obj.isSprite) {
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      sprites.push({ sp: obj, wp });
      return;
    }
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    if (Array.isArray(obj.material)) return;

    const g = prepareGeoForMerge(obj);
    let list = buckets.get(obj.material);
    if (!list) { list = []; buckets.set(obj.material, list); }
    list.push(g);
  });

  for (const [mat, geoList] of buckets.entries()) {
    const merged = mergeGeometries(geoList, false);
    for (let i = 0; i < geoList.length; i++) geoList[i].dispose();
    if (merged) {
      merged.computeBoundingSphere();
      if (disposableGeos) disposableGeos.push(merged);
      const mesh = new THREE.Mesh(merged, mat);
      if (freezeMatrix) {
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
      }
      targetGroup.add(mesh);
    }
  }

  for (const item of sprites) {
    item.sp.position.copy(item.wp);
    targetGroup.add(item.sp);
  }
}

function bakeStaticChunksInto(stagingGroup, targetGroup, disposableGeos, chunkSize = 340) {
  stagingGroup.updateMatrixWorld(true);
  const chunkBuckets = new Map();
  const sprites = [];

  stagingGroup.traverse((obj) => {
    if (obj.isSprite) {
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      sprites.push({ sp: obj, wp });
      return;
    }
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    if (Array.isArray(obj.material)) return;

    obj.getWorldPosition(tmpWp);
    const cx = Math.floor(tmpWp.x / chunkSize);
    const cz = Math.floor(tmpWp.z / chunkSize);
    const cKey = `${cx}_${cz}`;

    let matMap = chunkBuckets.get(cKey);
    if (!matMap) { matMap = new Map(); chunkBuckets.set(cKey, matMap); }

    const g = prepareGeoForMerge(obj);
    let list = matMap.get(obj.material);
    if (!list) { list = []; matMap.set(obj.material, list); }
    list.push(g);
  });

  for (const matMap of chunkBuckets.values()) {
    for (const [mat, geoList] of matMap.entries()) {
      const merged = mergeGeometries(geoList, false);
      for (let i = 0; i < geoList.length; i++) geoList[i].dispose();
      if (merged) {
        merged.computeBoundingSphere();
        if (disposableGeos) disposableGeos.push(merged);
        const mesh = new THREE.Mesh(merged, mat);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        targetGroup.add(mesh);
      }
    }
  }

  for (const item of sprites) {
    item.sp.position.copy(item.wp);
    targetGroup.add(item.sp);
  }
}

// ==================== 3D HELD TOOLS / WEAPONS (SNIPER, PISTOL, WRENCH, BINOCULARS) ====================
function buildHeldTool3D(toolKey) {
  const g = new THREE.Group();
  if (toolKey === "sniper") {
    addBakedCached(g, "tool_sniper_v2", (st) => {
      // Rear wooden buttstock (strictly behind receiver, distinct width)
      addPart(st, UNIT_BOX, MAT_WOOD_D, 0, -0.025,  0.33, 0.056, 0.102, 0.30, 0.06, 0, 0);
      // Lower wooden grip cleanly separated below receiver
      addPart(st, UNIT_BOX, MAT_WOOD_D, 0, -0.072,  0.14, 0.046, 0.115, 0.068, -0.28, 0, 0);
      // Steel receiver strictly between stock and forestock
      addPart(st, UNIT_BOX, MAT_IRON,   0,  0.032,  0.04, 0.072, 0.078, 0.28);
      // Wooden forestock strictly forward of receiver
      addPart(st, UNIT_BOX, MAT_WOOD,   0,  0.002, -0.27, 0.058, 0.064, 0.34);
      // Barrel & brass muzzle brake
      addPart(st, UNIT_CYL, MAT_DARK,   0,  0.048, -0.52, 0.021, 0.84, 0.021, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_BRASS,  0,  0.048, -0.94, 0.031, 0.08, 0.031, Math.PI * 0.5, 0, 0);
      // Brass bolt & scope mounts strictly proud of receiver
      addPart(st, UNIT_CYL, MAT_BRASS,  0.056, 0.038,  0.07, 0.012, 0.075, 0.012, 0, 0, Math.PI * 0.5);
      addPart(st, UNIT_BOX, MAT_IRON,   0,  0.092,  0.06, 0.024, 0.042, 0.024);
      addPart(st, UNIT_BOX, MAT_IRON,   0,  0.092, -0.06, 0.024, 0.042, 0.024);
      addPart(st, UNIT_CYL, MAT_DARK,   0,  0.128, -0.01, 0.028, 0.34, 0.028, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_BRASS,  0,  0.128, -0.185, 0.035, 0.038, 0.035, Math.PI * 0.5, 0, 0);
    });
  } else if (toolKey === "pistol") {
    addBakedCached(g, "tool_pistol", (st) => {
      addPart(st, UNIT_BOX, MAT_WOOD_D, 0, -0.07,  0.06, 0.052, 0.14, 0.075, -0.26, 0, 0);
      addPart(st, UNIT_BOX, MAT_IRON,   0,  0.02, -0.02, 0.058, 0.075, 0.18);
      addPart(st, UNIT_CYL, MAT_BRASS,  0,  0.02, -0.02, 0.038, 0.075, 0.038, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_DARK,   0,  0.04, -0.20, 0.020, 0.24, 0.020, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_BOX, MAT_BRASS,  0,  0.065, -0.30, 0.014, 0.025, 0.024);
    });
  } else if (toolKey === "wrench") {
    addBakedCached(g, "tool_wrench", (st) => {
      addPart(st, UNIT_BOX, MAT_IRON,  0, 0.16, 0, 0.052, 0.48, 0.028);
      addPart(st, UNIT_BOX, MAT_RUST,  0, -0.02, 0, 0.062, 0.16, 0.038);
      // Angled open C-jaw head
      addPart(st, UNIT_BOX, MAT_STEEL, 0, 0.42, -0.02, 0.15, 0.09, 0.040, -0.24, 0, 0);
      addPart(st, UNIT_BOX, MAT_STEEL, -0.055, 0.49, -0.04, 0.042, 0.10, 0.040, -0.24, 0, 0);
      addPart(st, UNIT_BOX, MAT_STEEL,  0.055, 0.49, -0.04, 0.042, 0.10, 0.040, -0.24, 0, 0);
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 0.36, 0, 0.026, 0.05, 0.026, Math.PI * 0.5, 0, 0);
    });
  } else if (toolKey === "binoculars") {
    addBakedCached(g, "tool_binoculars", (st) => {
      addPart(st, UNIT_CYL, MAT_DARK,  -0.068, 0, -0.04, 0.046, 0.22, 0.046, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_DARK,   0.068, 0, -0.04, 0.046, 0.22, 0.046, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_BRASS, -0.068, 0, -0.155, 0.052, 0.036, 0.052, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_BRASS,  0.068, 0, -0.155, 0.052, 0.036, 0.052, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_GLASS, -0.068, 0, -0.176, 0.042, 0.010, 0.042, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_GLASS,  0.068, 0, -0.176, 0.042, 0.010, 0.042, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_BOX, MAT_BRASS,  0,     0, -0.03, 0.11, 0.034, 0.09);
      addPart(st, UNIT_CYL, MAT_IRON,   0,     0.026, -0.02, 0.024, 0.045, 0.024, Math.PI * 0.5, 0, 0);
    });
  }
  return g;
}

// ==================== CASTLE VAULT 3D MESH ====================
function buildCastleVaultMesh(vault) {
  const g = new THREE.Group();
  g.rotation.order = "YXZ";
  g.position.set(vault.x, vault.y, vault.z);
  g.rotation.y = vault.rotY || 0;

  addBakedCached(g, "castle_vault_body", (st) => {
    // Heavy armored concrete plinth & steel safe body (zero overlapping coplanar faces)
    addPart(st, UNIT_BOX, MAT_DARK,        0, 0.12, 0, 2.52, 0.24, 1.92);
    addPart(st, UNIT_BOX, MAT_VAULT_STEEL, 0, 1.44, 0, 2.38, 2.40, 1.78);
    // Corner iron armor straps
    for (const sx of [-1.21, 1.21]) {
      for (const sz of [-0.90, 0.90]) {
        addPart(st, UNIT_BOX, MAT_IRON, sx, 1.44, sz, 0.12, 2.46, 0.12);
      }
    }
    // Vault armored door panel strictly in front of body (+Z faces throne hall)
    addPart(st, UNIT_BOX, MAT_STEEL,    0, 1.42, 0.94, 1.88, 2.02, 0.10);
    addPart(st, UNIT_BOX, MAT_CHROMIUM, 0, 1.42, 1.01, 1.62, 1.76, 0.04);
    // Hinges on left
    addPart(st, UNIT_CYL, MAT_BRASS, -0.96, 1.98, 0.98, 0.09, 0.34, 0.09);
    addPart(st, UNIT_CYL, MAT_BRASS, -0.96, 0.86, 0.98, 0.09, 0.34, 0.09);
    // Combination lock dial wheel on door center
    addPart(st, UNIT_CYL, MAT_DARK,     0, 1.42, 1.07, 0.42, 0.08, 0.42, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_TOR, MAT_CHROMIUM, 0, 1.42, 1.15, 0.34, 0.34, 0.34);
    addPart(st, UNIT_BOX, MAT_CHROMIUM, 0, 1.42, 1.15, 0.66, 0.07, 0.06);
    addPart(st, UNIT_BOX, MAT_CHROMIUM, 0, 1.42, 1.15, 0.07, 0.66, 0.06);
    // Top Chromium crown trim
    addPart(st, UNIT_BOX, MAT_CHROMIUM, 0, 2.68, 0, 2.44, 0.08, 1.84);
  });

  // Crisp Chromium outline edges
  const edges = new THREE.LineSegments(VAULT_OUTLINE_EDGES, MAT_VAULT_EDGE);
  edges.position.set(0, 1.44, 0);
  edges.matrixAutoUpdate = false;
  edges.updateMatrix();
  g.add(edges);

  const lbl = makeNameTag("CASTLE VAULT [HOLD F]", "#d4dce6", 5.2, 0.95);
  lbl.position.set(0, 3.45, 0);
  g.add(lbl);
  g.userData.vaultTag = lbl;

  g.traverse((o) => {
    if (o.isMesh) {
      o.userData.vaultId = vault.id || "vault_castle";
    }
  });
  return g;
}

// ==================== PORTABLE SUPPLY CRATE (LIDDED FRUIT-CRATE + GREEN OUTLINE) ====================
function buildSupplyCrateGeometry(st) {
  addPart(st, UNIT_BOX, MAT_WOOD_D, 0, 0.25, 0, 0.82, 0.42, 0.52);

  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-0.27, 0.27]) {
      addPart(st, UNIT_BOX, MAT_WOOD_D, sx, 0.255, sz, 0.07, 0.47, 0.07);
    }
  }

  for (const sy of [0.10, 0.26, 0.42]) {
    addPart(st, UNIT_BOX, MAT_CRATE_WOOD, 0, sy,  0.30, 0.92, 0.11, 0.032);
    addPart(st, UNIT_BOX, MAT_CRATE_WOOD, 0, sy, -0.30, 0.92, 0.11, 0.032);
    addPart(st, UNIT_BOX, MAT_CRATE_WOOD, -0.46, sy, 0, 0.032, 0.11, 0.58);
    addPart(st, UNIT_BOX, MAT_CRATE_WOOD,  0.46, sy, 0, 0.032, 0.11, 0.58);
  }

  addPart(st, UNIT_BOX, MAT_DARK, -0.485, 0.36, 0, 0.022, 0.06, 0.24);
  addPart(st, UNIT_BOX, MAT_DARK,  0.485, 0.36, 0, 0.022, 0.06, 0.24);

  // Closed top slatted lid cleanly separated above side slats
  addPart(st, UNIT_BOX, MAT_WOOD,   0, 0.515,  0.19, 0.95, 0.042, 0.17);
  addPart(st, UNIT_BOX, MAT_WOOD,   0, 0.515,  0.00, 0.95, 0.042, 0.17);
  addPart(st, UNIT_BOX, MAT_WOOD,   0, 0.515, -0.19, 0.95, 0.042, 0.17);
  addPart(st, UNIT_BOX, MAT_WOOD_D, -0.34, 0.548, 0, 0.08, 0.024, 0.60);
  addPart(st, UNIT_BOX, MAT_WOOD_D,  0.34, 0.548, 0, 0.08, 0.024, 0.60);

  addPart(st, UNIT_BOX, MAT_IRON,  0, 0.02, 0, 0.94, 0.036, 0.64);
  addPart(st, UNIT_BOX, MAT_BRASS, 0, 0.49, 0.328, 0.14, 0.11, 0.024);
}

function buildSupplyCrateMesh(withGreenOutline = true) {
  const g = new THREE.Group();
  g.rotation.order = "YXZ";
  addBakedCached(g, "supply_crate_body_v2", buildSupplyCrateGeometry);

  if (withGreenOutline) {
    const hull = new THREE.Mesh(UNIT_BOX, MAT_CRATE_OUTLINE);
    hull.position.set(0, 0.28, 0);
    hull.scale.set(1.02, 0.62, 0.72);
    hull.matrixAutoUpdate = false;
    hull.updateMatrix();
    g.add(hull);

    const edges = new THREE.LineSegments(CRATE_OUTLINE_EDGES, MAT_CRATE_EDGE);
    edges.position.set(0, 0.28, 0);
    edges.matrixAutoUpdate = false;
    edges.updateMatrix();
    g.add(edges);
  }
  return g;
}

function buildSupplyCrateWorldMesh(sc) {
  const g = buildSupplyCrateMesh(true);
  g.traverse((o) => {
    if (o.isMesh) {
      o.userData.supplyCrateId = sc.id;
      o.userData.slotCount = sc.slotCount || 0;
      o.userData.maxSlots = sc.maxSlots || ODNR_CONFIG.supplyCrateSlots;
      o.userData.onWalkerId = sc.onWalkerId || null;
      o.userData.onRackUid = sc.onRackUid || null;
    }
  });
  return g;
}

// ==================== BERTHA-X 420MM SIEGE MORTAR (COMPACT + ZERO Z-FIGHTING) ====================
function buildBerthaXAssembly(parent, tiltPitch = 0.22) {
  // Pedestal layers strictly stacked with non-coplanar radii & heights
  addBakedCached(parent, "bertha_pedestal_v2", (st) => {
    addPart(st, UNIT_CYL, MAT_TANK_TRIM,   0, 0.13, 0, 1.16, 0.26, 1.16);
    addPart(st, UNIT_CYL, MAT_BERTHA_BODY, 0, 0.38, 0, 0.90, 0.24, 0.90);
    addPart(st, UNIT_TOR, MAT_CHROMIUM,    0, 0.28, 0, 1.02, 1.02, 1.02, Math.PI * 0.5, 0, 0);
  });

  const turretYaw = new THREE.Group();
  turretYaw.position.set(0, 0.50, 0);
  addBakedCached(turretYaw, "bertha_turret_v2", (st) => {
    // Base plate (y: 0.00 -> 0.22)
    addPart(st, UNIT_BOX, MAT_TANK_TRIM,   0, 0.11, 0.08, 1.56, 0.22, 1.56);
    // Side cheeks strictly on top of base plate (y: 0.22 -> 1.10)
    addPart(st, UNIT_BOX, MAT_BERTHA_BODY, -0.62, 0.66, 0.10, 0.24, 0.88, 1.44);
    addPart(st, UNIT_BOX, MAT_BERTHA_BODY,  0.62, 0.66, 0.10, 0.24, 0.88, 1.44);
    // Sloped front shields strictly forward of cheeks (zero clipping)
    addPart(st, UNIT_BOX, MAT_TANK_TRIM,   -0.68, 0.72, -0.78, 0.52, 0.96, 0.14, -0.22, 0.14, 0);
    addPart(st, UNIT_BOX, MAT_TANK_TRIM,    0.68, 0.72, -0.78, 0.52, 0.96, 0.14, -0.22, -0.14, 0);
    // Chromium stripes strictly proud of front shields
    addPart(st, UNIT_BOX, MAT_CHROMIUM,    -0.69, 0.74, -0.87, 0.36, 0.12, 0.04, -0.22, 0.14, 0);
    addPart(st, UNIT_BOX, MAT_CHROMIUM,     0.69, 0.74, -0.87, 0.36, 0.12, 0.04, -0.22, -0.14, 0);
    // Side trunnion handwheels strictly outside cheeks
    addPart(st, UNIT_TOR, MAT_CHROMIUM, -0.81, 0.58, 0.26, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
    addPart(st, UNIT_TOR, MAT_CHROMIUM,  0.81, 0.58, 0.26, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
  });

  const barrelPitch = new THREE.Group();
  barrelPitch.position.set(0, 0.88, 0.04);
  barrelPitch.rotation.x = tiltPitch;
  addBakedCached(barrelPitch, "bertha_barrel_v2", (st) => {
    // Breech (z: 0.16 -> 0.86), cap strictly behind (z: 0.91)
    addPart(st, UNIT_BOX, MAT_TANK_TRIM,   0, 0,  0.51, 0.86, 0.78, 0.70);
    addPart(st, UNIT_CYL, MAT_CHROMIUM,    0, 0,  0.91, 0.28, 0.10, 0.28, Math.PI * 0.5, 0, 0);
    // Twin hydraulic recoil tubes cleanly below barrel
    addPart(st, UNIT_CYL, MAT_CHROMIUM,   -0.36, -0.40, -0.32, 0.14, 1.24, 0.14, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_CHROMIUM,    0.36, -0.40, -0.32, 0.14, 1.24, 0.14, Math.PI * 0.5, 0, 0);
    // Rear barrel (z: 0.16 -> -0.80) and Front barrel (z: -0.80 -> -1.52) strictly sequential
    addPart(st, UNIT_CYL, MAT_BERTHA_BODY, 0, 0, -0.32, 0.47, 0.96, 0.47, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_BERTHA_BODY, 0, 0, -1.16, 0.40, 0.72, 0.40, Math.PI * 0.5, 0, 0);
    // Chromium bands strictly larger radius than barrels
    addPart(st, UNIT_CYL, MAT_CHROMIUM,    0, 0, -0.60, 0.505, 0.18, 0.505, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_CHROMIUM,    0, 0, -1.42, 0.445, 0.16, 0.445, Math.PI * 0.5, 0, 0);
    // Bore cap strictly in front of muzzle (-1.535)
    addPart(st, UNIT_CYL, MAT_BORE_DARK,   0, 0, -1.535, 0.31, 0.03, 0.31, Math.PI * 0.5, 0, 0);
  });

  turretYaw.add(barrelPitch);
  parent.add(turretYaw);
  return { turretYaw, barrelPitch };
}

function buildBerthaWorldPropMesh(prop) {
  const g = new THREE.Group();
  g.rotation.order = "YXZ";
  addBakedCached(g, "bertha_world_prop_v2", (st) => {
    const body = new THREE.Group();
    body.scale.setScalar(0.82);
    buildBerthaXAssembly(body, 0.28);
    st.add(body);
  });

  g.traverse((o) => {
    if (o.isMesh) {
      o.userData.worldPropId = prop.id;
      o.userData.partId = prop.partId;
      o.userData.propName = PARTS[prop.partId]?.name || "Bertha-X (420mm)";
    }
  });
  return g;
}

// ==================== ANIMATED MINIATURE FORTRESS BOT ====================
const vMiniHip = new THREE.Vector3();
const vMiniDiff = new THREE.Vector3();
const vMiniHoriz = new THREE.Vector3();
const vMiniKnee = new THREE.Vector3();

function buildAnimatedMiniFortressBot(parent, botStyle = "epic", uidSeed = "") {
  const rMat = getRarityGlowMat(botStyle);
  const body = new THREE.Group();
  body.rotation.order = "YXZ";
  body.position.set(0, 0.54, 0);

  addBakedCached(body, `minibot_body_${botStyle}`, (st) => {
    addPart(st, UNIT_BOX, MAT_DARK, 0, 0.11, 0, 0.28, 0.24, 0.42);
    addPart(st, UNIT_BOX, MAT_IRON, 0, 0.22, 0, 0.44, 0.08, 0.56);
    addPart(st, UNIT_CYL, MAT_COPPER, 0, -0.02, 0, 0.075, 0.34, 0.075, Math.PI * 0.5, 0, 0);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addPart(st, UNIT_CYL, MAT_BRASS, sx * 0.17, 0, sz * 0.21, 0.052, 0.08, 0.052, 0, 0, Math.PI * 0.5);
        addPart(st, UNIT_SPH, MAT_COPPER, sx * 0.20, 0, sz * 0.21, 0.048, 0.048, 0.048);
      }
    }

    addPart(st, UNIT_BOX, MAT_STEEL,     0, 0.27, 0, 0.84, 0.06, 1.02);
    addPart(st, UNIT_BOX, MAT_WW2_OLIVE, 0, 0.43, 0, 0.74, 0.28, 0.88);
    addPart(st, UNIT_BOX, MAT_DARK,      0, 0.59, 0, 0.64, 0.06, 0.76);
    addPart(st, UNIT_BOX, MAT_RUST,      0, 0.55, 0, 0.76, 0.028, 0.90);
    addPart(st, UNIT_BOX, rMat,          0, 0.44, -0.445, 0.38, 0.046, 0.024);

    for (const sx of [-1, 1]) {
      addPart(st, UNIT_CYL, MAT_WW2_GUN, sx * 0.18, 0.65, -0.17, 0.085, 0.09, 0.085);
      addPart(st, UNIT_CYL, MAT_WW2_GUN, sx * 0.18, 0.66, -0.32, 0.022, 0.26, 0.022, Math.PI * 0.5, 0, 0);
    }

    addPart(st, UNIT_CYL, MAT_DARK, 0, 0.75, 0.24, 0.048, 0.28, 0.048);
    addPart(st, UNIT_CYL, rMat,     0, 0.85, 0.24, 0.058, 0.036, 0.058);
  });

  parent.add(body);

  const legs = [];
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const upper = new THREE.Group();
    addBakedCached(upper, "minibot_upper", (st) => {
      addPart(st, UNIT_BOX, MAT_IRON, 0, 0.5, 0, 0.052, 1.0, 0.052);
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 0.5, 0.030, 0.014, 0.82, 0.014);
    });

    const knee = new THREE.Group();
    addBakedCached(knee, "minibot_knee", (st) => {
      addPart(st, UNIT_SPH, MAT_BRASS, 0, 0, 0, 0.060, 0.060, 0.060);
      addPart(st, UNIT_CYL, MAT_DARK, 0, 0, 0, 0.034, 0.085, 0.034, 0, 0, Math.PI * 0.5);
    });

    const lower = new THREE.Group();
    addBakedCached(lower, "minibot_lower", (st) => {
      addPart(st, UNIT_CYL, MAT_DARK, 0, 0.5, 0, 0.026, 1.0, 0.026);
      addPart(st, UNIT_BOX, MAT_IRON, 0, 0.62, 0, 0.042, 0.42, 0.042);
    });

    const footLocal = new THREE.Vector3(dx * 0.52, 0, dz * 0.54);
    const footPad = new THREE.Group();
    footPad.position.copy(footLocal);
    footPad.matrixAutoUpdate = false;
    footPad.updateMatrix();
    addBakedCached(footPad, "minibot_foot", (st) => {
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 0.018, 0, 0.088, 0.036, 0.088);
      addPart(st, UNIT_BOX, MAT_DARK,  0, 0.012, 0, 0.18, 0.022, 0.032);
      addPart(st, UNIT_BOX, MAT_DARK,  0, 0.012, 0, 0.032, 0.022, 0.18);
    });

    parent.add(upper, knee, lower, footPad);
    legs.push({
      upper, knee, lower, footPad,
      hipLocal: new THREE.Vector3(dx * 0.20, 0, dz * 0.21),
      footLocal
    });
  }

  let hash = 0;
  for (let i = 0; i < uidSeed.length; i++) hash = (hash * 31 + uidSeed.charCodeAt(i)) % 628;
  const anim = { body, legs, L1: 0.46, L2: 0.50, phase: hash * 0.01 };
  animateMiniFortressBot(anim, 0);
  return anim;
}

function animateMiniFortressBot(anim, nowMs) {
  if (!anim) return;
  const t = nowMs * 0.001 + anim.phase;

  const crouch = Math.sin(t * 1.45) * 0.075 + Math.sin(t * 0.62) * 0.035;
  const lookYaw = Math.sin(t * 0.78) * 0.34 + Math.sin(t * 0.31) * 0.14;
  const tiltPitch = Math.sin(t * 1.10) * 0.045;
  const tiltRoll = Math.cos(t * 0.85) * 0.035;

  anim.body.position.set(0, 0.54 + crouch, 0);
  anim.body.rotation.set(tiltPitch, lookYaw, tiltRoll);
  anim.body.quaternion.setFromEuler(anim.body.rotation);

  const L1 = anim.L1, L2 = anim.L2;
  for (let i = 0; i < anim.legs.length; i++) {
    const leg = anim.legs[i];
    vMiniHip.copy(leg.hipLocal).applyQuaternion(anim.body.quaternion).add(anim.body.position);
    vMiniDiff.subVectors(leg.footLocal, vMiniHip);

    const horizLen = Math.max(0.01, Math.hypot(vMiniDiff.x, vMiniDiff.z));
    const dy = vMiniDiff.y;
    const dist = Math.max(0.16, Math.min(L1 + L2 - 0.015, Math.hypot(horizLen, dy)));
    const alpha = Math.atan2(dy, horizLen);
    const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
    const theta = alpha + Math.acos(cosBeta);

    vMiniHoriz.set(vMiniDiff.x / horizLen, 0, vMiniDiff.z / horizLen);
    vMiniKnee.copy(vMiniHip)
      .addScaledVector(vMiniHoriz, L1 * Math.cos(theta))
      .addScaledVector(UP_Y, L1 * Math.sin(theta));

    orientSegment(leg.upper, vMiniHip, vMiniKnee);
    leg.knee.position.copy(vMiniKnee);
    orientSegment(leg.lower, vMiniKnee, leg.footLocal);
  }
}

// ==================== DETAILED WALKER MODULE BUILDER (ZERO Z-FIGHTING) ====================
function buildDetailedModuleMesh(mod, spec, walkerId = "hangar") {
  const mg = new THREE.Group();
  mg.rotation.order = "YXZ";

  const rMat = getRarityGlowMat(spec.rarity);
  const ts = ODNR_CONFIG.deckTileSize;
  const wh = ODNR_CONFIG.wallHeight;
  const rt = ODNR_CONFIG.roofThickness;
  const sh = ODNR_CONFIG.storyHeight;
  const isTank  = spec.material === "tank";
  const isMetal = spec.material === "metal";
  const mainMat = isTank ? MAT_TANK : (isMetal ? MAT_STEEL : MAT_WOOD);
  const trimMat = isTank ? MAT_TANK_TRIM : (isMetal ? MAT_BRASS : MAT_WOOD_D);
  const boltMat = isTank ? MAT_TANK_TRIM : MAT_BRASS;
  const pid = spec.id;

  if (spec.category === "panel") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      if (isTank) {
        addPart(st, UNIT_BOX, MAT_TANK,     0, -0.43, 0, ts - 0.04, 0.56, ts - 0.04);
        addPart(st, UNIT_BOX, MAT_RAW_IRON, 0, -0.07, 0, ts - 0.06, 0.14, ts - 0.06);
        addPart(st, UNIT_BOX, MAT_TANK_TRIM, 0, -0.76, 0, ts * 0.88, 0.18, 0.34);
        addPart(st, UNIT_BOX, MAT_TANK_TRIM, 0, -0.76, 0, 0.34, 0.18, ts * 0.88);
      } else {
        addPart(st, UNIT_BOX, mainMat, 0, -0.35, 0, ts - 0.04, 0.70, ts - 0.04);
        addPart(st, UNIT_BOX, MAT_DARK, 0, -0.76, 0, ts * 0.85, 0.16, 0.30);
        addPart(st, UNIT_BOX, MAT_DARK, 0, -0.76, 0, 0.30, 0.16, ts * 0.85);
      }
      const off = ts * 0.42;
      for (const [rx, rz] of [[-off, -off], [off, -off], [-off, off], [off, off]]) {
        addPart(st, UNIT_CYL, boltMat, rx, 0.03, rz, 0.11, 0.06, 0.11);
      }
    });
  } else if (spec.category === "wall" || spec.category === "door") {
    const wt = isTank ? 0.34 : 0.28;
    addBakedCached(mg, `mod_${pid}_frame`, (st) => {
      addPart(st, UNIT_BOX, trimMat, -ts * 0.47, wh * 0.5, 0, 0.24, wh, wt + 0.06);
      addPart(st, UNIT_BOX, trimMat,  ts * 0.47, wh * 0.5, 0, 0.24, wh, wt + 0.06);
      addPart(st, UNIT_BOX, trimMat, 0, wh - 0.12, 0, ts, 0.26, wt + 0.06);

      if (spec.wallType === "solid") {
        addPart(st, UNIT_BOX, mainMat, 0, wh * 0.5, 0, ts - 0.18, wh - 0.18, wt);
        addPart(st, UNIT_BOX, trimMat, 0, wh * 0.5, 0, ts - 0.16, 0.20, wt + 0.07);
        if (isTank) addPart(st, UNIT_BOX, MAT_TANK_TRIM, 0, 0.24, 0, ts - 0.14, 0.24, wt + 0.08);
      } else if (spec.wallType === "windshield") {
        addPart(st, UNIT_BOX, mainMat, 0, 0.48, 0, ts - 0.16, 0.96, wt);
        addPart(st, UNIT_BOX, boltMat, 0, 0.98, 0, ts - 0.14, 0.12, wt + 0.12);
        addPart(st, UNIT_BOX, MAT_GLASS, 0, 2.02, 0, ts - 0.36, 1.98, 0.06);
        if (isTank) {
          addPart(st, UNIT_BOX, MAT_TANK_TRIM, -0.78, 2.02, 0, 0.10, 1.98, 0.16);
          addPart(st, UNIT_BOX, MAT_TANK_TRIM,  0.78, 2.02, 0, 0.10, 1.98, 0.16);
        }
      } else if (spec.wallType === "window") {
        addPart(st, UNIT_BOX, mainMat, 0, 0.55, 0, ts - 0.2, 1.10, wt);
        addPart(st, UNIT_BOX, mainMat, 0, wh - 0.45, 0, ts - 0.2, 0.65, wt);
        addPart(st, UNIT_BOX, mainMat, -1.18, 1.85, 0, 0.76, 1.5, wt);
        addPart(st, UNIT_BOX, mainMat,  1.18, 1.85, 0, 0.76, 1.5, wt);
        addPart(st, UNIT_BOX, MAT_GLASS, 0, 1.85, 0, 1.62, 1.48, 0.06);
        addPart(st, UNIT_BOX, boltMat, 0, 1.12, 0, 1.78, 0.14, wt + 0.14);
        addPart(st, UNIT_BOX, boltMat, 0, 1.85, 0, 0.10, 1.48, 0.14);
        addPart(st, UNIT_BOX, boltMat, 0, 1.85, 0, 1.62, 0.10, 0.14);
      } else if (spec.wallType === "door") {
        addPart(st, UNIT_BOX, mainMat, -1.26, wh * 0.5, 0, 0.88, wh - 0.18, wt);
        addPart(st, UNIT_BOX, mainMat,  1.26, wh * 0.5, 0, 0.88, wh - 0.18, wt);
        addPart(st, UNIT_BOX, mainMat, 0, 2.86, 0, 1.64, 0.68, wt);
        addPart(st, UNIT_BOX, boltMat, -0.82, 1.26, 0, 0.12, 2.52, wt + 0.10);
        addPart(st, UNIT_BOX, boltMat,  0.82, 1.26, 0, 0.12, 2.52, wt + 0.10);
      }
    });

    if (spec.wallType === "door") {
      const doorLeaf = new THREE.Group();
      doorLeaf.position.set(-0.78, 1.26, 0);
      addBakedCached(doorLeaf, `mod_${pid}_leaf`, (st) => {
        const leafMat = isTank ? MAT_TANK : (isMetal ? MAT_IRON : MAT_WOOD_D);
        addPart(st, UNIT_BOX, leafMat, 0.78, 0, 0, 1.54, 2.48, isTank ? 0.22 : 0.14);
        addPart(st, UNIT_BOX, trimMat, 0.78, 0.72, 0, 1.50, 0.16, isTank ? 0.26 : 0.18);
        addPart(st, UNIT_BOX, trimMat, 0.78, -0.72, 0, 1.50, 0.16, isTank ? 0.26 : 0.18);
        addPart(st, UNIT_CYL, boltMat, 0.06,  0.85, 0, 0.07, 0.24, 0.07);
        addPart(st, UNIT_CYL, boltMat, 0.06, -0.85, 0, 0.07, 0.24, 0.07);
        if (isTank) {
          addPart(st, UNIT_TOR, MAT_TANK_TRIM, 1.24, 0,  0.14, 0.18, 0.18, 0.18);
          addPart(st, UNIT_TOR, MAT_TANK_TRIM, 1.24, 0, -0.14, 0.18, 0.18, 0.18);
        } else {
          addPart(st, UNIT_SPH, MAT_BRASS, 1.38, -0.05,  0.11, 0.09, 0.09, 0.09);
          addPart(st, UNIT_SPH, MAT_BRASS, 1.38, -0.05, -0.11, 0.09, 0.09, 0.09);
        }
      });
      mg.add(doorLeaf);
      mg.userData.doorLeaf = doorLeaf;
    }
  } else if (spec.category === "fence") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      const railMat = isTank ? MAT_TANK_TRIM : mainMat;
      for (const px of [-ts * 0.45, -ts * 0.15, ts * 0.15, ts * 0.45]) {
        addPart(st, UNIT_BOX, trimMat, px, 0.52, 0, 0.15, 1.04, 0.15);
      }
      addPart(st, UNIT_BOX, railMat, 0, 0.96, 0, ts, 0.15, 0.20);
      addPart(st, UNIT_BOX, railMat, 0, 0.50, 0, ts - 0.1, 0.11, 0.14);
      if (isTank) addPart(st, UNIT_BOX, MAT_TANK, 0, 0.14, 0, ts - 0.04, 0.28, 0.22);
    });
  } else if (spec.category === "roof") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      const ry = wh + rt * 0.5;
      if (spec.roofType === "hatch") {
        const rim = 0.88;
        addPart(st, UNIT_BOX, mainMat, 0, ry, -(ts - rim) * 0.5, ts, rt, rim);
        addPart(st, UNIT_BOX, mainMat, 0, ry,  (ts - rim) * 0.5, ts, rt, rim);
        addPart(st, UNIT_BOX, mainMat, -(ts - rim) * 0.5, ry, 0, rim, rt, ts - rim * 2);
        addPart(st, UNIT_BOX, mainMat,  (ts - rim) * 0.5, ry, 0, rim, rt, ts - rim * 2);
        if (isTank) {
          const topY = wh + rt + 0.01;
          addPart(st, UNIT_BOX, MAT_RAW_IRON, 0, topY, -(ts - rim) * 0.5, ts - 0.06, 0.06, rim - 0.04);
          addPart(st, UNIT_BOX, MAT_RAW_IRON, 0, topY,  (ts - rim) * 0.5, ts - 0.06, 0.06, rim - 0.04);
          addPart(st, UNIT_BOX, MAT_RAW_IRON, -(ts - rim) * 0.5, topY, 0, rim - 0.04, 0.06, ts - rim * 2);
          addPart(st, UNIT_BOX, MAT_RAW_IRON,  (ts - rim) * 0.5, topY, 0, rim - 0.04, 0.06, ts - rim * 2);
        }
        addPart(st, UNIT_BOX, boltMat, 0, wh + rt + 0.06, -0.82, 1.72, 0.12, 0.12);
        addPart(st, UNIT_BOX, boltMat, 0, wh + rt + 0.06,  0.82, 1.72, 0.12, 0.12);
        addPart(st, UNIT_BOX, boltMat, -0.82, wh + rt + 0.06, 0, 0.12, 0.12, 1.72);
        addPart(st, UNIT_BOX, boltMat,  0.82, wh + rt + 0.06, 0, 0.12, 0.12, 1.72);
      } else {
        addPart(st, UNIT_BOX, mainMat, 0, ry, 0, ts, rt, ts);
        if (isTank) {
          addPart(st, UNIT_BOX, MAT_RAW_IRON, 0, wh + rt + 0.01, 0, ts - 0.08, 0.06, ts - 0.08);
        } else {
          addPart(st, UNIT_BOX, trimMat, 0, wh + rt + 0.02, 0, ts - 0.12, 0.05, 0.16);
          addPart(st, UNIT_BOX, trimMat, 0, wh + rt + 0.02, 0, 0.16, 0.05, ts - 0.12);
        }
      }
    });
  } else if (spec.category === "stairs") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      const steps = 9;
      const stepH = sh / steps;
      const stepD = ts / steps;
      for (let i = 0; i < steps; i++) {
        const sy = (i + 0.5) * stepH;
        const sz = ts * 0.5 - (i + 0.5) * stepD;
        addPart(st, UNIT_BOX, mainMat, 0, sy, sz, 2.25, stepH * 0.85, stepD + 0.08);
        if (isTank) addPart(st, UNIT_BOX, MAT_RAW_IRON, 0, sy + stepH * 0.44, sz, 2.22, 0.055, stepD + 0.06);
      }
      const diagLen = Math.hypot(ts, sh);
      const slopeAng = Math.atan2(sh, ts);
      const railMat = isTank ? MAT_TANK_TRIM : MAT_BRASS;
      for (const sx of [-1.14, 1.14]) {
        addPart(st, UNIT_BOX, isTank ? MAT_TANK : trimMat, sx, sh * 0.5, 0, 0.16, 0.36, diagLen, slopeAng, 0, 0);
        addPart(st, UNIT_BOX, railMat, sx, sh * 0.5 + 0.85, 0, 0.10, 0.10, diagLen, slopeAng, 0, 0);
        addPart(st, UNIT_BOX, trimMat, sx, 0.45,  ts * 0.45, 0.11, 0.9, 0.11);
        addPart(st, UNIT_BOX, trimMat, sx, sh + 0.4, -ts * 0.45, 0.11, 0.9, 0.11);
      }
    });
  } else if (spec.category === "bed") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      addPart(st, UNIT_BOX, mainMat, 0, 0.34, 0, 1.45, 0.24, 2.45);
      for (const [bx, bz] of [[-0.64, -1.12], [0.64, -1.12], [-0.64, 1.12], [0.64, 1.12]]) {
        addPart(st, UNIT_BOX, trimMat, bx, 0.22, bz, 0.14, 0.44, 0.14);
      }
      addPart(st, UNIT_BOX, trimMat, 0, 0.65, -1.15, 1.48, 0.68, 0.14);
      addPart(st, UNIT_BOX, isTank ? "#3f4d36" : MAT_FABRIC, 0, 0.52, 0.14, 1.32, 0.22, 1.92);
      addPart(st, UNIT_BOX, MAT_PILLOW, 0, 0.58, -0.82, 1.02, 0.18, 0.45);
      if (isTank) {
        addPart(st, UNIT_BOX, MAT_TANK_TRIM, 0, 0.98, -1.15, 1.54, 0.10, 0.18);
        addPart(st, UNIT_BOX, MAT_RAW_IRON,  0, 0.22, 0, 1.49, 0.10, 2.49);
      } else if (isMetal) {
        addPart(st, UNIT_BOX, MAT_BRASS, 0, 0.98, -1.15, 1.52, 0.08, 0.16);
      }
    });
  } else if (spec.category === "rack") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      const rackW = 2.24, rackD = 0.96, rackH = 2.02;
      const hx = rackW * 0.5, hz = rackD * 0.5;
      for (const sx of [-hx, hx]) {
        for (const sz of [-hz, hz]) {
          addPart(st, UNIT_BOX, MAT_IRON, sx, rackH * 0.5, sz, 0.09, rackH, 0.09);
          addPart(st, UNIT_BOX, MAT_DARK, sx, 0.03, sz, 0.16, 0.06, 0.16);
        }
        addPart(st, UNIT_BOX, MAT_STEEL, sx, 0.12, 0, 0.05, 0.07, rackD);
        addPart(st, UNIT_BOX, MAT_STEEL, sx, 1.12, 0, 0.05, 0.07, rackD);
        addPart(st, UNIT_BOX, MAT_STEEL, sx, 1.98, 0, 0.05, 0.07, rackD);
        addPart(st, UNIT_BOX, MAT_IRON,  sx, 0.62, 0, 0.035, 1.25, 0.04, 0.72, 0, 0);
        addPart(st, UNIT_BOX, MAT_IRON,  sx, 1.55, 0, 0.035, 1.18, 0.04, -0.74, 0, 0);
      }
      for (const sy of [0.12, 1.12]) {
        addPart(st, UNIT_BOX, MAT_STEEL, 0, sy, 0, rackW - 0.06, 0.07, rackD - 0.04);
        addPart(st, UNIT_BOX, MAT_IRON,  0, sy + 0.02,  hz, rackW + 0.04, 0.10, 0.05);
        addPart(st, UNIT_BOX, MAT_IRON,  0, sy + 0.02, -hz, rackW + 0.04, 0.10, 0.05);
        addPart(st, UNIT_BOX, MAT_BRASS, 0, sy + 0.06, 0, 0.05, 0.06, rackD - 0.06);
      }
      addPart(st, UNIT_BOX, MAT_IRON, 0, 1.98,  hz, rackW + 0.04, 0.08, 0.06);
      addPart(st, UNIT_BOX, MAT_IRON, 0, 1.98, -hz, rackW + 0.04, 0.08, 0.06);
      addPart(st, UNIT_BOX, MAT_STEEL, 0, 0.52, -hz, rackW - 0.08, 0.05, 0.04);
      addPart(st, UNIT_BOX, MAT_STEEL, 0, 1.52, -hz, rackW - 0.08, 0.05, 0.04);
      addPart(st, UNIT_BOX, MAT_IRON,  0, rackH * 0.5, -hz, 0.06, rackH - 0.1, 0.05);
    });
  } else if (spec.category === "ladder") {
    let hitBox = null;
    if (spec.ladderType === "interior") {
      addBakedCached(mg, `mod_${pid}`, (st) => {
        addPart(st, UNIT_CYL, MAT_IRON, -0.45, sh * 0.52, 0, 0.08, sh + 0.45, 0.08);
        addPart(st, UNIT_CYL, MAT_IRON,  0.45, sh * 0.52, 0, 0.08, sh + 0.45, 0.08);
        for (let ry = 0.35; ry <= sh + 0.15; ry += 0.55) {
          addPart(st, UNIT_CYL, MAT_BRASS, 0, ry, 0, 0.06, 0.92, 0.06, 0, 0, Math.PI * 0.5);
        }
      });
      hitBox = addPart(mg, UNIT_BOX, MAT_HITBOX_INVIS, 0, sh * 0.52, 0, 1.26, sh + 0.55, 0.44);
    } else {
      const len = ODNR_CONFIG.deckHeight - 0.3;
      addBakedCached(mg, `mod_${pid}`, (st) => {
        addPart(st, UNIT_CYL, MAT_IRON, -0.52, -len * 0.48, 0, 0.09, len + 1.0, 0.09);
        addPart(st, UNIT_CYL, MAT_IRON,  0.52, -len * 0.48, 0, 0.09, len + 1.0, 0.09);
        addPart(st, UNIT_TOR, MAT_BRASS, -0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
        addPart(st, UNIT_TOR, MAT_BRASS,  0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
        for (let ry = -len + 0.4; ry <= 0.2; ry += 0.72) {
          addPart(st, UNIT_CYL, MAT_WOOD, 0, ry, 0, 0.065, 1.06, 0.065, 0, 0, Math.PI * 0.5);
        }
      });
      hitBox = addPart(mg, UNIT_BOX, MAT_HITBOX_INVIS, 0, -len * 0.46, 0, 1.40, len + 1.45, 0.52);
    }
    if (hitBox) {
      hitBox.userData.isInvisHitbox = true;
      hitBox.matrixAutoUpdate = false;
      hitBox.updateMatrix();
    }
  } else if (spec.category === "horn") {
    addBakedCached(mg, `mod_${pid}_base`, (st) => {
      addPart(st, UNIT_BOX, MAT_DARK,   0, 0.07, 0, 0.88, 0.14, 0.82);
      addPart(st, UNIT_BOX, MAT_WOOD_D, 0, 0.26, 0.04, 0.72, 0.28, 0.54);
      addPart(st, UNIT_BOX, MAT_BRASS,  0, 0.41, 0.04, 0.76, 0.06, 0.58);
      addPart(st, UNIT_TOR, MAT_COPPER, 0.40, 0.28, 0.04, 0.13, 0.13, 0.13, 0, Math.PI * 0.5, 0);
    });

    const hornPipes = new THREE.Group();
    addBakedCached(hornPipes, `mod_${pid}_pipes`, (st) => {
      const pipeSpecs = [
        { x: -0.24, h: 0.48, z: -0.08 },
        { x: -0.08, h: 0.68, z: -0.06 },
        { x:  0.08, h: 0.58, z: -0.06 },
        { x:  0.24, h: 0.42, z: -0.08 }
      ];
      for (const ps of pipeSpecs) {
        addPart(st, UNIT_CYL,  MAT_BRASS, ps.x, 0.44 + ps.h * 0.5, ps.z, 0.055, ps.h, 0.055);
        addPart(st, UNIT_CONE, MAT_BRASS, ps.x, 0.44 + ps.h + 0.09, ps.z - 0.04, 0.115, 0.20, 0.115, Math.PI - 0.28, 0, 0);
        addPart(st, UNIT_CYL,  rMat,      ps.x, 0.44 + ps.h * 0.72, ps.z, 0.066, 0.05, 0.066);
      }
    });
    mg.add(hornPipes);
    mg.userData.hornPipes = hornPipes;
  } else if (spec.category === "cosmetic") {
    mg.userData.miniBotAnim = buildAnimatedMiniFortressBot(mg, spec.botStyle || spec.rarity, mod.uid || "mb");
  } else if (spec.category === "engine") {
    addBakedCached(mg, `mod_${pid}`, (st) => {
      addPart(st, UNIT_BOX, MAT_DARK, 0, 0.28, 0, 2.35, 0.55, 2.55);
      addPart(st, UNIT_CYL, MAT_IRON, 0, 1.35, 0.1, 0.94, 2.30, 0.94, Math.PI * 0.5, 0, 0);
      for (const bz of [-0.75, 0, 0.75]) addPart(st, UNIT_CYL, MAT_BRASS, 0, 1.35, 0.1 + bz, 0.99, 0.14, 0.99, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_BOX, MAT_GLOW, 0, 1.15, -1.08, 0.92, 0.60, 0.12);
      addPart(st, UNIT_CYL, MAT_COPPER, -1.02, 1.35, 0.1, 0.18, 2.05, 0.18, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_COPPER,  1.02, 1.35, 0.1, 0.18, 2.05, 0.18, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_CYL, MAT_DARK, 0, 2.95, 0.35, 0.42, 2.6, 0.42);
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 4.2, 0.35, 0.58, 0.25, 0.58);
      addPart(st, UNIT_CYL, rMat, 0, 3.7, 0.35, 0.48, 0.28, 0.48);
    });
  } else if (spec.category === "generator") {
    addBakedCached(mg, `mod_${pid}_body`, (st) => {
      addPart(st, UNIT_BOX, MAT_DARK, 0, 0.25, 0, 2.05, 0.5, 2.05);
      addPart(st, UNIT_CYL, MAT_COPPER, -0.54, 1.15, 0, 0.42, 1.4, 0.42);
      addPart(st, UNIT_CYL, MAT_COPPER,  0.54, 1.15, 0, 0.42, 1.4, 0.42);
      for (const ry of [0.8, 1.15, 1.5]) {
        addPart(st, UNIT_TOR, rMat, -0.54, ry, 0, 0.46, 0.46, 0.46, Math.PI * 0.5, 0, 0);
        addPart(st, UNIT_TOR, rMat,  0.54, ry, 0, 0.46, 0.46, 0.46, Math.PI * 0.5, 0, 0);
      }
      addPart(st, UNIT_SPH, rMat, -0.54, 2.05, 0, 0.32, 0.32, 0.32);
      addPart(st, UNIT_SPH, rMat,  0.54, 2.05, 0, 0.32, 0.32, 0.32);
    });
    const flywheel = new THREE.Group();
    flywheel.position.set(0, 1.15, -0.88);
    addBakedCached(flywheel, "gen_flywheel", (st) => {
      addPart(st, UNIT_TOR, MAT_BRASS, 0, 0, 0, 0.58, 0.58, 0.58);
      addPart(st, UNIT_BOX, MAT_IRON, 0, 0, 0, 1.15, 0.12, 0.12);
      addPart(st, UNIT_BOX, MAT_IRON, 0, 0, 0, 0.12, 1.15, 0.12);
    });
    mg.add(flywheel);
    mg.userData.flywheel = flywheel;
  } else if (spec.category === "cannon") {
    if (spec.cannonType === "bertha") {
      // Compact 0.80 scale Bertha-X so player sightline stays clear over the turret!
      const berthaHolder = new THREE.Group();
      berthaHolder.scale.setScalar(0.80);
      const built = buildBerthaXAssembly(berthaHolder, 0.20);
      mg.add(berthaHolder);
      mg.userData.turretYaw = built.turretYaw;
      mg.userData.barrelPitch = built.barrelPitch;
      mg.userData.isBertha = true;
    } else {
      const isAuto = spec.cannonType === "auto";
      addBakedCached(mg, `mod_${pid}_base`, (st) => {
        addPart(st, UNIT_CYL, MAT_RUST_DARK, 0, 0.14, 0, isAuto ? 0.96 : 1.15, 0.28, isAuto ? 0.96 : 1.15);
        addPart(st, UNIT_CYL, MAT_WW2_GUN,   0, 0.34, 0, isAuto ? 0.72 : 0.88, 0.30, isAuto ? 0.72 : 0.88);
        addPart(st, UNIT_TOR, MAT_RUST,      0, 0.28, 0, isAuto ? 0.86 : 1.04, isAuto ? 0.86 : 1.04, isAuto ? 0.86 : 1.04, Math.PI * 0.5, 0, 0);
      });

      const turretYaw = new THREE.Group();
      turretYaw.position.set(0, 0.46, 0);

      if (isAuto) {
        addBakedCached(turretYaw, `mod_${pid}_yaw`, (st) => {
          addPart(st, UNIT_BOX, MAT_WW2_OLIVE, 0, 0.32, 0.08, 0.78, 0.62, 1.10);
          addPart(st, UNIT_BOX, MAT_WW2_OLIVE, 0, 0.74, -0.52, 1.16, 1.18, 0.10, -0.26, 0, 0);
          addPart(st, UNIT_BOX, MAT_RUST, -0.34, 0.52, -0.59, 0.38, 0.48, 0.04, -0.26, 0, 0);
          addPart(st, UNIT_BOX, MAT_RUST,  0.32, 0.92, -0.52, 0.34, 0.32, 0.04, -0.26, 0, 0);
          addPart(st, UNIT_BOX, MAT_WW2_GUN, 0.56, 0.72, 0.08, 0.34, 0.52, 0.68);
          addPart(st, UNIT_BOX, rMat,        0.74, 0.72, 0.08, 0.05, 0.36, 0.42);
          addPart(st, UNIT_TOR, MAT_RUST, -0.50, 0.56, 0.22, 0.22, 0.22, 0.22, 0, Math.PI * 0.5, 0);
        });
        const barrelPitch = new THREE.Group();
        barrelPitch.position.set(0, 0.88, -0.05);
        addBakedCached(barrelPitch, `mod_${pid}_pitch`, (st) => {
          addPart(st, UNIT_BOX, MAT_WW2_GUN,   0, 0,  0.22, 0.34, 0.32, 0.92);
          addPart(st, UNIT_CYL, MAT_RUST_DARK, 0, 0, -0.68, 0.17, 1.10, 0.17, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_CYL, MAT_WW2_GUN,   0, 0, -1.95, 0.095, 2.25, 0.095, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_CYL, MAT_RUST,      0, 0, -3.12, 0.13, 0.24, 0.13, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_CYL, rMat,          0, 0, -1.18, 0.14, 0.18, 0.14, Math.PI * 0.5, 0, 0);
        });
        turretYaw.add(barrelPitch);
        mg.userData.turretYaw = turretYaw;
        mg.userData.barrelPitch = barrelPitch;
      } else {
        addBakedCached(turretYaw, `mod_${pid}_yaw`, (st) => {
          addPart(st, UNIT_BOX, MAT_WW2_GUN, -0.48, 0.46, 0.15, 0.20, 0.88, 1.48);
          addPart(st, UNIT_BOX, MAT_WW2_GUN,  0.48, 0.46, 0.15, 0.20, 0.88, 1.48);
          addPart(st, UNIT_BOX, MAT_WW2_OLIVE, -0.64, 0.82, -0.58, 0.68, 1.48, 0.12, -0.28, 0.12, 0);
          addPart(st, UNIT_BOX, MAT_WW2_OLIVE,  0.64, 0.82, -0.58, 0.68, 1.48, 0.12, -0.28, -0.12, 0);
          addPart(st, UNIT_BOX, MAT_WW2_OLIVE,  0,    0.34, -0.64, 0.72, 0.54, 0.12, -0.28, 0, 0);
          addPart(st, UNIT_BOX, MAT_RUST,      -0.72, 0.56, -0.67, 0.42, 0.52, 0.04, -0.28, 0.12, 0);
          addPart(st, UNIT_BOX, MAT_RUST_DARK,  0.66, 1.05, -0.60, 0.44, 0.42, 0.04, -0.28, -0.12, 0);
          addPart(st, UNIT_TOR, MAT_RUST, -0.66, 0.62, 0.30, 0.26, 0.26, 0.26, 0, Math.PI * 0.5, 0);
          addPart(st, UNIT_TOR, MAT_RUST,  0.66, 0.62, 0.30, 0.26, 0.26, 0.26, 0, Math.PI * 0.5, 0);
        });
        const barrelPitch = new THREE.Group();
        barrelPitch.position.set(0, 0.90, 0);
        addBakedCached(barrelPitch, `mod_${pid}_pitch`, (st) => {
          addPart(st, UNIT_BOX, MAT_WW2_GUN,   0,  0,    0.58, 0.52, 0.48, 0.85);
          addPart(st, UNIT_CYL, MAT_RUST_DARK, 0, -0.32, -0.38, 0.16, 1.48, 0.16, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_CYL, MAT_WW2_GUN,   0,  0,    -0.30, 0.26, 1.15, 0.26, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_CYL, MAT_WW2_OLIVE, 0,  0,    -1.65, 0.18, 1.85, 0.18, Math.PI * 0.5, 0, 0);
          addPart(st, UNIT_BOX, MAT_RUST,      0,  0,    -2.68, 0.36, 0.26, 0.42);
          addPart(st, UNIT_CYL, rMat,          0,  0,    -0.92, 0.23, 0.22, 0.23, Math.PI * 0.5, 0, 0);
        });
        turretYaw.add(barrelPitch);
        mg.userData.turretYaw = turretYaw;
        mg.userData.barrelPitch = barrelPitch;
      }
      mg.add(turretYaw);
    }
  } else if (spec.category === "helm") {
    addBakedCached(mg, `mod_${pid}_base`, (st) => {
      addPart(st, UNIT_BOX, MAT_WOOD_D, 0, 0.11, 0, 1.12, 0.22, 0.96);
      addPart(st, UNIT_CYL, MAT_WOOD, 0, 0.62, -0.10, 0.21, 0.92, 0.21);
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 1.12, -0.10, 0.26, 0.16, 0.26);
      addPart(st, UNIT_SPH, "#38bdf8", 0, 1.24, -0.10, 0.15, 0.12, 0.15);
      addPart(st, UNIT_CYL, MAT_DARK, 0.52, 0.56, 0, 0.10, 0.92, 0.10);
    });

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 1.02, 0.20);
    addBakedCached(wheelGroup, "helm_wheel", (st) => {
      addPart(st, UNIT_TOR, MAT_WOOD, 0, 0, 0, 0.46, 0.46, 0.46);
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.12, 0.15, 0.12, Math.PI * 0.5, 0, 0);
      for (let k = 0; k < 4; k++) addPart(st, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.038, 1.18, 0.038, 0, 0, (k / 4) * Math.PI);
    });
    mg.add(wheelGroup);
    mg.userData.wheelGroup = wheelGroup;

    const leverGroup = new THREE.Group();
    leverGroup.position.set(0.52, 1.04, 0);
    addBakedCached(leverGroup, "helm_lever", (st) => {
      addPart(st, UNIT_CYL, MAT_BRASS, 0, 0.20, 0, 0.04, 0.40, 0.04);
      addPart(st, UNIT_SPH, "#ef4444", 0, 0.42, 0, 0.09, 0.09, 0.09);
    });
    mg.add(leverGroup);
    mg.userData.leverGroup = leverGroup;
  } else {
    // Iron Loot Chest (Zero Z-Fighting: lid radius & length cleanly inset from box walls, straps strictly proud!)
    addBakedCached(mg, `mod_${pid}_v2`, (st) => {
      // Base wooden chest box: w=1.80, h=0.98, d=1.18 (y: 0.02 -> 1.00)
      addPart(st, UNIT_BOX, MAT_WOOD,   0, 0.51, 0, 1.80, 0.98, 1.18);
      // Seam rim collar wrapping top of box cleanly
      addPart(st, UNIT_BOX, MAT_DARK,   0, 1.01, 0, 1.86, 0.08, 1.24);
      // Arched lid cylinder: radius 0.56 (< 0.59) & length 1.76 (< 1.80) so zero side Z-fighting!
      addPart(st, UNIT_CYL, MAT_WOOD_D, 0, 1.05, 0, 0.56, 1.76, 0.56, 0, 0, Math.PI * 0.5);
      // Brass reinforcement straps (proud on box + matching curved arch on lid)
      for (const bx of [-0.64, 0.64]) {
        addPart(st, UNIT_BOX, MAT_BRASS, bx, 0.52, 0, 0.14, 1.02, 1.26);
        addPart(st, UNIT_CYL, MAT_BRASS, bx, 1.05, 0, 0.595, 0.14, 0.595, 0, 0, Math.PI * 0.5);
      }
      // Front brass padlock clasp
      addPart(st, UNIT_BOX, MAT_BRASS, 0, 0.94, -0.635, 0.22, 0.26, 0.05);
      addPart(st, UNIT_BOX, MAT_BRASS, 0, 0.94,  0.635, 0.22, 0.26, 0.05);
    });
  }

  const dmgBeacon = new THREE.Mesh(UNIT_SPH, MAT_DMG_WARN);
  dmgBeacon.position.set(0, spec.category === "panel" ? 0.35 : (spec.category === "horn" || spec.category === "cosmetic") ? 1.55 : 2.1, 0);
  dmgBeacon.scale.setScalar(0.32);
  dmgBeacon.visible = false;
  mg.add(dmgBeacon);
  mg.userData.dmgBeacon = dmgBeacon;
  mg.userData.isGhost = false;

  const origMats = [];
  mg.traverse((o) => {
    if (o.isMesh && o !== dmgBeacon) {
      if (!o.userData.isInvisHitbox) origMats.push({ mesh: o, mat: o.material });
      o.userData.walkerId = walkerId;
      o.userData.modUid = mod.uid;
      o.userData.partId = mod.partId;
      o.userData.category = spec.category;
      o.userData.ladderType = spec.ladderType || null;
      o.userData.name = spec.name;
    }
  });
  mg.userData.origMats = origMats;
  return mg;
}

function setModuleGhostVisual(mg, isGhost) {
  if (mg.userData.isGhost === isGhost) return;
  mg.userData.isGhost = isGhost;
  for (const item of (mg.userData.origMats || [])) {
    item.mesh.material = isGhost ? MAT_GHOST : item.mat;
  }
}

// ==================== ARTILLERY SHELL MESH (CACHED BAKED) ====================
const TRAIL_MAT_CACHE = new Map();
function getTrailMat(colHex, op = 0.72) {
  const key = `${colHex}_${op}`;
  let m = TRAIL_MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: op });
    TRAIL_MAT_CACHE.set(key, m);
  }
  return m;
}

function buildNavalShellMesh(isAuto, isBot, shellRarity = "common", isBertha = false) {
  const g = new THREE.Group();
  const key = isBertha ? "shell_bertha" : `shell_${isAuto ? "a" : "h"}_${isBot ? "b" : shellRarity}`;
  addBakedCached(g, key, (st) => {
    if (isBertha) {
      addPart(st, UNIT_CYL,  MAT_BERTHA_BODY, 0, 0, 0, 0.30, 0.95, 0.30);
      addPart(st, UNIT_CONE, MAT_CHROMIUM,    0, 0.72, 0, 0.305, 0.52, 0.305);
      addPart(st, UNIT_CYL,  MAT_CHROMIUM,    0, -0.22, 0, 0.33, 0.14, 0.33);
      addPart(st, UNIT_CYL,  getTrailMat(0xe2e8f0, 0.76), 0, -2.9, 0, 0.18, 4.8, 0.18);
      return;
    }
    const r = isAuto ? 0.065 : 0.115;
    const bodyLen = isAuto ? 0.95 : 1.35;
    const tipLen = isAuto ? 0.42 : 0.55;
    const tailLen = isAuto ? 2.8 : 3.4;
    const trailCol = isBot ? 0xd946ef : (RARITIES[shellRarity]?.smokeHex || 0xfde047);
    const tipMat = isBot ? MAT_SHELL_BOT : MAT_SHELL_TIP;
    addPart(st, UNIT_CYL,  MAT_SHELL_BODY, 0, 0, 0, r, bodyLen, r);
    addPart(st, UNIT_CONE, tipMat,         0, (bodyLen + tipLen) * 0.5, 0, r * 1.02, tipLen, r * 1.02);
    addPart(st, UNIT_CYL,  getTrailMat(trailCol, 0.72), 0, -(bodyLen + tailLen) * 0.5, 0, r * 0.55, tailLen, r * 0.55);
  });
  return g;
}

// ==================== UNDER-CHASSIS + 2-BONE IK SPIDER LEGS ====================
function buildTallUnderChassis(parent) {
  addBakedCached(parent, "walker_under_chassis", (st) => {
    const deckH = ODNR_CONFIG.deckHeight;
    const hipY  = ODNR_CONFIG.chassisHipY;
    const h = deckH - hipY + 0.6;
    const midY = hipY + (h * 0.5) - 0.8;

    addPart(st, UNIT_BOX, MAT_DARK, 0, midY, 0, 4.4, h, 6.8);
    addPart(st, UNIT_BOX, MAT_IRON, 0, deckH - 0.9, 0, 6.2, 0.95, 8.6);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addPart(st, UNIT_CYL, MAT_BRASS, sx * 2.5, deckH - 2.3, sz * 3.1, 0.24, 3.2, 0.24, sz * 0.35, 0, -sx * 0.45);
        addPart(st, UNIT_CYL, MAT_BRASS, sx * 2.55, hipY, sz * 3.1, 0.75, 1.15, 0.75, 0, 0, Math.PI * 0.5);
        addPart(st, UNIT_SPH, MAT_COPPER, sx * 2.95, hipY, sz * 3.1, 0.68, 0.68, 0.68);
      }
    }
    addPart(st, UNIT_CYL, MAT_COPPER, 0, hipY - 0.6, 0, 1.15, 5.2, 1.15, Math.PI * 0.5, 0, 0);
  });
}

function buildIKLegVisual(crimsonAccent = false) {
  const root = new THREE.Group();
  const suffix = crimsonAccent ? "_red" : "";

  const upperGroup = new THREE.Group();
  addBakedCached(upperGroup, `ik_upper${suffix}`, (st) => {
    addPart(st, UNIT_BOX, crimsonAccent ? MAT_CRIMSON_ARMOR : MAT_IRON, 0, 0.5, 0, 0.68, 1.0, 0.68);
    addPart(st, UNIT_CYL, crimsonAccent ? MAT_RED_EYE : MAT_BRASS, 0, 0.5, 0.40, 0.15, 0.84, 0.15);
  });
  root.add(upperGroup);

  const kneeJoint = new THREE.Group();
  addBakedCached(kneeJoint, `ik_knee${suffix}`, (st) => {
    addPart(st, UNIT_SPH, crimsonAccent ? MAT_CRIMSON_ARMOR : MAT_BRASS, 0, 0, 0, 0.74, 0.74, 0.74);
    addPart(st, UNIT_CYL, MAT_DARK, 0, 0, 0, 0.42, 1.10, 0.42, 0, 0, Math.PI * 0.5);
  });
  root.add(kneeJoint);

  const lowerGroup = new THREE.Group();
  addBakedCached(lowerGroup, `ik_lower${suffix}`, (st) => {
    addPart(st, UNIT_CYL, MAT_DARK, 0, 0.5, 0, 0.32, 1.0, 0.32);
    addPart(st, UNIT_BOX, crimsonAccent ? MAT_CRIMSON_ARMOR : MAT_IRON, 0, 0.62, 0, 0.54, 0.45, 0.54);
  });
  root.add(lowerGroup);

  const footPad = new THREE.Group();
  addBakedCached(footPad, `ik_foot${suffix}`, (st) => {
    addPart(st, UNIT_CYL, crimsonAccent ? MAT_CRIMSON_ARMOR : MAT_BRASS, 0, 0.22, 0, 1.12, 0.42, 1.12);
    addPart(st, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 2.3, 0.26, 0.40);
    addPart(st, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 0.40, 0.26, 2.3);
  });
  root.add(footPad);

  return { root, upperGroup, kneeJoint, lowerGroup, footPad };
}

function createSpiderIKSet(parentScene, crimsonAccent = false) {
  const hipY = ODNR_CONFIG.chassisHipY;
  const legDefs = [
    { dirX: -1, dirZ: -1, pair: 0 },
    { dirX:  1, dirZ: -1, pair: 1 },
    { dirX: -1, dirZ:  1, pair: 1 },
    { dirX:  1, dirZ:  1, pair: 0 }
  ];
  const group = new THREE.Group();
  parentScene.add(group);

  const legs = legDefs.map((def) => {
    const vis = buildIKLegVisual(crimsonAccent);
    group.add(vis.root);
    return {
      def, vis,
      hipLocal: new THREE.Vector3(def.dirX * 2.95, hipY, def.dirZ * 3.1),
      restLocal: new THREE.Vector3(def.dirX * 9.8, 0, def.dirZ * 8.2),
      curFoot: new THREE.Vector3(def.dirX * 9.8, 0, def.dirZ * 8.2),
      stepStart: new THREE.Vector3(),
      stepEnd: new THREE.Vector3(),
      prevDiff: new THREE.Vector3(),
      hasPrevDiff: false,
      groundArtSpd: 0,
      lastGyX: NaN,
      lastGyZ: NaN,
      stepT: 1,
      initialized: false,
      artLoop: null
    };
  });
  return { group, legs, L1: 6.6, L2: 7.8, lpX: NaN, lpY: NaN, lpZ: NaN, lrX: NaN, lrY: NaN, lrZ: NaN, hangarSolved: false };
}

function stopIKLoops(ikSet) {
  if (!ikSet) return;
  for (const leg of ikSet.legs) {
    if (leg.artLoop) { leg.artLoop.stop(); leg.artLoop = null; }
    leg.groundArtSpd = 0;
    leg.hasPrevDiff = false;
  }
}

const vHipW = new THREE.Vector3();
const vIdealW = new THREE.Vector3();
const vKneeW = new THREE.Vector3();
const vDiff = new THREE.Vector3();
const vHoriz = new THREE.Vector3();

function solveIKSet(
  ikSet, walkerRoot, dt, vx, vz, worldSeed, isHangar,
  onStepCb = null, isCollapsed = false, maxSpeed = 18, onArtStartCb = null, camPos = null, isExternalStep = false
) {
  if (isHangar && ikSet.hangarSolved) return;

  const spdMag = Math.hypot(vx, vz);
  const rx = walkerRoot.rotation.x, ry = walkerRoot.rotation.y, rz = walkerRoot.rotation.z;
  const px = walkerRoot.position.x, py = walkerRoot.position.y, pz = walkerRoot.position.z;
  const samePose =
    Math.abs(px - ikSet.lpX) < 0.005 && Math.abs(py - ikSet.lpY) < 0.005 && Math.abs(pz - ikSet.lpZ) < 0.005 &&
    Math.abs(rx - ikSet.lrX) < 0.0005 && Math.abs(ry - ikSet.lrY) < 0.0005 && Math.abs(rz - ikSet.lrZ) < 0.0005;

  if (!isHangar && spdMag < 0.05 && samePose) {
    let allIdle = true;
    for (let i = 0; i < ikSet.legs.length; i++) {
      const l = ikSet.legs[i];
      if (!l.initialized || l.stepT < 1 || l.artLoop) { allIdle = false; break; }
    }
    if (allIdle) return;
  }
  ikSet.lpX = px; ikSet.lpY = py; ikSet.lpZ = pz;
  ikSet.lrX = rx; ikSet.lrY = ry; ikSet.lrZ = rz;

  walkerRoot.updateMatrix();
  const rootMat = walkerRoot.matrix;

  const anyPair = [false, false];
  if (!isHangar && !isCollapsed) {
    for (const l of ikSet.legs) if (l.stepT < 1) anyPair[l.def.pair] = true;
  }

  const BASE_SPD_CAP = 18.0;
  const rateSpd = Math.min(spdMag, BASE_SPD_CAP);
  const rate = Math.min(3.8, Math.max(1.85, rateSpd * 0.21));
  const overRatio = Math.max(1.0, spdMag / BASE_SPD_CAP);
  const stepDur = 1.0 / rate;
  const strideLead = spdMag > 0.15 ? Math.min(7.8, spdMag * stepDur * 0.62) : 0;

  const effTopSpd = Math.max(BASE_SPD_CAP, Number(maxSpeed) || BASE_SPD_CAP, spdMag);
  const reachMult = 1.0 + Math.max(0, (effTopSpd - BASE_SPD_CAP) / 15.0) * 0.32;
  const L1 = ikSet.L1 * reachMult;
  const L2 = ikSet.L2 * reachMult;

  const triggerDist = 3.6 * overRatio;
  const forceDist   = 6.8 * overRatio;
  const liftH       = 2.0 + (overRatio - 1.0) * 1.15;
  const emaAlpha    = 1 - Math.exp(-12 * dt);

  for (const leg of ikSet.legs) {
    vHipW.copy(leg.hipLocal).applyMatrix4(rootMat);
    vIdealW.copy(leg.restLocal).applyMatrix4(rootMat);

    let justLanded = false;

    if (isHangar) {
      leg.curFoot.set(vIdealW.x, 0, vIdealW.z);
      leg.stepT = 1;
    } else if (isCollapsed) {
      if (!leg.initialized) {
        leg.curFoot.set(vIdealW.x, getDesertHeight(vIdealW.x, vIdealW.z, worldSeed), vIdealW.z);
        leg.lastGyX = leg.curFoot.x; leg.lastGyZ = leg.curFoot.z;
        leg.initialized = true;
      }
      leg.stepT = 1;
    } else {
      if (spdMag > 0.15) {
        vIdealW.x += (vx / spdMag) * strideLead;
        vIdealW.z += (vz / spdMag) * strideLead;
      }

      if (!leg.initialized) {
        vIdealW.y = getDesertHeight(vIdealW.x, vIdealW.z, worldSeed);
        leg.curFoot.copy(vIdealW);
        leg.lastGyX = leg.curFoot.x; leg.lastGyZ = leg.curFoot.z;
        leg.stepT = 1;
        leg.initialized = true;
      } else if (leg.stepT >= 1) {
        if (Math.abs(leg.curFoot.x - leg.lastGyX) > 0.08 || Math.abs(leg.curFoot.z - leg.lastGyZ) > 0.08) {
          leg.curFoot.y = getDesertHeight(leg.curFoot.x, leg.curFoot.z, worldSeed);
          leg.lastGyX = leg.curFoot.x; leg.lastGyZ = leg.curFoot.z;
        }
        const dist = Math.hypot(leg.curFoot.x - vIdealW.x, leg.curFoot.z - vIdealW.z);
        const canStep = (!anyPair[1 - leg.def.pair] && dist > triggerDist) || dist > forceDist;
        if (canStep) {
          vIdealW.y = getDesertHeight(vIdealW.x, vIdealW.z, worldSeed);
          leg.stepStart.copy(leg.curFoot);
          leg.stepEnd.copy(vIdealW);
          leg.stepT = 0;
          anyPair[leg.def.pair] = true;
        }
      } else {
        leg.stepT = Math.min(1, leg.stepT + dt * rate);
        const t = leg.stepT, sm = t * t * (3 - 2 * t);
        leg.curFoot.x = leg.stepStart.x + (leg.stepEnd.x - leg.stepStart.x) * sm;
        leg.curFoot.z = leg.stepStart.z + (leg.stepEnd.z - leg.stepStart.z) * sm;
        const gy = getDesertHeight(leg.curFoot.x, leg.curFoot.z, worldSeed);
        const by = leg.stepStart.y + (leg.stepEnd.y - leg.stepStart.y) * sm;
        leg.curFoot.y = Math.max(gy + 0.04, by + Math.sin(t * Math.PI) * liftH);
        leg.lastGyX = leg.curFoot.x; leg.lastGyZ = leg.curFoot.z;
        if (leg.stepT >= 1) {
          leg.curFoot.y = gy;
          justLanded = true;
        }
      }
    }

    vDiff.subVectors(leg.curFoot, vHipW);
    const horizLen = Math.max(0.01, Math.hypot(vDiff.x, vDiff.z));
    const dy = vDiff.y;
    const dist = Math.max(2.0, Math.min(L1 + L2 - 0.08, Math.hypot(horizLen, dy)));
    const alpha = Math.atan2(dy, horizLen);
    const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
    const theta = alpha + Math.acos(cosBeta);

    vHoriz.set(vDiff.x / horizLen, 0, vDiff.z / horizLen);
    vKneeW.copy(vHipW).addScaledVector(vHoriz, L1 * Math.cos(theta)).addScaledVector(UP_Y, L1 * Math.sin(theta));

    orientSegment(leg.vis.upperGroup, vHipW, vKneeW);
    leg.vis.kneeJoint.position.copy(vKneeW);
    orientSegment(leg.vis.lowerGroup, vKneeW, leg.curFoot);
    leg.vis.footPad.position.copy(leg.curFoot);

    let instJointSpd = 0;
    if (!isHangar && !isCollapsed && leg.hasPrevDiff) {
      const rawSpd = vDiff.distanceTo(leg.prevDiff) / Math.max(0.005, dt);
      if (rawSpd < 55) instJointSpd = rawSpd;
    }
    leg.prevDiff.copy(vDiff);
    leg.hasPrevDiff = !isHangar && !isCollapsed;
    leg.groundArtSpd += (instJointSpd - leg.groundArtSpd) * emaAlpha;

    const isStepping = !isHangar && !isCollapsed && leg.stepT < 1;
    const isGroundArt = !isHangar && !isCollapsed && leg.stepT >= 1 && (
      leg.artLoop ? leg.groundArtSpd > 0.16 : leg.groundArtSpd > 0.30
    );

    if (isStepping || isGroundArt) {
      const inRange = !camPos || (
        (vKneeW.x - camPos.x) ** 2 + (vKneeW.y - camPos.y) ** 2 + (vKneeW.z - camPos.z) ** 2
      ) <= 210 * 210;

      if (inRange) {
        const targetRate = isStepping
          ? 1.0
          : (0.64 + Math.min(1, leg.groundArtSpd / 14.0) * 0.10);
        const targetVol = isStepping
          ? 1.0
          : (0.36 + Math.min(1, leg.groundArtSpd / 10.0) * 0.44);

        if (!leg.artLoop && onArtStartCb) {
          leg.artLoop = onArtStartCb(vKneeW.x, vKneeW.y, vKneeW.z, targetVol, targetRate);
        } else if (leg.artLoop) {
          leg.artLoop.update(vKneeW.x, vKneeW.y, vKneeW.z, targetRate, targetVol);
        }
      } else if (leg.artLoop) {
        leg.artLoop.stop(); leg.artLoop = null;
      }
    } else if (leg.artLoop) {
      leg.artLoop.stop(); leg.artLoop = null;
    }

    if (justLanded && onStepCb) {
      onStepCb(leg.curFoot.x, leg.curFoot.y, leg.curFoot.z, isExternalStep);
    }
  }

  if (isHangar) ikSet.hangarSolved = true;
}

// ==================== FORTRESS BOT WALKER (CACHED BAKED HULL) ====================
function buildFortressBotVisual(bot) {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  const deckH = ODNR_CONFIG.deckHeight;
  const rCol = bot.smokeColor || "#a855f7";
  const rMat = getRarityGlowMat(bot.rarity);

  addBakedCached(root, `fortress_bot_${bot.rarity}`, (st) => {
    buildTallUnderChassis(st);
    addPart(st, UNIT_BOX, MAT_STEEL, 0, deckH - 0.3, 0, 12.2, 0.8, 15.0);
    addPart(st, UNIT_BOX, MAT_WW2_OLIVE, 0, deckH + 2.0, 0, 10.6, 4.0, 12.8);
    addPart(st, UNIT_BOX, MAT_DARK, 0, deckH + 4.3, 0, 9.2, 0.7, 11.2);
    addPart(st, UNIT_BOX, MAT_RUST, 0, deckH + 3.8, 0, 11.0, 0.26, 13.2);
    addPart(st, UNIT_BOX, rMat, 0, deckH + 2.2, -6.45, 5.2, 0.55, 0.18);
    addPart(st, UNIT_CYL, MAT_WW2_GUN, -2.6, deckH + 5.1, -2.5, 1.2, 1.2, 1.2);
    addPart(st, UNIT_CYL, MAT_WW2_GUN, -2.6, deckH + 5.2, -4.6, 0.24, 3.6, 0.24, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_WW2_GUN,  2.6, deckH + 5.1, -2.5, 1.2, 1.2, 1.2);
    addPart(st, UNIT_CYL, MAT_WW2_GUN,  2.6, deckH + 5.2, -4.6, 0.24, 3.6, 0.24, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_DARK, 0, deckH + 6.4, 3.5, 0.65, 3.8, 0.65);
    addPart(st, UNIT_CYL, rMat, 0, deckH + 7.8, 3.5, 0.78, 0.4, 0.78);
  });

  const smokeMat = new THREE.MeshBasicMaterial({ color: rCol, transparent: true, opacity: 0.55 });
  const smokeGroup = new THREE.Group();
  root.add(smokeGroup);
  const smokePuffs = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(UNIT_SPH, smokeMat);
    smokeGroup.add(m);
    smokePuffs.push({ mesh: m, offset: i / 8 });
  }

  const tag = makeNameTag(`${bot.name} (${bot.hp}/${bot.maxHp})`, rCol, 9.5, 1.8);
  tag.position.set(0, deckH + 10.6, 0);
  root.add(tag);
  root.traverse((o) => { if (o.isMesh && o.parent !== smokeGroup) o.userData.botId = bot.id; });
  return { root, tag, smokeGroup, smokePuffs, smokeMat, stackPos: new THREE.Vector3(0, deckH + 8.3, 3.5) };
}

// ==================== HOSTILE MEDIEVAL KINGDOM NPC RIG (WITH VISIBLE ANIMATED ARMS) ====================
function buildMedievalNpcRig(npc) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const isKnight = npc.role === "Knight";
  const isGuard  = npc.role === "Guard";
  const legCol   = isKnight ? "#475569" : isGuard ? "#334155" : "#44403c";
  const torsoCol = isKnight ? "#94a3b8" : isGuard ? "#7f1d1d" : "#785334";
  const armMat   = isKnight ? MAT_STEEL : getSolidMat(torsoCol);
  const handMat  = isKnight ? MAT_IRON  : MAT_SKIN;

  const legL = new THREE.Group(); legL.position.set(-0.24, 0.9, 0);
  addPart(legL, UNIT_BOX, legCol, 0, -0.45, 0, 0.25, 0.9, 0.25);
  const legR = new THREE.Group(); legR.position.set(0.24, 0.9, 0);
  addPart(legR, UNIT_BOX, legCol, 0, -0.45, 0, 0.25, 0.9, 0.25);
  body.add(legL, legR);

  // Visible Left & Right Arms holding NPC weapons/shield
  const armL = new THREE.Group(); armL.position.set(-0.46, 1.70, 0);
  addPart(armL, UNIT_BOX, armMat,  0, -0.28, -0.06, 0.20, 0.56, 0.20, 0.22, 0, 0);
  addPart(armL, UNIT_BOX, handMat, 0, -0.56, -0.14, 0.16, 0.16, 0.16);
  if (isKnight) {
    addPart(armL, UNIT_BOX, MAT_STEEL, -0.10, -0.42, -0.26, 0.12, 0.85, 0.56);
    addPart(armL, UNIT_BOX, MAT_BRASS, -0.15, -0.42, -0.26, 0.05, 0.36, 0.24);
  }

  const armR = new THREE.Group(); armR.position.set(0.46, 1.70, 0);
  addPart(armR, UNIT_BOX, armMat,  0, -0.26, -0.12, 0.20, 0.56, 0.20, 0.42, 0, 0);
  addPart(armR, UNIT_BOX, handMat, 0, -0.52, -0.24, 0.16, 0.16, 0.16);
  if (isKnight) {
    addPart(armR, UNIT_BOX, MAT_STEEL, 0.02, -0.46, -0.78, 0.07, 0.11, 1.28);
    addPart(armR, UNIT_BOX, MAT_BRASS, 0.02, -0.46, -0.24, 0.30, 0.08, 0.08);
  } else if (isGuard) {
    addPart(armR, UNIT_CYL, MAT_WOOD_D, 0.02, -0.18, -0.32, 0.05, 2.35, 0.05, -0.16, 0, 0);
    addPart(armR, UNIT_BOX, MAT_STEEL,  0.02,  0.84, -0.48, 0.08, 0.52, 0.30);
  } else {
    addPart(armR, UNIT_CYL, MAT_WOOD_D, 0.02, -0.38, -0.42, 0.055, 1.45, 0.055, -0.42, 0, 0);
  }
  body.add(armL, armR);

  addBakedCached(body, `npc_upper_v2_${npc.role}`, (st) => {
    addPart(st, UNIT_BOX, torsoCol, 0, 1.38, 0, 0.72, 0.92, 0.44);
    if (isKnight) {
      addPart(st, UNIT_BOX, "#b91c1c", 0, 1.36, -0.23, 0.42, 0.86, 0.06);
      addPart(st, UNIT_BOX, "#991b1b", 0, 1.25, 0.26, 0.66, 1.15, 0.08);
      addPart(st, UNIT_SPH, MAT_STEEL, -0.46, 1.74, 0, 0.24, 0.24, 0.24);
      addPart(st, UNIT_SPH, MAT_STEEL,  0.46, 1.74, 0, 0.24, 0.24, 0.24);
    } else if (isGuard) {
      addPart(st, UNIT_BOX, MAT_IRON, 0, 1.42, 0, 0.76, 0.64, 0.48);
    } else {
      addPart(st, UNIT_BOX, "#5c3d24", 0, 1.10, 0, 0.74, 0.16, 0.48);
    }

    const head = new THREE.Group(); head.position.set(0, 2.08, 0);
    if (isKnight) {
      addPart(head, UNIT_BOX, MAT_STEEL, 0, 0.04, 0, 0.52, 0.54, 0.52);
      addPart(head, UNIT_BOX, MAT_DARK,  0, 0.06, -0.27, 0.36, 0.09, 0.04);
      addPart(head, UNIT_BOX, "#dc2626", 0, 0.40, 0.06, 0.14, 0.28, 0.48);
    } else if (isGuard) {
      addPart(head, UNIT_BOX, MAT_SKIN, 0, 0, 0, 0.46, 0.46, 0.46);
      addPart(head, UNIT_CONE, MAT_IRON, 0, 0.32, 0, 0.38, 0.34, 0.38);
    } else {
      addPart(head, UNIT_BOX, MAT_SKIN, 0, 0, 0, 0.46, 0.46, 0.46);
      addPart(head, UNIT_CYL, "#44403c", 0, 0.24, 0, 0.34, 0.22, 0.34);
    }
    st.add(head);
  });

  const tagCol = isKnight ? "#ef4444" : isGuard ? "#f97316" : "#fbbf24";
  const tag = makeNameTag(`${npc.name} (${npc.hp}/${npc.maxHp})`, tagCol, 4.8, 0.95);
  tag.position.set(0, 2.95, 0);
  root.add(tag);

  root.traverse((o) => {
    if (o.isMesh) {
      o.userData.npcId = npc.id;
      o.userData.npcName = npc.name;
    }
  });
  return { root, body, legL, legR, armL, armR, tag, tagCol };
}

// ==================== 3RD-PERSON OUTLAW PLAYER RIG (WITH VISIBLE ARMS & 3D TOOLS) ====================
function buildOutlawRig(name, playerId) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const legL = new THREE.Group(); legL.position.set(-0.28, 0.9, 0);
  addPart(legL, UNIT_BOX, MAT_DARK, 0, -0.45, 0, 0.26, 0.9, 0.26);
  const legR = new THREE.Group(); legR.position.set(0.28, 0.9, 0);
  addPart(legR, UNIT_BOX, MAT_DARK, 0, -0.45, 0, 0.26, 0.9, 0.26);
  body.add(legL, legR);

  // Visible Left & Right Arms (hidden when carrying two-handed Bertha/Supply Crate)
  const armL = new THREE.Group(); armL.position.set(-0.46, 1.68, 0);
  addPart(armL, UNIT_BOX, MAT_SLEEVE, 0, -0.26, -0.06, 0.20, 0.56, 0.20, 0.20, 0, 0);
  addPart(armL, UNIT_BOX, MAT_SKIN,   0, -0.54, -0.12, 0.16, 0.16, 0.16);

  const armR = new THREE.Group(); armR.position.set(0.46, 1.68, 0);
  addPart(armR, UNIT_BOX, MAT_SLEEVE, 0, -0.22, -0.18, 0.20, 0.56, 0.20, 0.72, 0, 0);
  addPart(armR, UNIT_BOX, MAT_SKIN,   0, -0.42, -0.36, 0.16, 0.16, 0.16);

  // Swappable 3D held weapons/tools in right hand
  const handSlot = new THREE.Group();
  handSlot.position.set(-0.04, -0.42, -0.44);
  const toolMeshes = {};
  for (const tk of ["sniper", "pistol", "wrench", "binoculars"]) {
    const tm = buildHeldTool3D(tk);
    if (tk === "sniper") tm.position.set(-0.06, 0.04, -0.12);
    else if (tk === "pistol") tm.position.set(0, 0.04, -0.04);
    else if (tk === "wrench") { tm.position.set(0, -0.06, -0.02); tm.rotation.set(0.35, 0, 0); }
    else if (tk === "binoculars") tm.position.set(-0.18, 0.16, -0.08);
    tm.visible = tk === "sniper";
    handSlot.add(tm);
    toolMeshes[tk] = tm;
  }
  armR.add(handSlot);
  body.add(armL, armR);

  addBakedCached(body, "outlaw_upper", (st) => {
    addPart(st, UNIT_BOX, "#d6c7b2", 0, 1.38, 0, 0.68, 0.88, 0.42);
    addPart(st, UNIT_BOX, MAT_SLEEVE, -0.26, 1.25, 0, 0.24, 1.1, 0.46);
    addPart(st, UNIT_BOX, MAT_SLEEVE,  0.26, 1.25, 0, 0.24, 1.1, 0.46);
    const head = new THREE.Group(); head.position.set(0, 2.08, 0);
    addPart(head, UNIT_BOX, MAT_SKIN, 0, 0, 0, 0.50, 0.50, 0.50);
    addPart(head, UNIT_CYL, "#1c1917", 0, 0.30, 0, 0.65, 0.08, 0.65);
    addPart(head, UNIT_CYL, "#292524", 0, 0.48, 0, 0.36, 0.30, 0.36);
    st.add(head);
  });

  // Two-handed Bertha-X carry pose
  const carryGroup = new THREE.Group();
  carryGroup.position.set(0, 1.16, -0.78);
  addBakedCached(carryGroup, "outlaw_carry_bertha_v2", (st) => {
    addPart(st, UNIT_BOX, MAT_SLEEVE, -0.44, 0.20, 0.42, 0.20, 0.20, 0.78);
    addPart(st, UNIT_BOX, MAT_SLEEVE,  0.44, 0.20, 0.42, 0.20, 0.20, 0.78);
    addPart(st, UNIT_BOX, MAT_SKIN,   -0.44, 0.20, 0.02, 0.16, 0.16, 0.16);
    addPart(st, UNIT_BOX, MAT_SKIN,    0.44, 0.20, 0.02, 0.16, 0.16, 0.16);
    const carryBertha = new THREE.Group();
    carryBertha.scale.setScalar(0.36);
    carryBertha.position.set(0, -0.18, -0.10);
    buildBerthaXAssembly(carryBertha, 0.14);
    st.add(carryBertha);
  });
  carryGroup.visible = false;
  body.add(carryGroup);

  // Two-handed Supply Crate carry pose
  const carrySupplyGroup = new THREE.Group();
  carrySupplyGroup.position.set(0, 1.18, -0.68);
  addBakedCached(carrySupplyGroup, "outlaw_carry_supply_arms_v2", (st) => {
    addPart(st, UNIT_BOX, MAT_SLEEVE, -0.44, 0.14, 0.32, 0.18, 0.18, 0.68);
    addPart(st, UNIT_BOX, MAT_SLEEVE,  0.44, 0.14, 0.32, 0.18, 0.18, 0.68);
    addPart(st, UNIT_BOX, MAT_SKIN,   -0.44, 0.14, -0.02, 0.15, 0.15, 0.15);
    addPart(st, UNIT_BOX, MAT_SKIN,    0.44, 0.14, -0.02, 0.15, 0.15, 0.15);
  });
  const carryCrate = buildSupplyCrateMesh(true);
  carryCrate.scale.setScalar(0.84);
  carryCrate.position.set(0, -0.16, -0.02);
  carrySupplyGroup.add(carryCrate);
  carrySupplyGroup.visible = false;
  body.add(carrySupplyGroup);

  const tag = makeNameTag(name || "Outlaw", "#facc15");
  tag.position.set(0, 2.85, 0);
  root.add(tag);

  root.traverse((o) => { if (o.isMesh) o.userData.playerId = playerId; });
  return { root, body, legL, legR, armL, armR, toolMeshes, carryGroup, carrySupplyGroup, tag };
}

// ==================== CACHED BIOME MATERIAL PALETTES ====================
const BIOME_MATS_CACHE = new Map();
function getBiomeMaterials(biome) {
  const bId = biome?.id || "desert";
  if (BIOME_MATS_CACHE.has(bId)) return BIOME_MATS_CACHE.get(bId);
  const isSnow = bId === "snow";
  const isGrass = bId === "grassland";

  const mats = {
    groundTex: isSnow ? TEX_SNOW : isGrass ? TEX_GRASS : TEX_SAND,
    rockMat: new THREE.MeshLambertMaterial({
      map: TEX_ROCK, color: biome?.cliffCol || "#a3704d", flatShading: true
    }),
    stoneMat: new THREE.MeshLambertMaterial({
      map: TEX_STONE, color: biome?.stoneCol || "#b89674"
    }),
    wallMat: new THREE.MeshLambertMaterial({
      map: bId === "desert" ? TEX_ADOBE : TEX_STONE,
      color: isSnow ? "#cad8e6" : isGrass ? "#b8b4aa" : "#e8cfa8"
    }),
    plasterMat: new THREE.MeshLambertMaterial({
      map: TEX_PLASTER,
      color: isSnow ? "#dbe6f0" : isGrass ? "#ede3cf" : "#e6c79c"
    }),
    roofMat: new THREE.MeshLambertMaterial({
      map: TEX_WOOD, color: biome?.roofCol || "#784c30"
    }),
    roadCobbleMat: new THREE.MeshLambertMaterial({
      map: TEX_COBBLE, color: isSnow ? "#a8bacb" : isGrass ? "#948d82" : "#bfa07a"
    }),
    roadDirtMat: new THREE.MeshLambertMaterial({
      color: biome?.roadCol || "#8c653e"
    }),
    isSnow
  };
  BIOME_MATS_CACHE.set(bId, mats);
  return mats;
}

// ==================== FURNISHED OPEN-INTERIOR BUILDING BUILDER ====================
function buildFurnishedWorldBuilding(b, bMats) {
  const exterior = new THREE.Group();
  exterior.position.set(b.x, b.y, b.z);
  exterior.rotation.y = b.rotY || 0;

  const interior = new THREE.Group();
  interior.position.set(b.x, b.y, b.z);
  interior.rotation.y = b.rotY || 0;

  const w = b.w, d = b.d, h = b.h;
  const hw = w * 0.5, hd = d * 0.5;
  const wt = 0.36;
  const doorW = b.doorW || 2.6;
  const doorH = Math.min(h - 0.9, b.kind === "castle_keep" ? 4.4 : 3.2);

  addPart(exterior, UNIT_BOX, bMats.stoneMat, 0, -1.75, 0, w + 0.55, 3.65, d + 0.55);
  const floorMat = (b.kind === "castle_keep" || b.kind === "tower") ? bMats.stoneMat : MAT_WOOD_D;
  addPart(exterior, UNIT_BOX, floorMat, 0, 0.06, 0, w - 0.15, 0.14, d - 0.15);

  const extMat = (b.kind === "kingdom_house" || b.kind === "kingdom_tavern")
    ? bMats.plasterMat
    : (b.kind === "castle_keep" || b.kind === "tower") ? bMats.stoneMat : bMats.wallMat;

  addPart(exterior, UNIT_BOX, extMat, 0, h * 0.5, -hd, w, h, wt);
  addPart(exterior, UNIT_BOX, extMat, -hw, h * 0.5, 0, wt, h, d);
  addPart(exterior, UNIT_BOX, extMat,  hw, h * 0.5, 0, wt, h, d);

  const sideW = Math.max(0.4, (w - doorW) * 0.5);
  addPart(exterior, UNIT_BOX, extMat, -(doorW * 0.5 + sideW * 0.5), h * 0.5, hd, sideW, h, wt);
  addPart(exterior, UNIT_BOX, extMat,  (doorW * 0.5 + sideW * 0.5), h * 0.5, hd, sideW, h, wt);
  const lintelH = Math.max(0.5, h - doorH);
  addPart(exterior, UNIT_BOX, extMat, 0, doorH + lintelH * 0.5, hd, doorW + 0.12, lintelH, wt);

  addPart(exterior, UNIT_BOX, MAT_WOOD_D, -doorW * 0.5, doorH * 0.5, hd + 0.06, 0.22, doorH, 0.44);
  addPart(exterior, UNIT_BOX, MAT_WOOD_D,  doorW * 0.5, doorH * 0.5, hd + 0.06, 0.22, doorH, 0.44);
  addPart(exterior, UNIT_BOX, MAT_WOOD_D, 0, doorH + 0.10, hd + 0.08, doorW + 0.45, 0.24, 0.48);
  addPart(exterior, UNIT_BOX, MAT_GLOW, 0, doorH + 0.42, hd + 0.34, 0.36, 0.36, 0.24);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPart(exterior, UNIT_BOX, b.inKingdom ? bMats.stoneMat : MAT_WOOD_D, sx * hw, h * 0.5, sz * hd, 0.55, h + 0.1, 0.55);
    }
    if (sideW >= 2.2) {
      addPart(exterior, UNIT_BOX, MAT_GLASS, sx * (doorW * 0.5 + sideW * 0.5), 2.35, hd + 0.04, Math.min(1.5, sideW * 0.55), 1.35, 0.42);
    }
  }

  if (b.kind === "castle_keep") {
    addPart(exterior, UNIT_BOX, bMats.stoneMat, 0, h + 0.35, 0, w + 0.8, 0.7, d + 0.8);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addPart(exterior, UNIT_CYL, bMats.stoneMat, sx * (hw + 0.3), h * 0.5 + 2.4, sz * (hd + 0.3), 2.3, h + 5.2, 2.3);
        addPart(exterior, UNIT_CONE, bMats.roofMat, sx * (hw + 0.3), h + 7.2, sz * (hd + 0.3), 2.9, 4.4, 2.9);
      }
      addPart(exterior, UNIT_BOX, MAT_BANNER, sx * 4.2, h * 0.62, hd + 0.30, 1.5, 5.2, 0.12);
    }
    for (let mx = -hw + 1.2; mx <= hw - 1.2; mx += 2.6) {
      addPart(exterior, UNIT_BOX, bMats.stoneMat, mx, h + 1.35,  hd + 0.15, 1.2, 1.4, 0.65);
      addPart(exterior, UNIT_BOX, bMats.stoneMat, mx, h + 1.35, -hd - 0.15, 1.2, 1.4, 0.65);
    }
    if (bMats.isSnow) addPart(exterior, UNIT_BOX, MAT_SNOW_CAP, 0, h + 0.78, 0, w + 0.6, 0.24, d + 0.6);
  } else if (b.kind === "kingdom_house" || b.kind === "kingdom_tavern") {
    addPart(exterior, UNIT_BOX, MAT_WOOD_D, 0, h + 0.15, 0, w + 0.7, 0.36, d + 0.7);
    const roofH = 3.2;
    const slope = Math.atan2(roofH, hd + 0.5);
    const slopeLen = Math.hypot(hd + 0.6, roofH);
    addPart(exterior, UNIT_BOX, bMats.roofMat, 0, h + roofH * 0.5,  hd * 0.5, w + 0.85, 0.35, slopeLen,  slope, 0, 0);
    addPart(exterior, UNIT_BOX, bMats.roofMat, 0, h + roofH * 0.5, -hd * 0.5, w + 0.85, 0.35, slopeLen, -slope, 0, 0);
    addPart(exterior, UNIT_BOX, bMats.stoneMat, hw * 0.55, h + 2.4, -hd * 0.45, 1.15, 3.6, 1.15);
    if (b.kind === "kingdom_tavern") {
      addPart(exterior, UNIT_BOX, MAT_IRON, 2.2, doorH + 0.6, hd + 0.9, 0.12, 0.12, 1.6);
      addPart(exterior, UNIT_BOX, MAT_WOOD, 2.2, doorH + 0.0, hd + 1.35, 0.10, 0.95, 1.15);
    }
    if (bMats.isSnow) addPart(exterior, UNIT_BOX, MAT_SNOW_CAP, 0, h + roofH + 0.15, 0, w + 0.8, 0.32, 1.2);
  } else if (b.kind === "tower") {
    addPart(exterior, UNIT_BOX, MAT_WOOD, 0, h + 0.4, 0, w + 1.1, 0.8, d + 1.1);
    addPart(exterior, UNIT_CYL, MAT_BRASS, 0, h + 2.4, 0, 1.3, 3.2, 1.3);
    if (bMats.isSnow) addPart(exterior, UNIT_BOX, MAT_SNOW_CAP, 0, h + 0.92, 0, w + 0.9, 0.28, d + 0.9);
  } else if (b.kind === "workshop") {
    addPart(exterior, UNIT_BOX, MAT_IRON, 0, h + 0.35, 0, w + 0.8, 0.75, d + 0.8);
    addPart(exterior, UNIT_CYL, MAT_DARK, hw * 0.55, h + 3.0, -hd * 0.35, 0.85, 5.4, 0.85);
    if (bMats.isSnow) addPart(exterior, UNIT_BOX, MAT_SNOW_CAP, 0, h + 0.82, 0, w + 0.7, 0.25, d + 0.7);
  } else {
    addPart(exterior, UNIT_BOX, bMats.roofMat, 0, h + 0.35, 0, w + 0.8, 0.75, d + 0.8);
    if (bMats.isSnow) addPart(exterior, UNIT_BOX, MAT_SNOW_CAP, 0, h + 0.82, 0, w + 0.7, 0.25, d + 0.7);
  }

  if (b.kind === "castle_keep") {
    addPart(interior, UNIT_BOX, MAT_BANNER, 0, 0.16, 1.2, 3.4, 0.06, d - 4.0);
    addPart(interior, UNIT_BOX, bMats.stoneMat, 0, 0.45, -hd + 3.0, 5.5, 0.65, 3.4);
    addPart(interior, UNIT_BOX, MAT_BRASS, 0, 1.85, -hd + 2.5, 1.7, 2.5, 1.4);
    addPart(interior, UNIT_BOX, MAT_FABRIC, 0, 1.45, -hd + 2.75, 1.3, 1.4, 1.0);
    for (const sx of [-1, 1]) {
      addPart(interior, UNIT_BOX, MAT_WOOD, sx * (hw - 3.0), 0.92, 1.5, 1.7, 0.18, 5.2);
      addPart(interior, UNIT_BOX, MAT_WOOD_D, sx * (hw - 3.0), 0.46, -0.6, 0.22, 0.85, 0.22);
      addPart(interior, UNIT_BOX, MAT_WOOD_D, sx * (hw - 3.0), 0.46,  3.6, 0.22, 0.85, 0.22);
      addPart(interior, UNIT_CYL, bMats.stoneMat, sx * 5.2, h * 0.5, -2.5, 0.65, h, 0.65);
      addPart(interior, UNIT_CYL, bMats.stoneMat, sx * 5.2, h * 0.5,  3.5, 0.65, h, 0.65);
    }
  } else if (b.kind === "kingdom_tavern") {
    addPart(interior, UNIT_BOX, MAT_WOOD_D, -hw + 2.1, 0.62, -hd + 1.8, 3.4, 1.08, 0.85);
    addPart(interior, UNIT_BOX, MAT_WOOD,   -hw + 2.1, 1.20, -hd + 1.8, 3.6, 0.14, 1.05);
    addPart(interior, UNIT_CYL, MAT_WOOD,    hw - 1.4, 0.68, -hd + 1.4, 0.52, 1.15, 0.52);
    addPart(interior, UNIT_CYL, MAT_WOOD,    hw - 2.6, 0.68, -hd + 1.4, 0.52, 1.15, 0.52);
    addPart(interior, UNIT_BOX, MAT_WOOD,    hw - 1.9, 0.85,  1.2, 1.5, 0.14, 1.5);
    addPart(interior, UNIT_BOX, MAT_WOOD_D,  hw - 1.9, 0.42,  1.2, 0.24, 0.82, 0.24);
  } else if (b.kind === "workshop") {
    addPart(interior, UNIT_BOX, MAT_WOOD,   -hw + 1.4, 0.96, -1.0, 1.2, 0.16, 4.2);
    addPart(interior, UNIT_BOX, MAT_WOOD_D, -hw + 1.4, 0.48, -2.8, 0.24, 0.92, 0.24);
    addPart(interior, UNIT_BOX, MAT_WOOD_D, -hw + 1.4, 0.48,  0.8, 0.24, 0.92, 0.24);
    addPart(interior, UNIT_BOX, MAT_DARK,    hw - 1.8, 1.2, -hd + 1.5, 2.2, 2.3, 1.8);
    addPart(interior, UNIT_BOX, MAT_GLOW,    hw - 1.8, 0.9, -hd + 2.42, 1.1, 0.85, 0.12);
    addPart(interior, UNIT_BOX, MAT_IRON,    hw - 2.4, 0.55, 1.4, 1.1, 0.72, 0.55);
  } else {
    addPart(interior, UNIT_BOX, MAT_WOOD_D, -hw + 1.45, 0.35, -hd + 1.75, 1.35, 0.26, 2.25);
    addPart(interior, UNIT_BOX, MAT_FABRIC, -hw + 1.45, 0.54, -hd + 1.95, 1.24, 0.20, 1.65);
    addPart(interior, UNIT_BOX, MAT_PILLOW, -hw + 1.45, 0.58, -hd + 1.05, 0.95, 0.16, 0.42);
    addPart(interior, UNIT_BOX, MAT_WOOD,    hw - 1.45, 0.86, -0.8, 1.35, 0.14, 1.85);
    addPart(interior, UNIT_BOX, MAT_WOOD_D,  hw - 1.45, 0.42, -1.5, 0.18, 0.82, 0.18);
    addPart(interior, UNIT_BOX, MAT_WOOD_D,  hw - 1.45, 0.42, -0.1, 0.18, 0.82, 0.18);
    addPart(interior, UNIT_BOX, MAT_WOOD_D,  hw - 2.45, 0.48, -0.8, 0.52, 0.48, 0.52);
    addPart(interior, UNIT_BOX, MAT_WOOD_D,  hw - 1.35, 1.15, -hd + 0.65, 1.8, 2.1, 0.52);
    addPart(interior, UNIT_CYL, MAT_WOOD,   -hw + 1.15, 0.62,  hd - 1.45, 0.46, 1.05, 0.46);
  }

  return { exterior, interior };
}

// ==================== HIGH CLIFF CASTLE KINGDOM WALLS, GATE & EXACT RAMP ====================
function buildCliffKingdomStructure(k, bMats, worldSeed) {
  const kg = new THREE.Group();
  const topY = k.topY;
  const wallR = k.wallR;
  const segCount = 34;

  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2;
    let angDiff = a - k.rampAngle;
    while (angDiff > Math.PI) angDiff -= Math.PI * 2;
    while (angDiff < -Math.PI) angDiff += Math.PI * 2;
    if (Math.abs(angDiff) < 0.21) continue;

    const wx = k.cx + Math.cos(a) * wallR;
    const wz = k.cz + Math.sin(a) * wallR;
    const segLen = (2 * Math.PI * wallR) / segCount + 0.85;
    const rotY = Math.PI * 0.5 - a;

    const seg = new THREE.Group();
    seg.position.set(wx, topY, wz);
    seg.rotation.y = rotY;
    addPart(seg, UNIT_BOX, bMats.stoneMat, 0, -2.0, 0, segLen, 16.5, 2.6);
    addPart(seg, UNIT_BOX, bMats.stoneMat, -segLen * 0.28, 7.1, 0.65, 1.4, 1.6, 0.9);
    addPart(seg, UNIT_BOX, bMats.stoneMat,  segLen * 0.28, 7.1, 0.65, 1.4, 1.6, 0.9);
    if (bMats.isSnow) addPart(seg, UNIT_BOX, MAT_SNOW_CAP, 0, 6.4, 0, segLen, 0.25, 2.7);
    kg.add(seg);

    if (i % 6 === 0) {
      const tw = new THREE.Group();
      tw.position.set(wx, topY, wz);
      addPart(tw, UNIT_CYL, bMats.stoneMat, 0, 2.5, 0, 3.6, 22.0, 3.6);
      addPart(tw, UNIT_CONE, bMats.roofMat, 0, 15.6, 0, 4.3, 5.2, 4.3);
      addPart(tw, UNIT_BOX, MAT_BANNER, 0, 19.2, 0, 0.14, 2.2, 1.8);
      kg.add(tw);
    }
  }

  const gateGroup = new THREE.Group();
  const gx = k.cx + Math.cos(k.rampAngle) * wallR;
  const gz = k.cz + Math.sin(k.rampAngle) * wallR;
  gateGroup.position.set(gx, topY, gz);
  gateGroup.rotation.y = Math.PI * 0.5 - k.rampAngle;

  for (const sx of [-1, 1]) {
    addPart(gateGroup, UNIT_CYL, bMats.stoneMat, sx * 12.2, 3.5, 0, 4.2, 24.0, 4.2);
    addPart(gateGroup, UNIT_CONE, bMats.roofMat, sx * 12.2, 18.0, 0, 5.0, 5.6, 5.0);
    addPart(gateGroup, UNIT_BOX, MAT_BANNER, sx * 12.2, 9.2, 4.3, 1.8, 5.2, 0.14);
    addPart(gateGroup, UNIT_SPH, MAT_GLOW, sx * 8.4, 5.2, 2.2, 0.55, 0.55, 0.55);
  }
  addPart(gateGroup, UNIT_BOX, bMats.stoneMat, 0, 9.8, 0, 21.0, 3.4, 3.8);
  addPart(gateGroup, UNIT_BOX, MAT_IRON, 0, 7.8, 0, 15.0, 1.1, 0.45);
  for (let mx = -8; mx <= 8; mx += 3.2) {
    addPart(gateGroup, UNIT_BOX, bMats.stoneMat, mx, 12.2, 1.2, 1.5, 1.5, 0.9);
  }
  kg.add(gateGroup);

  const dirX = Math.cos(k.rampAngle), dirZ = Math.sin(k.rampAngle);
  const rStart = k.rampStartR, rEnd = k.rampEndR;
  const rMid = (rStart + rEnd) * 0.5;
  const rLen = (rEnd - rStart) + 3.0;
  const yStart = getDesertHeight(k.cx + dirX * rStart, k.cz + dirZ * rStart, worldSeed);
  const yEnd   = getDesertHeight(k.cx + dirX * rEnd,   k.cz + dirZ * rEnd,   worldSeed);
  const yMid   = (yStart + yEnd) * 0.5;
  const slopeLen = Math.hypot(rLen, yEnd - yStart);
  const pitch = Math.atan2(yEnd - yStart, rEnd - rStart);

  const rampGroup = new THREE.Group();
  rampGroup.position.set(k.cx + dirX * rMid, yMid, k.cz + dirZ * rMid);
  rampGroup.rotation.y = Math.PI * 0.5 - k.rampAngle;

  addPart(rampGroup, UNIT_BOX, bMats.stoneMat,      0, -1.65, 0, k.rampHalfW * 1.82, 3.2, slopeLen, -pitch, 0, 0);
  addPart(rampGroup, UNIT_BOX, bMats.roadCobbleMat, 0,  0.04, 0, k.rampHalfW * 1.72, 0.22, slopeLen, -pitch, 0, 0);
  for (const side of [-1, 1]) {
    addPart(rampGroup, UNIT_BOX, bMats.stoneMat, side * (k.rampHalfW * 0.88), 0.72, 0, 1.25, 2.2, slopeLen, -pitch, 0, 0);
  }
  kg.add(rampGroup);

  const kLbl = makeNameTag(`CASTLE KINGDOM: ${(k.name || "CITADEL").toUpperCase()}`, "#ef4444", 19, 3.0);
  kLbl.position.set(k.cx, topY + 32, k.cz);
  kg.add(kLbl);

  return kg;
}

function buildDecorativeCrane(cr) {
  const g = new THREE.Group();
  g.position.set(cr.x, cr.y, cr.z);
  g.rotation.y = cr.rotY || 0;
  addPart(g, UNIT_BOX, MAT_WOOD_D, 0, 0.45, 0, 3.6, 0.9, 3.6);
  addPart(g, UNIT_CYL, MAT_IRON, 0, 4.2, 0, 0.48, 7.6, 0.48);
  addPart(g, UNIT_BOX, MAT_WOOD_D, 0, 4.8, -1.6, 1.8, 1.4, 2.2);
  addPart(g, UNIT_BOX, MAT_WOOD, 0, 7.8, 3.8, 0.52, 0.52, 11.2, -0.32, 0, 0);
  addPart(g, UNIT_CYL, MAT_IRON, 0, 6.2, 2.2, 0.16, 4.8, 0.16, 0.75, 0, 0);
  addPart(g, UNIT_CYL, MAT_ROPE, 0, 4.5, 8.6, 0.08, 9.8, 0.08);
  addPart(g, UNIT_BOX, MAT_WOOD, 0, -0.8, 8.6, 2.2, 1.8, 2.2);
  addPart(g, UNIT_BOX, MAT_BRASS, 0, -0.8, 8.6, 2.32, 0.22, 2.32);
  return g;
}

function buildRedWhiteIronTower(rt) {
  const g = new THREE.Group();
  g.position.set(rt.x, rt.y, rt.z);
  g.rotation.y = rt.rotY || 0;
  addPart(g, UNIT_BOX, MAT_IRON, 0, -0.4, 0, 6.2, 2.4, 6.2);

  const buildSection = (parent, baseY, hSeg, rBot, rTop, isRed) => {
    const mat = isRed ? MAT_TOWER_RED : MAT_TOWER_WHT;
    const midY = baseY + hSeg * 0.5;
    const rMid = (rBot + rTop) * 0.5;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addPart(parent, UNIT_CYL, mat, sx * rMid, midY, sz * rMid, 0.22, hSeg + 0.2, 0.22);
    }
    addPart(parent, UNIT_BOX, mat, 0, baseY + hSeg,  rTop, rTop * 2, 0.22, 0.22);
    addPart(parent, UNIT_BOX, mat, 0, baseY + hSeg, -rTop, rTop * 2, 0.22, 0.22);
    addPart(parent, UNIT_BOX, mat,  rTop, baseY + hSeg, 0, 0.22, 0.22, rTop * 2);
    addPart(parent, UNIT_BOX, mat, -rTop, baseY + hSeg, 0, 0.22, 0.22, rTop * 2);
    const diag = Math.hypot(rMid * 2, hSeg);
    const ang = Math.atan2(rMid * 2, hSeg);
    addPart(parent, UNIT_BOX, mat, 0, midY,  rMid, 0.14, diag, 0.14, 0, 0,  ang);
    addPart(parent, UNIT_BOX, mat, 0, midY, -rMid, 0.14, diag, 0.14, 0, 0, -ang);
    addPart(parent, UNIT_BOX, mat,  rMid, midY, 0, 0.14, diag, 0.14,  ang, 0, 0);
    addPart(parent, UNIT_BOX, mat, -rMid, midY, 0, 0.14, diag, 0.14, -ang, 0, 0);
  };

  const totalH = rt.height || 38;
  const segCount = rt.broken ? 4 : 7;
  const segH = (rt.broken ? 20 : totalH) / segCount;

  for (let i = 0; i < segCount; i++) {
    const rBot = 2.6 * (1 - (i / 8) * 0.62);
    const rTop = 2.6 * (1 - ((i + 1) / 8) * 0.62);
    buildSection(g, 0.6 + i * segH, segH, rBot, rTop, i % 2 === 0);
  }

  if (!rt.broken) {
    const topY = 0.6 + segCount * segH;
    addPart(g, UNIT_CYL, MAT_TOWER_WHT, 0, topY + 2.8, 0, 0.16, 5.6, 0.16);
    addPart(g, UNIT_SPH, MAT_TOWER_BEAC, 0, topY + 5.9, 0, 0.45, 0.45, 0.45);
  } else {
    const fallen = new THREE.Group();
    fallen.position.set(5.5, 1.3, 3.0);
    fallen.rotation.set(0.12, 0.6, Math.PI * 0.46);
    for (let i = 0; i < 3; i++) {
      const rBot = 1.6 * (1 - i * 0.2);
      const rTop = 1.6 * (1 - (i + 1) * 0.2);
      buildSection(fallen, i * 4.8, 4.8, rBot, rTop, (i + 1) % 2 === 0);
    }
    addPart(fallen, UNIT_CYL, MAT_TOWER_RED, 0, 16.5, 0, 0.14, 4.2, 0.14);
    g.add(fallen);
  }

  return g;
}

// ==================== WIND SHELTER / ENCLOSURE DETECTOR ====================
function rayHitsBox2D(ox, oz, dx, dz, maxD, b) {
  let tmin = 0, tmax = maxD;
  if (Math.abs(dx) < 1e-6) {
    if (ox < b.minX || ox > b.maxX) return false;
  } else {
    let t1 = (b.minX - ox) / dx, t2 = (b.maxX - ox) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }
  if (Math.abs(dz) < 1e-6) {
    if (oz < b.minZ || oz > b.maxZ) return false;
  } else {
    let t1 = (b.minZ - oz) / dz, t2 = (b.maxZ - oz) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }
  return tmin >= 0 && tmin <= maxD;
}

function computeWalkerCabinShelter(wk, lx, ly, lz, liveHps, liveDoors) {
  if (!wk || wk.destroyed) return 0;
  const headY = ly + 1.65;
  const ts = ODNR_CONFIG.deckTileSize;
  let hasRoof = false;

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirBlock = [0, 0, 0, 0];

  for (const entry of wk.moduleGroups.values()) {
    const spec = entry.spec;
    const mod = entry.mod;
    const curHp = liveHps ? (liveHps[mod.uid] ?? spec.hp) : spec.hp;
    if (curHp <= 0) continue;

    const b = entry.localBox;
    if (!b) continue;

    if (spec.category === "roof" || spec.category === "panel") {
      if (
        b.maxY >= ly + 2.2 && b.minY <= ly + 4.4 &&
        lx >= b.minX - 0.35 && lx <= b.maxX + 0.35 &&
        lz >= b.minZ - 0.35 && lz <= b.maxZ + 0.35
      ) {
        hasRoof = true;
      }
      continue;
    }

    if (spec.category === "wall" || spec.category === "door") {
      if (headY < b.minY - 0.2 || headY > b.maxY + 0.35) continue;
      const isOpenDoor = spec.category === "door" && Boolean(liveDoors && liveDoors[mod.uid]);
      const strength = isOpenDoor ? 0.38 : 1.0;

      for (let d = 0; d < 4; d++) {
        if (dirBlock[d] >= strength) continue;
        if (rayHitsBox2D(lx, lz, dirs[d][0], dirs[d][1], ts * 2.1, b)) {
          dirBlock[d] = strength;
        }
      }
    }
  }

  const wallSum = dirBlock[0] + dirBlock[1] + dirBlock[2] + dirBlock[3];
  if (hasRoof) {
    return Math.min(0.94, 0.26 + (wallSum / 4) * 0.68);
  }
  return Math.min(0.62, (wallSum / 4) * 0.58);
}

// ==================== 3D MINIATURE ITEM PREVIEW RENDERER ====================
export function createItemPreview3D(previewCanvas) {
  const renderer = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(previewCanvas.width || 212, previewCanvas.height || 142, false);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#14532d");
  const camera = new THREE.PerspectiveCamera(42, (previewCanvas.width || 212) / (previewCanvas.height || 142), 0.1, 50);
  camera.position.set(2.4, 1.75, 2.8);
  camera.lookAt(0, 0.3, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x3b2a1e, 1.4));
  const dir = new THREE.DirectionalLight(0xfff4d6, 1.3);
  dir.position.set(4, 6, 5);
  scene.add(dir);

  const holder = new THREE.Group();
  scene.add(holder);
  let active = false;
  let previewMiniBotAnim = null;

  function setItem(itemId) {
    while (holder.children.length > 0) holder.remove(holder.children[0]);
    previewMiniBotAnim = null;
    const def = ITEMS[itemId];
    if (!def) { active = false; return; }
    active = true;

    const rInfo = RARITIES[def.rarity] || RARITIES.common;
    scene.background.set(rInfo.bg || "#14532d");
    const accentMat = getRarityGlowMat(def.rarity);

    if (def.kind === "currency") {
      // Stacked bundles of Dirty Money (Chromium band)
      addPart(holder, UNIT_BOX, MAT_MONEY_GREEN, -0.22, 0.14,  0.10, 1.15, 0.26, 0.56, 0,  0.14, 0);
      addPart(holder, UNIT_BOX, MAT_CHROMIUM,    -0.22, 0.14,  0.10, 0.26, 0.28, 0.59, 0,  0.14, 0);
      addPart(holder, UNIT_BOX, MAT_MONEY_GREEN,  0.18, 0.42, -0.06, 1.15, 0.26, 0.56, 0, -0.22, 0);
      addPart(holder, UNIT_BOX, MAT_CHROMIUM,     0.18, 0.42, -0.06, 0.26, 0.28, 0.59, 0, -0.22, 0);
      addPart(holder, UNIT_BOX, MAT_MONEY_GREEN,  0.00, 0.70,  0.02, 1.15, 0.24, 0.56, 0,  0.05, 0);
      addPart(holder, UNIT_BOX, MAT_CHROMIUM,     0.00, 0.70,  0.02, 0.26, 0.26, 0.59, 0,  0.05, 0);
    } else if (def.kind === "supply_crate") {
      const miniCrate = buildSupplyCrateMesh(true);
      miniCrate.scale.setScalar(1.38);
      miniCrate.position.y = -0.10;
      holder.add(miniCrate);
    } else if (def.kind === "scrap") {
      const baseMat = def.scrapKey === "wood"
        ? MAT_WOOD
        : def.scrapKey === "brass"
          ? MAT_BRASS
          : def.scrapKey === "tank_steel"
            ? MAT_TANK
            : def.scrapKey === "tungsten"
              ? MAT_RAW_IRON
              : MAT_STEEL;
      addPart(holder, UNIT_BOX, baseMat, 0, 0.25, 0, 1.25, 0.42, 0.72);
      addPart(holder, UNIT_CYL, accentMat, 0.32, 0.62, 0.1, 0.38, 0.20, 0.38);
      addPart(holder, UNIT_TOR, def.scrapKey === "tank_steel" || def.scrapKey === "tungsten" ? MAT_TANK_TRIM : MAT_BRASS, -0.35, 0.56, -0.1, 0.34, 0.34, 0.34, Math.PI * 0.5, 0, 0);
    } else if (def.kind === "food") {
      addPart(holder, UNIT_CYL, MAT_STEEL, 0, 0.35, 0, 0.55, 1.05, 0.55);
      addPart(holder, UNIT_CYL, accentMat, 0, 0.35, 0, 0.58, 0.52, 0.58);
      addPart(holder, UNIT_CYL, MAT_BRASS, 0, 0.90, 0, 0.58, 0.08, 0.58);
    } else if (def.kind === "medkit") {
      addPart(holder, UNIT_BOX, "#f8fafc", 0, 0.35, 0, 1.35, 0.85, 0.55);
      addPart(holder, UNIT_BOX, accentMat, 0, 0.35, 0.29, 0.65, 0.18, 0.05);
      addPart(holder, UNIT_BOX, accentMat, 0, 0.35, 0.29, 0.18, 0.60, 0.05);
      addPart(holder, UNIT_BOX, MAT_DARK,  0, 0.86, 0, 0.52, 0.14, 0.12);
    } else if (def.kind === "ammo") {
      if (def.caliber === "bertha") {
        addPart(holder, UNIT_CYL,  MAT_BERTHA_BODY, 0, 0.18, 0, 0.46, 0.95, 0.46);
        addPart(holder, UNIT_CYL,  MAT_CHROMIUM,    0, -0.08, 0, 0.50, 0.18, 0.50);
        addPart(holder, UNIT_CONE, MAT_CHROMIUM,    0, 0.92, 0, 0.47, 0.56, 0.47);
      } else {
        const isAuto = def.caliber === "auto";
        const r = isAuto ? 0.14 : 0.24;
        const count = isAuto ? 3 : 1;
        for (let i = 0; i < count; i++) {
          const ox = count === 3 ? (i - 1) * 0.38 : 0;
          addPart(holder, UNIT_CYL, MAT_BRASS, ox, 0.15, 0, r, 1.05, r);
          addPart(holder, UNIT_CONE, accentMat, ox, 0.92, 0, r * 1.02, 0.52, r * 1.02);
        }
      }
    } else if (def.kind === "part" && def.partId && PARTS[def.partId]) {
      const pt = PARTS[def.partId];
      if (pt.slot === "legs") {
        const leg = buildIKLegVisual();
        leg.root.scale.setScalar(0.18);
        holder.add(leg.root);
      } else {
        const mini = buildDetailedModuleMesh({ uid: "prev", partId: pt.id }, pt, "preview");
        const sc = (pt.category === "horn" || pt.category === "cosmetic") ? 0.96 : pt.cannonType === "bertha" ? 0.58 : pt.category === "rack" ? 0.52 : 0.42;
        mini.scale.setScalar(sc);
        if (pt.category === "cosmetic") {
          mini.position.y = -0.32;
          previewMiniBotAnim = mini.userData.miniBotAnim || null;
        } else if (pt.category === "horn") {
          mini.position.y = -0.26;
        } else if (pt.cannonType === "bertha" || pt.category === "rack") {
          mini.position.y = -0.24;
        }
        holder.add(mini);
      }
    }
    renderer.render(scene, camera);
  }

  function tick(dt) {
    if (!active) return;
    holder.rotation.y += dt * 1.15;
    if (previewMiniBotAnim) animateMiniFortressBot(previewMiniBotAnim, performance.now());
    renderer.render(scene, camera);
  }

  return { setItem, tick };
}
// ==================== CONCRETE HANGAR INTERIOR + CAPTIVE STRUGGLING RED BOT ====================
function buildConcreteHangarInterior() {
  const studioGroup = new THREE.Group();
  const staging = new THREE.Group();

  const W = 128, D = 140, H = 46;
  const hw = W * 0.5, hd = D * 0.5;

  // Gray Concrete Floor (NO golden circle under walker!)
  addPart(staging, UNIT_BOX, MAT_CONCRETE, 0, -0.5, 0, W, 1.0, D);

  // Subtle industrial bay outline painted on floor (no circle)
  for (const sx of [-13.5, 13.5]) {
    addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, sx, 0.02, 0, 0.36, 0.03, 28);
  }
  addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, 0, 0.02,  14, 27.36, 0.03, 0.36);

  // Painted Concrete Floor Arrows pointing to the Front Hangar Exit (-Z)
  for (const az of [-18, -30, -42]) {
    addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, 0,    0.025, az + 2.2, 1.15, 0.03, 4.4);
    addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, -1.6, 0.025, az - 0.6, 1.15, 0.03, 4.6, 0, -0.78, 0);
    addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW,  1.6, 0.025, az - 0.6, 1.15, 0.03, 4.6, 0,  0.78, 0);
  }

  // Hangar Walls & Ceiling
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL, -hw, H * 0.5, 0, 2.2, H, D);
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL,  hw, H * 0.5, 0, 2.2, H, D);
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL, 0, H * 0.5,  hd, W, H, 2.2);
  addPart(staging, UNIT_BOX, MAT_CONCRETE_DARK, 0, H, 0, W, 1.6, D);

  // Front Wall (-Z) framing the Massive Hangar Exit Blast Door
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL, -44, H * 0.5, -hd, 40, H, 2.4);
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL,  44, H * 0.5, -hd, 40, H, 2.4);
  addPart(staging, UNIT_BOX, MAT_CONCRETE_WALL,   0, 38,      -hd, 50, 16, 2.4);
  addPart(staging, UNIT_BOX, MAT_IRON,  -12.4, 15, -hd - 0.5, 24.4, 30, 1.2);
  addPart(staging, UNIT_BOX, MAT_IRON,   12.4, 15, -hd - 0.5, 24.4, 30, 1.2);
  addPart(staging, UNIT_BOX, MAT_DARK,      0, 15, -hd + 0.2,  0.6, 30, 0.5);
  addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, 0, 30.2, -hd + 0.9, 50, 0.9, 0.5);
  for (let hx = -22; hx <= 22; hx += 4.4) {
    addPart(staging, UNIT_BOX, MAT_DARK, hx, 30.2, -hd + 1.18, 1.9, 0.92, 0.08);
  }

  // Structural Steel Pillars, Overhead Trusses & Ceiling Lights
  for (let pz = -52; pz <= 52; pz += 26) {
    addPart(staging, UNIT_BOX, MAT_CONCRETE_DARK, -hw + 2.2, H * 0.5, pz, 2.6, H, 2.6);
    addPart(staging, UNIT_BOX, MAT_CONCRETE_DARK,  hw - 2.2, H * 0.5, pz, 2.6, H, 2.6);
    addPart(staging, UNIT_BOX, MAT_IRON, 0, H - 3.2, pz, W - 4, 1.8, 1.6);
    for (const lx of [-24, 0, 24]) {
      addPart(staging, UNIT_BOX, MAT_DARK, lx, H - 4.3, pz, 9.0, 0.5, 1.4);
      addPart(staging, UNIT_BOX, MAT_HANGAR_LAMP, lx, H - 4.65, pz, 8.2, 0.16, 1.0);
    }
  }

  // Scenery Catwalk Balconies & Industrial Access Stairs (Left & Right Walls)
  const buildHangarStaircase = (x0, z0, dirZ, floorY) => {
    const steps = 14;
    const run = 13.0;
    const stepH = floorY / steps;
    const stepD = run / steps;
    for (let i = 0; i < steps; i++) {
      addPart(staging, UNIT_BOX, MAT_IRON, x0, (steps - 0.5 - i) * stepH, z0 + dirZ * (i + 0.5) * stepD, 3.4, 0.24, stepD + 0.18);
    }
    const diag = Math.hypot(run, floorY);
    const ang = Math.atan2(floorY, run) * dirZ;
    for (const ox of [-1.75, 1.75]) {
      addPart(staging, UNIT_BOX, MAT_DARK, x0 + ox, floorY * 0.5, z0 + dirZ * run * 0.5, 0.22, 0.55, diag, ang, 0, 0);
      addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, x0 + ox, floorY * 0.5 + 1.35, z0 + dirZ * run * 0.5, 0.14, 0.14, diag, ang, 0, 0);
    }
  };

  // Left Wall Catwalk (y=11) + Stairs
  addPart(staging, UNIT_BOX, MAT_IRON, -hw + 5.8, 11.0, 22, 7.6, 0.55, 62);
  addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, -hw + 9.5, 12.2, 22, 0.18, 0.18, 62);
  for (let cz = -6; cz <= 50; cz += 14) {
    addPart(staging, UNIT_BOX, MAT_DARK, -hw + 9.2, 5.5, cz, 0.55, 11.0, 0.55);
    addPart(staging, UNIT_BOX, MAT_IRON, -hw + 9.5, 11.7, cz, 0.16, 1.3, 0.16);
  }
  buildHangarStaircase(-hw + 5.8, -9, -1, 11.0);

  // Right Wall Catwalk (y=11) + Double Stairs
  addPart(staging, UNIT_BOX, MAT_IRON, hw - 5.8, 11.0, -4, 7.6, 0.55, 76);
  addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, hw - 9.5, 12.2, -4, 0.18, 0.18, 76);
  for (let cz = -38; cz <= 30; cz += 17) {
    addPart(staging, UNIT_BOX, MAT_DARK, hw - 9.2, 5.5, cz, 0.55, 11.0, 0.55);
    addPart(staging, UNIT_BOX, MAT_IRON, hw - 9.5, 11.7, cz, 0.16, 1.3, 0.16);
  }
  buildHangarStaircase(hw - 5.8, 34, 1, 11.0);
  buildHangarStaircase(hw - 5.8, -42, -1, 11.0);

  // Research Containment Bay Platform (Left-Front Alcove: x=-34, z=-22) for the Captive Red Bot
  const botX = -34, botZ = -22, botRotY = 0.68;
  addPart(staging, UNIT_BOX, MAT_CONCRETE_DARK, botX, 0.18, botZ, 24, 0.36, 24, 0, botRotY, 0);
  addPart(staging, UNIT_BOX, MAT_HANGAR_YELLOW, botX, 0.38, botZ, 24.4, 0.08, 24.4, 0, botRotY, 0);

  // Study / Restraint Machines around the Captive Red Bot
  const cB = Math.cos(botRotY), sB = Math.sin(botRotY);
  const toBotW = (lx, lz) => ({ x: botX + lx * cB + lz * sB, z: botZ - lx * sB + lz * cB });

  for (const side of [-1, 1]) {
    const tp = toBotW(side * 10.6, -1.5);
    addPart(staging, UNIT_BOX, MAT_DARK,  tp.x, 4.8, tp.z, 2.8, 9.6, 3.2, 0, botRotY, 0);
    addPart(staging, UNIT_BOX, MAT_STEEL, tp.x, 9.8, tp.z, 3.2, 1.8, 3.6, 0, botRotY, 0);
    const mon = toBotW(side * 9.0, 3.5);
    addPart(staging, UNIT_BOX, MAT_DARK,  mon.x, 1.8, mon.z, 2.2, 3.6, 1.6, 0, botRotY - side * 0.4, 0);
    addPart(staging, UNIT_BOX, MAT_LASER_CYAN, mon.x, 2.6, mon.z, 1.7, 1.1, 1.66, 0, botRotY - side * 0.4, 0);
    const arm = toBotW(side * 6.8, -1.2);
    addPart(staging, UNIT_BOX, MAT_IRON, arm.x, 12.2, arm.z, 7.6, 0.75, 0.75, 0, botRotY, -side * 0.22);
    const emitter = toBotW(side * 3.6, -1.2);
    addPart(staging, UNIT_SPH, MAT_LASER_CYAN, emitter.x, 11.1, emitter.z, 0.55, 0.55, 0.55);
  }

  const exitLbl = makeNameTag("▲ HANGAR EXIT (FRONT / BOW)", "#facc15", 13.5, 2.2);
  exitLbl.position.set(0, 31.8, -hd + 2.4);
  staging.add(exitLbl);

  const labLbl = makeNameTag("SPECIMEN-X: RED WALKER [CONTAINED]", "#ef4444", 12.5, 2.0);
  labLbl.position.set(botX, 17.6, botZ);
  staging.add(labLbl);

  bakeStaticGroupInto(staging, studioGroup, null, true);

  // ==================== ANIMATED CAPTIVE RED BOT (CLAMPED BY ALL 4 FEET, SHAKING!) ====================
  const captiveGroup = new THREE.Group();
  captiveGroup.position.set(botX, 0.36, botZ);
  captiveGroup.rotation.y = botRotY;
  studioGroup.add(captiveGroup);

  const botScale = 0.64;
  const captiveBody = new THREE.Group();
  captiveBody.rotation.order = "YXZ";
  captiveBody.scale.setScalar(botScale);
  captiveGroup.add(captiveBody);

  const deckH = ODNR_CONFIG.deckHeight;
  addBakedCached(captiveBody, "hangar_captive_red_bot_body", (st) => {
    buildTallUnderChassis(st);
    addPart(st, UNIT_BOX, MAT_DARK,          0, deckH - 0.3, 0, 12.2, 0.85, 15.0);
    addPart(st, UNIT_BOX, MAT_CRIMSON_ARMOR, 0, deckH + 2.1, 0, 10.8, 4.2, 13.0);
    addPart(st, UNIT_BOX, MAT_DARK,          0, deckH + 4.4, 0, 9.4, 0.75, 11.4);
    addPart(st, UNIT_BOX, MAT_RED_EYE,       0, deckH + 2.2, -6.58, 5.6, 0.62, 0.16);
    addPart(st, UNIT_BOX, MAT_RED_EYE,       0, deckH + 3.9,  0, 11.1, 0.24, 13.3);
    addPart(st, UNIT_CYL, MAT_CRIMSON_ARMOR, -2.7, deckH + 5.2, -2.5, 1.3, 1.3, 1.3);
    addPart(st, UNIT_CYL, MAT_DARK,          -2.7, deckH + 5.3, -4.8, 0.26, 3.8, 0.26, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_CRIMSON_ARMOR,  2.7, deckH + 5.2, -2.5, 1.3, 1.3, 1.3);
    addPart(st, UNIT_CYL, MAT_DARK,           2.7, deckH + 5.3, -4.8, 0.26, 3.8, 0.26, Math.PI * 0.5, 0, 0);
    addPart(st, UNIT_CYL, MAT_DARK,           0,   deckH + 6.5,  3.5, 0.7, 3.8, 0.7);
    addPart(st, UNIT_CYL, MAT_RED_EYE,        0,   deckH + 7.9,  3.5, 0.82, 0.42, 0.82);
  });

  const hipY = ODNR_CONFIG.chassisHipY * botScale;
  const captiveLegs = [];
  const laserBeams = [];

  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const footPos = new THREE.Vector3(dx * 9.8 * botScale, 0, dz * 8.2 * botScale);
    const hipLocal = new THREE.Vector3(dx * 2.95 * botScale, hipY, dz * 3.1 * botScale);

    const clamp = new THREE.Group();
    clamp.position.copy(footPos);
    addBakedCached(clamp, "hangar_foot_clamp", (st) => {
      addPart(st, UNIT_BOX, MAT_DARK,          0, 0.35, 0, 2.6, 0.7, 2.6);
      addPart(st, UNIT_BOX, MAT_HANGAR_YELLOW, -1.15, 0.72, 0, 0.35, 1.1, 2.2);
      addPart(st, UNIT_BOX, MAT_HANGAR_YELLOW,  1.15, 0.72, 0, 0.35, 1.1, 2.2);
      addPart(st, UNIT_TOR, MAT_STEEL,         0, 0.85, 0, 1.25, 1.25, 1.25, Math.PI * 0.5, 0, 0);
      addPart(st, UNIT_SPH, MAT_RED_EYE,       0, 1.15, 1.15, 0.24, 0.24, 0.24);
    });
    captiveGroup.add(clamp);

    const upper = new THREE.Group();
    addBakedCached(upper, "captive_red_upper", (st) => {
      addPart(st, UNIT_BOX, MAT_CRIMSON_ARMOR, 0, 0.5, 0, 0.46, 1.0, 0.46);
      addPart(st, UNIT_CYL, MAT_RED_EYE,       0, 0.5, 0.26, 0.10, 0.82, 0.10);
    });
    const knee = new THREE.Group();
    addBakedCached(knee, "captive_red_knee", (st) => {
      addPart(st, UNIT_SPH, MAT_CRIMSON_ARMOR, 0, 0, 0, 0.50, 0.50, 0.50);
      addPart(st, UNIT_CYL, MAT_DARK,          0, 0, 0, 0.28, 0.72, 0.28, 0, 0, Math.PI * 0.5);
    });
    const lower = new THREE.Group();
    addBakedCached(lower, "captive_red_lower", (st) => {
      addPart(st, UNIT_CYL, MAT_DARK,          0, 0.5, 0, 0.22, 1.0, 0.22);
      addPart(st, UNIT_BOX, MAT_CRIMSON_ARMOR, 0, 0.62, 0, 0.36, 0.42, 0.36);
    });
    captiveGroup.add(upper, knee, lower);
    captiveLegs.push({ upper, knee, lower, hipLocal, footPos });
  }

  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(UNIT_CYL, MAT_LASER_CYAN);
    beam.scale.set(0.11, 1, 0.11);
    captiveGroup.add(beam);
    laserBeams.push({ mesh: beam, origin: new THREE.Vector3(side * 3.6, 10.74, -1.2), side });
  }

  const vCapHip = new THREE.Vector3();
  const vCapDiff = new THREE.Vector3();
  const vCapHoriz = new THREE.Vector3();
  const vCapKnee = new THREE.Vector3();
  const vCapBeamTgt = new THREE.Vector3();
  const L1 = 6.6 * botScale;
  const L2 = 7.8 * botScale;

  function animateCaptiveRedBot(nowMs) {
    const t = nowMs * 0.001;
    const burst = Math.pow(Math.max(0, Math.sin(t * 1.15)), 3);
    const tremor = 0.22 + burst * 0.78;

    const sx = (Math.sin(t * 13.5) * 0.42 + Math.sin(t * 4.2) * 0.55) * tremor;
    const sy = Math.sin(t * 7.8) * 0.48 * tremor - 0.15;
    const sz = (Math.cos(t * 11.2) * 0.38 + Math.cos(t * 3.4) * 0.48) * tremor;

    const rx = (Math.sin(t * 9.5) * 0.08 + Math.sin(t * 2.8) * 0.06) * tremor;
    const ry = (Math.sin(t * 6.4) * 0.16 + Math.cos(t * 15.0) * 0.04) * tremor;
    const rz = (Math.cos(t * 10.8) * 0.10 + Math.sin(t * 3.7) * 0.07) * tremor;

    captiveBody.position.set(sx, sy, sz);
    captiveBody.rotation.set(rx, ry, rz);
    captiveBody.quaternion.setFromEuler(captiveBody.rotation);

    for (let i = 0; i < captiveLegs.length; i++) {
      const leg = captiveLegs[i];
      vCapHip.copy(leg.hipLocal).applyQuaternion(captiveBody.quaternion).add(captiveBody.position);
      vCapDiff.subVectors(leg.footPos, vCapHip);

      const horizLen = Math.max(0.01, Math.hypot(vCapDiff.x, vCapDiff.z));
      const dy = vCapDiff.y;
      const dist = Math.max(1.2, Math.min(L1 + L2 - 0.06, Math.hypot(horizLen, dy)));
      const alpha = Math.atan2(dy, horizLen);
      const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
      const theta = alpha + Math.acos(cosBeta);

      vCapHoriz.set(vCapDiff.x / horizLen, 0, vCapDiff.z / horizLen);
      vCapKnee.copy(vCapHip)
        .addScaledVector(vCapHoriz, L1 * Math.cos(theta))
        .addScaledVector(UP_Y, L1 * Math.sin(theta));

      orientSegment(leg.upper, vCapHip, vCapKnee);
      leg.knee.position.copy(vCapKnee);
      orientSegment(leg.lower, vCapKnee, leg.footPos);
    }

    for (let i = 0; i < laserBeams.length; i++) {
      const lb = laserBeams[i];
      vCapBeamTgt.set(
        sx + lb.side * 1.4,
        (deckH + 2.0) * botScale + sy + Math.sin(t * 3.2 + i) * 0.8,
        sz + Math.cos(t * 2.5 + i) * 1.5
      );
      tmpDir.subVectors(vCapBeamTgt, lb.origin);
      const len = Math.max(0.1, tmpDir.length());
      lb.mesh.position.copy(lb.origin).addScaledVector(tmpDir, 0.5);
      tmpDir.multiplyScalar(1 / len);
      tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
      lb.mesh.quaternion.copy(tmpQuat);
      lb.mesh.scale.set(0.10, len, 0.10);
    }
  }

  animateCaptiveRedBot(0);
  return { studioGroup, animateCaptiveRedBot };
}

// ==================== FIRST-PERSON ARMS & HELD TOOLS BUILDER ====================
function buildFirstPersonToolsViewmodel() {
  const root = new THREE.Group();
  const rigs = {};

  // 1. SNIPER (Two-handed rifle grip — hands cleanly cradling grip & forestock, zero clipping)
  const gSniper = new THREE.Group();
  addPart(gSniper, UNIT_BOX, MAT_SLEEVE,  0.34, -0.42, -0.34, 0.12, 0.12, 0.52, 0.18, 0.16, 0);
  addPart(gSniper, UNIT_BOX, MAT_SKIN,    0.256, -0.345, -0.59, 0.095, 0.095, 0.105);
  addPart(gSniper, UNIT_BOX, MAT_SLEEVE, -0.14, -0.44, -0.64, 0.12, 0.12, 0.64, 0.24, -0.50, 0);
  addPart(gSniper, UNIT_BOX, MAT_SKIN,    0.175, -0.312, -0.96, 0.10, 0.088, 0.11);
  const sniperMesh = buildHeldTool3D("sniper");
  sniperMesh.position.set(0.24, -0.23, -0.74);
  sniperMesh.rotation.set(0.02, 0.10, 0);
  gSniper.add(sniperMesh);
  root.add(gSniper);
  rigs.sniper = gSniper;

  // 2. PISTOL (Right hand raised forward)
  const gPistol = new THREE.Group();
  addPart(gPistol, UNIT_BOX, MAT_SLEEVE, 0.34, -0.35, -0.36, 0.13, 0.13, 0.56, 0.16, 0.14, 0);
  addPart(gPistol, UNIT_BOX, MAT_SKIN,   0.29, -0.29, -0.60, 0.11, 0.11, 0.13);
  const pistolMesh = buildHeldTool3D("pistol");
  pistolMesh.position.set(0.29, -0.22, -0.66);
  pistolMesh.rotation.set(0.02, 0.08, 0);
  gPistol.add(pistolMesh);
  root.add(gPistol);
  rigs.pistol = gPistol;

  // 3. WRENCH (Right hand angled ready to tighten/repair)
  const gWrench = new THREE.Group();
  addPart(gWrench, UNIT_BOX, MAT_SLEEVE, 0.38, -0.38, -0.34, 0.13, 0.13, 0.54, 0.18, 0.12, 0);
  addPart(gWrench, UNIT_BOX, MAT_SKIN,   0.33, -0.32, -0.58, 0.11, 0.11, 0.13);
  const wrenchMesh = buildHeldTool3D("wrench");
  wrenchMesh.position.set(0.32, -0.34, -0.62);
  wrenchMesh.rotation.set(-0.28, -0.18, 0.24);
  gWrench.add(wrenchMesh);
  root.add(gWrench);
  rigs.wrench = gWrench;

  // 4. BINOCULARS (Both hands holding brass field glasses at chest height)
  const gBino = new THREE.Group();
  addPart(gBino, UNIT_BOX, MAT_SLEEVE, -0.32, -0.36, -0.34, 0.12, 0.12, 0.54, 0.16, -0.36, 0);
  addPart(gBino, UNIT_BOX, MAT_SKIN,   -0.16, -0.28, -0.56, 0.10, 0.10, 0.12);
  addPart(gBino, UNIT_BOX, MAT_SLEEVE,  0.32, -0.36, -0.34, 0.12, 0.12, 0.54, 0.16,  0.36, 0);
  addPart(gBino, UNIT_BOX, MAT_SKIN,    0.16, -0.28, -0.56, 0.10, 0.10, 0.12);
  const binoMesh = buildHeldTool3D("binoculars");
  binoMesh.scale.setScalar(1.18);
  binoMesh.position.set(0, -0.28, -0.56);
  binoMesh.rotation.set(0.14, 0, 0);
  gBino.add(binoMesh);
  root.add(gBino);
  rigs.binoculars = gBino;

  return { root, rigs };
}

// ==================== MAIN 3D ENGINE (CLEAN NATIVE RENDER, ZERO SHADERS) ====================
export function createWorld3D(canvas, callbacks = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const getDpr = () => Math.min(window.devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(getDpr());
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc99c63);
  scene.fog = new THREE.FogExp2(0xc99c63, 0.00072);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 3100);
  scene.add(camera);

  scene.add(new THREE.HemisphereLight(0xfff4da, 0x4b4238, 1.32));
  const sun = new THREE.DirectionalLight(0xffe9bd, 1.35);
  sun.position.set(240, 360, 190);
  scene.add(sun);

  const skyColorTmp = new THREE.Color();
  const stormColorTmp = new THREE.Color();
  const transferMistColor = new THREE.Color(0xdce8f2);

  // First-person active tools & arms viewmodel
  const fpTools = buildFirstPersonToolsViewmodel();
  fpTools.root.visible = false;
  camera.add(fpTools.root);
  let toolActionT = 0;

  // First-person two-handed Bertha-X carry viewmodel
  const fpCarryGroup = new THREE.Group();
  fpCarryGroup.position.set(0, -0.58, -1.22);
  addBakedCached(fpCarryGroup, "fp_carry_bertha_v2", (st) => {
    addPart(st, UNIT_BOX, MAT_SLEEVE, -0.44, -0.02, 0.42, 0.16, 0.16, 0.72, 0.12, -0.18, 0);
    addPart(st, UNIT_BOX, MAT_SLEEVE,  0.44, -0.02, 0.42, 0.16, 0.16, 0.72, 0.12,  0.18, 0);
    addPart(st, UNIT_BOX, MAT_SKIN,   -0.36, -0.06, 0.06, 0.14, 0.14, 0.14);
    addPart(st, UNIT_BOX, MAT_SKIN,    0.36, -0.06, 0.06, 0.14, 0.14, 0.14);
    const fpBerthaModel = new THREE.Group();
    fpBerthaModel.scale.setScalar(0.28);
    fpBerthaModel.position.set(0, -0.24, -0.06);
    fpBerthaModel.rotation.set(0.08, 0.18, 0);
    buildBerthaXAssembly(fpBerthaModel, 0.12);
    st.add(fpBerthaModel);
  });
  fpCarryGroup.visible = false;
  camera.add(fpCarryGroup);

  // First-person two-handed Supply Crate carry viewmodel
  const fpCarrySupplyGroup = new THREE.Group();
  fpCarrySupplyGroup.position.set(0, -0.56, -1.06);
  addBakedCached(fpCarrySupplyGroup, "fp_carry_supply_arms_v2", (st) => {
    addPart(st, UNIT_BOX, MAT_SLEEVE, -0.44, -0.02, 0.34, 0.14, 0.14, 0.64, 0.10, -0.14, 0);
    addPart(st, UNIT_BOX, MAT_SLEEVE,  0.44, -0.02, 0.34, 0.14, 0.14, 0.64, 0.10,  0.14, 0);
    addPart(st, UNIT_BOX, MAT_SKIN,   -0.38, -0.05, 0.02, 0.13, 0.13, 0.13);
    addPart(st, UNIT_BOX, MAT_SKIN,    0.38, -0.05, 0.02, 0.13, 0.13, 0.13);
  });
  const fpSupplyCrateModel = buildSupplyCrateMesh(true);
  fpSupplyCrateModel.scale.setScalar(0.76);
  fpSupplyCrateModel.position.set(0, -0.22, -0.04);
  fpSupplyCrateModel.rotation.set(0.08, 0.04, 0);
  fpCarrySupplyGroup.add(fpSupplyCrateModel);
  fpCarrySupplyGroup.visible = false;
  camera.add(fpCarrySupplyGroup);

  const orbitControls = new OrbitControls(camera, canvas);
  orbitControls.enableDamping = true;
  orbitControls.dampingFactor = 0.08;
  orbitControls.maxPolarAngle = Math.PI * 0.485;
  orbitControls.minDistance = 7;
  orbitControls.maxDistance = 52;
  orbitControls.target.set(0, ODNR_CONFIG.deckHeight + 0.5, 0);

  const transformControls = new TransformControls(camera, canvas);
  transformControls.setSpace("local");
  transformControls.setSize(0.85);
  scene.add(transformControls);
  transformControls.addEventListener("dragging-changed", (ev) => { orbitControls.enabled = !ev.value; });

  // ==================== CONCRETE HANGAR INTERIOR + CAPTIVE RED BOT ====================
  const hangarEnv = buildConcreteHangarInterior();
  const studioGroup = hangarEnv.studioGroup;
  scene.add(studioGroup);

  const boundSize = (ODNR_CONFIG.maxDeckTilesHalf * 2 + 1) * ODNR_CONFIG.deckTileSize;
  const boundBox = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(boundSize, ODNR_CONFIG.storyHeight * ODNR_CONFIG.maxStories, boundSize)),
    new THREE.LineBasicMaterial({ color: 0xeab308, transparent: true, opacity: 0.28 })
  );
  boundBox.position.set(0, ODNR_CONFIG.deckHeight + (ODNR_CONFIG.storyHeight * ODNR_CONFIG.maxStories) * 0.5, 0);
  studioGroup.add(boundBox);

  const hangarRoot = new THREE.Group();
  const hangarChassis = new THREE.Group();
  const hangarDeckGroup = new THREE.Group();
  const hangarRackCratesGroup = new THREE.Group();
  const hangarWarnGroup = new THREE.Group();
  const hangarSmokeGroup = new THREE.Group();
  buildTallUnderChassis(hangarChassis);
  captureGroupOrigMats(hangarChassis);
  hangarRoot.add(hangarChassis, hangarDeckGroup, hangarRackCratesGroup, hangarWarnGroup, hangarSmokeGroup);
  scene.add(hangarRoot);

  const hangarIK = createSpiderIKSet(scene);
  captureGroupOrigMats(hangarIK.group);

  const hangarSmokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.52 });
  const hangarSmokePuffs = [];
  const hangarEngineStacks = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(UNIT_SPH, hangarSmokeMat);
    hangarSmokeGroup.add(m);
    hangarSmokePuffs.push({ mesh: m, offset: i / 8 });
  }
  const hangarModuleGroups = new Map();
  let lastHangarRackCount = -1;

  // ==================== EXPEDITION WORLD GROUPS ====================
  const desertGroup = new THREE.Group();
  const interiorsGroup = new THREE.Group();
  const vaultGroup = new THREE.Group();
  const cratesGroup = new THREE.Group();
  const worldPropsGroup = new THREE.Group();
  const supplyCratesGroup = new THREE.Group();
  const botsGroup = new THREE.Group();
  const npcsGroup = new THREE.Group();
  const expWalkersGroup = new THREE.Group();
  const groundPlayersGroup = new THREE.Group();
  const fxGroup = new THREE.Group();
  scene.add(
    desertGroup, interiorsGroup, vaultGroup, cratesGroup, worldPropsGroup, supplyCratesGroup,
    botsGroup, npcsGroup, expWalkersGroup, groundPlayersGroup, fxGroup
  );

  const worldDisposableGeos = [];
  const worldDisposableSprites = [];
  const interiorEntries = [];
  let activeVaultMesh = null;
  let lastVaultTagSig = "";

  const stormCount = 260;
  const stormArr = new Float32Array(stormCount * 3);
  for (let i = 0; i < stormCount; i++) {
    stormArr[i * 3] = (Math.random() - 0.5) * 110;
    stormArr[i * 3 + 1] = Math.random() * 44;
    stormArr[i * 3 + 2] = (Math.random() - 0.5) * 110;
  }
  const stormGeo = new THREE.BufferGeometry();
  stormGeo.setAttribute("position", new THREE.BufferAttribute(stormArr, 3));
  const stormPointsMat = new THREE.PointsMaterial({ color: 0xf97316, size: 1.15, transparent: true, opacity: 0.78 });
  const stormPoints = new THREE.Points(stormGeo, stormPointsMat);
  stormPoints.visible = false;
  scene.add(stormPoints);

  const deckH = ODNR_CONFIG.deckHeight;
  let activeWorldSeed = "DEFAULT";
  let activeBiome = BIOMES.desert;
  let worldBuildings = [];
  let worldKingdom = null;
  let worldObstacles = [];
  let worldRadioTowers = [];
  let worldWrecks = [];

  let zoomMode = "none";
  let targetFov = 62;
  let lastLodUpdateMs = 0;
  let lastShelterMs = 0;
  let cachedShelter = 0;
  const lastCamPos = { x: 0, y: 10, z: 0 };
  const camFwdObj = { x: 0, y: 0, z: -1 };
  const camResObj = { worldYaw: 0, aimPitch: 0, camPos: lastCamPos, camFwd: camFwdObj, shelter: 0 };
  const eyeWorld = new THREE.Vector3();

  let curStormVis = 0;
  let curTransferMist = 0;
  let postTransferMist = 0;

  const expWalkers = new Map();
  const crateMeshes = new Map();
  const worldPropMeshes = new Map();
  const supplyCrateMeshes = new Map();
  const botEntries = new Map();
  const npcEntries = new Map();
  const playerRigs = new Map();
  const projectiles = [];
  const bursts = [];

  let localPlayerId = null;
  const PLAYER_ACCEL_RATE = 9.0;  // Fade-in ao começar a andar/correr
  const PLAYER_DECEL_RATE = 18.0; // Fade-out curto ao soltar a tecla (maior = para mais rápido)

  const localSim = {
    initialized: false,
    posSeq: -1,
    onWalkerId: null,
    lx: 0, ly: 0, lz: 0,
    wx: 0, wy: 0, wz: 0,
    lvx: 0, lvz: 0,
    wvx: 0, wvz: 0,
    vy: 0,
    grounded: true,
    spd: 0,
    yaw: 0
  };

  function isLocalBlockedOnDeck(lx, ly, lz, blueprint, hps, doors) {
    let stairsTop = null;
    for (const m of (blueprint?.modules || [])) {
      const spec = PARTS[m.partId];
      if (!spec || spec.category !== "stairs") continue;
      if (hps && (hps[m.uid] ?? spec.hp) <= 0) continue;
      const box = getPartLocalBox(m);
      if (!box) continue;
      const baseY = getModulePos(m).ly;
      const topY = baseY + ODNR_CONFIG.storyHeight;
      if (
        lx >= box.minX - 0.88 && lx <= box.maxX + 0.88 &&
        lz >= box.minZ - 0.88 && lz <= box.maxZ + 0.88 &&
        ly >= baseY + 1.45 && ly <= topY + 0.70
      ) {
        stairsTop = stairsTop === null ? topY : Math.max(stairsTop, topY);
      }
    }
    if (stairsTop === null) return isPlayerBlockedByModules(lx, ly, lz, blueprint, hps, doors);
    const filtered = (blueprint.modules || []).filter((m) => {
      const spec = PARTS[m.partId];
      if (!spec) return true;
      if (spec.category === "wall" || spec.category === "door" || spec.category === "fence") {
        const mBaseY = getModulePos(m).ly;
        const mTopY = mBaseY + (spec.category === "fence" ? 1.05 : ODNR_CONFIG.wallHeight);
        if (mTopY <= stairsTop - 0.05) return false;
      }
      return true;
    });
    return isPlayerBlockedByModules(lx, ly, lz, { ...blueprint, modules: filtered }, hps, doors);
  }
  let selectedUid = null;
  let snapEnabled = true;
  let currentMode = "hangar";
  let gizmoMode = "translate";

  function setZoomMode(mode) {
    zoomMode = (mode === "binoculars" || mode === "sniper") ? mode : "none";
    targetFov = zoomMode === "binoculars" ? 18 : zoomMode === "sniper" ? 28 : 62;
  }

  function triggerToolAction() {
    toolActionT = 1.0;
  }

  function setTransferMist(level = 0) {
    const v = Math.max(0, Math.min(1, Number(level) || 0));
    postTransferMist = v;
    if (v > curTransferMist) curTransferMist = v;
  }

  function refreshHangarRackCrates(crateCount) {
    const target = Math.max(0, Math.floor(Number(crateCount) || 0));
    if (target === lastHangarRackCount) return;
    lastHangarRackCount = target;
    while (hangarRackCratesGroup.children.length > 0) {
      hangarRackCratesGroup.remove(hangarRackCratesGroup.children[0]);
    }
    if (target <= 0) return;

    let remaining = target;
    for (const entry of hangarModuleGroups.values()) {
      if (remaining <= 0) break;
      if (entry.spec.category !== "rack") continue;
      const p = getModulePos(entry.mod);
      const rot = getModuleRotRad(entry.mod);
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 0; i < RACK_SLOT_OFFSETS.length && remaining > 0; i++) {
        const off = RACK_SLOT_OFFSETS[i];
        const scMesh = buildSupplyCrateMesh(true);
        scMesh.position.set(
          p.lx + off.lx * c + off.lz * s,
          deckH + p.ly + off.ly,
          p.lz - off.lx * s + off.lz * c
        );
        scMesh.rotation.set(0, rot, 0);
        hangarRackCratesGroup.add(scMesh);
        remaining--;
      }
    }
  }

  transformControls.addEventListener("objectChange", () => {
    if (!selectedUid) return;
    const entry = hangarModuleGroups.get(selectedUid);
    if (!entry) return;
    const mg = entry.group;
    const isPanel = entry.spec.category === "panel";

    mg.rotation.x = 0;
    mg.rotation.z = 0;

    const tmpBox = getPartLocalBox({ partId: entry.mod.partId, lx: 0, ly: 0, lz: 0, rotRad: mg.rotation.y });
    const hx = tmpBox ? (tmpBox.maxX - tmpBox.minX) * 0.5 : 0.5;
    const hz = tmpBox ? (tmpBox.maxZ - tmpBox.minZ) * 0.5 : 0.5;
    const rim = (ODNR_CONFIG.maxDeckTilesHalf + 0.5) * ODNR_CONFIG.deckTileSize;
    const allowOver = entry.spec.category === "ladder" ? 0.32 : 0.02;
    const maxCenterX = Math.max(0, rim - hx + allowOver);
    const maxCenterZ = Math.max(0, rim - hz + allowOver);

    mg.position.x = Math.max(-maxCenterX, Math.min(maxCenterX, mg.position.x));
    mg.position.z = Math.max(-maxCenterZ, Math.min(maxCenterZ, mg.position.z));

    const maxY = (ODNR_CONFIG.maxStories - 1) * ODNR_CONFIG.storyHeight;
    if (isPanel) {
      mg.position.y = deckH;
    } else if (snapEnabled && gizmoMode === "translate") {
      const relY = Math.max(0, Math.min(maxY, mg.position.y - deckH));
      const snappedY = Math.round(relY / ODNR_CONFIG.storyHeight) * ODNR_CONFIG.storyHeight;
      mg.position.y = deckH + Math.max(0, Math.min(maxY, snappedY));
    } else {
      mg.position.y = Math.max(deckH, Math.min(deckH + maxY + 0.35, mg.position.y));
    }

    const lx = Math.round(mg.position.x * 100) / 100;
    const ly = isPanel ? 0 : Math.round((mg.position.y - deckH) * 100) / 100;
    const lz = Math.round(mg.position.z * 100) / 100;
    const rotRad = Math.round(mg.rotation.y * 1000) / 1000;

    entry.mod.lx = lx; entry.mod.ly = ly; entry.mod.lz = lz; entry.mod.rotRad = rotRad;
    if (entry.spec.category === "rack") lastHangarRackCount = -1;
    if (callbacks.onBlueprintTransform) callbacks.onBlueprintTransform(selectedUid, lx, ly, lz, rotRad);
  });

  function applyTransformSnapRules() {
    if (!snapEnabled) {
      transformControls.setTranslationSnap(null);
      transformControls.setRotationSnap(null);
      return;
    }
    const entry = selectedUid ? hangarModuleGroups.get(selectedUid) : null;
    const cat = entry?.spec?.category;
    const step = (cat === "panel" || cat === "roof") ? ODNR_CONFIG.deckTileSize : ODNR_CONFIG.deckTileSize * 0.5;
    transformControls.setTranslationSnap(step);
    transformControls.setRotationSnap(Math.PI / 4);
  }

  function setSnapEnabled(v) { snapEnabled = Boolean(v); applyTransformSnapRules(); }

  function setGizmoMode(mode) {
    gizmoMode = mode === "rotate" ? "rotate" : "translate";
    transformControls.setMode(gizmoMode);
    if (gizmoMode === "rotate") {
      transformControls.showX = false; transformControls.showY = true; transformControls.showZ = false;
    } else {
      const entry = selectedUid ? hangarModuleGroups.get(selectedUid) : null;
      const isPanel = entry?.spec?.category === "panel";
      transformControls.showX = true; transformControls.showY = !isPanel; transformControls.showZ = true;
    }
  }

  function selectModule(uid) {
    selectedUid = uid || null;
    if (currentMode !== "hangar" || !selectedUid || !hangarModuleGroups.has(selectedUid)) {
      transformControls.detach();
      return;
    }
    transformControls.attach(hangarModuleGroups.get(selectedUid).group);
    setGizmoMode(gizmoMode);
    applyTransformSnapRules();
  }

  function focusHangarOn(uid = null) {
    if (uid && hangarModuleGroups.has(uid)) {
      const worldP = new THREE.Vector3();
      hangarModuleGroups.get(uid).group.getWorldPosition(worldP);
      orbitControls.target.copy(worldP).add(new THREE.Vector3(0, 1.0, 0));
      const off = camera.position.clone().sub(orbitControls.target).normalize().multiplyScalar(11.5);
      camera.position.copy(orbitControls.target).add(off);
    } else {
      orbitControls.target.set(0, deckH + 1.0, 0);
      camera.position.set(24, deckH + 13, 27);
    }
    orbitControls.update();
  }

  function setInvalidModules(overlappingUids = [], floatingUids = [], outOfBoundsUids = []) {
    while (hangarWarnGroup.children.length > 0) hangarWarnGroup.remove(hangarWarnGroup.children[0]);
    if (currentMode !== "hangar") return;
    const overSet = new Set(overlappingUids);
    const floatSet = new Set(floatingUids);
    const oobSet = new Set(outOfBoundsUids);

    for (const [uid, entry] of hangarModuleGroups.entries()) {
      const isOver = overSet.has(uid), isFloat = floatSet.has(uid), isOob = oobSet.has(uid);
      if (!isOver && !isFloat && !isOob) continue;
      const box = getPartLocalBox(entry.mod);
      if (!box) continue;
      const cage = new THREE.Mesh(
        UNIT_BOX,
        isOver ? WARN_WIRE_OVER : isOob ? WARN_WIRE_OOB : WARN_WIRE_FLOAT
      );
      cage.scale.set(
        Math.max(0.4, box.maxX - box.minX + 0.16),
        Math.max(0.4, box.maxY - box.minY + 0.16),
        Math.max(0.4, box.maxZ - box.minZ + 0.16)
      );
      cage.position.set((box.minX + box.maxX) * 0.5, deckH + (box.minY + box.maxY) * 0.5, (box.minZ + box.maxZ) * 0.5);
      hangarWarnGroup.add(cage);
    }
  }

  function rebuildHangarWalker(blueprint, keepSelectedUid = null) {
    transformControls.detach();
    while (hangarDeckGroup.children.length > 0) hangarDeckGroup.remove(hangarDeckGroup.children[0]);
    hangarModuleGroups.clear();
    hangarEngineStacks.length = 0;
    lastHangarRackCount = -1;

    if (!blueprint) {
      selectedUid = null;
      return;
    }

    for (const mod of (blueprint.modules || [])) {
      const spec = PARTS[mod.partId];
      if (!spec) continue;
      const p = getModulePos(mod);
      const mg = buildDetailedModuleMesh(mod, spec, "hangar");
      mg.position.set(p.lx, deckH + (spec.category === "panel" ? 0 : p.ly), p.lz);
      mg.rotation.set(0, getModuleRotRad(mod), 0);
      hangarDeckGroup.add(mg);
      hangarModuleGroups.set(mod.uid, { group: mg, mod, spec });
      if (spec.category === "engine") hangarEngineStacks.push(new THREE.Vector3(p.lx, deckH + p.ly + 4.3, p.lz + 0.35));
    }
    if (hangarEngineStacks.length === 0) hangarEngineStacks.push(new THREE.Vector3(0, deckH + 4.0, 2));
    if (keepSelectedUid && hangarModuleGroups.has(keepSelectedUid)) selectModule(keepSelectedUid);
    else selectedUid = null;
  }

  // ==================== EXPEDITION MULTI-WALKER MANAGEMENT (ANTI-ESP VISIBILITY) ====================
  function addExpeditionWalker(meta) {
    if (!meta || !meta.id) return;
    if (expWalkers.has(meta.id)) removeExpeditionWalker(meta.id);

    const root = new THREE.Group();
    root.rotation.order = "YXZ";
    const coreChassis = new THREE.Group();
    const deckGroup = new THREE.Group();
    const smokeGroup = new THREE.Group();
    const playersGroup = new THREE.Group();
    buildTallUnderChassis(coreChassis);
    coreChassis.matrixAutoUpdate = false;
    coreChassis.updateMatrix();
    deckGroup.matrixAutoUpdate = false;
    deckGroup.updateMatrix();
    smokeGroup.matrixAutoUpdate = false;
    smokeGroup.updateMatrix();
    playersGroup.matrixAutoUpdate = false;
    playersGroup.updateMatrix();
    root.add(coreChassis, deckGroup, smokeGroup, playersGroup);
    root.visible = false;
    expWalkersGroup.add(root);

    const ik = createSpiderIKSet(scene);
    ik.group.visible = false;
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.56 });
    const smokePuffs = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(UNIT_SPH, smokeMat);
      smokeGroup.add(m);
      smokePuffs.push({ mesh: m, offset: i / 8 });
    }

    const moduleGroups = new Map();
    const engineStacks = [];
    for (const mod of (meta.blueprint?.modules || [])) {
      const spec = PARTS[mod.partId];
      if (!spec) continue;
      const p = getModulePos(mod);
      const mg = buildDetailedModuleMesh(mod, spec, meta.id);
      mg.position.set(p.lx, deckH + (spec.category === "panel" ? 0 : p.ly), p.lz);
      mg.rotation.set(0, getModuleRotRad(mod), 0);
      mg.matrixAutoUpdate = false;
      mg.updateMatrix();
      deckGroup.add(mg);
      const localBox = getPartLocalBox(mod);
      moduleGroups.set(mod.uid, { group: mg, mod, spec, localBox });
      if (spec.category === "engine") engineStacks.push(new THREE.Vector3(p.lx, deckH + p.ly + 4.3, p.lz + 0.35));
    }
    if (engineStacks.length === 0) engineStacks.push(new THREE.Vector3(0, deckH + 4.0, 2));

    expWalkers.set(meta.id, {
      id: meta.id, ownerName: meta.ownerName, blueprint: meta.blueprint,
      root, deckGroup, playersGroup, ik, moduleGroups, engineStacks, smokeMat, smokePuffs,
      x: 0, y: 0, z: 0, yaw: 0,
      tx: 0, ty: 0, tz: 0, tyaw: 0,
      vFwd: 0, vStrafe: 0, angVel: 0, sincePacket: 0,
      lastWsObj: null, poseInitialized: false,
      ikAccum: 0,
      destroyed: false, collapseT: 0, fallTiltX: 0, fallTiltZ: 0
    });
  }

  function removeExpeditionWalker(walkerId) {
    const wk = expWalkers.get(walkerId);
    if (!wk) return;
    stopIKLoops(wk.ik);
    expWalkersGroup.remove(wk.root);
    scene.remove(wk.ik.group);
    if (wk.smokeMat) wk.smokeMat.dispose();
    expWalkers.delete(walkerId);
  }

  function setExpeditionWalkers(walkersMeta) {
    for (const wid of Array.from(expWalkers.keys())) removeExpeditionWalker(wid);
    for (const meta of (walkersMeta || [])) addExpeditionWalker(meta);
  }

  function getExpeditionModuleBaseRot(walkerId, modUid) {
    const wk = expWalkers.get(walkerId);
    const entry = wk?.moduleGroups.get(modUid);
    return entry ? entry.group.rotation.y : 0;
  }

  function setSceneMode(mode) {
    currentMode = mode;
    const isH = mode === "hangar";
    studioGroup.visible = isH;
    hangarRoot.visible = isH;
    hangarIK.group.visible = isH;
    hangarWarnGroup.visible = isH;

    desertGroup.visible = !isH;
    interiorsGroup.visible = !isH;
    vaultGroup.visible = !isH;
    cratesGroup.visible = !isH;
    worldPropsGroup.visible = !isH;
    supplyCratesGroup.visible = !isH;
    botsGroup.visible = !isH;
    npcsGroup.visible = !isH;
    expWalkersGroup.visible = !isH;
    groundPlayersGroup.visible = !isH;
    for (const wk of expWalkers.values()) {
      if (isH) { wk.root.visible = false; wk.ik.group.visible = false; }
    }
    for (const b of botEntries.values()) b.ik.group.visible = !isH;
    stormPoints.visible = false;
    if (isH) {
      fpTools.root.visible = false;
      fpCarryGroup.visible = false;
      fpCarrySupplyGroup.visible = false;
    }

    orbitControls.enabled = isH;
    transformControls.enabled = isH;
    transformControls.visible = isH;

    if (!isH) {
      transformControls.detach();
      try { renderer.compile(scene, camera); } catch (e) {}
    } else {
      for (const wk of expWalkers.values()) stopIKLoops(wk.ik);
      for (const b of botEntries.values()) stopIKLoops(b.ik);
      hangarIK.hangarSolved = false;
      lastHangarRackCount = -1;
      curStormVis = 0;
      localSim.initialized = false;
      localSim.posSeq = -1;
      curTransferMist = 0;
      postTransferMist = 0;
      setZoomMode("none");
      camera.fov = 62;
      camera.updateProjectionMatrix();
      scene.background.setHex(0x22252a);
      scene.fog.color.setHex(0x22252a);
      scene.fog.density = 0.0028;
      focusHangarOn(null);
      if (selectedUid && hangarModuleGroups.has(selectedUid)) selectModule(selectedUid);
    }
  }

  // ==================== SHARED-MATERIAL BAKED LOOT CRATES ====================
  function addLootCrateVisual(c) {
    if (crateMeshes.has(c.id)) removeLootCrateVisual(c.id);
    const cg = new THREE.Group();
    cg.position.set(c.x, c.y, c.z);

    const rarity = c.topRarity || "common";
    const glowMat = getCrateGlowMat(rarity);
    const beamMat = getCrateBeamMat(rarity);
    const isBig = c.tier === "bot_wreck" || c.tier === "player_wreck" || c.tier === "walker_wreck" || c.tier === "kingdom_keep";
    const isSmall = c.tier === "npc_drop";
    const sc = isBig ? 1.38 : isSmall ? 0.72 : 0.96;

    const bodyHolder = new THREE.Group();
    bodyHolder.scale.setScalar(sc);
    addBakedCached(bodyHolder, "loot_crate_body", (st) => {
      addPart(st, UNIT_BOX, MAT_WOOD,  0, 0.55, 0, 1.5, 1.1, 1.2);
      addPart(st, UNIT_BOX, MAT_BRASS, 0, 1.12, 0, 1.58, 0.14, 1.28);
    });
    bodyHolder.matrixAutoUpdate = false;
    bodyHolder.updateMatrix();
    cg.add(bodyHolder);

    const glowMesh = addPart(cg, UNIT_BOX, glowMat, 0, 0.65 * sc, 0, 1.62 * sc, 0.26 * sc, 0.26 * sc);
    glowMesh.matrixAutoUpdate = false;
    glowMesh.updateMatrix();

    const isIndoor = c.tier === "kingdom_house" || c.tier === "kingdom_keep" || c.tier === "village" || c.tier === "village_high";
    const beamH = isIndoor ? 3.8 : isBig ? 24 : 9.5;
    const beam = new THREE.Mesh(UNIT_CYL, beamMat);
    beam.position.y = beamH * 0.5;
    beam.scale.set(0.18 * sc, beamH, 0.18 * sc);
    beam.matrixAutoUpdate = false;
    beam.updateMatrix();
    cg.add(beam);

    cg.matrixAutoUpdate = false;
    cg.updateMatrix();

    cg.userData.glowMesh = glowMesh;
    cg.userData.beamMesh = beam;
    cg.userData.topRarity = rarity;
    cg.userData.isIndoor = isIndoor;
    cg.userData.cullDistSq = (c.tier === "kingdom_keep" ? 115 : isIndoor ? 82 : 420) ** 2;
    cg.traverse((o) => {
      if (o.isMesh && o !== beam) {
        o.userData.crateId = c.id;
        o.userData.crateTier = c.tier;
        o.userData.topRarity = rarity;
      }
    });
    cratesGroup.add(cg);
    crateMeshes.set(c.id, cg);
  }

  function updateLootCrateVisual(c) {
    const cg = crateMeshes.get(c.id);
    if (!cg) { addLootCrateVisual(c); return; }
    const rarity = c.topRarity || "common";
    cg.userData.topRarity = rarity;
    if (cg.userData.glowMesh) cg.userData.glowMesh.material = getCrateGlowMat(rarity);
    if (cg.userData.beamMesh) cg.userData.beamMesh.material = getCrateBeamMat(rarity);
    cg.traverse((o) => { if (o.isMesh) o.userData.topRarity = rarity; });
  }

  function removeLootCrateVisual(cid) {
    const cg = crateMeshes.get(cid);
    if (cg) {
      cratesGroup.remove(cg);
      crateMeshes.delete(cid);
    }
  }

  // ==================== CASTLE VAULT LIVE LABEL SYNC ====================
  function syncVault(vaultState) {
    if (!activeVaultMesh || !vaultState) return;
    const sig = `${vaultState.checked ? 1 : 0}_${vaultState.cash}`;
    if (sig === lastVaultTagSig) return;
    lastVaultTagSig = sig;
    if (activeVaultMesh.userData.vaultTag) {
      activeVaultMesh.remove(activeVaultMesh.userData.vaultTag);
      disposeSprite(activeVaultMesh.userData.vaultTag);
    }
    const label = !vaultState.checked
      ? "CASTLE VAULT [HOLD F]"
      : vaultState.cash > 0
        ? `VAULT: ${vaultState.cash} DIRTY MONEY [HOLD F]`
        : "CASTLE VAULT (EMPTY)";
    const col = !vaultState.checked ? "#d4dce6" : vaultState.cash > 0 ? "#4ade80" : "#94a3b8";
    const sp = makeNameTag(label, col, 6.2, 1.0);
    sp.position.set(0, 3.45, 0);
    activeVaultMesh.add(sp);
    activeVaultMesh.userData.vaultTag = sp;
  }

  // ==================== INTERACTIVE HEAVY WORLD PROPS (BERTHA-X) ====================
  function syncWorldProps(propsList) {
    const seen = new Set();
    for (const pr of (propsList || [])) {
      seen.add(pr.id);
      let entry = worldPropMeshes.get(pr.id);
      if (!entry) {
        const mesh = buildBerthaWorldPropMesh(pr);
        worldPropsGroup.add(mesh);
        entry = { mesh, onWalkerId: null, lx: 0, ly: 0, lz: 0, rotY: 0, localRotY: 0 };
        worldPropMeshes.set(pr.id, entry);
      }
      entry.onWalkerId = pr.onWalkerId || null;
      entry.lx = pr.lx || 0;
      entry.ly = pr.ly || 0;
      entry.lz = pr.lz || 0;
      entry.rotY = pr.rotY || 0;
      if (entry.onWalkerId && expWalkers.has(entry.onWalkerId)) {
        const wk = expWalkers.get(entry.onWalkerId);
        entry.localRotY = wrapA(entry.rotY - (wk.lastWsObj ? wk.lastWsObj.yaw : wk.yaw));
      } else {
        entry.mesh.position.set(pr.x, pr.y, pr.z);
        entry.mesh.rotation.y = entry.rotY;
      }
    }
    for (const [pid, entry] of worldPropMeshes.entries()) {
      if (!seen.has(pid)) {
        worldPropsGroup.remove(entry.mesh);
        worldPropMeshes.delete(pid);
      }
    }
  }

  // ==================== PORTABLE SUPPLY CRATES (GREEN OUTLINE, NO BEAM) ====================
  function syncSupplyCrates(scList) {
    const seen = new Set();
    for (const sc of (scList || [])) {
      seen.add(sc.id);
      let entry = supplyCrateMeshes.get(sc.id);
      if (!entry) {
        const mesh = buildSupplyCrateWorldMesh(sc);
        supplyCratesGroup.add(mesh);
        entry = {
          mesh,
          onWalkerId: null, onRackUid: null,
          lx: 0, ly: 0, lz: 0, rotY: 0, localRotY: 0,
          slotCount: -1
        };
        supplyCrateMeshes.set(sc.id, entry);
      }

      const metaChanged =
        entry.slotCount !== (sc.slotCount || 0) ||
        entry.onWalkerId !== (sc.onWalkerId || null) ||
        entry.onRackUid !== (sc.onRackUid || null);

      entry.onWalkerId = sc.onWalkerId || null;
      entry.onRackUid = sc.onRackUid || null;
      entry.lx = sc.lx || 0;
      entry.ly = sc.ly || 0;
      entry.lz = sc.lz || 0;
      entry.rotY = sc.rotY || 0;
      entry.slotCount = sc.slotCount || 0;

      if (metaChanged) {
        entry.mesh.traverse((o) => {
          if (o.isMesh) {
            o.userData.slotCount = entry.slotCount;
            o.userData.maxSlots = sc.maxSlots || ODNR_CONFIG.supplyCrateSlots;
            o.userData.onWalkerId = entry.onWalkerId;
            o.userData.onRackUid = entry.onRackUid;
          }
        });
      }

      if (entry.onWalkerId && expWalkers.has(entry.onWalkerId)) {
        const wk = expWalkers.get(entry.onWalkerId);
        entry.localRotY = wrapA(entry.rotY - (wk.lastWsObj ? wk.lastWsObj.yaw : wk.yaw));
      } else {
        entry.mesh.position.set(sc.x, sc.y, sc.z);
        entry.mesh.rotation.y = entry.rotY;
      }
    }
    for (const [sid, entry] of supplyCrateMeshes.entries()) {
      if (!seen.has(sid)) {
        supplyCratesGroup.remove(entry.mesh);
        supplyCrateMeshes.delete(sid);
      }
    }
  }
  // ==================== CHUNKED + INTERIOR-LOD 2700x2700 3-BIOME WORLD BUILDER ====================
  function loadProceduralWorld(worldData) {
    activeWorldSeed = worldData.worldSeed || "DEFAULT";
    activeBiome = worldData.biome || BIOMES.desert;
    worldBuildings = Array.isArray(worldData.buildings) ? worldData.buildings : [];
    worldKingdom = worldData.kingdom || null;
    worldObstacles = Array.isArray(worldData.obstacles) ? worldData.obstacles : [];
    worldRadioTowers = Array.isArray(worldData.radioTowers) ? worldData.radioTowers : [];
    worldWrecks = Array.isArray(worldData.wrecks) ? worldData.wrecks : [];
    localSim.initialized = false;
    localSim.posSeq = -1;

    const bMats = getBiomeMaterials(activeBiome);
    stormPointsMat.color.setHex(activeBiome.stormParticleHex || 0xf97316);

    while (desertGroup.children.length > 0) desertGroup.remove(desertGroup.children[0]);
    while (interiorsGroup.children.length > 0) interiorsGroup.remove(interiorsGroup.children[0]);
    while (vaultGroup.children.length > 0) vaultGroup.remove(vaultGroup.children[0]);
    if (activeVaultMesh?.userData?.vaultTag) disposeSprite(activeVaultMesh.userData.vaultTag);
    activeVaultMesh = null;
    lastVaultTagSig = "";
    interiorEntries.length = 0;

    for (const g of worldDisposableGeos) g.dispose();
    worldDisposableGeos.length = 0;
    for (const sp of worldDisposableSprites) disposeSprite(sp);
    worldDisposableSprites.length = 0;

    for (const cid of Array.from(crateMeshes.keys())) removeLootCrateVisual(cid);
    for (const [, entry] of worldPropMeshes.entries()) worldPropsGroup.remove(entry.mesh);
    worldPropMeshes.clear();
    for (const [, entry] of supplyCrateMeshes.entries()) supplyCratesGroup.remove(entry.mesh);
    supplyCrateMeshes.clear();

    for (const b of botEntries.values()) {
      stopIKLoops(b.ik);
      botsGroup.remove(b.root); scene.remove(b.ik.group);
      disposeSprite(b.tag); if (b.smokeMat) b.smokeMat.dispose();
    }
    botEntries.clear();
    for (const n of npcEntries.values()) {
      npcsGroup.remove(n.root); disposeSprite(n.tag);
    }
    npcEntries.clear();

    for (const p of projectiles) fxGroup.remove(p.mesh);
    projectiles.length = 0;
    for (const b of bursts) { fxGroup.remove(b.mesh); b.mesh.material.dispose(); }
    bursts.length = 0;

    const size = ODNR_CONFIG.worldHalfSize * 2;
    const tGeo = new THREE.PlaneGeometry(size, size, 168, 168);
    tGeo.rotateX(-Math.PI * 0.5);
    const pos = tGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color(activeBiome.groundLow);
    const cHi  = new THREE.Color(activeBiome.groundHigh);
    const cCliff = new THREE.Color(activeBiome.cliffCol);
    const cStoneTop = new THREE.Color(activeBiome.stoneCol);
    const cT = new THREE.Color();
    const k = worldData.kingdom;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vz = pos.getZ(i);
      const h = getDesertHeight(vx, vz, activeWorldSeed);
      pos.setY(i, h);

      cT.copy(cLow).lerp(cHi, Math.max(0, Math.min(1, (h + 10) / 22)));
      if (k) {
        const kd = Math.hypot(vx - k.cx, vz - k.cz);
        if (kd < k.plateauR) cT.lerp(cStoneTop, 0.62);
        else if (kd < k.cliffSlopeR + 4) cT.lerp(cCliff, 0.82);
      }
      cols[i * 3] = cT.r; cols[i * 3 + 1] = cT.g; cols[i * 3 + 2] = cT.b;
    }
    pos.needsUpdate = true;
    tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    tGeo.computeVertexNormals();
    worldDisposableGeos.push(tGeo);

    const terrainMesh = new THREE.Mesh(
      tGeo,
      new THREE.MeshLambertMaterial({ map: bMats.groundTex, vertexColors: true })
    );
    terrainMesh.matrixAutoUpdate = false;
    terrainMesh.updateMatrix();
    desertGroup.add(terrainMesh);

    const staging = new THREE.Group();

    for (const ex of (worldData.extractions || [])) {
      const ringGeo = new THREE.RingGeometry(ex.radius - 1.8, ex.radius, 40);
      const ring = new THREE.Mesh(ringGeo, MAT_EXTRACT_RG);
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(ex.x, ex.y + 0.35, ex.z);
      staging.add(ring);
      worldDisposableGeos.push(ringGeo);

      addPart(staging, UNIT_CYL, MAT_BRASS, ex.x, ex.y + 5, ex.z, 2.6, 10, 2.6);
      const beam = new THREE.Mesh(UNIT_CYL, MAT_EXTRACT_BM);
      beam.position.set(ex.x, ex.y + 90, ex.z);
      beam.scale.set(2.4, 180, 2.4);
      staging.add(beam);

      const lbl = makeNameTag(`EXTRACT: ${ex.name.toUpperCase()}`, "#4ade80", 14, 2.3);
      lbl.position.set(ex.x, ex.y + 18, ex.z);
      staging.add(lbl);
      worldDisposableSprites.push(lbl);
    }

    for (const rd of (worldData.roads || [])) {
      const dx = rd.x2 - rd.x1, dz = rd.z2 - rd.z1;
      const len = Math.hypot(dx, dz);
      const mx = (rd.x1 + rd.x2) * 0.5, mz = (rd.z1 + rd.z2) * 0.5;
      const rotY = Math.atan2(dx, dz);
      const mat = rd.style === "cobble" ? bMats.roadCobbleMat : bMats.roadDirtMat;
      addPart(staging, UNIT_BOX, mat, mx, rd.y, mz, rd.width || 6.0, 0.16, len, 0, rotY, 0);
    }

    if (k) {
      const kStruct = buildCliffKingdomStructure(k, bMats, activeWorldSeed);
      kStruct.traverse((o) => { if (o.isSprite) worldDisposableSprites.push(o); });
      staging.add(kStruct);
    }
    for (const cr of (worldData.cranes || [])) staging.add(buildDecorativeCrane(cr));

    for (const v of (worldData.villages || [])) {
      const vy = v.y !== undefined ? v.y : getDesertHeight(v.x, v.z, activeWorldSeed);
      const lbl = makeNameTag(`${v.name.toUpperCase()}`, "#facc15", 13, 2.1);
      lbl.position.set(v.x, vy + 22, v.z);
      staging.add(lbl);
      worldDisposableSprites.push(lbl);
    }

    for (const b of (worldData.buildings || [])) {
      const built = buildFurnishedWorldBuilding(b, bMats);
      staging.add(built.exterior);
      if (built.interior && built.interior.children.length > 0) {
        const intGroup = new THREE.Group();
        bakeStaticGroupInto(built.interior, intGroup, worldDisposableGeos, true);
        intGroup.visible = false;
        interiorsGroup.add(intGroup);
        const maxDist = b.kind === "castle_keep" ? 105 : 68;
        interiorEntries.push({ group: intGroup, x: b.x, z: b.z, maxDistSq: maxDist * maxDist });
      }
    }

    if (worldData.castleVault) {
      activeVaultMesh = buildCastleVaultMesh(worldData.castleVault);
      vaultGroup.add(activeVaultMesh);
      syncVault(worldData.castleVault);
    }

    for (const rt of (worldData.radioTowers || [])) staging.add(buildRedWhiteIronTower(rt));

    for (const wr of (worldData.wrecks || [])) {
      const wg = new THREE.Group();
      wg.position.set(wr.x, wr.y + 1.2, wr.z);
      wg.rotation.set(0.14, wr.rotY, wr.tiltZ || 0.22);
      addPart(wg, UNIT_BOX, MAT_RUST_DARK, 0, 2.4, 0, 11.5, 0.9, 13.5);
      addPart(wg, UNIT_BOX, MAT_WW2_OLIVE, -1.5, 4.4, -1.0, 6.2, 3.2, 7.5);
      addPart(wg, UNIT_CYL, MAT_RUST, 2.5, 4.8, 3.5, 0.6, 4.2, 0.6, 0.3, 0, -0.4);
      for (const [lx, lz] of [[-6.5, -5.5], [6.5, -5.5], [-6.5, 5.5], [6.5, 5.5]]) {
        addPart(wg, UNIT_BOX, MAT_RUST_DARK, lx, 1.2, lz, 1.1, 6.2, 1.1, lz > 0 ? 0.8 : -0.8, 0, lx > 0 ? -0.9 : 0.9);
      }
      staging.add(wg);
    }

    for (const obs of (worldData.obstacles || [])) {
      const og = new THREE.Group();
      og.position.set(obs.x, obs.y, obs.z);
      og.rotation.y = obs.rotY;
      if (obs.kind === "scrap_tower") {
        addPart(og, UNIT_CYL, MAT_IRON, 0, obs.scale * 0.75, 0, obs.radius * 0.85, obs.scale * 1.6, obs.radius * 0.85);
        addPart(og, UNIT_TOR, MAT_BRASS, 0, obs.scale * 1.1, 0, obs.radius * 0.95, obs.radius * 0.95, obs.radius * 0.95, Math.PI * 0.5, 0, 0);
      } else if (obs.kind === "tree") {
        if (activeBiome.treeType === "cactus") {
          const h = obs.scale * 1.2;
          addPart(og, UNIT_CYL, MAT_CACTUS, 0, h * 0.5 - 0.3, 0, 0.62, h, 0.62);
          addPart(og, UNIT_CYL, MAT_CACTUS, -1.05, h * 0.62, 0, 0.38, 1.8, 0.38, 0, 0, Math.PI * 0.5);
          addPart(og, UNIT_CYL, MAT_CACTUS, -1.75, h * 0.78, 0, 0.38, 2.2, 0.38);
          addPart(og, UNIT_CYL, MAT_CACTUS,  0.95, h * 0.48, 0, 0.36, 1.6, 0.36, 0, 0, Math.PI * 0.5);
          addPart(og, UNIT_CYL, MAT_CACTUS,  1.60, h * 0.65, 0, 0.36, 2.0, 0.36);
        } else {
          const h = obs.scale * 1.8;
          addPart(og, UNIT_CYL, MAT_WOOD_D, 0, h * 0.25, 0, 0.52, h * 0.55, 0.52);
          addPart(og, UNIT_CONE, MAT_PINE_DARK, 0, h * 0.52, 0, obs.scale * 0.58, h * 0.46, obs.scale * 0.58);
          addPart(og, UNIT_CONE, MAT_PINE_DARK, 0, h * 0.78, 0, obs.scale * 0.44, h * 0.42, obs.scale * 0.44);
          addPart(og, UNIT_CONE, MAT_PINE_DARK, 0, h * 1.00, 0, obs.scale * 0.30, h * 0.36, obs.scale * 0.30);
          if (activeBiome.treeType === "snow_pine") {
            addPart(og, UNIT_CONE, MAT_SNOW_CAP, 0, h * 1.08, 0, obs.scale * 0.24, h * 0.24, obs.scale * 0.24);
          }
        }
      } else {
        addPart(og, UNIT_ROCK, bMats.rockMat, 0, obs.scale * 0.42 - 0.4, 0, obs.radius * 1.02, obs.scale * 0.88, obs.radius * 0.98);
        if (bMats.isSnow) {
          addPart(og, UNIT_SPH, MAT_SNOW_CAP, 0, obs.scale * 0.76, 0, obs.radius * 0.65, obs.scale * 0.24, obs.radius * 0.65);
        }
      }
      staging.add(og);
    }

    bakeStaticChunksInto(staging, desertGroup, worldDisposableGeos, 340);

    for (const c of (worldData.crates || [])) addLootCrateVisual(c);
    syncWorldProps(worldData.worldProps || []);
    syncSupplyCrates(worldData.supplyCrates || []);
    lastLodUpdateMs = 0;
  }

  // ==================== DISTANCE LOD PASS (THROTTLED EVERY ~140ms) ====================
  function updateWorldLOD(camX, camZ) {
    const zoomScale = zoomMode === "binoculars" ? 2.6 : zoomMode === "sniper" ? 1.85 : 1.0;

    for (let i = 0; i < interiorEntries.length; i++) {
      const ie = interiorEntries[i];
      const dx = ie.x - camX, dz = ie.z - camZ;
      ie.group.visible = (dx * dx + dz * dz) <= ie.maxDistSq;
    }

    if (activeVaultMesh) {
      const dx = activeVaultMesh.position.x - camX, dz = activeVaultMesh.position.z - camZ;
      activeVaultMesh.visible = (dx * dx + dz * dz) <= 115 * 115;
    }

    const crateZoomSq = zoomScale * zoomScale;
    for (const cg of crateMeshes.values()) {
      const dx = cg.position.x - camX, dz = cg.position.z - camZ;
      const limitSq = cg.userData.isIndoor ? cg.userData.cullDistSq : (cg.userData.cullDistSq * crateZoomSq);
      cg.visible = (dx * dx + dz * dz) <= limitSq;
    }

    const scCullSq = (260 * zoomScale) ** 2;
    for (const entry of supplyCrateMeshes.values()) {
      const dx = entry.mesh.position.x - camX, dz = entry.mesh.position.z - camZ;
      entry.mesh.visible = (dx * dx + dz * dz) <= scCullSq;
    }

    const npcVisDistSq = (zoomMode === "none" ? 270 : 620) ** 2;
    const npcTagDistSq = (zoomMode === "none" ? 95 : 280) ** 2;
    for (const npc of npcEntries.values()) {
      const dx = npc.x - camX, dz = npc.z - camZ;
      const dSq = dx * dx + dz * dz;
      const vis = dSq <= npcVisDistSq;
      npc.root.visible = vis;
      if (vis && npc.tag) npc.tag.visible = dSq <= npcTagDistSq;
    }
  }

  // ==================== SYNC BOTS, NPCS & PLAYERS ====================
  function syncBots(botsList) {
    const seen = new Set();
    const nowWall = Date.now();
    for (const b of (botsList || [])) {
      seen.add(b.id);
      let entry = botEntries.get(b.id);
      if (!entry) {
        const built = buildFortressBotVisual(b);
        botsGroup.add(built.root);
        const ik = createSpiderIKSet(scene);
        const alreadyDown = !b.alive && b.destroyedAt && (nowWall - b.destroyedAt) > 2500;
        entry = {
          ...built, ik,
          x: b.x, y: b.y, z: b.z, yaw: b.yaw,
          tx: b.x, ty: b.y, tz: b.z, tyaw: b.yaw,
          vFwd: b.vFwd, hp: b.hp, maxHp: b.maxHp,
          name: b.name, smokeColor: b.smokeColor,
          alive: Boolean(b.alive),
          ikAccum: 0,
          collapseT: alreadyDown ? 1 : 0,
          fallTiltX: b.fallTiltX || 0.24,
          fallTiltZ: b.fallTiltZ || 0.34
        };
        if (!entry.alive) {
          entry.tag.visible = false;
          entry.root.traverse((o) => { if (o.isMesh) delete o.userData.botId; });
        }
        botEntries.set(b.id, entry);
      } else {
        entry.tx = b.x; entry.ty = b.y; entry.tz = b.z; entry.tyaw = b.yaw; entry.vFwd = b.vFwd;
        entry.fallTiltX = b.fallTiltX || entry.fallTiltX;
        entry.fallTiltZ = b.fallTiltZ || entry.fallTiltZ;

        if (entry.alive && !b.alive) {
          entry.alive = false;
          stopIKLoops(entry.ik);
          entry.tag.visible = false;
          entry.root.traverse((o) => { if (o.isMesh) delete o.userData.botId; });
        } else if (entry.alive && entry.hp !== b.hp) {
          entry.hp = b.hp;
          entry.root.remove(entry.tag);
          disposeSprite(entry.tag);
          entry.tag = makeNameTag(`${b.name} (${b.hp}/${b.maxHp})`, b.smokeColor, 9.5, 1.8);
          entry.tag.position.set(0, deckH + 10.6, 0);
          entry.root.add(entry.tag);
        }
      }
    }
    for (const [id, entry] of botEntries.entries()) {
      if (!seen.has(id)) {
        stopIKLoops(entry.ik);
        botsGroup.remove(entry.root); scene.remove(entry.ik.group);
        disposeSprite(entry.tag); if (entry.smokeMat) entry.smokeMat.dispose();
        botEntries.delete(id);
      }
    }
  }

  function syncNpcs(npcsList) {
    const seen = new Set();
    for (const n of (npcsList || [])) {
      seen.add(n.id);
      let entry = npcEntries.get(n.id);
      if (!n.alive) {
        if (entry) {
          npcsGroup.remove(entry.root); disposeSprite(entry.tag);
          npcEntries.delete(n.id);
        }
        continue;
      }
      if (!entry) {
        const built = buildMedievalNpcRig(n);
        npcsGroup.add(built.root);
        entry = { ...built, x: n.x, y: n.y, z: n.z, yaw: n.yaw, tx: n.x, ty: n.y, tz: n.z, tyaw: n.yaw, spd: n.spd || 0, hp: n.hp, maxHp: n.maxHp, name: n.name };
        npcEntries.set(n.id, entry);
      } else {
        entry.tx = n.x; entry.ty = n.y; entry.tz = n.z; entry.tyaw = n.yaw; entry.spd = n.spd || 0;
        if (entry.hp !== n.hp) {
          entry.hp = n.hp;
          entry.root.remove(entry.tag);
          disposeSprite(entry.tag);
          entry.tag = makeNameTag(`${n.name} (${n.hp}/${n.maxHp})`, entry.tagCol, 4.8, 0.95);
          entry.tag.position.set(0, 2.95, 0);
          entry.root.add(entry.tag);
        }
      }
    }
    for (const [id, entry] of npcEntries.entries()) {
      if (!seen.has(id)) {
        npcsGroup.remove(entry.root); disposeSprite(entry.tag);
        npcEntries.delete(id);
      }
    }
  }

  function attachRigToParent(entry, onWalkerId) {
    if (entry.rig.root.parent) entry.rig.root.parent.remove(entry.rig.root);
    const wk = onWalkerId ? expWalkers.get(onWalkerId) : null;
    if (wk) wk.playersGroup.add(entry.rig.root);
    else groundPlayersGroup.add(entry.rig.root);
  }

  function syncPlayers(playersList, myId) {
    localPlayerId = myId;
    const seen = new Set();
    for (const p of (playersList || [])) {
      seen.add(p.id);
      let entry = playerRigs.get(p.id);
      if (!entry) {
        const rig = buildOutlawRig(p.name, p.id);
        entry = {
          rig, onWalkerId: p.onWalkerId, srvOnWalkerId: p.onWalkerId, dead: p.dead,
          lx: p.lx, ly: p.ly, lz: p.lz, tlx: p.lx, tly: p.ly, tlz: p.lz,
          wx: p.wx, wy: p.wy, wz: p.wz, twx: p.wx, twy: p.wy, twz: p.wz,
          yaw: p.yaw, tyaw: p.yaw, spd: p.spd || 0,
          weapon: p.weapon || "sniper",
          carryingPartId: p.carryingPartId || null,
          carryingSupplyCrate: Boolean(p.carryingSupplyCrate),
          stationUid: p.stationUid, stationType: p.stationType
        };
        attachRigToParent(entry, p.onWalkerId);
        playerRigs.set(p.id, entry);
      } else {
        entry.srvOnWalkerId = p.onWalkerId;
        if (p.id !== localPlayerId && entry.onWalkerId !== p.onWalkerId) {
          entry.onWalkerId = p.onWalkerId;
          attachRigToParent(entry, p.onWalkerId);
          entry.lx = p.lx; entry.ly = p.ly; entry.lz = p.lz;
          entry.wx = p.wx; entry.wy = p.wy; entry.wz = p.wz;
        }
        entry.dead = p.dead;
        entry.tlx = p.lx; entry.tly = p.ly; entry.tlz = p.lz;
        entry.twx = p.wx; entry.twy = p.wy; entry.twz = p.wz;
        entry.tyaw = p.yaw; entry.spd = p.spd || 0;
        entry.weapon = p.weapon || "sniper";
        entry.carryingPartId = p.carryingPartId || null;
        entry.carryingSupplyCrate = Boolean(p.carryingSupplyCrate);
        entry.stationUid = p.stationUid; entry.stationType = p.stationType;
      }
    }
    for (const [id, entry] of playerRigs.entries()) {
      if (!seen.has(id)) {
        if (entry.rig.root.parent) entry.rig.root.parent.remove(entry.rig.root);
        disposeSprite(entry.rig.tag);
        playerRigs.delete(id);
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const CENTER_NDC = new THREE.Vector2(0, 0);
  const pickNdc = new THREE.Vector2();
  const rayTargets = [];

  function pickHangarModule(clientX, clientY) {
    if (transformControls.dragging || !hangarRoot.visible) return null;
    const rect = canvas.getBoundingClientRect();
    pickNdc.set(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    raycaster.setFromCamera(pickNdc, camera);
    raycaster.far = 260;
    const hits = raycaster.intersectObjects(hangarDeckGroup.children, true);
    for (const h of hits) {
      if (!isObjVisible(h.object)) continue;
      if (h.object.userData && h.object.userData.modUid) return h.object.userData.modUid;
    }
    return null;
  }

  function raycastExpeditionCrosshair(isOnGround, allowPanels = false) {
    const farDist = zoomMode === "binoculars" ? 750 : zoomMode === "sniper" ? 480 : 340;
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = farDist;

    const cx = lastCamPos.x, cz = lastCamPos.z;
    rayTargets.length = 0;

    if (activeVaultMesh && activeVaultMesh.visible) {
      const dx = activeVaultMesh.position.x - cx, dz = activeVaultMesh.position.z - cz;
      if (dx * dx + dz * dz <= 10.5 * 10.5) rayTargets.push(activeVaultMesh);
    }

    for (const entry of worldPropMeshes.values()) {
      if (!entry.mesh.visible) continue;
      const dx = entry.mesh.position.x - cx, dz = entry.mesh.position.z - cz;
      if (dx * dx + dz * dz <= 10.5 * 10.5) rayTargets.push(entry.mesh);
    }

    for (const entry of supplyCrateMeshes.values()) {
      if (!entry.mesh.visible) continue;
      const dx = entry.mesh.position.x - cx, dz = entry.mesh.position.z - cz;
      if (dx * dx + dz * dz <= 10.5 * 10.5) rayTargets.push(entry.mesh);
    }

    for (const cg of crateMeshes.values()) {
      if (!cg.visible) continue;
      const dx = cg.position.x - cx, dz = cg.position.z - cz;
      if (dx * dx + dz * dz <= 14 * 14) rayTargets.push(cg);
    }

    const farSq = (farDist + 22) ** 2;
    for (const wk of expWalkers.values()) {
      if (!wk.root.visible) continue;
      const dx = wk.x - cx, dz = wk.z - cz;
      const dSq = dx * dx + dz * dz;
      if (!wk.destroyed && dSq <= 36 * 36) rayTargets.push(wk.deckGroup);
      if (wk.playersGroup.children.length > 0 && dSq <= farSq) rayTargets.push(wk.playersGroup);
    }

    if (groundPlayersGroup.children.length > 0) rayTargets.push(groundPlayersGroup);

    for (const npc of npcEntries.values()) {
      if (!npc.root.visible) continue;
      const dx = npc.x - cx, dz = npc.z - cz;
      if (dx * dx + dz * dz <= farSq) rayTargets.push(npc.root);
    }

    for (const bot of botEntries.values()) {
      if (!bot.alive) continue;
      const dx = bot.x - cx, dz = bot.z - cz;
      if (dx * dx + dz * dz <= farSq) rayTargets.push(bot.root);
    }

    if (rayTargets.length === 0) return null;

    const hits = raycaster.intersectObjects(rayTargets, true);
    for (const h of hits) {
      if (h.object.isSprite || !isObjVisible(h.object)) continue;
      const ud = h.object.userData || {};
      if (ud.vaultId && h.distance <= 8.6) {
        return { kind: "vault", vaultId: ud.vaultId, distance: h.distance };
      }
      if (ud.supplyCrateId && h.distance <= 8.2) {
        return {
          kind: "supply_crate",
          crateId: ud.supplyCrateId,
          slotCount: ud.slotCount || 0,
          maxSlots: ud.maxSlots || ODNR_CONFIG.supplyCrateSlots,
          onWalkerId: ud.onWalkerId || null,
          onRackUid: ud.onRackUid || null,
          distance: h.distance
        };
      }
      if (ud.worldPropId && h.distance <= 7.8) {
        return { kind: "world_prop", propId: ud.worldPropId, partId: ud.partId, name: ud.propName || "Bertha-X (420mm)", distance: h.distance };
      }
      if (ud.crateId && h.distance <= 11.5) {
        return { kind: "crate", crateId: ud.crateId, tier: ud.crateTier, topRarity: ud.topRarity, distance: h.distance };
      }
      if (ud.npcId) {
        return { kind: "npc", npcId: ud.npcId, name: ud.npcName || "Kingdom Guard", distance: h.distance };
      }
      if (ud.playerId && ud.playerId !== localPlayerId) {
        return { kind: "player", playerId: ud.playerId, distance: h.distance };
      }
      if (ud.modUid && !ud.walkerDestroyed) {
        if (ud.category === "panel" && !allowPanels) continue;
        const maxD = (ud.category === "ladder" && isOnGround) ? 11.5 : 8.0;
        if (h.distance <= maxD) {
          return {
            kind: "module", walkerId: ud.walkerId, uid: ud.modUid, partId: ud.partId,
            category: ud.category, ladderType: ud.ladderType, name: ud.name, distance: h.distance
          };
        }
      }
      if (ud.botId) return { kind: "bot", botId: ud.botId, distance: h.distance };
    }
    return null;
  }

  function spawnCannonShot(msg) {
    const startW = new THREE.Vector3(msg.wx, msg.wy, msg.wz);
    const cp = Math.cos(msg.aimPitch || 0), sp = Math.sin(msg.aimPitch || 0);
    const dir = new THREE.Vector3(-Math.sin(msg.aimYaw) * cp, sp, -Math.cos(msg.aimYaw) * cp).normalize();
    const isBertha = Boolean(msg.isBertha);
    const spd = msg.speed || (isBertha ? 120 : msg.isAuto ? 245 : 155);
    const gravity = msg.gravity || (isBertha ? 48 : msg.isAuto ? 17 : 25);

    const shell = buildNavalShellMesh(Boolean(msg.isAuto), Boolean(msg.isBot), msg.shellRarity || "common", isBertha);
    shell.position.copy(startW).addScaledVector(dir, isBertha ? 1.65 : msg.isAuto ? 2.6 : 2.3);
    tmpQuat.setFromUnitVectors(UP_Y, dir);
    shell.quaternion.copy(tmpQuat);
    fxGroup.add(shell);

    projectiles.push({ mesh: shell, vel: dir.multiplyScalar(spd), gravity, born: performance.now(), maxLifeMs: isBertha ? 9000 : 4800 });
    spawnBurst(
      shell.position,
      isBertha ? 0xd4dce6 : (msg.isBot ? 0xc084fc : 0xffd166),
      isBertha ? 4.8 : (msg.isAuto ? 1.35 : 2.4)
    );
  }

  function spawnBurst(pos, colHex = 0xf97316, maxScale = 5.0, lifeMs = 380) {
    const m = new THREE.Mesh(UNIT_SPH, new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.85 }));
    m.position.copy(pos);
    fxGroup.add(m);
    bursts.push({ mesh: m, born: performance.now(), maxScale, lifeMs });
  }

  function spawnExplosion(x, y, z, scale = 5.5, isBertha = false) {
    const p = new THREE.Vector3(x, y, z);
    if (isBertha) {
      spawnBurst(p, 0xe2e8f0, Math.max(14.0, scale * 1.15), 540);
      spawnBurst(p, 0xf97316, Math.max(10.5, scale * 0.82), 440);
    } else {
      spawnBurst(p, 0xf97316, scale, 380);
    }
  }

  function stepFX(nowMs, dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.vel.y -= (p.gravity || 26) * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.vel.lengthSq() > 0.01) {
        tmpDir.copy(p.vel).normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        p.mesh.quaternion.copy(tmpQuat);
      }
      const gy = getDesertHeight(p.mesh.position.x, p.mesh.position.z, activeWorldSeed);
      if (p.mesh.position.y <= gy + 0.3 || (nowMs - p.born) > (p.maxLifeMs || 4800)) {
        fxGroup.remove(p.mesh);
        projectiles.splice(i, 1);
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const age = (nowMs - b.born) / (b.lifeMs || 380);
      if (age >= 1) {
        fxGroup.remove(b.mesh);
        b.mesh.material.dispose();
        bursts.splice(i, 1);
      } else {
        b.mesh.scale.setScalar(0.5 + age * b.maxScale);
        b.mesh.material.opacity = (1 - age) * 0.85;
      }
    }
  }

  // ==================== WIND SHELTER COMPUTATION ====================
  function computeWindShelter(eyePos, myEntry, frame) {
    let shelter = 0;

    if (worldKingdom) {
      const kd = Math.hypot(eyePos.x - worldKingdom.cx, eyePos.z - worldKingdom.cz);
      if (kd <= worldKingdom.wallR + 1.0 && eyePos.y >= worldKingdom.topY - 2.0 && eyePos.y <= worldKingdom.topY + 12.0) {
        shelter = Math.max(shelter, 0.56);
      }
    }

    for (let i = 0; i < worldBuildings.length; i++) {
      const b = worldBuildings[i];
      const dx = eyePos.x - b.x, dz = eyePos.z - b.z;
      const maxR = b.radius + 1.0;
      if (dx * dx + dz * dz > maxR * maxR) continue;
      if (eyePos.y < b.y - 0.5 || eyePos.y > b.y + b.h + 0.4) continue;

      const c = Math.cos(b.rotY || 0), s = Math.sin(b.rotY || 0);
      const mx = dx * c - dz * s;
      const mz = dx * s + dz * c;
      if (Math.abs(mx) <= b.w * 0.5 + 0.15 && Math.abs(mz) <= b.d * 0.5 + 0.15) {
        const nearDoor = mz > (b.d * 0.5 - 1.3) && Math.abs(mx) < (b.doorW || 2.6) * 0.6;
        shelter = Math.max(shelter, nearDoor ? 0.65 : 0.92);
        break;
      }
    }

    if (myEntry && myEntry.onWalkerId && expWalkers.has(myEntry.onWalkerId)) {
      const wk = expWalkers.get(myEntry.onWalkerId);
      const ws = (frame?.walkers || []).find((w) => w.id === myEntry.onWalkerId);
      const wShelter = computeWalkerCabinShelter(wk, myEntry.lx, myEntry.ly, myEntry.lz, ws?.moduleHps, ws?.doorStates);
      shelter = Math.max(shelter, wShelter);
    }

    return shelter;
  }

  function wrapA(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function lerpA(a, b, t) { return wrapA(a + wrapA(b - a) * t); }

  // ==================== HANGAR RENDER (CONCRETE BAY + CAPTIVE RED BOT) ====================
  function renderHangar(nowMs, dt, smokeColorHex, hangarState = null) {
    orbitControls.update();
    fpTools.root.visible = false;
    fpCarryGroup.visible = false;
    fpCarrySupplyGroup.visible = false;

    hangarEnv.animateCaptiveRedBot(nowMs);

    const hasWalker = hangarState ? hangarState.hasWalker !== false : true;
    const isDestroyed = Boolean(hangarState?.destroyed);
    const liveHps = hangarState?.moduleHps || null;

    if (!hasWalker) {
      hangarRoot.visible = false;
      hangarIK.group.visible = false;
      hangarWarnGroup.visible = false;
      renderer.render(scene, camera);
      return;
    }

    hangarRoot.visible = true;
    hangarIK.group.visible = true;
    hangarWarnGroup.visible = !isDestroyed;
    hangarSmokeGroup.visible = !isDestroyed;
    hangarRackCratesGroup.visible = !isDestroyed;

    refreshHangarRackCrates(isDestroyed ? 0 : (hangarState?.rackCrates || 0));

    solveIKSet(hangarIK, hangarRoot, dt, 0, 0, activeWorldSeed, true);
    setGroupGhostVisual(hangarChassis, isDestroyed);
    setGroupGhostVisual(hangarIK.group, isDestroyed);

    for (const entry of hangarModuleGroups.values()) {
      const maxHp = entry.spec.hp || 100;
      const curHp = isDestroyed ? 0 : (liveHps ? (liveHps[entry.mod.uid] ?? maxHp) : maxHp);
      const broken = isDestroyed || curHp <= 0;

      entry.group.visible = true;
      setModuleGhostVisual(entry.group, broken);

      if (entry.group.userData.flywheel && !broken) {
        entry.group.userData.flywheel.rotation.z += dt * 3.5;
      }
      if (entry.group.userData.miniBotAnim && !broken) {
        animateMiniFortressBot(entry.group.userData.miniBotAnim, nowMs);
      }
      if (entry.group.userData.dmgBeacon) {
        if (!isDestroyed && curHp < maxHp) {
          entry.group.userData.dmgBeacon.visible = true;
          entry.group.userData.dmgBeacon.material = broken ? MAT_DMG_BROKEN : MAT_DMG_WARN;
          const pulse = 0.25 + Math.abs(Math.sin(nowMs * (broken ? 0.012 : 0.005))) * 0.25;
          entry.group.userData.dmgBeacon.scale.setScalar(broken ? pulse + 0.16 : pulse);
        } else {
          entry.group.userData.dmgBeacon.visible = false;
        }
      }
      if (entry.group.userData.doorLeaf) entry.group.userData.doorLeaf.rotation.y = 0;
    }

    if (!isDestroyed && hangarEngineStacks.length > 0) {
      if (smokeColorHex) hangarSmokeMat.color.set(smokeColorHex);
      const st = hangarEngineStacks[0];
      for (const sp of hangarSmokePuffs) {
        const cyc = ((nowMs * 0.00042 + sp.offset) % 1);
        sp.mesh.position.set(st.x + Math.sin(cyc * 5) * 0.8, st.y + cyc * 11.5, st.z);
        sp.mesh.scale.setScalar(0.5 + cyc * 1.6);
      }
    }

    renderer.render(scene, camera);
  }

  // ==================== EXPEDITION RENDER (ANTI-ESP + 60FPS FADE-IN/OUT MOTION) ====================
  function renderExpedition(nowMs, dt, frame, localYaw, aimPitch, localWeapon = "sniper", localKeys = null) {
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, 16 * dt);
      camera.updateProjectionMatrix();
    }

    if (postTransferMist > 0) {
      postTransferMist = Math.max(0, postTransferMist - dt * 0.26);
    }

    const targetStorm = Math.max(0, Math.min(1, Number(frame.stormIntensity) || (frame.stormActive ? 1 : 0)));
    const targetTransfer = Math.max(postTransferMist, Math.max(0, Math.min(1, Number(frame.transferFog) || 0)));

    curStormVis += (targetStorm - curStormVis) * Math.min(1, 3.2 * dt);
    curTransferMist += (targetTransfer - curTransferMist) * Math.min(1, 4.0 * dt);

    skyColorTmp.setHex(activeBiome.skyHex || 0xc99c63);
    stormColorTmp.setHex(activeBiome.stormSkyHex || 0x9a4a1a);
    if (curStormVis > 0.001) skyColorTmp.lerp(stormColorTmp, curStormVis);
    if (curTransferMist > 0.001) skyColorTmp.lerp(transferMistColor, curTransferMist * 0.92);

    scene.background.copy(skyColorTmp);
    scene.fog.color.copy(skyColorTmp);

    const baseFog = zoomMode === "binoculars" ? 0.00024 : zoomMode === "sniper" ? 0.00044 : 0.00072;
    const stormFog = baseFog + (0.0074 - baseFog) * curStormVis;
    const transferFogDensity = baseFog + (0.026 - baseFog) * (curTransferMist * curTransferMist);
    scene.fog.density = Math.max(stormFog, transferFogDensity);

    const showStormParticles = curStormVis > 0.04;
    stormPoints.visible = showStormParticles;
    if (showStormParticles) stormPointsMat.opacity = 0.78 * curStormVis;

    const s = 1 - Math.exp(-12 * dt);
    const wkLerp = 1 - Math.exp(-13 * dt);
    const doorLerp = 1 - Math.exp(-12 * dt);
    const nowWall = Date.now();
    const localRigEntry = playerRigs.get(localPlayerId);
    const myCurrentWalkerId = localRigEntry ? localRigEntry.onWalkerId : null;
    const camX = lastCamPos.x, camZ = lastCamPos.z;

    // 1. Update All Visible Walkers (Anti-ESP: hide Walkers outside server vision radius)
    const visibleWalkerIds = new Set();
    for (const ws of (frame.walkers || [])) {
      const wk = expWalkers.get(ws.id);
      if (!wk) continue;
      visibleWalkerIds.add(ws.id);
      wk.root.visible = true;
      wk.ik.group.visible = true;

      if (ws !== wk.lastWsObj) {
        wk.lastWsObj = ws;
        wk.tx = ws.x; wk.ty = ws.y; wk.tz = ws.z; wk.tyaw = ws.yaw;
        wk.vFwd = ws.vFwd || 0;
        wk.vStrafe = ws.vStrafe || 0;
        wk.angVel = ws.angVel || 0;
        wk.sincePacket = 0;
        if (!wk.poseInitialized || ws.destroyed) {
          wk.x = ws.x; wk.y = ws.y; wk.z = ws.z; wk.yaw = ws.yaw;
          wk.poseInitialized = true;
        }
      } else if (!ws.destroyed && wk.sincePacket < 0.35) {
        wk.sincePacket += dt;
        const pVx = (-Math.sin(wk.tyaw)) * wk.vFwd + (Math.cos(wk.tyaw)) * wk.vStrafe;
        const pVz = (-Math.cos(wk.tyaw)) * wk.vFwd + (-Math.sin(wk.tyaw)) * wk.vStrafe;
        wk.tx += pVx * dt;
        wk.tz += pVz * dt;
        wk.tyaw = wrapA(wk.tyaw + wk.angVel * dt);
      }

      const isMySquadWalker = ws.id === frame.homeWalkerId;
      const hps = ws.moduleHps || {};
      const distSq = (wk.x - camX) * (wk.x - camX) + (wk.z - camZ) * (wk.z - camZ);

      if (ws.destroyed) {
        if (!wk.destroyed) {
          wk.destroyed = true;
          stopIKLoops(wk.ik);
          wk.fallTiltX = ws.fallTiltX || 0.24;
          wk.fallTiltZ = ws.fallTiltZ || 0.34;
          if (ws.destroyedAt && (nowWall - ws.destroyedAt) > 2500) wk.collapseT = 1;
          wk.deckGroup.traverse((o) => { if (o.isMesh) o.userData.walkerDestroyed = true; });
        }
        wk.collapseT = Math.min(1, wk.collapseT + dt * 0.85);
        const drop = Math.min(1, wk.collapseT * wk.collapseT);
        wk.root.position.set(ws.x, ws.y - drop * (deckH * 0.66), ws.z);
        wk.root.rotation.set(wk.fallTiltX * drop, ws.yaw, wk.fallTiltZ * drop);
        solveIKSet(wk.ik, wk.root, dt, 0, 0, activeWorldSeed, false, null, true);

        for (const entry of wk.moduleGroups.values()) {
          const curHp = hps[entry.mod.uid] ?? (entry.spec.hp || 100);
          entry.group.visible = curHp > 0 || isMySquadWalker;
          if (entry.group.userData.dmgBeacon) entry.group.userData.dmgBeacon.visible = false;
        }

        wk.smokeMat.color.set("#18181b");
        for (let i = 0; i < wk.smokePuffs.length; i++) {
          const sp = wk.smokePuffs[i];
          const st = wk.engineStacks[i % wk.engineStacks.length];
          const cyc = ((nowMs * 0.00024 + sp.offset) % 1);
          sp.mesh.position.set(st.x + Math.sin(cyc * 5 + i) * (1.0 + cyc * 2.6), st.y + cyc * 14.0, st.z + cyc * 1.8);
          sp.mesh.scale.setScalar(0.85 + cyc * 2.4);
        }
        continue;
      }

      if (Math.hypot(wk.tx - wk.x, wk.tz - wk.z) > 18) {
        wk.x = wk.tx; wk.z = wk.tz; wk.yaw = wk.tyaw;
      } else {
        wk.x += (wk.tx - wk.x) * wkLerp;
        wk.z += (wk.tz - wk.z) * wkLerp;
        wk.yaw = lerpA(wk.yaw, wk.tyaw, wkLerp);
      }
      wk.y = getDesertHeight(wk.x, wk.z, activeWorldSeed);

      wk.root.position.set(wk.x, wk.y, wk.z);
      wk.root.rotation.set(0, wk.yaw, 0);

      const curVx = (-Math.sin(wk.yaw)) * wk.vFwd + (Math.cos(wk.yaw)) * wk.vStrafe;
      const curVz = (-Math.cos(wk.yaw)) * wk.vFwd + (-Math.sin(wk.yaw)) * wk.vStrafe;

      const isExternalWalker = ws.id !== myCurrentWalkerId;
      const farWalker = isExternalWalker && distSq > 220 * 220;
      wk.ikAccum += dt;
      if (!farWalker || wk.ikAccum >= 0.055) {
        const ikDt = farWalker ? wk.ikAccum : dt;
        wk.ikAccum = 0;
        solveIKSet(
          wk.ik, wk.root, ikDt, curVx, curVz, activeWorldSeed, false,
          callbacks.onLegStep, false, ws.maxSpeed || 18, callbacks.onLegArtStart, lastCamPos, isExternalWalker
        );
      }

      const doors = ws.doorStates || {};
      const hornPlaying = Boolean(ws.hornActive && ws.hornStyle === "musical");
      const nearDetail = distSq <= 110 * 110;

      for (const entry of wk.moduleGroups.values()) {
        const ud = entry.group.userData;
        const maxHp = entry.spec.hp || 100;
        const curHp = hps[entry.mod.uid] ?? maxHp;
        const broken = curHp <= 0;

        if (broken && !isMySquadWalker) {
          entry.group.visible = false;
          continue;
        }
        entry.group.visible = true;
        setModuleGhostVisual(entry.group, broken);

        if (ud.miniBotAnim && !broken && nearDetail) {
          animateMiniFortressBot(ud.miniBotAnim, nowMs);
        }
        if (ud.hornPipes && nearDetail) {
          if (hornPlaying && !broken) {
            const vib = 1 + Math.sin(nowMs * 0.032) * 0.06;
            ud.hornPipes.scale.set(1, vib, 1);
          } else {
            ud.hornPipes.scale.set(1, 1, 1);
          }
        }
        if (ud.dmgBeacon) {
          if (curHp < maxHp && (isMySquadWalker || !broken)) {
            ud.dmgBeacon.visible = true;
            ud.dmgBeacon.material = broken ? MAT_DMG_BROKEN : MAT_DMG_WARN;
            const pulse = 0.25 + Math.abs(Math.sin(nowMs * (broken ? 0.012 : 0.005))) * 0.25;
            ud.dmgBeacon.scale.setScalar(broken ? pulse + 0.16 : pulse);
          } else {
            ud.dmgBeacon.visible = false;
          }
        }
        if (ud.doorLeaf) {
          const targetRot = (doors[entry.mod.uid] || broken) ? -1.55 : 0;
          if (Math.abs(targetRot - ud.doorLeaf.rotation.y) > 0.002) {
            ud.doorLeaf.rotation.y += (targetRot - ud.doorLeaf.rotation.y) * doorLerp;
          }
        }
        if (ud.flywheel && !broken && nearDetail) ud.flywheel.rotation.z += dt * 5.0;
        if (ud.wheelGroup && nearDetail) ud.wheelGroup.rotation.z = -(ws.helmTurn || 0) * 2.2;
        if (ud.leverGroup && nearDetail) ud.leverGroup.rotation.x = -(ws.throttle || 0) * 0.35;
        if (ud.turretYaw && localRigEntry && localRigEntry.onWalkerId === ws.id && localRigEntry.stationUid === entry.mod.uid) {
          ud.turretYaw.rotation.y = clampCannonRelativeYaw(localYaw - entry.group.rotation.y);
          const maxPitch = ud.isBertha ? 0.92 : 0.68;
          ud.barrelPitch.rotation.x = Math.max(-0.35, Math.min(maxPitch, aimPitch));
        }
      }

      const engAlive = (ws.aliveEngineCount ?? 1) > 0;
      wk.smokeMat.color.set(engAlive ? (ws.smokeColor || "#4ade80") : "#27272a");
      for (let i = 0; i < wk.smokePuffs.length; i++) {
        const sp = wk.smokePuffs[i];
        const st = wk.engineStacks[i % wk.engineStacks.length];
        const cyc = ((nowMs * 0.00038 + sp.offset) % 1);
        sp.mesh.position.set(st.x + Math.sin(cyc * 7 + i) * (1.2 + cyc * 3.4), st.y + cyc * 22.0, st.z + cyc * 3.2);
        sp.mesh.scale.setScalar(0.65 + cyc * 2.8);
      }
    }

    for (const [wid, wk] of expWalkers.entries()) {
      if (!visibleWalkerIds.has(wid)) {
        wk.root.visible = false;
        wk.ik.group.visible = false;
        wk.poseInitialized = false;
        stopIKLoops(wk.ik);
      }
    }

    // Keep deck-attached Bertha-X props & Supply Crates smoothly glued to their moving Walker
    for (const entry of worldPropMeshes.values()) {
      if (!entry.onWalkerId) continue;
      const wk = expWalkers.get(entry.onWalkerId);
      if (!wk || wk.destroyed) continue;
      const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
      entry.mesh.position.set(
        wk.x + entry.lx * c + entry.lz * sn,
        wk.y + deckH + entry.ly,
        wk.z - entry.lx * sn + entry.lz * c
      );
      entry.mesh.rotation.y = wrapA(wk.yaw + entry.localRotY);
    }

    for (const entry of supplyCrateMeshes.values()) {
      if (!entry.onWalkerId) continue;
      const wk = expWalkers.get(entry.onWalkerId);
      if (!wk || wk.destroyed) continue;
      const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
      entry.mesh.position.set(
        wk.x + entry.lx * c + entry.lz * sn,
        wk.y + deckH + entry.ly,
        wk.z - entry.lx * sn + entry.lz * c
      );
      entry.mesh.rotation.y = wrapA(wk.yaw + entry.localRotY);
    }

    // 2. Update Fortress Bots
    for (const bot of botEntries.values()) {
      const distSq = (bot.x - camX) * (bot.x - camX) + (bot.z - camZ) * (bot.z - camZ);
      if (!bot.alive) {
        if (bot.collapseT < 1) {
          bot.collapseT = Math.min(1, bot.collapseT + dt * 0.85);
          const drop = Math.min(1, bot.collapseT * bot.collapseT);
          bot.root.position.set(bot.x, bot.y - drop * (deckH * 0.66), bot.z);
          bot.root.rotation.set(bot.fallTiltX * drop, bot.yaw, bot.fallTiltZ * drop);
          solveIKSet(bot.ik, bot.root, dt, 0, 0, activeWorldSeed, false, null, true);
        }
        bot.smokeMat.color.set("#18181b");
        for (let i = 0; i < bot.smokePuffs.length; i++) {
          const sp = bot.smokePuffs[i];
          const cyc = ((nowMs * 0.00024 + sp.offset) % 1);
          sp.mesh.position.set(bot.stackPos.x + Math.sin(cyc * 5 + i) * (1.0 + cyc * 2.4), bot.stackPos.y + cyc * 14.0, bot.stackPos.z + cyc * 1.8);
          sp.mesh.scale.setScalar(0.85 + cyc * 2.4);
        }
        continue;
      }

      bot.x += (bot.tx - bot.x) * s; bot.y += (bot.ty - bot.y) * s; bot.z += (bot.tz - bot.z) * s;
      bot.yaw = lerpA(bot.yaw, bot.tyaw, s);
      bot.root.position.set(bot.x, bot.y, bot.z);
      bot.root.rotation.set(0, bot.yaw, 0);

      const farBot = distSq > 220 * 220;
      bot.ikAccum += dt;
      if (!farBot || bot.ikAccum >= 0.055) {
        const ikDt = farBot ? bot.ikAccum : dt;
        bot.ikAccum = 0;
        solveIKSet(
          bot.ik, bot.root, ikDt,
          (-Math.sin(bot.yaw)) * (bot.vFwd || 0), (-Math.cos(bot.yaw)) * (bot.vFwd || 0),
          activeWorldSeed, false, callbacks.onLegStep, false, 12, callbacks.onLegArtStart, lastCamPos, true
        );
      }

      for (let i = 0; i < bot.smokePuffs.length; i++) {
        const sp = bot.smokePuffs[i];
        const cyc = ((nowMs * 0.00036 + sp.offset) % 1);
        sp.mesh.position.set(bot.stackPos.x + Math.sin(cyc * 6 + i) * (1.4 + cyc * 3.8), bot.stackPos.y + cyc * 23.0, bot.stackPos.z + cyc * 3.5);
        sp.mesh.scale.setScalar(0.75 + cyc * 3.0);
      }
    }

    // 3. Update Medieval Kingdom NPCs (with animated arms!)
    for (const npc of npcEntries.values()) {
      npc.x += (npc.tx - npc.x) * s; npc.y += (npc.ty - npc.y) * s; npc.z += (npc.tz - npc.z) * s;
      npc.yaw = lerpA(npc.yaw, npc.tyaw, s);
      if (!npc.root.visible) continue;
      npc.root.position.set(npc.x, npc.y, npc.z);
      npc.body.rotation.y = npc.yaw;
      const sw = npc.spd > 1 ? Math.sin(nowMs * 0.014) * 0.65 : 0;
      npc.legL.rotation.x = sw; npc.legR.rotation.x = -sw;
      if (npc.armL) npc.armL.rotation.x = -sw * 0.45;
      if (npc.armR) npc.armR.rotation.x = sw * 0.35;
    }

    // 4. Update Players (Client-Driven 60FPS Motion with Smooth Fade-In & Short Fade-Out)
    let myEntry = null;
    let overrideWorldYaw = null;
    const srvPosSeq = frame.myPosSeq || 1;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 42;

    for (const [id, entry] of playerRigs.entries()) {
      if (id === localPlayerId) {
        myEntry = entry;
        const mustSnap = !localSim.initialized || localSim.posSeq !== srvPosSeq || entry.dead || Boolean(entry.stationType);
        if (mustSnap) {
          localSim.initialized = true;
          localSim.posSeq = srvPosSeq;
          localSim.onWalkerId = entry.srvOnWalkerId || null;
          localSim.lx = entry.tlx; localSim.ly = entry.tly; localSim.lz = entry.tlz;
          localSim.wx = entry.twx; localSim.wy = entry.twy; localSim.wz = entry.twz;
          localSim.lvx = 0; localSim.lvz = 0; localSim.wvx = 0; localSim.wvz = 0;
          localSim.vy = 0; localSim.grounded = true; localSim.spd = 0;
          localSim.yaw = localYaw;
        } else {
          const kIn = localKeys || {};
          const fwd = (kIn.up ? 1 : 0) - (kIn.down ? 1 : 0);
          const str = (kIn.right ? 1 : 0) - (kIn.left ? 1 : 0);
          const hasMove = fwd !== 0 || str !== 0;

          const cBertha = Boolean(entry.carryingPartId);
          const cSupply = Boolean(entry.carryingSupplyCrate);
          const baseW = cBertha ? 5.4 : 11.5;
          const baseS = cBertha ? 7.6 : cSupply ? 11.5 : 17.5;
          const jumpImp = cBertha ? 8.4 : 10.6;
          const tgtSpd = kIn.sprint ? baseS : baseW;

          let curWk = localSim.onWalkerId ? expWalkers.get(localSim.onWalkerId) : null;
          if (curWk && curWk.destroyed) {
            const oldWid = localSim.onWalkerId;
            const c = Math.cos(curWk.yaw), sn = Math.sin(curWk.yaw);
            localSim.wx = curWk.x + localSim.lx * c + localSim.lz * sn;
            localSim.wz = curWk.z - localSim.lx * sn + localSim.lz * c;
            localSim.wy = curWk.y + deckH + localSim.ly;
            localSim.onWalkerId = null;
            localSim.grounded = false;
            overrideWorldYaw = wrapA(curWk.yaw + localYaw);
            if (callbacks.onLocalWalkerChange) callbacks.onLocalWalkerChange(oldWid, null, curWk.yaw, 0);
            curWk = null;
          }

          if (curWk) {
            const hps = curWk.lastWsObj?.moduleHps || null;
            const doors = curWk.lastWsObj?.doorStates || null;
            if (kIn.jump && localSim.grounded) { localSim.vy = jumpImp; localSim.grounded = false; }
            localSim.vy -= 26.0 * dt;
            const nextLy = localSim.ly + localSim.vy * dt;
            if (localSim.vy > 0 && isLocalBlockedOnDeck(localSim.lx, nextLy, localSim.lz, curWk.blueprint, hps, doors)) {
              localSim.vy = 0;
            } else {
              localSim.ly = nextLy;
            }

            let tvx = 0, tvz = 0;
            if (hasMove) {
              const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
              tvx = (-Math.sin(localYaw) * nf + Math.cos(localYaw) * ns) * tgtSpd;
              tvz = (-Math.cos(localYaw) * nf - Math.sin(localYaw) * ns) * tgtSpd;
            }
            const deckRate = localSim.grounded ? (hasMove ? PLAYER_ACCEL_RATE : PLAYER_DECEL_RATE) : 2.6;
            const a = 1 - Math.exp(-deckRate * dt);
            localSim.lvx += (tvx - localSim.lvx) * a;
            localSim.lvz += (tvz - localSim.lvz) * a;
            if (localSim.grounded && !hasMove && Math.hypot(localSim.lvx, localSim.lvz) < 0.18) {
              localSim.lvx = 0; localSim.lvz = 0;
            }

            let moveDlx = 0, moveDlz = 0;
            const dlx = localSim.lvx * dt, dlz = localSim.lvz * dt;
            if (Math.abs(dlx) > 1e-4 || Math.abs(dlz) > 1e-4) {
              const stepYAt = (tx, tz) => {
                if (!localSim.grounded) return localSim.ly;
                const fy = getWalkerFloorHeightAt(tx, localSim.ly, tz, curWk.blueprint, hps);
                return (fy !== null && fy > localSim.ly && (fy - localSim.ly) <= 1.15) ? fy : localSim.ly;
              };
              if (!isLocalBlockedOnDeck(localSim.lx + dlx, stepYAt(localSim.lx + dlx, localSim.lz + dlz), localSim.lz + dlz, curWk.blueprint, hps, doors)) {
                localSim.lx += dlx; localSim.lz += dlz; moveDlx = localSim.lvx; moveDlz = localSim.lvz;
              } else if (!isLocalBlockedOnDeck(localSim.lx + dlx, stepYAt(localSim.lx + dlx, localSim.lz), localSim.lz, curWk.blueprint, hps, doors)) {
                localSim.lx += dlx; moveDlx = localSim.lvx; localSim.lvz = 0;
              } else if (!isLocalBlockedOnDeck(localSim.lx, stepYAt(localSim.lx, localSim.lz + dlz), localSim.lz + dlz, curWk.blueprint, hps, doors)) {
                localSim.lz += dlz; moveDlz = localSim.lvz; localSim.lvx = 0;
              } else {
                localSim.lvx = 0; localSim.lvz = 0;
              }
            }
            localSim.spd = Math.hypot(moveDlx, moveDlz);
            localSim.yaw = localYaw;

            const floorY = getWalkerFloorHeightAt(localSim.lx, localSim.ly, localSim.lz, curWk.blueprint, hps);
            const c = Math.cos(curWk.yaw), sn = Math.sin(curWk.yaw);
            localSim.wx = curWk.x + localSim.lx * c + localSim.lz * sn;
            localSim.wz = curWk.z - localSim.lx * sn + localSim.lz * c;
            localSim.wy = curWk.y + deckH + localSim.ly;

            if (floorY !== null) {
              if (localSim.vy <= 0 && localSim.ly <= floorY + 0.15) {
                localSim.ly = floorY; localSim.vy = 0; localSim.grounded = true;
              } else if (localSim.grounded && Math.abs(floorY - localSim.ly) <= 1.15) {
                localSim.ly = floorY; localSim.vy = 0;
              }
              localSim.wy = curWk.y + deckH + localSim.ly;
            } else {
              const oldWid = localSim.onWalkerId;
              const wvx = (-Math.sin(curWk.yaw)) * (curWk.vFwd || 0) + (Math.cos(curWk.yaw)) * (curWk.vStrafe || 0);
              const wvz = (-Math.cos(curWk.yaw)) * (curWk.vFwd || 0) + (-Math.sin(curWk.yaw)) * (curWk.vStrafe || 0);
              localSim.wvx = wvx + moveDlx * c + moveDlz * sn;
              localSim.wvz = wvz - moveDlx * sn + moveDlz * c;
              localSim.lvx = 0; localSim.lvz = 0;
              localSim.onWalkerId = null; localSim.grounded = false;
              overrideWorldYaw = wrapA(curWk.yaw + localYaw);
              localSim.yaw = overrideWorldYaw;
              if (callbacks.onLocalWalkerChange) callbacks.onLocalWalkerChange(oldWid, null, curWk.yaw, 0);
            }
          } else {
            if (kIn.jump && localSim.grounded) { localSim.vy = jumpImp; localSim.grounded = false; }

            let ivx = 0, ivz = 0;
            if (hasMove) {
              const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
              ivx = (-Math.sin(localYaw) * nf + Math.cos(localYaw) * ns) * tgtSpd;
              ivz = (-Math.cos(localYaw) * nf - Math.sin(localYaw) * ns) * tgtSpd;
            }
            const groundRate = localSim.grounded ? (hasMove ? PLAYER_ACCEL_RATE : PLAYER_DECEL_RATE) : 2.2;
            const a = 1 - Math.exp(-groundRate * dt);
            localSim.wvx += (ivx - localSim.wvx) * a;
            localSim.wvz += (ivz - localSim.wvz) * a;
            if (localSim.grounded && !hasMove && Math.hypot(localSim.wvx, localSim.wvz) < 0.18) {
              localSim.wvx = 0; localSim.wvz = 0;
            }

            localSim.spd = Math.hypot(localSim.wvx, localSim.wvz);
            localSim.vy -= 26.0 * dt;
            localSim.wx += localSim.wvx * dt;
            localSim.wz += localSim.wvz * dt;
            localSim.wy += localSim.vy * dt;
            localSim.yaw = localYaw;

            let landedOnWk = false;
            if (!localSim.grounded && localSim.vy <= 0) {
              for (const wk of expWalkers.values()) {
                if (wk.destroyed || !wk.root.visible) continue;
                const rad = (wk.blueprint ? 18 : 14);
                if (Math.hypot(localSim.wx - wk.x, localSim.wz - wk.z) > rad + 2.0) continue;
                const relX = localSim.wx - wk.x, relZ = localSim.wz - wk.z;
                const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
                const lx = relX * c - relZ * sn, lz = relX * sn + relZ * c;
                const ly = localSim.wy - (wk.y + deckH);
                if (ly < -1.2) continue;
                const floorY = getWalkerFloorHeightAt(lx, ly + 0.5, lz, wk.blueprint, wk.lastWsObj?.moduleHps || null);
                if (floorY !== null && ly <= floorY + 0.45 && ly >= floorY - 1.6) {
                  localSim.onWalkerId = wk.id;
                  localSim.lx = lx; localSim.ly = floorY; localSim.lz = lz;
                  localSim.wy = wk.y + deckH + floorY;
                  localSim.vy = 0; localSim.grounded = true;
                  localSim.wvx = 0; localSim.wvz = 0; localSim.lvx = 0; localSim.lvz = 0;
                  overrideWorldYaw = localYaw;
                  localSim.yaw = wrapA(localYaw - wk.yaw);
                  if (callbacks.onLocalWalkerChange) callbacks.onLocalWalkerChange(null, wk.id, 0, wk.yaw);
                  landedOnWk = true;
                  break;
                }
              }
            }

            if (!landedOnWk) {
              for (let bi = 0; bi < worldBuildings.length; bi++) {
                const b = worldBuildings[bi];
                const dx = localSim.wx - b.x, dz = localSim.wz - b.z;
                if (dx * dx + dz * dz < (b.radius + 1.5) ** 2) {
                  const res = resolveOnFootBuildingCollision(localSim.wx, localSim.wz, localSim.wy, b, 0.45);
                  localSim.wx = res.x; localSim.wz = res.z;
                }
              }
              if (worldKingdom) {
                const kr = resolveKingdomWallCollision(localSim.wx, localSim.wz, localSim.wy, worldKingdom, 0.55);
                if (kr.hit) { localSim.wx = kr.x; localSim.wz = kr.z; }
                const rr = resolveKingdomRampCollision(localSim.wx, localSim.wz, localSim.wy, worldKingdom, 0.50);
                if (rr.hit) { localSim.wx = rr.x; localSim.wz = rr.z; }
              }
              for (let oi = 0; oi < worldObstacles.length; oi++) {
                const o = worldObstacles[oi];
                const dx = localSim.wx - o.x, dz = localSim.wz - o.z, md = o.radius + 0.7;
                if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; localSim.wx = o.x + (dx / d) * md; localSim.wz = o.z + (dz / d) * md; }
              }
              for (let ti = 0; ti < worldRadioTowers.length; ti++) {
                const rt = worldRadioTowers[ti];
                const dx = localSim.wx - rt.x, dz = localSim.wz - rt.z, md = rt.radius * 0.65;
                if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; localSim.wx = rt.x + (dx / d) * md; localSim.wz = rt.z + (dz / d) * md; }
              }
              for (let wi = 0; wi < worldWrecks.length; wi++) {
                const wr = worldWrecks[wi];
                const dx = localSim.wx - wr.x, dz = localSim.wz - wr.z, md = wr.radius * 0.78;
                if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; localSim.wx = wr.x + (dx / d) * md; localSim.wz = wr.z + (dz / d) * md; }
              }
              for (const bot of botEntries.values()) {
                if (bot.alive) continue;
                const dx = localSim.wx - bot.x, dz = localSim.wz - bot.z, md = 9.2;
                if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; localSim.wx = bot.x + (dx / d) * md; localSim.wz = bot.z + (dz / d) * md; }
              }
              for (const wk of expWalkers.values()) {
                if (!wk.destroyed || !wk.root.visible) continue;
                const dx = localSim.wx - wk.x, dz = localSim.wz - wk.z, md = 9.5;
                if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; localSim.wx = wk.x + (dx / d) * md; localSim.wz = wk.z + (dz / d) * md; }
              }
              const r = Math.hypot(localSim.wx, localSim.wz);
              if (r > halfWorld) { localSim.wx = (localSim.wx / r) * halfWorld; localSim.wz = (localSim.wz / r) * halfWorld; }

              const gy = getDesertHeight(localSim.wx, localSim.wz, activeWorldSeed);
              if (localSim.wy <= gy || (localSim.grounded && localSim.wy - gy <= 1.25)) {
                localSim.wy = gy; localSim.vy = 0; localSim.grounded = true;
              }
            }
          }
        }

        entry.onWalkerId = localSim.onWalkerId;
        entry.lx = localSim.lx; entry.ly = localSim.ly; entry.lz = localSim.lz;
        entry.wx = localSim.wx; entry.wy = localSim.wy; entry.wz = localSim.wz;
        entry.spd = localSim.spd;
        entry.rig.root.visible = false;
        continue;
      }

      entry.lx += (entry.tlx - entry.lx) * s; entry.ly += (entry.tly - entry.ly) * s; entry.lz += (entry.tlz - entry.lz) * s;
      entry.wx += (entry.twx - entry.wx) * s; entry.wy += (entry.twy - entry.wy) * s; entry.wz += (entry.twz - entry.wz) * s;
      entry.yaw = lerpA(entry.yaw, entry.tyaw, s);
      if (entry.onWalkerId) entry.rig.root.position.set(entry.lx, deckH + entry.ly, entry.lz);
      else entry.rig.root.position.set(entry.wx, entry.wy, entry.wz);
      entry.rig.body.rotation.y = entry.yaw;

      const isCarrying = Boolean((entry.carryingPartId || entry.carryingSupplyCrate) && !entry.dead);
      const sw = entry.spd > 1
        ? Math.sin(nowMs * (entry.carryingPartId ? 0.009 : 0.015)) * (entry.carryingPartId ? 0.42 : 0.65)
        : 0;
      entry.rig.legL.rotation.x = sw; entry.rig.legR.rotation.x = -sw;

      if (entry.rig.armL && entry.rig.armR) {
        entry.rig.armL.visible = !isCarrying;
        entry.rig.armR.visible = !isCarrying;
        if (!isCarrying) {
          entry.rig.armL.rotation.x = -sw * 0.55;
          entry.rig.armR.rotation.x = sw * 0.14;
          const wKey = entry.weapon || "sniper";
          for (const tk of Object.keys(entry.rig.toolMeshes || {})) {
            entry.rig.toolMeshes[tk].visible = (tk === wKey);
          }
        }
      }

      if (entry.rig.carryGroup) entry.rig.carryGroup.visible = Boolean(entry.carryingPartId && !entry.dead);
      if (entry.rig.carrySupplyGroup) entry.rig.carrySupplyGroup.visible = Boolean(entry.carryingSupplyCrate && !entry.dead);
      entry.rig.root.visible = !entry.dead;
    }

    // 4b. First-Person Viewmodels (Bertha-X / Supply Crate / Active 3D Tool + Arms)
    const showFpBertha = Boolean(myEntry && myEntry.carryingPartId && !myEntry.dead);
    fpCarryGroup.visible = showFpBertha;
    if (showFpBertha) {
      const moving = (myEntry.spd || 0) > 0.8;
      const bobY = moving ? Math.sin(nowMs * 0.009) * 0.032 : Math.sin(nowMs * 0.0025) * 0.008;
      const bobX = moving ? Math.cos(nowMs * 0.0045) * 0.022 : 0;
      fpCarryGroup.position.set(bobX, -0.58 + bobY, -1.22);
    }

    const showFpSupply = Boolean(myEntry && myEntry.carryingSupplyCrate && !myEntry.dead);
    fpCarrySupplyGroup.visible = showFpSupply;
    if (showFpSupply) {
      const moving = (myEntry.spd || 0) > 0.8;
      const bobY = moving ? Math.sin(nowMs * 0.013) * 0.028 : Math.sin(nowMs * 0.0028) * 0.007;
      const bobX = moving ? Math.cos(nowMs * 0.0065) * 0.018 : 0;
      fpCarrySupplyGroup.position.set(bobX, -0.56 + bobY, -1.06);
    }

    const showFpTool = Boolean(
      myEntry && !myEntry.dead && !myEntry.stationType && !showFpBertha && !showFpSupply && zoomMode === "none"
    );
    fpTools.root.visible = showFpTool;
    if (toolActionT > 0) toolActionT = Math.max(0, toolActionT - dt * 5.2);
    if (showFpTool) {
      const wKey = localWeapon || myEntry.weapon || "sniper";
      for (const tk of Object.keys(fpTools.rigs)) {
        fpTools.rigs[tk].visible = (tk === wKey);
      }
      const moving = (myEntry.spd || 0) > 0.8;
      const bobY = moving ? Math.sin(nowMs * 0.014) * 0.018 : Math.sin(nowMs * 0.0024) * 0.004;
      const bobX = moving ? Math.cos(nowMs * 0.007) * 0.014 : 0;
      const kick = Math.sin(toolActionT * Math.PI);
      if (wKey === "wrench") {
        fpTools.root.position.set(bobX - kick * 0.05, bobY - kick * 0.06, -kick * 0.08);
        fpTools.root.rotation.set(-kick * 0.45, kick * 0.12, kick * 0.25);
      } else {
        fpTools.root.position.set(bobX, bobY + kick * 0.02, kick * 0.09);
        fpTools.root.rotation.set(kick * 0.14, 0, 0);
      }
    }

    stepFX(nowMs, dt);

    // 5. Camera (Zero-Recursion Walker Transform) + Throttled LOD
    eyeWorld.set(0, deckH + 2.15, 0);
    let worldYaw = localYaw;
    if (myEntry && myEntry.onWalkerId && expWalkers.has(myEntry.onWalkerId)) {
      const curWk = expWalkers.get(myEntry.onWalkerId);
      curWk.root.updateMatrix();
      eyeWorld.set(myEntry.lx, deckH + myEntry.ly + 2.05, myEntry.lz).applyMatrix4(curWk.root.matrix);
      worldYaw = curWk.yaw + localYaw;
    } else if (myEntry) {
      eyeWorld.set(myEntry.wx, myEntry.wy + 2.05, myEntry.wz);
      worldYaw = localYaw;
    }
    if (overrideWorldYaw !== null) worldYaw = overrideWorldYaw;
    if ((nowMs - lastLodUpdateMs) >= 140) {
      lastLodUpdateMs = nowMs;
      updateWorldLOD(eyeWorld.x, eyeWorld.z);
    }

    if (showStormParticles) {
      stormPoints.position.copy(eyeWorld);
      const arr = stormGeo.attributes.position.array;
      const driftSpd = 24 + 28 * curStormVis;
      for (let i = 0; i < stormCount; i++) {
        arr[i * 3] -= driftSpd * dt;
        if (arr[i * 3] < -55) arr[i * 3] += 110;
      }
      stormGeo.attributes.position.needsUpdate = true;
    }

    const cosP = Math.cos(aimPitch), sinP = Math.sin(aimPitch);
    const dirX = -Math.sin(worldYaw) * cosP;
    const dirY = sinP;
    const dirZ = -Math.cos(worldYaw) * cosP;

    camera.position.copy(eyeWorld);
    lastCamPos.x = eyeWorld.x; lastCamPos.y = eyeWorld.y; lastCamPos.z = eyeWorld.z;
    camera.lookAt(eyeWorld.x + dirX * 200, eyeWorld.y + dirY * 200, eyeWorld.z + dirZ * 200);

    if ((nowMs - lastShelterMs) >= 95) {
      lastShelterMs = nowMs;
      cachedShelter = computeWindShelter(eyeWorld, myEntry, frame);
    }

    renderer.render(scene, camera);
    camFwdObj.x = dirX; camFwdObj.y = dirY; camFwdObj.z = dirZ;
    camResObj.worldYaw = worldYaw;
    camResObj.aimPitch = aimPitch;
    camResObj.shelter = cachedShelter;
    return camResObj;
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(getDpr());
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    setSceneMode,
    setZoomMode,
    triggerToolAction,
    setTransferMist,
    rebuildHangarWalker,
    selectModule,
    setGizmoMode,
    setSnapEnabled,
    setInvalidModules,
    focusHangarOn,
    pickHangarModule,
    loadProceduralWorld,
    addLootCrateVisual,
    updateLootCrateVisual,
    removeLootCrateVisual,
    syncVault,
    syncWorldProps,
    syncSupplyCrates,
    setExpeditionWalkers,
    addExpeditionWalker,
    removeExpeditionWalker,
    getExpeditionModuleBaseRot,
    raycastExpeditionCrosshair,
    syncBots,
    syncNpcs,
    syncPlayers,
    spawnCannonShot,
    spawnExplosion,
    renderHangar,
    renderExpedition,
    resize,
    getLocalPlayerPose: () => (localSim.initialized ? {
      seq: localSim.posSeq,
      onWalkerId: localSim.onWalkerId,
      lx: Math.round(localSim.lx * 100) / 100,
      ly: Math.round(localSim.ly * 100) / 100,
      lz: Math.round(localSim.lz * 100) / 100,
      wx: Math.round(localSim.wx * 100) / 100,
      wy: Math.round(localSim.wy * 100) / 100,
      wz: Math.round(localSim.wz * 100) / 100,
      yaw: Math.round(localSim.yaw * 1000) / 1000,
      spd: Math.round(localSim.spd * 10) / 10,
      grounded: localSim.grounded
    } : null),
    isGizmoDragging: () => transformControls.dragging
  };
}
// ==================== SHARED REAL 3D BUILDERS FOR CINEMATIC ====================
export const WORLD_BUILDERS = {
  UNIT_BOX, UNIT_CYL, UNIT_CONE, UNIT_SPH, UNIT_TOR, UNIT_ROCK,
  MAT_RUST_DARK, MAT_WW2_OLIVE, MAT_RUST, MAT_CACTUS, MAT_WOOD, MAT_WOOD_D, MAT_BRASS, MAT_IRON, MAT_DARK,
  addPart,
  getBiomeMaterials,
  buildTallUnderChassis,
  buildDetailedModuleMesh,
  createSpiderIKSet,
  solveIKSet,
  buildFortressBotVisual,
  buildOutlawRig,
  buildSupplyCrateMesh,
  buildNavalShellMesh,
  buildFurnishedWorldBuilding,
  buildRedWhiteIronTower,
  buildDecorativeCrane,
  animateMiniFortressBot
};
