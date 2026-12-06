// Development server: relays WebSockets on :3000 (vite proxies /ws to it) and serves the last build if present.
import fs from 'node:fs';
import { startServer } from './core.js';

const file = new URL('../dist/index.html', import.meta.url);
const html = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '<p>Chạy <code>npm run build</code> trước, hoặc mở trang qua <code>npm run dev</code>.</p>';
startServer({ html });
