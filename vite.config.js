import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig } from 'vite';
import mta from './api/mta.js';

// In production /api/mta is a Vercel function; in dev and preview the same handler is mounted here.
const mtaRelay = {
  name: 'mta-relay',
  configureServer(server) { server.middlewares.use('/api/mta', mta); },
  configurePreviewServer(server) { server.middlewares.use('/api/mta', mta); },
};

// Fills in public/sw.js's list of files to keep on the phone, and the build's name: a hash of those
// files, so a build with nothing new is not downloaded again.
let outDir;
const offlineFiles = {
  name: 'offline-files',
  apply: 'build',
  configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
  closeBundle() {
    const sw = join(outDir, 'sw.js');
    if (!existsSync(sw)) return;
    const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.')).map((f) => relative(outDir, join(f.parentPath, f.name)))
      .filter((f) => f === 'index.html' || /^(assets|data|proto)\//.test(f)).sort();
    const hash = createHash('sha256');
    for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
    const src = readFileSync(sw, 'utf8');
    const line = "const BUILD = '', FILES = [];";
    if (!src.includes(line)) throw new Error('public/sw.js: the BUILD line has changed');
    // the page itself is kept under its address, './'
    const list = files.map((f) => (f === 'index.html' ? './' : f));
    writeFileSync(sw, src.replace(line, `const BUILD = '${hash.digest('hex').slice(0, 12)}', FILES = ${JSON.stringify(list)};`));
  },
};

export default defineConfig({
  base: './',
  plugins: [mtaRelay, offlineFiles],
  server: { port: 5191, strictPort: true },
});
