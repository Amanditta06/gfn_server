// =========================================================================
// ha/navalYard.js — HEAVY AIR Naval Mode: SHIPYARD (the naval twin of the aircraft hangar, same organisation)
//   top bar (TECH TREE, theatre, PvP / bots)  •  selected-ship card with the active research (left)  •  PAYLOAD & equipment panel (right)
//   •  "MY SHIPYARD" dock with nation / tier / class filters  •  Tech-tree window (I–X, by class)  •  Payload window (presets / custom loadout / items)
// Pure DOM + its own small THREE preview (own renderer and scene: it never touches the aircraft hangar or the match world).
// Everything is built from SHIP_CLASSES / SHIP_TIERS / the item list of each ship, so a new class, tier or shell type shows up here by itself.
// =========================================================================
import * as THREE from "three";
import { SHIPS, SHIP_LIST, SHIP_CLASSES, SHIP_TIERS, SHIP_TIER_ERA, NAVAL_CONFIG, getTelegraphSteps, shipVariant } from "./ships.js";
import { refitSlots, variantDef } from "./shipRefits.js";
import { buildShipModel } from "./shipModels.js";
import { createPort } from "./navalPort.js";
import { SHIP_SKINS, SKIN_BY_ID, skinPrice } from "./shipSkins.js";
import { applyShipSkin, tickShipSkins } from "./shipSkinPaint.js";
import { FLAG_BY_CODE, searchFlags, drawFlag, isFlagCode } from "./shipFlags.js";
import { addShipFlag, tickShipFlags } from "./shipFlagMesh.js";
import { TIME_LIST } from "./catalog.js";
import { listShipItems, ammoGroups, defaultLoadout, sanitizeLoadout, isShipItemOwned, isShipItemUnlocked, itemKey, AMMO_TYPES, MAX_AMMO_PER_GROUP, SHIP_ITEM_XP_SHARE } from "./shipItems.js";

const NATIONS = [
  { id: "usa", label: "USA", flag: "🇺🇸" }, { id: "germany", label: "Germany", flag: "🇩🇪" }, { id: "ussr", label: "USSR", flag: "🇷🇺" },
  { id: "britain", label: "Britain", flag: "🇬🇧" }, { id: "japan", label: "Japan", flag: "🇯🇵" }, { id: "china", label: "China", flag: "🇨🇳" }
];
const ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X" };
// classes that are not in the game yet: the columns / tabs exist (disabled) so the layout does not change when they arrive
const FUTURE_CLASSES = [{ id: "bb", label: "Battleships", short: "BB" }, { id: "cv", label: "Carriers", short: "CV" }, { id: "ss", label: "Submarines", short: "SS" }];
const KIND_LABEL = { refit: "REFIT", ammo: "SHELLS", torp: "TORPEDO", asm: "MISSILE", radar: "RADAR", mod: "MODULE" };

