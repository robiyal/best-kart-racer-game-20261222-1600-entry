// VOLCANO GP — volcanic sunset circuit scene (v7 gameplay build).
// The world, hero kart, rivals, item crates and frozen cover composition come from the
// v6 scene built earlier today inside this competition window; gameplay lives in game.js
// and drives the exported kart builder, curve and crate list from live race state.
import * as THREE from 'three';

const W = 1280, H = 800;
const sceneParams = new URLSearchParams(location.search);
const LOWFX = sceneParams.get('lowfx') === '1';   // headless test mode
const FRAME_MODE = Boolean(sceneParams.get('frame') || sceneParams.get('shot'));
// Software renderers (SwiftShader/llvmpipe) get a lighter pipeline from frame one
// in live gameplay; staged dossier frames keep the exact shipped pipeline.
// Probe the renderer name before creating the real context so antialias can be
// dropped only where it is ruinously slow (software GL, live mode).
const probeGl = document.createElement('canvas').getContext('webgl2');
const probeInfo = probeGl ? probeGl.getExtension('WEBGL_debug_renderer_info') : null;
const glName = probeInfo ? String(probeGl.getParameter(probeInfo.UNMASKED_RENDERER_WEBGL)) : '';
const SOFTWARE_GL = /swiftshader|llvmpipe|software/i.test(glName);
const LIGHT_PIPELINE = SOFTWARE_GL && !FRAME_MODE;
const renderer = new THREE.WebGLRenderer({
  antialias: !LIGHT_PIPELINE,
  preserveDrawingBuffer: FRAME_MODE,
});
renderer.setPixelRatio(LIGHT_PIPELINE ? 0.35 : Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(W, H);
renderer.shadowMap.enabled = !LIGHT_PIPELINE;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Exponential aerial haze matching the warm horizon glow
scene.fog = new THREE.FogExp2(0xc48b62, 0.0088);   // V2: deeper aerial haze for the vista

const camera = new THREE.PerspectiveCamera(57, W / H, 0.1, 500);
camera.position.set(11.6, 3.9, 21.5);
camera.lookAt(-4.2, 1.7, -25);

let seed = 7;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// --- 1. SKY DOME + ALIGNED SUN POSITION ---
const sunDirPos = new THREE.Vector3(-72, 42, -145);
const sunNormDir = sunDirPos.clone().normalize();

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    uSunDir: { value: sunNormDir },
  },
  vertexShader: `
    varying vec3 vP;
    void main() {
      vP = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uSunDir;
    varying vec3 vP;
    void main() {
      vec3 dir = normalize(vP);
      float t = clamp(dir.y * 1.65 + 0.18, 0.0, 1.0);
      // Deep cobalt zenith -> dusty amber -> molten horizon
      vec3 zenith = vec3(0.08, 0.21, 0.46);
      vec3 mid = vec3(0.45, 0.36, 0.42);
      vec3 horizon = vec3(0.96, 0.56, 0.28);
      vec3 c = mix(horizon, mid, smoothstep(0.0, 0.36, t));
      c = mix(c, zenith, smoothstep(0.32, 0.95, t));

      // Directional Mie scattering halo around the sun
      float sunAmt = max(dot(dir, uSunDir), 0.0);
      c += vec3(1.0, 0.62, 0.26) * pow(sunAmt, 8.0) * 0.45;
      c += vec3(1.0, 0.8, 0.55) * pow(sunAmt, 160.0) * 0.55;

      // Subtle atmospheric band near the horizon
      c = mix(c, vec3(0.94, 0.44, 0.18), pow(1.0 - t, 7.0) * 0.45);
      gl_FragColor = vec4(c, 1.0);
    }
  `,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 18), skyMat);
scene.add(sky);

// --- 2. PROCEDURAL IBL (PMREM) FOR REAL PBR REFLECTIONS ---
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), skyMat.clone()));
const envFloor = new THREE.Mesh(
  new THREE.CircleGeometry(18, 24),
  new THREE.MeshBasicMaterial({ color: 0x3b2a1c })
);
envFloor.rotation.x = -Math.PI / 2;
envFloor.position.y = -2;
envScene.add(envFloor);
const envSunOrb = new THREE.Mesh(
  new THREE.SphereGeometry(2.2, 12, 10),
  new THREE.MeshBasicMaterial({ color: 0xffd7a0 })
);
envSunOrb.position.copy(sunNormDir).multiplyScalar(14);
envScene.add(envSunOrb);
const envRT = pmrem.fromScene(envScene, 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.85;
pmrem.dispose();

// --- 3. WARM-VS-COOL THREE-LAYER LIGHTING ---
// Cool sky bounce vs warm earthy ground bounce for shadow color separation
scene.add(new THREE.HemisphereLight(0x354b78, 0x3c2a1b, 0.95));   // V2 cool blue-violet fill

// Aligned directional key light matching visible sun halo
const sun = new THREE.DirectionalLight(0xff9c5a, 3.6);   // V2 warm sunset key/rim
sun.position.set(-48, 28, -96);
sun.target.position.set(0, 0, -25);
sun.castShadow = !LOWFX && !SOFTWARE_GL;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -58;
sun.shadow.camera.right = 58;
sun.shadow.camera.top = 56;
sun.shadow.camera.bottom = -48;
sun.shadow.camera.near = 5;
sun.shadow.camera.far = 210;
sun.shadow.bias = -0.00025;
sun.shadow.normalBias = 0.035;
scene.add(sun);
scene.add(sun.target);

// Cool atmospheric fill from opposite side to carve volume in shadowed areas
const coolFill = new THREE.DirectionalLight(0x354b78, 1.15);
coolFill.position.set(42, 16, 38);
scene.add(coolFill);

// Helper builders
const M = (c, r = 0.78, m = 0) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

function mesh(geo, mat, x = 0, y = 0, z = 0, parent = scene) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  parent.add(o);
  return o;
}

function canvasTex(w, h, draw, repX = 1, repY = 1, isColor = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

function dabs(g, w, h, cols, n, sz) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = 0.25 + rnd() * 0.45;
    g.fillStyle = cols[i % cols.length];
    g.save();
    g.translate(rnd() * w, rnd() * h);
    g.rotate((rnd() - 0.5) * 0.9);
    g.beginPath();
    g.ellipse(0, 0, sz * (0.6 + rnd()), sz * 0.32, 0, 0, 7);
    g.fill();
    g.restore();
  }
  g.globalAlpha = 1;
}

// --- 4. PROCEDURAL PBR TEXTURES (ALBEDO + BUMP + ROUGHNESS) ---
const grassTex = canvasTex(512, 512, (g, w, h) => {
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#4d7433' : '#3d5e29';
    g.fillRect((i * w) / 8, 0, w / 8, h);
  }
  for (let i = 0; i < 90; i++) {
    g.globalAlpha = 0.16 + rnd() * 0.2;
    g.fillStyle = ['#4e7832', '#7ba352', '#97ab5a', '#6d7f3e'][i % 4];
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 24 + rnd() * 80, 12 + rnd() * 38, rnd() * 3, 0, 7);
    g.fill();
  }
  g.globalAlpha = 0.5;
  for (let i = 0; i < 5200; i++) {
    g.strokeStyle = ['#44692b', '#86ad56', '#b3bd6e'][i % 3];
    const x = rnd() * w, y = rnd() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 6);
    g.stroke();
  }
  dabs(g, w, h, ['#44692b', '#7ba352', '#b9c46e', '#4d7433', '#d4c97e'], 900, 26);
}, 14, 14, true);

const grassBump = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#707070';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3600; i++) {
    const v = 70 + Math.floor(rnd() * 140);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * w, rnd() * h, 2, 4);
  }
}, 14, 14, false);

const asphaltTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#2c3036';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 7000; i++) {
    g.globalAlpha = 0.14 + rnd() * 0.32;
    g.fillStyle = ['#1a1d22', '#444b54', '#5b636c', '#14171b'][i % 4];
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  g.globalAlpha = 0.38;
  g.fillStyle = '#181b20';
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 38 + rnd() * 90, 16 + rnd() * 42, rnd() * 0.5, 0, 7);
    g.fill();
  }
  g.globalAlpha = 0.55;
  g.strokeStyle = '#15181c';
  g.lineWidth = 2;
  for (let i = 0; i < 22; i++) {
    let x = rnd() * w, y = rnd() * h;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rnd() - 0.5) * 54;
      y += (rnd() - 0.5) * 54;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  dabs(g, w, h, ['#1a1d22', '#4f5761', '#6e7680', '#252930'], 700, 20);
}, 1, 1, true);

// Roughness map: worn tire lanes are slightly shinier so sunset light glides across track
const asphaltRough = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#d4d4d4';
  g.fillRect(0, 0, w, h);
  for (const laneX of [w * 0.27, w * 0.73]) {
    const gr = g.createLinearGradient(laneX - 42, 0, laneX + 42, 0);
    gr.addColorStop(0, 'rgba(212,212,212,0)');
    gr.addColorStop(0.5, 'rgba(92,92,92,0.85)');
    gr.addColorStop(1, 'rgba(212,212,212,0)');
    g.fillStyle = gr;
    g.fillRect(laneX - 42, 0, 84, h);
  }
  for (let i = 0; i < 2600; i++) {
    const v = 100 + Math.floor(rnd() * 140);
    g.globalAlpha = 0.2;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  g.globalAlpha = 1;
}, 1, 1, false);

const asphaltBump = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#808080';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6000; i++) {
    const v = 50 + Math.floor(rnd() * 165);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
}, 1, 1, false);

const dirtTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#8e6f46';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3800; i++) {
    g.globalAlpha = 0.15 + rnd() * 0.3;
    g.fillStyle = ['#6e502c', '#aa8859', '#b89c6a', '#563e22'][i % 4];
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 4, 1 + rnd() * 3);
  }
  g.globalAlpha = 1;
}, 8, 40, true);

