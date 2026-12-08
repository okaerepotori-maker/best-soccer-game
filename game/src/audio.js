// Procedural Web Audio API soundscape for Pitchcraft: Floodlight Cup.
// Zero external audio assets; every sound is synthesized dynamically with strict try/catch guards.

const EVENT_COOLDOWN_MS = 35;

/**
 * Create a self-contained procedural Web Audio synthesizer.
 * @returns {{ unlock: () => void, playEvent: (ev: string | { type: string, power?: number, intensity?: number }) => void, setMuted: (flag: boolean) => boolean, isMuted: () => boolean }}
 */
export function createAudio() {
  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let whiteBuffer = null;
  let pinkBuffer = null;
  let muted = false;
  const lastTrigger = new Map();

  function getAudioCtor() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function buildNoiseBuffers(audioCtx) {
    const length = Math.max(1, Math.floor(audioCtx.sampleRate * 2.5));
    const white = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const pink = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const wData = white.getChannelData(0);
    const pData = pink.getChannelData(0);

    // Paul Kellet pink-noise approximation for natural stadium crowd warmth.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i += 1) {
      const w = Math.random() * 2 - 1;
      wData[i] = w;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    whiteBuffer = white;
    pinkBuffer = pink;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const Ctor = getAudioCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0 : 0.85, ctx.currentTime);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.setValueAtTime(-10, ctx.currentTime);
        limiter.knee.setValueAtTime(12, ctx.currentTime);
        limiter.ratio.setValueAtTime(6, ctx.currentTime);
        limiter.attack.setValueAtTime(0.003, ctx.currentTime);
        limiter.release.setValueAtTime(0.18, ctx.currentTime);
        masterGain.connect(limiter);
        limiter.connect(ctx.destination);
      } else {
        masterGain.connect(ctx.destination);
      }
      buildNoiseBuffers(ctx);
    } catch {
      ctx = null;
      masterGain = null;
      limiter = null;
    }
    return ctx;
  }

  function unlock() {
    try {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }
      const silent = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
      const src = audioCtx.createBufferSource();
      src.buffer = silent;
      src.connect(masterGain);
      src.start(0);
    } catch {
      // Ignore in headless or audio-restricted environments.
    }
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    try {
      if (ctx && masterGain) {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, now, 0.015);
      }
    } catch {
      // Ignore audio state errors.
    }
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function spawnNoise(buffer, startTime, duration, filterType, freqStart, freqEnd, q, peakGain, attack = 0.01) {
    if (!ctx || !masterGain || !buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attack, duration * 0.45));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(startTime, Math.random() * 0.8);
    src.stop(startTime + duration + 0.03);
  }

  function spawnBodyThump(startTime, fStart, fEnd, duration, peakGain, wave = 'sine', lpFreq = 800) {
    if (!ctx || !masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(fStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, fEnd), startTime + duration);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lpFreq, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function playPass(now, power) {
    const gainScale = 0.75 + power * 0.35;
    spawnBodyThump(now, 152, 54, 0.075, 0.34 * gainScale, 'sine', 420);
    spawnNoise(whiteBuffer, now, 0.042, 'bandpass', 680, 380, 1.9, 0.14 * gainScale, 0.003);
  }

  function playShot(now, power) {
    const p = 0.65 + power * 0.55;
    spawnBodyThump(now, 215, 44, 0.12, 0.52 * p, 'triangle', 640);
    spawnBodyThump(now, 125, 36, 0.14, 0.42 * p, 'sine', 300);
    spawnNoise(whiteBuffer, now, 0.036, 'bandpass', 1450, 720, 1.4, 0.24 * p, 0.002);
    // Subtle air whoosh trailing the booted ball.
    spawnNoise(whiteBuffer, now + 0.015, 0.19, 'bandpass', 520, 1550, 2.2, 0.13 * p, 0.04);
  }

  function playKickOrTackle(now, isTackle, power) {
    if (isTackle) {
      spawnBodyThump(now, 165, 58, 0.08, 0.28, 'triangle', 520);
      spawnNoise(whiteBuffer, now, 0.14, 'bandpass', 1150, 340, 1.5, 0.22, 0.008);
      return;
    }
    const p = 0.75 + power * 0.3;
    spawnBodyThump(now, 178, 66, 0.055, 0.24 * p, 'triangle', 580);
    spawnNoise(whiteBuffer, now, 0.032, 'bandpass', 980, 560, 2.0, 0.14 * p, 0.002);
  }

  function playSave(now, power) {
    // Gloved latex palm thump.
    spawnBodyThump(now, 140, 42, 0.095, 0.42 + power * 0.15, 'sine', 460);
    spawnNoise(whiteBuffer, now, 0.045, 'bandpass', 620, 320, 1.8, 0.22, 0.003);
    // Reactive crowd gasp / cheer swell.
    spawnNoise(pinkBuffer, now + 0.05, 0.68, 'bandpass', 480, 1180, 0.9, 0.28, 0.14);
  }

  function playPost(now) {
    const partials = [
      { freq: 682, gain: 0.30, dur: 0.62 },
      { freq: 1044, gain: 0.23, dur: 0.52 },
      { freq: 1695, gain: 0.08, dur: 0.30 },
    ];
    for (let i = 0; i < partials.length; i += 1) {
      const part = partials[i];
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(part.freq, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(part.gain, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + part.dur);

      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + part.dur + 0.02);
    }
    spawnNoise(whiteBuffer, now, 0.025, 'highpass', 1800, 1400, 0.9, 0.14, 0.001);
    spawnNoise(pinkBuffer, now + 0.04, 0.48, 'bandpass', 720, 460, 1.1, 0.16, 0.08);
  }

  function playWhistleBlast(startTime, duration, baseFreq = 2850, level = 0.22) {
    if (!ctx || !masterGain) return;
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(baseFreq, startTime);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(baseFreq * 1.98, startTime);

    // Rapid pea-ball trill FM warble.
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(38, startTime);

    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(92, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(level, startTime + 0.015);
    env.gain.setValueAtTime(level * 0.92, startTime + Math.max(0.02, duration - 0.04));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const overEnv = ctx.createGain();
    overEnv.gain.setValueAtTime(0.18, startTime);

    lfo.connect(lfoDepth);
    lfoDepth.connect(carrier.frequency);
    lfoDepth.connect(overtone.frequency);

    carrier.connect(env);
    overtone.connect(overEnv);
    overEnv.connect(env);
    env.connect(masterGain);

    carrier.start(startTime);
    overtone.start(startTime);
    lfo.start(startTime);
    carrier.stop(startTime + duration + 0.02);
    overtone.stop(startTime + duration + 0.02);
    lfo.stop(startTime + duration + 0.02);

    // Breathy referee air hiss around whistle core.
    spawnNoise(whiteBuffer, startTime, duration, 'bandpass', baseFreq, baseFreq + 250, 3.8, level * 0.32, 0.012);
  }

  function playGoal(now) {
    // 1. Sharp referee confirmation whistle.
    playWhistleBlast(now, 0.34, 2870, 0.22);

    // 2. Rising filtered pink-noise stadium roar (two stacked crowd layers).
    spawnNoise(pinkBuffer, now + 0.04, 2.3, 'bandpass', 320, 1280, 0.65, 0.56, 0.22);
    spawnNoise(pinkBuffer, now + 0.10, 2.0, 'lowpass', 1800, 900, 0.7, 0.34, 0.28);

    // 3. Triumphant stadium horn chord (F3 - C4 - F4 - A4).
    const hornNotes = [174.61, 261.63, 349.23, 440.0];
    const hornStart = now + 0.14;
    const hornDur = 1.45;

    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.Q.setValueAtTime(1.4, hornStart);
    hornFilter.frequency.setValueAtTime(750, hornStart);
    hornFilter.frequency.linearRampToValueAtTime(1650, hornStart + 0.28);
    hornFilter.frequency.exponentialRampToValueAtTime(880, hornStart + hornDur);

    const hornGain = ctx.createGain();
    hornGain.gain.setValueAtTime(0.0001, hornStart);
    hornGain.gain.linearRampToValueAtTime(0.26, hornStart + 0.14);
    hornGain.gain.setValueAtTime(0.22, hornStart + 0.85);
    hornGain.gain.exponentialRampToValueAtTime(0.0001, hornStart + hornDur);

    hornFilter.connect(hornGain);
    hornGain.connect(masterGain);

    for (let i = 0; i < hornNotes.length; i += 1) {
      const freq = hornNotes[i];
      for (let d = -1; d <= 1; d += 2) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, hornStart);
        osc.detune.setValueAtTime(d * 7, hornStart);

        const voiceGain = ctx.createGain();
        voiceGain.gain.setValueAtTime(i === 0 ? 0.22 : 0.16, hornStart);
        osc.connect(voiceGain);
        voiceGain.connect(hornFilter);
        osc.start(hornStart);
        osc.stop(hornStart + hornDur + 0.04);
      }
    }
  }

  function playUi(now) {
    spawnBodyThump(now, 840, 1260, 0.032, 0.11, 'sine', 2400);
  }

  function playEvent(ev) {
    if (muted) return;
    try {
      const rawType = typeof ev === 'string' ? ev : ev?.type;
      if (!rawType) return;
      const type = String(rawType).toLowerCase();

      const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = lastTrigger.get(type) ?? -Infinity;
      if (perfNow - prev < EVENT_COOLDOWN_MS && type !== 'whistle' && type !== 'goal') return;
      lastTrigger.set(type, perfNow);

      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const power = Math.max(0, Math.min(1, Number(ev?.power ?? ev?.intensity ?? 0.6)));

      switch (type) {
        case 'pass':
          playPass(now, power);
          break;
        case 'shot':
          playShot(now, power);
          break;
        case 'kick':
          playKickOrTackle(now, false, power);
          break;
        case 'tackle':
          playKickOrTackle(now, true, power);
          break;
        case 'save':
          playSave(now, power);
          break;
        case 'post':
        case 'crossbar':
          playPost(now);
          break;
        case 'whistle':
          playWhistleBlast(now, 0.28, 2850, 0.21);
          break;
        case 'kickoff':
          playWhistleBlast(now, 0.15, 2840, 0.20);
          playWhistleBlast(now + 0.21, 0.24, 2880, 0.22);
          break;
        case 'fulltime':
          playWhistleBlast(now, 0.16, 2850, 0.20);
          playWhistleBlast(now + 0.22, 0.16, 2850, 0.20);
          playWhistleBlast(now + 0.46, 0.48, 2880, 0.23);
          spawnNoise(pinkBuffer, now + 0.15, 1.8, 'bandpass', 420, 1080, 0.75, 0.34, 0.25);
          break;
        case 'goal':
          playGoal(now);
          break;
        case 'ui':
        case 'click':
          playUi(now);
          break;
        default:
          break;
      }
    } catch {
      // Never throw on audio synthesis errors.
    }
  }

  return { unlock, playEvent, setMuted, isMuted };
}
