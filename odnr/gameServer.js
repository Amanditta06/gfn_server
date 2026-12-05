// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// Shared Squad Beds • Multi-Owner Claiming (10s Enemy / 5s Teammate)
// Live Auto-Respawn on Repair • Up to 4 Stolen Walkers Extraction & Hangar Swap
// Full Anti-Cheat: Authoritative Gun Raycast, Anti-Speed/NoClip/Fly, Anti-ESP
// Zero-Lag Supply Crate Transfers ([R]/[T]) & Castle Vault Heist ([Hold F])
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  ODNR_CONFIG,
  RACK_SLOT_OFFSETS,
  SUPPLY_FILTER_ORDER,
  SUPPLY_FILTERS,
  BIOMES,
  PARTS,
  ITEMS,
  RARITIES,
  RARITY_ORDER,
  SCRAPS,
  SCRAP_ORDER,
  OUTLAW_PASS,
  getOutlawPassProgress,
  isRarityCraftable,
  getItemDef,
  getHighestRarityOfItems,
  estimateTransferableUnits,
  transferOneSupplyStep,
  addItemToSlots,
  removeSlotQty,
  splitSlotInArray,
  splitEmergencyRetreatLoot,
  createStarterBlueprint,
  createStarterPartInventory,
  createStarterHangarStash,
  computeWalkerStats,
  countBlueprintParts,
  getModulePos,
  getModuleRotRad,
  getPartLocalBox,
  testModuleCollision,
  isPlayerBlockedByModules,
  getWalkerFloorHeightAt,
  resolveOnFootBuildingCollision,
  resolveKingdomWallCollision,
  resolveKingdomRampCollision,
  hasWorldLineOfSight,
  clampCannonRelativeYaw,
  getWalkerFootprint,
  getDesertHeight,
  generateProceduralDesertWorld
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "ODNR_SEASON_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 11.5;
const SPRINT_SPEED = 17.5;
const CARRY_WALK_SPEED = 5.4;
const CARRY_SPRINT_SPEED = 7.6;
const PLAYER_ACCEL = 8.5;
const JUMP_VEL = 10.6;
const CARRY_JUMP_VEL = 8.4;
const GRAVITY = 26.0;
const SEASON_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_HANGAR_WALKERS = 3;

// Squad storm & solo server transfer tuning
const STORM_RAMP_MS = 60 * 1000;
const STORM_MAX_DPS = 2.2;
const TRANSFER_FOG_MS = 4600;

// Collision audio tuning
const COLL_MIN_NORMAL_SPEED = 6.5;
const COLL_MIN_HEADON_RATIO = 0.65;
const COLL_COOLDOWN_MS = 900;

// Splash / area damage tuning
const HEAVY_SPLASH_RADIUS  = 5.5;
const AUTO_SPLASH_RADIUS   = HEAVY_SPLASH_RADIUS * 0.40;
const BERTHA_SPLASH_RADIUS = HEAVY_SPLASH_RADIUS * 3.0;
const HUMAN_SPLASH_RADIUS  = ODNR_CONFIG.humanSplashRadius || (ODNR_CONFIG.deckTileSize * 3);
const STRUCTURE_CATS = new Set(["panel", "wall", "door", "roof", "fence", "stairs"]);
const GUN_BLOCK_CATS = new Set(["panel", "roof", "engine", "generator", "cargo"]);

// Progressive transfer step intervals & grace against stale exp_input packets
const SUPPLY_TRANSFER_STEP_MS = 145;
const VAULT_TRANSFER_STEP_MS  = 150;
const HOLD_KEY_GRACE_MS       = 300;

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js",
  "clientCinematic.js"
]);

const ALLOWED_AUDIO_EXT = /\.(ogg|mp3|wav)$/i;

const BOT_NAMES = [
  "Ironclad Warden",
  "Brass Citadel",
  "Dreadnought Marauder",
  "Aether Juggernaut",
  "Rustfang Titan"
];

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|ODNR_AUTH_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ==================== MULTI-OWNER BED HELPERS ====================
function getBedOwnerList(wk, modUid) {
  if (!wk || !wk.bedOwners) return [];
  const raw = wk.bedOwners[modUid];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) return [raw];
  return [];
}

function isBedOwnedBy(wk, modUid, nameLower) {
  return Boolean(nameLower && getBedOwnerList(wk, modUid).includes(nameLower));
}

function isWalkerClaimedBySquad(wk, squadHomeWalkerId) {
  if (!wk || wk.destroyed || !squadHomeWalkerId) return false;
  for (const m of (wk.blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec || spec.category !== "bed") continue;
    if ((wk.moduleHps?.[m.uid] ?? spec.hp) <= 0) continue;
    if (wk.bedSquadId?.[m.uid] === squadHomeWalkerId && getBedOwnerList(wk, m.uid).length > 0) {
      return true;
    }
  }
  return false;
}

function isPlayerBlockedOnDeck(lx, ly, lz, wk, radius = 0.35) {
  let stairsTop = null;
  for (const m of (wk.blueprint.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec || spec.category !== "stairs") continue;
    if ((wk.moduleHps[m.uid] ?? spec.hp) <= 0) continue;
    const box = getPartLocalBox(m);
    if (!box) continue;
    const baseY = getModulePos(m).ly;
    const topY = baseY + ODNR_CONFIG.storyHeight;
    if (
      lx >= box.minX - 0.88 && lx <= box.maxX + 0.88 &&
      lz >= box.minZ - 0.88 && lz <= box.maxZ + 0.88 &&
      ly >= baseY + 1.45 && ly <= topY + 0.70
    ) {
      stairsTop = stairsTop === null ? topY : Math.max(stairsTop, topY);
    }
  }

  if (stairsTop === null) {
    return isPlayerBlockedByModules(lx, ly, lz, wk.blueprint, wk.moduleHps, wk.doorStates, radius);
  }

  const filteredMods = (wk.blueprint.modules || []).filter((m) => {
    const spec = PARTS[m.partId];
    if (!spec) return true;
    if (spec.category === "wall" || spec.category === "door" || spec.category === "fence") {
      const mBaseY = getModulePos(m).ly;
      const mTopY = mBaseY + (spec.category === "fence" ? 1.05 : ODNR_CONFIG.wallHeight);
      if (mTopY <= stairsTop - 0.05) return false;
    }
    return true;
  });

  return isPlayerBlockedByModules(
    lx, ly, lz,
    { ...wk.blueprint, modules: filteredMods },
    wk.moduleHps,
    wk.doorStates,
    radius
  );
}

// ==================== ANTI-CHEAT: AUTHORITATIVE GUN RAYCAST & COVER ====================
function hasWalkerGunLineOfSight(ox, oy, oz, tx, ty, tz, w) {
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1.4) return true;
  const ux = dx / dist, uy = dy / dist, uz = dz / dist;

  for (const wk of w.walkers.values()) {
    if (wk.destroyed) continue;
    const rad = (wk.footprint?.collisionRadius || 16) + 4.5;
    const rx = wk.x - ox;
    const ry = (wk.y + ODNR_CONFIG.deckHeight + 3.0) - oy;
    const rz = wk.z - oz;
    const proj = rx * ux + ry * uy + rz * uz;
    if (proj < -rad || proj > dist + rad) continue;

    const px0 = ox + ux * proj - wk.x;
    const pz0 = oz + uz * proj - wk.z;
    if (px0 * px0 + pz0 * pz0 > rad * rad) continue;

    const tStart = Math.max(0.85, proj - rad);
    const tEnd = Math.min(dist - 0.65, proj + rad);
    if (tEnd <= tStart) continue;

    const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
    const mods = wk.blueprint?.modules || [];
    for (let t = tStart; t <= tEnd; t += 0.72) {
      const wx = ox + ux * t, wy = oy + uy * t, wz = oz + uz * t;
      const relX = wx - wk.x, relZ = wz - wk.z;
      const lx = relX * c - relZ * sn;
      const lz = relX * sn + relZ * c;
      const ly = wy - (wk.y + ODNR_CONFIG.deckHeight);
      if (ly < -1.0 || ly > 15.0) continue;

      for (let i = 0; i < mods.length; i++) {
        const mod = mods[i];
        const spec = PARTS[mod.partId];
        if (!spec) continue;
        const blocksBullet =
          GUN_BLOCK_CATS.has(spec.category) ||
          (spec.category === "wall" && spec.wallType === "solid") ||
          (spec.category === "door" && !wk.doorStates[mod.uid]);
        if (!blocksBullet) continue;
        if ((wk.moduleHps[mod.uid] ?? spec.hp) <= 0) continue;
        if (testModuleCollision(lx, ly, lz, mod, 0.08, 0.08, false, true, true)) return false;
      }
    }
  }
  return true;
}

function rayHitsVerticalTarget(ox, oy, oz, ux, uy, uz, tx, tz, tyBot, tyTop, radius, maxRange) {
  const cy = (tyBot + tyTop) * 0.5;
  const hLenSq = ux * ux + uz * uz;
  const t3d = (tx - ox) * ux + (cy - oy) * uy + (tz - oz) * uz;
  const tHoriz = hLenSq > 1e-5 ? (((tx - ox) * ux + (tz - oz) * uz) / hLenSq) : t3d;

  for (const rawT of [tHoriz, t3d]) {
    if (rawT < 0.4 || rawT > maxRange) continue;
    const px = ox + ux * rawT;
    const py = oy + uy * rawT;
    const pz = oz + uz * rawT;
    if (Math.hypot(px - tx, pz - tz) <= radius && py >= tyBot && py <= tyTop) {
      return rawT;
    }
  }
  return -1;
}

function findAuthoritativeGunHit(w, shooterState, ox, oy, oz, aimYaw, aimPitch, maxRange) {
  const cp = Math.cos(aimPitch), sp = Math.sin(aimPitch);
  const ux = -Math.sin(aimYaw) * cp;
  const uy = sp;
  const uz = -Math.cos(aimYaw) * cp;

  let best = null;
  const consider = (kind, id, t) => {
    if (t > 0 && (!best || t < best.t)) {
      best = { kind, id, t, hx: ox + ux * t, hy: oy + uy * t, hz: oz + uz * t };
    }
  };

  for (const ps of w.players.values()) {
    if (ps.dead || ps.id === shooterState.id || ps.homeWalkerId === shooterState.homeWalkerId) continue;
    const t = rayHitsVerticalTarget(ox, oy, oz, ux, uy, uz, ps.wx, ps.wz, ps.wy - 0.15, ps.wy + 2.55, 0.88, maxRange);
    consider("player", ps.id, t);
  }
  for (const npc of w.npcs.values()) {
    if (!npc.alive) continue;
    const t = rayHitsVerticalTarget(ox, oy, oz, ux, uy, uz, npc.x, npc.z, npc.y - 0.15, npc.y + 2.55, 0.88, maxRange);
    consider("npc", npc.id, t);
  }
  for (const bot of w.bots.values()) {
    if (!bot.alive) continue;
    const t = rayHitsVerticalTarget(ox, oy, oz, ux, uy, uz, bot.x, bot.z, bot.y + 2.5, bot.y + ODNR_CONFIG.deckHeight + 8.5, bot.radius + 0.8, maxRange);
    consider("bot", bot.id, t);
  }

  if (!best) return null;
  if (!hasWorldLineOfSight(ox, oy, oz, best.hx, best.hy, best.hz, w)) return null;
  if (!hasWalkerGunLineOfSight(ox, oy, oz, best.hx, best.hy, best.hz, w)) return null;
  return best;
}

function getWalkerSplashCover(wk, sx, sy, sz, tx, ty, tz, ignoreModUid, hpSnap, isBertha = false) {
  const mods = wk.blueprint.modules || [];
  let mult = 1.0;
  const steps = isBertha ? 16 : 12;

  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const px = sx + (tx - sx) * t;
    const py = sy + (ty - sy) * t;
    const pz = sz + (tz - sz) * t;

    for (let i = 0; i < mods.length; i++) {
      const m = mods[i];
      if (ignoreModUid && m.uid === ignoreModUid) continue;
      const spec = PARTS[m.partId];
      if (!spec) continue;
      const hp = hpSnap ? (hpSnap[m.uid] ?? spec.hp) : (wk.moduleHps[m.uid] ?? spec.hp);
      if (hp <= 0) continue;

      const isOpen = Boolean(wk.doorStates[m.uid]);
      if (testModuleCollision(px, py, pz, m, 0.05, 0.05, isOpen, true, true)) {
        if (STRUCTURE_CATS.has(spec.category)) {
          if (spec.material === "tank") return 0;
          if (!isBertha) {
            if (spec.material === "metal") return 0;
            if (0.35 < mult) mult = 0.35;
          }
        } else if (!isBertha && 0.65 < mult) {
          mult = 0.65;
        }
      }
    }
  }
  return mult;
}

// ==================== FLEET, PERMANENT ITEMS, REPAIR, REBUILD & REFUND HELPERS ====================
function createStarterLoadout() {
  return [
    { itemId: "ammo_heavy_common", qty: 15 },
    { itemId: "ammo_auto_common", qty: 30 },
    { itemId: "food_common", qty: 2 },
    { itemId: "med_common", qty: 2 },
    { itemId: "scrap_metal", qty: 10 },
    { itemId: "scrap_wood", qty: 10 }
  ];
}

function createStarterWalkerEntry(id = "hw_1") {
  return {
    id,
    blueprint: createStarterBlueprint(),
    chestLoadout: [
      { itemId: "scrap_metal", qty: 12 },
      { itemId: "scrap_wood", qty: 12 },
      { itemId: "ammo_heavy_common", qty: 15 },
      { itemId: "ammo_auto_common", qty: 30 }
    ],
    rackCrates: 0,
    moduleHps: {},
    destroyed: false
  };
}

function createFreshProfile() {
  const starterHw = createStarterWalkerEntry("hw_1");
  return {
    credits: 250,
    hangarStash: createStarterHangarStash(),
    playerLoadout: createStarterLoadout(),
    partInventory: createStarterPartInventory(),
    walkers: [starterHw],
    selectedWalkerId: starterHw.id,
    outlawPass: { xp: 0, claimedLevels: [] },
    stats: { expeditions: 0, extracted: 0, botsDestroyed: 0 }
  };
}

function ensurePermanentPartsFloor(acc) {
  if (!acc || !acc.profile) return;
  if (!acc.permanentParts || typeof acc.permanentParts !== "object") acc.permanentParts = {};
  const inv = acc.profile.partInventory || (acc.profile.partInventory = {});
  for (const [pid, minQty] of Object.entries(acc.permanentParts)) {
    const q = Math.max(0, Math.floor(Number(minQty) || 0));
    if (q > 0 && PARTS[pid] && (inv[pid] || 0) < q) {
      inv[pid] = q;
    }
  }
}

function getScrapCountsFromStash(stash) {
  const out = {};
  for (const k of SCRAP_ORDER) {
    out[k] = Math.max(0, Number(stash?.[SCRAPS[k].itemId]) || 0);
  }
  return out;
}

function hasScrapCost(stash, cost) {
  for (const [k, qty] of Object.entries(cost || {})) {
    if (!qty) continue;
    const itemId = SCRAPS[k]?.itemId;
    if (!itemId || (stash[itemId] || 0) < qty) return false;
  }
  return true;
}

function spendScrapCost(stash, cost) {
  for (const [k, qty] of Object.entries(cost || {})) {
    if (!qty) continue;
    const itemId = SCRAPS[k]?.itemId;
    if (!itemId) continue;
    stash[itemId] = Math.max(0, (stash[itemId] || 0) - qty);
    if (stash[itemId] <= 0) delete stash[itemId];
  }
}

function formatMissingScraps(stash, cost) {
  const miss = [];
  for (const [k, qty] of Object.entries(cost || {})) {
    if (!qty) continue;
    const itemId = SCRAPS[k]?.itemId;
    const have = stash[itemId] || 0;
    if (have < qty) miss.push(`${SCRAPS[k]?.name || k} (${have}/${qty})`);
  }
  return miss.join(", ");
}

function getEquivalentCraftCost(spec) {
  if (!spec) return {};
  if (spec.craft) return { ...spec.craft };
  const targetCannonType = spec.cannonType === "bertha" ? "heavy" : spec.cannonType;
  const epicMatch = Object.values(PARTS).find((pt) =>
    pt.rarity === "epic" &&
    pt.slot === spec.slot &&
    pt.category === spec.category &&
    (spec.category !== "cannon" || pt.cannonType === targetCannonType) &&
    pt.craft
  );
  if (!epicMatch || !epicMatch.craft) return { metal: 40, brass: 20 };
  const mult = spec.rarity === "chromium" ? 4 : spec.rarity === "mythic" ? 3 : 2;
  const out = {};
  for (const [k, q] of Object.entries(epicMatch.craft)) {
    if (q > 0) out[k] = q * mult;
  }
  if (spec.rarity === "chromium") out.tungsten = (out.tungsten || 0) + 24;
  return out;
}

function getWalkerRepairInfo(hw) {
  if (!hw || hw.destroyed) return { damagedCount: 0, destroyedCount: 0, cost: {} };
  let damagedCount = 0, destroyedCount = 0;
  const cost = {};
  for (const m of (hw.blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    const hp = hw.moduleHps?.[m.uid] ?? spec.hp;
    if (hp >= spec.hp) continue;
    if (hp <= 0) destroyedCount++;
    else damagedCount++;
    const mat = spec.repairMat || "metal";
    const units = Math.max(1, Math.ceil((spec.hp - Math.max(0, hp)) / 35));
    cost[mat] = (cost[mat] || 0) + units;
  }
  return { damagedCount, destroyedCount, cost };
}

function getUsedPartsAcrossActiveWalkers(walkers, excludeWalkerId = null) {
  const used = {};
  for (const hw of (walkers || [])) {
    if (!hw || hw.destroyed || hw.id === excludeWalkerId) continue;
    const c = countBlueprintParts(hw.blueprint);
    for (const [pid, q] of Object.entries(c)) used[pid] = (used[pid] || 0) + q;
  }
  return used;
}

function getFreePartInventory(profile, excludeWalkerId = null) {
  const usedOther = getUsedPartsAcrossActiveWalkers(profile?.walkers || [], excludeWalkerId);
  const free = {};
  for (const [pid, owned] of Object.entries(profile?.partInventory || {})) {
    free[pid] = Math.max(0, (owned || 0) - (usedOther[pid] || 0));
  }
  return free;
}

function getRebuildMissingParts(profile, hw) {
  if (!hw || !hw.destroyed) return [];
  const free = getFreePartInventory(profile, hw.id);
  const req = countBlueprintParts(hw.blueprint);
  const missing = [];
  for (const [pid, need] of Object.entries(req)) {
    const have = free[pid] || 0;
    if (have < need) missing.push(`${PARTS[pid]?.name || pid} (${have}/${need})`);
  }
  return missing;
}

function getSelectedHangarWalker(profile) {
  if (!profile || !Array.isArray(profile.walkers) || profile.walkers.length === 0) return null;
  const found = profile.walkers.find((w) => w.id === profile.selectedWalkerId);
  if (found) return found;
  profile.selectedWalkerId = profile.walkers[0].id;
  return profile.walkers[0];
}

function commitItemsToAccount(acc, items) {
  if (!acc || !Array.isArray(items)) return;
  const p = acc.profile;
  for (const it of items) {
    if (!it || it.qty <= 0) continue;
    const def = getItemDef(it.itemId);
    if (!def) continue;
    if (def.kind === "part" && def.partId && PARTS[def.partId]) {
      p.partInventory[def.partId] = (p.partInventory[def.partId] || 0) + it.qty;
    } else {
      p.hangarStash[it.itemId] = (p.hangarStash[it.itemId] || 0) + it.qty;
    }
  }
}

function enforceWalkerChestCapacity(ownerAcc, hw) {
  if (!ownerAcc || !hw) return { returnedSlots: 0, returnedCrates: 0 };
  if (!Array.isArray(hw.chestLoadout)) hw.chestLoadout = [];
  hw.rackCrates = Math.max(0, Math.floor(Number(hw.rackCrates) || 0));

  const mods = hw.blueprint?.modules || [];
  const chestCount = mods.filter((m) => PARTS[m.partId]?.category === "cargo").length;
  const rackCount = mods.filter((m) => PARTS[m.partId]?.category === "rack").length;
  const maxSlots = chestCount * ODNR_CONFIG.chestInvSlots;
  const maxRackCrates = rackCount * ODNR_CONFIG.rackMaxCrates;

  let returnedSlots = 0;
  while (hw.chestLoadout.length > maxSlots) {
    const popped = hw.chestLoadout.pop();
    if (popped && popped.qty > 0) {
      commitItemsToAccount(ownerAcc, [popped]);
      returnedSlots++;
    }
  }

  let returnedCrates = 0;
  if (hw.rackCrates > maxRackCrates) {
    returnedCrates = hw.rackCrates - maxRackCrates;
    hw.rackCrates = maxRackCrates;
    commitItemsToAccount(ownerAcc, [{ itemId: "supply_crate", qty: returnedCrates }]);
  }

  return { returnedSlots, returnedCrates };
}

function dismantleDamagedOrDestroyedModule(ownerAcc, partId, curHp, refundBucket = null) {
  const spec = PARTS[partId];
  if (!spec || !ownerAcc) return;
  const p = ownerAcc.profile;
  const permFloor = ownerAcc.permanentParts?.[partId] || 0;
  const curOwned = p.partInventory[partId] || 0;

  if (permFloor > 0 && curOwned <= permFloor) {
    ensurePermanentPartsFloor(ownerAcc);
    return;
  }

  if (curOwned > 0) {
    p.partInventory[partId] = Math.max(permFloor, curOwned - 1);
  }
  if (curHp <= 0) return;

  const ratio = Math.max(0, Math.min(1, curHp / Math.max(1, spec.hp)));
  const eqCost = getEquivalentCraftCost(spec);
  for (const [k, q] of Object.entries(eqCost)) {
    if (!q || !SCRAPS[k]) continue;
    const amt = Math.max(1, Math.round(q * ratio));
    const itemId = SCRAPS[k].itemId;
    p.hangarStash[itemId] = (p.hangarStash[itemId] || 0) + amt;
    if (refundBucket) refundBucket[k] = (refundBucket[k] || 0) + amt;
  }
}

function markHangarWalkerDestroyed(ownerAcc, hangarWalkerId) {
  if (!ownerAcc || !hangarWalkerId) return false;
  const p = ownerAcc.profile;
  const hw = (p.walkers || []).find((w) => w.id === hangarWalkerId);
  if (!hw || hw.destroyed) return false;

  const used = countBlueprintParts(hw.blueprint);
  for (const [pid, qty] of Object.entries(used)) {
    p.partInventory[pid] = Math.max(0, (p.partInventory[pid] || 0) - qty);
  }
  ensurePermanentPartsFloor(ownerAcc);

  hw.destroyed = true;
  hw.moduleHps = {};
  hw.chestLoadout = [];
  hw.rackCrates = 0;
  return true;
}

function saveLiveDamageToHangarWalker(ownerAcc, hangarWalkerId, liveModuleHps) {
  if (!ownerAcc || !hangarWalkerId || !liveModuleHps) return;
  const hw = (ownerAcc.profile.walkers || []).find((w) => w.id === hangarWalkerId);
  if (!hw || hw.destroyed) return;
  const nextHps = {};
  for (const m of (hw.blueprint?.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    const hp = liveModuleHps[m.uid] ?? spec.hp;
    if (hp < spec.hp) nextHps[m.uid] = Math.max(0, Math.round(hp));
  }
  hw.moduleHps = nextHps;
}

function ensureInventoryCoversActiveWalkers(inv, walkers, legacyUnlocked = [], permanentParts = null) {
  const clean = { ...createStarterPartInventory(), ...(inv || {}) };
  for (const pid of (legacyUnlocked || [])) {
    if (PARTS[pid] && (clean[pid] || 0) < 1) clean[pid] = 1;
  }
  for (const [pid, minQ] of Object.entries(permanentParts || {})) {
    if (PARTS[pid] && (clean[pid] || 0) < minQ) clean[pid] = minQ;
  }
  const used = getUsedPartsAcrossActiveWalkers(walkers || []);
  for (const [pid, qty] of Object.entries(used)) {
    if (PARTS[pid] && (clean[pid] || 0) < qty) clean[pid] = qty;
  }
  return clean;
}

function reapplyPaidLedger(acc) {
  if (!acc) return;
  const p = acc.profile;
  if (Array.isArray(acc.paidLedger)) {
    for (const item of acc.paidLedger) {
      if (!item || !item.paid || item.soldOnMarket) continue;
      if (item.kind === "credits") p.credits += Math.max(0, Number(item.amount) || 0);
      else if (item.kind === "scrap" && SCRAPS[item.key]) {
        const iid = SCRAPS[item.key].itemId;
        p.hangarStash[iid] = (p.hangarStash[iid] || 0) + Math.max(0, Number(item.qty) || 0);
      } else if (item.kind === "part" && PARTS[item.partId]) {
        const addQ = Math.max(1, Number(item.qty) || 1);
        p.partInventory[item.partId] = (p.partInventory[item.partId] || 0) + addQ;
        if (!acc.permanentParts) acc.permanentParts = {};
        if ((acc.permanentParts[item.partId] || 0) < addQ) acc.permanentParts[item.partId] = addQ;
      }
    }
  }
  ensurePermanentPartsFloor(acc);
}

function sanitizeBlueprint(incoming, currentBp, availableInventory) {
  if (!incoming || typeof incoming !== "object") return currentBp;
  const legsId = (PARTS[incoming.legsId] && PARTS[incoming.legsId].slot === "legs" && (availableInventory[incoming.legsId] || 0) >= 1)
    ? incoming.legsId
    : currentBp.legsId || "legs_common";

  const maxEdge = (ODNR_CONFIG.maxDeckTilesHalf + 0.5) * ODNR_CONFIG.deckTileSize + 0.6;
  const maxY = (ODNR_CONFIG.maxStories - 1) * ODNR_CONFIG.storyHeight + 0.35;
  const cleanMods = [];
  const usedCounts = { [legsId]: 1 };
  let engineCount = 0, genCount = 0;

  const rawMods = Array.isArray(incoming.modules) ? incoming.modules : [];
  for (let i = 0; i < rawMods.length && i < 160; i++) {
    const m = rawMods[i];
    const spec = PARTS[m?.partId];
    if (!spec || spec.slot !== "deck") continue;

    const owned = availableInventory[m.partId] || 0;
    const used = usedCounts[m.partId] || 0;
    if (used >= owned) continue;

    if (spec.category === "engine") { if (engineCount >= 1) continue; engineCount++; }
    if (spec.category === "generator") { if (genCount >= 1) continue; genCount++; }

    usedCounts[m.partId] = used + 1;
    const p = getModulePos(m);
    const lx = Math.max(-maxEdge, Math.min(maxEdge, Math.round(p.lx * 100) / 100));
    const ly = spec.category === "panel" ? 0 : Math.max(0, Math.min(maxY, Math.round(p.ly * 100) / 100));
    const lz = Math.max(-maxEdge, Math.min(maxEdge, Math.round(p.lz * 100) / 100));
    const rotRad = typeof m.rotRad === "number" && Number.isFinite(m.rotRad)
      ? Math.round(wrapAngle(m.rotRad) * 1000) / 1000
      : 0;

    cleanMods.push({
      uid: sanitizeText(m.uid || `mod_${i}`, 28) || `mod_${i}`,
      partId: m.partId,
      lx, ly, lz, rotRad
    });
  }

  return {
    name: sanitizeText(incoming.name || currentBp.name || "Desert Walker", 24) || "Desert Walker",
    legsId,
    modules: cleanMods
  };
}

// ==================== RANDOMIZED LOOT CRATE GENERATOR ====================
const DROP_PARTS_BY_RARITY = {
  rare: Object.values(PARTS).filter((p) => !p.passReward && !p.worldPropOnly && p.rarity === "rare" && !["panel", "wall", "door", "roof", "fence", "stairs"].includes(p.category)).map((p) => `part_${p.id}`),
  epic: Object.values(PARTS).filter((p) => !p.passReward && !p.worldPropOnly && p.rarity === "epic" && !["panel", "wall", "door", "roof", "fence", "stairs", "bed"].includes(p.category)).map((p) => `part_${p.id}`),
  legendary: Object.values(PARTS).filter((p) => !p.passReward && !p.worldPropOnly && p.rarity === "legendary").map((p) => `part_${p.id}`),
  mythic: Object.values(PARTS).filter((p) => !p.passReward && !p.worldPropOnly && p.rarity === "mythic").map((p) => `part_${p.id}`)
};

function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function rollCrateItems(tier, npcRole = null) {
  const slots = [];
  const add = (id, qty) => { if (qty > 0 && ITEMS[id]) addItemToSlots(slots, id, qty, 30); };

  if (tier === "npc_drop") {
    const foodRoll = Math.random();
    if (foodRoll < 0.12) add("food_epic", 1);
    else if (foodRoll < 0.48) add("food_rare", 1);
    else add("food_common", 1 + (Math.random() < 0.35 ? 1 : 0));

    if (Math.random() < 0.28) add("med_common", 1);
    if (Math.random() < 0.35) add("scrap_brass", 1 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.25) add(Math.random() < 0.5 ? "ammo_heavy_common" : "ammo_auto_common", 4 + Math.floor(Math.random() * 6));

    if (npcRole === "Knight") {
      if (Math.random() < 0.45) add("scrap_tank_steel", 2 + Math.floor(Math.random() * 4));
      if (Math.random() < 0.22) add("scrap_tungsten", 1 + Math.floor(Math.random() * 2));
      if (Math.random() < 0.065) add("ammo_bertha_chromium", Math.random() < 0.25 ? 2 : 1);
    } else if (npcRole === "Guard" && Math.random() < 0.22) {
      add("scrap_tank_steel", 1 + Math.floor(Math.random() * 3));
    }
    return slots;
  }

  if (tier === "kingdom_keep") {
    add("scrap_metal", 10 + Math.floor(Math.random() * 10));
    add("scrap_brass", 7 + Math.floor(Math.random() * 8));
    add("scrap_tank_steel", 6 + Math.floor(Math.random() * 8));
    if (Math.random() < 0.72) add("scrap_tungsten", 2 + Math.floor(Math.random() * 4));
    if (Math.random() < 0.65) add("scrap_cores", 2 + Math.floor(Math.random() * 4));
    if (Math.random() < 0.42) add("ammo_bertha_chromium", 1 + Math.floor(Math.random() * 3));

    const ammoR = Math.random() < 0.08 ? "mythic" : Math.random() < 0.28 ? "legendary" : Math.random() < 0.65 ? "epic" : "rare";
    add(Math.random() < 0.5 ? `ammo_heavy_${ammoR}` : `ammo_auto_${ammoR}`, 10 + Math.floor(Math.random() * 12));
    if (Math.random() < 0.65) add(Math.random() < 0.30 ? "med_legendary" : "med_epic", 1);
    if (Math.random() < 0.55) add(Math.random() < 0.30 ? "food_legendary" : "food_epic", 1);

    const pr = Math.random();
    if (pr < 0.075 && DROP_PARTS_BY_RARITY.mythic.length) add(pickRandom(DROP_PARTS_BY_RARITY.mythic), 1);
    else if (pr < 0.26 && DROP_PARTS_BY_RARITY.legendary.length) add(pickRandom(DROP_PARTS_BY_RARITY.legendary), 1);
    else if (pr < 0.58 && DROP_PARTS_BY_RARITY.epic.length) add(pickRandom(DROP_PARTS_BY_RARITY.epic), 1);
    else if (DROP_PARTS_BY_RARITY.rare.length) add(pickRandom(DROP_PARTS_BY_RARITY.rare), 1);
    return slots;
  }

  if (tier === "kingdom_house") {
    add("scrap_metal", 7 + Math.floor(Math.random() * 9));
    add("scrap_wood", 6 + Math.floor(Math.random() * 7));
    add("scrap_brass", 4 + Math.floor(Math.random() * 6));
    if (Math.random() < 0.55) add("scrap_tank_steel", 4 + Math.floor(Math.random() * 6));
    if (Math.random() < 0.34) add("scrap_tungsten", 1 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.45) add("scrap_cores", 1 + Math.floor(Math.random() * 3));
    const ammoR = Math.random() < 0.05 ? "mythic" : Math.random() < 0.18 ? "legendary" : Math.random() < 0.48 ? "epic" : "rare";
    add(Math.random() < 0.5 ? `ammo_heavy_${ammoR}` : `ammo_auto_${ammoR}`, 8 + Math.floor(Math.random() * 11));
    if (Math.random() < 0.65) add(Math.random() < 0.35 ? "food_epic" : "food_rare", 1);
    if (Math.random() < 0.55) add(Math.random() < 0.30 ? "med_epic" : "med_rare", 1);

    const pr = Math.random();
    if (pr < 0.048 && DROP_PARTS_BY_RARITY.mythic.length) add(pickRandom(DROP_PARTS_BY_RARITY.mythic), 1);
    else if (pr < 0.16 && DROP_PARTS_BY_RARITY.legendary.length) add(pickRandom(DROP_PARTS_BY_RARITY.legendary), 1);
    else if (pr < 0.38 && DROP_PARTS_BY_RARITY.epic.length) add(pickRandom(DROP_PARTS_BY_RARITY.epic), 1);
    else if (pr < 0.65 && DROP_PARTS_BY_RARITY.rare.length) add(pickRandom(DROP_PARTS_BY_RARITY.rare), 1);
    return slots;
  }

  if (tier === "bot_wreck") {
    add("scrap_metal", 16 + Math.floor(Math.random() * 14));
    add("scrap_brass", 10 + Math.floor(Math.random() * 12));
    add("scrap_tank_steel", 10 + Math.floor(Math.random() * 10));
    add("scrap_tungsten", 3 + Math.floor(Math.random() * 5));
    add("scrap_cores", 4 + Math.floor(Math.random() * 6));
    const ammoR = Math.random() < 0.22 ? "mythic" : Math.random() < 0.60 ? "legendary" : "epic";
    add(Math.random() < 0.5 ? `ammo_heavy_${ammoR}` : `ammo_auto_${ammoR}`, 12 + Math.floor(Math.random() * 14));
    add(Math.random() < 0.4 ? "med_legendary" : "med_epic", 1 + Math.floor(Math.random() * 2));
    add(Math.random() < 0.4 ? "food_legendary" : "food_epic", 1);
    const r = Math.random();
    if (r < 0.12 && DROP_PARTS_BY_RARITY.mythic.length) add(pickRandom(DROP_PARTS_BY_RARITY.mythic), 1);
    else if (r < 0.48 && DROP_PARTS_BY_RARITY.legendary.length) add(pickRandom(DROP_PARTS_BY_RARITY.legendary), 1);
    else if (DROP_PARTS_BY_RARITY.epic.length) add(pickRandom(DROP_PARTS_BY_RARITY.epic), 1);
  } else if (tier === "walker_wreck" || tier === "village_high") {
    add("scrap_metal", 8 + Math.floor(Math.random() * 10));
    add("scrap_wood", 6 + Math.floor(Math.random() * 8));
    add("scrap_brass", 4 + Math.floor(Math.random() * 7));
    add("scrap_plastic", 4 + Math.floor(Math.random() * 6));
    if (Math.random() < 0.52) add("scrap_tank_steel", 3 + Math.floor(Math.random() * 6));
    if (Math.random() < 0.28) add("scrap_tungsten", 1 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.45) add("scrap_cores", 1 + Math.floor(Math.random() * 3));
    const ammoRar = Math.random() < 0.10 ? "legendary" : Math.random() < 0.30 ? "epic" : Math.random() < 0.65 ? "rare" : "common";
    add(Math.random() < 0.5 ? `ammo_heavy_${ammoRar}` : `ammo_auto_${ammoRar}`, 8 + Math.floor(Math.random() * 12));
    if (Math.random() < 0.6) add(Math.random() < 0.3 ? "med_epic" : "med_rare", 1);
    if (Math.random() < 0.6) add(Math.random() < 0.3 ? "food_epic" : "food_rare", 1);
    const pr = Math.random();
    if (pr < 0.02 && DROP_PARTS_BY_RARITY.mythic.length) add(pickRandom(DROP_PARTS_BY_RARITY.mythic), 1);
    else if (pr < 0.10 && DROP_PARTS_BY_RARITY.legendary.length) add(pickRandom(DROP_PARTS_BY_RARITY.legendary), 1);
    else if (pr < 0.26 && DROP_PARTS_BY_RARITY.epic.length) add(pickRandom(DROP_PARTS_BY_RARITY.epic), 1);
    else if (pr < 0.52 && DROP_PARTS_BY_RARITY.rare.length) add(pickRandom(DROP_PARTS_BY_RARITY.rare), 1);
  } else if (tier === "village") {
    add("scrap_metal", 5 + Math.floor(Math.random() * 7));
    add("scrap_wood", 5 + Math.floor(Math.random() * 7));
    add("scrap_plastic", 2 + Math.floor(Math.random() * 5));
    if (Math.random() < 0.5) add("scrap_brass", 2 + Math.floor(Math.random() * 4));
    if (Math.random() < 0.26) add("scrap_tank_steel", 2 + Math.floor(Math.random() * 4));
    const ammoR = Math.random() < 0.25 ? "rare" : "common";
    add(Math.random() < 0.5 ? `ammo_heavy_${ammoR}` : `ammo_auto_${ammoR}`, 6 + Math.floor(Math.random() * 10));
    if (Math.random() < 0.55) add(Math.random() < 0.35 ? "food_rare" : "food_common", 1 + Math.floor(Math.random() * 2));
    if (Math.random() < 0.45) add(Math.random() < 0.35 ? "med_rare" : "med_common", 1);
    if (Math.random() < 0.18 && DROP_PARTS_BY_RARITY.rare.length) add(pickRandom(DROP_PARTS_BY_RARITY.rare), 1);
  } else {
    add("scrap_metal", 3 + Math.floor(Math.random() * 6));
    add("scrap_wood", 3 + Math.floor(Math.random() * 6));
    if (Math.random() < 0.55) add("scrap_plastic", 2 + Math.floor(Math.random() * 4));
    if (Math.random() < 0.5) add(Math.random() < 0.5 ? "ammo_heavy_common" : "ammo_auto_common", 6 + Math.floor(Math.random() * 8));
    if (Math.random() < 0.5) add(Math.random() < 0.5 ? "food_common" : "med_common", 1);
  }
  return slots;
}

function findSafeDeckPoint(wk, preferredUid = null) {
  if (preferredUid) {
    const bm = (wk.blueprint.modules || []).find((m) => m.uid === preferredUid);
    if (bm) {
      const bp = getModulePos(bm);
      const offsets = [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]];
      for (const [ox, oz] of offsets) {
        const tx = bp.lx + ox, tz = bp.lz + oz;
        const fy = getWalkerFloorHeightAt(tx, bp.ly, tz, wk.blueprint, wk.moduleHps);
        if (fy !== null && !isPlayerBlockedByModules(tx, fy, tz, wk.blueprint, wk.moduleHps, wk.doorStates)) {
          return { lx: tx, ly: fy, lz: tz };
        }
      }
      return { lx: bp.lx, ly: bp.ly + 0.9, lz: bp.lz };
    }
  }

  for (const m of (wk.blueprint.modules || [])) {
    if (PARTS[m.partId]?.category !== "panel") continue;
    const hp = wk.moduleHps[m.uid] ?? PARTS[m.partId].hp;
    if (hp <= 0) continue;
    const p = getModulePos(m);
    if (!isPlayerBlockedByModules(p.lx, 0, p.lz, wk.blueprint, wk.moduleHps, wk.doorStates)) {
      return { lx: p.lx, ly: 0, lz: p.lz };
    }
  }
  return { lx: 0, ly: 0, lz: 0 };
}

function compactDamageMap(wk) {
  const out = {};
  for (const m of (wk.blueprint.modules || [])) {
    const spec = PARTS[m.partId];
    if (!spec) continue;
    const hp = wk.moduleHps[m.uid] ?? spec.hp;
    if (hp < spec.hp) out[m.uid] = Math.max(0, Math.round(hp));
  }
  return out;
}

function compactOpenDoors(wk) {
  const out = {};
  for (const [uid, isOpen] of Object.entries(wk.doorStates || {})) {
    if (isOpen) out[uid] = true;
  }
  return out;
}

function syncPlayerWorldPosOnWalker(pState, wk) {
  if (!pState || !wk) return;
  const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
  pState.wx = wk.x + pState.lx * c + pState.lz * sn;
  pState.wz = wk.z - pState.lx * sn + pState.lz * c;
  pState.wy = wk.y + ODNR_CONFIG.deckHeight + pState.ly;
}

function computeRackSlotLocalPose(rackMod, slotIdx) {
  const mp = getModulePos(rackMod);
  const rot = getModuleRotRad(rackMod);
  const off = RACK_SLOT_OFFSETS[slotIdx] || RACK_SLOT_OFFSETS[0];
  const c = Math.cos(rot), s = Math.sin(rot);
  return {
    lx: Math.round((mp.lx + off.lx * c + off.lz * s) * 100) / 100,
    ly: Math.round((mp.ly + off.ly) * 100) / 100,
    lz: Math.round((mp.lz - off.lx * s + off.lz * c) * 100) / 100,
    localRotY: rot
  };
}

function calcDirtyMoneyInvSpace(slots, maxSlots) {
  const maxStack = ITEMS.dirty_money?.maxStack || 50;
  let cap = 0;
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].itemId === "dirty_money" && slots[i].qty < maxStack) {
      cap += (maxStack - slots[i].qty);
    }
  }
  const freeSlots = Math.max(0, maxSlots - slots.length);
  cap += freeSlots * maxStack;
  return cap;
}

