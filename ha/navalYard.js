// =========================================================================
// ha/navalYard.js — HEAVY AIR Naval Mode: SHIPYARD screen (the naval twin of the hangar)
// Pure DOM + its own small THREE preview (own renderer, own scene: it never touches the aircraft hangar or the match world).
// Tabs: nations / classes (PT, DD, CA + "soon" tabs ready for BB, CV, SS ...) / tiers I-X.  Everything is built from SHIP_CLASSES / SHIP_TIERS,
// so adding a class or a tier in ships.js shows up here automatically.
// =========================================================================
import * as THREE from "three";
import { SHIPS, SHIP_LIST, SHIP_CLASSES, SHIP_TIERS, SHIP_TIER_ERA, NAVAL_CONFIG, getTelegraphSteps, calcShipRepairCost } from "./ships.js";
import { buildShipModel, buildWake, updateWake } from "./shipModels.js";

const NATIONS = [
  { id: "usa", label: "USA", flag: "🇺🇸" }, { id: "germany", label: "Germany", flag: "🇩🇪" }, { id: "ussr", label: "USSR", flag: "🇷🇺" },
  { id: "britain", label: "Britain", flag: "🇬🇧" }, { id: "japan", label: "Japan", flag: "🇯🇵" }, { id: "china", label: "China", flag: "🇨🇳" }
];
const ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X" };
// classes that are not in the game yet: the tabs exist (disabled) so the layout does not change when they arrive
const FUTURE_CLASSES = [{ id: "bb", label: "Battleships", short: "BB" }, { id: "cv", label: "Carriers", short: "CV" }, { id: "ss", label: "Submarines", short: "SS" }];

