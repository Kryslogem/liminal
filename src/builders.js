// Geometry "kits": each kit is a set of boxes/meshes grouped by material, merged into one
// geometry per material, then drawn with InstancedMesh across the infinite street.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './textures.js';

export const L = 24;          // chunk length along the street (m) — one house pair + one fire escape per side
export const XW = 17;         // apartment facade distance from street centre
export const FH = 3;          // floor height
export const LEVELS = 20;     // fire-escape landings (top one at 60m)
export const H = 63;          // ceiling height
export const HB = { FX: 4.0, BX: 10.0, Z0: 1.8, Z1: 10.2, FL: 0.55, OZ: 6 }; // OZ: house shifted to the chunk centre
export const FE = { XO: XW - 1.6, XM: XW - 0.8, Zs: 2.5, Ze: 9.5, F0: 3.8, F1: 8.2 };
export const BR = { z0: 8.25, z1: 9.45 };

// Planar "world space" UVs so tiled textures keep a constant real-world scale.
export function worldUV(g, su = 1, sv = su, mode = 0) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let u, v;
    if (ny >= nx && ny >= nz) { if (mode === 1) { u = z; v = x; } else { u = x; v = z; } }
    else if (nx >= nz) { u = z; v = y; }
    else { u = x; v = y; }
    uv.setXY(i, u / su, v / sv);
  }
  uv.needsUpdate = true;
}

export class Kit {
  constructor() { this.parts = new Map(); this.solids = []; this.walks = []; this.lights = []; }
  add(mat, g) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.index) { const a = []; for (let i = 0; i < g.attributes.position.count; i++) a.push(i); g.setIndex(a); }
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }
  box(mat, x0, x1, y0, y1, z0, z1, o = {}) {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    worldUV(g, o.s ?? 1, o.s2 ?? o.s ?? 1, o.m ?? 0);
    this.add(mat, g);
    if (o.solid) this.solids.push({ x0, x1, y0, y1, z0, z1 });
    if (o.walk) this.walks.push({ x0, x1, z0, z1, top: y1 });
    return g;
  }
  obox(mat, w, h, d, matrix, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(matrix);
    worldUV(g, o.s ?? 1, o.s2 ?? o.s ?? 1, o.m ?? 0);
    this.add(mat, g);
  }
  geom(mat, g, o = {}) {
    if (o.uv !== false) worldUV(g, o.s ?? 1, o.s2 ?? o.s ?? 1, o.m ?? 0);
    this.add(mat, g);
  }
  shiftZ(dz) {
    for (const list of this.parts.values()) for (const g of list) g.translate(0, 0, dz);
    for (const b of this.solids) { b.z0 += dz; b.z1 += dz; }
    for (const w of this.walks) { w.z0 += dz; w.z1 += dz; }
    for (const l of this.lights) l.z += dz;
    return this;
  }
  build() {
    const out = new Map();
    for (const [m, list] of this.parts) out.set(m, mergeGeometries(list, false));
    return out;
  }
}

// Mirror a built kit across x=0 (flipping triangle winding so faces stay front-facing).
export function mirrorKitX(built) {
  const out = new Map();
  for (const [m, g0] of built) {
    const g = g0.clone();
    g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.index.needsUpdate = true;
    out.set(m, g);
  }
  return out;
}

// Split a wall rectangle into cells around openings.
function cells(s0, s1, y0, y1, ops, cb) {
  const S = [s0, s1], Y = [y0, y1];
  for (const o of ops) {
    for (const v of [o.s0, o.s1]) if (v > s0 && v < s1) S.push(v);
    for (const v of [o.y0, o.y1]) if (v > y0 && v < y1) Y.push(v);
  }
  S.sort((a, b) => a - b); Y.sort((a, b) => a - b);
  for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
    const a = S[i], b = S[i + 1], c = Y[j], d = Y[j + 1];
    if (b - a < 1e-4 || d - c < 1e-4) continue;
    const ms = (a + b) / 2, my = (c + d) / 2;
    if (ops.some(o => ms > o.s0 && ms < o.s1 && my > o.y0 && my < o.y1)) continue;
    cb(a, b, c, d);
  }
}

// Wall-relative box helper. u = along wall, v = height, w = distance outward from the outer face.
function frame(k, axis, outer, dir) {
  return (mat, u0, u1, v0, v1, w0, w1, o) => {
    const a = outer + dir * w0, b = outer + dir * w1;
    return axis === 'x' ? k.box(mat, a, b, v0, v1, u0, u1, o) : k.box(mat, u0, u1, v0, v1, a, b, o);
  };
}

