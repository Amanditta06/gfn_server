// =========================================================================
// odnr/clientCinematic.js — High-Detail Post-Login Trailer Cinematic
// Uses REAL game Walkers, REAL PARTS blueprints & REAL world structures!
// Starter Walker (real createStarterBlueprint) fleeing Golden Fortress Bot
// Desert Outpost Village, Radio Towers, Wrecks, Dust Motes & Footstep Puffs
// Mystery 420mm Bertha-X kill -> Smooth reveal of 2-Story Tank Fortress
// Hold [SPACE] for 2.0 seconds to skip
// =========================================================================

import * as THREE from "three";
import {
  ODNR_CONFIG,
  RACK_SLOT_OFFSETS,
  BIOMES,
  PARTS,
  createStarterBlueprint,
  getModulePos,
  getModuleRotRad,
  getDesertHeight
} from "./catalog.js";
import { SFX } from "./clientNet.js";
import { WORLD_BUILDERS as WB } from "./clientWorld.js";

const CINE_SEED = "ODNR_TRAILER_DESERT_02";
const DECK_H = ODNR_CONFIG.deckHeight || 7.2;
const SKIP_HOLD_SEC = 2.0;

const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpLook = new THREE.Vector3();

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / Math.max(0.0001, e1 - e0));
  return t * t * (3 - 2 * t);
}

function findRealPart(pred, fallbackPred = null) {
  const all = Object.values(PARTS);
  return all.find(pred) || (fallbackPred ? all.find(fallbackPred) : null);
}

// ==================== BUILD ENDGAME 2-STORY TANK-ARMORED FORTRESS BLUEPRINT ====================
function createEndgameTankShooterBlueprint() {
  const ts = ODNR_CONFIG.deckTileSize || 3.6;
  const sh = ODNR_CONFIG.storyHeight || 3.4;

  const pPanel   = PARTS.panel_tank      || findRealPart((p) => p.category === "panel");
  const pWall    = PARTS.wall_tank       || findRealPart((p) => p.category === "wall" && p.wallType === "solid");
  const pWin     = PARTS.window_tank     || findRealPart((p) => p.category === "wall" && p.wallType === "window", (p) => p.category === "wall");
  const pShield  = PARTS.windshield_tank || findRealPart((p) => p.category === "wall" && p.wallType === "windshield", (p) => p.category === "wall");
  const pDoor    = PARTS.door_tank       || findRealPart((p) => p.category === "door");
  const pFence   = PARTS.fence_tank      || findRealPart((p) => p.category === "fence");
  const pRoof    = PARTS.roof_tank       || findRealPart((p) => p.category === "roof" && p.roofType !== "hatch");
  const pHatch   = PARTS.roof_hatch_tank || pRoof;
  const pBed     = PARTS.bed_tank        || findRealPart((p) => p.category === "bed");
  const pHelm    = findRealPart((p) => p.category === "helm");
  const pEngine  = findRealPart((p) => p.category === "engine" && p.rarity === "mythic", (p) => p.category === "engine" && p.rarity === "legendary") || findRealPart((p) => p.category === "engine");
  const pGen     = findRealPart((p) => p.category === "generator" && p.rarity === "mythic", (p) => p.category === "generator" && p.rarity === "legendary") || findRealPart((p) => p.category === "generator");
  const pBertha  = PARTS.cannon_bertha_chromium || findRealPart((p) => p.cannonType === "bertha", (p) => p.category === "cannon");
  const pAuto    = findRealPart((p) => p.category === "cannon" && p.cannonType === "auto" && p.rarity === "mythic", (p) => p.category === "cannon" && p.cannonType === "auto");
  const pChest   = findRealPart((p) => p.category === "cargo");
  const pRack    = findRealPart((p) => p.category === "rack");
  const pHorn    = findRealPart((p) => p.category === "horn");
  const pMiniBot = findRealPart((p) => p.category === "cosmetic");
  const pLadExt  = findRealPart((p) => p.category === "ladder" && p.ladderType !== "interior");

  const modules = [];
  let seq = 1;
  const add = (part, lx, ly, lz, rotRad = 0) => {
    if (!part) return;
    modules.push({ uid: `ct_${seq++}`, partId: part.id, lx, ly, lz, rotRad });
  };

  // Floor 0: 3x4 Tank Armor Deck Panels + Roofs
  const xs = [-ts, 0, ts];
  const zs = [-1.5 * ts, -0.5 * ts, 0.5 * ts, 1.5 * ts];
  for (const x of xs) {
    for (const z of zs) {
      add(pPanel, x, 0, z, 0);
      const useHatch = (x === 0 && z === 0.5 * ts);
      add(useHatch ? pHatch : pRoof, x, 0, z, 0);
    }
  }

  // Floor 0: Full Tank Armor Cabin Walls, Windshields, Windows & Armored Door
  add(pShield, 0,   0, -2.0 * ts, 0);
  add(pWall,  -ts,  0, -2.0 * ts, 0);
  add(pWall,   ts,  0, -2.0 * ts, 0);

  add(pDoor,   0,   0,  2.0 * ts, 0);
  add(pWall,  -ts,  0,  2.0 * ts, 0);
  add(pWall,   ts,  0,  2.0 * ts, 0);

  for (const z of zs) {
    const isWin = (z === -0.5 * ts);
    add(isWin ? pWin : pWall, -1.5 * ts, 0, z, Math.PI * 0.5);
    add(isWin ? pWin : pWall,  1.5 * ts, 0, z, Math.PI * 0.5);
  }

  // Floor 0: Interior Systems (Helm, Mythic Engine, Mythic Generator, Chest, Bed, Supply Rack, Ladder)
  add(pHelm,   0,        0, -1.45 * ts, 0);
  add(pEngine, 0,        0,  1.15 * ts, 0);
  add(pGen,   -0.95 * ts, 0,  0.60 * ts, 0);
  add(pBed,    0.95 * ts, 0,  0.60 * ts, 0);
  add(pChest, -0.95 * ts, 0, -0.75 * ts, Math.PI * 0.5);
  add(pRack,   0.95 * ts, 0, -0.75 * ts, -Math.PI * 0.5);
  add(pLadExt, 1.56 * ts, 0,  1.25 * ts, Math.PI * 0.5);

  // Floor 1 (Upper Battle Deck): Tank Armor Fences + BERTHA-X 420mm + Twin Mythic Autocannons + Horn + Mini-Bot!
  add(pFence, -ts, sh, -2.0 * ts, 0);
  add(pFence,  ts, sh, -2.0 * ts, 0);
  add(pFence, -ts, sh,  2.0 * ts, 0);
  add(pFence,  0,  sh,  2.0 * ts, 0);
  add(pFence,  ts, sh,  2.0 * ts, 0);
  for (const z of zs) {
    add(pFence, -1.5 * ts, sh, z, Math.PI * 0.5);
    add(pFence,  1.5 * ts, sh, z, Math.PI * 0.5);
  }

  // Centerpiece Bertha-X 420mm Chromium Siege Mortar on the upper battle deck!
  add(pBertha, 0, sh, -0.95 * ts, 0);
  // Twin flanking Mythic Autocannons
  add(pAuto, -1.0 * ts, sh, -1.25 * ts, 0);
  add(pAuto,  1.0 * ts, sh, -1.25 * ts, 0);
  // Outlaw Musical Horn & Animated Mini-Fortress Bot cosmetic on upper flanks
  add(pHorn,    -1.0 * ts, sh, 0.35 * ts, 0);
  add(pMiniBot,  1.0 * ts, sh, 0.35 * ts, 0);

  return {
    name: "Iron Leviathan",
    legsId: "legs_mythic",
    modules
  };
}

