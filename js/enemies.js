// js/enemies.js — 6 rigged enemies cloned from Soldier.glb via
// SkeletonUtils.clone. Darkened/desaturated uniforms, AnimationMixer
// Idle/Run, live pixelated mosaic censor tracking mixamorigHead, LOS
// raycast combat (GUARD -> ALERT -> ENGAGE), telegraphed bursts, 2.5x
// headshots, blood impacts and collapse death physics.

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { resolveColliders } from './world.js';
import { makeSoftDotTexture } from './materials.js';

const SPAWNS = [
  { x: -9, z: -3.6, yaw: Math.PI },   // Room A, facing door
  { x: -1, z: 3.6, yaw: 0 },          // Room B, facing north
  { x: 7, z: -3.6, yaw: Math.PI / 2 },// Room C, facing west
  { x: -3, z: 0, yaw: Math.PI / 2 },  // hallway mid, facing west
  { x: 11, z: 0, yaw: Math.PI / 2 },  // hallway east, facing west
  { x: 12.2, z: 2.9, yaw: 0 },        // alcove, facing north
];

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _cv1 = new THREE.Vector3();
const _cv2 = new THREE.Vector3();
const _cv3 = new THREE.Vector3();
const _ray = new THREE.Raycaster();

function makeCensorMaterial(seed) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
    },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() {',
      '  vUv = uv;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime;',
      'uniform float uSeed;',
      'varying vec2 vUv;',
      'float hash(vec2 p) {',
      '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);',
      '}',
      'void main() {',
      '  vec2 cell = floor(vUv * vec2(10.0, 10.0));',
      '  float t = floor(uTime * 6.0);',
      '  float h = hash(cell + uSeed * 17.0 + t * 0.37);',
      '  vec3 skin = vec3(0.74, 0.56, 0.44);',
      '  vec3 dark = vec3(0.12, 0.10, 0.09);',
      '  vec3 cloth = vec3(0.24, 0.27, 0.21);',
      '  vec3 col = mix(dark, skin, step(0.35, h));',
      '  col = mix(col, cloth, step(0.75, h));',
      '  col *= 0.82 + 0.36 * h;',
      '  gl_FragColor = vec4(col, 1.0);',
      '}',
    ].join('\n'),
  });
}

function findClip(animations, needle, fallbackIdx) {
  if (!animations || animations.length === 0) return null;
  const n = needle.toLowerCase();
  for (let i = 0; i < animations.length; i++) {
    if (animations[i].name && animations[i].name.toLowerCase().includes(n)) {
      return animations[i];
    }
  }
  if (fallbackIdx >= 0 && fallbackIdx < animations.length) return animations[fallbackIdx];
  return animations[0];
}

// Procedural fallback soldier (used only if Soldier.glb fails to load)
function buildFallbackSoldier(M) {
  const g = new THREE.Group();
  const mat = M.uniform;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.6, 0.24), mat);
  torso.position.y = 1.15;
  g.add(torso);
  const head = new THREE.Object3D();
  head.position.set(0, 1.62, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mat);
  head.add(skull);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.polymer);
  helmet.position.y = 0.02;
  head.add(helmet);
  g.add(head);

  const limbs = { legs: [], arms: [] };
  for (let s = -1; s <= 1; s += 2) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.11, 0.85, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 0.18), mat);
    leg.position.y = -0.425;
    hip.add(leg);
    g.add(hip);
    limbs.legs.push(hip);

    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.26, 1.4, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.12), mat);
    arm.position.y = -0.31;
    shoulder.add(arm);
    g.add(shoulder);
    limbs.arms.push(shoulder);
  }
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { group: g, head, limbs };
}

