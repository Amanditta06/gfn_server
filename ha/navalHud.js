// =========================================================================
// ha/navalHud.js — HEAVY AIR Naval Mode: in-battle HUD (pure DOM + one 2D minimap canvas, own CSS, no dependency on the aircraft HUD)
// The match client (navalClient.js) pushes a small "view model" every frame; every setter only touches the DOM when the value changed.
// =========================================================================
const CSS = `
#haNavalHud{position:fixed;inset:0;z-index:15;pointer-events:none;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;user-select:none;overflow:hidden}
#haNavalHud.hidden{display:none!important}
#haNavalHud .nh-glass{background:rgba(7,13,24,.62);border:1px solid rgba(148,163,184,.28);border-radius:9px;backdrop-filter:blur(2px)}
#haNavalHud .nh-top{position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:5px}
#haNavalHud .nh-score{display:flex;align-items:center;gap:8px;padding:5px 12px}
#haNavalHud .nh-pts{font-weight:900;font-size:1.0rem;min-width:46px;text-align:center}
#haNavalHud .nh-bar{width:150px;height:9px;border-radius:5px;background:rgba(30,41,59,.9);overflow:hidden;position:relative}
#haNavalHud .nh-bar i{position:absolute;top:0;bottom:0;left:0;display:block}
#haNavalHud .nh-time{font-weight:900;font-size:1.15rem;min-width:62px;text-align:center;font-variant-numeric:tabular-nums}
#haNavalHud .nh-mini2{display:flex;gap:7px;align-items:center;font-size:.72rem;font-weight:800;padding:3px 10px}
#haNavalHud .nh-spot{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:.82rem;border:2px solid #64748b;background:rgba(15,23,42,.8);position:relative}
#haNavalHud .nh-feed{position:absolute;top:10px;right:12px;width:min(330px,34vw);display:flex;flex-direction:column;gap:3px;align-items:flex-end}
#haNavalHud .nh-feed div{font-size:.74rem;font-weight:700;padding:3px 9px;border-radius:5px;background:rgba(7,13,24,.66);border-left:3px solid #38bdf8;text-shadow:0 1px 2px #000;transition:opacity .5s}
#haNavalHud canvas.nh-mini{position:absolute;left:12px;bottom:12px;width:210px;height:210px;border-radius:10px;border:1px solid rgba(148,163,184,.4);background:#0b2a44}
#haNavalHud .nh-cross{position:absolute;left:0;top:0;width:0;height:0}
#haNavalHud .nh-ring{position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,.88);box-shadow:0 0 6px rgba(0,0,0,.7)}
#haNavalHud .nh-ring::before,#haNavalHud .nh-ring::after{content:"";position:absolute;background:rgba(255,255,255,.9)}
#haNavalHud .nh-ring::before{left:15px;top:-9px;width:2px;height:8px;box-shadow:0 43px 0 rgba(255,255,255,.9)}
#haNavalHud .nh-ring::after{top:15px;left:-9px;height:2px;width:8px;box-shadow:43px 0 0 rgba(255,255,255,.9)}
#haNavalHud .nh-cross.far .nh-ring{border-color:#f87171}
#haNavalHud .nh-cross.hot .nh-ring{border-color:#4ade80}
#haNavalHud .nh-rng{position:absolute;left:24px;top:-9px;white-space:nowrap;font-size:.74rem;font-weight:800;text-shadow:0 1px 3px #000;line-height:1.2}
#haNavalHud .nh-hitm{position:absolute;left:-10px;top:-10px;width:20px;height:20px;opacity:0;transition:opacity .25s}
#haNavalHud .nh-hitm.on{opacity:1;transition:none}
#haNavalHud .nh-hitm::before,#haNavalHud .nh-hitm::after{content:"";position:absolute;left:9px;top:-4px;width:2px;height:28px;background:#fff;transform:rotate(45deg)}
#haNavalHud .nh-hitm::after{transform:rotate(-45deg)}
#haNavalHud .nh-tag{position:absolute;left:0;top:0;transform:translate(-50%,-100%);font-size:.68rem;font-weight:800;text-align:center;text-shadow:0 1px 3px #000;white-space:nowrap;display:none}
#haNavalHud .nh-tag .b{width:64px;height:5px;margin:2px auto 0;background:rgba(15,23,42,.85);border:1px solid rgba(0,0,0,.6);border-radius:3px;overflow:hidden}
#haNavalHud .nh-tag .b i{display:block;height:100%}
#haNavalHud .nh-lock{position:absolute;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;border:2px solid #fbbf24;border-radius:4px;display:none;box-shadow:0 0 8px rgba(251,191,36,.6)}
#haNavalHud .nh-tele{position:absolute;right:16px;bottom:14px;width:128px;padding:7px 7px 8px;display:flex;flex-direction:column;gap:2px}
#haNavalHud .nh-tele .tt{font-size:.58rem;font-weight:900;letter-spacing:.14em;color:#64748b;text-align:center;margin-bottom:2px}
#haNavalHud .nh-step{font-size:.68rem;font-weight:800;padding:2px 6px;border-radius:4px;color:#94a3b8;display:flex;justify-content:space-between;border:1px solid transparent}
#haNavalHud .nh-step.on{background:rgba(14,165,233,.35);border-color:#38bdf8;color:#fff}
#haNavalHud .nh-step.astern.on{background:rgba(245,158,11,.35);border-color:#f59e0b}
#haNavalHud .nh-step.act::after{content:"◀";color:#4ade80}
#haNavalHud .nh-helm{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;gap:16px;align-items:center;padding:6px 16px}
#haNavalHud .nh-big{font-size:1.5rem;font-weight:900;font-variant-numeric:tabular-nums;line-height:1}
#haNavalHud .nh-lbl{font-size:.58rem;font-weight:900;letter-spacing:.12em;color:#64748b}
#haNavalHud .nh-rud{width:110px;height:10px;border-radius:5px;background:rgba(30,41,59,.9);position:relative;margin-top:3px}
#haNavalHud .nh-rud i{position:absolute;top:-3px;width:4px;height:16px;border-radius:2px;background:#fbbf24;left:53px}
#haNavalHud .nh-rud b{position:absolute;left:54px;top:-4px;width:2px;height:18px;background:rgba(255,255,255,.35)}
#haNavalHud .nh-stat{position:absolute;right:16px;bottom:300px;width:236px;padding:8px 10px;display:flex;flex-direction:column;gap:5px;font-size:.72rem}
#haNavalHud .nh-hpb{height:10px;border-radius:5px;background:rgba(30,41,59,.9);overflow:hidden}
#haNavalHud .nh-hpb i{display:block;height:100%;background:linear-gradient(90deg,#16a34a,#4ade80)}
#haNavalHud .nh-wrow{display:flex;justify-content:space-between;gap:6px;font-weight:800}
#haNavalHud .nh-wrow span:last-child{color:#f8fafc;font-variant-numeric:tabular-nums}
#haNavalHud .nh-wrow.rdy span:last-child{color:#4ade80}
#haNavalHud .nh-wrow.bad span:last-child{color:#fb7185}
#haNavalHud .nh-wrow.cd span:last-child{color:#fbbf24}
#haNavalHud .nh-msg{position:absolute;left:50%;top:21%;transform:translateX(-50%);text-align:center;font-weight:900;text-shadow:0 2px 8px #000}
#haNavalHud .nh-msg .big{font-size:3.4rem;letter-spacing:.1em}
#haNavalHud .nh-msg .sm{font-size:.95rem;color:#cbd5e1;letter-spacing:.06em}
#haNavalHud .nh-prompt{position:absolute;left:50%;top:63%;transform:translateX(-50%);padding:7px 16px;font-weight:900;font-size:.88rem;letter-spacing:.05em;display:none;text-align:center}
#haNavalHud .nh-prompt .pb{height:6px;margin-top:5px;border-radius:3px;background:rgba(30,41,59,.9);overflow:hidden}
#haNavalHud .nh-prompt .pb i{display:block;height:100%;width:0;background:#4ade80}
#haNavalHud .nh-help{position:absolute;left:12px;top:10px;padding:8px 11px;font-size:.68rem;line-height:1.5;display:none}
#haNavalHud .nh-help b{color:#fbbf24}
#haNavalHud .nh-hint{position:absolute;left:12px;top:10px;font-size:.66rem;color:#94a3b8;text-shadow:0 1px 3px #000}
#haNavalHud .nh-vig{position:absolute;inset:0;background:radial-gradient(circle,transparent 55%,rgba(220,38,38,.55));opacity:0;transition:opacity .35s}
#haNavalHud .nh-ov{position:absolute;inset:0;display:none;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:rgba(3,8,16,.74);pointer-events:auto;text-align:center}
#haNavalHud .nh-ov.on{display:flex}
#haNavalHud .nh-ov h1{margin:0;font-size:2.2rem;letter-spacing:.14em;font-weight:900}
#haNavalHud .nh-ov .sub{font-size:.9rem;color:#cbd5e1}
#haNavalHud .nh-ov .btn{cursor:pointer;font:inherit;font-weight:900;letter-spacing:.06em;padding:10px 22px;border-radius:8px;border:1px solid #38bdf8;background:linear-gradient(180deg,#0ea5e9,#0369a1);color:#fff}
#haNavalHud .nh-ov .btn.red{border-color:#f87171;background:linear-gradient(180deg,#dc2626,#991b1b)}
#haNavalHud .nh-ov .btn.gray{border-color:#64748b;background:rgba(51,65,85,.9)}
#haNavalHud .nh-ov .row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
#haNavalHud .nh-sb{width:min(720px,94vw);max-height:36vh;overflow:auto;font-size:.74rem;border-collapse:collapse}
#haNavalHud .nh-sb td,#haNavalHud .nh-sb th{padding:3px 8px;text-align:left;border-bottom:1px solid rgba(148,163,184,.18)}
#haNavalHud .nh-sb th{color:#64748b;font-size:.62rem;letter-spacing:.1em}
#haNavalHud .nh-win{color:#4ade80}#haNavalHud .nh-lose{color:#fb7185}#haNavalHud .nh-draw{color:#fbbf24}
@media (max-width:900px){#haNavalHud canvas.nh-mini{width:150px;height:150px}#haNavalHud .nh-stat{bottom:250px}}
`;

