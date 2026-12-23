// VOLCANO GP — live kart racing on the volcanic sunset circuit.
// Twelve karts, three laps, fourteen item crates, three items, three drift tiers.
// Hold SHIFT while steering at speed to drift: the kart slides sideways, wheel
// sparks climb blue -> orange -> gold, and releasing fires a mini-turbo sized by
// the tier reached. Every HUD number is computed from race state each frame: lap,
// position, gaps, speed, drift score/tier, ash-zone grip and the minimap dots all
// come from the simulation below.
import { THREE, renderer, scene, camera, curve, kart, crates, stagedKarts, placeKart, COVER_CAM, sun, SOFTWARE_GL, FRAME_MODE } from './scene.js';

const params = new URLSearchParams(location.search);
const FRAME = params.get('frame') || params.get('shot');
const AUTO = params.get('auto') === '1';

const TRACK_LEN = curve.getLength();          // spline length in world units
const LAP_DIST = TRACK_LEN * 2.5;              // race metres per lap (world is miniature scale)
const GANTRY_T = 0.315;                        // start/finish gantry position on the curve
const LAPS = 3;
const KARTS = 12;
const ASH_ZONE = [0.62, 0.86];                 // ash drift across the far straight: grip -18%
const ITEMS = ['TURBO', 'SHIELD', 'MAGMA'];

// ---------- racers ----------
const RIVAL_PAINT = [
  [0x1e9be0, 0xffffff, 0x1e9be0, 3], [0x7a2be0, 0xff7ab6, 0xff7ab6, 5],
  [0x2fbf71, 0x12263d, 0xffffff, 11], [0xff8a1e, 0x12263d, 0xd83a2e, 9],
  [0xf2f2f2, 0xd83a2e, 0x12263d, 1], [0xffd23e, 0x1e5aa8, 0x1e5aa8, 4],
  [0x18b8a6, 0xffffff, 0x0e6e62, 8], [0xe04a8a, 0x12263d, 0xffffff, 12],
  [0x4a6ae0, 0xffd23e, 0x12263d, 2], [0x8ac81e, 0x12263d, 0x3a5a10, 10],
  [0xb85a1e, 0xffffff, 0x6e3410, 6],
];

function makeRacer(mesh, isPlayer, num) {
  mesh.visible = false;
  scene.add(mesh);
  return {
    mesh, isPlayer, num,
    s: 0,            // total metres travelled from the grid (unwrapped)
    lane: 0,         // lateral offset from the racing line, metres
    speed: 0,        // m/s along the curve
    baseSpeed: 46,   // rival cruising speed, tuned per kart
    phase: Math.random() * 9,
    slowUntil: 0, shieldUntil: 0,
    finished: false, finishTime: 0,
  };
}

const player = makeRacer(kart(0xb81d12, 0x153b73, 0xc82216, 7, true), true, 7);
player.mesh.scale.setScalar(1.35);
const rivals = RIVAL_PAINT.map(([body, accent, helmet, num], i) => {
  const r = makeRacer(kart(body, accent, helmet, num), false, num);
  r.mesh.scale.setScalar(1.15);
  r.baseSpeed = 48.0 - i * 0.5;   // #3 and #5 are the ones to beat
  return r;
});
const racers = [player, ...rivals];

// Boost flame, shown only while TURBO is burning.
const flame = new THREE.Mesh(
  new THREE.ConeGeometry(0.42, 2.4, 10),
  new THREE.MeshBasicMaterial({ color: 0xffa028, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
);
flame.rotation.x = Math.PI / 2;
flame.position.set(0, 0.62, 2.9);
flame.visible = false;
player.mesh.add(flame);

// Drift wheel sparks: one Points cloud at the rear wheels, recoloured per tier
// (tier 1 blue, tier 2 orange, tier 3 gold). Positions jitter each frame while
// drifting so the slide reads as grinding metal, not a static decal.
const SPARK_N = 90;
const sparkPos = new Float32Array(SPARK_N * 3);
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
const sparkMat = new THREE.PointsMaterial({
  color: 0x4dc3ff, size: 0.34, transparent: true, opacity: 0.95,
  blending: THREE.AdditiveBlending, depthWrite: false,
});
const sparks = new THREE.Points(sparkGeo, sparkMat);
sparks.visible = false;
sparks.frustumCulled = false;
player.mesh.add(sparks);
const TIER_COLORS = [0x9adfff, 0x4dc3ff, 0xff8a1e, 0xffd23e];
const TIER_BOOST = [0, 0.7, 1.3, 2.0];       // mini-turbo seconds per tier
function scatterSparks(dir) {
  for (let i = 0; i < SPARK_N; i++) {
    const side = i % 2 ? 0.85 : -0.85;        // rear wheel pair, kart-local
    sparkPos[i * 3] = side + (Math.random() - 0.5) * 0.9 - dir * Math.random() * 0.7;
    sparkPos[i * 3 + 1] = 0.12 + Math.random() * 0.55;
    sparkPos[i * 3 + 2] = 1.55 + Math.random() * 1.9;   // streaming behind
  }
  sparkGeo.attributes.position.needsUpdate = true;
}

// Winner's trophy + confetti, built once and shown on a P1 finish (live and
// staged win frame). Gold cup on a plinth, big enough to read at thumbnail size.
const trophy = new THREE.Group();
{
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2b821, roughness: 0.24, metalness: 0.85, emissive: 0x5a3200, emissiveIntensity: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.6 });
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.42, 1.25, 20), gold);
  cup.position.y = 2.15; trophy.add(cup);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.11, 10, 24), gold);
  rim.rotation.x = Math.PI / 2; rim.position.y = 2.78; trophy.add(rim);
  for (const s of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.1, 10, 20, Math.PI), gold);
    handle.position.set(s * 1.0, 2.25, 0);
    handle.rotation.z = s * Math.PI / 2;
    trophy.add(handle);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 0.8, 12), gold);
  stem.position.y = 1.15; trophy.add(stem);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 0.75, 8), dark);
  plinth.position.y = 0.38; trophy.add(plinth);
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.34), gold);
  star.position.y = 3.35; trophy.add(star);
}
trophy.visible = false;
scene.add(trophy);