export function spawnEnemies(scene, gltf, M, audio, callbacks) {
  const onKilled = callbacks && callbacks.onKilled ? callbacks.onKilled : function () {};
  const list = [];
  const censorMats = [];
  const bloodTex = makeSoftDotTexture();

  // blood burst pool (sprites)
  const bursts = [];
  for (let i = 0; i < 8; i++) {
    const sprites = [];
    for (let j = 0; j < 7; j++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: bloodTex,
        color: 0x5a0d08,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }));
      sp.scale.set(0.12, 0.12, 0.12);
      sp.visible = false;
      scene.add(sp);
      sprites.push({ sp, vel: new THREE.Vector3(), life: 0 });
    }
    bursts.push(sprites);
  }
  let burstIdx = 0;
  function bloodBurst(point) {
    const sprites = bursts[burstIdx];
    burstIdx = (burstIdx + 1) % bursts.length;
    for (let i = 0; i < sprites.length; i++) {
      const s = sprites[i];
      s.sp.visible = true;
      s.sp.position.copy(point);
      s.vel.set((Math.random() - 0.5) * 2.4, Math.random() * 2.2, (Math.random() - 0.5) * 2.4);
      s.life = 0.45 + Math.random() * 0.25;
      s.sp.material.opacity = 0.9;
      const sc = 0.08 + Math.random() * 0.14;
      s.sp.scale.set(sc, sc, sc);
    }
  }

  function makeEnemy(def, idx) {
    const root = new THREE.Group();
    root.position.set(def.x, 0, def.z);
    root.rotation.y = def.yaw;
    scene.add(root);

    let head = null;
    let mixer = null;
    let idleAction = null;
    let runAction = null;
    let procedural = false;
    let limbs = null;
    const hitMeshes = [];

    if (gltf) {
      const clone = SkeletonUtils.clone(gltf.scene);
      // Measure the posed skinned vertices, not the stale bind-pose bounding
      // box from the GLB. The latter made soldiers nearly five times too tall.
      mixer = new THREE.AnimationMixer(clone);
      const idleClip = findClip(gltf.animations, 'idle', 0);
      const runClip = findClip(gltf.animations, 'run', 1);
      if (idleClip) {
        idleAction = mixer.clipAction(idleClip);
        idleAction.play();
      }
      if (runClip) {
        runAction = mixer.clipAction(runClip);
        runAction.enabled = false;
      }
      mixer.update(0);
      clone.updateMatrixWorld(true);
      clone.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.update(); });
      const bbox = new THREE.Box3().setFromObject(clone, true);
      const h = Math.max(0.01, bbox.max.y - bbox.min.y);
      const scale = 1.78 / h;
      clone.scale.setScalar(scale);
      clone.position.set(-(bbox.min.x + bbox.max.x) * 0.5 * scale, -bbox.min.y * scale, -(bbox.min.z + bbox.max.z) * 0.5 * scale);

      const gray = new THREE.Color(0x555555);
      clone.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.isSkinnedMesh) { o.boundingBox = null; o.boundingSphere = null; }
          o.material = o.material.clone();
          o.material.color.multiplyScalar(0.55);
          o.material.color.lerp(gray, 0.35);
          o.material.roughness = Math.min(1, (o.material.roughness || 0.8) + 0.15);
          o.userData.enemyRef = null; // filled below
          hitMeshes.push(o);
        }
      });
      root.add(clone);

      head = clone.getObjectByName('mixamorigHead');
      if (!head) {
        clone.traverse((o) => {
          if (!head && o.name && /head/i.test(o.name)) head = o;
        });
      }
      if (!head) {
        head = new THREE.Object3D();
        head.position.set(0, 1.62, 0);
        root.add(head);
      }
    } else {
      const fb = buildFallbackSoldier(M);
      root.add(fb.group);
      head = fb.head;
      limbs = fb.limbs;
      procedural = true;
      fb.group.traverse((o) => {
        if (o.isMesh) hitMeshes.push(o);
      });
    }

    // rifle + muzzle (root space, forward = -z)
    const rifle = new THREE.Group();
    rifle.position.set(0.16, 1.38, -0.3);
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.55), M.polymer);
    const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), M.gunmetal);
    rBarrel.rotation.x = Math.PI / 2;
    rBarrel.position.z = -0.36;
    const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.07), M.gunmetal);
    rMag.position.set(0, -0.1, -0.02);
    rifle.add(rBody, rBarrel, rMag);
    rifle.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    root.add(rifle);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.16, 1.4, -0.78);
    root.add(muzzle);
    const muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: bloodTex,
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    muzzleFlash.scale.set(0.001, 0.001, 0.001);
    muzzle.add(muzzleFlash);

    // mosaic censor plane (scene space, billboarded to camera)
    const censorMat = makeCensorMaterial(idx * 3.7 + 1);
    censorMats.push(censorMat);
    const censor = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), censorMat);
    scene.add(censor);

    const enemy = {
      root,
      head,
      muzzle,
      muzzleFlash,
      censor,
      hitMeshes,
      mixer,
      idleAction,
      runAction,
      procedural,
      limbs,
      rifle,
      state: 'GUARD',
      health: 100,
      yaw: def.yaw,
      homeYaw: def.yaw,
      seed: idx * 7.3 + 1,
      lastKnown: new THREE.Vector3(def.x, 0, def.z),
      alertT: 0,
      loseT: 0,
      fireState: 'idle',
      fireT: 0,
      burstLeft: 0,
      cooldown: 1 + Math.random(),
      deathT: 0,
      flashT: 0,
      moving: false,
      walkPhase: Math.random() * 10,
    };
    for (let i = 0; i < hitMeshes.length; i++) {
      hitMeshes[i].userData.enemyRef = enemy;
    }

    enemy.headWorldPos = function () {
      return head.getWorldPosition(new THREE.Vector3());
    };
    enemy.takeDamage = function (dmg, isHead, point) {
      if (enemy.state === 'DEAD') return;
      enemy.health -= dmg * (isHead ? 2.5 : 1);
      if (point) bloodBurst(point);
      if (enemy.health <= 0) {
        enemy.state = 'DEAD';
        enemy.deathT = 0;
        if (enemy.mixer) enemy.mixer.stopAllAction();
        // drop rifle
        rifle.getWorldPosition(_v1);
        scene.attach(rifle);
        rifle.position.y = 0.12;
        rifle.rotation.set(0.4, Math.random() * 3, 1.2);
        onKilled(enemy);
      } else {
        enemy.state = 'ENGAGE';
      }
    };
    return enemy;
  }

  for (let i = 0; i < SPAWNS.length; i++) {
    list.push(makeEnemy(SPAWNS[i], i));
  }

  function canSee(enemy, playerPos, occluders) {
    const headPos = enemy.head.getWorldPosition(_cv1);
    _cv2.set(playerPos.x, playerPos.y + 1.35, playerPos.z);
    const dist = headPos.distanceTo(_cv2);
    if (dist > 26) return false;
    if (enemy.state === 'GUARD') {
      _cv3.copy(_cv2).sub(headPos).normalize();
      const fx = -Math.sin(enemy.yaw);
      const fz = -Math.cos(enemy.yaw);
      if (fx * _cv3.x + fz * _cv3.z < 0.3) return false;
    }
    _cv3.copy(_cv2).sub(headPos).normalize();
    _ray.set(headPos, _cv3);
    _ray.far = dist - 0.25;
    const hits = _ray.intersectObjects(occluders, false);
    return hits.length === 0;
  }

  function faceToward(enemy, target, dt, rate) {
    const dx = target.x - enemy.root.position.x;
    const dz = target.z - enemy.root.position.z;
    const want = Math.atan2(-dx, -dz);
    let diff = want - enemy.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    enemy.yaw += diff * Math.min(1, rate * dt);
    enemy.root.rotation.y = enemy.yaw;
  }

  function setAnim(enemy, run) {
    if (enemy.procedural) {
      enemy.moving = run;
      return;
    }
    if (!enemy.mixer) return;
    if (run && enemy.runAction && enemy.idleAction) {
      if (!enemy.runAction.isRunning()) {
        enemy.runAction.reset().fadeIn(0.2).play();
        enemy.idleAction.fadeOut(0.2);
      }
    } else if (enemy.idleAction) {
      if (!enemy.idleAction.isRunning()) {
        enemy.idleAction.reset().fadeIn(0.2).play();
        if (enemy.runAction) enemy.runAction.fadeOut(0.2);
      }
    }
  }

  function updateEnemy(enemy, dt, ctx) {
    const pos = enemy.root.position;

    if (enemy.state === 'DEAD') {
      enemy.deathT += dt;
      const k = Math.min(1, enemy.deathT / 0.7);
      const ease = 1 - Math.pow(1 - k, 3);
      enemy.root.rotation.x = -ease * Math.PI * 0.48;
      if (enemy.deathT > 0.9) enemy.censor.visible = false;
      enemy.censor.position.copy(enemy.headWorldPos());
      enemy.censor.lookAt(ctx.camera.position);
      return;
    }

    const toPlayer = _v1.set(ctx.playerPos.x - pos.x, 0, ctx.playerPos.z - pos.z);
    const dist = toPlayer.length();
    const sees = ctx.playerAlive && canSee(enemy, ctx.playerPos, ctx.occluders);

    enemy.moving = false;

    if (enemy.state === 'GUARD') {
      // idle scan
      enemy.yaw = enemy.homeYaw + Math.sin(ctx.time * 0.4 + enemy.seed) * 0.5;
      enemy.root.rotation.y = enemy.yaw;
      setAnim(enemy, false);
      if (sees) {
        enemy.state = 'ALERT';
        enemy.lastKnown.copy(ctx.playerPos);
        enemy.alertT = 0;
        enemy.loseT = 0;
      }
    } else if (enemy.state === 'ALERT') {
      faceToward(enemy, enemy.lastKnown, dt, 5);
      setAnim(enemy, false);
      if (sees) {
        enemy.lastKnown.copy(ctx.playerPos);
        enemy.alertT += dt;
        enemy.loseT = 0;
        if (enemy.alertT > 0.7) {
          enemy.state = 'ENGAGE';
          enemy.cooldown = 0.8;
        }
      } else {
        enemy.loseT += dt;
        if (enemy.loseT > 2.5) enemy.state = 'GUARD';
      }
    } else if (enemy.state === 'ENGAGE') {
      if (sees) {
        enemy.lastKnown.copy(ctx.playerPos);
        enemy.loseT = 0;
      } else {
        enemy.loseT += dt;
        if (enemy.loseT > 3) {
          enemy.state = 'ALERT';
          enemy.alertT = 0;
          enemy.fireState = 'idle';
        }
      }
      const target = sees ? ctx.playerPos : enemy.lastKnown;
      faceToward(enemy, target, dt, 7);
      if (dist > 7 && ctx.playerAlive && sees) {
        // advance with run anim
        _v2.copy(toPlayer).normalize();
        pos.addScaledVector(_v2, 2.4 * dt);
        resolveColliders(pos, 0.32, ctx.colliders);
        enemy.moving = true;
        setAnim(enemy, true);
      } else {
        setAnim(enemy, false);
      }

      // fire control: telegraphed bursts
      enemy.cooldown -= dt;
      if (enemy.fireState === 'idle') {
        if (sees && dist < 24 && enemy.cooldown <= 0) {
          enemy.fireState = 'aim';
          enemy.fireT = 0.5;
        }
      } else if (enemy.fireState === 'aim') {
        enemy.fireT -= dt;
        if (enemy.fireT < 0.1) {
          enemy.muzzleFlash.material.opacity = 0.5;
          enemy.muzzleFlash.scale.set(0.18, 0.18, 0.18);
        }
        if (enemy.fireT <= 0) {
          enemy.fireState = 'burst';
          enemy.burstLeft = 2;
          enemy.fireT = 0;
        }
      } else if (enemy.fireState === 'burst') {
        enemy.fireT -= dt;
        if (enemy.fireT <= 0 && enemy.burstLeft > 0) {
          enemy.fireT = 0.12;
          enemy.burstLeft--;
          enemy.muzzleFlash.material.opacity = 1;
          enemy.muzzleFlash.scale.set(0.3, 0.3, 0.3);
          enemy.flashT = 0.06;
          audio.enemyShoot(dist);
          if (sees && ctx.playerAlive) {
            const p = Math.max(0.05, Math.min(0.33, 0.4 - dist * 0.012 - ctx.playerSpeed * 0.035));
            if (Math.random() < p) {
              ctx.onPlayerDamage(5 + Math.random() * 5);
            }
          }
          if (enemy.burstLeft <= 0) {
            enemy.fireState = 'idle';
            enemy.cooldown = 1.5 + Math.random() * 1.1;
          }
        }
      }
    }

    // keep off the player
    if (dist < 0.8 && dist > 0.001) {
      _v2.copy(toPlayer).normalize();
      pos.addScaledVector(_v2, -(0.8 - dist));
    }

    // muzzle flash decay
    if (enemy.flashT > 0) {
      enemy.flashT -= dt;
      if (enemy.flashT <= 0) {
        enemy.muzzleFlash.material.opacity = 0;
        enemy.muzzleFlash.scale.set(0.001, 0.001, 0.001);
      }
    }

    // procedural fallback animation
    if (enemy.procedural && enemy.limbs) {
      enemy.walkPhase += dt * (enemy.moving ? 9 : 1.6);
      const sw = enemy.moving ? 0.55 : 0.06;
      enemy.limbs.legs[0].rotation.x = Math.sin(enemy.walkPhase) * sw;
      enemy.limbs.legs[1].rotation.x = -Math.sin(enemy.walkPhase) * sw;
      enemy.limbs.arms[0].rotation.x = -Math.sin(enemy.walkPhase) * sw * 0.7;
      enemy.limbs.arms[1].rotation.x = Math.sin(enemy.walkPhase) * sw * 0.7;
    }

    if (enemy.mixer) {
      enemy.mixer.update(dt);
      // Animation changes the skinned hit surface; invalidate the cached
      // raycast sphere so shots are tested against the current pose.
      for (const mesh of enemy.hitMeshes) if (mesh.isSkinnedMesh) mesh.boundingSphere = null;
    }

    // censor tracks head, billboarded
    enemy.censor.position.copy(enemy.headWorldPos());
    enemy.censor.lookAt(ctx.camera.position);
  }

  function update(dt, ctx) {
    for (let i = 0; i < list.length; i++) {
      updateEnemy(list[i], dt, ctx);
    }
    // separation
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.state === 'DEAD') continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.state === 'DEAD') continue;
        const dx = b.root.position.x - a.root.position.x;
        const dz = b.root.position.z - a.root.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.49 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (0.7 - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.root.position.x -= nx * push;
          a.root.position.z -= nz * push;
          b.root.position.x += nx * push;
          b.root.position.z += nz * push;
        }
      }
    }
    // blood bursts
    for (let i = 0; i < bursts.length; i++) {
      const sprites = bursts[i];
      for (let j = 0; j < sprites.length; j++) {
        const s = sprites[j];
        if (s.life <= 0) continue;
        s.life -= dt;
        if (s.life <= 0) {
          s.sp.visible = false;
          s.sp.material.opacity = 0;
          continue;
        }
        s.vel.y -= 6 * dt;
        s.sp.position.addScaledVector(s.vel, dt);
        s.sp.material.opacity = Math.min(0.9, s.life * 2);
      }
    }
    // censor time
    for (let i = 0; i < censorMats.length; i++) {
      censorMats[i].uniforms.uTime.value = ctx.time;
    }
  }

  function alertAll(pos, radius) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.state === 'DEAD') continue;
      const d = e.root.position.distanceTo(pos);
      if (d < radius && e.state === 'GUARD') {
        e.state = 'ALERT';
        e.lastKnown.copy(pos);
        e.loseT = 0;
      }
    }
  }

  function dispose() {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      scene.remove(e.root);
      scene.remove(e.rifle); // dead enemies drop their weapon into scene space
      scene.remove(e.censor);
    }
    for (let i = 0; i < bursts.length; i++) {
      for (let j = 0; j < bursts[i].length; j++) {
        scene.remove(bursts[i][j].sp);
      }
    }
  }

  return { list, update, alertAll, dispose };
}
