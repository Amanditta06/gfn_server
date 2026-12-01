// =========================================================================
// odnr/clientWorld.js — Outlaw Desert: No Return 3D Engine (Three.js)
// Blender Gizmos (TransformControls + OrbitControls) • 2-Bone IK Spider Legs
// Detailed Steampunk Modules • Solid Desert Obstacles • Cannon Ballistics
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  DESERT_OBSTACLES,
  getModulePos,
  getModuleRotRad,
  getWalkerFootprint,
  getDesertHeight
} from "./catalog.js";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 14);
const UNIT_SPH = new THREE.SphereGeometry(1, 12, 10);
const UNIT_TOR = new THREE.TorusGeometry(1, 0.14, 8, 20);
const UNIT_ROCK = new THREE.DodecahedronGeometry(1, 1);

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

const MAT_IRON   = new THREE.MeshStandardMaterial({ color: "#3b3835", roughness: 0.55, metalness: 0.65 });
const MAT_DARK   = new THREE.MeshStandardMaterial({ color: "#1f1d1b", roughness: 0.65, metalness: 0.55 });
const MAT_BRASS  = new THREE.MeshStandardMaterial({ color: "#d49b38", roughness: 0.34, metalness: 0.82 });
const MAT_COPPER = new THREE.MeshStandardMaterial({ color: "#b85d38", roughness: 0.42, metalness: 0.75 });
const MAT_WOOD   = new THREE.MeshStandardMaterial({ color: "#6e472b", roughness: 0.86, metalness: 0.05 });
const MAT_WOOD_D = new THREE.MeshStandardMaterial({ color: "#4e311c", roughness: 0.90, metalness: 0.05 });
const MAT_GLOW   = new THREE.MeshStandardMaterial({ color: "#ff7a18", emissive: "#ff5500", emissiveIntensity: 1.4, roughness: 0.4 });

function makeNameTag(text, borderCol = "#facc15") {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 56;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(22, 15, 10, 0.86)";
  g.fillRect(4, 4, 248, 48);
  g.strokeStyle = borderCol;
  g.lineWidth = 4;
  g.strokeRect(4, 4, 248, 48);
  g.fillStyle = "#fef3c7";
  g.font = "bold 20px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(4.5, 1.0, 1);
  return sp;
}

