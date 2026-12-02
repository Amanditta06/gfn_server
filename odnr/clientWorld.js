// =========================================================================
// odnr/clientWorld.js — Outlaw Desert: No Return 3D Engine (Three.js)
// Procedural Desert/Structure Textures • Multi-Walker Boarding • 0-HP Ghosts
// Smaller Helm • Beds, Diagonal Stairs & Fences • 360° YXZ Gizmo Fix
// Tall Smoke (Walkers + Bots) • Dynamic Rarity Crates • 3D Item Preview
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import {
  ODNR_CONFIG,
  PARTS,
  ITEMS,
  RARITIES,
  getModulePos,
  getModuleRotRad,
  getPartLocalBox,
  clampCannonRelativeYaw,
  getDesertHeight
} from "./catalog.js";

const UNIT_BOX  = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL  = new THREE.CylinderGeometry(1, 1, 1, 14);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 12);
const UNIT_SPH  = new THREE.SphereGeometry(1, 12, 10);
const UNIT_TOR  = new THREE.TorusGeometry(1, 0.14, 8, 20);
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

const TEX_SAND = makeProcTex(256, (g, s) => {
  g.fillStyle = "#d6a464";
  g.fillRect(0, 0, s, s);
  // Wind-swept sand ripples
  for (let y = 0; y < s; y += 8) {
    g.fillStyle = y % 16 === 0 ? "rgba(255,232,185,0.16)" : "rgba(130,82,34,0.13)";
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x * 0.05 + y * 0.1) * 3.5);
    g.lineTo(s, y + 4); g.lineTo(0, y + 4); g.closePath(); g.fill();
  }
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % s, y = (i * 137) % s;
    g.fillStyle = i % 2 === 0 ? "rgba(255,244,214,0.22)" : "rgba(110,68,28,0.18)";
    g.fillRect(x, y, 2, 2);
  }
}, 48, 48);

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
  for (let i = 0; i < 160; i++) {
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
  // Rivets & subtle desert rust wear
  g.fillStyle = "rgba(220,232,245,0.45)";
  for (const rx of [10, 42, 86, 118]) {
    for (const ry of [10, 56, 72, 118]) {
      g.beginPath(); g.arc(rx, ry, 2.5, 0, Math.PI * 2); g.fill();
    }
  }
  for (let i = 0; i < 65; i++) {
    g.fillStyle = "rgba(130,62,28,0.20)";
    g.fillRect((i * 53) % s, (i * 89) % s, 8, 5);
  }
}, 1, 1);

const TEX_ROCK = makeProcTex(128, (g, s) => {
  g.fillStyle = "#875333";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 10) {
    g.fillStyle = y % 20 === 0 ? "rgba(58,31,16,0.28)" : "rgba(214,158,108,0.16)";
    g.fillRect(0, y, s, 5);
  }
  for (let i = 0; i < 450; i++) {
    g.fillStyle = i % 3 === 0 ? "rgba(42,22,12,0.25)" : "rgba(195,134,82,0.18)";
    g.fillRect((i * 37) % s, (i * 61) % s, 4, 3);
  }
}, 2, 2);

const TEX_ADOBE = makeProcTex(128, (g, s) => {
  g.fillStyle = "#bc8f5e";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = "rgba(85,54,28,0.18)";
    g.fillRect(0, y, s, 2);
    const off = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = off; x < s; x += 32) g.fillRect(x, y, 2, 16);
  }
  for (let i = 0; i < 240; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(255,235,200,0.12)" : "rgba(92,55,26,0.14)";
    g.fillRect((i * 41) % s, (i * 71) % s, 5, 4);
  }
}, 2, 2);

const TEX_WW2 = makeProcTex(128, (g, s) => {
  g.fillStyle = "#484d3e";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 95; i++) {
    g.fillStyle = i % 2 === 0 ? "rgba(128,58,24,0.34)" : "rgba(35,32,28,0.30)";
    g.fillRect((i * 47) % s, (i * 83) % s, 10, 6);
  }
}, 1, 1);

// Shared Materials
const MAT_IRON       = new THREE.MeshStandardMaterial({ map: TEX_STEEL, color: "#9098a3", roughness: 0.56, metalness: 0.65 });
const MAT_STEEL      = new THREE.MeshStandardMaterial({ map: TEX_STEEL, color: "#cbd5e1", roughness: 0.44, metalness: 0.74 });
const MAT_DARK       = new THREE.MeshStandardMaterial({ color: "#1f1d1b", roughness: 0.68, metalness: 0.55 });
const MAT_BRASS      = new THREE.MeshStandardMaterial({ color: "#d49b38", roughness: 0.36, metalness: 0.80 });
const MAT_COPPER     = new THREE.MeshStandardMaterial({ color: "#b85d38", roughness: 0.44, metalness: 0.74 });
const MAT_WOOD       = new THREE.MeshStandardMaterial({ map: TEX_WOOD, color: "#d6b08c", roughness: 0.86, metalness: 0.05 });
const MAT_WOOD_D     = new THREE.MeshStandardMaterial({ map: TEX_WOOD, color: "#8c6244", roughness: 0.90, metalness: 0.05 });
const MAT_GLASS      = new THREE.MeshStandardMaterial({ color: "#bae6fd", roughness: 0.12, metalness: 0.18, transparent: true, opacity: 0.26 });
const MAT_GLOW       = new THREE.MeshStandardMaterial({ color: "#ff7a18", emissive: "#ff5500", emissiveIntensity: 1.4, roughness: 0.4 });
const MAT_ADOBE      = new THREE.MeshStandardMaterial({ map: TEX_ADOBE, color: "#e8cfa8", roughness: 0.94, metalness: 0.02 });
const MAT_ROOF_B     = new THREE.MeshStandardMaterial({ map: TEX_WOOD, color: "#784c30", roughness: 0.88, metalness: 0.10 });
const MAT_ROCK       = new THREE.MeshStandardMaterial({ map: TEX_ROCK, color: "#b88462", roughness: 0.92, metalness: 0.04, flatShading: true });
const MAT_FABRIC     = new THREE.MeshStandardMaterial({ color: "#991b1b", roughness: 0.92, metalness: 0.02 });
const MAT_PILLOW     = new THREE.MeshStandardMaterial({ color: "#f5efe6", roughness: 0.90, metalness: 0.0 });

const MAT_WW2_OLIVE  = new THREE.MeshStandardMaterial({ map: TEX_WW2, color: "#8e967d", roughness: 0.82, metalness: 0.35 });
const MAT_WW2_GUN    = new THREE.MeshStandardMaterial({ map: TEX_WW2, color: "#5c6060", roughness: 0.68, metalness: 0.62 });
const MAT_RUST       = new THREE.MeshStandardMaterial({ color: "#783c20", roughness: 0.94, metalness: 0.22 });
const MAT_RUST_DARK  = new THREE.MeshStandardMaterial({ color: "#4d2715", roughness: 0.95, metalness: 0.25 });

const MAT_GHOST      = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24, wireframe: false, depthWrite: false });
const MAT_SHELL_BODY = new THREE.MeshStandardMaterial({ color: "#d4a028", emissive: "#b45309", emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.75 });
const MAT_SHELL_TIP  = new THREE.MeshBasicMaterial({ color: "#fef08a" });
const MAT_SHELL_BOT  = new THREE.MeshBasicMaterial({ color: "#e879f9" });

