// Procedural canvas textures — everything is generated at load time, no external assets.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(n) {
  let x = (n | 0) ^ 0x27d4eb2d;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// Tileable value-noise fbm. cx/cy = lattice cells on the first octave.
export function tileNoise(w, h, cx, cy, oct, seed) {
  const out = new Float32Array(w * h);
  const r = rng(seed);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const gx = cx << o, gy = cy << o;
    const grid = new Float32Array(gx * gy);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * gy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % gy) * gx, r1 = ((y0 + 1) % gy) * gx;
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * gx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % gx, xb = (x0 + 1) % gx;
        const a = grid[r0 + xa], b = grid[r0 + xb], c = grid[r1 + xa], d = grid[r1 + xb];
        const top = a + (b - a) * sx, bot = c + (d - c) * sx;
        out[y * w + x] += amp * (top + (bot - top) * sy);
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function toTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noiseLayer(g, w, h, noise, amt, mul = [1, 1, 1]) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < w * h; i++) {
    const n = (noise[i] - 0.5) * amt * 255;
    d[i * 4] += n * mul[0]; d[i * 4 + 1] += n * mul[1]; d[i * 4 + 2] += n * mul[2];
  }
  g.putImageData(img, 0, 0);
}

// Clapboard siding: 1m x 1m, five boards.
export function sidingTex() {
  const W = 512, H = 500, [c, g] = makeCanvas(W, H);
  const n = 5, bh = H / n;
  for (let i = 0; i < n; i++) {
    const y0 = i * bh;
    const gr = g.createLinearGradient(0, y0, 0, y0 + bh);
    gr.addColorStop(0, '#e0d3aa'); gr.addColorStop(0.8, '#cdbd90'); gr.addColorStop(1, '#a99a70');
    g.fillStyle = gr; g.fillRect(0, y0, W, bh);
    g.fillStyle = 'rgba(55,46,28,0.85)'; g.fillRect(0, y0 + bh - 5, W, 5);
    g.fillStyle = 'rgba(255,250,232,0.55)'; g.fillRect(0, y0, W, 2);
  }
  noiseLayer(g, W, H, tileNoise(W, H, 48, 6, 4, 11), 0.10);
  noiseLayer(g, W, H, tileNoise(W, H, 4, 4, 3, 12), 0.10);
  return toTex(c);
}

export function roofTex() {
  const W = 512, [c, g] = makeCanvas(W, W), r = rng(3);
  g.fillStyle = '#1e1b18'; g.fillRect(0, 0, W, W);
  const rows = 6, rh = W / rows, tw = W / 4;
  for (let i = 0; i < rows; i++) {
    const off = (i % 2) * tw * 0.5;
    for (let x = -tw; x < W + tw; x += tw) {
      const v = (38 + r() * 24) | 0;
      g.fillStyle = `rgb(${v + 6},${v + 2},${v - 4})`;
      g.fillRect(x + off + 2, i * rh + 2, tw - 4, rh - 3);
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x + off + 2, i * rh + rh - 7, tw - 4, 6);
    }
  }
  noiseLayer(g, W, W, tileNoise(W, W, 64, 64, 2, 31), 0.18);
  noiseLayer(g, W, W, tileNoise(W, W, 4, 4, 3, 32), 0.12);
  return toTex(c);
}

export function woodTex(base, seed, planks = 8) {
  const W = 512, [c, g] = makeCanvas(W, W), r = rng(seed);
  const ph = W / planks;
  for (let i = 0; i < planks; i++) {
    let x = -r() * W;
    while (x < W) {
      const len = W * (0.45 + r() * 0.6);
      const k = 0.78 + r() * 0.4;
      g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
      g.fillRect(x, i * ph, len, ph);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x + len - 2, i * ph, 2, ph);
      x += len;
    }
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, i * ph + ph - 2, W, 2);
  }
  noiseLayer(g, W, W, tileNoise(W, W, 2, 48, 4, seed + 1), 0.22);
  noiseLayer(g, W, W, tileNoise(W, W, 6, 6, 3, seed + 2), 0.1);
  return toTex(c);
}

