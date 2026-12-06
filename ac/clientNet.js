// =========================================================================
// ac/clientNet.js — ACROSS LANDS WebSocket Client & Procedural Fantasy SFX
// Isolated Endpoint (/ac/ws) • Auto-Reconnect • Zero-Lag Web Audio Engine
// Surface Footsteps (Snow/Grass/Road/Wood/Water) • Forge • Weapons • Coins
// =========================================================================

export function createNetClient({ onOpen, onClose, onMessage } = {}) {
  let ws = null;
  let reconnectTimer = null;
  let closedManually = false;

  function getWsUrl() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/ac/ws`;
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    closedManually = false;
    try {
      ws = new WebSocket(getWsUrl());
    } catch (e) {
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

// ==================== PROCEDURAL FANTASY RPG AUDIO ENGINE ====================
const SFX = (() => {
  let ctx = null;
  let noiseBuf = null;
  let muted = false;
  let lastPlayAt = new Map();

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuf && ctx) {
      const len = ctx.sampleRate * 1.0;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  function unlock() {
    ensureCtx();
  }

  function toggleMute() {
    muted = !muted;
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function tone(c, type, f0, f1, dur, vol, delay = 0) {
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t0);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.015, dur * 0.2));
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
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.25));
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

    // Rate-limit identical sounds to prevent audio clipping
    const now = performance.now();
    const minGap = kind.startsWith("step_") ? 180 : 55;
    if (now - (lastPlayAt.get(kind) || 0) < minGap) return;
    lastPlayAt.set(kind, now);

    const v = Math.max(0.05, Math.min(1.2, gainScale));

    switch (kind) {
      case "swing":
        noise(c, "bandpass", 620, 1.4, 0.16, 0.14 * v);
        tone(c, "triangle", 220, 105, 0.12, 0.06 * v);
        break;

      case "hit":
        tone(c, "sine", 145, 48, 0.14, 0.24 * v);
        noise(c, "lowpass", 950, 0.9, 0.11, 0.18 * v);
        break;

      case "bow":
        tone(c, "triangle", 320, 130, 0.18, 0.14 * v);
        noise(c, "highpass", 1800, 1.1, 0.12, 0.10 * v, 0.02);
        break;

      case "chop":
        tone(c, "triangle", 190, 72, 0.13, 0.22 * v);
        noise(c, "bandpass", 540, 1.6, 0.09, 0.16 * v);
        break;

      case "mine":
        tone(c, "sine", 1480, 1120, 0.18, 0.13 * v);
        tone(c, "triangle", 2180, 1760, 0.14, 0.08 * v);
        noise(c, "bandpass", 1200, 1.2, 0.11, 0.12 * v, 0.01);
        break;

      case "forge":
        // Metallic anvil clang
        tone(c, "sine", 1180, 1160, 0.48, 0.14 * v);
        tone(c, "triangle", 1745, 1720, 0.36, 0.10 * v);
        tone(c, "sine", 2640, 2600, 0.24, 0.06 * v);
        noise(c, "highpass", 2200, 1.0, 0.06, 0.10 * v);
        break;

      case "craft":
        noise(c, "bandpass", 900, 1.5, 0.10, 0.11 * v);
        tone(c, "triangle", 340, 480, 0.11, 0.08 * v, 0.05);
        break;

      case "build":
        tone(c, "triangle", 130, 58, 0.16, 0.24 * v, 0);
        tone(c, "triangle", 150, 66, 0.16, 0.22 * v, 0.13);
        noise(c, "lowpass", 650, 0.8, 0.12, 0.14 * v, 0.02);
        break;

      case "door":
        tone(c, "sawtooth", 145, 185, 0.22, 0.05 * v);
        tone(c, "triangle", 110, 55, 0.10, 0.16 * v, 0.16);
        break;

      case "buy":
        // Gold coins clink
        tone(c, "sine", 2480, 2440, 0.16, 0.10 * v, 0);
        tone(c, "sine", 3120, 3080, 0.20, 0.09 * v, 0.07);
        break;

      case "pickup":
        tone(c, "sine", 520, 740, 0.11, 0.09 * v);
        noise(c, "bandpass", 1400, 1.2, 0.07, 0.06 * v);
        break;

      case "equip":
        tone(c, "triangle", 420, 580, 0.09, 0.10 * v);
        noise(c, "bandpass", 1100, 1.8, 0.07, 0.08 * v);
        break;

      case "eat":
        noise(c, "bandpass", 820, 1.4, 0.08, 0.10 * v, 0);
        noise(c, "bandpass", 720, 1.4, 0.08, 0.09 * v, 0.11);
        break;

      case "damage":
        tone(c, "sawtooth", 125, 45, 0.20, 0.18 * v);
        noise(c, "lowpass", 500, 1.0, 0.14, 0.16 * v);
        break;

      case "step_snow":
        noise(c, "bandpass", 1550, 1.3, 0.09, 0.065 * v);
        break;

      case "step_grass":
        noise(c, "bandpass", 920, 1.1, 0.07, 0.05 * v);
        break;

      case "step_road":
        noise(c, "highpass", 1300, 1.0, 0.045, 0.055 * v);
        tone(c, "triangle", 190, 110, 0.045, 0.045 * v);
        break;

      case "step_wood":
        tone(c, "triangle", 155, 88, 0.065, 0.065 * v);
        noise(c, "lowpass", 780, 1.0, 0.05, 0.04 * v);
        break;

      case "step_water":
        noise(c, "bandpass", 640, 0.9, 0.14, 0.085 * v);
        break;

      default:
        tone(c, "sine", 480, 520, 0.08, 0.06 * v);
        break;
    }
  }

  return { unlock, toggleMute, isMuted, play };
})();

export { SFX };
