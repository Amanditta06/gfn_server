// =========================================================================
// odnr/clientNet.js — WebSocket Client & 3D Spatial OGG Audio Engine
// True HRTF 3D Panning & Distance Attenuation • Dynamic Pitch 3D Loops (art)
// Separate External Walker / Bot Footstep Profile (pata_ext)
// =========================================================================

const FALLBACK_RENDER_HOST = "gfn-server-1.onrender.com";
const isSameBackendHost =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1" ||
  location.hostname.endsWith(".onrender.com");

export const WS_URL = isSameBackendHost
  ? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/odnr/ws`
  : `wss://${FALLBACK_RENDER_HOST}/odnr/ws`;

const ASSET_BASE = isSameBackendHost ? "" : `https://${FALLBACK_RENDER_HOST}`;

// Exact .ogg files inside odnr/sfx/ (pata & pata_ext share the same decoded pata.ogg buffer)
const SFX_FILES = {
  acan:      { file: "acan.ogg",      vol: 0.86, refDist: 24, maxDist: 780,  rolloff: 1.15 },
  can:       { file: "can.ogg",       vol: 0.96, refDist: 30, maxDist: 900,  rolloff: 1.08 },
  snaiper:   { file: "snaiper.ogg",   vol: 0.90, refDist: 16, maxDist: 560,  rolloff: 1.25 },
  pistol:    { file: "pistol.ogg",    vol: 0.80, refDist: 12, maxDist: 360,  rolloff: 1.35 },
  blast:     { file: "blast.ogg",     vol: 0.95, refDist: 26, maxDist: 840,  rolloff: 1.12 },
  breaking:  { file: "breaking.ogg",  vol: 1.00, refDist: 30, maxDist: 880,  rolloff: 1.08 },
  destroyed: { file: "destroyed.ogg", vol: 1.00, refDist: 45, maxDist: 1150, rolloff: 0.92 },
  pata:      { file: "pata.ogg",      vol: 0.82, refDist: 16, maxDist: 340,  rolloff: 1.30 },
  pata_ext:  { file: "pata.ogg",      vol: 1.00, refDist: 23, maxDist: 440,  rolloff: 1.15 },
  art:       { file: "art.ogg",       vol: 0.55, refDist: 12, maxDist: 210,  rolloff: 1.45 },
  coll:      { file: "coll.ogg",      vol: 1.00, refDist: 28, maxDist: 750,  rolloff: 1.10 },
  wind:      { file: "wind.ogg",      vol: 0.50 }
};