// ==================== ASSEMBLE ANY REAL GAME WALKER FROM BLUEPRINT ====================
function buildRealBlueprintWalker(scene, blueprint, smokeHex, walkerTag, withRackCrates = false) {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  scene.add(root);

  const chassis = new THREE.Group();
  WB.buildTallUnderChassis(chassis);
  root.add(chassis);

  const deckGroup = new THREE.Group();
  root.add(deckGroup);

  const flywheels = [];
  const miniBots = [];
  const helmEntries = [];
  const engineStacks = [];
  let berthaEntry = null;

  for (const mod of (blueprint.modules || [])) {
    const spec = PARTS[mod.partId];
    if (!spec) continue;
    const mp = getModulePos(mod);
    const rot = getModuleRotRad(mod);
    const mg = WB.buildDetailedModuleMesh(mod, spec, walkerTag);
    mg.position.set(mp.lx, DECK_H + (spec.category === "panel" ? 0 : mp.ly), mp.lz);
    mg.rotation.set(0, rot, 0);
    deckGroup.add(mg);

    if (mg.userData.flywheel) flywheels.push(mg.userData.flywheel);
    if (mg.userData.miniBotAnim) miniBots.push(mg.userData.miniBotAnim);
    if (spec.category === "helm") helmEntries.push({ mg, mp, rot });
    if (spec.category === "engine") {
      engineStacks.push(new THREE.Vector3(mp.lx, DECK_H + mp.ly + 4.35, mp.lz + 0.35));
    }
    if (spec.category === "cannon" && spec.cannonType === "bertha") {
      berthaEntry = { mg, mp, rot };
    }
    if (withRackCrates && spec.category === "rack") {
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 0; i < RACK_SLOT_OFFSETS.length; i++) {
        const off = RACK_SLOT_OFFSETS[i];
        const sc = WB.buildSupplyCrateMesh(false);
        sc.position.set(
          mp.lx + off.lx * c + off.lz * s,
          DECK_H + mp.ly + off.ly,
          mp.lz - off.lx * s + off.lz * c
        );
        sc.rotation.set(0, rot, 0);
        deckGroup.add(sc);
      }
    }
  }

  if (engineStacks.length === 0) engineStacks.push(new THREE.Vector3(0, DECK_H + 4.2, 2.2));

  // Real Engine Smoke Plume (owned material -> safe to dispose on cleanup)
  const smokeMat = new THREE.MeshBasicMaterial({ color: smokeHex, transparent: true, opacity: 0.56 });
  const smokeGroup = new THREE.Group();
  root.add(smokeGroup);
  const smokePuffs = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(WB.UNIT_SPH, smokeMat);
    smokeGroup.add(m);
    smokePuffs.push({ mesh: m, off: i / 10 });
  }

  // Real 2-Bone IK Spider Legs from clientWorld.js
  const ik = WB.createSpiderIKSet(scene);

  return {
    root, deckGroup, ik, flywheels, miniBots, helmEntries,
    engineStacks, berthaEntry, smokeMat, smokePuffs,
    players: []
  };
}

function seatRealOutlawAtStation(walkerObj, mp, rot, standBack, pose = "helm") {
  const rig = WB.buildOutlawRig("Outlaw", "cine_p");
  if (rig.tag) rig.tag.visible = false;
  // Hide held gun so both hands visibly grip the Helm or Bertha-X controls
  for (const tm of Object.values(rig.toolMeshes || {})) tm.visible = false;
  if (rig.armL && rig.armR) {
    rig.armL.rotation.x = pose === "helm" ? 0.95 : 0.72;
    rig.armR.rotation.x = pose === "helm" ? 0.55 : 0.42;
  }
  rig.root.position.set(
    mp.lx + Math.sin(rot) * standBack,
    DECK_H + mp.ly,
    mp.lz + Math.cos(rot) * standBack
  );
  rig.body.rotation.y = rot;
  walkerObj.deckGroup.add(rig.root);
  walkerObj.players.push(rig);
  return rig;
}

