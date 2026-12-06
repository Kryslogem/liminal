// Procedurally painted jumpscare face (drawn once to an offscreen canvas).
import { rng } from './textures.js';

export function drawFace(W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }), r = rng(666);
  const cx = W / 2;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);

  // gaunt, slightly lopsided skull
  const skull = new Path2D();
  skull.moveTo(cx + 6, H * 0.02);
  skull.bezierCurveTo(cx + W * 0.44, H * 0.02, cx + W * 0.47, H * 0.44, cx + W * 0.31, H * 0.64);
  skull.bezierCurveTo(cx + W * 0.22, H * 0.82, cx + W * 0.15, H * 1.02, cx - 8, H * 1.02);
  skull.bezierCurveTo(cx - W * 0.18, H * 1.02, cx - W * 0.27, H * 0.8, cx - W * 0.35, H * 0.6);
  skull.bezierCurveTo(cx - W * 0.46, H * 0.4, cx - W * 0.41, H * 0.03, cx + 6, H * 0.02);
  const sk = g.createRadialGradient(cx - 20, H * 0.5, W * 0.04, cx, H * 0.5, W * 0.55);
  sk.addColorStop(0, '#a19f88'); sk.addColorStop(0.4, '#6c6d58'); sk.addColorStop(0.75, '#2c2d22'); sk.addColorStop(1, '#070806');
  g.fillStyle = sk; g.fill(skull);

  g.save(); g.clip(skull);
  // mottled, sickly skin
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 46; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.7; }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 60; i++) {
    const x = r() * W, y = r() * H, rr = 10 + r() * 70;
    const bl = g.createRadialGradient(x, y, 0, x, y, rr);
    bl.addColorStop(0, `rgba(${30 + r() * 30 | 0},${30 + r() * 20 | 0},15,0.45)`); bl.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = bl; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  // hollow cheeks and temples
  for (const [x, y, rr, a] of [[cx - W * 0.27, H * 0.6, W * 0.2, 0.85], [cx + W * 0.25, H * 0.62, W * 0.2, 0.85], [cx - W * 0.36, H * 0.25, W * 0.15, 0.6], [cx + W * 0.36, H * 0.25, W * 0.15, 0.6]]) {
    const ch = g.createRadialGradient(x, y, 5, x, y, rr);
    ch.addColorStop(0, `rgba(0,0,0,${a})`); ch.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = ch; g.fillRect(0, 0, W, H);
  }
  // wrinkles & veins
  for (let i = 0; i < 70; i++) {
    let x = cx + (r() - 0.5) * W * 0.8, y = r() * H * 0.95, a = r() * Math.PI * 2;
    g.strokeStyle = r() < 0.3 ? 'rgba(70,20,25,0.5)' : 'rgba(15,12,8,0.65)';
    g.lineWidth = 0.6 + r() * 2; g.beginPath(); g.moveTo(x, y);
    const n = 10 + r() * 14;
    for (let j = 0; j < n; j++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * 7; y += Math.sin(a) * 7; g.lineTo(x, y); }
    g.stroke();
  }

  // eyes: ragged, mismatched sockets with tiny burning pupils
  for (const [ex, ey, sc] of [[cx - W * 0.15, H * 0.39, 1.0], [cx + W * 0.16, H * 0.41, 1.28]]) {
    for (let k = 0; k < 9; k++) {
      const so = g.createRadialGradient(ex, ey, 2, ex, ey, W * 0.15 * sc);
      so.addColorStop(0, 'rgba(0,0,0,0.95)'); so.addColorStop(0.6, 'rgba(0,0,0,0.6)'); so.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = so;
      g.beginPath(); g.ellipse(ex + (r() - 0.5) * 26, ey + (r() - 0.5) * 18, W * (0.08 + r() * 0.05) * sc, H * (0.05 + r() * 0.04) * sc, r() * 3, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#000'; g.beginPath(); g.ellipse(ex, ey, W * 0.07 * sc, H * 0.05 * sc, 0.2, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = `rgba(0,0,0,${0.6 + r() * 0.35})`; g.lineWidth = 3 + r() * 7;
      const sx = ex + (r() - 0.5) * 50 * sc;
      g.beginPath(); g.moveTo(sx, ey + 20);
      g.bezierCurveTo(sx + (r() - 0.5) * 30, ey + H * 0.12, sx + (r() - 0.5) * 30, ey + H * 0.2, sx + (r() - 0.5) * 20, ey + H * (0.22 + r() * 0.15));
      g.stroke();
    }
    const px = ex + (r() - 0.5) * 8, py = ey + 3;
    const p = g.createRadialGradient(px, py, 0, px, py, 16 * sc);
    p.addColorStop(0, 'rgba(255,255,240,1)'); p.addColorStop(0.18, 'rgba(255,220,170,0.95)'); p.addColorStop(0.45, 'rgba(200,40,20,0.5)'); p.addColorStop(1, 'rgba(120,0,0,0)');
    g.fillStyle = p; g.fillRect(px - 30, py - 30, 60, 60);
  }
  // nose: two slits
  g.fillStyle = '#030302';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 11, H * 0.555, 5, 17, s * 0.35, 0, Math.PI * 2); g.fill(); }

  // mouth: torn far too wide, jagged lips, cheeks split towards the ears
  const my = H * 0.77, mw = W * 0.27, N = 28;
  const mouth = new Path2D();
  for (let i = 0; i <= N; i++) {
    const u = i / N, x = cx - mw + u * mw * 2, y = my - Math.sin(u * Math.PI) * H * (0.085 + r() * 0.02) - r() * 8;
    if (i) mouth.lineTo(x, y); else mouth.moveTo(x, y);
  }
  for (let i = N; i >= 0; i--) {
    const u = i / N, x = cx - mw + u * mw * 2, y = my + Math.sin(u * Math.PI) * H * (0.15 + r() * 0.025) + r() * 8;
    mouth.lineTo(x, y);
  }
  mouth.closePath();
  g.save(); g.shadowColor = 'rgba(90,0,0,0.9)'; g.shadowBlur = 30; g.fillStyle = '#000'; g.fill(mouth); g.restore();
  g.fillStyle = '#000'; g.fill(mouth);
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(cx + s * mw, my); g.quadraticCurveTo(cx + s * (mw + 50), my - 40, cx + s * (mw + 70), my - 120);
    g.strokeStyle = 'rgba(60,5,5,0.9)'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 2.5; g.stroke();
  }
  // needle teeth, irregular, some broken, pointing into the dark
  g.save(); g.clip(mouth);
  for (const top of [true, false]) {
    for (let i = 0; i < 26; i++) {
      const u = (i + 0.5 + (r() - 0.5) * 0.6) / 26, x = cx - mw + u * mw * 2;
      const edge = top ? my - Math.sin(u * Math.PI) * H * 0.09 - 6 : my + Math.sin(u * Math.PI) * H * 0.155 + 6;
      const len = (18 + r() * 55) * (0.5 + Math.sin(u * Math.PI)) * (r() < 0.15 ? 0.35 : 1);
      const wdt = 3 + r() * 6, lean = (r() - 0.5) * 18, tip = top ? edge + len : edge - len;
      const tg = g.createLinearGradient(x, edge, x + lean, tip);
      tg.addColorStop(0, '#3a2a18'); tg.addColorStop(0.5, '#b8ab88'); tg.addColorStop(1, '#efe6cc');
      g.fillStyle = tg;
      g.beginPath(); g.moveTo(x - wdt, edge); g.lineTo(x + wdt, edge); g.lineTo(x + lean, tip); g.closePath(); g.fill();
    }
  }
  g.restore();

  // darkness from above, faint light from below
  const ul = g.createLinearGradient(0, 0, 0, H);
  ul.addColorStop(0, 'rgba(0,0,0,0.75)'); ul.addColorStop(0.35, 'rgba(0,0,0,0.15)'); ul.addColorStop(0.75, 'rgba(0,0,0,0)'); ul.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = ul; g.fillRect(0, 0, W, H);
  g.restore();

  const vg = g.createRadialGradient(cx, H * 0.55, W * 0.22, cx, H * 0.55, W * 0.8);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.97)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  return c;
}
