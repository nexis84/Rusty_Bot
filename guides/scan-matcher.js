/*
 * RustyBot Guides - screenshot / text matcher
 *
 * Pure matching logic shared by the journal scanner UI. Kept free of DOM
 * dependencies so it can be exercised from Node while tuning OCR scoring.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RustyScanMatcher = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STOP_WORDS = new Set([
    'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'with', 'at', 'by',
    'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'this', 'that', 'these',
    'those', 'it', 'its', 'as', 'if', 'you', 'your', 'we', 'our', 'they', 'their', 'will',
    'can', 'could', 'should', 'would', 'not', 'no', 'do', 'does', 'did', 'all', 'any',
    'each', 'other', 'more', 'than', 'then', 'when', 'which', 'who', 'whom', 'what', 'how',
    'but', 'so', 'up', 'out', 'about', 'into', 'over', 'after', 'before', 'during',
    'under', 'again', 'further', 'once', 'here', 'there', 'both', 'few', 'most', 'some',
    'such', 'only', 'own', 'same', 'too', 'very', 'just', 'now', 'also', 'may', 'might',
    'must', 'shall', 'have', 'has', 'had', 'he', 'she', 'his', 'her', 'them', 'us', 'me',
    'my', 'mine', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'first', 'second', 'third', 'last', 'next', 'right', 'left', 'new', 'old',
    'mission', 'missions', 'ship', 'ships', 'damage', 'deal', 'deals', 'dealt', 'agent',
    'agents', 'level', 'levels', 'space', 'deadspace', 'encounter', 'pocket', 'pockets',
    'group', 'groups', 'wave', 'waves', 'kill', 'kills', 'destroy', 'destroying', 'target',
    'targets', 'enemy', 'enemies', 'guide', 'guides', 'info', 'information', 'note',
    'notes', 'warning', 'recommended', 'best', 'good', 'great', 'little', 'large', 'small',
    'high', 'low', 'near', 'far', 'close', 'distance', 'auto', 'aggro', 'warp', 'warpin',
    'gate', 'acceleration', 'system', 'systems', 'station', 'stations', 'fleet', 'fleets',
    'frigate', 'frigates', 'cruiser', 'cruisers', 'battleship', 'battleships', 'destroyer',
    'destroyers', 'battlecruiser', 'battlecruisers', 'elite', 'faction', 'pirate', 'pirates',
    'navy', 'state', 'empire', 'republic', 'federation', 'tribe', 'corporation', 'corp',
    'security', 'standing', 'standings', 'bonus', 'reward', 'rewards', 'isk', 'loot',
    'bounty', 'time', 'minutes', 'seconds', 'jump', 'jumps', 'room', 'rooms', 'objectives',
    'objective', 'briefing', 'brief', 'message', 'popup', 'engage', 'engaging', 'attack',
    'attacks', 'defend', 'defending', 'defence', 'defense', 'armor', 'shield', 'hull',
    'capacitor', 'cap', 'dps', 'hp', 'signature', 'radius', 'orbit', 'orbits', 'orbiting',
    'ranges', 'range', 'speed', 'slow', 'fast', 'hard', 'easy', 'dangerous', 'proven',
    'capable', 'choose', 'decline', 'fail', 'complete', 'completing', 'complete', 'lose',
    'everything', 'power', 'want', 'need', 'know', 'why', 'where', 'went', 'struck',
    'former', 'members', 'special', 'optional', 'penalize', 'scans', 'open', 'force',
    'acquired', 'coordinates', 'someone', 'sneak', 'take', 'bring', 'anything', 'bigger',
    'word', 'soldiers', 'fortune', 'extremely', 'always', 'fits'
  ]);

  var FACTION_ALIAS_MAP = {
    'amarr': ['amarr', 'imperial'],
    'amarr empire': ['amarr', 'imperial'],
    'caldari': ['caldari'],
    'caldari state': ['caldari'],
    'gallente': ['gallente', 'federation'],
    'gallente federation': ['gallente', 'federation'],
    'minmatar': ['minmatar', 'republic'],
    'minmatar republic': ['minmatar', 'republic'],
    'angel cartel': ['angel cartel', 'angel'],
    'blood raiders': ['blood raiders', 'blood raider', 'blood'],
    'guristas pirates': ['guristas'],
    'guristas': ['guristas'],
    'sansha s nation': ['sansha'],
    "sansha's nation": ['sansha'],
    'serpentis': ['serpentis'],
    'serpentis corporation': ['serpentis'],
    'rogue drones': ['rogue drones', 'rogue'],
    'mordus legion': ['mordus'],
    'sisters of eve': ['sisters of eve', 'sisters'],
    'thukker tribe': ['thukker'],
    'edencom': ['edencom'],
    'triglavian': ['triglavian'],
    'concord': ['concord'],
    'eom': ['eom'],
    'mercenaries': ['mercenaries']
  };

  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u00A0/g, ' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(value) {
    var norm = normalize(value);
    if (!norm) return [];
    return norm.split(' ').filter(function (token) {
      return token && !STOP_WORDS.has(token);
    });
  }

  function uniqueTokens(value) {
    var seen = new Set();
    var out = [];
    tokenize(value).forEach(function (token) {
      if (token.length < 3 && !/^(em|th|kin|ex|exp)$/.test(token)) return;
      if (seen.has(token)) return;
      seen.add(token);
      out.push(token);
    });
    return out;
  }

  function hasPhrase(haystack, needle) {
    if (!haystack || !needle) return false;
    return (' ' + haystack + ' ').indexOf(' ' + needle + ' ') !== -1;
  }

  function bigrams(value) {
    var text = ' ' + value + ' ';
    var set = new Set();
    for (var i = 0; i < text.length - 1; i++) {
      set.add(text.slice(i, i + 2));
    }
    return set;
  }

  function diceCoefficient(a, b, bigramsA, bigramsB) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    var setA = bigramsA || bigrams(a);
    var setB = bigramsB || bigrams(b);
    var overlap = 0;
    setA.forEach(function (gram) {
      if (setB.has(gram)) overlap++;
    });
    if (!overlap) return 0;
    return (2 * overlap) / (setA.size + setB.size);
  }

  function buildLines(text) {
    return String(text == null ? '' : text)
      .split(/\r?\n/)
      .map(function (line, index) {
        return { text: normalize(line), index: index };
      })
      .filter(function (line) { return line.text; });
  }

  function makeVariant(text, weight) {
    var norm = normalize(text);
    return {
      text: text,
      norm: norm,
      weight: weight == null ? 1 : weight,
      tokens: tokenize(norm),
      bigrams: bigrams(norm)
    };
  }

  function factionAliases(faction) {
    var aliases = new Set();
    var raw = String(faction || '');
    var full = normalize(raw);
    if (full) aliases.add(full);

    raw.split(/\s*(?:&|\/|,|\+|\band\b)\s*/i).forEach(function (part) {
      var norm = normalize(part);
      if (!norm) return;
      aliases.add(norm);
      (FACTION_ALIAS_MAP[norm] || []).forEach(function (alias) {
        aliases.add(alias);
      });
    });

    (FACTION_ALIAS_MAP[full] || []).forEach(function (alias) {
      aliases.add(alias);
    });

    return Array.from(aliases).filter(function (alias) {
      return alias.length >= 3 && !STOP_WORDS.has(alias);
    });
  }

  function pushInfoValues(info, parts) {
    if (!info) return;
    Object.keys(info).forEach(function (key) {
      var value = info[key];
      if (typeof value === 'string' && value && value.length < 260) {
        parts.push(value);
      }
    });
  }

  function pushPockets(pockets, parts, lineLimit) {
    (pockets || []).forEach(function (pocket) {
      if (!pocket) return;
      if (pocket.heading) parts.push(pocket.heading);
      (pocket.lines || []).slice(0, lineLimit || 2).forEach(function (line) {
        if (typeof line === 'string' && line && line.length < 260) parts.push(line);
      });
    });
  }

  function buildMissionContext(detail, parts) {
    if (!detail) return;
    pushInfoValues(detail.info, parts);
    pushPockets(detail.pockets, parts, 2);
    if (detail.tips) parts.push(detail.tips);
    if (detail.loot) parts.push(detail.loot);
  }

  function buildBurnerContext(entry, parts) {
    parts.push(entry.name || '');
    parts.push(entry.type || '');
    parts.push(entry.bestDamageToDeal || '');
    parts.push(entry.damageToResist || '');
    var shipDamage = entry.shipDamage || {};
    Object.keys(shipDamage).forEach(function (ship) {
      parts.push(ship);
      parts.push(shipDamage[ship]);
    });
    (entry.npcTables || []).forEach(function (table) {
      (table.rows || []).forEach(function (row) {
        (row || []).forEach(function (cell) {
          if (typeof cell === 'string' && cell && cell.length < 800) parts.push(cell);
        });
      });
    });
    Object.keys(entry.sections || {}).forEach(function (key) {
      var value = String(entry.sections[key] || '');
      if (value && value.length < 2500) parts.push(value);
    });
  }

  function buildAnomalyContext(entry, survival, uniwiki, parts) {
    parts.push(entry.name || '');
    parts.push(entry.faction || '');
    if (entry.variant) parts.push(entry.variant);
    if (survival) {
      pushInfoValues(survival.info, parts);
      pushPockets(survival.pockets, parts, 2);
    }
    if (uniwiki) {
      pushInfoValues(uniwiki.info, parts);
      pushPockets(uniwiki.pockets, parts, 1);
      (uniwiki.npcTables || []).forEach(function (table) {
        (table.rows || []).slice(0, 6).forEach(function (row) {
          (row || []).forEach(function (cell) {
            if (typeof cell === 'string' && cell && cell.length < 200) parts.push(cell);
          });
        });
      });
    }
  }

  function normalizePageKey(value) {
    var text = String(value || '').replace(/_/g, '');
    try { text = decodeURIComponent(text); } catch (error) { /* keep raw */ }
    return text.replace(/[^a-z0-9]/gi, '').toLowerCase();
  }

  function buildPageLookup(source) {
    var lookup = Object.create(null);
    if (!source) return lookup;
    Object.keys(source).forEach(function (key) {
      lookup[normalizePageKey(key)] = source[key];
    });
    return lookup;
  }

  function pickPageEntry(page, source, lookup) {
    if (!page) return null;
    if (source && source[page]) return source[page];
    return (lookup && lookup[normalizePageKey(page)]) || null;
  }

  function capContext(tokens) {
    return tokens.slice(0, 240);
  }

  function filterContextTokens(tokens, name, faction) {
    var blocked = new Set(tokenize(name).concat(tokenize(faction)));
    return tokens.filter(function (token) {
      return !blocked.has(token);
    });
  }

  function build(data) {
    data = data || {};
    var candidates = [];
    var missionsIndex = data.missionsIndex || [];
    var missionsDetails = data.missionsDetails || {};
    var burners = data.burners || {};
    var anomaliesIndex = data.anomaliesIndex || [];
    var anomaliesDetails = data.anomaliesDetails || {};
    var anomaliesUniWiki = data.anomaliesUniWiki || {};
    var survivalLookup = buildPageLookup(anomaliesDetails);
    var uniwikiLookup = buildPageLookup(anomaliesUniWiki);

    missionsIndex.forEach(function (mission) {
      var levels = mission.levels || {};
      var detailsByLevel = {};
      var contextParts = [mission.name, mission.faction];

      Object.keys(levels).forEach(function (level) {
        var detail = missionsDetails[levels[level]];
        if (!detail) return;
        detailsByLevel[level] = detail;
        buildMissionContext(detail, contextParts);
      });

      var availableLevels = Object.keys(detailsByLevel)
        .map(Number)
        .filter(function (level) { return !isNaN(level); })
        .sort(function (a, b) { return a - b; });

      if (!availableLevels.length) return;

      candidates.push({
        kind: 'mission',
        name: mission.name,
        faction: mission.faction || '',
        entry: mission,
        levels: levels,
        detailsByLevel: detailsByLevel,
        availableLevels: availableLevels,
        aliases: factionAliases(mission.faction),
        contextTokens: capContext(filterContextTokens(
          uniqueTokens(contextParts.join(' ')), mission.name, mission.faction
        )),
        variants: [makeVariant(mission.name, 1)]
      });
    });

    Object.keys(burners).forEach(function (key) {
      var entry = burners[key];
      if (!entry || !entry.name) return;
      var contextParts = [];
      buildBurnerContext(entry, contextParts);
      var baseName = entry.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
      var variants = [makeVariant(entry.name, 1)];
      var variantKeys = Object.create(null);
      variantKeys[normalize(entry.name)] = true;
      if (baseName && normalize(baseName) !== normalize(entry.name)) {
        variants.push(makeVariant(baseName, 0.8));
        variantKeys[normalize(baseName)] = true;
      }

      // Anomic objectives name the target ship ("Destroy the Vengeance")
      // rather than the mission. Keep those names for anomic-scored matches.
      var targetVariants = [];
      Object.keys(entry.shipDamage || {}).forEach(function (ship) {
        var target = String(ship || '')
          .replace(/^Burner\s+/i, '')
          .replace(/^Escort\s+/i, '')
          .trim();
        var targetKey = normalize(target);
        if (!target || targetKey.length < 4 || variantKeys[targetKey]) return;
        variantKeys[targetKey] = true;
        targetVariants.push(makeVariant(target, 0.92));
      });

      candidates.push({
        kind: 'burner',
        name: entry.name,
        faction: entry.faction || '',
        entry: entry,
        page: entry.page || key,
        aliases: factionAliases(entry.faction),
        contextTokens: capContext(filterContextTokens(
          uniqueTokens(contextParts.join(' ')), entry.name, entry.faction
        )),
        variants: variants,
        targetVariants: targetVariants
      });
    });

    var seenAnomalies = Object.create(null);
    anomaliesIndex.forEach(function (entry) {
      if (!entry || !entry.name) return;
      var key = (entry.page || entry.name) + '|' + entry.name;
      if (seenAnomalies[key]) {
        if (entry.anomalySubtype && seenAnomalies[key].subtypes.indexOf(entry.anomalySubtype) === -1) {
          seenAnomalies[key].subtypes.push(entry.anomalySubtype);
        }
        return;
      }

      var survival = pickPageEntry(entry.page, anomaliesDetails, survivalLookup);
      var uniwiki = pickPageEntry(entry.page, anomaliesUniWiki, uniwikiLookup);
      var contextParts = [];
      buildAnomalyContext(entry, survival, uniwiki, contextParts);
      var candidate = {
        kind: 'anomaly',
        name: entry.name,
        faction: entry.faction || '',
        entry: entry,
        page: entry.page || '',
        subtypes: entry.anomalySubtype ? [entry.anomalySubtype] : [],
        survival: survival,
        uniwiki: uniwiki,
        aliases: factionAliases(entry.faction),
        contextTokens: capContext(filterContextTokens(
          uniqueTokens(contextParts.join(' ')), entry.name, entry.faction
        )),
        variants: [makeVariant(entry.name, 1)]
      };
      seenAnomalies[key] = candidate;
      candidates.push(candidate);
    });

    return { candidates: candidates };
  }

  function detectLevel(text) {
    var value = String(text || '');
    var match = value.match(/\b(?:l[e3]v[e3][il1]|lvl|lev)\s*([1-5])\b/i) ||
      value.match(/\bl\s*([1-5])\b/i);
    return match ? parseInt(match[1], 10) : null;
  }

  function scoreVariant(variant, norm, lines, tokenSet) {
    if (!variant || !variant.norm) return 0;
    var name = variant.norm;
    var best = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].text;
      if (line === name) {
        best = Math.max(best, 152 + (lines[i].index < 30 ? 10 : 0));
      } else if (
        line.length <= name.length * 1.45 &&
        (line.indexOf(name + ' ') === 0 || line.slice(-(name.length + 1)) === ' ' + name)
      ) {
        best = Math.max(best, 132);
      }
    }

    if (!best && hasPhrase(norm, name)) best = 116;

    if (!best && variant.tokens.length) {
      var hits = 0;
      variant.tokens.forEach(function (token) {
        if (tokenSet.has(token)) hits++;
      });
      var coverage = hits / variant.tokens.length;
      if (coverage >= 0.55) {
        best = Math.max(best, coverage * 48 + Math.min(10, variant.tokens.length * 1.5));
      }
      if (coverage >= 0.45) {
        var bestDice = 0;
        for (var j = 0; j < lines.length; j++) {
          var candidateLine = lines[j].text;
          if (Math.abs(candidateLine.length - name.length) > Math.max(8, name.length)) continue;
          var similarity = diceCoefficient(name, candidateLine, variant.bigrams);
          if (similarity > bestDice) bestDice = similarity;
        }
        if (bestDice >= 0.5) {
          best = Math.max(best, bestDice * 82);
        }
      }
    }

    return best * variant.weight;
  }

  function scoreName(candidate, norm, lines, tokenSet) {
    var best = 0;
    (candidate.variants || []).forEach(function (variant) {
      best = Math.max(best, scoreVariant(variant, norm, lines, tokenSet));
    });
    return best;
  }

  function scoreTargets(candidate, norm, lines, tokenSet) {
    var best = 0;
    (candidate.targetVariants || []).forEach(function (variant) {
      best = Math.max(best, scoreVariant(variant, norm, lines, tokenSet));
    });
    return best;
  }

  function firstPhrasePosition(norm, candidate) {
    var best = Infinity;
    var padded = ' ' + norm + ' ';
    (candidate.variants || []).forEach(function (variant) {
      if (!variant.norm) return;
      var position = padded.indexOf(' ' + variant.norm + ' ');
      if (position !== -1 && position < best) best = position;
    });
    return best;
  }

  function scoreContext(candidate, norm, tokenSet) {
    var score = 0;
    var aliases = candidate.aliases || [];
    for (var i = 0; i < aliases.length; i++) {
      if (hasPhrase(norm, aliases[i])) {
        score += 12;
        break;
      }
    }

    var hits = 0;
    (candidate.contextTokens || []).forEach(function (token) {
      if (!tokenSet.has(token)) return;
      if (token.length >= 7) hits += 1.3;
      else if (token.length >= 5) hits += 0.9;
      else hits += 0.45;
    });
    score += Math.min(30, hits);
    return score;
  }

  function resultFromItem(item, detectedLevel) {
    var candidate = item.candidate;
    var level = null;

    if (candidate.kind === 'mission') {
      var available = candidate.availableLevels || [];
      if (detectedLevel && candidate.detailsByLevel[detectedLevel]) {
        level = detectedLevel;
      } else if (detectedLevel && candidate.levels[detectedLevel]) {
        level = detectedLevel;
      } else {
        level = available[0] || null;
      }
    } else if (candidate.kind === 'burner') {
      level = detectedLevel;
    }

    return {
      kind: candidate.kind,
      name: candidate.name,
      faction: candidate.faction,
      score: Math.round(item.score * 10) / 10,
      nameScore: Math.round(item.nameScore * 10) / 10,
      contextScore: Math.round(item.contextScore * 10) / 10,
      confidence: Math.max(1, Math.min(99, Math.round(item.score * 0.62 + 8))),
      level: level,
      levels: candidate.availableLevels || [],
      candidate: candidate
    };
  }

  function match(index, text, options) {
    options = options || {};
    var norm = normalize(text);
    if (!norm || !index || !index.candidates) return [];

    var lines = buildLines(text);
    var tokenSet = new Set(tokenize(norm));
    var detectedLevel = detectLevel(text);
    var mode = options.mode === 'anomaly' ? 'anomaly' : 'mission';
    var limit = options.limit || 10;
    // Mission journals/agent windows for anomic missions say "Anomic Team
    // Objectives" or "Anomic Agent" and name the target ship in the objective.
    var anomicSignal = /\banomic\b/.test(norm) || /\bburner\b/.test(norm);
    var scored = [];

    index.candidates.forEach(function (candidate) {
      var nameScore = scoreName(candidate, norm, lines, tokenSet);
      var targetScore = anomicSignal && candidate.kind === 'burner'
        ? scoreTargets(candidate, norm, lines, tokenSet)
        : 0;
      var targetMatch = targetScore >= 50;
      if (targetMatch) nameScore = Math.max(nameScore, targetScore);
      if (nameScore < 28) return;
      var contextScore = scoreContext(candidate, norm, tokenSet);
      var boost = 0;
      if (mode === 'mission') {
        if (candidate.kind === 'mission') boost = 6;
        else if (candidate.kind === 'burner') boost = anomicSignal ? 40 : 4;
      } else if (candidate.kind === 'anomaly') {
        boost = 8;
      }
      if (targetMatch) boost += 25;
      var total = nameScore + contextScore + boost;
      if (total < 45) return;
      scored.push({
        candidate: candidate,
        nameScore: nameScore,
        contextScore: contextScore,
        position: firstPhrasePosition(norm, candidate),
        score: total
      });
    });

    scored.sort(function (a, b) {
      // Probe scans list several exact site names. Keep the player's scan
      // order for those instead of letting incidental context tips reorder it.
      if (mode === 'anomaly' && a.nameScore >= 100 && b.nameScore >= 100 && a.position !== b.position) {
        return a.position - b.position;
      }
      var roundedA = Math.round(a.score * 10);
      var roundedB = Math.round(b.score * 10);
      if (roundedB !== roundedA) return roundedB - roundedA;
      if (a.position !== b.position) return a.position - b.position;
      return (b.nameScore - a.nameScore) || a.candidate.name.localeCompare(b.candidate.name);
    });

    // Several mission pages share the same name (different factions). Keep a
    // single result but remember the other faction versions so the UI can let
    // the player pick the right one.
    var grouped = [];
    var seenNames = Object.create(null);
    scored.forEach(function (item) {
      var key = item.candidate.kind + '|' + normalize(item.candidate.name);
      if (seenNames[key]) {
        seenNames[key].versions.push(item);
        return;
      }
      item.versions = [item];
      seenNames[key] = item;
      grouped.push(item);
    });

    return grouped.slice(0, limit).map(function (item) {
      var result = resultFromItem(item, detectedLevel);
      result.versions = item.versions.map(function (version) {
        return resultFromItem(version, detectedLevel);
      });
      return result;
    });
  }

  return {
    build: build,
    match: match,
    normalize: normalize,
    tokenize: tokenize,
    detectLevel: detectLevel
  };
}));
