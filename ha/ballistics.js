// =========================================================================
// ha/ballistics.js — HEAVY AIR Naval: shell flight with air drag (shared by the server, the bots and the client's sight / barrels)
// A shell is a point mass with a quadratic drag  a = -k |v| v  ;  k = 0.5 rho Cd A / m  ~  0.011 / calibre(mm)  [1/m]  (a 127 mm shell loses ~25 % of its speed in 5 s).
// Gravity is 9.81 like everywhere else. Everything here is plain math (no THREE, no imports) so Node, the browser and the bots see the same numbers.
// =========================================================================
export const G = 9.81;
export const dragK = (cal) => 0.011 / Math.max(7, cal);

// Integrates one shell in the vertical plane. Returns the state when the horizontal distance reaches R (or when it hits the ground plane y < ymin).
// el = elevation (rad), v = muzzle velocity, k = drag.  dt 0.04 s (semi-implicit Euler, plenty for a game).
export function flightAt(v, el, k, R, ymin = -400) {
  let x = 0, y = 0, vx = v * Math.cos(el), vy = v * Math.sin(el), t = 0;
  const dt = 0.04;
  for (let i = 0; i < 2600; i++) {
    const sp = Math.hypot(vx, vy), a = k * sp;
    const nvx = vx - a * vx * dt, nvy = vy - (G + a * vy) * dt;
    const nx = x + nvx * dt, ny = y + nvy * dt;
    if (nx >= R) {
      const f = (R - x) / Math.max(1e-9, nx - x);
      return { y: y + (ny - y) * f, t: t + dt * f, vx: nvx, vy: nvy, v: Math.hypot(nvx, nvy), hit: true };
    }
    x = nx; y = ny; vx = nvx; vy = nvy; t += dt;
    if (y < ymin) break;
  }
  return { y: -1e9, t, vx, vy, v: Math.hypot(vx, vy), hit: false };
}

// Elevation (rad) that makes the shell pass through a point at horizontal distance R and height dh (target - muzzle). Low trajectory.
// reach = false when even the maximum elevation falls short (the barrel then stays at elMax: "out of range").
export function solveElevation(v, k, R, dh = 0, elMin = -0.09, elMax = 0.6) {
  R = Math.max(5, R);
  const hi = flightAt(v, elMax, k, R);
  if (!hi.hit || hi.y < dh) return { el: elMax, t: hi.t, v: hi.v, reach: false };
  const lo = flightAt(v, elMin, k, R);
  if (lo.hit && lo.y >= dh) return { el: elMin, t: lo.t, v: lo.v, reach: true };
  let a = elMin, b = elMax, res = hi;
  for (let i = 0; i < 18; i++) {
    const m = 0.5 * (a + b), f = flightAt(v, m, k, R);
    res = f;
    if (f.hit && f.y >= dh) b = m; else a = m;
  }
  const el = 0.5 * (a + b), fin = flightAt(v, el, k, R);
  return { el, t: fin.t, v: fin.v, reach: true };
}

// Per-gun lookup tables (flat-sea elevation vs distance) for the things that need an answer EVERY FRAME (barrel pitch of every mount on the client).
const tableCache = new Map();
export function elevTable(v, k, rangeMax, elMin, elMax) {
  const key = `${v}|${k.toFixed(7)}|${Math.round(rangeMax)}`;
  let t = tableCache.get(key);
  if (t) return t;
  const step = 100, n = Math.ceil(rangeMax * 1.1 / step) + 2, el = new Float32Array(n);
  for (let i = 0; i < n; i++) el[i] = solveElevation(v, k, Math.max(20, i * step), 0, elMin, elMax).el;
  t = { step, n, el };
  tableCache.set(key, t);
  return t;
}
export function elevFromTable(tab, R, dh = 0) {
  const f = Math.min(tab.n - 2, Math.max(0, R / tab.step)), i = Math.floor(f), u = f - i;
  const e0 = tab.el[i] + (tab.el[i + 1] - tab.el[i]) * u;
  return e0 + dh / Math.max(60, R) * 0.97;            // height difference: first-order correction (good for |dh| << R)
}

// A shell's velocity update (used by the server step and by the client's visual copy so both fly the same curve).
export function stepShell(s, dt, k) {
  const sp = Math.hypot(s.vx, s.vy, s.vz), a = k * sp;
  s.vx -= a * s.vx * dt; s.vy -= (G + a * s.vy) * dt; s.vz -= a * s.vz * dt;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
}
// Penetration left at a speed (rough but monotonic: the shell is "slower, so weaker")
export const penFactor = (vNow, v0) => Math.pow(Math.max(0.3, Math.min(1.05, vNow / v0)), 1.35);