const CSS = `
#haYard{position:fixed;inset:0;z-index:21;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;background:#06101c;display:flex;flex-direction:column;justify-content:space-between;padding:34px 14px 10px;gap:8px;box-sizing:border-box;user-select:none;pointer-events:none}
#haYard.hidden{display:none!important}
#haYard canvas.ny-view{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;pointer-events:auto}
#haYard canvas.ny-view:active{cursor:grabbing}
#haYard .ny-i{pointer-events:auto}
#haYard .glass,#nyTree .glass{background:rgba(11,18,30,.86);border:1px solid rgba(148,163,184,.24);backdrop-filter:blur(7px);border-radius:10px}
#haYard .ny-top{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;flex-wrap:wrap}
#haYard .ny-brand{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
#haYard .ny-logo{font-size:1.12rem;font-weight:900;letter-spacing:.1em;color:#38bdf8}
.ny-badge{display:inline-flex;align-items:center;font-size:.7rem;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap;background:rgba(148,163,184,.2);color:#cbd5e1;border:1px solid rgba(148,163,184,.35)}
.ny-badge.amber{background:rgba(245,158,11,.22);color:#fbbf24;border-color:rgba(251,191,36,.45)}
.ny-badge.blue{background:rgba(59,130,246,.22);color:#60a5fa;border-color:rgba(96,165,250,.45)}
.ny-badge.cyan{background:rgba(6,182,212,.22);color:#22d3ee;border-color:rgba(34,211,238,.5)}
.ny-badge.green{background:rgba(34,197,94,.22);color:#4ade80;border-color:rgba(74,222,128,.45)}
.ny-badge.red{background:rgba(239,68,68,.22);color:#f87171;border-color:rgba(248,113,113,.45)}
.ny-badge.gold{background:linear-gradient(90deg,rgba(245,158,11,.34),rgba(234,179,8,.22));color:#fde68a;border-color:#f59e0b}
.ny-btn{cursor:pointer;font:inherit;font-size:.76rem;font-weight:800;letter-spacing:.03em;padding:7px 12px;border-radius:7px;color:#e2e8f0;background:rgba(30,41,59,.9);border:1px solid rgba(148,163,184,.4);transition:filter .12s,transform .1s}
.ny-btn:hover:not(:disabled){filter:brightness(1.25);transform:translateY(-1px)}
.ny-btn:disabled{opacity:.45;cursor:not-allowed}
.ny-btn.sm{padding:4px 9px;font-size:.69rem}.ny-btn.xs{padding:2px 7px;font-size:.64rem}
.ny-btn.blue{background:linear-gradient(180deg,#0ea5e9,#0369a1);border-color:#38bdf8;color:#fff}
.ny-btn.green{background:linear-gradient(180deg,#16a34a,#166534);border-color:#4ade80;color:#fff}
.ny-btn.amber{background:linear-gradient(180deg,#f59e0b,#b45309);border-color:#fbbf24;color:#111}
.ny-btn.red{background:linear-gradient(180deg,#dc2626,#991b1b);border-color:#f87171;color:#fff}
.ny-btn.mode{border-color:#f59e0b;color:#fbbf24}
.ny-sel{font:inherit;font-size:.75rem;font-weight:700;padding:7px 10px;border-radius:6px;background:rgba(15,23,42,.95);color:#f8fafc;border:1px solid rgba(148,163,184,.38);outline:none}
#haYard .sq-code{display:flex;align-items:center;gap:5px;background:rgba(15,23,42,.92);border:1px solid rgba(56,189,248,.35);border-radius:6px;padding:5px 8px}
#haYard .sq-code-val{flex:1;font-size:.86rem;font-weight:900;letter-spacing:.14em;color:#38bdf8}
#haYard .sq-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px;border-radius:6px;background:rgba(15,23,42,.78);border:1px solid rgba(148,163,184,.2);font-size:.7rem}
#haYard .sq-in{flex:1;min-width:0;padding:5px 8px;border-radius:5px;border:1px solid rgba(148,163,184,.35);background:rgba(15,23,42,.92);color:#f8fafc;font:inherit;font-size:.74rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;outline:none;user-select:text;pointer-events:auto}
#haYard .sq-in:focus{border-color:#38bdf8}
#haYard .ny-ctl{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
#haYard .ny-queue{width:100%;display:none;align-items:center;justify-content:space-between;padding-top:8px;border-top:1px solid rgba(148,163,184,.2);gap:8px;flex-wrap:wrap;font-size:.78rem;font-weight:800}
#haYard .ny-queue.on{display:flex}
#haYard .ny-mid{flex:1;display:flex;justify-content:space-between;align-items:stretch;gap:12px;min-height:0;pointer-events:none}
#haYard .ny-card{width:320px;max-width:90vw;max-height:100%;overflow-y:auto;padding:11px 13px;display:flex;flex-direction:column;gap:7px;align-self:flex-start;scrollbar-width:thin;scrollbar-color:#475569 transparent}
#haYard .ny-rcol{width:326px;max-width:90vw;max-height:100%;display:flex;flex-direction:column;gap:8px;min-height:0;pointer-events:none}
#haYard .ny-side{padding:10px 12px;display:flex;flex-direction:column;gap:7px;overflow-y:auto;max-height:100%;scrollbar-width:thin;scrollbar-color:#475569 transparent}
#haYard .ny-name{font-size:1rem;font-weight:900;color:#f8fafc;line-height:1.15}
.ny-muted{color:#94a3b8}.ny-mono{font-variant-numeric:tabular-nums}
#haYard .ny-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:.70rem}
#haYard .ny-grid div{display:flex;justify-content:space-between;border-bottom:1px solid rgba(148,163,184,.14);padding-bottom:2px}
#haYard .ny-grid b{color:#f1f5f9}
.ny-track{width:100%;height:6px;background:rgba(15,23,42,.9);border-radius:99px;overflow:hidden;border:1px solid rgba(148,163,184,.2)}
.ny-track i{display:block;height:100%;background:#38bdf8}
.ny-box{background:rgba(15,23,42,.75);border:1px solid rgba(56,189,248,.32);border-radius:6px;padding:7px 9px}
.ny-title{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:.74rem;font-weight:900;letter-spacing:.08em;color:#fbbf24}
.ny-line{font-size:.7rem;line-height:1.35;color:#cbd5e1}
.ny-pro{color:#86efac}.ny-con{color:#fca5a5}
#haYard .ny-dock{padding:9px 12px;display:flex;flex-direction:column;gap:7px;pointer-events:auto}
#haYard .ny-filters{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
#haYard .ny-fg{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.ny-chip{cursor:pointer;font-size:.68rem;font-weight:800;padding:3px 8px;border-radius:6px;background:rgba(30,41,59,.85);border:1px solid rgba(148,163,184,.28);color:#cbd5e1}
.ny-chip.on{background:rgba(14,165,233,.30);border-color:#38bdf8;color:#fff}
.ny-chip.off{opacity:.38;cursor:not-allowed;border-style:dashed}
#nyStrip{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin;scrollbar-color:#475569 transparent;min-height:58px}
.ny-own{flex:0 0 190px;padding:7px 9px;border-radius:8px;background:rgba(15,23,42,.88);border:1px solid rgba(148,163,184,.28);cursor:pointer;transition:all .14s ease;display:flex;flex-direction:column;gap:4px}
.ny-own:hover{border-color:#93c5fd;background:rgba(30,41,59,.94)}
.ny-own.equipped{border-color:#fbbf24;background:rgba(245,158,11,.16);box-shadow:0 0 0 1px rgba(251,191,36,.55) inset}
.ny-own.preview{border-color:#38bdf8}
.ny-own.broken{border-color:#ef4444;background:rgba(127,29,29,.35)}
.ny-own .a{font-size:.62rem;font-weight:900;color:#fbbf24;letter-spacing:.1em}.ny-own .b{font-size:.76rem;font-weight:800;color:#f1f5f9;line-height:1.15}.ny-own .c{font-size:.62rem;color:#94a3b8}
#haYard .ny-hint{position:absolute;left:50%;bottom:132px;transform:translateX(-50%);font-size:.68rem;color:#94a3b8;pointer-events:none;text-shadow:0 1px 2px #000}
#haYard .ny-load{position:absolute;inset:0;z-index:5;display:none;align-items:center;justify-content:center;flex-direction:column;gap:10px;background:rgba(3,8,16,.88);font-weight:900;letter-spacing:.12em;color:#7dd3fc;pointer-events:auto}
#haYard .ny-load.on{display:flex}
/* ---- tech tree window ---- */
#nyTree,#nyPay{position:fixed;inset:0;z-index:40;background:rgba(5,9,17,.84);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:14px;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0}
#nyPay{z-index:70;background:transparent;backdrop-filter:none;pointer-events:none;justify-content:flex-end;align-items:stretch;padding:12px 14px}
#nyPay .pm-card{pointer-events:auto}
#haYard.pay-open .ny-top,#haYard.pay-open .ny-mid,#haYard.pay-open .ny-dock{visibility:hidden}
#nyPay .pm-fit{border-color:rgba(250,204,21,.45);background:rgba(40,32,8,.45)}
#nyPay .pm-fit .ln{font-size:.7rem;line-height:1.35;color:#e2e8f0}
#nyPay .pm-fit .ln b{color:#fde68a}
#nyPay .pm-sv{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
#nyPay .pm-name{width:100%;box-sizing:border-box;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,.45);border-radius:6px;padding:6px 8px;font:inherit;font-size:.76rem;outline:none}
#nyPay .pm-name:focus{border-color:#38bdf8}
#nyPay .pm-miss{font-size:.66rem;color:#fca5a5;font-weight:700}
#nyPay .pm-flash{color:#4ade80!important;font-weight:800}
#nyTree.hidden,#nyPay.hidden{display:none}
#nyTree .tt-win{width:1380px;max-width:97vw;height:91vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,.78)}
#nyTree .tt-head{padding:11px 16px;border-bottom:1px solid rgba(148,163,184,.22);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:rgba(15,23,42,.94)}
#nyTree .tt-sub{padding:7px 16px;font-size:.73rem;background:rgba(15,23,42,.65);border-bottom:1px solid rgba(148,163,184,.16);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
#nyTree .tt-body{flex:1;overflow:auto;padding:14px 16px 26px;display:grid;gap:12px;align-items:start;scrollbar-width:thin;scrollbar-color:#475569 transparent;grid-template-columns:repeat(4,minmax(150px,1fr))}
#nyTree .tt-col{display:flex;flex-direction:column;gap:8px;min-width:0}
#nyTree .tt-ch{text-align:center;padding:8px;border-radius:7px;font-size:.76rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;background:rgba(30,41,59,.88);border:1px solid rgba(148,163,184,.26)}
#nyTree .tt-ch.soon{opacity:.45;border-style:dashed}
#nyTree .tt-era{text-align:center;font-size:.62rem;font-weight:900;letter-spacing:.1em;text-transform:uppercase;padding:4px 8px;border-radius:5px;color:#38bdf8;background:rgba(14,116,144,.24);border:1px dashed rgba(56,189,248,.5)}
#nyTree .tt-arrow{text-align:center;font-size:.78rem;color:#64748b;line-height:.85;margin:-4px 0}
#nyTree .tt-node{cursor:pointer;padding:9px 10px;border-radius:8px;background:rgba(15,23,42,.92);border:1px solid rgba(148,163,184,.26);display:flex;flex-direction:column;gap:5px;transition:transform .12s ease,border-color .12s ease}
#nyTree .tt-sk{font-size:.6rem;font-weight:800;letter-spacing:.05em;color:#c4b5fd}
#nyTree .tt-node:hover{transform:translateY(-1px);border-color:#93c5fd}
#nyTree .tt-node.owned{border-color:rgba(74,222,128,.52);background:rgba(20,46,34,.55)}
#nyTree .tt-node.sel{border-color:#fbbf24;box-shadow:0 0 0 1px #fbbf24 inset}
#nyTree .tt-node.broken{border-color:#ef4444;background:rgba(100,22,22,.5)}
#nyTree .tt-node.research{border-color:#38bdf8;background:rgba(14,48,74,.62)}
#nyTree .tt-node.buy{border-color:#f59e0b;background:rgba(66,42,14,.58)}
#nyTree .tt-node.locked{opacity:.62}
#nyTree .tt-node.pick{outline:2px solid #fff3}
#nyTree .tt-node .t{font-size:.6rem;font-weight:900;color:#fbbf24;letter-spacing:.1em;display:flex;justify-content:space-between}
#nyTree .tt-node .n{font-size:.78rem;font-weight:800;color:#f1f5f9;line-height:1.15}
#nyTree .tt-node .tt-sel{align-self:flex-start;margin-top:2px}#nyTree .tt-node .tt-sel-ok{align-self:flex-start;margin-top:2px}
#nyTree .tt-node .s{font-size:.62rem;color:#94a3b8}
#nyTreeHover{position:fixed;z-index:60;width:318px;pointer-events:none;display:none;flex-direction:column;gap:6px;padding:10px 11px;border-radius:10px;background:rgba(11,18,30,.96);border:1px solid rgba(148,163,184,.4);box-shadow:0 14px 40px rgba(0,0,0,.65);font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;font-size:.72rem}
#nyTreeHover .th-img{width:100%;height:132px;border-radius:7px;background:linear-gradient(#2f6fb0,#8fc0e6 55%,#1b6a96 56%,#124a6b);object-fit:cover;display:block}
#nyTreeHover .th-n{font-size:.92rem;font-weight:900;letter-spacing:.02em}
#nyTreeHover .th-b{display:flex;gap:5px;flex-wrap:wrap}
#nyTreeHover .th-g{display:grid;grid-template-columns:1fr 1fr;gap:3px 10px}
#nyTreeHover .th-g span{color:#94a3b8;font-size:.62rem;display:block}#nyTreeHover .th-g b{font-size:.74rem}
#nyTreeHover .th-a{color:#fde68a;font-weight:700;line-height:1.32;font-size:.68rem}
#nyTree .tt-node .tt-act{align-self:flex-start;margin-top:2px}
/* ---- payload window ---- */
#nyPay .pm-card{width:min(1000px,100%);height:100%;max-height:100%;box-sizing:border-box;display:flex;flex-direction:column;min-height:0;background:rgba(8,13,26,.97);border:1px solid rgba(148,163,184,.35);border-radius:12px;box-shadow:0 20px 70px rgba(0,0,0,.65);overflow:hidden}
#nyPay .pm-head{flex:0 0 auto;display:flex;align-items:center;gap:8px 12px;padding:8px 14px;border-bottom:1px solid rgba(148,163,184,.25);flex-wrap:wrap}
#nyPay .pm-title{font-weight:900;letter-spacing:.12em;font-size:.95rem;color:#f8fafc}
#nyPay .pm-body{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:10px 14px;overflow:hidden}
#nyPay .pm-col{display:flex;flex-direction:column;gap:7px;min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;padding-right:4px;scrollbar-width:thin}
#nyPay .pm-h{font-size:.72rem;font-weight:900;letter-spacing:.08em;color:#facc15}
#nyPay select{background:#0f172a;color:#e2e8f0;border:1px solid rgba(148,163,184,.4);border-radius:6px;padding:5px 6px;font-size:.74rem;width:100%}
#nyPay .pm-box{background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.26);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:5px}
#nyPay .pm-box.tgt{border-color:#38bdf8;background:rgba(14,48,74,.5)}
#nyPay .pm-box.own{border-color:rgba(74,222,128,.5)}
#nyPay label.pm-chk{display:flex;align-items:center;gap:7px;font-size:.74rem;font-weight:700}
@media (max-width:900px){#nyPay .pm-body{grid-template-columns:minmax(0,1fr);grid-auto-rows:max-content;overflow-y:auto;align-content:start}#nyPay .pm-col{overflow:visible}}
/* ---- stern flag window ---- */
#nyFlags{position:fixed;z-index:35;right:14px;top:12px;bottom:12px;width:min(430px,calc(100vw - 28px));display:flex;flex-direction:column;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;background:rgba(8,13,26,.96);border:1px solid rgba(148,163,184,.4);border-radius:12px;box-shadow:0 20px 70px rgba(0,0,0,.65)}
#nyFlags.hidden{display:none}
#nyFlags .fl-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid rgba(148,163,184,.25)}
#nyFlags .fl-title{font-weight:900;letter-spacing:.1em;font-size:.86rem;color:#f8fafc}
#nyFlags .fl-top{flex:0 0 auto;padding:10px 12px 8px;display:flex;flex-direction:column;gap:7px;border-bottom:1px solid rgba(148,163,184,.18)}
#nyFlags .fl-note{font-size:.66rem;color:#94a3b8;line-height:1.35}
#nyFlags .fl-cur{display:flex;align-items:center;gap:10px;font-size:.8rem;font-weight:800;color:#f8fafc}
#nyFlags .fl-cur img{width:66px;height:44px;border-radius:4px;border:1px solid rgba(148,163,184,.5);object-fit:cover;background:#1e293b}
#nyFlags .fl-search{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.45);background:rgba(15,23,42,.9);color:#f8fafc;font:inherit;font-size:.84rem;outline:none}
#nyFlags .fl-search:focus{border-color:#38bdf8;box-shadow:0 0 0 2px rgba(56,189,248,.25)}
#nyFlags .fl-all{display:flex;align-items:center;gap:7px;font-size:.72rem;color:#cbd5e1;cursor:pointer;user-select:none}
#nyFlags .fl-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 14px}
#nyFlags .fl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
#nyFlags .fl-cell{cursor:pointer;font:inherit;display:flex;flex-direction:column;align-items:stretch;gap:3px;padding:5px;border-radius:8px;color:#e2e8f0;background:rgba(30,41,59,.75);border:1px solid rgba(148,163,184,.25);text-align:center;transition:filter .12s,transform .1s,border-color .12s}
#nyFlags .fl-cell:hover{filter:brightness(1.25);transform:translateY(-1px)}
#nyFlags .fl-cell.sel{border-color:#38bdf8;background:rgba(14,116,144,.45);box-shadow:0 0 0 1px #38bdf8 inset}
#nyFlags .fl-cell img,#nyFlags .fl-cell .fl-none{width:100%;aspect-ratio:3/2;border-radius:3px;object-fit:cover;display:block;background:#0f172a}
#nyFlags .fl-cell .fl-none{display:flex;align-items:center;justify-content:center;font-size:1.3rem;color:#64748b;border:1px dashed rgba(148,163,184,.4)}
#nyFlags .fl-n{font-size:.68rem;font-weight:800;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nyFlags .fl-p{font-size:.6rem;color:#94a3b8;line-height:1.1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-height:.66rem}
#nyFlags .fl-empty{padding:18px 4px;color:#94a3b8;font-size:.78rem;text-align:center}
#nyFlags ::-webkit-scrollbar{width:9px;height:9px}#nyFlags ::-webkit-scrollbar-thumb{background:#64748b;border-radius:6px;border:2px solid rgba(8,13,26,.9)}#nyFlags ::-webkit-scrollbar-track{background:rgba(15,23,42,.6)}
#nyFlags .fl-body{scrollbar-width:auto;scrollbar-color:#64748b rgba(15,23,42,.6)}
/* ---- skins window ---- */
#nySkins{position:fixed;z-index:35;right:14px;top:12px;bottom:12px;width:min(390px,calc(100vw - 28px));display:flex;flex-direction:column;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0;background:rgba(8,13,26,.96);border:1px solid rgba(148,163,184,.4);border-radius:12px;box-shadow:0 20px 70px rgba(0,0,0,.65)}
#nySkins.hidden{display:none}
#nySkins .sk-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid rgba(148,163,184,.25)}
#nySkins .sk-title{font-weight:900;letter-spacing:.1em;font-size:.86rem;color:#f8fafc}
#nySkins .sk-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 14px;display:flex;flex-direction:column;gap:6px}
#nySkins .sk-note{font-size:.66rem;color:#94a3b8;line-height:1.35}
#nySkins .sk-sec{font-size:.64rem;font-weight:900;letter-spacing:.1em;color:#94a3b8;margin-top:4px}
/* scrollbars that can actually be seen (the thin transparent ones hid the lower part of the panels) */
#haYard ::-webkit-scrollbar,#nyTree ::-webkit-scrollbar,#nyPay ::-webkit-scrollbar,#nySkins ::-webkit-scrollbar{width:9px;height:9px}
#haYard ::-webkit-scrollbar-thumb,#nyTree ::-webkit-scrollbar-thumb,#nyPay ::-webkit-scrollbar-thumb,#nySkins ::-webkit-scrollbar-thumb{background:#64748b;border-radius:6px;border:2px solid rgba(8,13,26,.9)}
#haYard ::-webkit-scrollbar-track,#nyTree ::-webkit-scrollbar-track,#nyPay ::-webkit-scrollbar-track,#nySkins ::-webkit-scrollbar-track{background:rgba(15,23,42,.6)}
#haYard .ny-card,#haYard .ny-side,#nyTree .tt-body,#nyPay .pm-col,#nySkins .sk-body,#nyStrip{scrollbar-width:auto;scrollbar-color:#64748b rgba(15,23,42,.6)}
#haYard .ny-card,#haYard .ny-side{overscroll-behavior:contain}
/* ---- every resolution shows everything ---- */
/* low windows: tighter bars, panels scroll inside the space that is left */
@media (max-height:820px){
 #haYard{padding:30px 10px 8px;gap:6px}
 #haYard .ny-top{padding:6px 10px}
 #haYard .ny-hint{display:none}
 #haYard .ny-dock{padding:6px 10px;gap:5px}
 .ny-own{flex-basis:168px;padding:5px 8px;gap:2px}
 #nyStrip{min-height:0}
 #haYard .ny-card{padding:8px 10px;gap:5px}
 #haYard .ny-side{padding:8px 10px;gap:5px}
 #nyTree{padding:8px}#nyTree .tt-win{height:calc(100vh - 16px);max-width:99vw}
 #nyPay{padding:8px}
}
@media (max-height:640px){
 #haYard .ny-rcol>div:last-child{display:none}
 #haYard .ny-logo{font-size:.95rem}
 .ny-own .c{display:none}
 #haYard .ny-filters{gap:4px}
 .ny-chip{padding:2px 6px;font-size:.62rem}
}
/* really small windows: the whole yard scrolls, panels take their full height */
@media (max-height:520px),(max-width:900px){
 #haYard{overflow-y:auto;overflow-x:hidden;pointer-events:auto;justify-content:flex-start;-webkit-overflow-scrolling:touch}
 #haYard canvas.ny-view{position:fixed}
 #haYard .ny-mid{flex:none;min-height:0;overflow:visible;align-items:flex-start;pointer-events:none}
 #haYard .ny-card{max-height:none;overflow:visible;align-self:flex-start}
 #haYard .ny-rcol{max-height:none}
 #haYard .ny-side{max-height:none;overflow:visible}
 #haYard>*{flex-shrink:0}
 #haYard .ny-dock{flex:none}
 #haYard .ny-rcol>div:last-child{display:block}
}
@media (max-width:900px){
 #haYard .ny-mid{flex-direction:column;align-items:stretch;min-height:240px}
 #haYard .ny-card,#haYard .ny-rcol{width:auto;max-width:none}
 #haYard .ny-card,#haYard .ny-side{pointer-events:auto}
}
@media (max-width:1050px){#nyTree .tt-body{grid-template-columns:1fr 1fr}}
@media (max-width:640px){#nyTree .tt-body{grid-template-columns:1fr}#nySkins,#nyFlags{left:8px;right:8px;width:auto}}
`;

