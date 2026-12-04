// Minimal, dependency-free XLSX writer for the appraisal exports.
//
// The browser builds a real Excel workbook (Office Open XML) locally. The
// package is a ZIP archive containing the workbook XML parts, written with
// stored (uncompressed) entries so no compression library is required.
//
// Usage:
//   const bytes = RustyXlsx.build([
//     {
//       name: 'Items',
//       columns: [40, 12, 10],
//       rows: [
//         [{ v: 'Item', s: 'header' }, { v: 'Qty', s: 'header' }],
//         [{ v: 'Tritanium', s: 'text' }, { v: 1000, s: 'integer' }]
//       ],
//       freezeRows: 1,
//       autoFilter: 'A1:C2'
//     }
//   ]);
//
// Cell values can be primitives or objects:
//   { v: value, s: 'styleName' }
// Styles: default, title, muted, section, header, text, number, integer,
//         percent, bold, totalNumber, wrap.

(function (global) {
    'use strict';

    const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    const STYLE_INDEX = {
        default: 0,
        title: 1,
        muted: 2,
        section: 3,
        header: 4,
        text: 5,
        number: 6,
        integer: 7,
        percent: 8,
        bold: 9,
        totalNumber: 10,
        wrap: 11
    };

    const encoder = new TextEncoder();

    function utf8(value) {
        return encoder.encode(String(value));
    }

    // ---------------------------------------------------------------------
    // ZIP (stored entries)
    // ---------------------------------------------------------------------

    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
            }
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function dosDateTime(date) {
        const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
        const year = Math.max(1980, d.getFullYear());
        return {
            time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
            date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
        };
    }

    function toBytes(value) {
        if (typeof value === 'string') return utf8(value);
        if (ArrayBuffer.isView(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        if (value instanceof ArrayBuffer) return new Uint8Array(value);
        return utf8(value);
    }

    function concatBytes(parts) {
        let length = 0;
        for (const part of parts) length += part.length;
        const result = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) {
            result.set(part, offset);
            offset += part.length;
        }
        return result;
    }

    function zip(files, date) {
        const stamp = dosDateTime(date);
        const localParts = [];
        const centralParts = [];
        let offset = 0;

        for (const file of files) {
            const nameBytes = utf8(file.name);
            const data = toBytes(file.data);
            const checksum = crc32(data);

            const local = new Uint8Array(30 + nameBytes.length);
            const localView = new DataView(local.buffer);
            localView.setUint32(0, 0x04034b50, true);
            localView.setUint16(4, 20, true);
            localView.setUint16(6, 0x0800, true);
            localView.setUint16(8, 0, true);
            localView.setUint16(10, stamp.time, true);
            localView.setUint16(12, stamp.date, true);
            localView.setUint32(14, checksum, true);
            localView.setUint32(18, data.length, true);
            localView.setUint32(22, data.length, true);
            localView.setUint16(26, nameBytes.length, true);
            localView.setUint16(28, 0, true);
            local.set(nameBytes, 30);

            const central = new Uint8Array(46 + nameBytes.length);
            const centralView = new DataView(central.buffer);
            centralView.setUint32(0, 0x02014b50, true);
            centralView.setUint16(4, 20, true);
            centralView.setUint16(6, 20, true);
            centralView.setUint16(8, 0x0800, true);
            centralView.setUint16(10, 0, true);
            centralView.setUint16(12, stamp.time, true);
            centralView.setUint16(14, stamp.date, true);
            centralView.setUint32(16, checksum, true);
            centralView.setUint32(20, data.length, true);
            centralView.setUint32(24, data.length, true);
            centralView.setUint16(28, nameBytes.length, true);
            centralView.setUint16(30, 0, true);
            centralView.setUint16(32, 0, true);
            centralView.setUint16(34, 0, true);
            centralView.setUint16(36, 0, true);
            centralView.setUint32(38, 0, true);
            centralView.setUint32(42, offset, true);
            central.set(nameBytes, 46);

            localParts.push(local, data);
            centralParts.push(central);
            offset += local.length + data.length;
        }

        const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
        const end = new Uint8Array(22);
        const endView = new DataView(end.buffer);
        endView.setUint32(0, 0x06054b50, true);
        endView.setUint16(8, files.length, true);
        endView.setUint16(10, files.length, true);
        endView.setUint32(12, centralSize, true);
        endView.setUint32(16, offset, true);

        return concatBytes([...localParts, ...centralParts, end]);
    }

    // ---------------------------------------------------------------------
    // XML helpers
    // ---------------------------------------------------------------------

    function escapeXml(value) {
        return String(value ?? '')
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function columnName(index) {
        let name = '';
        let n = index + 1;
        while (n > 0) {
            const remainder = (n - 1) % 26;
            name = String.fromCharCode(65 + remainder) + name;
            n = Math.floor((n - 1) / 26);
        }
        return name;
    }

    function safeSheetName(name, used) {
        let base = String(name ?? 'Sheet')
            .replace(/[\[\]:*?/\\]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 31) || 'Sheet';
        let candidate = base;
        let suffix = 2;
        while (used.has(candidate.toLowerCase())) {
            const ending = ` (${suffix++})`;
            candidate = base.slice(0, 31 - ending.length) + ending;
        }
        used.add(candidate.toLowerCase());
        return candidate;
    }

    function normalizeCell(value) {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'object') {
            if (value.v === null || value.v === undefined || value.v === '') return null;
            return value;
        }
        return { v: value };
    }

    function styleIndex(style) {
        if (typeof style === 'number') {
            return Number.isInteger(style) && style >= 0 && style < 12 ? style : 0;
        }
        return STYLE_INDEX[style] ?? 0;
    }

    function cellXml(reference, rawCell) {
        const cell = normalizeCell(rawCell);
        if (!cell) return '';

        const style = styleIndex(cell.s);
        const styleAttr = style ? ` s="${style}"` : '';
        const value = cell.v;
        const type = cell.t || (typeof value === 'number' ? 'number' : 'string');

        if (type === 'number') {
            const number = Number(value);
            if (!Number.isFinite(number)) {
                return `<c r="${reference}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
            }
            return `<c r="${reference}"${styleAttr}><v>${number}</v></c>`;
        }

        if (type === 'boolean') {
            return `<c r="${reference}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`;
        }

        return `<c r="${reference}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    }

    function sheetXml(sheet, first) {
        const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
        const columns = Array.isArray(sheet.columns) ? sheet.columns : [];
        const merges = Array.isArray(sheet.merges) ? sheet.merges : [];
        let maxCols = columns.length;
        for (const row of rows) {
            if (Array.isArray(row) && row.length > maxCols) maxCols = row.length;
        }
        const maxRows = rows.length;
        const lastCol = columnName(Math.max(0, maxCols - 1));
        const dimension = maxRows ? `A1:${lastCol}${maxRows}` : 'A1';

        const parts = [];
        parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
        parts.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
        parts.push(`<dimension ref="${dimension}"/>`);

        if (sheet.freezeRows > 0) {
            const split = Math.min(sheet.freezeRows, Math.max(1, maxRows));
            const topLeft = `A${split + 1}`;
            parts.push('<sheetViews><sheetView' + (first ? ' tabSelected="1"' : '') + ' workbookViewId="0">');
            parts.push(`<pane ySplit="${split}" topLeftCell="${topLeft}" activePane="bottomLeft" state="frozen"/>`);
            parts.push(`<selection pane="bottomLeft" activeCell="${topLeft}" sqref="${topLeft}"/>`);
            parts.push('</sheetView></sheetViews>');
        } else {
            parts.push(`<sheetViews><sheetView${first ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews>`);
        }

        parts.push('<sheetFormatPr defaultRowHeight="15"/>');

        if (columns.length) {
            parts.push('<cols>');
            for (let i = 0; i < maxCols; i++) {
                const width = Number(columns[i]);
                const safeWidth = Number.isFinite(width) && width > 0 ? width : 12;
                parts.push(`<col min="${i + 1}" max="${i + 1}" width="${safeWidth}" customWidth="1"/>`);
            }
            parts.push('</cols>');
        }

        parts.push('<sheetData>');
        for (let r = 0; r < rows.length; r++) {
            const row = Array.isArray(rows[r]) ? rows[r] : [];
            let cells = '';
            for (let c = 0; c < row.length; c++) {
                cells += cellXml(`${columnName(c)}${r + 1}`, row[c]);
            }
            if (cells) parts.push(`<row r="${r + 1}">${cells}</row>`);
        }
        parts.push('</sheetData>');

        if (sheet.autoFilter) {
            const filterRef = sheet.autoFilter === true
                ? `A1:${lastCol}${Math.max(1, maxRows)}`
                : sheet.autoFilter;
            parts.push(`<autoFilter ref="${escapeXml(filterRef)}"/>`);
        }

        if (merges.length) {
            parts.push(`<mergeCells count="${merges.length}">`);
            for (const merge of merges) parts.push(`<mergeCell ref="${escapeXml(merge)}"/>`);
            parts.push('</mergeCells>');
        }

        parts.push('</worksheet>');
        return parts.join('');
    }

    function workbookXml(sheets) {
        const parts = [];
        parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
        parts.push('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
        parts.push('<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>');
        parts.push('<sheets>');
        sheets.forEach((sheet, index) => {
            parts.push(`<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`);
        });
        parts.push('</sheets>');
        parts.push('<calcPr calcId="191029"/>');
        parts.push('</workbook>');
        return parts.join('');
    }

    function workbookRels(sheetCount) {
        const parts = [];
        parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
        parts.push('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">');
        for (let i = 0; i < sheetCount; i++) {
            parts.push(`<Relationship Id="rId${i + 1}" ` +
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" ' +
                `Target="worksheets/sheet${i + 1}.xml"/>`);
        }
        parts.push(`<Relationship Id="rId${sheetCount + 1}" ` +
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" ' +
            'Target="styles.xml"/>');
        parts.push('</Relationships>');
        return parts.join('');
    }

    function contentTypes(sheetCount) {
        const parts = [];
        parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
        parts.push('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">');
        parts.push('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>');
        parts.push('<Default Extension="xml" ContentType="application/xml"/>');
        parts.push('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>');
        for (let i = 0; i < sheetCount; i++) {
            parts.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ` +
                'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
        }
        parts.push('<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>');
        parts.push('</Types>');
        return parts.join('');
    }

    const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>';

    const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3">
<numFmt numFmtId="164" formatCode="#,##0.00"/>
<numFmt numFmtId="165" formatCode="#,##0"/>
<numFmt numFmtId="166" formatCode="0.##&quot;%&quot;"/>
</numFmts>
<fonts count="5">
<font><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="16"/><color rgb="FF1F3864"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

    function build(sheets) {
        if (!Array.isArray(sheets) || sheets.length === 0) {
            throw new Error('At least one worksheet is required.');
        }

        const usedNames = new Set();
        const prepared = sheets.map((sheet) => ({
            ...sheet,
            name: safeSheetName(sheet.name, usedNames)
        }));

        const files = [
            { name: '[Content_Types].xml', data: utf8(contentTypes(prepared.length)) },
            { name: '_rels/.rels', data: utf8(ROOT_RELS) },
            { name: 'xl/workbook.xml', data: utf8(workbookXml(prepared)) },
            { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRels(prepared.length)) },
            { name: 'xl/styles.xml', data: utf8(STYLES_XML) }
        ];

        prepared.forEach((sheet, index) => {
            files.push({
                name: `xl/worksheets/sheet${index + 1}.xml`,
                data: utf8(sheetXml(sheet, index === 0))
            });
        });

        return zip(files, new Date());
    }

    global.RustyXlsx = { build, MIME };
})(typeof window !== 'undefined' ? window : globalThis);
