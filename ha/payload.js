// ==================== PAYLOAD SYSTEM (shared by server + client) ====================
// Per-aircraft hardpoints / weight limits / internal bay, unlockable weapon items (bombs, missiles, gun packages),
// preset loadouts and custom loadouts. Everything here is deterministic so the client preview and the server
// validation agree.
import { AIRCRAFT, BOMB_TYPES, MISSILE_TYPES, resolveBombLoadoutSpec } from "./catalog.js";

// ---------- tuning ----------
export const ITEM_XP_SHARE = 0.40;        // share of a match's XP that goes to the item the pilot is researching on that aircraft

// ---------- gun packages ----------
// [id, name, nation, kind, tierMin, tierMax, damage, fireRate, ammo, massKg]
// damage / fireRate / ammo are on the same (aggregate-salvo) scale as the aircraft definitions.
const GUN_ROWS = [
  // USA
  ["us_m1919x4", ".30-cal M1919 Browning x4", "usa", "rifle-cal MG", 1, 3, 14, 13.5, 760, 55],
  ["us_m2x4", ".50-cal M2 Browning x4", "usa", "heavy MG", 1, 5, 30, 10.4, 560, 140],
  ["us_m2x6", ".50-cal M2 Browning x6", "usa", "heavy MG", 2, 6, 42, 9.6, 500, 205],
  ["us_m2x8", ".50-cal M2 Browning x8", "usa", "heavy MG", 3, 6, 54, 7.6, 440, 270],
  ["us_hispano2", "20 mm Hispano M2 x2", "usa", "20 mm cannon", 2, 5, 32, 9.4, 360, 125],
  ["us_hispano4", "20 mm AN/M2 x4", "usa", "20 mm cannon", 3, 6, 52, 9.0, 300, 265],
  ["us_m4_37", "37 mm M4 cannon", "usa", "37 mm cannon", 2, 4, 56, 4.8, 90, 300],
  ["us_m39x2", "20 mm M39 x2", "usa", "20 mm revolver", 6, 9, 50, 12.0, 400, 190],
  ["us_m61", "20 mm M61A1 Vulcan", "usa", "20 mm rotary", 7, 10, 62, 15.6, 580, 275],
  // Germany
  ["de_mg17x4", "7.92 mm MG 17 x4", "germany", "rifle-cal MG", 1, 3, 15, 13.8, 800, 60],
  ["de_mg131x2", "13 mm MG 131 x2", "germany", "heavy MG", 2, 5, 28, 10.6, 520, 110],
  ["de_mg151x2", "20 mm MG 151/20 x2", "germany", "20 mm cannon", 2, 5, 36, 9.6, 350, 140],
  ["de_mg151x4", "20 mm MG 151/20 x4", "germany", "20 mm cannon", 3, 5, 54, 8.8, 300, 270],
  ["de_mk108x2", "30 mm MK 108 x2", "germany", "30 mm cannon", 3, 5, 60, 6.4, 130, 240],
  ["de_mk108x4", "30 mm MK 108 x4", "germany", "30 mm cannon", 5, 5, 68, 7.2, 160, 420],
  ["de_nr30x2", "30 mm NR-30 x2", "germany", "30 mm cannon", 5, 7, 54, 8.0, 180, 170],
  ["de_gsh23", "23 mm GSh-23L", "germany", "23 mm twin-barrel", 6, 9, 50, 12.4, 540, 125],
  ["de_bk27", "27 mm Mauser BK-27", "germany", "27 mm revolver", 7, 10, 58, 11.0, 220, 100],
  ["de_m61", "20 mm M61A1 Vulcan", "germany", "20 mm rotary", 7, 10, 62, 15.6, 580, 275],
  // USSR
  ["ru_shkas4", "7.62 mm ShKAS x4", "ussr", "rifle-cal MG", 1, 3, 15, 15.0, 900, 52],
  ["ru_ubs2", "12.7 mm UBS x2", "ussr", "heavy MG", 1, 4, 26, 10.2, 480, 75],
  ["ru_shvak2", "20 mm ShVAK x2", "ussr", "20 mm cannon", 2, 4, 40, 9.2, 340, 120],
  ["ru_b20x2", "20 mm B-20 x2", "ussr", "20 mm cannon", 3, 4, 46, 10.6, 300, 100],
  ["ru_vya23", "23 mm VYa-23 x2", "ussr", "23 mm cannon", 2, 4, 56, 6.2, 150, 190],
  ["ru_ns37", "37 mm NS-37", "ussr", "37 mm cannon", 3, 5, 58, 4.6, 70, 300],
  ["ru_nr23x2", "23 mm NR-23 x2", "ussr", "23 mm cannon", 5, 6, 50, 12.0, 220, 150],
  ["ru_nr30x3", "30 mm NR-30 x3", "ussr", "30 mm cannon", 5, 7, 60, 8.0, 200, 270],
  ["ru_gsh23", "23 mm GSh-23L", "ussr", "23 mm twin-barrel", 6, 10, 50, 12.4, 540, 125],
  ["ru_gsh301", "30 mm GSh-30-1", "ussr", "30 mm cannon", 8, 10, 62, 11.0, 150, 105],
  // Britain
  ["uk_303x8", ".303 Browning x8", "britain", "rifle-cal MG", 1, 3, 22, 14.0, 1100, 110],
  ["uk_50x4", ".50-cal Browning x4", "britain", "heavy MG", 3, 4, 32, 10.2, 520, 140],
  ["uk_hispano2", "20 mm Hispano Mk II x2", "britain", "20 mm cannon", 2, 5, 34, 9.4, 360, 125],
  ["uk_hispano4", "20 mm Hispano Mk II x4", "britain", "20 mm cannon", 2, 5, 52, 9.0, 320, 270],
  ["uk_vickers40", "40 mm Vickers S x2", "britain", "40 mm cannon", 3, 4, 60, 2.6, 30, 400],
  ["uk_aden4", "30 mm ADEN x4", "britain", "30 mm revolver", 5, 7, 56, 9.6, 200, 330],
  ["uk_suu23", "20 mm SUU-23 Gatling pod", "britain", "20 mm rotary pod", 7, 9, 58, 14.0, 420, 250],
  ["uk_bk27", "27 mm Mauser BK-27", "britain", "27 mm revolver", 8, 10, 58, 11.0, 220, 100],
  // Japan
  ["jp_t97x2", "7.7 mm Type 97 x2", "japan", "rifle-cal MG", 1, 3, 15, 13.4, 760, 40],
  ["jp_ho103x2", "12.7 mm Ho-103 x2", "japan", "heavy MG", 2, 4, 30, 10.4, 500, 90],
  ["jp_t99x2", "20 mm Type 99 x2", "japan", "20 mm cannon", 2, 4, 38, 8.4, 240, 130],
  ["jp_ho5x4", "20 mm Ho-5 x4", "japan", "20 mm cannon", 3, 4, 52, 9.6, 300, 230],
  ["jp_ho203", "37 mm Ho-203", "japan", "37 mm cannon", 3, 4, 56, 4.2, 60, 200],
  ["jp_m3x6", ".50-cal M3 x6", "japan", "heavy MG", 5, 6, 48, 11.2, 520, 240],
  ["jp_m39x2", "20 mm M39 x2", "japan", "20 mm revolver", 6, 8, 50, 12.0, 400, 190],
  ["jp_m61", "20 mm M61A1 Vulcan", "japan", "20 mm rotary", 7, 10, 62, 15.6, 580, 275],
  // China
  ["cn_t24x4", "7.62 mm Type 24 x4", "china", "rifle-cal MG", 1, 3, 14, 13.4, 760, 55],
  ["cn_t54x4", "12.7 mm Type 54 x4", "china", "heavy MG", 2, 5, 32, 10.2, 540, 150],
  ["cn_shvak2", "20 mm Type 20 x2", "china", "20 mm cannon", 2, 5, 38, 9.4, 340, 120],
  ["cn_hispano4", "20 mm Hispano x4", "china", "20 mm cannon", 3, 5, 52, 9.0, 300, 265],
  ["cn_t23x2", "23 mm Type 23-2 x2", "china", "23 mm cannon", 5, 7, 50, 12.0, 220, 150],
  ["cn_t30x3", "30 mm Type 30-1 x3", "china", "30 mm cannon", 5, 7, 60, 8.0, 200, 270],
  ["cn_gsh23", "23 mm GSh-23L", "china", "23 mm twin-barrel", 7, 9, 50, 12.4, 540, 125],
  ["cn_gsh301", "30 mm GSh-30-1", "china", "30 mm cannon", 8, 10, 62, 11.0, 150, 105]
];

