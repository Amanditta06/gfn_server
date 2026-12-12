// HEAVY AIR — soft billboard particles, jet afterburner plumes and the transonic (Prandtl-Glauert) condensation cone.
// Everything here is shader-driven: no cubes, no hard edges. Smoke uses normal blending (sorted back-to-front), fire / glow / flames use
// additive blending (order independent), so overlapping translucent effects no longer hide each other.
import * as THREE from "three";

export const FXT = { uTime: { value: 0 } };           // shared clock for the flame / vapour shaders
// light on the UNLIT smoke / spray / foam: white by day, set by the time of day (weatherFx.js) so smoke does not glow in the dark. Fire stays self-lit.
export const FX_LIGHT = { value: new THREE.Color(1, 1, 1) };
export function setFxTime(t) { FXT.uTime.value = t; }

// ---------- tileable noise texture (R = broad billows, G = finer detail) ----------
let _noiseTex = null;
export function noiseTexture() {
  if (_noiseTex) return _noiseTex;
  const N = 128, cv = document.createElement("canvas"); cv.width = cv.height = N;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(N, N);
  let seed = 1337; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const lattice = (G) => { const a = new Float32Array(G * G); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const vnoise = (a, G, x, y) => {                      // periodic value noise
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const g = (i, j) => a[((j % G + G) % G) * G + ((i % G + G) % G)];
    const v0 = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * sx, v1 = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * sx;
    return v0 + (v1 - v0) * sy;
  };
  const L = [lattice(4), lattice(8), lattice(16), lattice(32)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const f = (G, i) => vnoise(L[i], G, u * G, v * G);
    const r = f(4, 0) * 0.5 + f(8, 1) * 0.3 + f(16, 2) * 0.2;
    const g = f(8, 1) * 0.35 + f(16, 2) * 0.35 + f(32, 3) * 0.3;
    const o = (y * N + x) * 4;
    img.data[o] = Math.max(0, Math.min(255, r * 255)); img.data[o + 1] = Math.max(0, Math.min(255, g * 255)); img.data[o + 2] = 128; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  _noiseTex = t; return t;
}

/** Glow blending: mostly additive but still darkens what is behind it a little (pure additive vanishes over a bright sky).
 *  The shader outputs premultiplied colour and an alpha that is ~half of its coverage. */
function glowBlend(mat) {
  mat.blending = THREE.CustomBlending; mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.OneFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
}

// ---------- soft billboard particles ----------
const P_VS = `
attribute vec3 instCol; attribute vec4 instP;       // instP: x alpha, y age fraction, z seed, w spin
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vAge; varying float vSeed; varying float vDepth; varying float vSc;
uniform float uGrowK;
void main() {
  vec4 c = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sc = length(instanceMatrix[0].xyz) * uGrowK;
  vec4 mv = viewMatrix * vec4(c.xyz, 1.0);
  float ang = instP.z * 6.2832 + instP.y * instP.w;
  float cs = cos(ang), sn = sin(ang);
  vec2 q = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs);
  vUv = q * 2.0;
  mv.xy += q * sc;
  vCol = instCol; vA = instP.x; vAge = instP.y; vSeed = instP.z; vDepth = -mv.z; vSc = sc;
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_FS = `
uniform sampler2D tNZ; uniform vec3 uLight;
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vAge; varying float vSeed; varying float vDepth; varying float vSc;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 p = vUv * 0.5 + 0.5;
  float n1 = texture2D(tNZ, p * 0.8 + vSeed * 7.3).r;
  float n2 = texture2D(tNZ, p * 2.1 - vSeed * 3.1 + vAge * 0.12).g;
  float n = n1 * 0.62 + n2 * 0.38;
  float edge = r + (n - 0.5) * 0.62;
  float a = 1.0 - smoothstep(0.18, 0.98, edge);
  a *= a * (0.55 + 0.75 * n);
  float fin = smoothstep(0.0, 0.07, vAge);                              // no pop-in
  float nf = smoothstep(vSc * 0.35, vSc * 1.2 + 2.0, vDepth);           // dissolve when the camera is inside a puff
  float light = 0.5 + 0.5 * dot(normalize(vUv + 1e-4), vec2(-0.45, 0.8)) * (1.0 - r * 0.5);
  vec3 col = vCol * (0.70 + 0.34 * n) * (0.84 + 0.30 * light) * uLight;
  gl_FragColor = vec4(col, clamp(a * vA * fin * nf, 0.0, 1.0));
}`;

const FIRE_FS = `
uniform sampler2D tNZ;
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vAge; varying float vSeed; varying float vDepth; varying float vSc;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 p = vUv * 0.5 + 0.5;
  float n1 = texture2D(tNZ, p * 0.9 + vSeed * 5.1 + vec2(0.0, vAge * 0.8)).r;
  float n2 = texture2D(tNZ, p * 2.3 - vSeed * 2.7 - vec2(0.0, vAge * 1.6)).g;
  float n = n1 * 0.6 + n2 * 0.4;
  float edge = r + (n - 0.5) * 0.7;
  float body = 1.0 - smoothstep(0.1, 0.95, edge);
  float core = 1.0 - smoothstep(0.0, 0.55, edge);
  float heat = core * (1.0 - vAge * 0.85);
  vec3 hot = mix(vCol * vec3(1.0, 0.62, 0.30), vec3(1.0, 0.97, 0.80), heat * heat);
  hot = mix(hot, vec3(0.55, 0.12, 0.03), smoothstep(0.55, 1.0, vAge));      // cooling embers
  float nf = smoothstep(vSc * 0.3, vSc * 1.1 + 1.5, vDepth);
  float a = body * body * (0.6 + 0.8 * n) * vA * nf;
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(hot * (0.8 + 1.3 * heat) * a, a * 0.5);
}`;

/** Two instanced billboard layers: smoke (normal blending, sorted) and fire (additive). */
export function createParticleRenderer(scene, maxN) {
  const tNZ = noiseTexture();
  const layers = [];
  for (let k = 0; k < 2; k++) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const col = new THREE.InstancedBufferAttribute(new Float32Array(maxN * 3), 3); col.setUsage(THREE.DynamicDrawUsage);
    const prm = new THREE.InstancedBufferAttribute(new Float32Array(maxN * 4), 4); prm.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("instCol", col); geo.setAttribute("instP", prm);
    const mat = new THREE.ShaderMaterial({
      vertexShader: P_VS, fragmentShader: k === 0 ? SMOKE_FS : FIRE_FS,
      uniforms: { tNZ: { value: tNZ }, uGrowK: { value: k === 0 ? 1.55 : 1.35 }, uLight: FX_LIGHT },
      transparent: true, depthWrite: false, fog: false
    });
    if (k === 0) mat.blending = THREE.NormalBlending; else glowBlend(mat);
    const mesh = new THREE.InstancedMesh(geo, mat, maxN);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = k === 0 ? 20 : 21;
    scene.add(mesh);
    layers.push({ mesh, col, prm, ord: [], d: new Float32Array(maxN) });
  }
  const M = new THREE.Matrix4();
  function flush(pool, camera) {
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    layers[0].ord.length = 0; layers[1].ord.length = 0;
    for (let i = 0; i < pool.length; i++) {
      const pt = pool[i];
      if (!pt.active) continue;
      const L = layers[pt.kind ? 1 : 0];
      const dx = pt.x - cx, dy = pt.y - cy, dz = pt.z - cz;
      L.d[i] = dx * dx + dy * dy + dz * dz;
      L.ord.push(i);
    }
    for (const L of layers) {
      L.ord.sort((a, b) => L.d[b] - L.d[a]);
      let n = 0;
      for (let k = 0; k < L.ord.length; k++) {
        const pt = pool[L.ord[k]];
        M.makeScale(pt.scale, pt.scale, pt.scale); M.setPosition(pt.x, pt.y, pt.z);
        L.mesh.setMatrixAt(n, M);
        L.col.setXYZ(n, pt.r, pt.g, pt.b);
        L.prm.setXYZW(n, pt.alpha, pt.age / pt.life, pt.seed, pt.spin);
        n++;
      }
      L.mesh.count = n;
      L.mesh.instanceMatrix.needsUpdate = true; L.col.needsUpdate = true; L.prm.needsUpdate = true;
    }
  }
  function clear() { for (const L of layers) L.mesh.count = 0; }
  return { flush, clear };
}

// ---------- jet exhaust plume (afterburner / dry thrust) ----------
// Plume axis is -Z (behind the nozzle); length 1 = ~3 model units. Additive: overlapping flames just add up.
const AB_VS = `
varying vec3 vN; varying vec3 vV; varying vec2 vT;
void main() {
  vT = uv;                                                    // x: angle 0..1, y: 0 at nozzle .. 1 at tip
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const AB_FS = `
uniform float uTime; uniform float uPow; uniform float uCore; uniform vec3 uHot; uniform vec3 uCool; uniform float uSeed; uniform float uDiam;
varying vec3 vN; varying vec3 vV; varying vec2 vT;
float h(float x) { return fract(sin(x * 127.1 + uSeed * 31.7) * 43758.5453); }
float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
void main() {
  float t = vT.y;
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  float turb = vn(t * 9.0 - uTime * 26.0 + vT.x * 14.0) * 0.55 + vn(t * 21.0 - uTime * 41.0 - vT.x * 23.0) * 0.45;
  // shock diamonds: bright cells that shorten / fade down the plume, strongest at full power
  float cells = pow(abs(sin(t * 3.14159 * 6.0 + 0.6 + 0.35 * sin(uTime * 7.0))), 5.0) * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.35, 0.8, t));
  float tip = 1.0 - smoothstep(0.55, 1.0, t + (turb - 0.5) * 0.35);
  float root = smoothstep(0.0, 0.05, t);
  float fres = pow(ndv, 1.25);                                  // edges thin out: soft, see-through rim
  float inten = tip * (0.55 + 0.7 * turb) * (0.35 + 0.65 * fres) * root;
  inten += cells * 0.9 * uPow * fres;
  vec3 col = mix(uHot, uCool, smoothstep(0.0, 0.7, t + (1.0 - uCore) * 0.25));
  col = mix(col, vec3(1.0, 0.98, 0.9), uCore * (1.0 - smoothstep(0.0, 0.34, t)) * fres);
  col += vec3(1.0, 0.9, 0.7) * cells * 0.6 * uPow;
  float a = clamp(inten * uPow * (0.55 + 0.45 * uCore) * 2.3, 0.0, 1.0);
  gl_FragColor = vec4(col * (0.6 + 1.0 * inten) * a, a * 0.5);
}`;

function plumeGeometry() {
  // lathe profile: nozzle radius -> slight bloom -> shock-cell necking -> tapered tip
  const pts = [], N = 24;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const rad = (0.36 + 0.10 * Math.sin(t * Math.PI * 1.0) + 0.04 * Math.sin(t * Math.PI * 6.0)) * Math.pow(1 - t, 0.62) + 0.01;
    pts.push(new THREE.Vector2(rad, t * 3.4));
  }
  const g = new THREE.LatheGeometry(pts, 14);
  g.rotateX(-Math.PI * 0.5);                                    // axis Y (0..3.4) -> -Z
  return g;
}
let _plumeGeo = null;

