// =========================================================================
// it/clientWorld.js — IRON TIDES 3D Naval Engine (Three.js — Zero-Lag)
// Detailed Procedural Naval Textures • Modular 3D Warships (PT -> CVN & Sub)
// Rotating Turrets, VLS, CIWS, Helipads & Parked Air Wings • 3D Drydock
// Animated Ocean, Wake Trails, Islands, Squadrons, Missiles & Sonar FX
// =========================================================================

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  IT_CONFIG,
  HULLS,
  WEAPONS,
  AIRCRAFT,
  NAVAL_MAPS
} from "./catalog.js";

const UNIT_BOX  = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL  = new THREE.CylinderGeometry(1, 1, 1, 12);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 10);
const UNIT_SPH  = new THREE.SphereGeometry(1, 10, 8);
const UNIT_TOR  = new THREE.TorusGeometry(1, 0.12, 8, 28);
const UNIT_RING = new THREE.RingGeometry(0.84, 1.0, 32);
UNIT_RING.rotateX(-Math.PI * 0.5);

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ==================== RICH PROCEDURAL NAVAL TEXTURES ====================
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

const TEX_OCEAN = makeTex(256, (g, s) => {
  g.fillStyle = "#165c82";
  g.fillRect(0, 0, s, s);
  // Layered wave crests & deep troughs for crisp ocean shimmer
  for (let i = 0; i < 90; i++) {
    const x = (i * 53) % s;
    const y = (i * 37) % s;
    const w = 18 + (i % 4) * 10;
    g.fillStyle = i % 3 === 0 ? "rgba(186, 230, 253, 0.14)" : "rgba(7, 36, 58, 0.22)";
    g.fillRect(x, y, w, 3);
    if (x + w > s) g.fillRect(x - s, y, w, 3);
  }
  g.strokeStyle = "rgba(125, 211, 252, 0.10)";
  g.lineWidth = 2;
  for (let y = 16; y < s; y += 32) {
    g.beginPath();
    for (let x = 0; x <= s; x += 16) {
      const wy = y + Math.sin((x / s) * Math.PI * 4 + y) * 3.5;
      if (x === 0) g.moveTo(x, wy);
      else g.lineTo(x, wy);
    }
    g.stroke();
  }
}, 46, 46);

const TEX_HULL_STEEL = makeTex(128, (g, s) => {
  g.fillStyle = "#d4dde8";
  g.fillRect(0, 0, s, s);
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, "rgba(255,255,255,0.14)");
  grad.addColorStop(0.5, "rgba(15,23,42,0.03)");
  grad.addColorStop(1, "rgba(15,23,42,0.20)");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(15, 23, 42, 0.34)";
  g.lineWidth = 2;
  g.strokeRect(1, 1, s - 2, s - 2);
  g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
  g.fillStyle = "rgba(15, 23, 42, 0.28)";
  for (let x = 12; x < s; x += 26) {
    g.fillRect(x, 10, 3, 3);
    g.fillRect(x, s - 14, 3, 3);
  }
}, 2, 1);

const TEX_FLIGHT_DECK = makeTex(256, (g, s) => {
  g.fillStyle = "#26303d";
  g.fillRect(0, 0, s, s);
  // Subtle non-skid deck grain
  g.fillStyle = "rgba(255,255,255,0.04)";
  for (let i = 0; i < 120; i++) g.fillRect((i * 41) % s, (i * 23) % s, 4, 4);
  // Edge safety stripes
  g.fillStyle = "#eab308";
  g.fillRect(10, 0, 6, s);
  g.fillRect(s - 16, 0, 6, s);
  // Centerline dashed runway stripe
  g.fillStyle = "#f8fafc";
  for (let y = 10; y < s; y += 36) g.fillRect(s * 0.5 - 4, y, 8, 22);
  // Catapult rails
  g.fillStyle = "#64748b";
  g.fillRect(s * 0.32, 0, 4, s);
  g.fillRect(s * 0.68, 0, 4, s);
}, 1, 2);

const TEX_HELIPAD = makeTex(128, (g, s) => {
  g.fillStyle = "#1e293b";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "#facc15";
  g.lineWidth = 5;
  g.beginPath(); g.arc(s * 0.5, s * 0.5, s * 0.40, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#f8fafc";
  g.fillRect(s * 0.33, s * 0.28, 10, s * 0.44);
  g.fillRect(s * 0.67 - 10, s * 0.28, 10, s * 0.44);
  g.fillRect(s * 0.33, s * 0.5 - 5, s * 0.34, 10);
}, 1, 1);

const TEX_ISLAND_ROCK = makeTex(256, (g, s) => {
  g.fillStyle = "#4b5563";
  g.fillRect(0, 0, s, s);
  const tones = ["#374151", "#5b6472", "#475569", "#334155"];
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = tones[(y / 16) % tones.length];
    g.fillRect(0, y, s, 14);
  }
  g.fillStyle = "rgba(0,0,0,0.16)";
  for (let i = 0; i < 80; i++) g.fillRect((i * 37) % s, (i * 59) % s, 20, 5);
}, 2, 2);

const TEX_DRYDOCK_CONCRETE = makeTex(256, (g, s) => {
  g.fillStyle = "#2b3545";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(15, 23, 42, 0.5)";
  g.lineWidth = 3;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.fillStyle = "#eab308";
  g.fillRect(0, s - 14, s, 10);
  g.fillStyle = "#111827";
  for (let x = 0; x < s; x += 32) g.fillRect(x, s - 14, 14, 10);
}, 4, 4);

