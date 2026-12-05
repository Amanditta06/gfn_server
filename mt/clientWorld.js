// =========================================================================
// mt/clientWorld.js — MECHSTRIKE High-Detail 3D Cyber Engine (Three.js)
// Rich Procedural Textures • Articulated Legs (Independent legYaw vs Torso)
// Smooth Curving Homing Missiles with Trails • Detailed 3 Sci-Fi Arenas
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  MT_CONFIG,
  LEGS,
  TORSOS,
  SHOULDERS,
  WEAPONS,
  MAPS,
  getMechHardpoints,
  pointHitsArenaObstacle
} from "./catalog.js";

const UNIT_BOX  = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL  = new THREE.CylinderGeometry(1, 1, 1, 12);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 10);
const UNIT_SPH  = new THREE.SphereGeometry(1, 10, 8);
const UNIT_TOR  = new THREE.TorusGeometry(1, 0.14, 8, 22);
const UNIT_OCT  = new THREE.OctahedronGeometry(1, 0);

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ==================== RICH PROCEDURAL SCI-FI TEXTURES ====================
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

const TEX_CYBER_GRID = makeTex(256, (g, s) => {
  g.fillStyle = "#111a2b";
  g.fillRect(0, 0, s, s);
  // Subtle brushed metal deck plates
  g.fillStyle = "rgba(255,255,255,0.03)";
  g.fillRect(4, 4, s * 0.5 - 8, s * 0.5 - 8);
  g.fillRect(s * 0.5 + 4, s * 0.5 + 4, s * 0.5 - 8, s * 0.5 - 8);
  g.strokeStyle = "rgba(56, 189, 248, 0.26)";
  g.lineWidth = 2;
  g.strokeRect(1, 1, s - 2, s - 2);
  g.strokeStyle = "rgba(148, 163, 184, 0.14)";
  g.lineWidth = 1;
  for (let i = 32; i < s; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke();
  }
  // Corner bolts
  g.fillStyle = "rgba(56, 189, 248, 0.35)";
  for (const x of [10, s - 10]) {
    for (const y of [10, s - 10]) {
      g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
    }
  }
}, 32, 32);

const TEX_HANGAR_FLOOR = makeTex(256, (g, s) => {
  g.fillStyle = "#0b1322";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(56, 189, 248, 0.22)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.strokeStyle = "rgba(148, 163, 184, 0.14)";
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
  g.beginPath(); g.moveTo(s * 0.5, 0); g.lineTo(s * 0.5, s); g.stroke();
  g.fillStyle = "rgba(250, 204, 21, 0.10)";
  g.fillRect(6, s - 16, s - 12, 8);
}, 14, 14);

const TEX_PANEL_ARMOR = makeTex(128, (g, s) => {
  g.fillStyle = "#dce5f0";
  g.fillRect(0, 0, s, s);
  // Subtle metallic wear gradient
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, "rgba(255,255,255,0.16)");
  grad.addColorStop(0.5, "rgba(15,23,42,0.04)");
  grad.addColorStop(1, "rgba(15,23,42,0.18)");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  // Panel seam lines
  g.strokeStyle = "rgba(15, 23, 42, 0.45)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.strokeStyle = "rgba(15, 23, 42, 0.22)";
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
  g.beginPath(); g.moveTo(s * 0.5, 0); g.lineTo(s * 0.5, s * 0.5); g.stroke();
  // Rivets
  g.fillStyle = "rgba(15, 23, 42, 0.42)";
  for (const x of [10, 56, 72, 118]) {
    for (const y of [10, 56, 72, 118]) {
      g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
    }
  }
}, 1, 1);

const TEX_HAZARD = makeTex(128, (g, s) => {
  g.fillStyle = "#eab308";
  g.fillRect(0, 0, s, s);
  g.fillStyle = "#18181b";
  for (let i = -s; i < s * 2; i += 32) {
    g.beginPath();
    g.moveTo(i, 0); g.lineTo(i + 16, 0);
    g.lineTo(i - s + 16, s); g.lineTo(i - s, s);
    g.closePath();
    g.fill();
  }
}, 2, 1);

const TEX_SKYSCRAPER = makeTex(256, (g, s) => {
  g.fillStyle = "#131c2e";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "#1e293b";
  g.lineWidth = 3;
  for (let y = 0; y < s; y += 32) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
  }
  for (let y = 8; y < s; y += 32) {
    for (let x = 10; x < s - 10; x += 28) {
      const lit = ((x * 7 + y * 13) % 11) > 3;
      g.fillStyle = lit ? "rgba(56, 189, 248, 0.55)" : "rgba(15, 23, 42, 0.9)";
      g.fillRect(x, y, 18, 14);
    }
  }
}, 2, 3);

const TEX_MESA_ROCK = makeTex(256, (g, s) => {
  g.fillStyle = "#7c3a24";
  g.fillRect(0, 0, s, s);
  const bands = ["#8c452b", "#68301d", "#9b4d31", "#5c2918", "#854127"];
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = bands[(y / 16) % bands.length];
    g.fillRect(0, y, s, 14);
  }
  g.fillStyle = "rgba(0,0,0,0.14)";
  for (let i = 0; i < 60; i++) {
    g.fillRect((i * 47) % s, (i * 29) % s, 18, 4);
  }
}, 2, 2);

const TEX_ORBITAL_METAL = makeTex(256, (g, s) => {
  g.fillStyle = "#cbd5e1";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "#64748b";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.strokeStyle = "rgba(100, 116, 139, 0.35)";
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
  g.beginPath(); g.moveTo(s * 0.5, 0); g.lineTo(s * 0.5, s); g.stroke();
  g.fillStyle = "rgba(2, 132, 199, 0.25)";
  g.fillRect(10, 10, 42, 10);
}, 2, 2);

// ==================== SHARED MATERIAL CACHE ====================
const MAT_FRAME_DARK  = new THREE.MeshPhongMaterial({ color: "#1e293b", specular: 0x475569, shininess: 36 });
const MAT_JOINT_METAL = new THREE.MeshPhongMaterial({ color: "#475569", specular: 0x94a3b8, shininess: 48 });
const MAT_PISTON      = new THREE.MeshPhongMaterial({ color: "#cbd5e1", specular: 0xffffff, shininess: 80 });
const MAT_GUN_DARK    = new THREE.MeshPhongMaterial({ color: "#273244", specular: 0x64748b, shininess: 40 });
const MAT_GUN_STEEL   = new THREE.MeshPhongMaterial({ color: "#94a3b8", specular: 0xe2e8f0, shininess: 56 });
const MAT_HANGAR_BAY  = new THREE.MeshLambertMaterial({ map: TEX_HANGAR_FLOOR, color: "#9fb5ce" });
const MAT_HANGAR_WALL = new THREE.MeshLambertMaterial({ color: "#0f172a" });
const MAT_HANGAR_TRIM = new THREE.MeshPhongMaterial({ color: "#334155", specular: 0x64748b, shininess: 38 });
const MAT_HAZARD      = new THREE.MeshLambertMaterial({ map: TEX_HAZARD });
const MAT_SKYSCRAPER  = new THREE.MeshLambertMaterial({ map: TEX_SKYSCRAPER });
const MAT_MESA_ROCK   = new THREE.MeshLambertMaterial({ map: TEX_MESA_ROCK });
const MAT_ORBITAL     = new THREE.MeshPhongMaterial({ map: TEX_ORBITAL_METAL, specular: 0x94a3b8, shininess: 34 });
const MAT_FLAME_JET   = new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.85 });
const MAT_FLAME_DASH  = new THREE.MeshBasicMaterial({ color: "#facc15", transparent: true, opacity: 0.90 });

const PAINT_MAT_CACHE = new Map();
const GLOW_MAT_CACHE = new Map();
const SOLID_MAT_CACHE = new Map();

