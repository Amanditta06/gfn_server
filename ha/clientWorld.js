// =========================================================================
// ha/clientWorld.js — HEAVY AIR 3D Engine (Three.js • Zero-Lag Blocky Style)
// 17 WWI/WWII Prop Aircraft (Single & Twin-Engine XP-50) • Taildragger Gear
// Visual Part Damage (Snapped Wings, Broken Rudder, Dead/Smoking Engine)
// Ejection Parachute • Twin Runways • Instanced Clouds • Smooth 60FPS Slerp
// =========================================================================

import * as THREE from "three";
import {
  HA_CONFIG,
  AIRCRAFT,
  sampleTerrainHeight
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

// ==================== PROCEDURAL RUNWAY & BLOCKY MATERIALS ====================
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

const MAT_RUNWAY_BLUE = new THREE.MeshLambertMaterial({ map: makeRunwayTex("#3b82f6") });
const MAT_RUNWAY_RED  = new THREE.MeshLambertMaterial({ map: makeRunwayTex("#ef4444") });
const MAT_HANGAR_WALL = getSolidMat("#525b68");
const MAT_HANGAR_ROOF = getSolidMat("#333d4b");
const MAT_GLASS       = new THREE.MeshPhongMaterial({ color: "#7dd3fc", specular: 0xffffff, shininess: 90, transparent: true, opacity: 0.78 });
const MAT_DARK_STEEL  = getSolidMat("#1e293b", 40);
const MAT_TIRE        = getSolidMat("#111827");
const MAT_PROP_BLADE  = getSolidMat("#292524");
const MAT_PROP_TIP    = getSolidMat("#facc15");
const MAT_GUN_BARREL  = getSolidMat("#0f172a", 50);
const MAT_CLOUD       = new THREE.MeshLambertMaterial({ color: "#f8fafc", transparent: true, opacity: 0.90 });
const MAT_CHUTE       = getSolidMat("#f8fafc");
const MAT_CHUTE_TRIM  = getSolidMat("#f97316");
const MAT_CHUTE_CORD  = getSolidMat("#cbd5e1");

// ==================== SIMPLE TERRAIN + TWIN OPPOSING RUNWAYS & HANGARS ====================
function buildAirspaceTerrain() {
  const group = new THREE.Group();
  const half = HA_CONFIG.mapHalfSize;
  const full = half * 2;
  const segs = 128;

  const geo = new THREE.PlaneGeometry(full, full, segs, segs);
  geo.rotateX(-Math.PI * 0.5);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cGrassA = new THREE.Color("#45733c");
  const cGrassB = new THREE.Color("#568a47");
  const cField  = new THREE.Color("#6b8347");
  const cHill   = new THREE.Color("#5c6b4e");
  const cRock   = new THREE.Color("#64707d");
  const cTmp    = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = sampleTerrainHeight(x, z);
    pos.setY(i, y);

    const patch = ((Math.floor(x / 180) + Math.floor(z / 180)) & 1) === 0;
    if (y > 85) {
      cTmp.copy(cRock);
    } else if (y > 42) {
      cTmp.copy(cHill).lerp(cRock, (y - 42) / 45);
    } else {
      cTmp.copy(patch ? cGrassA : cGrassB).lerp(cField, (Math.sin(x * 0.004) * Math.cos(z * 0.004) + 1) * 0.25);
    }

    colors[i * 3]     = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));

  for (const key of ["blue", "red"]) {
    const rw = HA_CONFIG.runways[key];
    const isBlue = key === "blue";
    const teamMat = getSolidMat(isBlue ? "#3b82f6" : "#ef4444");

    addBox(group, isBlue ? MAT_RUNWAY_BLUE : MAT_RUNWAY_RED, rw.width, 0.5, rw.length, rw.x, rw.y - 0.1, rw.z);

    const sideX = isBlue ? 80 : -80;
    for (const zOff of [-125, 45]) {
      const hz = rw.z + zOff;
      addBox(group, MAT_HANGAR_WALL, 34, 15, 44, sideX, rw.y + 7.5, hz);
      addBox(group, MAT_HANGAR_ROOF, 38, 3.5, 48, sideX, rw.y + 16.5, hz);
      addBox(group, teamMat, 38.4, 2.2, 6, sideX, rw.y + 15.2, hz);
      addBox(group, MAT_DARK_STEEL, 2, 11, 28, sideX + (isBlue ? -17.2 : 17.2), rw.y + 5.5, hz);
    }

    const tz = rw.z - 40;
    addBox(group, MAT_HANGAR_WALL, 12, 24, 12, sideX, rw.y + 12, tz);
    addBox(group, MAT_GLASS,       15,  6, 15, sideX, rw.y + 26, tz);
    addBox(group, MAT_HANGAR_ROOF, 17,  2, 17, sideX, rw.y + 30, tz);
    addBox(group, teamMat,          3,  6,  3, sideX, rw.y + 34, tz);

    for (let dz = -rw.length * 0.45; dz <= rw.length * 0.45; dz += 55) {
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x - rw.width * 0.5 - 3, rw.y + 0.7, rw.z + dz);
      addBox(group, teamMat, 2.0, 1.4, 2.0, rw.x + rw.width * 0.5 + 3, rw.y + 0.7, rw.z + dz);
    }
  }

  // Lightweight Instanced Blocky Clouds
  const cloudMats = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 65; i++) {
    const h1 = Math.sin(i * 41.3 + 7.1) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const h2 = Math.sin(i * 93.7 - 2.3) * 29143.112;
    const r2 = h2 - Math.floor(h2);
    const h3 = Math.sin(i * 19.9 + 5.5) * 18421.77;
    const r3 = h3 - Math.floor(h3);

    const cx = (r1 - 0.5) * 5600;
    const cz = (r2 - 0.5) * 5600;
    const cy = 420 + r3 * 480;
    const cw = 90 + r1 * 130;
    const cd = 70 + r2 * 110;
    const ch = 22 + r3 * 24;

    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(cw, ch, cd);
    dummy.updateMatrix();
    cloudMats.push(dummy.matrix.clone());

    dummy.position.set(cx + cw * 0.14, cy + ch * 0.6, cz - cd * 0.1);
    dummy.scale.set(cw * 0.62, ch * 0.75, cd * 0.65);
    dummy.updateMatrix();
    cloudMats.push(dummy.matrix.clone());
  }

  const cloudInst = new THREE.InstancedMesh(GEO_BOX, MAT_CLOUD, cloudMats.length);
  cloudMats.forEach((m, idx) => cloudInst.setMatrixAt(idx, m));
  cloudInst.instanceMatrix.needsUpdate = true;
  group.add(cloudInst);

  return group;
}

