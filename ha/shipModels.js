// =========================================================================
// ha/shipModels.js — HEAVY AIR procedural ship builder (client only, same blocky "simcade" look as the aircraft models)
// One generic builder driven by the ship definition (ships.js): hull from the real length / beam / draft, superstructure and funnels by class and era,
// and EVERY gun mount, torpedo tube and missile launcher placed exactly where the server's fire-control thinks it is (def.mounts / def.layout).
// Local frame: +z = bow, +x = PORT (same as the server), y up, y = 0 at the waterline.
// =========================================================================
import * as THREE from "three";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ paint ---------------------------------------------------------------
const NATION_PAINT = {
  usa:     { hull: 0x7f8c96, upper: 0x8f9ba4, dark: 0x4f5a63, deck: 0x6a6e70 },
  germany: { hull: 0x6e7884, upper: 0x7d8792, dark: 0x464f5a, deck: 0x5f6468 },
  ussr:    { hull: 0x77828a, upper: 0x8a949b, dark: 0x4c565c, deck: 0x666b6c },
  britain: { hull: 0x7b878f, upper: 0x8c979e, dark: 0x4d5760, deck: 0x686d70 },
  japan:   { hull: 0x767f84, upper: 0x869094, dark: 0x4b5357, deck: 0x6b6a62 },
  china:   { hull: 0x85909a, upper: 0x95a0a8, dark: 0x535d66, deck: 0x6c7173 }
};
const BOOT = 0x5a2b25;
const matCache = new Map();
function mat(color, rough = 0.86, metal = 0.12) {
  const k = color + "_" + rough;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true }); matCache.set(k, m); }
  return m;
}
const MAT_GUN = () => mat(0x2d343b, 0.6, 0.45);
const MAT_TUBE = () => mat(0x39424a, 0.65, 0.4);
const MAT_GLASS = () => mat(0x1b2733, 0.3, 0.2);
const MAT_SMOKE_STACK = () => mat(0x1d2024, 0.9, 0.05);

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}
function cyl(rTop, rBot, h, material, seg = 10) { return new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material); }
// a cylinder lying along +z (a gun barrel / a torpedo tube / a missile canister)
function zCyl(r, len, material, seg = 8) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material);
  m.rotation.x = Math.PI / 2;
  return m;
}

// ------------------------------------------------------------------ hull ----------------------------------------------------------------
// plan-view half-width profile, stern -> bow:  [z / L (-0.5..0.5), half beam / (B/2)]
const HULL_PLAN = {
  pt: [[-0.5, 0.80], [-0.46, 0.96], [-0.36, 1.0], [0.08, 1.0], [0.26, 0.84], [0.40, 0.48], [0.5, 0.0]],
  dd: [[-0.5, 0.74], [-0.45, 0.93], [-0.32, 1.0], [0.16, 1.0], [0.32, 0.88], [0.44, 0.52], [0.5, 0.0]],
  ca: [[-0.5, 0.70], [-0.44, 0.92], [-0.30, 1.0], [0.18, 1.0], [0.34, 0.88], [0.45, 0.52], [0.5, 0.0]]
};
function hullGeometry(L, B, depth, plan) {
  const sh = new THREE.Shape();
  const pts = [];
  for (const [z, w] of plan) pts.push([w * B * 0.5, z * L]);                 // one side (shape x = beam, shape y = length)
  for (let i = plan.length - 2; i >= 1; i--) pts.push([-plan[i][1] * B * 0.5, plan[i][0] * L]);
  pts.push([-plan[0][1] * B * 0.5, plan[0][0] * L]);
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, steps: 1 });
  g.rotateX(Math.PI / 2);                                                      // shape y -> world z (length), extrusion -> down
  return g;
}

