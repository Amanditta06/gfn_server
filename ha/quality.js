// =========================================================================
// ha/quality.js — HEAVY AIR graphics presets. Read ONCE at start-up (antialiasing / shader patches cannot change on a live WebGL context);
// the hangar "Graphics" selector stores the choice and reloads the page. Override: ?q=low|med|high, or localStorage.ha_quality.
//   lodPx: aircraft narrower than this many pixels are drawn as a tiny proxy (all presets; Low switches earliest).
//   low  : fastest. Native resolution (never above 1x), no antialiasing, no tone mapping, no extra lit-shader pass, light (blocky) aircraft
//          models, simple clouds and a little rain.
//   lowplus: like Low but with the detailed (sculpted) aircraft.
//   med  : (default on ordinary desktops; Low is the default on <= 4-core machines / phones) Sculpted aircraft, antialiasing, tone mapping, native resolution, reduced rain / cloud detail.
//   high : everything on, <= 1.5x resolution, adaptive resolution when the frame rate dips.
// =========================================================================
export const QUALITY_PRESETS = {
  low:  { id: "low",  name: "Low (fastest)",  maxPR: 1.0,  aa: false, tone: false, boost: false, sculpt: false, terrainSegs: 128, props: 120, particles: 170, rain: 0.45, cloudNear: 0.0, adaptive: false, lodPx: 10, detail: 0.8, spray: 0.5, mapTex: 1024, trees: 700, lodK: 0.75 , cloudDetail: 0.7 , treeNear: 0 , cloudWisps: 0 },
  lowplus: { id: "lowplus", name: "Low+ (detailed aircraft)", maxPR: 1.0, aa: false, tone: false, boost: false, sculpt: true, terrainSegs: 128, props: 120, particles: 170, rain: 0.45, cloudNear: 0.0, adaptive: false, lodPx: 8, detail: 0.9, spray: 0.6, mapTex: 1024, trees: 1000, lodK: 0.8 , cloudDetail: 0.8 , treeNear: 140 , cloudWisps: 0.4 },
  med:  { id: "med",  name: "Medium",         maxPR: 1.0,  aa: true,  tone: true,  boost: true,  sculpt: true,  terrainSegs: 192, props: 180, particles: 260, rain: 0.7, cloudNear: 0.6, adaptive: false, lodPx: 6, detail: 1.0, spray: 0.85, mapTex: 1280, trees: 1600, lodK: 0.9 , cloudDetail: 1.0 , treeNear: 260 , cloudWisps: 0.8 },
  high: { id: "high", name: "High",           maxPR: 1.5,  aa: true,  tone: true,  boost: true,  sculpt: true,  terrainSegs: 256, props: 220, particles: 340, rain: 1.0,  cloudNear: 1.25, adaptive: true, lodPx: 5, detail: 1.0, spray: 1.0, mapTex: 1536, trees: 2400, lodK: 1.0 , cloudDetail: 1.5 , treeNear: 420 , cloudWisps: 1.3 }
};
export const QUALITY_LIST = [QUALITY_PRESETS.low, QUALITY_PRESETS.lowplus, QUALITY_PRESETS.med, QUALITY_PRESETS.high];

function readId() {
  try {
    const m = /[?&]q=(low|lowplus|med|high)\b/.exec(location.search);
    if (m) return m[1];
    const s = localStorage.getItem("ha_quality");
    if (s && QUALITY_PRESETS[s]) return s;
  } catch (e) {}
  // first visit: everyone starts on Low+
  return "lowplus";
}
export const QUALITY_ID = readId();
export const Q = { ...QUALITY_PRESETS[QUALITY_ID] };
// test/tuning hook: ?qx=aa:0,tone:0,maxPR:1  overrides single fields of the chosen preset
try { const m = /[?&]qx=([^&]+)/.exec(location.search); if (m) for (const kv of decodeURIComponent(m[1]).split(",")) { const [k, v] = kv.split(":"); if (k in Q) Q[k] = typeof Q[k] === "boolean" ? v === "1" : +v; } } catch (e) {}

export function setQualityAndReload(id) {
  if (!QUALITY_PRESETS[id]) return;
  try { localStorage.setItem("ha_quality", id); } catch (e) {}
  try { const u = new URL(location.href); u.searchParams.delete("q"); location.replace(u.toString()); } catch (e) { location.reload(); }
}
