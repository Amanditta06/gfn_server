// ==================== ORDNANCE VISUALS ====================
// Bombs and missiles hanging on the real hardpoints of an aircraft model. The layout (which station holds what) comes from the
// loadout string of payload.js; what is still there at any moment comes from the station bit-mask the server sends every frame.
// A bomb / missile that was released, a broken wing and an empty station all simply make the item disappear.
import * as THREE from "three";
import { BOMB_TYPES, MISSILE_TYPES, gearWheelH } from "./catalog.js";
import { getStations, missileMassKg } from "./payload.js";
import { resolveSpec } from "./aircraftSpecs2.js";

const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const geoCache = new Map();

// ---------- tiny geometry merger (vertex colours, flat) ----------
function part(geo, color, m4) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(m4);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
function merge(parts) {
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count; p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
const M4 = new THREE.Matrix4();
const rotX90 = new THREE.Matrix4().makeRotationX(Math.PI / 2);          // cylinder / cone axis Y -> Z
const tr = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Missile: body + nose + 4 tail fins (+ canards on the bigger radar ones). Axis = +Z (nose forward), centred on the hanging point. */
function missileGeo(id) {
  const key = "m:" + id;
  if (geoCache.has(key)) return geoCache.get(key);
  const m = MISSILE_TYPES[id], mass = missileMassKg(id);
  const radar = m && m.guidance === "radar";
  const d = Math.min(0.40, Math.max(0.125, 0.11 + 0.00062 * mass));
  const len = Math.min(4.3, Math.max(2.5, 2.2 + 0.0058 * mass));
  const body = radar ? 0xe7e6df : 0xc7ccd4, nose = radar ? 0x232a35 : 0x30343b, fin = radar ? 0x9aa1ab : 0x7d848f;
  const parts = [];
  const bl = len * 0.78, nl = len * 0.22;
  parts.push(part(new THREE.CylinderGeometry(d / 2, d / 2, bl, 8, 1), body, tr(0, 0, -len / 2 + bl / 2 + 0).multiply(rotX90)));
  parts.push(part(new THREE.ConeGeometry(d / 2, nl, 8, 1), nose, tr(0, 0, -len / 2 + bl + nl / 2).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))));
  const finW = d * 1.5, finL = len * 0.2;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const mm = new THREE.Matrix4().makeRotationZ(a).multiply(tr(finW / 2 + d / 2 - 0.02, 0, -len / 2 + finL / 2));
    parts.push(part(new THREE.BoxGeometry(finW, 0.014, finL), fin, mm));
    if (radar) {
      const mc = new THREE.Matrix4().makeRotationZ(a).multiply(tr(d * 0.6 + 0.02, 0, len * 0.1));
      parts.push(part(new THREE.BoxGeometry(d * 0.8, 0.012, len * 0.1), fin, mc));
    }
  }
  const g = merge(parts); g.userData.len = len; g.userData.d = d;
  geoCache.set(key, g);
  return g;
}

/** Bomb: fat body, ogive nose, box fins on a short tail cone. Axis = +Z. */
function bombGeo(id) {
  const key = "b:" + id;
  if (geoCache.has(key)) return geoCache.get(key);
  const mass = BOMB_TYPES[id]?.massKg || 250;
  const d = Math.max(0.14, 0.37 * Math.pow(mass / 250, 0.45));
  const len = Math.max(0.8, 1.6 * Math.pow(mass / 250, 0.4));
  const body = mass >= 900 ? 0x4b5568 : 0x5d6b3e, band = 0xd9c25b, fin = 0x3a424f;
  const parts = [];
  const bl = len * 0.62, nl = len * 0.2, tl = len * 0.18;
  parts.push(part(new THREE.CylinderGeometry(d / 2, d / 2, bl, 10, 1), body, tr(0, 0, -len / 2 + tl + bl / 2).multiply(rotX90)));
  parts.push(part(new THREE.ConeGeometry(d / 2, nl, 10, 1), body, tr(0, 0, -len / 2 + tl + bl + nl / 2).multiply(rotX90)));
  parts.push(part(new THREE.CylinderGeometry(d * 0.2, d / 2, tl, 8, 1), body, tr(0, 0, -len / 2 + tl / 2).multiply(rotX90)));
  parts.push(part(new THREE.CylinderGeometry(d / 2 + 0.004, d / 2 + 0.004, len * 0.05, 10, 1), band, tr(0, 0, len * 0.08).multiply(rotX90)));
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const mm = new THREE.Matrix4().makeRotationZ(a).multiply(tr(d * 0.5 + 0.02, 0, -len / 2 + tl * 0.7));
    parts.push(part(new THREE.BoxGeometry(d * 0.7, 0.02, tl * 1.3), fin, mm));
  }
  const g = merge(parts); g.userData.len = len; g.userData.d = d;
  geoCache.set(key, g);
  return g;
}

