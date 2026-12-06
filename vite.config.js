import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  // build → dist/index.html with every script inlined (one self-contained file)
  plugins: [viteSingleFile()],
  build: { chunkSizeWarningLimit: 4000 },
  server: {
    host: true,
    // in dev, multiplayer goes to `npm run server` (port 3000)
    proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
});