const fmt = (n) => Math.round(n).toLocaleString("en-US");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function createShipyard(deps) {
  const D = deps || {};
  let root = null, view = null, built = false, open = false;
  let dockNation = "all", dockCls = "all", dockTier = 0, treeNation = "usa", treePick = null, previewId = null;
  let maps = [{ id: "random", name: "Random sea" }], mapId = "random", queueState = null;
  let squad = D.getSquad ? D.getSquad() : null, squadHidden = false;
  let weathers = [{ id: "random", name: "Random Weather", icon: "🎲" }], weatherId = "random";
  try { const w = localStorage.getItem("ha_weather"); if (w) weatherId = w; } catch (e) { /* ignore */ }      // same saved choice as the aircraft's weather selector
  let timeId = "random";                                                                                       // time of day: vs Bots only (PvP rolls a random hour)
  try { const t = localStorage.getItem("ha_time"); if (t && (t === "random" || TIME_LIST.some((x) => x.id === t))) timeId = t; } catch (e) { /* ignore */ }
  let treeOpen = false, payOpen = false, skinsOpen = false, flagsOpen = false;
  // ---- 3D preview
  let renderer = null, scene = null, camera = null, water = null, waterBase = null, port = null, shipRoot = null, shownId = null, shownKey = "", t = 0, quay = null, payShift = 0;
  const previewFlag = {};            // shipId -> flag code being previewed on a hull the player does not own yet ("" = none); absent = the equipped flag
  const previewSkin = {};            // shipId -> skinId being previewed ("" = stock paint); absent = the equipped skin
  let orbYaw = 0.9, orbPitch = 0.2, orbDist = 80, orbTarget = 80, dragging = false, lastX = 0, lastY = 0, idle = 0, rtW = 0, rtH = 0;
  const q = (s) => root.querySelector(s);

  // ------------------------------------------------------------------ profile helpers ----------------------------------------------------
  const prof = () => (D.getProfile && D.getProfile()) || {};
  const sp = () => { const p = prof(); return p.ships || { unlocked: [], researched: [], researchXp: {}, researchTargets: {}, broken: {}, selected: null, stats: {} }; };
  const isDev = () => !!prof().isDev;
  const owned = (id) => sp().unlocked.includes(id);
  const itemSp = () => { const s = sp(); return { itemTargets: s.itemTargets || {}, itemXp: s.itemXp || {}, itemUnlocked: s.itemUnlocked || {}, itemOwned: s.itemOwned || {}, loadouts: s.loadouts || {}, savedLoadouts: s.savedLoadouts || {} }; };
  const send = (o) => { try { return D.send && D.send(o); } catch (e) { return false; } };
  function stateOf(def) {
    const s = sp();
    if (s.selected === def.id) return "sel";
    if (s.unlocked.includes(def.id)) return s.broken && s.broken[def.id] > 0 ? "broken" : "owned";
    if (s.researched.includes(def.id)) return "buy";
    if (!def.prevId || s.unlocked.includes(def.prevId)) return "research";
    return "locked";
  }
  const curDef = () => SHIPS[previewId] || SHIPS[sp().selected] || SHIP_LIST[0];
  // the ship as the player has fitted her (saved refits): used for the preview, the card and the payload lists
  const viewDef = (def) => { const lo = (sp().loadouts || {})[def.id]; const r = lo && lo.refit; return r && Object.keys(r).length ? variantDef(def, r) : def; };
  const equippedSkin = (id) => { const k = (sp().skinEq || {})[id]; return k && SKIN_BY_ID[k] ? k : ""; };
  const shownSkin = (id) => (previewSkin[id] !== undefined ? previewSkin[id] : equippedSkin(id));
  const equippedFlag = (id) => { const s = sp(), k = (s.flagEq || {})[id]; if (typeof k === "string" && (k === "" || isFlagCode(k))) return k; return isFlagCode(s.flagDef) ? s.flagDef : ""; };
  const shownFlag = (id) => (previewFlag[id] !== undefined ? previewFlag[id] : equippedFlag(id));
  const skinOwned = (id, k) => isDev() || ((sp().skinsOwned || {})[id] || []).includes(k);

  // ------------------------------------------------------------------ DOM ----------------------------------------------------------------
  function build() {
    if (built) return;
    built = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "haYard"; root.className = "hidden";
    root.innerHTML = `
      <canvas class="ny-view" id="nyView"></canvas>
      <div class="glass ny-top ny-i">
        <div class="ny-brand">
          <span class="ny-logo">⚓ HEAVY AIR</span>
          <span id="nyPilot" style="font-weight:900;font-size:.86rem">PILOT</span>
          <span id="nyDev" class="ny-badge gold" style="display:none">★ DEV FULL UNLOCK</span>
          <span id="nySilver" class="ny-badge amber ny-mono">0 SILVER</span>
          <span id="nyOnline" class="ny-badge green" style="display:none">1 ONLINE</span>
          <span id="nyStats" class="ny-muted" style="font-size:.71rem">0 sunk • 0 wins</span>
        </div>
        <div class="ny-ctl" id="nyCtl">
          <button class="ny-btn amber" id="nyTreeBtn">🌳 TECH TREE (I–X)</button>
          <button class="ny-btn mode" id="nyModeBtn" title="Back to the mode selection (Air / Naval)">⇄ MODE SELECT</button>
          <select class="ny-sel" id="nyMap" title="Select naval theatre"></select>
          <select class="ny-sel" id="nyWeather" title="Select the weather of the battle"></select>
          <select class="ny-sel" id="nyTime" title="Time of day — vs Bots only (PvP: random)"></select>
          <button class="ny-btn" id="nyRedeemBtn" title="Enter a redeem code">🎁 REDEEM</button>
          <button class="ny-btn red" id="nyAdminBtn" style="display:none" title="Developer admin panel">🛡️ ADMIN</button>
          <button class="ny-btn blue" id="nyQueueBtn">⚔ PvP Battle</button>
          <button class="ny-btn green" id="nyBotBtn">🤖 vs Bots (60%)</button>
          <button class="ny-btn sm" id="nyMuteBtn">SFX On</button>
        </div>
        <div class="ny-queue" id="nyQueue"><div style="display:flex;align-items:center;gap:10px"><span class="ny-badge blue">SEARCHING PVP</span><span id="nyQTxt" class="ny-mono">SHIPS 1 / 10</span></div><button class="ny-btn red sm" id="nyQCancel">Cancel Queue</button></div>
      </div>
      <div class="ny-mid">
        <div class="glass ny-card ny-i" id="nyCard"></div>
        <div class="ny-rcol">
          <div class="glass ny-side ny-i" id="nySquad">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:.74rem;font-weight:900;letter-spacing:.06em;color:#fbbf24"><span>👥 SQUAD / PARTY</span><span id="nySqBadge" class="ny-badge">SOLO (MAX 3)</span></div>
            <div id="nySqNo" style="display:flex;flex-direction:column;gap:6px">
              <button class="ny-btn blue sm" id="nySqNew" style="width:100%">+ Create Squad (PvP &amp; Bots)</button>
              <div style="display:flex;gap:5px;align-items:center"><input class="sq-in ny-mono" id="nySqInput" type="text" maxlength="8" placeholder="SQUAD CODE" autocomplete="off" spellcheck="false"><button class="ny-btn amber sm" id="nySqJoin">Join</button></div>
            </div>
            <div id="nySqAct" style="display:none;flex-direction:column;gap:6px">
              <div class="sq-code"><span class="sq-code-val ny-mono" id="nySqCode">------</span><button class="ny-btn xs" id="nySqHide" title="Hide/Show the code (streamers)">🙈 Hide</button><button class="ny-btn amber xs" id="nySqCopy" title="Copy the squad code (works while hidden)">📋 Copy</button><button class="ny-btn blue xs" id="nySqRegen" title="Generate a new squad code" style="display:none">🔄</button></div>
              <div id="nySqList" style="display:flex;flex-direction:column;gap:4px"></div>
              <button class="ny-btn red xs" id="nySqLeave" style="width:100%">Leave Squad</button>
            </div>
          </div>
          <div class="glass ny-side ny-i" id="nyPayPanel"></div>
          <div style="text-align:center;font-size:.68rem;color:#94a3b8;text-shadow:0 1px 2px #000">Drag the centre to orbit the ship • wheel to zoom</div>
        </div>
      </div>
      <div class="glass ny-dock">
        <div class="ny-filters">
          <div class="ny-fg"><span style="font-size:.72rem;font-weight:900;color:#fbbf24;margin-right:4px">MY SHIPYARD</span><span id="nyOwnedCnt" class="ny-badge">0 Owned</span><div class="ny-fg" id="nyDockNat" style="margin-left:6px"></div></div>
          <div class="ny-fg"><div class="ny-fg" id="nyDockTier"></div><div class="ny-fg" id="nyDockCls" style="margin-left:6px"></div></div>
        </div>
        <div id="nyStrip"></div>
      </div>
      <div class="ny-load" id="nyLoad"><div style="font-size:1.4rem">⚓ DEPLOYING FLEET…</div><div id="nyLoadTxt" style="font-size:.74rem;color:#94a3b8;letter-spacing:.06em">Preparing the battle</div></div>`;
    document.body.appendChild(root);
    view = q("#nyView");
    // modal windows live on <body> (like the aircraft ones)
    const tree = document.createElement("div"); tree.id = "nyTree"; tree.className = "hidden";
    tree.innerHTML = `<div class="glass tt-win">
      <div class="tt-head"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><span style="font-size:1.05rem;font-weight:900;letter-spacing:.1em;color:#fbbf24">🌳 NAVAL TECH TREE (I–X)</span><div class="ny-fg" id="nyTreeNat"></div></div><button class="ny-btn red sm" id="nyTreeClose">✕ Close</button></div>
      <div class="tt-sub"><span id="nyTreeSub"></span><span id="nyTreeSilver" class="ny-badge amber ny-mono">0 SILVER</span></div>
      <div class="tt-body" id="nyTreeBody"></div></div>`;
    document.body.appendChild(tree);
    const pay = document.createElement("div"); pay.id = "nyPay"; pay.className = "hidden";
    pay.innerHTML = `<div class="pm-card">
      <div class="pm-head"><span class="pm-title">⚙ PAYLOAD — <span id="nyPayName">SHIP</span></span><span id="nyPaySilver" class="ny-badge amber ny-mono">0 SILVER</span><span id="nyPayNote" class="ny-muted" style="font-size:.7rem;flex:1"></span><button class="ny-btn red xs" id="nyPayClose">✕ Close</button></div>
      <div class="pm-body">
        <div class="pm-col"><div class="pm-h">PRESETS</div><div id="nyPayPresets" style="display:flex;flex-direction:column;gap:6px"></div></div>
        <div class="pm-col"><div class="pm-h">CUSTOM LOADOUT</div><div id="nyPayCustom" style="display:flex;flex-direction:column;gap:8px"></div></div>
        <div class="pm-col"><div class="pm-h">ITEMS — UNLOCK WITH XP, THEN BUY WITH SILVER</div><div id="nyPayItems" style="display:flex;flex-direction:column;gap:6px"></div></div>
      </div></div>`;
    document.body.appendChild(pay);
    const skw = document.createElement("div"); skw.id = "nySkins"; skw.className = "hidden";
    skw.innerHTML = `<div class="sk-head"><span class="sk-title">🎨 SKINS — <span id="nySkinsName">SHIP</span></span><button class="ny-btn red xs" id="nySkinsClose">✕ Close</button></div><div class="sk-body" id="nySkinsBody"></div>`;
    document.body.appendChild(skw);
    skw.querySelector("#nySkinsClose").onclick = () => closeSkins();
    const flw = document.createElement("div"); flw.id = "nyFlags"; flw.className = "hidden";
    flw.innerHTML = `<div class="fl-head"><span class="fl-title">🏳️ STERN FLAG — <span id="nyFlagsName">SHIP</span></span><button class="ny-btn red xs" id="nyFlagsClose">✕ Close</button></div>
      <div class="fl-top"><div class="fl-note" id="nyFlNote"></div><div class="fl-cur" id="nyFlCur"></div>
      <input class="fl-search" id="nyFlSearch" type="text" placeholder="Search country… (Brasil, Japan, Alemanha, Korea…)" autocomplete="off" spellcheck="false">
      <label class="fl-all"><input type="checkbox" id="nyFlAll"> Apply my choice to ALL my ships</label></div>
      <div class="fl-body" id="nyFlBody"><div class="fl-grid" id="nyFlGrid"></div></div>`;
    document.body.appendChild(flw);
    flw.querySelector("#nyFlagsClose").onclick = () => closeFlags();
    const fs = flw.querySelector("#nyFlSearch"); fs.onkeydown = (e) => e.stopPropagation(); fs.onkeyup = (e) => e.stopPropagation();
    fs.oninput = () => { flagQuery = fs.value; renderFlags(); };
    flw.querySelector("#nyFlAll").onchange = (e) => { flagAll = !!e.target.checked; renderFlags(); };
    flw.querySelector("#nyFlGrid").onclick = (e) => { const b = e.target.closest("[data-flag]"); if (b) pickFlag(b.dataset.flag); };

    q("#nyModeBtn").onclick = () => { if (D.onBack) D.onBack(); };
    q("#nyQueueBtn").onclick = () => { if (D.onQueue) D.onQueue(mapId, weatherId); };
    q("#nyBotBtn").onclick = () => { if (D.onBots) D.onBots(mapId, weatherId, timeId); };
    q("#nyRedeemBtn").onclick = () => { if (D.onRedeem) D.onRedeem(); };
    q("#nySqNew").onclick = () => send({ type: "squad_create" });
    q("#nySqJoin").onclick = () => { const i = q("#nySqInput"), c = (i.value || "").trim().toUpperCase(); if (!c) return; send({ type: "squad_join", code: c }); i.value = ""; };
    const sqi = q("#nySqInput"); sqi.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") q("#nySqJoin").click(); }); sqi.addEventListener("keyup", (e) => e.stopPropagation());
    q("#nySqHide").onclick = () => { squadHidden = !squadHidden; renderSquad(); };
    q("#nySqCopy").onclick = () => { if (squad && squad.code) copyText(squad.code); };
    q("#nySqRegen").onclick = () => send({ type: "squad_regen_code" });
    q("#nySqLeave").onclick = () => send({ type: "squad_leave" });
    q("#nyAdminBtn").onclick = () => { if (D.onAdmin) D.onAdmin(); };
    q("#nyWeather").onchange = (e) => { weatherId = e.target.value || "random"; try { localStorage.setItem("ha_weather", weatherId); } catch (err) { /* ignore */ } };
    q("#nyTime").onchange = (e) => { timeId = e.target.value || "random"; try { localStorage.setItem("ha_time", timeId); } catch (err) { /* ignore */ } };
    q("#nyQCancel").onclick = () => { if (D.onQueueCancel) D.onQueueCancel(); };
    q("#nyMuteBtn").onclick = () => { try { if (D.SFX && D.SFX.toggleMute) { D.SFX.toggleMute(); updateMuteLabel(); } } catch (e) { /* cosmetic */ } };
    q("#nyMap").onchange = (e) => { mapId = e.target.value; };
    q("#nyTreeBtn").onclick = () => openTree();
    tree.querySelector("#nyTreeClose").onclick = () => closeTree();
    pay.querySelector("#nyPayClose").onclick = () => closePay();
    window.addEventListener("keydown", (e) => { if (!open) return; if (e.code === "Escape") { if (payOpen) closePay(); else if (treeOpen) closeTree(); else if (skinsOpen) closeSkins(); else if (flagsOpen) closeFlags(); } });
    fillMaps(); fillWeathers(); fillTimes();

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
    sel.innerHTML = maps.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("");
    if (!maps.some((m) => m.id === mapId)) mapId = "random";
    sel.value = mapId;
  }

  function copyText(text) {
    const ok = () => { try { D.toast && D.toast("Squad code copied to clipboard!", "#4ade80"); } catch (e) { /* ignore */ } };
    const fallback = () => {
      try { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ok(); }
      catch (e) { try { D.toast && D.toast("Could not copy the code automatically.", "#f87171"); } catch (e2) { /* ignore */ } }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") navigator.clipboard.writeText(text).then(ok).catch(fallback); else fallback();
  }
  function renderSquad() {
    if (!built) return;
    const inQ = !!(queueState && queueState.inQueue);
    const no = q("#nySqNo"), act = q("#nySqAct"), badge = q("#nySqBadge");
    if (!squad) {
      no.style.display = "flex"; act.style.display = "none"; badge.textContent = "SOLO (MAX 3)"; badge.className = "ny-badge";
      q("#nySqNew").disabled = inQ; q("#nySqJoin").disabled = inQ; q("#nySqInput").disabled = inQ;
      return;
    }
    no.style.display = "none"; act.style.display = "flex";
    const members = squad.members || [], maxSz = squad.maxSize || 3;
    badge.textContent = `${members.length} / ${maxSz} PILOTS`; badge.className = members.length >= maxSz ? "ny-badge amber" : "ny-badge cyan";
    q("#nySqCode").textContent = squadHidden ? "••••••" : (squad.code || "------");
    q("#nySqHide").textContent = squadHidden ? "👁 Show" : "🙈 Hide";
    q("#nySqRegen").style.display = squad.isLeader ? "" : "none"; q("#nySqRegen").disabled = inQ; q("#nySqLeave").disabled = inQ;
    const me = (D.getMyId && D.getMyId()) || null;
    const list = q("#nySqList"); list.innerHTML = "";
    for (const m of members) {
      const row = document.createElement("div"); row.className = "sq-row";
      const tag = m.shipBroken ? `<span class="ny-badge red">BROKEN</span>` : m.inMatch ? `<span class="ny-badge amber">IN BATTLE</span>` : `<span class="ny-badge">T-${ROMAN[m.shipTier] || m.shipTier || "?"}</span>`;
      row.innerHTML = `<div style="min-width:0;flex:1"><div style="font-weight:900;color:${m.id === me ? "#fde68a" : "#f8fafc"};overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.isLeader ? "👑 " : ""}${esc(m.name)}</div><div class="ny-muted" style="font-size:.62rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.shipName || "—")}</div></div><div style="display:flex;align-items:center;gap:4px">${tag}</div>`;
      if (squad.isLeader && !m.isLeader) {
        const k = document.createElement("button"); k.className = "ny-btn red xs"; k.textContent = "Kick"; k.disabled = inQ;
        k.onclick = () => send({ type: "squad_kick", targetId: m.id }); row.lastElementChild.appendChild(k);
      }
      list.appendChild(row);
    }
  }

  function fillWeathers() {
    const sel = q("#nyWeather"); if (!sel) return;
    sel.innerHTML = weathers.map((w) => `<option value="${esc(w.id)}">${esc((w.icon ? w.icon + " " : "") + w.name)}</option>`).join("");
    if (!weathers.some((w) => w.id === weatherId)) weatherId = "random";
    sel.value = weatherId;
  }

  function fillTimes() {
    const sel = q("#nyTime"); if (!sel) return;
    sel.innerHTML = `<option value="random">🎲 Random Time</option>` + TIME_LIST.map((t) => `<option value="${esc(t.id)}">${esc(t.icon + " " + t.name + " (" + t.hour + ")")}</option>`).join("");
    if (timeId !== "random" && !TIME_LIST.some((t) => t.id === timeId)) timeId = "random";
    sel.value = timeId;
  }

  // ------------------------------------------------------------------ top bar --------------------------------------------------------------
  function renderTop() {
    const p = prof(), s = sp();
    q("#nyPilot").textContent = String((D.getName && D.getName()) || "PILOT").toUpperCase();
    q("#nyDev").style.display = p.isDev ? "inline-flex" : "none";
    q("#nyAdminBtn").style.display = p.isDev ? "" : "none";
    q("#nySilver").textContent = `${fmt(p.credits || 0)} SILVER`;
    { const on = D.getOnline ? D.getOnline() : 0, el = q("#nyOnline"); el.style.display = on ? "" : "none"; if (on) el.textContent = `${on} ONLINE`; }   // DEV only
    const st = s.stats || {};
    q("#nyStats").textContent = `${st.kills || 0} sunk • ${st.assists || 0} assists • ${st.wins || 0} wins • ${st.captures || 0} captures`;
    const cur = SHIPS[s.selected];
    q("#nyBotBtn").title = q("#nyQueueBtn").title = cur ? `Sail ${cur.name}` : "";
    const inQ = !!(queueState && queueState.inQueue);
    const sqN = squad ? (squad.members || []).length : 1, notLead = !!(squad && !squad.isLeader), blocked = !!(squad && (squad.members || []).some((m) => m.shipBroken || m.inMatch));
    q("#nyQueueBtn").textContent = sqN > 1 ? `⚔ Squad PvP (${sqN})` : "⚔ PvP Battle";
    q("#nyBotBtn").textContent = sqN > 1 ? `🤖 Squad vs Bots (${sqN})` : "🤖 vs Bots (60%)";
    q("#nyQueueBtn").disabled = inQ || notLead || blocked; q("#nyBotBtn").disabled = inQ || notLead || blocked;
    q("#nyMap").disabled = inQ || notLead; q("#nyWeather").disabled = inQ || notLead; q("#nyTime").disabled = inQ || notLead;
    const qc = q("#nyQCancel"); if (qc) qc.disabled = notLead;
    renderSquad();
    q("#nyQueue").classList.toggle("on", inQ);
    if (inQ) q("#nyQTxt").textContent = `${queueState.found != null ? `SHIPS ${queueState.found} / ${NAVAL_CONFIG.teamSize * 2}` : "SEARCHING FOR CAPTAINS"} • MATCH STARTS IN ${queueState.remSec != null ? queueState.remSec : "--"} s`;
    const sil = document.getElementById("nyTreeSilver"); if (sil) sil.textContent = `${fmt(p.credits || 0)} SILVER`;
    const ps = document.getElementById("nyPaySilver"); if (ps) ps.textContent = `${fmt(p.credits || 0)} SILVER`;
    updateMuteLabel();
  }

  // ------------------------------------------------------------------ selected-ship card (left) --------------------------------------------
  const barPct = (v, mx) => Math.max(4, Math.min(100, Math.round(v / mx * 100)));
  function gunLine(g) { return `${g.mounts * g.barrels}× ${g.cal} mm${g.dp ? " DP" : ""} — ${(g.range / 1000).toFixed(1)} km`; }
  function armamentLines(def) {
    const W = def.weapons, lines = [];
    for (const g of W.guns) lines.push(gunLine(g));
    for (const a of W.aa) lines.push(`${a.mounts * a.barrels}× ${a.cal} mm AA`);
    if (W.torp) lines.push(`${W.torp.tubes}× ${W.torp.cal} mm torpedoes (${W.torp.name}) — ${(W.torp.range / 1000).toFixed(1)} km`);
    for (const m of W.asm) lines.push(`${m.count}× ${m.name} — ${(m.range / 1000).toFixed(1)} km`);
    for (const m of W.sam) lines.push(`${m.count}× ${m.name} (anti-air)`);
    return lines;
  }
  function researchBox(def) {
    const s = sp(), tid = s.researchTargets ? s.researchTargets[def.nation] : null, tdef = tid ? SHIPS[tid] : null;
    if (!tdef) return `<div class="ny-box"><div class="ny-title" style="color:#38bdf8"><span>ACTIVE RESEARCH</span></div><div class="ny-line" style="margin-top:3px">No target for ${esc((NATIONS.find((n) => n.id === def.nation) || {}).label || def.nation)}. Open the Tech Tree and pick the next ship.</div></div>`;
    const xp = (s.researchXp && s.researchXp[tdef.id]) || 0;
    return `<div class="ny-box"><div class="ny-title" style="color:#38bdf8"><span>ACTIVE RESEARCH</span><span class="ny-mono" style="color:#cbd5e1;font-size:.67rem">${fmt(xp)} / ${fmt(tdef.xpCost)} XP</span></div>
      <div style="font-size:.73rem;font-weight:900;margin:3px 0 4px">${esc(tdef.name)} <span class="ny-muted" style="font-weight:700">• T${ROMAN[tdef.tier]}</span></div>
      <div class="ny-track"><i style="width:${Math.min(100, Math.round(xp / Math.max(1, tdef.xpCost) * 100))}%"></i></div></div>`;
  }
  function skinsHtml(def, state) {
    const own = state === "sel" || state === "owned" || state === "broken";
    const eq = equippedSkin(def.id), shown = shownSkin(def.id);
    const row = (k, name, tag, sw, price, note) => {
      let btn = "";
      if (own) {
        if (!k ? !eq : eq === k) btn = `<button class="ny-btn xs" disabled>✔ ON</button>`;
        else if (!k || skinOwned(def.id, k)) btn = `<button class="ny-btn xs blue" data-act="eq">EQUIP</button>`;
        else btn = `<button class="ny-btn xs amber" data-act="buy">${fmt(price)}</button>`;
      }
      return `<div data-skin="${k}" title="${esc(note)}" style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;cursor:pointer;border:1px solid ${shown === k ? "#38bdf8" : "rgba(148,163,184,.18)"};background:${shown === k ? "rgba(14,165,233,.14)" : "rgba(15,23,42,.35)"}">
        <span style="width:46px;height:22px;border-radius:4px;flex:none;border:1px solid rgba(255,255,255,.25);background:${sw}"></span>
        <span style="flex:1;font-size:.76rem;font-weight:800;line-height:1.15">${esc(name)}<span class="ny-muted" style="display:block;font-size:.62rem;font-weight:600">${esc(note)}</span>${tag ? ` <span class="ny-badge ${tag === "SCI-FI" ? "blue" : ""}" style="font-size:.55rem;padding:1px 4px">${tag}</span>` : ""}</span>${btn}</div>`;
    };
    let h = row("", "Factory paint", "", "linear-gradient(90deg,#7f8c96,#4f5a63)", 0, "Stock nation paint");
    for (const k of SHIP_SKINS) {
      const sw = k.kind === "scifi" ? `linear-gradient(90deg,${k.c[0]},${k.glow} 50%,${k.glow2 || k.c[2]})` : `linear-gradient(90deg,${k.c[1]},${k.c[0]} 40%,${k.c[2]})`;
      h += row(k.id, k.name, k.kind === "scifi" ? "SCI-FI" : "CAMO", sw, skinPrice(def, k), k.note);
    }
    return h;
  }
  function renderCard() {
    const box = q("#nyCard"), def = curDef(); if (!def) { box.innerHTML = ""; return; }
    const s = sp(), state = stateOf(def), cls = SHIP_CLASSES.find((c) => c.id === def.cls), N = NATIONS.find((n) => n.id === def.nation);
    const maxHpAll = Math.max(...SHIP_LIST.map((d) => d.freeboard)), maxFp = Math.max(...SHIP_LIST.map((d) => d.firepower));
    const steps = getTelegraphSteps(def), astern = steps.filter((x) => x.v < 0).length;
    const broken = s.broken && s.broken[def.id] > 0;
    let act = "";
    if (state === "owned" || state === "broken") act += `<button class="ny-btn blue" id="nySelBtn" style="flex:1">SELECT SHIP</button>`;
    else if (state === "sel") act += `<button class="ny-btn" disabled style="flex:1">✔ SELECTED FOR BATTLE</button>`;
    else if (state === "buy") act += `<button class="ny-btn amber" id="nyBuyBtn" style="flex:1">BUY — ${fmt(def.price)} SILVER</button>`;
    else act += `<button class="ny-btn" id="nyOpenTreeBtn" style="flex:1">🌳 OPEN IN TECH TREE</button>`;
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
        <div><div class="ny-name">${esc(def.name)}</div><div class="ny-muted" style="font-size:.69rem">${esc(def.role || "")} • ${def.year}</div></div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:3px"><span class="ny-badge amber">TIER ${ROMAN[def.tier]}</span><span class="ny-badge blue">${esc(cls ? cls.short : def.cls.toUpperCase())}</span></div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="ny-badge">${N ? N.flag : ""} ${esc(N ? N.label.toUpperCase() : def.nation)}</span><span class="ny-badge green">${esc(def.era || "")}</span><span class="ny-badge blue">🎨 ${skinInfo(def).total} SKINS</span></div>
      ${broken ? `<div style="background:rgba(153,27,27,.45);border:1px solid #ef4444;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:5px"><div style="font-size:.73rem;font-weight:900;color:#fca5a5">⚠ SHIP DAMAGED — CANNOT SAIL</div><div style="font-size:.69rem;color:#fecaca">Repair required: ${fmt(s.broken[def.id])} Silver</div><button class="ny-btn red sm" id="nyRepBtn">🔧 Pay Repair</button></div>` : ""}
      <div style="font-size:.70rem;color:#fde68a;font-weight:700;line-height:1.32">${armamentLines(viewDef(def)).map(esc).join("<br>")}</div>
      <div class="ny-grid">
        <div><span>Freeboard</span><b>${def.freeboard.toFixed(1)} m</b></div><div><span>Top speed</span><b>${def.realKnots} kn</b></div>
        <div><span>Gun power</span><b>${fmt(def.firepower)}</b></div><div><span>Turn circle</span><b>${Math.round(def.rMin)} m</b></div>
        <div><span>Armour</span><b>${esc(def.armorText)}</b></div><div><span>Telegraph</span><b>4 ahead • ${astern} ast.</b></div>
        <div style="grid-column:1/-1"><span>Size</span><b>${def.length.toFixed(0)} × ${def.beam.toFixed(1)} m • ${fmt(def.displacement)} t</b></div>
      </div>
      <div class="ny-track"><i style="width:${barPct(def.freeboard, maxHpAll)}%"></i></div><div class="ny-track"><i style="width:${barPct(def.firepower, maxFp)}%;background:#f59e0b"></i></div>
      <div class="ny-line">${(def.pros || []).map((p) => `<span class="ny-pro">▲ ${esc(p)}</span>`).join("<br>")}${def.pros && def.pros.length && def.cons && def.cons.length ? "<br>" : ""}${(def.cons || []).map((p) => `<span class="ny-con">▼ ${esc(p)}</span>`).join("<br>")}</div>
      <button class="ny-btn sm" id="nySkinsBtn" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>🎨 SKINS — <span style="color:#7dd3fc">${esc(skinLabel(def))}</span></span><span class="ny-muted">${skinInfo(def).own}/${skinInfo(def).total} ▸</span></button>
      <button class="ny-btn sm" id="nyFlagsBtn" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>🏳️ STERN FLAG — <span style="color:#7dd3fc">${esc(flagLabel(def))}</span></span><span class="ny-muted">FREE ▸</span></button>
      <div style="display:flex;gap:6px">${act}</div>
      ${researchBox(def)}`;
    const on = (id, fn) => { const b = box.querySelector(id); if (b) b.onclick = fn; };
    on("#nySelBtn", () => send({ type: "nv_select_ship", shipId: def.id }));
    on("#nyBuyBtn", () => send({ type: "nv_buy_ship", shipId: def.id }));
    on("#nyRepBtn", () => send({ type: "nv_repair_ship", shipId: def.id }));
    on("#nySkinsBtn", () => { if (skinsOpen) closeSkins(); else openSkins(); });
    on("#nyFlagsBtn", () => { if (flagsOpen) closeFlags(); else openFlags(); });
    on("#nyOpenTreeBtn", () => { treeNation = def.nation; treePick = def.id; openTree(); });
    renderSkins();
    renderFlags();
  }
  // ------------------------------------------------------------------ skins window (own panel, never cut off by the card) ------------
  const skinLabel = (def) => { const k = shownSkin(def.id); const sk = k && SKIN_BY_ID[k]; return sk ? sk.name : "Factory paint"; };
  function openSkins() { closeFlags(); skinsOpen = true; document.getElementById("nySkins").classList.remove("hidden"); renderSkins(); }
  function closeSkins() { skinsOpen = false; const e = document.getElementById("nySkins"); if (e) e.classList.add("hidden"); }
  function renderSkins() {
    if (!skinsOpen) return;
    const def = curDef(), win = document.getElementById("nySkins"); if (!def || !win) return;
    const state = stateOf(def), own = state === "sel" || state === "owned" || state === "broken";
    document.getElementById("nySkinsName").textContent = def.name.toUpperCase();
    const box = document.getElementById("nySkinsBody");
    const keep = box.scrollTop;
    box.innerHTML = `<div class="sk-note">${own ? "Click a skin to preview it on the ship. EQUIP applies it in battle; BUY costs Silver and is kept for this hull." : "You do not own this ship yet — you can preview the skins; buying and equipping needs the hull."}</div>` + skinsHtml(def, state);
    box.querySelectorAll("[data-skin]").forEach((row) => {
      const k = row.dataset.skin;
      row.onclick = () => { previewSkin[def.id] = k; showShip(def.id); renderCard(); };
      const b = row.querySelector("button"); if (!b) return;
      b.onclick = (ev) => {
        ev.stopPropagation();
        if (b.dataset.act === "buy") send({ type: "nv_buy_skin", shipId: def.id, skinId: k });
        else { send({ type: "nv_equip_skin", shipId: def.id, skinId: k || "default" }); const s2 = sp(); if (!s2.skinEq) s2.skinEq = {}; if (k) s2.skinEq[def.id] = k; else delete s2.skinEq[def.id]; delete previewSkin[def.id]; }
        showShip(def.id); renderCard();
      };
    });
    box.scrollTop = keep;
  }

  // ------------------------------------------------------------------ stern flag window (free for everybody, searchable) ------------
  let flagQuery = "", flagAll = false;
  const flagThumbs = new Map();
  const flagThumb = (code) => { let u = flagThumbs.get(code); if (!u) { try { const cv = document.createElement("canvas"); cv.width = 120; cv.height = 80; drawFlag(cv.getContext("2d"), 120, 80, code); u = cv.toDataURL(); } catch (e) { u = ""; } flagThumbs.set(code, u); } return u; };
  const flagLabel = (def) => { const k = shownFlag(def.id), f = k && FLAG_BY_CODE[k]; return f ? f.name : "None"; };
  function openFlags() { closeSkins(); flagsOpen = true; document.getElementById("nyFlags").classList.remove("hidden"); renderFlags(); const i = document.getElementById("nyFlSearch"); if (i) setTimeout(() => { try { i.focus(); } catch (e) { /* ignore */ } }, 30); }
  function closeFlags() { flagsOpen = false; const e = document.getElementById("nyFlags"); if (e) e.classList.add("hidden"); }
  function pickFlag(code) {
    if (code && !isFlagCode(code)) return;
    const def = curDef(), state = stateOf(def), own = state === "sel" || state === "owned" || state === "broken", s2 = sp();
    if (!s2.flagEq) s2.flagEq = {};
    if (flagAll) { send({ type: "nv_set_flag", code, all: true }); s2.flagDef = code; for (const id of s2.unlocked) s2.flagEq[id] = code; for (const k of Object.keys(previewFlag)) delete previewFlag[k]; if (!own) previewFlag[def.id] = code; }
    else if (own) { send({ type: "nv_set_flag", shipId: def.id, code }); s2.flagEq[def.id] = code; delete previewFlag[def.id]; }
    else previewFlag[def.id] = code;
    showShip(def.id); renderCard();
  }
  function renderFlags() {
    if (!flagsOpen) return;
    const def = curDef(), win = document.getElementById("nyFlags"); if (!def || !win) return;
    const state = stateOf(def), own = state === "sel" || state === "owned" || state === "broken";
    document.getElementById("nyFlagsName").textContent = def.name.toUpperCase();
    document.getElementById("nyFlNote").textContent = own ? "Free for every ship, from the start. The flag flies from the stern flagstaff so everybody in the battle can see it. Click a flag to fly it; pick \"No flag\" to remove it." : "You do not own this ship yet — you can preview flags on it; buy the hull to keep one (or tick \"all my ships\" to set the flag for every ship you own).";
    const cur = shownFlag(def.id), cf = cur && FLAG_BY_CODE[cur];
    document.getElementById("nyFlCur").innerHTML = cf ? `<img src="${flagThumb(cur)}" alt=""><span>${esc(cf.name)}<br><span class="ny-muted" style="font-weight:600">${esc(cf.pt)}</span></span>` : `<span class="ny-muted">No flag on this ship</span>`;
    const al = document.getElementById("nyFlAll"); if (al && al.checked !== flagAll) al.checked = flagAll;
    const list = searchFlags(flagQuery), q = flagQuery.trim().toLowerCase();
    const showNone = !q || "no flag none sem bandeira nenhuma".includes(q);
    const cell = (c, f) => `<button class="fl-cell${cur === c ? " sel" : ""}" data-flag="${c}" title="${esc(f.name)} / ${esc(f.pt)}"><img src="${flagThumb(c)}" alt="" loading="lazy"><span class="fl-n">${esc(f.name)}</span><span class="fl-p">${f.pt !== f.name ? esc(f.pt) : ""}</span></button>`;
    const none = showNone ? `<button class="fl-cell${cur === "" ? " sel" : ""}" data-flag=""><span class="fl-none">∅</span><span class="fl-n">No flag</span><span class="fl-p">Sem bandeira</span></button>` : "";
    const grid = document.getElementById("nyFlGrid");
    grid.innerHTML = none + list.map((f) => cell(f.code, f)).join("") || "";
    if (!list.length && !showNone) grid.innerHTML = `<div class="fl-empty" style="grid-column:1/-1">No country matches "${esc(flagQuery)}".</div>`;
  }

  // ------------------------------------------------------------------ payload panel (right) ------------------------------------------------
  const ammoName = (id) => (AMMO_TYPES[id] && AMMO_TYPES[id].name) || String(id).toUpperCase();
  function currentLoadout(def) { return sanitizeLoadout(itemSp(), def, itemSp().loadouts[def.id], isDev()); }
  function renderPayPanel() {
    const box = q("#nyPayPanel"), hull = curDef(); if (!hull) { box.innerHTML = ""; return; }
    const def = viewDef(hull), lo = currentLoadout(def), items = listShipItems(def), is = itemSp();
    const rows = [];
    const cnt = {}; for (const i of items) { const k = i.kind + ":" + i.group; cnt[k] = (cnt[k] || 0) + 1; }
    for (const sl of refitSlots(hull)) { const c = (lo.refit && lo.refit[sl.id]) || "stock", it = items.find((i) => i.kind === "refit" && i.slot === sl.id && i.id === c); rows.push(`<div class="ny-line"><b style="color:#7dd3fc">${esc(sl.title.toUpperCase())}</b><br>${esc(it && !it.isDefault ? it.name : "Standard fit")}</div>`); }
    for (const gr of ammoGroups(def).filter((g) => (cnt["ammo:" + g.group] || 0) > 1)) rows.push(`<div class="ny-line"><b style="color:#fde68a">${gr.group === "main" ? "MAIN" : "SECONDARY"} ${gr.cal} mm</b><br>${(lo.ammo[gr.group] || []).map((id, i) => `${i + 1}. ${esc(ammoName(id))}`).join(" • ")}</div>`);
    if (def.weapons.torp && (cnt["torp:torp"] || 0) > 1) { const it = items.find((i) => i.key === itemKey("torp", lo.torp)); rows.push(`<div class="ny-line"><b style="color:#fde68a">TORPEDOES</b><br>${esc(it ? it.name : def.weapons.torp.name)}</div>`); }
    rows.push(`<div class="ny-line"><b style="color:#fde68a">DAMAGE CONTROL</b><br>${lo.repair ? "🔧 Repair kits ×10" : '<span class="ny-muted">🔧 no repair kits</span>'} • ${lo.pump ? "💧 Water pump" : '<span class="ny-muted">💧 no pump</span>'}</div>`);
    const tkey = is.itemTargets[def.id], tit = tkey ? items.find((i) => i.key === tkey) : null;
    let rb = "";
    if (tit) { const xp = (is.itemXp[def.id] || {})[tkey] || 0; rb = `<div class="ny-box"><div class="ny-title" style="color:#38bdf8"><span>ITEM RESEARCH</span><span class="ny-mono" style="color:#cbd5e1;font-size:.67rem">${fmt(xp)} / ${fmt(tit.xpCost)} XP</span></div><div style="font-size:.72rem;font-weight:900;margin:3px 0 4px">${esc(tit.name)}</div><div class="ny-track"><i style="width:${Math.min(100, Math.round(xp / Math.max(1, tit.xpCost) * 100))}%"></i></div></div>`; }
    box.innerHTML = `<div class="ny-title"><span>🚀 PAYLOAD &amp; EQUIPMENT</span><span class="ny-badge cyan">${esc(def.name.split(" ")[0])}</span></div>
      ${rows.join("")}${rb}
      <button class="ny-btn amber" id="nyOpenPay" style="width:100%">⚙ OPEN PAYLOAD WINDOW</button>
      <div class="ny-line ny-muted">Armament modules, ammunition, torpedoes and damage-control kits follow what each nation really fielded on this class and year. ${Math.round(SHIP_ITEM_XP_SHARE * 100)}% of the battle XP goes to the item you are researching.</div>`;
    box.querySelector("#nyOpenPay").onclick = () => openPay();
  }

  // ------------------------------------------------------------------ dock ------------------------------------------------------------------
  function renderDock() {
    const s = sp();
    const nat = q("#nyDockNat");
    nat.innerHTML = [{ id: "all", flag: "", label: "ALL" }].concat(NATIONS).map((n) => `<span class="ny-chip ${dockNation === n.id ? "on" : ""}" data-n="${n.id}">${n.flag} ${n.label}</span>`).join("");
    nat.querySelectorAll(".ny-chip").forEach((el) => { el.onclick = () => { dockNation = el.dataset.n; renderDock(); }; });
    const tr = q("#nyDockTier");
    tr.innerHTML = `<span class="ny-chip ${dockTier === 0 ? "on" : ""}" data-t="0">ALL</span>` + SHIP_TIERS.map((tn) => `<span class="ny-chip ${dockTier === tn ? "on" : ""}" data-t="${tn}" title="${esc(SHIP_TIER_ERA[tn] || "")}">${ROMAN[tn]}</span>`).join("");
    tr.querySelectorAll(".ny-chip").forEach((el) => { el.onclick = () => { dockTier = Number(el.dataset.t); renderDock(); }; });
    const cl = q("#nyDockCls");
    cl.innerHTML = `<span class="ny-chip ${dockCls === "all" ? "on" : ""}" data-c="all">ALL</span>` + SHIP_CLASSES.map((c) => `<span class="ny-chip ${dockCls === c.id ? "on" : ""}" data-c="${c.id}" title="${esc(c.label)}">${c.short}</span>`).join("") +
      FUTURE_CLASSES.filter((c) => !SHIP_CLASSES.some((k) => k.id === c.id)).map((c) => `<span class="ny-chip off" title="${c.label} — coming later">${c.short}</span>`).join("");
    cl.querySelectorAll(".ny-chip").forEach((el) => { if (el.dataset.c) el.onclick = () => { dockCls = el.dataset.c; renderDock(); }; });
    const all = SHIP_LIST.filter((d) => s.unlocked.includes(d.id));
    q("#nyOwnedCnt").textContent = `${all.length} Owned`;
    const list = all.filter((d) => (dockNation === "all" || d.nation === dockNation) && (dockCls === "all" || d.cls === dockCls) && (dockTier === 0 || d.tier === dockTier))
      .sort((a, b) => b.tier - a.tier || a.name.localeCompare(b.name));
    const strip = q("#nyStrip");
    strip.innerHTML = list.length ? list.map((d) => {
      const c = SHIP_CLASSES.find((k) => k.id === d.cls), N = NATIONS.find((n) => n.id === d.nation), br = s.broken && s.broken[d.id] > 0;
      return `<div class="ny-own ${s.selected === d.id ? "equipped" : ""} ${previewId === d.id ? "preview" : ""} ${br ? "broken" : ""}" data-id="${d.id}"><div class="a">${N ? N.flag : ""} TIER ${ROMAN[d.tier]} • ${c ? c.short : d.cls.toUpperCase()}${s.selected === d.id ? " • ✔" : ""}${br ? " • 🔧" : ""}</div><div class="b">${esc(d.name)}</div><div class="c">${d.year} • ${d.realKnots} kn • ${fmt(d.maxHp)} hp</div></div>`;
    }).join("") : `<div class="ny-muted" style="font-size:.76rem;padding:12px">${all.length ? "No owned ship matches the filters." : "You own no ship yet — open the Tech Tree."}</div>`;
    strip.querySelectorAll(".ny-own").forEach((el) => {
      el.onclick = () => { previewId = el.dataset.id; renderCard(); renderPayPanel(); renderDock(); showShip(previewId); };
      el.ondblclick = () => { send({ type: "nv_select_ship", shipId: el.dataset.id }); };
    });
  }

  // ------------------------------------------------------------------ tech tree window -----------------------------------------------------
  function openTree() { treeOpen = true; document.getElementById("nyTree").classList.remove("hidden"); renderTree(); }
  function closeTree() { hideTreeHover(); treeOpen = false; document.getElementById("nyTree").classList.add("hidden"); }
  const skinInfo = (d) => { const total = SHIP_SKINS.length, own = isDev() ? total : (((sp().skinsOwned || {})[d.id]) || []).length; return { total, own }; };
  function nodeHtml(d) {
    const state = stateOf(d), s = sp(), rp = (s.researchXp && s.researchXp[d.id]) || 0;
    const cls = state === "sel" ? "sel owned" : state === "owned" ? "owned" : state;
    const tgt = s.researchTargets && s.researchTargets[d.nation] === d.id;
    const tag = { sel: "✔ SELECTED", owned: "⚓ OWNED", broken: "🔧 DAMAGED", buy: "💰 BUY", research: tgt ? "🔬 RESEARCHING" : "🔬 RESEARCH", locked: "🔒" }[state];
    const bar = state === "research" ? `<div class="ny-track"><i style="width:${Math.min(100, Math.round(rp / Math.max(1, d.xpCost) * 100))}%"></i></div>` : "";
    return `<div class="tt-node ${cls} ${treePick === d.id ? "pick" : ""}" data-id="${d.id}"><div class="t"><span>TIER ${ROMAN[d.tier]}</span><span>${tag}</span></div><div class="n">${esc(d.name)}</div><div class="s">${d.year} • ${d.realKnots} kn${state === "buy" ? ` • ${fmt(d.price)} Ag` : state === "research" ? ` • ${fmt(rp)}/${fmt(d.xpCost)} XP` : ""}</div><div class="tt-sk" title="Camouflage and sci-fi skins: open the ship in the port to preview / buy them">🎨 ${skinInfo(d).own}/${skinInfo(d).total} SKINS</div>${bar}${state === "owned" || state === "broken" ? `<button class="ny-btn xs blue tt-sel" data-sel="${d.id}">SELECT</button>` : state === "sel" ? `<span class="ny-badge green tt-sel-ok">IN USE</span>` : state === "buy" ? `<button class="ny-btn xs amber tt-act" data-buy="${d.id}">BUY — ${fmt(d.price)}</button>` : state === "research" ? (tgt ? `<span class="ny-badge tt-sel-ok">🔬 TARGET</span>` : `<button class="ny-btn xs green tt-act" data-res="${d.id}">🔬 RESEARCH</button>`) : ""}</div>`;
  }
  function renderTree() {
    if (!treeOpen) return;
    const s = sp(), p = prof();
    const nat = document.getElementById("nyTreeNat");
    nat.innerHTML = NATIONS.map((n) => `<span class="ny-chip ${treeNation === n.id ? "on" : ""}" data-n="${n.id}" style="font-size:.76rem;padding:5px 10px">${n.flag} ${n.label}</span>`).join("");
    nat.querySelectorAll(".ny-chip").forEach((el) => { el.onclick = () => { treeNation = el.dataset.n; treePick = null; renderTree(); }; });
    const tid = s.researchTargets ? s.researchTargets[treeNation] : null, tdef = tid ? SHIPS[tid] : null;
    document.getElementById("nyTreeSub").innerHTML = tdef ? `Researching <b style="color:#38bdf8">${esc(tdef.name)}</b> — ${fmt((s.researchXp && s.researchXp[tid]) || 0)} / ${fmt(tdef.xpCost)} XP` : `No research target for this nation — pick a 🔬 ship below.`;
    document.getElementById("nyTreeSilver").textContent = `${fmt(p.credits || 0)} SILVER`;
    const body = document.getElementById("nyTreeBody");
    const cols = SHIP_CLASSES.map((c) => {
      const ships = SHIP_LIST.filter((d) => d.nation === treeNation && d.cls === c.id).sort((a, b) => a.tier - b.tier || a.stepIdx - b.stepIdx);
      let html = `<div class="tt-col"><div class="tt-ch">${esc(c.label)}</div>`, lastEra = null, lastTier = 0;
      if (!ships.length) html += `<div class="ny-muted" style="font-size:.72rem;text-align:center;padding:10px">No ships yet.</div>`;
      for (const d of ships) {
        const era = SHIP_TIER_ERA[d.tier] || "";
        if (era !== lastEra) { html += `<div class="tt-era">${esc(era)}</div>`; lastEra = era; } else if (d.tier !== lastTier) html += `<div class="tt-arrow">▼</div>`;
        lastTier = d.tier; html += nodeHtml(d);
      }
      return html + "</div>";
    });
    for (const c of FUTURE_CLASSES.filter((c) => !SHIP_CLASSES.some((k) => k.id === c.id))) cols.push(`<div class="tt-col"><div class="tt-ch soon">${esc(c.label)}<br><small>coming later</small></div></div>`);
    body.innerHTML = cols.join("");
    hideTreeHover();
    body.querySelectorAll(".tt-node").forEach((el) => {
      // click = show this ship in the port (the SELECT / BUY / RESEARCH buttons on the node do the rest); hover = the info card on the opposite side
      el.onclick = () => {
        treePick = el.dataset.id; previewId = treePick;
        body.querySelectorAll(".tt-node.pick").forEach((n) => n.classList.remove("pick")); el.classList.add("pick");
        renderCard(); renderPayPanel(); renderDock(); showShip(previewId);
      };
      el.onmouseenter = () => showTreeHover(el);
      el.onmouseleave = hideTreeHover;
    });
    body.onscroll = hideTreeHover;
    body.querySelectorAll("[data-sel]").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); previewId = b.dataset.sel; send({ type: "nv_select_ship", shipId: b.dataset.sel }); showShip(previewId); }; });
    body.querySelectorAll("[data-buy]").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); send({ type: "nv_buy_ship", shipId: b.dataset.buy }); }; });
    body.querySelectorAll("[data-res]").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); send({ type: "nv_set_research", shipId: b.dataset.res }); }; });
  }

  // ---- hover card: a miniature of the ship + its description, on the side of the screen OPPOSITE to the hovered ship (it never covers what the mouse is on)
  let thumbR = null, thumbScene = null, thumbCam = null; const thumbCache = new Map();
  function shipThumb(def) {
    if (thumbCache.has(def.id)) return thumbCache.get(def.id);
    let url = "";
    try {
      if (!thumbR) {
        thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        thumbR.setSize(318, 132, false); thumbR.setPixelRatio(1); thumbR.setClearColor(0x000000, 0);
        thumbScene = new THREE.Scene(); thumbCam = new THREE.PerspectiveCamera(36, 318 / 132, 0.5, 6000);
        thumbScene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 1.0));
        const sun = new THREE.DirectionalLight(0xfff1d6, 1.4); sun.position.set(120, 220, 90); thumbScene.add(sun);
      }
      const m = buildShipModel(def); for (const mt of m.userData.teamMats) mt.color.setHex(0x38bdf8);
      thumbScene.add(m);
      const L = def.length, R = L * 1.06 + def.beam;
      thumbCam.position.set(Math.sin(0.85) * R, def.freeboard * 2.1 + L * 0.075, Math.cos(0.85) * R); thumbCam.lookAt(0, def.freeboard * 1.2, 0);
      thumbR.render(thumbScene, thumbCam);
      url = thumbR.domElement.toDataURL("image/png");
      thumbScene.remove(m);
      m.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    } catch (e) { url = ""; }
    thumbCache.set(def.id, url);
    return url;
  }
  function hideTreeHover() { const h = document.getElementById("nyTreeHover"); if (h) h.style.display = "none"; }
  function showTreeHover(node) {
    const d = SHIPS[node.dataset.id]; if (!d) return;
    let h = document.getElementById("nyTreeHover");
    if (!h) { h = document.createElement("div"); h.id = "nyTreeHover"; document.body.appendChild(h); }
    const N = NATIONS.find((n) => n.id === d.nation), state = stateOf(d), s = sp(), rp = (s.researchXp && s.researchXp[d.id]) || 0;
    const img = shipThumb(d);
    const stLine = state === "buy" ? `Researched — ${fmt(d.price)} Silver to buy` : state === "research" ? `Research: ${fmt(rp)} / ${fmt(d.xpCost)} XP` : state === "sel" ? "In use" : state === "owned" ? "Owned" : state === "broken" ? "Owned — needs repair" : "Locked: own the previous ship first";
    const pros = (Array.isArray(d.pros) ? d.pros : []).map((x) => `<span class="ny-badge green">${esc(x)}</span>`).join(""), cons = (Array.isArray(d.cons) ? d.cons : []).map((x) => `<span class="ny-badge red">${esc(x)}</span>`).join("");
    h.innerHTML = `${img ? `<img class="th-img" src="${img}" alt="">` : ""}<div class="th-n">${N ? N.flag : ""} ${esc(d.name)}</div>
      <div class="th-b"><span class="ny-badge">TIER ${ROMAN[d.tier]}</span><span class="ny-badge">${d.year}</span><span class="ny-badge green">${esc(d.era || "")}</span><span class="ny-badge amber">${esc(d.role || "")}</span></div>
      <div style="color:#7dd3fc;font-weight:700">${stLine}</div>
      <div class="th-b"><span class="ny-badge blue">🎨 ${skinInfo(d).total} SKINS available • ${skinInfo(d).own} owned</span></div>
      <div class="th-g"><div><span>Freeboard</span><b>${d.freeboard.toFixed(1)} m</b></div><div><span>Top speed</span><b>${d.realKnots} kn</b></div><div><span>Gun power</span><b>${fmt(d.firepower)}</b></div><div><span>Turn circle</span><b>${Math.round(d.rMin)} m</b></div><div><span>Armour</span><b>${esc(d.armorText)}</b></div><div><span>Size</span><b>${d.length.toFixed(0)} × ${d.beam.toFixed(1)} m</b></div></div>
      <div class="th-a">${armamentLines(d).map(esc).join("<br>")}</div>${pros || cons ? `<div class="th-b">${pros}${cons}</div>` : ""}`;
    h.style.display = "flex";
    const r = node.getBoundingClientRect(), W = 318, hh = h.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, m = 18;
    const leftX = m, rightX = vw - W - m;
    let x = r.left + r.width / 2 < vw / 2 ? rightX : leftX;                                  // node on the left half -> card on the right (and vice versa)
    if (x < r.right && x + W > r.left) x = x === rightX ? leftX : rightX;                    // never on top of the hovered ship
    const y = Math.max(m, Math.min(vh - hh - m, r.top + r.height / 2 - hh / 2));
    h.style.left = x + "px"; h.style.top = y + "px";
  }

  // ------------------------------------------------------------------ payload window -------------------------------------------------------
  function openPay() { closeSkins(); closeFlags(); payOpen = true; document.getElementById("nyPay").classList.remove("hidden"); if (root) root.classList.add("pay-open"); renderPay(); }
  function closePay() { payOpen = false; const e = document.getElementById("nyPay"); if (e) e.classList.add("hidden"); if (root) root.classList.remove("pay-open"); }
  let payFlashT = 0;
  const payNoteText = (have) => (have ? "Changes are saved at once and apply to your next battle." : "You do not own this ship yet — you can already research and buy its equipment.");
  function flashPay(msg) {                                                         // a visible confirmation in the window header
    const n = document.getElementById("nyPayNote"); if (!n) return;
    n.textContent = "✔ " + msg; n.classList.add("pm-flash");
    clearTimeout(payFlashT); payFlashT = setTimeout(() => { const e = document.getElementById("nyPayNote"); if (e) { e.classList.remove("pm-flash"); e.textContent = payNoteText(owned(curDef().id)); } }, 3200);
  }
  function saveLoadout(def, lo, msg) {
    const clean = sanitizeLoadout(itemSp(), def, lo, isDev());
    const s = sp(); if (s.loadouts) s.loadouts[def.id] = clean;           // instant feedback; the server answers with the real profile
    send({ type: "nv_save_loadout", shipId: def.id, loadout: clean });
    renderPay(); renderPayPanel(); renderCard(); showShip(def.id);
    flashPay(msg || "Payload equipped — it applies to your next battle");
  }
  const MAX_SAVED = 8;
  function storePayload(shipId, slot, name, l) {                          // saved payload slots (like the aircraft's); the server keeps the real copy
    const s = sp(); if (!s.savedLoadouts) s.savedLoadouts = {};
    const list = s.savedLoadouts[shipId] || (s.savedLoadouts[shipId] = []);
    if (!(slot >= 0 && slot < list.length)) slot = list.length;
    if (slot >= MAX_SAVED) return false;
    const nm = String(name || "").replace(/<[^>]*>/g, "").replace(/[<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 24) || (list[slot] && list[slot].name) || `Payload ${slot + 1}`;
    list[slot] = { name: nm, lo: JSON.parse(JSON.stringify(l)) };
    send({ type: "nv_save_payload", shipId, slot, name: nm, loadout: l });
    return true;
  }
  function deletePayload(shipId, slot) {
    const s = sp(), list = s.savedLoadouts && s.savedLoadouts[shipId]; if (!list || !list[slot]) return;
    list.splice(slot, 1); if (!list.length) delete s.savedLoadouts[shipId];
    send({ type: "nv_delete_payload", shipId, slot });
  }
  function renderPay() {
    if (!payOpen) return;
    const hull = curDef(), s = sp(), is = itemSp(), dev = isDev(), have = owned(hull.id), def = viewDef(hull);
    document.getElementById("nyPayName").textContent = def.name.toUpperCase();
    document.getElementById("nyPayNote").textContent = payNoteText(have);
    document.getElementById("nyPaySilver").textContent = `${fmt(prof().credits || 0)} SILVER`;
    const items = listShipItems(def), lo = currentLoadout(def);
    const ownedIds = (group) => items.filter((i) => i.kind === "ammo" && i.group === group && isShipItemOwned(is, def, i, dev)).map((i) => i.id);
    // presets
    const presets = [];
    presets.push({ name: "STANDARD", desc: "Stock shells and torpedoes, no extra equipment.", lo: defaultLoadout(def) });
    const allr = defaultLoadout(def); for (const gr of ammoGroups(def)) allr.ammo[gr.group] = ownedIds(gr.group).slice(0, MAX_AMMO_PER_GROUP);
    allr.repair = true; allr.pump = true; allr.torp = lo.torp; allr.asm = lo.asm; allr.radar = lo.radar;
    presets.push({ name: "ALL-ROUNDER", desc: "Every owned shell type (up to 3 per battery), repair kits and pump if you own them.", lo: allr });
    const arm = defaultLoadout(def); for (const gr of ammoGroups(def)) arm.ammo[gr.group] = ownedIds(gr.group).sort((a, b) => ((AMMO_TYPES[a] || {}).base === "ap" ? 0 : 1) - ((AMMO_TYPES[b] || {}).base === "ap" ? 0 : 1)).slice(0, MAX_AMMO_PER_GROUP);
    arm.torp = lo.torp; arm.asm = lo.asm; arm.radar = lo.radar;
    presets.push({ name: "ARMOUR HUNTER", desc: "Armour-piercing shells first (belts, citadels).", lo: arm });
    const dc = defaultLoadout(def); dc.repair = true; dc.pump = true; dc.torp = lo.torp; dc.asm = lo.asm; dc.radar = lo.radar;
    presets.push({ name: "DAMAGE CONTROL", desc: "Stock shells with repair kits and the water pump.", lo: dc });
    for (const p of presets) p.lo.refit = Object.assign({}, lo.refit || {});          // presets change shells / modules of damage control, never the fitted armament
    const nOpt = {}; for (const i of items) { const k = i.kind + ":" + i.group; nOpt[k] = (nOpt[k] || 0) + 1; }
    const hasShellChoice = ammoGroups(def).some((gr) => nOpt["ammo:" + gr.group] > 1);
    if (!hasShellChoice) for (let i = presets.length - 1; i >= 0; i--) if (presets[i].name === "ALL-ROUNDER" || presets[i].name === "ARMOUR HUNTER") presets.splice(i, 1);     // nothing to choose: do not offer it
    // what is equipped right now (and which preset / saved payload it is)
    const sigOf = (x) => JSON.stringify(sanitizeLoadout(is, def, x, dev)), curSig = sigOf(lo);
    const rkP = items.find((i) => i.key === "mod:repair"), pkP = items.find((i) => i.key === "mod:pump");
    const ownRep = isShipItemOwned(is, def, rkP, dev), ownPump = isShipItemOwned(is, def, pkP, dev);
    for (const p of presets) { p.sig = sigOf(p.lo); p.need = []; if (p.name === "DAMAGE CONTROL") { if (!ownRep) p.need.push("repair kits"); if (!ownPump) p.need.push("water pump"); } }
    const findIt = (list, kind, id, slot) => list.find((i) => (kind === "refit" ? i.kind === "refit" && i.slot === slot && i.id === id : i.key === itemKey(kind, id)));
    const itemName = (kind, id, slot) => { const it = findIt(items, kind, id, slot); return it ? it.name : String(id); };
    const fit = [];
    for (const sl of refitSlots(hull)) { const c = (lo.refit && lo.refit[sl.id]) || "stock"; if (c !== "stock") fit.push(`<div class="ln"><b>${esc(sl.title)}</b> — ${esc(itemName("refit", c, sl.id))}</div>`); }
    for (const gr of ammoGroups(def)) fit.push(`<div class="ln"><b>${gr.group === "main" ? "Main" : "Secondary"} ${gr.cal} mm</b> — ${(lo.ammo[gr.group] || []).map((id, i) => `${i + 1}. ${esc(ammoName(id))}`).join(" • ") || "—"}</div>`);
    if (def.weapons.torp && lo.torp) fit.push(`<div class="ln"><b>Torpedoes</b> — ${esc(itemName("torp", lo.torp))}</div>`);
    if (def.weapons.asm && def.weapons.asm.length && lo.asm) fit.push(`<div class="ln"><b>Missiles</b> — ${esc(itemName("asm", lo.asm))}</div>`);
    if (lo.radar) fit.push(`<div class="ln"><b>Radar</b> — ${esc(itemName("radar", lo.radar))}</div>`);
    fit.push(`<div class="ln"><b>Damage control</b> — ${lo.repair ? "🔧 repair kits ×10" : "no repair kits"} • ${lo.pump ? "💧 water pump" : "no pump"}</div>`);
    const loShort = (l) => {
      const hv = variantDef(hull, (l && l.refit) || {}), its = listShipItems(hv), nm = (kind, id, slot) => { const it = findIt(its, kind, id, slot); return it ? it.name : String(id); };
      const out = [];
      for (const [slot, id] of Object.entries((l && l.refit) || {})) out.push(nm("refit", id, slot));
      for (const gr of ammoGroups(hv)) { const ids = (l.ammo && l.ammo[gr.group]) || []; if (ids.length) out.push(`${gr.group === "main" ? "M" : "S"}: ${ids.map(ammoName).join("/")}`); }
      if (hv.weapons.torp && l.torp) out.push(nm("torp", l.torp));
      if (hv.weapons.asm && hv.weapons.asm.length && l.asm) out.push(nm("asm", l.asm));
      if (l.repair) out.push("🔧"); if (l.pump) out.push("💧");
      return out.join(" • ");
    };
    const saved = (is.savedLoadouts[hull.id] || []).filter((e) => e && e.lo);
    const pe = document.getElementById("nyPayPresets");
    const oldIn = pe.querySelector("#nyPayNewName"), keepName = oldIn ? oldIn.value : "", keepFocus = !!oldIn && document.activeElement === oldIn;
    pe.innerHTML = `<div class="pm-box pm-fit"><div style="font-weight:900;font-size:.78rem;color:#facc15">⚓ EQUIPPED NOW</div>${fit.join("")}</div>`
      + presets.map((p, i) => { const eq = p.sig === curSig, lock = p.need.length > 0;
        return `<div class="pm-box"><div style="font-weight:900;font-size:.8rem">${p.name}${eq && !lock ? ' <span class="ny-badge green" style="font-size:.58rem">EQUIPPED</span>' : ""}</div><div class="ny-line ny-muted">${p.desc}</div>${lock ? `<div class="pm-miss">Needs ${p.need.join(" + ")} — research and buy it in the items column.</div>` : ""}<button class="ny-btn sm ${eq && !lock ? "green" : "blue"}" data-p="${i}" ${!have || eq || lock ? "disabled" : ""}>${lock ? "🔒 Locked" : eq ? "✔ Equipped" : "Equip"}</button></div>`; }).join("")
      + `<div class="pm-h" style="margin-top:4px">MY SAVED PAYLOADS <span class="ny-muted" style="font-weight:700">(${saved.length} / ${MAX_SAVED})</span></div>`
      + (saved.length ? saved.map((e, i) => { const eq = sigOf(e.lo) === curSig, diff = sigOf(e.lo) !== JSON.stringify(e.lo);
          return `<div class="pm-box ${eq ? "own" : ""}"><div style="font-weight:900;font-size:.8rem">${esc(e.name)}${eq ? ' <span class="ny-badge green" style="font-size:.58rem">EQUIPPED</span>' : ""}</div><div class="ny-line ny-muted">${esc(loShort(e.lo)) || "Standard fit"}</div>${diff ? '<div class="pm-miss">Some of its items are no longer available.</div>' : ""}<div class="pm-sv"><button class="ny-btn sm blue" data-sveq="${i}" ${!have || eq ? "disabled" : ""}>${eq ? "✔ Equipped" : "Equip"}</button><button class="ny-btn sm" data-svow="${i}" ${have ? "" : "disabled"} title="Replace this slot with what is equipped now">Overwrite</button><button class="ny-btn sm red" data-svdel="${i}" title="Delete this saved payload">🗑</button></div></div>`; }).join("")
        : `<div class="ny-line ny-muted">Nothing saved yet — set up your fit below (or pick a preset), then save it here to load it again with one click.</div>`)
      + `<div class="pm-box"><input class="pm-name" id="nyPayNewName" maxlength="24" placeholder="Name this payload…" ${have && saved.length < MAX_SAVED ? "" : "disabled"}><button class="ny-btn sm green" id="nyPayNewSave" ${have && saved.length < MAX_SAVED ? "" : "disabled"}>💾 Save what is equipped now</button>${saved.length >= MAX_SAVED ? '<div class="pm-miss">Slots full — delete one first.</div>' : ""}</div>`;
    pe.querySelectorAll("[data-p]").forEach((b) => { b.onclick = () => saveLoadout(def, presets[Number(b.dataset.p)].lo); });
    pe.querySelectorAll("[data-sveq]").forEach((b) => { b.onclick = () => saveLoadout(def, saved[Number(b.dataset.sveq)].lo, `“${saved[Number(b.dataset.sveq)].name}” equipped — it applies to your next battle`); });
    pe.querySelectorAll("[data-svow]").forEach((b) => { b.onclick = () => { const i = Number(b.dataset.svow); if (storePayload(hull.id, i, saved[i].name, lo)) { renderPay(); flashPay(`“${saved[i].name}” overwritten with the equipped fit`); } }; });
    pe.querySelectorAll("[data-svdel]").forEach((b) => { b.onclick = () => { const i = Number(b.dataset.svdel), nm = saved[i].name; deletePayload(hull.id, i); renderPay(); flashPay(`“${nm}” deleted`); }; });
    const nameIn = pe.querySelector("#nyPayNewName"), saveBtn = pe.querySelector("#nyPayNewSave");
    if (nameIn && keepName) { nameIn.value = keepName; if (keepFocus) { try { nameIn.focus(); nameIn.setSelectionRange(keepName.length, keepName.length); } catch (e) { /* ignore */ } } }
    if (nameIn) { nameIn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && saveBtn) saveBtn.click(); }); nameIn.addEventListener("keyup", (e) => e.stopPropagation()); }
    if (saveBtn) saveBtn.onclick = () => { const nm = (nameIn && nameIn.value) || ""; if (storePayload(hull.id, saved.length, nm, lo)) { renderPay(); flashPay(`Payload “${(sp().savedLoadouts[hull.id] || []).slice(-1)[0].name}” saved`); } };
    // custom
    const ce = document.getElementById("nyPayCustom"), parts = [];
    for (const sl of refitSlots(hull)) {                                              // modular armament: only what this hull really could carry
      const its = items.filter((i) => i.kind === "refit" && i.slot === sl.id && isShipItemOwned(is, def, i, dev));
      const cur = (lo.refit && lo.refit[sl.id]) || "stock", curIt = its.find((i) => i.id === cur);
      parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#7dd3fc">MODULE • ${esc(sl.title.toUpperCase())}</div><div class="ny-line ny-muted">${esc(sl.desc)}</div>
        <select data-rf="${sl.id}" ${have ? "" : "disabled"}>${its.map((i) => `<option value="${i.id}" ${cur === i.id ? "selected" : ""}>${esc(i.isDefault ? "Standard fit" : i.name)}</option>`).join("")}</select>
        ${curIt && curIt.delta ? `<div class="ny-line" style="color:#fde68a;font-weight:700">${esc(curIt.delta)}</div>` : ""}
        ${its.length < sl.options.length + 1 ? `<div class="ny-line ny-muted">More options below: research and buy them first.</div>` : ""}</div>`);
    }
    for (const gr of ammoGroups(def)) {
      const opts = ownedIds(gr.group), cur = lo.ammo[gr.group] || [];
      const nAll = nOpt["ammo:" + gr.group] || 0; if (nAll < 2) continue;              // a single shell type: nothing to choose, nothing to show
      const slots = [];
      for (let i = 0; i < Math.min(MAX_AMMO_PER_GROUP, nAll); i++) {
        slots.push(`<div class="pm-row" style="display:flex;gap:6px;align-items:center"><span class="ny-badge" style="min-width:18px;justify-content:center">${i + 1}</span><select data-g="${gr.group}" data-i="${i}" ${have ? "" : "disabled"}>${i > 0 ? `<option value="">— empty —</option>` : ""}${opts.map((id) => `<option value="${id}" ${cur[i] === id ? "selected" : ""}>${esc(ammoName(id))}</option>`).join("")}</select></div>`);
      }
      parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#fde68a">${gr.group === "main" ? "MAIN BATTERY" : "SECONDARY BATTERY"} • ${gr.cal} mm ×${gr.n}</div><div class="ny-line ny-muted">Slot 1 is loaded first; Q cycles the others in battle.</div>${slots.join("")}</div>`);
    }
    if (def.weapons.torp && (nOpt["torp:torp"] || 0) > 1) {
      const topts = items.filter((i) => i.kind === "torp" && isShipItemOwned(is, def, i, dev));
      parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#fde68a">TORPEDOES • ${def.weapons.torp.tubes} tubes</div><select data-t="1" ${have ? "" : "disabled"}>${topts.map((i) => `<option value="${i.id}" ${lo.torp === i.id ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select></div>`);
    }
    if (def.weapons.asm && def.weapons.asm.length && (nOpt["asm:asm"] || 0) > 1) {
      const aopts = items.filter((i) => i.kind === "asm" && isShipItemOwned(is, def, i, dev));
      parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#fde68a">ANTI-SHIP MISSILES • ${def.weapons.asm.reduce((n, m) => n + m.count, 0)} rounds</div><select data-a="1" ${have ? "" : "disabled"}>${aopts.map((i) => `<option value="${i.id}" ${lo.asm === i.id ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select></div>`);
    }
    {
      const ropts = items.filter((i) => i.kind === "radar" && isShipItemOwned(is, def, i, dev));
      if (ropts.length && (nOpt["radar:radar"] || 0) > 1) parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#fde68a">RADAR</div><div class="ny-line ny-muted">Everything it detects is shared with the team.</div><select data-r="1" ${have ? "" : "disabled"}>${ropts.map((i) => `<option value="${i.id}" ${lo.radar === i.id ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select></div>`);
    }
    const rk = items.find((i) => i.key === "mod:repair"), pk = items.find((i) => i.key === "mod:pump");
    const rOwn = isShipItemOwned(is, def, rk, dev), pOwn = isShipItemOwned(is, def, pk, dev);
    parts.push(`<div class="pm-box"><div style="font-weight:900;font-size:.78rem;color:#fde68a">DAMAGE CONTROL</div>
      <label class="pm-chk"><input type="checkbox" data-m="repair" ${lo.repair ? "checked" : ""} ${rOwn && have ? "" : "disabled"}> 🔧 Repair kits ×10 ${rOwn ? "" : '<span class="ny-muted">(not owned)</span>'}</label>
      <label class="pm-chk"><input type="checkbox" data-m="pump" ${lo.pump ? "checked" : ""} ${pOwn && have ? "" : "disabled"}> 💧 Water pump ${pOwn ? "" : '<span class="ny-muted">(not owned)</span>'}</label></div>`);
    ce.innerHTML = parts.join("");
    const collect = () => {
      const n = JSON.parse(JSON.stringify(lo));
      ce.querySelectorAll("select[data-g]").forEach((sel) => { const g = sel.dataset.g; if (!n._tmp) n._tmp = {}; if (!n._tmp[g]) n._tmp[g] = []; n._tmp[g][Number(sel.dataset.i)] = sel.value; });
      for (const g of Object.keys(n._tmp || {})) { const seen = []; for (const id of n._tmp[g]) if (id && !seen.includes(id)) seen.push(id); n.ammo[g] = seen; }
      delete n._tmp;
      n.refit = {}; ce.querySelectorAll("select[data-rf]").forEach((sel) => { if (sel.value && sel.value !== "stock") n.refit[sel.dataset.rf] = sel.value; });
      const ts = ce.querySelector("select[data-t]"); if (ts) n.torp = ts.value;
      const as = ce.querySelector("select[data-a]"); if (as) n.asm = as.value;
      const rs = ce.querySelector("select[data-r]"); if (rs) n.radar = rs.value;
      ce.querySelectorAll("input[data-m]").forEach((c) => { n[c.dataset.m] = c.checked; });
      return n;
    };
    ce.querySelectorAll("select,input").forEach((el) => { el.onchange = () => saveLoadout(def, collect()); });
    // items
    const ie = document.getElementById("nyPayItems");
    ie.innerHTML = items.filter((it) => !(it.isDefault && (it.kind === "refit" || (nOpt[it.kind + ":" + it.group] || 0) < 2))).map((it) => {
      const ownedIt = isShipItemOwned(is, def, it, dev), unl = isShipItemUnlocked(is, def, it, dev), xp = (is.itemXp[def.id] || {})[it.key] || 0, tgt = is.itemTargets[def.id] === it.key;
      let st = "";
      if (it.isDefault) st = `<span class="ny-badge green">STANDARD</span>`;
      else if (ownedIt) st = `<span class="ny-badge green">OWNED</span>`;
      else if (unl) st = `<button class="ny-btn amber sm" data-buy="${it.key}">BUY — ${fmt(it.price)} SILVER</button>`;
      else st = `<div class="ny-track"><i style="width:${Math.min(100, Math.round(xp / Math.max(1, it.xpCost) * 100))}%"></i></div><div class="ny-line ny-mono">${fmt(xp)} / ${fmt(it.xpCost)} XP • ${fmt(it.price)} Silver</div><button class="ny-btn sm ${tgt ? "" : "green"}" data-res="${tgt ? "" : it.key}" ${have ? "" : "disabled"}>${tgt ? "🔬 RESEARCHING (click to stop)" : "🔬 RESEARCH"}</button>`;
      return `<div class="pm-box ${tgt ? "tgt" : ownedIt ? "own" : ""}"><div style="display:flex;justify-content:space-between;gap:6px"><b style="font-size:.76rem">${esc(it.name)}</b><span class="ny-badge" style="font-size:.58rem">${KIND_LABEL[it.kind] || ""}</span></div><div class="ny-line ny-muted">${esc(it.info)}</div>${it.delta ? `<div class="ny-line" style="color:#fde68a;font-weight:700">${esc(it.delta)}</div>` : ""}${it.pros ? `<div class="ny-line ny-pro">▲ ${esc(it.pros)}</div>` : ""}${it.cons ? `<div class="ny-line ny-con">▼ ${esc(it.cons)}</div>` : ""}${st}</div>`;
    }).join("");
    ie.querySelectorAll("[data-buy]").forEach((b) => { b.onclick = () => send({ type: "nv_buy_item", shipId: def.id, key: b.dataset.buy }); });
    ie.querySelectorAll("[data-res]").forEach((b) => { b.onclick = () => send({ type: "nv_set_item_target", shipId: def.id, key: b.dataset.res }); });
  }

  function renderAll() { if (!built) return; renderTop(); renderCard(); renderPayPanel(); renderDock(); renderTree(); renderPay(); const d = curDef(); if (d) showShip(d.id); }

  // ------------------------------------------------------------------ 3D preview ----------------------------------------------------------
  function skyTexture() {
    const c = document.createElement("canvas"); c.width = 8; c.height = 256; const g = c.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "#2f6fb0"); gr.addColorStop(0.55, "#8fc0e6"); gr.addColorStop(0.78, "#d6e8f2"); gr.addColorStop(1, "#c4d9e6");
    g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
    const tex = new THREE.CanvasTexture(c); tex.needsUpdate = true; return tex;
  }
  function ensureRenderer() {
    if (renderer) return true;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      scene = new THREE.Scene();
      try { scene.background = skyTexture(); } catch (e) { scene.background = new THREE.Color(0x9cc4e4); }
      scene.fog = new THREE.Fog(0xcddfe9, 500, 4300);
      camera = new THREE.PerspectiveCamera(46, 1, 0.5, 7000);
      scene.add(new THREE.HemisphereLight(0xdbeafe, 0x39506a, 1.0));
      const sun = new THREE.DirectionalLight(0xfff1d6, 1.45); sun.position.set(120, 220, 90); scene.add(sun);
      try { port = createPort(scene); }                                          // the harbour: sea, quay, cranes, vehicles, city, sky (navalPort.js)
      catch (e) {
        console.warn("[naval] harbour scenery failed, plain sea instead", e); port = null;
        const g = new THREE.PlaneGeometry(5600, 5600, 56, 56); g.rotateX(-Math.PI / 2);
        water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x1b6a96, roughness: 0.5, metalness: 0.25, flatShading: true })); scene.add(water);
        const pos = g.attributes && g.attributes.position; waterBase = pos ? Float32Array.from(pos.array) : null;
      }
      return true;
    } catch (e) { console.warn("[naval] shipyard preview unavailable", e); renderer = null; return false; }
  }
  // a quay with bollards, fenders and a harbour crane next to the ship: a "shipyard" setting that scales with the hull
  function buildQuay(def) {
    const g = new THREE.Group(), L = def.length, B = def.beam;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8e9399, roughness: 0.95, metalness: 0.05 }), dark = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.7, metalness: 0.4 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.6, metalness: 0.4 }), rubber = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.9 });
    const x0 = -(B / 2 + 9), len = L * 1.7;
    const q = new THREE.Mesh(new THREE.BoxGeometry(46, 4, len), concrete); q.position.set(x0 - 23, -0.4, 0); g.add(q);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, len), dark); lip.position.set(x0 - 0.8, 1.8, 0); g.add(lip);
    for (let i = -3; i <= 3; i++) {
      const z = i * L * 0.22;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.2, 10), dark); b.position.set(x0 - 2.2, 2.4, z); g.add(b);
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 2.6, 10), rubber); f.rotation.x = Math.PI / 2; f.position.set(x0 + 0.2, -0.2, z + L * 0.11); g.add(f);
    }
    // portal crane
    const cx = x0 - 14, cz = -L * 0.2, H = Math.max(26, L * 0.28);
    for (const dz of [-6, 6]) for (const dx of [-5, 5]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, H, 1.2), steel); leg.position.set(cx + dx, 2 + H / 2, cz + dz); g.add(leg); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(13, 2.2, 15), steel); beam.position.set(cx, 2 + H, cz); g.add(beam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(2, 2, H * 1.5), steel); boom.position.set(cx + 6.5 + (B / 2) * 0.8, 2 + H + 3, cz); boom.rotation.set(0, Math.PI / 2, 0); boom.scale.set(1, 1, 1); g.add(boom);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.5 })); cab.position.set(cx, 4 + H, cz + 7); g.add(cab);
    return g;
  }
  function showShip(id) {
    if (!ensureRenderer()) return;
    const hull = SHIPS[id]; if (!hull) return;
    const def = viewDef(hull);
    const skin = shownSkin(id), flag = shownFlag(id), key = id + "|" + skin + "|" + flag + "|" + def.armStr;
    if (shownKey === key) return;
    shownKey = key; shownId = id;
    if (shipRoot) { scene.remove(shipRoot); shipRoot = null; }
    if (quay) { scene.remove(quay); quay = null; }
    try {
      shipRoot = buildShipModel(def);
      if (skin) applyShipSkin(shipRoot, def, skin);
      if (flag) { let topY = 0; try { shipRoot.updateMatrixWorld(true); topY = new THREE.Box3().setFromObject(shipRoot).max.y; } catch (e) { /* the flag then uses its default size */ } addShipFlag(shipRoot, def, flag, topY); }
      const tm = shipRoot.userData.teamMats; for (const m of tm) m.color.setHex(0x38bdf8);
      shipRoot.position.y = 0;
      scene.add(shipRoot);
      if (port) port.setShip(def); else { quay = buildQuay(def); scene.add(quay); }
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
    tickShipSkins(t);
    tickShipFlags(t);
    resizeView();
    {                                                                            // payload drawer open: slide the ship into the free area on the left
      const cardW = Math.min(1000, rtW - 28), want = payOpen && rtW > 900 ? (rtW - (rtW - cardW - 28)) / 2 / rtW : 0;
      payShift += (want - payShift) * Math.min(1, dt * 7);
      if (Math.abs(payShift) > 0.002) camera.setViewOffset(rtW, rtH, payShift * rtW, 0, rtW, rtH);
      else if (camera.view && camera.view.enabled) camera.clearViewOffset();
    }
    if (!dragging && idle > 2.5) orbYaw += dt * 0.22;
    orbDist += (orbTarget - orbDist) * Math.min(1, dt * 6);
    const R = orbDist, cy = Math.cos(orbPitch), tgtY = (SHIPS[shownId] ? SHIPS[shownId].freeboard + 2 : 4);
    camera.position.set(Math.sin(orbYaw) * cy * R, tgtY + Math.sin(orbPitch) * R, Math.cos(orbYaw) * cy * R);
    camera.lookAt(0, tgtY, 0);
    if (shipRoot) {
      shipRoot.position.y = Math.sin(t * 0.9) * 0.14;
      shipRoot.rotation.z = Math.sin(t * 0.7) * 0.018; shipRoot.rotation.x = Math.sin(t * 0.55 + 1) * 0.014;
      const ud = shipRoot.userData;
      if (ud.radars) for (const r of ud.radars) { if (r && r.rotation) r.rotation.y += dt * 2.2; }
    }
    if (port) { try { port.update(dt, camera); } catch (e) { console.warn("[naval] harbour update failed", e); port = null; } }
    if (water && waterBase) {
      const pos = water.geometry.attributes.position, a = pos.array;
      for (let i = 0; i < a.length; i += 3) { const x = waterBase[i], z = waterBase[i + 2]; a[i + 1] = Math.sin(x * 0.045 + t * 1.1) * 0.5 + Math.cos(z * 0.052 + t * 0.8) * 0.4; }
      pos.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------------ public ---------------------------------------------------------------
  return {
    show() {
      build(); open = true; root.classList.remove("hidden");
      const s = sp(), cur = SHIPS[s.selected];
      if (cur && (!previewId || !SHIPS[previewId])) { previewId = cur.id; treeNation = cur.nation; }
      renderAll();
      try { if (D.dockSettings) D.dockSettings(q("#nyCtl")); } catch (e) { /* ignore */ }
    },
    hide() { open = false; if (root) { root.classList.add("hidden"); closeTree(); closePay(); closeSkins(); closeFlags(); } },
    refresh() { if (open) renderAll(); },
    isOpen: () => open,
    frame,
    setMaps(list, wlist) {
      if (Array.isArray(list) && list.length) { maps = [{ id: "random", name: "Random sea" }].concat(list); if (built) fillMaps(); }
      if (Array.isArray(wlist) && wlist.length) { weathers = [{ id: "random", name: "Random Weather", icon: "🎲" }].concat(wlist); if (built) fillWeathers(); }
    },
    setSquad(sq) { squad = sq || null; if (built) { renderSquad(); if (open) renderTop(); } },
    setQueue(state) { queueState = state; if (open) renderTop(); },
    setLoading(on, text) { if (!built) return; q("#nyLoad").classList.toggle("on", !!on); if (text) q("#nyLoadTxt").textContent = text; },
    focusShip(id) { const d = SHIPS[id]; if (d) { treeNation = d.nation; previewId = id; if (open) renderAll(); } }
  };
}
