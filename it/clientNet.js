// =========================================================================
// it/clientNet.js — IRON TIDES WebSocket Client & Procedural Naval Audio
// Auto-Reconnect /it/ws • Zero External Audio Files • Zero-Lag Throttled
// 3D Distance-Attenuated & Stereo-Panned Naval Combat SFX (Guns, CIWS, Sonar)
// =========================================================================

export function createNetClient(handlers = {}) {
  let ws = null;
  let reconnectTimer = null;
  let closedManually = false;

  function getWsUrl() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/it/ws`;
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

// ==================== PROCEDURAL MODERN NAVAL AUDIO ENGINE ====================
let audioCtx = null;
let masterGain = null;
let noiseBuffer = null;
let muted = false;

const listener = { x: 0, y: 40, z: 0, fx: 0, fy: 0, fz: -1, rx: 1, rz: 0 };
const lastPlayAt = new Map();

function ensureAudio() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.52;
      masterGain.connect(audioCtx.destination);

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

function playTone(ctx, dest, type, f0, f1, dur, startOffset = 0, peak = 0.24) {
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
  osc.stop(t0 + dur + 0.03);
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
  g.gain.setValueAtTime(Math.max(0.0001, peak), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt);
  filt.connect(g);
  g.connect(dest);
  src.start(t0);
  src.stop(t0 + dur + 0.03);
}

function synthNavalSound(key, vol = 1.0, pan = 0) {
  const ctx = ensureAudio();
  if (!ctx || !masterGain) return;

  // Anti-spam throttle so intense 5v5 AA/CIWS & fleet barrages stay crisp and lag-free
  const nowMs = performance.now();
  const minGap =
    (key === "aa_ciws" || key === "aa_mg" || key === "autocannon") ? 75
      : (key === "aa_flak" || key === "splash" || key === "explosion") ? 80
        : (key === "hit") ? 60
          : 30;
  const prev = lastPlayAt.get(key) || 0;
  if ((nowMs - prev) < minGap) return;
  lastPlayAt.set(key, nowMs);

  const out = makeOutputNode(ctx, vol, pan);

  switch (key) {
    case "cannon":
    case "dual_cannon":
      playNoise(ctx, out, 0.38, "lowpass", 620, 95, 0.42);
      playTone(ctx, out, "sine", 135, 34, 0.34, 0, 0.40);
      if (key === "dual_cannon") {
        playNoise(ctx, out, 0.34, "lowpass", 540, 85, 0.32, 0.055);
      }
      break;

    case "autocannon":
      playNoise(ctx, out, 0.10, "bandpass", 1300, 340, 0.28);
      playTone(ctx, out, "triangle", 190, 58, 0.09, 0, 0.24);
      break;

    case "railgun":
      playTone(ctx, out, "sawtooth", 2100, 150, 0.32, 0, 0.24);
      playTone(ctx, out, "sine", 260, 42, 0.38, 0, 0.34);
      playNoise(ctx, out, 0.22, "highpass", 2400, 520, 0.24);
      break;

    case "asm":
    case "cruise":
    case "ballistic": {
      const dur = key === "ballistic" ? 0.68 : key === "cruise" ? 0.46 : 0.34;
      playNoise(ctx, out, dur, "bandpass", 1150, 220, 0.36);
      playTone(ctx, out, "sawtooth", key === "ballistic" ? 130 : 210, 55, dur * 0.85, 0, 0.22);
      break;
    }

    case "torpedo":
    case "asw_torp":
      playNoise(ctx, out, 0.24, "bandpass", 1600, 450, 0.24);
      playTone(ctx, out, "sine", 320, 110, 0.20, 0.04, 0.18);
      break;

    case "depth_charge":
      playNoise(ctx, out, 0.18, "bandpass", 900, 260, 0.26);
      playTone(ctx, out, "triangle", 220, 90, 0.16, 0, 0.22);
      break;

    case "aa_ciws":
      // Classic Phalanx CIWS rapid rotary buzz
      playTone(ctx, out, "sawtooth", 145, 138, 0.14, 0, 0.18);
      playNoise(ctx, out, 0.14, "bandpass", 2200, 1400, 0.18);
      break;

    case "aa_flak":
      playNoise(ctx, out, 0.18, "bandpass", 880, 190, 0.26);
      playTone(ctx, out, "triangle", 160, 55, 0.14, 0, 0.18);
      break;

    case "aa_mg":
      playNoise(ctx, out, 0.06, "bandpass", 1900, 750, 0.18);
      break;

    case "aa_sam":
      playNoise(ctx, out, 0.26, "highpass", 1800, 620, 0.22);
      playTone(ctx, out, "sine", 920, 380, 0.22, 0, 0.14);
      break;

    case "heli_launch":
      for (let i = 0; i < 4; i++) {
        playNoise(ctx, out, 0.08, "lowpass", 420, 180, 0.22, i * 0.10);
      }
      break;

    case "jet_launch":
      playNoise(ctx, out, 0.45, "bandpass", 750, 2400, 0.28);
      playTone(ctx, out, "sawtooth", 240, 680, 0.38, 0, 0.14);
      break;

    case "sonar":
      // Iconic submarine active sonar ping + subtle echo
      playTone(ctx, out, "sine", 1280, 1265, 0.85, 0, 0.24);
      playTone(ctx, out, "sine", 1280, 1260, 0.55, 0.42, 0.08);
      break;

    case "dive":
      playNoise(ctx, out, 0.42, "lowpass", 700, 180, 0.22);
      playTone(ctx, out, "sawtooth", 440, 390, 0.18, 0, 0.15);
      playTone(ctx, out, "sawtooth", 440, 390, 0.18, 0.24, 0.14);
      break;

    case "bell":
      // Brass Engine-Order Telegraph ding
      playTone(ctx, out, "sine", 1560, 1540, 0.24, 0, 0.18);
      playTone(ctx, out, "triangle", 3120, 3080, 0.14, 0, 0.08);
      break;

    case "splash":
      playNoise(ctx, out, 0.32, "bandpass", 1250, 260, 0.26);
      playTone(ctx, out, "sine", 140, 48, 0.22, 0, 0.18);
      break;

    case "explosion":
      playNoise(ctx, out, 0.48, "lowpass", 760, 85, 0.44);
      playTone(ctx, out, "sine", 120, 28, 0.42, 0, 0.38);
      break;

    case "ship_sunk":
      playNoise(ctx, out, 0.95, "lowpass", 520, 55, 0.55);
      playTone(ctx, out, "sine", 95, 22, 0.88, 0, 0.52);
      playTone(ctx, out, "sawtooth", 140, 28, 0.55, 0.08, 0.26);
      break;

    case "hit":
      playTone(ctx, out, "triangle", 1180, 860, 0.06, 0, 0.20);
      break;

    case "kill":
      playTone(ctx, out, "triangle", 480, 720, 0.14, 0, 0.24);
      playTone(ctx, out, "triangle", 720, 980, 0.22, 0.10, 0.26);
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
      playTone(ctx, out, "triangle", 392, 392, 0.18, 0.00, 0.22);
      playTone(ctx, out, "triangle", 523, 523, 0.18, 0.16, 0.24);
      playTone(ctx, out, "triangle", 659, 659, 0.20, 0.32, 0.24);
      playTone(ctx, out, "triangle", 784, 784, 0.48, 0.50, 0.28);
      break;

    case "defeat":
      playTone(ctx, out, "sawtooth", 310, 230, 0.26, 0.00, 0.18);
      playTone(ctx, out, "sawtooth", 220, 130, 0.44, 0.24, 0.20);
      break;

    default:
      playTone(ctx, out, "sine", 600, 480, 0.06, 0, 0.12);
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
      masterGain.gain.setValueAtTime(muted ? 0 : 0.52, audioCtx.currentTime);
    }
    return muted;
  },
  isMuted() {
    return muted;
  },
  updateListener(x, y, z, fx, fy, fz) {
    listener.x = x; listener.y = y; listener.z = z;
    listener.fx = fx; listener.fy = fy; listener.fz = fz;
    const hLen = Math.hypot(fx, fz) || 1;
    listener.rx = -fz / hLen;
    listener.rz = fx / hLen;
  },
  play(key, vol = 1.0) {
    if (muted) return;
    synthNavalSound(key, vol, 0);
  },
  play3D(key, x, y, z, vol = 1.0) {
    if (muted) return;
    const dx = x - listener.x;
    const dy = (y || 0) - listener.y;
    const dz = z - listener.z;
    const dist = Math.hypot(dx, dy, dz);
    const maxDist =
      (key === "ship_sunk" || key === "ballistic" || key === "railgun") ? 950
        : (key === "cannon" || key === "dual_cannon" || key === "explosion" || key === "sonar") ? 720
          : 520;
    if (dist > maxDist) return;

    const refDist = key === "ship_sunk" ? 130 : 85;
    const atten = dist <= refDist ? 1.0 : Math.max(0.06, 1 - ((dist - refDist) / (maxDist - refDist)) ** 0.85);
    const finalVol = vol * atten;
    if (finalVol < 0.04) return;

    const hDist = Math.hypot(dx, dz) || 1;
    const pan = ((dx * listener.rx) + (dz * listener.rz)) / hDist;
    synthNavalSound(key, finalVol, pan * 0.85);
  }
};
