// =========================================================================
// ha/shipLayout.js — HEAVY AIR Naval: the DECK PLAN of every ship (pure data, shared by the server's fire control, the bots and the 3D builder)
// One source of truth for: hull outline + sheer line, superstructure blocks, funnels, masts, and WHERE every gun mount / torpedo mount / missile pod sits.
// Nothing is placed by hand any more: structures reserve space first, weapons are then dropped into free deck space (no part inside another part),
// each weapon stands ON the deck (barbette height = deck height at that spot), and its fire arc is cut by whatever its barrels would hit.
// Local frame: +z = bow, +x = PORT, y up, y = 0 at the waterline.
// =========================================================================
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- hull outline / sheer ------------------------------------------------------
// plan-view half-width profile, stern -> bow:  [z / L (-0.5..0.5), half beam / (B/2)]
export const HULL_PLAN = {
  pt: [[-0.5, 0.80], [-0.46, 0.96], [-0.36, 1.0], [0.08, 1.0], [0.26, 0.84], [0.40, 0.48], [0.5, 0.0]],
  dd: [[-0.5, 0.74], [-0.45, 0.93], [-0.32, 1.0], [0.16, 1.0], [0.32, 0.88], [0.44, 0.52], [0.5, 0.0]],
  ca: [[-0.5, 0.70], [-0.44, 0.92], [-0.30, 1.0], [0.18, 1.0], [0.34, 0.88], [0.45, 0.52], [0.5, 0.0]]
};
const FB_VIS = { pt: 1.0, dd: 0.80, ca: 0.80 };                                              // the 3D deck sits at this fraction of def.freeboard (the physics freeboard is unchanged): real destroyers have ~3.5 m of side, not 5
const SHEER = { pt: [0.22, 0.10], dd: [0.36, 0.14], ca: [0.32, 0.12] };           // deck rise at the bow / stern (fraction of the freeboard)
export function hullHW(def, z) {                                                      // half width of the DECK EDGE at z (m)
  const p = HULL_PLAN[def.cls] || HULL_PLAN.dd, zn = clamp(z / def.length, -0.5, 0.5);
  for (let i = 0; i < p.length - 1; i++) if (zn <= p[i + 1][0]) { const t = (zn - p[i][0]) / Math.max(1e-6, p[i + 1][0] - p[i][0]); return (p[i][1] + (p[i + 1][1] - p[i][1]) * t) * def.beam * 0.5; }
  return 0;
}
export function deckY(def, z) {                                                       // top of the main deck (m above the waterline) at z
  const zn = clamp(2 * z / def.length, -1, 1), sh = SHEER[def.cls] || SHEER.dd;
  const s = zn > 0 ? sh[0] * Math.pow(zn, 2.2) : sh[1] * Math.pow(-zn, 2.2);
  return def.freeboard * FB_VIS[def.cls] * (1 + s) + 0.18;
}

