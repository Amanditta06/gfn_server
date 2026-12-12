// =========================================================================
// ha/shipItems.js — HEAVY AIR Naval: the "payload" of a ship — shell types per gun group, torpedo types and the two damage-control modules (repair kits, bilge pump).
// Same economy as the aircraft payload window: every non-default item is UNLOCKED WITH XP (research target per ship, 40 % of the match XP, 100 % when the ship has no
// other research target) and then BOUGHT WITH SILVER (silver is shared by all game modes).  DEV accounts own everything.
// Which shells / torpedoes a ship may carry follows the real service history of her nation, era and gun calibre (data is approximate: it only has to be believable).
// Pure data + helpers, no THREE. Used by the server (validation / stats) and by the shipyard UI (lists / costs).
// =========================================================================
import { refitSlots, variantDef, refitDelta } from "./shipRefits.js";
import { TORPEDO_TYPES, torpedoStats, AShM_TYPES, missileDamage, missileOptions, RADAR_TYPES, radarOptions, torpedoOptions, GUIDE_LABEL } from "./shipWeapons.js";
export { torpedoOptions };
export { variantDef, refitSlots };

export const SHIP_ITEM_XP_SHARE = 0.40;
export const MAX_AMMO_PER_GROUP = 3;
export const itemKey = (kind, id, group) => (group ? `${kind}:${group}:${id}` : `${kind}:${id}`);

// ------------------------------------------------------------------ shell types ---------------------------------------------------------------
// base "ap" uses the gun's AP penetration (~0.95 x calibre) and blast; base "he" the contact-fuzed HE (pen ~0.2 x calibre).  Multipliers shape the type.
export const AMMO_TYPES = {
  ap:   { name: "AP",              base: "ap", penMul: 1.00, dmgMul: 1.00, pros: "Best penetration of belts and decks", cons: "Little blast: hurts a weapon / radar only on a DIRECT hit; goes straight through thin hulls" },
  apc:  { name: "APC (capped)",    base: "ap", penMul: 1.08, dmgMul: 1.00, pros: "Capped nose: bites armour at the edge of its range", cons: "Heavier, a little slower to produce" },
  sap:  { name: "SAP (semi-AP)",   base: "ap", penMul: 0.58, dmgMul: 1.55, pros: "Much more blast inside the ship", cons: "Cannot defeat a heavy belt" },
  cpbc: { name: "CPBC",            base: "ap", penMul: 0.72, dmgMul: 1.35, pros: "Compromise round: fair penetration and a real burst", cons: "Neither as deep as AP nor as violent as HE" },
  cp:   { name: "Common (CP)",     base: "ap", penMul: 0.66, dmgMul: 1.40, pros: "All-rounder against cruisers and destroyers", cons: "Poor against armoured belts" },
  he:   { name: "HE",              base: "he", penMul: 1.00, dmgMul: 1.00, pros: "Big blast, opens thin plating, wrecks weapons and radar around the burst (area damage)", cons: "Bursts on a belt without hurting it" },
  hc:   { name: "HC (high capacity)", base: "he", penMul: 0.90, dmgMul: 1.14, pros: "Thin-walled shell with a bigger charge", cons: "Even less armour penetration" },
  hebf: { name: "HE base-fuze",    base: "he", penMul: 1.60, dmgMul: 0.95, pros: "Delayed fuze: bursts after crossing the plating", cons: "Slightly smaller blast" }
};
const apAllowed = (cal, year) => cal >= 76 && !(year >= 1960 && cal <= 130);
/** [defaultIds..., lockedIds...] shell types a gun of this calibre could fire in this nation / year */
export function ammoRule(nation, year, cal) {
  if (cal < 76) return ["he"];
  const out = ["he"];
  if (apAllowed(cal, year)) out.unshift("ap");                       // AP first: it has always been a base option of the game
  if (year >= 1960) { if (cal >= 100) out.push("hc"); return out; }
  const big = cal >= 280, heavy = cal >= 150, mid = cal >= 100;
  switch (nation) {
    case "usa":
      if (big && year >= 1920) out.push("apc");
      if (heavy && year >= 1915) out.push("cp");
      else if (mid && year >= 1934) out.push("cp");
      else if (cal >= 76 && year >= 1930) out.push("cp");
      if (cal >= 127 && year >= 1943) out.push("hc");
      break;
    case "japan":
      if (cal >= 150 && year >= 1925) out.push("apc");
      if (cal >= 100 && year >= 1933) out.push("hc");
      break;
    case "germany":
      if (heavy && year >= 1920) out.push("apc");
      if (mid && year >= 1936) out.push("hebf");
      break;
    case "britain":
      if (big && year >= 1920) out.push("apc");
      if (mid && year >= 1925) out.push("cpbc");
      else if (cal >= 76 && year >= 1930) out.push("cpbc");
      break;
    case "ussr":
      if (cal >= 180 && year >= 1935) out.push("apc");
      if (cal >= 100 && year >= 1930) out.push("sap");
      break;
    default:
      if (year >= 1945 && mid) out.push("hc");
  }
  return out;
}

