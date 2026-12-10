// =========================================================================
// ha/modeSelect.js — HEAVY AIR game-mode selection screen
// Shown after the intro film and before the hangar / shipyard. Pure DOM (its own CSS), no dependency on the 3D world, so it can never break the
// aircraft side: if the naval module fails to load the player simply stays on this screen / in the hangar.
// =========================================================================
const CSS = `
#haModeSelect{position:fixed;inset:0;z-index:22;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:24px;
  background:radial-gradient(circle at 50% 30%,rgba(23,37,58,.94),rgba(6,10,17,.97) 72%);font-family:'Segoe UI',system-ui,sans-serif;color:#f1f5f9}
#haModeSelect.hidden{display:none!important}
#haModeSelect .ms-title{font-size:1.9rem;font-weight:900;letter-spacing:.16em;color:#f8fafc;text-align:center}
#haModeSelect .ms-sub{font-size:.74rem;font-weight:700;letter-spacing:.08em;color:#f59e0b;text-align:center;margin-top:-14px}
#haModeSelect .ms-row{display:flex;gap:22px;flex-wrap:wrap;justify-content:center;max-width:1100px}
#haModeSelect .ms-card{position:relative;width:330px;max-width:92vw;min-height:300px;border-radius:14px;padding:22px 20px;cursor:pointer;display:flex;flex-direction:column;gap:10px;
  border:1px solid rgba(148,163,184,.30);background:linear-gradient(165deg,rgba(15,23,42,.92),rgba(8,13,22,.96));box-shadow:0 18px 50px rgba(0,0,0,.55);transition:transform .16s,border-color .16s,box-shadow .16s;overflow:hidden}
#haModeSelect .ms-card:hover:not(.ms-off){transform:translateY(-5px);box-shadow:0 26px 60px rgba(0,0,0,.65)}
#haModeSelect .ms-air:hover{border-color:#f59e0b}
#haModeSelect .ms-sea:hover{border-color:#38bdf8}
#haModeSelect .ms-card::before{content:"";position:absolute;inset:0;opacity:.20;pointer-events:none}
#haModeSelect .ms-air::before{background:radial-gradient(circle at 80% 8%,#f59e0b,transparent 55%)}
#haModeSelect .ms-sea::before{background:radial-gradient(circle at 80% 8%,#0ea5e9,transparent 55%)}
#haModeSelect .ms-ico{font-size:3.1rem;line-height:1}
#haModeSelect .ms-name{font-size:1.45rem;font-weight:900;letter-spacing:.1em}
#haModeSelect .ms-air .ms-name{color:#fbbf24}
#haModeSelect .ms-sea .ms-name{color:#38bdf8}
#haModeSelect .ms-desc{font-size:.80rem;line-height:1.45;color:#cbd5e1}
#haModeSelect .ms-meta{margin-top:auto;font-size:.72rem;font-weight:800;color:#94a3b8;letter-spacing:.04em;display:flex;flex-direction:column;gap:3px}
#haModeSelect .ms-meta b{color:#f8fafc}
#haModeSelect .ms-go{margin-top:8px;padding:10px;border-radius:8px;text-align:center;font-weight:900;letter-spacing:.08em;font-size:.86rem;color:#0f172a}
#haModeSelect .ms-air .ms-go{background:linear-gradient(180deg,#f59e0b,#d97706)}
#haModeSelect .ms-sea .ms-go{background:linear-gradient(180deg,#38bdf8,#0284c7)}
#haModeSelect .ms-off{cursor:not-allowed;opacity:.55;min-height:0;width:680px;max-width:92vw;flex-direction:row;align-items:center;gap:16px;padding:14px 18px}
#haModeSelect .ms-off .ms-ico{font-size:1.9rem}
#haModeSelect .ms-off .ms-name{font-size:1.0rem;color:#a78bfa}
#haModeSelect .ms-soon{margin-left:auto;font-size:.66rem;font-weight:900;letter-spacing:.1em;padding:3px 8px;border-radius:4px;background:rgba(167,139,250,.18);border:1px solid rgba(167,139,250,.45);color:#c4b5fd}
#haModeSelect .ms-foot{font-size:.68rem;color:#64748b}
`;

export function createModeSelect({ onPick, describe }) {
  let root = null, open = false;
  function ensureDom() {
    if (root) return;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "haModeSelect"; root.className = "hidden";
    root.innerHTML = `
      <div class="ms-title">HEAVY AIR</div>
      <div class="ms-sub">SELECT YOUR THEATER OF WAR • SAME PILOT • SAME SILVER • SAME LEVEL</div>
      <div class="ms-row">
        <div class="ms-card ms-air" data-mode="air">
          <div class="ms-ico">✈</div><div class="ms-name">AIR</div>
          <div class="ms-desc">Props to 5th-gen jets. Dogfights, bombers, interceptors, base strikes and the full tech tree of 6 nations.</div>
          <div class="ms-meta" id="msAirMeta"></div><div class="ms-go">ENTER HANGAR</div>
        </div>
        <div class="ms-card ms-sea" data-mode="naval">
          <div class="ms-ico">⚓</div><div class="ms-name">NAVAL</div>
          <div class="ms-desc">PT boats and Elco launches up to modern frigates. Throttle telegraph, rudder, turrets, torpedoes and missiles — fight for the sea points.</div>
          <div class="ms-meta" id="msSeaMeta"></div><div class="ms-go">ENTER SHIPYARD</div>
        </div>
      </div>
      <div class="ms-card ms-off"><div class="ms-ico">⚔</div><div><div class="ms-name">COMBINED OPS</div><div class="ms-desc">Air + sea on shared maps: bring your ship or your aircraft into the same battle.</div></div><span class="ms-soon">NEXT PHASE</span></div>
      <div class="ms-foot">You can come back to this screen from the hangar or the shipyard at any time.</div>`;
    document.body.appendChild(root);
    root.querySelectorAll(".ms-card[data-mode]").forEach((c) => { c.onclick = () => { const m = c.getAttribute("data-mode"); if (onPick) onPick(m); }; });
  }
  function refresh() {
    try {
      const d = describe ? describe() : {};
      const a = root.querySelector("#msAirMeta"), n = root.querySelector("#msSeaMeta");
      if (a) a.innerHTML = d.air || ""; if (n) n.innerHTML = d.naval || "";
    } catch (e) { /* cosmetic */ }
  }
  return {
    show() { ensureDom(); refresh(); root.classList.remove("hidden"); open = true; },
    hide() { if (root) root.classList.add("hidden"); open = false; },
    refresh() { if (root) refresh(); },
    isOpen() { return open; }
  };
}
