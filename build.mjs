import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { angularResources } from './scripts/angular-resources.mjs';
await mkdir('dist', { recursive: true });
const apiBase = (process.env.KORA_API_BASE ?? '/api').replace(/\/$/, '');
if (apiBase !== '/api') {
  const url = new URL(apiBase);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/api'
  )
    throw new Error('KORA_API_BASE doit être https://votre-domaine-api/api');
}
await build({
  entryPoints: ['web/main.ts'],
  bundle: true,
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  drop: ['console', 'debugger'],
  outfile: 'dist/main.js',
  target: 'es2022',
  tsconfig: 'tsconfig.json',
  plugins: [angularResources],
  define: {
    __KORA_LOCAL__: JSON.stringify(process.env.KORA_LOCAL_API === '1'),
    __KORA_API_BASE__: JSON.stringify(apiBase),
  },
});
for (const file of [
  'index.html',
  'styles.css',
  'live.css',
  'team.css',
  'favicon.svg',
  'logo-koradesk.png',
  'manifest.webmanifest',
  'sw.js',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'mentions-legales.html',
  'confidentialite.html',
  'conditions.html',
  'cookies.html',
  'koradesk-presentation-entreprises.mp4',
  'flyer-dirigeants.html',
  'flyer-dirigeants-recto-verso.html',
  'qr-demo.png',
  'qr-demo.svg',
  'crop_dashboard.png',
  'crop_drawer.png',
  'crop_journal.png',
  'crop_messagerie.png',
  'crop_board.png',
  'crop_projets.png',
]) {
  try {
    await copyFile('web/' + file, 'dist/' + file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}
for (const optFile of [
  'flyer-koradesk-dirigeants.png',
  'flyer-koradesk-dirigeants.pdf',
]) {
  try {
    await copyFile('web/' + optFile, 'dist/' + optFile);
  } catch {}
}

// Auto content-hash cache-busting on every build (eliminates stale browser / Cloudflare / PWA cache)
const [mainJsBuf, stylesCssBuf, liveCssBuf] = await Promise.all([
  readFile('dist/main.js'),
  readFile('dist/styles.css').catch(() => Buffer.alloc(0)),
  readFile('dist/live.css').catch(() => Buffer.alloc(0)),
]);
const buildHash = createHash('sha256')
  .update(mainJsBuf)
  .update(stylesCssBuf)
  .update(liveCssBuf)
  .digest('hex')
  .slice(0, 10);

const html = await readFile('dist/index.html', 'utf8');
await writeFile(
  'dist/index.html',
  html.replace(/\?v=[a-zA-Z0-9_-]+/g, `?v=${buildHash}`),
  'utf8',
);
const sw = await readFile('dist/sw.js', 'utf8');
await writeFile(
  'dist/sw.js',
  sw.replace(/koradesk-v[a-zA-Z0-9_-]+/g, `koradesk-v${buildHash}`),
  'utf8',
);
