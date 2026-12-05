// =========================================================================
// odnr/clientCinematic.js — Standalone Post-Login 3D Trailer Cinematic
// Multi-angle chase (Starter Player Walker vs Yellow Fortress Bot)
// Mystery Bertha-X 420mm kill -> Smooth reveal of Tank-Armored Shooter
// Gradual dark fade -> "OUTLAW DESERT: NO RETURN" -> Fade into Hangar
// Hold [SPACE] for 5 seconds to skip (corner indicator + progress bar)
// =========================================================================

import * as THREE from "three";
import { ODNR_CONFIG, getDesertHeight } from "./catalog.js";
import { SFX } from "./clientNet.js";

const CINE_SEED = "ODNR_TRAILER_DESERT_01";
const DECK_H = ODNR_CONFIG.deckHeight || 7.2;
const HIP_Y  = ODNR_CONFIG.chassisHipY || 4.0;
const SKIP_HOLD_SEC = 2.0;

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpLook = new THREE.Vector3();
const tmpHipW = new THREE.Vector3();
const tmpIdealW = new THREE.Vector3();
const tmpKneeW = new THREE.Vector3();
const tmpDiff = new THREE.Vector3();
const tmpHoriz = new THREE.Vector3();

function makeTex(size, drawFn, rx = 1, ry = 1) {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  drawFn(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function orientSeg(mesh, pA, pB) {
  tmpDir.subVectors(pB, pA);
  const len = Math.max(0.01, tmpDir.length());
  mesh.position.copy(pA);
  tmpDir.multiplyScalar(1 / len);
  tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
  mesh.quaternion.copy(tmpQuat);
  mesh.scale.set(1, len, 1);
}

function createSharedAssets() {
  const geos = {
    box:  new THREE.BoxGeometry(1, 1, 1),
    cyl:  new THREE.CylinderGeometry(1, 1, 1, 12),
    cone: new THREE.ConeGeometry(1, 1, 10),
    sph:  new THREE.SphereGeometry(1, 10, 8),
    tor:  new THREE.TorusGeometry(1, 0.14, 8, 16),
    rock: new THREE.DodecahedronGeometry(1, 1)
  };

  const texSand = makeTex(256, (g, s) => {
    g.fillStyle = "#d49f5e";
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) {
      g.fillStyle = y % 16 === 0 ? "rgba(255,232,185,0.16)" : "rgba(130,82,34,0.14)";
      g.fillRect(0, y, s, 4);
    }
    for (let i = 0; i < 1200; i++) {
      g.fillStyle = i % 2 === 0 ? "rgba(255,244,214,0.2)" : "rgba(110,68,28,0.18)";
      g.fillRect((i * 73) % s, (i * 137) % s, 2, 2);
    }
  }, 44, 44);

  const texWood = makeTex(128, (g, s) => {
    g.fillStyle = "#7a4e2d";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 === 0 ? "rgba(255,215,170,0.08)" : "rgba(40,20,8,0.10)";
      g.fillRect(i * (s / 4), 0, s / 4, s);
      g.fillStyle = "rgba(35,18,8,0.52)";
      g.fillRect(i * (s / 4), 0, 2, s);
    }
  }, 1, 1);

  const texTank = makeTex(128, (g, s) => {
    g.fillStyle = "#48543c";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 140; i++) {
      g.fillStyle = i % 2 === 0 ? "rgba(28,34,22,0.3)" : "rgba(120,136,100,0.16)";
      g.fillRect((i * 37) % s, (i * 71) % s, 10, 7);
    }
    g.strokeStyle = "rgba(20,24,18,0.72)";
    g.lineWidth = 4;
    g.strokeRect(3, 3, s - 6, s - 6);
    for (const bx of [14, 114]) {
      for (const by of [14, 114]) {
        g.fillStyle = "#1c211a";
        g.beginPath(); g.arc(bx, by, 4, 0, Math.PI * 2); g.fill();
      }
    }
  }, 1, 1);

  const texSteel = makeTex(128, (g, s) => {
    g.fillStyle = "#5b6778";
    g.fillRect(0, 0, s, s);
    g.strokeStyle = "rgba(18,22,28,0.5)";
    g.lineWidth = 3;
    g.strokeRect(2, 2, s - 4, s - 4);
  }, 1, 1);

  const mats = {
    sand:       new THREE.MeshLambertMaterial({ map: texSand, vertexColors: true }),
    wood:       new THREE.MeshLambertMaterial({ map: texWood, color: "#d6b08c" }),
    woodD:      new THREE.MeshLambertMaterial({ map: texWood, color: "#8c6244" }),
    tank:       new THREE.MeshLambertMaterial({ map: texTank, color: "#92a47c" }),
    tankTrim:   new THREE.MeshLambertMaterial({ color: "#2a2f35" }),
    iron:       new THREE.MeshPhongMaterial({ map: texSteel, color: "#8c96a3", shininess: 24 }),
    steel:      new THREE.MeshPhongMaterial({ map: texSteel, color: "#cbd5e1", shininess: 30 }),
    chromium:   new THREE.MeshPhongMaterial({ color: "#d4dce6", emissive: "#475569", emissiveIntensity: 0.22, shininess: 55 }),
    berthaBody: new THREE.MeshPhongMaterial({ map: texSteel, color: "#525861", shininess: 28 }),
    brass:      new THREE.MeshPhongMaterial({ color: "#d49b38", shininess: 34 }),
    copper:     new THREE.MeshPhongMaterial({ color: "#b85d38", shininess: 26 }),
    dark:       new THREE.MeshLambertMaterial({ color: "#1f1d1b" }),
    glass:      new THREE.MeshPhongMaterial({ color: "#bae6fd", transparent: true, opacity: 0.30, depthWrite: false }),
    botYellow:  new THREE.MeshPhongMaterial({ map: texSteel, color: "#ca8a04", shininess: 28 }),
    botGlow:    new THREE.MeshBasicMaterial({ color: "#facc15" }),
    greenGlow:  new THREE.MeshBasicMaterial({ color: "#4ade80" }),
    mythicGlow: new THREE.MeshBasicMaterial({ color: "#ef4444" }),
    fireGlow:   new THREE.MeshBasicMaterial({ color: "#ff8c24" }),
    bore:       new THREE.MeshBasicMaterial({ color: "#090a0c" }),
    rock:       new THREE.MeshLambertMaterial({ color: "#9a653f", flatShading: true }),
    cactus:     new THREE.MeshLambertMaterial({ color: "#3d6b35" }),
    skin:       new THREE.MeshLambertMaterial({ color: "#e6b891" }),
    sleeve:     new THREE.MeshLambertMaterial({ color: "#78350f" }),
    shirt:      new THREE.MeshLambertMaterial({ color: "#d6c7b2" }),
    hat:        new THREE.MeshLambertMaterial({ color: "#1c1917" }),
    trail:      new THREE.MeshBasicMaterial({ color: "#f1f5f9", transparent: true, opacity: 0.82 })
  };

  return {
    geos,
    mats,
    textures: [texSand, texWood, texTank, texSteel],
    dispose() {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      this.textures.forEach((t) => t.dispose());
    }
  };
}

