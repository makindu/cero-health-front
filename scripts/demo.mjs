#!/usr/bin/env node
/**
 * Version DÉMO de CERO HEALTH : 100 % hors ligne, données fictives conservées sur l'appareil, aucune API.
 *
 *   pnpm dev:demo       développement (http://localhost:5174)
 *   pnpm build:demo     construit dist-demo/ (à héberger sur un sous-domaine séparé, jamais sur la production)
 *   pnpm preview:demo   sert dist-demo/ pour l'essayer (http://localhost:4175)
 *
 * Les variables sont posées pour ce seul processus : rien ne reste dans votre session, et ni dist/ ni .env.local ne sont touchés.
 * Elles passent avant .env.local, qui ne peut donc pas brancher la démo sur une API.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = 'dist-demo';
const DEMO_ENV = {
  VITE_LOCAL_MODE: 'true',
  VITE_PREVIEW_MODE: 'false',
  VITE_HEALTH_API_URL: '',
  VITE_ID_CORE_API_URL: '',
  VITE_ID_CORE_CLIENT_ID: '',
  VITE_UZISHA_API_URL: '',
};

function run(args) {
  const res = spawnSync('pnpm', ['exec', ...args], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...DEMO_ENV },
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const command = process.argv[2];

if (command === 'dev') {
  run(['vite', '--port', '5174']);
} else if (command === 'build') {
  run(['tsc', '--noEmit']);
  run(['vite', 'build', '--outDir', OUT_DIR, '--emptyOutDir']);
  // .htaccess propre à la démo (sous-domaine séparé) : celui de la production n'est ni lu ni modifié.
  copyFileSync(join('scripts', 'demo.htaccess'), join(OUT_DIR, '.htaccess'));
  const required = ['index.html', 'sw.js', 'manifest.webmanifest', '.htaccess'];
  const missing = required.filter((f) => !existsSync(join(OUT_DIR, f)));
  if (missing.length > 0) {
    console.error(`\n✗ Fichiers manquants dans ${OUT_DIR}/ : ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`\n✓ Démo prête dans ${OUT_DIR}/ (${required.join(', ')} présents).`);
  console.log('  À héberger sur un sous-domaine séparé, en HTTPS. Jamais sur le site de production.');
} else if (command === 'preview') {
  if (!existsSync(join(OUT_DIR, 'index.html'))) {
    console.error(`✗ ${OUT_DIR}/ n'existe pas : lancez d'abord « pnpm build:demo ».`);
    process.exit(1);
  }
  run(['vite', 'preview', '--outDir', OUT_DIR, '--port', '4175']);
} else {
  console.error('Usage : node scripts/demo.mjs <dev|build|preview>');
  process.exit(1);
}