function getArmorPaintMat(hex) {
  const k = String(hex || "#2563eb").toLowerCase();
  let m = PAINT_MAT_CACHE.get(k);
  if (!m) {
    m = new THREE.MeshPhongMaterial({
      map: TEX_PANEL_ARMOR,
      color: k,
      specular: 0x64748b,
      shininess: 42
    });
    PAINT_MAT_CACHE.set(k, m);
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

function addPart(parent, geo, mat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// ==================== OVERHEAD BATTLE NAME & HP/ARMOR PLATE ====================
function createMechOverheadPlate(name, team) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 68;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(5.4, 1.45, 1);

  let lastSig = "";
  function update(hp, maxHp, armor, maxArmor) {
    const hpR = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const arR = Math.max(0, Math.min(1, armor / Math.max(1, maxArmor)));
    const sig = `${Math.round(hpR * 40)}_${Math.round(arR * 40)}`;
    if (sig === lastSig) return;
    lastSig = sig;

    g.clearRect(0, 0, 256, 68);
    g.fillStyle = "rgba(5, 10, 20, 0.80)";
    g.fillRect(6, 4, 244, 60);
    g.strokeStyle = team === "blue" ? "#38bdf8" : "#f43f5e";
    g.lineWidth = 3;
    g.strokeRect(6, 4, 244, 60);

    g.fillStyle = team === "blue" ? "#bae6fd" : "#fecdd3";
    g.font = "bold 18px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(name || "MECH").slice(0, 18), 128, 22);

    g.fillStyle = "rgba(255,255,255,0.14)";
    g.fillRect(16, 36, 224, 9);
    g.fillStyle = "#38bdf8";
    g.fillRect(16, 36, Math.round(224 * arR), 9);

    g.fillStyle = "rgba(255,255,255,0.14)";
    g.fillRect(16, 49, 224, 10);
    g.fillStyle = team === "blue" ? "#4ade80" : "#fb7185";
    g.fillRect(16, 49, Math.round(224 * hpR), 10);

    tex.needsUpdate = true;
  }

  update(100, 100, 100, 100);
  return {
    sprite: sp,
    update,
    dispose() { tex.dispose(); mat.dispose(); }
  };
}

// ==================== 3D WEAPON HARDPOINT BUILDER ====================
function buildWeaponMesh(weaponId) {
  const wDef = WEAPONS[weaponId];
  const g = new THREE.Group();
  if (!wDef) return g;

  const glowMat = getGlowMat(wDef.color || "#38bdf8");
  const sc = wDef.size === "heavy" ? 1.28 : wDef.size === "medium" ? 1.0 : 0.76;
  const holder = new THREE.Group();
  holder.scale.setScalar(sc);
  g.add(holder);

  if (wDef.kind === "rail") {
    addPart(holder, UNIT_BOX, MAT_GUN_DARK,  0, 0,  0.25, 0.44, 0.50, 1.38);
    addPart(holder, UNIT_BOX, MAT_GUN_STEEL, -0.16, 0.04, -1.35, 0.12, 0.25, 2.40);
    addPart(holder, UNIT_BOX, MAT_GUN_STEEL,  0.16, 0.04, -1.35, 0.12, 0.25, 2.40);
    addPart(holder, UNIT_BOX, glowMat,        0,    0.04, -1.25, 0.11, 0.09, 2.15);
    addPart(holder, UNIT_BOX, glowMat,        0,    0.27,  0.15, 0.28, 0.06, 0.88);
  } else if (wDef.kind === "missile") {
    // Detailed 4-tube or 6-tube armored missile pod with laser targeter
    addPart(holder, UNIT_BOX, MAT_GUN_DARK,  0, 0, -0.10, 0.84, 0.72, 1.30);
    addPart(holder, UNIT_BOX, MAT_GUN_STEEL, 0, 0, -0.78, 0.88, 0.76, 0.12);
    addPart(holder, UNIT_BOX, MAT_HAZARD,    0, 0.38, -0.05, 0.76, 0.06, 0.95);
    for (const ox of [-0.22, 0.22]) {
      for (const oy of [-0.17, 0.17]) {
        addPart(holder, UNIT_CYL, MAT_FRAME_DARK, ox, oy, -0.82, 0.15, 0.14, 0.15, Math.PI * 0.5, 0, 0);
        addPart(holder, UNIT_CONE, glowMat,       ox, oy, -0.92, 0.11, 0.18, 0.11, -Math.PI * 0.5, 0, 0);
      }
    }
  } else if (wDef.id === "wpn_vulcan_gatling") {
    addPart(holder, UNIT_BOX, MAT_GUN_DARK,  0, 0,  0.30, 0.58, 0.60, 1.18);
    addPart(holder, UNIT_CYL, MAT_GUN_STEEL, 0, 0, -1.15, 0.22, 1.98, 0.22, Math.PI * 0.5, 0, 0);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      addPart(holder, UNIT_CYL, MAT_FRAME_DARK, Math.cos(a) * 0.15, Math.sin(a) * 0.15, -1.25, 0.055, 2.15, 0.055, Math.PI * 0.5, 0, 0);
    }
    addPart(holder, UNIT_CYL, glowMat, 0, 0, -1.98, 0.26, 0.16, 0.26, Math.PI * 0.5, 0, 0);
  } else if (wDef.kind === "kinetic") {
    const wide = wDef.pellets > 1;
    addPart(holder, UNIT_BOX, MAT_GUN_DARK,  0, 0,  0.22, wide ? 0.60 : 0.42, 0.48, 1.24);
    addPart(holder, UNIT_CYL, MAT_GUN_STEEL, 0, 0.06, -1.08, wide ? 0.18 : 0.11, 1.70, wide ? 0.18 : 0.11, Math.PI * 0.5, 0, 0);
    addPart(holder, UNIT_BOX, MAT_JOINT_METAL, 0, -0.18, -0.60, 0.25, 0.20, 0.98);
    addPart(holder, UNIT_BOX, glowMat, 0, 0.25, -0.15, 0.25, 0.06, 0.68);
  } else {
    addPart(holder, UNIT_BOX, MAT_GUN_DARK,  0, 0,  0.18, 0.44, 0.44, 1.14);
    addPart(holder, UNIT_CYL, MAT_GUN_STEEL, 0, 0.04, -0.95, 0.12, 1.38, 0.12, Math.PI * 0.5, 0, 0);
    addPart(holder, UNIT_TOR, glowMat,       0, 0.04, -0.82, 0.17, 0.17, 0.17);
    addPart(holder, UNIT_TOR, glowMat,       0, 0.04, -1.28, 0.16, 0.16, 0.16);
    addPart(holder, UNIT_SPH, glowMat,       0, 0.04, -1.64, 0.10, 0.10, 0.10);
  }

  return g;
}

// ==================== MODULAR 3D MECH BUILDER (ARTICULATED LEGS + INDEPENDENT TORSO) ====================
function buildModularMechVisual(build, teamTag = null, nameText = null) {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";

  const legsDef  = LEGS[build?.legsId] || LEGS.legs_vanguard;
  const torsoDef = TORSOS[build?.torsoId] || TORSOS.torso_vanguard;
  const shLDef   = SHOULDERS[build?.leftShoulderId] || SHOULDERS.sh_striker;
  const shRDef   = SHOULDERS[build?.rightShoulderId] || SHOULDERS.sh_striker;

  const paintMat  = getArmorPaintMat(build?.paint || "#2563eb");
  const accentMat = getGlowMat(build?.accent || "#38bdf8");
  const teamGlow  = teamTag ? getGlowMat(teamTag === "blue" ? "#38bdf8" : "#f43f5e") : accentMat;

  const legStyle = legsDef.style || "balanced";
  const hipY = legStyle === "heavy" ? 3.25 : legStyle === "quad" ? 3.00 : legStyle === "agile" ? 3.50 : 3.30;

  // 1. LOWER BODY (ROTATES INDEPENDENTLY TOWARD MOVEMENT DIRECTION!)
  const lowerBody = new THREE.Group();
  root.add(lowerBody);

  const pelvis = new THREE.Group();
  pelvis.position.set(0, hipY, 0);
  lowerBody.add(pelvis);

  addPart(pelvis, UNIT_BOX, MAT_FRAME_DARK,  0, 0, 0, legStyle === "heavy" || legStyle === "quad" ? 2.65 : 2.02, 0.78, 1.82);
  addPart(pelvis, UNIT_BOX, paintMat,        0, 0.10, -0.92, 1.32, 0.62, 0.28);
  addPart(pelvis, UNIT_BOX, teamGlow,        0, 0.12, -1.08, 0.80, 0.14, 0.06);
  addPart(pelvis, UNIT_CYL, MAT_JOINT_METAL, 0, 0.46, 0, 0.88, 0.30, 0.88); // Waist turret ring!

  const legJoints = [];
  if (legStyle === "quad") {
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const hipG = new THREE.Group();
      hipG.position.set(dx * 1.45, hipY, dz * 1.15);
      addPart(hipG, UNIT_SPH, MAT_JOINT_METAL, 0, 0, 0, 0.56, 0.56, 0.56);
      addPart(hipG, UNIT_BOX, paintMat, dx * 0.75, -0.75, dz * 0.55, 0.86, 1.75, 0.86, dz * 0.42, 0, -dx * 0.52);
      addPart(hipG, UNIT_CYL, MAT_PISTON, dx * 0.50, -0.55, dz * 0.42, 0.12, 1.35, 0.12, dz * 0.42, 0, -dx * 0.52);

      const kneeG = new THREE.Group();
      kneeG.position.set(dx * 1.45, -1.45, dz * 1.10);
      addPart(kneeG, UNIT_SPH, MAT_JOINT_METAL, 0, 0, 0, 0.52, 0.52, 0.52);
      addPart(kneeG, UNIT_BOX, MAT_FRAME_DARK,  dx * 0.20, -0.80, dz * 0.18, 0.74, 1.65, 0.74);
      addPart(kneeG, UNIT_BOX, paintMat,        dx * 0.26, -1.38, dz * 0.25, 1.32, 0.44, 1.32);
      addPart(kneeG, UNIT_BOX, accentMat,       dx * 0.26, -1.14, dz * 0.25, 1.36, 0.09, 0.44);
      hipG.add(kneeG);

      lowerBody.add(hipG);
      legJoints.push({ hip: hipG, knee: kneeG, ankle: null, side: dx * dz });
    }
  } else {
    const legSpanX = legStyle === "heavy" ? 1.32 : legStyle === "agile" ? 0.94 : 1.08;
    const thighW   = legStyle === "heavy" ? 1.12 : legStyle === "agile" ? 0.64 : 0.86;
    const shinW    = legStyle === "heavy" ? 1.20 : legStyle === "agile" ? 0.56 : 0.82;
    const footW    = legStyle === "heavy" ? 1.44 : legStyle === "agile" ? 0.82 : 1.06;

    for (const sx of [-1, 1]) {
      const hipG = new THREE.Group();
      hipG.position.set(sx * legSpanX, hipY, 0);

      // Hip ball joint + armor skirt + thigh + hydraulic piston
      addPart(hipG, UNIT_SPH, MAT_JOINT_METAL, 0, 0, 0, 0.48, 0.48, 0.48);
      addPart(hipG, UNIT_BOX, paintMat,        sx * 0.12, -0.15, 0, thighW * 1.15, 0.48, thighW * 1.12);
      addPart(hipG, UNIT_BOX, paintMat,        0, -0.88, -0.06, thighW, 1.56, thighW * 1.05);
      addPart(hipG, UNIT_CYL, MAT_PISTON,      sx * (thighW * 0.42), -0.82, 0.34, 0.11, 1.30, 0.11);

      // Articulated Knee Joint -> Lower Shin
      const kneeG = new THREE.Group();
      kneeG.position.set(0, -1.62, -0.08);
      addPart(kneeG, UNIT_CYL, MAT_JOINT_METAL, 0, 0, 0, 0.38, thighW * 1.08, 0.38, 0, 0, Math.PI * 0.5);
      addPart(kneeG, UNIT_BOX, paintMat,        0, -0.08, -shinW * 0.55, shinW * 0.78, 0.56, 0.24); // Kneecap armor!
      addPart(kneeG, UNIT_BOX, paintMat,        0, -0.82, 0.04, shinW, 1.48, shinW * 1.06);
      addPart(kneeG, UNIT_BOX, accentMat,       sx * (shinW * 0.54), -0.76, 0.04, 0.08, 0.96, 0.22);
      addPart(kneeG, UNIT_CYL, MAT_PISTON,      0, -0.78, 0.42, 0.10, 1.24, 0.10);

      // Articulated Ankle -> Foot or Hover Thruster Pod
      const ankleG = new THREE.Group();
      ankleG.position.set(0, -1.52, 0.04);
      if (legStyle === "hover") {
        addPart(ankleG, UNIT_CYL, MAT_JOINT_METAL, 0, 0.04, -0.10, 0.66, 0.44, 0.86);
        addPart(ankleG, UNIT_TOR, accentMat,       0, -0.14, -0.10, 0.58, 0.58, 0.58, Math.PI * 0.5, 0, 0);
      } else {
        addPart(ankleG, UNIT_BOX, MAT_FRAME_DARK,  0, -0.04, -0.22, footW, 0.36, footW * 1.72);
        addPart(ankleG, UNIT_BOX, paintMat,        0,  0.14, -0.68, footW * 0.86, 0.28, 0.66);
        addPart(ankleG, UNIT_BOX, MAT_JOINT_METAL, 0,  0.10,  0.52, footW * 0.72, 0.24, 0.46); // Heel stabilizer
      }
      kneeG.add(ankleG);
      hipG.add(kneeG);

      lowerBody.add(hipG);
      legJoints.push({ hip: hipG, knee: kneeG, ankle: ankleG, side: sx });
    }
  }

  // 2. UPPER BODY PIVOT (TORSO + HEAD + SHOULDERS + WEAPONS — AIMS INDEPENDENTLY!)
  const upperBody = new THREE.Group();
  upperBody.position.set(0, hipY + 0.42, 0);
  root.add(upperBody);

  const tStyle = torsoDef.style || "standard";
  const torsoW = tStyle === "armored" || tStyle === "reactor" ? 3.05 : tStyle === "sleek" ? 2.16 : 2.58;
  const torsoH = tStyle === "armored" ? 2.48 : 2.24;
  const torsoD = tStyle === "armored" ? 2.30 : 1.94;

  addPart(upperBody, UNIT_CYL, MAT_JOINT_METAL, 0, 0.28, 0, 0.76, 0.68, 0.76);
  addPart(upperBody, UNIT_BOX, MAT_FRAME_DARK,  0, 1.48, 0, torsoW * 0.88, torsoH * 0.88, torsoD * 0.90);
  addPart(upperBody, UNIT_BOX, paintMat,        0, 1.56, -0.12, torsoW, torsoH * 0.82, torsoD, 0.08, 0, 0);
  // Chest intake vents
  addPart(upperBody, UNIT_BOX, MAT_FRAME_DARK, -torsoW * 0.28, 1.40, -torsoD * 0.54, 0.46, 0.42, 0.16);
  addPart(upperBody, UNIT_BOX, MAT_FRAME_DARK,  torsoW * 0.28, 1.40, -torsoD * 0.54, 0.46, 0.42, 0.16);

  if (tStyle === "reactor" || tStyle === "shielded") {
    addPart(upperBody, UNIT_CYL, accentMat, 0, 1.62, -torsoD * 0.57, 0.54, 0.16, 0.54, Math.PI * 0.5, 0, 0);
    addPart(upperBody, UNIT_TOR, MAT_JOINT_METAL, 0, 1.62, -torsoD * 0.59, 0.58, 0.58, 0.58);
  } else {
    addPart(upperBody, UNIT_BOX, accentMat, 0, 1.78, -torsoD * 0.56, torsoW * 0.58, 0.24, 0.14);
  }

  // Cyber Head / Sensor Suite
  const headY = torsoH + 0.52;
  addPart(upperBody, UNIT_BOX, paintMat,       0, headY, -0.12, 1.16, 0.84, 1.22);
  addPart(upperBody, UNIT_BOX, teamGlow,       0, headY + 0.04, -0.76, 0.88, 0.26, 0.10);
  addPart(upperBody, UNIT_BOX, MAT_FRAME_DARK, 0, headY + 0.48, 0.04, 0.24, 0.34, 0.98);
  if (tStyle === "sleek" || tStyle === "standard") {
    addPart(upperBody, UNIT_BOX, accentMat, -0.60, headY + 0.56, -0.35, 0.08, 0.80, 0.12, -0.25, 0,  0.48);
    addPart(upperBody, UNIT_BOX, accentMat,  0.60, headY + 0.56, -0.35, 0.08, 0.80, 0.12, -0.25, 0, -0.48);
  }

  // Rear Jetpack Thrusters
  const jetFlames = [];
  for (const sx of [-0.70, 0.70]) {
    addPart(upperBody, UNIT_BOX, MAT_FRAME_DARK, sx, 1.68, torsoD * 0.62, 0.74, 1.58, 0.70);
    addPart(upperBody, UNIT_CYL, MAT_JOINT_METAL, sx, 0.86, torsoD * 0.72, 0.29, 0.44, 0.29, 0.25, 0, 0);
    const flame = addPart(upperBody, UNIT_CONE, MAT_FLAME_JET, sx, 0.12, torsoD * 0.88, 0.24, 1.35, 0.24, Math.PI + 0.25, 0, 0);
    flame.visible = false;
    jetFlames.push(flame);
  }

  // 3. SHOULDERS / ARMS + HARDPOINT WEAPONS
  const weaponPivots = [];
  const wMap = build?.weapons || {};
  const hps = getMechHardpoints(build);

  const buildShoulderSide = (sideSign, shDef, sideKey) => {
    const shGroup = new THREE.Group();
    const attachX = sideSign * (torsoW * 0.5 + 0.74);
    shGroup.position.set(attachX, 1.98, 0);
    upperBody.add(shGroup);

    const sStyle = shDef.style || "angled";
    const padW = sStyle === "heavy" || sStyle === "shield" ? 1.52 : sStyle === "sleek" ? 0.94 : 1.22;
    const padH = sStyle === "heavy" ? 1.40 : 1.08;

    addPart(shGroup, UNIT_SPH, MAT_JOINT_METAL, -sideSign * 0.42, 0, 0, 0.50, 0.50, 0.50);
    addPart(shGroup, UNIT_BOX, paintMat,        sideSign * 0.12, 0.24, 0, padW, padH, 1.70, 0, 0, -sideSign * 0.14);
    addPart(shGroup, UNIT_BOX, accentMat,       sideSign * (padW * 0.5 + 0.16), 0.28, 0, 0.10, padH * 0.62, 1.18, 0, 0, -sideSign * 0.14);
    addPart(shGroup, UNIT_BOX, MAT_FRAME_DARK,  sideSign * 0.22, -0.82, -0.18, 0.64, 1.28, 0.70);
    addPart(shGroup, UNIT_BOX, paintMat,        sideSign * 0.22, -1.24, -0.68, 0.74, 0.66, 1.28);

    if (sStyle === "shield") {
      addPart(shGroup, UNIT_BOX, paintMat,        sideSign * 1.06, -0.45, -0.35, 0.24, 2.80, 2.00);
      addPart(shGroup, UNIT_BOX, MAT_JOINT_METAL, sideSign * 1.19, -0.45, -0.35, 0.08, 2.38, 1.58);
      addPart(shGroup, UNIT_BOX, teamGlow,        sideSign * 1.24,  0.15, -0.35, 0.06, 0.24, 1.28);
    }

    const sideHps = hps.filter((h) => h.side === sideKey);
    for (const hp of sideHps) {
      const wid = wMap[hp.key];
      if (!wid || !WEAPONS[wid]) continue;
      const pivot = new THREE.Group();
      if (hp.idx === 0) pivot.position.set(sideSign * 0.34, -1.18, -1.25);
      else pivot.position.set(sideSign * 0.22, 1.00, -0.45);
      pivot.add(buildWeaponMesh(wid));
      shGroup.add(pivot);
      weaponPivots.push(pivot);
    }
  };

  buildShoulderSide(-1, shLDef, "L");
  buildShoulderSide( 1, shRDef, "R");

  const topHp = hps.find((h) => h.key === "TOP");
  if (topHp && wMap.TOP && WEAPONS[wMap.TOP]) {
    const topPivot = new THREE.Group();
    topPivot.position.set(0, headY + 0.94, 0.15);
    addPart(upperBody, UNIT_CYL, MAT_JOINT_METAL, 0, headY + 0.66, 0.15, 0.34, 0.46, 0.34);
    topPivot.add(buildWeaponMesh(wMap.TOP));
    upperBody.add(topPivot);
    weaponPivots.push(topPivot);
  }

  let overheadPlate = null;
  if (nameText && teamTag) {
    overheadPlate = createMechOverheadPlate(nameText, teamTag);
    overheadPlate.sprite.position.set(0, hipY + torsoH + 3.15, 0);
    root.add(overheadPlate.sprite);
  }

  return {
    root,
    lowerBody,
    upperBody,
    pelvis,
    hipY,
    legJoints,
    legStyle,
    jetFlames,
    weaponPivots,
    overheadPlate,
    stridePhase: 0,
    dispose() {
      if (overheadPlate) overheadPlate.dispose();
    }
  };
}

