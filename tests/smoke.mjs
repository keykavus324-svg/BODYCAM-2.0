// Browser smoke tests. CDN requests are served from the pinned npm package,
// so testing the game does not depend on external network availability.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const threeDir = path.resolve(path.dirname(require.resolve('three')), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.hdr': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.CHROMIUM_PATH || undefined;
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  async function newPage(instrument = false, missing = false) {
    const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://unpkg.com/three@0.160.0/**', async route => {
      const name = new URL(route.request().url()).pathname.slice('/three@0.160.0/'.length);
      const file = path.resolve(threeDir, name);
      if (!file.startsWith(threeDir + path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    });
    if (missing) await page.route('**/assets/**', route => /pistol\.glb|arms_military\.glb|crate_[ab]\.glb|plaster_.*\.webp|planks_.*\.webp|\/props\/|\/audio\//.test(route.request().url()) ? route.abort() : route.continue());
    if (instrument) {
      await page.route('**/js/audio.js', route => {
        const source = fs.readFileSync(path.join(root, 'js/audio.js'), 'utf8')
          .replace('  const samples = Object.create(null);', '  const samples = window.__samples = Object.create(null);');
        return route.fulfill({ contentType: 'text/javascript', body: source });
      });
      await page.route('**/js/main.js', route => {
        const source = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8')
          .replace('  ready = true;', '  window.__game = { player, weapon, rig, world, postfx, renderer, resolveColliders, THREE, get enemies() { return enemies; } };\n  ready = true;')
          .replace('    postfx.composer.render();', '    scene.updateMatrixWorld(true);')
          .replace('playerAlive: locked && player.alive && !gameOver && !won,', 'playerAlive: false,');
        return route.fulfill({ contentType: 'text/javascript', body: source });
      });
    } else {
      // A handful of actual WebGL frames is enough for a visual regression
      // check, and avoids waiting indefinitely on software-only CI renderers.
      await page.addInitScript(() => {
        const raf = window.requestAnimationFrame;
        let frames = 0;
        window.requestAnimationFrame = cb => raf(t => { if (frames++ < 3) cb(t); });
      });
    }
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('#loading.hidden').waitFor({ state: 'attached', timeout: 60000 });
    return { page, errors };
  }

  // Actual composer / shader output: detect the former nearly-black frame.
  {
    const { page, errors } = await newPage();
    await page.waitForTimeout(3000);
    await page.locator('#overlay').evaluate(el => el.classList.add('hidden'));
    const png = PNG.sync.read(await page.screenshot({ timeout: 90000 }));
    let bright = 0, total = 0;
    for (let y = 80; y < png.height - 35; y += 4) for (let x = 40; x < png.width - 40; x += 4) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] + png.data[i + 1] + png.data[i + 2] > 90) bright++;
      total++;
    }
    assert.ok(bright / total > 0.08, 'scene is unexpectedly black');
    assert.deepEqual(errors, []);
    console.log('PASS: actual WebGL frame renders a visible scene');
    await page.close();
  }

  // Instrument only the test page to observe simulation state. Render and AI
  // fire are disabled here so input tests are deterministic on software GPUs.
  {
    const { page, errors } = await newPage(true);
    await page.locator('#quality').selectOption('low');
    assert.equal(await page.evaluate(() => __game.renderer.getPixelRatio()), 0.8);
    await page.locator('#quality').selectOption('high');
    assert.equal(await page.evaluate(() => __game.rig.spot.shadow.mapSize.x), 2048);
    await page.locator('#quality').selectOption('medium');
    await page.locator('#deploy-btn').click();
    await page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 10000 });
    await page.waitForFunction(() => Object.keys(window.__samples).length === 7, null, { timeout: 20000 });
    const before = await page.evaluate(() => __game.player.pos.x);
    await page.keyboard.down('KeyW'); await page.waitForTimeout(1200); await page.keyboard.up('KeyW');
    assert.ok(await page.evaluate(() => __game.player.pos.x) > before + 0.1, 'forward movement');
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousedown', { button: 0 })));
    await page.waitForTimeout(500);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })));
    assert.ok(await page.evaluate(() => __game.weapon.getAmmo()) < 17, 'firing consumes ammunition');
    await page.keyboard.press('KeyR');
    await page.waitForFunction(() => __game.weapon.getAmmo() === 17 && __game.weapon.getReserve() < 68, null, { timeout: 20000 });
    await page.keyboard.press('KeyF');
    assert.equal(await page.evaluate(() => __game.rig.group.visible), false);
    await page.keyboard.press('KeyT');
    await page.waitForFunction(() => __game.weapon.getReserve() === 68);
    assert.equal(await page.evaluate(() => __game.player.health), 100);
    // Set up a clear firing lane and exercise the real raycast against the
    // animated soldier rather than assuming ammunition loss means a hit.
    await page.evaluate(() => {
      __game.player.pos.set(-13, 0, 0); __game.player.vel.set(0, 0, 0);
      __game.player.yaw = -Math.PI / 2; __game.player.pitch = -0.06;
      __game.world.occluders.length = 0;
      __game.enemies.list.forEach((e, i) => e.root.position.set(i === 0 ? -8 : 8 + i, 0, i === 0 ? 0 : 5));
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousedown', { button: 0 })));
    await page.waitForTimeout(1800);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })));
    assert.ok(await page.evaluate(() => __game.enemies.list[0].health) < 100, 'shot should hit a soldier');
    const doors = await page.evaluate(() => [{ x: -9, dir: -1 }, { x: 7, dir: -1 }, { x: -1, dir: 1 }, { x: 12.2, dir: 1 }].map(d => {
      const p = new __game.THREE.Vector3(d.x, 0, 0);
      for (let i = 0; i < 180; i++) { p.z += d.dir * 0.02; __game.resolveColliders(p, 0.35, __game.world.colliders); }
      return p.z * d.dir > 1.8;
    }));
    assert.ok(doors.every(Boolean), 'all four doorways must be traversable');
    assert.deepEqual(errors, []);
    console.log('PASS: settings, audio decoding, movement, firing, reload, soldier hits, flashlight, restart, door collision');
    await page.close();
  }

  {
    const { page, errors } = await newPage(true, true);
    assert.equal(await page.locator('#deploy-btn').isVisible(), true);
    await page.locator('#deploy-btn').click();
    await page.waitForFunction(() => !!document.pointerLockElement);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousedown', { button: 0 })));
    await page.waitForTimeout(500);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })));
    assert.ok(await page.evaluate(() => __game.weapon.getAmmo()) < 17);
    assert.deepEqual(errors, []);
    console.log('PASS: optional model, texture and audio fallbacks');
    await page.close();
  }
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
