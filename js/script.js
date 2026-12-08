/* ========================================
 * 3D DVD SCREENSAVER - BUSINESS CARD EDITION
 * ========================================
 * Classic DVD bouncing with 3D card that flips
 * and shows both sides. Optimized for Safari/iPad.
 */

/* ---------- 0. ES-MODULE IMPORTS ---------- */
import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  TextureLoader,
  SRGBColorSpace,
  MeshStandardMaterial,
  Mesh,
  DirectionalLight,
  AmbientLight,
  Vector2,
  MathUtils,
  BufferGeometry,
  PointsMaterial,
  Points,
  Float32BufferAttribute,
  AdditiveBlending,
  Group,
  BoxGeometry,
  Color
} from 'three';

import { bounce } from './collision.js';
import { createCardAudio } from './card-audio.js';
import { createQuality, reducedMotion } from './quality.js';

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/* ---------- 1. CONFIGURATION ---------- */
const CARD_WIDTH = 400;      // Card width in pixels
const CARD_HEIGHT = 225;     // Card height (business card ratio)
const SPEED = 110;             // Base movement speed
const FLIP_SPEED = 0.02;     // Card flip rotation speed
const SPARK_COUNT = 8;       // Number of sparks on bounce
const SPARK_LIFE = 800;      // Spark lifetime in ms

/* ---------- 2. SCENE SETUP ---------- */
const scene = new Scene();
const camera = new PerspectiveCamera(75, window.innerWidth / window.innerHeight, 5, 2000);
const renderer = new WebGLRenderer({
  canvas: document.getElementById('dvdCanvas'),
  antialias: true,
  alpha: true
});

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Optimize for mobile

/* ---------- 3. TEXTURE LOADING WITH CACHE BUSTING ---------- */
const textureLoader = new TextureLoader();

// Create fallback materials first
const frontMaterial = new MeshStandardMaterial({
  color: 0x71ae4f,
  metalness: 0.1,
  roughness: 0.3
});

const backMaterial = new MeshStandardMaterial({
  color: 0x2d5a2d,
  metalness: 0.1,
  roughness: 0.3
});

// Load front texture
textureLoader.load(
  'bizCardFront.png',
  (texture) => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    frontMaterial.map = texture;
    frontMaterial.color.setHex(0xffffff); // Reset to white for texture
    frontMaterial.needsUpdate = true;
  },
  undefined,
  (error) => {
    console.error('❌ Front texture failed:', error);
  }
);

// Load back texture
textureLoader.load(
  'bizcardgreenback.png',
  (texture) => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    backMaterial.map = texture;
    backMaterial.color.setHex(0xffffff); // Reset to white for texture
    backMaterial.needsUpdate = true;
  },
  undefined,
  (error) => {
    console.error('❌ Back texture failed:', error);
  }
);

/* ---------- 4. CARD CREATION ---------- */
// Assign each texture to the solid's own face so no layers compete for depth.
const edgeMaterial = new MeshStandardMaterial({ color: 0x71ae4f, metalness: 0.7, roughness: 0.28 });
const card = new Mesh(new BoxGeometry(CARD_WIDTH, CARD_HEIGHT, 5), [
  edgeMaterial, edgeMaterial, edgeMaterial, edgeMaterial, frontMaterial, backMaterial,
]);
const cardGroup = new Group();
cardGroup.add(card);
scene.add(cardGroup);

/* ---------- 5. LIGHTING ---------- */
const directionalLight = new DirectionalLight(0xffffff, 1.2);
directionalLight.position.set(2, 2, 5);
scene.add(directionalLight);

const ambientLight = new AmbientLight(0x404040, 0.6);
scene.add(ambientLight);

