// Сцена главной: темный конь из ореха и светлый король из самшита на краю доски.
// Фигуры точатся из профилей (LatheGeometry), голова коня выдавлена из силуэта.
// Одно движение: конь приподнимается, делает ход g1-f3 и мягко встает. Потом рендер останавливается.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface HeroOptions {
  animate: boolean;
  /** Узкий кадр для телефона: фигуры по центру. */
  framing?: 'wide' | 'narrow';
  onFirstFrame?: () => void;
  onSettled?: () => void;
}

export interface HeroHandle {
  dispose(): void;
}

const BG = 0x1a1917;
const KNIGHT_YAW = 3.5;
const sq = (file: number, rank: number) => new THREE.Vector3(file - 3.5, 0, 3.5 - rank);

// ---------- Текстуры дерева (процедурные, на canvas) ----------

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grainCanvas(w: number, h: number, base: string, dark: string, seed: number, lines = 140, vertical = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const rnd = mulberry(seed);
  const len = vertical ? h : w;
  const span = vertical ? w : h;
  for (let i = 0; i < lines; i++) {
    const pos = rnd() * span;
    const amp = 2 + rnd() * 10;
    const freq = 0.002 + rnd() * 0.01;
    const phase = rnd() * 6.28;
    g.strokeStyle = dark;
    g.globalAlpha = 0.04 + rnd() * 0.14;
    g.lineWidth = 0.6 + rnd() * 2.6;
    g.beginPath();
    for (let t = 0; t <= len; t += 8) {
      const off = pos + Math.sin(t * freq + phase) * amp + Math.sin(t * freq * 3.1) * amp * 0.25;
      if (vertical) (t === 0 ? g.moveTo(off, t) : g.lineTo(off, t));
      else (t === 0 ? g.moveTo(t, off) : g.lineTo(t, off));
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  return c;
}

function woodTexture(base: string, dark: string, seed: number, repeat = 1) {
  const tex = new THREE.CanvasTexture(grainCanvas(512, 1024, base, dark, seed));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, 1);
  tex.anisotropy = 4;
  return tex;
}

function boardTexture() {
  const size = 2048;
  const cell = size / 8;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const light = grainCanvas(256, 256, '#b79670', '#6e4d2f', 11, 60, true);
  const lightH = grainCanvas(256, 256, '#b4936c', '#6e4d2f', 12, 60, false);
  const dark = grainCanvas(256, 256, '#4a2e1d', '#1c1009', 21, 70, true);
  const darkH = grainCanvas(256, 256, '#472c1a', '#1c1009', 22, 70, false);
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      const isLight = (f + r) % 2 === 1;
      const src = isLight ? (r % 2 ? light : lightH) : r % 2 ? darkH : dark;
      g.drawImage(src, f * cell, (7 - r) * cell, cell, cell);
      g.strokeStyle = 'rgba(20,12,6,0.35)';
      g.lineWidth = 2;
      g.strokeRect(f * cell, (7 - r) * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------- Фигуры ----------

function lathe(points: [number, number][], segments = 96) {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(points.length * 8).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

// Общий низ Staunton: плинтус, валик, переход в ножку.
const BASE: [number, number][] = [
  [0, 0], [0.355, 0], [0.37, 0.02], [0.37, 0.055], [0.35, 0.075], [0.362, 0.1], [0.345, 0.125],
  [0.3, 0.14], [0.27, 0.165], [0.285, 0.19], [0.255, 0.215],
];

function kingGeometry() {
  const profile: [number, number][] = [
    ...BASE,
    [0.205, 0.27], [0.165, 0.4], [0.138, 0.6], [0.122, 0.82], [0.118, 0.98],
    // воротник
    [0.17, 1.02], [0.205, 1.045], [0.2, 1.075], [0.15, 1.095], [0.172, 1.12], [0.14, 1.145],
    // корона
    [0.14, 1.2], [0.17, 1.3], [0.215, 1.41], [0.238, 1.46], [0.232, 1.49], [0.2, 1.5],
    [0.15, 1.53], [0.09, 1.56], [0.04, 1.575], [0, 1.58],
  ];
  const body = lathe(profile);
  const v = new THREE.BoxGeometry(0.06, 0.24, 0.06);
  v.translate(0, 1.7, 0);
  const h = new THREE.BoxGeometry(0.17, 0.06, 0.06);
  h.translate(0, 1.72, 0);
  const knob = lathe([[0, 1.565], [0.05, 1.57], [0.055, 1.59], [0.035, 1.6], [0, 1.6]], 48);
  return [body, v, h, knob];
}

function knightGeometries() {
  const base = lathe([
    ...BASE,
    [0.235, 0.25], [0.25, 0.275], [0.262, 0.3], [0.24, 0.318], [0, 0.32],
  ]);
  // Силуэт головы, смотрит вдоль +x.
  const s = new THREE.Shape();
  s.moveTo(-0.215, 0.3);
  s.splineThru([
    new THREE.Vector2(-0.25, 0.46),
    new THREE.Vector2(-0.245, 0.64),
    new THREE.Vector2(-0.2, 0.82),
    new THREE.Vector2(-0.12, 0.96),
    new THREE.Vector2(-0.05, 1.06),
    new THREE.Vector2(-0.015, 1.15),
  ]);
  s.lineTo(0.03, 1.12);
  s.splineThru([
    new THREE.Vector2(0.045, 1.05),
    new THREE.Vector2(0.1, 1.0),
    new THREE.Vector2(0.2, 0.9),
    new THREE.Vector2(0.3, 0.77),
    new THREE.Vector2(0.355, 0.69),
    new THREE.Vector2(0.35, 0.635),
    new THREE.Vector2(0.3, 0.615),
    new THREE.Vector2(0.22, 0.625),
    new THREE.Vector2(0.15, 0.6),
    new THREE.Vector2(0.115, 0.54),
    new THREE.Vector2(0.13, 0.46),
    new THREE.Vector2(0.18, 0.38),
    new THREE.Vector2(0.2, 0.3),
  ]);
  s.closePath();
  const depth = 0.2;
  const head = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.035,
    bevelSegments: 6,
    curveSegments: 64,
  });
  head.translate(0, 0, -depth / 2);
  // Морда уже затылка: сужаем голову к носу, как у точеного коня.
  const pos = head.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const k = 1 - 0.32 * THREE.MathUtils.smoothstep(x, -0.05, 0.36) - 0.12 * THREE.MathUtils.smoothstep(y, 0.8, 1.15);
    pos.setZ(i, pos.getZ(i) * k);
  }
  head.computeVertexNormals();
  // Грива: резной гребень вдоль шеи.
  const mane = new THREE.Shape();
  mane.moveTo(-0.235, 0.5);
  mane.splineThru([
    new THREE.Vector2(-0.262, 0.64),
    new THREE.Vector2(-0.22, 0.82),
    new THREE.Vector2(-0.14, 0.95),
    new THREE.Vector2(-0.07, 1.04),
  ]);
  mane.lineTo(-0.04, 1.0);
  mane.splineThru([
    new THREE.Vector2(-0.12, 0.9),
    new THREE.Vector2(-0.19, 0.78),
    new THREE.Vector2(-0.215, 0.62),
  ]);
  mane.closePath();
  const maneGeo = new THREE.ExtrudeGeometry(mane, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.02,
    bevelSegments: 4,
    curveSegments: 32,
  });
  maneGeo.translate(-0.012, 0, -0.03);
  // Глаза: неглубокие выточки.
  const eye = new THREE.SphereGeometry(0.026, 20, 12);
  const eyeL = eye.clone().scale(1, 0.8, 0.5).translate(0.13, 0.9, 0.105);
  const eyeR = eye.clone().scale(1, 0.8, 0.5).translate(0.13, 0.9, -0.105);
  return { base, head, mane: maneGeo, eyes: [eyeL, eyeR] };
}

