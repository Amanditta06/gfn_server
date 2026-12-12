// =========================================================================
// ha/shaderBoost.js — HEAVY AIR lightweight "anti-flat" look (client only)
//  1) Lit-material tweak (all Lambert/Phong): top/bottom shading + cool rim light — a few ALU ops per pixel
//  2) Gradient sky dome with sun glow (one mesh, one draw call)
//  3) Soft blob shadows under aircraft (pooled quads, one shared geometry/texture)
//  4) Filmic tone mapping
// No shadow maps, no post-processing, no extra render targets.
// =========================================================================
import * as THREE from "three";

let shadersPatched = false;

/** Must run before the first material is compiled. */
export function patchLitShaders() {
  if (shadersPatched) return;
  shadersPatched = true;

  const boost = `
	{
		vec3 hbViewDir = normalize( vViewPosition );
		float hbNdv = saturate( dot( normal, hbViewDir ) );
		float hbUp = inverseTransformDirection( normal, viewMatrix ).y;
		outgoingLight *= mix( 0.84, 1.07, hbUp * 0.5 + 0.5 );
		// the cool rim follows the sky light (bright by day, a faint blue at night) instead of glowing the same at every hour
		vec3 hbRim = vec3( 0.075, 0.10, 0.14 );
		#if NUM_HEMI_LIGHTS > 0
			hbRim *= clamp( dot( hemisphereLights[ 0 ].skyColor, vec3( 0.30, 0.59, 0.11 ) ) / 0.55, 0.12, 1.0 );    // = 1 in daylight (any weather but a storm)
		#endif
		outgoingLight += pow( 1.0 - hbNdv, 3.0 ) * hbRim * ( 0.55 + 0.45 * max( hbUp, 0.0 ) );
	}
`;
  const lambertLine = "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;";
  const phongLine = "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;";

  const L = THREE.ShaderLib.lambert;
  if (L && L.fragmentShader.includes(lambertLine)) L.fragmentShader = L.fragmentShader.replace(lambertLine, lambertLine + boost);
  const P = THREE.ShaderLib.phong;
  if (P && P.fragmentShader.includes(phongLine)) P.fragmentShader = P.fragmentShader.replace(phongLine, phongLine + boost);
}

export function applyToneMapping(renderer, exposure = 1.0) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
}

/** Gradient sky dome following the camera. */
export function createSkyDome(sunDirection) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(0x2f6fb5) },
      uHorizon: { value: new THREE.Color(0x9ec8e6) },
      uSunDir: { value: sunDirection.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xfffbeb) },
      uSunMul: { value: 1.0 },                       // weather: 0 hides the sun disc/glow (overcast, rain, storm)
      uMix: { value: new THREE.Color(0xdfe6ee) },    // weather: colour the whole sky is pulled to (inside a cloud / lightning flash)
      uMixK: { value: 0.0 },
      // time of day (catalog.js TIME_OF_DAY): twilight glow on the horizon, moon instead of the sun, stars
      uGlowDir: { value: sunDirection.clone().normalize() },
      uGlowCol: { value: new THREE.Color(0xff8a3a) },
      uGlowK: { value: 0.0 },
      uMoon: { value: 0.0 },
      uStars: { value: 0.0 }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunMul; uniform vec3 uMix; uniform float uMixK;
      uniform vec3 uGlowDir; uniform vec3 uGlowCol; uniform float uGlowK; uniform float uMoon; uniform float uStars;
      varying vec3 vDir;
      float hbHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        // at twilight the warm horizon colour stays low and the deep blue comes down sooner (a steeper gradient)
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), mix(0.50, 0.30, clamp(uGlowK * (1.0 - uMoon), 0.0, 1.0))));
        col = mix(col, uHorizon * 0.86, clamp(-h * 5.0, 0.0, 1.0));
        // twilight: a warm band hugging the horizon, strongest towards the sun (or towards the dawn glow before sunrise), and a wide soft fan above it
        if (uGlowK > 0.001) {
          vec3 gd = normalize(uGlowDir);
          float g = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(gd.x, 0.0, gd.z) + 1e-5)), 0.0);
          float hz = exp(-max(h, 0.0) * 7.0) * (1.0 - clamp(-h * 6.0, 0.0, 1.0) * 0.6);
          float fan = exp(-max(h, 0.0) * 2.2);
          float tw = (pow(g, 2.5) * 0.80 + pow(g, 10.0) * 0.60) * hz + pow(g, 2.0) * fan * 0.12 + hz * 0.05;
          float gk = uGlowK * (1.0 - 0.6 * uMixK);
          col = mix(col, uGlowCol * 1.15, clamp(tw * gk, 0.0, 0.9));                                   // saturated band (mix, not add: no washed-out pink)
          col = mix(col, col * vec3(0.66, 0.62, 1.05), clamp((1.0 - g) * (hz * 0.7 + fan * 0.25) * min(gk, 1.0), 0.0, 1.0));   // the far side turns violet ("belt of Venus")
          col += uGlowCol * pow(max(dot(d, gd), 0.0), 60.0) * 0.35 * gk * (1.0 - uMoon);
        }
        float s = max(dot(d, normalize(uSunDir)), 0.0);
        if (uMoon < 0.5) {
          col += uSunColor * uSunMul * (pow(s, 900.0) * 1.4 + pow(s, 40.0) * 0.20 + pow(s, 6.0) * 0.07);
        } else {
          // the moon: a small pale disc with a faintly mottled face and a soft halo
          float disc = smoothstep(0.99981, 0.99989, s);
          float face = 0.86 + 0.14 * hbHash(floor(d * 900.0));
          col = mix(col, vec3(0.93, 0.95, 1.0) * face, disc * clamp(uSunMul * 1.4, 0.0, 1.0));
          col += uSunColor * clamp(uSunMul * 1.2, 0.0, 1.0) * (pow(s, 700.0) * 0.30 + pow(s, 40.0) * 0.07);
        }
        // stars: one hashed point per small cell of the dome, hidden by cloud cover (uSunMul), inside a cloud (uMixK) and near the horizon
        if (uStars > 0.001 && h > 0.0) {
          vec3 q = d * 420.0, cell = floor(q);
          float r = hbHash(cell);
          if (r > 0.9925) {
            vec3 c = cell + 0.5 + (vec3(hbHash(cell + 1.7), hbHash(cell + 4.1), hbHash(cell + 9.3)) - 0.5) * 0.6;
            float pt = 1.0 - smoothstep(0.08, 0.42, length(q - c));
            float mag = (r - 0.9925) / 0.0075;
            float vis = uStars * smoothstep(0.02, 0.22, h) * clamp(uSunMul * 1.25, 0.0, 1.0) * (1.0 - uMixK);
            col += vec3(0.80 + 0.2 * mag, 0.86, 1.0) * pt * (0.35 + 1.1 * mag * mag) * vis;
          }
        }
        col = mix(col, uMix, uMixK);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false
  });
  mat.toneMapped = true;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(7000, 24, 14), mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return {
    mesh,
    setColors(skyHex, fogHex, sunHex, greyHex = null, greyK = 0, deepHex = 0x24569a) {
      const horizon = new THREE.Color(fogHex);
      const zenith = new THREE.Color(skyHex).lerp(new THREE.Color(deepHex), 0.50 * (1 - greyK));
      if (greyHex !== null && greyK > 0) zenith.lerp(new THREE.Color(greyHex), greyK * 0.8);
      mat.uniforms.uHorizon.value.copy(horizon);
      mat.uniforms.uZenith.value.copy(zenith);
      mat.uniforms.uSunColor.value.set(sunHex);
    },
    /** time of day: direction of the sun / moon, twilight glow (colour, strength, where it sits), moon instead of the sun, stars 0..1 */
    setTime(sunDir, glowDir, glowHex, glowK, moon, stars) {
      mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      mat.uniforms.uGlowDir.value.copy(glowDir || sunDir).normalize();
      mat.uniforms.uGlowCol.value.set(glowHex);
      mat.uniforms.uGlowK.value = glowK;
      mat.uniforms.uMoon.value = moon ? 1 : 0;
      mat.uniforms.uStars.value = stars;
    },
    setWeather(sunMul, mixColor, mixK) {
      mat.uniforms.uSunMul.value = sunMul;
      mat.uniforms.uMix.value.copy(mixColor);
      mat.uniforms.uMixK.value = mixK;
    },
    follow(cameraPosition) { mesh.position.copy(cameraPosition); },
    dispose() { mesh.geometry.dispose(); mat.dispose(); }
  };
}

