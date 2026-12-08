// =========================================================================
// ha/meshOptimize.js — HEAVY AIR static-geometry merger (client only)
// Merges every opaque unit-box Mesh of an aircraft that is NOT part of an animated/togglable
// sub-group into ONE BufferGeometry per material. Result is pixel-identical (same materials,
// same transforms) but uses far fewer draw calls and scene-graph nodes.
// =========================================================================
import * as THREE from "three";

function isUnitBox(geo) {
  const p = geo && geo.parameters;
  return Boolean(geo && geo.type === "BoxGeometry" && p && p.width === 1 && p.height === 1 && p.depth === 1);
}

function collectProtected(meshObj) {
  const set = new Set();
  const add = (o) => { if (o && o.isObject3D) set.add(o); };
  add(meshObj.wingLTip);
  add(meshObj.wingRTip);
  add(meshObj.tailFin);
  add(meshObj.gearGroup);
  for (const lg of meshObj.gearLegs || []) add(lg);       // every folding gear leg is its own owner so its boxes stay with it
  add(meshObj.vaporCone);
  for (const pv of meshObj.propPivots || []) add(pv);
  for (const ab of meshObj.afterburnerMeshes || []) add(ab);
  if (meshObj.swingPivots) {
    add(meshObj.swingPivots.left);
    add(meshObj.swingPivots.right);
  }
  return set;
}

/**
 * Merge static opaque boxes of a plane built by buildBlockyPlaneMeshRaw().
 * Returns the same meshObj with `meshObj.mergedGeometries` (array, for dispose).
 */
export function optimizeAircraftMesh(meshObj) {
  const root = meshObj && meshObj.root;
  if (!root) return meshObj;

  const protectedSet = collectProtected(meshObj);
  root.updateMatrixWorld(true);

  // owner (nearest animated/togglable group, or root) -> Map(material -> [matrix relative to owner])
  const owners = new Map();
  const toRemove = [];
  const invOwner = new THREE.Matrix4();

  const visit = (node, owner) => {
    if (node !== root && protectedSet.has(node)) owner = node;
    if (node.isMesh && node !== owner) {
      const mat = node.material;
      if (isUnitBox(node.geometry) && mat && !Array.isArray(mat) && !mat.transparent && node.visible) {
        let buckets = owners.get(owner);
        if (!buckets) { buckets = new Map(); owners.set(owner, buckets); }
        let list = buckets.get(mat);
        if (!list) { list = []; buckets.set(mat, list); }
        node.updateMatrixWorld(true);
        invOwner.copy(owner.matrixWorld).invert();
        list.push(new THREE.Matrix4().multiplyMatrices(invOwner, node.matrixWorld));
        toRemove.push(node);
      }
    }
    for (const c of node.children) visit(c, owner);
  };
  visit(root, root);

  meshObj.mergedGeometries = [];
  if (toRemove.length < 2) return meshObj;

  for (const node of toRemove) {
    if (node.parent) node.parent.remove(node);
  }

  const base = new THREE.BoxGeometry(1, 1, 1);
  const bPos = base.getAttribute("position");
  const bNor = base.getAttribute("normal");
  const bUv = base.getAttribute("uv");
  const bIdx = base.getIndex();
  const vCount = bPos.count;
  const iCount = bIdx.count;
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();

  for (const [owner, buckets] of owners) {
    for (const [mat, mats] of buckets) {
      const n = mats.length;
      const pos = new Float32Array(n * vCount * 3);
      const nor = new Float32Array(n * vCount * 3);
      const uv = new Float32Array(n * vCount * 2);
      const idx = new Uint32Array(n * iCount);
      for (let k = 0; k < n; k++) {
        const m = mats[k];
        nm.getNormalMatrix(m);
        for (let i = 0; i < vCount; i++) {
          v.fromBufferAttribute(bPos, i).applyMatrix4(m);
          const o = (k * vCount + i) * 3;
          pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
          v.fromBufferAttribute(bNor, i).applyMatrix3(nm).normalize();
          nor[o] = v.x; nor[o + 1] = v.y; nor[o + 2] = v.z;
          uv[(k * vCount + i) * 2] = bUv.getX(i);
          uv[(k * vCount + i) * 2 + 1] = bUv.getY(i);
        }
        for (let i = 0; i < iCount; i++) idx[k * iCount + i] = bIdx.getX(i) + k * vCount;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const merged = new THREE.Mesh(geo, mat);
      owner.add(merged);
      meshObj.mergedGeometries.push(geo);
    }

  }
  base.dispose();
  return meshObj;
}

/** Free GPU buffers of merged geometries (materials/shared GEO_BOX are cached and kept). */
export function disposeAircraftMesh(meshObj) {
  if (!meshObj || !meshObj.mergedGeometries) return;
  for (const g of meshObj.mergedGeometries) g.dispose();
  meshObj.mergedGeometries = [];
}
