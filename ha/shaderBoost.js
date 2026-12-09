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
		outgoingLight += pow( 1.0 - hbNdv, 3.0 ) * vec3( 0.075, 0.10, 0.14 ) * ( 0.55 + 0.45 * max( hbUp, 0.0 ) );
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
      uMixK: { value: 0.0 }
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
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.50));
        col = mix(col, uHorizon * 0.86, clamp(-h * 5.0, 0.0, 1.0));
        float s = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * uSunMul * (pow(s, 900.0) * 1.4 + pow(s, 40.0) * 0.20 + pow(s, 6.0) * 0.07);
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
    setColors(skyHex, fogHex, sunHex, greyHex = null, greyK = 0) {
      const horizon = new THREE.Color(fogHex);
      const zenith = new THREE.Color(skyHex).lerp(new THREE.Color(0x24569a), 0.50 * (1 - greyK));
      if (greyHex !== null && greyK > 0) zenith.lerp(new THREE.Color(greyHex), greyK * 0.8);
      mat.uniforms.uHorizon.value.copy(horizon);
      mat.uniforms.uZenith.value.copy(zenith);
      mat.uniforms.uSunColor.value.set(sunHex);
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
  const SUN_OFF_X = -0.57, SUN_OFF_Z = -0.43; // horizontal shadow offset per metre of altitude (sun at 800,1400,600)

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
          slot.mat.opacity = 0.36 * fade;
        }
      }
      for (let i = n; i < slots.length; i++) slots[i].mesh.visible = false;
    },
    dispose() {
      for (const s of slots) { scene.remove(s.mesh); s.mat.dispose(); }
      geo.dispose(); tex.dispose();
    }
  };
}
