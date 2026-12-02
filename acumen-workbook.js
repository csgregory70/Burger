import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

function readZip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('The Mapping template is not an Excel workbook.');
  let offset = bytes.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error('The Mapping template ZIP is incomplete.');
    const method = bytes.readUInt16LE(offset + 10);
    const size = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.toString('utf8', offset + 46, offset + 46 + nameLength);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('The Mapping template uses unsupported ZIP compression.');
    files.set(name, method === 8 ? inflateRawSync(data) : data);
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return files;
}

function writeZip(files) {
  const contents = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [name, contentsOrText] of files) {
    const data = Buffer.from(contentsOrText);
    const compressed = deflateRawSync(data);
    const path = Buffer.from(name);
    const local = Buffer.alloc(30);
    const entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    contents.push(local, path, compressed);
    directory.push(entry, path);
    offset += local.length + path.length + compressed.length;
    directorySize += entry.length + path.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...contents, ...directory, end]);
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' };
const escapeXml = value => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/_x[0-9a-f]{4}_|[&<>"\r]/gi, match => entities[match] ?? '_x005F_' + match.slice(1));
const sheetDataPattern = /(<sheetData\b[^>]*>)([\s\S]*?)(<\/sheetData>)/;
const rowPattern = /<row\b[^>]*>[\s\S]*?<\/row>/g;

export function buildAcumenWorkbook(template, { events, links }) {
  const files = readZip(template);
  const stringsPath = 'xl/sharedStrings.xml';
  const sharedXml = files.get(stringsPath)?.toString('utf8');
  const sourceStrings = sharedXml?.match(/<si\b[^>]*>[\s\S]*?<\/si>/g);
  if (!sourceStrings) throw new Error('The Mapping template is missing its shared strings.');
  const shared = new Map();
  function addString(record) {
    if (!record) throw new Error('The Mapping template has an invalid shared string.');
    if (!shared.has(record)) shared.set(record, shared.size);
    return shared.get(record);
  }
  const keepStrings = xml => xml.replace(/(<c\b[^>]*\bt="s"[^>]*>\s*<v>)(\d+)(<\/v>)/g,
    (_, start, index, end) => start + addString(sourceStrings[Number(index)]) + end);

  function replaceRows(xml, rows) {
    const data = xml.match(sheetDataPattern);
    const original = data?.[2].match(rowPattern);
    if (!original || original.length < 2) throw new Error('The Mapping template is missing worksheet headers.');
    const headers = keepStrings(original.slice(0, 2).join(''));
    const styles = (original[2]?.match(/<c(?=\s|>)[^>]*>/g) ?? [])
      .slice(0, 12).map(cell => cell.match(/\bs="(\d+)"/)?.[0]);
    if (rows.length && styles.length !== 12) throw new Error('The Mapping template is missing its example column styles.');
    const body = rows.map((row, index) => '<row r="' + (index + 3) + '">' + row.map((value, column) => {
      const style = styles[column] ? ' ' + styles[column] : '';
      if (value === null || value === '') return '<c' + style + ' />';
      if (typeof value === 'number') return '<c' + style + '><v>' + value + '</v></c>';
      const index = addString('<si><t xml:space="preserve">' + escapeXml(value) + '</t></si>');
      return '<c' + style + ' t="s"><v>' + index + '</v></c>';
    }).join('') + '</row>').join('');
    return xml.replace(sheetDataPattern, (_, open, _old, close) => open + headers + body + close)
      .replace(/(<dimension\s+ref="A1:[A-Z]+)\d+(?=")/, (_, start) => start + (rows.length + 2));
  }

  for (const [number, rows] of [[1, events], [2, links], [3, null], [4, null], [5, []]]) {
    const path = 'xl/worksheets/sheet' + number + '.xml';
    const original = files.get(path)?.toString('utf8');
    if (!original) throw new Error('The Mapping template is missing a required sheet.');
    let sheet = rows === null ? keepStrings(original) : replaceRows(original, rows);
    if (number === 1) {
      sheet = sheet.replace('Validations!$B$1:$B$6', 'Validations!$C$1:$C$6')
        .replace('Validations!$D$1:$D$6', 'Validations!$E$1:$E$6')
        .replace(/([HRSJ])3:\1\d+/g, (_, column) => column + '3:' + column + '1048576')
        .replace('Triangle, Uniform, BetaPert, TriGen', 'Triangle, Normal, Uniform, BetaPert, TriGen');
    }
    files.set(path, sheet);
  }
  files.set(stringsPath, sharedXml.replace(/(<sst\b[^>]*>)[\s\S]*(<\/sst>)/,
    (_, start, end) => start.replace(/uniqueCount="\d+"/, 'uniqueCount="' + shared.size + '"') +
      [...shared.keys()].join('') + end));
  return writeZip(files);
}

export function buildRegisterWorkbook({ headers, rows }) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const documentRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const relationships = entries => xml + '<Relationships xmlns="' + packageRel + '">' + entries.join('') + '</Relationships>';
  const sizes = new Map([['ID', 10], ['Group', 25], ['Name', 30], ['Statement', 48], ['Owner', 20],
    ['Activity ID', 22], ['Trigger', 22], ['Mitigation Plan / Comments', 48]]);
  const cols = headers.map((header, index) => '<col min="' + (index + 1) + '" max="' + (index + 1) +
    '" width="' + (sizes.get(header) ?? 17) + '" customWidth="1"/>').join('');
  const styles = [
    [0, 0, 0], [1, 2, 0], [2, 0, 0], [0, 0, 164], [0, 0, 165], [2, 0, 164], [2, 0, 165],
  ].map(([font, fill, format]) => '<xf numFmtId="' + format + '" fontId="' + font + '" fillId="' + fill +
    '" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1">' +
    '<alignment vertical="top" wrapText="1"/></xf>').join('');
  function formatRow(values, number, removed) {
    const cells = values.map((value, index) => {
      const style = number === 1 ? 1 : removed ? 2 : 0;
      if (value === '' || value === null) return '<c s="' + style + '"/>';
      if (typeof value === 'number') {
        const numericStyle = headers[index] === 'Amount' ? (removed ? 5 : 3) :
          headers[index] === 'Duration' ? (removed ? 6 : 4) : style;
        return '<c s="' + numericStyle + '"><v>' + value + '</v></c>';
      }
      return '<c s="' + style + '" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(value) + '</t></is></c>';
    });
    return '<row r="' + number + '">' + cells.join('') + '</row>';
  }
  const data = formatRow(headers, 1, false) + rows.map(({ values, removed }, index) => formatRow(values, index + 2, removed)).join('');
  return writeZip(new Map([
    ['[Content_Types].xml', xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + contentType + 'sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + contentType + 'worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' + contentType + 'styles+xml"/></Types>'],
    ['_rels/.rels', relationships(['<Relationship Id="rId1" Type="' + documentRel + '/officeDocument" Target="xl/workbook.xml"/>'])],
    ['xl/workbook.xml', xml + '<workbook xmlns="' + main + '" xmlns:r="' + documentRel + '">' +
      '<sheets><sheet name="Register" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', relationships([
      '<Relationship Id="rId1" Type="' + documentRel + '/worksheet" Target="worksheets/sheet1.xml"/>',
      '<Relationship Id="rId2" Type="' + documentRel + '/styles" Target="styles.xml"/>',
    ])],
    ['xl/styles.xml', xml + '<styleSheet xmlns="' + main + '">' +
      '<numFmts count="2"><numFmt numFmtId="164" formatCode="$#,##0.00;-$#,##0.00"/>' +
      '<numFmt numFmtId="165" formatCode="0&quot; cd&quot;"/></numFmts>' +
      '<fonts count="3"><font><sz val="11"/><name val="Aptos"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font>' +
      '<font><strike/><sz val="11"/><name val="Aptos"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF435A70"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="7">' + styles + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', xml + '<worksheet xmlns="' + main + '"><dimension ref="A1:Q' + (rows.length + 1) +
      '"/><cols>' + cols + '</cols><sheetData>' + data + '</sheetData></worksheet>'],
  ]));
}
