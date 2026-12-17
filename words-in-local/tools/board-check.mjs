// Dev sanity check for the Words in Local board generator.
// Usage: node tools/board-check.mjs [levels] [seedsPerLevel]
// Run from the words-in-local folder (or set paths below).

import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.resolve(here, '..');
const require = createRequire(import.meta.url);

const wordsSrc = fs.readFileSync(path.join(gameDir, 'words.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(gameDir, 'app.js'), 'utf8');
new Function(wordsSrc + '\n' + appSrc)(); // attaches WILWords/WILGame to globalThis

const G = globalThis;
const LEVELS = Number(process.argv[2] || 12);
const SEEDS = Number(process.argv[3] || 40);

const game = G.WILGame.create({ mode: 'stream', pools: null });
const dict = game.dict;
console.log(`Dictionary: ${dict.words.length} words`);
for (const key of dict.poolKeys) {
  console.log(`  ${key}: ${dict.perPool[key].length}`);
}
const lenDist = {};
dict.words.forEach(w => { lenDist[w.len] = (lenDist[w.len] || 0) + 1; });
console.log(`  length spread: ${JSON.stringify(lenDist)}`);

console.log(`\nSimulating levels 1-${LEVELS} x ${SEEDS} seeds...\n`);
let failures = 0;
const report = [];
for (let level = 1; level <= LEVELS; level++) {
  let wordsSum = 0, ptsSum = 0, minRatio = Infinity, maxWords = 0, minWords = Infinity;
  let goalSum = 0, nulls = 0, cloakSum = 0;
  for (let s = 0; s < SEEDS; s++) {
    const seed = G.WILGame.hashSeed(1234567 + s * 7919, level);
    const gen = game.genBoard(level, seed);
    if (!gen) { nulls++; failures++; continue; }
    const goal = Math.round(gen.basePoints * G.WILGame.goalShare(level) * game.config.goalScale);
    wordsSum += gen.findable.length;
    ptsSum += gen.basePoints;
    goalSum += goal;
    cloakSum += gen.findable.length - gen.base.length;
    const ratio = gen.basePoints / goal;
    if (ratio < minRatio) minRatio = ratio;
    maxWords = Math.max(maxWords, gen.findable.length);
    minWords = Math.min(minWords, gen.findable.length);
  }
  const n = SEEDS - nulls;
  report.push({
    level,
    avgWords: n ? (wordsSum / n).toFixed(1) : '-',
    avgCloak: n ? (cloakSum / n).toFixed(1) : '-',
    avgPts: n ? Math.round(ptsSum / n) : '-',
    goal: n ? Math.round(goalSum / n) : '-',
    minRatio: minRatio === Infinity ? '-' : minRatio.toFixed(2),
    wordsRange: n ? `${minWords}-${maxWords}` : '-',
    nulls
  });
}
console.log('lvl | avgWords | avgCloakBonus | avgBasePts | goal | minRatio | words | fail');
report.forEach(r => {
  console.log(`${String(r.level).padStart(3)} | ${String(r.avgWords).padStart(8)} | ${String(r.avgCloak).padStart(13)} | ${String(r.avgPts).padStart(10)} | ${String(r.goal).padStart(4)} | ${String(r.minRatio).padStart(8)} | ${String(r.wordsRange).padStart(7)} | ${r.nulls}`);
});

console.log(`\nBoard generation failures: ${failures} of ${LEVELS * SEEDS}`);

// Spot-check: sample boards for eyeballing at three levels.
[1, 5, 9].forEach(level => {
  const seed = G.WILGame.hashSeed(42, level);
  const gen = game.genBoard(level, seed);
  if (!gen) { console.log(`\nLevel ${level}: generation failed`); return; }
  const goal = Math.round(gen.basePoints * G.WILGame.goalShare(level) * game.config.goalScale);
  const board = gen.board.map(t => t.broken ? `[${t.ch}]` : (t.cloaked ? `(${t.ch})` : t.ch)).join(' ');
  const words = gen.findable.slice().sort((a, b) => a.entry.len - b.entry.len)
    .map(f => `${f.entry.w}${f.needsCloak ? '*' : ''}`).join(' ');
  console.log(`\nLevel ${level} sample — goal ${goal}, base pts ${gen.basePoints}`);
  console.log(`  board: ${board}   ([broken] (cloaked), * = needs sweep)`);
  console.log(`  words (${gen.findable.length}): ${words}`);
});
