// =========================================================================
// ha/shipModules.js — HEAVY AIR Naval: every weapon and sensor of a ship is a MODULE with its own hit points: gun / AA mounts, torpedo mounts, missile
// launchers and the radar. Pure logic (no THREE, no I/O): the server applies it, the client only reads the snapshot (hp % per module, same order).
//
//   HP       ~ the weight of the mount (calibre) x armour of the ship, and the MORE powerful the weapon the LESS hp it has (fast / heavy hitters are
//              delicate: loaders, hoists, electronics) -> see hpOf().
//   Damage   - a shell WITHOUT an explosive charge (AP / APC) hurts a module only when it hits it DIRECTLY (path through the mount's cylinder);
//            - an EXPLOSIVE shell (HE / HC / CP / SAP...) also does AREA damage around the burst: the bigger the calibre and the charge, the bigger the radius;
//              the farther the module is from the burst the less damage it takes (zero at the edge of the radius).
//   Repair   - destroyed / damaged modules are part of the repair-kit plan (shipFlood.js).
// Frame: local z = bow(+), x = port(+), y above the waterline.
// =========================================================================
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** explosive content of each shell type (see AMMO_TYPES in shipItems.js): 0 = solid, 1 = a big bursting charge */
export const BLAST = { ap: 0.18, apc: 0.18, sap: 0.6, cpbc: 0.5, cp: 0.55, he: 1.0, hc: 1.18, hebf: 0.85 };
export const blastOf = (ammoId, ap) => (ammoId && BLAST[ammoId] != null) ? BLAST[ammoId] : (ap ? 0.18 : 1.0);

/** reference damage of a shell of this calibre against a module (a direct hit) */
export const unitDamage = (cal) => 0.055 * Math.pow(Math.max(7, cal), 1.75);
/** radius (m) of the burst: calibre x charge */
export const blastRadius = (cal, bl) => 0.034 * cal * Math.sqrt(Math.max(0, bl));

export const KIND_LABEL = { main: "MAIN BATTERY", sec: "SECONDARY GUN", aa: "AA MOUNT", torp: "TORPEDO TUBES", asm: "MISSILE LAUNCHER", radar: "RADAR" };

function hpOf(kind, o) {
  switch (kind) {
    case "main": case "sec": case "aa": {
      const D = unitDamage(o.cal), bar = Math.max(1, o.barrels || 1);
      const floor = kind === "aa" ? 150 : kind === "sec" ? 380 : 560;
      let hp = Math.max(floor, D * (kind === "aa" ? 3.2 : 3.6) * Math.pow(bar, 0.4));
      const pot = bar * (o.rof || 10) / 60 * (o.dmgHE || D);                          // HE damage per second of the mount = how "powerful" it is
      hp *= clamp(1.5 - 0.35 * Math.log10(1 + pot / 10), 0.6, 1.2);                   // the more powerful, the more delicate
      hp *= (kind === "aa" ? 1 : 0.75) * (1 + clamp(o.armor || 0, 0, 400) / 140 * (o.cal >= 100 ? 0.7 : 0.3));       // turret / shield plating of the ship
      return Math.round(hp);
    }
    case "torp": return Math.round(380 * (0.8 + 0.2 * Math.max(1, o.tubes || 1)) * (1 + clamp(o.armor || 0, 0, 300) / 300));
    case "asm": return Math.round(520 * (1 + clamp(o.armor || 0, 0, 300) / 400) * (o.vls ? 1.5 : 1));
    case "radar": return 240;
    default: return 300;
  }
}

/** static description of the modules of a def (cached on the def). Order: mounts, torpedo mounts, missile launchers, radar */
export function modulesOf(def) {
  if (def._mods) return def._mods;
  const list = [], armor = def.armor || 0;
  def.mounts.forEach((m, i) => {
    const kind = m.group === "aa" ? "aa" : (m.group === "sec" ? "sec" : "main");
    list.push({ id: "g" + i, kind, mi: i, x: m.x || 0, z: m.z || 0, y: m.y || 3, r: Math.max(0.8, m.r || 1.2), cal: m.cal,
      hpMax: hpOf(kind, { cal: m.cal, barrels: m.barrels, rof: m.stats && m.stats.rof, dmgHE: m.stats && m.stats.dmgHE, armor }) });
  });
  const T = def.weapons.torp, lay = def.layout || {};
  if (T) {
    const tl = (lay.torp && lay.torp.length) ? lay.torp : [{ x: def.beam * 0.3, z: 0 }];
    const per = T.tubes / tl.length;
    tl.forEach((tm, j) => list.push({ id: "t" + j, kind: "torp", ti: j, x: tm.x || 0, z: tm.z || 0, y: (tm.base != null ? tm.base : 3) + 1.0, r: Math.max(1.4, (tm.pl || 4) * 0.4), tubes: per, hpMax: hpOf("torp", { tubes: per, armor }) }));
  }
  if (def.weapons.asm && def.weapons.asm.length) {
    const al = (lay.asm && lay.asm.length) ? lay.asm : [];
    const vls = lay.plan && lay.plan.vls;
    if (al.length) al.forEach((a, j) => list.push({ id: "a" + j, kind: "asm", ai: j, x: a.x || 0, z: a.z || 0, y: (a.base != null ? a.base : 3) + 1.0, r: Math.max(1.5, (a.pl || 4) * 0.4), hpMax: hpOf("asm", { armor }) }));
    else if (vls) list.push({ id: "a0", kind: "asm", ai: 0, x: vls.x || 0, z: vls.z || 0, y: (vls.base != null ? vls.base : 3) + 0.5, r: Math.max(2, (vls.hz || 3) * 0.8), hpMax: hpOf("asm", { armor, vls: true }) });
    else list.push({ id: "a0", kind: "asm", ai: 0, x: 0, z: def.length * 0.2, y: 4, r: 2.5, hpMax: hpOf("asm", { armor }) });
  }
  { const mast = lay.plan && lay.plan.mast; list.push({ id: "r0", kind: "radar", tall: true, x: mast ? mast.x || 0 : 0, z: mast ? mast.z || 0 : 0, y: clamp(mast ? (mast.base || 8) * 0.8 : 8, 5, 14), r: 3.2, hpMax: hpOf("radar", {}) }); }     // the antenna sits on a tall mast: any burst or hit in the superstructure around it counts
  def._mods = list;
  return list;
}

