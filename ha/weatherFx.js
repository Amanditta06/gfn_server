// =========================================================================
// ha/weatherFx.js — HEAVY AIR client weather: round (sphere-cluster) clouds, GPU rain, lightning, light/fog/sky grading.
// Everything is built to be nearly free:
//   * clouds  = ONE InstancedMesh per LOD (smooth icospheres, per-instance tint). The cloud list comes from catalog.getMapClouds(map, weather),
//               i.e. the SAME volumes the server uses for radar / seeker occlusion. Near clouds use a 320-tri sphere, far ones an 80-tri one;
//               the partition is re-evaluated twice a second and only uploaded when a cloud actually changes LOD.
//   * rain    = ONE LineSegments draw call. Drops live entirely in the vertex shader (wrapped around the camera, streaks follow the
//               relative air velocity so they stream past a fast jet); the CPU only updates ~8 uniforms per frame.
//   * bolts   = one reusable Line, regenerated only when a strike happens.
// =========================================================================
import * as THREE from "three";
import { getMapClouds, getWeatherDef, getTimeDef } from "./catalog.js";
import { FX_LIGHT } from "./particleFx.js";
import { Q } from "./quality.js";

function rngFrom(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// distance haze the clouds fade into (follows the time of day: near-white by day, deep blue at night); shared by every cloud / wisp material
const HAZE = { value: new THREE.Color(0.93, 0.95, 0.98) };

const GEO_NEAR = new THREE.IcosahedronGeometry(1, 4);   // 5120 tris: cauliflower displacement + per-pixel bump
const GEO_MID = new THREE.IcosahedronGeometry(1, 3);    // 1280 tris, displaced
const GEO_FAR = new THREE.IcosahedronGeometry(1, 1);    //   80 tris, plain (distance: a few pixels)

// ---------------------------------------------------------------------------------------------------------------------------
// Cloud geometry: every volume of the shared list becomes a heap of overlapping spheres (flat-ish bottom, domed top).
// ---------------------------------------------------------------------------------------------------------------------------
function buildPuffs(cloud, idx, wd) {
  const r = rngFrom(0x9e3779b1 ^ Math.imul(idx + 1, 2654435761));
  const area = Math.sqrt(cloud.cw * cloud.cd);
  const n = Math.max(5, Math.min(26, Math.round((area / 22) * (Q.cloudDetail || 1))));
  const R = Math.max(cloud.ch * 0.95, 24);
  const out = [];
  for (let k = 0; k < n; k++) {
    const ang = r() * Math.PI * 2;
    const rad = (k === 0 ? 0 : Math.sqrt(r()) * 0.92);
    const dx = Math.cos(ang) * rad, dz = Math.sin(ang) * rad;
    const dome = 1 - (dx * dx + dz * dz);                       // 1 in the middle, 0 at the rim
    const rr = R * (0.55 + 0.78 * dome) * (0.82 + 0.36 * r());
    const px = cloud.cx + dx * cloud.cw * 0.46;
    const pz = cloud.cz + dz * cloud.cd * 0.46;
    const py = cloud.cy + cloud.ch * (0.12 + 0.78 * dome) + (r() - 0.5) * cloud.ch * 0.18;
    out.push({ x: px, y: py, z: pz, sx: rr * 1.12, sy: rr * 0.80, sz: rr * 1.12 });
  }
  // cauliflower lobes: smaller heaps bubbling out of the upper half of every big puff (more at higher quality)
  const kids = (Q.cloudDetail || 1) >= 1.4 ? 3 : (Q.cloudDetail || 1) >= 1 ? 2 : 0;
  const base = out.length;
  for (let k = 0; k < base && kids > 0; k++) {
    const P = out[k];
    for (let c = 0; c < kids; c++) {
      const a = r() * Math.PI * 2, up = 0.25 + r() * 0.75, s = 0.36 + r() * 0.22;
      out.push({ x: P.x + Math.cos(a) * P.sx * 0.62 * (1 - up * 0.4), y: P.y + P.sy * (0.35 + up * 0.55), z: P.z + Math.sin(a) * P.sz * 0.62 * (1 - up * 0.4), sx: P.sx * s, sy: P.sy * s, sz: P.sz * s });
    }
  }
  // a few small "popcorn" puffs on top of the highest heaps
  const tops = out.slice().sort((a, b) => b.y - a.y).slice(0, 3);
  for (const t of tops) {
    const s = 0.55 + r() * 0.2;
    out.push({ x: t.x + (r() - 0.5) * t.sx * 0.5, y: t.y + t.sy * 0.62, z: t.z + (r() - 0.5) * t.sz * 0.5, sx: t.sx * s, sy: t.sy * s, sz: t.sz * s });
  }
  // tint: lit top / darker belly, greyer and darker the worse the weather
  for (const p of out) {
    const h = clamp01((p.y - cloud.cy) / (cloud.ch * 1.25));
    const belly = 1 - wd.dark * 0.62 * (1 - 0.55 * h);
    p.shade = Math.max(0.2, belly * (0.93 + 0.07 * r()));
  }
  return out;
}

const CLOUD_NOISE = `
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnz(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float cfbm(vec3 p) { return vnz(p) * 0.56 + vnz(p * 2.07 + 5.2) * 0.29 + vnz(p * 4.3 + 11.7) * 0.15; }
`;
const CLOUD_VS = `
${CLOUD_NOISE}
uniform float uDisp;
varying vec3 vWP; varying vec3 vN0; varying vec3 vCol; varying float vFogDepth; varying float vH;
void main() {
  vec3 c = instanceMatrix[3].xyz;
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float nz = cfbm(position * 3.3 + c * 0.011);
  vec3 pos = position * (1.0 + (nz - 0.5) * uDisp);
  vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
  vWP = wp.xyz;
  vN0 = normalize(normal / sc);
  vH = position.y;
#ifdef USE_INSTANCING_COLOR
  vCol = instanceColor;
#else
  vCol = vec3(1.0);
#endif
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const CLOUD_FS = `
${CLOUD_NOISE}
uniform vec3 uSunDir, uSunCol, uTop, uBelly, fogColor, uHaze; uniform float fogDensity; uniform float uBump, uDark;
varying vec3 vWP; varying vec3 vN0; varying vec3 vCol; varying float vFogDepth; varying float vH;
void main() {
  vec3 V = normalize(cameraPosition - vWP);
  vec3 N = normalize(vN0);
  float dist = length(cameraPosition - vWP);
  float ndv0 = clamp(dot(N, V), 0.0, 1.0);
  float body = 0.5;
#ifdef BUMP
  {
    vec3 q = vWP * 0.042; float e = 0.45;
    float n0 = cfbm(q);
    vec3 g = vec3(n0 - cfbm(q + vec3(e, 0.0, 0.0)), n0 - cfbm(q + vec3(0.0, e, 0.0)), n0 - cfbm(q + vec3(0.0, 0.0, e)));
    N = normalize(N + g * uBump * (1.0 - smoothstep(600.0, 1700.0, dist)));
    body = n0;
  }
#endif
  float ndl = dot(N, uSunDir);
  float wrap = clamp((ndl + 0.8) / 1.8, 0.0, 1.0);
  float sky = N.y * 0.5 + 0.5;
  vec3 amb = mix(uBelly, uTop, 0.22 + 0.5 * sky);
  vec3 col = amb * 0.58 + uSunCol * (wrap * wrap * 0.20 * (1.0 - uDark * 0.75)) + uTop * (0.30 * ndv0 * (1.0 - uDark * 0.6));   // view-side fill so a back-lit cloud is not dark in the middle and bright on the rim
  float powder = 0.84 + 0.30 * smoothstep(0.25, 0.8, body);         // creases between lobes are darker
  col *= vCol * powder * 1.12 * mix(0.62, 1.0, smoothstep(0.0, 0.6, ndv0));   // limb is thinner / less lit: no glowing rim
  // soft silhouette (alpha-to-coverage with MSAA) and a dithered fade in front of the camera
  float alpha = smoothstep(0.0, 0.16, ndv0 + (body - 0.5) * 0.14);
  float nearK = smoothstep(25.0, 150.0, dist);
  float bay = fract(dot(gl_FragCoord.xy, vec2(0.7548776662, 0.5698402910)));
  if (nearK < bay) discard;
#if defined(BUMP) && !defined(A2C)
  if (alpha < 0.12 + 0.3 * bay) discard;
#endif
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uHaze, 0.6), clamp(fogF * 0.5, 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------------------------------------------------------
// Wisps: soft, ragged, alpha-blended camera-facing sprites scattered around the rim of every cloud (thin cloud edges, "steam").
// One instanced draw, depth-tested against the opaque cloud cores, never written to the depth buffer and re-sorted back-to-front
// a few times per second, so they blend correctly with each other and with the sea / glass / particles.
// ---------------------------------------------------------------------------------------------------------------------------
let WISP_TEX = null;
function wispTexture() {
  if (WISP_TEX) return WISP_TEX;
  const S = 128, cv = document.createElement("canvas"); cv.width = cv.height = S;
  const g = cv.getContext("2d"), img = g.createImageData(S, S), d = img.data;
  const h = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, v);
    const n = vn(x / 14 + 3.1, y / 14 + 7.7) * 0.55 + vn(x / 6 + 1.3, y / 6 + 2.9) * 0.3 + vn(x / 3 + 9.1, y / 3 + 4.4) * 0.15;
    let a = Math.max(0, 1 - r * (0.92 + (n - 0.5) * 0.9));
    a = a * a * (3 - 2 * a) * (0.45 + 0.9 * n);
    const lit = 0.74 + 0.26 * (0.5 - v * 0.5 - u * 0.2) + (n - 0.5) * 0.28;       // brighter toward the sun-ward (upper) side
    const o = (y * S + x) * 4;
    d[o] = d[o + 1] = d[o + 2] = Math.max(0, Math.min(255, lit * 255)); d[o + 3] = Math.max(0, Math.min(255, a * 255));
  }
  g.putImageData(img, 0, 0);
  WISP_TEX = new THREE.CanvasTexture(cv);
  WISP_TEX.colorSpace = THREE.SRGBColorSpace; WISP_TEX.generateMipmaps = true; WISP_TEX.minFilter = THREE.LinearMipmapLinearFilter; WISP_TEX.anisotropy = 4;
  return WISP_TEX;
}
const WISP_VS = `
attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSz;
varying vec2 vUv; varying vec4 vCol; varying float vFogDepth; varying float vDist;
void main() {
  vUv = uv; vCol = iCol;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float cs = cos(iSz.y), sn = sin(iSz.y);
  vec2 q = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs) * iSz.x;
  vec3 wp = iPos + right * q.x + up * q.y;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vFogDepth = -mv.z; vDist = length(cameraPosition - iPos);
  gl_Position = projectionMatrix * mv;
}`;
const WISP_FS = `
uniform sampler2D tW; uniform vec3 fogColor, uHaze; uniform float fogDensity; uniform float uDark;
varying vec2 vUv; varying vec4 vCol; varying float vFogDepth; varying float vDist;
void main() {
  vec4 t = texture2D(tW, vUv);
  float a = t.a * vCol.a * smoothstep(40.0, 260.0, vDist);      // fades out when the camera gets inside it
  if (a < 0.01) discard;
  gl_FragColor = vec4(t.rgb * vCol.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uHaze, 0.6), clamp(fogF * 0.5, 0.0, 1.0));
}`;
function buildWisps(cloud, idx, wd, env, k) {
  const r = rngFrom(0x51ed270b ^ Math.imul(idx + 7, 2246822519));
  const area = Math.sqrt(cloud.cw * cloud.cd);
  const n = Math.max(5, Math.min(34, Math.round(area / 14 * k)));
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, e = -0.25 + r() * 1.25, rad = 0.46 + r() * 0.32;
    const ce = Math.cos(e), up = Math.sin(e);
    const hN = Math.max(0, Math.min(1, up * 0.9 + 0.1));
    const size = Math.max(26, cloud.ch * (0.9 + r() * 0.9)) + area * 0.06;
    const shade = (0.50 + 0.26 * hN) * (1 - wd.dark * 0.55 * (1 - hN * 0.5));
    out.push({
      x: cloud.cx + Math.cos(a) * ce * cloud.cw * rad, y: cloud.cy + cloud.ch * (0.15 + 0.85 * up), z: cloud.cz + Math.sin(a) * ce * cloud.cd * rad,
      size, rot: r() * 6.28, cr: shade * (0.96 + env.sunCol.r * 0.04) * env.wisp.r, cg: shade * env.wisp.g, cb: Math.min(1, shade * 1.05) * env.wisp.b, alpha: 0.24 + r() * 0.26
    });
  }
  return out;
}
function createWisps(clouds, wd, env, k) {
  const per = clouds.map((c, i) => buildWisps(c, i, wd, env, k));
  let cap = 0; for (const l of per) cap += l.length;
  cap = Math.max(1, cap);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const aPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3), aCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), aSz = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
  for (const a of [aPos, aCol, aSz]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iPos", aPos); geo.setAttribute("iCol", aCol); geo.setAttribute("iSz", aSz);
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: WISP_VS, fragmentShader: WISP_FS, transparent: true, depthWrite: false, depthTest: true, fog: false,
    uniforms: { tW: { value: wispTexture() }, fogColor: { value: new THREE.Color(0x9ec8e6) }, fogDensity: { value: 0.00016 }, uDark: { value: wd.dark }, uHaze: HAZE }
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;
  const list = [], dist = new Float32Array(cap);
  let active = null;
  return {
    mesh, mat,
    /** active: Uint8Array of the cloud tiers (0 far .. 2 near). Sprites of far clouds are skipped. */
    resort(camPos, tierOf) {
      list.length = 0;
      for (let i = 0; i < per.length; i++) { if (tierOf[i] === 0 || tierOf[i] === 9) continue; for (const w of per[i]) list.push(w); }
      for (let i = 0; i < list.length; i++) { const w = list[i], dx = w.x - camPos.x, dy = w.y - camPos.y, dz = w.z - camPos.z; w._d = dx * dx + dy * dy + dz * dz; }
      list.sort((a, b) => b._d - a._d);
      const p = aPos.array, c = aCol.array, s = aSz.array;
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        p[i * 3] = w.x; p[i * 3 + 1] = w.y; p[i * 3 + 2] = w.z;
        c[i * 4] = w.cr; c[i * 4 + 1] = w.cg; c[i * 4 + 2] = w.cb; c[i * 4 + 3] = w.alpha;
        s[i * 2] = w.size; s[i * 2 + 1] = w.rot;
      }
      geo.instanceCount = list.length;
      aPos.needsUpdate = aCol.needsUpdate = aSz.needsUpdate = true;
    },
    syncFog(fog) { if (!fog) return; mat.uniforms.fogColor.value.copy(fog.color); mat.uniforms.fogDensity.value = fog.density; },
    dispose() { geo.dispose(); mat.dispose(); }
  };
}

