// ═══════════════════════════════════════════════════════════════
//  Finger Ninja – script.js
//  Slice fruits with your index finger using MediaPipe hand tracking
// ═══════════════════════════════════════════════════════════════

// ── DOM references ───────────────────────────────────────────
const webcamEl         = document.getElementById('webcam');
const landmarkCanvas   = document.getElementById('landmark-canvas');
const landmarkCtx      = landmarkCanvas.getContext('2d');
const gameCanvas       = document.getElementById('game-canvas');
const gameCtx          = gameCanvas.getContext('2d');

const scoreDisplay     = document.getElementById('score-display');
const livesDisplay     = document.getElementById('lives-display');
const highscoreDisplay = document.getElementById('highscore-display');
const powerIndicator   = document.getElementById('power-indicator');
const powerTimer       = document.getElementById('power-timer');
const trackingBadge    = document.getElementById('tracking-badge');

const startScreen      = document.getElementById('start-screen');
const gameoverScreen   = document.getElementById('gameover-screen');
const finalScoreEl     = document.getElementById('final-score');
const finalHighscoreEl = document.getElementById('final-highscore');
const finalComboEl     = document.getElementById('final-combo');
const newRecordBadge   = document.getElementById('new-record-badge');
const startBtn         = document.getElementById('start-btn');
const restartBtn       = document.getElementById('restart-btn');

// ── Canvas resolution ─────────────────────────────────────────
const GAME_W = 800;
const GAME_H = 600;
gameCanvas.width  = GAME_W;
gameCanvas.height = GAME_H;

// ── Persistent high score ─────────────────────────────────────
let highScore = parseInt(localStorage.getItem('fingerNinjaHighScore') || '0');
highscoreDisplay.textContent = highScore;

// ── Game state ────────────────────────────────────────────────
let gameRunning   = false;
let score         = 0;
let lives         = 3;
let combo         = 0;
let maxCombo      = 0;
let fruits        = [];  // active fruits in the air
let pieces        = [];  // sliced half-fruit chunks
let spawnTimer    = 0;
let spawnInterval = 80;
let frameCount    = 0;
let animId        = null;

// ── Slash trail ───────────────────────────────────────────────
// Stores smoothed finger positions; used both for visuals and slice detection
const trail     = [];
const TRAIL_MAX = 24;

// Minimum pixels-per-frame movement to register a slice
const MIN_SLICE_SPEED = 8;

// ── Power mode ────────────────────────────────────────────────
let powerActive      = false;
let powerEndTime     = 0;
let pinchCooldown    = 0;
const POWER_DURATION = 3000; // ms
const POWER_BONUS    = 22;   // extra hit-radius during power mode

// ── Pinch detection ───────────────────────────────────────────
const PINCH_THRESHOLD = 0.08;

// ── Player (smoothed index-finger position) ───────────────────
const player = { x: GAME_W / 2, y: GAME_H / 2, targetX: GAME_W / 2, targetY: GAME_H / 2 };
const SMOOTH = 0.42; // lerp factor — higher = snappier (important for slicing feel)

// ── Hand tracking raw values ──────────────────────────────────
let handDetected = false;
let rawFingerX   = 0.5;
let rawFingerY   = 0.5;

// ── Fruit configs ─────────────────────────────────────────────
const FRUIT_TYPES = [
  { emoji: '🍉', color: '#ef4444' },
  { emoji: '🍊', color: '#f97316' },
  { emoji: '🍎', color: '#dc2626' },
  { emoji: '🍋', color: '#fbbf24' },
  { emoji: '🍇', color: '#7c3aed' },
  { emoji: '🍓', color: '#f43f5e' },
  { emoji: '🍑', color: '#fb923c' },
  { emoji: '🥭', color: '#f59e0b' },
];

const FRUIT_RADIUS = 30;
const BOMB_RADIUS  = 26;
const GRAVITY      = 0.13;

