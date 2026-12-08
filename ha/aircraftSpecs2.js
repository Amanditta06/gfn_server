// =========================================================================
// ha/aircraftSpecs2.js — SCULPT overrides on top of aircraftSpecs.js (client only)
// aircraftModels2.js reads specs from here. Every family starts from the blocky spec and is then
// refined with real-airframe detail: side/top outlines (prof2), nose/cowl type, canopy, tail shape...
// Units: blocks (≈ metres at game scale); +z nose, y up. Profiles: see prof2().
// =========================================================================
import { MODEL_OF, SPECS, resolveSpec as resolveBase } from "./aircraftSpecs.js";

// side/top outline helper: rows of [t (0 tail..1 nose), top, bottom, halfWidth]
//   top/bottom are fuselage outline heights in units of fh measured from the thrust axis (y=0),
//   halfWidth is the half-width in units of fw/2 (1 = max). Returns the [t,w,h,y] station list used by the builder.
export const prof2 = (rows) => rows.map(([t, top, bot, wd]) => [t, wd, +(top - bot).toFixed(4), +((top + bot) / 2).toFixed(4)]);

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepMix(a, b) {
  if (!b) return a;
  const o = { ...a };
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (isObj(v) && isObj(a[k])) o[k] = deepMix(a[k], v); else o[k] = v;
  }
  return o;
}

// ---- per-family sculpt overrides (merged over the blocky spec)
const SC = {};
// ---- per-aircraft-id sculpt overrides (merged after the family)
const SCID = {};

export { SC as SCULPT_FAMILY, SCID as SCULPT_ID };
export { MODEL_OF, SPECS };
export function resolveSpec(id) {
  const m = MODEL_OF[id];
  if (!m) return null;
  const fam = Array.isArray(m) ? m[0] : m;
  let spec = resolveBase(id);
  if (!spec) return null;
  if (SC[fam]) spec = deepMix(spec, SC[fam]);
  if (SCID[id]) spec = deepMix(spec, SCID[id]);
  return spec;
}
export function familyOf(id) { const m = MODEL_OF[id]; return m ? (Array.isArray(m) ? m[0] : m) : null; }