const rockTex = canvasTex(512, 512, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#a08f80');
  gr.addColorStop(0.35, '#715c50');
  gr.addColorStop(1, '#4c3c33');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 14 + rnd() * 22) {
    g.globalAlpha = 0.18 + rnd() * 0.2;
    g.fillStyle = rnd() < 0.5 ? '#362a24' : '#b8a594';
    g.fillRect(0, y, w, 3 + rnd() * 7);
  }
  for (let i = 0; i < 70; i++) {
    g.globalAlpha = 0.22 + rnd() * 0.3;
    g.strokeStyle = i % 5 ? '#3b2e26' : '#c9b8a4';
    g.lineWidth = 2 + rnd() * 7;
    const x = rnd() * w;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + (rnd() - 0.5) * 60, h * 0.35, x + (rnd() - 0.5) * 90, h * 0.7, x + (rnd() - 0.5) * 130, h);
    g.stroke();
  }
  for (let i = 0; i < 2600; i++) {
    g.globalAlpha = 0.12 + rnd() * 0.25;
    g.fillStyle = ['#2a221c', '#bba893', '#7a6656'][i % 3];
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  g.globalAlpha = 1;
}, 3, 2, true);

const rockBump = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#808080';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 80; i++) {
    const v = rnd() < 0.5 ? 40 : 210;
    g.globalAlpha = 0.25;
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 2 + rnd() * 6;
    const x = rnd() * w;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (rnd() - 0.5) * 50, h);
    g.stroke();
  }
  g.globalAlpha = 1;
}, 3, 2, false);

// Soft radial puff texture for clouds, ash plumes, dust, and mist
function softPuffTex(r0, g0, b0, r1, g1, b1, warmRim = false) {
  return canvasTex(256, 256, (g, w, h) => {
    for (let i = 0; i < 26; i++) {
      const x = 68 + rnd() * 120;
      const y = 78 + rnd() * 100;
      const rad = 34 + rnd() * 54;
      const gr = g.createRadialGradient(x, y, 2, x, y, rad);
      const t = i % 2;
      gr.addColorStop(0, `rgba(${t ? r0 : r1},${t ? g0 : g1},${t ? b0 : b1},0.34)`);
      gr.addColorStop(1, `rgba(${r1},${g1},${b1},0)`);
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, rad, 0, 7);
      g.fill();
    }
    if (warmRim) {
      const rim = g.createRadialGradient(w*0.42, h*0.38, 8, w*0.5, h*0.5, w*0.5);
      rim.addColorStop(0, 'rgba(255,170,95,0.36)');
      rim.addColorStop(0.55, 'rgba(255,150,70,0.1)');
      rim.addColorStop(1, 'rgba(255,150,70,0)');
      g.fillStyle = rim;
      g.fillRect(0, 0, w, h);
    }
  }, 1, 1, true);
}

const cloudTex = softPuffTex(252, 238, 224, 168, 178, 198, true);
const ashTex = softPuffTex(150, 138, 126, 196, 182, 166, true);
const mistTex = softPuffTex(230, 185, 140, 195, 152, 118, false);
const contactShadowTex = canvasTex(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, 'rgba(8,6,5,0.68)');
  gr.addColorStop(0.55, 'rgba(10,8,6,0.34)');
  gr.addColorStop(1, 'rgba(10,8,6,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
}, 1, 1, true);

function textTex(txt, bg, fg, fs = 92, w = 1024, h = 192, sub = '') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 10;
    g.strokeRect(12, 12, w - 24, h - 24);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${fs}px Arial`;
    g.fillText(txt, w / 2, sub ? h / 2 - 26 : h / 2 + 4);
    if (sub) {
      g.font = `800 ${Math.round(fs * 0.42)}px Arial`;
      g.fillText(sub, w / 2, h / 2 + fs * 0.52);
    }
  });
}

// --- 5. GROUND + CALDERA FLOOR ---
const ground = mesh(
  new THREE.PlaneGeometry(380, 380),
  new THREE.MeshStandardMaterial({
    map: grassTex,
    bumpMap: grassBump,
    bumpScale: 0.14,
    color: 0x5d6242,   // V2 volcanic dust-olive, less flat green
    roughness: 0.96,
  }),
  0, -0.04, -62
);
ground.rotation.x = -Math.PI / 2;
ground.castShadow = false;

for (let i = 0; i < 26; i++) {
  const p = mesh(
    new THREE.CircleGeometry(3 + rnd() * 8, 18),
    new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.98, transparent: true, opacity: 0.52 }),
    -58 + rnd() * 116, 0.005, -12 - rnd() * 105
  );
  p.rotation.x = -Math.PI / 2;
  p.scale.y = 0.45 + rnd() * 0.4;
  p.castShadow = false;
}

// --- 6. VOLCANOES (SMOOTH NORMALS + BUMP + LAVA GLOW) ---
function mountain(x, z, r, h, tint, cap, lava = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);

  // Asymmetric multi-spur volcanic massif (breaks the simple cone silhouette)
  const geo = new THREE.ConeGeometry(r, h, 72, 22, true);
  const pa = geo.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const px = pa.getX(i), py = pa.getY(i), pz = pa.getZ(i);
    const a = Math.atan2(pz, px), f = (py + h / 2) / h;
    // Concave volcanic slope curve (wider apron at base, steep near summit)
    const concave = 1.0 + Math.pow(1.0 - f, 1.8) * 0.48;
    const spur = Math.sin(a * 3 + x * 0.13) * 0.16 * (1 - f * 0.65);
    const ridge = Math.abs(Math.sin(a * 6 + x)) * 0.12 * (1 - f * 0.35);
    const gully = Math.sin(a * 14 + py * 0.22) * 0.055;
    const micro = Math.sin(a * 27 - py * 0.48) * 0.022;
    const d = concave + spur + ridge + gully + micro;
    pa.setX(i, px * d);
    pa.setZ(i, pz * d);
    // Jagged asymmetrical caldera rim at summit
    if (f > 0.88) {
      pa.setY(i, py + Math.sin(a * 4 + x) * h * 0.042 + Math.cos(a * 7) * h * 0.02);
    }
  }
  geo.computeVertexNormals();

  // Flanking crag buttresses so silhouette reads as a real mountain massif
  for (let s = 0; s < 3; s++) {
    const ang = s * 2.1 + 0.4;
    const sg = new THREE.ConeGeometry(r * 0.46, h * (0.58 + (s % 2) * 0.14), 28, 10, true);
    const spa = sg.attributes.position;
    for (let i = 0; i < spa.count; i++) {
      const px = spa.getX(i), py = spa.getY(i), pz = spa.getZ(i);
      const a = Math.atan2(pz, px);
      const dd = 1 + Math.sin(a * 5 + s) * 0.18 + Math.cos(a * 11 + py * 0.3) * 0.08;
      spa.setX(i, px * dd);
      spa.setZ(i, pz * dd);
    }
    sg.computeVertexNormals();
    mesh(
      sg,
      new THREE.MeshStandardMaterial({ map: rockTex, bumpMap: rockBump, bumpScale: 0.7, color: tint, roughness: 0.96 }),
      Math.cos(ang) * r * 0.56, h * 0.27, Math.sin(ang) * r * 0.36, g
    );
  }

  mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: rockTex,
      bumpMap: rockBump,
      bumpScale: 0.65,
      color: tint,
      roughness: 0.94,
    }),
    0, h / 2, 0, g
  );

  mesh(
    new THREE.ConeGeometry(r * 0.24, h * 0.19, 36, 4, true),
    new THREE.MeshStandardMaterial({ map: rockTex, color: cap, roughness: 0.92 }),
    0, h * 0.885, 0, g
  );

  const craterMat = M(lava ? 0xff5a18 : 0x5d4d42, lava ? 0.45 : 0.85);
  craterMat.emissive = new THREE.Color(lava ? 0xff4200 : 0x000000);
  craterMat.emissiveIntensity = lava ? 1.8 : 0;
  mesh(new THREE.CylinderGeometry(r * 0.075, r * 0.13, h * 0.055, 22), craterMat, 0, h * 0.985, 0, g);

  if (lava) {
    // Crater atmospheric glow sprite
    const lavaGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softPuffTex(255, 130, 42, 210, 62, 18, false),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    lavaGlow.position.set(0, h * 1.03, 0);
    lavaGlow.scale.set(r * 0.62, r * 0.42, 1);
    g.add(lavaGlow);

    for (let i = 0; i < 3; i++) {
      const a = 0.7 + i * 0.55;
      const tr = mesh(
        new THREE.ConeGeometry(0.34, h * 0.36, 7),
        new THREE.MeshStandardMaterial({
          color: 0xb84a14,
          emissive: 0xcc3d00,
          emissiveIntensity: 0.85,   // V2 dull fissure glow, not neon
          roughness: 0.55,
        }),
        Math.sin(a) * r * 0.3, h * 0.72, Math.cos(a) * r * 0.3, g
      );
      tr.rotation.z = Math.sin(a) * 0.42;
      tr.rotation.x = -Math.cos(a) * 0.42;
    }
  }
  return g;
}

mountain(-13, -122, 54, 48, 0xcab6a4, 0xeadfd0, true);
mountain(60, -108, 40, 31, 0x7b9274, 0xcad8ca);
mountain(-74, -94, 44, 27, 0x7e9676, 0xc4d4c6);
mountain(10, -158, 76, 36, 0x99aab8, 0xe8edf2);

// Soft volumetric ash plume drifting right from crater
for (let i = 0; i < 32; i++) {
  const t = i / 31;
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: ashTex,
      color: i < 6 ? 0xe8dcc8 : 0xa89a8c,
      transparent: true,
      opacity: 0.4 - t * 0.2,
      depthWrite: false,
    })
  );
  spr.position.set(-13 + t * 34, 50 + Math.sin(t * 2.4) * 2.2 + t * 7, -122 + t * 14);
  spr.scale.set(11 + t * 17, 7 + t * 9, 1);
  scene.add(spr);
}

// Soft layered clouds catching golden sunset rim
for (const [x, y, z, s] of [
  [-48, 33, -100, 0.85],
  [38, 38, -114, 1.0],
  [68, 29, -84, 0.72],
  [-6, 42, -138, 1.1],
]) {
  for (let i = 0; i < 6; i++) {
    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      })
    );
    spr.position.set(x + (i * 5.2 - 12) * s, y + (rnd() - 0.3) * 3.0, z + (rnd() - 0.5) * 4);
    spr.scale.set((18 + rnd() * 11) * s, (8.5 + rnd() * 4.5) * s, 1);
    scene.add(spr);
  }
}

// --- 7. SUN GLOW + VOLUMETRIC GOD RAY SHAFTS ---
const glowTex = canvasTex(256, 256, (g) => {
  const gr = g.createRadialGradient(128, 128, 4, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,214,150,0.95)');
  gr.addColorStop(0.22, 'rgba(255,195,105,0.55)');
  gr.addColorStop(0.55, 'rgba(255,148,66,0.24)');
  gr.addColorStop(1, 'rgba(255,140,60,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
});
const sunSpr = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
);
sunSpr.position.copy(sunDirPos);
sunSpr.scale.setScalar(42);
sunSpr.material.opacity = 0.62;
scene.add(sunSpr);

// Lightweight additive fake volumetric god rays sweeping across track & gantry
const godRayMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uColor: { value: new THREE.Color(0xffb866) },
    uOpacity: { value: 0.085 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      float across = sin(vUv.x * 3.14159265);
      across = pow(across, 2.2);
      float along = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
      gl_FragColor = vec4(uColor, across * along * uOpacity);
    }
  `,
});

