// Βάζει τα αρχεία του public/ μέσα στο πρόγραμμα του Worker (src/files.js). Τρέχει μόνο του πριν από κάθε deploy, dev και δοκιμή.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};
const BINARY = new Set(['.png', '.woff2']);
const root = fileURLToPath(new URL('../public/', import.meta.url)), out = fileURLToPath(new URL('../src/files.js', import.meta.url));

export function pack() {
  const files = {};
  for (const d of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!d.isFile()) continue;
    const full = `${d.parentPath}${d.parentPath.endsWith(sep) ? '' : sep}${d.name}`, path = '/' + relative(root, full).split(sep).join('/'), ext = extname(d.name), type = TYPES[ext];
    if (!type) throw new Error(`Άγνωστο είδος αρχείου: ${path}`);
    const data = readFileSync(full);
    files[path === '/index.html' ? '/' : path] = { type, tag: createHash('sha256').update(data).digest('hex').slice(0, 20), ...(BINARY.has(ext) ? { base64: data.toString('base64') } : { text: data.toString('utf8') }) };
  }
  const code = `// Φτιάχνεται από το scripts/pack.mjs. Μην το αλλάζεις με το χέρι.\n/** @type {Record<string, { type: string, tag: string, text?: string, base64?: string }>} */\nexport const files = ${JSON.stringify(Object.fromEntries(Object.entries(files).sort()), null, 1)};\n`;
  let old = '';
  try { old = readFileSync(out, 'utf8'); } catch { /* πρώτη φορά */ }
  if (old !== code) writeFileSync(out, code); // ίδιο περιεχόμενο: δεν το αγγίζει, για να μην ξαναχτίζει το dev άσκοπα
}
if (process.argv[1] === fileURLToPath(import.meta.url)) pack();
