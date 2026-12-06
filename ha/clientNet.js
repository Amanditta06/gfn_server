// =========================================================================
// ha/clientNet.js — HEAVY AIR WebSocket Client & Procedural Aviation Audio
// Isolated Endpoint (/ha/ws) • Auto-Reconnect • Live Piston Engine Synth
// MG/Cannon Fire • Dive Wind • Stall Horn • Landing/Forced-Landing • Explosions
// =========================================================================

export function createNetClient({ onOpen, onClose, onMessage } = {}) {
  let ws = null;
  let reconnectTimer = null;
  let closedManually = false;

  function getWsUrl() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/ha/ws`;
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    closedManually = false;
    try {
      ws = new WebSocket(getWsUrl());
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (typeof onOpen === "function") onOpen();
    };

    ws.onmessage = (ev) => {
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      if (typeof onMessage === "function") onMessage(data);
    };

    ws.onerror = () => {
      try { ws.close(); } catch {}
    };

    ws.onclose = () => {
      ws = null;
      if (typeof onClose === "function") onClose();
      if (!closedManually) scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 2200);
  }

  function send(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  function close() {
    closedManually = true;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }
  }

  return { connect, send, close };
}

// ==================== PROCEDURAL AVIATION SFX & LIVE PISTON ENGINE ====================
const SFX = (() => {
  let ctx = null;
  let noiseBuf = null;
  let muted = false;
  const lastPlayAt = new Map();

  // Persistent engine + dive wind nodes (modulated smoothly every frame!)
  let engNodes = null;
  let lastStallBeepAt = 0;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch { return null; }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuf && ctx) {
      const len = ctx.sampleRate * 1.5;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  function ensureEngineGraph(c) {
    if (engNodes || !c || !noiseBuf) return engNodes;

    // 1. Primary Piston Engine Osc (sawtooth filtered low for prop rumble)
    const osc1 = c.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 46;

    // 2. Second Harmonic Cylinder Chug
    const osc2 = c.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.value = 92;

    const engFilter = c.createBiquadFilter();
    engFilter.type = "lowpass";
    engFilter.frequency.value = 180;
    engFilter.Q.value = 1.6;

    const engGain = c.createGain();
    engGain.gain.value = 0.0001;

    osc1.connect(engFilter);
    osc2.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(c.destination);
    osc1.start();
    osc2.start();

    // 3. Looping Airframe Dive Wind Noise
    const windSrc = c.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;

    const windFilter = c.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;

    const windGain = c.createGain();
    windGain.gain.value = 0.0001;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(c.destination);
    windSrc.start();

    engNodes = { osc1, osc2, engFilter, engGain, windFilter, windGain };
    return engNodes;
  }

  function unlock() {
    ensureCtx();
  }

  function silenceEngine() {
    if (!engNodes || !ctx) return;
    const t = ctx.currentTime;
    engNodes.engGain.gain.setTargetAtTime(0.0001, t, 0.08);
    engNodes.windGain.gain.setTargetAtTime(0.0001, t, 0.08);
  }

  function toggleMute() {
    muted = !muted;
    if (muted) silenceEngine();
    return muted;
  }

  function isMuted() {
    return muted;
  }

  // Called every render frame while flying: modulates engine RPM, dive airflow & stall horn
  function updateEngine(active, throttle = 0, speedRatio = 0, stalling = 0, isHeavy = false) {
    if (muted || !active) {
      silenceEngine();
      return;
    }
    const c = ensureCtx();
    if (!c) return;
    const n = ensureEngineGraph(c);
    if (!n) return;

    const t = c.currentTime;
    const thr = Math.max(0, Math.min(1, throttle));
    const spd = Math.max(0, Math.min(1.6, speedRatio));

    // Heavy WWII radial/inline engines sit slightly deeper than light WWI rotary props
    const baseFreq = isHeavy ? 38 : 48;
    const rpmFreq = baseFreq + thr * 68 + spd * 24;
    n.osc1.frequency.setTargetAtTime(rpmFreq, t, 0.06);
    n.osc2.frequency.setTargetAtTime(rpmFreq * 2.02, t, 0.06);
    n.engFilter.frequency.setTargetAtTime(140 + thr * 340 + spd * 120, t, 0.06);
    n.engGain.gain.setTargetAtTime(0.028 + thr * 0.055, t, 0.07);

    // Airflow wind intensifies during high-speed dives and shakes during stall buffet
    const windVol = Math.max(0.0001, (spd > 0.35 ? (spd - 0.35) * 0.065 : 0) + stalling * 0.05);
    n.windFilter.frequency.setTargetAtTime(320 + spd * 780 - stalling * 160, t, 0.08);
    n.windGain.gain.setTargetAtTime(Math.min(0.11, windVol), t, 0.08);

    // Periodic cockpit stall warning beep
    if (stalling > 0.32) {
      const now = performance.now();
      if (now - lastStallBeepAt > 420) {
        lastStallBeepAt = now;
        tone(c, "square", 760, 740, 0.14, 0.055);
      }
    }
  }

  function tone(c, type, f0, f1, dur, vol, delay = 0) {
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t0);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(c, filterType, freq, q, dur, vol, delay = 0) {
    if (!noiseBuf) return;
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const flt = c.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, t0);
    flt.Q.setValueAtTime(q, t0);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.01, dur * 0.22));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(c.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function play(kind, gainScale = 1.0) {
    if (muted) return;
    const c = ensureCtx();
    if (!c) return;

    const now = performance.now();
    const minGap = kind === "mg" ? 55 : kind === "cannon" ? 95 : 45;
    if (now - (lastPlayAt.get(kind) || 0) < minGap) return;
    lastPlayAt.set(kind, now);

    const v = Math.max(0.05, Math.min(1.2, gainScale));

    switch (kind) {
      case "mg":
        // Crisp 7.7mm / .50 cal prop fighter MG pop
        noise(c, "bandpass", 1550, 1.1, 0.055, 0.13 * v);
        tone(c, "triangle", 260, 88, 0.05, 0.11 * v);
        break;

      case "cannon":
        // Heavy 20mm / 23mm autocannon thump
        noise(c, "lowpass", 920, 0.8, 0.13, 0.22 * v);
        tone(c, "sawtooth", 165, 46, 0.12, 0.20 * v);
        break;

      case "hit_confirm":
        // Clean metallic hit tick
        tone(c, "sine", 1480, 1820, 0.055, 0.08 * v);
        break;

      case "hit_self":
        // Bullet striking your own fuselage
        noise(c, "bandpass", 980, 1.5, 0.08, 0.17 * v);
        tone(c, "sawtooth", 190, 62, 0.09, 0.14 * v);
        break;

      case "kill":
        // Squadron kill confirmation chime
        tone(c, "triangle", 587, 587, 0.12, 0.11 * v, 0);
        tone(c, "triangle", 880, 880, 0.22, 0.12 * v, 0.09);
        break;

      case "land_clean":
        // Rubber tire chirp + soft suspension thud
        noise(c, "highpass", 1900, 2.2, 0.09, 0.09 * v);
        tone(c, "sine", 110, 48, 0.14, 0.18 * v);
        break;

      case "land_forced":
        // Harsh belly-landing metallic crunch & ground skid
        tone(c, "sawtooth", 130, 38, 0.28, 0.24 * v);
        noise(c, "bandpass", 620, 0.9, 0.48, 0.22 * v);
        noise(c, "highpass", 1400, 1.4, 0.35, 0.12 * v, 0.08);
        break;

      case "explode":
        // Airframe crash / mid-air explosion boom
        tone(c, "sine", 95, 24, 0.65, 0.34 * v);
        noise(c, "lowpass", 480, 0.6, 0.78, 0.30 * v);
        noise(c, "bandpass", 1100, 0.9, 0.28, 0.15 * v);
        break;

      default:
        tone(c, "sine", 520, 560, 0.08, 0.06 * v);
        break;
    }
  }

  return { unlock, toggleMute, isMuted, updateEngine, silenceEngine, play };
})();

export { SFX };