// ==================== BLOCKY PROPELLER HELPER ====================
function buildPropellerPivot(accentMat, x, y, z, fourBlade = false, scale = 1.0) {
  const piv = new THREE.Group();
  piv.position.set(x, y, z);
  addBox(piv, accentMat,      0.40 * scale, 0.40 * scale, 0.44 * scale, 0, 0, 0.08);
  addBox(piv, MAT_PROP_BLADE, 0.20 * scale, 2.20 * scale, 0.08 * scale, 0, 0, 0.12);
  addBox(piv, MAT_PROP_TIP,   0.21 * scale, 0.22 * scale, 0.09 * scale, 0,  1.02 * scale, 0.12);
  addBox(piv, MAT_PROP_TIP,   0.21 * scale, 0.22 * scale, 0.09 * scale, 0, -1.02 * scale, 0.12);
  if (fourBlade) {
    addBox(piv, MAT_PROP_BLADE, 2.20 * scale, 0.20 * scale, 0.08 * scale, 0, 0, 0.12);
    addBox(piv, MAT_PROP_TIP,   0.22 * scale, 0.21 * scale, 0.09 * scale,  1.02 * scale, 0, 0.12);
    addBox(piv, MAT_PROP_TIP,   0.22 * scale, 0.21 * scale, 0.09 * scale, -1.02 * scale, 0, 0.12);
  }
  return piv;
}