// ==================== SHARED MATERIAL CACHE ====================
const MAT_DECK_DARK    = new THREE.MeshPhongMaterial({ color: "#1e293b", specular: 0x334155, shininess: 22 });
const MAT_BRIDGE_GLASS = new THREE.MeshPhongMaterial({ color: "#0c4a6e", specular: 0x7dd3fc, shininess: 90 });
const MAT_STEEL_LIGHT  = new THREE.MeshPhongMaterial({ color: "#94a3b8", specular: 0xe2e8f0, shininess: 48 });
const MAT_STEEL_DARK   = new THREE.MeshPhongMaterial({ color: "#334155", specular: 0x64748b, shininess: 34 });
const MAT_RADOME_WHITE = new THREE.MeshPhongMaterial({ color: "#f1f5f9", specular: 0xffffff, shininess: 55 });
const MAT_RED_BOOT     = new THREE.MeshLambertMaterial({ color: "#7f1d1d" });
const MAT_FLIGHT_DECK  = new THREE.MeshLambertMaterial({ map: TEX_FLIGHT_DECK });
const MAT_HELIPAD      = new THREE.MeshLambertMaterial({ map: TEX_HELIPAD });
const MAT_DRYDOCK      = new THREE.MeshLambertMaterial({ map: TEX_DRYDOCK_CONCRETE });
const MAT_CRANE_AMBER  = new THREE.MeshPhongMaterial({ color: "#d97706", specular: 0xfde68a, shininess: 28 });
const MAT_LIGHTHOUSE_W = new THREE.MeshLambertMaterial({ color: "#f8fafc" });
const MAT_LIGHTHOUSE_R = new THREE.MeshLambertMaterial({ color: "#dc2626" });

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
      shininess: 32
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

function getSolidMat(hex, shininess = 18) {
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

// ==================== OVERHEAD BATTLE SHIP NAME & HP PLATE ====================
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
    g.fillStyle = "rgba(5, 13, 24, 0.82)";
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

// ==================== 3D MODULAR WEAPON & AIRCRAFT BUILDERS ====================
function buildNavalWeaponMesh(weaponId, hullMat) {
  const w = WEAPONS[weaponId];
  const g = new THREE.Group();
  if (!w) return g;
  const glow = getGlowMat(w.color || "#38bdf8");

  if (w.slotType === "gun") {
    if (w.kind === "railgun") {
      // Futuristic stealth twin-rail EM turret
      addPart(g, UNIT_BOX, hullMat,        0, 0.85,  0.2, 2.4, 1.5, 3.0);
      addPart(g, UNIT_BOX, MAT_STEEL_DARK, -0.45, 0.95, -2.6, 0.28, 0.42, 4.4);
      addPart(g, UNIT_BOX, MAT_STEEL_DARK,  0.45, 0.95, -2.6, 0.28, 0.42, 4.4);
      addPart(g, UNIT_BOX, glow,            0,    0.95, -2.4, 0.22, 0.16, 4.1);
    } else if (w.kind === "dual_cannon") {
      addPart(g, UNIT_BOX, hullMat,        0, 0.95,  0.2, 2.7, 1.7, 3.2);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, -0.52, 1.05, -2.8, 0.22, 4.4, 0.22, Math.PI * 0.46, 0, 0);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT,  0.52, 1.05, -2.8, 0.22, 4.4, 0.22, Math.PI * 0.46, 0, 0);
    } else if (w.kind === "cannon") {
      // Mk-45 angled stealth turret
      addPart(g, UNIT_BOX, hullMat,        0, 0.80,  0.1, 2.0, 1.45, 2.5);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, 0, 0.95, -2.3, 0.18, 3.8, 0.18, Math.PI * 0.46, 0, 0);
    } else {
      // 30mm / 57mm stealth autocannon
      const sc = w.id === "gun_30_auto" ? 0.72 : 0.95;
      addPart(g, UNIT_BOX, hullMat,        0, 0.55 * sc, 0, 1.45 * sc, 1.05 * sc, 1.8 * sc);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, 0, 0.65 * sc, -1.6 * sc, 0.12 * sc, 2.5 * sc, 0.12 * sc, Math.PI * 0.47, 0, 0);
    }
  } else if (w.slotType === "missile") {
    if (w.kind === "ballistic") {
      // Heavy raised ballistic missile silo battery
      addPart(g, UNIT_BOX, MAT_STEEL_DARK, 0, 0.65, 0, 3.4, 1.2, 4.0);
      for (const ox of [-0.9, 0.9]) {
        for (const oz of [-1.0, 1.0]) {
          addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, ox, 1.35, oz, 0.68, 0.42, 0.68);
          addPart(g, UNIT_CYL, glow,            ox, 1.58, oz, 0.46, 0.08, 0.46);
        }
      }
    } else if (w.kind === "cruise") {
      // Flush VLS multi-cell hatch grid
      addPart(g, UNIT_BOX, MAT_STEEL_DARK, 0, 0.26, 0, 3.0, 0.48, 3.6);
      for (const ox of [-0.75, 0.75]) {
        for (const oz of [-1.05, 0, 1.05]) {
          addPart(g, UNIT_BOX, MAT_STEEL_LIGHT, ox, 0.54, oz, 0.95, 0.10, 0.78);
        }
      }
      addPart(g, UNIT_BOX, glow, 0, 0.58, 0, 0.24, 0.06, 3.2);
    } else {
      // Angled Harpoon / Supersonic ASM canister racks
      addPart(g, UNIT_BOX, MAT_STEEL_DARK, 0, 0.40, 0, 2.6, 0.72, 2.4);
      for (const ox of [-0.72, 0, 0.72]) {
        addPart(g, UNIT_CYL, hullMat, ox, 1.05, -0.1, 0.26, 2.6, 0.26, Math.PI * 0.32, 0, 0);
        addPart(g, UNIT_CYL, glow,    ox, 1.72, -1.15, 0.22, 0.14, 0.22, Math.PI * 0.32, 0, 0);
      }
    }
  } else if (w.slotType === "torp") {
    if (w.kind === "depth_charge") {
      // RBU-6000 circular rocket depth-charge launcher
      addPart(g, UNIT_CYL, MAT_STEEL_DARK, 0, 0.55, 0, 1.0, 1.0, 1.0);
      addPart(g, UNIT_TOR, glow,           0, 1.25, -0.3, 0.75, 0.75, 0.75, -0.45, 0, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, Math.cos(a) * 0.52, 1.25 + Math.sin(a) * 0.42, -0.5, 0.12, 1.6, 0.12, Math.PI * 0.35, 0, 0);
      }
    } else {
      // Triple deck torpedo launcher tubes
      addPart(g, UNIT_BOX, MAT_STEEL_DARK, 0, 0.42, 0, 2.1, 0.65, 2.6);
      for (const ox of [-0.52, 0, 0.52]) {
        addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, ox, 0.92, 0, 0.20, 2.9, 0.20, Math.PI * 0.5, 0, 0);
        addPart(g, UNIT_CYL, glow,            ox, 0.92, -1.46, 0.16, 0.12, 0.16, Math.PI * 0.5, 0, 0);
      }
    }
  } else if (w.slotType === "aa") {
    if (w.kind === "aa_ciws") {
      // Iconic white radome Phalanx CIWS
      addPart(g, UNIT_CYL, MAT_STEEL_DARK,  0, 0.45, 0, 0.72, 0.88, 0.72);
      addPart(g, UNIT_CYL, MAT_RADOME_WHITE, 0, 1.35, 0, 0.52, 1.25, 0.52);
      addPart(g, UNIT_SPH, MAT_RADOME_WHITE, 0, 1.98, 0, 0.52, 0.52, 0.52);
      addPart(g, UNIT_CYL, MAT_STEEL_DARK,  0, 1.05, -0.95, 0.12, 1.55, 0.12, Math.PI * 0.42, 0, 0);
    } else if (w.kind === "aa_sam") {
      // SeaRAM AA Missile Pod
      addPart(g, UNIT_CYL, MAT_STEEL_DARK, 0, 0.48, 0, 0.76, 0.88, 0.76);
      addPart(g, UNIT_BOX, hullMat,        0, 1.25, -0.1, 1.55, 1.05, 1.85, -0.35, 0, 0);
      addPart(g, UNIT_BOX, glow,           0, 1.48, -0.98, 1.20, 0.55, 0.14, -0.35, 0, 0);
    } else if (w.kind === "aa_flak") {
      // 40mm Bofors Flak mount
      addPart(g, UNIT_BOX, hullMat,        0, 0.65, 0, 1.35, 1.05, 1.45);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, -0.22, 0.95, -1.05, 0.09, 1.85, 0.09, Math.PI * 0.38, 0, 0);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT,  0.22, 0.95, -1.05, 0.09, 1.85, 0.09, Math.PI * 0.38, 0, 0);
    } else {
      // Twin .50 Cal Machineguns
      addPart(g, UNIT_CYL, MAT_STEEL_DARK,  0, 0.45, 0, 0.36, 0.85, 0.36);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT, -0.16, 0.85, -0.65, 0.06, 1.25, 0.06, Math.PI * 0.48, 0, 0);
      addPart(g, UNIT_CYL, MAT_STEEL_LIGHT,  0.16, 0.85, -0.65, 0.06, 1.25, 0.06, Math.PI * 0.48, 0, 0);
    }
  }
  return g;
}

