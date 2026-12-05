/*
 * RustyBot Guides - curated "Burner Blitz" mission tags.
 *
 * These are the level 4 mission pages with a known fast blitz route. Page
 * names match data/missions.json; mission names match data/missions-index.json.
 * Kept separately from the scraped data so guide refreshes do not lose them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RustyBlitzTags = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAG = 'Burner Blitz';

  var PAGES = [
    // Recon 1 of 3 (all faction variants)
    'Recon4an', 'Recon4br', 'Recon4gu', 'Recon4sa', 'Recon4se',
    // Recon 2-3 of 3
    'Recon4',
    // Dread Pirate Scarlet
    'DreadPirateScarlet4',
    // Pirate Invasion (level 4 variants with blitz routes)
    'PirateInvasion4an', 'PirateInvasion4sa',
    // The Assault
    'Assault4gu', 'Assault4mi', 'Assault4se',
    // Stop the Thief
    'StoptheThief4',
    // Cargo Delivery (level 4 variants)
    'CargoDelivery4br', 'CargoDelivery4sa', 'CargoDelivery4se',
    // Right Hand of Zazzmatazz
    'RightHandofZazzmatazz4',
    // The Rogue Slave Trader (1 of 2) and Downing The Slavers (2 of 2)
    'RogueSlaveTrader4'
  ];

  var MISSIONS = [
    'Recon (1 of 3)',
    'Recon (2-3 of 3)',
    'Dread Pirate Scarlet',
    'Pirate Invasion',
    'The Assault',
    'Stop the Thief',
    'Cargo Delivery',
    'The Right Hand of Zazzmatazz',
    'Rogue Slave Trader, The (1 of 2)',
    'Downing The Slavers (2 of 2)'
  ];

  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(/[\u2018\u2019]/g, "'")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var pageLookup = Object.create(null);
  PAGES.forEach(function (page) {
    pageLookup[page] = true;
  });

  var missionLookup = Object.create(null);
  MISSIONS.forEach(function (name) {
    missionLookup[normalize(name)] = true;
  });

  function hasPage(page) {
    return !!(page && pageLookup[page]);
  }

  function hasMission(name) {
    return !!missionLookup[normalize(name)];
  }

  function hasMissionDetails(mission) {
    if (!mission || !mission.levels) return false;
    return Object.keys(mission.levels).some(function (level) {
      return hasPage(mission.levels[level]);
    });
  }

  return {
    tag: TAG,
    hasPage: hasPage,
    hasMission: hasMission,
    hasMissionDetails: hasMissionDetails,
    pages: PAGES.slice()
  };
}));