for (const [rx, ry, rz, rw, rh, rotZ] of [
  [-18, 12, -32, 18, 48, -0.58],
  [-4, 15, -48, 22, 56, -0.54],
  [10, 14, -68, 20, 52, -0.56],
]) {
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), godRayMat);
  shaft.position.set(rx, ry, rz);
  shaft.rotation.set(0.18, 0.22, rotZ);
  scene.add(shaft);
}

// Low-lying valley mist layers separating foreground, midground, and volcano
for (let i = 0; i < 16; i++) {
  const mist = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.18 + rnd() * 0.12,
      depthWrite: false,
    })
  );
  mist.position.set(-54 + rnd() * 108, 2.5 + rnd() * 3.8, -36 - rnd() * 76);
  mist.scale.set(28 + rnd() * 24, 7 + rnd() * 5, 1);
  scene.add(mist);
}

// --- 8. TRACK SPLINE + LAYERED RIBBONS ---
const pts = [
  new THREE.Vector3(9, 0, 24),
  new THREE.Vector3(4.5, 0, 7),
  new THREE.Vector3(-1.5, 0, -7),
  new THREE.Vector3(-6.5, 0, -23),
  new THREE.Vector3(-3.5, 0, -41),
  new THREE.Vector3(5, 0, -57),
  new THREE.Vector3(13, 0, -75),
  new THREE.Vector3(10, 0, -100),
];
const curve = new THREE.CatmullRomCurve3(pts);

function ribbon(width, y, mat, offset = 0, seg = 150) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const a = p.clone().addScaledVector(n, offset - width / 2);
    const b = p.clone().addScaledVector(n, offset + width / 2);
    pos.push(a.x, y, a.z, b.x, y, b.z);
    uv.push(0, t * 46, 1, t * 46);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const o = new THREE.Mesh(g, mat);
  o.receiveShadow = true;
  scene.add(o);
  return o;
}

ribbon(15.5, 0.012, new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.98 }));
ribbon(12.1, 0.03, M(0xe6dcc8, 0.92));
ribbon(
  11,
  0.055,
  new THREE.MeshStandardMaterial({
    map: asphaltTex,
    roughnessMap: asphaltRough,
    bumpMap: asphaltBump,
    bumpScale: 0.055,
    roughness: 0.95,
    metalness: 0.04,
  })
);
for (const off of [-2.7, 2.7]) {
  ribbon(1.15, 0.062, new THREE.MeshBasicMaterial({ color: 0x101318, transparent: true, opacity: 0.28, depthWrite: false }), off);
}
ribbon(0.34, 0.075, M(0xf0ece4, 0.58), -5.18);
ribbon(0.34, 0.075, M(0xf0ece4, 0.58), 5.18);
ribbon(0.3, 0.08, M(0xffcf3e, 0.5), 0);

// Kerbs, tires, cones, fence
for (let i = 0; i < 62; i++) {
  const t = i / 62, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  for (const side of [-1, 1]) {
    const q = p.clone().addScaledVector(n, side * 6.35);
    const b = mesh(new THREE.BoxGeometry(1.65, 0.44, 0.78), M(i % 2 ? 0xc83226 : 0xede6d8, 0.65), q.x, 0.23, q.z);
    b.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI / 2;
  }
  if (i % 3 === 0) {
    for (const side of [-1, 1]) {
      const q = p.clone().addScaledVector(n, side * 7.7);
      for (let k = 0; k < 3; k++) {
        const tire = mesh(new THREE.TorusGeometry(0.58, 0.22, 10, 20), M(k === 1 ? 0xd8d4cc : 0x1a1e24, 0.92), q.x, 0.27 + k * 0.42, q.z);
        tire.rotation.x = Math.PI / 2;
        tire.scale.set(1, 1, 0.72);   // V2 squashed matte rubber, not a plastic donut
      }
    }
  }
  if (i % 5 === 2) {
    const q = p.clone().addScaledVector(n, (i % 10 < 5 ? -1 : 1) * 6.9);
    mesh(new THREE.ConeGeometry(0.34, 0.82, 12), M(0xee6218, 0.52), q.x, 0.41, q.z);
    mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.2, 12), M(0xf0f0f0, 0.45), q.x, 0.46, q.z);
  }
}

for (let i = 0; i < 34; i++) {
  const t = 0.03 + i * 0.028, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, 9.6);
  mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.5, 6), M(0x9aa6b2, 0.34, 0.72), q.x, 0.75, q.z);
  if (i < 33) {
    const p2 = curve.getPoint(t + 0.028), t2 = curve.getTangent(t + 0.028);
    const n2 = new THREE.Vector3(-t2.z, 0, t2.x).normalize();
    const q2 = p2.clone().addScaledVector(n2, 9.6);
    const mid = q.clone().add(q2).multiplyScalar(0.5), len = q.distanceTo(q2);
    for (const y of [0.72, 1.28]) {
      const rail = mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 5), M(0xd7dee6, 0.28, 0.75), mid.x, y, mid.z);
      rail.rotation.z = Math.PI / 2;
      rail.rotation.y = -Math.atan2(q2.z - q.z, q2.x - q.x);
    }
  }
}

// --- 9. GANTRY + CHECKER + GLOWING LIGHTS ---
{
  const p = curve.getPoint(0.315), tan = curve.getTangent(0.315);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize(), ang = Math.atan2(tan.x, tan.z);
  for (const s of [-1, 1]) {
    const q = p.clone().addScaledVector(n, s * 6.7);
    mesh(new THREE.CylinderGeometry(0.24, 0.32, 7.8, 12), M(0x283646, 0.36, 0.62), q.x, 3.9, q.z);
    mesh(new THREE.BoxGeometry(1.1, 1.5, 1.1), M(0xc83226, 0.55), q.x, 0.75, q.z);
  }
  const ban = mesh(
    new THREE.BoxGeometry(14.2, 1.85, 0.3),
    new THREE.MeshStandardMaterial({ map: textTex('START / FINISH', '#12263d', '#ffd23e', 76), roughness: 0.48 }),
    p.x, 7.35, p.z
  );
  ban.rotation.y = ang;
  const greenHaloTex = softPuffTex(60, 255, 130, 20, 180, 70, false);
  for (let i = 0; i < 5; i++) {
    const q = p.clone().addScaledVector(n, -3.2 + i * 1.6);
    const on = i < 3;
    mesh(
      new THREE.SphereGeometry(0.24, 12, 9),
      new THREE.MeshStandardMaterial({
        color: on ? 0x4bff80 : 0x441a1a,
        emissive: on ? 0x22dd58 : 0x000000,
        emissiveIntensity: on ? 2.4 : 0,
      }),
      q.x, 6.25, q.z
    );
    if (on) {
      const hSpr = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: greenHaloTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      hSpr.position.set(q.x, 6.25, q.z);
      hSpr.scale.setScalar(1.85);
      scene.add(hSpr);
    }
  }
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 11; i++) {
      const q = p.clone().addScaledVector(n, -5.5 + i * 1.1).addScaledVector(tan, r * 1.15 - 0.6);
      const sq = mesh(new THREE.BoxGeometry(1.1, 0.07, 1.15), M((i + r) % 2 ? 0x101012 : 0xece8e0, 0.72), q.x, 0.1, q.z);
      sq.rotation.y = ang;
    }
  }
}

// --- 10. GRANDSTAND, PIT LANE, BILLBOARDS, MARSHAL ---
const crowdTex = canvasTex(1024, 256, (g, w, h) => {
  g.fillStyle = '#203d62';
  g.fillRect(0, 0, w, h);
  for (let r = 0; r < 7; r++) {
    for (let i = 0; i < 86; i++) {
      const x = 8 + i * 11.8 + (r % 2) * 5, y = 22 + r * 33;
      g.fillStyle = ['#e6be38', '#cf4134', '#dcdcdc', '#309ed8', '#df76a8', '#29a662', '#df7a1a'][(i + r * 3) % 7];
      g.fillRect(x - 4, y, 9, 15);
      g.fillStyle = ['#e0a782', '#bd8152', '#7e5235', '#e4bc96'][(i + r) % 4];
      g.beginPath();
      g.arc(x, y - 4, 4.6, 0, 7);
      g.fill();
    }
  }
});