// ------------------------------------------------------------------ item list -----------------------------------------------------------------------
const round10 = (v) => Math.round(v / 10) * 10, round50 = (v) => Math.round(v / 50) * 50;
const ammoXp = (tier, cal) => Math.max(60, round10(60 + tier * 45 + cal * 0.4));
const ammoPrice = (tier, cal) => Math.max(300, round50(300 + tier * 220 + cal * 2.2));
/** gun groups of a ship that can choose a shell: "main" and "sec" (calibre >= 76 mm) */
export function ammoGroups(def) {
  const g = {};
  for (const m of def.mounts) {
    if (m.group !== "main" && m.group !== "sec") continue;
    if (!g[m.group] || m.cal > g[m.group].cal) g[m.group] = { group: m.group, cal: m.cal, n: 0 };
  }
  for (const m of def.mounts) if (g[m.group]) g[m.group].n++;
  return Object.values(g);
}
export function listShipItems(def) {
  const out = [], tier = def.tier || 1;
  for (const gr of ammoGroups(def)) {
    const rule = ammoRule(def.nation, def.year, gr.cal);
    const defaults = rule.filter((id) => id === "he" || id === "ap");
    rule.forEach((id) => {
      const a = AMMO_TYPES[id]; if (!a) return;
      const isDefault = defaults.includes(id);
      out.push({ kind: "ammo", group: gr.group, id, key: itemKey("ammo", id, gr.group), name: `${a.name} — ${gr.group === "main" ? "main guns" : "secondary"} ${gr.cal} mm`, short: a.name, isDefault,
        xpCost: isDefault ? 0 : ammoXp(tier, gr.cal), price: isDefault ? 0 : ammoPrice(tier, gr.cal), massKg: 0,
        info: `${a.base === "ap" ? "Armour-piercing family" : "High-explosive family"} • pen x${a.penMul.toFixed(2)} • blast x${a.dmgMul.toFixed(2)}`, pros: a.pros, cons: a.cons });
    });
  }
  if (def.weapons.torp) {
    const stock = def.weapons.torp.id;
    for (const id of torpedoOptions(def)) {
      const t = TORPEDO_TYPES[id], st = torpedoStats(id), isDefault = id === stock;
      const guided = t.guid !== "straight";
      out.push({ kind: "torp", group: "torp", id, key: itemKey("torp", id), name: `${t.name} (${t.cal} mm)`, short: t.name, isDefault,
        xpCost: isDefault ? 0 : Math.round((200 + tier * 60 + (guided ? 120 : 0)) / 10) * 10, price: isDefault ? 0 : round50(1200 + tier * 350 + t.warhead * 2 + (guided ? 900 : 0)), massKg: 0,
        info: `${GUIDE_LABEL[t.guid] || "Straight runner"} • ${t.kn} kn • ${(st.range / 1000).toFixed(1)} km • ${t.warhead} kg warhead • track ${t.trail >= 0.7 ? "bright" : t.trail >= 0.35 ? "faint" : "almost invisible"}`,
        pros: t.pros || (t.kn >= 44 ? "Fast: hard to dodge" : "Dependable"), cons: t.cons || (t.kn <= 32 ? "Slow: easy to evade" : "") });
    }
  }
  if (def.weapons.asm && def.weapons.asm.length) {
    const stock = def.weapons.asm[0].type;
    for (const id of missileOptions(def)) {
      const a = AShM_TYPES[id], isDefault = id === stock;
      out.push({ kind: "asm", group: "asm", id, key: itemKey("asm", id), name: a.name, short: a.name, isDefault,
        xpCost: isDefault ? 0 : Math.round((260 + tier * 70) / 10) * 10, price: isDefault ? 0 : round50(1500 + tier * 420 + a.warhead * 2.2), massKg: 0,
        info: `${a.prof === "skim" ? "Sea-skimmer" : a.prof === "high" ? "High-altitude cruise + dive" : "High-low profile"} • ${a.guid === "ir" ? "imaging IR seeker" : a.guid === "inertial" ? "inertial + active seeker" : "active radar seeker"} • Mach ${(a.speed / 340).toFixed(1)} • ${(a.range / 1000).toFixed(1)} km • ${a.warhead} kg warhead (~${missileDamage(id)} dmg)`,
        pros: a.pros, cons: a.cons });
    }
  }
  if (radarOptions(def)[0] !== "none" || radarOptions(def).length > 1) {
    const stock = radarOptions(def)[0];
    for (const id of radarOptions(def)) {
      const r = RADAR_TYPES[id]; if (id === "none") continue;
      const isDefault = id === stock;
      out.push({ kind: "radar", group: "radar", id, key: itemKey("radar", id), name: r.name, short: r.name, isDefault,
        xpCost: isDefault ? 0 : Math.round((180 + tier * 55 + r.range / 250) / 10) * 10, price: isDefault ? 0 : round50(900 + tier * 330 + r.range / 12), massKg: 0,
        info: `Detection ${(r.range / 1000).toFixed(1)} km on a large ship • small boats x${r.small.toFixed(2)}${r.air ? " • also tracks aircraft" : ""} • your team sees what your radar sees`,
        pros: r.pros || "Longer eyes for the whole team", cons: r.cons || "" });
    }
  }
  // modular armament (refits): one stock option + the real alternatives of this hull, per slot
  const baseDef = def.base || def, slotMul = { gun: 1.7, conv: 1.9, sam: 1.25, ciws: 1.1, gunboat: 0.9 };
  for (const sl of refitSlots(baseDef)) {
    out.push({ kind: "refit", group: "refit:" + sl.id, slot: sl.id, slotTitle: sl.title, id: "stock", key: itemKey("refit", "stock", sl.id), name: `${sl.title}: standard fit`, short: "Standard fit", isDefault: true, xpCost: 0, price: 0, massKg: 0, info: sl.desc, pros: "", cons: "" });
    for (const o of sl.options) {
      const mul = slotMul[sl.id] || 1;
      out.push({ kind: "refit", group: "refit:" + sl.id, slot: sl.id, slotTitle: sl.title, id: o.id, key: itemKey("refit", o.id, sl.id), name: o.name, short: o.name, isDefault: false,
        xpCost: Math.round((150 + tier * 70) * mul / 10) * 10, price: Math.round((1000 + tier * 420) * mul / 50) * 50, massKg: 0,
        info: `${o.desc}`, delta: refitDelta(baseDef, sl.id, o.id), pros: "", cons: "" });
    }
  }
  out.push({ kind: "mod", group: "mod", id: "repair", key: itemKey("mod", "repair"), name: "Damage-control kits (x10)", short: "Repair kits", isDefault: false,
    xpCost: round10(120 + tier * 70), price: round50(900 + tier * 500), massKg: 0,
    info: "10 consumable kits • repair ALL holes, broken screws and damaged or destroyed weapons / radar • time grows with the number of items to fix • one kit at a time, 20 s before the next one",
    pros: "Stops the flooding for good (water stays inside)", cons: "Does not remove water; kits come back only when you resupply" });
  out.push({ kind: "mod", group: "mod", id: "pump", key: itemKey("mod", "pump"), name: "Bilge pump", short: "Water pump", isDefault: false,
    xpCost: round10(100 + tier * 60), price: round50(700 + tier * 400), massKg: 0,
    info: "Unlimited uses • pumps the water out until empty (time depends on the water aboard) • 30 s cooldown afterwards, reset when you resupply",
    pros: "Gives the hull its buoyancy and trim back", cons: "Does not plug holes: the water returns if they stay open" });
  return out;
}
export const findShipItem = (def, key) => listShipItems(def).find((it) => it.key === key) || null;

