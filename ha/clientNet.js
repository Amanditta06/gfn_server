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

// bring a loop to a common loudness (rms) so every engine family sits at the same level; never past a safe peak
function dspLevel(d, rmsTarget) {
  let e = 0, pk = 0;
  for (let i = 0; i < d.length; i++) { e += d[i] * d[i]; const a = Math.abs(d[i]); if (a > pk) pk = a; }
  const rms = Math.sqrt(e / d.length);
  if (rms < 1e-9) return d;
  const k = Math.min(rmsTarget / rms, 0.97 / Math.max(pk, 1e-9));
  for (let i = 0; i < d.length; i++) d[i] *= k;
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
    rotary: { bassMix: 0.8, un: 0.35, low: 52, lowAmp: 0.8, pulses: 63, thump: 118, body: 0.8, noise: 0.42, len: 0.020, lp: 2300, accent: 7 },    // rotary: raspy, blipped 'brrap'
    sabre:  { bassMix: 1.0, un: 0.07, low: 50, lowAmp: 0.8, pulses: 96, thump: 140, body: 0.7, noise: 0.5, len: 0.016, lp: 2900, accent: 12 }     // sleeve-valve H-24: high, ripping tear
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

// ---------------------------------------------------------------------------
// Piston-engine FAMILIES (one exhaust loop per real engine type) + propeller blade-pass loops.
// A loop is rendered at the firing rate of a REF_RPM crank (cyl * rpm / 120 pulses per second); playback rate = real rpm / REF_RPM, so every
// engine keeps its real firing frequency (V12 hum, radial burble, rotary blip ...). The blade-pass loop is rendered for a prop turning at
// REF_PROP_RPM; playback rate = real prop rpm / REF_PROP_RPM, so blades x rpm / 60 is the real blade-passing frequency of that propeller.
// ---------------------------------------------------------------------------
const REF_RPM = 2000, REF_PROP_RPM = 1200;
const ENGINE_FAMILIES = {
  // cyl: cylinders (firing pulses = cyl * rpm / 120)   rpm: max crank rpm   gear: prop rpm / crank rpm   blades: default blade count
  // thump/body/noise/len/lp: exhaust pulse shape   weak/weakAmp: one cylinder in 'weak' fires softer   jitter: irregularity   crackle: popping stubs
  // tip: blade-tip rasp 0..1 (big / fast props)   whine: supercharger / gear whine 0..1 (+ whineHz base)   idle: idle rpm fraction   gain/filt: level / brightness
  rotary:     { cyl: 9,  rpm: 1200, gear: 1.0,   blades: 2, thump: 105, body: 0.8, noise: 0.45, len: 0.020, lp: 2300, weak: 2,  weakAmp: 0.55, jitter: 0.06, blip: 0.35, tip: 0.35, whine: 0,   idle: 0.5,  gain: 0.95, filt: 1.15 },   // Le Rhone / Clerget / Oberursel: raspy, ignition-blipped 'brrap'
  rad9s:      { bassMix: 1.3, un: 0.26, low: 44, lowAmp: 1.0, cyl: 9,  rpm: 2400, gear: 0.58,  blades: 2, thump: 78,  body: 1.0, noise: 0.20, len: 0.038, lp: 1250, weak: 9,  weakAmp: 0.62, jitter: 0.05, tip: 0.35, whine: 0,   idle: 0.40, gain: 1.0,  filt: 0.95 },   // Mercury / Pegasus / Jupiter / Kotobuki / M-25: light single-row nine, lumpy and quick
  rad9b:      { bassMix: 1.9, un: 0.28, low: 34, lowAmp: 1.3, cyl: 9,  rpm: 2300, gear: 0.55,  blades: 3, thump: 58,  body: 1.3, noise: 0.14, len: 0.050, lp: 950,  weak: 9,  weakAmp: 0.62, jitter: 0.05, tip: 0.45, whine: 0,   idle: 0.38, gain: 1.05, filt: 0.88 },   // Wasp / Cyclone: big-bore slow 'pom-pom-pom'
  rad14:      { bassMix: 1.7, un: 0.22, low: 36, lowAmp: 1.2, cyl: 14, rpm: 2650, gear: 0.5,   blades: 3, thump: 68,  body: 1.15,noise: 0.16, len: 0.040, lp: 1150, weak: 14, weakAmp: 0.75, jitter: 0.03, tip: 0.5,  whine: 0,   idle: 0.40, gain: 1.0,  filt: 0.95 },   // Twin Wasp / Twin Cyclone: deep, fuller twin-row
  rad14j:     { bassMix: 1.4, un: 0.22, low: 40, lowAmp: 1.0, cyl: 14, rpm: 2700, gear: 0.6875,blades: 3, thump: 78,  body: 1.0, noise: 0.28, len: 0.034, lp: 1600, weak: 14, weakAmp: 0.70, jitter: 0.035,tip: 0.5,  whine: 0,   idle: 0.42, gain: 0.97, filt: 1.08 },   // Sakae / Kasei / Kinsei / Ha-41: short stub stacks, rawer and higher revving
  rad14r:     { bassMix: 1.9, un: 0.22, low: 34, lowAmp: 1.3, cyl: 14, rpm: 2500, gear: 0.5,   blades: 3, thump: 62,  body: 1.2, noise: 0.18, len: 0.042, lp: 1100, weak: 14, weakAmp: 0.72, jitter: 0.03, tip: 0.5,  whine: 0,   idle: 0.40, gain: 1.05, filt: 0.92 },   // M-82 / ASh-82 / M-88: heavy, rich growl (direct-injection smooth)
  rad14g:     { bassMix: 1.5, un: 0.26, low: 38, lowAmp: 1.1, cyl: 14, rpm: 2700, gear: 0.54,  blades: 3, thump: 70,  body: 1.0, noise: 0.30, len: 0.036, lp: 1500, weak: 14, weakAmp: 0.65, jitter: 0.05, tip: 0.55, whine: 0.25,whineHz: 1700, idle: 0.42, gain: 1.0, filt: 1.05 }, // BMW 801: fan-cooled, rough burble with a cooling-fan whirr
  rad18:      { bassMix: 2.1, un: 0.18, low: 32, lowAmp: 1.4, cyl: 18, rpm: 2700, gear: 0.5,   blades: 4, thump: 55,  body: 1.3, noise: 0.12, len: 0.050, lp: 1000, weak: 18, weakAmp: 0.85, jitter: 0.02, tip: 0.7,  whine: 0.3, whineHz: 900,  idle: 0.38, gain: 1.1,  filt: 0.9 },   // R-2800 / M-71 / Ha-45: smooth thunder (turbo whine where fitted)
  rad_sleeve: { bassMix: 1.6, un: 0.10, low: 34, lowAmp: 1.1, cyl: 14, rpm: 2800, gear: 0.45,  blades: 3, thump: 60,  body: 1.0, noise: 0.07, len: 0.045, lp: 850,  weak: 14, weakAmp: 0.9,  jitter: 0.015,tip: 0.3,  whine: 0,   idle: 0.40, gain: 0.95, filt: 0.8 },    // Hercules / Taurus / Centaurus sleeve valves: very smooth, soft, whooshing
  v12_kestrel:{ bassMix: 1.0, un: 0.14, low: 55, lowAmp: 0.8, cyl: 12, rpm: 3000, gear: 0.5,   blades: 2, thump: 125, body: 0.8, noise: 0.30, len: 0.022, lp: 2100, jitter: 0.03, crackle: 0.2,  bank: 1.05, tip: 0.35, whine: 0, idle: 0.42, gain: 0.95, filt: 1.1 }, // Kestrel / BMW VI / Ha-9: thin early V12
  v12_merlin: { bassMix: 1.3, un: 0.16, low: 48, lowAmp: 1.0, cyl: 12, rpm: 3000, gear: 0.477, blades: 3, thump: 105, body: 0.8, noise: 0.34, len: 0.026, lp: 2000, jitter: 0.02, crackle: 0.45, bank: 1.07, tip: 0.4,  whine: 0.2, whineHz: 1300, idle: 0.42, gain: 1.0, filt: 1.12 }, // Rolls-Royce Merlin ejector stubs: crisp crackle, popping, a hard 'rasp'
  v12_pm:     { bassMix: 1.5, un: 0.14, low: 44, lowAmp: 1.1, cyl: 12, rpm: 3000, gear: 0.479, blades: 4, thump: 100, body: 0.9, noise: 0.24, len: 0.028, lp: 1850, jitter: 0.02, crackle: 0.22, bank: 1.05, tip: 0.45, whine: 0.2, whineHz: 1200, idle: 0.42, gain: 1.0, filt: 1.05 }, // Packard Merlin (P-51): smoother, deeper, less crackle
  v12_griffon:{ bassMix: 1.7, un: 0.14, low: 40, lowAmp: 1.2, cyl: 12, rpm: 2750, gear: 0.51,  blades: 5, thump: 80,  body: 1.0, noise: 0.30, len: 0.032, lp: 1700, jitter: 0.02, crackle: 0.3,  bank: 1.05, tip: 0.5,  whine: 0.2, whineHz: 1000, idle: 0.40, gain: 1.08,filt: 1.0 },  // Griffon: deeper, bigger, slower-turning than the Merlin
  v12_allison:{ bassMix: 1.2, un: 0.10, low: 50, lowAmp: 0.9, cyl: 12, rpm: 3000, gear: 0.5,   blades: 3, thump: 120, body: 0.75,noise: 0.20, len: 0.022, lp: 2200, jitter: 0.01, crackle: 0.08, bank: 1.03, tip: 0.35, whine: 0.5, whineHz: 1500, idle: 0.42, gain: 0.95, filt: 1.1 }, // Allison V-1710: smooth 'sewing machine', gear / extension-shaft whine
  v12_db:     { bassMix: 1.0, un: 0.08, low: 52, lowAmp: 0.8, cyl: 12, rpm: 2800, gear: 0.645, blades: 3, thump: 130, body: 0.7, noise: 0.16, len: 0.020, lp: 2600, jitter: 0.008,crackle: 0.0,  bank: 1.03, tip: 0.5,  whine: 0.8, whineHz: 1800, idle: 0.42, gain: 0.95, filt: 1.2 },  // DB 601/603/605: fuel-injected, smooth, high-pitched, supercharger / gear whine
  v12_jumo:   { bassMix: 1.5, un: 0.12, low: 44, lowAmp: 1.1, cyl: 12, rpm: 2500, gear: 0.6,   blades: 3, thump: 110, body: 0.9, noise: 0.22, len: 0.028, lp: 1800, jitter: 0.02, crackle: 0.05, bank: 1.04, tip: 0.45, whine: 0.4, whineHz: 1500, idle: 0.42, gain: 1.0, filt: 1.0 },   // Jumo 210/211/213: heavy drone, slightly gruff
  v12_ru:     { bassMix: 1.3, un: 0.16, low: 46, lowAmp: 1.0, cyl: 12, rpm: 2700, gear: 0.6,   blades: 3, thump: 115, body: 0.85,noise: 0.30, len: 0.024, lp: 1900, jitter: 0.035,crackle: 0.15, bank: 1.06, tip: 0.4,  whine: 0.2, whineHz: 1400, idle: 0.42, gain: 1.0, filt: 1.05 }, // Klimov M-105 / VK-107 / AM-35 / AM-38: coarse, hard-edged, tinny
  sabre:      { cyl: 24, rpm: 3700, gear: 0.274, blades: 4, thump: 140, body: 0.7, noise: 0.50, len: 0.016, lp: 2900, jitter: 0.02, crackle: 0.1,  bank: 1.04, tip: 0.8,  whine: 0.2, whineHz: 2200, idle: 0.38, gain: 1.05, filt: 1.25 }  // Napier Sabre: the ripping H-24 tear, huge slow propeller
};
const ENGINE_FAMILY_KEYS = Object.keys(ENGINE_FAMILIES);
const BLADE_COUNTS = [2, 3, 4, 5, 6];

function renderEngineFamily(sr, rnd, F) {
  // The loop holds whole firing CYCLES (2 crank revolutions, 'cyl' pulses each). Every cylinder keeps its own strength / pitch from cycle to cycle,
  // so the sound has real low-frequency content at the cycle rate and its harmonics (the burble / thump of a radial, the body of a V12)
  // instead of just a high buzz at the firing rate.
  const n = sr, d = new Float32Array(n);
  const cycles = Math.round(REF_RPM / 120);               // 17 cycles per second at the reference rpm
  const cyl = Math.max(4, F.cyl);
  const un = F.un !== undefined ? F.un : 0.15;
  const cAmp = [], cF = [], cT = [];
  for (let c = 0; c < cyl; c++) {
    cAmp.push(1 + un * (rnd() * 2 - 1));
    cF.push(1 + 0.12 * (rnd() * 2 - 1));
    cT.push((rnd() * 2 - 1) * 0.0006);
  }
  if (F.weak) cAmp[0] *= F.weakAmp;
  const low = F.low || 42, lowAmp = F.lowAmp !== undefined ? F.lowAmp : 0.9;
  for (let cy = 0; cy < cycles; cy++) {
    for (let c = 0; c < cyl; c++) {
      const k = cy * cyl + c;
      const N = cycles * cyl;
      const jitter = (rnd() - 0.5) * F.jitter / N + cT[c];
      let amp = cAmp[c] * (0.96 + rnd() * 0.08);
      if (F.blip) {                                   // rotary: the pilot blips the ignition - alternate pulses and the odd dropout
        amp *= (k % 2 === 0 ? 1.0 : 0.55) * (0.7 + 0.5 * Math.abs(Math.sin(k * 0.9)));
        if (rnd() < F.blip * 0.12) amp *= 0.15;
      }
      const f0 = F.thump * cF[c] * (F.bank && c % 2 ? F.bank : 1);   // V engines: the two banks sound a touch different
      const start = Math.floor((k / N + jitter) * sr);
      const len = Math.floor(Math.max(F.len, 0.045) * sr);
      const pop = F.crackle && rnd() < F.crackle * 0.35;
      for (let j = 0; j < len; j++) {
        const t = j / sr;
        let v = (rnd() * 2 - 1) * F.noise * Math.exp(-t / 0.0045);
        v += Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / 0.011) * F.body;
        v += Math.sin(2 * Math.PI * f0 * 2.04 * t + 0.6) * Math.exp(-t / 0.007) * 0.5;
        v += Math.sin(2 * Math.PI * f0 * 3.3 * t + 1.1) * Math.exp(-t / 0.005) * 0.32 * Math.exp(-t / 0.02);
        v += Math.sin(2 * Math.PI * low * cF[c] * t) * Math.exp(-t / 0.016) * lowAmp;      // exhaust-column boom: the deep part of every firing
        if (pop) v += (rnd() * 2 - 1) * 0.9 * Math.exp(-t / 0.0012);
        d[(start + j + n) % n] += v * amp;
      }
    }
  }
  dspLowpass(d, F.lp, sr);
  // sustained engine BODY: the low harmonics of the firing cycle (17 Hz x k at the reference rpm), phase-locked to the loop so it never clicks.
  // Pulses alone only carry energy at the (high) firing rate - that is what made the engines sound like thin drones.
  // body level is set against the energy the pulses carry ABOVE 130 Hz: bassMix 1.25 = about half the sound below 130 Hz, more = deeper
  const hiPart = dspHighpass(Float32Array.from(d), 130, sr);
  let e = 0; for (let i = 0; i < n; i++) e += hiPart[i] * hiPart[i];
  const ratio = (F.bassMix !== undefined ? F.bassMix : 1.2) * 0.8;          // wanted low : rest energy ratio
  const pr = Math.sqrt(e / n);
  const mix = Math.sqrt(ratio) * pr * 1.4142 / 1.45;
  const W = [0.55, 1.0, 0.9, 0.7, 0.5, 0.35];
  const ph = W.map(() => rnd() * 6.2832);
  const modPh = rnd() * 6.2832;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let b = 0;
    for (let k = 0; k < W.length; k++) b += W[k] * Math.sin(2 * Math.PI * cycles * (k + 1) * t + ph[k]);
    b *= 0.62 + 0.38 * Math.sin(2 * Math.PI * cycles * t * (F.cyl >= 14 ? 2 : 1) + modPh);   // the cylinders' unevenness pumps the body
    d[i] += b * mix * 0.45;
  }
  return dspLevel(dspNormalize(d, 0.8), 0.26);
}

