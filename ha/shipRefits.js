// =========================================================================
// ha/shipRefits.js — HEAVY AIR Naval: REFITS = modular armament of a hull (payload "modules"). Pure data + helpers, server and client.
// A refit changes the ARMAMENT STRING of the hull (see shipData.js) and the ship is rebuilt from it (ships.js shipVariant): turrets, magazines, fire control and the
// 3D model follow automatically.  Options only exist where the real ship (or her class) really received them: refit campaigns of the Second World War
// (Oerlikon / Bofors / Flakvierling / Type 96 additions, torpedo tubes landed for anti-aircraft guns), single famous conversions (Mogami 155 -> 203 mm, Tiger, Kotlin SAM...),
// and the Cold-War / modern upgrades (close-in weapons, better surface-to-air missiles).  Anything a hull never had is NOT offered.
// Every option is an ITEM of the ship: it must be researched with the ship's XP and bought with Silver (like shells and torpedoes).
// =========================================================================
import { SHIPS, shipVariant, parseArmament, SAM_TYPES, AShM_TYPES } from "./ships.js";
const SAM_KEYS = Object.keys(SAM_TYPES).sort((a, b) => b.length - a.length), ASM_KEYS = Object.keys(AShM_TYPES).sort((a, b) => b.length - a.length);

// ------------------------------------------------------------------ tiny armament-string toolkit -----------------------------------------------------
const gTok = (cal, b, m, d) => `G${cal}x${b}x${m}${d ? "d" : ""}`, aTok = (cal, b, m) => `A${cal}x${b}x${m}`, tTok = (cal, per, m, type) => `T${cal}x${per}x${m}:${type}`;
function P(t) {
  let m;
  if ((m = /^([GA])([\d.]+)x(\d+)x(\d+)(d?)$/.exec(t))) return { k: m[1], cal: +m[2], b: +m[3], m: +m[4], d: !!m[5] };
  if ((m = /^T(\d+)x(\d+)x(\d+)(?::(\w+))?$/.exec(t))) return { k: "T", cal: +m[1], per: +m[2], m: +m[3], type: m[4] || "mk15" };
  if (t[0] === "M" || t[0] === "S") { const body = t.slice(2); for (const key of (t[0] === "M" ? ASM_KEYS : SAM_KEYS)) if (body.startsWith(key)) return { k: t[0], type: key, n: parseInt(body.slice(key.length), 10) || 8 }; }
  return null;
}
const tokens = (arm) => String(arm).split(";").map((x) => x.trim()).filter(Boolean);
const aaOf = (tk) => tk.map(P).filter((p) => p && p.k === "A");
const sumBarrels = (list) => list.reduce((n, p) => n + p.b * p.m, 0);
const hasT = (tk) => tk.some((t) => t[0] === "T");
const hasCIWS = (tk) => tk.some((t) => { const p = P(t); return p && p.k === "A" && p.b >= 6; });
// adding a gun / AA mount of a kind the ship already has makes ONE group (e.g. 5 + 2 twin 40 mm = 7 twin 40 mm): separate groups of the same weapon were all laid out
// over the same wished spots, so the new mounts piled up beside the old ones (and beside the main turrets)
const addTok = (tk, t) => {
  const q = P(t);
  if (q && (q.k === "A" || q.k === "G")) {
    const i = tk.findIndex((x) => { const p = P(x); return p && p.k === q.k && p.cal === q.cal && p.b === q.b && p.d === q.d; });
    if (i >= 0) { const o = P(tk[i]), out = tk.slice(); out[i] = `${q.k}${q.cal}x${q.b}x${o.m + q.m}${q.d ? "d" : ""}`; return out; }
  }
  return [...tk, t];
};
const dropIf = (tk, f) => tk.filter((t) => !f(t, P(t)));
const mapTok = (tk, f) => tk.map((t) => { const p = P(t); return p ? f(t, p) : t; });