/* ---------- 6. POST-PROCESSING ---------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new Vector2(window.innerWidth, window.innerHeight),
  0.3, // Reduced bloom for mobile performance
  0.4,
  0.85
);
composer.addPass(bloomPass);
// Composer renders into its own buffer, so the canvas antialias setting is insufficient.
const antialias = new ShaderPass(FXAAShader);
const drawingBuffer = new Vector2();
composer.addPass(antialias);

/* ---------- 7. PARTICLE SYSTEM ---------- */
const sparksGeometry = new BufferGeometry();
const sparksMaterial = new PointsMaterial({
  color: 0xffffff,
  size: 3,
  transparent: true,
  opacity: 0,
  blending: AdditiveBlending
});
const sparksSystem = new Points(sparksGeometry, sparksMaterial);
scene.add(sparksSystem);

const velocity = new Vector2();
const position = new Vector2();
const controls = document.querySelector('.card-controls');
const countLabel = document.querySelector('#corner-count');
const wake = document.querySelector('#impact-wake');
const trail = document.querySelector('#card-trail');
const ink = trail.getContext('2d');
let previousX = 0;
let previousY = 0;
const glow = new Color();
const swatches = [[0, 100, 45, 58], [0.5, 170, 80, 60], [1, 42, 100, 75], [1.6, -40, 100, 70]];
const materials = [[0.2, 0.24], [0.9, 0.14], [0.4, 0.3], [0.8, 0.24], [0.5, 0.48]];
let heat = 0;
let combo = 0;
let hits = 0;
let corners = 0;
let lastHit = -Infinity;
let last = 0;
let lastRender = 0;
let work = 0;
let cornerAt = -Infinity;
let animation;
const audio = createCardAudio();
let contextLost = false;
let qualityScale = 0.75;
let spin = 0;
let spinSpeed = 0;
let squashX = 1;
let squashY = 1;
let squashSpeedX = 0;
let squashSpeedY = 0;
let cssWorld = 1;
let boundX = 0;
let boundY = 0;
try {
  const saved = JSON.parse(localStorage.getItem('tfp-card-heat'));
  if (Number.isSafeInteger(saved?.hits) && saved.hits >= 0) hits = saved.hits;
  if (Number.isSafeInteger(saved?.corners) && saved.corners >= 0) corners = saved.corners;
} catch {}

const quality = createQuality((tier, scale) => {
  qualityScale = scale;
  bloomPass.enabled = tier !== 'low';
  resize();
});

/** Preserve the two card faces and derive collision bounds in CSS pixels. */
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * qualityScale);
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(Math.min(devicePixelRatio, 2) * qualityScale);
  composer.setSize(innerWidth, innerHeight);
  renderer.getDrawingBufferSize(drawingBuffer);
  antialias.material.uniforms.resolution.value.set(1 / drawingBuffer.x, 1 / drawingBuffer.y);
  cssWorld = 2 * camera.position.z * Math.tan(MathUtils.degToRad(camera.fov / 2)) / innerHeight;
  const fit = Math.min(1, innerWidth * 0.58 * cssWorld / CARD_WIDTH, innerHeight * 0.5 * cssWorld / CARD_HEIGHT);
  cardGroup.scale.setScalar(fit);
  boundX = Math.max(0, (innerWidth - CARD_WIDTH * fit / cssWorld) / 2);
  boundY = Math.max(0, (innerHeight - CARD_HEIGHT * fit / cssWorld) / 2);
  trail.width = Math.max(1, Math.round(innerWidth * 0.5));
  trail.height = Math.max(1, Math.round(innerHeight * 0.5));
}

/** Reset the existing arrow-key and mouse-controlled card to its starting position. */
function init() {
  camera.position.z = 800;
  const angle = MathUtils.degToRad([30, 45, 60, 120, 135, 150, 210, 225, 240, 300, 315, 330][Math.floor(Math.random() * 12)]);
  velocity.set(Math.cos(angle) * SPEED, Math.sin(angle) * SPEED);
  position.set(0, 0);
  previousX = previousY = 0;
  cardGroup.position.set(0, 0, 0);
  resize();
}

