// js/world.js — claustrophobic multi-room CQB building: hallway, 3 rooms,
// exit alcove. Packed with architectural detail, AAA lighting (RectAreaLight
// panels, flickering tungsten bulbs, weapon flashlight with gobo + volumetric
// cone, drifting dust) and circle-vs-AABB sliding collision.

import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { makeCanvas, makeSoftDotTexture } from './materials.js';

export const HALL = { x1: -14, x2: 14, z1: -1.6, z2: 1.6 };
export const WALL_H = 2.8;
export const WALL_T = 0.2;
export const DOOR_H = 2.1;

// Circle-vs-AABB push-out (sliding). pos is a Vector3 (uses x/z).
export function resolveColliders(pos, radius, colliders) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const nx = Math.max(c.minX, Math.min(pos.x, c.maxX));
    const nz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    const dx = pos.x - nx;
    const dz = pos.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 < radius * radius) {
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = nx + (dx / d) * radius;
        pos.z = nz + (dz / d) * radius;
      } else {
        const pushL = pos.x - c.minX;
        const pushR = c.maxX - pos.x;
        const pushB = pos.z - c.minZ;
        const pushF = c.maxZ - pos.z;
        const m = Math.min(pushL, pushR, pushB, pushF);
        if (m === pushL) pos.x = c.minX - radius;
        else if (m === pushR) pos.x = c.maxX + radius;
        else if (m === pushB) pos.z = c.minZ - radius;
        else pos.z = c.maxZ + radius;
      }
    }
  }
}

function makeGoboTexture() {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 122);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // faint ring (LED reflector edge)
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();
  return new THREE.CanvasTexture(c);
}

export function createFlashlightRig() {
  const g = new THREE.Group();

  const spot = new THREE.SpotLight(0xfff1d6, 95, 26, 0.46, 0.6, 1.7);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.02;
  spot.shadow.camera.near = 0.1;
  spot.shadow.camera.far = 26;
  spot.map = makeGoboTexture();

  const target = new THREE.Object3D();
  target.position.set(0, 0, -6);
  g.add(spot);
  g.add(target);
  spot.target = target;

  // Volumetric dust beam cone (apex at light, widening forward)
  const coneLen = 9;
  const coneR = Math.tan(0.46) * coneLen;
  const coneGeo = new THREE.CylinderGeometry(0.02, coneR, coneLen, 24, 1, true);
  coneGeo.translate(0, -coneLen / 2, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffe9c4) },
      uIntensity: { value: 0.002 },
      uTime: { value: 0 },
    },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() {',
      '  vUv = uv;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;',
      'uniform float uIntensity;',
      'uniform float uTime;',
      'varying vec2 vUv;',
      'void main() {',
      '  float a = pow(vUv.y, 2.2) * uIntensity;',
      '  a *= 0.92 + 0.08 * sin(uTime * 7.0 + vUv.x * 40.0);',
      '  gl_FragColor = vec4(uColor, a);',
      '}',
    ].join('\n'),
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  g.add(cone);

  return { group: g, spot, coneMat };
}

