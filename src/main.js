import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as TX from './textures.js';
import { createGame } from './game.js';
import { createNet } from './net.js';
import { hash, rng } from './textures.js';
import {
  L, XW, H, FH, LEVELS, HB, FE, BR,
  buildHouse, buildChimney, buildFacade, buildBalcony, buildFireEscape, buildBridge,
  buildPath, buildLamps, buildCeiling, buildTree, bushGeometry, grassClump, mirrorKitX,
} from './builders.js';

const HALF = 3, N = 2 * HALF;       // chunks kept around the player: the loaded edge is always ≥ 60 m away
const SPAN = N * L;
const FADE_NEAR = 26, FADE_FAR = 56; // the street dissolves into fog well before the loaded edge

// Fog = atmospheric exp² haze + a fade by distance along the street axis, so chunks are created and
// removed while completely hidden. Materials can opt out with the NO_FADE define (used by the giant).
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying float vFadeZ;\n#endif\n';
// both varyings stay linear in view space (abs() happens per pixel) so huge planes interpolate correctly
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFadeZ = dot( viewMatrix[2].xyz, mvPosition.xyz );\n#endif\n';
THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFadeZ;');
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix',
  `#ifndef NO_FADE\n\t\tfogFactor = max( fogFactor, smoothstep( ${FADE_NEAR.toFixed(1)}, ${FADE_FAR.toFixed(1)}, abs( vFadeZ ) ) );\n\t#endif\n\tgl_FragColor.rgb = mix`);
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color(0x5f6849);
scene.background = FOG;
scene.fog = new THREE.FogExp2(FOG, 0.0145);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.18;

const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 700);
camera.rotation.order = 'YXZ';

// ---------------------------------------------------------------- textures & materials
const T = {
  siding: TX.sidingTex(), roof: TX.roofTex(), wood: TX.woodTex([128, 64, 28], 5), deck: TX.woodTex([118, 110, 96], 9, 10),
  wallpaper: TX.wallpaperTex(), concrete: TX.concreteTex('#8b8676', 55, false), path: TX.concreteTex('#77715f', 51, true),
  curb: TX.curbTex(), ground: TX.groundTex(), facade: TX.facadeTex(), facadeE: TX.facadeEmissiveTex(7, Math.floor(H / FH)),
  shutter: TX.shutterTex(), brick: TX.brickTex(), ceil: TX.ceilingTex(), grate: TX.grateTex(), radial: TX.radialTex(), paper: TX.paperTex(),
};
T.facadeE.repeat.set(1 / 16, 1 / Math.floor(H / FH));

const std = (o) => new THREE.MeshStandardMaterial(o);
const MAT = {
  siding: std({ map: T.siding, bumpMap: T.siding, bumpScale: 2.0, roughness: 0.82 }),
  trim: std({ color: 0xd2cbb4, roughness: 0.7 }),
  roof: std({ map: T.roof, roughness: 0.95 }),
  foundation: std({ map: T.concrete, roughness: 0.95 }),
  floorWood: std({ map: T.wood, color: 0xd9c0a8, roughness: 0.45, metalness: 0.05 }),
  wallpaper: std({ map: T.wallpaper, roughness: 0.9 }),
  ceilingWhite: std({ color: 0xe9dfc4, roughness: 0.9 }),
  deck: std({ map: T.deck, roughness: 0.85 }),
  glass: std({ color: 0x1c2620, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.32, emissive: 0xffb260, emissiveIntensity: 0.1, depthWrite: false }),
  shutter: std({ map: T.shutter, roughness: 0.7 }),
  door: std({ color: 0x5a3a22, roughness: 0.6 }),
  lampGlow: std({ color: 0xfff4dc, emissive: 0xffd08a, emissiveIntensity: 7 }),
  shadeGlow: std({ color: 0xf5e2b8, emissive: 0xffc070, emissiveIntensity: 2.5 }),
  metalDark: std({ color: 0x1b1d1a, roughness: 0.5, metalness: 0.7 }),
  brick: std({ map: T.brick, roughness: 0.9 }),
  fabric: std({ color: 0x7c3b2f, roughness: 1 }),
  blanket: std({ color: 0x4d5a6e, roughness: 1 }),
  rug: std({ color: 0x5a4256, roughness: 1 }),
  picture: std({ color: 0x6f8a76, roughness: 0.6 }),
  darkwood: std({ color: 0x3a2314, roughness: 0.55 }),
  mattress: std({ color: 0xddd6c6, roughness: 0.95 }),
  path: std({ map: T.path, roughness: 0.92 }),
  curb: std({ map: T.curb, roughness: 0.85 }),
  ac: std({ color: 0x9c9c94, metalness: 0.45, roughness: 0.5 }),
  leaves: std({ color: 0x1c2714, roughness: 1 }),
  bark: std({ color: 0x2b2218, roughness: 1 }),
  fe: std({ color: 0x433729, metalness: 0.6, roughness: 0.55 }),
  feGrate: std({ color: 0x4a3d2e, metalness: 0.55, roughness: 0.6, alphaMap: T.grate, alphaTest: 0.5, side: THREE.DoubleSide }),
  facade: std({ map: T.facade, emissiveMap: T.facadeE, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.92 }),
  facadeDetail: std({ color: 0x969280, roughness: 0.9 }),
  balcony: std({ color: 0xd9d5c5, roughness: 0.7 }),
  beam: std({ map: T.ceil, roughness: 0.95 }),
  ceilLight: std({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 14 }),
  ground: std({ map: T.ground, roughness: 1 }),
};

