// =========================================================================
// ha/navalPort.js — HEAVY AIR Naval: the HARBOUR around the shipyard preview (client only, no downloads: every texture is painted on a canvas).
//   • sea with the same animated water shader as the aircraft maps (groundFx.patchWaterMaterial) + foam along the quay
//   • concrete quay with bollards, fenders, hazard stripe, crane rails, lamp posts, container stacks
//   • three container gantry cranes that really work (travel along their rails, trolley, hoist, a container carried from one stack to the other)
//   • forklifts and container trucks that drive past from time to time, seagulls, buoys, a ship sailing across the bay and two anchored ones
//   • a city behind the port (one block grid, ~1500 buildings merged into five draw calls), a container yard, sheds, tanks, a far shore with a skyline,
//     a breakwater with a lighthouse, a ring of hills, a painted sky dome with drifting clouds
// The ship sits at the world origin; the whole port group is shifted so that its quay edge is 9 m from the hull.
// API: const port = createPort(scene); port.setShip(def); port.update(dt, camera)
// =========================================================================
import * as THREE from "three";
import { patchWaterMaterial, FX_TIME } from "./groundFx.js";
import { SHIPS } from "./ships.js";
import { buildShipModel } from "./shipModels.js";
import { T } from "./navalPortTex.js";

const TAU = Math.PI * 2;
const GROUND_Y = 1.8;                                       // quay / land level above the sea
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// sRGB hex -> linear rgb (vertex colours are linear in three r160)
const lin = (c) => Math.pow(c, 2.2);
const rgb = (hex) => [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ------------------------------------------------------------------ geometry builder (merged, vertex coloured, world-scaled UVs) ------------------
class GB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.idx = []; this.nv = 0; this.defTile = 0; this.beamTile = 0; }
  get empty() { return this.nv === 0; }
  _face(pts, n, col, uvs) {
    const a = this.nv;
    for (let i = 0; i < 4; i++) { this.p.push(pts[i][0], pts[i][1], pts[i][2]); this.n.push(n[0], n[1], n[2]); this.uv.push(uvs[i][0], uvs[i][1]); this.c.push(col[0], col[1], col[2]); }
    this.nv += 4;
    const u = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], v = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
    const cx = u[1] * v[2] - u[2] * v[1], cy = u[2] * v[0] - u[0] * v[2], cz = u[0] * v[1] - u[1] * v[0];
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) this.idx.push(a, a + 1, a + 2, a, a + 2, a + 3); else this.idx.push(a, a + 2, a + 1, a, a + 3, a + 2);
  }
  /** axis aligned box. o.tw/o.th = world size of one texture tile (0 = the whole face once); o.local = uv start at the box corner instead of the world origin;
   *  o.ou/o.ov = uv offsets; o.top = colour of the top face; o.noTop / o.noBottom; o.only = "x" | "y" | "z" builds just those faces;
   *  o.fixText mirrors the u axis on the faces that would otherwise read backwards (so lettering is never mirrored) */
  box(cx, cy, cz, sx, sy, sz, col, o = {}) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const tw = o.tw !== undefined ? o.tw : this.defTile, th = o.th || tw, ou = o.ou || 0, ov = o.ov || 0, lo = !!o.local, fx_ = !!o.fixText;
    const Ux = (a) => (tw ? (a - (lo ? x0 : 0)) / tw + ou : a), Uz = (a) => (tw ? (a - (lo ? z0 : 0)) / tw + ou : a), Vy = (a) => (th ? (a - (lo ? y0 : 0)) / th + ov : a), Vz = (a) => (th ? (a - (lo ? z0 : 0)) / th + ov : a);
    const wx = !o.only || o.only === "x", wy = !o.only || o.only === "y", wz = !o.only || o.only === "z";
    const fx = (x, n) => { let ua = Uz(z0), ub = Uz(z1); if (fx_ && n > 0) [ua, ub] = [ub, ua]; this._face([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], [n, 0, 0], col, tw ? [[ua, Vy(y0)], [ub, Vy(y0)], [ub, Vy(y1)], [ua, Vy(y1)]] : [[0, 0], [1, 0], [1, 1], [0, 1]]); };
    const fz = (z, n) => { let ua = Ux(x0), ub = Ux(x1); if (fx_ && n < 0) [ua, ub] = [ub, ua]; this._face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, n], col, tw ? [[ua, Vy(y0)], [ub, Vy(y0)], [ub, Vy(y1)], [ua, Vy(y1)]] : [[0, 0], [1, 0], [1, 1], [0, 1]]); };
    if (wx) { fx(x1, 1); fx(x0, -1); }
    if (wz) { fz(z1, 1); fz(z0, -1); }
    if (wy && !o.noTop) this._face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], o.top || col, tw ? [[Ux(x0), Vz(z0)], [Ux(x1), Vz(z0)], [Ux(x1), Vz(z1)], [Ux(x0), Vz(z1)]] : [[0, 0], [1, 0], [1, 1], [0, 1]]);
    if (wy && !o.noBottom) this._face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], mul(col, 0.6), [[0, 0], [1, 0], [1, 1], [0, 1]]);
    return this;
  }
  /** flat horizontal quad facing up: tile = metres per texture repeat */
  plane(x0, x1, z0, z1, y, tile, col, ou = 0, ov = 0) {
    this._face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, 1, 0], col, [[x0 / tile + ou, z0 / tile + ov], [x1 / tile + ou, z0 / tile + ov], [x1 / tile + ou, z1 / tile + ov], [x0 / tile + ou, z1 / tile + ov]]);
    return this;
  }
  /** oriented box between two points (steel beams, ropes, braces); w across, h up */
  beam(a, b, w, h, col) {
    let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    let rx = 0, ry = 1, rz = 0; if (Math.abs(dy) > 0.95) { rx = 1; ry = 0; }
    let sx = dy * rz - dz * ry, sy = dz * rx - dx * rz, sz = dx * ry - dy * rx; const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx;
    const P = (end, si, ui) => { const o = end ? b : a; return [o[0] + sx * si * w / 2 + ux * ui * h / 2, o[1] + sy * si * w / 2 + uy * ui * h / 2, o[2] + sz * si * w / 2 + uz * ui * h / 2]; };
    const uvq = [[0, 0], [1, 0], [1, 1], [0, 1]], Lt = this.beamTile ? L / this.beamTile : 1, uvl = [[0, 0], [Lt, 0], [Lt, 1], [0, 1]];
    this._face([P(0, 1, 1), P(1, 1, 1), P(1, 1, -1), P(0, 1, -1)], [sx, sy, sz], col, uvl);
    this._face([P(0, -1, 1), P(1, -1, 1), P(1, -1, -1), P(0, -1, -1)], [-sx, -sy, -sz], col, uvl);
    this._face([P(0, 1, 1), P(1, 1, 1), P(1, -1, 1), P(0, -1, 1)], [ux, uy, uz], col, uvl);
    this._face([P(0, 1, -1), P(1, 1, -1), P(1, -1, -1), P(0, -1, -1)], [-ux, -uy, -uz], col, uvl);
    this._face([P(0, 1, 1), P(0, 1, -1), P(0, -1, -1), P(0, -1, 1)], [-dx, -dy, -dz], col, uvq);
    this._face([P(1, 1, 1), P(1, 1, -1), P(1, -1, -1), P(1, -1, 1)], [dx, dy, dz], col, uvq);
    return this;
  }
  /** vertical (tapered) cylinder with smooth sides; r1 = 0 makes a cone */
  cyl(cx, cy, cz, r0, r1, h, seg, col, o = {}) {
    const tw = o.tw !== undefined ? o.tw : this.defTile, th = o.th || tw;
    const base = this.nv;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU, cs = Math.cos(a), sn = Math.sin(a), u = tw ? (i / seg) * Math.max(1, Math.round((TAU * Math.max(r0, 0.1)) / tw)) : i / seg;
      this.p.push(cx + cs * r0, cy, cz + sn * r0, cx + cs * r1, cy + h, cz + sn * r1);
      this.n.push(cs, 0, sn, cs, 0, sn); this.uv.push(u, 0, u, th ? h / th : 1); this.c.push(col[0], col[1], col[2], col[0], col[1], col[2]); this.nv += 2;
    }
    for (let i = 0; i < seg; i++) { const a = base + i * 2; this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    if (!o.noTop && r1 > 0) {
      const c0 = this.nv; this.p.push(cx, cy + h, cz); this.n.push(0, 1, 0); this.uv.push(0.5, 0.5); this.c.push(col[0], col[1], col[2]); this.nv++;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU; this.p.push(cx + Math.cos(a) * r1, cy + h, cz + Math.sin(a) * r1); this.n.push(0, 1, 0); this.uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5); this.c.push(col[0], col[1], col[2]); this.nv++; }
      for (let i = 0; i < seg; i++) this.idx.push(c0, c0 + 2 + i, c0 + 1 + i);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.c), 3));
    g.setIndex(this.idx);
    return g;
  }
}
export { GB as _GB };

