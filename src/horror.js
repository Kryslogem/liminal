// Procedural creature audio + jumpscare. Everything is synthesized / drawn at runtime.
import { drawFace } from './face.js';

// ======================================================================= AUDIO
// All sounds go through a compressor/limiter so the scare is sharp but never ear-splitting.
export function createHorrorAudio(ac, destination) {
  const bus = ac.createGain(); bus.gain.value = 0.9;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 8; comp.ratio.value = 10; comp.attack.value = 0.003; comp.release.value = 0.25;
  const limit = ac.createGain(); limit.gain.value = 0.75;
  bus.connect(comp).connect(limit).connect(destination);

  // shared noise buffers
  const noiseBuf = (sec, brown = false) => {
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.04 * w) / 1.04; d[i] = last * 3; } else d[i] = w;
    }
    return b;
  };
  const WHITE = noiseBuf(3), BROWN = noiseBuf(3, true);
  const noise = (buf = WHITE) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; return s; };

  const shaper = (amount) => {
    const ws = ac.createWaveShaper(), n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; c[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x)); }
    ws.curve = c; ws.oversample = '2x'; return ws;
  };

  // Throat: noise through vocal-tract formants, chopped by a ~30Hz "vocal fry" rattle,
  // plus a growling sub-saw. Returns the nodes so callers can drive the level / pitch.
  function throat(base = 1) {
    const src = noise(), sub = ac.createOscillator();
    const fry = ac.createGain(); fry.gain.value = 0.55;
    const rattle = ac.createOscillator(); rattle.type = 'sawtooth'; rattle.frequency.value = 29 * base;
    const rattleDepth = ac.createGain(); rattleDepth.gain.value = 0.55;
    rattle.connect(rattleDepth).connect(fry.gain);
    // pitch wobble so it never sounds like a clean tone
    const wob = ac.createOscillator(); wob.frequency.value = 3.3;
    const wobD = ac.createGain(); wobD.gain.value = 6 * base;
    wob.connect(wobD).connect(rattle.frequency);

    const mix = ac.createGain();
    for (const [f, q, g] of [[170, 3, 1.0], [480, 5, 0.7], [1050, 7, 0.32], [2400, 9, 0.12]]) {
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * base; bp.Q.value = q;
      const gg = ac.createGain(); gg.gain.value = g * 2.2;
      src.connect(bp).connect(gg).connect(fry);
    }
    fry.connect(mix);

    sub.type = 'sawtooth'; sub.frequency.value = 43 * base;
    const subJit = ac.createOscillator(); subJit.frequency.value = 11;
    const subJitD = ac.createGain(); subJitD.gain.value = 4 * base;
    subJit.connect(subJitD).connect(sub.frequency);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    const subG = ac.createGain(); subG.gain.value = 0.5;
    sub.connect(lp).connect(subG).connect(mix);

    const dirt = shaper(4);
    const outG = ac.createGain(); outG.gain.value = 0;
    mix.connect(dirt).connect(outG).connect(bus);
    const nodes = [src, sub, rattle, wob, subJit];
    nodes.forEach((n) => n.start());
    return { out: outG, rattle, sub, stop: (t) => nodes.forEach((n) => n.stop(t)) };
  }

  // One-shot growl with an envelope and a downward pitch sag.
  function growl(dur = 2.2, vol = 0.5, base = 1) {
    const t = ac.currentTime, th = throat(base);
    th.out.gain.setValueAtTime(0, t);
    th.out.gain.linearRampToValueAtTime(vol, t + 0.25);
    th.out.gain.setValueAtTime(vol, t + dur * 0.55);
    th.out.gain.linearRampToValueAtTime(0, t + dur);
    th.rattle.frequency.setValueAtTime(34 * base, t);
    th.rattle.frequency.linearRampToValueAtTime(21 * base, t + dur);
    th.sub.frequency.setValueAtTime(52 * base, t);
    th.sub.frequency.exponentialRampToValueAtTime(30 * base, t + dur);
    th.stop(t + dur + 0.1);
  }

  // Continuous breathing growl whose level follows how close the watcher is.
  const breath = throat(0.85);
  const breathLfo = ac.createOscillator(); breathLfo.frequency.value = 0.28;
  const breathAmt = ac.createGain(); breathAmt.gain.value = 0.5;
  const breathVCA = ac.createGain(); breathVCA.gain.value = 0.5;
  breathLfo.connect(breathAmt).connect(breathVCA.gain); breathLfo.start();
  breath.out.disconnect(); breath.out.connect(breathVCA).connect(bus);
  breath.out.gain.value = 0;

  // Whispering air: band-passed noise drifting around in pitch, panned left/right.
  const whisper = noise();
  const wbp = ac.createBiquadFilter(); wbp.type = 'bandpass'; wbp.Q.value = 12; wbp.frequency.value = 2200;
  const wlfo = ac.createOscillator(); wlfo.frequency.value = 0.7;
  const wlfoD = ac.createGain(); wlfoD.gain.value = 900; wlfo.connect(wlfoD).connect(wbp.frequency);
  const wpan = ac.createStereoPanner(); const plfo = ac.createOscillator(); plfo.frequency.value = 0.13; plfo.connect(wpan.pan);
  const wg = ac.createGain(); wg.gain.value = 0;
  whisper.connect(wbp).connect(wg).connect(wpan).connect(bus);
  whisper.start(); wlfo.start(); plfo.start();

  // Haunting tension swell: dissonant, slowly beating partials that rise.
  function haunt(dur = 1.4) {
    const t = ac.currentTime, g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.15);
    g.connect(bus);
    for (const [f, type] of [[98, 'sine'], [103.8, 'sine'], [146.8, 'triangle'], [1567, 'sine'], [1661, 'sine'], [2349, 'sine']]) {
      const o = ac.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.06, t + dur);
      const og = ac.createGain(); og.gain.value = f > 1000 ? 0.12 : 0.5;
      o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.2);
    }
    // reversed-breath: noise swelling into the scare
    const n = noise(BROWN), hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 400;
    const ng = ac.createGain(); ng.gain.setValueAtTime(0, t); ng.gain.exponentialRampToValueAtTime(0.25, t + dur); ng.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    n.connect(hp).connect(ng).connect(bus); n.start(t); n.stop(t + dur + 0.1);
  }

  // The scream: detuned saw choir forced through an open "aah" vowel, a breathy hiss,
  // a sub impact and a deep growl underneath. Compressed so it is shocking but not loud.
  function scream() {
    const t = ac.currentTime;
    const v = ac.createGain();
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(0.42, t + 0.025);
    v.gain.setTargetAtTime(0.22, t + 0.12, 0.2);
    v.gain.linearRampToValueAtTime(0, t + 1.5);
    const vowel = ac.createGain();
    for (const [f, q, g] of [[780, 5, 1], [1180, 7, 0.7], [2650, 9, 0.35], [3400, 10, 0.2]]) {
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gg = ac.createGain(); gg.gain.value = g;
      vowel.connect(bp).connect(gg).connect(v);
    }
    v.connect(shaper(2)).connect(bus);
    const vib = ac.createOscillator(); vib.frequency.value = 9;
    const vibD = ac.createGain(); vibD.gain.value = 22; vib.connect(vibD); vib.start(t); vib.stop(t + 1.6);
    for (const f of [311, 329, 466, 494, 659]) {
      const o = ac.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.6, t);
      o.frequency.exponentialRampToValueAtTime(f * 1.18, t + 0.12);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, t + 1.4);
      vibD.connect(o.frequency);
      o.connect(vowel); o.start(t); o.stop(t + 1.6);
    }
    const hiss = noise(), hhp = ac.createBiquadFilter(); hhp.type = 'highpass'; hhp.frequency.value = 2500;
    const hg = ac.createGain(); hg.gain.setValueAtTime(0.3, t); hg.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    hiss.connect(hhp).connect(hg).connect(bus); hiss.start(t); hiss.stop(t + 0.8);
    const boom = ac.createOscillator(); boom.frequency.setValueAtTime(70, t); boom.frequency.exponentialRampToValueAtTime(24, t + 1.1);
    const bg = ac.createGain(); bg.gain.setValueAtTime(0.6, t); bg.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    boom.connect(bg).connect(bus); boom.start(t); boom.stop(t + 1.3);
    growl(1.8, 0.55, 0.7);
  }

  return {
    growl, haunt, scream,
    // closeness 0..1 → breathing growl + whispers
    setPresence(c) {
      const t = ac.currentTime, k = Math.max(0, Math.min(1, c));
      breath.out.gain.setTargetAtTime(k * k * 0.75, t, 0.25);
      breathLfo.frequency.setTargetAtTime(0.28 + k * 0.5, t, 0.5);
      breath.rattle.frequency.setTargetAtTime(24 + k * 12, t, 0.4);
      wg.gain.setTargetAtTime(k * 0.06, t, 0.4);
    },
  };
}