// ---------------------------------------------------------------- HOUSE
export function buildHouse() {
  const k = new Kit();
  const { FX, BX, Z0, Z1, FL } = HB;
  const T = 0.12, TI = 0.03, EAVE = FL + 2.7, MX = (FX + BX) / 2, RIDGE = EAVE + 2.0;
  const IN = { fx: FX + T + TI, bx: BX - T - TI, z0: Z0 + T + TI, z1: Z1 - T - TI };

  k.box('foundation', FX - 0.02, BX + 0.02, 0, FL, Z0 - 0.02, Z1 + 0.02, { walk: true, s: 2 });
  k.box('floorWood', FX + T, BX - T, FL, FL + 0.006, Z0 + T, Z1 - T, { s: 1.2 });
  k.box('ceilingWhite', FX + T, BX - T, FL + 2.6, FL + 2.64, Z0 + T, Z1 - T);

  const wy0 = FL + 0.85, wy1 = FL + 2.1;
  const walls = [
    { axis: 'x', outer: FX, dir: -1, span: [Z0, Z1], ispan: [Z0 + T, Z1 - T],
      ops: [{ s0: 7.5, s1: 8.5, y0: FL, y1: FL + 2.1, door: true }, { s0: 2.7, s1: 4.9, y0: wy0, y1: wy1 }, { s0: 5.95, s1: 6.95, y0: wy0, y1: wy1 }] },
    { axis: 'x', outer: BX, dir: 1, span: [Z0, Z1], ispan: [Z0 + T, Z1 - T],
      ops: [{ s0: 3.5, s1: 4.7, y0: wy0, y1: wy1 }, { s0: 7.3, s1: 8.5, y0: wy0 + 0.25, y1: wy1 }] },
    { axis: 'z', outer: Z0, dir: -1, span: [FX + T, BX - T], ispan: [FX + T + TI, BX - T - TI],
      ops: [{ s0: 6.4, s1: 7.6, y0: wy0, y1: wy1 }] },
    { axis: 'z', outer: Z1, dir: 1, span: [FX + T, BX - T], ispan: [FX + T + TI, BX - T - TI],
      ops: [{ s0: 6.4, s1: 7.6, y0: wy0, y1: wy1 }] },
  ];
  for (const w of walls) {
    const fb = frame(k, w.axis, w.outer, w.dir);
    cells(w.span[0], w.span[1], FL, EAVE, w.ops, (a, b, c, d) => fb('siding', a, b, c, d, 0, -T, { solid: true }));
    cells(w.ispan[0], w.ispan[1], FL, FL + 2.6, w.ops, (a, b, c, d) => fb('wallpaper', a, b, c, d, -T, -T - TI, { s: 1 }));
    // baseboard inside
    cells(w.ispan[0], w.ispan[1], FL, FL + 0.1, w.ops, (a, b, c, d) => fb('trim', a, b, c, d, -T - TI, -T - TI - 0.015));
    for (const o of w.ops) {
      if (o.door) {
        for (const [w0, w1] of [[-0.005, 0.035], [-T - TI - 0.03, -T - TI + 0.005]]) {
          fb('trim', o.s0 - 0.1, o.s0, o.y0, o.y1 + 0.1, w0, w1);
          fb('trim', o.s1, o.s1 + 0.1, o.y0, o.y1 + 0.1, w0, w1);
          fb('trim', o.s0 - 0.1, o.s1 + 0.1, o.y1, o.y1 + 0.1, w0, w1);
        }
        continue;
      }
      const fw = 0.08, my = (o.y0 + o.y1) / 2;
      fb('trim', o.s0 - fw, o.s1 + fw, o.y1, o.y1 + 0.12, -0.02, 0.05);
      fb('trim', o.s0 - fw, o.s0, o.y0, o.y1, -0.02, 0.05);
      fb('trim', o.s1, o.s1 + fw, o.y0, o.y1, -0.02, 0.05);
      fb('trim', o.s0 - fw - 0.04, o.s1 + fw + 0.04, o.y0 - 0.06, o.y0, -0.02, 0.09);
      // sash + muntins
      fb('trim', o.s0, o.s1, my - 0.025, my + 0.025, -T * 0.5 - 0.025, -T * 0.5 + 0.025);
      const nv = Math.max(2, Math.round((o.s1 - o.s0) / 0.4));
      for (let i = 1; i < nv; i++) {
        const u = o.s0 + (o.s1 - o.s0) * (i / nv);
        fb('trim', u - 0.015, u + 0.015, o.y0, o.y1, -T * 0.5 - 0.015, -T * 0.5 + 0.015);
      }
      for (const v of [o.y0 + (my - o.y0) * 0.5, my + (o.y1 - my) * 0.5])
        fb('trim', o.s0, o.s1, v - 0.012, v + 0.012, -T * 0.5 - 0.015, -T * 0.5 + 0.015);
      fb('glass', o.s0, o.s1, o.y0, o.y1, -T * 0.5 - 0.004, -T * 0.5 + 0.004);
      // shutters
      fb('shutter', o.s0 - fw - 0.46, o.s0 - fw - 0.03, o.y0, o.y1, 0, 0.035, { s: 0.5 });
      fb('shutter', o.s1 + fw + 0.03, o.s1 + fw + 0.46, o.y0, o.y1, 0, 0.035, { s: 0.5 });
      // interior trim
      fb('trim', o.s0 - 0.07, o.s1 + 0.07, o.y0 - 0.05, o.y0, -T - TI - 0.08, -T - TI + 0.005);
      fb('trim', o.s0 - 0.07, o.s0, o.y0, o.y1 + 0.07, -T - TI - 0.02, -T - TI + 0.005);
      fb('trim', o.s1, o.s1 + 0.07, o.y0, o.y1 + 0.07, -T - TI - 0.02, -T - TI + 0.005);
      fb('trim', o.s0, o.s1, o.y1, o.y1 + 0.07, -T - TI - 0.02, -T - TI + 0.005);
    }
  }

  // corner boards
  for (const cx of [FX, BX]) for (const cz of [Z0, Z1]) {
    const sx = cx === FX ? -1 : 1, sz = cz === Z0 ? -1 : 1;
    k.box('trim', cx + sx * 0.03, cx - sx * 0.12, FL - 0.05, EAVE, cz + sz * 0.03, cz - sz * 0.12);
  }

  // gables
  for (const zz of [Z0, Z1 - T]) {
    const sh = new THREE.Shape();
    sh.moveTo(FX, EAVE); sh.lineTo(BX, EAVE); sh.lineTo(MX, RIDGE); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false });
    g.translate(0, 0, zz);
    k.geom('siding', g);
  }
  // gable vents
  for (const [outer, dir] of [[Z0, -1], [Z1, 1]]) {
    const fb = frame(k, 'z', outer, dir);
    fb('trim', MX - 0.38, MX + 0.38, EAVE + 0.72, EAVE + 1.28, 0, 0.035);
    for (let i = 0; i < 6; i++) fb('shutter', MX - 0.31, MX + 0.31, EAVE + 0.79 + i * 0.075, EAVE + 0.83 + i * 0.075, 0.035, 0.06, { s: 0.5 });
  }

  // roof
  const OH = 0.45, slope = (RIDGE - EAVE) / (MX - FX), a = Math.atan(slope), th = 0.14;
  const len = (MX - FX + OH) / Math.cos(a), zlen = Z1 - Z0 + 2 * OH, zc = (Z0 + Z1) / 2;
  for (const s of [-1, 1]) {
    const ex = s < 0 ? FX - OH : BX + OH, ey = EAVE - OH * slope;
    const nx = s < 0 ? -Math.sin(a) : Math.sin(a), ny = Math.cos(a);
    const m = new THREE.Matrix4().makeRotationZ(s < 0 ? a : -a);
    m.setPosition((MX + ex) / 2 + nx * th / 2, (RIDGE + ey) / 2 + ny * th / 2, zc);
    k.obox('roof', len, th, zlen, m, { m: 1, s: 1.5 });
    // fascia
    k.box('trim', ex - s * 0.0, ex + s * 0.04, ey - 0.16, ey + 0.08, Z0 - OH, Z1 + OH);
    // rake boards on both gable ends
    for (const zz of [Z0 - OH - 0.02, Z1 + OH + 0.02]) {
      const r = new THREE.Matrix4().makeRotationZ(s < 0 ? a : -a);
      r.setPosition((MX + ex) / 2 - nx * 0.02, (RIDGE + ey) / 2 + ny * 0.0 - 0.03, zz);
      k.obox('trim', len, 0.22, 0.05, r);
    }
  }
  k.box('roof', MX - 0.14, MX + 0.14, RIDGE + 0.02, RIDGE + 0.16, Z0 - OH, Z1 + OH, { m: 1, s: 1.5 });

  // porch
  const PX = 2.3, PZ0 = 5.3, PZ1 = Z1;
  k.box('deck', PX, FX, 0, FL, PZ0, PZ1, { walk: true, s: 1 });
  k.box('shutter', PX - 0.02, PX + 0.02, 0.05, FL - 0.06, PZ0, PZ1, { s: 0.4 });
  for (const z of [PZ0 + 0.12, 7.3, 8.7, PZ1 - 0.1]) {
    k.box('trim', PX + 0.04, PX + 0.21, FL, 2.74, z - 0.085, z + 0.085, { solid: true });
    k.box('trim', PX + 0.01, PX + 0.24, FL, FL + 0.2, z - 0.115, z + 0.115);
  }
  k.box('trim', PX, PX + 0.25, 2.54, 2.76, PZ0, PZ1 + 0.05);
  k.box('trim', PX, FX, 2.74, 2.78, PZ0, PZ1);
  {
    const x0 = FX, y0 = 2.98, x1 = PX - 0.3, y1 = 2.8;
    const pl = Math.hypot(x0 - x1, y0 - y1), pa = Math.atan2(y0 - y1, x0 - x1);
    const m = new THREE.Matrix4().makeRotationZ(pa);
    m.setPosition((x0 + x1) / 2, (y0 + y1) / 2 + 0.05, (PZ0 + PZ1) / 2);
    k.obox('roof', pl, 0.1, PZ1 - PZ0 + 0.3, m, { m: 1, s: 1.5 });
    k.box('trim', x1 - 0.04, x1, y1 - 0.1, y1 + 0.1, PZ0 - 0.15, PZ1 + 0.15);
  }
  const rail = (x0, z0, x1, z1) => {
    const alongZ = Math.abs(x1 - x0) < 1e-6;
    const y = FL;
    if (alongZ) {
      k.box('trim', x0 - 0.045, x0 + 0.045, y + 0.86, y + 0.93, z0, z1);
      k.box('trim', x0 - 0.035, x0 + 0.035, y + 0.08, y + 0.14, z0, z1);
      for (let z = z0 + 0.1; z < z1 - 0.03; z += 0.13) k.box('trim', x0 - 0.02, x0 + 0.02, y + 0.14, y + 0.86, z - 0.02, z + 0.02);
      k.solids.push({ x0: x0 - 0.06, x1: x0 + 0.06, y0: y, y1: y + 0.95, z0, z1 });
    } else {
      k.box('trim', x0, x1, y + 0.86, y + 0.93, z0 - 0.045, z0 + 0.045);
      k.box('trim', x0, x1, y + 0.08, y + 0.14, z0 - 0.035, z0 + 0.035);
      for (let x = x0 + 0.1; x < x1 - 0.03; x += 0.13) k.box('trim', x - 0.02, x + 0.02, y + 0.14, y + 0.86, z0 - 0.02, z0 + 0.02);
      k.solids.push({ x0, x1, y0: y, y1: y + 0.95, z0: z0 - 0.06, z1: z0 + 0.06 });
    }
  };
  rail(PX + 0.12, PZ0 + 0.2, PX + 0.12, 7.22);
  rail(PX + 0.12, 8.78, PX + 0.12, PZ1 - 0.18);
  rail(PX + 0.21, PZ0 + 0.12, FX, PZ0 + 0.12);
  // steps
  k.box('deck', 1.5, PX, 0, 0.19, 7.42, 8.58, { walk: true, s: 1 });
  k.box('deck', 1.9, PX, 0, 0.37, 7.42, 8.58, { walk: true, s: 1 });

  // door (swung open, inward)
  k.box('door', IN.fx + 0.02, IN.fx + 0.94, FL, FL + 2.05, 7.52, 7.57, { solid: true, s: 0.5 });
  k.box('metalDark', IN.fx + 0.8, IN.fx + 0.86, FL + 0.95, FL + 1.0, 7.57, 7.63);
  k.box('deck', FX - 0.04, FX + T + TI, FL, FL + 0.015, 7.5, 8.5);

  // porch lamp
  k.box('metalDark', FX - 0.05, FX, FL + 1.68, FL + 2.08, 9.2, 9.4);
  k.box('lampGlow', FX - 0.17, FX - 0.05, FL + 1.72, FL + 1.98, 9.24, 9.36);
  k.box('metalDark', FX - 0.19, FX - 0.05, FL + 1.98, FL + 2.04, 9.22, 9.38);
  k.lights.push({ x: FX - 0.55, y: FL + 1.95, z: 9.3, type: 'porch' });

  // AC unit beside the house
  k.box('foundation', 7.85, 8.95, 0, 0.06, 0.7, 1.7, { s: 2 });
  k.box('ac', 8.0, 8.8, 0.06, 0.78, 0.85, 1.6, { solid: true });
  k.box('metalDark', 8.08, 8.72, 0.78, 0.8, 0.93, 1.52);
  for (let x = 8.05; x < 8.8; x += 0.06) k.box('metalDark', x, x + 0.015, 0.15, 0.7, 0.84, 0.85);

  // ---- interior
  const F = FL;
  k.box('lampGlow', MX - 0.22, MX + 0.22, F + 2.56, F + 2.6, 5.78, 6.22);
  k.lights.push({ x: MX, y: F + 2.2, z: 6.0, type: 'room' });
  // sofa
  k.box('fabric', IN.bx - 0.85, IN.bx, F, F + 0.42, 3.0, 5.2, { solid: true });
  k.box('fabric', IN.bx - 0.22, IN.bx, F + 0.42, F + 0.95, 3.0, 5.2);
  k.box('fabric', IN.bx - 0.85, IN.bx, F + 0.42, F + 0.64, 3.0, 3.18);
  k.box('fabric', IN.bx - 0.85, IN.bx, F + 0.42, F + 0.64, 5.02, 5.2);
  k.box('fabric', IN.bx - 0.8, IN.bx - 0.22, F + 0.42, F + 0.52, 3.2, 4.08);
  k.box('fabric', IN.bx - 0.8, IN.bx - 0.22, F + 0.42, F + 0.52, 4.12, 5.0);
  // coffee table
  k.box('darkwood', 7.6, 8.2, F + 0.38, F + 0.42, 3.6, 4.6);
  for (const [x, z] of [[7.65, 3.65], [8.15, 3.65], [7.65, 4.55], [8.15, 4.55]]) k.box('darkwood', x - 0.025, x + 0.025, F, F + 0.38, z - 0.025, z + 0.025);
  k.box('rug', 6.8, 8.9, F + 0.006, F + 0.014, 2.9, 5.3);
  // bed
  k.box('darkwood', 7.9, IN.bx, F, F + 0.35, 8.0, 9.5, { solid: true });
  k.box('mattress', 7.95, IN.bx - 0.05, F + 0.35, F + 0.55, 8.05, 9.45);
  k.box('darkwood', IN.bx - 0.08, IN.bx, F, F + 0.8, 7.98, 9.52);
  k.box('mattress', IN.bx - 0.45, IN.bx - 0.1, F + 0.55, F + 0.67, 8.2, 9.3);
  k.box('blanket', 7.93, IN.bx - 0.5, F + 0.55, F + 0.6, 8.03, 9.47);
  // dresser
  k.box('darkwood', 4.6, 5.9, F, F + 0.85, IN.z1 - 0.45, IN.z1, { solid: true });
  for (const y of [F + 0.25, F + 0.52]) k.box('trim', 4.65, 5.85, y, y + 0.015, IN.z1 - 0.46, IN.z1 - 0.45);
  // floor lamp
  k.box('metalDark', 9.39, 9.43, F, F + 1.45, 2.33, 2.37);
  k.box('metalDark', 9.25, 9.57, F, F + 0.03, 2.19, 2.51);
  k.box('shadeGlow', 9.24, 9.58, F + 1.4, F + 1.7, 2.18, 2.52);
  // picture frame
  k.box('darkwood', 5.2, 6.2, F + 1.3, F + 2.0, IN.z0, IN.z0 + 0.03);
  k.box('picture', 5.27, 6.13, F + 1.37, F + 1.93, IN.z0 + 0.03, IN.z0 + 0.035);

  return k.shiftZ(HB.OZ);
}