// ==================== RICH DESERT SCENERY (REAL OUTPOST BUILDINGS, TOWERS, WRECKS & DUNES) ====================
function buildRichCinematicDesert(scene) {
  const bMats = WB.getBiomeMaterials(BIOMES.desert);
  const ownGeos = [];
  const ownMats = [];

  const size = 960;
  const tGeo = new THREE.PlaneGeometry(size, size, 132, 132);
  tGeo.rotateX(-Math.PI * 0.5);
  const pos = tGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(BIOMES.desert.groundLow || "#b88246");
  const cHi  = new THREE.Color(BIOMES.desert.groundHigh || "#e8c182");
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vz = pos.getZ(i);
    const h = getDesertHeight(vx, vz, CINE_SEED);
    pos.setY(i, h);
    cTmp.copy(cLow).lerp(cHi, Math.max(0, Math.min(1, (h + 10) / 20)));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }
  pos.needsUpdate = true;
  tGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  tGeo.computeVertexNormals();
  ownGeos.push(tGeo);

  const terrainMat = new THREE.MeshLambertMaterial({ map: bMats.groundTex, vertexColors: true });
  ownMats.push(terrainMat);
  const terrain = new THREE.Mesh(tGeo, terrainMat);
  scene.add(terrain);

  // Real Desert Outpost Village Ruins flanking the left side of the chase corridor
  const outpostBuildings = [
    { x: -46, z:  18, w: 9.5, d: 8.5, h: 4.8, rotY:  0.42, kind: "house",    doorW: 2.6 },
    { x: -58, z: -12, w: 11.0, d: 9.5, h: 5.4, rotY: 0.78, kind: "workshop", doorW: 2.8 },
    { x: -42, z: -42, w: 7.5, d: 7.5, h: 8.6, rotY:  0.22, kind: "tower",    doorW: 2.4 },
    { x:  52, z: -88, w: 9.2, d: 8.2, h: 4.8, rotY: -0.65, kind: "house",    doorW: 2.6 }
  ];
  for (const b of outpostBuildings) {
    b.y = getDesertHeight(b.x, b.z, CINE_SEED);
    const built = WB.buildFurnishedWorldBuilding(b, bMats);
    scene.add(built.exterior);
    if (built.interior) scene.add(built.interior);
  }

  // Real Red-and-White Iron Radio Towers on ridges
  const towers = [
    { x: -78, z: -64, height: 42, rotY: 0.3, broken: false },
    { x:  74, z: -98, height: 34, rotY: 1.1, broken: true  }
  ];
  for (const rt of towers) {
    rt.y = getDesertHeight(rt.x, rt.z, CINE_SEED);
    scene.add(WB.buildRedWhiteIronTower(rt));
  }

  // Real Wooden Outpost Crane near the village workshop
  const cranePos = { x: -34, z: -26, rotY: 0.55 };
  cranePos.y = getDesertHeight(cranePos.x, cranePos.z, CINE_SEED);
  scene.add(WB.buildDecorativeCrane(cranePos));

  // Real Rusted Fallen Walker Wreck on the desert flank (foreshadowing!)
  const wreckX = 36, wreckZ = -18;
  const wreckY = getDesertHeight(wreckX, wreckZ, CINE_SEED);
  const wg = new THREE.Group();
  wg.position.set(wreckX, wreckY + 1.2, wreckZ);
  wg.rotation.set(0.14, 0.85, 0.28);
  WB.addPart(wg, WB.UNIT_BOX, WB.MAT_RUST_DARK, 0, 2.4, 0, 11.5, 0.9, 13.5);
  WB.addPart(wg, WB.UNIT_BOX, WB.MAT_WW2_OLIVE, -1.5, 4.4, -1.0, 6.2, 3.2, 7.5);
  WB.addPart(wg, WB.UNIT_CYL, WB.MAT_RUST, 2.5, 4.8, 3.5, 0.6, 4.2, 0.6, 0.3, 0, -0.4);
  for (const [lx, lz] of [[-6.5, -5.5], [6.5, -5.5], [-6.5, 5.5], [6.5, 5.5]]) {
    WB.addPart(wg, WB.UNIT_BOX, WB.MAT_RUST_DARK, lx, 1.2, lz, 1.1, 6.2, 1.1, lz > 0 ? 0.8 : -0.8, 0, lx > 0 ? -0.9 : 0.9);
  }
  scene.add(wg);

  // Distant Green Extraction Beacon Beam on the horizon ahead of the fleeing Walker!
  const exX = -14, exZ = -235;
  const exY = getDesertHeight(exX, exZ, CINE_SEED);
  WB.addPart(scene, WB.UNIT_CYL, WB.MAT_BRASS, exX, exY + 5, exZ, 2.4, 10, 2.4);
  const exBeamMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.24, depthWrite: false });
  ownMats.push(exBeamMat);
  WB.addPart(scene, WB.UNIT_CYL, exBeamMat, exX, exY + 85, exZ, 2.2, 170, 2.2);

  // Desert Boulders & Saguaro Cacti framing the chase
  let rng = 246813579;
  const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
  for (let i = 0; i < 82; i++) {
    const x = (rand() - 0.5) * 460;
    const z = (rand() - 0.5) * 460;
    if (Math.abs(x) < 25 && z > -165 && z < 135) continue;
    if (Math.hypot(x - 86, z - 28) < 34) continue;
    if (Math.hypot(x + 48, z + 10) < 34) continue;
    if (Math.hypot(x - wreckX, z - wreckZ) < 18) continue;

    const y = getDesertHeight(x, z, CINE_SEED);
    if (rand() < 0.62) {
      const sc = 3.2 + rand() * 8.2;
      WB.addPart(scene, WB.UNIT_ROCK, bMats.rockMat, x, y + sc * 0.36 - 0.5, z, sc * 1.15, sc * 0.78, sc, 0, rand() * Math.PI * 2, 0);
    } else {
      const h = 4.2 + rand() * 4.0;
      const cg = new THREE.Group();
      cg.position.set(x, y, z);
      cg.rotation.y = rand() * Math.PI * 2;
      WB.addPart(cg, WB.UNIT_CYL, WB.MAT_CACTUS, 0, h * 0.5 - 0.3, 0, 0.58, h, 0.58);
      WB.addPart(cg, WB.UNIT_CYL, WB.MAT_CACTUS, -0.98, h * 0.62, 0, 0.36, 1.7, 0.36, 0, 0, Math.PI * 0.5);
      WB.addPart(cg, WB.UNIT_CYL, WB.MAT_CACTUS, -1.68, h * 0.78, 0, 0.36, 2.0, 0.36);
      WB.addPart(cg, WB.UNIT_CYL, WB.MAT_CACTUS,  0.92, h * 0.48, 0, 0.34, 1.5, 0.34, 0, 0, Math.PI * 0.5);
      WB.addPart(cg, WB.UNIT_CYL, WB.MAT_CACTUS,  1.52, h * 0.64, 0, 0.34, 1.8, 0.34);
      scene.add(cg);
    }
  }

  // Drifting Golden Desert Dust Motes in the air
  const dustCount = 240;
  const dustArr = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustArr[i * 3]     = (rand() - 0.5) * 140;
    dustArr[i * 3 + 1] = 2 + rand() * 34;
    dustArr[i * 3 + 2] = (rand() - 0.5) * 140;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustArr, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xfde68a, size: 0.75, transparent: true, opacity: 0.52 });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);
  ownGeos.push(dustGeo);
  ownMats.push(dustMat);

  return { ownGeos, ownMats, dustPoints, dustGeo, dustCount };
}
// ==================== MAIN EXPORTED CINEMATIC PLAYER ====================
export function playLoginCinematic(onRevealHangar) {
  const overlay = document.createElement("div");
  overlay.id = "odnrCinematicOverlay";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:150;background:#000;overflow:hidden;pointer-events:auto;";

  const cineCanvas = document.createElement("canvas");
  cineCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
  overlay.appendChild(cineCanvas);

  // Widescreen cinema bars
  const barTop = document.createElement("div");
  barTop.style.cssText = "position:absolute;top:0;left:0;right:0;height:7.5vh;background:#000;z-index:2;pointer-events:none;";
  const barBot = document.createElement("div");
  barBot.style.cssText = "position:absolute;bottom:0;left:0;right:0;height:7.5vh;background:#000;z-index:2;pointer-events:none;";
  overlay.appendChild(barTop);
  overlay.appendChild(barBot);

  // Gradual fade curtain
  const curtain = document.createElement("div");
  curtain.style.cssText =
    "position:absolute;inset:0;background:#000;opacity:1;z-index:4;pointer-events:none;";
  overlay.appendChild(curtain);

  // Title card
  const titleWrap = document.createElement("div");
  titleWrap.style.cssText =
    "position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;justify-content:center;align-items:center;" +
    "opacity:0;pointer-events:none;text-align:center;padding:24px;";
  titleWrap.innerHTML =
    `<div style="font-size:clamp(2.1rem,5.8vw,4.6rem);font-weight:900;letter-spacing:0.18em;color:#facc15;` +
    `text-shadow:0 0 34px rgba(234,179,8,0.55),0 6px 22px #000;line-height:1.05;">OUTLAW DESERT</div>` +
    `<div style="margin-top:10px;font-size:clamp(0.95rem,2.1vw,1.55rem);font-weight:900;letter-spacing:0.46em;color:#e2e8f0;` +
    `text-shadow:0 0 18px rgba(212,220,230,0.45),0 3px 10px #000;">NO RETURN</div>`;
  overlay.appendChild(titleWrap);

  // Bottom-right skip hint: Hold [SPACE] for 2.0s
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

  // Isolated Renderer & Golden-Hour Desert Lighting
  const renderer = new THREE.WebGLRenderer({ canvas: cineCanvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc99c63);
  scene.fog = new THREE.FogExp2(0xc99c63, 0.0021);

  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 1500);
  scene.add(new THREE.HemisphereLight(0xfff4da, 0x523c26, 1.38));
  const sun = new THREE.DirectionalLight(0xffe1a8, 1.52);
  sun.position.set(170, 210, 115);
  scene.add(sun);

  const desertEnv = buildRichCinematicDesert(scene);
  const ownMats = [];

  // ==================== REAL ACTOR 1: STARTER PLAYER WALKER (createStarterBlueprint) ====================
  const starterBp = createStarterBlueprint();
  const starter = buildRealBlueprintWalker(scene, starterBp, 0x4ade80, "cine_starter", false);
  if (starter.helmEntries.length > 0) {
    const h0 = starter.helmEntries[0];
    seatRealOutlawAtStation(starter, h0.mp, h0.rot, 1.05, "helm");
    if (h0.mg.userData.leverGroup) h0.mg.userData.leverGroup.rotation.x = -0.95; // Full throttle!
  }

  // ==================== REAL ACTOR 2: YELLOW LEGENDARY FORTRESS BOT ====================
  const botMeta = {
    id: "cine_yellow_bot",
    name: "Aether Juggernaut",
    rarity: "legendary",
    smokeColor: "#facc15",
    hp: 740,
    maxHp: 740
  };
  const botBuilt = WB.buildFortressBotVisual(botMeta);
  if (botBuilt.tag) botBuilt.tag.visible = false;
  scene.add(botBuilt.root);
  const botIK = WB.createSpiderIKSet(scene);

  // Add golden-yellow armored cladding plates onto the real Fortress Bot hull (owned material, zero mutation of WB!)
  const botYellowMat = new THREE.MeshPhongMaterial({ color: "#eab308", specular: 0x713f12, shininess: 30 });
  const botYellowTrim = new THREE.MeshBasicMaterial({ color: "#fde047" });
  ownMats.push(botYellowMat, botYellowTrim);
  WB.addPart(botBuilt.root, WB.UNIT_BOX, botYellowMat,  0,    DECK_H + 2.05, -6.48, 9.8, 3.6, 0.24);
  WB.addPart(botBuilt.root, WB.UNIT_BOX, botYellowMat, -5.42, DECK_H + 2.05,  0,    0.26, 3.5, 11.8);
  WB.addPart(botBuilt.root, WB.UNIT_BOX, botYellowMat,  5.42, DECK_H + 2.05,  0,    0.26, 3.5, 11.8);
  WB.addPart(botBuilt.root, WB.UNIT_BOX, botYellowMat,  0,    DECK_H + 2.05,  6.48, 9.8, 3.5, 0.24);
  WB.addPart(botBuilt.root, WB.UNIT_BOX, botYellowTrim, 0,    DECK_H + 2.25, -6.66, 5.4, 0.56, 0.14);

  // ==================== REAL ACTOR 3: 2-STORY TANK-ARMORED SHOOTER WALKER (BERTHA-X) ====================
  const shooterBp = createEndgameTankShooterBlueprint();
  const shooter = buildRealBlueprintWalker(scene, shooterBp, 0xef4444, "cine_shooter", true);

  // Seat gunner behind the real Bertha-X on the upper deck + pilot at the helm inside the armored cabin
  if (shooter.berthaEntry) {
    seatRealOutlawAtStation(shooter, shooter.berthaEntry.mp, shooter.berthaEntry.rot, 1.52, "gunner");
  }
  if (shooter.helmEntries.length > 0) {
    const h0 = shooter.helmEntries[0];
    seatRealOutlawAtStation(shooter, h0.mp, h0.rot, 1.05, "helm");
  }

  // Residual smoking barrel puffs attached directly to the real Bertha-X barrel
  const muzzleSmokeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.48 });
  ownMats.push(muzzleSmokeMat);
  const muzzlePuffs = [];
  const berthaBarrel = shooter.berthaEntry?.mg?.userData?.barrelPitch || null;
  if (berthaBarrel) {
    berthaBarrel.rotation.x = 0.28;
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(WB.UNIT_SPH, muzzleSmokeMat);
      m.visible = false;
      berthaBarrel.add(m);
      muzzlePuffs.push({ mesh: m, off: i / 6 });
    }
  }

  // ==================== REAL PROJECTILES, EXPLOSIONS & FOOTSTEP DUST PUFFS ====================
  // 1) Yellow Bot warning shot that narrowly misses the fleeing Starter Walker (t = 3.85s -> 4.55s)
  const botWarnShell = WB.buildNavalShellMesh(false, true, "legendary", false);
  botWarnShell.visible = false;
  scene.add(botWarnShell);

  // 2) Real Bertha-X 420mm Chromium kill shot (t = 7.40s -> 8.45s)
  const berthaShell = WB.buildNavalShellMesh(false, false, "chromium", true);
  berthaShell.visible = false;
  scene.add(berthaShell);

  const bursts = [];
  function spawnBurst(pos, colHex, maxScale, lifeSec) {
    const mat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.90 });
    const m = new THREE.Mesh(WB.UNIT_SPH, mat);
    m.position.copy(pos);
    scene.add(m);
    bursts.push({ mesh: m, mat, age: 0, maxScale, lifeSec, riseSpd: 0 });
  }

  function spawnSandDust(x, y, z, scale = 2.6) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xd9b382, transparent: true, opacity: 0.46 });
    const m = new THREE.Mesh(WB.UNIT_SPH, mat);
    m.position.set(x, y + 0.45, z);
    scene.add(m);
    bursts.push({ mesh: m, mat, age: 0, maxScale: scale, lifeSec: 0.72, riseSpd: 2.1 });
  }

  // ==================== KINEMATIC CHOREOGRAPHY STATE ====================
  const stPos  = { x: 0,  z: 46, vz: -18.5 };
  const botPos = { x: 0,  z: 88, vz: -16.8, alive: true, collapseT: 0, deadX: 0, deadZ: 0 };
  const shPos  = { x: 92, z: 24, vx: 0, vz: 0, yaw: 0 };

  const warnStart = new THREE.Vector3();
  const warnEnd   = new THREE.Vector3();
  const warnPos   = new THREE.Vector3();
  const warnPrev  = new THREE.Vector3();

  const shellStart = new THREE.Vector3();
  const shellEnd   = new THREE.Vector3();
  const shellPos   = new THREE.Vector3();
  const shellPrev  = new THREE.Vector3();

  let warnFired = false;
  let warnHit = false;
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
    SFX.updateWind(true, 0.14);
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
      shooter.smokeMat.dispose();
      if (botBuilt.smokeMat) botBuilt.smokeMat.dispose();
      if (botBuilt.tag?.material) {
        if (botBuilt.tag.material.map) botBuilt.tag.material.map.dispose();
        botBuilt.tag.material.dispose();
      }
      for (const pRig of [...starter.players, ...shooter.players]) {
        if (pRig.tag?.material) {
          if (pRig.tag.material.map) pRig.tag.material.map.dispose();
          pRig.tag.material.dispose();
        }
      }
      for (const g of desertEnv.ownGeos) g.dispose();
      for (const m of desertEnv.ownMats) m.dispose();
      for (const m of ownMats) m.dispose();
      renderer.dispose();
    } catch (e) {}

    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function animateWalkerSmoke(walkerObj, nowSec, height, drift) {
    for (let i = 0; i < walkerObj.smokePuffs.length; i++) {
      const p = walkerObj.smokePuffs[i];
      const st = walkerObj.engineStacks[i % walkerObj.engineStacks.length];
      const cyc = (nowSec * 0.42 + p.off) % 1;
      p.mesh.position.set(
        st.x + Math.sin(cyc * 6.5 + i) * (1.0 + cyc * drift),
        st.y + cyc * height,
        st.z + cyc * 2.4
      );
      p.mesh.scale.setScalar(0.62 + cyc * 2.5);
    }
  }

  function animate(nowMs) {
    if (finishing) return;
    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    // 1. Hold [SPACE] for 2.0 seconds to skip
    if (!skipMode && !hangarRevealed) {
      if (spaceHeld) skipHoldSec = Math.min(SKIP_HOLD_SEC, skipHoldSec + dt);
      else skipHoldSec = Math.max(0, skipHoldSec - dt * 2.8);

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

    // 2. Curtain & Game Title Timeline
    // 0.0 -> 1.2s: fade in from black
    // 18.2 -> 20.4s: gradually darken while Tank Walker approaches fallen Yellow Bot
    // 19.6 -> 21.2s: "OUTLAW DESERT: NO RETURN" gradually appears
    // 21.2 -> 22.2s: title holds for 1 full second
    // 22.2 -> 23.4s: title gradually fades back to black
    // 23.4 -> 25.0s: reveal Hangar underneath and gradually brighten into menu/hangar
    if (t >= 23.4) {
      triggerRevealHangar();
      const rev = smoothstep(23.4, 25.0, t);
      curtain.style.opacity = String(1 - rev);
      titleWrap.style.opacity = "0";
      if (t >= 25.1) cleanupAndEnd();
      return;
    }

    let curtainAlpha = 0;
    if (t < 1.2) curtainAlpha = 1 - smoothstep(0.0, 1.2, t);
    else if (t >= 18.2) curtainAlpha = smoothstep(18.2, 20.4, t);
    curtain.style.opacity = String(curtainAlpha);

    let titleAlpha = 0;
    if (t >= 19.6 && t < 21.2) titleAlpha = smoothstep(19.6, 21.2, t);
    else if (t >= 21.2 && t <= 22.2) titleAlpha = 1;
    else if (t > 22.2 && t < 23.4) titleAlpha = 1 - smoothstep(22.2, 23.4, t);
    titleWrap.style.opacity = String(titleAlpha);

    // 3. Step Real Actors + Real 2-Bone IK + Sand Dust Puffs
    const onStepEffect = (fx, fy, fz) => {
      if (t < 20.2) spawnSandDust(fx, fy, fz, 2.5);
      if ((nowMs - lastStepSfxMs) > 210 && t < 20.0) {
        lastStepSfxMs = nowMs;
        safePlaySfx("pata_ext", fx, fy, fz);
      }
    };

    // Real Starter Walker flees along -Z and escapes off-screen after the bot is hit
    const starterSpd = t > 8.5 ? 23.5 : 18.5;
    stPos.vz = -starterSpd;
    stPos.z += stPos.vz * dt;
    stPos.x = Math.sin(t * 0.62) * 2.6;
    const stY = getDesertHeight(stPos.x, stPos.z, CINE_SEED);
    starter.root.position.set(stPos.x, stY, stPos.z);
    starter.root.rotation.set(0, -Math.cos(t * 0.62) * 0.075, 0);
    for (const h of starter.helmEntries) {
      if (h.mg.userData.wheelGroup) h.mg.userData.wheelGroup.rotation.z = Math.sin(t * 3.8) * 0.72;
    }
    for (const fw of starter.flywheels) fw.rotation.z += dt * 5.0;
    WB.solveIKSet(starter.ik, starter.root, dt, 0, stPos.vz, CINE_SEED, false, t < 11.5 ? onStepEffect : null, false, 20, null, camera.position, true);
    animateWalkerSmoke(starter, t, 16, 2.4);

    // Real Yellow Fortress Bot chases, fires a near-miss cannon shell, then gets blasted!
    if (botPos.alive) {
      botPos.z += botPos.vz * dt;
      botPos.x = Math.sin(t * 0.45) * 1.4;
      const by = getDesertHeight(botPos.x, botPos.z, CINE_SEED);
      botBuilt.root.position.set(botPos.x, by, botPos.z);
      botBuilt.root.rotation.set(0, 0, 0);
      WB.solveIKSet(botIK, botBuilt.root, dt, 0, botPos.vz, CINE_SEED, false, onStepEffect, false, 16, null, camera.position, true);
      for (let i = 0; i < botBuilt.smokePuffs.length; i++) {
        const sp = botBuilt.smokePuffs[i];
        const cyc = (t * 0.40 + sp.offset) % 1;
        sp.mesh.position.set(
          botBuilt.stackPos.x + Math.sin(cyc * 6 + i) * (1.2 + cyc * 3.2),
          botBuilt.stackPos.y + cyc * 21.0,
          botBuilt.stackPos.z + cyc * 3.0
        );
        sp.mesh.scale.setScalar(0.72 + cyc * 2.8);
      }
    } else {
      botPos.collapseT = Math.min(1, botPos.collapseT + dt * 0.90);
      const drop = botPos.collapseT * botPos.collapseT;
      const by = getDesertHeight(botPos.deadX, botPos.deadZ, CINE_SEED);
      botBuilt.root.position.set(botPos.deadX, by - drop * (DECK_H * 0.66), botPos.deadZ);
      botBuilt.root.rotation.set(0.24 * drop, 0.14 * drop, -0.44 * drop);
      WB.solveIKSet(botIK, botBuilt.root, dt, 0, 0, CINE_SEED, false, null, true);
      botBuilt.smokeMat.color.set("#18181b");
      for (let i = 0; i < botBuilt.smokePuffs.length; i++) {
        const sp = botBuilt.smokePuffs[i];
        const cyc = (t * 0.26 + sp.offset) % 1;
        sp.mesh.position.set(
          botBuilt.stackPos.x + Math.sin(cyc * 5 + i) * (1.0 + cyc * 2.6),
          botBuilt.stackPos.y + cyc * 15.0,
          botBuilt.stackPos.z + cyc * 2.0
        );
        sp.mesh.scale.setScalar(0.85 + cyc * 2.5);
      }
    }

    // Yellow Bot warning cannon shot (t = 3.85s -> misses right beside Starter Walker at t = 4.55s!)
    if (t >= 3.85 && !warnFired) {
      warnFired = true;
      const by = getDesertHeight(botPos.x, botPos.z, CINE_SEED);
      warnStart.set(botPos.x - 2.6, by + DECK_H + 5.3, botPos.z - 5.2);
      const missZ = stPos.z + stPos.vz * 0.70 - 3.0;
      const missX = stPos.x - 10.5;
      warnEnd.set(missX, getDesertHeight(missX, missZ, CINE_SEED) + 0.4, missZ);
      warnPos.copy(warnStart);
      warnPrev.copy(warnStart);
      botWarnShell.visible = true;
      safePlaySfx("can", warnStart.x, warnStart.y, warnStart.z);
    }
    if (warnFired && !warnHit) {
      const f = clamp01((t - 3.85) / 0.70);
      warnPrev.copy(warnPos);
      warnPos.lerpVectors(warnStart, warnEnd, f);
      warnPos.y += Math.sin(f * Math.PI) * 3.8;
      botWarnShell.position.copy(warnPos);
      tmpDir.subVectors(warnPos, warnPrev);
      if (tmpDir.lengthSq() > 0.0001) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        botWarnShell.quaternion.copy(tmpQuat);
      }
      if (f >= 1) {
        warnHit = true;
        botWarnShell.visible = false;
        spawnBurst(warnEnd, 0xf97316, 7.2, 0.45);
        spawnSandDust(warnEnd.x, warnEnd.y, warnEnd.z, 8.0);
        safePlaySfx("blast", warnEnd.x, warnEnd.y, warnEnd.z);
      }
    }

    // Mystery Bertha-X 420mm Chromium Kill Shot (t = 7.40s -> direct hit at t = 8.45s!)
    if (t >= 7.40 && !shotFired) {
      shotFired = true;
      const shY = getDesertHeight(shPos.x, shPos.z, CINE_SEED);
      shellStart.set(shPos.x, shY + DECK_H + 5.6, shPos.z);
      const impactZ = botPos.z + botPos.vz * (8.45 - t);
      const impactY = getDesertHeight(botPos.x, impactZ, CINE_SEED) + DECK_H + 2.4;
      shellEnd.set(botPos.x, impactY, impactZ);
      shellPos.copy(shellStart);
      shellPrev.copy(shellStart);
      berthaShell.visible = true;
      safePlaySfx("bertha_fire", shellStart.x, shellStart.y, shellStart.z);
    }
    if (shotFired && !botHitTriggered) {
      const flight = clamp01((t - 7.40) / 1.05);
      shellPrev.copy(shellPos);
      shellPos.lerpVectors(shellStart, shellEnd, flight);
      shellPos.y += Math.sin(flight * Math.PI) * 29.0;
      berthaShell.position.copy(shellPos);
      tmpDir.subVectors(shellPos, shellPrev);
      if (tmpDir.lengthSq() > 0.0001) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(UP_Y, tmpDir);
        berthaShell.quaternion.copy(tmpQuat);
      }
      if (flight >= 1) {
        botHitTriggered = true;
        berthaShell.visible = false;
        botPos.alive = false;
        botPos.deadX = botPos.x;
        botPos.deadZ = botPos.z;
        spawnBurst(shellEnd, 0xe2e8f0, 18.0, 0.72);
        spawnBurst(shellEnd, 0xf97316, 13.5, 0.56);
        spawnBurst(shellEnd, 0xfacc15, 9.5,  0.42);
        spawnSandDust(botPos.deadX, getDesertHeight(botPos.deadX, botPos.deadZ, CINE_SEED), botPos.deadZ, 12.0);
        safePlaySfx("bertha_blast", shellEnd.x, shellEnd.y, shellEnd.z);
        safePlaySfx("destroyed", shellEnd.x, shellEnd.y, shellEnd.z);
      }
    }

    // Real 2-Story Tank-Armored Shooter Walker: waits on ridge, then marches toward fallen bot!
    const tgtX = botPos.alive ? botPos.x : botPos.deadX;
    const tgtZ = botPos.alive ? (botPos.z - 22) : botPos.deadZ;
    const toDx = tgtX - shPos.x;
    const toDz = tgtZ - shPos.z;
    const toDist = Math.hypot(toDx, toDz) || 1;
    shPos.yaw = Math.atan2(-toDx, -toDz);

    if (t >= 15.2 && toDist > 26) {
      const marchSpd = 12.8 * smoothstep(15.2, 16.4, t);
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

    for (const fw of shooter.flywheels) fw.rotation.z += dt * 5.2;
    for (const mb of shooter.miniBots) WB.animateMiniFortressBot(mb, nowMs);
    if (berthaBarrel) {
      const recoil = shotFired ? Math.max(0, 1 - (t - 7.40) * 1.5) : 0;
      berthaBarrel.position.z = 0.04 + recoil * 0.42;
      if (shotFired && t < 19.6) {
        for (let i = 0; i < muzzlePuffs.length; i++) {
          const mp = muzzlePuffs[i];
          mp.mesh.visible = true;
          const cyc = (t * 0.55 + mp.off) % 1;
          mp.mesh.position.set(Math.sin(cyc * 5 + i) * 0.28, cyc * 2.2, -1.55 - cyc * 1.35);
          mp.mesh.scale.setScalar(0.28 + cyc * 0.85);
        }
      }
    }
    WB.solveIKSet(shooter.ik, shooter.root, dt, shPos.vx, shPos.vz, CINE_SEED, false, t >= 15.0 ? onStepEffect : null, false, 16, null, camera.position, true);
    animateWalkerSmoke(shooter, t, 19, 2.8);

    // Step Explosions & Sand Dust Puffs
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.age += dt;
      const u = b.age / b.lifeSec;
      if (u >= 1) {
        scene.remove(b.mesh);
        b.mat.dispose();
        bursts.splice(i, 1);
      } else {
        b.mesh.scale.setScalar(0.6 + u * b.maxScale);
        if (b.riseSpd) b.mesh.position.y += b.riseSpd * dt;
        b.mat.opacity = (1 - u) * (b.riseSpd ? 0.44 : 0.90);
      }
    }

    // 4. Multi-Angle Trailer Camera Choreography
    const shake =
      (botHitTriggered && t < 9.5) ? (1 - clamp01((t - 8.45) / 1.05)) * 1.45
      : (warnHit && t < 5.1) ? (1 - clamp01((t - 4.55) / 0.55)) * 0.65
      : 0;
    const shOffX = shake ? (Math.random() - 0.5) * shake : 0;
    const shOffY = shake ? (Math.random() - 0.5) * shake : 0;

    if (t < 3.4) {
      // ANGLE 1: Low wide tracking shot of Real Starter Walker fleeing Yellow Fortress Bot past Desert Outpost
      const u = t / 3.4;
      const midZ = (stPos.z + botPos.z) * 0.5;
      const cx = -35 + u * 6;
      const cz = midZ - 14 + u * 16;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 11.5;
      camera.position.set(cx, cy, cz);
      tmpLook.set(0, DECK_H + 2.5, midZ - 4);
    } else if (t < 6.2) {
      // ANGLE 2: Close-up on Starter Walker deck (Player gripping real Helm + Bot's near-miss blast!)
      const u = (t - 3.4) / 2.8;
      const cx = stPos.x + 8.6 - u * 2.8;
      const cz = stPos.z - 10.6 + u * 1.4;
      const cy = stY + DECK_H + 4.3 - u * 0.5;
      camera.position.set(cx + shOffX, cy + shOffY, cz);
      tmpLook.set(stPos.x, stY + DECK_H + 2.1, stPos.z + 11);
    } else if (t < 11.2) {
      // ANGLE 3: Front-left chase angle -> Yellow Bot struck by mystery 420mm Bertha-X shot & collapses while Starter flees!
      const u = (t - 6.2) / 5.0;
      const focusZ = botPos.alive ? botPos.z : botPos.deadZ;
      const cx = -28 - u * 6;
      const cz = focusZ - 32 + u * 10;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 13.5 + u * 2.5;
      camera.position.set(cx + shOffX, cy + shOffY, cz);
      const lookZ = t < 9.2 ? focusZ - 8 : focusZ - 2;
      tmpLook.set(0, getDesertHeight(0, focusZ, CINE_SEED) + DECK_H + 1.5, lookZ);
    } else if (t < 15.8) {
      // ANGLE 4: Smooth cinematic pan from smoking fallen Bot -> REVEALS 2-Story Tank-Armored Walker & Bertha-X!
      const u = smoothstep(11.2, 15.8, t);
      const bx = botPos.deadX, bz = botPos.deadZ;
      const by = getDesertHeight(bx, bz, CINE_SEED);

      const startCamX = bx - 24, startCamZ = bz - 16, startCamY = by + 13.5;
      const endCamX   = shPos.x - 24, endCamZ = shPos.z - 23, endCamY = shY + DECK_H + 10.5;
      camera.position.set(
        startCamX + (endCamX - startCamX) * u,
        startCamY + (endCamY - startCamY) * u,
        startCamZ + (endCamZ - startCamZ) * u
      );

      const startLookX = bx, startLookY = by + 4.5, startLookZ = bz - 18;
      const endLookX   = shPos.x, endLookY = shY + DECK_H + 4.4, endLookZ = shPos.z;
      tmpLook.set(
        startLookX + (endLookX - startLookX) * u,
        startLookY + (endLookY - startLookY) * u,
        startLookZ + (endLookZ - startLookZ) * u
      );
    } else {
      // ANGLE 5: Heroic low tracking shot as Tank-Armored Shooter marches toward fallen Bot (gradually fading to dark)
      const u = smoothstep(15.8, 20.6, t);
      const bx = botPos.deadX, bz = botPos.deadZ;
      const midX = shPos.x * 0.65 + bx * 0.35;
      const midZ = shPos.z * 0.65 + bz * 0.35;
      const cx = shPos.x - 25 - u * 10;
      const cz = shPos.z - 27 + u * 8;
      const cy = getDesertHeight(cx, cz, CINE_SEED) + 9.4 + u * 4.5;
      camera.position.set(cx, cy, cz);
      tmpLook.set(midX, shY + DECK_H + 3.6, midZ);
    }

    // Keep floating golden desert dust motes drifting around camera
    desertEnv.dustPoints.position.set(camera.position.x, 0, camera.position.z);
    const dArr = desertEnv.dustGeo.attributes.position.array;
    for (let i = 0; i < desertEnv.dustCount; i++) {
      dArr[i * 3] -= 6.5 * dt;
      if (dArr[i * 3] < -70) dArr[i * 3] += 140;
    }
    desertEnv.dustGeo.attributes.position.needsUpdate = true;

    camera.lookAt(tmpLook);
    try {
      const fwd = tmpDir.subVectors(tmpLook, camera.position).normalize();
      SFX.updateListener(camera.position.x, camera.position.y, camera.position.z, fwd.x, fwd.y, fwd.z);
    } catch (e) {}

    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(animate);
}