// ==================== REALISTIC ARTICULATED LEG GAIT + WEIGHT BOB ====================
function animateMechVisual(vis, dt, nowSec, signedSpd, grounded, dashing, pitch) {
  if (!vis) return;
  const absSpd = Math.abs(signedSpd || 0);
  const moving = absSpd > 0.7;

  // Advance stride phase proportionally to actual ground speed (forward or reverse!)
  if (grounded && moving) {
    const stepRate = vis.legStyle === "heavy" ? 0.30 : vis.legStyle === "quad" ? 0.34 : 0.38;
    vis.stridePhase += signedSpd * stepRate * dt;
  }

  if (vis.legStyle === "hover") {
    const hoverBob = Math.sin(nowSec * 4.2) * 0.18;
    vis.upperBody.position.y = vis.hipY + 0.42 + hoverBob;
    for (const lg of vis.legJoints) {
      const bank = moving ? Math.max(-0.28, Math.min(0.28, signedSpd * 0.015)) : 0;
      lg.hip.rotation.x += (bank - lg.hip.rotation.x) * Math.min(1, dt * 8);
      lg.knee.rotation.x += (-bank * 0.6 - lg.knee.rotation.x) * Math.min(1, dt * 8);
    }
  } else if (vis.legStyle === "quad") {
    const amp = grounded && moving ? Math.min(0.36, absSpd * 0.028) : 0;
    for (const lg of vis.legJoints) {
      const ph = vis.stridePhase + (lg.side > 0 ? 0 : Math.PI);
      const tgtHip = Math.sin(ph) * amp;
      const tgtKnee = Math.max(0, Math.cos(ph)) * amp * 0.75;
      lg.hip.rotation.x += (tgtHip - lg.hip.rotation.x) * Math.min(1, dt * 10);
      lg.knee.rotation.x += (tgtKnee - lg.knee.rotation.x) * Math.min(1, dt * 10);
    }
    vis.upperBody.position.y = vis.hipY + 0.42 + (grounded && moving ? Math.abs(Math.sin(vis.stridePhase)) * 0.12 : 0);
  } else {
    // Realistic bipedal gait: hip swings, knee bends on lift, ankle stays level, torso bobs with weight!
    const amp = grounded && moving ? Math.min(0.56, absSpd * 0.032) : 0;
    for (const lg of vis.legJoints) {
      if (!grounded) {
        const tgtHip = lg.side > 0 ? 0.28 : -0.18;
        const tgtKnee = 0.42;
        lg.hip.rotation.x += (tgtHip - lg.hip.rotation.x) * Math.min(1, dt * 8);
        lg.knee.rotation.x += (tgtKnee - lg.knee.rotation.x) * Math.min(1, dt * 8);
        if (lg.ankle) lg.ankle.rotation.x += (-0.22 - lg.ankle.rotation.x) * Math.min(1, dt * 8);
      } else if (moving) {
        const ph = vis.stridePhase + (lg.side > 0 ? 0 : Math.PI);
        const hipAng = Math.sin(ph) * amp;
        // Knee bends most when leg is swinging forward
        const kneeBend = Math.max(0.06, (Math.cos(ph) * 0.5 + 0.5) * amp * 1.15);
        lg.hip.rotation.x = hipAng;
        lg.knee.rotation.x = kneeBend;
        if (lg.ankle) lg.ankle.rotation.x = -(hipAng + kneeBend) * 0.55;
      } else {
        const k = Math.min(1, dt * 9);
        lg.hip.rotation.x *= (1 - k);
        lg.knee.rotation.x *= (1 - k);
        if (lg.ankle) lg.ankle.rotation.x *= (1 - k);
      }
    }
    // Heavy stomp bob on upper torso
    const bob = grounded && moving ? Math.abs(Math.sin(vis.stridePhase)) * (vis.legStyle === "heavy" ? 0.22 : 0.15) : 0;
    vis.upperBody.position.y = vis.hipY + 0.42 - bob;
  }

  const clampedP = Math.max(-0.85, Math.min(0.85, pitch || 0));
  for (let i = 0; i < vis.weaponPivots.length; i++) {
    vis.weaponPivots[i].rotation.x = clampedP;
  }

  const showFlame = !grounded || dashing;
  const flameMat = dashing ? MAT_FLAME_DASH : MAT_FLAME_JET;
  for (let i = 0; i < vis.jetFlames.length; i++) {
    const fl = vis.jetFlames[i];
    fl.visible = showFlame;
    if (showFlame) {
      fl.material = flameMat;
      const flicker = 0.85 + Math.sin(nowSec * 45 + i * 2) * 0.28;
      fl.scale.set(dashing ? 0.36 : 0.24, (dashing ? 2.4 : 1.45) * flicker, dashing ? 0.36 : 0.24);
    }
  }
}

