// =========================================================================
// mt/gameServer.js — MECHSTRIKE Authoritative 5v5 Arena Server (ES Module)
// Isolated Routes (/mt, /mt/ws) • PostgreSQL Persistence • Modular Hangar
// 5v5 Matchmaking (2-min wait + AI Bot Backfill) • Capture Sectors & TDM
// 3-Mech Fleet Deployment • TDM Repair Cooldown • Spectator & 20-min Limit
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  MT_CONFIG,
  LEGS,
  TORSOS,
  SHOULDERS,
  WEAPONS,
  MAPS,
  MAP_ORDER,
  createStarterMechs,
  createStarterUnlocked,
  computeMechStats,
  sanitizeMechBuild,
  getArenaFloorAt,
  resolveArenaHorizontalCollision,
  pointHitsArenaObstacle,
  hasArenaLineOfSight
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "MT_DATA_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const TDM_SCORE_LIMIT = 50;

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js"
]);

const BOT_CALLSIGNS = [
  "Kuro-07", "Valkyrie-AI", "Ronin-X", "Aegis-9", "Apex-Zero",
  "Zephyr-4", "Shogun-Mk3", "Pulse-11", "Helios-V", "Spectre-AI",
  "Onyx-5", "Mirage-8", "Titan-Core", "Nova-6", "Blitz-02"
];

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|MECHSTRIKE_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createFreshProfile() {
  return {
    credits: 600,
    unlocked: createStarterUnlocked(),
    mechs: createStarterMechs(),
    selectedMechId: "mech_1",
    stats: { matches: 0, wins: 0, kills: 0, deaths: 0, captures: 0 }
  };
}

function buildBotFleet(team) {
  const presets = createStarterMechs();
  const teamPaint = team === "blue" ? "#0ea5e9" : "#ef4444";
  const teamAccent = team === "blue" ? "#38bdf8" : "#facc15";

  const extraBuilds = [
    {
      id: "bot_b1",
      name: "VALKYRIE-AIR",
      role: "Skirmisher",
      paint: teamPaint,
      accent: "#22d3ee",
      legsId: "legs_hover",
      torsoId: "torso_vanguard",
      leftShoulderId: "sh_twin_med",
      rightShoulderId: "sh_striker",
      weapons: {
        L0: "wpn_ion_lance",
        L1: "wpn_kinetic_rifle",
        R0: "wpn_plasma_scatter",
        R1: "wpn_micro_missiles",
        TOP: "wpn_kinetic_rifle"
      }
    },
    {
      id: "bot_b2",
      name: "COLOSSUS-SIEGE",
      role: "Juggernaut",
      paint: teamPaint,
      accent: "#eab308",
      legsId: "legs_colossus",
      torsoId: "torso_bastion",
      leftShoulderId: "sh_bulwark",
      rightShoulderId: "sh_juggernaut",
      weapons: {
        L0: "wpn_vulcan_gatling",
        L1: "wpn_pulse_smg",
        R0: "wpn_nova_mortar",
        TOP: "wpn_rail_cannon"
      }
    }
  ];

  // Pick 3 varied valid mechs for each bot's fleet
  const pool = [...presets, ...extraBuilds].map((b, idx) => ({
    ...JSON.parse(JSON.stringify(b)),
    id: `bm_${idx + 1}`,
    paint: teamPaint,
    accent: teamAccent
  }));

  // Shuffle deterministically-random
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  return pool.slice(0, 3);
}

function createWeaponRuntimeFromStats(stats) {
  const list = [];
  for (const eq of (stats.equipped || [])) {
    const w = eq.weapon;
    list.push({
      slotKey: eq.slotKey,
      side: eq.side,
      idx: eq.idx,
      weaponId: w.id,
      ammo: w.mag,
      maxMag: w.mag,
      nextFireAt: 0,
      reloadEndAt: 0
    });
  }
  return list;
}

