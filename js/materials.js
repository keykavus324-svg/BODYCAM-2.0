// js/materials.js — asset loading (local assets/ with CDN + procedural
// fallbacks) and PBR material construction. Photographic textures are
// composited onto 1024x1024 canvases with peeling plaster, graffiti,
// water stains and baked corner AO; normal maps are derived via Sobel.

import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const A = 'assets/';
const CDN = 'https://unpkg.com/three@0.160.0/examples/';

// ---------- small helpers ----------

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function mulberry(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(canvas, opts) {
  const o = opts || {};
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(o.repeat || 1, o.repeat || 1);
  t.anisotropy = 8;
  return t;
}

export function makeSoftDotTexture() {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function makeStarTexture() {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.translate(64, 64);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, 'rgba(255,240,200,1)');
  g.addColorStop(0.25, 'rgba(255,200,110,0.85)');
  g.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-64, -64, 128, 128);
  // spikes
  ctx.fillStyle = 'rgba(255,230,180,0.9)';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 4) * i);
    const grad = ctx.createLinearGradient(0, 0, 62, 0);
    grad.addColorStop(0, 'rgba(255,240,200,0.95)');
    grad.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(62, 0);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return new THREE.CanvasTexture(c);
}

// ---------- canvas painters ----------

function grain(ctx, w, h, amt, rng) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 2 * amt * 255;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function tileImage(ctx, w, h, tex, size) {
  const s = size || 512;
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) {
      ctx.drawImage(tex.image, x, y, s, s);
    }
  }
}

function paintBricks(ctx, w, h, tex, rng) {
  if (tex) {
    tileImage(ctx, w, h, tex, 512);
    return;
  }
  ctx.fillStyle = '#5d4c3f';
  ctx.fillRect(0, 0, w, h);
  const bh = 34;
  const bw = 100;
  for (let row = 0; row * bh < h + bh; row++) {
    const off = (row % 2) * bw * 0.5;
    for (let col = -1; col * bw < w + bw; col++) {
      const v = 0.7 + rng() * 0.6;
      ctx.fillStyle = 'rgb(' + (112 * v | 0) + ',' + (82 * v | 0) + ',' + (64 * v | 0) + ')';
      ctx.fillRect(col * bw + off + 3, row * bh + 3, bw - 6, bh - 6);
    }
  }
}

