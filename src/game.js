// Survival mode: a giant silent watcher walks the street and announces rules.
// Break a rule — or drown in the rising toxic water — and it comes for you.
import * as THREE from 'three';
import { L, XW, H, FH, HB, FE, LEVELS } from './builders.js';
import { tileNoise } from './textures.js';
import { createHorrorAudio, createJumpscare } from './horror.js';

// ---------------------------------------------------------------- rules
// check(ctx) → true when the player is currently obeying the rule.
const RULES = {
  path: { title: 'Đứng trên lối đi', say: 'Hãy đứng trên lối đi.', count: 8, hold: 5, check: (c) => c.surface === 'path' },
  grass: { title: 'Đứng trên bãi cỏ', say: 'Hãy đứng trên bãi cỏ.', count: 8, hold: 5, check: (c) => c.surface === 'grass' },
  nograss: { title: 'Không được chạm vào cỏ', say: 'Không được chạm vào cỏ.', count: 8, hold: 9, check: (c) => c.surface !== 'grass' },
  house: { title: 'Ở trong một căn nhà', say: 'Hãy vào trong một căn nhà.', count: 12, hold: 6, check: (c) => c.surface === 'house' },
  porch: { title: 'Đứng trên hiên nhà', say: 'Hãy đứng trên hiên nhà.', count: 10, hold: 5, check: (c) => c.surface === 'porch' && c.feet > 0.45 },
  lamp: { title: 'Đứng dưới đèn đường', say: 'Hãy đứng dưới một cột đèn đường.', count: 10, hold: 5, check: (c) => c.lampDist < 2.6 && c.feet < 0.4 },
  still: { title: 'Đứng yên', say: 'Đứng yên. Không được cử động.', count: 5, hold: 6, check: (c) => c.speed < 0.25 && c.grounded },
  move: { title: 'Không được dừng lại', say: 'Không được dừng lại. Hãy tiếp tục di chuyển.', count: 5, hold: 7, check: (c) => c.speed > 1.2 },
  nolook: { title: 'Đừng nhìn nó', say: 'Đừng nhìn nó.', count: 6, hold: 6, check: (c) => c.lookDot < 0.8 },
  high: { title: 'Leo lên tầng 3 thang thoát hiểm', say: 'Hãy leo lên ít nhất tầng ba của thang thoát hiểm.', count: 20, hold: 4, check: (c) => c.feet >= 3 * FH - 0.1 },
  water: { title: 'Leo lên thang thoát hiểm', say: 'Nước độc đang dâng. Hãy leo lên cao.', count: 10, hold: 0, water: true, check: () => true },
};
const SINGLE = ['path', 'grass', 'nograss', 'house', 'porch', 'lamp', 'still', 'move', 'nolook', 'high', 'water'];
const COMBOS = [['path', 'still'], ['grass', 'still'], ['house', 'nolook'], ['lamp', 'still'], ['porch', 'nolook'], ['nograss', 'move'], ['grass', 'nolook'], ['path', 'move']];

const WARN_DIST = 45;   // heartbeat + warning
const CATCH_DIST = 30;  // closer than this along the street = caught