export function attachMechStrike(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  const queues = {
    domination: { entries: [], openedAt: 0 },
    tdm:        { entries: [], openedAt: 0 }
  };
  const matches = new Map();

  let nextSessionId = 1;
  let nextMatchSeq = 1;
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
      const payload = {
        version: 1,
        accounts: Array.from(accounts.values())
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[MECHSTRIKE] DB save error:", e.message);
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
          legs: Array.from(new Set([...baseUnl.legs, ...(a.profile?.unlocked?.legs || [])])),
          torsos: Array.from(new Set([...baseUnl.torsos, ...(a.profile?.unlocked?.torsos || [])])),
          shoulders: Array.from(new Set([...baseUnl.shoulders, ...(a.profile?.unlocked?.shoulders || [])])),
          weapons: Array.from(new Set([...baseUnl.weapons, ...(a.profile?.unlocked?.weapons || [])]))
        };
        const starters = createStarterMechs();
        const rawMechs = Array.isArray(a.profile?.mechs) && a.profile.mechs.length === 3
          ? a.profile.mechs
          : starters;
        pr.mechs = rawMechs.map((m, i) => sanitizeMechBuild(m, starters[i], pr.unlocked));
        pr.selectedMechId = pr.mechs.some((m) => m.id === pr.selectedMechId)
          ? pr.selectedMechId
          : pr.mechs[0].id;
        pr.stats = Object.assign(base.stats, a.profile?.stats || {});
        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          profile: pr
        });
      }
      console.log(`[MECHSTRIKE] Loaded ${accounts.size} pilot accounts.`);
    } catch (e) {
      console.error("[MECHSTRIKE] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 2800);

  // ==================== ISOLATED HTTP ROUTES (/mt) ====================
  app.get("/mt", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/mt/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/mt/health", (req, res) => {
    res.json({
      status: "ok",
      game: "MECHSTRIKE",
      online: sessions.size,
      activeMatches: matches.size,
      queueDomination: queues.domination.entries.length,
      queueTdm: queues.tdm.entries.length
    });
  });
  app.get("/mt/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  // ==================== SAFE MULTI-PATH WEBSOCKET UPGRADE (/mt/ws) ====================
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/mt/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  // ==================== PROFILE & QUEUE SYNC ====================
  function sendProfileSync(session) {
    const p = session.acc.profile;
    sendJson(session.ws, {
      type: "profile_sync",
      name: session.acc.name,
      credits: p.credits,
      unlocked: p.unlocked,
      mechs: p.mechs,
      selectedMechId: p.selectedMechId,
      stats: p.stats,
      onlineCount: sessions.size,
      activeMatches: matches.size
    });
  }

  function removeFromAllQueues(session) {
    if (!session.queueMode) return;
    const q = queues[session.queueMode];
    if (q) {
      q.entries = q.entries.filter((e) => e.sessionId !== session.id);
      if (q.entries.length === 0) q.openedAt = 0;
    }
    session.queueMode = null;
    sendJson(session.ws, { type: "queue_left" });
  }

  function getValidMechsForSession(session) {
    const valid = [];
    for (const m of (session.acc.profile.mechs || [])) {
      const st = computeMechStats(m);
      if (st.valid) valid.push(JSON.parse(JSON.stringify(m)));
    }
    return valid;
  }

  function broadcastQueueStatus(mode, now) {
    const q = queues[mode];
    if (!q || q.entries.length === 0) return;
    const elapsed = Math.max(0, Math.floor((now - q.openedAt) / 1000));
    const remaining = Math.max(0, MT_CONFIG.queueMaxWaitSec - elapsed);
    const payload = {
      type: "queue_status",
      mode,
      playersInQueue: q.entries.length,
      needed: MT_CONFIG.teamSize * 2,
      remainingSec: remaining
    };
    for (const entry of q.entries) {
      const ms = sessions.get(entry.sessionId);
      if (ms) sendJson(ms.ws, payload);
    }
  }

  // ==================== MATCH CREATION (5v5 WITH AI BOT FILL) ====================
  function createParticipantFromSession(session, team, slotIdx, validMechs) {
    return {
      id: `p_${session.id}`,
      sessionId: session.id,
      name: session.acc.name,
      isBot: false,
      team,
      slotIdx,
      fleet: validMechs.map((m) => ({
        mechId: m.id,
        build: JSON.parse(JSON.stringify(m)),
        status: "ready",      // "ready" | "active" | "cooldown" | "destroyed"
        readyAt: 0
      })),
      activeMechIndex: -1,
      alive: false,
      spectateTargetId: null,
      kills: 0,
      deaths: 0,
      captures: 0,
      damageDealt: 0,
      // Live physical state
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      yaw: team === "blue" ? -Math.PI * 0.5 : Math.PI * 0.5,
      pitch: 0,
      grounded: true,
      hp: 0, maxHp: 1,
      armor: 0, maxArmor: 1,
      fuel: 100, maxFuel: 100,
      dashUntil: 0, dashCdUntil: 0, dashVx: 0, dashVz: 0,
      lastDamagedAt: 0,
      weapons: [],
      stats: null,
      build: null,
      input: {
        up: false, down: false, left: false, right: false,
        jump: false, dash: false, firePrimary: false, fireAll: false,
        reload: false, yaw: 0, pitch: 0
      }
    };
  }

  function createBotParticipant(matchId, team, slotIdx, botNum) {
    const fleetBuilds = buildBotFleet(team);
    const botName = BOT_CALLSIGNS[(botNum + slotIdx * 3) % BOT_CALLSIGNS.length];
    return {
      id: `bot_${matchId}_${team}_${slotIdx}`,
      sessionId: null,
      name: `${botName} [BOT]`,
      isBot: true,
      team,
      slotIdx,
      fleet: fleetBuilds.map((m) => ({
        mechId: m.id,
        build: m,
        status: "ready",
        readyAt: 0
      })),
      activeMechIndex: -1,
      alive: false,
      spectateTargetId: null,
      kills: 0,
      deaths: 0,
      captures: 0,
      damageDealt: 0,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      yaw: team === "blue" ? -Math.PI * 0.5 : Math.PI * 0.5,
      pitch: 0,
      grounded: true,
      hp: 0, maxHp: 1,
      armor: 0, maxArmor: 1,
      fuel: 100, maxFuel: 100,
      dashUntil: 0, dashCdUntil: 0, dashVx: 0, dashVz: 0,
      lastDamagedAt: 0,
      weapons: [],
      stats: null,
      build: null,
      // Bot AI brain
      ai: {
        goalX: 0, goalZ: 0,
        strafeDir: Math.random() < 0.5 ? 1 : -1,
        nextDecisionAt: 0,
        respawnAt: 0,
        targetId: null
      },
      input: {
        up: false, down: false, left: false, right: false,
        jump: false, dash: false, firePrimary: false, fireAll: false,
        reload: false, yaw: 0, pitch: 0
      }
    };
  }

  function spawnParticipantMech(match, part, fleetIdx, now) {
    if (!part || !part.fleet[fleetIdx]) return false;
    const slot = part.fleet[fleetIdx];
    if (slot.status !== "ready") return false;

    const mapDef = match.mapDef;
    const spawns = part.team === "blue" ? mapDef.blueSpawns : mapDef.redSpawns;
    const sp = spawns[part.slotIdx % spawns.length] || { x: part.team === "blue" ? -155 : 155, z: 0 };

    const st = computeMechStats(slot.build);
    slot.status = "active";
    part.activeMechIndex = fleetIdx;
    part.build = slot.build;
    part.stats = st;
    part.weapons = createWeaponRuntimeFromStats(st);

    part.x = sp.x + (Math.random() - 0.5) * 4;
    part.z = sp.z + (Math.random() - 0.5) * 4;
    part.y = getArenaFloorAt(part.x, part.z, 2.0, mapDef, 2.6);
    part.vx = 0; part.vy = 0; part.vz = 0;
    part.yaw = part.team === "blue" ? -Math.PI * 0.5 : Math.PI * 0.5;
    part.pitch = 0;
    part.grounded = true;
    part.maxHp = st.maxHp;
    part.hp = st.maxHp;
    part.maxArmor = st.maxArmor;
    part.armor = st.maxArmor;
    part.maxFuel = st.fuelMax;
    part.fuel = st.fuelMax;
    part.dashUntil = 0;
    part.dashCdUntil = 0;
    part.lastDamagedAt = now;
    part.alive = true;
    part.spectateTargetId = null;

    if (!part.isBot && part.sessionId) {
      const ms = sessions.get(part.sessionId);
      if (ms) {
        sendJson(ms.ws, {
          type: "mech_deployed",
          mechIndex: fleetIdx,
          mechName: slot.build.name,
          yaw: part.yaw
        });
      }
    }
    return true;
  }

  function launchMatchFromQueue(mode, now) {
    const q = queues[mode];
    if (!q || q.entries.length === 0) return;

    const batch = q.entries.splice(0, MT_CONFIG.teamSize * 2);
    if (q.entries.length === 0) q.openedAt = 0;
    else q.openedAt = now;

    // Pick map (respects first player's map vote if valid, else random)
    const votedMap = batch[0]?.mapPref;
    const mapId = (votedMap && MAPS[votedMap]) ? votedMap : MAP_ORDER[Math.floor(Math.random() * MAP_ORDER.length)];
    const mapDef = MAPS[mapId];

    const matchId = `M${nextMatchSeq++}`;
    const participants = new Map();
    const blueList = [];
    const redList = [];

    // Alternate human players across blue & red teams for balance
    for (let i = 0; i < batch.length; i++) {
      const s = sessions.get(batch[i].sessionId);
      if (!s || s.matchId) continue;
      s.queueMode = null;
      const validMechs = getValidMechsForSession(s);
      if (validMechs.length === 0) continue;

      const team = blueList.length <= redList.length ? "blue" : "red";
      const slotIdx = team === "blue" ? blueList.length : redList.length;
      const part = createParticipantFromSession(s, team, slotIdx, validMechs);
      participants.set(part.id, part);
      if (team === "blue") blueList.push(part);
      else redList.push(part);

      s.matchId = matchId;
      s.participantId = part.id;
    }

    if (participants.size === 0) return;

    // Fill remaining slots up to 5v5 with AI Bots
    let botCounter = nextMatchSeq * 11;
    while (blueList.length < MT_CONFIG.teamSize) {
      const b = createBotParticipant(matchId, "blue", blueList.length, botCounter++);
      participants.set(b.id, b);
      blueList.push(b);
    }
    while (redList.length < MT_CONFIG.teamSize) {
      const b = createBotParticipant(matchId, "red", redList.length, botCounter++);
      participants.set(b.id, b);
      redList.push(b);
    }

    const sectors = mode === "domination"
      ? mapDef.sectors.map((sec) => ({
          id: sec.id,
          label: sec.label,
          x: sec.x, y: sec.y || 0, z: sec.z,
          owner: "neutral",      // "neutral" | "blue" | "red"
          progress: 0,           // -100 (red) .. 0 (neutral) .. +100 (blue)
          contested: false
        }))
      : [];

    const match = {
      id: matchId,
      mode,
      mapId,
      mapDef,
      startedAt: now,
      endsAt: now + MT_CONFIG.matchDurationSec * 1000,
      nextSectorScoreAt: now + 2000,
      scores: { blue: 0, red: 0 },
      participants,
      sectors,
      projectiles: [],
      ended: false,
      endAt: 0
    };

    // Deploy initial mech #0 for every participant (humans start with their selected valid mech)
    for (const part of participants.values()) {
      let startIdx = 0;
      if (!part.isBot && part.sessionId) {
        const ms = sessions.get(part.sessionId);
        const selId = ms?.acc?.profile?.selectedMechId;
        const foundIdx = part.fleet.findIndex((f) => f.mechId === selId);
        if (foundIdx >= 0) startIdx = foundIdx;
      }
      spawnParticipantMech(match, part, startIdx, now);
    }

    matches.set(matchId, match);

    const rosterMeta = Array.from(participants.values()).map((pt) => ({
      id: pt.id,
      name: pt.name,
      team: pt.team,
      isBot: pt.isBot
    }));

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
        myId: part.id,
        myTeam: part.team,
        initialYaw: part.yaw,
        roster: rosterMeta
      });
    }

    console.log(`[MECHSTRIKE] Launched ${matchId} (${mode.toUpperCase()} on ${mapDef.name}) — Humans: ${batch.length}, Bots: ${10 - batch.length}`);
    ensureLoop();
  }
  // ==================== MATCH COMBAT, SECTORS, BOT AI & PHYSICS ====================
  function broadcastToMatch(match, obj) {
    if (!match) return;
    const raw = JSON.stringify(obj);
    for (const part of match.participants.values()) {
      if (part.isBot || !part.sessionId) continue;
      const ms = sessions.get(part.sessionId);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  function countTeamRemainingMechs(match, team) {
    let alive = 0, reserve = 0;
    for (const pt of match.participants.values()) {
      if (pt.team !== team) continue;
      if (pt.alive) alive++;
      for (const f of pt.fleet) {
        if (f.status === "ready" || f.status === "cooldown") reserve++;
      }
    }
    return { alive, reserve, total: alive + reserve };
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
    // Fallback to any alive mech if whole team is waiting on cooldown
    for (const pt of match.participants.values()) {
      if (pt.id !== part.id && pt.alive) return pt.id;
    }
    return null;
  }

  function finishMatch(match, winnerTeam, reason, now) {
    if (!match || match.ended) return;
    match.ended = true;
    match.endAt = now;
    match.winnerTeam = winnerTeam; // "blue" | "red" | "draw"
    match.endReason = reason;

    const scoreboard = Array.from(match.participants.values())
      .map((pt) => ({
        id: pt.id,
        name: pt.name,
        team: pt.team,
        isBot: pt.isBot,
        kills: pt.kills,
        deaths: pt.deaths,
        captures: pt.captures,
        damage: Math.round(pt.damageDealt)
      }))
      .sort((a, b) => (b.kills * 100 + b.captures * 80 + b.damage * 0.05) - (a.kills * 100 + a.captures * 80 + a.damage * 0.05));

    for (const pt of match.participants.values()) {
      if (pt.isBot || !pt.sessionId) continue;
      const ms = sessions.get(pt.sessionId);
      if (!ms) continue;

      const won = winnerTeam === pt.team;
      const draw = winnerTeam === "draw";
      const reward = (won ? 350 : draw ? 200 : 140) + pt.kills * 45 + pt.captures * 60 + Math.min(250, Math.floor(pt.damageDealt / 35));

      const prof = ms.acc.profile;
      prof.credits = (prof.credits || 0) + reward;
      prof.stats.matches = (prof.stats.matches || 0) + 1;
      if (won) prof.stats.wins = (prof.stats.wins || 0) + 1;
      prof.stats.kills = (prof.stats.kills || 0) + pt.kills;
      prof.stats.deaths = (prof.stats.deaths || 0) + pt.deaths;
      prof.stats.captures = (prof.stats.captures || 0) + pt.captures;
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

    console.log(`[MECHSTRIKE] Match ${match.id} ended -> Winner: ${winnerTeam.toUpperCase()} (${reason})`);
  }

  function leaveMatchToHangar(session) {
    if (!session) return;
    const match = session.matchId ? matches.get(session.matchId) : null;
    if (match && session.participantId) {
      const part = match.participants.get(session.participantId);
      if (part) {
        if (!match.ended) {
          // Convert departing human's slot into an AI bot so the 5v5 stays fair for remaining players!
          part.isBot = true;
          part.sessionId = null;
          part.name = `${part.name} [AI]`;
          part.ai = {
            goalX: part.x,
            goalZ: part.z,
            strafeDir: Math.random() < 0.5 ? 1 : -1,
            nextDecisionAt: 0,
            respawnAt: Date.now() + 2000,
            targetId: null
          };
        } else {
          part.sessionId = null;
        }
      }
      if (countHumansInMatch(match) === 0) {
        matches.delete(match.id);
        console.log(`[MECHSTRIKE] Closed empty match ${match.id}.`);
      }
    }

    session.matchId = null;
    session.participantId = null;
    sendJson(session.ws, { type: "hangar_enter" });
    sendProfileSync(session);
  }

  function handleMechDestroyed(match, victim, attacker, now) {
    if (!victim || !victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.armor = 0;
    victim.deaths++;

    const slot = victim.fleet[victim.activeMechIndex];
    if (slot) {
      if (match.mode === "tdm") {
        slot.status = "cooldown";
        slot.readyAt = now + MT_CONFIG.tdmRespawnCooldownSec * 1000;
      } else {
        slot.status = "destroyed";
        slot.readyAt = 0;
      }
    }
    victim.activeMechIndex = -1;

    if (attacker && attacker.team !== victim.team) {
      attacker.kills++;
      const pts = match.mode === "tdm" ? MT_CONFIG.killPointsTdm : MT_CONFIG.killPointsDom;
      match.scores[attacker.team] += pts;
    }

    broadcastToMatch(match, {
      type: "mech_exploded",
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      attackerId: attacker ? attacker.id : null,
      attackerName: attacker ? attacker.name : "Arena",
      attackerTeam: attacker ? attacker.team : null,
      x: Math.round(victim.x * 10) / 10,
      y: Math.round((victim.y + 3.6) * 10) / 10,
      z: Math.round(victim.z * 10) / 10
    });

    if (victim.isBot) {
      if (victim.ai) victim.ai.respawnAt = now + 2600;
    } else if (victim.sessionId) {
      victim.spectateTargetId = pickSpectateTarget(match, victim);
      const ms = sessions.get(victim.sessionId);
      if (ms) {
        const hasReady = victim.fleet.some((f) => f.status === "ready");
        sendJson(ms.ws, {
          type: "you_destroyed",
          attackerName: attacker ? attacker.name : "Enemy Mech",
          mode: match.mode,
          hasReadyMechs: hasReady,
          spectateTargetId: victim.spectateTargetId
        });
      }
    }

    // Check immediate victory conditions
    if (match.mode === "tdm" && attacker && match.scores[attacker.team] >= TDM_SCORE_LIMIT) {
      finishMatch(match, attacker.team, `Score Limit Reached (${TDM_SCORE_LIMIT} Kills)`, now);
      return;
    }

    if (match.mode === "domination") {
      const rem = countTeamRemainingMechs(match, victim.team);
      if (rem.total === 0) {
        const winTeam = victim.team === "blue" ? "red" : "blue";
        finishMatch(match, winTeam, "All Enemy Mechs Eliminated!", now);
      }
    }
  }

  function applyDamageToMech(match, victim, rawDmg, attacker, now) {
    if (!victim || !victim.alive || match.ended) return;
    if (attacker && attacker.team === victim.team) return; // Friendly fire disabled

    const dmg = Math.max(1, Math.round(rawDmg));
    victim.lastDamagedAt = now;
    if (attacker) attacker.damageDealt += dmg;

    let rem = dmg;
    if (victim.armor > 0) {
      const absorbed = Math.min(victim.armor, rem);
      victim.armor -= absorbed;
      rem -= absorbed;
    }
    if (rem > 0) {
      victim.hp = Math.max(0, victim.hp - rem);
    }

    if (attacker && !attacker.isBot && attacker.sessionId) {
      const ams = sessions.get(attacker.sessionId);
      if (ams) {
        sendJson(ams.ws, {
          type: "hit_confirm",
          dmg,
          killed: victim.hp <= 0,
          armorHit: rem <= 0
        });
      }
    }

    if (victim.hp <= 0) {
      handleMechDestroyed(match, victim, attacker, now);
    }
  }

  function getWeaponMuzzleWorld(part, wState) {
    const yaw = part.yaw;
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    let localX = 0, localY = 5.4, localZ = -2.4;

    if (wState.side === "L") {
      localX = -2.65 - (wState.idx * 0.45);
      localY = 5.05 + (wState.idx * 0.85);
      localZ = -2.35;
    } else if (wState.side === "R") {
      localX = 2.65 + (wState.idx * 0.45);
      localY = 5.05 + (wState.idx * 0.85);
      localZ = -2.35;
    } else {
      localX = 0;
      localY = 6.95;
      localZ = -1.6;
    }

    return {
      x: part.x + localX * cosY + localZ * sinY,
      y: part.y + localY,
      z: part.z - localX * sinY + localZ * cosY
    };
  }

  function fireParticipantWeapons(match, part, now, fireArms, fireAll) {
    if (!part.alive || match.ended) return;
    if (!fireArms && !fireAll) return;

    const firedBatch = [];
    for (const ws of part.weapons) {
      if (ws.reloadEndAt > now) continue;
      if (ws.ammo <= 0) {
        const wDef = WEAPONS[ws.weaponId];
        if (wDef) ws.reloadEndAt = now + Math.round(wDef.reloadSec * 1000);
        continue;
      }
      if (now < ws.nextFireAt) continue;
      if (!fireAll && ws.side === "TOP" && part.weapons.some((o) => o.side !== "TOP")) continue;

      const wDef = WEAPONS[ws.weaponId];
      if (!wDef) continue;

      ws.ammo--;
      ws.nextFireAt = now + Math.round(wDef.fireRate * 1000);
      if (ws.ammo <= 0) {
        ws.reloadEndAt = now + Math.round(wDef.reloadSec * 1000);
      }

      const muzzle = getWeaponMuzzleWorld(part, ws);
      const pellets = wDef.pellets || 1;
      const maxAge = Math.max(0.25, (wDef.range || 180) / Math.max(80, wDef.projSpeed || 250));

      for (let p = 0; p < pellets; p++) {
        const sp = wDef.spread || 0.01;
        const aimYaw = part.yaw + (Math.random() - 0.5) * 2 * sp;
        const aimPitch = Math.max(-0.95, Math.min(0.95, part.pitch + (Math.random() - 0.5) * 2 * sp));
        const cp = Math.cos(aimPitch), spA = Math.sin(aimPitch);
        const dirX = -Math.sin(aimYaw) * cp;
        const dirY = spA;
        const dirZ = -Math.cos(aimYaw) * cp;

        match.projectiles.push({
          shooterId: part.id,
          team: part.team,
          x: muzzle.x,
          y: muzzle.y,
          z: muzzle.z,
          vx: dirX * wDef.projSpeed,
          vy: dirY * wDef.projSpeed,
          vz: dirZ * wDef.projSpeed,
          damage: wDef.damage,
          splash: wDef.splash || 0,
          kind: wDef.kind,
          color: wDef.color,
          age: 0,
          maxAge
        });

        if (p === 0) {
          firedBatch.push({
            x: Math.round(muzzle.x * 10) / 10,
            y: Math.round(muzzle.y * 10) / 10,
            z: Math.round(muzzle.z * 10) / 10,
            dx: Math.round(dirX * 1000) / 1000,
            dy: Math.round(dirY * 1000) / 1000,
            dz: Math.round(dirZ * 1000) / 1000,
            spd: wDef.projSpeed,
            maxAge: Math.round(maxAge * 100) / 100,
            kind: wDef.kind,
            color: wDef.color,
            pellets,
            spread: sp
          });
        }
      }
    }

    if (firedBatch.length > 0) {
      broadcastToMatch(match, {
        type: "shots_fired",
        shooterId: part.id,
        shots: firedBatch
      });
    }
  }

  function triggerProjectileSplash(match, pr, impX, impY, impZ, directVictimId, now) {
    if (!pr.splash || pr.splash <= 0) return;
    const shooter = match.participants.get(pr.shooterId) || null;
    for (const pt of match.participants.values()) {
      if (!pt.alive || pt.team === pr.team || pt.id === directVictimId) continue;
      const dist = Math.hypot(pt.x - impX, (pt.y + 3.6) - impY, pt.z - impZ);
      if (dist > pr.splash + 2.4) continue;
      const falloff = Math.max(0.25, 1 - dist / (pr.splash + 2.4));
      applyDamageToMech(match, pt, pr.damage * 0.65 * falloff, shooter, now);
    }
  }

  function stepMatchProjectiles(match, dt, now) {
    const subSteps = 4;
    const sdt = dt / subSteps;
    const lim = MT_CONFIG.arenaHalfSize + 10;

    for (let i = match.projectiles.length - 1; i >= 0; i--) {
      const pr = match.projectiles[i];
      let hit = false;

      for (let s = 0; s < subSteps && !hit; s++) {
        pr.age += sdt;
        pr.x += pr.vx * sdt;
        pr.y += pr.vy * sdt;
        pr.z += pr.vz * sdt;

        if (pr.age >= pr.maxAge || pr.y <= 0.1 || Math.abs(pr.x) > lim || Math.abs(pr.z) > lim) {
          if (pr.y <= 0.1 || pr.splash > 0) {
            triggerProjectileSplash(match, pr, pr.x, Math.max(0.2, pr.y), pr.z, null, now);
            if (pr.splash > 0) {
              broadcastToMatch(match, {
                type: "impact_fx",
                x: Math.round(pr.x * 10) / 10,
                y: Math.round(Math.max(0.2, pr.y) * 10) / 10,
                z: Math.round(pr.z * 10) / 10,
                color: pr.color,
                scale: pr.splash * 0.7
              });
            }
          }
          hit = true;
          break;
        }

        if (pointHitsArenaObstacle(pr.x, pr.y, pr.z, match.mapDef, 0.2)) {
          triggerProjectileSplash(match, pr, pr.x, pr.y, pr.z, null, now);
          broadcastToMatch(match, {
            type: "impact_fx",
            x: Math.round(pr.x * 10) / 10,
            y: Math.round(pr.y * 10) / 10,
            z: Math.round(pr.z * 10) / 10,
            color: pr.color,
            scale: pr.splash > 0 ? pr.splash * 0.7 : 1.4
          });
          hit = true;
          break;
        }

        // Hit check against enemy mechs (allies are immune)
        for (const pt of match.participants.values()) {
          if (!pt.alive || pt.team === pr.team) continue;
          if (pr.y < pt.y - 0.3 || pr.y > pt.y + 7.8) continue;
          const dx = pr.x - pt.x, dz = pr.z - pt.z;
          if (dx * dx + dz * dz <= 3.35 * 3.35) {
            const shooter = match.participants.get(pr.shooterId) || null;
            applyDamageToMech(match, pt, pr.damage, shooter, now);
            triggerProjectileSplash(match, pr, pr.x, pr.y, pr.z, pt.id, now);
            broadcastToMatch(match, {
              type: "impact_fx",
              x: Math.round(pr.x * 10) / 10,
              y: Math.round(pr.y * 10) / 10,
              z: Math.round(pr.z * 10) / 10,
              color: pr.color,
              scale: pr.splash > 0 ? pr.splash * 0.75 : 1.9
            });
            hit = true;
            break;
          }
        }
      }

      if (hit) match.projectiles.splice(i, 1);
    }
  }

  function stepMatchSectors(match, dt, now) {
    if (match.mode !== "domination" || match.ended) return;

    const rate = 100 / MT_CONFIG.sectorCaptureSec;
    let blueOwned = 0, redOwned = 0;

    for (const sec of match.sectors) {
      let bCnt = 0, rCnt = 0;
      const capersBlue = [], capersRed = [];

      for (const pt of match.participants.values()) {
        if (!pt.alive) continue;
        if (Math.abs(pt.y - sec.y) > 7.5) continue;
        if (Math.hypot(pt.x - sec.x, pt.z - sec.z) <= MT_CONFIG.sectorRadius) {
          if (pt.team === "blue") { bCnt++; capersBlue.push(pt); }
          else { rCnt++; capersRed.push(pt); }
        }
      }

      sec.contested = bCnt > 0 && rCnt > 0;
      if (!sec.contested) {
        if (bCnt > 0 && sec.progress < 100) {
          const prevOwner = sec.owner;
          sec.progress = Math.min(100, sec.progress + rate * (1 + (bCnt - 1) * 0.35) * dt);
          if (sec.progress >= 100 && prevOwner !== "blue") {
            sec.owner = "blue";
            for (const c of capersBlue) c.captures++;
            broadcastToMatch(match, { type: "toast", text: `BLUE TEAM captured Sector ${sec.label}!`, color: "#38bdf8" });
          } else if (sec.progress >= 0 && prevOwner === "red") {
            sec.owner = "neutral";
          }
        } else if (rCnt > 0 && sec.progress > -100) {
          const prevOwner = sec.owner;
          sec.progress = Math.max(-100, sec.progress - rate * (1 + (rCnt - 1) * 0.35) * dt);
          if (sec.progress <= -100 && prevOwner !== "red") {
            sec.owner = "red";
            for (const c of capersRed) c.captures++;
            broadcastToMatch(match, { type: "toast", text: `RED TEAM captured Sector ${sec.label}!`, color: "#f43f5e" });
          } else if (sec.progress <= 0 && prevOwner === "blue") {
            sec.owner = "neutral";
          }
        }
      }

      if (sec.owner === "blue") blueOwned++;
      else if (sec.owner === "red") redOwned++;
    }

    // Award points every 2 seconds per held sector
    if (now >= match.nextSectorScoreAt) {
      match.nextSectorScoreAt = now + 2000;
      match.scores.blue += blueOwned * MT_CONFIG.sectorTickPoints;
      match.scores.red += redOwned * MT_CONFIG.sectorTickPoints;
    }

    // Instant victory if one team holds ALL sectors simultaneously!
    const totalSec = match.sectors.length;
    if (totalSec > 0 && blueOwned === totalSec) {
      finishMatch(match, "blue", "Total Domination — All Sectors Captured!", now);
    } else if (totalSec > 0 && redOwned === totalSec) {
      finishMatch(match, "red", "Total Domination — All Sectors Captured!", now);
    }
  }

  function stepBotAI(match, bot, dt, now) {
    if (match.ended) return;

    if (!bot.alive) {
      if (now >= (bot.ai.respawnAt || 0)) {
        const nextIdx = bot.fleet.findIndex((f) => f.status === "ready");
        if (nextIdx >= 0) {
          spawnParticipantMech(match, bot, nextIdx, now);
        } else {
          bot.ai.respawnAt = now + 1500;
        }
      }
      return;
    }

    const inp = bot.input;
    inp.up = false; inp.down = false; inp.left = false; inp.right = false;
    inp.jump = false; inp.dash = false; inp.firePrimary = false; inp.fireAll = false; inp.reload = false;

    // 1. Find closest visible enemy mech
    let target = null, bestDist = 230;
    for (const other of match.participants.values()) {
      if (!other.alive || other.team === bot.team) continue;
      const d = Math.hypot(other.x - bot.x, other.z - bot.z);
      if (d < bestDist && hasArenaLineOfSight(bot.x, bot.y + 5.2, bot.z, other.x, other.y + 4.0, other.z, match.mapDef)) {
        bestDist = d;
        target = other;
      }
    }

    // 2. Periodically choose objective (uncaptured sector in Domination, or enemy/center in TDM)
    if (now >= (bot.ai.nextDecisionAt || 0)) {
      bot.ai.nextDecisionAt = now + 2200 + Math.random() * 1800;
      bot.ai.strafeDir = Math.random() < 0.5 ? 1 : -1;

      if (match.mode === "domination" && match.sectors.length > 0) {
        let bestSec = null, bestScore = Infinity;
        for (const sec of match.sectors) {
          if (sec.owner === bot.team && !sec.contested) continue;
          const d = Math.hypot(sec.x - bot.x, sec.z - bot.z) + Math.random() * 45;
          if (d < bestScore) { bestScore = d; bestSec = sec; }
        }
        if (!bestSec) bestSec = match.sectors[Math.floor(Math.random() * match.sectors.length)];
        bot.ai.goalX = bestSec.x + (Math.random() - 0.5) * 10;
        bot.ai.goalZ = bestSec.z + (Math.random() - 0.5) * 10;
      } else {
        // TDM: hunt nearest enemy even without LOS, or patrol mid
        let hunt = null, hd = Infinity;
        for (const other of match.participants.values()) {
          if (!other.alive || other.team === bot.team) continue;
          const d = Math.hypot(other.x - bot.x, other.z - bot.z);
          if (d < hd) { hd = d; hunt = other; }
        }
        if (hunt) {
          bot.ai.goalX = hunt.x + (Math.random() - 0.5) * 24;
          bot.ai.goalZ = hunt.z + (Math.random() - 0.5) * 24;
        } else {
          bot.ai.goalX = (Math.random() - 0.5) * 130;
          bot.ai.goalZ = (Math.random() - 0.5) * 130;
        }
      }
    }

    const desiredRange = bot.build?.role?.includes("Tank") ? 55 : bot.build?.role?.includes("Assassin") ? 72 : 110;

    if (target) {
      const dx = target.x - bot.x;
      const dy = (target.y + 3.8) - (bot.y + 5.2);
      const dz = target.z - bot.z;
      const hDist = Math.max(1, Math.hypot(dx, dz));
      const aimYaw = Math.atan2(-dx, -dz);
      const aimPitch = Math.max(-0.65, Math.min(0.65, Math.atan2(dy, hDist)));

      // Smooth bot turn + slight human-like inaccuracy
      const yawDiff = wrapAngle(aimYaw - bot.yaw);
      inp.yaw = wrapAngle(bot.yaw + Math.max(-3.6 * dt, Math.min(3.6 * dt, yawDiff)));
      inp.pitch = aimPitch + (Math.random() - 0.5) * 0.025;

      if (hDist > desiredRange + 14) inp.up = true;
      else if (hDist < desiredRange - 18) inp.down = true;
      if (bot.ai.strafeDir > 0) inp.right = true;
      else inp.left = true;

      if (Math.abs(yawDiff) < 0.34 && hDist < 205) {
        inp.fireAll = true;
      }
      if (bot.fuel > 55 && Math.random() < 0.022) inp.dash = true;
      if (bot.grounded && target.y > bot.y + 3.0 && bot.fuel > 40) inp.jump = true;
    } else {
      const gx = bot.ai.goalX - bot.x;
      const gz = bot.ai.goalZ - bot.z;
      const gd = Math.hypot(gx, gz);
      if (gd > 6.5) {
        const moveYaw = Math.atan2(-gx, -gz);
        const diff = wrapAngle(moveYaw - bot.yaw);
        inp.yaw = wrapAngle(bot.yaw + Math.max(-3.4 * dt, Math.min(3.4 * dt, diff)));
        inp.pitch = 0;
        inp.up = true;

        // Jump over low platforms if blocked directly ahead
        const probeX = bot.x - Math.sin(inp.yaw) * 6.5;
        const probeZ = bot.z - Math.cos(inp.yaw) * 6.5;
        if (pointHitsArenaObstacle(probeX, bot.y + 2.2, probeZ, match.mapDef, 0.4)) {
          if (bot.grounded && bot.fuel > 30) inp.jump = true;
          else inp.right = bot.ai.strafeDir > 0, inp.left = bot.ai.strafeDir < 0;
        }
      }
    }
  }

  function stepParticipantPhysics(match, part, dt, now) {
    // Update TDM repair cooldowns even while dead or piloting another mech
    if (match.mode === "tdm") {
      for (const slot of part.fleet) {
        if (slot.status === "cooldown" && now >= slot.readyAt) {
          slot.status = "ready";
          slot.readyAt = 0;
          if (!part.isBot && part.sessionId) {
            const ms = sessions.get(part.sessionId);
            if (ms) sendJson(ms.ws, { type: "toast", text: `${slot.build.name} repaired & ready to deploy!`, color: "#4ade80" });
          }
        }
      }
    }

    if (!part.alive) {
      if (!part.isBot && part.spectateTargetId) {
        const tgt = match.participants.get(part.spectateTargetId);
        if (!tgt || !tgt.alive) part.spectateTargetId = pickSpectateTarget(match, part);
      }
      return;
    }

    const st = part.stats;
    const inp = part.input;

    // Reload completion & manual reload
    for (const ws of part.weapons) {
      if (ws.reloadEndAt > 0 && now >= ws.reloadEndAt) {
        ws.reloadEndAt = 0;
        ws.ammo = ws.maxMag;
      }
    }
    if (inp.reload) {
      inp.reload = false;
      for (const ws of part.weapons) {
        const wDef = WEAPONS[ws.weaponId];
        if (wDef && ws.reloadEndAt === 0 && ws.ammo < ws.maxMag) {
          ws.reloadEndAt = now + Math.round(wDef.reloadSec * 1000);
        }
      }
    }

    // Shield / Armor out-of-combat regeneration
    if (part.armor < part.maxArmor && (now - part.lastDamagedAt) >= MT_CONFIG.shieldRegenDelaySec * 1000) {
      part.armor = Math.min(part.maxArmor, part.armor + part.maxArmor * MT_CONFIG.shieldRegenPerSecPct * dt);
    }

    part.yaw = Number.isFinite(inp.yaw) ? wrapAngle(inp.yaw) : part.yaw;
    part.pitch = Number.isFinite(inp.pitch) ? Math.max(-0.95, Math.min(0.95, inp.pitch)) : part.pitch;

    // Movement vector relative to yaw
    const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
    const str = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    let moveX = 0, moveZ = 0;
    if (fwd !== 0 || str !== 0) {
      const len = Math.hypot(fwd, str);
      const nf = fwd / len, ns = str / len;
      moveX = -Math.sin(part.yaw) * nf + Math.cos(part.yaw) * ns;
      moveZ = -Math.cos(part.yaw) * nf - Math.sin(part.yaw) * ns;
    }

    // Cyber Thruster Dash (Super Mecha Champions agility!)
    if (inp.dash && now >= part.dashCdUntil && part.fuel >= 28) {
      inp.dash = false;
      part.fuel -= 28;
      const dDirX = (moveX !== 0 || moveZ !== 0) ? moveX : -Math.sin(part.yaw);
      const dDirZ = (moveX !== 0 || moveZ !== 0) ? moveZ : -Math.cos(part.yaw);
      part.dashVx = dDirX * st.dashSpeed;
      part.dashVz = dDirZ * st.dashSpeed;
      part.dashUntil = now + 260;
      part.dashCdUntil = now + 1450;
      if (!part.isBot && part.sessionId) {
        const ms = sessions.get(part.sessionId);
        if (ms) sendJson(ms.ws, { type: "sfx", k: "dash" });
      }
    }

    if (now < part.dashUntil) {
      part.vx = part.dashVx;
      part.vz = part.dashVz;
    } else {
      const tvx = moveX * st.speed;
      const tvz = moveZ * st.speed;
      const rate = part.grounded ? 11.0 : 4.2;
      const alpha = 1 - Math.exp(-rate * dt);
      part.vx += (tvx - part.vx) * alpha;
      part.vz += (tvz - part.vz) * alpha;
    }

    // Jump & Jetpack hover thrust
    if (inp.jump) {
      if (part.grounded) {
        part.vy = st.jumpVel;
        part.grounded = false;
        part.fuel = Math.max(0, part.fuel - 10);
      } else if (part.fuel > 4 && part.vy < 12) {
        part.vy += 46.0 * dt;
        part.fuel = Math.max(0, part.fuel - 36 * dt);
      }
    }

    if (part.grounded && now >= part.dashUntil) {
      part.fuel = Math.min(part.maxFuel, part.fuel + 28 * dt);
    } else if (!inp.jump) {
      part.fuel = Math.min(part.maxFuel, part.fuel + 10 * dt);
    }

    part.vy -= MT_CONFIG.gravity * dt;
    part.x += part.vx * dt;
    part.z += part.vz * dt;
    part.y += part.vy * dt;

    // Arena obstacles & floor collision
    const resolved = resolveArenaHorizontalCollision(part.x, part.y, part.z, match.mapDef, 2.6, 7.4);
    part.x = resolved.x;
    part.z = resolved.z;

    const floorY = getArenaFloorAt(part.x, part.z, part.y, match.mapDef, 2.6);
    if (part.y <= floorY) {
      part.y = floorY;
      part.vy = 0;
      part.grounded = true;
    } else if (part.y > floorY + 0.35) {
      part.grounded = false;
    }

    // Mech-to-Mech separation so robots don't clip through each other
    for (const other of match.participants.values()) {
      if (!other.alive || other.id === part.id) continue;
      if (Math.abs(other.y - part.y) > 6.5) continue;
      const dx = part.x - other.x, dz = part.z - other.z;
      const minD = 5.0;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.0001 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.5;
        part.x += (dx / d) * push;
        part.z += (dz / d) * push;
      }
    }

    // Fire weapons
    fireParticipantWeapons(match, part, now, Boolean(inp.firePrimary), Boolean(inp.fireAll));
  }
  function tickMatch(match, dt, now) {
    if (!match) return;

    if (countHumansInMatch(match) === 0) {
      matches.delete(match.id);
      console.log(`[MECHSTRIKE] Removed empty match ${match.id}.`);
      return;
    }

    if (match.ended) {
      // Auto-return lingering players after 45s on the scoreboard
      if ((now - match.endAt) >= 45000) {
        for (const pt of match.participants.values()) {
          if (!pt.isBot && pt.sessionId) {
            const ms = sessions.get(pt.sessionId);
            if (ms) leaveMatchToHangar(ms);
          }
        }
        matches.delete(match.id);
      }
      return;
    }

    // Check 20-minute match time limit
    if (now >= match.endsAt) {
      const winTeam = match.scores.blue > match.scores.red
        ? "blue"
        : match.scores.red > match.scores.blue
          ? "red"
          : "draw";
      finishMatch(match, winTeam, "Time Limit Reached (20:00)", now);
      return;
    }

    // 1. Step AI Bots
    for (const pt of match.participants.values()) {
      if (pt.isBot) stepBotAI(match, pt, dt, now);
    }

    // 2. Step Physics & Weapons for All Participants
    for (const pt of match.participants.values()) {
      stepParticipantPhysics(match, pt, dt, now);
    }

    // 3. Step Projectiles & Sector Captures
    stepMatchProjectiles(match, dt, now);
    if (!match.ended) stepMatchSectors(match, dt, now);
    if (match.ended) return;

    // 4. Build Compact Frame Snapshot
    const remainingSec = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
    const blueRem = countTeamRemainingMechs(match, "blue");
    const redRem = countTeamRemainingMechs(match, "red");

    const aliveMechsOut = [];
    for (const pt of match.participants.values()) {
      if (!pt.alive || !pt.build) continue;
      aliveMechsOut.push({
        id: pt.id,
        name: pt.name,
        team: pt.team,
        isBot: pt.isBot,
        mechIndex: pt.activeMechIndex,
        x: Math.round(pt.x * 100) / 100,
        y: Math.round(pt.y * 100) / 100,
        z: Math.round(pt.z * 100) / 100,
        yaw: Math.round(pt.yaw * 1000) / 1000,
        pitch: Math.round(pt.pitch * 1000) / 1000,
        spd: Math.round(Math.hypot(pt.vx, pt.vz) * 10) / 10,
        grounded: pt.grounded,
        dashing: now < pt.dashUntil,
        hp: Math.round(pt.hp),
        maxHp: pt.maxHp,
        armor: Math.round(pt.armor),
        maxArmor: pt.maxArmor,
        build: {
          name: pt.build.name,
          paint: pt.build.paint,
          accent: pt.build.accent,
          legsId: pt.build.legsId,
          torsoId: pt.build.torsoId,
          leftShoulderId: pt.build.leftShoulderId,
          rightShoulderId: pt.build.rightShoulderId,
          weapons: pt.build.weapons
        }
      });
    }

    const sectorsOut = match.sectors.map((sec) => ({
      id: sec.id,
      label: sec.label,
      x: sec.x,
      y: sec.y,
      z: sec.z,
      owner: sec.owner,
      progress: Math.round(sec.progress),
      contested: sec.contested
    }));

    // 5. Send Personalized State Frame to Each Human Player
    for (const pt of match.participants.values()) {
      if (pt.isBot || !pt.sessionId) continue;
      const ms = sessions.get(pt.sessionId);
      if (!ms || !ms.ws || ms.ws.readyState !== 1 || ms.ws.bufferedAmount > 48000) continue;

      const myWeapons = pt.alive
        ? pt.weapons.map((ws) => {
            const wDef = WEAPONS[ws.weaponId];
            return {
              slotKey: ws.slotKey,
              side: ws.side,
              weaponId: ws.weaponId,
              name: wDef ? wDef.name : ws.weaponId,
              ammo: ws.ammo,
              maxMag: ws.maxMag,
              reloadMs: ws.reloadEndAt > now ? (ws.reloadEndAt - now) : 0,
              reloadTotalMs: wDef ? Math.round(wDef.reloadSec * 1000) : 2000
            };
          })
        : [];

      const myFleet = pt.fleet.map((f, idx) => ({
        index: idx,
        mechId: f.mechId,
        name: f.build.name,
        role: f.build.role || "Custom Mech",
        status: f.status,
        cooldownSec: f.status === "cooldown" ? Math.max(0, Math.ceil((f.readyAt - now) / 1000)) : 0,
        legsName: LEGS[f.build.legsId]?.name || "Legs",
        torsoName: TORSOS[f.build.torsoId]?.name || "Core"
      }));

      let spectateName = null;
      if (!pt.alive && pt.spectateTargetId) {
        const spTgt = match.participants.get(pt.spectateTargetId);
        if (spTgt && spTgt.alive) spectateName = spTgt.name;
      }

      sendJson(ms.ws, {
        type: "match_frame",
        mode: match.mode,
        remainingSec,
        scores: match.scores,
        blueMechsLeft: blueRem.total,
        redMechsLeft: redRem.total,
        sectors: sectorsOut,
        mechs: aliveMechsOut,
        myAlive: pt.alive,
        myFuel: Math.round(pt.fuel),
        myMaxFuel: pt.maxFuel,
        myDashCdMs: pt.dashCdUntil > now ? (pt.dashCdUntil - now) : 0,
        myWeapons,
        myFleet,
        myKills: pt.kills,
        myDeaths: pt.deaths,
        myCaptures: pt.captures,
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

      // Check Matchmaking Queues (Full 10 players OR 2-minute timeout -> Auto-fill with AI Bots)
      let anyQueued = false;
      for (const mode of ["domination", "tdm"]) {
        const q = queues[mode];
        if (!q || q.entries.length === 0) continue;
        // Prune disconnected sessions
        q.entries = q.entries.filter((e) => {
          const ms = sessions.get(e.sessionId);
          return Boolean(ms && !ms.matchId);
        });
        if (q.entries.length === 0) {
          q.openedAt = 0;
          continue;
        }
        anyQueued = true;

        const waitedMs = now - q.openedAt;
        if (q.entries.length >= MT_CONFIG.teamSize * 2 || waitedMs >= MT_CONFIG.queueMaxWaitSec * 1000) {
          launchMatchFromQueue(mode, now);
        } else if ((now - lastQueueBroadcastAt) >= 1000) {
          broadcastQueueStatus(mode, now);
        }
      }
      if ((now - lastQueueBroadcastAt) >= 1000) lastQueueBroadcastAt = now;

      // Step Active Matches
      for (const match of Array.from(matches.values())) {
        tickMatch(match, dt, now);
      }

      if (!anyQueued && matches.size === 0 && loopTimer) {
        clearInterval(loopTimer);
        loopTimer = null;
      }
    } catch (err) {
      console.error("[MECHSTRIKE] serverTick CRASH:", err);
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
        if (oldS.matchId) leaveMatchToHangar(oldS);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid,
      ws,
      acc,
      queueMode: null,
      matchId: null,
      participantId: null
    };
    ws._mtId = sid;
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
            sendJson(ws, { type: "auth_error", message: "Pilot callsign must be at least 3 characters." });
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
          const acc = {
            name,
            nameLower: key,
            passHash: hashPassword(key, password),
            profile: createFreshProfile()
          };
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
            sendJson(ws, { type: "auth_error", message: "Callsign not found. Select New Pilot to register." });
            return;
          }
          if (acc.passHash !== hashPassword(key, password)) {
            sendJson(ws, { type: "auth_error", message: "Incorrect password." });
            return;
          }
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._mtId);
        if (!s) return;
        const prof = s.acc.profile;

        // ==================== HANGAR HANDLERS ====================
        if (msg.type === "select_mech") {
          if (s.matchId) return;
          const mid = String(msg.mechId || "");
          if (prof.mechs.some((m) => m.id === mid)) {
            prof.selectedMechId = mid;
            markDirty();
            sendProfileSync(s);
          }
          return;
        }

        if (msg.type === "save_mech") {
          if (s.matchId || s.queueMode) {
            sendJson(ws, { type: "toast", text: "Leave queue/battle before editing your Mech!", color: "#f59e0b" });
            return;
          }
          const mid = String(msg.mech?.id || prof.selectedMechId || "");
          const idx = prof.mechs.findIndex((m) => m.id === mid);
          if (idx < 0) return;
          const clean = sanitizeMechBuild(msg.mech, prof.mechs[idx], prof.unlocked);
          prof.mechs[idx] = clean;
          prof.selectedMechId = clean.id;
          markDirty();
          const st = computeMechStats(clean);
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, {
            type: "toast",
            text: st.valid
              ? `Saved preset "${clean.name}" — Combat Ready!`
              : `Saved "${clean.name}" (Warning: ${st.issues[0]})`,
            color: st.valid ? "#4ade80" : "#f59e0b"
          });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "reset_preset") {
          if (s.matchId || s.queueMode) return;
          const mid = String(msg.mechId || prof.selectedMechId || "");
          const idx = prof.mechs.findIndex((m) => m.id === mid);
          if (idx < 0) return;
          const starters = createStarterMechs();
          prof.mechs[idx] = starters[idx] || starters[0];
          markDirty();
          sendJson(ws, { type: "sfx", k: "equip" });
          sendJson(ws, { type: "toast", text: `Restored starter preset "${prof.mechs[idx].name}".`, color: "#38bdf8" });
          sendProfileSync(s);
          return;
        }

        if (msg.type === "buy_part") {
          if (s.matchId) return;
          const cat = String(msg.category || "");
          const partId = String(msg.partId || "");
          const table = cat === "legs" ? LEGS
            : cat === "torsos" ? TORSOS
            : cat === "shoulders" ? SHOULDERS
            : cat === "weapons" ? WEAPONS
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
            sendJson(ws, { type: "toast", text: `Need ${def.cost} Credits (you have ${prof.credits || 0}). Win battles to earn Credits!`, color: "#f87171" });
            return;
          }
          prof.credits -= def.cost;
          unlList.push(partId);
          markDirty();
          sendJson(ws, { type: "sfx", k: "buy" });
          sendJson(ws, { type: "toast", text: `Unlocked ${def.name}! Available in the Mech Forge.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // ==================== MATCHMAKING QUEUE HANDLERS ====================
        if (msg.type === "queue_join") {
          if (s.matchId) return;
          const mode = msg.mode === "tdm" ? "tdm" : "domination";
          const mapPref = MAPS[msg.mapPref] ? String(msg.mapPref) : "random";

          const validMechs = getValidMechsForSession(s);
          if (validMechs.length === 0) {
            sendJson(ws, {
              type: "toast",
              text: "Cannot deploy: none of your 3 Mechs pass Weight/Energy/Weapon checks! Fix a preset in Forge first.",
              color: "#ef4444"
            });
            return;
          }

          removeFromAllQueues(s);
          const q = queues[mode];
          const now = Date.now();
          if (q.entries.length === 0) q.openedAt = now;
          q.entries.push({ sessionId: s.id, mapPref, joinedAt: now });
          s.queueMode = mode;

          sendJson(ws, {
            type: "toast",
            text: `Searching 5v5 ${mode === "tdm" ? "Team Deathmatch" : "Capture Sectors"} (${validMechs.length} ready Mech${validMechs.length > 1 ? "s" : ""})...`,
            color: "#38bdf8"
          });
          broadcastQueueStatus(mode, now);
          ensureLoop();
          return;
        }

        if (msg.type === "queue_cancel") {
          removeFromAllQueues(s);
          sendJson(ws, { type: "toast", text: "Matchmaking cancelled.", color: "#facc15" });
          return;
        }

        if (msg.type === "queue_force_start") {
          if (s.matchId || !s.queueMode) return;
          launchMatchFromQueue(s.queueMode, Date.now());
          return;
        }

        // ==================== IN-BATTLE HANDLERS ====================
        const match = s.matchId ? matches.get(s.matchId) : null;
        if (!match) return;
        const part = s.participantId ? match.participants.get(s.participantId) : null;
        if (!part) return;

        if (msg.type === "leave_match") {
          leaveMatchToHangar(s);
          return;
        }

        if (match.ended) return;

        if (msg.type === "match_input") {
          if (!part.alive) return;
          const inp = part.input;
          inp.up = Boolean(msg.up);
          inp.down = Boolean(msg.down);
          inp.left = Boolean(msg.left);
          inp.right = Boolean(msg.right);
          inp.jump = Boolean(msg.jump);
          if (msg.dash) inp.dash = true;
          if (msg.reload) inp.reload = true;
          inp.firePrimary = Boolean(msg.firePrimary);
          inp.fireAll = Boolean(msg.fireAll);
          if (typeof msg.yaw === "number" && Number.isFinite(msg.yaw)) inp.yaw = msg.yaw;
          if (typeof msg.pitch === "number" && Number.isFinite(msg.pitch)) inp.pitch = msg.pitch;
          return;
        }

        if (msg.type === "deploy_mech") {
          if (part.alive) return;
          const idx = parseInt(msg.mechIndex, 10);
          if (!Number.isInteger(idx) || idx < 0 || idx >= part.fleet.length) return;
          const slot = part.fleet[idx];
          if (slot.status !== "ready") {
            const msgTxt = slot.status === "cooldown"
              ? `${slot.build.name} is still repairing!`
              : `${slot.build.name} was destroyed this match.`;
            sendJson(ws, { type: "toast", text: msgTxt, color: "#f59e0b" });
            return;
          }
          spawnParticipantMech(match, part, idx, Date.now());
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
          if (candidates.length === 0) {
            part.spectateTargetId = null;
            return;
          }
          const curIdx = candidates.findIndex((c) => c.id === part.spectateTargetId);
          const nextIdx = curIdx < 0
            ? 0
            : (curIdx + dir + candidates.length) % candidates.length;
          part.spectateTargetId = candidates[nextIdx].id;
          return;
        }
      } catch (err) {
        console.error(`[MECHSTRIKE] ws message CRASH (${msg?.type}):`, err);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._mtId);
      if (s) {
        removeFromAllQueues(s);
        if (s.matchId) leaveMatchToHangar(s);
        sessions.delete(ws._mtId);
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