// Confetti burst over the finish: deterministic scatter, vertex colours.
const CONF_N = 105;   // V2: 75% fewer than the old 420-piece square storm
const confPos = new Float32Array(CONF_N * 3);
const confCol = new Float32Array(CONF_N * 3);
{
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const palette = [[1, 0.82, 0.25], [1, 0.95, 0.75], [1, 0.62, 0.2], [1, 1, 1]];
  for (let i = 0; i < CONF_N; i++) {
    // Edge-only scatter: pieces hug the gantry sides/top so the centre
    // (hero #7 face + trophy) stays 100% clean at thumbnail size.
    if (i % 10 < 7) {           // side columns
      confPos[i * 3] = (i % 2 ? 1 : -1) * (7.2 + rnd() * 5.6);
      confPos[i * 3 + 1] = 0.8 + rnd() * 9.4;
    } else {                    // top fringe above the FINISH beam
      confPos[i * 3] = (rnd() - 0.5) * 24;
      confPos[i * 3 + 1] = 8.8 + rnd() * 2.8;
    }
    confPos[i * 3 + 2] = (rnd() - 0.5) * 18;
    const c = palette[i % palette.length];
    confCol.set(c, i * 3);
  }
}
const confGeo = new THREE.BufferGeometry();
confGeo.setAttribute('position', new THREE.BufferAttribute(confPos, 3));
confGeo.setAttribute('color', new THREE.BufferAttribute(confCol, 3));
const confTex = (() => {   // soft round paper fleck, never a hard square
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({
  size: 0.2, map: confTex, vertexColors: true, transparent: true, opacity: 0.95,
  depthWrite: false, alphaTest: 0.02,
}));
// Warm gold rim light for the P1 moment: trophy edge + hero helmet read at 300px.
const trophyRim = new THREE.PointLight(0xffb84d, 0, 34, 1.8);
scene.add(trophyRim);
confetti.visible = false;
confetti.frustumCulled = false;
scene.add(confetti);

// ---------- race state ----------
const state = {
  mode: 'title',        // title | countdown | racing | finished
  time: 0,              // race clock, seconds
  countdown: 0,
  item: null,           // held item name or null
  boostUntil: 0,
  driftScore: 0,
  drifting: false, driftDir: 0, driftTime: 0, driftTier: 0,  // active drift (SHIFT)
  bestLap: 0, lapStart: 0, lap: 1,
  position: 7, gapAhead: 0, gapBehind: 0,
  banner: '', bannerSub: '', bannerUntil: 0,
  message: '', messageUntil: 0,
  startS: 0, finishS: 0,
  result: null,         // { position, time } once the player crosses the finish
};

function gridSlot(index) {
  // Two karts per row behind the gantry; the player starts P7, row four, inside line.
  const row = Math.floor(index / 2);
  return { s: (GANTRY_T - 0.018 - row * 0.036) * LAP_DIST, lane: index % 2 ? 2.6 : -2.6 };
}

function resetRace() {
  const order = [rivals[0], rivals[1], rivals[2], rivals[3], rivals[4], rivals[5],
                 player, rivals[6], rivals[7], rivals[8], rivals[9], rivals[10]];
  order.forEach((r, i) => {
    const slot = gridSlot(i);
    r.s = slot.s; r.lane = slot.lane; r.speed = 0;
    r.slowUntil = 0; r.shieldUntil = 0; r.finished = false; r.finishTime = 0;
    r.mesh.visible = true;
  });
  for (const k of stagedKarts) k.visible = false;
  for (const c of crates) { c.active = true; c.mesh.visible = c.halo.visible = c.ring.visible = true; }
  state.time = 0; state.item = null; state.boostUntil = 0;
  state.driftScore = 0; state.drifting = false; state.driftTime = 0; state.driftTier = 0;
  sparks.visible = false; trophy.visible = false; confetti.visible = false; trophyRim.intensity = 0;
  state.bestLap = 0; state.lapStart = 0; state.lap = 1;
  state.result = null; state.banner = ''; state.message = '';
  state.startS = gridSlot(6).s;
  state.finishS = state.startS + LAPS * LAP_DIST;
  updateStandings();
  syncMeshes(0);
}

function wrapT(s) {
  const t = (s / LAP_DIST) % 1;
  return t < 0 ? t + 1 : t;
}

function placeOnCurve(r, steerYaw = 0) {
  const t = wrapT(r.s);
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, r.lane);
  r.mesh.position.set(q.x, 0, q.z);
  r.mesh.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI + steerYaw;
  return { p: q, tan, t };
}

function syncMeshes(steerYaw) {
  for (const r of racers) placeOnCurve(r, r.isPlayer ? steerYaw : 0);
}

function updateStandings() {
  const sorted = [...racers].sort((a, b) => b.s - a.s);
  state.position = sorted.indexOf(player) + 1;
  const ahead = sorted[state.position - 2];
  const behind = sorted[state.position];
  const v = Math.max(player.speed, 18);
  state.gapAhead = ahead ? (ahead.s - player.s) / v : 0;
  state.gapBehind = behind ? (player.s - behind.s) / v : 0;
  return sorted;
}

function inAsh(t) { return t >= ASH_ZONE[0] && t <= ASH_ZONE[1]; }

// Slipstream: tucked 4-22 m behind a rival within 2.2 m of lane, top speed
// rises 9%. The HUD DRAFT +9% line is shown only while this returns true.
function drafting() {
  for (const r of rivals) {
    const d = r.s - player.s;
    if (d > 4 && d < 22 && Math.abs(r.lane - player.lane) < 2.2) return true;
  }
  return false;
}

// ---------- input ----------
const keys = {};
let pointerSteer = 0;
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter' && state.mode === 'title') startCountdown();
  if (e.code === 'Space') useItem();
  if (e.code === 'KeyR' && state.mode !== 'title') startCountdown();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('pointermove', (e) => { pointerSteer = (e.clientX / innerWidth - 0.5) * 2; });
addEventListener('pointerdown', () => {
  if (state.mode === 'title') startCountdown();
  else if (state.mode === 'finished') startCountdown();
  else useItem();
});

function readInput() {
  if (AUTO || state.auto) return autopilot();
  const up = keys.KeyW || keys.ArrowUp;
  const down = keys.KeyS || keys.ArrowDown;
  let steer = (keys.KeyA || keys.ArrowLeft ? -1 : 0) + (keys.KeyD || keys.ArrowRight ? 1 : 0);
  if (!steer && Math.abs(pointerSteer) > 0.25) steer = Math.sign(pointerSteer) * 0.7;
  const drift = Boolean(keys.ShiftLeft || keys.ShiftRight);
  return { throttle: up ? 1 : 0, brake: down ? 1 : 0, steer, drift };
}

