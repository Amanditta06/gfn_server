// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// Panel-by-Panel Walkable Deck • Solid Rock Collision • Right-Handed Math
// Direct Helm [F] (Persistent W/S/A/D/Q/E) • Direct Cannon [F]
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  ODNR_CONFIG,
  PARTS,
  SCRAP_ORDER,
  DESERT_OBSTACLES,
  createStarterBlueprint,
  computeWalkerStats,
  getModulePos,
  getWalkerFootprint,
  isPointOnDeckPanels,
  getDesertHeight
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "ODNR_SEASON_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 11.5;
const SPRINT_SPEED = 17.5;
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
  const set = new Set([bp.legsId, "panel_wood"]);
  for (const m of bp.modules) set.add(m.partId);
  return Array.from(set);
}

function createFreshProfile() {
  return {
    credits: 250,
    scraps: { metal: 50, wood: 40, plastic: 16, brass: 18, cores: 4 },
    unlockedParts: starterUnlockedParts(),
    blueprint: createStarterBlueprint(),
    stats: { expeditions: 0, extracted: 0 }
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
  const legsId = (PARTS[incoming.legsId] && PARTS[incoming.legsId].slot === "legs")
    ? incoming.legsId
    : "legs_common";
  if (!unlockedParts.includes(legsId)) return currentBp;

  const maxR = ODNR_CONFIG.maxBuildRadius;
  const cleanMods = [];
  const rawMods = Array.isArray(incoming.modules) ? incoming.modules : [];
  for (let i = 0; i < rawMods.length && i < 120; i++) {
    const m = rawMods[i];
    const spec = PARTS[m?.partId];
    if (!spec || spec.slot !== "deck" || !unlockedParts.includes(m.partId)) continue;

    const p = getModulePos(m);
    const lx = Math.max(-maxR, Math.min(maxR, Math.round(p.lx * 100) / 100));
    const ly = spec.category === "panel" ? 0 : Math.max(0, Math.min(8, Math.round(p.ly * 100) / 100));
    const lz = Math.max(-maxR, Math.min(maxR, Math.round(p.lz * 100) / 100));
    const rotRad = typeof m.rotRad === "number" && Number.isFinite(m.rotRad)
      ? Math.round(wrapAngle(m.rotRad) * 1000) / 1000
      : 0;

    cleanMods.push({
      uid: sanitizeText(m.uid || `mod_${i}`, 28) || `mod_${i}`,
      partId: m.partId,
      lx,
      ly,
      lz,
      rotRad
    });
  }

  return {
    name: sanitizeText(incoming.name || currentBp.name || "Desert Walker", 24) || "Desert Walker",
    legsId,
    modules: cleanMods
  };
}

// Find a safe desert spawn point that does not overlap any solid rock/ruin
function findClearSpawnPoint(walkerRadius) {
  for (let tries = 0; tries < 40; tries++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 95 + Math.random() * 140;
    const x = Math.cos(ang) * dist;
    const z = Math.sin(ang) * dist;
    let blocked = false;
    for (const obs of DESERT_OBSTACLES) {
      if (Math.hypot(x - obs.x, z - obs.z) < walkerRadius + obs.radius + 10) {
        blocked = true;
        break;
      }
    }
    if (!blocked) return { x, z };
  }
  return { x: 0, z: 32 };
}

export function attachODNR(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `ODNR-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();
  const sessions = new Map();
  const parties = new Map();
  const expeditions = new Map();

  let nextSessionId = 1;
  let nextExpSeq = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  function performMonthlyWipe(now = Date.now()) {
    seasonId++;
    seasonSeed = `ODNR-S${seasonId}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    seasonStartedAt = now;
    expeditions.clear();

    for (const acc of accounts.values()) {
      acc.profile = createFreshProfile();
      reapplyPaidLedger(acc);
      acc.wasWiped = true;
    }

    for (const s of sessions.values()) {
      s.expId = null;
      sendJson(s.ws, { type: "toast", text: "🏜 New Monthly Desert Season! All paid items preserved.", color: "#facc15" });
      sendProfileSync(s);
      sendPartySync(s);
    }
    markDirty();
  }

  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const payload = {
        version: 3,
        seasonId, seasonSeed, seasonStartedAt,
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

      accounts.clear();
      for (const a of (parsed.accounts || [])) {
        if (!a || !a.nameLower || !a.passHash) continue;
        const base = createFreshProfile();
        const pr = Object.assign(base, a.profile || {});
        pr.scraps = Object.assign(emptyScraps(), a.profile?.scraps || {});
        pr.unlockedParts = Array.isArray(a.profile?.unlockedParts) && a.profile.unlockedParts.length > 0
          ? Array.from(new Set([...a.profile.unlockedParts, "panel_wood"]))
          : starterUnlockedParts();

        // Migrate older blueprints without modular panels cleanly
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
  app.get("/odnr", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/odnr/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "index.html"));
  });
  app.get("/odnr/health", (req, res) => {
    res.json({
      status: "ok", game: "Outlaw Desert: No Return",
      seasonId, seasonSeed, online: sessions.size, activeExpeditions: expeditions.size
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

  function getOrCreatePartyForSession(session) {
    if (session.partyCode && parties.has(session.partyCode)) return parties.get(session.partyCode);
    const code = crypto.randomBytes(3).toString("hex").toUpperCase();
    const p = { code, leaderId: session.id, members: new Set([session.id]), expId: null };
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
      const st = computeWalkerStats(ms.acc.profile.blueprint);
      members.push({
        id: ms.id, name: ms.acc.name, isLeader: party.leaderId === ms.id,
        walkerName: ms.acc.profile.blueprint.name || "Walker",
        canDeploy: st.canDeploy, issues: st.issues
      });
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
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (ms) sendPartySync(ms);
    }
  }

  function sendProfileSync(session) {
    const p = session.acc.profile;
    const daysLeft = Math.max(0, Math.ceil((seasonStartedAt + SEASON_MS - Date.now()) / 86400000));
    const stats = computeWalkerStats(p.blueprint);
    sendJson(session.ws, {
      type: "profile_sync",
      seasonId, daysUntilWipe: daysLeft, name: session.acc.name,
      credits: p.credits, scraps: p.scraps, unlockedParts: p.unlockedParts,
      blueprint: p.blueprint, walkerStats: stats, stats: p.stats
    });
  }

  function broadcastExp(exp, obj) {
    const raw = JSON.stringify(obj);
    for (const sid of exp.players.keys()) {
      const ms = sessions.get(sid);
      if (ms && ms.ws && ms.ws.readyState === 1) ms.ws.send(raw);
    }
  }

  function startExpeditionForParty(leaderSession, incomingBp = null) {
    const party = getOrCreatePartyForSession(leaderSession);
    if (party.leaderId !== leaderSession.id) {
      sendJson(leaderSession.ws, { type: "toast", text: "Only the squad leader can launch the expedition.", color: "#f59e0b" });
      return;
    }

    if (incomingBp) {
      leaderSession.acc.profile.blueprint = sanitizeBlueprint(
        incomingBp,
        leaderSession.acc.profile.blueprint,
        leaderSession.acc.profile.unlockedParts
      );
      markDirty();
    }

    const bp = leaderSession.acc.profile.blueprint;
    const wStats = computeWalkerStats(bp);
    if (!wStats.canDeploy) {
      sendJson(leaderSession.ws, { type: "toast", text: `⚙ Walker not ready: ${wStats.issues[0]}`, color: "#ef4444" });
      return;
    }

    const expId = `exp_${nextExpSeq++}_${crypto.randomBytes(2).toString("hex")}`;
    const footprint = getWalkerFootprint(bp);
    const spawnPt = findClearSpawnPoint(footprint.collisionRadius);
    const startY = getDesertHeight(spawnPt.x, spawnPt.z);

    const moduleHps = {};
    for (const m of (bp.modules || [])) {
      const spec = PARTS[m.partId];
      if (spec) moduleHps[m.uid] = spec.hp;
    }

    const exp = {
      id: expId,
      leaderId: leaderSession.id,
      blueprint: JSON.parse(JSON.stringify(bp)),
      footprint,
      moduleHps,
      stationUsers: new Map(), // modUid -> sessionId
      walker: {
        x: spawnPt.x,
        y: startY,
        z: spawnPt.z,
        yaw: 0,              // Faces -Z (North) initially
        throttle: 0,         // Persistent: -1.0 (Reverse) .. +3.0 (Full Ahead)
        helmTurn: 0,         // Persistent: -1.0 (Left) .. +1.0 (Right)
        helmStrafe: 0,       // Persistent: -1.0 (Strafe Left Q) .. +1.0 (Strafe Right E)
        vFwd: 0,
        vStrafe: 0,
        lastBumpAt: 0
      },
      players: new Map()
    };

    expeditions.set(expId, exp);
    party.expId = expId;

    let slotIdx = 0;
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      ms.expId = expId;
      ms.acc.profile.stats.expeditions = (ms.acc.profile.stats.expeditions || 0) + 1;

      exp.players.set(ms.id, {
        id: ms.id, name: ms.acc.name,
        lx: (slotIdx - 0.5) * 1.6, ly: 0, lz: 0.6,
        yaw: 0, spd: 0, hp: 100, weapon: "sniper",
        stationUid: null,
        stationType: null,
        lastFireAt: 0
      });
      slotIdx++;
    }

    markDirty();
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      sendProfileSync(ms);
      sendJson(ms.ws, {
        type: "expedition_enter",
        expId,
        blueprint: exp.blueprint,
        walkerStats: computeWalkerStats(exp.blueprint, exp.moduleHps),
        extraction: { x: 0, y: getDesertHeight(0, 0), z: 0, radius: ODNR_CONFIG.extractionRadius }
      });
      sendJson(ms.ws, {
        type: "toast",
        text: `🏜 Deployed "${exp.blueprint.name}"! Look at the Helm & press [F] to take controls (W/S throttle, A/D turn, Q/E strafe — stays locked when you step off!).`,
        color: "#facc15"
      });
    }
  }

  function releasePlayerStation(exp, pState) {
    if (!pState.stationUid) return;
    if (exp.stationUsers.get(pState.stationUid) === pState.id) {
      exp.stationUsers.delete(pState.stationUid);
    }
    pState.stationUid = null;
    pState.stationType = null;
  }

  function serverTick() {
    if (expeditions.size === 0) {
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      return;
    }

    const now = Date.now();
    const dt = 1 / TICK_RATE;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 32;

    for (const [expId, exp] of expeditions.entries()) {
      if (exp.players.size === 0) { expeditions.delete(expId); continue; }

      const w = exp.walker;
      const st = computeWalkerStats(exp.blueprint, exp.moduleHps);
      const panels = exp.footprint.panels;

      // 1. Update crew members & check if anyone is currently gripping the Helm!
      for (const [sid, pState] of exp.players.entries()) {
        const ms = sessions.get(sid);
        if (!ms) continue;
        const inp = ms.input || {};

        // If glued to the Helm, W/S/A/D/Q/E adjust persistent ship controls directly!
        if (pState.stationType === "helm") {
          pState.spd = 0;
          const thrDelta = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
          const turnDelta = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
          const strafeDelta = (inp.strafeRight ? 1 : 0) - (inp.strafeLeft ? 1 : 0);

          if (thrDelta !== 0) {
            w.throttle = Math.max(-1.0, Math.min(3.0, w.throttle + thrDelta * 1.45 * dt));
            if (Math.abs(w.throttle) < 0.04) w.throttle = 0;
          }
          if (turnDelta !== 0) {
            w.helmTurn = Math.max(-1.0, Math.min(1.0, w.helmTurn + turnDelta * 1.25 * dt));
            if (Math.abs(w.helmTurn) < 0.03) w.helmTurn = 0;
          }
          if (strafeDelta !== 0) {
            w.helmStrafe = Math.max(-1.0, Math.min(1.0, w.helmStrafe + strafeDelta * 1.25 * dt));
            if (Math.abs(w.helmStrafe) < 0.03) w.helmStrafe = 0;
          }
          if (inp.allStop) {
            w.throttle = 0; w.helmTurn = 0; w.helmStrafe = 0;
          }
          pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
          continue;
        }

        // If operating a Cannon, player stays glued behind the cannon!
        if (pState.stationType === "cannon") {
          pState.spd = 0;
          pState.yaw = typeof inp.localYaw === "number" ? inp.localYaw : pState.yaw;
          continue;
        }

        // FREE WALKING ON THE EXPANDABLE PANEL DECK (Right-Handed Local Space!)
        // Local Forward (-Z) = (-sin(localYaw), -cos(localYaw))
        // Local Right   (+X) = ( cos(localYaw), -sin(localYaw))
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const strafe = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;
        const lyaw = typeof inp.localYaw === "number" ? inp.localYaw : 0;

        pState.spd = 0;
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          const dlx = (-Math.sin(lyaw) * nf + Math.cos(lyaw) * ns) * spd * dt;
          const dlz = (-Math.cos(lyaw) * nf - Math.sin(lyaw) * ns) * spd * dt;

          const tryX = pState.lx + dlx;
          const tryZ = pState.lz + dlz;
          if (isPointOnDeckPanels(tryX, tryZ, panels)) {
            pState.lx = tryX;
            pState.lz = tryZ;
          } else if (isPointOnDeckPanels(tryX, pState.lz, panels)) {
            pState.lx = tryX;
          } else if (isPointOnDeckPanels(pState.lx, tryZ, panels)) {
            pState.lz = tryZ;
          }
          pState.spd = spd;
        }
        pState.yaw = lyaw;
        pState.weapon = inp.weapon || pState.weapon;
      }

      // 2. Persistent Autonomous Walker Movement (Right-Handed: Local -Z is Forward, +X is Right)
      const targetFwd = st.maxSpeed > 0 ? (w.throttle / 3.0) * st.maxSpeed : 0;
      const targetStrafe = st.maxSpeed > 0 ? w.helmStrafe * st.maxSpeed * 0.62 : 0;

      const accel = 16 * dt;
      w.vFwd += Math.max(-accel, Math.min(accel, targetFwd - w.vFwd));
      w.vStrafe += Math.max(-accel, Math.min(accel, targetStrafe - w.vStrafe));

      // Turning: helmTurn > 0 (D / Right) decreases yaw; helmTurn < 0 (A / Left) increases yaw
      if (st.maxSpeed > 0 && Math.abs(w.helmTurn) > 0.01) {
        w.yaw = wrapAngle(w.yaw - w.helmTurn * st.turnRate * dt);
      }

      // World velocity from Walker heading (Forward = -sin(yaw), -cos(yaw); Right = cos(yaw), -sin(yaw))
      let vx = (-Math.sin(w.yaw)) * w.vFwd + (Math.cos(w.yaw)) * w.vStrafe;
      let vz = (-Math.cos(w.yaw)) * w.vFwd + (-Math.sin(w.yaw)) * w.vStrafe;

      w.x += vx * dt;
      w.z += vz * dt;

      // 3. SOLID COLLISION WITH DESERT ROCKS & SCRAP TOWERS (ZERO CLIPPING!)
      const wRad = exp.footprint.collisionRadius;
      let collided = false;
      for (let i = 0; i < DESERT_OBSTACLES.length; i++) {
        const obs = DESERT_OBSTACLES[i];
        const dx = w.x - obs.x;
        const dz = w.z - obs.z;
        const minDist = wRad + obs.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const nz = dz / dist;
          w.x = obs.x + nx * minDist;
          w.z = obs.z + nz * minDist;

          // Dampen velocity pushing into the rock so the Walker slides smoothly instead of penetrating
          const vn = vx * nx + vz * nz;
          if (vn < 0) {
            w.vFwd *= 0.65;
            w.vStrafe *= 0.65;
          }
          collided = true;
        }
      }
      if (collided && (now - w.lastBumpAt) > 650 && Math.hypot(w.vFwd, w.vStrafe) > 2.5) {
        w.lastBumpAt = now;
        broadcastExp(exp, { type: "sfx", k: "bump" });
      }

      // Keep inside desert perimeter
      const rDist = Math.hypot(w.x, w.z);
      if (rDist > halfWorld) { w.x = (w.x / rDist) * halfWorld; w.z = (w.z / rDist) * halfWorld; }

      w.y = getDesertHeight(w.x, w.z);

      // 4. Broadcast live expedition frame to crew
      const crewList = [];
      for (const pState of exp.players.values()) {
        crewList.push({
          id: pState.id, name: pState.name,
          lx: Math.round(pState.lx * 100) / 100,
          lz: Math.round(pState.lz * 100) / 100,
          yaw: Math.round(pState.yaw * 1000) / 1000,
          spd: Math.round(pState.spd),
          hp: pState.hp,
          weapon: pState.weapon,
          stationUid: pState.stationUid,
          stationType: pState.stationType
        });
      }

      const nearExtraction = Math.hypot(w.x, w.z) <= ODNR_CONFIG.extractionRadius;
      const frameMsg = {
        type: "exp_frame",
        walker: {
          x: Math.round(w.x * 100) / 100,
          y: Math.round(w.y * 100) / 100,
          z: Math.round(w.z * 100) / 100,
          yaw: Math.round(w.yaw * 1000) / 1000,
          throttle: Math.round(w.throttle * 100) / 100,
          helmTurn: Math.round(w.helmTurn * 100) / 100,
          helmStrafe: Math.round(w.helmStrafe * 100) / 100,
          vFwd: Math.round(w.vFwd * 10) / 10,
          vStrafe: Math.round(w.vStrafe * 10) / 10
        },
        smokeColor: st.smokeColor,
        maxSpeed: st.maxSpeed,
        canDeploy: st.canDeploy,
        nearExtraction,
        crew: crewList
      };

      broadcastExp(exp, frameMsg);
    }
  }

  function ensureLoop() {
    if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS);
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        leaveParty(oldS); sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid, ws, acc, partyCode: null, expId: null,
      input: { up: false, down: false, left: false, right: false, strafeLeft: false, strafeRight: false, sprint: false, allStop: false, localYaw: 0, weapon: "sniper" }
    };

    ws._odnrId = sid;
    sessions.set(sid, session);
    getOrCreatePartyForSession(session);

    sendJson(ws, { type: "auth_ok", name: acc.name });
    sendProfileSync(session);
    sendPartySync(session);
  }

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
        if (targetParty.members.size >= ODNR_CONFIG.maxSquadSize) { sendJson(ws, { type: "toast", text: "❌ Squad is full (max 4 outlaws).", color: "#ef4444" }); return; }
        if (targetParty.expId) { sendJson(ws, { type: "toast", text: "⚠ That squad is already out in the desert.", color: "#f59e0b" }); return; }
        leaveParty(s); targetParty.members.add(s.id); s.partyCode = code;
        for (const mid of targetParty.members) { const ms = sessions.get(mid); if (ms) sendPartySync(ms); }
        sendJson(ws, { type: "toast", text: `🤝 Joined squad [${code}]!`, color: "#4ade80" });
        return;
      }

      if (msg.type === "new_party") {
        leaveParty(s); getOrCreatePartyForSession(s); sendPartySync(s);
        sendJson(ws, { type: "toast", text: "🚩 Created a new solo/squad lobby.", color: "#38bdf8" });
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
        sendProfileSync(s); sendPartySync(s);
        return;
      }

      if (msg.type === "save_blueprint") {
        p.blueprint = sanitizeBlueprint(msg.blueprint, p.blueprint, p.unlockedParts);
        markDirty();
        sendJson(ws, { type: "sfx", k: "craft" });
        sendJson(ws, { type: "toast", text: "⚙ Walker configuration saved!", color: "#facc15" });
        sendProfileSync(s); sendPartySync(s);
        return;
      }

      if (msg.type === "deploy_expedition") {
        startExpeditionForParty(s, msg.blueprint || null);
        ensureLoop();
        return;
      }

      // --- EXPEDITION REALTIME INPUT ---
      if (msg.type === "exp_input") {
        s.input = {
          up: Boolean(msg.up),
          down: Boolean(msg.down),
          left: Boolean(msg.left),
          right: Boolean(msg.right),
          strafeLeft: Boolean(msg.strafeLeft),
          strafeRight: Boolean(msg.strafeRight),
          sprint: Boolean(msg.sprint),
          allStop: Boolean(msg.allStop),
          localYaw: typeof msg.localYaw === "number" && Number.isFinite(msg.localYaw) ? msg.localYaw : 0,
          weapon: String(msg.weapon || "sniper")
        };
        return;
      }

      // DIRECT STATION INTERACTION ([F] ONLY WHEN CLOSE & LOOKING AT HELM OR CANNON!)
      if (msg.type === "toggle_station") {
        const exp = s.expId ? expeditions.get(s.expId) : null;
        if (!exp) return;
        const pState = exp.players.get(s.id);
        if (!pState) return;

        // Already mounted on a station? Step off cleanly (Helm settings stay persistent!)
        if (pState.stationUid) {
          const prevType = pState.stationType;
          releasePlayerStation(exp, pState);
          sendJson(ws, { type: "sfx", k: "helm" });
          if (prevType === "helm") {
            sendJson(ws, { type: "toast", text: "🧭 Stepped off Helm — throttle, steering & strafe stay locked!", color: "#facc15" });
          }
          return;
        }

        const modUid = String(msg.modUid || "");
        const mod = (exp.blueprint.modules || []).find((m) => m.uid === modUid);
        if (!mod) return;
        const spec = PARTS[mod.partId];
        if (!spec || (spec.category !== "helm" && spec.category !== "cannon")) return;

        // Server-side proximity verification (must be standing close to that station!)
        const mp = getModulePos(mod);
        if (Math.hypot(pState.lx - mp.lx, pState.lz - mp.lz) > 6.8) {
          sendJson(ws, { type: "toast", text: "Walk closer to take control of that station!", color: "#f59e0b" });
          return;
        }

        const occupiedBy = exp.stationUsers.get(modUid);
        if (occupiedBy && occupiedBy !== s.id) {
          sendJson(ws, { type: "toast", text: "Another crew member is already using that station!", color: "#f59e0b" });
          return;
        }

        // Snap character neatly behind the Helm or Cannon
        exp.stationUsers.set(modUid, s.id);
        pState.stationUid = modUid;
        pState.stationType = spec.category;
        const rot = mod.rotRad || 0;
        // Stand slightly behind the module (+Z in module local)
        pState.lx = mp.lx + Math.sin(rot) * 1.15;
        pState.lz = mp.lz + Math.cos(rot) * 1.15;
        pState.yaw = rot;

        sendJson(ws, { type: "sfx", k: "helm" });
        sendJson(ws, {
          type: "toast",
          text: spec.category === "helm"
            ? "🧭 Controlling Helm — W/S: Power • A/D: Turn • Q/E: Strafe • X: Stop • [F]: Release"
            : `💥 Manning ${spec.name} — Aim & Left-Click to fire • [F]: Release`,
          color: "#4ade80"
        });
        return;
      }

      // FIRE MANNED DECK CANNON
      if (msg.type === "fire_cannon") {
        const exp = s.expId ? expeditions.get(s.expId) : null;
        if (!exp) return;
        const pState = exp.players.get(s.id);
        if (!pState || pState.stationType !== "cannon") return;
        const mod = (exp.blueprint.modules || []).find((m) => m.uid === pState.stationUid);
        if (!mod) return;
        const spec = PARTS[mod.partId];
        if (!spec) return;

        const now = Date.now();
        if (now - pState.lastFireAt < (spec.reloadSec || 2.5) * 1000) return;
        pState.lastFireAt = now;

        const mp = getModulePos(mod);
        broadcastExp(exp, {
          type: "cannon_fired",
          modUid: mod.uid,
          lx: mp.lx,
          ly: mp.ly + 1.4,
          lz: mp.lz,
          aimYaw: Number(msg.aimYaw) || 0,
          aimPitch: Number(msg.aimPitch) || 0
        });
        return;
      }

      if (msg.type === "return_hangar") {
        const exp = s.expId ? expeditions.get(s.expId) : null;
        if (exp) {
          const pState = exp.players.get(s.id);
          if (pState) releasePlayerStation(exp, pState);
          exp.players.delete(s.id);
          if (exp.players.size === 0) expeditions.delete(exp.id);
        }
        s.expId = null;
        sendJson(ws, { type: "hangar_enter" });
        sendProfileSync(s); sendPartySync(s);
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._odnrId);
      if (s) {
        if (s.expId) {
          const exp = expeditions.get(s.expId);
          if (exp) {
            const pState = exp.players.get(s.id);
            if (pState) releasePlayerStation(exp, pState);
            exp.players.delete(s.id);
            if (exp.players.size === 0) expeditions.delete(exp.id);
          }
        }
        leaveParty(s); sessions.delete(ws._odnrId); markDirty();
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
    if ((Date.now() - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(Date.now());
    if (saveDirty) await saveAllToDb();
  }, 30000);
}
