// =========================================================================
// fskies/clientSpace.js — Frontierless Skies 3D Space & 6DOF Flight Engine
// Quaternion 6DOF (Mouse Yaw/Pitch, A/D Roll) • Orbital Planets • Stations
// =========================================================================

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js";
import {
  FACTIONS,
  generatePlanetData,
  hashSeed,
  mulberry32
} from "./universeGen.js";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 6);
const UNIT_ROCK = new THREE.DodecahedronGeometry(1, 0);

function addPart(parent, geo, colOrMat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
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

function makeSpaceLabel(text, borderCol = "#38bdf8", w = 44, h = 10) {
  const c = document.createElement("canvas");
  c.width = 320; c.height = 72;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(5, 11, 22, 0.84)";
  g.fillRect(4, 4, 312, 64);
  g.strokeStyle = borderCol;
  g.lineWidth = 4;
  g.strokeRect(4, 4, 312, 64);
  g.fillStyle = "#f8fafc";
  g.font = "bold 24px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 160, 37);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(w, h, 1);
  return sp;
}

function makeGlowSprite(hexColor, size = 180) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.28, hexColor);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sp.scale.set(size, size, 1);
  return sp;
}

// Procedural planetary sphere texture matching the planet's exact biome palette
function makePlanetTexture(planet) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  const rng = mulberry32(hashSeed(planet.seedKey + "|ORBIT_TEX"));

  g.fillStyle = planet.biome.groundA;
  g.fillRect(0, 0, 256, 128);

  // Continents / geological bands
  for (let i = 0; i < 55; i++) {
    g.fillStyle = i % 3 === 0 ? planet.biome.rockCol : planet.biome.groundB;
    g.globalAlpha = 0.42 + rng() * 0.42;
    g.beginPath();
    g.ellipse(rng() * 256, rng() * 128, 10 + rng() * 34, 6 + rng() * 18, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // Soft cloud bands on atmospheric worlds
  if (planet.biomeId !== "airless") {
    g.fillStyle = planet.biome.skyDay;
    for (let i = 0; i < 24; i++) {
      g.globalAlpha = 0.16 + rng() * 0.22;
      g.fillRect(rng() * 200, rng() * 120, 28 + rng() * 70, 3 + rng() * 7);
    }
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Reusable 3D Starship mesh (local forward = -Z)
function buildFlyingShipMesh(trimHex = "#0284c7") {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshLambertMaterial({ color: "#e2e8f0" });
  const trimMat = new THREE.MeshLambertMaterial({ color: trimHex });
  const darkMat = new THREE.MeshLambertMaterial({ color: "#1e293b" });
  const glassMat = new THREE.MeshPhongMaterial({ color: "#38bdf8", emissive: "#0284c7", emissiveIntensity: 0.35, shininess: 100 });

  addPart(root, UNIT_BOX, hullMat, 0, 0, 0, 2.4, 1.1, 5.4);
  addPart(root, UNIT_CONE, trimMat, 0, 0, -3.7, 1.3, 2.3, 1.3, -Math.PI * 0.5, 0, 0);
  addPart(root, UNIT_BOX, glassMat, 0, 0.72, -0.9, 1.5, 0.65, 2.1);

  // Swept Wings + Stabilizer Fins
  addPart(root, UNIT_BOX, hullMat, -3.0, -0.1, 0.5, 4.1, 0.28, 2.2, 0, 0.24, -0.06);
  addPart(root, UNIT_BOX, hullMat, 3.0, -0.1, 0.5, 4.1, 0.28, 2.2, 0, -0.24, 0.06);
  addPart(root, UNIT_BOX, trimMat, -4.8, 0.2, 0.9, 0.35, 1.15, 1.5);
  addPart(root, UNIT_BOX, trimMat, 4.8, 0.2, 0.9, 0.35, 1.15, 1.5);

  // Twin Thruster Nozzles + Emissive Exhaust Cones
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
  const flames = [];
  for (const tx of [-0.75, 0.75]) {
    addPart(root, UNIT_CYL, darkMat, tx, 0, 2.9, 0.45, 0.85, 0.45, Math.PI * 0.5, 0, 0);
    const fl = addPart(root, UNIT_CONE, glowMat, tx, 0, 3.85, 0.38, 1.5, 0.38, Math.PI * 0.5, 0, 0);
    flames.push(fl);
  }
  return { root, flames };
}

// Deterministic asteroid belt positions matching gameServer.js
export function getSystemStationPos() {
  return { x: 0, y: 40, z: 235 };
}

export function createSpace3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03060f);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.8, 7000);

  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.72);
  scene.add(hemi);
  const starLight = new THREE.PointLight(0xfff5dc, 2.4, 5000, 0.05);
  starLight.position.set(0, 0, 0);
  scene.add(starLight);

  // Deep Space Starfield & Nebula Dust
  const starPos = [], starCols = [];
  const cTmp = new THREE.Color();
  for (let i = 0; i < 2400; i++) {
    const u = Math.random(), v = Math.random();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = 2400 + Math.random() * 1400;
    starPos.push(Math.sin(phi) * Math.cos(theta) * r, Math.cos(phi) * r, Math.sin(phi) * Math.sin(theta) * r);
    const tint = Math.random();
    cTmp.set(tint < 0.2 ? "#93c5fd" : tint < 0.35 ? "#fde68a" : tint < 0.45 ? "#f5d0fe" : "#f8fafc");
    starCols.push(cTmp.r, cTmp.g, cTmp.b);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.Float32BufferAttribute(starCols, 3));
  const starField = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 4.5, vertexColors: true, transparent: true, opacity: 0.92 }));
  scene.add(starField);

  // Space Dust Streaks around ship for velocity sensation (zero floor/ceiling reference!)
  const dustCount = 220;
  const dustArr = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustArr[i * 3] = (Math.random() - 0.5) * 260;
    dustArr[i * 3 + 1] = (Math.random() - 0.5) * 260;
    dustArr[i * 3 + 2] = (Math.random() - 0.5) * 260;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustArr, 3));
  const dustPoints = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xbae6fd, size: 0.75, transparent: true, opacity: 0.55 }));
  scene.add(dustPoints);

  const systemGroup = new THREE.Group();
  const asteroidsGroup = new THREE.Group();
  const peersGroup = new THREE.Group();
  const fxGroup = new THREE.Group();
  scene.add(systemGroup, asteroidsGroup, peersGroup, fxGroup);

  // Player's Flying Starship
  const playerShip = buildFlyingShipMesh("#0284c7");
  scene.add(playerShip.root);

  // 6DOF Ship Physics State (Quaternion = zero gimbal lock, zero up/down floor!)
  const ship = {
    pos: new THREE.Vector3(0, 40, 310),
    quat: new THREE.Quaternion(),
    speed: 0,
    boosting: false
  };

  let curSystem = null;
  let planets = [];       // [{ data, x, y, z, radius, mesh, atmoMesh }]
  let stationPos = new THREE.Vector3(0, 40, 235);
  let stationRing = null;
  let stationFaction = null;
  const asteroidMap = new Map(); // id -> { mesh, data }
  const peerShips = new Map();   // id -> { ship, label, pos, quat, tPos, tQuat }
  const laserBolts = [];

  // Reusables for 6DOF math (zero GC stutter)
  const qRot = new THREE.Quaternion();
  const vAxisX = new THREE.Vector3(1, 0, 0);
  const vAxisY = new THREE.Vector3(0, 1, 0);
  const vAxisZ = new THREE.Vector3(0, 0, 1);
  const vFwd = new THREE.Vector3();
  const vUp = new THREE.Vector3();
  const vCamPos = new THREE.Vector3();
  const vLookAt = new THREE.Vector3();

  // ==================== BUILD PROCEDURAL STAR SYSTEM ====================
  function loadSystem(seasonSeed, system, asteroidsList, spawnPlanetIdx = 0) {
    curSystem = system;
    planets = [];

    while (systemGroup.children.length > 0) systemGroup.remove(systemGroup.children[0]);
    while (asteroidsGroup.children.length > 0) asteroidsGroup.remove(asteroidsGroup.children[0]);
    while (peersGroup.children.length > 0) peersGroup.remove(peersGroup.children[0]);
    asteroidMap.clear();
    peerShips.clear();

    // 1. Central Star
    const starMesh = new THREE.Mesh(
      new THREE.SphereGeometry(85, 24, 18),
      new THREE.MeshBasicMaterial({ color: system.starColor || "#fff4cc" })
    );
    systemGroup.add(starMesh);
    systemGroup.add(makeGlowSprite(system.starColor || "#fde68a", 460));

    // 2. 1..5 Procedural Orbital Planets with Biome Textures + Atmosphere Halos
    for (let i = 0; i < system.planetCount; i++) {
      const pd = generatePlanetData(seasonSeed, system.galaxy, system.id, i);
      const px = Math.cos(pd.orbitAngle) * pd.orbitRadius;
      const pz = Math.sin(pd.orbitAngle) * pd.orbitRadius;
      const py = ((i % 2 === 0 ? 1 : -1) * (25 + i * 28));
      const rad = pd.sphereRadius;

      const pGroup = new THREE.Group();
      pGroup.position.set(px, py, pz);

      const pMat = new THREE.MeshLambertMaterial({ map: makePlanetTexture(pd) });
      const pMesh = new THREE.Mesh(new THREE.SphereGeometry(rad, 28, 22), pMat);
      pGroup.add(pMesh);

      // Soft Atmospheric Halo Shell (NMS style)
      let atmoMesh = null;
      if (pd.biomeId !== "airless") {
        atmoMesh = new THREE.Mesh(
          new THREE.SphereGeometry(rad * 1.14, 24, 18),
          new THREE.MeshBasicMaterial({
            color: pd.biome.skyDay,
            transparent: true,
            opacity: 0.24,
            side: THREE.BackSide,
            depthWrite: false
          })
        );
        pGroup.add(atmoMesh);
      }

      // Thin orbital trajectory ring
      const orbRing = new THREE.Mesh(
        new THREE.RingGeometry(pd.orbitRadius - 1.2, pd.orbitRadius + 1.2, 96),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
      );
      orbRing.rotation.x = Math.PI * 0.5;
      orbRing.position.y = py;
      systemGroup.add(orbRing);

      const lbl = makeSpaceLabel(`🪐 ${pd.name} (${pd.biome.name})`, pd.biome.skyDay, 72, 16);
      lbl.position.set(0, rad + 26, 0);
      pGroup.add(lbl);

      systemGroup.add(pGroup);
      planets.push({ idx: i, data: pd, x: px, y: py, z: pz, radius: rad, group: pGroup, mesh: pMesh });
    }

    // 3. Faction Space Station (Iconic Octagonal Core + Rotating Habitation Ring + Glowing Docking Bay)
    const stP = getSystemStationPos();
    stationPos.set(stP.x, stP.y, stP.z);
    stationFaction = FACTIONS[system.faction] || FACTIONS.horizon;

    const stGroup = new THREE.Group();
    stGroup.position.copy(stationPos);

    const fCol = stationFaction.color;
    addPart(stGroup, new THREE.OctahedronGeometry(26, 0), "#334155", 0, 0, 0, 1, 0.85, 1.35);
    addPart(stGroup, UNIT_CYL, "#1e293b", 0, 0, 0, 14, 58, 14, Math.PI * 0.5, 0, 0);

    // Rotating habitat ring
    stationRing = new THREE.Group();
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(38, 4.2, 10, 28),
      new THREE.MeshLambertMaterial({ color: "#64748b" })
    );
    stationRing.add(ringMesh);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      addPart(stationRing, UNIT_BOX, fCol, Math.cos(ang) * 20, Math.sin(ang) * 20, 0, 34, 2.4, 2.4, 0, 0, ang);
    }
    stGroup.add(stationRing);

    // Glowing Docking Corridor & Beacon
    addPart(stGroup, UNIT_BOX, fCol, 0, 0, 29, 14, 10, 8);
    addPart(stGroup, UNIT_BOX, "#38bdf8", 0, 0, 33.4, 10, 6.5, 1);
    const stLbl = makeSpaceLabel(`🛰 ${stationFaction.name.toUpperCase()} STATION [E]`, fCol, 90, 18);
    stLbl.position.set(0, 56, 0);
    stGroup.add(stLbl);
    systemGroup.add(stGroup);

    // 4. Space Asteroids
    for (const a of (asteroidsList || [])) {
      addAsteroidVisual(a);
    }

    // Position ship emerging cleanly outside the launched planet's atmosphere!
    const launchP = planets[spawnPlanetIdx] || planets[0];
    if (launchP) {
      const outDir = new THREE.Vector3(launchP.x, launchP.y, launchP.z).normalize();
      if (outDir.lengthSq() < 0.01) outDir.set(0, 0, 1);
      // Spawn outside atmosphere facing outward toward the Space Station / open space
      const distOut = launchP.radius + 54;
      ship.pos.set(
        launchP.x - outDir.x * distOut,
        launchP.y + 16,
        launchP.z - outDir.z * distOut
      );
      const lookMat = new THREE.Matrix4().lookAt(ship.pos, stationPos, new THREE.Vector3(0, 1, 0));
      ship.quat.setFromRotationMatrix(lookMat);
      ship.speed = 46;
    }
  }

  function addAsteroidVisual(a) {
    const m = new THREE.Mesh(
      UNIT_ROCK,
      new THREE.MeshLambertMaterial({ color: a.color || "#78716c", flatShading: true })
    );
    const sc = a.scale || 6;
    m.scale.set(sc * 1.15, sc * 0.9, sc);
    m.position.set(a.x, a.y, a.z);
    m.rotation.set(a.x * 0.1, a.y * 0.1, a.z * 0.1);
    m.userData.asteroidId = a.id;
    asteroidsGroup.add(m);
    asteroidMap.set(a.id, { mesh: m, data: a });
  }

  function updateAsteroid(a) {
    if (!a) return;
    const ex = asteroidMap.get(a.id);
    if (!a.alive) {
      if (ex) { asteroidsGroup.remove(ex.mesh); asteroidMap.delete(a.id); }
    } else if (!ex && a.x !== undefined) {
      addAsteroidVisual(a);
    }
  }

  function syncPeers(list) {
    const seen = new Set();
    for (const p of (list || [])) {
      seen.add(p.id);
      let entry = peerShips.get(p.id);
      if (!entry) {
        const built = buildFlyingShipMesh("#f59e0b");
        const lbl = makeSpaceLabel(p.n || "Pilot", "#facc15", 22, 5.5);
        lbl.position.set(0, 6.5, 0);
        built.root.add(lbl);
        peersGroup.add(built.root);
        entry = {
          ship: built,
          pos: new THREE.Vector3(p.x, p.y, p.z),
          quat: new THREE.Quaternion(p.qx || 0, p.qy || 0, p.qz || 0, p.qw ?? 1),
          tPos: new THREE.Vector3(p.x, p.y, p.z),
          tQuat: new THREE.Quaternion(p.qx || 0, p.qy || 0, p.qz || 0, p.qw ?? 1)
        };
        peerShips.set(p.id, entry);
      } else {
        entry.tPos.set(p.x, p.y, p.z);
        entry.tQuat.set(p.qx || 0, p.qy || 0, p.qz || 0, p.qw ?? 1);
      }
    }
    for (const [id, entry] of peerShips.entries()) {
      if (!seen.has(id)) { peersGroup.remove(entry.ship.root); peerShips.delete(id); }
    }
  }

  // ==================== 6DOF FLIGHT INPUT & LASER CANNONS ====================
  function applyMouseLook(dx, dy) {
    // Mouse X -> Local Yaw; Mouse Y -> Local Pitch (free 360° all axes, no up/down cap!)
    const yawSens = 0.0024;
    const pitchSens = 0.0022;
    if (dx !== 0) {
      qRot.setFromAxisAngle(vAxisY, -dx * yawSens);
      ship.quat.multiply(qRot);
    }
    if (dy !== 0) {
      qRot.setFromAxisAngle(vAxisX, -dy * pitchSens);
      ship.quat.multiply(qRot);
    }
    ship.quat.normalize();
  }

  const raycaster = new THREE.Raycaster();
  const CENTER_NDC = new THREE.Vector2(0, 0);

  function firePulseCannons() {
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = 360;
    const hits = raycaster.intersectObjects(asteroidsGroup.children, false);

    vFwd.set(0, 0, -1).applyQuaternion(ship.quat);
    const targetPt = hits.length > 0
      ? hits[0].point.clone()
      : ship.pos.clone().addScaledVector(vFwd, 240);

    // Spawn twin wing-mounted cyan laser bolts
    for (const side of [-2.8, 2.8]) {
      const start = new THREE.Vector3(side, -0.1, -1.5).applyQuaternion(ship.quat).add(ship.pos);
      const geo = new THREE.BufferGeometry().setFromPoints([start, targetPt]);
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      fxGroup.add(line);
      laserBolts.push({ line, geo, mat, born: performance.now() });
    }

    if (hits.length > 0 && hits[0].object.userData.asteroidId) {
      return { asteroidId: hits[0].object.userData.asteroidId };
    }
    return null;
  }

  // ==================== STEP 6DOF SPACE SIMULATION ====================
  function stepSpace(nowMs, dt, ctrl, hasFuel) {
    // Roll with A / D around local longitudinal Z axis (A = roll left, D = roll right)
    const rollInput = (ctrl.left ? 1 : 0) - (ctrl.right ? 1 : 0);
    if (rollInput !== 0) {
      qRot.setFromAxisAngle(vAxisZ, rollInput * 2.1 * dt);
      ship.quat.multiply(qRot).normalize();
    }

    // Throttle W / S + Shift Pulse Boost
    const boosting = Boolean(ctrl.sprint && ctrl.up && hasFuel);
    ship.boosting = boosting;
    const maxFwd = boosting ? 245 : 95;
    const accel = boosting ? 190 : 88;

    if (ctrl.up) {
      ship.speed = Math.min(maxFwd, ship.speed + accel * dt);
    } else if (ctrl.down) {
      ship.speed = Math.max(-38, ship.speed - 115 * dt);
    } else {
      // Gentle inertial dampening so docking & aiming feel smooth
      const damp = 36 * dt;
      if (Math.abs(ship.speed) <= damp) ship.speed = 0;
      else ship.speed -= Math.sign(ship.speed) * damp;
    }

    vFwd.set(0, 0, -1).applyQuaternion(ship.quat);
    ship.pos.addScaledVector(vFwd, ship.speed * dt);

    // Soft star system boundary (keep within 2400 units of star)
    const dStar = ship.pos.length();
    if (dStar > 2400) ship.pos.multiplyScalar(2400 / dStar);
    if (dStar < 115) ship.pos.multiplyScalar(115 / Math.max(1, dStar));

    // Update local player ship visual & thruster flames
    playerShip.root.position.copy(ship.pos);
    playerShip.root.quaternion.copy(ship.quat);
    const fScale = Math.max(0.25, Math.min(2.6, Math.abs(ship.speed) / 65));
    for (const fl of playerShip.flames) {
      fl.scale.set(0.38, fScale * (boosting ? 2.1 : 1.0), 0.38);
      fl.material.color.setHex(boosting ? 0xfacc15 : 0x38bdf8);
    }

    // Rotate planets & space station slowly
    for (const p of planets) p.mesh.rotation.y += 0.04 * dt;
    if (stationRing) stationRing.rotation.z += 0.28 * dt;

    // Wrap space dust particles around ship for crisp 3D motion feel
    const dArr = dustGeo.attributes.position.array;
    for (let i = 0; i < dustCount; i++) {
      let dx = dArr[i * 3] - ship.pos.x;
      let dy = dArr[i * 3 + 1] - ship.pos.y;
      let dz = dArr[i * 3 + 2] - ship.pos.z;
      if (dx > 130) dArr[i * 3] -= 260; else if (dx < -130) dArr[i * 3] += 260;
      if (dy > 130) dArr[i * 3 + 1] -= 260; else if (dy < -130) dArr[i * 3 + 1] += 260;
      if (dz > 130) dArr[i * 3 + 2] -= 260; else if (dz < -130) dArr[i * 3 + 2] += 260;
    }
    dustGeo.attributes.position.needsUpdate = true;

    // Smooth peer ships
    const s = 1 - Math.exp(-12 * dt);
    for (const pe of peerShips.values()) {
      pe.pos.lerp(pe.tPos, s);
      pe.quat.slerp(pe.tQuat, s);
      pe.ship.root.position.copy(pe.pos);
      pe.ship.root.quaternion.copy(pe.quat);
    }

    // Fade pulse laser bolts
    for (let i = laserBolts.length - 1; i >= 0; i--) {
      const b = laserBolts[i];
      const age = nowMs - b.born;
      if (age >= 130) {
        fxGroup.remove(b.line); b.geo.dispose(); b.mat.dispose();
        laserBolts.splice(i, 1);
      } else {
        b.mat.opacity = 1 - age / 130;
      }
    }

    // Chase Camera locked strictly to ship's 6DOF Quaternion (so rolling rolls the horizon!)
    vUp.set(0, 1, 0).applyQuaternion(ship.quat);
    vCamPos.copy(ship.pos)
      .addScaledVector(vFwd, boosting ? -19.5 : -16.5)
      .addScaledVector(vUp, 4.6);
    vLookAt.copy(ship.pos).addScaledVector(vFwd, 180);

    camera.position.copy(vCamPos);
    camera.up.copy(vUp);
    camera.lookAt(vLookAt);
    starField.position.copy(camera.position);
    camera.updateMatrixWorld();

    renderer.render(scene, camera);

    // Proximity checks: Space Station Docking & Seamless Planet Atmospheric Reentry!
    const distStation = ship.pos.distanceTo(stationPos);
    let nearestPlanet = null, nearestDist = Infinity, reentryPlanet = null;

    for (const p of planets) {
      const d = Math.hypot(ship.pos.x - p.x, ship.pos.y - p.y, ship.pos.z - p.z) - p.radius;
      if (d < nearestDist) { nearestDist = d; nearestPlanet = p; }
      if (d <= 22) reentryPlanet = p;
    }

    return {
      speed: Math.round(ship.speed),
      boosting,
      nearStation: distStation <= 82,
      distStation: Math.round(distStation),
      nearestPlanet: nearestPlanet ? { idx: nearestPlanet.idx, name: nearestPlanet.data.name, biome: nearestPlanet.data.biome.name, dist: Math.max(0, Math.round(nearestDist)) } : null,
      reentryPlanet: reentryPlanet ? reentryPlanet.data : null
    };
  }

  function getNetworkState() {
    return {
      x: Math.round(ship.pos.x * 10) / 10,
      y: Math.round(ship.pos.y * 10) / 10,
      z: Math.round(ship.pos.z * 10) / 10,
      qx: Math.round(ship.quat.x * 10000) / 10000,
      qy: Math.round(ship.quat.y * 10000) / 10000,
      qz: Math.round(ship.quat.z * 10000) / 10000,
      qw: Math.round(ship.quat.w * 10000) / 10000,
      spd: Math.round(ship.speed)
    };
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    loadSystem,
    updateAsteroid,
    syncPeers,
    applyMouseLook,
    firePulseCannons,
    stepSpace,
    getNetworkState,
    resize
  };
}
