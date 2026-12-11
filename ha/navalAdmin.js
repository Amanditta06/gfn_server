// =========================================================================
// ha/navalAdmin.js — HEAVY AIR Naval: REDEEM CODE window (every player) + DEV ADMIN window (create / delete NAVAL redeem codes).
// Mirrors the aircraft's redeem / admin panel, but the rewards are naval: Silver, research XP for a nation, a ship, a skin, a payload item.
// Self-contained DOM (built on first use, own CSS); messages: nv_redeem -> nv_redeem_result, nv_admin_codes / nv_admin_create_code / nv_admin_delete_code -> nv_admin_state.
// =========================================================================
import { SHIPS, SHIP_LIST, SHIP_NATIONS } from "./ships.js";
import { SHIP_SKINS } from "./shipSkins.js";
import { listShipItems } from "./shipItems.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NAT_LABEL = { usa: "🇺🇸 USA", germany: "🇩🇪 Germany", ussr: "🇷🇺 USSR", britain: "🇬🇧 Britain", japan: "🇯🇵 Japan", china: "🇨🇳 China" };
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

const CSS = `
#nvRedeem,#nvAdmin{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(5,9,17,.8);backdrop-filter:blur(5px);font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0}
#nvRedeem.hidden,#nvAdmin.hidden{display:none}
.nva-win{background:rgba(10,16,28,.97);border:1px solid rgba(148,163,184,.4);border-radius:12px;box-shadow:0 24px 80px rgba(0,0,0,.7);display:flex;flex-direction:column;max-width:96vw;max-height:94vh;overflow:hidden}
.nva-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 16px;border-bottom:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.95)}
.nva-title{font-weight:900;letter-spacing:.07em;font-size:1rem}
.nva-body{padding:14px 16px;display:flex;flex-direction:column;gap:12px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#475569 transparent}
.nva-box{background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.25);border-radius:9px;padding:11px;display:flex;flex-direction:column;gap:9px}
.nva-row{display:grid;gap:8px}
.nva-lab{font-size:.64rem;font-weight:800;letter-spacing:.05em;color:#94a3b8;margin-bottom:3px;text-transform:uppercase}
.nva-in,.nva-sel{width:100%;box-sizing:border-box;font:inherit;font-size:.78rem;padding:7px 9px;border-radius:6px;background:rgba(2,6,14,.9);color:#f1f5f9;border:1px solid rgba(148,163,184,.4);outline:none}
.nva-in:focus,.nva-sel:focus{border-color:#38bdf8}
.nva-mono{font-family:Consolas,Menlo,monospace}
.nva-btn{cursor:pointer;font:inherit;font-weight:800;font-size:.78rem;padding:8px 14px;border-radius:7px;border:1px solid rgba(148,163,184,.4);color:#e2e8f0;background:rgba(30,41,59,.95)}
.nva-btn:hover{filter:brightness(1.25)}
.nva-btn.green{background:linear-gradient(180deg,#16a34a,#166534);border-color:#4ade80;color:#fff}
.nva-btn.red{background:linear-gradient(180deg,#dc2626,#991b1b);border-color:#f87171;color:#fff}
.nva-btn.sm{padding:4px 9px;font-size:.68rem}
.nva-fb{font-size:.78rem;font-weight:800;padding:8px 10px;border-radius:7px;display:none}
.nva-fb.ok{display:block;color:#bbf7d0;background:rgba(22,163,74,.2);border:1px solid rgba(74,222,128,.5)}
.nva-fb.bad{display:block;color:#fecaca;background:rgba(220,38,38,.2);border:1px solid rgba(248,113,113,.5)}
.nva-list{display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto;scrollbar-width:thin}
.nva-code{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;border-radius:7px;background:rgba(2,6,14,.7);border:1px solid rgba(148,163,184,.22);font-size:.72rem}
.nva-code b{color:#fde68a;font-family:Consolas,Menlo,monospace;font-size:.82rem}
.nva-code.exp{opacity:.55}
.nva-muted{color:#94a3b8}
`;