function createCloudMaterial(wd, env, tier) {
  const defs = {};
  if (tier === 2) defs.BUMP = "";
  if (Q.aa) defs.A2C = "";
  const mat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, defines: defs, fog: false, transparent: false, depthWrite: true,
    alphaToCoverage: Boolean(Q.aa),
    uniforms: {
      uDisp: { value: tier === 0 ? 0.0 : tier === 1 ? 0.50 : 0.58 },
      uBump: { value: 4.0 }, uDark: { value: wd.dark },
      uSunDir: { value: env.sunDir }, uSunCol: { value: env.sunCol }, uTop: { value: env.top }, uBelly: { value: env.belly },
      fogColor: { value: new THREE.Color(0x9ec8e6) }, fogDensity: { value: 0.00016 }, uHaze: HAZE
    }
  });
  return mat;
}

function createCloudLayer(mapId, weatherId, wd, env, scene) {
  const clouds = getMapClouds(mapId, weatherId);
  const puffs = [];                 // flat list
  const first = new Int32Array(clouds.length), cnt = new Int32Array(clouds.length);
  for (let i = 0; i < clouds.length; i++) {
    first[i] = puffs.length;
    const list = buildPuffs(clouds[i], i, wd);
    cnt[i] = list.length;
    for (const p of list) puffs.push(p);
  }
  const total = puffs.length;
  const mats = new Float32Array(total * 16);
  const cols = new Float32Array(total * 3);
  for (let i = 0; i < total; i++) {
    const p = puffs[i], o = i * 16;
    mats[o] = p.sx; mats[o + 5] = p.sy; mats[o + 10] = p.sz; mats[o + 12] = p.x; mats[o + 13] = p.y; mats[o + 14] = p.z; mats[o + 15] = 1;
    cols[i * 3] = p.shade; cols[i * 3 + 1] = p.shade; cols[i * 3 + 2] = Math.min(1, p.shade * 1.03);
  }
  const matFar = createCloudMaterial(wd, env, 0), matMid = createCloudMaterial(wd, env, 1), matNear = createCloudMaterial(wd, env, 2);
  const mk = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, total));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, total) * 3), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    return m;
  };
  const tiers = [mk(GEO_FAR, matFar), mk(GEO_MID, matMid), mk(GEO_NEAR, matNear)];   // 0 far, 1 mid, 2 near
  const group = new THREE.Group();
  for (const t of tiers) group.add(t);
  const wispK = Q.cloudWisps || 0;
  const wisps = wispK > 0 ? createWisps(clouds, wd, env, wispK) : null;
  if (wisps) group.add(wisps.mesh);
  let wAcc = 99, wx = 1e9, wz = 1e9, wy = 1e9;
  const mats3 = [matFar, matMid, matNear];

  let lodScale = 1;
  const tierOf = new Uint8Array(clouds.length).fill(9);   // 9 = "unknown" -> forces the first upload
  let lastPx = 1e9, lastPz = 1e9, acc = 99;

  function copyInto(mesh, tier) {
    let n = 0;
    const ma = mesh.instanceMatrix.array, ca = mesh.instanceColor.array;
    for (let i = 0; i < clouds.length; i++) {
      if (tierOf[i] !== tier) continue;
      const a = first[i], c = cnt[i];
      ma.set(mats.subarray(a * 16, (a + c) * 16), n * 16);
      ca.set(cols.subarray(a * 3, (a + c) * 3), n * 3);
      n += c;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  return {
    group, clouds, puffCount: total,
    setLodScale(v) { if (v !== lodScale) { lodScale = v; acc = 99; } },
    /** fog colour/density follow the scene fog (weather changes it) */
    syncFog(fog) { if (!fog) return; for (const m of mats3) { m.uniforms.fogColor.value.copy(fog.color); m.uniforms.fogDensity.value = fog.density; } if (wisps) wisps.syncFog(fog); },
    /** re-partition near/mid/far clouds (cheap; call every frame, work happens ~2x per second) */
    updateLod(dt, camPos) {
      if (wisps) { wAcc += dt; if (wAcc > 0.3 || Math.hypot(camPos.x - wx, camPos.z - wz) > 120 || Math.abs(camPos.y - wy) > 60) { wAcc = 0; wx = camPos.x; wz = camPos.z; wy = camPos.y; wisps.resort(camPos, tierOf); } }
      acc += dt;
      if (acc < 0.5 && Math.abs(camPos.x - lastPx) < 250 && Math.abs(camPos.z - lastPz) < 250) return;
      acc = 0; lastPx = camPos.x; lastPz = camPos.z;
      let changed = false;
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        const d = Math.hypot(camPos.x - c.cx, camPos.y - c.cy, camPos.z - c.cz), sz = Math.max(c.cw, c.cd) * 0.6;
        const want = d < (1500 + sz) * lodScale ? 2 : d < (4800 + sz) * Math.max(lodScale, 0.5) ? 1 : 0;
        if (tierOf[i] !== want) { tierOf[i] = want; changed = true; }
      }
      if (!changed) return;
      for (let t = 0; t < 3; t++) copyInto(tiers[t], t);
      if (wisps) { wisps.resort(camPos, tierOf); wAcc = 0; }
    },
    dispose() { for (const t of tiers) t.dispose(); for (const m of mats3) m.dispose(); if (wisps) wisps.dispose(); }
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Rain: all motion in the vertex shader.
// ---------------------------------------------------------------------------------------------------------------------------
const RAIN_MAX = 3200;
function createRain() {
  const pos = new Float32Array(RAIN_MAX * 2 * 3);
  const end = new Float32Array(RAIN_MAX * 2);
  for (let i = 0; i < RAIN_MAX; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random();
    pos.set([x, y, z, x, y, z], i * 6);
    end[i * 2] = 0; end[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uFall: { value: new THREE.Vector3(2, -17, 1) },
      uDir: { value: new THREE.Vector3(0, -1, 0) }, uLen: { value: 1.2 }, uBox: { value: 100 }, uAlpha: { value: 0.4 },
      uColor: { value: new THREE.Color(0xcfe0f2) }
    },
    vertexShader: `
      uniform vec3 uCam; uniform float uTime; uniform vec3 uFall; uniform vec3 uDir; uniform float uLen; uniform float uBox; uniform float uAlpha;
      attribute float aEnd; varying float vA;
      void main() {
        vec3 p = position * uBox + uFall * uTime;
        p = mod(p - uCam, uBox) - 0.5 * uBox;                       // drop position relative to the camera, wrapped in a cube
        float e = max(max(abs(p.x), abs(p.y)), abs(p.z)) / uBox;     // 0 (centre) .. 0.5 (face)
        float edge = 1.0 - smoothstep(0.30, 0.5, e);
        float near = smoothstep(1.5, 9.0, length(p));                // no streaks glued to the lens
        vec3 q = p - uDir * (uLen * aEnd);                           // tail trails behind the relative motion
        vA = uAlpha * edge * near * (1.0 - 0.8 * aEnd);
        gl_Position = projectionMatrix * viewMatrix * vec4(q + uCam, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main() { gl_FragColor = vec4(uColor, vA); }`,
    transparent: true, depthWrite: false, fog: false
  });
  const mesh = new THREE.LineSegments(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;
  mesh.visible = false;
  return { mesh, geo, mat };
}

// ---------------------------------------------------------------------------------------------------------------------------
export function createWeatherFx(scene, hemi, sun, skyDome, opts = {}) {
  const toneK = Q.tone ? 1 : 0.88;   // no tone mapping renders brighter; keep storms/overcast as dark as on the higher presets
  const baseHemi = hemi.intensity * toneK, baseSun = sun.intensity * toneK;
  const rain = createRain();
  scene.add(rain.mesh);
  const boltGeo = new THREE.BufferGeometry();
  boltGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
  const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: 0xeaf2ff, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  bolt.frustumCulled = false; bolt.visible = false;
  scene.add(bolt);

  let wd = getWeatherDef("partly"), weatherId = "partly", mapId = "kursk_fields";
  let T = getTimeDef("noon"), timeId = "noon", hemiNow = baseHemi;                // time of day (catalog.js TIME_OF_DAY), separate from the weather
  const sunDir = new THREE.Vector3(800, 1400, 600).normalize(), glowDir = new THREE.Vector3();
  const RAIN_COL = new THREE.Color(0xcfe0f2);
  let layer = null, cloudEnv = null;
  let baseSky = new THREE.Color(0x7cb8e4), baseFog = new THREE.Color(0x9ec8e6), baseDensity = 0.00016, sunHex = 0xfffbeb;
  let skyT = new THREE.Color(), fogT = new THREE.Color();
  const cloudCol = new THREE.Color(0xdfe6ee), white = new THREE.Color(0xffffff);
  const tmpC = new THREE.Color();

  let quality = 1;   // 0..1, lowered by the renderer's adaptive-resolution governor
  let inK = 0, flash = 0, flashQ = [], nextBolt = 6, tAcc = 0, boltLife = 0;
  const camPrev = new THREE.Vector3(), camVel = new THREE.Vector3();
  let camInit = false, audAcc = 0, lastRainLvl = -1;

  // the map's own palette (noon) blended with the palette of the hour: T.mapK = 1 keeps the map untouched, 0 uses the hour's colours only
  const blendHex = (hourHex, mapHex) => (hourHex == null ? new THREE.Color(mapHex) : new THREE.Color(hourHex).lerp(new THREE.Color(mapHex), T.mapK));
  function apply(mapDef, weatherIdIn, timeIdIn) {
    weatherId = weatherIdIn || "partly";
    wd = getWeatherDef(weatherId);
    T = getTimeDef(timeIdIn || "noon"); timeId = T.id;
    mapId = mapDef.id;
    baseSky = blendHex(T.sky, mapDef.skyColor || 0x7cb8e4);
    baseFog = blendHex(T.fog, mapDef.fogColor || 0x9ec8e6);
    baseDensity = (mapDef.fogDensity || 0.00016) * (T.fogK || 1);
    const sunC = blendHex(T.sunCol, mapDef.sunColor || 0xfffbeb);
    sunHex = sunC.getHex();

    // key light: the sun by day, the moon at night (one directional light; its direction also drives the sky disc, the cloud lighting and the water glints)
    sunDir.set(T.sun[0], T.sun[1], T.sun[2]).normalize();
    glowDir.set(...(T.glowDir || T.sun)).normalize();
    sun.position.copy(sunDir).multiplyScalar(1720);
    sun.color.copy(sunC);
    hemi.color.setHex(T.skyCol != null ? T.skyCol : 0xe0f2fe);
    const groundHex = mapDef.biome === "desert" ? 0x8c734b : mapDef.biome === "arctic" ? 0x7b90a6 : mapDef.biome === "ocean" ? 0x1e4d6b : 0x3b4d38;
    hemi.groundColor.setHex(groundHex).multiplyScalar(T.gnd == null ? 1 : T.gnd);

    // the grey of overcast / rain belongs to the hour too: a grey sky at midnight is nearly black, at sunset it keeps a warm cast
    const greySky = new THREE.Color(wd.id === "storm" ? 0x39434e : 0x76818e).multiplyScalar(T.grey);
    const greyFog = new THREE.Color(wd.id === "storm" ? 0x4a5560 : 0x8a95a1).multiplyScalar(T.grey);
    if (T.mapK < 1) { const warm = new THREE.Color(T.fog); greySky.lerp(warm.clone().multiplyScalar(0.6), 0.25); greyFog.lerp(warm, 0.25); }
    skyT = baseSky.clone().lerp(greySky, wd.dark * 0.9);
    fogT = baseFog.clone().lerp(greyFog, wd.dark * 0.85);
    cloudCol.set(0xe3e9f0).multiply(new THREE.Color(T.cloudTop)).lerp(greyFog, wd.dark * 0.7);
    scene.background = skyT.clone();
    skyDome.setColors(skyT.getHex(), fogT.getHex(), sunHex, greySky.getHex(), wd.dark * 0.9, T.deep != null ? T.deep : 0x24569a);
    if (skyDome.setTime) skyDome.setTime(sunDir, glowDir, T.glow, T.glowK * (1 - wd.dark * 0.85), T.moon, T.stars);
    skyDome.setWeather(wd.sun, cloudCol, 0);
    hemiNow = baseHemi * wd.light * T.amb;
    hemi.intensity = hemiNow;
    sun.intensity = baseSun * wd.light * (0.35 + 0.65 * wd.sun) * T.light;

    // unlit effects (smoke, spray, foam, rain): as bright as the light around them
    FX_LIGHT.value.setRGB(1, 1, 1).lerp(new THREE.Color(T.skyCol != null ? T.skyCol : 0xffffff), 0.30 * (1 - T.mapK)).multiplyScalar(T.fx * (1 - wd.dark * 0.18 * (1 - T.mapK)));
    rain.mat.uniforms.uColor.value.copy(RAIN_COL).multiplyScalar(Math.max(0.32, Math.min(1, T.fx * 1.15)));
    HAZE.value.setHex(T.haze).lerp(greyFog, wd.dark * 0.5 * (1 - T.mapK));
    if (opts.setExposure) opts.setExposure(T.exp || 1);
    if (opts.onTime) opts.onTime(T, sunDir, wd);

    if (layer) { scene.remove(layer.group); layer.dispose(); }
    {
      const sdir = sunDir.clone();
      const scol = sunC.clone().multiplyScalar(1.0 - wd.dark * 0.35);
      const top = new THREE.Color(0xffffff).multiply(new THREE.Color(T.cloudTop)).lerp(cloudCol, wd.dark * 0.8);
      const belly = new THREE.Color(T.cloudBelly).lerp(new THREE.Color(0x4a5560).multiplyScalar(T.grey), wd.dark * 0.85);
      const wisp = new THREE.Color(T.cloudTop).lerp(new THREE.Color(1, 1, 1).multiplyScalar(T.grey), wd.dark * 0.5);
      cloudEnv = { sunDir: sdir, sunCol: scol, top, belly, wisp };
    }
    layer = createCloudLayer(mapId, weatherId, wd, cloudEnv, scene);
    layer.setLodScale(Q.cloudNear * (0.55 + 0.45 * quality));
    scene.add(layer.group);

    rain.mesh.visible = wd.rain > 0;
    rain.geo.setDrawRange(0, Math.round(RAIN_MAX * wd.rain * Q.rain * (0.4 + 0.6 * quality)) * 2);
    flash = 0; flashQ.length = 0; nextBolt = 5 + Math.random() * 6; boltLife = 0; bolt.visible = false;
    inK = 0; camInit = false;
    applyFog(0);
  }

  function applyFog(flashK) {
    const dens = baseDensity * wd.fog + inK * 0.0068;
    const col = tmpC.copy(fogT).lerp(cloudCol, inK).lerp(white, flashK * 0.5);
    if (!scene.fog || !scene.fog.isFogExp2) scene.fog = new THREE.FogExp2(col.getHex(), dens);
    scene.fog.color.copy(col);
    scene.fog.density = dens;
  }

  function strike(camPos) {
    const a = Math.random() * Math.PI * 2, d = 700 + Math.random() * 2600;
    const x = camPos.x + Math.cos(a) * d, z = camPos.z + Math.sin(a) * d;
    const top = 900 + Math.random() * 500;
    const gy = opts.groundAt ? opts.groundAt(x, z) : 0;
    const arr = boltGeo.attributes.position.array;
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const jag = (i === 0 || i === 13) ? 0 : (Math.random() - 0.5) * 90 * Math.sin(Math.PI * t);
      arr[i * 3] = x + jag; arr[i * 3 + 1] = top + (gy - top) * t; arr[i * 3 + 2] = z + (Math.random() - 0.5) * 60 * Math.sin(Math.PI * t);
    }
    boltGeo.attributes.position.needsUpdate = true;
    boltGeo.computeBoundingSphere();
    bolt.visible = true; boltLife = 0.28;
    flashQ.push(0, 0.11, 0.2);                                   // main stroke + two flickers (times from now)
    if (opts.onThunder) opts.onThunder(clamp01(1.15 - d / 3600), d / 650);   // level, delay in s (sound travels "fast" for gameplay's sake)
  }

  /** per frame (flight only). camera: THREE.Camera, dt seconds */
  function update(dt, camera) {
    const cp = camera.position;
    if (!camInit) { camPrev.copy(cp); camVel.set(0, 0, 0); camInit = true; }
    else if (dt > 0) {
      const k = Math.min(1, dt * 6);
      camVel.x += ((cp.x - camPrev.x) / dt - camVel.x) * k;
      camVel.y += ((cp.y - camPrev.y) / dt - camVel.y) * k;
      camVel.z += ((cp.z - camPrev.z) / dt - camVel.z) * k;
      camPrev.copy(cp);
    }
    tAcc += dt;

    if (layer) { layer.updateLod(dt, cp); layer.syncFog(scene.fog); }

    // inside / right next to a cloud: white/grey fog proportional to how deep in the (round) cloud the camera is. Smooth in both
    // directions and quick to clear, so it is gone ~0.3 s after leaving.
    let target = 0;
    if (layer) {
      const cl = layer.clouds;
      if (cp.y > cl.minY - 20 && cp.y < cl.maxY + 20) {
        for (let i = 0; i < cl.length; i++) {
          const c = cl[i];
          const dx = (cp.x - c.cx) / (c.cw * 0.5), dz = (cp.z - c.cz) / (c.cd * 0.5);
          const h2 = dx * dx + dz * dz;
          if (h2 > 1.7) continue;
          const dy = (cp.y - (c.cy + c.ch * 0.45)) / (c.ch * 0.95);
          const d = Math.sqrt(h2 + dy * dy);
          const k = 1 - smooth(0.62, 0.98, d);
          if (k > target) { target = k; if (k >= 1) break; }
        }
      }
    }
    inK += (target - inK) * Math.min(1, dt * 8);
    if (inK < 0.003) inK = 0;

    // lightning
    let flashK = 0;
    if (wd.bolt) {
      nextBolt -= dt;
      if (nextBolt <= 0) { nextBolt = 4 + Math.random() * 11; strike(cp); }
    }
    if (flashQ.length) {
      for (let i = flashQ.length - 1; i >= 0; i--) { flashQ[i] -= dt; if (flashQ[i] <= 0) { flash = 1; flashQ.splice(i, 1); } }
    }
    if (flash > 0) { flashK = flash; flash = Math.max(0, flash - dt * 5.5); }
    if (boltLife > 0) { boltLife -= dt; bolt.material.opacity = clamp01(boltLife / 0.28) * (0.55 + 0.45 * Math.sin(tAcc * 90)); if (boltLife <= 0) bolt.visible = false; }

    if (inK > 0 || flashK > 0 || wd.fog !== 1) applyFog(flashK);
    hemi.intensity = hemiNow + flashK * 2.4;
    skyDome.setWeather(wd.sun, tmpC.copy(cloudCol).lerp(white, flashK * 0.8), Math.max(inK, flashK * 0.55));

    // rain
    let level = 0;
    if (wd.rain > 0) {
      const alt = 1 - smooth(1500, 2300, cp.y);                  // above the layer you are above the rain
      level = wd.rain * alt;
      const u = rain.mat.uniforms;
      u.uCam.value.copy(cp);
      u.uTime.value = tAcc;
      const fx = wd.id === "storm" ? 5 : 2, fy = wd.id === "storm" ? -20 : -16, fz = wd.id === "storm" ? 3 : 1;
      u.uFall.value.set(fx, fy, fz);
      const rx = fx - camVel.x, ry = fy - camVel.y, rz = fz - camVel.z;
      const rl = Math.hypot(rx, ry, rz) || 1;
      u.uDir.value.set(rx / rl, ry / rl, rz / rl);
      // fairness: with fewer drops (lower graphics) each streak is brighter/longer, so the rain veils the view about as much as on High
      const frac = Math.max(0.15, Q.rain * (0.4 + 0.6 * quality)), boost = Math.min(2.2, 1 / Math.sqrt(frac));
      u.uLen.value = Math.max(0.55, Math.min(9, rl * 0.034)) * (1 + 0.45 * (boost - 1));
      u.uBox.value = 110;
      u.uAlpha.value = Math.min(0.85, (0.20 + 0.28 * wd.rain) * boost);
      rain.mesh.visible = level > 0.02;
    }
    audAcc += dt;
    if (audAcc > 0.25 && opts.onRain) { audAcc = 0; const lv = Math.round(level * 20) / 20; if (lv !== lastRainLvl) { lastRainLvl = lv; opts.onRain(lv); } }
  }

  function setQuality(q) {
    quality = clamp01(q);
    rain.geo.setDrawRange(0, Math.round(RAIN_MAX * wd.rain * Q.rain * (0.4 + 0.6 * quality)) * 2);
    if (layer) layer.setLodScale(Q.cloudNear * (0.55 + 0.45 * quality));
  }

  function dispose() {
    if (layer) { scene.remove(layer.group); layer.dispose(); layer = null; }
    scene.remove(rain.mesh); rain.geo.dispose(); rain.mat.dispose();
    scene.remove(bolt); boltGeo.dispose(); bolt.material.dispose();
  }

  return {
    apply, update, dispose, setQuality,
    get weatherId() { return weatherId; },
    get timeId() { return timeId; },
    get info() { return { weather: weatherId, time: timeId, clouds: layer ? layer.clouds.length : 0, puffs: layer ? layer.puffCount : 0, inCloud: inK }; }
  };
}
