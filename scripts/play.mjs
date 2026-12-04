// One command to get the latest version and play it:  npm run play
// 1. Downloads the latest changes from GitHub (if this folder is a git clone).
// 2. Installs or updates libraries, only if they changed.
// 3. Starts the game and opens it in your browser.
// Plain JavaScript (no TypeScript) so it works even before `npm install`.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { applyUpdate, checkForUpdate } from './update.mjs';

const run = (cmd) => spawnSync(cmd, { stdio: 'inherit', shell: true }).status === 0;

console.log('\n[1/3] Getting the latest version...');
const info = checkForUpdate();
if (info.state === 'nogit') console.log('  Not a git folder; skipping.');
else if (info.state === 'offline') console.log('  Could not reach GitHub (offline?). Starting the version you already have.');
else if (info.state === 'current') console.log('  Already up to date.');
else if (info.state === 'dirty') {
  console.log('  You have local edits, so I will not download updates (to avoid overwriting them).');
  console.log('  To discard your edits and update, run:  git checkout -- .   then  npm run play');
} else if (applyUpdate()) console.log(`  Updated to the newest version (${info.behind} change${info.behind === 1 ? '' : 's'}).`);
else console.log('  Could not update. Starting the version you already have.');
try {
  console.log(`  Game version: v${JSON.parse(readFileSync('package.json', 'utf8')).version}`);
} catch {
  // No package.json: nothing to show.
}

console.log('\n[2/3] Checking libraries...');
const lock = existsSync('package-lock.json') ? readFileSync('package-lock.json') : Buffer.from('');
const hash = createHash('sha256').update(lock).digest('hex');
const stamp = 'node_modules/.play-lock-hash';
const current = existsSync(stamp) ? readFileSync(stamp, 'utf8') : '';
if (!existsSync('node_modules') || current !== hash) {
  console.log('  Installing (this can take a minute the first time)...');
  if (!run('npm install')) {
    console.log('  npm install failed. Check your internet connection and try again.');
    process.exit(1);
  }
  writeFileSync(stamp, hash);
} else {
  console.log('  Up to date.');
}

console.log('\n[3/3] Starting the game. It opens in your browser. Press Ctrl+C here to stop it.\n');

// Start the game server, wait until it prints its address, then open a browser tab there.
// (Reading the address matters: if the usual port is busy, the server picks another one.)
function openInBrowser(url) {
  const cmd =
    process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  const r = spawnSync(cmd, { shell: true, stdio: 'ignore' });
  if (r.status !== 0) console.log(`\n  Could not open the browser by itself. Open this address yourself: ${url}\n`);
  else console.log(`\n  Opened ${url} in your browser. If you closed the tab, open that address again.\n`);
}

const server = spawn('npx vite', { shell: true, stdio: ['inherit', 'pipe', 'inherit'] });
let opened = false;
server.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (opened) return;
  const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, '');
  const m = /Local:\s+(http:\/\/\S+)/.exec(text);
  if (m) {
    opened = true;
    openInBrowser(m[1]);
  }
});
server.on('exit', (code) => process.exit(code ?? 0));
