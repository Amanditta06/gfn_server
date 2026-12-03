// =========================================================================
// odnr/clientNet.js — Outlaw Desert: No Return Network & 3D Spatial Audio
// WebSocket Auto-Reconnect • 3D HRTF OGG Audio (/odnr/sfx) • pata_ext vs pata
// Ground+Air Joint Motor Loop (art) • Dynamic Muffled Wind • Outlaw Pass SFX
// 3D Synthesized Locomotive Train Horn + Outlaw Musical Brass Horn (Hold H)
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

// ==================== 3D SPATIAL AUDIO ENGINE (OGG + PROCEDURAL SYNTH) ====================
const OGG_PROFILES = {
  pata:      { file: "pata.ogg",      vol: 0.72, refDist: 16, maxDist: 340, rolloff: 1.35 },
  pata_ext:  { file: "pata.ogg",      vol: 0.94, refDist: 23, maxDist: 440, rolloff: 1.18 },
  art:       { file: "art.ogg",       vol: 0.42, refDist: 14, maxDist: 210, rolloff: 1.45 },
  coll:      { file: "coll.ogg",      vol: 1.00, refDist: 24, maxDist: 520, rolloff: 1.15 },
  can:       { file: "can.ogg",       vol: 1.00, refDist: 34, maxDist: 920, rolloff: 1.05 },
  acan:      { file: "acan.ogg",      vol: 0.88, refDist: 30, maxDist: 820, rolloff: 1.08 },
  blast:     { file: "blast.ogg",     vol: 1.00, refDist: 32, maxDist: 900, rolloff: 1.05 },
  breaking:  { file: "breaking.ogg",  vol: 0.96, refDist: 26, maxDist: 620, rolloff: 1.15 },
  destroyed: { file: "destroyed.ogg", vol: 1.05, refDist: 42, maxDist: 1150, rolloff: 0.95 },
  snaiper:   { file: "snaiper.ogg",   vol: 0.92, refDist: 28, maxDist: 760, rolloff: 1.10 },
  pistol:    { file: "pistol.ogg",    vol: 0.80, refDist: 20, maxDist: 420, rolloff: 1.25 },
  wind:      { file: "wind.ogg",      vol: 0.28, refDist: 10, maxDist: 100, rolloff: 1.00 }
};

// Outlaw Western Brass Melody (looped while holding [H] with Outlaw Musical Horn on deck)
// Frequencies in Hz; 0 = short rest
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