export function wallpaperTex() {
  const W = 512, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#cfb67a'; g.fillRect(0, 0, W, W);
  for (let x = 0; x < W; x += 64) {
    g.fillStyle = 'rgba(255,238,190,0.35)'; g.fillRect(x + 6, 0, 14, W);
    g.fillStyle = 'rgba(120,90,40,0.18)'; g.fillRect(x + 40, 0, 3, W);
  }
  noiseLayer(g, W, W, tileNoise(W, W, 8, 8, 4, 41), 0.08);
  return toTex(c);
}

export function concreteTex(base = '#757060', seed = 51, seams = true) {
  const W = 512, [c, g] = makeCanvas(W, W);
  g.fillStyle = base; g.fillRect(0, 0, W, W);
  noiseLayer(g, W, W, tileNoise(W, W, 6, 6, 5, seed), 0.22);
  noiseLayer(g, W, W, tileNoise(W, W, 64, 64, 2, seed + 1), 0.12);
  if (seams) {
    g.fillStyle = 'rgba(20,18,12,0.85)'; g.fillRect(0, 0, W, 4);
    g.fillStyle = 'rgba(255,255,240,0.08)'; g.fillRect(0, 4, W, 2);
  }
  return toTex(c);
}

export function curbTex() {
  const W = 256, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#c0922a'; g.fillRect(0, 0, W, W);
  noiseLayer(g, W, W, tileNoise(W, W, 8, 8, 5, 61), 0.3, [1, 0.9, 0.5]);
  return toTex(c);
}

export function groundTex() {
  const W = 512, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#1d1e10'; g.fillRect(0, 0, W, W);
  noiseLayer(g, W, W, tileNoise(W, W, 8, 8, 5, 71), 0.22, [0.9, 1, 0.5]);
  noiseLayer(g, W, W, tileNoise(W, W, 96, 96, 2, 72), 0.16, [1, 1.1, 0.6]);
  return toTex(c);
}

// One 3m x 3m apartment bay with a window. Window spans u 0.8..2.2m, v 0.9..2.4m.
export function facadeTex() {
  const S = 256, [c, g] = makeCanvas(S, S), k = S / 3;
  g.fillStyle = '#878472'; g.fillRect(0, 0, S, S);
  noiseLayer(g, S, S, tileNoise(S, S, 8, 8, 5, 21), 0.2);
  noiseLayer(g, S, S, tileNoise(S, S, 24, 2, 3, 22), 0.1);
  g.fillStyle = 'rgba(30,30,20,0.22)'; g.fillRect(0, S - 5, S, 5);
  const x0 = 0.8 * k, x1 = 2.2 * k, y0 = (3 - 2.4) * k, y1 = (3 - 0.9) * k;
  // rain stains below window
  const st = g.createLinearGradient(0, y1, 0, S);
  st.addColorStop(0, 'rgba(40,40,25,0.35)'); st.addColorStop(1, 'rgba(40,40,25,0)');
  g.fillStyle = st; g.fillRect(x0 + 6, y1, x1 - x0 - 12, S - y1);
  g.fillStyle = '#4e4d42'; g.fillRect(x0 - 5, y0 - 5, x1 - x0 + 10, y1 - y0 + 10);
  g.fillStyle = '#cfcbb8'; g.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#3d4842'); gr.addColorStop(1, '#161c19');
  g.fillStyle = gr; g.fillRect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6);
  g.fillStyle = '#c2bea9';
  g.fillRect((x0 + x1) / 2 - 2, y0, 4, y1 - y0);
  g.fillRect(x0, y0 + (y1 - y0) * 0.33, x1 - x0, 4);
  return toTex(c);
}

