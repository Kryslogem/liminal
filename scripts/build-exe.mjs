// Builds dist/Liminal-Server.exe: the Node runtime + the bundled server (with the game embedded)
// as one double-clickable Windows program, using Node's "single executable application" feature.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const main = path.join(dist, 'liminal-server.cjs');
if (!fs.existsSync(main)) { console.error('Chạy `npm run build` trước.'); process.exit(1); }

const exe = path.join(dist, process.platform === 'win32' ? 'Liminal-Server.exe' : 'liminal-server');
const blob = path.join(dist, 'sea-prep.blob');
const config = path.join(dist, 'sea-config.json');

fs.writeFileSync(config, JSON.stringify({ main, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false }, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

fs.copyFileSync(process.execPath, exe);
const postject = path.resolve('node_modules', 'postject', 'dist', 'cli.js');
execFileSync(process.execPath, [postject, exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', '--overwrite'], { stdio: 'inherit' });

fs.rmSync(blob); fs.rmSync(config);
console.log(`\n✓ ${path.relative(process.cwd(), exe)} (${(fs.statSync(exe).size / 1048576).toFixed(0)} MB)`);