/** Pool of soft blob shadows projected on the ground below aircraft (sun-offset, altitude-faded). */
export function createBlobShadows(scene, maxCount = 24) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, "rgba(0,0,0,0.85)");
  grad.addColorStop(0.55, "rgba(0,0,0,0.42)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI * 0.5);

  const slots = [];
  for (let i = 0; i < maxCount; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    scene.add(mesh);
    slots.push({ mesh, mat });
  }

  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();
  let SUN_OFF_X = -0.57, SUN_OFF_Z = -0.43; // horizontal shadow offset per metre of altitude (noon sun at 800,1400,600); setSun() changes it
  let SHADOW_K = 1;

  return {
    /** entries: iterable of {root, x, y, z, ent}; surfaceAt(x,z) -> ground height */
    update(entries, surfaceAt, enabled = true) {
      let n = 0;
      if (enabled) {
        for (const e of entries) {
          if (n >= slots.length) break;
          if (!e.root.visible) continue;
          if (!e.ent.shadowR) {
            box.setFromObject(e.root);
            box.getBoundingSphere(sphere);
            e.ent.shadowR = Math.max(3, sphere.radius);
          }
          const agl0 = Math.max(0, e.y - surfaceAt(e.x, e.z));
          const sx = e.x + SUN_OFF_X * agl0;
          const sz = e.z + SUN_OFF_Z * agl0;
          const gy = surfaceAt(sx, sz);
          const agl = Math.max(0, e.y - gy);
          const fade = 1 - Math.min(1, agl / 2400) * 0.8;
          const spread = 1 + Math.min(1.6, agl / 1400);
          const slot = slots[n++];
          slot.mesh.visible = true;
          slot.mesh.position.set(sx, gy + 0.6, sz);
          const r = e.ent.shadowR * 1.7 * spread;
          slot.mesh.scale.set(r, 1, r);
          slot.mat.opacity = 0.36 * fade * SHADOW_K;
        }
      }
      for (let i = n; i < slots.length; i++) slots[i].mesh.visible = false;
    },
    /** time of day: shadows fall away from the sun / moon (a low sun throws them far, capped) and fade at night */
    setSun(dir, strength = 1) {
      const y = Math.max(0.18, dir.y);
      let ox = -dir.x / y, oz = -dir.z / y; const l = Math.hypot(ox, oz);
      if (l > 2.2) { ox *= 2.2 / l; oz *= 2.2 / l; }
      SUN_OFF_X = ox; SUN_OFF_Z = oz; SHADOW_K = strength;
    },
    dispose() {
      for (const s of slots) { scene.remove(s.mesh); s.mat.dispose(); }
      geo.dispose(); tex.dispose();
    }
  };
}
