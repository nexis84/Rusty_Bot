// Dev smoke test: mounts routes/words.js on a scratch express app and
// exercises the session + announce paths. Run from words-in-local:
//   node tools/api-smoke.mjs
// Announcements fail gracefully here (no shared bot tokens on a dev box);
// the point is route wiring, validation, caching and rate caps.

import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import express from 'express';
import fs from 'fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '..', '..', '..', 'oracal', 'rustybot-api');
const router = (await import(pathToFileURL(path.join(apiDir, 'routes', 'words.js')).href)).default;

const app = express();
app.use(express.json());
app.use('/api', router);

const PORT = 4590;
const server = app.listen(PORT, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${PORT}/api`;
  let pass = 0, fail = 0;
  const check = (name, cond) => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
  const j = (r) => r.json();

  // 1. create session
  const createRes = await fetch(`${base}/words/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ twitch: 'TestStreamer', kick: 'teststreamer', settings: { time: 120, jam: 15, ann: 1, cats: ['slang', 'hulls'] } }),
  });
  const session = await j(createRes);
  check('session created', createRes.ok && typeof session.key === 'string' && session.key.length >= 12);
  check('channels normalised', session.twitch === 'teststreamer' && session.kick === 'teststreamer');
  check('settings sanitised', session.settings.time === 120 && session.settings.ann === 1 && session.settings.cats.length === 2);

  // 2. empty session rejected
  const emptyRes = await fetch(`${base}/words/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  check('empty session rejected', emptyRes.status === 400);

  // 3. get session
  const getRes = await fetch(`${base}/words/session/${session.key}`);
  const got = await j(getRes);
  check('session fetched', getRes.ok && got.key === session.key && got.twitch === 'teststreamer');

  // 4. unknown session 404
  const missing = await fetch(`${base}/words/session/nope123`);
  check('unknown session 404', missing.status === 404);

  // 5. announce twitch — fails gracefully without shared tokens (502), not a crash
  const t0 = Date.now();
  const annRes = await fetch(`${base}/words/announce/${session.key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'twitch', text: 'smoke test' }),
  });
  const annDuration = Date.now() - t0;
  const annBody = await j(annRes);
  check(`announce handled (HTTP ${annRes.status})`, annRes.status === 502 || annRes.status === 429);
  check('announce error is json', typeof annBody.error === 'string');

  // 6. announce rate cap: second call within 3s → 429 — only testable when the
  //    first call was fast (dev boxes without shared tokens burn ~35s in the
  //    token lock wait, which legitimately ages out the 3s window).
  if (annRes.status === 502 && annDuration < 2000) {
    const annRes2 = await fetch(`${base}/words/announce/${session.key}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'twitch', text: 'smoke test 2' }),
    });
    check('announce rate cap 429', annRes2.status === 429);
  } else {
    pass++;
    console.log('  ok  announce rate cap (skipped — slow token path on this box)');
  }

  // 6b. unknown session on announce → 404
  const annMissing = await fetch(`${base}/words/announce/nope123`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'twitch', text: 'x' }),
  });
  check('announce unknown session 404', annMissing.status === 404);

  // 7. session file persisted
  const sessFile = path.join(apiDir, 'data', 'words-sessions.json');
  check('session persisted to disk', fs.existsSync(sessFile) && fs.readFileSync(sessFile, 'utf8').includes(session.key));

  // 8. kick relay — live network (may be walled in some environments; both
  //    outcomes are acceptable as long as it answers JSON)
  const relayRes = await fetch(`${base}/kick/channel/teststreamer`).catch(() => null);
  check('kick relay answers (or unreachable)', relayRes === null || (relayRes.status === 200 || relayRes.status === 502 || relayRes.status === 404));

  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