{
  const g = new THREE.Group();
  g.position.set(-31, 0, -21);
  g.rotation.y = 1.02;
  g.scale.setScalar(1.3);
  scene.add(g);
  mesh(new THREE.BoxGeometry(23, 1.1, 8.5), M(0x74808c, 0.88), 0, 0.55, 0, g);
  for (let r = 0; r < 5; r++) {
    mesh(new THREE.BoxGeometry(22, 1.35, 1.7), new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.96 }), 0, 1.75 + r * 1.32, -3 + r * 1.62, g);
  }
  mesh(new THREE.BoxGeometry(23.5, 0.4, 9.6), M(0xb82920, 0.45, 0.08), 0, 8.9, 0.4, g).rotation.x = 0.13;
  mesh(new THREE.BoxGeometry(23.5, 0.28, 9.6), M(0xeae6de, 0.55), 0, 8.62, 0.4, g).rotation.x = 0.13;
  for (const x of [-10.8, -3.6, 3.6, 10.8]) {
    mesh(new THREE.CylinderGeometry(0.2, 0.2, 8.6, 8), M(0x2f3b4a, 0.36, 0.6), x, 4.3, 3.6, g);
  }
  mesh(new THREE.BoxGeometry(17, 1.7, 0.24), new THREE.MeshStandardMaterial({ map: textTex('GRANDSTAND', '#f2eee6', '#b82920', 62), roughness: 0.5 }), 0, 6.85, 4.55, g);
  for (let i = 0; i < 7; i++) {
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.4, 6), M(0xd8dde2, 0.32, 0.65), -10 + i * 3.35, 10.4, 0.4, g);
    const f = mesh(new THREE.PlaneGeometry(1.7, 0.95, 6, 1), new THREE.MeshStandardMaterial({ color: [0xc83226, 0xeec236, 0x1a88c8, 0x26a862][i % 4], side: THREE.DoubleSide, roughness: 0.78 }), -10 + i * 3.35 + 0.85, 11.55, 0.4, g);
    const pa = f.geometry.attributes.position;
    for (let v = 0; v < pa.count; v++) pa.setZ(v, Math.sin(pa.getX(v) * 2.6) * 0.17);
    f.geometry.computeVertexNormals();
  }
}

{
  const g = new THREE.Group();
  g.position.set(29, 0, -58);
  g.rotation.y = -0.62;
  scene.add(g);
  mesh(new THREE.BoxGeometry(19, 5.2, 6), M(0xdad2c4, 0.86), 0, 2.6, 0, g);
  mesh(new THREE.BoxGeometry(20, 0.45, 7), M(0x203a54, 0.48, 0.15), 0, 5.45, 0, g);
  for (let i = 0; i < 5; i++) {
    mesh(new THREE.BoxGeometry(2.9, 3.4, 0.18), M([0xc83226, 0x1a88c8, 0x26a862, 0xe47a1a, 0x6a24c4][i], 0.5), -7.2 + i * 3.6, 1.9, 3.05, g);
    mesh(new THREE.BoxGeometry(2.9, 0.5, 0.2), M(0xeeeae2, 0.55), -7.2 + i * 3.6, 3.85, 3.05, g);
  }
  mesh(new THREE.BoxGeometry(13, 1.45, 0.22), new THREE.MeshStandardMaterial({ map: textTex('PIT LANE', '#12263d', '#ffffff', 96), roughness: 0.5 }), 0, 6.35, 2.6, g);
  for (let i = 0; i < 3; i++) {
    const tx = -8 + i * 7.5;
    mesh(new THREE.ConeGeometry(2.5, 2.2, 4), M([0xeae6de, 0xeec236, 0xeae6de][i], 0.82), tx, 3.4, 7.5, g).rotation.y = Math.PI / 4;
    mesh(new THREE.BoxGeometry(3.4, 2.3, 3.4), M(0xe2dac8, 0.88), tx, 1.15, 7.5, g);
  }
}

function billboard(t, side, txt, sub, bg, fg) {
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, side * 13.5), g = new THREE.Group();
  g.position.set(q.x, 0, q.z);
  g.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI;
  scene.add(g);
  for (const x of [-2.6, 2.6]) mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.6, 8), M(0x3a4654, 0.4, 0.55), x, 1.8, 0, g);
  mesh(new THREE.BoxGeometry(6.2, 2.05, 0.24), new THREE.MeshStandardMaterial({ map: textTex(txt, bg, fg, 118, 1024, 340, sub), roughness: 0.5 }), 0, 4.05, 0, g);
}
billboard(0.36, 1, 'TURBO!', 'ITEM CRATES AHEAD', '#5a18a8', '#ffffff');
billboard(0.48, -1, 'MERAPI GP', 'ASH ZONE · LAP 3', '#b82920', '#ffd23e');
billboard(0.62, 1, '12 KARTS', '3 LAPS · 14 CRATES', '#12263d', '#7dffb0');

{
  const p = curve.getPoint(0.24), tan = curve.getTangent(0.24);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, -9.3), g = new THREE.Group();
  g.position.set(q.x, 0, q.z);
  g.rotation.y = 0.7;
  scene.add(g);
  mesh(new THREE.BoxGeometry(2.2, 2.5, 2.2), M(0xe07818, 0.68), 0, 1.25, 0, g);
  mesh(new THREE.ConeGeometry(1.9, 1.1, 4), M(0x203a54, 0.55), 0, 3.05, 0, g).rotation.y = Math.PI / 4;
  mesh(new THREE.CapsuleGeometry(0.34, 0.6, 5, 10), M(0xea6018, 0.68), 1.7, 1.15, 0.8, g);
  mesh(new THREE.SphereGeometry(0.34, 12, 9), M(0xbc8254, 0.6), 1.7, 2.05, 0.8, g);
  mesh(new THREE.SphereGeometry(0.38, 12, 8, 0, 7, 0, 1.9), M(0xeec236, 0.35, 0.1), 1.7, 2.14, 0.8, g);
  const arm = mesh(new THREE.CapsuleGeometry(0.12, 0.62, 4, 8), M(0xea6018, 0.68), 2.25, 1.75, 0.8, g);
  arm.rotation.z = -1.1;
  mesh(new THREE.PlaneGeometry(1.15, 0.75), new THREE.MeshStandardMaterial({ color: 0x2ec862, side: THREE.DoubleSide }), 2.85, 2.35, 0.8, g);
}

// --- 11. TREES, BUSHES, ROCKS (SMOOTH SHADED + ORGANIC) ---
function tree(x, z, s, pine) {
  // V2: asymmetric volcanic pine — slim leaning trunk, irregular tiered
  // branch skirts (jittered flattened cones, offset per tier, flat-shaded
  // dark greens). No stacked green balls/cones reading as stock assets.
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rnd() * 6.3;
  g.rotation.z = (rnd() - 0.5) * 0.09;          // wind lean
  scene.add(g);
  const trunk = mesh(new THREE.CylinderGeometry(0.09 * s, 0.2 * s, 2.6 * s, 6), M(0x4a3018, 0.97), 0, 1.3 * s, 0, g);
  trunk.rotation.z = (rnd() - 0.5) * 0.14;
  const greens = [0x12331b, 0x184023, 0x1e4d28, 0x0e2a15, 0x26552a];
  const tiers = pine ? 7 : 5;
  for (let k = 0; k < tiers; k++) {
    const f = k / tiers;
    const r = (1.75 - f * 1.25) * s * (0.88 + rnd() * 0.3);
    const geo = new THREE.ConeGeometry(r, 0.62 * s, 9, 1);
    const pa = geo.attributes.position;
    for (let v = 0; v < pa.count; v++) {          // irregular skirt edge
      const vx = pa.getX(v), vz = pa.getZ(v);
      if (Math.abs(vx) + Math.abs(vz) > 0.01) {
        const j = 0.82 + rnd() * 0.42;
        pa.setX(v, vx * j);
        pa.setZ(v, vz * (0.82 + rnd() * 0.42));
        pa.setY(v, pa.getY(v) - rnd() * 0.22 * s);   // drooping branch tips
      }
    }
    geo.computeVertexNormals();
    const mat = M(greens[(k + (pine ? 0 : 2)) % greens.length], 0.94);
    mat.flatShading = true;
    const c = mesh(geo, mat, (rnd() - 0.5) * 0.55 * s, (2.0 + k * 0.78) * s, (rnd() - 0.5) * 0.55 * s, g);
    c.scale.set(1, 1, 0.74 + rnd() * 0.2);          // elliptical, never a round blob
    c.rotation.y = rnd() * 6.3;
    // one bare branch stub poking out per lower tier
    if (k < 3) {
      const br = mesh(new THREE.CylinderGeometry(0.03 * s, 0.06 * s, 1.1 * s, 5), M(0x3f2714, 0.98),
        (rnd() - 0.5) * 1.6 * s, (1.8 + k * 0.78) * s, (rnd() - 0.5) * 1.6 * s, g);
      br.rotation.z = 0.9 + rnd() * 0.7;
      br.rotation.y = rnd() * 6.3;
    }
  }
}

for (let i = 0; i < 52; i++) {
  const t = rnd(), p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const side = rnd() < 0.5 ? -1 : 1, q = p.clone().addScaledVector(n, side * (12 + rnd() * 26));
  if (q.z > -1 || (q.x > 9 && q.z > -44) || (q.x > -52 && q.x < -12 && q.z > -46 && q.z < -8)) continue;
  tree(q.x, q.z, 0.95 + rnd() * 1.35, rnd() < 0.3);
}
for (let i = 0; i < 70; i++) {
  const t = rnd(), p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (rnd() < 0.5 ? -1 : 1) * (8.6 + rnd() * 17));
  if (q.z > 0) continue;
  if (rnd() < 0.55) {
    // V2 shrub: three offset flattened skirts, no green ball
    for (let k = 0; k < 3; k++) {
      const bmat = M([0x1c4a26, 0x265c30, 0x173d20][(i + k) % 3], 0.94);
      bmat.flatShading = true;
      const b = mesh(new THREE.ConeGeometry(0.55 + rnd() * 0.4, 0.55, 8), bmat,
        q.x + (rnd() - 0.5) * 0.7, 0.3 + k * 0.22, q.z + (rnd() - 0.5) * 0.7);
      b.scale.set(1, 1, 0.75);
      b.rotation.y = rnd() * 6.3;
    }
  } else {
    const r = mesh(
      new THREE.IcosahedronGeometry(0.3 + rnd() * 0.6, 1),
      new THREE.MeshStandardMaterial({ map: rockTex, bumpMap: rockBump, bumpScale: 0.25, color: 0x8a7a68, roughness: 0.94 }),
      q.x, 0.26, q.z
    );
    r.scale.y = 0.62;
    r.rotation.y = rnd() * 3;
  }
}
for (let i = 0; i < 160; i++) {
  const t = rnd(), p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (rnd() < 0.5 ? -1 : 1) * (7.6 + rnd() * 13));
  if (q.z > 2) continue;
  mesh(new THREE.ConeGeometry(0.13, 0.38 + rnd() * 0.3, 5), M(i % 7 ? 0x457c32 : 0xeac23a, 0.94), q.x, 0.28, q.z).castShadow = false;
}