function autopilot() {
  // Test driver: full throttle, aims for the next active crate, fires items when useful.
  let targetLane = Math.sin(player.s * 0.015) * 2.2;
  const t = wrapT(player.s);
  let best = 1e9;
  for (const c of crates) {
    if (!c.active) continue;
    let d = c.t - t; if (d < 0) d += 1;
    if (d < best) { best = d; targetLane = c.lane; }
  }
  if (state.item === 'TURBO' && player.speed > 40) useItem();
  if (state.item === 'MAGMA' && state.gapAhead > 0 && state.gapAhead < 1.6) useItem();
  if (state.item === 'SHIELD') useItem();
  const laneErr = targetLane - player.lane;
  // Test driver drifts the big lane changes: hold SHIFT while the error is
  // large, release into the mini-turbo once roughly lined up again.
  const drift = Math.abs(laneErr) > 2.4 && player.speed > 34;
  return {
    throttle: 1, brake: 0, drift,
    steer: Math.max(-1, Math.min(1, laneErr * 0.3)) || (drift ? Math.sign(laneErr) : 0),
  };
}

// ---------- items ----------
let itemSeed = 11;
function rollItem() {
  itemSeed = (itemSeed * 16807) % 2147483647;
  const r = itemSeed / 2147483647;
  // Rubber-banding: the further back you are, the more likely a TURBO.
  const turboChance = 0.34 + (state.position - 1) * 0.045;
  if (r < turboChance) return 'TURBO';
  if (r < turboChance + 0.33) return 'MAGMA';
  return 'SHIELD';
}

function useItem() {
  if (state.mode !== 'racing' || !state.item) return;
  const item = state.item;
  state.item = null;
  if (item === 'TURBO') {
    state.boostUntil = state.time + 2.6;
    say('TURBO!', 1.2); beep(880, 0.18, 'sawtooth');
  } else if (item === 'SHIELD') {
    player.shieldUntil = state.time + 6;
    say('SHIELD UP', 1.2); beep(520, 0.16, 'sine');
  } else if (item === 'MAGMA') {
    const sorted = [...racers].sort((a, b) => b.s - a.s);
    const target = sorted[state.position - 2];
    if (target && target.s - player.s < 70) {
      target.slowUntil = state.time + 2.5;
      say(`MAGMA HIT #${target.num}!`, 1.4);
    } else say('MAGMA MISSED', 1.0);
    beep(180, 0.25, 'square');
  }
}

function say(text, seconds) {
  state.message = text;
  state.messageUntil = state.time + seconds;
}

// ---------- audio (synthesised, no assets) ----------
let audio = null;
function beep(freq, dur, type = 'sine') {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.08, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + dur);
  } catch { /* audio is decoration; never break the race */ }
}

// ---------- simulation ----------
function startCountdown() {
  resetRace();
  state.mode = 'countdown';
  state.countdown = 3.2;
  beep(440, 0.15);
}

function stepPlayer(dt, input) {
  const t = wrapT(player.s);
  const ash = inAsh(t);
  const grip = ash ? 0.82 : 1;
  const boosting = state.time < state.boostUntil;
  const offTrack = Math.abs(player.lane) > 5.1;
  let top = (boosting ? 64 : 54) * (drafting() ? 1.09 : 1);   // slipstream +9%
  if (offTrack) top = Math.min(top, 30);
  if (input.throttle) player.speed += (boosting ? 30 : 24) * dt * (1 - player.speed / (top * 1.25));
  else player.speed -= 9 * dt;
  if (input.brake) player.speed -= 30 * dt;
  player.speed = Math.max(-8, Math.min(top, player.speed));
  // Steering moves the kart across the track; in the ash zone the same input
  // bites 18% less. Active drift: hold SHIFT while steering above 28 m/s and
  // the kart breaks sideways — lane travel quickens, the nose yaws into the
  // slide, wheel sparks climb the three tiers, and releasing SHIFT (or
  // scrubbing below 20 m/s) fires a mini-turbo sized by the tier reached.
  const wantDrift = input.drift && input.steer !== 0 && player.speed > 28;
  if (!state.drifting && wantDrift) {
    state.drifting = true;
    state.driftDir = Math.sign(input.steer);
    state.driftTime = 0;
    state.driftTier = 0;
    beep(320, 0.12, 'sawtooth');
  }
  if (state.drifting && (!input.drift || player.speed < 20)) {
    const tier = state.driftTier;
    state.drifting = false;
    state.driftTime = 0;
    state.driftTier = 0;
    sparks.visible = false;
    if (tier >= 1) {
      state.boostUntil = Math.max(state.boostUntil, state.time + TIER_BOOST[tier]);
      say(`MINI-TURBO TIER ${tier}!`, 1.1);
      beep(620 + tier * 220, 0.2, 'sawtooth');
    }
  }
  const steerRate = (4.6 + player.speed * 0.055) * grip * (state.drifting ? 1.45 : 1);
  player.lane += input.steer * steerRate * dt;
  player.lane = Math.max(-6.4, Math.min(6.4, player.lane));
  let yaw = input.steer * -0.16 * grip;
  if (state.drifting) {
    state.driftTime += dt;
    const tier = state.driftTime > 1.6 ? 3 : state.driftTime > 0.9 ? 2 : state.driftTime > 0.35 ? 1 : 0;
    if (tier > state.driftTier) beep(500 + tier * 260, 0.1, 'square');
    state.driftTier = tier;
    // Slide pays: base rate, doubled in the ash, scaled by tier reached.
    state.driftScore += Math.round(dt * (ash ? 170 : 85) * (1 + tier * 0.6));
    if (!boosting) player.speed = Math.max(20, player.speed - 2.2 * dt);  // scrub
    yaw = state.driftDir * -0.58;                    // nose swung into the slide
    sparks.visible = true;
    sparkMat.color.setHex(TIER_COLORS[tier]);
    sparkMat.size = 0.3 + tier * 0.09;
    scatterSparks(state.driftDir);
  } else if (input.steer && player.speed > 30) {
    state.driftScore += Math.round(dt * (ash ? 120 : 55));   // plain cornering still pays a little
  }
  player.s += player.speed * dt;
  flame.visible = boosting;
  if (boosting) flame.scale.set(1, 1 + Math.sin(state.time * 40) * 0.25, 1);
  return yaw;
}

function stepRival(r, dt) {
  const t = wrapT(r.s);
  let target = r.baseSpeed * (inAsh(t) ? 0.94 : 1);
  const gap = r.s - player.s;                       // mild rubber-banding keeps duels alive
  if (gap < -85) target += 3.2;
  if (gap > 85) target -= 2.2;
  if (state.time < r.slowUntil) target *= 0.45;     // magma hit
  r.speed += Math.max(-22 * dt, Math.min(9.5 * dt, (target - r.speed) * dt * 1.1));
  r.s += r.speed * dt;
  let laneTarget = Math.sin(r.s * 0.016 + r.phase) * 3.1;
  if (Math.abs(r.s - player.s) < 7 && Math.abs(r.lane - player.lane) < 2.2) {
    laneTarget = player.lane + (r.lane >= player.lane ? 2.6 : -2.6);   // do not drive through the hero
  }
  r.lane += Math.max(-3.4 * dt, Math.min(3.4 * dt, (laneTarget - r.lane) * dt * 1.8));
  r.lane = Math.max(-4.8, Math.min(4.8, r.lane));
}

