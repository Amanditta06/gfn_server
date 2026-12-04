// =========================================================================
// odnr/clientNet.js — Outlaw Desert: No Return Network & 3D Studio Audio
// Full Web Audio Mastering Chain (4-Band Studio EQ + Warm Saturator + Glue)
// Procedural Stereo Canyon Reverb • Distance Air-Absorption Lowpass
// Sub-Bass Punch Layer • Micro-Pitch Variation • Preserved pata (0.38 / 0.78)
// Upgraded 5-Chime Locomotive Horn • Brass Envelope Musical Horn • Rich SFX
// =========================================================================

export function createNetClient(handlers = {}) {
  let ws = null;
  let reconnectTimer = null;
  let closedManually = false;

  function connect() {
    clearTimeout(reconnectTimer);
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/odnr/ws`;

    try {
      ws = new WebSocket(url);
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (handlers.onOpen) handlers.onOpen();
    };

    ws.onmessage = (ev) => {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (handlers.onMessage) handlers.onMessage(msg);
    };

    ws.onclose = () => {
      if (handlers.onClose) handlers.onClose();
      if (!closedManually) scheduleReconnect();
    };

    ws.onerror = () => {
      try { ws.close(); } catch (e) {}
    };
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 2200);
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function close() {
    closedManually = true;
    clearTimeout(reconnectTimer);
    if (ws) { try { ws.close(); } catch (e) {} }
  }

  return { connect, send, close };
}

// ==================== 3D SPATIAL AUDIO PROFILES ====================
// Preserves calibrated pata (0.38 embarked) & pata_ext (0.78 external)
const OGG_PROFILES = {
  pata:         { file: "pata.ogg",      vol: 0.38, refDist: 16, maxDist: 340,  rolloff: 1.35, prio: 2, jitter: 0.045, rev: 0.14, airMinHz: 950,  subBoom: 58, subVol: 0.12, subDur: 0.20 },
  pata_ext:     { file: "pata.ogg",      vol: 0.78, refDist: 23, maxDist: 440,  rolloff: 1.18, prio: 2, jitter: 0.045, rev: 0.24, airMinHz: 750,  subBoom: 54, subVol: 0.22, subDur: 0.24 },
  art:          { file: "art.ogg",       vol: 0.28, refDist: 14, maxDist: 210,  rolloff: 1.45, prio: 1, rev: 0.08, lpHz: 4200 },
  coll:         { file: "coll.ogg",      vol: 0.92, refDist: 24, maxDist: 520,  rolloff: 1.15, prio: 3, jitter: 0.05,  rev: 0.28, airMinHz: 850,  subBoom: 68, subVol: 0.24, subDur: 0.32 },
  can:          { file: "can.ogg",       vol: 0.94, refDist: 34, maxDist: 920,  rolloff: 1.05, prio: 4, jitter: 0.035, rev: 0.38, airMinHz: 680,  subBoom: 82, subVol: 0.24, subDur: 0.38 },
  acan:         { file: "acan.ogg",      vol: 0.84, refDist: 30, maxDist: 820,  rolloff: 1.08, prio: 4, jitter: 0.04,  rev: 0.30, airMinHz: 820,  subBoom: 96, subVol: 0.14, subDur: 0.18 },
  blast:        { file: "blast.ogg",     vol: 0.92, refDist: 32, maxDist: 900,  rolloff: 1.05, prio: 3, jitter: 0.05,  rev: 0.42, airMinHz: 650,  subBoom: 66, subVol: 0.28, subDur: 0.48 },
  breaking:     { file: "breaking.ogg",  vol: 0.88, refDist: 26, maxDist: 620,  rolloff: 1.15, prio: 3, jitter: 0.05,  rev: 0.30, airMinHz: 900,  subBoom: 74, subVol: 0.18, subDur: 0.28 },
  destroyed:    { file: "destroyed.ogg", vol: 0.96, refDist: 42, maxDist: 1150, rolloff: 0.95, prio: 4, jitter: 0.03,  rev: 0.52, airMinHz: 560,  subBoom: 54, subVol: 0.38, subDur: 0.85 },
  bertha_fire:  { file: "can.ogg",       vol: 1.18, refDist: 52, maxDist: 1350, rolloff: 0.92, prio: 5, rate: 0.56, jitter: 0.025, rev: 0.54, airMinHz: 520, subBoom: 74, subVol: 0.46, subDur: 0.78 },
  bertha_blast: { file: "blast.ogg",     vol: 1.22, refDist: 56, maxDist: 1450, rolloff: 0.90, prio: 5, rate: 0.60, jitter: 0.025, rev: 0.60, airMinHz: 480, subBoom: 52, subVol: 0.50, subDur: 0.92 },
  snaiper:      { file: "snaiper.ogg",   vol: 0.88, refDist: 28, maxDist: 760,  rolloff: 1.10, prio: 4, jitter: 0.03,  rev: 0.36, airMinHz: 920,  subBoom: 105, subVol: 0.16, subDur: 0.16 },
  pistol:       { file: "pistol.ogg",    vol: 0.78, refDist: 20, maxDist: 420,  rolloff: 1.25, prio: 4, jitter: 0.045, rev: 0.24, airMinHz: 1150, subBoom: 120, subVol: 0.10, subDur: 0.10 },
  wind:         { file: "wind.ogg",      vol: 0.26, refDist: 10, maxDist: 100,  rolloff: 1.00, prio: 1 }
};

// Outlaw Western Brass Melody (looped while holding [H] with Outlaw Musical Horn on deck)
const OUTLAW_MELODY = [
  { f: 392.00, d: 0.13 }, // G4
  { f: 392.00, d: 0.13 }, // G4
  { f: 392.00, d: 0.13 }, // G4
  { f: 523.25, d: 0.30 }, // C5
  { f: 659.25, d: 0.22 }, // E5
  { f: 0,      d: 0.08 },
  { f: 392.00, d: 0.13 }, // G4
  { f: 392.00, d: 0.13 }, // G4
  { f: 392.00, d: 0.13 }, // G4
  { f: 523.25, d: 0.30 }, // C5
  { f: 659.25, d: 0.24 }, // E5
  { f: 0,      d: 0.10 },
  { f: 523.25, d: 0.16 }, // C5
  { f: 523.25, d: 0.14 }, // C5
  { f: 493.88, d: 0.14 }, // B4
  { f: 493.88, d: 0.14 }, // B4
  { f: 440.00, d: 0.14 }, // A4
  { f: 440.00, d: 0.14 }, // A4
  { f: 392.00, d: 0.38 }, // G4
  { f: 0,      d: 0.18 }
];

function fin(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Subtle warm analog soft-clip curve (transparent at low levels, musical glue on peaks)
function makeWarmSaturatorCurve(drive = 1.28) {
  const n = 1024;
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

// Stereo procedural Desert Canyon Impulse Response (early reflections + dark natural tail)
function createCanyonImpulseBuffer(c, durationSec = 2.05) {
  const rate = c.sampleRate;
  const len = Math.floor(rate * durationSec);
  const buf = c.createBuffer(2, len, rate);

  const earlyTaps = [
    { ms: 28,  ampL: 0.36, ampR: 0.24 },
    { ms: 62,  ampL: 0.22, ampR: 0.32 },
    { ms: 108, ampL: 0.20, ampR: 0.16 },
    { ms: 165, ampL: 0.14, ampR: 0.19 },
    { ms: 240, ampL: 0.10, ampR: 0.08 }
  ];

  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const white = Math.random() * 2 - 1;
      // Progressive low-pass damping so tail sounds warm and open-air, never metallic
      const alpha = 0.26 * (1 - t * 0.72) + 0.04;
      lpState += alpha * (white - lpState);
      const env = Math.pow(1 - t, 2.75) * (1 - Math.exp(-i / (rate * 0.014)));
      out[i] = lpState * env * 0.58;
    }
    for (const tap of earlyTaps) {
      const idx = Math.floor((tap.ms / 1000) * rate);
      if (idx > 2 && idx < len - 3) {
        const amp = ch === 0 ? tap.ampL : tap.ampR;
        out[idx]     += amp * 0.65;
        out[idx + 1] += amp * 0.35;
        out[idx + 2] += amp * 0.15;
      }
    }
  }
  return buf;
}

function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let eqBus = null;
  let reverbBus = null;
  let noiseBufShared = null;
  let muted = false;
  let preloadingStarted = false;

  const MAX_ONE_SHOTS = 32;
  const MAX_LOOPS = 12;

  const bufferCache = new Map();
  const loadingFiles = new Set();
  const activeVoices = [];
  const activeLoops = new Set();
  const activeHorns = new Map();

  let hasListenerPos = false;
  let listenerX = 0, listenerY = 0, listenerZ = 0;

  let windSource = null;
  let windFilter = null;
  let windWarmShelf = null;
  let windGain = null;
  let windActive = false;
  let windShelter = 0;

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();

      // ---- 1. MASTER BUS INPUT ----
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.92;

      // ---- 2. STUDIO 4-BAND EQUALIZER + SUB CLEANUP ----
      const subCleanHP = ctx.createBiquadFilter();
      subCleanHP.type = "highpass";
      subCleanHP.frequency.value = 28;
      subCleanHP.Q.value = 0.7;

      const warmLowShelf = ctx.createBiquadFilter();
      warmLowShelf.type = "lowshelf";
      warmLowShelf.frequency.value = 105;
      warmLowShelf.gain.value = 3.2; // Deep, full low-end body

      const mudCutPeak = ctx.createBiquadFilter();
      mudCutPeak.type = "peaking";
      mudCutPeak.frequency.value = 340;
      mudCutPeak.Q.value = 1.1;
      mudCutPeak.gain.value = -2.2; // Clears boxy midrange mud

      const presencePeak = ctx.createBiquadFilter();
      presencePeak.type = "peaking";
      presencePeak.frequency.value = 3100;
      presencePeak.Q.value = 1.0;
      presencePeak.gain.value = 2.2; // Crisp gunshots, metal & mechanics

      const airShelf = ctx.createBiquadFilter();
      airShelf.type = "highshelf";
      airShelf.frequency.value = 8800;
      airShelf.gain.value = 1.8; // Open studio sheen

      // ---- 3. WARM ANALOG SATURATOR + GLUE COMPRESSOR ----
      const saturator = ctx.createWaveShaper();
      saturator.curve = makeWarmSaturatorCurve(1.24);
      saturator.oversample = "2x";

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -8;
      compressor.knee.value = 16;
      compressor.ratio.value = 3.8;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;

      eqBus = subCleanHP;
      masterGain.connect(subCleanHP);
      subCleanHP.connect(warmLowShelf);
      warmLowShelf.connect(mudCutPeak);
      mudCutPeak.connect(presencePeak);
      presencePeak.connect(airShelf);
      airShelf.connect(saturator);
      saturator.connect(compressor);
      compressor.connect(ctx.destination);

      // ---- 4. SHARED STEREO CANYON REVERB SEND BUS ----
      reverbBus = ctx.createGain();
      reverbBus.gain.value = 1.0;

      const revHP = ctx.createBiquadFilter();
      revHP.type = "highpass";
      revHP.frequency.value = 190;

      const revLP = ctx.createBiquadFilter();
      revLP.type = "lowpass";
      revLP.frequency.value = 2850;

      const convolver = ctx.createConvolver();
      convolver.buffer = createCanyonImpulseBuffer(ctx, 2.05);

      const revReturn = ctx.createGain();
      revReturn.gain.value = 0.30;

      reverbBus.connect(revHP);
      revHP.connect(revLP);
      revLP.connect(convolver);
      convolver.connect(revReturn);
      revReturn.connect(masterGain);

      // ---- 5. SHARED NOISE BUFFER FOR POLISHED SYNTH TRANSIENTS & STEAM ----
      const nLen = Math.floor(ctx.sampleRate * 1.2);
      noiseBufShared = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const nData = noiseBufShared.getChannelData(0);
      for (let i = 0; i < nLen; i++) nData[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!preloadingStarted) {
      preloadingStarted = true;
      preloadAllOggs();
    }
    return ctx;
  }

  function loadOggFile(filename) {
    if (!ctx || bufferCache.has(filename) || loadingFiles.has(filename)) return;
    loadingFiles.add(filename);
    fetch(`/odnr/sfx/${filename}`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
      .then((decoded) => {
        if (decoded) {
          bufferCache.set(filename, decoded);
          if (filename === "wind.ogg" && windActive && !windSource) {
            startWindNode();
          }
        }
      })
      .catch(() => {})
      .finally(() => loadingFiles.delete(filename));
  }

  function preloadAllOggs() {
    const uniqueFiles = new Set(Object.values(OGG_PROFILES).map((p) => p.file));
    for (const f of uniqueFiles) loadOggFile(f);
  }

  function distToListener(x, y, z) {
    if (!hasListenerPos) return 0;
    return Math.hypot(fin(x, 0) - listenerX, fin(y, 0) - listenerY, fin(z, 0) - listenerZ);
  }

  function setPannerPos(p, x, y, z) {
    if (!p || !ctx) return;
    const sx = fin(x, 0), sy = fin(y, 0), sz = fin(z, 0);
    if (p.positionX) {
      p.positionX.value = sx;
      p.positionY.value = sy;
      p.positionZ.value = sz;
    } else if (p.setPosition) {
      p.setPosition(sx, sy, sz);
    }
  }

  function makePanner(x, y, z, refDist, maxDist, rolloff) {
    const p = ctx.createPanner();
    p.panningModel = "equalpower";
    p.distanceModel = "inverse";
    p.refDistance = Math.max(1, fin(refDist, 15));
    p.maxDistance = Math.max(p.refDistance + 1, fin(maxDist, 500));
    p.rolloffFactor = Math.max(0.1, fin(rolloff, 1.0));
    setPannerPos(p, x, y, z);
    return p;
  }

  function updateListener(x, y, z, fx, fy, fz) {
    const sx = fin(x, 0), sy = fin(y, 0), sz = fin(z, 0);
    listenerX = sx; listenerY = sy; listenerZ = sz;
    hasListenerPos = true;

    if (!ctx || ctx.state !== "running") return;
    let dfx = fin(fx, 0), dfy = fin(fy, 0), dfz = fin(fz, -1);
    const len = Math.hypot(dfx, dfy, dfz);
    if (len < 0.0001) { dfx = 0; dfy = 0; dfz = -1; }
    else { dfx /= len; dfy /= len; dfz /= len; }

    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = sx;
      l.positionY.value = sy;
      l.positionZ.value = sz;
      l.forwardX.value = dfx;
      l.forwardY.value = dfy;
      l.forwardZ.value = dfz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else if (l.setPosition) {
      l.setPosition(sx, sy, sz);
      if (l.setOrientation) l.setOrientation(dfx, dfy, dfz, 0, 1, 0);
    }
  }

  // ==================== POLISHED 2D STUDIO SYNTH HELPERS ====================
  function playTone(freq, dur, type = "triangle", vol = 0.14, freqEnd = null, delay = 0, lpHz = 4800, revAmt = 0.12) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + Math.max(0, fin(delay, 0));
    const safeDur = Math.max(0.03, fin(dur, 0.08));
    const safeFreq = Math.max(25, fin(freq, 220));
    const safeVol = Math.max(0.001, Math.min(0.45, fin(vol, 0.12)));

    const osc = c.createOscillator();
    const filt = c.createBiquadFilter();
    const g = c.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(safeFreq, t0);
    if (freqEnd !== null && Number.isFinite(freqEnd)) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + safeDur);
    }

    filt.type = "lowpass";
    filt.frequency.setValueAtTime(Math.max(200, lpHz), t0);
    filt.Q.value = 0.85;

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(safeVol, t0 + Math.min(0.015, safeDur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + safeDur);

    osc.connect(filt);
    filt.connect(g);
    g.connect(masterGain);

    let rSend = null;
    if (revAmt > 0 && reverbBus) {
      rSend = c.createGain();
      rSend.gain.value = revAmt;
      g.connect(rSend);
      rSend.connect(reverbBus);
    }

    osc.onended = () => {
      try {
        osc.disconnect(); filt.disconnect(); g.disconnect();
        if (rSend) rSend.disconnect();
      } catch (e) {}
    };
    osc.start(t0);
    osc.stop(t0 + safeDur + 0.03);
  }

  function playNoiseBurst(dur = 0.08, centerHz = 1200, q = 1.2, vol = 0.12, delay = 0, filterType = "bandpass", revAmt = 0.08) {
    if (muted) return;
    const c = ensureContext();
    if (!c || !noiseBufShared) return;
    const t0 = c.currentTime + Math.max(0, fin(delay, 0));
    const safeDur = Math.max(0.02, fin(dur, 0.08));

    const src = c.createBufferSource();
    src.buffer = noiseBufShared;
    const startOff = Math.random() * Math.max(0.05, noiseBufShared.duration - safeDur - 0.05);

    const filt = c.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(Math.max(80, centerHz), t0);
    filt.Q.value = Math.max(0.4, q);

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.min(0.4, vol), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + safeDur);

    src.connect(filt);
    filt.connect(g);
    g.connect(masterGain);

    let rSend = null;
    if (revAmt > 0 && reverbBus) {
      rSend = c.createGain();
      rSend.gain.value = revAmt;
      g.connect(rSend);
      rSend.connect(reverbBus);
    }

    src.onended = () => {
      try {
        src.disconnect(); filt.disconnect(); g.disconnect();
        if (rSend) rSend.disconnect();
      } catch (e) {}
    };
    src.start(t0, startOff, safeDur + 0.02);
  }

  function play(k) {
    if (muted) return;
    ensureContext();
    const jitter = 1 + (Math.random() - 0.5) * 0.10;
    switch (k) {
      case "step":
        playTone(108 * jitter, 0.06, "sine", 0.08, 52, 0, 500, 0.05);
        playNoiseBurst(0.055, 920 * jitter, 1.4, 0.06, 0, "bandpass", 0.06);
        break;
      case "jump":
        playTone(135, 0.14, "sine", 0.09, 250, 0, 1200, 0.08);
        playNoiseBurst(0.11, 680, 0.9, 0.06, 0.01, "lowpass", 0.08);
        break;
      case "bump":
        playTone(98, 0.20, "triangle", 0.22, 38, 0, 420, 0.18);
        playTone(145, 0.14, "sawtooth", 0.10, 56, 0, 750, 0.14);
        playNoiseBurst(0.10, 480, 1.0, 0.12, 0, "lowpass", 0.12);
        break;
      case "craft":
        playNoiseBurst(0.05, 2400, 2.0, 0.10, 0, "bandpass", 0.18);
        playTone(440, 0.11, "triangle", 0.13, 587, 0.00, 4200, 0.22);
        playTone(659.25, 0.16, "triangle", 0.13, 880, 0.06, 4800, 0.26);
        playTone(1318.5, 0.14, "sine", 0.06, 1318.5, 0.06, 6500, 0.28);
        break;
      case "loot":
        playTone(523.25, 0.12, "triangle", 0.12, null, 0.00, 5200, 0.26);
        playTone(659.25, 0.13, "triangle", 0.13, null, 0.055, 5600, 0.28);
        playTone(783.99, 0.22, "triangle", 0.14, null, 0.11, 6200, 0.34);
        playTone(1567.98, 0.20, "sine", 0.05, null, 0.11, 7500, 0.38);
        break;
      case "door":
        playTone(142, 0.16, "triangle", 0.14, 78, 0.00, 620, 0.18);
        playNoiseBurst(0.11, 520, 1.3, 0.11, 0.01, "bandpass", 0.16);
        playTone(290, 0.06, "square", 0.04, 210, 0.08, 1200, 0.14);
        break;
      case "repair":
        playNoiseBurst(0.04, 2800 * jitter, 2.4, 0.09, 0.00, "bandpass", 0.16);
        playTone(360 * jitter, 0.08, "sawtooth", 0.08, 520 * jitter, 0.00, 2400, 0.18);
        playNoiseBurst(0.045, 3200 * jitter, 2.6, 0.08, 0.065, "bandpass", 0.18);
        playTone(540 * jitter, 0.11, "triangle", 0.10, 740 * jitter, 0.065, 3600, 0.22);
        break;
      case "ladder":
        playTone(215 * jitter, 0.07, "triangle", 0.09, 255 * jitter, 0.00, 1900, 0.14);
        playNoiseBurst(0.04, 1750 * jitter, 2.2, 0.06, 0.00, "bandpass", 0.12);
        playTone(270 * jitter, 0.07, "triangle", 0.09, 320 * jitter, 0.065, 2100, 0.14);
        break;
      case "helm":
        playTone(230, 0.09, "triangle", 0.11, 310, 0.00, 1800, 0.14);
        playNoiseBurst(0.045, 1300, 1.8, 0.07, 0.00, "bandpass", 0.10);
        break;
      case "reload":
        playNoiseBurst(0.065, 1900, 1.6, 0.11, 0.00, "bandpass", 0.16);
        playTone(240, 0.07, "square", 0.05, 170, 0.00, 1100, 0.12);
        playNoiseBurst(0.055, 2600, 2.2, 0.11, 0.11, "bandpass", 0.18);
        playTone(460, 0.09, "triangle", 0.09, 590, 0.11, 2800, 0.18);
        break;
      case "extract":
        playTone(392.00, 0.22, "sawtooth", 0.08, null, 0.00, 2200, 0.34);
        playTone(392.00, 0.22, "triangle", 0.12, null, 0.00, 3200, 0.34);
        playTone(523.25, 0.24, "triangle", 0.14, null, 0.11, 3600, 0.38);
        playTone(659.25, 0.36, "triangle", 0.15, null, 0.22, 4200, 0.44);
        playTone(783.99, 0.40, "sine",     0.10, null, 0.22, 5400, 0.46);
        break;
      case "heavy_pickup":
        playTone(78, 0.22, "sawtooth", 0.16, 52, 0.00, 520, 0.22);
        playTone(138, 0.16, "triangle", 0.15, 195, 0.07, 1400, 0.22);
        playNoiseBurst(0.14, 720, 1.3, 0.12, 0.01, "bandpass", 0.18);
        break;
      case "heavy_drop":
        playTone(115, 0.26, "sawtooth", 0.20, 36, 0.00, 480, 0.28);
        playTone(62,  0.32, "sine",     0.28, 28, 0.00, 220, 0.24);
        playNoiseBurst(0.18, 460, 0.9, 0.18, 0.00, "lowpass", 0.24);
        break;
      case "pass_claim":
        playTone(392.00, 0.16, "triangle", 0.14, null, 0.00, 4400, 0.30);
        playTone(493.88, 0.16, "triangle", 0.15, null, 0.08, 4800, 0.32);
        playTone(587.33, 0.18, "triangle", 0.16, null, 0.16, 5200, 0.36);
        playTone(783.99, 0.40, "triangle", 0.18, null, 0.24, 6200, 0.46);
        playTone(1567.98, 0.36, "sine",    0.07, null, 0.24, 7800, 0.48);
        break;
      default:
        playTone(320, 0.07, "triangle", 0.08, null, 0, 3200, 0.10);
        break;
    }
  }

  // ==================== 3D ONE-SHOT OGG AUDIO (AIR ABSORPTION + REVERB + SUB PUNCH) ====================
  function removeVoice(voice) {
    const idx = activeVoices.indexOf(voice);
    if (idx >= 0) activeVoices.splice(idx, 1);
  }

  function evictLowestPriorityVoice(incomingPrio, incomingDist) {
    let victimIdx = -1;
    let victimScore = Infinity;
    const nowMs = performance.now();

    for (let i = 0; i < activeVoices.length; i++) {
      const v = activeVoices[i];
      const agePenalty = Math.min(250, (nowMs - v.startedAt) * 0.08);
      const score = v.prio * 1000 - v.dist - agePenalty;
      if (score < victimScore) {
        victimScore = score;
        victimIdx = i;
      }
    }
    if (victimIdx < 0) return false;

    const victim = activeVoices[victimIdx];
    const incomingScore = incomingPrio * 1000 - incomingDist;
    if (incomingScore < victimScore && victim.prio > incomingPrio) {
      return false;
    }

    activeVoices.splice(victimIdx, 1);
    victim.evict();
    return true;
  }

  function play3D(k, x, y, z, volScale = 1.0) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const prof = OGG_PROFILES[k];
    if (!prof) { play(k); return; }

    const buf = bufferCache.get(prof.file);
    if (!buf) {
      loadOggFile(prof.file);
      return;
    }

    const dist = distToListener(x, y, z);
    if (dist > prof.maxDist) return;

    const prio = prof.prio || 2;
    if (activeVoices.length >= MAX_ONE_SHOTS) {
      if (!evictLowestPriorityVoice(prio, dist)) return;
    }

    const src = c.createBufferSource();
    src.buffer = buf;

    const baseRate = (prof.rate && Number.isFinite(prof.rate)) ? prof.rate : 1.0;
    const jitter = prof.jitter ? (1 + (Math.random() - 0.5) * 2 * prof.jitter) : 1.0;
    src.playbackRate.value = Math.max(0.35, Math.min(2.0, baseRate * jitter));

    const g = c.createGain();
    const baseGain = Math.max(0.02, Math.min(1.5, prof.vol * fin(volScale, 1.0)));
    const edgeStart = prof.maxDist * 0.80;
    const edgeMult = dist > edgeStart ? Math.max(0.02, 1 - (dist - edgeStart) / (prof.maxDist - edgeStart)) : 1.0;
    g.gain.value = baseGain * edgeMult;

    // Distance-based Air Absorption Filter (natural high-frequency rolloff over distance!)
    const distFrac = Math.max(0, Math.min(1, dist / Math.max(1, prof.maxDist)));
    const isSelfGun = (k === "snaiper" || k === "pistol") && dist < 2.8;
    let airFilter = null;
    if (!isSelfGun && distFrac > 0.04) {
      airFilter = c.createBiquadFilter();
      airFilter.type = "lowpass";
      const minHz = prof.airMinHz || 850;
      const cutoff = minHz + (17500 - minHz) * Math.pow(1 - distFrac, 2.2);
      airFilter.frequency.value = Math.max(minHz, Math.min(18000, cutoff));
      airFilter.Q.value = 0.65;
    }

    let pan = null;
    let revSend = null;
    const outNode = airFilter || g;

    if (airFilter) {
      src.connect(g);
      g.connect(airFilter);
    } else {
      src.connect(g);
    }

    if (isSelfGun) {
      outNode.connect(masterGain);
    } else {
      pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);
      outNode.connect(pan);
      pan.connect(masterGain);
    }

    // Distance-scaled Canyon Reverb Send (far cannons & explosions echo across the wasteland!)
    const baseRev = prof.rev || 0;
    if (baseRev > 0 && reverbBus) {
      revSend = c.createGain();
      const revScale = baseRev * (0.65 + distFrac * 0.95);
      revSend.gain.value = Math.min(0.85, revScale);
      (pan || outNode).connect(revSend);
      revSend.connect(reverbBus);
    }

    // Warm Sub-Bass Punch Layer (gives cannons, Bertha-X, impacts & titan steps real weight!)
    let subOsc = null, subGain = null;
    if (prof.subBoom && prof.subVol) {
      const t0 = c.currentTime;
      const sDur = prof.subDur || 0.38;
      subOsc = c.createOscillator();
      subGain = c.createGain();
      subOsc.type = "sine";
      subOsc.frequency.setValueAtTime(prof.subBoom * jitter, t0);
      subOsc.frequency.exponentialRampToValueAtTime(Math.max(22, prof.subBoom * 0.38), t0 + sDur * 0.92);

      const sPeak = Math.min(0.55, prof.subVol * fin(volScale, 1.0) * edgeMult);
      subGain.gain.setValueAtTime(0.0001, t0);
      subGain.gain.linearRampToValueAtTime(sPeak, t0 + 0.016);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + sDur);

      subOsc.connect(subGain);
      subGain.connect(pan || masterGain);
      subOsc.start(t0);
      subOsc.stop(t0 + sDur + 0.03);
      subOsc.onended = () => {
        try { subOsc.disconnect(); subGain.disconnect(); } catch (e) {}
      };
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      removeVoice(voice);
      try {
        src.disconnect();
        g.disconnect();
        if (airFilter) airFilter.disconnect();
        if (revSend) revSend.disconnect();
        if (pan) pan.disconnect();
      } catch (e) {}
    };

    const voice = {
      k,
      prio,
      dist,
      startedAt: performance.now(),
      evict() {
        if (cleaned) return;
        cleaned = true;
        try {
          const t = c.currentTime;
          const cur = Number.isFinite(g.gain.value) ? Math.max(0.0001, g.gain.value) : 0.0001;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(cur, t);
          g.gain.linearRampToValueAtTime(0.0001, t + 0.018);
          setTimeout(() => {
            try {
              src.stop(); src.disconnect(); g.disconnect();
              if (airFilter) airFilter.disconnect();
              if (revSend) revSend.disconnect();
              if (subOsc) { subOsc.stop(); subOsc.disconnect(); }
              if (subGain) subGain.disconnect();
              if (pan) pan.disconnect();
            } catch (e) {}
          }, 26);
        } catch (e) {}
      }
    };

    activeVoices.push(voice);
    src.onended = cleanup;
    src.start(0);
  }

  // ==================== 3D LOOPING JOINT MOTOR AUDIO (art.ogg WITH WARM TONE FILTER) ====================
  function startLoop3D(k, x, y, z, volScale = 1.0, rate = 1.0) {
    if (muted) return null;
    const c = ensureContext();
    if (!c) return null;
    const prof = OGG_PROFILES[k];
    if (!prof) return null;
    const buf = bufferCache.get(prof.file);
    if (!buf) { loadOggFile(prof.file); return null; }

    const dist = distToListener(x, y, z);
    if (dist > prof.maxDist) return null;

    if (activeLoops.size >= MAX_LOOPS) {
      let farthest = null;
      let maxD = dist;
      for (const l of activeLoops) {
        if (l.lastDist > maxD) { maxD = l.lastDist; farthest = l; }
      }
      if (!farthest) return null;
      farthest.stop();
    }

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const initRate = Math.max(0.4, Math.min(2.0, fin(rate, 1.0)));
    src.playbackRate.value = initRate;

    const toneFilter = c.createBiquadFilter();
    toneFilter.type = "lowpass";
    toneFilter.frequency.value = prof.lpHz || 4500;
    toneFilter.Q.value = 0.7;

    const g = c.createGain();
    const now = c.currentTime;
    const initVol = Math.max(0.001, Math.min(1.0, prof.vol * fin(volScale, 1.0)));
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setTargetAtTime(initVol, now, 0.045);

    const pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);
    src.connect(toneFilter);
    toneFilter.connect(g);
    g.connect(pan);
    pan.connect(masterGain);

    let revSend = null;
    if (prof.rev && reverbBus) {
      revSend = c.createGain();
      revSend.gain.value = prof.rev;
      pan.connect(revSend);
      revSend.connect(reverbBus);
    }

    src.start(0);

    let stopped = false;
    let lastParamMs = performance.now();
    let lastGain = initVol;
    let lastRate = initRate;

    const ctrl = {
      lastDist: dist,
      update(nx, ny, nz, nRate = 1.0, nVol = 1.0) {
        if (stopped || !ctx) return;
        ctrl.lastDist = distToListener(nx, ny, nz);
        setPannerPos(pan, nx, ny, nz);

        const nowMs = performance.now();
        if ((nowMs - lastParamMs) < 40) return;
        lastParamMs = nowMs;

        const safeRate = Math.max(0.4, Math.min(2.0, fin(nRate, 1.0)));
        const safeVol = Math.max(0.001, Math.min(1.0, prof.vol * fin(nVol, 1.0)));
        const t = ctx.currentTime;

        if (Math.abs(safeRate - lastRate) > 0.015) {
          lastRate = safeRate;
          src.playbackRate.setTargetAtTime(safeRate, t, 0.05);
        }
        if (Math.abs(safeVol - lastGain) > 0.01) {
          lastGain = safeVol;
          g.gain.setTargetAtTime(safeVol, t, 0.05);
        }
      },
      stop() {
        if (stopped) return;
        stopped = true;
        activeLoops.delete(ctrl);
        if (!ctx) return;
        const t = ctx.currentTime;
        try {
          const cur = Number.isFinite(g.gain.value) ? Math.max(0.0001, g.gain.value) : 0.0001;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(cur, t);
          g.gain.linearRampToValueAtTime(0.0001, t + 0.08);
          setTimeout(() => {
            try {
              src.stop(); src.disconnect(); toneFilter.disconnect();
              g.disconnect(); pan.disconnect();
              if (revSend) revSend.disconnect();
            } catch (e) {}
          }, 110);
        } catch (e) {}
      }
    };
    activeLoops.add(ctrl);
    return ctrl;
  }

  // ==================== 3D STUDIO WALKER HORNS (5-CHIME TRAIN + BRASS MELODY) ====================
  function createTrainHornNode(x, y, z) {
    const c = ctx;
    const now = c.currentTime;
    const pan = makePanner(x, y, z, 40, 780, 1.02);

    const outGain = c.createGain();
    outGain.gain.setValueAtTime(0.0001, now);
    outGain.gain.linearRampToValueAtTime(0.40, now + 0.16);

    // Brass horn body formant + warm lowpass sweep on attack
    const bodyShelf = c.createBiquadFilter();
    bodyShelf.type = "lowshelf";
    bodyShelf.frequency.value = 260;
    bodyShelf.gain.value = 4.0;

    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(580, now);
    filter.frequency.exponentialRampToValueAtTime(1420, now + 0.18);
    filter.Q.setValueAtTime(2.6, now);

    // Rich 5-chime locomotive chord (D#3, F#3, A#3, C#4, D#4)
    const freqs = [155.56, 185.00, 233.08, 277.18, 311.13];
    const oscs = freqs.map((f, idx) => {
      const osc = c.createOscillator();
      const og = c.createGain();
      osc.type = idx >= 3 ? "triangle" : "sawtooth";
      osc.frequency.setValueAtTime(f * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(f, now + 0.19);
      osc.detune.setValueAtTime((idx - 2) * 5.5, now);
      og.gain.value = idx >= 3 ? 0.14 : 0.23;
      osc.connect(og);
      og.connect(bodyShelf);
      osc.start(now);
      return { osc, og };
    });

    // Pressurized steam/air rush layer
    let noiseSrc = null, noiseBand = null, noiseGain = null;
    if (noiseBufShared) {
      noiseSrc = c.createBufferSource();
      noiseSrc.buffer = noiseBufShared;
      noiseSrc.loop = true;
      noiseBand = c.createBiquadFilter();
      noiseBand.type = "bandpass";
      noiseBand.frequency.value = 1750;
      noiseBand.Q.value = 1.5;
      noiseGain = c.createGain();
      noiseGain.gain.value = 0.055;
      noiseSrc.connect(noiseBand);
      noiseBand.connect(noiseGain);
      noiseGain.connect(outGain);
      noiseSrc.start(now);
    }

    bodyShelf.connect(filter);
    filter.connect(outGain);
    outGain.connect(pan);
    pan.connect(masterGain);

    let revSend = null;
    if (reverbBus) {
      revSend = c.createGain();
      revSend.gain.value = 0.50;
      pan.connect(revSend);
      revSend.connect(reverbBus);
    }

    let stopped = false;
    return {
      style: "train",
      updatePos(nx, ny, nz) { if (!stopped) setPannerPos(pan, nx, ny, nz); },
      stop() {
        if (stopped) return;
        stopped = true;
        const t = c.currentTime;
        try {
          const cur = Number.isFinite(outGain.gain.value) ? Math.max(0.0001, outGain.gain.value) : 0.0001;
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(cur, t);
          outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.30);
          filter.frequency.exponentialRampToValueAtTime(420, t + 0.28);
          for (const o of oscs) o.osc.frequency.linearRampToValueAtTime(o.osc.frequency.value * 0.96, t + 0.28);
          setTimeout(() => {
            try {
              for (const o of oscs) { o.osc.stop(); o.osc.disconnect(); o.og.disconnect(); }
              if (noiseSrc) { noiseSrc.stop(); noiseSrc.disconnect(); noiseBand.disconnect(); noiseGain.disconnect(); }
              bodyShelf.disconnect(); filter.disconnect(); outGain.disconnect(); pan.disconnect();
              if (revSend) revSend.disconnect();
            } catch (e) {}
          }, 360);
        } catch (e) {}
      }
    };
  }

  function createMusicalHornNode(x, y, z) {
    const c = ctx;
    const pan = makePanner(x, y, z, 40, 780, 1.02);
    const outGain = c.createGain();
    outGain.gain.value = 0.44;

    const warmPeak = c.createBiquadFilter();
    warmPeak.type = "peaking";
    warmPeak.frequency.value = 1150;
    warmPeak.Q.value = 1.4;
    warmPeak.gain.value = 3.5;

    warmPeak.connect(outGain);
    outGain.connect(pan);
    pan.connect(masterGain);

    let revSend = null;
    if (reverbBus) {
      revSend = c.createGain();
      revSend.gain.value = 0.46;
      pan.connect(revSend);
      revSend.connect(reverbBus);
    }

    let stopped = false;
    let noteIdx = 0;
    let timerId = null;

    function playNextNote() {
      if (stopped || !ctx) return;
      const note = OUTLAW_MELODY[noteIdx];
      noteIdx = (noteIdx + 1) % OUTLAW_MELODY.length;

      if (note.f > 0) {
        const t0 = c.currentTime;
        const dur = Math.max(0.06, note.d * 0.90);

        // Authentic brass filter swell per note (blatty warm attack -> golden sustain)
        const noteFilt = c.createBiquadFilter();
        noteFilt.type = "lowpass";
        noteFilt.Q.value = 2.1;
        noteFilt.frequency.setValueAtTime(620, t0);
        noteFilt.frequency.exponentialRampToValueAtTime(3200, t0 + 0.035);
        noteFilt.frequency.exponentialRampToValueAtTime(1950, t0 + dur);
        noteFilt.connect(warmPeak);

        const layers = [
          { mult: 1.0, type: "sawtooth", detune: -4.0, peak: 0.22 },
          { mult: 1.0, type: "sawtooth", detune:  4.0, peak: 0.20 },
          { mult: 2.0, type: "triangle", detune:  2.5, peak: 0.11 }
        ];
        for (const lyr of layers) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = lyr.type;
          osc.frequency.setValueAtTime(note.f * lyr.mult, t0);
          osc.detune.setValueAtTime(lyr.detune, t0);
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(lyr.peak, t0 + 0.016);
          g.gain.setValueAtTime(lyr.peak * 0.88, t0 + dur * 0.72);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
          osc.connect(g);
          g.connect(noteFilt);
          osc.onended = () => {
            try { osc.disconnect(); g.disconnect(); } catch (e) {}
          };
          osc.start(t0);
          osc.stop(t0 + dur + 0.03);
        }
        setTimeout(() => { try { noteFilt.disconnect(); } catch (e) {} }, Math.round((dur + 0.08) * 1000));
      }

      timerId = setTimeout(playNextNote, Math.round(note.d * 1000));
    }

    playNextNote();

    return {
      style: "musical",
      updatePos(nx, ny, nz) { if (!stopped) setPannerPos(pan, nx, ny, nz); },
      stop() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timerId);
        const t = c.currentTime;
        try {
          const cur = Number.isFinite(outGain.gain.value) ? Math.max(0.0001, outGain.gain.value) : 0.0001;
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(cur, t);
          outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
          setTimeout(() => {
            try {
              warmPeak.disconnect(); outGain.disconnect(); pan.disconnect();
              if (revSend) revSend.disconnect();
            } catch (e) {}
          }, 210);
        } catch (e) {}
      }
    };
  }

  function setWalkerHorn(walkerId, active, style, x, y, z) {
    const existing = activeHorns.get(walkerId);
    const wantStyle = style === "musical" ? "musical" : "train";

    if (!active || muted || distToListener(x, y, z) > 780) {
      if (existing) {
        existing.stop();
        activeHorns.delete(walkerId);
      }
      return;
    }

    const c = ensureContext();
    if (!c) return;

    if (existing && existing.style === wantStyle) {
      existing.updatePos(x, y, z);
      return;
    }
    if (existing) {
      existing.stop();
      activeHorns.delete(walkerId);
    }

    const node = wantStyle === "musical"
      ? createMusicalHornNode(x, y, z)
      : createTrainHornNode(x, y, z);
    activeHorns.set(walkerId, node);
  }

  function stopAllHorns() {
    for (const ctrl of activeHorns.values()) ctrl.stop();
    activeHorns.clear();
  }

  function stopAllLoops3D() {
    for (const ctrl of Array.from(activeLoops)) ctrl.stop();
    activeLoops.clear();
    while (activeVoices.length > 0) activeVoices.pop().evict();
    stopAllHorns();
  }

  // ==================== DYNAMIC WARM MUFFLED WIND LOOP ====================
  function startWindNode() {
    if (!ctx || windSource) return;
    const buf = bufferCache.get("wind.ogg");
    if (!buf) { loadOggFile("wind.ogg"); return; }

    windSource = ctx.createBufferSource();
    windSource.buffer = buf;
    windSource.loop = true;

    windWarmShelf = ctx.createBiquadFilter();
    windWarmShelf.type = "lowshelf";
    windWarmShelf.frequency.value = 240;
    windWarmShelf.gain.value = 2.8;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 1800;
    windFilter.Q.value = 0.7;

    windGain = ctx.createGain();
    windGain.gain.value = 0.001;

    windSource.connect(windWarmShelf);
    windWarmShelf.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSource.start(0);
    applyWindParams();
  }

  function applyWindParams() {
    if (!ctx || !windGain || !windFilter) return;
    const t = ctx.currentTime;
    const sh = Math.max(0, Math.min(1, fin(windShelter, 0)));
    const targetFreq = 2200 * (1 - sh * 0.86) + 175;
    const targetVol = windActive ? (OGG_PROFILES.wind.vol * (1 - sh * 0.72)) : 0.0001;
    windFilter.frequency.setTargetAtTime(targetFreq, t, 0.14);
    windGain.gain.setTargetAtTime(Math.max(0.0001, targetVol), t, 0.14);
  }

  function updateWind(active, shelter = 0) {
    windActive = Boolean(active);
    windShelter = fin(shelter, 0);
    if (!windActive) {
      if (windSource) {
        try {
          windSource.stop(); windSource.disconnect();
          if (windWarmShelf) windWarmShelf.disconnect();
          windFilter.disconnect(); windGain.disconnect();
        } catch (e) {}
        windSource = null; windWarmShelf = null; windFilter = null; windGain = null;
      }
      return;
    }
    if (!ctx) return;
    if (!windSource) startWindNode();
    else applyWindParams();
  }

  function unlock() {
    ensureContext();
    if (windActive && !windSource) startWindNode();
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, ctx.currentTime, 0.03);
    }
    if (muted) stopAllLoops3D();
    return muted;
  }

  return {
    unlock,
    toggleMute,
    updateListener,
    play,
    play3D,
    startLoop3D,
    setWalkerHorn,
    stopAllHorns,
    stopAllLoops3D,
    updateWind
  };
}

export const SFX = createAudioEngine();