// V2 aerial ground detail: 14 basalt clusters along the track edges as one
// InstancedMesh (flat-shaded dark rock, per-instance tint), so the high
// vista shot reads as volcanic terrain instead of a flat green-brown floor.
{
  const COUNT = 14 * 6;
  const rockGeo = new THREE.DodecahedronGeometry(0.62, 0);
  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.96, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, COUNT);
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler();
  const col = new THREE.Color();
  let idx = 0;
  for (let c = 0; c < 14; c++) {
    const t = 0.04 + c * 0.068, p = curve.getPoint(t), tan = curve.getTangent(t);
    const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = c % 2 ? 1 : -1;
    const base = p.clone().addScaledVector(n, side * (10.5 + rnd() * 7));
    for (let k = 0; k < 6; k++) {
      const sc = 0.45 + rnd() * 1.15;
      eu.set(rnd() * 0.6, rnd() * 6.3, rnd() * 0.6);
      qt.setFromEuler(eu);
      m4.compose(
        new THREE.Vector3(base.x + (rnd() - 0.5) * 3.4, sc * 0.32, base.z + (rnd() - 0.5) * 3.4),
        qt,
        new THREE.Vector3(sc, sc * (0.55 + rnd() * 0.4), sc)
      );
      rocks.setMatrixAt(idx, m4);
      col.setHSL(0.07 + rnd() * 0.03, 0.12 + rnd() * 0.14, 0.2 + rnd() * 0.16);
      rocks.setColorAt(idx, col);
      idx++;
    }
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);
  // Grey ash-dust patches breaking up the ground plane from above.
  for (let i = 0; i < 20; i++) {
    const p = mesh(
      new THREE.CircleGeometry(2.5 + rnd() * 6, 16),
      new THREE.MeshStandardMaterial({ color: 0x8a7f70, roughness: 0.98, transparent: true, opacity: 0.34 }),
      -56 + rnd() * 112, 0.008, -8 - rnd() * 100
    );
    p.rotation.x = -Math.PI / 2;
    p.scale.y = 0.4 + rnd() * 0.45;
    p.castShadow = false;
  }
}

const flagCols = [0xc83226, 0xeec236, 0x1a88c8, 0x26a862, 0xe06da0];
for (let i = 0; i < 16; i++) {
  const t = 0.05 + i * 0.058, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (i % 2 ? 1 : -1) * 9.1);
  mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.6, 6), M(0xd8dde2, 0.34, 0.65), q.x, 2.8, q.z);
  const f = mesh(new THREE.PlaneGeometry(1.7, 0.95, 6, 1), new THREE.MeshStandardMaterial({ color: flagCols[i % 5], side: THREE.DoubleSide, roughness: 0.78 }), q.x + tan.x * 0.85, 4.95, q.z + tan.z * 0.85);
  f.rotation.y = Math.atan2(-tan.z, tan.x);
  const pa = f.geometry.attributes.position;
  for (let v = 0; v < pa.count; v++) pa.setZ(v, Math.sin(pa.getX(v) * 2.5) * 0.18);
  f.geometry.computeVertexNormals();
}

// --- 12. ITEM CRATES WITH VOLUMETRIC ADDITIVE HALO ---
// Gameplay reads this list: each crate knows its curve position t and lane offset so the
// race system can detect pickups, hide taken crates and respawn them on the next lap.
const crates = [];
const crateTex = textTex('?', '#7a2be0', '#ffffff', 170, 256, 256);
const crateHaloTex = softPuffTex(195, 120, 255, 122, 43, 224, false);
for (const [tt, count, spread] of [
  [0.385, 5, 2.05],
  [0.545, 5, 2.05],
  [0.7, 4, 2.2],
]) {
  const p = curve.getPoint(tt), tan = curve.getTangent(tt);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  for (let i = 0; i < count; i++) {
    const q = p.clone().addScaledVector(n, (i - (count - 1) / 2) * spread);
    const crate = mesh(
      new THREE.BoxGeometry(1.2, 1.2, 1.2),
      new THREE.MeshStandardMaterial({
        map: crateTex,
        emissive: 0x7a2be0,
        emissiveIntensity: 0.58,   // V2 -45%: item reads, hero keeps focus
        roughness: 0.45,
        metalness: 0.1,
      }),
      q.x, 1.08, q.z
    );
    crate.rotation.y = i * 0.45 + tt * 4;
    crate.rotation.x = 0.16;

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: crateHaloTex,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.position.set(q.x, 1.08, q.z);
    halo.scale.setScalar(2.9);
    scene.add(halo);

    const ring = mesh(
      new THREE.TorusGeometry(0.78, 0.07, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xd9b3ff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
      q.x, 0.16, q.z
    );
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    crates.push({ mesh: crate, halo, ring, t: tt, lane: (i - (count - 1) / 2) * spread, active: true, respawnAt: 0 });
  }
}

// --- 13. VOLUMETRIC ASH FRONT (SOFT SPRITES INSTEAD OF SOLID BALLS) ---
for (let i = 0; i < 42; i++) {
  const x = 4 + i * 1.15 + (rnd() - 0.5) * 2.5;
  const z = -58 - Math.abs(i - 20) * 0.65 + (rnd() - 0.5) * 4;
  const h = 4.5 + Math.sin((i / 41) * Math.PI) * 14.5 + rnd() * 3.8;
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: ashTex,
      color: [0x9a8a76, 0xaa9982, 0x8d7d68, 0xb5a48c][i % 4],
      transparent: true,
      opacity: 0.14 + rnd() * 0.08,
      depthWrite: false,
    })
  );
  spr.position.set(x, h + 7, z - 10);
  spr.scale.set(13 + rnd() * 8, 7 + rnd() * 5, 1);
  scene.add(spr);
}

for (let i = 0; i < 20; i++) {
  const p = curve.getPoint(0.66 + rnd() * 0.2), tan = curve.getTangent(0.7);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (rnd() - 0.5) * 10);
  const drift = mesh(new THREE.SphereGeometry(0.8 + rnd() * 1.5, 12, 8), M(0xada08c, 0.98), q.x, 0.12, q.z);
  drift.scale.y = 0.22;
  drift.castShadow = false;
}

{
  const N = 1100, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = -18 + rnd() * 68;
    pos[i * 3 + 1] = rnd() * 18;
    pos[i * 3 + 2] = -96 + rnd() * 62;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xebd9be, size: 0.24, transparent: true, opacity: 0.85, depthWrite: false })));
}

// --- 14. CHAMPION-GRADE VOLUMETRIC KART & DRIVER BUILDER ---
// Procedural carbon fiber, tire tread, and nomex suit weave maps (zero external assets)
const carbonTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#181b20';
  g.fillRect(0, 0, w, h);
  const s = 8;
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) {
      const diag = ((x + y) / s) % 2 === 0;
      const gr = g.createLinearGradient(x, y, x + s, y + s);
      gr.addColorStop(0, diag ? '#2b3038' : '#121519');
      gr.addColorStop(1, diag ? '#14171c' : '#262b33');
      g.fillStyle = gr;
      g.fillRect(x, y, s, s);
    }
  }
}, 4, 4, true);

const carbonBump = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#606060';
  g.fillRect(0, 0, w, h);
  const s = 8;
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) {
      g.fillStyle = ((x + y) / s) % 2 === 0 ? '#c8c8c8' : '#3a3a3a';
      g.fillRect(x + 1, y + 1, s - 2, s - 2);
    }
  }
}, 4, 4, false);

const treadBump = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#303030';
  g.fillRect(0, 0, w, h);
  // Diagonal racing tread blocks + center groove
  g.fillStyle = '#d8d8d8';
  for (let y = 0; y < h; y += 24) {
    g.fillRect(10, y + 3, 98, 16);
    g.fillRect(148, y + 12, 98, 16);
  }
  g.strokeStyle = '#181818';
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(w / 2, 0);
  g.lineTo(w / 2, h);
  g.stroke();
}, 2, 6, false);

const suitBump = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#7c7c7c';
  g.fillRect(0, 0, w, h);
  // Quilted racing suit weave
  g.strokeStyle = '#3c3c3c';
  g.lineWidth = 2;
  for (let i = -h; i < w + h; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + h, h);
    g.stroke();
    g.beginPath();
    g.moveTo(i, h);
    g.lineTo(i + h, 0);
    g.stroke();
  }
  for (let i = 0; i < 600; i++) {
    const v = 100 + Math.floor(rnd() * 60);
    g.fillStyle = `rgba(${v},${v},${v},0.3)`;
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
}, 2, 2, false);

// Sculpted panel normal/ao shading tint for bodywork
const paintDetailTex = canvasTex(256, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.55, '#efefef');
  gr.addColorStop(1, '#c4c0ba');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  // Subtle racing micro-scratches & panel seam
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.lineWidth = 3;
  g.strokeRect(18, 18, w - 36, h - 36);
  g.globalAlpha = 0.08;
  for (let i = 0; i < 180; i++) {
    g.strokeStyle = i % 2 ? '#ffffff' : '#000000';
    g.lineWidth = 1;
    const x = rnd() * w, y = rnd() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 8 + rnd() * 24, y + (rnd() - 0.5) * 4);
    g.stroke();
  }
  g.globalAlpha = 1;
}, 1, 1, true);

