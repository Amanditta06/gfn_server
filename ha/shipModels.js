// =========================================================================
// ha/shipModels.js — HEAVY AIR procedural ship builder (client only, same blocky "simcade" look as the aircraft models)
// The hull is LOFTED from stations (sheer line, flared bow, rounded bilge, transom stern, bulwark); every other part is placed from the DECK PLAN in
// shipLayout.js — the same data the server's fire control uses — so nothing floats, nothing is inside anything else and every gun, torpedo tube and
// missile pod stands exactly where the physics thinks it stands.
// Local frame: +z = bow, +x = PORT (same as the server), y up, y = 0 at the waterline.
// =========================================================================
import * as THREE from "three";
import { hullHW, deckY, mountDims, torpDims } from "./shipLayout.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ paint ---------------------------------------------------------------
const NATION_PAINT = {
  usa:     { hull: 0x7f8c96, upper: 0x8f9ba4, dark: 0x4f5a63, deck: 0x6a6e70, accent: 0xb9c3ca },
  germany: { hull: 0x6e7884, upper: 0x7d8792, dark: 0x464f5a, deck: 0x5f6468, accent: 0xa9b3bd },
  ussr:    { hull: 0x77828a, upper: 0x8a949b, dark: 0x4c565c, deck: 0x666b6c, accent: 0xb5c0c6 },
  britain: { hull: 0x7b878f, upper: 0x8c979e, dark: 0x4d5760, deck: 0x686d70, accent: 0xb8c2c9 },
  japan:   { hull: 0x767f84, upper: 0x869094, dark: 0x4b5357, deck: 0x6b6a62, accent: 0xb0b8bb },
  china:   { hull: 0x85909a, upper: 0x95a0a8, dark: 0x535d66, deck: 0x6c7173, accent: 0xc2ccd2 }
};
const BOOT = 0x5a2b25;
const matCache = new Map();
function mat(color, rough = 0.86, metal = 0.12, double = false) {
  const k = color + "_" + rough + "_" + double;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true, side: double ? THREE.DoubleSide : THREE.FrontSide }); matCache.set(k, m); }
  return m;
}
// painted-plate texture for the hull sides (same procedural-canvas approach as the aircraft textures): panel seams, rivet rows, grime streaks, boot-top grime.
const hullTexCache = new Map();
function hullMaterial(paint) {
  let m = hullTexCache.get(paint.hull);
  if (m) return m;
  let tex = null;
  try {
    const W = 512, H = 128, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const hex = (c) => "#" + c.toString(16).padStart(6, "0");
    g.fillStyle = hex(paint.hull); g.fillRect(0, 0, W, H);
    let seed = 91; const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? "255,255,255" : "0,0,0"},${0.02 + R() * 0.035})`; g.fillRect(R() * W, R() * H, 8 + R() * 60, 4 + R() * 26); }      // paint mottling
    g.strokeStyle = "rgba(20,26,32,0.38)"; g.lineWidth = 1.1;
    for (let x = 0; x <= W; x += W / 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }                                                   // frames / vertical plate seams
    for (const y of [H * 0.34, H * 0.68]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }                                                  // strakes
    g.fillStyle = "rgba(25,30,36,0.30)";
    for (let y = 8; y < H; y += H / 3) for (let x = 3; x < W; x += 6) g.fillRect(x, y, 1.4, 1.4);                                                      // rivet rows
    for (let i = 0; i < 38; i++) { const x = R() * W, h = 10 + R() * 50, gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(40,28,20,0.34)"); gr.addColorStop(1, "rgba(40,28,20,0)"); g.fillStyle = gr; g.fillRect(x, 0, 2 + R() * 3, h); }   // rust / grime streaks from the deck edge
    const bt = g.createLinearGradient(0, H * 0.78, 0, H); bt.addColorStop(0, "rgba(10,14,18,0)"); bt.addColorStop(1, "rgba(10,14,18,0.55)"); g.fillStyle = bt; g.fillRect(0, H * 0.78, W, H * 0.22);   // waterline staining
    tex = new THREE.CanvasTexture(cv);
    if (THREE.RepeatWrapping !== undefined) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; }
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  } catch (e) { tex = null; }
  m = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : paint.hull, map: tex || null, roughness: 0.82, metalness: 0.14, flatShading: false, side: THREE.DoubleSide });
  hullTexCache.set(paint.hull, m);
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
function zCyl(r, len, material, seg = 8) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material); m.rotation.x = Math.PI / 2; return m; }

// ------------------------------------------------------------------ lofted hull ---------------------------------------------------------
function meshFrom(pos, idx, material, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  if (uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
function hullMeshes(def, paint) {
  const L = def.length, B = def.beam, DR = Math.max(1.0, def.draft), cls = def.cls;
  const N = cls === "pt" ? 16 : 26;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = -L / 2 + L * (0.5 - 0.5 * Math.cos(Math.PI * u)), zn = 2 * z / L;
    const wD = hullHW(def, z), yD = deckY(def, z);
    let half;
    if (cls === "pt") {
      const dK = 1 - 0.5 * Math.pow(Math.max(0, zn), 1.3) - 0.12 * Math.pow(Math.max(0, -zn), 2);
      half = [[wD, yD], [wD * 0.985, 0], [wD * 0.90, -DR * 0.52 * dK], [0, -DR * dK]];
    } else {
      const dK = 1 - 0.6 * Math.pow(Math.abs(zn), 2.6);
      const flare = (cls === "ca" ? 0.11 : 0.14) * Math.pow(Math.max(0, zn), 1.5) + 0.03 * Math.pow(Math.max(0, -zn), 2);
      const wW = wD * (1 - flare);
      half = [[wD, yD], [wW, 0], [wW * 0.95, -DR * dK * 0.42], [wW * 0.72, -DR * dK * 0.82], [0, -DR * dK]];
    }
    // raked stem and a slightly raked transom: the keel line sits further aft at the bow than the deck edge does
    const bowK = Math.pow(Math.max(0, (zn - 0.55) / 0.45), 1.3), sternK = Math.pow(Math.max(0, (-zn - 0.8) / 0.2), 1.2);
    const rk = (y) => -(yD - y) * (cls === "pt" ? 0.20 : 0.30) * bowK + (yD - y) * 0.08 * sternK;
    const left = half.map(([w, y]) => [w, y, z + rk(y)]);
    const right = half.slice(0, -1).reverse().map(([w, y]) => [-w, y, z + rk(y)]);
    rings.push(left.concat(right));
  }
  const M = rings[0].length, pos = [], uvs = [];
  for (let i = 0; i < rings.length; i++) for (let j = 0; j < M; j++) { const p = rings[i][j]; pos.push(p[0], p[1], p[2]); uvs.push(i / N * (L / 30), (j === 0 || j === M - 1) ? 0 : 1); }
  const up = [], lo = [], quad = (arr, a, b, c, d) => { arr.push(a, b, c, a, c, d); };
  for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) {
    const a = i * M + j, b = (i + 1) * M + j, c = (i + 1) * M + j + 1, d = i * M + j + 1;
    quad(j === 0 || j === M - 2 ? up : lo, a, b, c, d);
  }
  // transom (stern cap)
  const cIdx = pos.length / 3; { let cx = 0, cy = 0, cz = 0; for (const p of rings[0]) { cx += p[0]; cy += p[1]; cz += p[2]; } pos.push(cx / M, cy / M, cz / M); }
  for (let j = 0; j < M - 1; j++) up.push(cIdx, j, j + 1);
  up.push(cIdx, M - 1, 0);
  const hullUp = meshFrom(pos, up, hullMaterial(paint), uvs);
  const hullLo = meshFrom(pos, lo, mat(BOOT, 0.95, 0.05, true));
  // deck (with a little camber) and the bulwark rim
  const dp = [], di = [], rp = [], ri = [];
  const bul = cls === "pt" ? 0.22 : 0.5;
  for (let i = 0; i <= N; i++) {
    const z = rings[i][0][2], wD = rings[i][0][0], yD = rings[i][0][1];
    dp.push(wD, yD, z, 0, yD + 0.10, z, -wD, yD, z);
    const wi = Math.max(0, wD - 0.14);
    rp.push(wD, yD, z, wD, yD + bul, z, wi, yD + bul, z, wi, yD, z);                    // port rim: outer bottom, outer top, inner top, inner bottom
    rp.push(-wD, yD, z, -wD, yD + bul, z, -wi, yD + bul, z, -wi, yD, z);                // starboard rim
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3, b = (i + 1) * 3;
    quad(di, a, b, b + 1, a + 1); quad(di, a + 1, b + 1, b + 2, a + 2);
    for (const side of [0, 4]) for (let k = 0; k < 3; k++) {
      const p0 = i * 8 + side + k, p1 = i * 8 + side + k + 1, q0 = (i + 1) * 8 + side + k, q1 = (i + 1) * 8 + side + k + 1;
      quad(ri, p0, q0, q1, p1);
    }
  }
  const deck = meshFrom(dp, di, mat(paint.deck, 0.95, 0.05, true));
  const rim = meshFrom(rp, ri, mat(paint.accent, 0.85, 0.1, true));
  return [hullLo, hullUp, deck, rim];
}

// ------------------------------------------------------------------ main builder ---------------------------------------------------------
export function buildShipModel(def, opts = {}) {
  const L = def.length, B = def.beam, FB = def.freeboard;
  const cls = def.cls, modern = def.year >= 1960, ww1 = def.year < 1930;
  const paint = NATION_PAINT[def.nation] || NATION_PAINT.usa;
  const plan = def.layout.plan;
  const root = new THREE.Group();
  const body = new THREE.Group();                 // everything that heels / pitches with the waves
  root.add(body);
  const ud = { turrets: [], muzzles: [], recoil: [], elev: [], torps: [], funnels: [], radars: [], teamMats: [], length: L, beam: B, height: FB, bowZ: L * 0.5, sternZ: -L * 0.5, draft: Math.max(1, def.draft) };
  root.userData = ud;
  for (const m of hullMeshes(def, paint)) body.add(m);
  const teamMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  ud.teamMats.push(teamMat);
  // team colour stripe along each side of the deck (inside the bulwark)
  for (const sx of [-1, 1]) {
    const zc = -L * 0.04, hw = hullHW(def, zc) - 0.5;
    body.add(box(0.22, 0.05, L * (cls === "pt" ? 0.30 : 0.42), teamMat, sx * hw, deckY(def, zc) + 0.14, zc));
  }

  // ---- structures from the deck plan -------------------------------------------------------------------------------------------------------
  const sup = new THREE.Group(); body.add(sup);
  const upperMat = mat(paint.upper), darkMat = mat(paint.dark, 0.9), accentMat = mat(paint.accent, 0.7, 0.2);
  for (const s of plan.S) {
    if (s.t === "house") {
      const h = s.h + 0.25;
      sup.add(box(s.hw * 2, h, s.len, upperMat, 0, s.base + h / 2, s.z));
      sup.add(box(s.hw * 2.04, 0.18, s.len + 0.12, darkMat, 0, s.base + h + 0.05, s.z));                                // roof slab
      if (s.id === "cab" || s.id === "bridge") {
        const gh = Math.max(0.5, h * 0.17), gy = s.base + h * (s.id === "cab" ? 0.62 : 0.78);
        sup.add(box(s.hw * 1.8, gh, 0.1, MAT_GLASS(), 0, gy, s.z + s.len / 2 + 0.03));                                    // windscreen
        sup.add(box(0.1, gh, s.len * 0.7, MAT_GLASS(), s.hw + 0.03, gy, s.z), box(0.1, gh, s.len * 0.7, MAT_GLASS(), -s.hw - 0.03, gy, s.z));
      } else if (s.id === "hangar" || s.id === "aft") {
        sup.add(box(s.hw * 1.7, h * 0.34, 0.1, mat(paint.dark, 0.9), 0, s.base + h * 0.45, s.z + s.len / 2 + 0.03));       // hangar door
      }
      if (s.tier) {                                                    // bridge deck: a wider, lower top deck with a glass band and bridge wings
        const t = s.tier, ty = s.base + h - t.h2 * 0.2 + t.h2 / 2;
        sup.add(box(t.hw2 * 2, t.h2, t.len2, upperMat, 0, ty, s.z + t.dz2));
        sup.add(box(t.hw2 * 2.04, t.h2 * 0.36, t.len2 + 0.04, MAT_GLASS(), 0, ty + t.h2 * 0.05, s.z + t.dz2));
        sup.add(box(t.hw2 * 2.04, 0.2, t.len2 + 0.5, darkMat, 0, ty + t.h2 / 2 + 0.1, s.z + t.dz2));
        if (cls !== "pt") sup.add(box(Math.min(B * 0.98, t.hw2 * 2 * 1.5), 0.22, t.len2 * 0.32, upperMat, 0, ty - t.h2 * 0.1, s.z + t.dz2 + t.len2 * 0.30));
        if (s.upper) sup.add(box(s.hw * 1.1, h * 0.45, s.len * 0.55, upperMat, 0, s.base + h + t.h2 + h * 0.225 - 0.2, s.z - s.len * 0.05));
      } else if (s.id === "cab") {
        const ch = 0.9, zc = s.z - s.len * 0.04;
        sup.add(box(s.hw * 1.2, ch, s.len * 0.55, darkMat, 0, s.base + h + 0.14 + ch / 2, zc));
      }
    } else if (s.t === "funnel") {
      const g = new THREE.Group(); g.position.set(0, s.base, s.z);
      const ang = Math.atan2(s.lean, s.h), hh = s.h + 0.25;
      g.rotation.x = -ang;
      const f = cyl(s.r * 0.8, s.r, hh, mat(paint.dark, 0.85), 10); f.position.y = hh / 2; g.add(f);
      const rAt = (y) => s.r - (s.r * 0.2) * (y / hh);
      const cap = cyl(rAt(hh) * 1.02, rAt(hh - 0.5) * 1.02, 0.5, MAT_SMOKE_STACK(), 10); cap.position.y = hh - 0.25; g.add(cap);
      const band = cyl(rAt(hh * 0.72) + 0.04, rAt(hh * 0.72 - 0.4) + 0.04, 0.5, teamMat, 10); band.position.y = hh * 0.72; g.add(band);
      sup.add(g);
      ud.funnels.push(new THREE.Vector3(0, s.base + hh * Math.cos(ang) + 0.4, s.z - hh * Math.sin(ang)));
    } else if (s.t === "exhaust") {
      sup.add(box(0.68, 0.5, 1.1, MAT_SMOKE_STACK(), s.x, s.base + 0.25 + 0.1, s.z));
    } else if (s.t === "helideck") {
      sup.add(box(s.hw * 2, 0.3, s.len, darkMat, 0, s.base + 0.15 + 0.1, s.z));
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(s.hw, s.len / 2) * 0.62, Math.min(s.hw, s.len / 2) * 0.62, 0.04, 20), mat(0xe8edf0, 0.9)); ring.position.set(0, s.base + 0.34, s.z); sup.add(ring);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(s.hw, s.len / 2) * 0.54, Math.min(s.hw, s.len / 2) * 0.54, 0.05, 20), darkMat); inner.position.set(0, s.base + 0.345, s.z); sup.add(inner);
    } else if (s.t === "boat") {
      sup.add(box(1.5, 0.7, 4.8, mat(0xcfd6da, 0.8), s.x, s.base + 0.35 + 0.15, s.z), box(1.2, 0.5, 4.1, mat(0x4a5560, 0.9), s.x, s.base + 0.8, s.z));
    } else if (s.t === "vls") {
      const v = box(s.hw * 2, 0.3, s.len, mat(0x20262c, 0.7, 0.3), 0, s.base + 0.25, s.z); sup.add(v);
      const nx = Math.max(2, Math.floor(s.hw * 2 / 0.9)), nz = Math.max(2, Math.floor(s.len / 0.9));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) sup.add(box(0.6, 0.04, 0.6, mat(0x59636b), (a - (nx - 1) / 2) * 0.9, s.base + 0.42, s.z + (b - (nz - 1) / 2) * 0.9));
    }
  }
  // ---- masts + radar + pennant -----------------------------------------------------------------------------------------------------------
  const mk = (m, main) => {
    const mast = cyl(0.14, 0.2, m.h + 0.3, darkMat, 6); mast.position.set(m.x, m.base + m.h / 2 - 0.15, m.z); sup.add(mast);
    if (!main) return;
    sup.add(box(Math.max(2, B * 0.5), 0.14, 0.14, darkMat, m.x, m.base + m.h * 0.62, m.z));
    if (!modern && cls !== "pt") sup.add(box(1.0, 0.9, 1.0, darkMat, m.x, m.base + m.h * 0.45, m.z));                       // crow's nest
    const rw = Math.max(1.6, B * 0.34), rh = Math.max(0.5, B * 0.07);
    const radar = box(rw, rh, 0.25, mat(modern ? 0xcfd8dc : paint.dark, 0.6), m.x, m.base + m.h - 0.2, m.z);
    if (modern && cls !== "pt") sup.add(new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.9, B * 0.07), 10, 8), mat(0xdfe6ea, 0.5)).translateY(m.base + m.h * 0.78).translateZ(m.z - 0.2));
    sup.add(radar); ud.radars.push(radar);
    sup.add(box(0.08, 1.1, 1.5, teamMat, m.x, m.base + m.h + 0.65, m.z - 0.8));
  };
  if (plan.mast) mk(plan.mast, true);
  if (plan.mast2) mk(plan.mast2, false);

  // ---- gun mounts: barbette + turret + trunnioned barrels, exactly at the server's mount positions -------------------------------------------
  const mountsRoot = new THREE.Group(); body.add(mountsRoot);
  def.mounts.forEach((m, i) => {
    const d = mountDims(m.cal, m.barrels), s = m.scale ?? 1;
    const w = d.w * s, h = d.h * s, big = d.big, mid = d.mid;
    const rise = m.y - m.base + 0.3;
    // the drum under the turret (also the pedestal of a super-firing turret)
    const drumR = (big ? w * 0.56 : mid ? w * 0.52 : w * 0.34);
    const drum = cyl(drumR, drumR * 1.04, rise, mat(paint.upper, 0.9), 10); drum.position.set(m.x, m.base - 0.3 + rise / 2, m.z); mountsRoot.add(drum);
    const pv = new THREE.Group(); pv.position.set(m.x, m.y, m.z);
    let trY, trZ;
    if (big) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.50, w * 0.58, h, 8), mat(paint.upper, 0.85)); t.position.y = h / 2; pv.add(t);
      pv.add(box(w * 0.94, 0.22, w * 1.02, mat(paint.dark, 0.9), 0, h + 0.1, 0.04));
      pv.add(box(w * 0.62, h * 0.26, w * 0.22, mat(paint.dark, 0.9), 0, h * 0.86, -w * 0.46));                             // rangefinder hood
      trY = h * 0.52; trZ = w * 0.46;
    } else if (mid) {
      pv.add(box(w * 0.90, h * 0.95, w * 1.0, mat(paint.upper, 0.85), 0, h * 0.475, 0));
      pv.add(box(w * 0.72, 0.16, w * 0.8, mat(paint.dark, 0.9), 0, h * 0.95 + 0.08, -w * 0.04));
      trY = h * 0.58; trZ = w * 0.5;
    } else {                                                                                                          // light mount: a tub with a gun shield
      pv.add(box(w * 0.62, h * 0.30, w * 0.62, mat(paint.dark, 0.9), 0, h * 0.15, -w * 0.04));
      pv.add(box(w * 0.78, h * 0.78, 0.1, mat(paint.upper, 0.85), 0, h * 0.62, w * 0.28));
      trY = h * 0.62; trZ = w * 0.22;
    }
    const nb = m.barrels, bLen = d.bLen * s, bR = d.bR * Math.sqrt(s);
    const gap = clamp(w * 0.55 / Math.max(1, nb), bR * 2.4, 1.1);
    const trun = new THREE.Group(); trun.position.set(0, trY, trZ);
    const brl = new THREE.Group();
    for (let k = 0; k < nb; k++) {
      const b = zCyl(bR, bLen, MAT_GUN(), 7);
      b.position.set((k - (nb - 1) / 2) * gap * (nb > 3 ? 0.55 : 1), 0, bLen / 2);
      brl.add(b);
      if (big || mid) { const mz = zCyl(bR * 1.25, bLen * 0.07, MAT_GUN(), 7); mz.position.set(b.position.x, 0, bLen - bLen * 0.035); brl.add(mz); }
    }
    if (nb > 1 && (big || mid)) brl.add(box(gap * (nb - 1) + bR * 3.2, bR * 3.0, 0.4, mat(paint.dark, 0.8), 0, 0, 0.1));       // the cradle that holds the barrels
    trun.add(brl); pv.add(trun);
    const muz = new THREE.Object3D(); muz.position.set(0, 0, bLen + 0.2); brl.add(muz);
    pv.rotation.y = m.center;
    mountsRoot.add(pv);
    ud.turrets[i] = pv; ud.muzzles[i] = muz; ud.recoil[i] = brl; ud.elev[i] = trun;
  });

  // ---- torpedo tubes ---------------------------------------------------------------------------------------------------------------------------
  const T = def.weapons.torp;
  if (T) {
    const td = torpDims(T, cls);
    def.layout.torp.forEach((tm) => {
      const sc = tm.scale ?? 1;
      const g = new THREE.Group(); g.position.set(tm.x, tm.y, tm.z);
      const rot = new THREE.Group(); g.add(rot);
      if (tm.fixed) {                                                            // rack on a boat: a cradle on legs, tubes slightly outboard
        const legH = tm.y - tm.base + 0.2;
        for (const lz of [-0.32, 0.32]) rot.add(box(td.width * sc, legH, 0.3, mat(paint.dark, 0.9), 0, -legH / 2 + 0.05, lz * td.tl * sc));
        rot.add(box(td.width * sc, 0.16, td.tl * sc * 0.82, mat(paint.dark, 0.9), 0, 0.02, 0));
        g.rotation.y = tm.side * 0.10;
      } else {                                                                   // trainable mount on a ship: pedestal + swivel
        const ph = tm.y - tm.base + 0.3;
        const ped = cyl(td.width * 0.42 * sc, td.width * 0.5 * sc, ph, mat(paint.upper, 0.9), 8); ped.position.set(0, -ph / 2 + 0.3 + 0.05, 0); g.add(ped);
        rot.add(box(td.width * sc, 0.2, td.tl * sc * 0.8, mat(paint.dark, 0.9), 0, 0.08, 0));
      }
      let n = 0;
      for (let r = 0; r < td.rows; r++) for (let c = 0; c < td.cols && n < td.per; c++, n++) {
        const t = zCyl(td.tr * sc, td.tl * sc, MAT_TUBE(), 8);
        const x = (c - (td.cols - 1) / 2) * td.tr * 2.3 * sc + (td.cols === 1 && td.per > 1 ? 0 : 0);
        const y = 0.22 + td.tr * sc + (td.cols === 1 ? r * td.tr * 2.2 * sc : r * td.tr * 2.1 * sc);
        t.position.set(x, y, 0); rot.add(t);
        const cap = zCyl(td.tr * sc * 0.9, 0.18, mat(0x1d2429, 0.7, 0.4), 8); cap.position.set(x, y, td.tl * sc * 0.5 + 0.02); rot.add(cap);
      }
      body.add(g);
      ud.torps.push({ pivot: rot, fixed: !!tm.fixed, side: tm.side || 1, x: tm.x, z: tm.z });
    });
  }
  // ---- anti-ship missile pods (inclined launch containers on a cradle) ---------------------------------------------------------------------------
  for (const am of def.layout.asm) {
    const g = new THREE.Group(); g.position.set(am.x, am.base, am.z); g.rotation.y = am.side >= 0 ? 0.20 : -0.20;
    const pw = am.pw, pl = am.pl, tilt = 0.52;
    g.add(box(pw * 1.1, 0.5, pl * 0.9, darkMat, 0, 0.1, 0));
    const cy = 0.35 + 0.5 * pw * 0.5 * Math.cos(tilt) + 0.5 * pl * Math.sin(tilt) * 0.9;
    const pod = box(pw, 0.9 * Math.min(1.2, pw / 1.4), pl * 0.92, mat(paint.dark, 0.85), 0, cy + 0.2, 0); pod.rotation.x = -tilt; g.add(pod);
    const cap = box(pw * 0.8, 0.5, 0.25, mat(0x9a3b32, 0.7), 0, cy + 0.2 + Math.sin(tilt) * pl * 0.46, Math.cos(tilt) * pl * 0.46); cap.rotation.x = -tilt; g.add(cap);
    body.add(g);
  }
  return root;
}

// ------------------------------------------------------------------ wake: now fully handled by navalFx.js (persistent foam decals + spray); these stubs keep old call-sites alive --------
export function buildWake() { const g = new THREE.Group(); g.visible = false; return g; }
export function updateWake() { /* see navalFx.shipWake */ }
