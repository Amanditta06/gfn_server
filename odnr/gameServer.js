// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// 10-Min Procedural World Rotation + 5-Min Lethal Sandstorm (Max 2 Worlds)
// 2-Min Extraction (Keep Loot) • 1-Min Emergency Retreat (Lose Loot)
// Ladder Climbing (Deck <-> Ground <-> Roof) • Armored Fortress Bot Walkers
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
  ARCHITECTURAL_STARTER_IDS,
  createStarterBlueprint,
  computeWalkerStats,
  getModulePos,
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

function starterUnlockedParts() {
  const bp = createStarterBlueprint();
  const set = new Set([bp.legsId, ...ARCHITECTURAL_STARTER_IDS]);
  for (const m of bp.modules) set.add(m.partId);
  return Array.from(set);
}

function createFreshProfile() {
  return {
    credits: 250,
    scraps: { metal: 60, wood: 50, plastic: 20, brass: 22, cores: 4 },
    unlockedParts: starterUnlockedParts(),
    blueprint: createStarterBlueprint(),
    stats: { expeditions: 0, extracted: 0, botsDestroyed: 0 }
  };
}

function reapplyPaidLedger(acc) {
  if (!acc || !Array.isArray(acc.paidLedger)) return;
  const p = acc.profile;
  for (const item of acc.paidLedger) {
    if (!item || !item.paid) continue;
    if (item.kind === "credits") p.credits += Math.max(0, Number(item.amount) || 0);
    else if (item.kind === "scrap" && p.scraps[item.key] !== undefined) p.scraps[item.key] += Math.max(0, Number(item.qty) || 0);
    else if (item.kind === "part" && PARTS[item.partId] && !p.unlockedParts.includes(item.partId)) p.unlockedParts.push(item.partId);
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

function sanitizeBlueprint(incoming, currentBp, unlockedParts) {
  if (!incoming || typeof incoming !== "object") return currentBp;
  const legsId = (PARTS[incoming.legsId] && PARTS[incoming.legsId].slot === "legs") ? incoming.legsId : "legs_common";
  if (!unlockedParts.includes(legsId)) return currentBp;

  const maxR = ODNR_CONFIG.maxBuildRadius;
  const cleanMods = [];
  const rawMods = Array.isArray(incoming.modules) ? incoming.modules : [];
  for (let i = 0; i < rawMods.length && i < 160; i++) {
    const m = rawMods[i];
    const spec = PARTS[m?.partId];
    if (!spec || spec.slot !== "deck" || !unlockedParts.includes(m.partId)) continue;
    const p = getModulePos(m);
    const lx = Math.max(-maxR, Math.min(maxR, Math.round(p.lx * 100) / 100));
    const ly = spec.category === "panel" ? 0 : Math.max(0, Math.min(9.6, Math.round(p.ly * 100) / 100));
    const lz = Math.max(-maxR, Math.min(maxR, Math.round(p.lz * 100) / 100));
    const rotRad = typeof m.rotRad === "number" && Number.isFinite(m.rotRad) ? Math.round(wrapAngle(m.rotRad) * 1000) / 1000 : 0;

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

// Loot Generator (Dune, Village, Village High, and Fortress Bot Wreckage -> Purple/Golden parts!)
const DROP_PARTS_BY_RARITY = {
  rare: Object.values(PARTS).filter((p) => p.rarity === "rare" && p.category !== "panel" && p.category !== "wall" && p.category !== "door" && p.category !== "roof").map((p) => p.id),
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
    // Guaranteed Epic (Purple) OR Rare Golden (Legendary) ready-made Walker Part!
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

function emptyLootBag() {
  return { scraps: emptyScraps(), parts: [] };
}

function mergeLootIntoBag(bag, loot) {
  for (const k of SCRAP_ORDER) bag.scraps[k] = (bag.scraps[k] || 0) + (loot.scraps[k] || 0);
  for (const pid of (loot.parts || [])) bag.parts.push(pid);
}

function commitBagToAccount(acc, bag) {
  if (!acc || !bag) return;
  const p = acc.profile;
  for (const k of SCRAP_ORDER) p.scraps[k] = (p.scraps[k] || 0) + (bag.scraps[k] || 0);
  for (const pid of (bag.parts || [])) {
    if (PARTS[pid] && !p.unlockedParts.includes(pid)) p.unlockedParts.push(pid);
    else p.credits += 180; // Duplicate part converts to credits
  }
}

export function attachODNR(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `ODNR-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();
  const sessions = new Map();
  const parties = new Map();

  // PROCEDURAL DESERT WORLD ROTATION (STRICT MAX 2 WORLDS SIMULTANEOUSLY!)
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
    for (const c of gen.initialCrates) {
      crates.set(c.id, { ...c, looted: false });
    }

    const bots = new Map();
    for (const bs of gen.botSpawns) {
      bots.set(bs.id, {
        id: bs.id,
        name: bs.name,
        rarity: bs.rarity,
        smokeColor: RARITIES[bs.rarity]?.color || "#a855f7",
        x: bs.x,
        y: getDesertHeight(bs.x, bs.z, seed),
        z: bs.z,
        yaw: Math.random() * Math.PI * 2,
        vFwd: 0,
        hp: bs.maxHp,
        maxHp: bs.maxHp,
        radius: 13.5,
        alive: true,
        patrolX: bs.x,
        patrolZ: bs.z,
        nextFireAt: now + 3000,
        nextPatrolAt: now + 4000
      });
    }

    return {
      id,
      seed,
      createdAt: now,
      nextRotateAt: now + ODNR_CONFIG.worldRotateMs,
      closing: false,
      stormAt: 0,
      stormActive: false,
      stormStartedAt: 0,
      extractions: gen.extractions,
      villages: gen.villages,
      buildings: gen.buildings,
      obstacles: gen.obstacles,
      crates,
      crateSeq: gen.initialCrates.length + 10,
      bots,
      walkers: new Map(), // walkerId -> squad walker object
      players: new Map()  // sessionId -> live player in this world
    };
  }

  function destroyWorldForcefully(w) {
    if (!w) return;
    for (const sid of Array.from(w.players.keys())) {
      const ms = sessions.get(sid);
      if (ms) {
        sendJson(ms.ws, { type: "toast", text: "🌪 The sandstorm consumed the desert! Returned to Hangar (loot lost).", color: "#ef4444" });
        exitPlayerToHangar(ms, false);
      }
    }
    w.players.clear();
    w.walkers.clear();
  }

  function rotateWorlds(now = Date.now()) {
    // NEVER allow 3 worlds simultaneously: delete any existing closingWorld immediately!
    if (closingWorld) {
      destroyWorldForcefully(closingWorld);
      closingWorld = null;
    }

    if (activeWorld) {
      if (activeWorld.players.size === 0) {
        // Nobody in old world? Drop cleanly right away.
        activeWorld = null;
      } else {
        closingWorld = activeWorld;
        closingWorld.closing = true;
        closingWorld.stormAt = now + ODNR_CONFIG.worldStormDelayMs;
        broadcastToWorld(closingWorld, {
          type: "toast",
          text: "🌪 WARNING: A new desert world opened! A LETHAL SANDSTORM hits this map in 5:00 — reach an Extraction Point NOW!",
          color: "#f97316"
        });
      }
    }

    activeWorld = createWorldInstance(now);
    console.log(`[ODNR] Generated procedural world ${activeWorld.id} (${activeWorld.seed}). Closing: ${closingWorld ? closingWorld.id : "none"}`);
  }

  // Initialize first desert world immediately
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

  // --- MONTHLY WIPE & POSTGRESQL PERSISTENCE ---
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
      const payload = { version: 4, seasonId, seasonSeed, seasonStartedAt, accounts: Array.from(accounts.values()) };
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
        pr.unlockedParts = Array.from(new Set([...(a.profile?.unlockedParts || []), ...starterUnlockedParts()]));
        const loadedBp = a.profile?.blueprint;
        const hasPanels = Array.isArray(loadedBp?.modules) && loadedBp.modules.some((m) => PARTS[m.partId]?.category === "panel");
        pr.blueprint = (loadedBp?.legsId && hasPanels) ? loadedBp : createStarterBlueprint();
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

  // --- PARTY / SQUAD MANAGEMENT ---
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
      if (!ms) continue;
      members.push({ id: ms.id, name: ms.acc.name, isLeader: party.leaderId === ms.id });
    }
    const payload = {
      type: "party_sync", code: party.code, leaderId: party.leaderId,
      isLeader: party.leaderId === session.id, maxSize: ODNR_CONFIG.maxSquadSize, members
    };
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms) sendJson(ms.ws, payload);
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
    for (const mid of party.members) { const ms = sessions.get(mid); if (ms) sendPartySync(ms); }
  }

  function sendProfileSync(session) {
    const p = session.acc.profile;
    const daysLeft = Math.max(0, Math.ceil((seasonStartedAt + SEASON_MS - Date.now()) / 86400000));
    sendJson(session.ws, {
      type: "profile_sync",
      seasonId, daysUntilWipe: daysLeft, name: session.acc.name,
      credits: p.credits, scraps: p.scraps, unlockedParts: p.unlockedParts,
      blueprint: p.blueprint, walkerStats: computeWalkerStats(p.blueprint), stats: p.stats
    });
  }

  function findClearSpawnInWorld(w, walkerRadius) {
    let bestFallback = { x: 25, z: 35 };
    let bestFallbackBotDist = -1;

    for (let tries = 0; tries < 70; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 70 + Math.random() * 140;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      let blocked = false;
      for (const o of w.obstacles) { if (Math.hypot(x - o.x, z - o.z) < walkerRadius + o.radius + 10) { blocked = true; break; } }
      if (!blocked) {
        for (const b of w.buildings) { if (Math.hypot(x - b.x, z - b.z) < walkerRadius + b.radius + 14) { blocked = true; break; } }
      }
      if (!blocked) {
        for (const ow of w.walkers.values()) { if (Math.hypot(x - ow.x, z - ow.z) < walkerRadius + ow.footprint.collisionRadius + 16) { blocked = true; break; } }
      }
      if (blocked) continue;

      // Guarantee no living Fortress Bot is anywhere near the player's spawn!
      let minBotDist = Infinity;
      for (const bot of w.bots.values()) {
        if (!bot.alive) continue;
        const bd = Math.hypot(x - bot.x, z - bot.z);
        if (bd < minBotDist) minBotDist = bd;
      }

      if (minBotDist > bestFallbackBotDist) {
        bestFallbackBotDist = minBotDist;
        bestFallback = { x, z };
      }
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

  function exitPlayerToHangar(session, keepLoot) {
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
        }
        w.players.delete(session.id);

        // Remove squad Walker if no squad members remain in this world
        if (myW) {
          myW.crewIds.delete(session.id);
          if (myW.crewIds.size === 0) w.walkers.delete(myW.id);
        }
      }
      if (closingWorld && closingWorld.id === w.id && w.players.size === 0) {
        closingWorld = null;
      }
    }

    session.worldId = null;
    session.walkerId = null;
    sendJson(session.ws, { type: "hangar_enter" });
    sendProfileSync(session);
    sendPartySync(session);
  }

  function deployPartyToActiveWorld(leaderSession, incomingBp = null) {
    const party = getOrCreatePartyForSession(leaderSession);
    if (party.leaderId !== leaderSession.id) {
      sendJson(leaderSession.ws, { type: "toast", text: "Only the squad leader can deploy!", color: "#f59e0b" });
      return;
    }

    if (incomingBp) {
      leaderSession.acc.profile.blueprint = sanitizeBlueprint(
        incomingBp, leaderSession.acc.profile.blueprint, leaderSession.acc.profile.unlockedParts
      );
      markDirty();
    }

    const bp = leaderSession.acc.profile.blueprint;
    const wStats = computeWalkerStats(bp);
    if (!wStats.canDeploy) {
      sendJson(leaderSession.ws, { type: "toast", text: `⚙ Walker not ready: ${wStats.issues[0]}`, color: "#ef4444" });
      return;
    }

    if (!activeWorld) rotateWorlds(Date.now());
    const w = activeWorld;
    const footprint = getWalkerFootprint(bp);
    const sp = findClearSpawnInWorld(w, footprint.collisionRadius);
    const walkerId = `wk_${nextWalkerSeq++}`;

    const moduleHps = {};
    for (const m of (bp.modules || [])) {
      const spec = PARTS[m.partId];
      if (spec) moduleHps[m.uid] = spec.hp;
    }

    const walkerObj = {
      id: walkerId,
      ownerName: leaderSession.acc.name,
      blueprint: JSON.parse(JSON.stringify(bp)),
      footprint,
      moduleHps,
      stationUsers: new Map(),
      crewIds: new Set(),
      x: sp.x,
      y: getDesertHeight(sp.x, sp.z, w.seed),
      z: sp.z,
      yaw: 0,
      throttle: 0,
      helmTurn: 0,
      helmStrafe: 0,
      vFwd: 0,
      vStrafe: 0,
      lastBumpAt: 0,
      // Extraction (2 min) or Emergency Retreat (1 min) timer state on the Walker!
      exitTimer: null // { mode: "extract" | "retreat", startedAt, durationSec, endsAt }
    };
    w.walkers.set(walkerId, walkerObj);

    const worldLayoutPayload = {
      worldId: w.id,
      worldSeed: w.seed,
      extractions: w.extractions,
      villages: w.villages,
      buildings: w.buildings,
      obstacles: w.obstacles,
      crates: Array.from(w.crates.values()).filter((c) => !c.looted)
    };

    let idx = 0;
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      ms.worldId = w.id;
      ms.walkerId = walkerId;
      ms.acc.profile.stats.expeditions = (ms.acc.profile.stats.expeditions || 0) + 1;
      walkerObj.crewIds.add(ms.id);

      w.players.set(ms.id, {
        id: ms.id,
        name: ms.acc.name,
        homeWalkerId: walkerId,
        onWalkerId: walkerId, // null when walking on desert ground!
        lx: (idx - 0.5) * 1.4,
        ly: 0,
        lz: 0.4,
        wx: sp.x,
        wy: walkerObj.y,
        wz: sp.z,
        yaw: 0,
        spd: 0,
        hp: 100,
        weapon: "sniper",
        stationUid: null,
        stationType: null,
        lastFireAt: 0,
        lootBag: emptyLootBag()
      });
      idx++;
    }

    markDirty();
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      sendProfileSync(ms);
      sendJson(ms.ws, {
        type: "expedition_enter",
        walkerId,
        blueprint: walkerObj.blueprint,
        world: worldLayoutPayload
      });
      sendJson(ms.ws, {
        type: "toast",
        text: `🏜 Entered Desert ${w.id}! Loot villages & destroy Fortress Bots — extract at green beacons (2:00 stopped) to keep loot!`,
        color: "#facc15"
      });
    }
    ensureLoop();
  }

  // --- WORLD SIMULATION TICK (RUNS FOR ACTIVE + CLOSING WORLD) ---
  function tickSingleWorld(w, now, dt) {
    if (!w) return;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 32;

    // 1. Check 5-Minute Closing Sandstorm Trigger
    if (w.closing && !w.stormActive && now >= w.stormAt) {
      w.stormActive = true;
      w.stormStartedAt = now;
      broadcastToWorld(w, {
        type: "toast",
        text: "🌪 LETHAL SANDSTORM HAS ARRIVED! Taking heavy storm damage — extract immediately!",
        color: "#ef4444"
      });
    }

    // 2. Step Armored Fortress Bot Walkers (Patrol, Solid Collision, Cannon Combat!)
    for (const bot of w.bots.values()) {
      if (!bot.alive) continue;

      // Pick nearest player walker within 155 units as combat target
      let targetW = null, bestD = 155;
      for (const pw of w.walkers.values()) {
        const d = Math.hypot(pw.x - bot.x, pw.z - bot.z);
        if (d < bestD) { bestD = d; targetW = pw; }
      }

      let desiredX = bot.patrolX, desiredZ = bot.patrolZ;
      if (targetW && bestD > 55) {
        desiredX = targetW.x; desiredZ = targetW.z;
      } else if (now >= bot.nextPatrolAt || Math.hypot(bot.patrolX - bot.x, bot.patrolZ - bot.z) < 18) {
        bot.nextPatrolAt = now + 9000 + Math.random() * 7000;
        const ang = Math.random() * Math.PI * 2;
        const rad = 280 + Math.random() * 240; // Patrol outer frontier only
        bot.patrolX = Math.cos(ang) * rad;
        bot.patrolZ = Math.sin(ang) * rad;
        desiredX = bot.patrolX; desiredZ = bot.patrolZ;
      }

      const dx = desiredX - bot.x, dz = desiredZ - bot.z;
      const dist = Math.hypot(dx, dz);
      const targetYaw = Math.atan2(-dx, -dz); // Forward = -Z
      const yawDiff = wrapAngle(targetYaw - bot.yaw);
      bot.yaw = wrapAngle(bot.yaw + Math.max(-0.55 * dt, Math.min(0.55 * dt, yawDiff)));
      bot.vFwd = (targetW && bestD < 62) ? 0 : Math.min(11.5, dist * 0.35);

      bot.x += (-Math.sin(bot.yaw)) * bot.vFwd * dt;
      bot.z += (-Math.cos(bot.yaw)) * bot.vFwd * dt;

      // Bot solid collision with rocks & village buildings
      for (const o of w.obstacles) {
        const ox = bot.x - o.x, oz = bot.z - o.z, md = bot.radius + o.radius;
        const d2 = ox * ox + oz * oz;
        if (d2 < md * md) { const d = Math.sqrt(d2) || 0.01; bot.x = o.x + (ox / d) * md; bot.z = o.z + (oz / d) * md; }
      }
      for (const b of w.buildings) {
        const bx = bot.x - b.x, bz = bot.z - b.z, md = bot.radius + b.radius;
        const d2 = bx * bx + bz * bz;
        if (d2 < md * md) { const d = Math.sqrt(d2) || 0.01; bot.x = b.x + (bx / d) * md; bot.z = b.z + (bz / d) * md; }
      }
      bot.y = getDesertHeight(bot.x, bot.z, w.seed);

      // Bot Fortress Fires Cannon at nearby player Walker every ~4.2s!
      if (targetW && bestD < 145 && now >= bot.nextFireAt) {
        bot.nextFireAt = now + 4200 + Math.random() * 1400;
        const aimYaw = Math.atan2(-(targetW.x - bot.x), -(targetW.z - bot.z));
        broadcastToWorld(w, {
          type: "cannon_fired",
          wx: bot.x, wy: bot.y + ODNR_CONFIG.deckHeight + 3.2, wz: bot.z,
          aimYaw, aimPitch: 0.08, isBot: true
        });
        // Splash damage to crew on that walker if close
        if (bestD < 145) {
          for (const cid of targetW.crewIds) {
            const ps = w.players.get(cid);
            if (ps) ps.hp = Math.max(0, ps.hp - 12);
          }
        }
      }
    }

    // 3. Step Player Walkers (Autonomous Helm, Solid Collisions, Extraction/Retreat Timers!)
    for (const wk of w.walkers.values()) {
      const st = computeWalkerStats(wk.blueprint, wk.moduleHps);

      const targetFwd = st.maxSpeed > 0 ? (wk.throttle / 3.0) * st.maxSpeed : 0;
      const targetStrafe = st.maxSpeed > 0 ? wk.helmStrafe * st.maxSpeed * 0.62 : 0;
      const accel = 16 * dt;
      wk.vFwd += Math.max(-accel, Math.min(accel, targetFwd - wk.vFwd));
      wk.vStrafe += Math.max(-accel, Math.min(accel, targetStrafe - wk.vStrafe));

      if (st.maxSpeed > 0 && Math.abs(wk.helmTurn) > 0.01) {
        wk.yaw = wrapAngle(wk.yaw - wk.helmTurn * st.turnRate * dt);
      }

      const vx = (-Math.sin(wk.yaw)) * wk.vFwd + (Math.cos(wk.yaw)) * wk.vStrafe;
      const vz = (-Math.cos(wk.yaw)) * wk.vFwd + (-Math.sin(wk.yaw)) * wk.vStrafe;
      wk.x += vx * dt;
      wk.z += vz * dt;

      // Solid Collisions: Desert Rocks, Village Buildings & Fortress Bots!
      const wRad = wk.footprint.collisionRadius;
      let collided = false;
      const resolveCircle = (cx, cz, cr) => {
        const dx = wk.x - cx, dz = wk.z - cz, md = wRad + cr;
        const d2 = dx * dx + dz * dz;
        if (d2 < md * md) {
          const d = Math.sqrt(d2) || 0.001;
          const nx = dx / d, nz = dz / d;
          wk.x = cx + nx * md;
          wk.z = cz + nz * md;
          if (vx * nx + vz * nz < 0) { wk.vFwd *= 0.62; wk.vStrafe *= 0.62; }
          collided = true;
        }
      };

      for (let i = 0; i < w.obstacles.length; i++) resolveCircle(w.obstacles[i].x, w.obstacles[i].z, w.obstacles[i].radius);
      for (let i = 0; i < w.buildings.length; i++) resolveCircle(w.buildings[i].x, w.buildings[i].z, w.buildings[i].radius);
      for (const bot of w.bots.values()) { if (bot.alive) resolveCircle(bot.x, bot.z, bot.radius); }

      if (collided && (now - wk.lastBumpAt) > 650 && Math.hypot(wk.vFwd, wk.vStrafe) > 2.5) {
        wk.lastBumpAt = now;
        for (const cid of wk.crewIds) { const ms = sessions.get(cid); if (ms) sendJson(ms.ws, { type: "sfx", k: "bump" }); }
      }

      const rDist = Math.hypot(wk.x, wk.z);
      if (rDist > halfWorld) { wk.x = (wk.x / rDist) * halfWorld; wk.z = (wk.z / rDist) * halfWorld; }
      wk.y = getDesertHeight(wk.x, wk.z, w.seed);

      // Check Extraction (2 min) or Emergency Retreat (1 min) Timer: MUST STAY STOPPED!
      if (wk.exitTimer) {
        const moving = Math.hypot(wk.vFwd, wk.vStrafe) > 0.75 || Math.abs(wk.throttle) > 0.08 || Math.abs(wk.helmStrafe) > 0.08 || Math.abs(wk.helmTurn) > 0.08;
        const stillInZone = wk.exitTimer.mode !== "extract" || w.extractions.some((ex) => Math.hypot(wk.x - ex.x, wk.z - ex.z) <= ex.radius + 4);

        if (moving || !stillInZone) {
          const cancelledMode = wk.exitTimer.mode;
          wk.exitTimer = null;
          for (const cid of wk.crewIds) {
            const ms = sessions.get(cid);
            if (ms) sendJson(ms.ws, {
              type: "toast",
              text: cancelledMode === "extract"
                ? "⚠ Extraction CANCELLED — the Walker moved! Keep it completely stopped for 2:00."
                : "⚠ Hangar return CANCELLED — the Walker moved! Keep it completely stopped for 1:00.",
              color: "#ef4444"
            });
          }
        } else if (now >= wk.exitTimer.endsAt) {
          const keepLoot = wk.exitTimer.mode === "extract";
          wk.exitTimer = null;
          for (const cid of Array.from(wk.crewIds)) {
            const ms = sessions.get(cid);
            if (ms) {
              sendJson(ms.ws, {
                type: "toast",
                text: keepLoot
                  ? "✅ EXTRACTION COMPLETE! All scavenged scrap & rare parts secured in your Hangar!"
                  : "🏁 Emergency return complete. Expedition loot was left behind in the desert.",
                color: keepLoot ? "#4ade80" : "#f59e0b"
              });
              exitPlayerToHangar(ms, keepLoot);
            }
          }
        }
      }
    }

    // 4. Step Players (On Walker Deck/Roof OR On Desert Floor + Sandstorm Damage!)
    for (const [sid, pState] of Array.from(w.players.entries())) {
      const ms = sessions.get(sid);
      if (!ms) continue;
      const inp = ms.input || {};
      const curW = pState.onWalkerId ? w.walkers.get(pState.onWalkerId) : null;

      // Lethal Sandstorm Damage if world storm is active!
      if (w.stormActive) {
        pState.hp = Math.max(0, pState.hp - 9.0 * dt);
      }

      // Death check -> Return to Hangar losing ALL expedition loot!
      if (pState.hp <= 0) {
        sendJson(ms.ws, { type: "toast", text: "☠ You died in the desert! Returned to Hangar — all expedition loot was lost.", color: "#ef4444" });
        exitPlayerToHangar(ms, false);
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
        // Walking freely on Deck Panels OR Roofs (local coordinates)
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;
        const lyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;
        pState.spd = 0;
        if (fwd !== 0 || str !== 0) {
          const len = Math.hypot(fwd, str);
          const nf = fwd / len, ns = str / len;
          const dlx = (-Math.sin(lyaw) * nf + Math.cos(lyaw) * ns) * spd * dt;
          const dlz = (-Math.cos(lyaw) * nf - Math.sin(lyaw) * ns) * spd * dt;
          const panels = curW.footprint.panels;
          if (isPointOnWalkableSurface(pState.lx + dlx, pState.ly, pState.lz + dlz, panels)) {
            pState.lx += dlx; pState.lz += dlz;
          } else if (isPointOnWalkableSurface(pState.lx + dlx, pState.ly, pState.lz, panels)) {
            pState.lx += dlx;
          } else if (isPointOnWalkableSurface(pState.lx, pState.ly, pState.lz + dlz, panels)) {
            pState.lz += dlz;
          }
          pState.spd = spd;
        }
        pState.yaw = lyaw;
        pState.weapon = inp.weapon || pState.weapon;

        // Keep world position mirrored for proximity/damage checks
        const c = Math.cos(curW.yaw), sn = Math.sin(curW.yaw);
        pState.wx = curW.x + pState.lx * c + pState.lz * sn;
        pState.wz = curW.z - pState.lx * sn + pState.lz * c;
        pState.wy = curW.y + ODNR_CONFIG.deckHeight + pState.ly;
      } else {
        // WALKING ON FOOT ON THE DESERT FLOOR (after descending a Boarding Ladder!)
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;
        const wyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;
        pState.spd = 0;
        if (fwd !== 0 || str !== 0) {
          const len = Math.hypot(fwd, str);
          const nf = fwd / len, ns = str / len;
          pState.wx += (-Math.sin(wyaw) * nf + Math.cos(wyaw) * ns) * spd * dt;
          pState.wz += (-Math.cos(wyaw) * nf - Math.sin(wyaw) * ns) * spd * dt;
          pState.spd = spd;

          // Keep on-foot player out of solid rock/building centers
          for (const o of w.obstacles) {
            const dx = pState.wx - o.x, dz = pState.wz - o.z, md = o.radius + 0.8;
            if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = o.x + (dx / d) * md; pState.wz = o.z + (dz / d) * md; }
          }
          for (const b of w.buildings) {
            const dx = pState.wx - b.x, dz = pState.wz - b.z, md = b.radius * 0.72;
            if (dx * dx + dz * dz < md * md) { const d = Math.hypot(dx, dz) || 0.01; pState.wx = b.x + (dx / d) * md; pState.wz = b.z + (dz / d) * md; }
          }
          const r = Math.hypot(pState.wx, pState.wz);
          if (r > halfWorld) { pState.wx = (pState.wx / r) * halfWorld; pState.wz = (pState.wz / r) * halfWorld; }
        }
        pState.wy = getDesertHeight(pState.wx, pState.wz, w.seed);
        pState.yaw = wyaw;
        pState.weapon = inp.weapon || pState.weapon;
      }
    }

    // 5. Stream Live Frame to Every Player in this World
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
    for (const pState of w.players.values()) {
      playersOut.push({
        id: pState.id, name: pState.name,
        onWalkerId: pState.onWalkerId,
        lx: Math.round(pState.lx * 100) / 100, ly: Math.round(pState.ly * 100) / 100, lz: Math.round(pState.lz * 100) / 100,
        wx: Math.round(pState.wx * 100) / 100, wy: Math.round(pState.wy * 100) / 100, wz: Math.round(pState.wz * 100) / 100,
        yaw: Math.round(pState.yaw * 1000) / 1000, spd: Math.round(pState.spd),
        hp: Math.round(pState.hp), weapon: pState.weapon,
        stationUid: pState.stationUid, stationType: pState.stationType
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

      sendJson(ms.ws, {
        type: "exp_frame",
        worldId: w.id,
        worldClosing: w.closing,
        stormActive: w.stormActive,
        worldTimerSec,
        walker: {
          id: myWk.id,
          x: Math.round(myWk.x * 100) / 100, y: Math.round(myWk.y * 100) / 100, z: Math.round(myWk.z * 100) / 100,
          yaw: Math.round(myWk.yaw * 1000) / 1000,
          throttle: Math.round(myWk.throttle * 100) / 100,
          helmTurn: Math.round(myWk.helmTurn * 100) / 100,
          helmStrafe: Math.round(myWk.helmStrafe * 100) / 100,
          vFwd: Math.round(myWk.vFwd * 10) / 10, vStrafe: Math.round(myWk.vStrafe * 10) / 10
        },
        smokeColor: st.smokeColor,
        maxSpeed: st.maxSpeed,
        canDeploy: st.canDeploy,
        inExtractZone,
        exitStatus,
        lootBag: pState.lootBag,
        bots: botsOut,
        players: playersOut
      });
    }
  }

  function serverTick() {
    const now = Date.now();
    // 10-minute procedural world rotation check
    if (activeWorld && now >= activeWorld.nextRotateAt) {
      rotateWorlds(now);
    }

    const totalPlayers = (activeWorld ? activeWorld.players.size : 0) + (closingWorld ? closingWorld.players.size : 0);
    if (totalPlayers === 0) {
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      return;
    }

    const dt = 1 / TICK_RATE;
    tickSingleWorld(activeWorld, now, dt);
    tickSingleWorld(closingWorld, now, dt);
  }

  function ensureLoop() {
    if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS);
  }

  function damageBot(w, botId, dmg, attackerSession) {
    const bot = w.bots.get(botId);
    if (!bot || !bot.alive) return;
    bot.hp = Math.max(0, bot.hp - dmg);
    if (bot.hp <= 0) {
      bot.alive = false;
      attackerSession.acc.profile.stats.botsDestroyed = (attackerSession.acc.profile.stats.botsDestroyed || 0) + 1;
      markDirty();

      // Spawn High-Tier Bot Wreckage Loot Crate with Epic (Purple) / Golden (Legendary) Walker Part!
      const cid = `cr_bot_${w.crateSeq++}`;
      const crate = { id: cid, tier: "bot_wreck", x: Math.round(bot.x), z: Math.round(bot.z), y: getDesertHeight(bot.x, bot.z, w.seed), looted: false };
      w.crates.set(cid, crate);
      broadcastToWorld(w, { type: "crate_spawned", crate });
      broadcastToWorld(w, { type: "sfx", k: "explode" });
      broadcastToWorld(w, {
        type: "toast",
        text: `💥 FORTRESS BOT "${bot.name}" DESTROYED! Descend your ladder to loot its Wreckage Crate (Purple/Golden parts)!`,
        color: "#c084fc"
      });
    }
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        if (oldS.worldId) exitPlayerToHangar(oldS, false);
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
        if (targetParty.members.size >= ODNR_CONFIG.maxSquadSize) { sendJson(ws, { type: "toast", text: "❌ Squad is full (max 4).", color: "#ef4444" }); return; }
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
        if (!spec || p.unlockedParts.includes(partId)) return;
        if (!hasScrapCost(p.scraps, spec.craft)) {
          sendJson(ws, { type: "toast", text: `Missing scrap: ${formatMissingScraps(p.scraps, spec.craft)}`, color: "#f87171" }); return;
        }
        spendScrapCost(p.scraps, spec.craft);
        p.unlockedParts.push(partId);
        markDirty();
        sendJson(ws, { type: "sfx", k: "craft" });
        sendJson(ws, { type: "toast", text: `🔨 Crafted ${spec.name}!`, color: "#4ade80" });
        sendProfileSync(s);
        return;
      }

      if (msg.type === "save_blueprint") {
        p.blueprint = sanitizeBlueprint(msg.blueprint, p.blueprint, p.unlockedParts);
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

      // --- IN-EXPEDITION ACTIONS ---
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

      // CLIMB UP / DOWN LADDERS (DECK <-> DESERT FLOOR & DECK <-> ROOF!)
      if (msg.type === "use_ladder") {
        if (!homeWk) return;
        const modUid = String(msg.modUid || "");
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === modUid);
        if (!mod) return;
        const spec = PARTS[mod.partId];
        if (!spec || spec.category !== "ladder") return;
        const mp = getModulePos(mod);

        if (spec.ladderType === "interior") {
          // Climb between Deck (y=0) and Roof/2nd floor (y=wallHeight)
          if (!pState.onWalkerId) return;
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 5.5) return;
          pState.ly = pState.ly < 1.6 ? ODNR_CONFIG.wallHeight : 0;
          sendJson(ws, { type: "sfx", k: "ladder" });
          sendJson(ws, { type: "toast", text: pState.ly > 1 ? "🪜 Climbed up to the Roof Deck!" : "🪜 Climbed down to the Main Deck!", color: "#facc15" });
          return;
        }

        // BOARDING LADDER: Descend to Desert Ground OR Climb back up onto Walker Deck!
        const c = Math.cos(homeWk.yaw), sn = Math.sin(homeWk.yaw);
        const ladWx = homeWk.x + mp.lx * c + mp.lz * sn;
        const ladWz = homeWk.z - mp.lx * sn + mp.lz * c;

        if (pState.onWalkerId) {
          if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.5) {
            sendJson(ws, { type: "toast", text: "Walk closer to the Boarding Ladder to descend!", color: "#f59e0b" }); return;
          }
          releasePlayerStation(homeWk, pState);
          pState.onWalkerId = null;
          // Drop safely slightly outside the ladder edge on the sand
          const outDirX = Math.cos(homeWk.yaw) * (mp.lx >= 0 ? 1 : -1);
          const outDirZ = -Math.sin(homeWk.yaw) * (mp.lx >= 0 ? 1 : -1);
          pState.wx = ladWx + outDirX * 2.2;
          pState.wz = ladWz + outDirZ * 2.2;
          pState.wy = getDesertHeight(pState.wx, pState.wz, w.seed);
          sendJson(ws, { type: "sfx", k: "ladder" });
          sendJson(ws, { type: "toast", text: "🪜 Descended to the desert floor! Explore villages & loot crates with [F].", color: "#4ade80" });
        } else {
          if (Math.hypot(pState.wx - ladWx, pState.wz - ladWz) > 10.5) {
            sendJson(ws, { type: "toast", text: "Walk closer to your Boarding Ladder to climb back up!", color: "#f59e0b" }); return;
          }
          pState.onWalkerId = homeWk.id;
          pState.lx = mp.lx * 0.78;
          pState.ly = 0;
          pState.lz = mp.lz;
          sendJson(ws, { type: "sfx", k: "ladder" });
          sendJson(ws, { type: "toast", text: "🪜 Climbed back aboard your Walker!", color: "#facc15" });
        }
        return;
      }

      // LOOT DESERT CRATES (VILLAGES, DUNES & BOT WRECKAGES!)
      if (msg.type === "loot_crate") {
        const cid = String(msg.crateId || "");
        const crate = w.crates.get(cid);
        if (!crate || crate.looted) return;
        if (Math.hypot(pState.wx - crate.x, pState.wz - crate.z) > 11.0) {
          sendJson(ws, { type: "toast", text: "Descend your ladder and walk closer to loot that crate!", color: "#f59e0b" }); return;
        }
        crate.looted = true;
        const loot = rollLootForCrate(crate.tier);
        mergeLootIntoBag(pState.lootBag, loot);
        broadcastToWorld(w, { type: "crate_looted", crateId: cid });
        sendJson(ws, { type: "sfx", k: "loot" });

        const scrapSummary = Object.entries(loot.scraps).filter(([, q]) => q > 0).map(([k, q]) => `+${q} ${k}`).join(", ");
        const partSummary = loot.parts.map((pid) => `★ ${PARTS[pid]?.name} [${RARITIES[PARTS[pid]?.rarity]?.name}]`).join(" ");
        sendJson(ws, {
          type: "toast",
          text: `📦 Looted: ${scrapSummary}${partSummary ? " | " + partSummary : ""} (Extract to keep!)`,
          color: partSummary ? "#facc15" : "#4ade80"
        });
        return;
      }

      // TAKE / RELEASE HELM OR CANNON ([F] WHEN CLOSE & LOOKING!)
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
        if (!mod) return;
        const spec = PARTS[mod.partId];
        if (!spec || (spec.category !== "helm" && spec.category !== "cannon")) return;
        const mp = getModulePos(mod);
        if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.8 || Math.abs(pState.ly - mp.ly) > 2.2) return;
        const occ = homeWk.stationUsers.get(modUid);
        if (occ && occ !== s.id) { sendJson(ws, { type: "toast", text: "Station already occupied!", color: "#f59e0b" }); return; }

        homeWk.stationUsers.set(modUid, s.id);
        pState.stationUid = modUid;
        pState.stationType = spec.category;
        const rot = mod.rotRad || 0;
        pState.lx = mp.lx + Math.sin(rot) * 1.15;
        pState.ly = mp.ly;
        pState.lz = mp.lz + Math.cos(rot) * 1.15;
        pState.yaw = rot;
        sendJson(ws, { type: "sfx", k: "helm" });
        return;
      }

      // FIRE MANNED CANNON (CAN HIT & DESTROY FORTRESS BOTS!)
      if (msg.type === "fire_cannon") {
        if (!homeWk || pState.stationType !== "cannon") return;
        const mod = (homeWk.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        const spec = mod ? PARTS[mod.partId] : null;
        if (!spec) return;
        const now = Date.now();
        if (now - pState.lastFireAt < (spec.reloadSec || 2.2) * 1000) return;
        pState.lastFireAt = now;

        const mp = getModulePos(mod);
        const c = Math.cos(homeWk.yaw), sn = Math.sin(homeWk.yaw);
        const wx = homeWk.x + mp.lx * c + mp.lz * sn;
        const wz = homeWk.z - mp.lx * sn + mp.lz * c;
        const wy = homeWk.y + ODNR_CONFIG.deckHeight + mp.ly + 1.4;

        broadcastToWorld(w, {
          type: "cannon_fired",
          wx, wy, wz,
          aimYaw: Number(msg.aimYaw) || 0,
          aimPitch: Number(msg.aimPitch) || 0,
          isBot: false
        });

        // Ray-sphere hit check against Fortress Bots along player's aim vector
        const aimY = Number(msg.aimYaw) || 0;
        const dx = -Math.sin(aimY), dz = -Math.cos(aimY);
        for (const bot of w.bots.values()) {
          if (!bot.alive) continue;
          const bx = bot.x - wx, bz = bot.z - wz;
          const proj = bx * dx + bz * dz;
          if (proj < 5 || proj > (spec.range || 240)) continue;
          const perp = Math.abs(bx * (-dz) + bz * dx);
          if (perp <= bot.radius + 4.5) {
            damageBot(w, bot.id, spec.damage || 65, s);
            sendJson(ws, { type: "toast", text: `🎯 Direct Cannon Hit on ${bot.name}! (${Math.round(bot.hp)}/${bot.maxHp} HP)`, color: "#facc15" });
            break;
          }
        }
        return;
      }

      // ON-FOOT / DECK SNIPER OR PISTOL SHOT AGAINST FORTRESS BOTS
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

      // START 2-MINUTE EXTRACTION (ONLY INSIDE EXTRACTION POINT, WALKER MUST BE STOPPED!)
      if (msg.type === "start_extract") {
        if (!homeWk) return;
        const inZone = w.extractions.some((ex) => Math.hypot(homeWk.x - ex.x, homeWk.z - ex.z) <= ex.radius);
        if (!inZone) {
          sendJson(ws, { type: "toast", text: "📍 Drive your Walker inside a green Extraction Point to extract with your loot!", color: "#f59e0b" });
          return;
        }
        const moving = Math.hypot(homeWk.vFwd, homeWk.vStrafe) > 0.75 || Math.abs(homeWk.throttle) > 0.08 || Math.abs(homeWk.helmStrafe) > 0.08 || Math.abs(homeWk.helmTurn) > 0.08;
        if (moving) {
          sendJson(ws, { type: "toast", text: "⚠ Bring your Walker to a FULL STOP at the Helm [X] before starting Extraction!", color: "#ef4444" });
          return;
        }
        const now = Date.now();
        homeWk.exitTimer = {
          mode: "extract",
          startedAt: now,
          durationSec: ODNR_CONFIG.extractDurationSec,
          endsAt: now + ODNR_CONFIG.extractDurationSec * 1000
        };
        sendJson(ws, { type: "sfx", k: "extract" });
        for (const cid of homeWk.crewIds) {
          const ms = sessions.get(cid);
          if (ms) sendJson(ms.ws, { type: "toast", text: "🟢 EXTRACTION STARTED (2:00)! Keep the Walker completely stopped to secure all loot!", color: "#4ade80" });
        }
        return;
      }

      // START 1-MINUTE EMERGENCY RETURN (OUTSIDE EXTRACTION POINT — LOSES ALL LOOT, MUST STAY STOPPED!)
      if (msg.type === "start_emergency_retreat") {
        if (!homeWk) return;
        const moving = Math.hypot(homeWk.vFwd, homeWk.vStrafe) > 0.75 || Math.abs(homeWk.throttle) > 0.08 || Math.abs(homeWk.helmStrafe) > 0.08 || Math.abs(homeWk.helmTurn) > 0.08;
        if (moving) {
          sendJson(ws, { type: "toast", text: "⚠ Stop the Walker completely at the Helm [X] before initiating Hangar return!", color: "#ef4444" });
          return;
        }
        const now = Date.now();
        homeWk.exitTimer = {
          mode: "retreat",
          startedAt: now,
          durationSec: ODNR_CONFIG.retreatDurationSec,
          endsAt: now + ODNR_CONFIG.retreatDurationSec * 1000
        };
        sendJson(ws, { type: "sfx", k: "helm" });
        for (const cid of homeWk.crewIds) {
          const ms = sessions.get(cid);
          if (ms) sendJson(ms.ws, { type: "toast", text: "⏳ Emergency Hangar return started (1:00). Do NOT move the Walker! Expedition loot will NOT be kept.", color: "#f59e0b" });
        }
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._odnrId);
      if (s) {
        if (s.worldId) exitPlayerToHangar(s, false);
        leaveParty(s); sessions.delete(ws._odnrId); markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  // Periodic world rotation check, keepalive & DB persistence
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