// ------------------------------------------------------------------ main builder ---------------------------------------------------------
export function buildShipModel(def, opts = {}) {
  const L = def.length, B = def.beam, FB = def.freeboard, DR = Math.max(1.0, def.draft);
  const cls = def.cls, modern = def.year >= 1960, ww1 = def.year < 1930;
  const paint = NATION_PAINT[def.nation] || NATION_PAINT.usa;
  const root = new THREE.Group();
  const body = new THREE.Group();                 // everything that heels / pitches with the waves
  root.add(body);
  const ud = { turrets: [], muzzles: [], recoil: [], funnels: [], radars: [], teamMats: [], length: L, beam: B, height: FB, bowZ: L * 0.5, sternZ: -L * 0.5 };
  root.userData = ud;

  // ---- hull: boot topping below the waterline, painted side above
  const plan = HULL_PLAN[cls] || HULL_PLAN.dd;
  const lowerD = DR + 0.35, upperD = FB - 0.35;
  const hullLow = new THREE.Mesh(hullGeometry(L, B * 0.985, lowerD, plan), mat(BOOT, 0.95));
  hullLow.position.y = 0.35 - 0.0;                                             // spans y: [-DR, 0.35]
  hullLow.position.y = 0.35;
  body.add(hullLow);
  const hullUp = new THREE.Mesh(hullGeometry(L, B, upperD, plan), mat(paint.hull, 0.8));
  hullUp.position.y = FB;                                                      // spans y: [0.35, FB]
  body.add(hullUp);
  // deck
  const deck = new THREE.Mesh(hullGeometry(L * 0.992, B * 0.96, 0.18, plan), mat(paint.deck, 0.95));
  deck.position.y = FB + 0.18;
  body.add(deck);
  // forecastle / raised bow for the bigger hulls
  if (cls !== "pt") {
    const fk = box(B * 0.78, FB * 0.22, L * 0.20, mat(paint.hull), 0, FB + 0.18 + FB * 0.11, L * 0.31);
    body.add(fk);
  }
  // team colour stripes along the deck edge (tinted per match)
  const teamMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  ud.teamMats.push(teamMat);
  for (const sx of [-1, 1]) body.add(box(0.28, 0.32, L * (cls === "pt" ? 0.34 : 0.46), teamMat, sx * (B * 0.46), FB + 0.34, -L * 0.04));

  // ---- superstructure -----------------------------------------------------------------------------------------------------------------
  const sup = new THREE.Group(); body.add(sup);
  const decky = FB + 0.18;
  let mastTop = decky, mastZ = 0;
  if (cls === "pt") {
    const cab = box(B * 0.58, FB * 1.5 + 0.9, L * 0.20, mat(paint.upper), 0, decky + (FB * 1.5 + 0.9) / 2, L * 0.06);
    sup.add(cab);
    sup.add(box(B * 0.52, 0.5, 0.2, MAT_GLASS(), 0, decky + (FB * 1.5 + 0.9) * 0.62, L * 0.06 + L * 0.101));
    sup.add(box(B * 0.30, 0.9, L * 0.08, mat(paint.dark), 0, decky + (FB * 1.5 + 0.9) + 0.45, L * 0.05));
    mastTop = decky + FB * 1.5 + 2.6; mastZ = L * 0.04;
    for (const sx of [-1, 1]) sup.add(box(0.5, 0.5, 0.9, MAT_SMOKE_STACK(), sx * B * 0.36, decky + 0.4, -L * 0.40));    // exhaust stubs
  } else {
    const bh = FB * (cls === "ca" ? 2.1 : 1.7);
    const bw = B * (modern ? 0.62 : 0.50), bl = L * (modern ? 0.20 : cls === "ca" ? 0.13 : 0.11);
    const bz = modern ? L * 0.12 : L * (cls === "ca" ? 0.14 : 0.16);
    sup.add(box(bw, bh, bl, mat(paint.upper), 0, decky + bh / 2, bz));
    // bridge: wider top deck + glass band
    const topH = bh * 0.34;
    sup.add(box(bw * 1.08, topH, bl * 0.82, mat(paint.upper), 0, decky + bh + topH / 2, bz + bl * 0.06));
    sup.add(box(bw * 1.1, topH * 0.35, bl * 0.84, MAT_GLASS(), 0, decky + bh + topH * 0.5, bz + bl * 0.07));
    let top = decky + bh + topH;
    if (cls === "ca" && !modern) { sup.add(box(bw * 0.62, bh * 0.45, bl * 0.58, mat(paint.upper), 0, top + bh * 0.225, bz - bl * 0.05)); top += bh * 0.45; }
    if (modern) {
      // second deck house aft + hangar / helideck
      sup.add(box(B * 0.66, FB * 1.4, L * 0.17, mat(paint.upper), 0, decky + FB * 0.7, -L * 0.20));
      sup.add(box(B * 0.84, 0.25, L * 0.12, mat(paint.dark), 0, decky + 0.14, -L * 0.40));
      const dish = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1.0, B * 0.11), 10, 8), mat(0xdfe6ea, 0.5));
      dish.position.set(0, top + Math.max(1.0, B * 0.11) + 0.4, bz - bl * 0.1); sup.add(dish);
      top += Math.max(2.0, B * 0.22);
    }
    mastTop = top; mastZ = bz;
    // funnels
    const nF = modern ? (cls === "ca" ? 2 : 1) : (cls === "ca" ? (ww1 ? 3 : 2) : (ww1 ? 3 : def.year < 1945 ? 2 : 1));
    const fR = Math.max(0.9, B * (modern ? 0.14 : 0.115)), fH = FB * (cls === "ca" ? 2.1 : 1.7) * (modern ? 0.8 : 1.0);
    for (let i = 0; i < nF; i++) {
      const fz = nF === 1 ? -L * 0.06 : -L * 0.06 - (i - (nF - 1) / 2) * L * (nF === 3 ? 0.11 : 0.15);
      const f = cyl(fR * 0.82, fR, fH, mat(paint.dark, 0.85), 10);
      f.position.set(0, decky + fH / 2, fz); f.rotation.x = -0.10; sup.add(f);
      const cap = cyl(fR * 0.86, fR * 0.82, 0.45, MAT_SMOKE_STACK(), 10); cap.position.set(0, decky + fH + 0.1, fz - 0.08 * fH); sup.add(cap);
      const band = cyl(fR * 0.84, fR * 0.84, 0.5, teamMat, 10); band.position.set(0, decky + fH * 0.72, fz - 0.05 * fH * 0.72); band.rotation.x = -0.10; sup.add(band);
      ud.funnels.push(new THREE.Vector3(0, decky + fH + 0.4, fz - 0.08 * fH));
    }
  }
  // mast + yard + radar + team pennant
  const mastH = cls === "pt" ? 3.5 : Math.max(8, L * (modern ? 0.14 : 0.10));
  const mast = cyl(0.14, 0.2, mastH, mat(paint.dark), 6); mast.position.set(0, mastTop + mastH / 2 - 0.3, mastZ); sup.add(mast);
  sup.add(box(Math.max(2, B * 0.5), 0.14, 0.14, mat(paint.dark), 0, mastTop + mastH * 0.62, mastZ));
  const radar = box(Math.max(1.6, B * 0.34), Math.max(0.5, B * 0.07), 0.25, mat(modern ? 0xcfd8dc : paint.dark, 0.6), 0, mastTop + mastH - 0.2, mastZ);
  sup.add(radar); ud.radars.push(radar);
  const flag = box(0.08, 1.1, 1.5, teamMat, 0, mastTop + mastH + 0.65, mastZ - 0.8); sup.add(flag);
  if (!cls || cls !== "pt") { const aft = cyl(0.12, 0.17, mastH * 0.8, mat(paint.dark), 6); aft.position.set(0, decky + mastH * 0.4, -L * 0.30); sup.add(aft); }

  // ---- weapons: guns / AA at the exact server mount positions -----------------------------------------------------------------------------
  const mountsRoot = new THREE.Group(); body.add(mountsRoot);
  def.mounts.forEach((m, i) => {
    const pv = new THREE.Group();
    pv.position.set(m.x, m.y, m.z);
    const cal = m.cal;
    const big = cal >= 100;
    const w = clamp(cal * 0.034 + 0.7, 1.0, 8.5);                      // turret footprint (m)
    const h = clamp(cal * 0.011 + 0.55, 0.7, 2.6);
    const gunMat = MAT_GUN();
    if (big) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.52, w * 0.60, h, 8), mat(paint.upper, 0.85));
      t.position.y = -h * 0.5 + h * 0.62; pv.add(t);
      const roof = box(w * 0.9, 0.25, w * 1.05, mat(paint.dark, 0.9), 0, h * 0.62 + 0.06, 0.05); pv.add(roof);
    } else if (cal >= 57) {
      pv.add(box(w * 0.85, h * 0.9, w * 0.95, mat(paint.upper, 0.85), 0, h * 0.28, 0));
    } else {
      pv.add(box(w * 0.55, h * 0.45, w * 0.65, mat(paint.dark, 0.9), 0, 0.12, -0.05));        // light mount: a small tub with a shield
      pv.add(box(w * 0.7, h * 0.9, 0.12, mat(paint.upper, 0.85), 0, h * 0.55, w * 0.34));
    }
    const nb = m.barrels;
    const bLen = clamp(cal * (big ? 0.0125 : cal >= 57 ? 0.0160 : 0.022), 0.9, 15) * 1.15;
    const bR = clamp(cal * 0.00085 + 0.03, 0.05, 0.34);
    const gap = clamp(w * 0.55 / Math.max(1, nb), bR * 2.4, 1.1);
    const brl = new THREE.Group(); brl.position.set(0, big ? h * 0.52 : h * 0.62, w * 0.35);
    for (let k = 0; k < nb; k++) {
      const b = zCyl(bR, bLen, gunMat, 7);
      b.position.set((k - (nb - 1) / 2) * gap * (nb > 3 ? 0.55 : 1), 0, bLen / 2);
      brl.add(b);
    }
    pv.add(brl);
    const muz = new THREE.Object3D(); muz.position.set(0, 0, bLen + 0.2); brl.add(muz);
    pv.rotation.y = m.center;                                          // park the turret on its centre line
    mountsRoot.add(pv);
    ud.turrets[i] = pv; ud.muzzles[i] = muz; ud.recoil[i] = brl;
  });

  // ---- torpedo tubes ------------------------------------------------------------------------------------------------------------------
  const T = def.weapons.torp;
  if (T) {
    const tl = clamp(T.cal * 0.0125, 4.2, 8.0), tr = clamp(T.cal * 0.00055, 0.2, 0.34);
    for (const tm of def.layout.torp) {
      const g = new THREE.Group(); g.position.set(tm.x, tm.y, tm.z);
      const per = Math.max(1, T.perMount);
      const cols = per >= 4 ? 2 : 1, rows = Math.ceil(per / cols);
      g.add(box(cols * tr * 2.6 + 0.4, 0.3, tl * 0.5, mat(paint.dark), 0, -0.1, 0));
      let n = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols && n < per; c++, n++) {
        const t = zCyl(tr, tl, MAT_TUBE(), 8);
        t.position.set((c - (cols - 1) / 2) * tr * 2.3 + (cols === 1 && per > 1 ? (r - (rows - 1) / 2) * tr * 2.3 : 0), cls === "pt" ? 0.18 + (cols === 1 ? 0 : r * tr * 2.1) : 0.35 + r * tr * 2.1, 0);
        g.add(t);
      }
      if (cls === "pt") g.rotation.y = tm.side ? -tm.side * 0.12 : 0;           // PT tubes point slightly outboard
      body.add(g);
    }
  }
  // ---- anti-ship missile pods + SAM launchers ------------------------------------------------------------------------------------------
  for (const am of def.layout.asm) {
    const g = new THREE.Group(); g.position.set(am.x, am.y, am.z); g.rotation.y = am.x >= 0 ? 0.22 : -0.22;
    const pod = box(Math.max(1.4, B * 0.12), 1.0, Math.max(3.6, L * 0.045), mat(paint.dark), 0, 0.3, 0); pod.rotation.x = -0.52; g.add(pod);
    const cap = box(Math.max(1.0, B * 0.09), 0.5, 0.25, mat(0x9a3b32, 0.7), 0, 0.85, Math.max(1.8, L * 0.022)); cap.rotation.x = -0.52; g.add(cap);
    body.add(g);
  }
  if (def.hasSam) {
    const vl = box(Math.max(3, B * 0.34), 0.28, Math.max(3.2, L * 0.07), mat(0x20262c, 0.7, 0.3), 0, decky + 0.22, L * 0.30);
    for (let k = -1; k <= 1; k++) vl.add(box(0.5, 0.05, 0.5, mat(0x59636b), k * 0.9, 0.17, 0));
    body.add(vl);
  }
  // gun-less launch boats (Komar / Osa / Houbei ...): nothing more to add — the pods above are their main armament

  // keel line for shadows / hit tests / camera framing
  ud.draft = DR;
  return root;
}