function paintPlaster(ctx, w, h, rng, count) {
  const n = count || 26;
  for (let i = 0; i < n; i++) {
    const cx = rng() * w;
    const cy = rng() * h;
    const r = 40 + rng() * 150;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    const pts = 7;
    for (let k = 0; k <= pts; k++) {
      const a = (k / pts) * Math.PI * 2;
      const rr = r * (0.6 + rng() * 0.7);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.8;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const tone = 145 + (rng() * 60 | 0);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, 'rgba(' + tone + ',' + (tone - 4) + ',' + (tone - 12) + ',' + (0.5 + rng() * 0.4) + ')');
    g.addColorStop(1, 'rgba(' + tone + ',' + (tone - 4) + ',' + (tone - 12) + ',0)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }
  // hairline cracks
  ctx.strokeStyle = 'rgba(28,24,20,0.5)';
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    let x = rng() * w;
    let y = rng() * h;
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (rng() - 0.5) * 60;
      y += rng() * 42;
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 1 + rng();
    ctx.stroke();
  }
}

function paintGraffiti(ctx, w, h, rng) {
  const words = ['NO FUTURE', 'EXIT ONLY', 'UNIT-04', 'STAY LOW', '1987'];
  const cols = [
    'rgba(214,62,50,0.8)',
    'rgba(232,222,200,0.75)',
    'rgba(64,124,205,0.75)',
    'rgba(224,182,42,0.7)',
  ];
  for (let i = 0; i < 3; i++) {
    const x = rng() * w * 0.65 + 20;
    const y = h * 0.18 + rng() * h * 0.55;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rng() - 0.5) * 0.18);
    ctx.font = '900 ' + (42 + rng() * 52 | 0) + 'px Arial, sans-serif';
    ctx.fillStyle = cols[i % cols.length];
    ctx.globalAlpha = 0.45 + rng() * 0.4;
    ctx.fillText(words[i % words.length], 0, 0);
    for (let d = 0; d < 8; d++) {
      ctx.fillRect(rng() * 220, 4, 2, 6 + rng() * 22);
    }
    ctx.restore();
  }
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = cols[(i + 1) % cols.length];
    ctx.lineWidth = 3 + rng() * 3;
    ctx.beginPath();
    let x = rng() * w;
    let y = rng() * h * 0.85;
    ctx.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      x += (rng() - 0.5) * 130;
      y += (rng() - 0.5) * 52;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function paintStains(ctx, w, h, rng) {
  for (let i = 0; i < 10; i++) {
    const x = rng() * w;
    const y0 = rng() * h * 0.3;
    const len = h * (0.3 + rng() * 0.6);
    const wd = 8 + rng() * 30;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, 'rgba(52,40,26,0.34)');
    g.addColorStop(1, 'rgba(52,40,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - wd / 2, y0, wd, len);
  }
  const g2 = ctx.createLinearGradient(0, h * 0.74, 0, h);
  g2.addColorStop(0, 'rgba(30,26,20,0)');
  g2.addColorStop(1, 'rgba(30,26,20,0.55)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, h * 0.74, w, h * 0.26);
}

function paintCornerAO(ctx, w, h) {
  const corners = [[0, 0], [w, 0], [0, h], [w, h]];
  const r = Math.max(w, h) * 0.55;
  for (let i = 0; i < corners.length; i++) {
    const cx = corners[i][0];
    const cy = corners[i][1];
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(8,8,10,0.55)');
    g.addColorStop(1, 'rgba(8,8,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

function paintFloor(ctx, w, h, tex, rng) {
  if (tex) {
    tileImage(ctx, w, h, tex, 512);
  } else {
    ctx.fillStyle = '#46331f';
    ctx.fillRect(0, 0, w, h);
    const ph = 64;
    for (let y = 0; y < h; y += ph) {
      const v = 0.7 + rng() * 0.6;
      ctx.fillStyle = 'rgb(' + (98 * v | 0) + ',' + (72 * v | 0) + ',' + (45 * v | 0) + ')';
      ctx.fillRect(0, y + 2, w, ph - 4);
      ctx.strokeStyle = 'rgba(28,18,9,0.45)';
      for (let g = 0; g < 5; g++) {
        ctx.beginPath();
        const gy = y + rng() * ph;
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(w * 0.3, gy + (rng() - 0.5) * 8, w * 0.6, gy + (rng() - 0.5) * 8, w, gy);
        ctx.stroke();
      }
    }
  }
  grain(ctx, w, h, 0.08, rng);
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.62);
  g.addColorStop(0, 'rgba(205,185,150,0.10)');
  g.addColorStop(1, 'rgba(10,8,6,0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function paintCeiling(ctx, w, h, rng) {
  ctx.fillStyle = '#4c4a46';
  ctx.fillRect(0, 0, w, h);
  grain(ctx, w, h, 0.12, rng);
  paintStains(ctx, w, h, rng);
  ctx.strokeStyle = 'rgba(20,18,16,0.55)';
  for (let i = 0; i < 10; i++) {
    ctx.beginPath();
    let x = rng() * w;
    let y = rng() * h;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 90;
      y += (rng() - 0.5) * 90;
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 1 + rng() * 1.5;
    ctx.stroke();
  }
}

function paintRug(ctx, w, h, rng) {
  ctx.fillStyle = '#571e1a';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c9a86a';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = '#2b2b33';
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 40, w - 80, h - 80);
  ctx.fillStyle = 'rgba(201,168,106,0.75)';
  for (let x = 95; x < w - 60; x += 92) {
    for (let y = 95; y < h - 60; y += 92) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-13, -13, 26, 26);
      ctx.restore();
    }
  }
  grain(ctx, w, h, 0.16, rng);
  // frayed edges
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 900; i++) {
    const edge = rng();
    const x = edge < 0.5 ? rng() * 15 : w - rng() * 15;
    ctx.fillRect(x, rng() * h, 2, 2);
  }
  ctx.globalCompositeOperation = 'source-over';
}

