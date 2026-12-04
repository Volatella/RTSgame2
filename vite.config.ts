import { defineConfig, type Plugin } from 'vite';
import { applyUpdate, checkForUpdate } from './scripts/update.mjs';

// While the game runs, the page asks /__update every few minutes whether a
// newer version is on GitHub; POST /__update installs it. Vite then reloads
// the page with the new code by itself.
function updater(): Plugin {
  return {
    name: 'game-updater',
    configureServer(server) {
      server.middlewares.use('/__update', (req, res) => {
        const info = req.method === 'POST' ? { ...checkForUpdate(), applied: false } : checkForUpdate();
        if (req.method === 'POST' && info.state === 'behind' && !info.lockChanged) (info as { applied: boolean }).applied = applyUpdate();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(info));
      });
    },
  };
}

export default defineConfig({
  plugins: [updater()],
  server: { open: false },
  build: { target: 'es2022' },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60000,
  },
} as any);
