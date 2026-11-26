// Synthesised sound only — no audio files, no network. Every call is guarded:
// if the browser has no AudioContext, or it refuses to start (headless
// screenshots, no user gesture yet), the game plays on silently instead of
// crashing. The engine is two detuned oscillators whose pitch follows the
// throttle; rings, landings and crashes are short beeps and thuds.
export function createSound() {
  let context = null;
  let engineOscA = null;
  let engineOscB = null;
  let engineGain = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (context || started) return context;
    started = true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      context = new AudioContext();
      engineGain = context.createGain();
      engineGain.gain.value = 0;
      engineGain.connect(context.destination);
      engineOscA = context.createOscillator();
      engineOscA.type = 'sawtooth';
      engineOscA.frequency.value = 55;
      engineOscB = context.createOscillator();
      engineOscB.type = 'triangle';
      engineOscB.frequency.value = 82;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      engineOscA.connect(filter);
      engineOscB.connect(filter);
      filter.connect(engineGain);
      engineOscA.start();
      engineOscB.start();
    } catch {
      context = null;
    }
    return context;
  }

  function unlock() {
    const ctx = ensure();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      // Headless or locked-down audio: silence is fine.
    }
  }

  function beep(frequency, duration, type, volume) {
    if (muted) return;
    const ctx = ensure();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume || 0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Sound is decoration; never let it break the game.
    }
  }

  return {
    /** Call on the first user gesture; safe to call any time. */
    unlock,
    /** Engine hum follows throttle (0..1) and speed (0..1). */
    engine(throttle, speedNorm) {
      if (muted) {
        if (engineGain) {
          try { engineGain.gain.value = 0; } catch { /* silent */ }
        }
        return;
      }
      const ctx = ensure();
      if (!ctx || !engineOscA || !engineGain) return;
      try {
        const base = 42 + throttle * 55 + speedNorm * 30;
        engineOscA.frequency.setTargetAtTime(base, ctx.currentTime, 0.08);
        engineOscB.frequency.setTargetAtTime(base * 1.5, ctx.currentTime, 0.08);
        engineGain.gain.setTargetAtTime(0.028 + throttle * 0.035, ctx.currentTime, 0.1);
      } catch {
        // Silent is fine.
      }
    },
    ring() {
      beep(880, 0.22, 'sine', 0.2);
      setTimeout(() => beep(1318, 0.3, 'sine', 0.16), 90);
    },
    missed() {
      beep(220, 0.25, 'square', 0.07);
    },
    crash() {
      beep(70, 0.5, 'sawtooth', 0.22);
    },
    landed() {
      beep(523, 0.18, 'sine', 0.18);
      setTimeout(() => beep(784, 0.3, 'sine', 0.18), 140);
    },
    fuelLow() {
      beep(660, 0.15, 'square', 0.08);
    },
    toggleMute() {
      muted = !muted;
      if (muted && engineGain) {
        try { engineGain.gain.value = 0; } catch { /* silent */ }
      }
      return muted;
    },
  };
}