export function buildWorld(scene, M, props = {}) {
  RectAreaLightUniformsLib.init();

  const colliders = [];
  const occluders = [];
  const bulbs = [];
  const H = WALL_H;
  const T = WALL_T;

  function box(w, h, d, mat, x, y, z, opts) {
    const o = opts || {};
    const geometry = new THREE.BoxGeometry(w, h, d);
    if (mat === M.wall) {
      // BoxGeometry's default UVs stretch one texture across an entire wall.
      // Use a consistent metre scale instead, including on the short end faces.
      const pos = geometry.attributes.position, normal = geometry.attributes.normal, uv = geometry.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const horizontal = Math.abs(normal.getX(i)) > 0.5 ? pos.getZ(i) + z : pos.getX(i) + x;
        uv.setXY(i, horizontal / 2.8, (pos.getY(i) + y) / 2.8);
      }
    }
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z);
    if (o.ry) m.rotation.y = o.ry;
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    if (o.collide) {
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
    }
    if (o.occlude) occluders.push(m);
    return m;
  }

  function baseboard(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.05) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.025), M.trim);
    m.position.set((x1 + x2) / 2, 0.06, (z1 + z2) / 2);
    m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    m.receiveShadow = true;
    scene.add(m);
  }

  // Wall run along X at fixed z, with doorway gaps [{c, w}]
  function wallRun(x1, x2, z, gaps) {
    const sorted = (gaps || []).slice().sort((a, b) => a.c - b.c);
    let cur = x1;
    const segs = [];
    for (let i = 0; i < sorted.length; i++) {
      const g = sorted[i];
      const gs = g.c - g.w / 2;
      const ge = g.c + g.w / 2;
      if (gs > cur) segs.push([cur, gs]);
      // lintel above doorway
      box(ge - gs, H - DOOR_H, T, M.wall, (gs + ge) / 2, DOOR_H + (H - DOOR_H) / 2, z, { occlude: true });
      cur = ge;
    }
    if (cur < x2) segs.push([cur, x2]);
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i][0];
      const b = segs[i][1];
      box(b - a, H, T, M.wall, (a + b) / 2, H / 2, z, { collide: true, occlude: true });
      baseboard(a, z - T / 2 - 0.013, b, z - T / 2 - 0.013);
      baseboard(a, z + T / 2 + 0.013, b, z + T / 2 + 0.013);
    }
  }

  // Wall run along Z at fixed x
  function wallRunZ(z1, z2, x, gaps) {
    const sorted = (gaps || []).slice().sort((a, b) => a.c - b.c);
    let cur = z1;
    const segs = [];
    for (let i = 0; i < sorted.length; i++) {
      const g = sorted[i];
      const gs = g.c - g.w / 2;
      const ge = g.c + g.w / 2;
      if (gs > cur) segs.push([cur, gs]);
      box(T, H - DOOR_H, ge - gs, M.wall, x, DOOR_H + (H - DOOR_H) / 2, (gs + ge) / 2, { occlude: true });
      cur = ge;
    }
    if (cur < z2) segs.push([cur, z2]);
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i][0];
      const b = segs[i][1];
      box(T, H, b - a, M.wall, x, H / 2, (a + b) / 2, { collide: true, occlude: true });
      baseboard(x - T / 2 - 0.013, a, x - T / 2 - 0.013, b);
      baseboard(x + T / 2 + 0.013, a, x + T / 2 + 0.013, b);
    }
  }

  // ---- floor & ceiling ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 13), M.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0);
  floor.receiveShadow = true;
  scene.add(floor);
  occluders.push(floor);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(30, 13), M.ceiling);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, H, 0);
  ceil.receiveShadow = true;
  scene.add(ceil);
  occluders.push(ceil);

  // ---- walls ----
  // Hallway
  wallRun(-14, 14, -1.6, [{ c: -9, w: 1.4 }, { c: 7, w: 1.4 }]);   // north (Rooms A, C)
  wallRun(-14, 14, 1.6, [{ c: -1, w: 1.4 }, { c: 12.2, w: 1.4 }]); // south (Room B, alcove)
  wallRunZ(-1.6, 1.6, -14, []);                                     // west end
  wallRunZ(-1.6, 1.6, 14, []);                                      // east end
  // Room A (NW): x -12.5..-5.5, z -5.8..-1.6
  wallRun(-12.5, -5.5, -5.8, []);
  wallRunZ(-5.8, -1.6, -12.5, []);
  wallRunZ(-5.8, -1.6, -5.5, []);
  // Room B (S center): x -4.5..2.5, z 1.6..5.8
  wallRun(-4.5, 2.5, 5.8, []);
  wallRunZ(1.6, 5.8, -4.5, []);
  wallRunZ(1.6, 5.8, 2.5, []);
  // Room C (NE): x 3.5..10.5, z -5.8..-1.6
  wallRun(3.5, 10.5, -5.8, []);
  wallRunZ(-5.8, -1.6, 3.5, []);
  wallRunZ(-5.8, -1.6, 10.5, []);
  // Exit alcove (SE): x 10.5..14, z 1.6..4.2
  wallRun(10.5, 14, 4.2, []);
  wallRunZ(1.6, 4.2, 10.5, []);

  // ---- doorways: recessed frames, hinged ajar doors, brass handles ----
  function doorway(cx, z, doorAngle, hingeSide) {
    const g = new THREE.Group();
    g.position.set(cx, 0, z);

    const jambGeo = new THREE.BoxGeometry(0.09, DOOR_H, 0.28);
    const j1 = new THREE.Mesh(jambGeo, M.trim);
    j1.position.set(-0.72, DOOR_H / 2, 0);
    const j2 = new THREE.Mesh(jambGeo, M.trim);
    j2.position.set(0.72, DOOR_H / 2, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.28), M.trim);
    head.position.set(0, DOOR_H + 0.05, 0);

    const pivot = new THREE.Group();
    pivot.position.set(hingeSide * 0.7, 0, 0);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.04, 0.05), M.doorWood);
    door.position.set(-hingeSide * 0.7, 1.02, 0);
    pivot.add(door);
    pivot.rotation.y = doorAngle;

    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.brass);
    handle.position.set(-hingeSide * 1.25, 1.02, 0.055);
    pivot.add(handle);

    for (let i = 0; i < 2; i++) {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.13, 0.02), M.steel);
      hinge.position.set(hingeSide * 0.7, i === 0 ? 0.6 : 1.5, 0.03);
      g.add(hinge);
    }

    g.add(j1, j2, head, pivot);
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    scene.add(g);
    occluders.push(door);

    // AABB collider around the door panel footprint
    const hx = cx + hingeSide * 0.7;
    const hz = z;
    const ex = hx - hingeSide * 1.4 * Math.cos(doorAngle);
    const ez = z + hingeSide * 1.4 * Math.sin(doorAngle);
    colliders.push({
      minX: Math.min(hx, ex) - 0.07,
      maxX: Math.max(hx, ex) + 0.07,
      minZ: Math.min(hz, ez) - 0.07,
      maxZ: Math.max(hz, ez) + 0.07,
    });
    return g;
  }

  doorway(-9, -1.6, -1.42, 1);    // Room A
  doorway(-1, 1.6, -1.42, -1);    // Room B
  doorway(7, -1.6, -1.42, 1);     // Room C (wide open)
  doorway(12.2, 1.6, 1.42, 1);   // Alcove

  // ---- boarded exit door (east wall) + EXIT sign ----
  (function exitDoor() {
    const g = new THREE.Group();
    g.position.set(13.88, 0, 0);
    g.rotation.y = -Math.PI / 2;
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, 0.06), M.doorWood);
    door.position.set(0, 1.05, 0);
    g.add(door);
    for (let i = 0; i < 3; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 0.03), M.crate);
      plank.position.set(0, 0.5 + i * 0.55, -0.06);
      plank.rotation.z = (i - 1) * 0.06;
      g.add(plank);
    }
    const [sc, sctx] = makeCanvas(128, 48);
    sctx.fillStyle = '#061a0c';
    sctx.fillRect(0, 0, 128, 48);
    sctx.fillStyle = '#3dff7a';
    sctx.font = '900 30px Arial';
    sctx.textAlign = 'center';
    sctx.fillText('EXIT', 64, 36);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.13),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc) })
    );
    sign.position.set(0, 2.3, -0.02);
    g.add(sign);
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    scene.add(g);
    occluders.push(door);
    colliders.push({ minX: 13.7, maxX: 14.1, minZ: -0.6, maxZ: 0.6 });
  })();

  // ---- alcove steps up to a south exit door ----
  (function steps() {
    for (let i = 0; i < 3; i++) {
      box(1.1, 0.16 * (i + 1), 0.42, M.ceiling, 12.2, 0.08 * (i + 1), 3.0 + i * 0.42, { occlude: true });
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.0, 0.06), M.doorWood);
    door.position.set(12.2, 1.45, 4.08);
    door.castShadow = true;
    door.receiveShadow = true;
    scene.add(door);
    occluders.push(door);
    colliders.push({ minX: 11.6, maxX: 12.8, minZ: 2.85, maxZ: 4.2 });
  })();

  // ---- boarded windows + cool RectAreaLight moonlight ----
  function boardedWindow(x, z, ry, lx, ly, lz, tx, ty, tz) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    const dark = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.2),
      new THREE.MeshBasicMaterial({ color: 0x04060a })
    );
    dark.position.set(0, 1.6, 0.01);
    g.add(dark);
    for (let i = 0; i < 4; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.03), M.crate);
      plank.position.set(0, 1.12 + i * 0.32, 0.05);
      plank.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.05;
      plank.castShadow = true;
      plank.receiveShadow = true;
      g.add(plank);
    }
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.44, 1.34, 0.05), M.trim);
    frame.position.set(0, 1.6, -0.01);
    g.add(frame);
    scene.add(g);

    const rl = new THREE.RectAreaLight(0x5a7ca8, 3.2, 1.5, 1.3);
    rl.position.set(lx, ly, lz);
    rl.lookAt(tx, ty, tz);
    scene.add(rl);
  }

  boardedWindow(7, -5.68, 0, 7, 1.7, -6.4, 7, 1.1, -3);        // Room C north
  boardedWindow(-9, -5.68, 0, -9, 1.7, -6.4, -9, 1.1, -3);    // Room A north
  boardedWindow(-13.88, 0, Math.PI / 2, -14.6, 2.2, 0, -10, 1.1, 0); // west end

  // ---- ceiling beams ----
  for (let i = 0; i < 8; i++) {
    box(0.26, 0.3, 3.2, M.ceiling, -12.25 + i * 3.5, WALL_H - 0.15, 0, {});
  }
  box(3.2, 0.3, 0.26, M.ceiling, -9, WALL_H - 0.15, -3.7, {});
  box(3.2, 0.3, 0.26, M.ceiling, -1, WALL_H - 0.15, 3.7, {});
  box(3.2, 0.3, 0.26, M.ceiling, 7, WALL_H - 0.15, -3.7, {});

  // ---- pipes, conduit, junction boxes ----
  function pipe(x1, y1, z1, x2, y2, z2, r, mat) {
    const a = new THREE.Vector3(x1, y1, z1);
    const b = new THREE.Vector3(x2, y2, z2);
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  pipe(-14, 2.55, -1.25, 14, 2.55, -1.25, 0.05, M.pipe);
  pipe(-14, 2.62, 1.28, 14, 2.62, 1.28, 0.035, M.pipe);
  pipe(-12.2, 0, -5.5, -12.2, 2.8, -5.5, 0.06, M.pipe);
  pipe(10.2, 0, -5.5, 10.2, 2.8, -5.5, 0.045, M.pipe);
  pipe(-14, 2.2, -1.44, 14, 2.2, -1.44, 0.02, M.conduit);
  pipe(-14, 2.14, 1.44, 14, 2.14, 1.44, 0.02, M.conduit);

  const juncX = [-10, -4, 2, 8];
  for (let i = 0; i < juncX.length; i++) {
    box(0.18, 0.26, 0.07, M.conduit, juncX[i], 2.2, -1.46, {});
    box(0.18, 0.26, 0.07, M.conduit, juncX[i] + 1.5, 2.14, 1.46, {});
  }
  box(0.2, 0.28, 0.07, M.conduit, -1, 2.1, 5.68, {});

  // ---- crates ----
  function crate(x, z, s, y, ry) {
    const m = box(s, s, s, M.crate, x, (y || 0) + s / 2, z, { collide: true, occlude: true });
    if (ry) m.rotation.y = ry;
    const asset = (Math.abs(Math.round(x * 10)) % 2 ? props.crateA : props.crateB) || props.crateA || props.crateB;
    if (asset) {
      // Keep the simple hidden box for predictable cover and collision.
      m.visible = false;
      const model = asset.scene.clone(true);
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = s / Math.max(size.x, size.y, size.z, 0.01);
      model.scale.setScalar(scale);
      model.position.set(x, (y || 0) - bounds.min.y * scale, z);
      model.rotation.y = ry || 0;
      model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(model);
    }
    return m;
  }
  crate(-11.5, -4.5, 0.6, 0, 0);
  crate(-11.5, -4.5, 0.6, 0.6, 0.15);
  crate(-10.7, -4.7, 0.55, 0, 0.4);
  crate(-6.3, -5.0, 0.6, 0, 0);
  crate(9.5, -4.8, 0.6, 0, 0);
  crate(9.5, -4.8, 0.6, 0.6, -0.1);
  crate(4.4, -5.0, 0.55, 0, 0.3);
  crate(5.6, 1.05, 0.6, 0, 0.7);
  crate(11.2, 3.7, 0.6, 0, 0);
  crate(13.0, 2.3, 0.55, 0, 0.2);

  // Photogrammetry props make the rooms read as occupied spaces. Collision
  // proxies match their fitted bounds and remain available for cover/LOS.
  function scannedProp(asset, x, z, height, yaw = 0, solid = true) {
    if (!asset) return;
    const model = asset.scene.clone(true);
    model.updateMatrixWorld(true);
    const original = new THREE.Box3().setFromObject(model);
    const size = original.getSize(new THREE.Vector3());
    const center = original.getCenter(new THREE.Vector3());
    const scale = height / Math.max(size.y, 0.01);
    const mount = new THREE.Group();
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -original.min.y * scale, -center.z * scale);
    mount.position.set(x, 0, z);
    mount.rotation.y = yaw;
    mount.add(model);
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(mount);
    mount.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(mount);
    if (solid) {
      const dimensions = bounds.getSize(new THREE.Vector3());
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(dimensions.x, dimensions.y, dimensions.z), M.crate);
      proxy.position.copy(bounds.getCenter(new THREE.Vector3()));
      proxy.visible = false;
      scene.add(proxy);
      occluders.push(proxy);
      colliders.push({ minX: bounds.min.x, maxX: bounds.max.x, minZ: bounds.min.z, maxZ: bounds.max.z });
    }
  }
  scannedProp(props.generator, -6.75, -4.05, 0.76, 0.3);
  scannedProp(props.militaryCrate, -4.1, -1.04, 0.47, -0.15);
  scannedProp(props.militaryCrate, 4.5, 1.05, 0.47, 0.22);
  scannedProp(props.militaryCrate, 8.6, -4.4, 0.47, 0.7);
  scannedProp(props.trashbag, -12.0, -5.2, 0.47, 0.2, false);
  scannedProp(props.trashbag, 2.2, 4.8, 0.5, -0.3, false);
  scannedProp(props.trashbag, 2.7, 4.9, 0.4, 1.3, false);

  // ---- overturned table + cloth (Room B) ----
  (function table() {
    const g = new THREE.Group();
    g.position.set(-1, 0.42, 3.8);
    g.rotation.z = 1.85;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.85), M.doorWood);
    top.position.y = 0.75;
    g.add(top);
    const legPos = [[-0.65, -0.35], [0.65, -0.35], [-0.65, 0.35], [0.65, 0.35]];
    for (let i = 0; i < legPos.length; i++) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.75, 0.06), M.doorWood);
      leg.position.set(legPos[i][0], 0.375, legPos[i][1]);
      g.add(leg);
    }
    // draped cloth
    const clothGeo = new THREE.PlaneGeometry(1.7, 1.05, 12, 8);
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      pos.setZ(i, Math.sin(x * 6) * 0.05 + Math.cos(y * 8) * 0.04);
    }
    clothGeo.computeVertexNormals();
    const cloth = new THREE.Mesh(clothGeo, M.cloth);
    cloth.rotation.x = -Math.PI / 2;
    cloth.position.set(0, 0.79, 0.1);
    g.add(cloth);
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    scene.add(g);
    occluders.push(top);
    colliders.push({ minX: -1.85, maxX: -0.15, minZ: 3.25, maxZ: 4.35 });
  })();

  // ---- rubble piles ----
  function rubblePile(cx, cz, n, r) {
    for (let i = 0; i < n; i++) {
      const s = 0.08 + Math.random() * 0.16;
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.7, s), M.rubble);
      const a = Math.random() * Math.PI * 2;
      const rr = Math.random() * r;
      m.position.set(cx + Math.cos(a) * rr, s * 0.3, cz + Math.sin(a) * rr);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    }
    colliders.push({ minX: cx - r * 0.8, maxX: cx + r * 0.8, minZ: cz - r * 0.8, maxZ: cz + r * 0.8 });
  }
  rubblePile(9.8, -5.2, 16, 0.85);
  rubblePile(-6.2, -5.3, 12, 0.7);
  rubblePile(12.9, -1.05, 10, 0.6);

  // ---- runner rug ----
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.1), M.rug);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-1, 0.012, 0);
  rug.receiveShadow = true;
  scene.add(rug);

  // ---- glass-framed grayscale photos ----
  function photo(x, y, z, ry, variant) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.04), M.photoFrame);
    const img = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.7), M.photoGlass[variant % M.photoGlass.length]);
    img.position.z = 0.026;
    frame.castShadow = true;
    frame.receiveShadow = true;
    g.add(frame, img);
    scene.add(g);
  }
  photo(-4, 1.6, -1.48, 0, 0);
  photo(9, 1.6, 1.48, Math.PI, 1);
  photo(-1, 1.6, 5.68, Math.PI, 2);
  photo(7, 1.6, -5.68, 0, 1);

  // ---- flickering tungsten bulbs ----
  function hangingBulb(x, z) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.7, 6), M.trim);
    cord.position.set(x, H - 0.35, z);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.05, 8), M.steel);
    socket.position.set(x, H - 0.68, z);
    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), M.bulb);
    bulbMesh.position.set(x, H - 0.74, z);
    const light = new THREE.PointLight(0xff9b42, 2.6, 11, 2);
    light.position.set(x, H - 0.78, z);
    scene.add(cord, socket, bulbMesh, light);
    bulbs.push({ light, bulbMesh, seed: Math.random() * 100, base: 2.6 });
  }
  hangingBulb(-6, 0);
  hangingBulb(5, 0);

  // Overhead practical fixtures add readable pools of cool light without
  // turning every wall equally bright. The warm bulbs still provide contrast.
  const diffuser = new THREE.MeshStandardMaterial({ color: 0xcad4d0, emissive: 0x819c99, emissiveIntensity: 0.5, roughness: 0.6 });
  for (const x of [-11.4, -3.0, 4.8, 11.8]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.055, 0.19), M.conduit);
    housing.position.set(x, H - 0.035, 0.05);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.01, 0.12), diffuser);
    lens.position.set(x, H - 0.068, 0.05);
    const fill = new THREE.PointLight(0xcbdfe1, 0.55, 5.4, 2);
    fill.position.set(x, H - 0.18, 0.05);
    scene.add(housing, lens, fill);
  }

  // ---- ambient fill (near-black) ----
  scene.add(new THREE.AmbientLight(0x2a3340, 0.14));
  scene.add(new THREE.HemisphereLight(0x2a3644, 0x0a0806, 0.16));

  // ---- drifting dust motes ----
  const DUST_N = 600;
  const dustPos = new Float32Array(DUST_N * 3);
  const dustBase = new Float32Array(DUST_N * 3);
  const dustSeed = new Float32Array(DUST_N);
  for (let i = 0; i < DUST_N; i++) {
    dustBase[i * 3] = -14 + Math.random() * 28;
    dustBase[i * 3 + 1] = 0.1 + Math.random() * 2.6;
    dustBase[i * 3 + 2] = -5.5 + Math.random() * 11;
    dustSeed[i] = Math.random() * 100;
  }
  dustPos.set(dustBase);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.02,
    map: makeSoftDotTexture(),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xcfd8e6,
    sizeAttenuation: true,
  }));
  scene.add(dust);

  function update(dt, t) {
    // bulb flicker
    for (let i = 0; i < bulbs.length; i++) {
      const b = bulbs[i];
      const n = Math.sin(t * 13 + b.seed) * Math.sin(t * 7.3 + b.seed * 2.1) * Math.sin(t * 29 + b.seed * 0.7);
      let f = 0.86 + 0.14 * n;
      const drop = Math.abs(Math.sin(Math.floor(t * 6) + b.seed)) > 0.985;
      if (drop) f *= 0.35;
      b.light.intensity = b.base * f;
      b.bulbMesh.material = M.bulb;
    }
    // dust drift
    const arr = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST_N; i++) {
      const s = dustSeed[i];
      arr[i * 3] = dustBase[i * 3] + Math.sin(t * 0.12 + s) * 0.35;
      arr[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(t * 0.09 + s * 1.7) * 0.22;
      arr[i * 3 + 2] = dustBase[i * 3 + 2] + Math.cos(t * 0.1 + s * 0.6) * 0.35;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }

  return { colliders, occluders, update };
}
