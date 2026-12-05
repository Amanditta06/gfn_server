// =========================================================================
// mt/clientNet.js — MECHSTRIKE WebSocket Client & Procedural Sci-Fi Audio
// Auto-Reconnect /mt/ws • Zero External Audio Files Required
// Distance-Attenuated & Stereo-Panned 3D Combat SFX (Anti-Spam Throttled)
// =========================================================================

export function createNetClient(handlers = {}) {
  let ws = null;
  let reconnectTimer = null;
  let closedManually = false;

  function getWsUrl() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/mt/ws`;
  }

  function connect() {
    closedManually = false;
    clearTimeout(reconnectTimer);
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

    try {
      ws = new WebSocket(getWsUrl());
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (handlers.onOpen) handlers.onOpen();
    };

    ws.onmessage = (ev) => {
      let msg;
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
    reconnectTimer = setTimeout(() => {
      if (!closedManually) connect();
    }, 2200);
  }

  function send(obj) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function close() {
    closedManually = true;
    clearTimeout(reconnectTimer);
    if (ws) {
      try { ws.close(); } catch (e) {}
      ws = null;
    }
  }

  return { connect, send, close };
}

// ==================== PROCEDURAL CYBER SCI-FI AUDIO ENGINE ====================
let audioCtx = null;
let masterGain = null;
let noiseBuffer = null;
let muted = false;

const listener = { x: 0, y: 10, z: 0, fx: 0, fy: 0, fz: -1, rx: 1, rz: 0 };
const lastPlayAt = new Map();

function ensureAudio() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.55;
      masterGain.connect(audioCtx.destination);

      // Shared 1-second white noise buffer for explosions, thrusters & gunfire crack
      const len = audioCtx.sampleRate;
      noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch (e) {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    try { audioCtx.resume(); } catch (e) {}
  }
  return audioCtx;
}

function makeOutputNode(ctx, gainVal, panVal = 0) {
  const g = ctx.createGain();
  g.gain.value = Math.max(0.0001, gainVal);
  if (typeof ctx.createStereoPanner === "function" && Math.abs(panVal) > 0.02) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, panVal));
    g.connect(pan);
    pan.connect(masterGain);
  } else {
    g.connect(masterGain);
  }
  return g;
}

function playTone(ctx, dest, type, f0, f1, dur, startOffset = 0, peak = 0.25) {
  const t0 = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, f0), t0);
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.015, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function playNoise(ctx, dest, dur, filterType, freq0, freq1, peak = 0.28, startOffset = 0) {
  if (!noiseBuffer) return;
  const t0 = ctx.currentTime + startOffset;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filt = ctx.createBiquadFilter();
  filt.type = filterType;
  filt.frequency.setValueAtTime(Math.max(40, freq0), t0);
  if (freq1 !== freq0) {
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t0 + dur);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt);
  filt.connect(g);
  g.connect(dest);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

function synthSound(key, vol = 1.0, pan = 0) {
  const ctx = ensureAudio();
  if (!ctx || !masterGain) return;

  // Lightweight anti-spam throttle per sound key (prevents 5v5 audio distortion)
  const nowMs = performance.now();
  const minGap =
    (key === "kinetic" || key === "plasma" || key === "laser") ? 48
      : (key === "impact" || key === "step") ? 65
        : (key === "hit" || key === "hit_armor") ? 55
          : 25;
  const prev = lastPlayAt.get(key) || 0;
  if ((nowMs - prev) < minGap) return;
  lastPlayAt.set(key, nowMs);

  const out = makeOutputNode(ctx, vol, pan);

  switch (key) {
    case "plasma":
      playTone(ctx, out, "sawtooth", 720, 190, 0.11, 0, 0.20);
      playTone(ctx, out, "triangle", 340, 120, 0.09, 0, 0.14);
      break;

    case "laser":
      playTone(ctx, out, "square", 1180, 320, 0.09, 0, 0.16);
      playTone(ctx, out, "sawtooth", 860, 240, 0.08, 0.03, 0.14);
      break;

    case "kinetic":
      playNoise(ctx, out, 0.09, "bandpass", 1400, 380, 0.30);
      playTone(ctx, out, "triangle", 170, 52, 0.09, 0, 0.26);
      break;

    case "rail":
      playTone(ctx, out, "sawtooth", 1900, 160, 0.28, 0, 0.24);
      playTone(ctx, out, "sine", 240, 48, 0.32, 0, 0.30);
      playNoise(ctx, out, 0.18, "highpass", 2200, 600, 0.22);
      break;

    case "missile":
      playNoise(ctx, out, 0.28, "bandpass", 950, 260, 0.32);
      playTone(ctx, out, "sawtooth", 210, 85, 0.24, 0, 0.22);
      break;

    case "impact":
      playNoise(ctx, out, 0.12, "bandpass", 1100, 220, 0.24);
      playTone(ctx, out, "triangle", 180, 60, 0.10, 0, 0.20);
      break;

    case "explosion":
      playNoise(ctx, out, 0.72, "lowpass", 680, 75, 0.55);
      playTone(ctx, out, "sine", 115, 26, 0.65, 0, 0.52);
      playTone(ctx, out, "sawtooth", 160, 32, 0.42, 0.04, 0.26);
      break;

    case "dash":
      playNoise(ctx, out, 0.24, "bandpass", 1800, 420, 0.32);
      playTone(ctx, out, "sine", 340, 110, 0.22, 0, 0.22);
      break;

    case "jump":
      playNoise(ctx, out, 0.18, "bandpass", 700, 1500, 0.24);
      playTone(ctx, out, "triangle", 160, 340, 0.16, 0, 0.18);
      break;

    case "step":
      playTone(ctx, out, "sine", 92, 36, 0.12, 0, 0.22);
      playNoise(ctx, out, 0.08, "lowpass", 320, 110, 0.14);
      break;

    case "hit":
      playTone(ctx, out, "triangle", 1320, 980, 0.055, 0, 0.20);
      break;

    case "hit_armor":
      playTone(ctx, out, "sine", 1680, 1220, 0.065, 0, 0.18);
      break;

    case "kill":
      playTone(ctx, out, "triangle", 520, 780, 0.12, 0, 0.24);
      playTone(ctx, out, "triangle", 780, 1040, 0.18, 0.09, 0.26);
      break;

    case "reload":
      playTone(ctx, out, "square", 320, 460, 0.06, 0, 0.14);
      playTone(ctx, out, "square", 480, 660, 0.07, 0.08, 0.15);
      break;

    case "equip":
      playTone(ctx, out, "triangle", 420, 680, 0.08, 0, 0.18);
      playTone(ctx, out, "sine", 840, 1120, 0.10, 0.06, 0.16);
      break;

    case "buy":
      playTone(ctx, out, "triangle", 523, 659, 0.10, 0, 0.22);
      playTone(ctx, out, "triangle", 659, 784, 0.12, 0.08, 0.22);
      playTone(ctx, out, "triangle", 784, 1046, 0.18, 0.16, 0.24);
      break;

    case "victory":
      playTone(ctx, out, "triangle", 523, 523, 0.16, 0.00, 0.24);
      playTone(ctx, out, "triangle", 659, 659, 0.16, 0.14, 0.24);
      playTone(ctx, out, "triangle", 784, 784, 0.18, 0.28, 0.25);
      playTone(ctx, out, "triangle", 1046, 1046, 0.42, 0.44, 0.28);
      break;

    case "defeat":
      playTone(ctx, out, "sawtooth", 360, 260, 0.22, 0.00, 0.18);
      playTone(ctx, out, "sawtooth", 240, 150, 0.38, 0.20, 0.20);
      break;

    default:
      playTone(ctx, out, "sine", 620, 480, 0.06, 0, 0.12);
      break;
  }
}

export const SFX = {
  unlock() {
    ensureAudio();
  },
  toggleMute() {
    muted = !muted;
    if (masterGain && audioCtx) {
      masterGain.gain.setValueAtTime(muted ? 0 : 0.55, audioCtx.currentTime);
    }
    return muted;
  },
  isMuted() {
    return muted;
  },
  updateListener(x, y, z, fx, fy, fz) {
    listener.x = x; listener.y = y; listener.z = z;
    listener.fx = fx; listener.fy = fy; listener.fz = fz;
    // Right vector in XZ plane: forward × up = (-fz, fx)
    const hLen = Math.hypot(fx, fz) || 1;
    listener.rx = -fz / hLen;
    listener.rz = fx / hLen;
  },
  play(key, vol = 1.0) {
    if (muted) return;
    synthSound(key, vol, 0);
  },
  play3D(key, x, y, z, vol = 1.0) {
    if (muted) return;
    const dx = x - listener.x;
    const dy = y - listener.y;
    const dz = z - listener.z;
    const dist = Math.hypot(dx, dy, dz);
    const maxDist = key === "explosion" ? 360 : key === "rail" ? 300 : 210;
    if (dist > maxDist) return;

    const refDist = key === "explosion" ? 45 : 22;
    const atten = dist <= refDist ? 1.0 : Math.max(0.05, 1 - ((dist - refDist) / (maxDist - refDist)) ** 0.85);
    const finalVol = vol * atten;
    if (finalVol < 0.04) return;

    const hDist = Math.hypot(dx, dz) || 1;
    const pan = ((dx * listener.rx) + (dz * listener.rz)) / hDist;
    synthSound(key, finalVol, pan * 0.85);
  }
};
