// ha/keybinds.js — HEAVY AIR remappable keyboard controls (client only, no dependencies).
// Bindings are stored per browser (localStorage "ha_keybinds_v4") as KeyboardEvent.code values, so they survive layouts / reloads.
// Shift, Ctrl, Alt, Meta, Escape, Tab and the F-keys can NEVER be bound: Ctrl+W / Shift tricks close or break the page in browsers, which is a
// disaster in the middle of a dogfight. Mouse movement (aim), wheel throttle and left-click guns are fixed; free look and other actions may be bound to the other mouse buttons ("MouseN" codes).

export const ACTIONS = [
  { id: "pitchUp",      group: "Flight",  label: "Pitch up (nose up)",          def: ["KeyS", "ArrowDown"] },
  { id: "pitchDown",    group: "Flight",  label: "Pitch down (nose down)",      def: ["KeyW", "ArrowUp"] },
  { id: "throttleUp",   group: "Flight",  label: "Throttle up",                 def: ["KeyR"] },
  { id: "throttleDown", group: "Flight",  label: "Throttle down (hold at idle = brakes)", def: ["KeyC"] },
  { id: "rollLeft",     group: "Flight",  label: "Roll left",                   def: ["KeyA", "ArrowLeft"] },
  { id: "rollRight",    group: "Flight",  label: "Roll right",                  def: ["KeyD", "ArrowRight"] },
  { id: "rudderLeft",   group: "Flight",  label: "Rudder left (yaw)",           def: ["KeyQ"] },
  { id: "rudderRight",  group: "Flight",  label: "Rudder right (yaw)",          def: ["KeyE"] },
  { id: "flaps",        group: "Flight",  label: "Flaps",                       def: ["KeyF"] },
  { id: "gear",         group: "Flight",  label: "Landing gear",                def: ["KeyG"] },
  { id: "airbrake",     group: "Flight",  label: "Air brakes (toggle)",         def: ["KeyZ"] },
  { id: "fireGuns",     group: "Weapons", label: "Fire guns (besides mouse)",   def: [] },
  { id: "missileFire",  group: "Weapons", label: "Fire locked missile",         def: ["Space"] },
  { id: "bombs",        group: "Weapons", label: "Drop bombs (hold)",           def: ["KeyB"] },
  { id: "missileMode",  group: "Weapons", label: "Missile mode (IR / radar)",   def: ["KeyT"] },
  { id: "flares",       group: "Weapons", label: "Flares",                      def: ["KeyX"] },
  { id: "gunner",       group: "Weapons", label: "Switch pilot / gunners",      def: ["KeyY"] },
  { id: "freeLook",     group: "View",    label: "Free look (hold)",            def: ["Mouse2"] },
  { id: "cockpit",      group: "View",    label: "Cockpit / chase view",        def: ["KeyV"] },
  { id: "eject",        group: "Other",   label: "Eject (hold 2 s)",            def: ["KeyJ"] }
];
const BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));
const STORE_KEY = "ha_keybinds_v4";
const FORBIDDEN = /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$|^(Escape|Tab|ContextMenu|PrintScreen|ScrollLock|Pause|NumLock|CapsLock|F\d{1,2}|Insert|Home|End|PageUp|PageDown|AudioVolume|Media|Launch|Browser)/;
export function isForbiddenCode(code) { return !code || code === "Mouse0" || FORBIDDEN.test(code); }   // Mouse0 (left click) is always the guns

let bindings = {};
let reverse = new Map();      // code -> action id
const listeners = new Set();

function rebuild() {
  reverse = new Map();
  for (const a of ACTIONS) for (const code of bindings[a.id] || []) if (code && !reverse.has(code)) reverse.set(code, a.id);
}
function load() {
  bindings = {};
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (e) {}
  for (const a of ACTIONS) {
    const s = saved && Array.isArray(saved[a.id]) ? saved[a.id].filter((c) => typeof c === "string" && !isForbiddenCode(c)).slice(0, 2) : null;
    bindings[a.id] = s ? s : a.def.slice();
  }
  rebuild();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(bindings)); } catch (e) {}
  rebuild();
  for (const cb of listeners) { try { cb(); } catch (e) {} }
}
load();

// ---- simple options (not key bindings): stored apart so a key reset never touches them ---------------------------------------------------------
const OPT_KEY = "ha_options_v1";
export function getOption(id, def) { try { const o = JSON.parse(localStorage.getItem(OPT_KEY) || "null"); return o && o[id] !== undefined ? o[id] : def; } catch (e) { return def; } }
export function setOption(id, v) { let o = {}; try { o = JSON.parse(localStorage.getItem(OPT_KEY) || "null") || {}; } catch (e) {} o[id] = v; try { localStorage.setItem(OPT_KEY, JSON.stringify(o)); } catch (e) {} }