// Lit-window mask: 16 bays x 41 floors, each cell 32px.
export function facadeEmissiveTex(seed, floors) {
  const nb = 16, cs = 32, W = nb * cs, Hh = floors * cs, [c, g] = makeCanvas(W, Hh), r = rng(seed);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, Hh);
  const wx0 = (0.8 / 3) * cs, wx1 = (2.2 / 3) * cs, wy0 = (0.6 / 3) * cs, wy1 = (2.1 / 3) * cs;
  for (let f = 0; f < floors; f++) for (let b = 0; b < nb; b++) {
    const p = r();
    const X = b * cs, Y = f * cs;
    if (p < 0.075) {
      const warm = r() < 0.75;
      const col = warm ? [255, 186, 105] : [215, 225, 190];
      const k = 0.55 + r() * 0.45;
      const gr = g.createLinearGradient(0, Y + wy0, 0, Y + wy1);
      gr.addColorStop(0, `rgb(${col[0] * k * 0.7 | 0},${col[1] * k * 0.7 | 0},${col[2] * k * 0.7 | 0})`);
      gr.addColorStop(1, `rgb(${col[0] * k | 0},${col[1] * k | 0},${col[2] * k | 0})`);
      g.fillStyle = gr; g.fillRect(X + wx0, Y + wy0, wx1 - wx0, wy1 - wy0);
      if (r() < 0.5) { g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(X + wx0, Y + wy0, (wx1 - wx0) * (0.2 + r() * 0.4), wy1 - wy0); }
    } else if (p < 0.2) {
      g.fillStyle = `rgb(${18 + r() * 14 | 0},${14 + r() * 8 | 0},6)`;
      g.fillRect(X + wx0, Y + wy0, wx1 - wx0, wy1 - wy0);
    }
  }
  const t = toTex(c);
  t.anisotropy = 4;
  return t;
}

export function shutterTex() {
  const W = 128, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#25272a'; g.fillRect(0, 0, W, W);
  for (let y = 0; y < W; y += 8) {
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, y, W, 3);
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, y + 6, W, 2);
  }
  return toTex(c);
}

export function brickTex() {
  const W = 256, [c, g] = makeCanvas(W, W), r = rng(81);
  g.fillStyle = '#8b8170'; g.fillRect(0, 0, W, W);
  const bh = W / 12, bw = W / 4;
  for (let i = 0; i < 12; i++) {
    const off = (i % 2) * bw / 2;
    for (let x = -bw; x < W + bw; x += bw) {
      const k = 0.75 + r() * 0.35;
      g.fillStyle = `rgb(${130 * k | 0},${58 * k | 0},${42 * k | 0})`;
      g.fillRect(x + off + 2, i * bh + 2, bw - 4, bh - 3);
    }
  }
  noiseLayer(g, W, W, tileNoise(W, W, 16, 16, 3, 82), 0.15);
  return toTex(c);
}

export function ceilingTex() {
  const W = 512, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#56544a'; g.fillRect(0, 0, W, W);
  noiseLayer(g, W, W, tileNoise(W, W, 6, 6, 5, 91), 0.25);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, W, 3); g.fillRect(0, 0, 3, W);
  return toTex(c);
}

// Metal bar grating used as alpha mask (white = solid).
export function grateTex() {
  const W = 64, [c, g] = makeCanvas(W, W);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, W);
  g.fillStyle = '#fff';
  for (let i = 0; i < W; i += 16) { g.fillRect(i, 0, 4, W); g.fillRect(0, i, W, 4); }
  const t = toTex(c, false);
  t.anisotropy = 4;
  return t;
}

export function radialTex() {
  const W = 128, [c, g] = makeCanvas(W, W);
  const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, W, W);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function paperTex() {
  const W = 64, H = 88, [c, g] = makeCanvas(W, H);
  g.fillStyle = '#ddd5bd'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(60,55,40,0.35)';
  for (let y = 12; y < H - 8; y += 6) g.fillRect(8, y, W - 16 - (y * 7) % 18, 2);
  noiseLayer(g, W, H, tileNoise(W, H, 4, 4, 3, 101), 0.15);
  return toTex(c);
}
