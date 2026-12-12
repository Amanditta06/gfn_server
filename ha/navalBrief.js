// =========================================================================
// ha/navalBrief.js — HEAVY AIR Naval: PRE-BATTLE BRIEFING screen (the naval twin of the aircraft's #briefingOverlay).
//   • 10 s shared countdown (server: nv_brief {ms} + cm / bw in every nv_snap), READY button (nv_ready) — everybody sails together when it reaches 0
//   • tactical map: the real sea (land / water), capture points + radius, base zones, the fleets' spawn positions, my fleet at the bottom
//   • my ship (armament, payload as fitted), weather, mode, tier range, objectives, both fleets' roster
// Self-contained DOM + CSS, built on first use. Pure client: no gameplay logic.
// =========================================================================
import { SHIPS, NAVAL_CONFIG, TORPEDO_TYPES, AShM_TYPES, RADAR_TYPES } from "./ships.js";
import { AMMO_TYPES, defaultLoadout, listShipItems, sanitizeLoadout, isShipItemOwned, MAX_AMMO_PER_GROUP, ammoGroups } from "./shipItems.js";
import { refitSlots, variantDef } from "./shipRefits.js";
import { SKIN_BY_ID } from "./shipSkins.js";
import { getSeaField } from "./navalPhysics.js";
import { HA_CONFIG, WEATHER, TIME_OF_DAY, getMapDef } from "./catalog.js";

const HALF = HA_CONFIG.mapHalfSize;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const COL = { blue: "#60a5fa", red: "#f87171" };