function addPart(parent, geo, colOrMat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const mat = typeof colOrMat === "string" || typeof colOrMat === "number"
    ? new THREE.MeshStandardMaterial({ color: colOrMat, roughness: 0.72, metalness: 0.25 })
    : colOrMat;
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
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

// ==================== DETAILED MODULE BUILDER ====================
function buildDetailedModuleMesh(mod, spec, walkerId = "hangar") {
  const mg = new THREE.Group();
  // CRITICAL: YXZ rotation order enables smooth 360° yaw rotation in Blender TransformControls!
  mg.rotation.order = "YXZ";

  const rCol = RARITIES[spec.rarity]?.color || "#22c55e";
  const rMat = new THREE.MeshStandardMaterial({ color: rCol, emissive: rCol, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.4 });
  const ts = ODNR_CONFIG.deckTileSize;
  const wh = ODNR_CONFIG.wallHeight;
  const rt = ODNR_CONFIG.roofThickness;
  const sh = ODNR_CONFIG.storyHeight;
  const isMetal = spec.material === "metal";
  const mainMat = isMetal ? MAT_STEEL : MAT_WOOD;
  const trimMat = isMetal ? MAT_BRASS : MAT_WOOD_D;

  if (spec.category === "panel") {
    addPart(mg, UNIT_BOX, mainMat, 0, -0.35, 0, ts - 0.04, 0.70, ts - 0.04);
    addPart(mg, UNIT_BOX, MAT_DARK, 0, -0.76, 0, ts * 0.85, 0.16, 0.30);
    addPart(mg, UNIT_BOX, MAT_DARK, 0, -0.76, 0, 0.30, 0.16, ts * 0.85);
    const off = ts * 0.42;
    for (const [rx, rz] of [[-off, -off], [off, -off], [-off, off], [off, off]]) {
      addPart(mg, UNIT_CYL, MAT_BRASS, rx, 0.03, rz, 0.10, 0.06, 0.10);
    }
  } else if (spec.category === "wall" || spec.category === "door") {
    const wt = 0.28;
    addPart(mg, UNIT_BOX, trimMat, -ts * 0.47, wh * 0.5, 0, 0.22, wh, wt + 0.06);
    addPart(mg, UNIT_BOX, trimMat,  ts * 0.47, wh * 0.5, 0, 0.22, wh, wt + 0.06);
    addPart(mg, UNIT_BOX, trimMat, 0, wh - 0.12, 0, ts, 0.24, wt + 0.06);

    if (spec.wallType === "solid") {
      addPart(mg, UNIT_BOX, mainMat, 0, wh * 0.5, 0, ts - 0.18, wh - 0.18, wt);
      addPart(mg, UNIT_BOX, trimMat, 0, wh * 0.5, 0, ts - 0.16, 0.18, wt + 0.06);
    } else if (spec.wallType === "windshield") {
      addPart(mg, UNIT_BOX, mainMat, 0, 0.48, 0, ts - 0.16, 0.96, wt);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, 0.98, 0, ts - 0.14, 0.10, wt + 0.12);
      addPart(mg, UNIT_BOX, MAT_GLASS, 0, 2.02, 0, ts - 0.36, 1.98, 0.05);
    } else if (spec.wallType === "window") {
      addPart(mg, UNIT_BOX, mainMat, 0, 0.55, 0, ts - 0.2, 1.10, wt);
      addPart(mg, UNIT_BOX, mainMat, 0, wh - 0.45, 0, ts - 0.2, 0.65, wt);
      addPart(mg, UNIT_BOX, mainMat, -1.18, 1.85, 0, 0.76, 1.5, wt);
      addPart(mg, UNIT_BOX, mainMat,  1.18, 1.85, 0, 0.76, 1.5, wt);
      addPart(mg, UNIT_BOX, MAT_GLASS, 0, 1.85, 0, 1.62, 1.48, 0.06);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, 1.12, 0, 1.78, 0.12, wt + 0.14);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, 1.85, 0, 0.08, 1.48, 0.12);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, 1.85, 0, 1.62, 0.08, 0.12);
    } else if (spec.wallType === "door") {
      addPart(mg, UNIT_BOX, mainMat, -1.26, wh * 0.5, 0, 0.88, wh - 0.18, wt);
      addPart(mg, UNIT_BOX, mainMat,  1.26, wh * 0.5, 0, 0.88, wh - 0.18, wt);
      addPart(mg, UNIT_BOX, mainMat, 0, 2.86, 0, 1.64, 0.68, wt);
      addPart(mg, UNIT_BOX, MAT_BRASS, -0.82, 1.26, 0, 0.10, 2.52, wt + 0.10);
      addPart(mg, UNIT_BOX, MAT_BRASS,  0.82, 1.26, 0, 0.10, 2.52, wt + 0.10);

      const doorLeaf = new THREE.Group();
      doorLeaf.position.set(-0.78, 1.26, 0);
      addPart(doorLeaf, UNIT_BOX, isMetal ? MAT_IRON : MAT_WOOD_D, 0.78, 0, 0, 1.54, 2.48, 0.14);
      addPart(doorLeaf, UNIT_BOX, trimMat, 0.78, 0.72, 0, 1.50, 0.14, 0.18);
      addPart(doorLeaf, UNIT_BOX, trimMat, 0.78, -0.72, 0, 1.50, 0.14, 0.18);
      addPart(doorLeaf, UNIT_CYL, MAT_BRASS, 0.06,  0.85, 0, 0.06, 0.22, 0.06);
      addPart(doorLeaf, UNIT_CYL, MAT_BRASS, 0.06, -0.85, 0, 0.06, 0.22, 0.06);
      addPart(doorLeaf, UNIT_SPH, MAT_BRASS, 1.38, -0.05,  0.11, 0.09, 0.09, 0.09);
      addPart(doorLeaf, UNIT_SPH, MAT_BRASS, 1.38, -0.05, -0.11, 0.09, 0.09, 0.09);
      mg.add(doorLeaf);
      mg.userData.doorLeaf = doorLeaf;
    }
  } else if (spec.category === "fence") {
    // Safety Guardrail (blocks walking off edges, low enough to jump over!)
    for (const px of [-ts * 0.45, -ts * 0.15, ts * 0.15, ts * 0.45]) {
      addPart(mg, UNIT_BOX, trimMat, px, 0.52, 0, 0.14, 1.04, 0.14);
    }
    addPart(mg, UNIT_BOX, mainMat, 0, 0.96, 0, ts, 0.14, 0.18);
    addPart(mg, UNIT_BOX, mainMat, 0, 0.50, 0, ts - 0.1, 0.10, 0.12);
  } else if (spec.category === "roof") {
    const ry = wh + rt * 0.5;
    if (spec.roofType === "hatch") {
      const rim = 0.88;
      addPart(mg, UNIT_BOX, mainMat, 0, ry, -(ts - rim) * 0.5, ts, rt, rim);
      addPart(mg, UNIT_BOX, mainMat, 0, ry,  (ts - rim) * 0.5, ts, rt, rim);
      addPart(mg, UNIT_BOX, mainMat, -(ts - rim) * 0.5, ry, 0, rim, rt, ts - rim * 2);
      addPart(mg, UNIT_BOX, mainMat,  (ts - rim) * 0.5, ry, 0, rim, rt, ts - rim * 2);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, wh + rt + 0.05, -0.82, 1.72, 0.12, 0.12);
      addPart(mg, UNIT_BOX, MAT_BRASS, 0, wh + rt + 0.05,  0.82, 1.72, 0.12, 0.12);
      addPart(mg, UNIT_BOX, MAT_BRASS, -0.82, wh + rt + 0.05, 0, 0.12, 0.12, 1.72);
      addPart(mg, UNIT_BOX, MAT_BRASS,  0.82, wh + rt + 0.05, 0, 0.12, 0.12, 1.72);
    } else {
      addPart(mg, UNIT_BOX, mainMat, 0, ry, 0, ts, rt, ts);
      addPart(mg, UNIT_BOX, trimMat, 0, wh + rt + 0.02, 0, ts - 0.12, 0.05, 0.16);
      addPart(mg, UNIT_BOX, trimMat, 0, wh + rt + 0.02, 0, 0.16, 0.05, ts - 0.12);
    }
  } else if (spec.category === "stairs") {
    // Walkable Diagonal Ramp Stairs rising from +ts/2 (y=0) to -ts/2 (y=storyHeight)
    const steps = 9;
    const stepH = sh / steps;
    const stepD = ts / steps;
    for (let i = 0; i < steps; i++) {
      const sy = (i + 0.5) * stepH;
      const sz = ts * 0.5 - (i + 0.5) * stepD;
      addPart(mg, UNIT_BOX, mainMat, 0, sy, sz, 2.25, stepH * 0.85, stepD + 0.08);
    }
    // Diagonal side stringers & handrails
    const diagLen = Math.hypot(ts, sh);
    const slopeAng = Math.atan2(sh, ts);
    for (const sx of [-1.14, 1.14]) {
      addPart(mg, UNIT_BOX, trimMat, sx, sh * 0.5, 0, 0.14, 0.34, diagLen, slopeAng, 0, 0);
      addPart(mg, UNIT_BOX, MAT_BRASS, sx, sh * 0.5 + 0.85, 0, 0.09, 0.09, diagLen, slopeAng, 0, 0);
      addPart(mg, UNIT_BOX, trimMat, sx, 0.45,  ts * 0.45, 0.10, 0.9, 0.10);
      addPart(mg, UNIT_BOX, trimMat, sx, sh + 0.4, -ts * 0.45, 0.10, 0.9, 0.10);
    }
  } else if (spec.category === "bed") {
    // Outlaw Respawn Cot / Armored Bunk
    addPart(mg, UNIT_BOX, mainMat, 0, 0.34, 0, 1.45, 0.24, 2.45);
    for (const [bx, bz] of [[-0.64, -1.12], [0.64, -1.12], [-0.64, 1.12], [0.64, 1.12]]) {
      addPart(mg, UNIT_BOX, trimMat, bx, 0.22, bz, 0.12, 0.44, 0.12);
    }
    addPart(mg, UNIT_BOX, trimMat, 0, 0.65, -1.15, 1.48, 0.68, 0.12); // Headboard
    addPart(mg, UNIT_BOX, MAT_FABRIC, 0, 0.52, 0.14, 1.32, 0.22, 1.92); // Blanket
    addPart(mg, UNIT_BOX, MAT_PILLOW, 0, 0.58, -0.82, 1.02, 0.18, 0.45); // Pillow
    if (isMetal) addPart(mg, UNIT_BOX, MAT_BRASS, 0, 0.98, -1.15, 1.52, 0.08, 0.16);
  } else if (spec.category === "ladder") {
    if (spec.ladderType === "interior") {
      addPart(mg, UNIT_CYL, MAT_IRON, -0.45, sh * 0.52, 0, 0.08, sh + 0.45, 0.08);
      addPart(mg, UNIT_CYL, MAT_IRON,  0.45, sh * 0.52, 0, 0.08, sh + 0.45, 0.08);
      for (let ry = 0.35; ry <= sh + 0.15; ry += 0.55) {
        addPart(mg, UNIT_CYL, MAT_BRASS, 0, ry, 0, 0.06, 0.92, 0.06, 0, 0, Math.PI * 0.5);
      }
    } else {
      const len = ODNR_CONFIG.deckHeight - 0.3;
      addPart(mg, UNIT_CYL, MAT_IRON, -0.52, -len * 0.48, 0, 0.09, len + 1.0, 0.09);
      addPart(mg, UNIT_CYL, MAT_IRON,  0.52, -len * 0.48, 0, 0.09, len + 1.0, 0.09);
      addPart(mg, UNIT_TOR, MAT_BRASS, -0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
      addPart(mg, UNIT_TOR, MAT_BRASS,  0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
      for (let ry = -len + 0.4; ry <= 0.2; ry += 0.72) {
        addPart(mg, UNIT_CYL, MAT_WOOD, 0, ry, 0, 0.065, 1.06, 0.065, 0, 0, Math.PI * 0.5);
      }
    }
  } else if (spec.category === "engine") {
    addPart(mg, UNIT_BOX, MAT_DARK, 0, 0.28, 0, 2.35, 0.55, 2.55);
    addPart(mg, UNIT_CYL, MAT_IRON, 0, 1.35, 0.1, 0.94, 2.30, 0.94, Math.PI * 0.5, 0, 0);
    for (const bz of [-0.75, 0, 0.75]) addPart(mg, UNIT_CYL, MAT_BRASS, 0, 1.35, 0.1 + bz, 0.99, 0.14, 0.99, Math.PI * 0.5, 0, 0);
    addPart(mg, UNIT_BOX, MAT_GLOW, 0, 1.15, -1.08, 0.92, 0.60, 0.12);
    addPart(mg, UNIT_CYL, MAT_COPPER, -1.02, 1.35, 0.1, 0.18, 2.05, 0.18, Math.PI * 0.5, 0, 0);
    addPart(mg, UNIT_CYL, MAT_COPPER,  1.02, 1.35, 0.1, 0.18, 2.05, 0.18, Math.PI * 0.5, 0, 0);
    addPart(mg, UNIT_CYL, MAT_DARK, 0, 2.95, 0.35, 0.42, 2.6, 0.42);
    addPart(mg, UNIT_CYL, MAT_BRASS, 0, 4.2, 0.35, 0.58, 0.25, 0.58);
    addPart(mg, UNIT_CYL, rMat, 0, 3.7, 0.35, 0.48, 0.28, 0.48);
  } else if (spec.category === "generator") {
    addPart(mg, UNIT_BOX, MAT_DARK, 0, 0.25, 0, 2.05, 0.5, 2.05);
    addPart(mg, UNIT_CYL, MAT_COPPER, -0.54, 1.15, 0, 0.42, 1.4, 0.42);
    addPart(mg, UNIT_CYL, MAT_COPPER,  0.54, 1.15, 0, 0.42, 1.4, 0.42);
    for (const ry of [0.8, 1.15, 1.5]) {
      addPart(mg, UNIT_TOR, rMat, -0.54, ry, 0, 0.46, 0.46, 0.46, Math.PI * 0.5, 0, 0);
      addPart(mg, UNIT_TOR, rMat,  0.54, ry, 0, 0.46, 0.46, 0.46, Math.PI * 0.5, 0, 0);
    }
    addPart(mg, UNIT_SPH, rMat, -0.54, 2.05, 0, 0.32, 0.32, 0.32);
    addPart(mg, UNIT_SPH, rMat,  0.54, 2.05, 0, 0.32, 0.32, 0.32);
    const flywheel = new THREE.Group();
    flywheel.position.set(0, 1.15, -0.88);
    addPart(flywheel, UNIT_TOR, MAT_BRASS, 0, 0, 0, 0.58, 0.58, 0.58);
    addPart(flywheel, UNIT_BOX, MAT_IRON, 0, 0, 0, 1.15, 0.12, 0.12);
    addPart(flywheel, UNIT_BOX, MAT_IRON, 0, 0, 0, 0.12, 1.15, 0.12);
    mg.add(flywheel);
    mg.userData.flywheel = flywheel;
  } else if (spec.category === "cannon") {
    const isAuto = spec.cannonType === "auto";
    addPart(mg, UNIT_CYL, MAT_RUST_DARK, 0, 0.14, 0, isAuto ? 0.96 : 1.15, 0.28, isAuto ? 0.96 : 1.15);
    addPart(mg, UNIT_CYL, MAT_WW2_GUN,   0, 0.34, 0, isAuto ? 0.72 : 0.88, 0.30, isAuto ? 0.72 : 0.88);
    addPart(mg, UNIT_TOR, MAT_RUST,      0, 0.28, 0, isAuto ? 0.86 : 1.04, isAuto ? 0.86 : 1.04, isAuto ? 0.86 : 1.04, Math.PI * 0.5, 0, 0);

    const turretYaw = new THREE.Group();
    turretYaw.position.set(0, 0.46, 0);

    if (isAuto) {
      addPart(turretYaw, UNIT_BOX, MAT_WW2_OLIVE, 0, 0.32, 0.08, 0.78, 0.62, 1.10);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_OLIVE, 0, 0.74, -0.52, 1.16, 1.18, 0.10, -0.26, 0, 0);
      addPart(turretYaw, UNIT_BOX, MAT_RUST, -0.34, 0.52, -0.57, 0.38, 0.48, 0.04, -0.26, 0, 0);
      addPart(turretYaw, UNIT_BOX, MAT_RUST,  0.32, 0.92, -0.50, 0.34, 0.32, 0.04, -0.26, 0, 0);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_GUN, 0.56, 0.72, 0.08, 0.34, 0.52, 0.68);
      addPart(turretYaw, UNIT_BOX, rMat,        0.74, 0.72, 0.08, 0.05, 0.36, 0.42);
      addPart(turretYaw, UNIT_TOR, MAT_RUST, -0.50, 0.56, 0.22, 0.22, 0.22, 0.22, 0, Math.PI * 0.5, 0);

      const barrelPitch = new THREE.Group();
      barrelPitch.position.set(0, 0.88, -0.05);
      addPart(barrelPitch, UNIT_BOX, MAT_WW2_GUN,   0, 0,  0.22, 0.34, 0.32, 0.92);
      addPart(barrelPitch, UNIT_CYL, MAT_RUST_DARK, 0, 0, -0.68, 0.17, 1.10, 0.17, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_CYL, MAT_WW2_GUN,   0, 0, -1.95, 0.095, 2.25, 0.095, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_CYL, MAT_RUST,      0, 0, -3.12, 0.13, 0.24, 0.13, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_CYL, rMat,          0, 0, -1.18, 0.14, 0.18, 0.14, Math.PI * 0.5, 0, 0);
      turretYaw.add(barrelPitch);
      mg.userData.turretYaw = turretYaw;
      mg.userData.barrelPitch = barrelPitch;
    } else {
      addPart(turretYaw, UNIT_BOX, MAT_WW2_GUN, -0.48, 0.46, 0.15, 0.20, 0.88, 1.48);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_GUN,  0.48, 0.46, 0.15, 0.20, 0.88, 1.48);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_OLIVE, -0.64, 0.82, -0.58, 0.68, 1.48, 0.12, -0.28, 0.12, 0);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_OLIVE,  0.64, 0.82, -0.58, 0.68, 1.48, 0.12, -0.28, -0.12, 0);
      addPart(turretYaw, UNIT_BOX, MAT_WW2_OLIVE,  0,    0.34, -0.64, 0.72, 0.54, 0.12, -0.28, 0, 0);
      addPart(turretYaw, UNIT_BOX, MAT_RUST,      -0.72, 0.56, -0.65, 0.42, 0.52, 0.04, -0.28, 0.12, 0);
      addPart(turretYaw, UNIT_BOX, MAT_RUST_DARK,  0.66, 1.05, -0.58, 0.44, 0.42, 0.04, -0.28, -0.12, 0);
      addPart(turretYaw, UNIT_TOR, MAT_RUST, -0.66, 0.62, 0.30, 0.26, 0.26, 0.26, 0, Math.PI * 0.5, 0);
      addPart(turretYaw, UNIT_TOR, MAT_RUST,  0.66, 0.62, 0.30, 0.26, 0.26, 0.26, 0, Math.PI * 0.5, 0);

      const barrelPitch = new THREE.Group();
      barrelPitch.position.set(0, 0.90, 0);
      addPart(barrelPitch, UNIT_BOX, MAT_WW2_GUN,   0,  0,    0.58, 0.52, 0.48, 0.85);
      addPart(barrelPitch, UNIT_CYL, MAT_RUST_DARK, 0, -0.32, -0.38, 0.16, 1.48, 0.16, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_CYL, MAT_WW2_GUN,   0,  0,    -0.30, 0.26, 1.15, 0.26, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_CYL, MAT_WW2_OLIVE, 0,  0,    -1.65, 0.18, 1.85, 0.18, Math.PI * 0.5, 0, 0);
      addPart(barrelPitch, UNIT_BOX, MAT_RUST,      0,  0,    -2.68, 0.36, 0.26, 0.42);
      addPart(barrelPitch, UNIT_CYL, rMat,          0,  0,    -0.92, 0.23, 0.22, 0.23, Math.PI * 0.5, 0, 0);
      turretYaw.add(barrelPitch);
      mg.userData.turretYaw = turretYaw;
      mg.userData.barrelPitch = barrelPitch;
    }
    mg.add(turretYaw);
  } else if (spec.category === "helm") {
    // COMPACT LOWER-PROFILE SHIP'S HELM (Clear forward visibility over the wheel!)
    addPart(mg, UNIT_BOX, MAT_WOOD_D, 0, 0.11, 0, 1.12, 0.22, 0.96);
    addPart(mg, UNIT_CYL, MAT_WOOD, 0, 0.62, -0.10, 0.21, 0.92, 0.21);
    addPart(mg, UNIT_CYL, MAT_BRASS, 0, 1.12, -0.10, 0.26, 0.16, 0.26);
    addPart(mg, UNIT_SPH, "#38bdf8", 0, 1.24, -0.10, 0.15, 0.12, 0.15);

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 1.02, 0.20);
    addPart(wheelGroup, UNIT_TOR, MAT_WOOD, 0, 0, 0, 0.46, 0.46, 0.46);
    addPart(wheelGroup, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.12, 0.15, 0.12, Math.PI * 0.5, 0, 0);
    for (let k = 0; k < 4; k++) addPart(wheelGroup, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.038, 1.18, 0.038, 0, 0, (k / 4) * Math.PI);
    mg.add(wheelGroup);
    mg.userData.wheelGroup = wheelGroup;

    addPart(mg, UNIT_CYL, MAT_DARK, 0.52, 0.56, 0, 0.10, 0.92, 0.10);
    const leverGroup = new THREE.Group(); leverGroup.position.set(0.52, 1.04, 0);
    addPart(leverGroup, UNIT_CYL, MAT_BRASS, 0, 0.20, 0, 0.04, 0.40, 0.04);
    addPart(leverGroup, UNIT_SPH, "#ef4444", 0, 0.42, 0, 0.09, 0.09, 0.09);
    mg.add(leverGroup);
    mg.userData.leverGroup = leverGroup;
  } else {
    // Iron Loot Chest
    addPart(mg, UNIT_BOX, MAT_WOOD, 0, 0.58, 0, 1.85, 1.12, 1.25);
    addPart(mg, UNIT_CYL, MAT_WOOD_D, 0, 1.15, 0, 0.62, 1.85, 0.62, 0, 0, Math.PI * 0.5);
    addPart(mg, UNIT_BOX, MAT_BRASS, -0.66, 0.72, 0, 0.14, 1.25, 1.34);
    addPart(mg, UNIT_BOX, MAT_BRASS,  0.66, 0.72, 0, 0.14, 1.25, 1.34);
  }

  const dmgBeacon = new THREE.Mesh(
    UNIT_SPH,
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.72 })
  );
  dmgBeacon.position.set(0, spec.category === "panel" ? 0.35 : 2.1, 0);
  dmgBeacon.scale.setScalar(0.32);
  dmgBeacon.visible = false;
  mg.add(dmgBeacon);
  mg.userData.dmgBeacon = dmgBeacon;
  mg.userData.isGhost = false;

  const origMats = [];
  mg.traverse((o) => {
    if (o.isMesh && o !== dmgBeacon) {
      origMats.push({ mesh: o, mat: o.material });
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

// ==================== SLENDER NAVAL ARTILLERY SHELL MESH ====================
function buildNavalShellMesh(isAuto, isBot, shellRarity = "common") {
  const g = new THREE.Group();
  const r = isAuto ? 0.065 : 0.115;
  const bodyLen = isAuto ? 0.95 : 1.35;
  const tipLen = isAuto ? 0.42 : 0.55;
  const tailLen = isAuto ? 2.8 : 3.4;

  const trailCol = isBot ? 0xd946ef : (RARITIES[shellRarity]?.smokeHex || 0xfde047);
  const tipMat = isBot ? MAT_SHELL_BOT : MAT_SHELL_TIP;
  addPart(g, UNIT_CYL,  MAT_SHELL_BODY, 0, 0, 0, r, bodyLen, r);
  addPart(g, UNIT_CONE, tipMat,         0, (bodyLen + tipLen) * 0.5, 0, r * 1.02, tipLen, r * 1.02);
  const trail = new THREE.Mesh(
    UNIT_CYL,
    new THREE.MeshBasicMaterial({ color: trailCol, transparent: true, opacity: 0.72 })
  );
  trail.position.set(0, -(bodyLen + tailLen) * 0.5, 0);
  trail.scale.set(r * 0.55, tailLen, r * 0.55);
  g.add(trail);
  return g;
}

// ==================== TALL NARROW UNDER-CHASSIS + 2-BONE IK SPIDER LEGS ====================
function buildTallUnderChassis(parent) {
  const deckH = ODNR_CONFIG.deckHeight;
  const hipY  = ODNR_CONFIG.chassisHipY;
  const h = deckH - hipY + 0.6;
  const midY = hipY + (h * 0.5) - 0.8;

  addPart(parent, UNIT_BOX, MAT_DARK, 0, midY, 0, 4.4, h, 6.8);
  addPart(parent, UNIT_BOX, MAT_IRON, 0, deckH - 0.9, 0, 6.2, 0.95, 8.6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPart(parent, UNIT_CYL, MAT_BRASS, sx * 2.5, deckH - 2.3, sz * 3.1, 0.24, 3.2, 0.24, sz * 0.35, 0, -sx * 0.45);
      addPart(parent, UNIT_CYL, MAT_BRASS, sx * 2.55, hipY, sz * 3.1, 0.75, 1.15, 0.75, 0, 0, Math.PI * 0.5);
      addPart(parent, UNIT_SPH, MAT_COPPER, sx * 2.95, hipY, sz * 3.1, 0.68, 0.68, 0.68);
    }
  }
  addPart(parent, UNIT_CYL, MAT_COPPER, 0, hipY - 0.6, 0, 1.15, 5.2, 1.15, Math.PI * 0.5, 0, 0);
}

function buildIKLegVisual() {
  const root = new THREE.Group();
  const upperGroup = new THREE.Group();
  addPart(upperGroup, UNIT_BOX, MAT_IRON, 0, 0.5, 0, 0.68, 1.0, 0.68);
  addPart(upperGroup, UNIT_CYL, MAT_BRASS, 0, 0.5, 0.40, 0.15, 0.84, 0.15);
  root.add(upperGroup);

  const kneeJoint = new THREE.Group();
  addPart(kneeJoint, UNIT_SPH, MAT_BRASS, 0, 0, 0, 0.74, 0.74, 0.74);
  addPart(kneeJoint, UNIT_CYL, MAT_DARK, 0, 0, 0, 0.42, 1.10, 0.42, 0, 0, Math.PI * 0.5);
  root.add(kneeJoint);

  const lowerGroup = new THREE.Group();
  addPart(lowerGroup, UNIT_CYL, MAT_DARK, 0, 0.5, 0, 0.32, 1.0, 0.32);
  addPart(lowerGroup, UNIT_BOX, MAT_IRON, 0, 0.62, 0, 0.54, 0.45, 0.54);
  root.add(lowerGroup);

  const footPad = new THREE.Group();
  addPart(footPad, UNIT_CYL, MAT_BRASS, 0, 0.22, 0, 1.12, 0.42, 1.12);
  addPart(footPad, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 2.3, 0.26, 0.40);
  addPart(footPad, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 0.40, 0.26, 2.3);
  root.add(footPad);

  return { root, upperGroup, kneeJoint, lowerGroup, footPad };
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

function orientSegment(group, pA, pB) {
  tmpDir.subVectors(pB, pA);
  const len = Math.max(0.01, tmpDir.length());
  group.position.copy(pA);
  tmpDir.multiplyScalar(1 / len);
  tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
  group.quaternion.copy(tmpQuat);
  group.scale.set(1, len, 1);
}

function createSpiderIKSet(parentScene) {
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
    const vis = buildIKLegVisual();
    group.add(vis.root);
    return {
      def, vis,
      hipLocal: new THREE.Vector3(def.dirX * 2.95, hipY, def.dirZ * 3.1),
      restLocal: new THREE.Vector3(def.dirX * 9.8, 0, def.dirZ * 8.2),
      curFoot: new THREE.Vector3(def.dirX * 9.8, 0, def.dirZ * 8.2),
      stepStart: new THREE.Vector3(),
      stepEnd: new THREE.Vector3(),
      stepT: 1,
      initialized: false
    };
  });
  return { group, legs, L1: 6.6, L2: 7.8 };
}

const vHipW = new THREE.Vector3();
const vIdealW = new THREE.Vector3();
const vKneeW = new THREE.Vector3();
const vDiff = new THREE.Vector3();
const vHoriz = new THREE.Vector3();

function solveIKSet(ikSet, walkerRoot, dt, vx, vz, worldSeed, isHangar, onStepCb = null) {
  walkerRoot.updateMatrixWorld(true);
  const anyPair = [false, false];
  if (!isHangar) {
    for (const l of ikSet.legs) if (l.stepT < 1) anyPair[l.def.pair] = true;
  }
  const spdMag = Math.hypot(vx, vz);

  for (const leg of ikSet.legs) {
    vHipW.copy(leg.hipLocal); walkerRoot.localToWorld(vHipW);
    vIdealW.copy(leg.restLocal); walkerRoot.localToWorld(vIdealW);

    if (isHangar) {
      leg.curFoot.set(vIdealW.x, 0, vIdealW.z);
      leg.stepT = 1;
    } else {
      const lead = Math.min(0.28, spdMag * 0.015);
      vIdealW.x += vx * lead;
      vIdealW.z += vz * lead;
      vIdealW.y = getDesertHeight(vIdealW.x, vIdealW.z, worldSeed);

      if (!leg.initialized) {
        leg.curFoot.copy(vIdealW);
        leg.stepT = 1;
        leg.initialized = true;
      } else if (leg.stepT >= 1) {
        leg.curFoot.y = getDesertHeight(leg.curFoot.x, leg.curFoot.z, worldSeed);
        const dist = Math.hypot(leg.curFoot.x - vIdealW.x, leg.curFoot.z - vIdealW.z);
        const canStep = (!anyPair[1 - leg.def.pair] && dist > 3.6) || dist > 6.8;
        if (canStep) {
          leg.stepStart.copy(leg.curFoot);
          leg.stepEnd.copy(vIdealW);
          leg.stepT = 0;
          anyPair[leg.def.pair] = true;
        }
      } else {
        const rate = Math.max(3.0, spdMag * 0.34);
        leg.stepT = Math.min(1, leg.stepT + dt * rate);
        const t = leg.stepT, sm = t * t * (3 - 2 * t);
        leg.curFoot.x = leg.stepStart.x + (leg.stepEnd.x - leg.stepStart.x) * sm;
        leg.curFoot.z = leg.stepStart.z + (leg.stepEnd.z - leg.stepStart.z) * sm;
        const gy = getDesertHeight(leg.curFoot.x, leg.curFoot.z, worldSeed);
        const by = leg.stepStart.y + (leg.stepEnd.y - leg.stepStart.y) * sm;
        leg.curFoot.y = Math.max(gy + 0.04, by + Math.sin(t * Math.PI) * 2.1);
        if (leg.stepT >= 1) { leg.curFoot.y = gy; if (onStepCb) onStepCb(); }
      }
    }

    vDiff.subVectors(leg.curFoot, vHipW);
    const horizLen = Math.max(0.01, Math.hypot(vDiff.x, vDiff.z));
    const dy = vDiff.y;
    const dist = Math.max(2.0, Math.min(ikSet.L1 + ikSet.L2 - 0.08, Math.hypot(horizLen, dy)));
    const alpha = Math.atan2(dy, horizLen);
    const cosBeta = Math.max(-1, Math.min(1, (ikSet.L1 * ikSet.L1 + dist * dist - ikSet.L2 * ikSet.L2) / (2 * ikSet.L1 * dist)));
    const theta = alpha + Math.acos(cosBeta);

    vHoriz.set(vDiff.x / horizLen, 0, vDiff.z / horizLen);
    vKneeW.copy(vHipW).addScaledVector(vHoriz, ikSet.L1 * Math.cos(theta)).addScaledVector(UP_Y, ikSet.L1 * Math.sin(theta));

    orientSegment(leg.vis.upperGroup, vHipW, vKneeW);
    leg.vis.kneeJoint.position.copy(vKneeW);
    orientSegment(leg.vis.lowerGroup, vKneeW, leg.curFoot);
    leg.vis.footPad.position.copy(leg.curFoot);
  }
}

// ==================== FORTRESS BOT WALKER WITH TALL RARITY SMOKE PLUME ====================
function buildFortressBotVisual(bot) {
  const root = new THREE.Group();
  buildTallUnderChassis(root);
  const deckH = ODNR_CONFIG.deckHeight;
  const rCol = bot.smokeColor || "#a855f7";
  const rMat = new THREE.MeshStandardMaterial({ color: rCol, emissive: rCol, emissiveIntensity: 0.55 });

  addPart(root, UNIT_BOX, MAT_STEEL, 0, deckH - 0.3, 0, 12.2, 0.8, 15.0);
  addPart(root, UNIT_BOX, MAT_WW2_OLIVE, 0, deckH + 2.0, 0, 10.6, 4.0, 12.8);
  addPart(root, UNIT_BOX, MAT_DARK, 0, deckH + 4.3, 0, 9.2, 0.7, 11.2);
  addPart(root, UNIT_BOX, MAT_RUST, 0, deckH + 3.8, 0, 11.0, 0.26, 13.2);
  addPart(root, UNIT_BOX, rMat, 0, deckH + 2.2, -6.45, 5.2, 0.55, 0.18);
  addPart(root, UNIT_CYL, MAT_WW2_GUN, -2.6, deckH + 5.1, -2.5, 1.2, 1.2, 1.2);
  addPart(root, UNIT_CYL, MAT_WW2_GUN, -2.6, deckH + 5.2, -4.6, 0.24, 3.6, 0.24, Math.PI * 0.5, 0, 0);
  addPart(root, UNIT_CYL, MAT_WW2_GUN,  2.6, deckH + 5.1, -2.5, 1.2, 1.2, 1.2);
  addPart(root, UNIT_CYL, MAT_WW2_GUN,  2.6, deckH + 5.2, -4.6, 0.24, 3.6, 0.24, Math.PI * 0.5, 0, 0);
  addPart(root, UNIT_CYL, MAT_DARK, 0, deckH + 6.4, 3.5, 0.65, 3.8, 0.65);
  addPart(root, UNIT_CYL, rMat, 0, deckH + 7.8, 3.5, 0.78, 0.4, 0.78);

  // Tall Rarity-Colored Bot Smoke Plume (visible across desert dunes!)
  const smokeMat = new THREE.MeshBasicMaterial({ color: rCol, transparent: true, opacity: 0.55 });
  const smokePuffs = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(UNIT_SPH, smokeMat);
    root.add(m);
    smokePuffs.push({ mesh: m, offset: i / 16 });
  }

  const tag = makeNameTag(`${bot.name} (${bot.hp}/${bot.maxHp})`, rCol, 9.5, 1.8);
  tag.position.set(0, deckH + 10.6, 0);
  root.add(tag);
  root.traverse((o) => { if (o.isMesh) o.userData.botId = bot.id; });
  return { root, tag, smokePuffs, smokeMat, stackPos: new THREE.Vector3(0, deckH + 8.3, 3.5) };
}

