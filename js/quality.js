const scales = { low: 0.6, medium: 0.75, high: 0.85, ultra: 1 };
const tiers = Object.keys(scales);
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Keep internal resolution within the frame budget and lower idle power use. */
export function createQuality(onChange, storageKey = 'tfp-quality-v1') {
  const parameter = new URLSearchParams(location.search).get('q');
  const pinned = tiers.includes(parameter) ? parameter : null;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const phone = matchMedia('(max-width: 650px) and (pointer: coarse)').matches;
  const initial = saved?.expires > Date.now() && tiers.includes(saved.tier)
    ? saved.tier : phone ? 'medium' : 'high';
  let index = tiers.indexOf(pinned ?? initial);
  let effective = -1;
  let lastInput = performance.now();
  let cooldown = 0;
  let slowSince = null;
  let fastSince = null;
  let windowStarted = 0;
  let refresh = 16.67;
  let calibrate = [];
  let samples = [];

  function setTier(next, now) {
    if (next < index) cooldown = now + 60_000;
    index = next;
    slowSince = fastSince = null;
    try { localStorage.setItem(storageKey, JSON.stringify({ tier: tiers[index], expires: Date.now() + 604_800_000 })); } catch {}
  }

  return {
    interact(now = performance.now()) { lastInput = now; },
    reset() { windowStarted = 0; samples = []; slowSince = fastSince = null; },
    frame(now, interval, cpuWork) {
      const idle = now - lastInput >= 600_000;
      const next = idle ? Math.max(0, index - 1) : index;
      if (effective !== next) {
        effective = next;
        onChange(tiers[next], scales[tiers[next]]);
      }
      if (!pinned && !idle && !reducedMotion.matches && interval > 0) {
        if (calibrate.length < 90) {
          calibrate.push(interval);
          if (calibrate.length === 90) refresh = calibrate.sort((a, b) => a - b)[9];
        }
        if (!windowStarted) windowStarted = now;
        samples.push([interval, cpuWork]);
        if (now - windowStarted >= 500) {
          const middle = Math.floor(samples.length / 2);
          const medianFrame = samples.map(sample => sample[0]).sort((a, b) => a - b)[middle];
          const medianCPU = samples.map(sample => sample[1]).sort((a, b) => a - b)[middle];
          slowSince = medianFrame > refresh * 1.2 ? slowSince ?? now : null;
          fastSince = medianFrame <= refresh * 1.06 && medianCPU < refresh * 0.7 ? fastSince ?? now : null;
          if (slowSince !== null && now - slowSince >= 2000 && index > 0) setTier(index - 1, now);
          if (fastSince !== null && now - fastSince >= (phone && index === 2 ? 30_000 : 10_000)
            && now >= cooldown && index < 3) setTier(index + 1, now);
          samples = [];
          windowStarted = now;
        }
      }
      return idle || reducedMotion.matches ? 30 : Infinity;
    },
  };
}