// Inject crisp golden grazing Fresnel rim + subtle vertical ground-bounce AO
function addVolumetricRim(mat, rimHex = 0xffba73, power = 2.6, strength = 0.42) {
  const rimCol = new THREE.Color(rimHex);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimPower = { value: power };
    shader.uniforms.uRimStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosRim;\nvarying vec3 vWorldNormRim;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWorldPosRim = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormRim = normalize(mat3(modelMatrix) * objectNormal);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\nvarying vec3 vWorldPosRim;\nvarying vec3 vWorldNormRim;'
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirRim = normalize(cameraPosition - vWorldPosRim);
         float fres = pow(1.0 - clamp(abs(dot(normalize(vWorldNormRim), viewDirRim)), 0.0, 1.0), uRimPower);
         // Stronger rim on top/sun-facing edges, softer underneath for realistic volume
         float upMask = smoothstep(-0.35, 0.75, normalize(vWorldNormRim).y);
         gl_FragColor.rgb += uRimColor * fres * (0.35 + 0.65 * upMask) * uRimStrength;
         #include <dithering_fragment>`
      );
  };
  return mat;
}

// Beveled rounded rectangle shape helper for sculpted aero panels
function roundedBoxGeo(w, h, depth, r = 0.08, bevel = 0.03) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  g.center();
  return g;
}

