// =========================================================================
// odnr/clientNet.js — Outlaw Desert: No Return Network & 3D Spatial Audio
// Bertha-X 420mm Siege Mortar Fire/Blast (Deep Pitch + Sub-Bass Shockwave)
// Heavy Carry Pickup/Drop SFX • Distance-Culled + Priority Voice-Stealing
// EqualPower 3D Audio + Limiter • pata (0.38) / pata_ext (0.78)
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
  pata:         { file: "pata.ogg",      vol: 0.38, refDist: 16, maxDist: 340,  rolloff: 1.35, prio: 2 },
  pata_ext:     { file: "pata.ogg",      vol: 0.78, refDist: 23, maxDist: 440,  rolloff: 1.18, prio: 2 },
  art:          { file: "art.ogg",       vol: 0.28, refDist: 14, maxDist: 210,  rolloff: 1.45, prio: 1 },
  coll:         { file: "coll.ogg",      vol: 0.92, refDist: 24, maxDist: 520,  rolloff: 1.15, prio: 3 },
  can:          { file: "can.ogg",       vol: 0.94, refDist: 34, maxDist: 920,  rolloff: 1.05, prio: 4 },
  acan:         { file: "acan.ogg",      vol: 0.84, refDist: 30, maxDist: 820,  rolloff: 1.08, prio: 4 },
  blast:        { file: "blast.ogg",     vol: 0.92, refDist: 32, maxDist: 900,  rolloff: 1.05, prio: 3 },
  breaking:     { file: "breaking.ogg",  vol: 0.88, refDist: 26, maxDist: 620,  rolloff: 1.15, prio: 3 },
  destroyed:    { file: "destroyed.ogg", vol: 0.96, refDist: 42, maxDist: 1150, rolloff: 0.95, prio: 4 },
  bertha_fire:  { file: "can.ogg",       vol: 1.18, refDist: 52, maxDist: 1350, rolloff: 0.92, prio: 5, rate: 0.56, subBoom: 76 },
  bertha_blast: { file: "blast.ogg",     vol: 1.22, refDist: 56, maxDist: 1450, rolloff: 0.90, prio: 5, rate: 0.60, subBoom: 56 },
  snaiper:      { file: "snaiper.ogg",   vol: 0.88, refDist: 28, maxDist: 760,  rolloff: 1.10, prio: 4 },
  pistol:       { file: "pistol.ogg",    vol: 0.78, refDist: 20, maxDist: 420,  rolloff: 1.25, prio: 4 },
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