const KEY_ALIASES = {
  sniper: "snaiper",
  autocannon: "acan",
  cannon: "can",
  explode: "blast",
  legStep: "pata"
};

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
  let actx = null;
  let master = null;
  let synthBus = null;
  let muted = false;
  let preloadStarted = false;

  const buffers = new Map();
  const activeLoops3D = new Set();

  // Ambient Wind Loop Nodes (Local 2D + Dynamic Low-Pass Muffling)
  let windSrc = null;
  let windFilter = null;
  let windGain = null;
  let windActiveWanted = false;
  let lastShelter = 0;

  // Listener Pose Cache (for 3D HRTF Panning)
  const listenerPose = { x: 0, y: 10, z: 0, fx: 0, fy: 0, fz: -1 };

  function applyListenerPose(c) {
    if (!c || !c.listener) return;
    const L = c.listener;
    const t = c.currentTime;
    if (L.positionX) {
      L.positionX.setValueAtTime(listenerPose.x, t);
      L.positionY.setValueAtTime(listenerPose.y, t);
      L.positionZ.setValueAtTime(listenerPose.z, t);
      L.forwardX.setValueAtTime(listenerPose.fx, t);
      L.forwardY.setValueAtTime(listenerPose.fy, t);
      L.forwardZ.setValueAtTime(listenerPose.fz, t);
      L.upX.setValueAtTime(0, t);
      L.upY.setValueAtTime(1, t);
      L.upZ.setValueAtTime(0, t);
    } else if (L.setPosition && L.setOrientation) {
      L.setPosition(listenerPose.x, listenerPose.y, listenerPose.z);
      L.setOrientation(listenerPose.fx, listenerPose.fy, listenerPose.fz, 0, 1, 0);
    }
  }

  function ensureWindNodes(c) {
    if (windSrc || !c || !buffers.has("wind")) return;
    windFilter = c.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 16000;
    windFilter.Q.value = 0.7;

    windGain = c.createGain();
    windGain.gain.value = 0.0;

    windSrc = c.createBufferSource();
    windSrc.buffer = buffers.get("wind");
    windSrc.loop = true;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    updateWind(windActiveWanted, lastShelter);
  }

  async function preloadAllOgg(c) {
    if (preloadStarted || !c) return;
    preloadStarted = true;

    const decodedByFile = new Map();
    const loadFile = (fileName) => {
      if (!decodedByFile.has(fileName)) {
        decodedByFile.set(fileName, (async () => {
          try {
            const res = await fetch(`${ASSET_BASE}/odnr/sfx/${encodeURIComponent(fileName)}`, {
              cache: "no-cache"
            });
            if (!res.ok) return null;
            const arr = await res.arrayBuffer();
            return await c.decodeAudioData(arr);
          } catch (e) {
            return null;
          }
        })());
      }
      return decodedByFile.get(fileName);
    };

    await Promise.all(Object.entries(SFX_FILES).map(async ([key, cfg]) => {
      const decoded = await loadFile(cfg.file);
      if (!decoded) return;
      buffers.set(key, decoded);
      if (key === "wind" && windActiveWanted) ensureWindNodes(c);
    }));
  }

  function ensure() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = muted ? 0.0 : 1.0;
      master.connect(actx.destination);

      synthBus = actx.createGain();
      synthBus.gain.value = 1.25;
      synthBus.connect(master);

      applyListenerPose(actx);
      preloadAllOgg(actx);
    }
    if (actx.state === "suspended") actx.resume().catch(() => {});
    if (windActiveWanted && !windSrc && buffers.has("wind")) ensureWindNodes(actx);
    return actx;
  }

  function tone(c, dest, type, f0, f1, dur, vol, delay = 0) {
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function noise(c, dest, dur, freq, vol, type = "bandpass") {
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(dest); src.start();
  }

  function playSynth(c, k, dest) {
    if (k === "craft") { tone(c, dest, "triangle", 220, 440, 0.09, 0.16); noise(c, dest, 0.07, 1600, 0.12); }
    else if (k === "repair") { tone(c, dest, "triangle", 340, 560, 0.08, 0.16); noise(c, dest, 0.06, 2100, 0.14); }
    else if (k === "door") { tone(c, dest, "sawtooth", 145, 92, 0.14, 0.14); noise(c, dest, 0.11, 520, 0.14, "lowpass"); }
    else if (k === "reload") {
      tone(c, dest, "triangle", 260, 180, 0.08, 0.15);
      noise(c, dest, 0.09, 1750, 0.14);
      tone(c, dest, "triangle", 380, 520, 0.09, 0.16, 0.18);
    }
    else if (k === "acan") { noise(c, dest, 0.17, 420, 0.32, "bandpass"); tone(c, dest, "sawtooth", 210, 58, 0.14, 0.24); }
    else if (k === "can") { noise(c, dest, 0.44, 155, 0.40, "lowpass"); tone(c, dest, "sawtooth", 115, 30, 0.36, 0.30); }
    else if (k === "helm") { tone(c, dest, "sine", 290, 440, 0.08, 0.14); noise(c, dest, 0.09, 850, 0.10); }
    else if (k === "ladder") { tone(c, dest, "triangle", 190, 290, 0.07, 0.14); tone(c, dest, "triangle", 250, 350, 0.07, 0.14, 0.08); }
    else if (k === "loot") { tone(c, dest, "sine", 520, 780, 0.09, 0.15); tone(c, dest, "sine", 780, 1080, 0.14, 0.16, 0.07); }
    else if (k === "extract") { tone(c, dest, "triangle", 340, 680, 0.25, 0.16); tone(c, dest, "triangle", 510, 880, 0.30, 0.16, 0.16); }
    else if (k === "blast" || k === "breaking" || k === "destroyed") {
      noise(c, dest, 0.78, 120, 0.45, "lowpass"); tone(c, dest, "sawtooth", 90, 24, 0.65, 0.32);
    }
    else if (k === "snaiper") { noise(c, dest, 0.18, 1300, 0.28); tone(c, dest, "sawtooth", 680, 110, 0.14, 0.22); }
    else if (k === "pistol") { noise(c, dest, 0.09, 1500, 0.20); tone(c, dest, "square", 440, 120, 0.08, 0.15); }
    else if (k === "bump" || k === "coll") { noise(c, dest, 0.22, 110, 0.30, "lowpass"); tone(c, dest, "triangle", 85, 34, 0.18, 0.24); }
    else if (k === "jump") { tone(c, dest, "sine", 150, 280, 0.09, 0.11); }
    else if (k === "step") { noise(c, dest, 0.045, 420, 0.09, "lowpass"); }
    else if (k === "pata" || k === "pata_ext") { noise(c, dest, 0.09, 145, 0.17, "lowpass"); tone(c, dest, "triangle", 95, 48, 0.08, 0.12); }
  }

  function setPannerPos(panner, c, x, y, z) {
    const px = Number.isFinite(x) ? x : listenerPose.x;
    const py = Number.isFinite(y) ? y : listenerPose.y;
    const pz = Number.isFinite(z) ? z : listenerPose.z;
    if (panner.positionX) {
      panner.positionX.setValueAtTime(px, c.currentTime);
      panner.positionY.setValueAtTime(py, c.currentTime);
      panner.positionZ.setValueAtTime(pz, c.currentTime);
    } else if (panner.setPosition) {
      panner.setPosition(px, py, pz);
    }
  }

  function createPanner(c, x, y, z, cfg) {
    const panner = c.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = cfg?.refDist ?? 18;
    panner.maxDistance = cfg?.maxDist ?? 680;
    panner.rolloffFactor = cfg?.rolloff ?? 1.2;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;
    panner.coneOuterGain = 1;
    setPannerPos(panner, c, x, y, z);
    return panner;
  }

  // Play a fixed 3D positional one-shot sound at world coordinates (x, y, z)
  function play3D(rawKey, x, y, z, volScale = 1.0) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const k = KEY_ALIASES[rawKey] || rawKey;
    const cfg = SFX_FILES[k];

    const maxD = cfg?.maxDist ?? 680;
    const distSq =
      (x - listenerPose.x) ** 2 +
      (y - listenerPose.y) ** 2 +
      (z - listenerPose.z) ** 2;
    if (distSq > maxD * maxD) return;

    const panner = createPanner(c, x, y, z, cfg);
    panner.connect(master);

    const buf = buffers.get(k);
    if (buf) {
      const src = c.createBufferSource();
      const g = c.createGain();
      src.buffer = buf;
      g.gain.value = Math.max(0.01, Math.min(1.5, (cfg?.vol ?? 0.85) * volScale));
      src.connect(g);
      g.connect(panner);
      src.start();
      src.onended = () => {
        try { src.disconnect(); g.disconnect(); panner.disconnect(); } catch (e) {}
      };
      return;
    }

    const gSynth = c.createGain();
    gSynth.gain.value = Math.max(0.01, Math.min(1.5, volScale));
    gSynth.connect(panner);
    playSynth(c, k, gSynth);
  }

  // Start a looping 3D spatial sound with dynamic pitch (playbackRate) & volume
  function startLoop3D(rawKey, x, y, z, volScale = 1.0, playbackRate = 1.0) {
    const c = ensure();
    if (!c) return null;
    const k = KEY_ALIASES[rawKey] || rawKey;
    const buf = buffers.get(k);
    if (!buf) return null;

    const cfg = SFX_FILES[k];
    const maxD = cfg?.maxDist ?? 210;
    const distSq =
      (x - listenerPose.x) ** 2 +
      (y - listenerPose.y) ** 2 +
      (z - listenerPose.z) ** 2;
    if (distSq > maxD * maxD) return null;

    const panner = createPanner(c, x, y, z, cfg);
    const g = c.createGain();
    const cfgVol = cfg?.vol ?? 0.55;
    const initVol = Math.max(0.01, Math.min(1.5, cfgVol * volScale));
    const initRate = Math.max(0.25, Math.min(2.0, Number(playbackRate) || 1.0));
    const t = c.currentTime;

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(initVol, t + 0.045);

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.setValueAtTime(initRate, t);

    src.connect(g);
    g.connect(panner);
    panner.connect(master);
    src.start(t);

    let stopped = false;
    const handle = {
      update(nx, ny, nz, targetRate = null, targetVol = null) {
        if (stopped || !actx) return;
        const dSq =
          (nx - listenerPose.x) ** 2 +
          (ny - listenerPose.y) ** 2 +
          (nz - listenerPose.z) ** 2;
        if (dSq > (maxD * 1.15) ** 2) {
          handle.stop();
          return;
        }
        setPannerPos(panner, actx, nx, ny, nz);
        const now = actx.currentTime;
        if (targetRate !== null && Number.isFinite(targetRate)) {
          const clampedRate = Math.max(0.25, Math.min(2.0, targetRate));
          src.playbackRate.setTargetAtTime(clampedRate, now, 0.06);
        }
        if (targetVol !== null && Number.isFinite(targetVol)) {
          const clampedVol = Math.max(0.01, Math.min(1.5, cfgVol * targetVol));
          g.gain.setTargetAtTime(clampedVol, now, 0.06);
        }
      },
      stop() {
        if (stopped) return;
        stopped = true;
        activeLoops3D.delete(handle);
        if (!actx) return;
        const now = actx.currentTime;
        try {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(Math.max(0.001, g.gain.value), now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
          src.stop(now + 0.07);
        } catch (e) {}
      }
    };

    src.onended = () => {
      activeLoops3D.delete(handle);
      try { src.disconnect(); g.disconnect(); panner.disconnect(); } catch (e) {}
    };

    activeLoops3D.add(handle);
    return handle;
  }

  function stopAllLoops3D() {
    for (const h of Array.from(activeLoops3D)) h.stop();
    activeLoops3D.clear();
  }

  function play(rawKey) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const k = KEY_ALIASES[rawKey] || rawKey;

    const buf = buffers.get(k);
    if (buf) {
      const cfg = SFX_FILES[k];
      const src = c.createBufferSource();
      const g = c.createGain();
      src.buffer = buf;
      g.gain.value = cfg?.vol ?? 0.85;
      src.connect(g);
      g.connect(master);
      src.start();
      return;
    }

    playSynth(c, k, synthBus);
  }

  function updateListener(x, y, z, fx, fy, fz) {
    listenerPose.x = x; listenerPose.y = y; listenerPose.z = z;
    listenerPose.fx = fx; listenerPose.fy = fy; listenerPose.fz = fz;
    if (actx) applyListenerPose(actx);
  }

  function updateWind(active, shelterFactor = 0) {
    windActiveWanted = Boolean(active);
    lastShelter = Math.max(0, Math.min(1, Number(shelterFactor) || 0));

    if (!actx) return;
    if (windActiveWanted && !windSrc && buffers.has("wind")) {
      ensureWindNodes(actx);
    }
    if (!windGain || !windFilter) return;

    const t = actx.currentTime;
    if (!windActiveWanted) {
      windGain.gain.setTargetAtTime(0.0, t, 0.25);
      return;
    }

    const targetVol = 0.50 * (1 - lastShelter * 0.74);
    const targetFreq = 16000 * Math.pow(0.0275, lastShelter);

    windGain.gain.setTargetAtTime(targetVol, t, 0.22);
    windFilter.frequency.setTargetAtTime(targetFreq, t, 0.22);
  }

  function toggleMute() {
    muted = !muted;
    if (master && actx) {
      master.gain.setTargetAtTime(muted ? 0.0 : 1.0, actx.currentTime, 0.03);
    }
    return muted;
  }

  return { play, play3D, startLoop3D, stopAllLoops3D, updateListener, updateWind, toggleMute, unlock: ensure };
})();
