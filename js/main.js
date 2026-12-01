// js/main.js — wires materials, world, weapon, enemies, postfx and audio
// into a playable bodycam CQB FPS. Pointer-lock mouse look, WASD + sprint /
// crouch / lean, ADS, reload, H toggles HUD, T instant-restarts.

import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { loadAssets, buildMaterials, makeSoftDotTexture } from './materials.js';
import { buildWorld, createFlashlightRig, resolveColliders } from './world.js';
import { createWeapon } from './weapon.js';
import { spawnEnemies } from './enemies.js';
import { createPostFX } from './postfx.js';
import { createAudio } from './audio.js';

// ---------- renderer / scene / camera ----------
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x05060a, 0.026);

const camera = new THREE.PerspectiveCamera(94, window.innerWidth / window.innerHeight, 0.05, 60);
camera.rotation.order = 'YXZ';
scene.add(camera);

const audio = createAudio();

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const hudEl = $('hud');
const overlayEl = $('overlay');
const overlayTitle = $('overlay-title');
const overlayText = $('overlay-text');
const deployBtn = $('deploy-btn');
const sensSlider = $('sens-slider');
const sensVal = $('sens-val');
const qualitySelect = $('quality');
const loadingEl = $('loading');
const clockEl = $('hud-clock');
const ammoEl = $('hud-ammo');
const healthFill = $('hud-health-fill');
const crosshairEl = $('crosshair');
const hitmarkerEl = $('hitmarker');
const dmgEl = $('dmg-vignette');
const hintEl = $('hud-hint');

let sensitivity = 1.0;
sensSlider.addEventListener('input', () => {
  sensitivity = parseFloat(sensSlider.value);
  sensVal.textContent = sensitivity.toFixed(2) + 'x';
});

// ---------- game state ----------
const player = {
  pos: new THREE.Vector3(-13, 0, 0),
  vel: new THREE.Vector3(),
  yaw: -Math.PI / 2,
  pitch: 0,
  eyeH: 1.62,
  health: 100,
  alive: true,
  lean: 0,
  crouch: false,
  sprint: false,
  bobT: 0,
  stepAcc: 0,
  radius: 0.35,
};

const keys = {};
let mouseDown = false;
let adsHeld = false;
let locked = false;
let ready = false;
let gameOver = false;
let won = false;
let kills = 0;
let shotsFired = 0;
let startTime = 0;
let elapsed = 0;
let exposure = 1.15;
let flashlightOn = true;
let flashlight = null;
let turnSpeed = 0;
let turnAcc = 0;
let lookDXAcc = 0;
let lookDYAcc = 0;
let hitmarkT = 0;
let dmgFlash = 0;
let hintT = 8;

function applyQuality() {
  if (!postfx) return;
  const quality = qualitySelect.value;
  const limit = quality === 'high' ? 1.5 : (quality === 'low' ? 0.8 : 1.0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, limit));
  renderer.setSize(window.innerWidth, window.innerHeight);
  postfx.setQuality(quality);
  if (flashlight) {
    const size = quality === 'high' ? 2048 : 1024;
    if (flashlight.spot.shadow.mapSize.x !== size) {
      flashlight.spot.shadow.mapSize.set(size, size);
      if (flashlight.spot.shadow.map) flashlight.spot.shadow.map.dispose();
      flashlight.spot.shadow.map = null;
    }
  }
}
qualitySelect.addEventListener('change', applyQuality);

let M = null;
let world = null;
let weapon = null;
let enemies = null;
let postfx = null;
let soldierGltf = null;
const decals = [];
const sparkPool = [];
const raycaster = new THREE.Raycaster();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

// ---------- input ----------
document.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyC') player.crouch = !player.crouch;
  if (e.code === 'KeyR' && weapon && locked) weapon.startReload();
  if (e.code === 'KeyF' && flashlight && locked) {
    flashlightOn = !flashlightOn;
    flashlight.group.visible = flashlightOn;
  }
  if (e.code === 'KeyH') hudEl.classList.toggle('hidden');
  if (e.code === 'KeyT' && ready) resetGame();
});
document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