// ==================== DETAILED STEAMPUNK MODULE BUILDER ====================
function buildDetailedModuleMesh(mod, spec) {
  const mg = new THREE.Group();
  const rCol = RARITIES[spec.rarity]?.color || "#22c55e";
  const rMat = new THREE.MeshStandardMaterial({ color: rCol, emissive: rCol, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.4 });
  const ts = ODNR_CONFIG.deckTileSize;

  if (spec.category === "panel") {
    const isIron = spec.id === "panel_iron";
    const baseMat = isIron ? MAT_IRON : MAT_WOOD;
    // Main panel slab (top sits cleanly at y = 0)
    addPart(mg, UNIT_BOX, baseMat, 0, -0.35, 0, ts - 0.06, 0.70, ts - 0.06);
    // Underside cross girder
    addPart(mg, UNIT_BOX, MAT_DARK, 0, -0.76, 0, ts * 0.85, 0.18, 0.32);
    addPart(mg, UNIT_BOX, MAT_DARK, 0, -0.76, 0, 0.32, 0.18, ts * 0.85);
    // Plank seams or steel ribs
    const trimMat = isIron ? MAT_BRASS : MAT_WOOD_D;
    for (let s = -1.1; s <= 1.11; s += 0.73) {
      addPart(mg, UNIT_BOX, trimMat, s, 0.015, 0, 0.07, 0.04, ts - 0.16);
    }
    // 4 brass corner rivets
    const off = ts * 0.42;
    for (const [rx, rz] of [[-off, -off], [off, -off], [-off, off], [off, off]]) {
      addPart(mg, UNIT_CYL, MAT_BRASS, rx, 0.03, rz, 0.11, 0.06, 0.11);
    }
  } else if (spec.category === "engine") {
    // Heavy cast-iron pedestal + horizontal riveted steam boiler
    addPart(mg, UNIT_BOX, MAT_DARK, 0, 0.28, 0, 2.5, 0.55, 2.7);
    addPart(mg, UNIT_CYL, MAT_IRON, 0, 1.35, 0.1, 0.96, 2.35, 0.96, Math.PI * 0.5, 0, 0);
    // Brass boiler bands
    for (const bz of [-0.75, 0, 0.75]) {
      addPart(mg, UNIT_CYL, MAT_BRASS, 0, 1.35, 0.1 + bz, 1.01, 0.14, 1.01, Math.PI * 0.5, 0, 0);
    }
    // Glowing coal firebox furnace front
    addPart(mg, UNIT_BOX, MAT_GLOW, 0, 1.15, -1.10, 0.95, 0.62, 0.12);
    for (let gx = -0.35; gx <= 0.36; gx += 0.18) {
      addPart(mg, UNIT_BOX, MAT_DARK, gx, 1.15, -1.17, 0.05, 0.65, 0.06);
    }
    // Side copper steam manifolds
    addPart(mg, UNIT_CYL, MAT_COPPER, -1.05, 1.35, 0.1, 0.18, 2.1, 0.18, Math.PI * 0.5, 0, 0);
    addPart(mg, UNIT_CYL, MAT_COPPER,  1.05, 1.35, 0.1, 0.18, 2.1, 0.18, Math.PI * 0.5, 0, 0);
    // Tall Steampunk Smokestack with rarity-colored glow ring!
    addPart(mg, UNIT_CYL, MAT_DARK, 0, 2.9, 0.35, 0.42, 2.5, 0.42);
    addPart(mg, UNIT_CYL, MAT_BRASS, 0, 4.1, 0.35, 0.58, 0.25, 0.58);
    addPart(mg, UNIT_CYL, rMat, 0, 3.65, 0.35, 0.48, 0.28, 0.48);
  } else if (spec.category === "generator") {
    addPart(mg, UNIT_BOX, MAT_DARK, 0, 0.25, 0, 2.2, 0.5, 2.2);
    // Twin copper dynamo coils
    addPart(mg, UNIT_CYL, MAT_COPPER, -0.58, 1.15, 0, 0.44, 1.4, 0.44);
    addPart(mg, UNIT_CYL, MAT_COPPER,  0.58, 1.15, 0, 0.44, 1.4, 0.44);
    for (const ry of [0.8, 1.15, 1.5]) {
      addPart(mg, UNIT_TOR, rMat, -0.58, ry, 0, 0.48, 0.48, 0.48, Math.PI * 0.5, 0, 0);
      addPart(mg, UNIT_TOR, rMat,  0.58, ry, 0, 0.48, 0.48, 0.48, Math.PI * 0.5, 0, 0);
    }
    // Glowing top capacitor spheres
    addPart(mg, UNIT_SPH, rMat, -0.58, 2.05, 0, 0.34, 0.34, 0.34);
    addPart(mg, UNIT_SPH, rMat,  0.58, 2.05, 0, 0.34, 0.34, 0.34);
    // Spinning brass flywheel on front
    const flywheel = new THREE.Group();
    flywheel.position.set(0, 1.15, -0.92);
    addPart(flywheel, UNIT_TOR, MAT_BRASS, 0, 0, 0, 0.62, 0.62, 0.62);
    addPart(flywheel, UNIT_BOX, MAT_IRON, 0, 0, 0, 1.2, 0.12, 0.12);
    addPart(flywheel, UNIT_BOX, MAT_IRON, 0, 0, 0, 0.12, 1.2, 0.12);
    mg.add(flywheel);
    mg.userData.flywheel = flywheel;
  } else if (spec.category === "cannon") {
    // Rotating brass azimuth ring base
    addPart(mg, UNIT_CYL, MAT_IRON, 0, 0.18, 0, 1.25, 0.36, 1.25);
    addPart(mg, UNIT_TOR, MAT_BRASS, 0, 0.36, 0, 1.15, 1.15, 1.15, Math.PI * 0.5, 0, 0);

    const turretYaw = new THREE.Group();
    turretYaw.position.set(0, 0.36, 0);
    // Timber & iron carriage cheeks
    addPart(turretYaw, UNIT_BOX, MAT_WOOD, -0.58, 0.55, 0.15, 0.24, 0.95, 1.6);
    addPart(turretYaw, UNIT_BOX, MAT_WOOD,  0.58, 0.55, 0.15, 0.24, 0.95, 1.6);
    addPart(turretYaw, UNIT_CYL, MAT_BRASS, -0.74, 0.26, -0.45, 0.28, 0.12, 0.28, 0, 0, Math.PI * 0.5);
    addPart(turretYaw, UNIT_CYL, MAT_BRASS,  0.74, 0.26, -0.45, 0.28, 0.12, 0.28, 0, 0, Math.PI * 0.5);

    const barrelPitch = new THREE.Group();
    barrelPitch.position.set(0, 0.95, 0);
    // Multi-stage tapered steampunk cannon barrel facing Local -Z
    addPart(barrelPitch, UNIT_CYL, MAT_DARK, 0, 0, 0.2, 0.44, 1.2, 0.44, Math.PI * 0.5, 0, 0);
    addPart(barrelPitch, UNIT_CYL, MAT_IRON, 0, 0, -1.05, 0.34, 1.7, 0.34, Math.PI * 0.5, 0, 0);
    addPart(barrelPitch, UNIT_CYL, MAT_BRASS, 0, 0, -1.92, 0.40, 0.22, 0.40, Math.PI * 0.5, 0, 0);
    addPart(barrelPitch, UNIT_SPH, MAT_BRASS, 0, 0, 0.88, 0.32, 0.32, 0.32);
    // Rarity-colored breach ring & hydraulic recoil cylinder
    addPart(barrelPitch, UNIT_CYL, rMat, 0, 0, -0.35, 0.42, 0.24, 0.42, Math.PI * 0.5, 0, 0);
    addPart(barrelPitch, UNIT_CYL, MAT_COPPER, 0, -0.36, -0.45, 0.12, 1.3, 0.12, Math.PI * 0.5, 0, 0);

    turretYaw.add(barrelPitch);
    mg.add(turretYaw);
    mg.userData.turretYaw = turretYaw;
    mg.userData.barrelPitch = barrelPitch;
  } else if (spec.category === "helm") {
    // Ornate brass binnacle pedestal & compass dome
    addPart(mg, UNIT_BOX, MAT_WOOD_D, 0, 0.14, 0, 1.45, 0.28, 1.25);
    addPart(mg, UNIT_CYL, MAT_WOOD, 0, 0.85, -0.15, 0.30, 1.3, 0.30);
    addPart(mg, UNIT_CYL, MAT_BRASS, 0, 1.56, -0.15, 0.38, 0.22, 0.38);
    addPart(mg, UNIT_SPH, "#38bdf8", 0, 1.72, -0.15, 0.24, 0.18, 0.24);

    // Real 8-spoked Ship's Wheel facing the captain (+Z side)
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 1.38, 0.26);
    addPart(wheelGroup, UNIT_TOR, MAT_WOOD, 0, 0, 0, 0.72, 0.72, 0.72);
    addPart(wheelGroup, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.20, 0.22, 0.20, Math.PI * 0.5, 0, 0);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI;
      addPart(wheelGroup, UNIT_CYL, MAT_BRASS, 0, 0, 0, 0.055, 1.85, 0.055, 0, 0, ang);
    }
    mg.add(wheelGroup);
    mg.userData.wheelGroup = wheelGroup;

    // Brass Steam Throttle Telegraph Lever (tilts dynamically with Walker throttle!)
    addPart(mg, UNIT_CYL, MAT_DARK, 0.72, 0.75, 0, 0.14, 1.3, 0.14);
    addPart(mg, UNIT_CYL, MAT_BRASS, 0.72, 1.45, 0, 0.28, 0.18, 0.28, 0, 0, Math.PI * 0.5);
    const leverGroup = new THREE.Group();
    leverGroup.position.set(0.72, 1.45, 0);
    addPart(leverGroup, UNIT_CYL, MAT_BRASS, 0, 0.28, 0, 0.05, 0.55, 0.05);
    addPart(leverGroup, UNIT_SPH, "#ef4444", 0, 0.58, 0, 0.12, 0.12, 0.12);
    mg.add(leverGroup);
    mg.userData.leverGroup = leverGroup;
  } else if (spec.category === "ladder") {
    // Hanging iron & wood boarding ladder
    addPart(mg, UNIT_CYL, MAT_IRON, -0.52, -2.6, 0, 0.09, 6.4, 0.09);
    addPart(mg, UNIT_CYL, MAT_IRON,  0.52, -2.6, 0, 0.09, 6.4, 0.09);
    addPart(mg, UNIT_TOR, MAT_BRASS, -0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
    addPart(mg, UNIT_TOR, MAT_BRASS,  0.52, 0.65, -0.22, 0.24, 0.24, 0.24, 0, Math.PI * 0.5, 0);
    for (let ry = -5.4; ry <= 0.2; ry += 0.68) {
      addPart(mg, UNIT_CYL, MAT_WOOD, 0, ry, 0, 0.065, 1.05, 0.065, 0, 0, Math.PI * 0.5);
    }
  } else if (spec.category === "cargo") {
    addPart(mg, UNIT_BOX, MAT_WOOD, 0, 0.58, 0, 1.9, 1.12, 1.3);
    addPart(mg, UNIT_CYL, MAT_WOOD_D, 0, 1.15, 0, 0.65, 1.9, 0.65, 0, 0, Math.PI * 0.5);
    addPart(mg, UNIT_BOX, MAT_BRASS, -0.68, 0.72, 0, 0.14, 1.25, 1.38);
    addPart(mg, UNIT_BOX, MAT_BRASS,  0.68, 0.72, 0, 0.14, 1.25, 1.38);
    addPart(mg, UNIT_BOX, MAT_BRASS, 0, 0.88, -0.68, 0.28, 0.34, 0.12);
  } else {
    // Sloped Armored Steampunk Bulwark with brass rail & firing slit
    addPart(mg, UNIT_BOX, MAT_IRON, 0, 0.62, 0, 3.1, 1.24, 0.42);
    addPart(mg, UNIT_BOX, MAT_DARK, -1.25, 1.48, 0, 0.62, 0.55, 0.40);
    addPart(mg, UNIT_BOX, MAT_DARK,  1.25, 1.48, 0, 0.62, 0.55, 0.40);
    addPart(mg, UNIT_BOX, MAT_BRASS, 0, 1.78, 0, 3.2, 0.16, 0.46);
    for (let rx = -1.2; rx <= 1.21; rx += 0.6) {
      addPart(mg, UNIT_CYL, MAT_BRASS, rx, 0.65, -0.22, 0.08, 0.08, 0.08, Math.PI * 0.5, 0, 0);
    }
  }

  mg.userData.modUid = mod.uid;
  mg.userData.partId = mod.partId;
  mg.userData.category = spec.category;
  mg.userData.name = spec.name;
  mg.traverse((o) => {
    if (o.isMesh) {
      o.userData.modUid = mod.uid;
      o.userData.partId = mod.partId;
      o.userData.category = spec.category;
      o.userData.name = spec.name;
    }
  });
  return mg;
}