export function onBindingsChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
export function getBinding(id) { return (bindings[id] || []).slice(); }
export function actionForCode(code) { return reverse.get(code) || null; }
/** KeyboardEvent -> stable code (falls back to the typed letter on virtual keyboards that send no code) */
export function codeOf(e) {
  if (e.code && e.code !== "Unidentified") return e.code;
  const k = e.key || "";
  if (k.length === 1) return /[a-z]/i.test(k) ? "Key" + k.toUpperCase() : /\d/.test(k) ? "Digit" + k : k === " " ? "Space" : "";
  return k.startsWith("Arrow") ? k : "";
}
export function codeLabel(code) {
  if (!code) return "—";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return "Num " + code.slice(6).replace("Add", "+").replace("Subtract", "−").replace("Multiply", "×").replace("Divide", "÷").replace("Decimal", ".").replace("Enter", "Enter");
  const mb = { Mouse1: "Wheel click", Mouse2: "Right click", Mouse3: "Mouse 4", Mouse4: "Mouse 5" };
  if (mb[code]) return mb[code];
  if (/^Mouse\d+$/.test(code)) return "Mouse " + (+code.slice(5) + 1);
  const map = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "Space", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Enter: "Enter", Backspace: "Backspace", Delete: "Del" };
  return map[code] || code;
}
/** short label of an action's key(s) for hints: "F", "W / ↑" */
export function keyLabel(id) {
  const b = (bindings[id] || []).filter(Boolean);
  return b.length ? b.map(codeLabel).join(" / ") : "(unbound)";
}
/** returns the id of the action that lost the key (if any) */
export function setBinding(id, slot, code) {
  if (!BY_ID[id] || isForbiddenCode(code)) return { ok: false };
  let displaced = null;
  for (const a of ACTIONS) {
    const arr = bindings[a.id];
    const i = arr.indexOf(code);
    if (i >= 0 && !(a.id === id && i === slot)) { arr[i] = ""; if (a.id !== id) displaced = a.id; }
  }
  const mine = bindings[id];
  while (mine.length < 2) mine.push("");
  mine[slot] = code;
  bindings[id] = mine.slice(0, 2).map((x) => x || "");
  save();
  return { ok: true, displaced };
}
export function clearBinding(id, slot) { const a = bindings[id]; if (!a) return; a[slot] = ""; save(); }
export function resetBindings() { for (const a of ACTIONS) bindings[a.id] = a.def.slice(); save(); }

// ---------------------------------------------------------------- settings window (hangar + in match)
let modalEl = null, captureTarget = null, openFlag = false;
export function isKeybindsOpen() { return openFlag; }