// ---------------------------------------------------------------- instanced kits
class InstGroup {
  constructor(geoms, max, { cast = false, receive = true } = {}) {
    this.max = max; this.meshes = [];
    for (const [mk, g] of geoms) {
      if (!MAT[mk]) throw new Error('missing material ' + mk);
      const im = new THREE.InstancedMesh(g, MAT[mk], max);
      im.count = 0; im.frustumCulled = false; im.castShadow = cast; im.receiveShadow = receive;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im); this.meshes.push(im);
    }
  }
  set(list) {
    const n = Math.min(list.length, this.max);
    for (const im of this.meshes) {
      for (let i = 0; i < n; i++) im.setMatrixAt(i, list[i]);
      im.count = n; im.instanceMatrix.needsUpdate = true;
    }
  }
}

const houseKit = buildHouse(), lampKit = buildLamps(), pathKit = buildPath();
const feBuilt = buildFireEscape().build();
const G = {
  house: new InstGroup(houseKit.build(), 2 * N, { cast: true }),
  chimney: new InstGroup(buildChimney().build(), 2 * N, { cast: true }),
  path: new InstGroup(pathKit.build(), N),
  lamp: new InstGroup(lampKit.build(), N, { cast: true }),
  ceiling: new InstGroup(buildCeiling().build(), N, { receive: false }),
  facade: new InstGroup(buildFacade().build(), 2 * N),
  balcony: new InstGroup(buildBalcony().build(), 2 * N * 12),
  feR: new InstGroup(feBuilt, LEVELS * N),
  feL: new InstGroup(mirrorKitX(feBuilt), LEVELS * N),
  bridge: new InstGroup(buildBridge().build(), N),
  tree: new InstGroup(buildTree().build(), N, { cast: true }),
};
const bushes = new THREE.InstancedMesh(bushGeometry(), MAT.leaves, N * 14);
bushes.frustumCulled = false; bushes.castShadow = true; bushes.receiveShadow = true; scene.add(bushes);