// ------------------------------------------------------------------ slot builders ------------------------------------------------------------------------
const WEST = new Set(["usa", "britain", "china"]);
// small / light AA of the war years
function aaSlot(def, tk) {
  if (def.year > 1955) return null;
  const nat = def.nation, opts = [], aa = aaOf(tk), mg = aa.filter((p) => p.cal <= 12.7), o20 = aa.filter((p) => p.cal === 20);
  const m20 = o20.reduce((n, p) => n + p.m * p.b, 0);
  if (WEST.has(nat)) {
    if (mg.length && def.year >= 1930) opts.push({ id: "oerlikon", name: "20 mm Oerlikon replace the machine guns", desc: "The wartime standard: the .50 / .303 mountings are exchanged for single Oerlikon 20 mm cannon.",
      make: (t) => { const n = sumBarrels(mg); return addTok(dropIf(t, (x, p) => p && p.k === "A" && p.cal <= 12.7), aTok(20, 1, Math.max(2, Math.min(12, Math.round(n * 0.75))))); } });
    if (m20 >= 4) opts.push({ id: "bofors", name: "Twin 40 mm Bofors replace Oerlikons", desc: "1943-44 refit: ALL the single / twin 20 mm guns are taken off; one power-operated twin 40 mm Bofors (or the British equivalent) takes the place of every three of them.",
      make: (t) => { const k = def.cls === "pt" ? 1 : Math.max(1, Math.ceil(m20 / 3)); return addTok(dropIf(t, (x, p) => p && p.k === "A" && p.cal === 20), aTok(40, 2, k)); } });
    if (def.cls !== "pt" && def.year >= 1911 && def.year <= 1945 && sumBarrels(aa.filter((p) => p.cal <= 20)) < 4 && !aa.some((p) => p.cal === 40)) opts.push({ id: "addlight", name: "Light AA added (20 mm Oerlikons)", desc: "Old hulls received single Oerlikons on bridge wings and amidships once the air threat was clear.",
      make: (t) => addTok(t, aTok(20, 1, def.cls === "ca" ? 8 : 4)) });
  } else if (nat === "germany") {
    const small20 = o20.filter((p) => p.b < 4), n20 = small20.reduce((n, p) => n + p.m * p.b, 0);                          // quads (Flakvierling) are already what this option gives
    if (small20.length) opts.push({ id: "vierling", name: "2 cm Flakvierling 38 quad mounts", desc: "Every single / twin 2 cm gun is taken off; one four-barrel Flakvierling takes the place of every three of them.",
      make: (t) => { const n = Math.max(1, Math.ceil(n20 / 3)); return addTok(dropIf(t, (x, p) => p && p.k === "A" && p.cal === 20 && p.b < 4), aTok(20, 4, n)); } });
    if (def.cls !== "pt" && def.year >= 1936) opts.push({ id: "flak42", name: "3.7 cm Flak M42 twin added", desc: "A twin 3.7 cm gun on the new stabilised mount.", make: (t) => addTok(t, aTok(37, 2, def.cls === "ca" ? 2 : 1)) });
    if (def.cls === "pt" && def.year >= 1942) opts.push({ id: "flak37", name: "3.7 cm gun aft", desc: "The late S-boats carried a 3.7 cm gun on the afterdeck.", make: (t) => (t.some((x) => /^A37x/.test(x)) ? t : addTok(t, aTok(37, 1, 1))) });
  } else if (nat === "japan") {
    if (def.cls !== "pt" && def.year >= 1930) opts.push({ id: "type96", name: "More Type 96 25 mm mounts", desc: "From 1943 every Japanese hull received extra triple (and single) 25 mm mounts on every free corner.", make: (t) => addTok(t, aTok(25, 3, def.cls === "ca" ? 4 : 2)) });
  } else if (nat === "ussr") {
    if (mg.length) opts.push({ id: "k70", name: "37 mm 70-K replaces the DShK", desc: "Soviet wartime refit: the 12.7 mm machine guns are exchanged for 37 mm 70-K automatic guns.",
      make: (t) => addTok(dropIf(t, (x, p) => p && p.k === "A" && p.cal <= 12.7), aTok(37, def.cls === "pt" ? 1 : 2, Math.max(1, Math.min(4, Math.ceil(sumBarrels(mg) / 2))))) });
  }
  // postwar US: the 3-in/50 twin replaces the 40 mm
  if (nat === "usa" && def.year >= 1943 && aa.some((p) => p.cal === 40)) opts.push({ id: "three_in", name: "Twin 3-in/50 replace the 40 mm", desc: "1950s fit: the radar-directed twin 3-inch/50 (Mk 33) replaces the Bofors mounts.",
    make: (t) => { const n = sumBarrels(aa.filter((p) => p.cal === 40)); return addTok(dropIf(t, (x, p) => p && p.k === "A" && p.cal === 40), aTok(76, 2, Math.max(1, Math.ceil(n / 3)))); } });
  return opts.length ? { id: "aa", title: "Light anti-aircraft", desc: "Automatic guns for the air threat. Also useful against small boats that come close.", options: opts } : null;
}
// torpedo tubes landed for AA / ASW weight
function tubesSlot(def, tk) {
  if (def.cls === "pt" || !hasT(tk) || def.year < 1925 || def.year > 1956 || !["usa", "britain", "china", "japan"].includes(def.nation)) return null;
  const t = tk.map(P).find((p) => p && p.k === "T"); if (!t) return null;
  const addAA = (x, n = 1) => (def.nation === "japan" ? addTok(x, aTok(25, 3, 2 * n)) : addTok(x, aTok(40, 4, n)));
  const opts = [];
  if (t.m >= 2) opts.push({ id: "half", name: `One torpedo bank landed (${t.per * Math.ceil(t.m / 2)} tubes left)`, desc: "Topweight was the enemy: one bank of tubes came off and a heavy AA mount took its place (US / RN / IJN practice from 1943).",
    make: (x) => addAA(mapTok(x, (s, p) => (p.k === "T" ? tTok(p.cal, p.per, Math.ceil(p.m / 2), p.type) : s)), 1) });
  opts.push({ id: "none", name: "All torpedo tubes landed", desc: "A pure gun / AA ship: no torpedoes, more flak.", make: (x) => addAA(dropIf(x, (s, p) => p && p.k === "T"), 2) });
  return { id: "tubes", title: "Torpedo tubes", desc: "Give up torpedoes for anti-aircraft guns.", options: opts };
}
// PT boats of the war: gunboat configuration
function ptSlot(def, tk) {
  if (def.cls !== "pt" || def.year > 1955 || !hasT(tk)) return null;
  if (WEST.has(def.nation)) return { id: "gunboat", title: "Boat configuration", desc: "PT boats were reconfigured in service.", options: [
    { id: "gunboat", name: "Gunboat fit: half the torpedoes, 40 mm Bofors aft", desc: "Torpedo tubes / racks reduced and a 40 mm Bofors added aft — the late-war PT configuration used against barges.",
      make: (x) => { const y = mapTok(x, (s, p) => (p.k === "T" ? tTok(p.cal, p.per, Math.max(1, Math.ceil(p.m / 2)), p.type) : s)); return y.some((s) => /^A40x/.test(s)) ? y : addTok(y, aTok(40, 1, 1)); } }] };
  return null;
}
// close-in weapons / better SAMs of the Cold War
const CIWS_BY_NATION = { usa: aTok(20, 6, 1), britain: aTok(20, 6, 1), japan: aTok(20, 6, 1), ussr: aTok(30, 6, 1), china: aTok(30, 7, 1) };
const CIWS_NAME = { usa: "Phalanx 20 mm CIWS", britain: "Phalanx / Goalkeeper CIWS", japan: "Phalanx 20 mm CIWS", ussr: "AK-630 30 mm CIWS", china: "Type 730 30 mm CIWS" };
function ciwsSlot(def, tk) {
  if (def.cls === "pt" || def.year < 1960 || def.displacement < 2000 || hasCIWS(tk)) return null;
  if (def.nation === "germany") {
    if (def.year < 1975 || tk.some((x) => /^S:ram/.test(x))) return null;
    return { id: "ciws", title: "Close-in defence", desc: "Last-ditch protection against missiles and small boats.", options: [{ id: "ram", name: "RIM-116 RAM launcher added", desc: "21-cell Rolling Airframe Missile launcher on the hangar roof.", make: (x) => addTok(x, "S:ram21") }] };
  }
  const t = CIWS_BY_NATION[def.nation]; if (!t) return null;
  if (def.year < 1965) return null;
  return { id: "ciws", title: "Close-in defence", desc: "Last-ditch protection against missiles and small boats.", options: [{ id: "ciws", name: `${CIWS_NAME[def.nation]} added`, desc: "A gatling mount on the superstructure: fires at everything that comes close, boats included.", make: (x) => addTok(x, t) }] };
}
const SAM_UP = {
  usa: { tartar: ["sm1", "RIM-66 SM-1MR replaces Tartar", "The Standard Missile (MR) refit of the Charles F. Adams class."], sm2: ["sm6", "RIM-174 SM-6 (Extended Range)", "SM-6 integrated on Aegis / Mk 41 ships."], seasparrow: ["essm", "RIM-162 ESSM replaces Sea Sparrow", "Evolved Sea Sparrow in the same cells."] },
  japan: { tartar: ["sm1", "RIM-66 SM-1MR replaces Tartar", "JMSDF Standard Missile conversion."], sm2: ["sm6", "RIM-174 SM-6 (Extended Range)", "JMSDF Aegis ships were upgraded for the SM-6."], seasparrow: ["essm", "RIM-162 ESSM replaces Sea Sparrow", "ESSM in the VLS."] },
  germany: { tartar: ["sm1", "RIM-66 SM-1MR replaces Tartar", "Lütjens class: Standard Missile refit."], seasparrow: ["essm", "RIM-162 ESSM replaces Sea Sparrow", "The F122 / F123 frigates were prepared for the ESSM."] }
};
function samSlot(def, tk) {
  const tab = SAM_UP[def.nation]; if (!tab) return null;
  const opts = [];
  for (const x of tk) {
    const p = P(x); if (!p || p.k !== "S") continue;
    const up = tab[p.type]; if (!up) continue;
    if (up[0] === "essm" && def.year < 1982) continue;
    if (up[0] === "sm6" && def.year < 1985) continue;
    opts.push({ id: up[0], name: up[1], desc: up[2], make: (y) => y.map((s) => (s === x ? `S:${up[0]}${p.n}` : s)) });
    break;
  }
  return opts.length ? { id: "sam", title: "Air-defence missiles", desc: "Better surface-to-air missiles in the same launchers.", options: opts } : null;
}