// PROPELLER loop: the steady 'wuuuu' of the blades chopping the air (the drone you hear from a prop aircraft, separate from the engine).
// Periodic at the blade-pass frequency (blades * REF_PROP_RPM / 60, so it stays seamless): a harmonic series whose energy sits around 150-350 Hz
// (a bit lower than a thin buzz), a weak fundamental, plus air noise chopped at the blade rate.
function renderBladeLoop(sr, rnd, blades) {
  const n = sr, d = new Float32Array(n);
  const f0 = Math.max(10, Math.round(blades * REF_PROP_RPM / 60));
  const harm = [];
  for (let h = 1; h * f0 < 1400; h++) {
    const f = h * f0;
    const w = h === 1 ? 0.30 : Math.exp(-Math.pow((f - 230) / 120, 2)) + 0.10 * Math.exp(-Math.pow((f - 520) / 200, 2));
    if (w > 0.02) harm.push({ h, w, ph: rnd() * 6.2832 });
  }
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = 0;
    for (const o of harm) v += o.w * Math.sin(2 * Math.PI * f0 * o.h * t + o.ph);
    d[i] = v;
  }
  // the pressure pulse of every blade is not a pure sine: add a short thump per blade pass and chopped air noise
  const noise = dspLowpass(dspHighpass(dspWhite(n, rnd), 500, sr), 2200, sr);
  let rn = 0; for (let i = 0; i < n; i++) rn += d[i] * d[i]; rn = Math.sqrt(rn / n) || 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const chop = 0.5 + 0.5 * Math.cos(2 * Math.PI * f0 * t);
    d[i] += noise[i] * (0.8 * rn) * (0.25 + 0.75 * chop * chop);
  }
  return dspLevel(dspNormalize(d, 0.8), 0.24);
}

