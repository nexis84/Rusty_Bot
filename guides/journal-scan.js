/*
 * RustyBot Guides - journal / probe screenshot scanner
 *
 * Uses Tesseract.js (loaded on demand from a CDN) to read a screenshot, then
 * fuzzy-matches the text against missions, anomic missions and anomalies.
 * Everything runs in the browser; screenshots are never uploaded.
 */
(function (window, document) {
  'use strict';

  var data = null;
  var index = null;
  var scanWorker = null;
  var busy = false;
  var capturing = false;
  var captureStream = null;
  var mode = 'mission';
  var lastResults = [];
  var activeResult = 0;
  var previewUrl = '';
  var statusTimer = null;

  var els = {};

  var SITE_TYPE_LABELS = {
    green: 'Combat Anomaly',
    scanable: 'Scanable Site',
    escalation: 'DED Complex',
    expedition: 'Expedition'
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[ch];
    });
  }

  function infoValue(info, key) {
    if (!info) return '';
    var lower = String(key).toLowerCase();
    var keys = Object.keys(info);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === lower) {
        var value = info[keys[i]];
        return value == null ? '' : String(value);
      }
    }
    return '';
  }

  function decodePage(page) {
    try { return decodeURIComponent(page || ''); } catch (error) { return page || ''; }
  }

  function wikiUrl(page) {
    return 'https://wiki.eveuniversity.org/' + encodeURIComponent(decodePage(page));
  }

  function formatDamage(value) {
    var map = {
      em: 'EM', th: 'Thermal', therm: 'Thermal', thermal: 'Thermal',
      kin: 'Kinetic', kinetic: 'Kinetic', ex: 'Explosive', exp: 'Explosive',
      explosive: 'Explosive'
    };
    return String(value || '')
      .replace(/\([^)]*\)/g, ' ')
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(function (part) {
        return map[part.toLowerCase()] || part;
      })
      .filter(function (item, position, array) {
        return array.indexOf(item) === position;
      })
      .join(' / ');
  }

  function cleanLine(line) {
    var text = String(line || '')
      .replace(/\uFFFD/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return '';
    if (/^Category/i.test(text)) return '';
    if (/^Last edited by/i.test(text)) return '';
    if (/^(WD|EWAR|L|WEB|NOS|SCRAM|TRIGGER)$/i.test(text)) return '';
    return text;
  }

  function truncate(text, max) {
    var value = String(text || '').trim();
    if (!value) return '';
    if (value.length <= max) return value;
    return value.slice(0, Math.max(0, max - 1)).replace(/\s+\S*$/, '') + '\u2026';
  }

  function anomalySpace(entry) {
    var space = (entry && entry.space) || {};
    var labels = [];
    if (space.high) labels.push('High-Sec');
    if (space.low) labels.push('Low-Sec');
    if (space.null) labels.push('Null-Sec');
    if (space.pochven) labels.push('Pochven');
    return labels.length ? labels.join(' · ') : 'Unknown space';
  }

  function anomalyRating(entry) {
    if (entry && entry.level) return 'DED ' + entry.level + '/10';
    if (entry && entry.tier) return 'Class ' + entry.tier;
    return 'Unrated';
  }

  function subtypeLabel(entry) {
    return (entry && SITE_TYPE_LABELS[entry.anomalySubtype]) || 'Site';
  }

  function collectPocketSteps(pockets, maxSteps) {
    var steps = [];
    var preferred = [];
    var rest = [];

    (pockets || []).forEach(function (pocket) {
      if (!pocket) return;
      var heading = cleanLine(pocket.heading);
      if (/blitz|objective|warp|single pocket|first pocket|pocket 1|room 1/i.test(heading)) {
        preferred.push(pocket);
      } else {
        rest.push(pocket);
      }
    });

    preferred.concat(rest).forEach(function (pocket) {
      if (steps.length >= maxSteps) return;
      var heading = cleanLine(pocket.heading);
      var lines = (pocket.lines || [])
        .map(cleanLine)
        .filter(Boolean)
        .filter(function (line) {
          return !/^(\d+\s*\/\s*10)\s*$/i.test(line);
        });
      if (!lines.length) return;
      var prefix = heading && !/^(single pocket|pocket \d+|warp-?in|mission briefing|briefing|objective)$/i.test(heading)
        ? heading + ': '
        : '';
      var step = truncate(prefix + lines.slice(0, 2).join(' '), 250);
      if (step && steps.indexOf(step) === -1) steps.push(step);
    });

    return steps;
  }

  function extractBurnerTips(entry) {
    var tips = [];
    var briefing = '';
    var tables = (entry && entry.npcTables) || [];
    if (tables.length && tables[0].rows && tables[0].rows.length >= 2) {
      var first = tables[0].rows[0] || [];
      if (String(first[0] || '').toLowerCase() === 'mission briefing') {
        briefing = tables[0].rows.slice(1).map(function (row) {
          return (row || []).join(' ');
        }).join(' ');
      }
    }

    var sentences = briefing.match(/[^.!?]+[.!?]+/g) || [];
    sentences.forEach(function (sentence) {
      var text = cleanLine(sentence);
      if (text.length < 35 || text.length > 260) return;
      if (/I advise|you should|tip:|orbit|keep (at|range|out|away|distance)|stay (at|outside|out of)|eliminate|kill .*first|watch for/i.test(text)) {
        tips.push(text);
      }
    });

    Object.keys((entry && entry.sections) || {}).forEach(function (key) {
      String(entry.sections[key] || '').split(/\n+/).forEach(function (line) {
        var text = cleanLine(line);
        if (/^Tip:/i.test(text) && text.length < 260) tips.push(text.replace(/^Tip:\s*/i, ''));
      });
    });

    return tips.filter(function (tip, position, array) {
      return array.indexOf(tip) === position;
    }).slice(0, 2);
  }

  function extractBurnerShips(entry) {
    var shipDamage = (entry && entry.shipDamage) || {};
    var damageKeys = Object.keys(shipDamage).sort(function (a, b) {
      return b.length - a.length;
    });
    var ships = [];
    var byShip = Object.create(null);

    ((entry && entry.npcTables) || []).forEach(function (table) {
      var rows = (table && table.rows) || [];
      var waveTable = rows.some(function (row) {
        return /^wave\b/i.test(cleanLine((row || []).join(' ')));
      });

      rows.forEach(function (row) {
        var text = cleanLine((row || []).join(' '));
        var match = text.match(/^(\d+)\s*x\s+(.+)$/i);
        if (!match || !/\bburner\b/i.test(text) || /acceleration gate/i.test(text)) return;

        var count = parseInt(match[1], 10);
        var rest = match[2].trim();
        var damageKey = '';

        for (var i = 0; i < damageKeys.length; i++) {
          if (rest.toLowerCase().indexOf(damageKeys[i].toLowerCase()) !== -1) {
            damageKey = damageKeys[i];
            break;
          }
        }

        var type = '';
        var ship = rest;
        if (damageKey) {
          var keyIndex = rest.toLowerCase().indexOf(damageKey.toLowerCase());
          type = rest.slice(0, keyIndex).trim();
          ship = rest.slice(keyIndex).trim();
        } else {
          var burnerIndex = rest.toLowerCase().indexOf('burner');
          if (burnerIndex > 0) {
            type = rest.slice(0, burnerIndex).trim();
            ship = rest.slice(burnerIndex).trim();
          }
        }

        var key = (type + '|' + ship).toLowerCase();
        var existing = byShip[key];
        if (existing) {
          existing.count = waveTable
            ? Math.max(existing.count, count)
            : existing.count + count;
          return;
        }

        var item = {
          count: count,
          type: type,
          ship: ship,
          damage: formatDamage(shipDamage[damageKey] || '')
        };
        byShip[key] = item;
        ships.push(item);
      });
    });

    return ships;
  }

  function kindLabel(kind) {
    if (kind === 'burner') return 'Anomic / burner match';
    if (kind === 'anomaly') return 'Anomaly match';
    return 'Mission journal match';
  }

  function kindShort(kind) {
    if (kind === 'burner') return 'Burner';
    if (kind === 'anomaly') return 'Anomaly';
    return 'Mission';
  }

  function confidenceInfo(pct) {
    if (pct >= 82) return { text: pct + '% strong match', cls: 'strong' };
    if (pct >= 62) return { text: pct + '% likely match', cls: 'likely' };
    return { text: pct + '% possible match', cls: 'possible' };
  }

  function levelLinks(candidate, activeLevel) {
    var levels = candidate.availableLevels || [];
    if (levels.length < 2) return '';
    var pages = candidate.levels || {};
    var links = levels.map(function (level) {
      var page = pages[level] || pages[String(level)];
      if (!page) return '';
      var cls = level === activeLevel ? ' active' : '';
      return '<a class="scan-level' + cls + '" href="#missions/detail/' + encodeURIComponent(level) + '/' +
        encodeURIComponent(page) + '" data-scan-nav>' + level + '</a>';
    }).filter(Boolean).join('');
    return links ? '<div class="scan-levels"><span>Level</span>' + links + '</div>' : '';
  }

  function missionVersionLinks(result) {
    var versions = (result.versions || []).filter(function (version) {
      return version.candidate && version.candidate.kind === 'mission' && version.candidate.levels;
    });
    if (versions.length < 2) return '';

    var seen = Object.create(null);
    var links = [];
    versions.forEach(function (version) {
      var candidate = version.candidate;
      var level = version.level || (candidate.availableLevels || [])[0];
      var page = candidate.levels[level] || candidate.levels[String(level)];
      if (!page) return;
      var key = String(candidate.faction || '') + '|' + page;
      if (seen[key]) return;
      seen[key] = true;
      links.push('<a class="scan-version" href="#missions/detail/' + encodeURIComponent(level) + '/' +
        encodeURIComponent(page) + '" data-scan-nav><strong>' + esc(candidate.faction || 'Variant') +
        '</strong><span>Level ' + esc(level) + '</span></a>');
    });

    return links.length > 1
      ? '<div class="scan-versions"><span>Faction versions</span>' + links.join('') + '</div>'
      : '';
  }

  function factsHtml(facts) {
    var rows = (facts || []).filter(function (pair) {
      return pair && pair[1] && String(pair[1]).trim();
    }).map(function (pair) {
      return '<div class="scan-fact"><dt>' + esc(pair[0]) + '</dt><dd>' + esc(pair[1]) + '</dd></div>';
    }).join('');
    return rows ? '<dl class="scan-facts">' + rows + '</dl>' : '';
  }

  function chipsHtml(chips) {
    var values = (chips || []).filter(Boolean);
    if (!values.length) return '';
    return '<div class="scan-chips">' + values.map(function (chip) {
      return '<span>' + esc(chip) + '</span>';
    }).join('') + '</div>';
  }

  function shipsHtml(ships) {
    if (!ships || !ships.length) return '';
    var rows = ships.map(function (ship) {
      var label = (ship.count ? ship.count + ' \u00d7 ' : '') +
        (ship.type ? ship.type + ' ' : '') + ship.ship;
      return '<div class="scan-ship">' +
        '<span class="scan-ship-label">' + esc(label) + '</span>' +
        (ship.damage ? '<span class="scan-ship-damage">deals ' + esc(ship.damage) + '</span>' : '') +
        '</div>';
    }).join('');
    return '<div class="scan-ships">' +
      '<h4><i class="fa-solid fa-ship" aria-hidden="true"></i> Ships &amp; damage</h4>' +
      rows + '</div>';
  }

  function blitzBlock(label, text, steps, emptyText) {
    var html = '<div class="scan-blitz"><h4><i class="fa-solid fa-bolt" aria-hidden="true"></i> ' + esc(label) + '</h4>';
    if (text) {
      html += '<p>' + esc(text) + '</p>';
    } else if (steps && steps.length) {
      html += '<ul>' + steps.map(function (step) {
        return '<li>' + esc(step) + '</li>';
      }).join('') + '</ul>';
    } else {
      html += '<p>' + esc(emptyText || 'No route notes for this one yet. The full guide has the walkthrough.') + '</p>';
    }
    html += '</div>';
    return html;
  }

  function missionView(result) {
    var candidate = result.candidate;
    var levels = candidate.levels || {};
    var level = result.level || (candidate.availableLevels || [])[0];
    var page = levels[level] || levels[String(level)] || '';
    var detail = candidate.detailsByLevel[level] || {};
    var info = detail.info || {};
    var faction = infoValue(info, 'Faction') || candidate.faction || '';
    var missionType = infoValue(info, 'Mission type') || 'Encounter';
    var spaceType = infoValue(info, 'Space type') || '';
    var blitz = infoValue(info, 'Blitz');
    var burnerBlitz = !!(window.RustyBlitzTags && window.RustyBlitzTags.hasPage(page));
    var steps = blitz ? [] : collectPocketSteps(detail.pockets, 3);
    if (!blitz && !steps.length && detail.tips) steps = [truncate(detail.tips, 250)];

    var metaParts = [];
    if (level) metaParts.push('Level ' + level);
    if (faction) metaParts.push(faction);
    if (missionType) metaParts.push(missionType);
    if (spaceType) metaParts.push(spaceType);

    return {
      title: candidate.name,
      meta: metaParts.join(' · '),
      chips: [
        level ? 'Level ' + level : '',
        missionType,
        spaceType,
        blitz ? 'Blitzable' : ''
      ],
      facts: [
        ['Faction', faction],
        ['Damage dealt', infoValue(info, 'Damage dealt')],
        ['Recommended damage', infoValue(info, 'Recommended damage dealing')],
        ['Web / scramble', infoValue(info, 'Web/Scramble')],
        ['Recommended ships', infoValue(info, 'Recommended ship classes')]
      ],
      blitzLabel: burnerBlitz ? 'Burner Blitz route' : (blitz ? 'Blitz' : 'Quick route'),
      blitzText: blitz,
      blitzSteps: steps,
      emptyText: 'No blitz notes for this mission yet. Open the full guide for the walkthrough.',
      copyText: blitz || (steps.length ? steps.join(' ') : ''),
      burnerBlitz: burnerBlitz,
      href: page ? '#missions/detail/' + encodeURIComponent(level) + '/' + encodeURIComponent(page) : '#missions',
      linkLabel: 'Open full mission guide',
      wikiHref: page ? wikiUrl(page) : '',
      levelLinks: levelLinks(candidate, level),
      versionLinks: missionVersionLinks(result)
    };
  }

  function burnerView(result) {
    var candidate = result.candidate;
    var entry = candidate.entry || {};
    var restrict = entry.type === 'Base' ? 'Battlecruiser' : 'Frigate';
    var best = formatDamage(entry.bestDamageToDeal);
    var resist = formatDamage(entry.damageToResist);
    var shipDamage = entry.shipDamage || {};
    var ships = extractBurnerShips(entry);
    var steps = [];

    if (!ships.length) {
      ships = Object.keys(shipDamage).map(function (ship) {
        return { count: 0, type: '', ship: ship, damage: formatDamage(shipDamage[ship]) };
      });
    }

    if (best) {
      steps.push('Deal ' + best + ' damage' + (resist ? ' and tank ' + resist : '') + '.');
    }
    if (!ships.length) {
      Object.keys(shipDamage).forEach(function (ship) {
        steps.push(ship + ' deals ' + formatDamage(shipDamage[ship]) + '.');
      });
    }
    extractBurnerTips(entry).forEach(function (tip) {
      steps.push(tip);
    });

    var metaParts = [entry.type || 'Anomic', restrict + ' only'];
    if (result.level) metaParts.unshift('Level ' + result.level);
    if (entry.faction) metaParts.push(entry.faction);

    return {
      title: candidate.name,
      meta: metaParts.join(' · '),
      chips: [
        result.level ? 'Level ' + result.level : '',
        entry.type || 'Anomic',
        entry.faction || '',
        restrict + ' only'
      ],
      facts: [
        ['Best damage', best],
        ['Damage to resist', resist],
        ['Ship restriction', restrict],
        ['Mission type', 'Encounter']
      ],
      ships: ships,
      blitzLabel: 'How to run it',
      blitzText: '',
      blitzSteps: steps,
      emptyText: 'Open the full burner guide for the room layout.',
      copyText: steps.join(' '),
      href: '#burners/detail/' + encodeURIComponent(entry.page || candidate.page),
      linkLabel: 'Open full burner guide',
      wikiHref: entry.page ? wikiUrl(entry.page) : '',
      levelLinks: ''
    };
  }

  function anomalyView(result) {
    var candidate = result.candidate;
    var entry = candidate.entry || {};
    var survival = candidate.survival;
    var uniwiki = candidate.uniwiki;
    var info = (uniwiki && uniwiki.info) || {};
    var survivalInfo = (survival && survival.info) || {};
    var faction = infoValue(info, 'Faction') || infoValue(survivalInfo, 'Faction') || entry.faction || '';
    var typeLabel = subtypeLabel(entry);
    var space = anomalySpace(entry);
    var rating = anomalyRating(entry);
    var best = formatDamage(infoValue(info, 'Best damage to deal') || infoValue(survivalInfo, 'Recommended Damage Dealing'));
    var resist = formatDamage(infoValue(info, 'Damage to resist') || infoValue(survivalInfo, 'Damage Dealt'));
    var ewar = infoValue(info, 'Web/Scramble') || infoValue(survivalInfo, 'Web/Scramble');
    var steps = collectPocketSteps((survival && survival.pockets) || (uniwiki && uniwiki.pockets), 3);

    return {
      title: candidate.name,
      meta: [rating, typeLabel, faction, space].filter(Boolean).join(' · '),
      chips: [rating, typeLabel, space, best ? best + ' damage' : ''],
      facts: [
        ['Faction', faction],
        ['Site type', typeLabel],
        ['Space', space],
        ['Best damage', best],
        ['Damage to resist', resist],
        ['EWAR', ewar]
      ],
      blitzLabel: 'Quick route',
      blitzText: '',
      blitzSteps: steps,
      emptyText: 'No route notes for this site yet. Open the full guide for spawn details.',
      copyText: steps.join(' '),
      href: '#anomalies/detail/' + encodeURIComponent(entry.page || candidate.page),
      linkLabel: 'Open full anomaly guide',
      wikiHref: entry.page ? wikiUrl(entry.page) : '',
      levelLinks: ''
    };
  }

  function viewFor(result) {
    if (result.kind === 'burner') return burnerView(result);
    if (result.kind === 'anomaly') return anomalyView(result);
    return missionView(result);
  }

  function renderTop(result) {
    var view = viewFor(result);
    var confidence = confidenceInfo(result.confidence);

    var html = '<article class="scan-match">';
    html += '<div class="scan-match-top">';
    html += '<div class="scan-match-badges">';
    if (view.burnerBlitz) {
      html += '<span class="scan-burner-blitz"><i class="fa-solid fa-bolt" aria-hidden="true"></i> Burner Blitz</span>';
    }
    html += '<span class="scan-kind scan-kind-' + esc(result.kind) + '">' + esc(kindLabel(result.kind)) + '</span>';
    html += '</div>';
    html += '<span class="scan-confidence ' + confidence.cls + '">' + esc(confidence.text) + '</span>';
    html += '</div>';
    html += '<h3 class="scan-match-title">' + esc(view.title) + '</h3>';
    html += '<p class="scan-match-meta">' + esc(view.meta) + '</p>';
    html += chipsHtml(view.chips);
    html += factsHtml(view.facts);
    html += shipsHtml(view.ships);
    html += blitzBlock(view.blitzLabel, view.blitzText, view.blitzSteps, view.emptyText);
    html += '<div class="scan-match-actions">';
    html += '<a class="sd-btn sd-btn-primary" href="' + esc(view.href) + '" data-scan-nav>' +
      esc(view.linkLabel) + ' <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>';
    if (view.copyText) {
      html += '<button type="button" class="sd-btn sd-btn-ghost" data-scan-copy>Copy ' +
        esc(view.blitzLabel.toLowerCase()) + '</button>';
    }
    if (view.wikiHref) {
      html += '<a class="sd-btn sd-btn-ghost" href="' + esc(view.wikiHref) +
        '" target="_blank" rel="noopener noreferrer">EVE Uni <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>';
    }
    html += '</div>';
    html += view.levelLinks || '';
    html += view.versionLinks || '';
    html += '</article>';
    return html;
  }

  function resultMeta(result) {
    var bits = [];
    if (result.kind === 'mission' && result.level) bits.push('Level ' + result.level);
    if (result.kind === 'burner' && result.level) bits.push('Level ' + result.level);
    if (result.faction) bits.push(result.faction);
    if (result.kind === 'anomaly' && result.candidate && result.candidate.entry) {
      bits.push(subtypeLabel(result.candidate.entry));
      bits.push(anomalySpace(result.candidate.entry));
    }
    return bits.join(' · ');
  }

  function renderAlternatives(results, activeIndex) {
    var others = [];
    var topScore = results.length ? results[0].score : 0;
    var minimumScore = mode === 'anomaly' ? 0 : topScore * 0.55;
    for (var i = 0; i < results.length; i++) {
      if (i === activeIndex) continue;
      if (results[i].score < minimumScore) continue;
      others.push({ result: results[i], index: i });
    }
    others = others.slice(0, 6);
    if (!others.length) return '';

    var html = '<div class="scan-alts"><h4>Other possible matches</h4>';
    others.forEach(function (item) {
      var result = item.result;
      html += '<button type="button" class="scan-alt" data-scan-result="' + item.index + '">';
      html += '<span class="scan-alt-kind scan-alt-kind-' + esc(result.kind) + '">' + esc(kindShort(result.kind)) + '</span>';
      html += '<span class="scan-alt-main"><strong>' + esc(result.name) + '</strong><small>' +
        esc(resultMeta(result)) + '</small></span>';
      html += '<span class="scan-alt-score">' + result.confidence + '%</span>';
      html += '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
      html += '</button>';
    });
    html += '</div>';
    return html;
  }

  function renderResults() {
    if (!els.results) return;
    if (!lastResults.length) {
      els.results.innerHTML = '<div class="scan-empty">' +
        '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>' +
        '<p><strong>No confident match.</strong> Try cropping to the mission title and objectives, or paste the journal text instead.</p>' +
        '</div>';
      return;
    }
    if (activeResult >= lastResults.length) activeResult = 0;
    els.results.innerHTML = renderTop(lastResults[activeResult]) +
      renderAlternatives(lastResults, activeResult);
  }

  function setStatus(message, spinning) {
    if (!els.status) return;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    if (!message) {
      els.status.style.display = 'none';
      els.status.innerHTML = '';
      return;
    }
    els.status.style.display = 'flex';
    els.status.innerHTML = (spinning ? '<span class="scan-spinner" aria-hidden="true"></span>' : '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>') +
      '<span>' + esc(message) + '</span>';
  }

  function clearStatusLater(delay) {
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      setStatus('', false);
    }, delay || 3500);
  }

  function updateCaptureControls() {
    var active = false;
    if (captureStream && captureStream.getVideoTracks) {
      var tracks = captureStream.getVideoTracks();
      for (var i = 0; i < tracks.length; i++) {
        if (tracks[i].readyState === 'live') {
          active = true;
          break;
        }
      }
    }
    if (els.changeClient) {
      els.changeClient.hidden = !active;
      els.changeClient.disabled = capturing;
    }
  }

  function stopCaptureStream() {
    var stream = captureStream;
    captureStream = null;
    if (stream) {
      stream.getTracks().forEach(function (track) {
        try { track.stop(); } catch (error) { /* ignore */ }
      });
    }
    updateCaptureControls();
  }

  function watchCaptureStream(stream) {
    if (!stream || !stream.getVideoTracks) return;
    stream.getVideoTracks().forEach(function (track) {
      track.addEventListener('ended', function () {
        if (captureStream !== stream) return;
        captureStream = null;
        updateCaptureControls();
        if (els.modal && els.modal.style.display !== 'none') {
          setStatus('Screen sharing stopped. The next capture will ask for a client window again.', false);
        }
      });
    });
  }

  function hasLiveCaptureStream() {
    if (!captureStream) return false;
    var tracks = captureStream.getVideoTracks ? captureStream.getVideoTracks() : [];
    for (var i = 0; i < tracks.length; i++) {
      if (tracks[i].readyState === 'live') return true;
    }
    stopCaptureStream();
    return false;
  }

  function setCaptureBusy(value) {
    if (els.capture) {
      els.capture.disabled = value;
      if (value) els.capture.setAttribute('aria-busy', 'true');
      else els.capture.removeAttribute('aria-busy');
    }
    if (els.changeClient) els.changeClient.disabled = value;
  }

  function finishCapture() {
    capturing = false;
    setCaptureBusy(false);
    updateCaptureControls();
  }

  function captureFrame(stream) {
    return new Promise(function (resolve, reject) {
      var video = document.createElement('video');
      var settled = false;
      var frameTimer = null;
      var timeout = window.setTimeout(function () {
        finish(new Error('The EVE client window did not send a picture. Try the capture again.'));
      }, 8000);

      function finish(error, file) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (frameTimer) window.clearTimeout(frameTimer);
        try { video.pause(); } catch (pauseError) { /* ignore */ }
        video.srcObject = null;
        if (video.parentNode) video.parentNode.removeChild(video);
        if (error) reject(error);
        else resolve(file);
      }

      function grabFrame() {
        if (settled) return;
        try {
          var width = video.videoWidth;
          var height = video.videoHeight;
          if (!width || !height) {
            finish(new Error('The captured window was empty. Pick the EVE client window and try again.'));
            return;
          }

          // Keep the capture a sensible size for fast OCR on 4K displays.
          var maxSide = 2600;
          var scale = Math.min(1, maxSide / Math.max(width, height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          var context = canvas.getContext('2d');
          context.drawImage(video, 0, 0, canvas.width, canvas.height);

          canvas.toBlob(function (blob) {
            if (!blob) {
              finish(new Error('Could not save the captured image.'));
              return;
            }
            var file = blob;
            try {
              file = new File([blob], 'eve-client-capture.png', { type: 'image/png' });
            } catch (fileError) { /* Blob is fine for the scanner */ }
            finish(null, file);
          }, 'image/png');
        } catch (error) {
          finish(error);
        }
      }

      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
      video.onerror = function () {
        finish(new Error('Could not read the captured window.'));
      };

      document.body.appendChild(video);
      video.srcObject = stream;

      var playPromise = video.play();
      Promise.resolve(playPromise).then(function () {
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(grabFrame);
        }
        // Some browsers never fire the frame callback; grab anyway.
        frameTimer = window.setTimeout(grabFrame, 400);
      }).catch(function (error) {
        finish(error);
      });
    });
  }

  function captureClient(forceNew) {
    if (capturing) return;
    if (busy) {
      setStatus('Still scanning the last screenshot. Try again in a moment.', true);
      return;
    }

    var reuse = !forceNew && hasLiveCaptureStream();
    if (!reuse && (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function')) {
      setStatus('One-click capture is not available in this browser. Use Choose screenshot or paste the journal text instead.', false);
      return;
    }

    capturing = true;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    setCaptureBusy(true);

    if (reuse) {
      setStatus('Capturing from the shared client window…', true);
      captureFrame(captureStream).then(function (file) {
        return processImage(file);
      }).catch(function (error) {
        if (!hasLiveCaptureStream()) {
          setStatus('The shared client stopped. Press Capture EVE client to choose a window again.', false);
        } else {
          setStatus('Could not capture the shared client: ' +
            (error && error.message ? error.message : String(error)) +
            ' You can try again or use Change client to pick another window.', false);
        }
      }).then(finishCapture);
      return;
    }

    setStatus(mode === 'anomaly'
      ? 'Pick the EVE client window and press Share. You only need to do this once; use Change client later to switch.'
      : 'Pick the EVE client window and press Share. You only need to do this once; use Change client later to switch.', true);

    navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 10, max: 30 } },
      audio: false
    }).then(function (stream) {
      stopCaptureStream();
      captureStream = stream;
      watchCaptureStream(stream);
      updateCaptureControls();
      setStatus(mode === 'anomaly' ? 'Client shared. Capturing the probe scanner…' : 'Client shared. Capturing the journal…', true);
      return captureFrame(stream).then(function (file) {
        return processImage(file);
      });
    }).catch(function (error) {
      var name = error && error.name;
      if (name === 'NotAllowedError' || name === 'AbortError') {
        setStatus('Capture cancelled. Press Capture EVE client again when the journal or Request Mission window is open.', false);
      } else if (name === 'NotFoundError') {
        setStatus('No capturable window was found. Use Choose screenshot or paste the journal text instead.', false);
      } else {
        setStatus('Could not capture the client: ' + (error && error.message ? error.message : String(error)) +
          ' You can use Choose screenshot instead.', false);
      }
    }).then(finishCapture);
  }

  function changeCaptureClient() {
    if (capturing) return;
    stopCaptureStream();
    captureClient(true);
  }

  function analyzeText(text) {
    var value = String(text || '').trim();
    if (!value) {
      setStatus('Paste some journal or probe scanner text first, or scan a screenshot.', false);
      return;
    }
    if (!index) {
      setStatus('Guide data is still loading. Try again in a moment.', false);
      return;
    }

    lastResults = window.RustyScanMatcher.match(index, value, {
      mode: mode,
      limit: 10
    });
    activeResult = 0;
    renderResults();

    if (!lastResults.length) {
      setStatus('No confident match found. The scanned text is in the box above so you can correct it.', false);
    } else {
      var result = lastResults[0];
      setStatus('Best match: ' + result.name + ' (' + result.confidence + '%).', false);
      clearStatusLater(4500);
      window.setTimeout(function () {
        if (els.results && els.modal && els.modal.style.display !== 'none') {
          els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 120);
    }
  }

  function clearScan() {
    capturing = false;
    setCaptureBusy(false);
    updateCaptureControls();
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = '';
    }
    if (els.preview) {
      els.preview.style.display = 'none';
      els.preview.removeAttribute('src');
    }
    if (els.text) els.text.value = '';
    if (els.results) els.results.innerHTML = '';
    if (els.raw) {
      els.raw.style.display = 'none';
      els.raw.open = false;
    }
    if (els.rawText) els.rawText.textContent = '';
    if (els.file) els.file.value = '';
    lastResults = [];
    activeResult = 0;
    setStatus('', false);
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
  }

  function updateModeCopy() {
    if (!els.kicker || !els.title) return;
    if (mode === 'anomaly') {
      els.kicker.textContent = 'Anomaly scanner';
      els.title.textContent = 'Scan your probe scanner';
      if (els.text) {
        els.text.placeholder = 'Paste probe scan results here, or type an anomaly name. Screenshots work too.';
      }
      if (els.dropHint) {
        els.dropHint.textContent = 'Capture the EVE client, drop a probe scanner screenshot here, or choose an image. Win+Shift+S then Ctrl+V also works.';
      }
      if (els.captureTip) {
        els.captureTip.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>' +
          '<span>In EVE, open your Probe Scanner, then press <strong>Capture EVE client</strong>. ' +
          'The first capture asks which window to share; after that the same client is reused. ' +
          'Use <strong>Change client</strong> to switch.</span>';
      }
    } else {
      els.kicker.textContent = 'Mission journal scanner';
      els.title.textContent = 'Scan your mission journal';
      if (els.text) {
        els.text.placeholder = 'Paste text from the journal here, or type the mission name. Screenshots work too.';
      }
      if (els.dropHint) {
        els.dropHint.textContent = 'Capture the EVE client, drop a mission journal screenshot here, or choose an image. Win+Shift+S then Ctrl+V also works.';
      }
      if (els.captureTip) {
        els.captureTip.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>' +
          '<span>In EVE, open your Mission Journal &mdash; or ask an agent and click <strong>Request Mission</strong> &mdash; ' +
          'then press <strong>Capture EVE client</strong>. The first capture asks which window to share; after that ' +
          'the same client is reused. Use <strong>Change client</strong> to switch.</span>';
      }
    }
  }

  function open(nextMode) {
    mode = nextMode === 'anomaly' ? 'anomaly' : 'mission';
    clearScan();
    updateModeCopy();
    if (els.modal) {
      els.modal.style.display = 'flex';
      els.modal.setAttribute('aria-hidden', 'false');
    }
    document.body.classList.add('scan-open');
    if (hasLiveCaptureStream()) {
      setStatus('Shared client ready. Press Capture EVE client to scan, or Change client to pick another window.', false);
    }
    window.setTimeout(function () {
      if (els.capture) els.capture.focus();
      else if (els.pick) els.pick.focus();
    }, 40);
  }

  function close() {
    if (!els.modal) return;
    // Keep the shared capture stream alive so the next open reuses the client.
    els.modal.style.display = 'none';
    els.modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('scan-open');
  }

  function ensureTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://unpkg.com/tesseract.js@5.1.0/dist/tesseract.min.js';
      script.onload = function () {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('OCR engine did not load.'));
      };
      script.onerror = function () {
        reject(new Error('Could not load the OCR engine.'));
      };
      document.head.appendChild(script);
    });
  }

  function getWorker(Tesseract) {
    if (scanWorker) return Promise.resolve(scanWorker);
    setStatus('Loading OCR engine (first run can take a few seconds)…', true);
    return Tesseract.createWorker('eng', 1, {
      logger: function (message) {
        if (!message) return;
        if (message.status === 'recognizing text') {
          setStatus('Reading the screenshot… ' + Math.round((message.progress || 0) * 100) + '%', true);
        } else if (message.status) {
          setStatus(message.status.charAt(0).toUpperCase() + message.status.slice(1) + '…', true);
        }
      }
    }).then(function (worker) {
      scanWorker = worker;
      return worker.setParameters({ preserve_interword_spaces: '1' }).catch(function () {
        return worker;
      }).then(function () {
        return worker;
      });
    });
  }

  function preprocessImage(file) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      var url = URL.createObjectURL(file);

      image.onload = function () {
        try {
          var scale = 1;
          if (image.width < 1500) scale = Math.min(2, 1800 / image.width);
          else if (image.width > 2200) scale = 2200 / image.width;

          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          var context = canvas.getContext('2d', { willReadFrequently: true });
          context.drawImage(image, 0, 0, canvas.width, canvas.height);

          var imageData = context.getImageData(0, 0, canvas.width, canvas.height);
          var pixels = imageData.data;

          // EVE's UI is light text on a dark background. Detect the overall
          // brightness, invert dark screenshots, then add a little contrast so
          // Tesseract gets dark text on a light page.
          var sampleTotal = 0;
          var sampleCount = 0;
          for (var sample = 0; sample < pixels.length; sample += 16) {
            sampleTotal += 0.299 * pixels[sample] + 0.587 * pixels[sample + 1] + 0.114 * pixels[sample + 2];
            sampleCount++;
          }
          var shouldInvert = sampleCount && (sampleTotal / sampleCount) < 140;

          for (var i = 0; i < pixels.length; i += 4) {
            var gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
            if (shouldInvert) gray = 255 - gray;
            gray = (gray - 128) * 1.28 + 128;
            if (gray < 0) gray = 0;
            else if (gray > 255) gray = 255;
            pixels[i] = pixels[i + 1] = pixels[i + 2] = gray;
          }

          context.putImageData(imageData, 0, 0);
          canvas.toBlob(function (blob) {
            URL.revokeObjectURL(url);
            if (blob) resolve(blob);
            else reject(new Error('Could not prepare that image.'));
          }, 'image/png');
        } catch (error) {
          URL.revokeObjectURL(url);
          reject(error);
        }
      };

      image.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image.'));
      };

      image.src = url;
    });
  }

  function processImage(file) {
    if (busy || !file) return;
    if (file.type && !/^image\//.test(file.type)) {
      setStatus('That file is not an image.', false);
      return;
    }

    busy = true;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    setStatus('Preparing screenshot…', true);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    if (els.preview) {
      els.preview.src = previewUrl;
      els.preview.style.display = 'block';
    }

    return preprocessImage(file)
      .then(function (processed) {
        return ensureTesseract().then(function (Tesseract) {
          return getWorker(Tesseract).then(function (worker) {
            setStatus('Reading the screenshot…', true);
            return worker.recognize(processed);
          });
        });
      })
      .then(function (result) {
        var text = (result && result.data && result.data.text) ? result.data.text.trim() : '';
        if (els.text) els.text.value = text;
        if (els.rawText) els.rawText.textContent = text;
        if (els.raw) els.raw.style.display = text ? 'block' : 'none';

        if (!text) {
          setStatus('No text found. Try a larger, clearer screenshot.', false);
          lastResults = [];
          renderResults();
          return;
        }

        setStatus('Matching screenshot text…', true);
        analyzeText(text);
      })
      .catch(function (error) {
        console.error('Journal scan failed:', error);
        setStatus('OCR failed: ' + (error && error.message ? error.message : String(error)) +
          ' You can paste the journal text instead.', false);
      })
      .then(function () {
        busy = false;
        if (els.file) els.file.value = '';
      });
  }

  function bindEvents() {
    Array.prototype.forEach.call(document.querySelectorAll('.scan-launch-btn'), function (button) {
      button.addEventListener('click', function () {
        open(button.getAttribute('data-scan-mode') || 'mission');
      });
    });

    if (els.modal) {
      Array.prototype.forEach.call(els.modal.querySelectorAll('[data-scan-close]'), function (button) {
        button.addEventListener('click', close);
      });
    }

    if (els.capture) {
      els.capture.addEventListener('click', function (event) {
        event.stopPropagation();
        captureClient();
      });
    }

    if (els.changeClient) {
      els.changeClient.addEventListener('click', function (event) {
        event.stopPropagation();
        changeCaptureClient();
      });
    }

    if (els.pick && els.file) {
      els.pick.addEventListener('click', function (event) {
        event.stopPropagation();
        els.file.click();
      });
      els.file.addEventListener('change', function () {
        if (els.file.files && els.file.files[0]) processImage(els.file.files[0]);
      });
    }

    if (els.drop && els.file) {
      els.drop.addEventListener('click', function (event) {
        if (event.target.closest('button')) return;
        els.file.click();
      });
      ['dragenter', 'dragover'].forEach(function (name) {
        els.drop.addEventListener(name, function (event) {
          event.preventDefault();
          els.drop.classList.add('dragover');
        });
      });
      ['dragleave', 'dragend'].forEach(function (name) {
        els.drop.addEventListener(name, function () {
          els.drop.classList.remove('dragover');
        });
      });
      els.drop.addEventListener('drop', function (event) {
        event.preventDefault();
        els.drop.classList.remove('dragover');
        var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) processImage(file);
      });
    }

    if (els.analyze) {
      els.analyze.addEventListener('click', function () {
        analyzeText(els.text ? els.text.value : '');
      });
    }

    if (els.clear) {
      els.clear.addEventListener('click', clearScan);
    }

    if (els.results) {
      els.results.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;

        var alt = target.closest('[data-scan-result]');
        if (alt) {
          var next = parseInt(alt.getAttribute('data-scan-result'), 10);
          if (!isNaN(next) && next >= 0 && next < lastResults.length) {
            activeResult = next;
            renderResults();
            els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }

        var copy = target.closest('[data-scan-copy]');
        if (copy) {
          var result = lastResults[activeResult];
          var view = result ? viewFor(result) : null;
          var text = view ? view.copyText : '';
          if (!text) return;
          var copyPromise = navigator.clipboard && navigator.clipboard.writeText
            ? navigator.clipboard.writeText(text)
            : Promise.reject(new Error('Clipboard unavailable'));
          copyPromise.then(function () {
            setStatus('Copied to clipboard.', false);
            clearStatusLater(2500);
          }).catch(function () {
            setStatus('Could not copy automatically. Select the blitz text above instead.', false);
            clearStatusLater(4000);
          });
          return;
        }

        var nav = target.closest('[data-scan-nav]');
        if (nav) {
          window.setTimeout(close, 0);
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.modal && els.modal.style.display !== 'none') {
        close();
      }
    });

    document.addEventListener('paste', function (event) {
      if (!els.modal || els.modal.style.display === 'none' || capturing) return;
      var items = (event.clipboardData && event.clipboardData.items) || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var file = items[i].getAsFile();
          if (file) {
            event.preventDefault();
            processImage(file);
          }
          return;
        }
      }
    });

    window.addEventListener('beforeunload', function () {
      stopCaptureStream();
      if (scanWorker) {
        try { scanWorker.terminate(); } catch (error) { /* ignore */ }
      }
    });
  }

  function init(options) {
    if (els.modal) return;
    data = options || {};
    if (!window.RustyScanMatcher) {
      console.error('Journal scanner: scan-matcher.js is missing.');
      return;
    }

    try {
      index = window.RustyScanMatcher.build(data);
    } catch (error) {
      console.error('Journal scanner: could not build search index.', error);
      index = null;
    }

    els.modal = $('scanModal');
    if (!els.modal) return;
    els.kicker = $('scanModeLabel');
    els.title = $('scanModalTitle');
    els.drop = $('scanDrop');
    els.dropHint = $('scanDropHint');
    els.capture = $('scanCaptureBtn');
    els.captureTip = $('scanCaptureTip');
    els.changeClient = $('scanChangeClientBtn');
    els.pick = $('scanPickBtn');
    els.file = $('scanFileInput');
    els.text = $('scanTextInput');
    els.analyze = $('scanAnalyzeBtn');
    els.clear = $('scanClearBtn');
    els.status = $('scanStatus');
    els.preview = $('scanPreview');
    els.results = $('scanResults');
    els.raw = $('scanRaw');
    els.rawText = $('scanRawText');

    bindEvents();
    updateCaptureControls();
  }

  window.JournalScan = {
    init: init,
    open: open,
    close: close
  };
}(window, document));
