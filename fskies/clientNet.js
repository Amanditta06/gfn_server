// =========================================================================
// fskies/clientNet.js — WebSocket Client & Sci-Fi Web Audio Synthesizer
// =========================================================================

const FALLBACK_RENDER_HOST = "gfn-server-1.onrender.com";
const isSameBackendHost =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1" ||
  location.hostname.endsWith(".onrender.com");

export const WS_URL = isSameBackendHost
  ? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/fskies/ws`
  : `wss://${FALLBACK_RENDER_HOST}/fskies/ws`;

export function createNetClient({ onOpen, onClose, onMessage }) {
  let ws = null;
  let reconnectTimer = null;

  function connect() {
    if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
    ws = new WebSocket(WS_URL);
    ws.onopen = () => { if (onOpen) onOpen(); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (onMessage) onMessage(msg);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
    ws.onclose = () => {
      if (onClose) onClose();
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 2400);
      }
    };
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  return { connect, send };
}

export const SFX = (() => {
  let actx = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 1.4;
      master.connect(actx.destination);
    }
    if (actx.state === "suspended") actx.resume().catch(() => {});
    return actx;
  }

  function tone(c, type, f0, f1, dur, vol, delay = 0) {
    const t0 = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  function noise(c, dur, freq, vol, type = "bandpass") {
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
  }

  function play(k) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    if (k === "mine") {
      tone(c, "sawtooth", 240, 390, 0.11, 0.09);
      noise(c, 0.09, 1400, 0.11, "bandpass");
    } else if (k === "dig") {
      noise(c, 0.13, 210, 0.22, "lowpass");
      tone(c, "triangle", 130, 62, 0.10, 0.16);
    } else if (k === "raise") {
      tone(c, "sine", 220, 440, 0.12, 0.14);
      noise(c, 0.08, 650, 0.10, "bandpass");
    } else if (k === "blaster") {
      tone(c, "sawtooth", 920, 180, 0.14, 0.16);
      tone(c, "square", 520, 120, 0.10, 0.09);
    } else if (k === "cannon") {
      tone(c, "sawtooth", 640, 110, 0.18, 0.17);
      noise(c, 0.11, 820, 0.12, "bandpass");
    } else if (k === "launch") {
      noise(c, 0.95, 220, 0.28, "lowpass");
      tone(c, "sawtooth", 75, 290, 0.90, 0.16);
      tone(c, "sine", 140, 520, 0.85, 0.11, 0.1);
    } else if (k === "reentry") {
      noise(c, 1.05, 340, 0.26, "bandpass");
      tone(c, "sawtooth", 280, 72, 0.95, 0.15);
    } else if (k === "dock") {
      tone(c, "sine", 420, 630, 0.14, 0.15);
      tone(c, "sine", 630, 840, 0.18, 0.15, 0.12);
    } else if (k === "recharge") {
      tone(c, "sine", 380, 760, 0.12, 0.15);
      tone(c, "sine", 570, 1140, 0.14, 0.14, 0.08);
    } else if (k === "quest") {
      tone(c, "triangle", 523, 523, 0.10, 0.16, 0);
      tone(c, "triangle", 659, 659, 0.10, 0.16, 0.09);
      tone(c, "triangle", 784, 1046, 0.22, 0.18, 0.18);
    } else if (k === "hit") {
      noise(c, 0.16, 320, 0.26, "lowpass");
      tone(c, "sawtooth", 140, 55, 0.15, 0.18);
    } else if (k === "step") {
      noise(c, 0.04, 280, 0.08, "lowpass");
    }
  }

  function toggleMute() {
    muted = !muted;
    return muted;
  }

  return { play, toggleMute, unlock: ensure };
})();
