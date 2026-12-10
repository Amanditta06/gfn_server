// =========================================================================
// ha/clientNet.js — HEAVY AIR WebSocket Client (/ha/ws) & Procedural WebAudio
// Prop & Jet/Afterburner Engines • Nearby External Prop/Jet Audio Mix
// External Double-Crack Sonic Boom • IR/Radar Seeker Tones • RWR Missile Alert
// =========================================================================

export function createNetClient({ onOpen, onClose, onMessage } = {}) {
  let ws = null;
  let reconnectTimer = null;
  let intentionalClose = false;

  function getWsUrl() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ha/ws`;
  }

  function connect() {
    intentionalClose = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      ws = new WebSocket(getWsUrl());
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (typeof onOpen === "function") onOpen();
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (typeof onMessage === "function") onMessage(msg);
    };

    ws.onerror = () => {
      // Handled by onclose reconnect
    };

    ws.onclose = () => {
      ws = null;
      if (typeof onClose === "function") onClose();
      if (!intentionalClose) scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 1800);
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  // Control packets: a newer one always supersedes an older one, so when the uplink is congested (the browser's own send queue is
  // backing up) skip this one instead of queueing stale input behind it - the next tick carries the fresh state.
  function sendLossy(obj, maxBuffered = 1500) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      if (ws.bufferedAmount > maxBuffered) return false;
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function close() {
    intentionalClose = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try { ws.close(); } catch (e) {}
      ws = null;
    }
  }

  function isOpen() {
    return Boolean(ws && ws.readyState === WebSocket.OPEN);
  }

  return { connect, send, sendLossy, close, isOpen };
}

// ==================== PROCEDURAL WEBAUDIO SYNTHESIZER (ZERO EXTERNAL ASSETS) ====================
// ---------------------------------------------------------------------------
// Procedural sample rendering (pure JS -> Float32Array). Everything is "recorded" once at start-up
// from physical-ish models (exhaust pulses, pink noise, N-waves, resonances) instead of raw oscillators.
// ---------------------------------------------------------------------------
function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));   // module scope (the audio engine has its own local copy)

function dspNormalize(d, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
  if (m > 1e-9) { const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; }
  return d;
}

function dspLowpass(d, fc, sr) {
  const a = 1 - Math.exp(-2 * Math.PI * fc / sr);
  let y = 0;
  for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] = y; }
  return d;
}

function dspHighpass(d, fc, sr) {
  const a = Math.exp(-2 * Math.PI * fc / sr);
  let y = 0, x1 = 0;
  for (let i = 0; i < d.length; i++) { const x = d[i]; y = a * (y + x - x1); x1 = x; d[i] = y; }
  return d;
}

// lowpass whose cutoff follows fcAt(t) (seconds)
function dspSweepLowpass(d, fcAt, sr) {
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    const a = 1 - Math.exp(-2 * Math.PI * Math.max(20, fcAt(i / sr)) / sr);
    y += a * (d[i] - y);
    d[i] = y;
  }
  return d;
}

function dspPink(n, rnd) {
  const d = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return d;
}

function dspWhite(n, rnd) {
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1;
  return d;
}

// Smooth random 0..1 control signal (for crackle / buffet / flutter modulation). Loops seamlessly.
function dspSmoothRandom(n, rateHz, sr, rnd, sharp = 1) {
  const pts = Math.max(4, Math.round(n / sr * rateHz));
  const knots = new Float32Array(pts);
  for (let i = 0; i < pts; i++) knots[i] = Math.pow(rnd(), sharp);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / n) * pts;
    const i0 = Math.floor(x) % pts, i1 = (i0 + 1) % pts;
    const f = x - Math.floor(x);
    const s = f * f * (3 - 2 * f);
    d[i] = knots[i0] * (1 - s) + knots[i1] * s;
  }
  return d;
}

// Loopable piston-engine exhaust train: 50 irregular firing pulses per second (1 s loop).
function renderPropLoop(sr, rnd) {
  const n = sr, pulses = 50;
  const d = new Float32Array(n);
  for (let k = 0; k < pulses; k++) {
    const jitter = (rnd() - 0.5) * 0.03 / pulses;
    const amp = (0.92 + rnd() * 0.16) * (k % 3 === 0 ? 1.05 : 0.98);
    const start = Math.floor((k / pulses + jitter) * sr);
    const len = Math.floor(0.032 * sr);
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      let v = (rnd() * 2 - 1) * 0.18 * Math.exp(-t / 0.0045);
      v += Math.sin(2 * Math.PI * 92 * t) * Math.exp(-t / 0.011) * 0.95;
      v += Math.sin(2 * Math.PI * 188 * t + 0.6) * Math.exp(-t / 0.007) * 0.5;
      v += Math.sin(2 * Math.PI * 305 * t + 1.1) * Math.exp(-t / 0.005) * 0.32;
      d[(start + j + n) % n] += v * amp;
    }
  }
  dspLowpass(d, 1500, sr);
  return dspNormalize(d, 0.8);
}


// Piston-engine exhaust loops. Same idea as renderPropLoop (pulse train, pitch = playback rate) but with the firing character of each engine layout.
function renderPropLoopKind(sr, rnd, kind) {
  const n = sr, d = new Float32Array(n);
  const P = {
    inline: { pulses: 50, thump: 92, body: 0.95, noise: 0.18, len: 0.032, lp: 1500, accent: 3 },
    radial: { pulses: 36, thump: 64, body: 1.25, noise: 0.12, len: 0.046, lp: 1000, accent: 9 },     // big-bore radial: deep, uneven 'pom-pom-pom' (one cylinder in nine is weaker)
    rotary: { pulses: 63, thump: 118, body: 0.8, noise: 0.42, len: 0.020, lp: 2300, accent: 7 },    // rotary: raspy, blipped 'brrap'
    sabre:  { pulses: 96, thump: 140, body: 0.7, noise: 0.5, len: 0.016, lp: 2900, accent: 12 }     // sleeve-valve H-24: high, ripping tear
  }[kind];
  for (let k = 0; k < P.pulses; k++) {
    const jitter = (rnd() - 0.5) * (kind === "radial" ? 0.05 : 0.03) / P.pulses;
    let amp = (0.92 + rnd() * 0.16) * (k % 3 === 0 ? 1.05 : 0.98);
    if (kind === "radial" && k % P.accent === 0) amp *= 0.62;               // misfiring-sounding weak cylinder
    if (kind === "rotary") amp *= (k % 2 === 0 ? 1.0 : 0.55) * (0.7 + 0.5 * Math.abs(Math.sin(k * 0.9)));
    const start = Math.floor((k / P.pulses + jitter) * sr);
    const len = Math.floor(P.len * sr);
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      let v = (rnd() * 2 - 1) * P.noise * Math.exp(-t / 0.0045);
      v += Math.sin(2 * Math.PI * P.thump * t) * Math.exp(-t / 0.011) * P.body;
      v += Math.sin(2 * Math.PI * P.thump * 2.04 * t + 0.6) * Math.exp(-t / 0.007) * 0.5;
      v += Math.sin(2 * Math.PI * P.thump * 3.3 * t + 1.1) * Math.exp(-t / 0.005) * 0.32;
      d[(start + j + n) % n] += v * amp;
    }
  }
  dspLowpass(d, P.lp, sr);
  return dspNormalize(d, 0.8);
}

/** Jericho-Trompete: the wailing siren of the Ju 87 Stuka (a small propeller-driven siren; pitch rises with dive speed). */
function renderSirenBreath(sr, rnd) {
  const n = sr * 2, d = dspPink(n, rnd);
  return d;
}

// Engine character for any aircraft definition: piston layout, twin/quad beating, and jet-engine generation/nation voicing.
const _profCache = new Map();
const RADIAL_IDS = /f4f|f4u|p47|f2a|p26|f3f|p36|sbd|tbd|fw190|ger_ta152|la5|la7|la9|i16|i15|i153|gladiator|beaufighter|a6m|ki43|ki44|ki84|n1k|a5m|ki27|ki10|ki45|j2m|d3a|b5n|bb1|il4|wyvern|ju52|b17|b24|b25|a20|tu2|tbf|p36|hawk_iii|cw21|i15bis|vultee|b10/i;
const SABRE_IDS = /typhoon_mk1b|tempest_mk5|tempest_6|prem_tempest/i;
const TWIN_JET_IDS = /f4e|f4j|f4f|phantom|f14|f15|f22|yf23|mig25|mig29|mig31|su27|su30|su34|su35|su57|su47|ef2000|typhoon|tornado|j11|j16|j20|j35|f4ej|lightning_f6|a10|j8b|j7e_x|mig23|b1b|b57|canberra|il28|j6a/i;
export function engineProfile(def) {
  if (!def) return { prop: "inline", twin: 0, rate: 1, filt: 1, chop: 1, jet: null };
  if (_profCache.has(def.id)) return _profCache.get(def.id);
  const id = String(def.id || "");
  let prof;
  if (!def.isJet) {
    let kind = "inline";
    if (def.shape === "biplane" || def.shape === "triplane") kind = (id.includes("gladiator") || id.includes("i15") || id.includes("i153") || id.includes("i16") || id.includes("fury") || id.includes("f3f") || id.includes("nimrod")) ? (id.includes("nimrod") || id.includes("fury") ? "inline" : "radial") : "rotary";
    else if (SABRE_IDS.test(id)) kind = "sabre";
    else if (RADIAL_IDS.test(id)) kind = "radial";
    else if (def.nation === "japan" && !/ki61|ki-61|hien|j7w|shinden/i.test(id)) kind = "radial";
    const heavy = def.shape === "heavy_bomber";
    const twin = (def.shape === "twin_engine" || def.shape === "twin_bomber" || heavy) ? 1 : 0;
    prof = {
      prop: kind, twin, quad: heavy ? 1 : 0,
      rate: kind === "radial" ? 0.92 : kind === "rotary" ? 1.18 : kind === "sabre" ? 1.04 : 1.0,
      filt: kind === "radial" ? 0.9 : kind === "rotary" ? 1.15 : kind === "sabre" ? 1.25 : 1.0,
      chop: kind === "rotary" ? 1.7 : kind === "sabre" ? 1.4 : kind === "radial" ? 1.15 : 1.0,
      jet: null
    };
  } else {
    const t = def.tier || 5;
    let j;
    if (t <= 5) j = { filt: 0.78, gain: 1.12, whine: 0.72, hiss: 0.7, rumble: 1.3, ab: 0 };                 // early centrifugal / Jumo 004 / Derwent: low rasp, heavy rumble
    else if (t === 6) j = { filt: 0.93, gain: 1.0, whine: 1.0, hiss: 0.9, rumble: 1.0, ab: 0 };            // axial turbojet (J47, RD-45, Nene)
    else if (t === 7) j = { filt: 1.06, gain: 1.1, whine: 1.08, hiss: 1.1, rumble: 0.95, ab: 1.2 };        // afterburning turbojet (J79, R-11, R-25): raspy, crackling
    else if (t === 8) j = { filt: 1.0, gain: 1.0, whine: 1.22, hiss: 1.12, rumble: 0.9, ab: 1.05 };        // early low-bypass turbofan (TF30, F404, RD-33)
    else j = { filt: 0.88, gain: 0.96, whine: 1.34, hiss: 0.9, rumble: 1.1, ab: 0.95 };                    // modern turbofan (F100/F110, AL-31F, EJ200, F119): smooth, deep, whiny
    if (def.nation === "ussr" || def.nation === "china") { j.filt *= 0.9; j.gain *= 1.1; j.hiss *= 1.15; j.rumble *= 1.15; }   // Russian engines: coarser, louder growl
    else if (def.nation === "britain" || def.nation === "germany") { j.filt *= 0.96; j.whine *= 0.92; j.rumble *= 1.05; }       // Spey / RB199 / EJ200 family
    if (TWIN_JET_IDS.test(id)) { j.gain *= 1.1; j.rumble *= 1.12; j.filt *= 0.96; }
    if (/a10/i.test(id)) { j.filt *= 0.8; j.whine *= 0.7; j.rumble *= 1.3; j.gain *= 0.95; }   // TF34 high-bypass: deep, softer
    prof = { prop: null, twin: 0, rate: 1, filt: 1, chop: 1, jet: j };
  }
  _profCache.set(def.id, prof);
  return prof;
}
export function isStukaSiren(def) { return Boolean(def && /ju87/i.test(String(def.id || ""))); }

function renderMg(sr, rnd) {
  const n = Math.floor(sr * 0.22), d = new Float32Array(n);
  const crack = dspHighpass(dspWhite(n, rnd), 900, sr);
  const body = dspLowpass(dspWhite(n, rnd), 1400, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const thump = Math.sin(2 * Math.PI * (210 - 700 * t) * t) * Math.exp(-t / 0.018);
    d[i] = crack[i] * Math.exp(-t / 0.0028) * 1.0 + body[i] * Math.exp(-t / 0.028) * 0.85 + thump * 0.55;
    if (t > 0.045 && t < 0.075) d[i] += (rnd() * 2 - 1) * 0.07 * Math.exp(-(t - 0.045) / 0.01); // bolt clack
  }
  return dspNormalize(d, 0.9);
}

function renderCannon(sr, rnd) {
  const n = Math.floor(sr * 0.55), d = new Float32Array(n);
  const crack = dspHighpass(dspWhite(n, rnd), 500, sr);
  const body = dspLowpass(dspWhite(n, rnd), 900, sr);
  const tail = dspLowpass(dspWhite(n, rnd), 380, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const thump = Math.sin(2 * Math.PI * (130 - 260 * t) * t) * Math.exp(-t / 0.05);
    d[i] = crack[i] * Math.exp(-t / 0.004) * 1.0 + body[i] * Math.exp(-t / 0.05) * 1.1 +
           thump * 0.9 + tail[i] * Math.exp(-t / 0.16) * 0.8;
  }
  return dspNormalize(d, 0.92);
}

function renderHitSelf(sr, rnd) {
  // dull metallic crunch: filtered noise + body thump, no ringing partials
  const n = Math.floor(sr * 0.32), d = new Float32Array(n);
  const noise = dspLowpass(dspWhite(n, rnd), 2200, sr);
  const grit = dspHighpass(dspWhite(n, rnd), 1500, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = noise[i] * Math.exp(-t / 0.035) * 1.1 + grit[i] * Math.exp(-t / 0.008) * 0.5;
    v += Math.sin(2 * Math.PI * (135 - 220 * t) * t) * Math.exp(-t / 0.045) * 0.9;
    if (t > 0.03 && t < 0.07) v += (rnd() * 2 - 1) * 0.18 * Math.exp(-(t - 0.03) / 0.012); // secondary rattle
    d[i] = v;
  }
  return dspNormalize(d, 0.9);
}

function renderTap(sr, rnd, taps) {
  // short dry "thud + tick" (hit marker / kill) - no tonal ring
  const n = Math.floor(sr * 0.3), d = new Float32Array(n);
  for (const [at, amp, hz] of taps) {
    const s = Math.floor(at * sr);
    for (let i = s; i < n; i++) {
      const t = (i - s) / sr;
      d[i] += (Math.sin(2 * Math.PI * (hz - hz * 1.6 * t) * t) * Math.exp(-t / 0.035) * 0.9 +
               (rnd() * 2 - 1) * Math.exp(-t / 0.004) * 0.35) * amp * Math.min(1, t / 0.0015);
    }
  }
  dspLowpass(d, 2600, sr);
  return dspNormalize(d, 0.85);
}

function renderExplosion(sr, rnd) {
  // deep fireball: soft attack, big low-frequency body, long rolling tail; no hard high-frequency crack
  const dur = 3.4, n = Math.floor(sr * dur), d = new Float32Array(n);
  const body = dspSweepLowpass(dspPink(n, rnd), (t) => 1100 * Math.exp(-t * 2.4) + 55, sr);
  const mid = dspSweepLowpass(dspWhite(n, rnd), (t) => 2200 * Math.exp(-t * 7) + 160, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const sub = Math.sin(2 * Math.PI * (66 - 26 * (1 - Math.exp(-t * 1.8))) * t) * Math.exp(-t / 0.75);
    const rise = Math.min(1, t / 0.022);
    d[i] = (mid[i] * Math.exp(-t / 0.09) * 0.7 + body[i] * Math.exp(-t / 0.95) * 3.6 + sub * 1.0) * rise;
  }
  // distant debris rumble (low-passed, sparse, fading)
  const deb = new Float32Array(n);
  for (let k = 0; k < 70; k++) {
    const at = 0.15 + Math.pow(rnd(), 1.5) * 2.4, s = Math.floor(at * sr), amp = (0.12 + rnd() * 0.25) * Math.exp(-at / 1.2);
    for (let j = 0; j < 400 && s + j < n; j++) deb[s + j] += (rnd() * 2 - 1) * amp * Math.exp(-j / 110);
  }
  dspLowpass(deb, 1500, sr);
  for (let i = 0; i < n; i++) d[i] += deb[i];
  return dspNormalize(dspLowpass(d, 3000, sr), 0.95);
}

// N-wave sonic boom: two dry, sharp cracks ("pá-pá": bow shock + tail shock) with only a short low thud behind them.
function renderSonicBoom(sr, rnd) {
  const dur = 1.6, n = Math.floor(sr * dur), d = new Float32Array(n);
  const addN = (at, amp, len) => {
    const s = Math.floor(at * sr), L = Math.floor(len * sr);
    for (let j = 0; j < L && s + j < n; j++) {
      const x = j / L;
      const rise = Math.min(1, j / (0.0006 * sr));
      d[s + j] += amp * rise * (1 - 2 * x) * (x < 0.96 ? 1 : (1 - x) / 0.04);
    }
  };
  addN(0.0, 1.0, 0.060);
  addN(0.135, 0.85, 0.060);      // second crack clearly separated
  // brittle crack texture riding on each shock
  const crack = dspHighpass(dspWhite(n, rnd), 1100, sr);
  for (const [at, amp] of [[0, 0.55], [0.135, 0.5]]) {
    const s = Math.floor(at * sr);
    for (let j = 0; j < 900 && s + j < n; j++) d[s + j] += crack[s + j] * amp * Math.exp(-j / 160);
  }
  dspLowpass(d, 5200, sr);
  const thud = dspSweepLowpass(dspPink(n, rnd), (t) => 260 * Math.exp(-t * 5) + 70, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const s1 = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.16);
    const s2 = t > 0.135 ? (1 - Math.exp(-(t - 0.135) / 0.004)) * Math.exp(-(t - 0.135) / 0.2) : 0;
    d[i] += thud[i] * (s1 + s2) * 1.6 + Math.sin(2 * Math.PI * 62 * t) * (s1 + s2) * 0.28;
  }
  return dspNormalize(d, 0.95);
}

function renderMissileLaunch(sr, rnd) {
  const dur = 2.0, n = Math.floor(sr * dur), d = new Float32Array(n);
  const n1 = dspPink(n, rnd), n2 = dspWhite(n, rnd);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const fc = 700 + 2600 * Math.exp(-t * 2.2), a = 1 - Math.exp(-2 * Math.PI * fc / sr);
    y1 += a * (n1[i] * 3.2 - y1);
    y2 += (1 - Math.exp(-2 * Math.PI * 5200 / sr)) * (n2[i] - y2);
    const env = Math.min(1, t / 0.035) * Math.exp(-t / 0.75);
    d[i] = (y1 * 1.0 + (n2[i] - y2) * 0.12) * env + Math.sin(2 * Math.PI * 62 * t) * 0.22 * Math.exp(-t / 0.5);
  }
  return dspNormalize(d, 0.85);
}

function renderFlare(sr, rnd) {
  const dur = 0.9, n = Math.floor(sr * dur), d = new Float32Array(n);
  const hiss = dspHighpass(dspWhite(n, rnd), 1800, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    d[i] = hiss[i] * Math.min(1, t / 0.02) * Math.exp(-t / 0.28) * (0.75 + 0.25 * Math.sin(t * 190));
    if (rnd() < 0.012 * Math.exp(-t / 0.4)) d[i] += (rnd() * 2 - 1) * 0.9;  // sparkler crackle
  }
  return dspNormalize(d, 0.7);
}

// Touchdown: main-wheel "whump" (tyre + oleo compressing), then a SHORT rubber chirp as the wheels spin up that dies away fast.
// hard = heavy landing / belly landing: deeper impact, longer metal scrape.
function renderTouchdown(sr, rnd, hard) {
  const dur = hard ? 1.1 : 0.55, n = Math.floor(sr * dur), d = new Float32Array(n);
  // low body of the impact: tyre + strut thud (pitch falls a little, as the oleo compresses)
  for (let i = 0; i < n; i++) {
    const t = i / sr, f = (hard ? 62 : 84) * (1 - 0.25 * Math.min(1, t / 0.08));
    d[i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t / (hard ? 0.11 : 0.055)) * (hard ? 1.0 : 0.62) * Math.min(1, t / 0.003);
  }
  // soft rubber slap
  const slap = dspLowpass(dspWhite(n, rnd), hard ? 900 : 1500, sr);
  for (let i = 0; i < n; i++) { const t = i / sr; d[i] += slap[i] * Math.exp(-t / (hard ? 0.05 : 0.025)) * 1.3 * Math.min(1, t / 0.002); }
  // tyre chirp: band-limited noise + a wobbling "stick-slip" squeal, starts right after the contact and stops quickly
  const chirpLen = hard ? 0.42 : 0.2, start = 0.012;
  const band = dspLowpass(dspHighpass(dspWhite(n, rnd), 1100, sr), 3400, sr);
  let ph = 0, ph2 = 0;
  for (let i = Math.floor(start * sr); i < n; i++) {
    const t = Math.max(0, i / sr - start); if (t > chirpLen * 2) break;
    const env = Math.min(1, t / 0.012) * Math.exp(-Math.pow(t / chirpLen, 1.6) * 3.2);
    const wob = 1 + 0.07 * Math.sin(t * 61) + 0.04 * Math.sin(t * 143 + 1.3);
    const f1 = (1450 - 650 * Math.min(1, t / chirpLen)) * wob;       // squeal slides down as the wheel catches up
    ph += 2 * Math.PI * f1 / sr; ph2 += 2 * Math.PI * f1 * 1.51 / sr;
    const grip = 0.55 + 0.45 * Math.sin(t * 190 + Math.sin(t * 47) * 2);    // stick-slip flutter
    d[i] += (band[i] * 0.55 + Math.sin(ph) * 0.18 + Math.sin(ph2) * 0.07) * env * grip * (hard ? 1.25 : 0.9);
  }
  if (hard) {                                 // metal scrape / rattle of a damaged gear or belly
    const sc = dspHighpass(dspWhite(n, rnd), 700, sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr, g = 0.5 + 0.5 * Math.sin(t * 95 + Math.sin(t * 31) * 4);
      d[i] += sc[i] * 0.2 * g * Math.exp(-t / 0.33) * Math.min(1, t / 0.02);
    }
  }
  const out = dspLowpass(d, 6500, sr);
  const fade = Math.floor(0.03 * sr);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return dspNormalize(out, 0.85);
}

// Landing gear actuator: hydraulic hiss + electric servo whine (pitch follows the stroke) + door/strut knocks and a final lock "clunk".
function renderGearMotion(sr, rnd, down) {
  const dur = 2.5, n = Math.floor(sr * dur), d = new Float32Array(n);
  const t0 = 0.06, t1 = 2.05;                       // stroke
  const hiss = dspHighpass(dspLowpass(dspWhite(n, rnd), 4200, sr), 900, sr);
  const rumble = dspLowpass(dspPink(n, rnd), 220, sr);
  let ph = 0, ph2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const u = clamp((t - t0) / (t1 - t0), 0, 1);
    const run = Math.min(1, (t - t0) / 0.14) * (t < t1 ? 1 : Math.exp(-(t - t1) / 0.05)); // motor spools up, cuts at the end
    if (t < t0) continue;
    const load = down ? 1 - 0.45 * u : 0.7 + 0.5 * u;           // retracting works against the airflow; lowering gets easier
    const f = 210 + 70 * Math.sin(u * Math.PI) + (down ? -40 : 40) * u;
    ph += 2 * Math.PI * f / sr; ph2 += 2 * Math.PI * f * 2.02 / sr;
    const servo = Math.sin(ph) * 0.2 + Math.sin(ph2) * 0.09 + Math.sin(ph * 3.01) * 0.04;
    d[i] += (servo * (0.8 + 0.2 * Math.sin(t * 38)) + hiss[i] * 0.22 * (0.6 + 0.4 * Math.sin(t * 5.5 + 1))) * run * load;
    d[i] += rumble[i] * 1.6 * run * (0.7 + 0.3 * Math.sin(t * 17));
  }
  const knock = (at, amp, f0) => {                // metallic "tok": decaying sine + short noise burst
    const s = Math.floor(at * sr);
    for (let j = 0; j < sr * 0.14 && s + j < n; j++) {
      const t = j / sr;
      d[s + j] += (Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / 0.028) + Math.sin(2 * Math.PI * f0 * 2.7 * t) * Math.exp(-t / 0.014) * 0.45) * amp * Math.min(1, t / 0.0015);
    }
  };
  knock(0.04, 0.55, 150);                         // door / uplock unlatching
  if (down) { knock(t1 * 0.36, 0.22, 190); knock(t1 + 0.02, 0.95, 105); knock(t1 + 0.1, 0.45, 150); }       // downlock slams home (+ a rebound)
  else { knock(t1 * 0.5, 0.2, 170); knock(t1 + 0.02, 0.8, 120); knock(t1 + 0.12, 0.35, 95); }               // gear tucks up, doors close
  return dspNormalize(dspLowpass(d, 5200, sr), 0.85);
}

// Flap actuator: shorter, lighter whine with a soft stop.
function renderFlapMotion(sr, rnd) {
  const dur = 1.1, n = Math.floor(sr * dur), d = new Float32Array(n);
  const hiss = dspHighpass(dspLowpass(dspWhite(n, rnd), 3500, sr), 1100, sr);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (t < 0.03) continue;
    const run = Math.min(1, (t - 0.03) / 0.1) * (t < 0.88 ? 1 : Math.exp(-(t - 0.88) / 0.04));
    const f = 330 + 90 * Math.min(1, t / 0.88);
    ph += 2 * Math.PI * f / sr;
    d[i] += (Math.sin(ph) * 0.22 + Math.sin(ph * 2.01) * 0.08 + hiss[i] * 0.14) * run * (0.85 + 0.15 * Math.sin(t * 52));
  }
  const s = Math.floor(0.9 * sr);
  for (let j = 0; j < sr * 0.1 && s + j < n; j++) { const t = j / sr; d[s + j] += Math.sin(2 * Math.PI * 135 * t) * Math.exp(-t / 0.025) * 0.55; }
  return dspNormalize(dspLowpass(d, 4800, sr), 0.8);
}

function renderSlop(sr, rnd) {
  // soft "whump" as the own aircraft punches through the sound barrier
  const n = Math.floor(sr * 0.42), d = new Float32Array(n);
  const air = dspLowpass(dspWhite(n, rnd), 520, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const thump = Math.sin(2 * Math.PI * (118 - 90 * Math.min(1, t / 0.25)) * t) * Math.exp(-t / 0.11);
    d[i] = (thump * 1.0 + air[i] * Math.exp(-t / 0.09) * 1.6) * Math.min(1, t / 0.008);
  }
  return dspNormalize(dspLowpass(d, 700, sr), 0.9);
}

function renderReverbIR(sr, rnd, ch) {
  const dur = 1.9, n = Math.floor(sr * dur), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = (rnd() * 2 - 1) * Math.exp(-(i / sr) / 0.42);
  dspSweepLowpass(d, (t) => 7000 * Math.exp(-t * 1.8) + 500 + ch * 60, sr);
  for (let i = 0; i < Math.floor(0.004 * sr); i++) d[i] *= i / (0.004 * sr);
  return d;
}

function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let sfxBus = null;
  let reverbIn = null;
  let muted = false;
  // Volume mixer: master + one slider per sound category (explosions, engines, radar, warnings, effects). The master scales everything without touching the categories.
  const VOL_CATS = ["explosions", "engines", "radar", "warnings", "weapons", "effects"];
  const vols = { master: 1, explosions: 1, engines: 1, radar: 1, warnings: 1, weapons: 1, effects: 1 };
  try {
    const saved = JSON.parse(localStorage.getItem("ha_volumes") || "null");
    if (saved && typeof saved === "object") for (const k of Object.keys(vols)) if (Number.isFinite(saved[k])) vols[k] = Math.max(0, Math.min(1, saved[k]));
  } catch (e) {}
  const bus = {};   // category GainNodes -> masterGain
  let pink = null, crackleBuf = null, buffetBuf = null, propLoopBuf = null;
  const oneShots = {};

  // Continuous local engine nodes (Prop + Jet + wind + Stall Buffet)
  let engInit = false;
  let propSrc = null, propFilter = null, propGain = null, propChopFilter = null, propChopGain = null;
  let jetSrc = null, jetFilter = null, jetGain = null, jetHissFilter = null, jetHissGain = null;
  let jetWhineOscs = [], jetWhineGain = null;
  let abSrc = null, abFilter = null, abGain = null, abModGain = null;
  let windSrc = null, windFilter = null, windGain = null;
  let rainSrc = null, rainGain = null, rainHiss = null, rainHissGain = null;
  let stallSrc = null, stallFilter = null, stallGain = null;

  // Continuous nearby-aircraft external audio (1 prop bus + 1 jet bus + supersonic-passage whistle)
  let nearPropSrc = null, nearPropFilter = null, nearPropGain = null;
  let propBufs = null, propSrcs = null, propKindG = null, propSrcsB = null, propKindGB = null, propTwinGain = null;
  let nearSrcs = null, nearKindG = null;
  let sirenOscA = null, sirenOscB = null, sirenFilter = null, sirenGain = null, sirenAm = null, sirenNoiseGain = null, sirenNoiseFilter = null, sirenBase = null;
  let whistleRush = null, whistleRushGain = null, whistleRushFilter = null, whistleSwirl = null;
  let nearJetSrc = null, nearJetFilter = null, nearJetGain = null, nearJetHissFilter = null, nearJetHissGain = null;
  let nearWhineOscs = [], nearJetWhineGain = null;
  let whistleOsc = null, whistleNoiseFilter = null, whistleGain = null, whistleNoiseGain = null, whistleLfo = null;

  // Continuous IR / Radar missile seeker tone
  let seekerOsc = null, seekerGain = null;
  let rwrOsc = null, rwrGain = null;
  let lockOsc = null, lockGain = null;
  let lockClock = 0;
  let rwrClock = 0;

  let engBus = null, engMuffle = null, ownSuper = false, ownSlopAt = 0;
  const MISSILE_VOICES = 4;
  const missileVoices = [];
  let lisX = 0, lisY = 0, lisZ = 0;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function makePanner(x, y, z, ref = 140, rolloff = 0.7) {
    const p = ctx.createPanner();
    p.panningModel = "equalpower";   // clear left/right on any speakers (HRTF is subtle for low-frequency booms)
    p.distanceModel = "inverse";
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = 14000;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    return p;
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      // master -> soft limiter -> speakers (protects against clipping when many sounds stack)
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -9;
      limiter.knee.value = 12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
      limiter.connect(ctx.destination);
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.72 * vols.master;
      masterGain.connect(limiter);
      for (const c of VOL_CATS) { bus[c] = ctx.createGain(); bus[c].gain.value = vols[c]; bus[c].connect(masterGain); }

      const sr = ctx.sampleRate;
      const rnd = makeRng(0x5eed1234);

      // shared reverb (outdoor-ish tail) for explosions, guns, booms
      const conv = ctx.createConvolver();
      const irL = renderReverbIR(sr, rnd, 0), irR = renderReverbIR(sr, rnd, 1);
      const ir = ctx.createBuffer(2, irL.length, sr);
      ir.copyToChannel(irL, 0); ir.copyToChannel(irR, 1);
      conv.buffer = ir;
      reverbIn = ctx.createGain();
      reverbIn.gain.value = 1;
      const reverbOut = ctx.createGain();
      reverbOut.gain.value = 0.55;
      reverbIn.connect(conv);
      conv.connect(reverbOut);
      reverbOut.connect(masterGain);
      sfxBus = bus.effects;   // one-shots default to the "effects" category (explosions / booms pick their own bus)

      const mk = (data) => {
        const b = ctx.createBuffer(1, data.length, sr);
        b.copyToChannel(data, 0);
        return b;
      };
      pink = mk(dspPink(sr * 4, rnd));
      crackleBuf = mk(dspSmoothRandom(sr * 2, 26, sr, rnd, 1.0));
      buffetBuf = mk(dspSmoothRandom(sr * 2, 13, sr, rnd, 1.0));
      propLoopBuf = mk(renderPropLoop(sr, rnd));
      propBufs = { inline: propLoopBuf, radial: mk(renderPropLoopKind(sr, rnd, "radial")), rotary: mk(renderPropLoopKind(sr, rnd, "rotary")), sabre: mk(renderPropLoopKind(sr, rnd, "sabre")) };
      oneShots.mg = [mk(renderMg(sr, rnd)), mk(renderMg(sr, rnd)), mk(renderMg(sr, rnd))];
      oneShots.cannon = [mk(renderCannon(sr, rnd)), mk(renderCannon(sr, rnd))];
      oneShots.hit_self = [mk(renderHitSelf(sr, rnd)), mk(renderHitSelf(sr, rnd))];
      oneShots.hit_confirm = [mk(renderTap(sr, rnd, [[0, 1, 320]]))];
      oneShots.kill = [mk(renderTap(sr, rnd, [[0, 0.8, 240], [0.085, 1, 330]]))];
      oneShots.explode = [mk(renderExplosion(sr, rnd)), mk(renderExplosion(sr, rnd))];
      oneShots.land_forced = [mk(renderTouchdown(sr, rnd, true))];
      oneShots.land_clean = [mk(renderTouchdown(sr, rnd, false)), mk(renderTouchdown(sr, rnd, false)), mk(renderTouchdown(sr, rnd, false))];
      oneShots.gear_down = [mk(renderGearMotion(sr, rnd, true))];
      oneShots.gear_up = [mk(renderGearMotion(sr, rnd, false))];
      oneShots.flaps = [mk(renderFlapMotion(sr, rnd)), mk(renderFlapMotion(sr, rnd))];
      oneShots.missile_launch = [mk(renderMissileLaunch(sr, rnd))];
      oneShots.flare = [mk(renderFlare(sr, rnd))];
      oneShots.slop = [mk(renderSlop(sr, rnd))];
      oneShots.sonic_boom = [mk(renderSonicBoom(sr, rnd)), mk(renderSonicBoom(sr, rnd))];
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!engInit) initContinuousNodes();
    return ctx;
  }

  function loopSrc(buffer, rate = 1) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    // each looping source starts at a random offset so layers never phase-lock
    src.start(0, Math.random() * Math.max(0.1, buffer.duration - 0.05));
    return src;
  }

  function biquad(type, freq, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  function gainNode(v = 0) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }

  // slow organic wobble (RPM hunting / turbulence) applied to an AudioParam
  function wobble(param, depth, hz, type = "sine") {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g);
    g.connect(param);
    o.start();
    return o;
  }

  function initContinuousNodes() {
    if (!ctx || engInit) return;
    engInit = true;

    // Local engine bus: dips + muffles when the own aircraft is supersonic (the cockpit outruns its own noise)
    engBus = gainNode(1);
    engMuffle = biquad("lowpass", 20000, 0.6);
    engBus.connect(engMuffle);
    engMuffle.connect(bus.engines);

    // 1. Local piston engine: exhaust-pulse loop (pitch = RPM) + prop wash + RPM hunting
    propFilter = biquad("lowpass", 900, 0.8);
    propGain = gainNode(0);
    propFilter.connect(propGain);
    propGain.connect(engBus);
    propSrcs = {}; propKindG = {}; propSrcsB = {}; propKindGB = {};
    propTwinGain = gainNode(0);          // second engine of twins / quads, slightly detuned -> beating between the engines
    propTwinGain.connect(propFilter);
    for (const k of ["inline", "radial", "rotary", "sabre"]) {
      propSrcs[k] = loopSrc(propBufs[k], 1.0);
      propKindG[k] = gainNode(k === "inline" ? 1 : 0);
      propSrcs[k].connect(propKindG[k]); propKindG[k].connect(propFilter);
      wobble(propSrcs[k].playbackRate, 0.012, 0.8);
      wobble(propSrcs[k].playbackRate, 0.006, 6.3);
      propSrcsB[k] = loopSrc(propBufs[k], 1.03);
      propKindGB[k] = gainNode(k === "inline" ? 1 : 0);
      propSrcsB[k].connect(propKindGB[k]); propKindGB[k].connect(propTwinGain);
      wobble(propSrcsB[k].playbackRate, 0.014, 0.9);
    }
    propSrc = propSrcs.inline;

    const propWash = loopSrc(pink, 1.0);
    propChopFilter = biquad("bandpass", 480, 0.9);
    propChopGain = gainNode(0);
    propWash.connect(propChopFilter);
    propChopFilter.connect(propChopGain);
    propChopGain.connect(engBus);
    wobble(propChopGain.gain, 0.012, 11.5);

    // 2. Local jet: broadband roar + hiss + compressor whine partials + afterburner crackle
    jetSrc = loopSrc(pink, 1.0);
    jetFilter = biquad("lowpass", 900, 0.7);
    jetGain = gainNode(0);
    jetSrc.connect(jetFilter);
    jetFilter.connect(jetGain);
    jetGain.connect(engBus);

    const jetHiss = loopSrc(pink, 1.07);
    jetHissFilter = biquad("highpass", 2400, 0.6);
    jetHissGain = gainNode(0);
    jetHiss.connect(jetHissFilter);
    jetHissFilter.connect(jetHissGain);
    jetHissGain.connect(engBus);

    jetWhineGain = gainNode(0);
    jetWhineGain.connect(engBus);
    jetWhineOscs = [1, 1.986, 3.02].map((mul, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = 900 * mul;
      const pg = gainNode(i === 0 ? 1 : i === 1 ? 0.55 : 0.3);
      o.connect(pg);
      pg.connect(jetWhineGain);
      o.start();
      wobble(o.frequency, 4 + i * 3, 0.37 + i * 0.21);
      return o;
    });

    abSrc = loopSrc(pink, 0.8);
    abFilter = biquad("lowpass", 380, 0.7);
    abGain = gainNode(0);
    abModGain = gainNode(0.85);
    abSrc.connect(abFilter);
    abFilter.connect(abModGain);
    abModGain.connect(abGain);
    abGain.connect(engBus);
    const abMod = loopSrc(crackleBuf, 1.0);
    const abModDepth = gainNode(0.12);
    abMod.connect(abModDepth);
    abModDepth.connect(abModGain.gain);

    // airframe wind noise (rises with speed)
    windSrc = loopSrc(pink, 0.93);
    windFilter = biquad("bandpass", 1100, 0.5);
    windGain = gainNode(0);
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(bus.effects);

    // rain on the canopy / airframe: broadband patter + a brighter hiss (level set by updateWeather)
    rainSrc = loopSrc(pink, 1.35);
    const rainHp = biquad("highpass", 900, 0.5);
    const rainLp = biquad("lowpass", 6500, 0.5);
    rainGain = gainNode(0);
    rainSrc.connect(rainHp); rainHp.connect(rainLp); rainLp.connect(rainGain); rainGain.connect(bus.effects);
    rainHiss = loopSrc(pink, 2.1);
    const rainHp2 = biquad("highpass", 4200, 0.6);
    rainHissGain = gainNode(0);
    rainHiss.connect(rainHp2); rainHp2.connect(rainHissGain); rainHissGain.connect(bus.effects);

    // 3. Aerodynamic stall buffet: low rumble modulated by random turbulence
    stallSrc = loopSrc(pink, 0.6);
    stallFilter = biquad("lowpass", 190, 0.7);
    stallGain = gainNode(0);
    const stallMod = gainNode(0.5);
    const stallModSrc = loopSrc(buffetBuf, 1.0);
    const stallModDepth = gainNode(0.5);
    stallSrc.connect(stallFilter);
    stallFilter.connect(stallMod);
    stallMod.connect(stallGain);
    stallModSrc.connect(stallModDepth);
    stallModDepth.connect(stallMod.gain);
    stallGain.connect(bus.warnings);

    // 4. External nearby aircraft engines (Prop & Jet) + supersonic passage whistle
    nearPropFilter = biquad("lowpass", 700, 0.8);
    nearPropGain = gainNode(0);
    nearPropFilter.connect(nearPropGain);
    nearPropGain.connect(bus.engines);
    nearSrcs = {}; nearKindG = {};
    for (const k of ["inline", "radial", "rotary", "sabre"]) {
      nearSrcs[k] = loopSrc(propBufs[k], 1.0);
      nearKindG[k] = gainNode(k === "inline" ? 1 : 0);
      nearSrcs[k].connect(nearKindG[k]); nearKindG[k].connect(nearPropFilter);
      wobble(nearSrcs[k].playbackRate, 0.01, 0.9);
    }
    nearPropSrc = nearSrcs.inline;

    nearJetSrc = loopSrc(pink, 1.0);
    nearJetFilter = biquad("lowpass", 1100, 0.7);
    nearJetGain = gainNode(0);
    nearJetSrc.connect(nearJetFilter);
    nearJetFilter.connect(nearJetGain);
    nearJetGain.connect(bus.engines);

    const nearHiss = loopSrc(pink, 1.11);
    nearJetHissFilter = biquad("highpass", 2600, 0.6);
    nearJetHissGain = gainNode(0);
    nearHiss.connect(nearJetHissFilter);
    nearJetHissFilter.connect(nearJetHissGain);
    nearJetHissGain.connect(bus.engines);

    nearJetWhineGain = gainNode(0);
    nearJetWhineGain.connect(bus.engines);
    nearWhineOscs = [1, 2.01].map((mul, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = 1300 * mul;
      const pg = gainNode(i === 0 ? 1 : 0.4);
      o.connect(pg);
      pg.connect(nearJetWhineGain);
      o.start();
      return o;
    });

    // after the boom: the classic whistle is back, but lower and torn by air — a resonant tone on top of an open, ragged rush
    whistleOsc = ctx.createOscillator();
    whistleOsc.type = "sine";
    whistleOsc.frequency.value = 2300;
    whistleGain = gainNode(0);
    wobble(whistleOsc.frequency, 70, 5.2);             // unstable, living pitch
    wobble(whistleOsc.frequency, 30, 13.0);
    whistleOsc.connect(whistleGain);
    whistleGain.connect(bus.engines);
    whistleOsc.start();
    const wsrc = loopSrc(pink, 1.0);
    whistleNoiseFilter = biquad("bandpass", 2300, 3.2);      // resonant but wide enough to stay airy (the old one was Q 8, too pure)
    whistleNoiseGain = gainNode(0);
    wsrc.connect(whistleNoiseFilter);
    whistleNoiseFilter.connect(whistleNoiseGain);
    whistleNoiseGain.connect(bus.engines);
    const rush2 = loopSrc(pink, 1.37);
    whistleRushFilter = biquad("highpass", 2400, 0.5);   // the hissing "chiado" on top
    whistleRushGain = gainNode(0);
    const tearMod = gainNode(0.62);                     // random ripping amplitude (turbulence tearing)
    rush2.connect(whistleRushFilter);
    whistleRushFilter.connect(tearMod);
    tearMod.connect(whistleRushGain);
    whistleRushGain.connect(bus.engines);
    const tear = loopSrc(crackleBuf, 1.0);
    const tearDepth = gainNode(0.38);
    tear.connect(tearDepth);
    tearDepth.connect(tearMod.gain);
    // gusting of the open rush body
    const gustMod = gainNode(0.8);
    whistleNoiseFilter.disconnect(); whistleNoiseFilter.connect(gustMod); gustMod.connect(whistleNoiseGain);
    const gust = loopSrc(buffetBuf, 1.0);
    const gustDepth = gainNode(0.3);
    gust.connect(gustDepth); gustDepth.connect(gustMod.gain);

    // Ju 87 "Jericho-Trompete" siren: two slightly detuned saws -> low-pass, chopped by the siren rotor, with a breath of air
    sirenOscA = ctx.createOscillator(); sirenOscA.type = "sawtooth"; sirenOscA.frequency.value = 500;
    sirenOscB = ctx.createOscillator(); sirenOscB.type = "sawtooth"; sirenOscB.frequency.value = 503;
    sirenFilter = biquad("lowpass", 2600, 0.9);
    const sirenBand = biquad("peaking", 1100, 0.9); sirenBand.gain.value = 5;
    sirenAm = gainNode(0.72);                              // amplitude chopping (rotor blades)
    sirenGain = gainNode(0);
    sirenOscA.connect(sirenFilter); sirenOscB.connect(sirenFilter);
    sirenFilter.connect(sirenBand); sirenBand.connect(sirenAm); sirenAm.connect(sirenGain); sirenGain.connect(bus.engines);
    const sirenLfo = ctx.createOscillator(); sirenLfo.type = "sine"; sirenLfo.frequency.value = 34;
    const sirenLfoD = gainNode(0.28); sirenLfo.connect(sirenLfoD); sirenLfoD.connect(sirenAm.gain); sirenLfo.start();
    wobble(sirenOscA.frequency, 14, 5.3); wobble(sirenOscB.frequency, 11, 6.7);
    sirenOscA.start(); sirenOscB.start();
    sirenNoiseFilter = biquad("bandpass", 1500, 0.8);
    sirenNoiseGain = gainNode(0);
    const sirenBreath = loopSrc(pink, 1.2);
    sirenBreath.connect(sirenNoiseFilter); sirenNoiseFilter.connect(sirenNoiseGain); sirenNoiseGain.connect(bus.engines);

    // 4b. Spatial missile voices (rocket motor hiss in 3D, Doppler-shifted)
    for (let i = 0; i < MISSILE_VOICES; i++) {
      const src = loopSrc(pink, 1.0);
      const hp = biquad("highpass", 500, 0.6);
      const lp = biquad("lowpass", 5200, 0.6);
      const g = gainNode(0);
      const pn = makePanner(0, 0, 0, 90, 1.0);
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(pn); pn.connect(bus.weapons);
      missileVoices.push({ src, lp, g, pn });
    }

    // 5. IR / Radar Seeker Tone
    seekerOsc = ctx.createOscillator();
    seekerOsc.type = "sawtooth";
    seekerOsc.frequency.value = 440;
    const seekerFilter = ctx.createBiquadFilter();
    seekerFilter.type = "bandpass";
    seekerFilter.frequency.value = 1200;
    seekerFilter.Q.value = 1.5;
    seekerGain = ctx.createGain();
    seekerGain.gain.value = 0;
    seekerOsc.connect(seekerFilter);
    seekerFilter.connect(seekerGain);
    seekerGain.connect(bus.radar);
    seekerOsc.start();

    // 6. Incoming Missile RWR Warning Tone
    rwrOsc = ctx.createOscillator();
    rwrOsc.type = "square";
    rwrOsc.frequency.value = 1120;
    rwrGain = ctx.createGain();
    rwrGain.gain.value = 0;
    rwrOsc.connect(rwrGain);
    rwrGain.connect(bus.warnings);
    rwrOsc.start();

    // 7. Radar-lock warning tone (distinct from the missile alarm: soft triangle chirps, higher & rising)
    lockOsc = ctx.createOscillator();
    lockOsc.type = "triangle";
    lockOsc.frequency.value = 1900;
    lockGain = ctx.createGain();
    lockGain.gain.value = 0;
    lockOsc.connect(lockGain);
    lockGain.connect(bus.radar);
    lockOsc.start();
  }

  function unlock() {
    ensureContext();
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.72 * vols.master, ctx.currentTime, 0.03);
    }
    return muted;
  }

  // Weather: 0..1 rain level (0 = silent). Called a few times per second.
  function updateWeather(level) {
    if (!ctx || !engInit || !rainGain) return;
    const t = ctx.currentTime;
    const lv = muted ? 0 : clamp(level, 0, 1);
    rainGain.gain.setTargetAtTime(lv * 0.11, t, 0.5);
    rainHissGain.gain.setTargetAtTime(lv * lv * 0.045, t, 0.5);
  }

  // Thunder: a low rolling rumble (filtered pink noise, slow attack, long decay) after `delaySec`; level 0..1 = how close the strike was
  function playThunder(level = 0.6, delaySec = 0.5) {
    if (!ctx || !engInit || muted || !pink) return;
    const lv = clamp(level, 0.05, 1);
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const src = ctx.createBufferSource();
    src.buffer = pink; src.loop = true; src.playbackRate.value = 0.42 + Math.random() * 0.12;
    const lp = biquad("lowpass", 160 + lv * 240, 0.9);
    lp.frequency.setValueAtTime(380 + lv * 320, t0);
    lp.frequency.exponentialRampToValueAtTime(90, t0 + 3.2);
    const g = gainNode(0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.9 * lv, t0 + 0.07);               // crack
    g.gain.exponentialRampToValueAtTime(0.35 * lv, t0 + 0.7);
    // rolling echoes
    g.gain.linearRampToValueAtTime(0.55 * lv, t0 + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 3.6 + lv * 1.6);
    src.connect(lp); lp.connect(g); g.connect(sfxBus || masterGain);
    src.start(t0, Math.random() * 2.0);
    src.stop(t0 + 5.6);
    src.onended = () => { try { src.disconnect(); lp.disconnect(); g.disconnect(); } catch (e) {} };
  }

  function silenceEngine() {
    if (!ctx || !engInit) return;
    const t = ctx.currentTime;
    if (rainGain) { rainGain.gain.setTargetAtTime(0, t, 0.08); rainHissGain.gain.setTargetAtTime(0, t, 0.08); }
    for (const g of [propGain, propChopGain, jetGain, jetHissGain, jetWhineGain, abGain, windGain, stallGain]) {
      g.gain.setTargetAtTime(0, t, 0.04);
    }
    for (const g of [nearPropGain, nearJetGain, nearJetHissGain, nearJetWhineGain, whistleGain, whistleNoiseGain, whistleRushGain, sirenGain, sirenNoiseGain]) {
      g.gain.setTargetAtTime(0, t, 0.05);
    }
    for (const v of missileVoices) v.g.gain.setTargetAtTime(0, t, 0.05);
    seekerGain.gain.setTargetAtTime(0, t, 0.03);
    rwrGain.gain.setTargetAtTime(0, t, 0.03);
    if (lockGain) lockGain.gain.setTargetAtTime(0, t, 0.03);
  }

  function updateEngine(active, throttle = 0, speedRatio = 0, stallFrac = 0, isHeavy = false, isJet = false, hasAfterburner = false, prof = null) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;

    if (!active) {
      if (ownSuper) setOwnMach(0, false);
      for (const g of [propGain, propChopGain, jetGain, jetHissGain, jetWhineGain, abGain, windGain, stallGain, propTwinGain]) {
        g.gain.setTargetAtTime(0, t, 0.06);
      }
      return;
    }

    const thr = clamp(throttle, 0, 1);
    const spd = clamp(speedRatio, 0, 1.5);
    const stl = clamp(stallFrac, 0, 1);

    if (isJet) {
      propGain.gain.setTargetAtTime(0, t, 0.05);
      propChopGain.gain.setTargetAtTime(0, t, 0.05);

      // turbine roar (spool: low rumble at idle -> bright roar at military power), exhaust hiss, compressor whine
      const J = (prof && prof.jet) || { filt: 1, gain: 1, whine: 1, hiss: 1, rumble: 1, ab: 1 };
      jetFilter.frequency.setTargetAtTime((420 + thr * 1500 + spd * 380) * J.filt, t, 0.12);
      jetGain.gain.setTargetAtTime((0.06 + thr * 0.11 + spd * 0.02) * J.gain * (0.9 + 0.1 * J.rumble), t, 0.12);
      jetHissFilter.frequency.setTargetAtTime((2000 + thr * 1400) * (0.9 + 0.1 * J.filt), t, 0.12);
      jetHissGain.gain.setTargetAtTime((0.002 + thr * thr * 0.025) * J.hiss, t, 0.12);

      const whine = (760 + thr * 1750 + spd * 160) * J.whine;
      jetWhineOscs.forEach((o, i) => o.frequency.setTargetAtTime(whine * [1, 1.986, 3.02][i], t, 0.14));
      jetWhineGain.gain.setTargetAtTime((0.003 + thr * 0.009) * (0.6 + 0.4 * J.whine), t, 0.12);

      // Afterburner: deep crackling roar when throttle > 88%
      const abFrac = hasAfterburner && thr > 0.88 ? clamp((thr - 0.88) / 0.12, 0, 1) : 0;
      abFilter.frequency.setTargetAtTime((260 + abFrac * 380) * (0.9 + 0.1 * J.ab), t, 0.08);
      abGain.gain.setTargetAtTime(abFrac * 0.20 * (J.ab || 1), t, 0.10);
      propTwinGain.gain.setTargetAtTime(0, t, 0.05);
    } else {
      jetGain.gain.setTargetAtTime(0, t, 0.05);
      jetHissGain.gain.setTargetAtTime(0, t, 0.05);
      jetWhineGain.gain.setTargetAtTime(0, t, 0.05);
      abGain.gain.setTargetAtTime(0, t, 0.05);

      const pk = (prof && prof.prop) || "inline";
      const rate = ((isHeavy ? 0.64 : 0.80) + thr * (isHeavy ? 0.78 : 1.0) + spd * 0.2) * ((prof && prof.rate) || 1);
      for (const k of ["inline", "radial", "rotary", "sabre"]) {
        propSrcs[k].playbackRate.setTargetAtTime(rate, t, 0.09);
        propSrcsB[k].playbackRate.setTargetAtTime(rate * (prof && prof.quad ? 1.045 : 1.032), t, 0.09);
        propKindG[k].gain.setTargetAtTime(k === pk ? 1 : 0, t, 0.12);
        propKindGB[k].gain.setTargetAtTime(k === pk ? 1 : 0, t, 0.12);
      }
      propTwinGain.gain.setTargetAtTime(prof && prof.twin ? (prof.quad ? 0.85 : 0.7) : 0, t, 0.15);
      propFilter.frequency.setTargetAtTime((520 + thr * 1500 + spd * 300) * ((prof && prof.filt) || 1), t, 0.08);
      propGain.gain.setTargetAtTime((0.16 + thr * 0.17) * (prof && prof.twin ? 0.78 : 1), t, 0.07);
      propChopFilter.frequency.setTargetAtTime(300 + thr * 520, t, 0.08);
      propChopGain.gain.setTargetAtTime((0.02 + thr * 0.07) * ((prof && prof.chop) || 1), t, 0.08);
    }

    // wind rush grows with airspeed
    windFilter.frequency.setTargetAtTime(700 + spd * 1200, t, 0.1);
    windGain.gain.setTargetAtTime(spd * spd * 0.08, t, 0.12);

    stallGain.gain.setTargetAtTime(stl > 0.25 ? (stl - 0.25) * 0.2 : 0, t, 0.05);
  }

  // External aircraft audio.
  //   propLevel/jetLevel 0..1, doppler = frequency ratio heard (physical c/(c - v_toward_listener)).
  //   jetBright 0..1: how open the jet noise is (rear aspect after passing = bright, hidden zone = dull).
  //   whistleLevel/whistleDoppler: high squeal heard only after a fast jet has passed.
  function updateNearbyEngines(propLevel = 0, propDoppler = 1.0, jetLevel = 0, jetDoppler = 1.0,
                               whistleLevel = 0, whistleDoppler = 1.0, jetBright = 0.5, propProf = null, jetProf = null) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;

    const pLvl = clamp(propLevel, 0, 1);
    const jLvl = clamp(jetLevel, 0, 1);
    const wLvl = clamp(whistleLevel, 0, 1);
    const br = clamp(jetBright, 0, 1);

    const pp = propProf || { prop: "inline", rate: 1, filt: 1 };
    const jj = (jetProf && jetProf.jet) || { filt: 1, gain: 1, whine: 1, hiss: 1, rumble: 1 };
    for (const k of ["inline", "radial", "rotary", "sabre"]) {
      nearSrcs[k].playbackRate.setTargetAtTime(clamp(1.35 * propDoppler * (pp.rate || 1), 0.6, 2.6), t, 0.07);
      nearKindG[k].gain.setTargetAtTime(k === (pp.prop || "inline") ? 1 : 0, t, 0.15);
    }
    nearPropFilter.frequency.setTargetAtTime(clamp(900 * propDoppler * (pp.filt || 1), 350, 2200), t, 0.07);
    nearPropGain.gain.setTargetAtTime(pLvl * 0.10 * (pp.twin ? 1.15 : 1), t, 0.08);

    nearJetSrc.playbackRate.setTargetAtTime(clamp(0.85 + 0.15 * jetDoppler, 0.7, 1.3), t, 0.08);
    nearJetFilter.frequency.setTargetAtTime(clamp((650 + 1100 * br) * jetDoppler * jj.filt, 250, 3400), t, 0.07);
    nearJetGain.gain.setTargetAtTime(jLvl * 0.15 * jj.gain, t, 0.08);
    nearJetHissFilter.frequency.setTargetAtTime(clamp(2600 * jetDoppler, 1500, 4600), t, 0.07);
    nearJetHissGain.gain.setTargetAtTime(jLvl * br * 0.02 * jj.hiss, t, 0.08);

    const whine = clamp(1300 * jetDoppler * jj.whine, 560, 3200);
    nearWhineOscs.forEach((o, i) => o.frequency.setTargetAtTime(whine * (i === 0 ? 1 : 2.01), t, 0.06));
    nearJetWhineGain.gain.setTargetAtTime(jLvl * 0.008 * (0.6 + 0.4 * jj.whine), t, 0.08);

    // whistle after the boom: lower resonant tone + torn air rush; falls as the aircraft draws away
    const wf = clamp(2300 * whistleDoppler, 1000, 3600);
    whistleNoiseFilter.frequency.setTargetAtTime(wf, t, 0.05);
    whistleRushFilter.frequency.setTargetAtTime(clamp(2200 * whistleDoppler, 1400, 3200), t, 0.08);
    whistleOsc.frequency.setTargetAtTime(wf, t, 0.05);
    whistleGain.gain.setTargetAtTime(wLvl * 0.03, t, 0.07);
    whistleNoiseGain.gain.setTargetAtTime(wLvl * 0.72, t, 0.07);
    whistleRushGain.gain.setTargetAtTime(wLvl * 0.32, t, 0.07);
  }


  // Stuka "Jericho-Trompete": level 0..1 (dive + speed), pitch follows dive speed (0..1), doppler for other aircraft's sirens
  function updateSiren(level = 0, speedNorm = 0, doppler = 1.0) {
    if (!ctx || !engInit || muted || !sirenGain) return;
    const t = ctx.currentTime;
    const lv = clamp(level, 0, 1);
    const sp = clamp(speedNorm, 0, 1);
    const f = (360 + 820 * sp) * clamp(doppler, 0.6, 1.5);
    sirenOscA.frequency.setTargetAtTime(f, t, 0.12);
    sirenOscB.frequency.setTargetAtTime(f * 1.007, t, 0.12);
    sirenFilter.frequency.setTargetAtTime(1500 + 2800 * sp, t, 0.12);
    sirenGain.gain.setTargetAtTime(lv * 0.075, t, 0.18);
    sirenNoiseFilter.frequency.setTargetAtTime(f * 1.9, t, 0.15);
    sirenNoiseGain.gain.setTargetAtTime(lv * 0.05, t, 0.18);
  }

  // Missile seeker tone: state 0=off, 1=searching (low growl), 2=acquiring (pulsing), 3=LOCKED (solid high tone)
  function updateSeekerTone(mode, state, nowSec = 0) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;
    if (!mode || state <= 0) {
      seekerGain.gain.setTargetAtTime(0, t, 0.03);
      return;
    }

    const isRadar = mode === "radar";
    if (state === 1) {
      // Searching / Warmup low growl
      seekerOsc.frequency.setTargetAtTime(isRadar ? 340 : 285, t, 0.03);
      seekerGain.gain.setTargetAtTime(0.022, t, 0.04);
    } else if (state === 2) {
      // Locking onto target (pulsing chirp)
      const pulse = Math.sin(nowSec * 28) > 0 ? 1 : 0.25;
      seekerOsc.frequency.setTargetAtTime(isRadar ? 680 : 540, t, 0.02);
      seekerGain.gain.setTargetAtTime(0.042 * pulse, t, 0.02);
    } else {
      // SOLID LOCK (classic high-pitched Sidewinder / Fox-3 lock tone!)
      seekerOsc.frequency.setTargetAtTime(isRadar ? 1180 : 940, t, 0.02);
      seekerGain.gain.setTargetAtTime(0.065, t, 0.02);
    }
  }

  // RWR / Incoming Missile Alert Beep
  // lockState: 0 none, 1 = tracked by enemy radar (slow single chirp), 2 = solid lock (fast double chirp).
  // The missile alarm always takes priority over the lock tone.
  function updateRwrWarning(incomingMissile, dt, lockState = 0) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;
    if (lockGain) {
      if (lockState > 0 && !incomingMissile) {
        lockClock += dt;
        let on = false, f = 1900;
        if (lockState >= 2) {
          const ph = lockClock % 0.50;               // two quick rising chirps every 0.5 s
          on = ph < 0.09 || (ph >= 0.16 && ph < 0.25);
          const sub = ph < 0.16 ? ph / 0.09 : (ph - 0.16) / 0.09;
          f = 1750 + 700 * Math.min(1, sub);
        } else {
          const ph = lockClock % 1.0;                 // one slower chirp per second
          on = ph < 0.12;
          f = 1500 + 500 * Math.min(1, ph / 0.12);
        }
        lockOsc.frequency.setTargetAtTime(f, t, 0.005);
        lockGain.gain.setTargetAtTime(on ? 0.075 : 0.0, t, 0.006);
      } else {
        lockGain.gain.setTargetAtTime(0, t, 0.03);
        lockClock = 0;
      }
    }
    if (!incomingMissile) {
      rwrGain.gain.setTargetAtTime(0, t, 0.03);
      return;
    }
    rwrClock += dt;
    const on = (rwrClock % 0.22) < 0.11;
    rwrOsc.frequency.setTargetAtTime(on ? 1320 : 980, t, 0.01);
    rwrGain.gain.setTargetAtTime(on ? 0.065 : 0.0, t, 0.01);
  }

  function playSample(bank, gain, rate = 1, send = 0) {
    const list = oneShots[bank];
    if (!list || !list.length) return;
    const src = ctx.createBufferSource();
    src.buffer = list[(Math.random() * list.length) | 0];
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    const cat = bank === "explode" ? "explosions" : (bank === "mg" || bank === "cannon" || bank === "missile_launch") ? "weapons" : "effects";   // sonic boom = effects; guns & missiles have their own slider
    src.connect(g);
    g.connect(bus[cat] || sfxBus);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send * vols[cat];   // the shared reverb tail follows the category volume too
      g.connect(s);
      s.connect(reverbIn);
    }
    src.start();
  }

  // Own aircraft Mach number. Crossing Mach 1: a little "slop" (dip + thump) and the engine goes muffled;
  // dropping below Mach 1: the muffling fades back out slowly.
  function setOwnMach(mach, active = true) {
    if (!ctx || !engInit) return;
    const t = ctx.currentTime;
    const sup = active && mach >= 1.0;
    const sub = !active || mach < 0.97;
    if (sup && !ownSuper) {
      ownSuper = true;
      engMuffle.frequency.cancelScheduledValues(t);
      engMuffle.frequency.setTargetAtTime(650, t, 0.07);
      engBus.gain.cancelScheduledValues(t);
      engBus.gain.setValueAtTime(0.38, t);
      engBus.gain.linearRampToValueAtTime(0.82, t + 0.28);
      if (!muted && t - ownSlopAt > 1.2) { ownSlopAt = t; playSample("slop", 0.34, 1, 0.12); }
    } else if (sub && ownSuper) {
      ownSuper = false;
      engMuffle.frequency.cancelScheduledValues(t);
      engMuffle.frequency.setTargetAtTime(20000, t, 0.9);   // slow fade-out of the muffling
      engBus.gain.cancelScheduledValues(t);
      engBus.gain.setTargetAtTime(1, t, 0.7);
    }
  }

  // Listener = the camera. Call every frame.
  function setListener(px, py, pz, fx, fy, fz, ux, uy, uz) {
    if (!ctx || !engInit) return;
    lisX = px; lisY = py; lisZ = pz;
    const L = ctx.listener, t = ctx.currentTime;
    if (L.positionX) {
      L.positionX.setValueAtTime(px, t); L.positionY.setValueAtTime(py, t); L.positionZ.setValueAtTime(pz, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(fy, t); L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(ux, t); L.upY.setValueAtTime(uy, t); L.upZ.setValueAtTime(uz, t);
    } else {
      L.setPosition(px, py, pz);
      L.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  const POS_BANKS = {
    // bank, gain, base playbackRate, reverb send
    explode: ["explode", 0.62, 0.86, 0.55],
    missile_launch: ["missile_launch", 0.30, 1.0, 0.22],
    flare: ["flare", 0.16, 1.0, 0.08],
    cannon: ["cannon", 0.30, 1.0, 0.18],
    mg: ["mg", 0.22, 1.0, 0.10]
  };

  // One-shot placed in the 3D world: distance attenuation, HRTF direction, air absorption (far = muffled),
  // speed-of-sound delay, and more reverb with distance.
  function playAt(kind, x, y, z, vol = 0.85, extraDelay = 0) {
    if (muted) return;
    if (!ensureContext()) return;
    const cfg = POS_BANKS[kind];
    const list = cfg && oneShots[cfg[0]];
    if (!list || !list.length) return;
    const v = clamp(vol, 0.05, 1.0);
    const dist = Math.hypot(x - lisX, y - lisY, z - lisZ);
    if (dist > 9000) return;
    const t0 = ctx.currentTime + Math.min(1.6, dist / 650) + extraDelay;

    const src = ctx.createBufferSource();
    src.buffer = list[(Math.random() * list.length) | 0];
    src.playbackRate.value = cfg[2] * (1 + (Math.random() - 0.5) * 0.12);
    const g = ctx.createGain();
    g.gain.value = cfg[1] * v;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = clamp(16000 / (1 + dist / 260), 650, 16000);
    const pn = makePanner(x, y, z, 140, 0.7);
    const cat = kind === "explode" ? "explosions" : (kind === "mg" || kind === "cannon" || kind === "missile_launch") ? "weapons" : "effects";
    src.connect(g); g.connect(lp); lp.connect(pn); pn.connect(bus[cat] || sfxBus);
    const send = ctx.createGain();
    // the reverb tail is not spatialised, so apply the same distance falloff to it by hand
    const distAtt = 140 / (140 + 0.7 * Math.max(0, dist - 140));
    send.gain.value = cfg[3] * (0.5 + Math.min(1, dist / 2500)) * distAtt * 1.3 * vols[cat];
    lp.connect(send); send.connect(reverbIn);
    src.start(t0);
  }

  // Rocket-motor voices for the nearest few missiles (not own): list items {x,y,z,vx,vy,vz}
  function updateMissileVoices(list, machSpeed = 285) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;
    const arr = (list || []).map((m) => ({ m, d: Math.hypot(m.x - lisX, m.y - lisY, m.z - lisZ) }))
      .filter((o) => o.d < 3200).sort((a, b) => a.d - b.d).slice(0, MISSILE_VOICES);
    for (let i = 0; i < MISSILE_VOICES; i++) {
      const v = missileVoices[i];
      if (!v) continue;
      const o = arr[i];
      if (!o) { v.g.gain.setTargetAtTime(0, t, 0.08); continue; }
      const m = o.m, dist = Math.max(1, o.d);
      const dx = m.x - lisX, dy = m.y - lisY, dz = m.z - lisZ;
      const spd = Math.hypot(m.vx, m.vy, m.vz) || 1;
      const vToward = -((m.vx * dx + m.vy * dy + m.vz * dz) / dist);
      const doppler = clamp(machSpeed / Math.max(machSpeed * 0.12, machSpeed - vToward), 0.55, 1.5);
      // supersonic missile outruns its own noise: nearly silent while it closes, loud after it passes
      const gate = (spd > machSpeed && vToward > 0) ? 0.1 : 1;
      const burn = clamp((spd - 240) / 360, 0.25, 1);
      if (v.pn.positionX) {
        v.pn.positionX.setTargetAtTime(m.x, t, 0.04); v.pn.positionY.setTargetAtTime(m.y, t, 0.04); v.pn.positionZ.setTargetAtTime(m.z, t, 0.04);
      } else v.pn.setPosition(m.x, m.y, m.z);
      v.src.playbackRate.setTargetAtTime(clamp(doppler, 0.6, 1.5), t, 0.05);
      v.lp.frequency.setTargetAtTime(clamp(6200 * doppler / (1 + dist / 1800), 900, 7000), t, 0.06);
      v.g.gain.setTargetAtTime(0.34 * burn * gate, t, 0.08);
    }
  }

  function play(kind, vol = 0.85) {
    if (muted) return;
    if (!ensureContext()) return;
    const v = clamp(vol, 0.05, 1.0);
    const jit = (a) => 1 + (Math.random() - 0.5) * a;   // per-shot variation so repeats never sound identical

    if (kind === "mg") playSample("mg", 0.15 * v * jit(0.25), jit(0.14), 0.10);
    else if (kind === "cannon") playSample("cannon", 0.20 * v * jit(0.2), jit(0.10), 0.18);
    else if (kind === "hit_confirm") playSample("hit_confirm", 0.09 * v, 1, 0);
    else if (kind === "hit_self") playSample("hit_self", 0.19 * v * jit(0.2), jit(0.12), 0.08);
    else if (kind === "kill") playSample("kill", 0.18 * v, 1, 0.05);
    else if (kind === "explode") playSample("explode", 0.38 * v, 0.86 * jit(0.14), 0.55);
    else if (kind === "land_clean") playSample("land_clean", 0.30 * v, jit(0.08), 0.05);
    else if (kind === "land_forced") playSample("land_forced", 0.34 * v, jit(0.08), 0.14);
    else if (kind === "gear_down") playSample("gear_down", 0.26 * v, jit(0.04), 0.03);
    else if (kind === "gear_up") playSample("gear_up", 0.26 * v, jit(0.04), 0.03);
    else if (kind === "flaps") playSample("flaps", 0.22 * v, jit(0.05), 0.02);
    else if (kind === "missile_launch") playSample("missile_launch", 0.13 * v, jit(0.08), 0.22);
    else if (kind === "flare") playSample("flare", 0.10 * v, jit(0.1), 0.08);
    else if (kind === "sonic_boom") playSample("sonic_boom", 0.86 * v, jit(0.06), 0.10);
  }

  // ---- volume mixer API (0..1 per slider). `master` scales the whole mix; the category sliders keep their own values.
  function setVolume(cat, v) {
    if (!(cat in vols)) return;
    vols[cat] = clamp(Number.isFinite(+v) ? +v : 1, 0, 1);
    if (ctx) {
      const t = ctx.currentTime;
      if (cat === "master") { if (masterGain) masterGain.gain.setTargetAtTime(muted ? 0 : 0.72 * vols.master, t, 0.03); }
      else if (bus[cat]) bus[cat].gain.setTargetAtTime(vols[cat], t, 0.03);
    }
    try { localStorage.setItem("ha_volumes", JSON.stringify(vols)); } catch (e) {}
  }
  const getVolume = (cat) => vols[cat];
  const getVolumes = () => ({ ...vols });
  const isMuted = () => muted;

  return {
    setVolume, getVolume, getVolumes, isMuted,
    unlock,
    toggleMute,
    silenceEngine,
    updateEngine,
    updateWeather,
    playThunder,
    updateNearbyEngines,
    updateSiren,
    updateSeekerTone,
    updateRwrWarning,
    setListener,
    setOwnMach,
    updateMissileVoices,
    playAt,
    play
  };
}

export const SFX = createAudioEngine();
