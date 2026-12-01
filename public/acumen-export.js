const acumenExport = (() => {
  const formats = [
    ['VL', 'Very Low', 'Up to 10%', 0, 0.1],
    ['L', 'Low', '10% to 25%', 0.1, 0.25],
    ['M', 'Medium', '25% to 50%', 0.25, 0.5],
    ['H', 'High', '50% to 75%', 0.5, 0.75],
    ['VH', 'Very High', '75% or higher', 0.75, 1],
  ].map(([code, name, range, min, max], index) => ({
    code, name, probability: name + ' (' + range + ')', min, max,
    level: index + 1, days: (index + 1) * 20, cost: (index + 1) * 5_000_000,
  }));
  const levels = new Map(formats.map(level => [level.code, level]));
  const currency = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const formatCost = level => level.name + ' ($' + currency.format(level.cost) + ')';
  const formatDays = level => level.name + ' (' + level.days + 'd)';
  const formatPercent = level => level.name + ' (' + level.days + '%)';

  const events = [
    ['Risk', 'Enabled', 'Absolute Mapping', 'ID', 'Type', 'Name', 'Shape'],
    ['Current', 'Probability', 'Schedule', '%', 'Cost', '%', 'Score'],
    ['Mitigation', 'Enabled', 'Description', 'Duration', 'Cost'],
    ['Mitigated', 'Probability', 'Schedule', 'Cost', 'Score'],
    ['Calendar Windows', 'No Splitting', 'Min Start', 'Likely Start', 'Max Start', 'Min Finish', 'Likely Finish', 'Max Finish'],
    ['Delay Penalty', 'Start Date', 'IsRecurring', 'Recurrence Amount', 'Recurrence Unit', 'Cost'],
    ['Correlation', 'Parent', 'Coefficient'],
    ['Custom', 'Owner Email'],
  ];
  const currentLinkColumns = [
    'Min Probability', 'Max Probability', 'Min Duration', 'Most Likely Duration', 'Max Duration',
    'Min Cost', 'Most Likely Cost', 'Max Cost',
  ];
  const links = [
    ['Mapping', 'Project', 'Activity', 'Risk', 'Parallel'],
    ['Current', ...currentLinkColumns],
    ['Mitigation', 'Duration', 'Cost'],
    ['Mitigated', ...currentLinkColumns],
  ];
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const calendar = [['', 'Risk Event ID'], ...months.map(month => [month, 'On', 'Prob', 'Min', 'Likely', 'Max'])];

  const text = value => String(value ?? '').trim();

  function impactAtPercent(baseline, percent) {
    if (!Number.isFinite(baseline) || baseline < 0 || !Number.isFinite(percent)) return NaN;
    return Number((baseline * percent / 100).toFixed(10));
  }

  function exportTables(risks, project, { preview = false, shape = 'BetaPert', activitiesById, severityBands } = {}) {
    if (!preview && !risks.length) throw new Error('Add a risk before exporting to Acumen.');
    const byEvent = new Map();
    for (const risk of risks) {
      const event = byEvent.get(risk.eventId) ?? [];
      event.push(risk);
      byEvent.set(risk.eventId, event);
    }

    const eventRows = [];
    const linkRows = [];
    const estimatesToReview = [];
    const percentFlag = preview ? 'Yes' : 'No';
    function impactPoints(value, baseline, band, limits, suffix = '') {
      if (!preview) return [value, value, value];
      const format = amount => {
        if (!Number.isFinite(amount)) return null;
        return suffix ? amount + suffix : amount;
      };
      const estimate = Number.parseFloat(value);
      if (shape === 'Normal') return [null, format(Math.round(estimate)), null];
      const lower = band ? impactAtPercent(baseline, band === 1 ? 0 : limits?.[band - 2]) : NaN;
      const upper = band ? impactAtPercent(baseline, limits?.[band - 1]) : NaN;
      const min = band ? Math.ceil(lower) : Math.round(estimate);
      const max = band ? Math.floor(upper) : Math.round(estimate);
      if (min > max) return [null, null, null];
      if (shape === 'Uniform') return [format(min), null, format(max)];

      let likely = Math.round(estimate);
      if (shape === 'BetaPert' && Number.isFinite(lower) && Number.isFinite(upper) && lower < upper) {
        if (estimate === lower || estimate === upper) likely = Math.round(lower + (upper - lower) / 2);
        likely = min + 1 <= max - 1 ? Math.min(max - 1, Math.max(min + 1, likely)) : NaN;
      } else {
        if (Number.isFinite(min)) likely = Math.max(min, likely);
        if (Number.isFinite(max)) likely = Math.min(max, likely);
      }
      return [format(min), format(likely), format(max)];
    }
    eventLoop: for (const [eventId, parts] of byEvent) {
      const id = 'R' + eventId;
      const name = parts.map(part => text(part.name)).find(Boolean);
      const types = new Set(parts.map(part => part.eventType).filter(Boolean));
      const likelihoods = new Set(parts.map(part => levels.get(part.likelihood)).filter(Boolean));
      const [eventType] = types;
      const [likelihood] = likelihoods;
      if (!name || !eventType || !likelihood) {
        if (!preview) throw new Error(id + ' needs a name, Threat or Opportunity, and a likelihood rating.');
        continue;
      }
      if (types.size > 1 || likelihoods.size > 1) {
        if (!preview) throw new Error(id + ' has linked cost and schedule rows with different event types or likelihood ratings.');
        continue;
      }

      const activities = new Map();
      let costLevel;
      let scheduleLevel;
      let needsReview = false;
      for (const part of parts) {
        const ids = [...new Set(text(part.activityIds).split(/[,;\r\n]+/).map(text).filter(Boolean))];
        if (!preview && ids.length && !project) throw new Error('Enter the Acumen Project ID to export activity links.');
        const cost = part.impactType !== 'Schedule' && text(part.amount) ? Number(part.amount) : null;
        const days = part.impactType !== 'Cost' && text(part.duration) ? Number(part.duration) : null;
        if ((cost !== null && !Number.isFinite(cost)) || (days !== null && !Number.isSafeInteger(days))) {
          if (!preview) throw new Error('Check the impact estimate for R' + part.id + '.');
          continue eventLoop;
        }
        const severity = levels.get(part.severity);
        if (part.impactType === 'Cost' || cost) {
          const level = severity ?? impactLevel(cost, 'cost');
          if ((level?.level ?? 0) > (costLevel?.level ?? 0)) costLevel = level;
        }
        if (part.impactType === 'Schedule' || days) {
          const level = severity ?? impactLevel(days, 'days');
          if ((level?.level ?? 0) > (scheduleLevel?.level ?? 0)) scheduleLevel = level;
        }
        if (ids.length !== 1 && (cost || days)) needsReview = true;
        for (const activity of ids) {
          const mapping = activities.get(activity) ?? {};
          if (preview && (part.impactType === 'Schedule' || days !== null)) {
            mapping.durationBand = severity?.level;
          }
          if (preview && (part.impactType === 'Cost' || cost !== null)) {
            mapping.costBand = severity?.level;
          }
          if (ids.length === 1) {
            if (cost !== null) mapping.cost = Math.abs(cost);
            if (days !== null) mapping.days = Math.abs(days) + 'd';
          }
          activities.set(activity, mapping);
        }
      }

      const schedule = scheduleLevel ? formatDays(scheduleLevel) : 'Negligible';
      const cost = costLevel ? formatCost(costLevel) : 'Negligible';
      const score = likelihood.level * Math.max(scheduleLevel?.level ?? 0, costLevel?.level ?? 0);
      const mitigation = [...new Set(parts.map(part => text(part.mitigation)).filter(Boolean))].join('\n');
      const owner = parts.map(part => text(part.owner)).find(value => /^[^\s@]+@[^\s@]+$/.test(value));
      eventRows.push([
        'Yes', 'No', id, eventType, name, shape,
        likelihood.probability, schedule, percentFlag, cost, percentFlag, score,
        'No', mitigation, '0d', 0, likelihood.name, schedule, cost, score,
        ...Array(13).fill(null), 0, owner,
      ]);
      for (const [activity, mapping] of activities) {
        const duration = mapping.days ?? (scheduleLevel ? null : '0d');
        const amount = mapping.cost ?? (costLevel ? null : 0);
        const baseline = activitiesById?.get(activity);
        const current = [
          likelihood.min, likelihood.max,
          ...impactPoints(duration, baseline?.originalDurationDays, mapping.durationBand, severityBands?.schedule, 'd'),
          ...impactPoints(amount, baseline?.totalCost, mapping.costBand, severityBands?.cost),
        ];
        linkRows.push([project, activity, id, 'No', ...current, '0d', 0, ...current]);
      }
      if (needsReview) estimatesToReview.push(id);
    }
    return {
      tables: [
        { name: 'Events', groups: events, rows: eventRows },
        { name: 'Links', groups: links, rows: linkRows },
      ],
      estimatesToReview,
    };
  }

  function impactLevel(value, field) {
    if (!value) return undefined;
    return formats.find(level => Math.abs(value) <= level[field]) ?? formats.at(-1);
  }

  function templateXml() {
    const impacts = [['Schedule', 'days', '<Suffix>d</Suffix>'], ['Cost', 'cost', '<Prefix>$</Prefix>']];
    const impactCells = field => formats.map(level => '<ImpactCell><Index>' + level.level +
      '</Index><ImpactName>' + level.name + '</ImpactName><Value>' + level[field] + '</Value></ImpactCell>').join('');
    const impactXml = impacts.map(([name, field, unit]) => '<RiskImpact><Name>' + name + '</Name><Type>' + name +
      '</Type><IsRelative>false</IsRelative><ImpactCells>' + impactCells(field) +
      '</ImpactCells><ImpactCellsRelative>' + impactCells('days') + '</ImpactCellsRelative>' + unit + '</RiskImpact>').join('');
    const ratings = formats.toReversed().map(probability => {
      const scores = formats.map(impact => '<ProbabilityImpactCell><ImpactName>' + impact.name +
        '</ImpactName><Value>' + probability.level * impact.level + '</Value></ProbabilityImpactCell>').join('');
      return '<RiskProbabilityImpact><Name>' + probability.name + '</Name><MinValue>' + probability.min +
        '</MinValue><MaxValue>' + probability.max + '</MaxValue><ProbabilityImpactCells>' + scores +
        '</ProbabilityImpactCells></RiskProbabilityImpact>';
    }).join('');
    const ranges = formats.map(level => '<string>' + level.name + '</string>').join('');
    return '<?xml version="1.0"?><RiskEventTemplate xmlns="http://schemas.projectacumen.com/fuse/risk" ' +
      'xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<Impacts>' + impactXml + '</Impacts><UserDefinedFields /><NumberOfImpactRanges>5</NumberOfImpactRanges>' +
      '<ImpactRanges>' + ranges + '</ImpactRanges><NumberOfProbabilityImpacts>5</NumberOfProbabilityImpacts>' +
      '<ProbabilityImpacts>' + ratings + '</ProbabilityImpacts><FirstThresholdMaxValue>0</FirstThresholdMaxValue>' +
      '<SecondThresholdMaxValue>0</SecondThresholdMaxValue><Version>2</Version><Thresholds>' +
      '<Threshold><HexColor>#FF008000</HexColor><UpperBound>8</UpperBound></Threshold>' +
      '<Threshold><HexColor>#FFFFFF00</HexColor><UpperBound>16</UpperBound></Threshold>' +
      '<Threshold><HexColor>#FFFF0000</HexColor><UpperBound xsi:nil="true" /></Threshold>' +
      '</Thresholds></RiskEventTemplate>';
  }

  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' };
  const escapeXml = value => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/_x[0-9a-f]{4}_|[&<>"\r]/gi, match => entities[match] ?? '_x005F_' + match.slice(1));

  function columnName(index) {
    let letters = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      letters = String.fromCharCode(65 + (n - 1) % 26) + letters;
    }
    return letters;
  }

  function worksheet(table, sharedStrings) {
    const { groups, rows, anchorsOnly } = table;
    const merges = [];
    let offset = 0;
    const headers = groups ? [
      groups.flatMap(([group, ...columns]) => {
        if (columns.length > 1) {
          merges.push(columnName(offset) + '1:' + columnName(offset + columns.length - 1) + '1');
        }
        offset += columns.length;
        return columns.map((_, index) => anchorsOnly && index ? '' : group);
      }),
      groups.flatMap(([, ...columns]) => columns),
    ] : [];
    const contents = [...headers, ...rows].map((row, index) => {
      const line = index + 1;
      const cells = row.map((value, column) => {
        if (value == null || value === '') return '';
        const address = columnName(column) + line;
        if (typeof value === 'number') return '<c r="' + address + '"><v>' + value + '</v></c>';
        if (value.length > 32767) throw new Error('An Acumen cell exceeds the Excel limit of 32,767 characters.');
        if (!sharedStrings.has(value)) sharedStrings.set(value, sharedStrings.size);
        return '<c r="' + address + '" t="s"><v>' + sharedStrings.get(value) + '</v></c>';
      }).join('');
      return '<row r="' + line + '">' + cells + '</row>';
    }).join('');
    const mergedCells = merges.length ? '<mergeCells count="' + merges.length + '">' +
      merges.map(range => '<mergeCell ref="' + range + '" />').join('') + '</mergeCells>' : '';
    return xmlHeader + '<worksheet xmlns="' + spreadsheet + '"><sheetData>' + contents +
      '</sheetData>' + mergedCells + '</worksheet>';
  }

  function workbook(exportedTables) {
    const validationRows = formats.toReversed().map(level => [
      level.probability, formatDays(level), formatPercent(level), formatCost(level), formatPercent(level),
    ]);
    validationRows.push(Array(5).fill('Negligible'));
    const tables = [
      ...exportedTables,
      { name: 'Template', hidden: true, rows: [[templateXml()]] },
      { name: 'Validations', hidden: true, rows: validationRows },
      { name: 'Calendar Event Details', groups: calendar, rows: [], anchorsOnly: true },
    ];
    const strings = new Map();
    const files = tables.map((table, index) => [
      'xl/worksheets/sheet' + (index + 1) + '.xml', worksheet(table, strings),
    ]);
    const sheetNames = tables.map(({ name, hidden }, index) => {
      const id = index + 1;
      return '<sheet name="' + name + '" sheetId="' + id + '" r:id="rId' + id + '"' +
        (hidden ? ' state="veryHidden"' : '') + ' />';
    }).join('');
    const relation = (id, type, target) => '<Relationship Id="rId' + id + '" Type="' + officeRelations +
      '/' + type + '" Target="' + target + '" />';
    const relations = elements => xmlHeader + '<Relationships xmlns="' + packageRelations + '">' +
      elements + '</Relationships>';
    const override = (path, type) => '<Override PartName="/' + path + '" ContentType="' + contentType + type + '+xml" />';
    const types = files.map(([path]) => override(path, 'worksheet')).join('');
    const workbookLinks = files.map(([path], index) => relation(index + 1, 'worksheet', path.slice(3))).join('');
    const shared = [...strings.keys()].map(value => '<si><t xml:space="preserve">' + escapeXml(value) + '</t></si>').join('');
    files.push(
      ['[Content_Types].xml', xmlHeader + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />' +
        '<Default Extension="xml" ContentType="application/xml" />' + types + override('xl/workbook.xml', 'sheet.main') +
        override('xl/sharedStrings.xml', 'sharedStrings') + '</Types>'],
      ['_rels/.rels', relations(relation(1, 'officeDocument', 'xl/workbook.xml'))],
      ['xl/workbook.xml', xmlHeader + '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + officeRelations +
        '"><sheets>' + sheetNames + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', relations(workbookLinks + relation(6, 'sharedStrings', 'sharedStrings.xml'))],
      ['xl/sharedStrings.xml', xmlHeader + '<sst xmlns="' + spreadsheet + '" uniqueCount="' + strings.size + '">' + shared + '</sst>'],
    );
    return zip(files);
  }

  // An XLSX package is a ZIP archive. Storing the entries avoids a browser dependency.
  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    return value;
  });

  function zip(files) {
    const encoder = new TextEncoder();
    const records = files.map(([path, contents]) => {
      const name = encoder.encode(path);
      const data = encoder.encode(contents);
      let crc = 0xffffffff;
      for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      return { name, data, crc: (crc ^ 0xffffffff) >>> 0 };
    });
    const directoryStart = records.reduce((size, { name, data }) => size + 30 + name.length + data.length, 0);
    const directorySize = records.reduce((size, { name }) => size + 46 + name.length, 0);
    const bytes = new Uint8Array(directoryStart + directorySize + 22);
    const fields = new DataView(bytes.buffer);
    const word = (offset, value) => fields.setUint16(offset, value, true);
    const dword = (offset, value) => fields.setUint32(offset, value, true);
    let local = 0;
    let central = directoryStart;
    for (const { name, data, crc } of records) {
      dword(local, 0x04034b50);
      word(local + 4, 20);
      word(local + 12, 33); // DOS date 1980-01-01.
      dword(local + 14, crc);
      dword(local + 18, data.length);
      dword(local + 22, data.length);
      word(local + 26, name.length);
      bytes.set(name, local + 30);
      bytes.set(data, local + 30 + name.length);

      dword(central, 0x02014b50);
      word(central + 4, 20);
      word(central + 6, 20);
      word(central + 14, 33);
      dword(central + 16, crc);
      dword(central + 20, data.length);
      dword(central + 24, data.length);
      word(central + 28, name.length);
      dword(central + 42, local);
      bytes.set(name, central + 46);
      local += 30 + name.length + data.length;
      central += 46 + name.length;
    }
    dword(central, 0x06054b50);
    word(central + 8, records.length);
    word(central + 10, records.length);
    dword(central + 12, directorySize);
    dword(central + 16, directoryStart);
    return bytes;
  }

  return {
    build(risks, project) {
      const { tables, estimatesToReview } = exportTables(risks, project);
      return { bytes: workbook(tables), estimatesToReview };
    },
    preview(risks, project, options) {
      return exportTables(risks, project, { ...options, preview: true }).tables;
    },
  };
})();