// ==================== MINECRAFT-STYLE BLOCKY WWI & WWII AIRCRAFT MODELS ====================
// Frame convention matches catalog.js: +Z = Nose, -Z = Tail, +Y = Cockpit Up, +X = Left Wing, -X = Right Wing
function buildBlockyPlaneMesh(aircraftId, team = "blue") {
  const def = AIRCRAFT[aircraftId] || AIRCRAFT.sopwith_camel;
  const root = new THREE.Group();

  const baseMat   = getSolidMat(def.colorBase || "#64748b", 12);
  const accentMat = getSolidMat(def.colorAccent || "#eab308", 18);
  const teamMat   = getSolidMat(team === "red" ? "#ef4444" : "#3b82f6");
  const woodMat   = getSolidMat("#5c3d24");

  const isBiplane  = def.shape === "biplane";
  const isTriplane = def.shape === "triplane";
  const isTwin     = def.shape === "twin_engine";
  const isHeavy    = def.shape === "heavy_monoplane" || def.shape === "armored_monoplane";
  const isArmored  = def.shape === "armored_monoplane";
  const isTricycle = (def.groundPitch || 0) < 0.08;

  const fuseW = isHeavy ? 1.48 : (isBiplane || isTriplane) ? 0.96 : isTwin ? 1.16 : 1.12;
  const fuseH = isHeavy ? 1.46 : (isBiplane || isTriplane) ? 1.02 : isTwin ? 1.18 : 1.16;
  const fuseL = isHeavy ? 5.6  : (isBiplane || isTriplane) ? 4.3  : isTwin ? 5.5  : 5.0;
  const noseZ = fuseL * 0.5 + 0.35;

  // Separate groups for visual part-breakage (snapped outer wings & broken rudder!)
  const wingLTip = new THREE.Group();
  const wingRTip = new THREE.Group();
  const tailFin  = new THREE.Group();
  root.add(wingLTip, wingRTip, tailFin);

  // 1. Main Fuselage + Nose Cowling + Tapered Tail Boom
  addBox(root, baseMat,   fuseW,        fuseH,        fuseL * 0.62, 0, 0.05,  0.45);
  addBox(root, accentMat, fuseW * 0.92, fuseH * 0.90, 0.95,         0, 0.05,  noseZ - 0.55);
  addBox(root, baseMat,   fuseW * 0.72, fuseH * 0.74, fuseL * 0.48, 0, 0.08, -fuseL * 0.34);
  addBox(root, baseMat,   fuseW * 0.48, fuseH * 0.54, fuseL * 0.28, 0, 0.14, -fuseL * 0.62);
  addBox(root, teamMat,   fuseW * 0.76, fuseH * 0.78, 0.45,         0, 0.08, -fuseL * 0.36);

  // 2. Cockpit / Canopy
  if (isBiplane || isTriplane) {
    addBox(root, MAT_DARK_STEEL, fuseW * 0.68, 0.25, 0.95, 0, fuseH * 0.52, -0.35);
    addBox(root, MAT_GLASS,      fuseW * 0.62, 0.36, 0.12, 0, fuseH * 0.68,  0.18, -0.45, 0, 0);
    addBox(root, woodMat,        0.42,         0.38, 0.42, 0, fuseH * 0.70, -0.42);
  } else {
    addBox(root, MAT_GLASS, fuseW * 0.66, 0.62, 1.65, 0, fuseH * 0.5 + 0.24, -0.15);
    addBox(root, baseMat,   fuseW * 0.68, 0.14, 0.16, 0, fuseH * 0.5 + 0.54,  0.22);
    addBox(root, baseMat,   fuseW * 0.68, 0.14, 0.16, 0, fuseH * 0.5 + 0.54, -0.45);
    if (isArmored) {
      addBox(root, baseMat, fuseW * 0.64, 0.42, 1.1, 0, fuseH * 0.5 + 0.14, -1.35);
    }
  }

  // 3. Wings (Inner Core always intact + Detachable Outer Left (+X) & Outer Right (-X) Tips!)
  const wingSpan = isTwin ? 11.4 : isHeavy ? 10.6 : (isBiplane || isTriplane) ? 8.2 : 9.5;
  const wingChord = isHeavy || isTwin ? 1.80 : (isBiplane || isTriplane) ? 1.25 : 1.55;
  const innerSpan = wingSpan * 0.46;
  const outerLen  = (wingSpan - innerSpan) * 0.5;
  const outerMidX = innerSpan * 0.5 + outerLen * 0.5;

  if (isBiplane || isTriplane) {
    // Inner Wing Cores
    addBox(root, baseMat, innerSpan, 0.18, wingChord, 0, -0.36, 0.65);
    addBox(root, baseMat, innerSpan, 0.18, wingChord, 0,  1.12, 0.85);
    if (isTriplane) addBox(root, baseMat, innerSpan, 0.18, wingChord * 0.92, 0, 0.38, 0.75);
    for (const sx of [-1.2, 1.2]) addBox(root, woodMat, 0.11, 1.50, 0.11, sx, 0.38, 0.75);

    // Outer Left Wing (+X -> wingL)
    addBox(wingLTip, baseMat, outerLen * 0.92, 0.18, wingChord,  outerMidX, -0.36, 0.65);
    addBox(wingLTip, baseMat, outerLen,        0.18, wingChord,  outerMidX,  1.12, 0.85);
    addBox(wingLTip, teamMat, 0.90,            0.20, wingChord + 0.04, wingSpan * 0.45, 1.12, 0.85);
    addBox(wingLTip, woodMat, 0.11,            1.50, 0.11,       2.85, 0.38, 0.75);
    if (isTriplane) addBox(wingLTip, baseMat, outerLen * 0.86, 0.18, wingChord * 0.92, outerMidX, 0.38, 0.75);

    // Outer Right Wing (-X -> wingR)
    addBox(wingRTip, baseMat, outerLen * 0.92, 0.18, wingChord, -outerMidX, -0.36, 0.65);
    addBox(wingRTip, baseMat, outerLen,        0.18, wingChord, -outerMidX,  1.12, 0.85);
    addBox(wingRTip, teamMat, 0.90,            0.20, wingChord + 0.04, -wingSpan * 0.45, 1.12, 0.85);
    addBox(wingRTip, woodMat, 0.11,            1.50, 0.11,      -2.85, 0.38, 0.75);
    if (isTriplane) addBox(wingRTip, baseMat, outerLen * 0.86, 0.18, wingChord * 0.92, -outerMidX, 0.38, 0.75);
  } else {
    const wingY = isHeavy ? -0.22 : -0.14;
    // Inner Wing Root
    addBox(root, baseMat, innerSpan, 0.28, wingChord * 1.14, 0, wingY, 0.70);

    // Outer Left Wing (+X -> wingL)
    addBox(wingLTip, baseMat,   outerLen, 0.24, wingChord,        outerMidX, wingY, 0.65);
    addBox(wingLTip, teamMat,   1.05,     0.26, wingChord * 0.90, wingSpan * 0.44, wingY, 0.65);
    addBox(wingLTip, accentMat, 0.70,     0.28, 0.70,             wingSpan * 0.30, wingY, 0.65);

    // Outer Right Wing (-X -> wingR)
    addBox(wingRTip, baseMat,   outerLen, 0.24, wingChord,       -outerMidX, wingY, 0.65);
    addBox(wingRTip, teamMat,   1.05,     0.26, wingChord * 0.90, -wingSpan * 0.44, wingY, 0.65);
    addBox(wingRTip, accentMat, 0.70,     0.28, 0.70,            -wingSpan * 0.30, wingY, 0.65);
  }

  // 4. Tailplane (Horizontal Stabilizer + Detachable Vertical Fin / Rudder)
  const tailZ = -fuseL * 0.68;
  addBox(root,    baseMat,   wingSpan * 0.34, 0.16, 0.95, 0, 0.22, tailZ);
  addBox(tailFin, accentMat, 0.18,            1.44, 1.15, 0, 0.86, tailZ - 0.12);
  addBox(tailFin, teamMat,   0.20,            0.55, 0.55, 0, 1.20, tailZ - 0.42);

  // 5. Gun Barrels at exact catalog gunOffsets
  for (const off of (def.gunOffsets || [])) {
    addBox(root, MAT_GUN_BARREL, 0.12, 0.12, 0.85, off[0], off[1], off[2] + 0.15);
  }

  // 6. Spinning Propellers (Twin Wing Nacelles for XP-50, or Nose Prop for Single-Engine!)
  const propPivots = [];
  const engineSmokeOffsets = [];

  if (isTwin) {
    // Twin Wing Engine Nacelles (XP-50 Skyrocket!)
    for (const sx of [-2.25, 2.25]) {
      addBox(root, baseMat,   1.05, 1.05, 2.85, sx, -0.10, 1.25);
      addBox(root, accentMat, 0.98, 0.98, 0.62, sx, -0.10, 2.65);
      const pv = buildPropellerPivot(accentMat, sx, -0.10, 2.98, false, 0.96);
      root.add(pv);
      propPivots.push(pv);
      engineSmokeOffsets.push(new THREE.Vector3(sx, -0.05, 1.8));
    }
  } else {
    const pv = buildPropellerPivot(accentMat, 0, 0.05, noseZ + 0.05, isHeavy, 1.0);
    root.add(pv);
    propPivots.push(pv);
    engineSmokeOffsets.push(new THREE.Vector3(0, 0.1, noseZ - 0.6));
  }

  // 7. Blocky Landing Gear (Taller Front Struts on Taildraggers vs Level Tricycle on XP-50)
  const gearGroup = new THREE.Group();
  if (isTricycle) {
    // Tricycle Nose Wheel + Rear Main Wheels (sits level on runway)
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.10, 0.16,  0,    -0.98,  2.25);
    addBox(gearGroup, MAT_TIRE,       0.24, 0.54, 0.54,  0,    -1.48,  2.25);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.10, 0.18,  2.25, -0.98,  0.45);
    addBox(gearGroup, MAT_DARK_STEEL, 0.18, 1.10, 0.18, -2.25, -0.98,  0.45);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62,  2.25, -1.48,  0.45);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.62, 0.62, -2.25, -1.48,  0.45);
  } else {
    // Classic Taildragger: taller forward main struts & tiny tailwheel -> nose points skyward on ground!
    const gearX = isHeavy ? 1.45 : 1.02;
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.38, 0.16,  gearX, -1.16, 1.15);
    addBox(gearGroup, MAT_DARK_STEEL, 0.16, 1.38, 0.16, -gearX, -1.16, 1.15);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.68, 0.68,  gearX, -1.78, 1.15);
    addBox(gearGroup, MAT_TIRE,       0.28, 0.68, 0.68, -gearX, -1.78, 1.15);
    addBox(gearGroup, MAT_DARK_STEEL, 0.12, 0.38, 0.12,  0,     -0.38, tailZ);
    addBox(gearGroup, MAT_TIRE,       0.18, 0.34, 0.34,  0,     -0.56, tailZ);
  }
  root.add(gearGroup);

  return {
    root,
    propPivots,
    engineSmokeOffsets,
    gearGroup,
    wingLTip,
    wingRTip,
    tailFin,
    retractableGear: !(isBiplane || isTriplane)
  };
}