const decalMat = new THREE.MeshBasicMaterial({ map: T.radial, color: 0xffb860, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const decals = new THREE.InstancedMesh(decalGeo, decalMat, N * 6);
decals.frustumCulled = false; decals.renderOrder = 2; scene.add(decals);

// Long static planes (facades, ground, ceiling) — repositioned in chunk steps.
function planeUV(g, f) {
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const [u, v] = f(p.getX(i), p.getY(i), p.getZ(i)); uv.setXY(i, u, v); }
}
const facadePlanes = [];
for (const s of [1, -1]) {
  const g = new THREE.PlaneGeometry(SPAN, H, 1, 1);
  g.rotateY(-s * Math.PI / 2);
  g.translate(s * XW, H / 2, SPAN / 2);
  planeUV(g, (x, y, z) => [z / 3, y / 3]);
  const m = new THREE.Mesh(g, MAT.facade);
  m.receiveShadow = true; scene.add(m); facadePlanes.push(m);
}
const groundGeo = new THREE.PlaneGeometry(2 * XW + 4, SPAN).rotateX(-Math.PI / 2).translate(0, 0, SPAN / 2);
planeUV(groundGeo, (x, y, z) => [x / 4, z / 4]);
const ground = new THREE.Mesh(groundGeo, MAT.ground);
ground.receiveShadow = true; scene.add(ground);
const ceilGeo = new THREE.PlaneGeometry(2 * XW + 4, SPAN).rotateX(Math.PI / 2).translate(0, H, SPAN / 2);
planeUV(ceilGeo, (x, y, z) => [x / 6, z / 6]);
const ceilingPlane = new THREE.Mesh(ceilGeo, MAT.beam);
scene.add(ceilingPlane);

// ---------------------------------------------------------------- grass (infinite via shader wrap)
const GP = 5 * L;
const GU = { uTime: { value: 0 }, uPZ: { value: 0 }, uP: { value: GP } };
const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
grassMat.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, GU);
  s.vertexShader = 'uniform float uTime;\nuniform float uPZ;\nuniform float uP;\n' + s.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      float iz = instanceMatrix[3][2];
      float gWrap = uP * ceil((uPZ - 0.5 * uP - iz) / uP);
      float hh = position.y;
      vec2 ip = vec2(instanceMatrix[3][0], iz + gWrap);
      float wnd = sin(uTime * 1.1 + ip.x * 0.35 + ip.y * 0.27) * 0.6 + sin(uTime * 2.3 + ip.y * 0.8 + ip.x) * 0.3;
      transformed.x += wnd * hh * hh * 0.12;
      transformed.z += wnd * hh * hh * 0.05;`)
    .replace('#include <project_vertex>', THREE.ShaderChunk.project_vertex.replace(
      'mvPosition = instanceMatrix * mvPosition;', 'mvPosition = instanceMatrix * mvPosition; mvPosition.z += gWrap;'))
    .replace('#include <worldpos_vertex>', THREE.ShaderChunk.worldpos_vertex.replace(
      'worldPosition = instanceMatrix * worldPosition;', 'worldPosition = instanceMatrix * worldPosition; worldPosition.z += gWrap;'));
};

function grassFree(x, zl) {
  const ax = Math.abs(x);
  if (ax < 1.42 || ax > XW - 0.12) return false;
  const zr = (x >= 0 ? zl : L - zl) - HB.OZ;
  const { FX, BX, Z0, Z1 } = HB;
  if (ax > FX - 0.1 && ax < BX + 0.1 && zr > Z0 - 0.1 && zr < Z1 + 0.1) return false;
  if (ax > 2.2 && ax < FX && zr > 5.2 && zr < Z1 + 0.1) return false;
  if (ax < 2.35 && zr > 7.35 && zr < 8.65) return false;
  if (ax > 7.8 && ax < 9.0 && zr > 0.65 && zr < 1.75) return false;
  if (ax < 1.95 && (zl < 0.2 || zl > L - 0.2)) return false;
  return true;
}
{
  const COUNT = params.has('lowgrass') ? 4500 : 9000;
  const grass = new THREE.InstancedMesh(grassClump(), grassMat, COUNT);
  const r = rng(5), m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  while (n < COUNT) {
    const x = (r() * 2 - 1) * XW, z = r() * GP;
    if (!grassFree(x, z % L)) continue;
    // a little denser close to the path and houses
    if (Math.abs(x) > 12 && r() < 0.25) continue;
    const s = 0.75 + r() * 0.6;
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    m.compose(v.set(x, 0, z), q, sc.set(s, s * (0.8 + r() * 0.5), s));
    grass.setMatrixAt(n++, m);
  }
  grass.frustumCulled = false; grass.receiveShadow = true;
  scene.add(grass);
}

// ---------------------------------------------------------------- lights
scene.add(new THREE.HemisphereLight(0x8d9a72, 0x1a180f, 0.5));
const sun = new THREE.DirectionalLight(0xd6dcb2, 0.85);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const POOL = 12;
const pool = [];
for (let i = 0; i < POOL; i++) { const p = new THREE.PointLight(0xffcf8a, 0, 10, 2); scene.add(p); pool.push(p); }

const mirrorBox = (b) => ({ x0: -b.x1, x1: -b.x0, y0: b.y0, y1: b.y1, z0: L - b.z1, z1: L - b.z0 });
const mirrorWalk = (w) => ({ x0: -w.x1, x1: -w.x0, z0: L - w.z1, z1: L - w.z0, top: w.top });
const chunkSolids = [...houseKit.solids, ...houseKit.solids.map(mirrorBox), ...lampKit.solids];
const chunkWalks = [...houseKit.walks, ...houseKit.walks.map(mirrorWalk), ...pathKit.walks];
const chunkLights = [...houseKit.lights, ...houseKit.lights.map(l => ({ ...l, x: -l.x, z: L - l.z })), ...lampKit.lights];
const LIGHT_TYPE = {
  street: { color: new THREE.Color(0xffc985), intensity: 26, distance: 15 },
  porch: { color: new THREE.Color(0xffd59a), intensity: 9, distance: 9 },
  room: { color: new THREE.Color(0xffc27a), intensity: 14, distance: 9 },
};

// ---------------------------------------------------------------- per-chunk variation
const treeInfo = (ci) => {
  if (hash(ci * 5 + 1) > 0.32) return null;
  const s = hash(ci * 5 + 2) < 0.5 ? 1 : -1;
  return { x: s * (6.2 + hash(ci * 5 + 3) * 3.5), z: ci * L + (hash(ci * 5 + 4) - 0.5) * 1.2, rot: hash(ci * 5 + 6) * 6.28, s: 0.85 + hash(ci * 5 + 7) * 0.4 };
};
const bridgeLevel = (ci) => (hash(ci * 7 + 3) < 0.3 ? 3 + Math.floor(hash(ci * 13 + 5) * (LEVELS - 5)) : 0);
const BUSH_SPOTS = [[3.25, 2.1], [3.3, 4.85], [10.65, 3.0], [10.6, 8.6], [5.6, 1.2], [9.6, 10.9], [3.4, 10.6], [6.5, -2.5], [12.5, 13.5]].map(([x, z]) => [x, z + HB.OZ]);

let curChunk = null;
function rebuild(pc) {
  curChunk = pc;
  const c0 = pc - HALF, startZ = c0 * L;
  const lists = {}; for (const k of Object.keys(G)) lists[k] = [];
  const rotL = new THREE.Matrix4().makeRotationY(Math.PI);
  const bm = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  let nb = 0, nd = 0;
  for (let ci = c0; ci < c0 + N; ci++) {
    const z = ci * L;
    const R = new THREE.Matrix4().makeTranslation(0, 0, z);
    const Lm = new THREE.Matrix4().makeTranslation(0, 0, z + L).multiply(rotL);
    lists.house.push(R, Lm);
    if (hash(ci * 2) < 0.5) lists.chimney.push(R);
    if (hash(ci * 2 + 1) < 0.5) lists.chimney.push(Lm);
    lists.facade.push(R, Lm);
    lists.path.push(R); lists.lamp.push(R); lists.ceiling.push(R);
    for (let f = 0; f < LEVELS; f++) {
      const m = new THREE.Matrix4().makeTranslation(0, f * FH, z);
      lists.feR.push(m); lists.feL.push(m);
    }
    [R, Lm].forEach((S, side) => {
      for (let f = 1; f < LEVELS; f++) if (hash(ci * 977 + f * 31 + side * 7919) < 0.07)
        lists.balcony.push(S.clone().multiply(new THREE.Matrix4().makeTranslation(0, f * FH, 0)));
      BUSH_SPOTS.forEach(([bx, bz], i) => {
        const h = hash(ci * 131 + i * 17 + side * 3);
        if (h > 0.55 || nb >= N * 14) return;
        const s = 0.6 + hash(ci * 133 + i * 19 + side) * 0.7;
        q.setFromAxisAngle(up, h * 40);
        bm.compose(v.set(bx, 0, bz), q, sc.set(s, s * (0.8 + h * 0.4), s));
        bushes.setMatrixAt(nb, S.clone().multiply(bm));
        bushes.setColorAt(nb, col.setHSL(0.24 + h * 0.06, 0.35, 0.55 + h * 0.5));
        nb++;
      });
    });
    const t = treeInfo(ci);
    if (t) {
      q.setFromAxisAngle(up, t.rot);
      lists.tree.push(new THREE.Matrix4().compose(v.set(t.x, 0, t.z), q, sc.set(t.s, t.s, t.s)));
    }
    const bl = bridgeLevel(ci);
    if (bl) lists.bridge.push(new THREE.Matrix4().makeTranslation(0, bl * FH, z));
    for (const l of lampKit.lights) {
      decals.setMatrixAt(nd++, new THREE.Matrix4().compose(v.set(l.x, 0.06, z), q.identity(), sc.set(7.5, 1, 7.5)));
    }
    for (const l of chunkLights) if (l.type === 'porch') {
      decals.setMatrixAt(nd++, new THREE.Matrix4().compose(v.set(l.x * 0.82, 0.07, z + l.z), q.identity(), sc.set(4, 1, 4)));
    }
  }
  for (const k of Object.keys(G)) G[k].set(lists[k]);
  bushes.count = nb; bushes.instanceMatrix.needsUpdate = true; if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  decals.count = nd; decals.instanceMatrix.needsUpdate = true;
  for (const m of [...facadePlanes, ground, ceilingPlane]) m.position.z = startZ;
  T.facadeE.offset.x = (((startZ / 48) % 1) + 1) % 1;
}

// ---------------------------------------------------------------- floating paper & dust
const PAPERS = 160;
const paperMat = new THREE.MeshStandardMaterial({ map: T.paper, side: THREE.DoubleSide, roughness: 0.9 });
const papers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.21, 0.29), paperMat, PAPERS);
papers.frustumCulled = false; scene.add(papers);
const paperState = [];
{
  const r = rng(99);
  for (let i = 0; i < PAPERS; i++) paperState.push({
    x: (r() * 2 - 1) * (XW - 1), y: r() * 55, z: (r() * 2 - 1) * 45, sp: 0.35 + r() * 0.5,
    ph: r() * 6.28, rx: r() * 6, ry: r() * 6, wr: 0.5 + r() * 1.5,
  });
}
const DUST = 1400;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(DUST * 3), dustSeed = new Float32Array(DUST * 3);
{
  const r = rng(123);
  for (let i = 0; i < DUST; i++) { dustSeed[i * 3] = r(); dustSeed[i * 3 + 1] = r(); dustSeed[i * 3 + 2] = r(); }
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xfff2c8, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
dust.frustumCulled = false; scene.add(dust);

// ---------------------------------------------------------------- post-processing
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.55, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float rnd(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5; float r2 = dot(d,d);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - d * 0.006).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + d * 0.006).b;
      col = mix(col, col * vec3(0.96, 1.03, 0.84), 0.7);
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(vec3(l), col, 0.86);
      col = (col - 0.5) * 1.06 + 0.5;
      col *= 1.0 - r2 * 1.1;
      float g = rnd(floor(vUv * uRes) + fract(uTime * 7.13) * 91.7) - 0.5;
      col += g * 0.055;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(grade);

// ---------------------------------------------------------------- player & physics
const R = 0.3, STEP = 0.6, EYE = 1.62, BODY = 1.75, G_ACC = 16;
const player = { x: 0, z: 0.5, feet: 0.05, vx: 0, vz: 0, vy: 0, ground: true, fly: false, eye: EYE + 0.05, bob: 0 };
const startZ0 = params.has('z') ? +params.get('z') : 0.5;
player.z = startZ0;

function fireEscapeHeight(xr, zr, lim) {
  const { XO, XM, Zs, Ze, F0, F1 } = FE;
  if (xr < XO - 0.02 || zr < Zs || zr > Ze) return -Infinity;
  let best = -Infinity;
  if (xr >= XM || zr <= F0 || zr >= F1) {
    const m = Math.min(Math.floor(lim / FH), LEVELS);
    if (m >= 1) best = m * FH;
  }
  if (xr < XM + 0.02 && zr > F0 && zr < F1) {
    const t = (zr - F0) / (F1 - F0);
    const k = Math.floor(lim / FH - t);
    if (k >= 0 && k < LEVELS) best = Math.max(best, (k + t) * FH);
  }
  return best;
}

// A stair flight is solid when it sits between knee and head height: you can step onto
// it near its low end, walk under its high end, but not walk through its side.
function stairBlocked(px, pz, feet) {
  const { XO, XM, F0, F1 } = FE;
  const xr = Math.abs(px), zl = pz - Math.floor(pz / L) * L;
  if (xr < XO - R || xr > XM + R || zl < F0 - R || zl > F1 + R) return false;
  const t = Math.min(1, Math.max(0, (zl - F0) / (F1 - F0)));
  const k = Math.ceil((feet + STEP) / FH - t);
  if (k < 0 || k >= LEVELS) return false;
  const h = (k + t) * FH;
  return h > feet + STEP && h < feet + BODY;
}

function groundAt(px, pz, feet) {
  const lim = feet + STEP;
  let best = 0;
  const ci = Math.floor(pz / L);
  for (let dc = -1; dc <= 1; dc++) {
    const oz = (ci + dc) * L;
    for (const w of chunkWalks) {
      if (w.top > lim || w.top <= best) continue;
      if (px >= w.x0 && px <= w.x1 && pz >= w.z0 + oz && pz <= w.z1 + oz) best = w.top;
    }
  }
  const zl = pz - ci * L;
  best = Math.max(best, fireEscapeHeight(Math.abs(px), zl, lim));
  const bl = bridgeLevel(ci);
  if (bl && Math.abs(px) <= FE.XO + 0.05 && zl >= BR.z0 && zl <= BR.z1 && bl * FH <= lim) best = Math.max(best, bl * FH);
  return best;
}

function pushOut(p, b, oz, feet) {
  if (b.y1 <= feet + STEP || b.y0 >= feet + BODY) return;
  const z0 = b.z0 + oz, z1 = b.z1 + oz;
  const cx = Math.min(Math.max(p.x, b.x0), b.x1), cz = Math.min(Math.max(p.z, z0), z1);
  const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= R * R) return;
  if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * R; p.z = cz + (dz / d) * R; return; }
  const l = p.x - b.x0, r = b.x1 - p.x, f = p.z - z0, k = z1 - p.z, m = Math.min(l, r, f, k);
  if (m === l) p.x = b.x0 - R; else if (m === r) p.x = b.x1 + R; else if (m === f) p.z = z0 - R; else p.z = z1 + R;
}

function collide(p, feet) {
  for (let it = 0; it < 2; it++) {
    const ci = Math.floor(p.z / L);
    for (let dc = -1; dc <= 1; dc++) {
      const c = ci + dc, oz = c * L;
      for (const b of chunkSolids) pushOut(p, b, oz, feet);
      const t = treeInfo(c);
      if (t) pushOut(p, { x0: t.x - 0.22, x1: t.x + 0.22, y0: 0, y1: 4, z0: t.z - oz - 0.22, z1: t.z - oz + 0.22 }, oz, feet);
    }
  }
  p.x = Math.min(Math.max(p.x, -XW + R), XW - R);
  if (feet > 0.8) {
    const { XO, Zs, Ze } = FE;
    const ci = Math.floor(p.z / L), zl = p.z - ci * L, bl = bridgeLevel(ci);
    const atBridge = bl && Math.abs(feet - bl * FH) < 0.45;
    const inBridgeZ = zl > BR.z0 && zl < BR.z1;
    const ax = Math.abs(p.x), s = p.x >= 0 ? 1 : -1;
    if (ax > XO - 0.6 && zl > Zs - 0.6 && zl < Ze + 0.6) {
      if (!(atBridge && inBridgeZ)) p.x = s * Math.max(ax, XO + R);
      p.z = ci * L + Math.min(Math.max(zl, Zs + R), Ze - R);
    } else if (atBridge && ax < XO + 0.01) {
      p.z = ci * L + Math.min(Math.max(zl, BR.z0 + R), BR.z1 - R);
    }
  }
}

// ---------------------------------------------------------------- input
const controls = new PointerLockControls(camera, document.body);
const overlay = document.getElementById('overlay');
const hud = document.getElementById('hud');
const keys = {};
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return; // typing a name / room code
  keys[e.code] = true;
  if (e.code === 'KeyF' && (game.mode !== 'survival' || game.ghost)) player.fly = !player.fly;
  if (e.code === 'KeyM') toggleAudio();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
const resultEl = document.getElementById('result');
function respawn() {
  Object.assign(player, { x: 0, feet: 0.05, vx: 0, vz: 0, vy: 0, fly: false, ground: true });
  player.z = Math.round(player.z / L) * L + 0.5; player.eye = player.feet + EYE;
  camera.rotation.set(0, Math.random() < 0.5 ? 0 : Math.PI, 0, 'YXZ');
}
function begin(mode) {
  startAudio();
  resultEl.innerHTML = '';
  if (mode === 'survival') respawn();
  game.setMode(mode);
  controls.lock(); overlay.classList.add('hidden');
}
document.getElementById('btnExplore').addEventListener('click', (e) => { e.stopPropagation(); begin('explore'); });
document.getElementById('btnSurvive').addEventListener('click', (e) => {
  e.stopPropagation();
  // resume a paused survival run instead of restarting it
  if (game.mode === 'survival' && (game.alive || game.ghost)) { controls.lock(); overlay.classList.add('hidden'); return; }
  begin('survival');
});
controls.addEventListener('unlock', () => {
  overlay.classList.remove('hidden');
  const b = document.getElementById('btnSurvive').firstChild;
  if (game.mode === 'survival' && (game.alive || game.ghost)) b.textContent = 'TIẾP TỤC';
  else if (game.mode !== 'survival') b.textContent = 'SINH TỒN';
});
controls.addEventListener('lock', () => overlay.classList.add('hidden'));

// ---------------------------------------------------------------- ambient audio
let audio = null;
function startAudio() {
  if (audio) return;
  try {
    const ac = new AudioContext();
    const master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
    const len = ac.sampleRate * 6, buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const ng = ac.createGain(); ng.gain.value = 0.35;
    src.connect(lp).connect(ng).connect(master); src.start();
    for (const [f, gv] of [[60, 0.018], [120, 0.012], [180, 0.004]]) {
      const o = ac.createOscillator(); o.frequency.value = f;
      const g = ac.createGain(); g.gain.value = gv; o.connect(g).connect(master); o.start();
    }
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.05;
    const lg = ac.createGain(); lg.gain.value = 0.12; lfo.connect(lg).connect(master.gain); lfo.start();
    audio = { ac, master, on: true };
  } catch (e) { console.warn(e); }
}
function toggleAudio() {
  if (!audio) return;
  audio.on = !audio.on;
  audio.master.gain.setTargetAtTime(audio.on ? 0.55 : 0, audio.ac.currentTime, 0.2);
}

// ---------------------------------------------------------------- loop
// ---------------------------------------------------------------- multiplayer
const mpStatus = document.getElementById('mpStatus');
const playersEl = document.getElementById('players');
const net = createNet({
  scene,
  onGame: (g) => game.applySnap(g),
  onEvent: (ev) => {
    if (ev.type === 'join') game.toast(`${ev.name} đã vào phòng`, 2);
    if (ev.type === 'leave') game.toast(`${ev.name} đã rời phòng`, 2);
    if (ev.type === 'dead') game.toast(`${ev.name} đã bị bắt`, 2.5, 'bad');
    if (ev.type === 'host' && ev.me) game.toast('Bạn giờ là chủ phòng', 2.5, 'good');
    if (ev.type === 'closed') { game.toast('Mất kết nối máy chủ', 3, 'bad'); setMpStatus(); }
    setMpStatus();
  },
});
function setMpStatus() {
  if (!net.connected) { mpStatus.textContent = 'Đang chơi một mình. Nhập tên + mã phòng rồi Kết nối để chơi cùng bạn bè.'; document.getElementById('mpConnect').textContent = 'KẾT NỐI'; return; }
  mpStatus.textContent = `Đã kết nối phòng "${mpRoom.value || 'liminal'}" · ${net.count} người · ${net.isHost ? 'Bạn là chủ phòng (điều khiển luật chơi)' : 'Chủ phòng điều khiển luật chơi'}`;
  document.getElementById('mpConnect').textContent = 'NGẮT';
}
const mpName = document.getElementById('mpName'), mpRoom = document.getElementById('mpRoom'), mpServer = document.getElementById('mpServer');
mpName.value = localStorage.getItem('liminal-name') || '';
mpRoom.value = params.get('room') || localStorage.getItem('liminal-room') || 'liminal';
const servedOverHttp = location.protocol.startsWith('http');
if (servedOverHttp && !params.has('server')) mpServer.style.display = 'none'; // same origin as the game
mpServer.value = params.get('server') || localStorage.getItem('liminal-server') || '';
function wsUrl() {
  let s = mpServer.style.display === 'none' ? location.host : mpServer.value.trim();
  if (!s) return null;
  if (/^wss?:\/\//.test(s)) return s.replace(/\/?$/, '').replace(/(\/ws)?$/, '/ws');
  const secure = /^https:\/\//.test(s) || (s === location.host && location.protocol === 'https:');
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return `${secure ? 'wss' : 'ws'}://${s}/ws`;
}
document.getElementById('mpConnect').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (net.connected) { net.disconnect(); setMpStatus(); return; }
  const url = wsUrl();
  if (!url) { mpStatus.textContent = 'Nhập địa chỉ máy chủ, ví dụ 192.168.1.5:3000'; return; }
  const name = mpName.value.trim() || 'Người chơi ' + Math.floor(Math.random() * 90 + 10);
  localStorage.setItem('liminal-name', name); localStorage.setItem('liminal-room', mpRoom.value.trim());
  if (mpServer.style.display !== 'none') localStorage.setItem('liminal-server', mpServer.value.trim());
  mpStatus.textContent = 'Đang kết nối…';
  try {
    await net.connect(url, name, mpRoom.value.trim() || 'liminal');
    setMpStatus();
    // drop in next to a friend
    setTimeout(() => {
      const r = net.firstPos();
      if (r) { Object.assign(player, { x: r.x + 1, z: r.z + 1, feet: r.y, vx: 0, vz: 0, vy: 0 }); player.eye = player.feet + EYE; }
    }, 600);
  } catch (err) { mpStatus.textContent = '✗ ' + err.message; }
});
setMpStatus();