function buildOutlawRig(name) {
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
  addPart(body, UNIT_CYL, MAT_BRASS, 0, 1.42, 0.26, 0.22, 0.55, 0.22);

  const head = new THREE.Group(); head.position.set(0, 2.08, 0);
  addPart(head, UNIT_BOX, "#e6b891", 0, 0, 0, 0.50, 0.50, 0.50);
  addPart(head, UNIT_CYL, "#1c1917", 0, 0.30, 0, 0.65, 0.08, 0.65);
  addPart(head, UNIT_CYL, "#292524", 0, 0.48, 0, 0.36, 0.30, 0.36);
  // Steampunk brass goggles facing forward (-Z)
  addPart(head, UNIT_CYL, MAT_BRASS, -0.12, 0.04, -0.26, 0.09, 0.08, 0.09, Math.PI * 0.5, 0, 0);
  addPart(head, UNIT_CYL, MAT_BRASS,  0.12, 0.04, -0.26, 0.09, 0.08, 0.09, Math.PI * 0.5, 0, 0);
  body.add(head);

  const tag = makeNameTag(name || "Outlaw", "#facc15");
  tag.position.set(0, 2.85, 0);
  root.add(tag);

  return { root, body, legL, legR };
}

// ==================== 2-BONE ANALYTICAL IK SPIDER LEG FACTORY ====================
function buildIKLegVisual() {
  const root = new THREE.Group();

  // Upper Thigh (length 1 along +Y, scaled dynamically to exact L1)
  const upperGroup = new THREE.Group();
  addPart(upperGroup, UNIT_BOX, MAT_IRON, 0, 0.5, 0, 0.72, 1.0, 0.72);
  addPart(upperGroup, UNIT_CYL, MAT_BRASS, 0, 0.5, 0.42, 0.16, 0.85, 0.16); // Hydraulic piston rod
  addPart(upperGroup, UNIT_CYL, MAT_COPPER, 0, 0.25, 0.42, 0.22, 0.42, 0.22); // Hydraulic sleeve
  root.add(upperGroup);

  // Brass Knee Joint Assembly
  const kneeJoint = new THREE.Group();
  addPart(kneeJoint, UNIT_SPH, MAT_BRASS, 0, 0, 0, 0.78, 0.78, 0.78);
  addPart(kneeJoint, UNIT_CYL, MAT_DARK, 0, 0, 0, 0.45, 1.15, 0.45, 0, 0, Math.PI * 0.5);
  root.add(kneeJoint);

  // Lower Shin (length 1 along +Y, scaled dynamically to exact L2)
  const lowerGroup = new THREE.Group();
  addPart(lowerGroup, UNIT_CYL, MAT_DARK, 0, 0.5, 0, 0.34, 1.0, 0.34);
  addPart(lowerGroup, UNIT_BOX, MAT_IRON, 0, 0.65, 0, 0.58, 0.45, 0.58); // Armor shin guard
  addPart(lowerGroup, UNIT_CYL, MAT_BRASS, 0, 0.42, 0.30, 0.12, 0.62, 0.12);
  root.add(lowerGroup);

  // Articulated Armored Mechanical Footpad (sits flush on terrain!)
  const footPad = new THREE.Group();
  addPart(footPad, UNIT_CYL, MAT_BRASS, 0, 0.22, 0, 1.18, 0.42, 1.18);
  addPart(footPad, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 2.4, 0.26, 0.42);
  addPart(footPad, UNIT_BOX, MAT_DARK, 0, 0.14, 0, 0.42, 0.26, 2.4);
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

// ==================== MAIN 3D ENGINE ====================
export function createWorld3D(canvas, callbacks = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc99c63);
  scene.fog = new THREE.FogExp2(0xc99c63, 0.0014);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.35, 1800);

  const hemi = new THREE.HemisphereLight(0xfff4da, 0x5c3a1d, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe9bd, 1.35);
  sun.position.set(220, 340, 180);
  scene.add(sun);
  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.35);
  rimLight.position.set(-160, 120, -200);
  scene.add(rimLight);

  // --- BLENDER-STYLE HANGAR CONTROLS (ORBIT + TRANSFORM GIZMOS) ---
  const orbitControls = new OrbitControls(camera, canvas);
  orbitControls.enableDamping = true;
  orbitControls.dampingFactor = 0.08;
  orbitControls.maxPolarAngle = Math.PI * 0.49;
  orbitControls.minDistance = 7;
  orbitControls.maxDistance = 85;
  orbitControls.target.set(0, ODNR_CONFIG.deckHeight + 0.5, 0);

  const transformControls = new TransformControls(camera, canvas);
  transformControls.setSpace("local");
  transformControls.setSize(0.85);
  scene.add(transformControls);

  transformControls.addEventListener("dragging-changed", (ev) => {
    orbitControls.enabled = !ev.value;
  });

  // --- HANGAR STUDIO ENVIRONMENT (FLOOR, GRID, TURNTABLE, BOW INDICATOR) ---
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

  // Clear "BOW / FRONT (-Z)" Floor Arrow so player always knows which side is front!
  const bowArrow = new THREE.Group();
  bowArrow.position.set(0, 0.08, -14.5);
  addPart(bowArrow, new THREE.ConeGeometry(1.4, 3.0, 4), "#facc15", 0, 0.1, -1.2, 1, 1, 1, -Math.PI * 0.5, 0, 0);
  addPart(bowArrow, UNIT_BOX, "#eab308", 0, 0.1, 1.2, 0.65, 0.14, 2.4);
  const bowLbl = makeNameTag("▲ BOW (FRONT)", "#facc15");
  bowLbl.position.set(0, 1.8, -2.5);
  bowArrow.add(bowLbl);
  studioGroup.add(bowArrow);
  scene.add(studioGroup);

  // --- DESERT EXPEDITION ENVIRONMENT (TERRAIN + SOLID OBSTACLES + EXTRACTION BEACON) ---
  const desertGroup = new THREE.Group();
  const size = ODNR_CONFIG.worldHalfSize * 2;
  const tGeo = new THREE.PlaneGeometry(size, size, 128, 128);
  tGeo.rotateX(-Math.PI * 0.5);
  const posAttr = tGeo.attributes.position;
  const cols = new Float32Array(posAttr.count * 3);
  const cSandLow = new THREE.Color("#b88244");
  const cSandHigh = new THREE.Color("#deb070");
  const cTmp = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i), vz = posAttr.getZ(i);
    const h = getDesertHeight(vx, vz);
    posAttr.setY(i, h);
    cTmp.copy(cSandLow).lerp(cSandHigh, Math.max(0, Math.min(1, (h + 10) / 22)));
    cols[i * 3] = cTmp.r; cols[i * 3 + 1] = cTmp.g; cols[i * 3 + 2] = cTmp.b;
  }
  posAttr.needsUpdate = true;
  tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  tGeo.computeVertexNormals();
  desertGroup.add(new THREE.Mesh(tGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

  // Extraction Beacon at (0, 0)
  const extractY = getDesertHeight(0, 0);
  const extractRing = new THREE.Mesh(
    new THREE.RingGeometry(ODNR_CONFIG.extractionRadius - 1.8, ODNR_CONFIG.extractionRadius, 48),
    new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
  );
  extractRing.rotation.x = -Math.PI * 0.5;
  extractRing.position.set(0, extractY + 0.35, 0);
  desertGroup.add(extractRing);
  addPart(desertGroup, UNIT_CYL, MAT_BRASS, 0, extractY + 5, 0, 2.8, 10, 2.8);
  const beaconBeam = new THREE.Mesh(UNIT_CYL, new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22 }));
  beaconBeam.position.set(0, extractY + 70, 0);
  beaconBeam.scale.set(2.2, 140, 2.2);
  desertGroup.add(beaconBeam);

  // Render exact SOLID DESERT_OBSTACLES matching gameServer.js collision circles!
  const rockMat = new THREE.MeshStandardMaterial({ color: "#7d4b2d", roughness: 0.92, metalness: 0.05, flatShading: true });
  for (const obs of DESERT_OBSTACLES) {
    const og = new THREE.Group();
    og.position.set(obs.x, obs.y, obs.z);
    og.rotation.y = obs.rotY;
    if (obs.kind === "scrap_tower") {
      addPart(og, UNIT_CYL, MAT_IRON, 0, obs.scale * 0.75, 0, obs.radius * 0.85, obs.scale * 1.6, obs.radius * 0.85);
      addPart(og, UNIT_TOR, MAT_BRASS, 0, obs.scale * 1.1, 0, obs.radius * 0.95, obs.radius * 0.95, obs.radius * 0.95, Math.PI * 0.5, 0, 0);
      addPart(og, UNIT_BOX, MAT_DARK, 0, obs.scale * 1.45, 0, obs.radius * 1.8, 0.8, 0.8, 0, 0.4, 0.15);
    } else {
      addPart(og, UNIT_ROCK, rockMat, 0, obs.scale * 0.45, 0, obs.radius * 1.02, obs.scale * 0.88, obs.radius * 0.98);
      addPart(og, UNIT_ROCK, rockMat, obs.radius * 0.4, obs.scale * 0.25, -obs.radius * 0.3, obs.radius * 0.55, obs.scale * 0.52, obs.radius * 0.55);
    }
    desertGroup.add(og);
  }
  scene.add(desertGroup);

  // --- GIANT 4-LEGGED SPIDER WALKER HULL + MODULAR DECK ---
  const walkerRoot = new THREE.Group();
  const coreChassis = new THREE.Group();
  const deckGroup = new THREE.Group();
  const smokeGroup = new THREE.Group();
  const crewGroup = new THREE.Group();
  walkerRoot.add(coreChassis, deckGroup, smokeGroup, crewGroup);
  scene.add(walkerRoot);

  const deckH = ODNR_CONFIG.deckHeight;
  // Central mechanical core block underneath the legs (always solid!)
  addPart(coreChassis, UNIT_BOX, MAT_IRON, 0, deckH - 0.55, 0, 5.2, 1.15, 6.2);
  addPart(coreChassis, UNIT_CYL, MAT_BRASS, 0, deckH - 0.55, 0, 2.2, 1.35, 2.2);
  addPart(coreChassis, UNIT_TOR, MAT_COPPER, 0, deckH - 0.95, 0, 2.5, 2.5, 2.5, Math.PI * 0.5, 0, 0);

  // --- WORLD-SPACE 2-BONE IK SPIDER LEGS (NEVER SINK INTO TERRAIN!) ---
  const ikLegsGroup = new THREE.Group();
  scene.add(ikLegsGroup);

  const L1 = 7.6; // Upper thigh length
  const L2 = 9.8; // Lower shin length
  const legDefs = [
    { dirX: -1, dirZ: -1, pair: 0 }, // FL
    { dirX:  1, dirZ: -1, pair: 1 }, // FR
    { dirX: -1, dirZ:  1, pair: 1 }, // RL
    { dirX:  1, dirZ:  1, pair: 0 }  // RR
  ];

  const ikLegs = legDefs.map((def) => {
    const vis = buildIKLegVisual();
    ikLegsGroup.add(vis.root);
    return {
      def, vis,
      hipLocal: new THREE.Vector3(def.dirX * 3.8, deckH - 0.6, def.dirZ * 3.6),
      restLocal: new THREE.Vector3(def.dirX * 9.5, 0, def.dirZ * 7.8),
      curFoot: new THREE.Vector3(def.dirX * 9.5, 0, def.dirZ * 7.8),
      stepStart: new THREE.Vector3(),
      stepEnd: new THREE.Vector3(),
      stepT: 1,
      initialized: false
    };
  });

  // Engine Rarity Smoke Puffs
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.55 });
  const smokePuffs = [];
  const engineStacks = []; // Array of local stack positions
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(UNIT_SPH, smokeMat);
    smokeGroup.add(m);
    smokePuffs.push({ mesh: m, offset: i / 16 });
  }

  // Active Cannonballs & Impact Sparks
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const projectiles = [];
  const bursts = [];

  const moduleGroups = new Map(); // uid -> { group, mod, spec }
  const crewRigs = new Map();
  let localPlayerId = null;
  let selectedUid = null;
  let snapEnabled = true;
  let currentMode = "hangar"; // "hangar" | "expedition"
  let gizmoMode = "translate"; // "translate" | "rotate"

  // Sync TransformControls gizmo drag straight back into blueprint!
  transformControls.addEventListener("objectChange", () => {
    if (!selectedUid) return;
    const entry = moduleGroups.get(selectedUid);
    if (!entry) return;
    const mg = entry.group;
    const isPanel = entry.spec.category === "panel";
    const maxR = ODNR_CONFIG.maxBuildRadius;

    // Clamp & keep panels cleanly flush at deck level (y = deckH)
    mg.position.x = Math.max(-maxR, Math.min(maxR, mg.position.x));
    mg.position.z = Math.max(-maxR, Math.min(maxR, mg.position.z));
    if (isPanel) {
      mg.position.y = deckH;
    } else {
      mg.position.y = Math.max(deckH, Math.min(deckH + 8, mg.position.y));
    }
    // Keep rotations clean around vertical Y axis
    mg.rotation.x = 0;
    mg.rotation.z = 0;

    const lx = Math.round(mg.position.x * 100) / 100;
    const ly = isPanel ? 0 : Math.round((mg.position.y - deckH) * 100) / 100;
    const lz = Math.round(mg.position.z * 100) / 100;
    const rotRad = Math.round(mg.rotation.y * 1000) / 1000;

    entry.mod.lx = lx; entry.mod.ly = ly; entry.mod.lz = lz; entry.mod.rotRad = rotRad;
    if (callbacks.onBlueprintTransform) {
      callbacks.onBlueprintTransform(selectedUid, lx, ly, lz, rotRad);
    }
  });

  function applyTransformSnapRules() {
    if (!snapEnabled) {
      transformControls.setTranslationSnap(null);
      transformControls.setRotationSnap(null);
      return;
    }
    const entry = selectedUid ? moduleGroups.get(selectedUid) : null;
    const isPanel = entry && entry.spec.category === "panel";
    transformControls.setTranslationSnap(isPanel ? ODNR_CONFIG.deckTileSize : ODNR_CONFIG.deckTileSize * 0.25);
    transformControls.setRotationSnap(Math.PI / 12); // 15 deg steps
  }

  function setSnapEnabled(val) {
    snapEnabled = Boolean(val);
    applyTransformSnapRules();
  }

  function setGizmoMode(mode) {
    gizmoMode = mode === "rotate" ? "rotate" : "translate";
    transformControls.setMode(gizmoMode);
    if (gizmoMode === "rotate") {
      transformControls.showX = false;
      transformControls.showY = true;
      transformControls.showZ = false;
    } else {
      const entry = selectedUid ? moduleGroups.get(selectedUid) : null;
      const isPanel = entry && entry.spec.category === "panel";
      transformControls.showX = true;
      transformControls.showY = !isPanel;
      transformControls.showZ = true;
    }
  }

  function selectModule(uid) {
    selectedUid = uid || null;
    if (currentMode !== "hangar" || !selectedUid || !moduleGroups.has(selectedUid)) {
      transformControls.detach();
      return;
    }
    const entry = moduleGroups.get(selectedUid);
    transformControls.attach(entry.group);
    setGizmoMode(gizmoMode);
    applyTransformSnapRules();
  }

  function focusHangarOn(uid = null) {
    if (uid && moduleGroups.has(uid)) {
      const mg = moduleGroups.get(uid).group;
      const worldP = new THREE.Vector3();
      mg.getWorldPosition(worldP);
      orbitControls.target.copy(worldP).add(new THREE.Vector3(0, 0.8, 0));
      const offset = camera.position.clone().sub(orbitControls.target).normalize().multiplyScalar(11.5);
      camera.position.copy(orbitControls.target).add(offset);
    } else {
      orbitControls.target.set(0, deckH + 0.6, 0);
      camera.position.set(22, deckH + 15, 24);
    }
    orbitControls.update();
  }

  function setSceneMode(mode) {
    currentMode = mode;
    const isHangar = mode === "hangar";
    studioGroup.visible = isHangar;
    desertGroup.visible = !isHangar;
    crewGroup.visible = !isHangar;
    orbitControls.enabled = isHangar;
    transformControls.enabled = isHangar;
    transformControls.visible = isHangar;
    if (!isHangar) {
      transformControls.detach();
      for (const leg of ikLegs) leg.initialized = false;
    } else {
      scene.background.setHex(0x1a130d);
      scene.fog.density = 0;
      walkerRoot.position.set(0, 0, 0);
      walkerRoot.rotation.set(0, 0, 0);
      focusHangarOn(null);
      if (selectedUid && moduleGroups.has(selectedUid)) selectModule(selectedUid);
    }
  }

  // ==================== REBUILD WALKER MODULES & FOOTPRINT ====================
  function rebuildWalker(blueprint, keepSelectedUid = null) {
    transformControls.detach();
    while (deckGroup.children.length > 0) deckGroup.remove(deckGroup.children[0]);
    moduleGroups.clear();
    engineStacks.length = 0;

    const fp = getWalkerFootprint(blueprint);
    const hipX = Math.max(3.2, Math.min(9.5, fp.halfW * 0.68));
    const hipZ = Math.max(3.2, Math.min(10.5, fp.halfD * 0.62));
    for (const leg of ikLegs) {
      leg.hipLocal.set(leg.def.dirX * hipX, deckH - 0.55, leg.def.dirZ * hipZ);
      leg.restLocal.set(leg.def.dirX * (hipX + 5.6), 0, leg.def.dirZ * (hipZ + 4.0));
      leg.initialized = false;
    }

    for (const mod of (blueprint?.modules || [])) {
      const spec = PARTS[mod.partId];
      if (!spec) continue;
      const p = getModulePos(mod);
      const mg = buildDetailedModuleMesh(mod, spec);
      mg.position.set(p.lx, deckH + (spec.category === "panel" ? 0 : p.ly), p.lz);
      mg.rotation.y = getModuleRotRad(mod);
      deckGroup.add(mg);
      moduleGroups.set(mod.uid, { group: mg, mod, spec });

      if (spec.category === "engine") {
        engineStacks.push(new THREE.Vector3(p.lx, deckH + p.ly + 4.2, p.lz + 0.35));
      }
    }

    if (engineStacks.length === 0) engineStacks.push(new THREE.Vector3(0, deckH + 4.0, 2));
    if (keepSelectedUid && moduleGroups.has(keepSelectedUid)) {
      selectModule(keepSelectedUid);
    } else {
      selectedUid = null;
    }
  }

  // Click picking inside Hangar 3D viewport
  const raycaster = new THREE.Raycaster();
  function pickHangarModule(clientX, clientY) {
    if (transformControls.dragging) return null;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    raycaster.far = 260;
    const hits = raycaster.intersectObjects(deckGroup.children, true);
    for (const h of hits) {
      if (h.object.userData && h.object.userData.modUid) {
        return h.object.userData.modUid;
      }
    }
    return null;
  }

  // Center crosshair raycast during Expedition (strictly checks proximity + looking at Helm/Cannon!)
  const CENTER_NDC = new THREE.Vector2(0, 0);
  function raycastCrosshairModule(maxDist = 6.8) {
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = maxDist;
    const hits = raycaster.intersectObjects(deckGroup.children, true);
    for (const h of hits) {
      const ud = h.object.userData;
      if (ud && ud.modUid && ud.category !== "panel") {
        return { uid: ud.modUid, partId: ud.partId, category: ud.category, name: ud.name, distance: h.distance };
      }
    }
    return null;
  }

  // ==================== 2-BONE ANALYTICAL IK SOLVER FOR ALL 4 LEGS ====================
  const vHipW = new THREE.Vector3();
  const vIdealW = new THREE.Vector3();
  const vKneeW = new THREE.Vector3();
  const vDiff = new THREE.Vector3();
  const vHoriz = new THREE.Vector3();

  function solveSpiderLegsIK(dt, walkerState, isHangar) {
    walkerRoot.updateMatrixWorld(true);

    const anySteppingPair = [false, false];
    if (!isHangar) {
      for (const leg of ikLegs) {
        if (leg.stepT < 1) anySteppingPair[leg.def.pair] = true;
      }
    }

    const speedMag = isHangar ? 0 : Math.hypot(walkerState.vFwd || 0, walkerState.vStrafe || 0);
    const wy = isHangar ? 0 : walkerState.yaw;
    const leadVx = isHangar ? 0 : ((-Math.sin(wy)) * (walkerState.vFwd || 0) + (Math.cos(wy)) * (walkerState.vStrafe || 0));
    const leadVz = isHangar ? 0 : ((-Math.cos(wy)) * (walkerState.vFwd || 0) + (-Math.sin(wy)) * (walkerState.vStrafe || 0));

    for (const leg of ikLegs) {
      vHipW.copy(leg.hipLocal);
      walkerRoot.localToWorld(vHipW);

      vIdealW.copy(leg.restLocal);
      walkerRoot.localToWorld(vIdealW);

      if (isHangar) {
        leg.curFoot.set(vIdealW.x, 0.0, vIdealW.z);
        leg.stepT = 1;
      } else {
        // Predictive foot target slightly ahead of motion
        const leadTime = Math.min(0.28, speedMag * 0.015);
        vIdealW.x += leadVx * leadTime;
        vIdealW.z += leadVz * leadTime;
        vIdealW.y = getDesertHeight(vIdealW.x, vIdealW.z);

        if (!leg.initialized) {
          leg.curFoot.copy(vIdealW);
          leg.stepT = 1;
          leg.initialized = true;
        } else if (leg.stepT >= 1) {
          // Keep planted foot pinned cleanly to exact terrain height
          leg.curFoot.y = getDesertHeight(leg.curFoot.x, leg.curFoot.z);
          const distFromIdeal = Math.hypot(leg.curFoot.x - vIdealW.x, leg.curFoot.z - vIdealW.z);
          const otherPair = 1 - leg.def.pair;
          const canStep = (!anySteppingPair[otherPair] && distFromIdeal > 3.8) || distFromIdeal > 7.2;
          if (canStep) {
            leg.stepStart.copy(leg.curFoot);
            leg.stepEnd.copy(vIdealW);
            leg.stepT = 0;
            anySteppingPair[leg.def.pair] = true;
          }
        } else {
          // Smooth parabolic step arc over the sand
          const stepRate = Math.max(3.0, speedMag * 0.34);
          leg.stepT = Math.min(1, leg.stepT + dt * stepRate);
          const t = leg.stepT;
          const smooth = t * t * (3 - 2 * t);
          leg.curFoot.x = leg.stepStart.x + (leg.stepEnd.x - leg.stepStart.x) * smooth;
          leg.curFoot.z = leg.stepStart.z + (leg.stepEnd.z - leg.stepStart.z) * smooth;
          const groundY = getDesertHeight(leg.curFoot.x, leg.curFoot.z);
          const baseY = leg.stepStart.y + (leg.stepEnd.y - leg.stepStart.y) * smooth;
          leg.curFoot.y = Math.max(groundY + 0.05, baseY + Math.sin(t * Math.PI) * 2.5);

          if (leg.stepT >= 1) {
            leg.curFoot.y = groundY;
            if (callbacks.onLegStep) callbacks.onLegStep();
          }
        }
      }

      // Exact 2-Bone Analytical IK (Arching Upward Knee)
      vDiff.subVectors(leg.curFoot, vHipW);
      const horizLen = Math.max(0.01, Math.hypot(vDiff.x, vDiff.z));
      const dy = vDiff.y;
      const dist = Math.max(1.8, Math.min(L1 + L2 - 0.08, Math.hypot(horizLen, dy)));

      const alpha = Math.atan2(dy, horizLen);
      const cosBeta = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
      const beta = Math.acos(cosBeta);
      const theta = alpha + beta;

      vHoriz.set(vDiff.x / horizLen, 0, vDiff.z / horizLen);
      vKneeW.copy(vHipW)
        .addScaledVector(vHoriz, L1 * Math.cos(theta))
        .addScaledVector(UP_Y, L1 * Math.sin(theta));

      orientSegment(leg.vis.upperGroup, vHipW, vKneeW);
      leg.vis.kneeJoint.position.copy(vKneeW);
      orientSegment(leg.vis.lowerGroup, vKneeW, leg.curFoot);
      leg.vis.footPad.position.copy(leg.curFoot);
    }
  }

  // ==================== CREW SYNC, CANNONBALLS & FX ====================
  function syncCrew(crewList, myId) {
    localPlayerId = myId;
    const seen = new Set();
    for (const c of (crewList || [])) {
      seen.add(c.id);
      let entry = crewRigs.get(c.id);
      if (!entry) {
        const rig = buildOutlawRig(c.name);
        crewGroup.add(rig.root);
        entry = { rig, lx: c.lx, lz: c.lz, yaw: c.yaw, tlx: c.lx, tlz: c.lz, tyaw: c.yaw, spd: c.spd || 0, stationUid: c.stationUid, stationType: c.stationType };
        crewRigs.set(c.id, entry);
      } else {
        entry.tlx = c.lx; entry.tlz = c.lz; entry.tyaw = c.yaw; entry.spd = c.spd || 0;
        entry.stationUid = c.stationUid; entry.stationType = c.stationType;
      }
    }
    for (const [id, entry] of crewRigs.entries()) {
      if (!seen.has(id)) { crewGroup.remove(entry.rig.root); crewRigs.delete(id); }
    }
  }

  function spawnCannonShot(msg) {
    const startW = new THREE.Vector3(msg.lx, deckH + (msg.ly || 1.3), msg.lz);
    walkerRoot.updateMatrixWorld(true);
    walkerRoot.localToWorld(startW);

    const cp = Math.cos(msg.aimPitch || 0), sp = Math.sin(msg.aimPitch || 0);
    const dir = new THREE.Vector3(-Math.sin(msg.aimYaw) * cp, sp, -Math.cos(msg.aimYaw) * cp).normalize();

    const ball = new THREE.Mesh(UNIT_SPH, new THREE.MeshBasicMaterial({ color: 0xffaa22 }));
    ball.scale.setScalar(0.45);
    ball.position.copy(startW).addScaledVector(dir, 2.2);
    fxGroup.add(ball);

    projectiles.push({ mesh: ball, vel: dir.multiplyScalar(145), born: performance.now() });
    spawnBurst(ball.position, 0xffd166, 2.4);
  }

  function spawnBurst(pos, colHex, maxScale = 4.2) {
    const m = new THREE.Mesh(UNIT_SPH, new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.85 }));
    m.position.copy(pos);
    fxGroup.add(m);
    bursts.push({ mesh: m, born: performance.now(), maxScale });
  }

  function stepFX(nowMs, dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.vel.y -= 28 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const gy = getDesertHeight(p.mesh.position.x, p.mesh.position.z);
      if (p.mesh.position.y <= gy + 0.3 || (nowMs - p.born) > 4200) {
        spawnBurst(p.mesh.position, 0xf97316, 5.5);
        fxGroup.remove(p.mesh);
        projectiles.splice(i, 1);
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const age = (nowMs - b.born) / 380;
      if (age >= 1) {
        fxGroup.remove(b.mesh);
        bursts.splice(i, 1);
      } else {
        b.mesh.scale.setScalar(0.6 + age * b.maxScale);
        b.mesh.material.opacity = (1 - age) * 0.85;
      }
    }
  }

  function wrapA(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function lerpA(a, b, t) { return wrapA(a + wrapA(b - a) * t); }

  // ==================== FRAME RENDERERS ====================
  function renderHangar(nowMs, dt, smokeColorHex) {
    orbitControls.update();
    solveSpiderLegsIK(dt, null, true);

    // Animate generator flywheels & engine rarity smoke in the 3D Hangar
    for (const entry of moduleGroups.values()) {
      if (entry.group.userData.flywheel) entry.group.userData.flywheel.rotation.z += dt * 3.5;
    }
    if (smokeColorHex) smokeMat.color.set(smokeColorHex);
    const st = engineStacks[0];
    for (const sp of smokePuffs) {
      const cyc = ((nowMs * 0.00042 + sp.offset) % 1);
      sp.mesh.position.set(st.x + Math.sin(cyc * 5) * 0.8, st.y + cyc * 6.5, st.z);
      sp.mesh.scale.setScalar(0.45 + cyc * 1.15);
    }

    renderer.render(scene, camera);
  }

  function renderExpedition(nowMs, dt, walkerState, smokeColorHex, localYaw, aimPitch) {
    scene.background.setHex(0xc99c63);
    scene.fog.density = 0.0014;

    const s = 1 - Math.exp(-16 * dt);
    walkerRoot.position.set(walkerState.x, walkerState.y, walkerState.z);
    walkerRoot.rotation.set(0, walkerState.yaw, 0);

    // Solve 2-Bone Analytical IK for all 4 spider legs on the desert terrain!
    solveSpiderLegsIK(dt, walkerState, false);

    // Animate interactive steampunk deck machinery (wheel, throttle lever, flywheels, manned cannon!)
    let myEntry = null;
    for (const [id, entry] of crewRigs.entries()) {
      entry.lx += (entry.tlx - entry.lx) * s;
      entry.lz += (entry.tlz - entry.lz) * s;
      entry.yaw = lerpA(entry.yaw, entry.tyaw, s);
      entry.rig.root.position.set(entry.lx, deckH, entry.lz);
      entry.rig.body.rotation.y = entry.yaw;
      const sw = entry.spd > 1 ? Math.sin(nowMs * 0.015) * 0.65 : 0;
      entry.rig.legL.rotation.x = sw;
      entry.rig.legR.rotation.x = -sw;
      entry.rig.root.visible = id !== localPlayerId;
      if (id === localPlayerId) myEntry = entry;
    }

    for (const entry of moduleGroups.values()) {
      const ud = entry.group.userData;
      if (ud.flywheel) ud.flywheel.rotation.z += dt * 5.0;
      if (ud.wheelGroup) ud.wheelGroup.rotation.z = -(walkerState.helmTurn || 0) * 2.2;
      if (ud.leverGroup) ud.leverGroup.rotation.x = -(walkerState.throttle || 0) * 0.35;
      if (ud.turretYaw && myEntry && myEntry.stationUid === entry.mod.uid) {
        ud.turretYaw.rotation.y = localYaw - entry.group.rotation.y;
        ud.barrelPitch.rotation.x = Math.max(-0.35, Math.min(0.65, aimPitch));
      }
    }

    // Rarity-colored steam smoke rising from engines
    if (smokeColorHex) smokeMat.color.set(smokeColorHex);
    for (let i = 0; i < smokePuffs.length; i++) {
      const sp = smokePuffs[i];
      const st = engineStacks[i % engineStacks.length];
      const cyc = ((nowMs * 0.00048 + sp.offset) % 1);
      sp.mesh.position.set(
        st.x + Math.sin(cyc * 6 + i) * (0.9 + cyc * 1.8),
        st.y + cyc * 9.5,
        st.z + cyc * 1.6
      );
      sp.mesh.scale.setScalar(0.55 + cyc * 1.75);
    }

    stepFX(nowMs, dt);

    // RIGHT-HANDED LOCAL-TO-WORLD CAMERA (Zero WASD inversion at any Walker heading!)
    walkerRoot.updateMatrixWorld(true);
    const eyeLocal = new THREE.Vector3(myEntry ? myEntry.lx : 0, deckH + 2.15, myEntry ? myEntry.lz : 0.6);
    const eyeWorld = eyeLocal.clone();
    walkerRoot.localToWorld(eyeWorld);

    const worldYaw = walkerState.yaw + localYaw;
    const cosP = Math.cos(aimPitch), sinP = Math.sin(aimPitch);
    const dirX = -Math.sin(worldYaw) * cosP;
    const dirY = sinP;
    const dirZ = -Math.cos(worldYaw) * cosP;

    camera.position.copy(eyeWorld);
    camera.lookAt(eyeWorld.x + dirX * 180, eyeWorld.y + dirY * 180, eyeWorld.z + dirZ * 180);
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
    rebuildWalker,
    selectModule,
    setGizmoMode,
    setSnapEnabled,
    focusHangarOn,
    pickHangarModule,
    raycastCrosshairModule,
    syncCrew,
    spawnCannonShot,
    renderHangar,
    renderExpedition,
    resize,
    isGizmoDragging: () => transformControls.dragging
  };
}