function buildModal() {
  const css = document.createElement("style");
  css.textContent = `
  #haKeysBtn{position:fixed;right:12px;top:10px;z-index:10050;width:38px;height:38px;border-radius:10px;border:1px solid rgba(148,163,184,.45);background:rgba(2,6,23,.72);color:#e2e8f0;font:20px/1 system-ui,sans-serif;cursor:pointer;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)}
  #haKeysBtn.docked{position:static;width:auto;height:auto;min-width:30px;padding:4px 9px;border-radius:8px;font-size:15px;line-height:1.1;backdrop-filter:none;flex:0 0 auto}
  #haKeysBtn:hover{background:rgba(30,41,59,.9);border-color:#38bdf8}
  #haKeys{position:fixed;inset:0;z-index:10060;display:none;align-items:center;justify-content:center;background:rgba(2,6,23,.72);font:14px/1.35 system-ui,sans-serif;color:#e2e8f0}
  #haKeys .box{width:min(640px,94vw);max-height:90vh;overflow:auto;background:#0f172a;border:1px solid #334155;border-radius:14px;padding:16px 18px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
  #haKeys h2{margin:0 0 4px;font-size:18px} #haKeys .sub{color:#94a3b8;font-size:12px;margin-bottom:10px}
  #haKeys h3{margin:12px 0 4px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#38bdf8}
  #haKeys .row{display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid rgba(51,65,85,.5)}
  #haKeys .row .nm{flex:1} #haKeys .k{min-width:74px;padding:5px 8px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#f1f5f9;font:600 13px ui-monospace,Consolas,monospace;cursor:pointer;text-align:center}
  #haKeys .k:hover{border-color:#38bdf8} #haKeys .k.cap{border-color:#facc15;color:#facc15;background:#3b2f06} #haKeys .k.empty{color:#64748b}
  #haKeys .foot{display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap}
  #haKeys button.b{padding:7px 14px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#f1f5f9;cursor:pointer;font-size:13px} #haKeys button.b:hover{border-color:#38bdf8}
  #haKeys button.p{background:#0369a1;border-color:#0ea5e9}
  #haKeys select.gfx{flex:0 0 auto;min-width:230px;padding:6px 8px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#f1f5f9;font-size:13px} #haKeys select.gfx:disabled{opacity:.55;cursor:not-allowed}
  #haKeys .gfxnote{color:#94a3b8;font-size:11px;margin:3px 0 0}
  #haKeys .tabs{display:flex;gap:4px;margin:8px 0 6px;border-bottom:1px solid #334155}
  #haKeys .tab{padding:8px 16px;border:1px solid transparent;border-bottom:none;border-radius:8px 8px 0 0;background:transparent;color:#94a3b8;cursor:pointer;font:600 13px system-ui,sans-serif;letter-spacing:.03em}
  #haKeys .tab:hover{color:#e2e8f0} #haKeys .tab.on{background:#1e293b;color:#38bdf8;border-color:#334155;margin-bottom:-1px}
  #haKeys .vrow{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(51,65,85,.5)}
  #haKeys .vrow .nm{flex:0 0 150px} #haKeys .vrow .ds{display:block;color:#64748b;font-size:11px}
  #haKeys .vrow input[type=range]{flex:1;accent-color:#38bdf8;min-width:120px} #haKeys .vrow .pc{width:44px;text-align:right;font:600 13px ui-monospace,Consolas,monospace;color:#f1f5f9}
  #haKeys .vrow.master{padding:10px 10px;margin-bottom:6px;border:1px solid #334155;border-radius:10px;background:#111c33} #haKeys .vrow.master .nm{font-weight:700;color:#38bdf8}
  #haKeys .vrow button.t{flex:0 0 46px;padding:3px 6px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#cbd5e1;cursor:pointer;font-size:12px} #haKeys .vrow button.t:hover{border-color:#38bdf8}
  #haKeys .msg{min-height:16px;font-size:12px;color:#facc15;margin-top:6px} #haKeys .mouse{color:#94a3b8;font-size:12px;margin-top:10px}`;
  document.head.appendChild(css);
  const btn = document.createElement("button");
  btn.id = "haKeysBtn"; btn.type = "button"; btn.title = "Settings (controls, audio, graphics)"; btn.textContent = "⚙";
  btn.addEventListener("click", () => toggleKeybinds());
  btn.addEventListener("mousedown", (e) => e.stopPropagation());
  document.body.appendChild(btn);
  modalEl = document.createElement("div");
  modalEl.id = "haKeys";
  modalEl.innerHTML = `<div class="box"><h2>Settings</h2><div class="tabs" id="haTabs"></div><div class="sub" id="haKeysSub"></div><div id="haKeysList"></div><div class="msg" id="haKeysMsg"></div><div class="mouse" id="haKeysMouse"></div><div class="foot"><button class="b" id="haKeysReset" type="button">Reset to defaults</button><button class="b p" id="haKeysClose" type="button">Close</button></div></div>`;
  document.body.appendChild(modalEl);
  modalEl.addEventListener("mousedown", (e) => { if (e.target === modalEl) toggleKeybinds(false); });
  modalEl.querySelector("#haKeysClose").addEventListener("click", () => toggleKeybinds(false));
  modalEl.querySelector("#haKeysReset").addEventListener("click", () => {
    if (activeTab === "audio") { if (audio && audio.reset) audio.reset(); setMsg("Default volumes restored."); }
    else { resetBindings(); setMsg("Default keys restored."); }
    render();
  });
  // capture phase: swallow every key while a slot is waiting, so the game never sees it
  window.addEventListener("keydown", onCaptureKey, true);
  window.addEventListener("keyup", (e) => { if (openFlag) e.stopPropagation(); }, true);
  window.addEventListener("contextmenu", (e) => { if (openFlag) e.preventDefault(); }, true);
  window.addEventListener("mousedown", (e) => {
    if (!openFlag || !captureTarget || e.button === 0) return;           // left click keeps working for the UI (and is the guns)
    e.preventDefault(); e.stopPropagation();
    const code = "Mouse" + e.button;
    const r = setBinding(captureTarget.id, captureTarget.slot, code);
    captureTarget = null;
    setMsg(r.ok ? (r.displaced ? `${codeLabel(code)} moved here from "${BY_ID[r.displaced].label}" (now unbound).` : "") : "Could not bind that button.");
    render();
  }, true);
}
function setMsg(t) { const m = modalEl && modalEl.querySelector("#haKeysMsg"); if (m) m.textContent = t || ""; }
const TABS = [["controls", "Controls"], ["audio", "Audio"], ["graphics", "Graphics"]];
let activeTab = "controls";
const VOL_ROWS = [
  ["explosions", "Explosions", "bombs and impacts", "explode"],
  ["engines", "Engines", "your engine and other aircraft", null],
  ["radar", "Radar", "lock / seeker tones", null],
  ["warnings", "Warnings", "missile alarm, stall buffet", null],
  ["weapons", "Guns & missiles", "gunfire, missile launch and rocket motors", "cannon"],
  ["effects", "Effects", "sonic boom, gear, flaps, hits, wind, rain, thunder", "gear_down"]
];
function render() {
  const list = modalEl.querySelector("#haKeysList");
  const tabsEl = modalEl.querySelector("#haTabs");
  tabsEl.innerHTML = TABS.filter((tb) => tb[0] !== "audio" || audio).map((tb) => `<button class="tab${tb[0] === activeTab ? " on" : ""}" data-t="${tb[0]}" type="button">${tb[1]}</button>`).join("");
  for (const el of tabsEl.querySelectorAll(".tab")) el.addEventListener("click", () => { activeTab = el.dataset.t; captureTarget = null; setMsg(""); render(); });
  const sub = modalEl.querySelector("#haKeysSub"), mouse = modalEl.querySelector("#haKeysMouse"), reset = modalEl.querySelector("#haKeysReset");
  reset.style.display = activeTab === "graphics" ? "none" : "";
  if (activeTab === "audio") {
    sub.textContent = "The master slider scales the whole mix and never changes the individual sliders below it.";
    mouse.textContent = "";
    const v = audio.get();
    let html = "";
    const row = (id, name, desc, test, cls) => `<div class="vrow ${cls || ""}"><div class="nm">${name}<span class="ds">${desc}</span></div><input type="range" min="0" max="100" step="1" value="${Math.round((v[id] == null ? 1 : v[id]) * 100)}" data-v="${id}"><div class="pc" data-p="${id}">${Math.round((v[id] == null ? 1 : v[id]) * 100)}%</div>${test ? `<button class="t" type="button" data-test="${test}">Test</button>` : `<span style="flex:0 0 46px"></span>`}</div>`;
    html += row("master", "Master volume", "all sounds at once", null, "master");
    for (const r of VOL_ROWS) html += row(r[0], r[1], r[2], r[3]);
    list.innerHTML = html;
    for (const el of list.querySelectorAll("input[type=range]")) {
      el.addEventListener("input", () => { audio.set(el.dataset.v, el.value / 100); const pc = list.querySelector(`[data-p="${el.dataset.v}"]`); if (pc) pc.textContent = el.value + "%"; });
    }
    for (const el of list.querySelectorAll("button.t")) el.addEventListener("click", () => { if (audio.test) audio.test(el.dataset.test); });
    return;
  }
  if (activeTab === "graphics") {
    sub.textContent = "";
    mouse.textContent = "";
    let html = "";
    if (gfx) {
      const can = Boolean(gfx.canChange && gfx.canChange());
      html += `<h3>Graphics</h3><div class="row"><div class="nm">Graphics quality</div><select class="gfx" id="haGfxSel"${can ? "" : " disabled"}>` +
        gfx.options.map((o) => `<option value="${o.id}"${o.id === gfx.current ? " selected" : ""}>${o.name}</option>`).join("") + `</select></div>` +
        `<div class="gfxnote">${can ? "Changing it reloads the page (you will sign in again)." : "Can only be changed in the hangar (not during a match)."}</div>`;
    }
    list.innerHTML = html;
    const gs = list.querySelector("#haGfxSel");
    if (gs) gs.addEventListener("change", () => { if (gfx && gfx.canChange && gfx.canChange() && gs.value !== gfx.current) { toggleKeybinds(false); gfx.onChange(gs.value); } else render(); });
    return;
  }
  sub.innerHTML = "Click a key box, then press the new key. <b>Esc</b> cancels · <b>Backspace</b> clears. Shift / Ctrl / Alt can't be used (they can close or freeze the page).";
  mouse.textContent = "Mouse (fixed): move = aim · left click = guns · wheel scroll = throttle. Free look (and any other action) can be bound to the right / wheel / side mouse buttons: click a box, then press the key or mouse button.";
  let html = `<h3>Naval view</h3><div class="row"><div class="nm">Zoom mode (Shift / right mouse button)</div><select class="gfx" id="haZoomMode"><option value="toggle"${getOption("zoomMode", "toggle") !== "hold" ? " selected" : ""}>Toggle (press to zoom, press again to leave)</option><option value="hold"${getOption("zoomMode", "toggle") === "hold" ? " selected" : ""}>Hold (zoomed while pressed)</option></select></div>`, group = "";
  for (const a of ACTIONS) {
    if (a.group !== group) { group = a.group; html += `<h3>${group}</h3>`; }
    const b = bindings[a.id] || [];
    html += `<div class="row"><div class="nm">${a.label}</div>` + [0, 1].map((s) => {
      const code = b[s] || "";
      const cap = captureTarget && captureTarget.id === a.id && captureTarget.slot === s;
      return `<button class="k${cap ? " cap" : ""}${code ? "" : " empty"}" data-a="${a.id}" data-s="${s}" type="button">${cap ? "press key / mouse btn…" : (code ? codeLabel(code) : "—")}</button>`;
    }).join("") + `</div>`;
  }
  list.innerHTML = html;
  const zm = list.querySelector("#haZoomMode");
  if (zm) zm.addEventListener("change", () => { setOption("zoomMode", zm.value === "hold" ? "hold" : "toggle"); setMsg("Zoom mode: " + (zm.value === "hold" ? "hold" : "toggle") + "."); });
  for (const el of list.querySelectorAll("button.k")) {
    el.addEventListener("click", () => { captureTarget = { id: el.dataset.a, slot: +el.dataset.s }; setMsg(""); render(); });
  }
}
function onCaptureKey(e) {
  if (!openFlag) return;
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || (e.target.tagName === "SELECT" && !captureTarget && e.key !== "Escape"))) return;
  e.stopPropagation();
  const code = codeOf(e);
  if (!captureTarget) { if (e.key === "Escape") toggleKeybinds(false); e.preventDefault(); return; }
  e.preventDefault();
  if (e.key === "Escape") { captureTarget = null; setMsg(""); render(); return; }
  if (e.key === "Backspace" || e.key === "Delete") { clearBinding(captureTarget.id, captureTarget.slot); captureTarget = null; setMsg("Cleared."); render(); return; }
  if (isForbiddenCode(code)) { setMsg("That key can't be used (Shift / Ctrl / Alt / Esc / Tab / F-keys are reserved)."); return; }
  const r = setBinding(captureTarget.id, captureTarget.slot, code);
  captureTarget = null;
  setMsg(r.ok ? (r.displaced ? `${codeLabel(code)} moved here from "${BY_ID[r.displaced].label}" (now unbound).` : "") : "Could not bind that key.");
  render();
}
export function toggleKeybinds(force) {
  if (!modalEl) buildModal();
  const next = typeof force === "boolean" ? force : !openFlag;
  openFlag = next; captureTarget = null;
  modalEl.style.display = next ? "flex" : "none";
  if (next) { setMsg(""); render(); try { modalEl.querySelector(".box").scrollTop = 0; } catch (e) {} try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {} }
  window.dispatchEvent(new CustomEvent("ha-keys-modal", { detail: next }));
}
let audio = null;  // { get():{master,explosions,engines,radar,warnings,weapons,effects}, set(cat, 0..1), reset(), test(kind) } — supplied by the game
let gfx = null;   // { options:[{id,name}], current, canChange():bool, onChange(id) } — supplied by the game (graphics quality lives here, editable in the hangar only)
export function installKeybindsUi(opts) { if (opts && opts.graphics) gfx = opts.graphics; if (opts && opts.audio) audio = opts.audio; if (!modalEl) buildModal(); }
/** moves the ⚙ button into a toolbar (hangar header / match HUD); null puts it back to the fixed top-right corner */
export function dockKeysButton(container, first = false) {
  if (!modalEl) buildModal();
  const btn = document.getElementById("haKeysBtn"); if (!btn) return;
  if (container) {
    btn.classList.add("docked", "btn", "btn-sm");
    if (first && container.firstChild) container.insertBefore(btn, container.firstChild); else container.appendChild(btn);
  } else {
    btn.classList.remove("docked", "btn", "btn-sm");
    document.body.appendChild(btn);
  }
}
