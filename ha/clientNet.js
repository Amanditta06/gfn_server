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

  return { connect, send, close, isOpen };
}

// ==================== PROCEDURAL WEBAUDIO SYNTHESIZER (ZERO EXTERNAL ASSETS) ====================
function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let noiseBuf = null;
  let muted = false;

  // Continuous local engine nodes (Prop + Jet + Stall Buffet)
  let engInit = false;
  let propOsc = null, propSubOsc = null, propFilter = null, propGain = null;
  let jetNoise = null, jetFilter = null, jetGain = null;
  let jetWhineOsc = null, jetWhineGain = null;
  let abNoise = null, abFilter = null, abGain = null;
  let stallNoise = null, stallFilter = null, stallGain = null;

  // Continuous nearby-aircraft external audio (1 prop bus + 1 jet bus -> zero GC!)
  let nearPropOsc = null, nearPropFilter = null, nearPropGain = null;
  let nearJetNoise = null, nearJetFilter = null, nearJetGain = null;
  let nearJetWhine = null, nearJetWhineGain = null;

  // Continuous IR / Radar missile seeker tone
  let seekerOsc = null, seekerGain = null;
  let rwrOsc = null, rwrGain = null;
  let lockOsc = null, lockGain = null;
  let lockClock = 0;
  let rwrClock = 0;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.72;
      masterGain.connect(ctx.destination);

      // Shared 2-second white noise buffer
      const sr = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, sr * 2, sr);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!engInit) initContinuousNodes();
    return ctx;
  }

  function makeLoopedNoise() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.start();
    return src;
  }

  function initContinuousNodes() {
    if (!ctx || engInit) return;
    engInit = true;

    // 1. Local Propeller Engine
    propOsc = ctx.createOscillator();
    propOsc.type = "sawtooth";
    propOsc.frequency.value = 52;

    propSubOsc = ctx.createOscillator();
    propSubOsc.type = "triangle";
    propSubOsc.frequency.value = 26;

    propFilter = ctx.createBiquadFilter();
    propFilter.type = "lowpass";
    propFilter.frequency.value = 240;

    propGain = ctx.createGain();
    propGain.gain.value = 0;

    propOsc.connect(propFilter);
    propSubOsc.connect(propFilter);
    propFilter.connect(propGain);
    propGain.connect(masterGain);
    propOsc.start();
    propSubOsc.start();

    // 2. Local Jet Turbine Roar + Compressor Whine + Afterburner Rumble
    jetNoise = makeLoopedNoise();
    jetFilter = ctx.createBiquadFilter();
    jetFilter.type = "bandpass";
    jetFilter.frequency.value = 420;
    jetFilter.Q.value = 0.75;
    jetGain = ctx.createGain();
    jetGain.gain.value = 0;
    jetNoise.connect(jetFilter);
    jetFilter.connect(jetGain);
    jetGain.connect(masterGain);

    jetWhineOsc = ctx.createOscillator();
    jetWhineOsc.type = "sine";
    jetWhineOsc.frequency.value = 620;
    jetWhineGain = ctx.createGain();
    jetWhineGain.gain.value = 0;
    jetWhineOsc.connect(jetWhineGain);
    jetWhineGain.connect(masterGain);
    jetWhineOsc.start();

    abNoise = makeLoopedNoise();
    abFilter = ctx.createBiquadFilter();
    abFilter.type = "lowpass";
    abFilter.frequency.value = 220;
    abGain = ctx.createGain();
    abGain.gain.value = 0;
    abNoise.connect(abFilter);
    abFilter.connect(abGain);
    abGain.connect(masterGain);

    // 3. Aerodynamic Stall Buffet
    stallNoise = makeLoopedNoise();
    stallFilter = ctx.createBiquadFilter();
    stallFilter.type = "lowpass";
    stallFilter.frequency.value = 140;
    stallGain = ctx.createGain();
    stallGain.gain.value = 0;
    stallNoise.connect(stallFilter);
    stallFilter.connect(stallGain);
    stallGain.connect(masterGain);

    // 4. External Nearby Aircraft Engines (Prop & Jet)
    nearPropOsc = ctx.createOscillator();
    nearPropOsc.type = "sawtooth";
    nearPropOsc.frequency.value = 78;
    nearPropFilter = ctx.createBiquadFilter();
    nearPropFilter.type = "bandpass";
    nearPropFilter.frequency.value = 210;
    nearPropFilter.Q.value = 1.1;
    nearPropGain = ctx.createGain();
    nearPropGain.gain.value = 0;
    nearPropOsc.connect(nearPropFilter);
    nearPropFilter.connect(nearPropGain);
    nearPropGain.connect(masterGain);
    nearPropOsc.start();

    nearJetNoise = makeLoopedNoise();
    nearJetFilter = ctx.createBiquadFilter();
    nearJetFilter.type = "bandpass";
    nearJetFilter.frequency.value = 540;
    nearJetFilter.Q.value = 0.65;
    nearJetGain = ctx.createGain();
    nearJetGain.gain.value = 0;
    nearJetNoise.connect(nearJetFilter);
    nearJetFilter.connect(nearJetGain);
    nearJetGain.connect(masterGain);

    nearJetWhine = ctx.createOscillator();
    nearJetWhine.type = "triangle";
    nearJetWhine.frequency.value = 780;
    nearJetWhineGain = ctx.createGain();
    nearJetWhineGain.gain.value = 0;
    nearJetWhine.connect(nearJetWhineGain);
    nearJetWhineGain.connect(masterGain);
    nearJetWhine.start();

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
    seekerGain.connect(masterGain);
    seekerOsc.start();

    // 6. Incoming Missile RWR Warning Tone
    rwrOsc = ctx.createOscillator();
    rwrOsc.type = "square";
    rwrOsc.frequency.value = 1120;
    rwrGain = ctx.createGain();
    rwrGain.gain.value = 0;
    rwrOsc.connect(rwrGain);
    rwrGain.connect(masterGain);
    rwrOsc.start();

    // 7. Radar-lock warning tone (distinct from the missile alarm: soft triangle chirps, higher & rising)
    lockOsc = ctx.createOscillator();
    lockOsc.type = "triangle";
    lockOsc.frequency.value = 1900;
    lockGain = ctx.createGain();
    lockGain.gain.value = 0;
    lockOsc.connect(lockGain);
    lockGain.connect(masterGain);
    lockOsc.start();
  }

  function unlock() {
    ensureContext();
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.03);
    }
    return muted;
  }

  function silenceEngine() {
    if (!ctx || !engInit) return;
    const t = ctx.currentTime;
    propGain.gain.setTargetAtTime(0, t, 0.04);
    jetGain.gain.setTargetAtTime(0, t, 0.04);
    jetWhineGain.gain.setTargetAtTime(0, t, 0.04);
    abGain.gain.setTargetAtTime(0, t, 0.04);
    stallGain.gain.setTargetAtTime(0, t, 0.04);
    nearPropGain.gain.setTargetAtTime(0, t, 0.05);
    nearJetGain.gain.setTargetAtTime(0, t, 0.05);
    nearJetWhineGain.gain.setTargetAtTime(0, t, 0.05);
    seekerGain.gain.setTargetAtTime(0, t, 0.03);
    rwrGain.gain.setTargetAtTime(0, t, 0.03);
    if (lockGain) lockGain.gain.setTargetAtTime(0, t, 0.03);
  }

  function updateEngine(active, throttle = 0, speedRatio = 0, stallFrac = 0, isHeavy = false, isJet = false, hasAfterburner = false) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;

    if (!active) {
      propGain.gain.setTargetAtTime(0, t, 0.06);
      jetGain.gain.setTargetAtTime(0, t, 0.06);
      jetWhineGain.gain.setTargetAtTime(0, t, 0.06);
      abGain.gain.setTargetAtTime(0, t, 0.06);
      stallGain.gain.setTargetAtTime(0, t, 0.06);
      return;
    }

    const thr = clamp(throttle, 0, 1);
    const spd = clamp(speedRatio, 0, 1.5);
    const stl = clamp(stallFrac, 0, 1);

    if (isJet) {
      propGain.gain.setTargetAtTime(0, t, 0.05);

      // Jet turbine roar + high-frequency compressor whine
      const jetLvl = 0.045 + thr * 0.13 + spd * 0.04;
      jetFilter.frequency.setTargetAtTime(280 + thr * 680 + spd * 220, t, 0.06);
      jetGain.gain.setTargetAtTime(jetLvl, t, 0.06);

      jetWhineOsc.frequency.setTargetAtTime(480 + thr * 820 + spd * 140, t, 0.06);
      jetWhineGain.gain.setTargetAtTime(0.012 + thr * 0.028, t, 0.06);

      // Afterburner deep roar when throttle > 88%
      const abFrac = hasAfterburner && thr > 0.88 ? clamp((thr - 0.88) / 0.12, 0, 1) : 0;
      abFilter.frequency.setTargetAtTime(160 + abFrac * 240, t, 0.05);
      abGain.gain.setTargetAtTime(abFrac * 0.20, t, 0.06);
    } else {
      jetGain.gain.setTargetAtTime(0, t, 0.05);
      jetWhineGain.gain.setTargetAtTime(0, t, 0.05);
      abGain.gain.setTargetAtTime(0, t, 0.05);

      const baseHz = isHeavy ? 36 : 48;
      const pitchHz = baseHz + thr * (isHeavy ? 52 : 76) + spd * 24;
      propOsc.frequency.setTargetAtTime(pitchHz, t, 0.05);
      propSubOsc.frequency.setTargetAtTime(pitchHz * 0.5, t, 0.05);
      propFilter.frequency.setTargetAtTime(170 + thr * 420 + spd * 150, t, 0.05);
      propGain.gain.setTargetAtTime(0.035 + thr * 0.095, t, 0.06);
    }

    stallGain.gain.setTargetAtTime(stl > 0.25 ? (stl - 0.25) * 0.22 : 0, t, 0.05);
  }

  // Mix external audio of closest nearby prop & jet aircraft (subtle spatial flyby presence)
  function updateNearbyEngines(propLevel = 0, propDoppler = 1.0, jetLevel = 0, jetDoppler = 1.0) {
    if (!ctx || !engInit || muted) return;
    const t = ctx.currentTime;

    const pLvl = clamp(propLevel, 0, 1);
    const jLvl = clamp(jetLevel, 0, 1);

    nearPropOsc.frequency.setTargetAtTime(clamp(74 * propDoppler, 42, 165), t, 0.06);
    nearPropFilter.frequency.setTargetAtTime(clamp(220 * propDoppler, 120, 520), t, 0.06);
    nearPropGain.gain.setTargetAtTime(pLvl * 0.11, t, 0.08);

    nearJetFilter.frequency.setTargetAtTime(clamp(540 * jetDoppler, 220, 1450), t, 0.06);
    nearJetGain.gain.setTargetAtTime(jLvl * 0.17, t, 0.08);

    nearJetWhine.frequency.setTargetAtTime(clamp(760 * jetDoppler, 340, 1850), t, 0.06);
    nearJetWhineGain.gain.setTargetAtTime(jLvl * 0.036, t, 0.08);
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

  function playNoiseBurst(dur, filterFreq, filterType, vol, pitchDrop = false) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(filterFreq, ctx.currentTime);
    if (pitchDrop) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(45, filterFreq * 0.22), ctx.currentTime + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(masterGain);
    src.start();
    src.stop(ctx.currentTime + dur + 0.02);
  }

  function playTone(type, startHz, endHz, dur, vol, delay = 0) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, t0);
    if (endHz !== startHz) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t0 + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // External Double N-Wave Sonic Boom (ONLY played when another jet breaks Mach near you!)
  function playExternalSonicBoom(vol = 0.8) {
    const v = clamp(vol, 0.08, 1.0);
    const t0 = ctx.currentTime;

    // 1st shockwave crack (bow wave) + 2nd crack 65ms later (tail wave)
    for (const delay of [0, 0.068]) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(1600, t0 + delay);
      flt.frequency.exponentialRampToValueAtTime(95, t0 + delay + 0.34);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0 + delay);
      g.gain.linearRampToValueAtTime(0.55 * v, t0 + delay + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + delay + 0.42);

      src.connect(flt);
      flt.connect(g);
      g.connect(masterGain);
      src.start(t0 + delay);
      src.stop(t0 + delay + 0.45);
    }

    // Deep atmospheric sub-bass thunder roll
    playTone("sine", 95, 28, 0.78, 0.50 * v, 0);
    playTone("triangle", 64, 24, 0.65, 0.28 * v, 0.065);
  }

  function play(kind, vol = 0.85) {
    if (muted) return;
    if (!ensureContext()) return;
    const v = clamp(vol, 0.05, 1.0);

    if (kind === "mg") {
      playNoiseBurst(0.055, 1450, "bandpass", 0.16 * v, true);
      playTone("square", 210, 75, 0.045, 0.09 * v);
    }
    else if (kind === "cannon") {
      playNoiseBurst(0.09, 680, "lowpass", 0.24 * v, true);
      playTone("sawtooth", 145, 42, 0.085, 0.18 * v);
    }
    else if (kind === "hit_confirm") {
      playTone("triangle", 1550, 1980, 0.055, 0.14 * v);
    }
    else if (kind === "hit_self") {
      playNoiseBurst(0.11, 950, "bandpass", 0.28 * v, true);
      playTone("sawtooth", 160, 52, 0.10, 0.20 * v);
    }
    else if (kind === "kill") {
      playTone("triangle", 520, 780, 0.14, 0.18 * v, 0);
      playTone("triangle", 780, 1040, 0.20, 0.20 * v, 0.10);
    }
    else if (kind === "explode") {
      playNoiseBurst(0.75, 420, "lowpass", 0.44 * v, true);
      playTone("sine", 110, 26, 0.65, 0.35 * v);
    }
    else if (kind === "land_clean") {
      playNoiseBurst(0.14, 1800, "bandpass", 0.12 * v, true);
      playTone("sine", 190, 90, 0.12, 0.12 * v);
    }
    else if (kind === "land_forced") {
      playNoiseBurst(0.32, 620, "lowpass", 0.28 * v, true);
      playTone("sawtooth", 120, 40, 0.28, 0.20 * v);
    }
    else if (kind === "missile_launch") {
      playNoiseBurst(0.55, 1650, "bandpass", 0.32 * v, true);
      playTone("sawtooth", 420, 110, 0.35, 0.14 * v);
    }
    else if (kind === "flare") {
      playNoiseBurst(0.14, 2400, "highpass", 0.20 * v, false);
      playTone("triangle", 620, 220, 0.08, 0.12 * v);
    }
    else if (kind === "sonic_boom") {
      playExternalSonicBoom(v);
    }
  }

  return {
    unlock,
    toggleMute,
    silenceEngine,
    updateEngine,
    updateNearbyEngines,
    updateSeekerTone,
    updateRwrWarning,
    play
  };
}

export const SFX = createAudioEngine();