// ---------------------------------------------------------------- monster
function buildMonster() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x0d0e0b, roughness: 1 });
  mat.defines = { NO_FADE: '' }; // the giant stays visible beyond the street fade, as a silhouette in the haze
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const cap = (r, len, parent, y = -len / 2 - r) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat);
    m.position.y = y; parent.add(m); return m;
  };
  const joint = (parent, x, y, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  // legs
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = joint(body, s * 4.2, 54);
    cap(2.1, 24, hip);
    const knee = joint(hip, 0, -28);
    cap(1.6, 23, knee);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 7), mat);
    foot.position.set(0, -27.5, 1.8); knee.add(foot);
    legs.push({ hip, knee });
  }
  const torso = joint(body, 0, 54);
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(4.6, 16, 12), mat);
  pelvis.scale.set(1.25, 0.8, 0.8); torso.add(pelvis);
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 2.6, 28, 14), mat);
  spine.position.y = 14; torso.add(spine);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(5.5, 16, 12), mat);
  chest.scale.set(1.6, 1.1, 0.75); chest.position.y = 26; torso.add(chest);
  // ribs-like ridges for an emaciated silhouette
  for (let i = 0; i < 4; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(3.6 - i * 0.2, 0.35, 6, 16), mat);
    r.rotation.x = Math.PI / 2; r.position.y = 15 + i * 2.6; r.scale.set(1.2, 0.8, 1); torso.add(r);
  }
  torso.rotation.x = 0.16; // hunch toward the viewer
  const neck = joint(torso, 0, 29, 1.2);
  const nk = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.4, 8, 10), mat);
  nk.position.y = 4; neck.add(nk);
  const head = joint(neck, 0, 8.5, 0.8);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(3.4, 18, 14), mat);
  skull.scale.set(0.95, 1.45, 1.0); skull.position.y = 3.6; head.add(skull);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff2d0, emissiveIntensity: 1.5 });
  eyeMat.defines = { NO_FADE: '' };
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), eyeMat);
    e.position.set(s * 1.15, 4.4, 3.05); head.add(e); eyes.push(e);
  }
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = joint(torso, s * 8.2, 26);
    cap(1.35, 25, sh);
    const el = joint(sh, 0, -28.5);
    cap(1.1, 24, el);
    const hand = joint(el, 0, -27);
    for (let f = 0; f < 4; f++) {
      const fg = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 5.5, 4, 6), mat);
      fg.position.set((f - 1.5) * 0.55, -3.2, 0); fg.rotation.z = (f - 1.5) * 0.08; hand.add(fg);
    }
    sh.rotation.z = s * 0.1;
    arms.push({ sh, el });
  }
  root.scale.setScalar(0.54); // ~54 m tall, head just under the 63 m ceiling
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return { root, body, legs, arms, torso, neck, head, eyeMat };
}

// ---------------------------------------------------------------- water
function waterTex() {
  const W = 256, c = document.createElement('canvas'); c.width = c.height = W;
  const g = c.getContext('2d'), img = g.createImageData(W, W);
  // cellular pattern
  const pts = []; for (let i = 0; i < 40; i++) pts.push([Math.random() * W, Math.random() * W]);
  const n = tileNoise(W, W, 8, 8, 3, 404);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    let d1 = 1e9, d2 = 1e9;
    for (const [px, py] of pts) for (let ox = -W; ox <= W; ox += W) for (let oy = -W; oy <= W; oy += W) {
      const dx = x - px - ox, dy = y - py - oy, d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const edge = Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) / 5);
    const v = 0.55 + 0.45 * edge + (n[y * W + x] - 0.5) * 0.3;
    const i = (y * W + x) * 4;
    img.data[i] = 95 * v; img.data[i + 1] = 128 * v; img.data[i + 2] = 40 * v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(10, 60);
  return t;
}

