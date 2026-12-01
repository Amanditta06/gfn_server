// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// Solo/Squad Lobby (Up to 4) • Modular Walker Builder • Autonomous Helm
// Walkable Deck in Local Coordinates • PostgreSQL + Monthly Wipe (Paid-Safe)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  ODNR_CONFIG,
  PARTS,
  SCRAP_ORDER,
  createStarterBlueprint,
  computeWalkerStats,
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

function lerpAngle(a, b, t) {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

function emptyScraps() {
  const s = {};
  for (const k of SCRAP_ORDER) s[k] = 0;
  return s;
}

function starterUnlockedParts() {
  const bp = createStarterBlueprint();
  const set = new Set([bp.legsId]);
  for (const m of bp.modules) set.add(m.partId);
  return Array.from(set);
}

function createFreshProfile() {
  return {
    credits: 250,
    scraps: { metal: 20, wood: 14, plastic: 6, brass: 6, cores: 0 },
    unlockedParts: starterUnlockedParts(),
    blueprint: createStarterBlueprint(),
    stats: { expeditions: 0, extracted: 0 }
  };
}

// Reapplies any real-money (`paid: true`) entitlements after a monthly wipe
function reapplyPaidLedger(acc) {
  if (!acc || !Array.isArray(acc.paidLedger)) return;
  const p = acc.profile;
  for (const item of acc.paidLedger) {
    if (!item || !item.paid) continue;
    if (item.kind === "credits") {
      p.credits += Math.max(0, Number(item.amount) || 0);
    } else if (item.kind === "scrap" && p.scraps[item.key] !== undefined) {
      p.scraps[item.key] += Math.max(0, Number(item.qty) || 0);
    } else if (item.kind === "part" && PARTS[item.partId]) {
      if (!p.unlockedParts.includes(item.partId)) p.unlockedParts.push(item.partId);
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

function clampDeckCoords(lx, lz) {
  const halfW = (ODNR_CONFIG.deckCols * ODNR_CONFIG.deckTileSize) * 0.5 - 0.85;
  const halfD = (ODNR_CONFIG.deckRows * ODNR_CONFIG.deckTileSize) * 0.5 - 0.85;
  return {
    lx: Math.max(-halfW, Math.min(halfW, lx)),
    lz: Math.max(-halfD, Math.min(halfD, lz))
  };
}

export function attachODNR(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `ODNR-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();       // nameLower -> accountObj
  const sessions = new Map();       // sessionId -> sessionObj
  const parties = new Map();        // partyCode -> { code, leaderId, members: Set<sessionId>, expId: null }
  const expeditions = new Map();    // expId -> live expedition state

  let nextSessionId = 1;
  let nextExpSeq = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  // --- MONTHLY WIPE (PRESERVES PAID ITEMS) ---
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
      sendJson(s.ws, {
        type: "toast",
        text: "🏜 New Monthly Desert Season! Progress reset — all paid items were preserved.",
        color: "#facc15"
      });
      sendProfileSync(s);
      sendPartySync(s);
    }
    markDirty();
  }

  // --- POSTGRESQL PERSISTENCE ---
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const payload = {
        version: 1,
        seasonId,
        seasonSeed,
        seasonStartedAt,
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
          ? a.profile.unlockedParts
          : starterUnlockedParts();
        pr.blueprint = a.profile?.blueprint?.legsId ? a.profile.blueprint : createStarterBlueprint();
        pr.stats = Object.assign(base.stats, a.profile?.stats || {});

        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          paidLedger: Array.isArray(a.paidLedger) ? a.paidLedger : [],
          wasWiped: Boolean(a.wasWiped),
          profile: pr
        });
      }

      if ((now - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(now);
      console.log(`[ODNR] Loaded Season #${seasonId} (${accounts.size} outlaws).`);
    } catch (e) {
      console.error("[ODNR] DB load error:", e.message);
    }
  }

  if (db) setTimeout(() => loadAllFromDb(), 2400);

  // --- ISOLATED HTTP ROUTES (NO-STORE FOR CLEAN ITERATION) ---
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
      status: "ok",
      game: "Outlaw Desert: No Return",
      seasonId,
      seasonSeed,
      online: sessions.size,
      activeExpeditions: expeditions.size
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

  // --- PARTY / SQUAD MANAGEMENT (SOLO UP TO 4 PLAYERS) ---
  function getOrCreatePartyForSession(session) {
    if (session.partyCode && parties.has(session.partyCode)) {
      return parties.get(session.partyCode);
    }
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
        id: ms.id,
        name: ms.acc.name,
        isLeader: party.leaderId === ms.id,
        walkerName: ms.acc.profile.blueprint.name || "Walker",
        canDeploy: st.canDeploy,
        issues: st.issues
      });
    }
    const payload = {
      type: "party_sync",
      code: party.code,
      leaderId: party.leaderId,
      isLeader: party.leaderId === session.id,
      maxSize: ODNR_CONFIG.maxSquadSize,
      members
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
    if (party.members.size === 0) {
      parties.delete(party.code);
      return;
    }
    if (party.leaderId === session.id) {
      party.leaderId = party.members.values().next().value;
    }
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
      seasonId,
      daysUntilWipe: daysLeft,
      name: session.acc.name,
      credits: p.credits,
      scraps: p.scraps,
      unlockedParts: p.unlockedParts,
      blueprint: p.blueprint,
      walkerStats: stats,
      stats: p.stats
    });
  }

  // --- EXPEDITION INSTANCE & AUTONOMOUS WALKER SIMULATION ---
  function startExpeditionForParty(leaderSession) {
    const party = getOrCreatePartyForSession(leaderSession);
    if (party.leaderId !== leaderSession.id) {
      sendJson(leaderSession.ws, { type: "toast", text: "Only the squad leader can launch the expedition.", color: "#f59e0b" });
      return;
    }

    const bp = leaderSession.acc.profile.blueprint;
    const wStats = computeWalkerStats(bp);
    if (!wStats.canDeploy) {
      sendJson(leaderSession.ws, {
        type: "toast",
        text: `⚙ Walker not ready: ${wStats.issues[0]}`,
        color: "#ef4444"
      });
      return;
    }

    const expId = `exp_${nextExpSeq++}_${crypto.randomBytes(2).toString("hex")}`;
    const startX = (Math.random() - 0.5) * 260;
    const startZ = (Math.random() - 0.5) * 260;
    const startY = getDesertHeight(startX, startZ);

    const moduleHps = {};
    for (const m of (bp.modules || [])) {
      const spec = PARTS[m.partId];
      if (spec) moduleHps[m.uid] = spec.hp;
    }

    const exp = {
      id: expId,
      leaderId: leaderSession.id,
      blueprint: JSON.parse(JSON.stringify(bp)),
      moduleHps,
      walker: {
        x: startX,
        y: startY,
        z: startZ,
        yaw: -Math.PI * 0.5,
        throttle: 0,     // -1 (reverse), 0 (stop), 1..3 (cruise/full steam)
        helmAngle: 0,    // -1..+1 steering angle set at the Helm (Sea of Thieves style!)
        speed: 0,
        legPhase: 0
      },
      players: new Map() // sessionId -> { id, name, lx, ly, lz, yaw, spd, hp, weapon, onDeck }
    };

    expeditions.set(expId, exp);
    party.expId = expId;

    let slotIdx = 0;
    for (const mid of party.members) {
      const ms = sessions.get(mid);
      if (!ms) continue;
      ms.expId = expId;
      ms.acc.profile.stats.expeditions = (ms.acc.profile.stats.expeditions || 0) + 1;

      const offsetX = (slotIdx - 1.5) * 2.2;
      const offsetZ = 2.5;
      exp.players.set(ms.id, {
        id: ms.id,
        name: ms.acc.name,
        lx: offsetX,
        ly: 0,
        lz: offsetZ,
        yaw: 0,
        spd: 0,
        hp: 100,
        weapon: "sniper",
        onDeck: true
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
        text: `🏜 Deployed "${exp.blueprint.name}"! Set throttle & steering at the Helm [E], then walk the deck freely.`,
        color: "#facc15"
      });
    }
  }

  function serverTick() {
    if (expeditions.size === 0) {
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      return;
    }

    const dt = 1 / TICK_RATE;
    const halfWorld = ODNR_CONFIG.worldHalfSize - 25;

    for (const [expId, exp] of expeditions.entries()) {
      if (exp.players.size === 0) {
        expeditions.delete(expId);
        continue;
      }

      const w = exp.walker;
      const st = computeWalkerStats(exp.blueprint, exp.moduleHps);

      // 1. Autonomous Walker movement controlled by Helm throttle & steering angle
      const targetSpeed = (st.maxSpeed > 0 && w.throttle !== 0)
        ? (w.throttle / 3) * st.maxSpeed
        : 0;

      const accel = 14 * dt;
      if (Math.abs(targetSpeed - w.speed) <= accel) w.speed = targetSpeed;
      else w.speed += Math.sign(targetSpeed - w.speed) * accel;

      if (Math.abs(w.speed) > 0.35 && st.maxSpeed > 0) {
        const dirSign = w.speed >= 0 ? 1 : -1;
        w.yaw = wrapAngle(w.yaw + w.helmAngle * st.turnRate * dirSign * dt);
        w.x += Math.sin(w.yaw) * w.speed * dt;
        w.z += Math.cos(w.yaw) * w.speed * dt;

        const rDist = Math.hypot(w.x, w.z);
        if (rDist > halfWorld) {
          w.x = (w.x / rDist) * halfWorld;
          w.z = (w.z / rDist) * halfWorld;
        }
        w.legPhase += Math.abs(w.speed) * 0.24 * dt;
      }

      w.y = getDesertHeight(w.x, w.z);

      // 2. Update crew members in Walker-local coordinates (lx, lz) so they stay glued to the deck!
      const crewList = [];
      for (const [sid, pState] of exp.players.entries()) {
        const ms = sessions.get(sid);
        if (!ms) continue;

        const inp = ms.input || {};
        const fwd = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
        const strafe = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const spd = inp.sprint ? SPRINT_SPEED : WALK_SPEED;

        pState.spd = 0;
        if (fwd !== 0 || strafe !== 0) {
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len, ns = strafe / len;
          // Move relative to player's local yaw on deck
          const relAngle = (inp.localYaw || 0);
          const dx = Math.sin(relAngle) * nf + Math.cos(relAngle) * ns;
          const dz = Math.cos(relAngle) * nf - Math.sin(relAngle) * ns;
          pState.lx += dx * spd * dt;
          pState.lz += dz * spd * dt;
          pState.yaw = Math.atan2(dx, dz);
          pState.spd = spd;
        } else if (typeof inp.localYaw === "number") {
          pState.yaw = inp.localYaw;
        }

        const clamped = clampDeckCoords(pState.lx, pState.lz);
        pState.lx = clamped.lx;
        pState.lz = clamped.lz;
        pState.weapon = inp.weapon || pState.weapon;

        crewList.push({
          id: pState.id,
          name: pState.name,
          lx: Math.round(pState.lx * 100) / 100,
          lz: Math.round(pState.lz * 100) / 100,
          yaw: Math.round(pState.yaw * 1000) / 1000,
          spd: Math.round(pState.spd),
          hp: pState.hp,
          weapon: pState.weapon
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
          throttle: w.throttle,
          helmAngle: Math.round(w.helmAngle * 100) / 100,
          speed: Math.round(w.speed * 10) / 10,
          legPhase: Math.round(w.legPhase * 1000) / 1000
        },
        smokeColor: st.smokeColor,
        maxSpeed: st.maxSpeed,
        canDeploy: st.canDeploy,
        issues: st.issues,
        nearExtraction,
        crew: crewList
      };

      for (const sid of exp.players.keys()) {
        const ms = sessions.get(sid);
        if (ms) sendJson(ms.ws, frameMsg);
      }
    }
  }

  function ensureLoop() {
    if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS);
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        leaveParty(oldS);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid,
      ws,
      acc,
      partyCode: null,
      expId: null,
      input: { up: false, down: false, left: false, right: false, sprint: false, localYaw: 0, weapon: "sniper" }
    };

    ws._odnrId = sid;
    sessions.set(sid, session);
    getOrCreatePartyForSession(session);

    sendJson(ws, { type: "auth_ok", name: acc.name });
    sendProfileSync(session);
    sendPartySync(session);

    if (acc.wasWiped) {
      acc.wasWiped = false;
      sendJson(ws, { type: "toast", text: "🏜 Monthly desert reset completed — all paid items preserved!", color: "#facc15" });
    }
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

        const acc = {
          name, nameLower: key, passHash: hashPassword(key, password),
          paidLedger: [], wasWiped: false, profile: createFreshProfile()
        };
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

      // --- HANGAR: SQUAD LOBBY (SOLO OR UP TO 3 FRIENDS) ---
      if (msg.type === "join_party") {
        const code = String(msg.code || "").trim().toUpperCase();
        const targetParty = parties.get(code);
        if (!targetParty) { sendJson(ws, { type: "toast", text: "❌ Squad code not found.", color: "#ef4444" }); return; }
        if (targetParty.members.size >= ODNR_CONFIG.maxSquadSize) { sendJson(ws, { type: "toast", text: "❌ Squad is full (max 4 outlaws).", color: "#ef4444" }); return; }
        if (targetParty.expId) { sendJson(ws, { type: "toast", text: "⚠ That squad is already out in the desert.", color: "#f59e0b" }); return; }

        leaveParty(s);
        targetParty.members.add(s.id);
        s.partyCode = code;
        for (const mid of targetParty.members) {
          const ms = sessions.get(mid);
          if (ms) sendPartySync(ms);
        }
        sendJson(ws, { type: "toast", text: `🤝 Joined squad [${code}]!`, color: "#4ade80" });
        return;
      }

      if (msg.type === "new_party") {
        leaveParty(s);
        getOrCreatePartyForSession(s);
        sendPartySync(s);
        sendJson(ws, { type: "toast", text: "🚩 Created a new solo/squad lobby.", color: "#38bdf8" });
        return;
      }

      // --- HANGAR: CRAFT & BUILD MODULAR WALKER ---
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
        sendPartySync(s);
        return;
      }

      if (msg.type === "save_blueprint") {
        const incoming = msg.blueprint;
        if (!incoming || typeof incoming !== "object") return;
        const legsId = (PARTS[incoming.legsId] && PARTS[incoming.legsId].slot === "legs")
          ? incoming.legsId
          : "legs_common";
        if (!p.unlockedParts.includes(legsId)) return;

        const cleanMods = [];
        const occupied = new Set();
        const rawMods = Array.isArray(incoming.modules) ? incoming.modules : [];
        for (let i = 0; i < rawMods.length && i < 28; i++) {
          const m = rawMods[i];
          const spec = PARTS[m?.partId];
          if (!spec || spec.slot !== "deck" || !p.unlockedParts.includes(m.partId)) continue;
          const gx = parseInt(m.gx, 10), gz = parseInt(m.gz, 10);
          if (!Number.isInteger(gx) || !Number.isInteger(gz)) continue;
          if (gx < 0 || gx >= ODNR_CONFIG.deckCols || gz < 0 || gz >= ODNR_CONFIG.deckRows) continue;
          const key = `${gx},${gz}`;
          if (occupied.has(key)) continue;
          occupied.add(key);
          cleanMods.push({
            uid: sanitizeText(m.uid || `mod_${i}`, 24) || `mod_${i}`,
            partId: m.partId,
            gx,
            gz,
            rot: (parseInt(m.rot, 10) || 0) % 4
          });
        }

        p.blueprint = {
          name: sanitizeText(incoming.name || p.blueprint.name || "Desert Walker", 24) || "Desert Walker",
          legsId,
          modules: cleanMods
        };
        markDirty();
        sendJson(ws, { type: "sfx", k: "craft" });
        sendJson(ws, { type: "toast", text: "⚙ Walker configuration saved!", color: "#facc15" });
        sendProfileSync(s);
        sendPartySync(s);
        return;
      }

      if (msg.type === "deploy_expedition") {
        startExpeditionForParty(s);
        ensureLoop();
        return;
      }

      // --- EXPEDITION: WALKABLE DECK INPUT & AUTONOMOUS HELM ---
      if (msg.type === "exp_input") {
        s.input = {
          up: Boolean(msg.up),
          down: Boolean(msg.down),
          left: Boolean(msg.left),
          right: Boolean(msg.right),
          sprint: Boolean(msg.sprint),
          localYaw: typeof msg.localYaw === "number" && Number.isFinite(msg.localYaw) ? msg.localYaw : 0,
          weapon: String(msg.weapon || "sniper")
        };
        return;
      }

      if (msg.type === "set_helm") {
        const exp = s.expId ? expeditions.get(s.expId) : null;
        if (!exp) return;
        const thr = Math.max(-1, Math.min(3, parseInt(msg.throttle, 10) || 0));
        const ang = Math.max(-1, Math.min(1, Number(msg.helmAngle) || 0));
        exp.walker.throttle = thr;
        exp.walker.helmAngle = Math.round(ang * 20) / 20;
        sendJson(ws, { type: "sfx", k: "helm" });
        return;
      }

      if (msg.type === "return_hangar") {
        const exp = s.expId ? expeditions.get(s.expId) : null;
        if (exp) {
          if (exp.walker.speed > 4 && Math.hypot(exp.walker.x, exp.walker.z) > ODNR_CONFIG.extractionRadius) {
            sendJson(ws, { type: "toast", text: "⚠ Stop the Walker at the Helm [0] before returning to Hangar mid-dune!", color: "#f59e0b" });
            return;
          }
          exp.players.delete(s.id);
          if (exp.players.size === 0) expeditions.delete(exp.id);
        }
        s.expId = null;
        sendJson(ws, { type: "hangar_enter" });
        sendProfileSync(s);
        sendPartySync(s);
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._odnrId);
      if (s) {
        if (s.expId) {
          const exp = expeditions.get(s.expId);
          if (exp) {
            exp.players.delete(s.id);
            if (exp.players.size === 0) expeditions.delete(exp.id);
          }
        }
        leaveParty(s);
        sessions.delete(ws._odnrId);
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
    if ((Date.now() - seasonStartedAt) >= SEASON_MS) performMonthlyWipe(Date.now());
    if (saveDirty) await saveAllToDb();
  }, 30000);
}