// ------------------------------------------------------------------ the port ------------------------------------------------------------------------------
export function createPort(scene) {
  const world = new THREE.Group();                  // fixed things (sea, far shore, hills, anchored ships ...)
  const env = new THREE.Group();                    // shifts with the hull: local x = 0 is the quay edge, +x = sea
  world.add(env); scene.add(world);
  const live = { cranes: [], vehicles: [], gulls: [], bob: [], buoys: [], spawnT: 4, truckT: 14, t: 0, ships: [], mooring: null, ptex: [] };
  const disp = [];
  const rand = mulberry32(2024);
  // textures are painted a few per frame (see update) so opening the shipyard never freezes; every material starts plain-coloured and gets its map when ready
  const jobs = [], tex = {};
  const later = (fn) => jobs.push(fn);
  const lam = (o) => new THREE.MeshLambertMaterial(o);
  const pm = (o, bs) => { const m = new THREE.MeshPhongMaterial(Object.assign({ specular: 0x1c1c1c, shininess: 12 }, o)); m._bs = bs === undefined ? 1 : bs; return m; };
  const setMap = (ms, t) => { if (!t) return; for (const m of Array.isArray(ms) ? ms : [ms]) { m.map = t; if (t.bumpTex) { m.bumpMap = t.bumpTex; m.bumpScale = m._bs === undefined ? 1 : m._bs; } m.needsUpdate = true; } };
  const mat = {
    vc: lam({ vertexColors: true }),
    conc: pm({ vertexColors: true }, 1.1),
    cityGround: pm({ color: 0xffffff }, 1),
    roof: pm({ vertexColors: true }, 1.2),
    metalRoof: pm({ vertexColors: true, specular: 0x555a5e, shininess: 36 }, 1.4),
    steel: pm({ vertexColors: true, specular: 0x3a3d40, shininess: 30 }, 0.8),
    hazard: pm({}, 1),
    lane: pm({}, 1.1),
    grass: pm({ vertexColors: true, specular: 0x050505, shininess: 4 }, 1),
    leaves: pm({ vertexColors: true, specular: 0x0a0a0a, shininess: 6 }, 1.2),
    tank: pm({ vertexColors: true, specular: 0x4c4f52, shininess: 26 }, 1),
    terrain: lam({ vertexColors: true, side: THREE.DoubleSide }),
    car: pm({ vertexColors: true, specular: 0x6a6e72, shininess: 70 })
  };
  const FAC_V = { glass: 2, office: 3, brick: 3, stucco: 3, industrial: 2 }, facMat = {};
  for (const [st, n] of Object.entries(FAC_V)) for (let v = 0; v < n; v++) facMat[st + v] = pm({ vertexColors: true, specular: st === "glass" ? 0x7a8a98 : 0x1a1a1a, shininess: st === "glass" ? 70 : 8 }, st === "brick" ? 1.6 : 1);
  const whiten = (m) => { if (m.color && m.color.setHex) m.color.setHex(0xffffff); else m.color = 0xffffff; };
  const mesh = (gb, m, name) => { if (!gb || gb.empty) return null; const g = gb.build(); const me = new THREE.Mesh(g, m); me.name = name || ""; disp.push(g); return me; };
  const add = (parent, gb, m, name) => { const me = mesh(gb, m, name); if (me) parent.add(me); return me; };

  // ---------------------------------------------------------------- sky + sea
  const sunDir = [120, 220, 90]; const sl = Math.hypot(...sunDir); const sunLat = Math.asin(sunDir[1] / sl), sunAz = (Math.atan2(sunDir[2], sunDir[0]) + TAU) % TAU;
  const skyGeo = (R) => {
    const gb = new GB(), SEG = 64, RNG = 20, lat0 = -12 * Math.PI / 180, lat1 = Math.PI / 2;
    const base = [];
    for (let j = 0; j <= RNG; j++) for (let i = 0; i <= SEG; i++) { const lat = lerp(lat0, lat1, j / RNG), az = (i / SEG) * TAU; base.push([Math.cos(lat) * Math.cos(az) * R, Math.sin(lat) * R, Math.cos(lat) * Math.sin(az) * R, i / SEG, j / RNG]); }
    gb.nv = base.length; for (const b of base) { gb.p.push(b[0], b[1], b[2]); gb.n.push(0, -1, 0); gb.uv.push(b[3], b[4]); gb.c.push(1, 1, 1); }
    for (let j = 0; j < RNG; j++) for (let i = 0; i < SEG; i++) { const a = j * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1; gb.idx.push(a, c, b, b, c, d); }
    return gb.build();
  };
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x7db4e0, side: THREE.DoubleSide, fog: false, depthWrite: false });
  const cloudMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, fog: false, depthWrite: false, opacity: 0.95, visible: false });
  later(() => { const t = T.sky(sunAz / TAU, (sunLat + 12 * Math.PI / 180) / (102 * Math.PI / 180)); if (t) { skyMat.map = t; whiten(skyMat); skyMat.needsUpdate = true; } });
  later(() => { const t = T.clouds(sunAz / TAU, 0.7); if (t) { cloudMat.map = t; cloudMat.visible = true; cloudMat.needsUpdate = true; } });
  const sky = new THREE.Mesh(skyGeo(6200), skyMat); sky.renderOrder = -30; sky.frustumCulled = false;
  const clouds = new THREE.Mesh(skyGeo(6000), cloudMat); clouds.renderOrder = -29; clouds.frustumCulled = false;
  scene.add(sky); scene.add(clouds);

  const seaGB = new GB(); seaGB.plane(-9000, 9000, -9000, 9000, 0, 100, [1, 1, 1]);
  const waterMat = new THREE.MeshPhongMaterial({ color: 0x17628f, specular: 0xbae6fd, shininess: 70, transparent: true, opacity: 0.93, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  try { patchWaterMaterial(waterMat); } catch (e) { /* plain Phong water */ }
  const sea = mesh(seaGB, waterMat, "sea"); if (sea) { sea.renderOrder = -10; world.add(sea); }
  const bedGB = new GB(); bedGB.plane(-9000, 9000, -9000, 9000, -42, 100, mul(rgb(0x0b3552), 1));
  add(world, bedGB, mat.vc, "seabed");

  // ---------------------------------------------------------------- texture queue (priority order)
  later(() => { tex.concrete = T.concrete(); setMap(mat.conc, tex.concrete); });
  later(() => { tex.lane = T.lane(); setMap(mat.lane, tex.lane); tex.hazard = T.hazard(); setMap(mat.hazard, tex.hazard); });
  later(() => { tex.steel = T.steel(); setMap([mat.steel], tex.steel); });
  later(() => { tex.foamT = T.foam(); });
  later(() => { tex.city = T.cityGround(); setMap(mat.cityGround, tex.city); });

  // ---------------------------------------------------------------- land: apron, edge, rails, road, stacks, lamps
  const colConc = [1, 1, 1];
  {
    const gb = new GB();
    gb.box(-31, (GROUND_Y - 42) / 2, 0, 62, GROUND_Y + 42, 4800, colConc, { tw: 10, th: 10 });
    add(env, gb, mat.conc, "apron");
    const city = new GB(); city.plane(-4500, -62, -4500, 4500, GROUND_Y - 0.02, 80, [1, 1, 1], 0, 0);
    const cm = mesh(city, mat.cityGround, "cityGround"); if (cm) env.add(cm);
    const far = new GB(); far.plane(2480, 4560, -4500, 4500, GROUND_Y - 0.02, 80, [1, 1, 1]);
    const fm = mesh(far, mat.cityGround, "farGround"); if (fm) world.add(fm);
    const hz = new GB(); hz.plane(-1.7, -1.0, -2400, 2400, GROUND_Y + 0.015, 1.3, [1, 1, 1], 0, 0);
    const hm = mesh(hz, mat.hazard, "hazard"); if (hm) env.add(hm);
    const ln = new GB(); ln._face([[-48, GROUND_Y + 0.02, -2400], [-34, GROUND_Y + 0.02, -2400], [-34, GROUND_Y + 0.02, 2400], [-48, GROUND_Y + 0.02, 2400]], [0, 1, 0], [1, 1, 1], [[0, 0], [1, 0], [1, 4800 / 12], [0, 4800 / 12]]);
    const lm = mesh(ln, mat.lane, "lane"); if (lm) env.add(lm);
  }
  {
    const gb = new GB(), steel = rgb(0x55595e), bed = rgb(0x6a6c6e), black = rgb(0x15171a), conc = rgb(0x8d8f90), lamp = rgb(0xfff2c8), pole = rgb(0x6d737a);
    gb.defTile = 2; gb.beamTile = 2;
    for (const rx of [-8, -26]) { gb.box(rx, GROUND_Y + 0.05, 0, 2.8, 0.1, 4800, bed, { noBottom: true }); gb.box(rx - 0.55, GROUND_Y + 0.2, 0, 0.3, 0.3, 4800, steel); gb.box(rx + 0.55, GROUND_Y + 0.2, 0, 0.3, 0.3, 4800, steel); }
    for (let z = -2400; z <= 2400; z += 24) {
      gb.cyl(-1.9, GROUND_Y, z, 0.6, 0.48, 0.95, 10, rgb(0x2a2f35)); gb.cyl(-1.9, GROUND_Y + 0.95, z, 0.78, 0.78, 0.18, 10, rgb(0x20252a));
      gb.box(0.28, -0.1, z + 12, 0.55, 2.1, 1.3, black); gb.box(0.28, -1.9, z + 12, 0.55, 1.1, 1.3, black);
    }
    for (let z = -2400; z <= 2400; z += 48) { gb.cyl(-44.8, GROUND_Y, z, 0.24, 0.16, 14, 8, pole); gb.beam([-44.8, GROUND_Y + 14, z], [-42.6, GROUND_Y + 14.4, z], 0.22, 0.22, pole); gb.box(-42.2, GROUND_Y + 14.2, z, 1.3, 0.22, 0.5, lamp); }
    gb.box(-47.2, GROUND_Y + 0.35, 0, 0.6, 0.7, 4800, conc, { noBottom: true }); gb.box(-34.8, GROUND_Y + 0.15, 0, 0.5, 0.3, 4800, conc, { noBottom: true });          // kerbs
    add(env, gb, mat.steel, "quayDetails");
  }
  // container stock: every colour is baked (paint, owner name, numbers, rust, door ends) so sides, door ends and roofs are separate meshes with their own texture
  const CONT_COLS = [0xb8322a, 0x1f5fa8, 0x2f7d4b, 0xd9822b, 0xd8d8d2, 0x5d6670, 0xe0c13a, 0x7a4a2e, 0x2a8a9a, 0x8f2f55];
  const CONT_NAMES = [["SEATRANS", "STRU"], ["OCEANIC", "OCNU"], ["MARLINE", "MRLU"], ["ATLANTIS", "ATLU"], ["PORTEX", "PTXU"], ["VELOCARGO", "VLCU"], ["NORTHSTAR", "NSTU"], ["SUNLINE", "SUNU"], ["KAIROS", "KRSU"], ["TIDEWAY", "TDWU"]];
  const cmat = CONT_COLS.map((hex) => ({ side: pm({ vertexColors: true, specular: 0x2a2a2a, shininess: 24 }, 1.6), end: pm({ vertexColors: true, specular: 0x2a2a2a, shininess: 24 }, 1.4), top: pm({ color: hex, specular: 0x303030, shininess: 20 }, 0.8) }));
  CONT_COLS.forEach((hex, i) => later(() => { const nm = CONT_NAMES[i]; setMap(cmat[i].side, T.containerSide(hex, i, nm[0], nm[1])); setMap(cmat[i].end, T.containerEnd(hex, i)); setMap(cmat[i].top, tex.steel); }));
  const contUnit = (() => { const gb = new GB(); gb.box(0, 0, 0, 2.4, 2.6, 12, [1, 1, 1]); return gb.build(); })();
  disp.push(contUnit);
  const contParts = (() => { const mk = (only, tw, th, noBottom) => { const gb = new GB(); gb.box(0, 0, 0, 2.4, 2.6, 12, [1, 1, 1], { only, tw, th, local: true, fixText: true, noBottom }); const g = gb.build(); disp.push(g); return g; }; return { side: mk("x", 12, 2.6), end: mk("z", 2.4, 2.6), top: mk("y", 3, 3, true) }; })();
  function makeContainer(ci) { const g = new THREE.Group(); g.add(new THREE.Mesh(contParts.side, cmat[ci].side)); g.add(new THREE.Mesh(contParts.end, cmat[ci].end)); g.add(new THREE.Mesh(contParts.top, cmat[ci].top)); return g; }
  {
    const SG = CONT_COLS.map(() => ({ side: new GB(), end: new GB(), top: new GB() }));
    const pick = () => Math.floor(rand() * CONT_COLS.length);
    const stack = (x, z, cols, len, rows, ci) => {
      const sx = cols * 2.5, sy = rows * 2.6, cy = GROUND_Y + sy / 2, j = 0.84 + rand() * 0.26, c = [j, j, j * (0.97 + rand() * 0.06)];
      SG[ci].side.box(x, cy, z, sx, sy, len, c, { only: "x", tw: 12, th: 2.6, local: true, fixText: true });
      SG[ci].end.box(x, cy, z, sx, sy, len, c, { only: "z", tw: 2.5, th: 2.6, local: true, fixText: true });
      SG[ci].top.box(x, cy, z, sx, sy, len, [j, j, j], { only: "y", noBottom: true, tw: 3, local: true });
    };
    for (let z = -1200; z <= 1200; z += 60) {                              // between the crane rails
      if (rand() < 0.35) continue;
      const len = 12 * (1 + Math.floor(rand() * 2)), rows = 1 + Math.floor(rand() * 3);
      stack(-13.8, z + rand() * 6, 1, len, rows, pick());
      if (rand() < 0.6) stack(-21.4, z + rand() * 6, 1, len, 1 + Math.floor(rand() * 3), pick());
    }
    for (let lane = 0; lane < 5; lane++) for (let z = -1400; z < 1400; z += 16) {          // the container yard behind the road
      if (rand() < 0.28) continue; const run = 1 + Math.floor(rand() * 3), x = -72 - lane * 17;
      for (let k = 0; k < run; k++) stack(x, z + k * 12.2, 3, 12, 1 + Math.floor(rand() * 5), pick());
      z += run * 12;
    }
    SG.forEach((g, i) => { add(env, g.side, cmat[i].side, "cstack_side" + i); add(env, g.end, cmat[i].end, "cstack_end" + i); add(env, g.top, cmat[i].top, "cstack_top" + i); });
  }
  // sheds, tanks, chimneys (port industry)
  {
    const gb = new GB(), roofC = rgb(0x9aa4ab), pipe = rgb(0xb8bcc0);
    for (const [z0, z1] of [[-1500, -1100], [-1060, -760]]) for (let x = -92; x > -150; x -= 1e9) { const len = z1 - z0; const h = 14; gb.box(x - 14, GROUND_Y + h / 2, (z0 + z1) / 2, 28, h, len, [1, 1, 1], { tw: 8, th: 7.2 }); }
    const sheds = mesh(gb, facMat.industrial0, "sheds"); if (sheds) env.add(sheds);
    const tk = new GB(), steelC = rgb(0x7b8086), pipeC = rgb(0xb7bbbf); tk.defTile = 8;
    for (let i = 0; i < 6; i++) {
      const z = 1050 + (i % 3) * 46, x = -90 - Math.floor(i / 3) * 46, r = 17 + (i % 2) * 3, hh = 20 + (i % 3) * 3, c = rgb(i % 2 ? 0xe8e6de : 0xc9cdd0);
      tk.cyl(x, GROUND_Y, z, r, r, hh, 28, c, { noTop: true }); tk.cyl(x, GROUND_Y + hh, z, r, r * 0.55, 3, 28, rgb(0xbfc3c6));
      tk.cyl(x, GROUND_Y + hh - 0.2, z, r + 0.9, r + 0.9, 0.2, 28, steelC, { noTop: true, tw: 0 }); tk.cyl(x, GROUND_Y + hh, z, r + 0.9, r + 0.9, 1.0, 28, steelC, { noTop: true, tw: 0 });         // roof walkway + rail
      tk.beam([x + r + 0.3, GROUND_Y, z + 1], [x + r + 0.3, GROUND_Y + hh, z + 1], 0.9, 0.25, steelC);                                                    // ladder
      tk.cyl(x + r + 1.6, GROUND_Y + 0.6, z - 6, 0.6, 0.6, 0.5, 10, pipeC, { tw: 0 });
      if (i % 3 !== 2) tk.beam([x, GROUND_Y + 1.4, z + r], [x, GROUND_Y + 1.4, z + 46 - r], 0.9, 0.9, pipeC);                                                // manifold pipe to the next tank
    }
    for (const z of [-1500, -1470]) { tk.cyl(-130, GROUND_Y, z, 5, 3.6, 70, 16, rgb(0xb7b9ba)); tk.cyl(-130, GROUND_Y + 28, z, 4.6, 4.1, 7, 16, rgb(0xc2312a)); tk.cyl(-130, GROUND_Y + 49, z, 4.1, 3.7, 7, 16, rgb(0xc2312a)); }
    add(env, tk, mat.tank, "tanks");
    later(() => { tex.tank = T.tank(); setMap(mat.tank, tex.tank); });
    const rf = new GB();
    for (const [z0, z1] of [[-1500, -1100], [-1060, -760]]) rf.box(-106, GROUND_Y + 15.2, (z0 + z1) / 2, 29.5, 2.2, z1 - z0 + 1.5, roofC, { tw: 6 });
    add(env, rf, mat.metalRoof, "shedRoofs");
    later(() => { tex.metalRoof = T.metalRoof(); setMap(mat.metalRoof, tex.metalRoof); });
  }

  // ---------------------------------------------------------------- the city (merged by facade style + palette; streets with parked cars and trees)
  FAC_KEYS_QUEUE();
  function FAC_KEYS_QUEUE() { for (const [st, n] of Object.entries(FAC_V)) for (let v = 0; v < n; v++) later(() => setMap(facMat[st + v], T.facade(st, v))); later(() => { tex.roofT = T.roof(); setMap(mat.roof, tex.roofT); }); later(() => { tex.grassT = T.grass(); setMap(mat.grass, tex.grassT); }); later(() => { tex.leavesT = T.leaves(); setMap(mat.leaves, tex.leavesT); }); later(() => { tex.terr = T.terrain(); setMap(mat.terrain, tex.terr); }); }
  function buildCity(sign, x0, xBlocks, zHalf, cx, cz, hMax, hMin, sparse, seed, streets) {
    const r = mulberry32(seed), styles = ["glass", "office", "brick", "stucco", "industrial"];
    const G = {}, bucket = (k) => G[k] || (G[k] = new GB());
    const roofs = new GB(), lawn = new GB(), crowns = new GB(), trunks = new GB(), P = 80;
    crowns.defTile = 6; lawn.defTile = 4;
    const crown = (tx, tz, th, rad) => { const lv = 0.7 + r() * 0.6, c = [lv, lv * (0.95 + r() * 0.1), lv * 0.9]; trunks.cyl(tx, GROUND_Y, tz, 0.3, 0.22, 2.2 + th * 0.12, 4, rgb(0x5a4330), { tw: 0, noTop: true }); crowns.cyl(tx, GROUND_Y + 1.6 + th * 0.1, tz, rad, rad * 0.25, th * 0.62, 7, c, { noTop: true }); crowns.cyl(tx, GROUND_Y + 1.6 + th * 0.5, tz, rad * 0.72, 0.1, th * 0.55, 7, c, { noTop: true }); };
    for (let i = 0; i < xBlocks; i++) for (let j = -zHalf; j < zHalf; j++) {
      const bx = x0 + sign * (i * P + P / 2), bz = j * P + P / 2;
      if (r() < sparse) continue;
      if (r() < 0.08) {                                                       // park: trees on a green lawn
        lawn.box(bx, GROUND_Y + 0.04, bz, 56, 0.08, 56, [1, 1, 1], { tw: 4 });
        for (let k = 0; k < 13; k++) { const tx = bx + (r() - 0.5) * 52, tz = bz + (r() - 0.5) * 52, th = 5 + r() * 5; crown(tx, tz, th * 1.3, 2.4 + r() * 1.4); }
        continue;
      }
      const d = Math.hypot((bx - cx) / 520, (bz - cz) / 760);
      const hb = hMin + (hMax - hMin) * Math.exp(-d * d * 1.25);
      const big = hb > 95 && r() < 0.75;
      const subs = big ? [[0, 0, 40 + r() * 8, 40 + r() * 8]] : [[-16, -16, 24 + r() * 6, 24 + r() * 6], [16, -16, 24 + r() * 6, 24 + r() * 6], [-16, 16, 24 + r() * 6, 24 + r() * 6], [16, 16, 24 + r() * 6, 24 + r() * 6]];
      for (const [ox, oz, w, dpt] of subs) {
        if (!big && r() < 0.1) continue;
        let h = Math.max(7.2, hb * (0.45 + r() * 0.75)); if (big) h = hb * (0.8 + r() * 0.35);
        const floors = Math.max(2, Math.round(h / 3.6)); h = floors * 3.6;
        const style = h > 70 ? (r() < 0.7 ? "glass" : "office") : h > 34 ? styles[Math.floor(r() * 3)] : (i < 3 && sign < 0 ? "industrial" : styles[1 + Math.floor(r() * 3)]);
        const variant = Math.floor(r() * FAC_V[style]);
        const col = mul([1, 1, 1], 0.85 + r() * 0.2), px = bx + ox, pz = bz + oz;
        bucket(style + variant).box(px, GROUND_Y + h / 2, pz, w, h, dpt, col, { tw: 8, th: 7.2, ou: r(), noTop: true, noBottom: true });
        roofs.box(px, GROUND_Y + h + 0.1, pz, w + 0.4, 0.2, dpt + 0.4, [0.8, 0.8, 0.8], { tw: 6, noBottom: true });
        if (h > 20 && r() < 0.7) roofs.box(px + (r() - 0.5) * w * 0.4, GROUND_Y + h + 1.1, pz + (r() - 0.5) * dpt * 0.4, 3 + r() * 5, 1.8, 3 + r() * 4, rgb(0x9aa0a5), { tw: 6 });
        if (h > 60) { roofs.box(px, GROUND_Y + h + 3.2, pz, w * 0.45, 6, dpt * 0.45, rgb(0x8d949a), { tw: 6 }); roofs.beam([px, GROUND_Y + h + 6, pz], [px, GROUND_Y + h + 20 + r() * 14, pz], 0.5, 0.5, rgb(0x9b9fa3)); }
      }
    }
    // street life: parked cars along the kerbs and a tree line on the sidewalks (nearest columns only)
    const cars = new GB();
    if (streets) {
      const NC = Math.min(xBlocks, streets), CARC = [0xc0c4c8, 0x2a2d31, 0xa8211f, 0x1f4f8f, 0xd9d9d4, 0x6c7378, 0x2d5a3a, 0xc9a24a, 0x111316, 0x7d1d1d];
      const car = (px, pz, alongX) => {
        const c = rgb(CARC[Math.floor(r() * CARC.length)]), L = 3.9 + r() * 1.0, Wd = 1.75, glass = [0.03, 0.045, 0.06], y = GROUND_Y;
        const sx = alongX ? L : Wd, sz = alongX ? Wd : L, cl = L * 0.52, cx_ = alongX ? cl : Wd * 0.88, cz_ = alongX ? Wd * 0.88 : cl;
        cars.box(px, y + 0.5, pz, sx, 0.8, sz, c, { noBottom: true });                                                       // body (dark sills hide the tyres)
        cars.box(px + (alongX ? -L * 0.05 : 0), y + 1.18, pz + (alongX ? 0 : -L * 0.05), cx_, 0.5, cz_, glass, { noBottom: true, noTop: true });   // glasshouse
        cars.box(px + (alongX ? -L * 0.05 : 0), y + 1.46, pz + (alongX ? 0 : -L * 0.05), cx_ * 0.98, 0.07, cz_ * 0.98, c, { noBottom: true });       // roof
      };
      for (let i = 0; i <= NC; i++) {
        const bxs = x0 + sign * i * P;
        for (let z = -zHalf * P + 10; z < zHalf * P - 10; z += 8) { const m = ((z % P) + P) % P; if (m < 10 || m > P - 10) continue; for (const side of [-1, 1]) if (r() < 0.2) car(bxs + side * 4.3, z + r() * 2, false); }
        for (let z = -zHalf * P + 8; z < zHalf * P - 8; z += 15) { const m = ((z % P) + P) % P; if (m < 9 || m > P - 9) continue; for (const side of [-1, 1]) if (r() < 0.45) { const tz = z + r() * 3, th = 6 + r() * 3; crown(bxs + side * 7.3, tz, th * 1.2, 2.0 + r() * 0.8); } }
      }
      for (let j = -zHalf; j <= zHalf; j++) {
        const bzs = j * P;
        for (let k = 10; k < NC * P - 10; k += 8) { const m = k % P; if (m < 10 || m > P - 10) continue; for (const side of [-1, 1]) if (r() < 0.2) car(x0 + sign * k, bzs + side * 4.3, true); }
        for (let k = 8; k < NC * P - 8; k += 15) { const m = k % P; if (m < 9 || m > P - 9) continue; for (const side of [-1, 1]) if (r() < 0.45) crown(x0 + sign * (k + r() * 3), bzs + side * 7.3, (6 + r() * 3) * 1.2, 2.0 + r() * 0.8); }
      }
    }
    const grp = new THREE.Group();
    for (const k of Object.keys(G)) { const m = mesh(G[k], facMat[k], "city_" + k); if (m) grp.add(m); }
    const rm = mesh(roofs, mat.roof, "city_roofs"); if (rm) grp.add(rm);
    const lm = mesh(lawn, mat.grass, "city_lawn"); if (lm) grp.add(lm);
    const cm = mesh(crowns, mat.leaves, "city_trees"); if (cm) grp.add(cm);
    const tm = mesh(trunks, mat.vc, "city_trunks"); if (tm) grp.add(tm);
    const cr = mesh(cars, mat.car, "city_cars"); if (cr) grp.add(cr);
    return grp;
  }
  env.add(buildCity(-1, -160, 13, 18, -640, 0, 175, 12, 0.04, 77, 6));
  world.add(buildCity(1, 2480, 6, 12, 2700, 0, 70, 9, 0.2, 99, 0));

  // ---------------------------------------------------------------- hills, breakwater, lighthouse
  {
    const gb = new GB(), SEG = 120, RINGS = 6, R0 = 3300, R1 = 6000;
    const hr = mulberry32(5), ph = []; for (let k = 0; k < 8; k++) ph.push([hr() * TAU, 0.5 + hr() * 3]);
    const H = (a, rr) => { let h = 0; for (const [p, f] of ph) h += Math.sin(a * Math.round(f * 3) + p) * (1 / (1 + f * 0.5)); return Math.max(0, 150 + h * 90) * sm((rr - R0) / 500) * (1 - 0.3 * sm((rr - 5200) / 800)); };
    const verts = [];
    for (let j = 0; j <= RINGS; j++) for (let i = 0; i <= SEG; i++) { const a = (i / SEG) * TAU, rr = lerp(R0, R1, j / RINGS), h = H(a, rr) * (0.35 + 0.65 * Math.sin(j / RINGS * Math.PI * 0.5 + 0.4)); const t = clamp(h / 380, 0, 1); verts.push([Math.cos(a) * rr, h - 4, Math.sin(a) * rr, mul(rgb(0x4e6b4a), 1 - t * 0.2), t]); }
    gb.nv = verts.length; for (const v of verts) { const c = lerp(1, 1.6, v[4]); gb.p.push(v[0], v[1], v[2]); gb.n.push(0, 1, 0); gb.uv.push(v[0] / 220, v[2] / 220); const k = 0.82 + v[4] * 0.5; gb.c.push(k * 0.98, k, k * 1.03); }
    for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEG; i++) { const a = j * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1; gb.idx.push(a, b, c, b, d, c); }
    // face the normals up: the flat normal is good enough for far hills
    const hills = mesh(gb, mat.terrain, "hills"); if (hills) world.add(hills);
    const mole = new GB(), rock = rgb(0x7b7d7e), white = rgb(0xf1f0ea), red = rgb(0xc4342b);
    mole.box(1300, 1.4, 250, 26, 5, 1700, [1, 1, 1], { tw: 10, th: 10 }); mole.box(1300, 4.2, 250, 14, 1, 1700, [0.9, 0.9, 0.9], { tw: 10 });
    const lh = new GB(); lh.defTile = 6; lh.cyl(1300, 3.5, 1085, 6.5, 4, 14, 18, white); lh.cyl(1300, 17.5, 1085, 4, 3.6, 6, 18, red); lh.cyl(1300, 23.5, 1085, 3.6, 3.2, 8, 18, white); lh.cyl(1300, 31.5, 1085, 3.2, 3.2, 1.2, 18, rgb(0x35393d)); lh.cyl(1300, 32.7, 1085, 2.0, 1.9, 3.2, 14, rgb(0xfff2b0)); lh.cyl(1300, 35.9, 1085, 2.6, 0.2, 2.6, 14, red);
    add(world, mole, mat.conc, "breakwater"); add(world, lh, mat.tank, "lighthouse");
  }

  // ---------------------------------------------------------------- cranes
  const craneMats = { dark: lam({ color: 0x2a2f35 }), glass: lam({ color: 0x6fb4d8 }), white: lam({ color: 0xeceef0 }), beacon: new THREE.MeshBasicMaterial({ color: 0xff3b2e }) };
  const ropeGeo = (() => { const gb = new GB(); gb.box(0, 0, 0, 0.07, 1, 0.07, rgb(0x15171a), { noTop: true, noBottom: true }); return gb.build(); })(); disp.push(ropeGeo);
  function makeCrane(hex, zHome, phaseSec) {
    const c = { group: new THREE.Group(), clock: 0, step: 0, from: 0, to: 1, carried: false, zHome };
    const H = 38, y0 = GROUND_Y, steel = rgb(hex), stl2 = mul(steel, 0.78), grey = rgb(0x8a9096), white = rgb(0xe9ecee), dark = rgb(0x25292e);
    const gb = new GB(), yb = y0 + H + 3.4, yt = y0 + H + 6.4; gb.defTile = 3; gb.beamTile = 3;
    for (const xs of [-8, -26]) {
      for (const zs of [-5.5, 5.5]) { gb.box(xs, y0 + H / 2, zs, 1.5, H, 1.5, steel); gb.box(xs, y0 + 1.1, zs, 2.0, 1.6, 2.6, dark); }
      gb.box(xs, y0 + H, 0, 2.4, 2.8, 13.4, steel); gb.box(xs, y0 + 1.6, 0, 1.2, 1.2, 12, stl2);
      gb.beam([xs, y0 + 4, -5.5], [xs, y0 + H - 4, 5.5], 0.5, 0.5, stl2); gb.beam([xs, y0 + 4, 5.5], [xs, y0 + H - 4, -5.5], 0.5, 0.5, stl2);
      for (let k = 1; k < 5; k++) gb.box(xs, y0 + k * (H / 5), 0, 0.5, 0.5, 11.5, stl2);
    }
    for (const zs of [-5.5, 5.5]) gb.box(-17, y0 + H, zs, 20, 2.6, 2.0, steel);
    for (const zz of [-1.7, 1.7]) {                                           // boom: two lattice girders from x=-34 to x=34
      gb.beam([-34, yb, zz], [34, yb, zz], 0.55, 0.55, steel); gb.beam([-34, yt, zz], [34, yt, zz], 0.55, 0.55, steel);
      for (let x = -34, k = 0; x < 34; x += 3.4, k++) { gb.beam([x, yb, zz], [x + 3.4, yt, zz], 0.3, 0.3, stl2); gb.beam([x + 3.4, yb, zz], [x + 3.4, yt, zz], 0.3, 0.3, stl2); }
    }
    for (let x = -34; x <= 34; x += 6.8) gb.beam([x, yt, -1.7], [x, yt, 1.7], 0.3, 0.3, stl2);
    gb.beam([-26, yt, 0], [-17, y0 + H + 17, 0], 0.7, 0.7, steel); gb.beam([-8, yt, 0], [-17, y0 + H + 17, 0], 0.7, 0.7, steel);       // A frame
    gb.beam([-17, y0 + H + 17, 0], [34, yt, 0], 0.28, 0.28, grey); gb.beam([-17, y0 + H + 17, 0], [-34, yt, 0], 0.28, 0.28, grey);        // stays
    gb.box(-29, y0 + H + 8, 0, 9, 4, 6, white); gb.box(-29, y0 + H + 10.3, 0, 9.4, 0.5, 6.4, grey);
    gb.box(-8, y0 + H - 2.2, 7.4, 1.4, 1.6, 1.4, white); gb.box(-26, y0 + H - 2.2, -7.4, 1.4, 1.6, 1.4, white);
    gb.box(-17, y0 + H + 1.2, 0, 20, 0.5, 3.8, grey);                         // walkway under the girders
    const body = mesh(gb, mat.steel, "craneBody"); c.group.add(body);
    for (const zz of [-1.7, 1.7]) { const b = new THREE.Mesh(contUnit, craneMats.beacon); b.scale.set(0.12, 0.12, 0.05); b.position.set(34.3, yt + 0.5, zz); c.group.add(b); }
    // trolley + hoist
    c.trolley = new THREE.Group(); c.trolley.position.y = y0 + H + 2.3; c.group.add(c.trolley);
    const tb = new GB(); tb.defTile = 3; tb.box(0, 0, 0, 4.2, 1.1, 3.4, grey); tb.box(0, -0.2, -2.2, 2.2, 1.7, 1.6, white); tb.box(0, -0.2, -2.9, 1.8, 0.9, 0.12, rgb(0x6fb4d8));
    c.trolley.add(mesh(tb, mat.steel, "trolley"));
    c.hoist = new THREE.Group(); c.trolley.add(c.hoist);
    const sp = new GB(); sp.defTile = 3; sp.box(0, 0, 0, 2.7, 0.45, 11.8, dark); for (const dz of [-5.4, 5.4]) for (const dx of [-1.1, 1.1]) sp.box(dx, -0.35, dz, 0.3, 0.3, 0.3, grey); sp.box(0, 0.5, 0, 0.5, 0.8, 0.7, grey);
    c.hoist.add(mesh(sp, mat.steel, "spreader"));
    c.ropes = []; for (const [dx, dz] of [[-1.1, -5], [1.1, -5], [-1.1, 5], [1.1, 5]]) { const rp = new THREE.Mesh(ropeGeo, craneMats.dark); rp.userData.dx = dx; rp.userData.dz = dz; c.trolley.add(rp); c.ropes.push(rp); }
    c.carry = makeContainer(Math.floor(rand() * CONT_COLS.length)); c.carry.position.y = -1.6; c.carry.visible = false; c.hoist.add(c.carry);
    // the two stacks the crane moves a container between (slot 0 landside between the rails, slot 1 on the apron)
    const colr = Math.floor(rand() * CONT_COLS.length);
    c.slots = [{ x: -17, z: zHome - 22 }, { x: -3.8, z: zHome + 22 }].map((p) => { const m = makeContainer(colr); m.position.set(p.x, GROUND_Y + 1.3, p.z); env.add(m); return Object.assign(p, { mesh: m }); });
    c.slots[1].mesh.visible = false;
    c.group.position.set(0, 0, c.slots[0].z); env.add(c.group);
    c.x = c.slots[0].x; c.hy = 0; c.clock = phaseSec;
    return c;
  }
  const STEPS = [2, 4, 1.5, 4, 14, 4, 1.5, 4, 5];
  function tickCrane(c, dt) {
    c.clock += dt;
    while (c.clock >= STEPS[c.step]) {
      c.clock -= STEPS[c.step]; c.step++;
      if (c.step >= STEPS.length) { c.step = 0; const f = c.from; c.from = c.to; c.to = f; }
      if (c.step === 2) { c.carried = true; c.slots[c.from].mesh.visible = false; }
      if (c.step === 6) { c.carried = false; c.slots[c.to].mesh.visible = true; }
    }
    const u = c.clock / STEPS[c.step], e = sm(u), F = c.slots[c.from], Tt = c.slots[c.to];
    let z = F.z, x = F.x, hy = 0;
    switch (c.step) {
      case 1: hy = e; break;
      case 2: hy = 1; break;
      case 3: hy = 1 - e; break;
      case 4: z = lerp(F.z, Tt.z, e); x = lerp(F.x, Tt.x, sm((u - 0.35) / 0.55)); break;
      case 5: z = Tt.z; x = Tt.x; hy = e; break;
      case 6: z = Tt.z; x = Tt.x; hy = 1; break;
      case 7: z = Tt.z; x = Tt.x; hy = 1 - e; break;
      case 8: z = Tt.z; x = Tt.x; break;
      default: break;
    }
    c.group.position.z = z; c.trolley.position.x = x;
    const yUp = GROUND_Y + 38 - 4, yLow = GROUND_Y + 2.9;                 // the carried container (1.6 m under the spreader) then rests on the ground
    const ty = c.trolley.position.y, sy = lerp(yUp, yLow, hy);
    c.hoist.position.y = sy - ty; c.carry.visible = c.carried;
    for (const rp of c.ropes) { const len = Math.max(0.2, ty - sy - 0.2); rp.scale.set(1, len, 1); rp.position.set(rp.userData.dx, -len / 2 - 0.4, rp.userData.dz); }
  }
  live.cranes.push(makeCrane(0xd2541f, -150, 3), makeCrane(0x2b6aa8, 10, 22), makeCrane(0x3f8a5a, 170, 11));

  // ---------------------------------------------------------------- vehicles
  const woodC = rgb(0x9b7a4a);
  const forkGeo = (() => {
    const gb = new GB(), y = rgb(0xf2b705), d = rgb(0x2a2e33), s = rgb(0x6c7279), blk = rgb(0x0e0f11); gb.defTile = 2;
    gb.box(0, 0.8, 0, 1.2, 0.8, 2.0, y); gb.box(0, 1.0, -1.15, 1.2, 1.1, 0.55, d); gb.box(0, 0.4, 0.85, 1.1, 0.5, 0.5, y);
    for (const x of [-0.55, 0.55]) { gb.box(x, 1.75, 0.35, 0.07, 1.3, 0.07, d); gb.box(x, 1.75, -0.75, 0.07, 1.3, 0.07, d); }
    gb.box(0, 2.42, -0.2, 1.25, 0.07, 1.25, d); gb.box(0, 1.25, -0.25, 0.7, 0.18, 0.7, rgb(0x20252a));
    for (const x of [-0.38, 0.38]) gb.box(x, 1.25, 1.2, 0.1, 2.5, 0.14, s);
    gb.box(0, 0.55, 1.28, 1.0, 0.35, 0.1, s); for (const x of [-0.36, 0.36]) gb.box(x, 0.1, 2.0, 0.14, 0.08, 1.5, s);
    for (const x of [-0.66, 0.66]) { gb.box(x, 0.36, 0.7, 0.28, 0.72, 0.72, blk); gb.box(x, 0.3, -0.85, 0.26, 0.6, 0.6, blk); }
    gb.box(0, 1.4, -0.25, 0.45, 0.62, 0.3, rgb(0xff6a00)); gb.box(0, 1.84, -0.25, 0.26, 0.26, 0.26, rgb(0xe1b48f)); gb.box(0, 2.02, -0.25, 0.32, 0.12, 0.34, rgb(0xf4f4f0));
    return gb.build();
  })(); disp.push(forkGeo);
  const palletGeo = (() => { const gb = new GB(); gb.box(0, 0.12, 0, 1.1, 0.14, 1.2, woodC); return gb.build(); })(); disp.push(palletGeo);
  const boxGeo = (() => { const gb = new GB(); gb.box(0, 0.5, 0, 0.9, 1.0, 1.0, [1, 1, 1]); return gb.build(); })(); disp.push(boxGeo);
  const truckGeo = (() => {
    const gb = new GB(), c = rgb(0x2763b0), d = rgb(0x202428), blk = rgb(0x0e0f11), wh = rgb(0xdfe3e6); gb.defTile = 2;
    gb.box(0, 1.6, 4.6, 2.5, 2.5, 2.3, c); gb.box(0, 2.0, 5.78, 2.2, 1.1, 0.1, rgb(0x20323f)); gb.box(0, 1.0, 5.75, 2.5, 0.7, 0.5, d);
    gb.box(0, 0.95, -0.5, 2.1, 0.45, 12.6, d); gb.box(0, 3.1, 4.25, 2.3, 0.4, 1.6, wh);
    for (const z of [4.4, -2.0, -3.4, -4.8]) for (const x of [-1.05, 1.05]) gb.box(x, 0.5, z, 0.4, 1.0, 1.0, blk);
    return gb.build();
  })(); disp.push(truckGeo);
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xffa51a });
  const forkMat = mat.steel;
  function spawnForklift() {
    const dir = rand() < 0.5 ? 1 : -1, g = new THREE.Group(), body = new THREE.Mesh(forkGeo, forkMat); g.add(body);
    const lamp = new THREE.Mesh(boxGeo, amberMat); lamp.scale.set(0.2, 0.18, 0.2); lamp.position.set(0, 2.6, -0.2); g.add(lamp);
    let load = null; if (rand() < 0.65) { load = new THREE.Group(); const p = new THREE.Mesh(palletGeo, lam({ vertexColors: true })); load.add(p); const b = new THREE.Mesh(boxGeo, lam({ color: CONT_COLS[Math.floor(rand() * CONT_COLS.length)] })); b.position.y = 0.18; load.add(b); load.position.set(0, 0.06, 2.0); g.add(load); }
    const lane = dir > 0 ? -44.3 : -38.3, z0 = dir > 0 ? -330 : 330;
    g.position.set(lane, GROUND_Y, z0); g.rotation.y = dir > 0 ? 0 : Math.PI; env.add(g);
    live.vehicles.push({ g, lamp, dir, v: 4.6 + rand() * 1.6, kind: "fork", stop: rand() < 0.4 ? { z: (rand() - 0.5) * 200, t: 0, dur: 2 + rand() * 3, done: false } : null });
  }
  function spawnTruck() {
    const dir = rand() < 0.5 ? 1 : -1, g = new THREE.Group(), cab = new THREE.Mesh(truckGeo, forkMat); g.add(cab);
    const ct = makeContainer(Math.floor(rand() * CONT_COLS.length)); ct.position.set(0, 2.55, -0.5); g.add(ct);
    const lane = dir > 0 ? -44.3 : -38.3, z0 = dir > 0 ? -380 : 380;
    g.position.set(lane, GROUND_Y, z0); g.rotation.y = dir > 0 ? 0 : Math.PI; env.add(g);
    live.vehicles.push({ g, dir, v: 8 + rand() * 3, kind: "truck", stop: null });
  }

  // ---------------------------------------------------------------- gulls, buoys, ships in the bay
  const gullGeo = (() => { const gb = new GB(); gb.box(0, 0, 0, 0.28, 0.24, 0.8, rgb(0xf2f3f4)); gb.box(0, 0.02, 0.5, 0.16, 0.16, 0.26, rgb(0xf2f3f4)); gb.box(0, 0, 0.66, 0.05, 0.05, 0.14, rgb(0xe8b42a)); return gb.build(); })(); disp.push(gullGeo);
  const wingGeo = (() => { const gb = new GB(); gb.box(0.55, 0, 0, 1.1, 0.04, 0.38, rgb(0xe9ebed), { noBottom: false }); gb.box(1.05, 0.01, -0.02, 0.4, 0.03, 0.22, rgb(0x55595e)); return gb.build(); })(); disp.push(wingGeo);
  const gullMat = lam({ vertexColors: true, side: THREE.DoubleSide });
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group(); g.add(new THREE.Mesh(gullGeo, gullMat));
    const wl = new THREE.Group(), wr = new THREE.Group(); wl.add(new THREE.Mesh(wingGeo, gullMat)); const wm = new THREE.Mesh(wingGeo, gullMat); wm.scale.x = -1; wr.add(wm); g.add(wl); g.add(wr);
    world.add(g); live.gulls.push({ g, wl, wr, cx: -30 + rand() * 160, cz: (rand() - 0.5) * 360, r: 30 + rand() * 90, alt: 22 + rand() * 40, w: (0.12 + rand() * 0.1) * (rand() < 0.5 ? 1 : -1), ph: rand() * TAU, fl: 5 + rand() * 2.5 });
  }
  for (let i = 0; i < 7; i++) {
    const gb = new GB(), red = i % 2 === 0, col = rgb(red ? 0xc4342b : 0x2e9d4f);
    gb.cyl(0, -0.9, 0, 0.9, 0.55, 2.0, 10, col); gb.cyl(0, 1.1, 0, 0.35, 0.2, 1.4, 8, rgb(0x2b2f33)); gb.box(0, 2.7, 0, 0.5, 0.5, 0.5, rgb(red ? 0xff4a3a : 0x4aff7a));
    const m = mesh(gb, mat.vc, "buoy"); m.position.set(120 + rand() * 300, 0, (i - 3) * 130 + rand() * 40); world.add(m); live.buoys.push({ m, ph: rand() * TAU, x: m.position.x, z: m.position.z });
  }
  function bayShip(id, x, z, yaw, tint) {
    const def = SHIPS[id]; if (!def) return null;
    try {
      const root = buildShipModel(def); const tm = root.userData && root.userData.teamMats; if (tm) for (const m of tm) m.color.setHex(tint);
      root.position.set(x, 0, z); root.rotation.y = yaw; world.add(root); const s = { root, x, z, yaw, ph: rand() * TAU }; live.ships.push(s); return s;
    } catch (e) { return null; }
  }
  const sailer = bayShip("usa_cleveland", 780, -900, 0, 0x9aa7b3); if (sailer) { sailer.sail = true; }
  bayShip("uk_belfast", 520, -420, 2.6, 0x8d9aa6); bayShip("ger_z1", 640, 330, 0.5, 0x9eaab5); bayShip("usa_fletcher", 900, 620, 3.3, 0x93a0ac);

  // ---------------------------------------------------------------- mooring lines + per-ship placement
  function setShip(def) {
    const B = def.beam, L = def.length;
    env.position.x = -(B / 2 + 9);
    if (live.mooring) { env.remove(live.mooring); live.mooring = null; }
    const gb = new GB(), rope = rgb(0x6b5d45);
    const ex = env.position.x, fb = Math.max(1.2, def.freeboard * 0.8);
    for (const zr of [0.38, 0.22, -0.2, -0.38]) {
      const zc = Math.round((zr * L) / 24) * 24;
      gb.beam([-1.9, GROUND_Y + 1.0, zc], [-B / 2 - ex + 0.1, fb, zr * L], 0.12, 0.12, rope);
      gb.beam([-1.9, GROUND_Y + 1.0, zc], [-B / 2 - ex + 0.1, fb, zr * L + (zr > 0 ? -L * 0.07 : L * 0.07)], 0.1, 0.1, rope);
    }
    live.mooring = mesh(gb, mat.vc, "mooring"); if (live.mooring) env.add(live.mooring);
    // the cranes keep their rails; the quay is long enough for any hull
  }

  // ---------------------------------------------------------------- per-frame
  const foamGB = new GB(); foamGB._face([[0.05, 0.06, -2400], [3.2, 0.06, -2400], [3.2, 0.06, 2400], [0.05, 0.06, 2400]], [0, 1, 0], [1, 1, 1], [[0, 0], [1, 0], [1, 4800 / 8], [0, 4800 / 8]]);
  const foamMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, fog: true, visible: false });
  later(() => { const t = T.foam(); if (t) { tex.foam = t; foamMat.map = t; foamMat.visible = true; foamMat.needsUpdate = true; } });
  const foam = mesh(foamGB, foamMat, "foam"); if (foam) { foam.renderOrder = -9; env.add(foam); }

  function update(dt, camera) {
    dt = Math.min(dt, 0.1); live.t += dt;
    if (jobs.length) { const t0 = Date.now(); do { try { jobs.shift()(); } catch (e) { /* a texture that fails to paint just stays plain */ } } while (jobs.length && Date.now() - t0 < 10); }
    FX_TIME.value += dt;
    if (camera) { sky.position.copy ? sky.position.copy(camera.position) : sky.position.set(camera.position.x, camera.position.y, camera.position.z); clouds.position.set(camera.position.x, camera.position.y, camera.position.z); }
    clouds.rotation.y += dt * 0.004;
    if (tex.foam && tex.foam.offset) { tex.foam.offset.y = (tex.foam.offset.y - dt * 0.05) % 1; tex.foam.offset.x = Math.sin(live.t * 0.4) * 0.03; }
    for (const c of live.cranes) tickCrane(c, dt);
    // vehicles
    live.spawnT -= dt; live.truckT -= dt;
    if (live.spawnT <= 0) { live.spawnT = 7 + rand() * 12; if (live.vehicles.filter((v) => v.kind === "fork").length < 2) spawnForklift(); }
    if (live.truckT <= 0) { live.truckT = 22 + rand() * 25; if (live.vehicles.filter((v) => v.kind === "truck").length < 1) spawnTruck(); }
    for (let i = live.vehicles.length - 1; i >= 0; i--) {
      const v = live.vehicles[i]; let move = true;
      if (v.stop && !v.done) { const z = v.g.position.z; if ((v.dir > 0 && z >= v.stop.z) || (v.dir < 0 && z <= v.stop.z)) { v.stop.t += dt; move = false; if (v.stop.t >= v.stop.dur) v.done = true; } }
      if (move) v.g.position.z += v.dir * v.v * dt;
      if (v.lamp) v.lamp.visible = ((live.t * 2.2) % 1) < 0.55;
      if (Math.abs(v.g.position.z) > 400) { env.remove(v.g); live.vehicles.splice(i, 1); }
    }
    // gulls
    for (const g of live.gulls) {
      g.ph += dt * g.w; const x = g.cx + Math.cos(g.ph) * g.r, z = g.cz + Math.sin(g.ph) * g.r, y = g.alt + Math.sin(live.t * 0.4 + g.cx) * 3;
      g.g.position.set(x, y, z); g.g.rotation.y = Math.atan2(-Math.sin(g.ph) * Math.sign(g.w), Math.cos(g.ph) * Math.sign(g.w)) ; g.g.rotation.z = -0.25 * Math.sign(g.w);
      const flap = Math.sin(live.t * g.fl + g.cx) * 0.5 + (Math.sin(live.t * 0.3 + g.cz) > 0.6 ? 0 : 0.2);
      g.wl.rotation.z = flap; g.wr.rotation.z = -flap;
    }
    for (const b of live.buoys) { b.m.position.y = Math.sin(live.t * 1.1 + b.ph) * 0.25; b.m.rotation.z = Math.sin(live.t * 0.9 + b.ph) * 0.06; b.m.rotation.x = Math.cos(live.t * 0.8 + b.ph) * 0.05; }
    for (const s of live.ships) {
      s.root.position.y = Math.sin(live.t * 0.6 + s.ph) * 0.18; s.root.rotation.z = Math.sin(live.t * 0.5 + s.ph) * 0.012;
      if (s.sail) { s.z += dt * 6; if (s.z > 1800) s.z = -1800; s.root.position.z = s.z; }
    }
  }
  function dispose() {
    jobs.length = 0;
    for (const g of disp) { try { g.dispose(); } catch (e) { /* ignore */ } }
    const ms = [...Object.values(mat), ...Object.values(facMat), skyMat, cloudMat, foamMat, waterMat]; for (const c of cmat) ms.push(c.side, c.end, c.top);
    for (const m of ms) { try { for (const k of ["map", "bumpMap"]) if (m[k] && m[k].dispose) m[k].dispose(); m.dispose(); } catch (e) { /* ignore */ } }
    scene.remove(world); scene.remove(sky); scene.remove(clouds);
  }
  const flush = () => { while (jobs.length) { try { jobs.shift()(); } catch (e) { /* keep going */ } } };
  return { world, env, setShip, update, dispose, flush, _live: live, _tex: tex, _mat: mat, _jobs: jobs };
}