// ==================== CYBER SCI-FI HANGAR BAY ====================
function buildCyberHangarBay() {
  const hangarGroup = new THREE.Group();

  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_BAY,  0, -0.5, 0, 88, 1.0, 88);
  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_WALL, 0, 18, -42, 88, 38, 1.6);
  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_WALL, -42, 18, 0, 1.6, 38, 88);
  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_WALL,  42, 18, 0, 1.6, 38, 88);
  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_WALL, 0, 36, 0, 88, 1.4, 88);

  const turntable = new THREE.Group();
  addPart(turntable, UNIT_CYL, MAT_HANGAR_TRIM, 0, 0.16, 0, 6.5, 0.32, 6.5);
  addPart(turntable, UNIT_CYL, MAT_FRAME_DARK,  0, 0.35, 0, 5.7, 0.10, 5.7);
  addPart(turntable, UNIT_TOR, getGlowMat("#38bdf8"), 0, 0.38, 0, 6.05, 6.05, 6.05, Math.PI * 0.5, 0, 0);
  addPart(turntable, UNIT_TOR, getGlowMat("#0284c7"), 0, 0.18, 0, 6.95, 6.95, 6.95, Math.PI * 0.5, 0, 0);
  hangarGroup.add(turntable);

  // Hazard safety perimeter strips around turntable
  addPart(hangarGroup, UNIT_BOX, MAT_HAZARD,  0, 0.04,  8.5, 14, 0.06, 0.8);
  addPart(hangarGroup, UNIT_BOX, MAT_HAZARD,  0, 0.04, -8.5, 14, 0.06, 0.8);

  const cyanStrip = getGlowMat("#38bdf8");
  const amberStrip = getGlowMat("#facc15");
  for (const x of [-18, -9, 9, 18]) {
    addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_TRIM, x, 14, -26, 1.8, 28, 2.2);
    addPart(hangarGroup, UNIT_BOX, cyanStrip,       x, 14, -24.8, 0.24, 22, 0.12);
  }
  addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_TRIM, 0, 19.5, -12, 46, 1.4, 2.4);
  addPart(hangarGroup, UNIT_BOX, cyanStrip,       0, 18.7, -12, 34, 0.16, 0.55);
  for (const sx of [-11.5, 11.5]) {
    addPart(hangarGroup, UNIT_BOX, MAT_HANGAR_TRIM, sx, 6.5, -6, 1.6, 13.0, 2.0);
    addPart(hangarGroup, UNIT_BOX, MAT_FRAME_DARK,  sx * 0.82, 11.2, -3.5, 4.2, 0.8, 1.2, 0, 0, -sx * 0.025);
    addPart(hangarGroup, UNIT_BOX, amberStrip,      sx, 1.8, -4.9, 1.65, 0.24, 0.12);
  }

  const holoRing = new THREE.Mesh(UNIT_TOR, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34 }));
  holoRing.rotation.x = Math.PI * 0.5;
  holoRing.position.set(0, 0.85, 0);
  holoRing.scale.set(7.7, 7.7, 7.7);
  hangarGroup.add(holoRing);

  return { hangarGroup, turntable, holoRing };
}
// ==================== ARENA SECTOR BEACON VISUAL ====================
function createSectorLetterSprite(label) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(6.5, 6.5, 1);

  let lastKey = "";
  function update(owner, progress, contested) {
    const col = contested ? "#facc15" : owner === "blue" ? "#38bdf8" : owner === "red" ? "#fb7185" : "#cbd5e1";
    const key = `${col}_${Math.round(progress / 5)}`;
    if (key === lastKey) return;
    lastKey = key;

    g.clearRect(0, 0, 128, 128);
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.fillStyle = "rgba(6, 12, 24, 0.82)";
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
    g.font = "900 48px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, 64, 66);
    tex.needsUpdate = true;
  }

  update("neutral", 0, false);
  return {
    sprite: sp,
    update,
    dispose() { tex.dispose(); mat.dispose(); }
  };
}