export function buildChimney() {
  const k = new Kit();
  const { FL } = HB, EAVE = FL + 2.7, RIDGE = EAVE + 2.0;
  k.box('brick', 8.3, 8.95, EAVE, RIDGE + 0.9, 3.2, 3.85, { s: 1 });
  k.box('foundation', 8.24, 9.01, RIDGE + 0.9, RIDGE + 1.0, 3.14, 3.91, { s: 2 });
  return k.shiftZ(HB.OZ);
}

// ---------------------------------------------------------------- STREET
export function buildPath() {
  const k = new Kit();
  k.box('path', -1.2, 1.2, 0, 0.05, 0, L, { walk: true, s: 2.4 });
  for (const s of [-1, 1]) k.box('curb', s * 1.2, s * 1.36, 0, 0.1, 0, L, { walk: true, s: 0.6 });
  return k;
}

export function buildLamps() {
  const k = new Kit();
  for (const s of [-1, 1]) {
    const x = s * 1.75, hx = x - s * 0.55;
    const post = new THREE.CylinderGeometry(0.055, 0.08, 3.6, 10);
    post.translate(x, 1.8, 0);
    k.geom('metalDark', post);
    k.box('metalDark', x - 0.13, x + 0.13, 0, 0.3, -0.13, 0.13);
    k.box('metalDark', Math.min(x, hx), Math.max(x, hx), 3.48, 3.54, -0.03, 0.03);
    k.box('metalDark', hx - 0.17, hx + 0.17, 3.42, 3.5, -0.17, 0.17);
    k.box('lampGlow', hx - 0.12, hx + 0.12, 3.12, 3.42, -0.12, 0.12);
    k.box('metalDark', hx - 0.14, hx + 0.14, 3.08, 3.12, -0.14, 0.14);
    k.solids.push({ x0: x - 0.13, x1: x + 0.13, y0: 0, y1: 3.6, z0: -0.13, z1: 0.13 });
    k.lights.push({ x: hx, y: 3.0, z: 0, type: 'street' });
  }
  return k;
}