const pylonGeo = (() => { const g = merge([part(new THREE.BoxGeometry(0.1, 0.34, 1.05), 0x2f353f, tr(0, 0.17, 0))]); return g; })();

/** Where the stations sit on a model: wing stations follow the real wing (span, height, sweep), belly stations hang under the fuselage. */
function stationFrame(meshObj, aircraftId) {
  const wi = meshObj.wingInfo || null;
  const spec = resolveSpec(aircraftId) || {};
  const half = wi?.half || (spec.wing?.span ? spec.wing.span / 2 : 4.5);
  const L = spec.L || 10;
  const bodyHalf = spec.k === "j" ? Math.max(0.42, (spec.fw || 1.6) * 0.28) : Math.max(0.4, (spec.fh || 1.2) * 0.5);
  const bodyW = Math.max(0.35, (spec.fw || 1.4) * 0.5);                 // half width of the fuselage (sideways station offsets)
  const bodyBottom = Math.max(0.4, (spec.fh || 1.2) * 0.5 * 0.92);       // depth of the belly below the thrust axis
  return { wi, half, wingY: wi?.y ?? spec.wing?.y ?? 0, wingZ: wi?.z ?? 0, L, bodyHalf, bodyW, bodyBottom, jet: spec.k === "j", thick: spec.wing?.th ?? 0.3, bi: !!spec.bi, swing: meshObj.swingPivots || null };
}
function wingSegAt(fr, x) {
  const segs = fr.wi?.segs;
  if (!segs || !segs.length) return { y: fr.wingY, z: fr.wingZ, thick: fr.thick };
  let best = segs[0], bd = Infinity;
  for (const s of segs) { const dx = Math.abs((s.xm ?? 0) - x); if (dx < bd) { bd = dx; best = s; } }
  return { y: best.y ?? fr.wingY, z: best.zc ?? fr.wingZ, thick: best.thick ?? fr.thick };
}

/**
 * Build the hanging ordnance of one aircraft instance.
 * ld = loadout string (one char per station: b bomb, i IR, r radar, . empty); ids = { b, i, r } item ids.
 * Returns a handle (or null when there is nothing to show).
 */