function addM(parent, geo, mat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// ==================== 2-BONE IK QUAD-WALKER LEGS ====================
function buildUnderChassis(parent, assets, accentMat = null) {
  const { geos, mats } = assets;
  const jointMat = accentMat || mats.brass;
  const h = DECK_H - HIP_Y + 0.6;
  const midY = HIP_Y + (h * 0.5) - 0.8;
  addM(parent, geos.box, mats.dark, 0, midY, 0, 4.4, h, 6.8);
  addM(parent, geos.box, mats.iron, 0, DECK_H - 0.9, 0, 6.2, 0.95, 8.6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addM(parent, geos.cyl, jointMat, sx * 2.5, DECK_H - 2.3, sz * 3.1, 0.24, 3.2, 0.24, sz * 0.35, 0, -sx * 0.45);
      addM(parent, geos.cyl, jointMat, sx * 2.55, HIP_Y, sz * 3.1, 0.75, 1.15, 0.75, 0, 0, Math.PI * 0.5);
      addM(parent, geos.sph, mats.copper, sx * 2.95, HIP_Y, sz * 3.1, 0.68, 0.68, 0.68);
    }
  }
  addM(parent, geos.cyl, mats.copper, 0, HIP_Y - 0.6, 0, 1.15, 5.2, 1.15, Math.PI * 0.5, 0, 0);
}