export function buildExhaustPlume(x, y, z, blue = false, scale = 1) {
  if (!_plumeGeo) _plumeGeo = plumeGeometry();
  const g = new THREE.Group(); g.position.set(x, y, z);
  const mk = (core, sMul, hot, cool, seed) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: AB_VS, fragmentShader: AB_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: FXT.uTime, uPow: { value: 1 }, uCore: { value: core }, uHot: { value: new THREE.Color(hot) }, uCool: { value: new THREE.Color(cool) }, uSeed: { value: seed }, uDiam: { value: 1 } }
    });
    glowBlend(m);
    const mesh = new THREE.Mesh(_plumeGeo, m);
    mesh.scale.setScalar(scale * sMul); mesh.renderOrder = core > 0.5 ? 23 : 22; mesh.frustumCulled = false;
    return mesh;
  };
  const outer = mk(0.0, 1.0, blue ? 0xff9a3a : 0xffa030, blue ? 0xb42a0a : 0xc2200a, Math.random() * 9);
  const inner = mk(1.0, 0.56, blue ? 0xe6f2ff : 0xfff0b0, blue ? 0xffa850 : 0xff8a1e, Math.random() * 9);   // modern engines: whiter, slightly bluish hot core
  g.add(outer, inner);
  g.userData.plume = { outer, inner, base: scale };
  g.visible = false;
  return g;
}