function buildOutlawRig(name, playerId) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const legL = new THREE.Group(); legL.position.set(-0.28, 0.9, 0);
  addPart(legL, UNIT_BOX, MAT_DARK, 0, -0.45, 0, 0.26, 0.9, 0.26);
  const legR = new THREE.Group(); legR.position.set(0.28, 0.9, 0);
  addPart(legR, UNIT_BOX, MAT_DARK, 0, -0.45, 0, 0.26, 0.9, 0.26);
  body.add(legL, legR);
  addPart(body, UNIT_BOX, "#d6c7b2", 0, 1.38, 0, 0.68, 0.88, 0.42);
  addPart(body, UNIT_BOX, "#78350f", -0.26, 1.25, 0, 0.24, 1.1, 0.46);
  addPart(body, UNIT_BOX, "#78350f",  0.26, 1.25, 0, 0.24, 1.1, 0.46);
  const head = new THREE.Group(); head.position.set(0, 2.08, 0);
  addPart(head, UNIT_BOX, "#e6b891", 0, 0, 0, 0.50, 0.50, 0.50);
  addPart(head, UNIT_CYL, "#1c1917", 0, 0.30, 0, 0.65, 0.08, 0.65);
  addPart(head, UNIT_CYL, "#292524", 0, 0.48, 0, 0.36, 0.30, 0.36);
  body.add(head);
  const tag = makeNameTag(name || "Outlaw", "#facc15");
  tag.position.set(0, 2.85, 0);
  root.add(tag);

  root.traverse((o) => { if (o.isMesh) o.userData.playerId = playerId; });
  return { root, body, legL, legR };
}

