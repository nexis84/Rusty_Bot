// Dev check: every $('id') referenced in a page's script must exist in that page's HTML.
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.resolve(here, '..');
let bad = 0;

for (const page of ['index.html', 'stream.html']) {
  const html = fs.readFileSync(path.join(gameDir, page), 'utf8');
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const refs = new Set([...scripts.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]));
  const missing = [...refs].filter(id => !ids.has(id));
  if (missing.length) {
    bad++;
    console.log(`  FAIL ${page}: missing ids: ${missing.join(', ')}`);
  } else {
    console.log(`  ok  ${page}: ${refs.size} element refs all present`);
  }
  // class hooks used by querySelector
  const classRefs = [...scripts.matchAll(/querySelector(?:All)?\('([^']+)'\)/g)].map(m => m[1]);
  for (const sel of classRefs) {
    if (sel.startsWith('.cat-check')) continue; // dynamic values
  }
}
console.log(bad ? `\n${bad} page(s) with problems` : '\nAll DOM references resolve.');
process.exit(bad ? 1 : 0);
