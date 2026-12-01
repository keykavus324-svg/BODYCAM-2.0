// Subtle body-camera grading. Keep the image readable and the reticle aligned
// with the centre of the screen; avoid a second depth texture on the composer's
// ping-pong targets (it can produce a black frame on some GPUs).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const optics = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uGrain: { value: 0.012 },
    uTurn: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uExposure, uGrain, uTurn;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 aces(vec3 x) { return clamp((x * (2.51*x + 0.03)) / (x * (2.43*x + 0.59) + 0.14), 0.0, 1.0); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 uv = 0.5 + c * (1.0 + 0.075 * r2);
      vec2 motion = vec2(clamp(uTurn * 0.0015, 0.0, 0.0015), 0.0);
      vec3 color = texture2D(tDiffuse, uv).rgb * 0.6;
      color += texture2D(tDiffuse, uv + motion).rgb * 0.2;
      color += texture2D(tDiffuse, uv - motion).rgb * 0.2;
      color = aces(color * uExposure);
      color *= 1.0 - smoothstep(0.18, 0.7, r2) * 0.24;
      float edge = min(min(vUv.x, 1.0-vUv.x), min(vUv.y, 1.0-vUv.y));
      color *= smoothstep(0.0, 0.012, edge);
      float noise = hash(vUv * uRes + fract(uTime * 0.91) * 391.0) - 0.5;
      color += noise * uGrain;
      gl_FragColor = vec4(pow(max(color, 0.0), vec3(1.0 / 2.2)), 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const gtao = new GTAOPass(scene, camera, size.x, size.y);
  gtao.blendIntensity = 0.6;
  gtao.updateGtaoMaterial({ samples: 8, radius: 0.3 });
  gtao.updatePdMaterial({ samples: 8 });
  // AO is spatially smooth; rendering its G-buffer below full resolution
  // saves a substantial amount of work without shrinking the main image.
  const resizeAO = gtao.setSize.bind(gtao);
  gtao.setSize = (w, h) => resizeAO(Math.max(1, Math.floor(w * 0.7)), Math.max(1, Math.floor(h * 0.7)));
  composer.addPass(gtao);

  const bodycam = new ShaderPass(optics);
  bodycam.uniforms.uRes.value.copy(size);
  composer.addPass(bodycam);
  const fxaa = new ShaderPass(FXAAShader);
  fxaa.uniforms.resolution.value.set(1 / size.x, 1 / size.y);
  composer.addPass(fxaa);

  function updateResolution(w, h) {
    const ratio = renderer.getPixelRatio();
    bodycam.uniforms.uRes.value.set(w * ratio, h * ratio);
    fxaa.uniforms.resolution.value.set(1 / (w * ratio), 1 / (h * ratio));
  }

  return {
    composer,
    setQuality(quality) {
      gtao.enabled = quality !== 'low';
      fxaa.enabled = quality !== 'low';
      gtao.blendIntensity = quality === 'high' ? 0.75 : 0.6;
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(window.innerWidth, window.innerHeight);
      updateResolution(window.innerWidth, window.innerHeight);
    },
    setExposure(v) { bodycam.uniforms.uExposure.value = v; },
    setGrain(v) { bodycam.uniforms.uGrain.value = v; },
    setTurn(v) { bodycam.uniforms.uTurn.value = v; },
    update(dt, t) { bodycam.uniforms.uTime.value = t; },
    resize(w, h) {
      composer.setSize(w, h);
      updateResolution(w, h);
    },
  };
}