// ------------------------------------------------------------------ wake / bow-wave (animated by the match renderer) --------------------------------
let wakeTex = null;
function getWakeTex() {
  if (wakeTex) return wakeTex;
  const c = document.createElement("canvas"); c.width = 64; c.height = 256;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, "rgba(255,255,255,0.80)"); grd.addColorStop(0.35, "rgba(235,248,255,0.42)"); grd.addColorStop(1, "rgba(220,240,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 64, 256);
  const side = g.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, "rgba(0,0,0,1)"); side.addColorStop(0.25, "rgba(0,0,0,0)"); side.addColorStop(0.75, "rgba(0,0,0,0)"); side.addColorStop(1, "rgba(0,0,0,1)");
  g.globalCompositeOperation = "destination-out"; g.fillStyle = side; g.fillRect(0, 0, 64, 256);
  wakeTex = new THREE.CanvasTexture(c);
  return wakeTex;
}
export function buildWake(def) {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ map: getWakeTex(), transparent: true, depthWrite: false, opacity: 0.0, side: THREE.DoubleSide });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.12;
  g.add(plane);
  const bow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m.clone());
  bow.rotation.x = -Math.PI / 2; bow.position.y = 0.14;
  g.add(bow);
  g.userData = { plane, bow, def };
  return g;
}
// speedFrac 0..1 of the top speed
export function updateWake(w, speedFrac, heel = 0) {
  const d = w.userData.def, L = d.length, B = d.beam;
  const a = clamp(speedFrac, 0, 1);
  const len = L * (0.35 + 2.1 * a), wid = B * (0.9 + 0.9 * a);
  w.userData.plane.scale.set(wid, len, 1);
  w.userData.plane.position.z = -L * 0.5 - len * 0.5 + L * 0.18;
  w.userData.plane.material.opacity = 0.65 * clamp(a * 1.5, 0, 1);
  w.userData.bow.scale.set(B * 1.5, L * 0.22 * (0.4 + a), 1);
  w.userData.bow.position.z = L * 0.5 - L * 0.06;
  w.userData.bow.material.opacity = 0.55 * clamp(a * 2.0, 0, 1);
}