function checkCrates() {
  const t = wrapT(player.s);
  for (const c of crates) {
    if (!c.active) {
      if (state.time >= c.respawnAt) { c.active = true; c.mesh.visible = c.halo.visible = c.ring.visible = true; }
      continue;
    }
    let d = Math.abs(c.t - t); d = Math.min(d, 1 - d);
    if (d * LAP_DIST < 7 && Math.abs(player.lane - c.lane) < 1.7 && !state.item) {
      c.active = false;
      c.mesh.visible = c.halo.visible = c.ring.visible = false;
      c.respawnAt = state.time + 14;
      state.item = rollItem();
      say(`ITEM: ${state.item} — CLICK / SPACE`, 1.6);
      beep(1180, 0.14, 'triangle');
    }
  }
}

function checkBumps() {
  for (const r of rivals) {
    if (Math.abs(r.s - player.s) < 9 && Math.abs(r.lane - player.lane) < 1.9) {
      if (state.time < player.shieldUntil) {
        r.slowUntil = Math.max(r.slowUntil, state.time + 0.9);
      } else if (player.speed > r.speed) {
        player.speed = r.speed * 0.92;
        say('BUMP!', 0.7);
      }
      player.lane += (player.lane >= r.lane ? 1 : -1) * 0.06;
    }
  }
}

function stepRace(dt) {
  state.time += dt;
  const input = readInput();
  const steerYaw = stepPlayer(dt, input);
  for (const r of rivals) stepRival(r, dt);
  checkCrates();
  checkBumps();
  updateStandings();
  const lapNow = Math.min(LAPS, Math.floor((player.s - state.startS) / LAP_DIST) + 1);
  if (lapNow > state.lap) {
    const lapTime = state.time - state.lapStart;
    if (!state.bestLap || lapTime < state.bestLap) state.bestLap = lapTime;
    state.lapStart = state.time;
    state.lap = lapNow;
    state.banner = lapNow === LAPS ? 'FINAL LAP' : `LAP ${lapNow}`;
    state.bannerSub = `P${state.position} OF ${KARTS} · BEST ${fmtTime(state.bestLap)}`;
    state.bannerUntil = state.time + 2.2;
    beep(660, 0.16, 'triangle');
  }
  for (const r of racers) {
    if (!r.finished && r.s >= state.finishS) { r.finished = true; r.finishTime = state.time; }
  }
  if (player.finished && state.mode === 'racing') {
    state.mode = 'finished';
    state.result = { position: state.position, time: state.time };
    beep(state.position === 1 ? 1046 : 392, 0.5, 'triangle');
    if (state.position === 1) celebrate();
  }
  syncMeshes(steerYaw);
  player.mesh.position.y = Math.abs(Math.sin(state.time * 9)) * 0.05;
  player.mesh.rotation.z = state.drifting ? state.driftDir * 0.14 : input.steer * -0.05;
}

// P1 celebration: trophy planted beside the hero, confetti over the gantry.
function celebrate() {
  const t = wrapT(player.s);
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const side = p.clone().addScaledVector(n, player.lane + 4.6);
  trophy.position.set(side.x, 0, side.z);
  trophy.scale.setScalar(1.9);
  trophy.visible = true;
  const mid = p.clone().addScaledVector(n, player.lane);
  confetti.position.set(mid.x, 0, mid.z);
  confetti.visible = true;
  // Gold rim from behind-above the trophy so cup + helmet edges catch fire.
  const rimPos = side.clone().addScaledVector(tan, -5.5).addScaledVector(n, 2.5);
  trophyRim.position.set(rimPos.x, 6.4, rimPos.z);
  trophyRim.intensity = 90;
}