// ---------------------------------------------------------------- CEILING
export function buildCeiling() {
  const k = new Kit();
  for (let z = 0; z < L; z += 6) k.box('beam', -XW - 1, XW + 1, H - 1.5, H, z - 0.35, z + 0.35, { s: 6 });
  for (const x of [-9.5, 0, 9.5]) k.box('beam', x - 0.3, x + 0.3, H - 0.9, H, 0, L, { s: 6 });
  for (const x of [-4.75, 4.75]) for (let z = 3; z < L; z += 6) {
    k.box('metalDark', x - 1.35, x + 1.35, H - 0.22, H, z - 0.85, z + 0.85);
    k.box('ceilLight', x - 1.2, x + 1.2, H - 0.3, H - 0.22, z - 0.7, z + 0.7);
  }
  return k;
}

// ---------------------------------------------------------------- APARTMENT FACADE (right side)
export function buildFacade() {
  const k = new Kit();
  const floors = Math.floor(H / FH);
  k.box('facadeDetail', XW - 0.4, XW, 0, H, -0.3, 0.3, { s: 3 });
  k.box('foundation', XW - 0.18, XW, 0, 0.7, 0, L, { s: 2 });
  for (let f = 1; f < floors; f++) k.box('facadeDetail', XW - 0.12, XW, f * FH - 0.07, f * FH + 0.05, 0, L, { s: 3 });
  for (let f = 0; f < floors; f++) for (let b = 0; b < L / 3; b++) {
    const z0 = b * 3 + 0.72, z1 = b * 3 + 2.28, y = f * FH;
    k.box('facadeDetail', XW - 0.13, XW, y + 0.82, y + 0.9, z0, z1, { s: 3 });
    k.box('facadeDetail', XW - 0.06, XW, y + 2.4, y + 2.48, z0 + 0.04, z1 - 0.04, { s: 3 });
  }
  return k;
}