export const GUN_PACKAGES = {};
for (const r of GUN_ROWS) {
  const [id, name, nation, kind, tMin, tMax, damage, fireRate, ammo, massKg] = r;
  GUN_PACKAGES[id] = {
    id, name, nation, kind, tMin, tMax, damage, fireRate, ammo, massKg,
    // unlock cost (XP) and price (Silver) scale with firepower
    xpCost: Math.round((140 + damage * 6.5 + massKg / 8) / 10) * 10,
    price: Math.round(damage * 38 / 50) * 50
  };
}

// ---------- missile / bomb unit weights (for the weight read-out) ----------
export function missileMassKg(id) {
  const m = MISSILE_TYPES[id];
  if (!m) return 0;
  // real launch weights (kg)
  const special = {
    aim9b: 70, aim9j: 78, aim9l: 86, aim9x: 85, r3s: 75, r60: 44, r60m: 45, r73: 105, sraam: 70, irist: 87, aam3: 91, aam5: 95, pl5b: 83, pl8: 115, pl10: 89, redtop: 154,
    aim7e: 197, aim7m: 231, aim54a: 453, aim120c: 152, r24r: 243, r27er: 350, r77: 175, r40rd: 475, r33: 490, skyflash: 193, meteor: 190, aam4: 222,
    pl11: 220, pl12: 199, pl15: 210, fireflash: 150
  };
  if (special[id]) return special[id];
  return m.guidance === "radar" ? 220 : 90;
}

// ---------- item registry ----------
export const itemKey = (kind, id) => `${kind}:${id}`;

function bombXp(b, tier) { return Math.max(120, Math.round((b.price * 0.14 + tier * 25) / 10) * 10); }
function missileXp(m, tier) { return Math.max(150, Math.round((m.price * 0.10 + tier * 30) / 10) * 10); }

/** Which stock gun descriptor does this aircraft have (as a pseudo package) */
export function stockGun(def) {
  return {
    id: "stock", name: def.weaponName ? `Stock: ${def.weaponName}` : "Stock guns", kind: "stock",
    damage: def.damage, fireRate: def.fireRate, ammo: def.ammo, massKg: 0, xpCost: 0, price: 0
  };
}