const CSS = `
#nvBrief{position:fixed;inset:0;z-index:36;background:rgba(6,11,20,.74);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0}
#nvBrief.hidden{display:none}
#nvBrief .bf-win{width:1020px;max-width:96vw;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;background:rgba(10,16,28,.96);border:1px solid rgba(148,163,184,.4);border-radius:12px;box-shadow:0 28px 80px rgba(0,0,0,.78)}
#nvBrief .bf-head{padding:12px 18px;border-bottom:1px solid rgba(148,163,184,.22);background:rgba(15,23,42,.94);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#nvBrief .bf-body{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:404px 1fr;gap:16px;padding:14px 18px;scrollbar-width:thin;scrollbar-color:#475569 transparent}
@media (max-width:880px){#nvBrief .bf-body{grid-template-columns:1fr}}
#nvBrief .bf-col{display:flex;flex-direction:column;gap:9px;min-width:0}
#nvBrief canvas{width:100%;max-width:388px;aspect-ratio:1/1;border-radius:8px;display:block;border:2px solid rgba(148,163,184,.38);box-shadow:0 10px 26px rgba(0,0,0,.55);background:#0b2438}
#nvBrief .bf-legend{display:grid;grid-template-columns:1fr 1fr;gap:5px 10px;font-size:.68rem;color:#cbd5e1;background:rgba(15,23,42,.75);border:1px solid rgba(148,163,184,.2);border-radius:7px;padding:7px 10px}
#nvBrief .bf-box{font-size:.72rem;color:#cbd5e1;background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.25);border-radius:8px;padding:8px 11px;line-height:1.4}
#nvBrief .bf-h{font-size:.7rem;font-weight:900;letter-spacing:.06em;color:#fbbf24;margin-bottom:4px}
#nvBrief .bf-badge{display:inline-flex;align-items:center;font-size:.7rem;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap;background:rgba(148,163,184,.2);color:#cbd5e1;border:1px solid rgba(148,163,184,.35)}
#nvBrief .bf-badge.amber{background:rgba(245,158,11,.22);color:#fbbf24;border-color:rgba(251,191,36,.45)}
#nvBrief .bf-badge.blue{background:rgba(59,130,246,.22);color:#60a5fa;border-color:rgba(96,165,250,.45)}
#nvBrief .bf-badge.red{background:rgba(239,68,68,.22);color:#f87171;border-color:rgba(248,113,113,.45)}
#nvBrief .bf-badge.cyan{background:rgba(6,182,212,.22);color:#22d3ee;border-color:rgba(34,211,238,.5)}
#nvBrief .bf-foot{padding:12px 18px;border-top:1px solid rgba(148,163,184,.22);background:rgba(15,23,42,.94);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#nvBrief .bf-btn{cursor:pointer;font:inherit;font-weight:800;font-size:.8rem;padding:8px 16px;border-radius:7px;border:1px solid rgba(148,163,184,.4);color:#e2e8f0;background:rgba(30,41,59,.95)}
#nvBrief .bf-btn:hover:not(:disabled){filter:brightness(1.25)}
#nvBrief .bf-btn:disabled{opacity:.7;cursor:default}
#nvBrief .bf-btn.green{background:linear-gradient(180deg,#16a34a,#166534);border-color:#4ade80;color:#fff;font-size:1rem;padding:10px 26px}
#nvBrief .bf-btn.red{background:linear-gradient(180deg,#dc2626,#991b1b);border-color:#f87171;color:#fff}
#nvBrief .bf-cd{font-size:1.05rem;font-weight:900;letter-spacing:.08em;color:#fde68a;min-width:170px;text-align:center}
#nvBrief .bf-fleet{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#nvBrief .bf-fleet div.r{display:flex;justify-content:space-between;gap:6px;font-size:.66rem;padding:1px 0;white-space:nowrap}
#nvBrief .bf-fleet span.n{overflow:hidden;text-overflow:ellipsis}
#nvBrief .bf-mono{font-family:Consolas,Menlo,monospace}
#nvBrief .bf-fit{display:flex;flex-direction:column;gap:6px}
#nvBrief .bf-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.7rem}
#nvBrief .bf-row>b{min-width:92px;color:#94a3b8;font-weight:700}
#nvBrief select{font:inherit;font-size:.72rem;color:#e2e8f0;background:#0f172a;border:1px solid rgba(148,163,184,.4);border-radius:6px;padding:3px 6px;max-width:100%}
#nvBrief .bf-chip{cursor:pointer;font:inherit;font-size:.68rem;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid rgba(148,163,184,.4);background:rgba(30,41,59,.9);color:#cbd5e1}
#nvBrief .bf-chip.on{background:rgba(34,197,94,.25);border-color:#4ade80;color:#bbf7d0}
#nvBrief .bf-chip:hover{filter:brightness(1.3)}
#nvBrief .bf-late{color:#fbbf24}
`;