// ==================== 3D MINIATURE ITEM PREVIEW RENDERER (CORNER CARD) ====================
export function createItemPreview3D(previewCanvas) {
  const renderer = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(previewCanvas.width || 202, previewCanvas.height || 142, false);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#14532d");
  const camera = new THREE.PerspectiveCamera(42, (previewCanvas.width || 202) / (previewCanvas.height || 142), 0.1, 50);
  camera.position.set(2.4, 1.75, 2.8);
  camera.lookAt(0, 0.3, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x3b2a1e, 1.4));
  const dir = new THREE.DirectionalLight(0xfff4d6, 1.3);
  dir.position.set(4, 6, 5);
  scene.add(dir);

  const holder = new THREE.Group();
  scene.add(holder);
  let active = false;

  function setItem(itemId) {
    while (holder.children.length > 0) holder.remove(holder.children[0]);
    const def = ITEMS[itemId];
    if (!def) { active = false; return; }
    active = true;

    const rInfo = RARITIES[def.rarity] || RARITIES.common;
    scene.background.set(rInfo.bg || "#14532d");
    const accentMat = new THREE.MeshStandardMaterial({ color: rInfo.color, emissive: rInfo.color, emissiveIntensity: 0.32, roughness: 0.35, metalness: 0.45 });

    if (def.kind === "scrap") {
      addPart(holder, UNIT_BOX, def.scrapKey === "wood" ? MAT_WOOD : def.scrapKey === "brass" ? MAT_BRASS : MAT_STEEL, 0, 0.25, 0, 1.25, 0.42, 0.72);
      addPart(holder, UNIT_CYL, accentMat, 0.32, 0.62, 0.1, 0.38, 0.20, 0.38);
      addPart(holder, UNIT_TOR, MAT_BRASS, -0.35, 0.56, -0.1, 0.34, 0.34, 0.34, Math.PI * 0.5, 0, 0);
    } else if (def.kind === "food") {
      // Steampunk Ration Can / Elixir Flask
      addPart(holder, UNIT_CYL, MAT_STEEL, 0, 0.35, 0, 0.55, 1.05, 0.55);
      addPart(holder, UNIT_CYL, accentMat, 0, 0.35, 0, 0.58, 0.52, 0.58);
      addPart(holder, UNIT_CYL, MAT_BRASS, 0, 0.90, 0, 0.58, 0.08, 0.58);
    } else if (def.kind === "medkit") {
      // Medical Kit Box with Glowing Cross
      addPart(holder, UNIT_BOX, "#f8fafc", 0, 0.35, 0, 1.35, 0.85, 0.55);
      addPart(holder, UNIT_BOX, accentMat, 0, 0.35, 0.29, 0.65, 0.18, 0.05);
      addPart(holder, UNIT_BOX, accentMat, 0, 0.35, 0.29, 0.18, 0.60, 0.05);
      addPart(holder, UNIT_BOX, MAT_DARK,  0, 0.86, 0, 0.52, 0.14, 0.12);
    } else if (def.kind === "ammo") {
      const isAuto = def.caliber === "auto";
      const r = isAuto ? 0.14 : 0.24;
      const count = isAuto ? 3 : 1;
      for (let i = 0; i < count; i++) {
        const ox = count === 3 ? (i - 1) * 0.38 : 0;
        addPart(holder, UNIT_CYL, MAT_BRASS, ox, 0.15, 0, r, 1.05, r);
        addPart(holder, UNIT_CONE, accentMat, ox, 0.92, 0, r * 1.02, 0.52, r * 1.02);
      }
    } else if (def.kind === "part" && def.partId && PARTS[def.partId]) {
      const pt = PARTS[def.partId];
      if (pt.slot === "legs") {
        const leg = buildIKLegVisual();
        leg.root.scale.setScalar(0.18);
        holder.add(leg.root);
      } else {
        const mini = buildDetailedModuleMesh({ uid: "prev", partId: pt.id }, pt, "preview");
        mini.scale.setScalar(0.42);
        holder.add(mini);
      }
    }
    renderer.render(scene, camera);
  }

  function tick(dt) {
    if (!active) return;
    holder.rotation.y += dt * 1.15;
    renderer.render(scene, camera);
  }

  return { setItem, tick };
}