// ---------------------------------------------------------------- mount dimensions (same numbers in the server layout and in the models) ------
export const isPomPom = (cal, barrels) => barrels === 8 && cal >= 37 && cal <= 45;                        // Vickers 2-pdr octuple mounting (HMS Belfast & co)
export function mountDims(cal, barrels = 1) {
  const big = cal >= 100, mid = cal >= 57;
  let w = clamp((cal * 0.028 + 0.5) * (barrels >= 3 ? 1.28 : barrels === 2 ? 1.0 : 0.86), 1.0, 9.6);    // gun house width: 127 mm twin ~4 m, 203 mm triple ~7.7 m
  let h = clamp(cal * 0.0095 + 0.75, 0.9, 3.0);
  if (barrels >= 6) w = clamp(1.5 + cal * 0.02, 1.7, 2.6);                                                // close-in weapon systems (Phalanx, AK-630, Type 730/1130): a drum
  if (isPomPom(cal, barrels)) { w = 2.7; h = 2.0; }                                                       // the 8-barrel pom-pom (2 x 4 barrels): a big open-backed box, not a drum
  const bLen = clamp(cal * (big ? 0.032 : mid ? 0.036 : 0.045) + (big ? 0 : 0.4), 0.9, 12);               // barrel length beyond the gun house (real L/45..L/55 barrels)
  const bR = clamp(cal * 0.00085 + 0.03, 0.05, 0.34);
  const bArc = clamp(cal * (big ? 0.0125 : mid ? 0.0160 : 0.022), 0.9, 15) * 1.15;                              // reach used to cut the fire arcs (kept from the first naval release: arcs are game-play)
  return { w, h, r: w * 0.60, bLen, bArc, bR, big, mid };
}
// ---------------------------------------------------------------- SAM launchers: what each missile system really sat on --------------------------------------
// k: arm1 (single-arm rail launcher on a blockhouse: Mk 13, 3S-90), arm2 (twin-arm: Mk 12 / Mk 26 / Sea Dart / Sea Slug / Volna / Osa-M), quad (Seacat), box (8/6-cell
// canister box: Mk 29 Sea Sparrow, GWS 25 Sea Wolf, HQ-7), ram (21/24-tube RAM / HQ-10 launcher), rotary (S-300F / Kinzhal revolver hatches), pantsir, manpad, vls (Mk 41 & co)
// ml / mr: real missile length / radius in metres
export function samLaunchers(def) {
  const y = def.year, out = [], seen = new Set();
  const VLS = { k: "vls" };
  for (const s of def.weapons.sam) {
    let k;
    switch (s.type) {
      case "tartar": k = { k: "arm1", ml: 4.6, mr: 0.17 }; break;
      case "sm1": k = { k: "arm1", ml: 4.6, mr: 0.17 }; break;
      case "talos": k = { k: "arm2", ml: 9.8, mr: 0.38, big: 1 }; break;
      case "sm2": k = y < 1988 ? { k: "arm2", ml: 4.7, mr: 0.17 } : VLS; break;
      case "seaslug": k = { k: "arm2", ml: 6.1, mr: 0.2, boost: 1 }; break;
      case "seadart": k = { k: "arm2", ml: 4.4, mr: 0.21 }; break;
      case "volna": k = { k: "arm2", ml: 5.8, mr: 0.17 }; break;
      case "osam": k = { k: "arm2", ml: 3.2, mr: 0.105, drum: 1 }; break;
      case "shtil": k = { k: "arm1", ml: 5.5, mr: 0.2 }; break;
      case "seacat": k = { k: "quad", ml: 1.5, mr: 0.095 }; break;
      case "seasparrow": k = y < 1990 ? { k: "box", cols: 4, rows: 2, ml: 3.7, mr: 0.1 } : VLS; break;
      case "seawolf": k = y < 1985 ? { k: "box", cols: 3, rows: 2, ml: 2.0, mr: 0.1 } : VLS; break;
      case "hq7": k = { k: "box", cols: 4, rows: 2, ml: 2.2, mr: 0.08 }; break;
      case "ram": k = { k: "ram", cols: 7, rows: 3 }; break;
      case "hq10": k = { k: "ram", cols: 6, rows: 4 }; break;
      case "s300f": k = { k: "rotary", rows: 6, r: 0.95 }; break;
      case "kinzhal": k = { k: "rotary", rows: 4, r: 0.62 }; break;
      case "pantsir": k = { k: "pantsir" }; break;
      case "stinger": case "strela": k = { k: "manpad" }; break;
      default: k = VLS;
    }
    const key = k.k + (k.cols || "") + (k.ml || "");
    if (!seen.has(key)) { seen.add(key); out.push(k); }
  }
  return out;
}
// Torpedo tubes: trainable mounts (ships) rotate on the deck and only launch once the tubes point at the target (the arc below, relative to the bow, on either
// broadside); fixed racks (PT boats) launch exactly where they point (slightly outboard of the bow) and only the racks on the side the player looks at.
export const TORP_TRAIN = { rate: 0.30, minRel: 0.42, maxRel: 2.72, tol: 0.03, fixedOut: 0.10 };      // rate rad/s, arc |rel| in [minRel, maxRel], launch tolerance rad, outward angle of a fixed rack
export function torpDims(T, cls) {
  const tl = clamp(T.cal * 0.0125, 4.2, 8.0), tr = clamp(T.cal * 0.00055, 0.2, 0.34);
  const per = Math.max(1, T.perMount), cols = per >= 4 ? 2 : 1, rows = Math.ceil(per / cols);
  const width = cols === 1 ? Math.max(0.9, (per > 1 ? rows : 1) * tr * 2.3 + 0.4) : cols * tr * 2.5 + 0.5;
  return { tl, tr, per, cols, rows, width };
}

