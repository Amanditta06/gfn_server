// =========================================================================
// ha/gameServer.js — HEAVY AIR Authoritative Flight Combat Server (ESM)
// Zero-Lag 15Hz Compact Array Protocol • Server Clock (st) + ackElapsedMs
// Smarter Ballistic-Lead Burst Bot AI • 10 Historical WWII Maps
// Instant Water Destruction • Localized Fire • G-Force • Part Damage • Gear (G)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  HA_CONFIG,
  AIRCRAFT,
  MAPS,
  MAP_LIST,
  getMapDef,
  getAircraftForTierBand,
  sampleTerrainHeight,
  sampleSurfaceHeight,
  stepFlightKinematics,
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
const BROADCAST_EVERY_TICKS = 2; // 15 Hz compact numeric snapshot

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

const PART_LABELS = {
  wingL: "Left Wing Fuel Tank",
  wingR: "Right Wing Fuel Tank",
  tail: "Tail Section",
  engine: "Engine"
};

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

function getFireBitmask(fires) {
  if (!fires) return 0;
  return (
    (fires.wingL > 0 ? 1 : 0) |
    (fires.wingR > 0 ? 2 : 0) |
    (fires.tail  > 0 ? 4 : 0) |
    (fires.engine > 0 ? 8 : 0)
  );
}

function getAircraftFireProfile(def) {
  const id = def.id;
  if (id === "a6m2_zero") return { igniteMult: 1.55, selfSeal: 0.15, explodeMult: 1.35 };
  if (def.shape === "biplane" || def.shape === "triplane") return { igniteMult: 1.40, selfSeal: 0.20, explodeMult: 1.10 };
  if (id === "il2_sturmovik" || id === "p47_thunderbolt") return { igniteMult: 0.62, selfSeal: 1.45, explodeMult: 0.65 };
  if (def.tier >= 4) return { igniteMult: 0.82, selfSeal: 1.22, explodeMult: 0.85 };
  return { igniteMult: 1.0, selfSeal: 1.0, explodeMult: 1.0 };
}