const CSS = `
#haYard{position:fixed;inset:0;z-index:21;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;background:#06101c;display:flex;flex-direction:column;user-select:none}
#haYard.hidden{display:none!important}
#haYard canvas.ny-view{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
#haYard canvas.ny-view:active{cursor:grabbing}
#haYard .ny-top{position:relative;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:8px 12px;background:linear-gradient(180deg,rgba(6,12,22,.94),rgba(6,12,22,.62));border-bottom:1px solid rgba(56,189,248,.28)}
#haYard .ny-brand{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
#haYard .ny-logo{font-weight:900;letter-spacing:.14em;color:#38bdf8;font-size:.95rem}
#haYard .ny-badge{font-size:.72rem;font-weight:800;padding:3px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.35);background:rgba(15,23,42,.8);white-space:nowrap}
#haYard .ny-amber{color:#fbbf24;border-color:rgba(251,191,36,.5)}
#haYard .ny-green{color:#4ade80;border-color:rgba(74,222,128,.45)}
#haYard .ny-blue{color:#7dd3fc;border-color:rgba(56,189,248,.5)}
#haYard .ny-ctl{margin-left:auto;display:flex;flex-wrap:wrap;align-items:center;gap:7px}
#haYard .ny-btn{cursor:pointer;font:inherit;font-size:.76rem;font-weight:800;letter-spacing:.03em;padding:7px 12px;border-radius:7px;color:#e2e8f0;background:rgba(30,41,59,.88);border:1px solid rgba(148,163,184,.4);transition:filter .12s,transform .12s}
#haYard .ny-btn:hover:not(:disabled){filter:brightness(1.25);transform:translateY(-1px)}
#haYard .ny-btn:disabled{opacity:.45;cursor:not-allowed}
#haYard .ny-btn.sm{padding:4px 9px;font-size:.70rem}
#haYard .ny-btn.mode{border-color:#f59e0b;color:#fbbf24}
#haYard .ny-btn.blue{background:linear-gradient(180deg,#0ea5e9,#0369a1);border-color:#38bdf8;color:#fff}
#haYard .ny-btn.green{background:linear-gradient(180deg,#16a34a,#166534);border-color:#4ade80;color:#fff}
#haYard .ny-btn.amber{background:linear-gradient(180deg,#f59e0b,#b45309);border-color:#fbbf24;color:#111}
#haYard .ny-btn.red{background:linear-gradient(180deg,#dc2626,#991b1b);border-color:#f87171;color:#fff}
#haYard select.ny-sel{font:inherit;font-size:.76rem;font-weight:700;padding:6px 8px;border-radius:7px;background:rgba(15,23,42,.9);color:#e2e8f0;border:1px solid rgba(148,163,184,.4)}
#haYard .ny-queue{position:relative;z-index:2;display:none;align-items:center;gap:12px;padding:6px 12px;background:rgba(2,132,199,.22);border-bottom:1px solid rgba(56,189,248,.4);font-size:.78rem;font-weight:800}
#haYard .ny-queue.on{display:flex}
#haYard .ny-main{position:relative;z-index:1;flex:1;display:flex;gap:10px;padding:10px 12px;min-height:0;pointer-events:none}
#haYard .ny-panel{pointer-events:auto;background:rgba(8,14,26,.84);border:1px solid rgba(148,163,184,.26);border-radius:11px;backdrop-filter:blur(3px);display:flex;flex-direction:column;min-height:0}
#haYard .ny-left{width:min(540px,48vw)}
#haYard .ny-right{width:min(360px,38vw);margin-left:auto}
#haYard .ny-tabs{display:flex;flex-wrap:wrap;gap:5px;padding:8px 9px 0}
#haYard .ny-tab{cursor:pointer;font-size:.72rem;font-weight:800;padding:5px 9px;border-radius:6px;background:rgba(30,41,59,.8);border:1px solid rgba(148,163,184,.28);color:#cbd5e1}
#haYard .ny-tab.on{background:rgba(14,165,233,.30);border-color:#38bdf8;color:#fff}
#haYard .ny-tab.off{opacity:.38;cursor:not-allowed;border-style:dashed}
#haYard .ny-tab small{font-size:.58rem;opacity:.8;margin-left:3px}
#haYard .ny-label{font-size:.62rem;font-weight:900;letter-spacing:.12em;color:#64748b;padding:7px 11px 0}
#haYard .ny-list{flex:1;overflow:auto;padding:8px 9px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:7px;align-content:start}
#haYard .ny-card{cursor:pointer;padding:7px 9px;border-radius:8px;background:rgba(15,23,42,.9);border:1px solid rgba(148,163,184,.25);position:relative;min-height:62px}
#haYard .ny-card:hover{border-color:#7dd3fc}
#haYard .ny-card.sel{border-color:#38bdf8;box-shadow:0 0 0 1px #38bdf8 inset}
#haYard .ny-card.cur{background:linear-gradient(160deg,rgba(14,116,144,.5),rgba(15,23,42,.92))}
#haYard .ny-card.lock{opacity:.55}
#haYard .ny-card .t{font-size:.62rem;font-weight:900;color:#fbbf24;letter-spacing:.1em}
#haYard .ny-card .n{font-size:.76rem;font-weight:800;line-height:1.15;margin-top:2px;color:#f1f5f9}
#haYard .ny-card .s{font-size:.62rem;color:#94a3b8;margin-top:3px}
#haYard .ny-card .st{position:absolute;top:5px;right:7px;font-size:.78rem}
#haYard .ny-empty{padding:18px;text-align:center;color:#64748b;font-size:.8rem;grid-column:1/-1}
#haYard .ny-info{overflow:auto;padding:12px 13px;font-size:.78rem;display:flex;flex-direction:column;gap:9px}
#haYard .ny-name{font-size:1.08rem;font-weight:900;color:#f8fafc;line-height:1.15}
#haYard .ny-sub{font-size:.7rem;color:#94a3b8}
#haYard .ny-bar{height:7px;border-radius:4px;background:rgba(51,65,85,.9);overflow:hidden}
#haYard .ny-bar i{display:block;height:100%;background:linear-gradient(90deg,#0ea5e9,#38bdf8)}
#haYard .ny-row{display:flex;justify-content:space-between;gap:8px;font-size:.72rem}
#haYard .ny-row b{color:#f1f5f9}
#haYard .ny-sect{font-size:.62rem;font-weight:900;letter-spacing:.12em;color:#64748b;margin-top:2px}
#haYard .ny-wp{font-size:.72rem;line-height:1.4;color:#cbd5e1}
#haYard .ny-pro{color:#86efac}#haYard .ny-con{color:#fca5a5}
#haYard .ny-act{display:flex;flex-wrap:wrap;gap:7px;margin-top:2px}
#haYard .ny-hint{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:2;font-size:.68rem;color:#94a3b8;pointer-events:none;text-shadow:0 1px 2px #000}
#haYard .ny-load{position:absolute;inset:0;z-index:5;display:none;align-items:center;justify-content:center;flex-direction:column;gap:10px;background:rgba(3,8,16,.88);font-weight:900;letter-spacing:.12em;color:#7dd3fc}
#haYard .ny-load.on{display:flex}
@media (max-width:900px){#haYard .ny-main{flex-direction:column;overflow:auto;pointer-events:auto}#haYard .ny-left,#haYard .ny-right{width:auto;margin:0}}
`;