/** Keep both animation loops and heat decay tied to visible elapsed time. */
function animate(now) {
  const interval = last ? now - last : 0;
  last = now;
  animation = requestAnimationFrame(animate);
  if (document.documentElement.classList.contains('play-active')) {
    lastRender = 0;
    return;
  }
  const maxFPS = quality.frame(now, interval, work);
  if (now - lastRender < 1000 / maxFPS - 1) return;
  const start = performance.now();
  const dt = lastRender ? Math.min((now - lastRender) / 1000, 0.05) : 0;
  lastRender = now;
  const reduce = reducedMotion.matches;
  heat *= Math.exp(-0.277 * dt);
  const slowAge = (now - cornerAt) / 1000;
  const timeScale = reduce ? 0.28 : slowAge < 0.9 ? 0.12 : 1 - 0.88 * Math.exp(-2.5 * (slowAge - 0.9));
  const target = SPEED * (1 + heat * 0.9);
  velocity.setLength(MathUtils.lerp(velocity.length(), target, 1 - Math.exp(-1.6 * dt)));
  const hit = bounce(position.x, position.y, velocity.x, velocity.y, boundX, boundY, dt * timeScale);
  position.set(hit.x, hit.y);
  velocity.set(hit.vx, hit.vy);
  cardGroup.position.set(position.x * cssWorld, position.y * cssWorld, 0);
  if (hit.hitX || hit.hitY) onBounce(now, hit);
  if (!reduce) {
    spinSpeed += (-60 * spin - 7 * spinSpeed) * dt;
    spin += spinSpeed * dt;
    squashSpeedX += (220 * (1 - squashX) - 14 * squashSpeedX) * dt;
    squashSpeedY += (220 * (1 - squashY) - 14 * squashSpeedY) * dt;
    squashX += squashSpeedX * dt;
    squashY += squashSpeedY * dt;
    cardGroup.rotation.y += 1.2 * dt * timeScale;
    cardGroup.rotation.z = spin;
    cardGroup.children.forEach(mesh => mesh.scale.set(squashX, squashY, 1));
    updateParallax();
  }
  const upper = swatches.findIndex(stop => stop[0] > heat);
  const a = swatches[upper < 1 ? swatches.length - 1 : upper - 1];
  const b = swatches[upper < 1 ? swatches.length - 1 : upper];
  const blend = a === b ? 0 : (heat - a[0]) / (b[0] - a[0]);
  glow.setHSL(MathUtils.lerp(a[1], b[1], blend) / 360, MathUtils.lerp(a[2], b[2], blend) / 100, MathUtils.lerp(a[3], b[3], blend) / 100);
  const [metalness, roughness] = materials[Math.floor(hits / 10) % materials.length];
  edgeMaterial.metalness = metalness;
  edgeMaterial.roughness = roughness;
  edgeMaterial.color.copy(glow);
  edgeMaterial.emissive.copy(glow).multiplyScalar(0.1 + heat * 0.5);
  directionalLight.intensity = 1.2 + heat * 0.45;
  bloomPass.strength = 0.25 + heat * 0.27;
  composer.render();
  document.body.classList.add('card-rendering');
  paintWake(dt, reduce);
  work = performance.now() - start;
}

/** Keep the fading trail separate from the crisp 3D card and one-shot effects. */
function paintWake(dt, reduce) {
  if (!ink) return;
  if (reduce || dt === 0) {
    ink.clearRect(0, 0, trail.width, trail.height);
  } else {
    const fade = MathUtils.lerp(0.32, 0.07, Math.min(1, heat));
    ink.globalCompositeOperation = 'destination-out';
    ink.fillStyle = `rgba(0,0,0,${1 - (1 - fade) ** (dt * 60)})`;
    ink.fillRect(0, 0, trail.width, trail.height);

    const speed = Math.max(1, velocity.length());
    const trailingX = velocity.x / speed;
    const trailingY = velocity.y / speed;
    const behind = Math.hypot(
      (innerWidth / 2 - boundX) * trailingX * Math.abs(Math.cos(cardGroup.rotation.y)),
      (innerHeight / 2 - boundY) * trailingY,
    ) + 12;
    const x = trail.width / 2 + (previousX - trailingX * behind) * 0.5;
    const y = trail.height / 2 - (previousY - trailingY * behind) * 0.5;
    const radius = 14 + heat * 16;
    const pigment = '#' + glow.getHexString();
    const gradient = ink.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, pigment);
    gradient.addColorStop(1, pigment + '00');
    ink.globalCompositeOperation = 'source-over';
    ink.globalAlpha = Math.min(0.3, 0.045 + heat * 0.12);
    ink.fillStyle = gradient;
    ink.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ink.globalAlpha = 1;
  }
  previousX = position.x;
  previousY = position.y;
}

