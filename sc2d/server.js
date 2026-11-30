// =========================================================================
// server.js — Street Conquesters 2D Multiplayer Server (Express + WebSockets)
// =========================================================================

const http = require("http");
const path = require("path");
const express = require("express");
const { WebSocketServer } = require("ws");
const SCWorld = require("./worldGen");

const PORT = process.env.PORT || 3000;
const TICK_RATE = 20;            // 20 atualizações por segundo
const TICK_MS = 1000 / TICK_RATE;
const PLAYER_RADIUS = 15;
const PLAYER_SPEED = 225;        // pixels/segundo
const RESPAWN_SECONDS = 8;
const SHOP_INTERACT_DIST = 135;

// --- CATÁLOGO DE ARMAS E COLETES (ajuste fácil aqui) ---
const WEAPONS = {
  pistol: {
    id: "pistol",
    name: "9mm Pistol",
    price: 0,
    auto: false,
    fireRateMs: 280,
    magSize: 12,
    reloadMs: 1400,
    damage: 18,
    effectiveRange: 260,
    maxRange: 520
  },
  uzi: {
    id: "uzi",
    name: "Micro UZI",
    price: 450,
    auto: true,
    fireRateMs: 110,
    magSize: 30,
    reloadMs: 1900,
    damage: 13,
    effectiveRange: 230,
    maxRange: 480
  },
  hk416: {
    id: "hk416",
    name: "HK 416",
    price: 1100,
    auto: true,
    fireRateMs: 135,
    magSize: 30,
    reloadMs: 2200,
    damage: 22,
    effectiveRange: 380,
    maxRange: 720
  },
  fal: {
    id: "fal",
    name: "FN FAL 7.62",
    price: 1800,
    auto: true,
    fireRateMs: 185,
    magSize: 20,
    reloadMs: 2400,
    damage: 34,
    effectiveRange: 460,
    maxRange: 880
  }
};

const ARMOR_ITEMS = {
  vest_light: { id: "vest_light", name: "Colete Leve (+50)", price: 250, armor: 50 },
  vest_heavy: { id: "vest_heavy", name: "Colete Pesado (100)", price: 550, armor: 100 }
};

const GANG_COLORS = [
  "#36c453", "#f5b319", "#a855f7", "#38bdf8",
  "#ef4444", "#f97316", "#ec4899", "#14b8a6"
];

