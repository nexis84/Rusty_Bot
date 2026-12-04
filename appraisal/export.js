// RustyAppraisal exports: XML and plain-text downloads for the appraisal,
// mining refinery and loot recycle result views.
//
// Everything is generated in the browser from the data already held by each
// tool, so no API or server work is required. Exports always include every
// price column, even when the results table is filtered to Buy only or Sell
// only.

(function () {
    'use strict';

    const SOURCE_URL = 'https://www.rustybot.co.uk/appraisal/';

    const HUB_FALLBACK = {
        all: 'All Trade Hubs',
        '10000002': 'Jita (The Forge)',
        '10000043': 'Amarr (Domain)',
        '10000032': 'Dodixie (Sinq Laison)',
        '10000042': 'Hek (Metropolis)',
        '10000030': 'Rens (Heimatar)',
        '10000009': 'C-J6MT (Catch)'
    };

    const MODE_LABELS = { buy: 'Buy', sell: 'Sell', split: 'Split' };

    function el(id) {
        return document.getElementById(id);
    }

    function notify(text, type) {
        if (typeof showMessage === 'function') showMessage(text, type);
    }

    function finiteOrNull(value) {
        if (value === null || value === undefined || value === '') return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function finiteOrZero(value) {
        return finiteOrNull(value) ?? 0;
    }

    function textNumber(value, digits = 2) {
        const number = finiteOrNull(value);
        if (number === null) return '—';
        return number.toLocaleString('en-US', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
        });
    }

    function textInteger(value) {
        const number = finiteOrNull(value);
        if (number === null) return '—';
        return Math.trunc(number).toLocaleString('en-US');
    }

    function plainNumber(value, digits = 2) {
        const number = finiteOrNull(value);
        if (number === null) return '';
        return number.toFixed(digits);
    }

    function plainInteger(value) {
        const number = finiteOrNull(value);
        if (number === null) return '';
        return String(Math.trunc(number));
    }

    function plainDecimal(value) {
        const number = finiteOrNull(value);
        if (number === null) return '';
        return String(parseFloat(number.toFixed(2)));
    }

    function percentText(value) {
        const number = finiteOrNull(value);
        if (number === null) return '—';
        return `${number.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
    }

    function percentPlain(value) {
        const number = finiteOrNull(value);
        if (number === null) return '0';
        return String(parseFloat(number.toFixed(2)));
    }

    function escapeXml(value) {
        return String(value ?? '')
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function pushNumber(lines, tag, value, indent, digits = 2) {
        const text = plainNumber(value, digits);
        if (text === '') return;
        lines.push(`${' '.repeat(indent)}<${tag}>${text}</${tag}>`);
    }

    function pushInteger(lines, tag, value, indent) {
        const text = plainInteger(value);
        if (text === '') return;
        lines.push(`${' '.repeat(indent)}<${tag}>${text}</${tag}>`);
    }

    function utcText(iso) {
        const date = iso ? new Date(iso) : new Date();
        if (Number.isNaN(date.getTime())) return String(iso || '');
        const pad = (number) => String(number).padStart(2, '0');
        return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
            `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
    }

    function dateStamp(iso) {
        const date = iso ? new Date(iso) : new Date();
        if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
        return date.toISOString().slice(0, 10);
    }

    function hubLabel(selectId, region) {
        const id = String(region ?? 'all');
        if (HUB_FALLBACK[id]) return HUB_FALLBACK[id];

        const select = el(selectId);
        if (select) {
            for (const option of select.options) {
                if (option.value === id) return option.textContent.trim();
            }
        }
        return id ? `Region ${id}` : 'All Trade Hubs';
    }

    function hubSlug(region) {
        const id = String(region ?? 'all');
        const label = HUB_FALLBACK[id] || id;
        return label
            .replace(/\(.*?\)/g, '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'results';
    }

    function filenameBase(prefix, region, iso) {
        return `${prefix}-${hubSlug(region)}-${dateStamp(iso)}`;
    }

    function downloadFile(filename, content, mime) {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        setTimeout(() => {
            URL.revokeObjectURL(url);
            anchor.remove();
        }, 1500);
    }

    function heading(lines, text, character = '=') {
        lines.push(text);
        lines.push(character.repeat(Math.max(8, text.length)));
    }

    function renderTextTable(headers, rows, aligns) {
        const widths = headers.map((header, index) => Math.max(
            String(header).length,
            ...rows.map((row) => String(row[index] ?? '').length)
        ));

        const formatRow = (cells) => cells.map((cell, index) => {
            const text = String(cell ?? '');
            return aligns && aligns[index] === 'right'
                ? text.padStart(widths[index])
                : text.padEnd(widths[index]);
        }).join('  ').replace(/\s+$/, '');

        return [
            formatRow(headers),
            widths.map((width) => '-'.repeat(width)).join('  '),
            ...rows.map(formatRow)
        ].join('\r\n');
    }

    function priceCell(value, hub) {
        const number = finiteOrNull(value);
        if (number === null) return '—';
        return hub ? `${textNumber(number)} (${hub})` : textNumber(number);
    }

    function finishText(lines) {
        return lines.join('\r\n').replace(/\r\n+$/, '\r\n');
    }

    // ---------------------------------------------------------------------
    // Item Appraisal
    // ---------------------------------------------------------------------

    function collectAppraisal() {
        const rows = Array.isArray(window.__appraisalRows) ? window.__appraisalRows : [];
        const unmatched = Array.isArray(window.__appraisalUnmatched) ? window.__appraisalUnmatched : [];
        if (!rows.length && !unmatched.length) return null;

        const region = window.__appraisalRegion ||
            (el('hubSelect') ? el('hubSelect').value : 'all');
        const rate = typeof getRate === 'function' ? getRate() : 100;
        const mode = typeof getActiveValueMode === 'function' ? getActiveValueMode() : 'buy';
        const totals = window.__appraisalTotals || { buyTotal: 0, sellTotal: 0, splitTotal: 0 };
        const multiplier = rate / 100;
        const displayedRows = typeof getSortedRows === 'function' ? getSortedRows(rows) : rows;

        const items = displayedRows.map((row) => {
            const quantity = finiteOrZero(row.qty);
            const buy = finiteOrNull(row.buy);
            const sell = finiteOrNull(row.sell);
            const split = finiteOrNull(row.split);
            return {
                typeId: row.id,
                name: row.name || `Type ${row.id}`,
                quantity,
                bestBuy: buy,
                bestSell: sell,
                split,
                buyTotal: buy === null ? null : quantity * buy,
                sellTotal: sell === null ? null : quantity * sell,
                splitTotal: split === null ? null : quantity * split,
                buyHub: row.buyHub || null,
                sellHub: row.sellHub || null
            };
        });

        const rawTotals = {
            buy: finiteOrZero(totals.buyTotal),
            sell: finiteOrZero(totals.sellTotal),
            split: finiteOrZero(totals.splitTotal)
        };

        return {
            generatedIso: new Date().toISOString(),
            region,
            hubLabel: hubLabel('hubSelect', region),
            rate,
            mode,
            allHubs: region === 'all',
            items,
            totals: rawTotals,
            adjusted: {
                buy: rawTotals.buy * multiplier,
                sell: rawTotals.sell * multiplier,
                split: rawTotals.split * multiplier
            },
            unmatched: unmatched.map((row) => ({
                raw: row.raw || '',
                quantity: finiteOrZero(row.qty) || 1,
                suggestion: row.suggest || null
            }))
        };
    }

    function buildAppraisalXml(data) {
        const lines = [];
        lines.push('<?xml version="1.0" encoding="UTF-8"?>');
        lines.push(`<rustyAppraisal version="1.0" generated="${escapeXml(data.generatedIso)}" currency="ISK" source="${escapeXml(SOURCE_URL)}">`);
        lines.push('  <parameters>');
        lines.push(`    <tradeHub regionId="${escapeXml(data.region)}">${escapeXml(data.hubLabel)}</tradeHub>`);
        lines.push(`    <ratePercent>${percentPlain(data.rate)}</ratePercent>`);
        lines.push(`    <valueBasis>${escapeXml(data.mode)}</valueBasis>`);
        lines.push('  </parameters>');

        lines.push(`  <items count="${data.items.length}">`);
        for (const item of data.items) {
            const attributes = [
                `typeId="${escapeXml(item.typeId)}"`,
                `name="${escapeXml(item.name)}"`,
                `quantity="${plainInteger(item.quantity)}"`
            ];
            if (data.allHubs && item.buyHub) attributes.push(`buyHub="${escapeXml(item.buyHub)}"`);
            if (data.allHubs && item.sellHub) attributes.push(`sellHub="${escapeXml(item.sellHub)}"`);

            lines.push(`    <item ${attributes.join(' ')}>`);
            pushNumber(lines, 'bestBuy', item.bestBuy, 6);
            pushNumber(lines, 'bestSell', item.bestSell, 6);
            pushNumber(lines, 'split', item.split, 6);
            pushNumber(lines, 'buyTotal', item.buyTotal, 6);
            pushNumber(lines, 'sellTotal', item.sellTotal, 6);
            pushNumber(lines, 'splitTotal', item.splitTotal, 6);
            lines.push('    </item>');
        }
        lines.push('  </items>');

        lines.push('  <totals>');
        pushNumber(lines, 'buy', data.totals.buy, 4);
        pushNumber(lines, 'sell', data.totals.sell, 4);
        pushNumber(lines, 'split', data.totals.split, 4);
        lines.push('  </totals>');

        lines.push(`  <adjustedTotals ratePercent="${percentPlain(data.rate)}">`);
        pushNumber(lines, 'buy', data.adjusted.buy, 4);
        pushNumber(lines, 'sell', data.adjusted.sell, 4);
        pushNumber(lines, 'split', data.adjusted.split, 4);
        lines.push('  </adjustedTotals>');

        if (!data.unmatched.length) {
            lines.push('  <unmatched count="0"/>');
        } else {
            lines.push(`  <unmatched count="${data.unmatched.length}">`);
            for (const row of data.unmatched) {
                const attributes = [
                    `raw="${escapeXml(row.raw)}"`,
                    `quantity="${plainInteger(row.quantity)}"`
                ];
                if (row.suggestion) attributes.push(`suggestion="${escapeXml(row.suggestion)}"`);
                lines.push(`    <item ${attributes.join(' ')}/>`);
            }
            lines.push('  </unmatched>');
        }

        lines.push('</rustyAppraisal>');
        return lines.join('\n') + '\n';
    }

    function buildAppraisalTxt(data) {
        const lines = [];
        heading(lines, 'RUSTYAPPRAISAL - EVE ONLINE ITEM APPRAISAL');
        lines.push(`Generated : ${utcText(data.generatedIso)}`);
        lines.push(`Source    : ${SOURCE_URL}`);
        lines.push(`Trade hub : ${data.hubLabel}`);
        lines.push(`Rate      : ${percentText(data.rate)}`);
        lines.push(`Value view: ${MODE_LABELS[data.mode] || data.mode}`);
        lines.push('');

        heading(lines, 'ITEMS', '-');
        if (data.items.length) {
            const rows = data.items.map((item) => [
                item.name,
                textInteger(item.quantity),
                priceCell(item.bestBuy, data.allHubs ? item.buyHub : null),
                priceCell(item.bestSell, data.allHubs ? item.sellHub : null),
                priceCell(item.split),
                priceCell(item.buyTotal),
                priceCell(item.sellTotal),
                priceCell(item.splitTotal)
            ]);
            lines.push(renderTextTable(
                ['Item', 'Qty', 'Best Buy', 'Best Sell', 'Split', 'Total Buy', 'Total Sell', 'Total Split'],
                rows,
                ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right']
            ));
        } else {
            lines.push('(no priced items)');
        }
        lines.push('');

        heading(lines, 'TOTALS (raw prices)', '-');
        lines.push(`Buy   : ${textNumber(data.totals.buy)} ISK`);
        lines.push(`Sell  : ${textNumber(data.totals.sell)} ISK`);
        lines.push(`Split : ${textNumber(data.totals.split)} ISK`);
        lines.push('');

        heading(lines, `TOTALS AFTER ${percentText(data.rate)} RATE`, '-');
        lines.push(`Buy   : ${textNumber(data.adjusted.buy)} ISK`);
        lines.push(`Sell  : ${textNumber(data.adjusted.sell)} ISK`);
        lines.push(`Split : ${textNumber(data.adjusted.split)} ISK`);

        if (data.unmatched.length) {
            lines.push('');
            heading(lines, 'UNMATCHED ITEMS', '-');
            for (const row of data.unmatched) {
                const quantity = row.quantity > 1 ? ` x ${textInteger(row.quantity)}` : '';
                const suggestion = row.suggestion ? ` (did you mean ${row.suggestion}?)` : '';
                lines.push(`- ${row.raw}${quantity}${suggestion}`);
            }
        }

        return finishText(lines);
    }

    // ---------------------------------------------------------------------
    // Mining Refinery
    // ---------------------------------------------------------------------

    function collectMining() {
        const snapshot = window.__miningExportSnapshot;
        if (!snapshot || !Array.isArray(snapshot.minerals)) return null;
        return {
            ...snapshot,
            hubLabel: snapshot.hubLabel || hubLabel('miningHubSelect', snapshot.region)
        };
    }

    function buildMiningXml(data) {
        const lines = [];
        lines.push('<?xml version="1.0" encoding="UTF-8"?>');
        lines.push(`<rustyMining version="1.0" generated="${escapeXml(data.generatedIso)}" currency="ISK" source="${escapeXml(SOURCE_URL)}">`);
        lines.push('  <parameters>');
        lines.push(`    <tradeHub regionId="${escapeXml(data.region)}">${escapeXml(data.hubLabel)}</tradeHub>`);
        lines.push(`    <efficiencyPercent>${percentPlain(data.efficiency)}</efficiencyPercent>`);
        lines.push('  </parameters>');

        lines.push('  <summary>');
        pushInteger(lines, 'oreQuantity', data.counts.totalOre, 4);
        pushInteger(lines, 'refinedQuantity', data.counts.totalRefined, 4);
        pushInteger(lines, 'leftoverQuantity', data.counts.totalLeftover, 4);
        pushInteger(lines, 'mineralTypes', data.counts.mineralTypes, 4);
        lines.push('  </summary>');

        lines.push(`  <minerals count="${data.minerals.length}">`);
        for (const mineral of data.minerals) {
            lines.push(`    <mineral typeId="${escapeXml(mineral.id)}" name="${escapeXml(mineral.name)}" quantity="${plainInteger(mineral.qty)}">`);
            pushNumber(lines, 'bestBuy', mineral.buy, 6);
            pushNumber(lines, 'bestSell', mineral.sell, 6);
            pushNumber(lines, 'split', mineral.split, 6);
            pushNumber(lines, 'buyTotal', mineral.buyTotal, 6);
            pushNumber(lines, 'sellTotal', mineral.sellTotal, 6);
            pushNumber(lines, 'splitTotal', mineral.splitTotal, 6);
            lines.push('    </mineral>');
        }
        lines.push('  </minerals>');

        lines.push('  <totals>');
        pushNumber(lines, 'buy', data.totals.buy, 4);
        pushNumber(lines, 'sell', data.totals.sell, 4);
        pushNumber(lines, 'split', data.totals.split, 4);
        lines.push('  </totals>');

        lines.push('  <comparison>');
        lines.push('    <option name="sellRawOre">');
        pushNumber(lines, 'buy', data.comparison.raw.buy, 6);
        pushNumber(lines, 'sell', data.comparison.raw.sell, 6);
        pushNumber(lines, 'split', data.comparison.raw.split, 6);
        lines.push('    </option>');
        lines.push('    <option name="refine">');
        pushNumber(lines, 'buy', data.comparison.refined.buy, 6);
        pushNumber(lines, 'sell', data.comparison.refined.sell, 6);
        pushNumber(lines, 'split', data.comparison.refined.split, 6);
        lines.push('    </option>');
        lines.push('    <difference>');
        pushNumber(lines, 'buy', data.comparison.difference.buy, 6);
        pushNumber(lines, 'sell', data.comparison.difference.sell, 6);
        pushNumber(lines, 'split', data.comparison.difference.split, 6);
        lines.push('    </difference>');
        lines.push('    <missingPrices ' +
            `oreBuy="${data.comparison.missingOre.buy}" oreSell="${data.comparison.missingOre.sell}" oreSplit="${data.comparison.missingOre.split}" ` +
            `mineralBuy="${data.comparison.missingMineral.buy}" mineralSell="${data.comparison.missingMineral.sell}" mineralSplit="${data.comparison.missingMineral.split}"/>`);
        lines.push('  </comparison>');

        lines.push(`  <oreBreakdown count="${data.breakdown.length}">`);
        for (const row of data.breakdown) {
            lines.push(`    <ore typeId="${escapeXml(row.ore.id)}" name="${escapeXml(row.ore.name)}" ` +
                `quantity="${plainInteger(row.qty)}" batches="${plainInteger(row.batches)}" ` +
                `refined="${plainInteger(row.refined)}" leftover="${plainInteger(row.leftover)}">`);
            if (row.price) {
                pushNumber(lines, 'bestBuy', row.price.buy, 6);
                pushNumber(lines, 'bestSell', row.price.sell, 6);
                pushNumber(lines, 'split', row.price.split, 6);
            }
            if (row.outputs.length) {
                lines.push('      <minerals>');
                for (const output of row.outputs) {
                    lines.push(`        <mineral typeId="${escapeXml(output.id)}" name="${escapeXml(output.name)}" quantity="${plainInteger(output.qty)}"/>`);
                }
                lines.push('      </minerals>');
            }
            lines.push('    </ore>');
        }
        lines.push('  </oreBreakdown>');

        if (!data.unmatched.length) {
            lines.push('  <unmatched count="0"/>');
        } else {
            lines.push(`  <unmatched count="${data.unmatched.length}">`);
            for (const row of data.unmatched) {
                lines.push(`    <ore raw="${escapeXml(row.raw)}" quantity="${plainInteger(row.qty)}"/>`);
            }
            lines.push('  </unmatched>');
        }

        lines.push('</rustyMining>');
        return lines.join('\n') + '\n';
    }

    function buildMiningTxt(data) {
        const lines = [];
        heading(lines, 'RUSTYMINING - EVE ONLINE MINING REFINERY');
        lines.push(`Generated  : ${utcText(data.generatedIso)}`);
        lines.push(`Source     : ${SOURCE_URL}`);
        lines.push(`Trade hub  : ${data.hubLabel}`);
        lines.push(`Efficiency : ${percentText(data.efficiency)}`);
        lines.push(`Ore refined: ${textInteger(data.counts.totalRefined)} of ${textInteger(data.counts.totalOre)}` +
            (data.counts.totalLeftover ? ` (${textInteger(data.counts.totalLeftover)} left over)` : ''));
        lines.push(`Minerals   : ${textInteger(data.counts.mineralTypes)} type${data.counts.mineralTypes === 1 ? '' : 's'}`);
        lines.push('');

        heading(lines, 'MINERALS', '-');
        if (data.minerals.length) {
            const rows = data.minerals.map((mineral) => [
                mineral.name,
                textInteger(mineral.qty),
                priceCell(mineral.buy),
                priceCell(mineral.sell),
                priceCell(mineral.split),
                priceCell(mineral.buyTotal),
                priceCell(mineral.sellTotal),
                priceCell(mineral.splitTotal)
            ]);
            lines.push(renderTextTable(
                ['Mineral', 'Qty', 'Best Buy', 'Best Sell', 'Split', 'Buy Total', 'Sell Total', 'Split Total'],
                rows,
                ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right']
            ));
        } else {
            lines.push('(no minerals would be produced at this efficiency)');
        }
        lines.push('');

        heading(lines, 'REFINED TOTALS', '-');
        lines.push(`Buy   : ${textNumber(data.totals.buy)} ISK`);
        lines.push(`Sell  : ${textNumber(data.totals.sell)} ISK`);
        lines.push(`Split : ${textNumber(data.totals.split)} ISK`);
        lines.push('');

        heading(lines, 'SELL ORE VS REFINE', '-');
        const comparisonRows = [
            ['Sell raw ore', data.comparison.raw],
            ['Refine (includes leftovers)', data.comparison.refined]
        ].map(([label, values]) => [
            label,
            textNumber(values.buy),
            textNumber(values.sell),
            textNumber(values.split)
        ]);
        comparisonRows.push([
            'Difference',
            data.comparison.missingOre.buy || data.comparison.missingMineral.buy ? '—' : textNumber(data.comparison.difference.buy),
            data.comparison.missingOre.sell || data.comparison.missingMineral.sell ? '—' : textNumber(data.comparison.difference.sell),
            data.comparison.missingOre.split || data.comparison.missingMineral.split ? '—' : textNumber(data.comparison.difference.split)
        ]);
        lines.push(renderTextTable(
            ['Option', 'Buy', 'Sell', 'Split'],
            comparisonRows,
            ['left', 'right', 'right', 'right']
        ));
        const missingBuy = data.comparison.missingOre.buy + data.comparison.missingMineral.buy;
        if (missingBuy) {
            lines.push('');
            lines.push(`Comparison incomplete: no buy price for ${missingBuy} ore/mineral type${missingBuy === 1 ? '' : 's'}.`);
        }
        lines.push('');

        heading(lines, 'ORE BREAKDOWN', '-');
        if (data.breakdown.length) {
            for (const row of data.breakdown) {
                lines.push(`${row.ore.name} x ${textInteger(row.qty)}`);
                lines.push(`  Batches: ${textInteger(row.batches)} | Refined: ${textInteger(row.refined)} | Left over: ${textInteger(row.leftover)}`);
                if (row.price) {
                    lines.push(`  Unit prices: Buy ${priceCell(row.price.buy)} | Sell ${priceCell(row.price.sell)} | Split ${priceCell(row.price.split)}`);
                }
                if (row.outputs.length) {
                    lines.push(`  Output: ${row.outputs.map((output) => `${textInteger(output.qty)} ${output.name}`).join(', ')}`);
                } else {
                    lines.push('  Output: not enough for a full batch');
                }
                lines.push('');
            }
        } else {
            lines.push('(no ore to display)');
        }

        if (data.unmatched.length) {
            heading(lines, 'UNMATCHED ORE', '-');
            for (const row of data.unmatched) {
                lines.push(`- ${row.raw}${row.qty > 1 ? ` x ${textInteger(row.qty)}` : ''}`);
            }
        }

        return finishText(lines);
    }

    // ---------------------------------------------------------------------
    // Loot Recycle
    // ---------------------------------------------------------------------

    function collectRecycle() {
        const snapshot = window.__recycleExportSnapshot;
        if (!snapshot) return null;
        if (!Array.isArray(snapshot.minerals) || !Array.isArray(snapshot.items)) return null;
        if (!snapshot.minerals.length && !snapshot.items.length) return null;
        return {
            ...snapshot,
            hubLabel: snapshot.hubLabel || hubLabel('recycleHubSelect', snapshot.region)
        };
    }

    function recycleReasonText(reason) {
        if (reason === 'partial') return 'below one reprocessing batch';
        if (reason === 'cannot') return 'cannot be reprocessed';
        return 'not found in the item database';
    }

    function recycleReasonCode(reason) {
        if (reason === 'partial') return 'belowOneBatch';
        if (reason === 'cannot') return 'cannotReprocess';
        return 'notFound';
    }

    function buildRecycleXml(data) {
        const lines = [];
        lines.push('<?xml version="1.0" encoding="UTF-8"?>');
        lines.push(`<rustyRecycle version="1.0" generated="${escapeXml(data.generatedIso)}" currency="ISK" source="${escapeXml(SOURCE_URL)}">`);
        lines.push('  <parameters>');
        lines.push(`    <tradeHub regionId="${escapeXml(data.region)}">${escapeXml(data.hubLabel)}</tradeHub>`);
        lines.push(`    <efficiencyPercent>${percentPlain(data.efficiency)}</efficiencyPercent>`);
        lines.push('  </parameters>');

        lines.push('  <summary>');
        pushInteger(lines, 'itemsRecycled', data.counts.totalItems, 4);
        pushInteger(lines, 'batches', data.counts.totalBatches, 4);
        pushInteger(lines, 'leftoverItems', data.counts.leftoverItems, 4);
        pushInteger(lines, 'itemTypes', data.counts.itemTypes, 4);
        pushInteger(lines, 'mineralTypes', data.counts.mineralTypes, 4);
        lines.push('  </summary>');

        lines.push(`  <minerals count="${data.minerals.length}">`);
        for (const mineral of data.minerals) {
            lines.push(`    <mineral typeId="${escapeXml(mineral.id)}" name="${escapeXml(mineral.name)}" quantity="${plainInteger(mineral.qty)}">`);
            pushNumber(lines, 'bestBuy', mineral.buy, 6);
            pushNumber(lines, 'bestSell', mineral.sell, 6);
            pushNumber(lines, 'split', mineral.split, 6);
            pushNumber(lines, 'buyTotal', mineral.buyTotal, 6);
            pushNumber(lines, 'sellTotal', mineral.sellTotal, 6);
            pushNumber(lines, 'splitTotal', mineral.splitTotal, 6);
            lines.push('    </mineral>');
        }
        lines.push('  </minerals>');

        lines.push(`  <items count="${data.items.length}">`);
        for (const item of data.items) {
            lines.push(`    <item typeId="${escapeXml(item.typeId)}" name="${escapeXml(item.name)}" ` +
                `quantity="${plainInteger(item.quantity)}" portionSize="${plainInteger(item.portionSize)}" ` +
                `batches="${plainInteger(item.batches)}" leftover="${plainInteger(item.leftover)}"` +
                (item.missing ? ' missingPrices="true"' : '') + '>');
            pushNumber(lines, 'bestBuy', item.bestBuy, 6);
            pushNumber(lines, 'bestSell', item.bestSell, 6);
            pushNumber(lines, 'split', item.split, 6);
            lines.push('      <sellValue>');
            pushNumber(lines, 'buy', item.sellValue.buy, 8);
            pushNumber(lines, 'sell', item.sellValue.sell, 8);
            pushNumber(lines, 'split', item.sellValue.split, 8);
            lines.push('      </sellValue>');
            lines.push('      <recycleValue>');
            pushNumber(lines, 'buy', item.recycleValue.buy, 8);
            pushNumber(lines, 'sell', item.recycleValue.sell, 8);
            pushNumber(lines, 'split', item.recycleValue.split, 8);
            lines.push('      </recycleValue>');
            if (item.minerals.length) {
                lines.push('      <minerals>');
                for (const mineral of item.minerals) {
                    lines.push(`        <mineral typeId="${escapeXml(mineral.id)}" name="${escapeXml(mineral.name)}" quantity="${plainInteger(mineral.qty)}"/>`);
                }
                lines.push('      </minerals>');
            }
            lines.push('    </item>');
        }
        lines.push('  </items>');

        lines.push('  <totals>');
        pushNumber(lines, 'buy', data.totals.buy, 4);
        pushNumber(lines, 'sell', data.totals.sell, 4);
        pushNumber(lines, 'split', data.totals.split, 4);
        lines.push('  </totals>');

        const comparisonOption = (name, values) => {
            lines.push(`    <option name="${name}" missingItems="${values.missing || 0}">`);
            pushNumber(lines, 'buy', values.buy, 6);
            pushNumber(lines, 'sell', values.sell, 6);
            pushNumber(lines, 'split', values.split, 6);
            lines.push('    </option>');
        };

        lines.push('  <comparison>');
        comparisonOption('sellLoot', data.comparison.sellLoot);
        comparisonOption('recycle', data.comparison.recycle);
        comparisonOption('bestPerItem', data.comparison.bestPerItem);
        lines.push('  </comparison>');

        if (!data.notRecycled.length) {
            lines.push('  <notRecycled count="0"/>');
        } else {
            lines.push(`  <notRecycled count="${data.notRecycled.length}">`);
            for (const row of data.notRecycled) {
                lines.push(`    <item name="${escapeXml(row.name)}" quantity="${plainInteger(row.quantity)}" ` +
                    `reason="${recycleReasonCode(row.reason)}"/>`);
            }
            lines.push('  </notRecycled>');
        }

        lines.push('</rustyRecycle>');
        return lines.join('\n') + '\n';
    }

    function buildRecycleTxt(data) {
        const lines = [];
        heading(lines, 'RUSTYRECYCLE - EVE ONLINE LOOT RECYCLE');
        lines.push(`Generated   : ${utcText(data.generatedIso)}`);
        lines.push(`Source      : ${SOURCE_URL}`);
        lines.push(`Trade hub   : ${data.hubLabel}`);
        lines.push(`Efficiency  : ${percentText(data.efficiency)}`);
        lines.push(`Items       : ${textInteger(data.counts.totalItems)} (${textInteger(data.counts.itemTypes)} types, ` +
            `${textInteger(data.counts.totalBatches)} batches)`);
        if (data.counts.leftoverItems) {
            lines.push(`Left over   : ${textInteger(data.counts.leftoverItems)} item${data.counts.leftoverItems === 1 ? '' : 's'}`);
        }
        lines.push(`Minerals    : ${textInteger(data.counts.mineralTypes)} type${data.counts.mineralTypes === 1 ? '' : 's'}`);
        lines.push('');

        heading(lines, 'MINERALS', '-');
        if (data.minerals.length) {
            const rows = data.minerals.map((mineral) => [
                mineral.name,
                textInteger(mineral.qty),
                priceCell(mineral.buy),
                priceCell(mineral.sell),
                priceCell(mineral.split),
                priceCell(mineral.buyTotal),
                priceCell(mineral.sellTotal),
                priceCell(mineral.splitTotal)
            ]);
            lines.push(renderTextTable(
                ['Mineral', 'Qty', 'Best Buy', 'Best Sell', 'Split', 'Buy Total', 'Sell Total', 'Split Total'],
                rows,
                ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right']
            ));
        } else {
            lines.push('(no minerals would be produced at this efficiency)');
        }
        lines.push('');

        heading(lines, 'RECYCLED TOTALS', '-');
        lines.push(`Buy   : ${textNumber(data.totals.buy)} ISK`);
        lines.push(`Sell  : ${textNumber(data.totals.sell)} ISK`);
        lines.push(`Split : ${textNumber(data.totals.split)} ISK`);
        lines.push('');

        heading(lines, 'SELL LOOT VS RECYCLE', '-');
        const comparisonRows = [
            ['Sell loot as-is', data.comparison.sellLoot],
            ['Recycle into minerals', data.comparison.recycle],
            ['Best per item', data.comparison.bestPerItem]
        ].map(([label, values]) => [
            label,
            textNumber(values.buy),
            textNumber(values.sell),
            textNumber(values.split)
        ]);
        lines.push(renderTextTable(
            ['Option', 'Buy', 'Sell', 'Split'],
            comparisonRows,
            ['left', 'right', 'right', 'right']
        ));
        lines.push('');

        heading(lines, 'ITEM BREAKDOWN', '-');
        if (data.items.length) {
            for (const item of data.items) {
                lines.push(`${item.name} x ${textInteger(item.quantity)}`);
                lines.push(`  Batches: ${textInteger(item.batches)} | Portion: ${textInteger(item.portionSize)} | Left over: ${textInteger(item.leftover)}`);
                lines.push(`  Unit prices: Buy ${priceCell(item.bestBuy)} | Sell ${priceCell(item.bestSell)} | Split ${priceCell(item.split)}`);
                lines.push(`  Sell value: Buy ${priceCell(item.sellValue.buy)} | Sell ${priceCell(item.sellValue.sell)} | Split ${priceCell(item.sellValue.split)}`);
                lines.push(`  Recycle value: Buy ${priceCell(item.recycleValue.buy)} | Sell ${priceCell(item.recycleValue.sell)} | Split ${priceCell(item.recycleValue.split)}${item.missing ? ' (incomplete prices)' : ''}`);
                if (item.minerals.length) {
                    lines.push(`  Minerals: ${item.minerals.map((mineral) => `${textInteger(mineral.qty)} ${mineral.name}`).join(', ')}`);
                }
                lines.push('');
            }
        } else {
            lines.push('(nothing was recycled)');
            lines.push('');
        }

        if (data.notRecycled.length) {
            heading(lines, 'NOT RECYCLED', '-');
            for (const row of data.notRecycled) {
                const quantity = row.reason === 'unmatched' && row.quantity <= 1 ? '' : ` x ${textInteger(row.quantity)}`;
                lines.push(`- ${row.name}${quantity} - ${recycleReasonText(row.reason)}`);
            }
        }

        return finishText(lines);
    }

    // ---------------------------------------------------------------------
    // Buttons
    // ---------------------------------------------------------------------

    function exportResults(kind, format) {
        let data;
        if (kind === 'appraisal') data = collectAppraisal();
        else if (kind === 'mining') data = collectMining();
        else data = collectRecycle();

        if (!data) {
            notify('Nothing to export yet.', 'error');
            return;
        }

        const prefix = kind === 'appraisal' ? 'rustyappraisal' : `rusty${kind}`;
        const base = filenameBase(prefix, data.region, data.generatedIso);
        const isXml = format === 'xml';
        const content = kind === 'appraisal'
            ? (isXml ? buildAppraisalXml(data) : buildAppraisalTxt(data))
            : kind === 'mining'
                ? (isXml ? buildMiningXml(data) : buildMiningTxt(data))
                : (isXml ? buildRecycleXml(data) : buildRecycleTxt(data));

        downloadFile(
            `${base}.${isXml ? 'xml' : 'txt'}`,
            content,
            isXml ? 'application/xml;charset=utf-8' : 'text/plain;charset=utf-8'
        );
        notify(`Results exported as ${isXml ? 'XML' : 'TXT'}`, 'success');
    }

    document.addEventListener('DOMContentLoaded', () => {
        const bindings = [
            ['exportAppraisalXmlBtn', () => exportResults('appraisal', 'xml')],
            ['exportAppraisalTxtBtn', () => exportResults('appraisal', 'txt')],
            ['exportMiningXmlBtn', () => exportResults('mining', 'xml')],
            ['exportMiningTxtBtn', () => exportResults('mining', 'txt')],
            ['exportRecycleXmlBtn', () => exportResults('recycle', 'xml')],
            ['exportRecycleTxtBtn', () => exportResults('recycle', 'txt')]
        ];

        for (const [id, handler] of bindings) {
            const button = el(id);
            if (button) button.addEventListener('click', handler);
        }
    });
})();