function buildAircraftModel(airId, scale = 1.0) {
  const def = AIRCRAFT[airId] || AIRCRAFT.heli_asw;
  const g = new THREE.Group();
  const bodyMat = getSolidMat(def.isHeli ? "#334155" : "#475569", 36);
  const glow = getGlowMat(def.color || "#38bdf8");

  if (def.isHeli) {
    // Naval Helicopter (fuselage, cockpit, tail boom, rotor)
    addPart(g, UNIT_BOX, bodyMat,          0, 0.75,  0.0, 1.15, 0.95, 2.85);
    addPart(g, UNIT_BOX, MAT_BRIDGE_GLASS, 0, 0.85, -1.35, 0.98, 0.58, 0.72);
    addPart(g, UNIT_BOX, bodyMat,          0, 0.92,  2.35, 0.34, 0.38, 2.40);
    addPart(g, UNIT_BOX, glow,             0, 1.35,  3.35, 0.14, 0.95, 0.55);
    // Landing skids
    addPart(g, UNIT_BOX, MAT_STEEL_DARK,  -0.68, 0.14, 0, 0.12, 0.12, 2.5);
    addPart(g, UNIT_BOX, MAT_STEEL_DARK,   0.68, 0.14, 0, 0.12, 0.12, 2.5);
    // Spinning main rotor hub
    const rotor = new THREE.Group();
    rotor.position.set(0, 1.48, -0.15);
    addPart(rotor, UNIT_BOX, MAT_STEEL_LIGHT, 0, 0, 0, 4.6, 0.06, 0.24);
    addPart(rotor, UNIT_BOX, MAT_STEEL_LIGHT, 0, 0, 0, 0.24, 0.06, 4.6);
    g.add(rotor);
    g.userData.rotor = rotor;
  } else {
    // Modern Carrier Strike Jet (fuselage, swept wings, twin tails, canopy, afterburner)
    addPart(g, UNIT_BOX, bodyMat,          0, 0.55,  0.0, 1.05, 0.62, 4.2);
    addPart(g, UNIT_CONE, bodyMat,         0, 0.55, -2.7, 0.54, 1.4, 0.54, -Math.PI * 0.5, 0, 0);
    addPart(g, UNIT_BOX, MAT_BRIDGE_GLASS, 0, 0.92, -0.85, 0.58, 0.36, 1.25);
    // Swept delta wings
    addPart(g, UNIT_BOX, bodyMat,         -1.85, 0.50,  0.45, 3.2, 0.14, 1.65, 0,  0.35, 0);
    addPart(g, UNIT_BOX, bodyMat,          1.85, 0.50,  0.45, 3.2, 0.14, 1.65, 0, -0.35, 0);
    // Twin canted tail fins
    addPart(g, UNIT_BOX, glow,            -0.55, 1.15,  1.65, 0.12, 1.05, 0.92, 0, 0,  0.24);
    addPart(g, UNIT_BOX, glow,             0.55, 1.15,  1.65, 0.12, 1.05, 0.92, 0, 0, -0.24);
    // Afterburner glow
    addPart(g, UNIT_SPH, glow,             0, 0.55, 2.25, 0.34, 0.34, 0.55);
  }

  g.scale.setScalar(scale);
  return g;
}