export function buildBalcony() {
  const k = new Kit();
  const x0 = XW - 1.1, z0 = 0.45, z1 = 2.55;
  k.box('balcony', x0, XW, 0, 0.13, z0, z1);
  k.box('balcony', x0, x0 + 0.06, 1.0, 1.06, z0, z1);
  for (const z of [z0 + 0.03, z1 - 0.03]) k.box('balcony', x0, XW, 1.0, 1.06, z - 0.03, z + 0.03);
  for (let z = z0 + 0.03; z <= z1; z += 0.15) k.box('balcony', x0 + 0.01, x0 + 0.04, 0.13, 1.0, z - 0.015, z + 0.015);
  for (const z of [z0 + 0.03, z1 - 0.03]) for (let x = x0 + 0.15; x < XW; x += 0.15) k.box('balcony', x - 0.015, x + 0.015, 0.13, 1.0, z - 0.015, z + 0.015);
  return k;
}

// ---------------------------------------------------------------- FIRE ESCAPE (one floor module, right side)
export function buildFireEscape() {
  const k = new Kit();
  const { XO, XM, Zs, Ze, F0, F1 } = FE;
  const run = F1 - F0, rise = FH, ang = Math.atan2(rise, run), Ls = Math.hypot(run, rise);
  const n = 15, dz = run / n;
  for (let i = 1; i < n; i++) {
    const y = (i * rise) / n, zc = F0 + i * dz;
    k.box('feGrate', XO + 0.07, XM - 0.07, y - 0.035, y, zc - dz * 0.5 - 0.01, zc + dz * 0.5 + 0.01, { s: 0.3 });
  }
  for (const x of [XO + 0.05, XM - 0.05]) {
    const m = new THREE.Matrix4().makeRotationX(-ang);
    m.setPosition(x, rise / 2 - 0.1, F0 + run / 2);
    k.obox('fe', 0.05, 0.24, Ls + 0.12, m);
  }
  {
    const m = new THREE.Matrix4().makeRotationX(-ang);
    for (const x of [XO + 0.045, XM - 0.045]) {
      const mm = m.clone(); mm.setPosition(x, rise / 2 + 0.85, F0 + run / 2);
      k.obox('fe', 0.045, 0.05, Ls, mm);
      for (const t of [0.08, 0.5, 0.92]) {
        const z = F0 + t * run, y = t * rise;
        k.box('fe', x - 0.02, x + 0.02, y, y + 0.87, z - 0.02, z + 0.02);
      }
    }
  }
  const P = FH;
  k.box('feGrate', XM, XW - 0.02, P - 0.04, P, Zs, Ze, { s: 0.3 });
  k.box('feGrate', XO, XM, P - 0.04, P, Zs, F0, { s: 0.3 });
  k.box('feGrate', XO, XM, P - 0.04, P, F1, Ze, { s: 0.3 });
  k.box('fe', XO, XO + 0.07, P - 0.17, P - 0.04, Zs, Ze);
  k.box('fe', XM - 0.03, XM + 0.03, P - 0.14, P - 0.04, Zs, Ze);
  k.box('fe', XO, XW, P - 0.14, P - 0.04, Zs, Zs + 0.06);
  k.box('fe', XO, XW, P - 0.14, P - 0.04, Ze - 0.06, Ze);
  // railing along outer edge (open towards the far landing so bridges can attach)
  k.box('fe', XO, XO + 0.05, P + 0.95, P + 1.0, Zs, F1);
  k.box('fe', XO, XO + 0.03, P + 0.47, P + 0.5, Zs, F1);
  for (let i = 0; i <= 4; i++) { const z = Zs + ((F1 - Zs) * i) / 4; k.box('fe', XO, XO + 0.05, P, P + 1.0, z - 0.025, z + 0.025); }
  k.box('fe', XO, XW, P + 0.95, P + 1.0, Zs, Zs + 0.05);
  k.box('fe', XO, XW, P + 0.47, P + 0.5, Zs, Zs + 0.03);
  k.box('fe', XM, XW, P + 0.95, P + 1.0, Ze - 0.05, Ze);
  k.box('fe', XM, XW, P + 0.47, P + 0.5, Ze - 0.03, Ze);
  k.box('fe', XM - 0.025, XM + 0.025, P, P + 1.0, Ze - 0.05, Ze);
  // vertical columns
  for (const z of [Zs + 0.04, Ze - 0.04]) k.box('fe', XO, XO + 0.08, 0, FH, z - 0.04, z + 0.04);
  // diagonal brackets
  for (const z of [Zs + 0.6, (Zs + Ze) / 2, Ze - 0.6]) {
    const x0 = XW, y0 = P - 1.0, x1 = XO + 0.2, y1 = P - 0.12;
    const m = new THREE.Matrix4().makeRotationZ(Math.atan2(y1 - y0, x1 - x0));
    m.setPosition((x0 + x1) / 2, (y0 + y1) / 2, z);
    k.obox('fe', Math.hypot(x1 - x0, y1 - y0), 0.05, 0.05, m);
  }
  return k;
}