// ── Effect arrays ─────────────────────────────────────────────
const particles    = [];
const floatingTexts = [];

// ── Starfield (background) ────────────────────────────────────
const STARS = [];
for (let i = 0; i < 130; i++) {
  STARS.push({
    x: Math.random() * GAME_W,
    y: Math.random() * GAME_H,
    r: Math.random() * 1.4 + 0.3,
    phase: Math.random() * Math.PI * 2,
    speed: 0.008 + Math.random() * 0.018,
  });
}

// ═══════════════════════════════════════════════════════════════
//  Web Audio — synthesised sound effects (no files needed)
// ═══════════════════════════════════════════════════════════════
let audioCtx = null;

function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playTone({ type = 'sine', freq = 440, freqEnd, duration = 0.15, volume = 0.22, delay = 0 }) {
  try {
    const ctx  = getAudio();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type;
    const t = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(freq, t);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  } catch (_) { /* audio blocked silently */ }
}

function playNoise({ duration = 0.12, volume = 0.35 }) {
  try {
    const ctx  = getAudio();
    const rate = ctx.sampleRate;
    const buf  = ctx.createBuffer(1, rate * duration, rate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    src.connect(gain);
    gain.connect(ctx.destination);
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.start(t);
  } catch (_) {}
}

const SFX = {
  slice()  { playTone({ type: 'triangle', freq: 520, freqEnd: 800, duration: 0.1,  volume: 0.2 }); },
  multiSlice(n) {
    // pitch rises with each extra fruit in the same swipe
    const f = 440 + n * 80;
    playTone({ freq: f, freqEnd: f * 1.6, duration: 0.12, volume: 0.22 });
  },
  bomb()   {
    playNoise({ duration: 0.18, volume: 0.4 });
    playTone({ type: 'sawtooth', freq: 160, freqEnd: 60, duration: 0.22, volume: 0.28 });
  },
  miss()   { playTone({ type: 'sawtooth', freq: 200, freqEnd: 80, duration: 0.2, volume: 0.18 }); },
  power()  {
    [220, 330, 495, 660].forEach((f, i) =>
      playTone({ type: 'triangle', freq: f, freqEnd: f * 1.25, duration: 0.14, volume: 0.15, delay: i * 0.06 })
    );
  },
  combo(level) {
    const base = 350 + level * 45;
    playTone({ freq: base, freqEnd: base * 1.5, duration: 0.1, volume: 0.18 });
  },
  gameOver() {
    [440, 330, 220, 165].forEach((f, i) =>
      playTone({ type: 'triangle', freq: f, duration: 0.28, volume: 0.2, delay: i * 0.18 })
    );
  },
};

// ═══════════════════════════════════════════════════════════════
//  MediaPipe Hands
// ═══════════════════════════════════════════════════════════════
const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});

hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence:  0.6,
});

hands.onResults(onHandResults);

const camera = new Camera(webcamEl, {
  onFrame: async () => { await hands.send({ image: webcamEl }); },
  width: 640,
  height: 480,
});
camera.start().catch((err) => console.warn('Camera error:', err));