// ==================== MODULAR 3D WARSHIP BUILDER (PT BOAT -> CVN & SUBMARINE) ====================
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

  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  if (style === "sub") {
    // SLEEK MODERN ATTACK SUBMARINE (SSN)
    addPart(hullGroup, UNIT_CYL, hullMat,        0, 0.2,  0.5, B * 0.50, L * 0.76, B * 0.44, Math.PI * 0.5, 0, 0);
    addPart(hullGroup, UNIT_SPH, hullMat,        0, 0.2, -L * 0.38, B * 0.50, B * 0.44, L * 0.16); // Sonar dome bow
    addPart(hullGroup, UNIT_CONE, MAT_DECK_DARK, 0, 0.2,  L * 0.44, B * 0.46, L * 0.20, B * 0.42, Math.PI * 0.5, 0, 0); // Stern taper
    // Conning tower (Sail) + diving planes + periscope
    addPart(hullGroup, UNIT_BOX, hullMat,        0, 3.0, -3.5, 1.55, 3.6, 5.2);
    addPart(hullGroup, UNIT_BOX, hullMat,        0, 3.2, -3.8, 4.6, 0.24, 1.2); // Fairwater dive planes
    addPart(hullGroup, UNIT_BOX, teamGlow,       0, 4.6, -5.8, 1.15, 0.32, 0.22);
    addPart(hullGroup, UNIT_CYL, MAT_STEEL_LIGHT, 0, 5.8, -3.2, 0.14, 2.4, 0.14); // Periscope mast
    // Tail stabilizers
    addPart(hullGroup, UNIT_BOX, MAT_DECK_DARK,  0, 1.4,  L * 0.42, 0.35, 3.6, 2.2);
    addPart(hullGroup, UNIT_BOX, MAT_DECK_DARK,  0, 0.2,  L * 0.42, 4.4, 0.28, 1.8);
  } else if (style === "lhd" || style === "cvn") {
    // FLAT-TOP CARRIER (HYBRID LHD / FLEET SUPERCARRIER CVN)
    const isCvn = style === "cvn";
    // Underwater red boot & lower hull
    addPart(hullGroup, UNIT_BOX, MAT_RED_BOOT,   0, -1.0, 0, B * 0.78, 2.0, L * 0.86);
    addPart(hullGroup, UNIT_BOX, hullMat,        0, H * 0.42, 0, B * 0.84, H * 0.92, L * 0.90);
    // Wide overhanging flight deck
    addPart(hullGroup, UNIT_BOX, MAT_FLIGHT_DECK, 0, H, 0, B, 0.45, L);
    addPart(hullGroup, UNIT_BOX, teamGlow,        0, H + 0.26, -L * 0.49, B * 0.85, 0.14, 0.36);
    // Starboard Island Superstructure & Radar Mast
    const islX = B * 0.36;
    const islZ = isCvn ? 3.5 : -2.5;
    addPart(hullGroup, UNIT_BOX, hullMat,         islX, H + 3.2, islZ, B * 0.22, 6.2, L * 0.26);
    addPart(hullGroup, UNIT_BOX, MAT_BRIDGE_GLASS, islX, H + 4.8, islZ - L * 0.12, B * 0.20, 1.15, 0.6);
    addPart(hullGroup, UNIT_BOX, MAT_STEEL_DARK,  islX, H + 7.4, islZ + 1.0, 1.1, 3.6, 1.4);
    addPart(hullGroup, UNIT_BOX, MAT_RADOME_WHITE, islX, H + 9.4, islZ + 1.0, 2.8, 0.65, 0.45); // Radar bar
  } else {
    // MODERN SURFACE WARSHIP (PT BOAT, CORVETTE, FRIGATE, DDG, CRUISER)
    addPart(hullGroup, UNIT_BOX, MAT_RED_BOOT,  0, -0.75, 0, B * 0.88, 1.5, L * 0.74);
    addPart(hullGroup, UNIT_BOX, hullMat,       0, H * 0.46, L * 0.04, B, H * 0.95, L * 0.74);
    // Sharp wave-piercing bow wedge
    addPart(hullGroup, UNIT_CONE, hullMat,      0, H * 0.48, -L * 0.43, B * 0.56, L * 0.26, H * 0.95, -Math.PI * 0.5, 0, Math.PI * 0.25);
    // Dark non-skid weather deck
    addPart(hullGroup, UNIT_BOX, MAT_DECK_DARK, 0, H, L * 0.02, B * 0.90, 0.18, L * 0.72);
    // Team accent hull stripe
    addPart(hullGroup, UNIT_BOX, teamGlow,     -B * 0.51, H * 0.74, -L * 0.14, 0.10, 0.34, L * 0.28);
    addPart(hullGroup, UNIT_BOX, teamGlow,      B * 0.51, H * 0.74, -L * 0.14, 0.10, 0.34, L * 0.28);

    // Superstructure, Bridge, Stealth Mast & Radomes scaled to hull class
    const supW = B * 0.68;
    const supH = style === "pt" ? 2.1 : style === "corvette" ? 3.2 : style === "cruiser" ? 5.2 : 4.2;
    const supL = L * (style === "pt" ? 0.30 : 0.36);
    const supZ = style === "pt" ? 0.5 : -L * 0.06;

    addPart(hullGroup, UNIT_BOX, hullMat,          0, H + supH * 0.5, supZ, supW, supH, supL);
    addPart(hullGroup, UNIT_BOX, MAT_BRIDGE_GLASS, 0, H + supH * 0.74, supZ - supL * 0.51, supW * 0.82, supH * 0.28, 0.28);

    // Integrated stealth mast + radar dome
    const mastH = style === "pt" ? 2.4 : style === "cruiser" ? 7.2 : 5.4;
    addPart(hullGroup, UNIT_CONE, hullMat,         0, H + supH + mastH * 0.45, supZ - 0.5, supW * 0.30, mastH, supW * 0.30);
    addPart(hullGroup, UNIT_SPH, MAT_RADOME_WHITE, 0, H + supH + mastH * 0.88, supZ - 0.5, 0.62, 0.62, 0.62);

    // Funnel / exhaust stack + aft helicopter hangar on Frigates, DDGs & Cruisers
    if (style !== "pt") {
      addPart(hullGroup, UNIT_BOX, MAT_STEEL_DARK, 0, H + supH * 0.65, supZ + supL * 0.48, supW * 0.52, supH * 0.85, L * 0.10);
      addPart(hullGroup, UNIT_BOX, hullMat,        0, H + 1.45, L * 0.24, supW * 0.86, 2.8, L * 0.16);
    }
  }

  // MOUNT ALL MODULAR WEAPONS, AA, HELIPADS & PARKED AIRCRAFT AT EXACT HULL SLOTS!
  const turretPivots = [];
  const deckRotors = [];
  const sMap = build?.slots || {};

  for (const sl of (hullDef.slots || [])) {
    if (sl.type === "heli") {
      // Painted stern Helipad deck marking
      addPart(hullGroup, UNIT_BOX, MAT_HELIPAD, sl.lx, sl.ly + 0.06, sl.lz, Math.min(B * 0.86, 7.6), 0.14, 7.4);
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

// ==================== 3D NAVAL DRYDOCK BAY (SHIPYARD SCENE) ====================
function buildNavalDrydockBay() {
  const dock = new THREE.Group();

  // Calm dark harbor water basin
  const waterGeo = new THREE.PlaneGeometry(240, 240);
  waterGeo.rotateX(-Math.PI * 0.5);
  const waterMat = new THREE.MeshPhongMaterial({ map: TEX_OCEAN, color: "#0b4a6f", specular: 0x38bdf8, shininess: 48 });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = -0.15;
  dock.add(water);

  // Floating drydock concrete walls on port & starboard
  addPart(dock, UNIT_BOX, MAT_DRYDOCK, -24, 3.2, 0, 12, 8.5, 92);
  addPart(dock, UNIT_BOX, MAT_DRYDOCK,  24, 3.2, 0, 12, 8.5, 92);
  addPart(dock, UNIT_BOX, MAT_DRYDOCK,   0, 3.2, -52, 60, 8.5, 14);

  // Glowing cyan navigation dock lights
  const cyanGlow = getGlowMat("#38bdf8");
  for (let z = -36; z <= 36; z += 18) {
    addPart(dock, UNIT_BOX, cyanGlow, -17.9, 7.2, z, 0.35, 0.45, 5.5);
    addPart(dock, UNIT_BOX, cyanGlow,  17.9, 7.2, z, 0.35, 0.45, 5.5);
  }

  // Tall Shipyard Gantry Cranes
  for (const sx of [-24, 24]) {
    for (const sz of [-22, 22]) {
      addPart(dock, UNIT_BOX, MAT_CRANE_AMBER, sx, 16, sz, 2.6, 18, 2.6);
      addPart(dock, UNIT_BOX, MAT_CRANE_AMBER, sx * 0.65, 24.5, sz, 18, 1.8, 2.0);
      addPart(dock, UNIT_BOX, MAT_STEEL_DARK,  sx * 0.35, 20.0, sz, 0.45, 7.5, 0.45);
    }
  }

  // Harbor spotlight towers in background
  for (const sx of [-48, 0, 48]) {
    addPart(dock, UNIT_BOX, MAT_STEEL_DARK, sx, 15, -56, 3.2, 30, 3.2);
    addPart(dock, UNIT_BOX, getGlowMat("#e0f2fe"), sx, 30.5, -54.5, 4.5, 1.4, 0.6);
  }

  return { dock, water };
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

      // Base capture integrity bar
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

// ==================== DETAILED ZERO-LAG NAVAL THEATER BUILDER ====================
function buildNavalTheater(scene, mapDef) {
  const group = new THREE.Group();
  scene.add(group);
  const ownedGeos = [];
  const ownedMats = [];
  const sectorVisuals = new Map();
  const radarSpinners = [];

  const half = IT_CONFIG.arenaHalfSize;
  const full = half * 2;

  // 1. Animated Semi-Translucent Ocean Surface (lets submerged subs show beneath!)
  const oceanGeo = new THREE.PlaneGeometry(full + 600, full + 600);
  oceanGeo.rotateX(-Math.PI * 0.5);
  const oceanMat = new THREE.MeshPhongMaterial({
    map: TEX_OCEAN,
    color: mapDef.waterHex || "#0b4a6f",
    specular: 0x7dd3fc,
    shininess: 54,
    transparent: true,
    opacity: 0.91
  });
  ownedGeos.push(oceanGeo);
  ownedMats.push(oceanMat);
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0;
  group.add(oceanMesh);

  // Deep seabed floor below ocean for submarine depth contrast
  const seabedGeo = new THREE.PlaneGeometry(full + 600, full + 600);
  seabedGeo.rotateX(-Math.PI * 0.5);
  const seabedMat = new THREE.MeshBasicMaterial({ color: 0x041524 });
  ownedGeos.push(seabedGeo);
  ownedMats.push(seabedMat);
  const seabed = new THREE.Mesh(seabedGeo, seabedMat);
  seabed.position.y = -24;
  group.add(seabed);

  // 2. Theater Boundary Marker Lines
  const borderMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32 });
  ownedMats.push(borderMat);
  addPart(group, UNIT_BOX, borderMat,  0, 0.5, -half, full, 0.5, 2.2);
  addPart(group, UNIT_BOX, borderMat,  0, 0.5,  half, full, 0.5, 2.2);
  addPart(group, UNIT_BOX, borderMat, -half, 0.5,  0, 2.2, 0.5, full);
  addPart(group, UNIT_BOX, borderMat,  half, 0.5,  0, 2.2, 0.5, full);

  // 3. Detailed Islands matching exact circular collision footprints
  const rockMat = new THREE.MeshLambertMaterial({ map: TEX_ISLAND_ROCK, color: mapDef.islandRockCol || "#475569" });
  const topMat  = getSolidMat(mapDef.islandTopCol || "#3f7a4c", 4);
  const sandMat = getSolidMat(mapDef.sandCol || "#d6b98c", 4);
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.35 });
  ownedMats.push(rockMat, foamMat);

  for (const isl of (mapDef.islands || [])) {
    const ig = new THREE.Group();
    ig.position.set(isl.x, 0, isl.z);
    group.add(ig);

    // Coastal surf foam ring + sandy beach base
    addPart(ig, UNIT_RING, foamMat, 0, 0.14, 0, isl.r * 1.07, 1, isl.r * 1.07);
    addPart(ig, UNIT_CYL,  sandMat, 0, 0.8,  0, isl.r * 1.01, 2.2, isl.r * 1.01);

    // Layered cliff body & summit plateau
    addPart(ig, UNIT_CONE, rockMat, 0, isl.h * 0.45, 0, isl.r * 0.94, isl.h * 0.92, isl.r * 0.94);
    addPart(ig, UNIT_CYL,  topMat,  0, isl.h * 0.44, 0, isl.r * 0.52, isl.h * 0.46, isl.r * 0.52);

    // Secondary rocky outcrops for natural silhouettes
    const seed = Math.abs(Math.round(isl.x * 0.13 + isl.z * 0.17));
    for (let k = 0; k < 3; k++) {
      const a = ((seed + k * 2.1) % 6.28);
      const ox = Math.cos(a) * isl.r * 0.46;
      const oz = Math.sin(a) * isl.r * 0.46;
      const sr = isl.r * (0.28 + (k % 2) * 0.10);
      const sh = isl.h * (0.42 + ((seed + k) % 3) * 0.12);
      addPart(ig, UNIT_CONE, rockMat, ox, sh * 0.48, oz, sr, sh, sr);
    }

    // Island Landmark Structures
    if (isl.style === "radar_base") {
      const topY = isl.h * 0.68;
      addPart(ig, UNIT_BOX, MAT_STEEL_DARK,   0, topY + 2.0, 0, 12, 4.2, 12);
      addPart(ig, UNIT_CYL, MAT_STEEL_LIGHT,  0, topY + 7.5, 0, 1.4, 8.5, 1.4);
      addPart(ig, UNIT_SPH, MAT_RADOME_WHITE, -4.5, topY + 5.2, 4.0, 2.8, 2.8, 2.8);
      const dish = new THREE.Group();
      dish.position.set(0, topY + 12.2, 0);
      addPart(dish, UNIT_BOX, MAT_RADOME_WHITE, 0, 0, 0, 8.5, 1.4, 0.9);
      addPart(dish, UNIT_SPH, getGlowMat("#f43f5e"), 0, 1.4, 0, 0.65, 0.65, 0.65);
      ig.add(dish);
      radarSpinners.push(dish);
    } else if (isl.style === "lighthouse") {
      const topY = isl.h * 0.64;
      addPart(ig, UNIT_CYL, MAT_LIGHTHOUSE_W, 0, topY + 3.5, 0, 2.4, 7.0, 2.4);
      addPart(ig, UNIT_CYL, MAT_LIGHTHOUSE_R, 0, topY + 9.0, 0, 2.0, 4.5, 2.0);
      addPart(ig, UNIT_CYL, MAT_LIGHTHOUSE_W, 0, topY + 13.0, 0, 1.7, 3.8, 1.7);
      addPart(ig, UNIT_SPH, getGlowMat("#fef08a"), 0, topY + 16.0, 0, 1.65, 1.65, 1.65);
    } else if (isl.style === "harbor") {
      // Coastal concrete pier, warehouses, fuel tanks & harbor crane
      addPart(ig, UNIT_BOX, MAT_STEEL_DARK,   isl.r * 0.78, 1.6, 0, 18, 3.2, 26);
      addPart(ig, UNIT_BOX, MAT_STEEL_LIGHT,  isl.r * 0.72, 5.2, -5.5, 9, 4.5, 10);
      addPart(ig, UNIT_CYL, MAT_RADOME_WHITE, isl.r * 0.68, 4.8,  6.5, 3.8, 4.2, 3.8);
      addPart(ig, UNIT_BOX, MAT_CRANE_AMBER,  isl.r * 0.92, 9.5,  0.0, 1.8, 13.0, 1.8);
      addPart(ig, UNIT_BOX, MAT_CRANE_AMBER,  isl.r * 0.98, 15.2, 0.0, 11.0, 1.4, 1.4);
    }
  }

  // 4. Sector & Main Naval Base Capture Rings + Beacons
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

    addPart(sg, UNIT_RING, ringMat, 0, 0.28, 0, rad, 1, rad);
    if (z.isBase) {
      // Base command buoy + tall beacon column
      addPart(sg, UNIT_CYL, MAT_STEEL_DARK, 0, 2.2, 0, 4.2, 4.4, 4.2);
      addPart(sg, UNIT_CYL, beamMat,        0, 38, 0, 2.4, 76, 2.4);
    } else {
      addPart(sg, UNIT_CYL, beamMat,        0, 28, 0, 1.6, 56, 1.6);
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

  // SCENE 1: 3D NAVAL DRYDOCK
  const dockScene = new THREE.Scene();
  dockScene.background = new THREE.Color(0x0b1c2e);
  dockScene.fog = new THREE.FogExp2(0x0b1c2e, 0.0045);

  dockScene.add(new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.25));
  const dSun = new THREE.DirectionalLight(0xfef3c7, 1.45);
  dSun.position.set(35, 55, 40);
  dockScene.add(dSun);
  const dRim = new THREE.DirectionalLight(0x38bdf8, 0.75);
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

  const battleHemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f2b3f, 1.30);
  const battleSun  = new THREE.DirectionalLight(0xfffbeb, 1.45);
  battleSun.position.set(260, 380, 180);
  battleScene.add(battleHemi, battleSun);

  // Ocean Aim Reticle Ring (WoWS-style target indicator on the water surface)
  const aimRingMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
  const aimInnerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.60, side: THREE.DoubleSide });
  const aimMarker = new THREE.Group();
  addPart(aimMarker, UNIT_RING, aimRingMat,  0, 0.35, 0, 12.5, 1, 12.5);
  addPart(aimMarker, UNIT_RING, aimInnerMat, 0, 0.36, 0, 4.2,  1, 4.2);
  aimMarker.visible = false;
  battleScene.add(aimMarker);

  // World of Warships Orbital Battle Camera State
  const battleCam = {
    yaw: 0,
    pitch: 0.36,    // 0.14 (low horizon) .. 1.15 (tactical top-down)
    dist: 95,       // 38 .. 320
    focusX: 0,
    focusZ: 0
  };

  let mode = "drydock";
  let theaterEnv = null;

  const battleShips = new Map();  // id -> { vis, sig, team, isSub, curX, curZ, curDepth, curYaw, curTurret, tgtX, tgtZ, tgtDepth, tgtYaw, tgtTurret, speed, wakeTimer }
  const projMeshes = new Map();   // id -> { group, kind, color, curX, curY, curZ, tgtX, tgtY, tgtZ, vx, vy, vz, trailTimer }
  const squadMeshes = new Map();  // id -> { group, airId, planes, rotors, curX, curY, curZ, curYaw, tgtX, tgtY, tgtZ, tgtYaw }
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

    // Frame camera neatly based on ship length (PT Boat vs Supercarrier)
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
      const sc = kind === "ballistic" ? 1.85 : kind === "cruise" ? 1.35 : 1.05;
      addPart(g, UNIT_CYL,  MAT_RADOME_WHITE, 0, 0, 0, 0.32 * sc, 2.8 * sc, 0.32 * sc);
      addPart(g, UNIT_CONE, glow,             0, 1.75 * sc, 0, 0.34 * sc, 0.9 * sc, 0.34 * sc);
      addPart(g, UNIT_CONE, getGlowMat("#facc15"), 0, -1.9 * sc, 0, 0.38 * sc, 1.4 * sc, 0.38 * sc, Math.PI, 0, 0);
    } else if (kind === "torpedo" || kind === "asw_torp") {
      addPart(g, UNIT_CYL, glow, 0, 0, 0, 0.40, 3.4, 0.40);
      addPart(g, UNIT_SPH, getGlowMat("#e0f2fe"), 0, -1.8, 0, 0.55, 0.55, 0.55);
    } else if (kind === "railgun") {
      addPart(g, UNIT_CYL, glow, 0, 0, 0, 0.24, 9.5, 0.24);
    } else if (kind === "depth_charge") {
      addPart(g, UNIT_CYL, glow, 0, 0, 0, 0.55, 1.4, 0.55);
    } else {
      addPart(g, UNIT_CYL, glow, 0, 0, 0, 0.22, 3.6, 0.22);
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

    // Subtle team marker ring below squadron for crisp tactical reading
    const ringMat = getGlowMat(team === "blue" ? "#38bdf8" : "#f43f5e");
    addPart(g, UNIT_RING, ringMat, 0, -2.5, 0, 7.5, 1, 7.5);
    return { group: g, rotors };
  }

  function syncBattleFrame(frame, myId) {
    if (!frame) return;

    // 1. Update Capture Sectors & Main Bases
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

    // 2. Sync Visible Ships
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

    // 3. Sync Projectiles (Shells, Missiles, Torpedoes, Depth Charges)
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

    // 4. Sync Active Helicopters & Carrier Squadrons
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

  // ==================== VISUAL COMBAT EFFECTS (ZERO-LAG CAPPED) ====================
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
      // Tall white ocean splash plume + expanding foam ring
      const colMat = new THREE.MeshBasicMaterial({ color: colorHex === "#4ade80" ? 0x86efac : 0xe0f2fe, transparent: true, opacity: 0.85 });
      const colMesh = new THREE.Mesh(UNIT_CONE, colMat);
      colMesh.position.set(x, 0.5, z);
      pushFx(colMesh, colMat, 0.65, scale * 1.6, 5.5, false);

      const rMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
      const rMesh = new THREE.Mesh(UNIT_RING, rMat);
      rMesh.position.set(x, 0.22, z);
      pushFx(rMesh, rMat, 0.75, scale * 2.2, 0, true);
    } else {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.90 });
      const mesh = new THREE.Mesh(UNIT_SPH, mat);
      mesh.position.set(x, Math.max(1.0, y), z);
      pushFx(mesh, mat, 0.45, scale * 1.35, 2.2, false);
    }
  }

  function spawnShipSunk(x, z, team) {
    if (mode !== "battle") return;
    const cols = [0xffffff, 0xfacc15, 0xf97316, team === "blue" ? 0x38bdf8 : 0xf43f5e];
    cols.forEach((c, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92 });
      const mesh = new THREE.Mesh(UNIT_SPH, mat);
      mesh.position.set(x + (idx - 1.5) * 3.5, 2.5 + idx * 1.4, z);
      pushFx(mesh, mat, 1.15 + idx * 0.18, 13 + idx * 5.5, 4.5, false);
    });
    const rMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
    const rMesh = new THREE.Mesh(UNIT_RING, rMat);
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
      const mesh = new THREE.Mesh(UNIT_CYL, mat);
      mesh.position.set((it.ox + it.tx) * 0.5, (it.oy + it.ty) * 0.5, (it.oz + it.tz) * 0.5);
      tmpDir.set(dx / len, dy / len, dz / len);
      tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
      mesh.quaternion.copy(tmpQuat);
      mesh.scale.set(it.kind === "aa_sam" ? 0.24 : 0.12, len, it.kind === "aa_sam" ? 0.24 : 0.12);
      battleScene.add(mesh);
      aaBeams.push({ mesh, mat, age: 0, life: it.kind === "aa_sam" ? 0.28 : 0.14 });

      if (it.flak) {
        // Dark gray/orange airburst flak puff around target aircraft
        const fMat = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.75 });
        const fMesh = new THREE.Mesh(UNIT_SPH, fMat);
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
    const mesh = new THREE.Mesh(UNIT_RING, mat);
    mesh.position.set(x, 0.35, z);
    pushFx(mesh, mat, 1.85, 290, 0, true);
  }

  // ==================== CAMERA & OCEAN AIM RAYCASTING ====================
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

  // ==================== RENDER LOOPS (DRYDOCK & NAVAL BATTLE) ====================
  function renderDrydock(nowMs, dt) {
    const nowSec = nowMs * 0.001;
    TEX_OCEAN.offset.x = (nowSec * 0.015) % 1;
    TEX_OCEAN.offset.y = (nowSec * 0.010) % 1;

    if (drydockShipVis) {
      // Gentle harbor buoyancy bob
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

    // Subtle ocean swell drift + spinning island radar dishes
    TEX_OCEAN.offset.x = (nowSec * 0.018) % 1;
    TEX_OCEAN.offset.y = (nowSec * 0.012) % 1;
    if (theaterEnv) {
      for (const sp of theaterEnv.radarSpinners) sp.rotation.y += dt * 1.4;
    }

    // 1. Interpolate Ships, Turrets, Buoyancy Roll & Wake Trails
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

      // Gentle ocean pitch/roll when surfaced
      const waveAmp = ent.curDepth < -3 ? 0.004 : 0.016;
      ent.vis.hullGroup.rotation.z = Math.sin(nowSec * 1.3 + ent.curX * 0.05) * waveAmp;
      ent.vis.hullGroup.rotation.x = Math.cos(nowSec * 1.1 + ent.curZ * 0.05) * (waveAmp * 0.6);

      // Rotate modular gun turrets independently relative to hull yaw
      const relTurret = wrapAngle(ent.curTurret - ent.curYaw);
      for (const tp of ent.vis.turretPivots) tp.rotation.y = relTurret;
      for (const dr of ent.vis.deckRotors) dr.rotation.y += dt * 5.0;

      // White foam wake trail behind moving surfaced ships
      if (Math.abs(ent.speed) > 2.2 && ent.curDepth > -3.5) {
        ent.wakeTimer += dt;
        if (ent.wakeTimer >= 0.16) {
          ent.wakeTimer = 0;
          const sternDist = (ent.vis.hullDef.length || 28) * 0.45;
          const wx = ent.curX + Math.sin(ent.curYaw) * sternDist;
          const wz = ent.curZ + Math.cos(ent.curYaw) * sternDist;
          const wMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
          const wMesh = new THREE.Mesh(UNIT_RING, wMat);
          wMesh.position.set(wx, 0.15, wz);
          pushFx(wMesh, wMat, 1.35, Math.max(5.5, (ent.vis.hullDef.beam || 8) * 1.15), 0, true);
        }
      }
    }

    // 2. Interpolate Projectiles & Missile Smoke Trails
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
          const puff = new THREE.Mesh(UNIT_SPH, tMat);
          puff.position.set(pm.curX, isTorp ? 0.2 : pm.curY, pm.curZ);
          pushFx(puff, tMat, isTorp ? 0.85 : 0.65, pm.kind === "ballistic" ? 4.2 : 2.0, isTorp ? 0 : 1.0, false);
        }
      }
    }

    // 3. Interpolate Squadrons & Spin Helicopter Rotors
    for (const sq of squadMeshes.values()) {
      sq.curX += (sq.tgtX - sq.curX) * lerpA;
      sq.curY += (sq.tgtY - sq.curY) * lerpA;
      sq.curZ += (sq.tgtZ - sq.curZ) * lerpA;
      sq.curYaw = wrapAngle(sq.curYaw + wrapAngle(sq.tgtYaw - sq.curYaw) * lerpA);
      sq.group.position.set(sq.curX, sq.curY, sq.curZ);
      sq.group.rotation.y = sq.curYaw;
      for (const r of sq.rotors) r.rotation.y += dt * 18;
    }

    // 4. Step FX Bursts, Wake Rings & AA Beams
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

    // 5. World of Warships Orbital Chase Camera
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

    // Subtle pulse on ocean aim marker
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
    renderDrydock,
    renderBattle,
    resize
  };
}