// ---------- Сцена ----------

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createHeroScene(canvas: HTMLCanvasElement, opts: HeroOptions): HeroHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 7.5, 14);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.16;

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);

  // Доска
  const boardTex = boardTexture();
  const frameTex = woodTexture('#3e2617', '#140a04', 31, 4);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(8, 0.16, 8),
    [
      new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.62, bumpMap: boardTex, bumpScale: 0.6 }),
      new THREE.MeshStandardMaterial({ color: 0x1b120b, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.7 }),
    ],
  );
  board.position.y = -0.08;
  board.receiveShadow = true;
  scene.add(board);
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(8.7, 0.2, 8.7),
    new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.68 }),
  );
  frame.position.y = -0.11;
  frame.receiveShadow = true;
  scene.add(frame);
  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.95 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.21;
  table.receiveShadow = true;
  scene.add(table);

  // Материалы фигур: матовое дерево
  const boxwood = new THREE.MeshStandardMaterial({
    map: woodTexture('#e2cfaa', '#a98a5c', 41, 3),
    roughness: 0.58,
    color: 0xffffff,
  });
  const walnut = new THREE.MeshStandardMaterial({
    map: woodTexture('#5a3520', '#1f0f06', 51, 3),
    roughness: 0.6,
  });
  const walnutCarved = new THREE.MeshStandardMaterial({ color: 0x2a170c, roughness: 0.75 });

  const addMesh = (group: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const king = new THREE.Group();
  for (const g of kingGeometry()) addMesh(king, g, boxwood);
  const kingSq = sq(4, 3); // e4
  king.position.copy(kingSq);
  king.rotation.y = 0.35;
  scene.add(king);

  const knight = new THREE.Group();
  const kg = knightGeometries();
  addMesh(knight, kg.base, walnut);
  addMesh(knight, kg.head, walnut);
  addMesh(knight, kg.mane, walnutCarved);
  kg.eyes.forEach((e) => addMesh(knight, e, walnutCarved));
  const from = sq(6, 0); // g1
  const to = sq(5, 2); // f3
  knight.position.copy(opts.animate ? from : to);
  // Конь смотрит налево вглубь, в сторону короля и центра.
  knight.rotation.y = KNIGHT_YAW;
  scene.add(knight);

  // Свет: ключевой сверху слева, теплая заливка, холодный контровой
  const key = new THREE.SpotLight(0xfff1dc, 3.6, 0, 0.3, 0.9, 0);
  key.position.set(-4.5, 8.5, 5.5);
  key.target.position.set(1.0, 0.4, 1.1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 6;
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 20;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xffd9b0, 0.12);
  fill.position.set(6, 3, 6);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 1.5);
  rim.position.set(3, 4.5, -7);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x0d0a08, 0.08));

  const framing = opts.framing ?? 'wide';
  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (framing === 'narrow' || w / h < 1) {
      camera.fov = 30;
      camera.position.set(4.8, 3.6, 8.6);
      camera.lookAt(0.95, 0.15, 1.3);
      camera.clearViewOffset();
    } else {
      camera.fov = 24;
      camera.position.set(5.2, 3.3, 8.8);
      camera.lookAt(0.9, 0.75, 1.4);
      // Сдвигаем кадр, чтобы фигуры стояли справа от заголовка.
      camera.setViewOffset(w, h, -w * 0.16, 0, w, h);
    }
    camera.updateProjectionMatrix();
  }
  resize();

  let raf = 0;
  let disposed = false;
  const DELAY = 650;
  const DURATION = 1900;
  let start = -1;
  let settled = !opts.animate;

  const travel = new THREE.Vector3().subVectors(to, from);
  const tiltAxis = new THREE.Vector3(travel.z, 0, -travel.x).normalize();

  function poseKnight(p: number) {
    const h = easeInOutCubic(p);
    knight.position.lerpVectors(from, to, h);
    knight.position.y = 0.62 * Math.pow(Math.sin(Math.PI * p), 2);
    const lean = 0.1 * Math.sin(Math.PI * p) * (p < 0.5 ? 1 : 0.6);
    knight.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), KNIGHT_YAW);
    knight.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(tiltAxis, lean));
  }

  let first = true;
  function tick(now: number) {
    if (disposed) return;
    if (!settled) {
      if (start < 0) start = now + DELAY;
      const p = THREE.MathUtils.clamp((now - start) / DURATION, 0, 1);
      poseKnight(p);
      if (p >= 1) settled = true;
    }
    renderer.render(scene, camera);
    if (first) {
      first = false;
      opts.onFirstFrame?.();
    }
    if (settled) {
      opts.onSettled?.();
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  const onResize = () => {
    resize();
    if (!raf) renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(onResize);
  ro.observe(canvas);

  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => {
            const mm = m as THREE.MeshStandardMaterial;
            mm.map?.dispose();
            mm.dispose();
          });
        }
      });
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