// ======================================================================= JUMPSCARE
// The face itself lives in face.js.
function tint(src, rgb) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = rgb; g.fillRect(0, 0, c.width, c.height);
  return c;
}

export function createJumpscare() {
  const cv = document.createElement('canvas');
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: 9, pointerEvents: 'none', display: 'none', background: '#000' });
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const face = drawFace(640, 800), red = tint(face, '#ff2a1a'), cyan = tint(face, '#20d8ff');
  let t = -1;

  return {
    start() { t = 0; cv.style.display = 'block'; cv.width = innerWidth; cv.height = innerHeight; },
    stop() { t = -1; cv.style.display = 'none'; },
    get active() { return t >= 0; },
    // returns true while still playing
    update(dt) {
      if (t < 0) return false;
      t += dt;
      const W = cv.width, H = cv.height;
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      // lunge: starts huge and blurred-in, snaps to fill the screen, then keeps creeping closer
      const lunge = t < 0.09 ? 2.3 - t * 12 : 1.12 + t * 0.22;
      const shake = (t < 0.6 ? 26 : 10) * (0.5 + Math.random());
      const flicker = t > 0.15 && Math.random() < 0.12;
      if (!flicker) {
        const fh = H * lunge, fw = fh * (face.width / face.height);
        const x = (W - fw) / 2 + (Math.random() - 0.5) * shake, y = (H - fh) / 2 - H * 0.03 + (Math.random() - 0.5) * shake;
        // uncanny warp: draw in horizontal strips that ripple sideways
        const strips = 48, sh = face.height / strips;
        for (let i = 0; i < strips; i++) {
          const off = Math.sin(i * 0.7 + t * 40) * 6 + Math.sin(i * 0.23 - t * 17) * 10;
          g.drawImage(face, 0, i * sh, face.width, sh + 1, x + off, y + (i * fh) / strips, fw, fh / strips + 1);
        }
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.35;
        const split = 6 + Math.random() * 16;
        g.drawImage(red, x - split, y, fw, fh);
        g.drawImage(cyan, x + split, y + split * 0.3, fw, fh);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        // horizontal tear glitches
        for (let i = 0; i < 5; i++) {
          if (Math.random() < 0.5) continue;
          const sy = Math.random() * H, sh = 4 + Math.random() * 30, off = (Math.random() - 0.5) * 80;
          g.drawImage(cv, 0, sy, W, sh, off, sy, W, sh);
        }
        // grain + red wash on the first frames
        g.fillStyle = `rgba(120,0,0,${Math.max(0, 0.35 - t)})`; g.fillRect(0, 0, W, H);
      }
      // fade to black at the end
      if (t > 1.05) { g.fillStyle = `rgba(0,0,0,${Math.min(1, (t - 1.05) / 0.25)})`; g.fillRect(0, 0, W, H); }
      return t < 1.35;
    },
  };
}