// ==================== BLOCKY EJECTION PARACHUTE BUILDER ====================
function buildParachuteMesh() {
  const g = new THREE.Group();
  // Blocky domed canopy
  addBox(g, MAT_CHUTE,      3.6, 0.35, 3.6,  0,    3.6, 0);
  addBox(g, MAT_CHUTE_TRIM, 2.4, 0.25, 2.4,  0,    3.9, 0);
  addBox(g, MAT_CHUTE,      0.35, 0.85, 3.6,  1.85, 3.15, 0);
  addBox(g, MAT_CHUTE,      0.35, 0.85, 3.6, -1.85, 3.15, 0);
  addBox(g, MAT_CHUTE,      3.6, 0.85, 0.35,  0,    3.15,  1.85);
  addBox(g, MAT_CHUTE,      3.6, 0.85, 0.35,  0,    3.15, -1.85);
  // Suspension cords
  for (const [cx, cz] of [[1.1, 1.1], [-1.1, 1.1], [1.1, -1.1], [-1.1, -1.1]]) {
    addBox(g, MAT_CHUTE_CORD, 0.07, 2.6, 0.07, cx * 0.55, 1.9, cz * 0.55, cz * 0.28, 0, -cx * 0.28);
  }
  // Tiny blocky pilot figure hanging underneath
  addBox(g, getSolidMat("#78350f"), 0.55, 0.78, 0.36, 0, 0.35, 0);
  addBox(g, getSolidMat("#e5b58d"), 0.42, 0.42, 0.42, 0, 0.94, 0);
  addBox(g, getSolidMat("#1e293b"), 0.22, 0.55, 0.24, -0.15, -0.28, 0);
  addBox(g, getSolidMat("#1e293b"), 0.22, 0.55, 0.24,  0.15, -0.28, 0);
  return g;
}

