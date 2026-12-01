// Recorded CC0 shots and handling sounds with a synthesized fallback,
// procedural footsteps, hitmarkers and a short indoor reverb.

export function createAudio() {
  let ctx = null;
  let master = null;
  let verb = null;
  let noiseBuf = null;
  const samples = Object.create(null);

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = 0.65;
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
    for (const name of ['pistol', 'enemy_rifle', 'mag_out', 'mag_in', 'bolt', 'dry', 'impact']) {
      fetch('assets/audio/' + name + '.ogg')
        .then(response => { if (!response.ok) throw new Error('Sound unavailable'); return response.arrayBuffer(); })
        .then(data => ctx.decodeAudioData(data))
        .then(buffer => { samples[name] = buffer; })
        .catch(() => {}); // the synthesized fallback remains usable
    }
  }

  function playSample(name, volume = 1, delay = 0, room = 0.16) {
    if (!ctx || !samples[name]) return false;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = samples[name];
    source.playbackRate.value = 0.97 + Math.random() * 0.06;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(master);
    if (room) { const send = ctx.createGain(); send.gain.value = room; gain.connect(send); send.connect(verb); }
    source.start(ctx.currentTime + delay);
    return true;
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
    if (!playSample('pistol', 0.8, 0, 0.2)) gunshot(0.6, 520);
  }

  function enemyShoot(dist) {
    const v = Math.max(0.04, Math.min(0.75, 1 - dist / 26));
    if (!playSample('enemy_rifle', v * 0.8, 0, 0.3)) gunshot(v * 0.5, Math.max(220, 520 - dist * 14));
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
    if (!playSample('mag_out', 0.7)) click(1100, 0.28, 0);
    if (!playSample('mag_in', 0.7, 0.7)) click(750, 0.22, 0.7);
  }

  function reloadEnd() {
    if (!playSample('bolt', 0.7)) {
      click(1600, 0.3, 0);
      click(2300, 0.26, 0.13);
    }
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
    if (!playSample('dry', 0.55)) click(2100, 0.16, 0);
  }

  function impact() {
    playSample('impact', 0.28, 0, 0.12);
  }

  return {
    init, shoot, enemyShoot, clink,
    reloadStart, reloadEnd, footstep,
    hitmarker, hurt, dryFire, impact,
  };
}