/** gun options for an aircraft (stock first, then up to 2 lighter + 3 heavier historical alternatives of its nation and era) */
export function getGunOptions(def) {
  if (!def || !def.hasFrontGuns || !(def.damage > 0)) return [];
  const cands = Object.values(GUN_PACKAGES).filter((g) =>
    g.nation === def.nation && def.tier >= g.tMin && def.tier <= g.tMax && Math.abs(g.damage - def.damage) >= 5 && g.damage <= def.damage * 2.1 && g.damage >= def.damage * 0.4);
  const lighter = cands.filter((g) => g.damage < def.damage).sort((a, b) => b.damage - a.damage).slice(0, 2);
  const heavier = cands.filter((g) => g.damage > def.damage).sort((a, b) => a.damage - b.damage).slice(0, 3);
  return [...lighter, ...heavier].sort((a, b) => a.damage - b.damage);
}

/** Factory counts: bombs first, then IR, then radar missiles on whatever shared pylons are left (bombers: everything fits). */
function legacyDefaultCounts(b, i, r, sharedPylons) {
  if (sharedPylons > 0) {
    let over = b + i + r - sharedPylons;
    if (over > 0) { const rr = Math.min(over, r); r -= rr; over -= rr; const ii = Math.min(over, i); i -= ii; over -= ii; if (over > 0) b = Math.max(0, b - over); }
  }
  return { b, i, r };
}

// Stealth airframes carry their missiles / bombs in internal bays (nothing visible outside)
const INTERNAL_BAY_IDS = new Set(["usa_f22_raptor", "usa_yf23_widow", "ussr_su57_felon", "chn_j20_dragon", "chn_j35a_gyrfalcon", "chn_prem_j20s_twin",
  "jpn_f35a_jasdf", "uk_f35b_raf", "usa_prem_f35a", "jpn_prem_f35b_izumo"]);

/** Payload hardware of one aircraft */
export function getPayloadSpec(def) {
  const bomber = def.roleClass === "bomber";
  const bombHp = def.maxBombHardpoints || 0;
  const irSlots = def.irMissileCount || 0;
  const radSlots = def.radarMissileCount || 0;
  const hasBombs = (def.bombPool || []).length > 0;
  const hasMissiles = (def.irPool || []).length + (def.radPool || []).length > 0;
  const bayBombs = Math.round((def.bombBayFrac || 0) * bombHp);
  const heaviestBomb = Math.max(0, ...(def.bombPool || []).map((b) => BOMB_TYPES[b]?.massKg || 0));
  const heaviestIr = Math.max(0, ...(def.irPool || []).map((m) => missileMassKg(m)));
  const heaviestRad = Math.max(0, ...(def.radPool || []).map((m) => missileMassKg(m)));
  const bombCapKg = def.bombCapacityKg || 0;
  const mslAllowKg = irSlots * heaviestIr + radSlots * heaviestRad;
  // bombs and missiles each have their own limit; carrying both costs payload (the lighter group counts at half)
  let totalKg = Math.round(Math.max(bombCapKg, mslAllowKg) + 0.5 * Math.min(bombCapKg, mslAllowKg));
  // the factory loadout is always legal: it can never exceed the payload limit
  {
    const bs = resolveBombLoadoutSpec(def, def.defaultBombType || (def.allowCleanBombs ? "none" : (def.bombPool || [])[0] || "none"));
    const sh = (bomber || Array.isArray(def.stationLayout)) ? 0 : Math.max(bombHp, irSlots + radSlots);
    const c = legacyDefaultCounts(bs.count, def.irPool?.length ? irSlots : 0, def.radPool?.length ? radSlots : 0, sh);
    const kg = c.b * (bs.unitMass || 0) + c.i * (def.irPool?.length ? missileMassKg(def.irPool[0]) : 0) + c.r * (def.radPool?.length ? missileMassKg(def.radPool[0]) : 0);
    totalKg = Math.max(totalKg, Math.round(kg));
  }
  return {
    bomber,
    maxBombKg: bombCapKg,
    bombStations: bombHp,
    bayBombs,                                   // bombs carried inside the fuselage (low drag)
    irSlots, radSlots,
    sharedPylons: (bomber || Array.isArray(def.stationLayout)) ? 0 : Math.max(bombHp, irSlots + radSlots),   // fighters: bombs and missiles share the same pylons (real layouts: every station is its own)
    hasBombs, hasMissiles,
    heaviestBomb, heaviestMsl: Math.max(heaviestIr, heaviestRad),
    bombCapKg, mslAllowKg, totalKg,
    guns: getGunOptions(def)
  };
}