// ---------------------------------------------------------------- shape helpers ---------------------------------------------------------------
function overlap(a, b, pad) {
  if (a.kind === "circle" && b.kind === "circle") return Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r + pad;
  if (a.kind === "rect" && b.kind === "rect") return Math.abs(a.x - b.x) < a.hx + b.hx + pad && Math.abs(a.z - b.z) < a.hz + b.hz + pad;
  const c = a.kind === "circle" ? a : b, r = a.kind === "circle" ? b : a;
  const dx = Math.max(Math.abs(c.x - r.x) - r.hx, 0), dz = Math.max(Math.abs(c.z - r.z) - r.hz, 0);
  return dx * dx + dz * dz < (c.r + pad) * (c.r + pad);
}
const extX = (s) => (s.kind === "circle" ? s.r : s.hx);
const extZ = (s) => (s.kind === "circle" ? s.r : s.hz);

export function mainSplit(def) {                       // [forward mounts, aft mounts] of the biggest gun group
  const g = def.weapons.guns.slice().sort((a, b) => b.cal - a.cal)[0]; if (!g) return [0, 0];
  const n = g.mounts; if (n >= 8) return [0, 0];
  const nf = n === 1 ? 1 : n === 2 ? 1 : n === 3 ? 2 : n === 4 ? 2 : n === 5 ? 2 : n === 6 ? 3 : Math.ceil(n / 2);
  return [nf, n - nf];
}
// ---------------------------------------------------------------- the structures (superstructure, funnels, masts ...) -----------------------
function structurePlan(def) {
  const L = def.length, B = def.beam, FB = def.freeboard, cls = def.cls, modern = def.year >= 1960, ww1 = def.year < 1930;
  const S = [], O = [];
  const house = (id, z, len, hw, h, extra = {}) => { S.push({ t: "house", id, x: 0, z, len, hw, h, base: deckY(def, z) - 0.25, ...extra }); O.push({ kind: "rect", x: 0, z, hx: hw, hz: len / 2, top: deckY(def, z) + h }); };
  const out = { S, O, bridge: null, mast: null, funnels: [], aftHouse: null, deckH: 2.5, bh: 0 };
  if (cls === "pt") {
    const cabH = clamp(FB * 0.9 + 0.9, 1.6, 2.7), len = L * (modern ? 0.24 : 0.20), hw = B * (def.weapons.torp ? 0.22 : 0.29), z = L * 0.06;
    house("cab", z, len, hw, cabH);
    out.bridge = { z, len, hw, h: cabH, top: deckY(def, z) + cabH };
    out.mast = { z: L * 0.04, x: 0, base: deckY(def, z) + cabH + 0.2, h: modern ? 4.2 : 3.4, stem: 0 };
    out.deckH = cabH;
    for (const sx of [-1, 1]) { S.push({ t: "exhaust", x: sx * B * 0.36, z: -L * 0.40, base: deckY(def, -L * 0.4) - 0.2 }); O.push({ kind: "rect", x: sx * B * 0.36, z: -L * 0.40, hx: 0.34, hz: 0.55, top: deckY(def, -L * 0.4) + 0.5 }); }
    if (def.weapons.sam.length) {                                                      // missile boat with a SAM (RAM / Pantsir / Strela / Stinger): the launcher stands on the afterdeck
      const hwv = Math.min(1.5, B * 0.2), lv = Math.min(4.2, L * 0.09), vz = -L * 0.23;
      S.push({ t: "vls", x: 0, z: vz, len: lv, hw: hwv, base: deckY(def, vz) - 0.1, kinds: samLaunchers(def) });
      O.push({ kind: "rect", x: 0, z: vz, hx: hwv, hz: lv / 2, top: deckY(def, vz) + 0.3 });
    }
    return out;
  }
  const deckH = clamp(L * 0.022, 2.3, 3.7);                                           // one real deck of superstructure
  const bh = deckH * (cls === "ca" ? (modern ? 3.0 : 2.5) : (modern ? 2.6 : 2.0));       // WWII destroyer: pilot house + bridge ~ 2 decks; a modern hull: 3
  const bw = B * (modern ? 0.62 : 0.50), bl = L * (modern ? 0.20 : cls === "ca" ? 0.13 : 0.11);
  const bz = modern ? L * 0.12 : L * (cls === "ca" ? 0.14 : 0.16);
  const topH = deckH * (modern ? 0.9 : 0.75);
  out.deckH = deckH; out.bh = bh;
  house("bridge", bz, bl, bw * 0.5 * 1.06, bh + topH, { tier: { h2: topH, len2: bl * 0.82, hw2: bw * 0.5 * 1.1, dz2: bl * 0.06 }, upper: cls === "ca" && !modern });
  out.bridge = { z: bz, len: bl, hw: bw * 0.55, h: bh + topH, top: deckY(def, bz) + bh + topH };
  const stem = (cls === "ca" && !modern ? bh * 0.45 : 0) + (modern ? Math.max(2.0, B * 0.22) : 0);            // tower / pedestal between the bridge roof and the foot of the mast
  out.mast = { z: bz - bl * 0.05, x: 0, base: deckY(def, bz) + bh + topH + stem, h: cls === "pt" ? 3.5 : Math.max(8, L * (modern ? 0.14 : 0.10)), stem };
  let cursor = bz - bl / 2;
  // funnels, one behind the other, never inside the bridge or each other
  const nF = modern ? (cls === "ca" ? 2 : 1) : (cls === "ca" ? (ww1 ? 3 : 2) : (ww1 ? 3 : def.year < 1945 ? 2 : 1));
  const fR = Math.max(0.9, B * (modern ? 0.14 : 0.115)), fH = deckH * (cls === "ca" ? 3.1 : 2.8) * (modern ? 0.72 : 1.0), lean = fH * 0.10;
  const gap = 0.022 * L;
  for (let i = 0; i < nF; i++) {
    const fz = cursor - gap - fR * 1.15 - lean * 0.5;
    S.push({ t: "funnel", x: 0, z: fz, r: fR, h: fH, base: deckY(def, fz) - 0.25, lean });
    O.push({ kind: "rect", x: 0, z: fz - lean * 0.2, hx: fR * 1.05, hz: fR * 1.15 + lean * 0.7, top: deckY(def, fz) + fH });
    out.funnels.push({ z: fz, r: fR, h: fH, top: deckY(def, fz) + fH, lean });
    cursor = fz - fR * 1.15 - lean * 0.5;
  }
  const [, naft] = mainSplit(def);
  if (modern && naft === 0) {                          // helideck at the stern + an aft deckhouse (hangar) in front of it
    const hlen = L * 0.12, hz = -L * 0.5 + hlen / 2 + 0.02 * L;
    S.push({ t: "helideck", x: 0, z: hz, len: hlen, hw: B * 0.42, base: deckY(def, hz) - 0.1 });
    O.push({ kind: "rect", x: 0, z: hz, hx: B * 0.42, hz: hlen / 2, top: deckY(def, hz) + 0.25, tag: "heli" });
    const front = hz + hlen / 2 + 0.015 * L;
    const alen = clamp(cursor - gap - front, L * 0.05, L * 0.10);
    const az = front + alen / 2;
    if (az + alen / 2 <= cursor - gap + 0.5) { house("hangar", az, alen, B * 0.33, deckH * 1.1); out.aftHouse = { z: az, len: alen, hw: B * 0.33, top: deckY(def, az) + deckH * 1.1 }; }
  } else if (modern) {                                 // an aft gun owns the stern: just a short hangar behind the funnel
    const alen = L * 0.09, az = cursor - gap - alen / 2;
    if (az - alen / 2 > -L * 0.30) { house("hangar", az, alen, B * 0.30, deckH * 1.0); out.aftHouse = { z: az, len: alen, hw: B * 0.30, top: deckY(def, az) + deckH * 1.0 }; }
  } else if (cls === "ca") {
    const alen = L * 0.08, az = cursor - gap - alen / 2;
    if (az - alen / 2 > -L * 0.40) { house("aft", az, alen, B * 0.22, deckH * 0.8); out.aftHouse = { z: az, len: alen, hw: B * 0.22, top: deckY(def, az) + deckH * 0.8 }; }
  }
  // secondary mast (a thin pole) on the aft deckhouse, or near the aft funnel
  const am = out.aftHouse ? { z: out.aftHouse.z, x: 0, base: out.aftHouse.top, h: Math.max(6, L * 0.07) } : { z: (out.funnels.length ? out.funnels[out.funnels.length - 1].z : -0.1 * L) - (out.funnels.length ? out.funnels[out.funnels.length - 1].r * 1.3 : 0) - 0.6, x: 0, base: deckY(def, -0.2 * L) - 0.2, h: Math.max(6, L * 0.075), pole: true };
  out.mast2 = am;
  if (am.pole) O.push({ kind: "rect", x: 0, z: am.z, hx: 0.45, hz: 0.45, top: am.base + am.h });
  // boats on davits beside the funnels (older, wide-enough ships)
  if (!modern && B >= 9 && out.funnels.length) {
    const fz = out.funnels[Math.floor(out.funnels.length / 2)].z, bx = hullHW(def, fz) - 1.05;
    for (const sx of [-1, 1]) { S.push({ t: "boat", x: sx * bx, z: fz, base: deckY(def, fz) - 0.1 }); O.push({ kind: "rect", x: sx * bx, z: fz, hx: 0.85, hz: 2.6, top: deckY(def, fz) + 1.4 }); }
  }
  if (def.weapons.sam.length || def.weapons.asm.length > 0 && modern) {      // vertical launch cell block just in front of the bridge
    const vlen = Math.max(3.4, L * 0.07), vz = bz + bl / 2 + 0.03 * L + vlen / 2;
    if (def.weapons.sam.length) { S.push({ t: "vls", x: 0, z: vz, len: vlen, hw: Math.max(1.6, B * 0.17), base: deckY(def, vz) - 0.1, kinds: samLaunchers(def) }); O.push({ kind: "rect", x: 0, z: vz, hx: Math.max(1.6, B * 0.17), hz: vlen / 2, top: deckY(def, vz) + 0.3 }); out.vls = { z: vz }; }
  }
  return out;
}