function createSpiderIK(scene, assets, upperMat, accentMat) {
  const { geos, mats } = assets;
  const group = new THREE.Group();
  scene.add(group);

  const legDefs = [
    { dirX: -1, dirZ: -1, pair: 0 },
    { dirX:  1, dirZ: -1, pair: 1 },
    { dirX: -1, dirZ:  1, pair: 1 },
    { dirX:  1, dirZ:  1, pair: 0 }
  ];

  const legs = legDefs.map((def) => {
    const upper = new THREE.Group();
    addM(upper, geos.box, upperMat, 0, 0.5, 0, 0.68, 1.0, 0.68);
    addM(upper, geos.cyl, accentMat, 0, 0.5, 0.40, 0.15, 0.84, 0.15);

    const knee = new THREE.Group();
    addM(knee, geos.sph, accentMat, 0, 0, 0, 0.74, 0.74, 0.74);
    addM(knee, geos.cyl, mats.dark, 0, 0, 0, 0.42, 1.10, 0.42, 0, 0, Math.PI * 0.5);

    const lower = new THREE.Group();
    addM(lower, geos.cyl, mats.dark, 0, 0.5, 0, 0.32, 1.0, 0.32);
    addM(lower, geos.box, upperMat, 0, 0.62, 0, 0.54, 0.45, 0.54);

    const foot = new THREE.Group();
    addM(foot, geos.cyl, accentMat, 0, 0.22, 0, 1.12, 0.42, 1.12);
    addM(foot, geos.box, mats.dark, 0, 0.14, 0, 2.3, 0.26, 0.40);
    addM(foot, geos.box, mats.dark, 0, 0.14, 0, 0.40, 0.26, 2.3);

    group.add(upper, knee, lower, foot);
    return {
      def, upper, knee, lower, foot,
      hipLocal: new THREE.Vector3(def.dirX * 2.95, HIP_Y, def.dirZ * 3.1),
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

function solveCineIK(ik, root, dt, vx, vz, isCollapsed = false, onStep = null) {
  root.updateMatrixWorld(true);
  const mat = root.matrixWorld;
  const spd = Math.hypot(vx, vz);
  const rate = Math.min(3.8, Math.max(2.0, spd * 0.21));
  const stepDur = 1.0 / rate;
  const strideLead = spd > 0.2 ? Math.min(7.4, spd * stepDur * 0.62) : 0;

  const anyPair = [false, false];
  if (!isCollapsed) {
    for (const l of ik.legs) if (l.stepT < 1) anyPair[l.def.pair] = true;
  }

  for (const leg of ik.legs) {
    tmpHipW.copy(leg.hipLocal).applyMatrix4(mat);
    tmpIdealW.copy(leg.restLocal).applyMatrix4(mat);

    let landed = false;
    if (isCollapsed) {
      if (!leg.initialized) {
        leg.curFoot.set(tmpIdealW.x, getDesertHeight(tmpIdealW.x, tmpIdealW.z, CINE_SEED), tmpIdealW.z);
        leg.initialized = true;
      }
      leg.stepT = 1;
    } else {
      if (spd > 0.2) {
        tmpIdealW.x += (vx / spd) * strideLead;
        tmpIdealW.z += (vz / spd) * strideLead;
      }
      if (!leg.initialized) {
        tmpIdealW.y = getDesertHeight(tmpIdealW.x, tmpIdealW.z, CINE_SEED);
        leg.curFoot.copy(tmpIdealW);
        leg.initialized = true;
      } else if (leg.stepT >= 1) {
        const dist = Math.hypot(leg.curFoot.x - tmpIdealW.x, leg.curFoot.z - tmpIdealW.z);
        if ((!anyPair[1 - leg.def.pair] && dist > 3.6) || dist > 6.6) {
          tmpIdealW.y = getDesertHeight(tmpIdealW.x, tmpIdealW.z, CINE_SEED);
          leg.stepStart.copy(leg.curFoot);
          leg.stepEnd.copy(tmpIdealW);
          leg.stepT = 0;
          anyPair[leg.def.pair] = true;
        }
      } else {
        leg.stepT = Math.min(1, leg.stepT + dt * rate);
        const t = leg.stepT, sm = t * t * (3 - 2 * t);
        leg.curFoot.x = leg.stepStart.x + (leg.stepEnd.x - leg.stepStart.x) * sm;
        leg.curFoot.z = leg.stepStart.z + (leg.stepEnd.z - leg.stepStart.z) * sm;
        const gy = getDesertHeight(leg.curFoot.x, leg.curFoot.z, CINE_SEED);
        const by = leg.stepStart.y + (leg.stepEnd.y - leg.stepStart.y) * sm;
        leg.curFoot.y = Math.max(gy + 0.04, by + Math.sin(t * Math.PI) * 2.2);
        if (leg.stepT >= 1) {
          leg.curFoot.y = gy;
          landed = true;
        }
      }
    }

    tmpDiff.subVectors(leg.curFoot, tmpHipW);
    const hLen = Math.max(0.01, Math.hypot(tmpDiff.x, tmpDiff.z));
    const dy = tmpDiff.y;
    const dist = Math.max(2.0, Math.min(ik.L1 + ik.L2 - 0.08, Math.hypot(hLen, dy)));
    const alpha = Math.atan2(dy, hLen);
    const cosB = Math.max(-1, Math.min(1, (ik.L1 * ik.L1 + dist * dist - ik.L2 * ik.L2) / (2 * ik.L1 * dist)));
    const theta = alpha + Math.acos(cosB);

    tmpHoriz.set(tmpDiff.x / hLen, 0, tmpDiff.z / hLen);
    tmpKneeW.copy(tmpHipW).addScaledVector(tmpHoriz, ik.L1 * Math.cos(theta)).addScaledVector(UP_Y, ik.L1 * Math.sin(theta));

    orientSeg(leg.upper, tmpHipW, tmpKneeW);
    leg.knee.position.copy(tmpKneeW);
    orientSeg(leg.lower, tmpKneeW, leg.curFoot);
    leg.foot.position.copy(leg.curFoot);

    if (landed && onStep) onStep(leg.curFoot.x, leg.curFoot.y, leg.curFoot.z);
  }
}

function buildCinePlayer(assets, pose = "helm") {
  const { geos, mats } = assets;
  const g = new THREE.Group();
  // Legs
  addM(g, geos.box, mats.dark, -0.24, 0.45, 0, 0.25, 0.9, 0.25);
  addM(g, geos.box, mats.dark,  0.24, 0.45, 0, 0.25, 0.9, 0.25);
  // Torso & Duster Coat
  addM(g, geos.box, mats.shirt, 0, 1.38, 0, 0.68, 0.88, 0.42);
  addM(g, geos.box, mats.sleeve, -0.26, 1.25, 0, 0.24, 1.10, 0.46);
  addM(g, geos.box, mats.sleeve,  0.26, 1.25, 0, 0.24, 1.10, 0.46);
  // Head + Outlaw Hat
  addM(g, geos.box, mats.skin, 0, 2.06, 0, 0.48, 0.48, 0.48);
  addM(g, geos.cyl, mats.hat,  0, 2.34, 0, 0.64, 0.08, 0.64);
  addM(g, geos.cyl, mats.hat,  0, 2.52, 0, 0.35, 0.28, 0.35);
  // Arms raised forward to grip Helm or Bertha-X controls
  const armPitch = pose === "helm" ? 1.05 : 0.85;
  addM(g, geos.box, mats.sleeve, -0.44, 1.54, -0.24, 0.18, 0.56, 0.18, armPitch, 0.16, 0);
  addM(g, geos.box, mats.sleeve,  0.44, 1.54, -0.24, 0.18, 0.56, 0.18, armPitch, -0.16, 0);
  addM(g, geos.box, mats.skin,   -0.36, 1.46, -0.48, 0.14, 0.14, 0.14);
  addM(g, geos.box, mats.skin,    0.36, 1.46, -0.48, 0.14, 0.14, 0.14);
  return g;
}

// ==================== ACTOR 1: FLEEING STARTER WOODEN WALKER ====================
function buildStarterPlayerWalker(scene, assets) {
  const { geos, mats } = assets;
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  scene.add(root);

  buildUnderChassis(root, assets, mats.brass);
  const deck = new THREE.Group();
  deck.position.y = DECK_H;
  root.add(deck);

  const ts = 3.6;
  // Wooden Deck Panels (3 x 3)
  for (let gx = -1; gx <= 1; gx++) {
    for (let gz = -1; gz <= 1; gz++) {
      addM(deck, geos.box, mats.wood, gx * ts, -0.35, gz * ts, ts - 0.05, 0.68, ts - 0.05);
    }
  }
  // Wooden Side Fences & Rear Walls
  for (let gx = -1; gx <= 1; gx++) {
    addM(deck, geos.box, mats.wood, gx * ts, 1.5, 1.5 * ts, ts - 0.1, 3.0, 0.24);
  }
  for (const sx of [-1.5 * ts, 1.5 * ts]) {
    for (let gz = -1; gz <= 1; gz++) {
      addM(deck, geos.box, mats.woodD, sx, 0.55, gz * ts, 0.16, 1.05, ts - 0.1);
    }
  }
  // Front Wooden Windshield Frame + Glass
  addM(deck, geos.box, mats.wood,  0, 0.50, -1.48 * ts, ts * 2.9, 1.0, 0.24);
  addM(deck, geos.box, mats.glass, 0, 1.85, -1.48 * ts, ts * 2.6, 1.7, 0.06);
  addM(deck, geos.box, mats.woodD, 0, 2.85, -1.48 * ts, ts * 3.0, 0.26, 0.28);

  // Basic Steam Engine at Rear (Green Smoke)
  addM(deck, geos.box, mats.dark,      0, 0.28, 2.2, 2.3, 0.55, 2.5);
  addM(deck, geos.cyl, mats.iron,      0, 1.35, 2.2, 0.92, 2.25, 0.92, Math.PI * 0.5, 0, 0);
  addM(deck, geos.box, mats.fireGlow,  0, 1.15, 1.06, 0.9, 0.55, 0.12);
  addM(deck, geos.cyl, mats.dark,      0, 2.95, 2.5, 0.42, 2.6, 0.42);
  addM(deck, geos.cyl, mats.greenGlow, 0, 3.70, 2.5, 0.48, 0.28, 0.48);

  // Helm Pedestal & Spinning Wheel at Front
  addM(deck, geos.box, mats.woodD, 0, 0.11, -3.5, 1.12, 0.22, 0.96);
  addM(deck, geos.cyl, mats.wood,  0, 0.62, -3.6, 0.21, 0.92, 0.21);
  const wheel = new THREE.Group();
  wheel.position.set(0, 1.05, -3.32);
  addM(wheel, geos.tor, mats.wood,  0, 0, 0, 0.46, 0.46, 0.46);
  addM(wheel, geos.cyl, mats.brass, 0, 0, 0, 0.04, 1.1, 0.04);
  addM(wheel, geos.cyl, mats.brass, 0, 0, 0, 0.04, 1.1, 0.04, 0, 0, Math.PI * 0.5);
  deck.add(wheel);

  // Player Gripping the Helm!
  const driver = buildCinePlayer(assets, "helm");
  driver.position.set(0, 0, -2.55);
  deck.add(driver);

  // Rising Green Smoke Puffs
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.55 });
  const smokePuffs = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(geos.sph, smokeMat);
    deck.add(m);
    smokePuffs.push({ mesh: m, off: i / 8 });
  }

  const ik = createSpiderIK(scene, assets, mats.iron, mats.brass);
  return { root, ik, wheel, driver, smokeMat, smokePuffs, stackPos: new THREE.Vector3(0, 4.3, 2.5) };
}

// ==================== ACTOR 2: CHASING YELLOW/GOLDEN FORTRESS BOT ====================
function buildYellowBotWalker(scene, assets) {
  const { geos, mats } = assets;
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  scene.add(root);

  buildUnderChassis(root, assets, mats.botYellow);

  addM(root, geos.box, mats.steel,     0, DECK_H - 0.3, 0, 12.6, 0.85, 15.4);
  addM(root, geos.box, mats.botYellow, 0, DECK_H + 2.1, 0, 11.0, 4.2, 13.2);
  addM(root, geos.box, mats.dark,      0, DECK_H + 4.4, 0, 9.6, 0.75, 11.4);
  addM(root, geos.box, mats.botGlow,   0, DECK_H + 2.2, -6.68, 5.6, 0.62, 0.18);
  addM(root, geos.box, mats.botGlow,   0, DECK_H + 3.9, 0, 11.3, 0.24, 13.5);
  // Twin Top Bot Cannons
  for (const sx of [-2.7, 2.7]) {
    addM(root, geos.cyl, mats.dark, sx, DECK_H + 5.2, -2.5, 1.25, 1.25, 1.25);
    addM(root, geos.cyl, mats.dark, sx, DECK_H + 5.3, -4.8, 0.26, 3.9, 0.26, Math.PI * 0.5, 0, 0);
  }
  addM(root, geos.cyl, mats.dark,    0, DECK_H + 6.5, 3.6, 0.70, 3.9, 0.70);
  addM(root, geos.cyl, mats.botGlow, 0, DECK_H + 7.9, 3.6, 0.82, 0.42, 0.82);

  const smokeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.62 });
  const smokePuffs = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(geos.sph, smokeMat);
    root.add(m);
    smokePuffs.push({ mesh: m, off: i / 10 });
  }

  const ik = createSpiderIK(scene, assets, mats.botYellow, mats.botGlow);
  return { root, ik, smokeMat, smokePuffs, stackPos: new THREE.Vector3(0, DECK_H + 8.4, 3.6) };
}