// ---------- stations (hardpoints) ----------
// Every aircraft has a fixed, ordered list of stations: wing pairs (mirrored left/right, inner -> outer), belly / centreline
// stations and internal bay slots. A loadout is a string with one char per station: 'b' bomb, 'i' IR missile, 'r' radar missile, '.' empty.
const stationCache = new Map();
const KIND_LETTER = { b: "bomb", i: "ir", r: "radar" };
const WING_KIND = { g: "glove", t: "tip", s: "swivel", o: "over" };
/** Real station layout from payloadReal.js (see that file for the notation). */
function explicitStations(def) {
  const out = [];
  const acc = (a) => { const k = [...String(a || "")].map((ch) => KIND_LETTER[ch]).filter(Boolean); return k.length ? k : ["bomb", "ir", "radar"]; };
  const mk = (o) => out.push({ i: out.length, ...o });
  const L = def.stationLayout;
  const wings = L.filter((g) => g.g === "w").sort((a, b) => a.lat - b.lat);
  wings.forEach((g, p) => {
    for (const side of [-1, 1]) mk({ zone: "wing", side, pair: p, lat: g.lat, maxKg: g.kg || 99999, accepts: acc(g.a), kind: WING_KIND[g.f] || "pylon", fixed: g.f === "g" });
  });
  let k = 0;
  for (const g of L) if (g.g === "c") mk({ zone: "belly", side: 0, pair: k++, lat: 0, zOff: g.z || 0, bx: g.x || 0, maxKg: g.kg || 99999, accepts: acc(g.a) });
  k = 0;
  for (const g of L) if (g.g === "bay") for (let n = 0; n < (g.n || 1); n++) mk({ zone: "bay", side: 0, pair: k++, lat: 0, zOff: 0, maxKg: g.kg || 99999, accepts: acc(g.a) });
  return out;
}
export function getStations(def) {
  if (!def) return [];
  if (stationCache.has(def.id)) return stationCache.get(def.id);
  if (Array.isArray(def.stationLayout)) { const ex = explicitStations(def); stationCache.set(def.id, ex); return ex; }
  const spec = getPayloadSpec(def);
  const out = [];
  const stealth = INTERNAL_BAY_IDS.has(def.id);
  const msl = spec.irSlots + spec.radSlots;
  let ext, bay;
  if (spec.bomber) { bay = Math.min(spec.bayBombs, spec.bombStations); ext = Math.max(0, spec.bombStations - bay) + msl; }
  else { ext = spec.sharedPylons; bay = 0; }
  if (stealth && !spec.bomber) { bay = Math.min(6, ext); ext -= bay; }
  const top = Math.max(spec.heaviestBomb, spec.heaviestMsl);
  const belly = ext >= 8 ? (ext % 2) + 2 : (ext % 2);
  const pairs = Math.floor((ext - belly) / 2);
  const allKinds = ["bomb", "ir", "radar"];
  const mk = (o) => out.push({ i: out.length, accepts: allKinds, ...o });
  // wing pairs, inner -> outer; each pair is [left, right]
  for (let p = 0; p < pairs; p++) {
    const outerMost = pairs >= 2 && p === pairs - 1;
    const maxKg = outerMost ? Math.max(spec.heaviestMsl, Math.round(spec.heaviestBomb * 0.5)) : top;
    const lat = pairs === 1 ? 0.42 : 0.22 + 0.68 * (p / (pairs - 1));
    mk({ zone: "wing", side: -1, pair: p, lat, maxKg });
    mk({ zone: "wing", side: 1, pair: p, lat, maxKg });
  }
  for (let k = 0; k < belly; k++) mk({ zone: "belly", side: 0, pair: k, lat: 0, zOff: belly === 1 ? 0 : (k / (belly - 1) - 0.5), maxKg: top });
  for (let k = 0; k < bay; k++) mk({ zone: "bay", side: 0, pair: k, lat: 0, zOff: bay === 1 ? 0 : (k / (bay - 1) - 0.5), maxKg: top, accepts: spec.bomber ? ["bomb"] : allKinds });
  stationCache.set(def.id, out);
  return out;
}
/** Index of the mirror station of a wing station (null for centre-line / bay stations). */
export function mirrorOf(stns, i) {
  const s = stns[i];
  if (!s || s.zone !== "wing") return null;
  return stns.findIndex((o) => o.zone === "wing" && o.pair === s.pair && o.side === -s.side);
}