// ==================== MAIN 3D ENGINE ====================
export function createWorld3D(canvas, callbacks = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc99c63);
  scene.fog = new THREE.FogExp2(0xc99c63, 0.0012);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.35, 2100);
  scene.add(new THREE.HemisphereLight(0xfff4da, 0x5c3a1d, 1.25));
  const sun = new THREE.DirectionalLight(0xffe9bd, 1.35);
  sun.position.set(240, 360, 190);
  scene.add(sun);

  const orbitControls = new OrbitControls(camera, canvas);
  orbitControls.enableDamping = true;
  orbitControls.dampingFactor = 0.08;
  orbitControls.maxPolarAngle = Math.PI * 0.49;
  orbitControls.minDistance = 7;
  orbitControls.maxDistance = 90;
  orbitControls.target.set(0, ODNR_CONFIG.deckHeight + 0.5, 0);

  const transformControls = new TransformControls(camera, canvas);
  transformControls.setSpace("local");
  transformControls.setSize(0.85);
  scene.add(transformControls);
  transformControls.addEventListener("dragging-changed", (ev) => { orbitControls.enabled = !ev.value; });

  // ==================== HANGAR STUDIO & HANGAR WALKER ====================
  const studioGroup = new THREE.Group();
  const studioFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(36, 38, 1.0, 48),
    new THREE.MeshStandardMaterial({ color: "#261d16", roughness: 0.85, metalness: 0.25 })
  );
  studioFloor.position.y = -0.5;
  studioGroup.add(studioFloor);
  addPart(studioGroup, UNIT_TOR, MAT_BRASS, 0, 0.05, 0, 16, 16, 16, Math.PI * 0.5, 0, 0);
  const gridHelper = new THREE.GridHelper(48, 28, 0xd49b38, 0x3b2c20);
  gridHelper.position.y = 0.03;
  studioGroup.add(gridHelper);

  // 5x5 Build Boundary Outline at Deck Height so players see exact horizontal build limit!
  const boundSize = (ODNR_CONFIG.maxDeckTilesHalf * 2 + 1) * ODNR_CONFIG.deckTileSize; // 17.0 x 17.0
  const boundBox = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(boundSize, ODNR_CONFIG.storyHeight * ODNR_CONFIG.maxStories, boundSize)),
    new THREE.LineBasicMaterial({ color: 0xeab308, transparent: true, opacity: 0.35 })
  );
  boundBox.position.set(0, ODNR_CONFIG.deckHeight + (ODNR_CONFIG.storyHeight * ODNR_CONFIG.maxStories) * 0.5, 0);
  studioGroup.add(boundBox);

  const bowArrow = new THREE.Group();
  bowArrow.position.set(0, 0.08, -14.5);
  addPart(bowArrow, new THREE.ConeGeometry(1.4, 3.0, 4), "#facc15", 0, 0.1, -1.2, 1, 1, 1, -Math.PI * 0.5, 0, 0);
  addPart(bowArrow, UNIT_BOX, "#eab308", 0, 0.1, 1.2, 0.65, 0.14, 2.4);
  const bowLbl = makeNameTag("BOW (FRONT)", "#facc15");
  bowLbl.position.set(0, 1.8, -2.5);
  bowArrow.add(bowLbl);
  studioGroup.add(bowArrow);
  scene.add(studioGroup);

  // Dedicated Hangar Walker Rig
  const hangarRoot = new THREE.Group();
  const hangarChassis = new THREE.Group();
  const hangarDeckGroup = new THREE.Group();
  const hangarWarnGroup = new THREE.Group();
  const hangarSmokeGroup = new THREE.Group();
  buildTallUnderChassis(hangarChassis);
  hangarRoot.add(hangarChassis, hangarDeckGroup, hangarWarnGroup, hangarSmokeGroup);
  scene.add(hangarRoot);

  const hangarIK = createSpiderIKSet(scene);
  const hangarSmokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.52 });
  const hangarSmokePuffs = [];
  const hangarEngineStacks = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(UNIT_SPH, hangarSmokeMat);
    hangarSmokeGroup.add(m);
    hangarSmokePuffs.push({ mesh: m, offset: i / 16 });
  }
  const hangarModuleGroups = new Map();

  // ==================== EXPEDITION WORLD GROUPS (MULTI-WALKER SUPPORT!) ====================
  const desertGroup = new THREE.Group();
  const cratesGroup = new THREE.Group();
  const botsGroup = new THREE.Group();
  const expWalkersGroup = new THREE.Group();
  const groundPlayersGroup = new THREE.Group();
  const fxGroup = new THREE.Group();
  scene.add(desertGroup, cratesGroup, botsGroup, expWalkersGroup, groundPlayersGroup, fxGroup);

  // Sandstorm Swirling Particles
  const stormCount = 380;
  const stormArr = new Float32Array(stormCount * 3);
  for (let i = 0; i < stormCount; i++) {
    stormArr[i * 3] = (Math.random() - 0.5) * 110;
    stormArr[i * 3 + 1] = Math.random() * 44;
    stormArr[i * 3 + 2] = (Math.random() - 0.5) * 110;
  }
  const stormGeo = new THREE.BufferGeometry();
  stormGeo.setAttribute("position", new THREE.BufferAttribute(stormArr, 3));
  const stormPoints = new THREE.Points(stormGeo, new THREE.PointsMaterial({ color: 0xf97316, size: 1.15, transparent: true, opacity: 0.78 }));
  stormPoints.visible = false;
  scene.add(stormPoints);

  const deckH = ODNR_CONFIG.deckHeight;
  let activeWorldSeed = "DEFAULT";

  const expWalkers = new Map(); // walkerId -> { root, deckGroup, playersGroup, ik, moduleGroups, engineStacks, smokeMat, smokePuffs, blueprint }
  const crateMeshes = new Map();
  const botEntries = new Map();
  const playerRigs = new Map();
  const projectiles = [];
  const bursts = [];

  let localPlayerId = null;
  let selectedUid = null;
  let snapEnabled = true;
  let currentMode = "hangar";
  let gizmoMode = "translate";

  // 360° FREE ROTATION + EXACT 5x5 RIM & STORY SNAP IN HANGAR FORGE!
  transformControls.addEventListener("objectChange", () => {
    if (!selectedUid) return;
    const entry = hangarModuleGroups.get(selectedUid);
    if (!entry) return;
    const mg = entry.group;
    const isPanel = entry.spec.category === "panel";

    // Because rotation.order === "YXZ", yaw rotates freely 0..360° with zero Euler gimbal lock!
    mg.rotation.x = 0;
    mg.rotation.z = 0;

    // Keep piece cleanly flush inside the 5x5 outer boundary using its actual rotated footprint!
    const tmpBox = getPartLocalBox({ partId: entry.mod.partId, lx: 0, ly: 0, lz: 0, rotRad: mg.rotation.y });
    const hx = tmpBox ? (tmpBox.maxX - tmpBox.minX) * 0.5 : 0.5;
    const hz = tmpBox ? (tmpBox.maxZ - tmpBox.minZ) * 0.5 : 0.5;
    const rim = (ODNR_CONFIG.maxDeckTilesHalf + 0.5) * ODNR_CONFIG.deckTileSize; // 8.50
    const allowOver = entry.spec.category === "ladder" ? 0.32 : 0.02;
    const maxCenterX = Math.max(0, rim - hx + allowOver);
    const maxCenterZ = Math.max(0, rim - hz + allowOver);

    mg.position.x = Math.max(-maxCenterX, Math.min(maxCenterX, mg.position.x));
    mg.position.z = Math.max(-maxCenterZ, Math.min(maxCenterZ, mg.position.z));

    const maxY = (ODNR_CONFIG.maxStories - 1) * ODNR_CONFIG.storyHeight;
    if (isPanel) {
      mg.position.y = deckH;
    } else if (snapEnabled && gizmoMode === "translate") {
      // Snap Y cleanly onto exact story heights (0, 3.52, 7.04) so upper floors sit flush without clipping!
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
      camera.position.set(24, deckH + 14, 26);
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
        new THREE.MeshBasicMaterial({
          color: isOver ? 0xef4444 : isOob ? 0xc084fc : 0xf97316,
          wireframe: true, transparent: true, opacity: 0.92
        })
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

    for (const mod of (blueprint?.modules || [])) {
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

  // ==================== EXPEDITION MULTI-WALKER MANAGEMENT ====================
  function addExpeditionWalker(meta) {
    if (!meta || !meta.id) return;
    if (expWalkers.has(meta.id)) removeExpeditionWalker(meta.id);

    const root = new THREE.Group();
    const coreChassis = new THREE.Group();
    const deckGroup = new THREE.Group();
    const smokeGroup = new THREE.Group();
    const playersGroup = new THREE.Group();
    buildTallUnderChassis(coreChassis);
    root.add(coreChassis, deckGroup, smokeGroup, playersGroup);
    expWalkersGroup.add(root);

    const ik = createSpiderIKSet(scene);
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.56 });
    const smokePuffs = [];
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(UNIT_SPH, smokeMat);
      smokeGroup.add(m);
      smokePuffs.push({ mesh: m, offset: i / 20 });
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
      deckGroup.add(mg);
      moduleGroups.set(mod.uid, { group: mg, mod, spec });
      if (spec.category === "engine") engineStacks.push(new THREE.Vector3(p.lx, deckH + p.ly + 4.3, p.lz + 0.35));
    }
    if (engineStacks.length === 0) engineStacks.push(new THREE.Vector3(0, deckH + 4.0, 2));

    expWalkers.set(meta.id, {
      id: meta.id, ownerName: meta.ownerName, blueprint: meta.blueprint,
      root, deckGroup, playersGroup, ik, moduleGroups, engineStacks, smokeMat, smokePuffs,
      x: 0, y: 0, z: 0, yaw: 0
    });
  }

  function removeExpeditionWalker(walkerId) {
    const wk = expWalkers.get(walkerId);
    if (!wk) return;
    expWalkersGroup.remove(wk.root);
    scene.remove(wk.ik.group);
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
    cratesGroup.visible = !isH;
    botsGroup.visible = !isH;
    expWalkersGroup.visible = !isH;
    groundPlayersGroup.visible = !isH;
    for (const wk of expWalkers.values()) wk.ik.group.visible = !isH;
    for (const b of botEntries.values()) b.ik.group.visible = !isH;
    stormPoints.visible = false;

    orbitControls.enabled = isH;
    transformControls.enabled = isH;
    transformControls.visible = isH;

    if (!isH) {
      transformControls.detach();
    } else {
      scene.background.setHex(0x1a130d);
      scene.fog.density = 0;
      focusHangarOn(null);
      if (selectedUid && hangarModuleGroups.has(selectedUid)) selectModule(selectedUid);
    }
  }

  // ==================== DYNAMIC RARITY-COLORED LOOT CRATES ====================
  function addLootCrateVisual(c) {
    if (crateMeshes.has(c.id)) removeLootCrateVisual(c.id);
    const cg = new THREE.Group();
    cg.position.set(c.x, c.y, c.z);

    const rInfo = RARITIES[c.topRarity] || RARITIES.common;
    const glowMat = new THREE.MeshStandardMaterial({ color: rInfo.color, emissive: rInfo.color, emissiveIntensity: 0.85 });
    const beamMat = new THREE.MeshBasicMaterial({ color: rInfo.color, transparent: true, opacity: 0.25 });
    const isBig = c.tier === "bot_wreck" || c.tier === "player_wreck" || c.tier === "walker_wreck";
    const sc = isBig ? 1.45 : 1.0;

    addPart(cg, UNIT_BOX, MAT_WOOD, 0, 0.55 * sc, 0, 1.5 * sc, 1.1 * sc, 1.2 * sc);
    addPart(cg, UNIT_BOX, MAT_BRASS, 0, 1.12 * sc, 0, 1.58 * sc, 0.14 * sc, 1.28 * sc);
    const strip = addPart(cg, UNIT_BOX, glowMat, 0, 0.65 * sc, 0, 1.62 * sc, 0.26 * sc, 0.26 * sc);
    const beam = new THREE.Mesh(UNIT_CYL, beamMat);
    beam.position.y = isBig ? 13 : 5.2;
    beam.scale.set(0.22 * sc, isBig ? 26 : 10.4, 0.22 * sc);
    cg.add(beam);

    cg.userData.glowMat = glowMat;
    cg.userData.beamMat = beamMat;
    cg.userData.topRarity = c.topRarity || "common";
    cg.traverse((o) => {
      if (o.isMesh && o !== beam) {
        o.userData.crateId = c.id;
        o.userData.crateTier = c.tier;
        o.userData.topRarity = c.topRarity || "common";
      }
    });
    cratesGroup.add(cg);
    crateMeshes.set(c.id, cg);
  }

  function updateLootCrateVisual(c) {
    const cg = crateMeshes.get(c.id);
    if (!cg) { addLootCrateVisual(c); return; }
    const rInfo = RARITIES[c.topRarity] || RARITIES.common;
    cg.userData.topRarity = c.topRarity;
    if (cg.userData.glowMat) { cg.userData.glowMat.color.set(rInfo.color); cg.userData.glowMat.emissive.set(rInfo.color); }
    if (cg.userData.beamMat) cg.userData.beamMat.color.set(rInfo.color);
    cg.traverse((o) => { if (o.isMesh) o.userData.topRarity = c.topRarity; });
  }

  function removeLootCrateVisual(cid) {
    const m = crateMeshes.get(cid);
    if (m) { cratesGroup.remove(m); crateMeshes.delete(cid); }
  }

  // ==================== EXPANDED TEXTURED PROCEDURAL DESERT + FALLEN WALKER WRECKS ====================
  function loadProceduralWorld(worldData) {
    activeWorldSeed = worldData.worldSeed || "DEFAULT";
    while (desertGroup.children.length > 0) desertGroup.remove(desertGroup.children[0]);
    while (cratesGroup.children.length > 0) cratesGroup.remove(cratesGroup.children[0]);
    while (botsGroup.children.length > 0) botsGroup.remove(botsGroup.children[0]);
    crateMeshes.clear();
    for (const b of botEntries.values()) scene.remove(b.ik.group);
    botEntries.clear();

    // 1. Textured Sand Dunes
    const size = ODNR_CONFIG.worldHalfSize * 2;
    const tGeo = new THREE.PlaneGeometry(size, size, 132, 132);
    tGeo.rotateX(-Math.PI * 0.5);
    const pos = tGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color("#b4834c"), cHi = new THREE.Color("#ecc896"), cT = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vz = pos.getZ(i);
      const h = getDesertHeight(vx, vz, activeWorldSeed);
      pos.setY(i, h);
      cT.copy(cLow).lerp(cHi, Math.max(0, Math.min(1, (h + 10) / 22)));
      cols[i * 3] = cT.r; cols[i * 3 + 1] = cT.g; cols[i * 3 + 2] = cT.b;
    }
    pos.needsUpdate = true;
    tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    tGeo.computeVertexNormals();
    desertGroup.add(new THREE.Mesh(
      tGeo,
      new THREE.MeshLambertMaterial({ map: TEX_SAND, vertexColors: true })
    ));

    // 2. 4 Extraction Beacons
    for (const ex of (worldData.extractions || [])) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(ex.radius - 1.8, ex.radius, 48),
        new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
      );
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(ex.x, ex.y + 0.35, ex.z);
      desertGroup.add(ring);
      addPart(desertGroup, UNIT_CYL, MAT_BRASS, ex.x, ex.y + 5, ex.z, 2.6, 10, 2.6);
      const beam = new THREE.Mesh(UNIT_CYL, new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22 }));
      beam.position.set(ex.x, ex.y + 90, ex.z);
      beam.scale.set(2.4, 180, 2.4);
      desertGroup.add(beam);
      const lbl = makeNameTag(`EXTRACT: ${ex.name.toUpperCase()}`, "#4ade80", 14, 2.3);
      lbl.position.set(ex.x, ex.y + 18, ex.z);
      desertGroup.add(lbl);
    }

    // 3. Textured Desert Villages (Houses, Workshops, Watchtowers)
    for (const v of (worldData.villages || [])) {
      const vy = getDesertHeight(v.x, v.z, activeWorldSeed);
      const lbl = makeNameTag(`${v.name.toUpperCase()}`, "#facc15", 13, 2.1);
      lbl.position.set(v.x, vy + 24, v.z);
      desertGroup.add(lbl);
    }

    for (const b of (worldData.buildings || [])) {
      const bg = new THREE.Group();
      bg.position.set(b.x, b.y, b.z);
      bg.rotation.y = b.rotY;
      if (b.kind === "tower") {
        addPart(bg, UNIT_BOX, MAT_IRON, 0, b.h * 0.5, 0, b.w * 0.72, b.h, b.d * 0.72);
        addPart(bg, UNIT_BOX, MAT_WOOD, 0, b.h + 0.5, 0, b.w * 0.96, 1.2, b.d * 0.96);
        addPart(bg, UNIT_CYL, MAT_BRASS, 0, b.h + 2.8, 0, 1.6, 3.6, 1.6);
      } else if (b.kind === "workshop") {
        addPart(bg, UNIT_BOX, MAT_ADOBE, 0, b.h * 0.5, 0, b.w, b.h, b.d);
        addPart(bg, UNIT_BOX, MAT_IRON, 0, b.h + 0.5, 0, b.w + 0.8, 1.1, b.d + 0.8);
        addPart(bg, UNIT_CYL, MAT_DARK, b.w * 0.3, b.h + 3.5, 0, 0.9, 6.0, 0.9);
        addPart(bg, UNIT_BOX, MAT_DARK, 0, 2.0, b.d * 0.51, 2.8, 3.8, 0.25);
      } else {
        addPart(bg, UNIT_BOX, MAT_ADOBE, 0, b.h * 0.5, 0, b.w, b.h, b.d);
        addPart(bg, UNIT_BOX, MAT_ROOF_B, 0, b.h + 0.4, 0, b.w + 0.7, 0.9, b.d + 0.7);
        addPart(bg, UNIT_BOX, MAT_WOOD_D, 0, 1.6, b.d * 0.51, 1.8, 3.1, 0.2);
        addPart(bg, UNIT_BOX, MAT_GLASS, -2.5, 3.2, b.d * 0.51, 1.6, 1.4, 0.16);
        addPart(bg, UNIT_BOX, MAT_GLASS,  2.5, 3.2, b.d * 0.51, 1.6, 1.4, 0.16);
      }
      desertGroup.add(bg);
    }

    // 4. Fallen Ancient Walker Wreckages (Rusted Half-Buried Walkers!)
    for (const wr of (worldData.wrecks || [])) {
      const wg = new THREE.Group();
      wg.position.set(wr.x, wr.y + 1.2, wr.z);
      wg.rotation.set(0.14, wr.rotY, wr.tiltZ || 0.22);
      addPart(wg, UNIT_BOX, MAT_RUST_DARK, 0, 2.4, 0, 11.5, 0.9, 13.5);
      addPart(wg, UNIT_BOX, MAT_WW2_OLIVE, -1.5, 4.4, -1.0, 6.2, 3.2, 7.5);
      addPart(wg, UNIT_CYL, MAT_RUST, 2.5, 4.8, 3.5, 0.6, 4.2, 0.6, 0.3, 0, -0.4); // Bent smokestack
      // Broken splayed mechanical legs sticking out of the sand
      for (const [lx, lz] of [[-6.5, -5.5], [6.5, -5.5], [-6.5, 5.5], [6.5, 5.5]]) {
        addPart(wg, UNIT_BOX, MAT_RUST_DARK, lx, 1.2, lz, 1.1, 6.2, 1.1, lz > 0 ? 0.8 : -0.8, 0, lx > 0 ? -0.9 : 0.9);
      }
      desertGroup.add(wg);
    }

    // 5. Textured Desert Rocks & Scrap Towers
    for (const obs of (worldData.obstacles || [])) {
      const og = new THREE.Group();
      og.position.set(obs.x, obs.y, obs.z);
      og.rotation.y = obs.rotY;
      if (obs.kind === "scrap_tower") {
        addPart(og, UNIT_CYL, MAT_IRON, 0, obs.scale * 0.75, 0, obs.radius * 0.85, obs.scale * 1.6, obs.radius * 0.85);
        addPart(og, UNIT_TOR, MAT_BRASS, 0, obs.scale * 1.1, 0, obs.radius * 0.95, obs.radius * 0.95, obs.radius * 0.95, Math.PI * 0.5, 0, 0);
      } else {
        addPart(og, UNIT_ROCK, MAT_ROCK, 0, obs.scale * 0.45, 0, obs.radius * 1.02, obs.scale * 0.88, obs.radius * 0.98);
      }
      desertGroup.add(og);
    }

    for (const c of (worldData.crates || [])) addLootCrateVisual(c);
  }

  // ==================== SYNC BOTS, PLAYERS & RAYCASTS ====================
  function syncBots(botsList) {
    const seen = new Set();
    for (const b of (botsList || [])) {
      seen.add(b.id);
      let entry = botEntries.get(b.id);
      if (!b.alive) {
        if (entry) { botsGroup.remove(entry.root); scene.remove(entry.ik.group); botEntries.delete(b.id); }
        continue;
      }
      if (!entry) {
        const built = buildFortressBotVisual(b);
        botsGroup.add(built.root);
        const ik = createSpiderIKSet(scene);
        entry = { ...built, ik, x: b.x, y: b.y, z: b.z, yaw: b.yaw, tx: b.x, ty: b.y, tz: b.z, tyaw: b.yaw, vFwd: b.vFwd, hp: b.hp, maxHp: b.maxHp, name: b.name, smokeColor: b.smokeColor };
        botEntries.set(b.id, entry);
      } else {
        entry.tx = b.x; entry.ty = b.y; entry.tz = b.z; entry.tyaw = b.yaw; entry.vFwd = b.vFwd;
        if (entry.hp !== b.hp) {
          entry.hp = b.hp;
          entry.root.remove(entry.tag);
          entry.tag = makeNameTag(`${b.name} (${b.hp}/${b.maxHp})`, b.smokeColor, 9.5, 1.8);
          entry.tag.position.set(0, deckH + 10.6, 0);
          entry.root.add(entry.tag);
        }
      }
    }
    for (const [id, entry] of botEntries.entries()) {
      if (!seen.has(id)) { botsGroup.remove(entry.root); scene.remove(entry.ik.group); botEntries.delete(id); }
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
          rig, onWalkerId: p.onWalkerId, dead: p.dead,
          lx: p.lx, ly: p.ly, lz: p.lz, tlx: p.lx, tly: p.ly, tlz: p.lz,
          wx: p.wx, wy: p.wy, wz: p.wz, twx: p.wx, twy: p.wy, twz: p.wz,
          yaw: p.yaw, tyaw: p.yaw, spd: p.spd || 0, stationUid: p.stationUid, stationType: p.stationType
        };
        attachRigToParent(entry, p.onWalkerId);
        playerRigs.set(p.id, entry);
      } else {
        if (entry.onWalkerId !== p.onWalkerId) {
          entry.onWalkerId = p.onWalkerId;
          attachRigToParent(entry, p.onWalkerId);
          entry.lx = p.lx; entry.ly = p.ly; entry.lz = p.lz;
          entry.wx = p.wx; entry.wy = p.wy; entry.wz = p.wz;
        }
        entry.dead = p.dead;
        entry.tlx = p.lx; entry.tly = p.ly; entry.tlz = p.lz;
        entry.twx = p.wx; entry.twy = p.wy; entry.twz = p.wz;
        entry.tyaw = p.yaw; entry.spd = p.spd || 0;
        entry.stationUid = p.stationUid; entry.stationType = p.stationType;
      }
    }
    for (const [id, entry] of playerRigs.entries()) {
      if (!seen.has(id)) {
        if (entry.rig.root.parent) entry.rig.root.parent.remove(entry.rig.root);
        playerRigs.delete(id);
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const CENTER_NDC = new THREE.Vector2(0, 0);

  function pickHangarModule(clientX, clientY) {
    if (transformControls.dragging) return null;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    raycaster.far = 260;
    const hits = raycaster.intersectObjects(hangarDeckGroup.children, true);
    for (const h of hits) {
      if (h.object.userData && h.object.userData.modUid) return h.object.userData.modUid;
    }
    return null;
  }

  function raycastExpeditionCrosshair(isOnGround, allowPanels = false) {
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = 340;
    const hits = raycaster.intersectObjects([cratesGroup, expWalkersGroup, groundPlayersGroup, botsGroup], true);
    for (const h of hits) {
      if (h.object.isSprite) continue;
      const ud = h.object.userData || {};
      if (ud.crateId && h.distance <= 11.5) {
        return { kind: "crate", crateId: ud.crateId, tier: ud.crateTier, topRarity: ud.topRarity, distance: h.distance };
      }
      if (ud.playerId && ud.playerId !== localPlayerId) {
        return { kind: "player", playerId: ud.playerId, distance: h.distance };
      }
      if (ud.modUid) {
        if (ud.category === "panel" && !allowPanels) continue;
        const maxD = (ud.category === "ladder" && isOnGround) ? 11.5 : 7.6;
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
    const spd = msg.speed || (msg.isAuto ? 245 : 155);
    const gravity = msg.gravity || (msg.isAuto ? 17 : 25);

    const shell = buildNavalShellMesh(Boolean(msg.isAuto), Boolean(msg.isBot), msg.shellRarity || "common");
    shell.position.copy(startW).addScaledVector(dir, msg.isAuto ? 2.6 : 2.3);
    tmpQuat.setFromUnitVectors(UP_Y, dir);
    shell.quaternion.copy(tmpQuat);
    fxGroup.add(shell);

    projectiles.push({ mesh: shell, vel: dir.multiplyScalar(spd), gravity, born: performance.now() });
    spawnBurst(shell.position, msg.isBot ? 0xc084fc : 0xffd166, msg.isAuto ? 1.35 : 2.4);
  }

  function spawnBurst(pos, colHex = 0xf97316, maxScale = 5.0) {
    const m = new THREE.Mesh(UNIT_SPH, new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.85 }));
    m.position.copy(pos);
    fxGroup.add(m);
    bursts.push({ mesh: m, born: performance.now(), maxScale });
  }

  function spawnExplosion(x, y, z, scale = 5.5) {
    spawnBurst(new THREE.Vector3(x, y, z), 0xf97316, scale);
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
      if (p.mesh.position.y <= gy + 0.3 || (nowMs - p.born) > 4800) {
        fxGroup.remove(p.mesh);
        projectiles.splice(i, 1);
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const age = (nowMs - b.born) / 380;
      if (age >= 1) { fxGroup.remove(b.mesh); bursts.splice(i, 1); }
      else { b.mesh.scale.setScalar(0.5 + age * b.maxScale); b.mesh.material.opacity = (1 - age) * 0.85; }
    }
  }

  function wrapA(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function lerpA(a, b, t) { return wrapA(a + wrapA(b - a) * t); }

  function renderHangar(nowMs, dt, smokeColorHex) {
    orbitControls.update();
    solveIKSet(hangarIK, hangarRoot, dt, 0, 0, activeWorldSeed, true);
    for (const entry of hangarModuleGroups.values()) {
      setModuleGhostVisual(entry.group, false);
      if (entry.group.userData.flywheel) entry.group.userData.flywheel.rotation.z += dt * 3.5;
      if (entry.group.userData.dmgBeacon) entry.group.userData.dmgBeacon.visible = false;
      if (entry.group.userData.doorLeaf) entry.group.userData.doorLeaf.rotation.y = 0;
    }
    if (smokeColorHex) hangarSmokeMat.color.set(smokeColorHex);
    const st = hangarEngineStacks[0];
    for (const sp of hangarSmokePuffs) {
      const cyc = ((nowMs * 0.00042 + sp.offset) % 1);
      sp.mesh.position.set(st.x + Math.sin(cyc * 5) * 0.8, st.y + cyc * 11.5, st.z);
      sp.mesh.scale.setScalar(0.5 + cyc * 1.6);
    }
    renderer.render(scene, camera);
  }

  function renderExpedition(nowMs, dt, frame, localYaw, aimPitch) {
    const isStorm = Boolean(frame.stormActive);
    scene.background.setHex(isStorm ? 0x9a4a1a : 0xc99c63);
    scene.fog.color.setHex(isStorm ? 0x9a4a1a : 0xc99c63);
    scene.fog.density = isStorm ? 0.0082 : 0.0011;
    stormPoints.visible = isStorm;

    const s = 1 - Math.exp(-16 * dt);
    const doorLerp = 1 - Math.exp(-12 * dt);

    // 1. Update ALL live Walkers in this desert world (including enemy Walkers you can board!)
    const walkerMap = new Map();
    for (const ws of (frame.walkers || [])) {
      walkerMap.set(ws.id, ws);
      const wk = expWalkers.get(ws.id);
      if (!wk) continue;

      wk.x = ws.x; wk.y = ws.y; wk.z = ws.z; wk.yaw = ws.yaw;
      wk.root.position.set(ws.x, ws.y, ws.z);
      wk.root.rotation.set(0, ws.yaw, 0);

      const wvx = (-Math.sin(ws.yaw)) * (ws.vFwd || 0) + (Math.cos(ws.yaw)) * (ws.vStrafe || 0);
      const wvz = (-Math.cos(ws.yaw)) * (ws.vFwd || 0) + (-Math.sin(ws.yaw)) * (ws.vStrafe || 0);
      const stepCb = ws.id === frame.homeWalkerId ? callbacks.onLegStep : null;
      solveIKSet(wk.ik, wk.root, dt, wvx, wvz, activeWorldSeed, false, stepCb);

      const hps = ws.moduleHps || {};
      const doors = ws.doorStates || {};
      const myEntry = playerRigs.get(localPlayerId);

      for (const entry of wk.moduleGroups.values()) {
        const ud = entry.group.userData;
        const maxHp = entry.spec.hp || 100;
        const curHp = hps[entry.mod.uid] ?? maxHp;
        const broken = curHp <= 0;

        // 0-HP GHOST TRANSPARENCY!
        setModuleGhostVisual(entry.group, broken);

        if (ud.dmgBeacon) {
          if (curHp < maxHp) {
            ud.dmgBeacon.visible = true;
            ud.dmgBeacon.material.color.setHex(broken ? 0xef4444 : 0xf97316);
            const pulse = 0.25 + Math.abs(Math.sin(nowMs * (broken ? 0.012 : 0.005))) * 0.25;
            ud.dmgBeacon.scale.setScalar(broken ? pulse + 0.16 : pulse);
          } else {
            ud.dmgBeacon.visible = false;
          }
        }
        if (ud.doorLeaf) {
          const targetRot = (doors[entry.mod.uid] || broken) ? -1.55 : 0;
          ud.doorLeaf.rotation.y += (targetRot - ud.doorLeaf.rotation.y) * doorLerp;
        }
        if (ud.flywheel && !broken) ud.flywheel.rotation.z += dt * 5.0;
        if (ud.wheelGroup) ud.wheelGroup.rotation.z = -(ws.helmTurn || 0) * 2.2;
        if (ud.leverGroup) ud.leverGroup.rotation.x = -(ws.throttle || 0) * 0.35;
        if (ud.turretYaw && myEntry && myEntry.onWalkerId === ws.id && myEntry.stationUid === entry.mod.uid) {
          ud.turretYaw.rotation.y = clampCannonRelativeYaw(localYaw - entry.group.rotation.y);
          ud.barrelPitch.rotation.x = Math.max(-0.35, Math.min(0.68, aimPitch));
        }
      }

      // TALL RARITY-COLORED ENGINE SMOKE PLUME (visible far across the dunes!)
      const engAlive = (ws.aliveEngineCount ?? 1) > 0;
      wk.smokeMat.color.set(engAlive ? (ws.smokeColor || "#4ade80") : "#27272a");
      for (let i = 0; i < wk.smokePuffs.length; i++) {
        const sp = wk.smokePuffs[i];
        const st = wk.engineStacks[i % wk.engineStacks.length];
        const cyc = ((nowMs * 0.00038 + sp.offset) % 1);
        sp.mesh.position.set(
          st.x + Math.sin(cyc * 7 + i) * (1.2 + cyc * 3.4),
          st.y + cyc * 22.0,
          st.z + cyc * 3.2
        );
        sp.mesh.scale.setScalar(0.65 + cyc * 2.8);
      }
    }

    // 2. Step Fortress Bots + Their 4 IK Legs + Their Tall Rarity Smoke Plumes!
    for (const bot of botEntries.values()) {
      bot.x += (bot.tx - bot.x) * s; bot.y += (bot.ty - bot.y) * s; bot.z += (bot.tz - bot.z) * s;
      bot.yaw = lerpA(bot.yaw, bot.tyaw, s);
      bot.root.position.set(bot.x, bot.y, bot.z);
      bot.root.rotation.set(0, bot.yaw, 0);
      solveIKSet(bot.ik, bot.root, dt, (-Math.sin(bot.yaw)) * (bot.vFwd || 0), (-Math.cos(bot.yaw)) * (bot.vFwd || 0), activeWorldSeed, false);

      for (let i = 0; i < bot.smokePuffs.length; i++) {
        const sp = bot.smokePuffs[i];
        const cyc = ((nowMs * 0.00036 + sp.offset) % 1);
        sp.mesh.position.set(
          bot.stackPos.x + Math.sin(cyc * 6 + i) * (1.4 + cyc * 3.8),
          bot.stackPos.y + cyc * 23.0,
          bot.stackPos.z + cyc * 3.5
        );
        sp.mesh.scale.setScalar(0.75 + cyc * 3.0);
      }
    }

    // 3. Step Players
    let myEntry = null;
    for (const [id, entry] of playerRigs.entries()) {
      entry.lx += (entry.tlx - entry.lx) * s; entry.ly += (entry.tly - entry.ly) * s; entry.lz += (entry.tlz - entry.lz) * s;
      entry.wx += (entry.twx - entry.wx) * s; entry.wy += (entry.twy - entry.wy) * s; entry.wz += (entry.twz - entry.wz) * s;
      entry.yaw = lerpA(entry.yaw, entry.tyaw, s);
      if (entry.onWalkerId) entry.rig.root.position.set(entry.lx, deckH + entry.ly, entry.lz);
      else entry.rig.root.position.set(entry.wx, entry.wy, entry.wz);
      entry.rig.body.rotation.y = entry.yaw;
      const sw = entry.spd > 1 ? Math.sin(nowMs * 0.015) * 0.65 : 0;
      entry.rig.legL.rotation.x = sw; entry.rig.legR.rotation.x = -sw;
      entry.rig.root.visible = id !== localPlayerId && !entry.dead;
      if (id === localPlayerId) myEntry = entry;
    }

    stepFX(nowMs, dt);

    // 4. Camera on Current Walker OR Desert Floor / Mid-Air Jump!
    let eyeWorld = new THREE.Vector3(0, deckH + 2.15, 0);
    let worldYaw = localYaw;
    if (myEntry && myEntry.onWalkerId && expWalkers.has(myEntry.onWalkerId)) {
      const curWk = expWalkers.get(myEntry.onWalkerId);
      curWk.root.updateMatrixWorld(true);
      eyeWorld.set(myEntry.lx, deckH + myEntry.ly + 2.05, myEntry.lz);
      curWk.root.localToWorld(eyeWorld);
      worldYaw = curWk.yaw + localYaw;
    } else if (myEntry) {
      eyeWorld.set(myEntry.wx, myEntry.wy + 2.05, myEntry.wz);
      worldYaw = localYaw;
    }

    if (isStorm) {
      stormPoints.position.copy(eyeWorld);
      const arr = stormGeo.attributes.position.array;
      for (let i = 0; i < stormCount; i++) {
        arr[i * 3] -= 48 * dt;
        if (arr[i * 3] < -55) arr[i * 3] += 110;
      }
      stormGeo.attributes.position.needsUpdate = true;
    }

    const cosP = Math.cos(aimPitch), sinP = Math.sin(aimPitch);
    const dirX = -Math.sin(worldYaw) * cosP;
    const dirY = sinP;
    const dirZ = -Math.cos(worldYaw) * cosP;

    camera.position.copy(eyeWorld);
    camera.lookAt(eyeWorld.x + dirX * 200, eyeWorld.y + dirY * 200, eyeWorld.z + dirZ * 200);
    camera.updateMatrixWorld(true);

    renderer.render(scene, camera);
    return { worldYaw, aimPitch };
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    setSceneMode,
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
    setExpeditionWalkers,
    addExpeditionWalker,
    removeExpeditionWalker,
    getExpeditionModuleBaseRot,
    raycastExpeditionCrosshair,
    syncBots,
    syncPlayers,
    spawnCannonShot,
    spawnExplosion,
    renderHangar,
    renderExpedition,
    resize,
    isGizmoDragging: () => transformControls.dragging
  };
}
