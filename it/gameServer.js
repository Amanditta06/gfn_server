// =========================================================================
// it/gameServer.js — IRON TIDES Authoritative 5v5 Naval Server (ES Module)
// Isolated Routes (/it, /it/ws) • PostgreSQL • Modular Drydock & Armory
// Tier ±1 Matchmaking (2-min wait + Tier-Matched AI Bots) • 15-min Battles
// WoWS Naval Physics • Submarines & Sonar • AA/CIWS • Helicopters & Jets
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  IT_CONFIG,
  HULLS,
  ENGINES,
  ARMORS,
  WEAPONS,
  AIRCRAFT,
  NAVAL_MAPS,
  NAVAL_MAP_ORDER,
  createStarterShips,
  createStarterUnlocked,
  computeShipStats,
  sanitizeShipBuild,
  resolveNavalIslandCollision,
  pointHitsNavalIsland,
  hasNavalLineOfSight
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "IT_DATA_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const DOM_SCORE_LIMIT = 1000;

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js"
]);

const BOT_SHIP_NAMES = [
  "HMS Tempest", "USS Ironclad", "INS Monsoon", "FS Mistral", "JS Kuroshio",
  "KMS Bismarck-M", "USS Trident", "HMS Sovereign", "INS Arihant", "FS Horizon",
  "JS Yamato-X", "USS Vanguard", "HMS Sentinel", "KMS Admiral", "USS SeaWolf"
];

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|IRONTIDES_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createFreshProfile() {
  return {
    credits: 1200,
    unlocked: createStarterUnlocked(),
    ships: createStarterShips(),
    selectedShipId: "ship_1",
    stats: { matches: 0, wins: 0, kills: 0, deaths: 0, captures: 0, airKills: 0 }
  };
}

// Curated valid AI warship templates spanning Tiers 1 to 10 (matched to battle Tier ±1!)
const BOT_TEMPLATES = [
  // Tier 1-2: PT Boats
  {
    hullId: "hull_pt", engineId: "eng_diesel", armorId: "arm_light",
    slots: { G0: "gun_30_auto", T0: "asw_depth", A0: "aa_mg_50" }
  },
  {
    hullId: "hull_pt", engineId: "eng_diesel", armorId: "arm_light",
    slots: { G0: "gun_57_auto", T0: "torp_heavy", A0: "aa_mg_50" }
  },
  // Tier 3-4: Corvettes & Submarines
  {
    hullId: "hull_corvette", engineId: "eng_diesel_elec", armorId: "arm_light",
    slots: { G0: "gun_57_auto", M0: "msl_harpoon", T0: "asw_depth", A0: "aa_mg_50", H0: null }
  },
  {
    hullId: "hull_corvette", engineId: "eng_turbine", armorId: "arm_steel",
    slots: { G0: "gun_57_auto", M0: "msl_harpoon", T0: "torp_asw", A0: "aa_flak_40", H0: "heli_asw" }
  },
  {
    hullId: "hull_sub", engineId: "eng_diesel_elec", armorId: "arm_steel",
    slots: { T0: "torp_heavy", T1: "torp_asw", M0: "msl_tomahawk" }
  },
  // Tier 5-6: Frigates & Upgraded Sub
  {
    hullId: "hull_frigate", engineId: "eng_diesel_elec", armorId: "arm_steel",
    slots: { G0: "gun_57_auto", M0: "msl_harpoon", M1: null, T0: "torp_asw", A0: "aa_flak_40", A1: "aa_mg_50", H0: "heli_asw" }
  },
  {
    hullId: "hull_sub", engineId: "eng_nuclear", armorId: "arm_kevlar",
    slots: { T0: "torp_supercav", T1: "torp_asw", M0: "msl_ballistic" }
  },
  // Tier 6-7: Modern Frigate & Destroyer
  {
    hullId: "hull_frigate", engineId: "eng_turbine", armorId: "arm_steel",
    slots: { G0: "gun_127_naval", M0: "msl_harpoon", M1: "msl_tomahawk", T0: "torp_asw", A0: "aa_flak_40", A1: "aa_ciws", H0: "heli_gunship" }
  },
  {
    hullId: "hull_ddg", engineId: "eng_turbine", armorId: "arm_steel",
    slots: { G0: "gun_127_naval", G1: "gun_57_auto", M0: "msl_harpoon", M1: "msl_tomahawk", T0: "torp_asw", A0: "aa_ciws", A1: "aa_flak_40", H0: "heli_asw" }
  },
  // Tier 8-9: Stealth DDG, Cruiser & Hybrid LHD
  {
    hullId: "hull_ddg", engineId: "eng_codag", armorId: "arm_kevlar",
    slots: { G0: "gun_155_dual", G1: "gun_127_naval", M0: "msl_brahmos", M1: "msl_tomahawk", T0: "torp_asw", A0: "aa_ciws", A1: "aa_sam", H0: "heli_gunship" }
  },
  {
    hullId: "hull_lhd", engineId: "eng_codag", armorId: "arm_kevlar",
    slots: { G0: "gun_57_auto", M0: "msl_harpoon", A0: "aa_ciws", A1: "aa_flak_40", W0: "jet_rocket", W1: "heli_asw" }
  },
  {
    hullId: "hull_cruiser", engineId: "eng_nuclear", armorId: "arm_kevlar",
    slots: { G0: "gun_155_dual", G1: "gun_127_naval", M0: "msl_brahmos", M1: "msl_tomahawk", M2: "msl_harpoon", T0: "torp_asw", A0: "aa_sam", A1: "aa_ciws", A2: "aa_flak_40", H0: "heli_gunship" }
  },
  // Tier 9-10: Flagship Railgun Cruiser & Supercarrier CVN
  {
    hullId: "hull_cruiser", engineId: "eng_nuclear", armorId: "arm_reactive",
    slots: { G0: "gun_railgun", G1: "gun_155_dual", M0: "msl_ballistic", M1: "msl_brahmos", M2: "msl_tomahawk", T0: "torp_asw", A0: "aa_sam", A1: "aa_ciws", A2: "aa_sam", H0: "heli_recon" }
  },
  {
    hullId: "hull_cvn", engineId: "eng_nuclear", armorId: "arm_kevlar",
    slots: { M0: "msl_harpoon", A0: "aa_ciws", A1: "aa_ciws", A2: "aa_sam", A3: "aa_flak_40", W0: "jet_asm", W1: "jet_torp", W2: "jet_cap" }
  }
].map((tpl) => ({ tpl, stats: computeShipStats(tpl) }));

function pickTierMatchedBotBuild(targetTier, team, botNum) {
  const spread = IT_CONFIG.tierSpread || 1;
  let cands = BOT_TEMPLATES.filter((b) => b.stats.valid && Math.abs(b.stats.tier - targetTier) <= spread);
  if (cands.length === 0) {
    // Fallback to closest valid templates
    cands = BOT_TEMPLATES
      .filter((b) => b.stats.valid)
      .sort((a, b) => Math.abs(a.stats.tier - targetTier) - Math.abs(b.stats.tier - targetTier))
      .slice(0, 3);
  }
  const chosen = cands[Math.floor(Math.random() * cands.length)] || BOT_TEMPLATES[0];
  const paint = team === "blue" ? "#475569" : "#3f3f46";
  const accent = team === "blue" ? "#38bdf8" : "#f43f5e";
  const name = BOT_SHIP_NAMES[botNum % BOT_SHIP_NAMES.length];
  return {
    id: `bot_ship_${botNum}`,
    name,
    hullId: chosen.tpl.hullId,
    engineId: chosen.tpl.engineId,
    armorId: chosen.tpl.armorId,
    paint,
    accent,
    slots: JSON.parse(JSON.stringify(chosen.tpl.slots))
  };
}

function createShipWeaponsRuntime(stats) {
  const guns = [], missiles = [], torps = [], aa = [], airWings = [];
  for (const eq of (stats.equipped || [])) {
    if (eq.isAir) {
      airWings.push({
        slotKey: eq.slotKey,
        slotType: eq.slotType,
        airId: eq.def.id,
        def: eq.def,
        slot: eq.slot,
        readyAt: 0,
        activeSquadId: null
      });
    } else if (eq.slotType === "aa") {
      aa.push({
        slotKey: eq.slotKey,
        weaponId: eq.def.id,
        def: eq.def,
        slot: eq.slot,
        nextFireAt: 0,
        burstLeft: eq.def.burstShots || 6,
        cooldownEndAt: 0
      });
    } else {
      const rec = {
        slotKey: eq.slotKey,
        slotType: eq.slotType,
        weaponId: eq.def.id,
        def: eq.def,
        slot: eq.slot,
        nextFireAt: 0
      };
      if (eq.slotType === "gun") guns.push(rec);
      else if (eq.slotType === "missile") missiles.push(rec);
      else if (eq.slotType === "torp") torps.push(rec);
    }
  }
  return { guns, missiles, torps, aa, airWings };
}

