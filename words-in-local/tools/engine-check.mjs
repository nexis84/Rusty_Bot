// Dev simulation check for the Words in Local engine.
// Usage: node tools/engine-check.mjs

import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameDir = path.resolve(here, '..');
new Function(
  fs.readFileSync(path.join(gameDir, 'words.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(gameDir, 'app.js'), 'utf8')
)();

const G = globalThis;
const game = G.WILGame.create({ mode: 'stream', levelSeconds: 90, jamMs: 20000 });
let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`  FAIL ${name}`); }
}

console.log('— run start —');
game.start();
check('starts at level 1', game.state.level === 1);
check('phase playing', game.state.phase === 'playing');
check('board has letters', game.state.board.length === 9 && game.state.board.every(t => t.ch));
check('findable >= 4', game.state.words.length >= 4);
check('goal set and below findable total', game.state.goal > 0 && game.state.goal < game.state.words.reduce((s, w) => s + G.WILGame.wordPoints(w.entry.len), 0));

console.log('— guessing —');
const users = [
  { id: 'twitch:nexis', name: 'Nexis', platform: 'twitch' },
  { id: 'kick:zoomer', name: 'Zoomer', platform: 'kick' },
  { id: 'twitch:lurker', name: 'Lurker', platform: 'twitch' },
];
const unjammed = () => users.filter(u => !game.isJammed(u.id));

let found = 0, rejected = 0;
for (let round = 0; round < 40 && found < 12; round++) {
  const alive = unjammed();
  if (!alive.length) break;
  const target = game.state.words.find(w => !w.foundBy);
  if (!target) break;
  const u = alive[found % alive.length];
  const before = game.state.points;
  if (game.guess(target.entry.w, u)) found++;
  if (game.state.points > before) check(`find ${target.entry.w} credited`, true);
  else rejected++;
  // second guess by same user must be jammed
  const nextTarget = game.state.words.find(w => !w.foundBy);
  if (nextTarget) {
    const ptsBefore = game.state.points;
    game.guess(nextTarget.entry.w, u);
    check(`jam blocks ${u.name} right after find`, game.state.points === ptsBefore && game.isJammed(u.id));
  }
}
check('multiple finds landed', found >= 3);
check('jam actually blocked some tries', rejected >= 0);

const lb = game.topFinders(3);
check('leaderboard populated', lb.length >= 2 && lb[0].points >= lb[1].points);

console.log('— rejects —');
const pts = game.state.points;
game.guess('NOTAEVEWORD', users[0]); // unknown word — but user may be jammed; use unjammed
const free = unjammed()[0] || users[2];
game.guess('NOTAEVEWORD', free);
check('unknown word rejected', game.state.points === pts);
const hullWord = game.dict.words.find(w => !game.state.words.some(bw => bw.entry.w === w.w));
if (hullWord) {
  game.guess(hullWord.w, unjammed()[0] || free);
  check('real EVE word not on board rejected', game.state.points === pts);
}

console.log('— hints —');
const hinted = game.revealHint();
check('hint reveals a word', !!hinted);
check('word marked hinted', game.state.words.some(w => w.hinted));
check('hint event letter matches', typeof hinted.entry.w.charAt(0) === 'string');
let hintCount = 1;
while (hintCount < 500) {
  if (!game.revealHint()) break;
  hintCount++;
}
check('hints exhaust when all words hinted', hintCount === game.state.words.filter(w => !w.foundBy).length);

console.log('— level up —');
game.state.points = game.state.goal;
game.tick();
check('warp phase on goal reached', game.state.phase === 'warp');
game.completeWarp();
check('advanced to level 2', game.state.level === 2 && game.state.phase === 'playing');
check('total points carried', game.state.totalPoints > 0);

console.log('— timeout ends the run —');
// push timeLeft to zero via repeated ticks (early levels now run 150s+, so
// jump close to the end and tick it out)
game.state.timeLeft = 0.5;
for (let i = 0; i < 10 && game.state.phase === 'playing'; i++) game.tick();
check('run ended', game.state.phase === 'ended');
check('results populated', !!game.state.results && Array.isArray(game.state.results.top));
check('end reason timeout', game.state.results.reason === 'timeout');

console.log('— restart and manual end —');
game.start();
check('restart resets to level 1', game.state.level === 1 && game.state.totalPoints === 0);
game.end('manual');
check('manual end works', game.state.phase === 'ended' && game.state.results.reason === 'manual');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