/** Feed impacts into the tuned heat model, material cycle and optional audio. */
function onBounce(now = performance.now(), hit = {}) {
  const wall = hit.hitX || hit.hitY;
  if (wall) {
    combo = now - lastHit <= 1300 ? combo + 1 : 0;
    lastHit = now;
    hits++;
    if (hit.corner) corners++;
    try { localStorage.setItem('tfp-card-heat', JSON.stringify({ hits, corners })); } catch {}
  }
  heat = hit.corner ? 2 : Math.min(2, heat + (wall ? 0.16 * (1 + Math.min(combo, 8) * 0.18) : 0.12));
  countLabel.textContent = 'Corners: ' + corners;
  audio.trigger(combo, hit.corner);
  if (reducedMotion.matches) return;
  if (wall) {
    squashX = hit.hitX ? 0.62 : 1.3;
    squashY = hit.hitY ? 0.62 : 1.3;
    spinSpeed += (Math.random() - 0.5) * (2 + heat * 3);
  }
  if (hit.corner) cornerAt = now;
  if (wall && wake.children.length < 12) {
    const mark = document.createElement('i');
    mark.style.left = (innerWidth / 2 + position.x + (hit.hitX ? Math.sign(position.x) * (innerWidth / 2 - boundX) : 0)) + 'px';
    mark.style.top = (innerHeight / 2 - position.y - (hit.hitY ? Math.sign(position.y) * (innerHeight / 2 - boundY) : 0)) + 'px';
    mark.style.color = '#' + glow.getHexString();
    if (hit.corner) mark.className = 'corner';
    mark.addEventListener('animationend', () => mark.remove(), { once: true });
    wake.append(mark);
  }
  spawnSparks(hit.corner ? 150 : SPARK_COUNT);
}

/* ---------- 12. SPARK EFFECTS ---------- */
function spawnSparks(count) {
  const positions = [];

  for (let i = 0; i < count; i++) {
    // Position sparks around card
    positions.push(
      cardGroup.position.x + (Math.random() - 0.5) * CARD_WIDTH,
      cardGroup.position.y + (Math.random() - 0.5) * CARD_HEIGHT,
      cardGroup.position.z + (Math.random() - 0.5) * 50
    );
  }

  sparksGeometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  sparksMaterial.opacity = 1;

  // Fade out sparks
  gsap.to(sparksMaterial, {
    duration: SPARK_LIFE / 1000,
    opacity: 0,
    ease: "power2.out"
  });
}

/* ---------- 13. PARALLAX CONTROLS ---------- */
let targetRotX = 0, targetRotY = 0;

// Mouse parallax
window.addEventListener('mousemove', (e) => {
  targetRotX = (e.clientY / window.innerHeight - 0.5) * 0.1;
  targetRotY = (e.clientX / window.innerWidth - 0.5) * 0.1;
});

// Touch parallax
window.addEventListener('touchmove', (e) => {
  if (e.touches.length === 1) {
    const touch = e.touches[0];
    targetRotX = (touch.clientY / window.innerHeight - 0.5) * 0.1;
    targetRotY = (touch.clientX / window.innerWidth - 0.5) * 0.1;
  }
}, { passive: true });