// ---------------------------------------------------------------- game
export function createGame(ctx) {
  const { scene, camera, player, groundAt } = ctx;
  const el = (id) => document.getElementById(id);
  const ui = { box: el('rulebox'), title: el('ruletitle'), num: el('rulenum'), bar: el('rulebar'), sub: el('rulesub'), status: el('rulestatus'), sayLine: el('subtitle'), toast: el('toast'), fade: el('fade'), breath: el('breath') };

  const M = buildMonster();
  M.root.visible = false;
  scene.add(M.root);

  const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * XW, 600).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: waterTex(), color: 0xb8d070, emissive: 0x1e2a06, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false }));
  water.visible = false; water.renderOrder = 3;
  scene.add(water);

  const fogBase = { color: scene.fog.color.clone(), density: scene.fog.density };
  const UNDER = new THREE.Color(0x3e5a16);

  // director = rule schedule, monster, water (run by the room host, or locally when playing solo)
  // me       = this player's own fate: alive → caught → dead (→ respawn next round in multiplayer)
  const S = {
    mode: 'explore', phase: 'off', t: 0, round: 0, rules: [], ids: [], countdown: 1, hold: 0, holdMax: 1, grace: 0,
    waterLevel: -1, waterTarget: 0, waterPhase: 0, breath: 0, lastSurface: 'path', lastRule: null,
    best: +(localStorage.getItem('liminal-best') || 0), survived: 0,
    monsterZ: 0, viewZ: 0, monsterDir: -1, netMonsterZ: null, spawnGrace: 0, walkPhase: 0, lastStep: 0,
    me: 'alive', meT: 0, reason: '', freeze: false, stepSpeed: 2.6, scared: false, snapT: 0, lastTick: 0,
  };
  const net = ctx.net || null;
  const multi = () => !!(net && net.connected);
  const authority = () => !multi() || net.isHost;

  // ---- audio
  let ac = null, out = null, horror = null;
  const scare = createJumpscare();
  function audio() {
    if (ac) return ac;
    try {
      ac = new AudioContext(); out = ac.createGain(); out.gain.value = 0.8; out.connect(ac.destination);
      horror = createHorrorAudio(ac, out);
    } catch (e) { console.warn(e); ac = null; }
    return ac;
  }
  function tone(freq, t0, dur, vol, type = 'sine', f1 = null) {
    if (!audio()) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, ac.currentTime + t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, ac.currentTime + t0 + dur);
    g.gain.setValueAtTime(0, ac.currentTime + t0);
    g.gain.linearRampToValueAtTime(vol, ac.currentTime + t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t0 + dur);
    o.connect(g).connect(out); o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + dur + 0.05);
  }
  const chime = () => { tone(659, 0, 0.9, 0.12, 'triangle'); tone(523, 0.32, 1.1, 0.12, 'triangle'); tone(392, 0.64, 1.4, 0.12, 'triangle'); };
  const tick = (hi) => tone(hi ? 1200 : 900, 0, 0.12, 0.06, 'square');
  const footstep = (vol) => { tone(55, 0, 1.4, vol, 'sine', 22); tone(90, 0, 0.5, vol * 0.4, 'triangle', 30); };
  const presence = (k) => { if (horror) horror.setPresence(k); };
  const success = () => { tone(523, 0, 0.4, 0.08, 'sine'); tone(784, 0.12, 0.6, 0.08, 'sine'); };

  let viVoice = null;
  const pickVoice = () => { viVoice = speechSynthesis?.getVoices?.().find((v) => v.lang?.toLowerCase().startsWith('vi')) || null; };
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speak(text) {
    if (!viVoice || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = viVoice; u.lang = viVoice.lang; u.rate = 0.88; u.pitch = 0.6; u.volume = 0.9;
    setTimeout(() => speechSynthesis.speak(u), 1400);
  }

  // ---- world queries
  function surface() {
    const ax = Math.abs(player.x), ci = Math.floor(player.z / L), zl = player.z - ci * L, zr = player.x >= 0 ? zl : L - zl;
    if (!player.ground) return S.lastSurface;
    let s;
    if (ax > FE.XO - 0.1 && zl > FE.Zs - 0.1 && zl < FE.Ze + 0.1 && player.feet > 0.12) s = 'fe';
    else if (player.feet > 1.5) s = 'bridge';
    else if (ax <= 1.37 && player.feet < 0.2) s = 'path';
    else if (ax > HB.FX + 0.1 && ax < HB.BX - 0.1 && zr > HB.Z0 + HB.OZ + 0.1 && zr < HB.Z1 + HB.OZ - 0.1 && player.feet > 0.4) s = 'house';
    else if (player.feet > 0.12) s = 'porch';
    else s = 'grass';
    S.lastSurface = s;
    return s;
  }
  const headPos = new THREE.Vector3();
  function monsterHead() { M.head.getWorldPosition(headPos); return headPos; }
  const tmp = new THREE.Vector3(), fwd = new THREE.Vector3();
  function sense() {
    const ci = Math.round(player.z / L);
    const lampDist = Math.min(...[-1, 1].map((s) => Math.hypot(player.x - s * 1.2, player.z - ci * L)));
    camera.getWorldDirection(fwd);
    tmp.copy(monsterHead()).sub(camera.position).normalize();
    return { surface: surface(), feet: player.feet, grounded: player.ground, speed: Math.hypot(player.vx, player.vz), lampDist, lookDot: fwd.dot(tmp) };
  }

  let toastTimer = 0;
  function toast(text, sec = 1.6, cls = '') { ui.toast.textContent = text; ui.toast.className = 'show ' + cls; toastTimer = sec; }

  // ---- flow
  function setMode(mode) {
    S.mode = mode;
    const on = mode === 'survival';
    M.root.visible = on;
    ui.box.classList.remove('show');
    ui.sayLine.textContent = '';
    ui.fade.style.opacity = 0;
    scare.stop(); S.scared = false;
    S.waterLevel = -1; S.waterPhase = 0; water.visible = false;
    S.me = 'alive'; S.freeze = false; S.survived = 0; S.rules = []; S.ids = [];
    audio(); presence(0);
    if (on) {
      player.fly = false;
      if (authority()) {
        S.round = 0; S.phase = 'rest'; S.t = 3.5;
        S.monsterDir = Math.random() < 0.5 ? -1 : 1;
        S.monsterZ = refZ() + S.monsterDir * 130;
        S.viewZ = S.monsterZ;
      } else {
        S.phase = 'wait'; S.netMonsterZ = null;
        S.monsterZ = S.viewZ = player.z - 130;
      }
      toast('Đừng để nó bắt được bạn', 3);
      sendSnap(true);
    } else { S.phase = 'off'; sendSnap(true); }
  }

  let forced = null;
  function pickRules() {
    let ids;
    if (forced) { ids = forced; forced = null; S.lastRule = ids[0]; return ids; }
    if (S.round >= 4 && Math.random() < 0.35) ids = COMBOS[Math.floor(Math.random() * COMBOS.length)];
    else {
      do { ids = [SINGLE[Math.floor(Math.random() * SINGLE.length)]]; } while (ids[0] === S.lastRule);
      if (S.round === 1) ids = [['path', 'grass', 'house'][Math.floor(Math.random() * 3)]];
    }
    S.lastRule = ids[0];
    return ids;
  }
  function setRules(ids) {
    S.ids = ids.slice();
    S.rules = ids.map((id) => ({ id, ...RULES[id] }));
  }
  const isWater = () => S.rules.some((r) => r.water);

  // ---------- director (authority only)
  function refZ() {
    // the watcher keeps its distance from the group of living players
    const zs = [];
    if (S.me === 'alive') zs.push(player.z);
    if (multi()) zs.push(...net.aliveZ());
    if (!zs.length) zs.push(player.z);
    return zs.reduce((a, b) => a + b, 0) / zs.length;
  }
  function startRound() {
    S.round++;
    setRules(pickRules());
    const speedUp = Math.max(0.55, 1 - (S.round - 1) * 0.035);
    S.countdown = Math.max(...S.rules.map((r) => r.count)) * speedUp + 0.99;
    S.hold = Math.max(...S.rules.map((r) => r.hold)) + Math.min(3, S.round * 0.15);
    S.phase = 'announce'; S.t = S.countdown;
    if (isWater()) { S.waterPhase = 1; S.waterLevel = -0.6; S.waterTarget = Math.min(8 + S.round * 1.8, (LEVELS - 3) * FH); }
    onAnnounce(); sendSnap(true);
  }
  function startHold() {
    S.phase = 'hold'; S.t = isWater() ? 99 : S.hold; S.holdMax = S.t;
    onHold(); sendSnap(true);
  }
  function endRound() {
    S.phase = 'rest'; S.t = Math.max(3, 7 - S.round * 0.25);
    if (Math.random() < 0.25) { S.monsterDir *= -1; S.monsterZ = refZ() + S.monsterDir * 130; } // it relocates through the fog
    onRoundEnd(); sendSnap(true);
  }
  function direct(dt) {
    if (S.phase === 'rest') { S.t -= dt; if (S.t <= 0) startRound(); }
    else if (S.phase === 'announce') { S.t -= dt; if (S.t <= 0.99) startHold(); }
    else if (S.phase === 'hold') {
      S.t -= dt;
      if (isWater() && S.waterLevel >= S.waterTarget && S.t > 3.5) S.t = 3.5;
      if (S.t <= 0) endRound();
    }
    S.snapT -= dt;
    if (S.snapT <= 0) sendSnap();
  }
  function sendSnap(force = false) {
    if (!multi() || !net.isHost) return;
    if (!force && S.snapT > 0) return;
    S.snapT = 0.12;
    net.sendGame({
      phase: S.mode === 'survival' ? S.phase : 'off', t: S.t, round: S.round, ids: S.ids, countdown: S.countdown, holdMax: S.holdMax,
      monsterZ: S.monsterZ, monsterDir: S.monsterDir, waterLevel: S.waterLevel, waterTarget: S.waterTarget, waterPhase: S.waterPhase,
    });
  }

  // ---------- follower: mirror the host's director
  function applySnap(sn) {
    if (S.mode !== 'survival' || authority()) return;
    const prev = S.phase, idsChanged = sn.ids.join() !== S.ids.join(), newRound = sn.round !== S.round;
    S.round = sn.round; S.countdown = sn.countdown; S.holdMax = sn.holdMax; S.monsterDir = sn.monsterDir;
    if (S.netMonsterZ === null) S.monsterZ = S.viewZ = sn.monsterZ;
    S.netMonsterZ = sn.monsterZ;
    S.waterTarget = sn.waterTarget;
    if (sn.waterPhase !== S.waterPhase || Math.abs(sn.waterLevel - S.waterLevel) > 0.4) S.waterLevel = sn.waterLevel;
    S.waterPhase = sn.waterPhase; water.visible = sn.waterPhase > 0 || sn.waterLevel > -0.5;
    if (idsChanged || newRound) setRules(sn.ids);
    S.phase = sn.phase; S.t = sn.t;
    if (sn.phase === 'off') { ui.box.classList.remove('show'); ui.sayLine.textContent = 'Đang chờ chủ phòng bắt đầu chế độ Sinh tồn…'; return; }
    if (prev === 'wait' || prev === 'off') ui.sayLine.textContent = '';
    if (sn.phase === 'announce' && (prev !== 'announce' || newRound)) onAnnounce();
    else if (sn.phase === 'hold' && prev === 'announce') onHold();
    else if (sn.phase === 'hold' && prev !== 'hold') { showRule(); ui.box.classList.add('danger'); }
    else if (sn.phase === 'rest' && prev === 'hold') onRoundEnd();
  }

  // ---------- shared round hooks
  function showRule() {
    ui.title.textContent = S.rules.map((r) => r.title).join(' + ');
    ui.box.classList.add('show'); ui.box.classList.remove('danger');
  }
  function onAnnounce() {
    if (S.me === 'dead' && multi()) respawn();
    S.grace = 0; S.lastTick = Math.ceil(S.t);
    showRule();
    const say = 'Chú ý. ' + S.rules.map((r) => r.say).join(' ');
    ui.sayLine.textContent = say;
    chime(); speak(say);
    if (isWater()) water.visible = true;
  }
  function onHold() {
    ui.box.classList.add('danger');
    ui.sayLine.textContent = '';
    if (S.me === 'alive' && !S.rules.every((r) => r.check(sense()))) die('Vi phạm luật: ' + ui.title.textContent);
  }
  function onRoundEnd() {
    ui.box.classList.remove('show');
    if (S.waterPhase === 1) S.waterPhase = 2;
    S.rules = [];
    if (S.me === 'alive') {
      S.survived++;
      if (S.survived > S.best) { S.best = S.survived; localStorage.setItem('liminal-best', String(S.best)); }
      success(); toast(`Vòng ${S.round} — an toàn`, 2, 'good');
    }
  }

  // ---------- this player's fate
  function die(reason) {
    if (S.me !== 'alive') return;
    S.me = 'caught'; S.meT = 0; S.reason = reason; S.freeze = true; S.scared = false;
    ui.box.classList.add('danger');
    ui.sayLine.textContent = '';
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (horror) { horror.haunt(1.25); horror.growl(2.4, 0.55, 0.9); }
    if (multi()) net.sendDead(reason);
  }
  function finishDeath() {
    S.me = 'dead'; S.freeze = false;
    scare.stop(); presence(0);
    if (!multi()) S.phase = 'off';
    else { player.fly = true; ui.fade.style.opacity = 0; } // ghost until the next round
    ctx.onDeath({ reason: S.reason, survived: S.survived, best: S.best, multi: multi() });
  }
  function respawn() {
    S.me = 'alive'; S.freeze = false; S.breath = 0; S.spawnGrace = 3;
    // come back next to a living teammate, away from the watcher
    const buddy = net && net.alivePos();
    if (buddy) Object.assign(player, { x: buddy.x + 0.8, z: buddy.z + 0.8, feet: buddy.y, vy: 0 });
    player.fly = false; ui.fade.style.opacity = 0;
    toast('Bạn đã hồi sinh', 2, 'good');
  }

  function updateMonster(dt) {
    // shared position: walked by the director (host), smoothed from snapshots on everyone else
    const target = authority() ? refZ() + S.monsterDir * 70 : (S.netMonsterZ ?? S.monsterZ);
    const dz = target - S.monsterZ;
    const spd = authority() ? S.stepSpeed : Math.max(S.stepSpeed, Math.abs(dz) * 2);
    if (Math.abs(dz) > 0.01) S.monsterZ += Math.sign(dz) * Math.min(Math.abs(dz), spd * dt);
    // what *this* screen shows: when you are caught it comes for you, without moving it for anyone else
    const caught = S.me === 'caught';
    const vt = caught ? player.z + S.monsterDir * 20 : S.monsterZ;
    if (!caught && Math.abs(vt - S.viewZ) > 40) S.viewZ = vt; // relocations happen unseen in the fog
    const vd = vt - S.viewZ, moving = Math.abs(vd) > 1 || Math.abs(dz) > 1;
    const vs = caught ? 18 : Math.max(S.stepSpeed, Math.abs(vd) * 3);
    if (Math.abs(vd) > 0.01) S.viewZ += Math.sign(vd) * Math.min(Math.abs(vd), vs * dt);
    S.walkPhase += dt * (moving ? (caught ? 2.2 : 0.55) : 0.05);
    const ph = S.walkPhase;
    M.root.position.set(Math.sin(ph * 0.5) * 1.5, Math.abs(Math.cos(ph)) * 1.6 - 1.6, S.viewZ);
    M.root.rotation.y = Math.atan2(player.x - M.root.position.x, player.z - S.viewZ); // it always faces you
    const sw = moving ? 0.28 : 0.03;
    M.legs[0].hip.rotation.x = Math.sin(ph) * sw; M.legs[1].hip.rotation.x = -Math.sin(ph) * sw;
    M.legs[0].knee.rotation.x = Math.max(0, -Math.cos(ph)) * sw * 1.6; M.legs[1].knee.rotation.x = Math.max(0, Math.cos(ph)) * sw * 1.6;
    M.arms[0].sh.rotation.x = -Math.sin(ph) * sw * 0.5 + 0.05; M.arms[1].sh.rotation.x = Math.sin(ph) * sw * 0.5 + 0.05;
    M.arms[0].el.rotation.x = -0.15; M.arms[1].el.rotation.x = -0.15;
    const dist = Math.abs(player.z - S.viewZ) + 1;
    const pitch = Math.atan2(48 - player.eye, dist) * 0.6;
    const twitch = S.phase === 'hold' ? Math.sin(performance.now() * 0.013) * 0.04 : 0;
    M.neck.rotation.x = THREE.MathUtils.lerp(M.neck.rotation.x, pitch + (S.me === 'caught' ? 0.4 : 0), 1 - Math.exp(-2 * dt));
    M.head.rotation.z = Math.sin(performance.now() * 0.0004) * 0.15 + twitch;
    M.eyeMat.emissiveIntensity = S.phase === 'hold' || S.me === 'caught' ? 6 : 1.5;
    const step = Math.floor(ph / Math.PI);
    if (moving && step !== S.lastStep) { S.lastStep = step; footstep(Math.min(0.5, 30 / Math.max(30, dist))); }
  }

  function updateWater(dt) {
    if (S.waterPhase === 1) {
      const rate = S.phase === 'announce' ? 0.3 : 0.95; // flood the ground during the countdown, then keep rising
      S.waterLevel = Math.min(S.waterTarget, S.waterLevel + rate * dt);
    } else if (S.waterPhase === 2) {
      S.waterLevel -= 5 * dt;
      if (S.waterLevel < -0.6) { S.waterPhase = 0; }
    }
    if (S.waterPhase === 0 && S.waterLevel < -0.5) water.visible = false;
    if (!water.visible) { ui.breath.style.opacity = 0; return; }
    water.position.set(0, S.waterLevel, player.z);
    water.material.map.offset.y = (water.material.map.offset.y + dt * 0.004) % 1;
    if (S.me === 'alive' && player.eye < S.waterLevel) {
      S.breath += dt;
      if (S.breath > 2.5) die('Chết đuối trong nước độc');
    } else S.breath = Math.max(0, S.breath - dt * 2);
    ui.breath.style.opacity = S.breath > 0 ? 1 : 0;
    ui.breath.firstElementChild.style.width = `${Math.max(0, 100 - (S.breath / 2.5) * 100)}%`;
  }

  function update(dt) {
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) ui.toast.className = ''; }
    const under = water.visible && camera.position.y < S.waterLevel;
    scene.fog.color.copy(under ? UNDER : fogBase.color);
    scene.fog.density = under ? 0.14 : fogBase.density;
    scene.background = scene.fog.color;
    if (S.mode !== 'survival') { if (multi() && net.isHost) { S.snapT -= dt; if (S.snapT <= 0) sendSnap(true), S.snapT = 1; } return; }
    if (dt === 0) { presence(0); return; } // paused (solo only): silence the creature

    if (authority()) direct(dt);
    else if (S.phase === 'announce' || S.phase === 'hold') S.t = Math.max(0.01, S.t - dt); // smooth countdown between snapshots

    updateMonster(dt);
    updateWater(dt);

    const live = S.phase === 'rest' || S.phase === 'announce' || S.phase === 'hold';
    S.spawnGrace = Math.max(0, S.spawnGrace - dt);
    if (S.me === 'alive' && live && S.spawnGrace <= 0) {
      // getting close to the watcher is itself forbidden
      const d = Math.abs(player.z - S.monsterZ);
      presence((62 - d) / (62 - CATCH_DIST));
      if (d < CATCH_DIST) die('Bạn đã đến quá gần nó');
      else if (d < WARN_DIST) {
        S.warnT = (S.warnT || 0) - dt;
        if (S.warnT <= 0) { S.warnT = 0.9; toast('Đừng lại gần nó', 1, 'bad'); }
      }
    } else if (S.me === 'dead') presence(0);

    // rule HUD + continuous checks
    if (S.phase === 'announce' || S.phase === 'hold') {
      const c = sense();
      const ok = S.rules.every((r) => r.check(c));
      const alive = S.me === 'alive';
      if (S.phase === 'announce') {
        ui.num.textContent = Math.max(0, Math.ceil(S.t - 0.99));
        ui.bar.style.width = `${(S.t / S.countdown) * 100}%`;
        ui.box.classList.toggle('danger', S.t < 4);
        if (Math.ceil(S.t) !== S.lastTick) { S.lastTick = Math.ceil(S.t); if (S.t < 4) tick(S.t < 2); }
        ui.status.textContent = !alive ? 'Bạn là hồn ma — chờ vòng sau' : ok ? '✓ Đang đúng luật' : '✗ Chưa đúng luật';
      } else {
        if (isWater()) {
          ui.num.textContent = `${Math.max(0, S.waterLevel).toFixed(1)}m`;
          ui.bar.style.width = `${Math.min(100, (Math.max(0, S.waterLevel) / S.waterTarget) * 100)}%`;
        } else {
          ui.num.textContent = Math.ceil(S.t);
          ui.bar.style.width = `${(S.t / S.holdMax) * 100}%`;
        }
        ui.status.textContent = !alive ? 'Bạn là hồn ma — chờ vòng sau' : isWater() ? 'Giữ đầu trên mặt nước!' : ok ? '✓ Giữ nguyên!' : '✗ ĐANG VI PHẠM';
        if (alive && !ok) { S.grace += dt; if (S.grace > 0.3) die('Vi phạm luật: ' + ui.title.textContent); } else S.grace = 0;
      }
      ui.status.className = !alive ? '' : ok ? 'ok' : 'bad';
    }

    if (S.me === 'caught') {
      S.meT += dt;
      const target = monsterHead().clone();
      const m = new THREE.Matrix4().lookAt(camera.position, target, camera.up);
      camera.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(m), 1 - Math.exp(-3 * dt));
      presence(1);
      const sh = Math.min(1, S.meT / 1.2) * 0.12; // the world trembles as it comes for you
      camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh;
      if (S.meT > 1.25 && !S.scared) {
        S.scared = true; scare.start(); ui.fade.style.opacity = 1;
        if (horror) horror.scream();
      }
      if (S.scared && !scare.update(dt)) finishDeath();
    }
    ctx.hudExtra(`Vòng ${S.round} · Sống sót ${S.survived} · Kỷ lục ${S.best}` + (S.me === 'dead' ? ' · HỒN MA' : ''));
  }

  return {
    update, setMode, applySnap, toast,
    get mode() { return S.mode; },
    get freeze() { return S.freeze; },
    get alive() { return S.me === 'alive'; },
    get ghost() { return S.me === 'dead' && multi(); },
    get waterLevel() { return water.visible ? S.waterLevel : -1; },
    _state: S, _die: die,
    _force(ids) { forced = ids; S.phase = 'rest'; S.t = 0; },
  };
}