export function attachHeavyAir(app, server, db = null) {
  const accounts = new Map();
  const sessions = new Map();
  const matches = new Map();

  // Tier-balanced PvP Queue: [{ sid, tier, mapId, joinedAt }]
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

  // ==================== ISOLATED HTTP ROUTES (/ha) & LOW-LATENCY WS (/ha/ws) ====================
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

  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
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

  // ==================== RUNWAY SPAWNER & MULTI-MAP MATCH CREATION ====================
  function resolveMapId(requested) {
    if (requested && MAPS[requested]) return requested;
    return MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)].id;
  }

  function spawnPlaneOnRunway(plane, slotIdx, mapId = "kursk_fields") {
    const rw = HA_CONFIG.runways[plane.team];
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const isBlue = plane.team === "blue";

    const latOffset = ((slotIdx % 2 === 0 ? -1 : 1) * (slotIdx === 0 ? 0 : 12));
    const alongStart = (rw.length * 0.5 - 45) - slotIdx * 24;
    const x = rw.x + latOffset;
    const z = isBlue ? (rw.z + alongStart) : (rw.z - alongStart);
    const groundY = sampleTerrainHeight(x, z, mapId);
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
    plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    plane.ammo = def.ammo;
    plane.maxAmmo = def.ammo;
    plane.alive = true;
    plane.onGround = true;
    plane.landStatus = "runway";
    plane.gearBroken = false;
    plane.gearRetractable = !(def.shape === "biplane" || def.shape === "triplane");
    plane.gearDown = true;
    plane.stalling = 0;
    plane.stallDropSign = Math.random() < 0.5 ? -1 : 1;
    plane.manualRollBlend = 0;

    plane.gForce = 1.0;
    plane.gBlack = 0;
    plane.gRed = 0;
    plane.glocTimer = 0;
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
    plane.lastInputSeq = 0;
    plane.ackSeq = 0;
    plane.ackElapsedMs = 0;
    plane.spawnAt = Date.now();

    if (plane.isBot && plane.aiState) {
      plane.aiState.phase = "takeoff";
      plane.aiState.extendUntil = 0;
      plane.aiState.burstUntil = 0;
      plane.aiState.pauseUntil = 0;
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

  function createMatch(humanIds, anchorTier, isBotMode, now, preferredMapId = "random") {
    if (humanIds.length === 0) return;

    const matchId = `m_${nextMatchId++}`;
    const mapId = resolveMapId(preferredMapId);
    const mapDef = getMapDef(mapId);
    const tierMin = Math.max(1, anchorTier - 1);
    const tierMax = Math.min(4, anchorTier + 1);
    const match = {
      id: matchId,
      mapId,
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
    let netIdxCounter = 0;

    humanIds.forEach((sid, idx) => {
      const s = sessions.get(sid);
      if (!s) return;
      const team = idx % 2 === 0 ? "blue" : "red";
      const slot = team === "blue" ? blueCount++ : redCount++;
      const acId = AIRCRAFT[s.acc.profile.selectedPlane] ? s.acc.profile.selectedPlane : "sopwith_camel";

      const plane = {
        id: sid,
        netIdx: netIdxCounter++,
        sessionId: sid,
        name: s.acc.name,
        isBot: false,
        team,
        slot,
        aircraftId: acId,
        kills: 0,
        deaths: 0
      };
      spawnPlaneOnRunway(plane, slot, mapId);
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
          netIdx: netIdxCounter++,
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
        spawnPlaneOnRunway(plane, slot, mapId);
        match.planes.set(plane.id, plane);
      }
    }

    matches.set(matchId, match);

    const roster = Array.from(match.planes.values()).map((p) => ({
      idx: p.netIdx,
      id: p.id,
      name: p.name,
      team: p.team,
      ac: p.aircraftId,
      bot: p.isBot ? 1 : 0,
      mhp: p.maxHp,
      mammo: p.maxAmmo,
      gr: p.gearRetractable ? 1 : 0
    }));

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (!s) continue;
      sendJson(s.ws, {
        type: "match_start",
        matchId,
        mapId,
        mapName: mapDef.name,
        myId: p.id,
        myIdx: p.netIdx,
        team: p.team,
        aircraftId: p.aircraftId,
        isBotMode: match.isBotMode,
        tierMin: match.tierMin,
        tierMax: match.tierMax,
        tickets: match.tickets,
        durationSec: HA_CONFIG.matchDurationSec,
        roster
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

    createMatch(compatible.map((e) => e.sid), anchor.tier, false, now, anchor.mapId || "random");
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

  // ==================== WAR THUNDER LOCALIZED PART DAMAGE & FIRE IGNITION ====================
  function ignitePart(plane, partKey, fromSpread = false) {
    if (!plane.fires) plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
    if (plane.fires[partKey] > 0) return false;
    plane.fires[partKey] = 0.05;
    if (!plane.isBot) {
      const label = PART_LABELS[partKey] || partKey;
      const tip = partKey === "engine"
        ? "Cut throttle (S) & dive to extinguish!"
        : partKey === "tail"
          ? "Structural fire — dive fast!"
          : "Fuel fire — dive fast or bail out [J]!";
      notifyPilot(
        plane,
        fromSpread ? `FIRE SPREAD to ${label}!` : `FIRE in ${label}! ${tip}`,
        "#f97316"
      );
    }
    return true;
  }

  function applyLocalizedPartDamage(plane, hitWorldX, hitWorldY, hitWorldZ, dmg) {
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const fireProf = getAircraftFireProfile(def);
    const invQ = quatConj(plane.q);
    const loc = quatRotateVec(invQ, hitWorldX - plane.x, hitWorldY - plane.y, hitWorldZ - plane.z);

    const partDmg = Math.max(6, Math.round((dmg / Math.max(85, def.maxHp)) * 165));
    const prev = { ...plane.parts };
    let hitZone = "fuselage";
    let hitPartKey = null;

    if (loc.x > 0.95) {
      plane.parts.wingL = Math.max(0, plane.parts.wingL - partDmg);
      hitZone = "Left Wing";
      hitPartKey = "wingL";
    } else if (loc.x < -0.95) {
      plane.parts.wingR = Math.max(0, plane.parts.wingR - partDmg);
      hitZone = "Right Wing";
      hitPartKey = "wingR";
    } else if (loc.z < -1.15) {
      plane.parts.tail = Math.max(0, plane.parts.tail - partDmg);
      hitZone = "Tail / Rudder";
      hitPartKey = "tail";
    } else if (loc.z > 0.75) {
      plane.parts.engine = Math.max(0, plane.parts.engine - partDmg);
      hitZone = "Engine";
      hitPartKey = "engine";
    } else {
      const splash = Math.round(partDmg * 0.45);
      if (loc.z >= 0) {
        plane.parts.engine = Math.max(0, plane.parts.engine - splash);
        hitPartKey = "engine";
      } else {
        plane.parts.tail = Math.max(0, plane.parts.tail - splash);
        hitPartKey = "tail";
      }
    }

    if (hitPartKey && plane.hp > 0 && (!plane.fires || plane.fires[hitPartKey] <= 0)) {
      const baseChance =
        hitPartKey === "engine" ? 0.14 :
        (hitPartKey === "wingL" || hitPartKey === "wingR") ? 0.11 : 0.04;
      const dmgScale = clamp(dmg / 26, 0.55, 2.2);
      const wornBonus = plane.parts[hitPartKey] < 55 ? 1.45 : 1.0;
      const igniteChance = clamp(baseChance * dmgScale * wornBonus * fireProf.igniteMult, 0, 0.48);
      if (Math.random() < igniteChance) {
        ignitePart(plane, hitPartKey, false);
      }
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

  // ==================== REALISTIC FIRE SIMULATION (DETERIORATE, EXTINGUISH, SPREAD, EXPLODE) ====================
  function stepPlaneFires(match, plane, dt, now) {
    const fires = plane.fires;
    if (!fires) return true;
    const activeKeys = ["engine", "wingL", "wingR", "tail"].filter((k) => fires[k] > 0);
    if (activeKeys.length === 0) return true;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const fireProf = getAircraftFireProfile(def);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const fastDive = !plane.onGround && speed > def.maxSpeed * 0.86 && plane.vy < -6;
    const throttleCut = plane.throttle < 0.14;

    for (const k of activeKeys) {
      fires[k] += dt;
      const age = fires[k];

      const prevPart = plane.parts[k];
      const partBurnRate =
        k === "engine" ? 8.2 :
        (k === "wingL" || k === "wingR") ? 7.4 : 6.2;
      plane.parts[k] = Math.max(0, plane.parts[k] - partBurnRate * dt);
      plane.hp = Math.max(0, plane.hp - (k === "tail" ? 3.2 : 5.2) * dt);

      if (prevPart > 0 && plane.parts[k] <= 0 && !plane.isBot) {
        if (k === "wingL") notifyPilot(plane, "FIRE BURNED OFF Left Wing!", "#ef4444");
        else if (k === "wingR") notifyPilot(plane, "FIRE BURNED OFF Right Wing!", "#ef4444");
        else if (k === "tail") notifyPilot(plane, "FIRE DESTROYED Tail Rudder!", "#ef4444");
        else if (k === "engine") notifyPilot(plane, "FIRE KILLED the Engine!", "#ef4444");
      }

      let extPerSec = 0;
      if (k === "engine") {
        extPerSec = 0.045 + (throttleCut ? 0.22 : 0) + (fastDive ? 0.14 : 0) + (plane.parts.engine <= 0 ? 0.10 : 0);
      } else if (k === "wingL" || k === "wingR") {
        extPerSec = (0.032 + (fastDive ? 0.11 : 0)) * fireProf.selfSeal;
        if (plane.parts[k] <= 0) extPerSec += 0.12;
      } else {
        extPerSec = 0.095 + (fastDive ? 0.12 : 0);
      }

      if (age > 1.2 && Math.random() < extPerSec * dt) {
        fires[k] = 0;
        notifyPilot(plane, `${PART_LABELS[k]} fire EXTINGUISHED!`, "#4ade80");
        continue;
      }

      if (age > 3.2) {
        const spreadProbPerSec = (k === "tail" ? 0.03 : 0.075) * (throttleCut && k === "engine" ? 0.35 : 1.0);
        if (Math.random() < spreadProbPerSec * dt) {
          const neighbors =
            k === "engine" ? ["wingL", "wingR", "tail"] :
            k === "wingL"  ? ["engine", "tail"] :
            k === "wingR"  ? ["engine", "tail"] :
                             ["wingL", "wingR"];
          const targetPart = neighbors[Math.floor(Math.random() * neighbors.length)];
          if (fires[targetPart] <= 0 && plane.parts[targetPart] > 0) {
            ignitePart(plane, targetPart, true);
          }
        }
      }

      const isFuelZone = (k === "wingL" || k === "wingR" || k === "engine");
      if (isFuelZone && age > 5.5) {
        const multiFireBonus = activeKeys.length >= 2 ? 1.8 : 1.0;
        const critPartBonus = plane.parts[k] < 22 ? 2.1 : 1.0;
        const explodePerSec = 0.055 * multiFireBonus * critPartBonus * fireProf.explodeMult;
        if (Math.random() < explodePerSec * dt) {
          destroyPlane(
            match,
            plane,
            k === "engine" ? "Engine fire caused catastrophic explosion!" : "Wing fuel tank exploded from fire!",
            plane.lastAttackerId,
            now
          );
          return false;
        }
      }
    }

    if (plane.hp <= 0) {
      destroyPlane(match, plane, "Burned down by onboard fire!", plane.lastAttackerId, now);
      return false;
    }

    return true;
  }

  function destroyPlane(match, victim, cause, attackerId, now, isEject = false, isWaterCrash = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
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
      match.events.push([2, Math.round(victim.x), Math.round(victim.y + 3), Math.round(victim.z)]);
    }

    broadcastMatch(match, {
      type: "plane_destroyed",
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      killerName,
      cause,
      isEject: Boolean(isEject),
      isWater: Boolean(isWaterCrash),
      x: Math.round(victim.x),
      y: Math.round(victim.y),
      z: Math.round(victim.z),
      tickets: match.tickets
    });
  }

  // ==================== AUTHORITATIVE FLIGHT STEP (EXACT ACK ELAPSED TRACKING) ====================
  function stepPlanePhysics(match, plane, dt, now) {
    const mapId = match.mapId || "kursk_fields";

    if (!plane.alive) {
      if (plane.respawnAt > 0 && now >= plane.respawnAt && match.tickets[plane.team] > 0) {
        spawnPlaneOnRunway(plane, plane.slot, mapId);
        notifyPilot(plane, "Cleared for takeoff! Hold W for full throttle. Press G after liftoff to raise gear.", "#38bdf8");
      }
      return;
    }

    if (!stepPlaneFires(match, plane, dt, now)) return;

    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const parts = plane.parts || { wingL: 100, wingR: 100, tail: 100, engine: 100 };

    const res = stepFlightKinematics(plane, def, plane.input || {}, dt, mapId, false);
    plane.ackSeq = plane.lastInputSeq || 0;
    if (plane.ackSeq > 0) {
      plane.ackElapsedMs = Math.min(1200, (plane.ackElapsedMs || 0) + dt * 1000);
    }

    if (res.hitWater) {
      destroyPlane(match, plane, "Crashed into the water!", null, now, false, true);
      return;
    }

    if (res.touchedDown) {
      const { bellyY, rw, sinkRate, upright, nosePitch, finalSpd } = res;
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
      return;
    }

    if (res.onGroundRoll) {
      if (res.liftedOff) {
        plane.repairTimer = 0;
        plane.repairNotified = false;
        plane.stoppedForcedTimer = 0;
        return;
      }

      const { rw, postHoriz } = res;
      const hasFire = getFireBitmask(plane.fires) > 0;
      const needsFix =
        plane.hp < plane.maxHp ||
        plane.ammo < plane.maxAmmo ||
        plane.gearBroken ||
        hasFire ||
        parts.wingL < 100 || parts.wingR < 100 || parts.tail < 100 || parts.engine < 100;

      if (rw && rw.team === plane.team && postHoriz < 4.5 && needsFix) {
        if (hasFire) {
          plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
          notifyPilot(plane, "Airfield fire crew extinguished onboard fires!", "#4ade80");
        }
        if (!plane.repairNotified) {
          plane.repairNotified = true;
          notifyPilot(plane, "Stopped on friendly runway — repairing & rearming (10s)...", "#38bdf8");
        }
        plane.repairTimer = (plane.repairTimer || 0) + dt;
        if (plane.repairTimer >= HA_CONFIG.repairDurationSec) {
          plane.hp = plane.maxHp;
          plane.parts = { wingL: 100, wingR: 100, tail: 100, engine: 100 };
          plane.fires = { wingL: 0, wingR: 0, tail: 0, engine: 0 };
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
          spawnPlaneOnRunway(plane, plane.slot, mapId);
          notifyPilot(plane, "Pilot rescued from forced landing! Returned to airfield (no ticket lost).", "#38bdf8");
          return;
        }
      } else {
        plane.stoppedForcedTimer = 0;
      }
      return;
    }

    if (res.liftedOff) {
      plane.repairTimer = 0;
      plane.repairNotified = false;
    }
  }

  // ==================== SMARTER BALLISTIC-LEAD & BURST-DISCIPLINE BOT AI ====================
  function stepBotAI(match, plane, dt, now) {
    if (!plane.alive || !plane.isBot) return;
    const mapId = match.mapId || "kursk_fields";
    const def = AIRCRAFT[plane.aircraftId] || AIRCRAFT.sopwith_camel;
    const ai = plane.aiState;
    if (!ai.evadeSign) ai.evadeSign = Math.random() < 0.5 ? -1 : 1;

    const basis = getPlaneBasis(plane.q);
    const speed = Math.hypot(plane.vx, plane.vy, plane.vz);
    const minSafeSpeed = def.stallSpeed * 1.36;

    const surfaceNow  = sampleSurfaceHeight(plane.x, plane.z, mapId);
    const surfaceNear = sampleSurfaceHeight(plane.x + basis.fwd.x * 140, plane.z + basis.fwd.z * 140, mapId);
    const surfaceFar  = sampleSurfaceHeight(plane.x + basis.fwd.x * 290, plane.z + basis.fwd.z * 290, mapId);
    const agl = plane.y - surfaceNow;
    const aheadClearance = (plane.y + plane.vy * 2.4) - Math.max(surfaceNear, surfaceFar);

    if (plane.gearRetractable && !plane.gearBroken) {
      if (!plane.onGround && agl > 45 && plane.gearDown) plane.gearDown = false;
    }

    let desiredAim = { x: basis.fwd.x, y: basis.fwd.y, z: basis.fwd.z };
    let desiredThrottle = 0.95;
    let wantsFire = false;

    let evadeVec = null;
    let nearestOtherDist = 92;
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

    if (plane.onGround || (ai.phase === "takeoff" && agl < 120)) {
      ai.phase = "takeoff";
      desiredThrottle = 1.0;
      const rwDirZ = plane.team === "blue" ? -1 : 1;
      const readyToRotate = speed >= def.takeoffSpeed * 0.96;
      const climbPitch = !readyToRotate ? 0.04 : speed < minSafeSpeed ? 0.14 : 0.26;
      desiredAim = normalize3(0, climbPitch, rwDirZ);
      if (!plane.onGround && agl >= 115 && speed >= minSafeSpeed * 0.95) ai.phase = "combat";
    }
    else if (evadeVec && nearestOtherDist < 54) {
      desiredThrottle = 1.0;
      desiredAim = evadeVec;
    }
    else if (plane.stalling > 0.14 || speed < def.stallSpeed * 1.24) {
      desiredThrottle = 1.0;
      const divePitch = agl > 145 ? -0.32 : agl > 90 ? -0.10 : 0.06;
      desiredAim = normalize3(basis.fwd.x, divePitch, basis.fwd.z);
    }
    else if (agl < 110 || aheadClearance < 90 || (agl < 185 && plane.vy < -16)) {
      desiredThrottle = 1.0;
      const safePull = speed < minSafeSpeed ? 0.26 : 0.46;
      desiredAim = normalize3(basis.fwd.x, safePull, basis.fwd.z);
    }
    else if (Math.abs(plane.x) > HA_CONFIG.mapHalfSize - 680 || Math.abs(plane.z) > HA_CONFIG.mapHalfSize - 680) {
      desiredThrottle = 0.96;
      desiredAim = normalize3(-plane.x, clamp((420 - plane.y) * 0.35, -0.25, 0.24), -plane.z);
    }
    else if (now < (ai.extendUntil || 0)) {
      desiredThrottle = 1.0;
      const climbBias = (plane.y < 420 && speed > minSafeSpeed * 1.08) ? 0.18 : 0.02;
      desiredAim = normalize3(
        basis.fwd.x + basis.left.x * ai.evadeSign * 0.32,
        climbBias,
        basis.fwd.z + basis.left.z * ai.evadeSign * 0.32
      );
    }
    else {
      let target = ai.targetId ? match.planes.get(ai.targetId) : null;
      if (!target || !target.alive || target.team === plane.team || Math.random() < 0.012) {
        let best = null, bestScore = Infinity;
        for (const other of match.planes.values()) {
          if (!other.alive || other.team === plane.team) continue;
          const d = Math.hypot(other.x - plane.x, other.y - plane.y, other.z - plane.z);
          const altPenalty = Math.max(0, other.y - plane.y) * 1.15;
          const humanBias = other.isBot ? 0 : -140; // Slightly more willing to challenge player pilots
          const score = (other.onGround ? d + 1600 : d) + altPenalty + humanBias;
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

        // If overshooting close-range without angle, extend cleanly to reset attack
        if (dist < 115 && rawAlign < 0.22) {
          ai.extendUntil = now + 2100;
          ai.evadeSign = Math.random() < 0.5 ? -1 : 1;
        }

        // True Ballistic Deflection Lead:
        // Bullet trajectory = plane.pos + (plane.vel + dir*muzzleSpeed)*t - 0.5*g*t^2
        // => dir*muzzleSpeed*t = (target.pos - plane.pos) + (target.vel - plane.vel)*t + 0.5*g*t^2
        const leadT = clamp(dist / def.muzzleSpeed, 0, 1.30);
        const leadFactor = 0.95; // Slight human imperfection so hard jinking still breaks lock
        const relVx = target.vx - plane.vx;
        const relVy = target.vy - plane.vy;
        const relVz = target.vz - plane.vz;
        const gravComp = 0.5 * 9.81 * leadT * leadT;

        const tSec = now * 0.001 + ai.wobbleSeed;
        const wobbleAmp = 1.9 + Math.min(5.2, dist * 0.0085);

        const leadX = dx + relVx * (leadT * leadFactor) + Math.sin(tSec * 1.8) * wobbleAmp;
        const rawLeadY = dy + relVy * (leadT * leadFactor) + gravComp + Math.cos(tSec * 1.4) * (wobbleAmp * 0.55);
        const minSafeY = sampleSurfaceHeight(target.x, target.z, mapId) + 78;
        const leadY = Math.max(minSafeY - plane.y, rawLeadY);
        const leadZ = dz + relVz * (leadT * leadFactor) + Math.sin(tSec * 2.2 + 1.4) * wobbleAmp;

        const leadDir = normalize3(leadX, leadY, leadZ);
        desiredAim = leadDir;

        // Smart pursuit throttle: match speed when locked onto target's six so bursts stay on target
        const targetSpd = Math.hypot(target.vx, target.vy, target.vz);
        const targetHeadingAlign = targetSpd > 5
          ? dot3(basis.fwd, { x: target.vx / targetSpd, y: target.vy / targetSpd, z: target.vz / targetSpd })
          : 0;

        if (speed < minSafeSpeed) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.06), desiredAim.z);
        } else if (dist < 310 && rawAlign > 0.78 && targetHeadingAlign > 0.60 && speed > targetSpd + 12 && speed > minSafeSpeed * 1.15) {
          desiredThrottle = 0.62;
        } else if (speed < def.maxSpeed * 0.82) {
          desiredThrottle = 1.0;
          desiredAim = normalize3(desiredAim.x, Math.min(desiredAim.y, 0.25), desiredAim.z);
        } else {
          desiredThrottle = (dist < 170 && speed > def.maxSpeed * 0.86) ? 0.72 : 0.97;
        }

        if (evadeVec) {
          desiredAim = normalize3(
            desiredAim.x * 0.62 + evadeVec.x * 0.38,
            desiredAim.y * 0.62 + evadeVec.y * 0.38,
            desiredAim.z * 0.62 + evadeVec.z * 0.38
          );
        }

        const noseAlign = dot3(basis.fwd, leadDir);

        let allyInLine = false;
        for (const ally of match.planes.values()) {
          if (!ally.alive || ally.id === plane.id || ally.team !== plane.team) continue;
          const adx = ally.x - plane.x, ady = ally.y - plane.y, adz = ally.z - plane.z;
          const ad = Math.hypot(adx, ady, adz);
          if (ad < Math.min(480, dist + 30) && ad > 1) {
            if (dot3(basis.fwd, { x: adx / ad, y: ady / ad, z: adz / ad }) > 0.986) {
              allyInLine = true;
              break;
            }
          }
        }

        // Fire disciplined, accurate bursts ONLY when nose is genuinely aligned on the lead point
        const fireCone = dist < 240 ? 0.985 : 0.992;
        if (!allyInLine && dist < 620 && dist > 38 && noseAlign > fireCone && !target.onGround && plane.ammo > 0) {
          if (now >= ai.pauseUntil) {
            if (ai.burstUntil < now) {
              ai.burstUntil = now + 580 + Math.random() * 520;
              ai.pauseUntil = ai.burstUntil + 360 + Math.random() * 520;
            }
            if (now <= ai.burstUntil) wantsFire = true;
          }
        }
      } else {
        ai.patrolAngle += dt * 0.14;
        const px = Math.cos(ai.patrolAngle) * 780;
        const pz = Math.sin(ai.patrolAngle) * 780;
        desiredAim = normalize3(px - plane.x, clamp((440 - plane.y) * 0.35, -0.2, 0.2), pz - plane.z);
        desiredThrottle = speed < minSafeSpeed ? 1.0 : 0.90;
      }
    }

    if (plane.fires?.engine > 0 && !plane.onGround && agl > 220 && speed > minSafeSpeed * 1.12) {
      desiredThrottle = 0.08;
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
    if ((plane.glocTimer || 0) > 0) return;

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

    const spread = def.spread * (plane.isBot ? 1.16 : 1.0);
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

    match.events.push([
      0,
      plane.team === "blue" ? 0 : 1,
      def.damage >= 28 ? 1 : 0,
      Math.round(sx * 10) / 10,
      Math.round(sy * 10) / 10,
      Math.round(sz * 10) / 10,
      Math.round(bvx),
      Math.round(bvy),
      Math.round(bvz)
    ]);
  }

  // ==================== AUTHORITATIVE BALLISTICS (FRIENDLY FIRE + PART & FIRE IGNITION) ====================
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
    const mapId = match.mapId || "kursk_fields";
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

      if (b.y <= sampleSurfaceHeight(b.x, b.z, mapId)) {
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

        match.events.push([1, Math.round(hitPt.x), Math.round(hitPt.y), Math.round(hitPt.z)]);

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

  // ==================== PLANE-TO-PLANE COLLISIONS ====================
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

        match.events.push([1, Math.round(midX), Math.round(midY), Math.round(midZ)]);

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

  // ==================== MATCH COMPLETION & ULTRA-COMPACT 15 HZ BROADCAST ====================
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
      const fm = getFireBitmask(p.fires);
      const flags =
        (p.alive ? 1 : 0) |
        (p.onGround ? 2 : 0) |
        (p.gearBroken ? 4 : 0) |
        (p.gearDown ? 8 : 0) |
        (p.landStatus === "forced" ? 16 : 0) |
        (fm << 5);

      planesOut.push([
        p.netIdx,
        Math.round(p.x * 10) / 10,
        Math.round(p.y * 10) / 10,
        Math.round(p.z * 10) / 10,
        Math.round(p.q.x * 1000) / 1000,
        Math.round(p.q.y * 1000) / 1000,
        Math.round(p.q.z * 1000) / 1000,
        Math.round(p.q.w * 1000) / 1000,
        Math.round(p.vx * 10) / 10,
        Math.round(p.vy * 10) / 10,
        Math.round(p.vz * 10) / 10,
        Math.round((p.angVel?.p || 0) * 100) / 100,
        Math.round((p.angVel?.r || 0) * 100) / 100,
        Math.round((p.angVel?.y || 0) * 100) / 100,
        Math.round(p.throttle * 100) / 100,
        Math.round(p.hp),
        Math.round(pt.wingL),
        Math.round(pt.wingR),
        Math.round(pt.tail),
        Math.round(pt.engine),
        flags,
        p.ammo,
        Math.round(p.stalling * 100) / 100,
        Math.round((p.repairTimer || 0) * 10) / 10,
        p.kills,
        p.deaths,
        p.alive ? 0 : Math.max(0, Math.ceil((p.respawnAt - now) / 1000))
      ]);
    }

    // st = monotonic match server time (ms) so TCP bursts NEVER collapse snapshot spacing!
    const sharedPrefix = JSON.stringify({
      type: "f",
      st: Math.max(0, now - match.startedAt),
      r: Math.max(0, Math.ceil((match.endsAt - now) / 1000)),
      t: [match.tickets.blue, match.tickets.red],
      p: planesOut,
      e: match.events.splice(0, 60)
    }).slice(0, -1);

    for (const p of match.planes.values()) {
      if (p.isBot) continue;
      const s = sessions.get(p.sessionId);
      if (s && s.ws && s.ws.readyState === 1 && s.ws.bufferedAmount < 24000) {
        // m: [ackSeq, gForce, gBlack, gRed, glocTimer, manualRollBlend, ackElapsedMs]
        const meData = [
          p.ackSeq || 0,
          Math.round((p.gForce ?? 1.0) * 10) / 10,
          Math.round((p.gBlack || 0) * 100) / 100,
          Math.round((p.gRed || 0) * 100) / 100,
          Math.round((p.glocTimer || 0) * 10) / 10,
          Math.round((p.manualRollBlend || 0) * 100) / 100,
          Math.round(p.ackElapsedMs || 0)
        ];
        s.ws.send(`${sharedPrefix},"m":${JSON.stringify(meData)}}`);
      }
    }
  }

  // ==================== MAIN 30 HZ PHYSICS & TIER-MATCHED QUEUE TICK ====================
  let lastTickAt = Date.now();
  setInterval(() => {
    try {
      const now = Date.now();
      const dt = Math.min(0.055, Math.max(0.016, (now - lastTickAt) / 1000));
      lastTickAt = now;
      tickCount++;

      for (let i = queue.length - 1; i >= 0; i--) {
        if (!sessions.has(queue[i].sid)) queue.splice(i, 1);
      }
      if (queue.length > 0) {
        tryLaunchTierMatchedQueue(now);
        if (tickCount % TICK_RATE === 0) broadcastQueueStatus(now);
      }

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
    plane.manualRollBlend = 0;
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
    broadcastMatch(match, { type: "roster_update", idx: plane.netIdx, name: plane.name, bot: 1 });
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

        if (msg.type === "fi" || msg.type === "flight_input") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive) return;

          const ax = msg.type === "fi" ? msg.ax : msg.aimX;
          const ay = msg.type === "fi" ? msg.ay : msg.aimY;
          const az = msg.type === "fi" ? msg.az : msg.aimZ;
          const roll = msg.type === "fi" ? msg.r : msg.rollInput;
          const thr  = msg.type === "fi" ? msg.t : msg.throttle;
          const fire = msg.type === "fi" ? msg.f : msg.firing;
          const fl   = msg.type === "fi" ? msg.fl : msg.freeLook;
          const seq  = msg.type === "fi" ? msg.s : msg.seq;

          const aim = normalize3(
            Number.isFinite(ax) ? ax : 0,
            Number.isFinite(ay) ? ay : 0,
            Number.isFinite(az) ? az : 1
          );
          plane.input = {
            aimX: aim.x,
            aimY: aim.y,
            aimZ: aim.z,
            rollInput: Number.isFinite(roll) ? clamp(roll, -1, 1) : 0,
            throttle: Number.isFinite(thr) ? clamp(thr, 0, 1) : plane.throttle,
            firing: Boolean(fire),
            freeLook: Boolean(fl)
          };
          if (Number.isInteger(seq) && seq > (plane.lastInputSeq || 0)) {
            plane.lastInputSeq = seq;
            plane.ackElapsedMs = 0;
          }
          return;
        }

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

        if (msg.type === "queue_join") {
          if (s.matchId || isSessionInQueue(s.id)) return;
          const acDef = AIRCRAFT[prof.selectedPlane] || AIRCRAFT.sopwith_camel;
          const reqMap = typeof msg.mapId === "string" && MAPS[msg.mapId] ? msg.mapId : "random";
          queue.push({ sid: s.id, tier: acDef.tier || 1, mapId: reqMap, joinedAt: now });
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

        if (msg.type === "start_bot_mode") {
          if (s.matchId) return;
          removeFromQueue(s.id);
          const acDef = AIRCRAFT[prof.selectedPlane] || AIRCRAFT.sopwith_camel;
          const reqMap = typeof msg.mapId === "string" && MAPS[msg.mapId] ? msg.mapId : "random";
          createMatch([s.id], acDef.tier || 1, true, now, reqMap);
          return;
        }

        if (msg.type === "eject_pilot") {
          if (!s.matchId) return;
          const match = matches.get(s.matchId);
          const plane = match?.planes?.get(s.id);
          if (!plane || !plane.alive) return;
          destroyPlane(match, plane, "Pilot bailed out (Ejected)!", null, now, true);
          notifyPilot(plane, "Ejected safely! Respawning fresh aircraft on runway...", "#38bdf8");
          return;
        }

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
