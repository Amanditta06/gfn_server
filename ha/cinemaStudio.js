// =========================================================================
// ha/cinemaStudio.js — HEAVY AIR "Cinema Studio": the dev / admin scene + camera editor (air AND naval) used to shoot trailers with a screen recorder.
//   scene engine  : studioScene.js   (pure: routes, the game's own flight / ship physics, cameras, cuts, actions)
//   world player  : studioPlayer.js  (drives the real world: models, particles, 3D audio from the camera on screen)
//   this file     : the editor — panels, 2D map, timeline (scrub / rewind / edit like a video), save / load / export, recording mode.
// Everything is local to the browser: it never sends anything to the server. Waypoints, routes and camera markers exist ONLY in the editor views;
// the program view and the recording mode never draw them (and "Marcações" hides them in the editor too).
// =========================================================================
import { AIRCRAFT, MAPS, WEATHER, TIME_LIST, HA_CONFIG, getMapDef, sampleTerrainHeight } from "./catalog.js";
import { SHIPS, SHIP_LIST } from "./ships.js";
import { getSeaField, shipMargin } from "./navalPhysics.js";
import * as SC from "./studioScene.js";
import { createStudioPlayer } from "./studioPlayer.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LS_SCENES = "haStudioScenes_v1", LS_AUTO = "haStudioAuto_v1", LS_CAMSPD = "haStudioCamSpd_v1";
// free-camera speed steps (m/s): the - / + buttons and the [ ] keys walk this list, the mouse wheel changes it smoothly. Shift = x4, hold C = x0.25 (precision)
const CAM_SPD_STEPS = [2, 5, 10, 20, 35, 50, 75, 100, 150, 200, 300, 500, 800, 1200, 2000, 3500, 6000];
const CAM_SPD_MIN = 2, CAM_SPD_MAX = 6000;
const NAT = { usa: "🇺🇸 EUA", germany: "🇩🇪 Alemanha", ussr: "🇷🇺 URSS", britain: "🇬🇧 Reino Unido", japan: "🇯🇵 Japão", china: "🇨🇳 China", france: "🇫🇷 França", italy: "🇮🇹 Itália", sweden: "🇸🇪 Suécia", israel: "🇮🇱 Israel" };
const ACT_LABEL = { fire: "🔫 Tiro (canhões)", missile: "🚀 Míssil", flare: "✨ Flares", blast: "💥 Explosão no mapa", destroy: "☠ Destruir veículo", burn: "🔥 Incêndio / fumaça", bomb: "💣 Bomba(s)" };
const ACT_COL = { fire: "#fbbf24", missile: "#f87171", flare: "#fde68a", blast: "#fb923c", destroy: "#ef4444", burn: "#f97316", bomb: "#a3e635" };
const CAMCOL = SC.CAM_COLORS;
const fmtT = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return (m ? m + ":" : "") + (m ? s.toFixed(2).padStart(5, "0") : s.toFixed(2)); };

const CSS = `
#haStudio,#haStudioFx{font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;font-size:12px}
#haStudio{position:fixed;inset:0;z-index:9000;pointer-events:none}
#haStudio *{box-sizing:border-box}
#haStudio .pn{pointer-events:auto;background:rgba(9,14,24,.93);border:1px solid rgba(148,163,184,.28)}
#haStudio .st-top{position:absolute;left:0;right:0;top:0;height:42px;display:flex;align-items:center;gap:8px;padding:0 10px;border-width:0 0 1px 0;overflow-x:auto;scrollbar-width:none}
#haStudio .st-title{font-weight:900;letter-spacing:.12em;color:#fbbf24;white-space:nowrap}
#haStudio .st-left{position:absolute;left:0;top:42px;bottom:0;width:340px;display:flex;flex-direction:column;border-width:0 1px 0 0}
#haStudio .st-tabs{display:flex;border-bottom:1px solid rgba(148,163,184,.25)}
#haStudio .st-tabs button{flex:1;padding:8px 2px;background:none;border:0;color:#94a3b8;font:inherit;font-weight:800;cursor:pointer;border-bottom:2px solid transparent}
#haStudio .st-tabs button.on{color:#fbbf24;border-bottom-color:#fbbf24;background:rgba(251,191,36,.07)}
#haStudio .st-body{flex:1;overflow-y:auto;padding:10px;scrollbar-width:thin;scrollbar-color:#475569 transparent;display:flex;flex-direction:column;gap:9px}
#haStudio .st-bottom{position:absolute;left:340px;right:0;bottom:0;height:262px;display:flex;flex-direction:column;border-width:1px 0 0 0}
#haStudio .st-tp{display:flex;align-items:center;gap:6px;padding:5px 8px;flex-wrap:wrap;border-bottom:1px solid rgba(148,163,184,.2)}
#haStudio canvas.tl{flex:1;width:100%;min-height:0;display:block;cursor:default}
#haStudio .st-map{position:absolute;right:8px;top:50px;width:430px;border-radius:8px;overflow:hidden;display:flex;flex-direction:column}
#haStudio .st-map canvas{display:block;width:100%;height:430px;cursor:crosshair;background:#0b1320}
#haStudio .st-mt{display:flex;gap:5px;padding:5px;flex-wrap:wrap;align-items:center;font-size:11px}
#haStudio .st-hint{position:absolute;left:350px;top:50px;max-width:520px;padding:6px 9px;border-radius:7px;background:rgba(9,14,24,.82);font-size:11px;color:#cbd5e1;pointer-events:none;line-height:1.35}
#haStudio button.b,#haStudio select,#haStudio input{font:inherit;color:#e2e8f0}
#haStudio button.b{cursor:pointer;padding:5px 9px;border-radius:6px;border:1px solid rgba(148,163,184,.4);background:rgba(30,41,59,.95);font-weight:700;white-space:nowrap}
#haStudio button.b:hover{filter:brightness(1.3)}
#haStudio button.b.on{background:#b45309;border-color:#fbbf24;color:#fff}
#haStudio button.b.red{background:#7f1d1d;border-color:#f87171}
#haStudio button.b.grn{background:#14532d;border-color:#4ade80}
#haStudio button.b.sm{padding:2px 6px;font-size:11px}
#haStudio input[type=text],#haStudio input[type=number],#haStudio select{background:rgba(2,6,14,.9);border:1px solid rgba(148,163,184,.4);border-radius:5px;padding:4px 6px;min-width:0;width:100%}
#haStudio input[type=number]{-moz-appearance:textfield}
#haStudio label{display:flex;flex-direction:column;gap:2px;font-size:10px;font-weight:800;letter-spacing:.04em;color:#94a3b8;text-transform:uppercase}
#haStudio .row{display:grid;gap:6px}
#haStudio .r2{grid-template-columns:1fr 1fr}#haStudio .r3{grid-template-columns:1fr 1fr 1fr}#haStudio .r4{grid-template-columns:repeat(4,1fr)}
#haStudio .box{border:1px solid rgba(148,163,184,.25);border-radius:8px;padding:8px;background:rgba(15,23,42,.7);display:flex;flex-direction:column;gap:7px}
#haStudio .box h4{margin:0;font-size:11px;letter-spacing:.08em;color:#fbbf24}
#haStudio .li{display:flex;align-items:center;gap:6px;padding:5px 7px;border-radius:6px;background:rgba(2,6,14,.6);border:1px solid rgba(148,163,184,.2);cursor:pointer}
#haStudio .li.sel{border-color:#fbbf24;background:rgba(251,191,36,.1)}
#haStudio .li .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#haStudio .dot{width:10px;height:10px;border-radius:50%;flex:none}
#haStudio .warn{color:#fcd34d;font-size:11px;line-height:1.3}
#haStudio .mut{color:#94a3b8;font-size:11px}
#haStudio table{width:100%;border-collapse:collapse}
#haStudio td{padding:2px 2px}
#haStudio td input,#haStudio td select{padding:2px 3px;font-size:11px}
#haStudio .chip{display:inline-flex;align-items:center;gap:4px}
#haStudioFx{position:fixed;inset:0;z-index:8999;pointer-events:none}
#haStudioFx .blk{position:absolute;inset:0;background:#000;opacity:0}
#haStudioFx .bar{position:absolute;left:0;right:0;background:#000;height:0}
#haStudioFx .bar.t{top:0}#haStudioFx .bar.b{bottom:0}
#haStudioFx .cnt{position:absolute;inset:0;display:none;align-items:center;justify-content:center;font-size:18vh;font-weight:900;color:rgba(255,255,255,.85);text-shadow:0 0 30px #000}
#haStudioFx .rec{position:absolute;right:14px;top:12px;color:#f87171;font-weight:900;letter-spacing:.1em;display:none;text-shadow:0 0 6px #000}
`;

