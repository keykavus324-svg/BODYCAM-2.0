// js/audio.js — fully synthesized Web Audio: indoor gunfire, shell clinks,
// reload clicks, footsteps, hitmarkers. No external samples required.

export function createAudio() {
  let ctx = null;
  let master = null;
  let verb = null;
  let noiseBuf = null;

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);

    // Generated impulse-response reverb (indoor tail)
    verb = ctx.createConvolver();
    verb.buffer = makeIR(2.8, 2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    verb.connect(wet);
    wet.connect(master);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function makeIR(dur, decay) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  function noiseSrc() {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    return s;
  }

  function env(g, t0, peak, dec) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);
  }

  function gunshot(vol, lpFreq) {
    if (!ctx) return;
    const t = ctx.currentTime;

    // Crack — highpassed transient
    let s = noiseSrc();
    let hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    let g = ctx.createGain();
    env(g, t, 0.65 * vol, 0.05);
    s.connect(hp); hp.connect(g); g.connect(master);
    s.start(t); s.stop(t + 0.09);

    // Body — bandpassed punch
    s = noiseSrc();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 850;
    bp.Q.value = 0.6;
    g = ctx.createGain();
    env(g, t, 1.0 * vol, 0.22);
    s.connect(bp); bp.connect(g); g.connect(master); g.connect(verb);
    s.start(t); s.stop(t + 0.3);

    // Sub thump — pitch-dropping sine
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    g = ctx.createGain();
    env(g, t, 0.85 * vol, 0.22);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.26);

    // Room tail into reverb
    s = noiseSrc();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lpFreq;
    g = ctx.createGain();
    env(g, t, 0.5 * vol, 0.65);
    s.connect(lp); lp.connect(g); g.connect(verb);
    s.start(t); s.stop(t + 0.75);
  }

  function shoot() {
    gunshot(1.0, 520);
  }

  function enemyShoot(dist) {
    const v = Math.max(0.04, Math.min(0.75, 1 - dist / 26));
    gunshot(v, Math.max(220, 520 - dist * 14));
  }

  function clink() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 2600 + Math.random() * 1900;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1900;
    const g = ctx.createGain();
    env(g, t, 0.1, 0.045);
    o.connect(hp); hp.connect(g); g.connect(master); g.connect(verb);
    o.start(t); o.stop(t + 0.06);
  }

  function click(freq, vol, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const s = noiseSrc();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 2.5;
    const g = ctx.createGain();
    env(g, t, vol, 0.05);
    s.connect(bp); bp.connect(g); g.connect(master);
    s.start(t); s.stop(t + 0.08);
  }

  function reloadStart() {
    click(1100, 0.28, 0);
    click(750, 0.22, 0.38);
    click(1500, 0.2, 0.72);
  }

  function reloadEnd() {
    click(1600, 0.3, 0);
    click(2300, 0.26, 0.13);
  }

  function footstep(run) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = noiseSrc();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const g = ctx.createGain();
    env(g, t, run ? 0.2 : 0.12, 0.09);
    s.connect(lp); lp.connect(g); g.connect(master);
    s.start(t); s.stop(t + 0.12);

    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(72, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.08);
    const g2 = ctx.createGain();
    env(g2, t, run ? 0.16 : 0.1, 0.09);
    o.connect(g2); g2.connect(master);
    o.start(t); o.stop(t + 0.1);
  }

  function hitmarker(head) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = head ? 3300 : 2400;
    const g = ctx.createGain();
    env(g, t, 0.1, 0.035);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.05);
  }

  function hurt() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = noiseSrc();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const g = ctx.createGain();
    env(g, t, 0.4, 0.16);
    s.connect(lp); lp.connect(g); g.connect(master);
    s.start(t); s.stop(t + 0.2);
  }

  function dryFire() {
    click(2100, 0.16, 0);
  }

  return {
    init, shoot, enemyShoot, clink,
    reloadStart, reloadEnd, footstep,
    hitmarker, hurt, dryFire,
  };
}
