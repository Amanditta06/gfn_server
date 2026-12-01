// =========================================================================
// fskies/clientWorld.js — Frontierless Skies 3D Planetary Engine (Three.js)
// Deformable Terrain • Procedural Flora/Fauna • Ship Reconstruction • Storms
// =========================================================================

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js";
import {
  FSKIES_CONFIG,
  getEffectivePlanetHeight
} from "./universeGen.js";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const UNIT_SPH = new THREE.SphereGeometry(1, 10, 8);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 6);
const UNIT_ROCK = new THREE.DodecahedronGeometry(1, 0);

function addMesh(parent, geo, colOrMat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const mat = typeof colOrMat === "string" || typeof colOrMat === "number"
    ? new THREE.MeshLambertMaterial({ color: colOrMat })
    : colOrMat;
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function makeLabelSprite(text, borderCol = "#38bdf8") {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 56;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(7, 13, 24, 0.85)";
  g.fillRect(4, 4, 248, 48);
  g.strokeStyle = borderCol;
  g.lineWidth = 4;
  g.strokeRect(4, 4, 248, 48);
  g.fillStyle = "#f8fafc";
  g.font = "bold 20px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(7.5, 1.7, 1);
  return sp;
}

// ==================== GENDERLESS ASTRONAUT RIG ====================
export function buildAstronautParts(container, suit) {
  while (container.children.length > 0) container.remove(container.children[0]);

  const sCol = suit?.suitColor || "#e2e8f0";
  const vCol = suit?.visorColor || "#0ea5e9";
  const aCol = suit?.accentColor || "#f59e0b";
  const style = suit?.suitStyle || "standard";
  const helm = suit?.helmet || "dome";

  const suitMat = new THREE.MeshLambertMaterial({ color: sCol });
  const darkMat = new THREE.MeshLambertMaterial({ color: "#1e293b" });
  const accentMat = new THREE.MeshLambertMaterial({ color: aCol });
  const visorMat = new THREE.MeshPhongMaterial({ color: vCol, emissive: vCol, emissiveIntensity: 0.25, shininess: 90 });

  // Legs
  const legL = new THREE.Group(); legL.position.set(0, 1.85, -0.45);
  addMesh(legL, UNIT_BOX, suitMat, 0, -0.8, 0, 0.72, 1.5, 0.68);
  addMesh(legL, UNIT_BOX, darkMat, 0.08, -1.65, 0, 0.92, 0.45, 0.75);

  const legR = new THREE.Group(); legR.position.set(0, 1.85, 0.45);
  addMesh(legR, UNIT_BOX, suitMat, 0, -0.8, 0, 0.72, 1.5, 0.68);
  addMesh(legR, UNIT_BOX, darkMat, 0.08, -1.65, 0, 0.92, 0.45, 0.75);
  container.add(legL, legR);

  // Torso + Life Support Jetpack
  const bulk = style === "armored" ? 1.16 : style === "scout" ? 0.92 : 1.0;
  addMesh(container, UNIT_BOX, suitMat, 0, 2.95, 0, 1.25 * bulk, 2.0, 1.9 * bulk);
  addMesh(container, UNIT_BOX, accentMat, 0.65 * bulk, 3.1, 0, 0.14, 0.65, 1.25 * bulk);
  addMesh(container, UNIT_BOX, darkMat, -0.88 * bulk, 3.05, 0, 0.72, 1.65, 1.45);
  addMesh(container, UNIT_CYL, accentMat, -1.15 * bulk, 2.35, -0.42, 0.22, 0.55, 0.22);
  addMesh(container, UNIT_CYL, accentMat, -1.15 * bulk, 2.35, 0.42, 0.22, 0.55, 0.22);

  // Arms + Multi-tool in Right Hand
  const armL = new THREE.Group(); armL.position.set(0, 3.7, -1.25 * bulk);
  addMesh(armL, UNIT_BOX, suitMat, 0, -0.65, 0, 0.62, 1.45, 0.62);
  addMesh(armL, UNIT_BOX, darkMat, 0, -1.45, 0, 0.56, 0.42, 0.56);

  const armR = new THREE.Group(); armR.position.set(0, 3.7, 1.25 * bulk);
  addMesh(armR, UNIT_BOX, suitMat, 0, -0.65, 0, 0.62, 1.45, 0.62);
  addMesh(armR, UNIT_BOX, darkMat, 0, -1.45, 0, 0.56, 0.42, 0.56);

  const multiTool = new THREE.Group();
  multiTool.position.set(0.45, -1.35, 0);
  addMesh(multiTool, UNIT_BOX, darkMat, 0.45, 0, 0, 1.25, 0.42, 0.36);
  const muzzle = addMesh(multiTool, UNIT_BOX, "#38bdf8", 1.15, 0.05, 0, 0.32, 0.28, 0.28);
  armR.add(multiTool);
  container.add(armL, armR);

  // Helmet Variants
  const head = new THREE.Group(); head.position.set(0, 4.7, 0);
  if (helm === "dome") {
    addMesh(head, UNIT_SPH, suitMat, 0, 0, 0, 0.92, 0.92, 0.92);
    addMesh(head, UNIT_SPH, visorMat, 0.35, 0.04, 0, 0.70, 0.62, 0.72);
  } else if (helm === "tactical") {
    addMesh(head, UNIT_BOX, suitMat, 0, 0, 0, 1.55, 1.55, 1.55);
    addMesh(head, UNIT_BOX, visorMat, 0.76, 0.1, 0, 0.22, 0.62, 1.32);
    addMesh(head, UNIT_BOX, accentMat, 0, 0.82, 0, 1.3, 0.2, 0.45);
  } else if (helm === "explorer") {
    addMesh(head, UNIT_SPH, suitMat, 0, 0, 0, 0.98, 0.88, 1.02);
    addMesh(head, UNIT_CYL, visorMat, 0.42, 0.05, 0, 0.65, 0.65, 0.65, 0, 0, Math.PI * 0.5);
  } else {
    addMesh(head, UNIT_BOX, suitMat, 0, 0, 0, 1.68, 1.62, 1.68);
    addMesh(head, UNIT_BOX, visorMat, 0.82, 0.05, 0, 0.20, 0.48, 1.28);
    addMesh(head, UNIT_BOX, "#facc15", 0.7, 0.68, 0, 0.45, 0.22, 0.65);
  }
  container.add(head);

  return { legL, legR, armL, armR, muzzle };
}

// ==================== PROCEDURAL FAUNA MESH BUILDER ====================
function buildCreatureMesh(species, creatureId) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const sc = species.scale || 1.0;
  const pMat = new THREE.MeshLambertMaterial({ color: species.colorPrimary });
  const aMat = new THREE.MeshLambertMaterial({ color: species.colorAccent });
  const eyeMat = new THREE.MeshBasicMaterial({ color: species.hostile ? 0xef4444 : 0x0f172a });

  if (species.bodyShape === "floater") {
    addMesh(body, UNIT_SPH, pMat, 0, 3.0 * sc, 0, 1.4 * sc, 1.0 * sc, 1.4 * sc);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      addMesh(body, UNIT_CYL, aMat, Math.cos(ang) * 0.8 * sc, 1.6 * sc, Math.sin(ang) * 0.8 * sc, 0.16 * sc, 1.6 * sc, 0.16 * sc);
    }
    addMesh(body, UNIT_SPH, eyeMat, 1.15 * sc, 3.2 * sc, -0.4 * sc, 0.2 * sc, 0.2 * sc, 0.2 * sc);
    addMesh(body, UNIT_SPH, eyeMat, 1.15 * sc, 3.2 * sc, 0.4 * sc, 0.2 * sc, 0.2 * sc, 0.2 * sc);
  } else if (species.bodyShape === "biped" || species.bodyShape === "hopper") {
    addMesh(body, UNIT_BOX, pMat, 0, 2.3 * sc, 0, 1.5 * sc, 1.7 * sc, 1.25 * sc);
    addMesh(body, UNIT_BOX, aMat, 0.7 * sc, 3.3 * sc, 0, 1.0 * sc, 0.9 * sc, 0.95 * sc);
    addMesh(body, UNIT_BOX, pMat, -0.1 * sc, 0.9 * sc, -0.45 * sc, 0.42 * sc, 1.6 * sc, 0.42 * sc);
    addMesh(body, UNIT_BOX, pMat, -0.1 * sc, 0.9 * sc, 0.45 * sc, 0.42 * sc, 1.6 * sc, 0.42 * sc);
    addMesh(body, UNIT_SPH, eyeMat, 1.2 * sc, 3.45 * sc, -0.3 * sc, 0.16 * sc, 0.16 * sc, 0.16 * sc);
    addMesh(body, UNIT_SPH, eyeMat, 1.2 * sc, 3.45 * sc, 0.3 * sc, 0.16 * sc, 0.16 * sc, 0.16 * sc);
  } else {
    // Quadruped
    addMesh(body, UNIT_BOX, pMat, 0, 1.8 * sc, 0, 2.6 * sc, 1.25 * sc, 1.45 * sc);
    addMesh(body, UNIT_BOX, aMat, 1.55 * sc, 2.45 * sc, 0, 1.05 * sc, 0.95 * sc, 0.95 * sc);
    for (const [lx, lz] of [[-0.9, -0.5], [0.9, -0.5], [-0.9, 0.5], [0.9, 0.5]]) {
      addMesh(body, UNIT_BOX, pMat, lx * sc, 0.75 * sc, lz * sc, 0.38 * sc, 1.45 * sc, 0.38 * sc);
    }
    addMesh(body, UNIT_SPH, eyeMat, 2.08 * sc, 2.62 * sc, -0.32 * sc, 0.16 * sc, 0.16 * sc, 0.16 * sc);
    addMesh(body, UNIT_SPH, eyeMat, 2.08 * sc, 2.62 * sc, 0.32 * sc, 0.16 * sc, 0.16 * sc, 0.16 * sc);
  }

  if (species.hasHorns) {
    addMesh(body, UNIT_CONE, aMat, 1.3 * sc, 3.55 * sc, -0.38 * sc, 0.2 * sc, 0.85 * sc, 0.2 * sc, -0.25, 0, -0.2);
    addMesh(body, UNIT_CONE, aMat, 1.3 * sc, 3.55 * sc, 0.38 * sc, 0.2 * sc, 0.85 * sc, 0.2 * sc, 0.25, 0, -0.2);
  }
  if (species.hasTail) {
    addMesh(body, UNIT_BOX, aMat, -1.75 * sc, 2.0 * sc, 0, 1.35 * sc, 0.32 * sc, 0.32 * sc, 0, 0, 0.25);
  }

  body.traverse((obj) => {
    if (obj.isMesh) obj.userData.creatureId = creatureId;
  });

  const lbl = makeLabelSprite(species.name, species.hostile ? "#ef4444" : "#4ade80");
  lbl.position.set(0, 4.9 * sc, 0);
  root.add(lbl);

  return { root, body, lbl, isFloater: species.bodyShape === "floater" };
}

