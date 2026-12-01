// js/weapon.js — canted tactical pistol/PDW viewmodel. All motion is driven
// by spring-damper oscillators (F = -k*x - c*v): sway, turn inertia, ADS
// upright alignment, recoil, slide blowback, lean, crouch, sprint.

import * as THREE from 'three';
import { makeStarTexture } from './materials.js';
import { createArms } from './arms.js';

const HIP_POS = new THREE.Vector3(0.26, -0.22, -0.42);
const ADS_POS = new THREE.Vector3(0, -0.055, -0.33);
const CANT = 0.42; // ~24 degrees

function spring(cur, vel, target, k, c, dt) {
  const a = -k * (cur - target) - c * vel;
  vel += a * dt;
  cur += vel * dt;
  return [cur, vel];
}

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export function createWeapon(camera, scene, M, audio, occluders, pistolGltf, armsGltf) {
  const group = new THREE.Group();
  const cantGroup = new THREE.Group();
  const slideGroup = new THREE.Group();
  group.add(cantGroup);
  cantGroup.add(slideGroup);
  camera.add(group);
  group.position.copy(HIP_POS);
  cantGroup.rotation.z = CANT;
  // A small local bounce light preserves the shape of the dark viewmodel
  // without washing out the room or casting more shadows.
  const bounce = new THREE.PointLight(0xcbd5e1, 0.14, 1.1, 2);
  bounce.position.set(0.05, 0.03, 0.1);
  camera.add(bounce);

  // ---- slide (extruded, serrated) ----
  const slideGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.046, 0.052, 0.012), {
    depth: 0.21,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 6,
  });
  slideGeo.translate(0, 0, -0.105);
  const slide = new THREE.Mesh(slideGeo, M.gunmetal);
  slideGroup.add(slide);

  // serration grooves (dark insets, rear sides)
  for (let i = 0; i < 7; i++) {
    for (let s = -1; s <= 1; s += 2) {
      const ser = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.03, 0.007), M.polymer);
      ser.position.set(s * 0.0235, 0, 0.045 + i * 0.011);
      slideGroup.add(ser);
    }
  }

  // barrel + muzzle
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.035, 12), M.steel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.005, -0.115);
  slideGroup.add(barrel);
  const muzzleRef = new THREE.Object3D();
  muzzleRef.position.set(0, 0.005, -0.14);
  slideGroup.add(muzzleRef);

  // sights + tritium
  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.013, 0.006), M.gunmetal);
  frontSight.position.set(0, 0.032, -0.095);
  slideGroup.add(frontSight);
  const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 8, 6), M.tritium);
  frontDot.position.set(0, 0.039, -0.095);
  slideGroup.add(frontDot);
  for (let s = -1; s <= 1; s += 2) {
    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.012, 0.008), M.gunmetal);
    rear.position.set(s * 0.013, 0.031, 0.085);
    slideGroup.add(rear);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 8, 6), M.tritium);
    dot.position.set(s * 0.013, 0.038, 0.085);
    slideGroup.add(dot);
  }

  // red-dot reflex optic
  const dotMount = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.02), M.gunmetal);
  dotMount.position.set(0, 0.032, 0.06);
  slideGroup.add(dotMount);
  const dotHousing = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.03, 0.034), M.gunmetal);
  dotHousing.position.set(0, 0.052, 0.06);
  slideGroup.add(dotHousing);
  const dotGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.024, 0.024),
    new THREE.MeshStandardMaterial({ color: 0x88aaff, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.1 })
  );
  dotGlass.position.set(0, 0.052, 0.044);
  slideGroup.add(dotGlass);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), M.redDot);
  dot.position.set(0, 0.052, 0.056);
  slideGroup.add(dot);

  // ---- frame, grip, trigger ----
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.19), M.polymer);
  frame.position.set(0, -0.04, 0);
  cantGroup.add(frame);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.09), M.gunmetal);
  rail.position.set(0, -0.058, -0.05);
  cantGroup.add(rail);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.115, 0.05), M.polymer);
  grip.position.set(0, -0.105, 0.048);
  grip.rotation.x = 0.22;
  cantGroup.add(grip);
  for (let i = 0; i < 3; i++) {
    const groove = new THREE.Mesh(new THREE.BoxGeometry(0.041, 0.006, 0.052), M.gunmetal);
    groove.position.set(0, -0.085 - i * 0.022, 0.038 + i * 0.005);
    groove.rotation.x = 0.22;
    cantGroup.add(groove);
  }
  const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.016, 0.056), M.gunmetal);
  magBase.position.set(0, -0.165, 0.06);
  magBase.rotation.x = 0.22;
  cantGroup.add(magBase);

  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.005, 8, 16, Math.PI), M.polymer);
  guard.position.set(0, -0.068, -0.012);
  guard.rotation.z = Math.PI;
  cantGroup.add(guard);
  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.02, 0.006), M.gunmetal);
  trigger.position.set(0, -0.062, -0.008);
  cantGroup.add(trigger);

  // X300 tactical light
  const x300 = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 0.07), M.polymer);
  x300.position.set(0, -0.078, -0.06);
  cantGroup.add(x300);
  const x300Lens = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 12), M.lens);
  x300Lens.rotation.x = Math.PI / 2;
  x300Lens.position.set(0, -0.078, -0.096);
  cantGroup.add(x300Lens);

  // Prefer the real PBR handgun; keep the procedural model as an offline fallback.
  if (pistolGltf) {
    cantGroup.traverse((object) => { if (object.isMesh) object.visible = false; });
    const model = pistolGltf.scene.clone(true);
    model.position.y = -0.04;
    model.traverse((object) => {
      if (object.isMesh) { object.castShadow = false; object.receiveShadow = false; }
    });
    cantGroup.add(model);
  }

  // ---- fallback gloved hands ----
  const handGroup = new THREE.Group();
  cantGroup.add(handGroup);
  function finger(points, r) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, r || 0.008, 6, false), M.glove);
    handGroup.add(m);
    return m;
  }
  // Sleeves continue to the camera edge, so the viewmodel does not appear
  // to be a floating pistol when the player moves or aims.
  const sleeve = (points) => {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.033, 10, false), M.uniform);
    handGroup.add(mesh);
  };
  sleeve([[0.01, -0.14, 0.09], [0.07, -0.2, 0.24], [0.12, -0.28, 0.48]]);
  sleeve([[0.01, -0.09, -0.04], [-0.04, -0.18, 0.18], [-0.12, -0.27, 0.48]]);
  // right hand on grip
  const palmR = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.085, 0.05), M.glove);
  palmR.position.set(0.005, -0.1, 0.08);
  palmR.rotation.x = 0.22;
  handGroup.add(palmR);
  for (let i = 0; i < 4; i++) {
    const y = -0.075 - i * 0.02;
    finger([[0.028, y, 0.075], [0.034, y, 0.04], [0.022, y, 0.012], [-0.008, y, 0.008], [-0.024, y, 0.035]]);
  }
  finger([[-0.02, -0.06, 0.06], [-0.03, -0.08, 0.03], [-0.028, -0.11, 0.0]], 0.0075); // thumb
  // left support hand under slide
  const palmL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.04, 0.07), M.glove);
  palmL.position.set(0.012, -0.085, -0.045);
  palmL.rotation.z = 0.3;
  handGroup.add(palmL);
  for (let i = 0; i < 3; i++) {
    const z = -0.02 - i * 0.022;
    finger([[0.03, -0.085, z], [0.032, -0.05, z], [0.02, -0.02, z], [-0.005, -0.005, z]]);
  }
  finger([[0.01, -0.06, -0.075], [0.005, -0.03, -0.08], [0.0, -0.005, -0.075]], 0.0075);

  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  const arms = createArms(camera, cantGroup, armsGltf);
  if (arms) handGroup.visible = false;

  // ---- muzzle flash ----
  const flashLight = new THREE.PointLight(0xffc873, 0, 9, 2);
  flashLight.position.set(0, 0.005, -0.17);
  cantGroup.add(flashLight);
  const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeStarTexture(),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  flashSprite.position.set(0, 0.005, -0.17);
  flashSprite.scale.set(0.001, 0.001, 0.001);
  cantGroup.add(flashSprite);

  // ---- brass pool ----
  const brassPool = [];
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.018, 8), M.brass);
    m.visible = false;
    scene.add(m);
    brassPool.push({
      m,
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      life: 0,
    });
  }

  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  function ejectBrass() {
    let b = null;
    for (let i = 0; i < brassPool.length; i++) {
      if (brassPool[i].life <= 0) { b = brassPool[i]; break; }
    }
    if (!b) b = brassPool[0];
    camera.getWorldQuaternion(_q);
    _v1.set(0.03, 0.02, 0.02);
    slideGroup.localToWorld(_v1);
    b.m.position.copy(_v1);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(_q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(_q);
    b.vel.copy(right).multiplyScalar(1.0 + Math.random() * 0.6)
      .addScaledVector(up, 1.3 + Math.random() * 0.7)
      .addScaledVector(back, 0.35);
    b.angVel.set((Math.random() - 0.5) * 32, (Math.random() - 0.5) * 32, (Math.random() - 0.5) * 32);
    b.m.visible = true;
    b.life = 4;
  }

  // ---- spring state ----
  const st = {
    px: HIP_POS.x, py: HIP_POS.y, pz: HIP_POS.z, vx: 0, vy: 0, vz: 0,
    rx: 0, ry: 0, vrx: 0, vry: 0,
    slide: 0, slideV: 0,
    recoil: 0, recoilV: 0,
    cant: CANT, cantV: 0,
    swayX: 0, swayY: 0, swayVX: 0, swayVY: 0,
    ads: 0,
    bobT: 0,
    flash: 0,
    cooldown: 0,
    reloading: 0,
    ammo: 17,
    reserve: 68,
  };

  const raycaster = new THREE.Raycaster();
  const _fwd = new THREE.Vector3();

  function tryFire() {
    if (st.reloading > 0 || st.cooldown > 0) return false;
    if (st.ammo <= 0) {
      audio.dryFire();
      st.cooldown = 0.28;
      startReload();
      return false;
    }
    st.ammo--;
    st.cooldown = 0.115;
    st.recoilV += 2.4;
    st.vrx += 0.5 + Math.random() * 0.22;
    st.vry += (Math.random() - 0.5) * 0.16;
    st.slideV += 9;
    st.flash = 1;
    audio.shoot();
    ejectBrass();
    return true;
  }

  function startReload() {
    if (st.reloading > 0 || st.reserve <= 0 || st.ammo >= 17) return;
    st.reloading = 1.5;
    audio.reloadStart();
  }

  function update(dt, ctx) {
    st.cooldown = Math.max(0, st.cooldown - dt);

    // reload timer
    if (st.reloading > 0) {
      st.reloading -= dt;
      if (st.reloading <= 0) {
        const take = Math.min(17 - st.ammo, st.reserve);
        st.ammo += take;
        st.reserve -= take;
        audio.reloadEnd();
      }
    }

    // ADS amount
    st.ads = THREE.MathUtils.damp(st.ads, ctx.ads ? 1 : 0, 14, dt);
    const ads = st.ads;

    // bob
    st.bobT += dt * (2 + ctx.speed * 1.7);
    const bobAmp = (0.004 + ctx.speed * 0.0022) * (1 - ads * 0.75);
    const bobX = Math.sin(st.bobT) * bobAmp;
    const bobY = Math.abs(Math.cos(st.bobT)) * bobAmp * 0.8;

    // sway from look velocity
    st.swayVX += -ctx.lookDX * 2.4;
    st.swayVY += -ctx.lookDY * 2.4;
    let r = spring(st.swayX, st.swayVX, 0, 55, 9, dt);
    st.swayX = r[0]; st.swayVX = r[1];
    r = spring(st.swayY, st.swayVY, 0, 55, 9, dt);
    st.swayY = r[0]; st.swayVY = r[1];

    // recoil + rotation springs
    r = spring(st.recoil, st.recoilV, 0, 150, 13, dt);
    st.recoil = r[0]; st.recoilV = r[1];
    r = spring(st.rx, st.vrx, 0, 130, 12, dt);
    st.rx = r[0]; st.vrx = r[1];
    r = spring(st.ry, st.vry, 0, 130, 12, dt);
    st.ry = r[0]; st.vry = r[1];

    // slide blowback
    r = spring(st.slide, st.slideV, 0, 200, 15, dt);
    st.slide = r[0]; st.slideV = r[1];

    // cant: upright on ADS, ~24deg at hip; counter-roll with lean
    const cantTarget = CANT * (1 - ads) - ctx.lean * 0.08 + (ctx.sprint ? 0.12 : 0);
    r = spring(st.cant, st.cantV, cantTarget, 60, 10, dt);
    st.cant = r[0]; st.cantV = r[1];

    // base position (hip <-> ADS), sprint lowers, reload dips
    let bx = THREE.MathUtils.lerp(HIP_POS.x, ADS_POS.x, ads);
    let by = THREE.MathUtils.lerp(HIP_POS.y, ADS_POS.y, ads);
    let bz = THREE.MathUtils.lerp(HIP_POS.z, ADS_POS.z, ads);
    let reloadDip = 0;
    if (ctx.sprint) by -= 0.07;
    if (ctx.crouch) by -= 0.03;
    if (st.reloading > 0) {
      reloadDip = Math.sin((1 - st.reloading / 1.5) * Math.PI);
      by -= reloadDip * 0.13;
    }

    // position springs toward (base + bob + recoil kick)
    r = spring(st.px, st.vx, bx + bobX, 90, 14, dt);
    st.px = r[0]; st.vx = r[1];
    r = spring(st.py, st.vy, by - bobY, 90, 14, dt);
    st.py = r[0]; st.vy = r[1];
    r = spring(st.pz, st.vz, bz + st.recoil * 0.035, 90, 14, dt);
    st.pz = r[0]; st.vz = r[1];

    group.position.set(st.px, st.py, st.pz);
    group.rotation.set(st.rx + reloadDip * 0.35 + st.swayY * 0.06, st.ry + st.swayX * 0.06, 0);
    cantGroup.rotation.z = st.cant;
    slideGroup.position.z = st.slide * 0.035;

    // wall clamp: pull viewmodel back when close to geometry
    camera.getWorldDirection(_fwd);
    raycaster.set(camera.position, _fwd);
    raycaster.far = 0.8;
    const hits = raycaster.intersectObjects(occluders, false);
    if (hits.length > 0 && hits[0].distance < 0.8) {
      group.position.z += (0.8 - hits[0].distance) * 0.85;
    }

    if (arms) arms.update();

    // muzzle flash decay
    st.flash = Math.max(0, st.flash - dt * 7);
    flashLight.intensity = st.flash * 26;
    const fs = 0.22 + st.flash * 0.4;
    flashSprite.scale.set(fs, fs, fs);
    flashSprite.material.opacity = st.flash;
    flashSprite.material.rotation = Math.random() * Math.PI * 2;

    // brass physics
    for (let i = 0; i < brassPool.length; i++) {
      const b = brassPool[i];
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.m.visible = false;
        continue;
      }
      b.vel.y -= 9.8 * dt;
      b.m.position.addScaledVector(b.vel, dt);
      b.m.rotation.x += b.angVel.x * dt;
      b.m.rotation.y += b.angVel.y * dt;
      b.m.rotation.z += b.angVel.z * dt;
      if (b.m.position.y < 0.012) {
        b.m.position.y = 0.012;
        if (Math.abs(b.vel.y) > 0.9) audio.clink();
        b.vel.y *= -0.35;
        b.vel.x *= 0.7;
        b.vel.z *= 0.7;
        b.angVel.multiplyScalar(0.55);
      }
    }
  }

  function reset() {
    st.px = HIP_POS.x; st.py = HIP_POS.y; st.pz = HIP_POS.z;
    st.vx = 0; st.vy = 0; st.vz = 0;
    st.ads = 0; st.cant = CANT; st.cantV = 0;
    group.position.copy(HIP_POS);
    st.ammo = 17;
    st.reserve = 68;
    st.reloading = 0;
    st.cooldown = 0;
    st.recoil = 0; st.recoilV = 0;
    st.slide = 0; st.slideV = 0;
    st.rx = 0; st.ry = 0; st.vrx = 0; st.vry = 0;
    for (let i = 0; i < brassPool.length; i++) {
      brassPool[i].life = 0;
      brassPool[i].m.visible = false;
    }
  }

  return {
    group,
    update,
    tryFire,
    startReload,
    reset,
    getAmmo: () => st.ammo,
    getReserve: () => st.reserve,
    isReloading: () => st.reloading > 0,
  };
}