// ------------------------------------------------------------------ famous single conversions (curated) -----------------------------------------------------------
const CURATED = {
  jpn_mogami: [{ id: "gun", title: "Main battery", desc: "The Mogami class was designed with 15.5 cm triples (a 'light cruiser' under the treaty) and rearmed with 20.3 cm guns in 1939-40.", options: [
    { id: "g203", name: "20.3 cm twin turrets (1939 refit)", desc: "The treaty limit was dropped: five 20.3 cm twin turrets replace the five 15.5 cm triples.", make: (t) => t.map((x) => (x === "G155x3x5" ? "G203x2x5" : x)) }] }],
  usa_fletcher: [{ id: "gun", title: "Gun mounts", desc: "Pacific refits traded a gun for more flak.", options: [
    { id: "no3", name: "No. 3 5-inch mount removed, quad 40 mm", desc: "Many Fletchers landed the amidships 5-inch mount for a quad Bofors (and radar).", make: (t) => addTok(t.map((x) => (x === "G127x1x5d" ? "G127x1x4d" : x)), aTok(40, 4, 1)) }] }],
  usa_gleaves: [{ id: "gun", title: "Gun mounts", desc: "Pacific refits traded a gun for more flak.", options: [
    { id: "no3", name: "No. 3 5-inch mount removed, quad 40 mm", desc: "A quad Bofors replaced the amidships 5-inch gun.", make: (t) => addTok(t.map((x) => (x === "G127x1x5d" ? "G127x1x4d" : x)), aTok(40, 4, 1)) }] }],
  uk_dido: [{ id: "gun", title: "Gun mounts", desc: "Wartime Didos gave up a turret for AA.", options: [
    { id: "noq", name: "'Q' turret removed, 40 mm added", desc: "The superfiring midships turret came off; a quad pom-pom took its place and the ship ran lighter.", make: (t) => addTok(t.map((x) => (x === "G133x2x5d" ? "G133x2x4d" : x)), aTok(40, 4, 1)) }] }],
  uk_tiger: [{ id: "conv", title: "1970s conversion", desc: "HMS Tiger became a helicopter cruiser.", options: [
    { id: "heli", name: "Helicopter cruiser: aft 6-inch turret off, Sea Cat", desc: "The aft turrets were removed for a hangar and two Sea Cat launchers.", make: (t) => addTok(dropIf(t.map((x) => (x === "G152x2x2d" ? "G152x2x1d" : x)), (x, p) => p && p.k === "G" && p.cal === 76), "S:seacat4") }] }],
  uk_leander: [{ id: "exo", title: "Batch 3 conversion", desc: "The 'Exocet Leanders'.", options: [
    { id: "exo", name: "Exocet MM38 (Batch 3 Leander)", desc: "Four Exocet launchers where the B 4.5-inch turret used to be.", make: (t) => addTok(t, "M:exocet4") }] }],
  ussr_kotlin: [{ id: "sam", title: "Kotlin-SAM conversion", desc: "Eight Kotlins were converted to carry the first Soviet fleet SAM.", options: [
    { id: "volna", name: "SA-N-1 launcher replaces aft 130 mm turret", desc: "The after twin 130 mm turret is landed for a Volna launcher and its radars.", make: (t) => addTok(t.map((x) => (x === "G130x2x2" ? "G130x2x1" : x)), "S:volna16") }] }],
  usa_adams: [{ id: "harp", title: "Anti-ship missiles", desc: "The Mk 13 launcher was made Harpoon-capable.", options: [
    { id: "harpoon", name: "Harpoon (Mk 13 launcher)", desc: "Four Harpoon anti-ship missiles carried in the Mk 13 launcher alongside the Standards.", make: (t) => addTok(t, "M:harpoon4") }] }]
};