export function attachIronTides(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  const queues = {
    domination: [], // Each entry: { sessionId, tier, mapPref, joinedAt }
    tdm: []
  };
  const matches = new Map();

  let nextSessionId = 1;
  let nextMatchSeq = 1;
  let nextEntityId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  // ==================== POSTGRESQL PERSISTENCE ====================
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false; saveInFlight = true;
    try {
      const payload = { version: 1, accounts: Array.from(accounts.values()) };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[IRON TIDES] DB save error:", e.message);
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
      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const base = createFreshProfile();
        const pr = Object.assign(base, a.profile || {});
        const baseUnl = createStarterUnlocked();
        pr.unlocked = {
          hulls:   Array.from(new Set([...baseUnl.hulls,   ...(a.profile?.unlocked?.hulls || [])])),
          engines: Array.from(new Set([...baseUnl.engines, ...(a.profile?.unlocked?.engines || [])])),
          armors:  Array.from(new Set([...baseUnl.armors,  ...(a.profile?.unlocked?.armors || [])])),
          weapons: Array.from(new Set([...baseUnl.weapons, ...(a.profile?.unlocked?.weapons || [])])),
          air:     Array.from(new Set([...baseUnl.air,     ...(a.profile?.unlocked?.air || [])]))
        };
        const starters = createStarterShips();
        const rawShips = Array.isArray(a.profile?.ships) && a.profile.ships.length === 3
          ? a.profile.ships
          : starters;
        pr.ships = rawShips.map((s, i) => sanitizeShipBuild(s, starters[i], pr.unlocked));
        pr.selectedShipId = pr.ships.some((s) => s.id === pr.selectedShipId)
          ? pr.selectedShipId
          : pr.ships[0].id;
        pr.stats = Object.assign(base.stats, a.profile?.stats || {});
        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          profile: pr
        });
      }
      console.log(`[IRON TIDES] Loaded ${accounts.size} captain accounts.`);
    } catch (e) {
      console.error("[IRON TIDES] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 3100);

  // ==================== ISOLATED HTTP ROUTES (/it) ====================
  app.get("/it", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/it/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/it/health", (req, res) => {
    res.json({
      status: "ok",
      game: "IRON TIDES",
      online: sessions.size,
      activeMatches: matches.size,
      queueDomination: queues.domination.length,
      queueTdm: queues.tdm.length
    });
  });
  app.get("/it/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  // ==================== SAFE MULTI-PATH WEBSOCKET UPGRADE (/it/ws) ====================
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/it/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  // ==================== PROFILE & TIER ±1 MATCHMAKING QUEUE ====================
  function sendProfileSync(session) {
    const p = session.acc.profile;
    sendJson(session.ws, {
      type: "profile_sync",
      name: session.acc.name,
      credits: p.credits,
      unlocked: p.unlocked,
      ships: p.ships,
      selectedShipId: p.selectedShipId,
      stats: p.stats,
      onlineCount: sessions.size,
      activeMatches: matches.size
    });
  }

  function getSelectedShipForSession(session) {
    const p = session.acc.profile;
    return p.ships.find((s) => s.id === p.selectedShipId) || p.ships[0];
  }

  function removeFromAllQueues(session) {
    if (!session.queueMode) return;
    const list = queues[session.queueMode];
    if (Array.isArray(list)) {
      queues[session.queueMode] = list.filter((e) => e.sessionId !== session.id);
    }
    session.queueMode = null;
    sendJson(session.ws, { type: "queue_left" });
  }

  function getCompatibleEntries(mode, anchorEntry) {
    const list = queues[mode] || [];
    const spread = IT_CONFIG.tierSpread || 1;
    return list.filter((e) => Math.abs(e.tier - anchorEntry.tier) <= spread);
  }

  function broadcastQueueStatuses(mode, now) {
    const list = queues[mode] || [];
    for (const entry of list) {
      const ms = sessions.get(entry.sessionId);
      if (!ms) continue;
      const compat = getCompatibleEntries(mode, entry);
      const oldestJoined = compat.reduce((min, e) => Math.min(min, e.joinedAt), entry.joinedAt);
      const elapsed = Math.max(0, Math.floor((now - oldestJoined) / 1000));
      const remainingSec = Math.max(0, IT_CONFIG.queueMaxWaitSec - elapsed);
      sendJson(ms.ws, {
        type: "queue_status",
        mode,
        tier: entry.tier,
        minTier: Math.max(1, entry.tier - IT_CONFIG.tierSpread),
        maxTier: Math.min(10, entry.tier + IT_CONFIG.tierSpread),
        playersInQueue: compat.length,
        needed: IT_CONFIG.teamSize * 2,
        remainingSec
      });
    }
  }

  // ==================== PARTICIPANT & MATCH CREATION ====================
  function createNavalParticipant(id, sessionId, name, isBot, team, slotIdx, shipBuild, mapDef) {
    const stats = computeShipStats(shipBuild);
    const spawns = team === "blue" ? mapDef.blueSpawns : mapDef.redSpawns;
    const sp = spawns[slotIdx % spawns.length] || { x: team === "blue" ? -520 : 520, z: 0 };
    const startYaw = team === "blue" ? -Math.PI * 0.5 : Math.PI * 0.5;
    const wRt = createShipWeaponsRuntime(stats);

    return {
      id,
      sessionId,
      name,
      isBot,
      team,
      slotIdx,
      build: JSON.parse(JSON.stringify(shipBuild)),
      stats,
      tier: stats.tier,
      alive: true,
      spectateTargetId: null,
      kills: 0,
      deaths: 0,
      captures: 0,
      airKills: 0,
      damageDealt: 0,
      // World of Warships physical state
      x: sp.x,
      y: 0,
      z: sp.z,
      speed: 0,
      throttle: 0,          // -1 (Rev), 0 (Stop), 1..4 (Ahead)
      rudder: 0,            // -1 (Port) .. +1 (Starboard)
      rudderTarget: 0,
      yaw: startYaw,
      turretYaw: startYaw,
      // Submarine state
      isSub: stats.isSub,
      depth: 0,
      targetDepth: 0,       // 0 (Surface), -7.5 (Periscope), -18 (Deep)
      battery: IT_CONFIG.subBatteryMax,
      sonarPingUntil: 0,
      sonarCdUntil: 0,
      spottedUntil: 0,
      // Combat vitals
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      repairCdUntil: 0,
      // Aiming & weapon runtime
      aimX: team === "blue" ? sp.x + 240 : sp.x - 240,
      aimZ: sp.z,
      lockTargetId: null,
      weapons: wRt,
      // Bot AI brain
      ai: isBot ? {
        goalX: 0,
        goalZ: 0,
        nextDecisionAt: 0,
        targetId: null,
        orbitSide: Math.random() < 0.5 ? 1 : -1
      } : null
    };
  }

  function launchMatchForAnchor(mode, anchorEntry, now) {
    const compat = getCompatibleEntries(mode, anchorEntry).slice(0, IT_CONFIG.teamSize * 2);
    if (compat.length === 0) return;

    const pickedIds = new Set(compat.map((e) => e.sessionId));
    queues[mode] = (queues[mode] || []).filter((e) => !pickedIds.has(e.sessionId));

    const votedMap = anchorEntry.mapPref;
    const mapId = (votedMap && NAVAL_MAPS[votedMap])
      ? votedMap
      : NAVAL_MAP_ORDER[Math.floor(Math.random() * NAVAL_MAP_ORDER.length)];
    const mapDef = NAVAL_MAPS[mapId];

    // Match target tier is the average tier of queued humans
    const avgTier = Math.round(compat.reduce((sum, e) => sum + e.tier, 0) / compat.length);
    const matchId = `IT${nextMatchSeq++}`;
    const participants = new Map();
    const blueList = [];
    const redList = [];

    for (const entry of compat) {
      const s = sessions.get(entry.sessionId);
      if (!s || s.matchId) continue;
      s.queueMode = null;
      const ship = getSelectedShipForSession(s);
      const st = computeShipStats(ship);
      if (!st.valid) continue;

      const team = blueList.length <= redList.length ? "blue" : "red";
      const slotIdx = team === "blue" ? blueList.length : redList.length;
      const part = createNavalParticipant(`p_${s.id}`, s.id, s.acc.name, false, team, slotIdx, ship, mapDef);
      participants.set(part.id, part);
      if (team === "blue") blueList.push(part);
      else redList.push(part);

      s.matchId = matchId;
      s.participantId = part.id;
    }

    if (participants.size === 0) return;

    // Backfill up to 5v5 with Tier-matched AI Warships (within ±1 Tier!)
    let botSeq = nextMatchSeq * 13;
    while (blueList.length < IT_CONFIG.teamSize) {
      const bBuild = pickTierMatchedBotBuild(avgTier, "blue", botSeq);
      const b = createNavalParticipant(
        `bot_${matchId}_b_${blueList.length}`, null, `${bBuild.name} [AI]`,
        true, "blue", blueList.length, bBuild, mapDef
      );
      botSeq++;
      participants.set(b.id, b);
      blueList.push(b);
    }
    while (redList.length < IT_CONFIG.teamSize) {
      const bBuild = pickTierMatchedBotBuild(avgTier, "red", botSeq);
      const b = createNavalParticipant(
        `bot_${matchId}_r_${redList.length}`, null, `${bBuild.name} [AI]`,
        true, "red", redList.length, bBuild, mapDef
      );
      botSeq++;
      participants.set(b.id, b);
      redList.push(b);
    }

    // Domination has Capture Sectors (A, B, C) + Blue & Red Main Bases!
    const sectors = mode === "domination"
      ? [
          ...mapDef.sectors.map((sec) => ({
            id: sec.id, label: sec.label, x: sec.x, z: sec.z,
            isBase: false, homeTeam: null,
            owner: "neutral", progress: 0, contested: false
          })),
          {
            id: mapDef.bases.blue.id, label: "BLUE BASE",
            x: mapDef.bases.blue.x, z: mapDef.bases.blue.z,
            isBase: true, homeTeam: "blue",
            owner: "blue", progress: 100, contested: false
          },
          {
            id: mapDef.bases.red.id, label: "RED BASE",
            x: mapDef.bases.red.x, z: mapDef.bases.red.z,
            isBase: true, homeTeam: "red",
            owner: "red", progress: -100, contested: false
          }
        ]
      : [];

    const match = {
      id: matchId,
      mode,
      mapId,
      mapDef,
      avgTier,
      startedAt: now,
      endsAt: now + IT_CONFIG.matchDurationSec * 1000,
      nextSectorScoreAt: now + 3000,
      scores: { blue: 0, red: 0 },
      participants,
      sectors,
      projectiles: [],
      squadrons: [],
      ended: false,
      endAt: 0
    };

    matches.set(matchId, match);

    for (const part of participants.values()) {
      if (part.isBot || !part.sessionId) continue;
      const ms = sessions.get(part.sessionId);
      if (!ms) continue;
      sendJson(ms.ws, {
        type: "match_start",
        matchId,
        mode,
        mapId,
        mapName: mapDef.name,
        avgTier,
        myId: part.id,
        myTeam: part.team,
        myShipName: part.build.name,
        myShipTier: part.tier,
        myIsSub: part.isSub,
        initialYaw: part.yaw
      });
    }

    console.log(`[IRON TIDES] Launched ${matchId} (${mode.toUpperCase()} T${avgTier} on ${mapDef.name}) — Humans: ${compat.length}, Bots: ${10 - compat.length}`);
    ensureLoop();
  }
  // ==================== COMBAT HELPERS, DAMAGE, SINKING & VICTORY ====================
  function broadcastToMatch(match, obj) {
    if (!match) return;
    const raw = JSON.stringify(obj);
    for (const part of match.participants.values()) {
      if (part.isBot || !part.sessionId) continue;
      const ms = sessions.get(part.sessionId);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  function countTeamAlive(match, team) {
    let n = 0;
    for (const pt of match.participants.values()) {
      if (pt.team === team && pt.alive) n++;
    }
    return n;
  }

  function countHumansInMatch(match) {
    let n = 0;
    for (const pt of match.participants.values()) {
      if (!pt.isBot && pt.sessionId && sessions.has(pt.sessionId)) n++;
    }
    return n;
  }

  function pickSpectateTarget(match, part, preferredId = null) {
    const allies = [];
    for (const pt of match.participants.values()) {
      if (pt.id !== part.id && pt.team === part.team && pt.alive) allies.push(pt);
    }
    if (preferredId && allies.some((a) => a.id === preferredId)) return preferredId;
    if (allies.length > 0) return allies[0].id;
    for (const pt of match.participants.values()) {
      if (pt.id !== part.id && pt.alive) return pt.id;
    }
    return null;
  }

  function getSlotWorldPos(part, slot) {
    const lx = slot?.lx || 0;
    const ly = slot?.ly || 3.2;
    const lz = slot?.lz || 0;
    const sinY = Math.sin(part.yaw);
    const cosY = Math.cos(part.yaw);
    return {
      x: part.x + cosY * lx + sinY * lz,
      y: part.depth + ly,
      z: part.z - sinY * lx + cosY * lz
    };
  }

  function isShipVisibleToTeam(match, ship, viewerTeam, now) {
    if (!ship || !ship.alive) return false;
    if (ship.team === viewerTeam) return true;
    // Deeply submerged submarines require sonar ping, ASW heli spotting, or close hydrophone proximity
    if (ship.isSub && ship.depth < -4.0) {
      if (now < (ship.spottedUntil || 0)) return true;
      for (const other of match.participants.values()) {
        if (!other.alive || other.team !== viewerTeam) continue;
        if (Math.hypot(other.x - ship.x, other.z - ship.z) <= 105) return true;
      }
      return false;
    }
    return true;
  }

  function finishMatch(match, winnerTeam, reason, now) {
    if (!match || match.ended) return;
    match.ended = true;
    match.endAt = now;
    match.winnerTeam = winnerTeam;
    match.endReason = reason;

    const scoreboard = Array.from(match.participants.values())
      .map((pt) => ({
        id: pt.id,
        name: pt.name,
        shipName: pt.build.name,
        shipClass: pt.stats.hull.shipClass,
        tier: pt.tier,
        team: pt.team,
        isBot: pt.isBot,
        kills: pt.kills,
        deaths: pt.deaths,
        captures: pt.captures,
        airKills: pt.airKills,
        damage: Math.round(pt.damageDealt)
      }))
      .sort((a, b) => (b.kills * 160 + b.captures * 110 + b.airKills * 35 + b.damage * 0.08) - (a.kills * 160 + a.captures * 110 + a.airKills * 35 + a.damage * 0.08));

    for (const pt of match.participants.values()) {
      if (pt.isBot || !pt.sessionId) continue;
      const ms = sessions.get(pt.sessionId);
      if (!ms) continue;

      const won = winnerTeam === pt.team;
      const draw = winnerTeam === "draw";
      const tierMult = 1 + (match.avgTier - 1) * 0.10;
      const rawReward = (won ? 420 : draw ? 240 : 180)
        + pt.kills * 95
        + pt.captures * 80
        + pt.airKills * 28
        + Math.min(350, Math.floor(pt.damageDealt / 18));
      const reward = Math.round(rawReward * tierMult);

      const prof = ms.acc.profile;
      prof.credits = (prof.credits || 0) + reward;
      prof.stats.matches = (prof.stats.matches || 0) + 1;
      if (won) prof.stats.wins = (prof.stats.wins || 0) + 1;
      prof.stats.kills = (prof.stats.kills || 0) + pt.kills;
      prof.stats.deaths = (prof.stats.deaths || 0) + pt.deaths;
      prof.stats.captures = (prof.stats.captures || 0) + pt.captures;
      prof.stats.airKills = (prof.stats.airKills || 0) + pt.airKills;
      markDirty();

      sendJson(ms.ws, {
        type: "match_end",
        winnerTeam,
        myTeam: pt.team,
        won,
        draw,
        reason,
        scores: match.scores,
        rewardCredits: reward,
        scoreboard
      });
    }

    console.log(`[IRON TIDES] Match ${match.id} ended -> Winner: ${winnerTeam.toUpperCase()} (${reason})`);
  }

  function leaveMatchToDrydock(session) {
    if (!session) return;
    const match = session.matchId ? matches.get(session.matchId) : null;
    if (match && session.participantId) {
      const part = match.participants.get(session.participantId);
      if (part) {
        if (!match.ended) {
          part.isBot = true;
          part.sessionId = null;
          part.name = `${part.name} [AI]`;
          part.ai = {
            goalX: part.x,
            goalZ: part.z,
            nextDecisionAt: 0,
            targetId: null,
            orbitSide: Math.random() < 0.5 ? 1 : -1
          };
        } else {
          part.sessionId = null;
        }
      }
      if (countHumansInMatch(match) === 0) {
        matches.delete(match.id);
        console.log(`[IRON TIDES] Closed empty match ${match.id}.`);
      }
    }

    session.matchId = null;
    session.participantId = null;
    sendJson(session.ws, { type: "drydock_enter" });
    sendProfileSync(session);
  }

  function handleShipSunk(match, victim, attacker, now) {
    if (!victim || !victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.speed = 0;
    victim.throttle = 0;
    victim.deaths++;

    if (attacker && attacker.team !== victim.team) {
      attacker.kills++;
      const pts = match.mode === "tdm" ? IT_CONFIG.killPointsTdm : IT_CONFIG.killPointsDom;
      match.scores[attacker.team] += pts;
    }

    broadcastToMatch(match, {
      type: "ship_sunk",
      victimId: victim.id,
      victimName: victim.name,
      victimShip: victim.build.name,
      victimTeam: victim.team,
      attackerId: attacker ? attacker.id : null,
      attackerName: attacker ? attacker.name : "Ocean",
      attackerTeam: attacker ? attacker.team : null,
      x: Math.round(victim.x * 10) / 10,
      z: Math.round(victim.z * 10) / 10
    });

    if (!victim.isBot && victim.sessionId) {
      victim.spectateTargetId = pickSpectateTarget(match, victim);
      const ms = sessions.get(victim.sessionId);
      if (ms) {
        sendJson(ms.ws, {
          type: "you_sunk",
          attackerName: attacker ? attacker.name : "Enemy Warship",
          spectateTargetId: victim.spectateTargetId
        });
      }
    }

    // Victory if all enemy ships are sunk!
    const remAlive = countTeamAlive(match, victim.team);
    if (remAlive === 0) {
      const winTeam = victim.team === "blue" ? "red" : "blue";
      finishMatch(match, winTeam, "Enemy Fleet Eliminated!", now);
    }
  }

  function applyDamageToShip(match, victim, rawDmg, attacker, now, isAsw = false) {
    if (!victim || !victim.alive || match.ended) return;
    if (attacker && attacker.team === victim.team) return;

    const red = victim.stats?.dmgRed || 0;
    const dmg = Math.max(2, Math.round(rawDmg * (1 - red)));
    victim.hp = Math.max(0, victim.hp - dmg);
    if (attacker) attacker.damageDealt += dmg;

    if (attacker && !attacker.isBot && attacker.sessionId) {
      const ams = sessions.get(attacker.sessionId);
      if (ams) {
        sendJson(ams.ws, {
          type: "hit_confirm",
          dmg,
          killed: victim.hp <= 0,
          asw: Boolean(isAsw && victim.isSub)
        });
      }
    }

    if (victim.hp <= 0) {
      handleShipSunk(match, victim, attacker, now);
    }
  }

  // ==================== WEAPON FIRING (GUNS, MISSILES, TORPEDOES/ASW, AIR WINGS) ====================
  function resolveAimTargetShip(match, part, aimX, aimZ, now, allowSub = false) {
    // Prefer locked target if alive & visible
    if (part.lockTargetId) {
      const lt = match.participants.get(part.lockTargetId);
      if (lt && lt.alive && lt.team !== part.team && isShipVisibleToTeam(match, lt, part.team, now)) {
        if (allowSub || !lt.isSub || lt.depth > -5.5) return lt;
      }
    }
    // Otherwise pick closest visible enemy near aim point
    let best = null, bestD = 95;
    for (const other of match.participants.values()) {
      if (!other.alive || other.team === part.team) continue;
      if (!isShipVisibleToTeam(match, other, part.team, now)) continue;
      if (!allowSub && other.isSub && other.depth < -5.5) continue;
      const d = Math.hypot(other.x - aimX, other.z - aimZ);
      if (d < bestD) { bestD = d; best = other; }
    }
    return best;
  }

  function fireWeaponGroup(match, part, groupName, aimX, aimZ, now) {
    if (!part.alive || match.ended) return;
    const ax = Number.isFinite(aimX) ? aimX : part.aimX;
    const az = Number.isFinite(aimZ) ? aimZ : part.aimZ;
    part.aimX = ax;
    part.aimZ = az;

    // 1. AIR WING / HELIPAD LAUNCH (Group "air")
    if (groupName === "air") {
      launchAvailableAirWing(match, part, ax, az, now);
      return;
    }

    const list = groupName === "gun"
      ? part.weapons.guns
      : groupName === "missile"
        ? part.weapons.missiles
        : groupName === "torp"
          ? part.weapons.torps
          : [];

    if (list.length === 0) return;

    // Submarines cannot fire deck guns, and must be at periscope/surface depth (depth >= -8.5) for VLS missiles
    if (part.isSub && groupName === "missile" && part.depth < -8.5) {
      if (!part.isBot && part.sessionId) {
        const ms = sessions.get(part.sessionId);
        if (ms) sendJson(ms.ws, { type: "toast", text: "Ascend to Periscope or Surface depth to launch VLS missiles!", color: "#facc15" });
      }
      return;
    }

    const firedSfx = [];
    for (const w of list) {
      if (now < w.nextFireAt) continue;
      const def = w.def;
      const origin = getSlotWorldPos(part, w.slot);

      const dx = ax - origin.x;
      const dz = az - origin.z;
      const rawDist = Math.hypot(dx, dz);
      if (rawDist < 8) continue;

      const clampedDist = Math.min(def.range, rawDist);
      const dirX = dx / rawDist;
      const dirZ = dz / rawDist;

      w.nextFireAt = now + Math.round(def.fireRate * 1000);
      if (part.isSub) part.spottedUntil = Math.max(part.spottedUntil, now + 3500);

      const salvo = def.salvo || 1;
      const allowSub = Boolean(def.hitsSubs);
      const lockShip = def.homing ? resolveAimTargetShip(match, part, ax, az, now, allowSub) : null;

      for (let s = 0; s < salvo; s++) {
        const spreadAng = (s - (salvo - 1) * 0.5) * (def.spread || 0.02) + (Math.random() - 0.5) * (def.spread || 0.015);
        const ca = Math.cos(spreadAng), sa = Math.sin(spreadAng);
        const sdx = dirX * ca - dirZ * sa;
        const sdz = dirX * sa + dirZ * ca;

        const targetX = origin.x + sdx * clampedDist;
        const targetZ = origin.z + sdz * clampedDist;

        if (def.slotType === "gun" || def.kind === "depth_charge") {
          const spd = def.projSpeed || 200;
          const flightT = Math.max(0.25, clampedDist / spd);
          const grav = Math.max(8, (def.arc || 0.12) * 210);
          const startY = Math.max(2.0, origin.y + 1.2);
          const vy = (0.5 * grav * flightT) - (startY / flightT);

          match.projectiles.push({
            id: nextEntityId++,
            shooterId: part.id,
            team: part.team,
            kind: def.kind,
            color: def.color,
            x: origin.x, y: startY, z: origin.z,
            vx: sdx * spd, vy, vz: sdz * spd,
            speed: spd,
            gravity: grav,
            damage: def.damage,
            splash: def.splash || 0,
            hitsSubs: Boolean(def.hitsSubs),
            aswBonus: def.aswBonus || 1.0,
            homing: false,
            hp: 0,
            age: 0,
            maxAge: flightT + 0.65
          });
        } else if (def.slotType === "missile") {
          const spd = def.projSpeed || 95;
          const startY = Math.max(2.5, origin.y + 2.2);
          const cruiseAlt = def.kind === "ballistic" ? 135 : def.kind === "cruise" ? 48 : 6.0;
          match.projectiles.push({
            id: nextEntityId++,
            shooterId: part.id,
            team: part.team,
            kind: def.kind,
            color: def.color,
            x: origin.x, y: startY, z: origin.z,
            vx: sdx * spd * 0.4, vy: spd * 0.85, vz: sdz * spd * 0.4,
            speed: spd,
            cruiseAlt,
            targetX, targetZ,
            targetId: lockShip ? lockShip.id : null,
            damage: def.damage,
            splash: def.splash || 6.5,
            hitsSubs: false,
            aswBonus: 1.0,
            homing: true,
            turnRate: def.turnRate || 2.0,
            hp: def.hp || 45,
            age: 0,
            maxAge: Math.max(5.0, (def.range / spd) * 1.45)
          });
        } else if (def.slotType === "torp") {
          const spd = def.projSpeed || 44;
          const startY = part.isSub ? Math.min(-1.5, part.depth) : -1.5;
          match.projectiles.push({
            id: nextEntityId++,
            shooterId: part.id,
            team: part.team,
            kind: def.kind,
            color: def.color,
            x: origin.x + sdx * 6, y: startY, z: origin.z + sdz * 6,
            vx: sdx * spd, vy: 0, vz: sdz * spd,
            speed: spd,
            targetId: lockShip ? lockShip.id : null,
            damage: def.damage,
            splash: def.splash || 7.0,
            hitsSubs: true,
            aswBonus: def.aswBonus || 1.0,
            homing: Boolean(def.homing),
            turnRate: def.turnRate || 1.8,
            hp: 0,
            age: 0,
            maxAge: Math.max(4.0, def.range / spd)
          });
        }
      }

      firedSfx.push({ kind: def.kind, x: Math.round(origin.x), z: Math.round(origin.z) });
    }

    if (firedSfx.length > 0) {
      broadcastToMatch(match, { type: "weapon_fx", shooterId: part.id, items: firedSfx });
    }
  }

  function launchAvailableAirWing(match, part, aimX, aimZ, now, preferredIdx = -1) {
    const wings = part.weapons.airWings || [];
    if (wings.length === 0) return false;

    let chosen = null;
    if (preferredIdx >= 0 && wings[preferredIdx] && now >= wings[preferredIdx].readyAt && !wings[preferredIdx].activeSquadId) {
      chosen = wings[preferredIdx];
    } else {
      chosen = wings.find((w) => now >= w.readyAt && !w.activeSquadId) || null;
    }

    if (!chosen) {
      if (!part.isBot && part.sessionId) {
        const ms = sessions.get(part.sessionId);
        if (ms) sendJson(ms.ws, { type: "toast", text: "All helicopters/squadrons are airborne or rearming!", color: "#facc15" });
      }
      return false;
    }

    const def = chosen.def;
    const origin = getSlotWorldPos(part, chosen.slot);
    const tgtShip = resolveAimTargetShip(match, part, aimX, aimZ, now, Boolean(def.hitsSubs || def.spotsSubs));
    const tx = tgtShip ? tgtShip.x : aimX;
    const tz = tgtShip ? tgtShip.z : aimZ;
    const yaw = Math.atan2(-(tx - origin.x), -(tz - origin.z));

    const sqId = nextEntityId++;
    chosen.activeSquadId = sqId;

    match.squadrons.push({
      id: sqId,
      ownerId: part.id,
      wingSlotKey: chosen.slotKey,
      team: part.team,
      airId: def.id,
      def,
      isHeli: Boolean(def.isHeli),
      planes: def.squadSize || 1,
      maxPlanes: def.squadSize || 1,
      hp: (def.hpEach || 240) * (def.squadSize || 1),
      maxHp: (def.hpEach || 240) * (def.squadSize || 1),
      x: origin.x,
      y: def.isHeli ? 20 : 32,
      z: origin.z,
      yaw,
      targetX: tx,
      targetZ: tz,
      targetId: tgtShip ? tgtShip.id : null,
      state: "outbound", // "outbound" | "returning"
      nextAirFireAt: 0,
      loiterUntil: 0,
      age: 0
    });

    broadcastToMatch(match, {
      type: "weapon_fx",
      shooterId: part.id,
      items: [{ kind: def.isHeli ? "heli_launch" : "jet_launch", x: Math.round(origin.x), z: Math.round(origin.z) }]
    });
    return true;
  }

  // ==================== AUTOMATIC SECONDARY / AA / CIWS / FLAK / SAM DEFENSE ====================
  function stepShipAutoAA(match, part, dt, now) {
    if (!part.alive || (part.isSub && part.depth < -3.0)) return;
    const aaList = part.weapons.aa || [];
    if (aaList.length === 0) return;

    const fxEvents = [];

    const consumeBurst = (aa, def) => {
      aa.nextFireAt = now + Math.round(def.fireRate * 1000);
      aa.burstLeft = (aa.burstLeft ?? (def.burstShots || 6)) - 1;
      if (aa.burstLeft <= 0) {
        aa.cooldownEndAt = now + Math.round((def.cooldownSec || 4.0) * 1000);
      }
    };

    for (const aa of aaList) {
      const def = aa.def;

      // AA cooling down / reloading after finishing its burst
      if (aa.cooldownEndAt > 0) {
        if (now < aa.cooldownEndAt) continue;
        aa.cooldownEndAt = 0;
        aa.burstLeft = def.burstShots || 6;
      }

      if (now < aa.nextFireAt) continue;
      const orig = getSlotWorldPos(part, aa.slot);
      const rng = def.range || 240;

      // Priority 1: Intercept incoming enemy missiles (CIWS & SAM)
      let bestMsl = null, bestMslD = rng;
      for (const pr of match.projectiles) {
        if (pr.team === part.team || pr.hp <= 0) continue;
        const d = Math.hypot(pr.x - orig.x, pr.y - orig.y, pr.z - orig.z);
        if (d < bestMslD) { bestMslD = d; bestMsl = pr; }
      }

      if (bestMsl) {
        consumeBurst(aa, def);
        const dmg = (def.aaDps * def.fireRate) * (def.missileBonus || 1.0);
        bestMsl.hp -= dmg;
        fxEvents.push({
          kind: def.kind, color: def.color,
          ox: Math.round(orig.x), oy: Math.round(orig.y + 1), oz: Math.round(orig.z),
          tx: Math.round(bestMsl.x), ty: Math.round(bestMsl.y), tz: Math.round(bestMsl.z)
        });
        if (bestMsl.hp <= 0) {
          bestMsl.intercepted = true;
          part.airKills++;
          broadcastToMatch(match, {
            type: "impact_fx",
            x: Math.round(bestMsl.x), y: Math.round(bestMsl.y), z: Math.round(bestMsl.z),
            color: "#facc15", scale: 5.5, water: false
          });
        }
        continue;
      }

      // Priority 2: Engage hostile Helicopters & Carrier Aircraft Squadrons
      let bestSq = null, bestSqD = rng;
      for (const sq of match.squadrons) {
        if (sq.team === part.team || sq.hp <= 0) continue;
        const d = Math.hypot(sq.x - orig.x, sq.z - orig.z);
        if (d < bestSqD) { bestSqD = d; bestSq = sq; }
      }

      if (bestSq) {
        consumeBurst(aa, def);
        const dmg = (def.aaDps * def.fireRate) * (def.aaSplash > 0 ? 1.25 : 1.0);
        bestSq.hp -= dmg;
        bestSq.planes = Math.max(0, Math.ceil((bestSq.hp / Math.max(1, bestSq.maxHp)) * bestSq.maxPlanes));
        fxEvents.push({
          kind: def.kind, color: def.color,
          ox: Math.round(orig.x), oy: Math.round(orig.y + 1), oz: Math.round(orig.z),
          tx: Math.round(bestSq.x), ty: Math.round(bestSq.y), tz: Math.round(bestSq.z),
          flak: def.aaSplash > 0
        });
        if (bestSq.hp <= 0) {
          part.airKills += bestSq.maxPlanes;
          broadcastToMatch(match, {
            type: "impact_fx",
            x: Math.round(bestSq.x), y: Math.round(bestSq.y), z: Math.round(bestSq.z),
            color: "#f97316", scale: 8.5, water: false
          });
        }
        continue;
      }

      // Priority 3: Secondary Machineguns / Flak fire at nearby surface ships
      if ((def.surfaceDps || 0) > 0) {
        let bestShip = null, bestShipD = Math.min(rng, 220);
        for (const other of match.participants.values()) {
          if (!other.alive || other.team === part.team) continue;
          if (other.isSub && other.depth < -4.0) continue;
          const d = Math.hypot(other.x - orig.x, other.z - orig.z);
          if (d < bestShipD && hasNavalLineOfSight(orig.x, orig.z, other.x, other.z, match.mapDef)) {
            bestShipD = d; bestShip = other;
          }
        }
        if (bestShip) {
          consumeBurst(aa, def);
          applyDamageToShip(match, bestShip, def.surfaceDps * def.fireRate, part, now, false);
          fxEvents.push({
            kind: def.kind, color: def.color,
            ox: Math.round(orig.x), oy: Math.round(orig.y + 1), oz: Math.round(orig.z),
            tx: Math.round(bestShip.x), ty: 3, tz: Math.round(bestShip.z)
          });
        }
      }
    }

    if (fxEvents.length > 0) {
      broadcastToMatch(match, { type: "aa_fx", items: fxEvents });
    }
  }

  // ==================== SQUADRON FLIGHT, ATTACK RUNS & AIR-TO-AIR CAP ====================
  function releaseWingCooldown(match, sq, now) {
    const owner = match.participants.get(sq.ownerId);
    if (!owner) return;
    const wing = (owner.weapons.airWings || []).find((w) => w.slotKey === sq.wingSlotKey);
    if (wing) {
      wing.activeSquadId = null;
      wing.readyAt = now + Math.round((sq.def.cooldownSec || 22) * 1000);
    }
  }

  function stepMatchSquadrons(match, dt, now) {
    for (let i = match.squadrons.length - 1; i >= 0; i--) {
      const sq = match.squadrons[i];
      sq.age += dt;
      if (sq.hp <= 0 || sq.age > 75) {
        releaseWingCooldown(match, sq, now);
        match.squadrons.splice(i, 1);
        continue;
      }

      const owner = match.participants.get(sq.ownerId) || null;
      const def = sq.def;

      // Sonar-equipped helicopters reveal hidden enemy submarines beneath them!
      if (def.spotsSubs) {
        for (const other of match.participants.values()) {
          if (!other.alive || other.team === sq.team || !other.isSub) continue;
          if (Math.hypot(other.x - sq.x, other.z - sq.z) <= 165) {
            other.spottedUntil = Math.max(other.spottedUntil, now + 4000);
          }
        }
      }

      // Air-to-Air Interceptors (CAP) actively hunt enemy squadrons!
      if (def.airToAir && sq.state === "outbound") {
        let foeSq = null, foeD = 320;
        for (const otherSq of match.squadrons) {
          if (otherSq.team === sq.team || otherSq.hp <= 0) continue;
          const d = Math.hypot(otherSq.x - sq.x, otherSq.z - sq.z);
          if (d < foeD) { foeD = d; foeSq = otherSq; }
        }
        if (foeSq) {
          sq.targetX = foeSq.x;
          sq.targetZ = foeSq.z;
          if (foeD <= 135 && now >= sq.nextAirFireAt) {
            sq.nextAirFireAt = now + 1100;
            foeSq.hp -= (def.damage * (def.salvo || 1)) * 0.65;
            foeSq.planes = Math.max(0, Math.ceil((foeSq.hp / Math.max(1, foeSq.maxHp)) * foeSq.maxPlanes));
            broadcastToMatch(match, {
              type: "aa_fx",
              items: [{
                kind: "aa_sam", color: def.color,
                ox: Math.round(sq.x), oy: Math.round(sq.y), oz: Math.round(sq.z),
                tx: Math.round(foeSq.x), ty: Math.round(foeSq.y), tz: Math.round(foeSq.z)
              }]
            });
            if (foeSq.hp <= 0 && owner) {
              owner.airKills += foeSq.maxPlanes;
              broadcastToMatch(match, {
                type: "impact_fx",
                x: Math.round(foeSq.x), y: Math.round(foeSq.y), z: Math.round(foeSq.z),
                color: "#38bdf8", scale: 9.0, water: false
              });
            }
          }
        } else if (sq.age > 26) {
          sq.state = "returning";
        }
      }

      // Determine current flight waypoint
      let goalX = sq.targetX, goalZ = sq.targetZ;
      if (sq.state === "outbound" && !def.airToAir && sq.targetId) {
        const tgt = match.participants.get(sq.targetId);
        if (tgt && tgt.alive && isShipVisibleToTeam(match, tgt, sq.team, now)) {
          goalX = tgt.x; goalZ = tgt.z;
        }
      } else if (sq.state === "returning") {
        if (owner && owner.alive) { goalX = owner.x; goalZ = owner.z; }
        else {
          releaseWingCooldown(match, sq, now);
          match.squadrons.splice(i, 1);
          continue;
        }
      }

      const dx = goalX - sq.x, dz = goalZ - sq.z;
      const dist = Math.hypot(dx, dz) || 1;
      const desiredYaw = Math.atan2(-dx, -dz);
      const diff = wrapAngle(desiredYaw - sq.yaw);
      sq.yaw = wrapAngle(sq.yaw + Math.max(-2.4 * dt, Math.min(2.4 * dt, diff)));

      const stepD = Math.min(dist, (def.speed || 90) * dt);
      sq.x += -Math.sin(sq.yaw) * stepD;
      sq.z += -Math.cos(sq.yaw) * stepD;

      if (sq.state === "returning") {
        if (dist < 22) {
          releaseWingCooldown(match, sq, now);
          match.squadrons.splice(i, 1);
        }
        continue;
      }

      // Execute Strike Attack when within weapon release range
      const attackRange = def.attackKind === "guided_msl" ? 185
        : def.attackKind === "torpedo" || def.attackKind === "asw_torp" ? 120
        : def.attackKind === "dumb_rocket" ? 135
        : 0;

      if (!def.airToAir && dist <= attackRange) {
        const dirX = dx / dist, dirZ = dz / dist;
        const totalShots = Math.max(1, (def.salvo || 1) * Math.max(1, sq.planes));

        for (let k = 0; k < totalShots; k++) {
          const sp = (k - (totalShots - 1) * 0.5) * 0.055;
          const ca = Math.cos(sp), sa = Math.sin(sp);
          const sdx = dirX * ca - dirZ * sa;
          const sdz = dirX * sa + dirZ * ca;

          if (def.attackKind === "torpedo" || def.attackKind === "asw_torp") {
            const spd = 46;
            match.projectiles.push({
              id: nextEntityId++,
              shooterId: sq.ownerId,
              team: sq.team,
              kind: def.attackKind,
              color: def.color,
              x: sq.x + sdx * 10, y: -1.5, z: sq.z + sdz * 10,
              vx: sdx * spd, vy: 0, vz: sdz * spd,
              speed: spd,
              targetId: def.attackKind === "asw_torp" ? sq.targetId : null,
              damage: def.damage,
              splash: 7.0,
              hitsSubs: true,
              aswBonus: def.attackKind === "asw_torp" ? 1.55 : 1.0,
              homing: def.attackKind === "asw_torp",
              turnRate: 1.8,
              hp: 0,
              age: 0,
              maxAge: 9.5
            });
          } else if (def.attackKind === "guided_msl") {
            const spd = 115;
            match.projectiles.push({
              id: nextEntityId++,
              shooterId: sq.ownerId,
              team: sq.team,
              kind: "asm",
              color: def.color,
              x: sq.x, y: sq.y - 2, z: sq.z,
              vx: sdx * spd, vy: -8, vz: sdz * spd,
              speed: spd,
              cruiseAlt: 7.0,
              targetX: goalX, targetZ: goalZ,
              targetId: sq.targetId,
              damage: def.damage,
              splash: 6.0,
              hitsSubs: false,
              aswBonus: 1.0,
              homing: true,
              turnRate: 2.3,
              hp: 30,
              age: 0,
              maxAge: 6.0
            });
          } else {
            // Dumb-Rocket Barrage (fast diving rockets)
            const spd = 165;
            const flT = Math.max(0.3, dist / spd);
            match.projectiles.push({
              id: nextEntityId++,
              shooterId: sq.ownerId,
              team: sq.team,
              kind: "dumb_rocket",
              color: def.color,
              x: sq.x, y: sq.y - 1.5, z: sq.z,
              vx: sdx * spd, vy: -(sq.y - 2.0) / flT, vz: sdz * spd,
              speed: spd,
              gravity: 4,
              damage: def.damage,
              splash: 6.5,
              hitsSubs: false,
              aswBonus: 1.0,
              homing: false,
              hp: 0,
              age: 0,
              maxAge: flT + 0.45
            });
          }
        }

        sq.state = "returning";
      }
    }
  }

  // ==================== PROJECTILES (BALLISTIC SHELLS, CRUISE/BALLISTIC MISSILES, TORPS, DEPTH CHARGES) ====================
  function explodeProjectileSplash(match, pr, ix, iy, iz, directId, now) {
    if (!pr.splash || pr.splash <= 0) return;
    const shooter = match.participants.get(pr.shooterId) || null;
    for (const pt of match.participants.values()) {
      if (!pt.alive || pt.team === pr.team || pt.id === directId) continue;
      if (pt.isSub && pt.depth < -5.5 && !pr.hitsSubs) continue;
      const dist = Math.hypot(pt.x - ix, pt.z - iz);
      const hitRad = pr.splash + (pt.stats.hull.beam * 0.65);
      if (dist > hitRad) continue;
      const falloff = Math.max(0.30, 1 - dist / hitRad);
      const mult = (pt.isSub && pr.aswBonus > 1) ? pr.aswBonus : 1.0;
      applyDamageToShip(match, pt, pr.damage * 0.65 * falloff * mult, shooter, now, pr.aswBonus > 1);
    }
  }

  function stepMatchProjectiles(match, dt, now) {
    const subSteps = 3;
    const sdt = dt / subSteps;
    const lim = IT_CONFIG.arenaHalfSize + 40;

    for (let i = match.projectiles.length - 1; i >= 0; i--) {
      const pr = match.projectiles[i];
      if (pr.intercepted || pr.hp < 0) {
        match.projectiles.splice(i, 1);
        continue;
      }

      // Guidance steering for Homing Missiles & ASW Homing Torpedoes
      if (pr.homing) {
        let tx = pr.targetX ?? (pr.x + pr.vx);
        let ty = pr.kind === "asw_torp" ? -2.0 : 2.5;
        let tz = pr.targetZ ?? (pr.z + pr.vz);

        if (pr.targetId) {
          const tgt = match.participants.get(pr.targetId);
          if (tgt && tgt.alive && (pr.hitsSubs || !tgt.isSub || tgt.depth > -5.5)) {
            tx = tgt.x; tz = tgt.z;
            ty = pr.hitsSubs ? Math.min(-1.0, tgt.depth) : 2.5;
          }
        }

        const dx = tx - pr.x, dz = tz - pr.z;
        const hDist = Math.hypot(dx, dz) || 1;
        let desiredY = ty;
        if (pr.kind === "ballistic" && hDist > 125) desiredY = pr.cruiseAlt || 135;
        else if (pr.kind === "cruise" && hDist > 110) desiredY = pr.cruiseAlt || 48;
        else if (pr.kind === "asm" && hDist > 55) desiredY = pr.cruiseAlt || 6.0;

        const dy = desiredY - pr.y;
        const tLen = Math.hypot(dx, dy, dz) || 1;
        const desX = dx / tLen, desY = dy / tLen, desZ = dz / tLen;

        const curLen = Math.hypot(pr.vx, pr.vy, pr.vz) || pr.speed;
        const steer = Math.min(1, (pr.turnRate || 2.0) * dt);
        let nx = (pr.vx / curLen) + (desX - (pr.vx / curLen)) * steer;
        let ny = (pr.vy / curLen) + (desY - (pr.vy / curLen)) * steer;
        let nz = (pr.vz / curLen) + (desZ - (pr.vz / curLen)) * steer;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        pr.vx = (nx / nLen) * pr.speed;
        pr.vy = (ny / nLen) * pr.speed;
        pr.vz = (nz / nLen) * pr.speed;
      }

      let hit = false;
      const isTorp = pr.kind === "torpedo" || pr.kind === "asw_torp";

      for (let s = 0; s < subSteps && !hit; s++) {
        pr.age += sdt;
        if (pr.gravity) pr.vy -= pr.gravity * sdt;
        pr.x += pr.vx * sdt;
        pr.y += pr.vy * sdt;
        pr.z += pr.vz * sdt;

        if (pr.age >= pr.maxAge || Math.abs(pr.x) > lim || Math.abs(pr.z) > lim) {
          hit = true; break;
        }

        // Island terrain collision (Cruise & Ballistic missiles soar ABOVE islands!)
        if (pointHitsNavalIsland(pr.x, Math.max(0.5, pr.y), pr.z, match.mapDef, 0.5)) {
          explodeProjectileSplash(match, pr, pr.x, Math.max(0.5, pr.y), pr.z, null, now);
          broadcastToMatch(match, {
            type: "impact_fx",
            x: Math.round(pr.x), y: Math.round(Math.max(1, pr.y)), z: Math.round(pr.z),
            color: pr.color, scale: Math.max(3.5, pr.splash * 0.7), water: false
          });
          hit = true; break;
        }

        // Ship hit check
        for (const pt of match.participants.values()) {
          if (!pt.alive || pt.team === pr.team) continue;
          if (pt.isSub && pt.depth < -5.5 && !pr.hitsSubs) continue;

          const hitR = Math.max(5.5, pt.stats.hull.length * 0.36);
          const dx = pr.x - pt.x, dz = pr.z - pt.z;
          if (dx * dx + dz * dz <= hitR * hitR) {
            const topY = pt.depth + pt.stats.hull.freeboard + 5.5;
            if (isTorp || pr.y <= topY) {
              const shooter = match.participants.get(pr.shooterId) || null;
              const mult = (pt.isSub && pr.aswBonus > 1) ? pr.aswBonus : 1.0;
              applyDamageToShip(match, pt, pr.damage * mult, shooter, now, pr.aswBonus > 1);
              explodeProjectileSplash(match, pr, pr.x, Math.max(0, pr.y), pr.z, pt.id, now);
              broadcastToMatch(match, {
                type: "impact_fx",
                x: Math.round(pr.x), y: Math.round(Math.max(1.5, pr.y)), z: Math.round(pr.z),
                color: pr.color, scale: Math.max(4.5, pr.splash * 0.9), water: isTorp
              });
              hit = true; break;
            }
          }
        }
        if (hit) break;

        // Water impact for shells, missiles & depth charges
        if (!isTorp && pr.y <= 0.1) {
          explodeProjectileSplash(match, pr, pr.x, 0, pr.z, null, now);
          broadcastToMatch(match, {
            type: "impact_fx",
            x: Math.round(pr.x), y: 0.5, z: Math.round(pr.z),
            color: pr.kind === "depth_charge" ? "#4ade80" : "#e0f2fe",
            scale: pr.kind === "depth_charge" ? 11.5 : Math.max(3.0, pr.splash * 0.65),
            water: true
          });
          hit = true; break;
        }
      }

      if (hit) match.projectiles.splice(i, 1);
    }
  }

  // ==================== SECTOR & MAIN BASE CAPTURE ====================
  function stepMatchSectors(match, dt, now) {
    if (match.mode !== "domination" || match.ended) return;

    let blueHeld = 0, redHeld = 0;

    for (const sec of match.sectors) {
      const rad = sec.isBase ? IT_CONFIG.baseRadius : IT_CONFIG.sectorRadius;
      const capRate = 100 / (sec.isBase ? IT_CONFIG.baseCaptureSec : IT_CONFIG.sectorCaptureSec);

      let bCnt = 0, rCnt = 0;
      const capBlue = [], capRed = [];

      for (const pt of match.participants.values()) {
        if (!pt.alive) continue;
        // Deeply submerged submarines must rise near periscope/surface to capture sectors
        if (pt.isSub && pt.depth < -10.0) continue;
        if (Math.hypot(pt.x - sec.x, pt.z - sec.z) <= rad) {
          if (pt.team === "blue") { bCnt++; capBlue.push(pt); }
          else { rCnt++; capRed.push(pt); }
        }
      }

      sec.contested = bCnt > 0 && rCnt > 0;
      if (!sec.contested) {
        if (bCnt > 0 && sec.progress < 100) {
          const prev = sec.owner;
          sec.progress = Math.min(100, sec.progress + capRate * (1 + (bCnt - 1) * 0.30) * dt);
          if (sec.progress >= 100 && prev !== "blue") {
            sec.owner = "blue";
            for (const c of capBlue) c.captures++;
            if (sec.isBase && sec.homeTeam === "red") {
              finishMatch(match, "blue", "Enemy Main Naval Base Captured!", now);
              return;
            }
            broadcastToMatch(match, { type: "toast", text: `BLUE FLEET captured Sector ${sec.label}!`, color: "#38bdf8" });
          } else if (sec.progress >= 0 && prev === "red" && !sec.isBase) {
            sec.owner = "neutral";
          }
        } else if (rCnt > 0 && sec.progress > -100) {
          const prev = sec.owner;
          sec.progress = Math.max(-100, sec.progress - capRate * (1 + (rCnt - 1) * 0.30) * dt);
          if (sec.progress <= -100 && prev !== "red") {
            sec.owner = "red";
            for (const c of capRed) c.captures++;
            if (sec.isBase && sec.homeTeam === "blue") {
              finishMatch(match, "red", "Enemy Main Naval Base Captured!", now);
              return;
            }
            broadcastToMatch(match, { type: "toast", text: `RED FLEET captured Sector ${sec.label}!`, color: "#f43f5e" });
          } else if (sec.progress <= 0 && prev === "blue" && !sec.isBase) {
            sec.owner = "neutral";
          }
        }
      }

      if (!sec.isBase) {
        if (sec.owner === "blue") blueHeld++;
        else if (sec.owner === "red") redHeld++;
      }
    }

    if (now >= match.nextSectorScoreAt) {
      match.nextSectorScoreAt = now + 3000;
      match.scores.blue += blueHeld * IT_CONFIG.sectorTickPoints;
      match.scores.red += redHeld * IT_CONFIG.sectorTickPoints;
      if (match.scores.blue >= DOM_SCORE_LIMIT) {
        finishMatch(match, "blue", `Fleet Dominance (${DOM_SCORE_LIMIT} Points)!`, now);
      } else if (match.scores.red >= DOM_SCORE_LIMIT) {
        finishMatch(match, "red", `Fleet Dominance (${DOM_SCORE_LIMIT} Points)!`, now);
      }
    }
  }

  // ==================== WORLD OF WARSHIPS NAVAL PHYSICS & SUBMARINE DIVING ====================
  function stepShipPhysics(match, part, dt, now) {
    if (!part.alive) {
      if (!part.isBot && part.spectateTargetId) {
        const tgt = match.participants.get(part.spectateTargetId);
        if (!tgt || !tgt.alive) part.spectateTargetId = pickSpectateTarget(match, part);
      }
      return;
    }

    const st = part.stats;

    // Submarine depth & battery management
    if (part.isSub) {
      if (part.depth < -4.0) {
        part.battery = Math.max(0, part.battery - (part.depth < -12 ? 3.2 : 1.8) * dt);
        if (part.battery <= 0 && part.targetDepth < 0) {
          part.targetDepth = 0;
          if (!part.isBot && part.sessionId) {
            const ms = sessions.get(part.sessionId);
            if (ms) sendJson(ms.ws, { type: "toast", text: "Submarine battery depleted — emergency surfacing!", color: "#facc15" });
          }
        }
      } else {
        part.battery = Math.min(IT_CONFIG.subBatteryMax, part.battery + 6.5 * dt);
      }
      const dDiff = part.targetDepth - part.depth;
      part.depth += Math.max(-4.0 * dt, Math.min(4.0 * dt, dDiff));
    } else {
      part.depth = 0;
    }

    // Engine telegraph (-1..4) with realistic naval inertia
    const subSpdMult = (part.isSub && part.depth < -4.0) ? 0.72 : 1.0;
    const throttleRatio = part.throttle < 0 ? -0.42 : (part.throttle / 4);
    const targetSpeed = st.maxSpeed * subSpdMult * throttleRatio;
    const accelRate = st.accel * 5.2;
    const spDiff = targetSpeed - part.speed;
    part.speed += Math.max(-accelRate * dt, Math.min(accelRate * dt, spDiff));

    // Rudder shift inertia (takes time to swing hard to port/starboard)
    const rDiff = part.rudderTarget - part.rudder;
    part.rudder += Math.max(-1.4 * dt, Math.min(1.4 * dt, rDiff));

    // Ships turn realistically based on rudder & water flow over the rudder
    const speedFactor = Math.min(1.0, Math.abs(part.speed) / Math.max(5.0, st.maxSpeed * 0.45));
    const revSign = part.speed < -0.5 ? -1 : 1;
    const turnEff = 0.16 + 0.84 * speedFactor;
    part.yaw = wrapAngle(part.yaw - part.rudder * st.turnRate * turnEff * revSign * dt);

    // Move forward along hull heading (-sin(yaw), -cos(yaw))
    part.x += -Math.sin(part.yaw) * part.speed * dt;
    part.z += -Math.cos(part.yaw) * part.speed * dt;

    // Island grounding & arena bounds
    const shipRad = Math.max(5.5, st.hull.length * 0.34);
    const col = resolveNavalIslandCollision(part.x, part.z, match.mapDef, shipRad);
    part.x = col.x;
    part.z = col.z;
    if (col.grounded) part.speed *= 0.65;

    // Gentle hull-to-hull separation
    for (const other of match.participants.values()) {
      if (!other.alive || other.id === part.id) continue;
      if (Math.abs(other.depth - part.depth) > 8.0) continue;
      const minD = shipRad + Math.max(5.5, other.stats.hull.length * 0.34);
      const dx = part.x - other.x, dz = part.z - other.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.01 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.45;
        part.x += (dx / d) * push;
        part.z += (dz / d) * push;
      }
    }

    // Rotate main gun turrets smoothly toward aim point
    const adx = part.aimX - part.x, adz = part.aimZ - part.z;
    if (adx * adx + adz * adz > 16) {
      const desiredTurret = Math.atan2(-adx, -adz);
      const tDiff = wrapAngle(desiredTurret - part.turretYaw);
      part.turretYaw = wrapAngle(part.turretYaw + Math.max(-1.6 * dt, Math.min(1.6 * dt, tDiff)));
    }

    stepShipAutoAA(match, part, dt, now);
  }

  // ==================== TACTICAL NAVAL BOT AI (SHIPS, SUBS & CARRIERS) ====================
  function stepBotAI(match, bot, dt, now) {
    if (!bot.alive || match.ended) return;

    const isCarrier = bot.stats.hull.style === "cvn" || bot.stats.hull.style === "lhd";

    // 1. Find best visible enemy
    let target = null, bestD = 950;
    for (const other of match.participants.values()) {
      if (!other.alive || other.team === bot.team) continue;
      if (!isShipVisibleToTeam(match, other, bot.team, now)) continue;
      const d = Math.hypot(other.x - bot.x, other.z - bot.z);
      if (d < bestD) { bestD = d; target = other; }
    }

    // 2. Strategic navigation goal
    if (now >= (bot.ai.nextDecisionAt || 0)) {
      bot.ai.nextDecisionAt = now + 4500 + Math.random() * 2500;
      bot.ai.orbitSide = Math.random() < 0.5 ? 1 : -1;

      if (isCarrier) {
        // Carriers hold safer rear positions and launch squadrons across the map
        bot.ai.goalX = bot.team === "blue" ? -380 : 380;
        bot.ai.goalZ = (Math.random() - 0.5) * 380;
      } else if (match.mode === "domination" && match.sectors.length > 0) {
        let bestSec = null, bestSc = Infinity;
        for (const sec of match.sectors) {
          if (sec.owner === bot.team && !sec.contested) continue;
          if (sec.isBase && sec.homeTeam === bot.team) continue;
          const d = Math.hypot(sec.x - bot.x, sec.z - bot.z) + (sec.isBase ? 220 : 0) + Math.random() * 140;
          if (d < bestSc) { bestSc = d; bestSec = sec; }
        }
        if (bestSec) {
          bot.ai.goalX = bestSec.x + (Math.random() - 0.5) * 35;
          bot.ai.goalZ = bestSec.z + (Math.random() - 0.5) * 35;
        }
      } else if (target) {
        bot.ai.goalX = target.x + (Math.random() - 0.5) * 140;
        bot.ai.goalZ = target.z + (Math.random() - 0.5) * 140;
      } else {
        bot.ai.goalX = (Math.random() - 0.5) * 320;
        bot.ai.goalZ = (Math.random() - 0.5) * 320;
      }
    }

    // 3. Steer ship smoothly with island avoidance
    const gx = bot.ai.goalX - bot.x, gz = bot.ai.goalZ - bot.z;
    const gd = Math.hypot(gx, gz);
    let desiredHeading = gd > 30 ? Math.atan2(-gx, -gz) : bot.yaw;

    // Probe ahead for islands & steer around them
    const probeX = bot.x - Math.sin(bot.yaw) * 65;
    const probeZ = bot.z - Math.cos(bot.yaw) * 65;
    if (pointHitsNavalIsland(probeX, 2.0, probeZ, match.mapDef, 14)) {
      desiredHeading = wrapAngle(bot.yaw + bot.ai.orbitSide * 1.15);
    }

    const yawErr = wrapAngle(desiredHeading - bot.yaw);
    bot.rudderTarget = Math.max(-1, Math.min(1, -yawErr * 1.4));
    bot.throttle = gd > 45 ? (Math.abs(yawErr) > 1.0 ? 2 : 4) : 1;

    // Submarine AI dives when under fire or approaching enemies, surfaces when battery low
    if (bot.isSub) {
      if (bot.battery < 22) bot.targetDepth = 0;
      else if (target && bestD < 340 && bot.battery > 45) bot.targetDepth = IT_CONFIG.subPeriscopeDepth;
      else bot.targetDepth = 0;
    }

    // 4. Fire weapons & launch air wings tactically
    if (target) {
      // Lead moving targets slightly
      const leadT = Math.min(2.2, bestD / 210);
      const tx = target.x - Math.sin(target.yaw) * target.speed * leadT;
      const tz = target.z - Math.cos(target.yaw) * target.speed * leadT;
      bot.aimX = tx;
      bot.aimZ = tz;
      bot.lockTargetId = target.id;

      const hasLos = hasNavalLineOfSight(bot.x, bot.z, target.x, target.z, match.mapDef);
      if (hasLos && bestD < 560 && (!target.isSub || target.depth > -5.5)) {
        fireWeaponGroup(match, bot, "gun", tx, tz, now);
      }
      if (bestD < 780 && (!target.isSub || target.depth > -5.5)) {
        fireWeaponGroup(match, bot, "missile", target.x, target.z, now);
      }
      if (bestD < 410 && hasLos) {
        fireWeaponGroup(match, bot, "torp", tx, tz, now);
      }
      if (bot.weapons.airWings.length > 0 && bestD < 820) {
        launchAvailableAirWing(match, bot, target.x, target.z, now);
      }
    }

    // Emergency repair kit when below 55% HP
    if (bot.hp < bot.maxHp * 0.55 && now >= bot.repairCdUntil) {
      bot.repairCdUntil = now + 45000;
      bot.hp = Math.min(bot.maxHp, bot.hp + Math.round(bot.maxHp * 0.18));
    }
  }
  // ==================== MATCH TICK, SNAPSHOTS & SERVER LOOP ====================
  function buildShipSnapshot(pt) {
    return {
      id: pt.id,
      name: pt.name,
      team: pt.team,
      isBot: pt.isBot,
      tier: pt.tier,
      isSub: pt.isSub,
      x: Math.round(pt.x * 10) / 10,
      z: Math.round(pt.z * 10) / 10,
      depth: Math.round(pt.depth * 10) / 10,
      yaw: Math.round(pt.yaw * 1000) / 1000,
      turretYaw: Math.round(pt.turretYaw * 1000) / 1000,
      speed: Math.round(pt.speed * 10) / 10,
      hp: Math.round(pt.hp),
      maxHp: pt.maxHp,
      build: {
        name: pt.build.name,
        hullId: pt.build.hullId,
        paint: pt.build.paint,
        accent: pt.build.accent,
        slots: pt.build.slots
      }
    };
  }

  function tickMatch(match, dt, now) {
    if (!match) return;

    if (countHumansInMatch(match) === 0) {
      matches.delete(match.id);
      console.log(`[IRON TIDES] Removed empty match ${match.id}.`);
      return;
    }

    if (match.ended) {
      if ((now - match.endAt) >= 45000) {
        for (const pt of match.participants.values()) {
          if (!pt.isBot && pt.sessionId) {
            const ms = sessions.get(pt.sessionId);
            if (ms) leaveMatchToDrydock(ms);
          }
        }
        matches.delete(match.id);
      }
      return;
    }

    // 15-minute match time limit
    if (now >= match.endsAt) {
      const winTeam = match.scores.blue > match.scores.red
        ? "blue"
        : match.scores.red > match.scores.blue
          ? "red"
          : "draw";
      finishMatch(match, winTeam, "Time Limit Reached (15:00)", now);
      return;
    }

    // 1. Step AI Bots
    for (const pt of match.participants.values()) {
      if (pt.isBot) stepBotAI(match, pt, dt, now);
    }

    // 2. Step Naval Physics, Submarines & Auto-AA
    for (const pt of match.participants.values()) {
      stepShipPhysics(match, pt, dt, now);
    }

    // 3. Step Squadrons, Projectiles & Sector / Base Capture
    stepMatchSquadrons(match, dt, now);
    stepMatchProjectiles(match, dt, now);
    if (!match.ended) stepMatchSectors(match, dt, now);
    if (match.ended) return;

    const remainingSec = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
    const blueAlive = countTeamAlive(match, "blue");
    const redAlive = countTeamAlive(match, "red");

    // Pre-build visibility-filtered ship lists per team (submerged enemy subs stay stealth!)
    const blueViewShips = [];
    const redViewShips = [];
    for (const pt of match.participants.values()) {
      if (!pt.alive) continue;
      const snap = buildShipSnapshot(pt);
      if (isShipVisibleToTeam(match, pt, "blue", now)) blueViewShips.push(snap);
      if (isShipVisibleToTeam(match, pt, "red", now))  redViewShips.push(snap);
    }

    const projsOut = match.projectiles.map((pr) => ({
      id: pr.id,
      kind: pr.kind,
      team: pr.team,
      color: pr.color,
      x: Math.round(pr.x * 10) / 10,
      y: Math.round(pr.y * 10) / 10,
      z: Math.round(pr.z * 10) / 10,
      vx: Math.round(pr.vx * 10) / 10,
      vy: Math.round(pr.vy * 10) / 10,
      vz: Math.round(pr.vz * 10) / 10
    }));

    const squadsOut = match.squadrons.map((sq) => ({
      id: sq.id,
      team: sq.team,
      airId: sq.airId,
      isHeli: sq.isHeli,
      color: sq.def.color,
      planes: sq.planes,
      maxPlanes: sq.maxPlanes,
      hp: Math.round(sq.hp),
      maxHp: sq.maxHp,
      x: Math.round(sq.x * 10) / 10,
      y: Math.round(sq.y * 10) / 10,
      z: Math.round(sq.z * 10) / 10,
      yaw: Math.round(sq.yaw * 1000) / 1000
    }));

    const sectorsOut = match.sectors.map((sec) => ({
      id: sec.id,
      label: sec.label,
      x: sec.x,
      z: sec.z,
      isBase: sec.isBase,
      homeTeam: sec.homeTeam,
      owner: sec.owner,
      progress: Math.round(sec.progress),
      contested: sec.contested
    }));

    // 4. Send Personalized Frame to Each Human Captain
    for (const pt of match.participants.values()) {
      if (pt.isBot || !pt.sessionId) continue;
      const ms = sessions.get(pt.sessionId);
      if (!ms || !ms.ws || ms.ws.readyState !== 1 || ms.ws.bufferedAmount > 64000) continue;

      const calcGroupStatus = (arr) => {
        if (!arr || arr.length === 0) return { count: 0, ready: 0, minCdMs: 0, label: "" };
        let ready = 0, minCdMs = Infinity;
        for (const w of arr) {
          const rem = Math.max(0, w.nextFireAt - now);
          if (rem === 0) ready++;
          if (rem < minCdMs) minCdMs = rem;
        }
        return {
          count: arr.length,
          ready,
          minCdMs: ready > 0 ? 0 : (Number.isFinite(minCdMs) ? minCdMs : 0),
          label: arr[0].def.name
        };
      };

      const airStatus = (pt.weapons.airWings || []).map((w, idx) => ({
        index: idx,
        slotKey: w.slotKey,
        name: w.def.name,
        isHeli: Boolean(w.def.isHeli),
        airborne: Boolean(w.activeSquadId),
        cdMs: Math.max(0, w.readyAt - now)
      }));

      let spectateName = null;
      if (!pt.alive && pt.spectateTargetId) {
        const sp = match.participants.get(pt.spectateTargetId);
        if (sp && sp.alive) spectateName = `${sp.name} (${sp.build.name})`;
      }

      sendJson(ms.ws, {
        type: "match_frame",
        mode: match.mode,
        avgTier: match.avgTier,
        remainingSec,
        scores: match.scores,
        blueAlive,
        redAlive,
        sectors: sectorsOut,
        ships: pt.team === "blue" ? blueViewShips : redViewShips,
        projectiles: projsOut,
        squadrons: squadsOut,
        myAlive: pt.alive,
        myThrottle: pt.throttle,
        myRudder: Math.round(pt.rudder * 100) / 100,
        mySpeed: Math.round(pt.speed * 10) / 10,
        myMaxSpeed: pt.stats.maxSpeed,
        myIsSub: pt.isSub,
        myDepth: Math.round(pt.depth * 10) / 10,
        myTargetDepth: pt.targetDepth,
        myBattery: Math.round(pt.battery),
        mySonarCdMs: Math.max(0, pt.sonarCdUntil - now),
        myRepairCdMs: Math.max(0, pt.repairCdUntil - now),
        myLockTargetId: pt.lockTargetId,
        myGroups: {
          gun: calcGroupStatus(pt.weapons.guns),
          missile: calcGroupStatus(pt.weapons.missiles),
          torp: calcGroupStatus(pt.weapons.torps),
          aaCount: (pt.weapons.aa || []).length,
          air: airStatus
        },
        myKills: pt.kills,
        myDeaths: pt.deaths,
        myCaptures: pt.captures,
        myAirKills: pt.airKills,
        spectateTargetId: pt.spectateTargetId,
        spectateName
      });
    }
  }

  let lastTickAt = Date.now();
  let lastQueueBroadcastAt = 0;

  function serverTick() {
    try {
      const now = Date.now();
      const dt = Math.min(0.12, Math.max(0.015, (now - lastTickAt) / 1000));
      lastTickAt = now;

      let anyQueued = false;
      for (const mode of ["domination", "tdm"]) {
        queues[mode] = (queues[mode] || []).filter((e) => {
          const ms = sessions.get(e.sessionId);
          return Boolean(ms && !ms.matchId);
        });
        const list = queues[mode];
        if (list.length === 0) continue;
        anyQueued = true;

        // Check if any queued captain has a full ±1 Tier lobby OR reached 2-minute wait limit
        let launched = false;
        for (let i = 0; i < list.length; i++) {
          const anchor = list[i];
          const compat = getCompatibleEntries(mode, anchor);
          const oldest = compat.reduce((min, e) => Math.min(min, e.joinedAt), anchor.joinedAt);
          if (compat.length >= IT_CONFIG.teamSize * 2 || (now - oldest) >= IT_CONFIG.queueMaxWaitSec * 1000) {
            launchMatchForAnchor(mode, anchor, now);
            launched = true;
            break;
          }
        }
        if (!launched && (now - lastQueueBroadcastAt) >= 1000) {
          broadcastQueueStatuses(mode, now);
        }
      }
      if ((now - lastQueueBroadcastAt) >= 1000) lastQueueBroadcastAt = now;

      for (const match of Array.from(matches.values())) {
        tickMatch(match, dt, now);
      }

      if (!anyQueued && matches.size === 0 && loopTimer) {
        clearInterval(loopTimer);
        loopTimer = null;
      }
    } catch (err) {
      console.error("[IRON TIDES] serverTick CRASH:", err);
    }
  }

  function ensureLoop() {
    if (!loopTimer) {
      lastTickAt = Date.now();
      loopTimer = setInterval(serverTick, TICK_MS);
    }
  }

  // ==================== SESSION & WEBSOCKET HANDLERS ====================
  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        removeFromAllQueues(oldS);
        if (oldS.matchId) leaveMatchToDrydock(oldS);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = { id: sid, ws, acc, queueMode: null, matchId: null, participantId: null };
    ws._itId = sid;
    sessions.set(sid, session);
    sendJson(ws, { type: "auth_ok", name: acc.name });
    sendProfileSync(session);
  }

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", onlineCount: sessions.size, activeMatches: matches.size });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      try {
        if (msg.type === "register") {
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          if (name.length < 3) {
            sendJson(ws, { type: "auth_error", message: "Captain callsign must be at least 3 characters." });
            return;
          }
          if (password.length < 4 || password.length > 32) {
            sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." });
            return;
          }
          const key = name.toLowerCase();
          if (accounts.has(key)) {
            sendJson(ws, { type: "auth_error", message: "Callsign already exists. Switch to Sign In." });
            return;
          }
          const acc = { name, nameLower: key, passHash: hashPassword(key, password), profile: createFreshProfile() };
          accounts.set(key, acc);
          markDirty();
          saveAllToDb();
          spawnSession(ws, acc);
          return;
        }

        if (msg.type === "login") {
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          const key = name.toLowerCase();
          const acc = accounts.get(key);
          if (!acc) {
            sendJson(ws, { type: "auth_error", message: "Callsign not found. Select New Captain to register." });
            return;
          }
          if (acc.passHash !== hashPassword(key, password)) {
            sendJson(ws, { type: "auth_error", message: "Incorrect password." });
            return;
          }
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._itId);
        if (!s) return;
        const prof = s.acc.profile;

        // ==================== DRYDOCK / SHIPYARD HANDLERS ====================
        if (msg.type === "select_ship") {
          if (s.matchId) return;
          const sid = String(msg.shipId || "");
          if (prof.ships.some((sh) => sh.id === sid)) {
            prof.selectedShipId = sid;
            markDirty();
            sendProfileSync(s);
          }
          return;
        }

        if (msg.type === "save_ship") {
          if (s.matchId || s.queueMode) {
            sendJson(ws, { type: "toast", text: "Leave queue/battle before refitting your Warship!", color: "#f59e0b" });
            return;
          }
          const sid = String(msg.ship?.id || prof.selectedShipId || "");
          const idx = prof.ships.findIndex((sh) => sh.id === sid);
          if (idx < 0) return;
          const clean = sanitizeShipBuild(msg.ship, prof.ships[idx], prof.unlocked);
          prof.ships[idx] = clean;
          prof.selectedShipId = clean.id;
          markDirty();
          const st = computeShipStats(clean);
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, {
            type: "toast",
            text: st.valid
              ? `Saved "${clean.name}" — Tier ${st.tier} Sea-Ready!`
              : `Saved "${clean.name}" (Warning: ${st.issues[0]})`,
            color: st.valid ? "#4ade80" : "#f59e0b"
          });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "reset_preset") {
          if (s.matchId || s.queueMode) return;
          const sid = String(msg.shipId || prof.selectedShipId || "");
          const idx = prof.ships.findIndex((sh) => sh.id === sid);
          if (idx < 0) return;
          const starters = createStarterShips();
          prof.ships[idx] = starters[idx] || starters[0];
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: `Restored starter blueprint "${prof.ships[idx].name}".`, color: "#38bdf8" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "buy_part") {
          if (s.matchId) return;
          const cat = String(msg.category || "");
          const partId = String(msg.partId || "");
          const table = cat === "hulls" ? HULLS
            : cat === "engines" ? ENGINES
            : cat === "armors" ? ARMORS
            : cat === "weapons" ? WEAPONS
            : cat === "air" ? AIRCRAFT
            : null;
          if (!table || !table[partId]) return;
          const def = table[partId];
          const unlList = prof.unlocked[cat];
          if (!Array.isArray(unlList)) return;
          if (unlList.includes(partId)) {
            sendJson(ws, { type: "toast", text: `${def.name} is already unlocked!`, color: "#94a3b8" });
            return;
          }
          if ((prof.credits || 0) < (def.cost || 0)) {
            sendJson(ws, { type: "toast", text: `Need ${def.cost} Credits (you have ${prof.credits || 0}).`, color: "#f87171" });
            return;
          }
          prof.credits -= def.cost;
          unlList.push(partId);
          markDirty();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, { type: "toast", text: `Unlocked ${def.name}! Available in Shipyard Refit.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // ==================== TIER ±1 MATCHMAKING QUEUE HANDLERS ====================
        if (msg.type === "queue_join") {
          if (s.matchId) return;
          const mode = msg.mode === "tdm" ? "tdm" : "domination";
          const mapPref = NAVAL_MAPS[msg.mapPref] ? String(msg.mapPref) : "random";

          const ship = getSelectedShipForSession(s);
          const st = computeShipStats(ship);
          if (!st.valid) {
            sendJson(ws, {
              type: "toast",
              text: `Cannot sail "${ship.name}": ${st.issues[0]}. Fix in Shipyard Refit!`,
              color: "#ef4444"
            });
            return;
          }

          removeFromAllQueues(s);
          const now = Date.now();
          queues[mode].push({ sessionId: s.id, tier: st.tier, mapPref, joinedAt: now });
          s.queueMode = mode;

          const minT = Math.max(1, st.tier - IT_CONFIG.tierSpread);
          const maxT = Math.min(10, st.tier + IT_CONFIG.tierSpread);
          sendJson(ws, {
            type: "toast",
            text: `Searching 5v5 ${mode === "tdm" ? "Fleet Deathmatch" : "Territory Capture"} (Tier ${minT}–${maxT})...`,
            color: "#38bdf8"
          });
          broadcastQueueStatuses(mode, now);
          ensureLoop();
          return;
        }

        if (msg.type === "queue_cancel") {
          removeFromAllQueues(s);
          sendJson(ws, { type: "toast", text: "Fleet deployment cancelled.", color: "#facc15" });
          return;
        }

        if (msg.type === "queue_force_start") {
          if (s.matchId || !s.queueMode) return;
          const list = queues[s.queueMode] || [];
          const myEntry = list.find((e) => e.sessionId === s.id);
          if (myEntry) launchMatchForAnchor(s.queueMode, myEntry, Date.now());
          return;
        }

        // ==================== IN-BATTLE HANDLERS ====================
        const match = s.matchId ? matches.get(s.matchId) : null;
        if (!match) return;
        const part = s.participantId ? match.participants.get(s.participantId) : null;
        if (!part) return;

        if (msg.type === "leave_match") {
          leaveMatchToDrydock(s);
          return;
        }

        if (match.ended) return;

        if (msg.type === "ship_ctrl") {
          if (!part.alive) return;
          if (typeof msg.throttle === "number" && Number.isFinite(msg.throttle)) {
            part.throttle = Math.max(-1, Math.min(4, Math.round(msg.throttle)));
          }
          if (typeof msg.rudder === "number" && Number.isFinite(msg.rudder)) {
            part.rudderTarget = Math.max(-1, Math.min(1, msg.rudder));
          }
          if (part.isSub && typeof msg.targetDepth === "number" && Number.isFinite(msg.targetDepth)) {
            part.targetDepth = Math.max(IT_CONFIG.subMaxDepth, Math.min(0, msg.targetDepth));
          }
          if (typeof msg.aimX === "number" && Number.isFinite(msg.aimX)) part.aimX = msg.aimX;
          if (typeof msg.aimZ === "number" && Number.isFinite(msg.aimZ)) part.aimZ = msg.aimZ;
          if (msg.lockTargetId !== undefined) {
            part.lockTargetId = msg.lockTargetId ? String(msg.lockTargetId) : null;
          }
          return;
        }

        if (msg.type === "fire_group") {
          if (!part.alive) return;
          const group = String(msg.group || "gun");
          const ax = Number.isFinite(msg.aimX) ? msg.aimX : part.aimX;
          const az = Number.isFinite(msg.aimZ) ? msg.aimZ : part.aimZ;
          if (group === "air" && Number.isInteger(msg.wingIndex)) {
            launchAvailableAirWing(match, part, ax, az, Date.now(), msg.wingIndex);
          } else {
            fireWeaponGroup(match, part, group, ax, az, Date.now());
          }
          return;
        }

        if (msg.type === "sonar_ping") {
          if (!part.alive) return;
          const now = Date.now();
          if (now < part.sonarCdUntil) return;
          part.sonarCdUntil = now + 18000;
          part.sonarPingUntil = now + 2000;

          let spottedSubs = 0;
          for (const other of match.participants.values()) {
            if (!other.alive || other.team === part.team) continue;
            if (Math.hypot(other.x - part.x, other.z - part.z) <= 310) {
              other.spottedUntil = Math.max(other.spottedUntil, now + 9500);
              if (other.isSub) spottedSubs++;
            }
          }

          broadcastToMatch(match, {
            type: "sonar_fx",
            x: Math.round(part.x),
            z: Math.round(part.z),
            team: part.team
          });
          sendJson(ws, {
            type: "toast",
            text: spottedSubs > 0
              ? `SONAR CONTACT! ${spottedSubs} enemy submarine${spottedSubs > 1 ? "s" : ""} revealed for 9s!`
              : "Active Sonar sweep complete — no submerged contacts in 310m.",
            color: spottedSubs > 0 ? "#4ade80" : "#38bdf8"
          });
          return;
        }

        if (msg.type === "repair_kit") {
          if (!part.alive) return;
          const now = Date.now();
          if (now < part.repairCdUntil || part.hp >= part.maxHp) return;
          part.repairCdUntil = now + 42000;
          const heal = Math.round(part.maxHp * 0.20);
          part.hp = Math.min(part.maxHp, part.hp + heal);
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: `Damage Control restored +${heal} Hull HP!`, color: "#4ade80" });
          return;
        }

        if (msg.type === "spectate_cycle") {
          if (part.alive) return;
          const dir = Number(msg.dir) < 0 ? -1 : 1;
          let candidates = [];
          for (const pt of match.participants.values()) {
            if (pt.id !== part.id && pt.team === part.team && pt.alive) candidates.push(pt);
          }
          if (candidates.length === 0) {
            for (const pt of match.participants.values()) {
              if (pt.id !== part.id && pt.alive) candidates.push(pt);
            }
          }
          if (candidates.length === 0) { part.spectateTargetId = null; return; }
          const curIdx = candidates.findIndex((c) => c.id === part.spectateTargetId);
          const nextIdx = curIdx < 0 ? 0 : (curIdx + dir + candidates.length) % candidates.length;
          part.spectateTargetId = candidates[nextIdx].id;
          return;
        }
      } catch (err) {
        console.error(`[IRON TIDES] ws message CRASH (${msg?.type}):`, err);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._itId);
      if (s) {
        removeFromAllQueues(s);
        if (s.matchId) leaveMatchToDrydock(s);
        sessions.delete(ws._itId);
        markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  setInterval(async () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    if (saveDirty) await saveAllToDb();
  }, 15000);
}
