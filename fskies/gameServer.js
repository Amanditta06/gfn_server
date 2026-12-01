// =========================================================================
// fskies/gameServer.js — Frontierless Skies Server (ES Module)
// Procedural Universe • Deformable Planet Terrain • Monthly Wipe (Paid-Safe)
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  FSKIES_CONFIG,
  ELEMENTS,
  ELEMENT_ORDER,
  SHIP_REPAIRS,
  SHIP_UPGRADES,
  SUIT_COSMETICS,
  QUESTS,
  generateGalaxySystems,
  generatePlanetData,
  getEffectivePlanetHeight,
  generatePlanetNodes,
  generatePlanetFaunaSpawns
} from "./universeGen.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "FSKIES_SEASON_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 24;
const SPRINT_SPEED = 38;
const DAY_CYCLE_MS = 20 * 60 * 1000;
const SEASON_MS = FSKIES_CONFIG.seasonDurationDays * 24 * 60 * 60 * 1000;
const NODE_RESPAWN_MS = 180 * 1000; // Depleted surface nodes regenerate after 3 min

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "universeGen.js",
  "clientNet.js",
  "clientWorld.js",
  "clientMain.js",
  "clientSpace.js",
  "clientGalaxyMap.js",
  "clientBuild.js"
]);

function sanitizeText(str, maxLen) {
  return String(str || "").replace(/[<>&"'|]/g, "").trim().slice(0, maxLen);
}

function hashPassword(nameLower, rawPass) {
  return crypto
    .createHash("sha256")
    .update(`${nameLower}|${String(rawPass || "")}|FSKIES_AUTH_V1`)
    .digest("hex");
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getTimeOfDay(now = Date.now()) {
  return Math.round(((now % DAY_CYCLE_MS) / DAY_CYCLE_MS) * 10000) / 10000;
}

function defaultSuit() {
  return {
    helmet: "dome",
    suitStyle: "standard",
    suitColor: SUIT_COSMETICS.suitColors[0],
    visorColor: SUIT_COSMETICS.visorColors[0],
    accentColor: SUIT_COSMETICS.accentColors[0]
  };
}

function normalizeSuit(raw) {
  const def = defaultSuit();
  if (!raw || typeof raw !== "object") return def;
  return {
    helmet: SUIT_COSMETICS.helmets.some((h) => h.id === raw.helmet) ? raw.helmet : def.helmet,
    suitStyle: SUIT_COSMETICS.suitStyles.some((s) => s.id === raw.suitStyle) ? raw.suitStyle : def.suitStyle,
    suitColor: SUIT_COSMETICS.suitColors.includes(raw.suitColor) ? raw.suitColor : def.suitColor,
    visorColor: SUIT_COSMETICS.visorColors.includes(raw.visorColor) ? raw.visorColor : def.visorColor,
    accentColor: SUIT_COSMETICS.accentColors.includes(raw.accentColor) ? raw.accentColor : def.accentColor
  };
}

function emptyInventory() {
  const inv = {};
  for (const sym of ELEMENT_ORDER) inv[sym] = 0;
  return inv;
}

function createFreshProfile() {
  return {
    galaxy: FSKIES_CONFIG.startGalaxy,
    systemId: "G1-S0",
    planetIdx: 0,
    inSpace: false,
    credits: 0,
    hp: FSKIES_CONFIG.maxHealth,
    shield: FSKIES_CONFIG.maxShield,
    battery: FSKIES_CONFIG.maxBattery,
    inv: emptyInventory(),
    bioGoods: {},         // produceName -> { qty, unitValue }
    keycards: 0,          // Rare pirate drop for Phase 3 station takeover
    ship: {
      repairs: { thrusters: false, hull: false, pulse: false, hyperdrive: false },
      fuel: 20,
      hyperdriveLevel: 0,
      fuelTankLevel: 0,
      x: 0,
      z: 0
    },
    completedQuests: [],
    stats: { recharges: 0, systemsClaimed: 0, mined: 0, creaturesFed: 0 },
    pos: { x: 10, z: 20, yaw: -Math.PI * 0.5 }
  };
}

// Reapplies any real-money (`paid: true`) entitlements after a monthly universe wipe
function reapplyPaidLedger(acc) {
  if (!acc || !Array.isArray(acc.paidLedger)) return;
  const p = acc.profile;
  for (const item of acc.paidLedger) {
    if (!item || !item.paid) continue;
    if (item.kind === "credits") {
      p.credits += Math.max(0, Number(item.amount) || 0);
    } else if (item.kind === "element" && p.inv[item.symbol] !== undefined) {
      p.inv[item.symbol] += Math.max(0, Number(item.qty) || 0);
    } else if (item.kind === "upgrade" && item.key === "fuelTank") {
      p.ship.fuelTankLevel = Math.max(p.ship.fuelTankLevel, Number(item.level) || 0);
    } else if (item.kind === "upgrade" && item.key === "hyperdrive") {
      p.ship.hyperdriveLevel = Math.max(p.ship.hyperdriveLevel, Number(item.level) || 0);
    }
  }
}

function hasElementCost(inv, cost) {
  for (const [sym, qty] of Object.entries(cost || {})) {
    if ((inv[sym] || 0) < qty) return false;
  }
  return true;
}

function spendElementCost(inv, cost) {
  for (const [sym, qty] of Object.entries(cost || {})) {
    inv[sym] = Math.max(0, (inv[sym] || 0) - qty);
  }
}

function formatMissingCost(inv, cost) {
  const miss = [];
  for (const [sym, qty] of Object.entries(cost || {})) {
    const have = inv[sym] || 0;
    if (have < qty) miss.push(`${sym} (${have}/${qty})`);
  }
  return miss.join(", ");
}

export function attachFSKIES(app, server, db = null) {
  let seasonId = 1;
  let seasonSeed = `FSKIES-S1-${new Date().getUTCFullYear()}-${new Date().getUTCMonth() + 1}`;
  let seasonStartedAt = Date.now();

  const accounts = new Map();        // nameLower -> { name, nameLower, passHash, suit, paidLedger, profile }
  const planetStorage = new Map();   // planetKey -> { terrainDeltas: {}, blocks: [] }
  const planetRuntimes = new Map();  // planetKey -> live runtime (nodes, creatures, storm, players)
  const claimedSystems = new Map();  // systemKey -> { ownerKey, ownerName, claimedAt }
  const sessions = new Map();        // sessionId -> live player session

  let nextSessionId = 1;
  let saveDirty = false;
  let saveInFlight = false;
  let loopTimer = null;

  function markDirty() { saveDirty = true; }
  function sendJson(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  // --- MONTHLY UNIVERSE WIPE (PRESERVES PAID ITEMS & SUIT COSMETICS) ---
  function performMonthlyWipe(now = Date.now()) {
    seasonId++;
    seasonSeed = `FSKIES-S${seasonId}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    seasonStartedAt = now;
    planetStorage.clear();
    planetRuntimes.clear();
    claimedSystems.clear();

    for (const acc of accounts.values()) {
      acc.profile = createFreshProfile();
      reapplyPaidLedger(acc);
      acc.wasWiped = true;
    }

    for (const s of sessions.values()) {
      sendJson(s.ws, {
        type: "toast",
        text: "🌌 Monthly Frontier Wipe complete! New procedural galaxies generated — your paid items & suit were preserved.",
        color: "#38bdf8"
      });
      placeSessionOnPlanet(s, s.acc.profile.galaxy, s.acc.profile.systemId, s.acc.profile.planetIdx, true);
    }
    markDirty();
    console.log(`[FSKIES] Monthly universe wipe executed. New seed: ${seasonSeed}`);
  }

  // --- POSTGRESQL PERSISTENCE ---
  async function saveAllToDb() {
    if (!db || saveInFlight) return;
    saveDirty = false;
    saveInFlight = true;
    try {
      const pStates = {};
      for (const [k, st] of planetStorage.entries()) {
        if (Object.keys(st.terrainDeltas || {}).length > 0 || (st.blocks && st.blocks.length > 0)) {
          pStates[k] = st;
        }
      }
      const payload = {
        version: 1,
        seasonId,
        seasonSeed,
        seasonStartedAt,
        accounts: Array.from(accounts.values()),
        planetStates: pStates,
        claimedSystems: Object.fromEntries(claimedSystems.entries())
      };
      await db.query(
        `INSERT INTO kvstore (id, value) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value`,
        [DB_KEY, JSON.stringify(payload)]
      );
    } catch (e) {
      console.error("[FSKIES] DB save error:", e.message);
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
        pr.inv = Object.assign(emptyInventory(), a.profile?.inv || {});
        pr.bioGoods = (a.profile?.bioGoods && typeof a.profile.bioGoods === "object") ? a.profile.bioGoods : {};
        pr.ship = Object.assign(base.ship, a.profile?.ship || {});
        pr.ship.repairs = Object.assign(base.ship.repairs, a.profile?.ship?.repairs || {});
        pr.stats = Object.assign(base.stats, a.profile?.stats || {});
        pr.pos = Object.assign(base.pos, a.profile?.pos || {});
        pr.completedQuests = Array.isArray(a.profile?.completedQuests) ? a.profile.completedQuests : [];

        accounts.set(a.nameLower, {
          name: a.name,
          nameLower: a.nameLower,
          passHash: a.passHash,
          suit: normalizeSuit(a.suit),
          paidLedger: Array.isArray(a.paidLedger) ? a.paidLedger : [],
          wasWiped: Boolean(a.wasWiped),
          profile: pr
        });
      }

      planetStorage.clear();
      for (const [k, st] of Object.entries(parsed.planetStates || {})) {
        planetStorage.set(k, {
          terrainDeltas: (st && st.terrainDeltas) ? st.terrainDeltas : {},
          blocks: Array.isArray(st?.blocks) ? st.blocks : []
        });
      }

      claimedSystems.clear();
      for (const [k, v] of Object.entries(parsed.claimedSystems || {})) {
        claimedSystems.set(k, v);
      }

      if ((now - seasonStartedAt) >= SEASON_MS) {
        performMonthlyWipe(now);
      }
      console.log(`[FSKIES] Loaded Season #${seasonId} (${accounts.size} astronauts, ${planetStorage.size} modified planets).`);
    } catch (e) {
      console.error("[FSKIES] DB load error:", e.message);
    }
  }

  if (db) {
    setTimeout(() => loadAllFromDb(), 2200);
  }

  // --- ISOLATED HTTP ROUTES FOR MODULAR CLIENT FILES ---
  app.get("/fskies", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/fskies/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
  app.get("/fskies/health", (req, res) => {
    res.json({
      status: "ok",
      game: "Frontierless Skies",
      seasonId,
      seasonSeed,
      online: sessions.size,
      totalAstronauts: accounts.size,
      activePlanets: planetRuntimes.size,
      tod: getTimeOfDay()
    });
  });
  app.get("/fskies/:file", (req, res) => {
    const file = String(req.params.file || "");
    if (!ALLOWED_CLIENT_FILES.has(file)) return res.status(404).end();
    res.sendFile(path.join(__dirname, file));
  });

  // --- SAFE MULTI-PATH WEBSOCKET UPGRADE ROUTING (COEXISTS WITH /sc2d/ws & /wfs/ws) ---
  const wss = new WebSocketServer({ noServer: true });
  setImmediate(() => {
    const existing = server.listeners("upgrade").slice();
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (pathname === "/fskies/ws") {
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
        return;
      }
      for (const fn of existing) fn.call(server, req, socket, head);
    });
  });

  // --- PLANET RUNTIME MANAGEMENT ---
  function getPlanetStorage(planetKey) {
    let st = planetStorage.get(planetKey);
    if (!st) {
      st = { terrainDeltas: {}, blocks: [] };
      planetStorage.set(planetKey, st);
    }
    return st;
  }

  function getOrCreatePlanetRuntime(galaxy, systemId, planetIdx) {
    const key = `${galaxy}|${systemId}|${planetIdx}`;
    let rt = planetRuntimes.get(key);
    if (rt) return rt;

    const planet = generatePlanetData(seasonSeed, galaxy, systemId, planetIdx);
    const storage = getPlanetStorage(key);
    const rawNodes = generatePlanetNodes(planet);
    const nodesMap = new Map();
    for (const n of rawNodes) {
      nodesMap.set(n.id, { ...n, maxHp: n.hp, depletedAt: 0 });
    }

    const rawCreatures = generatePlanetFaunaSpawns(planet);
    const speciesById = new Map(planet.species.map((sp) => [sp.id, sp]));
    const creatures = new Map();
    for (const c of rawCreatures) {
      const sp = speciesById.get(c.speciesId);
      creatures.set(c.id, {
        id: c.id,
        speciesId: c.speciesId,
        x: c.x, z: c.z,
        tx: c.x, tz: c.z,
        yaw: Math.random() * Math.PI * 2,
        hp: 100,
        hostile: Boolean(sp && sp.hostile),
        fedCount: 0,
        fedUntil: 0,
        nextMoveAt: Date.now() + 1000 + Math.random() * 4000,
        lastAttackAt: 0
      });
    }

    const now = Date.now();
    rt = {
      key,
      planet,
      storage,
      nodes: nodesMap,
      creatures,
      nextCreatureSeq: rawCreatures.length + 1,
      players: new Set(),
      stormActive: false,
      stormEndsAt: 0,
      nextStormAt: now + (75 + Math.random() * 90) * 1000
    };
    planetRuntimes.set(key, rt);
    return rt;
  }

  function broadcastToPlanet(rt, obj, excludeSessionId = null) {
    const raw = JSON.stringify(obj);
    for (const sid of rt.players) {
      if (sid === excludeSessionId) continue;
      const peer = sessions.get(sid);
      if (peer && peer.ws && peer.ws.readyState === 1) peer.ws.send(raw);
    }
  }

  function evaluateQuests(session) {
    const p = session.acc.profile;
    let changed = false;
    for (const q of QUESTS) {
      if (p.completedQuests.includes(q.id)) continue;
      if (q.check(p)) {
        p.completedQuests.push(q.id);
        p.credits += q.rewardCredits || 0;
        changed = true;
        sendJson(session.ws, { type: "sfx", k: "quest" });
        sendJson(session.ws, {
          type: "toast",
          text: `✅ Quest Complete: ${q.title} (+${q.rewardCredits} Credits)`,
          color: "#4ade80"
        });
      }
    }
    if (changed) markDirty();
  }

  function sendProfileSync(session) {
    const p = session.acc.profile;
    const rt = session.planetRt;
    const daysLeft = Math.max(0, Math.ceil((seasonStartedAt + SEASON_MS - Date.now()) / 86400000));
    sendJson(session.ws, {
      type: "profile_sync",
      seasonId,
      seasonSeed,
      daysUntilWipe: daysLeft,
      galaxy: p.galaxy,
      systemId: p.systemId,
      planetIdx: p.planetIdx,
      credits: p.credits,
      hp: Math.round(p.hp),
      shield: Math.round(p.shield),
      battery: Math.round(p.battery),
      inv: p.inv,
      bioGoods: p.bioGoods,
      keycards: p.keycards,
      ship: p.ship,
      suit: session.acc.suit,
      completedQuests: p.completedQuests,
      stats: p.stats,
      stormActive: rt ? rt.stormActive : false,
      paidCount: (session.acc.paidLedger || []).length
    });
  }

  function placeSessionOnPlanet(session, galaxy, systemId, planetIdx, resetToCrash = false) {
    if (session.planetRt) {
      session.planetRt.players.delete(session.id);
      if (session.planetRt.players.size === 0) {
        planetRuntimes.delete(session.planetRt.key);
      }
    }

    const p = session.acc.profile;
    p.galaxy = galaxy;
    p.systemId = systemId;
    p.planetIdx = planetIdx;
    p.inSpace = false;

    const rt = getOrCreatePlanetRuntime(galaxy, systemId, planetIdx);
    rt.players.add(session.id);
    session.planetRt = rt;

    if (resetToCrash) {
      session.x = 10; session.z = 20; session.yaw = -Math.PI * 0.5;
    } else {
      session.x = Number.isFinite(p.pos?.x) ? p.pos.x : 10;
      session.z = Number.isFinite(p.pos?.z) ? p.pos.z : 20;
      session.yaw = Number.isFinite(p.pos?.yaw) ? p.pos.yaw : -Math.PI * 0.5;
    }
    session.y = getEffectivePlanetHeight(rt.planet, rt.storage.terrainDeltas, session.x, session.z);

    const systems = generateGalaxySystems(seasonSeed, galaxy);
    const curSys = systems.find((sy) => sy.id === systemId) || systems[0];

    const activeNodes = [];
    for (const n of rt.nodes.values()) {
      if (n.depletedAt === 0) activeNodes.push({ id: n.id, kind: n.kind, element: n.element, x: n.x, z: n.z, scale: n.scale, color: n.color, hp: n.hp, maxHp: n.maxHp });
    }

    sendJson(session.ws, {
      type: "planet_enter",
      seasonSeed,
      system: curSys,
      planet: rt.planet,
      terrainDeltas: rt.storage.terrainDeltas,
      blocks: rt.storage.blocks,
      nodes: activeNodes,
      stormActive: rt.stormActive
    });
    sendProfileSync(session);
  }

  // --- MAIN 20Hz SIMULATION LOOP ---
  function serverTick() {
    if (sessions.size === 0) {
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      return;
    }

    const now = Date.now();
    const dt = 1 / TICK_RATE;
    const half = FSKIES_CONFIG.planetHalfSize - 8;

    // 1. Update each active planet runtime (storms, node respawn, procedural fauna AI)
    for (const rt of planetRuntimes.values()) {
      if (rt.players.size === 0) { planetRuntimes.delete(rt.key); continue; }

      // Random planetary storms
      if (!rt.stormActive && now >= rt.nextStormAt) {
        if (Math.random() <= rt.planet.stormChance) {
          rt.stormActive = true;
          rt.stormEndsAt = now + (32 + Math.random() * 28) * 1000;
          broadcastToPlanet(rt, {
            type: "storm_state",
            active: true,
            hazard: rt.planet.biome.hazard
          });
          broadcastToPlanet(rt, {
            type: "toast",
            text: `🌩 WARNING: ${rt.planet.biome.hazard} incoming! Recharge shield with Oxygen [O] or shelter near your ship!`,
            color: "#f97316"
          });
        } else {
          rt.nextStormAt = now + (65 + Math.random() * 75) * 1000;
        }
      } else if (rt.stormActive && now >= rt.stormEndsAt) {
        rt.stormActive = false;
        rt.nextStormAt = now + (95 + Math.random() * 90) * 1000;
        broadcastToPlanet(rt, { type: "storm_state", active: false, hazard: rt.planet.biome.hazard });
        broadcastToPlanet(rt, { type: "toast", text: "☀ Atmospheric storm cleared.", color: "#4ade80" });
      }

      // Respawn depleted nodes periodically
      for (const n of rt.nodes.values()) {
        if (n.depletedAt > 0 && (now - n.depletedAt) >= NODE_RESPAWN_MS) {
          n.depletedAt = 0;
          n.hp = n.maxHp;
          broadcastToPlanet(rt, {
            type: "node_update",
            node: { id: n.id, kind: n.kind, element: n.element, x: n.x, z: n.z, scale: n.scale, color: n.color, hp: n.hp, maxHp: n.maxHp, alive: true }
          });
        }
      }

      // Procedural Fauna wandering + hostile pursuit
      for (const c of rt.creatures.values()) {
        if (c.hp <= 0) continue;

        let targetPlayer = null;
        if (c.hostile) {
          let bestD = 42;
          for (const sid of rt.players) {
            const ps = sessions.get(sid);
            if (!ps || ps.acc.profile.hp <= 0) continue;
            const d = Math.hypot(ps.x - c.x, ps.z - c.z);
            if (d < bestD) { bestD = d; targetPlayer = ps; }
          }
        }

        if (targetPlayer) {
          c.tx = targetPlayer.x; c.tz = targetPlayer.z;
          const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
          if (d > 5.5) {
            const spd = 16;
            c.x += (dx / d) * spd * dt;
            c.z += (dz / d) * spd * dt;
            c.yaw = Math.atan2(dz, dx);
          } else if (now - c.lastAttackAt > 1400) {
            c.lastAttackAt = now;
            const prof = targetPlayer.acc.profile;
            if (prof.shield > 0) prof.shield = Math.max(0, prof.shield - 12);
            else prof.hp = Math.max(0, prof.hp - 12);
            targetPlayer.profileDirty = true;
            sendJson(targetPlayer.ws, { type: "sfx", k: "hit" });
          }
        } else {
          if (now >= c.nextMoveAt) {
            c.nextMoveAt = now + 3500 + Math.random() * 5500;
            const ang = Math.random() * Math.PI * 2;
            const dist = 12 + Math.random() * 28;
            c.tx = Math.max(-half + 15, Math.min(half - 15, c.x + Math.cos(ang) * dist));
            c.tz = Math.max(-half + 15, Math.min(half - 15, c.z + Math.sin(ang) * dist));
          }
          const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
          if (d > 1.5) {
            const spd = 7.5;
            c.x += (dx / d) * spd * dt;
            c.z += (dz / d) * spd * dt;
            c.yaw = Math.atan2(dz, dx);
          }
        }
      }
    }

    // 2. Update astronaut movement, storm shield drain & stream frames
    for (const s of sessions.values()) {
      const rt = s.planetRt;
      if (!rt) continue;
      const p = s.acc.profile;

      const fwd = (s.input.up ? 1 : 0) - (s.input.down ? 1 : 0);
      const strafe = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);
      const speed = s.input.sprint ? SPRINT_SPEED : WALK_SPEED;

      s.moveSpeed = 0;
      if (fwd !== 0 || strafe !== 0) {
        const len = Math.hypot(fwd, strafe);
        const nf = fwd / len, ns = strafe / len;
        const ca = s.input.camAngle;
        const dx = Math.cos(ca) * nf - Math.sin(ca) * ns;
        const dz = Math.sin(ca) * nf + Math.cos(ca) * ns;
        s.x = Math.max(-half, Math.min(half, s.x + dx * speed * dt));
        s.z = Math.max(-half, Math.min(half, s.z + dz * speed * dt));
        s.yaw = Math.atan2(dz, dx);
        s.moveSpeed = speed;

        // Soft push-out around crashed starship hull at (0, 0)
        const dShip = Math.hypot(s.x, s.z);
        if (dShip < 10.5 && dShip > 0.01) {
          s.x = (s.x / dShip) * 10.5;
          s.z = (s.z / dShip) * 10.5;
        }

        p.pos = { x: Math.round(s.x * 10) / 10, z: Math.round(s.z * 10) / 10, yaw: Math.round(s.yaw * 1000) / 1000 };
      } else {
        s.yaw = s.input.camAngle;
      }

      s.y = getEffectivePlanetHeight(rt.planet, rt.storage.terrainDeltas, s.x, s.z);

      // Storm hazard drain vs. gentle shield recharge in calm weather or next to ship!
      const nearShipShelter = Math.hypot(s.x, s.z) <= 18;
      if (rt.stormActive && !nearShipShelter) {
        const drain = (rt.planet.biome.stormDrain || 3.5) * dt;
        if (p.shield > 0) p.shield = Math.max(0, p.shield - drain);
        else p.hp = Math.max(0, p.hp - drain * 0.85);
      } else {
        if (p.shield < FSKIES_CONFIG.maxShield) p.shield = Math.min(FSKIES_CONFIG.maxShield, p.shield + (nearShipShelter ? 12 : 4.5) * dt);
        if (p.hp < FSKIES_CONFIG.maxHealth && !rt.stormActive) p.hp = Math.min(FSKIES_CONFIG.maxHealth, p.hp + 1.5 * dt);
      }

      // Emergency revival back at crash ship if HP hits 0
      if (p.hp <= 0) {
        p.hp = FSKIES_CONFIG.maxHealth;
        p.shield = FSKIES_CONFIG.maxShield;
        s.x = 10; s.z = 20;
        sendJson(s.ws, { type: "toast", text: "⚠ Emergency suit teleport activated — revived at your starship!", color: "#f87171" });
        s.profileDirty = true;
      }

      // Build nearby peers & creatures for this player's frame
      const peers = [];
      for (const peerId of rt.players) {
        if (peerId === s.id) continue;
        const op = sessions.get(peerId);
        if (!op) continue;
        peers.push({
          id: op.id, n: op.acc.name,
          x: Math.round(op.x * 10) / 10,
          y: Math.round(op.y * 10) / 10,
          z: Math.round(op.z * 10) / 10,
          a: Math.round(op.yaw * 1000) / 1000,
          spd: Math.round(op.moveSpeed),
          suit: op.acc.suit
        });
      }

      const creaturesOut = [];
      for (const c of rt.creatures.values()) {
        if (c.hp <= 0) continue;
        const cy = getEffectivePlanetHeight(rt.planet, rt.storage.terrainDeltas, c.x, c.z);
        creaturesOut.push({
          id: c.id, sp: c.speciesId,
          x: Math.round(c.x * 10) / 10,
          y: Math.round(cy * 10) / 10,
          z: Math.round(c.z * 10) / 10,
          a: Math.round(c.yaw * 1000) / 1000,
          hp: Math.round(c.hp),
          fed: c.fedUntil > now ? 1 : 0
        });
      }

      sendJson(s.ws, {
        type: "frame",
        tod: getTimeOfDay(now),
        x: Math.round(s.x * 10) / 10,
        y: Math.round(s.y * 10) / 10,
        z: Math.round(s.z * 10) / 10,
        a: Math.round(s.yaw * 1000) / 1000,
        spd: Math.round(s.moveSpeed),
        hp: Math.round(p.hp),
        sh: Math.round(p.shield),
        bat: Math.round(p.battery),
        storm: rt.stormActive ? 1 : 0,
        peers,
        creatures: creaturesOut
      });

      if (s.profileDirty) {
        s.profileDirty = false;
        sendProfileSync(s);
      }
    }
  }

  function ensureLoop() {
    if (!loopTimer) loopTimer = setInterval(serverTick, TICK_MS);
  }

  function spawnSession(ws, acc) {
    for (const [oldId, oldS] of sessions.entries()) {
      if (oldS.acc.nameLower === acc.nameLower) {
        if (oldS.planetRt) oldS.planetRt.players.delete(oldId);
        sessions.delete(oldId);
        try { oldS.ws.close(4001, "Signed in elsewhere"); } catch (e) {}
      }
    }

    const sid = String(nextSessionId++);
    const session = {
      id: sid, ws, acc,
      planetRt: null,
      x: acc.profile.pos?.x || 10,
      y: 0,
      z: acc.profile.pos?.z || 20,
      yaw: acc.profile.pos?.yaw || -Math.PI * 0.5,
      moveSpeed: 0,
      profileDirty: false,
      lastMineAt: 0,
      lastTerrainAt: 0,
      lastBlasterAt: 0,
      input: { up: false, down: false, left: false, right: false, sprint: false, camAngle: -Math.PI * 0.5 }
    };

    ws._fskiesId = sid;
    sessions.set(sid, session);
    ensureLoop();

    sendJson(ws, { type: "auth_ok", name: acc.name, isNew: Boolean(acc.isFirstJoin) });
    acc.isFirstJoin = false;

    placeSessionOnPlanet(session, acc.profile.galaxy, acc.profile.systemId, acc.profile.planetIdx, false);

    if (acc.wasWiped) {
      acc.wasWiped = false;
      sendJson(ws, {
        type: "toast",
        text: "🌌 New Frontier Season started! All worlds regenerated — your paid items were preserved.",
        color: "#38bdf8"
      });
    }
  }

  // --- WEBSOCKET CONNECTION HANDLERS ---
  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    sendJson(ws, { type: "welcome", seasonId, tod: getTimeOfDay() });

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === "register") {
        const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
        if (name.length < 3) { sendJson(ws, { type: "auth_error", message: "Callsign must be at least 3 characters." }); return; }
        if (password.length < 4 || password.length > 32) { sendJson(ws, { type: "auth_error", message: "Password must be 4–32 characters." }); return; }
        const key = name.toLowerCase();
        if (accounts.has(key)) { sendJson(ws, { type: "auth_error", message: "That callsign is already registered. Switch to Sign In." }); return; }

        const acc = {
          name, nameLower: key, passHash: hashPassword(key, password),
          suit: defaultSuit(), paidLedger: [], wasWiped: false, isFirstJoin: true,
          profile: createFreshProfile()
        };
        accounts.set(key, acc); markDirty(); saveAllToDb();
        spawnSession(ws, acc);
        return;
      }

      if (msg.type === "login") {
        const name = sanitizeText(msg.name, 18), password = String(msg.password || "").trim();
        const key = name.toLowerCase(), acc = accounts.get(key);
        if (!acc) { sendJson(ws, { type: "auth_error", message: "Callsign not found. Select New Explorer to register." }); return; }
        if (acc.passHash !== hashPassword(key, password)) { sendJson(ws, { type: "auth_error", message: "Incorrect password." }); return; }
        spawnSession(ws, acc);
        return;
      }

      const s = sessions.get(ws._fskiesId);
      if (!s || !s.planetRt) return;
      const p = s.acc.profile;
      const rt = s.planetRt;
      const now = Date.now();

      if (msg.type === "input") {
        s.input.up = Boolean(msg.up); s.input.down = Boolean(msg.down);
        s.input.left = Boolean(msg.left); s.input.right = Boolean(msg.right);
        s.input.sprint = Boolean(msg.sprint);
        if (typeof msg.camAngle === "number" && Number.isFinite(msg.camAngle)) s.input.camAngle = msg.camAngle;
        return;
      }

      // 1. MULTI-TOOL MINING BEAM (ROCKS -> Fe/Cu/Ti, FLORA -> C/O, CRYSTALS -> H/Li/U)
      if (msg.type === "mine_node") {
        if (now - s.lastMineAt < 180) return;
        s.lastMineAt = now;
        if (p.battery < 2) {
          sendJson(ws, { type: "toast", text: "🔋 Multi-tool battery depleted! Press [R] to recharge using Carbon (C) or Lithium (Li).", color: "#f87171" });
          return;
        }
        const node = rt.nodes.get(String(msg.nodeId || ""));
        if (!node || node.depletedAt > 0) return;
        if (Math.hypot(s.x - node.x, s.z - node.z) > 46) return;

        p.battery = Math.max(0, p.battery - 2.2);
        node.hp = Math.max(0, node.hp - 34);

        const elem = node.element;
        const chunkYield = node.hp <= 0 ? Math.max(3, Math.ceil(node.yieldAmt * 0.55)) : Math.max(1, Math.floor(node.yieldAmt * 0.25));
        p.inv[elem] = (p.inv[elem] || 0) + chunkYield;
        p.stats.mined = (p.stats.mined || 0) + chunkYield;

        if (node.hp <= 0) {
          node.depletedAt = now;
          broadcastToPlanet(rt, { type: "node_update", node: { id: node.id, alive: false } });
          sendJson(ws, { type: "toast", text: `⛏ Extracted +${chunkYield} ${ELEMENTS[elem].name} (${elem})!`, color: ELEMENTS[elem].color });
        } else {
          broadcastToPlanet(rt, { type: "node_update", node: { id: node.id, alive: true, hp: node.hp, maxHp: node.maxHp } });
        }

        evaluateQuests(s);
        markDirty();
        sendJson(ws, { type: "sfx", k: "mine" });
        sendProfileSync(s);
        return;
      }

      // 2. MULTI-TOOL TERRAIN EXCAVATOR (DIG -> Silicate Si) & RAISER (FILL/MOUND -> costs Si)
      if (msg.type === "terrain_edit") {
        if (now - s.lastTerrainAt < 150) return;
        s.lastTerrainAt = now;
        if (p.battery < 2) {
          sendJson(ws, { type: "toast", text: "🔋 Multi-tool battery empty! Press [R] to recharge with C or Li.", color: "#f87171" });
          return;
        }

        const mode = msg.mode === "raise" ? "raise" : "dig";
        const wx = Number(msg.x), wz = Number(msg.z);
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
        if (Math.hypot(s.x - wx, s.z - wz) > 46) return;
        if (Math.hypot(wx, wz) < 15) {
          sendJson(ws, { type: "toast", text: "⚠ Cannot excavate directly under your starship hull.", color: "#f5b319" });
          return;
        }

        if (mode === "raise" && (p.inv.Si || 0) < 2) {
          sendJson(ws, { type: "toast", text: "🪨 Need at least 2 Silicate (Si) in inventory to fill holes or raise terrain!", color: "#f5b319" });
          return;
        }

        const cs = FSKIES_CONFIG.terrainCellSize;
        const cx = Math.round(wx / cs), cz = Math.round(wz / cs);
        const maxD = FSKIES_CONFIG.maxTerrainDelta;
        const step = mode === "dig" ? -1.45 : 1.45;
        const changedDeltas = {};
        let touched = 0;

        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const dist = Math.hypot(dx, dz);
            if (dist > 2.2) continue;
            const falloff = Math.cos((dist / 2.3) * Math.PI * 0.5);
            const gx = cx + dx, gz = cz + dz;
            const key = `${gx},${gz}`;
            const prev = rt.storage.terrainDeltas[key] || 0;
            const next = Math.round(Math.max(-maxD, Math.min(maxD, prev + step * falloff)) * 100) / 100;
            if (Math.abs(next - prev) > 0.01) {
              if (Math.abs(next) < 0.05) delete rt.storage.terrainDeltas[key];
              else rt.storage.terrainDeltas[key] = next;
              changedDeltas[key] = rt.storage.terrainDeltas[key] || 0;
              touched++;
            }
          }
        }

        if (touched > 0) {
          p.battery = Math.max(0, p.battery - 2.0);
          if (mode === "dig") {
            p.inv.Si = (p.inv.Si || 0) + 3;
          } else {
            p.inv.Si = Math.max(0, (p.inv.Si || 0) - 2);
          }
          broadcastToPlanet(rt, { type: "terrain_patch", deltas: changedDeltas });
          evaluateQuests(s);
          markDirty();
          sendJson(ws, { type: "sfx", k: mode === "dig" ? "dig" : "raise" });
          sendProfileSync(s);
        }
        return;
      }

      // 3. MULTI-TOOL RECHARGE (C = +30%, Li = +100%) & SUIT SHIELD RECHARGE (O = +40%)
      if (msg.type === "recharge_tool") {
        if (p.battery >= 99) { sendJson(ws, { type: "toast", text: "🔋 Multi-tool battery is already full.", color: "#94a3b8" }); return; }
        const prefer = String(msg.element || "");
        let used = null;
        if (prefer === "Li" && (p.inv.Li || 0) >= 1) used = "Li";
        else if (prefer === "C" && (p.inv.C || 0) >= 2) used = "C";
        else if ((p.inv.C || 0) >= 2) used = "C";
        else if ((p.inv.Li || 0) >= 1) used = "Li";

        if (!used) {
          sendJson(ws, { type: "toast", text: "⚠ Need 2 Carbon (C) from flora or 1 Lithium (Li) crystal to recharge battery!", color: "#f87171" });
          return;
        }
        if (used === "Li") { p.inv.Li--; p.battery = FSKIES_CONFIG.maxBattery; }
        else { p.inv.C -= 2; p.battery = Math.min(FSKIES_CONFIG.maxBattery, p.battery + 35); }

        p.stats.recharges = (p.stats.recharges || 0) + 1;
        evaluateQuests(s);
        markDirty();
        sendJson(ws, { type: "sfx", k: "recharge" });
        sendJson(ws, { type: "toast", text: `⚡ Multi-tool recharged to ${Math.round(p.battery)}% using ${ELEMENTS[used].name}!`, color: "#4ade80" });
        sendProfileSync(s);
        return;
      }

      if (msg.type === "recharge_shield") {
        if (p.shield >= 99 && p.hp >= 99) { sendJson(ws, { type: "toast", text: "🛡 Suit thermal shield & health are full.", color: "#94a3b8" }); return; }
        if ((p.inv.O || 0) < 2) { sendJson(ws, { type: "toast", text: "⚠ Need 2 Oxygen (O) from flora/vents to recharge thermal shield!", color: "#f87171" }); return; }
        p.inv.O -= 2;
        p.shield = Math.min(FSKIES_CONFIG.maxShield, p.shield + 45);
        p.hp = Math.min(FSKIES_CONFIG.maxHealth, p.hp + 18);
        markDirty();
        sendJson(ws, { type: "sfx", k: "recharge" });
        sendJson(ws, { type: "toast", text: "🛡 Suit thermal shield restored with Oxygen (O)!", color: "#38bdf8" });
        sendProfileSync(s);
        return;
      }

      // 4. MULTI-TOOL PLASMA BLASTER AGAINST CREATURES
      if (msg.type === "blaster_hit") {
        if (now - s.lastBlasterAt < 240) return;
        s.lastBlasterAt = now;
        if (p.battery < 3) { sendJson(ws, { type: "toast", text: "🔋 Battery empty! Press [R] to recharge.", color: "#f87171" }); return; }
        p.battery = Math.max(0, p.battery - 3);
        sendJson(ws, { type: "sfx", k: "blaster" });

        const cr = rt.creatures.get(String(msg.creatureId || ""));
        if (cr && cr.hp > 0 && Math.hypot(s.x - cr.x, s.z - cr.z) <= 68) {
          cr.hp = Math.max(0, cr.hp - 35);
          if (cr.hp <= 0) {
            p.inv.C = (p.inv.C || 0) + 6;
            p.inv.O = (p.inv.O || 0) + 4;
            sendJson(ws, { type: "toast", text: "⚡ Creature neutralized (+6 C, +4 O).", color: "#f59e0b" });
          }
        }
        markDirty();
        sendProfileSync(s);
        return;
      }

      // 5. FEED PROCEDURAL FAUNA (EACH SPECIES HAS ITS OWN PERIODIC DIET -> PRODUCES BIO-GOODS & BREEDS!)
      if (msg.type === "feed_creature") {
        const cr = rt.creatures.get(String(msg.creatureId || ""));
        if (!cr || cr.hp <= 0) return;
        if (Math.hypot(s.x - cr.x, s.z - cr.z) > 22) {
          sendJson(ws, { type: "toast", text: "Walk closer to feed this creature!", color: "#f5b319" });
          return;
        }
        const sp = rt.planet.species.find((x) => x.id === cr.speciesId);
        if (!sp) return;
        if (cr.fedUntil > now) {
          sendJson(ws, { type: "toast", text: `🐾 ${sp.name} is already full! Wait a moment before feeding again.`, color: "#94a3b8" });
          return;
        }
        const diet = sp.dietElement;
        if ((p.inv[diet] || 0) < 2) {
          sendJson(ws, { type: "toast", text: `🐾 ${sp.name} eats 2 ${ELEMENTS[diet].name} (${diet})! Gather some first.`, color: "#f5b319" });
          return;
        }

        p.inv[diet] -= 2;
        cr.fedUntil = now + 45000;
        cr.fedCount = (cr.fedCount || 0) + 1;
        cr.hostile = false; // Feeding calms a wild creature!
        p.stats.creaturesFed = (p.stats.creaturesFed || 0) + 1;

        if (!p.bioGoods[sp.produceName]) p.bioGoods[sp.produceName] = { qty: 0, unitValue: sp.produceValue };
        p.bioGoods[sp.produceName].qty += 1;

        let breedMsg = "";
        if (cr.fedCount % 2 === 0 && rt.creatures.size < 28) {
          const babyId = `cr_${rt.nextCreatureSeq++}`;
          rt.creatures.set(babyId, {
            id: babyId, speciesId: sp.id,
            x: cr.x + 3, z: cr.z + 3, tx: cr.x + 6, tz: cr.z + 6,
            yaw: cr.yaw, hp: 100, hostile: false, fedCount: 0, fedUntil: now + 20000,
            nextMoveAt: now + 2000, lastAttackAt: 0
          });
          breedMsg = ` A baby ${sp.name} was born!`;
        }

        markDirty();
        sendJson(ws, { type: "sfx", k: "quest" });
        sendJson(ws, {
          type: "toast",
          text: `🐾 Fed ${sp.name} (2 ${diet}) → Received 1x ${sp.produceName} (worth ${sp.produceValue} Cr)!${breedMsg}`,
          color: "#4ade80"
        });
        sendProfileSync(s);
        return;
      }

      // 6. REPAIR CRASHED STARSHIP SUBSYSTEMS (MUST BE NEAR SHIP AT (0, 0))
      if (msg.type === "repair_ship") {
        if (Math.hypot(s.x, s.z) > 28) {
          sendJson(ws, { type: "toast", text: "Walk up to your crashed starship to perform repairs!", color: "#f5b319" });
          return;
        }
        const partId = String(msg.partId || "");
        const spec = SHIP_REPAIRS.find((r) => r.id === partId);
        if (!spec) return;
        if (p.ship.repairs[partId]) { sendJson(ws, { type: "toast", text: `${spec.name} is already repaired.`, color: "#94a3b8" }); return; }

        if (!hasElementCost(p.inv, spec.cost)) {
          sendJson(ws, { type: "toast", text: `Missing elements: ${formatMissingCost(p.inv, spec.cost)}`, color: "#f87171" });
          return;
        }

        spendElementCost(p.inv, spec.cost);
        p.ship.repairs[partId] = true;
        if (partId === "hyperdrive") p.ship.hyperdriveLevel = Math.max(1, p.ship.hyperdriveLevel || 0);

        evaluateQuests(s);
        markDirty();
        sendJson(ws, { type: "sfx", k: "quest" });
        sendJson(ws, { type: "toast", text: `🚀 Repaired ${spec.name}!`, color: "#38bdf8" });
        sendProfileSync(s);
        return;
      }

      // 7. REFUEL STARSHIP USING HYDROGEN (H)
      if (msg.type === "refuel_ship") {
        if (Math.hypot(s.x, s.z) > 28) { sendJson(ws, { type: "toast", text: "Stand near your starship to refuel!", color: "#f5b319" }); return; }
        const tankSpec = SHIP_UPGRADES.fuelTank[p.ship.fuelTankLevel || 0] || SHIP_UPGRADES.fuelTank[0];
        const missing = Math.ceil(tankSpec.maxFuel - (p.ship.fuel || 0));
        if (missing <= 0) { sendJson(ws, { type: "toast", text: "⛽ Ship hydrogen tank is already full.", color: "#94a3b8" }); return; }
        const availH = p.inv.H || 0;
        if (availH <= 0) { sendJson(ws, { type: "toast", text: "⚠ No Hydrogen (H)! Mine glowing blue crystals on the surface.", color: "#38bdf8" }); return; }

        const useH = Math.min(availH, Math.ceil(missing / 4)); // 1 H -> +4 ship fuel
        p.inv.H -= useH;
        p.ship.fuel = Math.min(tankSpec.maxFuel, (p.ship.fuel || 0) + useH * 4);
        markDirty();
        sendJson(ws, { type: "sfx", k: "recharge" });
        sendJson(ws, { type: "toast", text: `⛽ Loaded ${useH} H → Ship Fuel: ${Math.round(p.ship.fuel)}/${tankSpec.maxFuel}`, color: "#38bdf8" });
        sendProfileSync(s);
        return;
      }

      // 8. SAVE ASTRONAUT SUIT COSMETICS (WARDROBE)
      if (msg.type === "save_suit") {
        s.acc.suit = normalizeSuit(msg.suit);
        markDirty();
        sendJson(ws, { type: "sfx", k: "recharge" });
        sendJson(ws, { type: "toast", text: "👩‍🚀 Astronaut suit configuration saved!", color: "#38bdf8" });
        sendProfileSync(s);
        return;
      }

      // 9. PREVIEW NEXT PHASE PLANET BIOME (OPTIONAL DEV/EXPLORER SWITCH ON STARTER SYSTEM WHEN LAUNCH READY)
      if (msg.type === "hop_planet") {
        const canLaunch = p.ship.repairs.thrusters && p.ship.repairs.hull && p.ship.repairs.pulse;
        if (!canLaunch) {
          sendJson(ws, { type: "toast", text: "🚀 Repair Thrusters, Hull & Pulse Engine before launching to other planets!", color: "#f5b319" });
          return;
        }
        const systems = generateGalaxySystems(seasonSeed, p.galaxy);
        const curSys = systems.find((sy) => sy.id === p.systemId) || systems[0];
        const nextIdx = Math.max(0, Math.min(curSys.planetCount - 1, parseInt(msg.planetIdx, 10) || 0));
        if (nextIdx === p.planetIdx) return;
        if ((p.ship.fuel || 0) < 10) { sendJson(ws, { type: "toast", text: "⛽ Need at least 10 Hydrogen fuel to launch!", color: "#f87171" }); return; }
        p.ship.fuel -= 10;
        placeSessionOnPlanet(s, p.galaxy, p.systemId, nextIdx, true);
        sendJson(ws, { type: "toast", text: `🪐 Landed on ${s.planetRt.planet.name} (${s.planetRt.planet.biome.name})!`, color: "#38bdf8" });
        markDirty();
        return;
      }
    });

    ws.on("close", () => {
      const s = sessions.get(ws._fskiesId);
      if (s) {
        if (s.planetRt) {
          s.planetRt.players.delete(s.id);
          if (s.planetRt.players.size === 0) planetRuntimes.delete(s.planetRt.key);
        }
        sessions.delete(ws._fskiesId);
        markDirty();
        if (sessions.size === 0) saveAllToDb();
      }
    });
  });

  // Periodic keepalive, DB save & monthly season wipe check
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
