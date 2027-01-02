import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Inscrit un identifiant de build dans le service worker : sans lui, le navigateur ne verrait jamais de nouvelle version à proposer. */
function swBuildId(): Plugin {
  let out = 'dist';
  return {
    name: 'sw-build-id',
    apply: 'build',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const file = join(out, 'sw.js');
      if (!existsSync(file)) return;
      const id = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      writeFileSync(file, readFileSync(file, 'utf8').replace(/__BUILD_ID__/g, id));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), swBuildId()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // jsdom était recréé pour chacun des fichiers (≈60 % du temps) : on le garde, mais en isolation « vm » bien plus rapide.
    pool: 'vmThreads',
    // Sur une machine chargée, l'initialisation d'un fichier dépassait 10 s et le fichier était ignoré : on laisse plus de temps.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
