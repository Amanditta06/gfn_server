// =========================================================================
// odnr/clientNet.js — WebSocket Client & Steampunk Web Audio Synthesizer
// =========================================================================

const FALLBACK_RENDER_HOST = "gfn-server-1.onrender.com";
const isSameBackendHost =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1" ||
  location.hostname.endsWith(".onrender.com");

export const WS_URL = isSameBackendHost
  ? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/odnr/ws`
  : `wss://${FALLBACK_RENDER_HOST}/odnr/ws`;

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
        reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 2400);
      }
    };
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }

  return { connect, send };
}

export const SFX = (() => {
  let actx = null, master = null, muted = false;

  function ensure() {
    if (muted) return null;
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 1.35;
      master.connect(actx.destination);
    }
    if (actx.state === "suspended") actx.resume().catch(() => {});
    return actx;
  }

  function tone(c, type, f0, f1, dur, vol, delay = 0) {
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function noise(c, dur, freq, vol, type = "bandpass") {
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start();
  }

  function play(k) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    if (k === "craft") {
      tone(c, "triangle", 220, 440, 0.09, 0.16);
      noise(c, 0.07, 1600, 0.12, "bandpass");
    } else if (k === "helm") {
      tone(c, "sine", 290, 440, 0.08, 0.14);
      noise(c, 0.09, 850, 0.10, "bandpass");
    } else if (k === "cannon") {
      noise(c, 0.42, 160, 0.38, "lowpass");
      tone(c, "sawtooth", 120, 32, 0.35, 0.28);
    } else if (k === "bump") {
      noise(c, 0.22, 110, 0.30, "lowpass");
      tone(c, "triangle", 85, 34, 0.18, 0.24);
    } else if (k === "step") {
      noise(c, 0.045, 420, 0.09, "lowpass");
    } else if (k === "legStep") {
      noise(c, 0.09, 145, 0.17, "lowpass");
      tone(c, "triangle", 95, 48, 0.08, 0.12);
    }
  }

  function toggleMute() { muted = !muted; return muted; }
  return { play, toggleMute, unlock: ensure };
})();