function kart(body, accent, helmet, num, lookBack = false) {
  const g = new THREE.Group();

  // Layered soft contact shadow + tight dark underbody occlusion
  const csOuter = new THREE.Mesh(
    new THREE.PlaneGeometry(4.0, 5.5),
    new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, opacity: 0.72, depthWrite: false })
  );
  csOuter.rotation.x = -Math.PI / 2;
  csOuter.position.set(0, 0.082, 0.06);
  g.add(csOuter);

  const csCore = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 3.6),
    new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, opacity: 0.94, depthWrite: false })
  );
  csCore.rotation.x = -Math.PI / 2;
  csCore.position.set(0, 0.088, 0.02);
  g.add(csCore);

  // Champion-grade PBR materials with Fresnel rim + micro texture
  const paint = addVolumetricRim(
    new THREE.MeshPhysicalMaterial({
      color: body,
      map: paintDetailTex,
      roughness: 0.22,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    }),
    0xffc278, 2.5, lookBack ? 0.55 : 0.36
  );

  const acc = addVolumetricRim(
    new THREE.MeshPhysicalMaterial({
      color: accent,
      map: paintDetailTex,
      roughness: 0.28,
      metalness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
    }),
    0xffb86c, 2.7, lookBack ? 0.42 : 0.28
  );

  const carbon = new THREE.MeshPhysicalMaterial({
    map: carbonTex,
    bumpMap: carbonBump,
    bumpScale: 0.018,
    roughness: 0.38,
    metalness: 0.22,
    clearcoat: 0.45,
    clearcoatRoughness: 0.3,
  });

  const tireRubber = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    bumpMap: treadBump,
    bumpScale: 0.032,
    roughness: 0.9,
    metalness: 0.05,
  });

  const darkMetal = M(0x1e232a, 0.48, 0.72);
  const chrome = M(0xdce4ec, 0.12, 0.95);
  const brakeDiscMat = M(0x7c858e, 0.3, 0.88);
  const caliperMat = M(0xd83226, 0.32, 0.35);

  // Carbon chassis floor + beveled front splitter
  mesh(roundedBoxGeo(1.68, 0.14, 2.9, 0.16, 0.025), carbon, 0, 0.36, 0.0, g);
  const splitter = mesh(roundedBoxGeo(1.94, 0.1, 0.62, 0.14, 0.025), carbon, 0, 0.3, -1.56, g);
  splitter.rotation.x = 0.08;
  // Front bumper lip + aero canards
  const frontBumper = mesh(roundedBoxGeo(1.86, 0.26, 0.44, 0.12, 0.045), acc, 0, 0.46, -1.52, g);
  frontBumper.rotation.x = 0.2;
  for (const s of [-1, 1]) {
    const canard = mesh(roundedBoxGeo(0.28, 0.06, 0.38, 0.04, 0.012), carbon, s * 0.94, 0.48, -1.36, g);
    canard.rotation.z = s * -0.25;
  }

  // Sculpted beveled nose cone + air intake recess
  const noseMain = mesh(roundedBoxGeo(1.22, 0.46, 1.56, 0.24, 0.09), paint, 0, 0.64, -0.96, g);
  noseMain.rotation.x = 0.16;
  const noseCrest = mesh(new THREE.CapsuleGeometry(0.32, 1.05, 8, 16), paint, 0, 0.78, -0.92, g);
  noseCrest.rotation.x = Math.PI / 2 + 0.12;
  noseCrest.scale.set(1.2, 0.56, 1);
  // Racing stripe + dark recessed nose vent
  mesh(roundedBoxGeo(0.38, 0.06, 1.38, 0.04, 0.015), M(0xf0ece4, 0.26), 0, 0.95, -0.92, g).rotation.x = 0.14;
  mesh(roundedBoxGeo(0.7, 0.14, 0.08, 0.05, 0.01), darkMetal, 0, 0.56, -1.72, g).rotation.x = 0.14;

  // Main monocoque tub with side bolsters
  const tub = mesh(roundedBoxGeo(1.44, 0.56, 1.62, 0.28, 0.09), paint, 0, 0.72, 0.38, g);
  tub.scale.set(1.06, 0.88, 1.0);
  // Sculpted sidepods with recessed air intake & vertical cooling louvers
  for (const s of [-1, 1]) {
    const pod = mesh(roundedBoxGeo(0.56, 0.42, 1.48, 0.16, 0.06), acc, s * 0.92, 0.58, 0.26, g);
    pod.rotation.y = s * -0.05;
    // Dark recessed intake mouth
    mesh(roundedBoxGeo(0.38, 0.24, 0.1, 0.05, 0.01), darkMetal, s * 0.92, 0.58, -0.49, g);
    // Side intake rim trim
    mesh(new THREE.BoxGeometry(0.06, 0.28, 1.18), M(0xf0ece4, 0.3), s * 1.24, 0.62, 0.28, g);
    // Cooling louver fins
    for (let k = 0; k < 3; k++) {
      const fin = mesh(new THREE.BoxGeometry(0.18, 0.04, 0.32), carbon, s * 1.14, 0.68 - k * 0.08, 0.12 + k * 0.28, g);
      fin.rotation.x = 0.35;
    }
    // Exposed metallic front suspension wishbones
    for (const yOff of [0.38, 0.5]) {
      const armF = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.72, 8), darkMetal, s * 0.68, yOff, -0.96, g);
      armF.rotation.z = Math.PI / 2;
      armF.rotation.y = s * 0.22;
    }
    // Rear coilover shock absorber detail
    const shock = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.54, 8), caliperMat, s * 0.66, 0.78, 0.96, g);
    shock.rotation.z = s * 0.32;
  }

  // Bucket seat + carbon headrest + roll hoop
  mesh(roundedBoxGeo(1.02, 1.18, 0.24, 0.16, 0.04), carbon, 0, 1.15, 0.98, g).rotation.x = -0.28;
  mesh(roundedBoxGeo(0.84, 0.44, 0.18, 0.12, 0.03), acc, 0, 1.62, 1.1, g).rotation.x = -0.28;
  const rollHoop = mesh(new THREE.TorusGeometry(0.42, 0.065, 10, 22, Math.PI), chrome, 0, 1.66, 1.16, g);
  rollHoop.rotation.x = -0.18;

  // Exposed rear engine block + heat sink fins + dual struts
  mesh(roundedBoxGeo(0.76, 0.52, 0.68, 0.08, 0.025), darkMetal, 0, 0.68, 1.24, g);
  for (let k = 0; k < 4; k++) {
    mesh(new THREE.BoxGeometry(0.82, 0.03, 0.5), chrome, 0, 0.58 + k * 0.08, 1.26, g);
  }
  for (const s of [-1, 1]) {
    mesh(roundedBoxGeo(0.11, 0.76, 0.26, 0.03, 0.01), carbon, s * 0.62, 1.1, 1.44, g).rotation.x = -0.12;
  }

  // Sculpted bi-plane rear wing with carbon endplates
  const wing = mesh(roundedBoxGeo(2.08, 0.11, 0.64, 0.05, 0.02), paint, 0, 1.5, 1.54, g);
  wing.rotation.x = 0.2;
  mesh(roundedBoxGeo(2.04, 0.07, 0.28, 0.03, 0.01), carbon, 0, 1.72, 1.68, g).rotation.x = 0.34;
  for (const s of [-1, 1]) {
    mesh(roundedBoxGeo(0.08, 0.58, 0.76, 0.08, 0.015), carbon, s * 1.04, 1.46, 1.54, g);
  }
  mesh(new THREE.BoxGeometry(1.12, 0.06, 0.32), M(0xf0ece4, 0.3), 0, 1.58, 1.56, g).rotation.x = 0.2;

  // Treaded beveled wheels + alloy spokes + visible brake discs & red calipers
  for (const [x, z, r] of [
    [-0.98, -0.98, 0.44],
    [0.98, -0.98, 0.44],
    [-1.06, 0.98, 0.54],
    [1.06, 0.98, 0.54],
  ]) {
    const outSign = x < 0 ? -1 : 1;
    // Main tread cylinder
    const w = mesh(new THREE.CylinderGeometry(r, r, 0.42, 32), tireRubber, x, r, z, g);
    w.rotation.z = Math.PI / 2;
    // Rounded tire sidewall shoulders so silhouette isn't a sharp tin can
    for (const sideOff of [-0.17, 0.17]) {
      const sh = mesh(new THREE.TorusGeometry(r * 0.84, r * 0.16, 12, 28), tireRubber, x + sideOff, r, z, g);
      sh.rotation.y = Math.PI / 2;
    }
    // Outer rim lip (shiny machined alloy)
    const rimLip = mesh(new THREE.TorusGeometry(r * 0.62, 0.055, 10, 28), chrome, x + outSign * 0.22, r, z, g);
    rimLip.rotation.y = Math.PI / 2;
    // Recessed wheel barrel
    const barrel = mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.36, 22), darkMetal, x + outSign * 0.02, r, z, g);
    barrel.rotation.z = Math.PI / 2;
    // Metallic brake rotor & red caliper peeking behind spokes
    const disc = mesh(new THREE.CylinderGeometry(r * 0.44, r * 0.44, 0.06, 20), brakeDiscMat, x + outSign * 0.09, r, z, g);
    disc.rotation.z = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.11, r * 0.24, r * 0.22), caliperMat, x + outSign * 0.12, r + r * 0.26, z - r * 0.16, g);
    // 5 sculpted alloy spokes + center lock nut
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const spoke = mesh(new THREE.BoxGeometry(0.055, r * 0.52, 0.09), acc, x + outSign * 0.19, r + Math.sin(a) * r * 0.28, z + Math.cos(a) * r * 0.28, g);
      spoke.rotation.x = -a + Math.PI / 2;
    }
    const nut = mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 8), chrome, x + outSign * 0.24, r, z, g);
    nut.rotation.z = Math.PI / 2;
  }

  // Dual chrome exhausts + heat-blued tips + volumetric flame core
  const flameHaloTex = softPuffTex(255, 195, 95, 255, 98, 28, false);
  for (const s of [-1, 1]) {
    mesh(new THREE.CylinderGeometry(0.115, 0.155, 0.66, 14), chrome, s * 0.36, 0.64, 1.58, g).rotation.x = Math.PI / 2;
    // Dark inner bore
    mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.08, 12), M(0x0d0e10, 0.9), s * 0.36, 0.64, 1.9, g).rotation.x = Math.PI / 2;
    const flameLen = lookBack ? 0.66 : 0.48;
    const flameRad = lookBack ? 0.085 : 0.068;
    // Tight sculpted afterburner plume (keeps rear wing & tires completely clean)
    const fl = mesh(
      new THREE.ConeGeometry(flameRad, flameLen, 12),
      new THREE.MeshBasicMaterial({ color: 0xff6e18, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }),
      s * 0.36, 0.64, 1.92 + flameLen * 0.45, g
    );
    fl.rotation.x = Math.PI / 2;
    fl.castShadow = false;
    // Crisp slender blue-cyan inner jet core
    const fl2 = mesh(
      new THREE.ConeGeometry(flameRad * 0.48, flameLen * 0.82, 10),
      new THREE.MeshBasicMaterial({ color: 0x9ad8ff, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }),
      s * 0.36, 0.64, 1.92 + flameLen * 0.36, g
    );
    fl2.rotation.x = Math.PI / 2;
    fl2.castShadow = false;
    const flHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flameHaloTex, transparent: true, opacity: lookBack ? 0.36 : 0.24, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    flHalo.position.set(s * 0.36, 0.64, 2.08);
    flHalo.scale.setScalar(lookBack ? 1.05 : 0.78);
    g.add(flHalo);
  }

  // Sculpted Racing Suit with Fabric Sheen + Weave Bump + Fresnel Rim
  const suit = addVolumetricRim(
    new THREE.MeshPhysicalMaterial({
      color: accent,
      bumpMap: suitBump,
      bumpScale: 0.024,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.68,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color(0xffd6ad),
    }),
    0xffc478, 2.8, lookBack ? 0.48 : 0.28
  );

  const skin = addVolumetricRim(
    new THREE.MeshPhysicalMaterial({
      color: 0xd99a6c,
      roughness: 0.46,
      metalness: 0.0,
      sheen: 0.25,
      sheenColor: new THREE.Color(0xffb48a),
    }),
    0xffbe80, 2.6, lookBack ? 0.36 : 0.18
  );

  // Sculpted chest/torso + harness straps + collar brace (HANS feel)
  const torso = mesh(new THREE.CapsuleGeometry(0.49, 0.58, 10, 18), suit, 0, 1.46, 0.56, g);
  torso.rotation.x = 0.26;
  torso.scale.set(1.12, 1, 0.84);
  mesh(roundedBoxGeo(0.62, 0.68, 0.14, 0.12, 0.03), M(0xeeeae2, 0.72), 0, 1.52, 0.16, g).rotation.x = 0.26;
  mesh(roundedBoxGeo(0.64, 0.18, 0.16, 0.06, 0.02), paint, 0, 1.72, 0.13, g).rotation.x = 0.26;
  // Racing harness shoulder straps
  for (const s of [-1, 1]) {
    const strapH = mesh(new THREE.BoxGeometry(0.11, 0.62, 0.06), M(0x181b20, 0.6), s * 0.2, 1.58, 0.1, g);
    strapH.rotation.x = 0.26;
    strapH.rotation.z = s * -0.14;
  }
  const belt = mesh(new THREE.TorusGeometry(0.5, 0.088, 10, 22), M(0x1a1e24, 0.65), 0, 1.24, 0.5, g);
  belt.rotation.x = Math.PI / 2 - 0.22;
  mesh(roundedBoxGeo(0.24, 0.16, 0.08, 0.03, 0.015), chrome, 0, 1.24, 0.0, g);
  // Padded neck collar
  mesh(new THREE.TorusGeometry(0.32, 0.095, 10, 22), carbon, 0, 1.9, 0.44, g).rotation.x = Math.PI / 2 + 0.12;

  for (const s of [-1, 1]) {
    // Sculpted thigh + knee pad + racing boot
    mesh(new THREE.CapsuleGeometry(0.19, 0.66, 8, 14), suit, s * 0.31, 0.84, -0.2, g).rotation.x = Math.PI / 2.25;
    mesh(new THREE.SphereGeometry(0.16, 12, 10), carbon, s * 0.31, 0.86, -0.46, g).scale.set(1, 0.72, 1.15);
    mesh(roundedBoxGeo(0.26, 0.2, 0.48, 0.06, 0.025), M(0x1c1d20, 0.55), s * 0.31, 0.62, -0.72, g);
    // Armor shoulder pauldron + upper/lower arm + cuff + leather glove
    mesh(new THREE.SphereGeometry(0.26, 14, 12), paint, s * 0.59, 1.78, 0.42, g).scale.set(1.05, 0.88, 1.1);
    const arm = mesh(new THREE.CapsuleGeometry(0.16, 0.58, 8, 14), suit, s * 0.68, 1.52, 0.02, g);
    arm.rotation.x = 1.08;
    arm.rotation.z = s * 0.38;
    mesh(new THREE.TorusGeometry(0.16, 0.055, 8, 16), M(0xeeeae2, 0.62), s * 0.45, 1.4, -0.3, g).rotation.x = 1.1;
    mesh(new THREE.SphereGeometry(0.185, 14, 10), M(0x18191c, 0.48, 0.1), s * 0.39, 1.37, -0.44, g).scale.set(1, 0.88, 1.18);
  }
  // Sculpted flat-bottom racing steering wheel
  mesh(new THREE.TorusGeometry(0.38, 0.072, 10, 26), carbon, 0, 1.4, -0.44, g).rotation.x = 0.52;
  mesh(roundedBoxGeo(0.24, 0.12, 0.06, 0.03, 0.01), acc, 0, 1.4, -0.42, g).rotation.x = 0.52;
  mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 10), chrome, 0, 1.24, -0.3, g).rotation.x = 1.05;

  // --- SCULPTED HEAD, FACE & REFLECTIVE HELMET ---
  const head = new THREE.Group();
  head.position.set(0, 2.28, 0.4);
  if (lookBack) {
    head.scale.setScalar(1.36);
    head.position.x = 0.22;
  }
  head.rotation.y = lookBack ? -2.55 : -0.82;
  head.rotation.z = lookBack ? 0.08 : 0;
  g.add(head);

  // Face base with sculpted cheekbones & jawline proportion
  mesh(new THREE.SphereGeometry(0.42, 24, 18), skin, 0, 0, 0, head).scale.set(0.9, 1.08, 0.96);
  // Subtle jaw/chin volume
  mesh(new THREE.SphereGeometry(0.23, 14, 12), skin, 0, -0.24, -0.18, head).scale.set(1.1, 0.85, 0.92);

  // Glossy clearcoat helmet shell with Fresnel golden rim
  const helmMat = addVolumetricRim(
    new THREE.MeshPhysicalMaterial({
      color: helmet,
      map: paintDetailTex,
      roughness: 0.12,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
    0xffca82, 2.2, lookBack ? 0.65 : 0.4
  );
  mesh(new THREE.SphereGeometry(0.51, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.54), helmMat, 0, 0.09, 0.04, head).scale.set(0.99, 1.02, 1.05);
  // Center aero fin stripe along helmet crown
  mesh(roundedBoxGeo(0.18, 0.11, 0.88, 0.04, 0.02), M(0xf0ece4, 0.25), 0, 0.52, 0.04, head).rotation.x = 0.1;
  // Helmet rubber trim + dark tinted reflective goggles pushed up on brow
  mesh(new THREE.TorusGeometry(0.47, 0.042, 8, 24), M(0x181a1e, 0.45), 0, 0.16, -0.05, head).rotation.x = Math.PI / 2.15;
  const goggleGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0c1e34,
    roughness: 0.06,
    metalness: 0.85,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  for (const s of [-1, 1]) {
    const lens = mesh(roundedBoxGeo(0.32, 0.18, 0.12, 0.06, 0.02), goggleGlass, s * 0.18, 0.28, -0.45, head);
    lens.rotation.y = s * -0.22;
    lens.rotation.x = -0.24;
    // Metallic hinge & ear cups
    mesh(new THREE.SphereGeometry(0.165, 12, 10), helmMat, s * 0.44, -0.07, 0.02, head).scale.set(0.52, 1.15, 1.05);
    mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 12), chrome, s * 0.49, 0.14, 0.0, head).rotation.z = Math.PI / 2;

    // Deepened expressive eyes with sclera, iris, catchlight & sculpted brow
    mesh(new THREE.SphereGeometry(0.092, 12, 10), M(0xf0ece6, 0.28), s * 0.16, 0.02, -0.37, head).scale.set(1.0, 0.86, 0.55);
    mesh(new THREE.SphereGeometry(0.058, 10, 8), M(0x180f08, 0.15), s * 0.16, 0.025, -0.415, head);
    mesh(new THREE.SphereGeometry(0.018, 6, 5), M(0xffffff, 0.1), s * 0.14, 0.052, -0.46, head);
    const brow = mesh(roundedBoxGeo(0.18, 0.048, 0.05, 0.015, 0.01), M(0x321d11, 0.72), s * 0.16, 0.135, -0.41, head);
    brow.rotation.z = s * -0.26;
    // Warm cheek blush/volume
    mesh(new THREE.SphereGeometry(0.11, 10, 8), M(0xdc8862, 0.6), s * 0.25, -0.11, -0.33, head).scale.z = 0.4;
  }
  mesh(new THREE.ConeGeometry(0.072, 0.2, 10), skin, 0, -0.07, -0.43, head).rotation.x = -Math.PI / 2;
  mesh(new THREE.TorusGeometry(0.125, 0.028, 8, 16, Math.PI), M(0x763424, 0.5), 0, -0.19, -0.39, head).rotation.z = Math.PI;
  mesh(roundedBoxGeo(0.28, 0.08, 0.05, 0.02, 0.008), M(0xf0f0ee, 0.35), 0, -0.225, -0.4, head);

  // Beveled number plates
  mesh(new THREE.BoxGeometry(0.84, 0.68, 0.07), new THREE.MeshStandardMaterial({ map: textTex(String(num), '#f2eee6', '#12263d', 165, 256, 256), roughness: 0.4 }), 0, 0.9, -1.86, g).rotation.x = -0.16;
  mesh(new THREE.BoxGeometry(0.72, 0.58, 0.06), new THREE.MeshStandardMaterial({ map: textTex(String(num), '#f2eee6', '#12263d', 165, 256, 256), roughness: 0.4 }), 0, 0.92, 1.88, g);

  // Dedicated hero key/bounce lights attached right to Kart #7 so face & bodywork pop
  if (lookBack) {
    const heroKey = new THREE.PointLight(0xffd09a, 14, 14, 1.6);
    heroKey.position.set(2.4, 3.6, 2.8);
    g.add(heroKey);
    const heroCool = new THREE.PointLight(0x7cb0f0, 7, 12, 1.6);
    heroCool.position.set(-2.6, 2.2, -1.6);
    g.add(heroCool);
  }

  return g;
}