function paintPhoto(ctx, w, h, rng, variant) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#d2d2d2');
  g.addColorStop(0.55, '#8c8c8c');
  g.addColorStop(1, '#383838');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2e2e2e';
  if (variant === 0) {
    // skyline silhouette
    let x = 0;
    while (x < w) {
      const bw = 30 + rng() * 60;
      const bh = h * (0.25 + rng() * 0.4);
      ctx.fillRect(x, h - bh, bw, bh);
      x += bw + 4;
    }
  } else if (variant === 1) {
    // portrait oval
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.42, w * 0.2, h * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w * 0.28, h * 0.62, w * 0.44, h * 0.38);
  } else {
    // landscape ridge
    ctx.beginPath();
    ctx.moveTo(0, h * 0.6);
    for (let x = 0; x <= w; x += 20) {
      ctx.lineTo(x, h * (0.45 + rng() * 0.25));
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
  }
  grain(ctx, w, h, 0.1, rng);
}

function paintBulletHole(ctx, w, h, rng) {
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(8,6,5,0.95)');
  g.addColorStop(0.35, 'rgba(20,14,10,0.8)');
  g.addColorStop(1, 'rgba(30,22,16,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(15,10,8,0.7)';
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2);
    const a = rng() * Math.PI * 2;
    ctx.lineTo(w / 2 + Math.cos(a) * w * 0.45, h / 2 + Math.sin(a) * h * 0.45);
    ctx.lineWidth = 1 + rng() * 2;
    ctx.stroke();
  }
}