// ── Process hand landmarks each frame ────────────────────────
function onHandResults(results) {
  // Resize overlay canvas to match its display size
  const rect = landmarkCanvas.getBoundingClientRect();
  const lw   = Math.round(rect.width)  || 268;
  const lh   = Math.round(rect.height) || 201;
  if (landmarkCanvas.width !== lw || landmarkCanvas.height !== lh) {
    landmarkCanvas.width  = lw;
    landmarkCanvas.height = lh;
  }
  landmarkCtx.clearRect(0, 0, lw, lh);

  if (!results.multiHandLandmarks?.length) {
    handDetected = false;
    updateTrackingBadge(false);
    return;
  }

  handDetected = true;
  updateTrackingBadge(true);

  const lm = results.multiHandLandmarks[0];

  // Draw full skeleton
  drawConnectors(landmarkCtx, lm, HAND_CONNECTIONS, {
    color: 'rgba(124,58,237,0.55)', lineWidth: 2,
  });
  drawLandmarks(landmarkCtx, lm, {
    color: 'rgba(255,255,255,0.45)', fillColor: 'rgba(124,58,237,0.35)',
    lineWidth: 1, radius: 3,
  });

  // Highlight index fingertip (landmark 8)
  const tip = lm[8];
  const cx  = tip.x * lw;
  const cy  = tip.y * lh;

  // Outer glow ring
  landmarkCtx.beginPath();
  landmarkCtx.arc(cx, cy, 11, 0, Math.PI * 2);
  landmarkCtx.fillStyle   = 'rgba(124,58,237,0.28)';
  landmarkCtx.shadowColor = '#7c3aed';
  landmarkCtx.shadowBlur  = 22;
  landmarkCtx.fill();
  // Core dot
  landmarkCtx.beginPath();
  landmarkCtx.arc(cx, cy, 5, 0, Math.PI * 2);
  landmarkCtx.fillStyle = '#a78bfa';
  landmarkCtx.fill();
  landmarkCtx.shadowBlur = 0;

  // Store mirrored X so finger feels natural
  rawFingerX = 1 - tip.x;
  rawFingerY = tip.y;

  // Pinch: distance between thumb(4) and index tip(8)
  const thumb = lm[4];
  if (Math.hypot(tip.x - thumb.x, tip.y - thumb.y) < PINCH_THRESHOLD
      && pinchCooldown <= 0 && !powerActive) {
    activatePowerMode();
    pinchCooldown = 90;
  }
  if (pinchCooldown > 0) pinchCooldown--;
}

// ═══════════════════════════════════════════════════════════════
//  Power mode
// ═══════════════════════════════════════════════════════════════
function activatePowerMode() {
  powerActive  = true;
  powerEndTime = performance.now() + POWER_DURATION;
  powerIndicator.classList.remove('hidden');
  SFX.power();
}

function updatePowerMode() {
  if (!powerActive) return;
  const remaining = powerEndTime - performance.now();
  if (remaining <= 0) {
    powerActive = false;
    powerIndicator.classList.add('hidden');
  } else {
    powerTimer.textContent = Math.ceil(remaining / 1000);
  }
}

// ═══════════════════════════════════════════════════════════════
//  Geometry — line segment vs circle
//  Returns true if the segment (x1,y1)→(x2,y2) passes through
//  the circle at (cx,cy) with radius r.
// ═══════════════════════════════════════════════════════════════
function lineHitsCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.001) return Math.hypot(x1 - cx, y1 - cy) <= r;
  // Project centre onto the segment, clamp to [0,1]
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const nearX = x1 + t * dx;
  const nearY = y1 + t * dy;
  return Math.hypot(nearX - cx, nearY - cy) <= r;
}

// ═══════════════════════════════════════════════════════════════
//  Slice detection — called once per frame with the two most
//  recent trail points.
// ═══════════════════════════════════════════════════════════════
function checkSlice() {
  if (trail.length < 2) return;
  const p1    = trail[trail.length - 2];
  const p2    = trail[trail.length - 1];
  const speed = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (speed < MIN_SLICE_SPEED) return; // finger barely moved — not a slice

  const extraR = powerActive ? POWER_BONUS : 0;
  let slicesThisSwipe = 0;

  for (let i = fruits.length - 1; i >= 0; i--) {
    const f = fruits[i];
    if (f.sliced) continue;
    if (lineHitsCircle(p1.x, p1.y, p2.x, p2.y, f.x, f.y, f.radius + extraR)) {
      sliceFruit(i, p1, p2);
      slicesThisSwipe++;
    }
  }

  if (slicesThisSwipe > 1) {
    // Multi-slice bonus sound
    SFX.multiSlice(slicesThisSwipe);
  }
}