// ==================== ACTOR 3: ENDGAME TANK-ARMORED SHOOTER WALKER (BERTHA-X) ====================
function buildTankBerthaShooterWalker(scene, assets) {
  const { geos, mats } = assets;
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  scene.add(root);

  buildUnderChassis(root, assets, mats.chromium);
  const deck = new THREE.Group();
  deck.position.y = DECK_H;
  root.add(deck);

  const ts = 3.6;
  // Heavy Tank Armor Deck (4 x 4 fortress footprint)
  for (let gx = -1.5; gx <= 1.5; gx += 1) {
    for (let gz = -1.5; gz <= 1.5; gz += 1) {
      addM(deck, geos.box, mats.tank, gx * ts, -0.35, gz * ts, ts - 0.04, 0.72, ts - 0.04);
    }
  }
  // Full Armored Tank Walls around Cabin + Armored Windshields at Bow
  const wallH = 3.3;
  const halfSpan = 2.0 * ts;
  addM(deck, geos.box, mats.tank, -halfSpan, wallH * 0.5, 0, 0.42, wallH, ts * 4.0);
  addM(deck, geos.box, mats.tank,  halfSpan, wallH * 0.5, 0, 0.42, wallH, ts * 4.0);
  addM(deck, geos.box, mats.tank, 0, wallH * 0.5,  halfSpan, ts * 4.0, wallH, 0.42);
  addM(deck, geos.box, mats.tank, 0, 0.75, -halfSpan, ts * 4.0, 1.5, 0.42);
  addM(deck, geos.box, mats.glass, 0, 2.2, -halfSpan, ts * 3.2, 1.4, 0.08);
  addM(deck, geos.box, mats.tankTrim, 0, 3.1, -halfSpan, ts * 4.05, 0.42, 0.50);
  // Corner Armor Pillars & Top Tank Armor Roof
  for (const sx of [-halfSpan, halfSpan]) {
    for (const sz of [-halfSpan, halfSpan]) {
      addM(deck, geos.box, mats.tankTrim, sx, wallH * 0.5, sz, 0.62, wallH + 0.25, 0.62);
    }
  }
  addM(deck, geos.box, mats.tank, 0, wallH + 0.24, 0, ts * 4.15, 0.44, ts * 4.15);
  addM(deck, geos.box, mats.tankTrim, 0, wallH + 0.50, -halfSpan + 0.2, ts * 4.1, 0.25, 0.25);
  addM(deck, geos.box, mats.tankTrim, 0, wallH + 0.50,  halfSpan - 0.2, ts * 4.1, 0.25, 0.25);

  const roofY = wallH + 0.46;

  // Mythic Red-Smoke Steam Engine Chimneys at Rear
  addM(deck, geos.cyl, mats.dark,       -2.8, roofY + 1.8, 4.6, 0.55, 3.6, 0.55);
  addM(deck, geos.cyl, mats.mythicGlow, -2.8, roofY + 3.0, 4.6, 0.66, 0.34, 0.66);
  addM(deck, geos.cyl, mats.dark,        2.8, roofY + 1.8, 4.6, 0.55, 3.6, 0.55);
  addM(deck, geos.cyl, mats.mythicGlow,  2.8, roofY + 3.0, 4.6, 0.66, 0.34, 0.66);

  // Side Autocannons Mounted on Tank Roof Flanks
  for (const sx of [-4.6, 4.6]) {
    addM(deck, geos.cyl, mats.tankTrim, sx, roofY + 0.4, -2.8, 0.85, 0.8, 0.85);
    addM(deck, geos.box, mats.tank,     sx, roofY + 0.9, -2.9, 1.1, 0.9, 1.3);
    addM(deck, geos.cyl, mats.steel,    sx, roofY + 1.0, -4.9, 0.14, 3.2, 0.14, Math.PI * 0.5, 0, 0);
    addM(deck, geos.cyl, mats.mythicGlow, sx, roofY + 1.0, -4.1, 0.19, 0.22, 0.19, Math.PI * 0.5, 0, 0);
  }

  // CENTERPIECE: BERTHA-X (420mm CHROMIUM SIEGE MORTAR) ON THE ROOF
  const berthaBase = new THREE.Group();
  berthaBase.position.set(0, roofY, -0.6);
  berthaBase.scale.setScalar(1.18);
  deck.add(berthaBase);

  addM(berthaBase, geos.cyl, mats.tankTrim,   0, 0.15, 0, 1.22, 0.30, 1.22);
  addM(berthaBase, geos.cyl, mats.berthaBody, 0, 0.42, 0, 0.94, 0.26, 0.94);
  addM(berthaBase, geos.tor, mats.chromium,   0, 0.30, 0, 1.06, 1.06, 1.06, Math.PI * 0.5, 0, 0);

  const berthaTurret = new THREE.Group();
  berthaTurret.position.set(0, 0.54, 0);
  berthaBase.add(berthaTurret);

  addM(berthaTurret, geos.box, mats.tankTrim,   0, 0.12, 0.08, 1.62, 0.24, 1.62);
  addM(berthaTurret, geos.box, mats.berthaBody, -0.64, 0.70, 0.10, 0.26, 0.92, 1.48);
  addM(berthaTurret, geos.box, mats.berthaBody,  0.64, 0.70, 0.10, 0.26, 0.92, 1.48);
  addM(berthaTurret, geos.box, mats.tankTrim,   -0.70, 0.76, -0.80, 0.54, 1.0, 0.15, -0.22, 0.14, 0);
  addM(berthaTurret, geos.box, mats.tankTrim,    0.70, 0.76, -0.80, 0.54, 1.0, 0.15, -0.22, -0.14, 0);
  addM(berthaTurret, geos.box, mats.chromium,   -0.71, 0.78, -0.89, 0.38, 0.13, 0.04, -0.22, 0.14, 0);
  addM(berthaTurret, geos.box, mats.chromium,    0.71, 0.78, -0.89, 0.38, 0.13, 0.04, -0.22, -0.14, 0);

  const berthaBarrel = new THREE.Group();
  berthaBarrel.position.set(0, 0.92, 0.04);
  berthaBarrel.rotation.x = 0.24;
  berthaTurret.add(berthaBarrel);

  addM(berthaBarrel, geos.box, mats.tankTrim,   0, 0, 0.52, 0.88, 0.80, 0.72);
  addM(berthaBarrel, geos.cyl, mats.chromium,   -0.36, -0.40, -0.34, 0.14, 1.28, 0.14, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.chromium,    0.36, -0.40, -0.34, 0.14, 1.28, 0.14, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.berthaBody,  0, 0, -0.34, 0.49, 1.02, 0.49, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.berthaBody,  0, 0, -1.24, 0.42, 0.78, 0.42, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.chromium,    0, 0, -0.64, 0.53, 0.20, 0.53, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.chromium,    0, 0, -1.52, 0.47, 0.18, 0.47, Math.PI * 0.5, 0, 0);
  addM(berthaBarrel, geos.cyl, mats.bore,        0, 0, -1.64, 0.33, 0.03, 0.33, Math.PI * 0.5, 0, 0);

  // Shooter Player Standing Behind the Bertha-X!
  const gunner = buildCinePlayer(assets, "gunner");
  gunner.position.set(0, roofY, 1.55);
  deck.add(gunner);

  // Mythic Red Smoke Puffs + Barrel Residual Smoke
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.56 });
  const smokePuffs = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(geos.sph, smokeMat);
    deck.add(m);
    smokePuffs.push({ mesh: m, off: i / 8, side: i % 2 === 0 ? -2.8 : 2.8 });
  }

  const muzzleSmokeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.46 });
  const muzzlePuffs = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(geos.sph, muzzleSmokeMat);
    m.visible = false;
    berthaBarrel.add(m);
    muzzlePuffs.push({ mesh: m, off: i / 6 });
  }

  const ik = createSpiderIK(scene, assets, mats.tank, mats.chromium);
  return {
    root, ik, berthaTurret, berthaBarrel, gunner,
    smokeMat, smokePuffs, muzzleSmokeMat, muzzlePuffs,
    roofY
  };
}
// ==================== DESERT TERRAIN & PROPS FOR CINEMATIC ====================
function buildCinematicDesert(scene, assets) {
  const { geos, mats } = assets;
  const size = 900;
  const tGeo = new THREE.PlaneGeometry(size, size, 120, 120);
  tGeo.rotateX(-Math.PI * 0.5);
  const pos = tGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color("#b88246");
  const cHi  = new THREE.Color("#e8c182");
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vz = pos.getZ(i);
    const h = getDesertHeight(vx, vz, CINE_SEED);
    pos.setY(i, h);
    cTmp.copy(cLow).lerp(cHi, Math.max(0, Math.min(1, (h + 8) / 18)));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }
  pos.needsUpdate = true;
  tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  tGeo.computeVertexNormals();

  const terrain = new THREE.Mesh(tGeo, mats.sand);
  scene.add(terrain);

  // Deterministic rocks & cacti framing the chase corridor without blocking paths
  let rng = 987654321;
  const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };

  for (let i = 0; i < 64; i++) {
    const x = (rand() - 0.5) * 440;
    const z = (rand() - 0.5) * 440;
    // Keep chase lane (x near 0) and shooter approach clear
    if (Math.abs(x) < 26 && z > -150 && z < 130) continue;
    if (Math.hypot(x - 68, z - 60) < 34) continue;

    const y = getDesertHeight(x, z, CINE_SEED);
    if (rand() < 0.62) {
      const sc = 3.2 + rand() * 7.5;
      addM(scene, geos.rock, mats.rock, x, y + sc * 0.35 - 0.5, z, sc * 1.15, sc * 0.78, sc, 0, rand() * Math.PI * 2, 0);
    } else {
      const h = 4.2 + rand() * 3.8;
      const cg = new THREE.Group();
      cg.position.set(x, y, z);
      cg.rotation.y = rand() * Math.PI * 2;
      addM(cg, geos.cyl, mats.cactus, 0, h * 0.5 - 0.3, 0, 0.55, h, 0.55);
      addM(cg, geos.cyl, mats.cactus, -0.95, h * 0.62, 0, 0.34, 1.6, 0.34, 0, 0, Math.PI * 0.5);
      addM(cg, geos.cyl, mats.cactus, -1.60, h * 0.78, 0, 0.34, 1.9, 0.34);
      addM(cg, geos.cyl, mats.cactus,  0.88, h * 0.48, 0, 0.32, 1.4, 0.32, 0, 0, Math.PI * 0.5);
      addM(cg, geos.cyl, mats.cactus,  1.45, h * 0.64, 0, 0.32, 1.7, 0.32);
      scene.add(cg);
    }
  }

  return tGeo;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / Math.max(0.0001, e1 - e0));
  return t * t * (3 - 2 * t);
}