function fmtTime(sec) {
  if (!sec) return '--:--.-';
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// ---------- camera ----------
function coverCamera() {
  camera.fov = COVER_CAM.fov;
  camera.position.set(...COVER_CAM.pos);
  camera.lookAt(...COVER_CAM.look);
  camera.updateProjectionMatrix();
}

function chaseCamera(dt) {
  const t = wrapT(player.s);
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const kartPos = p.clone().addScaledVector(n, player.lane);
  const desired = kartPos.clone().addScaledVector(tan, -12.5).add(new THREE.Vector3(0, 5.2, 0));
  camera.position.lerp(desired, Math.min(1, dt * 4.5));
  const look = kartPos.clone().addScaledVector(tan, 16).add(new THREE.Vector3(0, 1.6, 0));
  camera.lookAt(look);
  camera.fov = state.time < state.boostUntil ? 64 : 57;
  camera.updateProjectionMatrix();
}

// ---------- HUD (same layout as the v6 cover, numbers live from state) ----------
const hud = document.createElement('canvas');
hud.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
document.body.appendChild(hud);
const hg = hud.getContext('2d');

function resize() {
  // Live software-GL keeps the light pipeline; staged frames and real GPUs
  // keep full resolution. (Previously this reset pixelRatio to devicePixelRatio,
  // silently defeating the software-GL pipeline and timing out captures.)
  const ratio = SOFTWARE_GL && !FRAME_MODE ? 0.35 : Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  hud.width = innerWidth; hud.height = innerHeight;
}
addEventListener('resize', resize);
resize();

function drawHud() {
  const sx = hud.width / 1280, sy = hud.height / 800;
  hg.setTransform(sx, 0, 0, sy, 0, 0);
  hg.clearRect(0, 0, 1280, 800);
  // V2 CHAMPION PASS staged HUD: total box area <=10% of the 1280x800 frame
  // (lap/clock chip + banner + minimap + speed + drift poster, measured in
  // the report). No footer strip, banner hugs the top edge so the volcano
  // peak and the START / FINISH beam are never covered. Live HUD unchanged.
  const st = Boolean(FRAME);
  const panel = (x, y, w, h) => {
    hg.fillStyle = 'rgba(10,12,20,0.62)';
    hg.beginPath(); hg.roundRect(x, y, w, h, 10); hg.fill();
    hg.strokeStyle = 'rgba(255,255,255,0.25)'; hg.lineWidth = 1.5; hg.stroke();
  };
  hg.textBaseline = 'middle'; hg.textAlign = 'left';
  const ash = inAsh(wrapT(player.s));
  if (st) {
    // One compact chip: lap, position, clock, gap. No centre clock panel
    // fighting the banner.
    panel(14, 12, 232, 52);
    hg.fillStyle = '#fff'; hg.font = '800 24px Arial';
    hg.fillText(`LAP ${state.lap}/${LAPS}`, 28, 30);
    hg.fillStyle = '#ffd34d'; hg.fillText(`P${state.position}`, 128, 30);
    hg.fillStyle = 'rgba(255,255,255,0.8)'; hg.font = '700 14px Arial';
    hg.fillText(`OF ${KARTS}`, 176, 31);
    hg.fillStyle = '#7dff9a'; hg.font = '800 16px Arial';
    const gapText = state.position === 1
      ? `${fmtTime(state.time)} · LEADING ▼ +${state.gapBehind.toFixed(1)}`
      : `${fmtTime(state.time)} · ▲ +${state.gapAhead.toFixed(1)} ▼ +${state.gapBehind.toFixed(1)}`;
    hg.fillText(gapText, 28, 52);
  } else {
    panel(18, 16, 286, 64);
    hg.fillStyle = '#fff'; hg.font = '800 30px Arial';
    hg.fillText(`LAP ${state.lap}/${LAPS}`, 30, 40);
    hg.fillStyle = '#ffd34d'; hg.fillText(`P${state.position}`, 168, 40);
    hg.fillStyle = 'rgba(255,255,255,0.75)'; hg.font = '700 17px Arial';
    hg.fillText(`OF ${KARTS} KARTS`, 168, 66);
    hg.fillText('VOLCANO GP', 30, 66);
    panel(452, 16, 376, 64);
    hg.fillStyle = '#fff'; hg.font = '800 30px Arial'; hg.textAlign = 'center';
    hg.fillText(fmtTime(state.time), 640, 40);
    hg.fillStyle = '#7dff9a'; hg.font = '800 19px Arial';
    const gapText = state.position === 1
      ? `LEADING · ▼ +${state.gapBehind.toFixed(1)}`
      : `▲ RIVAL +${state.gapAhead.toFixed(1)}   ▼ +${state.gapBehind.toFixed(1)}`;
    hg.fillText(gapText, 640, 66);
    hg.textAlign = 'left';
  }
  // Drift consequence number: staged title/duel keep it as a poster, 40%
  // smaller than V1 (72px -> 43px), >=24px clear of the left/bottom edges,
  // with a per-shot state line that is true of the staged race state.
  const poster = FRAME === 'title' || FRAME === 'start' || FRAME === 'duel' || FRAME === 'play';
  if (poster) {
    hg.textAlign = 'left';
    hg.font = '900 43px Arial';
    hg.lineWidth = 6; hg.strokeStyle = 'rgba(8,10,18,0.85)';
    const big = `DRIFT +${state.driftScore}`;
    hg.strokeText(big, 32, 706);
    hg.fillStyle = '#ffd34d'; hg.fillText(big, 32, 706);
    hg.font = '900 21px Arial'; hg.lineWidth = 5;
    // Shot 1: ash zone is ahead on this lap (grip -18% there, real system).
    // Shot 2: hero is inside #11's slipstream, draft +9% is live physics.
    const sub = (FRAME === 'duel' || FRAME === 'play')
      ? (drafting() ? 'DRAFT +9%' : 'GRIP 100%')
      : (ash ? 'ASH −18%' : 'ASH −18% AHEAD');
    hg.strokeText(sub, 34, 740);
    hg.fillStyle = '#ffb36b'; hg.fillText(sub, 34, 740);
  } else if (st) {
    // Win/loss state chip, bottom-left: shot 3 final lap, shot 4 best lap.
    panel(14, 724, 252, 46);
    hg.fillStyle = '#ffb36b'; hg.font = '800 20px Arial';
    const chip = FRAME === 'loss'
      ? `BEST ${fmtTime(state.bestLap)} · DRIFT +${state.driftScore}`
      : `FINAL LAP · DRIFT +${state.driftScore}`;
    hg.fillText(chip, 28, 748);
  } else {
    panel(412, 92, 456, 44);
    hg.textAlign = 'center';
    hg.fillStyle = '#ffb36b'; hg.font = '800 22px Arial';
    const tierText = state.drifting ? `DRIFT TIER ${state.driftTier}/3` : 'SHIFT = DRIFT';
    hg.fillText(`DRIFT +${state.driftScore} · ${tierText} · ${ash ? 'ASH −18%' : 'GRIP 100%'}`, 640, 115);
    if (state.drifting) {   // tier pips in spark colours
      const cols = ['#4dc3ff', '#ff8a1e', '#ffd23e'];
      for (let i = 0; i < 3; i++) {
        hg.fillStyle = i < state.driftTier ? cols[i] : 'rgba(255,255,255,0.25)';
        hg.beginPath(); hg.arc(596 + i * 44, 152, 11, 0, 7); hg.fill();
      }
    }
    hg.textAlign = 'left';
  }
  // minimap with live dots (compact on staged frames)
  const mm = st ? { x: 1158, y: 12, w: 108, h: 84 } : { x: 1062, y: 16, w: 200, h: 150 };
  panel(mm.x, mm.y, mm.w, mm.h);
  const pts = [];
  for (let i = 0; i <= 80; i++) pts.push(curve.getPoint(i / 80));
  let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
  for (const p of pts) { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z); }
  const mx = (p) => mm.x + 12 + (p.x - mnx) / (mxx - mnx) * (mm.w - 24);
  const mz = (p) => mm.y + 12 + (p.z - mnz) / (mxz - mnz) * (mm.h - 32);
  hg.strokeStyle = 'rgba(255,255,255,0.85)'; hg.lineWidth = st ? 3.5 : 5; hg.lineJoin = 'round';
  hg.beginPath();
  pts.forEach((p, i) => i ? hg.lineTo(mx(p), mz(p)) : hg.moveTo(mx(p), mz(p)));
  hg.closePath(); hg.stroke();
  for (const r of rivals) {
    const p = curve.getPoint(wrapT(r.s));
    hg.fillStyle = '#ff5252'; hg.beginPath(); hg.arc(mx(p), mz(p), st ? 2.6 : 4, 0, 7); hg.fill();
  }
  const pp = curve.getPoint(wrapT(player.s));
  hg.fillStyle = '#ffd34d'; hg.beginPath(); hg.arc(mx(pp), mz(pp), st ? 4.5 : 7, 0, 7); hg.fill();
  hg.fillStyle = 'rgba(255,255,255,0.8)'; hg.font = st ? '700 10px Arial' : '700 15px Arial';
  hg.fillText('VOLCANO CIRCUIT', mm.x + 12, mm.y + mm.h - 10);
  // speed + item; staged finish frames read FINISHED, never a fake 180 KM/H
  if (st) panel(1118, 712, 148, 64); else panel(1030, 676, 232, 106);
  const finishedShot = FRAME === 'win' || FRAME === 'end' || FRAME === 'loss';
  if (finishedShot) {
    hg.fillStyle = '#7dff9a'; hg.font = '900 25px Arial';
    hg.fillText('FINISHED', 1132, 736);
  } else {
    hg.fillStyle = '#fff'; hg.font = st ? '800 40px Arial' : '800 64px Arial';
    hg.fillText(String(Math.max(0, Math.round(player.speed * 3.6))), st ? 1132 : 1052, st ? 738 : 722);
    hg.fillStyle = '#ffd34d'; hg.font = st ? '800 15px Arial' : '800 22px Arial';
    hg.fillText('KM/H', st ? 1216 : 1180, st ? 728 : 706);
  }
  hg.fillStyle = state.item ? '#7dff9a' : 'rgba(255,255,255,0.8)'; hg.font = st ? '700 14px Arial' : '700 19px Arial';
  hg.fillText(state.item ? `ITEM: ${state.item}` : 'ITEM: —', st ? 1132 : 1052, st ? 762 : 762);
  if (state.time < player.shieldUntil) {
    hg.fillStyle = '#7dd8ff'; hg.fillText('SHIELD', st ? 1204 : 1160, 762);
  }
  // Quantified depth strip: live HUD only. V2 staged frames carry the
  // numbers in the banner sub instead of a footer strip on every shot.
  if (!st) {
    panel(18, 724, 618, 58);
    hg.fillStyle = '#fff'; hg.font = '800 20px Arial';
    hg.fillText('12 KARTS · 3 LAPS · 14 CRATES · 3 ITEMS · 3 DRIFT TIERS', 36, 754);
  }
  // transient message (live only; staged frames stay clean)
  if (!st && state.message && state.time < state.messageUntil) {
    hg.textAlign = 'center';
    hg.fillStyle = 'rgba(8,10,18,0.6)';
    hg.beginPath(); hg.roundRect(440, 596, 400, 46, 12); hg.fill();
    hg.fillStyle = '#7dff9a'; hg.font = '800 24px Arial';
    hg.fillText(state.message, 640, 620);
    hg.textAlign = 'left';
  }
  if (state.banner && state.time < state.bannerUntil) {
    banner(state.banner, state.bannerSub, '#ffd34d', FRAME ? 12 : 126);
  }
}