// ═══════════════════════════════════════════════════════════════
//  Slice a fruit — create two tumbling halves
// ═══════════════════════════════════════════════════════════════
function sliceFruit(idx, p1, p2) {
  const f = fruits[idx];
  f.sliced = true;

  // Velocity perpendicular to the slice direction
  const sliceAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
  const perpAngle  = sliceAngle + Math.PI / 2;
  const halfSpeed  = 2.8;

  for (let h = 0; h < 2; h++) {
    const side = h === 0 ? 1 : -1;
    pieces.push({
      x:        f.x,
      y:        f.y,
      vx:       f.vx * 0.4 + Math.cos(perpAngle) * halfSpeed * side,
      vy:       f.vy * 0.3 + Math.sin(perpAngle) * halfSpeed * side - 1.5,
      gravity:  GRAVITY,
      rotation: f.rotation,
      rotSpeed: (0.05 + Math.random() * 0.07) * side,
      config:   f.config,
      isBomb:   f.isBomb,
      half:     h,   // 0 = left clip, 1 = right clip
      life:     1,
      radius:   f.radius,
    });
  }

  // Juice burst
  spawnBurst(f.x, f.y, f.isBomb ? '#ef4444' : f.config.color);

  // ── Score / lives update ──────────────────────────────────
  if (f.isBomb) {
    lives--;
    combo = 0;
    SFX.bomb();
    spawnFloatingText(f.x, f.y - 35, '-LIFE!', '#ef4444');
  } else {
    combo++;
    if (combo > maxCombo) maxCombo = combo;
    const mult   = getMultiplier();
    const gained = mult;
    score += gained;
    if (score > highScore) highScore = score;

    if (combo % 3 === 0) SFX.combo(Math.floor(combo / 3));
    else SFX.slice();

    const label = mult > 1 ? `+${gained} ×${mult}` : `+${gained}`;
    spawnFloatingText(f.x, f.y - 35, label, '#a78bfa');
  }

  updateHUD();
  fruits.splice(idx, 1);
}

// ── Combo multiplier — every 3 consecutive slices adds ×1 ────
function getMultiplier() {
  return Math.min(Math.floor(combo / 3) + 1, 5);
}

// ═══════════════════════════════════════════════════════════════
//  Fruit factory — random arcing or dropping trajectories
// ═══════════════════════════════════════════════════════════════
function createFruit(isBomb = false) {
  const config = isBomb ? null : FRUIT_TYPES[Math.floor(Math.random() * FRUIT_TYPES.length)];
  const radius = isBomb ? BOMB_RADIUS : FRUIT_RADIUS;

  // Speed scales gently with score
  const scale = 1 + Math.min(score * 0.014, 0.9);

  // 65 % side throw, 35 % top drop
  const spawnSide = Math.random() < 0.35 ? 'top'
                  : Math.random() < 0.5  ? 'left' : 'right';

  let x, y, vx, vy;

  if (spawnSide === 'left') {
    x  = -radius;
    y  = GAME_H * (0.58 + Math.random() * 0.28);
    vx = (4.5 + Math.random() * 5) * scale;
    vy = -(8 + Math.random() * 4) * Math.sqrt(scale); // arc height stays playable
  } else if (spawnSide === 'right') {
    x  = GAME_W + radius;
    y  = GAME_H * (0.58 + Math.random() * 0.28);
    vx = -(4.5 + Math.random() * 5) * scale;
    vy = -(8 + Math.random() * 4) * Math.sqrt(scale);
  } else {
    // Drop straight down from random X
    x  = radius + Math.random() * (GAME_W - radius * 2);
    y  = -radius;
    vx = (Math.random() - 0.5) * 3;
    vy = 2 + Math.random() * 2;
  }

  return {
    x, y, vx, vy,
    gravity:        GRAVITY,
    radius,
    rotation:       Math.random() * Math.PI * 2,
    rotSpeed:       (Math.random() - 0.5) * 0.08,
    config,
    isBomb,
    sliced:         false,
    hasBeenOnScreen: false,
  };
}