// ------------------------------------------------------------------ ownership (mirrors the aircraft isItemUnlocked / isItemOwned) -----------------------------
export function ensureShipItemProfile(sp) {
  for (const k of ["itemTargets", "itemXp", "itemUnlocked", "itemOwned", "loadouts"]) if (!sp[k] || typeof sp[k] !== "object" || Array.isArray(sp[k])) sp[k] = {};
  return sp;
}
export function isShipItemUnlocked(sp, def, item, isDev) {
  if (!item) return false;
  if (item.isDefault || isDev) return true;
  return (sp.itemUnlocked?.[def.id] || []).includes(item.key) || isShipItemOwned(sp, def, item, isDev);
}
export function isShipItemOwned(sp, def, item, isDev) {
  if (!item) return false;
  if (item.isDefault || isDev) return true;
  return (sp.itemOwned?.[def.id] || []).includes(item.key);
}
/** share of a match's XP goes to the item being researched on this ship; returns { applied, itemName, unlocked, xpNow, xpNeed, leftover } */
export function applyShipItemXp(sp, def, rawXp, hasResearchTarget, isDev) {
  const none = { applied: 0, itemName: null, unlocked: false, xpNow: 0, xpNeed: 0, leftover: rawXp };
  if (!sp || !def || !(rawXp > 0) || isDev) return none;
  ensureShipItemProfile(sp);
  const key = sp.itemTargets[def.id];
  if (!key) return none;
  const item = findShipItem(def, key);
  if (!item || item.isDefault || isShipItemUnlocked(sp, def, item, false)) { delete sp.itemTargets[def.id]; return none; }
  const want = Math.round(rawXp * (hasResearchTarget ? SHIP_ITEM_XP_SHARE : 1.0));
  if (!sp.itemXp[def.id]) sp.itemXp[def.id] = {};
  const have = sp.itemXp[def.id][key] || 0, take = Math.min(want, Math.max(0, item.xpCost - have));
  sp.itemXp[def.id][key] = have + take;
  let unlocked = false;
  if (have + take >= item.xpCost) {
    if (!sp.itemUnlocked[def.id]) sp.itemUnlocked[def.id] = [];
    if (!sp.itemUnlocked[def.id].includes(key)) sp.itemUnlocked[def.id].push(key);
    delete sp.itemTargets[def.id]; unlocked = true;
  }
  return { applied: take, itemName: item.name, unlocked, xpNow: have + take, xpNeed: item.xpCost, leftover: rawXp - take };
}

