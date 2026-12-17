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
  // Goals are a share of each board's actual findable points, so every level
  // stays winnable while the share (and the twists) escalate.
  function goalShare(level) {
    return Math.min(0.7, 0.56 + (level - 1) * 0.01);
  }
  function brokenCount(level) {
    if (level >= 8) return 2;
    if (level >= 3) return 1;
    return 0;
  }
  function cloakedCount(level) {
    if (level >= 10) return 2;
    if (level >= 5) return 1;
    return 0;
  }
  function anchorRange(level) {
    if (level <= 2) return [4, 7];
    if (level <= 6) return [5, 8];
    return [5, 9];
  }

  var CLOAK_SWEEP_PERIOD_MS = 15000; // every 15s the d-scan sweep runs
  var CLOAK_SWEEP_OPEN_MS = 6000;    // ... and decloaks letters for 6s

  // ----------------------------------------------------------- creation ---
  function create(opts) {
    opts = opts || {};
    var mode = opts.mode === 'stream' ? 'stream' : 'solo';
    var dict = root.WILWords.buildDictionary(opts.pools || null);
    var listeners = [];

    var cfg = {
      boardSize: Math.max(7, Math.min(12, opts.boardSize || 9)),
      levelSeconds: Math.max(30, Math.min(240, opts.levelSeconds || 90)),
      jamMs: Math.max(0, Math.min(60000, opts.jamMs !== undefined ? opts.jamMs : (mode === 'stream' ? 20000 : 5000))),
      goalScale: opts.goalScale || 1
    };

    var state = {
      phase: 'idle',            // idle | countdown | playing | warp | ended
      level: 0,
      runSeed: 0,
      points: 0,                // points this level
      totalPoints: 0,
      goal: 0,
      timeLeft: 0,
      board: [],                // [{ch, broken, cloaked}]
      words: [],                // [{entry, foundBy:{id,name,platform}|null, foundAt}]
      boardCounts: {},          // usable letter multiset (excludes broken)
      findable: [],             // mirrors state.words order
      jams: {},                 // userId -> jam-until timestamp
      lastGuessAt: {},          // userId -> ts (spam guard)
      leaderboard: {},          // userId -> {id,name,platform,points,words,best}
      sweepOpen: false,         // cloaked letters currently decloaked?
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
      // Sample the dictionary letter distribution; skip letters already at 3
      // on the board so one letter cannot dominate.
      for (var tries = 0; tries < 24; tries++) {
        var roll = rng() * fillWeights.total;
        var acc = 0, ch;
        for (ch in fillWeights.freq) {
          acc += fillWeights.freq[ch];
          if (roll <= acc) {
            if ((counts[ch] || 0) >= 3) break;
            return ch;
          }
        }
      }
      var keys = Object.keys(fillWeights.freq);
      return keys[Math.floor(rng() * keys.length)];
    }

    function canSpell(entry, counts) {
      for (var ch in entry.counts) {
        if ((counts[ch] || 0) < entry.counts[ch]) return false;
      }
      return true;
    }

    function cloaksNeeded(entry, board, sweepOpen) {
      // How many of the letters this word needs are currently cloaked.
      var openCounts = {};
      for (var i = 0; i < board.length; i++) {
        var t = board[i];
        if (t.broken) continue;
        if (t.cloaked && !sweepOpen) continue;
        openCounts[t.ch] = (openCounts[t.ch] || 0) + 1;
      }
      var need = 0;
      for (var ch in entry.counts) {
        var missing = entry.counts[ch] - (openCounts[ch] || 0);
        if (missing > 0) need += missing;
      }
      return need;
    }

    function computeFindable(board, counts, sweepOpen) {
      var out = [];
      for (var i = 0; i < dict.words.length; i++) {
        var w = dict.words[i];
        if (w.len > board.length) continue;
        if (!canSpell(w, counts)) continue;
        var needs = cloaksNeeded(w, board, sweepOpen);
        out.push({ entry: w, needsCloak: needs });
      }
      return out;
    }

    function pickAnchor(rng, level) {
      var range = anchorRange(level);
      var minLen = Math.max(3, range[0]), maxLen = range[1];
      var pool = [];
      for (var i = 0; i < dict.words.length; i++) {
        var w = dict.words[i];
        if (w.len >= minLen && w.len <= maxLen) pool.push(w);
      }
      if (!pool.length) pool = dict.words.slice();
      return pool[Math.floor(rng() * pool.length)];
    }

    // Build one board for a level. Returns null on repeated failure.
    function generateBoard(level, seed) {
      var rng = mulberry32(seed);
      var nBreak = brokenCount(level);
      var nCloak = cloakedCount(level);
      var minWords = 5, minPts = 240;

      for (var attempt = 0; attempt < 80; attempt++) {
        var anchor = pickAnchor(rng, level);
        if (!anchor) return null;

        // Board letters = anchor letters + weighted fill.
        var letters = anchor.w.split('');
        while (letters.length < cfg.boardSize) letters.push(drawFillLetter(rng, countOf(letters)));
        var board = letters.slice(0, cfg.boardSize).map(function (ch) { return { ch: ch, broken: false, cloaked: false }; });

        var usable = countOf(board.map(function (t) { return t.ch; }));

        // Cloaked letters first: spare letters the anchor does not need.
        var cloakable = Object.keys(usable).filter(function (ch) {
          return usable[ch] - (anchor.counts[ch] || 0) > 0;
        });
        for (var c = 0; c < nCloak && cloakable.length; c++) {
          var cpick = cloakable.splice(Math.floor(rng() * cloakable.length), 1)[0];
          for (var ci = 0; ci < board.length; ci++) {
            if (board[ci].ch === cpick && !board[ci].cloaked && !board[ci].broken) { board[ci].cloaked = true; break; }
          }
        }

        // Broken letters: spare letters that are not cloaked.
        var breakable = Object.keys(usable).filter(function (ch) {
          if (board.some(function (t) { return t.cloaked && t.ch === ch; })) return false;
          return usable[ch] - (anchor.counts[ch] || 0) > 0;
        });
        for (var b = 0; b < nBreak && breakable.length; b++) {
          var pick = breakable.splice(Math.floor(rng() * breakable.length), 1)[0];
          for (var bi = 0; bi < board.length; bi++) {
            if (board[bi].ch === pick && !board[bi].broken && !board[bi].cloaked) { board[bi].broken = true; break; }
          }
        }

        var counts = countOf(board.filter(function (t) { return !t.broken; }).map(function (t) { return t.ch; }));
        var findableAll = computeFindable(board, counts, false);
        var base = findableAll.filter(function (f) { return f.needsCloak === 0; });
        var basePoints = base.reduce(function (sum, f) { return sum + wordPoints(f.entry.len); }, 0);

        var haveWords = base.length >= minWords;
        var havePoints = basePoints >= minPts;
        var anchorOk = canSpell(anchor, counts);
        if (haveWords && havePoints && anchorOk) {
          return { board: board, anchor: anchor, findable: findableAll, base: base, basePoints: basePoints };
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

    // ------------------------------------------------------- run flow ---
    function startLevel(level) {
      var seed = hashSeed(state.runSeed, level);
      var gen = generateBoard(level, seed);
      if (!gen) { gen = generateBoard(level, seed ^ 0x1234abcd); } // last resort re-seed
      state.level = level;
      state.points = 0;
      // Goal is a share of the always-spellable (non-cloaked) findable points,
      // so every level stays winnable; cloaked words are bonus finds.
      state.goal = gen ? Math.round(gen.basePoints * goalShare(level) * cfg.goalScale) : 220;
      state.board = gen ? gen.board : [];
      state.boardCounts = countOf(state.board.filter(function (t) { return !t.broken; }).map(function (t) { return t.ch; }));
      state.findable = gen ? gen.findable : [];
      state.words = state.findable.map(function (f) {
        return { entry: f.entry, needsCloak: f.needsCloak, foundBy: null, foundAt: 0 };
      });
      state.jams = {};
      state.sweepOpen = false;
      state.timeLeft = cfg.levelSeconds;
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
      var wasOpen = state.sweepOpen;
      var elapsed = (Date.now() % CLOAK_SWEEP_PERIOD_MS);
      state.sweepOpen = elapsed < CLOAK_SWEEP_OPEN_MS;
      if (state.sweepOpen !== wasOpen) {
        emit({ type: 'sweep', open: state.sweepOpen });
      }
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
        // Not on this board: distinguish "not EVE" vs "not spellable here".
        if (dict.has(norm)) {
          var counts = {};
          for (var ci = 0; ci < state.board.length; ci++) {
            var t = state.board[ci];
            if (!t.broken && !(t.cloaked && !state.sweepOpen)) counts[t.ch] = (counts[t.ch] || 0) + 1;
          }
          var entry = dict.get(norm);
          var fits = entry && canSpell(entry, counts);
          emit({ type: 'reject', user: user, guess: norm, reason: fits ? 'cloaked' : 'board' });
        } else {
          emit({ type: 'reject', user: user, guess: norm, reason: 'unknown' });
        }
        return false;
      }

      if (match.foundBy) {
        emit({ type: 'reject', user: user, guess: norm, reason: 'found' });
        return false;
      }

      if (match.needsCloak > 0 && !state.sweepOpen) {
        emit({ type: 'reject', user: user, guess: norm, reason: 'cloaked' });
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
      on: on,
      topFinders: topFinders,
      isJammed: function (userId) { return jammed(userId, Date.now()); },
      // Test/dev hook: generate a board without starting a run.
      genBoard: function (level, seed) { return generateBoard(level, seed); },
      CLOAK_SWEEP_PERIOD_MS: CLOAK_SWEEP_PERIOD_MS,
      CLOAK_SWEEP_OPEN_MS: CLOAK_SWEEP_OPEN_MS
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
      sweep: function () { blip(1040, 0.09, 0, 'sine', 0.05); },
      start: function () { blip(440, 0.1, 0); blip(660, 0.14, 100); }
    };
  }

  root.WILGame = {
    create: create,
    wordPoints: wordPoints,
    goalShare: goalShare,
    mulberry32: mulberry32,
    hashSeed: hashSeed,
    sfx: sfx
  };
})(typeof window !== 'undefined' ? window : globalThis);