// ═══════════════════════════════════════════════════════════════
//  Effect helpers
// ═══════════════════════════════════════════════════════════════
function spawnBurst(x, y, color) {
  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI * 2 * i) / 16 + Math.random() * 0.3;
    const spd   = 2.5 + Math.random() * 4;
    particles.push({
      x, y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life: 1, color,
      radius: 2.5 + Math.random() * 3.5,
    });
  }
}

function spawnFloatingText(x, y, text, color) {
  floatingTexts.push({ x, y, text, color, life: 1, vy: -1.8 });
}

// ═══════════════════════════════════════════════════════════════
//  Drawing
// ═══════════════════════════════════════════════════════════════

// Starfield + solid background
function drawBackground() {
  gameCtx.fillStyle = '#06080f';
  gameCtx.fillRect(0, 0, GAME_W, GAME_H);
  const now = performance.now() / 1000;
  for (const s of STARS) {
    const alpha = 0.12 + Math.sin(now * s.speed * 60 + s.phase) * 0.22;
    gameCtx.beginPath();
    gameCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    gameCtx.fillStyle = `rgba(255,255,255,${Math.max(0, alpha)})`;
    gameCtx.fill();
  }
}

// Draw a whole fruit (spinning in the air)
function drawFruit(f) {
  gameCtx.save();
  gameCtx.translate(f.x, f.y);
  gameCtx.rotate(f.rotation);

  const r = f.radius;

  if (f.isBomb) {
    // Dark body with red glow
    gameCtx.beginPath();
    gameCtx.arc(0, 0, r, 0, Math.PI * 2);
    gameCtx.fillStyle   = '#0f0f1a';
    gameCtx.shadowColor = '#ef4444';
    gameCtx.shadowBlur  = 20;
    gameCtx.fill();
    gameCtx.shadowBlur  = 0;
    // Red ring
    gameCtx.strokeStyle = '#ef4444';
    gameCtx.lineWidth   = 2.5;
    gameCtx.stroke();
    // 💣 emoji
    gameCtx.font         = `${r * 1.35}px sans-serif`;
    gameCtx.textAlign    = 'center';
    gameCtx.textBaseline = 'middle';
    gameCtx.fillText('💣', 0, 2);
  } else {
    const color = f.config.color;
    // Halo
    const halo = gameCtx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.7);
    halo.addColorStop(0, color + '44');
    halo.addColorStop(1, 'transparent');
    gameCtx.beginPath();
    gameCtx.arc(0, 0, r * 1.7, 0, Math.PI * 2);
    gameCtx.fillStyle = halo;
    gameCtx.fill();
    // Body
    gameCtx.beginPath();
    gameCtx.arc(0, 0, r, 0, Math.PI * 2);
    gameCtx.fillStyle   = color;
    gameCtx.shadowColor = color;
    gameCtx.shadowBlur  = 16;
    gameCtx.fill();
    gameCtx.shadowBlur  = 0;
    // Highlight
    gameCtx.beginPath();
    gameCtx.arc(-r * 0.28, -r * 0.28, r * 0.28, 0, Math.PI * 2);
    gameCtx.fillStyle = 'rgba(255,255,255,0.28)';
    gameCtx.fill();
    // Fruit emoji on top
    gameCtx.font         = `${r * 1.35}px sans-serif`;
    gameCtx.textAlign    = 'center';
    gameCtx.textBaseline = 'middle';
    gameCtx.fillText(f.config.emoji, 0, 2);
  }

  gameCtx.restore();
}