// ---------------------------------------------------------------- weapon placement -------------------------------------------------------------
export function layoutMounts(def) {
  const L = def.length, B = def.beam, cls = def.cls;
  const plan = structurePlan(def);
  const placed = [], roofPlaced = [];                                 // every weapon footprint already on the deck / on the deckhouse roof
  const res = { main: [], sec: [], aa: [], torp: [], asm: [], sam: [], plan, overflow: 0 };
  const fits = (s) => {
    const ez = extZ(s), ex = extX(s);
    if (Math.abs(s.z) + ez > L * 0.5 - 0.5) return false;
    let hw = 1e9; for (const f of [-1, -0.5, 0, 0.5, 1]) hw = Math.min(hw, hullHW(def, s.z + f * ez));
    if (Math.abs(s.x) + ex > hw - 0.12) return false;
    for (const o of plan.O) if (overlap(s, o, 0.12)) return false;
    for (const p of placed) if (overlap(s, p, 0.18)) return false;
    return true;
  };
  // find the free spot closest to the wanted one (a small z shift first, then a different lateral position); shrink the footprint as the last resort
  function place(shape, wantX, wantZ, range) {
    const step = Math.max(0.5, Math.min(extZ(shape), extX(shape)) * 0.30);
    for (const sc of [1, 0.88, 0.76, 0.64]) {
      const s = { ...shape }; if (s.kind === "circle") s.r = shape.r * sc; else { s.hx = shape.hx * sc; s.hz = shape.hz * sc; }
      for (let k = 0; k * step <= range; k++) for (const sg of (k ? [1, -1] : [1])) {
        const z = wantZ + sg * k * step; s.z = z;
        const cand = [];
        if (wantX === 0) cand.push(0);
        else {
          const sgn = Math.sign(wantX);
          for (const f of [1, 0.88, 1.12, 0.76, 1.24, 0.64, 1.4, 0.5]) cand.push(wantX * f);
          let hw = 1e9; for (const f of [-1, 0, 1]) hw = Math.min(hw, hullHW(def, z + f * extZ(s)));
          cand.push(sgn * (hw - extX(s) - 0.2));
        }
        for (const x of cand) { s.x = x; if (fits(s)) { placed.push({ ...s }); return { x: s.x, z: s.z, scale: sc }; } }
      }
    }
    if (shape.kind === "circle" && shape.r <= 1.5 && plan.bridge) {       // the roof of the deckhouse
      const cb = plan.bridge, rr = shape.r * 0.8, top = cb.top, rp = roofPlaced;
      for (let k = 0; k < 40; k++) {
        const ang = k * 2.4, rad = k === 0 ? 0 : Math.min(cb.hw - rr - 0.1, 0.35 + k * 0.12), x = Math.cos(ang) * rad, z = cb.z + Math.sin(ang) * Math.min(cb.len / 2 - rr - 0.1, rad * 1.3);
        if (Math.abs(x) + rr > cb.hw - 0.1 || Math.abs(z - cb.z) + rr > cb.len / 2 - 0.1) continue;
        if (rp.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + rr + 0.15)) continue;
        if (plan.mast && Math.hypot(plan.mast.x - x, plan.mast.z - z) < rr + 0.4) continue;
        rp.push({ x, z, r: rr }); return { x, z, scale: 0.8, roof: top };
      }
    }
    placed.push({ ...shape, x: wantX, z: wantZ }); res.overflow++;     // nothing fits: keep the wish (reported by the validator)
    return { x: wantX, z: wantZ, scale: 0.64, overflow: true };
  }

  const G = def.weapons.guns, sorted = G.slice().sort((a, b) => b.cal - a.cal);
  const bridgeFront = plan.bridge ? plan.bridge.z + plan.bridge.len / 2 : 0.2 * L;
  const lastBack = Math.min(...plan.O.filter((o) => o.kind === "rect" && Math.abs(o.x) < 1 && !o.tag).map((o) => o.z - o.hz), 0.0);
  // --- gun groups
  sorted.forEach((g, gi) => {
    const isMain = gi === 0, list = isMain ? res.main : res.sec, n = g.mounts, d = mountDims(g.cal, g.barrels);
    const mk = (wx, wz, center, half, ped, range) => {
      const p = place({ kind: "circle", r: d.r }, wx, wz, range);
      const base = p.roof ?? deckY(def, p.z);
      return { x: p.x, z: p.z, base, y: base + ped * (p.scale ?? 1), center, half0: half, half, gi: g.i, r: d.r * p.scale, scale: p.scale, overflow: !!p.overflow };
    };
    if (isMain) {
      const nf = n === 1 ? 1 : n === 2 ? 1 : n === 3 ? 2 : n === 4 ? 2 : n === 5 ? 2 : n === 6 ? 3 : Math.ceil(n / 2), na = n - nf;
      const sup = g.cal > 100 ? 1.55 : 1.05, ped0 = g.cal >= 100 ? 0.55 : 0.35;
      if (n >= 8) {                                                    // broadside cruisers: re-spread along the sides
        const zs = []; const k = Math.ceil(n / 2); for (let i = 0; i < k; i++) zs.push(k === 1 ? 0 : 0.30 * L - 0.60 * L * i / (k - 1));
        for (let i = 0; i < n; i++) { const side = i % 2 === 0 ? 1 : -1; list.push(mk(side * (B * 0.5 - d.r - 0.4), zs[Math.floor(i / 2)], side * Math.PI / 2, 1.9, ped0, 0.3 * L)); }
      } else {
        const fz0 = 0.5 * L - d.r - 2.2, fz1 = Math.max(bridgeFront + d.r + 1.0, 0.18 * L);
        for (let i = 0; i < nf; i++) { const z = nf === 1 ? (fz0 + fz1) / 2 + 0.05 * L : fz0 - (fz0 - fz1) * i / Math.max(1, nf - 1); list.push(mk(0, Math.min(fz0, z), 0, 2.55, ped0 + i * sup, 0.2 * L)); }
        const aStart = Math.min(lastBack - 1.2 - d.r, -0.18 * L), aEnd = -0.5 * L + d.r + 1.8;
        for (let i = 0; i < na; i++) { const z = na === 1 ? (aStart + aEnd) / 2 : aStart - (aStart - aEnd) * i / (na - 1); list.push(mk(0, z, Math.PI, 2.55, ped0 + (na - 1 - i) * sup, 0.2 * L)); }
      }
    } else {
      const zs = []; const k = Math.max(1, Math.ceil(n / 2)); for (let i = 0; i < k; i++) zs.push(k === 1 ? 0 : 0.22 * L - 0.44 * L * i / (k - 1));
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? 1 : -1, single = n === 1;
        list.push(mk(single ? 0 : side * (B * 0.5 - d.r - 0.5), single ? (g.cal >= 76 ? 0.16 * L : -0.1 * L) : zs[Math.floor(i / 2)], single ? 0 : side * Math.PI / 2, single ? 2.7 : 1.9, g.cal >= 100 ? 0.45 : 0.3, 0.3 * L));
      }
    }
  });
  // --- torpedo mounts: fixed racks on a boat, trainable (rotating) mounts on a ship
  const T = def.weapons.torp;
  if (T) {
    const td = torpDims(T, cls);
    for (let i = 0; i < T.mounts; i++) {
      const side = T.mounts === 1 ? 0 : (i % 2 === 0 ? 1 : -1);
      if (cls === "pt") {
        const shape = { kind: "rect", hx: td.width / 2, hz: td.tl / 2 };
        const cb = plan.bridge, j = Math.floor(i / 2);
        const wantX = side === 0 ? 0 : side * (cb.hw + 0.15 + td.width / 2), wantZ = T.mounts <= 2 ? cb.z - 0.4 * td.tl * i : cb.z + 0.3 - j * (td.tl + 0.5);
        const p = place(shape, wantX, wantZ, 0.3 * L);
        const base = deckY(def, p.z);
        res.torp.push({ x: p.x, z: p.z, base, y: base + 0.35, center: 0, half: Math.PI / 2 * 0.98, side: side || 1, aim: side === 0 ? 0 : side * TORP_TRAIN.fixedOut, fixed: true, hx: shape.hx * p.scale, hz: shape.hz * p.scale, scale: p.scale });
      } else {
        const shape = { kind: "circle", r: td.tl * 0.5 };
        const zWant = (-0.10 - 0.06 * Math.floor(i / 2)) * L;
        const p = place(shape, side === 0 ? 0 : side * B * 0.18, zWant, 0.35 * L);
        const base = deckY(def, p.z);
        res.torp.push({ x: p.x, z: p.z, base, y: base + 0.45, center: 0, half: Math.PI / 2 * 0.98, side: side || 1, fixed: false, r: shape.r * p.scale, scale: p.scale });
      }
    }
  }
  // --- anti-ship missile pods (launch boats put them on the centre line / both sides)
  const nA = def.weapons.asm.reduce((s, a) => s + a.count, 0);
  if (nA > 0) {
    const pods = Math.min(4, Math.max(1, Math.ceil(nA / 4)));
    const plen = Math.max(3.6, L * 0.045), pwid = Math.max(1.4, B * 0.12);
    for (let i = 0; i < pods; i++) {
      const side = (i % 2) ? 1 : -1, wantX = side * B * 0.22, wantZ = (cls === "pt" ? -0.12 : -0.05) * L - Math.floor(i / 2) * (plen + 1.0);
      const p = place({ kind: "rect", hx: pwid * 0.6, hz: plen * 0.5 + 0.2 }, wantX, wantZ, 0.4 * L);
      const base = deckY(def, p.z);
      res.asm.push({ x: p.x, z: p.z, base, y: base + 0.6, side, pw: pwid * p.scale, pl: plen * p.scale, scale: p.scale });
    }
  }
  // --- anti-aircraft mounts: everywhere there is room, wide arcs
  for (const a of def.weapons.aa) {
    const d = mountDims(a.cal, a.barrels);
    const zs = []; const k = Math.max(1, Math.ceil(a.mounts / 2)); for (let i = 0; i < k; i++) zs.push(k === 1 ? -0.03 * L : 0.26 * L - 0.56 * L * i / (k - 1));
    for (let i = 0; i < a.mounts; i++) {
      const side = a.mounts === 1 ? 0 : (i % 2 === 0 ? 1 : -1);
      const p = place({ kind: "circle", r: d.r }, side * (B * 0.5 - d.r - 0.5), zs[Math.floor(i / 2)] ?? 0, 0.38 * L);
      const base = p.roof ?? deckY(def, p.z);
      res.aa.push({ x: p.x, z: p.z, base, y: base + 0.3, center: p.x === 0 ? Math.PI : Math.sign(p.x) * Math.PI / 2, half: p.x === 0 ? Math.PI : 2.3, half0: p.x === 0 ? Math.PI : 2.3, ai: a.i, r: d.r * p.scale, scale: p.scale, overflow: !!p.overflow });
    }
  }
  // --- fire arcs: cut every arc where the barrels would sweep through the superstructure / another turret at the same height
  const all = [...res.main, ...res.sec, ...res.aa];
  const calOf = (m) => (m.gi !== undefined ? def.weapons.guns[m.gi].cal : def.weapons.aa[m.ai].cal);
  for (const m of all) {
    const d = mountDims(calOf(m)), len = d.bArc * (m.scale ?? 1) + 0.2;
    const blocked = (th) => {
      const dx = Math.sin(th), dz = Math.cos(th);
      for (const f of [0.35, 0.7, 1.0]) {
        const px = m.x + dx * len * f, pz = m.z + dz * len * f, pt = { kind: "circle", x: px, z: pz, r: 0.12 };
        for (const o of plan.O) if (o.top > m.y - 0.15 && overlap(pt, o, 0.1)) return true;
        for (const q of all) if (q !== m && q.y >= m.y - 0.25 && !(q.y > m.y + 0.6) && overlap(pt, { kind: "circle", x: q.x, z: q.z, r: (q.r ?? 1) * 0.9 }, 0.05)) return true;
      }
      return false;
    };
    const scan = (sg) => { let a = 0; const stepA = 0.05; while (a < m.half0) { if (blocked(m.center + sg * (a + stepA))) break; a += stepA; } return Math.min(a, m.half0); };
    const aL = scan(1), aR = scan(-1);
    const minArc = 0.55;
    const lo = Math.max(minArc, aR), hi = Math.max(minArc, aL);          // lo = how far it can train to starboard (-), hi = to port (+)
    m.center += (hi - lo) / 2; m.half = (hi + lo) / 2;
  }
  return res;
}
