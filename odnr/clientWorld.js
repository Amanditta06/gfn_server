// =========================================================================
// odnr/clientWorld.js — Outlaw Desert: No Return 3D Engine (Three.js)
// Giant 4-Legged Spider Walker • Rarity-Colored Engine Smoke • Walkable Deck
// =========================================================================

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js";
import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  deckSlotToLocal,
  getDesertHeight
} from "./catalog.js";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const UNIT_SPH = new THREE.SphereGeometry(1, 10, 8);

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

function makeNameTag(text, borderCol = "#facc15") {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 56;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(24, 17, 11, 0.85)";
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
  sp.scale.set(4.8, 1.05, 1);
  return sp;
}

function buildOutlawRig(name) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const coatMat = new THREE.MeshLambertMaterial({ color: "#78350f" });
  const shirtMat = new THREE.MeshLambertMaterial({ color: "#d6c7b2" });
  const pantsMat = new THREE.MeshLambertMaterial({ color: "#292524" });
  const skinMat = new THREE.MeshLambertMaterial({ color: "#e6b891" });
  const brassMat = new THREE.MeshLambertMaterial({ color: "#d97706" });

  const legL = new THREE.Group(); legL.position.set(-0.32, 0.9, 0);
  addPart(legL, UNIT_BOX, pantsMat, 0, -0.45, 0, 0.26, 0.9, 0.26);
  const legR = new THREE.Group(); legR.position.set(0.32, 0.9, 0);
  addPart(legR, UNIT_BOX, pantsMat, 0, -0.45, 0, 0.26, 0.9, 0.26);
  body.add(legL, legR);

  addPart(body, UNIT_BOX, shirtMat, 0, 1.35, 0, 0.68, 0.85, 0.42);
  addPart(body, UNIT_BOX, coatMat, -0.24, 1.25, 0, 0.24, 1.05, 0.46);
  addPart(body, UNIT_BOX, coatMat, 0.24, 1.25, 0, 0.24, 1.05, 0.46);

  const head = new THREE.Group(); head.position.set(0, 2.05, 0);
  addPart(head, UNIT_BOX, skinMat, 0, 0, 0, 0.52, 0.52, 0.52);
  addPart(head, UNIT_BOX, "#1c1917", 0, 0.34, 0, 1.05, 0.10, 1.05);
  addPart(head, UNIT_BOX, "#292524", 0, 0.52, 0, 0.56, 0.28, 0.56);
  addPart(head, UNIT_CYL, brassMat, 0.14, 0.04, 0.27, 0.09, 0.09, 0.06, Math.PI * 0.5, 0, 0);
  body.add(head);

  const tag = makeNameTag(name || "Outlaw", "#facc15");
  tag.position.set(0, 2.75, 0);
  root.add(tag);

  return { root, body, legL, legR };
}