// ==================== MAIN EXPORTED 3D FLIGHT WORLD CONTROLLER ====================
export function createHeavyAirWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.4, 5200);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7cb8e4);
  scene.fog = new THREE.FogExp2(0x9bc8e8, 0.00024);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x3b4d38, 1.15);
  const sun  = new THREE.DirectionalLight(0xfffbeb, 1.35);
  sun.position.set(800, 1400, 600);
  scene.add(hemi, sun);

  scene.add(buildAirspaceTerrain());

  // Offscreen Hangar Preview Renderer
  let previewRenderer = null;
  let previewScene = null;
  let previewCamera = null;
  let previewHolder = null;
  let previewPlaneId = null;
  let previewProps = [];

  function renderHangarPreview(destCanvas, aircraftId, yaw = 0.6) {
    if (!destCanvas) return;
    const pw = destCanvas.width || 280;
    const ph = destCanvas.height || 185;
    if (!previewRenderer) {
      previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      previewRenderer.setPixelRatio(1);
      previewRenderer.setSize(pw, ph);
      previewScene = new THREE.Scene();
      previewScene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.45));
      const dl = new THREE.DirectionalLight(0xfffbeb, 1.35);
      dl.position.set(8, 12, 10);
      previewScene.add(dl);
      previewCamera = new THREE.PerspectiveCamera(40, pw / ph, 0.1, 80);
      previewCamera.position.set(0, 3.6, 12.2);
      previewCamera.lookAt(0, 0.1, 0);
      previewHolder = new THREE.Group();
      previewScene.add(previewHolder);
    }

    if (previewPlaneId !== aircraftId) {
      previewPlaneId = aircraftId;
      previewHolder.clear();
      const built = buildBlockyPlaneMesh(aircraftId, "blue");
      previewProps = built.propPivots || [];
      previewHolder.add(built.root);
    }

    previewHolder.rotation.y = yaw;
    for (const pv of previewProps) pv.rotation.z += 0.28;
    previewRenderer.render(previewScene, previewCamera);

    const ctx = destCanvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(previewRenderer.domElement, 0, 0, pw, ph);
    }
  }

  // Live Match Entities
  const planeEnts  = new Map();
  const tracers    = [];
  const particles  = [];
  const parachutes = [];

  const camPosSmooth = new THREE.Vector3(0, 30, 2190);
  const tmpVec  = new THREE.Vector3();
  const tmpFwd  = new THREE.Vector3();
  const tmpUp   = new THREE.Vector3();
  const tmpAim  = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const tmpSmokePos = new THREE.Vector3();

  const MAT_TRACER_BLUE   = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const MAT_TRACER_RED    = new THREE.MeshBasicMaterial({ color: 0xfb923c });
  const MAT_TRACER_CANNON = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  function resetMatch() {
    for (const ent of planeEnts.values()) scene.remove(ent.meshObj.root);
    planeEnts.clear();

    for (const tr of tracers) scene.remove(tr.mesh);
    tracers.length = 0;

    for (const pt of particles) {
      scene.remove(pt.mesh);
      pt.mat.dispose();
    }
    particles.length = 0;

    for (const ch of parachutes) scene.remove(ch.mesh);
    parachutes.length = 0;
  }

  function spawnTracer(ev) {
    if (tracers.length > 140) {
      const old = tracers.shift();
      scene.remove(old.mesh);
    }
    const isHeavy = ev.h === 1;
    const mat = isHeavy ? MAT_TRACER_CANNON : (ev.t === 0 ? MAT_TRACER_BLUE : MAT_TRACER_RED);
    const mesh = new THREE.Mesh(GEO_BOX, mat);
    mesh.scale.set(isHeavy ? 0.28 : 0.16, isHeavy ? 0.28 : 0.16, isHeavy ? 5.6 : 4.2);
    mesh.position.set(ev.x, ev.y, ev.z);
    mesh.lookAt(ev.x + ev.vx, ev.y + ev.vy, ev.z + ev.vz);
    scene.add(mesh);

    tracers.push({ mesh, vx: ev.vx, vy: ev.vy, vz: ev.vz, age: 0, life: 1.85 });
  }

  function spawnParticle(x, y, z, vx, vy, vz, size, hex, life, grow = 1.6) {
    if (particles.length > 180) {
      const old = particles.shift();
      scene.remove(old.mesh);
      old.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.90 });
    const mesh = new THREE.Mesh(GEO_BOX, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(size);
    scene.add(mesh);
    particles.push({ mesh, mat, vx, vy, vz, size, grow, age: 0, life });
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
        isFire ? 2.4 : 1.5
      );
    }
  }

  function syncFrame(frame) {
    if (!frame || !Array.isArray(frame.planes)) return;

    const seen = new Set();
    for (const p of frame.planes) {
      seen.add(p.id);
      let ent = planeEnts.get(p.id);
      if (!ent) {
        const meshObj = buildBlockyPlaneMesh(p.ac, p.team);
        meshObj.root.position.set(p.x, p.y, p.z);
        const q = new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw).normalize();
        meshObj.root.quaternion.copy(q);
        scene.add(meshObj.root);
        ent = {
          id: p.id,
          meshObj,
          data: p,
          curPos: new THREE.Vector3(p.x, p.y, p.z),
          tgtPos: new THREE.Vector3(p.x, p.y, p.z),
          curQuat: q.clone(),
          tgtQuat: q.clone(),
          vel: new THREE.Vector3(p.vx, p.vy, p.vz),
          smokeCd: 0
        };
        planeEnts.set(p.id, ent);
      } else {
        const respawned = (!ent.data.alive && p.alive) || Math.hypot(p.x - ent.curPos.x, p.z - ent.curPos.z) > 220;
        ent.data = p;
        ent.tgtPos.set(p.x, p.y, p.z);
        ent.tgtQuat.set(p.qx, p.qy, p.qz, p.qw).normalize();
        ent.vel.set(p.vx, p.vy, p.vz);
        if (respawned) {
          ent.curPos.copy(ent.tgtPos);
          ent.curQuat.copy(ent.tgtQuat);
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

    for (const ev of (frame.events || [])) {
      if (ev.k === "shot") {
        spawnTracer(ev);
      } else if (ev.k === "eject") {
        spawnParachute(ev.x, ev.y, ev.z);
      } else if (ev.k === "hit") {
        for (let i = 0; i < 4; i++) {
          spawnParticle(
            ev.x, ev.y, ev.z,
            (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18,
            0.55, i % 2 === 0 ? 0xfef08a : 0xf97316, 0.35, 1.4
          );
        }
      }
    }
  }

  function render(dt, myId, aimDir, camControl = {}) {
    const posLerp = 1 - Math.exp(-13.5 * dt);
    const rotLerp = 1 - Math.exp(-15.0 * dt);

    // 1. Interpolate all planes + spin propellers + visual part damage & engine smoke
    for (const ent of planeEnts.values()) {
      const p = ent.data;
      if (!p.alive) continue;

      ent.tgtPos.addScaledVector(ent.vel, dt);
      ent.curPos.lerp(ent.tgtPos, posLerp);
      ent.curQuat.slerp(ent.tgtQuat, rotLerp);

      ent.meshObj.root.position.copy(ent.curPos);
      ent.meshObj.root.quaternion.copy(ent.curQuat);

      // Localized visual breakage: pt = [wingL, wingR, tail, engine]
      const pt = Array.isArray(p.pt) ? p.pt : [100, 100, 100, 100];
      const wingLHp  = pt[0];
      const wingRHp  = pt[1];
      const tailHp   = pt[2];
      const engineHp = pt[3];

      ent.meshObj.wingLTip.visible = wingLHp > 0;
      ent.meshObj.wingRTip.visible = wingRHp > 0;
      ent.meshObj.tailFin.visible  = tailHp > 0;

      // Spin propellers (dead engine windmills very slowly instead of roaring!)
      const rpm = engineHp <= 0 ? 2.2 : (8 + (p.thr || 0) * 44 * (0.4 + 0.6 * (engineHp / 100)));
      for (const pv of ent.meshObj.propPivots) {
        pv.rotation.z += rpm * dt;
      }

      // Landing gear visibility
      if (p.gb) {
        ent.meshObj.gearGroup.visible = false;
      } else if (ent.meshObj.retractableGear) {
        ent.meshObj.gearGroup.visible = Boolean(p.onG) || (p.y - sampleTerrainHeight(p.x, p.z) < 42);
      } else {
        ent.meshObj.gearGroup.visible = true;
      }

      // Engine & Airframe damage smoke/fire trails
      const hpRatio = p.hp / Math.max(1, p.mhp);
      const engineBad = engineHp < 65;
      if (hpRatio < 0.58 || engineBad) {
        ent.smokeCd -= dt;
        if (ent.smokeCd <= 0) {
          const critical = hpRatio < 0.30 || engineHp <= 25;
          ent.smokeCd = critical ? 0.055 : 0.11;
          const isFire = critical && Math.random() < 0.42;

          // Emit smoke directly from engine nose / twin nacelles!
          const smokeOffs = ent.meshObj.engineSmokeOffsets;
          const chosenOff = smokeOffs[Math.floor(Math.random() * smokeOffs.length)];
          tmpSmokePos.copy(chosenOff).applyQuaternion(ent.curQuat).add(ent.curPos);

          spawnParticle(
            tmpSmokePos.x + (Math.random() - 0.5) * 0.5,
            tmpSmokePos.y + (Math.random() - 0.5) * 0.4,
            tmpSmokePos.z + (Math.random() - 0.5) * 0.5,
            (Math.random() - 0.5) * 3, 2.2 + Math.random() * 2, (Math.random() - 0.5) * 3,
            isFire ? 0.85 : 1.05,
            isFire ? 0xf97316 : (critical ? 0x1f2937 : 0x94a3b8),
            isFire ? 0.38 : 1.25,
            isFire ? 1.5 : 2.4
          );
        }
      }
    }

    // 2. Step Bullet Tracers at 60 FPS
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i];
      tr.age += dt;
      if (tr.age >= tr.life) {
        scene.remove(tr.mesh);
        tracers.splice(i, 1);
      } else {
        tr.vy -= 9.81 * dt;
        tr.mesh.position.x += tr.vx * dt;
        tr.mesh.position.y += tr.vy * dt;
        tr.mesh.position.z += tr.vz * dt;
        if (tr.mesh.position.y <= sampleTerrainHeight(tr.mesh.position.x, tr.mesh.position.z)) {
          scene.remove(tr.mesh);
          tracers.splice(i, 1);
        }
      }
    }

    // 3. Step Smoke / Fire / Explosion Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        scene.remove(pt.mesh);
        pt.mat.dispose();
        particles.splice(i, 1);
      } else {
        const frac = pt.age / pt.life;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y += pt.vy * dt;
        pt.mesh.position.z += pt.vz * dt;
        pt.mesh.scale.setScalar(pt.size * (1 + frac * pt.grow));
        pt.mat.opacity = Math.max(0, 0.90 * (1 - frac));
      }
    }

    // 4. Step Descending Ejection Parachutes
    for (let i = parachutes.length - 1; i >= 0; i--) {
      const ch = parachutes[i];
      ch.age += dt;
      const gY = sampleTerrainHeight(ch.mesh.position.x, ch.mesh.position.z) + 1.0;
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

    // 5. War Thunder Chase / Cockpit Camera
    const myEnt = planeEnts.get(myId);
    if (myEnt) {
      const pPos = myEnt.curPos;
      const pQuat = myEnt.curQuat;
      const isCockpit = Boolean(camControl.cockpit) && myEnt.data.alive;
      myEnt.meshObj.root.visible = Boolean(myEnt.data.alive) && !isCockpit;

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

        const chaseDist = myEnt.data.alive ? 16.5 : 28.0;
        const targetCamX = pPos.x - tmpAim.x * chaseDist;
        const targetCamY = pPos.y - tmpAim.y * chaseDist + 3.6;
        const targetCamZ = pPos.z - tmpAim.z * chaseDist;

        const gY = sampleTerrainHeight(targetCamX, targetCamZ) + 2.2;
        tmpVec.set(targetCamX, Math.max(gY, targetCamY), targetCamZ);

        const stl = myEnt.data.alive ? (myEnt.data.stl || 0) : 0;
        if (stl > 0.25) {
          const amp = (stl - 0.25) * 0.48;
          tmpVec.x += (Math.random() - 0.5) * amp;
          tmpVec.y += (Math.random() - 0.5) * amp;
        }

        if (camPosSmooth.distanceTo(tmpVec) > 120) {
          camPosSmooth.copy(tmpVec);
        } else {
          camPosSmooth.lerp(tmpVec, 1 - Math.exp(-16 * dt));
        }

        camera.position.copy(camPosSmooth);
        camera.up.set(0, 1, 0);
        tmpLook.copy(pPos).addScaledVector(tmpAim, 95);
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
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    resetMatch,
    syncFrame,
    spawnExplosion,
    spawnParachute,
    render,
    renderHangarPreview,
    projectToScreen,
    getPlaneRenderState,
    resize
  };
}