function buildWalkerSummary(wk) {
  const st = computeWalkerStats(wk.blueprint, wk.moduleHps);
  return {
    id: wk.id,
    ownerName: wk.ownerName,
    x: Math.round(wk.x * 100) / 100,
    y: Math.round(wk.y * 100) / 100,
    z: Math.round(wk.z * 100) / 100,
    yaw: Math.round(wk.yaw * 1000) / 1000,
    throttle: Math.round(wk.throttle * 100) / 100,
    helmTurn: Math.round(wk.helmTurn * 100) / 100,
    helmStrafe: Math.round(wk.helmStrafe * 100) / 100,
    vFwd: Math.round(wk.vFwd * 10) / 10,
    vStrafe: Math.round(wk.vStrafe * 10) / 10,
    angVel: Math.round((wk.angVel || 0) * 1000) / 1000,
    smokeColor: st.smokeColor,
    maxSpeed: st.maxSpeed,
    aliveEngineCount: st.aliveEngineCount,
    aliveGenCount: st.aliveGenCount,
    moduleHps: compactDamageMap(wk),
    doorStates: compactOpenDoors(wk),
    bedOwners: wk.bedOwners,
    bedSquadId: wk.bedSquadId || {},
    hornActive: Boolean(wk.hornActive),
    hornStyle: wk.hornStyle || "train",
    destroyed: Boolean(wk.destroyed),
    destroyedAt: wk.destroyedAt || 0,
    fallTiltX: wk.fallTiltX || 0,
    fallTiltZ: wk.fallTiltZ || 0
  };
}

function serializeCratePublic(c) {
  return {
    id: c.id,
    tier: c.tier,
    x: c.x, y: c.y, z: c.z,
    topRarity: c.topRarity || getHighestRarityOfItems(c.items)
  };
}

function serializeWorldPropPublic(pr) {
  return {
    id: pr.id,
    partId: pr.partId,
    x: Math.round(pr.x * 100) / 100,
    y: Math.round(pr.y * 100) / 100,
    z: Math.round(pr.z * 100) / 100,
    rotY: Math.round((pr.rotY || 0) * 1000) / 1000,
    onWalkerId: pr.onWalkerId || null,
    lx: Math.round((pr.lx || 0) * 100) / 100,
    ly: Math.round((pr.ly || 0) * 100) / 100,
    lz: Math.round((pr.lz || 0) * 100) / 100
  };
}

function serializeSupplyCratePublic(sc) {
  return {
    id: sc.id,
    x: Math.round(sc.x * 100) / 100,
    y: Math.round(sc.y * 100) / 100,
    z: Math.round(sc.z * 100) / 100,
    rotY: Math.round((sc.rotY || 0) * 1000) / 1000,
    onWalkerId: sc.onWalkerId || null,
    lx: Math.round((sc.lx || 0) * 100) / 100,
    ly: Math.round((sc.ly || 0) * 100) / 100,
    lz: Math.round((sc.lz || 0) * 100) / 100,
    onRackUid: sc.onRackUid || null,
    rackSlotIdx: sc.rackSlotIdx ?? -1,
    slotCount: (sc.items || []).length,
    maxSlots: ODNR_CONFIG.supplyCrateSlots
  };
}

// ==================== CANNON AMMO RESERVE & PRIORITY HELPERS ====================
function countReserveShells(resMap) {
  let n = 0;
  for (const r of RARITY_ORDER) n += (resMap[r] || 0);
  return n;
}

function getCannonAvailableRarities(cs) {
  const counts = {};
  for (const r of RARITY_ORDER) {
    const inRes = cs.reserve[r] || 0;
    let inMag = 0;
    for (let i = 0; i < cs.mag.length; i++) if (cs.mag[i] === r) inMag++;
    if (inRes + inMag > 0) counts[r] = inRes + inMag;
  }
  return counts;
}

function popNextReserveShell(resMap, priorityRarity = null) {
  if (priorityRarity && (resMap[priorityRarity] || 0) > 0) {
    resMap[priorityRarity]--;
    return priorityRarity;
  }
  for (const r of RARITY_ORDER) {
    if ((resMap[r] || 0) > 0) {
      resMap[r]--;
      return r;
    }
  }
  return null;
}

function peekNextReserveShell(resMap, priorityRarity = null) {
  if (priorityRarity && (resMap[priorityRarity] || 0) > 0) return priorityRarity;
  for (const r of RARITY_ORDER) {
    if ((resMap[r] || 0) > 0) return r;
  }
  return null;
}

function prioritizeAutocannonMag(cs) {
  if (!cs.priorityRarity || cs.mag.length <= 1) return;
  const prio = [], rest = [];
  for (const r of cs.mag) {
    if (r === cs.priorityRarity) prio.push(r);
    else rest.push(r);
  }
  cs.mag = [...prio, ...rest];
}

