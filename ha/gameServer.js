// =========================================================================
// ha/gameServer.js — HEAVY AIR Authoritative Flight Combat Server (ESM)
// Isolated Routes (/ha, /ha/ws) • PostgreSQL • Tier (±1) Matchmaking
// Instant Solo vs Bots (30% Silver) • Realistic Turn Arcs & G-Force Physics
// Progressive Blackout (1–2s G-LOC) & Negative-G Redout (50% Ctrl Loss)
// Progressive Stall & Dive Recovery • War Thunder Part Damage • Gear (G)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  HA_CONFIG,
  AIRCRAFT,
  getAircraftForTierBand,
  getRunwayAt,
  sampleTerrainHeight,
  quatNormalize,
  quatMultiply,
  quatFromAxisAngle,
  quatFromHeading,
  quatRotateVec,
  getPlaneBasis,
  dot3
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "HA_DATA_V1";
const TICK_RATE = 30;
const TICK_MS = 1000 / TICK_RATE;
const BROADCAST_EVERY_TICKS = 3; // 10 Hz network snapshot (zero lag)

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js"
]);

const BOT_CALLSIGNS = [
  "Baron_Otto", "Viper_Ace", "Red_Sparrow", "Hawk_Hans", "Sky_Burt",
  "Prop_Jack", "Iron_Willi", "Cloud_Sam", "Falcon_Max", "Wing_Leo",
  "Spit_Arthur", "Gustav_K", "Breeze_Tom", "Rudder_Ben"
];

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|HEAVYAIR_V1`)
    .digest("hex");
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z);
  if (l < 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: x / l, y: y / l, z: z / l };
}

function quatConj(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function createFreshProfile() {
  return {
    credits: 250,
    unlocked: ["sopwith_camel", "fokker_dr1"],
    selectedPlane: "sopwith_camel",
    kills: 0,
    deaths: 0,
    wins: 0,
    matches: 0,
    landings: 0
  };
}

export function attachHeavyAir(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  const matches = new Map();

  // Tier-balanced PvP Queue: [{ sid, tier, joinedAt }]
  const queue = [];

  let nextSessionId = 1;
  let nextMatchId = 1;
  let nextBulletId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let tickCount = 0;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  // ==================== POSTGRESQL PERSISTENCE ====================
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const payload = {
        version: 2,
        accounts: Array.from(accounts.values())
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[HEAVY AIR] DB save error:", e.message);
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
        const fresh = createFreshProfile();
        const pr = Object.assign(fresh, a.profile || {});
        if (!Array.isArray(pr.unlocked) || pr.unlocked.length === 0) {
          pr.unlocked = ["sopwith_camel", "fokker_dr1"];
        }
        if (!AIRCRAFT[pr.selectedPlane] || !pr.unlocked.includes(pr.selectedPlane)) {
          pr.selectedPlane = pr.unlocked[0];
        }
        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          profile: pr
        });
      }
      console.log(`[HEAVY AIR] Loaded ${accounts.size} pilots.`);
    } catch (e) {
      console.error("[HEAVY AIR] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 3600);

  // ==================== ISOLATED HTTP ROUTES (/ha) & WS (/ha/ws) ====================
  app.get("/ha", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ha/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/ha/health", (req, res) => {
    res.json({
      status: "ok",
      game: "HEAVY AIR",
      online: sessions.size,
      inQueue: queue.length,
      activeMatches: matches.size
    });
  });
  app.get("/ha/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, file));
  });

  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/ha/ws") {
        try { socket.setNoDelay(true); } catch (e) {}
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  function isSessionInQueue(sid) {
    return queue.some((q) => q.sid === sid);
  }

  function sendProfileSync(s) {
    sendJson(s.ws, {
      type: "profile_sync",
      id: s.id,
      name: s.acc.name,
      profile: s.acc.profile,
      onlineCount: sessions.size,
      inQueue: isSessionInQueue(s.id),
      matchId: s.matchId || null
    });
  }

  function broadcastQueueStatus(now) {
    for (const entry of queue) {
      const s = sessions.get(entry.sid);
      if (!s) continue;
      const compatible = queue.filter((o) => Math.abs(o.tier - entry.tier) <= 1);
      const oldestJoin = compatible.reduce((min, o) => Math.min(min, o.joinedAt), entry.joinedAt);
      const remSec = Math.max(0, Math.ceil((oldestJoin + HA_CONFIG.queueDurationSec * 1000 - now) / 1000));
      sendJson(s.ws, {
        type: "queue_status",
        inQueue: true,
        playersFound: compatible.length,
        maxPlayers: HA_CONFIG.teamSize * 2,
        remainingSec: remSec,
        tierMin: Math.max(1, entry.tier - 1),
        tierMax: Math.min(4, entry.tier + 1)
      });
    }
  }

  // ==================== RUNWAY SPAWNER & TIER-BALANCED MATCH CREATION ====================
  function spawnPlaneOnRunway(plane, slotIdx) {
    const rw = HA_CONFIG.runways[plane.team];
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const isBlue = plane.team === "blue";

    const latOffset = ((slotIdx % 2 === 0 ? -1 : 1) * (slotIdx === 0 ? 0 : 12));
    const alongStart = (rw.length * 0.5 - 45) - slotIdx * 24;
    const x = rw.x + latOffset;
    const z = isBlue ? (rw.z + alongStart) : (rw.z - alongStart);
    const groundY = sampleTerrainHeight(x, z);
    const restPitch = def.groundPitch || 0;

    plane.x = x;
    plane.y = groundY + 1.85;
    plane.z = z;
    plane.vx = 0;
    plane.vy = 0;
    plane.vz = 0;
    plane.q = quatNormalize(
      quatMultiply(quatFromHeading(rw.heading), quatFromAxisAngle(1, 0, 0, -restPitch))
    );
    plane.angVel = { p: 0, r: 0, y: 0 };
    plane.throttle = plane.isBot ? 1.0 : 0.25;
    plane.hp = def.maxHp;
    plane.maxHp = def.maxHp;
    plane.parts = { wingL: 100, wingR: 100, tail: 100, engine: 100 };
    plane.ammo = def.ammo;
    plane.maxAmmo = def.ammo;
    plane.alive = true;
    plane.onGround = true;
    plane.landStatus = "runway"; // "air" | "runway" | "forced"
    plane.gearBroken = false;
    plane.gearRetractable = !(def.shape === "biplane" || def.shape === "triplane");
    plane.gearDown = true;
    plane.stalling = 0;
    plane.stallDropSign = Math.random() < 0.5 ? -1 : 1;

    // Pilot G-Force & Consciousness Physiology
    plane.gForce = 1.0;
    plane.gBlack = 0;      // 0..1 progressive blackout
    plane.gRed = 0;        // 0..1 progressive redout
    plane.glocTimer = 0;   // >0 seconds completely unconscious (1.0s - 2.0s)
    plane.peakG = 1.0;

    plane.repairTimer = 0;
    plane.repairNotified = false;
    plane.stoppedForcedTimer = 0;
    plane.lastAttackerId = null;
    plane.lastHitAt = 0;
    plane.nextFireAt = 0;
    plane.respawnAt = 0;
    plane.gunToggle = 0;
    plane.lastFfWarnAt = 0;
    plane.spawnAt = Date.now();

    if (plane.isBot && plane.aiState) {
      plane.aiState.phase = "takeoff";
      plane.aiState.extendUntil = 0;
    }

    const fwdX = Math.sin(rw.heading);
    const fwdZ = Math.cos(rw.heading);
    plane.input = {
      aimX: fwdX,
      aimY: 0.05,
      aimZ: fwdZ,
      rollInput: 0,
      throttle: plane.throttle,
      firing: false,
      freeLook: false
    };
  }

  function createMatch(humanIds, anchorTier, isBotMode, now) {
    if (humanIds.length === 0) return;

    const matchId = `m_${nextMatchId++}`;
    const tierMin = Math.max(1, anchorTier - 1);
    const tierMax = Math.min(4, anchorTier + 1);
    const match = {
      id: matchId,
      isBotMode: Boolean(isBotMode),
      rewardMult: isBotMode ? HA_CONFIG.botModeRewardMult : 1.0,
      tierMin,
      tierMax,
      startedAt: now,
      endsAt: now + HA_CONFIG.matchDurationSec * 1000,
      ended: false,
      tickets: { blue: HA_CONFIG.teamTickets, red: HA_CONFIG.teamTickets },
      planes: new Map(),
      bullets: [],
      events: [],
      colCooldowns: new Map()
    };

    const usedBotNames = new Set();
    const pickBotName = () => {
      for (const n of BOT_CALLSIGNS) {
        if (!usedBotNames.has(n)) { usedBotNames.add(n); return n; }
      }
      return `Pilot_${Math.floor(Math.random() * 900 + 100)}`;
    };

    const tierPool = getAircraftForTierBand(anchorTier);
    const botPoolIds = tierPool.length > 0 ? tierPool.map((a) => a.id) : ["sopwith_camel"];

    let blueCount = 0;
    let redCount = 0;

    humanIds.forEach((sid, idx) => {
      const s = sessions.get(sid);
      if (!s) return;
      const team = idx % 2 === 0 ? "blue" : "red";
      const slot = team === "blue" ? blueCount++ : redCount++;
      const acId = AIRCRAFT[s.acc.profile.selectedPlane] ? s.acc.profile.selectedPlane : "sopwith_camel";

      const plane = {
        id: sid,
        sessionId: sid,
        name: s.acc.name,
        isBot: false,
        team,
        slot,
        aircraftId: acId,
        kills: 0,
        deaths: 0
      };
      spawnPlaneOnRunway(plane, slot);
      match.planes.set(plane.id, plane);

      s.matchId = matchId;
      if (!isBotMode) {
        s.acc.profile.matches = (s.acc.profile.matches || 0) + 1;
        markDirty();
      }
    });

    for (const team of ["blue", "red"]) {
      while ((team === "blue" ? blueCount : redCount) < HA_CONFIG.teamSize) {
        const slot = team === "blue" ? blueCount++ : redCount++;
        const botId = `bot_${team}_${slot}_${matchId}`;
        const pickIdx = (slot * 3 + (team === "red" ? 2 : 0) + Math.floor(Math.random() * botPoolIds.length)) % botPoolIds.length;
        const acId = botPoolIds[pickIdx];
        const plane = {
          id: botId,
          sessionId: null,
          name: `${pickBotName()} [BOT]`,
          isBot: true,
          team,
          slot,
          aircraftId: acId,
          kills: 0,
          deaths: 0,
          aiState: {
            targetId: null,
            phase: "takeoff",
            burstUntil: 0,
            pauseUntil: 0,
            extendUntil: 0,
            evadeSign: Math.random() < 0.5 ? -1 : 1,
            wobbleSeed: Math.random() * 100,
            patrolAngle: Math.random() * Math.PI * 2
          }
        };
        spawnPlaneOnRunway(plane, slot);
        match.planes.set(plane.id, plane);
      }
    }

    matches.set(matchId, match);

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (!s) continue;
      sendJson(s.ws, {
        type: "match_start",
        matchId,
        myId: p.id,
        team: p.team,
        aircraftId: p.aircraftId,
        isBotMode: match.isBotMode,
        tierMin: match.tierMin,
        tierMax: match.tierMax,
        tickets: match.tickets,
        durationSec: HA_CONFIG.matchDurationSec
      });
    }
  }

  function tryLaunchTierMatchedQueue(now) {
    if (queue.length === 0) return;

    const anchor = queue[0];
    const compatible = queue
      .filter((e) => Math.abs(e.tier - anchor.tier) <= 1)
      .slice(0, HA_CONFIG.teamSize * 2);

    const fullLobby = compatible.length >= HA_CONFIG.teamSize * 2;
    const timerExpired = (now - anchor.joinedAt) >= HA_CONFIG.queueDurationSec * 1000;
    if (!fullLobby && !timerExpired) return;

    const pickedSet = new Set(compatible.map((e) => e.sid));
    for (let i = queue.length - 1; i >= 0; i--) {
      if (pickedSet.has(queue[i].sid)) queue.splice(i, 1);
    }

    createMatch(compatible.map((e) => e.sid), anchor.tier, false, now);
  }

  function broadcastMatch(match, obj) {
    const raw = JSON.stringify(obj);
    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (s && s.ws && s.ws.readyState === 1) s.ws.send(raw);
    }
  }

  function notifyPilot(plane, text, color = "#facc15") {
    if (plane.isBot) return;
    const s = sessions.get(plane.sessionId);
    if (s) sendJson(s.ws, { type: "toast", text, color });
  }

  // ==================== WAR THUNDER LOCALIZED PART DAMAGE ====================
  function applyLocalizedPartDamage(plane, hitWorldX, hitWorldY, hitWorldZ, dmg) {
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const invQ = quatConj(plane.q);
    const loc = quatRotateVec(invQ, hitWorldX - plane.x, hitWorldY - plane.y, hitWorldZ - plane.z);

    const partDmg = Math.max(6, Math.round((dmg / Math.max(85, def.maxHp)) * 165));
    const prev = { ...plane.parts };
    let hitZone = "fuselage";

    if (loc.x > 0.95) {
      plane.parts.wingL = Math.max(0, plane.parts.wingL - partDmg);
      hitZone = "Left Wing";
    } else if (loc.x < -0.95) {
      plane.parts.wingR = Math.max(0, plane.parts.wingR - partDmg);
      hitZone = "Right Wing";
    } else if (loc.z < -1.15) {
      plane.parts.tail = Math.max(0, plane.parts.tail - partDmg);
      hitZone = "Tail / Rudder";
    } else if (loc.z > 0.75) {
      plane.parts.engine = Math.max(0, plane.parts.engine - partDmg);
      hitZone = "Engine";
    } else {
      const splash = Math.round(partDmg * 0.45);
      if (loc.z >= 0) plane.parts.engine = Math.max(0, plane.parts.engine - splash);
      else plane.parts.tail = Math.max(0, plane.parts.tail - splash);
    }

    if (!plane.isBot) {
      if (prev.wingL > 0 && plane.parts.wingL <= 0) notifyPilot(plane, "CRITICAL: Left Wing BROKEN! Heavy roll pull left!", "#ef4444");
      else if (prev.wingR > 0 && plane.parts.wingR <= 0) notifyPilot(plane, "CRITICAL: Right Wing BROKEN! Heavy roll pull right!", "#ef4444");
      else if (prev.tail > 0 && plane.parts.tail <= 0) notifyPilot(plane, "CRITICAL: Tail Rudder DESTROYED! Yaw control lost!", "#ef4444");
      else if (prev.engine > 0 && plane.parts.engine <= 0) notifyPilot(plane, "CRITICAL: Engine DEAD! Glide to runway or hold J to eject!", "#ef4444");
      else if (prev.engine > 45 && plane.parts.engine <= 45) notifyPilot(plane, "WARNING: Engine damaged — losing thrust!", "#f97316");
    }

    return hitZone;
  }

  function destroyPlane(match, victim, cause, attackerId, now, isEject = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnAt = now + HA_CONFIG.respawnDelaySec * 1000;
    match.tickets[victim.team] = Math.max(0, match.tickets[victim.team] - 1);

    let killerName = null;
    const killerId = attackerId || (now - (victim.lastHitAt || 0) < 15000 ? victim.lastAttackerId : null);
    const killer = killerId ? match.planes.get(killerId) : null;

    if (killer && killer.id !== victim.id) {
      if (killer.team !== victim.team) {
        killer.kills++;
        killerName = killer.name;
        if (!killer.isBot) {
          const ks = sessions.get(killer.sessionId);
          if (ks) {
            const killSilver = Math.max(10, Math.round(75 * (match.rewardMult || 1)));
            if (!match.isBotMode) ks.acc.profile.kills = (ks.acc.profile.kills || 0) + 1;
            ks.acc.profile.credits = (ks.acc.profile.credits || 0) + killSilver;
            markDirty();
            sendJson(ks.ws, { type: "sfx", k: "kill" });
            sendJson(ks.ws, {
              type: "toast",
              text: `Shot down ${victim.name}! (+${killSilver} Silver${match.isBotMode ? " • Bot Mode 30%" : ""})`,
              color: "#4ade80"
            });
          }
        }
      } else {
        killerName = `${killer.name} [FRIENDLY FIRE]`;
        if (!killer.isBot) {
          const ks = sessions.get(killer.sessionId);
          if (ks) {
            ks.acc.profile.credits = Math.max(0, (ks.acc.profile.credits || 0) - 50);
            markDirty();
            sendJson(ks.ws, { type: "toast", text: `FRIENDLY FIRE! Shot down teammate ${victim.name}! (-50 Silver)`, color: "#f87171" });
          }
        }
      }
    }

    if (!victim.isBot) {
      const vs = sessions.get(victim.sessionId);
      if (vs) {
        if (!match.isBotMode) vs.acc.profile.deaths = (vs.acc.profile.deaths || 0) + 1;
        markDirty();
        if (!isEject) sendJson(vs.ws, { type: "sfx", k: "explode" });
      }
    }

    if (isEject) {
      match.events.push({
        k: "eject",
        x: Math.round(victim.x),
        y: Math.round(victim.y + 3),
        z: Math.round(victim.z)
      });
    }

    broadcastMatch(match, {
      type: "plane_destroyed",
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      killerName,
      cause,
      isEject: Boolean(isEject),
      x: Math.round(victim.x),
      y: Math.round(victim.y),
      z: Math.round(victim.z),
      tickets: match.tickets
    });
  }

  // ==================== REALISTIC FLIGHT PHYSICS, TURN ARCS, G-FORCE BLACKOUT/REDOUT & MANUAL GEAR ====================
  function stepPlanePhysics(match, plane, dt, now) {
    if (!plane.alive) {
      if (plane.respawnAt > 0 && now >= plane.respawnAt && match.tickets[plane.team] > 0) {
        spawnPlaneOnRunway(plane, plane.slot);
        notifyPilot(plane, "Cleared for takeoff! Hold W for full throttle. Press G after liftoff to raise gear.", "#38bdf8");
      }
      return;
    }

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const inp = plane.input || {};
    const basis = getPlaneBasis(plane.q);
    const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };

    const engineRatio = clamp(parts.engine / 100, 0, 1);
    const engineDead = parts.engine <= 0;
    const isUnconscious = (plane.glocTimer || 0) > 0;

    // Pilot throttle remains frozen where left during full G-LOC blackout
    const targetThrottle = engineDead
      ? 0
      : isUnconscious
        ? plane.throttle
        : clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);
    const spoolRate = targetThrottle > plane.throttle ? 0.68 : 0.92;
    plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
    const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
    const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));

    const engineMult = engineDead ? 0 : (0.28 + 0.72 * engineRatio);

    const wingIntegrity = clamp((parts.wingL + parts.wingR) / 200, 0.25, 1.0);
    const effStallSpeed = def.stallSpeed / Math.sqrt(Math.max(0.45, wingIntegrity));

    // 1. REALISTIC G-FORCE PHYSIOLOGY (SPEED x PITCH -> PROGRESSIVE BLACKOUT, 1–2s G-LOC & REDOUT)
    // Positive angVel.p = pulling nose UP (+G centripetal load); Negative angVel.p = pushing nose DOWN (-G)
    const rawG = plane.onGround
      ? 1.0
      : clamp(basis.up.y + (fwdSpeed * plane.angVel.p) / 9.81, -6.8, 12.0);
    plane.gForce = (plane.gForce ?? 1.0) + (rawG - (plane.gForce ?? 1.0)) * Math.min(1, 8.5 * dt);

    if (plane.onGround || plane.isBot) {
      plane.gBlack = Math.max(0, (plane.gBlack || 0) - 0.55 * dt);
      plane.gRed   = Math.max(0, (plane.gRed || 0) - 0.55 * dt);
      plane.glocTimer = 0;
      plane.peakG = 1.0;
    } else if (plane.glocTimer > 0) {
      // Completely passed out (1.0s to 2.0s depending on peak G applied) — ZERO control response
      plane.glocTimer = Math.max(0, plane.glocTimer - dt);
      plane.gBlack = 1.0;
      plane.gRed = Math.max(0, (plane.gRed || 0) - 0.35 * dt);
      if (plane.glocTimer <= 0) {
        // Wakes up gradually (never snaps instantly back to 100% clear vision)
        plane.gBlack = 0.92;
        plane.peakG = 1.0;
      }
    } else {
      // POSITIVE G -> PROGRESSIVE BLACKOUT
      if (plane.gForce > 4.2) {
        const excessG = plane.gForce - 4.2;
        plane.peakG = Math.max(plane.peakG || 4.2, plane.gForce);
        const blackRate = 0.085 + excessG * 0.088 + Math.max(0, excessG - 3.0) * 0.045;
        plane.gBlack = clamp((plane.gBlack || 0) + blackRate * dt, 0, 1);

        if (plane.gBlack >= 1.0) {
          // Calculate 1.0s – 2.0s blackout duration dynamically from peak G load!
          plane.glocTimer = clamp(1.0 + Math.max(0, plane.peakG - 5.2) * 0.22, 1.0, 2.0);
        }
      } else if (plane.gForce < 3.6) {
        // Gradual vision & blood-flow recovery once pilot eases off high G
        const recRate = 0.20 + clamp((3.6 - plane.gForce) * 0.055, 0, 0.22);
        plane.gBlack = Math.max(0, (plane.gBlack || 0) - recRate * dt);
        if (plane.gBlack < 0.08) plane.peakG = 1.0;
      }

      // NEGATIVE G -> PROGRESSIVE REDOUT (Up to 50% control loss)
      if (plane.gForce < -1.6) {
        const negExcess = -1.6 - plane.gForce;
        const redRate = 0.11 + negExcess * 0.145;
        plane.gRed = clamp((plane.gRed || 0) + redRate * dt, 0, 1);
      } else if (plane.gForce > -1.0) {
        const redRec = 0.20 + clamp((plane.gForce + 1.0) * 0.055, 0, 0.20);
        plane.gRed = Math.max(0, (plane.gRed || 0) - redRec * dt);
      }
    }

    // G-Force control responsiveness penalty:
    // - G-LOC = 0% control (pilot unconscious)
    // - Blackout building = smooth sluggish decay down to 25% right before passing out
    // - Redout building = smooth loss up to 50% (half control response!)
    const gCtrlMult = (plane.glocTimer || 0) > 0
      ? 0.0
      : Math.min(1.0 - (plane.gBlack || 0) * 0.75, 1.0 - (plane.gRed || 0) * 0.50);

    // 2. PROGRESSIVE REALISTIC STALL & DIVE-TECHNIQUE RECOVERY
    if (plane.onGround) {
      plane.stalling = 0;
    } else {
      const noseDown = basis.fwd.y < -0.10;
      const speedStallTarget = clamp((effStallSpeed * 1.12 - fwdSpeed) / (effStallSpeed * 0.62), 0, 1);
      const aoaStallTarget = (Math.abs(aoa) > 0.64 && fwdSpeed < effStallSpeed * 1.32)
        ? clamp((Math.abs(aoa) - 0.64) / 0.36, 0, 0.75)
        : 0;
      let targetStall = Math.max(speedStallTarget, aoaStallTarget);

      if (noseDown && fwdSpeed >= effStallSpeed * 0.82 && Math.abs(aoa) < 0.56) {
        targetStall *= 0.22;
      }

      if (targetStall > plane.stalling) {
        const onsetRate = (noseDown ? 0.35 : 0.72) * dt;
        plane.stalling = clamp(plane.stalling + Math.min(targetStall - plane.stalling, onsetRate), 0, 1);
      } else {
        const excess = Math.max(0, (fwdSpeed - effStallSpeed * 0.85) / Math.max(10, effStallSpeed));
        const recRate = (1.30 + excess * 2.1 + (noseDown ? 0.65 : 0)) * dt;
        plane.stalling = clamp(plane.stalling - Math.min(plane.stalling - targetStall, recRate), 0, 1);
      }
    }

    // 3. WAR THUNDER MOUSE-AIM (CALIBRATED REALISTIC TURN RATE — NO INSTANT 180 SNAP!)
    const aimDir = normalize3(
      Number.isFinite(inp.aimX) ? inp.aimX : basis.fwd.x,
      Number.isFinite(inp.aimY) ? inp.aimY : basis.fwd.y,
      Number.isFinite(inp.aimZ) ? inp.aimZ : basis.fwd.z
    );

    const localAimX = dot3(aimDir, basis.left);
    const localAimY = dot3(aimDir, basis.up);
    const localAimZ = dot3(aimDir, basis.fwd);

    const manualRoll = clamp(Number.isFinite(inp.rollInput) ? inp.rollInput : 0, -1, 1);

    let pitchCmd = 0; // + = Nose UP
    let yawCmd   = 0; // + = Yaw RIGHT
    let rollCmd  = 0; // + = Roll RIGHT

    if ((plane.glocTimer || 0) <= 0) {
      if (!inp.freeLook) {
        pitchCmd = clamp(localAimY * 2.55, -1, 1);
        yawCmd   = clamp(-localAimX * 1.45, -1, 1);

        // Looking straight behind carves a realistic banked turn instead of whipping instantly nose-over-tail
        if (localAimZ < 0) {
          const bankPull = clamp(0.42 + Math.abs(localAimY) * 0.58, 0.45, 0.88);
          pitchCmd = localAimY >= -0.25 ? bankPull : -0.68;
        }

        if (Math.abs(manualRoll) > 0.05) {
          rollCmd = manualRoll;
        } else if (!plane.onGround) {
          const tx = aimDir.x - basis.fwd.x * localAimZ;
          const ty = aimDir.y - basis.fwd.y * localAimZ;
          const tz = aimDir.z - basis.fwd.z * localAimZ;
          const tMag = Math.hypot(tx, ty, tz);

          if (tMag > 0.085) {
            const bankWeight = clamp((tMag - 0.05) * 3.9, 0, 3.1);
            const desUp = normalize3(tx * bankWeight, 1.0 + ty * bankWeight * 0.45, tz * bankWeight);
            const rollErr = Math.atan2(-dot3(desUp, basis.left), dot3(desUp, basis.up));
            rollCmd = clamp(rollErr * 1.48, -0.94, 0.94);
          } else {
            // Immediate, gentle wing leveling
            const levelErr = Math.atan2(-basis.left.y, basis.up.y);
            rollCmd = clamp(levelErr * 0.16, -0.15, 0.15);
          }
        }
      } else if (Math.abs(manualRoll) > 0.05) {
        rollCmd = manualRoll;
      }
    }

    // 4. PART DAMAGE AUTHORITY, REALISTIC TURN CEILING & G-LOAD CONTROL RESPONSE
    const tailRatio = clamp(parts.tail / 100, 0, 1);
    const yawPartMult   = parts.tail <= 0 ? 0.0 : (0.20 + 0.80 * tailRatio);
    const pitchPartMult = parts.tail <= 0 ? 0.28 : (0.45 + 0.55 * tailRatio);
    const rollPartMult  = 0.35 + 0.65 * wingIntegrity;

    const speedRatio = fwdSpeed / effStallSpeed;
    const ctrlAuth = plane.onGround
      ? clamp(fwdSpeed / def.takeoffSpeed, 0.18, 0.90)
      : clamp(Math.pow(Math.max(0.18, speedRatio), 1.10), 0.18, 1.08) * (1 - plane.stalling * 0.52);

    // Realistic high-speed aerodynamic compression (fast aircraft carve wider turn arcs!)
    const highSpeedStiff = speed > def.maxSpeed * 0.82
      ? clamp(1 - (speed - def.maxSpeed * 0.82) / (def.diveMaxSpeed * 1.25), 0.54, 1.0)
      : 1.0;

    // Aerodynamic G-envelope ceiling prevents unrealistic UFO snap-turns at high speed
    const maxAeroPitch = plane.onGround
      ? def.pitchRate
      : Math.max(0.46, (9.8 * 9.81) / Math.max(24, fwdSpeed));

    let targetP = clamp(
      pitchCmd * (def.pitchRate * 0.78) * ctrlAuth * highSpeedStiff * pitchPartMult * gCtrlMult,
      -maxAeroPitch * 0.65,
      maxAeroPitch
    );
    let targetR = rollCmd * (def.rollRate * 0.98) * ctrlAuth * highSpeedStiff * rollPartMult * gCtrlMult;
    let targetY = yawCmd  * (def.yawRate  * 0.84) * ctrlAuth * yawPartMult * gCtrlMult;

    // Broken / Damaged Wing asymmetric roll pull
    if (!plane.onGround) {
      const wingImbalance = (parts.wingL - parts.wingR) / 100;
      if (Math.abs(wingImbalance) > 0.05) {
        const flowScale = clamp(fwdSpeed / def.stallSpeed, 0.35, 1.6);
        targetR += wingImbalance * 1.55 * flowScale;
        targetY += wingImbalance * 0.22 * flowScale;
      }
    }

    if (plane.onGround) {
      targetR = clamp(-basis.left.y * 3.5, -1, 1);
      if (fwdSpeed < def.takeoffSpeed * 0.72) targetP = Math.min(targetP, 0);
      targetY = clamp(-localAimX * 1.25, -0.7, 0.7) * clamp(speed / 12, 0.1, 1.0) * Math.max(0.25, yawPartMult);
    } else if (plane.stalling > 0.05) {
      const sCurve = Math.pow(plane.stalling, 1.85);
      const diveAlign = clamp(1 + basis.fwd.y * 1.25, 0.15, 1.25);
      targetP -= sCurve * 0.95 * diveAlign;
      if (plane.stalling > 0.38) {
        const deepStall = (plane.stalling - 0.38) / 0.62;
        const biasSign = parts.wingL < parts.wingR - 15 ? -1 : parts.wingR < parts.wingL - 15 ? 1 : plane.stallDropSign;
        targetR += biasSign * (deepStall * deepStall) * 1.35 * diveAlign;
        targetY += biasSign * (deepStall * deepStall) * 0.35 * diveAlign;
      }
    }

    // Sluggish rotational responsiveness as blackout/redout builds
    const gRespScale = (plane.glocTimer || 0) > 0 ? 0.32 : (0.45 + 0.55 * gCtrlMult);
    const rotResp = clamp(6.0 - (def.mass / 3000), 3.4, 5.4) * gRespScale;
    const rotBlend = 1 - Math.exp(-rotResp * dt);
    plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
    plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
    plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

    const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
    const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
    const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
    plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

    const nb = getPlaneBasis(plane.q);

    // 5. REALISTIC PROGRESSIVE LIFT, THRUST, TURN ENERGY BLEED & INERTIA
    const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
    const airDensity = Math.max(0.28, 1 - altRatio * 0.62);

    const staticPropBoost = 1.0 + 0.42 * clamp(1 - fwdSpeed / (def.takeoffSpeed * 1.25), 0, 1);
    const thrustAcc = (def.maxThrust / def.mass) * plane.throttle * engineMult * staticPropBoost * (0.45 + 0.55 * airDensity);
    let ax = nb.fwd.x * thrustAcc;
    let ay = nb.fwd.y * thrustAcc - 9.81;
    let az = nb.fwd.z * thrustAcc;

    const stallLiftMult = 1 - Math.pow(plane.stalling, 1.35) * 0.64;
    const speedSupport = clamp(Math.pow(fwdSpeed / (effStallSpeed * 1.02), 2), 0, 1.08);
    const baseLift = 9.81 * speedSupport * wingIntegrity * airDensity * stallLiftMult;

    const dynQ = Math.pow(fwdSpeed / (def.stallSpeed * 1.15), 2);
    const aoaCl = Math.abs(aoa) <= 0.48
      ? (aoa * 3.05)
      : Math.sign(aoa) * Math.max(0.24, 1.46 - (Math.abs(aoa) - 0.48) * 2.2);
    const maneuverLift = 9.81 * dynQ * def.liftCoeff * wingIntegrity * airDensity * stallLiftMult * aoaCl;
    const liftAcc = clamp(baseLift + maneuverLift, -24, 42);

    if (!plane.onGround || fwdSpeed > def.takeoffSpeed * 0.85) {
      ax += nb.up.x * liftAcc;
      ay += nb.up.y * liftAcc;
      az += nb.up.z * liftAcc;
    }

    const gearDrag = (!plane.onGround && plane.gearRetractable && plane.gearDown && !plane.gearBroken) ? 0.00028 : 0;
    const damageDrag = 1 + (1 - wingIntegrity) * 0.45 + (1 - tailRatio) * 0.15;
    const turnLoad = Math.abs(plane.angVel.p) + Math.abs(plane.angVel.y) * 0.45;
    // Realistic induced drag during hard G-turns bleeds speed naturally
    const dragAcc = ((def.dragCoeff + gearDrag) * speed * speed * airDensity * damageDrag) + (turnLoad * speed * 0.086);
    if (speed > 0.2) {
      ax -= (plane.vx / speed) * dragAcc;
      ay -= (plane.vy / speed) * dragAcc;
      az -= (plane.vz / speed) * dragAcc;
    }

    plane.vx += ax * dt;
    plane.vy += ay * dt;
    plane.vz += az * dt;

    if (!plane.onGround && speed > 4) {
      const alignRate = (def.inertiaLerp * 0.96) * airDensity * (1 - plane.stalling * 0.68) * clamp(fwdSpeed / def.stallSpeed, 0.35, 1.25);
      const alignBlend = clamp(alignRate * dt, 0, 0.44);
      const curSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
      plane.vx += (nb.fwd.x * curSpd - plane.vx) * alignBlend;
      plane.vy += (nb.fwd.y * curSpd - plane.vy) * alignBlend;
      plane.vz += (nb.fwd.z * curSpd - plane.vz) * alignBlend;
    }

    const finalSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
    if (finalSpd > def.diveMaxSpeed) {
      const s = def.diveMaxSpeed / finalSpd;
      plane.vx *= s; plane.vy *= s; plane.vz *= s;
    }

    plane.x += plane.vx * dt;
    plane.y += plane.vy * dt;
    plane.z += plane.vz * dt;

    const lim = HA_CONFIG.mapHalfSize - 120;
    if (Math.abs(plane.x) > lim) { plane.x = clamp(plane.x, -lim, lim); plane.vx *= -0.4; }
    if (Math.abs(plane.z) > lim) { plane.z = clamp(plane.z, -lim, lim); plane.vz *= -0.4; }
    if (plane.y > HA_CONFIG.maxCeiling) {
      plane.y = HA_CONFIG.maxCeiling;
      if (plane.vy > 0) plane.vy *= 0.3;
    }

    // 6. GROUND CONTACT: TAILDRAGGER PITCH, MANUAL GEAR CHECK, LANDING, FORCED LANDING & 10s REPAIR
    const groundY = sampleTerrainHeight(plane.x, plane.z);
    const bellyY = groundY + 1.85;

    if (plane.y <= bellyY) {
      const sinkRate = -plane.vy;
      const rw = getRunwayAt(plane.x, plane.z, 8, 16);
      const upright = nb.up.y;
      const nosePitch = nb.fwd.y;

      if (!plane.onGround) {
        const crashSinkLimit = def.maxHp >= 260 ? 18.0 : def.maxHp >= 170 ? 15.5 : 13.0;
        const fatalCrash =
          sinkRate > crashSinkLimit ||
          upright < 0.62 ||
          nosePitch < -0.42 ||
          (!rw && finalSpd > def.takeoffSpeed * 1.75 && sinkRate > 8.5);

        if (fatalCrash) {
          plane.y = bellyY;
          destroyPlane(match, plane, "Crashed into terrain!", null, now);
          return;
        }

        const gearReady = plane.gearDown && !plane.gearBroken;
        if (rw && gearReady && sinkRate <= 7.8 && upright >= 0.80) {
          plane.onGround = true;
          plane.landStatus = "runway";
          plane.repairTimer = 0;
          plane.repairNotified = false;
          plane.y = bellyY;
          plane.vy = 0;
          if (rw.team === plane.team && !plane.isBot) {
            const s = sessions.get(plane.sessionId);
            if (s) {
              if (!match.isBotMode) s.acc.profile.landings = (s.acc.profile.landings || 0) + 1;
              sendJson(s.ws, { type: "sfx", k: "land_clean" });
              notifyPilot(plane, "Clean Runway Touchdown! Come to a full stop (S) for 10s to repair & rearm.", "#4ade80");
            }
          }
        } else {
          const forgotGear = rw && !gearReady;
          plane.onGround = true;
          plane.landStatus = "forced";
          plane.gearBroken = true;
          plane.repairTimer = 0;
          plane.repairNotified = false;
          plane.y = bellyY;
          plane.vy = 0;
          const impactDmg = Math.round(
            Math.max(12, sinkRate * 3.8 + (rw ? (forgotGear ? 16 : 0) : 18) + (1 - upright) * 35)
          );
          plane.hp = Math.max(0, plane.hp - impactDmg);
          if (!plane.isBot) {
            const s = sessions.get(plane.sessionId);
            if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
          }
          if (plane.hp <= 0) {
            destroyPlane(match, plane, forgotGear ? "Destroyed in gear-up belly landing!" : "Destroyed during forced landing!", null, now);
            return;
          }
          notifyPilot(
            plane,
            forgotGear
              ? `BELLY LANDING — GEAR WAS UP [G]! (-${impactDmg} HP) Stop 10s on runway to repair!`
              : `FORCED LANDING! (-${impactDmg} HP) ${rw ? "Stop completely for 10s to repair!" : "Hold S to stop for base recovery!"}`,
            "#f97316"
          );
        }
      } else {
        plane.y = bellyY;
        if (plane.vy < 0) plane.vy = 0;

        const flatHeading = Math.atan2(nb.fwd.x, nb.fwd.z);
        const restPitch = (plane.gearBroken || !plane.gearDown) ? 0.0 : (def.groundPitch || 0);
        const tailLiftFrac = clamp((fwdSpeed - def.takeoffSpeed * 0.32) / Math.max(8, def.takeoffSpeed * 0.45), 0, 1);
        const minGroundPitch = restPitch * (1 - tailLiftFrac);
        const maxGroundPitch = Math.max(restPitch + 0.06, 0.28);

        const curPitch = Math.asin(clamp(nosePitch, -0.95, 0.95));
        const desiredGroundPitch = tailLiftFrac < 0.25
          ? restPitch
          : clamp(curPitch, minGroundPitch - 0.02, maxGroundPitch);
        const smoothPitch = curPitch + (desiredGroundPitch - curPitch) * Math.min(1, 7.5 * dt);

        plane.q = quatNormalize(
          quatMultiply(quatFromHeading(flatHeading), quatFromAxisAngle(1, 0, 0, -smoothPitch))
        );

        const horizSpd = Math.hypot(plane.vx, plane.vz);
        const braking = plane.throttle < 0.14;
        const decel = (plane.gearBroken || !plane.gearDown)
          ? 11.5
          : rw
            ? (braking ? 8.2 : 0.22)
            : (braking ? 10.5 : 1.35);

        if (horizSpd > 0.05) {
          const newSpd = Math.max(0, horizSpd - decel * dt);
          const ratio = newSpd / horizSpd;
          plane.vx *= ratio;
          plane.vz *= ratio;
        } else if (braking || engineDead) {
          plane.vx = 0;
          plane.vz = 0;
        }

        const postHoriz = Math.hypot(plane.vx, plane.vz);
        if (postHoriz > 0.5 && !plane.gearBroken && plane.gearDown) {
          const hx = Math.sin(flatHeading);
          const hz = Math.cos(flatHeading);
          const steerBlend = Math.min(1, 5.5 * dt);
          plane.vx += (hx * postHoriz - plane.vx) * steerBlend;
          plane.vz += (hz * postHoriz - plane.vz) * steerBlend;
        }

        const needsFix =
          plane.hp < plane.maxHp ||
          plane.ammo < plane.maxAmmo ||
          plane.gearBroken ||
          parts.wingL < 100 || parts.wingR < 100 || parts.tail < 100 || parts.engine < 100;

        if (rw && rw.team === plane.team && postHoriz < 4.5 && needsFix) {
          if (!plane.repairNotified) {
            plane.repairNotified = true;
            notifyPilot(plane, "Stopped on friendly runway — repairing & rearming (10s)...", "#38bdf8");
          }
          plane.repairTimer = (plane.repairTimer || 0) + dt;
          if (plane.repairTimer >= HA_CONFIG.repairDurationSec) {
            plane.hp = plane.maxHp;
            plane.parts = { wingL: 100, wingR: 100, tail: 100, engine: 100 };
            plane.ammo = plane.maxAmmo;
            plane.gearBroken = false;
            plane.gearDown = true;
            plane.landStatus = "runway";
            plane.repairTimer = 0;
            plane.repairNotified = false;
            notifyPilot(plane, "Aircraft Fully Repaired & Rearmed! Hold W for takeoff!", "#4ade80");
          }
        } else {
          plane.repairTimer = 0;
          plane.repairNotified = false;
        }

        if (!rw && plane.landStatus === "forced" && postHoriz < 4.0) {
          plane.stoppedForcedTimer = (plane.stoppedForcedTimer || 0) + dt;
          if (plane.stoppedForcedTimer >= 4.0) {
            spawnPlaneOnRunway(plane, plane.slot);
            notifyPilot(plane, "Pilot rescued from forced landing! Returned to airfield (no ticket lost).", "#38bdf8");
            return;
          }
        } else {
          plane.stoppedForcedTimer = 0;
        }

        if (!plane.gearBroken && plane.gearDown && !engineDead && postHoriz >= def.takeoffSpeed * 0.96 && (pitchCmd > 0.06 || postHoriz >= def.takeoffSpeed * 1.10)) {
          plane.onGround = false;
          plane.landStatus = "air";
          plane.repairTimer = 0;
          plane.vy = Math.max(plane.vy, 4.4);
          plane.y = bellyY + 0.65;
        }
      }
    } else if (plane.onGround && plane.y > bellyY + 1.2) {
      plane.onGround = false;
      plane.landStatus = "air";
      plane.repairTimer = 0;
    }
  }
  // ==================== SMARTER ANTI-STALL BOT AI (PROPER THROTTLE & GEAR RETRACTION) ====================
  function stepBotAI(match, plane, dt, now) {
    if (!plane.alive || !plane.isBot) return;
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const ai = plane.aiState;
    if (!ai.evadeSign) ai.evadeSign = Math.random() < 0.5 ? -1 : 1;

    const basis = getPlaneBasis(plane.q);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const minSafeSpeed = def.stallSpeed * 1.38;

    const groundNow  = sampleTerrainHeight(plane.x, plane.z);
    const groundNear = sampleTerrainHeight(plane.x + basis.fwd.x * 130, plane.z + basis.fwd.z * 130);
    const groundFar  = sampleTerrainHeight(plane.x + basis.fwd.x * 260, plane.z + basis.fwd.z * 260);
    const agl = plane.y - groundNow;
    const aheadClearance = (plane.y + plane.vy * 2.2) - Math.max(groundNear, groundFar);

    // Bots retract landing gear cleanly once safely airborne
    if (plane.gearRetractable && !plane.gearBroken) {
      if (!plane.onGround && agl > 45 && plane.gearDown) plane.gearDown = false;
    }

    let desiredAim = { x: basis.fwd.x, y: basis.fwd.y, z: basis.fwd.z };
    let desiredThrottle = 0.94;
    let wantsFire = false;

    // Scan closest airborne plane for mid-air collision avoidance (allies & enemies)
    let evadeVec = null;
    let nearestOtherDist = 98;
    if (!plane.onGround) {
      for (const other of match.planes.values()) {
        if (!other.alive || other.id === plane.id || other.onGround) continue;
        const dx = plane.x - other.x;
        const dy = plane.y - other.y;
        const dz = plane.z - other.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < nearestOtherDist && d > 0.1) {
          nearestOtherDist = d;
          evadeVec = normalize3(
            dx / d + basis.left.x * ai.evadeSign * 0.65,
            dy / d + 0.30,
            dz / d + basis.left.z * ai.evadeSign * 0.65
          );
        }
      }
    }

    // 1. CLEAN RUNWAY TAKEOFF
    if (plane.onGround || (ai.phase === "takeoff" && agl < 120)) {
      ai.phase = "takeoff";
      desiredThrottle = 1.0;
      const rwDirZ = plane.team === "blue" ? -1 : 1;
      const readyToRotate = speed >= def.takeoffSpeed * 0.96;
      const climbPitch = !readyToRotate ? 0.04 : speed < minSafeSpeed ? 0.14 : 0.26;
      desiredAim = normalize3(0, climbPitch, rwDirZ);
      if (!plane.onGround && agl >= 115 && speed >= minSafeSpeed * 0.95) ai.phase = "combat";
    }
    // 2. EMERGENCY COLLISION AVOIDANCE
    else if (evadeVec && nearestOtherDist < 60) {
      desiredThrottle = 1.0;
      desiredAim = evadeVec;
    }
    // 3. REALISTIC DIVE STALL RECOVERY
    else if (plane.stalling > 0.14 || speed < def.stallSpeed * 1.24) {
      desiredThrottle = 1.0;
      const divePitch = agl > 140 ? -0.32 : agl > 85 ? -0.10 : 0.06;
      desiredAim = normalize3(basis.fwd.x, divePitch, basis.fwd.z);
    }
    // 4. TERRAIN LOOKAHEAD & MAP BOUNDARY RETURN
    else if (agl < 110 || aheadClearance < 80 || (agl < 185 && plane.vy < -16)) {
      desiredThrottle = 1.0;
      const safePull = speed < minSafeSpeed ? 0.24 : 0.42;
      desiredAim = normalize3(basis.fwd.x, safePull, basis.fwd.z);
    }
    else if (Math.abs(plane.x) > HA_CONFIG.mapHalfSize - 680 || Math.abs(plane.z) > HA_CONFIG.mapHalfSize - 680) {
      desiredThrottle = 0.96;
      desiredAim = normalize3(-plane.x, clamp((380 - plane.y) * 0.35, -0.25, 0.22), -plane.z);
    }
    // 5. BREAK-OFF / EXTEND MANEUVER
    else if (now < (ai.extendUntil || 0)) {
      desiredThrottle = 1.0;
      const climbBias = (plane.y < 400 && speed > minSafeSpeed * 1.08) ? 0.18 : 0.02;
      desiredAim = normalize3(
        basis.fwd.x + basis.left.x * ai.evadeSign * 0.30,
        climbBias,
        basis.fwd.z + basis.left.z * ai.evadeSign * 0.30
      );
    }
    // 6. SMART ENERGY-AWARE BUT FAIR DOGFIGHTING & PATROL
    else {
      let target = ai.targetId ? match.planes.get(ai.targetId) : null;
      if (!target || !target.alive || target.team === plane.team || Math.random() < 0.015) {
        let best = null, bestScore = Infinity;
        for (const other of match.planes.values()) {
          if (!other.alive || other.team === plane.team) continue;
          const d = Math.hypot(other.x - plane.x, other.y - plane.y, other.z - plane.z);
          const altPenalty = Math.max(0, other.y - plane.y) * 1.25;
          const score = (other.onGround ? d + 1500 : d) + altPenalty;
          if (score < bestScore) { bestScore = score; best = other; }
        }
        target = best;
        ai.targetId = best ? best.id : null;
      }

      if (target) {
        const dx = target.x - plane.x;
        const dy = target.y - plane.y;
        const dz = target.z - plane.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const toRaw = normalize3(dx, dy, dz);
        const rawAlign = dot3(basis.fwd, toRaw);

        if (dist < 140 && rawAlign < 0.30) {
          ai.extendUntil = now + 2600;
          ai.evadeSign = Math.random() < 0.5 ? -1 : 1;
        }

        const leadT = clamp((dist / def.muzzleSpeed) * 0.76, 0, 1.02);
        const tSec = now * 0.001 + ai.wobbleSeed;
        const wobbleAmp = 8.5 + Math.min(16, dist * 0.022);
        const aimTx = target.x + target.vx * leadT + Math.sin(tSec * 1.4) * wobbleAmp;
        const aimTy = Math.max(
          sampleTerrainHeight(target.x, target.z) + 85,
          target.y + target.vy * leadT + Math.cos(tSec * 1.1) * (wobbleAmp * 0.55)
        );
        const aimTz = target.z + target.vz * leadT + Math.sin(tSec * 1.7 + 1.5) * wobbleAmp;

        desiredAim = normalize3(aimTx - plane.x, aimTy - plane.y, aimTz - plane.z);

        // Energy protection: bots never stall chasing high targets
        if (speed < minSafeSpeed) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.05), desiredAim.z);
        } else if (speed < def.maxSpeed * 0.80) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.24), desiredAim.z);
        } else {
          desiredThrottle = (dist < 175 && speed > def.maxSpeed * 0.88) ? 0.80 : 0.96;
        }

        if (evadeVec) {
          desiredAim = normalize3(
            desiredAim.x * 0.55 + evadeVec.x * 0.45,
            desiredAim.y * 0.55 + evadeVec.y * 0.45,
            desiredAim.z * 0.55 + evadeVec.z * 0.45
          );
        }

        const toTarget = normalize3(aimTx - plane.x, aimTy - plane.y, aimTz - plane.z);
        const noseAlign = dot3(basis.fwd, toTarget);

        let allyInLine = false;
        for (const ally of match.planes.values()) {
          if (!ally.alive || ally.id === plane.id || ally.team !== plane.team) continue;
          const adx = ally.x - plane.x, ady = ally.y - plane.y, adz = ally.z - plane.z;
          const ad = Math.hypot(adx, ady, adz);
          if (ad < Math.min(440, dist + 30) && ad > 1) {
            if (dot3(basis.fwd, { x: adx / ad, y: ady / ad, z: adz / ad }) > 0.985) {
              allyInLine = true;
              break;
            }
          }
        }

        if (!allyInLine && dist < 490 && dist > 45 && noseAlign > 0.968 && !target.onGround && plane.ammo > 0) {
          if (now >= ai.pauseUntil) {
            if (ai.burstUntil < now) {
              ai.burstUntil = now + 450 + Math.random() * 480;
              ai.pauseUntil = ai.burstUntil + 650 + Math.random() * 880;
            }
            if (now <= ai.burstUntil) wantsFire = true;
          }
        }
      } else {
        ai.patrolAngle += dt * 0.14;
        const px = Math.cos(ai.patrolAngle) * 780;
        const pz = Math.sin(ai.patrolAngle) * 780;
        desiredAim = normalize3(px - plane.x, clamp((400 - plane.y) * 0.35, -0.2, 0.2), pz - plane.z);
        desiredThrottle = speed < minSafeSpeed ? 1.0 : 0.90;
      }
    }

    plane.input = {
      aimX: desiredAim.x,
      aimY: desiredAim.y,
      aimZ: desiredAim.z,
      rollInput: 0,
      throttle: desiredThrottle,
      firing: wantsFire,
      freeLook: false
    };
  }

  // ==================== WEAPON FIRING (STRICTLY ALONG AIRCRAFT NOSE / BLOCKED IN G-LOC) ====================
  function tryFireGuns(match, plane, now) {
    if (!plane.alive || !plane.input?.firing || plane.ammo <= 0 || plane.onGround) return;
    if ((plane.glocTimer || 0) > 0) return; // Cannot pull trigger while unconscious!

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const cdMs = 1000 / Math.max(1, def.fireRate);
    if (now < (plane.nextFireAt || 0)) return;

    plane.nextFireAt = now + cdMs;
    plane.ammo = Math.max(0, plane.ammo - 1);

    const basis = getPlaneBasis(plane.q);
    const offsets = def.gunOffsets || [[0, 0.2, 2.0]];
    const off = offsets[(plane.gunToggle++) % offsets.length];
    const worldOff = quatRotateVec(plane.q, off[0], off[1], off[2]);

    const sx = plane.x + worldOff.x;
    const sy = plane.y + worldOff.y;
    const sz = plane.z + worldOff.z;

    const spread = def.spread * (plane.isBot ? 1.55 : 1.0);
    const rX = (Math.random() - 0.5) * 2 * spread;
    const rY = (Math.random() - 0.5) * 2 * spread;
    const dir = normalize3(
      basis.fwd.x + basis.left.x * rX + basis.up.x * rY,
      basis.fwd.y + basis.left.y * rX + basis.up.y * rY,
      basis.fwd.z + basis.left.z * rX + basis.up.z * rY
    );

    const bvx = plane.vx + dir.x * def.muzzleSpeed;
    const bvy = plane.vy + dir.y * def.muzzleSpeed;
    const bvz = plane.vz + dir.z * def.muzzleSpeed;

    match.bullets.push({
      id: nextBulletId++,
      ownerId: plane.id,
      team: plane.team,
      damage: def.damage,
      heavy: def.damage >= 28,
      x: sx, y: sy, z: sz,
      vx: bvx, vy: bvy, vz: bvz,
      bornAt: now,
      maxLifeMs: 2200
    });

    match.events.push({
      k: "shot",
      t: plane.team === "blue" ? 0 : 1,
      h: def.damage >= 28 ? 1 : 0,
      x: Math.round(sx * 10) / 10,
      y: Math.round(sy * 10) / 10,
      z: Math.round(sz * 10) / 10,
      vx: Math.round(bvx),
      vy: Math.round(bvy),
      vz: Math.round(bvz)
    });
  }

  // ==================== AUTHORITATIVE BALLISTICS (FRIENDLY FIRE + PART DAMAGE) ====================
  function closestPointOnSegment(px, py, pz, ax, ay, az, bx, by, bz) {
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    const t = lenSq > 1e-6 ? clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0;
    const hx = ax + abx * t;
    const hy = ay + aby * t;
    const hz = az + abz * t;
    const dx = hx - px, dy = hy - py, dz = hz - pz;
    return { dSq: dx * dx + dy * dy + dz * dz, x: hx, y: hy, z: hz };
  }

  function stepBullets(match, dt, now) {
    const hitRadiusSq = 5.4 * 5.4;

    for (let i = match.bullets.length - 1; i >= 0; i--) {
      const b = match.bullets[i];
      if (now - b.bornAt >= b.maxLifeMs) {
        match.bullets.splice(i, 1);
        continue;
      }

      const ox = b.x, oy = b.y, oz = b.z;
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      if (b.y <= sampleTerrainHeight(b.x, b.z)) {
        match.bullets.splice(i, 1);
        continue;
      }

      let hitVictim = null;
      let hitPt = null;
      for (const p of match.planes.values()) {
        if (!p.alive || p.id === b.ownerId) continue;
        const hit = closestPointOnSegment(p.x, p.y, p.z, ox, oy, oz, b.x, b.y, b.z);
        if (hit.dSq <= hitRadiusSq) {
          hitVictim = p;
          hitPt = hit;
          break;
        }
      }

      if (hitVictim) {
        match.bullets.splice(i, 1);
        const isFriendly = hitVictim.team === b.team;
        hitVictim.hp = Math.max(0, hitVictim.hp - b.damage);
        const partZone = applyLocalizedPartDamage(hitVictim, hitPt.x, hitPt.y, hitPt.z, b.damage);

        if (!isFriendly) {
          hitVictim.lastAttackerId = b.ownerId;
          hitVictim.lastHitAt = now;
        }

        const attacker = match.planes.get(b.ownerId);
        if (attacker && !attacker.isBot) {
          const as = sessions.get(attacker.sessionId);
          if (as) {
            sendJson(as.ws, { type: "hit_confirm", dmg: b.damage, victimId: hitVictim.id, part: partZone });
            if (isFriendly && now - (attacker.lastFfWarnAt || 0) > 2000) {
              attacker.lastFfWarnAt = now;
              sendJson(as.ws, { type: "toast", text: `WARNING: Friendly fire on ${hitVictim.name}!`, color: "#f97316" });
            }
          }
        }
        if (!hitVictim.isBot) {
          const vs = sessions.get(hitVictim.sessionId);
          if (vs) sendJson(vs.ws, { type: "sfx", k: "hit_self" });
        }

        match.events.push({
          k: "hit",
          x: Math.round(hitPt.x),
          y: Math.round(hitPt.y),
          z: Math.round(hitPt.z)
        });

        if (hitVictim.hp <= 0) {
          destroyPlane(
            match,
            hitVictim,
            isFriendly ? "Shot down by friendly fire!" : "Shot down in aerial combat!",
            b.ownerId,
            now
          );
        }
      }
    }
  }

  // ==================== PLANE-TO-PLANE COLLISIONS (FRIENDLY & ENEMY + PART DAMAGE) ====================
  function stepPlaneCollisions(match, now) {
    if (!match.colCooldowns) match.colCooldowns = new Map();
    const list = Array.from(match.planes.values());

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      const defA = AIRCRAFT[a.aircraftId] || AIRCRAFT.sopwith_camel;
      const radA = defA.mass >= 4000 ? 4.3 : 3.6;

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;

        if (a.onGround && b.onGround) {
          const spdA = Math.hypot(a.vx, a.vy, a.vz);
          const spdB = Math.hypot(b.vx, b.vy, b.vz);
          if (spdA < 10 && spdB < 10 && (now - (a.spawnAt || 0) < 4000 || now - (b.spawnAt || 0) < 4000)) {
            continue;
          }
        }

        const defB = AIRCRAFT[b.aircraftId] || AIRCRAFT.sopwith_camel;
        const radB = defB.mass >= 4000 ? 4.3 : 3.6;
        const minDist = radA + radB;

        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist) continue;

        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (now < (match.colCooldowns.get(pairKey) || 0)) continue;
        match.colCooldowns.set(pairKey, now + 450);

        const dist = Math.sqrt(distSq);
        const nx = dist > 0.01 ? dx / dist : 1;
        const ny = dist > 0.01 ? dy / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 0;

        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5;
        const midZ = (a.z + b.z) * 0.5;

        const push = (minDist - dist) * 0.5 + 0.4;
        a.x += nx * push; a.y += ny * push; a.z += nz * push;
        b.x -= nx * push; b.y -= ny * push; b.z -= nz * push;

        const relSpeed = Math.hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz);
        const totalMass = defA.mass + defB.mass;
        const impA = (defB.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        const impB = (defA.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        a.vx += nx * impA; a.vy += ny * impA; a.vz += nz * impA;
        b.vx -= nx * impB; b.vy -= ny * impB; b.vz -= nz * impB;

        a.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);
        b.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);

        const baseDmg = relSpeed >= 38 ? (150 + relSpeed * 2.8) : (22 + relSpeed * 2.5);
        const dmgA = Math.round(baseDmg * clamp(defB.mass / defA.mass, 0.55, 1.85));
        const dmgB = Math.round(baseDmg * clamp(defA.mass / defB.mass, 0.55, 1.85));

        a.hp = Math.max(0, a.hp - dmgA);
        b.hp = Math.max(0, b.hp - dmgB);
        applyLocalizedPartDamage(a, midX, midY, midZ, dmgA);
        applyLocalizedPartDamage(b, midX, midY, midZ, dmgB);

        match.events.push({ k: "hit", x: Math.round(midX), y: Math.round(midY), z: Math.round(midZ) });

        const sameTeam = a.team === b.team;
        const colCause = sameTeam ? "Mid-air collision with teammate!" : "Mid-air collision!";

        if (a.hp <= 0) {
          destroyPlane(match, a, colCause, sameTeam ? null : b.id, now);
        } else if (!a.isBot) {
          const sa = sessions.get(a.sessionId);
          if (sa) sendJson(sa.ws, { type: "sfx", k: "hit_self" });
          notifyPilot(a, `AIRCRAFT COLLISION with ${b.name}! (-${dmgA} HP)`, "#f97316");
        }

        if (b.hp <= 0) {
          destroyPlane(match, b, colCause, sameTeam ? null : a.id, now);
        } else if (!b.isBot) {
          const sb = sessions.get(b.sessionId);
          if (sb) sendJson(sb.ws, { type: "sfx", k: "hit_self" });
          notifyPilot(b, `AIRCRAFT COLLISION with ${a.name}! (-${dmgB} HP)`, "#f97316");
        }
      }
    }
  }

  // ==================== MATCH COMPLETION & ZERO-LAG 10 HZ BROADCAST ====================
  function finishMatch(match, winnerTeam, reason) {
    if (match.ended) return;
    match.ended = true;

    const scoreboard = Array.from(match.planes.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        aircraftId: p.aircraftId,
        kills: p.kills,
        deaths: p.deaths
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (!s) continue;

      const won = winnerTeam === p.team;
      const draw = winnerTeam === "draw";
      const baseReward = won ? 220 : draw ? 140 : 95;
      const reward = Math.max(20, Math.round(baseReward * (match.rewardMult || 1)));
      s.acc.profile.credits = (s.acc.profile.credits || 0) + reward;
      if (won && !match.isBotMode) s.acc.profile.wins = (s.acc.profile.wins || 0) + 1;
      s.matchId = null;
      markDirty();

      sendJson(s.ws, {
        type: "match_end",
        winner: winnerTeam,
        reason,
        reward,
        isBotMode: match.isBotMode,
        tickets: match.tickets,
        scoreboard
      });
      sendProfileSync(s);
    }

    matches.delete(match.id);
    saveAllToDb();
  }

  function broadcastMatchFrame(match, now) {
    const planesOut = [];
    for (const p of match.planes.values()) {
      const pt = p.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };
      planesOut.push({
        id: p.id,
        name: p.name,
        team: p.team,
        bot: p.isBot ? 1 : 0,
        ac: p.aircraftId,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        z: Math.round(p.z * 10) / 10,
        qx: Math.round(p.q.x * 1000) / 1000,
        qy: Math.round(p.q.y * 1000) / 1000,
        qz: Math.round(p.q.z * 1000) / 1000,
        qw: Math.round(p.q.w * 1000) / 1000,
        vx: Math.round(p.vx * 10) / 10,
        vy: Math.round(p.vy * 10) / 10,
        vz: Math.round(p.vz * 10) / 10,
        thr: Math.round(p.throttle * 100) / 100,
        hp: Math.round(p.hp),
        mhp: p.maxHp,
        pt: [Math.round(pt.wingL), Math.round(pt.wingR), Math.round(pt.tail), Math.round(pt.engine)],
        rep: Math.round((p.repairTimer || 0) * 10) / 10,
        ammo: p.ammo,
        mammo: p.maxAmmo,
        alive: p.alive ? 1 : 0,
        onG: p.onGround ? 1 : 0,
        ls: p.landStatus,
        stl: Math.round(p.stalling * 100) / 100,
        gf: Math.round((p.gForce ?? 1.0) * 10) / 10,
        gbk: Math.round((p.gBlack || 0) * 100) / 100,
        grd: Math.round((p.gRed || 0) * 100) / 100,
        gloc: Math.round((p.glocTimer || 0) * 10) / 10,
        gb: p.gearBroken ? 1 : 0,
        gd: p.gearDown ? 1 : 0,
        gr: p.gearRetractable ? 1 : 0,
        resp: p.alive ? 0 : Math.max(0, Math.ceil((p.respawnAt - now) / 1000)),
        k: p.kills,
        d: p.deaths
      });
    }

    const frame = {
      type: "match_frame",
      remSec: Math.max(0, Math.ceil((match.endsAt - now) / 1000)),
      tickets: match.tickets,
      planes: planesOut,
      events: match.events.splice(0, 60)
    };

    const raw = JSON.stringify(frame);
    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (s && s.ws && s.ws.readyState === 1 && s.ws.bufferedAmount < 64000) {
        s.ws.send(raw);
      }
    }
  }

  // ==================== MAIN 30 HZ PHYSICS & TIER-MATCHED QUEUE TICK ====================
  let lastTickAt = Date.now();
  setInterval(() => {
    try {
      const now = Date.now();
      const dt = Math.min(0.06, Math.max(0.015, (now - lastTickAt) / 1000));
      lastTickAt = now;
      tickCount++;

      // 1. Clean disconnected players from queue & launch ±1 Tier matches
      for (let i = queue.length - 1; i >= 0; i--) {
        if (!sessions.has(queue[i].sid)) queue.splice(i, 1);
      }
      if (queue.length > 0) {
        tryLaunchTierMatchedQueue(now);
        if (tickCount % TICK_RATE === 0) broadcastQueueStatus(now);
      }

      // 2. Step all active matches
      for (const match of Array.from(matches.values())) {
        let humansInMatch = 0;
        for (const p of match.planes.values()) {
          if (!p.isBot && sessions.has(p.sessionId)) humansInMatch++;
          if (p.isBot) stepBotAI(match, p, dt, now);
          stepPlanePhysics(match, p, dt, now);
          tryFireGuns(match, p, now);
        }
        stepPlaneCollisions(match, now);
        stepBullets(match, dt, now);

        if (humansInMatch === 0) {
          matches.delete(match.id);
          continue;
        }
        if (match.tickets.blue <= 0 && match.tickets.red <= 0) {
          finishMatch(match, "draw", "Both squadrons exhausted all aircraft!");
          continue;
        }
        if (match.tickets.blue <= 0) {
          finishMatch(match, "red", "Red Squadron eliminated Blue Squadron!");
          continue;
        }
        if (match.tickets.red <= 0) {
          finishMatch(match, "blue", "Blue Squadron eliminated Red Squadron!");
          continue;
        }
        if (now >= match.endsAt) {
          const winner = match.tickets.blue > match.tickets.red
            ? "blue"
            : match.tickets.red > match.tickets.blue ? "red" : "draw";
          finishMatch(match, winner, "Match timer expired!");
          continue;
        }

        if (tickCount % BROADCAST_EVERY_TICKS === 0) {
          broadcastMatchFrame(match, now);
        }
      }
    } catch (err) {
      console.error("[HEAVY AIR] serverTick CRASH:", err);
    }
  }, TICK_MS);

  // ==================== SESSION SPAWN & WEBSOCKET HANDLERS ====================
  function removeFromQueue(sid) {
    const idx = queue.findIndex((q) => q.sid === sid);
    if (idx !== -1) queue.splice(idx, 1);
  }

  function convertPlayerToBotInMatch(s) {
    if (!s || !s.matchId) return;
    const match = matches.get(s.matchId);
    s.matchId = null;
    if (!match) return;
    const plane = match.planes.get(s.id);
    if (!plane) return;

    plane.isBot = true;
    plane.sessionId = null;
    plane.name = `${plane.name} [BOT]`;
    plane.glocTimer = 0;
    plane.gBlack = 0;
    plane.gRed = 0;
    plane.aiState = {
      targetId: null,
      phase: plane.onGround ? "takeoff" : "combat",
      burstUntil: 0,
      pauseUntil: 0,
      extendUntil: 0,
      evadeSign: Math.random() < 0.5 ? -1 : 1,
      wobbleSeed: Math.random() * 100,
      patrolAngle: Math.random() * Math.PI * 2
    };
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        removeFromQueue(oldId);
        convertPlayerToBotInMatch(oldS);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = { id: sid, ws, acc, matchId: null };
    ws._haId = sid;
    sessions.set(sid, session);

    sendJson(ws, { type: "auth_ok", id: sid, name: acc.name });
    sendProfileSync(session);
  }

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", onlineCount: sessions.size });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      try {
        if (msg.type === "register") {
          const name = sanitizeText(msg.name, 18);
          const password = String(msg.password || "").trim();
          if (name.length < 3) {
            sendJson(ws, { type: "auth_error", message: "Callsign must be at least 3 characters." });
            return;
          }
          if (password.length < 4 || password.length > 32) {
            sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." });
            return;
          }
          const key = name.toLowerCase();
          if (accounts.has(key)) {
            sendJson(ws, { type: "auth_error", message: "Callsign already taken. Use Pilot Sign-In." });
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
            sendJson(ws, { type: "auth_error", message: "Pilot not found. Switch to Enlist New Pilot." });
            return;
          }
          if (acc.passHash !== hashPassword(key, password)) {
            sendJson(ws, { type: "auth_error", message: "Incorrect password." });
            return;
          }
          spawnSession(ws, acc);
          return;
        }

        const s = sessions.get(ws._haId);
        if (!s) return;
        const prof = s.acc.profile;
        const now = Date.now();

        if (msg.type === "select_plane") {
          const acId = String(msg.aircraftId || "");
          if (!AIRCRAFT[acId] || !prof.unlocked.includes(acId)) return;
          if (s.matchId || isSessionInQueue(s.id)) return;
          prof.selectedPlane = acId;
          markDirty();
          sendProfileSync(s);
          return;
        }

        if (msg.type === "buy_plane") {
          const acId = String(msg.aircraftId || "");
          const def = AIRCRAFT[acId];
          if (!def || prof.unlocked.includes(acId) || s.matchId || isSessionInQueue(s.id)) return;
          if ((prof.credits || 0) < def.price) {
            sendJson(ws, { type: "toast", text: `Need ${def.price} Silver to unlock ${def.name}.`, color: "#fb7185" });
            return;
          }
          prof.credits -= def.price;
          prof.unlocked.push(acId);
          prof.selectedPlane = acId;
          markDirty();
          sendJson(ws, { type: "toast", text: `Unlocked ${def.name}! Selected for sortie.`, color: "#4ade80" });
          sendProfileSync(s);
          return;
        }

        // --- PvP TIER-MATCHED QUEUE (±1 TIER, 2-MIN WAIT) ---
        if (msg.type === "queue_join") {
          if (s.matchId || isSessionInQueue(s.id)) return;
          const acDef = AIRCRAFT[prof.selectedPlane] || AIRCRAFT.sopwith_camel;
          queue.push({ sid: s.id, tier: acDef.tier || 1, joinedAt: now });
          sendProfileSync(s);
          broadcastQueueStatus(now);
          return;
        }

        if (msg.type === "queue_leave") {
          removeFromQueue(s.id);
          sendJson(ws, {
            type: "queue_status",
            inQueue: false,
            playersFound: 0,
            maxPlayers: HA_CONFIG.teamSize * 2,
            remainingSec: HA_CONFIG.queueDurationSec
          });
          sendProfileSync(s);
          return;
        }

        // --- INSTANT SOLO vs BOTS MODE (30% SILVER, TIER ±1 MATCHED) ---
        if (msg.type === "start_bot_mode") {
          if (s.matchId) return;
          removeFromQueue(s.id);
          const acDef = AIRCRAFT[prof.selectedPlane] || AIRCRAFT.sopwith_camel;
          createMatch([s.id], acDef.tier || 1, true, now);
          return;
        }

        // --- EMERGENCY EJECT (HOLD J FOR 2 SECONDS) ---
        if (msg.type === "eject_pilot") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive) return;
          destroyPlane(match, plane, "Pilot bailed out (Ejected)!", null, now, true);
          notifyPilot(plane, "Ejected safely! Respawning fresh aircraft on runway...", "#38bdf8");
          return;
        }

        // --- MANUAL LANDING GEAR TOGGLE (G) ---
        if (msg.type === "toggle_gear") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive) return;
          if ((plane.glocTimer || 0) > 0) return;
          if (!plane.gearRetractable) {
            notifyPilot(plane, "This aircraft has fixed landing gear.", "#94a3b8");
            return;
          }
          if (plane.gearBroken) {
            notifyPilot(plane, "Landing gear damaged! Stop 10s on your runway to repair.", "#f87171");
            return;
          }
          if (plane.onGround) {
            notifyPilot(plane, "Cannot retract landing gear while on the ground!", "#facc15");
            return;
          }
          plane.gearDown = !plane.gearDown;
          sendJson(ws, { type: "sfx", k: "land_clean" });
          notifyPilot(
            plane,
            plane.gearDown ? "Landing Gear LOWERED [G] (Extra drag in flight)" : "Landing Gear RETRACTED [G]",
            plane.gearDown ? "#4ade80" : "#38bdf8"
          );
          return;
        }

        // --- IN-FLIGHT CONTROLS ---
        if (msg.type === "flight_input") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive) return;

          const aim = normalize3(
            Number.isFinite(msg.aimX) ? msg.aimX : 0,
            Number.isFinite(msg.aimY) ? msg.aimY : 0,
            Number.isFinite(msg.aimZ) ? msg.aimZ : 1
          );
          plane.input = {
            aimX: aim.x,
            aimY: aim.y,
            aimZ: aim.z,
            rollInput: Number.isFinite(msg.rollInput) ? clamp(msg.rollInput, -1, 1) : 0,
            throttle: Number.isFinite(msg.throttle) ? clamp(msg.throttle, 0, 1) : plane.throttle,
            firing: Boolean(msg.firing),
            freeLook: Boolean(msg.freeLook)
          };
          return;
        }

        if (msg.type === "leave_match") {
          convertPlayerToBotInMatch(s);
          sendJson(ws, { type: "returned_hangar" });
          sendProfileSync(s);
          return;
        }
      } catch (err) {
        console.error(`[HEAVY AIR] ws message CRASH (${msg?.type}):`, err);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._haId);
      if (s) {
        removeFromQueue(s.id);
        convertPlayerToBotInMatch(s);
        sessions.delete(s.id);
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
