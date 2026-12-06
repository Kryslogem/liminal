// Bundled entry: the whole game (dist/index.html, built by vite) is embedded into the server file,
// so `node liminal-server.cjs` — or double-clicking Liminal-Server.exe — is all you need to host.
import { exec } from 'node:child_process';
import readline from 'node:readline';
import html from '../dist/index.html';
import { startServer } from './core.js';

// true when running as the standalone Windows .exe (Node single executable application)
const isExe = (() => { try { return require('node:sea').isSea(); } catch { return false; } })();

function waitForEnter(msg) {
  if (!isExe) { process.exit(1); return; }
  console.log(msg);
  readline.createInterface({ input: process.stdin }).once('line', () => process.exit(1));
}

const port = Number(process.env.PORT) || 3000;
const server = startServer({ html, port });

server.on('listening', () => {
  if (isExe && !process.env.LIMINAL_NO_BROWSER) {
    console.log('  Đang mở trò chơi trong trình duyệt… (đóng cửa sổ này = tắt phòng chơi)\n');
    exec(`start "" http://localhost:${port}`);
  }
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.log(`\n  ✗ Cổng ${port} đang bị dùng — có thể máy chủ Liminal đã chạy sẵn ở cửa sổ khác.`);
  else console.log('\n  ✗ Lỗi máy chủ:', err.message);
  waitForEnter('  Nhấn Enter để thoát.');
});
