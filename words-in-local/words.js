// Words in Local — EVE Online word dictionary for RustyBot.
//
// Four pools. Every entry is a single EVE-flavoured token, validated for
// exact match after normalisation (uppercase, strip everything but A-Z).
// Hull names are generated from the SDE-derived ship list used by
// ship-higher-lower (Rusty_Bot-main/ship-higher-lower/ships.js).
// Slang, modules and systems are hand-curated.
//
// The engine (app.js) only spell-checks words from this file — there is no
// general dictionary, so only real EVE terms count. That is the point.

(function (root) {
  'use strict';

  // --- Hull names (auto-generated from SDE, 4-12 letters, single token) ---
  var WIL_HULLS = [
    "Abaddon", "Absolution", "Adrestia", "Aeon", "Akoman", "Algos",
    "Alligator", "Amarr Shuttle", "Anathema", "Anhinga", "Anshar", "Apocalypse",
    "Apostle", "Apotheosis", "Arazu", "Arbitrator", "Archon", "Ares",
    "Armageddon", "Ashimmu", "Astarte", "Astero", "Atron", "Augoror",
    "Avalanche", "Avatar", "Azariel", "Babaroga", "Badger", "Bane",
    "Bantam", "Barghest", "Basilisk", "Bellicose", "Bestla", "Bestower",
    "Bhaalgorn", "Bifrost", "Blackbird", "Boobook", "Bowhead", "Breacher",
    "Broadsword", "Brutix", "Burst", "Bustard", "Buzzard", "Caedes",
    "Caiman", "Cambion", "Capsule", "Caracal", "Catalyst", "Celestis",
    "Cenotaph", "Cerberus", "Chameleon", "Charon", "Cheetah", "Chemosh",
    "Chimera", "Chremoas", "Claw", "Claymore", "Cobra", "Coercer",
    "Condor", "Confessor", "Corax", "Cormorant", "Covetor", "Crane",
    "Crow", "Crucifier", "Cruor", "Crusader", "Curse", "Cybele",
    "Cyclone", "Cynabal", "Dagon", "Damavik", "Damnation", "Daredevil",
    "Deacon", "Deimos", "Deluge", "Devoter", "Dominix", "Dragoon",
    "Drake", "Dramiel", "Draugur", "Drekavac", "Eagle", "Echelon",
    "Echo", "Endurance", "Enforcer", "Enyo", "Epithal", "Erebus",
    "Eris", "Etana", "Executioner", "Exequror", "Falcon", "Fenrir",
    "Ferox", "Fiend", "Flycatcher", "Freki", "Gaia", "Garmur",
    "Geri", "Gila", "Gnosis", "Gold Magnate", "Golem", "Goru's Shuttle",
    "Griffin", "Guardian", "Harbinger", "Harpy", "Hawk", "Hecate",
    "Helios", "Hematos", "Herald", "Heretic", "Heron", "Hoarder",
    "Hound", "Hubris", "Huginn", "Hulk", "Hurricane", "Hydra",
    "Hyena", "Hyperion", "Ibis", "Ikitursa", "Imicus", "Immolator",
    "Impairor", "Impel", "Incursus", "Inquisitor", "Ishkur", "Ishtar",
    "Iteron Mark V", "Jackdaw", "Jaguar", "Karura", "Keres", "Kestrel",
    "Khizriel", "Kikimora", "Kirin", "Kitsune", "Komodo", "Kronos",
    "Kryos", "Lachesis", "Laelaps", "Legion", "Leopard", "Leshak",
    "Leviathan", "Loggerhead", "Loki", "Machariel", "Mackinaw", "Maelstrom",
    "Magnate", "Magus", "Malediction", "Malice", "Maller", "Mamba",
    "Mammoth", "Manticore", "Marshal", "Mastodon", "Maulus", "Megathron",
    "Mekubal", "Merlin", "Miasmos", "Mimir", "Minokawa", "Molok",
    "Monitor", "Moracha", "Moros", "Muninn", "Myrmidon", "Naga",
    "Naglfar", "Navitas", "Nemesis", "Nereus", "Nergal", "Nestor",
    "Nidhoggur", "Nighthawk", "Nightmare", "Ninazu", "Noctis", "Nomad",
    "Obelisk", "Occator", "Odysseus", "Omen", "Oneiros", "Onyx",
    "Oracle", "Orca", "Orthrus", "Osprey", "Outrider", "Pacifier",
    "Paladin", "Panther", "Penitence", "Perseverance", "Phantasm", "Phobos",
    "Phoenix", "Pilgrim", "Pioneer", "Pontifex", "Porpoise", "Praxis",
    "Primae", "Probe", "Procurer", "Prophecy", "Prorator", "Prospect",
    "Proteus", "Providence", "Prowler", "Punisher", "Purifier", "Python",
    "Rabisu", "Ragnarok", "Raiju", "Rapier", "Raptor", "Rattlesnake",
    "Raven", "Reaper", "Redeemer", "Retribution", "Retriever", "Revelation",
    "Revenant", "Rhea", "Rifter", "Rodiva", "Rokh", "Rook",
    "Rorqual", "Rupture", "Sabre", "Sacrilege", "Salvation", "Sarathiel",
    "Scalpel", "Scimitar", "Scorpion", "Scythe", "Sentinel", "Shapash",
    "Sidewinder", "Sigil", "Simurgh", "Skiff", "Skua", "Skybreaker",
    "Slasher", "Sleipnir", "Squall", "Stabber", "Stiletto", "Stork",
    "Stormbringer", "Stratios", "Succubus", "Sunesis", "Svipul", "Taipan",
    "Talos", "Talwar", "Taranis", "Tayra", "Tempest", "Tengu",
    "Thalia", "Thanatos", "Tholos", "Thorax", "Thrasher", "Thunderchild",
    "Tiamat", "Tormentor", "Tornado", "Torrent", "Tristan", "Typhoon",
    "Vagabond", "Valravn", "Vangel", "Vanquisher", "Vargur", "Vedmak",
    "Vehement", "Velator", "Vendetta", "Vengeance", "Venture", "Vexor",
    "Viator", "Victor", "Vigil", "Vigilant", "Vindicator", "Violator",
    "Virtuoso", "Vulture", "Whiptail", "Widow", "Wolf", "Worm",
    "Wreathe", "Wyvern", "Ymir", "Zarmazd", "Zealot", "Zephyr",
    "Zirnitra",
  ];

  // --- EVE slang / jargon ---
  var WIL_SLANG = [
    "ISK", "ISKIES", "RAT", "RATS", "RATTING", "POD", "PODS", "PODDED",
    "GANK", "GANKS", "GANKED", "GANKING", "KOS", "REDS", "BLUES", "AWOX",
    "TACKLE", "TACKLER", "CLOAKY", "CLOAKS", "DSCAN", "BUBBLE", "BUBBLES",
    "TIDI", "SLOWDOWN", "ALPHA", "OMEGA", "BLOB", "BLOBS", "BAIT", "WARP",
    "WARPS",
    "PLEX", "PLEXES", "NEWBRO", "CAREBEAR", "KILLMAIL", "FINALBLAST",
    "FLEET", "FLEETS", "COMMS", "PING", "PINGS", "DOCTRINE", "DOCTRINES",
    "LOGI", "SUPER", "SUPERS", "DREAD", "DREADS", "CARRIER", "TITAN",
    "TITANS", "RORQ", "CAP", "CAPS", "BOOSH", "CYNOS", "CYNO",
    "BRIDGE", "SIEGE", "DOOMSDAY", "CAPSULEER", "NEWEDEN", "LOCAL",
    "CLONE", "CLONES", "SKIN", "SKINS", "INJECTOR", "INJECTORS",
    "NULLSEC", "LOWSEC", "HIGHSEC", "WHSPACE", "WORMHOLE", "WORMHOLES",
    "SIG", "SIGS", "SAFE", "SAFES", "NPSI", "PVP", "PVE",
    "SOV", "ENTOSIS", "TCU", "IHUB", "TIMER", "TIMERS", "ESS",
    "FOB", "INCURSION", "INCURSIONS", "FILAMENT", "FILAMENTS", "ABYSS",
    "ABYSSAL", "EXOTIC", "EXOTICS", "MAGNETAR", "PULSAR", "WOLFRAYET",
    "REDGIANT", "FIRESTORM", "TRIG", "TRIGLAVIAN", "DRIFTERS",
    "SLEEPER", "SLEEPERS", "CONCORD", "SUSPECT", "CRIMINAL", "FACTION",
    "MISSION", "MISSIONS", "BOUNTY", "BOUNTIES", "CRAB", "CRABS",
    "HUFF", "HUFFING", "MOON", "MOONS", "INDY", "MINER", "MINERS",
    "MINING", "ORE", "ORES", "TRIT", "PYERITE", "MEXALLON", "ISOC",
    "NOX", "ZYDRINE", "MEGACYTE", "MORPHITE", "ICE", "MERCOXIT",
    "PROBE", "PROBES", "SCAN", "SCANS", "HOTDROP", "HOTDROPS",
    "GATE", "GATES", "GATECAMP", "DICKSTAR", "SAFETY",
    "FITTING", "FIT", "FITS", "HEAT", "SKILL", "SKILLS",
    "RUSTY", "RUSTYBOT", "HAULER", "HULL", "HULLS",
    "FREIGHT", "FREIGHTER", "JUMPS", "CAMP", "CAMPS",
    "DED", "SANCTUM", "POS", "POCO", "POCOS", "CITADEL", "KEEPSTAR",
    "ANCHORING", "TOWER", "TOWERS", "DEGEN",
    "RAIDER", "RAIDERS", "PIRATE", "PIRATES", "BRAVE",
    "SHINY", "QUAFE", "HANGAR", "HANGARS",
    "DOCK", "DOCKED", "UNDOCK", "STARGATE", "CLOAK", "SPEEDTANK",
    "RANSOM", "MERC", "MERCS", "SCAM", "SCAMS", "COALITION",
    "ORBIT", "APPROACH", "SPIN", "BOOKMARK", "OVERVIEW", "TRIAGE"
  ];

  // --- Modules / fittings ---
  var WIL_MODS = [
    "WEB", "WEBS", "WEBIFIER", "WEBIFIERS", "SCRAM", "SCRAMS", "SCRAMBLER",
    "POINT", "POINTS", "LONGPOINT", "DISRUPTOR", "NOS", "NOSFERATU",
    "NEUTRALIZER", "MWD", "AFTERBURNER", "PROP", "NANO", "CLOAKING",
    "DAMP", "DAMPENER", "SENSOR", "RAILGUN", "RAILGUNS", "BLASTER",
    "BLASTERS", "AUTOCANNON", "ARTILLERY", "PULSE", "BEAM", "LASER",
    "LASERS", "HYBRID", "HYBRIDS", "MISSILE", "MISSILES", "ROCKET",
    "ROCKETS", "TORPEDO", "TORPS", "DRONE", "DRONES", "OGRE", "WASP",
    "FIGHTER", "FIGHTERS", "RIG", "RIGS", "SALVAGE", "SALVAGER",
    "TRACTOR", "SHIELD", "ARMOR", "PLATE", "PLATES", "BUFFER", "REPS",
    "RESISTS", "HARDENER", "HARDENERS", "MJD", "MICRO", "STAB", "STABS",
    "BATTERY", "BOOSTER", "BOOSTERS", "SYNTH", "LINKS", "PAINT",
    "PAINTERS", "SCRAMBLERS", "DISRUPTORS", "BEAMS", "REPPERS", "DEADSPACE"
  ];

  // --- Systems & regions ---
  var WIL_SYSTEMS = [
    "AETONIS", "AGGAR", "Ahbazon", "AMAMAKE", "AMARR", "ANOCHESIS",
    "Aridia", "Arzad", "ASAKAI", "ASHAB", "Aunenen", "AXAYE",
    "BLACKRISE", "BLEAKLANDS", "BOURYES", "Branch", "Cache", "CATCH",
    "DEKLEIN", "DELVE", "DERELIK", "DETORID", "Devoid", "DODIXIE",
    "DOMAIN", "ESOTERIA", "Essence", "EVERYSHORE", "Exordium", "EZZARA",
    "Fade", "Feythabolis", "FOUNTAIN", "Frarn", "GEMINATE", "Genesis",
    "GREATWILDS", "HEDGP", "HEIMATAR", "HEK", "Huola", "Immensea",
    "IMPASS", "INSMOTHER", "Isaziwa", "JITA", "Kador", "Khanid",
    "KIRJUUNE", "Lonetrek", "Luminaire", "Malpais", "Matar", "METROPOLIS",
    "MOLDENHEATH", "Nagamanen", "Nakugard", "NALVULA", "NASHI", "NMIVONA",
    "Oasa", "OMIST", "Osmeden", "Oursulaert", "PARAGONSOUL", "Pator",
    "PERIMETER", "PERIODBASIS", "PLACID", "Pochven", "Poinen", "PROVIDENCE",
    "PULEMBLA", "QUERIOUS", "RAVASYA", "RENS", "SAHTUL", "Sarpi",
    "SCALDINGPASS", "SHACHAL", "SINQLAISON", "Sobaseki", "SOLITUDE", "STAIN",
    "Syndicate", "TAMA", "TASHMURKON", "Tenal", "TENERIFIS", "THEFORGE",
    "THERA", "TIOLIRIN", "Todaki", "TRIBUTE", "Uedama", "VALE",
    "VENAL", "VERGEVENDOR", "Vlillirier", "WICKEDCREEK", "Yulai", "ZEHERS",
  ];

  var WIL_POOLS = {
    slang: { label: 'EVE Slang', words: WIL_SLANG },
    hulls: { label: 'Hull Names', words: WIL_HULLS },
    mods: { label: 'Modules', words: WIL_MODS },
    systems: { label: 'Systems & Regions', words: WIL_SYSTEMS }
  };

  // Iconic, instantly-recognisable terms. The difficulty ramp biases the
  // level anchors towards these for the first few levels ("easy words first").
  var WIL_COMMON = [
    "ISK", "ISKIES", "RAT", "RATS", "POD", "PODS", "PODDED", "GANK", "GANKED",
    "TACKLE", "CLOAK", "CLOAKY", "DSCAN", "BUBBLE", "PLEX", "WARP", "WARPS",
    "JUMPS", "LOCAL", "FLEET", "COMMS", "PING", "CAP", "CAPS", "LOGI", "SOV",
    "TIMER", "TIMERS", "PVP", "PVE", "ORE", "ORES", "MINING", "MINER", "PROBE",
    "SCAN", "HEAT", "FIT", "FITS", "HULL", "RANSOM", "MERC", "MERCS", "SCAM",
    "KILLMAIL", "CAPSULEER", "NEWEDEN", "WORMHOLE", "SAFE", "GATE", "GATES",
    "CAMP", "BAIT", "BLOB", "ALPHA", "OMEGA", "TIDI", "NULLSEC", "HIGHSEC",
    "LOWSEC", "DOCK", "UNDOCK", "CLONE", "SKIN", "INDY", "HAULER", "MOON",
    "HUFF", "CRAB", "ICE", "BOUNTY", "MISSION", "SUSPECT", "COALITION",
    "SHINY", "ORBIT", "APPROACH", "SPIN", "BOOKMARK",
    "RIFTER", "TRISTAN", "ATRON", "MERLIN", "KESTREL", "INCURSUS", "PUNISHER",
    "EXECUTIONER", "TORMENTOR", "BREACHER", "SLASHER", "VELOTOR", "HERON",
    "CONDOR", "GRIFFIN", "MAULUS", "CATALYST", "CORMORANT", "THRASHER",
    "STABBER", "MOA", "CARACAL", "VEXOR", "THORAX", "MALLER", "OMEN", "FEROX",
    "RUPTURE", "HURRICANE", "CYCLONE", "PROPHECY", "COERCER", "DRAKE", "RAVEN",
    "SCORPION", "MEGATHRON", "APOCALYPSE", "ARMAGEDDON", "DOMINIX", "TEMPEST",
    "MAELSTROM", "TYPHOON", "HYPERION", "ABADDON", "ROKH", "ISHTAR", "ASTERO",
    "STRATIOS", "TENGU", "LOKI", "PROTEUS", "LEGION", "RORQUAL", "NIGHTMARE",
    "MACHARIEL", "VINDICATOR", "PALADIN", "KRONOS", "VARGUR", "CAPSULE",
    "VENTURE", "ORCA", "NOCTIS", "BADGER", "BURST", "ARES", "CRUSADER",
    "WOLF", "MAGNATE", "DRAMIEL", "DAREDEVIL", "WORM",
    "WEB", "WEBS", "SCRAM", "POINT", "NOS", "MWD", "RIG", "RIGS", "ARMOR",
    "SHIELD", "PLATE", "PLATES", "LASER", "BLASTER", "RAILGUN", "MISSILE",
    "MISSILES", "ROCKET", "ROCKETS", "DRONE", "DRONES", "REPS", "STAB",
    "STABS", "BATTERY", "LINKS", "PAINT", "TORPS", "TRACTOR", "SALVAGE",
    "BUFFER", "NANO", "MICRO", "BOOSTER", "BEAM", "PULSE", "HYBRID",
    "JITA", "AMARR", "RENS", "HEK", "DODIXIE", "PERIMETER", "ASHAB", "DOMAIN",
    "THEFORGE", "HEIMATAR", "METROPOLIS", "FOUNTAIN", "DELVE", "CATCH",
    "VENAL", "TRIBUTE", "VALE", "PROVIDENCE", "AMAMAKE", "TAMA", "EZZARA",
    "SOLITUDE", "PLACID", "AGGAR"
  ];

  var WIL_POOL_KEYS = ['slang', 'hulls', 'mods', 'systems'];

  // Normalise any raw text to a candidate word: uppercase, A-Z only.
  function normalize(text) {
    return String(text || '').toUpperCase().replace(/[^A-Z]/g, '');
  }

  // Letter multiset as an object {A: n, ...}
  function letterCounts(word) {
    var counts = {};
    for (var i = 0; i < word.length; i++) {
      var ch = word.charAt(i);
      counts[ch] = (counts[ch] || 0) + 1;
    }
    return counts;
  }

  // Build the lookup structures. activePools = array of pool keys; when
  // omitted, all pools are active. Entries are marked `common` when they
  // appear in the iconic-words list (difficulty ramp uses this).
  function buildDictionary(activePools) {
    var poolKeys = Array.isArray(activePools) && activePools.length
      ? activePools.filter(function (k) { return WIL_POOLS[k]; })
      : WIL_POOL_KEYS.slice();
    var commonSet = {};
    WIL_COMMON.forEach(function (raw) { commonSet[normalize(raw)] = true; });
    var words = [];
    var seen = {};
    var perPool = {};
    poolKeys.forEach(function (key) {
      perPool[key] = [];
      WIL_POOLS[key].words.forEach(function (raw) {
        var w = normalize(raw);
        if (w.length < 3 || seen[w]) return;
        seen[w] = true;
        var entry = { w: w, len: w.length, cat: key, common: !!commonSet[w], counts: letterCounts(w) };
        words.push(entry);
        perPool[key].push(entry);
      });
    });
    return {
      poolKeys: poolKeys,
      words: words,
      perPool: perPool,
      byWord: seen,
      has: function (word) { return !!this.byWord[normalize(word)]; },
      get: function (word) {
        var n = normalize(word);
        for (var i = 0; i < this.words.length; i++) {
          if (this.words[i].w === n) return this.words[i];
        }
        return null;
      }
    };
  }

  root.WILWords = {
    POOLS: WIL_POOLS,
    POOL_KEYS: WIL_POOL_KEYS,
    normalize: normalize,
    letterCounts: letterCounts,
    buildDictionary: buildDictionary
  };
})(typeof window !== 'undefined' ? window : globalThis);