const game = createGame({
  scene, camera, player, groundAt, net,
  hudExtra: (t) => { hudExtraText = t; },
  onDeath: ({ reason, survived, best, multi }) => {
    resultEl.innerHTML = `<div class="dead">BẠN ĐÃ BỊ BẮT</div><div class="why">${reason}</div><div class="why">Sống sót ${survived} vòng · Kỷ lục ${best}</div>`
      + (multi ? '<div class="why">Bạn thành hồn ma (F để bay) và sẽ hồi sinh ở vòng sau.</div>' : '');
    document.getElementById('btnSurvive').firstChild.textContent = multi ? 'TIẾP TỤC' : 'CHƠI LẠI';
    controls.unlock(); overlay.classList.remove('hidden');
    document.getElementById('fade').style.opacity = 0;
  },
});
let hudExtraText = '', playersT = 0;
const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
let time = 0;

if (params.has('look')) { const [yaw, pitch] = params.get('look').split(',').map(Number); camera.rotation.set(pitch, yaw, 0, 'YXZ'); }
if (params.has('y')) { player.fly = true; player.feet = +params.get('y'); }
if (params.has('x')) player.x = +params.get('x');

function update(dt) {
  time += dt;
  // keyboard look
  const frozen = game.freeze;
  const lookX = frozen ? 0 : (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0), lookY = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
  if (lookX || lookY) {
    euler.setFromQuaternion(camera.quaternion);
    euler.y += lookX * 1.8 * dt;
    euler.x = Math.max(-1.55, Math.min(1.55, euler.x + lookY * 1.4 * dt));
    camera.quaternion.setFromEuler(euler);
  }

  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, camera.up).normalize();
  const mf = frozen ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = frozen ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const run = keys.ShiftLeft || keys.ShiftRight;
  const wading = player.feet < game.waterLevel - 0.8 ? 0.6 : 1;
  const speed = (player.fly ? (run ? 16 : 7) : run ? 6.2 : 3.0) * wading;
  let wx = fwd.x * mf + right.x * mr, wz = fwd.z * mf + right.z * mr;
  const wl = Math.hypot(wx, wz); if (wl > 0) { wx = (wx / wl) * speed; wz = (wz / wl) * speed; }
  const acc = 1 - Math.exp(-(player.ground || player.fly ? 12 : 2.5) * dt);
  player.vx += (wx - player.vx) * acc; player.vz += (wz - player.vz) * acc;

  const p = { x: player.x + player.vx * dt, z: player.z + player.vz * dt };
  collide(p, player.feet);
  if (stairBlocked(p.x, p.z, player.feet) && !stairBlocked(player.x, player.z, player.feet)) {
    // slide along whichever axis is still free
    if (!stairBlocked(p.x, player.z, player.feet)) p.z = player.z;
    else if (!stairBlocked(player.x, p.z, player.feet)) p.x = player.x;
    else { p.x = player.x; p.z = player.z; }
  }
  // inner stringer of each stair flight: never drop off the side of a flight into the gap by the wall
  {
    const zl = p.z - Math.floor(p.z / L) * L, ax0 = Math.abs(player.x), ax1 = Math.abs(p.x);
    const B = FE.XM + 0.02; // same edge fireEscapeHeight uses for flights
    if (zl > FE.F0 && zl < FE.F1 && Math.min(ax0, ax1) > FE.XO - 0.5 && (ax0 - B) * (ax1 - B) <= 0 && ax0 !== ax1) {
      const lim = Math.max(player.feet, groundAt(player.x, player.z, player.feet));
      const g0 = groundAt(player.x, player.z, lim), g1 = groundAt(p.x, p.z, lim);
      if (Math.abs(g1 - g0) > STEP) p.x = Math.sign(p.x || 1) * (ax0 < B ? B - 0.002 : B + 0.002);
    }
  }
  player.x = p.x; player.z = p.z;

  if (player.fly) {
    const vy = ((keys.Space ? 1 : 0) - (keys.KeyC || keys.ControlLeft ? 1 : 0)) * speed;
    player.feet = Math.min(Math.max(player.feet + vy * dt, 0), H - 2.2);
    player.vy = 0;
    const gh = groundAt(player.x, player.z, player.feet);
    if (player.feet < gh) player.feet = gh;
    player.ground = false;
  } else {
    const gh = groundAt(player.x, player.z, player.feet);
    if (player.ground && keys.Space && !frozen) { player.vy = 4.6; player.ground = false; }
    player.vy -= G_ACC * dt;
    let nf = player.feet + player.vy * dt;
    if (nf <= gh) { nf = gh; player.vy = 0; player.ground = true; }
    else if (player.ground && nf - gh < 0.25 && player.vy <= 0) { nf = gh; player.vy = 0; } // stick to stairs going down
    else player.ground = false;
    player.feet = Math.min(nf, H - 2.2);
  }

  const moving = Math.hypot(player.vx, player.vz);
  if (player.ground && moving > 0.5) player.bob += dt * moving * 2.3;
  const bobY = player.ground ? Math.sin(player.bob) * 0.035 * Math.min(1, moving / 3) : 0;
  const targetEye = player.feet + EYE;
  player.eye += (targetEye - player.eye) * (1 - Math.exp(-(player.fly ? 30 : 18) * dt));
  if (Math.abs(targetEye - player.eye) > 2) player.eye = targetEye;
  camera.position.set(player.x, player.eye + bobY, player.z);
  game.update(dt);
  euler.setFromQuaternion(camera.quaternion);
  net.update(dt, { x: player.x, z: player.z, feet: player.feet, yaw: euler.y, survival: game.mode === 'survival', alive: game.alive, speed: Math.hypot(player.vx, player.vz) });
  playersT -= dt;
  if (playersT <= 0) {
    playersT = 0.5;
    playersEl.innerHTML = net.connected
      ? `<b>${net.count} người</b>` + [`<div>${(mpName.value || 'Bạn')}${net.isHost ? ' ★' : ''} (bạn)${game.mode === 'survival' && !game.alive ? ' — đã bị bắt' : ''}</div>`,
        ...net.players().map((p) => `<div class="${p.mode === 1 && !p.alive ? 'gone' : ''}">${p.name}${p.host ? ' ★' : ''}${p.mode === 1 && !p.alive ? ' — đã bị bắt' : ''}</div>`)].join('')
      : '';
  }

  const pc = Math.round(player.z / L); // load window centred on the player
  if (pc !== curChunk) rebuild(pc);

  // shadow-casting "ceiling" light follows the player
  sun.position.set(player.x - 14, player.feet + 70, player.z + 12);
  sun.target.position.set(player.x, player.feet, player.z);

  // nearest practical lights
  const cands = [];
  for (let c = pc - 2; c <= pc + 2; c++) {
    chunkLights.forEach((l, i) => {
      const x = l.x, y = l.y, z = l.z + c * L;
      const dx = x - player.x, dy = y - player.eye, dz = z - player.z;
      cands.push({ x, y, z, d: Math.sqrt(dx * dx + dy * dy + dz * dz), t: l.type, key: c * 31 + i });
    });
  }
  cands.sort((a, b) => a.d - b.d);
  for (let i = 0; i < POOL; i++) {
    const L0 = pool[i], c = cands[i];
    if (!c) { L0.intensity = 0; continue; }
    const tp = LIGHT_TYPE[c.t];
    const fade = 1 - THREE.MathUtils.smoothstep(c.d, 11, 18);
    let flick = 1;
    if (hash(c.key) < 0.07) flick = Math.sin(time * 37 + c.key) > 0.6 || Math.sin(time * 3.1 + c.key * 2) > 0.85 ? 0.15 : 1;
    L0.position.set(c.x, c.y, c.z); L0.color.copy(tp.color);
    L0.intensity = tp.intensity * fade * flick; L0.distance = tp.distance;
  }

  GU.uTime.value = time; GU.uPZ.value = player.z;

  // paper
  for (let i = 0; i < PAPERS; i++) {
    const s = paperState[i];
    s.y -= s.sp * dt;
    s.x += Math.sin(time * 0.6 + s.ph) * 0.4 * dt;
    s.z += Math.cos(time * 0.45 + s.ph) * 0.3 * dt;
    if (s.y < 0.02) { s.y = 55 + Math.random() * 5; }
    let rz = s.z - player.z; rz = ((rz + 45) % 90 + 90) % 90 - 45;
    const wy = player.feet - 10 + (((s.y - player.feet + 10) % 60) + 60) % 60;
    tmpE.set(s.rx + time * s.wr, s.ry + time * s.wr * 0.7, Math.sin(time * 1.3 + s.ph) * 0.8);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpV.set(s.x, Math.max(0.02, wy), player.z + rz), tmpQ, one);
    papers.setMatrixAt(i, tmpM);
  }
  papers.instanceMatrix.needsUpdate = true;

  for (let i = 0; i < DUST; i++) {
    const a = dustSeed[i * 3], b = dustSeed[i * 3 + 1], c = dustSeed[i * 3 + 2];
    const bx = 24, by = 14, bz = 24;
    const x = a * bx * 2 + Math.sin(time * 0.2 + c * 40) * 0.6;
    const y = b * by * 2 - time * (0.05 + c * 0.1);
    const z = c * bz * 2 + Math.cos(time * 0.17 + a * 40) * 0.6;
    dustPos[i * 3] = player.x + ((((x - player.x) % (2 * bx)) + 3 * bx) % (2 * bx)) - bx;
    dustPos[i * 3 + 1] = player.eye + ((((y - player.eye) % (2 * by)) + 3 * by) % (2 * by)) - by;
    dustPos[i * 3 + 2] = player.z + ((((z - player.z) % (2 * bz)) + 3 * bz) % (2 * bz)) - bz;
  }
  dustGeo.attributes.position.needsUpdate = true;

  grade.uniforms.uTime.value = time;
  const floor = Math.max(0, Math.floor((player.feet + 0.3) / FH));
  hud.textContent = (game.mode === 'survival' ? hudExtraText + ' · ' : '') + `${player.fly ? 'BAY TỰ DO · ' : ''}độ cao ${player.feet.toFixed(1)} m · tầng ${floor} · ${Math.abs(player.z).toFixed(0)} m đã đi`;
}

function loop() {
  let dt = Math.min(clock.getDelta(), 0.05);
  // survival pauses while the menu is open
  if (game.mode === 'survival' && !net.connected && !overlay.classList.contains('hidden') && overlay.style.display !== 'none') dt = 0;
  update(dt);
  composer.render();
  requestAnimationFrame(loop);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth / 2, innerHeight / 2);
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
});

rebuild(Math.floor(player.z / L));
document.getElementById('loading').textContent = '';
if (params.has('nohud')) { overlay.style.display = 'none'; hud.style.display = 'none'; }
window.__liminal = { camera, player, renderer, scene, game, begin, step: update, keys, net };
loop();
