// =========================================================================
// ha/meshOptimize.js — HEAVY AIR static-geometry merger (client only)
// Merges every opaque static Mesh of an aircraft (boxes, lofted sculpt surfaces, cylinders, ellipsoids ...) that is NOT part of an
// animated/togglable sub-group into ONE BufferGeometry per (owner group, material). Result is pixel-identical (same materials,
// same transforms) but uses far fewer draw calls and scene-graph nodes: a sculpt aircraft drops from ~100-170 meshes to ~20.
// =========================================================================
import * as THREE from "three";

function collectProtected(meshObj) {
  const set = new Set();
  const add = (o) => { if (o && o.isObject3D) set.add(o); };
  add(meshObj.wingLTip);
  add(meshObj.wingRTip);
  add(meshObj.tailFin);
  add(meshObj.gearGroup);
  for (const lg of meshObj.gearLegs || []) add(lg);       // every folding gear leg is its own owner so its parts stay with it
  add(meshObj.vaporCone);
  for (const ab of meshObj.airbrakes || []) add(ab.pivot);
  if (meshObj.flaps) { add(meshObj.flaps.left); add(meshObj.flaps.right); }
  for (const pv of meshObj.propPivots || []) add(pv);
  for (const ab of meshObj.afterburnerMeshes || []) add(ab);
  if (meshObj.swingPivots) {
    add(meshObj.swingPivots.left);
    add(meshObj.swingPivots.right);
  }
  return set;
}

// only plain position / normal / uv geometry that is drawn in full can be baked
function mergeable(node) {
  if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh || !node.visible) return false;
  const mat = node.material, g = node.geometry;
  if (!mat || Array.isArray(mat) || mat.transparent || mat.visible === false) return false;
  if (node.renderOrder !== 0 || node.frustumCulled === false) return false;
  if (!g || !g.attributes || !g.attributes.position || !g.attributes.normal) return false;
  for (const k in g.attributes) if (k !== "position" && k !== "normal" && k !== "uv") return false;
  if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange && (g.drawRange.start !== 0 || g.drawRange.count !== Infinity)) return false;
  return true;
}

/**
 * Merge static opaque meshes of a plane built by buildBlockyPlaneMeshRaw().
 * Returns the same meshObj with `meshObj.mergedGeometries` (array, for dispose).
 */
export function optimizeAircraftMesh(meshObj) {
  const root = meshObj && meshObj.root;
  if (!root) return meshObj;

  const protectedSet = collectProtected(meshObj);
  root.updateMatrixWorld(true);

  // owner (nearest animated/togglable group, or root) -> Map(material -> [{ node, matrix relative to owner }])
  const owners = new Map();
  const invOwner = new THREE.Matrix4();

  const visit = (node, owner) => {
    if (node !== root && protectedSet.has(node)) owner = node;
    if (node !== owner && mergeable(node)) {
      let buckets = owners.get(owner);
      if (!buckets) { buckets = new Map(); owners.set(owner, buckets); }
      let list = buckets.get(node.material);
      if (!list) { list = []; buckets.set(node.material, list); }
      node.updateMatrixWorld(true);
      invOwner.copy(owner.matrixWorld).invert();
      list.push({ node, m: new THREE.Matrix4().multiplyMatrices(invOwner, node.matrixWorld) });
    }
    for (const c of node.children) visit(c, owner);
  };
  visit(root, root);

  meshObj.mergedGeometries = [];
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();

  for (const [owner, buckets] of owners) {
    for (const [mat, list] of buckets) {
      if (list.length < 2) continue;                       // a lone mesh gains nothing from a merge
      let vTot = 0, iTot = 0;
      for (const { node } of list) {
        const g = node.geometry, pc = g.attributes.position.count;
        vTot += pc; iTot += g.index ? g.index.count : pc;
      }
      const pos = new Float32Array(vTot * 3), nor = new Float32Array(vTot * 3), uv = new Float32Array(vTot * 2);
      const idx = vTot > 65535 ? new Uint32Array(iTot) : new Uint16Array(iTot);
      let vo = 0, io = 0;
      for (const { node, m } of list) {
        const g = node.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, pc = P.count;
        nm.getNormalMatrix(m);
        for (let i = 0; i < pc; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(m);
          const o = (vo + i) * 3;
          pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          nor[o] = v.x; nor[o + 1] = v.y; nor[o + 2] = v.z;
          if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
        }
        // a mirrored transform reverses the triangle winding (three.js flips the front face for such objects itself; baked, we must)
        const flip = m.determinant() < 0;
        const gi = g.index, n = gi ? gi.count : pc;
        for (let t = 0; t < n; t += 3) {
          const a = gi ? gi.getX(t) : t, b = gi ? gi.getX(t + 1) : t + 1, c = gi ? gi.getX(t + 2) : t + 2;
          idx[io++] = vo + a;
          idx[io++] = vo + (flip ? c : b);
          idx[io++] = vo + (flip ? b : c);
        }
        vo += pc;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      for (const { node } of list) if (node.parent) node.parent.remove(node);
      const merged = new THREE.Mesh(geo, mat);
      merged.matrixAutoUpdate = false;                      // static: never recomputed
      merged.updateMatrix();
      owner.add(merged);
      meshObj.mergedGeometries.push(geo);
    }
  }
  return meshObj;
}

/** Free GPU buffers of merged geometries (materials/shared base geometries are cached and kept). */
export function disposeAircraftMesh(meshObj) {
  if (!meshObj || !meshObj.mergedGeometries) return;
  for (const g of meshObj.mergedGeometries) g.dispose();
  meshObj.mergedGeometries = [];
}