// real engine / propeller of each aircraft: [id regex, family, { blades, rpm, gear, tip, whine, big, contra, pusher }]  (first match wins)
const PROP_TABLE = [
  // ---- USA
  [/p26_peashooter/, "rad9b", { blades: 2 }],
  [/f3f/, "rad14", { blades: 2 }],
  [/p40|h81a2/, "v12_allison", {}],
  [/f4f_wildcat/, "rad14", {}],
  [/f4u1d/, "rad18", { blades: 3, tip: 0.95, gear: 0.5 }],                       // 4 m prop: the Corsair's tearing whistle
  [/p51|prem_p51/, "v12_pm", {}],
  [/p36a_hawk/, "rad14", {}],
  [/f2a_buffalo/, "rad9b", {}],
  [/p39n|p39k/, "v12_allison", { whine: 0.7 }],
  [/p63a/, "v12_allison", { blades: 4, whine: 0.6 }],
  [/p38g|p38l/, "v12_allison", { whine: 0.8, tip: 0.4 }],                           // turbo-supercharged Allisons, counter-rotating props
  [/p47|p47d/, "rad18", { blades: 4, tip: 0.75, whine: 0.6 }],                        // R-2800 + turbo: deep thunder and a turbine whine
  [/sbd3|sbd/, "rad9b", {}],
  [/tbd1/, "rad14", {}],
  [/a20g|b25j|b25|be6/, "rad14", { gear: 0.5 }],
  [/b17e/, "rad9b", { gear: 0.5625 }],
  [/b24d|b24/, "rad14", {}],
  [/prem_btd1/, "rad18", { blades: 3 }],
  [/xp50/, "rad9b", { whine: 0.6 }],
  // ---- Germany
  [/fokker_dr1/, "rotary", { blades: 2 }],
  [/he51/, "v12_kestrel", { blades: 2 }],
  [/bf109_b1|he112/, "v12_jumo", { blades: 2, rpm: 2400 }],
  [/bf109|flegel_109/, "v12_db", {}],
  [/fw190_a5|fw190_a/, "rad14g", { blades: 3, tip: 0.65 }],
  [/fw190_d13|ta152/, "v12_jumo", { rpm: 3250, gear: 0.5, blades: 3, tip: 0.6, whine: 0.5 }],  // Jumo 213: powerful, deeper, high revs
  [/do335/, "v12_db", { rpm: 2700, gear: 0.58, whine: 0.7 }],
  [/bf110|me410|ta154|he111|ju88|bv238/, "v12_db", { rpm: 2600 }],
  [/he177/, "v12_db", { rpm: 2500, blades: 4 }],
  [/hs123/, "rad9s", { blades: 3 }],
  [/ju87/, "v12_jumo", {}],
  // ---- USSR
  [/i15|i153|zhukovsky|i16/, "rad9s", { blades: 2 }],
  [/vk107/, "v12_ru", { rpm: 3200 }],
  [/yak1|yak9|yak3|lagg3|pe3|pe2|sb2m/, "v12_ru", {}],
  [/mig3_15/, "v12_ru", { rpm: 2050, gear: 0.7 }],
  [/la5/, "rad14r", {}],
  [/la7|la9/, "rad14r", { rpm: 2600 }],
  [/i185/, "rad18", { blades: 3 }],
  [/bb1|il4|tu2/, "rad14r", {}],
  [/il2_sturm/, "v12_ru", { rpm: 2600, gear: 0.6 }],
  [/pe8/, "v12_ru", { rpm: 2050, blades: 4 }],
  // ---- Britain
  [/sopwith_camel/, "rotary", { blades: 2 }],
  [/uk_fury|nimrod/, "v12_kestrel", { blades: 2 }],
  [/hurricane/, "v12_merlin", {}],
  [/spitfire_mk1|spitfire_mk5/, "v12_merlin", {}],
  [/spitfire_mk9|spit_9/, "v12_merlin", { blades: 4, rpm: 3000 }],
  [/spit_14|spitfire_mk14/, "v12_griffon", {}],
  [/gladiator|tuck_glad/, "rad9s", { blades: 3 }],
  [/beaufighter|beaufort|wellington|halifax/, "rad_sleeve", {}],
  [/typhoon|tempest/, "sabre", { blades: 4 }],
  [/mosquito/, "v12_merlin", { blades: 3 }],
  [/lancaster/, "v12_merlin", { blades: 3 }],
  [/swordfish|blenheim/, "rad9s", { blades: 3 }],
  [/boomerang/, "rad14", {}],
  [/wyvern/, "sabre", { blades: 6, contra: 1, tip: 0.6, gear: 0.25, single: 1 }],
  // ---- Japan
  [/ki10/, "v12_kestrel", { blades: 2 }],
  [/a5m|hagiri_a5m/, "rad9s", { blades: 2 }],
  [/a6m|zero/, "rad14j", { blades: 3, rpm: 2750 }],
  [/ki43/, "rad14j", { blades: 3 }],
  [/ki27/, "rad9s", { blades: 2 }],
  [/ki44|ki45/, "rad14j", {}],
  [/j2m2/, "rad14j", { blades: 4, rpm: 2600 }],
  [/ki84|ki87/, "rad18", { blades: 4, rpm: 3000, gear: 0.5 }],
  [/n1k2|b7a2|g8n1/, "rad18", { blades: 4, rpm: 2900, gear: 0.5 }],                  // Homare 18-cylinder
  [/j7w1/, "rad18", { blades: 6, pusher: 1, rpm: 2900, gear: 0.5 }],                 // pusher propeller behind the cockpit
  [/b5n2|d3a1|ki49|g4m1/, "rad14j", {}],
  [/ki61/, "v12_db", { rpm: 2600, gear: 0.7 }],
  // ---- China (US / Soviet / British types fall back to the rules above); remaining ones
  [/hawk_iii|cw21|v11_vultee|martin_b10/, "rad9b", { blades: 2 }],
  [/p43_lancer/, "rad14", { whine: 0.5 }]
];
function propSpecFor(id) {
  for (const row of PROP_TABLE) if (row[0].test(id)) return row;
  return null;
}