// Gyroscope (iOS/Safari)
if (window.DeviceOrientationEvent) {
  const handleOrientation = (e) => {
    targetRotX = (e.beta || 0) * 0.001;
    targetRotY = -(e.gamma || 0) * 0.001;
  };

  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    // iOS 13+ permission request
    document.addEventListener('touchstart', () => {
      DeviceOrientationEvent.requestPermission()
        .then(response => {
          if (response === 'granted') {
            window.addEventListener('deviceorientation', handleOrientation);
          }
        }).catch(() => {});
    }, { once: true });
  } else {
    window.addEventListener('deviceorientation', handleOrientation);
  }
}

function updateParallax() {
  camera.rotation.x += (targetRotX - camera.rotation.x) * 0.05;
  camera.rotation.y += (targetRotY - camera.rotation.y) * 0.05;
}

/* ---------- 14. INTERACTION CONTROLS ---------- */
// Tap/click to trigger bounce effect
document.querySelector('#dvdCanvas').addEventListener('pointerdown', event => {
  quality.interact();
  const dx = position.x - (event.clientX - innerWidth / 2);
  const dy = position.y - (innerHeight / 2 - event.clientY);
  const distance = Math.hypot(dx, dy);
  const onCard = Math.abs(dx) < innerWidth / 2 - boundX && Math.abs(dy) < innerHeight / 2 - boundY;
  if (distance > 0 && !reducedMotion.matches) {
    const impulse = onCard ? 260 : 380 / (1 + distance / 80);
    velocity.x += dx / distance * impulse;
    velocity.y += dy / distance * impulse;
  }
  if (onCard) heat = Math.min(2, heat + 0.18);
  onBounce();
});
const sound = document.querySelector('#card-sound');
sound.addEventListener('click', async () => {
  if (sound.getAttribute('aria-pressed') === 'true') {
    await audio.stop();
    sound.setAttribute('aria-pressed', 'false');
    return;
  }
  try {
    sound.setAttribute('aria-pressed', String(await audio.start()));
  } catch {
    sound.disabled = true;
  }
});
const looks = ['Clean', 'CRT', 'Halftone'];
let look = 0;
document.querySelector('#card-look').addEventListener('click', event => {
  look = (look + 1) % looks.length;
  wake.dataset.look = looks[look].toLowerCase();
  event.currentTarget.textContent = 'Look: ' + looks[look];
});

// Keyboard controls
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('button, a, input')) return;
  quality.interact();
  switch (e.key) {
    case ' ': // Spacebar
      e.preventDefault();
      onBounce();
      break;
    case 'r': // Reset
    case 'R':
      init();
      break;
    case 'ArrowUp':
      velocity.y = Math.abs(velocity.y);
      break;
    case 'ArrowDown':
      velocity.y = -Math.abs(velocity.y);
      break;
    case 'ArrowLeft':
      velocity.x = -Math.abs(velocity.x);
      break;
    case 'ArrowRight':
      velocity.x = Math.abs(velocity.x);
      break;
  }
});

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  cancelAnimationFrame(animation);
  last = lastRender = 0;
  quality.reset();
  if (!document.hidden && !contextLost) animation = requestAnimationFrame(animate);
});
renderer.domElement.addEventListener('webglcontextlost', () => {
  contextLost = true;
  cancelAnimationFrame(animation);
  document.body.classList.add('fallback');
  controls.hidden = true;
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  document.body.classList.remove('fallback');
  controls.hidden = false;
  last = lastRender = 0;
  if (!document.hidden) animation = requestAnimationFrame(animate);
});
if (new URLSearchParams(location.search).get('from') === 'space' && !reducedMotion.matches) {
  const entry = document.createElement('i');
  entry.className = 'space-entry';
  entry.addEventListener('animationend', () => entry.remove(), { once: true });
  wake.append(entry);
}
init();
countLabel.textContent = 'Corners: ' + corners;
controls.hidden = false;
if (!document.hidden) animation = requestAnimationFrame(animate);