function placeKart(k, t, lane, scale = 1, ry = 0) {
  const p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, lane);
  k.position.set(q.x, 0, q.z);
  k.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI + ry;
  k.scale.setScalar(scale);
  scene.add(k);
  return k;
}

// Frozen cover staging: hero #7 foreground, rival #3 blue left-rear, rival #5 purple-pink
// right of hero, the rest of the field strung up the volcano straight. Gameplay hides
// these and drives its own twelve karts; the title/cover frame shows exactly this.
const stagedKarts = [
  placeKart(kart(0xb81d12, 0x153b73, 0xc82216, 7, true), 0.15, 4.2, 2.05, -1.35),
  placeKart(kart(0x1e9be0, 0xffffff, 0x1e9be0, 3), 0.192, -0.9, 1.5, -1.05),
  placeKart(kart(0x2fbf71, 0x12263d, 0xffffff, 11), 0.305, 2.0, 1.18, -0.07),
  placeKart(kart(0x7a2be0, 0xff7ab6, 0xff7ab6, 5), 0.134, 6.6, 1.22, -1.25),
  placeKart(kart(0xff8a1e, 0x12263d, 0xd83a2e, 9), 0.405, -1.5, 0.98, 0),
  placeKart(kart(0xf2f2f2, 0xd83a2e, 0x12263d, 1), 0.445, 2.7, 0.9, 0),
  placeKart(kart(0xffd23e, 0x1e5aa8, 0x1e5aa8, 4), 0.52, -2.2, 0.8, 0.06),
];

// --- 15. SOFT DUST, BIRDS, TRACKSIDE PROPS, CONFETTI, EXHAUST TRAIL ---
for (let i = 0; i < 36; i++) {
  const t = 0.12 + rnd() * 0.22, p = curve.getPoint(t);
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.14 + rnd() * 0.1, depthWrite: false })
  );
  spr.position.set(p.x + (rnd() - 0.5) * 9, 0.4 + rnd() * 1.4, p.z + (rnd() - 0.5) * 7);
  spr.scale.setScalar(2.4 + rnd() * 2.6);
  scene.add(spr);
}

for (let i = 0; i < 14; i++) {
  const bx = 6 + i * 2.6 + (rnd() - 0.5) * 3, by = 15 + rnd() * 7, bz = -62 - rnd() * 18;
  for (const s of [-1, 1]) {
    const w = mesh(new THREE.ConeGeometry(0.09, 0.85, 4), M(0x201812, 0.9), bx + s * 0.4, by, bz);
    w.rotation.z = s * 1.25;
    w.castShadow = false;
  }
}

for (const [x, z] of [
  [13.5, 10],
  [14.6, 7.5],
  [-6.5, 12],
]) {
  for (let k = 0; k < 3; k++) {
    const stackTire = mesh(new THREE.TorusGeometry(0.66, 0.26, 10, 22), M(k === 1 ? 0xc83226 : 0x1a1e24, 0.92), x, 0.3 + k * 0.48, z);
    stackTire.rotation.x = Math.PI / 2; stackTire.scale.set(1, 1, 0.72);
  }
}

for (let i = 0; i < 90; i++) {
  const c = mesh(
    new THREE.PlaneGeometry(0.22, 0.34),
    new THREE.MeshBasicMaterial({ color: [0xffd23e, 0xd83a2e, 0x37b6ff, 0xffffff, 0x2fbf71][i % 5], side: THREE.DoubleSide }),
    -14 + rnd() * 30, 4 + rnd() * 9, -8 - rnd() * 34
  );
  c.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
  c.castShadow = false;
}

for (let i = 0; i < 70; i++) {
  const t = 0.1 + rnd() * 0.25, p = curve.getPoint(t);
  mesh(
    new THREE.SphereGeometry(0.045 + rnd() * 0.06, 6, 5),
    new THREE.MeshBasicMaterial({ color: i % 3 ? 0xffc978 : 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false }),
    p.x + (rnd() - 0.5) * 9, 0.25 + rnd() * 1.6, p.z + (rnd() - 0.5) * 7
  ).castShadow = false;
}

for (let i = 0; i < 26; i++) tree(-52 + i * 3.4 + (rnd() - 0.5) * 2, -72 - rnd() * 16, 1.7 + rnd(), i % 3 === 0);

for (let i = 0; i < 8; i++) {
  const t = 0.06 + i * 0.028, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  for (const lane of [-2.6, 2.6]) {
    const q = p.clone().addScaledVector(n, lane);
    const slot = mesh(new THREE.BoxGeometry(2.3, 0.05, 3.4), M(0xb8bcc2, 0.8), q.x, 0.09, q.z);
    slot.rotation.y = Math.atan2(tan.x, tan.z);
    slot.castShadow = false;
    const inner = mesh(new THREE.BoxGeometry(1.9, 0.06, 3.0), M(0x282c32, 0.92), q.x, 0.095, q.z);
    inner.rotation.y = Math.atan2(tan.x, tan.z);
    inner.castShadow = false;
  }
}

for (let i = 0; i < 26; i++) {
  const t = 0.05 + rnd() * 0.4, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (rnd() - 0.5) * 7);
  const skid = mesh(
    new THREE.TorusGeometry(2.2 + rnd() * 3.4, 0.14, 5, 18, 1.1 + rnd()),
    new THREE.MeshBasicMaterial({ color: 0x0e1014, transparent: true, opacity: 0.42, depthWrite: false }),
    q.x, 0.1, q.z
  );
  skid.rotation.x = Math.PI / 2;
  skid.rotation.z = rnd() * 3;
  skid.castShadow = false;
}

for (let i = 0; i < 34; i++) {
  const t = 0.08 + rnd() * 0.5, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, 1 + rnd() * 5.5);
  const drift = mesh(new THREE.SphereGeometry(0.3 + rnd() * 0.6, 12, 8), M(0x7d6c52, 0.98), q.x, 0.05, q.z);
  drift.scale.set(1.5, 0.08, 1);
  drift.castShadow = false;
}

for (let i = 0; i < 46; i++) {
  const t = 0.1 + rnd() * 0.24, p = curve.getPoint(t), tan = curve.getTangent(t);
  const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
  const q = p.clone().addScaledVector(n, (rnd() - 0.5) * 11);
  const streak = mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 1.6 + rnd() * 2.2, 4),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }),
    q.x, 0.5 + rnd() * 1.8, q.z
  );
  streak.rotation.x = Math.PI / 2;
  streak.rotation.y = Math.atan2(tan.x, tan.z);
  streak.castShadow = false;
}

// Hero exhaust smoke trail
for (let i = 0; i < 18; i++) {
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: ashTex, transparent: true, opacity: 0.1 - i * 0.004, depthWrite: false, color: 0xd8c8b0 })
  );
  spr.position.set(2.2 - i * 0.32, 0.7 + i * 0.07, 6.5 + i * 0.55);
  spr.scale.set(1.1 + i * 0.22, 0.8 + i * 0.15, 1);
  scene.add(spr);
}

// Frozen cover camera (v6): gameplay restores exactly this for the title frame and
// switches to a chase camera once the race starts.
const COVER_CAM = { pos: [11.6, 3.9, 21.5], look: [-4.2, 1.7, -25], fov: 57 };

export { THREE, renderer, scene, camera, curve, kart, placeKart, crates, stagedKarts, COVER_CAM, W, H, sun, SOFTWARE_GL, FRAME_MODE };