/** dynamic state (one per module, same order as modulesOf): { hp, max, dead } */
export function createMods(def) { return modulesOf(def).map((s) => ({ hp: s.hpMax, max: s.hpMax, dead: false })); }
export function modsDamaged(mods) { for (const m of mods) if (m.hp < m.max - 0.5) return true; return false; }
export function modsDeadCount(mods) { let n = 0; for (const m of mods) if (m.dead) n++; return n; }

// ---- queries used by the server -------------------------------------------------------------------------------------------------------------------
export function mountMod(def, mods, mi) { return mods[mi]; }                              // mounts come first, in def.mounts order
export function tubesAlive(def, mods) {
  const st = modulesOf(def); let n = 0;
  for (let i = 0; i < st.length; i++) if (st[i].kind === "torp" && !mods[i].dead) n += st[i].tubes;
  return Math.round(n);
}
export function asmAlive(def, mods) { const st = modulesOf(def); let any = false, n = 0; for (let i = 0; i < st.length; i++) if (st[i].kind === "asm") { n++; if (!mods[i].dead) any = true; } return n === 0 ? true : any; }
export function radarAlive(def, mods) { const st = modulesOf(def); for (let i = 0; i < st.length; i++) if (st[i].kind === "radar") return !mods[i].dead; return true; }
/** share (0..1) of the anti-aircraft / anti-missile guns still working (weighted by barrels) */
export function aaFrac(def, mods) {
  let tot = 0, ok = 0;
  def.mounts.forEach((m, i) => { if (m.group !== "aa") return; const w = Math.max(1, m.barrels || 1) * Math.pow(m.cal, 0.5); tot += w; if (!mods[i].dead) ok += w * (0.4 + 0.6 * mods[i].hp / mods[i].max); });
  return tot > 0 ? ok / tot : 1;
}

// ---- damage -----------------------------------------------------------------------------------------------------------------------------------------
/** closest horizontal distance between the (local) segment a->b and (x, z), only counting the part of the path whose height is inside [y0, y1] */
function pathMiss(a, b, x, z, y0, y1) {
  let best = 1e9;
  for (let k = 0; k <= 6; k++) {
    const f = k / 6, lz = a[0] + (b[0] - a[0]) * f, lx = a[1] + (b[1] - a[1]) * f, y = a[2] + (b[2] - a[2]) * f;
    if (y < y0 || y > y1) continue;
    const d = Math.hypot(lz - z, lx - x); if (d < best) best = d;
  }
  return best;
}
/**
 * One explosion / impact against all modules. shell = { cal, ap (bool), bl (0..1 charge), dmgMul };
 * path = { a: [lz, lx, y], b: [lz, lx, y] } the last stretch of the projectile in the ship frame (b = point of impact);
 * burst = [lz, lx, y] where it detonates (only used when bl > 0.3).
 * Returns [{ i, dmg, direct }] for the modules that were hurt (the caller applies them).
 */
export function shellVsModules(def, shell, path, burst) {
  const st = modulesOf(def), out = [];
  const D = unitDamage(shell.cal) * (shell.dmgMul || 1), bl = shell.bl;
  const area = bl >= 0.3, R = area ? blastRadius(shell.cal, bl) : 0;
  for (let i = 0; i < st.length; i++) {
    const s = st[i];
    let dmg = 0, direct = false;
    const miss = s.tall ? pathMiss(path.a, path.b, s.x, s.z, -5, 90) : pathMiss(path.a, path.b, s.x, s.z, s.y - 2.6, s.y + 1.8);
    if (miss <= s.r * 1.1 + 0.3) { direct = true; dmg += D * (0.78 + 0.45 * bl); }          // a solid shell: ~0.85 D;  an HE shell: ~1.2 D
    if (area) {
      const d = Math.max(0, Math.hypot(burst[0] - s.z, burst[1] - s.x, (burst[2] - s.y) * (s.tall ? 0.25 : 0.8)) - s.r);
      if (d < R) dmg += D * 1.1 * bl * Math.pow(1 - d / R, 1.4);
    }
    if (dmg > 0.5) out.push({ i, dmg, direct });
  }
  return out;
}
/** a plain blast (missile warhead): centre c = [lz, lx, y], damage unit D, radius R */
export function blastVsModules(def, c, D, R) {
  const st = modulesOf(def), out = [];
  for (let i = 0; i < st.length; i++) {
    const s = st[i], d = Math.max(0, Math.hypot(c[0] - s.z, c[1] - s.x, (c[2] - s.y) * (s.tall ? 0.25 : 0.8)) - s.r);
    if (d < R) out.push({ i, dmg: D * Math.pow(1 - d / R, 1.2), direct: d <= 0.01 });
  }
  return out;
}