const setText = (el, txt) => { if (el && el._t !== txt) { el._t = txt; el.textContent = txt; } };
const setStyle = (el, prop, v) => { if (el && el["_s" + prop] !== v) { el["_s" + prop] = v; el.style[prop] = v; } };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const COL_ME = "#4ade80", COL_EN = "#f43f5e", COL_NEU = "#94a3b8";

export function createNavalHud(opts) {
  const O = opts || {};
  let root = null, built = false;
  const el = {};
  const tags = [];
  let mini = null, miniCtx = null, miniBg = null, miniBgKey = "";
  let feedTimer = 0;

  function build() {
    if (built) return;
    built = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "haNavalHud"; root.className = "hidden";
    root.innerHTML = `
      <div class="nh-vig" id="nhVig"></div>
      <div class="nh-top">
        <div class="nh-glass nh-score">
          <span class="nh-pts" id="nhPtsA" style="color:#86efac">0</span>
          <div class="nh-bar" id="nhBarA"><i id="nhBarAi" style="background:#4ade80;width:0"></i></div>
          <span class="nh-time" id="nhTime">15:00</span>
          <div class="nh-bar" id="nhBarB" style="transform:scaleX(-1)"><i id="nhBarBi" style="background:#f43f5e;width:0"></i></div>
          <span class="nh-pts" id="nhPtsB" style="color:#fda4af">0</span>
        </div>
        <div class="nh-glass nh-mini2"><span id="nhTkA" style="color:#86efac">TICKETS 10</span><span id="nhSpots" style="display:flex;gap:7px"></span><span id="nhTkB" style="color:#fda4af">TICKETS 10</span></div>
      </div>
      <div class="nh-hint" id="nhHint">H — controls</div>
      <div class="nh-glass nh-help" id="nhHelp">
        <b>W / S</b> engine telegraph up / down &nbsp; <b>X</b> stop<br>
        <b>A / D</b> rudder left / right (the camera does NOT steer the ship)<br>
        <b>Mouse</b> camera + guns: sideways = bearing, up / down = range<br>
        <b>LMB</b> main battery &nbsp; <b>RMB</b> secondary battery<br>
        <b>Q</b> HE / AP shells &nbsp; <b>T</b> torpedoes &nbsp; <b>R</b> missiles (locks the ship under the sight)<br>
        <b>F</b> rearm / repair at your base or at a point your team captured<br>
        <b>Shift</b> (hold) sniper view &nbsp; <b>Wheel</b> camera distance &nbsp; <b>Esc</b> menu
      </div>
      <div class="nh-feed" id="nhFeed"></div>
      <canvas class="nh-mini" id="nhMini" width="420" height="420"></canvas>
      <div id="nhTags"></div>
      <div class="nh-lock" id="nhLock"></div>
      <div class="nh-cross" id="nhCross"><div class="nh-ring"></div><div class="nh-hitm" id="nhHitm"></div><div class="nh-rng" id="nhRng"></div></div>
      <div class="nh-msg" id="nhMsg"></div>
      <div class="nh-glass nh-prompt" id="nhPrompt"><div id="nhPromptTxt"></div><div class="pb"><i id="nhPromptBar"></i></div></div>
      <div class="nh-glass nh-helm">
        <div><div class="nh-lbl">HEADING</div><div class="nh-big" id="nhHdg">000°</div></div>
        <div><div class="nh-lbl">SPEED</div><div class="nh-big" id="nhKn">0 kn</div></div>
        <div><div class="nh-lbl">RUDDER</div><div class="nh-rud"><b></b><i id="nhRud"></i></div><div class="nh-lbl" id="nhThrTxt" style="margin-top:4px;color:#7dd3fc">STOP</div></div>
      </div>
      <div class="nh-glass nh-tele"><div class="tt">ENGINE TELEGRAPH</div><div id="nhTele"></div></div>
      <div class="nh-glass nh-stat">
        <div style="display:flex;justify-content:space-between;font-weight:900"><span id="nhShip">SHIP</span><span id="nhHpTxt">100%</span></div>
        <div class="nh-hpb"><i id="nhHp" style="width:100%"></i></div>
        <div id="nhWeap"></div>
      </div>
      <div class="nh-ov" id="nhSunk"><h1 style="color:#fb7185">SUNK</h1><div class="sub" id="nhSunkTxt"></div><div class="sub" id="nhSunkRs"></div></div>
      <div class="nh-ov" id="nhPause"><h1>PAUSED</h1><div class="sub">The battle keeps running — your ship stays where it is.</div>
        <div class="row"><button class="btn" id="nhResume">RESUME</button><button class="btn gray" id="nhSettings">⚙ AUDIO / KEYS</button><button class="btn red" id="nhLeave">LEAVE BATTLE</button></div>
        <div class="sub" style="max-width:520px">Leaving hands your ship to a bot. You are paid only for what you did; the completion bonus is lost.</div></div>
      <div class="nh-ov" id="nhEnd"></div>`;
    document.body.appendChild(root);
    const g = (id) => root.querySelector("#" + id);
    for (const id of ["nhVig", "nhPtsA", "nhPtsB", "nhBarAi", "nhBarBi", "nhTime", "nhTkA", "nhTkB", "nhSpots", "nhHint", "nhHelp", "nhFeed", "nhMini", "nhTags", "nhLock", "nhCross", "nhHitm", "nhRng", "nhMsg", "nhPrompt", "nhPromptTxt", "nhPromptBar", "nhHdg", "nhKn", "nhRud", "nhThrTxt", "nhTele", "nhShip", "nhHpTxt", "nhHp", "nhWeap", "nhSunk", "nhSunkTxt", "nhSunkRs", "nhPause", "nhResume", "nhSettings", "nhLeave", "nhEnd"]) el[id] = g(id);
    mini = el.nhMini; miniCtx = mini.getContext("2d");
    el.nhResume.onclick = () => { if (O.onResume) O.onResume(); };
    el.nhLeave.onclick = () => { if (O.onLeave) O.onLeave(); };
    el.nhSettings.onclick = () => { if (O.onSettings) O.onSettings(); };
  }

  // ------------------------------------------------------------------ setters ------------------------------------------------------------
  function setScore(v) {
    const win = v.pointsToWin || 1000;
    setText(el.nhPtsA, String(v.pts[0])); setText(el.nhPtsB, String(v.pts[1]));
    setStyle(el.nhBarAi, "width", clamp(v.pts[0] / win, 0, 1) * 100 + "%"); setStyle(el.nhBarBi, "width", clamp(v.pts[1] / win, 0, 1) * 100 + "%");
    const tm = Math.max(0, v.tm | 0); setText(el.nhTime, `${Math.floor(tm / 60)}:${String(tm % 60).padStart(2, "0")}`);
    // my team is always drawn on the left in green-ish blue; colours follow "friend / foe"
    setText(el.nhTkA, `TICKETS ${v.tk[0]}`); setText(el.nhTkB, `TICKETS ${v.tk[1]}`);
  }
  function setSpots(list) {
    const host = el.nhSpots;
    const key = list.map((s) => s.name + s.owner + Math.round(s.v * 20)).join("|");
    if (host._k === key) return; host._k = key;
    host.innerHTML = list.map((s) => {
      const c = s.owner === "me" ? COL_ME : s.owner === "en" ? COL_EN : COL_NEU;
      const ring = Math.round(clamp(Math.abs(s.v), 0, 1) * 100);
      const rc = s.v > 0.001 ? (s.mine ? COL_ME : COL_EN) : (s.v < -0.001 ? (s.mine ? COL_EN : COL_ME) : COL_NEU);
      return `<span class="nh-spot" style="border-color:${c};background:conic-gradient(${rc} ${ring}%,rgba(15,23,42,.85) 0)"><span style="background:rgba(7,13,24,.9);border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center">${s.name.slice(0, 1)}</span></span>`;
    }).join("");
  }
  function setTelegraph(steps, curIdx, actIdx) {
    const host = el.nhTele;
    const key = steps.length + ":" + curIdx + ":" + actIdx;
    if (host._k === key) return; host._k = key;
    host.innerHTML = steps.slice().reverse().map((st, ri) => {
      const i = steps.length - 1 - ri;
      return `<div class="nh-step ${st.v < 0 ? "astern" : ""} ${i === curIdx ? "on" : ""} ${i === actIdx ? "act" : ""}"><span>${st.label.replace(" AHEAD", "").replace("ASTERN", "AST.")}</span></div>`;
    }).join("");
  }
  function setWeapons(rows) {
    const host = el.nhWeap;
    const key = rows.map((r) => r.k + r.v + r.c).join("|");
    if (host._k === key) return; host._k = key;
    host.innerHTML = rows.map((r) => `<div class="nh-wrow ${r.c || ""}"><span>${r.k}</span><span>${r.v}</span></div>`).join("");
  }
  function pushFeed(text, color) {
    const d = document.createElement("div"); d.textContent = text; d.style.borderLeftColor = color || "#38bdf8"; if (color) d.style.color = color;
    el.nhFeed.appendChild(d);
    while (el.nhFeed.children.length > 7) el.nhFeed.removeChild(el.nhFeed.firstChild);
    setTimeout(() => { d.style.opacity = "0"; setTimeout(() => { try { d.remove(); } catch (e) { /* ignore */ } }, 600); }, 7500);
  }
  function setMsg(big, sm, color) {
    const k = (big || "") + "|" + (sm || "");
    if (el.nhMsg._k === k) return; el.nhMsg._k = k;
    el.nhMsg.innerHTML = (big ? `<div class="big" style="color:${color || "#f8fafc"}">${big}</div>` : "") + (sm ? `<div class="sm">${sm}</div>` : "");
  }
  function setPrompt(txt, prog, color) {
    if (!txt) { setStyle(el.nhPrompt, "display", "none"); return; }
    setStyle(el.nhPrompt, "display", "block"); setText(el.nhPromptTxt, txt); el.nhPromptTxt.style.color = color || "#e2e8f0";
    setStyle(el.nhPromptBar, "width", Math.round(clamp(prog || 0, 0, 1) * 100) + "%");
    setStyle(el.nhPromptBar.parentNode, "display", prog > 0 ? "block" : "none");
  }
  // reticle: x,y in px (or null = hidden), text lines, state "far" (out of gun range) / "hot" (enemy under the sight)
  function setCross(x, y, txt, state) {
    if (x == null) { setStyle(el.nhCross, "display", "none"); return; }
    setStyle(el.nhCross, "display", "block");
    el.nhCross.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    const cls = "nh-cross" + (state ? " " + state : ""); if (el.nhCross.className !== cls) el.nhCross.className = cls;
    if (el.nhRng._h !== txt) { el.nhRng._h = txt; el.nhRng.innerHTML = txt; }
  }
  function hitMarker() { el.nhHitm.classList.add("on"); clearTimeout(hitMarker._t); hitMarker._t = setTimeout(() => el.nhHitm.classList.remove("on"), 90); }
  function damageVignette(a) { setStyle(el.nhVig, "opacity", String(clamp(a, 0, 1))); }
  function lockBox(x, y) { if (x == null) { setStyle(el.nhLock, "display", "none"); return; } setStyle(el.nhLock, "display", "block"); el.nhLock.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
  // name tags: list of { x, y, text, color, hp(0..1) }
  function setTags(list) {
    while (tags.length < list.length) {
      const d = document.createElement("div"); d.className = "nh-tag"; d.innerHTML = `<div class="t"></div><div class="b"><i></i></div>`;
      el.nhTags.appendChild(d); tags.push({ d, t: d.firstChild, i: d.querySelector("i") });
    }
    for (let k = 0; k < tags.length; k++) {
      const tg = tags[k], it = list[k];
      if (!it) { setStyle(tg.d, "display", "none"); continue; }
      setStyle(tg.d, "display", "block");
      tg.d.style.transform = `translate(${it.x.toFixed(0)}px,${it.y.toFixed(0)}px) translate(-50%,-100%)`;
      setText(tg.t, it.text); tg.t.style.color = it.color; setStyle(tg.i, "width", Math.round(clamp(it.hp, 0, 1) * 100) + "%"); setStyle(tg.i, "background", it.color);
    }
  }
  function setHelm(v) {
    setText(el.nhHdg, String(Math.round(((v.hdgDeg % 360) + 360) % 360)).padStart(3, "0") + "°");
    setText(el.nhKn, `${v.kn.toFixed(0)} kn${v.astern ? " ◄" : ""}`);
    setStyle(el.nhRud, "left", (53 - clamp(v.rud, -1, 1) * 50).toFixed(0) + "px");     // +1 = left (port): needle moves left
    setText(el.nhThrTxt, v.thrLabel);
  }
  function setShip(name, hpFrac, hpNum) {
    setText(el.nhShip, name); setText(el.nhHpTxt, `${hpNum}  (${Math.round(hpFrac * 100)}%)`);
    setStyle(el.nhHp, "width", clamp(hpFrac, 0, 1) * 100 + "%");
    setStyle(el.nhHp, "background", hpFrac > 0.5 ? "linear-gradient(90deg,#16a34a,#4ade80)" : hpFrac > 0.25 ? "linear-gradient(90deg,#d97706,#fbbf24)" : "linear-gradient(90deg,#b91c1c,#f87171)");
  }
  const setHint = (t) => { setText(el.nhHint, t); };
  const toggleHelp = () => { el.nhHelp.style.display = el.nhHelp.style.display === "block" ? "none" : "block"; el.nhHint.style.display = el.nhHelp.style.display === "block" ? "none" : "block"; };

  // ------------------------------------------------------------------ minimap ------------------------------------------------------------
  // data: { half, water: Uint8Array|null, gn, mapId, spots:[{x,z,owner,r}], zones:[{x,z,r,mine}], ships:[{x,z,hdg,team(me/en),alive,me}], camYaw }
  function drawMini(d) {
    if (!miniCtx) return;
    const S = mini.width, k = S / (2 * d.half);
    const px = (x) => (x + d.half) * k, py = (z) => S - (z + d.half) * k;      // north (+z) up, east (+x) right
    if (!miniBg || miniBgKey !== d.mapId) {
      miniBgKey = d.mapId; miniBg = document.createElement("canvas"); miniBg.width = miniBg.height = S;
      const c = miniBg.getContext("2d"); c.fillStyle = "#0b3558"; c.fillRect(0, 0, S, S);
      if (d.water && d.gn) {
        const cs = S / d.gn; c.fillStyle = "#5b4d36";
        for (let j = 0; j < d.gn; j++) for (let i = 0; i < d.gn; i++) if (!d.water[j * d.gn + i]) c.fillRect(i * cs, S - (j + 1) * cs, cs + 0.6, cs + 0.6);
      }
    }
    miniCtx.drawImage(miniBg, 0, 0);
    for (const z of d.zones || []) {
      miniCtx.strokeStyle = z.mine ? "rgba(74,222,128,.8)" : "rgba(244,63,94,.7)"; miniCtx.lineWidth = 2; miniCtx.setLineDash([6, 5]);
      miniCtx.beginPath(); miniCtx.arc(px(z.x), py(z.z), z.r * k, 0, 6.2832); miniCtx.stroke(); miniCtx.setLineDash([]);
    }
    for (const s of d.spots || []) {
      const c = s.owner === "me" ? "74,222,128" : s.owner === "en" ? "244,63,94" : "148,163,184";
      miniCtx.fillStyle = `rgba(${c},.20)`; miniCtx.strokeStyle = `rgba(${c},.95)`; miniCtx.lineWidth = 3;
      miniCtx.beginPath(); miniCtx.arc(px(s.x), py(s.z), s.r * k, 0, 6.2832); miniCtx.fill(); miniCtx.stroke();
      miniCtx.fillStyle = "#fff"; miniCtx.font = "bold 22px sans-serif"; miniCtx.textAlign = "center"; miniCtx.textBaseline = "middle"; miniCtx.fillText(s.name, px(s.x), py(s.z));
    }
    for (const sh of d.ships || []) {
      if (!sh.alive) continue;
      const x = px(sh.x), y = py(sh.z), a = sh.hdg, sz = sh.me ? 11 : 8.5;
      miniCtx.save(); miniCtx.translate(x, y); miniCtx.rotate(a);                 // heading 0 = +z = up the screen; rotate clockwise by hdg
      miniCtx.fillStyle = sh.me ? "#ffffff" : sh.team === "me" ? COL_ME : COL_EN;
      miniCtx.beginPath(); miniCtx.moveTo(0, -sz); miniCtx.lineTo(sz * 0.62, sz * 0.8); miniCtx.lineTo(-sz * 0.62, sz * 0.8); miniCtx.closePath(); miniCtx.fill();
      miniCtx.restore();
    }
    // camera cone of the player
    const me = (d.ships || []).find((s) => s.me && s.alive);
    if (me && d.camYaw != null) {
      const x = px(me.x), y = py(me.z), a = d.camYaw;
      miniCtx.save(); miniCtx.translate(x, y); miniCtx.rotate(a);
      miniCtx.fillStyle = "rgba(255,255,255,.12)"; miniCtx.beginPath(); miniCtx.moveTo(0, 0); miniCtx.lineTo(-95, -190); miniCtx.lineTo(95, -190); miniCtx.closePath(); miniCtx.fill();
      miniCtx.restore();
    }
  }

  // ------------------------------------------------------------------ overlays -------------------------------------------------------------
  function showSunk(on, by, rsSec, tickets) {
    el.nhSunk.classList.toggle("on", !!on);
    if (on) { setText(el.nhSunkTxt, by ? `Sunk by ${by}` : "Your ship was lost"); setText(el.nhSunkRs, rsSec > 0 ? `Respawn in ${rsSec} s • team tickets left: ${tickets}` : `No more tickets — you are out of this battle`); }
  }
  function showPause(on) { el.nhPause.classList.toggle("on", !!on); }
  function showEnd(m, onReturn) {
    const result = m.winner === "draw" ? "DRAW" : (m.winner === m.team ? "VICTORY" : "DEFEAT");
    const cls = result === "VICTORY" ? "nh-win" : result === "DEFEAT" ? "nh-lose" : "nh-draw";
    const rows = (m.scoreboard || []).map((r) => `<tr style="color:${r.team === m.team ? "#bbf7d0" : "#fecdd3"}"><td>${r.name}${r.bot ? " 🤖" : ""}</td><td>${r.ship}</td><td>${r.kills}</td><td>${r.assists}</td><td>${r.deaths}</td><td>${r.dmg}</td></tr>`).join("");
    const mine = m.team === "blue" ? 0 : 1;
    el.nhEnd.innerHTML = `
      <h1 class="${cls}">${result}</h1>
      <div class="sub">${m.reason || ""} • points ${m.points ? m.points[mine] : 0} – ${m.points ? m.points[1 - mine] : 0}</div>
      <div class="sub" style="font-size:1.1rem;color:#fbbf24">+${m.reward || 0} SILVER${m.completionSilver ? ` (incl. ${m.completionSilver} completion)` : ""} • +${m.xpApplied || 0} research XP${m.researchTargetName ? ` → ${m.researchTargetName}` : ""}</div>
      ${m.researchCompleted ? `<div class="sub nh-win">🔬 Research complete! You can now buy ${m.researchTargetName}.</div>` : ""}
      ${m.isBroken ? `<div class="sub nh-lose">🔧 Your ship needs repairs (${m.repairBill} silver) before the next battle.</div>` : ""}
      <table class="nh-sb"><tr><th>PLAYER</th><th>SHIP</th><th>KILLS</th><th>ASSISTS</th><th>DEATHS</th><th>DAMAGE</th></tr>${rows}</table>
      <div class="row"><button class="btn" id="nhRet">RETURN TO SHIPYARD</button></div>`;
    el.nhEnd.classList.add("on");
    const b = el.nhEnd.querySelector("#nhRet"); if (b) b.onclick = () => { if (onReturn) onReturn(); };
  }
  function resetOverlays() { el.nhSunk.classList.remove("on"); el.nhPause.classList.remove("on"); el.nhEnd.classList.remove("on"); el.nhEnd.innerHTML = ""; el.nhFeed.innerHTML = ""; setMsg("", ""); setPrompt(""); setCross(null); lockBox(null); setTags([]); damageVignette(0); }
  const isPauseOpen = () => el.nhPause.classList.contains("on");
  const isEndOpen = () => el.nhEnd.classList.contains("on");

  return {
    show() { build(); root.classList.remove("hidden"); },
    hide() { if (root) root.classList.add("hidden"); },
    reset() { build(); resetOverlays(); },
    setScore, setSpots, setTelegraph, setHint, setWeapons, pushFeed, setMsg, setPrompt, setCross, hitMarker, damageVignette, lockBox, setTags, setHelm, setShip, toggleHelp,
    drawMini, showSunk, showPause, showEnd, isPauseOpen, isEndOpen
  };
}
