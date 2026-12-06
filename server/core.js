// Liminal multiplayer server: serves the single-file game and relays WebSocket messages per room.
// The first player in a room is the host: their browser runs the survival "director" (rules, monster,
// water) and the server simply forwards it to everyone else. Host migrates if they leave.
import http from 'node:http';
import os from 'node:os';
import { WebSocketServer } from 'ws';

export function startServer({ html, port = Number(process.env.PORT) || 3000, host = '0.0.0.0', log = console.log } = {}) {
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(html);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found');
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
  const rooms = new Map(); // code → { players: Map<id, peer>, host }
  let nextId = 1;

  const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const broadcast = (room, obj, except) => { const s = JSON.stringify(obj); for (const p of room.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); };

  wss.on('connection', (ws) => {
    let peer = null, room = null;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (data) => {
      let msg; try { msg = JSON.parse(data); } catch { return; }
      if (!peer) {
        if (msg.t !== 'hello') return;
        const code = String(msg.room || 'liminal').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'liminal';
        const name = String(msg.name || 'Khách').replace(/[<>]/g, '').trim().slice(0, 16) || 'Khách';
        if (!rooms.has(code)) rooms.set(code, { players: new Map(), host: null, code });
        room = rooms.get(code);
        if (room.players.size >= 12) { send(ws, { t: 'full' }); ws.close(); return; }
        peer = { id: nextId++, name, ws, state: null };
        room.players.set(peer.id, peer);
        if (room.host === null) room.host = peer.id;
        send(ws, { t: 'welcome', id: peer.id, host: room.host, players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, state: p.state })) });
        broadcast(room, { t: 'join', id: peer.id, name: peer.name }, peer);
        log(`[${code}] + ${name} (${room.players.size} người)`);
        return;
      }
      switch (msg.t) {
        case 'state': peer.state = msg.s; broadcast(room, { t: 'state', id: peer.id, s: msg.s }, peer); break;
        case 'game': if (room.host === peer.id) broadcast(room, { t: 'game', g: msg.g }, peer); break;
        case 'dead': broadcast(room, { t: 'dead', id: peer.id, reason: String(msg.reason || '').slice(0, 80) }, peer); break;
      }
    });

    ws.on('close', () => {
      if (!peer || !room) return;
      room.players.delete(peer.id);
      broadcast(room, { t: 'leave', id: peer.id });
      log(`[${room.code}] - ${peer.name} (${room.players.size} người)`);
      if (room.players.size === 0) { rooms.delete(room.code); return; }
      if (room.host === peer.id) {
        room.host = room.players.keys().next().value;
        broadcast(room, { t: 'host', id: room.host });
      }
    });
  });

  // drop dead connections
  const ping = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
  }, 15000);
  wss.on('close', () => clearInterval(ping));

  server.listen(port, host, () => {
    log('\n  LIMINAL — máy chủ chơi nhiều người đang chạy\n');
    log(`  Trên máy này:        http://localhost:${port}`);
    for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) log(`  Trong mạng nội bộ:   http://${a.address}:${port}`);
    }
    log('\n  Gửi địa chỉ mạng nội bộ cho bạn bè cùng Wi-Fi/LAN. Nhấn Ctrl+C để dừng.\n');
  });
  return server;
}
