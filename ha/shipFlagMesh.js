// =========================================================================
// ha/shipFlagMesh.js — HEAVY AIR Naval: the big stern flag of a ship (client only). A taller flagstaff is added at the stern of a model built by
// shipModels.js and a flag (canvas texture from shipFlags.js) streams aft from it, rippling in the wind. The flag is much larger than the small
// team ensign the hull already carries, is slightly angled so it can be read from astern (the player's own camera) and from the side, and is
// kept lower than the ship's masthead so it never blocks the third-person camera. Unlit material: colours stay true at any time of day.
// tickShipFlags(t) animates every live flag; flags whose ship was removed from the scene free their GPU memory on their own.
// =========================================================================
import * as THREE from "three";
import { drawFlag, isFlagCode } from "./shipFlags.js";
import { deckY } from "./shipLayout.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SEG_X = 12, SEG_Y = 6;
const texCache = new Map();
const live = new Set();                                          // { root, geo, base, col, W, H, ph, seen, mesh }
let staffMat = null, ballMat = null;

function flagTexture(code) {
  let tex = texCache.get(code);
  if (tex) return tex;
  const cv = document.createElement("canvas"); cv.width = 384; cv.height = 256;
  drawFlag(cv.getContext("2d"), 384, 256, code);
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  texCache.set(code, tex);
  return tex;
}

/** Size (m) of the flag that suits this hull: clearly bigger than the stock 0.9 x 0.5 m ensign, but not exaggerated. */
export function flagSizeFor(def) {
  const W = clamp(def.length * 0.05, 3.0, 9.0);
  return { W, H: W * 2 / 3 };
}

function seedPhase(root) { let h = 0; const s = String(root.id) + (root.uuid || ""); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return (h % 628) / 100; }

/**
 * Adds the stern flagstaff + flag to `root`. `topY` = highest point of the ship above the waterline (the staff stays well below it).
 * Returns true when a flag was added. Safe to call with an empty / unknown code (does nothing).
 */
export function addShipFlag(root, def, code, topY) {
  if (!root || !isFlagCode(code)) return false;
  try {
    const sz = flagSizeFor(def), z = -def.length * 0.5 + 0.8, y0 = deckY(def, z);
    let k = 1;
    const limit = (Number.isFinite(topY) && topY > 4 ? topY * 0.92 : 99) - y0;           // staff + flag must fit under the masthead
    const need = sz.H * 1.12 + 1.4;
    if (need > limit) k = clamp((limit - 1.4) / (sz.H * 1.12), 0.45, 1);
    const W = sz.W * k, H = sz.H * k, staffH = H * 1.12 + 1.4;
    if (!staffMat) { staffMat = new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.6, metalness: 0.3 }); ballMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.4, metalness: 0.7 }); }
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, staffH, 6), staffMat); staff.position.set(0, y0 + staffH / 2, z); root.add(staff);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), ballMat); ball.position.set(0, y0 + staffH + 0.08, z); root.add(ball);

    const geo = new THREE.PlaneGeometry(W, H, SEG_X, SEG_Y); geo.translate(W / 2, -H / 2, 0);        // hoist at x = 0, top edge at y = 0
    const base = Float32Array.from(geo.attributes.position.array);
    const col = new Float32Array(base.length).fill(1); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ map: flagTexture(code), vertexColors: true, side: THREE.DoubleSide, transparent: true, alphaTest: 0.35 });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2;
    const g = new THREE.Group(); g.position.set(0, y0 + staffH - 0.12, z - 0.07); g.rotation.y = Math.PI / 2 + 0.72;   // streams aft, angled towards starboard: readable from astern and abeam
    g.add(mesh); root.add(g);
    const e = { root, geo, base, col, W, H, ph: seedPhase(root), seen: false, mesh, mat, group: g, staff, ball };
    live.add(e); root.userData.flagEntry = e;
    updateFlag(e, 0);
    return true;
  } catch (err) { console.warn("[naval] flag failed", code, err); return false; }
}

/** Removes the flag (and staff) from a model again, e.g. when the player changes the flag in the yard. */
export function removeShipFlag(root) {
  const e = root && root.userData && root.userData.flagEntry; if (!e) return;
  killFlag(e); root.userData.flagEntry = null;
}

function killFlag(e) {
  live.delete(e);
  try { if (e.group.parent) e.group.parent.remove(e.group); if (e.staff.parent) e.staff.parent.remove(e.staff); if (e.ball.parent) e.ball.parent.remove(e.ball); e.geo.dispose(); e.mat.dispose(); e.staff.geometry.dispose(); e.ball.geometry.dispose(); } catch (err) { /* ignore */ }
}

function updateFlag(e, t) {
  const pos = e.geo.attributes.position.array, col = e.col, base = e.base, W = e.W, H = e.H, A = W * 0.085, k = 5.2 / W * 2.2;
  const ph = e.ph - t * 3.1;
  for (let i = 0, n = pos.length; i < n; i += 3) {
    const x = base[i], y = base[i + 1], u = x / W, a = k * x + ph + y * 0.9 / H;
    const s = Math.sin(a), c = Math.cos(a), amp = A * (0.12 + 0.88 * u);
    pos[i] = x * (1 - 0.035 * (1 - c) * u);                                 // the free end is pulled in a little by the ripples
    pos[i + 1] = y - 0.03 * H * u * (0.5 + 0.5 * s);
    pos[i + 2] = amp * s;
    const sh = 0.8 + 0.2 * c * u;                                     // cloth shading: crests catch the light, troughs fall into shade
    col[i] = sh; col[i + 1] = sh; col[i + 2] = sh;
  }
  e.geo.attributes.position.needsUpdate = true; e.geo.attributes.color.needsUpdate = true;
}

/** Per-frame animation of all live flags (call once per frame with a time in seconds). */
export function tickShipFlags(t) {
  for (const e of live) {
    const r = e.root;
    let top = r; while (top.parent) top = top.parent;
    if (top.isScene) e.seen = true; else if (e.seen) { killFlag(e); continue; }       // the ship left the scene
    if (!r.visible) continue;
    updateFlag(e, t);
  }
}