/** power 0..1 (dry thrust vs afterburner), len / rad scale multipliers */
export function setExhaustPlume(g, power, lenScale, radScale) {
  const P = g.userData.plume; if (!P) return;
  P.outer.material.uniforms.uPow.value = power;
  P.inner.material.uniforms.uPow.value = Math.min(1, power * 1.15);
  P.outer.scale.set(P.base * radScale, P.base * radScale, P.base * lenScale);
  P.inner.scale.set(P.base * 0.56 * radScale, P.base * 0.56 * radScale, P.base * 0.56 * lenScale);
}

// ---------- transonic condensation cone ----------
const VP_VS = `
varying vec3 vN; varying vec3 vV; varying vec2 vT;
void main() {
  vT = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const VP_FS = `
uniform sampler2D tNZ; uniform float uTime; uniform float uI;
varying vec3 vN; varying vec3 vV; varying vec2 vT;
void main() {
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  float t = 1.0 - vT.y;                                      // 0 = apex (forward) .. 1 = base (aft)
  // flow-stretched noise: streaks running along the cone, drifting aft
  vec2 q = vec2(vT.x * 4.0, t * 0.9 - uTime * 1.1);
  float n = texture2D(tNZ, q).r * 0.55 + texture2D(tNZ, q * vec2(2.3, 1.7) + vec2(0.37, -uTime * 2.1)).g * 0.45;
  float vol = pow(1.0 - ndv, 0.85);                          // volume: dense toward the silhouette, thin where we look straight through
  float axial = smoothstep(0.10, 0.50, t) * (1.0 - smoothstep(0.86, 1.0, t));
  float ring = exp(-pow((t - 0.62) * 4.2, 2.0));            // the condensation is densest in a band just behind the shock
  float dens = (0.55 + 1.0 * ring) * axial * (0.25 + 0.95 * vol) * (0.55 + 1.0 * n);
  float a = uI * dens * 1.15;
  a *= smoothstep(0.10, 0.40, n + 0.45 * ring);             // tears the sheet into wisps
  vec3 col = mix(vec3(0.74, 0.80, 0.90), vec3(1.0), 0.35 + 0.5 * n * ring);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.93));
}`;
let _vaporGeo = null;
export function buildVaporCone(scale = 1) {
  if (!_vaporGeo) {
    // open cone: apex forward (+Z), widening aft; slightly curved (Mach-cone / Prandtl-Glauert sheet) with a wider trailing skirt
    const pts = [], N = 20;
    for (let i = 0; i <= N; i++) { const t = i / N; pts.push(new THREE.Vector2(0.001 + 5.4 * Math.pow(1 - t, 0.85), -4.2 + t * 8.4)); }   // base (aft) first, apex last: outward-facing normals
    _vaporGeo = new THREE.LatheGeometry(pts, 28);
    _vaporGeo.rotateX(Math.PI * 0.5);                          // axis Y -> Z (apex +Z)
  }
  const mk = (side, order) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: VP_VS, fragmentShader: VP_FS, transparent: true, depthWrite: false, side, fog: false,
      uniforms: { tNZ: { value: noiseTexture() }, uTime: FXT.uTime, uI: { value: 0 } }
    });
    const mesh = new THREE.Mesh(_vaporGeo, m); mesh.renderOrder = order; mesh.frustumCulled = false; mesh.scale.setScalar(scale);
    return mesh;
  };
  const back = mk(THREE.BackSide, 18), front = mk(THREE.FrontSide, 19);     // far wall first, near wall second: correct blend order inside one cone
  const g = new THREE.Group(); g.add(back, front);
  g.position.set(0, 0.1, -0.4); g.visible = false;
  return { group: g, setIntensity(v) { back.material.uniforms.uI.value = v * 0.7; front.material.uniforms.uI.value = v; } };
}