/** Every selectable item of an aircraft with unlock info. */
export function listPayloadItems(def) {
  const out = [];
  if (!def) return out;
  const tier = def.tier || 1;
  (def.bombPool || []).forEach((bid, idx) => {
    const b = BOMB_TYPES[bid]; if (!b) return;
    const isDefault = idx === 0 || b.price === 0;
    out.push({ kind: "bomb", id: bid, key: itemKey("bomb", bid), name: b.name, isDefault, xpCost: isDefault ? 0 : bombXp(b, tier), price: isDefault ? 0 : b.price,
      massKg: b.massKg, info: `${b.tierClass} • ${b.damage} dmg • ${b.massKg} kg`, pros: b.pros, cons: b.cons });
  });
  const irPool = def.irPool || [], radPool = def.radPool || [];
  irPool.forEach((mid, idx) => {
    const m = MISSILE_TYPES[mid]; if (!m) return;
    const isDefault = idx === 0 || m.price === 0;
    out.push({ kind: "ir", id: mid, key: itemKey("ir", mid), name: m.name, isDefault, xpCost: isDefault ? 0 : missileXp(m, tier), price: isDefault ? 0 : m.price,
      massKg: missileMassKg(mid), info: `${m.allAspect ? "All-aspect" : "Rear-aspect"} IR • ${(m.maxRange / 1000).toFixed(1)} km • ${Math.round(Math.acos(m.lockConeCos) * 180 / Math.PI)}° lock cone${m.brain?.guideTxt ? ` • ${m.brain.guideTxt}` : ""}`, pros: m.pros, cons: m.cons });
  });
  radPool.forEach((mid, idx) => {
    const m = MISSILE_TYPES[mid]; if (!m) return;
    const isDefault = idx === 0 || m.price === 0;
    out.push({ kind: "radar", id: mid, key: itemKey("radar", mid), name: m.name, isDefault, xpCost: isDefault ? 0 : missileXp(m, tier), price: isDefault ? 0 : m.price,
      massKg: missileMassKg(mid), info: `Radar • ${(m.maxRange / 1000).toFixed(1)} km • ${Math.round(Math.acos(m.lockConeCos) * 180 / Math.PI)}° lock cone${m.brain?.guideTxt ? ` • ${m.brain.guideTxt}` : ""}`, pros: m.pros, cons: m.cons });
  });
  const stock = stockGun(def);
  if (def.hasFrontGuns && def.damage > 0) {
    out.push({ kind: "gun", id: "stock", key: itemKey("gun", "stock"), name: stock.name, isDefault: true, xpCost: 0, price: 0, massKg: 0,
      info: `${Math.round(stock.damage)} dmg • ${stock.fireRate.toFixed(1)}/s • ${stock.ammo} rounds`, pros: "Factory armament", cons: "" });
    for (const g of getGunOptions(def)) {
      const dd = Math.round((g.damage / def.damage - 1) * 100);
      const rr = Math.round((g.fireRate / def.fireRate - 1) * 100);
      const aa = Math.round((g.ammo / def.ammo - 1) * 100);
      const sg = (n) => (n >= 0 ? "+" : "") + n + "%";
      out.push({ kind: "gun", id: g.id, key: itemKey("gun", g.id), name: g.name, isDefault: false, xpCost: g.xpCost, price: g.price, massKg: g.massKg,
        info: `${g.kind} • ${Math.round(g.damage)} dmg • ${g.fireRate.toFixed(1)}/s • ${g.ammo} rds`,
        pros: [dd > 0 ? `${sg(dd)} damage` : null, rr > 4 ? `${sg(rr)} fire rate` : null, aa > 4 ? `${sg(aa)} ammo` : null].filter(Boolean).join(" • ") || "Alternative armament",
        cons: [dd < 0 ? `${sg(dd)} damage` : null, rr < -4 ? `${sg(rr)} fire rate` : null, aa < -4 ? `${sg(aa)} ammo` : null, g.massKg > 160 ? `+${g.massKg} kg` : null].filter(Boolean).join(" • ") });
    }
  }
  return out;
}

export function findItem(def, kind, id) {
  return listPayloadItems(def).find((it) => it.kind === kind && it.id === id) || null;
}

// ---------- ownership ----------
export function isItemUnlocked(profile, def, item) {
  if (!item) return false;
  if (item.isDefault || profile?.isDev) return true;
  if ((profile?.itemUnlocked?.[def.id] || []).includes(item.key)) return true;
  return isItemOwned(profile, def, item);          // anything bought before this system existed counts as unlocked
}
export function isItemOwned(profile, def, item) {
  if (!item) return false;
  if (item.isDefault || profile?.isDev) return true;
  if (item.kind === "bomb") return (profile?.ownedBombs?.[def.id] || []).includes(item.id);
  if (item.kind === "gun") return (profile?.ownedGuns?.[def.id] || []).includes(item.id);
  return (profile?.ownedMissiles?.[def.id] || []).includes(item.id);
}

// ---------- loadouts ----------
// loadout = { bomb:'none'|id, ir:id|null, radar:id|null, gun:'stock'|id, st:'bb..ii', bombN, irN, radN }
// (bombN / irN / radN are derived from st; a loadout without st — old saves, presets — is laid out automatically).
const unitMass = (def, ch, lo) => (ch === "b" ? (BOMB_TYPES[lo.bomb]?.massKg || 0) : ch === "i" ? missileMassKg(lo.ir) : ch === "r" ? missileMassKg(lo.radar) : 0);
const KIND_OF = { b: "bomb", i: "ir", r: "radar" };

/** Lay out counts of bombs / IR / radar missiles on the stations (mirrored, bombs inside / inner, missiles outer). */
export function autoStations(def, nB, nI, nR, kg = null) {
  const stns = getStations(def);
  const st = new Array(stns.length).fill(".");
  // units = a mirrored wing pair or a single centre-line station
  const units = [];
  for (const s of stns) {
    if (s.zone === "wing") { if (s.side === -1) units.push({ ids: [s.i, mirrorOf(stns, s.i)], zone: "wing", pair: s.pair }); }
    else units.push({ ids: [s.i], zone: s.zone, pair: s.pair });
  }
  const free = (u) => u.ids.every((i) => st[i] === ".");
  // kg = optional unit masses { b, i, r }: a station only takes a store it can lift
  const fits = (u, ch) => u.ids.every((i) => stns[i].accepts.includes(KIND_OF[ch]) && stns[i].maxKg >= ((kg && kg[ch]) || 0));
  const place = (order, ch, want, roundUp) => {
    let rem = want;
    for (const u of order) {
      if (rem <= 0) break;
      if (!free(u) || u.ids.length > rem || !fits(u, ch)) continue;
      u.ids.forEach((i) => { st[i] = ch; }); rem -= u.ids.length;
    }
    if (rem > 0 && roundUp) {                       // an odd count with only pairs left: take one more pair
      for (const u of order) { if (free(u) && u.ids.length > 1 && fits(u, ch)) { u.ids.forEach((i) => { st[i] = ch; }); rem -= u.ids.length; break; } }
    }
    return rem;
  };
  const wingIn = units.filter((u) => u.zone === "wing").sort((a, b) => a.pair - b.pair);
  const wingOut = [...wingIn].reverse();
  const belly = units.filter((u) => u.zone === "belly");
  const bay = units.filter((u) => u.zone === "bay");
  const placeBombs = () => {
    const want = Math.max(0, nB | 0);
    if (!want) return;
    const centre = [...bay, ...belly].filter((u) => free(u) && fits(u, "b"));
    const wingCap = wingIn.filter((u) => free(u) && fits(u, "b")).length * 2;
    // centre-line / bay stations take the odd one (wings stay mirrored); pick the split that fits best
    let k = -1;
    for (let c = Math.min(centre.length, want); c >= 0; c--) if ((want - c) % 2 === 0 && want - c <= wingCap) { k = c; break; }
    if (k < 0) k = Math.min(centre.length, want);
    for (let n = 0; n < k; n++) st[centre[n].ids[0]] = "b";
    place(wingIn, "b", Math.min(wingCap, (want - k) - ((want - k) % 2)), false);
  };
  const placeMissiles = () => {
    place([...bay.filter((u) => getStations(def)[u.ids[0]].accepts.includes("ir")), ...wingOut, ...belly], "i", Math.max(0, nI | 0), false);
    place([...bay.filter((u) => getStations(def)[u.ids[0]].accepts.includes("radar")), ...wingOut, ...belly], "r", Math.max(0, nR | 0), false);
  };
  // real layouts: the self-defence / air-to-air missiles keep their rails (outer pylons, tips) and the bombs take the rest
  if (Array.isArray(def.stationLayout)) { placeMissiles(); placeBombs(); }
  else { placeBombs(); placeMissiles(); }
  return st.join("");
}