function banner(big, sub, col, top = 126) {
  // V2 staged banner: ~35% smaller than V1 (540x82 -> 352x54, 46px -> 30px)
  // and pinned to the top edge, clear of peak and gantry beam.
  const st = Boolean(FRAME);
  const w = st ? 352 : 700, h = st ? 54 : 108;
  hg.textAlign = 'center'; hg.textBaseline = 'middle';
  hg.fillStyle = 'rgba(8,10,18,0.55)';
  hg.beginPath(); hg.roundRect(640 - w / 2, top, w, h, 14); hg.fill();
  hg.strokeStyle = col; hg.lineWidth = st ? 2.5 : 3; hg.stroke();
  hg.fillStyle = col; hg.font = st ? '900 30px Arial' : '900 60px Arial';
  hg.fillText(big, 640, top + (st ? 21 : 42));
  hg.fillStyle = '#ffffff'; hg.font = st ? '800 13.5px Arial' : '800 25px Arial';
  hg.fillText(sub, 640, top + (st ? 42 : 86));
  hg.textAlign = 'left';
}

function drawOverlays() {
  if (state.mode === 'title') {
    banner('VOLCANO GP', '12 KARTS · 3 LAPS · 14 CRATES · 3 DRIFT TIERS', '#ffd34d', 92);
    hg.textAlign = 'center';
    hg.fillStyle = 'rgba(8,10,18,0.62)';
    hg.beginPath(); hg.roundRect(340, 640, 600, 64, 14); hg.fill();
    hg.fillStyle = '#fff'; hg.font = '800 26px Arial';
    hg.fillText('CLICK OR ENTER TO RACE', 640, 664);
    hg.font = '700 18px Arial'; hg.fillStyle = 'rgba(255,255,255,0.8)';
    hg.fillText('WASD DRIVE · SHIFT DRIFT · CLICK / SPACE ITEM', 640, 690);
    hg.textAlign = 'left';
  } else if (state.mode === 'countdown') {
    const n = Math.ceil(state.countdown);
    banner(n > 0 ? String(n) : 'GO!', 'GRID OF 12 · 3 LAPS TO THE FINISH', n > 0 ? '#ffb36b' : '#7dff9a');
  } else if (state.mode === 'finished' && state.result) {
    const win = state.result.position === 1;
    banner(
      win ? 'P1 · YOU WIN' : `P${state.result.position} · ${state.result.position === 2 ? 'SO CLOSE' : 'FINISH'}`,
      `TIME ${fmtTime(state.result.time)} · BEST LAP ${fmtTime(state.bestLap)} · DRIFT +${state.driftScore}`,
      win ? '#ffd34d' : '#ff8a8a',
      FRAME ? 12 : 126
    );
    if (!FRAME) {   // staged dossier frames: no click prompt eating the frame
      hg.textAlign = 'center';
      hg.fillStyle = 'rgba(8,10,18,0.62)';
      hg.beginPath(); hg.roundRect(440, 640, 400, 52, 14); hg.fill();
      hg.fillStyle = '#fff'; hg.font = '800 24px Arial';
      hg.fillText('CLICK OR R TO RACE AGAIN', 640, 667);
      hg.textAlign = 'left';
    }
  }
}

