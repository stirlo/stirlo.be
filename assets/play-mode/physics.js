const PRIMES = [5, 7, 11, 13];
const TAU = Math.PI * 2;
const LIMIT = 24;
const SPEED_LIMIT = 1500;

/** Mix the local calendar date into a repeatable layout for one site. */
export function dailyPattern(site, now = new Date()) {
  const key = [site, now.getFullYear(), now.getMonth() + 1, now.getDate()].join(':');
  let seed = 2166136261;
  for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  seed ^= seed >>> 16;
  return { seed: seed >>> 0, count: PRIMES[(seed >>> 0) % PRIMES.length] };
}

/** Spread the daily shapes into a rotated crystal lattice. */
export function cubeLayout(site, date) {
  const { seed, count } = dailyPattern(site, date);
  const positions = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0],
    [-1, 0, 0], [0, -1, 0], [1, 0, 1], [-1, -1, 0], [0, 1, 1],
    [0, 0, 2], [-1, 0, 1], [0, -1, 1],
  ];
  return positions.slice(0, count).map(([x, y, z]) => seed & 8 ? [y, x, z] : [x, y, z]);
}

export function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keep dragged, overlapping and recently spawned bodies inside the field. */
export function confine(body, width, height) {
  const boundX = Math.min(body.r, width / 2);
  const boundY = Math.min(body.r, height / 2);
  let impact = 0;
  if (body.x <= boundX || body.x >= width - boundX) {
    if (body.x <= boundX && body.vx < 0 || body.x >= width - boundX && body.vx > 0) {
      impact = Math.abs(body.vx);
      body.vx *= -0.78;
    }
    body.x = Math.max(boundX, Math.min(width - boundX, body.x));
  }
  if (body.y <= boundY || body.y >= height - boundY) {
    if (body.y <= boundY && body.vy < 0 || body.y >= height - boundY && body.vy > 0) {
      impact = Math.max(impact, Math.abs(body.vy));
      body.vy *= -0.78;
    }
    body.y = Math.max(boundY, Math.min(height - boundY, body.y));
  }
  return impact;
}

/** Resolve a circular contact impulse and return its closing speed. */
export function collide(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const overlap = a.r + b.r - distance;
  if (overlap <= 0 || (a.held && b.held)) return 0;
  const nx = distance ? dx / distance : 1;
  const ny = distance ? dy / distance : 0;
  const first = a.held ? 0 : 1 / (a.r * a.r);
  const second = b.held ? 0 : 1 / (b.r * b.r);
  const inverseMass = first + second;
  const push = Math.max(0, overlap - 0.25) * 0.9 / inverseMass;
  a.x -= nx * push * first;
  a.y -= ny * push * first;
  b.x += nx * push * second;
  b.y += ny * push * second;
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return 0;
  const impulse = closing * 1.82 / inverseMass;
  a.vx -= nx * impulse * first;
  a.vy -= ny * impulse * first;
  b.vx += nx * impulse * second;
  b.vy += ny * impulse * second;
  a.spin -= closing * first / inverseMass * 0.008;
  b.spin += closing * second / inverseMass * 0.008;
  return closing;
}

/** Simulate the field in short, bounded steps so fast flicks cannot skip contacts. */
export function advance(bodies, width, height, dt, mode, onHit) {
  const drag = Math.exp(-(mode === 'space' ? 0.17 : mode === 'card' ? 0.31 : 0.7) * dt);
  for (const body of bodies) {
    if (body.held) continue;
    const speed = Math.hypot(body.vx, body.vy);
    const limit = Math.min(1, SPEED_LIMIT / (speed || 1));
    body.vx *= drag * limit;
    body.vy *= drag * limit;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.spin * dt;
    body.spin *= drag;
    const wall = confine(body, width, height);
    if (wall > 85) onHit(body, null, wall);
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const speed = collide(a, b);
      if (speed > 65) onHit(a, b, speed);
    }
  }
}

/** Create the daily cluster or a seeded set of moving cards or space objects. */
export function createField(site, mode, width, height, date = new Date()) {
  const { seed, count } = dailyPattern(site, date);
  const random = seededRandom(seed);
  const objects = [];
  let serial = 0;

  function add(kind, x, y, velocity = 0) {
    if (objects.length >= LIMIT) return;
    const size = Math.min(width, height);
    const r = kind === 'card' ? Math.max(14, Math.min(39, size / 10)) :
      kind === 'cube' ? Math.max(10, Math.min(24, size / 15)) :
      (kind === 'planet' || kind === 'ringed') ? 12 + random() * 11 : 7 + random() * 9;
    const bearing = random() * TAU;
    const body = {
      id: ++serial, kind, r, x, y, hue: Math.floor(random() * 360), back: (serial + 1) % 2,
      vx: Math.cos(bearing) * velocity, vy: Math.sin(bearing) * velocity,
      angle: random() * TAU, spin: (random() - 0.5) * (velocity ? 1.8 : 0.3),
    };
    confine(body, width, height);
    objects.push(body);
    return body;
  }

  const types = ['planet', 'rock', 'comet', 'ringed', 'rock', 'star'];
  function extra(refresh = false) {
    if (refresh && objects.length >= LIMIT) {
      const oldest = objects.findIndex(body => !body.held);
      if (oldest !== -1) objects.splice(oldest, 1);
    }
    const kind = mode === 'space' ? types[Math.floor(random() * types.length)] : mode === 'card' ? 'card' : 'cube';
    return add(kind, width * (0.15 + random() * 0.7), height * (0.18 + random() * 0.65), mode === 'blocks' ? 35 : 150);
  }

  const total = mode === 'blocks' ? count : mode === 'card' ? 1 : 6;
  const reach = Math.min(width, height) * 0.32;
  for (let i = 0; i < total; i++) {
    const bearing = i * 2.399963 + (seed & 15) * 0.38;
    const distance = reach * Math.sqrt((i + 0.3) / total);
    add(mode === 'blocks' ? 'cube' : mode === 'card' ? 'card' : types[i],
      width / 2 + (total === 1 ? 0 : Math.cos(bearing) * distance),
      height / 2 + (total === 1 ? 0 : Math.sin(bearing) * distance),
      mode === 'blocks' ? 0 : 57 + random() * 62);
  }
  return { objects, extra, random };
}