function countSt(st) {
  const c = { b: 0, i: 0, r: 0 };
  for (const ch of st) if (c[ch] !== undefined) c[ch]++;
  return c;
}

export function defaultLoadout(def) {
  const spec = getPayloadSpec(def);
  const bombId = def.defaultBombType || (def.allowCleanBombs ? "none" : (def.bombPool || [])[0] || "none");
  const bs = resolveBombLoadoutSpec(def, bombId);
  const lo = { bomb: bs.bombId, bombN: bs.count, ir: (def.irPool || [])[0] || null, irN: 0, radar: (def.radPool || [])[0] || null, radN: 0, gun: "stock" };
  lo.irN = lo.ir ? spec.irSlots : 0;
  lo.radN = lo.radar ? spec.radSlots : 0;
  // fighters: the factory loadout is bombs first, then IR, then radar missiles on whatever pylons are left
  if (!spec.bomber && spec.sharedPylons > 0) {
    const c = legacyDefaultCounts(lo.bombN, lo.irN, lo.radN, spec.sharedPylons);
    lo.bombN = c.b; lo.irN = c.i; lo.radN = c.r;
  }
  return normalizeLoadout(def, lo).loadout;
}

/** Clamp a requested loadout to what the hardware allows. Returns { loadout, weightKg, bombKg, pylonsUsed, pylonsMax, limitKg, notes }. */
export function normalizeLoadout(def, req) {
  const spec = getPayloadSpec(def);
  const stns = getStations(def);
  const notes = [];
  const r = req || {};
  const lo = { bomb: "none", bombN: 0, ir: null, irN: 0, radar: null, radN: 0, gun: "stock", st: "" };

  // which items
  const pool = def.bombPool || [];
  if (pool.length > 0) {
    let bid = r.bomb;
    if (bid === "none" && def.allowCleanBombs) bid = "none";
    else if (!pool.includes(bid) || !BOMB_TYPES[bid]) bid = def.defaultBombType && pool.includes(def.defaultBombType) ? def.defaultBombType : (def.allowCleanBombs ? "none" : pool[0]);
    lo.bomb = bid;
  }
  const irPool = def.irPool || [], radPool = def.radPool || [];
  if (irPool.length > 0) lo.ir = irPool.includes(r.ir) ? r.ir : irPool[0];
  if (radPool.length > 0) lo.radar = radPool.includes(r.radar) ? r.radar : radPool[0];

  // stations
  let st;
  if (typeof r.st === "string" && r.st.length === stns.length) st = r.st.split("");
  else {
    const full = lo.bomb !== "none" ? resolveBombLoadoutSpec(def, lo.bomb).count : 0;
    const bMax = lo.bomb !== "none" ? resolveBombLoadoutSpec(def, lo.bomb).maxCount : 0;
    st = autoStations(def,
      lo.bomb === "none" ? 0 : Math.min(bMax, Number.isFinite(r.bombN) ? Math.floor(r.bombN) : full),
      lo.ir ? (Number.isFinite(r.irN) ? Math.floor(r.irN) : spec.irSlots) : 0,
      lo.radar ? (Number.isFinite(r.radN) ? Math.floor(r.radN) : spec.radSlots) : 0,
      { b: unitMass(def, "b", lo), i: unitMass(def, "i", lo), r: unitMass(def, "r", lo) }).split("");
  }
  // 1. each station only takes what fits it
  for (let i = 0; i < st.length; i++) {
    const ch = st[i]; if (ch === ".") continue;
    const kind = KIND_OF[ch];
    const ok = kind && stns[i].accepts.includes(kind) &&
      (ch === "b" ? lo.bomb !== "none" : ch === "i" ? !!lo.ir : !!lo.radar) &&
      unitMass(def, ch, lo) <= stns[i].maxKg;
    if (!ok) st[i] = ".";
  }
  // 2. wings are mirrored (left must equal right, otherwise both stay empty)
  for (const s of stns) {
    if (s.zone !== "wing" || s.side !== -1) continue;
    const m = mirrorOf(stns, s.i);
    if (m != null && st[s.i] !== st[m]) { st[s.i] = "."; st[m] = "."; notes.push("Wing stations are mirrored — unbalanced item removed."); }
  }
  // helper: remove the outermost unit (mirrored pair or single station) holding `ch`
  const dropUnit = (ch) => {
    let best = -1, bestRank = -1;
    for (let i = 0; i < st.length; i++) {
      if (st[i] !== ch) continue;
      const s = stns[i];
      const rank = (s.zone === "wing" ? 100 + s.pair * 10 : s.zone === "belly" ? 50 + s.pair : s.pair);
      if (rank > bestRank) { bestRank = rank; best = i; }
    }
    if (best < 0) return false;
    st[best] = ".";
    const m = mirrorOf(stns, best); if (m != null) st[m] = ".";
    return true;
  };
  const cnt = () => countSt(st);
  const massOf = () => { const c = cnt(); return { b: c.b * unitMass(def, "b", lo), m: c.i * unitMass(def, "i", lo) + c.r * unitMass(def, "r", lo) }; };
  // 3. limits: bomb count / bomb weight, missile count / weight, combined payload
  if (lo.bomb !== "none") {
    const maxN = resolveBombLoadoutSpec(def, lo.bomb).maxCount;
    while (cnt().b > maxN && dropUnit("b")) notes.push("Bomb weight limit reached.");
  }
  while (cnt().i + cnt().r > spec.irSlots + spec.radSlots) { if (!dropUnit("r") && !dropUnit("i")) break; }
  while (massOf().m > spec.mslAllowKg + 1) { if (!dropUnit("r") && !dropUnit("i")) break; }
  let guard = 60;
  while (guard-- > 0 && massOf().b + massOf().m > spec.totalKg + 1) {
    if (!dropUnit("r") && !dropUnit("i") && !dropUnit("b")) break;
    if (!notes.includes("Total payload limit reached — items removed.")) notes.push("Total payload limit reached — items removed.");
  }
  // 4. bombers without a "clean" option always carry at least one bomb
  if (!def.allowCleanBombs && lo.bomb !== "none" && cnt().b === 0) {
    const fix = autoStations(def, 1, 0, 0).split("");
    fix.forEach((ch, i) => { if (ch === "b" && st[i] === ".") st[i] = "b"; });
  }
  // 5. derived fields
  const c = cnt();
  lo.st = st.join("");
  lo.bombN = c.b; lo.irN = c.i; lo.radN = c.r;
  if (c.b === 0 && def.allowCleanBombs) lo.bomb = "none";
  if (r.gun && r.gun !== "stock" && getGunOptions(def).some((g) => g.id === r.gun)) lo.gun = r.gun;

  const m = massOf();
  const gunKg = lo.gun !== "stock" ? GUN_PACKAGES[lo.gun].massKg : 0;
  const used = st.filter((ch) => ch !== ".").length;
  return { loadout: lo, weightKg: Math.round(m.b + m.m + gunKg), bombKg: Math.round(m.b), pylonsUsed: used, pylonsMax: stns.length, limitKg: spec.totalKg, bombCapKg: spec.bombCapKg, mslAllowKg: spec.mslAllowKg, notes: [...new Set(notes)] };
}