// ==================== MAIN EXPORTED CINEMATIC PLAYER ====================
export function playLoginCinematic(onRevealHangar) {
  // Build isolated fullscreen DOM overlay (never touches Hangar or Expedition canvas!)
  const overlay = document.createElement("div");
  overlay.id = "odnrCinematicOverlay";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:150;background:#000;overflow:hidden;pointer-events:auto;";

  const cineCanvas = document.createElement("canvas");
  cineCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
  overlay.appendChild(cineCanvas);

  // Subtle top & bottom widescreen trailer bars
  const barTop = document.createElement("div");
  barTop.style.cssText = "position:absolute;top:0;left:0;right:0;height:7vh;background:#000;z-index:2;pointer-events:none;";
  const barBot = document.createElement("div");
  barBot.style.cssText = "position:absolute;bottom:0;left:0;right:0;height:7vh;background:#000;z-index:2;pointer-events:none;";
  overlay.appendChild(barTop);
  overlay.appendChild(barBot);

  // Gradual black fade curtain
  const curtain = document.createElement("div");
  curtain.style.cssText =
    "position:absolute;inset:0;background:#000;opacity:1;z-index:4;pointer-events:none;";
  overlay.appendChild(curtain);

  // Game title card (fades in over black, holds 1s, fades out)
  const titleWrap = document.createElement("div");
  titleWrap.style.cssText =
    "position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;justify-content:center;align-items:center;" +
    "opacity:0;pointer-events:none;text-align:center;padding:24px;";
  titleWrap.innerHTML =
    `<div style="font-size:clamp(2.1rem,5.8vw,4.6rem);font-weight:900;letter-spacing:0.18em;color:#facc15;` +
    `text-shadow:0 0 34px rgba(234,179,8,0.52),0 6px 22px #000;line-height:1.05;">OUTLAW DESERT</div>` +
    `<div style="margin-top:10px;font-size:clamp(0.95rem,2.1vw,1.55rem);font-weight:900;letter-spacing:0.46em;color:#e2e8f0;` +
    `text-shadow:0 0 18px rgba(212,220,230,0.42),0 3px 10px #000;">NO RETURN</div>`;
  overlay.appendChild(titleWrap);

  // Bottom-right corner hint: Hold [SPACE] for 5 seconds to skip
  const skipBox = document.createElement("div");
  skipBox.style.cssText =
    "position:absolute;bottom:20px;right:20px;z-index:6;width:236px;padding:8px 12px;border-radius:9px;" +
    "background:rgba(16,12,8,0.82);border:1px solid rgba(250,204,21,0.42);backdrop-filter:blur(6px);" +
    "pointer-events:none;";
  const skipLbl = document.createElement("div");
  skipLbl.style.cssText = "font-size:0.71rem;font-weight:800;color:#fef3c7;letter-spacing:0.4px;display:flex;justify-content:space-between;";
  skipLbl.innerHTML = `<span>Hold [SPACE] to skip</span><span id="cineSkipSec" style="color:#facc15;">2.0s</span>`;
  const skipTrack = document.createElement("div");
  skipTrack.style.cssText = "height:5px;margin-top:5px;border-radius:999px;background:rgba(255,255,255,0.16);overflow:hidden;";
  const skipFill = document.createElement("div");
  skipFill.style.cssText = "height:100%;width:0%;background:linear-gradient(90deg,#eab308,#4ade80);";
  skipTrack.appendChild(skipFill);
  skipBox.appendChild(skipLbl);
  skipBox.appendChild(skipTrack);
  overlay.appendChild(skipBox);

  document.body.appendChild(overlay);
  const skipSecEl = skipBox.querySelector("#cineSkipSec");

  // Three.js Renderer & Scene
  const renderer = new THREE.WebGLRenderer({ canvas: cineCanvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc99c63);
  scene.fog = new THREE.FogExp2(0xc99c63, 0.0024);

  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 1400);
  scene.add(new THREE.HemisphereLight(0xfff4da, 0x4f3b26, 1.38));
  const sun = new THREE.DirectionalLight(0xffe4b0, 1.45);
  sun.position.set(160, 230, 120);
  scene.add(sun);

  const assets = createSharedAssets();
  const terrainGeo = buildCinematicDesert(scene, assets);

  // Spawn 3 Actors
  const starter = buildStarterPlayerWalker(scene, assets);
  const bot     = buildYellowBotWalker(scene, assets);
  const shooter = buildTankBerthaShooterWalker(scene, assets);

  // Incoming 420mm Bertha-X Shell (hidden until fired at t = 7.4s)
  const shellGroup = new THREE.Group();
  addM(shellGroup, assets.geos.cyl,  assets.mats.berthaBody, 0,  0,    0, 0.36, 1.15, 0.36);
  addM(shellGroup, assets.geos.cone, assets.mats.chromium,   0,  0.84, 0, 0.37, 0.62, 0.37);
  addM(shellGroup, assets.geos.cyl,  assets.mats.trail,      0, -3.4,  0, 0.24, 5.8,  0.24);
  shellGroup.visible = false;
  scene.add(shellGroup);

  // Explosion bursts
  const bursts = [];
  function spawnCineBurst(pos, colHex, maxScale, lifeSec) {
    const mat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.92 });
    const m = new THREE.Mesh(assets.geos.sph, mat);
    m.position.copy(pos);
    scene.add(m);
    bursts.push({ mesh: m, mat, age: 0, maxScale, lifeSec });
  }

  // Actor Kinematic State
  const stPos = { x: 0, z: 46, vz: -18.5, yaw: 0 };
  const botPos = { x: 0, z: 86, vz: -16.8, yaw: 0, alive: true, collapseT: 0, deadX: 0, deadZ: 0 };
  const shPos = { x: 86, z: 32, vx: 0, vz: 0, yaw: 0 };

  const initBotHitZ = botPos.z + botPos.vz * 8.45; // approx z = -56
  shPos.yaw = Math.atan2(-(0 - shPos.x), -(initBotHitZ - shPos.z));

  const shellStart = new THREE.Vector3();
  const shellEnd   = new THREE.Vector3();
  const shellPos   = new THREE.Vector3();
  const shellPrev  = new THREE.Vector3();

  let shotFired = false;
  let botHitTriggered = false;
  let hangarRevealed = false;
  let finishing = false;
  let skipMode = false;
  let skipFadeT = 0;
  let spaceHeld = false;
  let skipHoldSec = 0;
  let rafId = 0;

  let t = 0;
  let lastMs = performance.now();
  let lastStepSfxMs = 0;

  try {
    SFX.unlock();
    SFX.updateWind(true, 0.15);
  } catch (e) {}

  function safePlaySfx(k, x = null, y = null, z = null) {
    try {
      if (x !== null) SFX.play3D(k, x, y, z);
      else SFX.play(k);
    } catch (e) {}
  }

  function onKeyDown(e) {
    if (e.code === "Space") {
      e.preventDefault();
      spaceHeld = true;
    }
  }
  function onKeyUp(e) {
    if (e.code === "Space") {
      e.preventDefault();
      spaceHeld = false;
    }
  }
  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("resize", onResize);

  function triggerRevealHangar() {
    if (hangarRevealed) return;
    hangarRevealed = true;
    try { SFX.updateWind(false, 0); } catch (e) {}
    // Hide cinematic 3D canvas & bars behind solid black curtain, then reveal Hangar underneath!
    cineCanvas.style.display = "none";
    barTop.style.display = "none";
    barBot.style.display = "none";
    skipBox.style.display = "none";
    titleWrap.style.opacity = "0";
    overlay.style.background = "transparent";
    overlay.style.pointerEvents = "none";
    if (typeof onRevealHangar === "function") {
      try { onRevealHangar(); } catch (err) { console.error("[ODNR] Cinematic reveal error:", err); }
    }
  }

  function cleanupAndEnd() {
    if (finishing) return;
    finishing = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("resize", onResize);

    if (!hangarRevealed) triggerRevealHangar();

    try {
      for (const b of bursts) { scene.remove(b.mesh); b.mat.dispose(); }
      starter.smokeMat.dispose();
      bot.smokeMat.dispose();
      shooter.smokeMat.dispose();
      shooter.muzzleSmokeMat.dispose();
      terrainGeo.dispose();
      assets.dispose();
      renderer.dispose();
    } catch (e) {}

    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function updateSmokePuffs(puffs, basePos, nowSec, height, drift) {
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      const cyc = (nowSec * 0.42 + p.off) % 1;
      const ox = p.side !== undefined ? p.side : basePos.x;
      p.mesh.position.set(
        ox + Math.sin(cyc * 6 + i) * (0.9 + cyc * drift),
        basePos.y + cyc * height,
        basePos.z + cyc * 2.2
      );
      p.mesh.scale.setScalar(0.6 + cyc * 2.3);
    }
  }

  function animate(nowMs) {
    if (finishing) return;
    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    // 1. Handle Hold [SPACE] for 5 seconds to skip
    if (!skipMode && !hangarRevealed) {
      if (spaceHeld) {
        skipHoldSec = Math.min(SKIP_HOLD_SEC, skipHoldSec + dt);
      } else {
        skipHoldSec = Math.max(0, skipHoldSec - dt * 2.5);
      }
      const pct = clamp01(skipHoldSec / SKIP_HOLD_SEC);
      skipFill.style.width = `${Math.round(pct * 100)}%`;
      if (skipSecEl) skipSecEl.textContent = `${Math.max(0, SKIP_HOLD_SEC - skipHoldSec).toFixed(1)}s`;
      if (skipHoldSec >= SKIP_HOLD_SEC) {
        skipMode = true;
        skipFadeT = 0;
        skipBox.style.display = "none";
      }
    }

    if (skipMode) {
      skipFadeT += dt;
      if (skipFadeT < 0.45) {
        curtain.style.opacity = String(Math.max(Number(curtain.style.opacity) || 0, skipFadeT / 0.45));
        titleWrap.style.opacity = String(Math.max(0, 1 - skipFadeT / 0.35));
      } else {
        triggerRevealHangar();
        const outT = clamp01((skipFadeT - 0.45) / 0.85);
        curtain.style.opacity = String(1 - outT);
        if (outT >= 1) cleanupAndEnd();
      }
      if (!hangarRevealed) renderer.render(scene, camera);
      return;
    }

    t += dt;

    // 2. Timeline Curtain, Title & Final Hangar Reveal
    // 0.0 -> 1.2s: fade in from black
    // 18.2 -> 20.4s: gradual fade to black while Tank Walker approaches fallen bot
    // 19.6 -> 21.2s: game title gradually appears
    // 21.2 -> 22.2s: title holds for 1 full second
    // 22.2 -> 23.4s: title gradually fades back into black
    // 23.4 -> 25.0s: reveal Hangar underneath and gradually brighten into menu/hangar!
    if (t >= 23.4) {
      triggerRevealHangar();
      const rev = smoothstep(23.4, 25.0, t);
      curtain.style.opacity = String(1 - rev);
      titleWrap.style.opacity = "0";
      if (t >= 25.1) cleanupAndEnd();
      return;
    }

    let curtainAlpha = 0;
    if (t < 1.2) {
      curtainAlpha = 1 - smoothstep(0.0, 1.2, t);
    } else if (t >= 18.2) {
      curtainAlpha = smoothstep(18.2, 20.4, t);
    }
    curtain.style.opacity = String(curtainAlpha);

    let titleAlpha = 0;
    if (t >= 19.6 && t < 21.2) {
      titleAlpha = smoothstep(19.6, 21.2, t);
    } else if (t >= 21.2 && t <= 22.2) {
      titleAlpha = 1;
    } else if (t > 22.2 && t < 23.4) {
      titleAlpha = 1 - smoothstep(22.2, 23.4, t);
    }
    titleWrap.style.opacity = String(titleAlpha);

    // 3. Step Actors
    const onStepSfx = (fx, fy, fz) => {
      if ((nowMs - lastStepSfxMs) > 220 && t < 20.0) {
        lastStepSfxMs = nowMs;
        safePlaySfx("pata_ext", fx, fy, fz);
      }
    };

    // Starter Walker flees continuously along -Z (accelerates away after bot is hit!)
    const starterSpd = t > 8.5 ? 23.0 : 18.5;
    stPos.vz = -starterSpd;
    stPos.z += stPos.vz * dt;
    stPos.x = Math.sin(t * 0.65) * 2.4;
    const stY = getDesertHeight(stPos.x, stPos.z, CINE_SEED);
    starter.root.position.set(stPos.x, stY, stPos.z);
    starter.root.rotation.set(0, -Math.cos(t * 0.65) * 0.07, 0);
    starter.wheel.rotation.z = Math.sin(t * 3.8) * 0.75;
    solveCineIK(starter.ik, starter.root, dt, 0, stPos.vz, false, t < 11.5 ? onStepSfx : null);
    updateSmokePuffs(starter.smokePuffs, starter.stackPos, t, 14, 2.2);

    // Yellow Fortress Bot chases until t = 8.45s, then collapses violently
    if (botPos.alive) {
      botPos.z += botPos.vz * dt;
      botPos.x = Math.sin(t * 0.45) * 1.4;
      const by = getDesertHeight(botPos.x, botPos.z, CINE_SEED);
      bot.root.position.set(botPos.x, by, botPos.z);
      bot.root.rotation.set(0, 0, 0);
      solveCineIK(bot.ik, bot.root, dt, 0, botPos.vz, false, onStepSfx);
      updateSmokePuffs(bot.smokePuffs, bot.stackPos, t, 19, 3.0);
    } else {
      botPos.collapseT = Math.min(1, botPos.collapseT + dt * 0.92);
      const drop = botPos.collapseT * botPos.collapseT;
      const by = getDesertHeight(botPos.deadX, botPos.deadZ, CINE_SEED);
      bot.root.position.set(botPos.deadX, by - drop * (DECK_H * 0.66), botPos.deadZ);
      bot.root.rotation.set(0.24 * drop, 0.14 * drop, -0.44 * drop);
      solveCineIK(bot.ik, bot.root, dt, 0, 0, true);
      bot.smokeMat.color.set("#18181b");
      updateSmokePuffs(bot.smokePuffs, bot.stackPos, t * 0.65, 16, 2.8);
    }

    // Mystery Bertha-X 420mm Shot (t = 7.40s -> impact at t = 8.45s)
    if (t >= 7.40 && !shotFired) {
      shotFired = true;
      const shY = getDesertHeight(shPos.x, shPos.z, CINE_SEED);
      shellStart.set(shPos.x, shY + DECK_H + shooter.roofY + 2.8, shPos.z);
      const impactZ = botPos.z + botPos.vz * (8.45 - t);
      const impactY = getDesertHeight(botPos.x, impactZ, CINE_SEED) + DECK_H + 2.2;
      shellEnd.set(botPos.x, impactY, impactZ);
      shellPos.copy(shellStart);
      shellPrev.copy(shellStart);
      shellGroup.visible = true;
      safePlaySfx("bertha_fire", shellStart.x, shellStart.y, shellStart.z);
    }

    if (shotFired && !botHitTriggered) {
      const flight = clamp01((t - 7.40) / 1.05);
      shellPrev.copy(shellPos);
      shellPos.lerpVectors(shellStart, shellEnd, flight);
      shellPos.y += Math.sin(flight * Math.PI) * 28.0; // high mortar arc from off-screen!
      shellGroup.position.copy(shellPos);
      tmpDir.subVectors(shellPos, shellPrev);
      if (tmpDir.lengthSq() > 0.0001) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        shellGroup.quaternion.copy(tmpQuat);
      }

      if (flight >= 1) {
        botHitTriggered = true;
        shellGroup.visible = false;
        botPos.alive = false;
        botPos.deadX = botPos.x;
        botPos.deadZ = botPos.z;
        spawnCineBurst(shellEnd, 0xe2e8f0, 17.5, 0.72);
        spawnCineBurst(shellEnd, 0xf97316, 13.0, 0.58);
        spawnCineBurst(shellEnd, 0xfacc15, 9.0,  0.42);
        safePlaySfx("bertha_blast", shellEnd.x, shellEnd.y, shellEnd.z);
        safePlaySfx("destroyed", shellEnd.x, shellEnd.y, shellEnd.z);
      }
    }

    // Tank-Armored Shooter Walker: waits on ridge until reveal, then marches toward the fallen bot!
    const targetX = botPos.alive ? botPos.x : botPos.deadX;
    const targetZ = botPos.alive ? (botPos.z - 25) : botPos.deadZ;
    const toDx = targetX - shPos.x;
    const toDz = targetZ - shPos.z;
    const toDist = Math.hypot(toDx, toDz) || 1;
    shPos.yaw = Math.atan2(-toDx, -toDz);

    if (t >= 15.2 && toDist > 26) {
      const marchSpd = 12.5 * smoothstep(15.2, 16.4, t);
      shPos.vx = (toDx / toDist) * marchSpd;
      shPos.vz = (toDz / toDist) * marchSpd;
      shPos.x += shPos.vx * dt;
      shPos.z += shPos.vz * dt;
    } else {
      shPos.vx = 0;
      shPos.vz = 0;
    }

    const shY = getDesertHeight(shPos.x, shPos.z, CINE_SEED);
    shooter.root.position.set(shPos.x, shY, shPos.z);
    shooter.root.rotation.set(0, shPos.yaw, 0);
    // Subtle recoil kick right after firing, plus residual barrel smoke on reveal!
    const recoil = shotFired ? Math.max(0, 1 - (t - 7.40) * 1.6) : 0;
    shooter.berthaBarrel.position.z = 0.04 + recoil * 0.45;
    solveCineIK(shooter.ik, shooter.root, dt, shPos.vx, shPos.vz, false, t >= 15.0 ? onStepSfx : null);
    updateSmokePuffs(shooter.smokePuffs, new THREE.Vector3(0, shooter.roofY + 3.6, 4.6), t, 17, 2.5);

    if (shotFired && t < 19.5) {
      for (let i = 0; i < shooter.muzzlePuffs.length; i++) {
        const mp = shooter.muzzlePuffs[i];
        mp.mesh.visible = true;
        const cyc = (t * 0.55 + mp.off) % 1;
        mp.mesh.position.set(Math.sin(cyc * 5 + i) * 0.3, cyc * 2.2, -1.65 - cyc * 1.4);
        mp.mesh.scale.setScalar(0.28 + cyc * 0.85);
      }
    }

    // Step Explosions
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.age += dt;
      const u = b.age / b.lifeSec;
      if (u >= 1) {
        scene.remove(b.mesh);
        b.mat.dispose();
        bursts.splice(i, 1);
      } else {
        b.mesh.scale.setScalar(0.8 + u * b.maxScale);
        b.mat.opacity = (1 - u) * 0.92;
      }
    }

    // 4. Multi-Angle Trailer Camera Choreography
    const shake = (botHitTriggered && t < 9.5) ? (1 - clamp01((t - 8.45) / 1.05)) * 1.4 : 0;
    const shOffX = shake ? (Math.random() - 0.5) * shake : 0;
    const shOffY = shake ? (Math.random() - 0.5) * shake : 0;

    if (t < 3.4) {
      // ANGLE 1: Low dramatic side-tracking shot of Starter Walker fleeing Yellow Bot
      const u = t / 3.4;
      const midZ = (stPos.z + botPos.z) * 0.5;
      const cx = -34 + u * 6;
      const cz = midZ - 12 + u * 16;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 11.5;
      camera.position.set(cx, cy, cz);
      tmpLook.set(0, DECK_H + 2.5, midZ - 4);
    } else if (t < 6.2) {
      // ANGLE 2: Close-up on fleeing Starter Walker deck (Player at Helm + Yellow Bot looming behind!)
      const u = (t - 3.4) / 2.8;
      const cx = stPos.x + 8.8 - u * 3.0;
      const cz = stPos.z - 10.5 + u * 1.4;
      const cy = stY + DECK_H + 4.4 - u * 0.6;
      camera.position.set(cx, cy, cz);
      tmpLook.set(stPos.x, stY + DECK_H + 2.2, stPos.z + 10);
    } else if (t < 11.2) {
      // ANGLE 3: Front-left chase angle -> Yellow Bot gets struck by mystery shot & collapses while Starter escapes!
      const u = (t - 6.2) / 5.0;
      const focusZ = botPos.alive ? botPos.z : botPos.deadZ;
      const cx = -28 - u * 6;
      const cz = focusZ - 32 + u * 10;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 13.5 + u * 2.5;
      camera.position.set(cx + shOffX, cy + shOffY, cz);
      const lookZ = t < 9.2 ? focusZ - 8 : focusZ - 2;
      tmpLook.set(0, getDesertHeight(0, focusZ, CINE_SEED) + DECK_H + 1.5, lookZ);
    } else if (t < 15.8) {
      // ANGLE 4: Smooth camera pan from the fallen smoking Yellow Bot -> REVEALS Tank-Armored Bertha-X Shooter!
      const u = smoothstep(11.2, 15.8, t);
      const bx = botPos.deadX, bz = botPos.deadZ;
      const by = getDesertHeight(bx, bz, CINE_SEED);

      const startCamX = bx - 24, startCamZ = bz - 16, startCamY = by + 13.5;
      const endCamX   = shPos.x - 24, endCamZ = shPos.z - 22, endCamY = shY + DECK_H + 9.5;
      camera.position.set(
        startCamX + (endCamX - startCamX) * u,
        startCamY + (endCamY - startCamY) * u,
        startCamZ + (endCamZ - startCamZ) * u
      );

      const startLookX = bx, startLookY = by + 4.5, startLookZ = bz - 18; // watching Starter exit
      const endLookX   = shPos.x, endLookY = shY + DECK_H + 4.2, endLookZ = shPos.z; // locking onto Bertha-X Tank Walker
      tmpLook.set(
        startLookX + (endLookX - startLookX) * u,
        startLookY + (endLookY - startLookY) * u,
        startLookZ + (endLookZ - startLookZ) * u
      );
    } else {
      // ANGLE 5: Heroic low-angle tracking shot as the Tank-Armored Shooter marches toward the fallen Bot (fading to dark)
      const u = smoothstep(15.8, 20.6, t);
      const bx = botPos.deadX, bz = botPos.deadZ;
      const midX = shPos.x * 0.65 + bx * 0.35;
      const midZ = shPos.z * 0.65 + bz * 0.35;
      const cx = shPos.x - 24 - u * 10;
      const cz = shPos.z - 26 + u * 8;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 9.0 + u * 4.5;
      camera.position.set(cx, cy, cz);
      tmpLook.set(midX, shY + DECK_H + 3.2, midZ);
    }

    camera.lookAt(tmpLook);
    try {
      const fwd = tmpDir.subVectors(tmpLook, camera.position).normalize();
      SFX.updateListener(camera.position.x, camera.position.y, camera.position.z, fwd.x, fwd.y, fwd.z);
    } catch (e) {}

    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(animate);
}