// ---------------------------------------------------------------------------
// Jet-engine FAMILIES: every turbine has its own voice. Fields:
//   gain / filt / hiss : roar level, brightness of the roar (rumble), exhaust hiss level
//   w0 / w1            : compressor-fan whine pitch (Hz) at idle, and the extra Hz gained from idle to full power
//   r / wg / wl        : whine partial ratios, their relative levels, overall whine level (centrifugal engines howl, big fans whirr)
//   throb: [Hz, depth] : roughness of the roar / flutter of the whine (early engines, afterburning turbojets)
//   spool              : how slowly the engine winds up / down (1 = default; Jumo 004 and Nene lag, modern turbofans answer fast)
//   ab / abLo          : afterburner level (0 = none) and how deep its roar sits
// ---------------------------------------------------------------------------
const JET_WHINE_PITCH = 0.78;     // scales every jet whine frequency (lower = less shrill)
const JET_FAMILIES = {
  nene:     { gain: 1.10, filt: 0.80, hiss: 0.60, w0: 520,  w1: 900,  r: [1, 2.0, 3.0],  wg: [1, 0.50, 0.20], wl: 1.6, throb: [5, 0.03],   spool: 1.6, ab: 1.0, abLo: 300 },   // centrifugal (Nene / Derwent / Goblin / VK-1 / J33): rolling 'whoosh' and a strong low howl
  jumo004:  { gain: 1.15, filt: 0.72, hiss: 0.55, w0: 430,  w1: 700,  r: [1, 1.5, 2.5],  wg: [1, 0.70, 0.40], wl: 1.1, throb: [7, 0.05],   spool: 2.0, ab: 0,   abLo: 300 },   // Jumo 004 / BMW 003 / RD-10: wheezing, raspy, flutters, spools very slowly
  j47:      { gain: 1.00, filt: 0.92, hiss: 0.90, w0: 900,  w1: 1300, r: [1, 2.0, 3.1],  wg: [1, 0.60, 0.30], wl: 1.0, throb: [0, 0],     spool: 1.2, ab: 1.0, abLo: 300 },   // early axial turbojet (J47 / J65 / J35 / Avon / Orenda): smooth wide 'shhh' and a clean whine
  avon:     { gain: 1.08, filt: 0.88, hiss: 1.00, w0: 800,  w1: 1200, r: [1, 2.0, 3.0],  wg: [1, 0.55, 0.30], wl: 1.1, throb: [9, 0.02],   spool: 1.2, ab: 1.2, abLo: 290 },   // Avon: roaring, a touch of rasp
  j79:      { gain: 1.12, filt: 1.08, hiss: 1.10, w0: 1000, w1: 1200, r: [1, 1.99, 3.0], wg: [1, 0.50, 0.35], wl: 0.9, throb: [11, 0.02],  spool: 1.1, ab: 1.3, abLo: 300 },   // J79 / J75: raw smoky roar, hard crackling afterburner
  j85:      { gain: 0.98, filt: 1.15, hiss: 1.20, w0: 1500, w1: 1500, r: [1, 2.0, 3.0],  wg: [1, 0.50, 0.40], wl: 1.2, throb: [0, 0],     spool: 0.8, ab: 1.1, abLo: 330 },   // small, high-revving J85: screamy
  r11:      { gain: 1.15, filt: 0.98, hiss: 1.20, w0: 1100, w1: 1500, r: [1, 1.97, 2.9], wg: [1, 0.55, 0.35], wl: 1.2, throb: [13, 0.025], spool: 1.0, ab: 1.25,abLo: 290 },   // R-11 / R-13 / R-29 / WP-6: coarse Soviet turbojet, hard buzz, loud afterburner
  r15:      { gain: 1.30, filt: 0.85, hiss: 1.20, w0: 800,  w1: 1200, r: [1, 2.0, 2.95],wg: [1, 0.60, 0.40], wl: 1.3, throb: [8, 0.03],   spool: 1.3, ab: 1.4, abLo: 250 },   // R-15 / AL-21: huge, deep turbojet
  tf30:     { gain: 1.00, filt: 1.00, hiss: 1.10, w0: 1100, w1: 1500, r: [1, 2.0, 3.0],  wg: [1, 0.60, 0.40], wl: 1.2, throb: [0, 0],     spool: 1.0, ab: 1.05,abLo: 290 },   // low-bypass turbofan (TF30 / Spey / F404 / RB199 / Adour / RD-33): growl with a fan whine
  f100:     { gain: 1.10, filt: 0.98, hiss: 1.00, w0: 1000, w1: 1300, r: [1, 2.0, 3.0],  wg: [1, 0.55, 0.35], wl: 1.0, throb: [0, 0],     spool: 0.9, ab: 1.1, abLo: 270 },   // F100 / F110: loud rumble, deep burbling afterburner
  al31:     { gain: 1.20, filt: 0.88, hiss: 1.10, w0: 850,  w1: 1300, r: [1, 1.99, 3.0], wg: [1, 0.60, 0.40], wl: 1.1, throb: [6, 0.02],   spool: 1.0, ab: 1.3, abLo: 250 },   // AL-31F / AL-41F: huge, rumbling, a big Russian afterburner
  modern:   { gain: 0.96, filt: 0.88, hiss: 0.90, w0: 1200, w1: 1700, r: [1, 2.0, 3.0],  wg: [1, 0.60, 0.40], wl: 1.3, throb: [0, 0],     spool: 0.8, ab: 0.95,abLo: 280 },   // F119 / F135 / EJ200 / F414 / WS-10: smooth, deep, answers instantly
  tf34:     { gain: 0.95, filt: 0.70, hiss: 0.50, w0: 1400, w1: 900,  r: [1, 2.0, 3.0],  wg: [1, 0.60, 0.50], wl: 1.5, throb: [0, 0],     spool: 1.1, ab: 0,   abLo: 300 },   // high-bypass (TF34 / D-30 / Larzac): soft hum under a high, singing fan
  pegasus:  { gain: 1.15, filt: 0.85, hiss: 1.20, w0: 1500, w1: 1800, r: [1, 2.0, 3.0],  wg: [1, 0.70, 0.50], wl: 1.8, throb: [0, 0],     spool: 0.9, ab: 0,   abLo: 300 },   // Pegasus / lift fan: shrieking whine, thick hot-jet roar
  olympus:  { gain: 1.20, filt: 0.80, hiss: 1.00, w0: 700,  w1: 1100, r: [1, 2.0, 3.0],  wg: [1, 0.60, 0.40], wl: 1.3, throb: [3, 0.04],   spool: 1.3, ab: 0,   abLo: 300 }    // Olympus: the Vulcan's howl
};
// [id regex, family, overrides]  (first match wins)
const JET_TABLE = [
  // ---- early / centrifugal / Jumo 004 era
  [/he162|ho229|me262|ar234|kikka|ki200|yak15|mig9|r2y2/, "jumo004", {}],
  [/p80a|f9f8|vampire|meteor|seahawk|mig15|mig17|prem_mig17|j5_shenyang|prem_shenyang_f5|il28|h5_harbin|j5_/, "nene", {}],
  [/hunter|swift|uk_canberra/, "avon", {}],
  [/f86|f84|sabre|cl13a|f89|canberra|g91|a4b_sky|b57a/, "j47", {}],
  // ---- Harriers / lift fans
  [/harrier|f35b/, "pegasus", {}],
  [/vulcan/, "olympus", {}],
  // ---- J79 family and friends
  [/uk_phantom_fgr2|phantom_fgr2|phantom_fg1/, "tf30", { gain: 1.1, filt: 0.95 }],       // Spey Phantoms: deeper, fan-ish
  [/f104|f4e_phantom|f4f_phantom|f4f_ice|f4f_kw|f4ej|prem_phantom|prem_f4ej|f105|ger_f4/, "j79", {}],
  [/lightning/, "avon", { gain: 1.2, ab: 1.4 }],
  [/prem_f5c|f5c|f5e/, "j85", {}],
  // ---- Soviet / Chinese turbojets
  [/mig25/, "r15", {}],
  [/mig21|j7e|j7d|prem_j7|lazur|j6a|j8b|q5|su7b|su11|su22|mig23|prem_mig23/, "r11", {}],
  [/su24/, "r15", { gain: 1.2 }],
  [/su25|su39/, "tf34", { gain: 1.1, filt: 0.8, w0: 900, w1: 700 }],                       // R-195 / R-195: low and gruff, no afterburner
  // ---- big Russian fans
  [/su27|su30|su34|su35|su57|su47|j11|j16|j10a|j10_|tu160/, "al31", {}],
  [/mig29|mig31|rd33|jf17|prem_jf17/, "tf30", { gain: 1.1, filt: 0.95 }],                  // RD-33 / D-30F6
  // ---- American fans
  [/f14|tomcat|b1b|lancer/, "tf30", { gain: 1.1 }],
  [/f15|f16|f2a|f2b|viper/, "f100", {}],
  [/larzac|alpha/, "tf34", { w0: 1700, wl: 1.2 }],
  [/fa18|f18|bison|f404|gripen|tornado|buccaneer|jaguar|jh7|t2_|f1_|f1s/, "tf30", {}],
  [/a10/, "tf34", {}],
  [/h6k/, "tf34", { gain: 1.2, w0: 1100 }],
  // ---- modern
  [/f22|yf23|f35|ef2000|typhoon|ef_tiger|tempest|j20|j10c|j35|x2_|shinshin|f119|f135/, "modern", {}],
  [/f15j|f15e|f15c/, "f100", {}]
];
function jetSpecFor(id) {
  for (const row of JET_TABLE) if (row[0].test(id)) return row;
  return null;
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
    // real engine + propeller of THIS aircraft (family table above); anything unknown falls back to the layout guessed above
    const row = propSpecFor(id);
    const famKey = row ? row[1] : (kind === "radial" ? "rad14" : kind === "rotary" ? "rotary" : kind === "sabre" ? "sabre" : "v12_merlin");
    const F = ENGINE_FAMILIES[famKey], o = row ? row[2] : {};
    const engRpm = o.rpm || F.rpm;
    prof.prop = famKey;
    prof.blades = o.blades || F.blades;
    prof.engRpm = engRpm;
    prof.rpmK = engRpm / REF_RPM;                                   // crank speed vs the loop's reference
    prof.bladeK = engRpm * (o.gear || F.gear) / REF_PROP_RPM;       // prop speed vs the blade loop's reference
    prof.idle = F.idle;
    prof.tip = o.tip !== undefined ? o.tip : F.tip;
    prof.whine = o.whine !== undefined ? o.whine : F.whine;
    prof.whineHz = F.whineHz || 1400;
    prof.gain = F.gain;
    prof.filt = F.filt;
    prof.rate = 1; prof.chop = 1;
    prof.bass = F.bassK !== undefined ? F.bassK : (/^rad9b|^rad14|^rad18|^rad_sleeve|^v12_griffon|^sabre/.test(famKey) ? 0.75 : famKey === 'rotary' ? 0.35 : 0.5);
    prof.pusher = o.pusher ? 1 : 0; prof.contra = o.contra ? 1 : 0;
    if (o.single) { prof.twin = 0; prof.quad = 0; }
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
    // this aircraft's real engine (family table above); the tier / nation guess stays as the fallback for anything not listed
    const jrow = jetSpecFor(id);
    if (jrow) {
      const F = Object.assign({}, JET_FAMILIES[jrow[1]], jrow[2]);
      j = { filt: F.filt, gain: F.gain, whine: F.wl, hiss: F.hiss, rumble: 1, ab: F.ab, w0: F.w0, w1: F.w1, r: F.r, wg: F.wg, wl: F.wl, throb: F.throb, spool: F.spool, abLo: F.abLo };
      if (TWIN_JET_IDS.test(id)) { j.gain *= 1.06; j.filt *= 0.98; }       // two engines: a little fuller
    }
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
  let propBass = null;
  let jetRipFilter = null, jetRipGain = null, nearRipFilter = null, nearRipGain = null;
  let bladeBufs = null, bladeSrcs = null, bladeG = null, propWhineOsc = null, propWhineGain = null;
  let nearBladeSrcs = null, nearBladeG = null, nearBladeFilter = null, nearBladeGain = null;
  let jetSrc = null, jetFilter = null, jetGain = null, jetHissFilter = null, jetHissGain = null;
  let jetWhineOscs = [], jetWhineGain = null, jetWhinePg = [], jetThrobOsc = null, jetThrobGainDepth = null, jetThrobWhineDepth = null;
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
      propBufs = {}; for (const k of ENGINE_FAMILY_KEYS) propBufs[k] = mk(renderEngineFamily(sr, rnd, ENGINE_FAMILIES[k]));
      bladeBufs = {}; for (const b of BLADE_COUNTS) bladeBufs[b] = mk(renderBladeLoop(sr, rnd, b));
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
    propBass = biquad("lowshelf", 220, 0.7);      // body of the engine: boosted for big radials / heavy bombers
    propBass.gain.value = 4;
    propGain = gainNode(0);
    propFilter.connect(propBass);
    propBass.connect(propGain);
    propGain.connect(engBus);
    propSrcs = {}; propKindG = {}; propSrcsB = {}; propKindGB = {};
    propTwinGain = gainNode(0);          // second engine of twins / quads, slightly detuned -> beating between the engines
    propTwinGain.connect(propFilter);
    for (const k of ENGINE_FAMILY_KEYS) {
      propSrcs[k] = loopSrc(propBufs[k], 1.0);
      propKindG[k] = gainNode(k === "v12_merlin" ? 1 : 0);
      propSrcs[k].connect(propKindG[k]); propKindG[k].connect(propFilter);
      wobble(propSrcs[k].playbackRate, 0.012, 0.8);
      wobble(propSrcs[k].playbackRate, 0.006, 6.3);
      propSrcsB[k] = loopSrc(propBufs[k], 1.03);
      propKindGB[k] = gainNode(k === "v12_merlin" ? 1 : 0);
      propSrcsB[k].connect(propKindGB[k]); propKindGB[k].connect(propTwinGain);
      wobble(propSrcsB[k].playbackRate, 0.014, 0.9);
    }
    propSrc = propSrcs.v12_merlin;

    // propeller: the blades chopping the air (blade-pass frequency = blades x prop rpm / 60 of the aircraft), tip rasp opens the filter
    propChopFilter = biquad("lowpass", 1200, 0.7);
    propChopGain = gainNode(0);
    bladeSrcs = {}; bladeG = {};
    for (const b of BLADE_COUNTS) {
      bladeSrcs[b] = loopSrc(bladeBufs[b], 1.0);
      bladeG[b] = gainNode(b === 3 ? 1 : 0);
      bladeSrcs[b].connect(bladeG[b]); bladeG[b].connect(propChopFilter);
      wobble(bladeSrcs[b].playbackRate, 0.01, 0.7);
    }
    propChopFilter.connect(propChopGain);
    propChopGain.connect(engBus);
    wobble(propChopGain.gain, 0.012, 11.5);
    // supercharger / reduction-gear / turbo whine (pitch follows the rpm)
    propWhineOsc = ctx.createOscillator(); propWhineOsc.type = "sine"; propWhineOsc.frequency.value = 1400;
    propWhineGain = gainNode(0);
    propWhineOsc.connect(propWhineGain); propWhineGain.connect(engBus); propWhineOsc.start();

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
      jetWhinePg[i] = pg;
      o.connect(pg);
      pg.connect(jetWhineGain);
      o.start();
      wobble(o.frequency, 4 + i * 3, 0.37 + i * 0.21);
      return o;
    });

    // torn air: the shredding, ripping rush of the exhaust that builds towards full military power and explodes in afterburner
    const ripSrc = loopSrc(pink, 1.31);
    jetRipFilter = biquad("bandpass", 1600, 0.55);
    const ripMod = gainNode(0.75);
    jetRipGain = gainNode(0);
    ripSrc.connect(jetRipFilter); jetRipFilter.connect(ripMod); ripMod.connect(jetRipGain); jetRipGain.connect(engBus);
    const ripFlut = loopSrc(crackleBuf, 2.6), ripFlutDepth = gainNode(0.45);        // fast flutter: it tears, it does not just hiss
    ripFlut.connect(ripFlutDepth); ripFlutDepth.connect(ripMod.gain);
    const ripLow = loopSrc(pink, 0.9), ripLowF = biquad("bandpass", 650, 0.7), ripLowG = gainNode(0.6);   // the lower, ragged body of the tear
    ripLow.connect(ripLowF); ripLowF.connect(ripLowG); ripLowG.connect(ripMod);

    // throb: roughness of the roar / flutter of the whine (early engines, afterburning turbojets); rate and depth follow the aircraft's engine
    jetThrobOsc = ctx.createOscillator(); jetThrobOsc.type = "sine"; jetThrobOsc.frequency.value = 7;
    jetThrobGainDepth = gainNode(0); jetThrobWhineDepth = gainNode(0);
    jetThrobOsc.connect(jetThrobGainDepth); jetThrobGainDepth.connect(jetGain.gain);
    jetThrobOsc.connect(jetThrobWhineDepth); jetThrobWhineDepth.connect(jetWhineGain.gain);
    jetThrobOsc.start();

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
    for (const k of ENGINE_FAMILY_KEYS) {
      nearSrcs[k] = loopSrc(propBufs[k], 1.0);
      nearKindG[k] = gainNode(k === "v12_merlin" ? 1 : 0);
      nearSrcs[k].connect(nearKindG[k]); nearKindG[k].connect(nearPropFilter);
      wobble(nearSrcs[k].playbackRate, 0.01, 0.9);
    }
    nearPropSrc = nearSrcs.v12_merlin;
    nearBladeFilter = biquad("lowpass", 900, 0.7);
    nearBladeGain = gainNode(0);
    nearBladeSrcs = {}; nearBladeG = {};
    for (const b of BLADE_COUNTS) {
      nearBladeSrcs[b] = loopSrc(bladeBufs[b], 1.0);
      nearBladeG[b] = gainNode(b === 3 ? 1 : 0);
      nearBladeSrcs[b].connect(nearBladeG[b]); nearBladeG[b].connect(nearBladeFilter);
    }
    nearBladeFilter.connect(nearBladeGain);
    nearBladeGain.connect(bus.engines);

    nearJetSrc = loopSrc(pink, 1.0);
    nearJetFilter = biquad("lowpass", 1100, 0.7);
    nearJetGain = gainNode(0);
    nearJetSrc.connect(nearJetFilter);
    nearJetFilter.connect(nearJetGain);
    nearJetGain.connect(bus.engines);

    const nearHiss = loopSrc(pink, 1.11);
    nearJetHissFilter = biquad("highpass", 2600, 0.6);
    nearJetHissGain = gainNode(0);
    // torn-air rush of passing jets (afterburning engines tear the most)
    const nearRip = loopSrc(pink, 1.27);
    nearRipFilter = biquad("bandpass", 1700, 0.55);
    nearRipGain = gainNode(0);
    const nearRipMod = gainNode(0.75);
    nearRip.connect(nearRipFilter); nearRipFilter.connect(nearRipMod); nearRipMod.connect(nearRipGain); nearRipGain.connect(bus.engines);
    const nearRipFl = loopSrc(crackleBuf, 2.4), nearRipFd = gainNode(0.45);
    nearRipFl.connect(nearRipFd); nearRipFd.connect(nearRipMod.gain);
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
    for (const g of [propGain, propChopGain, propWhineGain, jetRipGain, jetGain, jetHissGain, jetWhineGain, abGain, windGain, stallGain]) {
      g.gain.setTargetAtTime(0, t, 0.04);
    }
    for (const g of [nearPropGain, nearBladeGain, nearRipGain, nearJetGain, nearJetHissGain, nearJetWhineGain, whistleGain, whistleNoiseGain, whistleRushGain, sirenGain, sirenNoiseGain]) {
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
      if (jetThrobGainDepth) { jetThrobGainDepth.gain.setTargetAtTime(0, t, 0.06); jetThrobWhineDepth.gain.setTargetAtTime(0, t, 0.06); }
      for (const g of [propGain, propChopGain, propWhineGain, jetRipGain, jetGain, jetHissGain, jetWhineGain, abGain, windGain, stallGain, propTwinGain]) {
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
      propWhineGain.gain.setTargetAtTime(0, t, 0.05);

      // turbine roar (spool: low rumble at idle -> bright roar at military power), exhaust hiss, compressor whine
      const J = (prof && prof.jet) || { filt: 1, gain: 1, whine: 1, hiss: 1, rumble: 1, ab: 1 };
      const tau = 0.12 * (J.spool || 1);                                   // engines wind up and down at their own pace
      jetFilter.frequency.setTargetAtTime((420 + thr * 1500 + spd * 380) * J.filt, t, tau);
      const roar = (0.06 + thr * 0.11 + spd * 0.02) * J.gain * (0.9 + 0.1 * J.rumble);
      jetGain.gain.setTargetAtTime(roar, t, tau);
      jetHissFilter.frequency.setTargetAtTime((2000 + thr * 1400) * (0.9 + 0.1 * J.filt), t, tau);
      jetHissGain.gain.setTargetAtTime((0.002 + thr * thr * 0.025) * J.hiss, t, tau);

      const hasW = J.w0 !== undefined;
      const whine = (hasW ? (J.w0 + thr * J.w1 + spd * 160) : (760 + thr * 1750 + spd * 160) * J.whine) * JET_WHINE_PITCH;
      const rr = J.r || [1, 1.986, 3.02], wgs = J.wg || [1, 0.55, 0.3];
      jetWhineOscs.forEach((o, i) => { o.frequency.setTargetAtTime(whine * rr[i], t, 0.14 * (J.spool || 1)); jetWhinePg[i].gain.setTargetAtTime(wgs[i] * (i === 2 ? 0.55 : 1), t, 0.2); });
      const wLvl = hasW ? (0.003 + thr * 0.009) * (0.6 + 0.4 * J.wl) * (0.7 + 0.3 * J.wl) : (0.003 + thr * 0.009) * (0.6 + 0.4 * J.whine);
      jetWhineGain.gain.setTargetAtTime(wLvl, t, 0.12 * (J.spool || 1));
      // roughness / flutter (strongest around idle and part power, smoothed out at full thrust)
      const th = J.throb || [0, 0];
      jetThrobOsc.frequency.setTargetAtTime(th[0] || 1, t, 0.3);
      jetThrobGainDepth.gain.setTargetAtTime(roar * th[1] * 2.2 * (1.15 - 0.6 * thr), t, 0.2);
      jetThrobWhineDepth.gain.setTargetAtTime(wLvl * th[1] * 3.5, t, 0.2);

      // torn air: grows from ~55% power, strong near military power, tearing hard in afterburner
      const ripP = clamp((thr - 0.55) / 0.45, 0, 1);
      const ripAb = hasAfterburner && thr > 0.88 ? clamp((thr - 0.88) / 0.12, 0, 1) : 0;
      const ripK = 0.45 + 0.55 * Math.min(1.4, (J.ab || 0.5)) / 1.2;               // afterburning engines tear hardest
      jetRipFilter.frequency.setTargetAtTime(1300 + ripP * 1300 + ripAb * 700 + spd * 300, t, 0.1);
      jetRipGain.gain.setTargetAtTime((0.004 + 0.045 * ripP * ripP * ripP + 0.075 * ripAb) * ripK, t, 0.12 * (J.spool || 1));

      // Afterburner: deep crackling roar when throttle > 88% (families without one stay silent)
      const abFrac = hasAfterburner && thr > 0.88 ? clamp((thr - 0.88) / 0.12, 0, 1) : 0;
      const abLo = J.abLo || 260;
      abFilter.frequency.setTargetAtTime((abLo * 0.87 + abFrac * 380) * (0.9 + 0.1 * (J.ab || 1)), t, 0.08);
      abGain.gain.setTargetAtTime(abFrac * 0.20 * (J.ab || 1), t, 0.10);
      propTwinGain.gain.setTargetAtTime(0, t, 0.05);
    } else {
      jetGain.gain.setTargetAtTime(0, t, 0.05);
      jetHissGain.gain.setTargetAtTime(0, t, 0.05);
      jetWhineGain.gain.setTargetAtTime(0, t, 0.05);
      jetThrobGainDepth.gain.setTargetAtTime(0, t, 0.05);
      jetThrobWhineDepth.gain.setTargetAtTime(0, t, 0.05);
      jetRipGain.gain.setTargetAtTime(0, t, 0.05);
      abGain.gain.setTargetAtTime(0, t, 0.05);

      const pk = (prof && prof.prop) || "v12_merlin";
      // rpm: a constant-speed prop holds the revs up from low throttle on (idle ~40% of max, most of the range by half throttle); a dive over-speeds it a little
      const idleF = (prof && prof.idle) || 0.4;
      const rpmFrac = clamp(idleF + (1 - idleF) * Math.pow(thr, 0.75) + spd * 0.06, 0.2, 1.12);
      const heavyK = isHeavy && !(prof && prof.engRpm) ? 0.8 : 1;
      const bigK = prof && prof.quad ? 0.86 : prof && prof.twin ? 0.93 : 1;          // big multi-engine bombers turn slow and low
      const engRate = rpmFrac * ((prof && prof.rpmK) || 1.3) * heavyK * bigK;
      const bladeRate = rpmFrac * ((prof && prof.bladeK) || 1.0) * heavyK * bigK;
      for (const k of ENGINE_FAMILY_KEYS) {
        propSrcs[k].playbackRate.setTargetAtTime(engRate, t, 0.09);
        propSrcsB[k].playbackRate.setTargetAtTime(engRate * (prof && prof.quad ? 1.045 : 1.032), t, 0.09);
        propKindG[k].gain.setTargetAtTime(k === pk ? 1 : 0, t, 0.12);
        propKindGB[k].gain.setTargetAtTime(k === pk ? 1 : 0, t, 0.12);
      }
      propTwinGain.gain.setTargetAtTime(prof && prof.twin ? (prof.quad ? 0.85 : 0.7) : 0, t, 0.15);
      const tip = prof && prof.tip !== undefined ? prof.tip : 0.4;
      propFilter.frequency.setTargetAtTime((380 + thr * 900 + spd * 200) * (0.85 + 0.15 * ((prof && prof.filt) || 1)), t, 0.08);
      propBass.gain.setTargetAtTime(2 + 7 * clamp(((prof && prof.bass) || 0.4) * (prof && prof.quad ? 1.6 : prof && prof.twin ? 1.25 : 1), 0, 1.3), t, 0.2);
      propGain.gain.setTargetAtTime((0.16 + thr * 0.17) * (prof && prof.twin ? 0.78 : 1) * ((prof && prof.gain) || 1), t, 0.07);
      const nb = (prof && prof.blades) || 3;
      for (const b of BLADE_COUNTS) { bladeSrcs[b].playbackRate.setTargetAtTime(bladeRate, t, 0.09); bladeG[b].gain.setTargetAtTime(b === nb ? 1 : 0, t, 0.12); }
      propChopFilter.frequency.setTargetAtTime(700 + tip * 900 + thr * 500 + spd * 400, t, 0.08);
      propChopGain.gain.setTargetAtTime((0.10 + thr * 0.22 + tip * (0.03 + 0.07 * Math.max(thr, spd))) * (prof && prof.quad ? 1.2 : 1), t, 0.08);
      const wh = (prof && prof.whine) || 0;
      propWhineOsc.frequency.setTargetAtTime(((prof && prof.whineHz) || 1400) * rpmFrac, t, 0.1);
      propWhineGain.gain.setTargetAtTime(wh * (0.002 + thr * 0.006), t, 0.12);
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
    // other aircraft are heard at cruise power: ~85% of their max rpm, shifted by the doppler
    const nRpm = 0.85 * (pp.rpmK || 1.2) * propDoppler, nBlade = 0.85 * (pp.bladeK || 1.0) * propDoppler;
    for (const k of ENGINE_FAMILY_KEYS) {
      nearSrcs[k].playbackRate.setTargetAtTime(clamp(nRpm, 0.25, 2.8), t, 0.07);
      nearKindG[k].gain.setTargetAtTime(k === (pp.prop || "v12_merlin") ? 1 : 0, t, 0.15);
    }
    for (const b of BLADE_COUNTS) {
      nearBladeSrcs[b].playbackRate.setTargetAtTime(clamp(nBlade, 0.25, 2.8), t, 0.07);
      nearBladeG[b].gain.setTargetAtTime(b === (pp.blades || 3) ? 1 : 0, t, 0.15);
    }
    nearBladeFilter.frequency.setTargetAtTime(clamp((650 + (pp.tip ?? 0.4) * 800) * propDoppler, 350, 2400), t, 0.07);
    nearBladeGain.gain.setTargetAtTime(pLvl * 0.22 * (0.8 + 0.5 * (pp.tip ?? 0.4)), t, 0.08);
    nearPropFilter.frequency.setTargetAtTime(clamp(620 * propDoppler * (0.85 + 0.15 * (pp.filt || 1)), 280, 1600), t, 0.07);
    nearPropGain.gain.setTargetAtTime(pLvl * 0.10 * (pp.twin ? 1.15 : 1), t, 0.08);

    nearJetSrc.playbackRate.setTargetAtTime(clamp(0.85 + 0.15 * jetDoppler, 0.7, 1.3), t, 0.08);
    nearJetFilter.frequency.setTargetAtTime(clamp((650 + 1100 * br) * jetDoppler * jj.filt, 250, 3400), t, 0.07);
    nearJetGain.gain.setTargetAtTime(jLvl * 0.15 * jj.gain, t, 0.08);
    nearJetHissFilter.frequency.setTargetAtTime(clamp(2600 * jetDoppler, 1500, 4600), t, 0.07);
    nearJetHissGain.gain.setTargetAtTime(jLvl * br * 0.02 * jj.hiss, t, 0.08);
    nearRipFilter.frequency.setTargetAtTime(clamp((1300 + 900 * br) * jetDoppler, 700, 3200), t, 0.07);
    nearRipGain.gain.setTargetAtTime(jLvl * (0.25 + 0.75 * br) * 0.035 * (0.5 + 0.5 * Math.min(1.4, jj.ab || 0.5)), t, 0.1);

    const nW = jj.w0 !== undefined ? (jj.w0 + 0.6 * jj.w1) : 1300 * jj.whine;       // heard at ~60% power
    const whine = clamp(nW * jetDoppler * JET_WHINE_PITCH, 440, 2800);
    nearWhineOscs.forEach((o, i) => o.frequency.setTargetAtTime(whine * (i === 0 ? 1 : (jj.r ? jj.r[1] : 2.01)), t, 0.06));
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