document.addEventListener('mousemove', (e) => {
  if (!locked || !player.alive) return;
  const aimFactor = adsHeld ? 0.72 : 1;
  const dx = e.movementX * 0.0022 * sensitivity * aimFactor;
  const dy = e.movementY * 0.0022 * sensitivity * aimFactor;
  player.yaw -= dx;
  player.pitch -= dy;
  player.pitch = THREE.MathUtils.clamp(player.pitch, -1.45, 1.45);
  turnAcc += Math.abs(dx) + Math.abs(dy);
  lookDXAcc += dx;
  lookDYAcc += dy;
});

document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) adsHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) adsHeld = false;
});

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    overlayEl.classList.add('hidden');
    hudEl.classList.remove('hidden');
    if (startTime === 0) startTime = performance.now();
  } else {
    mouseDown = false;
    adsHeld = false;
    for (const key of Object.keys(keys)) keys[key] = false;
    if (ready && !gameOver && !won) {
      showOverlay('GÖREV DURAKLATILDI', 'Devam etmek için göreve dön.', 'DEVAM ET');
    }
  }
});

deployBtn.addEventListener('click', () => {
  audio.init();
  if (gameOver || won) resetGame();
  renderer.domElement.requestPointerLock();
});

function showOverlay(title, text, btn) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  deployBtn.textContent = btn;
  overlayEl.classList.remove('hidden');
}

// ---------- shooting ----------
function enemyHitMeshes() {
  const out = [];
  if (!enemies) return out;
  for (let i = 0; i < enemies.list.length; i++) {
    const e = enemies.list[i];
    if (e.state === 'DEAD') continue;
    for (let j = 0; j < e.hitMeshes.length; j++) out.push(e.hitMeshes[j]);
  }
  return out;
}

function spawnDecal(hit) {
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  const pos = hit.point.clone().addScaledVector(normal, 0.003);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  const geo = new DecalGeometry(hit.object, pos, new THREE.Euler().setFromQuaternion(quat), new THREE.Vector3(0.09, 0.09, 0.09));
  const m = new THREE.Mesh(geo, M.decal);
  scene.add(m);
  decals.push(m);
  if (decals.length > 40) {
    const old = decals.shift();
    scene.remove(old);
    old.geometry.dispose();
  }
}

function spawnSparks(point, normal) {
  let s = null;
  for (let i = 0; i < sparkPool.length; i++) {
    if (sparkPool[i].life <= 0) { s = sparkPool[i]; break; }
  }
  if (!s) {
    if (sparkPool.length >= 10) return;
    const n = 12;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.02,
      map: makeSoftDotTexture(),
      color: 0xffc873,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    pts.visible = false;
    scene.add(pts);
    s = { pts, vel: [], life: 0 };
    for (let i = 0; i < n; i++) s.vel.push(new THREE.Vector3());
    sparkPool.push(s);
  }
  const arr = s.pts.geometry.attributes.position.array;
  for (let i = 0; i < s.vel.length; i++) {
    arr[i * 3] = point.x;
    arr[i * 3 + 1] = point.y;
    arr[i * 3 + 2] = point.z;
    s.vel[i].copy(normal).multiplyScalar(1.5 + Math.random() * 2);
    s.vel[i].x += (Math.random() - 0.5) * 2;
    s.vel[i].y += Math.random() * 2;
    s.vel[i].z += (Math.random() - 0.5) * 2;
  }
  s.pts.geometry.attributes.position.needsUpdate = true;
  s.pts.visible = true;
  s.life = 0.4;
}