/** All items a loadout needs (so a preset can be checked for "everything unlocked and bought") */
export function loadoutItems(def, lo) {
  const out = [];
  if (lo.bomb && lo.bomb !== "none" && lo.bombN > 0) out.push(findItem(def, "bomb", lo.bomb));
  if (lo.ir && lo.irN > 0) out.push(findItem(def, "ir", lo.ir));
  if (lo.radar && lo.radN > 0) out.push(findItem(def, "radar", lo.radar));
  if (lo.gun && lo.gun !== "stock") out.push(findItem(def, "gun", lo.gun));
  return out.filter(Boolean);
}

/** Preset loadouts of an aircraft (always sensible for the airframe; usable once all their items are unlocked + bought). */
export function getPayloadPresets(def) {
  const spec = getPayloadSpec(def);
  const out = [];
  const push = (id, name, desc, raw) => {
    const n = normalizeLoadout(def, raw);
    const sig = JSON.stringify(n.loadout);
    if (out.some((p) => JSON.stringify(p.loadout) === sig)) return;
    out.push({ id, name, desc, loadout: n.loadout, weightKg: n.weightKg, pylonsUsed: n.pylonsUsed, pylonsMax: n.pylonsMax });
  };
  const irPool = def.irPool || [], radPool = def.radPool || [], pool = def.bombPool || [];
  const dflt = defaultLoadout(def);
  push("standard", "Standard", "Factory loadout", dflt);

  const bestIr = irPool[irPool.length - 1] || null;
  const bestRad = radPool[radPool.length - 1] || null;
  if ((irPool.length > 1 || radPool.length > 1) && spec.hasMissiles) {
    push("air_sup", "Air Superiority", "Best missiles, no bombs, full rails", {
      bomb: def.allowCleanBombs ? "none" : dflt.bomb, bombN: def.allowCleanBombs ? 0 : 1,
      ir: bestIr, irN: spec.irSlots, radar: bestRad, radN: spec.radSlots, gun: "stock"
    });
  }
  if (pool.length > 0) {
    const names = ["Light Strike", "Medium Strike", "Heavy Strike", "Maximum Ordnance"];
    const sorted = pool.map((b) => BOMB_TYPES[b]).filter(Boolean).sort((a, b) => a.massKg - b.massKg);
    sorted.forEach((b, i) => {
      const full = resolveBombLoadoutSpec(def, b.id).count;
      const missilesLeft = !spec.bomber && spec.sharedPylons > 0;
      push(`strike_${b.id}`, `${names[Math.min(i, 3)]} — ${b.name}`, `${full}x ${b.name}${missilesLeft ? " + self-defence missiles on the remaining pylons" : ""}`, {
        bomb: b.id, bombN: full, ir: irPool[0] || null, irN: spec.irSlots, radar: null, radN: 0, gun: "stock"
      });
    });
    if (!spec.bomber && spec.hasMissiles) {
      const mid = sorted[Math.min(1, sorted.length - 1)];
      push("multirole", "Multirole", "Two bombs, missiles on the other pylons", {
        bomb: mid.id, bombN: 2, ir: bestIr, irN: spec.irSlots, radar: bestRad, radN: spec.radSlots, gun: "stock"
      });
    }
  }
  const guns = spec.guns;
  if (guns.length > 0) {
    const heavy = guns[guns.length - 1];
    push("gun_heavy", "Heavy Guns", `${heavy.name} + standard ordnance`, { ...dflt, gun: heavy.id });
    const light = guns[0];
    if (light.damage < def.damage) push("gun_light", "Light Guns", `${light.name}: higher fire rate / more ammo`, { ...dflt, gun: light.id });
  }
  return out;
}

