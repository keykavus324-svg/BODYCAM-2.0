// js/postfx.js — post chain: RenderPass -> GTAOPass (ground-truth AO) ->
// UnrealBloomPass -> custom GLSL Bodycam Optics ShaderPass (94° fisheye,
// rounded housing mask, depth-based DOF, velocity motion blur, dynamic
// auto-exposure, radial CA, CMOS grain, ACES + sRGB).

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

const BodycamShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.0 },
    uGrain: { value: 0.08 },
    uTurn: { value: 0 },
    uNear: { value: 0.05 },
    uFar: { value: 60 },
    uFocus: { value: 5.0 },
    uDistort: { value: 0.3 },
    uCA: { value: 0.0035 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
    '}',
  ].join('\n'),
  fragmentShader: [
    'uniform sampler2D tDiffuse;',
    'uniform sampler2D tDepth;',
    'uniform float uTime;',
    'uniform float uExposure;',
    'uniform float uGrain;',
    'uniform float uTurn;',
    'uniform float uNear;',
    'uniform float uFar;',
    'uniform float uFocus;',
    'uniform float uDistort;',
    'uniform float uCA;',
    'uniform vec2 uRes;',
    'varying vec2 vUv;',
    '',
    'float hash(vec2 p) {',
    '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);',
    '}',
    'float viewDist(float d) {',
    '  return -((uNear * uFar) / ((uFar - uNear) * d - uFar));',
    '}',
    'vec3 aces(vec3 x) {',
    '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);',
    '}',
    'float roundedBox(vec2 p, vec2 b, float r) {',
    '  vec2 q = abs(p) - b + r;',
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;',
    '}',
    'void main() {',
    '  vec2 uv = vUv;',
    '  vec2 c = uv - 0.5;',
    '  float r2 = dot(c, c);',
    '  // barrel / fisheye distortion',
    '  vec2 duv = 0.5 + c * (1.0 + uDistort * r2 * 2.2);',
    '  // depth of field: near viewmodel soft, hallway sharp',
    '  float depth = texture2D(tDepth, duv).x;',
    '  float vd = viewDist(depth);',
    '  float coc = clamp(abs(vd - uFocus) * 0.0035, 0.0, 0.014);',
    '  coc += smoothstep(0.18, 0.55, r2) * 0.010;',
    '  float motion = clamp(uTurn * 0.012, 0.0, 0.03);',
    '  float blurR = coc + motion;',
    '  vec2 dir = normalize(c + vec2(1e-5));',
    '  vec3 col = vec3(0.0);',
    '  const int TAPS = 8;',
    '  for (int i = 0; i < TAPS; i++) {',
    '    float f = (float(i) / float(TAPS - 1)) * 2.0 - 1.0;',
    '    vec2 sUv = duv + dir * f * blurR;',
    '    float ca = uCA * r2 * 6.0;',
    '    col.r += texture2D(tDiffuse, sUv + dir * ca).r;',
    '    col.g += texture2D(tDiffuse, sUv).g;',
    '    col.b += texture2D(tDiffuse, sUv - dir * ca).b;',
    '  }',
    '  col /= float(TAPS);',
    '  // dynamic auto-exposure + ACES',
    '  col *= uExposure;',
    '  col = aces(col);',
    '  // rounded physical housing mask',
    '  vec2 asp = vec2(uRes.x / uRes.y, 1.0);',
    '  vec2 p = (uv - 0.5) * asp;',
    '  float mask = roundedBox(p, vec2(0.66, 0.47), 0.18);',
    '  float housing = smoothstep(0.02, -0.06, mask);',
    '  col *= housing;',
    '  col *= 1.0 - r2 * 0.35;',
    '  // animated CMOS grain (stronger in the darks)',
    '  float lum = dot(col, vec3(0.299, 0.587, 0.114));',
    '  float g = hash(uv * uRes + fract(uTime) * 371.0) - 0.5;',
    '  col += g * uGrain * (1.0 - lum * 0.75);',
    '  // sRGB gamma',
    '  col = pow(max(col, 0.0), vec3(1.0 / 2.2));',
    '  gl_FragColor = vec4(col, 1.0);',
    '}',
  ].join('\n'),
};

export function createPostFX(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());

  // Custom render target carrying a depth texture for the DOF pass
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
  rt.depthTexture = new THREE.DepthTexture(size.x, size.y);

  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());

  composer.addPass(new RenderPass(scene, camera));

  const gtao = new GTAOPass(scene, camera, size.x, size.y);
  gtao.blendIntensity = 1.1;
  gtao.aoSamples = 16;
  gtao.distanceExponent = 1.0;
  gtao.distanceFallOff = 1.0;
  gtao.screenSpaceRadius = 1.0;
  gtao.scale = 1.0;
  composer.addPass(gtao);

  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.55, 0.8);
  composer.addPass(bloom);

  const bodycam = new ShaderPass(BodycamShader);
  bodycam.uniforms.tDepth.value = rt.depthTexture;
  bodycam.uniforms.uRes.value.copy(size);
  bodycam.uniforms.uNear.value = camera.near;
  bodycam.uniforms.uFar.value = camera.far;
  composer.addPass(bodycam);

  return {
    composer,
    setExposure(v) { bodycam.uniforms.uExposure.value = v; },
    setGrain(v) { bodycam.uniforms.uGrain.value = v; },
    setTurn(v) { bodycam.uniforms.uTurn.value = v; },
    update(dt, t) { bodycam.uniforms.uTime.value = t; },
    resize(w, h) {
      composer.setSize(w, h);
      bodycam.uniforms.uRes.value.set(w, h);
    },
  };
}