function shootRay() {
  raycaster.far = Infinity;
  const hSpeed = Math.hypot(player.vel.x, player.vel.z);
  const spread = (adsHeld ? 0.001 : 0.005) + hSpeed * 0.0015;
  raycaster.setFromCamera(_v2.set((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread), camera);

  const targets = world.occluders.concat(enemyHitMeshes());
  const hits = raycaster.intersectObjects(targets, false);
  if (hits.length === 0) return;
  const h = hits[0];
  const enemy = h.object.userData.enemyRef;
  if (enemy) {
    const headPos = enemy.headWorldPos();
    const isHead = h.point.distanceTo(headPos) < 0.34;
    const wasAlive = enemy.state !== 'DEAD';
    enemy.takeDamage(40, isHead, h.point);
    audio.hitmarker(isHead);
    hitmarkT = 1;
    hitmarkerEl.style.color = isHead ? '#ff5a3c' : '#ffffff';
    if (wasAlive && enemy.state === 'DEAD') { kills++; checkWin(); }
  } else {
    spawnDecal(h);
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : _v3.set(0, 1, 0);
    spawnSparks(h.point, n);
    audio.impact();
  }
}

function onPlayerDamage(amount) {
  if (!player.alive) return;
  player.health -= amount;
  dmgFlash = Math.min(1, dmgFlash + 0.55);
  audio.hurt();
  if (player.health <= 0) {
    player.health = 0;
    player.alive = false;
    gameOver = true;
    document.exitPointerLock();
    showOverlay(
      'GÖREV BAŞARISIZ',
      'Etkisiz hâle getirilen hedef: ' + kills + ' / 6. Tekrar denemek için T tuşuna bas veya aşağıya tıkla.',
      'TEKRAR DENE'
    );
  }
}

function checkWin() {
  if (won || gameOver) return;
  if (kills >= 6) {
    won = true;
    document.exitPointerLock();
    const t = elapsed.toFixed(1);
    showOverlay(
      'BÖLGE TEMİZLENDİ',
      '6 hedef ' + t + ' saniyede etkisiz hâle getirildi. Atılan mermi: ' + shotsFired + '.',
      'TEKRAR OYNA'
    );
  }
}

// ---------- reset ----------
function resetGame() {
  player.pos.set(-13, 0, 0);
  player.vel.set(0, 0, 0);
  player.yaw = -Math.PI / 2;
  player.pitch = 0;
  player.health = 100;
  player.alive = true;
  player.crouch = false;
  player.lean = 0;
  player.eyeH = 1.62;
  player.bobT = 0;
  player.stepAcc = 0;
  mouseDown = false; adsHeld = false;
  if (flashlight) { flashlightOn = true; flashlight.group.visible = true; }
  kills = 0;
  shotsFired = 0;
  gameOver = false;
  won = false;
  startTime = performance.now();
  elapsed = 0;
  hintT = 8;
  hintEl.style.opacity = '';
  dmgFlash = 0;

  weapon.reset();
  for (let i = 0; i < decals.length; i++) {
    scene.remove(decals[i]);
    decals[i].geometry.dispose();
  }
  decals.length = 0;
  for (let i = 0; i < sparkPool.length; i++) {
    sparkPool[i].life = 0;
    sparkPool[i].pts.visible = false;
  }

  enemies.dispose();
  enemies = spawnEnemies(scene, soldierGltf, M, audio);
  if (locked) overlayEl.classList.add('hidden');
  else showOverlay('BODYCAM', 'Yeni görev hazır. Başlamak için göreve başla tuşuna bas.', 'GÖREVE BAŞLA');
}

// ---------- per-frame updates ----------
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _wish = new THREE.Vector3();
const _cameraPos = new THREE.Vector3();

function updatePlayer(dt) {
  const fwdIn = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
  const strIn = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
  player.sprint = !!(keys['ShiftLeft'] || keys['ShiftRight']) && fwdIn > 0 && !player.crouch && !adsHeld;

  _fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  _right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  _wish.set(0, 0, 0).addScaledVector(_fwd, fwdIn).addScaledVector(_right, strIn);
  if (_wish.lengthSq() > 0) _wish.normalize();

  let maxSpeed = 3.3;
  if (player.crouch) maxSpeed = 1.6;
  else if (player.sprint) maxSpeed = 5.2;
  else if (adsHeld) maxSpeed = 1.9;

  // Accelerate and brake towards the intended velocity rather than adding
  // momentum indefinitely; direction changes should feel immediate.
  const response = _wish.lengthSq() ? 13 : 17;
  player.vel.x = THREE.MathUtils.damp(player.vel.x, _wish.x * maxSpeed, response, dt);
  player.vel.z = THREE.MathUtils.damp(player.vel.z, _wish.z * maxSpeed, response, dt);

  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  resolveColliders(player.pos, player.radius, world.colliders);

  // lean + crouch smoothing
  const leanTarget = (keys['KeyE'] ? 1 : 0) - (keys['KeyQ'] ? 1 : 0);
  player.lean = THREE.MathUtils.damp(player.lean, leanTarget, 8, dt);
  const eyeTarget = player.crouch ? 1.02 : 1.62;
  player.eyeH = THREE.MathUtils.damp(player.eyeH, eyeTarget, 10, dt);

  // head bob + footsteps
  const speed = Math.hypot(player.vel.x, player.vel.z);
  player.bobT += dt * (2 + speed * 1.7);
  const bobY = Math.abs(Math.cos(player.bobT)) * 0.028 * Math.min(1, speed / 3);
  player.stepAcc += speed * dt;
  if (player.stepAcc > 2.3 && speed > 0.6) {
    player.stepAcc = 0;
    audio.footstep(player.sprint);
  }

  _cameraPos.set(
    player.pos.x + _right.x * player.lean * 0.38,
    player.pos.y + player.eyeH + bobY - Math.abs(player.lean) * 0.05,
    player.pos.z + _right.z * player.lean * 0.38
  );
  resolveColliders(_cameraPos, 0.14, world.colliders);
  camera.position.copy(_cameraPos);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  camera.rotation.z = -player.lean * 0.12;
  const targetFov = adsHeld ? 78 : (player.sprint ? 98 : 94);
  const fov = THREE.MathUtils.damp(camera.fov, targetFov, 10, dt);
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // firing
  if (mouseDown && player.alive && weapon.tryFire()) {
    shotsFired++;
    camera.updateWorldMatrix(true, false);
    shootRay();
    player.pitch = Math.min(1.45, player.pitch + (adsHeld ? 0.006 : 0.011));
    enemies.alertAll(player.pos, 20);
  }

  return speed;
}

function updateExposure(dt) {
  camera.getWorldDirection(_fwd);
  raycaster.set(camera.position, _fwd);
  raycaster.far = 9;
  const hits = raycaster.intersectObjects(world.occluders, false);
  const dist = hits.length ? hits[0].distance : 9;
  const target = THREE.MathUtils.clamp(1.0 + dist * 0.025, 1.0, 1.22);
  exposure = THREE.MathUtils.damp(exposure, target, 4, dt);
  postfx.setExposure(exposure);
  postfx.setGrain(0.01 + (1.22 - exposure) * 0.035);

  turnSpeed = THREE.MathUtils.damp(turnSpeed, turnAcc * 0.9, 8, dt);
  turnAcc = 0;
  lookDXAcc = 0;
  lookDYAcc = 0;
  postfx.setTurn(turnSpeed);
}

function updateHUD(dt) {
  if (locked && startTime > 0 && !gameOver && !won) elapsed += dt;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
  const ms = String(Math.floor((elapsed % 1) * 1000)).padStart(3, '0');
  clockEl.textContent = mm + ':' + ss + '.' + ms;

  ammoEl.textContent = weapon.isReloading() ? 'DOLDURULUYOR' : weapon.getAmmo() + ' / ' + weapon.getReserve();
  $('hud-status').textContent = Math.ceil(player.health) + ' CAN · ' + (6 - kills) + ' HEDEF';
  crosshairEl.style.opacity = adsHeld ? '0.35' : '0.85';
  healthFill.style.width = player.health + '%';

  // crosshair spread
  const hSpeed = Math.hypot(player.vel.x, player.vel.z);
  const spreadPx = 4 + hSpeed * 2.2 + (adsHeld ? -2 : 4);
  crosshairEl.style.setProperty('--sp', Math.max(2, spreadPx) + 'px');

  if (hitmarkT > 0) {
    hitmarkT = Math.max(0, hitmarkT - dt * 5);
    hitmarkerEl.style.opacity = hitmarkT;
  }
  if (dmgFlash > 0) {
    dmgFlash = Math.max(0, dmgFlash - dt * 1.6);
    dmgEl.style.opacity = dmgFlash * 0.75;
  }
  if (locked && hintT > 0) {
    hintT -= dt;
    if (hintT <= 0) hintEl.style.opacity = '0';
  }
}

// ---------- boot ----------
async function boot() {
  const assets = await loadAssets(renderer);
  soldierGltf = assets.soldierGltf;
  M = buildMaterials(assets.textures);
  if (assets.envMap) scene.environment = assets.envMap;

  world = buildWorld(scene, M, assets.props);

  // weapon flashlight rig rides the camera
  const rig = createFlashlightRig();
  flashlight = rig;
  camera.add(rig.group);

  weapon = createWeapon(camera, scene, M, audio, world.occluders, assets.pistol, assets.arms);
  enemies = spawnEnemies(scene, soldierGltf, M, audio);
  postfx = createPostFX(renderer, scene, camera);
  applyQuality();

  ready = true;
  loadingEl.classList.add('hidden');
  overlayEl.classList.remove('hidden');
  startTime = 0;

  const clock = new THREE.Clock();
  function loop() {
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    let speed = 0;
    if (locked && player.alive && !gameOver && !won) {
      speed = updatePlayer(dt);
      weapon.update(dt, {
        ads: adsHeld,
        sprint: player.sprint,
        crouch: player.crouch,
        lean: player.lean,
        speed,
        lookDX: lookDXAcc,
        lookDY: lookDYAcc,
      });
    } else {
      // idle camera drift behind overlay
      camera.position.set(player.pos.x, player.pos.y + player.eyeH, player.pos.z);
      camera.rotation.y = player.yaw;
      camera.rotation.x = player.pitch;
      camera.rotation.z = 0;
    }

    enemies.update(locked ? dt : 0, {
      playerPos: player.pos,
      playerAlive: locked && player.alive && !gameOver && !won,
      playerSpeed: speed,
      occluders: world.occluders,
      colliders: world.colliders,
      camera,
      time: t,
      onPlayerDamage,
    });
    world.update(dt, t);
    rig.coneMat.uniforms.uTime.value = t;

    // sparks
    for (let i = 0; i < sparkPool.length; i++) {
      const s = sparkPool[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.pts.visible = false;
        continue;
      }
      const arr = s.pts.geometry.attributes.position.array;
      for (let j = 0; j < s.vel.length; j++) {
        s.vel[j].y -= 9.8 * dt;
        arr[j * 3] += s.vel[j].x * dt;
        arr[j * 3 + 1] += s.vel[j].y * dt;
        arr[j * 3 + 2] += s.vel[j].z * dt;
      }
      s.pts.geometry.attributes.position.needsUpdate = true;
      s.pts.material.opacity = Math.min(1, s.life * 2.5);
    }

    updateExposure(dt);
    postfx.update(dt, t);
    updateHUD(dt);
    postfx.composer.render();
  }
  loop();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (postfx) postfx.resize(window.innerWidth, window.innerHeight);
});

boot().catch((error) => {
  console.error('Game initialization failed:', error);
  loadingEl.textContent = 'OYUN YÜKLENEMEDİ: ' + (error.message || error) + ' — Sayfayı yenileyin.';
});
