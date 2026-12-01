// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// Full Player & Shot OBB Collision on Walker • Interactive Doors [F]
// OTO Melara Autocannons (15 Mag, 2s Reload, Fast Shells) • 30-Min Worlds
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  ODNR_CONFIG,
  PARTS,
  RARITIES,
  SCRAP_ORDER,
  createStarterBlueprint,
  createStarterPartInventory,
  computeWalkerStats,
  countBlueprintParts,
  getModulePos,
  getModuleRotRad,
  testModuleCollision,
  isPlayerBlockedByModules,
  clampCannonRelativeYaw,
  getWalkerFootprint,
  isPointOnWalkableSurface,
  getDesertHeight,
  generateProceduralDesertWorld
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "ODNR_SEASON_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 11.5;
const SPRINT_SPEED = 18.0;
const SEASON_MS = 30 * 24 * 60 * 60 * 1000;

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js"
]);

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

function emptyScraps() {
  const s = {};
  for (const k of SCRAP_ORDER) s[k] = 0;
  return s;
}

function createFreshProfile() {
  return {
    credits: 250,
    scraps: { metal: 65, wood: 55, plastic: 22, brass: 24, cores: 4 },
    partInventory: createStarterPartInventory(),
    blueprint: createStarterBlueprint(),
    stats: { expeditions: 0, extracted: 0, botsDestroyed: 0 }
  };
}

function ensureInventoryCoversBlueprint(inv, blueprint, legacyUnlocked = []) {
  const clean = { ...createStarterPartInventory(), ...(inv || {}) };
  for (const pid of (legacyUnlocked || [])) {
    if (PARTS[pid] && (clean[pid] || 0) < 1) clean[pid] = 1;
  }
  const used = countBlueprintParts(blueprint);
  for (const [pid, qty] of Object.entries(used)) {
    if (PARTS[pid] && (clean[pid] || 0) < qty) clean[pid] = qty;
  }
  return clean;
}

function reapplyPaidLedger(acc) {
  if (!acc || !Array.isArray(acc.paidLedger)) return;
  const p = acc.profile;
  for (const item of acc.paidLedger) {
    if (!item || !item.paid) continue;
    if (item.kind === "credits") p.credits += Math.max(0, Number(item.amount) || 0);
    else if (item.kind === "scrap" && p.scraps[item.key] !== undefined) p.scraps[item.key] += Math.max(0, Number(item.qty) || 0);
    else if (item.kind === "part" && PARTS[item.partId]) {
      p.partInventory[item.partId] = (p.partInventory[item.partId] || 0) + Math.max(1, Number(item.qty) || 1);
    }
  }
}

function hasScrapCost(scraps, cost) {
  for (const [k, qty] of Object.entries(cost || {})) {
    if ((scraps[k] || 0) < qty) return false;
  }
  return true;
}

function spendScrapCost(scraps, cost) {
  for (const [k, qty] of Object.entries(cost || {})) {
    scraps[k] = Math.max(0, (scraps[k] || 0) - qty);
  }
}

function formatMissingScraps(scraps, cost) {
  const miss = [];
  for (const [k, qty] of Object.entries(cost || {})) {
    const have = scraps[k] || 0;
    if (have < qty) miss.push(`${k} (${have}/${qty})`);
  }
  return miss.join(", ");
}