export function buildBridge() {
  const k = new Kit();
  const { XO } = FE, { z0, z1 } = BR;
  k.box('feGrate', -XO, XO, -0.05, 0, z0, z1, { s: 0.3 });
  for (const z of [z0, z1 - 0.08]) k.box('fe', -XO, XO, -0.5, -0.05, z, z + 0.08);
  for (const z of [z0 + 0.03, z1 - 0.03]) {
    k.box('fe', -XO, XO, 0.95, 1.0, z - 0.025, z + 0.025);
    k.box('fe', -XO, XO, 0.47, 0.5, z - 0.015, z + 0.015);
    for (let x = -XO + 1; x < XO; x += 2) k.box('fe', x - 0.025, x + 0.025, -0.5, 1.0, z - 0.025, z + 0.025);
  }
  for (let x = -XO; x < XO - 0.5; x += 2) {
    const m = new THREE.Matrix4().makeRotationZ(Math.atan2(0.45, 2));
    for (const z of [z0 + 0.04, z1 - 0.04]) {
      m.setPosition(x + 1, -0.28, z);
      k.obox('fe', Math.hypot(2, 0.45), 0.05, 0.04, m);
    }
  }
  for (let x = -XO; x <= XO; x += 1.5) k.box('fe', x - 0.03, x + 0.03, -0.08, -0.05, z0, z1);
  return k;
}

