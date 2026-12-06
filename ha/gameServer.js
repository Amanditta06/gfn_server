// =========================================================================
// ha/gameServer.js — HEAVY AIR Authoritative Flight Combat Server (ESM)
// Isolated Routes (/ha, /ha/ws) • PostgreSQL • 2-Min Queue + Fair 5v5 Bots
// Realistic Quaternion Flight Physics • Stall & Wing-Drop • Inertia/Weight
// War Thunder Mouse-Aim + Delayed Roll Hold • Landing vs Forced vs Crash
// Friendly Fire Enabled • Mid-Air & Runway Aircraft Collisions
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  HA_CONFIG,
  AIRCRAFT,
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
const TICK_RATE = 30;               // 30 Hz physics tick for crisp aerodynamics
const TICK_MS = 1000 / TICK_RATE;
const BROADCAST_EVERY_TICKS = 3;    // 10 Hz network snapshot (smooth + zero lag)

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

function createFreshProfile() {
  return {
    credits: 120,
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

  // 2-Minute Matchmaking Queue
  const queue = []; // sessionIds
  let queueStartedAt = 0;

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
        version: 1,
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

  function sendProfileSync(s) {
    sendJson(s.ws, {
      type: "profile_sync",
      id: s.id,
      name: s.acc.name,
      profile: s.acc.profile,
      onlineCount: sessions.size,
      inQueue: queue.includes(s.id),
      matchId: s.matchId || null
    });
  }

  function broadcastQueueStatus(now) {
    const remSec = queue.length > 0 && queueStartedAt > 0
      ? Math.max(0, Math.ceil((queueStartedAt + HA_CONFIG.queueDurationSec * 1000 - now) / 1000))
      : HA_CONFIG.queueDurationSec;

    for (const sid of queue) {
      const s = sessions.get(sid);
      if (!s) continue;
      sendJson(s.ws, {
        type: "queue_status",
        inQueue: true,
        playersFound: queue.length,
        maxPlayers: HA_CONFIG.teamSize * 2,
        remainingSec: remSec
      });
    }
  }

  // ==================== RUNWAY SPAWNER & MATCH CREATION ====================
  function spawnPlaneOnRunway(plane, slotIdx) {
    const rw = HA_CONFIG.runways[plane.team];
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const isBlue = plane.team === "blue";

    // Stagger 5 planes neatly along the start of their team's runway
    const latOffset = ((slotIdx % 2 === 0 ? -1 : 1) * (slotIdx === 0 ? 0 : 12));
    const alongStart = (rw.length * 0.5 - 45) - slotIdx * 24;
    const x = rw.x + latOffset;
    const z = isBlue ? (rw.z + alongStart) : (rw.z - alongStart);
    const groundY = sampleTerrainHeight(x, z);

    plane.x = x;
    plane.y = groundY + 1.85;
    plane.z = z;
    plane.vx = 0;
    plane.vy = 0;
    plane.vz = 0;
    plane.q = quatFromHeading(rw.heading);
    plane.angVel = { p: 0, r: 0, y: 0 };
    plane.throttle = plane.isBot ? 1.0 : 0.25;
    plane.hp = def.maxHp;
    plane.maxHp = def.maxHp;
    plane.ammo = def.ammo;
    plane.maxAmmo = def.ammo;
    plane.alive = true;
    plane.onGround = true;
    plane.landStatus = "runway"; // "air" | "runway" | "forced"
    plane.gearBroken = false;
    plane.stalling = 0;
    plane.stallDropSign = Math.random() < 0.5 ? -1 : 1;
    plane.stoppedForcedTimer = 0;
    plane.lastAttackerId = null;
    plane.lastHitAt = 0;
    plane.nextFireAt = 0;
    plane.respawnAt = 0;
    plane.gunToggle = 0;
    plane.manualRollHoldUntil = 0;
    plane.lastFfWarnAt = 0;
    plane.spawnAt = Date.now();

    if (plane.isBot && plane.aiState) {
      plane.aiState.phase = "takeoff";
      plane.aiState.extendUntil = 0;
    }

    // Reset aim straight down the runway
    const basis = getPlaneBasis(plane.q);
    plane.input = {
      aimX: basis.fwd.x,
      aimY: basis.fwd.y + 0.05,
      aimZ: basis.fwd.z,
      rollInput: 0,
      throttle: plane.throttle,
      firing: false,
      freeLook: false
    };
  }

  function startMatchFromQueue(now) {
    const humanIds = queue.splice(0, HA_CONFIG.teamSize * 2);
    queueStartedAt = queue.length > 0 ? now : 0;
    if (humanIds.length === 0) return;

    const matchId = `m_${nextMatchId++}`;
    const match = {
      id: matchId,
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

    // Match bot eras roughly to human players' aircraft era so WWI planes aren't bullied by heavy WWII bots
    const humanPlanes = humanIds
      .map((id) => sessions.get(id)?.acc?.profile?.selectedPlane)
      .filter(Boolean);
    const hasWW2 = humanPlanes.some((pid) => pid !== "sopwith_camel" && pid !== "fokker_dr1");
    const botPool = hasWW2
      ? ["sopwith_camel", "spitfire_mk1", "bf109_e", "p47_thunderbolt", "il2_sturmovik"]
      : ["sopwith_camel", "fokker_dr1", "sopwith_camel", "fokker_dr1", "spitfire_mk1"];

    let blueCount = 0;
    let redCount = 0;

    // Assign human players evenly across Blue & Red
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
      s.acc.profile.matches = (s.acc.profile.matches || 0) + 1;
      markDirty();
    });

    // Backfill remaining slots to 5v5 with fair bots
    for (const team of ["blue", "red"]) {
      while ((team === "blue" ? blueCount : redCount) < HA_CONFIG.teamSize) {
        const slot = team === "blue" ? blueCount++ : redCount++;
        const botId = `bot_${team}_${slot}_${matchId}`;
        const acId = botPool[(slot + (team === "red" ? 2 : 0)) % botPool.length];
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

    // Notify all human players in the match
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
        tickets: match.tickets,
        durationSec: HA_CONFIG.matchDurationSec
      });
    }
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

  function destroyPlane(match, victim, cause, attackerId, now) {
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
            ks.acc.profile.kills = (ks.acc.profile.kills || 0) + 1;
            ks.acc.profile.credits = (ks.acc.profile.credits || 0) + 65;
            markDirty();
            sendJson(ks.ws, { type: "sfx", k: "kill" });
            sendJson(ks.ws, { type: "toast", text: `Shot down ${victim.name}! (+65 Silver)`, color: "#4ade80" });
          }
        }
      } else {
        // Friendly Fire Teamkill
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
        vs.acc.profile.deaths = (vs.acc.profile.deaths || 0) + 1;
        markDirty();
        sendJson(vs.ws, { type: "sfx", k: "explode" });
      }
    }

    broadcastMatch(match, {
      type: "plane_destroyed",
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      killerName,
      cause,
      x: Math.round(victim.x),
      y: Math.round(victim.y),
      z: Math.round(victim.z),
      tickets: match.tickets
    });
  }

  // ==================== REALISTIC AERODYNAMICS, STALL, INERTIA & LANDING PHYSICS ====================
  function stepPlanePhysics(match, plane, dt, now) {
    if (!plane.alive) {
      if (plane.respawnAt > 0 && now >= plane.respawnAt && match.tickets[plane.team] > 0) {
        spawnPlaneOnRunway(plane, plane.slot);
        notifyPilot(plane, "Cleared for takeoff! Hold W for full throttle.", "#38bdf8");
      }
      return;
    }

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const inp = plane.input || {};
    const basis = getPlaneBasis(plane.q);

    // Smooth engine throttle lag (propeller engines spool up/down realistically)
    const targetThrottle = clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);
    const spoolRate = targetThrottle > plane.throttle ? 0.65 : 0.90;
    plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
    const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
    const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));

    const hpRatio = plane.hp / plane.maxHp;
    const engineMult = hpRatio < 0.35 ? 0.68 : hpRatio < 0.60 ? 0.86 : 1.0;

    // 1. STALL & LOSS-OF-CONTROL EVALUATION
    if (plane.onGround) {
      plane.stalling = 0;
    } else {
      const belowStall = fwdSpeed < def.stallSpeed;
      const highAoAStall = Math.abs(aoa) > 0.50 && speed < def.stallSpeed * 1.48;
      const steepSlowClimb = basis.fwd.y > 0.62 && fwdSpeed < def.stallSpeed * 1.25;

      if (belowStall || highAoAStall || steepSlowClimb) {
        const deficit = Math.max(
          belowStall ? (def.stallSpeed - fwdSpeed) / def.stallSpeed : 0,
          highAoAStall ? 0.45 : 0,
          steepSlowClimb ? 0.40 : 0
        );
        plane.stalling = clamp(plane.stalling + (0.95 + deficit * 1.4) * dt, 0, 1);
      } else {
        const excess = (fwdSpeed - def.stallSpeed) / Math.max(12, def.stallSpeed);
        plane.stalling = clamp(plane.stalling - (1.25 + excess * 1.8) * dt, 0, 1);
      }
    }

    // 2. WAR THUNDER MOUSE-AIM INSTRUCTOR + DELAYED ROLL HOLD + MANUAL A/D ROLL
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

    if (!inp.freeLook) {
      pitchCmd = clamp(localAimY * 2.5, -1, 1);
      yawCmd   = clamp(-localAimX * 1.55, -1, 1);

      if (localAimZ < 0) {
        pitchCmd = localAimY >= -0.15 ? 1.0 : -0.8;
      }

      if (Math.abs(manualRoll) > 0.05) {
        rollCmd = manualRoll;
        plane.manualRollHoldUntil = now + 2400; // Holds bank angle after releasing A/D
      } else if (!plane.onGround) {
        const tx = aimDir.x - basis.fwd.x * localAimZ;
        const ty = aimDir.y - basis.fwd.y * localAimZ;
        const tz = aimDir.z - basis.fwd.z * localAimZ;
        const tMag = Math.hypot(tx, ty, tz);
        const holdingManual = now < (plane.manualRollHoldUntil || 0);

        if (tMag > (holdingManual ? 0.50 : 0.16)) {
          // Smooth turn-assist bank into active mouse turns
          const bankWeight = clamp((tMag - 0.12) * 2.8, 0, 2.4);
          const desUp = normalize3(tx * bankWeight, 1.0 + ty * bankWeight * 0.45, tz * bankWeight);
          const rollErr = Math.atan2(-dot3(desUp, basis.left), dot3(desUp, basis.up));
          rollCmd = clamp(rollErr * 1.15, -0.78, 0.78);
        } else if (!holdingManual) {
          // Very slow, natural wing leveling only when flying straight
          const levelErr = Math.atan2(-basis.left.y, basis.up.y);
          rollCmd = clamp(levelErr * 0.22, -0.20, 0.20);
        } else {
          rollCmd = 0;
        }
      }
    } else if (Math.abs(manualRoll) > 0.05) {
      rollCmd = manualRoll;
      plane.manualRollHoldUntil = now + 2400;
    }

    // 3. ROTATIONAL INERTIA & STALL LOSS OF CONTROL
    const speedRatio = speed / def.stallSpeed;
    const ctrlAuth = plane.onGround
      ? clamp(speed / def.takeoffSpeed, 0.15, 0.85)
      : clamp(Math.pow(speedRatio, 1.35), 0.14, 1.12) * (1 - plane.stalling * 0.70);
    const highSpeedStiff = speed > def.maxSpeed ? clamp(1 - (speed - def.maxSpeed) / (def.diveMaxSpeed * 1.4), 0.55, 1) : 1;

    let targetP = pitchCmd * def.pitchRate * ctrlAuth * highSpeedStiff;
    let targetR = rollCmd  * def.rollRate  * ctrlAuth * highSpeedStiff;
    let targetY = yawCmd   * def.yawRate   * ctrlAuth;

    if (plane.onGround) {
      targetR = clamp(-basis.left.y * 3.5, -1, 1);
      if (speed < def.takeoffSpeed * 0.72) targetP = Math.min(targetP, 0);
      targetY = clamp(-localAimX * 1.25, -0.7, 0.7) * clamp(speed / 12, 0.1, 1.0);
    } else if (plane.stalling > 0.25) {
      const sPow = (plane.stalling - 0.25) / 0.75;
      targetP -= (1.15 + sPow * 0.95);
      targetR += plane.stallDropSign * (0.95 + sPow * 1.4);
      targetY += plane.stallDropSign * 0.45 * sPow;
    }

    const rotResp = clamp(5.8 - (def.mass / 2400), 2.5, 5.4);
    const rotBlend = 1 - Math.exp(-rotResp * dt);
    plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
    plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
    plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

    const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt);
    const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt);
    const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt);
    plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

    const nb = getPlaneBasis(plane.q);

    // 4. FORCES: THRUST, GRAVITY, LIFT, PARASITIC DRAG, INDUCED DRAG & WEIGHT INERTIA
    const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
    const airDensity = Math.max(0.28, 1 - altRatio * 0.62);

    const thrustAcc = (def.maxThrust / def.mass) * plane.throttle * engineMult * (0.45 + 0.55 * airDensity);
    let ax = nb.fwd.x * thrustAcc;
    let ay = nb.fwd.y * thrustAcc - 9.81;
    let az = nb.fwd.z * thrustAcc;

    const stallLiftMult = 1 - plane.stalling * 0.78;
    const cruiseRef = def.stallSpeed * 1.38;
    const rawLift = 9.81 * Math.pow(fwdSpeed / cruiseRef, 2) * def.liftCoeff * airDensity * stallLiftMult;
    const aoaBoost = clamp(1 + aoa * 2.2, 0.35, 1.85);
    const liftAcc = clamp(rawLift * aoaBoost, 0, 34);

    if (!plane.onGround || fwdSpeed > def.takeoffSpeed * 0.85) {
      ax += nb.up.x * liftAcc;
      ay += nb.up.y * liftAcc;
      az += nb.up.z * liftAcc;
    }

    const turnLoad = Math.abs(plane.angVel.p) + Math.abs(plane.angVel.y) * 0.5;
    const dragAcc = (def.dragCoeff * speed * speed * airDensity) + (turnLoad * speed * 0.065);
    if (speed > 0.2) {
      ax -= (plane.vx / speed) * dragAcc;
      ay -= (plane.vy / speed) * dragAcc;
      az -= (plane.vz / speed) * dragAcc;
    }

    plane.vx += ax * dt;
    plane.vy += ay * dt;
    plane.vz += az * dt;

    if (!plane.onGround && speed > 4) {
      const alignRate = def.inertiaLerp * airDensity * (1 - plane.stalling * 0.75);
      const alignBlend = clamp(alignRate * dt, 0, 0.45);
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

    // 5. GROUND CONTACT: NORMAL LANDING vs FORCED LANDING vs CRASH EXPLOSION
    const groundY = sampleTerrainHeight(plane.x, plane.z);
    const bellyY = groundY + 1.85;

    if (plane.y <= bellyY) {
      const sinkRate = -plane.vy;
      const rw = getRunwayAt(plane.x, plane.z, 6, 12);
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

        if (rw && sinkRate <= 7.8 && upright >= 0.80) {
          plane.onGround = true;
          plane.landStatus = "runway";
          plane.y = bellyY;
          plane.vy = 0;
          if (rw.team === plane.team && !plane.isBot) {
            const s = sessions.get(plane.sessionId);
            if (s) {
              s.acc.profile.landings = (s.acc.profile.landings || 0) + 1;
              sendJson(s.ws, { type: "sfx", k: "land_clean" });
              notifyPilot(plane, "Clean Runway Touchdown! Reduce throttle (S) to repair & rearm.", "#4ade80");
            }
          }
        } else {
          plane.onGround = true;
          plane.landStatus = "forced";
          plane.gearBroken = true;
          plane.y = bellyY;
          plane.vy = 0;
          const impactDmg = Math.round(
            Math.max(12, sinkRate * 3.8 + (rw ? 0 : 18) + (1 - upright) * 35)
          );
          plane.hp = Math.max(0, plane.hp - impactDmg);
          if (!plane.isBot) {
            const s = sessions.get(plane.sessionId);
            if (s) sendJson(s.ws, { type: "sfx", k: "land_forced" });
          }
          if (plane.hp <= 0) {
            destroyPlane(match, plane, "Destroyed during forced landing!", null, now);
            return;
          }
          notifyPilot(
            plane,
            `FORCED LANDING! (-${impactDmg} HP) ${rw ? "Slow down on runway to repair." : "Hold S to stop for base recovery!"}`,
            "#f97316"
          );
        }
      } else {
        plane.y = bellyY;
        if (plane.vy < 0) plane.vy = 0;

        const flatHeading = Math.atan2(nb.fwd.x, nb.fwd.z);
        const allowPitch = clamp(nosePitch, -0.04, 0.24);
        const flatQ = quatMultiply(quatFromHeading(flatHeading), quatFromAxisAngle(1, 0, 0, -allowPitch));
        plane.q = quatNormalize(flatQ);

        const braking = plane.throttle < 0.15;
        const friction = plane.gearBroken
          ? 0.42
          : rw
            ? (braking ? 0.22 : 0.035)
            : (braking ? 0.34 : 0.16);
        const damp = Math.exp(-friction * 4.5 * dt);
        plane.vx *= damp;
        plane.vz *= damp;

        if (rw && rw.team === plane.team && finalSpd < 14) {
          const needsFix = plane.hp < plane.maxHp || plane.ammo < plane.maxAmmo || plane.gearBroken;
          if (needsFix) {
            plane.hp = Math.min(plane.maxHp, plane.hp + 28 * dt);
            plane.ammo = Math.min(plane.maxAmmo, plane.ammo + Math.ceil(def.ammo * 0.35 * dt));
            if (plane.hp >= plane.maxHp * 0.99) {
              plane.hp = plane.maxHp;
              plane.ammo = plane.maxAmmo;
              plane.gearBroken = false;
              plane.landStatus = "runway";
              notifyPilot(plane, "Aircraft Repaired & Rearmed! Full throttle (W) for takeoff!", "#4ade80");
            }
          }
        }

        if (!rw && plane.landStatus === "forced" && finalSpd < 4.0) {
          plane.stoppedForcedTimer = (plane.stoppedForcedTimer || 0) + dt;
          if (plane.stoppedForcedTimer >= 4.0) {
            spawnPlaneOnRunway(plane, plane.slot);
            notifyPilot(plane, "Pilot rescued from forced landing! Returned safely to airfield (no ticket lost).", "#38bdf8");
            return;
          }
        } else {
          plane.stoppedForcedTimer = 0;
        }

        if (!plane.gearBroken && fwdSpeed >= def.takeoffSpeed && (pitchCmd > 0.12 || fwdSpeed >= def.takeoffSpeed * 1.18)) {
          plane.onGround = false;
          plane.landStatus = "air";
          plane.vy = Math.max(plane.vy, 3.2);
          plane.y = bellyY + 0.5;
        }
      }
    } else if (plane.onGround && plane.y > bellyY + 1.2) {
      plane.onGround = false;
      plane.landStatus = "air";
    }
  }

  // ==================== SMARTER BUT FAIR BOT AI (TERRAIN, COLLISION & ENERGY AWARE) ====================
  function stepBotAI(match, plane, dt, now) {
    if (!plane.alive || !plane.isBot) return;
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const ai = plane.aiState;
    if (!ai.evadeSign) ai.evadeSign = Math.random() < 0.5 ? -1 : 1;

    const basis = getPlaneBasis(plane.q);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);

    // Lookahead terrain altitude checks (prevents flying into hills & cliffs)
    const groundNow  = sampleTerrainHeight(plane.x, plane.z);
    const groundNear = sampleTerrainHeight(plane.x + basis.fwd.x * 130, plane.z + basis.fwd.z * 130);
    const groundFar  = sampleTerrainHeight(plane.x + basis.fwd.x * 260, plane.z + basis.fwd.z * 260);
    const agl = plane.y - groundNow;
    const aheadClearance = (plane.y + plane.vy * 2.2) - Math.max(groundNear, groundFar);

    let desiredAim = { x: basis.fwd.x, y: basis.fwd.y, z: basis.fwd.z };
    let desiredThrottle = 0.88;
    let wantsFire = false;

    // Scan closest airborne plane for mid-air collision avoidance (allies & enemies)
    let evadeVec = null;
    let nearestOtherDist = 95;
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
            dy / d + 0.35,
            dz / d + basis.left.z * ai.evadeSign * 0.65
          );
        }
      }
    }

    // 1. TAKEOFF SEQUENCE
    if (plane.onGround || (ai.phase === "takeoff" && agl < 115)) {
      ai.phase = "takeoff";
      desiredThrottle = 1.0;
      const rwDirZ = plane.team === "blue" ? -1 : 1;
      const pitchUp = speed >= def.takeoffSpeed * 0.88 ? 0.30 : 0.04;
      desiredAim = normalize3(0, pitchUp, rwDirZ);
      if (!plane.onGround && agl >= 110) ai.phase = "combat";
    }
    // 2. EMERGENCY COLLISION AVOIDANCE
    else if (evadeVec && nearestOtherDist < 58) {
      desiredThrottle = 0.95;
      desiredAim = evadeVec;
    }
    // 3. STALL / LOW-ENERGY RECOVERY
    else if (plane.stalling > 0.18 || speed < def.stallSpeed * 1.22) {
      desiredThrottle = 1.0;
      const safePitch = agl < 130 ? 0.08 : -0.22;
      desiredAim = normalize3(basis.fwd.x, safePitch, basis.fwd.z);
    }
    // 4. TERRAIN LOOKAHEAD & MAP BOUNDARY RETURN
    else if (agl < 105 || aheadClearance < 75 || (agl < 175 && plane.vy < -16)) {
      desiredThrottle = 1.0;
      desiredAim = normalize3(basis.fwd.x, 0.44, basis.fwd.z);
    }
    else if (Math.abs(plane.x) > HA_CONFIG.mapHalfSize - 680 || Math.abs(plane.z) > HA_CONFIG.mapHalfSize - 680) {
      desiredThrottle = 0.88;
      desiredAim = normalize3(-plane.x, (360 - plane.y) * 0.45, -plane.z);
    }
    // 5. BREAK-OFF / EXTEND MANEUVER (resets cleanly after an overshoot instead of spinning in place)
    else if (now < (ai.extendUntil || 0)) {
      desiredThrottle = 1.0;
      const climbBias = plane.y < 380 ? 0.22 : 0.04;
      desiredAim = normalize3(
        basis.fwd.x + basis.left.x * ai.evadeSign * 0.32,
        climbBias,
        basis.fwd.z + basis.left.z * ai.evadeSign * 0.32
      );
    }
    // 6. SMART BUT FAIR DOGFIGHTING & PATROL
    else {
      let target = ai.targetId ? match.planes.get(ai.targetId) : null;
      if (!target || !target.alive || target.team === plane.team || Math.random() < 0.015) {
        let best = null, bestScore = Infinity;
        for (const other of match.planes.values()) {
          if (!other.alive || other.team === plane.team) continue;
          const d = Math.hypot(other.x - plane.x, other.y - plane.y, other.z - plane.z);
          const altPenalty = Math.max(0, other.y - plane.y) * 1.1;
          const score = (other.onGround ? d + 1400 : d) + altPenalty;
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

        // If target passed behind/beside at close range, extend away cleanly to re-engage
        if (dist < 135 && rawAlign < 0.30) {
          ai.extendUntil = now + 2600;
          ai.evadeSign = Math.random() < 0.5 ? -1 : 1;
        }

        // Human-like imperfect lead & gentle wobble (fair opponent, not an aimbot ace)
        const leadT = clamp((dist / def.muzzleSpeed) * 0.78, 0, 1.05);
        const tSec = now * 0.001 + ai.wobbleSeed;
        const wobbleAmp = 8.0 + Math.min(16, dist * 0.022);
        const aimTx = target.x + target.vx * leadT + Math.sin(tSec * 1.4) * wobbleAmp;
        const aimTy = Math.max(
          sampleTerrainHeight(target.x, target.z) + 75,
          target.y + target.vy * leadT + Math.cos(tSec * 1.1) * (wobbleAmp * 0.55)
        );
        const aimTz = target.z + target.vz * leadT + Math.sin(tSec * 1.7 + 1.5) * wobbleAmp;

        desiredAim = normalize3(aimTx - plane.x, aimTy - plane.y, aimTz - plane.z);

        // Cap climb angle when slow so bots don't stall chasing high targets
        if (desiredAim.y > 0.32 && speed < def.maxSpeed * 0.74) {
          desiredAim = normalize3(desiredAim.x, 0.28, desiredAim.z);
        }

        // Blend soft collision separation when passing within 58m..95m of another plane
        if (evadeVec) {
          desiredAim = normalize3(
            desiredAim.x * 0.55 + evadeVec.x * 0.45,
            desiredAim.y * 0.55 + evadeVec.y * 0.45,
            desiredAim.z * 0.55 + evadeVec.z * 0.45
          );
        }

        desiredThrottle = dist < 170 ? 0.66 : dist < 380 ? 0.86 : 1.0;

        // STRICT RULE: Bots only fire when nose points at target AND no ally is in the line of fire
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
        desiredAim = normalize3(px - plane.x, (380 - plane.y) * 0.55, pz - plane.z);
        desiredThrottle = 0.80;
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

  // ==================== WEAPON FIRING (STRICTLY ALONG AIRCRAFT NOSE / GUNS!) ====================
  function tryFireGuns(match, plane, now) {
    if (!plane.alive || !plane.input?.firing || plane.ammo <= 0 || plane.onGround) return;
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const cdMs = 1000 / Math.max(1, def.fireRate);
    if (now < (plane.nextFireAt || 0)) return;

    plane.nextFireAt = now + cdMs;
    plane.ammo = Math.max(0, plane.ammo - 1);

    // Bullet direction comes EXCLUSIVELY from plane.q (where the guns point — NEVER the camera!)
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

  // ==================== AUTHORITATIVE BALLISTICS (FRIENDLY FIRE ENABLED) ====================
  function distPointToSegmentSq(px, py, pz, ax, ay, az, bx, by, bz) {
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    const t = lenSq > 1e-6 ? clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0;
    const cx = ax + abx * t - px;
    const cy = ay + aby * t - py;
    const cz = az + abz * t - pz;
    return cx * cx + cy * cy + cz * cz;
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

      // Friendly Fire ENABLED: hits both enemies AND teammates!
      let hitVictim = null;
      for (const p of match.planes.values()) {
        if (!p.alive || p.id === b.ownerId) continue;
        const dSq = distPointToSegmentSq(p.x, p.y, p.z, ox, oy, oz, b.x, b.y, b.z);
        if (dSq <= hitRadiusSq) {
          hitVictim = p;
          break;
        }
      }

      if (hitVictim) {
        match.bullets.splice(i, 1);
        const isFriendly = hitVictim.team === b.team;
        hitVictim.hp = Math.max(0, hitVictim.hp - b.damage);
        if (!isFriendly) {
          hitVictim.lastAttackerId = b.ownerId;
          hitVictim.lastHitAt = now;
        }

        const attacker = match.planes.get(b.ownerId);
        if (attacker && !attacker.isBot) {
          const as = sessions.get(attacker.sessionId);
          if (as) {
            sendJson(as.ws, { type: "hit_confirm", dmg: b.damage, victimId: hitVictim.id });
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
          x: Math.round(b.x),
          y: Math.round(b.y),
          z: Math.round(b.z)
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

  // ==================== PLANE-TO-PLANE COLLISIONS (FRIENDLY & ENEMY) ====================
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

        // Brief spawn protection only while both aircraft are parked on runway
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

        // Separate overlapping airframes physically
        const push = (minDist - dist) * 0.5 + 0.4;
        a.x += nx * push; a.y += ny * push; a.z += nz * push;
        b.x -= nx * push; b.y -= ny * push; b.z -= nz * push;

        // Relative impact velocity & elastic bounce + spin jolt
        const rvx = a.vx - b.vx;
        const rvy = a.vy - b.vy;
        const rvz = a.vz - b.vz;
        const relSpeed = Math.hypot(rvx, rvy, rvz);

        const totalMass = defA.mass + defB.mass;
        const impA = (defB.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        const impB = (defA.mass / totalMass) * Math.max(8, relSpeed * 0.55);
        a.vx += nx * impA; a.vy += ny * impA; a.vz += nz * impA;
        b.vx -= nx * impB; b.vy -= ny * impB; b.vz -= nz * impB;

        a.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);
        b.angVel.r += (Math.random() < 0.5 ? -1 : 1) * clamp(relSpeed * 0.045, 0.6, 2.8);

        // Impact damage scaled by relative speed & aircraft weight ratio
        const baseDmg = relSpeed >= 38 ? (150 + relSpeed * 2.8) : (22 + relSpeed * 2.5);
        const dmgA = Math.round(baseDmg * clamp(defB.mass / defA.mass, 0.55, 1.85));
        const dmgB = Math.round(baseDmg * clamp(defA.mass / defB.mass, 0.55, 1.85));

        a.hp = Math.max(0, a.hp - dmgA);
        b.hp = Math.max(0, b.hp - dmgB);

        match.events.push({
          k: "hit",
          x: Math.round((a.x + b.x) * 0.5),
          y: Math.round((a.y + b.y) * 0.5),
          z: Math.round((a.z + b.z) * 0.5)
        });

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
      const reward = won ? 140 : draw ? 90 : 65;
      s.acc.profile.credits = (s.acc.profile.credits || 0) + reward;
      if (won) s.acc.profile.wins = (s.acc.profile.wins || 0) + 1;
      s.matchId = null;
      markDirty();

      sendJson(s.ws, {
        type: "match_end",
        winner: winnerTeam,
        reason,
        reward,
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
        ammo: p.ammo,
        mammo: p.maxAmmo,
        alive: p.alive ? 1 : 0,
        onG: p.onGround ? 1 : 0,
        ls: p.landStatus,
        stl: Math.round(p.stalling * 100) / 100,
        gb: p.gearBroken ? 1 : 0,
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

  // ==================== MAIN 30 HZ PHYSICS & MATCHMAKING TICK ====================
  let lastTickAt = Date.now();
  setInterval(() => {
    try {
      const now = Date.now();
      const dt = Math.min(0.06, Math.max(0.015, (now - lastTickAt) / 1000));
      lastTickAt = now;
      tickCount++;

      // 1. Clean disconnected players from queue & check 2-minute launch timer
      for (let i = queue.length - 1; i >= 0; i--) {
        if (!sessions.has(queue[i])) queue.splice(i, 1);
      }
      if (queue.length === 0) {
        queueStartedAt = 0;
      } else {
        if (!queueStartedAt) queueStartedAt = now;
        const fullLobby = queue.length >= HA_CONFIG.teamSize * 2;
        const timerExpired = (now - queueStartedAt) >= HA_CONFIG.queueDurationSec * 1000;
        if (fullLobby || timerExpired) {
          startMatchFromQueue(now);
        } else if (tickCount % TICK_RATE === 0) {
          broadcastQueueStatus(now);
        }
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
    const idx = queue.indexOf(sid);
    if (idx !== -1) queue.splice(idx, 1);
    if (queue.length === 0) queueStartedAt = 0;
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
        // --- AUTH ---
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

        // --- HANGAR: SELECT OR BUY AIRCRAFT ---
        if (msg.type === "select_plane") {
          const acId = String(msg.aircraftId || "");
          if (!AIRCRAFT[acId] || !prof.unlocked.includes(acId)) return;
          if (s.matchId) return;
          prof.selectedPlane = acId;
          markDirty();
          sendProfileSync(s);
          return;
        }

        if (msg.type === "buy_plane") {
          const acId = String(msg.aircraftId || "");
          const def = AIRCRAFT[acId];
          if (!def || prof.unlocked.includes(acId) || s.matchId) return;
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

        // --- MATCHMAKING QUEUE (2-MIN TIMER + 5V5 BOT BACKFILL) ---
        if (msg.type === "queue_join") {
          if (s.matchId || queue.includes(s.id)) return;
          if (queue.length === 0) queueStartedAt = now;
          queue.push(s.id);
          sendProfileSync(s);
          broadcastQueueStatus(now);
          return;
        }

        if (msg.type === "queue_leave") {
          removeFromQueue(s.id);
          sendJson(ws, {
            type: "queue_status",
            inQueue: false,
            playersFound: queue.length,
            maxPlayers: HA_CONFIG.teamSize * 2,
            remainingSec: HA_CONFIG.queueDurationSec
          });
          sendProfileSync(s);
          return;
        }

        // --- IN-FLIGHT CONTROLS (MOUSE AIM + A/D ROLL + W/S THROTTLE + FIRE) ---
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
        sessions.delete(ws._haId);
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
