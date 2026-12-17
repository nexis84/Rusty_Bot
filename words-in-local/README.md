# Words in Local

An EVE Online word game for RustyBot, in the style of Words on Stream. Rustybot
"decrypts" a scrambled letter transmission and EVE words — ship names, slang,
modules, systems — hide inside it. Players spell them to score; longer words pay
more; a level goal must be hit before the timer dies or the run ends.

**Status: unlisted preview.** Not linked from the main site, `noindex` on both
pages. The SEO block, Games-section card and sitemap entry get added on public
launch.

## The two modes

| Mode | Page | Guesses come from |
|---|---|---|
| Solo | `index.html` | typed input box |
| Streamer | `stream.html` (OBS browser source, 1920×1080) | the streamer's Twitch and/or Kick chat |

Both run the same engine (`app.js`). Chat is read **read-only**:

- **Twitch** — anonymous IRC (`wss://irc-ws.chat.twitch.tv`, `justinfan` login).
  No auth needed to read.
- **Kick** — Pusher realtime feed. Credentials are resolved through the
  RustyBot API relay (`GET /api/kick/realtime/:chatroomId`) because Kick rotates
  them and kick.com does not send CORS headers.

**No streamer OAuth.** The setup screen just takes channel names and creates a
short-lived "streamer link" (session key). Chat announcements are posted as the
shared **The_Rusty_Bot** account via the Oracle API's shared bot token stores —
the bot must be a moderator in the streamer's Twitch channel (it already is for
RustyBot users). Without a link the overlay still runs, just overlay-only.

## Game rules (v1)

- Board: 9 letters, generated per level from a seed (`hashSeed(runSeed, level)`).
- Difficulty ramps slowly: early levels anchor on short **iconic** words
  (the `common` list in `words.js`), get **+60s/+40s/+20s bonus time**
  (levels 1-2/3-4/5-6) and a low goal share; later levels allow longer
  anchors, obscure words and more broken letters. The anchor category
  rotates per level so ships, slang, mods and systems all appear regularly.
- Dictionary: `words.js` — 724 curated EVE words in 4 pools (slang 205,
  hulls 342 from the SDE ship list, modules 76, systems & regions 101 —
  famous systems, trade hubs and every region from the SDE). Only real EVE
  terms count; there is no general dictionary.
- Points: ≤4 letters ×10 · 5-6 ×12 · 7 ×15 · 8+ ×25 per letter.
- Goal: 42-66% of the board's findable points (self-balancing; every level is
  winnable; the first three levels sit at 42%). Board quality floor:
  ≥4-5 words, ≥240 points.
- Timer: 90s default (45-240 configurable). Timer death ends the run with a
  **Pod destroyed** screen.
- **Break between levels**: after a level clears, a countdown break (10s solo,
  5-60s configurable in streamer setup) shows a level summary — skippable.
- ECM jam: 12s lockout after a find (streamer) / 3s (solo), configurable.
- Twists: level 3+ one **broken** letter (unusable, red), level 9+ two.
- **Hints**: solo has a 💡 Hint button (30s cooldown); streamer mode viewers
  type `!hint` in chat (global cooldown, 10-120s configurable, default 45s).
  A hint reveals the first letter of a random un-found word in its slot.
- **Leaderboards**: streamer mode shows "Top finders this run" plus an
  **all-time points leaderboard** persisted per channel on the Oracle API
  (accumulated across runs). Solo keeps a local top-5 runs list.
- Guess parsing: full message first, then up to 4 tokens ("the ishtar!!" hits
  ISHTAR). `!commands` ignored (except `!hint`). 250ms per-user spam guard.
- Announcements (linked overlay): find, level clear and pod destroyed posted
  as The_Rusty_Bot on Twitch (`helix/chat/messages`, announcements endpoint as
  fallback) and Kick (`public/v1/chat`) — min 3s apart, 60 per 10 minutes.

## Files

```
index.html          mode select, solo game, streamer setup (noindex)
stream.html         OBS browser source — the chat-driven game (noindex)
app.js              shared engine (boards, scoring, jam, levels, leaderboard)
chat.js             Twitch IRC + Kick Pusher clients, normalised message feed
words.js            the dictionary (4 pools)
style.css           house theme, shared
tools/              dev-only checks (not linked anywhere)
  board-check.mjs   generator statistics: node tools/board-check.mjs [levels] [seeds]
  engine-check.mjs  scripted engine simulation (24 assertions)
  script-check.mjs  syntax check of all JS + inline page scripts
  dom-check.mjs     verifies every $('id') reference exists in the page
  api-smoke.mjs     mounts routes/words.js standalone and exercises the API
```

## Backend — the Oracle `rustybot-api` service (`oracal/rustybot-api`)

`api.rustybot.co.uk` is the Oracle VM (Caddy → `127.0.0.1:3000`). The game's
backend lives there in `routes/words.js` (mounted in `server.js`), using the
shared Twitch/Kick bot token utils (`utils/twitch-token.js`,
`utils/kick-token.js`) and the same CORS allowlist as the other routes.

- `POST /api/words/session` — binds channel names + settings to a session key
  (the key authorises announcements only for those channels)
- `GET /api/words/session/:key` — public session info for the OBS overlay
- `GET /api/kick/channel/:slug` — Kick chatroom lookup relay (1h cache)
- `GET /api/kick/realtime/:chatroomId` — Kick Pusher credential relay (10min
  cache)
- `POST /api/words/announce/:key` — posts one announcement as The_Rusty_Bot
  (Twitch: `helix/chat/messages` → `helix/chat/announcements` fallback; Kick:
  `public/v1/chat`)

Sessions persist in `data/words-sessions.json` (24h TTL, swept every 10min).
No tokens are stored per streamer — the shared bot tokens come from the same
locked files O2 and rustysource use.

## Deploy prerequisites

1. `oracal/rustybot-api/deploy_to_oracle.ps1` — ships the new route; no new env
   vars needed (the shared token files and `TWITCH_CLIENT_ID`/`TWITCH_BOT_ID`
   already exist on the VM).
2. Push `Rusty_Bot-main` to GitHub as usual — Render serves the static site
   including `words-in-local/`.
3. Nothing to register on Twitch/Kick dev portals — no OAuth is involved.

Twitch announcement caveat: The_Rusty_Bot must be a moderator in the channel
(and Kick allows the bot to chat unless the channel is follower/sub-only).
Failures are logged server-side and silent for the stream — the overlay shows
all announcements regardless.

## Manual-mode smoke test (works before any deploy)

1. Open `/words-in-local/` → Streamer Mode → type a Twitch channel name →
   Create streamer link
2. Copy the OBS URL and open it in a normal browser tab
3. Type an EVE word from the board into that channel's chat on another device —
   the find should appear with a purple TWITCH badge

Kick needs the Oracle API deployed and reachable (the relays).

## Backlog

- On public launch: Games-section card in `index.html`, sitemap entry, full SEO
  block + JSON-LD, remove `noindex`, add gtag
- Optional phase 2: streamer OAuth (auto-detect channels, per-streamer settings
  sync) — the Oracle API already has Twitch/Kick link-flow patterns to copy
  (`routes/twitch.js`, `routes/kick.js`); game callbacks would need new redirect
  paths since `/api/twitch/callback` and `/api/kick/callback` are taken by the
  giveaway client
- Per-level "boss" boards, EVE2Twitch IGN resolution for finders