// Draw one sliced half — clips the fruit circle to left or right side
function drawHalf(p) {
  gameCtx.save();
  gameCtx.globalAlpha = p.life;
  gameCtx.translate(p.x, p.y);
  gameCtx.rotate(p.rotation);

  const r = p.radius + 2;

  // Clip to one half
  gameCtx.beginPath();
  if (p.half === 0) {
    gameCtx.rect(-r, -r, r, r * 2);       // left half
  } else {
    gameCtx.rect(0, -r, r, r * 2);        // right half
  }
  gameCtx.clip();

  // Body
  const color = p.isBomb ? '#0f0f1a' : p.config.color;
  gameCtx.beginPath();
  gameCtx.arc(0, 0, p.radius, 0, Math.PI * 2);
  gameCtx.fillStyle   = color;
  gameCtx.shadowColor = p.isBomb ? '#ef4444' : color;
  gameCtx.shadowBlur  = 12;
  gameCtx.fill();
  gameCtx.shadowBlur  = 0;

  // Emoji (only half shows — looks great)
  if (!p.isBomb) {
    gameCtx.font         = `${p.radius * 1.35}px sans-serif`;
    gameCtx.textAlign    = 'center';
    gameCtx.textBaseline = 'middle';
    gameCtx.fillText(p.config.emoji, 0, 2);
  }

  // White cut-face line at the split edge
  gameCtx.beginPath();
  gameCtx.moveTo(0, -p.radius);
  gameCtx.lineTo(0,  p.radius);
  gameCtx.strokeStyle = 'rgba(255,255,255,0.65)';
  gameCtx.lineWidth   = 1.5;
  gameCtx.stroke();

  gameCtx.restore();
}

// Slash trail — tapers from thin (oldest) to thick (newest)
function drawTrail() {
  if (trail.length < 2 || !handDetected) return;

  for (let i = 1; i < trail.length; i++) {
    const t    = i / trail.length;         // 0 = oldest, 1 = newest
    const prev = trail[i - 1];
    const curr = trail[i];

    gameCtx.beginPath();
    gameCtx.moveTo(prev.x, prev.y);
    gameCtx.lineTo(curr.x, curr.y);

    const alpha = t * 0.88;
    const width = 1 + t * 16;

    if (powerActive) {
      gameCtx.strokeStyle = `rgba(251,191,36,${alpha})`;
      gameCtx.shadowColor = '#fbbf24';
    } else {
      gameCtx.strokeStyle = `rgba(160,215,255,${alpha})`;
      gameCtx.shadowColor = '#7dd3fc';
    }
    gameCtx.shadowBlur = 20;
    gameCtx.lineWidth  = width;
    gameCtx.lineCap    = 'round';
    gameCtx.stroke();
  }
  gameCtx.shadowBlur = 0;

  // Small glowing dot at fingertip
  gameCtx.beginPath();
  gameCtx.arc(player.x, player.y, 5, 0, Math.PI * 2);
  gameCtx.fillStyle   = powerActive ? '#fbbf24' : '#ffffff';
  gameCtx.shadowColor = powerActive ? '#f59e0b' : '#bae6fd';
  gameCtx.shadowBlur  = 16;
  gameCtx.fill();
  gameCtx.shadowBlur  = 0;
}

// Combo badge drawn on canvas (top-right)
function drawComboOnCanvas() {
  if (combo < 2) return;
  const mult  = getMultiplier();
  const text  = mult > 1 ? `🔥 ${combo} COMBO  ×${mult}` : `🔥 ${combo} COMBO`;
  const pulse = 0.85 + Math.sin(frameCount * 0.14) * 0.15;

  gameCtx.save();
  gameCtx.globalAlpha  = pulse;
  gameCtx.font         = 'bold 19px Segoe UI, sans-serif';
  gameCtx.textAlign    = 'right';
  gameCtx.textBaseline = 'top';
  gameCtx.fillStyle    = '#f9a8d4';
  gameCtx.shadowColor  = '#f472b6';
  gameCtx.shadowBlur   = 14;
  gameCtx.fillText(text, GAME_W - 14, 14);
  gameCtx.restore();
}