// Sobel heightfield -> tangent-space normal map (OpenGL convention)
function sobelNormal(srcCanvas, strength) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const [out, octx] = makeCanvas(w, h);
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, w, h).data;
  const img = octx.createImageData(w, h);
  const d = img.data;
  const s = strength || 1.2;
  function H(x, y) {
    const xx = ((x % w) + w) % w;
    const yy = ((y % h) + h) % h;
    return src[(yy * w + xx) * 4];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = H(x - 1, y - 1), t = H(x, y - 1), tr = H(x + 1, y - 1);
      const l = H(x - 1, y), r = H(x + 1, y);
      const bl = H(x - 1, y + 1), b = H(x, y + 1), br = H(x + 1, y + 1);
      const nx = (tl + 2 * l + bl - tr - 2 * r - br) / 255 * s;
      const ny = (tl + 2 * t + tr - bl - 2 * b - br) / 255 * s;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const i = (y * w + x) * 4;
      d[i] = (nx / len * 0.5 + 0.5) * 255;
      d[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      d[i + 2] = (nz / len * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function roughFromBump(bumpCanvas, rng, base) {
  const w = bumpCanvas.width;
  const h = bumpCanvas.height;
  const [out, octx] = makeCanvas(w, h);
  const src = bumpCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const img = octx.createImageData(w, h);
  const d = img.data;
  const b0 = base || 0.88;
  for (let i = 0; i < d.length; i += 4) {
    const b = src[i] / 255;
    const r = THREE.MathUtils.clamp(b0 - b * 0.35 + (rng() - 0.5) * 0.12, 0.05, 1) * 255;
    d[i] = r;
    d[i + 1] = r;
    d[i + 2] = r;
    d[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// ---------- loading ----------

function loadImageTexture(url, srgb) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
        resolve(t);
      },
      undefined,
      () => resolve(null)
    );
  });
}

export async function loadAssets(renderer) {
  const loaded = await Promise.all([
    loadImageTexture(A + 'wood_diff.jpg', true),
    loadImageTexture(A + 'wood_bump.jpg', false),
    loadImageTexture(A + 'wood_rough.jpg', false),
    loadImageTexture(A + 'brick_diff.jpg', true),
    loadImageTexture(A + 'brick_bump.jpg', false),
    loadImageTexture(A + 'brick_rough.jpg', false),
    loadImageTexture(A + 'micro_normal.jpg', false),
    loadImageTexture(A + 'decal_diff.png', true),
    loadImageTexture(A + 'decal_norm.jpg', false),
    loadImageTexture(A + 'plaster_color.webp', true),
    loadImageTexture(A + 'plaster_normal.webp', false),
    loadImageTexture(A + 'plaster_orm.webp', false),
    loadImageTexture(A + 'planks_color.webp', true),
    loadImageTexture(A + 'planks_normal.webp', false),
    loadImageTexture(A + 'planks_orm.webp', false),
  ]);
  const tex = {
    woodDiff: loaded[0], woodBump: loaded[1], woodRough: loaded[2],
    brickDiff: loaded[3], brickBump: loaded[4], brickRough: loaded[5],
    micro: loaded[6], decalDiff: loaded[7], decalNorm: loaded[8],
    plaster: loaded[9], plasterNormal: loaded[10], plasterORM: loaded[11],
    planks: loaded[12], planksNormal: loaded[13], planksORM: loaded[14],
  };

  // Rigged soldier: local -> CDN -> null (procedural fallback in enemies.js)
  let soldierGltf = null;
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const optionalModel = (name) => gltfLoader.loadAsync(A + name).catch(() => null);
  const extrasPromise = Promise.all([optionalModel('pistol.glb'), optionalModel('crate_a.glb'), optionalModel('crate_b.glb'), optionalModel('arms_military.glb'), optionalModel('props/portable_generator/portable_generator.gltf'), optionalModel('props/old_military_crate/old_military_crate.gltf'), optionalModel('props/trashbag/trashbag.gltf')]);
  try {
    soldierGltf = await gltfLoader.loadAsync(A + 'Soldier.glb');
  } catch (e1) {
    try {
      soldierGltf = await gltfLoader.loadAsync(CDN + 'models/gltf/Soldier.glb');
    } catch (e2) {
      soldierGltf = null;
    }
  }

  // HDRI environment for IBL: local -> null
  let envMap = null;
  try {
    const hdr = await new RGBELoader().loadAsync(A + 'env.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    pmrem.dispose();
  } catch (e) {
    envMap = null;
  }

  const [pistol, crateA, crateB, arms, generator, militaryCrate, trashbag] = await extrasPromise;
  return { textures: tex, soldierGltf, envMap, pistol, arms, props: { crateA, crateB, generator, militaryCrate, trashbag } };
}

// ---------- material construction ----------

export function buildMaterials(tex) {
  const rng = mulberry(1337);
  const S = 1024;

  // --- wall composite ---
  const [wallC, wctx] = makeCanvas(S, S);
  paintBricks(wctx, S, S, tex.brickDiff, rng);
  paintPlaster(wctx, S, S, rng, 26);
  paintStains(wctx, S, S, rng);
  paintGraffiti(wctx, S, S, rng);
  grain(wctx, S, S, 0.06, rng);
  paintCornerAO(wctx, S, S);

  const [wallB, wbctx] = makeCanvas(S, S);
  paintBricks(wbctx, S, S, tex.brickBump, rng);
  paintPlaster(wbctx, S, S, rng, 18);
  if (tex.micro) {
    wbctx.globalAlpha = 0.28;
    wbctx.drawImage(tex.micro.image, 0, 0, S, S);
    wbctx.globalAlpha = 1;
  }
  grain(wbctx, S, S, 0.05, rng);
  const wallN = sobelNormal(wallB, 1.2);
  const wallR = roughFromBump(wallB, rng, 0.9);

  // --- floor composite ---
  const [floorC, fctx] = makeCanvas(S, S);
  paintFloor(fctx, S, S, tex.woodDiff, rng);
  const [floorB, fbctx] = makeCanvas(S, S);
  paintFloor(fbctx, S, S, tex.woodBump, rng);
  if (tex.micro) {
    fbctx.globalAlpha = 0.2;
    fbctx.drawImage(tex.micro.image, 0, 0, S, S);
    fbctx.globalAlpha = 1;
  }
  grain(fbctx, S, S, 0.05, rng);
  const floorN = sobelNormal(floorB, 1.1);
  const floorR = roughFromBump(floorB, rng, 0.62);

  // --- ceiling ---
  const [ceilC, cctx] = makeCanvas(S, S);
  paintCeiling(cctx, S, S, rng);

  // --- small wood canvas (doors / crates / trim fallback) ---
  const [woodC, woodCtx] = makeCanvas(512, 512);
  paintFloor(woodCtx, 512, 512, tex.woodDiff, rng);
  const woodTex = toTexture(woodC, { srgb: true });

  // --- rug ---
  const [rugC, rctx] = makeCanvas(512, 1024);
  paintRug(rctx, 512, 1024, rng);

  // --- bullet decal ---
  let decalMap = tex.decalDiff;
  if (!decalMap) {
    const [dc, dctx] = makeCanvas(256, 256);
    paintBulletHole(dctx, 256, 256, rng);
    decalMap = toTexture(dc, { srgb: true });
  }

  // --- grayscale photos ---
  const photoGlass = [];
  for (let i = 0; i < 3; i++) {
    const [pc, pctx] = makeCanvas(256, 340);
    paintPhoto(pctx, 256, 340, rng, i);
    photoGlass.push(new THREE.MeshPhysicalMaterial({
      map: toTexture(pc, { srgb: true }),
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.3,
    }));
  }

  // PBR floor uses a consistent physical tile size over the whole building.
  for (const texture of [tex.planks, tex.planksNormal, tex.planksORM]) {
    if (texture) texture.repeat.set(15, 6.5);
  }
  const M = {
    wall: new THREE.MeshStandardMaterial({
      color: tex.plaster ? 0xd6d1c8 : 0xc1b8a9,
      map: tex.plaster || toTexture(wallC, { srgb: true }),
      normalMap: tex.plasterNormal || toTexture(wallN),
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: tex.plasterORM || toTexture(wallR),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
    floor: new THREE.MeshStandardMaterial({
      map: tex.planks || toTexture(floorC, { srgb: true, repeat: 2 }),
      normalMap: tex.planksNormal || toTexture(floorN, { repeat: 2 }),
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: tex.planksORM || toTexture(floorR, { repeat: 2 }),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.4,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: toTexture(ceilC, { srgb: true, repeat: 2 }),
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.1,
    }),
    doorWood: new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x8a6f52,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: 0x2e2c28,
      roughness: 0.8,
      metalness: 0.05,
      envMapIntensity: 0.2,
    }),
    pipe: new THREE.MeshStandardMaterial({
      color: 0x6e4a36,
      roughness: 0.55,
      metalness: 0.65,
      envMapIntensity: 0.7,
    }),
    conduit: new THREE.MeshStandardMaterial({
      color: 0x5c6064,
      roughness: 0.45,
      metalness: 0.8,
      envMapIntensity: 0.8,
    }),
    crate: new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x9a7d58,
      roughness: 0.85,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
    cloth: new THREE.MeshStandardMaterial({
      color: 0xb8b0a0,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.2,
    }),
    rug: new THREE.MeshStandardMaterial({
      map: toTexture(rugC, { srgb: true }),
      roughness: 1.0,
      metalness: 0.0,
      alphaTest: 0.4,
      envMapIntensity: 0.12,
    }),
    rubble: new THREE.MeshStandardMaterial({
      color: 0x6a6660,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.15,
    }),
    photoFrame: new THREE.MeshStandardMaterial({
      color: 0x1c1a18,
      roughness: 0.4,
      metalness: 0.2,
      envMapIntensity: 0.6,
    }),
    photoGlass: photoGlass,
    decal: new THREE.MeshStandardMaterial({
      map: decalMap,
      normalMap: tex.decalNorm || null,
      transparent: true,
      roughness: 0.9,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    }),
    blood: new THREE.MeshStandardMaterial({
      color: 0x3d0a08,
      roughness: 0.25,
      metalness: 0.0,
      envMapIntensity: 0.5,
    }),
    glove: new THREE.MeshStandardMaterial({
      color: 0x141416,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
    gunmetal: new THREE.MeshStandardMaterial({
      color: 0x191b1d,
      metalness: 0.9,
      roughness: 0.22,
      envMapIntensity: 1.1,
    }),
    polymer: new THREE.MeshStandardMaterial({
      color: 0x232527,
      metalness: 0.25,
      roughness: 0.55,
      envMapIntensity: 0.6,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc9a227,
      metalness: 1.0,
      roughness: 0.3,
      envMapIntensity: 1.2,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x8a8f94,
      metalness: 1.0,
      roughness: 0.35,
      envMapIntensity: 1.0,
    }),
    redDot: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    tritium: new THREE.MeshBasicMaterial({ color: 0x7dff8a }),
    lens: new THREE.MeshBasicMaterial({ color: 0xdfe8ff }),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffc37a }),
    uniform: new THREE.MeshStandardMaterial({
      color: 0x3a4038,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
  };

  return M;
}