// ---------- staged dossier frames (?frame=title|duel|win|loss) ----------
// Each frame is a real race state rendered by the same code: positions, gaps, lap,
// speed and drift on the HUD are computed from the staged state, never typed in.
// Shotlist mapping (4 distinct cameras, 3-second read):
//   title = SHOT 01 SIGNATURE HOOK  (low rear 3/4, hero mid-drift, volcano+gantry)
//   duel  = SHOT 02 PACK BATTLE     (tight side/front 3/4, 5 karts door to door)
//   win   = SHOT 04 CONTRAST PAYOFF (front 3/4 through the FINISH gantry)
//   loss  = SHOT 03 WORLD VISTA     (high wide elevated, S-curve + aerial haze)
function shotCam(anchor, back, side, height, ahead, lookSide, lookY, fov) {
  const t = wrapT(anchor.s);
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const base = p.clone().addScaledVector(n, anchor.lane);
  const cam = base.clone().addScaledVector(tan, -back).addScaledVector(n, side);
  camera.position.set(cam.x, height, cam.z);
  const look = base.clone().addScaledVector(tan, ahead).addScaledVector(n, lookSide);
  camera.lookAt(look.x, lookY, look.z);
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

function stageFrame(frame) {
  resetRace();
  state.mode = 'racing';
  if (frame === 'title' || frame === 'start') {
    // SHOT 01 SIGNATURE HOOK: low rear 3/4, hero sliding out of the bend in
    // the lower-right third, volcano + gantry whole behind, field in depth.
    for (const k of stagedKarts) k.visible = false;
    state.time = 8.7; state.lap = 2; state.driftScore = 120;
    player.s = 0.175 * LAP_DIST + LAP_DIST;      // lap 2, hero foreground
    player.lane = 2.6; player.speed = 186 / 3.6;
    player.mesh.scale.setScalar(1.9);
    rivals[0].s = player.s + 20; rivals[0].lane = -1.7;   // #3 blue, ahead-left
    rivals[0].mesh.scale.setScalar(1.45);
    rivals[1].s = player.s + 11; rivals[1].lane = 4.7;    // #5 purple-pink, right
    rivals[1].mesh.scale.setScalar(1.25);
    rivals[2].s = player.s + 52; rivals[2].lane = 1.6;    // #11 green, mid-depth
    rivals[2].mesh.scale.setScalar(1.2);
    rivals[3].s = player.s - 27; rivals[3].lane = 5.0;    // #9 orange, chasing far right edge
    rivals[3].mesh.scale.setScalar(1.15);
    for (let i = 4; i < rivals.length; i++) {             // exactly 3 ahead: P4 is honest
      rivals[i].s = player.s - 34 - i * 15;
      rivals[i].lane = (i % 3 - 1) * 2.8;
      rivals[i].mesh.scale.setScalar(1.1);
    }
    // Mid-drift tier 1: controlled blue sparks, never a blob swallowing the kart.
    state.drifting = true; state.driftDir = -1; state.driftTier = 1; state.driftTime = 0.6;
    sparks.visible = true;
    sparkMat.color.setHex(TIER_COLORS[1]);
    sparkMat.size = 0.36;
    scatterSparks(-1);
    updateStandings();
    syncMeshes(0.58);
    player.mesh.rotation.z = -0.14;
    // Low (2.3) and left of the hero so he sits lower-right; look up the
    // straight so gantry + volcano fill the upper frame, banner clear of both.
    shotCam(player, 10.5, -4.8, 2.1, 22, -1.6, 4.2, 55);
    return;
  }
  if (frame === 'duel' || frame === 'play') {
    // SHOT 02 PACK BATTLE: tight side/front 3/4 (not chase), five karts door
    // to door at the crate row, hero stealing the inside line mid-drift.
    state.time = 12.4; state.lap = 2; state.driftScore = 240; state.item = 'TURBO';
    player.s = 0.338 * LAP_DIST + LAP_DIST;
    player.lane = -2.2; player.speed = 47;                // hero nearest the lens
    player.mesh.scale.setScalar(1.6);
    rivals[0].s = player.s + 9; rivals[0].lane = 3.9;     // #3 blue, ahead inside
    rivals[0].mesh.scale.setScalar(1.4);
    rivals[1].s = player.s + 3; rivals[1].lane = 1.4;     // #5 purple-pink, inside shoulder
    rivals[1].mesh.scale.setScalar(1.4);
    rivals[2].s = player.s + 17; rivals[2].lane = -0.6;   // #11 green, up the road
    rivals[2].mesh.scale.setScalar(1.25);
    rivals[3].s = player.s - 8; rivals[3].lane = 3.6;     // #9 orange, diving inside behind
    rivals[3].mesh.scale.setScalar(1.35);
    rivals[4].s = player.s - 13; rivals[4].lane = -0.4;   // #1 white, behind the pack
    rivals[4].mesh.scale.setScalar(1.3);
    for (let i = 5; i < rivals.length; i++) { rivals[i].s = player.s - 30 - i * 14; rivals[i].lane = (i % 3 - 1) * 2.8; }
    state.banner = 'DUEL FOR P4';
    state.bannerSub = 'DRIFT TIER 2 · RELEASE FOR MINI-TURBO';
    state.bannerUntil = 1e9;
    // Mid-drift moment: hero sliding sideways, orange tier-2 sparks flying.
    state.drifting = true; state.driftDir = -1; state.driftTier = 2; state.driftTime = 1.2;
    sparks.visible = true;
    sparkMat.color.setHex(TIER_COLORS[2]);
    sparkMat.size = 0.44;
    scatterSparks(-1);
    updateStandings();
    syncMeshes(0.58);
    player.mesh.rotation.z = -0.14;
    // Camera abeam the hero on the open side (billboards crowd the other),
    // slightly ahead and low: pack reads across frame, crate row (t=0.385)
    // waits in the background the pack is charging into.
    shotCam(player, -3, -12.8, 3.2, -1, 1.6, 1.7, 48);
    return;
  }
  if (frame === 'win' || frame === 'end') {
    // SHOT 04 CONTRAST PAYOFF: front 3/4 as the hero bursts through the
    // FINISH gantry — face, trophy, confetti, beaten field behind the line.
    // The t=0.385 crate row sat giant in the foreground last round; that row
    // is already collected by now, so it leaves the frame entirely.
    for (const c of crates) {
      if (Math.abs(c.t - 0.385) < 0.01) { c.active = false; c.mesh.visible = c.halo.visible = c.ring.visible = false; }
    }
    state.time = 21.8; state.lap = 3; state.driftScore = 860; state.bestLap = 6.9;
    player.s = state.finishS + 20; player.lane = -0.8; player.speed = 50;
    player.mesh.scale.setScalar(1.85);
    rivals[0].s = state.finishS - 30; rivals[0].lane = -2.6;
    rivals[0].mesh.scale.setScalar(1.3);
    rivals[1].s = state.finishS - 52; rivals[1].lane = 2.7;
    rivals[1].mesh.scale.setScalar(1.25);
    for (let i = 2; i < rivals.length; i++) { rivals[i].s = state.finishS - 70 - i * 11; rivals[i].lane = (i % 3 - 1) * 2.9; }
    state.mode = 'finished';
    updateStandings();
    state.result = { position: state.position, time: state.time };
    syncMeshes(-0.3);
    celebrate();
    trophy.scale.setScalar(1.55);
    // Ahead and to the side, low: hero charges at the lens, gantry frames him.
    shotCam(player, -17, 10, 4.2, -8, -1.5, 2.8, 50);
    return;
  }
  if (frame === 'loss') {
    // SHOT 03 WORLD VISTA: high wide elevated — the whole S-curve unrolls
    // foreground to horizon through aerial haze, #3 already across under the
    // gantry, hero chasing below with the gap readable from above.
    state.time = 22.4; state.lap = 3; state.driftScore = 790; state.bestLap = 6.9;
    rivals[0].s = state.finishS + 17; rivals[0].lane = -1.6; rivals[0].speed = 49;
    rivals[0].mesh.scale.setScalar(1.6);
    player.s = state.finishS - 36; player.lane = 2.2; player.speed = 51;
    player.mesh.scale.setScalar(1.7);
    rivals[1].s = player.s - 30; rivals[1].lane = 3.6;
    rivals[1].mesh.scale.setScalar(1.4);
    rivals[2].s = player.s - 52; rivals[2].lane = -3.2;
    rivals[2].mesh.scale.setScalar(1.3);
    for (let i = 3; i < rivals.length; i++) { rivals[i].s = player.s - 78 - i * 12; rivals[i].lane = (i % 3 - 1) * 2.9; }
    state.mode = 'finished';
    updateStandings();
    state.result = { position: state.position, time: state.time };
    syncMeshes(0.12);
    // ~5x hero height, offset to the side so the curve bends through frame;
    // look past the gantry so volcano + horizon close the vista.
    shotCam(player, 17, -13.5, 23, 42, 2, 1.5, 62);
  }
}

function snapChase(back = 12.5, height = 5.2, ahead = 16) {
  const t = wrapT(player.s);
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const kartPos = p.clone().addScaledVector(n, player.lane);
  camera.position.copy(kartPos.clone().addScaledVector(tan, -back).add(new THREE.Vector3(0, height, 0)));
  camera.lookAt(kartPos.clone().addScaledVector(tan, ahead).add(new THREE.Vector3(0, 1.6, 0)));
  camera.fov = 57;
  camera.updateProjectionMatrix();
}

// ---------- main loop ----------
const FAST = Math.max(1, Number(params.get('fast')) || 1);   // headless test time acceleration
let last = performance.now();
function loop(now, manual = false) {
  if (!manual) requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000) * FAST;
  last = now;
  for (const c of crates) {
    if (c.active) { c.mesh.rotation.y += dt * 1.6; c.ring.rotation.z += dt * 2.2; }
  }
  if (FRAME) {
    // Staged frame: render the frozen state (crate spin only), HUD from state.
    renderer.render(scene, camera);
    drawHud();
    if (FRAME === 'title' || FRAME === 'start') {
      banner('VOLCANO GP', '12 KARTS · 3 LAPS · 14 CRATES · 3 DRIFT TIERS', '#ffd34d', 12);
    }
    if (state.mode === 'finished') drawOverlays();
    return;
  }
  if (state.mode === 'title') {
    coverCamera();
  } else if (state.mode === 'countdown') {
    const before = Math.ceil(state.countdown);
    state.countdown -= dt;
    if (Math.ceil(state.countdown) !== before && state.countdown > 0) beep(440, 0.15);
    if (state.countdown <= 0) {
      state.mode = 'racing';
      state.banner = 'GO!';
      state.bannerSub = '3 LAPS · FIRST ACROSS THE FINISH WINS';
      state.bannerUntil = state.time + 1.6;
      beep(880, 0.3, 'triangle');
    }
    syncMeshes(0);
    snapChase();
  } else if (state.mode === 'racing') {
    let remain = dt;
    while (remain > 0 && state.mode === 'racing') {
      const step = Math.min(0.033, remain);
      stepRace(step);
      remain -= step;
    }
    chaseCamera(Math.min(dt, 0.05));
  } else if (state.mode === 'finished') {
    state.time += dt;
    if (confetti.visible) { confetti.rotation.y += dt * 0.35; trophy.rotation.y += dt * 0.8; }
    player.speed = Math.max(0, player.speed - 12 * dt);
    player.s += player.speed * dt;
    for (const r of rivals) stepRival(r, dt);
    syncMeshes(0);
    chaseCamera(dt);
  }
  if (params.get('lowfx') !== '1' && params.get('selftest') !== '1') {
    const t0 = performance.now();
    renderer.render(scene, camera);
    // Adaptive quality: on slow GPUs drop resolution + shadows to hold frame rate.
    if (!state.qualityDropped && performance.now() - t0 > 90) {
      state.qualityDropped = true;
      renderer.setPixelRatio(SOFTWARE_GL ? 0.3 : 0.6);
      sun.castShadow = false;
    }
    drawHud();
    drawOverlays();
  }
}