// ==================== MAIN 3D WORLD CONTROLLER ====================
export function createWorld3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x67b7f7);
  scene.fog = new THREE.FogExp2(0x88c9f9, 0.0032);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.6, 900);

  const hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x26382b, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5dc, 1.15);
  sunLight.position.set(160, 260, 110);
  scene.add(sunLight);

  // Subtle starfield visible at night & on airless moons
  const starPos = [];
  for (let i = 0; i < 650; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.92 + 0.05);
    const r = 480;
    starPos.push(
      Math.sin(phi) * Math.cos(theta) * r,
      Math.cos(phi) * r,
      Math.sin(phi) * Math.sin(theta) * r
    );
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.8, transparent: true, opacity: 0.35, fog: false });
  const starField = new THREE.Points(starGeo, starMat);
  scene.add(starField);

  // World Groups
  let terrainMesh = null;
  let terrainGeo = null;
  const nodesPickGroup = new THREE.Group();
  const creaturesPickGroup = new THREE.Group();
  const peersGroup = new THREE.Group();
  const shipGroup = new THREE.Group();
  const fxGroup = new THREE.Group();
  scene.add(nodesPickGroup, creaturesPickGroup, peersGroup, shipGroup, fxGroup);

  // Local astronaut
  const localRig = { root: new THREE.Group(), body: new THREE.Group(), parts: null, suitSig: "" };
  localRig.root.add(localRig.body);
  scene.add(localRig.root);

  // Terrain cursor ring when digging/raising
  const cursorRing = new THREE.Mesh(
    new THREE.RingGeometry(4.2, 5.2, 24),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false })
  );
  cursorRing.rotation.x = -Math.PI * 0.5;
  cursorRing.visible = false;
  scene.add(cursorRing);

  // Storm particles around player
  const stormCount = 320;
  const stormPositions = new Float32Array(stormCount * 3);
  for (let i = 0; i < stormCount; i++) {
    stormPositions[i * 3] = (Math.random() - 0.5) * 90;
    stormPositions[i * 3 + 1] = Math.random() * 42;
    stormPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  const stormGeo = new THREE.BufferGeometry();
  stormGeo.setAttribute("position", new THREE.BufferAttribute(stormPositions, 3));
  const stormMat = new THREE.PointsMaterial({ color: 0xf97316, size: 0.9, transparent: true, opacity: 0.72 });
  const stormPoints = new THREE.Points(stormGeo, stormMat);
  stormPoints.visible = false;
  scene.add(stormPoints);

  // Crashed Starship 'Aether-9' visual parts & smoke
  const shipVisuals = { smokePuffs: [] };
  function buildStarship(repairs) {
    while (shipGroup.children.length > 0) shipGroup.remove(shipGroup.children[0]);
    shipVisuals.smokePuffs = [];

    const r = repairs || { thrusters: false, hull: false, pulse: false, hyperdrive: false };
    const shipBody = new THREE.Group();
    const y0 = currentPlanet ? getEffectivePlanetHeight(currentPlanet, terrainDeltas, 0, 0) : 0;
    shipGroup.position.set(0, y0, 0);

    // Tilts slightly while damaged, levels out once Hull is repaired!
    shipBody.rotation.z = r.hull ? 0 : 0.14;
    shipBody.rotation.x = r.hull ? 0 : -0.07;

    const hullMat = new THREE.MeshLambertMaterial({ color: r.hull ? "#e2e8f0" : "#7c8594" });
    const trimMat = new THREE.MeshLambertMaterial({ color: "#0284c7" });
    const darkMat = new THREE.MeshLambertMaterial({ color: "#1e293b" });

    // Fuselage & Nose
    addMesh(shipBody, UNIT_BOX, hullMat, 0, 3.2, 0, 7.2, 3.6, 15.5);
    addMesh(shipBody, UNIT_CONE, trimMat, 0, 3.1, -10.5, 3.8, 6.2, 3.8, -Math.PI * 0.5, 0, 0);

    // Cockpit Canopy (broken frame until Hull is repaired!)
    const glassMat = new THREE.MeshPhongMaterial({
      color: r.hull ? "#38bdf8" : "#334155",
      transparent: true,
      opacity: r.hull ? 0.72 : 0.25,
      shininess: 100
    });
    addMesh(shipBody, UNIT_BOX, glassMat, 0, 5.2, -3.2, 4.8, 1.9, 5.8);

    // Swept Wings
    addMesh(shipBody, UNIT_BOX, hullMat, -8.5, 2.7, 1.5, 11.5, 0.9, 6.2, 0, 0.22, -0.08);
    addMesh(shipBody, UNIT_BOX, hullMat, 8.5, 2.7, 1.5, 11.5, 0.9, 6.2, 0, -0.22, 0.08);
    addMesh(shipBody, UNIT_BOX, trimMat, -13.5, 3.5, 2.5, 1.1, 3.0, 4.2);
    addMesh(shipBody, UNIT_BOX, trimMat, 13.5, 3.5, 2.5, 1.1, 3.0, 4.2);

    // Pulse Coils on wings
    const pulseCol = r.pulse ? "#38bdf8" : "#334155";
    const pulseMat = new THREE.MeshLambertMaterial({ color: pulseCol, emissive: r.pulse ? "#0ea5e9" : "#000000" });
    addMesh(shipBody, UNIT_CYL, pulseMat, -6.5, 3.4, 1.2, 0.85, 5.2, 0.85, Math.PI * 0.5, 0, 0);
    addMesh(shipBody, UNIT_CYL, pulseMat, 6.5, 3.4, 1.2, 0.85, 5.2, 0.85, Math.PI * 0.5, 0, 0);

    // Rear Launch Thrusters
    const thrCol = r.thrusters ? "#38bdf8" : "#27272a";
    const thrMat = new THREE.MeshBasicMaterial({ color: thrCol });
    for (const tx of [-2.1, 2.1]) {
      addMesh(shipBody, UNIT_CYL, darkMat, tx, 3.1, 8.3, 1.35, 2.2, 1.35, Math.PI * 0.5, 0, 0);
      addMesh(shipBody, UNIT_CYL, thrMat, tx, 3.1, 9.45, 0.95, 0.4, 0.95, Math.PI * 0.5, 0, 0);
    }

    // Dorsal Hyperdrive Core Ring
    const hypCol = r.hyperdrive ? "#a855f7" : "#334155";
    const hypMat = new THREE.MeshLambertMaterial({ color: hypCol, emissive: r.hyperdrive ? "#9333ea" : "#000000" });
    addMesh(shipBody, UNIT_CYL, hypMat, 0, 5.6, 3.8, 1.9, 1.1, 1.9);

    // Landing struts
    for (const [lx, lz] of [[-4.5, -3], [4.5, -3], [-5.2, 5.5], [5.2, 5.5]]) {
      addMesh(shipBody, UNIT_BOX, darkMat, lx, 1.0, lz, 0.7, 2.4, 0.7);
    }

    shipBody.traverse((o) => { if (o.isMesh) o.userData.isShip = true; });
    shipGroup.add(shipBody);

    const shipLabel = makeLabelSprite(
      (r.thrusters && r.hull && r.pulse) ? "🚀 AETHER-9 READY [E]" : "🔧 CRASHED SHIP 'AETHER-9' [E]",
      (r.thrusters && r.hull && r.pulse) ? "#4ade80" : "#f59e0b"
    );
    shipLabel.position.set(0, 11.2, 0);
    shipLabel.scale.set(13, 2.8, 1);
    shipGroup.add(shipLabel);

    // Rising smoke while thrusters or hull are still damaged!
    if (!r.thrusters || !r.hull) {
      for (let i = 0; i < 8; i++) {
        const puff = new THREE.Mesh(
          UNIT_SPH,
          new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 })
        );
        const s = 1.2 + Math.random() * 1.4;
        puff.scale.set(s, s, s);
        puff.position.set((Math.random() - 0.5) * 4, 4 + i * 2.2, (Math.random() - 0.5) * 5);
        shipGroup.add(puff);
        shipVisuals.smokePuffs.push({ mesh: puff, phase: i * 0.9 });
      }
    }
  }

  let currentPlanet = null;
  let terrainDeltas = {};
  let stormActive = false;
  const nodeMeshes = new Map();
  const creatureVisuals = new Map();
  const peerVisuals = new Map();
  const activeBeams = [];

  // ==================== BUILD & PATCH DEFORMABLE TERRAIN ====================
  const colA = new THREE.Color();
  const colB = new THREE.Color();
  const colDug = new THREE.Color("#6b533b");
  const colTmp = new THREE.Color();

  function updateTerrainGeometry() {
    if (!terrainGeo || !currentPlanet) return;
    const pos = terrainGeo.attributes.position;
    const colors = terrainGeo.attributes.color;
    const cs = FSKIES_CONFIG.terrainCellSize;

    colA.set(currentPlanet.biome.groundA);
    colB.set(currentPlanet.biome.groundB);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const h = getEffectivePlanetHeight(currentPlanet, terrainDeltas, vx, vz);
      pos.setY(i, h);

      const gx = Math.round(vx / cs), gz = Math.round(vz / cs);
      const delta = terrainDeltas[`${gx},${gz}`] || 0;
      const blend = Math.max(0, Math.min(1, (h + 14) / 28));
      colTmp.copy(colA).lerp(colB, blend);
      if (Math.abs(delta) > 0.35) {
        colTmp.lerp(colDug, Math.min(0.72, Math.abs(delta) * 0.14));
      }
      colors.setXYZ(i, colTmp.r, colTmp.g, colTmp.b);
    }
    pos.needsUpdate = true;
    colors.needsUpdate = true;
    terrainGeo.computeVertexNormals();
  }

  function buildNodeVisual(n) {
    const g = new THREE.Group();
    const y = getEffectivePlanetHeight(currentPlanet, terrainDeltas, n.x, n.z);
    g.position.set(n.x, y, n.z);
    const sc = n.scale || 1.0;

    if (n.kind === "rock") {
      addMesh(g, UNIT_ROCK, n.color, 0, 1.35 * sc, 0, 2.2 * sc, 1.75 * sc, 2.0 * sc, 0.3, n.x, 0.2);
      addMesh(g, UNIT_ROCK, n.color, 1.2 * sc, 0.85 * sc, 0.7 * sc, 1.2 * sc, 1.0 * sc, 1.1 * sc, 0.1, n.z, 0.5);
    } else if (n.kind === "flora") {
      addMesh(g, UNIT_CYL, "#5c4033", 0, 2.2 * sc, 0, 0.45 * sc, 4.4 * sc, 0.45 * sc);
      addMesh(g, UNIT_SPH, n.color, 0, 4.6 * sc, 0, 2.1 * sc, 1.75 * sc, 2.1 * sc);
      addMesh(g, UNIT_SPH, n.color, 1.1 * sc, 3.9 * sc, 0.7 * sc, 1.2 * sc, 1.0 * sc, 1.2 * sc);
    } else {
      // Glowing periodic crystal cluster (H / Li / U)
      const cMat = new THREE.MeshLambertMaterial({ color: n.color, emissive: n.color, emissiveIntensity: 0.48 });
      addMesh(g, UNIT_CONE, cMat, 0, 1.9 * sc, 0, 0.9 * sc, 3.8 * sc, 0.9 * sc, 0.08, 0.2, 0.12);
      addMesh(g, UNIT_CONE, cMat, 0.9 * sc, 1.25 * sc, 0.4 * sc, 0.6 * sc, 2.6 * sc, 0.6 * sc, 0.2, 0.8, -0.35);
      addMesh(g, UNIT_CONE, cMat, -0.8 * sc, 1.1 * sc, -0.4 * sc, 0.55 * sc, 2.2 * sc, 0.55 * sc, -0.25, 0.4, 0.3);
    }

    g.traverse((o) => { if (o.isMesh) o.userData.nodeId = n.id; });
    nodesPickGroup.add(g);
    nodeMeshes.set(n.id, { group: g, data: { ...n } });
  }

  function loadPlanet(planet, deltas, nodes, shipRepairs, isStorm) {
    currentPlanet = planet;
    terrainDeltas = { ...(deltas || {}) };
    stormActive = Boolean(isStorm);
    stormMat.color.set(planet.biome.stormColor || "#f97316");
    stormPoints.visible = stormActive;

    // Rebuild terrain plane
    if (terrainMesh) { scene.remove(terrainMesh); terrainGeo.dispose(); }
    const size = FSKIES_CONFIG.planetHalfSize * 2;
    const segs = Math.round(size / FSKIES_CONFIG.terrainCellSize);
    terrainGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    terrainGeo.rotateX(-Math.PI * 0.5);
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(terrainGeo.attributes.position.count * 3), 3));
    updateTerrainGeometry();

    const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.userData.isTerrain = true;
    scene.add(terrainMesh);

    // Clear & rebuild resource nodes
    while (nodesPickGroup.children.length > 0) nodesPickGroup.remove(nodesPickGroup.children[0]);
    nodeMeshes.clear();
    for (const n of (nodes || [])) buildNodeVisual(n);

    // Clear creatures (will spawn cleanly on next frame packet)
    while (creaturesPickGroup.children.length > 0) creaturesPickGroup.remove(creaturesPickGroup.children[0]);
    creatureVisuals.clear();

    // Clear peers
    while (peersGroup.children.length > 0) peersGroup.remove(peersGroup.children[0]);
    peerVisuals.clear();

    buildStarship(shipRepairs);
  }

  function patchTerrain(deltas) {
    if (!deltas || !currentPlanet) return;
    for (const [k, v] of Object.entries(deltas)) {
      if (Math.abs(v) < 0.05) delete terrainDeltas[k];
      else terrainDeltas[k] = v;
    }
    updateTerrainGeometry();
    // Re-seat nodes onto updated ground heights
    for (const entry of nodeMeshes.values()) {
      const y = getEffectivePlanetHeight(currentPlanet, terrainDeltas, entry.data.x, entry.data.z);
      entry.group.position.y = y;
    }
  }

  function updateNode(n) {
    if (!n) return;
    const existing = nodeMeshes.get(n.id);
    if (!n.alive) {
      if (existing) {
        nodesPickGroup.remove(existing.group);
        nodeMeshes.delete(n.id);
      }
      return;
    }
    if (existing) {
      existing.data.hp = n.hp;
      existing.data.maxHp = n.maxHp;
      const ratio = 0.55 + 0.45 * (n.hp / Math.max(1, n.maxHp));
      existing.group.scale.set(ratio, ratio, ratio);
    } else if (n.kind && currentPlanet) {
      buildNodeVisual(n);
    }
  }

  function updateShipRepairs(repairs) {
    buildStarship(repairs);
  }

  function setStorm(active) {
    stormActive = Boolean(active);
    stormPoints.visible = stormActive;
  }

  function setLocalSuit(suit) {
    if (!suit) return;
    const sig = JSON.stringify(suit);
    if (localRig.suitSig === sig) return;
    localRig.suitSig = sig;
    localRig.parts = buildAstronautParts(localRig.body, suit);
  }

  function spawnBeam(targetVec3, colorHex) {
    const start = new THREE.Vector3();
    if (localRig.parts && localRig.parts.muzzle) {
      localRig.parts.muzzle.getWorldPosition(start);
    } else {
      start.copy(localRig.root.position).add(new THREE.Vector3(0, 3.2, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints([start, targetVec3.clone()]);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geo, mat);
    fxGroup.add(line);
    activeBeams.push({ line, geo, mat, born: performance.now() });
  }

  function syncCreatures(list) {
    if (!currentPlanet) return;
    const seen = new Set();
    const spMap = new Map(currentPlanet.species.map((s) => [s.id, s]));

    for (const c of (list || [])) {
      seen.add(c.id);
      let vis = creatureVisuals.get(c.id);
      if (!vis) {
        const sp = spMap.get(c.sp);
        if (!sp) continue;
        const built = buildCreatureMesh(sp, c.id);
        creaturesPickGroup.add(built.root);
        vis = { ...built, species: sp, x: c.x, y: c.y, z: c.z, a: c.a, tx: c.x, ty: c.y, tz: c.z, ta: c.a, hp: c.hp, fed: c.fed };
        creatureVisuals.set(c.id, vis);
      } else {
        vis.tx = c.x; vis.ty = c.y; vis.tz = c.z; vis.ta = c.a; vis.hp = c.hp; vis.fed = c.fed;
      }
    }
    for (const [id, vis] of creatureVisuals.entries()) {
      if (!seen.has(id)) {
        creaturesPickGroup.remove(vis.root);
        creatureVisuals.delete(id);
      }
    }
  }

  function syncPeers(list) {
    const seen = new Set();
    for (const p of (list || [])) {
      seen.add(p.id);
      let vis = peerVisuals.get(p.id);
      const sSig = JSON.stringify(p.suit || {});
      if (!vis) {
        const root = new THREE.Group(), body = new THREE.Group();
        root.add(body);
        const parts = buildAstronautParts(body, p.suit || {});
        const lbl = makeLabelSprite(p.n || "Explorer", "#38bdf8");
        lbl.position.set(0, 6.4, 0);
        root.add(lbl);
        peersGroup.add(root);
        vis = { root, body, parts, suitSig: sSig, x: p.x, y: p.y, z: p.z, a: p.a, tx: p.x, ty: p.y, tz: p.z, ta: p.a, spd: p.spd || 0 };
        peerVisuals.set(p.id, vis);
      } else {
        vis.tx = p.x; vis.ty = p.y; vis.tz = p.z; vis.ta = p.a; vis.spd = p.spd || 0;
        if (vis.suitSig !== sSig) {
          vis.suitSig = sSig;
          vis.parts = buildAstronautParts(vis.body, p.suit || {});
        }
      }
    }
    for (const [id, vis] of peerVisuals.entries()) {
      if (!seen.has(id)) {
        peersGroup.remove(vis.root);
        peerVisuals.delete(id);
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const CENTER_NDC = new THREE.Vector2(0, 0);

  function raycastCenter(maxDist = 56) {
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = maxDist;

    const targets = [creaturesPickGroup, nodesPickGroup, shipGroup];
    if (terrainMesh) targets.push(terrainMesh);
    const hits = raycaster.intersectObjects(targets, true);

    for (const h of hits) {
      if (h.object.isSprite) continue;
      if (h.object.userData.creatureId) {
        const cid = h.object.userData.creatureId;
        const cv = creatureVisuals.get(cid);
        return { type: "creature", id: cid, species: cv?.species, hp: cv?.hp, fed: cv?.fed, point: h.point, distance: h.distance };
      }
      if (h.object.userData.nodeId) {
        const nid = h.object.userData.nodeId;
        const nv = nodeMeshes.get(nid);
        return { type: "node", id: nid, node: nv?.data, point: h.point, distance: h.distance };
      }
      if (h.object.userData.isShip) {
        return { type: "ship", point: h.point, distance: h.distance };
      }
      if (h.object.userData.isTerrain) {
        return { type: "terrain", point: h.point, distance: h.distance };
      }
    }
    return null;
  }

  // Day/Night & Storm Sky Controller
  const skyDayCol = new THREE.Color();
  const skyNightCol = new THREE.Color();
  const skyCurCol = new THREE.Color();
  const stormTint = new THREE.Color();

  function updateSky(tod) {
    if (!currentPlanet) return;
    const b = currentPlanet.biome;
    const elev = -Math.cos(tod * Math.PI * 2);
    const day = Math.max(0, Math.min(1, (elev + 0.15) / 0.55));

    skyDayCol.set(b.skyDay);
    skyNightCol.set(b.skyNight);
    skyCurCol.copy(skyNightCol).lerp(skyDayCol, day);

    if (stormActive) {
      stormTint.set(b.stormColor || "#64748b");
      skyCurCol.lerp(stormTint, 0.55);
    }

    scene.background.copy(skyCurCol);
    scene.fog.color.copy(skyCurCol);
    scene.fog.density = stormActive ? 0.011 : (currentPlanet.biomeId === "airless" ? 0.0012 : 0.0032);

    hemiLight.intensity = 0.55 + day * 0.55;
    sunLight.intensity = stormActive ? 0.35 : (0.28 + day * 0.95);
    const ang = (tod - 0.25) * Math.PI * 2;
    sunLight.position.set(Math.cos(ang) * 240, Math.max(60, Math.abs(Math.sin(ang)) * 320), 110);
    starMat.opacity = currentPlanet.biomeId === "airless" ? 0.92 : Math.max(0.05, (1 - day) * 0.85);
  }

  function wrapA(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function lerpA(a, b, t) { return wrapA(a + wrapA(b - a) * t); }

  function renderStep(nowMs, dt, localState, camMode, camAngle, aimPitch, cursorPos, cursorColHex) {
    const s = 1 - Math.exp(-16 * dt);

    // Local astronaut rig
    localRig.root.visible = camMode !== "first";
    localRig.root.position.set(localState.x, localState.y, localState.z);
    localRig.body.rotation.y = -localState.a;
    if (localRig.parts) {
      const sw = localState.spd > 2 ? Math.sin(nowMs * 0.014) * 0.65 : 0;
      localRig.parts.legL.rotation.z = -sw;
      localRig.parts.legR.rotation.z = sw;
      localRig.parts.armL.rotation.z = sw * 0.65;
      localRig.parts.armR.rotation.z = Math.PI * 0.25 + aimPitch * 0.5;
    }

    // Smooth creatures
    for (const cv of creatureVisuals.values()) {
      cv.x += (cv.tx - cv.x) * s;
      cv.y += (cv.ty - cv.y) * s;
      cv.z += (cv.tz - cv.z) * s;
      cv.a = lerpA(cv.a, cv.ta, s);
      const bob = cv.isFloater ? Math.sin(nowMs * 0.004 + cv.x) * 0.55 : 0;
      cv.root.position.set(cv.x, cv.y + bob, cv.z);
      cv.body.rotation.y = -cv.a;
    }

    // Smooth multiplayer peers
    for (const pv of peerVisuals.values()) {
      pv.x += (pv.tx - pv.x) * s;
      pv.y += (pv.ty - pv.y) * s;
      pv.z += (pv.tz - pv.z) * s;
      pv.a = lerpA(pv.a, pv.ta, s);
      pv.root.position.set(pv.x, pv.y, pv.z);
      pv.body.rotation.y = -pv.a;
      if (pv.parts) {
        const sw = pv.spd > 2 ? Math.sin(nowMs * 0.014) * 0.65 : 0;
        pv.parts.legL.rotation.z = -sw;
        pv.parts.legR.rotation.z = sw;
      }
    }

    // Ship smoke puffs
    for (const sp of shipVisuals.smokePuffs) {
      const cycle = ((nowMs * 0.0005 + sp.phase) % 1);
      sp.mesh.position.y = 4.5 + cycle * 15;
      sp.mesh.material.opacity = (1 - cycle) * 0.45;
    }

    // Storm particles drifting around player
    if (stormActive) {
      stormPoints.position.set(localState.x, localState.y, localState.z);
      const arr = stormGeo.attributes.position.array;
      for (let i = 0; i < stormCount; i++) {
        arr[i * 3] -= 32 * dt;
        arr[i * 3 + 1] -= 18 * dt;
        if (arr[i * 3] < -45) arr[i * 3] += 90;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] += 42;
      }
      stormGeo.attributes.position.needsUpdate = true;
    }

    // Cursor ring for Dig/Raise modes
    if (cursorPos) {
      cursorRing.visible = true;
      cursorRing.position.set(cursorPos.x, cursorPos.y + 0.35, cursorPos.z);
      cursorRing.material.color.setHex(cursorColHex || 0xfacc15);
    } else {
      cursorRing.visible = false;
    }

    // Fade Multi-tool beams
    for (let i = activeBeams.length - 1; i >= 0; i--) {
      const b = activeBeams[i];
      const age = nowMs - b.born;
      if (age >= 145) {
        fxGroup.remove(b.line); b.geo.dispose(); b.mat.dispose();
        activeBeams.splice(i, 1);
      } else {
        b.mat.opacity = 1 - age / 145;
      }
    }

    // GTA / Minecraft Camera Positioning
    const cosP = Math.cos(aimPitch), sinP = Math.sin(aimPitch);
    const dirX = Math.cos(camAngle) * cosP;
    const dirY = sinP;
    const dirZ = Math.sin(camAngle) * cosP;

    if (camMode === "first") {
      const eyeY = localState.y + 4.75;
      camera.position.set(localState.x + dirX * 0.4, eyeY, localState.z + dirZ * 0.4);
      camera.lookAt(localState.x + dirX * 150, eyeY + dirY * 150, localState.z + dirZ * 150);
    } else {
      const rx = -Math.sin(camAngle), rz = Math.cos(camAngle);
      const px = localState.x + rx * 2.1;
      const py = localState.y + 4.7;
      const pz = localState.z + rz * 2.1;
      const dist = 13.5;

      const cx = px - dirX * dist;
      let cy = py - dirY * dist;
      const cz = pz - dirZ * dist;
      if (currentPlanet) {
        const groundAtCam = getEffectivePlanetHeight(currentPlanet, terrainDeltas, cx, cz);
        cy = Math.max(groundAtCam + 1.4, cy);
      }
      camera.position.set(cx, cy, cz);
      camera.lookAt(cx + dirX * 150, cy + dirY * 150, cz + dirZ * 150);
    }

    starField.position.copy(camera.position);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function getCreatureById(id) { return creatureVisuals.get(id) || null; }

  return {
    loadPlanet,
    patchTerrain,
    updateNode,
    updateShipRepairs,
    setStorm,
    setLocalSuit,
    spawnBeam,
    syncCreatures,
    syncPeers,
    raycastCenter,
    updateSky,
    renderStep,
    resize,
    getCreatureById
  };
}