function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let muted = false;
  let preloadingStarted = false;

  const bufferCache = new Map();
  const loadingFiles = new Set();
  const activeLoops = new Set();
  const activeHorns = new Map(); // walkerId -> horn controller

  // Dynamic ambient wind state
  let windSource = null;
  let windFilter = null;
  let windGain = null;
  let windActive = false;
  let windShelter = 0;

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.92;
      masterGain.connect(ctx.destination);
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

  function makePanner(x, y, z, refDist, maxDist, rolloff) {
    const p = ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = rolloff;
    const now = ctx.currentTime;
    if (p.positionX) {
      p.positionX.setValueAtTime(x, now);
      p.positionY.setValueAtTime(y, now);
      p.positionZ.setValueAtTime(z, now);
    } else {
      p.setPosition(x, y, z);
    }
    return p;
  }

  function setPannerPos(p, x, y, z) {
    if (!p || !ctx) return;
    const now = ctx.currentTime;
    if (p.positionX) {
      p.positionX.setTargetAtTime(x, now, 0.03);
      p.positionY.setTargetAtTime(y, now, 0.03);
      p.positionZ.setTargetAtTime(z, now, 0.03);
    } else {
      p.setPosition(x, y, z);
    }
  }

  function updateListener(x, y, z, fx, fy, fz) {
    if (!ctx || ctx.state !== "running") return;
    const l = ctx.listener;
    const now = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(x, now, 0.02);
      l.positionY.setTargetAtTime(y, now, 0.02);
      l.positionZ.setTargetAtTime(z, now, 0.02);
      l.forwardX.setTargetAtTime(fx, now, 0.02);
      l.forwardY.setTargetAtTime(fy, now, 0.02);
      l.forwardZ.setTargetAtTime(fz, now, 0.02);
      l.upX.setTargetAtTime(0, now, 0.02);
      l.upY.setTargetAtTime(1, now, 0.02);
      l.upZ.setTargetAtTime(0, now, 0.02);
    } else if (l.setPosition) {
      l.setPosition(x, y, z);
      if (l.setOrientation) l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  // ==================== 2D UI & INTERACTION SYNTH SOUNDS ====================
  function playTone(freq, dur, type = "triangle", vol = 0.16, freqEnd = null, delay = 0) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function play(k) {
    if (muted) return;
    ensureContext();
    switch (k) {
      case "step":    playTone(135, 0.055, "triangle", 0.08, 70); break;
      case "jump":    playTone(165, 0.11, "sine", 0.10, 290); break;
      case "bump":    playTone(110, 0.16, "sawtooth", 0.16, 48); break;
      case "craft":   playTone(440, 0.09, "triangle", 0.14, 620); playTone(660, 0.12, "triangle", 0.12, 880, 0.06); break;
      case "loot":    playTone(523, 0.08, "sine", 0.14); playTone(659, 0.08, "sine", 0.14, null, 0.06); playTone(784, 0.14, "sine", 0.15, null, 0.12); break;
      case "door":    playTone(170, 0.14, "square", 0.09, 115); break;
      case "repair":  playTone(320, 0.07, "sawtooth", 0.11, 510); playTone(480, 0.09, "triangle", 0.11, 690, 0.07); break;
      case "ladder":  playTone(230, 0.06, "triangle", 0.10, 280); playTone(290, 0.06, "triangle", 0.10, 340, 0.06); break;
      case "helm":    playTone(280, 0.08, "triangle", 0.12, 360); break;
      case "reload":  playTone(260, 0.07, "square", 0.09, 190); playTone(420, 0.09, "square", 0.09, 520, 0.10); break;
      case "extract": playTone(392, 0.12, "triangle", 0.14); playTone(523, 0.12, "triangle", 0.14, null, 0.10); playTone(659, 0.18, "triangle", 0.16, null, 0.20); break;
      case "pass_claim":
        playTone(392.0, 0.11, "triangle", 0.16, null, 0.00);
        playTone(493.9, 0.11, "triangle", 0.16, null, 0.08);
        playTone(587.3, 0.12, "triangle", 0.17, null, 0.16);
        playTone(784.0, 0.28, "triangle", 0.20, null, 0.24);
        break;
      default: playTone(320, 0.06, "sine", 0.08); break;
    }
  }

  // ==================== 3D ONE-SHOT OGG AUDIO ====================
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

    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = Math.max(0.02, Math.min(1.8, prof.vol * volScale));
    const pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);

    src.connect(g);
    g.connect(pan);
    pan.connect(masterGain);
    src.start(0);
    src.onended = () => {
      try { src.disconnect(); g.disconnect(); pan.disconnect(); } catch (e) {}
    };
  }

  // ==================== 3D LOOPING JOINT MOTOR AUDIO (art.ogg) ====================
  function startLoop3D(k, x, y, z, volScale = 1.0, rate = 1.0) {
    if (muted) return null;
    const c = ensureContext();
    if (!c) return null;
    const prof = OGG_PROFILES[k];
    if (!prof) return null;
    const buf = bufferCache.get(prof.file);
    if (!buf) { loadOggFile(prof.file); return null; }

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = Math.max(0.4, Math.min(2.0, rate));

    const g = c.createGain();
    const now = c.currentTime;
    const targetGain = Math.max(0.001, prof.vol * volScale);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(targetGain, now + 0.05);

    const pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);
    src.connect(g);
    g.connect(pan);
    pan.connect(masterGain);
    src.start(0);

    let stopped = false;
    const ctrl = {
      update(nx, ny, nz, nRate = 1.0, nVol = 1.0) {
        if (stopped || !ctx) return;
        const t = ctx.currentTime;
        setPannerPos(pan, nx, ny, nz);
        src.playbackRate.setTargetAtTime(Math.max(0.4, Math.min(2.0, nRate)), t, 0.04);
        g.gain.setTargetAtTime(Math.max(0.001, prof.vol * nVol), t, 0.05);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        activeLoops.delete(ctrl);
        if (!ctx) return;
        const t = ctx.currentTime;
        try {
          g.gain.cancelScheduledValues(t);
          g.gain.setTargetAtTime(0.0001, t, 0.04);
          setTimeout(() => {
            try { src.stop(); src.disconnect(); g.disconnect(); pan.disconnect(); } catch (e) {}
          }, 180);
        } catch (e) {}
      }
    };
    activeLoops.add(ctrl);
    return ctrl;
  }

  // ==================== 3D SYNTHESIZED WALKER HORNS (TRAIN + MUSICAL MELODY) ====================
  function createTrainHornNode(x, y, z) {
    const c = ctx;
    const now = c.currentTime;
    const pan = makePanner(x, y, z, 38, 760, 1.05);
    const outGain = c.createGain();
    outGain.gain.setValueAtTime(0.0001, now);
    outGain.gain.linearRampToValueAtTime(0.42, now + 0.14);

    // Warm locomotive horn filter (brass/steam resonance)
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1180, now);
    filter.Q.setValueAtTime(2.6, now);

    // Classic 3-chime locomotive train chord (D#3 + F#3 + A#3 + subtle octave harmonic)
    const freqs = [155.56, 185.00, 233.08, 311.13];
    const oscs = freqs.map((f, idx) => {
      const osc = c.createOscillator();
      const og = c.createGain();
      osc.type = idx === 3 ? "triangle" : "sawtooth";
      osc.frequency.setValueAtTime(f * 0.96, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.16);
      osc.detune.setValueAtTime((idx - 1.5) * 4.5, now);
      og.gain.value = idx === 3 ? 0.16 : 0.28;
      osc.connect(og);
      og.connect(filter);
      osc.start(now);
      return { osc, og };
    });

    // Subtle steam air-hiss texture inside the horn
    const noiseLen = Math.floor(c.sampleRate * 0.6);
    const noiseBuf = c.createBuffer(1, noiseLen, c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = (Math.random() * 2 - 1) * 0.14;
    const noiseSrc = c.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;
    const noiseBand = c.createBiquadFilter();
    noiseBand.type = "bandpass";
    noiseBand.frequency.value = 1850;
    noiseBand.Q.value = 1.4;
    const noiseGain = c.createGain();
    noiseGain.gain.value = 0.08;
    noiseSrc.connect(noiseBand);
    noiseBand.connect(noiseGain);
    noiseGain.connect(outGain);
    noiseSrc.start(now);

    filter.connect(outGain);
    outGain.connect(pan);
    pan.connect(masterGain);

    let stopped = false;
    return {
      style: "train",
      updatePos(nx, ny, nz) { if (!stopped) setPannerPos(pan, nx, ny, nz); },
      stop() {
        if (stopped) return;
        stopped = true;
        const t = c.currentTime;
        try {
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(Math.max(0.0001, outGain.gain.value), t);
          outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
          for (const o of oscs) o.osc.frequency.linearRampToValueAtTime(o.osc.frequency.value * 0.97, t + 0.26);
          setTimeout(() => {
            try {
              for (const o of oscs) { o.osc.stop(); o.osc.disconnect(); o.og.disconnect(); }
              noiseSrc.stop(); noiseSrc.disconnect(); noiseBand.disconnect(); noiseGain.disconnect();
              filter.disconnect(); outGain.disconnect(); pan.disconnect();
            } catch (e) {}
          }, 340);
        } catch (e) {}
      }
    };
  }

  function createMusicalHornNode(x, y, z) {
    const c = ctx;
    const pan = makePanner(x, y, z, 38, 760, 1.05);
    const outGain = c.createGain();
    outGain.gain.value = 0.48;

    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2600;
    filter.Q.value = 2.2;

    filter.connect(outGain);
    outGain.connect(pan);
    pan.connect(masterGain);

    let stopped = false;
    let noteIdx = 0;
    let timerId = null;

    function playNextNote() {
      if (stopped || !ctx) return;
      const note = OUTLAW_MELODY[noteIdx];
      noteIdx = (noteIdx + 1) % OUTLAW_MELODY.length;

      if (note.f > 0) {
        const t0 = c.currentTime;
        const dur = Math.max(0.06, note.d * 0.88);
        // Dual brass calliope voices (fundamental + subtle fifth/octave shimmer)
        for (const mult of [1.0, 2.0]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = mult === 1.0 ? "sawtooth" : "triangle";
          osc.frequency.setValueAtTime(note.f * mult, t0);
          osc.detune.setValueAtTime(mult === 1.0 ? 0 : 3.5, t0);
          const peak = mult === 1.0 ? 0.34 : 0.14;
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(peak, t0 + 0.015);
          g.gain.setValueAtTime(peak * 0.88, t0 + dur * 0.72);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
          osc.connect(g);
          g.connect(filter);
          osc.start(t0);
          osc.stop(t0 + dur + 0.03);
        }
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
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(Math.max(0.0001, outGain.gain.value), t);
          outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
          setTimeout(() => {
            try { filter.disconnect(); outGain.disconnect(); pan.disconnect(); } catch (e) {}
          }, 190);
        } catch (e) {}
      }
    };
  }

  function setWalkerHorn(walkerId, active, style, x, y, z) {
    const existing = activeHorns.get(walkerId);
    const wantStyle = style === "musical" ? "musical" : "train";

    if (!active || muted) {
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
    stopAllHorns();
  }

  // ==================== DYNAMIC MUFFLED WIND LOOP ====================
  function startWindNode() {
    if (!ctx || windSource) return;
    const buf = bufferCache.get("wind.ogg");
    if (!buf) { loadOggFile("wind.ogg"); return; }

    windSource = ctx.createBufferSource();
    windSource.buffer = buf;
    windSource.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 1800;

    windGain = ctx.createGain();
    windGain.gain.value = 0.001;

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSource.start(0);
    applyWindParams();
  }

  function applyWindParams() {
    if (!ctx || !windGain || !windFilter) return;
    const t = ctx.currentTime;
    const sh = Math.max(0, Math.min(1, windShelter));
    const targetFreq = 2400 * (1 - sh * 0.85) + 180;
    const targetVol = windActive ? (OGG_PROFILES.wind.vol * (1 - sh * 0.72)) : 0.0001;
    windFilter.frequency.setTargetAtTime(targetFreq, t, 0.14);
    windGain.gain.setTargetAtTime(Math.max(0.0001, targetVol), t, 0.14);
  }

  function updateWind(active, shelter = 0) {
    windActive = Boolean(active);
    windShelter = shelter;
    if (!windActive) {
      if (windSource) {
        try { windSource.stop(); windSource.disconnect(); windFilter.disconnect(); windGain.disconnect(); } catch (e) {}
        windSource = null; windFilter = null; windGain = null;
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