export function buildOrdnance(meshObj, aircraftId, ld, ids, def) {
  if (!meshObj || !ld || typeof ld !== "string") return null;
  const stns = getStations(def);
  if (!stns.length || ld.length !== stns.length) return null;
  const fr = stationFrame(meshObj, aircraftId);
  const group = new THREE.Group();
  group.name = "ordnance";
  const items = [];
  for (let i = 0; i < stns.length; i++) {
    const ch = ld[i]; if (ch === "." || !ch) continue;
    const s = stns[i];
    if (s.zone === "bay") continue;                                    // internal bay: nothing visible outside
    const id = ch === "b" ? ids.b : ch === "i" ? ids.i : ids.r;
    if (!id) continue;
    const geo = ch === "b" ? bombGeo(id) : missileGeo(id);
    const d = geo.userData.d, len = geo.userData.len;
    const kind = s.kind || "pylon";
    let x = 0, y, z, onPivot = null, rail = false;
    if (s.zone === "wing" && kind === "swivel" && fr.swing) {
      // swivelling pylon on the moving outer panel: it hangs from the pivot group, so it swings with the wing, and turns back
      // against the sweep every frame (updateOrdnance) so the store keeps pointing into the airflow (Tornado / Su-24)
      const pv = s.side < 0 ? fr.swing.left : fr.swing.right;
      const along = Math.max(0.6, (fr.half - Math.abs(pv.position.x)) * Math.min(1, s.lat) * 1.1);   // lat = how far out along the moving panel
      onPivot = pv;
      x = -s.side * along;
      y = -fr.thick * 0.5 - 0.30 - d * 0.5;
      z = -0.35;
    } else if (s.zone === "wing" && kind === "glove") {
      // fixed glove / wing-root station, right beside the fuselage
      const gx = fr.swing ? Math.abs(fr.swing.left.position.x) * (0.62 + s.lat * 1.2) : Math.max(fr.bodyW + 0.45, s.lat * fr.half);
      const seg = wingSegAt(fr, gx);
      x = -s.side * gx;
      // hangs below the glove, clear of the intakes / nacelles beside it
      y = Math.min(seg.y - seg.thick * 0.5 - 0.30, -fr.bodyBottom * 0.85 - 0.18) - d * 0.5;
      z = seg.z + 0.25;
    } else if (s.zone === "wing") {
      const ax = kind === "tip" ? fr.half + d * 0.5 + 0.04 : s.lat * fr.half;
      const seg = wingSegAt(fr, Math.min(ax, fr.half));
      x = -s.side * ax;                                              // left wing (side -1) is +X
      if (kind === "tip") { y = seg.y; rail = true; }                 // wing-tip launch rail: no pylon, level with the tip
      else if (kind === "over") { y = seg.y + seg.thick * 0.5 + 0.18 + d * 0.5; rail = true; }   // over-wing rail (Jaguar)
      else y = seg.y - seg.thick * 0.5 - 0.30 - d * 0.5 - (fr.bi ? 1.2 : 0);
      z = seg.z;
    } else {
      const side = Math.abs(s.bx || 0) > 0.4;                         // stations on the lower fuselage corners sit a bit higher
      x = -(s.bx || 0) * fr.bodyW;
      const belly = fr.jet ? -fr.bodyBottom : Math.min(fr.wingY - fr.bodyHalf, -fr.bodyBottom);
      y = belly * (side ? 0.82 : 1) - (side ? 0.1 : 0.26) - d * 0.5;
      z = fr.wingZ + (s.zOff || 0) * fr.L * 0.6;
    }
    // never hang below the runway: the lowest point of the store stays >= 0.28 m above the ground while parked (struts compressed ~0.14 m);
    // when the airframe is low the store is tucked up against its pylon instead (at most 0.28 m closer than normal)
    if (!onPivot && !rail) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const yMin = -gearWheelH(aircraftId) + 0.42 - geo.boundingBox.min.y;      // lowest point incl. the fins
      if (y < yMin && !globalThis.__NO_ORD_CLAMP) y = Math.min(yMin, y + 0.28);
    }
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    const body = new THREE.Mesh(geo, MAT);
    if (!rail) { const pylon = new THREE.Mesh(pylonGeo, MAT); pylon.position.y = 0.10; pylon.scale.set(1, 0.55 + d * 0.5, 0.8); holder.add(pylon); }
    holder.add(body);
    holder.userData = { zone: s.zone, side: s.side };
    (onPivot || group).add(holder);
    items.push({ i, node: holder, side: s.side, zone: s.zone, fixed: !!s.fixed, pivot: onPivot, vis: true, len });
  }
  if (!items.length) return null;
  const parent = meshObj.lod?.holder || meshObj.root;
  parent.add(group);
  return { group, parent, items, sig: ld + "|" + ids.b + "|" + ids.i + "|" + ids.r };
}

/** mask = bit i set when station i still holds its item. wingLOk / wingROk = that wing is still on the aircraft. */
export function updateOrdnance(h, mask, wingLOk, wingROk) {
  if (!h) return;
  for (const it of h.items) {
    const v = ((mask >> it.i) & 1) === 1 && (it.side === 0 || it.fixed || (it.side < 0 ? wingLOk : wingROk));
    if (v !== it.vis) { it.vis = v; it.node.visible = v; }
    if (it.pivot) it.node.rotation.y = -it.pivot.rotation.y;          // swivelling pylon: stays aligned with the airflow
  }
}

export function removeOrdnance(h) {
  if (!h) return;
  if (h.group.parent) h.group.parent.remove(h.group);
  for (const it of h.items) if (it.pivot && it.node.parent) it.node.parent.remove(it.node);   // stores hung on a swing-wing panel
}