// ------------------------------------------------------------------ loadouts ----------------------------------------------------------------------------
// loadout = { ammo: { main: [ids], sec: [ids] }, torp: id|null, asm: id|null, radar: id, repair: bool, pump: bool, refit: { slotId: optionId } }   (first ammo id of a group is the one loaded at the start; Q cycles the list)
export function defaultLoadout(def) {
  const lo = { refit: {}, ammo: {}, torp: def.weapons.torp ? def.weapons.torp.id : null, asm: def.weapons.asm && def.weapons.asm.length ? def.weapons.asm[0].type : null, radar: radarOptions(def)[0], repair: false, pump: false };
  for (const gr of ammoGroups(def)) lo.ammo[gr.group] = ammoRule(def.nation, def.year, gr.cal).filter((id) => id === "he" || id === "ap").sort((a, b) => (a === "he" ? -1 : 1));
  return lo;
}
/** keeps only what exists on the ship AND is owned; never returns an empty ammo list */
export function sanitizeLoadout(sp, def, lo, isDev) {
  const hull = def.base || def;
  lo = lo && typeof lo === "object" ? lo : {};
  // 1) refits first: they decide which guns / tubes / missiles the ship really has
  const refit = {}, hullItems = new Map(listShipItems(hull).filter((i) => i.kind === "refit").map((i) => [i.key, i]));
  for (const sl of refitSlots(hull)) {
    const id = lo.refit && lo.refit[sl.id];
    if (!id || id === "stock") continue;
    const it = hullItems.get(itemKey("refit", id, sl.id));
    if (it && isShipItemOwned(sp, hull, it, isDev)) refit[sl.id] = id;
  }
  const vdef = variantDef(hull, refit);
  const base = defaultLoadout(vdef), items = listShipItems(vdef), byKey = new Map(items.map((i) => [i.key, i]));
  const out = { refit, ammo: {}, torp: base.torp, asm: base.asm, radar: base.radar, repair: false, pump: false };
  def = vdef;
  for (const gr of ammoGroups(def)) {
    const want = Array.isArray(lo.ammo?.[gr.group]) ? lo.ammo[gr.group] : base.ammo[gr.group];
    const list = [];
    for (const id of want) {
      const it = byKey.get(itemKey("ammo", id, gr.group));
      if (it && !list.includes(id) && isShipItemOwned(sp, def, it, isDev) && list.length < MAX_AMMO_PER_GROUP) list.push(id);
    }
    out.ammo[gr.group] = list.length ? list : base.ammo[gr.group].slice();
  }
  if (def.weapons.torp && lo.torp) { const it = byKey.get(itemKey("torp", lo.torp)); if (it && isShipItemOwned(sp, def, it, isDev)) out.torp = lo.torp; }
  if (base.asm && lo.asm) { const it = byKey.get(itemKey("asm", lo.asm)); if (it && isShipItemOwned(sp, def, it, isDev)) out.asm = lo.asm; }
  if (lo.radar) { const it = byKey.get(itemKey("radar", lo.radar)); if (it && isShipItemOwned(sp, def, it, isDev)) out.radar = lo.radar; }
  out.repair = !!lo.repair && isShipItemOwned(sp, def, byKey.get(itemKey("mod", "repair")), isDev);
  out.pump = !!lo.pump && isShipItemOwned(sp, def, byKey.get(itemKey("mod", "pump")), isDev);
  return out;
}
/** the bots carry both modules and a random service-history torpedo / missile / radar of their hull */
export function botLoadout(def) {
  const lo = defaultLoadout(def); lo.repair = true; lo.pump = true;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  if (def.weapons.torp) { const o = torpedoOptions(def); if (o.length > 1 && Math.random() < 0.6) lo.torp = pick(o); }            // the bots also carry what their hull really used
  if (def.weapons.asm && def.weapons.asm.length) { const o = missileOptions(def); if (o.length > 1 && Math.random() < 0.5) lo.asm = pick(o); }
  { const o = radarOptions(def); if (o.length > 1 && Math.random() < 0.5) lo.radar = pick(o); }
  return lo;
}
/** combat numbers of a shell type on a gun: { ap, pen, dmg } (stats = gunStats) */
export function shellOf(stats, ammoId) {
  const a = AMMO_TYPES[ammoId] || AMMO_TYPES.he;
  const ap = a.base === "ap";
  return { ap, pen: Math.round((ap ? stats.penAP : stats.penHE) * a.penMul), dmg: (ap ? stats.dmgAP : stats.dmgHE) * a.dmgMul, name: a.name, id: ammoId };
}