const CACHE = new Map();
/** every refit slot a hull can have: [{ id, title, desc, options: [{ id, name, desc, make(tokens) }] }] (stock option NOT included) */
export function refitSlots(def) {
  const base = def.base || def;
  if (CACHE.has(base.id)) return CACHE.get(base.id);
  const tk = tokens(base.armStr), out = [];
  for (const f of [aaSlot, tubesSlot, ptSlot, ciwsSlot, samSlot]) { let s = null; try { s = f(base, tk); } catch (e) { s = null; } if (s && s.options.length) out.push(s); }
  for (const c of CURATED[base.id] || []) out.push(c);
  // drop options that do not change anything or would produce an unparsable ship; make the ids unique
  for (const s of out) s.options = s.options.filter((o) => { try { const arm = o.make(tk).join(";"); if (arm === base.armStr) return false; const w = parseArmament(arm, base.year); return w.guns.length + w.aa.length + w.asm.length + w.sam.length > 0; } catch (e) { return false; } });
  const res = out.filter((s) => s.options.length);
  CACHE.set(base.id, res);
  return res;
}
/** chosen = { slotId: optionId } -> armament string of the variant (unknown / stock choices ignored) */
export function refitArm(def, chosen) {
  const base = def.base || def;
  let tk = tokens(base.armStr);
  for (const s of refitSlots(base)) {
    const o = chosen && s.options.find((q) => q.id === chosen[s.id]);
    if (o) { try { tk = o.make(tk); } catch (e) { /* keep */ } }
  }
  return tk.join(";");
}
export function variantDef(def, chosen) { const base = def.base || def; return shipVariant(base, refitArm(base, chosen)); }

/** short "+8x 40 mm AA, -5 torpedo tubes" text describing what a refit option changes (computed on the real ship) */
export function refitDelta(def, slotId, optId) {
  const base = def.base || def, v = variantDef(base, { [slotId]: optId });
  const tally = (d) => {
    const m = {};
    for (const g of d.weapons.guns) m[`${g.cal} mm gun`] = (m[`${g.cal} mm gun`] || 0) + g.barrels * g.mounts;
    for (const a of d.weapons.aa) m[`${a.cal} mm AA`] = (m[`${a.cal} mm AA`] || 0) + a.barrels * a.mounts;
    if (d.weapons.torp) m["torpedo tube"] = d.weapons.torp.tubes;
    for (const a of d.weapons.asm) m[`${a.name || a.type}`] = (m[`${a.name || a.type}`] || 0) + a.count;
    for (const a of d.weapons.sam) m[`${a.name || a.type}`] = (m[`${a.name || a.type}`] || 0) + a.count;
    return m;
  };
  const A = tally(base), B = tally(v), out = [];
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) { const d = (B[k] || 0) - (A[k] || 0); if (d) out.push(`${d > 0 ? "+" : "−"}${Math.abs(d)}× ${k}`); }
  return out.join(" • ");
}