// ==================== DETAILED 3 SCI-FI ARENA BUILDER ====================
function buildArenaEnvironment(scene, mapDef) {
  const group = new THREE.Group();
  scene.add(group);
  const ownedMats = [];
  const ownedGeos = [];
  const sectorVisuals = new Map();

  const half = MT_CONFIG.arenaHalfSize;
  const full = half * 2;

  // Ground Plane with Detailed Cyber Grid
  const floorGeo = new THREE.PlaneGeometry(full + 40, full + 40);
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMat = new THREE.MeshLambertMaterial({ map: TEX_CYBER_GRID, color: mapDef.groundCol });
  ownedGeos.push(floorGeo);
  ownedMats.push(floorMat);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = 0;
  group.add(floorMesh);

  // Perimeter Energy Fence + Industrial Corner Pylons
  const wallMat = new THREE.MeshBasicMaterial({
    color: mapDef.gridCol,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const trimMat = getGlowMat(mapDef.gridCol);
  ownedMats.push(wallMat);

  addPart(group, UNIT_BOX, wallMat,  0, 9, -half, full, 18, 0.5);
  addPart(group, UNIT_BOX, wallMat,  0, 9,  half, full, 18, 0.5);
  addPart(group, UNIT_BOX, wallMat, -half, 9,  0, 0.5, 18, full);
  addPart(group, UNIT_BOX, wallMat,  half, 9,  0, 0.5, 18, full);

  addPart(group, UNIT_BOX, trimMat,  0, 0.4, -half, full, 0.7, 0.8);
  addPart(group, UNIT_BOX, trimMat,  0, 0.4,  half, full, 0.7, 0.8);
  addPart(group, UNIT_BOX, trimMat, -half, 0.4,  0, 0.8, 0.7, full);
  addPart(group, UNIT_BOX, trimMat,  half, 0.4,  0, 0.8, 0.7, full);

  for (const [px, pz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    addPart(group, UNIT_BOX, MAT_HANGAR_TRIM, px, 14, pz, 5, 28, 5);
    addPart(group, UNIT_BOX, trimMat,         px, 28.5, pz, 2.2, 2.2, 2.2);
  }

  // Team Spawn Pads with Hazard Safety Strips
  const bluePadMat = getGlowMat("#38bdf8");
  const redPadMat  = getGlowMat("#f43f5e");
  addPart(group, UNIT_BOX, MAT_FRAME_DARK, -163, 0.16, 0, 26, 0.32, 74);
  addPart(group, UNIT_BOX, bluePadMat,     -150, 0.36, 0, 0.9, 0.14, 72);
  addPart(group, UNIT_BOX, MAT_HAZARD,     -152, 0.34, 0, 1.4, 0.08, 72);

  addPart(group, UNIT_BOX, MAT_FRAME_DARK,  163, 0.16, 0, 26, 0.32, 74);
  addPart(group, UNIT_BOX, redPadMat,       150, 0.36, 0, 0.9, 0.14, 72);
  addPart(group, UNIT_BOX, MAT_HAZARD,      152, 0.34, 0, 1.4, 0.08, 72);

  // Detailed Arena Obstacles matching catalog AABB geometry
  const accentGlow = getGlowMat(mapDef.accentCol || "#f43f5e");
  const gridGlow   = getGlowMat(mapDef.gridCol || "#38bdf8");
  const matCyberDark = getSolidMat("#172033", 28);
  const matCyberMid  = getSolidMat("#293548", 32);
  const matWhiteTrim = getSolidMat("#64748b", 30);
  const matMesaTop   = getSolidMat("#9a4b2f", 4);

  for (const o of (mapDef.obstacles || [])) {
    const cy = o.y + o.h * 0.5;
    const topY = o.y + o.h;

    if (o.style === "tower_neon") {
      addPart(group, UNIT_BOX, matCyberDark,    o.x, cy, o.z, o.w, o.h, o.d);
      addPart(group, UNIT_BOX, MAT_HANGAR_TRIM, o.x, o.y + 1.4, o.z, o.w + 0.8, 2.8, o.d + 0.8);
      addPart(group, UNIT_BOX, gridGlow,        o.x, cy, o.z - o.d * 0.51, o.w * 0.22, o.h * 0.82, 0.18);
      addPart(group, UNIT_BOX, gridGlow,        o.x, cy, o.z + o.d * 0.51, o.w * 0.22, o.h * 0.82, 0.18);
      addPart(group, UNIT_BOX, accentGlow,      o.x, topY - 1.2, o.z, o.w + 0.5, 0.65, o.d + 0.5);
      // Rooftop comms spire & beacon
      addPart(group, UNIT_CYL, MAT_JOINT_METAL, o.x, topY + 3.5, o.z, 0.35, 7.0, 0.35);
      addPart(group, UNIT_SPH, accentGlow,      o.x, topY + 7.2, o.z, 0.55, 0.55, 0.55);
    } else if (o.style === "skyscraper") {
      addPart(group, UNIT_BOX, MAT_SKYSCRAPER,  o.x, cy, o.z, o.w, o.h, o.d);
      addPart(group, UNIT_BOX, MAT_FRAME_DARK,  o.x, topY - 0.5, o.z, o.w + 0.6, 1.0, o.d + 0.6);
      addPart(group, UNIT_BOX, MAT_JOINT_METAL, o.x - o.w * 0.2, topY + 1.4, o.z, o.w * 0.36, 2.6, o.d * 0.42);
      addPart(group, UNIT_CYL, MAT_PISTON,      o.x + o.w * 0.25, topY + 4.2, o.z, 0.28, 8.4, 0.28);
      addPart(group, UNIT_BOX, gridGlow,        o.x, topY - 1.2, o.z, o.w + 0.7, 0.45, o.d + 0.7);
    } else if (o.style === "platform_white" || o.style === "orbital_hangar" || o.style === "crate_white" || o.style === "bulkhead") {
      addPart(group, UNIT_BOX, MAT_ORBITAL,     o.x, cy, o.z, o.w, o.h, o.d);
      addPart(group, UNIT_BOX, matWhiteTrim,    o.x, topY - 0.35, o.z, o.w + 0.25, 0.55, o.d + 0.25);
      addPart(group, UNIT_BOX, gridGlow,        o.x, o.y + o.h * 0.55, o.z, o.w + 0.32, 0.38, o.d + 0.32);
      if (o.style === "orbital_hangar") {
        // Radar dish & cooling ducts on orbital hangar roof
        addPart(group, UNIT_CYL, MAT_JOINT_METAL, o.x, topY + 2.2, o.z, 2.2, 4.4, 2.2);
        addPart(group, UNIT_CONE, MAT_ORBITAL,    o.x, topY + 5.2, o.z, 4.4, 2.2, 4.4, Math.PI, 0, 0);
        addPart(group, UNIT_BOX, MAT_HAZARD,      o.x, o.y + 0.8, o.z, o.w + 0.3, 0.8, o.d + 0.3);
      }
    } else if (o.style === "mesa_rock") {
      addPart(group, UNIT_BOX, MAT_MESA_ROCK,   o.x, cy, o.z, o.w, o.h, o.d);
      addPart(group, UNIT_BOX, matMesaTop,      o.x, topY - 1.1, o.z, o.w * 0.90, 2.2, o.d * 0.90);
      addPart(group, UNIT_BOX, MAT_FRAME_DARK,  o.x, o.y + 1.4, o.z, o.w + 0.35, 0.8, o.d + 0.35);
      addPart(group, UNIT_BOX, accentGlow,      o.x, o.y + 1.4, o.z, o.w + 0.42, 0.25, o.d + 0.42);
    } else {
      addPart(group, UNIT_BOX, matCyberMid,     o.x, cy, o.z, o.w, o.h, o.d);
      addPart(group, UNIT_BOX, MAT_FRAME_DARK,  o.x, topY - 0.25, o.z, o.w + 0.25, 0.45, o.d + 0.25);
      addPart(group, UNIT_BOX, MAT_HAZARD,      o.x, o.y + 0.6, o.z, o.w + 0.22, 0.55, o.d + 0.22);
      addPart(group, UNIT_BOX, accentGlow,      o.x, o.y + o.h * 0.72, o.z, o.w + 0.26, 0.32, o.d + 0.26);
    }
  }

  // Distant Backdrop Silhouettes outside the Arena Barrier
  const bgMat = getSolidMat(mapDef.id === "aether_canyon" ? "#4c2217" : "#0b1325", 0);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const dist = half + 95 + (i % 3) * 38;
    const h = 58 + (i % 4) * 28;
    const w = 24 + (i % 3) * 14;
    addPart(group, UNIT_BOX, bgMat, Math.cos(a) * dist, h * 0.5 - 4, Math.sin(a) * dist, w, h, w);
  }

  // Capture Sector Beacons (A - E)
  for (const sec of (mapDef.sectors || [])) {
    const sg = new THREE.Group();
    sg.position.set(sec.x, sec.y || 0, sec.z);
    group.add(sg);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.72 });
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16, depthWrite: false });
    ownedMats.push(ringMat, beamMat);

    const ring = addPart(sg, UNIT_TOR, ringMat, 0, 0.45, 0, MT_CONFIG.sectorRadius, MT_CONFIG.sectorRadius, MT_CONFIG.sectorRadius, Math.PI * 0.5, 0, 0);
    const beam = addPart(sg, UNIT_CYL, beamMat, 0, 26, 0, 1.35, 52, 1.35);
    addPart(sg, UNIT_CYL, MAT_JOINT_METAL, 0, 0.35, 0, 2.8, 0.7, 2.8);

    const badge = createSectorLetterSprite(sec.label);
    badge.sprite.position.set(0, 14.5, 0);
    sg.add(badge.sprite);

    sectorVisuals.set(sec.id, { group: sg, ring, beam, ringMat, beamMat, badge });
  }

  return {
    group,
    sectorVisuals,
    dispose() {
      scene.remove(group);
      for (const sv of sectorVisuals.values()) sv.badge.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    }
  };
}