export function createNavalBrief(deps) {
  const D = deps || {};
  let root = null, built = false, open = false, info = null, endAt = 0, timer = 0, readied = false, late = false, draft = null, fitTimer = 0;
  const q = (s) => root.querySelector(s);

  function build() {
    if (built) return; built = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "nvBrief"; root.className = "hidden";
    root.innerHTML = `<div class="bf-win">
      <div class="bf-head">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span id="bfTitle" style="font-size:1.12rem;font-weight:900;letter-spacing:.06em;color:#fbbf24">NAVAL THEATRE</span>
            <span id="bfTeam" class="bf-badge blue">BLUE FLEET</span><span id="bfMode" class="bf-badge">PVP</span><span id="bfWx" class="bf-badge cyan">WEATHER</span><span id="bfTod" class="bf-badge amber">TIME</span>
          </div>
          <div id="bfMeta" style="font-size:.72rem;color:#94a3b8;margin-top:2px">Study the sea, the capture points and your ship, then press READY.</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px"><span id="bfSilver" class="bf-badge amber bf-mono">0 SILVER</span><span id="bfShip" class="bf-badge cyan">SHIP</span></div>
      </div>
      <div class="bf-body">
        <div class="bf-col">
          <canvas id="bfMap" width="388" height="388"></canvas>
          <div class="bf-legend">
            <div><span style="color:#60a5fa;font-weight:900">▲</span> Blue fleet spawn</div><div><span style="color:#f87171;font-weight:900">▲</span> Red fleet spawn</div>
            <div><span style="color:#facc15;font-weight:900">◆</span> Capture point (circle = capture radius)</div><div><span style="color:#cbd5e1;font-weight:900">◯</span> Fleet anchorage / base zone</div>
          </div>
          <div id="bfSpawn" class="bf-box"></div>
        </div>
        <div class="bf-col">
          <div id="bfShipBox" class="bf-box"></div>
          <div id="bfLoadBox" class="bf-box"></div>
          <div id="bfObjBox" class="bf-box"></div>
          <div class="bf-box"><div class="bf-h">FLEETS</div><div class="bf-fleet" id="bfFleets"></div></div>
        </div>
      </div>
      <div class="bf-foot">
        <button id="bfLeave" class="bf-btn red">← Leave to Shipyard</button>
        <div id="bfHint" style="font-size:.72rem;color:#94a3b8">Review the battlefield before the fleets sail</div>
        <div id="bfCd" class="bf-cd">LOADING FLEET…</div>
        <button id="bfReady" class="bf-btn green">⚓ READY</button>
      </div></div>`;
    document.body.appendChild(root);
    q("#bfReady").onclick = () => {
      if (!open || readied) return;
      readied = true; q("#bfReady").disabled = true; q("#bfReady").textContent = "✔ READY";
      if (D.onReady) D.onReady();
    };
    q("#bfLeave").onclick = () => { if (D.onLeave) D.onLeave(); };
  }

  // ------------------------------------------------------------------ tactical map ------------------------------------------------------
  function drawMap(m) {
    const cv = q("#bfMap"), W = cv.width, H = cv.height, g = cv.getContext("2d"); if (!g) return;
    // my fleet at the bottom of the chart: the chart is turned 180° when my spawns lie on the -z side (screen top)
    const mine = (m.spawns && m.spawns[m.team]) || [];
    const cz = mine.length ? mine.reduce((a, p) => a + p.z, 0) / mine.length : -1;
    const flip = cz < 0;
    const px = (x) => ((flip ? -x : x) + HALF) / (2 * HALF) * W, pz = (z) => ((flip ? -z : z) + HALF) / (2 * HALF) * H;
    const sc = W / (2 * HALF);
    g.clearRect(0, 0, W, H);
    // sea + land from the real sea field (offscreen image, smoothed when scaled)
    let drew = false;
    try {
      const f = getSeaField(m.mapId), gn = Math.round(Math.sqrt(f.water.length));
      const oc = document.createElement("canvas"); oc.width = gn; oc.height = gn;
      const og = oc.getContext("2d"), im = og.createImageData(gn, gn), d = im.data, dist = f.d || null;
      for (let j = 0; j < gn; j++) for (let i = 0; i < gn; i++) {
        const si = flip ? gn - 1 - i : i, sj = flip ? gn - 1 - j : j, k = sj * gn + si, o = (j * gn + i) * 4;
        const h = ((i * 73856093) ^ (j * 19349663)) & 15;
        if (f.water[k]) {
          const dd = dist ? Math.min(1, dist[k] / 14) : 0.6;                    // deeper (darker) away from the coast
          d[o] = 22 + (1 - dd) * 26 + h * 0.4; d[o + 1] = 74 + (1 - dd) * 44 + h * 0.5; d[o + 2] = 112 + (1 - dd) * 40 + h * 0.5;
        } else { d[o] = 84 + h; d[o + 1] = 104 + h; d[o + 2] = 70 + h * 0.6; }
        d[o + 3] = 255;
      }
      og.putImageData(im, 0, 0);
      g.imageSmoothingEnabled = true; g.drawImage(oc, 0, 0, W, H); drew = true;
    } catch (e) { drew = false; }
    if (!drew) { g.fillStyle = "#143a5a"; g.fillRect(0, 0, W, H); }
    // grid
    g.strokeStyle = "rgba(203,213,225,.18)"; g.lineWidth = 1;
    for (let i = 1; i < 8; i++) { const p = Math.round(i * W / 8) + 0.5; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, H); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(W, p); g.stroke(); }
    // base zones
    for (const z of m.zones || []) {
      g.beginPath(); g.arc(px(z.x), pz(z.z), Math.max(8, z.r * sc), 0, Math.PI * 2);
      g.fillStyle = z.team === "blue" ? "rgba(96,165,250,.13)" : "rgba(248,113,113,.13)"; g.fill();
      g.setLineDash([5, 4]); g.strokeStyle = COL[z.team] || "#cbd5e1"; g.lineWidth = 1.4; g.stroke(); g.setLineDash([]);
    }
    // capture points
    g.font = "bold 10px sans-serif"; g.textAlign = "center";
    for (const s of m.spots || []) {
      const x = px(s.x), y = pz(s.z), r = Math.max(7, (m.captureRadius || 600) * sc);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = "rgba(250,204,21,.10)"; g.fill();
      g.setLineDash([4, 3]); g.strokeStyle = "rgba(250,204,21,.75)"; g.lineWidth = 1.2; g.stroke(); g.setLineDash([]);
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = "#facc15"; g.strokeStyle = "#1c1917"; g.lineWidth = 1.2; g.fillRect(-5, -5, 10, 10); g.strokeRect(-5, -5, 10, 10); g.restore();
      g.fillStyle = "#fef9c3"; g.strokeStyle = "rgba(0,0,0,.85)"; g.lineWidth = 3; g.strokeText(String(s.name || s.id), x, y - r - 4); g.fillText(String(s.name || s.id), x, y - r - 4);
    }
    // spawns (small ship triangles pointing along the spawn heading)
    for (const team of ["blue", "red"]) {
      for (const p of (m.spawns && m.spawns[team]) || []) {
        const h = (Number(p.h) || 0) + (flip ? Math.PI : 0);
        g.save(); g.translate(px(p.x), pz(p.z)); g.rotate(h);                                    // heading 0 = +z (down the chart)
        g.beginPath(); g.moveTo(0, 8); g.lineTo(5, -6); g.lineTo(-5, -6); g.closePath();
        g.fillStyle = COL[team]; g.strokeStyle = "#0b1220"; g.lineWidth = 1.4; g.fill(); g.stroke();
        if (team === m.team) { g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = 1; g.stroke(); }
        g.restore();
      }
    }
    // north arrow + scale (10 % of the map width)
    g.fillStyle = "#e2e8f0"; g.textAlign = "left"; g.font = "bold 10px sans-serif";
    g.fillText(flip ? "N ↓" : "N ↑", 8, 14);
    const km = (2 * HALF * 0.25) / 1000; g.textAlign = "right"; g.fillText(`grid cell ≈ ${(2 * HALF / 8 / 1000).toFixed(1)} km`, W - 8, H - 8); void km;
    g.strokeStyle = "rgba(148,163,184,.5)"; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
  }

  // ------------------------------------------------------------------ text blocks -------------------------------------------------------
  function armLines(def) {
    const W = def.weapons, out = [];
    for (const g of W.guns || []) out.push(`${g.mounts * g.barrels}× ${g.cal} mm${g.dp ? " DP" : ""} — ${(g.range / 1000).toFixed(1)} km`);
    for (const a of W.aa || []) out.push(`${a.mounts * a.barrels}× ${a.cal} mm AA`);
    if (W.torp) out.push(`${W.torp.tubes}× ${W.torp.cal} mm torpedoes — ${(W.torp.range / 1000).toFixed(1)} km`);
    for (const m of W.asm || []) out.push(`${m.count}× ${m.name} — ${(m.range / 1000).toFixed(1)} km`);
    for (const m of W.sam || []) out.push(`${m.count}× ${m.name} (anti-air)`);
    return out;
  }
  function loadoutLines(def) {
    const p = (D.getProfile && D.getProfile()) || {}, sp = p.ships || {};
    const base = SHIPS[def.id] || def;
    let lo = (sp.loadouts || {})[base.id];
    if (!lo) { try { lo = defaultLoadout(base); } catch (e) { lo = {}; } }
    const out = [];
    const nm = (list, id) => (list && list[id] && list[id].name) || id;
    const main = ((lo.ammo || {}).main || []).map((id) => nm(AMMO_TYPES, id)), sec = ((lo.ammo || {}).sec || []).map((id) => nm(AMMO_TYPES, id));
    if (main.length) out.push(`<b>Main guns:</b> ${esc(main.join(" → "))}`);
    if (sec.length) out.push(`<b>Secondary:</b> ${esc(sec.join(" → "))}`);
    if (lo.torp) out.push(`<b>Torpedoes:</b> ${esc(nm(TORPEDO_TYPES, lo.torp))}`);
    if (lo.asm) out.push(`<b>Missiles:</b> ${esc(nm(AShM_TYPES, lo.asm))}`);
    if (lo.radar) out.push(`<b>Radar:</b> ${esc(nm(RADAR_TYPES, lo.radar))}`);
    out.push(`<b>Damage control:</b> ${lo.repair ? "repair kits" : "no repair kits"} • ${lo.pump ? "bilge pump" : "no pump"}`);
    return out;
  }

  function fill() {
    const m = info.msg, def = info.def, p = (D.getProfile && D.getProfile()) || {};
    const md = getMapDef(m.mapId), wx = WEATHER[m.weather] || WEATHER.partly;
    q("#bfTitle").textContent = String(m.mapName || md.name || "NAVAL THEATRE").toUpperCase();
    const tb = q("#bfTeam"); tb.textContent = m.team === "blue" ? "BLUE FLEET" : "RED FLEET"; tb.className = "bf-badge " + (m.team === "blue" ? "blue" : "red");
    const tier = m.tierMin === m.tierMax ? `T-${ROMAN[m.tierMin] || m.tierMin}` : `T-${ROMAN[m.tierMin] || m.tierMin}–${ROMAN[m.tierMax] || m.tierMax}`;
    const mb = q("#bfMode"); mb.textContent = m.isBotMode ? `BOTS 60% • ${tier}` : `PVP • ${tier}`; mb.className = "bf-badge" + (m.isBotMode ? " amber" : "");
    q("#bfWx").textContent = `${wx.icon} ${wx.name}`;
    { const td = TIME_OF_DAY[m.timeOfDay] || TIME_OF_DAY.noon; q("#bfTod").textContent = `${td.icon} ${td.name} (${td.hour})`; }
    q("#bfMeta").textContent = `${md.region || "Open sea"} — ${md.desc || "Naval battle for control of the sea."}`;
    q("#bfSilver").textContent = `${Math.round(p.credits || 0).toLocaleString("en-US")} SILVER`;
    q("#bfShip").textContent = `${def.name.toUpperCase()} (T-${ROMAN[def.tier] || def.tier})`;
    drawMap(m);
    const n = (m.spots || []).length;
    q("#bfSpawn").textContent = `📍 Deployment: your fleet starts in formation at the dashed anchorage${m.isBotMode ? "" : " (the enemy fleet at the opposite side)"}. ${n} capture point${n === 1 ? "" : "s"} lie between the fleets — sail into their circle and hold it to earn points.`;
    q("#bfShipBox").innerHTML = `<div class="bf-h">⚓ YOUR SHIP — ${esc(def.name.toUpperCase())}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px"><span class="bf-badge amber">TIER ${ROMAN[def.tier] || def.tier}</span><span class="bf-badge blue">${esc(String(def.cls || "").toUpperCase())}</span><span class="bf-badge">${esc(String(def.nation || "").toUpperCase())}</span><span class="bf-badge">${def.realKnots || "?"} kn</span><span class="bf-badge">${Math.round(def.length)} × ${def.beam.toFixed(1)} m</span></div>
      <div style="color:#fde68a;font-weight:700">${armLines(def).map(esc).join("<br>")}</div>`;
    renderFit(true);
    q("#bfObjBox").innerHTML = `<div class="bf-h">🎯 OBJECTIVES</div>Hold the capture points to fill your score bar (<b>${m.pointsToWin || NAVAL_CONFIG.pointsToWin || 1000}</b> points win), or sink the enemy fleet until their <b>${m.tickets ? m.tickets.blue : NAVAL_CONFIG.teamTickets}</b> tickets run out. Each lost ship costs one ticket; the battle lasts <b>${Math.round((m.durationSec || NAVAL_CONFIG.matchDurationSec) / 60)} min</b>.<br><span style="color:#94a3b8">${wx.rain ? "Rain and fog reduce visibility." : wx.dark > 0.3 ? "Overcast: reduced visibility." : "Good visibility."}${(TIME_OF_DAY[m.timeOfDay] || {}).moon ? " Night action: ships are dark shapes, gun flashes give them away." : ""}</span>`;
    const fl = { blue: [], red: [] };
    for (const r of m.roster || []) { const d = SHIPS[r.ship]; (fl[r.team] || fl.blue).push(`<div class="r"><span class="n" style="color:${r.name === info.myName ? "#fde68a" : "#e2e8f0"}">${esc(r.name)}</span><span style="color:#94a3b8">${esc(d ? d.name : r.ship)}</span></div>`); }
    q("#bfFleets").innerHTML = `<div><div style="color:${COL.blue};font-weight:900;font-size:.68rem;margin-bottom:2px">BLUE FLEET</div>${fl.blue.join("")}</div><div><div style="color:${COL.red};font-weight:900;font-size:.68rem;margin-bottom:2px">RED FLEET</div>${fl.red.join("")}</div>`;
  }

  // ------------------------------------------------------------------ payload / skin editor ------------------------------------------------
  const prof = () => (D.getProfile && D.getProfile()) || {};
  const shipsOf = () => prof().ships || {};
  const baseOf = () => SHIPS[info.def.id] || info.def;
  function sendFit(payload) { if (D.send) D.send({ type: "nv_brief_fit", ...payload }); }
  function queueFit() { clearTimeout(fitTimer); fitTimer = setTimeout(() => { if (draft) sendFit({ loadout: draft }); }, 220); }
  function ownedItems(vdef) {
    const spp = shipsOf(), dev = !!prof().isDev;
    return listShipItems(vdef).filter((it) => isShipItemOwned(spp, vdef, it, dev));
  }
  function renderFit(reload) {
    const box = q("#bfLoadBox"); if (!box || !info) return;
    const p = prof(), spp = shipsOf(), dev = !!p.isDev, base = baseOf();
    if (reload || !draft) { try { draft = sanitizeLoadout(spp, base, (spp.loadouts || {})[base.id], dev); } catch (e) { draft = defaultLoadout(base); } }
    let vdef = base; try { vdef = variantDef(base, draft.refit || {}); } catch (e) { /* stock */ }
    const items = ownedItems(vdef), by = (kind, group) => items.filter((i) => i.kind === kind && (!group || i.group === group));
    const html = [];
    // skin
    const ownedSk = ((spp.skinsOwned || {})[base.id] || []).filter((k) => SKIN_BY_ID[k]);
    const allSk = dev ? Object.keys(SKIN_BY_ID) : ownedSk, curSk = (spp.skinEq || {})[base.id] || "";
    html.push(`<div class="bf-row"><b>🎨 Skin</b><select data-f="skin"><option value="">Factory paint</option>${allSk.map((k) => `<option value="${esc(k)}"${k === curSk ? " selected" : ""}>${esc(SKIN_BY_ID[k].name)}</option>`).join("")}</select></div>`);
    // saved payloads
    const saved = (spp.savedLoadouts || {})[base.id] || [];
    if (saved.length) html.push(`<div class="bf-row"><b>💾 Saved fit</b><select data-f="saved"><option value="">— choose —</option>${saved.map((x, i) => `<option value="${i}">${esc(x.name || "Payload " + (i + 1))}</option>`).join("")}</select></div>`);
    // refit slots
    for (const sl of refitSlots(base)) {
      const opts = by("refit").filter((i) => i.slot === sl.id), cur = (draft.refit || {})[sl.id] || "stock";
      if (opts.length > 1) html.push(`<div class="bf-row"><b>🔧 ${esc(sl.title)}</b><select data-f="refit" data-s="${esc(sl.id)}">${opts.map((o) => `<option value="${esc(o.id)}"${o.id === cur ? " selected" : ""}>${esc(o.short)}</option>`).join("")}</select></div>`);
    }
    // ammunition belts
    for (const gr of ammoGroups(vdef)) {
      const list = by("ammo", gr.group), cur = (draft.ammo || {})[gr.group] || [];
      if (!list.length) continue;
      html.push(`<div class="bf-row"><b>${gr.group === "main" ? "Main" : "Secondary"} ${gr.cal} mm</b>${list.map((it) => { const k = cur.indexOf(it.id); return `<button class="bf-chip${k >= 0 ? " on" : ""}" data-f="ammo" data-g="${gr.group}" data-id="${esc(it.id)}">${k >= 0 ? (k + 1) + "· " : ""}${esc(it.short)}</button>`; }).join("")}</div>`);
    }
    const sel = (label, kind, cur, field) => { const l = by(kind); if (l.length > 1) html.push(`<div class="bf-row"><b>${label}</b><select data-f="${field}">${l.map((it) => `<option value="${esc(it.id)}"${it.id === cur ? " selected" : ""}>${esc(it.short)}</option>`).join("")}</select></div>`); };
    if (vdef.weapons.torp) sel("Torpedoes", "torp", draft.torp, "torp");
    if (vdef.weapons.asm && vdef.weapons.asm.length) sel("Missiles", "asm", draft.asm, "asm");
    sel("Radar", "radar", draft.radar, "radar");
    for (const [k, nm] of [["repair", "Repair kits"], ["pump", "Bilge pump"]]) if (by("mod").some((i) => i.id === k)) html.push(`<div class="bf-row"><b>${nm}</b><button class="bf-chip${draft[k] ? " on" : ""}" data-f="mod" data-id="${k}">${draft[k] ? "FITTED" : "not fitted"}</button></div>`);
    box.innerHTML = `<div class="bf-h">⚙ PAYLOAD &amp; SKIN <span style="color:#94a3b8;font-weight:600">— change them until the fleets sail</span></div><div class="bf-fit">${html.join("")}</div>`;
    box.querySelectorAll("[data-f]").forEach((el) => {
      const f = el.dataset.f;
      if (el.tagName === "SELECT") el.onchange = () => onFit(f, el);
      else el.onclick = () => onFit(f, el);
    });
  }
  function onFit(f, el) {
    if (!draft || !info) return;
    const base = baseOf(), spp = shipsOf();
    if (f === "skin") {
      const k = el.value; if (!spp.skinEq) spp.skinEq = {}; if (k) spp.skinEq[base.id] = k; else delete spp.skinEq[base.id];
      sendFit({ skin: k || "default" }); return;
    }
    if (f === "saved") { if (el.value === "") return; sendFit({ slot: Number(el.value) }); draft = null; return; }   // the server answers with the new profile + nv_ship_update
    const d = JSON.parse(JSON.stringify(draft));
    if (f === "refit") { d.refit = d.refit || {}; if (el.value === "stock") delete d.refit[el.dataset.s]; else d.refit[el.dataset.s] = el.value; }
    else if (f === "ammo") {
      const g = el.dataset.g, id = el.dataset.id; d.ammo = d.ammo || {}; const l = (d.ammo[g] || []).slice(), k = l.indexOf(id);
      if (k >= 0) { if (l.length > 1) l.splice(k, 1); } else if (l.length < MAX_AMMO_PER_GROUP) l.push(id);
      d.ammo[g] = l;
    } else if (f === "mod") d[el.dataset.id] = !d[el.dataset.id];
    else d[f] = el.value;
    let clean = d; try { clean = sanitizeLoadout(spp, baseOf(), d, !!prof().isDev); } catch (e) { /* server validates anyway */ }
    draft = clean;
    if (spp.loadouts) spp.loadouts[base.id] = clean;
    renderFit(false); queueFit();
  }

  // ------------------------------------------------------------------ countdown ----------------------------------------------------------
  function tick() {
    if (!open) return;
    const ms = endAt - performance.now();
    if (late) { q("#bfCd").textContent = "BATTLE IN PROGRESS"; return; }
    q("#bfCd").textContent = ms > 0 ? `SAILING IN ${Math.max(0, Math.ceil(ms / 1000))} s` : "SAILING…";
  }
  function setReadyCounts(r, n) {
    if (!open || !n) return;
    if (late) return;
    q("#bfHint").textContent = n > 1 ? `Captains ready: ${r} / ${n}` : (readied ? "Waiting for the countdown…" : "Review the battlefield before the fleets sail");
  }

  return {
    /** start: msg = nv_match_start, def = my (refitted) ship definition */
    prepare(msg, def, myName) { build(); info = { msg, def, myName: myName || "" }; readied = false; open = false; root.classList.add("hidden"); },
    show(ms, isLate) {
      if (!info) return; build();
      if (!open) {
        open = true; readied = false; late = false; fill();
        const b = q("#bfReady"); b.disabled = false; b.textContent = "⚓ READY";
        root.classList.remove("hidden"); clearInterval(timer); timer = setInterval(tick, 100);
      }
      this.setLate(!!isLate);
      endAt = performance.now() + Math.max(0, ms | 0); tick();
    },
    /** the countdown ran out without READY: the battle is already running — READY now means JOIN */
    setLate(v) {
      if (!open || v === late) return;
      late = v;
      const b = q("#bfReady");
      if (late) { readied = false; b.disabled = false; b.textContent = "⚓ JOIN THE BATTLE"; q("#bfHint").innerHTML = '<span class="bf-late">The battle started without you — press JOIN to sail from your fleet anchorage.</span>'; }
      else { q("#bfHint").textContent = "Review the battlefield before the fleets sail"; }
      tick();
    },
    /** my ship was rebuilt by the server (new payload / skin): redraw the ship box */
    refreshShip(def) {
      if (!info) return; info.def = def;
      if (!open) return;
      q("#bfShip").textContent = `${def.name.toUpperCase()} (T-${ROMAN[def.tier] || def.tier})`;
      const box = q("#bfShipBox"); if (box) { const h = box.querySelector(".bf-h"); const lines = box.querySelector("div[style*='fde68a']"); if (lines) lines.innerHTML = armLines(def).map(esc).join("<br>"); void h; }
      renderFit(true);
    },
    /** every nv_snap while the briefing is up: re-sync the clock and the ready counters */
    sync(cm, bw, ry, isLate) {
      if (!open) return;
      if (isLate !== undefined) this.setLate(!!isLate);
      if (late) return;
      if (Number.isFinite(cm)) { const e = performance.now() + cm; if (Math.abs(e - endAt) > 350) endAt = e; }
      if (ry && !readied) { readied = true; q("#bfReady").disabled = true; q("#bfReady").textContent = "✔ READY"; }
      if (bw) setReadyCounts(bw[0], bw[1]);
    },
    hide() { if (!built) return; open = false; clearInterval(timer); timer = 0; root.classList.add("hidden"); },
    reset() { this.hide(); info = null; },
    get isOpen() { return open; },
    get wasReady() { return readied; }
  };
}