export function createWorld3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdcb47a);
  scene.fog = new THREE.FogExp2(0xdcb47a, 0.0022);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 1400);

  const hemi = new THREE.HemisphereLight(0xfff1d6, 0x6b4423, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe6b3, 1.2);
  sun.position.set(220, 340, 180);
  scene.add(sun);

  // 1. Steampunk Desert Terrain Mesh + Extraction Beacon Ring at (0, 0)
  const size = ODNR_CONFIG.worldHalfSize * 2;
  const segs = 128;
  const tGeo = new THREE.PlaneGeometry(size, size, segs, segs);
  tGeo.rotateX(-Math.PI * 0.5);
  const posAttr = tGeo.attributes.position;
  const cols = new Float32Array(posAttr.count * 3);
  const cSandLow = new THREE.Color("#c99352");
  const cSandHigh = new THREE.Color("#e3b676");
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const h = getDesertHeight(vx, vz);
    posAttr.setY(i, h);
    const t = Math.max(0, Math.min(1, (h + 10) / 22));
    cTmp.copy(cSandLow).lerp(cSandHigh, t);
    cols[i * 3] = cTmp.r; cols[i * 3 + 1] = cTmp.g; cols[i * 3 + 2] = cTmp.b;
  }
  posAttr.needsUpdate = true;
  tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  tGeo.computeVertexNormals();

  const desertMesh = new THREE.Mesh(tGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  scene.add(desertMesh);

  // Extraction Zone Ring at world center (0, 0)
  const extractRing = new THREE.Mesh(
    new THREE.RingGeometry(ODNR_CONFIG.extractionRadius - 1.5, ODNR_CONFIG.extractionRadius, 48),
    new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
  );
  extractRing.rotation.x = -Math.PI * 0.5;
  extractRing.position.set(0, getDesertHeight(0, 0) + 0.3, 0);
  scene.add(extractRing);

  // 2. Giant 4-Legged Spider Walker Rig + Rarity-Colored Smoke Chimney
  const walkerRoot = new THREE.Group();
  const walkerChassis = new THREE.Group();
  const deckGroup = new THREE.Group();
  const legsGroup = new THREE.Group();
  const smokeGroup = new THREE.Group();
  walkerRoot.add(legsGroup, walkerChassis, deckGroup, smokeGroup);
  scene.add(walkerRoot);

  const deckW = ODNR_CONFIG.deckCols * ODNR_CONFIG.deckTileSize;
  const deckD = ODNR_CONFIG.deckRows * ODNR_CONFIG.deckTileSize;
  const deckH = ODNR_CONFIG.deckHeight;

  // Walkable platform floor + brass trim rails
  const deckMesh = new THREE.Mesh(UNIT_BOX, new THREE.MeshLambertMaterial({ color: "#5c3d24" }));
  deckMesh.scale.set(deckW, 0.75, deckD);
  deckMesh.position.set(0, deckH, 0);
  deckMesh.userData.isDeck = true;
  deckGroup.add(deckMesh);

  addPart(deckGroup, UNIT_BOX, "#b45309", 0, deckH + 0.42, -deckD * 0.5, deckW + 0.4, 0.25, 0.35);
  addPart(deckGroup, UNIT_BOX, "#b45309", 0, deckH + 0.42, deckD * 0.5, deckW + 0.4, 0.25, 0.35);
  addPart(deckGroup, UNIT_BOX, "#78350f", -deckW * 0.5, deckH + 0.42, 0, 0.35, 0.25, deckD);
  addPart(deckGroup, UNIT_BOX, "#78350f", deckW * 0.5, deckH + 0.42, 0, 0.35, 0.25, deckD);

  // Under-deck girder frame
  addPart(walkerChassis, UNIT_BOX, "#292524", 0, deckH - 0.65, 0, deckW * 0.88, 0.75, deckD * 0.88);

  // 4 Articulated Mechanical Spider Legs (Front-Left, Front-Right, Rear-Left, Rear-Right)
  const legConfigs = [
    { name: "FL", hipX: -deckW * 0.44, hipZ: -deckD * 0.34, dirX: -1, dirZ: -1, phase: 0 },
    { name: "FR", hipX:  deckW * 0.44, hipZ: -deckD * 0.34, dirX:  1, dirZ: -1, phase: Math.PI },
    { name: "RL", hipX: -deckW * 0.44, hipZ:  deckD * 0.34, dirX: -1, dirZ:  1, phase: Math.PI },
    { name: "RR", hipX:  deckW * 0.44, hipZ:  deckD * 0.34, dirX:  1, dirZ:  1, phase: 0 }
  ];

  const spiderLegs = [];
  for (const lc of legConfigs) {
    const hipGroup = new THREE.Group();
    hipGroup.position.set(lc.hipX, deckH - 0.7, lc.hipZ);

    const upperLen = 6.2;
    const upperPivot = new THREE.Group();
    addPart(upperPivot, UNIT_BOX, "#44403c", lc.dirX * upperLen * 0.5, -1.2, lc.dirZ * 1.4, upperLen, 1.0, 1.0, 0, 0, -lc.dirX * 0.32);

    const kneeGroup = new THREE.Group();
    kneeGroup.position.set(lc.dirX * upperLen, -2.4, lc.dirZ * 2.8);
    addPart(kneeGroup, UNIT_SPH, "#d97706", 0, 0, 0, 0.95, 0.95, 0.95);

    const lowerLen = 7.6;
    addPart(kneeGroup, UNIT_BOX, "#292524", lc.dirX * 1.2, -lowerLen * 0.5, lc.dirZ * 1.1, 0.85, lowerLen, 0.85, 0, 0, lc.dirX * 0.22);
    addPart(kneeGroup, UNIT_CYL, "#b45309", lc.dirX * 2.2, -lowerLen, lc.dirZ * 1.9, 1.15, 0.55, 1.15);

    upperPivot.add(kneeGroup);
    hipGroup.add(upperPivot);
    legsGroup.add(hipGroup);
    spiderLegs.push({ upperPivot, kneeGroup, phase: lc.phase, dirX: lc.dirX });
  }

  // Rarity-colored smoke puffs rising from the Walker's engine stack
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.55 });
  const smokePuffs = [];
  let chimneyPos = new THREE.Vector3(0, deckH + 3.2, 4);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(UNIT_SPH, smokeMat);
    const s = 0.8 + (i % 4) * 0.35;
    m.scale.set(s, s, s);
    smokeGroup.add(m);
    smokePuffs.push({ mesh: m, offset: i / 14 });
  }

  // Crew rigs on the walkable deck
  const crewRigs = new Map(); // id -> { rig, lx, lz, yaw, spd }
  let localPlayerId = null;

  // ==================== BUILD WALKABLE DECK MODULES ====================
  function rebuildDeckModules(blueprint) {
    while (deckGroup.children.length > 5) {
      deckGroup.remove(deckGroup.children[deckGroup.children.length - 1]);
    }
    chimneyPos.set(0, deckH + 3.0, 4);

    // Scale spider legs slightly with chassis tier
    const legsSpec = PARTS[blueprint?.legsId] || PARTS.legs_common;
    const rRank = RARITIES[legsSpec.rarity]?.rank || 1;
    const legScale = 0.94 + rRank * 0.04;
    legsGroup.scale.set(legScale, 1, legScale);

    const mods = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
    for (const m of mods) {
      const spec = PARTS[m.partId];
      if (!spec) continue;
      const { lx, lz } = deckSlotToLocal(m.gx, m.gz);
      const rCol = RARITIES[spec.rarity]?.color || "#22c55e";
      const mg = new THREE.Group();
      mg.position.set(lx, deckH + 0.38, lz);
      mg.rotation.y = (m.rot || 0) * (Math.PI * 0.5);

      if (spec.category === "engine") {
        addPart(mg, UNIT_CYL, "#334155", 0, 1.0, 0, 1.15, 2.0, 1.15);
        addPart(mg, UNIT_CYL, rCol, 0, 2.25, 0, 0.72, 0.85, 0.72);
        chimneyPos.set(lx, deckH + 3.1, lz);
      } else if (spec.category === "generator") {
        addPart(mg, UNIT_BOX, "#475569", 0, 0.85, 0, 1.6, 1.6, 1.6);
        addPart(mg, UNIT_CYL, rCol, 0, 1.85, 0, 0.55, 0.65, 0.55);
      } else if (spec.category === "cannon") {
        addPart(mg, UNIT_CYL, "#1e293b", 0, 0.55, 0, 0.95, 1.0, 0.95);
        addPart(mg, UNIT_CYL, "#292524", 0, 1.35, -0.4, 0.42, 2.3, 0.42, Math.PI * 0.42, 0, 0);
        addPart(mg, UNIT_BOX, rCol, 0, 1.05, 0.2, 0.65, 0.3, 0.65);
      } else if (spec.category === "helm") {
        addPart(mg, UNIT_CYL, "#78350f", 0, 0.85, 0, 0.25, 1.7, 0.25);
        addPart(mg, UNIT_CYL, "#d97706", 0, 1.75, 0.2, 0.85, 0.16, 0.85, Math.PI * 0.35, 0, 0);
      } else if (spec.category === "ladder") {
        addPart(mg, UNIT_BOX, "#92400e", -0.55, -1.8, 0, 0.18, 4.2, 0.18);
        addPart(mg, UNIT_BOX, "#92400e",  0.55, -1.8, 0, 0.18, 4.2, 0.18);
        for (let ry = -3.2; ry <= -0.4; ry += 0.7) {
          addPart(mg, UNIT_BOX, "#b45309", 0, ry, 0, 1.05, 0.14, 0.16);
        }
      } else if (spec.category === "cargo") {
        addPart(mg, UNIT_BOX, "#78350f", 0, 0.7, 0, 1.8, 1.3, 1.3);
        addPart(mg, UNIT_BOX, "#d97706", 0, 1.38, 0, 1.86, 0.16, 1.36);
      } else {
        // Wall / bulwark
        addPart(mg, UNIT_BOX, "#57534e", 0, 0.9, 0, 2.7, 1.7, 0.45);
        addPart(mg, UNIT_BOX, "#d97706", 0, 1.82, 0, 2.76, 0.18, 0.52);
      }

      mg.traverse((o) => {
        if (o.isMesh) {
          o.userData.modUid = m.uid;
          o.userData.partId = m.partId;
          o.userData.category = spec.category;
          o.userData.name = spec.name;
        }
      });
      deckGroup.add(mg);
    }
  }

  function syncCrew(crewList, myId) {
    localPlayerId = myId;
    const seen = new Set();
    for (const c of (crewList || [])) {
      seen.add(c.id);
      let entry = crewRigs.get(c.id);
      if (!entry) {
        const rig = buildOutlawRig(c.name);
        deckGroup.add(rig.root);
        entry = { rig, lx: c.lx, lz: c.lz, yaw: c.yaw, tlx: c.lx, tlz: c.lz, tyaw: c.yaw, spd: c.spd || 0 };
        crewRigs.set(c.id, entry);
      } else {
        entry.tlx = c.lx; entry.tlz = c.lz; entry.tyaw = c.yaw; entry.spd = c.spd || 0;
      }
    }
    for (const [id, entry] of crewRigs.entries()) {
      if (!seen.has(id)) {
        deckGroup.remove(entry.rig.root);
        crewRigs.delete(id);
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const CENTER_NDC = new THREE.Vector2(0, 0);

  function raycastDeck(maxDist = 14) {
    raycaster.setFromCamera(CENTER_NDC, camera);
    raycaster.far = maxDist;
    const hits = raycaster.intersectObjects(deckGroup.children, true);
    for (const h of hits) {
      if (h.object.isSprite) continue;
      if (h.object.userData.modUid) {
        return {
          type: "module",
          uid: h.object.userData.modUid,
          partId: h.object.userData.partId,
          category: h.object.userData.category,
          name: h.object.userData.name,
          distance: h.distance
        };
      }
      if (h.object.userData.isDeck) {
        return { type: "deck", distance: h.distance };
      }
    }
    return null;
  }

  function renderExpedition(nowMs, dt, walkerState, smokeColorHex, camAngle, aimPitch) {
    const s = 1 - Math.exp(-16 * dt);

    walkerRoot.position.set(walkerState.x, walkerState.y, walkerState.z);
    walkerRoot.rotation.y = walkerState.yaw;

    // Animate 4 mechanical spider legs
    for (const leg of spiderLegs) {
      const p = (walkerState.legPhase || 0) + leg.phase;
      const swing = Math.sin(p) * 0.26;
      const lift = Math.max(0, Math.cos(p)) * 0.24;
      leg.upperPivot.rotation.z = -leg.dirX * (swing + lift);
      leg.kneeGroup.rotation.z = leg.dirX * swing * 0.7;
    }

    // Update engine smoke color to match highest-tier engine rarity!
    if (smokeColorHex) smokeMat.color.set(smokeColorHex);
    for (const sp of smokePuffs) {
      const cycle = ((nowMs * 0.00045 + sp.offset) % 1);
      sp.mesh.position.set(
        chimneyPos.x + Math.sin(cycle * 6 + sp.offset * 10) * (1.2 + cycle * 2.5),
        chimneyPos.y + cycle * 11,
        chimneyPos.z + cycle * 2.2
      );
      const sc = (0.7 + cycle * 2.2);
      sp.mesh.scale.set(sc, sc, sc);
      smokeMat.opacity = (1 - cycle) * 0.55;
    }

    // Update crew rigs in Walker-local coordinates (lx, lz)
    let myEntry = null;
    for (const [id, entry] of crewRigs.entries()) {
      entry.lx += (entry.tlx - entry.lx) * s;
      entry.lz += (entry.tlz - entry.lz) * s;
      entry.yaw = lerpAngle(entry.yaw, entry.tyaw, s);
      entry.rig.root.position.set(entry.lx, deckH + 0.38, entry.lz);
      entry.rig.body.rotation.y = entry.yaw;
      const sw = entry.spd > 1 ? Math.sin(nowMs * 0.015) * 0.65 : 0;
      entry.rig.legL.rotation.x = sw;
      entry.rig.legR.rotation.x = -sw;
      if (id === localPlayerId) entry.rig.root.visible = false;
      if (id === localPlayerId) myEntry = entry;
    }

    // World position of local player on the moving Walker deck
    const localWorld = new THREE.Vector3(myEntry ? myEntry.lx : 0, deckH + 2.25, myEntry ? myEntry.lz : 2.5);
    walkerRoot.localToWorld(localWorld);

    const cosP = Math.cos(aimPitch), sinP = Math.sin(aimPitch);
    const dirX = Math.sin(camAngle) * cosP;
    const dirY = sinP;
    const dirZ = Math.cos(camAngle) * cosP;

    camera.position.set(localWorld.x, localWorld.y, localWorld.z);
    camera.lookAt(localWorld.x + dirX * 140, localWorld.y + dirY * 140, localWorld.z + dirZ * 140);
    camera.updateMatrixWorld();

    renderer.render(scene, camera);
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  return {
    rebuildDeckModules,
    syncCrew,
    raycastDeck,
    renderExpedition,
    resize
  };
}