function getSupplyAmmoSummary(pState, wk, caliber) {
  const map = {};
  const scan = (slots) => {
    for (const it of (slots || [])) {
      const def = getItemDef(it.itemId);
      if (!def || def.kind !== "ammo" || def.caliber !== caliber) continue;
      map[it.itemId] = (map[it.itemId] || 0) + it.qty;
    }
  };
  scan(pState.inventory);
  if (wk) {
    for (const [cid, slots] of Object.entries(wk.chestInventories || {})) {
      if ((wk.moduleHps[cid] ?? 240) <= 0) continue;
      scan(slots);
    }
  }
  return Object.entries(map).map(([itemId, qty]) => ({ itemId, qty }));
}
export function attachODNR(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `ODNR-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();
  const sessions = new Map();
  const parties = new Map();
  let blackMarket = [];

  // Dynamic Multi-World Pool (empty worlds are automatically deleted!)
  const worlds = new Map();
  let worldSeq = 1;
  let nextSessionId = 1;
  let nextWalkerSeq = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  function getTotalActiveMapPlayers() {
    let total = 0;
    for (const w of worlds.values()) total += w.players.size;
    return total;
  }

  function countActiveSquadsInWorld(w) {
    if (!w) return 0;
    const sq = new Set();
    for (const ps of w.players.values()) {
      if (ps.homeWalkerId) sq.add(ps.homeWalkerId);
    }
    return sq.size;
  }

  function broadcastGlobalPopulation() {
    const totalMapPlayers = getTotalActiveMapPlayers();
    const raw = JSON.stringify({ type: "pop_sync", totalMapPlayers });
    for (const ms of sessions.values()) {
      if (!ms.worldId && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  // ==================== BLACK MARKET HELPERS (7-DAY EXPIRY + PERMANENT SAFETY) ====================
  function returnMarketListingToSeller(listing) {
    const sellerAcc = accounts.get(listing.sellerLower);
    if (!sellerAcc) return;
    commitItemsToAccount(sellerAcc, [{ itemId: listing.itemId, qty: listing.qty }]);
    const def = getItemDef(listing.itemId);
    if (listing.permUnits > 0 && def?.kind === "part" && def.partId) {
      if (!sellerAcc.permanentParts) sellerAcc.permanentParts = {};
      sellerAcc.permanentParts[def.partId] = (sellerAcc.permanentParts[def.partId] || 0) + listing.permUnits;
      ensurePermanentPartsFloor(sellerAcc);
    }
  }

  function expireBlackMarketListings(now = Date.now()) {
    let changed = false;
    for (let i = blackMarket.length - 1; i >= 0; i--) {
      const l = blackMarket[i];
      if (!l || now >= (l.expiresAt || 0)) {
        blackMarket.splice(i, 1);
        if (l) {
          returnMarketListingToSeller(l);
          for (const ms of sessions.values()) {
            if (ms.acc.nameLower === l.sellerLower) {
              sendJson(ms.ws, {
                type: "toast",
                text: `Black Market listing expired (7d): ${l.qty}x ${ITEMS[l.itemId]?.name || l.itemId} returned to your Hangar!`,
                color: "#facc15"
              });
              if (!ms.worldId) sendProfileSync(ms);
            }
          }
        }
        changed = true;
      }
    }
    if (changed) markDirty();
    return changed;
  }

  function serializeMarketListings() {
    return blackMarket.map((l) => ({
      id: l.id,
      sellerName: l.sellerName,
      sellerLower: l.sellerLower,
      itemId: l.itemId,
      qty: l.qty,
      price: l.price,
      permUnits: l.permUnits || 0,
      listedAt: l.listedAt,
      expiresAt: l.expiresAt
    }));
  }

  function sendMarketSync(session) {
    expireBlackMarketListings();
    sendJson(session.ws, {
      type: "market_sync",
      listings: serializeMarketListings(),
      dirtyMoney: session.acc.profile.hangarStash?.dirty_money || 0
    });
  }

  function broadcastMarketSync() {
    expireBlackMarketListings();
    const list = serializeMarketListings();
    for (const ms of sessions.values()) {
      if (!ms.worldId && ms.ws && ms.ws.readyState === 1) {
        sendJson(ms.ws, {
          type: "market_sync",
          listings: list,
          dirtyMoney: ms.acc.profile.hangarStash?.dirty_money || 0
        });
      }
    }
  }

  // Anti-ESP: initial layout never leaks crates, Bertha-X props, or Supply Crates across the whole map
  function buildWorldLayoutPayload(w) {
    return {
      worldId: w.id, worldSeed: w.seed, biome: w.biome,
      kingdom: w.kingdom,
      castleVault: w.vault ? {
        id: w.vault.id, x: w.vault.x, y: w.vault.y, z: w.vault.z, rotY: w.vault.rotY,
        checked: false, cash: -1
      } : null,
      extractions: w.extractions,
      villages: w.villages, buildings: w.buildings,
      roads: w.roads, cranes: w.cranes, radioTowers: w.radioTowers,
      wrecks: w.wrecks, obstacles: w.obstacles,
      crates: [],
      worldProps: [],
      supplyCrates: []
    };
  }

  function createWorldInstance(now = Date.now()) {
    const id = `W${worldSeq++}`;
    const seed = `WORLD-${id}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const gen = generateProceduralDesertWorld(seed);

    const crates = new Map();
    for (const c of gen.initialCrates) {
      const items = rollCrateItems(c.tier);
      crates.set(c.id, { ...c, items, topRarity: getHighestRarityOfItems(items) });
    }

    const worldProps = new Map();
    let propSeq = 1;
    if (gen.cranes && gen.cranes.length > 0 && Math.random() < (ODNR_CONFIG.berthaSpawnChance ?? 0.40)) {
      const cr = pickRandom(gen.cranes);
      const toCx = gen.kingdom.cx - cr.x;
      const toCz = gen.kingdom.cz - cr.z;
      const len = Math.hypot(toCx, toCz) || 1;
      const bx = Math.round((cr.x + (toCx / len) * 3.8) * 10) / 10;
      const bz = Math.round((cr.z + (toCz / len) * 3.8) * 10) / 10;
      const by = getDesertHeight(bx, bz, seed);
      const pid = `prop_bertha_${propSeq++}`;
      worldProps.set(pid, {
        id: pid,
        partId: "cannon_bertha_chromium",
        x: bx, y: by, z: bz,
        rotY: cr.rotY || 0,
        onWalkerId: null, lx: 0, ly: 0, lz: 0
      });
    }

    let vault = null;
    if (gen.castleVault) {
      const hasCash = Math.random() < (ODNR_CONFIG.vaultCashChance ?? 0.50);
      const cashAmt = hasCash ? (25 + Math.floor(Math.random() * 126)) : 0;
      vault = {
        ...gen.castleVault,
        cash: cashAmt,
        initialCash: cashAmt,
        checked: false
      };
    }

    const supplyCrates = new Map();
    let supplyCrateSeq = 1;
    for (const scSpawn of (gen.initialSupplyCrates || [])) {
      const scId = `sc_${supplyCrateSeq++}`;
      supplyCrates.set(scId, {
        id: scId,
        x: scSpawn.x, y: scSpawn.y, z: scSpawn.z,
        rotY: scSpawn.rotY || 0,
        onWalkerId: null, lx: 0, ly: 0, lz: 0, localRotY: 0,
        onRackUid: null, rackSlotIdx: -1,
        items: []
      });
    }

    const bots = new Map();
    for (const bs of gen.botSpawns) {
      bots.set(bs.id, {
        id: bs.id, name: bs.name, rarity: bs.rarity,
        smokeColor: RARITIES[bs.rarity]?.color || "#a855f7",
        x: bs.x, y: getDesertHeight(bs.x, bs.z, seed), z: bs.z,
        yaw: Math.random() * Math.PI * 2, vFwd: 0,
        hp: bs.maxHp, maxHp: bs.maxHp, radius: 13.5, alive: true,
        destroyedAt: 0, fallTiltX: 0, fallTiltZ: 0,
        patrolX: bs.x, patrolZ: bs.z,
        nextFireAt: now + 3500, nextPatrolAt: now + 4500
      });
    }

    const npcs = new Map();
    for (const ns of (gen.npcSpawns || [])) {
      npcs.set(ns.id, {
        id: ns.id, name: ns.name, role: ns.role,
        homeX: ns.x, homeZ: ns.z,
        x: ns.x, y: ns.y, z: ns.z,
        yaw: Math.random() * Math.PI * 2, spd: 0,
        hp: ns.hp, maxHp: ns.hp, alive: true,
        patrolX: ns.x, patrolZ: ns.z,
        nextPatrolAt: now + 2000 + Math.random() * 4000,
        nextAttackAt: now + 1500
      });
    }

    const wObj = {
      id, seed,
      biome: gen.biome || BIOMES.desert,
      kingdom: gen.kingdom,
      vault,
      createdAt: now,
      extractions: gen.extractions,
      villages: gen.villages,
      buildings: gen.buildings,
      roads: gen.roads,
      cranes: gen.cranes,
      radioTowers: gen.radioTowers,
      wrecks: gen.wrecks,
      obstacles: gen.obstacles,
      crates,
      crateSeq: gen.initialCrates.length + 10,
      worldProps,
      propSeq,
      supplyCrates,
      supplyCrateSeq,
      _propsDirty: true,
      _lastPropSyncAt: 0,
      bots,
      botSeq: gen.botSpawns.length + 1,
      nextBotRespawnAt: now + 45000 + Math.random() * 20000,
      npcs,
      projectiles: [],
      walkers: new Map(),
      players: new Map(),
      squadExitTimers: new Map()
    };
    worlds.set(id, wObj);
    console.log(`[ODNR] Generated ${wObj.biome.name} world ${wObj.id} (${wObj.seed}). Bertha-X: ${wObj.worldProps.size > 0}, VaultCash: ${vault ? vault.cash : 0}, SupplyCrates: ${wObj.supplyCrates.size}`);
    return wObj;
  }

  function getWorldById(wid) {
    return wid ? (worlds.get(wid) || null) : null;
  }

  function broadcastToWorld(w, obj) {
    if (!w) return;
    const raw = JSON.stringify(obj);
    for (const sid of w.players.keys()) {
      const ms = sessions.get(sid);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  // Anti-ESP: scope explosions, cannon shots and 3D sounds to nearby players only
  function broadcastToWorldNear(w, x, z, maxDist, obj) {
    if (!w) return;
    const raw = JSON.stringify(obj);
    const maxSq = maxDist * maxDist;
    for (const [sid, ps] of w.players.entries()) {
      const dx = ps.wx - x, dz = ps.wz - z;
      if (dx * dx + dz * dz > maxSq) continue;
      const ms = sessions.get(sid);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  function emitSfx3D(w, k, x, y, z, vol = 1.0) {
    if (!w) return;
    broadcastToWorldNear(w, x, z, 650, {
      type: "sfx3d",
      k,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      z: Math.round(z * 10) / 10,
      vol: Math.round(Math.max(0.05, Math.min(1.5, vol)) * 100) / 100
    });
  }

  function destroyWorldForcefully(w) {
    if (!w) return;
    for (const sid of Array.from(w.players.keys())) {
      const ms = sessions.get(sid);
      if (ms) {
        sendJson(ms.ws, { type: "toast", text: "Season reset! Returned to Hangar.", color: "#facc15" });
        exitPlayerToHangar(ms, "lose", null, false);
      }
    }
    w.players.clear();
    w.walkers.clear();
    w.squadExitTimers.clear();
    w.projectiles.length = 0;
    worlds.delete(w.id);
  }

  function cleanupEmptyWorlds() {
    let removed = false;
    for (const [wid, w] of Array.from(worlds.entries())) {
      if (w.players.size === 0) {
        console.log(`[ODNR] Deleted empty world ${wid} (${w.biome.name}).`);
        w.walkers.clear();
        w.squadExitTimers.clear();
        w.projectiles.length = 0;
        worlds.delete(wid);
        removed = true;
      }
    }
    if (worlds.size === 0 && loopTimer) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    if (removed) broadcastGlobalPopulation();
  }

  function selectOrCreateDeployWorld(avoidWorldId = null, now = Date.now()) {
    cleanupEmptyWorlds();
    let bestWorld = null;
    let bestPlayers = -1;

    for (const w of worlds.values()) {
      if (w.players.size <= 0) continue;
      if (avoidWorldId && w.id === avoidWorldId) continue;
      if (countActiveSquadsInWorld(w) >= ODNR_CONFIG.maxWorldGroups) continue;
      if (w.players.size > bestPlayers) {
        bestPlayers = w.players.size;
        bestWorld = w;
      }
    }

    if (bestWorld) return bestWorld;
    return createWorldInstance(now);
  }

  function findSoloTransferTargetWorld(curWorldId, lastWorldId = null) {
    let bestPreferred = null, bestPrefPlayers = -1;
    let bestFallback = null, bestFallPlayers = -1;

    for (const w of worlds.values()) {
      if (w.id === curWorldId) continue;
      if (w.players.size <= 0) continue;
      if (countActiveSquadsInWorld(w) >= ODNR_CONFIG.maxWorldGroups) continue;

      if (lastWorldId && w.id === lastWorldId) {
        if (w.players.size > bestFallPlayers) {
          bestFallPlayers = w.players.size;
          bestFallback = w;
        }
      } else {
        if (w.players.size > bestPrefPlayers) {
          bestPrefPlayers = w.players.size;
          bestPreferred = w;
        }
      }
    }
    return bestPreferred || bestFallback || null;
  }

  // --- MONTHLY WIPE & POSTGRESQL PERSISTENCE ---
  function performMonthlyWipe(now = Date.now()) {
    seasonId++;
    seasonSeed = `ODNR-S${seasonId}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    seasonStartedAt = now;
    for (const w of Array.from(worlds.values())) destroyWorldForcefully(w);

    for (const l of blackMarket) {
      if (l && l.permUnits > 0) returnMarketListingToSeller(l);
    }
    blackMarket = [];

    for (const acc of accounts.values()) {
      acc.profile = createFreshProfile();
      acc.pendingStolenWalkers = [];
      reapplyPaidLedger(acc);
      acc.wasWiped = true;
    }
    for (const s of sessions.values()) {
      sendJson(s.ws, { type: "toast", text: "Monthly Season Reset — all permanent & paid items preserved!", color: "#facc15" });
      sendProfileSync(s); sendPartySync(s); sendMarketSync(s);
    }
    markDirty();
  }

  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false; saveInFlight = true;
    try {
      const payload = {
        version: 17,
        seasonId, seasonSeed, seasonStartedAt,
        blackMarket,
        accounts: Array.from(accounts.values())
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[ODNR] DB save error:", e.message);
    } finally {
      saveInFlight = false;
    }
  }

  async function loadAllFromDb() {
    if (!db) return;
    try {
      const res = await db.query("SELECT value FROM kvstore WHERE id = $1", [DB_KEY]);
      if (res.rowCount === 0) return;
      const parsed = JSON.parse(res.rows[0].value);
      const now = Date.now();
      seasonId = Number(parsed.seasonId) || 1;
      seasonSeed = parsed.seasonSeed || seasonSeed;
      seasonStartedAt = Number(parsed.seasonStartedAt) || now;
      blackMarket = Array.isArray(parsed.blackMarket)
        ? parsed.blackMarket.filter((l) => l && l.id && ITEMS[l.itemId] && l.qty > 0 && l.price > 0)
        : [];

      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const base = createFreshProfile();
        const pr = Object.assign(base, a.profile || {});
        if (!a.profile?.hangarStash) {
          pr.hangarStash = createStarterHangarStash();
          if (a.profile?.scraps) {
            for (const k of SCRAP_ORDER) {
              const q = Number(a.profile.scraps[k]) || 0;
              if (q > 0) pr.hangarStash[SCRAPS[k].itemId] = Math.max(pr.hangarStash[SCRAPS[k].itemId] || 0, q);
            }
          }
        }
        pr.playerLoadout = Array.isArray(a.profile?.playerLoadout)
          ? a.profile.playerLoadout.slice(0, ODNR_CONFIG.playerInvSlots)
          : base.playerLoadout;

        const rawPass = a.profile?.outlawPass;
        pr.outlawPass = {
          xp: Math.max(0, Math.floor(Number(rawPass?.xp) || 0)),
          claimedLevels: Array.isArray(rawPass?.claimedLevels)
            ? Array.from(new Set(rawPass.claimedLevels.map((n) => parseInt(n, 10)).filter((n) => n >= 1 && n <= OUTLAW_PASS.maxLevel)))
            : []
        };

        const permanentParts = (a.permanentParts && typeof a.permanentParts === "object")
          ? { ...a.permanentParts }
          : {};

        let walkers = [];
        if (Array.isArray(a.profile?.walkers)) {
          for (let i = 0; i < a.profile.walkers.length && i < MAX_HANGAR_WALKERS; i++) {
            const rawW = a.profile.walkers[i];
            if (!rawW || !rawW.blueprint) continue;
            walkers.push({
              id: sanitizeText(rawW.id || `hw_${i + 1}`, 24) || `hw_${i + 1}`,
              blueprint: rawW.blueprint,
              chestLoadout: Array.isArray(rawW.chestLoadout) ? rawW.chestLoadout : [],
              rackCrates: Math.max(0, Math.floor(Number(rawW.rackCrates) || 0)),
              moduleHps: (rawW.moduleHps && typeof rawW.moduleHps === "object") ? rawW.moduleHps : {},
              destroyed: Boolean(rawW.destroyed)
            });
          }
        } else {
          const loadedBp = a.profile?.blueprint;
          const hasPanels = Array.isArray(loadedBp?.modules) && loadedBp.modules.some((m) => PARTS[m.partId]?.category === "panel");
          const bp = (loadedBp?.legsId && hasPanels) ? loadedBp : createStarterBlueprint();
          walkers = [{
            id: "hw_1",
            blueprint: bp,
            chestLoadout: Array.isArray(a.profile?.chestLoadout) ? a.profile.chestLoadout : base.walkers[0].chestLoadout,
            rackCrates: 0,
            moduleHps: {},
            destroyed: false
          }];
        }

        pr.walkers = walkers;
        pr.selectedWalkerId = walkers.some((w) => w.id === a.profile?.selectedWalkerId)
          ? a.profile.selectedWalkerId
          : (walkers[0]?.id || null);

        pr.partInventory = ensureInventoryCoversActiveWalkers(
          a.profile?.partInventory,
          pr.walkers,
          a.profile?.unlockedParts,
          permanentParts
        );

        for (const hw of pr.walkers) {
          if (hw.destroyed) continue;
          const avail = getFreePartInventory(pr, hw.id);
          hw.blueprint = sanitizeBlueprint(hw.blueprint, hw.blueprint, avail);
        }

        pr.stats = Object.assign(base.stats, a.profile?.stats || {});
        delete pr.blueprint;
        delete pr.chestLoadout;

        const accObj = {
          name: a.name, nameLower: a.nameLower, passHash: a.passHash,
          paidLedger: Array.isArray(a.paidLedger) ? a.paidLedger : [],
          permanentParts,
          pendingStolenWalkers: Array.isArray(a.pendingStolenWalkers) ? a.pendingStolenWalkers : [],
          lastWorldId: a.lastWorldId || null,
          wasWiped: Boolean(a.wasWiped), profile: pr
        };
        ensurePermanentPartsFloor(accObj);
        for (const hw of pr.walkers) enforceWalkerChestCapacity(accObj, hw);
        accounts.set(a.nameLower, accObj);
      }

      expireBlackMarketListings(now);
      if ((now - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(now);
      console.log(`[ODNR] Loaded Season #${seasonId} (${accounts.size} outlaws, ${blackMarket.length} market listings).`);
    } catch (e) {
      console.error("[ODNR] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 2400);

  function countAliveBots(w) {
    if (!w) return 0;
    let n = 0;
    for (const b of w.bots.values()) if (b.alive) n++;
    return n;
  }

  // --- ISOLATED HTTP ROUTES ---
  app.get("/odnr", (req, res) => { res.set("Cache-Control", "no-store"); res.sendFile(path.join(__dirname, "index.html")); });
  app.get("/odnr/", (req, res) => { res.set("Cache-Control", "no-store"); res.sendFile(path.join(__dirname, "index.html")); });
  app.get("/odnr/health", (req, res) => {
    const activeWorldsSummary = [];
    for (const w of worlds.values()) {
      activeWorldsSummary.push({
        id: w.id, biome: w.biome.id, players: w.players.size,
        squads: countActiveSquadsInWorld(w), bots: countAliveBots(w),
        berthaProps: w.worldProps.size, supplyCrates: w.supplyCrates.size,
        vaultCash: w.vault ? w.vault.cash : 0
      });
    }
    res.json({
      status: "ok", game: "Outlaw Desert: No Return",
      seasonId, online: sessions.size,
      totalMapPlayers: getTotalActiveMapPlayers(),
      blackMarketListings: blackMarket.length,
      worlds: activeWorldsSummary
    });
  });
  app.get("/odnr/sfx/:file", (req, res) => {
    const file = path.basename(String(req.params.file || ""));
    if (!ALLOWED_AUDIO_EXT.test(file)) return res.status(404).end();
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(__dirname, "sfx", file), (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });
  app.get("/odnr/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  // --- SAFE MULTI-PATH WEBSOCKET UPGRADE ROUTING (WITH TCP_NODELAY) ---
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/odnr/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  // --- PARTY / SQUAD ---
  function getOrCreatePartyForSession(session) {
    if (session.partyCode && parties.has(session.partyCode)) return parties.get(session.partyCode);
    const code = crypto.randomBytes(3).toString("hex").toUpperCase();
    const p = { code, leaderId: session.id, members: new Set([session.id]) };
    parties.set(code, p);
    session.partyCode = code;
    return p;
  }

  function getPartyLeaderSession(session) {
    const party = session.partyCode ? parties.get(session.partyCode) : null;
    if (!party) return session;
    return sessions.get(party.leaderId) || session;
  }

  function syncPartyHangar(partyOrSession) {
    const party = partyOrSession?.members
      ? partyOrSession
      : (partyOrSession?.partyCode ? parties.get(partyOrSession.partyCode) : null);
    if (!party) {
      if (partyOrSession && !partyOrSession.worldId) sendProfileSync(partyOrSession);
      return;
    }
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms && !ms.worldId) sendProfileSync(ms);
    }
  }

  function sendPartySync(session) {
    const party = session.partyCode ? parties.get(session.partyCode) : null;
    if (!party) return;
    const members = [];
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms) members.push({ id: ms.id, name: ms.acc.name, isLeader: party.leaderId === ms.id });
    }
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      sendJson(ms.ws, {
        type: "party_sync", code: party.code, leaderId: party.leaderId,
        isLeader: party.leaderId === ms.id, maxSize: ODNR_CONFIG.maxSquadSize, members
      });
    }
  }

  function leaveParty(session) {
    if (!session.partyCode) return;
    const party = parties.get(session.partyCode);
    session.partyCode = null;
    if (!party) return;
    party.members.delete(session.id);
    if (party.members.size === 0) { parties.delete(party.code); return; }
    if (party.leaderId === session.id) party.leaderId = party.members.values().next().value;
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms) { sendPartySync(ms); if (!ms.worldId) sendProfileSync(ms); }
    }
  }

  function buildFleetPayloadForProfile(leaderProfile) {
    return (leaderProfile.walkers || []).map((hw) => {
      const availForHw = hw.destroyed ? null : getFreePartInventory(leaderProfile, hw.id);
      const st = computeWalkerStats(hw.blueprint, null, availForHw);
      const rep = getWalkerRepairInfo(hw);
      const rebuildMissing = hw.destroyed ? getRebuildMissingParts(leaderProfile, hw) : [];
      const maxChestSlots = st.chestCount * ODNR_CONFIG.chestInvSlots;
      const maxRackCrates = (st.rackCount || 0) * ODNR_CONFIG.rackMaxCrates;
      return {
        id: hw.id,
        blueprint: hw.blueprint,
        chestLoadout: hw.chestLoadout || [],
        maxChestSlots,
        rackCrates: Math.max(0, Math.min(maxRackCrates, Math.floor(Number(hw.rackCrates) || 0))),
        maxRackCrates,
        moduleHps: hw.moduleHps || {},
        destroyed: Boolean(hw.destroyed),
        walkerStats: st,
        damagedCount: rep.damagedCount,
        destroyedCount: rep.destroyedCount,
        repairCost: rep.cost,
        rebuildMissing
      };
    });
  }

  function sendProfileSync(session) {
    ensurePermanentPartsFloor(session.acc);
    const p = session.acc.profile;
    if (!p.outlawPass) p.outlawPass = { xp: 0, claimedLevels: [] };
    const leaderS = getPartyLeaderSession(session);
    const isSquadLeader = leaderS.id === session.id;
    const leaderP = leaderS.acc.profile;
    const daysLeft = Math.max(0, Math.ceil((seasonStartedAt + SEASON_MS - Date.now()) / 86400000));

    const fleet = buildFleetPayloadForProfile(leaderP);
    const selHw = getSelectedHangarWalker(leaderP);
    const selEntry = fleet.find((f) => f.id === selHw?.id) || fleet[0] || null;
    const otherUsedParts = isSquadLeader && selHw
      ? getUsedPartsAcrossActiveWalkers(p.walkers, selHw.id)
      : getUsedPartsAcrossActiveWalkers(p.walkers, null);
    const allUsedParts = getUsedPartsAcrossActiveWalkers(p.walkers, null);

    const pendingStolen = (session.acc.pendingStolenWalkers || []).map((sw) => {
      const st = computeWalkerStats(sw.blueprint, sw.moduleHps);
      return {
        id: sw.id,
        name: sw.blueprint?.name || "Captured Walker",
        originalOwner: sw.originalOwner || "Enemy Outlaw",
        legsName: PARTS[sw.blueprint?.legsId]?.name || "Legs",
        moduleCount: (sw.blueprint?.modules || []).length,
        maxSpeed: st.maxSpeed,
        chestCount: st.chestCount,
        rackCount: st.rackCount || 0
      };
    });

    sendJson(session.ws, {
      type: "profile_sync",
      seasonId, daysUntilWipe: daysLeft, name: session.acc.name,
      totalMapPlayers: getTotalActiveMapPlayers(),
      credits: p.credits,
      dirtyMoney: p.hangarStash?.dirty_money || 0,
      scraps: getScrapCountsFromStash(p.hangarStash),
      hangarStash: p.hangarStash,
      playerLoadout: p.playerLoadout,
      partInventory: p.partInventory,
      permanentParts: session.acc.permanentParts || {},
      outlawPass: p.outlawPass,
      otherUsedParts,
      allUsedParts,
      isSquadLeader,
      fleetOwnerName: leaderS.acc.name,
      fleet,
      selectedWalkerId: selEntry ? selEntry.id : null,
      chestLoadout: selEntry ? selEntry.chestLoadout : [],
      maxChestSlots: selEntry ? selEntry.maxChestSlots : 0,
      rackCrates: selEntry ? selEntry.rackCrates : 0,
      maxRackCrates: selEntry ? selEntry.maxRackCrates : 0,
      blueprint: selEntry ? selEntry.blueprint : null,
      walkerStats: selEntry ? selEntry.walkerStats : null,
      pendingStolenWalkers: pendingStolen,
      stats: p.stats
    });
  }

  // ==================== OUTLAW PASS XP & REWARD CLAIMING ====================
  function awardMatchPassXp(w, pState, amount, reason = "") {
    if (!pState || amount <= 0) return;
    pState.matchXp = (pState.matchXp || 0) + Math.round(amount);
    const ms = sessions.get(pState.id);
    if (ms) {
      sendJson(ms.ws, {
        type: "toast",
        text: `+${Math.round(amount)} Outlaw Pass XP${reason ? ` (${reason})` : ""}! [Match: ${pState.matchXp} XP]`,
        color: "#c084fc"
      });
    }
  }

  function finalizeMatchPassXp(session, pState, exitMode = "lose") {
    if (!session || !pState || pState.xpFinalized) return 0;
    pState.xpFinalized = true;
    const rawXp = Math.max(0, Math.round(pState.matchXp || 0));
    if (rawXp <= 0) return 0;

    let mult = OUTLAW_PASS.deathKeepMult;
    let tag = "Match Ended (30% kept)";
    if (exitMode === "extract") {
      mult = OUTLAW_PASS.extractBonusMult;
      tag = "+10% Extraction Bonus";
    } else if (exitMode === "retreat") {
      mult = OUTLAW_PASS.retreatPenaltyMult;
      tag = "-40% Emergency Return Penalty";
    }

    const finalXp = Math.max(1, Math.round(rawXp * mult));
    const p = session.acc.profile;
    if (!p.outlawPass) p.outlawPass = { xp: 0, claimedLevels: [] };

    const prevLv = getOutlawPassProgress(p.outlawPass.xp).level;
    p.outlawPass.xp = (p.outlawPass.xp || 0) + finalXp;
    const nextLv = getOutlawPassProgress(p.outlawPass.xp).level;
    markDirty();

    sendJson(session.ws, {
      type: "toast",
      text: `Outlaw Pass: +${finalXp} XP banked (${tag})!`,
      color: exitMode === "extract" ? "#4ade80" : exitMode === "retreat" ? "#fb923c" : "#c084fc"
    });
    if (nextLv > prevLv) {
      sendJson(session.ws, { type: "sfx", k: "pass_claim" });
      sendJson(session.ws, {
        type: "toast",
        text: `OUTLAW PASS LEVEL UP! Reached Level ${nextLv} — open Outlaw Pass to claim rewards!`,
        color: "#facc15"
      });
    }
    return finalXp;
  }

  function grantPassLevelRewards(acc, levelDef) {
    if (!acc || !levelDef) return;
    const p = acc.profile;
    if (!acc.permanentParts || typeof acc.permanentParts !== "object") acc.permanentParts = {};

    for (const rw of (levelDef.rewards || [])) {
      const qty = Math.max(1, Math.floor(Number(rw.qty) || 1));
      if (rw.kind === "part" && rw.partId && PARTS[rw.partId]) {
        p.partInventory[rw.partId] = (p.partInventory[rw.partId] || 0) + qty;
        if (rw.permanent) {
          acc.permanentParts[rw.partId] = (acc.permanentParts[rw.partId] || 0) + qty;
        }
      } else if (rw.kind === "item" && rw.itemId && ITEMS[rw.itemId]) {
        p.hangarStash[rw.itemId] = (p.hangarStash[rw.itemId] || 0) + qty;
      }
    }
    ensurePermanentPartsFloor(acc);
  }

  function claimSinglePassLevel(session, levelNum) {
    const p = session.acc.profile;
    if (!p.outlawPass) p.outlawPass = { xp: 0, claimedLevels: [] };
    const lv = parseInt(levelNum, 10);
    const def = OUTLAW_PASS.levels.find((l) => l.level === lv);
    if (!def) return { ok: false, reason: "Invalid pass level." };

    const prog = getOutlawPassProgress(p.outlawPass.xp);
    if (prog.level < lv) return { ok: false, reason: `Reach Outlaw Pass Level ${lv} first!` };
    if (p.outlawPass.claimedLevels.includes(lv)) return { ok: false, reason: `Level ${lv} already claimed.` };

    p.outlawPass.claimedLevels.push(lv);
    p.outlawPass.claimedLevels.sort((a, b) => a - b);
    grantPassLevelRewards(session.acc, def);
    markDirty();
    return { ok: true, def };
  }

  function markPaidLedgerSold(acc, partId, unitsSold) {
    if (!acc || !Array.isArray(acc.paidLedger) || unitsSold <= 0) return;
    let rem = unitsSold;
    for (const entry of acc.paidLedger) {
      if (rem <= 0) break;
      if (!entry || !entry.paid || entry.soldOnMarket || entry.kind !== "part" || entry.partId !== partId) continue;
      const eq = Math.max(1, Number(entry.qty) || 1);
      if (eq <= rem) {
        entry.soldOnMarket = true;
        rem -= eq;
      } else {
        entry.qty = eq - rem;
        rem = 0;
      }
    }
  }
  // ==================== CRATES, SUPPLY CRATES, HEAVY PROPS, SPAWNS & BOTS ====================
  function spawnDroppedLootCrate(w, x, z, items, tier = "player_wreck") {
    if (!w || !Array.isArray(items) || items.length === 0) return null;
    const clean = items.filter((it) => it && it.qty > 0 && ITEMS[it.itemId]).map((it) => ({ itemId: it.itemId, qty: it.qty }));
    if (clean.length === 0) return null;

    const cid = `cr_drop_${w.crateSeq++}`;
    const crate = {
      id: cid, tier,
      x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10,
      y: getDesertHeight(x, z, w.seed),
      items: clean,
      topRarity: getHighestRarityOfItems(clean)
    };
    w.crates.set(cid, crate);
    const pub = serializeCratePublic(crate);
    for (const [sid, ps] of w.players.entries()) {
      if (Math.hypot(ps.wx - crate.x, ps.wz - crate.z) <= 290) {
        if (!ps.knownCrateIds) ps.knownCrateIds = new Set();
        ps.knownCrateIds.add(cid);
        const ms = sessions.get(sid);
        if (ms) sendJson(ms.ws, { type: "crate_spawned", crate: pub });
      }
    }
    return crate;
  }

  function syncCrateState(w, crate) {
    if (!crate.items || crate.items.length === 0) {
      w.crates.delete(crate.id);
      for (const [sid, ps] of w.players.entries()) {
        if (ps.knownCrateIds && ps.knownCrateIds.delete(crate.id)) {
          const ms = sessions.get(sid);
          if (ms) sendJson(ms.ws, { type: "crate_looted", crateId: crate.id });
        }
      }
    } else {
      const nextRarity = getHighestRarityOfItems(crate.items);
      if (crate.topRarity !== nextRarity) {
        crate.topRarity = nextRarity;
        const pub = serializeCratePublic(crate);
        for (const [sid, ps] of w.players.entries()) {
          if (ps.knownCrateIds && ps.knownCrateIds.has(crate.id)) {
            const ms = sessions.get(sid);
            if (ms) sendJson(ms.ws, { type: "crate_updated", crate: pub });
          }
        }
      }
    }
  }

  function clearPlayerSupplyTransfer(w, pState) {
    if (!pState || !pState.supplyTransfer) return;
    if (pState.supplyTransfer.dirtySc && w) w._propsDirty = true;
    pState.supplyTransfer = null;
  }

  function dropPlayerCarriedProp(w, pState, forceGround = false) {
    if (!w || !pState || !pState.carryingPartId) return null;
    const partId = pState.carryingPartId;
    pState.carryingPartId = null;

    const curW = (!forceGround && pState.onWalkerId) ? w.walkers.get(pState.onWalkerId) : null;
    const onIntactWalker = Boolean(curW && !curW.destroyed);

    const pid = `prop_drop_${w.propSeq++}`;
    let prop;
    if (onIntactWalker) {
      const c = Math.cos(curW.yaw), sn = Math.sin(curW.yaw);
      const wx = curW.x + pState.lx * c + pState.lz * sn;
      const wz = curW.z - pState.lx * sn + pState.lz * c;
      const wy = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
      prop = {
        id: pid, partId,
        x: wx, y: wy, z: wz,
        rotY: wrapAngle(curW.yaw + pState.yaw),
        onWalkerId: curW.id,
        lx: pState.lx, ly: pState.ly, lz: pState.lz,
        localRotY: pState.yaw
      };
    } else {
      const gx = pState.wx, gz = pState.wz;
      prop = {
        id: pid, partId,
        x: gx, y: getDesertHeight(gx, gz, w.seed), z: gz,
        rotY: pState.yaw || 0,
        onWalkerId: null, lx: 0, ly: 0, lz: 0, localRotY: 0
      };
    }
    w.worldProps.set(pid, prop);
    w._propsDirty = true;
    return prop;
  }

  function dropPlayerCarriedSupplyCrate(w, pState, forceGround = false) {
    if (!w || !pState || !pState.carryingSupplyCrate) return null;
    const scData = pState.carryingSupplyCrate;
    pState.carryingSupplyCrate = null;
    clearPlayerSupplyTransfer(w, pState);

    const curW = (!forceGround && pState.onWalkerId) ? w.walkers.get(pState.onWalkerId) : null;
    const onIntactWalker = Boolean(curW && !curW.destroyed);

    const scId = scData.id || `sc_${w.supplyCrateSeq++}`;
    let scObj;
    if (onIntactWalker) {
      const fwdX = -Math.sin(pState.yaw || 0) * 0.85;
      const fwdZ = -Math.cos(pState.yaw || 0) * 0.85;
      let dlx = pState.lx + fwdX;
      let dlz = pState.lz + fwdZ;
      let dly = pState.ly;
      const fy = getWalkerFloorHeightAt(dlx, dly + 0.4, dlz, curW.blueprint, curW.moduleHps);
      if (fy === null) { dlx = pState.lx; dlz = pState.lz; }
      else dly = fy;

      const c = Math.cos(curW.yaw), sn = Math.sin(curW.yaw);
      scObj = {
        id: scId,
        x: curW.x + dlx * c + dlz * sn,
        y: curW.y + ODNR_CONFIG.deckHeight + dly,
        z: curW.z - dlx * sn + dlz * c,
        rotY: wrapAngle(curW.yaw + (pState.yaw || 0)),
        onWalkerId: curW.id,
        lx: Math.round(dlx * 100) / 100,
        ly: Math.round(dly * 100) / 100,
        lz: Math.round(dlz * 100) / 100,
        localRotY: pState.yaw || 0,
        onRackUid: null,
        rackSlotIdx: -1,
        items: Array.isArray(scData.items) ? scData.items : []
      };
    } else {
      const gx = pState.wx - Math.sin(pState.yaw || 0) * 0.85;
      const gz = pState.wz - Math.cos(pState.yaw || 0) * 0.85;
      scObj = {
        id: scId,
        x: Math.round(gx * 10) / 10,
        y: getDesertHeight(gx, gz, w.seed),
        z: Math.round(gz * 10) / 10,
        rotY: pState.yaw || 0,
        onWalkerId: null,
        lx: 0, ly: 0, lz: 0, localRotY: 0,
        onRackUid: null,
        rackSlotIdx: -1,
        items: Array.isArray(scData.items) ? scData.items : []
      };
    }
    w.supplyCrates.set(scId, scObj);
    w._propsDirty = true;
    return scObj;
  }

  function detachWalkerPropsToGround(w, walkerId) {
    if (!w || !walkerId) return;
    let touched = false;
    for (const pr of w.worldProps.values()) {
      if (pr.onWalkerId === walkerId) {
        pr.onWalkerId = null;
        pr.y = getDesertHeight(pr.x, pr.z, w.seed);
        touched = true;
      }
    }
    let idx = 0;
    for (const sc of w.supplyCrates.values()) {
      if (sc.onWalkerId === walkerId) {
        sc.onWalkerId = null;
        sc.onRackUid = null;
        sc.rackSlotIdx = -1;
        const jitterA = idx * 1.45;
        sc.x += Math.cos(jitterA) * 0.55;
        sc.z += Math.sin(jitterA) * 0.55;
        sc.y = getDesertHeight(sc.x, sc.z, w.seed);
        idx++;
        touched = true;
      }
    }
    if (touched) w._propsDirty = true;
  }

  function findFreeRackSlot(w, walkerId, rackUid) {
    const used = new Set();
    for (const sc of w.supplyCrates.values()) {
      if (sc.onWalkerId === walkerId && sc.onRackUid === rackUid && sc.rackSlotIdx >= 0) {
        used.add(sc.rackSlotIdx);
      }
    }
    for (let i = 0; i < ODNR_CONFIG.rackMaxCrates; i++) {
      if (!used.has(i)) return i;
    }
    return -1;
  }

  function resolveSupplyTransferTarget(w, pState, targetKind, targetId, targetWalkerId) {
    if (targetKind === "crate") {
      const cr = w.crates.get(targetId);
      if (!cr) return null;
      if (Math.hypot(pState.wx - cr.x, pState.wz - cr.z) > 10.5 || Math.abs(pState.wy - cr.y) > 4.8) return null;
      return { slots: cr.items, maxSlots: 30, crateObj: cr, scObj: null, label: "Loot Crate" };
    }
    if (targetKind === "chest") {
      const tw = w.walkers.get(targetWalkerId || pState.onWalkerId || "");
      if (!tw || tw.destroyed) return null;
      if ((tw.moduleHps[targetId] ?? 240) <= 0) return null;
      const slots = tw.chestInventories?.[targetId];
      if (!slots) return null;
      const mod = (tw.blueprint.modules || []).find((m) => m.uid === targetId);
      if (!mod) return null;
      const mp = getModulePos(mod);
      const c = Math.cos(tw.yaw), sn = Math.sin(tw.yaw);
      const cx = tw.x + mp.lx * c + mp.lz * sn;
      const cz = tw.z - mp.lx * sn + mp.lz * c;
      const cy = tw.y + ODNR_CONFIG.deckHeight + mp.ly;
      if (Math.hypot(pState.wx - cx, pState.wz - cz) > 9.5 || Math.abs(pState.wy - cy) > 4.2) return null;
      return { slots, maxSlots: ODNR_CONFIG.chestInvSlots, crateObj: null, scObj: null, label: "Walker Chest" };
    }
    if (targetKind === "supply_crate") {
      const sc = w.supplyCrates.get(targetId);
      if (!sc) return null;
      if (Math.hypot(pState.wx - sc.x, pState.wz - sc.z) > 9.5 || Math.abs(pState.wy - sc.y) > 4.4) return null;
      return { slots: sc.items, maxSlots: ODNR_CONFIG.supplyCrateSlots, crateObj: null, scObj: sc, label: "Supply Crate" };
    }
    return null;
  }

  function findClearSpawnInWorld(w, walkerRadius) {
    let bestFallback = { x: 25, z: 35 }, bestScore = -1;
    const k = w.kingdom;
    const minSquadDistTarget = 420;
    const minBotDistTarget = 320;

    for (let tries = 0; tries < 120; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 140 + Math.random() * 880;
      const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
      if (k && Math.hypot(x - k.cx, z - k.cz) < k.rampEndR + 32) continue;

      let blocked = false;
      for (const o of w.obstacles) { if (Math.hypot(x - o.x, z - o.z) < walkerRadius + o.radius + 10) { blocked = true; break; } }
      if (!blocked) { for (const b of w.buildings) { if (Math.hypot(x - b.x, z - b.z) < walkerRadius + b.radius + 14) { blocked = true; break; } } }
      if (!blocked) { for (const rt of w.radioTowers) { if (Math.hypot(x - rt.x, z - rt.z) < walkerRadius + rt.radius + 12) { blocked = true; break; } } }
      if (!blocked) { for (const wr of w.wrecks) { if (Math.hypot(x - wr.x, z - wr.z) < walkerRadius + wr.radius + 14) { blocked = true; break; } } }
      if (!blocked) {
        for (const ow of w.walkers.values()) {
          if (Math.hypot(x - ow.x, z - ow.z) < walkerRadius + ow.footprint.collisionRadius + 32) { blocked = true; break; }
        }
      }
      if (blocked) continue;

      let minSquadDist = Infinity;
      for (const ow of w.walkers.values()) {
        if (ow.destroyed) continue;
        const sd = Math.hypot(x - ow.x, z - ow.z);
        if (sd < minSquadDist) minSquadDist = sd;
      }
      for (const ps of w.players.values()) {
        if (ps.dead) continue;
        const pd = Math.hypot(x - ps.wx, z - ps.wz);
        if (pd < minSquadDist) minSquadDist = pd;
      }

      let minBotDist = Infinity;
      for (const bot of w.bots.values()) {
        if (!bot.alive) continue;
        const bd = Math.hypot(x - bot.x, z - bot.z);
        if (bd < minBotDist) minBotDist = bd;
      }

      const cappedSquad = Math.min(minSquadDist, 900);
      const cappedBot = Math.min(minBotDist, 600);
      const score = cappedSquad * 2.5 + cappedBot;
      if (score > bestScore) { bestScore = score; bestFallback = { x, z }; }

      if (minSquadDist >= minSquadDistTarget && minBotDist >= minBotDistTarget) {
        return { x, z };
      }
    }
    return bestFallback;
  }

  function trySpawnDistantBot(w, now) {
    const k = w.kingdom;
    const minPlayerDist = 420;
    const botRadius = 15.0;

    for (let tries = 0; tries < 60; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 520 + Math.random() * 640;
      const x = Math.round(Math.cos(ang) * rad);
      const z = Math.round(Math.sin(ang) * rad);

      if (k && Math.hypot(x - k.cx, z - k.cz) < k.rampEndR + 40) continue;

      let tooClose = false;
      for (const ps of w.players.values()) {
        if (Math.hypot(x - ps.wx, z - ps.wz) < minPlayerDist) { tooClose = true; break; }
      }
      if (tooClose) continue;
      for (const wk of w.walkers.values()) {
        if (!wk.destroyed && Math.hypot(x - wk.x, z - wk.z) < minPlayerDist) { tooClose = true; break; }
      }
      if (tooClose) continue;
      for (const ob of w.bots.values()) {
        if (ob.alive && Math.hypot(x - ob.x, z - ob.z) < 260) { tooClose = true; break; }
      }
      if (tooClose) continue;

      let blocked = false;
      for (const b of w.buildings) { if (Math.hypot(x - b.x, z - b.z) < botRadius + b.radius + 14) { blocked = true; break; } }
      if (!blocked) { for (const o of w.obstacles) { if (Math.hypot(x - o.x, z - o.z) < botRadius + o.radius + 10) { blocked = true; break; } } }
      if (!blocked) { for (const rt of w.radioTowers) { if (Math.hypot(x - rt.x, z - rt.z) < botRadius + rt.radius + 10) { blocked = true; break; } } }
      if (!blocked) { for (const wr of w.wrecks) { if (Math.hypot(x - wr.x, z - wr.z) < botRadius + wr.radius + 10) { blocked = true; break; } } }
      if (blocked) continue;

      const isGolden = Math.random() < 0.35;
      const rarity = isGolden ? "legendary" : "epic";
      const maxHp = isGolden ? 740 : 540;
      const id = `bot_${w.botSeq++}`;
      const name = BOT_NAMES[w.botSeq % BOT_NAMES.length];

      w.bots.set(id, {
        id, name, rarity,
        smokeColor: RARITIES[rarity]?.color || "#a855f7",
        x, y: getDesertHeight(x, z, w.seed), z,
        yaw: Math.random() * Math.PI * 2, vFwd: 0,
        hp: maxHp, maxHp, radius: 13.5, alive: true,
        destroyedAt: 0, fallTiltX: 0, fallTiltZ: 0,
        patrolX: x, patrolZ: z,
        nextFireAt: now + 4000, nextPatrolAt: now + 5000
      });
      return true;
    }
    return false;
  }

  function releasePlayerStation(wObj, pState) {
    if (!wObj || !pState.stationUid) return;
    if (wObj.stationUsers.get(pState.stationUid) === pState.id) wObj.stationUsers.delete(pState.stationUid);
    pState.stationUid = null;
    pState.stationType = null;
  }

  // ==================== SHARED SQUAD BEDS & MULTI-WALKER EXTRACTION ====================
  function findValidRespawnBed(w, accNameLower, homeWalkerId = null) {
    if (!w || !accNameLower) return null;
    let homeFallback = null;

    for (const wk of w.walkers.values()) {
      if (wk.destroyed) continue;
      for (const m of (wk.blueprint.modules || [])) {
        if (PARTS[m.partId]?.category !== "bed") continue;
        const hp = wk.moduleHps[m.uid] ?? PARTS[m.partId].hp;
        if (hp <= 0) continue;
        if (!isBedOwnedBy(wk, m.uid, accNameLower)) continue;

        if (homeWalkerId && wk.id === homeWalkerId) {
          if (!homeFallback) homeFallback = { walker: wk, bedUid: m.uid };
        } else {
          // Prefer newly claimed enemy bed; if lost/broken, falls back to original Walker's bed
          return { walker: wk, bedUid: m.uid };
        }
      }
    }
    return homeFallback;
  }

  function releasePlayerOtherExtraClaimedBeds(w, accNameLower, homeWalkerId, keepWalkerId, keepModUid) {
    let released = false;
    for (const wk of w.walkers.values()) {
      if (wk.id === homeWalkerId) continue;
      for (const m of (wk.blueprint.modules || [])) {
        if (PARTS[m.partId]?.category !== "bed") continue;
        if (wk.id === keepWalkerId && m.uid === keepModUid) continue;
        const owners = getBedOwnerList(wk, m.uid);
        const idx = owners.indexOf(accNameLower);
        if (idx >= 0) {
          owners.splice(idx, 1);
          wk.bedOwners[m.uid] = owners;
          if (owners.length === 0 && wk.bedSquadId) delete wk.bedSquadId[m.uid];
          released = true;
        }
      }
    }
    return released;
  }

  function syncDeadPlayersRespawnStatus(w) {
    if (!w) return;
    for (const ps of w.players.values()) {
      if (!ps.dead) continue;
      const ms = sessions.get(ps.id);
      if (!ms) continue;
      const canNow = Boolean(findValidRespawnBed(w, ps.nameLower, ps.homeWalkerId));
      sendJson(ms.ws, { type: "respawn_status", canRespawn: canNow });
    }
  }

  function collectWalkerChestItems(wk) {
    const all = [];
    for (const slots of Object.values(wk.chestInventories || {})) {
      for (const it of slots) addItemToSlots(all, it.itemId, it.qty, 999);
    }
    return all;
  }

  function clearWalkerChests(wk) {
    for (const uid of Object.keys(wk.chestInventories || {})) wk.chestInventories[uid] = [];
  }

  function getSquadPlayersInWorld(w, squadId) {
    const list = [];
    for (const ps of w.players.values()) {
      if (ps.homeWalkerId === squadId) list.push(ps);
    }
    return list;
  }

  function getSquadExtractableWalkersAtBeacon(w, squadId, ex) {
    const homeWkRaw = w.walkers.get(squadId) || null;
    const homeInCircle = Boolean(
      homeWkRaw && !homeWkRaw.destroyed && Math.hypot(homeWkRaw.x - ex.x, homeWkRaw.z - ex.z) <= ex.radius
    );
    const stolenInCircle = [];
    for (const ow of w.walkers.values()) {
      if (ow.destroyed || ow.id === squadId) continue;
      if (Math.hypot(ow.x - ex.x, ow.z - ex.z) > ex.radius) continue;
      if (isWalkerClaimedBySquad(ow, squadId)) {
        stolenInCircle.push(ow);
        if (stolenInCircle.length >= 4) break;
      }
    }
    return { homeWk: homeInCircle ? homeWkRaw : null, stolenWalkers: stolenInCircle };
  }

  function checkSquadInExtractionCircle(w, squadId, specificExtractId = null) {
    if (!w || !squadId) return { ok: false, extract: null, homeWk: null, stolenWalkers: [], reason: "No active squad" };

    let chosenEx = null;
    let chosenData = null;

    if (specificExtractId) {
      chosenEx = w.extractions.find((e) => e.id === specificExtractId) || null;
      if (!chosenEx) return { ok: false, extract: null, homeWk: null, stolenWalkers: [], reason: "Beacon unavailable" };
      chosenData = getSquadExtractableWalkersAtBeacon(w, squadId, chosenEx);
      if (!chosenData.homeWk && chosenData.stolenWalkers.length === 0) {
        return {
          ok: false, extract: chosenEx, homeWk: null, stolenWalkers: [],
          reason: "Your Walker (or a stolen Walker with a claimed bed) left the extraction circle!"
        };
      }
    } else {
      for (const ex of w.extractions) {
        const data = getSquadExtractableWalkersAtBeacon(w, squadId, ex);
        if (data.homeWk || data.stolenWalkers.length > 0) {
          chosenEx = ex;
          chosenData = data;
          break;
        }
      }
      if (!chosenEx || !chosenData) {
        return {
          ok: false, extract: null, homeWk: null, stolenWalkers: [],
          reason: "Your Walker is not inside a green Extraction Circle (stolen Walkers require a squad-claimed bed)!"
        };
      }
    }

    const squadPlayers = getSquadPlayersInWorld(w, squadId);
    const outsideNames = [];
    for (const ps of squadPlayers) {
      if (ps.dead) continue;
      if (ps.onWalkerId) {
        const onWk = w.walkers.get(ps.onWalkerId);
        if (onWk && !onWk.destroyed) syncPlayerWorldPosOnWalker(ps, onWk);
      }
      if (Math.hypot(ps.wx - chosenEx.x, ps.wz - chosenEx.z) > chosenEx.radius + 1.5) {
        outsideNames.push(ps.name);
      }
    }
    if (outsideNames.length > 0) {
      return {
        ok: false,
        extract: chosenEx,
        homeWk: chosenData.homeWk,
        stolenWalkers: chosenData.stolenWalkers,
        reason: `Waiting for squad inside circle: ${outsideNames.join(", ")}`
      };
    }

    return {
      ok: true,
      extract: chosenEx,
      homeWk: chosenData.homeWk,
      stolenWalkers: chosenData.stolenWalkers,
      reason: ""
    };
  }

  function extractWalkerDeckAssets(w, wk, targetItemsArr, recipientSession) {
    const chestAll = collectWalkerChestItems(wk);
    for (const it of chestAll) addItemToSlots(targetItemsArr, it.itemId, it.qty, 999);
    clearWalkerChests(wk);

    for (const [pid, pr] of Array.from(w.worldProps.entries())) {
      if (pr.onWalkerId === wk.id) {
        addItemToSlots(targetItemsArr, `part_${pr.partId}`, 1, 999);
        w.worldProps.delete(pid);
        w._propsDirty = true;
        if (recipientSession) {
          sendJson(recipientSession.ws, { type: "toast", text: `EXTRACTED FROM DECK: ${PARTS[pr.partId]?.name || "Bertha-X"} [CHROMIUM]!`, color: "#d4dce6" });
        }
      }
    }
    let extractedCrateCount = 0;
    for (const [scId, sc] of Array.from(w.supplyCrates.entries())) {
      if (sc.onWalkerId === wk.id) {
        addItemToSlots(targetItemsArr, "supply_crate", 1, 999);
        for (const it of (sc.items || [])) addItemToSlots(targetItemsArr, it.itemId, it.qty, 999);
        w.supplyCrates.delete(scId);
        w._propsDirty = true;
        extractedCrateCount++;
      }
    }
    if (extractedCrateCount > 0 && recipientSession) {
      sendJson(recipientSession.ws, {
        type: "toast",
        text: `EXTRACTED ${extractedCrateCount} Supply Crate(s) & contents from ${wk.blueprint?.name || "Walker"}!`,
        color: "#4ade80"
      });
    }
  }

  function ejectStrangersFromWalker(w, wk, exemptSquadId) {
    for (const ps of w.players.values()) {
      if (ps.dead || ps.onWalkerId !== wk.id || ps.homeWalkerId === exemptSquadId) continue;
      releasePlayerStation(wk, ps);
      syncPlayerWorldPosOnWalker(ps, wk);
      ps.onWalkerId = null;
      ps.grounded = false;
      ps.wy = getDesertHeight(ps.wx, ps.wz, w.seed);
      ps.grounded = true;
      ps.fallPeakY = ps.wy;
      ps.posSeq = (ps.posSeq || 1) + 1;
      const ms = sessions.get(ps.id);
      if (ms) sendJson(ms.ws, { type: "toast", text: "The Walker you were standing on extracted!", color: "#f59e0b" });
    }
  }

  function completeSquadExtraction(w, squadId, extractId) {
    const ex = w.extractions.find((e) => e.id === extractId);
    if (!ex) return;

    w.squadExitTimers.delete(squadId);
    const { homeWk: homeInCircle, stolenWalkers } = getSquadExtractableWalkersAtBeacon(w, squadId, ex);
    const origHomeWk = w.walkers.get(squadId) || null;
    const squadPlayers = getSquadPlayersInWorld(w, squadId);
    if (squadPlayers.length === 0) return;

    // Identify the Squad Leader (recipient of extracted Walker chests & stolen Walkers)
    let leaderSession = null;
    for (const ps of squadPlayers) {
      const ms = sessions.get(ps.id);
      if (!ms) continue;
      if (origHomeWk && ms.acc.nameLower === origHomeWk.ownerNameLower) { leaderSession = ms; break; }
      if (!leaderSession) leaderSession = ms;
    }
    const leaderAcc = leaderSession ? leaderSession.acc : (origHomeWk ? accounts.get(origHomeWk.ownerNameLower) : null);

    const leaderBonusLoot = [];

    // 1. Handle Original Walker
    if (homeInCircle) {
      homeInCircle.safelyExtracted = true;
      if (leaderAcc) saveLiveDamageToHangarWalker(leaderAcc, homeInCircle.hangarWalkerId, homeInCircle.moduleHps);
      extractWalkerDeckAssets(w, homeInCircle, leaderBonusLoot, leaderSession);
      ejectStrangersFromWalker(w, homeInCircle, squadId);
      w.walkers.delete(homeInCircle.id);
      broadcastToWorld(w, { type: "walker_removed", walkerId: homeInCircle.id });
    } else if (origHomeWk) {
      // Original Walker was NOT in the extraction circle -> Total Loss (becomes Phantom in Hangar, its loot is NOT saved!)
      const ownerAcc = accounts.get(origHomeWk.ownerNameLower);
      if (ownerAcc && markHangarWalkerDestroyed(ownerAcc, origHomeWk.hangarWalkerId)) markDirty();
      origHomeWk.safelyExtracted = false;

      // Keep origHomeWk in world only if another squad has a claimed bed on it; otherwise remove & drop its loot
      let claimedByOther = false;
      for (const m of (origHomeWk.blueprint?.modules || [])) {
        if (PARTS[m.partId]?.category === "bed" && (origHomeWk.moduleHps[m.uid] ?? PARTS[m.partId].hp) > 0) {
          const bSq = origHomeWk.bedSquadId?.[m.uid];
          if (bSq && bSq !== squadId && getBedOwnerList(origHomeWk, m.uid).length > 0) { claimedByOther = true; break; }
        }
      }
      if (!claimedByOther && !origHomeWk.destroyed) {
        detachWalkerPropsToGround(w, origHomeWk.id);
        const leftover = collectWalkerChestItems(origHomeWk);
        if (leftover.length > 0) spawnDroppedLootCrate(w, origHomeWk.x, origHomeWk.z, leftover, "player_wreck");
        clearWalkerChests(origHomeWk);
        ejectStrangersFromWalker(w, origHomeWk, squadId);
        w.walkers.delete(origHomeWk.id);
        broadcastToWorld(w, { type: "walker_removed", walkerId: origHomeWk.id });
      }
      if (leaderSession) {
        sendJson(leaderSession.ws, {
          type: "toast",
          text: "Original Walker was NOT in the extraction circle — total loss (Phantom in Hangar, original chest loot lost)!",
          color: "#ef4444"
        });
      }
    }

    // 2. Handle Stolen Enemy Walkers in the Extraction Circle (up to 4)
    if (stolenWalkers.length > 0 && leaderAcc) {
      if (!Array.isArray(leaderAcc.pendingStolenWalkers)) leaderAcc.pendingStolenWalkers = [];
      for (const sw of stolenWalkers) {
        extractWalkerDeckAssets(w, sw, leaderBonusLoot, leaderSession);

        const prevOwnerAcc = accounts.get(sw.ownerNameLower);
        if (prevOwnerAcc && markHangarWalkerDestroyed(prevOwnerAcc, sw.hangarWalkerId)) {
          markDirty();
        }
        sw.safelyExtracted = false;

        leaderAcc.pendingStolenWalkers.push({
          id: `stolen_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
          originalOwner: sw.ownerName,
          blueprint: JSON.parse(JSON.stringify(sw.blueprint)),
          moduleHps: compactDamageMap(sw)
        });

        ejectStrangersFromWalker(w, sw, squadId);
        w.walkers.delete(sw.id);
        broadcastToWorld(w, { type: "walker_removed", walkerId: sw.id });

        // Notify original owner's crew if still in match
        for (const cid of sw.crewIds) {
          const oms = sessions.get(cid);
          if (oms) {
            sendJson(oms.ws, { type: "toast", text: `Your Walker "${sw.blueprint?.name || "Walker"}" was stolen and extracted by enemy Outlaws!`, color: "#ef4444" });
          }
        }
      }
      markDirty();
    }

    if (leaderAcc && leaderBonusLoot.length > 0) {
      commitItemsToAccount(leaderAcc, leaderBonusLoot);
      markDirty();
    }

    syncDeadPlayersRespawnStatus(w);

    // 3. Extract all squad members back to Hangar
    for (const ps of squadPlayers) {
      const ms = sessions.get(ps.id);
      if (!ms) continue;
      const stolenNote = stolenWalkers.length > 0
        ? ` Captured ${stolenWalkers.length} enemy Walker(s)!`
        : "";
      sendJson(ms.ws, {
        type: "toast",
        text: `EXTRACTION COMPLETE!${stolenNote} (+10% Outlaw Pass XP)`,
        color: "#4ade80"
      });
      exitPlayerToHangar(ms, "extract", null, false, true);
    }
  }

  // ==================== SEAMLESS SOLO-SQUAD SERVER TRANSFER ====================
  function transferSquadToWorld(oldW, wk, newW, now = Date.now()) {
    if (!oldW || !wk || !newW || wk.destroyed) return false;
    if (!worlds.has(newW.id) || newW.players.size <= 0) {
      wk.transferState = null;
      return false;
    }

    const sp = findClearSpawnInWorld(newW, wk.footprint.collisionRadius);

    oldW.walkers.delete(wk.id);
    oldW.squadExitTimers.delete(wk.id);
    broadcastToWorld(oldW, { type: "walker_removed", walkerId: wk.id });

    const movedProps = [];
    for (const [pid, pr] of Array.from(oldW.worldProps.entries())) {
      if (pr.onWalkerId === wk.id) {
        oldW.worldProps.delete(pid);
        movedProps.push(pr);
      }
    }

    const movedSupplyCrates = [];
    for (const [scId, sc] of Array.from(oldW.supplyCrates.entries())) {
      if (sc.onWalkerId === wk.id) {
        oldW.supplyCrates.delete(scId);
        movedSupplyCrates.push(sc);
      }
    }
    oldW._propsDirty = true;

    wk.x = sp.x;
    wk.z = sp.z;
    wk.y = getDesertHeight(sp.x, sp.z, newW.seed);
    wk.yaw = 0;
    wk.throttle = 0; wk.helmTurn = 0; wk.helmStrafe = 0;
    wk.vFwd = 0; wk.vStrafe = 0; wk.angVel = 0;
    wk.hornActive = false;
    wk.activeCollKeys = new Set();
    wk.stationUsers.clear();
    wk.joinedAt = now;
    wk.stormAt = now + ODNR_CONFIG.squadDurationMs;
    wk.aloneSince = 0;
    wk.transferState = null;
    wk.lastWorldId = oldW.id;

    newW.walkers.set(wk.id, wk);

    for (const pr of movedProps) {
      const newPid = `prop_tr_${newW.propSeq++}`;
      pr.id = newPid;
      pr.x = wk.x + (pr.lx || 0);
      pr.z = wk.z + (pr.lz || 0);
      pr.y = wk.y + ODNR_CONFIG.deckHeight + (pr.ly || 0);
      newW.worldProps.set(newPid, pr);
    }

    for (const sc of movedSupplyCrates) {
      const newScId = `sc_tr_${newW.supplyCrateSeq++}`;
      sc.id = newScId;
      sc.x = wk.x + (sc.lx || 0);
      sc.z = wk.z + (sc.lz || 0);
      sc.y = wk.y + ODNR_CONFIG.deckHeight + (sc.ly || 0);
      newW.supplyCrates.set(newScId, sc);
    }
    newW._propsDirty = true;

    broadcastToWorld(newW, {
      type: "walker_joined",
      walker: { id: wk.id, ownerName: wk.ownerName, blueprint: wk.blueprint }
    });

    const movedSessions = [];
    for (const cid of Array.from(wk.crewIds)) {
      const pState = oldW.players.get(cid);
      const ms = sessions.get(cid);
      if (!pState || !ms) {
        wk.crewIds.delete(cid);
        continue;
      }

      if (pState.onWalkerId) {
        const prevW = oldW.walkers.get(pState.onWalkerId);
        if (prevW) releasePlayerStation(prevW, pState);
      }

      oldW.players.delete(cid);
      ms.worldId = newW.id;
      ms.acc.lastWorldId = oldW.id;
      const party = ms.partyCode ? parties.get(ms.partyCode) : null;
      if (party) party.lastWorldId = oldW.id;

      pState.openContainer = null;
      pState.bedClaim = null;
      clearPlayerSupplyTransfer(oldW, pState);
      pState.vaultTransfer = null;
      pState.stationUid = null;
      pState.stationType = null;
      pState.squadStormAt = wk.stormAt;

      if (pState.onWalkerId !== wk.id) {
        const ownedBed = Object.keys(wk.bedOwners).find((u) => isBedOwnedBy(wk, u, ms.acc.nameLower)) || null;
        const safeDeck = findSafeDeckPoint(wk, ownedBed);
        pState.onWalkerId = wk.id;
        pState.lx = safeDeck.lx; pState.ly = safeDeck.ly; pState.lz = safeDeck.lz;
      }
      syncPlayerWorldPosOnWalker(pState, wk);
      pState.vy = 0; pState.lvx = 0; pState.lvz = 0; pState.wvx = 0; pState.wvz = 0;
      pState.grounded = true;
      pState.fallPeakY = pState.wy;
      pState.posSeq = (pState.posSeq || 1) + 1;
      pState.knownCrateIds = new Set();
      pState.nextCrateSyncAt = 0;
      pState.lastVisPropSig = "";
      pState.lastPropPushAt = 0;
      pState.airStartAt = 0;
      pState.airHoverMs = 0;
      pState.acDistWin = 0;
      pState.acTimeWin = 0;

      newW.players.set(cid, pState);
      movedSessions.push(ms);
    }

    const allWalkersMeta = [];
    for (const ow of newW.walkers.values()) {
      allWalkersMeta.push({ id: ow.id, ownerName: ow.ownerName, blueprint: ow.blueprint });
    }
    const worldLayoutPayload = buildWorldLayoutPayload(newW);

    for (const ms of movedSessions) {
      sendJson(ms.ws, {
        type: "expedition_transfer",
        walkerId: wk.id,
        walkers: allWalkersMeta,
        world: worldLayoutPayload
      });
      sendJson(ms.ws, {
        type: "toast",
        text: `Transferred to ${newW.biome.name} (${newW.id}) with active players! Squad timer reset to 20:00.`,
        color: "#38bdf8"
      });
    }

    console.log(`[ODNR] Transferred solo squad (${wk.ownerName}) from ${oldW.id} -> ${newW.id} (${newW.biome.name}).`);
    cleanupEmptyWorlds();
    broadcastGlobalPopulation();
    return true;
  }

  function killPlayer(w, pState, reasonText = "You were eliminated!", killerSession = null) {
    if (pState.dead) return;
    const ms = sessions.get(pState.id);
    const curW = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
    if (curW) {
      if (!curW.destroyed) syncPlayerWorldPosOnWalker(pState, curW);
      releasePlayerStation(curW, pState);
    }

    pState.hp = 0; pState.dead = true;
    pState.regenHpLeft = 0; pState.bedClaim = null; pState.openContainer = null;
    clearPlayerSupplyTransfer(w, pState);
    pState.vaultTransfer = null;

    if (pState.carryingPartId) {
      const droppedName = PARTS[pState.carryingPartId]?.name || "Heavy Weapon";
      dropPlayerCarriedProp(w, pState, false);
      if (ms) sendJson(ms.ws, { type: "toast", text: `You dropped ${droppedName} where you fell!`, color: "#d4dce6" });
    }

    if (pState.carryingSupplyCrate) {
      dropPlayerCarriedSupplyCrate(w, pState, false);
      if (ms) sendJson(ms.ws, { type: "toast", text: "You dropped your Supply Crate where you fell!", color: "#22c55e" });
    }

    if (killerSession && killerSession.id !== pState.id) {
      const killerState = w.players.get(killerSession.id);
      if (killerState && killerState.homeWalkerId !== pState.homeWalkerId) {
        awardMatchPassXp(w, killerState, OUTLAW_PASS.xpRewards.playerKill, `Eliminated ${pState.name}`);
      }
    }

    if (pState.inventory.length > 0) {
      spawnDroppedLootCrate(w, pState.wx, pState.wz, pState.inventory, "player_wreck");
      pState.inventory = [];
    }

    if (ms) {
      const bedInfo = findValidRespawnBed(w, ms.acc.nameLower, pState.homeWalkerId);
      sendJson(ms.ws, { type: "player_died", reason: reasonText, canRespawn: Boolean(bedInfo) });
    }
  }

  function exitPlayerToHangar(session, exitMode = "lose", dropPos = null, clearChestsToo = false, skipWalkerCleanup = false) {
    const w = getWorldById(session.worldId);
    if (w) {
      session.acc.lastWorldId = w.id;
      const party = session.partyCode ? parties.get(session.partyCode) : null;
      if (party) party.lastWorldId = w.id;

      const pState = w.players.get(session.id);
      if (pState) {
        const homeW = w.walkers.get(pState.homeWalkerId);
        const curW = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
        if (curW) {
          if (!curW.destroyed) syncPlayerWorldPosOnWalker(pState, curW);
          releasePlayerStation(curW, pState);
        }

        clearPlayerSupplyTransfer(w, pState);
        pState.vaultTransfer = null;
        finalizeMatchPassXp(session, pState, exitMode);

        const isWalkerOwner = homeW && homeW.ownerNameLower === session.acc.nameLower;
        const ownerAcc = homeW ? accounts.get(homeW.ownerNameLower) : null;

        let combined = [...pState.inventory];
        if (!skipWalkerCleanup && isWalkerOwner && homeW && !homeW.destroyed && (exitMode === "extract" || exitMode === "retreat" || clearChestsToo)) {
          const chestAll = collectWalkerChestItems(homeW);
          for (const it of chestAll) addItemToSlots(combined, it.itemId, it.qty, 999);
          clearWalkerChests(homeW);
        }

        if (exitMode === "extract") {
          if (pState.carryingPartId) {
            addItemToSlots(combined, `part_${pState.carryingPartId}`, 1, 999);
            sendJson(session.ws, { type: "toast", text: `EXTRACTED UNIQUE CHROMIUM: ${PARTS[pState.carryingPartId]?.name || "Bertha-X"}!`, color: "#d4dce6" });
            pState.carryingPartId = null;
          }
          if (pState.carryingSupplyCrate) {
            addItemToSlots(combined, "supply_crate", 1, 999);
            for (const it of (pState.carryingSupplyCrate.items || [])) addItemToSlots(combined, it.itemId, it.qty, 999);
            sendJson(session.ws, { type: "toast", text: "EXTRACTED: Supply Crate & all its loot moved to your Hangar Stash!", color: "#4ade80" });
            pState.carryingSupplyCrate = null;
          }
          if (!skipWalkerCleanup && isWalkerOwner && homeW && !homeW.destroyed) {
            extractWalkerDeckAssets(w, homeW, combined, session);
            homeW.safelyExtracted = true;
            if (ownerAcc) saveLiveDamageToHangarWalker(ownerAcc, homeW.hangarWalkerId, homeW.moduleHps);
          }
          commitItemsToAccount(session.acc, combined);
          session.acc.profile.stats.extracted = (session.acc.profile.stats.extracted || 0) + 1;
          markDirty();
        } else if (exitMode === "retreat") {
          if (pState.carryingPartId) {
            dropPlayerCarriedProp(w, pState, true);
            sendJson(session.ws, { type: "toast", text: "Emergency Return dropped your carried Chromium weapon on the ground!", color: "#f97316" });
          }
          if (pState.carryingSupplyCrate) {
            dropPlayerCarriedSupplyCrate(w, pState, true);
            sendJson(session.ws, { type: "toast", text: "Emergency Return dropped your carried Supply Crate on the ground!", color: "#f97316" });
          }
          if (!skipWalkerCleanup && homeW && !homeW.destroyed) {
            detachWalkerPropsToGround(w, homeW.id);
            homeW.safelyExtracted = true;
            if (ownerAcc) saveLiveDamageToHangarWalker(ownerAcc, homeW.hangarWalkerId, homeW.moduleHps);
          }
          const { saved, dropped } = splitEmergencyRetreatLoot(combined);
          commitItemsToAccount(session.acc, saved);
          if (dropped.length > 0 && homeW) spawnDroppedLootCrate(w, homeW.x, homeW.z, dropped, "player_wreck");
          markDirty();
        } else {
          if (pState.carryingPartId) dropPlayerCarriedProp(w, pState, true);
          if (pState.carryingSupplyCrate) dropPlayerCarriedSupplyCrate(w, pState, true);
          if (dropPos && combined.length > 0) {
            spawnDroppedLootCrate(w, dropPos.x, dropPos.z, combined, "player_wreck");
          }
          if (!skipWalkerCleanup && homeW && !homeW.safelyExtracted && isWalkerOwner && ownerAcc) {
            if (markHangarWalkerDestroyed(ownerAcc, homeW.hangarWalkerId)) markDirty();
          }
        }

        w.players.delete(session.id);
        if (homeW) {
          homeW.crewIds.delete(session.id);
          if (!skipWalkerCleanup && homeW.crewIds.size === 0 && !homeW.destroyed) {
            let claimedByOther = false;
            for (const m of (homeW.blueprint?.modules || [])) {
              if (PARTS[m.partId]?.category === "bed" && (homeW.moduleHps[m.uid] ?? PARTS[m.partId].hp) > 0) {
                const bSq = homeW.bedSquadId?.[m.uid];
                if (bSq && bSq !== homeW.id && getBedOwnerList(homeW, m.uid).length > 0) { claimedByOther = true; break; }
              }
            }
            if (!homeW.safelyExtracted && ownerAcc) {
              if (markHangarWalkerDestroyed(ownerAcc, homeW.hangarWalkerId)) markDirty();
            }
            if (!claimedByOther) {
              detachWalkerPropsToGround(w, homeW.id);
              const leftover = collectWalkerChestItems(homeW);
              if (leftover.length > 0) spawnDroppedLootCrate(w, homeW.x, homeW.z, leftover, "player_wreck");
              w.walkers.delete(homeW.id);
              broadcastToWorld(w, { type: "walker_removed", walkerId: homeW.id });
            }
          }
        }
        if (getSquadPlayersInWorld(w, pState.homeWalkerId).length === 0) {
          w.squadExitTimers.delete(pState.homeWalkerId);
        }
      }
      cleanupEmptyWorlds();
      broadcastGlobalPopulation();
    }

    session.worldId = null;
    session.walkerId = null;
    sendJson(session.ws, { type: "hangar_enter" });
    syncPartyHangar(session);
    sendPartySync(session);
    sendMarketSync(session);
  }

  function damageWalkerModule(w, wk, modUid, dmg, causeLabel = "", isSplash = false, attackerSession = null) {
    if (wk.destroyed) return "blast";
    const mod = (wk.blueprint.modules || []).find((m) => m.uid === modUid);
    if (!mod) return "blast";
    const spec = PARTS[mod.partId];
    if (!spec) return "blast";

    const prevHp = wk.moduleHps[modUid] ?? spec.hp;
    if (prevHp <= 0) return "blast";

    const nextHp = Math.max(0, Math.round(prevHp - dmg));
    wk.moduleHps[modUid] = nextHp;

    for (const cid of wk.crewIds) {
      const ms = sessions.get(cid);
      if (!ms) continue;
      if (nextHp <= 0) {
        sendJson(ms.ws, { type: "toast", text: `${spec.name} DESTROYED (Ghost 0 HP)${causeLabel}! Repair with scrap!`, color: "#ef4444" });
      } else if (!isSplash) {
        sendJson(ms.ws, { type: "toast", text: `${spec.name} hit${causeLabel} (${nextHp}/${spec.hp} HP)`, color: "#f97316" });
      }
    }

    if (nextHp <= 0 && spec.category === "bed") {
      // Keep bedOwners intact so repairing the bed later automatically restores respawn for owners!
      syncDeadPlayersRespawnStatus(w);
    }

    if (nextHp <= 0 && wk.stationUsers.has(modUid)) {
      const uidPlayer = wk.stationUsers.get(modUid);
      const ps = w.players.get(uidPlayer);
      if (ps) releasePlayerStation(wk, ps);
    }

    if (nextHp <= 0 && spec.category === "cargo" && wk.chestInventories?.[modUid]?.length > 0) {
      const mp = getModulePos(mod);
      const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
      const dropX = wk.x + mp.lx * c + mp.lz * sn;
      const dropZ = wk.z - mp.lx * sn + mp.lz * c;
      spawnDroppedLootCrate(w, dropX, dropZ, wk.chestInventories[modUid], "player_wreck");
      wk.chestInventories[modUid] = [];
      for (const cid of wk.crewIds) {
        const ms = sessions.get(cid);
        if (ms) sendJson(ms.ws, { type: "toast", text: "Loot spilled from your destroyed chest onto the ground!", color: "#f97316" });
      }
    }

    if (nextHp <= 0 && spec.category === "rack") {
      const mp = getModulePos(mod);
      const rot = getModuleRotRad(mod);
      let stackIdx = 0;
      for (const sc of w.supplyCrates.values()) {
        if (sc.onWalkerId === wk.id && sc.onRackUid === modUid) {
          sc.onRackUid = null;
          sc.rackSlotIdx = -1;
          sc.lx = Math.round((mp.lx + ((stackIdx % 2 === 0 ? -0.10 : 0.10))) * 100) / 100;
          sc.lz = Math.round((mp.lz + ((stackIdx < 2 ? -0.06 : 0.06))) * 100) / 100;
          sc.ly = Math.round((mp.ly + stackIdx * 0.56) * 100) / 100;
          sc.localRotY = wrapAngle(rot + stackIdx * 0.12);
          stackIdx++;
        }
      }
      if (stackIdx > 0) {
        w._propsDirty = true;
        for (const cid of wk.crewIds) {
          const ms = sessions.get(cid);
          if (ms) sendJson(ms.ws, { type: "toast", text: `Metal Supply Rack destroyed — ${stackIdx} Supply Crate(s) dropped stacked on deck!`, color: "#f97316" });
        }
      }
    }

    const st = computeWalkerStats(wk.blueprint, wk.moduleHps);
    if (st.aliveEngineCount <= 0 && st.aliveGenCount <= 0) {
      wk.destroyed = true;
      wk.destroyedAt = Date.now();
      wk.hornActive = false;
      wk.transferState = null;
      wk.fallTiltX = (Math.random() < 0.5 ? 1 : -1) * (0.16 + Math.random() * 0.20);
      wk.fallTiltZ = (Math.random() < 0.5 ? 1 : -1) * (0.26 + Math.random() * 0.24);
      wk.throttle = 0; wk.helmTurn = 0; wk.helmStrafe = 0; wk.vFwd = 0; wk.vStrafe = 0; wk.angVel = 0;
      wk.stationUsers.clear();

      detachWalkerPropsToGround(w, wk.id);

      if (attackerSession && !wk.crewIds.has(attackerSession.id)) {
        const killerState = w.players.get(attackerSession.id);
        if (killerState) {
          awardMatchPassXp(w, killerState, OUTLAW_PASS.xpRewards.playerKill, `Destroyed ${wk.ownerName}'s Walker`);
        }
      }

      const ownerAcc = accounts.get(wk.ownerNameLower);
      if (ownerAcc && markHangarWalkerDestroyed(ownerAcc, wk.hangarWalkerId)) markDirty();

      const droppedAll = collectWalkerChestItems(wk);
      clearWalkerChests(wk);
      if (droppedAll.length > 0) spawnDroppedLootCrate(w, wk.x, wk.z, droppedAll, "player_wreck");
      broadcastToWorldNear(w, wk.x, wk.z, 840, {
        type: "explosion",
        x: wk.x, y: wk.y + ODNR_CONFIG.deckHeight, z: wk.z,
        scale: 13, sfx: "destroyed"
      });

      // Notify crew & update dead respawn status (players who claimed another Walker's bed can still keep fighting!)
      for (const cid of Array.from(wk.crewIds)) {
        const ms = sessions.get(cid);
        const ps = w.players.get(cid);
        if (!ps || !ms) continue;
        if (ps.onWalkerId === wk.id) {
          killPlayer(
            w, ps,
            "Your Walker's Engine & Generator were destroyed! (Became a phantom wreck in Hangar until rebuilt).",
            attackerSession
          );
        } else if (!ps.dead) {
          sendJson(ms.ws, {
            type: "toast",
            text: "Your original Walker was DESTROYED (Phantom in Hangar)! Extract with a claimed Walker or Return!",
            color: "#ef4444"
          });
        }
      }
      syncDeadPlayersRespawnStatus(w);
      return "destroyed";
    }

    return nextHp <= 0 ? "breaking" : "blast";
  }

  // ==================== AREA SPLASH DAMAGE (3-PLANK HUMAN/NPC BLAST + RARITY SCALING) ====================
  function applyProjectileSplash(
    w, impX, impY, impZ, covX, covY, covZ,
    baseDamage, isAuto, directHitWkId = null, directHitModUid = null, directHpSnap = null,
    attackerSession = null, isBertha = false, directHitBotId = null, shellRarity = "common"
  ) {
    const structRadius = isBertha ? BERTHA_SPLASH_RADIUS : (isAuto ? AUTO_SPLASH_RADIUS : HEAVY_SPLASH_RADIUS);
    const humanRadius = isBertha ? Math.max(HUMAN_SPLASH_RADIUS, BERTHA_SPLASH_RADIUS) : HUMAN_SPLASH_RADIUS;
    const rarityMult = isBertha ? 1.0 : (RARITIES[shellRarity]?.ammoDmgMult || 1.0);
    let worstSfx = isBertha ? "bertha_blast" : "blast";

    for (const wk of w.walkers.values()) {
      if (wk.destroyed) continue;
      if (Math.hypot(impX - wk.x, impZ - wk.z) > wk.footprint.collisionRadius + structRadius + 2.0) continue;

      const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
      const rImpX = impX - wk.x, rImpZ = impZ - wk.z;
      const impLx = rImpX * c - rImpZ * sn;
      const impLz = rImpX * sn + rImpZ * c;
      const impLy = impY - (wk.y + ODNR_CONFIG.deckHeight);

      const rCovX = covX - wk.x, rCovZ = covZ - wk.z;
      const covLx = rCovX * c - rCovZ * sn;
      const covLz = rCovX * sn + rCovZ * c;
      const covLy = covY - (wk.y + ODNR_CONFIG.deckHeight);

      const hpSnap = (wk.id === directHitWkId && directHpSnap) ? directHpSnap : { ...wk.moduleHps };

      for (const mod of (wk.blueprint.modules || [])) {
        if (wk.destroyed) break;
        if (wk.id === directHitWkId && mod.uid === directHitModUid) continue;
        const spec = PARTS[mod.partId];
        if (!spec) continue;
        const curHp = wk.moduleHps[mod.uid] ?? spec.hp;
        if (curHp <= 0) continue;

        const box = getPartLocalBox(mod);
        if (!box) continue;

        const cx = Math.max(box.minX, Math.min(impLx, box.maxX));
        const cy = Math.max(box.minY, Math.min(impLy, box.maxY));
        const cz = Math.max(box.minZ, Math.min(impLz, box.maxZ));
        const dist = Math.hypot(impLx - cx, impLy - cy, impLz - cz);
        if (dist >= structRadius) continue;

        const midX = (box.minX + box.maxX) * 0.5;
        const midY = (box.minY + box.maxY) * 0.5;
        const midZ = (box.minZ + box.maxZ) * 0.5;

        const coverMult = getWalkerSplashCover(wk, covLx, covLy, covLz, midX, midY, midZ, mod.uid, hpSnap, isBertha);
        if (coverMult <= 0) continue;

        const falloff = Math.max(0, 1 - (dist / structRadius));
        const splashDmg = Math.round(baseDamage * (isBertha ? 0.55 : 0.50) * falloff * coverMult);
        if (splashDmg < 1) continue;

        const res = damageWalkerModule(w, wk, mod.uid, splashDmg, isBertha ? " (420mm BLAST)" : " (SPLASH)", true, attackerSession);
        if (res === "destroyed") worstSfx = "destroyed";
        else if (res === "breaking" && worstSfx !== "destroyed" && !isBertha) worstSfx = "breaking";
      }
    }

    for (const bot of w.bots.values()) {
      if (!bot.alive || (directHitBotId && bot.id === directHitBotId)) continue;
      const horiz = Math.max(0, Math.hypot(impX - bot.x, impZ - bot.z) - bot.radius * 0.65);
      const vert = Math.max(0, Math.abs(impY - (bot.y + ODNR_CONFIG.deckHeight)) - 2.6);
      const dist = Math.hypot(horiz, vert);
      if (dist >= structRadius) continue;

      const falloff = Math.max(0, 1 - (dist / structRadius));
      const botSplashDmg = Math.round(baseDamage * (isBertha ? 0.60 : 0.45) * falloff);
      if (botSplashDmg < 1) continue;

      const res = damageBot(w, bot.id, botSplashDmg, attackerSession);
      if (res === "destroyed") worstSfx = "destroyed";
      else if (attackerSession && isBertha && bot.alive) {
        sendJson(attackerSession.ws, { type: "toast", text: `420mm Blast hit ${bot.name} (-${botSplashDmg} HP)!`, color: "#d4dce6" });
      }
    }

    const maxNpcSplash = isBertha
      ? 135
      : isAuto
        ? Math.round(28 * rarityMult)
        : Math.round(52 * rarityMult);

    for (const npc of w.npcs.values()) {
      if (!npc.alive) continue;
      const dist = Math.hypot(impX - npc.x, impY - (npc.y + 1.0), impZ - npc.z);
      if (dist >= humanRadius) continue;
      let cover = 1.0;
      if (!isBertha && !hasWorldLineOfSight(covX, covY, covZ, npc.x, npc.y + 1.25, npc.z, w)) cover = 0.25;
      const falloff = Math.max(0, 1 - (dist / humanRadius));
      const npcDmg = Math.round(maxNpcSplash * falloff * cover);
      if (npcDmg >= 1) damageNpc(w, npc.id, npcDmg, attackerSession);
    }

    const maxPlayerSplash = isBertha
      ? 115
      : isAuto
        ? Math.round(26 * rarityMult)
        : Math.round(44 * rarityMult);

    for (const ps of w.players.values()) {
      if (ps.dead) continue;
      const pDist = Math.hypot(impX - ps.wx, impY - (ps.wy + 1.0), impZ - ps.wz);
      if (pDist >= humanRadius) continue;

      let coverMult = 1.0;
      if (ps.onWalkerId) {
        const wk = w.walkers.get(ps.onWalkerId);
        if (wk && !wk.destroyed) {
          const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
          const rCovX = covX - wk.x, rCovZ = covZ - wk.z;
          const covLx = rCovX * c - rCovZ * sn;
          const covLz = rCovX * sn + rCovZ * c;
          const covLy = covY - (wk.y + ODNR_CONFIG.deckHeight);
          const hpSnap = (wk.id === directHitWkId && directHpSnap) ? directHpSnap : wk.moduleHps;
          coverMult = getWalkerSplashCover(wk, covLx, covLy, covLz, ps.lx, ps.ly + 1.0, ps.lz, null, hpSnap, isBertha);
        }
      } else if (!isBertha && !hasWorldLineOfSight(covX, covY, covZ, ps.wx, ps.wy + 1.25, ps.wz, w)) {
        coverMult = 0.25;
      }

      if (coverMult <= 0) continue;

      const falloff = Math.max(0, 1 - (pDist / humanRadius));
      const pDmg = Math.round(maxPlayerSplash * falloff * coverMult);
      if (pDmg < 1) continue;

      ps.hp = Math.max(0, ps.hp - pDmg);
      const ms = sessions.get(ps.id);
      if (ms) {
        sendJson(ms.ws, { type: "sfx", k: "bump" });
        const selfHit = attackerSession && attackerSession.id === ps.id;
        sendJson(ms.ws, {
          type: "toast",
          text: isBertha
            ? (selfHit ? `BERTHA-X SELF-BLAST! (-${pDmg} HP)` : `420mm BERTHA-X SHOCKWAVE! (-${pDmg} HP)`)
            : `Blast shockwave! (-${pDmg} HP)`,
          color: isBertha ? "#ef4444" : "#fb923c"
        });
      }
      if (ps.hp <= 0) {
        const selfKill = attackerSession && attackerSession.id === ps.id;
        killPlayer(
          w, ps,
          selfKill ? "Vaporized by your own Bertha-X 420mm blast!" : (isBertha ? "Obliterated by a Bertha-X 420mm mortar blast!" : "Killed by cannon blast shockwave!"),
          selfKill ? null : attackerSession
        );
      }
    }

    return worstSfx;
  }

  function damageBot(w, botId, dmg, attackerSession) {
    const bot = w.bots.get(botId);
    if (!bot || !bot.alive) return "blast";
    bot.hp = Math.max(0, bot.hp - dmg);
    if (bot.hp <= 0) {
      bot.alive = false;
      bot.vFwd = 0;
      bot.destroyedAt = Date.now();
      bot.fallTiltX = (Math.random() < 0.5 ? 1 : -1) * (0.18 + Math.random() * 0.22);
      bot.fallTiltZ = (Math.random() < 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.26);

      if (attackerSession) {
        attackerSession.acc.profile.stats.botsDestroyed = (attackerSession.acc.profile.stats.botsDestroyed || 0) + 1;
        markDirty();
        const atkState = w.players.get(attackerSession.id);
        if (atkState) {
          awardMatchPassXp(w, atkState, OUTLAW_PASS.xpRewards.fortressBot, `Destroyed ${bot.name}`);
          for (const mate of getSquadPlayersInWorld(w, atkState.homeWalkerId)) {
            if (mate.id !== attackerSession.id) {
              awardMatchPassXp(w, mate, OUTLAW_PASS.xpRewards.fortressBotAssist, `Fortress Bot Assist`);
            }
          }
        }
      }
      const items = rollCrateItems("bot_wreck");
      spawnDroppedLootCrate(w, bot.x, bot.z, items, "bot_wreck");
      broadcastToWorldNear(w, bot.x, bot.z, 840, {
        type: "explosion",
        x: bot.x, y: bot.y + ODNR_CONFIG.deckHeight, z: bot.z,
        scale: 12, sfx: "destroyed"
      });
      broadcastToWorldNear(w, bot.x, bot.z, 620, { type: "toast", text: `FORTRESS BOT "${bot.name}" DESTROYED! Loot its Wreckage Crate!`, color: "#c084fc" });
      return "destroyed";
    }
    return "blast";
  }

  function damageNpc(w, npcId, dmg, attackerSession) {
    const npc = w.npcs.get(npcId);
    if (!npc || !npc.alive) return;
    npc.hp = Math.max(0, npc.hp - dmg);
    if (npc.hp <= 0) {
      npc.alive = false;
      const items = rollCrateItems("npc_drop", npc.role);
      spawnDroppedLootCrate(w, npc.x, npc.z, items, "npc_drop");
      if (attackerSession) {
        sendJson(attackerSession.ws, { type: "sfx", k: "loot" });
        sendJson(attackerSession.ws, { type: "toast", text: `Defeated ${npc.name}! Loot their dropped supplies.`, color: "#4ade80" });
        const atkState = w.players.get(attackerSession.id);
        if (atkState) {
          const xp = npc.role === "Knight"
            ? OUTLAW_PASS.xpRewards.npcKnight
            : npc.role === "Guard"
              ? OUTLAW_PASS.xpRewards.npcGuard
              : OUTLAW_PASS.xpRewards.npcVillager;
          awardMatchPassXp(w, atkState, xp, npc.name);
        }
      }
    } else if (attackerSession) {
      sendJson(attackerSession.ws, { type: "toast", text: `Hit ${npc.name} (${Math.round(npc.hp)}/${npc.maxHp} HP)`, color: "#facc15" });
    }
  }

  function applyBlueprintEditToHangarWalker(ownerSession, hw, incomingBp) {
    const p = ownerSession.acc.profile;
    const oldMods = hw.blueprint.modules || [];
    const oldHps = hw.moduleHps || {};

    let avail = getFreePartInventory(p, hw.id);
    let nextBp = sanitizeBlueprint(incomingBp, hw.blueprint, avail);

    const nextUidMap = new Map();
    for (const nm of (nextBp.modules || [])) nextUidMap.set(nm.uid, nm.partId);

    const nextHps = {};
    const refundBucket = {};
    let dismantledDamaged = false;

    for (const om of oldMods) {
      const spec = PARTS[om.partId];
      if (!spec) continue;
      const oldHp = oldHps[om.uid] ?? spec.hp;
      if (nextUidMap.get(om.uid) === om.partId) {
        if (oldHp < spec.hp) nextHps[om.uid] = oldHp;
      } else if (oldHp < spec.hp) {
        dismantleDamagedOrDestroyedModule(ownerSession.acc, om.partId, oldHp, refundBucket);
        dismantledDamaged = true;
      }
    }

    ensurePermanentPartsFloor(ownerSession.acc);
    if (dismantledDamaged) {
      avail = getFreePartInventory(p, hw.id);
      nextBp = sanitizeBlueprint(nextBp, nextBp, avail);
    }

    hw.blueprint = nextBp;
    hw.moduleHps = nextHps;
    const capRes = enforceWalkerChestCapacity(ownerSession.acc, hw);
    return { returned: capRes.returnedSlots, returnedCrates: capRes.returnedCrates, refundBucket };
  }

  function deployPartyToWorld(leaderSession, incomingBp = null) {
    const party = getOrCreatePartyForSession(leaderSession);
    if (party.leaderId !== leaderSession.id) {
      sendJson(leaderSession.ws, { type: "toast", text: "Only the squad leader can deploy!", color: "#f59e0b" });
      return;
    }

    const leaderP = leaderSession.acc.profile;
    const selHw = getSelectedHangarWalker(leaderP);
    if (!selHw) {
      sendJson(leaderSession.ws, { type: "toast", text: "No Walker selected! Create a Walker in Main Menu first.", color: "#ef4444" });
      return;
    }
    if (selHw.destroyed) {
      sendJson(leaderSession.ws, { type: "toast", text: "Cannot deploy: this Walker is DESTROYED (Phantom)! Rebuild it or select another Walker.", color: "#ef4444" });
      return;
    }

    if (incomingBp) {
      applyBlueprintEditToHangarWalker(leaderSession, selHw, incomingBp);
      markDirty();
    }

    const rep = getWalkerRepairInfo(selHw);
    if (rep.destroyedCount > 0) {
      sendJson(leaderSession.ws, {
        type: "toast",
        text: `Cannot deploy: ${rep.destroyedCount} destroyed (0 HP) part(s) must be repaired first!`,
        color: "#ef4444"
      });
      return;
    }

    const bp = selHw.blueprint;
    const availInv = getFreePartInventory(leaderP, selHw.id);
    const wStats = computeWalkerStats(bp, null, availInv);
    if (!wStats.canDeploy) {
      sendJson(leaderSession.ws, { type: "toast", text: `Cannot deploy: ${wStats.issues[0]}`, color: "#ef4444" });
      return;
    }

    const now = Date.now();
    const avoidWorldId = party.lastWorldId || leaderSession.acc.lastWorldId || null;
    const w = selectOrCreateDeployWorld(avoidWorldId, now);

    const footprint = getWalkerFootprint(bp);
    const sp = findClearSpawnInWorld(w, footprint.collisionRadius);
    const walkerId = `wk_${nextWalkerSeq++}`;

    const moduleHps = {}, doorStates = {}, bedOwners = {}, bedSquadId = {}, chestInventories = {}, cannonState = {};
    const squadSessions = [];
    for (const mid of party.members) { const ms = sessions.get(mid); if (ms) squadSessions.push(ms); }
    const squadNameLowers = squadSessions.map((ms) => ms.acc.nameLower);

    const chestUids = [];
    const rackMods = [];
    let firstBedUid = null;
    for (const m of (bp.modules || [])) {
      const spec = PARTS[m.partId];
      if (!spec) continue;
      moduleHps[m.uid] = Math.max(1, selHw.moduleHps?.[m.uid] ?? spec.hp);
      if (spec.category === "door") doorStates[m.uid] = false;
      if (spec.category === "cargo") { chestInventories[m.uid] = []; chestUids.push(m.uid); }
      if (spec.category === "rack") rackMods.push(m);
      if (spec.category === "bed") {
        // Whole squad shares the original bed(s) on their deployed Walker!
        bedOwners[m.uid] = [...squadNameLowers];
        bedSquadId[m.uid] = walkerId;
        if (!firstBedUid) firstBedUid = m.uid;
      }
      if (spec.category === "cannon") {
        cannonState[m.uid] = {
          caliber: spec.caliber || (spec.cannonType === "auto" ? "auto" : spec.cannonType === "bertha" ? "bertha" : "heavy"),
          isAuto: spec.cannonType === "auto",
          isBertha: spec.cannonType === "bertha",
          reserve: { common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0, chromium: 0 },
          mag: [], priorityRarity: null, reloadEndAt: 0, lastShotAt: 0
        };
      }
    }

    const leaderChestItems = JSON.parse(JSON.stringify(selHw.chestLoadout || []));
    selHw.chestLoadout = [];
    let ci = 0;
    for (const it of leaderChestItems) {
      if (!it || it.qty <= 0 || !ITEMS[it.itemId]) continue;
      let rem = it.qty;
      for (let tries = 0; tries < chestUids.length && rem > 0; tries++) {
        const uid = chestUids[(ci + tries) % chestUids.length];
        rem = addItemToSlots(chestInventories[uid], it.itemId, rem, ODNR_CONFIG.chestInvSlots);
      }
      if (rem > 0) commitItemsToAccount(leaderSession.acc, [{ itemId: it.itemId, qty: rem }]);
      ci++;
    }

    const squadStormAt = now + ODNR_CONFIG.squadDurationMs;
    const walkerObj = {
      id: walkerId,
      hangarWalkerId: selHw.id,
      safelyExtracted: false,
      ownerName: leaderSession.acc.name,
      ownerNameLower: leaderSession.acc.nameLower,
      blueprint: JSON.parse(JSON.stringify(bp)),
      footprint, moduleHps, doorStates, bedOwners, bedSquadId, chestInventories, cannonState,
      stationUsers: new Map(), crewIds: new Set(),
      x: sp.x, y: getDesertHeight(sp.x, sp.z, w.seed), z: sp.z,
      yaw: 0, throttle: 0, helmTurn: 0, helmStrafe: 0, vFwd: 0, vStrafe: 0, angVel: 0,
      hornActive: false, hornStyle: "train",
      lastBumpAt: 0, activeCollKeys: new Set(),
      joinedAt: now,
      stormAt: squadStormAt,
      stormNotified: false,
      aloneSince: 0,
      nextTransferCheckAt: 0,
      transferState: null,
      lastWorldId: avoidWorldId,
      destroyed: false, destroyedAt: 0, fallTiltX: 0, fallTiltZ: 0
    };
    w.walkers.set(walkerId, walkerObj);

    let rackCratesToSpawn = Math.max(0, Math.floor(Number(selHw.rackCrates) || 0));
    selHw.rackCrates = 0;
    for (const rMod of rackMods) {
      if (rackCratesToSpawn <= 0) break;
      for (let sIdx = 0; sIdx < ODNR_CONFIG.rackMaxCrates && rackCratesToSpawn > 0; sIdx++) {
        const pose = computeRackSlotLocalPose(rMod, sIdx);
        const scId = `sc_${w.supplyCrateSeq++}`;
        w.supplyCrates.set(scId, {
          id: scId,
          x: walkerObj.x + pose.lx,
          y: walkerObj.y + ODNR_CONFIG.deckHeight + pose.ly,
          z: walkerObj.z + pose.lz,
          rotY: wrapAngle(walkerObj.yaw + pose.localRotY),
          onWalkerId: walkerObj.id,
          lx: pose.lx, ly: pose.ly, lz: pose.lz,
          localRotY: pose.localRotY,
          onRackUid: rMod.uid,
          rackSlotIdx: sIdx,
          items: []
        });
        rackCratesToSpawn--;
      }
    }
    if (rackCratesToSpawn > 0) {
      commitItemsToAccount(leaderSession.acc, [{ itemId: "supply_crate", qty: rackCratesToSpawn }]);
    }
    w._propsDirty = true;

    broadcastToWorld(w, {
      type: "walker_joined",
      walker: { id: walkerObj.id, ownerName: walkerObj.ownerName, blueprint: walkerObj.blueprint }
    });

    const allWalkersMeta = [];
    for (const ow of w.walkers.values()) allWalkersMeta.push({ id: ow.id, ownerName: ow.ownerName, blueprint: ow.blueprint });
    const worldLayoutPayload = buildWorldLayoutPayload(w);

    for (const ms of squadSessions) {
      ms.worldId = w.id; ms.walkerId = walkerId;
      ms.acc.profile.stats.expeditions = (ms.acc.profile.stats.expeditions || 0) + 1;
      walkerObj.crewIds.add(ms.id);

      const pInv = JSON.parse(JSON.stringify(ms.acc.profile.playerLoadout || [])).slice(0, ODNR_CONFIG.playerInvSlots);
      ms.acc.profile.playerLoadout = [];
      const safeDeck = findSafeDeckPoint(walkerObj, firstBedUid);

      const pStateNew = {
        id: ms.id, name: ms.acc.name, nameLower: ms.acc.nameLower,
        homeWalkerId: walkerId, onWalkerId: walkerId,
        lx: safeDeck.lx, ly: safeDeck.ly, lz: safeDeck.lz,
        wx: sp.x, wy: walkerObj.y + ODNR_CONFIG.deckHeight + safeDeck.ly, wz: sp.z,
        lvx: 0, lvz: 0, wvx: 0, wvz: 0, vy: 0, grounded: true,
        posSeq: 1, clientDriven: false, lastPosAt: 0,
        acStrikes: 0, acLastStrikeAt: 0, acDistWin: 0, acTimeWin: 0,
        airStartAt: 0, airHoverMs: 0, airLaunchY: 0,
        knownCrateIds: new Set(), nextCrateSyncAt: 0, lastVisPropSig: "", lastPropPushAt: 0,
        fallPeakY: walkerObj.y + ODNR_CONFIG.deckHeight + safeDeck.ly,
        yaw: 0, spd: 0, hp: 100, dead: false,
        regenHpLeft: 0, regenRate: 0, weapon: "sniper",
        carryingPartId: null,
        carryingSupplyCrate: null,
        supplyFilter: "all",
        supplyTransfer: null,
        vaultTransfer: null,
        squadStormAt,
        stationUid: null, stationType: null, lastFireAt: 0,
        matchXp: 0, xpFinalized: false,
        inventory: pInv, containerSeq: 0, openContainer: null, bedClaim: null
      };
      syncPlayerWorldPosOnWalker(pStateNew, walkerObj);
      w.players.set(ms.id, pStateNew);
    }

    markDirty();
    for (const ms of squadSessions) {
      sendProfileSync(ms);
      sendJson(ms.ws, { type: "expedition_enter", walkerId, walkers: allWalkersMeta, world: worldLayoutPayload });
      sendJson(ms.ws, {
        type: "toast",
        text: `Entered ${w.biome.name} (${w.id})! Raid the Castle Vault for Dirty Money!`,
        color: "#facc15"
      });
    }
    broadcastGlobalPopulation();
    ensureLoop();
  }

  // ==================== AUTHORITATIVE BALLISTICS WITH 3-PLANK HUMAN/NPC SPLASH ====================
  function stepWorldProjectiles(w, dt) {
    const subSteps = 4;
    const sdt = dt / subSteps;

    const getCoverOrigin = (prevX, prevY, prevZ, pr) => {
      const bdx = prevX - pr.x, bdy = prevY - pr.y, bdz = prevZ - pr.z;
      const bLen = Math.hypot(bdx, bdy, bdz) || 1;
      const pull = Math.min(bLen, 0.85);
      return {
        x: pr.x + (bdx / bLen) * pull,
        y: pr.y + (bdy / bLen) * pull,
        z: pr.z + (bdz / bLen) * pull
      };
    };

    const mergeSfx = (a, b, isBertha = false) => (
      (a === "destroyed" || b === "destroyed") ? "destroyed"
        : isBertha ? "bertha_blast"
          : (a === "breaking" || b === "breaking") ? "breaking"
            : "blast"
    );

    for (let i = w.projectiles.length - 1; i >= 0; i--) {
      const pr = w.projectiles[i];
      const attacker = pr.shooterSessionId ? sessions.get(pr.shooterSessionId) : null;
      const isBertha = Boolean(pr.isBertha);
      const sRarity = pr.shellRarity || (pr.isBot ? "rare" : "common");
      let hit = false;

      for (let step = 0; step < subSteps && !hit; step++) {
        const prevX = pr.x, prevY = pr.y, prevZ = pr.z;
        pr.age += sdt;
        pr.vy -= (pr.gravity || 26) * sdt;
        pr.x += pr.vx * sdt; pr.y += pr.vy * sdt; pr.z += pr.vz * sdt;

        const triggerEnvHit = (exY, scale) => {
          const cov = getCoverOrigin(prevX, prevY, prevZ, pr);
          const splashSfx = applyProjectileSplash(w, pr.x, exY, pr.z, cov.x, cov.y, cov.z, pr.damage, pr.isAuto, null, null, null, attacker, isBertha, null, sRarity);
          if (splashSfx !== "destroyed") {
            broadcastToWorldNear(w, pr.x, pr.z, 840, {
              type: "explosion", x: pr.x, y: exY, z: pr.z,
              scale: isBertha ? 13.5 : scale,
              sfx: isBertha ? "bertha_blast" : splashSfx,
              isBertha
            });
          }
          hit = true;
        };

        const gy = getDesertHeight(pr.x, pr.z, w.seed);
        if (pr.y <= gy + 0.25 || pr.age > pr.maxAge) {
          triggerEnvHit(Math.max(gy + 0.3, pr.y), pr.isAuto ? 2.6 : 4.8);
          break;
        }

        if (w.kingdom && resolveKingdomWallCollision(pr.x, pr.z, pr.y, w.kingdom, 0.3).hit) {
          triggerEnvHit(pr.y, pr.isAuto ? 2.8 : 5.2);
          break;
        }

        for (let k = 0; k < w.obstacles.length; k++) {
          const o = w.obstacles[k];
          const maxH = o.kind === "tree" ? o.scale * 1.9 : o.kind === "scrap_tower" ? o.scale * 1.65 : o.scale * 1.05;
          if (pr.y <= o.y + maxH && Math.hypot(pr.x - o.x, pr.z - o.z) <= o.radius) {
            triggerEnvHit(pr.y, pr.isAuto ? 2.8 : 5.2);
            break;
          }
        }
        if (hit) break;

        for (let k = 0; k < w.radioTowers.length; k++) {
          const rt = w.radioTowers[k];
          if (pr.y <= rt.y + rt.height && Math.hypot(pr.x - rt.x, pr.z - rt.z) <= rt.radius) {
            triggerEnvHit(pr.y, pr.isAuto ? 2.8 : 5.0);
            break;
          }
        }
        if (hit) break;

        for (let k = 0; k < w.buildings.length; k++) {
          const b = w.buildings[k];
          if (pr.y <= b.y + b.h + 1.2 && Math.hypot(pr.x - b.x, pr.z - b.z) <= b.radius * 0.90) {
            triggerEnvHit(pr.y, pr.isAuto ? 3.0 : 5.5);
            break;
          }
        }
        if (hit) break;

        for (let k = 0; k < w.wrecks.length; k++) {
          const wr = w.wrecks[k];
          if (pr.y <= wr.y + 8.5 && Math.hypot(pr.x - wr.x, pr.z - wr.z) <= wr.radius * 0.85) {
            triggerEnvHit(pr.y, pr.isAuto ? 2.8 : 5.0);
            break;
          }
        }
        if (hit) break;

        for (const wk of w.walkers.values()) {
          if (Math.hypot(pr.x - wk.x, pr.z - wk.z) > wk.footprint.collisionRadius + 3.0) continue;

          if (wk.destroyed) {
            if (pr.y <= wk.y + 7.5 && Math.hypot(pr.x - wk.x, pr.z - wk.z) <= wk.footprint.collisionRadius * 0.85) {
              triggerEnvHit(pr.y, pr.isAuto ? 2.6 : 4.8);
              break;
            }
            continue;
          }

          const relX = pr.x - wk.x, relZ = pr.z - wk.z;
          const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
          const lx = relX * c - relZ * sn, lz = relX * sn + relZ * c;
          const ly = pr.y - (wk.y + ODNR_CONFIG.deckHeight);

          let hitMod = null;
          for (const mod of (wk.blueprint.modules || [])) {
            if (pr.shooterWalkerId === wk.id && pr.shooterModUid === mod.uid && pr.age < 0.14) continue;
            const hp = wk.moduleHps[mod.uid] ?? (PARTS[mod.partId]?.hp || 100);
            if (hp <= 0) continue;
            const isOpen = Boolean(wk.doorStates[mod.uid]);
            if (testModuleCollision(lx, ly, lz, mod, isBertha ? 0.34 : 0.22, isBertha ? 0.34 : 0.22, isOpen, true, true)) { hitMod = mod; break; }
          }

          if (hitMod) {
            const selfFlag = pr.shooterWalkerId === wk.id ? " (OWN CANNON BLOCKED)" : "";
            const hpSnapBefore = { ...wk.moduleHps };
            const cov = getCoverOrigin(prevX, prevY, prevZ, pr);
            const directSfx = damageWalkerModule(w, wk, hitMod.uid, pr.damage, selfFlag, false, attacker);
            const splashSfx = wk.destroyed
              ? "destroyed"
              : applyProjectileSplash(w, pr.x, pr.y, pr.z, cov.x, cov.y, cov.z, pr.damage, pr.isAuto, wk.id, hitMod.uid, hpSnapBefore, attacker, isBertha, null, sRarity);
            const finalSfx = mergeSfx(directSfx, splashSfx, isBertha);
            if (finalSfx !== "destroyed") {
              broadcastToWorldNear(w, pr.x, pr.z, 840, {
                type: "explosion", x: pr.x, y: pr.y, z: pr.z,
                scale: isBertha ? 13.5 : (pr.isAuto ? 2.6 : 5.0),
                sfx: finalSfx,
                isBertha
              });
            }
            hit = true; break;
          }
        }
        if (hit) break;

        if (!pr.isBot) {
          for (const bot of w.bots.values()) {
            if (!bot.alive) {
              if (pr.y <= bot.y + 7.5 && Math.hypot(pr.x - bot.x, pr.z - bot.z) <= bot.radius * 0.85) {
                triggerEnvHit(pr.y, pr.isAuto ? 2.6 : 4.8);
                break;
              }
              continue;
            }
            if (pr.y >= bot.y + 4.0 && pr.y <= bot.y + ODNR_CONFIG.deckHeight + 7.5 && Math.hypot(pr.x - bot.x, pr.z - bot.z) <= bot.radius) {
              const cov = getCoverOrigin(prevX, prevY, prevZ, pr);
              const directSfx = damageBot(w, bot.id, pr.damage, attacker);
              const splashSfx = applyProjectileSplash(w, pr.x, pr.y, pr.z, cov.x, cov.y, cov.z, pr.damage, pr.isAuto, null, null, null, attacker, isBertha, bot.id, sRarity);
              const finalSfx = mergeSfx(directSfx, splashSfx, isBertha);
              if (finalSfx !== "destroyed") {
                broadcastToWorldNear(w, pr.x, pr.z, 840, {
                  type: "explosion", x: pr.x, y: pr.y, z: pr.z,
                  scale: isBertha ? 14.0 : (pr.isAuto ? 3.2 : 6.2),
                  sfx: finalSfx,
                  isBertha
                });
              }
              if (attacker && bot.alive && !pr.isAuto) {
                sendJson(attacker.ws, {
                  type: "toast",
                  text: isBertha ? `420mm DIRECT HIT on ${bot.name}! (${Math.round(bot.hp)}/${bot.maxHp} HP)` : `Direct Hit on ${bot.name}! (${Math.round(bot.hp)}/${bot.maxHp} HP)`,
                  color: isBertha ? "#d4dce6" : "#facc15"
                });
              }
              hit = true; break;
            }
          }
          if (hit) break;

          for (const npc of w.npcs.values()) {
            if (!npc.alive) continue;
            if (pr.y >= npc.y - 0.5 && pr.y <= npc.y + 3.2 && Math.hypot(pr.x - npc.x, pr.z - npc.z) <= 2.4) {
              damageNpc(w, npc.id, pr.damage, attacker);
              triggerEnvHit(pr.y, pr.isAuto ? 2.5 : 4.2);
              break;
            }
          }
        }
      }

      if (hit) w.projectiles.splice(i, 1);
    }
  }

  // ==================== ANTI-CHEAT: SPEEDHACK, NO-CLIP & FLY VALIDATOR ====================
  function recordAcViolation(w, pState, reason, now) {
    pState.posSeq = (pState.posSeq || 1) + 1;
    pState.airStartAt = 0;
    pState.airHoverMs = 0;
    pState.acDistWin = 0;
    pState.acTimeWin = 0;

    if (now - (pState.acLastStrikeAt || 0) > 10000) {
      pState.acStrikes = Math.max(0, (pState.acStrikes || 0) - 2);
    }
    pState.acStrikes = (pState.acStrikes || 0) + 1;
    pState.acLastStrikeAt = now;

    if (pState.acStrikes >= 8) {
      const ms = sessions.get(pState.id);
      console.warn(`[ODNR Anti-Cheat] Kicked ${pState.name} (${reason})`);
      if (ms && ms.ws) {
        sendJson(ms.ws, { type: "toast", text: `Anti-Cheat: ${reason} detected — disconnected.`, color: "#ef4444" });
        try { ms.ws.close(4008, "Anti-Cheat violation"); } catch (e) {}
      }
    }
  }

  function applyClientPlayerPose(w, pState, pose, now) {
    if (!w || !pState || !pose || pState.dead || pState.stationType) return;
    if (Number(pose.seq) !== (pState.posSeq || 1)) return;

    const halfWorld = ODNR_CONFIG.worldHalfSize - 42;
    const prevWx = pState.wx, prevWy = pState.wy, prevWz = pState.wz;
    const prevLx = pState.lx, prevLy = pState.ly, prevLz = pState.lz;
    const prevOnWid = pState.onWalkerId;
    const wasGrounded = pState.grounded;
    const dtPos = Math.min(0.65, Math.max(0.025, (now - (pState.lastPosAt || (now - 50))) / 1000));

    if (pState.acStrikes > 0 && (now - (pState.acLastStrikeAt || 0)) > 12000) {
      pState.acStrikes = Math.max(0, pState.acStrikes - 1);
      pState.acLastStrikeAt = now;
    }

    const reqWid = pose.onWalkerId ? String(pose.onWalkerId) : null;
    const tgtWk = reqWid ? w.walkers.get(reqWid) : null;
    let nextOnWid = null;
    let nx = prevWx, ny = prevWy, nz = prevWz;
    let nlx = prevLx, nly = prevLy, nlz = prevLz;

    if (tgtWk && !tgtWk.destroyed) {
      const lx = Number(pose.lx), ly = Number(pose.ly), lz = Number(pose.lz);
      if (!Number.isFinite(lx) || !Number.isFinite(ly) || !Number.isFinite(lz)) return;
      const maxDeckR = (tgtWk.footprint?.collisionRadius || 16) + 4.5;
      if (Math.hypot(lx, lz) > maxDeckR || ly < -2.0 || ly > 16.5) {
        recordAcViolation(w, pState, "Out-of-bounds deck move", now);
        return;
      }
      const c = Math.cos(tgtWk.yaw), sn = Math.sin(tgtWk.yaw);
      nx = tgtWk.x + lx * c + lz * sn;
      nz = tgtWk.z - lx * sn + lz * c;
      ny = tgtWk.y + ODNR_CONFIG.deckHeight + ly;
      nlx = lx; nly = ly; nlz = lz;
      nextOnWid = tgtWk.id;
    } else {
      const wx = Number(pose.wx), wy = Number(pose.wy), wz = Number(pose.wz);
      if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return;
      nx = wx; nz = wz;
      const r = Math.hypot(nx, nz);
      if (r > halfWorld) { nx = (nx / r) * halfWorld; nz = (nz / r) * halfWorld; }
      const gy = getDesertHeight(nx, nz, w.seed);
      if (wy < gy - 1.5 || wy > gy + 48.0) {
        recordAcViolation(w, pState, "Invalid altitude", now);
        return;
      }
      ny = Math.max(gy, wy);
    }

    const realMaxSpd = pState.carryingPartId
      ? CARRY_SPRINT_SPEED
      : pState.carryingSupplyCrate
        ? WALK_SPEED
        : SPRINT_SPEED;

    const sameFrameRef = prevOnWid === nextOnWid;
    const stepDist = (sameFrameRef && nextOnWid)
      ? Math.hypot(nlx - prevLx, nlz - prevLz)
      : Math.hypot(nx - prevWx, nz - prevWz);

    const maxTickStep = sameFrameRef
      ? Math.max(2.6, dtPos * (realMaxSpd * 1.38 + 3.2))
      : Math.max(6.5, dtPos * (realMaxSpd * 1.45 + 26.0));

    if (stepDist > maxTickStep) {
      recordAcViolation(w, pState, "Speedhack", now);
      return;
    }

    if (!sameFrameRef) {
      pState.acDistWin = 0;
      pState.acTimeWin = 0;
    } else {
      pState.acDistWin = (pState.acDistWin || 0) + stepDist;
      pState.acTimeWin = (pState.acTimeWin || 0) + dtPos;
      if (pState.acTimeWin >= 1.0) {
        const avgSpd = pState.acDistWin / pState.acTimeWin;
        pState.acDistWin = 0;
        pState.acTimeWin = 0;
        if (avgSpd > (realMaxSpd * 1.28 + 2.8)) {
          recordAcViolation(w, pState, "Sustained Speedhack", now);
          return;
        }
      }
    }

    if (nextOnWid && tgtWk) {
      const checks = (sameFrameRef && stepDist > 0.35) ? [0.33, 0.66, 1.0] : [1.0];
      for (let i = 0; i < checks.length; i++) {
        const t = checks[i];
        const tx = sameFrameRef ? (prevLx + (nlx - prevLx) * t) : nlx;
        const ty = sameFrameRef ? (prevLy + (nly - prevLy) * t) : nly;
        const tz = sameFrameRef ? (prevLz + (nlz - prevLz) * t) : nlz;
        if (isPlayerBlockedOnDeck(tx, ty, tz, tgtWk, 0.14)) {
          recordAcViolation(w, pState, "Walker No-Clip", now);
          return;
        }
      }
    } else if (!prevOnWid && !nextOnWid) {
      const checks = stepDist > 0.45 ? [0.5, 1.0] : [1.0];
      for (let i = 0; i < checks.length; i++) {
        const t = checks[i];
        const tx = prevWx + (nx - prevWx) * t;
        const ty = prevWy + (ny - prevWy) * t;
        const tz = prevWz + (nz - prevWz) * t;
        if (w.kingdom && resolveKingdomWallCollision(tx, tz, ty, w.kingdom, 0.22).hit) {
          recordAcViolation(w, pState, "Wall No-Clip", now);
          return;
        }
        for (let bi = 0; bi < w.buildings.length; bi++) {
          const b = w.buildings[bi];
          const bdx = tx - b.x, bdz = tz - b.z;
          if (bdx * bdx + bdz * bdz > (b.radius + 1.2) ** 2) continue;
          const res = resolveOnFootBuildingCollision(tx, tz, ty, b, 0.16);
          if (Math.hypot(res.x - tx, res.z - tz) > 0.36) {
            recordAcViolation(w, pState, "Building No-Clip", now);
            return;
          }
        }
      }
    }

    let actualGrounded = false;
    if (nextOnWid && tgtWk) {
      const fY = getWalkerFloorHeightAt(nlx, nly + 0.55, nlz, tgtWk.blueprint, tgtWk.moduleHps);
      actualGrounded = (fY !== null && (nly - fY) <= 1.35);
    } else {
      const gy = getDesertHeight(nx, nz, w.seed);
      actualGrounded = ((ny - gy) <= 1.35);
    }

    const curAltY = (nextOnWid && tgtWk) ? nly : ny;
    const prevAltY = (sameFrameRef && nextOnWid && tgtWk) ? prevLy : prevWy;

    if (actualGrounded) {
      pState.airStartAt = 0;
      pState.airHoverMs = 0;
      pState.airLaunchY = curAltY;
    } else {
      if (!pState.airStartAt || !sameFrameRef) {
        pState.airStartAt = now;
        pState.airHoverMs = 0;
        pState.airLaunchY = Math.max(prevAltY, curAltY);
      } else {
        const climbRate = (curAltY - prevAltY) / dtPos;
        if (climbRate > 16.5 || curAltY > (pState.airLaunchY + 3.6)) {
          recordAcViolation(w, pState, "Fly Hack", now);
          return;
        }
        if (curAltY >= prevAltY - 0.14) {
          pState.airHoverMs = (pState.airHoverMs || 0) + dtPos * 1000;
        }
        if (pState.airHoverMs > 1250 || (now - pState.airStartAt) > 5800) {
          recordAcViolation(w, pState, "Air Hover / Fly", now);
          return;
        }
      }
    }

    pState.clientDriven = true;
    pState.onWalkerId = nextOnWid;
    if (nextOnWid) {
      pState.lx = nlx; pState.ly = nly; pState.lz = nlz;
    }
    pState.wx = nx; pState.wy = ny; pState.wz = nz;
    pState.yaw = Number.isFinite(Number(pose.yaw)) ? wrapAngle(Number(pose.yaw)) : pState.yaw;
    pState.spd = Math.max(0, Math.min(realMaxSpd + 1.5, Number(pose.spd) || 0));
    pState.grounded = actualGrounded;
    pState.vy = 0; pState.lvx = 0; pState.lvz = 0; pState.wvx = 0; pState.wvz = 0;
    pState.lastPosAt = now;

    if (!actualGrounded) {
      pState.fallPeakY = Math.max(pState.fallPeakY ?? ny, ny);
    } else {
      if (!wasGrounded) applyFallDamage(w, pState, (pState.fallPeakY ?? ny) - ny);
      pState.fallPeakY = ny;
    }
  }

  function applyFallDamage(w, pState, dropDist) {
    if (dropDist <= 5.0) return;
    const dmg = Math.min(50, Math.round((dropDist - 5.0) * 3.8));
    if (dmg <= 0) return;
    pState.hp = Math.max(0, pState.hp - dmg);
    const ms = sessions.get(pState.id);
    if (ms) {
      sendJson(ms.ws, { type: "sfx", k: "bump" });
      sendJson(ms.ws, { type: "toast", text: `Fall impact: -${dmg} HP!`, color: "#f97316" });
    }
    if (pState.hp <= 0) killPlayer(w, pState, "Fell to your death!");
  }
  function tickSingleWorld(w, now, dt, totalMapPlayers) {
    if (!w || w.players.size === 0) return;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 42;

    if (now >= w.nextBotRespawnAt) {
      if (countAliveBots(w) < ODNR_CONFIG.maxWorldBots) {
        trySpawnDistantBot(w, now);
      }
      w.nextBotRespawnAt = now + 45000 + Math.random() * 25000;
    }

    stepWorldProjectiles(w, dt);

    for (const wk of w.walkers.values()) {
      if (wk.destroyed) continue;
      for (const cs of Object.values(wk.cannonState)) {
        if (cs.isAuto && cs.reloadEndAt > 0 && now >= cs.reloadEndAt) {
          cs.reloadEndAt = 0;
          while (cs.mag.length < 15) {
            const nextRar = popNextReserveShell(cs.reserve, cs.priorityRarity);
            if (!nextRar) break;
            cs.mag.push(nextRar);
          }
          prioritizeAutocannonMag(cs);
        }
      }
    }

    // 1. Step Hostile Medieval Kingdom NPCs
    const k = w.kingdom;
    for (const npc of w.npcs.values()) {
      if (!npc.alive) continue;

      let targetP = null, bestD = 38;
      for (const ps of w.players.values()) {
        if (ps.dead) continue;
        if (Math.abs(ps.wy - npc.y) > 4.2) continue;
        const d = Math.hypot(ps.wx - npc.x, ps.wz - npc.z);
        if (d >= bestD) continue;
        if (!hasWorldLineOfSight(npc.x, npc.y + 1.65, npc.z, ps.wx, ps.wy + 1.35, ps.wz, w)) continue;
        bestD = d;
        targetP = ps;
      }

      let goalX = npc.patrolX, goalZ = npc.patrolZ;
      let moveSpd = 3.4;

      if (targetP) {
        goalX = targetP.wx; goalZ = targetP.wz;
        moveSpd = npc.role === "Knight" ? 7.2 : 6.4;
      } else if (now >= npc.nextPatrolAt || Math.hypot(npc.patrolX - npc.x, npc.patrolZ - npc.z) < 2.2) {
        npc.nextPatrolAt = now + 4000 + Math.random() * 5000;
        const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 14;
        npc.patrolX = npc.homeX + Math.cos(a) * r;
        npc.patrolZ = npc.homeZ + Math.sin(a) * r;
        goalX = npc.patrolX; goalZ = npc.patrolZ;
      }

      const dx = goalX - npc.x, dz = goalZ - npc.z;
      const dist = Math.hypot(dx, dz);
      npc.spd = 0;

      if (dist > (targetP ? 3.0 : 1.0)) {
        npc.yaw = Math.atan2(-dx, -dz);
        let nx = npc.x + (dx / dist) * moveSpd * dt;
        let nz = npc.z + (dz / dist) * moveSpd * dt;

        if (k && Math.hypot(nx - k.cx, nz - k.cz) > k.wallR - 2.5) {
          nx = npc.x; nz = npc.z;
        } else {
          for (const b of w.buildings) {
            if (!b.inKingdom) continue;
            const res = resolveOnFootBuildingCollision(nx, nz, npc.y, b, 0.55);
            nx = res.x; nz = res.z;
          }
          npc.x = nx; npc.z = nz;
          npc.y = getDesertHeight(npc.x, npc.z, w.seed);
          npc.spd = moveSpd;
        }
      }

      if (targetP && now >= npc.nextAttackAt) {
        const canHit =
          Math.abs(targetP.wy - npc.y) <= 3.5 &&
          hasWorldLineOfSight(npc.x, npc.y + 1.65, npc.z, targetP.wx, targetP.wy + 1.35, targetP.wz, w);

        if (canHit && bestD <= 3.6) {
          npc.nextAttackAt = now + 1200;
          const dmg = npc.role === "Knight" ? 16 : npc.role === "Guard" ? 12 : 9;
          targetP.hp = Math.max(0, targetP.hp - dmg);
          const tms = sessions.get(targetP.id);
          if (tms) {
            sendJson(tms.ws, { type: "sfx", k: "bump" });
            sendJson(tms.ws, { type: "toast", text: `${npc.name} struck you (-${dmg} HP)!`, color: "#ef4444" });
          }
          if (targetP.hp <= 0) killPlayer(w, targetP, `Slain by ${npc.name} inside ${k.name}!`);
        } else if (canHit && bestD <= 24 && npc.role !== "Townsfolk") {
          npc.nextAttackAt = now + 2300 + Math.random() * 600;
          emitSfx3D(w, "pistol", npc.x, npc.y + 1.65, npc.z);
          if (Math.random() < 0.62) {
            const dmg = npc.role === "Knight" ? 12 : 9;
            targetP.hp = Math.max(0, targetP.hp - dmg);
            const tms = sessions.get(targetP.id);
            if (tms) {
              sendJson(tms.ws, { type: "toast", text: `${npc.name} shot you (-${dmg} HP)!`, color: "#f97316" });
            }
            if (targetP.hp <= 0) killPlayer(w, targetP, `Shot down by ${npc.name} inside ${k.name}!`);
          }
        }
      }
    }

    // 2. Step Alive Fortress Bots
    for (const bot of w.bots.values()) {
      if (!bot.alive) continue;
      let targetW = null, bestD = 185;
      for (const pw of w.walkers.values()) {
        if (pw.destroyed) continue;
        const d = Math.hypot(pw.x - bot.x, pw.z - bot.z);
        if (d < bestD) { bestD = d; targetW = pw; }
      }
      let desiredX = bot.patrolX, desiredZ = bot.patrolZ;
      if (targetW && bestD > 58) { desiredX = targetW.x; desiredZ = targetW.z; }
      else if (now >= bot.nextPatrolAt || Math.hypot(bot.patrolX - bot.x, bot.patrolZ - bot.z) < 25) {
        bot.nextPatrolAt = now + 9000 + Math.random() * 7000;
        const ang = Math.random() * Math.PI * 2, rad = 420 + Math.random() * 680;
        bot.patrolX = Math.cos(ang) * rad; bot.patrolZ = Math.sin(ang) * rad;
        desiredX = bot.patrolX; desiredZ = bot.patrolZ;
      }

      const dx = desiredX - bot.x, dz = desiredZ - bot.z, dist = Math.hypot(dx, dz);
      const targetYaw = Math.atan2(-dx, -dz);
      bot.yaw = wrapAngle(bot.yaw + Math.max(-0.55 * dt, Math.min(0.55 * dt, wrapAngle(targetYaw - bot.yaw))));
      bot.vFwd = (targetW && bestD < 64) ? 0 : Math.min(11.5, dist * 0.35);
      bot.x += (-Math.sin(bot.yaw)) * bot.vFwd * dt;
      bot.z += (-Math.cos(bot.yaw)) * bot.vFwd * dt;

      if (k) {
        const kd = Math.hypot(bot.x - k.cx, bot.z - k.cz);
        const minK = k.cliffSlopeR + bot.radius + 8;
        if (kd < minK) { const nx = (bot.x - k.cx) / (kd || 0.01), nz = (bot.z - k.cz) / (kd || 0.01); bot.x = k.cx + nx * minK; bot.z = k.cz + nz * minK; }
      }
      for (const o of w.obstacles) { const ox = bot.x - o.x, oz = bot.z - o.z, md = bot.radius + o.radius; if (ox * ox + oz * oz < md * md) { const d = Math.hypot(ox, oz) || 0.01; bot.x = o.x + (ox / d) * md; bot.z = o.z + (oz / d) * md; } }
      for (const b of w.buildings) { const bx = bot.x - b.x, bz = bot.z - b.z, md = bot.radius + b.radius; if (bx * bx + bz * bz < md * md) { const d = Math.hypot(bx, bz) || 0.01; bot.x = b.x + (bx / d) * md; bot.z = b.z + (bz / d) * md; } }
      for (const rt of w.radioTowers) { const rx = bot.x - rt.x, rz = bot.z - rt.z, md = bot.radius + rt.radius; if (rx * rx + rz * rz < md * md) { const d = Math.hypot(rx, rz) || 0.01; bot.x = rt.x + (rx / d) * md; bot.z = rt.z + (rz / d) * md; } }
      for (const wr of w.wrecks) { const wx = bot.x - wr.x, wz = bot.z - wr.z, md = bot.radius + wr.radius; if (wx * wx + wz * wz < md * md) { const d = Math.hypot(wx, wz) || 0.01; bot.x = wr.x + (wx / d) * md; bot.z = wr.z + (wz / d) * md; } }
      bot.y = getDesertHeight(bot.x, bot.z, w.seed);

      if (targetW && bestD < 165 && now >= bot.nextFireAt) {
        bot.nextFireAt = now + 4600 + Math.random() * 1400;
        const startX = bot.x, startY = bot.y + ODNR_CONFIG.deckHeight + 3.2, startZ = bot.z;
        const aimYaw = Math.atan2(-(targetW.x - startX), -(targetW.z - startZ)) + (Math.random() - 0.5) * 0.08;
        const horizDist = Math.max(10, Math.hypot(targetW.x - startX, targetW.z - startZ));
        const speed = 155;
        const flightT = horizDist / speed;
        const targetY = targetW.y + ODNR_CONFIG.deckHeight + 1.2;
        const aimPitch = Math.max(-0.25, Math.min(0.45, Math.atan2((targetY - startY) + 0.5 * 26 * flightT * flightT, horizDist)));
        const cp = Math.cos(aimPitch), sp = Math.sin(aimPitch);

        w.projectiles.push({
          x: startX, y: startY, z: startZ,
          vx: -Math.sin(aimYaw) * cp * speed, vy: sp * speed, vz: -Math.cos(aimYaw) * cp * speed,
          gravity: 26, damage: 55, age: 0, maxAge: 4.2, isBot: true, isAuto: false, isBertha: false,
          shellRarity: bot.rarity === "legendary" ? "epic" : "rare",
          shooterWalkerId: null, shooterModUid: null, shooterSessionId: null
        });
        broadcastToWorldNear(w, startX, startZ, 840, { type: "cannon_fired", wx: startX, wy: startY, wz: startZ, aimYaw, aimPitch, speed, gravity: 26, isBot: true, isAuto: false, isBertha: false });
      }
    }

    // 3. Step Alive Player Walkers + Per-Squad Storm + Solo 5-Min Transfer
    const activeSquadCount = countActiveSquadsInWorld(w);

    for (const wk of Array.from(w.walkers.values())) {
      if (wk.destroyed) {
        wk.hornActive = false;
        wk.angVel = 0;
        continue;
      }
      if (!wk.activeCollKeys) wk.activeCollKeys = new Set();

      if (!wk.stormNotified && now >= wk.stormAt) {
        wk.stormNotified = true;
        for (const cid of wk.crewIds) {
          const ms = sessions.get(cid);
          if (ms) {
            sendJson(ms.ws, {
              type: "toast",
              text: `A ${w.biome.stormName.toLowerCase()} is rolling in around your squad! Extract at a green Beacon soon.`,
              color: "#fb923c"
            });
          }
        }
      }

      if (activeSquadCount === 1 && wk.crewIds.size > 0) {
        if (!wk.aloneSince) wk.aloneSince = now;
        if (wk.transferState) {
          const targetW = getWorldById(wk.transferState.targetWorldId);
          if (!targetW || targetW.players.size <= 0) {
            wk.transferState = null;
            for (const cid of wk.crewIds) {
              const ms = sessions.get(cid);
              if (ms) sendJson(ms.ws, { type: "toast", text: "Target server emptied — staying on current map.", color: "#94a3b8" });
            }
          } else if (now >= wk.transferState.swapAt) {
            if (transferSquadToWorld(w, wk, targetW, now)) {
              if (!worlds.has(w.id)) return;
              continue;
            }
          }
        } else if (!w.squadExitTimers.has(wk.id) && (now - wk.aloneSince) >= ODNR_CONFIG.soloTransferWaitMs && now >= (wk.nextTransferCheckAt || 0)) {
          wk.nextTransferCheckAt = now + 3500;
          const targetW = findSoloTransferTargetWorld(w.id, wk.lastWorldId);
          if (targetW) {
            wk.transferState = {
              targetWorldId: targetW.id,
              startedAt: now,
              swapAt: now + TRANSFER_FOG_MS
            };
            for (const cid of wk.crewIds) {
              const ms = sessions.get(cid);
              if (ms) {
                sendJson(ms.ws, {
                  type: "toast",
                  text: `You have been alone for 5+ min — transferring your squad to another active server (${targetW.biome.name})! Timer resets to 20:00.`,
                  color: "#38bdf8"
                });
              }
            }
          }
        }
      } else {
        wk.aloneSince = 0;
      }

      let hornHeld = false;
      for (const ps of w.players.values()) {
        if (ps.dead || ps.onWalkerId !== wk.id) continue;
        const psS = sessions.get(ps.id);
        if (psS?.input?.horn) { hornHeld = true; break; }
      }
      wk.hornActive = hornHeld;
      if (hornHeld) {
        const hasMusicalHorn = (wk.blueprint.modules || []).some((m) => {
          const sp = PARTS[m.partId];
          return sp && sp.category === "horn" && (wk.moduleHps[m.uid] ?? sp.hp) > 0;
        });
        wk.hornStyle = hasMusicalHorn ? "musical" : "train";
      }

      const st = computeWalkerStats(wk.blueprint, wk.moduleHps);
      const engineOk = st.aliveEngineCount > 0 && st.maxSpeed > 0;
      const targetFwd = engineOk ? (wk.throttle / 3.0) * st.maxSpeed : 0;
      const targetStrafe = engineOk ? wk.helmStrafe * st.maxSpeed * 0.62 : 0;
      const accel = 16 * dt;
      wk.vFwd += Math.max(-accel, Math.min(accel, targetFwd - wk.vFwd));
      wk.vStrafe += Math.max(-accel, Math.min(accel, targetStrafe - wk.vStrafe));
      if (engineOk && Math.abs(wk.helmTurn) > 0.01) {
        wk.angVel = -wk.helmTurn * st.turnRate;
        wk.yaw = wrapAngle(wk.yaw + wk.angVel * dt);
      } else {
        wk.angVel = 0;
      }

      const vx = (-Math.sin(wk.yaw)) * wk.vFwd + (Math.cos(wk.yaw)) * wk.vStrafe;
      const vz = (-Math.cos(wk.yaw)) * wk.vFwd + (-Math.sin(wk.yaw)) * wk.vStrafe;
      wk.x += vx * dt; wk.z += vz * dt;

      const wRad = wk.footprint.collisionRadius;
      const touchedCollKeys = new Set();
      let bestImpact = null;

      const registerImpact = (collKey, hitX, hitZ, nx, nz, ovx = 0, ovz = 0, otherWalker = null) => {
        if (collKey && wk.activeCollKeys.has(collKey)) return;
        const rvx = vx - ovx;
        const rvz = vz - ovz;
        const vTot = Math.hypot(rvx, rvz);
        if (vTot < COLL_MIN_NORMAL_SPEED) return;
        const vNormal = -(rvx * nx + rvz * nz);
        if (vNormal < COLL_MIN_NORMAL_SPEED || (vNormal / vTot) < COLL_MIN_HEADON_RATIO) return;

        if (!bestImpact || vNormal > bestImpact.vNormal) {
          const normFactor = Math.max(0, Math.min(1, (vNormal - COLL_MIN_NORMAL_SPEED) / 21.5));
          const volScale = 0.22 + normFactor * 0.78;
          bestImpact = { vNormal, volScale, x: hitX, y: wk.y + 4.5, z: hitZ, otherWalker };
        }
      };

      const resolveCircle = (collKey, cx, cz, cr, ovx = 0, ovz = 0, otherWalker = null) => {
        const dx = wk.x - cx, dz = wk.z - cz, md = wRad + cr;
        if (dx * dx + dz * dz < md * md) {
          if (collKey) touchedCollKeys.add(collKey);
          const d = Math.hypot(dx, dz) || 0.001, nx = dx / d, nz = dz / d;
          registerImpact(collKey, cx + nx * cr, cz + nz * cr, nx, nz, ovx, ovz, otherWalker);
          wk.x = cx + nx * md; wk.z = cz + nz * md;
          if ((vx - ovx) * nx + (vz - ovz) * nz < 0) { wk.vFwd *= 0.62; wk.vStrafe *= 0.62; }
        }
      };

      if (k) {
        const kr = resolveKingdomWallCollision(wk.x, wk.z, wk.y, k, wRad);
        if (kr.hit) {
          touchedCollKeys.add("kingdom_wall");
          const pd = Math.hypot(kr.x - wk.x, kr.z - wk.z) || 0.001;
          const nx = (kr.x - wk.x) / pd, nz = (kr.z - wk.z) / pd;
          registerImpact("kingdom_wall", wk.x - nx * wRad, wk.z - nz * wRad, nx, nz);
          wk.x = kr.x; wk.z = kr.z; wk.vFwd *= 0.62; wk.vStrafe *= 0.62;
        }
        const rr = resolveKingdomRampCollision(wk.x, wk.z, wk.y, k, Math.min(wRad, 4.5));
        if (rr.hit) {
          touchedCollKeys.add("kingdom_ramp");
          const pd = Math.hypot(rr.x - wk.x, rr.z - wk.z) || 0.001;
          const nx = (rr.x - wk.x) / pd, nz = (rr.z - wk.z) / pd;
          registerImpact("kingdom_ramp", wk.x - nx * 4.5, wk.z - nz * 4.5, nx, nz);
          wk.x = rr.x; wk.z = rr.z;
        }
      }

      for (const o of w.obstacles) resolveCircle(`obs_${o.id}`, o.x, o.z, o.radius);
      for (const b of w.buildings) resolveCircle(`bld_${b.id}`, b.x, b.z, b.radius);
      for (const rt of w.radioTowers) resolveCircle(`rt_${rt.id}`, rt.x, rt.z, rt.radius);
      for (const wr of w.wrecks) resolveCircle(`wr_${wr.id}`, wr.x, wr.z, wr.radius);
      for (const bot of w.bots.values()) {
        const bvx = bot.alive ? (-Math.sin(bot.yaw)) * (bot.vFwd || 0) : 0;
        const bvz = bot.alive ? (-Math.cos(bot.yaw)) * (bot.vFwd || 0) : 0;
        resolveCircle(`bot_${bot.id}`, bot.x, bot.z, bot.alive ? bot.radius : bot.radius * 0.85, bvx, bvz);
      }
      for (const other of w.walkers.values()) {
        if (other.id === wk.id) continue;
        const ovx = other.destroyed ? 0 : ((-Math.sin(other.yaw)) * other.vFwd + (Math.cos(other.yaw)) * other.vStrafe);
        const ovz = other.destroyed ? 0 : ((-Math.cos(other.yaw)) * other.vFwd + (-Math.sin(other.yaw)) * other.vStrafe);
        resolveCircle(`wk_${other.id}`, other.x, other.z, other.footprint.collisionRadius * (other.destroyed ? 0.85 : 0.92), ovx, ovz, other);
      }

      wk.activeCollKeys = touchedCollKeys;

      if (bestImpact && (now - wk.lastBumpAt) > COLL_COOLDOWN_MS) {
        const otherOk = !bestImpact.otherWalker || (now - bestImpact.otherWalker.lastBumpAt) > COLL_COOLDOWN_MS;
        if (otherOk) {
          wk.lastBumpAt = now;
          if (bestImpact.otherWalker) bestImpact.otherWalker.lastBumpAt = now;
          emitSfx3D(w, "coll", bestImpact.x, bestImpact.y, bestImpact.z, bestImpact.volScale);
        }
      }

      const rDist = Math.hypot(wk.x, wk.z);
      if (rDist > halfWorld) { wk.x = (wk.x / rDist) * halfWorld; wk.z = (wk.z / rDist) * halfWorld; }
      wk.y = getDesertHeight(wk.x, wk.z, w.seed);

      for (const ps of w.players.values()) {
        if (!ps.dead && ps.onWalkerId === wk.id) syncPlayerWorldPosOnWalker(ps, wk);
      }
    }

    // 3b. Step Per-Squad Extraction & Emergency Return Timers (Supports Stolen Walkers!)
    for (const [squadId, timer] of Array.from(w.squadExitTimers.entries())) {
      const squadPlayers = getSquadPlayersInWorld(w, squadId);
      if (squadPlayers.length === 0) {
        w.squadExitTimers.delete(squadId);
        continue;
      }

      if (timer.mode === "extract") {
        const chk = checkSquadInExtractionCircle(w, squadId, timer.extractId);
        if (!chk.ok) {
          if (!timer.graceEndsAt) {
            timer.graceEndsAt = now + ODNR_CONFIG.extractLeaveGraceSec * 1000;
            timer.graceReason = chk.reason;
            for (const ps of squadPlayers) {
              const ms = sessions.get(ps.id);
              if (ms) sendJson(ms.ws, { type: "toast", text: `WARNING: ${chk.reason} Return within 5s or extraction cancels!`, color: "#ef4444" });
            }
          } else {
            timer.graceReason = chk.reason;
            if (now >= timer.graceEndsAt) {
              w.squadExitTimers.delete(squadId);
              for (const ps of squadPlayers) {
                const ms = sessions.get(ps.id);
                if (ms) sendJson(ms.ws, { type: "toast", text: "Extraction INTERRUPTED — Walker or squad member left the circle for 5s!", color: "#ef4444" });
              }
            }
          }
        } else {
          if (timer.graceEndsAt) {
            timer.graceEndsAt = 0;
            timer.graceReason = "";
            for (const ps of squadPlayers) {
              const ms = sessions.get(ps.id);
              if (ms) sendJson(ms.ws, { type: "toast", text: "Back inside the extraction circle — extraction resumed!", color: "#4ade80" });
            }
          }
          if (now >= timer.endsAt) {
            completeSquadExtraction(w, squadId, timer.extractId);
            if (!worlds.has(w.id)) return;
            continue;
          }
        }
      } else {
        const retWk = timer.retreatWalkerId ? w.walkers.get(timer.retreatWalkerId) : w.walkers.get(squadId);
        const moving = retWk && !retWk.destroyed && (
          Math.hypot(retWk.vFwd, retWk.vStrafe) > 0.75 ||
          Math.abs(retWk.throttle) > 0.08 ||
          Math.abs(retWk.helmStrafe) > 0.08 ||
          Math.abs(retWk.helmTurn) > 0.08
        );
        if (moving) {
          w.squadExitTimers.delete(squadId);
          for (const ps of squadPlayers) {
            const ms = sessions.get(ps.id);
            if (ms) sendJson(ms.ws, { type: "toast", text: "Emergency Return CANCELLED — Walker moved!", color: "#ef4444" });
          }
        } else if (now >= timer.endsAt) {
          w.squadExitTimers.delete(squadId);
          const homeWk = w.walkers.get(squadId);
          if (homeWk && !homeWk.destroyed) {
            homeWk.safelyExtracted = true;
            const ownerAcc = accounts.get(homeWk.ownerNameLower);
            if (ownerAcc) saveLiveDamageToHangarWalker(ownerAcc, homeWk.hangarWalkerId, homeWk.moduleHps);
          }
          for (const ps of squadPlayers) {
            const ms = sessions.get(ps.id);
            if (ms) {
              sendJson(ms.ws, {
                type: "toast",
                text: "Emergency Return complete! 50% of loot saved (-40% Outlaw Pass XP).",
                color: "#f59e0b"
              });
              exitPlayerToHangar(ms, "retreat", null, false);
            }
          }
          if (!worlds.has(w.id)) return;
          continue;
        }
      }
    }

    for (const pr of w.worldProps.values()) {
      if (!pr.onWalkerId) continue;
      const wk = w.walkers.get(pr.onWalkerId);
      if (!wk || wk.destroyed) {
        pr.onWalkerId = null;
        pr.y = getDesertHeight(pr.x, pr.z, w.seed);
        w._propsDirty = true;
      } else {
        const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
        pr.x = wk.x + pr.lx * c + pr.lz * sn;
        pr.z = wk.z - pr.lx * sn + pr.lz * c;
        pr.y = wk.y + ODNR_CONFIG.deckHeight + pr.ly;
        pr.rotY = wrapAngle(wk.yaw + (pr.localRotY || 0));
      }
    }

    for (const sc of w.supplyCrates.values()) {
      if (!sc.onWalkerId) continue;
      const wk = w.walkers.get(sc.onWalkerId);
      if (!wk || wk.destroyed) {
        sc.onWalkerId = null;
        sc.onRackUid = null;
        sc.rackSlotIdx = -1;
        sc.y = getDesertHeight(sc.x, sc.z, w.seed);
        w._propsDirty = true;
      } else {
        const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
        sc.x = wk.x + sc.lx * c + sc.lz * sn;
        sc.z = wk.z - sc.lx * sn + sc.lz * c;
        sc.y = wk.y + ODNR_CONFIG.deckHeight + sc.ly;
        sc.rotY = wrapAngle(wk.yaw + (sc.localRotY || 0));
      }
    }

    // 4. Step Players (Supply Crate, Castle Vault, Multi-Owner Beds, Storm, Physics)
    for (const [sid, pState] of Array.from(w.players.entries())) {
      const ms = sessions.get(sid);
      if (!ms || pState.dead) continue;
      const inp = ms.input || {};
      const carryingBertha = Boolean(pState.carryingPartId);
      const carryingSupply = Boolean(pState.carryingSupplyCrate);
      const carryingAny = carryingBertha || carryingSupply;

      const baseWalk = carryingBertha ? CARRY_WALK_SPEED : WALK_SPEED;
      const baseSprint = carryingBertha ? CARRY_SPRINT_SPEED : carryingSupply ? WALK_SPEED : SPRINT_SPEED;
      const jumpImpulse = carryingBertha ? CARRY_JUMP_VEL : JUMP_VEL;

      let curW = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
      if (curW && curW.destroyed) {
        releasePlayerStation(curW, pState);
        pState.onWalkerId = null;
        pState.grounded = false;
        pState.posSeq = (pState.posSeq || 1) + 1;
        pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
        curW = null;
      }

      if (pState.regenHpLeft > 0) {
        const heal = Math.min(pState.regenHpLeft, pState.regenRate * dt);
        pState.hp = Math.min(100, pState.hp + heal);
        pState.regenHpLeft -= heal;
      }

      const homeWForStorm = w.walkers.get(pState.homeWalkerId);
      const stormStartAt = homeWForStorm ? homeWForStorm.stormAt : (pState.squadStormAt || (now + 999999));
      if (now >= stormStartAt) {
        const stormIntensity = Math.min(1, (now - stormStartAt) / STORM_RAMP_MS);
        const dps = STORM_MAX_DPS * stormIntensity;
        if (dps > 0.05) {
          pState.hp = Math.max(0, pState.hp - dps * dt);
          if (pState.hp <= 0) {
            killPlayer(w, pState, `Succumbed to the ${w.biome.stormName.toLowerCase()} after 20 minutes!`);
            continue;
          }
        }
      }

      // Zero-Lag Progressive Supply Crate Transfer
      if (pState.supplyTransfer) {
        const st = pState.supplyTransfer;
        const keyStillHeld = st.dir === "pull" ? Boolean(inp.holdingR) : Boolean(inp.holdingT);
        const withinGrace = (now - (st.startedAt || 0)) < HOLD_KEY_GRACE_MS;
        if (!carryingSupply || (!keyStillHeld && !withinGrace) || pState.stationType) {
          clearPlayerSupplyTransfer(w, pState);
        } else {
          const tgt = resolveSupplyTransferTarget(w, pState, st.targetKind, st.targetId, st.targetWalkerId);
          if (!tgt) {
            clearPlayerSupplyTransfer(w, pState);
          } else if (now >= st.nextStepAt) {
            st.nextStepAt = now + SUPPLY_TRANSFER_STEP_MS;
            const srcSlots = st.dir === "pull" ? tgt.slots : pState.carryingSupplyCrate.items;
            const dstSlots = st.dir === "pull" ? pState.carryingSupplyCrate.items : tgt.slots;
            const dstMax   = st.dir === "pull" ? ODNR_CONFIG.supplyCrateSlots : tgt.maxSlots;

            const stepRes = transferOneSupplyStep(srcSlots, dstSlots, dstMax, st.filter, st.rrIdx || 0);
            st.rrIdx = stepRes.nextRrIdx;
            if (stepRes.moved > 0) {
              st.movedUnits += stepRes.moved;
              st.remainingUnits = Math.max(0, (st.remainingUnits ?? 0) - stepRes.moved);
              if (tgt.crateObj) syncCrateState(w, tgt.crateObj);
              if (tgt.scObj) st.dirtySc = true;
            }

            if (stepRes.moved <= 0 || st.remainingUnits <= 0) {
              const movedFinal = st.movedUnits;
              const filterFinal = st.filter;
              const dirFinal = st.dir;
              const labelFinal = tgt.label;
              clearPlayerSupplyTransfer(w, pState);
              if (movedFinal > 0) {
                sendJson(ms.ws, { type: "sfx", k: "loot" });
                const fName = SUPPLY_FILTERS[filterFinal]?.name || "All";
                sendJson(ms.ws, {
                  type: "toast",
                  text: dirFinal === "pull"
                    ? `Loaded ${movedFinal} ${fName} item(s) into Supply Crate (${pState.carryingSupplyCrate.items.length}/20 slots).`
                    : `Unloaded ${movedFinal} ${fName} item(s) into ${labelFinal} (${pState.carryingSupplyCrate.items.length}/20 slots left).`,
                  color: "#4ade80"
                });
              }
            }
          }
        }
      }

      // Zero-Lag Progressive Castle Vault Dirty Money Heist (Hold [F])
      if (pState.vaultTransfer) {
        const vt = pState.vaultTransfer;
        const vault = w.vault;
        const keyStillHeld = Boolean(inp.holdingF);
        const withinGrace = (now - (vt.startedAt || 0)) < HOLD_KEY_GRACE_MS;
        const closeVault = vault && Math.hypot(pState.wx - vault.x, pState.wz - vault.z) <= 9.2 && Math.abs(pState.wy - vault.y) <= 4.5;
        if (!vault || !closeVault || carryingAny || pState.stationType || (!keyStillHeld && !withinGrace)) {
          pState.vaultTransfer = null;
        } else if (now >= vt.nextStepAt) {
          vt.nextStepAt = now + VAULT_TRANSFER_STEP_MS;
          const spaceNow = calcDirtyMoneyInvSpace(pState.inventory, ODNR_CONFIG.playerInvSlots);
          const takeReq = Math.min(5, vault.cash, spaceNow);
          let moved = 0;
          if (takeReq > 0) {
            const rem = addItemToSlots(pState.inventory, "dirty_money", takeReq, ODNR_CONFIG.playerInvSlots);
            moved = takeReq - rem;
            if (moved > 0) {
              vault.cash = Math.max(0, vault.cash - moved);
              vt.movedCash += moved;
            }
          }
          const spaceAfter = calcDirtyMoneyInvSpace(pState.inventory, ODNR_CONFIG.playerInvSlots);
          vt.remainingCash = Math.min(vault.cash, spaceAfter);
          if (moved <= 0 || vt.remainingCash <= 0) {
            if (vt.movedCash > 0) {
              sendJson(ms.ws, { type: "sfx", k: "loot" });
              sendJson(ms.ws, {
                type: "toast",
                text: vault.cash <= 0
                  ? `Emptied the Castle Vault! Stole ${vt.movedCash} Dirty Money [CHROMIUM]!`
                  : `Stole ${vt.movedCash} Dirty Money (Backpack full — ${vault.cash} left in Vault).`,
                color: "#d4dce6"
              });
            }
            pState.vaultTransfer = null;
          }
        }
      }

      // Multi-Owner Bed Claiming (10s enemy = 350 × prevOwners XP; 5s teammate = co-owner, 0 XP; max 1 extra bed)
      if (pState.bedClaim) {
        const bc = pState.bedClaim;
        const targetWk = w.walkers.get(bc.walkerId);
        const mod = (targetWk && !targetWk.destroyed) ? (targetWk.blueprint.modules || []).find((m) => m.uid === bc.modUid) : null;
        const alive = targetWk && !targetWk.destroyed && mod && (targetWk.moduleHps[mod.uid] ?? PARTS[mod.partId]?.hp) > 0;
        const mp = mod ? getModulePos(mod) : null;
        const close = targetWk && mp && pState.onWalkerId === targetWk.id && Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) <= 5.5;
        const withinGrace = (now - (bc.startedAt || 0)) < HOLD_KEY_GRACE_MS;

        if (!alive || !close || (!inp.holdingF && !withinGrace) || carryingAny) {
          pState.bedClaim = null;
        } else if ((now - bc.startedAt) >= (bc.durationMs || ODNR_CONFIG.bedClaimHoldSec * 1000)) {
          if (!targetWk.bedSquadId) targetWk.bedSquadId = {};
          const prevOwners = getBedOwnerList(targetWk, mod.uid).slice();
          const prevSquadId = targetWk.bedSquadId[mod.uid] || null;
          const isSameSquadNow = Boolean(prevSquadId && prevSquadId === pState.homeWalkerId && prevOwners.length > 0);

          if (targetWk.id !== pState.homeWalkerId) {
            releasePlayerOtherExtraClaimedBeds(w, pState.nameLower, pState.homeWalkerId, targetWk.id, mod.uid);
          }

          if (isSameSquadNow) {
            if (!prevOwners.includes(pState.nameLower)) prevOwners.push(pState.nameLower);
            targetWk.bedOwners[mod.uid] = prevOwners;
            targetWk.bedSquadId[mod.uid] = pState.homeWalkerId;
            pState.bedClaim = null;
            sendJson(ms.ws, { type: "sfx", k: "extract" });
            sendJson(ms.ws, {
              type: "toast",
              text: `Co-claimed squadmate's bed (${prevOwners.length} owners, 0 XP)! You will now respawn here.`,
              color: "#4ade80"
            });
          } else {
            targetWk.bedOwners[mod.uid] = [pState.nameLower];
            targetWk.bedSquadId[mod.uid] = pState.homeWalkerId;
            pState.bedClaim = null;
            sendJson(ms.ws, { type: "sfx", k: "extract" });

            const enemyOwnerCount = prevOwners.filter((o) => o !== pState.nameLower).length;
            if (prevSquadId !== pState.homeWalkerId && enemyOwnerCount > 0) {
              const totalXp = OUTLAW_PASS.xpRewards.bedClaim * enemyOwnerCount;
              awardMatchPassXp(
                w, pState, totalXp,
                `Claimed Enemy Bed (${enemyOwnerCount} owner${enemyOwnerCount > 1 ? "s" : ""})`
              );
            }

            const stealNote = targetWk.id !== pState.homeWalkerId
              ? " Only you own it (teammates can co-claim in 5s). Drive it to Extraction to keep it!"
              : " You reclaimed your Walker's bed!";
            sendJson(ms.ws, { type: "toast", text: `Bed claimed!${stealNote}`, color: "#4ade80" });

            for (const prevOwner of prevOwners) {
              if (!prevOwner || prevOwner === pState.nameLower) continue;
              for (const os of sessions.values()) {
                if (os.acc.nameLower === prevOwner) {
                  sendJson(os.ws, { type: "toast", text: `WARNING: ${pState.name} claimed your respawn bed!`, color: "#ef4444" });
                }
              }
            }
          }

          syncDeadPlayersRespawnStatus(w);
        }
      }

      if (curW && pState.stationType === "helm") {
        pState.spd = 0; pState.lvx = 0; pState.lvz = 0; pState.vy = 0; pState.grounded = true;
        const thrD = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const turnD = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const strD = (inp.strafeRight ? 1 : 0) - (inp.strafeLeft ? 1 : 0);
        if (thrD !== 0) { curW.throttle = Math.max(-1, Math.min(3, curW.throttle + thrD * 1.45 * dt)); if (Math.abs(curW.throttle) < 0.04) curW.throttle = 0; }
        if (turnD !== 0) { curW.helmTurn = Math.max(-1, Math.min(1, curW.helmTurn + turnD * 1.25 * dt)); if (Math.abs(curW.helmTurn) < 0.03) curW.helmTurn = 0; }
        if (strD !== 0) { curW.helmStrafe = Math.max(-1, Math.min(1, curW.helmStrafe + strD * 1.25 * dt)); if (Math.abs(curW.helmStrafe) < 0.03) curW.helmStrafe = 0; }
        if (inp.allStop) { curW.throttle = 0; curW.helmTurn = 0; curW.helmStrafe = 0; }
        pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
        syncPlayerWorldPosOnWalker(pState, curW);
      } else if (curW && pState.stationType === "cannon") {
        pState.spd = 0; pState.lvx = 0; pState.lvz = 0; pState.vy = 0; pState.grounded = true;
        pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
        syncPlayerWorldPosOnWalker(pState, curW);
      } else if (pState.clientDriven) {
        pState.weapon = inp.weapon || pState.weapon;
        if (curW) syncPlayerWorldPosOnWalker(pState, curW);
      } else if (curW) {
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? baseSprint : baseWalk;
        const lyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;

        if (inp.jump && pState.grounded) {
          pState.vy = jumpImpulse; pState.grounded = false;
          pState.fallPeakY = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
        }
        pState.vy -= GRAVITY * dt;
        const nextLy = pState.ly + pState.vy * dt;
        if (pState.vy > 0 && isPlayerBlockedOnDeck(pState.lx, nextLy, pState.lz, curW)) {
          pState.vy = 0;
        } else {
          pState.ly = nextLy;
        }

        const curWorldY = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
        if (!pState.grounded) pState.fallPeakY = Math.max(pState.fallPeakY, curWorldY);

        const hasMove = fwd !== 0 || str !== 0;
        let targetLvx = 0, targetLvz = 0;
        if (hasMove) {
          const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
          targetLvx = (-Math.sin(lyaw) * nf + Math.cos(lyaw) * ns) * spd;
          targetLvz = (-Math.cos(lyaw) * nf - Math.sin(lyaw) * ns) * spd;
        }
        if (pState.grounded && !hasMove) {
          pState.lvx = 0; pState.lvz = 0;
        } else {
          const deckRate = pState.grounded ? PLAYER_ACCEL : 2.6;
          const deckAlpha = 1 - Math.exp(-deckRate * dt);
          pState.lvx = (pState.lvx || 0) + (targetLvx - (pState.lvx || 0)) * deckAlpha;
          pState.lvz = (pState.lvz || 0) + (targetLvz - (pState.lvz || 0)) * deckAlpha;
        }

        let moveDlx = 0, moveDlz = 0;
        const dlx = pState.lvx * dt;
        const dlz = pState.lvz * dt;
        if (Math.abs(dlx) > 1e-4 || Math.abs(dlz) > 1e-4) {
          const stepYAt = (tx, tz) => {
            if (!pState.grounded) return pState.ly;
            const fy = getWalkerFloorHeightAt(tx, pState.ly, tz, curW.blueprint, curW.moduleHps);
            return (fy !== null && fy > pState.ly && (fy - pState.ly) <= 1.15) ? fy : pState.ly;
          };

          if (!isPlayerBlockedOnDeck(pState.lx + dlx, stepYAt(pState.lx + dlx, pState.lz + dlz), pState.lz + dlz, curW)) {
            pState.lx += dlx; pState.lz += dlz; moveDlx = pState.lvx; moveDlz = pState.lvz;
          } else if (!isPlayerBlockedOnDeck(pState.lx + dlx, stepYAt(pState.lx + dlx, pState.lz), pState.lz, curW)) {
            pState.lx += dlx; moveDlx = pState.lvx; pState.lvz = 0;
          } else if (!isPlayerBlockedOnDeck(pState.lx, stepYAt(pState.lx, pState.lz + dlz), pState.lz + dlz, curW)) {
            pState.lz += dlz; moveDlz = pState.lvz; pState.lvx = 0;
          } else {
            pState.lvx = 0; pState.lvz = 0;
          }
        }
        pState.spd = Math.hypot(moveDlx, moveDlz);
        pState.yaw = lyaw;
        pState.weapon = inp.weapon || pState.weapon;

        const floorY = getWalkerFloorHeightAt(pState.lx, pState.ly, pState.lz, curW.blueprint, curW.moduleHps);
        const c = Math.cos(curW.yaw), sn = Math.sin(curW.yaw);
        syncPlayerWorldPosOnWalker(pState, curW);

        if (floorY !== null) {
          if (pState.vy <= 0 && pState.ly <= floorY + 0.15) {
            if (!pState.grounded) applyFallDamage(w, pState, pState.fallPeakY - (curW.y + ODNR_CONFIG.deckHeight + floorY));
            pState.ly = floorY; pState.vy = 0; pState.grounded = true;
            pState.fallPeakY = curW.y + ODNR_CONFIG.deckHeight + floorY;
          } else if (pState.grounded && Math.abs(floorY - pState.ly) <= 1.15) {
            pState.ly = floorY; pState.vy = 0;
          }
          pState.wy = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
        } else {
          const wvx = (-Math.sin(curW.yaw)) * curW.vFwd + (Math.cos(curW.yaw)) * curW.vStrafe;
          const wvz = (-Math.cos(curW.yaw)) * curW.vFwd + (-Math.sin(curW.yaw)) * curW.vStrafe;
          const pvx = moveDlx * c + moveDlz * sn, pvz = -moveDlx * sn + moveDlz * c;
          pState.onWalkerId = null; pState.grounded = false;
          pState.wvx = wvx + pvx; pState.wvz = wvz + pvz;
          pState.lvx = 0; pState.lvz = 0;
          pState.yaw = wrapAngle(curW.yaw + lyaw);
          pState.fallPeakY = Math.max(pState.fallPeakY, pState.wy);
          pState.openContainer = null;
        }
      } else {
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? baseSprint : baseWalk;
        const wyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;

        if (inp.jump && pState.grounded) { pState.vy = jumpImpulse; pState.grounded = false; pState.fallPeakY = pState.wy; }
        const hasMove = fwd !== 0 || str !== 0;
        let inputVx = 0, inputVz = 0;
        if (hasMove) {
          const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
          inputVx = (-Math.sin(wyaw) * nf + Math.cos(wyaw) * ns) * spd;
          inputVz = (-Math.cos(wyaw) * nf - Math.sin(wyaw) * ns) * spd;
        }

        if (pState.grounded && !hasMove) {
          pState.wvx = 0; pState.wvz = 0;
        } else {
          const gRate = pState.grounded ? PLAYER_ACCEL : 2.2;
          const gAlpha = 1 - Math.exp(-gRate * dt);
          pState.wvx += (inputVx - pState.wvx) * gAlpha;
          pState.wvz += (inputVz - pState.wvz) * gAlpha;
        }
        pState.spd = Math.hypot(pState.wvx, pState.wvz);

        pState.vy -= GRAVITY * dt;
        pState.wx += pState.wvx * dt; pState.wz += pState.wvz * dt; pState.wy += pState.vy * dt;
        if (!pState.grounded) pState.fallPeakY = Math.max(pState.fallPeakY, pState.wy);

        let landedOnWalker = false;
        if (!pState.grounded && pState.vy <= 0) {
          for (const wk of w.walkers.values()) {
            if (wk.destroyed) continue;
            if (Math.hypot(pState.wx - wk.x, pState.wz - wk.z) > wk.footprint.collisionRadius + 1.5) continue;
            const relX = pState.wx - wk.x, relZ = pState.wz - wk.z;
            const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
            const lx = relX * c - relZ * sn, lz = relX * sn + relZ * c;
            const ly = pState.wy - (wk.y + ODNR_CONFIG.deckHeight);
            if (ly < -1.2) continue;
            const floorY = getWalkerFloorHeightAt(lx, ly + 0.5, lz, wk.blueprint, wk.moduleHps);
            if (floorY !== null && ly <= floorY + 0.45 && ly >= floorY - 1.6) {
              const landW = wk.y + ODNR_CONFIG.deckHeight + floorY;
              pState.onWalkerId = wk.id; pState.lx = lx; pState.ly = floorY; pState.lz = lz;
              syncPlayerWorldPosOnWalker(pState, wk);
              pState.vy = 0; pState.grounded = true;
              applyFallDamage(w, pState, pState.fallPeakY - landW);
              pState.fallPeakY = landW;
              landedOnWalker = true;
              break;
            }
          }
        }

        if (!landedOnWalker) {
          for (const b of w.buildings) {
            const res = resolveOnFootBuildingCollision(pState.wx, pState.wz, pState.wy, b, 0.45);
            pState.wx = res.x; pState.wz = res.z;
          }
          if (k) {
            const kr = resolveKingdomWallCollision(pState.wx, pState.wz, pState.wy, k, 0.55);
            if (kr.hit) { pState.wx = kr.x; pState.wz = kr.z; }
            const rr = resolveKingdomRampCollision(pState.wx, pState.wz, pState.wy, k, 0.50);
            if (rr.hit) { pState.wx = rr.x; pState.wz = rr.z; }
          }
          for (const o of w.obstacles) { const dx = pState.wx - o.x, dz = pState.wz - o.z, md = o.radius + 0.7; if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = o.x + (dx / d) * md; pState.wz = o.z + (dz / d) * md; } }
          for (const rt of w.radioTowers) { const dx = pState.wx - rt.x, dz = pState.wz - rt.z, md = rt.radius * 0.65; if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = rt.x + (dx / d) * md; pState.wz = rt.z + (dz / d) * md; } }
          for (const wr of w.wrecks) { const dx = pState.wx - wr.x, dz = pState.wz - wr.z, md = wr.radius * 0.78; if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = wr.x + (dx / d) * md; pState.wz = wr.z + (dz / d) * md; } }
          for (const bot of w.bots.values()) {
            if (bot.alive) continue;
            const dx = pState.wx - bot.x, dz = pState.wz - bot.z, md = bot.radius * 0.68;
            if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = bot.x + (dx / d) * md; pState.wz = bot.z + (dz / d) * md; }
          }
          for (const wk of w.walkers.values()) {
            if (!wk.destroyed) continue;
            const dx = pState.wx - wk.x, dz = pState.wz - wk.z, md = wk.footprint.collisionRadius * 0.65;
            if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = wk.x + (dx / d) * md; pState.wz = wk.z + (dz / d) * md; }
          }

          const r = Math.hypot(pState.wx, pState.wz);
          if (r > halfWorld) { pState.wx = (pState.wx / r) * halfWorld; pState.wz = (pState.wz / r) * halfWorld; }

          const gy = getDesertHeight(pState.wx, pState.wz, w.seed);
          if (pState.wy <= gy || (pState.grounded && pState.wy - gy <= 1.25)) {
            if (!pState.grounded) applyFallDamage(w, pState, pState.fallPeakY - gy);
            pState.wy = gy; pState.vy = 0; pState.grounded = true; pState.fallPeakY = gy;
          }
          pState.yaw = wyaw;
          pState.weapon = inp.weapon || pState.weapon;
        }
      }
    }

    const walkersOut = [];
    for (const wk of w.walkers.values()) walkersOut.push(buildWalkerSummary(wk));

    const worldPropsAll = [];
    for (const pr of w.worldProps.values()) worldPropsAll.push(serializeWorldPropPublic(pr));
    const supplyCratesAll = [];
    for (const sc of w.supplyCrates.values()) supplyCratesAll.push(serializeSupplyCratePublic(sc));
    const propsDirtyGlobal = Boolean(w._propsDirty);
    w._propsDirty = false;

    const vaultState = w.vault
      ? { checked: Boolean(w.vault.checked), cash: w.vault.checked ? w.vault.cash : -1 }
      : null;

    const botsOut = [];
    for (const b of w.bots.values()) {
      botsOut.push({
        id: b.id, name: b.name, rarity: b.rarity, smokeColor: b.smokeColor,
        x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, z: Math.round(b.z * 100) / 100,
        yaw: Math.round(b.yaw * 1000) / 1000, vFwd: Math.round(b.vFwd * 10) / 10,
        hp: Math.round(b.hp), maxHp: b.maxHp, alive: b.alive,
        destroyedAt: b.destroyedAt || 0, fallTiltX: b.fallTiltX || 0, fallTiltZ: b.fallTiltZ || 0
      });
    }

    const npcsOut = [];
    for (const n of w.npcs.values()) {
      if (!n.alive) continue;
      npcsOut.push({
        id: n.id, name: n.name, role: n.role,
        x: Math.round(n.x * 100) / 100, y: Math.round(n.y * 100) / 100, z: Math.round(n.z * 100) / 100,
        yaw: Math.round(n.yaw * 1000) / 1000, spd: Math.round(n.spd),
        hp: Math.round(n.hp), maxHp: n.maxHp, alive: n.alive
      });
    }

    const playersOut = [];
    for (const ps of w.players.values()) {
      playersOut.push({
        id: ps.id, name: ps.name, onWalkerId: ps.onWalkerId, dead: ps.dead,
        lx: Math.round(ps.lx * 100) / 100, ly: Math.round(ps.ly * 100) / 100, lz: Math.round(ps.lz * 100) / 100,
        wx: Math.round(ps.wx * 100) / 100, wy: Math.round(ps.wy * 100) / 100, wz: Math.round(ps.wz * 100) / 100,
        yaw: Math.round(ps.yaw * 1000) / 1000, spd: Math.round(ps.spd),
        hp: Math.round(ps.hp), weapon: ps.weapon,
        carryingPartId: ps.carryingPartId || null,
        carryingSupplyCrate: Boolean(ps.carryingSupplyCrate),
        carryingSupplySlots: ps.carryingSupplyCrate ? ps.carryingSupplyCrate.items.length : 0,
        supplyFilter: ps.supplyFilter || "all",
        stationUid: ps.stationUid, stationType: ps.stationType
      });
    }

    const mapPlayers = w.players.size;

    for (const [sid, pState] of w.players.entries()) {
      const ms = sessions.get(sid);
      if (!ms || !ms.ws || ms.ws.bufferedAmount > 48000) continue;
      const myWkRaw = w.walkers.get(pState.homeWalkerId) || null;
      const myWk = (myWkRaw && !myWkRaw.destroyed) ? myWkRaw : null;
      const onWkRaw = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
      const onWk = (onWkRaw && !onWkRaw.destroyed) ? onWkRaw : null;

      // Authoritative Anti-ESP Vision Radius & Forward Zoom Cone
      const inpZoom = String(ms.input?.zoomMode || "none");
      const freeHands = !pState.carryingPartId && !pState.carryingSupplyCrate && !pState.stationType;
      const canBino = freeHands && inpZoom === "binoculars" && pState.weapon === "binoculars";
      const canSniper = freeHands && inpZoom === "sniper" && pState.weapon === "sniper";
      const lookYaw = onWk ? wrapAngle(onWk.yaw + (pState.yaw || 0)) : (pState.yaw || 0);
      const lookFx = -Math.sin(lookYaw), lookFz = -Math.cos(lookYaw);

      const isVisible = (tx, tz, baseR, zoomR) => {
        const dx = tx - pState.wx, dz = tz - pState.wz;
        const dSq = dx * dx + dz * dz;
        if (dSq <= baseR * baseR) return true;
        if (zoomR > baseR && dSq <= zoomR * zoomR) {
          const d = Math.sqrt(dSq) || 1;
          return ((dx * lookFx + dz * lookFz) / d) >= 0.42;
        }
        return false;
      };

      const pZoomR    = canBino ? 780 : canSniper ? 540 : 340;
      const wZoomR    = canBino ? 840 : canSniper ? 620 : 520;
      const bZoomR    = canBino ? 820 : canSniper ? 600 : 500;
      const nZoomR    = canBino ? 650 : canSniper ? 480 : 290;
      const propZoomR = canBino ? 360 : 185;
      const crZoomR   = canBino ? 460 : 260;

      const visWalkers = walkersOut.filter((wk) =>
        wk.id === pState.homeWalkerId || wk.id === pState.onWalkerId || isVisible(wk.x, wk.z, 520, wZoomR)
      );
      const visPlayers = playersOut.filter((pl) => {
        if (pl.id === pState.id) return true;
        const fullPl = w.players.get(pl.id);
        if (fullPl && fullPl.homeWalkerId === pState.homeWalkerId) return true;
        return isVisible(pl.wx, pl.wz, 340, pZoomR);
      });
      const visBots = botsOut.filter((b) => isVisible(b.x, b.z, 500, bZoomR));
      const visNpcs = npcsOut.filter((n) => isVisible(n.x, n.z, 290, nZoomR));
      const visVault = (vaultState && w.vault && Math.hypot(pState.wx - w.vault.x, pState.wz - w.vault.z) <= 115)
        ? vaultState
        : null;

      // Per-player Loot Crate Interest Management
      if (!pState.knownCrateIds) pState.knownCrateIds = new Set();
      if (now >= (pState.nextCrateSyncAt || 0)) {
        pState.nextCrateSyncAt = now + 450;
        for (const cr of w.crates.values()) {
          if (!pState.knownCrateIds.has(cr.id) && isVisible(cr.x, cr.z, 260, crZoomR)) {
            pState.knownCrateIds.add(cr.id);
            sendJson(ms.ws, { type: "crate_spawned", crate: serializeCratePublic(cr) });
          }
        }
        for (const cid of Array.from(pState.knownCrateIds)) {
          const cr = w.crates.get(cid);
          if (!cr || !isVisible(cr.x, cr.z, 295, crZoomR + 35)) {
            pState.knownCrateIds.delete(cid);
            sendJson(ms.ws, { type: "crate_looted", crateId: cid });
          }
        }
      }

      // Per-player Bertha-X & Supply Crate Interest Management
      const visProps = worldPropsAll.filter((pr) =>
        pr.onWalkerId === pState.homeWalkerId || pr.onWalkerId === pState.onWalkerId || isVisible(pr.x, pr.z, 185, propZoomR)
      );
      const visSupply = supplyCratesAll.filter((sc) =>
        sc.onWalkerId === pState.homeWalkerId || sc.onWalkerId === pState.onWalkerId || isVisible(sc.x, sc.z, 185, propZoomR)
      );
      let visPropSig = "";
      for (let i = 0; i < visProps.length; i++) visPropSig += visProps[i].id + ",";
      visPropSig += "|";
      for (let i = 0; i < visSupply.length; i++) visPropSig += visSupply[i].id + ":" + visSupply[i].slotCount + ",";
      const pushPropsNow = propsDirtyGlobal || visPropSig !== pState.lastVisPropSig || (now - (pState.lastPropPushAt || 0)) >= 3500;
      if (pushPropsNow) {
        pState.lastVisPropSig = visPropSig;
        pState.lastPropPushAt = now;
      }

      const squadStormAt = myWk ? myWk.stormAt : (pState.squadStormAt || (now + ODNR_CONFIG.squadDurationMs));
      const squadTimerSec = Math.max(0, Math.ceil((squadStormAt - now) / 1000));
      const stormActive = now >= squadStormAt;
      const stormIntensity = stormActive ? Math.min(1, Math.round(((now - squadStormAt) / STORM_RAMP_MS) * 1000) / 1000) : 0;

      let transferFog = 0;
      let transferring = false;
      if (myWk && myWk.transferState) {
        transferring = true;
        transferFog = Math.max(0, Math.min(1, (now - myWk.transferState.startedAt) / TRANSFER_FOG_MS));
        transferFog = Math.round(transferFog * 1000) / 1000;
      }

      const extCheck = checkSquadInExtractionCircle(w, pState.homeWalkerId, null);
      const inExtractZone = Boolean(extCheck.extract);
      const allSquadInExtractZone = Boolean(extCheck.ok);

      const sqTimer = w.squadExitTimers.get(pState.homeWalkerId) || null;
      const exitStatus = sqTimer
        ? {
            mode: sqTimer.mode,
            remainingSec: Math.max(0, Math.ceil((sqTimer.endsAt - now) / 1000)),
            totalSec: sqTimer.durationSec,
            graceRemainingSec: sqTimer.graceEndsAt
              ? Math.max(0, Math.ceil((sqTimer.graceEndsAt - now) / 1000))
              : 0,
            graceReason: sqTimer.graceReason || ""
          }
        : null;

      const returnTargetWk = myWk || (findValidRespawnBed(w, pState.nameLower, pState.homeWalkerId)?.walker || null);
      const distToHome = returnTargetWk ? Math.hypot(pState.wx - returnTargetWk.x, pState.wz - returnTargetWk.z) : 0;
      const stranded = !pState.dead && !pState.onWalkerId && Boolean(returnTargetWk) && distToHome >= ODNR_CONFIG.strandedReturnDist;

      let cannonHud = null;
      if (onWk && pState.stationType === "cannon" && pState.stationUid) {
        const cMod = (onWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        const cSpec = cMod ? PARTS[cMod.partId] : null;
        const cs = onWk.cannonState[pState.stationUid];
        if (cSpec && cs) {
          const availRarities = getCannonAvailableRarities(cs);
          if (cs.priorityRarity && !availRarities[cs.priorityRarity]) cs.priorityRarity = null;
          const curShellRarity = cs.isAuto
            ? (cs.mag[0] || peekNextReserveShell(cs.reserve, cs.priorityRarity) || null)
            : (peekNextReserveShell(cs.reserve, cs.priorityRarity) || null);
          const reloadTotalMs = Math.round((cSpec.reloadSec || 2.0) * 1000);
          const reloadingMs = cs.isAuto
            ? (cs.reloadEndAt > now ? (cs.reloadEndAt - now) : 0)
            : ((cs.lastShotAt + reloadTotalMs) > now ? ((cs.lastShotAt + reloadTotalMs) - now) : 0);
          cannonHud = {
            modUid: pState.stationUid, name: cSpec.name, caliber: cs.caliber,
            isAuto: cs.isAuto, isBertha: Boolean(cs.isBertha),
            magCount: cs.mag.length, maxMag: cSpec.magSize || 15,
            reserveCount: countReserveShells(cs.reserve), maxReserve: ODNR_CONFIG.cannonMaxReserveAmmo,
            currentShellRarity: curShellRarity, priorityRarity: cs.priorityRarity,
            availableRarities: availRarities,
            availableSupply: getSupplyAmmoSummary(pState, onWk, cs.caliber),
            reloadingMs,
            reloadTotalMs
          };
        }
      }

      let containerView = null;
      if (pState.openContainer) {
        const oc = pState.openContainer;
        if (oc.kind === "crate") {
          const cr = w.crates.get(oc.id);
          if (cr && Math.hypot(pState.wx - cr.x, pState.wz - cr.z) <= 13) {
            containerView = { seq: oc.seq, kind: "crate", id: cr.id, title: "Loot Crate", maxSlots: 30, items: cr.items };
          } else {
            pState.openContainer = null;
          }
        } else if (oc.kind === "chest") {
          const tw = w.walkers.get(oc.walkerId);
          const items = (tw && !tw.destroyed) ? tw.chestInventories?.[oc.id] : null;
          const alive = tw && !tw.destroyed && (tw.moduleHps[oc.id] ?? 240) > 0;
          if (tw && items && alive && pState.onWalkerId === tw.id) {
            containerView = { seq: oc.seq, kind: "chest", id: oc.id, walkerId: tw.id, title: "Walker Loot Chest", maxSlots: ODNR_CONFIG.chestInvSlots, items };
          } else {
            pState.openContainer = null;
          }
        } else if (oc.kind === "supply_crate") {
          const sc = w.supplyCrates.get(oc.id);
          if (sc && Math.hypot(pState.wx - sc.x, pState.wz - sc.z) <= 9.5 && Math.abs(pState.wy - sc.y) <= 4.5) {
            containerView = { seq: oc.seq, kind: "supply_crate", id: sc.id, title: "Supply Crate (20 Slots)", maxSlots: ODNR_CONFIG.supplyCrateSlots, items: sc.items };
          } else {
            pState.openContainer = null;
          }
        }
      }

      const bedClaimPct = pState.bedClaim
        ? Math.min(100, Math.round(((now - pState.bedClaim.startedAt) / Math.max(500, pState.bedClaim.durationMs || 10000)) * 100))
        : 0;
      const bedClaimIsTeammate = Boolean(pState.bedClaim?.isTeammate);

      let supplyTransferHud = null;
      if (pState.supplyTransfer) {
        const st = pState.supplyTransfer;
        const tot = Math.max(1, (st.movedUnits || 0) + (st.remainingUnits ?? st.initialUnits ?? 1));
        const pct = Math.min(100, Math.round(((st.movedUnits || 0) / tot) * 100));
        supplyTransferHud = {
          dir: st.dir,
          filter: st.filter,
          movedUnits: st.movedUnits || 0,
          remainingUnits: st.remainingUnits ?? 0,
          pct
        };
      }

      let vaultTransferHud = null;
      if (pState.vaultTransfer) {
        const vt = pState.vaultTransfer;
        const tot = Math.max(1, (vt.movedCash || 0) + (vt.remainingCash ?? vt.initialCash ?? 1));
        const pct = Math.min(100, Math.round(((vt.movedCash || 0) / tot) * 100));
        vaultTransferHud = {
          movedCash: vt.movedCash || 0,
          remainingCash: vt.remainingCash ?? 0,
          pct
        };
      }

      const canRespawnLive = pState.dead ? Boolean(findValidRespawnBed(w, pState.nameLower, pState.homeWalkerId)) : false;

      sendJson(ms.ws, {
        type: "exp_frame",
        worldId: w.id,
        biomeId: w.biome.id,
        biomeName: w.biome.name,
        stormName: w.biome.stormName,
        mapPlayers,
        totalMapPlayers,
        squadTimerSec,
        stormActive,
        stormIntensity,
        transferring,
        transferFog,
        homeWalkerId: pState.homeWalkerId,
        myPosSeq: pState.posSeq || 1,
        walkers: visWalkers,
        ...(pushPropsNow ? { worldProps: visProps, supplyCrates: visSupply } : {}),
        vaultState: visVault,
        bots: visBots,
        npcs: visNpcs,
        players: visPlayers,
        myInv: pState.inventory,
        maxInvSlots: ODNR_CONFIG.playerInvSlots,
        matchXp: Math.round(pState.matchXp || 0),
        inExtractZone, allSquadInExtractZone, exitStatus, stranded,
        canRespawn: canRespawnLive,
        cannonHud, containerView, bedClaimPct, bedClaimIsTeammate, supplyTransferHud, vaultTransferHud,
        regenActive: pState.regenHpLeft > 0.5
      });
    }
  }

  let lastTickAt = Date.now();
  function serverTick() {
    try {
      const now = Date.now();
      const dt = Math.min(0.12, Math.max(0.015, (now - lastTickAt) / 1000));
      lastTickAt = now;
      cleanupEmptyWorlds();
      const totalMapPlayers = getTotalActiveMapPlayers();
      if (totalMapPlayers === 0) {
        if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
        return;
      }
      for (const w of Array.from(worlds.values())) {
        if (worlds.has(w.id)) tickSingleWorld(w, now, dt, totalMapPlayers);
      }
    } catch (err) {
      console.error("[ODNR] serverTick CRASH:", err);
    }
  }

  function ensureLoop() {
    if (!loopTimer) {
      lastTickAt = Date.now();
      loopTimer = setInterval(serverTick, TICK_MS);
    }
  }

  function consumeRepairScrap(pState, wk, scrapKey) {
    const itemId = SCRAPS[scrapKey]?.itemId || "scrap_metal";
    const pIdx = pState.inventory.findIndex((it) => it.itemId === itemId && it.qty > 0);
    if (pIdx >= 0) { removeSlotQty(pState.inventory, pIdx, 1); return true; }
    for (const [cid, slots] of Object.entries(wk.chestInventories || {})) {
      if ((wk.moduleHps[cid] ?? 240) <= 0) continue;
      const cIdx = slots.findIndex((it) => it.itemId === itemId && it.qty > 0);
      if (cIdx >= 0) { removeSlotQty(slots, cIdx, 1); return true; }
    }
    return false;
  }

  function loadAmmoIntoCannon(pState, wk, cs, targetItemId = null, maxToLoad = null) {
    let space = ODNR_CONFIG.cannonMaxReserveAmmo - countReserveShells(cs.reserve);
    if (maxToLoad !== null && Number.isFinite(maxToLoad)) space = Math.min(space, Math.max(0, Math.floor(maxToLoad)));
    if (space <= 0) return 0;
    let loaded = 0;

    const pullFromSlots = (slots) => {
      for (let i = slots.length - 1; i >= 0 && space > 0; i--) {
        const it = slots[i];
        if (targetItemId && it.itemId !== targetItemId) continue;
        const def = getItemDef(it.itemId);
        if (!def || def.kind !== "ammo" || def.caliber !== cs.caliber) continue;
        const take = Math.min(space, it.qty);
        removeSlotQty(slots, i, take);
        cs.reserve[def.rarity] = (cs.reserve[def.rarity] || 0) + take;
        space -= take;
        loaded += take;
      }
    };

    pullFromSlots(pState.inventory);
    if (space > 0 && wk) {
      for (const [cid, slots] of Object.entries(wk.chestInventories || {})) {
        if ((wk.moduleHps[cid] ?? 240) <= 0) continue;
        pullFromSlots(slots);
      }
    }
    return loaded;
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        if (oldS.worldId) {
          const ow = getWorldById(oldS.worldId);
          const ops = ow?.players.get(oldS.id);
          exitPlayerToHangar(oldS, "lose", ops ? { x: ops.wx, z: ops.wz } : null, true);
        }
        leaveParty(oldS); sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid, ws, acc, partyCode: null, worldId: null, walkerId: null,
      input: { up: false, down: false, left: false, right: false, strafeLeft: false, strafeRight: false, sprint: false, jump: false, allStop: false, holdingF: false, holdingR: false, holdingT: false, horn: false, localYaw: 0, weapon: "sniper", zoomMode: "none" }
    };
    ws._odnrId = sid;
    sessions.set(sid, session);
    getOrCreatePartyForSession(session);
    sendJson(ws, { type: "auth_ok", name: acc.name });
    sendProfileSync(session);
    sendPartySync(session);
    sendMarketSync(session);
  }

  // ==================== WEBSOCKET HANDLERS ====================
  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", seasonId, totalMapPlayers: getTotalActiveMapPlayers() });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      try {
        if (msg.type === "register") {
          const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
          if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Outlaw callsign must be at least 3 characters." }); return; }
          if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." }); return; }
          const key = name.toLowerCase();
          if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "Callsign already exists. Switch to Sign In." }); return; }
          const acc = { name, nameLower: key, passHash: hashPassword(key, password), paidLedger: [], permanentParts: {}, pendingStolenWalkers: [], lastWorldId: null, wasWiped: false, profile: createFreshProfile() };
          accounts.set(key, acc); markDirty(); saveAllToDb();
          spawnSession(ws, acc);
          return;
        }

        if (msg.type === "login") {
          const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
          const key = name.toLowerCase(), acc = accounts.get(key);
          if (!acc) { sendJson(ws, { type: "auth_error", message: "Callsign not found. Select New Outlaw to register." }); return; }
          if (acc.passHash !== hashPassword(key, password)) { sendJson(ws, { type: "auth_error", message: "Incorrect password." }); return; }
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._odnrId);
        if (!s) return;
        const p = s.acc.profile;

        if (msg.type === "join_party") {
          if (s.worldId) return;
          const code = String(msg.code || "").trim().toUpperCase();
          const targetParty = parties.get(code);
          if (!targetParty) { sendJson(ws, { type: "toast", text: "Squad code not found.", color: "#ef4444" }); return; }
          if (targetParty.members.size >= ODNR_CONFIG.maxSquadSize) { sendJson(ws, { type: "toast", text: "Squad full (max 4).", color: "#ef4444" }); return; }
          leaveParty(s); targetParty.members.add(s.id); s.partyCode = code;
          sendPartySync(s);
          syncPartyHangar(targetParty);
          sendJson(ws, { type: "toast", text: `Joined squad [${code}]!`, color: "#4ade80" });
          return;
        }

        if (msg.type === "new_party") {
          if (s.worldId) return;
          leaveParty(s); getOrCreatePartyForSession(s); sendPartySync(s); sendProfileSync(s);
          sendJson(ws, { type: "toast", text: "Created new solo/squad lobby.", color: "#38bdf8" });
          return;
        }

        // ==================== RESOLVE CAPTURED ENEMY WALKERS IN HANGAR ====================
        if (msg.type === "resolve_stolen_walkers") {
          if (s.worldId) return;
          const pending = Array.isArray(s.acc.pendingStolenWalkers) ? s.acc.pendingStolenWalkers : [];
          if (pending.length === 0) return;

          if (msg.discardAll) {
            s.acc.pendingStolenWalkers = [];
            markDirty();
            sendJson(ws, { type: "toast", text: "Kept your current Hangar fleet — captured Walker(s) discarded.", color: "#facc15" });
            syncPartyHangar(s);
            return;
          }

          const rawChoices = Array.isArray(msg.choices) ? msg.choices : [];
          const choiceMap = new Map();
          for (const ch of rawChoices) {
            if (ch && ch.id) choiceMap.set(String(ch.id), ch);
          }

          let plannedAdds = 0;
          const usedReplaceTargets = new Set();
          const actions = [];

          for (const sw of pending) {
            const ch = choiceMap.get(sw.id) || { action: "discard" };
            const act = String(ch.action || "discard");
            if (act === "add") {
              plannedAdds++;
              actions.push({ sw, act: "add", targetId: null });
            } else if (act === "replace") {
              const tid = String(ch.targetWalkerId || "");
              const exists = (p.walkers || []).some((w) => w.id === tid);
              if (!exists) {
                sendJson(ws, { type: "toast", text: "Invalid Hangar Walker chosen to replace!", color: "#ef4444" });
                return;
              }
              if (usedReplaceTargets.has(tid)) {
                sendJson(ws, { type: "toast", text: "Two captured Walkers cannot replace the same Hangar slot!", color: "#ef4444" });
                return;
              }
              usedReplaceTargets.add(tid);
              actions.push({ sw, act: "replace", targetId: tid });
            } else {
              actions.push({ sw, act: "discard", targetId: null });
            }
          }

          if ((p.walkers || []).length + plannedAdds > MAX_HANGAR_WALKERS) {
            sendJson(ws, {
              type: "toast",
              text: `Hangar max is ${MAX_HANGAR_WALKERS} Walkers! Choose "Replace" or "Discard" for extra captured Walkers.`,
              color: "#ef4444"
            });
            return;
          }

          let keptCount = 0;
          let lastNewId = null;

          for (const item of actions) {
            if (item.act === "discard") continue;
            const sw = item.sw;
            const newId = `hw_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;
            const newHw = {
              id: newId,
              blueprint: JSON.parse(JSON.stringify(sw.blueprint)),
              chestLoadout: [],
              rackCrates: 0,
              moduleHps: { ...(sw.moduleHps || {}) },
              destroyed: false
            };

            if (item.act === "replace") {
              const idx = p.walkers.findIndex((w) => w.id === item.targetId);
              if (idx >= 0) {
                const oldHw = p.walkers[idx];
                if (Array.isArray(oldHw.chestLoadout) && oldHw.chestLoadout.length > 0) {
                  commitItemsToAccount(s.acc, oldHw.chestLoadout);
                  oldHw.chestLoadout = [];
                }
                if ((oldHw.rackCrates || 0) > 0) {
                  commitItemsToAccount(s.acc, [{ itemId: "supply_crate", qty: oldHw.rackCrates }]);
                  oldHw.rackCrates = 0;
                }
                if (!oldHw.destroyed) {
                  for (const m of (oldHw.blueprint?.modules || [])) {
                    const spec = PARTS[m.partId];
                    if (!spec) continue;
                    const curHp = oldHw.moduleHps?.[m.uid] ?? spec.hp;
                    if (curHp < spec.hp) dismantleDamagedOrDestroyedModule(s.acc, m.partId, curHp, null);
                  }
                }
                const stolenParts = countBlueprintParts(newHw.blueprint);
                for (const [pid, qty] of Object.entries(stolenParts)) {
                  if (PARTS[pid]) p.partInventory[pid] = (p.partInventory[pid] || 0) + qty;
                }
                p.walkers[idx] = newHw;
                lastNewId = newId;
                keptCount++;
              }
            } else if (item.act === "add") {
              const stolenParts = countBlueprintParts(newHw.blueprint);
              for (const [pid, qty] of Object.entries(stolenParts)) {
                if (PARTS[pid]) p.partInventory[pid] = (p.partInventory[pid] || 0) + qty;
              }
              p.walkers.push(newHw);
              lastNewId = newId;
              keptCount++;
            }
          }

          ensurePermanentPartsFloor(s.acc);
          if (lastNewId) p.selectedWalkerId = lastNewId;
          s.acc.pendingStolenWalkers = [];
          markDirty();
          sendJson(ws, { type: "sfx", k: keptCount > 0 ? "craft" : "step" });
          sendJson(ws, {
            type: "toast",
            text: keptCount > 0
              ? `Added ${keptCount} captured Walker(s) to your Hangar fleet!`
              : "Kept your current Hangar fleet.",
            color: keptCount > 0 ? "#4ade80" : "#facc15"
          });
          syncPartyHangar(s);
          return;
        }

        // ==================== BLACK MARKET HANDLERS ====================
        if (msg.type === "market_get") {
          if (s.worldId) return;
          sendMarketSync(s);
          return;
        }

        if (msg.type === "market_list") {
          if (s.worldId) return;
          expireBlackMarketListings();
          const itemId = String(msg.itemId || "");
          const qty = Math.floor(Number(msg.qty) || 0);
          const price = Math.floor(Number(msg.price) || 0);
          const def = getItemDef(itemId);
          if (!def) { sendJson(ws, { type: "toast", text: "Invalid item.", color: "#ef4444" }); return; }
          if (itemId === "dirty_money") { sendJson(ws, { type: "toast", text: "Dirty Money is the Black Market currency itself!", color: "#f59e0b" }); return; }
          if (qty < 1 || qty > 9999) { sendJson(ws, { type: "toast", text: "Invalid quantity.", color: "#f59e0b" }); return; }
          if (price < 1 || price > 9999999) { sendJson(ws, { type: "toast", text: "Set a price between 1 and 9,999,999 Dirty Money.", color: "#f59e0b" }); return; }

          let permUnits = 0;
          if (def.kind === "part" && def.partId && PARTS[def.partId]) {
            const pid = def.partId;
            const ownedBefore = p.partInventory[pid] || 0;
            const freeInv = getFreePartInventory(p, null);
            const freeQty = freeInv[pid] || 0;
            if (freeQty < qty) {
              sendJson(ws, { type: "toast", text: `Only ${freeQty} unmounted ${def.name} available! Remove mounted parts in 3D Forge first.`, color: "#f87171" });
              return;
            }
            const curPerm = s.acc.permanentParts?.[pid] || 0;
            const nonPerm = Math.max(0, ownedBefore - curPerm);
            if (qty > nonPerm) {
              permUnits = qty - nonPerm;
              if (!s.acc.permanentParts) s.acc.permanentParts = {};
              s.acc.permanentParts[pid] = Math.max(0, curPerm - permUnits);
            }
            p.partInventory[pid] = Math.max(0, ownedBefore - qty);
            ensurePermanentPartsFloor(s.acc);
          } else {
            const have = p.hangarStash[itemId] || 0;
            if (have < qty) {
              sendJson(ws, { type: "toast", text: `Not enough ${def.name} in your Hangar Stash (have ${have}).`, color: "#f87171" });
              return;
            }
            p.hangarStash[itemId] = have - qty;
            if (p.hangarStash[itemId] <= 0) delete p.hangarStash[itemId];
          }

          const now = Date.now();
          const listing = {
            id: `bm_${now.toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
            sellerName: s.acc.name,
            sellerLower: s.acc.nameLower,
            itemId,
            qty,
            price,
            permUnits,
            listedAt: now,
            expiresAt: now + ODNR_CONFIG.marketListingMs
          };
          blackMarket.push(listing);
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: `Listed ${qty}x ${def.name} for ${price} Dirty Money (7 days)!`, color: "#d4dce6" });
          syncPartyHangar(s);
          broadcastMarketSync();
          return;
        }

        if (msg.type === "market_cancel") {
          if (s.worldId) return;
          expireBlackMarketListings();
          const lid = String(msg.listingId || "");
          const idx = blackMarket.findIndex((l) => l.id === lid);
          if (idx < 0) { sendJson(ws, { type: "toast", text: "Listing already sold or removed.", color: "#f59e0b" }); sendMarketSync(s); return; }
          const l = blackMarket[idx];
          if (l.sellerLower !== s.acc.nameLower) { sendJson(ws, { type: "toast", text: "You can only remove your own listings!", color: "#ef4444" }); return; }

          blackMarket.splice(idx, 1);
          returnMarketListingToSeller(l);
          markDirty();
          sendJson(ws, { type: "sfx", k: "step" });
          sendJson(ws, { type: "toast", text: `Removed ${l.qty}x ${ITEMS[l.itemId]?.name || l.itemId} — returned to your Hangar!`, color: "#4ade80" });
          syncPartyHangar(s);
          broadcastMarketSync();
          return;
        }

        if (msg.type === "market_buy") {
          if (s.worldId) return;
          expireBlackMarketListings();
          const lid = String(msg.listingId || "");
          const idx = blackMarket.findIndex((l) => l.id === lid);
          if (idx < 0) { sendJson(ws, { type: "toast", text: "Listing no longer available!", color: "#f59e0b" }); sendMarketSync(s); return; }
          const l = blackMarket[idx];
          if (l.sellerLower === s.acc.nameLower) { sendJson(ws, { type: "toast", text: "That's your own listing! Use Remove in My Listings.", color: "#f59e0b" }); return; }

          const buyerCash = p.hangarStash.dirty_money || 0;
          if (buyerCash < l.price) {
            sendJson(ws, { type: "toast", text: `Need ${l.price} Dirty Money (you have ${buyerCash}). Raid the Castle Vault!`, color: "#f87171" });
            return;
          }

          p.hangarStash.dirty_money = buyerCash - l.price;
          if (p.hangarStash.dirty_money <= 0) delete p.hangarStash.dirty_money;

          blackMarket.splice(idx, 1);
          commitItemsToAccount(s.acc, [{ itemId: l.itemId, qty: l.qty }]);

          const def = getItemDef(l.itemId);
          const sellerAcc = accounts.get(l.sellerLower);
          if (l.permUnits > 0 && def?.kind === "part" && def.partId) {
            if (!s.acc.permanentParts) s.acc.permanentParts = {};
            s.acc.permanentParts[def.partId] = (s.acc.permanentParts[def.partId] || 0) + l.permUnits;
            ensurePermanentPartsFloor(s.acc);
            if (sellerAcc) markPaidLedgerSold(sellerAcc, def.partId, l.permUnits);
          }

          if (sellerAcc) {
            sellerAcc.profile.hangarStash.dirty_money = (sellerAcc.profile.hangarStash.dirty_money || 0) + l.price;
            for (const ms of sessions.values()) {
              if (ms.acc.nameLower === l.sellerLower) {
                sendJson(ms.ws, { type: "sfx", k: "pass_claim" });
                sendJson(ms.ws, {
                  type: "toast",
                  text: `SOLD on Black Market! ${s.acc.name} bought ${l.qty}x ${def?.name || l.itemId} for +${l.price} Dirty Money!`,
                  color: "#4ade80"
                });
                if (!ms.worldId) sendProfileSync(ms);
              }
            }
          }

          markDirty();
          sendJson(ws, { type: "sfx", k: "loot" });
          sendJson(ws, {
            type: "toast",
            text: `Purchased ${l.qty}x ${def?.name || l.itemId} for ${l.price} Dirty Money!`,
            color: "#4ade80"
          });
          syncPartyHangar(s);
          broadcastMarketSync();
          return;
        }

        // ==================== OUTLAW PASS CLAIM HANDLERS ====================
        if (msg.type === "claim_pass_level") {
          if (s.worldId) return;
          const res = claimSinglePassLevel(s, msg.level);
          if (!res.ok) {
            sendJson(ws, { type: "toast", text: res.reason, color: "#f59e0b" });
            return;
          }
          sendJson(ws, { type: "sfx", k: "pass_claim" });
          sendJson(ws, {
            type: "toast",
            text: `Claimed Level ${res.def.level}: ${res.def.title}!`,
            color: RARITIES[res.def.rarity]?.color || "#facc15"
          });
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "claim_all_pass") {
          if (s.worldId) return;
          if (!p.outlawPass) p.outlawPass = { xp: 0, claimedLevels: [] };
          const prog = getOutlawPassProgress(p.outlawPass.xp);
          let claimedCount = 0;
          for (const def of OUTLAW_PASS.levels) {
            if (def.level <= prog.level && !p.outlawPass.claimedLevels.includes(def.level)) {
              const res = claimSinglePassLevel(s, def.level);
              if (res.ok) claimedCount++;
            }
          }
          if (claimedCount <= 0) {
            sendJson(ws, { type: "toast", text: "No unlocked Outlaw Pass rewards available to claim.", color: "#94a3b8" });
            return;
          }
          sendJson(ws, { type: "sfx", k: "pass_claim" });
          sendJson(ws, { type: "toast", text: `Claimed ${claimedCount} Outlaw Pass reward(s)!`, color: "#facc15" });
          syncPartyHangar(s);
          return;
        }

        // ==================== HANGAR 3-WALKER FLEET HANDLERS ====================
        if (msg.type === "select_walker") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can select a Walker!", color: "#f59e0b" });
            return;
          }
          const wid = String(msg.walkerId || "");
          const hw = (p.walkers || []).find((w) => w.id === wid);
          if (!hw) return;
          p.selectedWalkerId = hw.id;
          markDirty();
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "create_walker") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can create a Walker!", color: "#f59e0b" });
            return;
          }
          if ((p.walkers || []).length >= MAX_HANGAR_WALKERS) {
            sendJson(ws, { type: "toast", text: `Fleet full (max ${MAX_HANGAR_WALKERS} Walkers)! Delete one to free a slot.`, color: "#ef4444" });
            return;
          }
          const free = getFreePartInventory(p);
          const freeLeg = Object.values(PARTS).find((pt) => pt.slot === "legs" && (free[pt.id] || 0) >= 1);
          if (!freeLeg) {
            sendJson(ws, { type: "toast", text: "Need a spare set of Walker Legs to create another Walker! Craft or loot another chassis.", color: "#f87171" });
            return;
          }

          const modules = [];
          const starterPanelId = (free.panel_wood || 0) >= 1
            ? "panel_wood"
            : ((free.panel_iron || 0) >= 1 ? "panel_iron" : ((free.panel_tank || 0) >= 1 ? "panel_tank" : null));
          if (starterPanelId) {
            modules.push({ uid: `p_c_${Date.now().toString(36)}`, partId: starterPanelId, lx: 0, ly: 0, lz: 0, rotRad: 0 });
          }

          const newId = `hw_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
          const newHw = {
            id: newId,
            blueprint: {
              name: `Desert Walker #${(p.walkers || []).length + 1}`,
              legsId: freeLeg.id,
              modules
            },
            chestLoadout: [],
            rackCrates: 0,
            moduleHps: {},
            destroyed: false
          };
          if (!Array.isArray(p.walkers)) p.walkers = [];
          p.walkers.push(newHw);
          p.selectedWalkerId = newId;
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: `Created "${newHw.blueprint.name}"! Open 3D Forge to build it.`, color: "#4ade80" });
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "repair_walker") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can repair this Walker!", color: "#f59e0b" });
            return;
          }
          const wid = String(msg.walkerId || p.selectedWalkerId || "");
          const hw = (p.walkers || []).find((w) => w.id === wid);
          if (!hw || hw.destroyed) return;
          const rep = getWalkerRepairInfo(hw);
          if (rep.damagedCount === 0 && rep.destroyedCount === 0) {
            sendJson(ws, { type: "toast", text: `${hw.blueprint.name} is already at 100% HP!`, color: "#94a3b8" });
            return;
          }
          if (!hasScrapCost(p.hangarStash, rep.cost)) {
            sendJson(ws, { type: "toast", text: `Missing scrap to repair: ${formatMissingScraps(p.hangarStash, rep.cost)}`, color: "#f87171" });
            return;
          }
          spendScrapCost(p.hangarStash, rep.cost);
          hw.moduleHps = {};
          markDirty();
          sendJson(ws, { type: "sfx", k: "repair" });
          sendJson(ws, { type: "toast", text: `${hw.blueprint.name} fully repaired to 100% HP!`, color: "#4ade80" });
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "rebuild_walker") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can rebuild this Walker!", color: "#f59e0b" });
            return;
          }
          const wid = String(msg.walkerId || p.selectedWalkerId || "");
          const hw = (p.walkers || []).find((w) => w.id === wid);
          if (!hw || !hw.destroyed) return;
          const missing = getRebuildMissingParts(p, hw);
          if (missing.length > 0) {
            const preview = missing.slice(0, 3).join(", ") + (missing.length > 3 ? ` (+${missing.length - 3} more)` : "");
            sendJson(ws, { type: "toast", text: `Cannot rebuild — missing spare parts: ${preview}`, color: "#f87171" });
            return;
          }
          hw.destroyed = false;
          hw.moduleHps = {};
          hw.chestLoadout = [];
          hw.rackCrates = 0;
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: `${hw.blueprint.name} REBUILT and ready for deployment!`, color: "#4ade80" });
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "delete_walker") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can delete this Walker!", color: "#f59e0b" });
            return;
          }
          const wid = String(msg.walkerId || p.selectedWalkerId || "");
          const idx = (p.walkers || []).findIndex((w) => w.id === wid);
          if (idx < 0) return;
          const hw = p.walkers[idx];
          const wName = hw.blueprint?.name || "Walker";

          if (Array.isArray(hw.chestLoadout) && hw.chestLoadout.length > 0) {
            commitItemsToAccount(s.acc, hw.chestLoadout);
            hw.chestLoadout = [];
          }
          if ((hw.rackCrates || 0) > 0) {
            commitItemsToAccount(s.acc, [{ itemId: "supply_crate", qty: hw.rackCrates }]);
            hw.rackCrates = 0;
          }

          const refundBucket = {};
          if (!hw.destroyed) {
            for (const m of (hw.blueprint?.modules || [])) {
              const spec = PARTS[m.partId];
              if (!spec) continue;
              const curHp = hw.moduleHps?.[m.uid] ?? spec.hp;
              if (curHp < spec.hp) {
                dismantleDamagedOrDestroyedModule(s.acc, m.partId, curHp, refundBucket);
              }
            }
          }

          ensurePermanentPartsFloor(s.acc);
          p.walkers.splice(idx, 1);
          if (p.selectedWalkerId === wid) {
            p.selectedWalkerId = p.walkers[0]?.id || null;
          }
          markDirty();

          const refundParts = Object.entries(refundBucket).map(([k, q]) => `+${q} ${SCRAPS[k]?.name || k}`);
          const note = hw.destroyed
            ? `Deleted destroyed wreck "${wName}". Fleet slot freed (permanent items kept in inventory)!`
            : (refundParts.length > 0
              ? `Deleted "${wName}". Intact & permanent parts returned; damaged parts refunded: ${refundParts.join(", ")}.`
              : `Deleted "${wName}". All intact & permanent parts + chest/rack items returned to your Hangar!`);
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: note, color: "#facc15" });
          syncPartyHangar(s);
          return;
        }

        // ==================== HANGAR SUPPLY RACK CRATE LOAD / UNLOAD ====================
        if (msg.type === "hangar_rack_crate") {
          if (s.worldId) return;
          const dir = String(msg.dir || "");
          const leaderS = getPartyLeaderSession(s);
          const selHw = getSelectedHangarWalker(leaderS.acc.profile);
          if (!selHw || selHw.destroyed) {
            sendJson(ws, { type: "toast", text: "Selected Walker is destroyed or unavailable!", color: "#f59e0b" });
            return;
          }
          const rackCount = (selHw.blueprint?.modules || []).filter((m) => PARTS[m.partId]?.category === "rack").length;
          const maxRackCrates = rackCount * ODNR_CONFIG.rackMaxCrates;
          selHw.rackCrates = Math.max(0, Math.floor(Number(selHw.rackCrates) || 0));

          if (dir === "load") {
            if (maxRackCrates <= 0) {
              sendJson(ws, { type: "toast", text: "Install a Metal Supply Rack in 3D Forge to bring Supply Crates!", color: "#f59e0b" });
              return;
            }
            if (selHw.rackCrates >= maxRackCrates) {
              sendJson(ws, { type: "toast", text: `Supply Racks full (${selHw.rackCrates}/${maxRackCrates})!`, color: "#f59e0b" });
              return;
            }
            const have = p.hangarStash.supply_crate || 0;
            if (have <= 0) {
              sendJson(ws, { type: "toast", text: "No Supply Crates in your Hangar Stash! Find them in Villages & the Castle.", color: "#f59e0b" });
              return;
            }
            p.hangarStash.supply_crate = have - 1;
            if (p.hangarStash.supply_crate <= 0) delete p.hangarStash.supply_crate;
            selHw.rackCrates += 1;
            markDirty();
            sendJson(ws, { type: "sfx", k: "step" });
            syncPartyHangar(s);
            return;
          }
          if (dir === "unload") {
            if (selHw.rackCrates <= 0) return;
            selHw.rackCrates -= 1;
            p.hangarStash.supply_crate = (p.hangarStash.supply_crate || 0) + 1;
            markDirty();
            sendJson(ws, { type: "sfx", k: "step" });
            syncPartyHangar(s);
            return;
          }
          return;
        }

        // ==================== HANGAR SHARED CHEST & PRIVATE STASH/BAG ====================
        if (msg.type === "hangar_transfer") {
          if (s.worldId) return;
          const from = String(msg.from || ""), to = String(msg.to || "");
          const itemId = String(msg.itemId || ""), slotIdx = parseInt(msg.slotIdx, 10);
          const qtyReq = Math.max(1, parseInt(msg.qty, 10) || 1);

          if (itemId === "supply_crate" && (to === "player" || to === "chest")) {
            sendJson(ws, { type: "toast", text: "Supply Crates must be loaded into a Metal Supply Rack (not backpack/chest)!", color: "#f59e0b" });
            return;
          }

          const leaderS = getPartyLeaderSession(s);
          const selHw = getSelectedHangarWalker(leaderS.acc.profile);
          const chestOpen = Boolean(selHw && !selHw.destroyed);
          const chestCount = chestOpen
            ? (selHw.blueprint?.modules || []).filter((m) => PARTS[m.partId]?.category === "cargo").length
            : 0;
          const maxChestSlots = chestCount * ODNR_CONFIG.chestInvSlots;
          if (selHw && !Array.isArray(selHw.chestLoadout)) selHw.chestLoadout = [];

          if (from === "stash" && to === "player") {
            const have = p.hangarStash[itemId] || 0;
            if (have <= 0 || !ITEMS[itemId]) return;
            const move = Math.min(have, qtyReq);
            const leftover = addItemToSlots(p.playerLoadout, itemId, move, ODNR_CONFIG.playerInvSlots);
            const moved = move - leftover;
            if (moved <= 0) {
              sendJson(ws, { type: "toast", text: "Your backpack is full (10 slots)!", color: "#f59e0b" });
              return;
            }
            p.hangarStash[itemId] -= moved;
            if (p.hangarStash[itemId] <= 0) delete p.hangarStash[itemId];
            markDirty(); sendProfileSync(s);
            return;
          }

          if (from === "stash" && to === "chest") {
            if (!chestOpen || maxChestSlots <= 0) {
              sendJson(ws, { type: "toast", text: "Selected Walker has no active Loot Chests (or is destroyed)!", color: "#f59e0b" });
              return;
            }
            const have = p.hangarStash[itemId] || 0;
            if (have <= 0 || !ITEMS[itemId]) return;
            const move = Math.min(have, qtyReq);
            const leftover = addItemToSlots(selHw.chestLoadout, itemId, move, maxChestSlots);
            const moved = move - leftover;
            if (moved <= 0) {
              sendJson(ws, { type: "toast", text: `Walker chests full (${maxChestSlots} slots)!`, color: "#f59e0b" });
              return;
            }
            p.hangarStash[itemId] -= moved;
            if (p.hangarStash[itemId] <= 0) delete p.hangarStash[itemId];
            markDirty(); syncPartyHangar(s);
            return;
          }

          if (from === "player" && to === "stash") {
            if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= p.playerLoadout.length) return;
            const id = p.playerLoadout[slotIdx].itemId;
            const moved = removeSlotQty(p.playerLoadout, slotIdx, qtyReq);
            if (moved > 0) {
              p.hangarStash[id] = (p.hangarStash[id] || 0) + moved;
              markDirty(); sendProfileSync(s);
            }
            return;
          }

          if (from === "player" && to === "chest") {
            if (!chestOpen || maxChestSlots <= 0) {
              sendJson(ws, { type: "toast", text: "Selected Walker has no active Loot Chests!", color: "#f59e0b" });
              return;
            }
            if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= p.playerLoadout.length) return;
            const id = p.playerLoadout[slotIdx].itemId;
            const avail = Math.min(qtyReq, p.playerLoadout[slotIdx].qty);
            const leftover = addItemToSlots(selHw.chestLoadout, id, avail, maxChestSlots);
            const moved = avail - leftover;
            if (moved <= 0) {
              sendJson(ws, { type: "toast", text: `Walker chests full (${maxChestSlots} slots)!`, color: "#f59e0b" });
              return;
            }
            removeSlotQty(p.playerLoadout, slotIdx, moved);
            markDirty(); syncPartyHangar(s);
            return;
          }

          if (from === "chest" && (to === "stash" || to === "player")) {
            if (!chestOpen) return;
            if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= selHw.chestLoadout.length) return;
            const id = selHw.chestLoadout[slotIdx].itemId;
            const avail = Math.min(qtyReq, selHw.chestLoadout[slotIdx].qty);
            if (to === "stash") {
              const moved = removeSlotQty(selHw.chestLoadout, slotIdx, avail);
              if (moved > 0) {
                p.hangarStash[id] = (p.hangarStash[id] || 0) + moved;
                markDirty(); syncPartyHangar(s);
              }
            } else {
              const leftover = addItemToSlots(p.playerLoadout, id, avail, ODNR_CONFIG.playerInvSlots);
              const moved = avail - leftover;
              if (moved <= 0) {
                sendJson(ws, { type: "toast", text: "Your backpack is full (10 slots)!", color: "#f59e0b" });
                return;
              }
              removeSlotQty(selHw.chestLoadout, slotIdx, moved);
              markDirty(); syncPartyHangar(s);
            }
            return;
          }
          return;
        }

        if (msg.type === "hangar_split") {
          if (s.worldId) return;
          const target = String(msg.target || ""), slotIdx = parseInt(msg.slotIdx, 10), qtyReq = parseInt(msg.qty, 10);
          if (target === "player") {
            const res = splitSlotInArray(p.playerLoadout, slotIdx, qtyReq, ODNR_CONFIG.playerInvSlots);
            if (!res.ok) { sendJson(ws, { type: "toast", text: res.reason, color: "#f59e0b" }); return; }
            markDirty(); sendProfileSync(s);
            return;
          }
          if (target === "chest") {
            const leaderS = getPartyLeaderSession(s);
            const selHw = getSelectedHangarWalker(leaderS.acc.profile);
            if (!selHw || selHw.destroyed) return;
            const chestCount = (selHw.blueprint?.modules || []).filter((m) => PARTS[m.partId]?.category === "cargo").length;
            const maxChestSlots = chestCount * ODNR_CONFIG.chestInvSlots;
            const res = splitSlotInArray(selHw.chestLoadout, slotIdx, qtyReq, maxChestSlots);
            if (!res.ok) { sendJson(ws, { type: "toast", text: res.reason, color: "#f59e0b" }); return; }
            markDirty(); syncPartyHangar(s);
            return;
          }
          return;
        }

        if (msg.type === "craft_part") {
          const partId = String(msg.partId || "");
          const spec = PARTS[partId];
          if (!spec) return;
          if (spec.lootOnly || !spec.craft || !isRarityCraftable(spec.rarity)) {
            sendJson(ws, { type: "toast", text: `${spec.name} cannot be crafted — unlock via Outlaw Pass or World Loot!`, color: "#f59e0b" }); return;
          }
          if (!hasScrapCost(p.hangarStash, spec.craft)) {
            sendJson(ws, { type: "toast", text: `Missing scrap: ${formatMissingScraps(p.hangarStash, spec.craft)}`, color: "#f87171" }); return;
          }
          spendScrapCost(p.hangarStash, spec.craft);
          const addQty = spec.craftQty || 1;
          p.partInventory[partId] = (p.partInventory[partId] || 0) + addQty;
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: `Crafted +${addQty} ${spec.name} (Stock: ${p.partInventory[partId]})`, color: "#4ade80" });
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "craft_ammo") {
          const itemId = String(msg.itemId || "");
          const def = ITEMS[itemId];
          if (!def || def.kind !== "ammo") return;
          if (def.lootOnly || !def.craft || !isRarityCraftable(def.rarity)) {
            sendJson(ws, { type: "toast", text: `${def.name} is LOOT ONLY — cannot be crafted!`, color: "#f59e0b" }); return;
          }
          if (!hasScrapCost(p.hangarStash, def.craft)) {
            sendJson(ws, { type: "toast", text: `Missing scrap: ${formatMissingScraps(p.hangarStash, def.craft)}`, color: "#f87171" }); return;
          }
          spendScrapCost(p.hangarStash, def.craft);
          const addQty = def.craftQty || 8;
          p.hangarStash[itemId] = (p.hangarStash[itemId] || 0) + addQty;
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: `Crafted +${addQty} ${def.name} into Hangar Stash!`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "save_blueprint") {
          if (s.worldId) return;
          if (getPartyLeaderSession(s).id !== s.id) {
            sendJson(ws, { type: "toast", text: "Only the squad leader can edit & save the Walker!", color: "#f59e0b" });
            return;
          }
          const wid = String(msg.walkerId || p.selectedWalkerId || "");
          const hw = (p.walkers || []).find((w) => w.id === wid) || getSelectedHangarWalker(p);
          if (!hw) return;
          if (hw.destroyed) {
            sendJson(ws, { type: "toast", text: "Cannot edit a destroyed Walker! Rebuild or Delete it first.", color: "#ef4444" });
            return;
          }

          const { returned, returnedCrates, refundBucket } = applyBlueprintEditToHangarWalker(s, hw, msg.blueprint);
          markDirty();
          sendJson(ws, { type: "sfx", k: "craft" });
          sendJson(ws, { type: "toast", text: "Walker blueprint saved!", color: "#facc15" });
          if (returned > 0) {
            sendJson(ws, { type: "toast", text: `${returned} chest stack(s) exceeded capacity and returned safely to your Hangar Stash!`, color: "#38bdf8" });
          }
          if (returnedCrates > 0) {
            sendJson(ws, { type: "toast", text: `${returnedCrates} Supply Crate(s) returned to your Hangar Stash (Rack removed).`, color: "#4ade80" });
          }
          const refEntries = Object.entries(refundBucket);
          if (refEntries.length > 0) {
            const txt = refEntries.map(([k, q]) => `+${q} ${SCRAPS[k]?.name || k}`).join(", ");
            sendJson(ws, { type: "toast", text: `Removed damaged parts refunded: ${txt}`, color: "#4ade80" });
          }
          syncPartyHangar(s);
          return;
        }

        if (msg.type === "deploy_expedition") {
          deployPartyToWorld(s, msg.blueprint || null);
          return;
        }

        // ==================== IN-EXPEDITION HANDLERS ====================
        const w = getWorldById(s.worldId);
        if (!w) return;
        const pState = w.players.get(s.id);
        if (!pState) return;
        const homeWkRaw = w.walkers.get(pState.homeWalkerId);
        const homeWk = (homeWkRaw && !homeWkRaw.destroyed) ? homeWkRaw : null;
        const curWkRaw = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
        const curWk = (curWkRaw && !curWkRaw.destroyed) ? curWkRaw : null;

        if (msg.type === "respawn_bed") {
          if (!pState.dead) return;
          const bedInfo = findValidRespawnBed(w, s.acc.nameLower, pState.homeWalkerId);
          if (!bedInfo) { sendJson(ws, { type: "toast", text: "Your bed is destroyed or claimed! Wait for a repair or return to Hangar.", color: "#ef4444" }); return; }
          const safePt = findSafeDeckPoint(bedInfo.walker, bedInfo.bedUid);
          pState.dead = false; pState.hp = 100; pState.regenHpLeft = 0; pState.carryingPartId = null;
          pState.carryingSupplyCrate = null; clearPlayerSupplyTransfer(w, pState); pState.vaultTransfer = null;
          pState.onWalkerId = bedInfo.walker.id;
          pState.lx = safePt.lx; pState.ly = safePt.ly; pState.lz = safePt.lz;
          syncPlayerWorldPosOnWalker(pState, bedInfo.walker);
          pState.vy = 0; pState.grounded = true;
          pState.fallPeakY = bedInfo.walker.y + ODNR_CONFIG.deckHeight + safePt.ly;
          pState.posSeq = (pState.posSeq || 1) + 1;
          pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
          sendJson(ws, { type: "respawn_ok" });
          sendJson(ws, { type: "toast", text: "Respawned at your Walker bed!", color: "#4ade80" });
          return;
        }

        if (msg.type === "death_hangar") {
          if (!pState.dead) return;
          exitPlayerToHangar(s, "lose", null, false);
          return;
        }

        if (pState.dead) return;

        if (msg.type === "exp_input") {
          s.input = {
            up: Boolean(msg.up), down: Boolean(msg.down), left: Boolean(msg.left), right: Boolean(msg.right),
            strafeLeft: Boolean(msg.strafeLeft), strafeRight: Boolean(msg.strafeRight),
            sprint: Boolean(msg.sprint), jump: Boolean(msg.jump),
            allStop: Boolean(msg.allStop), holdingF: Boolean(msg.holdingF),
            holdingR: Boolean(msg.holdingR), holdingT: Boolean(msg.holdingT),
            horn: Boolean(msg.horn),
            localYaw: typeof msg.localYaw === "number" && Number.isFinite(msg.localYaw) ? msg.localYaw : 0,
            weapon: String(msg.weapon || "sniper"),
            zoomMode: String(msg.zoomMode || "none")
          };
          if (msg.pos) applyClientPlayerPose(w, pState, msg.pos, Date.now());
          return;
        }

        const carryingAny = Boolean(pState.carryingPartId || pState.carryingSupplyCrate);

        // ==================== CASTLE VAULT HEIST (HOLD [F]) ====================
        if (msg.type === "start_vault_transfer") {
          if (carryingAny || pState.stationType) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying before raiding the Vault.", color: "#f59e0b" });
            return;
          }
          const vault = w.vault;
          if (!vault) return;
          if (Math.hypot(pState.wx - vault.x, pState.wz - vault.z) > 8.6 || Math.abs(pState.wy - vault.y) > 4.2) {
            sendJson(ws, { type: "toast", text: "Move closer to the Castle Vault!", color: "#f59e0b" });
            return;
          }
          vault.checked = true;
          if (vault.cash <= 0) {
            sendJson(ws, { type: "sfx", k: "bump" });
            sendJson(ws, { type: "toast", text: "The Castle Vault is empty! No Dirty Money here this run.", color: "#94a3b8" });
            return;
          }
          const space = calcDirtyMoneyInvSpace(pState.inventory, ODNR_CONFIG.playerInvSlots);
          if (space <= 0) {
            sendJson(ws, { type: "toast", text: "Backpack full (10/10)! Free a slot to steal Dirty Money (stacks of 50).", color: "#f59e0b" });
            return;
          }
          const now = Date.now();
          s.input.holdingF = true;
          const avail = Math.min(vault.cash, space);
          pState.vaultTransfer = {
            startedAt: now,
            nextStepAt: now + 90,
            initialCash: avail,
            remainingCash: avail,
            movedCash: 0
          };
          return;
        }

        if (msg.type === "stop_vault_transfer") {
          pState.vaultTransfer = null;
          return;
        }

        // ==================== HEAVY PROP (BERTHA-X) & SUPPLY CRATE PICKUP [G] / DROP [X] / RACK [F] ====================
        if (msg.type === "pickup_world_prop") {
          if (pState.stationType) {
            sendJson(ws, { type: "toast", text: "Leave your station first!", color: "#f59e0b" }); return;
          }
          if (carryingAny) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying first.", color: "#f59e0b" }); return;
          }
          const propId = String(msg.propId || "");
          const prop = w.worldProps.get(propId);
          if (!prop) return;
          const dist = Math.hypot(pState.wx - prop.x, pState.wz - prop.z);
          const vDist = Math.abs(pState.wy - prop.y);
          if (dist > 7.5 || vDist > 4.2) {
            sendJson(ws, { type: "toast", text: "Move closer to lift it!", color: "#f59e0b" }); return;
          }
          w.worldProps.delete(propId);
          w._propsDirty = true;
          pState.carryingPartId = prop.partId;
          pState.openContainer = null;
          pState.bedClaim = null;
          pState.vaultTransfer = null;
          const pName = PARTS[prop.partId]?.name || "Chromium Weapon";
          sendJson(ws, { type: "sfx", k: "heavy_pickup" });
          sendJson(ws, {
            type: "toast",
            text: `Lifted ${pName} [CHROMIUM]! Carry it aboard your Walker & press [X] to set it down (or hold during Extraction).`,
            color: "#d4dce6"
          });
          return;
        }

        if (msg.type === "pickup_supply_crate") {
          if (pState.stationType) {
            sendJson(ws, { type: "toast", text: "Leave your station first!", color: "#f59e0b" }); return;
          }
          if (carryingAny) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying first.", color: "#f59e0b" }); return;
          }
          const scId = String(msg.crateId || "");
          const sc = w.supplyCrates.get(scId);
          if (!sc) return;
          if (Math.hypot(pState.wx - sc.x, pState.wz - sc.z) > 7.8 || Math.abs(pState.wy - sc.y) > 4.2) {
            sendJson(ws, { type: "toast", text: "Move closer to pick up that Supply Crate!", color: "#f59e0b" }); return;
          }
          w.supplyCrates.delete(scId);
          w._propsDirty = true;
          for (const otherP of w.players.values()) {
            if (otherP.openContainer?.kind === "supply_crate" && otherP.openContainer.id === scId) {
              otherP.openContainer = null;
            }
          }
          pState.carryingSupplyCrate = { id: sc.id, items: sc.items || [] };
          pState.openContainer = null;
          pState.bedClaim = null;
          clearPlayerSupplyTransfer(w, pState);
          pState.vaultTransfer = null;
          sendJson(ws, { type: "sfx", k: "step" });
          sendJson(ws, {
            type: "toast",
            text: `Picked up Supply Crate (${pState.carryingSupplyCrate.items.length}/20 slots)! [C] Filter • Hold [R] Loot • Hold [T] Unload • [F] Rack • [X] Drop.`,
            color: "#4ade80"
          });
          return;
        }

        if (msg.type === "place_supply_crate_rack") {
          if (!pState.carryingSupplyCrate || !curWk) return;
          const modUid = String(msg.modUid || "");
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === modUid);
          const spec = mod ? PARTS[mod.partId] : null;
          if (!spec || spec.category !== "rack") return;
          if ((curWk.moduleHps[modUid] ?? spec.hp) <= 0) {
            sendJson(ws, { type: "toast", text: "That Supply Rack is destroyed (0 HP)! Repair it first.", color: "#ef4444" }); return;
          }
          const mp = getModulePos(mod);
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.8 || Math.abs(pState.ly - mp.ly) > 2.6) {
            sendJson(ws, { type: "toast", text: "Move closer to the Metal Supply Rack!", color: "#f59e0b" }); return;
          }
          const slotIdx = findFreeRackSlot(w, curWk.id, modUid);
          if (slotIdx < 0) {
            sendJson(ws, { type: "toast", text: "This Metal Supply Rack is full (4/4 crates)! Drop on deck with [X] instead.", color: "#f59e0b" }); return;
          }
          const scData = pState.carryingSupplyCrate;
          pState.carryingSupplyCrate = null;
          clearPlayerSupplyTransfer(w, pState);

          const pose = computeRackSlotLocalPose(mod, slotIdx);
          const c = Math.cos(curWk.yaw), sn = Math.sin(curWk.yaw);
          const scId = scData.id || `sc_${w.supplyCrateSeq++}`;
          w.supplyCrates.set(scId, {
            id: scId,
            x: curWk.x + pose.lx * c + pose.lz * sn,
            y: curWk.y + ODNR_CONFIG.deckHeight + pose.ly,
            z: curWk.z - pose.lx * sn + pose.lz * c,
            rotY: wrapAngle(curWk.yaw + pose.localRotY),
            onWalkerId: curWk.id,
            lx: pose.lx, ly: pose.ly, lz: pose.lz,
            localRotY: pose.localRotY,
            onRackUid: modUid,
            rackSlotIdx: slotIdx,
            items: Array.isArray(scData.items) ? scData.items : []
          });
          w._propsDirty = true;
          sendJson(ws, { type: "sfx", k: "step" });
          sendJson(ws, { type: "toast", text: `Placed Supply Crate on Rack (${slotIdx + 1}/4)!`, color: "#4ade80" });
          return;
        }

        if (msg.type === "set_supply_filter") {
          const f = String(msg.filter || "all");
          if (!SUPPLY_FILTERS[f]) return;
          pState.supplyFilter = f;
          clearPlayerSupplyTransfer(w, pState);
          sendJson(ws, { type: "sfx", k: "step" });
          return;
        }

        if (msg.type === "start_supply_transfer") {
          if (!pState.carryingSupplyCrate || pState.stationType) return;
          const dir = msg.dir === "push" ? "push" : "pull";
          const targetKind = String(msg.targetKind || "");
          const targetId = String(msg.targetId || "");
          const targetWalkerId = String(msg.targetWalkerId || "");
          const filter = SUPPLY_FILTERS[msg.filter] ? String(msg.filter) : (pState.supplyFilter || "all");
          pState.supplyFilter = filter;

          const tgt = resolveSupplyTransferTarget(w, pState, targetKind, targetId, targetWalkerId);
          if (!tgt) {
            sendJson(ws, { type: "toast", text: "Move closer and aim at a Loot Crate, Chest, or Supply Crate!", color: "#f59e0b" });
            return;
          }
          const srcSlots = dir === "pull" ? tgt.slots : pState.carryingSupplyCrate.items;
          const dstSlots = dir === "pull" ? pState.carryingSupplyCrate.items : tgt.slots;
          const dstMax   = dir === "pull" ? ODNR_CONFIG.supplyCrateSlots : tgt.maxSlots;

          const availUnits = estimateTransferableUnits(srcSlots, dstSlots, dstMax, filter);
          if (availUnits <= 0) {
            const fName = SUPPLY_FILTERS[filter]?.name || "All";
            sendJson(ws, {
              type: "toast",
              text: dir === "pull"
                ? `Nothing to loot for [${fName}] (or your Supply Crate is full 20/20)!`
                : `Nothing to unload for [${fName}] (or ${tgt.label} is full)!`,
              color: "#f59e0b"
            });
            return;
          }

          const now = Date.now();
          if (dir === "pull") s.input.holdingR = true;
          else s.input.holdingT = true;

          clearPlayerSupplyTransfer(w, pState);
          pState.supplyTransfer = {
            dir,
            targetKind,
            targetId,
            targetWalkerId,
            filter,
            startedAt: now,
            initialUnits: availUnits,
            remainingUnits: availUnits,
            movedUnits: 0,
            rrIdx: 0,
            dirtySc: false,
            nextStepAt: now + 90
          };
          return;
        }

        if (msg.type === "stop_supply_transfer") {
          clearPlayerSupplyTransfer(w, pState);
          return;
        }

        if (msg.type === "drop_carried_item") {
          if (pState.carryingPartId) {
            const pName = PARTS[pState.carryingPartId]?.name || "Chromium Weapon";
            const dropped = dropPlayerCarriedProp(w, pState, false);
            if (dropped) {
              sendJson(ws, { type: "sfx", k: "heavy_drop" });
              const where = dropped.onWalkerId ? "on the Walker deck" : "on the ground";
              sendJson(ws, { type: "toast", text: `Set down ${pName} ${where}.`, color: "#d4dce6" });
            }
            return;
          }
          if (pState.carryingSupplyCrate) {
            const dropped = dropPlayerCarriedSupplyCrate(w, pState, false);
            if (dropped) {
              sendJson(ws, { type: "sfx", k: "step" });
              const where = dropped.onWalkerId ? "on the Walker deck" : "on the ground";
              sendJson(ws, { type: "toast", text: `Set down Supply Crate ${where} (${dropped.items.length}/20 slots).`, color: "#4ade80" });
            }
            return;
          }
          return;
        }

        if (msg.type === "return_to_walker") {
          if (pState.onWalkerId) return;
          const bedInfo = findValidRespawnBed(w, s.acc.nameLower, pState.homeWalkerId);
          const destWk = homeWk || (bedInfo ? bedInfo.walker : null);
          if (!destWk) return;
          if (Math.hypot(pState.wx - destWk.x, pState.wz - destWk.z) < ODNR_CONFIG.strandedReturnDist) return;
          if (pState.carryingPartId) dropPlayerCarriedProp(w, pState, true);
          if (pState.carryingSupplyCrate) dropPlayerCarriedSupplyCrate(w, pState, true);
          if (pState.inventory.length > 0) {
            spawnDroppedLootCrate(w, pState.wx, pState.wz, pState.inventory, "player_wreck");
            pState.inventory = [];
          }
          const spawnWk = bedInfo ? bedInfo.walker : destWk;
          const safePt = findSafeDeckPoint(spawnWk, bedInfo ? bedInfo.bedUid : null);
          pState.onWalkerId = spawnWk.id;
          pState.lx = safePt.lx; pState.ly = safePt.ly; pState.lz = safePt.lz;
          syncPlayerWorldPosOnWalker(pState, spawnWk);
          pState.vy = 0; pState.grounded = true;
          pState.openContainer = null;
          clearPlayerSupplyTransfer(w, pState);
          pState.vaultTransfer = null;
          pState.fallPeakY = spawnWk.y + ODNR_CONFIG.deckHeight + safePt.ly;
          pState.posSeq = (pState.posSeq || 1) + 1;
          pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
          sendJson(ws, { type: "teleported_walker" });
          sendJson(ws, { type: "toast", text: "Returned aboard your Walker! Carried loot dropped on the ground.", color: "#f59e0b" });
          return;
        }

        if (msg.type === "use_item") {
          if (carryingAny) { sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying first.", color: "#f59e0b" }); return; }
          const idx = parseInt(msg.slotIdx, 10);
          if (!Number.isInteger(idx) || idx < 0 || idx >= pState.inventory.length) return;
          const def = getItemDef(pState.inventory[idx].itemId);
          if (!def) return;
          if (def.kind === "medkit") {
            if (pState.hp >= 100) { sendJson(ws, { type: "toast", text: "Already at full health!", color: "#94a3b8" }); return; }
            removeSlotQty(pState.inventory, idx, 1);
            pState.hp = Math.min(100, pState.hp + def.instantHeal);
            sendJson(ws, { type: "sfx", k: "loot" });
            sendJson(ws, { type: "toast", text: `Used ${def.name}: +${def.instantHeal} HP!`, color: "#4ade80" });
          } else if (def.kind === "food") {
            removeSlotQty(pState.inventory, idx, 1);
            pState.regenHpLeft = def.regenTotal;
            pState.regenRate = def.regenTotal / Math.max(1, def.regenSec);
            sendJson(ws, { type: "sfx", k: "loot" });
            sendJson(ws, { type: "toast", text: `Ate ${def.name}: regenerating +${def.regenTotal} HP over ${def.regenSec}s!`, color: "#4ade80" });
          }
          return;
        }

        if (msg.type === "drop_item") {
          const idx = parseInt(msg.slotIdx, 10), qtyReq = Math.max(1, parseInt(msg.qty, 10) || 1);
          if (!Number.isInteger(idx) || idx < 0 || idx >= pState.inventory.length) return;
          const itemId = pState.inventory[idx].itemId;
          const droppedQty = removeSlotQty(pState.inventory, idx, qtyReq);
          if (droppedQty > 0) {
            spawnDroppedLootCrate(w, pState.wx, pState.wz, [{ itemId, qty: droppedQty }], "dropped");
            sendJson(ws, { type: "sfx", k: "step" });
          }
          return;
        }

        if (msg.type === "split_item") {
          const target = String(msg.target || "player"), slotIdx = parseInt(msg.slotIdx, 10), qtyReq = parseInt(msg.qty, 10);
          if (target === "player") {
            const res = splitSlotInArray(pState.inventory, slotIdx, qtyReq, ODNR_CONFIG.playerInvSlots);
            if (!res.ok) sendJson(ws, { type: "toast", text: res.reason, color: "#f59e0b" });
            else sendJson(ws, { type: "sfx", k: "step" });
            return;
          }
          if (target === "container" && pState.openContainer) {
            let arr = null, maxS = 30;
            if (pState.openContainer.kind === "crate") {
              const cr = w.crates.get(pState.openContainer.id);
              if (cr) arr = cr.items;
            } else if (pState.openContainer.kind === "supply_crate") {
              const sc = w.supplyCrates.get(pState.openContainer.id);
              if (sc) { arr = sc.items; maxS = ODNR_CONFIG.supplyCrateSlots; }
            } else {
              const tw = w.walkers.get(pState.openContainer.walkerId);
              if (tw && !tw.destroyed && tw.chestInventories?.[pState.openContainer.id]) {
                arr = tw.chestInventories[pState.openContainer.id];
                maxS = ODNR_CONFIG.chestInvSlots;
              }
            }
            if (!arr) return;
            const res = splitSlotInArray(arr, slotIdx, qtyReq, maxS);
            if (!res.ok) sendJson(ws, { type: "toast", text: res.reason, color: "#f59e0b" });
            else sendJson(ws, { type: "sfx", k: "step" });
          }
          return;
        }

        if (msg.type === "open_container") {
          if (carryingAny) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying before opening containers.", color: "#f59e0b" });
            return;
          }
          const kind = String(msg.kind || ""), id = String(msg.id || "");
          if (kind === "crate") {
            const cr = w.crates.get(id);
            if (!cr || Math.hypot(pState.wx - cr.x, pState.wz - cr.z) > 12.0) { sendJson(ws, { type: "toast", text: "Walk closer to open that crate!", color: "#f59e0b" }); return; }
            pState.containerSeq++;
            pState.openContainer = { kind: "crate", id, seq: pState.containerSeq };
            sendJson(ws, { type: "container_opened", seq: pState.containerSeq });
          } else if (kind === "supply_crate") {
            const sc = w.supplyCrates.get(id);
            if (!sc || Math.hypot(pState.wx - sc.x, pState.wz - sc.z) > 9.0 || Math.abs(pState.wy - sc.y) > 4.2) {
              sendJson(ws, { type: "toast", text: "Walk closer to open that Supply Crate!", color: "#f59e0b" }); return;
            }
            pState.containerSeq++;
            pState.openContainer = { kind: "supply_crate", id, seq: pState.containerSeq };
            sendJson(ws, { type: "container_opened", seq: pState.containerSeq });
          } else if (kind === "chest") {
            const wkId = String(msg.walkerId || pState.onWalkerId || "");
            const tw = w.walkers.get(wkId);
            if (!tw || tw.destroyed || !tw.chestInventories[id] || pState.onWalkerId !== tw.id) return;
            if ((tw.moduleHps[id] ?? 240) <= 0) { sendJson(ws, { type: "toast", text: "That chest is destroyed (0 HP)! Repair it first.", color: "#ef4444" }); return; }
            pState.containerSeq++;
            pState.openContainer = { kind: "chest", id, walkerId: tw.id, seq: pState.containerSeq };
            sendJson(ws, { type: "container_opened", seq: pState.containerSeq });
          }
          return;
        }

        if (msg.type === "close_container") { pState.openContainer = null; return; }

        if (msg.type === "container_transfer") {
          if (!pState.openContainer || carryingAny) return;
          const dir = String(msg.dir || ""), slotIdx = parseInt(msg.slotIdx, 10), qtyReq = Math.max(1, parseInt(msg.qty, 10) || 1);
          let containerArr = null, containerMax = 30, crateObj = null, isSupplyObj = false;
          if (pState.openContainer.kind === "crate") {
            crateObj = w.crates.get(pState.openContainer.id);
            if (!crateObj) { pState.openContainer = null; return; }
            containerArr = crateObj.items;
          } else if (pState.openContainer.kind === "supply_crate") {
            const sc = w.supplyCrates.get(pState.openContainer.id);
            if (!sc) { pState.openContainer = null; return; }
            containerArr = sc.items;
            containerMax = ODNR_CONFIG.supplyCrateSlots;
            isSupplyObj = true;
          } else {
            const tw = w.walkers.get(pState.openContainer.walkerId);
            if (!tw || tw.destroyed || !tw.chestInventories[pState.openContainer.id]) { pState.openContainer = null; return; }
            containerArr = tw.chestInventories[pState.openContainer.id];
            containerMax = ODNR_CONFIG.chestInvSlots;
          }

          if (dir === "take") {
            if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= containerArr.length) return;
            const id = containerArr[slotIdx].itemId, avail = Math.min(qtyReq, containerArr[slotIdx].qty);
            const leftover = addItemToSlots(pState.inventory, id, avail, ODNR_CONFIG.playerInvSlots);
            const moved = avail - leftover;
            if (moved <= 0) { sendJson(ws, { type: "toast", text: "Your backpack is full (10 slots max)!", color: "#f59e0b" }); return; }
            removeSlotQty(containerArr, slotIdx, moved);
            sendJson(ws, { type: "sfx", k: "loot" });
            if (crateObj) syncCrateState(w, crateObj);
            if (isSupplyObj) w._propsDirty = true;
          } else if (dir === "store") {
            if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= pState.inventory.length) return;
            const id = pState.inventory[slotIdx].itemId, avail = Math.min(qtyReq, pState.inventory[slotIdx].qty);
            if (pState.openContainer.kind === "supply_crate" && id === "part_cannon_bertha_chromium") {
              sendJson(ws, { type: "toast", text: "Bertha-X cannot be stored inside a Supply Crate!", color: "#f59e0b" });
              return;
            }
            const leftover = addItemToSlots(containerArr, id, avail, containerMax);
            const moved = avail - leftover;
            if (moved <= 0) { sendJson(ws, { type: "toast", text: "Container is full!", color: "#f59e0b" }); return; }
            removeSlotQty(pState.inventory, slotIdx, moved);
            sendJson(ws, { type: "sfx", k: "step" });
            if (crateObj) syncCrateState(w, crateObj);
            if (isSupplyObj) w._propsDirty = true;
          }
          return;
        }

        if (msg.type === "start_bed_claim") {
          if (!curWk || carryingAny) return;
          const modUid = String(msg.modUid || "");
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === modUid);
          if (!mod || PARTS[mod.partId]?.category !== "bed") return;
          if ((curWk.moduleHps[modUid] ?? PARTS[mod.partId].hp) <= 0) {
            sendJson(ws, { type: "toast", text: "That bed is destroyed (0 HP)! Repair it first.", color: "#ef4444" });
            return;
          }
          if (isBedOwnedBy(curWk, modUid, pState.nameLower)) {
            sendJson(ws, { type: "toast", text: "You already own this respawn bed.", color: "#4ade80" });
            return;
          }
          const owners = getBedOwnerList(curWk, modUid);
          const isTeammateBed = Boolean(curWk.bedSquadId?.[modUid] === pState.homeWalkerId && owners.length > 0);
          const durationMs = isTeammateBed
            ? Math.round(ODNR_CONFIG.bedClaimHoldSec * 500)
            : Math.round(ODNR_CONFIG.bedClaimHoldSec * 1000);
          s.input.holdingF = true;
          pState.bedClaim = {
            walkerId: curWk.id,
            modUid,
            startedAt: Date.now(),
            durationMs,
            isTeammate: isTeammateBed
          };
          return;
        }

        if (msg.type === "toggle_door") {
          if (!curWk) return;
          const modUid = String(msg.modUid || "");
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === modUid);
          const spec = mod ? PARTS[mod.partId] : null;
          if (!spec || spec.category !== "door") return;
          if ((curWk.moduleHps[modUid] ?? spec.hp) <= 0) return;
          const mp = getModulePos(mod);
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.2 || Math.abs(pState.ly - mp.ly) > 2.4) return;
          const hasAccess = curWk.crewIds.has(s.id) || pState.homeWalkerId === curWk.id || isWalkerClaimedBySquad(curWk, pState.homeWalkerId);
          if ((spec.material === "metal" || spec.material === "tank") && !hasAccess) {
            sendJson(ws, { type: "sfx", k: "bump" });
            sendJson(ws, { type: "toast", text: "Locked! Claim a bed on this Walker or belong to its squad to open armored doors.", color: "#ef4444" });
            return;
          }
          curWk.doorStates[modUid] = !curWk.doorStates[modUid];
          for (const cid of curWk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "sfx", k: "door" }); }
          if (!curWk.crewIds.has(s.id)) sendJson(ws, { type: "sfx", k: "door" });
          return;
        }

        if (msg.type === "repair_module") {
          if (!curWk) return;
          if (carryingAny) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying before repairing.", color: "#f59e0b" }); return;
          }
          const now = Date.now();
          if (now - pState.lastFireAt < 380) return;
          const modUid = String(msg.modUid || "");
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === modUid);
          const spec = mod ? PARTS[mod.partId] : null;
          if (!spec) return;
          const mp = getModulePos(mod);
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 7.8 || Math.abs(pState.ly - mp.ly) > 3.6) {
            sendJson(ws, { type: "toast", text: "Walk closer to repair that part!", color: "#f59e0b" }); return;
          }
          const curHp = curWk.moduleHps[modUid] ?? spec.hp;
          if (curHp >= spec.hp) { sendJson(ws, { type: "toast", text: `${spec.name} is already at 100% HP.`, color: "#94a3b8" }); return; }
          const matKey = spec.repairMat || "metal";
          if (!consumeRepairScrap(pState, curWk, matKey)) {
            sendJson(ws, { type: "toast", text: `Need 1 ${SCRAPS[matKey]?.name || matKey} in backpack or Walker chest to repair!`, color: "#f87171" }); return;
          }
          pState.lastFireAt = now;
          const nextHp = Math.min(spec.hp, curHp + 35);
          curWk.moduleHps[modUid] = nextHp;
          sendJson(ws, { type: "sfx", k: "repair" });
          sendJson(ws, { type: "toast", text: `Repaired ${spec.name} (-1 ${SCRAPS[matKey]?.name}): ${nextHp}/${spec.hp} HP`, color: "#4ade80" });

          // Auto-restore respawn option for dead bed owners as soon as their bed is repaired above 0 HP!
          if (spec.category === "bed" && curHp <= 0 && nextHp > 0) {
            syncDeadPlayersRespawnStatus(w);
            const owners = getBedOwnerList(curWk, modUid);
            for (const oLower of owners) {
              for (const ps of w.players.values()) {
                if (ps.dead && ps.nameLower === oLower) {
                  const oms = sessions.get(ps.id);
                  if (oms) sendJson(oms.ws, { type: "toast", text: "Your respawn bed was repaired! You can Respawn now!", color: "#4ade80" });
                }
              }
            }
          }
          return;
        }

        if (msg.type === "use_ladder") {
          const targetWkId = String(msg.walkerId || pState.onWalkerId || pState.homeWalkerId || "");
          const tw = w.walkers.get(targetWkId);
          if (!tw || tw.destroyed) return;
          const modUid = String(msg.modUid || "");
          const mod = (tw.blueprint.modules || []).find((m) => m.uid === modUid);
          const spec = mod ? PARTS[mod.partId] : null;
          if (!spec || spec.category !== "ladder" || (tw.moduleHps[modUid] ?? spec.hp) <= 0) return;
          const mp = getModulePos(mod);

          if (spec.ladderType === "interior") {
            if (pState.onWalkerId !== tw.id || Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 5.5) return;
            const upY = mp.ly + ODNR_CONFIG.storyHeight;
            pState.ly = Math.abs(pState.ly - mp.ly) < 1.5 ? upY : mp.ly;
            syncPlayerWorldPosOnWalker(pState, tw);
            pState.vy = 0; pState.grounded = true;
            pState.posSeq = (pState.posSeq || 1) + 1;
            pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
            sendJson(ws, { type: "sfx", k: "ladder" });
            return;
          }

          const c = Math.cos(tw.yaw), sn = Math.sin(tw.yaw);
          const ladWx = tw.x + mp.lx * c + mp.lz * sn, ladWz = tw.z - mp.lx * sn + mp.lz * c;

          if (pState.onWalkerId === tw.id) {
            if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.5) return;
            releasePlayerStation(tw, pState);
            pState.onWalkerId = null;
            const outDirX = Math.cos(tw.yaw) * (mp.lx >= 0 ? 1 : -1), outDirZ = -Math.sin(tw.yaw) * (mp.lx >= 0 ? 1 : -1);
            pState.wx = ladWx + outDirX * 2.2; pState.wz = ladWz + outDirZ * 2.2;
            pState.wy = getDesertHeight(pState.wx, pState.wz, w.seed);
            pState.vy = 0; pState.grounded = true; pState.fallPeakY = pState.wy;
            pState.posSeq = (pState.posSeq || 1) + 1;
            pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
            sendJson(ws, { type: "sfx", k: "ladder" });
          } else if (!pState.onWalkerId) {
            if (Math.hypot(pState.wx - ladWx, pState.wz - ladWz) > 11.5) return;
            pState.onWalkerId = tw.id;
            pState.lx = mp.lx * 0.78; pState.ly = 0; pState.lz = mp.lz;
            syncPlayerWorldPosOnWalker(pState, tw);
            pState.vy = 0; pState.grounded = true; pState.fallPeakY = tw.y + ODNR_CONFIG.deckHeight;
            pState.posSeq = (pState.posSeq || 1) + 1;
            pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
            sendJson(ws, { type: "sfx", k: "ladder" });
          }
          return;
        }

        if (msg.type === "toggle_station") {
          if (!curWk) return;
          if (pState.stationUid) {
            const prev = pState.stationType;
            releasePlayerStation(curWk, pState);
            syncPlayerWorldPosOnWalker(pState, curWk);
            pState.posSeq = (pState.posSeq || 1) + 1;
            pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
            sendJson(ws, { type: "sfx", k: "helm" });
            if (prev === "helm") sendJson(ws, { type: "toast", text: "Stepped off Helm — throttle, turn & strafe remain locked!", color: "#facc15" });
            return;
          }
          if (carryingAny) {
            sendJson(ws, { type: "toast", text: "Hands full! Press [X] to drop what you are carrying before taking Helm or Cannon.", color: "#f59e0b" });
            return;
          }
          const modUid = String(msg.modUid || "");
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === modUid);
          const spec = mod ? PARTS[mod.partId] : null;
          if (!spec || (spec.category !== "helm" && spec.category !== "cannon")) return;
          if ((curWk.moduleHps[modUid] ?? spec.hp) <= 0) { sendJson(ws, { type: "toast", text: `${spec.name} is destroyed (0 HP)! Repair it with Wrench [3]!`, color: "#ef4444" }); return; }
          const mp = getModulePos(mod);
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.8 || Math.abs(pState.ly - mp.ly) > 2.2) return;
          const occ = curWk.stationUsers.get(modUid);
          if (occ && occ !== s.id) { sendJson(ws, { type: "toast", text: "Station already occupied!", color: "#f59e0b" }); return; }

          curWk.stationUsers.set(modUid, s.id);
          pState.stationUid = modUid; pState.stationType = spec.category;
          const rot = getModuleRotRad(mod);
          const standBack = spec.cannonType === "bertha" ? 1.50 : (spec.category === "cannon" ? 1.38 : 1.05);
          pState.lx = mp.lx + Math.sin(rot) * standBack; pState.ly = mp.ly; pState.lz = mp.lz + Math.cos(rot) * standBack;
          pState.yaw = rot;
          pState.posSeq = (pState.posSeq || 1) + 1;
          pState.airStartAt = 0; pState.airHoverMs = 0; pState.acDistWin = 0; pState.acTimeWin = 0;
          syncPlayerWorldPosOnWalker(pState, curWk);
          sendJson(ws, { type: "sfx", k: "helm" });
          return;
        }

        if (msg.type === "set_cannon_priority") {
          if (!curWk || pState.stationType !== "cannon" || !pState.stationUid) return;
          const cs = curWk.cannonState[pState.stationUid];
          if (!cs) return;
          const rarity = String(msg.rarity || "");
          const avail = getCannonAvailableRarities(cs);
          if (!RARITIES[rarity] || !avail[rarity]) { sendJson(ws, { type: "toast", text: "This cannon does not have shells of that rarity!", color: "#f59e0b" }); return; }
          cs.priorityRarity = rarity;
          if (cs.isAuto) {
            if (cs.mag.includes(rarity)) {
              prioritizeAutocannonMag(cs);
            } else if ((cs.reserve[rarity] || 0) > 0) {
              while (cs.mag.length > 0) { const oldR = cs.mag.pop(); cs.reserve[oldR] = (cs.reserve[oldR] || 0) + 1; }
              const cMod = (curWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
              cs.reloadEndAt = Date.now() + Math.round((PARTS[cMod?.partId]?.reloadSec || 2.0) * 1000);
              sendJson(ws, { type: "sfx", k: "reload" });
            }
          }
          sendJson(ws, { type: "sfx", k: "helm" });
          sendJson(ws, { type: "toast", text: `Ammo priority set to ${RARITIES[rarity].name} (${RARITIES[rarity].ammoDmgMult.toFixed(2)}x DMG)!`, color: RARITIES[rarity].color });
          return;
        }

        if (msg.type === "load_cannon_ammo") {
          if (!curWk) return;
          const modUid = String(msg.modUid || pState.stationUid || "");
          const cs = curWk.cannonState[modUid];
          if (!cs) return;
          const targetItemId = msg.itemId ? String(msg.itemId) : null;
          const maxToLoad = msg.qty !== undefined && msg.qty !== null ? parseInt(msg.qty, 10) : null;
          const loaded = loadAmmoIntoCannon(pState, curWk, cs, targetItemId, maxToLoad);
          if (loaded > 0) {
            sendJson(ws, { type: "sfx", k: "reload" });
            sendJson(ws, { type: "toast", text: `Loaded +${loaded} ${cs.caliber.toUpperCase()} shells into cannon reserve (${countReserveShells(cs.reserve)}/50)!`, color: "#4ade80" });
          } else {
            sendJson(ws, { type: "toast", text: `No matching ${cs.caliber.toUpperCase()} caliber ammo available (or reserve is full 50/50).`, color: "#f59e0b" });
          }
          return;
        }

        if (msg.type === "reload_cannon") {
          if (!curWk || pState.stationType !== "cannon" || !pState.stationUid) return;
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
          const spec = mod ? PARTS[mod.partId] : null;
          const cs = curWk.cannonState[pState.stationUid];
          if (!spec || !cs) return;
          if (countReserveShells(cs.reserve) === 0) loadAmmoIntoCannon(pState, curWk, cs);
          if (!cs.isAuto) return;
          const now = Date.now();
          if (cs.reloadEndAt > now || cs.mag.length >= (spec.magSize || 15)) return;
          if (countReserveShells(cs.reserve) <= 0) { sendJson(ws, { type: "toast", text: "Out of Autocannon shells! Supply reserve ammo first.", color: "#f87171" }); return; }
          cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
          sendJson(ws, { type: "sfx", k: "reload" });
          return;
        }

        if (msg.type === "fire_cannon") {
          if (!curWk || pState.stationType !== "cannon") return;
          const mod = (curWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
          const spec = mod ? PARTS[mod.partId] : null;
          const cs = curWk.cannonState[pState.stationUid];
          if (!spec || !cs) return;
          if ((curWk.moduleHps[mod.uid] ?? spec.hp) <= 0) { sendJson(ws, { type: "toast", text: "Cannon is destroyed (0 HP)! Repair it first.", color: "#ef4444" }); return; }
          const st = computeWalkerStats(curWk.blueprint, curWk.moduleHps);
          if (st.aliveGenCount <= 0 || st.powerOut < st.powerUse) { sendJson(ws, { type: "toast", text: "Generator offline! Repair Generator to fire.", color: "#ef4444" }); return; }

          const now = Date.now();
          const isBertha = Boolean(cs.isBertha);
          let shellRarity = null;
          if (cs.isAuto) {
            if (cs.reloadEndAt > now) return;
            if (now - cs.lastShotAt < Math.round((spec.fireIntervalSec || 0.40) * 1000)) return;
            if (cs.mag.length <= 0) {
              if (countReserveShells(cs.reserve) <= 0) { sendJson(ws, { type: "toast", text: "Empty! Press [V] to supply shells.", color: "#f87171" }); return; }
              cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
              sendJson(ws, { type: "sfx", k: "reload" });
              return;
            }
            cs.lastShotAt = now;
            prioritizeAutocannonMag(cs);
            shellRarity = cs.mag.shift();
            if (cs.mag.length <= 0 && countReserveShells(cs.reserve) > 0) {
              cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
              sendJson(ws, { type: "sfx", k: "reload" });
            }
          } else {
            const reloadMs = Math.round((spec.reloadSec || 2.2) * 1000);
            if (now - cs.lastShotAt < reloadMs) return;
            shellRarity = popNextReserveShell(cs.reserve, cs.priorityRarity);
            if (!shellRarity) {
              sendJson(ws, {
                type: "toast",
                text: isBertha ? "No 420mm Bertha-X Chromium shells loaded! Press [V] to supply." : "No Heavy shells in cannon reserve! Press [V] to supply ammo.",
                color: "#f87171"
              });
              return;
            }
            cs.lastShotAt = now;
            pState.lastFireAt = now;
          }

          const baseRot = getModuleRotRad(mod);
          const reqLocalYaw = Number(msg.localYaw) || baseRot;
          const clampedLocalYaw = baseRot + clampCannonRelativeYaw(reqLocalYaw - baseRot);
          let worldAimYaw = wrapAngle(curWk.yaw + clampedLocalYaw);
          let aimPitch = Math.max(-0.35, Math.min(isBertha ? 0.92 : 0.68, Number(msg.aimPitch) || 0));

          if (isBertha && spec.spreadRad) {
            worldAimYaw = wrapAngle(worldAimYaw + (Math.random() - 0.5) * 2 * spec.spreadRad);
            aimPitch = Math.max(-0.35, Math.min(1.05, aimPitch + (Math.random() - 0.5) * 1.45 * spec.spreadRad));
          }

          const mp = getModulePos(mod);
          const c = Math.cos(curWk.yaw), sn = Math.sin(curWk.yaw);
          const wx = curWk.x + mp.lx * c + mp.lz * sn;
          const wz = curWk.z - mp.lx * sn + mp.lz * c;
          const wy = curWk.y + ODNR_CONFIG.deckHeight + mp.ly + 1.38;

          const speed = spec.projSpeed || (isBertha ? 120 : cs.isAuto ? 245 : 155);
          const maxAge = isBertha ? 8.5 : Math.min(5.5, (spec.range || 260) / Math.max(80, speed) + 0.6);
          const gravity = spec.gravity || (isBertha ? 48 : cs.isAuto ? 17 : 25);
          const dmgMult = isBertha ? 1.0 : (RARITIES[shellRarity]?.ammoDmgMult || 1.0);
          const finalDmg = Math.round((spec.damage || 16) * dmgMult);
          const cp = Math.cos(aimPitch), sp = Math.sin(aimPitch);

          w.projectiles.push({
            x: wx, y: wy, z: wz,
            vx: -Math.sin(worldAimYaw) * cp * speed, vy: sp * speed, vz: -Math.cos(worldAimYaw) * cp * speed,
            gravity, damage: finalDmg, age: 0, maxAge,
            isBot: false, isAuto: cs.isAuto, isBertha, shellRarity,
            shooterWalkerId: curWk.id, shooterModUid: mod.uid, shooterSessionId: s.id
          });

          broadcastToWorldNear(w, wx, wz, 840, {
            type: "cannon_fired", wx, wy, wz, aimYaw: worldAimYaw, aimPitch, speed, gravity,
            isBot: false, isAuto: cs.isAuto, isBertha, shellRarity
          });
          return;
        }

        // ANTI-CHEAT: Server-Authoritative 3D Gun Raycast (Zero Magic Bullet / Wallbang)
        if (msg.type === "fire_gun") {
          if (carryingAny || pState.stationType) return;
          if (pState.weapon !== "sniper" && pState.weapon !== "pistol") return;
          const now = Date.now();
          const isSniper = pState.weapon === "sniper";
          if (now - pState.lastFireAt < (isSniper ? 950 : 320)) return;
          pState.lastFireAt = now;

          if (msg.pos) applyClientPlayerPose(w, pState, msg.pos, now);
          const curAfterWk = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;
          if (curAfterWk && !curAfterWk.destroyed) syncPlayerWorldPosOnWalker(pState, curAfterWk);

          const aimYaw = Number(msg.aimYaw);
          const aimPitch = Math.max(-1.45, Math.min(1.45, Number(msg.aimPitch) || 0));
          if (!Number.isFinite(aimYaw)) return;

          emitSfx3D(w, isSniper ? "snaiper" : "pistol", pState.wx, pState.wy + 1.65, pState.wz);

          const range = isSniper ? 460 : 120;
          const dmg = isSniper ? 48 : 20;
          const hit = findAuthoritativeGunHit(w, pState, pState.wx, pState.wy + 2.05, pState.wz, aimYaw, aimPitch, range);
          if (!hit) return;

          if (hit.kind === "bot") {
            damageBot(w, hit.id, dmg, s);
          } else if (hit.kind === "npc") {
            damageNpc(w, hit.id, dmg, s);
          } else if (hit.kind === "player") {
            const targetP = w.players.get(hit.id);
            if (targetP && !targetP.dead && targetP.id !== pState.id && targetP.homeWalkerId !== pState.homeWalkerId) {
              targetP.hp = Math.max(0, targetP.hp - dmg);
              const tms = sessions.get(targetP.id);
              if (tms) sendJson(tms.ws, { type: "toast", text: `Hit by ${pState.name} (-${dmg} HP)!`, color: "#ef4444" });
              if (targetP.hp <= 0) killPlayer(w, targetP, `Eliminated by ${pState.name}!`, s);
            }
          }
          return;
        }

        // ==================== EXTRACTION (WITH STOLEN WALKERS), EMERGENCY RETURN & CANCEL ====================
        if (msg.type === "start_extract") {
          const squadId = pState.homeWalkerId;
          if (!squadId) return;
          if (w.squadExitTimers.has(squadId)) {
            sendJson(ws, { type: "toast", text: "An exit countdown is already active — cancel it first!", color: "#f59e0b" });
            return;
          }
          const chk = checkSquadInExtractionCircle(w, squadId, null);
          if (!chk.ok || !chk.extract) {
            sendJson(ws, { type: "toast", text: chk.reason || "Your Walker is not inside the green Extraction Circle!", color: "#f59e0b" });
            return;
          }
          const now = Date.now();
          if (homeWk) homeWk.transferState = null;
          w.squadExitTimers.set(squadId, {
            mode: "extract",
            extractId: chk.extract.id,
            startedAt: now,
            durationSec: ODNR_CONFIG.extractDurationSec,
            endsAt: now + ODNR_CONFIG.extractDurationSec * 1000,
            graceEndsAt: 0,
            graceReason: ""
          });
          sendJson(ws, { type: "sfx", k: "extract" });
          const stolenCnt = chk.stolenWalkers.length;
          const extraNote = stolenCnt > 0
            ? (chk.homeWk
              ? ` Original + ${stolenCnt} stolen Walker(s) in circle!`
              : ` Extracting ${stolenCnt} stolen Walker(s) — original Walker NOT in circle (will be lost)!`)
            : "";
          for (const sp of getSquadPlayersInWorld(w, squadId)) {
            const ms = sessions.get(sp.id);
            if (ms) {
              sendJson(ms.ws, {
                type: "toast",
                text: `EXTRACTION STARTED (2:00)!${extraNote} Keep Walker & squad inside the green circle (+10% Pass XP)!`,
                color: "#4ade80"
              });
            }
          }
          return;
        }

        if (msg.type === "start_emergency_retreat") {
          const squadId = pState.homeWalkerId;
          if (!squadId) return;
          if (w.squadExitTimers.has(squadId)) {
            sendJson(ws, { type: "toast", text: "An exit countdown is already active — cancel it first!", color: "#f59e0b" });
            return;
          }
          const retWk = homeWk || (curWk && isWalkerClaimedBySquad(curWk, squadId) ? curWk : null);
          if (!retWk) {
            sendJson(ws, { type: "toast", text: "No intact Walker available for Emergency Return!", color: "#ef4444" });
            return;
          }
          const moving = Math.hypot(retWk.vFwd, retWk.vStrafe) > 0.75 || Math.abs(retWk.throttle) > 0.08 || Math.abs(retWk.helmStrafe) > 0.08 || Math.abs(retWk.helmTurn) > 0.08;
          if (moving) { sendJson(ws, { type: "toast", text: "Stop Walker completely at Helm [X] first!", color: "#ef4444" }); return; }
          const now = Date.now();
          if (homeWk) homeWk.transferState = null;
          w.squadExitTimers.set(squadId, {
            mode: "retreat",
            retreatWalkerId: retWk.id,
            startedAt: now,
            durationSec: ODNR_CONFIG.retreatDurationSec,
            endsAt: now + ODNR_CONFIG.retreatDurationSec * 1000,
            graceEndsAt: 0,
            graceReason: ""
          });
          sendJson(ws, { type: "sfx", k: "helm" });
          for (const sp of getSquadPlayersInWorld(w, squadId)) {
            const ms = sessions.get(sp.id);
            if (ms) sendJson(ms.ws, { type: "toast", text: "Emergency Return started (1:00). 50% of loot saved (-40% Outlaw Pass XP)!", color: "#f59e0b" });
          }
          return;
        }

        if (msg.type === "cancel_exit") {
          const squadId = pState.homeWalkerId;
          const timer = squadId ? w.squadExitTimers.get(squadId) : null;
          if (!timer) return;
          const wasExtract = timer.mode === "extract";
          w.squadExitTimers.delete(squadId);
          sendJson(ws, { type: "sfx", k: "helm" });
          for (const sp of getSquadPlayersInWorld(w, squadId)) {
            const ms = sessions.get(sp.id);
            if (ms) {
              sendJson(ms.ws, {
                type: "toast",
                text: wasExtract ? `${s.acc.name} cancelled Extraction.` : `${s.acc.name} cancelled Emergency Return.`,
                color: "#facc15"
              });
            }
          }
          return;
        }
      } catch (err) {
        console.error(`[ODNR] ws message CRASH (${msg?.type}):`, err);
        sendJson(ws, { type: "toast", text: `Server error (${msg?.type}): ${err?.message || err}`, color: "#ef4444" });
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._odnrId);
      if (s) {
        if (s.worldId) {
          const w = getWorldById(s.worldId);
          const ps = w?.players.get(s.id);
          exitPlayerToHangar(s, "lose", ps ? { x: ps.wx, z: ps.wz } : null, true);
        }
        leaveParty(s); sessions.delete(ws._odnrId); markDirty();
        broadcastGlobalPopulation();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  setInterval(async () => {
    const now = Date.now();
    cleanupEmptyWorlds();
    if (expireBlackMarketListings(now)) broadcastMarketSync();
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false; ws.ping();
    }
    if ((now - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(now);
    if (saveDirty) await saveAllToDb();
  }, 15000);
}