const fmt = (n) => Math.round(n).toLocaleString("en-US");

export function createShipyard(deps) {
  const D = deps || {};
  let root = null, view = null, built = false, open = false;
  let nation = "usa", clsFilter = "all", tierFilter = 0, previewId = null, maps = [{ id: "random", name: "Random sea" }], mapId = "random", queueState = null;
  // ---- 3D preview
  let renderer = null, scene = null, camera = null, water = null, waterBase = null, shipRoot = null, wake = null, shownId = null, t = 0;
  let orbYaw = 0.9, orbPitch = 0.22, orbDist = 80, orbTarget = 80, dragging = false, lastX = 0, lastY = 0, idle = 0, rtW = 0, rtH = 0;
  const q = (s) => root.querySelector(s);

  // ------------------------------------------------------------------ profile helpers ----------------------------------------------------
  const prof = () => (D.getProfile && D.getProfile()) || {};
  const sp = () => { const p = prof(); return p.ships || { unlocked: [], researched: [], researchXp: {}, researchTargets: {}, broken: {}, selected: null, stats: {} }; };
  const owned = (id) => sp().unlocked.includes(id);
  const researched = (id) => sp().researched.includes(id) || owned(id);
  function stateOf(def) {
    const s = sp();
    if (s.selected === def.id) return "sel";
    if (s.unlocked.includes(def.id)) return s.broken && s.broken[def.id] > 0 ? "broken" : "owned";
    if (s.researched.includes(def.id)) return "buy";
    if (!def.prevId || s.unlocked.includes(def.prevId)) return "research";
    return "locked";
  }

  // ------------------------------------------------------------------ DOM ----------------------------------------------------------------
  function build() {
    if (built) return;
    built = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "haYard"; root.className = "hidden";
    root.innerHTML = `
      <canvas class="ny-view" id="nyView"></canvas>
      <div class="ny-top">
        <div class="ny-brand">
          <button class="ny-btn mode" id="nyModeBtn" title="Back to the mode selection (Air / Naval)">⇄ MODE SELECT</button>
          <span class="ny-logo">⚓ HEAVY AIR • SHIPYARD</span>
          <span class="ny-badge" id="nyPilot">PILOT</span>
          <span class="ny-badge ny-amber" id="nySilver">0 SILVER</span>
          <span class="ny-badge ny-green" id="nyOnline">1 ONLINE</span>
          <span class="ny-badge" id="nyStats" style="font-weight:600;color:#94a3b8">0 sunk • 0 wins</span>
        </div>
        <div class="ny-ctl" id="nyCtl">
          <select class="ny-sel" id="nyMap" title="Naval theater"></select>
          <button class="ny-btn blue" id="nyQueueBtn">⚔ PvP Battle</button>
          <button class="ny-btn green" id="nyBotBtn">🤖 vs Bots (60%)</button>
          <button class="ny-btn sm" id="nyMuteBtn">SFX On</button>
        </div>
      </div>
      <div class="ny-queue" id="nyQueue"><span id="nyQTxt">SEARCHING PVP…</span><button class="ny-btn red sm" id="nyQCancel">Cancel</button></div>
      <div class="ny-main">
        <div class="ny-panel ny-left">
          <div class="ny-label">NATION</div><div class="ny-tabs" id="nyNations"></div>
          <div class="ny-label">CLASS</div><div class="ny-tabs" id="nyClasses"></div>
          <div class="ny-label">TIER</div><div class="ny-tabs" id="nyTiers"></div>
          <div class="ny-label" style="padding-bottom:0">SHIPS</div>
          <div class="ny-list" id="nyList"></div>
        </div>
        <div class="ny-panel ny-right"><div class="ny-info" id="nyInfo"></div></div>
      </div>
      <div class="ny-hint">Drag to rotate • wheel to zoom</div>
      <div class="ny-load" id="nyLoad"><div style="font-size:1.4rem">⚓ DEPLOYING FLEET…</div><div id="nyLoadTxt" style="font-size:.74rem;color:#94a3b8;letter-spacing:.06em">Preparing the battle</div></div>`;
    document.body.appendChild(root);
    view = q("#nyView");

    q("#nyModeBtn").onclick = () => { if (D.onBack) D.onBack(); };
    q("#nyQueueBtn").onclick = () => { if (D.onQueue) D.onQueue(mapId); };
    q("#nyBotBtn").onclick = () => { if (D.onBots) D.onBots(mapId); };
    q("#nyQCancel").onclick = () => { if (D.onQueueCancel) D.onQueueCancel(); };
    q("#nyMuteBtn").onclick = () => { try { if (D.SFX && D.SFX.toggleMute) { D.SFX.toggleMute(); updateMuteLabel(); } } catch (e) { /* cosmetic */ } };
    q("#nyMap").onchange = (e) => { mapId = e.target.value; };
    fillMaps();

    // orbit preview
    view.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; idle = 0; try { view.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
    view.addEventListener("pointermove", (e) => { if (!dragging) return; orbYaw -= (e.clientX - lastX) * 0.0075; orbPitch = Math.max(0.03, Math.min(1.2, orbPitch + (e.clientY - lastY) * 0.005)); lastX = e.clientX; lastY = e.clientY; idle = 0; });
    const up = () => { dragging = false; };
    view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
    view.addEventListener("wheel", (e) => { e.preventDefault(); orbTarget = Math.max(shipRadius() * 0.8, Math.min(shipRadius() * 3.2, orbTarget * (1 + Math.sign(e.deltaY) * 0.1))); idle = 0; }, { passive: false });
    view.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  function shipRadius() { const d = SHIPS[shownId]; return d ? d.length * 0.9 + 14 : 80; }
  function updateMuteLabel() { try { const b = q("#nyMuteBtn"); if (b) b.textContent = D.SFX && D.SFX.isMuted && D.SFX.isMuted() ? "SFX Off" : "SFX On"; } catch (e) { /* ignore */ } }
  function fillMaps() {
    const sel = q("#nyMap"); if (!sel) return;
    sel.innerHTML = maps.map((m) => `<option value="${m.id}">${m.name}</option>`).join("");
    if (!maps.some((m) => m.id === mapId)) mapId = "random";
    sel.value = mapId;
  }

  // ------------------------------------------------------------------ left panel -----------------------------------------------------------
  function renderTabs() {
    const nat = q("#nyNations");
    nat.innerHTML = NATIONS.map((n) => `<span class="ny-tab ${n.id === nation ? "on" : ""}" data-n="${n.id}">${n.flag} ${n.label}</span>`).join("");
    nat.querySelectorAll(".ny-tab").forEach((el) => { el.onclick = () => { nation = el.dataset.n; previewId = null; renderAll(); }; });
    const cl = q("#nyClasses");
    const present = new Set(SHIP_LIST.filter((s) => s.nation === nation).map((s) => s.cls));
    cl.innerHTML = `<span class="ny-tab ${clsFilter === "all" ? "on" : ""}" data-c="all">ALL</span>` +
      SHIP_CLASSES.map((c) => `<span class="ny-tab ${clsFilter === c.id ? "on" : ""} ${present.has(c.id) ? "" : "off"}" data-c="${present.has(c.id) ? c.id : ""}" title="${c.label}">${c.short}</span>`).join("") +
      FUTURE_CLASSES.filter((c) => !SHIP_CLASSES.some((k) => k.id === c.id)).map((c) => `<span class="ny-tab off" data-c="" title="${c.label} — coming later">${c.short}<small>SOON</small></span>`).join("");
    cl.querySelectorAll(".ny-tab").forEach((el) => { el.onclick = () => { if (!el.dataset.c) return; clsFilter = el.dataset.c; renderAll(); }; });
    const tr = q("#nyTiers");
    const tiersHere = new Set(SHIP_LIST.filter((s) => s.nation === nation).map((s) => s.tier));
    tr.innerHTML = `<span class="ny-tab ${tierFilter === 0 ? "on" : ""}" data-t="0">ALL</span>` +
      SHIP_TIERS.map((tn) => `<span class="ny-tab ${tierFilter === tn ? "on" : ""} ${tiersHere.has(tn) ? "" : "off"}" data-t="${tiersHere.has(tn) ? tn : -1}" title="Tier ${ROMAN[tn]} — ${SHIP_TIER_ERA[tn] || ""}">${ROMAN[tn]}</span>`).join("");
    tr.querySelectorAll(".ny-tab").forEach((el) => { el.onclick = () => { const v = Number(el.dataset.t); if (v < 0) return; tierFilter = v; renderAll(); }; });
  }
  const ICON = { sel: "✔", owned: "⚓", broken: "🔧", buy: "💰", research: "🔬", locked: "🔒" };
  function listShips() {
    return SHIP_LIST.filter((s) => s.nation === nation && (clsFilter === "all" || s.cls === clsFilter) && (tierFilter === 0 || s.tier === tierFilter))
      .sort((a, b) => a.tier - b.tier || SHIP_CLASSES.findIndex((c) => c.id === a.cls) - SHIP_CLASSES.findIndex((c) => c.id === b.cls) || a.stepIdx - b.stepIdx);
  }
  function renderList() {
    const list = q("#nyList");
    const ships = listShips();
    if (!ships.length) { list.innerHTML = `<div class="ny-empty">No ships in this slot yet — the neighbouring tiers and classes fill the gap.</div>`; return; }
    if (!previewId || !ships.some((s) => s.id === previewId)) previewId = (ships.find((s) => s.id === sp().selected) || ships[0]).id;
    list.innerHTML = ships.map((s) => {
      const state = stateOf(s), cls = SHIP_CLASSES.find((c) => c.id === s.cls);
      return `<div class="ny-card ${s.id === previewId ? "sel" : ""} ${state === "sel" ? "cur" : ""} ${state === "locked" ? "lock" : ""}" data-id="${s.id}">
        <span class="st">${ICON[state] || ""}</span><div class="t">TIER ${ROMAN[s.tier]} • ${cls ? cls.short : s.cls.toUpperCase()}</div><div class="n">${s.name}</div><div class="s">${s.year} • ${s.realKnots} kn</div></div>`;
    }).join("");
    list.querySelectorAll(".ny-card").forEach((el) => {
      el.onclick = () => { previewId = el.dataset.id; renderList(); renderInfo(); showShip(previewId); };
      el.ondblclick = () => { const d = SHIPS[el.dataset.id]; if (d && owned(d.id) && D.send) D.send({ type: "nv_select_ship", shipId: d.id }); };
    });
  }

  // ------------------------------------------------------------------ right panel ----------------------------------------------------------
  const barPct = (v, mx) => Math.max(4, Math.min(100, Math.round(v / mx * 100)));
  function gunLine(g) { return `${g.mounts * g.barrels}× ${g.cal} mm${g.dp ? " DP" : ""} — ${Math.round(g.rof)} rpm/barrel • range ${(g.range / 1000).toFixed(1)} km • HE ${g.dmgHE} / AP ${g.dmgAP}`; }
  function renderInfo() {
    const box = q("#nyInfo");
    const def = SHIPS[previewId];
    if (!def) { box.innerHTML = `<div class="ny-sub">Select a ship.</div>`; return; }
    const s = sp(), state = stateOf(def), W = def.weapons, N = NATIONS.find((n) => n.id === def.nation);
    const cls = SHIP_CLASSES.find((c) => c.id === def.cls);
    const maxHpAll = Math.max(...SHIP_LIST.map((d) => d.maxHp)), maxFp = Math.max(...SHIP_LIST.map((d) => d.firepower));
    const steps = getTelegraphSteps(def), astern = steps.filter((x) => x.v < 0).length;
    const lines = [];
    for (const g of W.guns) lines.push(gunLine(g));
    for (const a of W.aa) lines.push(`${a.mounts * a.barrels}× ${a.cal} mm AA — range ${(a.range / 1000).toFixed(1)} km`);
    if (W.torp) lines.push(`${W.torp.tubes}× ${W.torp.cal} mm torpedoes (${W.torp.name}) — ${(W.torp.range / 1000).toFixed(1)} km • ${Math.round(W.torp.speed / NAVAL_CONFIG.torpSpeedScale / 0.5144)} kn • dmg ${fmt(W.torp.damage)}`);
    for (const m of W.asm) lines.push(`${m.count}× ${m.name} — ${(m.range / 1000).toFixed(1)} km • dmg ${fmt(m.damage)}`);
    for (const m of W.sam) lines.push(`${m.count}× ${m.name} (anti-air) — ${(m.range / 1000).toFixed(1)} km`);
    const rp = s.researchXp ? (s.researchXp[def.id] || 0) : 0;
    const isTarget = s.researchTargets && s.researchTargets[def.nation] === def.id;
    let act = "";
    if (state === "sel") act += `<button class="ny-btn" disabled>✔ SELECTED</button>`;
    else if (state === "owned" || state === "broken") act += `<button class="ny-btn blue" id="nySelBtn">SELECT SHIP</button>`;
    if (s.broken && s.broken[def.id] > 0) act += `<button class="ny-btn red" id="nyRepBtn">🔧 REPAIR ${fmt(s.broken[def.id])} SILVER</button>`;
    if (state === "buy") act += `<button class="ny-btn amber" id="nyBuyBtn">BUY — ${fmt(def.price)} SILVER</button>`;
    if (state === "research") act += `<button class="ny-btn ${isTarget ? "" : "green"}" id="nyResBtn" ${isTarget ? "disabled" : ""}>${isTarget ? "🔬 RESEARCHING" : "🔬 SET AS RESEARCH TARGET"}</button>`;
    const research = (state === "research" || state === "buy" || state === "locked") ? `
      <div class="ny-sect">RESEARCH</div>
      <div class="ny-bar"><i style="width:${state === "buy" ? 100 : Math.min(100, Math.round(rp / Math.max(1, def.xpCost) * 100))}%"></i></div>
      <div class="ny-row"><span>${state === "buy" ? "Researched" : state === "locked" ? "Unlock the previous ship first" : `${fmt(rp)} / ${fmt(def.xpCost)} XP`}</span><b>${fmt(def.price)} SILVER</b></div>` : "";
    box.innerHTML = `
      <div><div class="ny-name">${N ? N.flag : ""} ${def.name}</div>
        <div class="ny-sub">Tier ${ROMAN[def.tier]} • ${cls ? cls.label : def.role} • ${def.year} • ${def.era}</div></div>
      <div class="ny-row"><span>Hull points</span><b>${fmt(def.maxHp)}</b></div><div class="ny-bar"><i style="width:${barPct(def.maxHp, maxHpAll)}%"></i></div>
      <div class="ny-row"><span>Top speed</span><b>${def.realKnots} kn</b></div><div class="ny-bar"><i style="width:${barPct(def.realKnots, 60)}%"></i></div>
      <div class="ny-row"><span>Gun power</span><b>${fmt(def.firepower)}</b></div><div class="ny-bar"><i style="width:${barPct(def.firepower, maxFp)}%"></i></div>
      <div class="ny-row"><span>Turning circle</span><b>${Math.round(def.rMin)} m</b></div>
      <div class="ny-row"><span>Armour belt</span><b>${def.armorText}</b></div>
      <div class="ny-row"><span>Size</span><b>${def.length.toFixed(0)} × ${def.beam.toFixed(1)} m • ${fmt(def.displacement)} t</b></div>
      <div class="ny-row"><span>Engine telegraph</span><b>4 ahead • ${astern} astern</b></div>
      <div class="ny-sect">ARMAMENT</div><div class="ny-wp">${lines.map((l) => `• ${l}`).join("<br>") || "—"}</div>
      <div class="ny-sect">CHARACTER</div>
      <div class="ny-wp">${def.pros.map((p) => `<span class="ny-pro">▲ ${p}</span>`).join("<br>")}${def.pros.length && def.cons.length ? "<br>" : ""}${def.cons.map((p) => `<span class="ny-con">▼ ${p}</span>`).join("<br>")}</div>
      ${research}
      <div class="ny-act">${act}</div>`;
    const sel = box.querySelector("#nySelBtn"); if (sel) sel.onclick = () => D.send && D.send({ type: "nv_select_ship", shipId: def.id });
    const buy = box.querySelector("#nyBuyBtn"); if (buy) buy.onclick = () => D.send && D.send({ type: "nv_buy_ship", shipId: def.id });
    const rep = box.querySelector("#nyRepBtn"); if (rep) rep.onclick = () => D.send && D.send({ type: "nv_repair_ship", shipId: def.id });
    const res = box.querySelector("#nyResBtn"); if (res) res.onclick = () => D.send && D.send({ type: "nv_set_research", shipId: def.id });
  }

  function renderTop() {
    const p = prof(), s = sp();
    q("#nyPilot").textContent = String((D.getName && D.getName()) || "PILOT").toUpperCase();
    q("#nySilver").textContent = `${fmt(p.credits || 0)} SILVER`;
    q("#nyOnline").textContent = `${D.getOnline ? D.getOnline() : 1} ONLINE`;
    const st = s.stats || {};
    q("#nyStats").textContent = `${st.kills || 0} sunk • ${st.wins || 0} wins • ${st.captures || 0} captures`;
    const cur = SHIPS[s.selected];
    q("#nyBotBtn").title = q("#nyQueueBtn").title = cur ? `Sail ${cur.name}` : "";
    const inQ = !!(queueState && queueState.inQueue);
    q("#nyQueueBtn").disabled = inQ; q("#nyBotBtn").disabled = inQ;
    q("#nyQueue").classList.toggle("on", inQ);
    if (inQ) q("#nyQTxt").textContent = `SEARCHING PVP • SHIPS ${queueState.found || 1} / ${NAVAL_CONFIG.teamSize * 2} • BOT FILL IN ${queueState.remSec != null ? queueState.remSec : "--"} s`;
    updateMuteLabel();
  }
  function renderAll() { if (!built) return; renderTop(); renderTabs(); renderList(); renderInfo(); if (previewId) showShip(previewId); }

  // ------------------------------------------------------------------ 3D preview ----------------------------------------------------------
  function ensureRenderer() {
    if (renderer) return true;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x9cc4e4);
      scene.fog = new THREE.Fog(0x9cc4e4, 600, 3200);
      camera = new THREE.PerspectiveCamera(46, 1, 0.5, 6000);
      scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 0.95));
      const sun = new THREE.DirectionalLight(0xfff1d6, 1.35); sun.position.set(120, 220, 90); scene.add(sun);
      const g = new THREE.PlaneGeometry(5200, 5200, 52, 52); g.rotateX(-Math.PI / 2);
      water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x1f6f9a, roughness: 0.55, metalness: 0.2, flatShading: true }));
      scene.add(water);
      const pos = g.attributes && g.attributes.position;
      waterBase = pos ? Float32Array.from(pos.array) : null;
      return true;
    } catch (e) { console.warn("[naval] shipyard preview unavailable", e); renderer = null; return false; }
  }
  function showShip(id) {
    if (!ensureRenderer()) return;
    const def = SHIPS[id]; if (!def || shownId === id) return;
    shownId = id;
    if (shipRoot) { scene.remove(shipRoot); shipRoot = null; }
    if (wake) { scene.remove(wake); wake = null; }
    try {
      shipRoot = buildShipModel(def);
      const tm = shipRoot.userData.teamMats; for (const m of tm) m.color.setHex(0x38bdf8);
      shipRoot.position.y = 0;
      scene.add(shipRoot);
      wake = buildWake(def); scene.add(wake); updateWake(wake, 0.35);
    } catch (e) { console.warn("[naval] model failed", def.id, e); }
    orbTarget = shipRadius() * 1.55; if (!orbDist || !Number.isFinite(orbDist)) orbDist = orbTarget;
    idle = 0;
  }
  function resizeView() {
    if (!renderer) return;
    const w = Math.max(2, root.clientWidth), h = Math.max(2, root.clientHeight);
    if (w === rtW && h === rtH) return;
    rtW = w; rtH = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  // called every animation frame while the yard is open
  function frame(dt) {
    if (!open || !renderer) return;
    t += dt; idle += dt;
    resizeView();
    if (!dragging && idle > 2.5) orbYaw += dt * 0.22;
    orbDist += (orbTarget - orbDist) * Math.min(1, dt * 6);
    const R = orbDist, cy = Math.cos(orbPitch), tgtY = (SHIPS[shownId] ? SHIPS[shownId].freeboard + 2 : 4);
    camera.position.set(Math.sin(orbYaw) * cy * R, tgtY + Math.sin(orbPitch) * R, Math.cos(orbYaw) * cy * R);
    camera.lookAt(0, tgtY, 0);
    if (shipRoot) {
      shipRoot.position.y = Math.sin(t * 0.9) * 0.18;
      shipRoot.rotation.z = Math.sin(t * 0.7) * 0.025; shipRoot.rotation.x = Math.sin(t * 0.55 + 1) * 0.02;
      const ud = shipRoot.userData;
      if (ud.radars) for (const r of ud.radars) { if (r && r.rotation) r.rotation.y += dt * 2.2; }
    }
    if (water && waterBase) {
      const pos = water.geometry.attributes.position, a = pos.array;
      for (let i = 0; i < a.length; i += 3) { const x = waterBase[i], z = waterBase[i + 2]; a[i + 1] = Math.sin(x * 0.045 + t * 1.1) * 0.55 + Math.cos(z * 0.052 + t * 0.8) * 0.45; }
      pos.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------------ public ---------------------------------------------------------------
  return {
    show() {
      build(); open = true; root.classList.remove("hidden");
      const s = sp(), cur = SHIPS[s.selected];
      if (cur && !previewId) { nation = cur.nation; previewId = cur.id; }
      renderAll();
      try { if (D.dockSettings) D.dockSettings(q("#nyCtl")); } catch (e) { /* ignore */ }
    },
    hide() { open = false; if (root) root.classList.add("hidden"); },
    refresh() { if (open) { renderTop(); renderList(); renderInfo(); } },
    isOpen: () => open,
    frame,
    setMaps(list) { if (Array.isArray(list) && list.length) { maps = [{ id: "random", name: "Random sea" }].concat(list); if (built) fillMaps(); } },
    setQueue(state) { queueState = state; if (open) renderTop(); },
    setLoading(on, text) { if (!built) return; q("#nyLoad").classList.toggle("on", !!on); if (text) q("#nyLoadTxt").textContent = text; },
    focusShip(id) { const d = SHIPS[id]; if (d) { nation = d.nation; previewId = id; clsFilter = "all"; tierFilter = 0; if (open) renderAll(); } }
  };
}
