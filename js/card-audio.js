/** Start, stop and trigger a small pentatonic voice independently of the scene. */
export function createCardAudio() {
  let context;
  let enabled = false;
  const scale = [0, 2, 4, 7, 9];

  function tone(frequency, waveform = 'sine', level = 0.045) {
    const start = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = waveform;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.34);
  }

  return {
    async start() {
      const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Audio) return false;
      context ??= new Audio();
      await context.resume();
      enabled = context.state === 'running';
      return enabled;
    },
    stop() {
      enabled = false;
      return context?.suspend();
    },
    trigger(combo, corner) {
      if (!enabled || context.state !== 'running') return;
      const step = Math.min(14, Math.max(0, Math.floor(combo)));
      if (corner) {
        tone(110, 'sawtooth', 0.015);
        [220, 277.18, 329.63].forEach(frequency => tone(frequency));
      } else {
        tone(220 * 2 ** (Math.floor(step / 5) + scale[step % 5] / 12));
      }
    },
  };
}