function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let muted = false;
  let preloadingStarted = false;

  const MAX_ONE_SHOTS = 32;
  const MAX_LOOPS = 12;

  const bufferCache = new Map();
  const loadingFiles = new Set();
  const activeVoices = [];
  const activeLoops = new Set();
  const activeHorns = new Map();

  // Tracked listener position for fast distance culling & voice priority
  let hasListenerPos = false;
  let listenerX = 0, listenerY = 0, listenerZ = 0;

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
      masterGain.gain.value = muted ? 0 : 0.90;

      // Gentle master limiter prevents digital clipping / driver muting without pumping gunfire
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -6;
      compressor.knee.value = 14;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.12;

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);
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

  // ==================== 2D UI & INTERACTION SYNTH SOUNDS ====================
  function playTone(freq, dur, type = "triangle", vol = 0.16, freqEnd = null, delay = 0) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + Math.max(0, fin(delay, 0));
    const safeDur = Math.max(0.03, fin(dur, 0.08));
    const safeFreq = Math.max(25, fin(freq, 220));
    const safeVol = Math.max(0.001, Math.min(0.4, fin(vol, 0.12)));

    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(safeFreq, t0);
    if (freqEnd !== null && Number.isFinite(freqEnd)) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + safeDur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(safeVol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + safeDur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + safeDur + 0.02);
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
      case "heavy_pickup":
        playTone(95, 0.14, "sawtooth", 0.18, 62, 0.00);
        playTone(160, 0.12, "triangle", 0.14, 210, 0.08);
        break;
      case "heavy_drop":
        playTone(125, 0.19, "sawtooth", 0.22, 42, 0.00);
        playTone(72, 0.22, "sine", 0.20, 34, 0.03);
        break;
      case "pass_claim":
        playTone(392.0, 0.11, "triangle", 0.16, null, 0.00);
        playTone(493.9, 0.11, "triangle", 0.16, null, 0.08);
        playTone(587.3, 0.12, "triangle", 0.17, null, 0.16);
        playTone(784.0, 0.28, "triangle", 0.20, null, 0.24);
        break;
      default: playTone(320, 0.06, "sine", 0.08); break;
    }
  }

  // ==================== 3D ONE-SHOT OGG AUDIO (CULLED + PRIORITY VOICE STEALING) ====================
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
    if (prof.rate && Number.isFinite(prof.rate)) {
      src.playbackRate.value = Math.max(0.35, Math.min(2.0, prof.rate));
    }

    const g = c.createGain();
    const baseGain = Math.max(0.02, Math.min(1.5, prof.vol * fin(volScale, 1.0)));
    const edgeStart = prof.maxDist * 0.80;
    const edgeMult = dist > edgeStart ? Math.max(0.02, 1 - (dist - edgeStart) / (prof.maxDist - edgeStart)) : 1.0;
    g.gain.value = baseGain * edgeMult;

    const isSelfGun = (k === "snaiper" || k === "pistol") && dist < 2.8;
    let pan = null;

    if (isSelfGun) {
      src.connect(g);
      g.connect(masterGain);
    } else {
      pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);
      src.connect(g);
      g.connect(pan);
      pan.connect(masterGain);
    }

    // Optional deep 420mm sub-bass shockwave for Bertha-X fire & explosions
    let subOsc = null, subGain = null;
    if (prof.subBoom && pan) {
      const t0 = c.currentTime;
      subOsc = c.createOscillator();
      subGain = c.createGain();
      subOsc.type = "sine";
      subOsc.frequency.setValueAtTime(prof.subBoom, t0);
      subOsc.frequency.exponentialRampToValueAtTime(22, t0 + 0.68);
      subGain.gain.setValueAtTime(0.001, t0);
      subGain.gain.linearRampToValueAtTime(0.42 * edgeMult, t0 + 0.025);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);
      subOsc.connect(subGain);
      subGain.connect(pan);
      subOsc.start(t0);
      subOsc.stop(t0 + 0.75);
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

  // ==================== 3D LOOPING JOINT MOTOR AUDIO (art.ogg) ====================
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

    const g = c.createGain();
    const now = c.currentTime;
    const initVol = Math.max(0.001, Math.min(1.0, prof.vol * fin(volScale, 1.0)));
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setTargetAtTime(initVol, now, 0.045);

    const pan = makePanner(x, y, z, prof.refDist, prof.maxDist, prof.rolloff);
    src.connect(g);
    g.connect(pan);
    pan.connect(masterGain);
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
            try { src.stop(); src.disconnect(); g.disconnect(); pan.disconnect(); } catch (e) {}
          }, 110);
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
    outGain.gain.linearRampToValueAtTime(0.38, now + 0.14);

    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1180, now);
    filter.Q.setValueAtTime(2.4, now);

    const freqs = [155.56, 185.00, 233.08, 311.13];
    const oscs = freqs.map((f, idx) => {
      const osc = c.createOscillator();
      const og = c.createGain();
      osc.type = idx === 3 ? "triangle" : "sawtooth";
      osc.frequency.setValueAtTime(f * 0.96, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.16);
      osc.detune.setValueAtTime((idx - 1.5) * 4.5, now);
      og.gain.value = idx === 3 ? 0.15 : 0.25;
      osc.connect(og);
      og.connect(filter);
      osc.start(now);
      return { osc, og };
    });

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
    noiseGain.gain.value = 0.07;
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
          const cur = Number.isFinite(outGain.gain.value) ? Math.max(0.0001, outGain.gain.value) : 0.0001;
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(cur, t);
          outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
          for (const o of oscs) o.osc.frequency.linearRampToValueAtTime(o.osc.frequency.value * 0.97, t + 0.24);
          setTimeout(() => {
            try {
              for (const o of oscs) { o.osc.stop(); o.osc.disconnect(); o.og.disconnect(); }
              noiseSrc.stop(); noiseSrc.disconnect(); noiseBand.disconnect(); noiseGain.disconnect();
              filter.disconnect(); outGain.disconnect(); pan.disconnect();
            } catch (e) {}
          }, 320);
        } catch (e) {}
      }
    };
  }

  function createMusicalHornNode(x, y, z) {
    const c = ctx;
    const pan = makePanner(x, y, z, 38, 760, 1.05);
    const outGain = c.createGain();
    outGain.gain.value = 0.44;

    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2600;
    filter.Q.value = 2.0;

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
        for (const mult of [1.0, 2.0]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = mult === 1.0 ? "sawtooth" : "triangle";
          osc.frequency.setValueAtTime(note.f * mult, t0);
          osc.detune.setValueAtTime(mult === 1.0 ? 0 : 3.5, t0);
          const peak = mult === 1.0 ? 0.30 : 0.12;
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
          const cur = Number.isFinite(outGain.gain.value) ? Math.max(0.0001, outGain.gain.value) : 0.0001;
          outGain.gain.cancelScheduledValues(t);
          outGain.gain.setValueAtTime(cur, t);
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

    if (!active || muted || distToListener(x, y, z) > 760) {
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
    const sh = Math.max(0, Math.min(1, fin(windShelter, 0)));
    const targetFreq = 2400 * (1 - sh * 0.85) + 180;
    const targetVol = windActive ? (OGG_PROFILES.wind.vol * (1 - sh * 0.72)) : 0.0001;
    windFilter.frequency.setTargetAtTime(targetFreq, t, 0.14);
    windGain.gain.setTargetAtTime(Math.max(0.0001, targetVol), t, 0.14);
  }

  function updateWind(active, shelter = 0) {
    windActive = Boolean(active);
    windShelter = fin(shelter, 0);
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
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.90, ctx.currentTime, 0.03);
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