// ---------------------------------------------------------------- VEGETATION
function blob(r, seed, detail = 3) {
  let g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 3.1 / r + seed) * Math.sin(y * 2.7 / r + seed * 1.3) * Math.sin(z * 3.3 / r + seed * 0.7) * 0.22
      + Math.sin(x * 9.1 / r + seed * 2.1) * Math.sin(z * 8.3 / r + y * 7.7 / r) * 0.07;
    const k = 1 + n;
    p.setXYZ(i, x * k, y * k * 0.85, z * k);
  }
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

export function buildTree() {
  const k = new Kit();
  const trunk = new THREE.CylinderGeometry(0.13, 0.22, 3.4, 8);
  trunk.translate(0, 1.7, 0);
  k.geom('bark', trunk);
  const parts = [[1.6, 0, 4.1, 0], [1.15, 0.85, 3.6, 0.3], [1.25, -0.7, 4.7, -0.4], [1.0, 0.2, 5.3, 0.55], [1.05, -0.3, 3.5, 0.8]];
  parts.forEach(([r, x, y, z], i) => { const g = blob(r, i * 1.7 + 0.3); g.translate(x, y, z); k.geom('leaves', g, { uv: false }); });
  return k;
}

export function bushGeometry() {
  const a = blob(0.55, 2.2), b = blob(0.42, 5.1);
  b.translate(0.35, -0.05, 0.2);
  const g = mergeGeometries([a, b]);
  g.translate(0, 0.38, 0);
  return g;
}