// ==================== MAIN EXPORTED 3D WORLD CONTROLLER ====================
export function createMechWorld3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 1400);
  camera.position.set(0, 8.2, 15.5);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 8.5;
  controls.maxDistance = 24.0;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, 4.4, 0);

  // SCENE 1: CYBER SCI-FI HANGAR
  const hangarScene = new THREE.Scene();
  hangarScene.background = new THREE.Color(0x060c18);
  hangarScene.fog = new THREE.FogExp2(0x060c18, 0.015);

  hangarScene.add(new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.15));
  const hKey = new THREE.DirectionalLight(0xe0f2fe, 1.60);
  hKey.position.set(12, 22, 16);
  hangarScene.add(hKey);
  const hRim = new THREE.DirectionalLight(0x38bdf8, 0.95);
  hRim.position.set(-16, 12, -14);
  hangarScene.add(hRim);

  const hangarBay = buildCyberHangarBay();
  hangarScene.add(hangarBay.hangarGroup);
  let hangarMechVis = null;
  let lastHangarSig = "";

  // SCENE 2: 5v5 ARENA BATTLE
  const battleScene = new THREE.Scene();
  battleScene.background = new THREE.Color(0x0b1224);
  battleScene.fog = new THREE.FogExp2(0x101c36, 0.0020);

  const battleHemi = new THREE.HemisphereLight(0x7dd3fc, 0x1e293b, 1.28);
  const battleSun  = new THREE.DirectionalLight(0xffffff, 1.40);
  battleSun.position.set(120, 220, 90);
  battleScene.add(battleHemi, battleSun);

  let mode = "hangar";
  let currentMapDef = MAPS.neo_foundry;
  let arenaEnv = null;

  const battleMechs = new Map();
  const homingMeshes = new Map(); // projId -> { group, curX, curY, curZ, tgtX, tgtY, tgtZ, vx, vy, vz }
  const tracers = [];
  const fxBursts = [];

  const camPosOut = new THREE.Vector3();
  const camFwdOut = new THREE.Vector3();
  const camAnchor = new THREE.Vector3();
  const camLookAt = new THREE.Vector3();

  function buildSignature(b) {
    if (!b) return "";
    return `${b.legsId}|${b.torsoId}|${b.leftShoulderId}|${b.rightShoulderId}|${b.paint}|${b.accent}|${JSON.stringify(b.weapons || {})}`;
  }

  function clearBattleEntities() {
    for (const entry of battleMechs.values()) {
      battleScene.remove(entry.vis.root);
      entry.vis.dispose();
    }
    battleMechs.clear();

    for (const hm of homingMeshes.values()) {
      battleScene.remove(hm.group);
    }
    homingMeshes.clear();

    for (const tr of tracers) battleScene.remove(tr.mesh);
    tracers.length = 0;

    for (const fx of fxBursts) {
      battleScene.remove(fx.mesh);
      fx.mat.dispose();
    }
    fxBursts.length = 0;
  }

  function setMode(nextMode) {
    mode = nextMode === "battle" ? "battle" : "hangar";
    controls.enabled = mode === "hangar";
    if (mode === "hangar") {
      camera.fov = 52;
      camera.updateProjectionMatrix();
      camera.position.set(6.5, 7.6, 14.5);
      controls.target.set(0, 4.3, 0);
      controls.update();
    } else {
      camera.fov = 66;
      camera.updateProjectionMatrix();
    }
  }

  function setHangarMech(build) {
    const sig = buildSignature(build);
    if (sig === lastHangarSig && hangarMechVis) return;
    lastHangarSig = sig;
    if (hangarMechVis) {
      hangarBay.turntable.remove(hangarMechVis.root);
      hangarMechVis.dispose();
      hangarMechVis = null;
    }
    if (!build) return;
    hangarMechVis = buildModularMechVisual(build, null, null);
    hangarMechVis.root.position.set(0, 0.40, 0);
    hangarMechVis.root.rotation.y = Math.PI;
    hangarBay.turntable.add(hangarMechVis.root);
  }

  function loadArena(mapId) {
    clearBattleEntities();
    if (arenaEnv) { arenaEnv.dispose(); arenaEnv = null; }
    const mapDef = MAPS[mapId] || MAPS.neo_foundry;
    currentMapDef = mapDef;
    battleScene.background = new THREE.Color(mapDef.skyHex);
    battleScene.fog = new THREE.FogExp2(mapDef.fogHex, mapDef.fogDensity);
    battleHemi.color.setHex(mapDef.ambientCol);
    battleSun.color.setHex(mapDef.sunCol);
    arenaEnv = buildArenaEnvironment(battleScene, mapDef);
  }

  function buildHomingMissileMesh(colorHex) {
    const g = new THREE.Group();
    const glow = getGlowMat(colorHex || "#22d3ee");
    addPart(g, UNIT_CYL,  MAT_GUN_STEEL, 0,  0.0, 0, 0.16, 1.35, 0.16);
    addPart(g, UNIT_CONE, glow,          0,  0.85, 0, 0.17, 0.45, 0.17);
    addPart(g, UNIT_CONE, MAT_FLAME_DASH, 0, -0.95, 0, 0.22, 0.85, 0.22, Math.PI, 0, 0);
    return g;
  }

  function syncBattleFrame(frame, myId) {
    if (!frame) return;

    // 1. Update Capture Sector Beacons
    if (arenaEnv && Array.isArray(frame.sectors)) {
      const showBeacons = frame.mode === "domination";
      for (const [sid, sv] of arenaEnv.sectorVisuals.entries()) {
        sv.group.visible = showBeacons;
        if (!showBeacons) continue;
        const data = frame.sectors.find((s) => s.id === sid);
        if (!data) continue;
        const colHex = data.contested ? 0xfacc15 : data.owner === "blue" ? 0x38bdf8 : data.owner === "red" ? 0xf43f5e : 0x94a3b8;
        sv.ringMat.color.setHex(colHex);
        sv.beamMat.color.setHex(colHex);
        sv.beamMat.opacity = data.owner === "neutral" ? 0.14 : 0.28;
        sv.badge.update(data.owner, data.progress, data.contested);
      }
    }

    // 2. Sync Alive Mechs (including independent legYaw!)
    const seen = new Set();
    for (const m of (frame.mechs || [])) {
      seen.add(m.id);
      const sig = `${m.mechIndex}_${buildSignature(m.build)}`;
      let entry = battleMechs.get(m.id);
      const mLegYaw = typeof m.legYaw === "number" ? m.legYaw : m.yaw;

      if (!entry || entry.sig !== sig) {
        if (entry) {
          battleScene.remove(entry.vis.root);
          entry.vis.dispose();
        }
        const vis = buildModularMechVisual(m.build, m.team, m.id === myId ? null : m.name);
        vis.root.position.set(m.x, m.y, m.z);
        vis.lowerBody.rotation.y = mLegYaw;
        vis.upperBody.rotation.y = m.yaw;
        battleScene.add(vis.root);
        entry = {
          id: m.id,
          team: m.team,
          sig,
          vis,
          curX: m.x, curY: m.y, curZ: m.z,
          curYaw: m.yaw, curLegYaw: mLegYaw, curPitch: m.pitch,
          tgtX: m.x, tgtY: m.y, tgtZ: m.z,
          tgtYaw: m.yaw, tgtLegYaw: mLegYaw, tgtPitch: m.pitch,
          spd: m.spd,
          grounded: m.grounded,
          dashing: m.dashing
        };
        battleMechs.set(m.id, entry);
      } else {
        entry.tgtX = m.x; entry.tgtY = m.y; entry.tgtZ = m.z;
        entry.tgtYaw = m.yaw; entry.tgtLegYaw = mLegYaw; entry.tgtPitch = m.pitch;
        entry.spd = m.spd;
        entry.grounded = m.grounded;
        entry.dashing = m.dashing;
      }

      if (entry.vis.overheadPlate) {
        entry.vis.overheadPlate.update(m.hp, m.maxHp, m.armor, m.maxArmor);
      }
    }

    for (const [id, entry] of Array.from(battleMechs.entries())) {
      if (!seen.has(id)) {
        battleScene.remove(entry.vis.root);
        entry.vis.dispose();
        battleMechs.delete(id);
      }
    }

    // 3. Sync Active Curving Homing Missiles
    const seenM = new Set();
    for (const hm of (frame.homingMissiles || [])) {
      seenM.add(hm.id);
      let ent = homingMeshes.get(hm.id);
      if (!ent) {
        const g = buildHomingMissileMesh(hm.color);
        g.position.set(hm.x, hm.y, hm.z);
        battleScene.add(g);
        ent = {
          group: g,
          curX: hm.x, curY: hm.y, curZ: hm.z,
          tgtX: hm.x, tgtY: hm.y, tgtZ: hm.z,
          vx: hm.vx, vy: hm.vy, vz: hm.vz,
          color: hm.color,
          trailTimer: 0
        };
        homingMeshes.set(hm.id, ent);
      } else {
        ent.tgtX = hm.x; ent.tgtY = hm.y; ent.tgtZ = hm.z;
        ent.vx = hm.vx; ent.vy = hm.vy; ent.vz = hm.vz;
      }
    }
    for (const [id, ent] of Array.from(homingMeshes.entries())) {
      if (!seenM.has(id)) {
        battleScene.remove(ent.group);
        homingMeshes.delete(id);
      }
    }
  }

  function spawnShotTracers(shots) {
    if (!Array.isArray(shots) || mode !== "battle") return;
    for (const sh of shots) {
      if (sh.homing) continue; // Homing missiles are synced live via frame.homingMissiles!
      const mat = getGlowMat(sh.color || "#38bdf8");
      const count = Math.min(4, Math.max(1, sh.pellets || 1));
      const isRail = sh.kind === "rail";
      const isMissile = sh.kind === "missile";

      for (let i = 0; i < count; i++) {
        const sp = i === 0 ? 0 : (sh.spread || 0.04);
        const dx = sh.dx + (i === 0 ? 0 : (Math.random() - 0.5) * 2 * sp);
        const dy = sh.dy + (i === 0 ? 0 : (Math.random() - 0.5) * 2 * sp);
        const dz = sh.dz + (i === 0 ? 0 : (Math.random() - 0.5) * 2 * sp);
        const len = Math.hypot(dx, dy, dz) || 1;
        const ndx = dx / len, ndy = dy / len, ndz = dz / len;

        const mesh = new THREE.Mesh(isMissile ? UNIT_SPH : UNIT_CYL, mat);
        mesh.position.set(sh.x, sh.y, sh.z);
        if (isMissile) {
          mesh.scale.setScalar(0.42);
        } else {
          tmpDir.set(ndx, ndy, ndz);
          tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
          mesh.quaternion.copy(tmpQuat);
          mesh.scale.set(isRail ? 0.14 : 0.09, isRail ? 6.5 : 2.6, isRail ? 0.14 : 0.09);
        }
        battleScene.add(mesh);
        tracers.push({
          mesh,
          vx: ndx * (sh.spd || 280),
          vy: ndy * (sh.spd || 280),
          vz: ndz * (sh.spd || 280),
          age: 0,
          maxAge: Math.min(1.4, sh.maxAge || 0.75)
        });
      }
    }
  }

  function spawnImpact(x, y, z, colorHex = "#38bdf8", scale = 2.0) {
    if (mode !== "battle") return;
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.90 });
    const mesh = new THREE.Mesh(UNIT_SPH, mat);
    mesh.position.set(x, y, z);
    battleScene.add(mesh);
    fxBursts.push({ mesh, mat, age: 0, life: 0.28, maxScale: scale, vx: 0, vy: 0, vz: 0 });
  }

  function spawnMechExplosion(x, y, z, team) {
    if (mode !== "battle") return;
    const colors = [0xffffff, 0xfacc15, 0xf97316, team === "blue" ? 0x38bdf8 : 0xf43f5e];
    colors.forEach((col, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.94 });
      const mesh = new THREE.Mesh(UNIT_SPH, mat);
      mesh.position.set(x, y + i * 0.35, z);
      battleScene.add(mesh);
      fxBursts.push({ mesh, mat, age: 0, life: 0.55 + i * 0.12, maxScale: 6.5 + i * 2.8, vx: 0, vy: 1.5, vz: 0 });
    });
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 18;
      const mat = new THREE.MeshBasicMaterial({ color: k % 2 === 0 ? 0xf97316 : 0x475569, transparent: true, opacity: 0.95 });
      const mesh = new THREE.Mesh(UNIT_OCT, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.55 + Math.random() * 0.45);
      battleScene.add(mesh);
      fxBursts.push({
        mesh, mat, age: 0, life: 0.95, maxScale: 0,
        vx: Math.cos(a) * spd, vy: 10 + Math.random() * 14, vz: Math.sin(a) * spd,
        gravity: 30
      });
    }
  }

  function renderHangar(nowMs, dt) {
    const nowSec = nowMs * 0.001;
    hangarBay.holoRing.rotation.z = nowSec * 0.35;
    hangarBay.holoRing.position.y = 0.85 + Math.sin(nowSec * 2.2) * 0.14;
    if (hangarMechVis) {
      hangarMechVis.upperBody.rotation.y = Math.sin(nowSec * 0.65) * 0.14;
      animateMechVisual(hangarMechVis, dt, nowSec, 0, true, false, 0);
    }
    controls.update();
    renderer.render(hangarScene, camera);
  }

  function renderBattle(nowMs, dt, frame, myId, aimYaw, aimPitch) {
    const nowSec = nowMs * 0.001;
    const lerpA = 1 - Math.exp(-14 * dt);

    // 1. Interpolate & Animate Mechs (Independent Lower-Body legYaw vs Upper-Body aimYaw!)
    for (const entry of battleMechs.values()) {
      const isSelf = entry.id === myId;
      const distJump = Math.hypot(entry.tgtX - entry.curX, entry.tgtZ - entry.curZ);
      if (distJump > 26) {
        entry.curX = entry.tgtX; entry.curY = entry.tgtY; entry.curZ = entry.tgtZ;
      } else {
        entry.curX += (entry.tgtX - entry.curX) * lerpA;
        entry.curY += (entry.tgtY - entry.curY) * lerpA;
        entry.curZ += (entry.tgtZ - entry.curZ) * lerpA;
      }

      if (isSelf) {
        entry.curYaw = aimYaw;
        entry.curPitch = aimPitch;
      } else {
        const dyaw = wrapAngle(entry.tgtYaw - entry.curYaw);
        entry.curYaw = wrapAngle(entry.curYaw + dyaw * lerpA);
        entry.curPitch += (entry.tgtPitch - entry.curPitch) * lerpA;
      }

      const dLeg = wrapAngle(entry.tgtLegYaw - entry.curLegYaw);
      entry.curLegYaw = wrapAngle(entry.curLegYaw + dLeg * lerpA);

      entry.vis.root.position.set(entry.curX, entry.curY, entry.curZ);
      entry.vis.lowerBody.rotation.y = entry.curLegYaw;
      entry.vis.upperBody.rotation.y = entry.curYaw;
      animateMechVisual(entry.vis, dt, nowSec, entry.spd, entry.grounded, entry.dashing, entry.curPitch);
    }

    // 2. Animate Curving Homing Missiles & Smoke Trails
    for (const hm of homingMeshes.values()) {
      hm.curX += (hm.tgtX - hm.curX) * Math.min(1, dt * 18);
      hm.curY += (hm.tgtY - hm.curY) * Math.min(1, dt * 18);
      hm.curZ += (hm.tgtZ - hm.curZ) * Math.min(1, dt * 18);
      hm.group.position.set(hm.curX, hm.curY, hm.curZ);

      tmpDir.set(hm.vx, hm.vy, hm.vz);
      if (tmpDir.lengthSq() > 0.01) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        hm.group.quaternion.copy(tmpQuat);
      }

      hm.trailTimer += dt;
      if (hm.trailTimer >= 0.045) {
        hm.trailTimer = 0;
        const mat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.45 });
        const puff = new THREE.Mesh(UNIT_SPH, mat);
        puff.position.set(hm.curX, hm.curY, hm.curZ);
        battleScene.add(puff);
        fxBursts.push({ mesh: puff, mat, age: 0, life: 0.42, maxScale: 1.4, vx: 0, vy: 0.8, vz: 0 });
      }
    }

    // 3. Step Non-Homing Projectile Tracers
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i];
      tr.age += dt;
      tr.mesh.position.x += tr.vx * dt;
      tr.mesh.position.y += tr.vy * dt;
      tr.mesh.position.z += tr.vz * dt;
      if (
        tr.age >= tr.maxAge ||
        tr.mesh.position.y <= 0.1 ||
        pointHitsArenaObstacle(tr.mesh.position.x, tr.mesh.position.y, tr.mesh.position.z, currentMapDef, 0.1)
      ) {
        battleScene.remove(tr.mesh);
        tracers.splice(i, 1);
      }
    }

    // 4. Step Explosions, Smoke Trails & Debris
    for (let i = fxBursts.length - 1; i >= 0; i--) {
      const fx = fxBursts[i];
      fx.age += dt;
      const u = fx.age / fx.life;
      if (u >= 1) {
        battleScene.remove(fx.mesh);
        fx.mat.dispose();
        fxBursts.splice(i, 1);
      } else if (fx.maxScale > 0) {
        fx.mesh.scale.setScalar(0.35 + u * fx.maxScale);
        fx.mesh.position.y += fx.vy * dt;
        fx.mat.opacity = (1 - u) * 0.85;
      } else {
        fx.vy -= (fx.gravity || 28) * dt;
        fx.mesh.position.x += fx.vx * dt;
        fx.mesh.position.y = Math.max(0.3, fx.mesh.position.y + fx.vy * dt);
        fx.mesh.position.z += fx.vz * dt;
        fx.mesh.rotation.x += dt * 7;
        fx.mesh.rotation.y += dt * 5;
        fx.mat.opacity = 1 - u;
      }
    }

    // 5. Camera Placement
    const selfEntry = frame?.myAlive ? battleMechs.get(myId) : null;
    const specEntry = (!selfEntry && frame?.spectateTargetId) ? battleMechs.get(frame.spectateTargetId) : null;
    const focus = selfEntry || specEntry;

    if (focus) {
      const useYaw = selfEntry ? aimYaw : focus.curYaw;
      const usePitch = selfEntry ? aimPitch : Math.max(-0.35, Math.min(0.25, focus.curPitch * 0.5 - 0.12));
      const cp = Math.cos(usePitch), sp = Math.sin(usePitch);
      const fx = -Math.sin(useYaw) * cp;
      const fy = sp;
      const fz = -Math.cos(useYaw) * cp;
      const rx = Math.cos(useYaw);
      const rz = -Math.sin(useYaw);

      const shoulderOffset = selfEntry ? 2.5 : 0;
      const camBackDist = selfEntry ? 14.8 : 19.5;
      const anchorY = focus.curY + 6.4;

      camAnchor.set(focus.curX + rx * shoulderOffset, anchorY, focus.curZ + rz * shoulderOffset);
      let idealX = camAnchor.x - fx * camBackDist;
      let idealY = Math.max(2.0, camAnchor.y - fy * camBackDist + 2.0);
      let idealZ = camAnchor.z - fz * camBackDist;

      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const px = camAnchor.x + (idealX - camAnchor.x) * t;
        const py = camAnchor.y + (idealY - camAnchor.y) * t;
        const pz = camAnchor.z + (idealZ - camAnchor.z) * t;
        if (pointHitsArenaObstacle(px, py, pz, currentMapDef, 0.7)) {
          const safeT = Math.max(0.22, (s - 1) / steps);
          idealX = camAnchor.x + (idealX - camAnchor.x) * safeT;
          idealY = Math.max(1.8, camAnchor.y + (idealY - camAnchor.y) * safeT);
          idealZ = camAnchor.z + (idealZ - camAnchor.z) * safeT;
          break;
        }
      }

      camera.position.set(idealX, idealY, idealZ);
      camLookAt.set(camAnchor.x + fx * 90, camAnchor.y + fy * 90, camAnchor.z + fz * 90);
      camera.lookAt(camLookAt);
    } else {
      const ang = nowSec * 0.14;
      camera.position.set(Math.cos(ang) * 110, 68, Math.sin(ang) * 110);
      camLookAt.set(0, 6, 0);
      camera.lookAt(camLookAt);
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
    setHangarMech,
    loadArena,
    syncBattleFrame,
    spawnShotTracers,
    spawnImpact,
    spawnMechExplosion,
    renderHangar,
    renderBattle,
    resize
  };
}
