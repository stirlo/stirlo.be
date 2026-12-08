import { advance, confine, createField } from './physics.js';

const STEP = 1 / 120;
const TAU = Math.PI * 2;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const config = {
  blocks: { name: 'Block pool', background: '#182b32', accent: '#ff936d', colors: ['#ff9869', '#a7dcd4', '#d2b48b'] },
  space: { name: 'Orbital play', background: '#101326', accent: '#c5b0ff', colors: ['#c4a7ff', '#83c5ff', '#ffc47b'] },
  card: { name: 'Card table', background: '#13251b', accent: '#abde83', colors: ['#aedd81', '#e0ead8', '#72a973'] },
};

/** Mount one isolated field using native dialog controls and a local canvas. */
function mount(script) {
  const mode = script.dataset.playMode;
  const theme = config[mode];
  if (!theme || !HTMLDialogElement.prototype.showModal) return;

  const launch = document.createElement('button');
  launch.className = 'play-launch';
  launch.dataset.mode = mode;
  launch.type = 'button';
  launch.textContent = 'Play';
  launch.setAttribute('aria-haspopup', 'dialog');
  const dialog = document.createElement('dialog');
  dialog.className = 'play-window';
  dialog.dataset.mode = mode;
  dialog.setAttribute('aria-labelledby', 'play-title');
  dialog.innerHTML = `
    <header><h2 id="play-title"></h2><button type="button" data-close>Close</button></header>
    <canvas tabindex="0" aria-label="Flick or tap the objects. Arrows aim a nudge and Space flicks."></canvas>
    <footer>
      <label><input type="checkbox" switch data-multiball> Multiball</label>
      <label data-gravity-control hidden><input type="checkbox" switch data-gravity> Gravity</label>
      <label><input type="checkbox" switch data-sound> Sound</label>
      <label data-vibration hidden><input type="checkbox" switch data-haptics> Haptics</label>
      <button type="button" data-reset>Reset</button>
      <output></output>
    </footer>`;
  dialog.querySelector('h2').textContent = theme.name;
  const canvas = dialog.querySelector('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const multi = dialog.querySelector('[data-multiball]');
  const gravity = dialog.querySelector('[data-gravity]');
  gravity.parentElement.hidden = mode !== 'card';
  const sound = dialog.querySelector('[data-sound]');
  const haptics = dialog.querySelector('[data-haptics]');
  haptics.parentElement.hidden = typeof navigator.vibrate !== 'function';
  const count = dialog.querySelector('output');
  const impacts = [];
  const shards = [];
  const broken = new Set();
  let held;
  let width;
  let height;
  let ratio = 1;
  let field;
  let animation = 0;
  let last = 0;
  let accumulator = 0;
  let nextArrival = 0;
  let lastFeedback = 0;
  let audio;
  let well;
  let artwork;
  let selected = 0;
  let started = false;

  function counter() {
    count.textContent = 'Objects ' + field.objects.length;
    dialog.dataset.objects = String(field.objects.length);
  }

  function measure() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const fromWidth = width || bounds.width;
    const fromHeight = height || bounds.height;
    width = bounds.width;
    height = bounds.height;
    ratio = Math.min(devicePixelRatio || 1, 1.6, Math.sqrt(1_050_000 / (width * height)));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    if (field) {
      for (const body of field.objects) {
        body.x *= width / fromWidth;
        body.y *= height / fromHeight;
        confine(body, width, height);
      }
    }
  }

  function reset() {
    release(false);
    field = createField(location.hostname, mode, width, height);
    last = accumulator = selected = 0;
    nextArrival = performance.now() + 5800;
    impacts.length = shards.length = 0;
    multi.checked = gravity.checked = false;
    counter();
    paint(0);
  }

  function feedback(body, force) {
    const now = performance.now();
    if (now - lastFeedback < 105 || force < 170) return;
    lastFeedback = now;
    if (haptics.checked && typeof navigator.vibrate === 'function') navigator.vibrate(Math.min(28, 9 + force / 55));
    if (!sound.checked || audio?.state !== 'running') return;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    const start = audio.currentTime;
    tone.type = 'sine';
    tone.frequency.setValueAtTime(105 + (body.hue % 90), start);
    tone.frequency.exponentialRampToValueAtTime(54, start + 0.078);
    gain.gain.setValueAtTime(Math.min(0.12, force / 8500), start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.09);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.1);

  }

  function hit(first, second, force) {
    const x = second ? (first.x + second.x) / 2 : first.x;
    const y = second ? (first.y + second.y) / 2 : first.y;
    if (impacts.length < 18) impacts.push({ x, y, age: 0, size: Math.min(55, 12 + force / 27) });
    feedback(first, force);
    for (const body of second ? [first, second] : [first]) {
      if (!body.held && (body.kind === 'cube' || body.kind === 'rock') &&
          force > (body.kind === 'cube' ? 515 : 470)) broken.add(body);
    }
  }

  function breakObjects() {
    if (!broken.size) return;
    for (const body of broken) {
      const index = field.objects.indexOf(body);
      if (index < 0) continue;
      field.objects.splice(index, 1);
      for (let i = 0; i < 7 && shards.length < 92; i++) {
        const angle = i * TAU / 7 + body.angle;
        const speed = 60 + field.random() * 190;
        shards.push({
          x: body.x, y: body.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          angle, size: body.r * (0.19 + field.random() * 0.2), age: 0, hue: body.hue,
        });
      }
    }
    broken.clear();
    counter();
  }

  function backdrop(time) {
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = mode === 'blocks' ? '#b4e6e21a' : '#a1ade321';
    if (mode === 'blocks') {
      ctx.beginPath();
      for (let y = 24; y < height; y += 34) {
        ctx.moveTo(0, y);
        for (let x = 0; x <= width + 16; x += 16) {
          ctx.lineTo(x, y + Math.sin(x * 0.021 + y * 0.095 + time) * 3);
        }
      }
      ctx.stroke();
    } else if (mode === 'space') {
      ctx.fillStyle = '#d4d9f79e';
      for (let i = 0; i < 110; i++) {
        const x = ((i * 147.33 + time * (i % 4)) % width + width) % width;
        const y = (i * 79.11) % height;
        ctx.fillRect(x, y, i % 11 ? 1 : 2, i % 11 ? 1 : 2);
      }
    }
  }

  function drawBody(body) {
    const { x, y, r, angle, kind, hue } = body;
    const color = theme.colors[hue % theme.colors.length];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (kind === 'cube') {
      const half = r * 0.69;
      ctx.fillStyle = '#09121988';
      ctx.fillRect(-half + 3, -half + 4, half * 2, half * 2);
      ctx.fillStyle = color;
      ctx.fillRect(-half, -half, half * 2, half * 2);
      ctx.strokeStyle = '#26363c';
      ctx.strokeRect(-half + 4, -half + 4, half * 2 - 8, half * 2 - 8);
      ctx.fillStyle = '#fcf4eb';
      ctx.fillRect(-half + 5, -half + 5, 3, 3);
    } else if (kind === 'card') {
      const image = artwork?.[body.back];
      const w = r * 1.85;
      const h = w * 0.5625;
      ctx.fillStyle = color;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      if (image?.complete && image.naturalWidth) ctx.drawImage(image, -w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#dbe4c9';
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    } else {
      if (kind === 'ringed') {
        ctx.strokeStyle = '#efd7a5';
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.38, r * 0.38, 0, 0, TAU);
        ctx.stroke();
      }
      if (kind === 'comet') {
        const tail = ctx.createLinearGradient(-r * 3, 0, r / 3, 0);
        tail.addColorStop(0, '#9cd8ff00');
        tail.addColorStop(1, '#9cd8ffaa');
        ctx.fillStyle = tail;
        ctx.beginPath();
        ctx.moveTo(-r * 3, -r * 0.25);
        ctx.lineTo(r * 0.2, -r * 0.56);
        ctx.lineTo(r * 0.2, r * 0.56);
        ctx.fill();
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      if (kind === 'rock') {
        for (let i = 0; i < 8; i++) {
          const theta = i * TAU / 8;
          const radius = r * (0.72 + ((hue + i * 9) % 17) * 0.016);
          const px = Math.cos(theta) * radius;
          const py = Math.sin(theta) * radius;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        const shade = ctx.createRadialGradient(-r * 0.4, -r * 0.4, 0, 0, 0, r);
        shade.addColorStop(0, '#fff3dd');
        shade.addColorStop(0.4, color);
        shade.addColorStop(1, kind === 'star' ? color : '#37416e');
        ctx.fillStyle = shade;
        ctx.arc(0, 0, r * (kind === 'ringed' ? 0.78 : 0.91), 0, TAU);
      }
      ctx.fill();
    }
    if (body.held || (canvas === document.activeElement && field.objects[selected] === body)) {
      ctx.strokeStyle = '#ffffffc0';
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paint(dt) {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    backdrop(REDUCED.matches ? 0 : performance.now() * 0.00048);
    for (const ripple of impacts) {
      ripple.age += dt;
      ctx.globalAlpha = Math.max(0, 1 - ripple.age / 0.53);
      ctx.strokeStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, 7 + ripple.size * ripple.age * 3, 0, TAU);
      ctx.stroke();
    }
    for (let i = impacts.length - 1; i >= 0; i--) if (impacts[i].age >= 0.53) impacts.splice(i, 1);
    ctx.globalAlpha = 1;
    if (well && performance.now() - well.start >= 380) {
      const glow = ctx.createRadialGradient(well.x, well.y, 4, well.x, well.y, 48);
      glow.addColorStop(0, '#030411');
      glow.addColorStop(0.44, '#8063a5bb');
      glow.addColorStop(1, '#8063a500');
      ctx.fillStyle = glow;
      ctx.fillRect(well.x - 48, well.y - 48, 96, 96);
    }
    for (const body of field.objects) drawBody(body);
    for (const shard of shards) {
      shard.age += dt;
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      ctx.globalAlpha = Math.max(0, 1 - shard.age / 0.85);
      ctx.fillStyle = theme.colors[shard.hue % theme.colors.length];
      ctx.fillRect(shard.x, shard.y, shard.size, shard.size);
    }
    for (let i = shards.length - 1; i >= 0; i--) if (shards[i].age >= 0.85) shards.splice(i, 1);
    ctx.globalAlpha = 1;
  }

  function run(now) {
    animation = 0;
    if (!dialog.open || document.hidden) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    if (last && now - last < (REDUCED.matches ? 32 : 15)) {
      animation = requestAnimationFrame(run);
      return;
    }
    last = now;
    accumulator += dt;
    while (accumulator >= STEP) {
      for (const body of field.objects) {
        if (body.held) continue;
        if (gravity.checked) body.vy += 430 * STEP;
        if (well && now - well.start >= 380) {
          const dx = well.x - body.x;
          const dy = well.y - body.y;
          const distance = Math.max(12, Math.hypot(dx, dy));
          const pull = Math.min(1500, 90000 / distance) * STEP / distance;
          body.vx += (dx - 0.45 * dy) * pull;
          body.vy += (dy + 0.45 * dx) * pull;
        }
      }
      advance(field.objects, width, height, STEP, mode, hit);
      breakObjects();
      accumulator -= STEP;
    }
    if (mode === 'space' && now >= nextArrival) {
      const arrival = field.extra(true);
      if (arrival) {
        impacts.push({ x: arrival.x, y: arrival.y, age: 0, size: 37 });
        counter();
      }
      nextArrival = now + (multi.checked ? 2100 : 5800 + field.random() * 4200);
    }
    paint(dt);
    animation = requestAnimationFrame(run);
  }

  function point(event) {
    const frame = canvas.getBoundingClientRect();
    return { x: event.clientX - frame.left, y: event.clientY - frame.top };
  }

  function pushAt(x, y, strength) {
    for (const body of field.objects) {
      const dx = body.x - x;
      const dy = body.y - y;
      const distance = Math.hypot(dx, dy);
      if (distance > 145) continue;
      const bearing = distance ? Math.atan2(dy, dx) : field.random() * TAU;
      const force = strength * (1 - distance / 145);
      body.vx += Math.cos(bearing) * force;
      body.vy += Math.sin(bearing) * force;
    }
    if (impacts.length < 18) impacts.push({ x, y, age: 0, size: 49 });
  }

  function release(fling, event) {
    if (well && (!event || event.pointerId === well.pointer)) {
      const { x, y, start, pointer } = well;
      well = null;
      if (fling) pushAt(x, y, performance.now() - start >= 380 ? 810 : 395);
      if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    }
    if (!held || event && event.pointerId !== held.pointer) return;
    const { body, pointer, moved, time } = held;
    held = null;
    body.held = false;
    if (!fling || performance.now() - time > 120) {
      body.vx = body.vy = 0;
    } else if (!moved) {
      pushAt(body.x, body.y, 265);
    } else {
      body.vx *= 1.3;
      body.vy *= 1.3;
      body.spin += (body.vx + body.vy) / 480;
    }
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!field || held || well || event.button !== 0) return;
    const { x, y } = point(event);
    const body = [...field.objects].reverse().find(item => Math.hypot(item.x - x, item.y - y) < item.r + 9);
    if (!body) {
      if (mode === 'blocks') pushAt(x, y, 395);
      else {
        well = { x, y, start: performance.now(), pointer: event.pointerId };
        canvas.setPointerCapture(event.pointerId);
      }
      if (!field.objects.length) { field.extra(); counter(); }
      return;
    }
    body.held = true;
    body.vx = body.vy = 0;
    held = { body, pointer: event.pointerId, x, y, offsetX: body.x - x, offsetY: body.y - y, time: performance.now(), moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (well?.pointer === event.pointerId) Object.assign(well, point(event));
    if (!held || event.pointerId !== held.pointer) return;
    const { x, y } = point(event);
    const now = performance.now();
    const dt = Math.max(0.008, (now - held.time) / 1000);
    const { body } = held;
    const dx = x - held.x;
    const dy = y - held.y;
    held.moved ||= Math.abs(dx) + Math.abs(dy) > 2;
    body.vx = Math.max(-1350, Math.min(1350, body.vx * 0.25 + dx / dt * 0.75));
    body.vy = Math.max(-1350, Math.min(1350, body.vy * 0.25 + dy / dt * 0.75));
    body.x = x + held.offsetX;
    body.y = y + held.offsetY;
    confine(body, width, height);
    Object.assign(held, { x, y, time: now });
  });
  canvas.addEventListener('pointerup', event => release(true, event));
  canvas.addEventListener('pointercancel', event => release(false, event));
  canvas.addEventListener('lostpointercapture', event => release(false, event));

  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.target !== canvas || !field.objects.length) return;
    const body = field.objects[selected % field.objects.length];
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (direction) {
      event.preventDefault();
      body.vx += direction[0] * 280;
      body.vy += direction[1] * 280;
    } else if (event.code === 'Space') {
      event.preventDefault();
      pushAt(body.x, body.y, 490);
      selected = (selected + 1) % field.objects.length;
    }
  });

  multi.addEventListener('change', () => {
    if (!multi.checked) {
      if (mode === 'card') {
        release(false);
        field.objects.splice(1);
        counter();
      }
      return;
    }
    for (let i = 0; i < 3; i++) field.extra();
    counter();
  });
  sound.addEventListener('change', async () => {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!sound.checked || !Audio) return;
    try {
      audio ||= new Audio();
      await audio.resume();
      if (!dialog.open) await audio.suspend();
    } catch {
      sound.checked = false;
    }
  });

  function suspend() {
    cancelAnimationFrame(animation);
    animation = last = 0;
    release(false);
    if (audio?.state === 'running') audio.suspend().catch(() => {});
  }

  function open() {
    dialog.showModal();
    document.documentElement.classList.add('play-active');
    measure();
    if (mode === 'card' && !artwork) {
      artwork = ['/bizCardFront.png', '/bizcardgreenback.png'].map(src => {
        const image = new Image();
        image.src = src;
        return image;
      });
    }
    if (!started) reset();
    started = true;
    if (sound.checked) audio?.resume().catch(() => {});
    nextArrival = performance.now() + 5800;
    canvas.focus();
    if (!animation) animation = requestAnimationFrame(run);
  }

  launch.addEventListener('click', open);
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-reset]').addEventListener('click', reset);
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('play-active');
    suspend();
    launch.focus();
  });
  window.addEventListener('resize', () => { if (dialog.open) measure(); });
  document.addEventListener('visibilitychange', () => {
    if (!dialog.open) return;
    if (document.hidden) suspend();
    else if (!animation) animation = requestAnimationFrame(run);
  });
  document.body.append(launch, dialog);
  if (new URLSearchParams(location.search).get('play') === '1') open();
}

const script = document.querySelector('script[data-play-mode]');
if (script && 'HTMLDialogElement' in window) mount(script);