// --- ESTADO DA TEMPORADA (WIPE MENSAL) ---
function getCurrentSeasonId() {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

let currentSeason = "";
let world = null;
let territoryStates = []; // [{ id, ownerGang, color, progress, capturingGang }]
let gangs = new Map();    // gangNameLower -> { name, color, allies: Set }
let players = new Map();  // playerId -> state
let pendingTracers = [];
let nextPlayerId = 1;
let lastIncomeTime = Date.now();

function initSeason(seasonId) {
  currentSeason = seasonId;
  const seed = `STREET-CONQUESTERS-${seasonId}`;
  world = SCWorld.generateWorld(seed);

  territoryStates = world.territories.map((t) => ({
    id: t.id,
    ownerGang: null,
    color: null,
    progress: 0,
    capturingGang: null
  }));

  gangs.clear();
  console.log(`[SEASON] Temporada ${currentSeason} iniciada | Seed: ${seed} | Bairros: ${world.territories.length} | Prédios: ${world.buildings.length} | Lojas: ${world.shops.length}`);
}

initSeason(getCurrentSeasonId());

// --- UTILITÁRIOS ---
function sanitizeText(str, maxLen) {
  return String(str || "")
    .replace(/[<>&"'|]/g, "")
    .trim()
    .slice(0, maxLen);
}

function getOrCreateGang(rawName) {
  const clean = sanitizeText(rawName, 24);
  if (clean.length < 2) return null;
  const key = clean.toLowerCase();
  if (!gangs.has(key)) {
    const color = GANG_COLORS[gangs.size % GANG_COLORS.length];
    gangs.set(key, { key, name: clean, color, allies: new Set() });
  }
  return gangs.get(key);
}

function areAllied(gangA, gangB) {
  if (!gangA || !gangB) return false;
  if (gangA === gangB) return true;
  const ga = gangs.get(gangA.toLowerCase());
  const gb = gangs.get(gangB.toLowerCase());
  return Boolean(ga && gb && ga.allies.has(gb.key) && gb.allies.has(ga.key));
}

function findSafeSpawn(gangName) {
  // Tenta nascer em um território da própria gangue primeiro
  const owned = territoryStates.filter((ts) => gangName && ts.ownerGang === gangName);
  const pool = owned.length > 0 ? owned : territoryStates;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const terr = world.territories[pick.id];
  return { x: terr.center.x, y: terr.center.y };
}

function resolveCollisions(p) {
  const r = PLAYER_RADIUS;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of world.buildings) {
      const closestX = Math.max(b.x, Math.min(p.x, b.x + b.w));
      const closestY = Math.max(b.y, Math.min(p.y, b.y + b.h));
      const dx = p.x - closestX;
      const dy = p.y - closestY;
      const dist2 = dx * dx + dy * dy;

      if (dist2 < r * r) {
        const dist = Math.sqrt(dist2);
        if (dist > 0.0001) {
          const overlap = r - dist;
          p.x += (dx / dist) * overlap;
          p.y += (dy / dist) * overlap;
        } else {
          // Caso raro de centro exato dentro do prédio: empurra pela borda mais perto
          const leftPen = p.x - b.x;
          const rightPen = b.x + b.w - p.x;
          const topPen = p.y - b.y;
          const botPen = b.y + b.h - p.y;
          const minPen = Math.min(leftPen, rightPen, topPen, botPen);
          if (minPen === leftPen) p.x = b.x - r;
          else if (minPen === rightPen) p.x = b.x + b.w + r;
          else if (minPen === topPen) p.y = b.y - r;
          else p.y = b.y + b.h + r;
        }
      }
    }
  }
  p.x = Math.max(r, Math.min(world.size - r, p.x));
  p.y = Math.max(r, Math.min(world.size - r, p.y));
}

function isNearShop(p) {
  for (const s of world.shops) {
    if (Math.hypot(p.x - s.x, p.y - s.y) <= SHOP_INTERACT_DIST) return s;
  }
  return null;
}

function broadcastJson(obj) {
  const str = JSON.stringify(obj);
  for (const p of players.values()) {
    if (p.ws.readyState === 1) p.ws.send(str);
  }
}

function sendJson(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcastFeed(text, color = "#f5b319") {
  broadcastJson({ type: "feed", text, color });
}

function serializeGangs() {
  const list = [];
  for (const g of gangs.values()) {
    const ownedCount = territoryStates.filter((t) => t.ownerGang === g.name).length;
    const alliesNames = [];
    for (const ak of g.allies) {
      const ag = gangs.get(ak);
      if (ag) alliesNames.push(ag.name);
    }
    list.push({ name: g.name, color: g.color, territories: ownedCount, allies: alliesNames });
  }
  return list.sort((a, b) => b.territories - a.territories);
}

// --- SERVIDOR HTTP + WEBSOCKET NA MESMA PORTA ---
const app = express();
app.use(express.static(path.join(__dirname, "public")));

app.get("/worldGen.js", (req, res) => {
  res.sendFile(path.join(__dirname, "worldGen.js"));
});

app.get("/health", (req, res) => {
  res.json({ status: "ok", season: currentSeason, seed: world.seed, online: players.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  const id = String(nextPlayerId++);
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  // Envia a Seed da temporada e o catálogo assim que o jogador abre a página
  sendJson(ws, {
    type: "welcome",
    playerId: id,
    season: currentSeason,
    seed: world.seed,
    weapons: WEAPONS,
    armors: ARMOR_ITEMS,
    gangs: serializeGangs()
  });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    // 1. Entrada na cidade
    if (msg.type === "join") {
      const name = sanitizeText(msg.name, 18) || ("Player" + id);
      const gangObj = msg.gangName ? getOrCreateGang(msg.gangName) : null;
      const spawn = findSafeSpawn(gangObj ? gangObj.name : null);

      const player = {
        id,
        ws,
        name,
        gang: gangObj ? gangObj.name : null,
        color: gangObj ? gangObj.color : "#e2e8f0",
        x: spawn.x,
        y: spawn.y,
        angle: 0,
        hp: 100,
        maxHp: 100,
        armor: 0,
        maxArmor: 100,
        cash: 300, // Dinheiro inicial
        ownedWeapons: ["pistol"],
        weaponId: "pistol",
        ammo: WEAPONS.pistol.magSize,
        reloadingUntil: 0,
        lastShotAt: 0,
        deadUntil: 0,
        input: { up: false, down: false, left: false, right: false, shooting: false, shotQueued: false }
      };

      players.set(id, player);
      broadcastFeed(`${player.name}${player.gang ? " [" + player.gang + "]" : ""} entrou na cidade!`, "#4ade80");
      broadcastJson({ type: "gangs", gangs: serializeGangs() });
      return;
    }

    const p = players.get(id);
    if (!p) return;

    // 2. Controles de movimento e mira
    if (msg.type === "input") {
      p.input.up = Boolean(msg.up);
      p.input.down = Boolean(msg.down);
      p.input.left = Boolean(msg.left);
      p.input.right = Boolean(msg.right);
      if (typeof msg.angle === "number" && Number.isFinite(msg.angle)) p.angle = msg.angle;

      const wantShoot = Boolean(msg.shooting);
      if (wantShoot && !p.input.shooting) p.input.shotQueued = true; // Para armas single-shot
      p.input.shooting = wantShoot;
    }

    // 3. Recarregar
    else if (msg.type === "reload") {
      if (p.deadUntil > 0 || p.reloadingUntil > 0) return;
      const w = WEAPONS[p.weaponId];
      if (p.ammo < w.magSize) {
        p.reloadingUntil = Date.now() + w.reloadMs;
      }
    }

    // 4. Trocar arma já comprada
    else if (msg.type === "equip") {
      if (p.deadUntil > 0) return;
      if (p.ownedWeapons.includes(msg.weaponId) && WEAPONS[msg.weaponId]) {
        p.weaponId = msg.weaponId;
        p.ammo = WEAPONS[msg.weaponId].magSize;
        p.reloadingUntil = 0;
      }
    }

    // 5. Comprar arma ou colete (precisa estar perto de uma loja)
    else if (msg.type === "buy") {
      if (p.deadUntil > 0) return;
      if (!isNearShop(p)) {
        sendJson(ws, { type: "toast", text: "Chegue perto de uma loja dourada ($) para comprar!", color: "#f87171" });
        return;
      }

      if (WEAPONS[msg.itemId]) {
        const w = WEAPONS[msg.itemId];
        if (p.ownedWeapons.includes(w.id)) {
          p.weaponId = w.id;
          p.ammo = w.magSize;
          p.reloadingUntil = 0;
          sendJson(ws, { type: "toast", text: `Equipado: ${w.name}`, color: "#4ade80" });
          return;
        }
        if (p.cash < w.price) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${w.price})!`, color: "#f87171" });
          return;
        }
        p.cash -= w.price;
        p.ownedWeapons.push(w.id);
        p.weaponId = w.id;
        p.ammo = w.magSize;
        p.reloadingUntil = 0;
        sendJson(ws, { type: "toast", text: `Comprou e equipou ${w.name}!`, color: "#4ade80" });
      } else if (ARMOR_ITEMS[msg.itemId]) {
        const a = ARMOR_ITEMS[msg.itemId];
        if (p.armor >= p.maxArmor) {
          sendJson(ws, { type: "toast", text: "Seu colete já está 100%!", color: "#f5b319" });
          return;
        }
        if (p.cash < a.price) {
          sendJson(ws, { type: "toast", text: `Dinheiro insuficiente ($${a.price})!`, color: "#f87171" });
          return;
        }
        p.cash -= a.price;
        p.armor = Math.min(p.maxArmor, p.armor + a.armor);
        sendJson(ws, { type: "toast", text: `Colete equipado (${p.armor}/${p.maxArmor})!`, color: "#38bdf8" });
      }
    }

    // 6. Gangues e Alianças
    else if (msg.type === "gang") {
      if (msg.action === "set") {
        const g = getOrCreateGang(msg.name);
        if (!g) {
          p.gang = null;
          p.color = "#e2e8f0";
          sendJson(ws, { type: "toast", text: "Você agora é Neutro (sem gangue).", color: "#cbd5e1" });
        } else {
          p.gang = g.name;
          p.color = g.color;
          broadcastFeed(`${p.name} agora representa [${g.name}]!`, g.color);
        }
        broadcastJson({ type: "gangs", gangs: serializeGangs() });
      } else if (msg.action === "ally") {
        if (!p.gang) {
          sendJson(ws, { type: "toast", text: "Entre em uma gangue primeiro para fazer alianças.", color: "#f87171" });
          return;
        }
        const myG = gangs.get(p.gang.toLowerCase());
        const targetG = gangs.get(String(msg.targetName || "").trim().toLowerCase());
        if (!myG || !targetG || myG.key === targetG.key) {
          sendJson(ws, { type: "toast", text: "Gangue alvo não encontrada.", color: "#f87171" });
          return;
        }
        if (myG.allies.has(targetG.key)) {
          myG.allies.delete(targetG.key);
          targetG.allies.delete(myG.key);
          broadcastFeed(`Aliança encerrada entre [${myG.name}] e [${targetG.name}]!`, "#f87171");
        } else {
          myG.allies.add(targetG.key);
          targetG.allies.add(myG.key);
          broadcastFeed(`🤝 [${myG.name}] e [${targetG.name}] agora são ALIADAS!`, "#c084fc");
        }
        broadcastJson({ type: "gangs", gangs: serializeGangs() });
      }
    }
  });

  ws.on("close", () => {
    const p = players.get(id);
    if (p) {
      players.delete(id);
      broadcastFeed(`${p.name} saiu da cidade.`, "#94a3b8");
    }
  });
});

// --- TIRO COM RAYCAST 2D NO SERVIDOR ---
function fireWeapon(shooter, now) {
  const w = WEAPONS[shooter.weaponId];
  if (now - shooter.lastShotAt < w.fireRateMs) return;

  if (shooter.ammo <= 0) {
    shooter.reloadingUntil = now + w.reloadMs;
    return;
  }

  shooter.lastShotAt = now;
  shooter.ammo--;

  const x1 = shooter.x + Math.cos(shooter.angle) * (PLAYER_RADIUS + 4);
  const y1 = shooter.y + Math.sin(shooter.angle) * (PLAYER_RADIUS + 4);
  const x2 = x1 + Math.cos(shooter.angle) * w.maxRange;
  const y2 = y1 + Math.sin(shooter.angle) * w.maxRange;

  // 1. Checa parede/prédio mais próximo
  let closestT = 1.0;
  for (const b of world.buildings) {
    const t = SCWorld.segmentRectHit(x1, y1, x2, y2, b);
    if (t !== null && t < closestT) closestT = t;
  }

  // 2. Checa jogador inimigo mais próximo antes da parede
  let hitPlayer = null;
  for (const target of players.values()) {
    if (target.id === shooter.id || target.deadUntil > 0) continue;
    // Fogo amigo desligado entre mesma gangue ou aliados
    if (shooter.gang && target.gang && areAllied(shooter.gang, target.gang)) continue;

    const t = SCWorld.segmentCircleHit(x1, y1, x2, y2, target.x, target.y, PLAYER_RADIUS);
    if (t !== null && t < closestT) {
      closestT = t;
      hitPlayer = target;
    }
  }

  const hitX = x1 + (x2 - x1) * closestT;
  const hitY = y1 + (y2 - y1) * closestT;

  if (hitPlayer) {
    const dist = closestT * w.maxRange;
    let dmg = 0;
    if (dist <= w.effectiveRange) {
      dmg = w.damage;
    } else if (dist < w.maxRange) {
      const factor = 1 - (dist - w.effectiveRange) / (w.maxRange - w.effectiveRange);
      dmg = Math.max(1, Math.round(w.damage * factor));
    }

    // Colete absorve 75% do dano enquanto tiver armadura
    if (hitPlayer.armor > 0) {
      const absorbed = Math.min(hitPlayer.armor, Math.ceil(dmg * 0.75));
      hitPlayer.armor -= absorbed;
      dmg -= absorbed;
    }
    hitPlayer.hp -= dmg;

    if (hitPlayer.hp <= 0) {
      hitPlayer.hp = 0;
      hitPlayer.armor = 0;
      hitPlayer.deadUntil = now + RESPAWN_SECONDS * 1000;
      hitPlayer.reloadingUntil = 0;
      shooter.cash += 150;
      broadcastFeed(`☠ ${shooter.name} derrubou ${hitPlayer.name} (+$150)`, "#fb7185");
    }
  }

  pendingTracers.push({
    x1: Math.round(x1),
    y1: Math.round(y1),
    x2: Math.round(hitX),
    y2: Math.round(hitY),
    hit: Boolean(hitPlayer)
  });

  if (shooter.ammo <= 0) {
    shooter.reloadingUntil = now + w.reloadMs;
  }
}

// --- LOOP PRINCIPAL DO JOGO (20 TICKS POR SEGUNDO) ---
setInterval(() => {
  const now = Date.now();
  const dt = 1 / TICK_RATE;

  // Contagem de presença por território para conquista
  const presence = new Map(); // terrId -> Map(gangName -> count)

  for (const p of players.values()) {
    // Respawn
    if (p.deadUntil > 0) {
      if (now >= p.deadUntil) {
        const sp = findSafeSpawn(p.gang);
        p.x = sp.x;
        p.y = sp.y;
        p.hp = p.maxHp;
        p.deadUntil = 0;
        p.ammo = WEAPONS[p.weaponId].magSize;
      }
      continue;
    }

    // Fim do reload
    if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
      p.reloadingUntil = 0;
      p.ammo = WEAPONS[p.weaponId].magSize;
    }

    // Movimento WASD
    let vx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    let vy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      p.x += (vx / len) * PLAYER_SPEED * dt;
      p.y += (vy / len) * PLAYER_SPEED * dt;
      resolveCollisions(p);
    }

    // Disparo
    if (p.reloadingUntil === 0) {
      const w = WEAPONS[p.weaponId];
      if (w.auto && p.input.shooting) {
        fireWeapon(p, now);
      } else if (!w.auto && p.input.shotQueued) {
        p.input.shotQueued = false;
        fireWeapon(p, now);
      }
    } else {
      p.input.shotQueued = false;
    }

    // Presença em território (apenas quem está em gangue)
    if (p.gang) {
      const terr = SCWorld.getTerritoryAt(world, p.x, p.y);
      if (terr) {
        if (!presence.has(terr.id)) presence.set(terr.id, new Map());
        const m = presence.get(terr.id);
        m.set(p.gang, (m.get(p.gang) || 0) + 1);
      }
    }
  }

  // Atualiza conquista de cada território
  let gangStatsChanged = false;
  for (const ts of territoryStates) {
    const counts = presence.get(ts.id);
    if (!counts || counts.size === 0) {
      if (ts.progress > 0) {
        ts.progress = Math.max(0, ts.progress - 4 * dt);
        if (ts.progress === 0) ts.capturingGang = null;
      }
      continue;
    }

    let topGang = null, topC = 0, secondC = 0;
    for (const [gName, c] of counts.entries()) {
      if (c > topC) { secondC = topC; topC = c; topGang = gName; }
      else if (c > secondC) { secondC = c; }
    }

    if (topC === secondC) continue; // Empatado / disputado
    if (ts.ownerGang && areAllied(topGang, ts.ownerGang)) {
      // Defensores ou aliados revertem a captura rival
      if (ts.progress > 0) {
        ts.progress = Math.max(0, ts.progress - 14 * dt);
        if (ts.progress === 0) ts.capturingGang = null;
      }
      continue;
    }

    const rate = (topC - secondC) * 10 * dt; // ~10s sozinho para dominar um bairro
    if (!ts.capturingGang || ts.capturingGang === topGang) {
      ts.capturingGang = topGang;
      ts.progress = Math.min(100, ts.progress + rate);
    } else {
      ts.progress -= rate;
      if (ts.progress <= 0) {
        ts.capturingGang = topGang;
        ts.progress = Math.abs(ts.progress);
      }
    }

    if (ts.progress >= 100) {
      const gObj = gangs.get(topGang.toLowerCase());
      ts.ownerGang = topGang;
      ts.color = gObj ? gObj.color : "#36c453";
      ts.progress = 0;
      ts.capturingGang = null;
      gangStatsChanged = true;
      const tName = world.territories[ts.id].name;
      broadcastFeed(`🏴 [${topGang}] dominou ${tName}!`, ts.color);
    }
  }

  // Renda passiva dos territórios a cada 10 segundos
  if (now - lastIncomeTime >= 10000) {
    lastIncomeTime = now;
    const gangIncome = new Map();
    for (const ts of territoryStates) {
      if (ts.ownerGang) {
        const inc = world.territories[ts.id].income;
        gangIncome.set(ts.ownerGang, (gangIncome.get(ts.ownerGang) || 0) + inc);
      }
    }
    for (const p of players.values()) {
      if (p.gang && gangIncome.has(p.gang)) {
        p.cash += gangIncome.get(p.gang);
      }
    }
  }

  if (gangStatsChanged) {
    broadcastJson({ type: "gangs", gangs: serializeGangs() });
  }

  if (players.size === 0) {
    pendingTracers = [];
    return;
  }

  // Monta pacote compacto e envia via WebSocket para todos os jogadores online
  const playerSnap = [];
  for (const p of players.values()) {
    playerSnap.push({
      id: p.id,
      name: p.name,
      gang: p.gang,
      color: p.color,
      x: Math.round(p.x),
      y: Math.round(p.y),
      a: Number(p.angle.toFixed(2)),
      hp: p.hp,
      ar: p.armor,
      cash: p.cash,
      wpn: p.weaponId,
      own: p.ownedWeapons,
      ammo: p.ammo,
      rel: p.reloadingUntil > now ? 1 : 0,
      dead: p.deadUntil > now ? Math.ceil((p.deadUntil - now) / 1000) : 0
    });
  }

  const terrSnap = territoryStates.map((ts) => ({
    id: ts.id,
    o: ts.ownerGang,
    c: ts.color,
    p: Math.round(ts.progress),
    cg: ts.capturingGang
  }));

  broadcastJson({
    type: "state",
    players: playerSnap,
    territories: terrSnap,
    tracers: pendingTracers
  });

  pendingTracers = [];
}, TICK_MS);

// Keepalive (evita a Render derrubar WebSockets ociosos) + checagem de Wipe Mensal
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }

  const realSeason = getCurrentSeasonId();
  if (realSeason !== currentSeason) {
    initSeason(realSeason);
    // Reseta todos os jogadores conectados para a nova cidade do mês
    for (const p of players.values()) {
      const sp = findSafeSpawn(null);
      p.x = sp.x; p.y = sp.y;
      p.gang = null; p.color = "#e2e8f0";
      p.hp = 100; p.armor = 0; p.cash = 300;
      p.ownedWeapons = ["pistol"]; p.weaponId = "pistol";
      p.ammo = WEAPONS.pistol.magSize; p.deadUntil = 0;
    }
    broadcastJson({ type: "wipe", season: currentSeason, seed: world.seed });
  }
}, 25000);

server.listen(PORT, () => {
  console.log(`Street Conquesters 2D rodando na porta ${PORT}`);
});