// Juice/particle burst
function updateAndDrawParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x    += p.vx;
    p.y    += p.vy;
    p.vy   += 0.08; // slight drop
    p.life -= 0.038;
    p.vx   *= 0.91;
    p.vy   *= 0.91;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    gameCtx.beginPath();
    gameCtx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
    gameCtx.fillStyle   = p.color;
    gameCtx.globalAlpha = p.life;
    gameCtx.fill();
    gameCtx.globalAlpha = 1;
  }
}

// Score popups floating upward
function updateAndDrawFloatingTexts() {
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const t = floatingTexts[i];
    t.y    += t.vy;
    t.life -= 0.026;
    if (t.life <= 0) { floatingTexts.splice(i, 1); continue; }
    const size = 18 + (1 - t.life) * 9;
    gameCtx.save();
    gameCtx.globalAlpha  = t.life;
    gameCtx.font         = `bold ${size}px Segoe UI, sans-serif`;
    gameCtx.textAlign    = 'center';
    gameCtx.textBaseline = 'middle';
    gameCtx.fillStyle    = t.color;
    gameCtx.shadowColor  = t.color;
    gameCtx.shadowBlur   = 10;
    gameCtx.fillText(t.text, t.x, t.y);
    gameCtx.restore();
  }
}

// ── HUD ───────────────────────────────────────────────────────
function updateHUD() {
  scoreDisplay.textContent     = score;
  highscoreDisplay.textContent = highScore;
  livesDisplay.textContent     = '❤️ '.repeat(Math.max(0, lives)).trim() || '💀';
}

function updateTrackingBadge(detected) {
  trackingBadge.textContent = detected ? 'Hand Detected' : 'No Hand Detected';
  trackingBadge.className   = `tracking-badge ${detected ? 'hand-detected' : 'no-hand'}`;
}

// ═══════════════════════════════════════════════════════════════
//  Main game loop
// ═══════════════════════════════════════════════════════════════
function gameLoop() {
  if (!gameRunning) return;
  frameCount++;

  // ── 1. Update player position (smooth lerp) ───────────────
  if (handDetected) {
    player.targetX = rawFingerX * GAME_W;
    player.targetY = rawFingerY * GAME_H;
  }
  player.x += (player.targetX - player.x) * SMOOTH;
  player.y += (player.targetY - player.y) * SMOOTH;
  player.x  = Math.max(0, Math.min(GAME_W, player.x));
  player.y  = Math.max(0, Math.min(GAME_H, player.y));

  // ── 2. Record trail point & check for slice ───────────────
  trail.push({ x: player.x, y: player.y });
  if (trail.length > TRAIL_MAX) trail.shift();
  checkSlice();

  // ── 3. Power mode countdown ───────────────────────────────
  updatePowerMode();

  // ── 4. Spawn fruits ───────────────────────────────────────
  spawnInterval = Math.max(28, 80 - Math.floor(score * 1.3));
  if (++spawnTimer >= spawnInterval) {
    // Bomb chance ramps from 6 % to 20 % as score grows
    const bombChance = Math.min(0.20, 0.06 + score * 0.006);
    const isBomb     = Math.random() < bombChance && score >= 3;
    fruits.push(createFruit(isBomb));
    // Occasional double spawn (non-bomb only)
    if (!isBomb && Math.random() < 0.22) fruits.push(createFruit(false));
    spawnTimer = 0;
  }

  // ── 5. Update fruits ──────────────────────────────────────
  for (let i = fruits.length - 1; i >= 0; i--) {
    const f = fruits[i];
    if (f.sliced) { fruits.splice(i, 1); continue; }

    f.x += f.vx;
    f.y += f.vy;
    f.vy += f.gravity;
    f.rotation += f.rotSpeed;

    if (!f.hasBeenOnScreen && f.x > 0 && f.x < GAME_W) f.hasBeenOnScreen = true;

    // Remove if completely off-screen
    const farOut = f.y > GAME_H + 80 || f.x < -GAME_W * 0.6 || f.x > GAME_W * 1.6;
    if (farOut) {
      // Only penalise if the fruit was visible and fell out the bottom
      if (!f.isBomb && f.hasBeenOnScreen && f.y > GAME_H) {
        lives--;
        combo = 0;
        SFX.miss();
        updateHUD();
        if (lives <= 0) { fruits.splice(i, 1); endGame(); return; }
      }
      fruits.splice(i, 1);
    }
  }

  // ── 6. Update sliced halves ───────────────────────────────
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i];
    p.x       += p.vx;
    p.y       += p.vy;
    p.vy      += p.gravity;
    p.rotation += p.rotSpeed;
    p.life    -= 0.02;
    if (p.life <= 0 || p.y > GAME_H + 120) pieces.splice(i, 1);
  }

  // ── 7. Draw ───────────────────────────────────────────────
  drawBackground();
  for (const f of fruits)  drawFruit(f);
  for (const p of pieces)  drawHalf(p);
  updateAndDrawParticles();
  updateAndDrawFloatingTexts();
  drawTrail();          // trail on top of everything
  drawComboOnCanvas();

  animId = requestAnimationFrame(gameLoop);
}

