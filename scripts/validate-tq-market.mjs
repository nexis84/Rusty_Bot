#!/usr/bin/env node
/* Validate that generated market data only contains Tranquility-visible items.
 *
 * Run after build-ship-pages.mjs:
 *   node scripts/validate-tq-market.mjs
 *
 * Exits non-zero when a Serenity-only or hidden item leaks back into the
 * market database, ship -> skin map, ship tree data, or MarketTree.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SDE = path.join(ROOT, 'sde');

const SERENITY_NAME = /serenity/i;
const SERENITY_DESC = /only designed for and available on serenity/i;

async function* jsonl(file) {
  const rl = readline.createInterface({
    input: fs.createReadStream(file, { encoding: 'utf8' }),
    crlfDelay: Infinity
  });
  for await (const line of rl) {
    const text = line.trim();
    if (text) yield JSON.parse(text);
  }
}

async function loadJsonl(file) {
  const map = new Map();
  for await (const row of jsonl(path.join(SDE, file))) map.set(row._key, row);
  return map;
}

function loadMarket() {
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'market', 'items_database.js'), 'utf8') +
      '\n;globalThis.__value = AllMarketItems;',
    context
  );
  return context.__value;
}

function loadSkinShips() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'market', 'skin-ships.js'), 'utf8'),
    context
  );
  return context.window.SkinShips || {};
}

function loadMarketTree() {
  const context = { module: { exports: {} } };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'market', 'market', 'market_tree.js'), 'utf8') +
      '\n;globalThis.__value = MarketTree;',
    context
  );
  return context.__value;
}

function collectTreeItems(tree) {
  const out = [];
  const walk = (node, top) => {
    if (!node) return;
    if (Array.isArray(node.items)) {
      for (const item of node.items) out.push({ id: Number(item.id), top });
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child, top);
    }
  };
  for (const [key, category] of Object.entries(tree || {})) walk(category, key);
  return out;
}

async function main() {
  const licenses = await loadJsonl('skinLicenses.jsonl');
  const skins = await loadJsonl('skins.jsonl');
  const market = loadMarket();
  const skinShips = loadSkinShips();
  const shipTree = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'shiptree', 'data', 'skins.json'), 'utf8')
  );
  const marketTree = loadMarketTree();

  const dbItems = new Map();
  for (const category of Object.values(market || {})) {
    for (const item of category.items || []) {
      if (!dbItems.has(item.id)) dbItems.set(item.id, item);
    }
  }

  const shipSkinIds = new Set();
  for (const list of Object.values(skinShips)) {
    for (const id of list) shipSkinIds.add(Number(id));
  }

  const treeSkinIds = new Set();
  for (const list of Object.values(shipTree.ships || {})) {
    for (const skin of list) treeSkinIds.add(Number(skin.id));
  }

  const marketTreeItems = collectTreeItems(marketTree);
  const treeIds = new Set(marketTreeItems.map(item => item.id));

  const allIds = new Set([
    ...dbItems.keys(),
    ...shipSkinIds,
    ...treeSkinIds,
    ...treeIds
  ]);

  const types = new Map();
  for await (const type of jsonl(path.join(SDE, 'types.jsonl'))) {
    if (allIds.has(type._key)) {
      types.set(type._key, {
        name: (type.name || {}).en || '',
        description: (type.description || {}).en || ''
      });
    }
  }

    const violations = [];
    const excluded = new Set();
    const skinFlag = (id) => {
      const license = licenses.get(id);
      if (!license) return null;
      const skin = skins.get(license.skinID);
      return Boolean(skin && skin.visibleTranquility === true);
    };
    const isExcluded = (id) => {
      const visible = skinFlag(id);
      if (visible !== null) return !visible;

      const type = types.get(id);
      if (!type) return false;
      return SERENITY_NAME.test(type.name) || SERENITY_DESC.test(type.description);
    };

    for (const id of allIds) {
      if (isExcluded(id)) excluded.add(id);
    }

    // 1. The shared market DB must not contain filtered items.
    for (const [id, item] of dbItems) {
      if (excluded.has(id)) {
        violations.push(`DB contains excluded item ${id}: ${item.name}`);
      }
    }

    // 2. Every skin in the market ship map must be TQ-visible.
    for (const id of shipSkinIds) {
      const visible = skinFlag(id);
      if (visible === null) {
        violations.push(`skin-ships.js contains ${id} without a SKIN licence`);
      } else if (!visible) {
        violations.push(`skin-ships.js contains non-TQ SKIN ${id}`);
      }
    }

    // 3. Every skin in the ship tree must be TQ-visible.
    for (const id of treeSkinIds) {
      const visible = skinFlag(id);
      if (visible === null) {
        violations.push(`shiptree skins contain ${id} without a SKIN licence`);
      } else if (!visible) {
        violations.push(`shiptree skins contain non-TQ SKIN ${id}`);
      }
    }

    // 4. MarketTree may lag the curated DB, but anything absent from the DB
    //    must be intentionally filtered (the runtime tree filter hides it).
    const hiddenByRuntimeFilter = new Set();
    for (const { id, top } of marketTreeItems) {
      if (dbItems.has(id)) continue;
      if (excluded.has(id)) {
        hiddenByRuntimeFilter.add(id);
      } else {
        violations.push(`MarketTree item ${id} (${top}) is missing from the DB`);
      }
    }

    // 5. No non-SKIN item may remain with a Serenity name/description.
    for (const [id, item] of dbItems) {
      const type = types.get(id);
      if (!type) continue;
      if (skinFlag(id) === null &&
          (SERENITY_NAME.test(type.name) || SERENITY_DESC.test(type.description))) {
        violations.push(`DB still contains Serenity-only item ${id}: ${item.name}`);
      }
    }

    console.log(`market DB items:      ${dbItems.size}`);
    console.log(`market SKINs:         ${(market.skins?.items || []).length}`);
    console.log(`skin-ships SKINs:     ${shipSkinIds.size}`);
    console.log(`ship-tree SKINs:      ${treeSkinIds.size}`);
    console.log(`MarketTree items:     ${treeIds.size}`);
    console.log(`filtered at runtime:  ${hiddenByRuntimeFilter.size}`);
    console.log(`excluded from DB:     ${excluded.size}`);

    if (violations.length) {
      console.error(`\nFAILED: ${violations.length} Tranquility-safety violation(s)`);
      for (const violation of violations.slice(0, 40)) console.error(`  - ${violation}`);
      if (violations.length > 40) {
        console.error(`  ... and ${violations.length - 40} more`);
      }
      process.exitCode = 1;
    } else {
      console.log('\nOK: market data is Tranquility-only');
    }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