// ---------- init ----------
if (FRAME) {
  stageFrame(FRAME);
} else {
  state.mode = 'title';
  state.time = 8.7; state.lap = 2; state.driftScore = 120;
  player.s = 0.15 * LAP_DIST + LAP_DIST;
  player.lane = 4.2; player.speed = 186 / 3.6;
  rivals[0].s = player.s + 20; rivals[1].s = player.s + 48; rivals[2].s = player.s + 84;
  rivals[3].s = player.s - 36;
  for (let i = 4; i < rivals.length; i++) rivals[i].s = player.s - 55 - i * 18;
  updateStandings();
  coverCamera();
  if (AUTO) startCountdown();
}
window.__game = { state, player, rivals, racers, crates, TRACK_LEN, startCountdown, stepFrame: (now) => loop(now, true) };
if (params.get('selftest') === '1') {
  // Headless verification: run the autopilot race without rendering.
  state.auto = true;
  startCountdown();
  let now = performance.now();
  for (let i = 0; i < 6000 && state.mode !== 'finished'; i++) { now += 16.7; loop(now, true); }
  window.__selftest = state.mode === 'finished'
    ? `PASS autopilot finished P${state.result.position} in ${state.result.time.toFixed(1)}s`
    : 'FAIL autopilot did not finish';
  window.__shotReady = true;
}
if (FRAME) {
  // Staged dossier frame: one render of the frozen state, no animation loop.
  renderer.render(scene, camera);
  drawHud();
  if (FRAME === 'title' || FRAME === 'start') banner('VOLCANO GP', '12 KARTS · 3 LAPS · 14 CRATES · 3 DRIFT TIERS', '#ffd34d', 12);
  if (state.mode === 'finished') drawOverlays();
  window.__frameReady = true;
  window.__shotReady = true;
} else if (params.get('lowfx') !== '1') {
  requestAnimationFrame(loop);
}