// ═══════════════════════════════════════════════════════════════
//  Game lifecycle
// ═══════════════════════════════════════════════════════════════
function startGame() {
  getAudio(); // unlock AudioContext on first user gesture

  score      = 0;
  lives      = 3;
  combo      = 0;
  maxCombo   = 0;
  fruits     = [];
  pieces     = [];
  particles.length     = 0;
  floatingTexts.length = 0;
  trail.length         = 0;
  spawnTimer    = 0;
  frameCount    = 0;
  powerActive   = false;
  pinchCooldown = 0;
  player.x = player.targetX = GAME_W / 2;
  player.y = player.targetY = GAME_H / 2;

  powerIndicator.classList.add('hidden');
  updateHUD();

  startScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');

  gameRunning = true;
  if (animId) cancelAnimationFrame(animId);
  animId = requestAnimationFrame(gameLoop);
}

function endGame() {
  gameRunning = false;
  if (animId) { cancelAnimationFrame(animId); animId = null; }
  powerIndicator.classList.add('hidden');

  const isNewRecord = score > 0 && score >= highScore;
  if (isNewRecord) localStorage.setItem('fingerNinjaHighScore', highScore);

  SFX.gameOver();

  finalScoreEl.textContent     = score;
  finalHighscoreEl.textContent = highScore;
  finalComboEl.textContent     = `${maxCombo}x`;
  newRecordBadge.classList.toggle('hidden', !isNewRecord);
  gameoverScreen.classList.remove('hidden');
}

// ── Button listeners ──────────────────────────────────────────
startBtn.addEventListener('click',   startGame);
restartBtn.addEventListener('click', startGame);

// ── Idle animation — floating fruits drift on the start screen
(function idleLoop() {
  if (gameRunning) return;
  drawBackground();

  const now    = performance.now() / 1000;
  const emojis = ['🍉', '🍊', '🍎', '🍋', '🍇', '🍓', '🍑', '🥭'];
  for (let i = 0; i < emojis.length; i++) {
    const x = GAME_W * (0.08 + i * 0.12) + Math.sin(now * 0.7 + i) * 18;
    const y = GAME_H * 0.45 + Math.sin(now * 0.9 + i * 1.3) * 38;
    gameCtx.save();
    gameCtx.globalAlpha = 0.35 + Math.sin(now + i) * 0.1;
    gameCtx.font        = '44px sans-serif';
    gameCtx.textAlign   = 'center';
    gameCtx.textBaseline = 'middle';
    gameCtx.fillText(emojis[i], x, y);
    gameCtx.restore();
  }

  requestAnimationFrame(idleLoop);
})();
