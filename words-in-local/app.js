// Words in Local — shared game engine.
//
// Runs identically for solo play (input box) and streamer mode (Twitch/Kick
// chat guesses). UI layers (index.html solo view, stream.html overlay) render
// state and forward guesses into game.guess().
//
// Exposes: WILGame.create({...}), WILSfx, WILRng helpers.
// Node-testable: attach to window when present, globalThis otherwise.

(function (root) {
  'use strict';

  // ---------------------------------------------------------------- rng ---
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashSeed(runSeed, level) {
    var h = (runSeed ^ (level * 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45D9F3B) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45D9F3B) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  // ------------------------------------------------------------ scoring ---
  // 3-4 letters: 10/letter · 5-6: 12/letter · 7: 15/letter · 8+: 25/letter
  function wordPoints(len) {
    if (len <= 4) return len * 10;
    if (len <= 6) return len * 12;
    if (len === 7) return len * 15;
    return len * 25;
  }

  // ------------------------------------------------------- level design ---
  // Difficulty ramps slowly: early levels pick short, iconic words
  // (marked `common` in the dictionary), get extra time and a lower goal
  // share; later levels allow longer anchors, obscure words, more broken
  // letters and tougher goal shares.
  function goalShare(level) {
    if (level <= 3) return 0.42;
    return Math.min(0.66, 0.44 + (level - 3) * 0.011);
  }
  // Extra seconds for the first rounds so chat can warm up.
  function levelTimeBonus(level) {
    if (level <= 2) return 60;
    if (level <= 4) return 40;
    if (level <= 6) return 20;
    return 0;
  }
  function brokenCount(level) {
    if (level >= 9) return 2;
    if (level >= 3) return 1;
    return 0;
  }
  function anchorRange(level) {
    if (level <= 2) return [4, 5];
    if (level <= 4) return [4, 6];
    if (level <= 7) return [5, 7];
    if (level <= 10) return [5, 8];
    return [5, 9];
  }
  function commonChance(level) {
    if (level <= 3) return 1;    // first levels: only iconic EVE words
    if (level <= 6) return 0.6;
    if (level <= 9) return 0.3;
    return 0;
  }

  // ----------------------------------------------------------- creation ---
  function create(opts) {
    opts = opts || {};
    var mode = opts.mode === 'stream' ? 'stream' : 'solo';
    var dict = root.WILWords.buildDictionary(opts.pools || null);
    var listeners = [];

    var cfg = {
      boardSize: Math.max(7, Math.min(12, opts.boardSize || 9)),
      levelSeconds: Math.max(30, Math.min(240, opts.levelSeconds || 90)),
      jamMs: Math.max(0, Math.min(60000, opts.jamMs !== undefined ? opts.jamMs : (mode === 'stream' ? 12000 : 3000))),
      goalScale: opts.goalScale || 1
    };

    var state = {
      phase: 'idle',            // idle | playing | warp | ended
      level: 0,
      runSeed: 0,
      points: 0,                // points this level
      totalPoints: 0,
      goal: 0,
      timeTotal: 0,             // total seconds for the current level
      timeLeft: 0,
      board: [],                // [{ch, broken}]
      words: [],                // [{entry, hinted, foundBy, foundAt}]
      boardCounts: {},          // usable letter multiset (excludes broken)
      findable: [],             // mirrors state.words order
      jams: {},                 // userId -> jam-until timestamp
      lastGuessAt: {},          // userId -> ts (spam guard)
      leaderboard: {},          // userId -> {id,name,platform,points,words,best}
      endedAt: 0,
      results: null
    };

    function emit(evt) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](evt, state); } catch (e) { /* listener error ignored */ }
      }
    }

    function on(fn) { listeners.push(fn); return fn; }

    // ------------------------------------------------------ generation ---
    // Letter frequency across the active dictionary — fill letters drawn
    // from letters EVE words actually use (heavy K/Z/X/Q compared to English).
    var fillWeights = (function () {
      var freq = {}, total = 0;
      dict.words.forEach(function (w) {
        if (w.len < 4 || w.len > 9) return;
        for (var ch in w.counts) {
          freq[ch] = (freq[ch] || 0) + w.counts[ch];
          total += w.counts[ch];
        }
      });
      return { freq: freq, total: total || 1 };
    })();

    function drawFillLetter(rng, counts) {
      // Sample the dictionary letter distribution; skip letters already
      // twice on the board so one letter cannot dominate the fill.
      for (var tries = 0; tries < 30; tries++) {
        var roll = rng() * fillWeights.total;
        var acc = 0, ch;
        for (ch in fillWeights.freq) {
          acc += fillWeights.freq[ch];
          if (roll <= acc) {
            if ((counts[ch] || 0) >= 2) break;
            return ch;
          }
        }
      }
      // Fallback: the least-used letter on the board.
      var keys = Object.keys(fillWeights.freq);
      var best = keys[0], bestCount = Infinity;
      keys.forEach(function (k) {
        var c = counts[k] || 0;
        if (c < bestCount) { bestCount = c; best = k; }
      });
      return best;
    }

    function canSpell(entry, counts) {
      for (var ch in entry.counts) {
        if ((counts[ch] || 0) < entry.counts[ch]) return false;
      }
      return true;
    }

    function computeFindable(board, counts) {
      var out = [];
      for (var i = 0; i < dict.words.length; i++) {
        var w = dict.words[i];
        if (w.len > board.length) continue;
        if (!canSpell(w, counts)) continue;
        out.push({ entry: w });
      }
      return out;
    }

    function pickAnchor(rng, level) {
      var range = anchorRange(level);
      // Rotate the anchor category across levels so ship names, slang, mods
      // and systems all show up regularly instead of slang dominating.
      var cats = dict.poolKeys;
      var preferred = cats[(level - 1) % cats.length];
      var buildPool = function (entries) {
        var pool = [];
        for (var i = 0; i < entries.length; i++) {
          var w = entries[i];
          if (w.len >= range[0] && w.len <= range[1]) pool.push(w);
        }
        return pool;
      };
      var pool = buildPool(dict.perPool[preferred] || []);
      if (!pool.length) pool = buildPool(dict.words);
      if (!pool.length) pool = dict.words.slice();
      // Early levels bias towards the curated "iconic" words.
      var chance = commonChance(level);
      if (chance > 0 && rng() < chance) {
        var commonPool = pool.filter(function (w) { return w.common; });
        if (commonPool.length) pool = commonPool;
      }
      return pool[Math.floor(rng() * pool.length)];
    }

    // Build one board for a level. Returns null on repeated failure.
    function generateBoard(level, seed) {
      var rng = mulberry32(seed);
      var nBreak = brokenCount(level);
      var minWords = 5, minPts = 240;

      for (var attempt = 0; attempt < 80; attempt++) {
        var anchor = pickAnchor(rng, level);
        if (!anchor) return null;

        // Board letters = anchor letters + weighted fill.
        var letters = anchor.w.split('');
        while (letters.length < cfg.boardSize) letters.push(drawFillLetter(rng, countOf(letters)));
        var board = letters.slice(0, cfg.boardSize).map(function (ch) { return { ch: ch, broken: false }; });

        // Broken letters: spare letters the anchor does not need.
        var usable = countOf(board.map(function (t) { return t.ch; }));
        var breakable = Object.keys(usable).filter(function (ch) {
          return usable[ch] - (anchor.counts[ch] || 0) > 0;
        });
        for (var b = 0; b < nBreak && breakable.length; b++) {
          var pick = breakable.splice(Math.floor(rng() * breakable.length), 1)[0];
          for (var bi = 0; bi < board.length; bi++) {
            if (board[bi].ch === pick && !board[bi].broken) { board[bi].broken = true; break; }
          }
        }

        var counts = countOf(board.filter(function (t) { return !t.broken; }).map(function (t) { return t.ch; }));
        var findable = computeFindable(board, counts);
        var basePoints = findable.reduce(function (sum, f) { return sum + wordPoints(f.entry.len); }, 0);

        if (findable.length >= minWords && basePoints >= minPts && canSpell(anchor, counts)) {
          return { board: board, anchor: anchor, findable: findable, basePoints: basePoints };
        }
        // Relax constraints slowly rather than failing outright.
        if (attempt > 40) { minWords = 4; }
        if (attempt > 65) { minPts = Math.ceil(minPts * 0.8); }
      }
      return null;
    }

    function countOf(arr) {
      var c = {};
      for (var i = 0; i < arr.length; i++) c[arr[i]] = (c[arr[i]] || 0) + 1;
      return c;
    }

    // --------------------------------------------------------- run flow ---
    function startLevel(level) {
      var seed = hashSeed(state.runSeed, level);
      var gen = generateBoard(level, seed);
      if (!gen) { gen = generateBoard(level, seed ^ 0x1234abcd); } // last resort re-seed
      state.level = level;
      state.points = 0;
      // Goal is a share of the board's findable points, so every level stays
      // winnable; the share (and the words) get harder as levels climb.
      state.goal = gen ? Math.round(gen.basePoints * goalShare(level) * cfg.goalScale) : 220;
      state.board = gen ? gen.board : [];
      state.boardCounts = countOf(state.board.filter(function (t) { return !t.broken; }).map(function (t) { return t.ch; }));
      state.findable = gen ? gen.findable : [];
      state.words = state.findable.map(function (f) {
        return { entry: f.entry, hinted: false, foundBy: null, foundAt: 0 };
      });
      state.jams = {};
      state.timeTotal = Math.round(cfg.levelSeconds) + levelTimeBonus(level);
      state.timeLeft = state.timeTotal;
      state.phase = 'playing';
      emit({ type: 'level', level: level, board: state.board, count: state.words.length });
    }

    function start() {
      state.runSeed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff;
      state.level = 0;
      state.points = 0;
      state.totalPoints = 0;
      state.leaderboard = {};
      state.results = null;
      startLevel(1);
      emit({ type: 'start' });
      return true;
    }

    function finishRun(reason) {
      state.phase = 'ended';
      state.endedAt = Date.now();
      var top = topFinders(3);
      var best = null;
      state.words.forEach(function (w) {
        if (w.foundBy && (!best || w.entry.len > best.entry.len)) best = w;
      });
      state.results = {
        reason: reason,
        level: state.level,
        totalPoints: state.totalPoints,
        wordsFound: state.words.filter(function (w) { return w.foundBy; }).length,
        top: top,
        bestWord: best ? { word: best.entry.w, by: best.foundBy.name, points: wordPoints(best.entry.len) } : null
      };
      emit({ type: 'end', results: state.results, reason: reason });
    }

    function tick() {
      if (state.phase !== 'playing') return;
      state.timeLeft -= 0.25;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        finishRun('timeout');
        return;
      }
      if (state.points >= state.goal) {
        state.totalPoints += state.points;
        state.phase = 'warp';
        emit({ type: 'levelup', level: state.level, nextGoal: null });
        return;
      }
      emit({ type: 'tick' });
    }

    // ------------------------------------------------------- guessing ---
    function jammed(userId, now) {
      var until = state.jams[userId] || 0;
      return until > now ? until : 0;
    }

    // user = {id, name, platform}
    function guess(raw, user) {
      if (state.phase !== 'playing') return false;
      user = user || { id: 'solo', name: 'You', platform: 'solo' };
      var now = Date.now();

      // Spam guard: ignore bursts from the same user.
      if (state.lastGuessAt[user.id] && now - state.lastGuessAt[user.id] < 250) return false;
      state.lastGuessAt[user.id] = now;

      // A jammed user cannot find anything — one event, stop early.
      var jam = jammed(user.id, now);
      if (jam) {
        emit({ type: 'jam', user: user, until: jam });
        return false;
      }

      var norm = root.WILWords.normalize(raw);
      if (!norm) return false;

      // Try the full message first, then up to 4 tokens ("the ishtar!!").
      var candidates = [norm];
      var tokens = String(raw).split(/\s+/).map(root.WILWords.normalize).filter(function (t) { return t.length >= 3; });
      tokens.forEach(function (t) { if (candidates.indexOf(t) === -1) candidates.push(t); });
      if (candidates.length > 5) candidates = candidates.slice(0, 5);

      for (var i = 0; i < candidates.length; i++) {
        var res = tryWord(candidates[i], user, now);
        if (res) return true;
      }
      return false;
    }

    function tryWord(norm, user, now) {
      var match = null;
      for (var i = 0; i < state.words.length; i++) {
        if (state.words[i].entry.w === norm) { match = state.words[i]; break; }
      }

      if (!match) {
        // Not on this board: real EVE word spelled with wrong letters vs junk.
        emit({ type: 'reject', user: user, guess: norm, reason: dict.has(norm) ? 'board' : 'unknown' });
        return false;
      }

      if (match.foundBy) {
        emit({ type: 'reject', user: user, guess: norm, reason: 'found' });
        return false;
      }

      // Found it.
      match.foundBy = { id: user.id, name: user.name, platform: user.platform || null };
      match.foundAt = now;
      var pts = wordPoints(match.entry.len);
      state.points += pts;

      var lb = state.leaderboard[user.id];
      if (!lb) {
        lb = state.leaderboard[user.id] = { id: user.id, name: user.name, platform: user.platform || null, points: 0, words: 0, best: 0 };
      }
      lb.points += pts;
      lb.words += 1;
      if (match.entry.len > lb.best) lb.best = match.entry.len;

      if (cfg.jamMs > 0) state.jams[user.id] = now + cfg.jamMs;
      emit({ type: 'find', word: match.entry.w, cat: match.entry.cat, len: match.entry.len, user: match.foundBy, points: pts, levelPoints: state.points, goal: state.goal, wordsLeft: state.words.length - state.words.filter(function (w) { return w.foundBy; }).length });
      return true;
    }

    // -------------------------------------------------------------- hints ---
    // Reveal the first letter of a random un-found, un-hinted word. One hint
    // per word. Cooldowns are enforced by the UI layers (solo button / stream
    // !hint gate).
    function revealHint() {
      if (state.phase !== 'playing') return null;
      var candidates = state.words.filter(function (w) { return !w.foundBy && !w.hinted; });
      if (!candidates.length) return null;
      var pick = candidates[Math.floor(Math.random() * candidates.length)];
      pick.hinted = true;
      emit({ type: 'hint', word: pick.entry.w, letter: pick.entry.w.charAt(0), len: pick.entry.len, cat: pick.entry.cat });
      return pick;
    }

    function topFinders(n) {
      var arr = [];
      for (var id in state.leaderboard) arr.push(state.leaderboard[id]);
      arr.sort(function (a, b) { return b.points - a.points || a.name.localeCompare(b.name); });
      return arr.slice(0, n || 3);
    }

    // Warp transition completes -> next level.
    function completeWarp() {
      if (state.phase !== 'warp') return;
      startLevel(state.level + 1);
    }

    // Timer loop is owned by the UI layer (game.tick() at 4Hz) so the engine
    // stays headless-testable. completeWarp() is called by the UI after the
    // warp animation.

    return {
      mode: mode,
      config: cfg,
      dict: dict,
      state: state,
      start: start,
      tick: tick,
      guess: guess,
      end: finishRun,
      completeWarp: completeWarp,
      revealHint: revealHint,
      on: on,
      topFinders: topFinders,
      isJammed: function (userId) { return jammed(userId, Date.now()); },
      // Test/dev hook: generate a board without starting a run.
      genBoard: function (level, seed) { return generateBoard(level, seed); }
    };
  }

  // ---------------------------------------------------------------- sfx ---
  var sfxCtx = null;
  function sfx() {
    function ctx() {
      if (!sfxCtx) {
        var AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return null;
        sfxCtx = new AC();
      }
      if (sfxCtx && sfxCtx.state === 'suspended') { try { sfxCtx.resume(); } catch (e) { /* ignore */ } }
      return sfxCtx;
    }
    function blip(freq, dur, delayMs, type, gain) {
      var ac = ctx();
      if (!ac) return;
      try {
        var osc = ac.createOscillator();
        var g = ac.createGain();
        var t0 = ac.currentTime + (delayMs || 0) / 1000;
        osc.type = type || 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(gain || 0.12, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + (dur || 0.15));
        osc.connect(g); g.connect(ac.destination);
        osc.start(t0); osc.stop(t0 + (dur || 0.15) + 0.02);
      } catch (e) { /* ignore */ }
    }
    return {
      found: function () { blip(660, 0.12, 0); blip(880, 0.16, 70); },
      bigFind: function () { blip(660, 0.12, 0); blip(880, 0.14, 70); blip(1174, 0.2, 140); },
      levelup: function () { blip(523, 0.12, 0); blip(659, 0.12, 90); blip(784, 0.12, 180); blip(1046, 0.24, 270); },
      fail: function () { blip(220, 0.3, 0, 'sawtooth', 0.1); blip(160, 0.4, 160, 'sawtooth', 0.1); },
      jam: function () { blip(180, 0.08, 0, 'square', 0.06); },
      hint: function () { blip(520, 0.08, 0, 'sine', 0.06); blip(700, 0.1, 60, 'sine', 0.06); },
      start: function () { blip(440, 0.1, 0); blip(660, 0.14, 100); }
    };
  }

  root.WILGame = {
    create: create,
    wordPoints: wordPoints,
    goalShare: goalShare,
    levelTimeBonus: levelTimeBonus,
    mulberry32: mulberry32,
    hashSeed: hashSeed,
    sfx: sfx
  };
})(typeof window !== 'undefined' ? window : globalThis);