function sanitizeBlueprint(incoming, currentBp, partInventory) {
  if (!incoming || typeof incoming !== "object") return currentBp;
  const legsId = (PARTS[incoming.legsId] && PARTS[incoming.legsId].slot === "legs" && (partInventory[incoming.legsId] || 0) >= 1)
    ? incoming.legsId
    : currentBp.legsId || "legs_common";

  const maxR = ODNR_CONFIG.maxBuildRadius;
  const cleanMods = [];
  const usedCounts = { [legsId]: 1 };
  let engineCount = 0, genCount = 0;

  const rawMods = Array.isArray(incoming.modules) ? incoming.modules : [];
  for (let i = 0; i < rawMods.length && i < 160; i++) {
    const m = rawMods[i];
    const spec = PARTS[m?.partId];
    if (!spec || spec.slot !== "deck") continue;

    const owned = partInventory[m.partId] || 0;
    const used = usedCounts[m.partId] || 0;
    if (used >= owned) continue;

    if (spec.category === "engine") { if (engineCount >= 1) continue; engineCount++; }
    if (spec.category === "generator") { if (genCount >= 1) continue; genCount++; }

    usedCounts[m.partId] = used + 1;

    const p = getModulePos(m);
    const lx = Math.max(-maxR, Math.min(maxR, Math.round(p.lx * 100) / 100));
    const ly = spec.category === "panel" ? 0 : Math.max(0, Math.min(9.6, Math.round(p.ly * 100) / 100));
    const lz = Math.max(-maxR, Math.min(maxR, Math.round(p.lz * 100) / 100));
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

const DROP_PARTS_BY_RARITY = {
  rare: Object.values(PARTS).filter((p) => p.rarity === "rare" && !["panel", "wall", "door", "roof"].includes(p.category)).map((p) => p.id),
  epic: Object.values(PARTS).filter((p) => p.rarity === "epic").map((p) => p.id),
  legendary: Object.values(PARTS).filter((p) => p.rarity === "legendary").map((p) => p.id)
};

function rollLootForCrate(tier) {
  const scraps = { metal: 0, wood: 0, plastic: 0, brass: 0, cores: 0 };
  const parts = [];

  if (tier === "bot_wreck") {
    scraps.metal = 18 + Math.floor(Math.random() * 16);
    scraps.brass = 12 + Math.floor(Math.random() * 12);
    scraps.plastic = 8 + Math.floor(Math.random() * 10);
    scraps.cores = 4 + Math.floor(Math.random() * 6);
    const isGolden = Math.random() < 0.28;
    const pool = isGolden ? DROP_PARTS_BY_RARITY.legendary : DROP_PARTS_BY_RARITY.epic;
    if (pool.length > 0) parts.push(pool[Math.floor(Math.random() * pool.length)]);
  } else if (tier === "village_high") {
    scraps.metal = 10 + Math.floor(Math.random() * 10);
    scraps.wood = 8 + Math.floor(Math.random() * 8);
    scraps.brass = 6 + Math.floor(Math.random() * 7);
    scraps.plastic = 5 + Math.floor(Math.random() * 6);
    scraps.cores = Math.random() < 0.45 ? 2 : 0;
    const r = Math.random();
    if (r < 0.14 && DROP_PARTS_BY_RARITY.epic.length) parts.push(DROP_PARTS_BY_RARITY.epic[Math.floor(Math.random() * DROP_PARTS_BY_RARITY.epic.length)]);
    else if (r < 0.42 && DROP_PARTS_BY_RARITY.rare.length) parts.push(DROP_PARTS_BY_RARITY.rare[Math.floor(Math.random() * DROP_PARTS_BY_RARITY.rare.length)]);
  } else if (tier === "village") {
    scraps.metal = 7 + Math.floor(Math.random() * 7);
    scraps.wood = 7 + Math.floor(Math.random() * 7);
    scraps.brass = 3 + Math.floor(Math.random() * 5);
    scraps.plastic = 3 + Math.floor(Math.random() * 5);
    if (Math.random() < 0.22 && DROP_PARTS_BY_RARITY.rare.length) parts.push(DROP_PARTS_BY_RARITY.rare[Math.floor(Math.random() * DROP_PARTS_BY_RARITY.rare.length)]);
  } else {
    scraps.metal = 4 + Math.floor(Math.random() * 6);
    scraps.wood = 4 + Math.floor(Math.random() * 6);
    scraps.plastic = 2 + Math.floor(Math.random() * 4);
    scraps.brass = Math.random() < 0.5 ? 2 : 0;
  }
  return { scraps, parts };
}

function emptyLootBag() { return { scraps: emptyScraps(), parts: [] }; }

function hasAnyLoot(bag) {
  if (!bag) return false;
  if (bag.parts && bag.parts.length > 0) return true;
  return SCRAP_ORDER.some((k) => (bag.scraps?.[k] || 0) > 0);
}

function mergeLootIntoBag(bag, loot) {
  for (const k of SCRAP_ORDER) bag.scraps[k] = (bag.scraps[k] || 0) + (loot.scraps?.[k] || 0);
  for (const pid of (loot.parts || [])) bag.parts.push(pid);
}

function commitBagToAccount(acc, bag) {
  if (!acc || !bag) return;
  const p = acc.profile;
  for (const k of SCRAP_ORDER) p.scraps[k] = (p.scraps[k] || 0) + (bag.scraps?.[k] || 0);
  for (const pid of (bag.parts || [])) {
    if (PARTS[pid]) p.partInventory[pid] = (p.partInventory[pid] || 0) + 1;
  }
}

function findSafeDeckSpawn(blueprint, footprint, doorStates, slotIdx = 0) {
  const candidates = [
    { lx: (slotIdx - 0.5) * 1.2, lz: 0.2 },
    { lx: 0, lz: 0 },
    { lx: 0, lz: 2.2 },
    { lx: -2.0, lz: 0 },
    { lx: 2.0, lz: 0 }
  ];
  for (const c of candidates) {
    if (
      isPointOnWalkableSurface(c.lx, 0, c.lz, footprint.panels) &&
      !isPlayerBlockedByModules(c.lx, 0, c.lz, blueprint, null, doorStates)
    ) return c;
  }
  for (const p of footprint.panels) {
    if (p.ly !== 0) continue;
    if (!isPlayerBlockedByModules(p.lx, 0, p.lz, blueprint, null, doorStates)) {
      return { lx: p.lx, lz: p.lz };
    }
  }
  return { lx: 0, lz: 0 };
}

export function attachODNR(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `ODNR-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();
  const sessions = new Map();
  const parties = new Map();

  let activeWorld = null;
  let closingWorld = null;
  let worldSeq = 1;
  let nextSessionId = 1;
  let nextWalkerSeq = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  function createWorldInstance(now = Date.now()) {
    const id = `W${worldSeq++}`;
    const seed = `DESERT-${id}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const gen = generateProceduralDesertWorld(seed);

    const crates = new Map();
    for (const c of gen.initialCrates) crates.set(c.id, { ...c, looted: false, customLoot: null });

    const bots = new Map();
    for (const bs of gen.botSpawns) {
      bots.set(bs.id, {
        id: bs.id, name: bs.name, rarity: bs.rarity,
        smokeColor: RARITIES[bs.rarity]?.color || "#a855f7",
        x: bs.x, y: getDesertHeight(bs.x, bs.z, seed), z: bs.z,
        yaw: Math.random() * Math.PI * 2, vFwd: 0,
        hp: bs.maxHp, maxHp: bs.maxHp, radius: 13.5, alive: true,
        patrolX: bs.x, patrolZ: bs.z,
        nextFireAt: now + 3500, nextPatrolAt: now + 4500
      });
    }

    return {
      id, seed, createdAt: now,
      nextRotateAt: now + ODNR_CONFIG.worldRotateMs,
      closing: false, stormAt: 0, stormActive: false,
      extractions: gen.extractions, villages: gen.villages,
      buildings: gen.buildings, obstacles: gen.obstacles,
      crates, crateSeq: gen.initialCrates.length + 10,
      bots,
      projectiles: [],
      walkers: new Map(),
      players: new Map()
    };
  }

  function destroyWorldForcefully(w) {
    if (!w) return;
    for (const sid of Array.from(w.players.keys())) {
      const ms = sessions.get(sid);
      if (ms) {
        sendJson(ms.ws, { type: "toast", text: "🌪 The sandstorm consumed the desert! Returned to Hangar (loot lost).", color: "#ef4444" });
        exitPlayerToHangar(ms, false, null);
      }
    }
    w.players.clear(); w.walkers.clear();
  }

  function rotateWorlds(now = Date.now()) {
    if (closingWorld) { destroyWorldForcefully(closingWorld); closingWorld = null; }
    if (activeWorld) {
      if (activeWorld.players.size === 0) {
        activeWorld = null;
      } else {
        closingWorld = activeWorld;
        closingWorld.closing = true;
        closingWorld.stormAt = now + ODNR_CONFIG.worldStormDelayMs;
        broadcastToWorld(closingWorld, {
          type: "toast",
          text: "🌪 WARNING: New desert world opened! A LETHAL SANDSTORM hits in 5:00 — reach an Extraction Point!",
          color: "#f97316"
        });
      }
    }
    activeWorld = createWorldInstance(now);
    console.log(`[ODNR] Generated procedural world ${activeWorld.id} (${activeWorld.seed}). Next rotation in 30m.`);
  }

  rotateWorlds(Date.now());

  function getWorldById(wid) {
    if (activeWorld && activeWorld.id === wid) return activeWorld;
    if (closingWorld && closingWorld.id === wid) return closingWorld;
    return null;
  }

  function broadcastToWorld(w, obj) {
    if (!w) return;
    const raw = JSON.stringify(obj);
    for (const sid of w.players.keys()) {
      const ms = sessions.get(sid);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  function performMonthlyWipe(now = Date.now()) {
    seasonId++;
    seasonSeed = `ODNR-S${seasonId}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    seasonStartedAt = now;
    if (closingWorld) { destroyWorldForcefully(closingWorld); closingWorld = null; }
    if (activeWorld) { destroyWorldForcefully(activeWorld); activeWorld = null; }
    rotateWorlds(now);
    for (const acc of accounts.values()) {
      acc.profile = createFreshProfile();
      reapplyPaidLedger(acc);
      acc.wasWiped = true;
    }
    for (const s of sessions.values()) {
      sendJson(s.ws, { type: "toast", text: "🏜 Monthly Season Reset — all paid items preserved!", color: "#facc15" });
      sendProfileSync(s); sendPartySync(s);
    }
    markDirty();
  }

  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false; saveInFlight = true;
    try {
      const payload = { version: 6, seasonId, seasonSeed, seasonStartedAt, accounts: Array.from(accounts.values()) };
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

      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const base = createFreshProfile();
        const pr = Object.assign(base, a.profile || {});
        pr.scraps = Object.assign(emptyScraps(), a.profile?.scraps || {});
        const loadedBp = a.profile?.blueprint;
        const hasPanels = Array.isArray(loadedBp?.modules) && loadedBp.modules.some((m) => PARTS[m.partId]?.category === "panel");
        pr.blueprint = (loadedBp?.legsId && hasPanels) ? loadedBp : createStarterBlueprint();
        pr.partInventory = ensureInventoryCoversBlueprint(a.profile?.partInventory, pr.blueprint, a.profile?.unlockedParts);
        pr.blueprint = sanitizeBlueprint(pr.blueprint, pr.blueprint, pr.partInventory);
        pr.stats = Object.assign(base.stats, a.profile?.stats || {});
        accounts.set(a.nameLower, {
          name: a.name, nameLower: a.nameLower, passHash: a.passHash,
          paidLedger: Array.isArray(a.paidLedger) ? a.paidLedger : [],
          wasWiped: Boolean(a.wasWiped), profile: pr
        });
      }
      if ((now - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(now);
      console.log(`[ODNR] Loaded Season #${seasonId} (${accounts.size} outlaws).`);
    } catch (e) {
      console.error("[ODNR] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 2400);

  // --- ISOLATED HTTP ROUTES ---
  app.get("/odnr", (req, res) => { res.set("Cache-Control", "no-store"); res.sendFile(path.join(__dirname, "index.html")); });
  app.get("/odnr/", (req, res) => { res.set("Cache-Control", "no-store"); res.sendFile(path.join(__dirname, "index.html")); });
  app.get("/odnr/health", (req, res) => {
    res.json({
      status: "ok", game: "Outlaw Desert: No Return",
      seasonId, online: sessions.size,
      activeWorld: activeWorld ? { id: activeWorld.id, players: activeWorld.players.size } : null,
      closingWorld: closingWorld ? { id: closingWorld.id, players: closingWorld.players.size, storm: closingWorld.stormActive } : null
    });
  });
  app.get("/odnr/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  // --- SAFE MULTI-PATH WEBSOCKET UPGRADE ROUTING ---
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/odnr/ws") {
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

  function sendPartySync(session) {
    const party = session.partyCode ? parties.get(session.partyCode) : null;
    if (!party) return;
    const members = [];
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms) members.push({ id: ms.id, name: ms.acc.name, isLeader: party.leaderId === ms.id });
    }
    const payload = {
      type: "party_sync", code: party.code, leaderId: party.leaderId,
      isLeader: party.leaderId === session.id, maxSize: ODNR_CONFIG.maxSquadSize, members
    };
    for (const mid of party.members) { const ms = sessions.get(mid); if (ms) sendJson(ms.ws, payload); }
  }

  function leaveParty(session) {
    if (!session.partyCode) return;
    const party = parties.get(session.partyCode);
    session.partyCode = null;
    if (!party) return;
    party.members.delete(session.id);
    if (party.members.size === 0) { parties.delete(party.code); return; }
    if (party.leaderId === session.id) party.leaderId = party.members.values().next().value;
    for (const mid of party.members) { const ms = sessions.get(mid); if (ms) sendPartySync(ms); }
  }

  function sendProfileSync(session) {
    const p = session.acc.profile;
    const daysLeft = Math.max(0, Math.ceil((seasonStartedAt + SEASON_MS - Date.now()) / 86400000));
    sendJson(session.ws, {
      type: "profile_sync",
      seasonId, daysUntilWipe: daysLeft, name: session.acc.name,
      credits: p.credits, scraps: p.scraps,
      partInventory: p.partInventory,
      blueprint: p.blueprint,
      walkerStats: computeWalkerStats(p.blueprint, null, p.partInventory),
      stats: p.stats
    });
  }

  function findClearSpawnInWorld(w, walkerRadius) {
    let bestFallback = { x: 25, z: 35 }, bestBotDist = -1;
    for (let tries = 0; tries < 70; tries++) {
      const ang = Math.random() * Math.PI * 2, dist = 70 + Math.random() * 140;
      const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
      let blocked = false;
      for (const o of w.obstacles) { if (Math.hypot(x - o.x, z - o.z) < walkerRadius + o.radius + 10) { blocked = true; break; } }
      if (!blocked) { for (const b of w.buildings) { if (Math.hypot(x - b.x, z - b.z) < walkerRadius + b.radius + 14) { blocked = true; break; } } }
      if (!blocked) { for (const ow of w.walkers.values()) { if (Math.hypot(x - ow.x, z - ow.z) < walkerRadius + ow.footprint.collisionRadius + 16) { blocked = true; break; } } }
      if (blocked) continue;

      let minBotDist = Infinity;
      for (const bot of w.bots.values()) {
        if (!bot.alive) continue;
        const bd = Math.hypot(x - bot.x, z - bot.z);
        if (bd < minBotDist) minBotDist = bd;
      }
      if (minBotDist > bestBotDist) { bestBotDist = minBotDist; bestFallback = { x, z }; }
      if (minBotDist >= 260) return { x, z };
    }
    return bestFallback;
  }

  function releasePlayerStation(wObj, pState) {
    if (!wObj || !pState.stationUid) return;
    if (wObj.stationUsers.get(pState.stationUid) === pState.id) wObj.stationUsers.delete(pState.stationUid);
    pState.stationUid = null;
    pState.stationType = null;
  }

  function dropLootBagInWorld(w, x, z, bag, label = "player_wreck") {
    if (!w || !hasAnyLoot(bag)) return;
    const cid = `cr_drop_${w.crateSeq++}`;
    const crate = {
      id: cid, tier: label, x: Math.round(x), z: Math.round(z),
      y: getDesertHeight(x, z, w.seed), looted: false,
      customLoot: JSON.parse(JSON.stringify(bag))
    };
    w.crates.set(cid, crate);
    broadcastToWorld(w, { type: "crate_spawned", crate: { id: crate.id, tier: crate.tier, x: crate.x, y: crate.y, z: crate.z } });
  }

  function exitPlayerToHangar(session, keepLoot, dropLootPos = null) {
    const w = getWorldById(session.worldId);
    if (w) {
      const pState = w.players.get(session.id);
      if (pState) {
        const myW = w.walkers.get(pState.homeWalkerId);
        if (myW) releasePlayerStation(myW, pState);
        if (keepLoot && pState.lootBag) {
          commitBagToAccount(session.acc, pState.lootBag);
          session.acc.profile.stats.extracted = (session.acc.profile.stats.extracted || 0) + 1;
          markDirty();
        } else if (dropLootPos && hasAnyLoot(pState.lootBag)) {
          dropLootBagInWorld(w, dropLootPos.x, dropLootPos.z, pState.lootBag, "player_wreck");
        }
        w.players.delete(session.id);
        if (myW) {
          myW.crewIds.delete(session.id);
          if (myW.crewIds.size === 0) w.walkers.delete(myW.id);
        }
      }
      if (closingWorld && closingWorld.id === w.id && w.players.size === 0) closingWorld = null;
    }

    session.worldId = null;
    session.walkerId = null;
    sendJson(session.ws, { type: "hangar_enter" });
    sendProfileSync(session);
    sendPartySync(session);
  }

  function damageWalkerModule(w, wk, modUid, dmg, causeLabel = "") {
    const mod = (wk.blueprint.modules || []).find((m) => m.uid === modUid);
    if (!mod) return;
    const spec = PARTS[mod.partId];
    if (!spec) return;

    const prevHp = wk.moduleHps[modUid] ?? spec.hp;
    if (prevHp <= 0) return;

    const nextHp = Math.max(0, Math.round(prevHp - dmg));
    wk.moduleHps[modUid] = nextHp;

    for (const cid of wk.crewIds) {
      const ms = sessions.get(cid);
      if (!ms) continue;
      if (nextHp <= 0) {
        sendJson(ms.ws, { type: "sfx", k: "explode" });
        sendJson(ms.ws, { type: "toast", text: `💥 ${spec.name} DESTROYED (0 HP)${causeLabel}! Repair with Wrench [3]!`, color: "#ef4444" });
      } else {
        sendJson(ms.ws, { type: "sfx", k: "bump" });
        sendJson(ms.ws, { type: "toast", text: `⚠ ${spec.name} hit${causeLabel}! (${nextHp}/${spec.hp} HP)`, color: "#f97316" });
      }
    }

    if (nextHp <= 0 && wk.stationUsers.has(modUid)) {
      const uidPlayer = wk.stationUsers.get(modUid);
      const ps = w.players.get(uidPlayer);
      if (ps) releasePlayerStation(wk, ps);
    }

    const st = computeWalkerStats(wk.blueprint, wk.moduleHps);
    if (st.aliveEngineCount <= 0 && st.aliveGenCount <= 0) {
      const combinedLoot = emptyLootBag();
      for (const cid of wk.crewIds) {
        const ps = w.players.get(cid);
        if (ps && ps.lootBag) mergeLootIntoBag(combinedLoot, ps.lootBag);
      }
      if (hasAnyLoot(combinedLoot)) dropLootBagInWorld(w, wk.x, wk.z, combinedLoot, "player_wreck");
      broadcastToWorld(w, { type: "explosion", x: wk.x, y: wk.y + ODNR_CONFIG.deckHeight, z: wk.z, scale: 12 });
      broadcastToWorld(w, { type: "sfx", k: "explode" });

      for (const cid of Array.from(wk.crewIds)) {
        const ms = sessions.get(cid);
        if (ms) {
          const ps = w.players.get(cid);
          if (ps) ps.lootBag = emptyLootBag();
          sendJson(ms.ws, {
            type: "toast",
            text: "💥 ENGINE & GENERATOR BOTH DESTROYED! Returned to Hangar with your Walker — loot dropped in the desert!",
            color: "#ef4444"
          });
          exitPlayerToHangar(ms, false, null);
        }
      }
    }
  }

  function damageBot(w, botId, dmg, attackerSession) {
    const bot = w.bots.get(botId);
    if (!bot || !bot.alive) return;
    bot.hp = Math.max(0, bot.hp - dmg);
    if (bot.hp <= 0) {
      bot.alive = false;
      if (attackerSession) {
        attackerSession.acc.profile.stats.botsDestroyed = (attackerSession.acc.profile.stats.botsDestroyed || 0) + 1;
        markDirty();
      }
      const cid = `cr_bot_${w.crateSeq++}`;
      const crate = { id: cid, tier: "bot_wreck", x: Math.round(bot.x), z: Math.round(bot.z), y: getDesertHeight(bot.x, bot.z, w.seed), looted: false, customLoot: null };
      w.crates.set(cid, crate);
      broadcastToWorld(w, { type: "crate_spawned", crate: { id: crate.id, tier: crate.tier, x: crate.x, y: crate.y, z: crate.z } });
      broadcastToWorld(w, { type: "explosion", x: bot.x, y: bot.y + ODNR_CONFIG.deckHeight, z: bot.z, scale: 12 });
      broadcastToWorld(w, { type: "sfx", k: "explode" });
      broadcastToWorld(w, { type: "toast", text: `💥 FORTRESS BOT "${bot.name}" DESTROYED! Loot its Wreckage Crate!`, color: "#c084fc" });
    }
  }

  function deployPartyToActiveWorld(leaderSession, incomingBp = null) {
    const party = getOrCreatePartyForSession(leaderSession);
    if (party.leaderId !== leaderSession.id) {
      sendJson(leaderSession.ws, { type: "toast", text: "Only the squad leader can deploy!", color: "#f59e0b" });
      return;
    }

    const inv = leaderSession.acc.profile.partInventory;
    if (incomingBp) {
      leaderSession.acc.profile.blueprint = sanitizeBlueprint(incomingBp, leaderSession.acc.profile.blueprint, inv);
      markDirty();
    }

    const bp = leaderSession.acc.profile.blueprint;
    const wStats = computeWalkerStats(bp, null, inv);
    if (!wStats.canDeploy) {
      sendJson(leaderSession.ws, { type: "toast", text: `⚙ Cannot deploy: ${wStats.issues[0]}`, color: "#ef4444" });
      return;
    }

    if (!activeWorld) rotateWorlds(Date.now());
    const w = activeWorld;
    const footprint = getWalkerFootprint(bp);
    const sp = findClearSpawnInWorld(w, footprint.collisionRadius);
    const walkerId = `wk_${nextWalkerSeq++}`;

    const moduleHps = {};
    const doorStates = {};
    const cannonState = {};
    for (const m of (bp.modules || [])) {
      const spec = PARTS[m.partId];
      if (!spec) continue;
      moduleHps[m.uid] = spec.hp;
      if (spec.category === "door") doorStates[m.uid] = false; // Starts closed!
      if (spec.category === "cannon" && spec.cannonType === "auto") {
        cannonState[m.uid] = { ammo: spec.magSize || 15, maxAmmo: spec.magSize || 15, reloadEndAt: 0, lastShotAt: 0 };
      }
    }

    const walkerObj = {
      id: walkerId, ownerName: leaderSession.acc.name,
      blueprint: JSON.parse(JSON.stringify(bp)),
      footprint, moduleHps, doorStates, cannonState,
      stationUsers: new Map(), crewIds: new Set(),
      x: sp.x, y: getDesertHeight(sp.x, sp.z, w.seed), z: sp.z,
      yaw: 0, throttle: 0, helmTurn: 0, helmStrafe: 0, vFwd: 0, vStrafe: 0,
      lastBumpAt: 0, exitTimer: null
    };
    w.walkers.set(walkerId, walkerObj);

    const worldLayoutPayload = {
      worldId: w.id, worldSeed: w.seed,
      extractions: w.extractions, villages: w.villages,
      buildings: w.buildings, obstacles: w.obstacles,
      crates: Array.from(w.crates.values()).filter((c) => !c.looted).map((c) => ({ id: c.id, tier: c.tier, x: c.x, y: c.y, z: c.z }))
    };

    let idx = 0;
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      ms.worldId = w.id; ms.walkerId = walkerId;
      ms.acc.profile.stats.expeditions = (ms.acc.profile.stats.expeditions || 0) + 1;
      walkerObj.crewIds.add(ms.id);

      const safeDeck = findSafeDeckSpawn(walkerObj.blueprint, footprint, doorStates, idx);
      w.players.set(ms.id, {
        id: ms.id, name: ms.acc.name,
        homeWalkerId: walkerId, onWalkerId: walkerId,
        lx: safeDeck.lx, ly: 0, lz: safeDeck.lz,
        wx: sp.x, wy: walkerObj.y, wz: sp.z,
        yaw: 0, spd: 0, hp: 100, weapon: "sniper",
        stationUid: null, stationType: null, lastFireAt: 0,
        lootBag: emptyLootBag()
      });
      idx++;
    }

    markDirty();
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      sendProfileSync(ms);
      sendJson(ms.ws, { type: "expedition_enter", walkerId, blueprint: walkerObj.blueprint, world: worldLayoutPayload });
      sendJson(ms.ws, {
        type: "toast",
        text: `🏜 Deployed in Desert ${w.id} (30-min world)! Open/close doors with [F] • Protect Engine & Generator!`,
        color: "#facc15"
      });
    }
    ensureLoop();
  }

  // ==================== AUTHORITATIVE SHELL BALLISTICS (EXACT OBB COLLISION) ====================
  function stepWorldProjectiles(w, dt) {
    const subSteps = 4;
    const sdt = dt / subSteps;

    for (let i = w.projectiles.length - 1; i >= 0; i--) {
      const pr = w.projectiles[i];
      let hit = false;

      for (let step = 0; step < subSteps && !hit; step++) {
        pr.age += sdt;
        pr.vy -= (pr.gravity || 26) * sdt;
        pr.x += pr.vx * sdt;
        pr.y += pr.vy * sdt;
        pr.z += pr.vz * sdt;

        const gy = getDesertHeight(pr.x, pr.z, w.seed);
        if (pr.y <= gy + 0.25 || pr.age > 4.2) {
          broadcastToWorld(w, { type: "explosion", x: pr.x, y: Math.max(gy + 0.3, pr.y), z: pr.z, scale: pr.isAuto ? 2.8 : 5.0 });
          hit = true; break;
        }

        // Solid Rocks & Scrap Towers
        for (let k = 0; k < w.obstacles.length; k++) {
          const o = w.obstacles[k];
          const maxH = o.kind === "scrap_tower" ? o.scale * 1.65 : o.scale * 1.05;
          if (pr.y <= o.y + maxH && Math.hypot(pr.x - o.x, pr.z - o.z) <= o.radius) {
            broadcastToWorld(w, { type: "explosion", x: pr.x, y: pr.y, z: pr.z, scale: pr.isAuto ? 3.0 : 5.5 });
            hit = true; break;
          }
        }
        if (hit) break;

        // Village Buildings & Houses
        for (let k = 0; k < w.buildings.length; k++) {
          const b = w.buildings[k];
          if (pr.y <= b.y + b.h + 1.2 && Math.hypot(pr.x - b.x, pr.z - b.z) <= b.radius * 0.92) {
            broadcastToWorld(w, { type: "explosion", x: pr.x, y: pr.y, z: pr.z, scale: pr.isAuto ? 3.2 : 5.8 });
            hit = true; break;
          }
        }
        if (hit) break;

        // Exact Rotated OBB Collision against EVERY Alive Module on Player Walkers (including own Walker!)
        for (const wk of w.walkers.values()) {
          if (Math.hypot(pr.x - wk.x, pr.z - wk.z) > wk.footprint.collisionRadius + 3.0) continue;

          const relX = pr.x - wk.x, relZ = pr.z - wk.z;
          const c = Math.cos(wk.yaw), sn = Math.sin(wk.yaw);
          const lx = relX * c - relZ * sn;
          const lz = relX * sn + relZ * c;
          const ly = pr.y - (wk.y + ODNR_CONFIG.deckHeight);

          let hitMod = null;
          for (const mod of (wk.blueprint.modules || [])) {
            if (pr.shooterWalkerId === wk.id && pr.shooterModUid === mod.uid && pr.age < 0.14) continue;
            const hp = wk.moduleHps[mod.uid] ?? (PARTS[mod.partId]?.hp || 100);
            if (hp <= 0) continue;
            const isOpen = Boolean(wk.doorStates[mod.uid]);
            if (testModuleCollision(lx, ly, lz, mod, 0.22, 0.22, isOpen, true)) {
              hitMod = mod;
              break;
            }
          }

          if (hitMod) {
            const selfFlag = pr.shooterWalkerId === wk.id ? " (OWN CANNON BLOCKED!)" : "";
            broadcastToWorld(w, { type: "explosion", x: pr.x, y: pr.y, z: pr.z, scale: pr.isAuto ? 2.8 : 5.2 });
            damageWalkerModule(w, wk, hitMod.uid, pr.damage, selfFlag);
            hit = true; break;
          }
        }
        if (hit) break;

        // Fortress Bots Collision
        if (!pr.isBot) {
          for (const bot of w.bots.values()) {
            if (!bot.alive) continue;
            if (
              pr.y >= bot.y + 4.0 && pr.y <= bot.y + ODNR_CONFIG.deckHeight + 7.5 &&
              Math.hypot(pr.x - bot.x, pr.z - bot.z) <= bot.radius
            ) {
              broadcastToWorld(w, { type: "explosion", x: pr.x, y: pr.y, z: pr.z, scale: pr.isAuto ? 3.5 : 6.5 });
              const attacker = pr.shooterSessionId ? sessions.get(pr.shooterSessionId) : null;
              damageBot(w, bot.id, pr.damage, attacker);
              if (attacker && bot.alive && !pr.isAuto) {
                sendJson(attacker.ws, { type: "toast", text: `🎯 Direct Hit on ${bot.name}! (${Math.round(bot.hp)}/${bot.maxHp} HP)`, color: "#facc15" });
              }
              hit = true; break;
            }
          }
        }
      }

      if (hit) w.projectiles.splice(i, 1);
    }
  }

  function tickSingleWorld(w, now, dt) {
    if (!w) return;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 32;

    if (w.closing && !w.stormActive && now >= w.stormAt) {
      w.stormActive = true;
      broadcastToWorld(w, { type: "toast", text: "🌪 LETHAL SANDSTORM HAS ARRIVED! Taking damage — extract immediately!", color: "#ef4444" });
    }

    stepWorldProjectiles(w, dt);

    // Finish any completed autocannon 2.0s reloads
    for (const wk of w.walkers.values()) {
      for (const cs of Object.values(wk.cannonState)) {
        if (cs.reloadEndAt > 0 && now >= cs.reloadEndAt) {
          cs.ammo = cs.maxAmmo;
          cs.reloadEndAt = 0;
        }
      }
    }

    // Step Sparse Fortress Bots
    for (const bot of w.bots.values()) {
      if (!bot.alive) continue;
      let targetW = null, bestD = 155;
      for (const pw of w.walkers.values()) {
        const d = Math.hypot(pw.x - bot.x, pw.z - bot.z);
        if (d < bestD) { bestD = d; targetW = pw; }
      }
      let desiredX = bot.patrolX, desiredZ = bot.patrolZ;
      if (targetW && bestD > 55) { desiredX = targetW.x; desiredZ = targetW.z; }
      else if (now >= bot.nextPatrolAt || Math.hypot(bot.patrolX - bot.x, bot.patrolZ - bot.z) < 18) {
        bot.nextPatrolAt = now + 9000 + Math.random() * 7000;
        const ang = Math.random() * Math.PI * 2, rad = 280 + Math.random() * 240;
        bot.patrolX = Math.cos(ang) * rad; bot.patrolZ = Math.sin(ang) * rad;
        desiredX = bot.patrolX; desiredZ = bot.patrolZ;
      }

      const dx = desiredX - bot.x, dz = desiredZ - bot.z, dist = Math.hypot(dx, dz);
      const targetYaw = Math.atan2(-dx, -dz);
      bot.yaw = wrapAngle(bot.yaw + Math.max(-0.55 * dt, Math.min(0.55 * dt, wrapAngle(targetYaw - bot.yaw))));
      bot.vFwd = (targetW && bestD < 62) ? 0 : Math.min(11.5, dist * 0.35);
      bot.x += (-Math.sin(bot.yaw)) * bot.vFwd * dt;
      bot.z += (-Math.cos(bot.yaw)) * bot.vFwd * dt;

      for (const o of w.obstacles) { const ox = bot.x - o.x, oz = bot.z - o.z, md = bot.radius + o.radius; if (ox * ox + oz * oz < md * md) { const d = Math.hypot(ox, oz) || 0.01; bot.x = o.x + (ox / d) * md; bot.z = o.z + (oz / d) * md; } }
      for (const b of w.buildings) { const bx = bot.x - b.x, bz = bot.z - b.z, md = bot.radius + b.radius; if (bx * bx + bz * bz < md * md) { const d = Math.hypot(bx, bz) || 0.01; bot.x = b.x + (bx / d) * md; bot.z = b.z + (bz / d) * md; } }
      bot.y = getDesertHeight(bot.x, bot.z, w.seed);

      if (targetW && bestD < 145 && now >= bot.nextFireAt) {
        bot.nextFireAt = now + 4500 + Math.random() * 1400;
        const startX = bot.x, startY = bot.y + ODNR_CONFIG.deckHeight + 3.2, startZ = bot.z;
        const aimYaw = Math.atan2(-(targetW.x - startX), -(targetW.z - startZ)) + (Math.random() - 0.5) * 0.08;
        const horizDist = Math.max(10, Math.hypot(targetW.x - startX, targetW.z - startZ));
        const speed = 145;
        const flightT = horizDist / speed;
        const targetY = targetW.y + ODNR_CONFIG.deckHeight + 1.2;
        const aimPitch = Math.max(-0.25, Math.min(0.45, Math.atan2((targetY - startY) + 0.5 * 26 * flightT * flightT, horizDist)));
        const cp = Math.cos(aimPitch), sp = Math.sin(aimPitch);

        w.projectiles.push({
          x: startX, y: startY, z: startZ,
          vx: -Math.sin(aimYaw) * cp * speed, vy: sp * speed, vz: -Math.cos(aimYaw) * cp * speed,
          gravity: 26, damage: 55, age: 0, isBot: true, isAuto: false,
          shooterWalkerId: null, shooterModUid: null, shooterSessionId: null
        });
        broadcastToWorld(w, { type: "cannon_fired", wx: startX, wy: startY, wz: startZ, aimYaw, aimPitch, speed, gravity: 26, isBot: true, isAuto: false });
      }
    }

    // Step Player Walkers
    for (const wk of w.walkers.values()) {
      const st = computeWalkerStats(wk.blueprint, wk.moduleHps);
      const targetFwd = st.maxSpeed > 0 ? (wk.throttle / 3.0) * st.maxSpeed : 0;
      const targetStrafe = st.maxSpeed > 0 ? wk.helmStrafe * st.maxSpeed * 0.62 : 0;
      const accel = 16 * dt;
      wk.vFwd += Math.max(-accel, Math.min(accel, targetFwd - wk.vFwd));
      wk.vStrafe += Math.max(-accel, Math.min(accel, targetStrafe - wk.vStrafe));
      if (st.maxSpeed > 0 && Math.abs(wk.helmTurn) > 0.01) wk.yaw = wrapAngle(wk.yaw - wk.helmTurn * st.turnRate * dt);

      const vx = (-Math.sin(wk.yaw)) * wk.vFwd + (Math.cos(wk.yaw)) * wk.vStrafe;
      const vz = (-Math.cos(wk.yaw)) * wk.vFwd + (-Math.sin(wk.yaw)) * wk.vStrafe;
      wk.x += vx * dt; wk.z += vz * dt;

      const wRad = wk.footprint.collisionRadius;
      let collided = false;
      const resolveCircle = (cx, cz, cr) => {
        const dx = wk.x - cx, dz = wk.z - cz, md = wRad + cr;
        if (dx * dx + dz * dz < md * md) {
          const d = Math.hypot(dx, dz) || 0.001, nx = dx / d, nz = dz / d;
          wk.x = cx + nx * md; wk.z = cz + nz * md;
          if (vx * nx + vz * nz < 0) { wk.vFwd *= 0.62; wk.vStrafe *= 0.62; }
          collided = true;
        }
      };
      for (const o of w.obstacles) resolveCircle(o.x, o.z, o.radius);
      for (const b of w.buildings) resolveCircle(b.x, b.z, b.radius);
      for (const bot of w.bots.values()) { if (bot.alive) resolveCircle(bot.x, bot.z, bot.radius); }

      if (collided && (now - wk.lastBumpAt) > 650 && Math.hypot(wk.vFwd, wk.vStrafe) > 2.5) {
        wk.lastBumpAt = now;
        for (const cid of wk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "sfx", k: "bump" }); }
      }

      const rDist = Math.hypot(wk.x, wk.z);
      if (rDist > halfWorld) { wk.x = (wk.x / rDist) * halfWorld; wk.z = (wk.z / rDist) * halfWorld; }
      wk.y = getDesertHeight(wk.x, wk.z, w.seed);

      if (wk.exitTimer) {
        const moving = Math.hypot(wk.vFwd, wk.vStrafe) > 0.75 || Math.abs(wk.throttle) > 0.08 || Math.abs(wk.helmStrafe) > 0.08 || Math.abs(wk.helmTurn) > 0.08;
        const stillInZone = wk.exitTimer.mode !== "extract" || w.extractions.some((ex) => Math.hypot(wk.x - ex.x, wk.z - ex.z) <= ex.radius + 4);
        if (moving || !stillInZone) {
          const cm = wk.exitTimer.mode; wk.exitTimer = null;
          for (const cid of wk.crewIds) {
            const ms = sessions.get(cid);
            if (ms) sendJson(ms.ws, { type: "toast", text: cm === "extract" ? "⚠ Extraction CANCELLED — Walker moved!" : "⚠ Hangar return CANCELLED — Walker moved!", color: "#ef4444" });
          }
        } else if (now >= wk.exitTimer.endsAt) {
          const keepLoot = wk.exitTimer.mode === "extract";
          wk.exitTimer = null;
          for (const cid of Array.from(wk.crewIds)) {
            const ms = sessions.get(cid);
            if (ms) {
              sendJson(ms.ws, { type: "toast", text: keepLoot ? "✅ EXTRACTION COMPLETE! All loot secured!" : "🏁 Emergency return complete (loot lost).", color: keepLoot ? "#4ade80" : "#f59e0b" });
              exitPlayerToHangar(ms, keepLoot, null);
            }
          }
        }
      }
    }

    // Step Players (WITH SOLID COLLISION AGAINST ALL WALKER MODULES & CLOSED DOORS!)
    for (const [sid, pState] of Array.from(w.players.entries())) {
      const ms = sessions.get(sid);
      if (!ms) continue;
      const inp = ms.input || {};
      const curW = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;

      if (w.stormActive) pState.hp = Math.max(0, pState.hp - 9.0 * dt);
      if (pState.hp <= 0) {
        sendJson(ms.ws, { type: "toast", text: "☠ You died! Returned to Hangar — loot dropped in the desert!", color: "#ef4444" });
        exitPlayerToHangar(ms, false, { x: pState.wx, z: pState.wz });
        continue;
      }

      if (curW && pState.stationType === "helm") {
        pState.spd = 0;
        const thrD = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const turnD = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const strD = (inp.strafeRight ? 1 : 0) - (inp.strafeLeft ? 1 : 0);
        if (thrD !== 0) { curW.throttle = Math.max(-1, Math.min(3, curW.throttle + thrD * 1.45 * dt)); if (Math.abs(curW.throttle) < 0.04) curW.throttle = 0; }
        if (turnD !== 0) { curW.helmTurn = Math.max(-1, Math.min(1, curW.helmTurn + turnD * 1.25 * dt)); if (Math.abs(curW.helmTurn) < 0.03) curW.helmTurn = 0; }
        if (strD !== 0) { curW.helmStrafe = Math.max(-1, Math.min(1, curW.helmStrafe + strD * 1.25 * dt)); if (Math.abs(curW.helmStrafe) < 0.03) curW.helmStrafe = 0; }
        if (inp.allStop) { curW.throttle = 0; curW.helmTurn = 0; curW.helmStrafe = 0; }
        pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
      } else if (curW && pState.stationType === "cannon") {
        pState.spd = 0;
        pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
      } else if (curW) {
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;
        const lyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;
        pState.spd = 0;

        if (fwd !== 0 || str !== 0) {
          const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
          const dlx = (-Math.sin(lyaw) * nf + Math.cos(lyaw) * ns) * spd * dt;
          const dlz = (-Math.cos(lyaw) * nf - Math.sin(lyaw) * ns) * spd * dt;
          const panels = curW.footprint.panels;
          const canStandAt = (tx, tz) =>
            isPointOnWalkableSurface(tx, pState.ly, tz, panels) &&
            !isPlayerBlockedByModules(tx, pState.ly, tz, curW.blueprint, curW.moduleHps, curW.doorStates);

          if (canStandAt(pState.lx + dlx, pState.lz + dlz)) { pState.lx += dlx; pState.lz += dlz; pState.spd = spd; }
          else if (canStandAt(pState.lx + dlx, pState.lz))  { pState.lx += dlx; pState.spd = spd; }
          else if (canStandAt(pState.lx, pState.lz + dlz))  { pState.lz += dlz; pState.spd = spd; }
        }
        pState.yaw = lyaw;
        pState.weapon = inp.weapon || pState.weapon;
        const c = Math.cos(curW.yaw), sn = Math.sin(curW.yaw);
        pState.wx = curW.x + pState.lx * c + pState.lz * sn;
        pState.wz = curW.z - pState.lx * sn + pState.lz * c;
        pState.wy = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
      } else {
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;
        const wyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;
        pState.spd = 0;
        if (fwd !== 0 || str !== 0) {
          const len = Math.hypot(fwd, str), nf = fwd / len, ns = str / len;
          pState.wx += (-Math.sin(wyaw) * nf + Math.cos(wyaw) * ns) * spd * dt;
          pState.wz += (-Math.cos(wyaw) * nf - Math.sin(wyaw) * ns) * spd * dt;
          pState.spd = spd;
          for (const o of w.obstacles) { const dx = pState.wx - o.x, dz = pState.wz - o.z, md = o.radius + 0.8; if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = o.x + (dx / d) * md; pState.wz = o.z + (dz / d) * md; } }
          for (const b of w.buildings) { const dx = pState.wx - b.x, dz = pState.wz - b.z, md = b.radius * 0.72; if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = b.x + (dx / d) * md; pState.wz = b.z + (dz / d) * md; } }
          const r = Math.hypot(pState.wx, pState.wz);
          if (r > halfWorld) { pState.wx = (pState.wx / r) * halfWorld; pState.wz = (pState.wz / r) * halfWorld; }
        }
        pState.wy = getDesertHeight(pState.wx, pState.wz, w.seed);
        pState.yaw = wyaw;
        pState.weapon = inp.weapon || pState.weapon;
      }
    }

    const botsOut = [];
    for (const b of w.bots.values()) {
      botsOut.push({
        id: b.id, name: b.name, rarity: b.rarity, smokeColor: b.smokeColor,
        x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, z: Math.round(b.z * 100) / 100,
        yaw: Math.round(b.yaw * 1000) / 1000, vFwd: Math.round(b.vFwd * 10) / 10,
        hp: Math.round(b.hp), maxHp: b.maxHp, alive: b.alive
      });
    }

    const playersOut = [];
    for (const ps of w.players.values()) {
      playersOut.push({
        id: ps.id, name: ps.name, onWalkerId: ps.onWalkerId,
        lx: Math.round(ps.lx * 100) / 100, ly: Math.round(ps.ly * 100) / 100, lz: Math.round(ps.lz * 100) / 100,
        wx: Math.round(ps.wx * 100) / 100, wy: Math.round(ps.wy * 100) / 100, wz: Math.round(ps.wz * 100) / 100,
        yaw: Math.round(ps.yaw * 1000) / 1000, spd: Math.round(ps.spd),
        hp: Math.round(ps.hp), weapon: ps.weapon,
        stationUid: ps.stationUid, stationType: ps.stationType
      });
    }

    const worldTimerSec = w.closing
      ? Math.max(0, Math.ceil((w.stormAt - now) / 1000))
      : Math.max(0, Math.ceil((w.nextRotateAt - now) / 1000));

    for (const [sid, pState] of w.players.entries()) {
      const ms = sessions.get(sid);
      if (!ms) continue;
      const myWk = w.walkers.get(pState.homeWalkerId);
      if (!myWk) continue;

      const st = computeWalkerStats(myWk.blueprint, myWk.moduleHps);
      const inExtractZone = w.extractions.some((ex) => Math.hypot(myWk.x - ex.x, myWk.z - ex.z) <= ex.radius);
      const exitStatus = myWk.exitTimer
        ? { mode: myWk.exitTimer.mode, remainingSec: Math.max(0, Math.ceil((myWk.exitTimer.endsAt - now) / 1000)), totalSec: myWk.exitTimer.durationSec }
        : null;

      let cannonHud = null;
      if (pState.stationType === "cannon" && pState.stationUid) {
        const cMod = (myWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        const cSpec = cMod ? PARTS[cMod.partId] : null;
        if (cSpec) {
          const cs = myWk.cannonState[pState.stationUid];
          cannonHud = {
            name: cSpec.name,
            isAuto: cSpec.cannonType === "auto",
            ammo: cs ? cs.ammo : 1,
            maxAmmo: cs ? cs.maxAmmo : 1,
            reloadingMs: cs && cs.reloadEndAt > now ? (cs.reloadEndAt - now) : 0
          };
        }
      }

      sendJson(ms.ws, {
        type: "exp_frame",
        worldId: w.id, worldClosing: w.closing, stormActive: w.stormActive, worldTimerSec,
        walker: {
          id: myWk.id,
          x: Math.round(myWk.x * 100) / 100, y: Math.round(myWk.y * 100) / 100, z: Math.round(myWk.z * 100) / 100,
          yaw: Math.round(myWk.yaw * 1000) / 1000,
          throttle: Math.round(myWk.throttle * 100) / 100,
          helmTurn: Math.round(myWk.helmTurn * 100) / 100,
          helmStrafe: Math.round(myWk.helmStrafe * 100) / 100,
          vFwd: Math.round(myWk.vFwd * 10) / 10, vStrafe: Math.round(myWk.vStrafe * 10) / 10
        },
        moduleHps: myWk.moduleHps,
        doorStates: myWk.doorStates,
        cannonHud,
        smokeColor: st.smokeColor,
        maxSpeed: st.maxSpeed,
        aliveEngineCount: st.aliveEngineCount,
        aliveGenCount: st.aliveGenCount,
        inExtractZone, exitStatus,
        lootBag: pState.lootBag,
        bots: botsOut, players: playersOut
      });
    }
  }

  function serverTick() {
    const now = Date.now();
    if (activeWorld && now >= activeWorld.nextRotateAt) rotateWorlds(now);
    const totalPlayers = (activeWorld ? activeWorld.players.size : 0) + (closingWorld ? closingWorld.players.size : 0);
    if (totalPlayers === 0) { if (loopTimer) { clearInterval(loopTimer); loopTimer = null; } return; }
    const dt = 1 / TICK_RATE;
    tickSingleWorld(activeWorld, now, dt);
    tickSingleWorld(closingWorld, now, dt);
  }

  function ensureLoop() { if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS); }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        if (oldS.worldId) exitPlayerToHangar(oldS, false, null);
        leaveParty(oldS); sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid, ws, acc, partyCode: null, worldId: null, walkerId: null,
      input: { up: false, down: false, left: false, right: false, strafeLeft: false, strafeRight: false, sprint: false, allStop: false, localYaw: 0, weapon: "sniper" }
    };
    ws._odnrId = sid;
    sessions.set(sid, session);
    getOrCreatePartyForSession(session);
    sendJson(ws, { type: "auth_ok", name: acc.name });
    sendProfileSync(session);
    sendPartySync(session);
  }

  // --- WEBSOCKET HANDLERS ---
  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", seasonId });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
        if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Outlaw callsign must be at least 3 characters." }); return; }
        if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." }); return; }
        const key = name.toLowerCase();
        if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "Callsign already exists. Switch to Sign In." }); return; }
        const acc = { name, nameLower: key, passHash: hashPassword(key, password), paidLedger: [], wasWiped: false, profile: createFreshProfile() };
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
        const code = String(msg.code || "").trim().toUpperCase();
        const targetParty = parties.get(code);
        if (!targetParty) { sendJson(ws, { type: "toast", text: "❌ Squad code not found.", color: "#ef4444" }); return; }
        if (targetParty.members.size >= ODNR_CONFIG.maxSquadSize) { sendJson(ws, { type: "toast", text: "❌ Squad full (max 4).", color: "#ef4444" }); return; }
        leaveParty(s); targetParty.members.add(s.id); s.partyCode = code;
        for (const mid of targetParty.members) { const ms = sessions.get(mid); if (ms) sendPartySync(ms); }
        sendJson(ws, { type: "toast", text: `🤝 Joined squad [${code}]!`, color: "#4ade80" });
        return;
      }

      if (msg.type === "new_party") {
        leaveParty(s); getOrCreatePartyForSession(s); sendPartySync(s);
        sendJson(ws, { type: "toast", text: "🚩 Created new solo/squad lobby.", color: "#38bdf8" });
        return;
      }

      if (msg.type === "craft_part") {
        const partId = String(msg.partId || "");
        const spec = PARTS[partId];
        if (!spec) return;
        if (!hasScrapCost(p.scraps, spec.craft)) {
          sendJson(ws, { type: "toast", text: `Missing scrap: ${formatMissingScraps(p.scraps, spec.craft)}`, color: "#f87171" }); return;
        }
        spendScrapCost(p.scraps, spec.craft);
        const addQty = spec.craftQty || 1;
        p.partInventory[partId] = (p.partInventory[partId] || 0) + addQty;
        markDirty();
        sendJson(ws, { type: "sfx", k: "craft" });
        sendJson(ws, { type: "toast", text: `🔨 Crafted +${addQty} ${spec.name} (Stock: ${p.partInventory[partId]})!`, color: "#4ade80" });
        sendProfileSync(s);
        return;
      }

      if (msg.type === "save_blueprint") {
        p.blueprint = sanitizeBlueprint(msg.blueprint, p.blueprint, p.partInventory);
        markDirty();
        sendJson(ws, { type: "sfx", k: "craft" });
        sendJson(ws, { type: "toast", text: "⚙ Walker saved!", color: "#facc15" });
        sendProfileSync(s);
        return;
      }

      if (msg.type === "deploy_expedition") {
        deployPartyToActiveWorld(s, msg.blueprint || null);
        return;
      }

      // --- IN-EXPEDITION HANDLERS ---
      const w = getWorldById(s.worldId);
      if (!w) return;
      const pState = w.players.get(s.id);
      if (!pState) return;
      const homeWk = w.walkers.get(pState.homeWalkerId);

      if (msg.type === "exp_input") {
        s.input = {
          up: Boolean(msg.up), down: Boolean(msg.down), left: Boolean(msg.left), right: Boolean(msg.right),
          strafeLeft: Boolean(msg.strafeLeft), strafeRight: Boolean(msg.strafeRight),
          sprint: Boolean(msg.sprint), allStop: Boolean(msg.allStop),
          localYaw: typeof msg.localYaw === "number" && Number.isFinite(msg.localYaw) ? msg.localYaw : 0,
          weapon: String(msg.weapon || "sniper")
        };
        return;
      }

      // OPEN / CLOSE DOOR BY PRESSING [F] WHILE CLOSE & LOOKING AT IT!
      if (msg.type === "toggle_door") {
        if (!homeWk || !pState.onWalkerId) return;
        const modUid = String(msg.modUid || "");
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === modUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec || spec.category !== "door") return;
        const mp = getModulePos(mod);
        if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.2 || Math.abs(pState.ly - mp.ly) > 2.4) return;
        homeWk.doorStates[modUid] = !homeWk.doorStates[modUid];
        for (const cid of homeWk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "sfx", k: "door" }); }
        return;
      }

      if (msg.type === "repair_module") {
        if (!homeWk || !pState.onWalkerId) return;
        const now = Date.now();
        if (now - pState.lastFireAt < 380) return;
        const modUid = String(msg.modUid || "");
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === modUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec) return;
        const mp = getModulePos(mod);
        if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 7.5 || Math.abs(pState.ly - mp.ly) > 3.5) {
          sendJson(ws, { type: "toast", text: "Walk closer to repair that part!", color: "#f59e0b" }); return;
        }
        const curHp = homeWk.moduleHps[modUid] ?? spec.hp;
        if (curHp >= spec.hp) { sendJson(ws, { type: "toast", text: `✔ ${spec.name} is already at 100% HP.`, color: "#94a3b8" }); return; }
        pState.lastFireAt = now;
        const nextHp = Math.min(spec.hp, curHp + 28);
        homeWk.moduleHps[modUid] = nextHp;
        sendJson(ws, { type: "sfx", k: "repair" });
        sendJson(ws, { type: "toast", text: `🔧 Repaired ${spec.name}: ${nextHp}/${spec.hp} HP`, color: "#4ade80" });
        return;
      }

      if (msg.type === "use_ladder") {
        if (!homeWk) return;
        const modUid = String(msg.modUid || "");
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === modUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec || spec.category !== "ladder") return;
        const mp = getModulePos(mod);

        if (spec.ladderType === "interior") {
          if (!pState.onWalkerId || Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 5.5) return;
          const roofWalkY = ODNR_CONFIG.wallHeight + ODNR_CONFIG.roofThickness;
          pState.ly = pState.ly < 1.6 ? roofWalkY : 0;
          sendJson(ws, { type: "sfx", k: "ladder" });
          return;
        }

        const c = Math.cos(homeWk.yaw), sn = Math.sin(homeWk.yaw);
        const ladWx = homeWk.x + mp.lx * c + mp.lz * sn;
        const ladWz = homeWk.z - mp.lx * sn + mp.lz * c;

        if (pState.onWalkerId) {
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.5) return;
          releasePlayerStation(homeWk, pState);
          pState.onWalkerId = null;
          const outDirX = Math.cos(homeWk.yaw) * (mp.lx >= 0 ? 1 : -1);
          const outDirZ = -Math.sin(homeWk.yaw) * (mp.lx >= 0 ? 1 : -1);
          pState.wx = ladWx + outDirX * 2.2;
          pState.wz = ladWz + outDirZ * 2.2;
          pState.wy = getDesertHeight(pState.wx, pState.wz, w.seed);
          sendJson(ws, { type: "sfx", k: "ladder" });
        } else {
          if (Math.hypot(pState.wx - ladWx, pState.wz - ladWz) > 10.5) return;
          pState.onWalkerId = homeWk.id;
          pState.lx = mp.lx * 0.78; pState.ly = 0; pState.lz = mp.lz;
          sendJson(ws, { type: "sfx", k: "ladder" });
        }
        return;
      }

      if (msg.type === "loot_crate") {
        const cid = String(msg.crateId || "");
        const crate = w.crates.get(cid);
        if (!crate || crate.looted) return;
        if (Math.hypot(pState.wx - crate.x, pState.wz - crate.z) > 11.0) {
          sendJson(ws, { type: "toast", text: "Descend your ladder & walk closer to loot that crate!", color: "#f59e0b" }); return;
        }
        crate.looted = true;
        const loot = crate.customLoot ? crate.customLoot : rollLootForCrate(crate.tier);
        mergeLootIntoBag(pState.lootBag, loot);
        broadcastToWorld(w, { type: "crate_looted", crateId: cid });
        sendJson(ws, { type: "sfx", k: "loot" });
        const scTxt = Object.entries(loot.scraps || {}).filter(([, q]) => q > 0).map(([k, q]) => `+${q} ${k}`).join(", ");
        const ptTxt = (loot.parts || []).map((pid) => `★ ${PARTS[pid]?.name} [${RARITIES[PARTS[pid]?.rarity]?.name}]`).join(" ");
        sendJson(ws, { type: "toast", text: `📦 Looted: ${scTxt}${ptTxt ? " | " + ptTxt : ""} (Extract to keep!)`, color: ptTxt ? "#facc15" : "#4ade80" });
        return;
      }

      if (msg.type === "toggle_station") {
        if (!homeWk || !pState.onWalkerId) return;
        if (pState.stationUid) {
          const prev = pState.stationType;
          releasePlayerStation(homeWk, pState);
          sendJson(ws, { type: "sfx", k: "helm" });
          if (prev === "helm") sendJson(ws, { type: "toast", text: "🧭 Stepped off Helm — speed, turn & strafe stay locked!", color: "#facc15" });
          return;
        }
        const modUid = String(msg.modUid || "");
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === modUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec || (spec.category !== "helm" && spec.category !== "cannon")) return;
        if ((homeWk.moduleHps[modUid] ?? spec.hp) <= 0) {
          sendJson(ws, { type: "toast", text: `💥 ${spec.name} is DESTROYED (0 HP)! Repair it with Wrench [3]!`, color: "#ef4444" });
          return;
        }
        const mp = getModulePos(mod);
        if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.8 || Math.abs(pState.ly - mp.ly) > 2.2) return;
        const occ = homeWk.stationUsers.get(modUid);
        if (occ && occ !== s.id) { sendJson(ws, { type: "toast", text: "Station already occupied!", color: "#f59e0b" }); return; }

        homeWk.stationUsers.set(modUid, s.id);
        pState.stationUid = modUid;
        pState.stationType = spec.category;
        const rot = getModuleRotRad(mod);
        const standBack = spec.category === "cannon" ? 1.38 : 1.12;
        pState.lx = mp.lx + Math.sin(rot) * standBack;
        pState.ly = mp.ly;
        pState.lz = mp.lz + Math.cos(rot) * standBack;
        pState.yaw = rot;
        sendJson(ws, { type: "sfx", k: "helm" });
        return;
      }

      // MANUAL RELOAD FOR AUTOCANNON ([R] WHILE MANNING)
      if (msg.type === "reload_cannon") {
        if (!homeWk || pState.stationType !== "cannon" || !pState.stationUid) return;
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec || spec.cannonType !== "auto") return;
        const cs = homeWk.cannonState[mod.uid];
        const now = Date.now();
        if (!cs || cs.reloadEndAt > now || cs.ammo >= cs.maxAmmo) return;
        cs.ammo = 0;
        cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
        sendJson(ws, { type: "sfx", k: "reload" });
        return;
      }

      // FIRE HEAVY CANNON OR RAPID AUTOCANNON (15-ROUND MAG + 2s RELOAD + FASTER SHELLS!)
      if (msg.type === "fire_cannon") {
        if (!homeWk || pState.stationType !== "cannon") return;
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec) return;
        if ((homeWk.moduleHps[mod.uid] ?? spec.hp) <= 0) {
          sendJson(ws, { type: "toast", text: "💥 This cannon is destroyed (0 HP)! Repair it with Wrench [3].", color: "#ef4444" });
          return;
        }
        const st = computeWalkerStats(homeWk.blueprint, homeWk.moduleHps);
        if (st.powerOut < st.powerUse) {
          sendJson(ws, { type: "toast", text: "⚡ No power! Repair your Generator with Wrench [3]!", color: "#ef4444" });
          return;
        }

        const now = Date.now();
        const isAuto = spec.cannonType === "auto";
        if (isAuto) {
          const cs = homeWk.cannonState[mod.uid] || (homeWk.cannonState[mod.uid] = { ammo: spec.magSize || 15, maxAmmo: spec.magSize || 15, reloadEndAt: 0, lastShotAt: 0 });
          if (cs.reloadEndAt > now) return;
          if (cs.reloadEndAt > 0 && now >= cs.reloadEndAt) { cs.ammo = cs.maxAmmo; cs.reloadEndAt = 0; }
          if (now - cs.lastShotAt < Math.round((spec.fireIntervalSec || 0.40) * 1000)) return;
          if (cs.ammo <= 0) {
            cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
            sendJson(ws, { type: "sfx", k: "reload" });
            return;
          }
          cs.lastShotAt = now;
          cs.ammo--;
          if (cs.ammo <= 0) {
            cs.reloadEndAt = now + Math.round((spec.reloadSec || 2.0) * 1000);
            sendJson(ws, { type: "sfx", k: "reload" });
          }
        } else {
          if (now - pState.lastFireAt < (spec.reloadSec || 2.2) * 1000) return;
          pState.lastFireAt = now;
        }

        const baseRot = getModuleRotRad(mod);
        const reqLocalYaw = Number(msg.localYaw) || baseRot;
        const clampedLocalYaw = baseRot + clampCannonRelativeYaw(reqLocalYaw - baseRot);
        const worldAimYaw = wrapAngle(homeWk.yaw + clampedLocalYaw);
        const aimPitch = Math.max(-0.35, Math.min(0.68, Number(msg.aimPitch) || 0));

        const mp = getModulePos(mod);
        const c = Math.cos(homeWk.yaw), sn = Math.sin(homeWk.yaw);
        const wx = homeWk.x + mp.lx * c + mp.lz * sn;
        const wz = homeWk.z - mp.lx * sn + mp.lz * c;
        const wy = homeWk.y + ODNR_CONFIG.deckHeight + mp.ly + 1.38;

        const speed = spec.projSpeed || (isAuto ? 245 : 155);
        const gravity = isAuto ? 18 : 26;
        const cp = Math.cos(aimPitch), sp = Math.sin(aimPitch);

        w.projectiles.push({
          x: wx, y: wy, z: wz,
          vx: -Math.sin(worldAimYaw) * cp * speed, vy: sp * speed, vz: -Math.cos(worldAimYaw) * cp * speed,
          gravity, damage: spec.damage || (isAuto ? 16 : 64), age: 0,
          isBot: false, isAuto,
          shooterWalkerId: homeWk.id, shooterModUid: mod.uid, shooterSessionId: s.id
        });

        broadcastToWorld(w, { type: "cannon_fired", wx, wy, wz, aimYaw: worldAimYaw, aimPitch, speed, gravity, isBot: false, isAuto });
        return;
      }

      if (msg.type === "fire_gun") {
        const now = Date.now();
        const isSniper = pState.weapon === "sniper";
        if (now - pState.lastFireAt < (isSniper ? 950 : 320)) return;
        pState.lastFireAt = now;
        sendJson(ws, { type: "sfx", k: isSniper ? "sniper" : "pistol" });

        const targetBotId = String(msg.botId || "");
        if (targetBotId && w.bots.has(targetBotId)) {
          const bot = w.bots.get(targetBotId);
          if (bot.alive && Math.hypot(bot.x - pState.wx, bot.z - pState.wz) <= (isSniper ? 320 : 120)) {
            damageBot(w, bot.id, isSniper ? 45 : 18, s);
          }
        }
        return;
      }

      if (msg.type === "start_extract") {
        if (!homeWk) return;
        const inZone = w.extractions.some((ex) => Math.hypot(homeWk.x - ex.x, homeWk.z - ex.z) <= ex.radius);
        if (!inZone) { sendJson(ws, { type: "toast", text: "📍 Drive inside a green Extraction Point first!", color: "#f59e0b" }); return; }
        const moving = Math.hypot(homeWk.vFwd, homeWk.vStrafe) > 0.75 || Math.abs(homeWk.throttle) > 0.08 || Math.abs(homeWk.helmStrafe) > 0.08 || Math.abs(homeWk.helmTurn) > 0.08;
        if (moving) { sendJson(ws, { type: "toast", text: "⚠ Bring Walker to FULL STOP at Helm [X] before extracting!", color: "#ef4444" }); return; }
        const now = Date.now();
        homeWk.exitTimer = { mode: "extract", startedAt: now, durationSec: ODNR_CONFIG.extractDurationSec, endsAt: now + ODNR_CONFIG.extractDurationSec * 1000 };
        sendJson(ws, { type: "sfx", k: "extract" });
        for (const cid of homeWk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "toast", text: "🟢 EXTRACTION STARTED (2:00)! Keep Walker stopped!", color: "#4ade80" }); }
        return;
      }

      if (msg.type === "start_emergency_retreat") {
        if (!homeWk) return;
        const moving = Math.hypot(homeWk.vFwd, homeWk.vStrafe) > 0.75 || Math.abs(homeWk.throttle) > 0.08 || Math.abs(homeWk.helmStrafe) > 0.08 || Math.abs(homeWk.helmTurn) > 0.08;
        if (moving) { sendJson(ws, { type: "toast", text: "⚠ Stop Walker completely at Helm [X] first!", color: "#ef4444" }); return; }
        const now = Date.now();
        homeWk.exitTimer = { mode: "retreat", startedAt: now, durationSec: ODNR_CONFIG.retreatDurationSec, endsAt: now + ODNR_CONFIG.retreatDurationSec * 1000 };
        sendJson(ws, { type: "sfx", k: "helm" });
        for (const cid of homeWk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "toast", text: "⏳ Emergency Return started (1:00). Stay stopped (loot will be lost).", color: "#f59e0b" }); }
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._odnrId);
      if (s) {
        if (s.worldId) exitPlayerToHangar(s, false, null);
        leaveParty(s); sessions.delete(ws._odnrId); markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  setInterval(async () => {
    const now = Date.now();
    if (activeWorld && now >= activeWorld.nextRotateAt) rotateWorlds(now);
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false; ws.ping();
    }
    if ((now - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(now);
    if (saveDirty) await saveAllToDb();
  }, 15000);
}
