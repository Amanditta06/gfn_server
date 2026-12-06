// =========================================================================
// ha/gameServer.js — HEAVY AIR Authoritative Flight Combat Server (ESM)
// Isolated Routes (/ha, /ha/ws) • PostgreSQL • 2-Min Queue + Fair 5v5 Bots
// Realistic Quaternion Flight Physics • Stall & Wing-Drop • Inertia/Weight
// War Thunder Mouse-Aim + Roll Assist • Landing vs Forced Landing vs Crash
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  HA_CONFIG,
  AIRCRAFT,
  AIRCRAFT_LIST,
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
      events: []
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

    if (killer && killer.team !== victim.team) {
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

    // Smooth engine throttle lag (propeller engines don't jump 0->100% instantly!)
    const targetThrottle = clamp(Number.isFinite(inp.throttle) ? inp.throttle : plane.throttle, 0, 1);
    const spoolRate = targetThrottle > plane.throttle ? 0.65 : 0.90;
    plane.throttle += clamp(targetThrottle - plane.throttle, -spoolRate * dt, spoolRate * dt);

    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const fwdSpeed = Math.max(0, dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.fwd));
    const vertLocalVel = dot3({ x: plane.vx, y: plane.vy, z: plane.vz }, basis.up);
    const aoa = Math.atan2(-vertLocalVel, Math.max(3, fwdSpeed));

    // Engine health drops when heavily damaged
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
        // Recover smoothly as airspeed builds back above stall speed
        const excess = (fwdSpeed - def.stallSpeed) / Math.max(12, def.stallSpeed);
        plane.stalling = clamp(plane.stalling - (1.25 + excess * 1.8) * dt, 0, 1);
      }
    }

    // 2. WAR THUNDER MOUSE-AIM INSTRUCTOR + ROLL ASSIST + MANUAL A/D ROLL
    const aimDir = normalize3(
      Number.isFinite(inp.aimX) ? inp.aimX : basis.fwd.x,
      Number.isFinite(inp.aimY) ? inp.aimY : basis.fwd.y,
      Number.isFinite(inp.aimZ) ? inp.aimZ : basis.fwd.z
    );

    const localAimX = dot3(aimDir, basis.left); // + = target is LEFT
    const localAimY = dot3(aimDir, basis.up);   // + = target is ABOVE nose
    const localAimZ = dot3(aimDir, basis.fwd);  // + = target is AHEAD

    const manualRoll = clamp(Number.isFinite(inp.rollInput) ? inp.rollInput : 0, -1, 1);

    let pitchCmd = 0; // + = Nose UP (negative rot around local +X)
    let yawCmd   = 0; // + = Yaw RIGHT (negative rot around local +Y)
    let rollCmd  = 0; // + = Roll RIGHT (positive rot around local +Z)

    if (!inp.freeLook) {
      // Pitch & Yaw smoothly steer nose toward aimDir
      pitchCmd = clamp(localAimY * 2.5, -1, 1);
      yawCmd   = clamp(-localAimX * 1.55, -1, 1);

      // If target is behind us, pull elevator hard to come around
      if (localAimZ < 0) {
        pitchCmd = localAimY >= -0.15 ? 1.0 : -0.8;
      }

      // Mouse-aim ROLL ASSIST (War Thunder style): banks into turns automatically,
      // and levels wings gently when flying straight — overridden cleanly by manual A/D!
      if (Math.abs(manualRoll) > 0.05) {
        rollCmd = manualRoll;
      } else if (!plane.onGround) {
        // Lateral turn vector perpendicular to plane nose
        const tx = aimDir.x - basis.fwd.x * localAimZ;
        const ty = aimDir.y - basis.fwd.y * localAimZ;
        const tz = aimDir.z - basis.fwd.z * localAimZ;
        const tMag = Math.hypot(tx, ty, tz);

        // Blend world UP with turn pull so wings roll into the turn (max natural bank ~72°)
        const bankWeight = clamp(tMag * 3.1, 0, 2.6);
        const desUp = normalize3(tx * bankWeight, 1.0 + ty * bankWeight * 0.45, tz * bankWeight);
        const rollErr = Math.atan2(-dot3(desUp, basis.left), dot3(desUp, basis.up));
        rollCmd = clamp(rollErr * 1.65, -0.92, 0.92);
      }
    } else if (Math.abs(manualRoll) > 0.05) {
      rollCmd = manualRoll;
    }

    // 3. ROTATIONAL INERTIA & STALL LOSS OF CONTROL
    const speedRatio = speed / def.stallSpeed;
    // Control surfaces lose authority near/below stall speed, and stiffen slightly at extreme dive speeds
    const ctrlAuth = plane.onGround
      ? clamp(speed / def.takeoffSpeed, 0.15, 0.85)
      : clamp(Math.pow(speedRatio, 1.35), 0.14, 1.12) * (1 - plane.stalling * 0.70);
    const highSpeedStiff = speed > def.maxSpeed ? clamp(1 - (speed - def.maxSpeed) / (def.diveMaxSpeed * 1.4), 0.55, 1) : 1;

    let targetP = pitchCmd * def.pitchRate * ctrlAuth * highSpeedStiff;
    let targetR = rollCmd  * def.rollRate  * ctrlAuth * highSpeedStiff;
    let targetY = yawCmd   * def.yawRate   * ctrlAuth;

    if (plane.onGround) {
      // On runway: steer nose smoothly with rudder, keep wings level, lift nose once above ~70% takeoff speed
      targetR = clamp(-basis.left.y * 3.5, -1, 1);
      if (speed < def.takeoffSpeed * 0.72) targetP = Math.min(targetP, 0);
      targetY = clamp(-localAimX * 1.25, -0.7, 0.7) * clamp(speed / 12, 0.1, 1.0);
    } else if (plane.stalling > 0.25) {
      // REALISTIC STALL PHYSICS: nose drops heavily downward & one wing drops unpredictably!
      const sPow = (plane.stalling - 0.25) / 0.75;
      targetP -= (1.15 + sPow * 0.95);                    // Heavy nose-down pitch
      targetR += plane.stallDropSign * (0.95 + sPow * 1.4); // Asymmetric wing drop
      targetY += plane.stallDropSign * 0.45 * sPow;       // Spin tendency
    }

    // Heavy aircraft have heavier rotational inertia (slower angular acceleration)
    const rotResp = clamp(5.8 - (def.mass / 2400), 2.5, 5.4);
    const rotBlend = 1 - Math.exp(-rotResp * dt);
    plane.angVel.p += (targetP - plane.angVel.p) * rotBlend;
    plane.angVel.r += (targetR - plane.angVel.r) * rotBlend;
    plane.angVel.y += (targetY - plane.angVel.y) * rotBlend;

    // Apply incremental local rotations to quaternion (note right-handed axis signs!)
    const dqPitch = quatFromAxisAngle(1, 0, 0, -plane.angVel.p * dt); // +p = Nose UP
    const dqYaw   = quatFromAxisAngle(0, 1, 0, -plane.angVel.y * dt); // +y = Yaw RIGHT
    const dqRoll  = quatFromAxisAngle(0, 0, 1,  plane.angVel.r * dt); // +r = Roll RIGHT
    plane.q = quatNormalize(quatMultiply(plane.q, quatMultiply(dqYaw, quatMultiply(dqPitch, dqRoll))));

    const nb = getPlaneBasis(plane.q);

    // 4. FORCES: THRUST, GRAVITY, LIFT, PARASITIC DRAG, INDUCED DRAG & WEIGHT INERTIA
    const altRatio = clamp(plane.y / HA_CONFIG.maxCeiling, 0, 1.2);
    const airDensity = Math.max(0.28, 1 - altRatio * 0.62);

    // Engine thrust (reduced near ceiling & if engine damaged)
    const thrustAcc = (def.maxThrust / def.mass) * plane.throttle * engineMult * (0.45 + 0.55 * airDensity);
    let ax = nb.fwd.x * thrustAcc;
    let ay = nb.fwd.y * thrustAcc - 9.81; // Gravity!
    let az = nb.fwd.z * thrustAcc;

    // Aerodynamic Lift (balances gravity smoothly above stall speed, collapses during stall!)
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

    // Parasitic drag + Induced drag from sharp maneuvering (pulling G bleeds energy!)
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

    // Velocity-to-Nose alignment governed by Aircraft Weight/Inertia!
    // Heavy planes drift/slide longer in turns; light biplanes track tightly.
    if (!plane.onGround && speed > 4) {
      const alignRate = def.inertiaLerp * airDensity * (1 - plane.stalling * 0.75);
      const alignBlend = clamp(alignRate * dt, 0, 0.45);
      const curSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
      plane.vx += (nb.fwd.x * curSpd - plane.vx) * alignBlend;
      plane.vy += (nb.fwd.y * curSpd - plane.vy) * alignBlend;
      plane.vz += (nb.fwd.z * curSpd - plane.vz) * alignBlend;
    }

    // Terminal dive speed cap (structural air resistance)
    const finalSpd = Math.hypot(plane.vx, plane.vy, plane.vz);
    if (finalSpd > def.diveMaxSpeed) {
      const s = def.diveMaxSpeed / finalSpd;
      plane.vx *= s; plane.vy *= s; plane.vz *= s;
    }

    // Integrate world position
    plane.x += plane.vx * dt;
    plane.y += plane.vy * dt;
    plane.z += plane.vz * dt;

    // Soft airspace boundary turnback
    const lim = HA_CONFIG.mapHalfSize - 120;
    if (Math.abs(plane.x) > lim) { plane.x = clamp(plane.x, -lim, lim); plane.vx *= -0.4; }
    if (Math.abs(plane.z) > lim) { plane.z = clamp(plane.z, -lim, lim); plane.vz *= -0.4; }
    if (plane.y > HA_CONFIG.maxCeiling) {
      plane.y = HA_CONFIG.maxCeiling;
      if (plane.vy > 0) plane.vy *= 0.3;
    }

    // 5. GROUND CONTACT: DISTINGUISH NORMAL LANDING vs FORCED LANDING vs CRASH EXPLOSION!
    const groundY = sampleTerrainHeight(plane.x, plane.z);
    const bellyY = groundY + 1.85;

    if (plane.y <= bellyY) {
      const sinkRate = -plane.vy; // m/s downward impact speed
      const rw = getRunwayAt(plane.x, plane.z, 6, 12);
      const upright = nb.up.y;    // 1.0 = wings perfectly level upright
      const nosePitch = nb.fwd.y; // -1 = straight down, 0 = level, +1 = straight up

      if (!plane.onGround) {
        // FIRST TOUCHDOWN IMPACT EVALUATION
        // Armored planes (IL-2, P-47) tolerate slightly harsher forced landings than wooden biplanes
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

        // Clean Normal Landing on Runway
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
          // FORCED / BELLY LANDING (Survivable rough touchdown!)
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
        // ALREADY ROLLING ON GROUND (Takeoff roll, Braking, or Forced-Landing Skid)
        plane.y = bellyY;
        if (plane.vy < 0) plane.vy = 0;

        // Keep horizontal heading while gently flattening roll & excessive negative pitch
        const flatHeading = Math.atan2(nb.fwd.x, nb.fwd.z);
        const allowPitch = clamp(nosePitch, -0.04, 0.24);
        const flatQ = quatMultiply(quatFromHeading(flatHeading), quatFromAxisAngle(1, 0, 0, -allowPitch));
        plane.q = quatNormalize(flatQ);

        // Ground rolling / skidding friction
        const braking = plane.throttle < 0.15;
        const friction = plane.gearBroken
          ? 0.42 // Belly skid stops quickly
          : rw
            ? (braking ? 0.22 : 0.035)
            : (braking ? 0.34 : 0.16);
        const damp = Math.exp(-friction * 4.5 * dt);
        plane.vx *= damp;
        plane.vz *= damp;

        // Friendly Runway Auto-Repair & Rearm when slowed down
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

        // Off-runway Forced Landing Recovery once plane skids to a full stop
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

        // Liftoff check!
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
  // ==================== FAIR BOT AI (NO AIMBOT • FIRES ONLY WHERE NOSE POINTS) ====================
  function stepBotAI(match, plane, dt, now) {
    if (!plane.alive || !plane.isBot) return;
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const ai = plane.aiState;
    const basis = getPlaneBasis(plane.q);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const groundY = sampleTerrainHeight(plane.x, plane.z);
    const agl = plane.y - groundY;

    // Default safe values
    let desiredAim = { x: basis.fwd.x, y: basis.fwd.y, z: basis.fwd.z };
    let desiredThrottle = 0.88;
    let wantsFire = false;

    // 1. TAKEOFF SEQUENCE FROM RUNWAY
    if (plane.onGround || (ai.phase === "takeoff" && agl < 110)) {
      ai.phase = "takeoff";
      desiredThrottle = 1.0;
      const rwDirZ = plane.team === "blue" ? -1 : 1;
      const pitchUp = speed >= def.takeoffSpeed * 0.88 ? 0.34 : 0.04;
      desiredAim = normalize3(0, pitchUp, rwDirZ);
      if (!plane.onGround && agl >= 105) ai.phase = "combat";
    }
    // 2. STALL RECOVERY (Drop nose & full throttle to regain airspeed!)
    else if (plane.stalling > 0.22 || speed < def.stallSpeed * 1.15) {
      desiredThrottle = 1.0;
      desiredAim = normalize3(basis.fwd.x, -0.45, basis.fwd.z);
    }
    // 3. TERRAIN AVOIDANCE & MAP BOUNDARY RETURN
    else if (agl < 95 || (agl < 170 && plane.vy < -18)) {
      desiredThrottle = 0.95;
      desiredAim = normalize3(basis.fwd.x, 0.42, basis.fwd.z);
    }
    else if (Math.abs(plane.x) > HA_CONFIG.mapHalfSize - 650 || Math.abs(plane.z) > HA_CONFIG.mapHalfSize - 650) {
      desiredThrottle = 0.85;
      desiredAim = normalize3(-plane.x, (320 - plane.y) * 0.4, -plane.z);
    }
    // 4. FAIR DOGFIGHTING & PATROL
    else {
      // Pick closest living airborne enemy (refresh periodically so bots don't insta-snap)
      let target = ai.targetId ? match.planes.get(ai.targetId) : null;
      if (!target || !target.alive || target.team === plane.team || Math.random() < 0.015) {
        let best = null, bestScore = Infinity;
        for (const other of match.planes.values()) {
          if (!other.alive || other.team === plane.team) continue;
          const d = Math.hypot(other.x - plane.x, other.y - plane.y, other.z - plane.z);
          // Avoid camping enemies sitting helplessly on their runway
          const score = other.onGround ? d + 1400 : d;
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

        // Deliberately imperfect human-like lead & wobble so bots are fair, not laser aimbots!
        const leadT = clamp((dist / def.muzzleSpeed) * 0.72, 0, 1.0);
        const tSec = now * 0.001 + ai.wobbleSeed;
        const wobbleAmp = 9.0 + Math.min(18, dist * 0.025);
        const aimTx = target.x + target.vx * leadT + Math.sin(tSec * 1.4) * wobbleAmp;
        const aimTy = target.y + target.vy * leadT + Math.cos(tSec * 1.1) * (wobbleAmp * 0.6);
        const aimTz = target.z + target.vz * leadT + Math.sin(tSec * 1.7 + 1.5) * wobbleAmp;

        desiredAim = normalize3(aimTx - plane.x, aimTy - plane.y, aimTz - plane.z);

        // Throttle management: ease off slightly when very close behind target
        desiredThrottle = dist < 160 ? 0.62 : dist < 350 ? 0.82 : 0.96;

        // STRICT RULE: Bots ONLY pull the trigger when their ACTUAL AIRCRAFT NOSE (guns) points near target!
        const toTarget = normalize3(aimTx - plane.x, aimTy - plane.y, aimTz - plane.z);
        const noseAlign = dot3(basis.fwd, toTarget);

        if (dist < 480 && dist > 35 && noseAlign > 0.968 && !target.onGround && plane.ammo > 0) {
          if (now >= ai.pauseUntil) {
            if (ai.burstUntil < now) {
              // Start a realistic short burst (0.45s - 0.95s) followed by a cooldown pause
              ai.burstUntil = now + 450 + Math.random() * 500;
              ai.pauseUntil = ai.burstUntil + 650 + Math.random() * 900;
            }
            if (now <= ai.burstUntil) wantsFire = true;
          }
        }
      } else {
        // Gentle patrol circle over center valley
        ai.patrolAngle += dt * 0.12;
        const px = Math.cos(ai.patrolAngle) * 700;
        const pz = Math.sin(ai.patrolAngle) * 700;
        desiredAim = normalize3(px - plane.x, (340 - plane.y) * 0.6, pz - plane.z);
        desiredThrottle = 0.76;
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

    // Bullet direction comes EXCLUSIVELY from plane.q (where the fuselage/guns point — NEVER the camera!)
    const basis = getPlaneBasis(plane.q);
    const offsets = def.gunOffsets || [[0, 0.2, 2.0]];
    const off = offsets[(plane.gunToggle++) % offsets.length];
    const worldOff = quatRotateVec(plane.q, off[0], off[1], off[2]);

    const sx = plane.x + worldOff.x;
    const sy = plane.y + worldOff.y;
    const sz = plane.z + worldOff.z;

    // Slight realistic ballistic spread (slightly wider for bots to keep them fair)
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

    // Queue compact tracer event for 10 Hz broadcast (client animates smoothly at 60 FPS!)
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

  // ==================== AUTHORITATIVE BALLISTICS & HIT DETECTION ====================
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
    const hitRadiusSq = 5.4 * 5.4; // Generous enough for crisp 30 Hz dogfighting

    for (let i = match.bullets.length - 1; i >= 0; i--) {
      const b = match.bullets[i];
      if (now - b.bornAt >= b.maxLifeMs) {
        match.bullets.splice(i, 1);
        continue;
      }

      const ox = b.x, oy = b.y, oz = b.z;
      b.vy -= 9.81 * dt; // Gravity bullet drop
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      // Ground impact
      if (b.y <= sampleTerrainHeight(b.x, b.z)) {
        match.bullets.splice(i, 1);
        continue;
      }

      // Plane hit check (swept segment against enemy aircraft)
      let hitVictim = null;
      for (const p of match.planes.values()) {
        if (!p.alive || p.team === b.team || p.id === b.ownerId) continue;
        const dSq = distPointToSegmentSq(p.x, p.y, p.z, ox, oy, oz, b.x, b.y, b.z);
        if (dSq <= hitRadiusSq) {
          hitVictim = p;
          break;
        }
      }

      if (hitVictim) {
        match.bullets.splice(i, 1);
        hitVictim.hp = Math.max(0, hitVictim.hp - b.damage);
        hitVictim.lastAttackerId = b.ownerId;
        hitVictim.lastHitAt = now;

        const attacker = match.planes.get(b.ownerId);
        if (attacker && !attacker.isBot) {
          const as = sessions.get(attacker.sessionId);
          if (as) sendJson(as.ws, { type: "hit_confirm", dmg: b.damage, victimId: hitVictim.id });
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
          destroyPlane(match, hitVictim, "Shot down in aerial combat!", b.ownerId, now);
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
        stepBullets(match, dt, now);

        // End conditions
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

    // Convert abandoned aircraft smoothly into a fair bot so teams stay 5v5!
    plane.isBot = true;
    plane.sessionId = null;
    plane.name = `${plane.name} [BOT]`;
    plane.aiState = {
      targetId: null,
      phase: plane.onGround ? "takeoff" : "combat",
      burstUntil: 0,
      pauseUntil: 0,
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
          sendJson(ws, { type: "queue_status", inQueue: false, playersFound: queue.length, maxPlayers: HA_CONFIG.teamSize * 2, remainingSec: HA_CONFIG.queueDurationSec });
          sendProfileSync(s);
          return;
        }

        // --- IN-FLIGHT CONTROLS (MOUSE AIM DIRECTION + A/D ROLL + W/S THROTTLE + FIRE) ---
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