// Clump of grass blades with vertex colours (dark base → lighter tip).
export function grassClump() {
  const r = rng(77), pos = [], col = [], nor = [], idx = [];
  for (let b = 0; b < 11; b++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.24;
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const h = 0.4 + r() * 0.55, w = 0.02 + r() * 0.022;
    const fa = r() * Math.PI * 2, fx = Math.cos(fa), fz = Math.sin(fa);
    const lean = 0.12 + r() * 0.32, la = r() * Math.PI * 2, lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
    const nl = Math.hypot(lx * 0.6, 1, lz * 0.6), nx = (lx * 0.6) / nl, ny = 1 / nl, nz = (lz * 0.6) / nl;
    const shade = 0.65 + r() * 0.6, base = pos.length / 3;
    const segs = [[0, 1], [0.35, 0.85], [0.7, 0.55], [1, 0]];
    for (const [t, wf] of segs) {
      const cx = bx + lx * t * t, cz = bz + lz * t * t, y = h * t;
      const c = [(0.012 + 0.05 * t) * shade, (0.02 + 0.07 * t) * shade, (0.008 + 0.02 * t) * shade];
      if (wf > 0) {
        pos.push(cx - fx * w * wf, y, cz - fz * w * wf, cx + fx * w * wf, y, cz + fz * w * wf);
        col.push(...c, ...c); nor.push(nx, ny, nz, nx, ny, nz);
      } else { pos.push(cx, y, cz); col.push(...c); nor.push(nx, ny, nz); }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
