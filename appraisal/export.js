// RustyAppraisal exports: Excel (XLSX) and plain-text downloads for the
// appraisal, mining refinery and loot recycle result views.
//
// Everything is generated in the browser from the data already held by each
// tool, so no API or server work is required. The appraisal exports respect
// the active Buy only / Sell only column filter, matching the results table.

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
    const PRICE_VIEW_LABELS = { all: 'All prices', buy: 'Buy only', sell: 'Sell only' };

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

    function percentText(value) {
        const number = finiteOrNull(value);
        if (number === null) return '—';
        return `${number.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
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

    function textCell(value, style = 'text') {
        if (value === null || value === undefined || value === '') return null;
        return { v: value, s: style };
    }

    function numberCell(value, style = 'number') {
        const number = finiteOrNull(value);
        return number === null ? null : { v: number, s: style };
    }

    function integerCell(value, style = 'integer') {
        const number = finiteOrNull(value);
        return number === null ? null : { v: Math.trunc(number), s: style };
    }

    function headerRow(headers) {
        return headers.map((header) => ({ v: header, s: 'header' }));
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
        const requestedView = typeof getPriceView === 'function' ? getPriceView() : 'all';
        const priceView = ['all', 'buy', 'sell'].includes(requestedView) ? requestedView : 'all';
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
            priceView,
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

    function buildAppraisalSheets(data) {
        const view = data.priceView;
        const valueBasis = view === 'all' ? data.mode : view;
        const includeBuy = view !== 'sell';
        const includeSell = view !== 'buy';
        const includeSplit = view === 'all';

        const summary = [];
        summary.push([{ v: 'RustyAppraisal - EVE Online Item Appraisal', s: 'title' }]);
        summary.push([{ v: 'Generated', s: 'bold' }, { v: utcText(data.generatedIso), s: 'text' }]);
        summary.push([{ v: 'Source', s: 'bold' }, { v: SOURCE_URL, s: 'text' }]);
        summary.push([{ v: 'Trade hub', s: 'bold' }, { v: data.hubLabel, s: 'text' }]);
        summary.push([{ v: 'Rate', s: 'bold' }, { v: data.rate, s: 'percent' }]);
        summary.push([{ v: 'Value view', s: 'bold' }, { v: MODE_LABELS[valueBasis] || valueBasis, s: 'text' }]);
        summary.push([{ v: 'Columns', s: 'bold' }, { v: PRICE_VIEW_LABELS[view], s: 'text' }]);
        summary.push([]);
        summary.push([{ v: 'Totals', s: 'section' }]);
        summary.push([
            { v: 'Basis', s: 'header' },
            { v: 'Raw ISK', s: 'header' },
            { v: 'Adjusted ISK', s: 'header' }
        ]);
        if (includeBuy) {
            summary.push([
                { v: 'Buy', s: 'bold' },
                numberCell(data.totals.buy, 'totalNumber'),
                numberCell(data.adjusted.buy, 'totalNumber')
            ]);
        }
        if (includeSell) {
            summary.push([
                { v: 'Sell', s: 'bold' },
                numberCell(data.totals.sell, 'totalNumber'),
                numberCell(data.adjusted.sell, 'totalNumber')
            ]);
        }
        if (includeSplit) {
            summary.push([
                { v: 'Split', s: 'bold' },
                numberCell(data.totals.split, 'totalNumber'),
                numberCell(data.adjusted.split, 'totalNumber')
            ]);
        }
        summary.push([]);
        summary.push([{ v: 'Item rows', s: 'bold' }, integerCell(data.items.length, 'integer')]);
        summary.push([{ v: 'Unmatched items', s: 'bold' }, integerCell(data.unmatched.length, 'integer')]);
        summary.push([]);
        summary.push([{ v: 'The full item list is on the Items sheet, including items with missing prices.', s: 'muted' }]);

        const itemHeaders = ['Item', 'Type ID', 'Qty'];
        const itemWidths = [44, 11, 10];
        if (includeBuy) {
            itemHeaders.push('Best Buy', 'Buy Hub', 'Total Buy');
            itemWidths.push(14, 16, 16);
        }
        if (includeSell) {
            itemHeaders.push('Best Sell', 'Sell Hub', 'Total Sell');
            itemWidths.push(14, 16, 16);
        }
        if (includeSplit) {
            itemHeaders.push('Split', 'Total Split');
            itemWidths.push(12, 16);
        }

        const itemRows = [headerRow(itemHeaders)];
        for (const item of data.items) {
            const row = [
                { v: item.name, s: 'text' },
                integerCell(item.typeId, 'integer'),
                integerCell(item.quantity, 'integer')
            ];
            if (includeBuy) {
                row.push(numberCell(item.bestBuy), textCell(item.buyHub), numberCell(item.buyTotal));
            }
            if (includeSell) {
                row.push(numberCell(item.bestSell), textCell(item.sellHub), numberCell(item.sellTotal));
            }
            if (includeSplit) {
                row.push(numberCell(item.split), numberCell(item.splitTotal));
            }
            itemRows.push(row);
        }

        const sheets = [
            { name: 'Items', columns: itemWidths, rows: itemRows, freezeRows: 1, autoFilter: true },
            { name: 'Summary', columns: [30, 24, 18], rows: summary }
        ];

        if (data.unmatched.length) {
            const unmatchedRows = [headerRow(['Raw item', 'Qty', 'Suggestion'])];
            for (const row of data.unmatched) {
                unmatchedRows.push([
                    { v: row.raw, s: 'text' },
                    integerCell(row.quantity, 'integer'),
                    textCell(row.suggestion)
                ]);
            }
            sheets.push({
                name: 'Unmatched',
                columns: [44, 10, 30],
                rows: unmatchedRows,
                freezeRows: 1,
                autoFilter: true
            });
        }

        return sheets;
    }

    function buildAppraisalTxt(data) {
        const view = data.priceView;
        const valueBasis = view === 'all' ? data.mode : view;
        const includeBuy = view !== 'sell';
        const includeSell = view !== 'buy';
        const includeSplit = view === 'all';

        const lines = [];
        heading(lines, 'RUSTYAPPRAISAL - EVE ONLINE ITEM APPRAISAL');
        lines.push(`Generated : ${utcText(data.generatedIso)}`);
        lines.push(`Source    : ${SOURCE_URL}`);
        lines.push(`Trade hub : ${data.hubLabel}`);
        lines.push(`Rate      : ${percentText(data.rate)}`);
        lines.push(`Value view: ${MODE_LABELS[valueBasis] || valueBasis}`);
        lines.push(`Columns   : ${PRICE_VIEW_LABELS[view]}`);
        lines.push('');

        heading(lines, 'ITEMS', '-');
        if (data.items.length) {
            const headers = ['Item', 'Qty'];
            const aligns = ['left', 'right'];
            if (includeBuy) {
                headers.push('Best Buy');
                aligns.push('right');
            }
            if (includeSell) {
                headers.push('Best Sell');
                aligns.push('right');
            }
            if (includeSplit) {
                headers.push('Split');
                aligns.push('right');
            }
            if (includeBuy) {
                headers.push('Total Buy');
                aligns.push('right');
            }
            if (includeSell) {
                headers.push('Total Sell');
                aligns.push('right');
            }
            if (includeSplit) {
                headers.push('Total Split');
                aligns.push('right');
            }

            const rows = data.items.map((item) => {
                const row = [item.name, textInteger(item.quantity)];
                if (includeBuy) row.push(priceCell(item.bestBuy, data.allHubs ? item.buyHub : null));
                if (includeSell) row.push(priceCell(item.bestSell, data.allHubs ? item.sellHub : null));
                if (includeSplit) row.push(priceCell(item.split));
                if (includeBuy) row.push(priceCell(item.buyTotal));
                if (includeSell) row.push(priceCell(item.sellTotal));
                if (includeSplit) row.push(priceCell(item.splitTotal));
                return row;
            });
            lines.push(renderTextTable(headers, rows, aligns));
        } else {
            lines.push('(no priced items)');
        }
        lines.push('');

        heading(lines, 'TOTALS (raw prices)', '-');
        if (includeBuy) lines.push(`Buy   : ${textNumber(data.totals.buy)} ISK`);
        if (includeSell) lines.push(`Sell  : ${textNumber(data.totals.sell)} ISK`);
        if (includeSplit) lines.push(`Split : ${textNumber(data.totals.split)} ISK`);
        lines.push('');

        heading(lines, `TOTALS AFTER ${percentText(data.rate)} RATE`, '-');
        if (includeBuy) lines.push(`Buy   : ${textNumber(data.adjusted.buy)} ISK`);
        if (includeSell) lines.push(`Sell  : ${textNumber(data.adjusted.sell)} ISK`);
        if (includeSplit) lines.push(`Split : ${textNumber(data.adjusted.split)} ISK`);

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

    function buildMiningSheets(data) {
        const summary = [];
        summary.push([{ v: 'RustyMining - EVE Online Mining Refinery', s: 'title' }]);
        summary.push([{ v: 'Generated', s: 'bold' }, { v: utcText(data.generatedIso), s: 'text' }]);
        summary.push([{ v: 'Source', s: 'bold' }, { v: SOURCE_URL, s: 'text' }]);
        summary.push([{ v: 'Trade hub', s: 'bold' }, { v: data.hubLabel, s: 'text' }]);
        summary.push([{ v: 'Efficiency', s: 'bold' }, { v: data.efficiency, s: 'percent' }]);
        summary.push([]);
        summary.push([{ v: 'Refined Output', s: 'section' }]);
        summary.push([{ v: 'Ore quantity', s: 'bold' }, integerCell(data.counts.totalOre)]);
        summary.push([{ v: 'Refined quantity', s: 'bold' }, integerCell(data.counts.totalRefined)]);
        summary.push([{ v: 'Leftover quantity', s: 'bold' }, integerCell(data.counts.totalLeftover)]);
        summary.push([{ v: 'Mineral types', s: 'bold' }, integerCell(data.counts.mineralTypes)]);
        summary.push([]);
        summary.push([{ v: 'Refined Totals', s: 'section' }]);
        summary.push([{ v: 'Basis', s: 'header' }, { v: 'ISK', s: 'header' }]);
        summary.push([{ v: 'Buy', s: 'bold' }, numberCell(data.totals.buy, 'totalNumber')]);
        summary.push([{ v: 'Sell', s: 'bold' }, numberCell(data.totals.sell, 'totalNumber')]);
        summary.push([{ v: 'Split', s: 'bold' }, numberCell(data.totals.split, 'totalNumber')]);
        summary.push([]);
        summary.push([{ v: 'Sell Ore vs Refine', s: 'section' }]);
        summary.push([
            { v: 'Option', s: 'header' },
            { v: 'Buy', s: 'header' },
            { v: 'Sell', s: 'header' },
            { v: 'Split', s: 'header' }
        ]);
        summary.push([
            { v: 'Sell raw ore', s: 'bold' },
            numberCell(data.comparison.raw.buy),
            numberCell(data.comparison.raw.sell),
            numberCell(data.comparison.raw.split)
        ]);
        summary.push([
            { v: 'Refine (includes leftovers)', s: 'bold' },
            numberCell(data.comparison.refined.buy),
            numberCell(data.comparison.refined.sell),
            numberCell(data.comparison.refined.split)
        ]);

        const bases = ['buy', 'sell', 'split'];
        const differenceCells = bases.map((basis) =>
            data.comparison.missingOre[basis] || data.comparison.missingMineral[basis]
                ? null
                : numberCell(data.comparison.difference[basis])
        );
        summary.push([{ v: 'Difference', s: 'bold' }, ...differenceCells]);

        const missing = bases
            .filter((basis) => data.comparison.missingOre[basis] || data.comparison.missingMineral[basis])
            .map((basis) => {
                const parts = [];
                if (data.comparison.missingOre[basis]) parts.push(`${data.comparison.missingOre[basis]} ore`);
                if (data.comparison.missingMineral[basis]) parts.push(`${data.comparison.missingMineral[basis]} mineral`);
                return `${MODE_LABELS[basis]}: ${parts.join(', ')}`;
            });
        if (missing.length) {
            summary.push([]);
            summary.push([{ v: `Comparison incomplete (${missing.join('; ')}).`, s: 'muted' }]);
        }

        const mineralHeaders = ['Mineral', 'Type ID', 'Qty', 'Best Buy', 'Best Sell', 'Split', 'Buy Total', 'Sell Total', 'Split Total'];
        const mineralRows = [headerRow(mineralHeaders)];
        for (const mineral of data.minerals) {
            mineralRows.push([
                { v: mineral.name, s: 'text' },
                integerCell(mineral.id),
                integerCell(mineral.qty),
                numberCell(mineral.buy),
                numberCell(mineral.sell),
                numberCell(mineral.split),
                numberCell(mineral.buyTotal),
                numberCell(mineral.sellTotal),
                numberCell(mineral.splitTotal)
            ]);
        }

        const oreHeaders = [
            'Ore', 'Type ID', 'Qty', 'Batches', 'Refined', 'Leftover',
            'Best Buy', 'Best Sell', 'Split', 'Minerals Produced'
        ];
        const oreRows = [headerRow(oreHeaders)];
        for (const row of data.breakdown) {
            const output = row.outputs.length
                ? row.outputs.map((mineral) => `${textInteger(mineral.qty)} ${mineral.name}`).join('; ')
                : 'not enough for a full batch';
            oreRows.push([
                { v: row.ore.name, s: 'text' },
                integerCell(row.ore.id),
                integerCell(row.qty),
                integerCell(row.batches),
                integerCell(row.refined),
                integerCell(row.leftover),
                numberCell(row.price && row.price.buy),
                numberCell(row.price && row.price.sell),
                numberCell(row.price && row.price.split),
                { v: output, s: 'wrap' }
            ]);
        }

        const sheets = [
            { name: 'Summary', columns: [30, 24, 18, 14], rows: summary },
            { name: 'Minerals', columns: [26, 11, 12, 14, 14, 12, 16, 16, 16], rows: mineralRows, freezeRows: 1, autoFilter: true },
            { name: 'Ore Breakdown', columns: [30, 11, 10, 10, 10, 10, 14, 14, 12, 48], rows: oreRows, freezeRows: 1, autoFilter: true }
        ];

        if (data.unmatched.length) {
            const unmatchedRows = [headerRow(['Raw ore', 'Qty'])];
            for (const row of data.unmatched) {
                unmatchedRows.push([{ v: row.raw, s: 'text' }, integerCell(row.qty)]);
            }
            sheets.push({
                name: 'Unmatched Ore',
                columns: [44, 10],
                rows: unmatchedRows,
                freezeRows: 1,
                autoFilter: true
            });
        }

        return sheets;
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

    function buildRecycleSheets(data) {
        const summary = [];
        summary.push([{ v: 'RustyRecycle - EVE Online Loot Recycle', s: 'title' }]);
        summary.push([{ v: 'Generated', s: 'bold' }, { v: utcText(data.generatedIso), s: 'text' }]);
        summary.push([{ v: 'Source', s: 'bold' }, { v: SOURCE_URL, s: 'text' }]);
        summary.push([{ v: 'Trade hub', s: 'bold' }, { v: data.hubLabel, s: 'text' }]);
        summary.push([{ v: 'Efficiency', s: 'bold' }, { v: data.efficiency, s: 'percent' }]);
        summary.push([]);
        summary.push([{ v: 'Recycled Items', s: 'section' }]);
        summary.push([{ v: 'Items', s: 'bold' }, integerCell(data.counts.totalItems)]);
        summary.push([{ v: 'Item types', s: 'bold' }, integerCell(data.counts.itemTypes)]);
        summary.push([{ v: 'Batches', s: 'bold' }, integerCell(data.counts.totalBatches)]);
        summary.push([{ v: 'Leftover items', s: 'bold' }, integerCell(data.counts.leftoverItems)]);
        summary.push([{ v: 'Mineral types', s: 'bold' }, integerCell(data.counts.mineralTypes)]);
        summary.push([]);
        summary.push([{ v: 'Recycled Totals', s: 'section' }]);
        summary.push([{ v: 'Basis', s: 'header' }, { v: 'ISK', s: 'header' }]);
        summary.push([{ v: 'Buy', s: 'bold' }, numberCell(data.totals.buy, 'totalNumber')]);
        summary.push([{ v: 'Sell', s: 'bold' }, numberCell(data.totals.sell, 'totalNumber')]);
        summary.push([{ v: 'Split', s: 'bold' }, numberCell(data.totals.split, 'totalNumber')]);
        summary.push([]);
        summary.push([{ v: 'Sell Loot vs Recycle', s: 'section' }]);
        summary.push([
            { v: 'Option', s: 'header' },
            { v: 'Buy', s: 'header' },
            { v: 'Sell', s: 'header' },
            { v: 'Split', s: 'header' }
        ]);
        const comparisonRows = [
            ['Sell loot as-is', data.comparison.sellLoot],
            ['Recycle into minerals', data.comparison.recycle],
            ['Best per item', data.comparison.bestPerItem]
        ];
        for (const [label, values] of comparisonRows) {
            summary.push([
                { v: label, s: 'bold' },
                numberCell(values.buy),
                numberCell(values.sell),
                numberCell(values.split)
            ]);
        }

        const mineralHeaders = ['Mineral', 'Type ID', 'Qty', 'Best Buy', 'Best Sell', 'Split', 'Buy Total', 'Sell Total', 'Split Total'];
        const mineralRows = [headerRow(mineralHeaders)];
        for (const mineral of data.minerals) {
            mineralRows.push([
                { v: mineral.name, s: 'text' },
                integerCell(mineral.id),
                integerCell(mineral.qty),
                numberCell(mineral.buy),
                numberCell(mineral.sell),
                numberCell(mineral.split),
                numberCell(mineral.buyTotal),
                numberCell(mineral.sellTotal),
                numberCell(mineral.splitTotal)
            ]);
        }

        const itemHeaders = [
            'Item', 'Type ID', 'Qty', 'Portion Size', 'Batches', 'Leftover',
            'Best Buy', 'Best Sell', 'Split',
            'Sell Value Buy', 'Sell Value Sell', 'Sell Value Split',
            'Recycle Value Buy', 'Recycle Value Sell', 'Recycle Value Split',
            'Minerals Produced', 'Missing Prices'
        ];
        const itemRows = [headerRow(itemHeaders)];
        for (const item of data.items) {
            const minerals = item.minerals.length
                ? item.minerals.map((mineral) => `${textInteger(mineral.qty)} ${mineral.name}`).join('; ')
                : '';
            itemRows.push([
                { v: item.name, s: 'text' },
                integerCell(item.typeId),
                integerCell(item.quantity),
                integerCell(item.portionSize),
                integerCell(item.batches),
                integerCell(item.leftover),
                numberCell(item.bestBuy),
                numberCell(item.bestSell),
                numberCell(item.split),
                numberCell(item.sellValue.buy),
                numberCell(item.sellValue.sell),
                numberCell(item.sellValue.split),
                numberCell(item.recycleValue.buy),
                numberCell(item.recycleValue.sell),
                numberCell(item.recycleValue.split),
                textCell(minerals, 'wrap'),
                textCell(item.missing ? 'Incomplete' : '')
            ]);
        }

        const sheets = [
            { name: 'Summary', columns: [30, 24, 18, 14], rows: summary },
            { name: 'Minerals', columns: [26, 11, 12, 14, 14, 12, 16, 16, 16], rows: mineralRows, freezeRows: 1, autoFilter: true },
            { name: 'Items', columns: [32, 11, 9, 11, 9, 9, 12, 12, 10, 14, 14, 14, 16, 16, 16, 48, 12], rows: itemRows, freezeRows: 1, autoFilter: true }
        ];

        if (data.notRecycled.length) {
            const notRecycledRows = [headerRow(['Item', 'Qty', 'Reason'])];
            for (const row of data.notRecycled) {
                notRecycledRows.push([
                    { v: row.name, s: 'text' },
                    integerCell(row.quantity),
                    { v: recycleReasonText(row.reason), s: 'text' }
                ]);
            }
            sheets.push({
                name: 'Not Recycled',
                columns: [40, 10, 34],
                rows: notRecycledRows,
                freezeRows: 1,
                autoFilter: true
            });
        }

        return sheets;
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
        const isXlsx = format === 'xlsx';
        let content;
        let extension;
        let mime;

        if (isXlsx) {
            if (!window.RustyXlsx || typeof window.RustyXlsx.build !== 'function') {
                notify('Excel export is unavailable. Please refresh the page.', 'error');
                return;
            }
            const sheets = kind === 'appraisal'
                ? buildAppraisalSheets(data)
                : kind === 'mining'
                    ? buildMiningSheets(data)
                    : buildRecycleSheets(data);
            try {
                content = window.RustyXlsx.build(sheets);
            } catch (error) {
                console.error('Excel export failed:', error);
                notify('Excel export failed. Please try the TXT export.', 'error');
                return;
            }
            extension = 'xlsx';
            mime = window.RustyXlsx.MIME;
        } else {
            content = kind === 'appraisal'
                ? buildAppraisalTxt(data)
                : kind === 'mining'
                    ? buildMiningTxt(data)
                    : buildRecycleTxt(data);
            extension = 'txt';
            mime = 'text/plain;charset=utf-8';
        }

        downloadFile(`${base}.${extension}`, content, mime);
        notify(`Results exported as ${isXlsx ? 'XLSX' : 'TXT'}`, 'success');
    }

    document.addEventListener('DOMContentLoaded', () => {
        const bindings = [
            ['exportAppraisalXlsxBtn', () => exportResults('appraisal', 'xlsx')],
            ['exportAppraisalTxtBtn', () => exportResults('appraisal', 'txt')],
            ['exportMiningXlsxBtn', () => exportResults('mining', 'xlsx')],
            ['exportMiningTxtBtn', () => exportResults('mining', 'txt')],
            ['exportRecycleXlsxBtn', () => exportResults('recycle', 'xlsx')],
            ['exportRecycleTxtBtn', () => exportResults('recycle', 'txt')]
        ];

        for (const [id, handler] of bindings) {
            const button = el(id);
            if (button) button.addEventListener('click', handler);
        }
    });
})();
