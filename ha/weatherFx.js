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
import { getMapClouds, getWeatherDef } from "./catalog.js";
import { Q } from "./quality.js";

function rngFrom(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const GEO_NEAR = new THREE.IcosahedronGeometry(1, 2);   // 320 tris, smooth normals
const GEO_FAR = new THREE.IcosahedronGeometry(1, 1);    //  80 tris

// ---------------------------------------------------------------------------------------------------------------------------
// Cloud geometry: every volume of the shared list becomes a heap of overlapping spheres (flat-ish bottom, domed top).
// ---------------------------------------------------------------------------------------------------------------------------
function buildPuffs(cloud, idx, wd) {
  const r = rngFrom(0x9e3779b1 ^ Math.imul(idx + 1, 2654435761));
  const area = Math.sqrt(cloud.cw * cloud.cd);
  const n = Math.max(5, Math.min(15, Math.round(area / 32)));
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

function createCloudLayer(mapId, weatherId, wd) {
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
  // emissive keeps shadow sides readable (clouds scatter light); less of it in a dark storm
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: new THREE.Color(0x66727f).multiplyScalar(1 - wd.dark * 0.78) });
  const mk = (geo) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, total));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, total) * 3), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    return m;
  };
  const near = mk(GEO_NEAR), far = mk(GEO_FAR);
  const group = new THREE.Group();
  group.add(far, near);

  let lodScale = 1;
  const isNear = new Uint8Array(clouds.length).fill(2);   // 2 = "unknown" -> forces the first upload
  let lastPx = 1e9, lastPz = 1e9, acc = 99;

  function copyInto(mesh, wantNear) {
    let n = 0;
    const ma = mesh.instanceMatrix.array, ca = mesh.instanceColor.array;
    for (let i = 0; i < clouds.length; i++) {
      if ((isNear[i] === 1) !== wantNear) continue;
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
    /** re-partition near/far clouds (cheap; call every frame, work happens ~2x per second) */
    updateLod(dt, camPos) {
      acc += dt;
      if (acc < 0.5 && Math.abs(camPos.x - lastPx) < 250 && Math.abs(camPos.z - lastPz) < 250) return;
      acc = 0; lastPx = camPos.x; lastPz = camPos.z;
      let changed = false;
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        const d = Math.hypot(camPos.x - c.cx, camPos.y - c.cy, camPos.z - c.cz);
        const want = d < (1500 + Math.max(c.cw, c.cd) * 0.6) * lodScale ? 1 : 0;
        if (isNear[i] !== want) { isNear[i] = want; changed = true; }
      }
      if (!changed) return;
      copyInto(near, true);
      copyInto(far, false);
    },
    dispose() { near.dispose(); far.dispose(); mat.dispose(); }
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
  let layer = null;
  let baseSky = new THREE.Color(0x7cb8e4), baseFog = new THREE.Color(0x9ec8e6), baseDensity = 0.00016, sunHex = 0xfffbeb;
  let skyT = new THREE.Color(), fogT = new THREE.Color();
  const cloudCol = new THREE.Color(0xdfe6ee), white = new THREE.Color(0xffffff);
  const tmpC = new THREE.Color();

  let quality = 1;   // 0..1, lowered by the renderer's adaptive-resolution governor
  let inK = 0, flash = 0, flashQ = [], nextBolt = 6, tAcc = 0, boltLife = 0;
  const camPrev = new THREE.Vector3(), camVel = new THREE.Vector3();
  let camInit = false, audAcc = 0, lastRainLvl = -1;

  function apply(mapDef, weatherIdIn) {
    weatherId = weatherIdIn || "partly";
    wd = getWeatherDef(weatherId);
    mapId = mapDef.id;
    baseSky = new THREE.Color(mapDef.skyColor || 0x7cb8e4);
    baseFog = new THREE.Color(mapDef.fogColor || 0x9ec8e6);
    baseDensity = mapDef.fogDensity || 0.00016;
    sunHex = mapDef.sunColor || 0xfffbeb;

    const greySky = new THREE.Color(wd.id === "storm" ? 0x39434e : 0x76818e);
    const greyFog = new THREE.Color(wd.id === "storm" ? 0x4a5560 : 0x8a95a1);
    skyT = baseSky.clone().lerp(greySky, wd.dark * 0.9);
    fogT = baseFog.clone().lerp(greyFog, wd.dark * 0.85);
    cloudCol.set(0xe3e9f0).lerp(greyFog, wd.dark * 0.7);
    scene.background = skyT.clone();
    skyDome.setColors(skyT.getHex(), fogT.getHex(), sunHex, greySky.getHex(), wd.dark * 0.9);
    skyDome.setWeather(wd.sun, cloudCol, 0);
    hemi.intensity = baseHemi * wd.light;
    sun.intensity = baseSun * wd.light * (0.35 + 0.65 * wd.sun);

    if (layer) { scene.remove(layer.group); layer.dispose(); }
    layer = createCloudLayer(mapId, weatherId, wd);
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

    if (layer) layer.updateLod(dt, cp);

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
    if (wd.light < 1 || flashK > 0) hemi.intensity = baseHemi * wd.light + flashK * 2.4;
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
    get info() { return { weather: weatherId, clouds: layer ? layer.clouds.length : 0, puffs: layer ? layer.puffCount : 0, inCloud: inK }; }
  };
}
