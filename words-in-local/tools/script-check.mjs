// Dev check: syntax-validate every JS file + inline page scripts.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import vm from 'vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.resolve(here, '..');
const require = createRequire(import.meta.url);

let bad = 0;
for (const file of ['words.js', 'app.js', 'chat.js']) {
  try {
    new vm.Script(fs.readFileSync(path.join(gameDir, file), 'utf8'), { filename: file });
    console.log(`  ok  ${file}`);
  } catch (e) {
    bad++;
    console.log(`  FAIL ${file}: ${e.message}`);
  }
}

// Inline <script> blocks (no src=) in the pages
for (const page of ['index.html', 'stream.html']) {
  const html = fs.readFileSync(path.join(gameDir, page), 'utf8');
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  blocks.forEach((m, i) => {
    try {
      new vm.Script(m[1], { filename: `${page}#inline-${i}` });
      console.log(`  ok  ${page} inline #${i}`);
    } catch (e) {
      bad++;
      console.log(`  FAIL ${page} inline #${i}: ${e.message}`);
    }
  });
}

console.log(bad ? `\n${bad} problem(s)` : '\nAll scripts parse cleanly.');
process.exit(bad ? 1 : 0);