export function createNavalAdmin(deps) {
  const D = deps || {};
  let built = false, redeemEl = null, adminEl = null, adminState = [];
  const send = (o) => { try { return D.send && D.send(o); } catch (e) { return false; } };
  const stopKeys = (el) => { el.addEventListener("keydown", (e) => e.stopPropagation()); el.addEventListener("keyup", (e) => e.stopPropagation()); };

  function shipOptions(withNone, noneLabel) {
    const list = SHIP_LIST.slice().sort((a, b) => SHIP_NATIONS.indexOf(a.nation) - SHIP_NATIONS.indexOf(b.nation) || a.tier - b.tier || a.stepIdx - b.stepIdx);
    return `<option value="">${esc(noneLabel || "— none —")}</option>` + list.map((d) => `<option value="${esc(d.id)}">${esc((NAT_LABEL[d.nation] || d.nation).split(" ")[0])} T-${ROMAN[d.tier] || d.tier} ${esc(d.name)}${d.premium ? " ★" : ""}</option>`).join("");
  }

  function build() {
    if (built) return; built = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

    redeemEl = document.createElement("div"); redeemEl.id = "nvRedeem"; redeemEl.className = "hidden";
    redeemEl.innerHTML = `<div class="nva-win" style="width:430px">
      <div class="nva-head"><span class="nva-title" style="color:#4ade80">🎁 REDEEM CODE</span><button class="nva-btn red sm" id="nvRdClose">✕ Close</button></div>
      <div class="nva-body">
        <div class="nva-muted" style="font-size:.74rem">Enter a code to receive naval rewards: Silver, research XP, ships, skins or payload items. Each code works once per account.</div>
        <input id="nvRdInput" class="nva-in nva-mono" type="text" maxlength="24" placeholder="CODE" autocomplete="off" spellcheck="false" style="text-transform:uppercase;font-size:1rem;letter-spacing:.12em;text-align:center">
        <div id="nvRdFb" class="nva-fb"></div>
        <button id="nvRdGo" class="nva-btn green" style="width:100%">REDEEM</button>
      </div></div>`;
    document.body.appendChild(redeemEl);
    const inp = redeemEl.querySelector("#nvRdInput"); stopKeys(inp);
    redeemEl.querySelector("#nvRdClose").onclick = () => closeRedeem();
    redeemEl.querySelector("#nvRdGo").onclick = () => { const c = (inp.value || "").trim().toUpperCase(); if (c) send({ type: "nv_redeem", code: c }); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") redeemEl.querySelector("#nvRdGo").click(); else if (e.key === "Escape") closeRedeem(); });
    redeemEl.addEventListener("mousedown", (e) => { if (e.target === redeemEl) closeRedeem(); });

    adminEl = document.createElement("div"); adminEl.id = "nvAdmin"; adminEl.className = "hidden";
    const nat = `<option value="active">Active ship's nation</option>` + SHIP_NATIONS.map((n) => `<option value="${n}">${esc(NAT_LABEL[n] || n)}</option>`).join("");
    adminEl.innerHTML = `<div class="nva-win" style="width:860px">
      <div class="nva-head"><span class="nva-title" style="color:#f87171">🛡️ NAVAL ADMIN — REDEEM CODES</span><span><button class="nva-btn sm" id="nvAdRefresh">🔄 Refresh</button> <button class="nva-btn red sm" id="nvAdClose">✕ Close</button></span></div>
      <div class="nva-body">
        <div class="nva-box">
          <div style="font-weight:900;font-size:.82rem;color:#4ade80">🎁 CREATE NAVAL REDEEM CODE (TEMPORARY OR PERMANENT)</div>
          <div class="nva-row" style="grid-template-columns:1.2fr 1fr 1fr 1fr">
            <div><div class="nva-lab">Code name</div><input id="nvAdCode" class="nva-in nva-mono" type="text" maxlength="24" placeholder="e.g. FLEET2026" style="text-transform:uppercase"></div>
            <div><div class="nva-lab">Expires (min • 0 = perm)</div><input id="nvAdMin" class="nva-in nva-mono" type="number" min="0" value="0"></div>
            <div><div class="nva-lab">Expiry preset</div><select id="nvAdPreset" class="nva-sel"><option value="0">Permanent</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="1440">24 hours</option><option value="10080">7 days</option><option value="43200">30 days</option></select></div>
            <div><div class="nva-lab">Max uses (0 = unlimited)</div><input id="nvAdUses" class="nva-in nva-mono" type="number" min="0" value="0"></div>
          </div>
          <div class="nva-row" style="grid-template-columns:1fr 1fr 1fr">
            <div><div class="nva-lab">Silver reward</div><input id="nvAdSilver" class="nva-in nva-mono" type="number" min="0" value="0"></div>
            <div><div class="nva-lab">Research XP reward</div><input id="nvAdXp" class="nva-in nva-mono" type="number" min="0" value="0"></div>
            <div><div class="nva-lab">XP target nation</div><select id="nvAdNation" class="nva-sel">${nat}</select></div>
          </div>
          <div class="nva-row" style="grid-template-columns:1fr">
            <div><div class="nva-lab">Grant ship (premiums included • duplicate → Silver refund)</div><select id="nvAdShip" class="nva-sel">${shipOptions(true, "— no ship —")}</select></div>
          </div>
          <div class="nva-row" style="grid-template-columns:1fr 1fr">
            <div><div class="nva-lab">Grant skin — for ship</div><select id="nvAdSkinShip" class="nva-sel">${shipOptions(true, "— no skin —")}</select></div>
            <div><div class="nva-lab">Skin</div><select id="nvAdSkin" class="nva-sel">${SHIP_SKINS.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join("")}</select></div>
          </div>
          <div class="nva-row" style="grid-template-columns:1fr 1fr">
            <div><div class="nva-lab">Grant payload item — for ship</div><select id="nvAdItemShip" class="nva-sel">${shipOptions(true, "— no item —")}</select></div>
            <div><div class="nva-lab">Item (ammo / torpedo / missile / radar / module)</div><select id="nvAdItem" class="nva-sel"><option value="">—</option></select></div>
          </div>
          <div id="nvAdFb" class="nva-fb"></div>
          <button id="nvAdCreate" class="nva-btn green" style="width:100%">+ Create naval redeem code</button>
        </div>
        <div class="nva-box"><div style="font-weight:900;font-size:.78rem;color:#fbbf24">ACTIVE &amp; SAVED NAVAL CODES</div><div id="nvAdList" class="nva-list"></div></div>
      </div></div>`;
    document.body.appendChild(adminEl);
    for (const el of adminEl.querySelectorAll("input")) stopKeys(el);
    const $ = (id) => adminEl.querySelector("#" + id);
    $("nvAdClose").onclick = () => closeAdmin();
    $("nvAdRefresh").onclick = () => send({ type: "nv_admin_codes" });
    adminEl.addEventListener("mousedown", (e) => { if (e.target === adminEl) closeAdmin(); });
    $("nvAdPreset").onchange = (e) => { $("nvAdMin").value = e.target.value; };
    $("nvAdItemShip").onchange = (e) => fillItems(e.target.value);
    $("nvAdCreate").onclick = () => {
      const skinShip = $("nvAdSkinShip").value, itemShip = $("nvAdItemShip").value, itemKey = $("nvAdItem").value;
      send({
        type: "nv_admin_create_code", code: ($("nvAdCode").value || "").trim().toUpperCase(),
        durationMin: Number($("nvAdMin").value) || 0, maxUses: Number($("nvAdUses").value) || 0,
        silver: Number($("nvAdSilver").value) || 0, xp: Number($("nvAdXp").value) || 0, xpNation: $("nvAdNation").value,
        shipId: $("nvAdShip").value || null,
        skinKey: skinShip ? `${skinShip}|${$("nvAdSkin").value}` : null,
        itemKey: itemShip && itemKey ? `${itemShip}|${itemKey}` : null
      });
    };
    window.addEventListener("keydown", (e) => { if (e.code === "Escape") { if (adminEl && !adminEl.classList.contains("hidden")) closeAdmin(); else if (redeemEl && !redeemEl.classList.contains("hidden")) closeRedeem(); } });
  }

  function fillItems(shipId) {
    const sel = adminEl.querySelector("#nvAdItem"); const d = SHIPS[shipId];
    if (!d) { sel.innerHTML = `<option value="">—</option>`; return; }
    let items = []; try { items = listShipItems(d).filter((it) => !it.isDefault); } catch (e) { items = []; }
    sel.innerHTML = items.length ? items.map((it) => `<option value="${esc(it.key)}">${esc(it.name)}</option>`).join("") : `<option value="">(no payload items)</option>`;
  }

  function openRedeem() {
    build();
    const fb = redeemEl.querySelector("#nvRdFb"); fb.className = "nva-fb"; fb.textContent = "";
    const inp = redeemEl.querySelector("#nvRdInput"); inp.value = "";
    redeemEl.classList.remove("hidden"); setTimeout(() => { try { inp.focus(); } catch (e) { /* ignore */ } }, 30);
  }
  function closeRedeem() { if (redeemEl) redeemEl.classList.add("hidden"); }
  function openAdmin() { build(); adminEl.classList.remove("hidden"); send({ type: "nv_admin_codes" }); }
  function closeAdmin() { if (adminEl) adminEl.classList.add("hidden"); }

  function renderList() {
    if (!adminEl) return;
    const box = adminEl.querySelector("#nvAdList");
    if (!adminState.length) { box.innerHTML = `<div class="nva-muted" style="font-size:.74rem">No naval codes yet.</div>`; return; }
    box.innerHTML = adminState.map((c) => {
      const rw = [];
      if (c.silver > 0) rw.push(`${c.silver.toLocaleString("en-US")} Silver`);
      if (c.xp > 0) rw.push(`${c.xp.toLocaleString("en-US")} XP (${c.xpNation === "active" ? "active nation" : c.xpNation})`);
      if (c.shipId && SHIPS[c.shipId]) rw.push(`Ship: ${SHIPS[c.shipId].name}`);
      if (c.skinKey) { const [a, b] = c.skinKey.split("|"); const k = SHIP_SKINS.find((x) => x.id === b); rw.push(`Skin: ${k ? k.name : b} (${SHIPS[a] ? SHIPS[a].name : a})`); }
      if (c.itemKey) { const i = c.itemKey.indexOf("|"), a = c.itemKey.slice(0, i), key = c.itemKey.slice(i + 1); let nm = key; try { const it = SHIPS[a] && listShipItems(SHIPS[a]).find((x) => x.key === key); if (it) nm = it.name; } catch (e) { /* ignore */ } rw.push(`Item: ${nm} (${SHIPS[a] ? SHIPS[a].name : a})`); }
      return `<div class="nva-code${c.expired ? " exp" : ""}"><div><b>${esc(c.code)}</b> <span class="nva-muted">• ${esc(c.expired ? "EXPIRED" : c.left)} • used ${c.usedCount || 0}${c.maxUses > 0 ? "/" + c.maxUses : ""}</span><div class="nva-muted" style="margin-top:2px">${esc(rw.join(" • ") || "—")}</div></div><button class="nva-btn red sm" data-del="${esc(c.code)}">Delete</button></div>`;
    }).join("");
    for (const b of box.querySelectorAll("[data-del]")) b.onclick = () => send({ type: "nv_admin_delete_code", code: b.dataset.del });
  }

  return {
    openRedeem, openAdmin, closeRedeem, closeAdmin,
    onMessage(msg) {
      if (msg.type === "nv_redeem_result") {
        build(); const fb = redeemEl.querySelector("#nvRdFb"); fb.className = "nva-fb " + (msg.ok ? "ok" : "bad"); fb.textContent = (msg.ok ? "✔ " : "✖ ") + (msg.message || "");
        if (msg.ok) redeemEl.querySelector("#nvRdInput").value = "";
        return true;
      }
      if (msg.type === "nv_admin_state") { build(); adminState = Array.isArray(msg.codes) ? msg.codes : []; renderList(); return true; }
      return false;
    }
  };
}