export function createCinemaStudio(deps = {}) {
  const { world, SFX, engineProfile, onClose, addToast } = deps;
  let built = false, active = false;
  let root = null, fxRoot = null, bodyEl = null, mapC = null, tlC = null, mapBox = null, hintEl = null, tpEl = null, topEl = null;
  let player = null;
  const toast = (m, c) => { try { addToast && addToast(m, c || "#38bdf8"); } catch (e) { /* ignore */ } };

  // ---------------------------------------------------------------- state
  const st = { scene: SC.newScene("midway_atoll"), sim: null, ce: null, cache: new Map(), T: 0, playing: false, rate: 1, tab: "scene", camIdx: 0, sel: null, tool: "select", armed: null,
    view: "free", marks: true, showMap: true, fly: { x: 0, y: 1400, z: -3000, yaw: 0, pitch: -0.25, fov: 60, spd: 300 }, tl: { t0: 0, t1: 30, scroll: 0 }, undo: [], redo: [], lastSnap: "", simDirty: false, simTimer: 0, saveTimer: 0,
    rec: null, keys: new Set(), mapView: { cx: 0, cz: 0, zoom: 1 }, mapImg: null, mapImgId: "", pick: null, newKind: "air", newNat: "usa", newType: "", dragging: null, lastEval: {} };

  // ---------------------------------------------------------------- scene lifecycle
  function resim() {
    st.sim = SC.simulateScene(st.scene, st.cache);
    st.ce = SC.createCamEval(st.scene, st.sim);
    if (player) { player.setScene(st.scene, st.sim); player.setMarkersEnabled(st.marks); }
    st.simDirty = false;
  }
  function snapshot() { return JSON.stringify(st.scene); }
  function commit(opts = {}) {
    st.scene = SC.sanitizeScene(st.scene);
    const snap = snapshot();
    if (snap !== st.lastSnap) { if (st.lastSnap) { st.undo.push(st.lastSnap); if (st.undo.length > 80) st.undo.shift(); st.redo.length = 0; } st.lastSnap = snap; }
    st.tl.t1 = Math.max(st.tl.t0 + 1, Math.min(st.tl.t1, st.scene.duration)); if (opts.fit) { st.tl.t0 = 0; st.tl.t1 = st.scene.duration; }
    st.T = clamp(st.T, 0, st.scene.duration);
    resim();
    clearTimeout(st.saveTimer); st.saveTimer = setTimeout(() => { try { localStorage.setItem(LS_AUTO, snapshot()); } catch (e) { /* storage may be blocked */ } }, 800);
    if (opts.panel !== false) renderPanel();
    drawAll();
  }
  function doUndo(redo) {
    const from = redo ? st.redo : st.undo, to = redo ? st.undo : st.undo; if (!from.length) return;
    const cur = snapshot(); const s = from.pop(); (redo ? st.undo : st.redo).push(cur); void to;
    st.scene = SC.sanitizeScene(JSON.parse(s)); st.lastSnap = snapshot(); resim(); renderPanel(); drawAll();
  }
  function loadScene(sc, label) {
    st.scene = SC.sanitizeScene(sc); st.lastSnap = snapshot(); st.undo.length = 0; st.redo.length = 0; st.cache.clear(); st.sel = null; st.T = 0; st.playing = false; st.camIdx = 0;
    st.tl.t0 = 0; st.tl.t1 = st.scene.duration; st.mapImgId = ""; frameMapOnScene();
    resim(); if (player) player.seek(0, true); renderPanel(); drawAll(); if (label) toast(label);
  }
  function frameMapOnScene() {
    const pts = []; for (const e of st.scene.ents) { pts.push([e.x, e.z]); for (const w of e.route) pts.push([w.x, w.z]); }
    if (!pts.length) { st.mapView = { cx: 0, cz: 0, zoom: 1 }; return; }
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); }
    const span = Math.max(b - a, d - c, 2500) * 1.3; st.mapView = { cx: (a + b) / 2, cz: (c + d) / 2, zoom: clamp(24576 / span, 1, 40) };
    st.fly.x = (a + b) / 2; st.fly.z = (c + d) / 2 - span * 0.5; st.fly.y = 400 + span * 0.12; st.fly.yaw = 0; st.fly.pitch = -0.28;
  }

  // ---------------------------------------------------------------- helpers
  const entName = (e) => e.name || (e.kind === "air" ? (AIRCRAFT[e.type] || {}).name : (SHIPS[e.type] || {}).name) || e.type;
  const entById = (id) => st.scene.ents.find((e) => e.id === id);
  // camera targets: a vehicle, or the missile / bomb a vehicle (or anybody) launches
  const specName = (id) => { const pp = SC.parseProj(id); if (!pp) { const e = entById(id); return e ? entName(e) : String(id); } const what = pp.type === "missile" ? "míssil" : pp.type === "bomb" ? "bomba" : "míssil/bomba"; if (pp.from === "*") return `${what} lançado(a) por qualquer um`; const e = entById(pp.from); return `${what} de ${e ? entName(e) : "?"}`; };
  const projSpecs = () => { const s = st.scene, out = [SC.projSpec("*", "missile"), SC.projSpec("*", "bomb"), SC.projSpec("*", "any")]; for (const e of s.ents) { out.push(SC.projSpec(e.id, "missile")); if (e.kind === "air") out.push(SC.projSpec(e.id, "bomb")); } return out; };
  const targetOpts = (cur, none) => `${none != null ? opt("", cur || "", none) : ""}${st.scene.ents.map((e) => opt(e.id, cur || "", entName(e))).join("")}<optgroup label="Projéteis">${projSpecs().map((q) => opt(q, cur || "", "🎯 " + specName(q))).join("")}</optgroup>`;
  const selEnt = () => (st.sel && st.sel.type === "ent" ? entById(st.sel.id) : null);
  const teamCol = (t) => (t === 1 ? "#ef4444" : "#22d3ee");
  function flyDir() { const c = Math.cos(st.fly.pitch); return { x: Math.sin(st.fly.yaw) * c, y: Math.sin(st.fly.pitch), z: Math.cos(st.fly.yaw) * c }; }
  function flyCam() { const d = flyDir(); return { x: st.fly.x, y: st.fly.y, z: st.fly.z, lx: st.fly.x + d.x * 200, ly: st.fly.y + d.y * 200, lz: st.fly.z + d.z * 200, fov: st.fly.fov, roll: 0 }; }
  function viewCam(T) {
    const o = {};
    if (st.view === "free") return flyCam();
    if (st.view === "prog") { const pr = SC.programAt(st.scene, T, {}); st.ce.evalCamera(pr.cam, T, o); o.fov = o.fov || 55; return o; }
    const i = parseInt(st.view.slice(1), 10) - 1; st.ce.evalCamera(i, T, o); return o;
  }
  function programCam(T) { const pr = SC.programAt(st.scene, T, {}); const o = {}; st.ce.evalCamera(pr.cam, T, o); o.black = pr.black; o.camIdx = pr.cam; return o; }
  function setT(t, hard) { st.T = clamp(t, 0, st.scene.duration); if (player) player.seek(st.T, Boolean(hard)); }

  // ---------------------------------------------------------------- building the UI
  function build() {
    if (built) return; built = true;
    const sty = document.createElement("style"); sty.textContent = CSS; document.head.appendChild(sty);
    root = document.createElement("div"); root.id = "haStudio";
    root.innerHTML = `
      <div class="pn st-top" id="stTop"></div>
      <div class="pn st-left"><div class="st-tabs" id="stTabs"></div><div class="st-body" id="stBody"></div></div>
      <div class="pn st-map" id="stMapBox"><canvas id="stMap" width="860" height="860"></canvas><div class="st-mt" id="stMapTools"></div></div>
      <div class="st-hint" id="stHint"></div>
      <div class="pn st-bottom"><div class="st-tp" id="stTp"></div><canvas class="tl" id="stTl"></canvas></div>`;
    document.body.appendChild(root);
    fxRoot = document.createElement("div"); fxRoot.id = "haStudioFx";
    fxRoot.innerHTML = `<div class="blk"></div><div class="bar t"></div><div class="bar b"></div><div class="cnt"></div><div class="rec">● REC · ESC para sair</div>`;
    document.body.appendChild(fxRoot);
    bodyEl = root.querySelector("#stBody"); mapC = root.querySelector("#stMap"); tlC = root.querySelector("#stTl"); mapBox = root.querySelector("#stMapBox"); hintEl = root.querySelector("#stHint"); tpEl = root.querySelector("#stTp"); topEl = root.querySelector("#stTop");
    bindEvents();
  }

  const TABS = [["scene", "🎬 Cena"], ["ents", "✈ Veículos"], ["cams", "🎥 Câmeras"], ["acts", "💥 Ações"]];
  function renderTop() {
    const views = [["free", "Livre"], ["c1", "C1"], ["c2", "C2"], ["c3", "C3"], ["prog", "PROGRAMA"]];
    topEl.innerHTML = `<span class="st-title">🎬 CINEMA STUDIO</span>
      <span class="chip">${views.map((v) => `<button class="b sm ${st.view === v[0] ? "on" : ""}" data-a="view" data-v="${v[0]}" title="${v[0] === "prog" ? "O que a gravação mostra (cortes)" : v[0] === "free" ? "Câmera livre do editor (botão direito + WASD)" : "Pré-visualizar esta câmera"}">${v[1]}</button>`).join("")}</span>
      <button class="b sm ${st.marks ? "on" : ""}" data-a="marks" title="Mostra / esconde waypoints, rotas e marcações de câmera (tecla H). Na vista PROGRAMA e na gravação nunca aparecem.">👁 Marcações</button>
      <button class="b sm ${st.showMap ? "on" : ""}" data-a="map" title="Mapa 2D">🗺 Mapa</button>
      <button class="b sm" data-a="undo" title="Ctrl+Z">↶</button><button class="b sm" data-a="redo" title="Ctrl+Y">↷</button>
      <span class="chip" title="Velocidade da câmera livre (m/s). Botões - / +, teclas [ e ], ou roda do mouse. Shift = 4x mais rápido, segurar C = 4x mais lento.">🎥 <button class="b sm" data-a="camspd" data-v="-1">−</button><input type="number" data-a="camspdin" id="stCamSpd" value="${Math.round(st.fly.spd)}" min="${CAM_SPD_MIN}" max="${CAM_SPD_MAX}" step="1" style="width:62px">m/s<button class="b sm" data-a="camspd" data-v="1">+</button></span>
      <span style="flex:1"></span>
      <button class="b grn" data-a="rec" title="Esconde TODA a interface e toca a cena do início ao fim (contagem de 3 s) para você gravar a tela. ESC cancela.">⏺ MODO GRAVAÇÃO</button>
      <button class="b red" data-a="close">✕ Sair</button>`;
    tpEl.innerHTML = `<button class="b sm" data-a="t0" title="Início (Home)">⏮</button><button class="b sm" data-a="stepb" title="Quadro anterior (←)">◀▏</button>
      <button class="b" data-a="play" style="min-width:52px">${st.playing ? "⏸" : "▶"}</button>
      <button class="b sm" data-a="stepf" title="Próximo quadro (→)">▏▶</button><button class="b sm" data-a="t1" title="Fim (End)">⏭</button>
      <span style="font-family:Consolas,monospace;font-size:13px;min-width:120px"><b id="stTime">${fmtT(st.T)}</b> / ${fmtT(st.scene.duration)}</span>
      <select data-a="rate" style="width:74px">${[0.1, 0.25, 0.5, 1, 2, 4].map((r) => `<option value="${r}" ${r === st.rate ? "selected" : ""}>${r}×</option>`).join("")}</select>
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" data-a="loop" ${st.scene.loop ? "checked" : ""}>repetir</label>
      <span style="width:10px"></span>
      ${[0, 1, 2].map((i) => `<button class="b sm" data-a="cut" data-i="${i}" style="border-color:${CAMCOL[i]}" title="Corta para a câmera ${i + 1} neste instante (tecla ${i + 1})">✂ C${i + 1}</button>`).join("")}
      <button class="b sm" data-a="cutfade" title="Alterna o tipo de transição do corte selecionado (corte seco / fade pelo preto)">Fade</button>
      <button class="b sm" data-a="key" title="Grava / atualiza a vista atual como key da câmera selecionada neste instante (tecla K)">🔑 Key (K)</button>
      <button class="b sm red" data-a="del" title="Apagar seleção (Del)">🗑</button>`;
    root.querySelector("#stTabs").innerHTML = TABS.map((t) => `<button data-a="tab" data-v="${t[0]}" class="${st.tab === t[0] ? "on" : ""}">${t[1]}</button>`).join("");
    mapBox.style.display = st.showMap ? "flex" : "none";
    root.querySelector("#stMapTools").innerHTML = `<button class="b sm ${st.tool === "select" ? "on" : ""}" data-a="tool" data-v="select">↖ Selecionar</button>
      <button class="b sm ${st.tool === "wp" ? "on" : ""}" data-a="tool" data-v="wp" title="Clique no mapa para adicionar waypoints ao veículo selecionado">➕ Waypoints</button>
      <button class="b sm" data-a="mapfit">Enquadrar</button><span class="mut">roda = zoom · botão direito = mover</span>`;
  }

  // ---------------------------------------------------------------- panel content
  const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(label)}</option>`;
  const num = (f, v, extra = "") => `<input type="number" data-f="${f}" value="${Number.isFinite(v) ? Math.round(v * 1000) / 1000 : ""}" ${extra}>`;
  const field = (lab, inner) => `<label>${lab}${inner}</label>`;

  function panelScene() {
    const s = st.scene, saved = loadSaved();
    const mapOpts = Object.values(MAPS).map((m) => opt(m.id, s.map, m.name + (m.waterLevel != null ? " 🌊" : ""))).join("");
    const wOpts = Object.values(WEATHER).map((w) => opt(w.id, s.weather, w.icon + " " + w.name)).join("");
    const tOpts = TIME_LIST.map((t) => opt(t.id, s.time || "noon", `${t.icon} ${t.pt} (${t.hour})`)).join("");
    return `<div class="box"><h4>CENA</h4>
      ${field("Nome", `<input type="text" data-f="scene||name" value="${esc(s.name)}" maxlength="60">`)}
      <div class="row r2">${field("Mapa (🌊 = tem mar)", `<select data-f="scene||map">${mapOpts}</select>`)}${field("Clima", `<select data-f="scene||weather">${wOpts}</select>`)}</div>
      ${field("Horário", `<select data-f="scene||time">${tOpts}</select>`)}
      <div class="row r3">${field("Duração (s)", num("scene||duration", s.duration, 'min="2" max="600" step="1"'))}${field("Fade in (s)", num("scene||fadeIn", s.fadeIn, 'min="0" max="5" step="0.1"'))}${field("Fade out (s)", num("scene||fadeOut", s.fadeOut, 'min="0" max="5" step="0.1"'))}</div>
      ${field("Barras de cinema (0 = nenhuma, 0.12 ≈ 2.35:1)", num("scene||letterbox", s.letterbox, 'min="0" max="0.2" step="0.01"'))}
      <div class="mut">A simulação usa a FÍSICA REAL do jogo (aviões: stall, teto, G; navios: leme, círculo de giro, encalhe). Waypoints e marcações só aparecem no editor.</div></div>
    ${warningsBox()}
    <div class="box"><h4>ARQUIVO</h4>
      <div class="row r2"><button class="b" data-a="new">📄 Nova</button><button class="b grn" data-a="save">💾 Salvar no navegador</button></div>
      <div class="row r2"><button class="b" data-a="export">⬇ Exportar .json</button><button class="b" data-a="import">⬆ Importar .json</button></div>
      <input type="file" id="stFile" accept=".json,application/json" style="display:none">
      ${saved.length ? `<div class="mut">Cenas salvas:</div>` + saved.map((n) => `<div class="li"><span class="nm">${esc(n)}</span><button class="b sm" data-a="open" data-n="${esc(n)}">Abrir</button><button class="b sm red" data-a="delsaved" data-n="${esc(n)}">✕</button></div>`).join("") : `<div class="mut">Nenhuma cena salva ainda. (A última cena é guardada automaticamente.)</div>`}</div>
    <div class="box"><h4>ATALHOS</h4><div class="mut">Espaço play/pause · ←/→ quadro (Shift = 1 s) · Home/End · 1/2/3 corta para a câmera · K grava key · H marcações · F vista livre · R gravar · Del apagar · Ctrl+Z/Y desfazer<br>Vista livre: botão direito do mouse + W A S D (Q/E sobe/desce, Shift acelera, roda ajusta a velocidade).</div></div>`;
  }
  function warningsBox() {
    const w = st.sim ? st.sim.warnings : []; if (!w.length) return "";
    return `<div class="box"><h4>⚠ AVISOS DA SIMULAÇÃO</h4>${w.slice(0, 12).map((x) => `<div class="warn">• ${esc(x.msg)}</div>`).join("")}</div>`;
  }
  function nationsFor(kind) { const set = new Set(); if (kind === "air") for (const d of Object.values(AIRCRAFT)) set.add(d.nation); else for (const d of SHIP_LIST) set.add(d.nation); return [...set]; }
  function typesFor(kind, nat) {
    const list = kind === "air" ? Object.values(AIRCRAFT) : SHIP_LIST;
    return list.filter((d) => d.nation === nat).sort((a, b) => (a.tier - b.tier) || String(a.name).localeCompare(b.name));
  }
  const chk = (f, v, label, tip) => `<label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0" ${tip ? `title="${esc(tip)}"` : ""}><input type="checkbox" data-f="${f}" ${v ? "checked" : ""}>${label}</label>`;
  // Per-bot behaviour: what it hunts, and exactly which of its weapons it may use
  function combatBox(e) {
    const id = e.id, ai = e.ai, air = e.kind === "air", d = air ? AIRCRAFT[e.type] : SHIPS[e.type];
    const modes = `<select data-f="ai|${id}|mode">${opt("", ai ? ai.mode : "", "Roteiro (só segue a rota, não luta)")}${opt("chase", ai ? ai.mode : "", "Perseguir (caça o alvo, sem atirar)")}${opt("attack", ai ? ai.mode : "", "Atacar (caça e atira)")}</select>`;
    let h = `<div class="box"><h4>COMBATE — IA do bot</h4>${field("Comportamento", modes)}`;
    if (!ai) return h + `<div class="mut">Com "Perseguir" ou "Atacar" o bot joga sozinho com a física real: sai da rota quando um inimigo (time oposto) chega perto e volta a seguir a rota se não houver alvo.</div></div>`;
    const enemies = st.scene.ents.filter((q) => q.team !== e.team);
    const ph = (v) => (v != null ? `placeholder="${v}"` : "");
    const nn = (k, v, extra, ph0) => `<input type="number" data-f="ai|${id}|${k}" value="${v != null ? v : ""}" ${extra || ""} ${ph0 != null ? `placeholder="${ph0}"` : ""}>`;
    h += `<div class="row r2">${field("Alvo", `<select data-f="ai|${id}|tgt">${opt("", ai.tgt || "", "Inimigo mais próximo")}${enemies.map((q) => opt(q.id, ai.tgt || "", entName(q))).join("")}</select>`)}${field("Ataca a partir de (m)", nn("engage", ai.engage, 'min="200" step="250"'))}</div>
      <div class="row r2">${field("Habilidade %", nn("skill", Math.round(ai.skill * 100), 'min="10" max="100" step="5"'))}${field(air ? "Distância da perseguição (m)" : "Distância de combate (m, 0 = auto)", nn("dist", ai.dist, 'min="0" step="50"'))}</div>`;
    if (ai.mode === "attack") {
      h += `<div class="mut" style="margin-top:4px">ARMAS permitidas:</div>`;
      h += `<div class="row r2">${chk(`ai|${id}|guns`, ai.guns, air ? "🔫 Canhão" : "🔫 Canhões principais")}${chk(`ai|${id}|missiles`, ai.missiles, air ? "🚀 Mísseis" : "🚀 Mísseis antinavio")}</div>`;
      if (air) h += `<div class="row r2">${field("Mísseis permitidos", `<select data-f="ai|${id}|msl">${opt("both", ai.msl, "IR e radar")}${opt("ir", ai.msl, "Só IR")}${opt("rad", ai.msl, "Só radar")}</select>`)}${field("Máx. de mísseis disparados", nn("maxMsl", ai.maxMsl, 'min="0" max="99"'))}</div>
        <div class="row r2">${chk(`ai|${id}|bombs`, ai.bombs, "💣 Bombas em navios")}${field("Bombas por passada", nn("stick", ai.stick, 'min="1" max="12"'))}</div>
        <div class="row r2">${field("Cadência do canhão %", nn("gunRate", Math.round(ai.gunRate * 100), 'min="20" max="100" step="10"'))}<label>&nbsp;<span class="mut">menor = rajadas curtas e espaçadas</span></label></div>`;
      else h += `<div class="row r2">${field("Máx. de mísseis disparados", nn("maxMsl", ai.maxMsl, 'min="0" max="99"'))}<label>&nbsp;</label></div>`;
      h += `<div class="row r2">${field("Pode atirar a partir de (s)", nn("from", ai.from, 'min="0" step="0.5"'))}${field("…até (s, 0 = fim)", nn("to", ai.to, 'min="0" step="0.5"'))}</div>`;
    }
    if (air) {
      h += `<div class="mut" style="margin-top:4px">DEFESA (vale também em "Perseguir"):</div><div class="row r2">${chk(`ai|${id}|flares`, ai.flares, "✨ Soltar flares", "quando um míssil inimigo está a caminho")}${chk(`ai|${id}|evade`, ai.evade, "↪ Manobra evasiva", "curva de quebra contra o míssil")}</div>`;
      h += `<div class="mut" style="margin-top:4px">MUNIÇÃO (vazio = a carga real do avião):</div><div class="row r3">${field("Canhão", nn("gunAmmo", ai.gunAmmo, "min=0", d && d.ammo))}${field("Míss. IR", nn("irN", ai.irN, "min=0", d && d.irMissileCount || 0))}${field("Míss. radar", nn("radN", ai.radN, "min=0", d && d.radarMissileCount || 0))}</div>
        <div class="row r2">${field("Flares", nn("flareN", ai.flareN, "min=0", d && d.flares || 0))}${field("Bombas", nn("bombN", ai.bombN, "min=0", d && d.bombCount || 0))}</div>`;
    } else if (ai.mode === "attack") {
      h += `<div class="row r2">${field("Mísseis antinavio (vazio = real)", nn("asmN", ai.asmN, "min=0", d && d.weapons && d.weapons.asm ? d.weapons.asm.reduce((a, q) => a + (q.count || 0), 0) : 0))}<label>&nbsp;</label></div>`;
    }
    return h + `<div class="mut">Acertos e erros são sorteados com semente fixa: a mesma cena sempre dá o mesmo resultado. Tudo o que o bot dispara vira ação na linha do tempo (🤖) e pode ser revisto/rebobinado.</div></div>`;
  }
  function panelEnts() {
    const s = st.scene, k = st.newKind, nats = nationsFor(k); if (!nats.includes(st.newNat)) st.newNat = nats[0];
    const types = typesFor(k, st.newNat); if (!types.find((d) => d.id === st.newType)) st.newType = types[0] ? types[0].id : "";
    const add = `<div class="box"><h4>ADICIONAR VEÍCULO (${s.ents.length}/${SC.MAX_ENT})</h4>
      <div class="row r2"><button class="b ${k === "air" ? "on" : ""}" data-a="newkind" data-v="air">✈ Avião</button><button class="b ${k === "ship" ? "on" : ""}" data-a="newkind" data-v="ship">🚢 Navio</button></div>
      <div class="row r2">${field("Nação", `<select data-a="newnat">${nats.map((n) => opt(n, st.newNat, NAT[n] || n)).join("")}</select>`)}${field("Modelo", `<select data-a="newtype">${types.map((d) => opt(d.id, st.newType, `T${d.tier} ${d.name}`)).join("")}</select>`)}</div>
      <div class="row r2"><button class="b grn" data-a="place" title="Clique no mapa para posicionar">📍 Posicionar no mapa</button><button class="b" data-a="addcenter">Adicionar no centro</button></div>
      <button class="b" data-a="addcam" style="width:100%" title="${k === "air" ? "O avião nasce exatamente na posição da câmera, com o rumo, a arfagem e a rolagem dela." : "O navio nasce na linha do mar, embaixo da câmera, apontando para onde ela olha (só o rumo)."}">🎥 Adicionar na posição da câmera</button>
      ${k === "ship" && !MAPS[s.map].waterLevel && MAPS[s.map].waterLevel !== 0 ? `<div class="warn">Este mapa não tem mar: escolha um mapa 🌊 para usar navios.</div>` : ""}</div>`;
    const list = `<div class="box"><h4>VEÍCULOS</h4>${s.ents.length ? s.ents.map((e) => `<div class="li ${st.sel && st.sel.type === "ent" && st.sel.id === e.id ? "sel" : ""}" data-a="selent" data-id="${e.id}"><span class="dot" style="background:${teamCol(e.team)}"></span><span class="nm">${e.kind === "air" ? "✈" : "🚢"} ${esc(entName(e))}</span><span class="mut">${e.route.length} wp</span></div>`).join("") : `<div class="mut">Nenhum veículo ainda.</div>`}</div>`;
    const e = selEnt();
    return add + list + (e ? entInspector(e) : "");
  }
  function entInspector(e) {
    const lim = SC.speedLimits(e.kind, e.type), u = SC.speedUnit(e.kind), disp = (v) => SC.displaySpeed(e.kind, v);
    const typesAll = typesFor(e.kind, (e.kind === "air" ? AIRCRAFT[e.type] : SHIPS[e.type]).nation);
    const id = e.id;
    const rows = e.route.map((w, i) => {
      const manual = w.thr != null;
      return `<tr><td style="width:18px;color:#fbbf24;font-weight:900">${i + 1}</td>
        <td>${num(`wp|${id}|${i}|x`, w.x, 'step="50"')}</td><td>${num(`wp|${id}|${i}|z`, w.z, 'step="50"')}</td>
        ${e.kind === "air" ? `<td>${num(`wp|${id}|${i}|y`, w.y, 'step="50" title="altitude (m)"')}</td>` : ""}
        <td><select data-f="wp|${id}|${i}|mode" title="Ao PASSAR por este waypoint o veículo passa a seguir esta ordem (a alavanca de potência muda de forma gradual, ~2,5 s de 0 a 100%)."><option value="spd" ${manual ? "" : "selected"}>vel.</option><option value="thr" ${manual ? "selected" : ""}>motor %</option></select></td>
        <td>${manual ? num(`wp|${id}|${i}|thr`, Math.round(w.thr * 100), `min="${e.kind === "air" ? 0 : -100}" max="100" step="5"`) : num(`wp|${id}|${i}|spd`, disp(w.spd), 'step="10"')}</td>
        <td>${num(`wp|${id}|${i}|rad`, w.rad, 'placeholder="auto" min="10" step="10" title="Raio de captura (m): quão perto precisa passar para pegar este waypoint e ir ao próximo. Vazio = automático. Ele sempre mira no CENTRO."')}</td>
        <td style="white-space:nowrap"><button class="b sm" data-a="wpup" data-id="${id}" data-i="${i}">↑</button><button class="b sm" data-a="wpdn" data-id="${id}" data-i="${i}">↓</button><button class="b sm red" data-a="wpdel" data-id="${id}" data-i="${i}">✕</button></td></tr>
        ${e.kind === "air" ? `<tr><td></td><td colspan="7"><span class="mut">trem:</span> <select data-f="wp|${id}|${i}|gear" style="width:64px"><option value="">—</option><option value="1" ${w.gear === 1 ? "selected" : ""}>baixo</option><option value="0" ${w.gear === 0 ? "selected" : ""}>recolhe</option></select> <span class="mut">flaps:</span> <select data-f="wp|${id}|${i}|flaps" style="width:64px"><option value="">—</option><option value="0" ${w.flaps === 0 ? "selected" : ""}>0</option><option value="1" ${w.flaps === 1 ? "selected" : ""}>pouso</option><option value="2" ${w.flaps === 2 ? "selected" : ""}>combate</option></select></td></tr>` : ""}`;
    }).join("");
    return `<div class="box"><h4>${e.kind === "air" ? "AVIÃO" : "NAVIO"} SELECIONADO</h4>
      <div class="mut">${esc(SC.describeVehicle(e.kind, e.type))}</div>
      <div class="row r2">${field("Nome (opcional)", `<input type="text" data-f="ent|${id}|name" value="${esc(e.name)}" maxlength="40">`)}${field("Time / cor", `<select data-f="ent|${id}|team">${opt(0, e.team, "Azul")}${opt(1, e.team, "Vermelho")}</select>`)}</div>
      ${field("Modelo", `<select data-f="ent|${id}|type">${typesAll.map((d) => opt(d.id, e.type, `T${d.tier} ${d.name}`)).join("")}</select>`)}
      <div class="row r3">${field("X (m)", num(`ent|${id}|x`, e.x, 'step="50"'))}${field("Z (m)", num(`ent|${id}|z`, e.z, 'step="50"'))}${e.kind === "air" ? field("Altitude (m)", num(`ent|${id}|y`, e.y, 'step="50"')) : field("Aparece em (s)", num(`ent|${id}|t0`, e.t0, 'step="0.5" min="0"'))}</div>
      <div class="row r3">${field("Rumo (°)", num(`ent|${id}|hdg`, e.hdg, 'step="5"'))}${field(`Vel. inicial (${u})`, num(`ent|${id}|spd`, disp(e.spd), `step="10" min="0" max="${disp(e.kind === "air" ? lim.dive : lim.max)}"`))}${e.kind === "air" ? field("Aparece em (s)", num(`ent|${id}|t0`, e.t0, 'step="0.5" min="0"')) : `<label>&nbsp;<span class="mut">máx ${disp(lim.max)} ${u}</span></label>`}</div>
      ${e.kind === "air" ? `<div class="row r2">${field("Arfagem inicial (°, + = nariz p/ cima)", num(`ent|${id}|pitch`, e.pitch || 0, 'step="5" min="-89" max="89"'))}${field("Rolagem inicial (°, + = asa direita p/ baixo)", num(`ent|${id}|roll`, e.roll || 0, 'step="5" min="-180" max="180"'))}</div>` : ""}
      <div class="row r2">${field("Motor inicial % (vazio = automático p/ vel.)", `<input type="number" data-f="ent|${id}|thr0" value="${e.thr0 != null ? Math.round(e.thr0 * 100) : ""}" min="0" max="100" step="5" placeholder="auto">`)}<label>&nbsp;<span class="mut">Cada waypoint muda o motor/velocidade DEPOIS de capturado, de forma gradual.</span></label></div>
      ${e.kind === "air" ? `<div class="mut">Limites reais: máx ${disp(lim.max)} ${u} (mergulho ${disp(lim.dive)}) · stall ≈ ${disp(lim.stall)} ${u}. Abaixo do stall ou subindo reto com pouca potência o avião ESTOLA, como na partida.</div>` : `<div class="mut">Máx ${disp(lim.max)} ${u}. A velocidade real segue aceleração, leme e círculo de giro do navio.</div>`}
      <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-f="ent|${id}|loop" ${e.loop ? "checked" : ""}>repetir a rota em loop</label></div>
    <div class="box"><h4>ROTA (${e.route.length}/${SC.MAX_WP}) — o piloto mira sempre no centro</h4>
      <div class="row r2"><button class="b ${st.tool === "wp" ? "on" : ""}" data-a="tool" data-v="wp">➕ Adicionar no mapa</button><button class="b red" data-a="clearroute" data-id="${id}">Limpar rota</button></div>
      ${e.route.length ? `<table><tr class="mut"><td>#</td><td>X</td><td>Z</td>${e.kind === "air" ? "<td>Alt</td>" : ""}<td></td><td>depois de passar: ${u} / motor %</td><td>Raio</td><td></td></tr>${rows}</table>` : `<div class="mut">Sem waypoints: o veículo segue reto no rumo inicial.</div>`}</div>
    ${combatBox(e)}
    <div class="row r2"><button class="b" data-a="dup" data-id="${id}">⧉ Duplicar</button><button class="b red" data-a="delent" data-id="${id}">🗑 Apagar veículo</button></div>`;
  }
  function panelCams() {
    const s = st.scene, ci = st.camIdx, c = s.cams[ci];
    const head = `<div class="row r3">${[0, 1, 2].map((i) => `<button class="b ${ci === i ? "on" : ""}" data-a="camsel" data-i="${i}" style="border-color:${CAMCOL[i]}">C${i + 1}</button>`).join("")}</div>`;
    let body = `<div class="box"><h4 style="color:${CAMCOL[ci]}">CÂMERA ${ci + 1}</h4>
      <div class="row r2">${field("Nome", `<input type="text" data-f="cam|${ci}|name" value="${esc(c.name)}" maxlength="30">`)}${field("Tipo", `<select data-f="cam|${ci}|mode">${opt("keys", c.mode, "Keyframes (movimento livre)")}${opt("follow", c.mode, "Seguir veículo(s)")}${opt("orbit", c.mode, "Orbitar veículo")}</select>`)}</div>
      <div class="row r2">${field("Zoom / FOV (°)", num(`cam|${ci}|fov`, c.fov, 'min="8" max="110" step="1"'))}${field("Tremor (m)", num(`cam|${ci}|shake`, c.shake, 'min="0" max="6" step="0.05"'))}</div></div>`;
    if (c.mode === "keys") {
      body += `<div class="box"><h4>KEYFRAMES (${c.keys.length}/${SC.MAX_KEYS})</h4>
        <div class="mut">Voe a vista livre até o enquadramento, vá ao instante desejado na linha do tempo e clique em <b>🔑 Key</b>. A câmera interpola entre as keys (suave ou linear). "Olhar para" pode ser um veículo (acompanha o movimento).</div>
        <div class="row r2"><button class="b grn" data-a="key">🔑 Gravar key aqui (K)</button><button class="b" data-a="gocam" title="Leva a vista livre para onde esta câmera está agora">↪ Vista livre = esta câmera</button></div>
        ${c.keys.map((k, i) => `<div class="box" style="padding:6px"><div style="display:flex;gap:6px;align-items:center"><b style="color:${CAMCOL[ci]}">#${i + 1}</b><span class="mut">${fmtT(k.t)} s</span><span style="flex:1"></span><button class="b sm" data-a="keygo" data-i="${i}">ir</button><button class="b sm" data-a="keyfly" data-i="${i}" title="Vista livre = esta key">👁</button><button class="b sm red" data-a="keydel" data-i="${i}">✕</button></div>
          <div class="row r4">${field("t (s)", num(`key|${ci}|${i}|t`, k.t, 'step="0.1" min="0"'))}${field("X", num(`key|${ci}|${i}|x`, k.x, 'step="25"'))}${field("Alt", num(`key|${ci}|${i}|y`, k.y, 'step="10"'))}${field("Z", num(`key|${ci}|${i}|z`, k.z, 'step="25"'))}</div>
          <div class="row r2">${field("Olhar para", `<select data-f="key|${ci}|${i}|look">${targetOpts(k.look, "ponto fixo")}</select>`)}${field("Preso a (posição relativa)", `<select data-f="key|${ci}|${i}|at">${opt("", k.at || "", "mundo (X/Alt/Z)")}${s.ents.map((e) => opt(e.id, k.at || "", entName(e))).join("")}</select>`)}</div>
          ${k.look ? "" : `<div class="row r3">${field("Alvo X", num(`key|${ci}|${i}|lx`, k.lx, 'step="25"'))}${field("Alvo Alt", num(`key|${ci}|${i}|ly`, k.ly, 'step="10"'))}${field("Alvo Z", num(`key|${ci}|${i}|lz`, k.lz, 'step="25"'))}</div>`}
          <div class="row r3">${field("FOV", num(`key|${ci}|${i}|fov`, k.fov, 'min="8" max="110"'))}${field("Rolagem (°)", num(`key|${ci}|${i}|roll`, k.roll, 'step="1"'))}${field("Transição até a próxima", `<select data-f="key|${ci}|${i}|ease">${opt("smooth", k.ease, "suave")}${opt("linear", k.ease, "linear / spline")}${opt("hold", k.ease, "parada")}</select>`)}</div>
          ${k.at ? `<div class="mut">Com "preso a", X/Alt/Z são o deslocamento (esq/cima/frente) no referencial do veículo.</div>` : ""}</div>`).join("")}</div>`;
    } else if (c.mode === "follow") {
      const f = c.follow;
      body += `<div class="box"><h4>SEGUIR</h4>
        <div class="mut">Marque quem ela segue. Com mais de um e "alternar a cada" &gt; 0, ela corta de um para o outro em ciclo.</div>
        ${s.ents.length ? s.ents.map((e) => `<label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0"><input type="checkbox" data-f="follow|${ci}|ent:${e.id}" ${f.ents.includes(e.id) ? "checked" : ""}><span class="dot" style="background:${teamCol(e.team)}"></span>${esc(entName(e))}</label>`).join("") : `<div class="mut">Adicione veículos primeiro.</div>`}
        <div class="mut" style="margin-top:6px">🎯 Projéteis (a câmera pega o míssil/bomba assim que for lançado e fica nele até 1,6 s depois do impacto; antes disso segue o próximo item marcado, por ex. quem vai lançar):</div>
        ${projSpecs().map((q) => `<label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0"><input type="checkbox" data-f="follow|${ci}|ent:${q}" ${f.ents.includes(q) ? "checked" : ""}>🎯 ${esc(specName(q))}</label>`).join("")}
        ${f.ents.length > 1 ? `<div class="mut">Ordem de prioridade (sem alternar): ${f.ents.map((q) => esc(specName(q))).join(" → ")}</div>` : ""}
        <div class="row r2">${field("Alternar a cada (s) — 0 = não", num(`follow|${ci}|every`, f.every, 'min="0" step="0.5"'))}${field("Atraso da câmera (s)", num(`follow|${ci}|lag`, f.lag, 'min="0" max="3" step="0.05"'))}</div>
        <div class="row r4">${field("Ângulo °", num(`follow|${ci}|azim`, f.azim, 'step="15" title="0 = atrás · 90 = esquerda · 180 = frente · -90 = direita"'))}${field("Dist. (m)", num(`follow|${ci}|dist`, f.dist, 'step="5"'))}${field("Altura (m)", num(`follow|${ci}|height`, f.height, 'step="2"'))}${field("Olhar à frente", num(`follow|${ci}|lookAhead`, f.lookAhead, 'step="10"'))}</div>
        <div class="row r3">${[["Atrás", 0, 60, 14], ["Lado E", 90, 70, 8], ["Lado D", -90, 70, 8], ["Frente", 180, 80, 6], ["Alto", 0, 25, 220], ["Rasante", 35, 90, 2]].map((p) => `<button class="b sm" data-a="folpreset" data-p="${p.slice(1).join(",")}">${p[0]}</button>`).join("")}</div></div>`;
    } else {
      const o = c.orbit;
      body += `<div class="box"><h4>ÓRBITA</h4>${field("Veículo ou projétil", `<select data-f="orbit|${ci}|ent">${targetOpts(o.ent, "—")}</select>`)}
        <div class="row r2">${field("Raio (m)", num(`orbit|${ci}|radius`, o.radius, 'step="5"'))}${field("Altura (m)", num(`orbit|${ci}|height`, o.height, 'step="5"'))}${field("Velocidade (°/s)", num(`orbit|${ci}|speed`, o.speed, 'step="1"'))}${field("Ângulo inicial °", num(`orbit|${ci}|start`, o.start, 'step="15"'))}</div></div>`;
    }
    return head + body;
  }
  function panelActs() {
    const s = st.scene, list = s.actions.slice().sort((a, b) => a.t - b.t);
    const add = `<div class="box"><h4>ADICIONAR AÇÃO NO INSTANTE ${fmtT(st.T)}</h4><div class="row r2">${Object.keys(ACT_LABEL).map((k) => `<button class="b sm" data-a="addact" data-k="${k}">${ACT_LABEL[k]}</button>`).join("")}</div>
      <div class="mut">Efeitos reais do jogo: tracers, projéteis de navio, mísseis, flares, explosões, incêndio, som 3D da câmera ativa.</div></div>`;
    const lst = `<div class="box"><h4>AÇÕES (${s.actions.length}/${SC.MAX_ACT})</h4>${list.length ? list.map((a) => { const e = a.ent ? entById(a.ent) : null; return `<div class="li ${st.sel && st.sel.type === "act" && st.sel.id === a.id ? "sel" : ""}" data-a="selact" data-id="${a.id}"><span class="dot" style="background:${ACT_COL[a.kind]}"></span><span class="nm">${ACT_LABEL[a.kind]} · ${e ? esc(entName(e)) : "mapa"}</span><span class="mut">${fmtT(a.t)}</span></div>`; }).join("") : `<div class="mut">Nenhuma ação.</div>`}</div>`;
    const a = st.sel && st.sel.type === "act" ? s.actions.find((x) => x.id === st.sel.id) : null;
    let insp = "";
    if (a) {
      const id = a.id, needT = a.kind === "fire" || a.kind === "missile";
      const entSel = (f, cur, none) => `<select data-f="act|${id}|${f}">${none ? opt("", cur || "", none) : ""}${s.ents.map((e) => opt(e.id, cur || "", entName(e))).join("")}</select>`;
      insp = `<div class="box"><h4>${ACT_LABEL[a.kind]}</h4>
        <div class="row r3">${field("Instante (s)", num(`act|${id}|t`, a.t, 'step="0.1" min="0"'))}${a.kind === "fire" || a.kind === "flare" ? field("Duração (s)", num(`act|${id}|dur`, a.dur, 'step="0.5" min="0"')) : ""}<button class="b sm" data-a="acthere" style="align-self:end">usar tempo atual</button></div>
        ${a.kind !== "blast" ? field("Quem executa", entSel("ent", a.ent)) : ""}
        ${needT ? field("Alvo (inimigo)", entSel("tgt", a.tgt, "— ponto no mapa —")) : ""}
        ${a.kind === "bomb" ? `${field("Navio-alvo (opcional, para o acerto)", entSel("tgt", a.tgt, "— nenhum (cai onde cair) —"))}<div class="row r2">${field("Bombas", num(`act|${id}|n`, a.n || 1, 'min="1" max="12"'))}${field("Intervalo (s)", num(`act|${id}|gap`, a.gap || 0.2, 'min="0.08" max="3" step="0.05"'))}</div>
        <label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0"><input type="checkbox" data-f="act|${id}|kill" ${a.kill ? "checked" : ""}>destrói o navio se acertar</label><div class="mut">Cai com a velocidade do avião (balística). Acerta se cair sobre o casco.</div>` : ""}
        ${(a.kind === "blast" || (needT && !a.tgt)) ? `<div class="row r2">${field("Alvo X", num(`act|${id}|tx`, a.tx, 'step="50"'))}${field("Alvo Z", num(`act|${id}|tz`, a.tz, 'step="50"'))}</div><button class="b sm" data-a="pickpt">🎯 Escolher o ponto no mapa</button>` : ""}
        ${a.kind === "blast" ? field("Tamanho", num(`act|${id}|size`, a.size, 'min="0.2" max="6" step="0.2"')) : ""}
        ${needT ? `<label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0"><input type="checkbox" data-f="act|${id}|hit" ${a.hit ? "checked" : ""}>acerta o alvo</label>
        <label style="flex-direction:row;align-items:center;gap:6px;text-transform:none;font-size:12px;color:#e2e8f0"><input type="checkbox" data-f="act|${id}|kill" ${a.kill ? "checked" : ""}>destrói o alvo ao acertar</label>` : ""}
        <button class="b red" data-a="delact">🗑 Apagar ação</button></div>`;
    }
    const au = (st.sim && st.sim.auto) || [];
    const autoBox = au.length ? `<div class="box"><h4>🤖 AÇÕES DOS BOTS (${au.length}) — geradas pela IA</h4><div class="mut">Clique para ir ao instante. Mude o comportamento no painel Veículos.</div>${au.slice().sort((x, y) => x.t - y.t).slice(0, 120).map((a) => { const e = a.ent ? entById(a.ent) : null, tg = a.tgt ? entById(a.tgt) : null; return `<div class="li" data-a="seekto" data-t="${a.t}"><span class="dot" style="background:${ACT_COL[a.kind] || "#fff"}"></span><span class="nm">${ACT_LABEL[a.kind] || a.kind} · ${e ? esc(entName(e)) : "?"}${tg ? " → " + esc(entName(tg)) : ""}${a.kill ? " ☠" : ""}</span><span class="mut">${fmtT(a.t)}</span></div>`; }).join("")}</div>` : "";
    return add + lst + autoBox + insp;
  }
  function renderPanel() {
    if (!built) return;
    renderTop();
    const sc = bodyEl.scrollTop;
    bodyEl.innerHTML = st.tab === "scene" ? panelScene() : st.tab === "ents" ? panelEnts() : st.tab === "cams" ? panelCams() : panelActs();
    bodyEl.scrollTop = sc;
    const f = bodyEl.querySelector("#stFile"); if (f) f.onchange = onImportFile;
    updateHint();
  }
  function updateHint() {
    let h = "";
    if (st.tool === "wp") h = "➕ <b>Waypoints:</b> clique no mapa para adicionar à rota do veículo selecionado. Esc volta a selecionar.";
    else if (st.tool === "place") h = "📍 Clique no mapa para posicionar o veículo. Esc cancela.";
    else if (st.tool === "pick") h = "🎯 Clique no mapa para escolher o ponto.";
    else if (st.view === "free") h = `Vista livre: <b>botão direito + mouse</b> gira, <b>WASD / Q E</b> move a <b>${Math.round(st.fly.spd)} m/s</b> (<b>[ ]</b> / roda = velocidade, Shift = 4x, segurar <b>C</b> = devagar). Posicione e use <b>🔑 Key</b>.`;
    else if (st.view === "prog") h = "Vista PROGRAMA = exatamente o que a gravação mostra (sem marcações).";
    hintEl.innerHTML = h; hintEl.style.display = h && !st.rec ? "block" : "none";
  }

  // ---------------------------------------------------------------- saved scenes
  function loadSaved() { try { return Object.keys(JSON.parse(localStorage.getItem(LS_SCENES) || "{}")); } catch (e) { return []; } }
  function saveNamed() { try { const all = JSON.parse(localStorage.getItem(LS_SCENES) || "{}"); all[st.scene.name] = st.scene; localStorage.setItem(LS_SCENES, JSON.stringify(all)); toast("Cena salva: " + st.scene.name, "#4ade80"); renderPanel(); } catch (e) { toast("Não foi possível salvar (armazenamento bloqueado). Use Exportar .json.", "#f87171"); } }
  function openNamed(n) { try { const all = JSON.parse(localStorage.getItem(LS_SCENES) || "{}"); if (all[n]) loadScene(all[n], "Cena aberta: " + n); } catch (e) { toast("Falha ao abrir.", "#f87171"); } }
  function delNamed(n) { try { const all = JSON.parse(localStorage.getItem(LS_SCENES) || "{}"); delete all[n]; localStorage.setItem(LS_SCENES, JSON.stringify(all)); renderPanel(); } catch (e) { /* ignore */ } }
  function exportJSON() {
    const blob = new Blob([SC.sceneToJSON(st.scene)], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = (st.scene.name || "cena").replace(/[^\w\- ]+/g, "_") + ".heavyair-scene.json"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function onImportFile(ev) { const f = ev.target.files && ev.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { loadScene(JSON.parse(String(r.result)), "Cena importada"); } catch (e) { toast("Arquivo inválido.", "#f87171"); } }; r.readAsText(f); }

  // ---------------------------------------------------------------- field editing
  function setField(spec, el) {
    const p = spec.split("|"), kind = p[0], s = st.scene;
    const raw = el.type === "checkbox" ? el.checked : el.value, n = parseFloat(raw);
    const numv = Number.isFinite(n) ? n : null;
    if (kind === "scene") {
      const k = p[2];
      if (k === "name") s.name = String(raw).slice(0, 60);
      else if (k === "map") { s.map = raw; st.mapImgId = ""; st.cache.clear(); frameMapOnScene(); }
      else if (k === "weather") s.weather = raw;
      else if (k === "time") s.time = raw;
      else if (numv != null) s[k] = numv;
      if (k === "duration") { st.tl.t0 = 0; st.tl.t1 = clamp(numv || 30, 2, 600); }
    } else if (kind === "ent") {
      const e = entById(p[1]); if (!e) return; const k = p[2];
      if (k === "name") e.name = String(raw);
      else if (k === "team") e.team = parseInt(raw, 10) === 1 ? 1 : 0;
      else if (k === "type") { e.type = raw; e.spd = Math.min(e.spd, SC.speedLimits(e.kind, raw).max); }
      else if (k === "loop") e.loop = Boolean(raw);
      else if (k === "spd") { if (numv != null) e.spd = SC.parseSpeed(e.kind, numv); }
      else if (k === "thr0") { if (numv == null) delete e.thr0; else e.thr0 = clamp(numv / 100, 0, 1); }
      else if (numv != null) e[k] = numv;
    } else if (kind === "ai") {
      const e = entById(p[1]); if (!e) return; const k = p[2];
      if (k === "mode") { if (!raw) delete e.ai; else { e.ai = e.ai || SC.cleanAi({ mode: raw }, e.kind); e.ai.mode = raw; } }
      else if (e.ai) {
        if (k === "tgt") e.ai.tgt = raw || null;
        else if (k === "msl") e.ai.msl = raw;
        else if (["guns", "missiles", "flares", "evade", "bombs"].includes(k)) e.ai[k] = Boolean(raw);
        else if (["gunAmmo", "irN", "radN", "flareN", "bombN", "asmN"].includes(k)) { if (numv == null) delete e.ai[k]; else e.ai[k] = numv; }
        else if (k === "skill" || k === "gunRate") { if (numv != null) e.ai[k] = numv / 100; }
        else if (numv != null) e.ai[k] = numv;
      }
    } else if (kind === "wp") {
      const e = entById(p[1]); if (!e) return; const w = e.route[parseInt(p[2], 10)]; if (!w) return; const k = p[3];
      if (k === "mode") { if (raw === "thr") { w.thr = e.kind === "air" ? 0.6 : 0.5; delete w.spd; } else { delete w.thr; w.spd = e.spd; } }
      else if (k === "spd") { if (numv != null) { w.spd = SC.parseSpeed(e.kind, numv); delete w.thr; } }
      else if (k === "thr") { if (numv != null) { w.thr = numv / 100; delete w.spd; } }
      else if (k === "rad") { if (numv == null) delete w.rad; else w.rad = numv; }
      else if (k === "gear" || k === "flaps") { if (raw === "") delete w[k]; else w[k] = parseInt(raw, 10); }
      else if (numv != null) w[k] = numv;
    } else if (kind === "cam") {
      const c = s.cams[parseInt(p[1], 10)]; const k = p[2];
      if (k === "name" || k === "mode") c[k] = String(raw); else if (numv != null) c[k] = numv;
    } else if (kind === "key") {
      const c = s.cams[parseInt(p[1], 10)], k = c.keys[parseInt(p[2], 10)]; if (!k) return; const f = p[3];
      if (f === "look" || f === "at") k[f] = raw || null; else if (f === "ease") k.ease = raw; else if (numv != null) k[f] = numv;
      if (f === "t") c.keys.sort((a, b) => a.t - b.t);
    } else if (kind === "follow") {
      const c = s.cams[parseInt(p[1], 10)], f = c.follow;
      if (p[2].startsWith("ent:")) { const id = p[2].slice(4); f.ents = f.ents.filter((x) => x !== id); if (raw) f.ents.push(id); }
      else if (numv != null) f[p[2]] = numv;
    } else if (kind === "orbit") {
      const o = s.cams[parseInt(p[1], 10)].orbit; if (p[2] === "ent") o.ent = raw || null; else if (numv != null) o[p[2]] = numv;
    } else if (kind === "act") {
      const a = s.actions.find((x) => x.id === p[1]); if (!a) return; const k = p[2];
      if (k === "ent" || k === "tgt") a[k] = raw || null; else if (k === "hit" || k === "kill") a[k] = Boolean(raw); else if (numv != null) a[k] = numv;
    }
    commit({ fit: false });
  }

  // ---------------------------------------------------------------- actions (buttons)
  function addEntity(x, z) {
    if (st.scene.ents.length >= SC.MAX_ENT) { toast("Máximo de " + SC.MAX_ENT + " veículos.", "#fbbf24"); return; }
    if (!st.newType) return;
    if (st.newKind === "ship" && st.scene.map && !(MAPS[st.scene.map].waterLevel != null)) { toast("Este mapa não tem mar.", "#fbbf24"); }
    const e = SC.newEntity(st.newKind, st.newType, x, z, 0); st.scene.ents.push(e); st.sel = { type: "ent", id: e.id }; st.tab = "ents"; commit(); return entById(e.id);
  }
  /** new vehicle at the camera on screen (free view, or the camera being previewed): aircraft take its position and its whole attitude
   *  (heading, pitch, roll); ships sit on the sea under it and only take the heading. */
  function addEntityAtCamera() {
    const c = viewCam(st.T); if (!c) return;
    const dx = c.lx - c.x, dy = c.ly - c.y, dz = c.lz - c.z, hl = Math.hypot(dx, dz);
    const yawDeg = Math.round(((Math.atan2(dx, dz) * 180 / Math.PI) % 360 + 360) % 360 * 10) / 10;
    const pitchDeg = Math.round(Math.atan2(dy, hl || 1e-6) * 180 / Math.PI * 10) / 10;
    const half = HA_CONFIG.mapHalfSize, x = Math.round(clamp(c.x, -half, half)), z = Math.round(clamp(c.z, -half, half));
    if (st.newKind === "ship") {
      try { const f = getSeaField(st.scene.map), d = SHIPS[st.newType]; if (f && d && f.dist(x, z) < shipMargin(d)) toast("A câmera está sobre terra ou água rasa: o navio pode ficar encalhado.", "#fbbf24"); } catch (e) { /* ignore */ }
    }
    const e = addEntity(x, z); if (!e) return;
    e.hdg = yawDeg;
    if (e.kind === "air") {
      let y = c.y;
      const ground = Math.max(sampleTerrainHeight(x, z, st.scene.map), getMapDef(st.scene.map).waterLevel != null ? getMapDef(st.scene.map).waterLevel : -1e9);
      if (y < ground + 15) { y = ground + 30; toast("A câmera estava rente ao chão: o avião foi colocado 30 m acima do terreno.", "#fbbf24"); }
      e.y = Math.round(y);
      e.pitch = Math.max(-89, Math.min(89, pitchDeg));
      e.roll = Math.round(-(c.roll || 0) * 10) / 10;                     // camera roll + = the image banks left; aircraft roll + = right wing down
    }
    commit(); renderPanel();
    toast(e.kind === "air" ? `Avião na câmera: rumo ${e.hdg}°, arfagem ${e.pitch || 0}°, rolagem ${e.roll || 0}°, ${e.y} m.` : `Navio na câmera: rumo ${e.hdg}°.`, "#86efac");
  }
  const lastSpeedFor = (e) => (e.route.length ? e.route[e.route.length - 1].spd : e.spd);
  function addWaypoint(e, x, z) {
    if (e.route.length >= SC.MAX_WP) { toast("Máximo de waypoints.", "#fbbf24"); return; }
    const last = e.route[e.route.length - 1]; const w = SC.newWaypoint(e.kind, e.type, x, z, last && last.y != null ? last.y : e.y, last && last.spd != null ? last.spd : e.spd);
    e.route.push(w); commit();
  }
  function upsertKey() {
    const ci = st.camIdx, c = st.scene.cams[ci]; if (c.mode !== "keys") { toast("A câmera " + (ci + 1) + " não está no modo Keyframes.", "#fbbf24"); return; }
    const v = st.view === "free" ? flyCam() : viewCam(st.T);
    const near = c.keys.find((k) => Math.abs(k.t - st.T) < 0.04);
    const k = near || { t: st.T, look: null, at: null, roll: 0, ease: "smooth" };
    k.t = Math.round(st.T * 100) / 100; k.x = Math.round(v.x * 10) / 10; k.y = Math.round(v.y * 10) / 10; k.z = Math.round(v.z * 10) / 10; k.lx = Math.round(v.lx * 10) / 10; k.ly = Math.round(v.ly * 10) / 10; k.lz = Math.round(v.lz * 10) / 10; k.fov = Math.round(v.fov || c.fov); k.look = null; k.at = null;
    if (!near) c.keys.push(k); c.keys.sort((a, b) => a.t - b.t); st.sel = { type: "key", cam: ci, t: k.t }; st.tab = "cams"; commit(); toast("Key gravada na câmera " + (ci + 1) + " em " + fmtT(k.t) + " s");
  }
  function addCut(i) {
    const cuts = st.scene.cuts, t = Math.round(st.T * 100) / 100; const ex = cuts.find((c) => Math.abs(c.t - t) < 0.05);
    if (ex) ex.cam = i; else cuts.push({ t, cam: i, trans: "cut", dur: 0.5 });
    cuts.sort((a, b) => a.t - b.t); st.sel = { type: "cut", t }; commit({ panel: false });
  }
  function deleteSelection() {
    const s = st.sel, sc = st.scene; if (!s) return;
    if (s.type === "ent") { sc.ents = sc.ents.filter((e) => e.id !== s.id); sc.actions = sc.actions.filter((a) => a.ent !== s.id && a.tgt !== s.id); }
    else if (s.type === "act") sc.actions = sc.actions.filter((a) => a.id !== s.id);
    else if (s.type === "key") { const c = sc.cams[s.cam]; if (c.keys.length > 1) c.keys = c.keys.filter((k) => Math.abs(k.t - s.t) > 0.005); }
    else if (s.type === "cut") { if (sc.cuts.length > 1) sc.cuts = sc.cuts.filter((c, i) => !(i > 0 && Math.abs(c.t - s.t) < 0.005)); }
    else if (s.type === "wp") { const e = entById(s.id); if (e) e.route.splice(s.i, 1); }
    st.sel = null; commit();
  }
  function togglePlay() {
    if (!st.playing && st.T >= st.scene.duration - 0.02) setT(0, true);
    st.playing = !st.playing; try { SFX.unlock && SFX.unlock(); } catch (e) { /* ignore */ }
    if (!st.playing && player) player.silence();
    renderTop();
  }

  function onClick(ev) {
    const t = ev.target.closest("[data-a]"); if (!t) return;
    const a = t.dataset.a, v = t.dataset.v, id = t.dataset.id, i = t.dataset.i != null ? parseInt(t.dataset.i, 10) : null;
    if (t.tagName === "SELECT" || t.tagName === "INPUT") return;
    switch (a) {
      case "close": close(); break;
      case "view": st.view = v; if (v.startsWith("c")) st.camIdx = parseInt(v.slice(1), 10) - 1; renderPanel(); break;
      case "marks": st.marks = !st.marks; if (player) player.setMarkersEnabled(st.marks); renderTop(); drawAll(); break;
      case "map": st.showMap = !st.showMap; renderTop(); drawAll(); break;
      case "undo": doUndo(false); break; case "redo": doUndo(true); break;
      case "rec": startRec(); break;
      case "tab": st.tab = v; renderPanel(); break;
      case "t0": setT(0, true); break; case "t1": setT(st.scene.duration, true); break;
      case "stepb": st.playing = false; setT(st.T - 1 / 30); renderTop(); break; case "stepf": st.playing = false; setT(st.T + 1 / 30); renderTop(); break;
      case "play": togglePlay(); break;
      case "cut": addCut(i); break;
      case "cutfade": { const c = st.sel && st.sel.type === "cut" ? st.scene.cuts.find((q) => Math.abs(q.t - st.sel.t) < 0.005) : null; if (c && c !== st.scene.cuts[0]) { c.trans = c.trans === "fade" ? "cut" : "fade"; commit({ panel: false }); toast("Transição: " + (c.trans === "fade" ? "fade pelo preto" : "corte seco")); } else toast("Selecione um corte (na faixa CORTES) para mudar a transição.", "#fbbf24"); break; }
      case "key": upsertKey(); break;
      case "del": deleteSelection(); break;
      case "tool": st.tool = st.tool === v ? "select" : v; renderPanel(); break;
      case "mapfit": frameMapOnScene(); drawAll(); break;
      case "new": loadScene(SC.newScene(st.scene.map), "Nova cena"); break;
      case "save": saveNamed(); break;
      case "export": exportJSON(); break;
      case "import": { const f = bodyEl.querySelector("#stFile"); if (f) f.click(); break; }
      case "open": openNamed(t.dataset.n); break;
      case "delsaved": delNamed(t.dataset.n); break;
      case "newkind": st.newKind = v; st.newNat = ""; st.newType = ""; renderPanel(); break;
      case "place": if (st.newType) { st.tool = "place"; st.showMap = true; renderPanel(); } break;
      case "addcenter": addEntity(st.mapView.cx, st.mapView.cz); break;
      case "addcam": addEntityAtCamera(); break;
      case "camspd": stepCamSpeed(parseFloat(v) || 1); break;
      case "selent": st.sel = { type: "ent", id }; st.tab = "ents"; renderPanel(); drawAll(); break;
      case "delent": st.sel = { type: "ent", id }; deleteSelection(); break;
      case "dup": { const e = entById(id); if (e && st.scene.ents.length < SC.MAX_ENT) { const c = JSON.parse(JSON.stringify(e)); c.id = "e" + Math.random().toString(36).slice(2, 8); c.x += 200; c.z += 200; c.route.forEach((w) => { w.x += 200; w.z += 200; }); st.scene.ents.push(c); st.sel = { type: "ent", id: c.id }; commit(); } break; }
      case "clearroute": { const e = entById(id); if (e) { e.route = []; commit(); } break; }
      case "wpdel": { const e = entById(id); if (e) { e.route.splice(i, 1); commit(); } break; }
      case "wpup": { const e = entById(id); if (e && i > 0) { [e.route[i - 1], e.route[i]] = [e.route[i], e.route[i - 1]]; commit(); } break; }
      case "wpdn": { const e = entById(id); if (e && i < e.route.length - 1) { [e.route[i + 1], e.route[i]] = [e.route[i], e.route[i + 1]]; commit(); } break; }
      case "camsel": st.camIdx = i; renderPanel(); drawAll(); break;
      case "gocam": { const o = {}; st.ce.evalCamera(st.camIdx, st.T, o); flyFrom(o); st.view = "free"; renderPanel(); break; }
      case "keygo": { const k = st.scene.cams[st.camIdx].keys[i]; if (k) { setT(k.t); st.sel = { type: "key", cam: st.camIdx, t: k.t }; drawAll(); } break; }
      case "keyfly": { const k = st.scene.cams[st.camIdx].keys[i]; if (k) { flyFrom({ x: k.x, y: k.y, z: k.z, lx: k.lx, ly: k.ly, lz: k.lz, fov: k.fov }); st.view = "free"; renderPanel(); } break; }
      case "keydel": { const c = st.scene.cams[st.camIdx]; if (c.keys.length > 1) { c.keys.splice(i, 1); commit(); } break; }
      case "folpreset": { const f = st.scene.cams[st.camIdx].follow, p = t.dataset.p.split(",").map(Number); f.azim = p[0]; f.dist = p[1]; f.height = p[2]; commit(); break; }
      case "addact": { const e = selEnt() || st.scene.ents[0]; if (!e && t.dataset.k !== "blast") { toast("Adicione um veículo primeiro.", "#fbbf24"); break; } const x = SC.newAction(t.dataset.k, e ? e.id : null, Math.round(st.T * 10) / 10); if (x.kind === "blast") { x.tx = st.mapView.cx; x.tz = st.mapView.cz; } st.scene.actions.push(x); st.sel = { type: "act", id: x.id }; commit(); break; }
      case "seekto": { const tt = parseFloat(t.dataset.t); if (Number.isFinite(tt)) setT(Math.max(0, tt - 1), true); renderPanel(); drawAll(); break; }
      case "selact": st.sel = { type: "act", id }; renderPanel(); drawAll(); break;
      case "acthere": { const x = st.scene.actions.find((q) => st.sel && q.id === st.sel.id); if (x) { x.t = Math.round(st.T * 10) / 10; commit(); } break; }
      case "delact": deleteSelection(); break;
      case "pickpt": st.tool = "pick"; st.showMap = true; renderPanel(); break;
      default: break;
    }
  }
  function onChange(ev) {
    const t = ev.target;
    if (t.dataset.f) { setField(t.dataset.f, t); return; }
    const a = t.dataset.a; if (!a) return;
    if (a === "rate") st.rate = parseFloat(t.value) || 1;
    else if (a === "loop") { st.scene.loop = t.checked; commit({ panel: false }); }
    else if (a === "newnat") { st.newNat = t.value; st.newType = ""; renderPanel(); }
    else if (a === "newtype") st.newType = t.value;
    else if (a === "camspdin") { const v = parseFloat(t.value); if (Number.isFinite(v)) setCamSpeed(v); else t.value = Math.round(st.fly.spd); }
  }
  // ---- free-camera speed
  function setCamSpeed(v) {
    st.fly.spd = clamp(v, CAM_SPD_MIN, CAM_SPD_MAX);
    try { localStorage.setItem(LS_CAMSPD, String(st.fly.spd)); } catch (e) { /* ignore */ }
    const inp = topEl && topEl.querySelector("#stCamSpd"); if (inp && document.activeElement !== inp) inp.value = Math.round(st.fly.spd);
    updateHint();
  }
  function stepCamSpeed(dir) {
    const s = st.fly.spd;
    let v = dir > 0 ? CAM_SPD_STEPS.find((q) => q > s * 1.001) : CAM_SPD_STEPS.slice().reverse().find((q) => q < s * 0.999);
    setCamSpeed(v != null ? v : (dir > 0 ? CAM_SPD_MAX : CAM_SPD_MIN));
  }
  function flyFrom(o) {
    st.fly.x = o.x; st.fly.y = o.y; st.fly.z = o.z; const dx = o.lx - o.x, dy = o.ly - o.y, dz = o.lz - o.z;
    st.fly.yaw = Math.atan2(dx, dz); st.fly.pitch = Math.atan2(dy, Math.hypot(dx, dz)); st.fly.fov = o.fov || 55;
  }

  // ---------------------------------------------------------------- 2D map
  function ensureMapImage() {
    if (st.mapImgId === st.scene.map && st.mapImg) return;
    const N = 150, cv = document.createElement("canvas"); cv.width = cv.height = N; const g = cv.getContext("2d"); if (!g || !g.createImageData) { st.mapImg = null; return; }
    const img = g.createImageData(N, N), half = 12288, wl = getMapDef(st.scene.map).waterLevel;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -half + (i + 0.5) * (half * 2 / N), z = -half + (j + 0.5) * (half * 2 / N);
      let h = 0; try { h = sampleTerrainHeight(x, z, st.scene.map); } catch (e) { h = 0; }
      let r, gg, b; const k = (j * N + i) * 4;
      if (wl != null && h <= wl + 0.15) { const d = clamp((wl - h) / 80, 0, 1); r = 20 - d * 10; gg = 70 - d * 28; b = 120 - d * 30; }
      else { const t = clamp((h - (wl || 0)) / 700, 0, 1); r = 70 + t * 120; gg = 100 + t * 70 - t * t * 40; b = 60 + t * 100; }
      img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0); st.mapImg = cv; st.mapImgId = st.scene.map;
  }
  const mapScale = () => (mapC.width / 24576) * st.mapView.zoom;           // canvas px per metre
  const w2m = (x, z) => { const k = mapScale(); return [mapC.width / 2 + (x - st.mapView.cx) * k, mapC.height / 2 + (z - st.mapView.cz) * k]; };
  const m2w = (px, pz) => { const k = mapScale(); return [(px - mapC.width / 2) / k + st.mapView.cx, (pz - mapC.height / 2) / k + st.mapView.cz]; };
  function drawMap() {
    if (!built || !st.showMap || !mapC.getContext) return;
    const g = mapC.getContext("2d"); if (!g) return; const W = mapC.width, H = mapC.height;
    g.fillStyle = "#0b1320"; g.fillRect(0, 0, W, H);
    ensureMapImage();
    if (st.mapImg) { const [x0, z0] = w2m(-12288, -12288), [x1, z1] = w2m(12288, 12288); g.imageSmoothingEnabled = true; g.drawImage(st.mapImg, x0, z0, x1 - x0, z1 - z0); }
    // grid every 2 km
    g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 1; const gs = 2000;
    for (let v = -12000; v <= 12000; v += gs) { const [ax, az] = w2m(v, -12288), [bx, bz] = w2m(v, 12288); g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke(); const [cx_, cz_] = w2m(-12288, v), [dx_, dz_] = w2m(12288, v); g.beginPath(); g.moveTo(cx_, cz_); g.lineTo(dx_, dz_); g.stroke(); }
    const k = mapScale(), dpr = 2;
    // live positions (always visible: they are what happens, not a marking)
    const P = SC.makePose();
    if (st.sim) for (const e of st.scene.ents) {
      const tr = st.sim.tracks.get(e.id); if (!tr) continue;
      if (st.marks) {   // trail
        g.strokeStyle = e.kind === "air" ? "rgba(250,250,250,.28)" : "rgba(147,197,253,.4)"; g.lineWidth = 2; g.beginPath(); let first = true;
        for (let t = tr.t0; t <= st.scene.duration; t += Math.max(0.5, st.scene.duration / 160)) { SC.samplePose(tr, e, t, P); const [px, pz] = w2m(P.x, P.z); if (first) { g.moveTo(px, pz); first = false; } else g.lineTo(px, pz); }
        g.stroke();
      }
    }
    if (st.marks) {
      for (const e of st.scene.ents) {
        const col = teamCol(e.team), sel = st.sel && st.sel.type === "ent" && st.sel.id === e.id;
        let [px, pz] = w2m(e.x, e.z);
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = sel ? 4 : 2; g.setLineDash([8, 6]); g.beginPath(); g.moveTo(px, pz);
        e.route.forEach((w) => { const [qx, qz] = w2m(w.x, w.z); g.lineTo(qx, qz); }); g.stroke(); g.setLineDash([]);
        e.route.forEach((w, i) => {
          const [qx, qz] = w2m(w.x, w.z), rad = (w.rad != null ? w.rad : 0) * k;
          if (sel && rad > 3) { g.globalAlpha = 0.25; g.beginPath(); g.arc(qx, qz, rad, 0, 7); g.fill(); g.globalAlpha = 1; g.beginPath(); g.arc(qx, qz, rad, 0, 7); g.stroke(); }
          g.fillStyle = "#0b1320"; g.beginPath(); g.arc(qx, qz, 11 * dpr / 2 + 2, 0, 7); g.fill(); g.strokeStyle = col; g.lineWidth = sel && st.sel.i === i ? 5 : 3; g.stroke();
          g.fillStyle = "#fff"; g.font = "bold 15px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(i + 1), qx, qz + 1);
        });
        // start marker: arrow in the heading direction
        const h = e.hdg * Math.PI / 180, sx = Math.sin(h), sz = Math.cos(h);
        g.fillStyle = col; g.beginPath(); g.moveTo(px + sx * 16, pz + sz * 16); g.lineTo(px - sx * 10 - sz * 9, pz - sz * 10 + sx * 9); g.lineTo(px - sx * 10 + sz * 9, pz - sz * 10 - sx * 9); g.closePath(); g.fill();
        if (sel) { g.strokeStyle = "#fbbf24"; g.lineWidth = 3; g.beginPath(); g.arc(px, pz, 22, 0, 7); g.stroke(); }
      }
      // camera keys + the free camera
      st.scene.cams.forEach((c, ci) => {
        if (c.mode !== "keys") return;
        c.keys.forEach((kk) => { if (kk.at) return; const [px, pz] = w2m(kk.x, kk.z); g.fillStyle = CAMCOL[ci]; g.beginPath(); g.moveTo(px, pz - 11); g.lineTo(px + 9, pz); g.lineTo(px, pz + 11); g.lineTo(px - 9, pz); g.closePath(); g.fill(); if (!kk.look) { const [lx, lz] = w2m(kk.lx, kk.lz); g.strokeStyle = CAMCOL[ci]; g.globalAlpha = 0.5; g.lineWidth = 2; g.beginPath(); g.moveTo(px, pz); g.lineTo(lx, lz); g.stroke(); g.globalAlpha = 1; } });
      });
      const [fx_, fz_] = w2m(st.fly.x, st.fly.z); const dd = flyDir(); g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(fx_, fz_); g.lineTo(fx_ + dd.x * 40, fz_ + dd.z * 40); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(fx_, fz_, 6, 0, 7); g.fill();
    }
    // live vehicles at T
    if (st.sim) for (const e of st.scene.ents) {
      const tr = st.sim.tracks.get(e.id); if (!tr || st.T < tr.t0) continue; SC.samplePose(tr, e, st.T, P); const [px, pz] = w2m(P.x, P.z), d = st.sim.resolved.deaths.get(e.id), dead = d && st.T >= d.t;
      g.fillStyle = dead ? "#52525b" : "#fff"; g.strokeStyle = teamCol(e.team); g.lineWidth = 3; g.beginPath(); g.arc(px, pz, 7, 0, 7); g.fill(); g.stroke();
      if (!dead) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(px, pz); g.lineTo(px + P.fx * 22, pz + P.fz * 22); g.stroke(); }
    }
    // missiles in flight
    if (st.sim && st.sim.resolved) for (const m of st.sim.resolved.missiles) { const o = {}; if (SC.missilePos(m, st.T, o)) { const [px, pz] = w2m(o.x, o.z); g.fillStyle = "#f87171"; g.beginPath(); g.arc(px, pz, 5, 0, 7); g.fill(); } }
    if (st.sim && st.sim.resolved && st.sim.resolved.bombs) for (const bb of st.sim.resolved.bombs) { const o = {}; if (SC.bombPos(bb, st.T, o)) { const [px, pz] = w2m(o.x, o.z); g.fillStyle = "#a3e635"; g.beginPath(); g.arc(px, pz, 4, 0, 7); g.fill(); } }
    g.fillStyle = "rgba(255,255,255,.75)"; g.font = "bold 18px sans-serif"; g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillText(`${getMapDef(st.scene.map).name} · N ↑ (−Z)`, 10, H - 10);
  }
  function mapPointer(ev) { const r = mapC.getBoundingClientRect(); const px = (ev.clientX - r.left) * (mapC.width / r.width), pz = (ev.clientY - r.top) * (mapC.height / r.height); return [px, pz]; }
  function mapHit(px, pz) {
    const tol = 22;
    for (const e of st.scene.ents) {
      for (let i = e.route.length - 1; i >= 0; i--) { const [qx, qz] = w2m(e.route[i].x, e.route[i].z); if (Math.hypot(qx - px, qz - pz) < tol) return { type: "wp", id: e.id, i }; }
      const [sx, sz] = w2m(e.x, e.z); if (Math.hypot(sx - px, sz - pz) < tol) return { type: "ent", id: e.id };
    }
    st.scene.cams.forEach((c, ci) => { void ci; });
    for (let ci = 0; ci < 3; ci++) { const c = st.scene.cams[ci]; if (c.mode !== "keys") continue; for (let i = 0; i < c.keys.length; i++) { const k = c.keys[i]; if (k.at) continue; const [qx, qz] = w2m(k.x, k.z); if (Math.hypot(qx - px, qz - pz) < tol) return { type: "key", cam: ci, i }; } }
    return null;
  }
  function onMapDown(ev) {
    ev.preventDefault(); const [px, pz] = mapPointer(ev); const [wx, wz] = m2w(px, pz);
    if (ev.button === 2 || ev.button === 1) { st.dragging = { kind: "pan", px, pz, cx: st.mapView.cx, cz: st.mapView.cz }; return; }
    if (st.tool === "wp") { const e = selEnt(); if (e) addWaypoint(e, Math.round(wx), Math.round(wz)); else toast("Selecione um veículo primeiro.", "#fbbf24"); return; }
    if (st.tool === "place") { addEntity(Math.round(wx), Math.round(wz)); st.tool = "select"; renderPanel(); return; }
    if (st.tool === "pick") { const a = st.sel && st.sel.type === "act" ? st.scene.actions.find((q) => q.id === st.sel.id) : null; if (a) { a.tx = Math.round(wx); a.tz = Math.round(wz); a.ty = 0; } st.tool = "select"; commit(); return; }
    const h = mapHit(px, pz);
    if (h) {
      if (h.type === "wp") { st.sel = { type: "wp", id: h.id, i: h.i }; st.dragging = { kind: "wp", id: h.id, i: h.i }; st.tab = "ents"; }
      else if (h.type === "ent") { st.sel = { type: "ent", id: h.id }; st.dragging = { kind: "ent", id: h.id }; st.tab = "ents"; }
      else { st.sel = { type: "key", cam: h.cam, t: st.scene.cams[h.cam].keys[h.i].t }; st.camIdx = h.cam; st.dragging = { kind: "key", cam: h.cam, i: h.i }; st.tab = "cams"; }
      renderPanel(); drawAll();
    } else { st.sel = null; st.dragging = { kind: "pan", px, pz, cx: st.mapView.cx, cz: st.mapView.cz }; renderPanel(); }
  }
  function onMapMove(ev) {
    const d = st.dragging; if (!d) return; const [px, pz] = mapPointer(ev), k = mapScale();
    if (d.kind === "pan") { st.mapView.cx = d.cx - (px - d.px) / k; st.mapView.cz = d.cz - (pz - d.pz) / k; drawMap(); return; }
    const [wx, wz] = m2w(px, pz);
    if (d.kind === "wp") { const e = entById(d.id); if (e && e.route[d.i]) { e.route[d.i].x = Math.round(wx); e.route[d.i].z = Math.round(wz); } }
    else if (d.kind === "ent") { const e = entById(d.id); if (e) { e.x = Math.round(wx); e.z = Math.round(wz); } }
    else if (d.kind === "key") { const kk = st.scene.cams[d.cam].keys[d.i]; if (kk) { kk.x = Math.round(wx); kk.z = Math.round(wz); } }
    d.moved = true; drawMap();
  }
  function onMapUp() { const d = st.dragging; st.dragging = null; if (d && d.moved) commit(); }
  function onMapWheel(ev) {
    ev.preventDefault(); const [px, pz] = mapPointer(ev), [wx, wz] = m2w(px, pz); st.mapView.zoom = clamp(st.mapView.zoom * (ev.deltaY < 0 ? 1.25 : 0.8), 1, 60);
    const k = mapScale(); st.mapView.cx = wx - (px - mapC.width / 2) / k; st.mapView.cz = wz - (pz - mapC.height / 2) / k; drawMap();
  }

  // ---------------------------------------------------------------- timeline
  const TL = { LAB: 96, RULER: 26, ROW: 20 };
  function tlGeom() {
    const r = tlC.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; const W = Math.max(200, Math.round(r.width * dpr)), H = Math.max(80, Math.round(r.height * dpr));
    if (tlC.width !== W) tlC.width = W; if (tlC.height !== H) tlC.height = H; return { W, H, dpr, r };
  }
  const t2x = (t, W) => TL.LAB * (window.devicePixelRatio || 1) + (t - st.tl.t0) / (st.tl.t1 - st.tl.t0) * (W - TL.LAB * (window.devicePixelRatio || 1) - 8);
  const x2t = (x, W) => st.tl.t0 + (x - TL.LAB * (window.devicePixelRatio || 1)) / (W - TL.LAB * (window.devicePixelRatio || 1) - 8) * (st.tl.t1 - st.tl.t0);
  function tlRows() {
    const rows = [{ k: "ruler", h: TL.RULER }, { k: "cuts", h: 26, label: "CORTES" }];
    for (let i = 0; i < 3; i++) rows.push({ k: "cam", i, h: TL.ROW, label: "C" + (i + 1) + " keys" });
    for (const e of st.scene.ents) rows.push({ k: "ent", id: e.id, h: TL.ROW, label: entName(e).slice(0, 14) });
    return rows;
  }
  function drawTimeline() {
    if (!built || !tlC.getContext) return; const g = tlC.getContext("2d"); if (!g) return;
    const { W, H, dpr } = tlGeom(); const sc = st.scene;
    g.fillStyle = "#0a101b"; g.fillRect(0, 0, W, H); g.font = `${11 * dpr}px sans-serif`; g.textBaseline = "middle";
    const rows = tlRows(); let y = 0; st.tl.rowsY = [];
    const scrollY = st.tl.scroll;
    y = -scrollY;
    for (const r of rows) {
      const h = r.h * dpr; r.y = y; r.hh = h; st.tl.rowsY.push(r);
      if (r.k !== "ruler" || true) { g.fillStyle = r.k === "ruler" ? "#111a2b" : (rows.indexOf(r) % 2 ? "#0d1523" : "#0a101b"); g.fillRect(0, y, W, h); }
      if (r.k !== "ruler") { g.fillStyle = "#94a3b8"; g.textAlign = "left"; g.fillText(r.label, 6 * dpr, y + h / 2); }
      y += h;
    }
    // ruler ticks
    const span = st.tl.t1 - st.tl.t0; const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]; let step = steps.find((s) => s / span * (W - TL.LAB * dpr) > 56 * dpr) || 60;
    g.textAlign = "center"; g.fillStyle = "#cbd5e1";
    for (let t = Math.ceil(st.tl.t0 / step) * step; t <= st.tl.t1 + 1e-6; t += step) { const x = t2x(t, W); g.strokeStyle = "rgba(148,163,184,.18)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.fillText(fmtT(t), x, 12 * dpr); }
    // scene end
    const xe = t2x(sc.duration, W); g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(xe, 0, W - xe, H);
    for (const r of rows) {
      if (r.k === "cuts") {
        sc.cuts.forEach((c, i) => {
          const x0 = t2x(c.t, W), x1 = t2x(i + 1 < sc.cuts.length ? sc.cuts[i + 1].t : sc.duration, W); const sel = st.sel && st.sel.type === "cut" && Math.abs(st.sel.t - c.t) < 0.005;
          g.fillStyle = CAMCOL[c.cam]; g.globalAlpha = 0.85; g.fillRect(x0, r.y + 2 * dpr, Math.max(2, x1 - x0 - 1), r.hh - 4 * dpr); g.globalAlpha = 1;
          g.fillStyle = "#06101c"; g.textAlign = "left"; g.fillText("C" + (c.cam + 1) + (c.trans === "fade" && i ? " ⬛fade" : ""), x0 + 4 * dpr, r.y + r.hh / 2);
          if (sel) { g.strokeStyle = "#fff"; g.lineWidth = 2 * dpr; g.strokeRect(x0, r.y + 2 * dpr, Math.max(2, x1 - x0 - 1), r.hh - 4 * dpr); }
        });
      } else if (r.k === "cam") {
        const c = sc.cams[r.i]; g.fillStyle = CAMCOL[r.i]; g.globalAlpha = c.mode === "keys" ? 1 : 0.35;
        if (c.mode === "keys") c.keys.forEach((k) => { const x = t2x(k.t, W), cy = r.y + r.hh / 2, s = 6 * dpr; const sel = st.sel && st.sel.type === "key" && st.sel.cam === r.i && Math.abs(st.sel.t - k.t) < 0.005; g.beginPath(); g.moveTo(x, cy - s); g.lineTo(x + s, cy); g.lineTo(x, cy + s); g.lineTo(x - s, cy); g.closePath(); g.fill(); if (sel) { g.strokeStyle = "#fff"; g.lineWidth = 2 * dpr; g.stroke(); } });
        else { g.fillRect(t2x(0, W), r.y + 6 * dpr, xe - t2x(0, W), r.hh - 12 * dpr); g.fillStyle = "#06101c"; g.textAlign = "left"; g.fillText(c.mode === "follow" ? "segue" + (c.follow.every > 0 ? " · alterna a cada " + c.follow.every + " s" : "") : "órbita", t2x(0, W) + 4 * dpr, r.y + r.hh / 2); }
        g.globalAlpha = 1;
      } else if (r.k === "ent") {
        const e = entById(r.id), tr = st.sim && st.sim.tracks.get(r.id); if (!e) continue;
        const d = st.sim && st.sim.resolved.deaths.get(r.id), xs = t2x(e.t0, W), xd = d ? t2x(d.t, W) : xe;
        g.fillStyle = teamCol(e.team); g.globalAlpha = tr ? 0.28 : 0.1; g.fillRect(xs, r.y + 6 * dpr, Math.max(2, Math.min(xd, xe) - xs), r.hh - 12 * dpr); g.globalAlpha = 1;
        if (d) { g.fillStyle = "#ef4444"; g.textAlign = "center"; g.fillText("✖", xd, r.y + r.hh / 2); }
        for (const a of sc.actions) if (a.ent === r.id) { const x = t2x(a.t, W), sel = st.sel && st.sel.type === "act" && st.sel.id === a.id; g.fillStyle = ACT_COL[a.kind]; if (a.dur > 0) { g.globalAlpha = 0.6; g.fillRect(x, r.y + 4 * dpr, Math.max(3, t2x(a.t + a.dur, W) - x), r.hh - 8 * dpr); g.globalAlpha = 1; } g.beginPath(); g.arc(x, r.y + r.hh / 2, 5 * dpr, 0, 7); g.fill(); if (sel) { g.strokeStyle = "#fff"; g.lineWidth = 2 * dpr; g.stroke(); } }
        if (st.sim && st.sim.auto) for (const a of st.sim.auto) if (a.ent === r.id) { const x = t2x(a.t, W); g.fillStyle = ACT_COL[a.kind] || "#fff"; g.globalAlpha = 0.9; if (a.dur > 0) g.fillRect(x, r.y + r.hh - 7 * dpr, Math.max(2, t2x(a.t + a.dur, W) - x), 4 * dpr); else g.fillRect(x - dpr, r.y + r.hh - 10 * dpr, 2 * dpr, 8 * dpr); g.globalAlpha = 1; }
        if (st.sel && st.sel.type === "ent" && st.sel.id === r.id) { g.strokeStyle = "#fbbf24"; g.lineWidth = dpr; g.strokeRect(1, r.y, W - 2, r.hh); }
      }
    }
    // blast actions (no vehicle) on the cuts row's top edge
    for (const a of sc.actions) if (!a.ent) { const x = t2x(a.t, W), sel = st.sel && st.sel.type === "act" && st.sel.id === a.id; g.fillStyle = ACT_COL[a.kind]; g.beginPath(); g.arc(x, rows[0].y + rows[0].hh - 5 * dpr, 4 * dpr, 0, 7); g.fill(); if (sel) { g.strokeStyle = "#fff"; g.stroke(); } }
    // playhead
    const xp = t2x(st.T, W); g.strokeStyle = "#f43f5e"; g.lineWidth = 2 * dpr; g.beginPath(); g.moveTo(xp, 0); g.lineTo(xp, H); g.stroke(); g.fillStyle = "#f43f5e"; g.beginPath(); g.moveTo(xp - 6 * dpr, 0); g.lineTo(xp + 6 * dpr, 0); g.lineTo(xp, 10 * dpr); g.closePath(); g.fill();
  }
  function tlPointer(ev) { const { r, dpr } = tlGeom(); return [(ev.clientX - r.left) * dpr, (ev.clientY - r.top) * dpr]; }
  function tlRowAt(y) { return (st.tl.rowsY || []).find((r) => y >= r.y && y < r.y + r.hh); }
  function tlHit(x, y) {
    const { W, dpr } = tlGeom(); const r = tlRowAt(y); if (!r) return null; const tol = 9 * dpr;
    if (r.k === "cuts") { const sc = st.scene; for (let i = sc.cuts.length - 1; i >= 0; i--) if (x >= t2x(sc.cuts[i].t, W) - 3) return { type: "cut", t: sc.cuts[i].t, i, edge: Math.abs(x - t2x(sc.cuts[i].t, W)) < tol && i > 0 }; }
    if (r.k === "cam") { const c = st.scene.cams[r.i]; if (c.mode === "keys") for (const k of c.keys) if (Math.abs(x - t2x(k.t, W)) < tol) return { type: "key", cam: r.i, t: k.t }; return { type: "camrow", cam: r.i }; }
    if (r.k === "ent") { for (const a of st.scene.actions) if (a.ent === r.id && Math.abs(x - t2x(a.t, W)) < tol) return { type: "act", id: a.id }; return { type: "ent", id: r.id }; }
    return null;
  }
  function onTlDown(ev) {
    ev.preventDefault(); const [x, y] = tlPointer(ev), { W, dpr } = tlGeom();
    if (y < TL.RULER * dpr) { st.dragging = { kind: "scrub" }; st.playing = false; setT(x2t(x, W)); renderTop(); drawAll(); return; }
    const h = tlHit(x, y); if (!h) return;
    if (h.type === "cut") { st.sel = { type: "cut", t: h.t }; st.dragging = h.edge ? { kind: "cut", t: h.t } : null; }
    else if (h.type === "key") { st.sel = { type: "key", cam: h.cam, t: h.t }; st.camIdx = h.cam; st.tab = "cams"; st.dragging = { kind: "keyt", cam: h.cam, t: h.t }; setT(h.t); renderPanel(); }
    else if (h.type === "act") { st.sel = { type: "act", id: h.id }; st.tab = "acts"; st.dragging = { kind: "actt", id: h.id }; renderPanel(); }
    else if (h.type === "ent") { st.sel = { type: "ent", id: h.id }; st.tab = "ents"; renderPanel(); }
    else if (h.type === "camrow") { st.camIdx = h.cam; st.tab = "cams"; st.sel = null; renderPanel(); }
    drawAll();
  }
  function onTlMove(ev) {
    const d = st.dragging; if (!d) return; const [x] = tlPointer(ev), { W } = tlGeom(); const t = clamp(Math.round(x2t(x, W) * 20) / 20, 0, st.scene.duration);
    if (d.kind === "scrub") { setT(x2t(x, W)); renderTop(); drawAll(); return; }
    if (d.kind === "cut") { const c = st.scene.cuts.find((q) => Math.abs(q.t - d.t) < 0.005); if (c) { c.t = t; d.t = t; st.sel = { type: "cut", t }; st.scene.cuts.sort((a, b) => a.t - b.t); d.moved = true; drawTimeline(); } }
    else if (d.kind === "keyt") { const c = st.scene.cams[d.cam], k = c.keys.find((q) => Math.abs(q.t - d.t) < 0.005); if (k) { k.t = t; d.t = t; st.sel = { type: "key", cam: d.cam, t }; c.keys.sort((a, b) => a.t - b.t); d.moved = true; drawTimeline(); } }
    else if (d.kind === "actt") { const a = st.scene.actions.find((q) => q.id === d.id); if (a) { a.t = t; d.moved = true; drawTimeline(); } }
  }
  function onTlUp() { const d = st.dragging; st.dragging = null; if (d && d.moved) commit(); else if (d && d.kind === "scrub" && player) { player.seek(st.T, true); } }
  function onTlDbl(ev) {
    const [x, y] = tlPointer(ev), { W } = tlGeom(); const r = tlRowAt(y); if (!r) return; const t = clamp(x2t(x, W), 0, st.scene.duration);
    if (r.k === "cuts") { setT(t); addCut(st.camIdx); }
    else if (r.k === "cam") { st.camIdx = r.i; setT(t); upsertKey(); }
  }
  function onTlWheel(ev) {
    ev.preventDefault(); const [x] = tlPointer(ev), { W } = tlGeom();
    if (ev.ctrlKey || ev.shiftKey) { const tc = x2t(x, W), f = ev.deltaY < 0 ? 0.8 : 1.25; let a = tc - (tc - st.tl.t0) * f, b = tc + (st.tl.t1 - tc) * f; a = Math.max(0, a); b = Math.min(st.scene.duration, Math.max(a + 0.5, b)); st.tl.t0 = a; st.tl.t1 = b; }
    else st.tl.scroll = Math.max(0, st.tl.scroll + ev.deltaY * 0.5);
    drawTimeline();
  }

  // ---------------------------------------------------------------- keyboard + free camera
  function isTyping(t) { return t && (t.tagName === "INPUT" && t.type !== "checkbox" || t.tagName === "TEXTAREA" || t.tagName === "SELECT"); }
  function onKeyDown(ev) {
    if (!active) return;
    if (st.rec) { if (ev.code === "Escape") { endRec(); } ev.stopImmediatePropagation(); ev.preventDefault(); return; }
    const typing = isTyping(ev.target); ev.stopPropagation();
    if (typing) { if (ev.code === "Escape" || ev.code === "Enter") ev.target.blur(); return; }
    const c = ev.code; let handled = true;
    if (c === "Space") togglePlay();
    else if (c === "ArrowLeft") { st.playing = false; setT(st.T - (ev.shiftKey ? 1 : 1 / 30)); renderTop(); }
    else if (c === "ArrowRight") { st.playing = false; setT(st.T + (ev.shiftKey ? 1 : 1 / 30)); renderTop(); }
    else if (c === "Home") setT(0, true); else if (c === "End") setT(st.scene.duration, true);
    else if (c === "Digit1" || c === "Digit2" || c === "Digit3") addCut(parseInt(c.slice(5), 10) - 1);
    else if (c === "KeyK") upsertKey();
    else if (c === "KeyH") { st.marks = !st.marks; if (player) player.setMarkersEnabled(st.marks); renderTop(); }
    else if (c === "KeyF") { st.view = "free"; renderPanel(); }
    else if (c === "KeyR" && !ev.ctrlKey) startRec();
    else if (c === "Delete" || c === "Backspace") deleteSelection();
    else if (c === "KeyZ" && (ev.ctrlKey || ev.metaKey)) doUndo(ev.shiftKey);
    else if (c === "KeyY" && (ev.ctrlKey || ev.metaKey)) doUndo(true);
    else if (c === "Escape") { if (st.tool !== "select") { st.tool = "select"; renderPanel(); } else st.sel = null; }
    else if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyC", "ShiftLeft", "ShiftRight"].includes(c)) { st.keys.add(c); }
    else if (c === "BracketLeft" || c === "Minus" || c === "NumpadSubtract") stepCamSpeed(-1);
    else if (c === "BracketRight" || c === "Equal" || c === "NumpadAdd") stepCamSpeed(1);
    else handled = false;
    if (handled) ev.preventDefault();
    drawTimeline();
  }
  function onKeyUp(ev) { if (!active) return; st.keys.delete(ev.code); if (!isTyping(ev.target)) ev.stopPropagation(); }
  function onVpDown(ev) {
    if (!active || st.rec || ev.target.closest("#haStudio")) return; if (ev.button !== 2) return;
    st.dragging = { kind: "look", x: ev.clientX, y: ev.clientY }; if (st.view !== "free") { st.view = "free"; renderPanel(); } ev.preventDefault();
  }
  function onVpMove(ev) { const d = st.dragging; if (!d || d.kind !== "look") return; st.fly.yaw -= (ev.clientX - d.x) * 0.0032; st.fly.pitch = clamp(st.fly.pitch - (ev.clientY - d.y) * 0.0032, -1.5, 1.5); d.x = ev.clientX; d.y = ev.clientY; }
  function onVpUp() { if (st.dragging && st.dragging.kind === "look") st.dragging = null; }
  function onVpWheel(ev) { if (!active || st.rec || ev.target.closest("#haStudio")) return; setCamSpeed(st.fly.spd * (ev.deltaY < 0 ? 1.2 : 0.83)); }
  function updateFly(dt) {
    if (st.view !== "free" || st.rec) return; const k = st.keys; const d = flyDir(), sp = st.fly.spd * (k.has("ShiftLeft") || k.has("ShiftRight") ? 4 : 1) * (k.has("KeyC") ? 0.25 : 1) * dt;
    const rx = Math.cos(st.fly.yaw), rz = -Math.sin(st.fly.yaw);       // right-hand vector in the ground plane (world: +x is the left of a +z-facing viewer)
    let mx = 0, my = 0, mz = 0;
    if (k.has("KeyW")) { mx += d.x; my += d.y; mz += d.z; } if (k.has("KeyS")) { mx -= d.x; my -= d.y; mz -= d.z; }
    if (k.has("KeyA")) { mx += rx; mz += rz; } if (k.has("KeyD")) { mx -= rx; mz -= rz; }
    if (k.has("KeyE")) my += 1; if (k.has("KeyQ")) my -= 1;
    st.fly.x += mx * sp; st.fly.y += my * sp; st.fly.z += mz * sp;
  }

  function bindEvents() {
    root.addEventListener("click", onClick); root.addEventListener("change", onChange);
    root.addEventListener("input", (ev) => { const t = ev.target; if (t.dataset && t.dataset.f && t.type === "range") setField(t.dataset.f, t); });
    root.addEventListener("contextmenu", (ev) => ev.preventDefault());
    mapC.addEventListener("pointerdown", onMapDown); window.addEventListener("pointermove", onMapMove); window.addEventListener("pointerup", onMapUp); mapC.addEventListener("wheel", onMapWheel, { passive: false });
    tlC.addEventListener("pointerdown", onTlDown); window.addEventListener("pointermove", onTlMove); window.addEventListener("pointerup", onTlUp); tlC.addEventListener("dblclick", onTlDbl); tlC.addEventListener("wheel", onTlWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown, true); window.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("pointerdown", onVpDown, true); window.addEventListener("pointermove", onVpMove); window.addEventListener("pointerup", onVpUp); window.addEventListener("wheel", onVpWheel, { passive: true });
    window.addEventListener("contextmenu", (ev) => { if (active) ev.preventDefault(); });
    window.addEventListener("blur", () => st.keys.clear());
  }

  // ---------------------------------------------------------------- recording mode
  function startRec() {
    if (st.rec) return; st.playing = false; st.view = "prog"; st.rec = { phase: "count", left: 3.2 }; root.style.display = "none";
    setT(0, true); st.marksWas = st.marks; fxRoot.querySelector(".cnt").style.display = "flex"; fxRoot.querySelector(".rec").style.display = "block";
  }
  function endRec() {
    if (!st.rec) return; st.rec = null; st.playing = false; root.style.display = ""; fxRoot.querySelector(".cnt").style.display = "none"; fxRoot.querySelector(".rec").style.display = "none";
    if (player) player.silence(); renderPanel(); drawAll();
  }

  // ---------------------------------------------------------------- frame loop (called by the game's render loop while the studio is open)
  function drawAll() { if (!built) return; drawMap(); drawTimeline(); const te = root.querySelector("#stTime"); if (te) te.textContent = fmtT(st.T); }
  let frameN = 0;
  function frame(dtReal) {
    if (!active || !player || !st.ce) return;
    const dt = clamp(dtReal, 0, 0.1);
    if (st.simDirty) resim();
    if (st.rec) {
      const r = st.rec, cnt = fxRoot.querySelector(".cnt");
      if (r.phase === "count") { r.left -= dt; cnt.textContent = String(Math.max(1, Math.ceil(r.left - 0.2))); if (r.left <= 0.2) { r.phase = "play"; cnt.style.display = "none"; setT(0, false); st.playing = true; try { SFX.unlock && SFX.unlock(); } catch (e) { /* ignore */ } } }
      else if (r.phase === "play" && st.T >= st.scene.duration - 1e-3) { r.phase = "hold"; r.left = 1.2; st.playing = false; if (player) player.silence(); }
      else if (r.phase === "hold") { r.left -= dt; if (r.left <= 0) { endRec(); } }
    }
    if (st.playing) {
      let T = st.T + dt * st.rate;
      if (T >= st.scene.duration) { if (st.scene.loop && !st.rec) { T = 0; player.seek(0, false); } else { T = st.scene.duration; if (!st.rec) { st.playing = false; renderTop(); } } }
      st.T = T;
    }
    updateFly(dt);
    const inProg = st.view === "prog" || Boolean(st.rec);
    const cam = inProg ? programCam(st.T) : viewCam(st.T);
    const pr = inProg ? { black: cam.black || 0 } : { black: 0 };
    player.step({ T: st.T, dt, rate: st.rate, playing: st.playing, cam, markers: !inProg && st.marks && !st.rec, audio: true });
    // overlays: fades + cinema bars only in the program view / recording
    fxRoot.querySelector(".blk").style.opacity = String(inProg ? pr.black : 0);
    const bh = inProg ? (st.scene.letterbox * 100) + "vh" : "0"; fxRoot.querySelector(".bar.t").style.height = bh; fxRoot.querySelector(".bar.b").style.height = bh;
    if (++frameN % 3 === 0 && !st.rec) { drawMap(); drawTimeline(); const te = root.querySelector("#stTime"); if (te) te.textContent = fmtT(st.T); }
  }

  // ---------------------------------------------------------------- open / close
  function open() {
    if (active) return; build();
    active = true; root.style.display = ""; fxRoot.style.display = "";
    try { const v = parseFloat(localStorage.getItem(LS_CAMSPD)); if (Number.isFinite(v)) st.fly.spd = clamp(v, CAM_SPD_MIN, CAM_SPD_MAX); } catch (e) { /* ignore */ }
    player = createStudioPlayer({ world, SFX, engineProfile });
    let start = null; try { const a = localStorage.getItem(LS_AUTO); if (a) start = JSON.parse(a); } catch (e) { start = null; }
    if (!start || !Array.isArray(start.ents)) { start = SC.newScene("midway_atoll"); }
    st.scene = SC.sanitizeScene(start); st.lastSnap = snapshot(); st.undo.length = 0; st.redo.length = 0; st.cache.clear(); st.T = 0; st.playing = false; st.rec = null; st.view = "free"; st.mapImgId = "";
    st.tl.t0 = 0; st.tl.t1 = st.scene.duration; frameMapOnScene();
    resim(); renderPanel(); drawAll();
    try { SFX.unlock && SFX.unlock(); } catch (e) { /* ignore */ }
  }
  function close() {
    if (!active) return; endRec(); active = false; st.playing = false;
    try { localStorage.setItem(LS_AUTO, snapshot()); } catch (e) { /* ignore */ }
    if (player) { try { player.dispose(); } catch (e) { /* ignore */ } player = null; }
    if (root) root.style.display = "none"; if (fxRoot) fxRoot.style.display = "none";
    try { onClose && onClose(); } catch (e) { console.error(e); }
  }

  return { open, close, frame, get active() { return active; }, _state: st, _player: () => player, _exec: { setField, addEntity, addWaypoint, upsertKey, addCut, commit, setT, togglePlay, startRec, endRec } };
}
