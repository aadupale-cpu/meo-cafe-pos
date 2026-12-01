import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

function collectPublicArt() {
  const artDir = resolve(__dirname, 'public/art');
  try {
    return readdirSync(artDir)
      .filter((f) => /\.(jpg|jpeg|png|webp|svg)$/i.test(f))
      .map((f) => `/art/${f}`);
  } catch {
    return [];
  }
}

/**
 * Emits dist/precache-manifest.json at build time so public/sw.js
 * precaches every hashed bundle + watercolor illustration for offline PWA use.
 */
function offlinePrecachePlugin() {
  return {
    name: 'meo-offline-precache',
    writeBundle(options, bundle) {
      const outDir = options.dir || resolve(__dirname, 'dist');
      const assets = new Set(['/', '/index.html', '/manifest.webmanifest']);
      for (const fileName of Object.keys(bundle)) {
        assets.add(`/${fileName}`);
      }
      for (const art of collectPublicArt()) {
        assets.add(art);
      }
      writeFileSync(
        join(outDir, 'precache-manifest.json'),
        JSON.stringify({ version: `meo-v1-${Date.now()}`, assets: Array.from(assets) }, null, 2),
      );
    },
  };
}

export default defineConfig({
  root: __dirname,
  plugins: [react(), offlinePrecachePlugin()],
  resolve: {
    alias: {
      '@meo/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
  },
});
