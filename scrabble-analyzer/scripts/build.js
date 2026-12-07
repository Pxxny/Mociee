// "Build": the app is plain ES modules, so production build = copy runtime files into dist/ (no bundler needed).
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true }); fs.mkdirSync(dist, { recursive: true });
for (const f of ['index.html', 'styles.css', 'src', 'data', 'samples']) fs.cpSync(path.join(root, f), path.join(dist, f), { recursive: true });
let n = 0, bytes = 0; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; bytes += fs.statSync(p).size; } } })(dist);
console.log(`dist/ ready: ${n} files, ${(bytes / 1e6).toFixed(1)} MB. Serve with: npm run preview`);