export function isPresetAvailable(profile, def, preset) {
  return loadoutItems(def, preset.loadout).every((it) => isItemOwned(profile, def, it));
}
export function presetMissingItems(profile, def, preset) {
  return loadoutItems(def, preset.loadout).filter((it) => !isItemOwned(profile, def, it));
}

/** Loadout the pilot will actually fly with: the saved choice, silently downgraded to anything not owned. */
export function resolveOwnedLoadout(profile, def) {
  const eq = profile?.equippedLoadout?.[def.id] || {};
  const keepIfOwned = (kind, id) => {
    if (!id || id === "none" || id === "stock") return id;
    const it = findItem(def, kind, id);
    return it && isItemOwned(profile, def, it) ? id : null;
  };
  const d = defaultLoadout(def);
  const bomb = eq.bomb === undefined ? d.bomb : (keepIfOwned("bomb", eq.bomb) || d.bomb);
  const ir = keepIfOwned("ir", eq.ir) || d.ir;
  const radar = keepIfOwned("radar", eq.radar) || d.radar;
  const gun = keepIfOwned("gun", eq.gun) || "stock";
  // nothing saved yet -> the factory loadout; an explicit station layout is kept as long as it is valid
  if (eq.bomb === undefined && eq.st === undefined && eq.irN === undefined && eq.radN === undefined) return normalizeLoadout(def, { ...d, gun }).loadout;
  return normalizeLoadout(def, {
    bomb, bombN: eq.bombN, ir, irN: eq.irN, radar, radN: eq.radN, gun, st: eq.st
  }).loadout;
}

/** Fire-control numbers produced by a gun package choice. */
export function resolveGunStats(def, gunId) {
  if (!def) return { damage: 0, fireRate: 1, ammo: 0, massKg: 0, id: "stock" };
  if (!gunId || gunId === "stock" || !GUN_PACKAGES[gunId]) return { id: "stock", damage: def.damage, fireRate: def.fireRate, ammo: def.ammo, massKg: 0 };
  const g = GUN_PACKAGES[gunId];
  return { id: g.id, damage: g.damage, fireRate: g.fireRate, ammo: g.ammo, massKg: g.massKg };
}

/** XP needed for an item by key */
export function itemXpCost(def, key) {
  const it = listPayloadItems(def).find((x) => x.key === key);
  return it ? it.xpCost : 0;
}

/** Give a share of a match's XP to the item the pilot is researching on this aircraft. Mutates the profile.
 *  Returns { applied, itemName, unlocked, xpNow, xpNeed, leftover } (applied = 0 when there is no usable target). */
export function applyItemXp(profile, def, rawXp, hasResearchTarget) {
  const none = { applied: 0, itemName: null, unlocked: false, xpNow: 0, xpNeed: 0, leftover: rawXp };
  if (!profile || !def || !(rawXp > 0) || profile.isDev) return none;
  const key = profile.itemTargets?.[def.id];
  if (!key) return none;
  const item = listPayloadItems(def).find((it) => it.key === key);
  if (!item || item.isDefault || isItemUnlocked(profile, def, item)) { if (profile.itemTargets) delete profile.itemTargets[def.id]; return none; }
  const share = hasResearchTarget ? ITEM_XP_SHARE : 1.0;
  const want = Math.round(rawXp * share);
  if (!profile.itemXp) profile.itemXp = {};
  if (!profile.itemXp[def.id]) profile.itemXp[def.id] = {};
  const have = profile.itemXp[def.id][key] || 0;
  const take = Math.min(want, Math.max(0, item.xpCost - have));
  profile.itemXp[def.id][key] = have + take;
  let unlocked = false;
  if (have + take >= item.xpCost) {
    if (!profile.itemUnlocked) profile.itemUnlocked = {};
    if (!profile.itemUnlocked[def.id]) profile.itemUnlocked[def.id] = [];
    if (!profile.itemUnlocked[def.id].includes(key)) profile.itemUnlocked[def.id].push(key);
    delete profile.itemTargets[def.id];
    unlocked = true;
  }
  return { applied: take, itemName: item.name, unlocked, xpNow: have + take, xpNeed: item.xpCost, leftover: rawXp - take };
}
