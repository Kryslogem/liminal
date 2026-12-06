// Multiplayer client: WebSocket relay protocol + avatars for the other players.
import * as THREE from 'three';

const SEND_HZ = 15;

function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 30px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(128 - g.measureText(text).width / 2 - 12, 12, g.measureText(text).width + 24, 40);
  g.fillStyle = color; g.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.15;
  return s;
}

function makeAvatar(id, name) {
  const hue = (id * 0.618034) % 1;
  const col = new THREE.Color().setHSL(hue, 0.45, 0.5);
  const body = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8, transparent: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6, transparent: true });
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.7, 4, 10), body); torso.position.y = 1.05; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), body); head.position.y = 1.66; g.add(head);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.1), dark); visor.position.set(0, 1.68, -0.15); g.add(visor);
  const legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.12, 0.7, 0); g.add(pivot);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.5, 3, 8), dark); leg.position.y = -0.36; pivot.add(leg);
    legs.push(pivot);
  }
  g.add(nameSprite(name, '#' + col.getHexString()));
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, legs, mats: [body, dark], phase: 0 };
}

export function createNet({ scene, onGame, onEvent }) {
  let ws = null, myId = null, hostId = null, lastSend = 0;
  const remotes = new Map(); // id → { name, state, target, avatar }

  function addRemote(id, name, state) {
    if (remotes.has(id)) return;
    const avatar = makeAvatar(id, name);
    scene.add(avatar.group);
    const r = { id, name, state: state || null, avatar, pos: new THREE.Vector3(), yaw: 0, seen: false };
    remotes.set(id, r);
  }
  function removeRemote(id) {
    const r = remotes.get(id); if (!r) return;
    scene.remove(r.avatar.group); remotes.delete(id);
  }

  function handle(msg) {
    switch (msg.t) {
      case 'welcome':
        myId = msg.id; hostId = msg.host;
        for (const p of msg.players) if (p.id !== myId) addRemote(p.id, p.name, p.state);
        break;
      case 'join': addRemote(msg.id, msg.name); onEvent?.({ type: 'join', name: msg.name }); break;
      case 'leave': { const r = remotes.get(msg.id); removeRemote(msg.id); onEvent?.({ type: 'leave', name: r?.name || '?' }); break; }
      case 'host': hostId = msg.id; onEvent?.({ type: 'host', me: msg.id === myId }); break;
      case 'state': { const r = remotes.get(msg.id); if (r) r.state = msg.s; break; }
      case 'game': onGame?.(msg.g); break;
      case 'dead': { const r = remotes.get(msg.id); onEvent?.({ type: 'dead', name: r?.name || '?', reason: msg.reason }); break; }
    }
  }

  const api = {
    get connected() { return !!ws && ws.readyState === 1 && myId !== null; },
    get isHost() { return api.connected && hostId === myId; },
    get id() { return myId; },
    get count() { return remotes.size + (api.connected ? 1 : 0); },
    players() { return [...remotes.values()].map((r) => ({ name: r.name, host: r.id === hostId, mode: r.state?.m, alive: r.state?.a !== 0 })); },
    firstPos() { for (const r of remotes.values()) if (r.state) return { x: r.state.x, y: r.state.y, z: r.state.z }; return null; },
    alivePos() { for (const r of remotes.values()) if (r.state && r.state.m === 1 && r.state.a) return { x: r.state.x, y: r.state.y, z: r.state.z }; return null; },
    aliveZ() { return [...remotes.values()].filter((r) => r.state && r.state.m === 1 && r.state.a).map((r) => r.state.z); },

    connect(url, name, room) {
      return new Promise((resolve, reject) => {
        api.disconnect();
        let done = false;
        try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
        const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('Hết thời gian chờ máy chủ')); api.disconnect(); } }, 6000);
        ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name, room }));
        ws.onmessage = (e) => {
          let msg; try { msg = JSON.parse(e.data); } catch { return; }
          handle(msg);
          if (msg.t === 'welcome' && !done) { done = true; clearTimeout(timer); resolve({ id: myId, host: hostId === myId }); }
        };
        ws.onerror = () => { if (!done) { done = true; clearTimeout(timer); reject(new Error('Không kết nối được máy chủ')); } };
        ws.onclose = () => {
          for (const id of [...remotes.keys()]) removeRemote(id);
          const was = myId !== null; myId = null; hostId = null; ws = null;
          if (was) onEvent?.({ type: 'closed' });
        };
      });
    },
    disconnect() { if (ws) { try { ws.close(); } catch { /* ignore */ } } ws = null; myId = null; hostId = null; for (const id of [...remotes.keys()]) removeRemote(id); },
    send(obj) { if (api.connected) ws.send(JSON.stringify(obj)); },
    sendGame(g) { api.send({ t: 'game', g }); },
    sendDead(reason) { api.send({ t: 'dead', reason }); },

    // called every frame: stream our own state, animate everyone else
    update(dt, me) {
      if (!api.connected) return;
      const now = performance.now();
      if (now - lastSend > 1000 / SEND_HZ) {
        lastSend = now;
        api.send({ t: 'state', s: { x: +me.x.toFixed(2), y: +me.feet.toFixed(2), z: +me.z.toFixed(2), r: +me.yaw.toFixed(2), m: me.survival ? 1 : 0, a: me.alive ? 1 : 0, v: +me.speed.toFixed(1) } });
      }
      const k = 1 - Math.exp(-12 * dt);
      for (const r of remotes.values()) {
        const s = r.state; if (!s) { r.avatar.group.visible = false; continue; }
        r.avatar.group.visible = true;
        if (!r.seen) { r.pos.set(s.x, s.y, s.z); r.yaw = s.r; r.seen = true; }
        r.pos.x += (s.x - r.pos.x) * k; r.pos.y += (s.y - r.pos.y) * k; r.pos.z += (s.z - r.pos.z) * k;
        let dy = s.r - r.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); r.yaw += dy * k;
        const a = r.avatar;
        a.group.position.copy(r.pos); a.group.rotation.y = r.yaw;
        a.phase += dt * (s.v || 0) * 3;
        const sw = Math.min(1, (s.v || 0) / 3) * 0.6;
        a.legs[0].rotation.x = Math.sin(a.phase) * sw; a.legs[1].rotation.x = -Math.sin(a.phase) * sw;
        const ghost = s.m === 1 && !s.a; // caught players walk on as faint ghosts
        for (const m of a.mats) m.opacity = ghost ? 0.22 : 1;
      }
    },
  };
  return api;
}
