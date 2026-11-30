const columns = [
  'ID', 'Group', 'Name', 'Statement', 'Activity ID',
  'Owner', 'Threat / Opportunity', 'Type', 'Amount', 'Duration',
  'Rating', 'Impact Rating', 'Mgmt. Factor', 'Priority Score',
  'Trigger', 'Strategy', 'Mitigation Plan / Comments',
];
const exposureGroup = 'Exposure';
const groups = [
  ['Identification', [1, 2, 3, 5, 4]],
  ['Impact', [6, 7, 8, 9]],
  [exposureGroup, [10, 11, 12, 13]],
  ['Response', [14, 15, 16]],
];
const wrappedColumns = new Set([2, 5, 14]);
const impactTypes = ['Cost', 'Schedule'];
const combinedImpactType = 'Cost and Schedule';
const textChoices = {
  Group: [
    'Commissioning & Handover',
    'Construction Execution',
    'Cost & Commercial',
    'Delete',
    'Design & Engineering',
    'External & Force-Majeure',
    'Governance & Contract',
    'Labor & Workforce',
    'Procurement & Supply Chain',
    'Quality Assurance & Testing',
    'Scope',
    'Subcontractor',
  ],
  'Threat / Opportunity': ['Threat', 'Opportunity'],
  Type: [...impactTypes, combinedImpactType],
  Strategy: ['Avoid', 'Accept', 'Mitigate', 'Transfer', 'Share'],
};
const impactTypeIndex = columns.indexOf('Type');
const impactAmountIndex = columns.indexOf('Amount');
const impactDurationIndex = columns.indexOf('Duration');
const groupIndex = columns.indexOf('Group');
const nameIndex = columns.indexOf('Name');
const strategyIndex = columns.indexOf('Strategy');
const mitigationPlanIndex = columns.indexOf('Mitigation Plan / Comments');
const removedIndex = columns.length;
const eventIdIndex = removedIndex + 1;
const pendingImpactTypes = new WeakMap();
const impactCurrency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const labels = ['Very Low', 'Low', 'Medium', 'High', 'Very High'];
const ratingCodes = ['VL', 'L', 'M', 'H', 'VH'];
const codeColors = { VL: 'green', L: 'light-green', M: 'yellow', H: 'amber', VH: 'red' };
const manageabilityColors = Object.fromEntries(ratingCodes.map((code, index) => [code, codeColors[ratingCodes.at(-index - 1)]]));
const riskStorageKey = 'risk-register.rows';
const titles = { register: 'Risk Register', matrix: 'Risk Matrix' };
const registerView = document.querySelector('#register-view');
const toggleAll = document.querySelector('#toggle-all');
const grid = document.querySelector('#grid');
const rowActions = document.querySelector('#risk-row-actions');
const rowMenu = document.querySelector('#risk-row-menu');
const editRiskButton = document.querySelector('#edit-risk');
const removeRiskButton = document.querySelector('#remove-risk');
const matrix = document.querySelector('#matrix');
const notice = document.querySelector('#notice');
const tabs = [...document.querySelectorAll('[data-view]')];
const collapsedGroups = new Set();
const riskRows = loadRiskRows();
const rowActionButtons = [];
const rowActionObserver = new ResizeObserver(positionRowActions);
let menuRisk;
let editingRisk;
let registerSort;
let view = 'register';

function append(parent, tag, text = '') {
  const element = document.createElement(tag);
  element.textContent = text ?? '';
  parent.append(element);
  return element;
}

function appendDisclosureArrow(control) {
  const arrow = append(control, 'span');
  arrow.className = 'disclosure-arrow';
  arrow.setAttribute('aria-hidden', 'true');
}

function loadRiskRows() {
  try {
    const rows = JSON.parse(window.localStorage.getItem(riskStorageKey));
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(row => Array.isArray(row) && Number.isSafeInteger(row[0]) &&
        (row.length === 16 || row.length === columns.length ||
          (row.length === eventIdIndex && row[removedIndex] === true) ||
          (row.length === eventIdIndex + 1 && typeof row[removedIndex] === 'boolean' &&
            Number.isSafeInteger(row[eventIdIndex]))))
      .map(row => row.length === 16 ? row.toSpliced(impactTypeIndex, 0, '') : row);
  } catch {
    return [];
  }
}

function saveRiskRows() {
  try {
    window.localStorage.setItem(riskStorageKey, JSON.stringify(riskRows));
    notice.textContent = '';
  } catch {
    notice.textContent = 'Browser storage is unavailable. Changes will last until you close or refresh this page.';
  }
}

function priorityScore(row) {
  if (typeof riskMatrix === 'undefined') return '';
  const impact = ratingCodes.indexOf(row[11]);
  const likelihood = riskMatrix.matrix.find(item => item[3] === row[10]);
  const manageability = riskMatrix.matrix.find(item => item[11] === row[12]);
  if (impact < 0 || !likelihood || !manageability) return '';
  return Math.round(likelihood[4 + impact] * (1 - manageability[12]));
}

function setRiskColor(element, color) {
  if (color) element.dataset.matrixColor = color;
  else delete element.dataset.matrixColor;
}

function updatePriorityScore(cell, risk) {
  const score = priorityScore(risk);
  cell.textContent = score;
  setRiskColor(cell, score >= 20 ? 'red' : score >= 10 ? 'yellow' : score > 0 ? 'green' : '');
}

function renderPriorityScore(cell, risk) {
  cell.className = 'analysis-value priority-score';
  updatePriorityScore(cell, risk);
}

function matchChoice(choices, value) {
  const text = String(value ?? '').trim().toLowerCase();
  return choices.find(choice => choice.toLowerCase() === text) ?? '';
}

function sortedRiskRows() {
  if (!registerSort) return riskRows;
  const { index, descending } = registerSort;
  const sortsText = index === groupIndex || index === strategyIndex;
  const valueFor = risk => {
    if (index === 0) return risk[0];
    if (index === 13) return priorityScore(risk);
    if (index === groupIndex) return matchChoice(textChoices.Group, risk[index]);
    if (index === strategyIndex) return matchChoice(textChoices.Strategy, risk[index]);
    const code = ratingCodes.indexOf(risk[index]);
    return code < 0 ? '' : code;
  };
  return [...riskRows].sort((first, second) => {
    const a = valueFor(first);
    const b = valueFor(second);
    if (a === '') return b === '' ? 0 : 1;
    if (b === '') return -1;
    const order = sortsText ? a.localeCompare(b, undefined, { sensitivity: 'base' }) : a - b;
    return descending ? -order : order;
  });
}

function appendColumnSort(heading, column, index, container = heading) {
  const selected = registerSort?.index === index;
  const nextDescending = selected && !registerSort.descending;
  const action = 'Sort ' + column + (nextDescending ? ' descending' : ' ascending');
  const arrow = selected ? (registerSort.descending ? '↓' : '↑') : '↕';
  const button = append(container, 'button', arrow);
  if (selected) heading.setAttribute('aria-sort', registerSort.descending ? 'descending' : 'ascending');
  button.className = 'sort-column';
  button.type = 'button';
  button.title = action;
  button.setAttribute('aria-label', action);
  button.dataset.sortColumn = index;
  button.addEventListener('click', () => {
    registerSort = { index, descending: nextDescending };
    renderRegister();
    grid.querySelector('[data-sort-column="' + index + '"]').focus({ preventScroll: true });
  });
}

function formatImpactValue(value, isAmount) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (isAmount) {
    if (!/^-?\$?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
    const amount = text.replace(/[$,]/g, '');
    return Number.isFinite(Number(amount)) ? impactCurrency.format(amount) : null;
  }
  const days = /^(-?)(\d*)(?:\.(\d*))?(?:\s*cd)?$/i.exec(text);
  if (!days) return null;
  const [, sign, whole, fraction = ''] = days;
  if (!whole && !fraction) return null;
  let rounded = BigInt(sign + (whole || '0'));
  if (/^[5-9]/.test(fraction)) rounded += sign ? -1n : 1n;
  return rounded + ' cd';
}

function impactSummary(risk) {
  const type = matchChoice(impactTypes, risk[impactTypeIndex]);
  if (!type) return '';
  const isAmount = type === 'Cost';
  const value = formatImpactValue(risk[isAmount ? impactAmountIndex : impactDurationIndex], isAmount);
  return value ? type + ' ' + value : type;
}

function responseSummary(risk) {
  const strategy = matchChoice(textChoices.Strategy, risk[strategyIndex]);
  const plan = String(risk[mitigationPlanIndex] ?? '').trim();
  return [strategy, plan].filter(Boolean).join(' - ');
}

function riskRemovalAction(risk) {
  if (risk[removedIndex]) return 'Reinstate';
  const impactType = matchChoice(impactTypes, risk[impactTypeIndex]);
  if (!impactType) return 'Delete';
  const complete = columns.every((label, index) => {
    if (index === 0 || label === 'Priority Score') return true;
    if (index === impactAmountIndex || index === impactDurationIndex) {
      const isAmount = index === impactAmountIndex;
      if (isAmount !== (impactType === 'Cost')) return true;
      const value = formatImpactValue(risk[index], isAmount);
      return Boolean(value && /[1-9]/.test(value));
    }
    if (index >= 10 && index <= 12) return ratingCodes.includes(risk[index]);
    if (textChoices[label]) return Boolean(matchChoice(textChoices[label], risk[index]));
    return Boolean(String(risk[index] ?? '').trim());
  });
  return complete ? 'Remove' : 'Delete';
}

function bindImpactFields(fields, risk, editing) {
  const typeField = fields.get(impactTypeIndex);
  const amountField = fields.get(impactAmountIndex);
  const durationField = fields.get(impactDurationIndex);
  const { input: select } = typeField;
  const storedType = () => matchChoice(impactTypes, risk[impactTypeIndex]);
  const storedValue = (index, isAmount) => formatImpactValue(risk[index], isAmount) ?? String(risk[index] ?? '');
  const validationMessage = (value, isAmount, required) => {
    if (value === null) return isAmount
      ? 'Enter an impact amount with up to two decimal places.'
      : 'Enter a number of calendar days. Decimals round to the nearest whole day.';
    if (required && (!value || !/[1-9]/.test(value))) {
      return isAmount ? 'Cost requires a nonzero impact amount.' : 'Schedule requires a nonzero impact duration.';
    }
    return '';
  };
  const updatePrint = () => {
    const type = storedType();
    typeField.printValue.textContent = type;
    amountField.printValue.textContent = type === 'Cost' ? storedValue(impactAmountIndex, true) : '';
    durationField.printValue.textContent = type === 'Schedule' ? storedValue(impactDurationIndex, false) : '';
  };
  const commit = (type, index, value) => {
    risk[impactTypeIndex] = type;
    if (index !== undefined) risk[index] = value;
    if (type !== 'Cost') risk[impactAmountIndex] = '';
    if (type !== 'Schedule') risk[impactDurationIndex] = '';
    pendingImpactTypes.delete(risk);
    updatePrint();
    saveRiskRows();
  };
  const bindValue = ({ input }, index, isAmount) => {
    const validate = value => {
      const message = validationMessage(value, isAmount, input.required);
      input.setCustomValidity(message);
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      return message;
    };
    const sync = () => {
      const active = select.value === (isAmount ? 'Cost' : 'Schedule');
      input.required = editing && active;
      input.disabled = !active;
      input.value = input.disabled ? '' : storedValue(index, isAmount);
      return validate(formatImpactValue(input.value, isAmount));
    };
    input.inputMode = 'decimal';
    if (!editing) return sync;
    input.addEventListener('focus', () => {
      const formatted = formatImpactValue(input.value, isAmount);
      if (formatted === null) return;
      input.value = isAmount ? formatted.replace(/[$,]/g, '') : formatted.replace(/ cd$/, '');
    });
    input.addEventListener('input', () => {
      if (input.disabled) return;
      const value = formatImpactValue(input.value, isAmount);
      if (!validate(value)) commit(select.value, index, value);
    });
    input.addEventListener('blur', () => {
      const message = validate(formatImpactValue(input.value, isAmount));
      sync();
      if (message) notice.textContent = message;
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) input.blur();
    });
    return sync;
  };
  const syncAmount = bindValue(amountField, impactAmountIndex, true);
  const syncDuration = bindValue(durationField, impactDurationIndex, false);
  select.value = (editing ? pendingImpactTypes.get(risk) : undefined) ?? storedType();
  syncAmount();
  syncDuration();
  updatePrint();
  if (!editing) return;
  select.addEventListener('input', () => {
    if (select.value === combinedImpactType) {
      const amount = formatImpactValue(risk[impactAmountIndex], true);
      const duration = formatImpactValue(risk[impactDurationIndex], false);
      splitImpactRisk(risk,
        validationMessage(amount, true, true) ? '' : amount,
        validationMessage(duration, false, true) ? '' : duration);
      return;
    }
    const amountMessage = syncAmount();
    const durationMessage = syncDuration();
    const message = select.value === 'Cost' ? amountMessage : select.value === 'Schedule' ? durationMessage : '';
    if (message) {
      commit('');
      pendingImpactTypes.set(risk, select.value);
      syncAmount();
      syncDuration();
      notice.textContent = message;
    } else if (select.value === 'Cost') {
      commit('Cost', impactAmountIndex, formatImpactValue(amountField.input.value, true));
    } else if (select.value === 'Schedule') {
      commit('Schedule', impactDurationIndex, formatImpactValue(durationField.input.value, false));
    } else {
      commit('');
    }
  });
}

function renderRiskRow(body, risk, visibleGroups, focusedRiskId) {
  const removed = risk[removedIndex] === true;
  const editing = !removed && risk === editingRisk;
  const displayId = 'R' + String(risk[0]).padStart(4, '0');
  const row = append(body, 'tr');
  row.classList.toggle('removed-risk', removed);
  const action = append(rowActions, 'button');
  action.type = 'button';
  action.className = 'round-action risk-row-action';
  action.title = 'Actions for risk ' + displayId + (removed ? ' (removed)' : '');
  action.setAttribute('aria-label', action.title);
  action.popoverTargetElement = rowMenu;
  action.addEventListener('click', () => {
    menuRisk = risk;
    editRiskButton.textContent = editing ? 'Done' : 'Edit';
    editRiskButton.disabled = removed;
    removeRiskButton.textContent = riskRemovalAction(risk);
    const bounds = action.getBoundingClientRect();
    rowMenu.style.left = bounds.right + 6 + 'px';
    rowMenu.style.setProperty('--row-menu-top', bounds.top + 'px');
  });
  rowActionButtons.push({ row, action, riskId: risk[0] });
  let nameInput;
  const impactFields = new Map();
  const id = append(row, 'th', displayId);
  id.scope = 'row';
  id.className = 'risk-id-cell';
  for (const group of visibleGroups) {
    if (!group.expanded) {
      const cell = append(row, 'td');
      if (group.label === 'Identification') cell.textContent = risk[nameIndex] ?? '';
      if (group.label === 'Impact') cell.textContent = impactSummary(risk);
      if (group.label === exposureGroup) renderPriorityScore(cell, risk);
      if (group.label === 'Response') cell.textContent = responseSummary(risk);
      continue;
    }
    group.indices.forEach(index => {
      const label = columns[index];
      const cell = append(row, 'td');
      if (index === 13) {
        renderPriorityScore(cell, risk);
        return;
      }
      const rating = index >= 10 && index <= 12;
      const fieldChoices = textChoices[label];
      const choices = rating ? ratingCodes : fieldChoices;
      const wraps = wrappedColumns.has(index);
      const type = choices ? 'select' : wraps || index === 3 || index === mitigationPlanIndex ? 'textarea' : 'input';
      const colors = index === 12 ? manageabilityColors : codeColors;
      const input = append(cell, type);
      input.hidden = removed;
      if (!editing) {
        if (type === 'select') input.disabled = true;
        else input.readOnly = true;
        input.tabIndex = -1;
      }
      if (rating) cell.className = 'analysis-value';
      if (choices) {
        for (const choice of ['', ...choices]) append(input, 'option', choice).value = choice;
      }
      if (type === 'textarea') input.rows = 2;
      if (wraps) input.className = 'wrapped-value';
      const storedValue = risk[index];
      input.value = fieldChoices ? matchChoice(fieldChoices, storedValue) : storedValue;
      if (rating) setRiskColor(input, colors[input.value]);
      input.setAttribute('aria-label', label + ' for risk ' + displayId);
      const printValue = append(cell, 'span', input.value);
      printValue.className = 'risk-print';
      if (!removed) printValue.setAttribute('aria-hidden', 'true');
      if (index === impactTypeIndex || index === impactAmountIndex || index === impactDurationIndex) {
        impactFields.set(index, { input, printValue });
        return;
      }
      if (!editing) return;
      input.addEventListener('input', () => {
        risk[index] = input.value;
        printValue.textContent = input.value;
        if (rating) {
          setRiskColor(input, colors[input.value]);
          const score = row.querySelector('.priority-score');
          if (score) updatePriorityScore(score, risk);
        }
        saveRiskRows();
      });
      if (index === nameIndex && risk[0] === focusedRiskId) nameInput = input;
    });
  }
  if (impactFields.size) bindImpactFields(impactFields, risk, editing);
  return nameInput;
}

function positionRowActions() {
  if (!rowActionButtons.length || registerView.hidden) return;
  const viewport = grid.getBoundingClientRect();
  const top = grid.querySelector('thead').getBoundingClientRect().bottom;
  const bottom = viewport.top + grid.clientTop + grid.clientHeight;
  rowActions.style.top = top - registerView.getBoundingClientRect().top + 'px';
  rowActions.style.height = Math.max(0, bottom - top) + 'px';
  for (const { row, action } of rowActionButtons) {
    const bounds = row.getBoundingClientRect();
    const buttonTop = bounds.top + (bounds.height - action.offsetHeight) / 2;
    action.style.top = buttonTop - top + 'px';
    action.style.visibility = buttonTop >= top && buttonTop + action.offsetHeight <= bottom ? 'visible' : 'hidden';
  }
}

function renderRegister(focusGroup, focusedRiskId) {
  rowMenu.hidePopover();
  rowActionObserver.disconnect();
  rowActionButtons.length = 0;
  rowActions.replaceChildren();
  const table = document.createElement('table');
  table.className = 'register';
  const widths = [7.5, 15, 16, 24, 9, 12, 11, 9, 9, 9, 9, 9, 9, 9, 13, 9, 24];
  let tableWidth = 0;
  let visibleColumns = 0;
  const visibleGroups = groups.map(([label, indices]) => {
    const expanded = !collapsedGroups.has(label);
    const collapsedWidth = label === exposureGroup ? 7 : label === 'Response' ? widths[mitigationPlanIndex] : 10;
    const groupWidths = expanded ? indices.map(index => widths[index]) : [collapsedWidth];
    return { label, expanded, indices: expanded ? indices : [], widths: groupWidths };
  });
  const hasExpandedGroups = visibleGroups.some(group => group.expanded);
  toggleAll.setAttribute('aria-expanded', String(hasExpandedGroups));
  toggleAll.title = hasExpandedGroups ? 'Collapse all column groups' : 'Expand all column groups';
  toggleAll.setAttribute('aria-label', toggleAll.title);
  for (const { label, expanded, widths: columnWidths } of [{ widths: [widths[0]] }, ...visibleGroups]) {
    const colgroup = append(table, 'colgroup');
    for (const width of columnWidths) {
      const column = append(colgroup, 'col');
      column.style.width = width + 'rem';
      if (label === exposureGroup && expanded) column.className = 'analysis-column';
    }
    tableWidth += columnWidths.reduce((sum, width) => sum + width, 0);
    visibleColumns += columnWidths.length;
  }
  table.style.setProperty('--register-width', tableWidth + 'rem');
  const head = append(table, 'thead');
  const groupRow = append(head, 'tr');
  const labelsRow = hasExpandedGroups ? append(head, 'tr') : null;
  const riskId = append(groupRow, 'th');
  riskId.className = 'risk-id-heading';
  riskId.scope = 'col';
  riskId.rowSpan = hasExpandedGroups ? 2 : 1;
  const idLabel = append(riskId, 'div');
  idLabel.className = 'risk-id-label';
  append(idLabel, 'span', columns[0]);
  appendColumnSort(riskId, columns[0], 0, idLabel);
  let buttonToFocus;
  for (const group of visibleGroups) {
    const { label, expanded, widths, indices } = group;
    const cell = append(groupRow, 'th');
    cell.className = 'group-heading';
    cell.scope = 'colgroup';
    cell.colSpan = widths.length;
    if (!expanded && hasExpandedGroups) cell.rowSpan = 2;
    const button = append(cell, 'button');
    if (label === exposureGroup) button.className = 'exposure-toggle';
    button.type = 'button';
    button.setAttribute('aria-expanded', String(expanded));
    appendDisclosureArrow(button);
    append(button, 'span', label);
    button.addEventListener('click', () => {
      if (expanded) collapsedGroups.add(label);
      else collapsedGroups.delete(label);
      renderRegister(label);
    });
    if (label === focusGroup) buttonToFocus = button;
    indices.forEach(index => {
      const column = columns[index];
      const heading = append(labelsRow, 'th', column);
      heading.scope = 'col';
      if (label === exposureGroup) {
        heading.className = 'analysis-heading';
      }
      if (label === exposureGroup || index === groupIndex || index === strategyIndex) {
        appendColumnSort(heading, column, index);
      }
    });
  }
  const body = append(table, 'tbody');
  let riskNameToFocus;
  for (const risk of sortedRiskRows()) {
    const nameInput = renderRiskRow(body, risk, visibleGroups, focusedRiskId);
    if (nameInput) riskNameToFocus = nameInput;
  }
  if (!riskRows.length) {
    const emptyRow = append(body, 'tr');
    append(emptyRow, 'td', 'No risks recorded.').colSpan = visibleColumns;
  }
  const scrollLeft = grid.scrollLeft;
  grid.replaceChildren(table);
  grid.scrollLeft = scrollLeft;
  rowActionObserver.observe(grid);
  rowActionObserver.observe(head);
  for (const { row } of rowActionButtons) rowActionObserver.observe(row);
  positionRowActions();
  buttonToFocus?.focus({ preventScroll: true });
  if (riskNameToFocus) {
    riskNameToFocus.focus();
  } else if (focusedRiskId !== undefined) {
    const target = rowActionButtons.find(({ riskId }) => riskId === focusedRiskId);
    if (target) {
      if (target.action.style.visibility !== 'visible') {
        target.row.scrollIntoView({ block: 'center', inline: 'nearest' });
        grid.scrollLeft = scrollLeft;
        positionRowActions();
      }
      target.action.focus({ preventScroll: true });
    }
  }
}

function renderMatrix({ matrix: ratings, scoreThresholds, severity }) {
  const cards = document.createDocumentFragment();
  function table(title, headers, rows, colors) {
    const card = append(cards, 'details');
    card.className = 'matrix-card';
    card.open = true;
    const summary = append(card, 'summary');
    appendDisclosureArrow(summary);
    append(summary, 'span', title);
    summary.id = title.toLowerCase().replaceAll(' ', '-');
    const wrap = append(card, 'div');
    wrap.className = 'table-scroll';
    const element = append(wrap, 'table');
    element.setAttribute('aria-labelledby', summary.id);
    const head = append(append(element, 'thead'), 'tr');
    for (const label of headers) append(head, 'th', label).scope = 'col';
    const body = append(element, 'tbody');
    rows.forEach((row, rowIndex) => {
      const tr = append(body, 'tr');
      append(tr, 'th', row[0]).scope = 'row';
      row.slice(1).forEach((value, columnIndex) => {
        const cell = append(tr, 'td', value);
        const color = colors[rowIndex]?.[columnIndex];
        if (color) cell.dataset.matrixColor = color;
      });
    });
    return element;
  }
  table('Impact severity', ['Impact', ...labels], [
    ['Cost', ...severity[0]], ['Schedule', ...severity[1]],
    ['Code', ...ratingCodes],
  ], [null, null, ratingCodes.map(code => codeColors[code])]);
  const scoreColor = score => score <= scoreThresholds.green ? 'green' : score <= scoreThresholds.yellow ? 'yellow' : 'red';
  const exposureTable = table('Acumen likelihood and score', ['Likelihood', 'Probability', 'Criteria', 'Code', ...labels],
    ratings.map(row => [row[1], row[2], row[0], row[3], ...row.slice(4, 9)]),
    ratings.map(row => [null, null, codeColors[row[3]], ...row.slice(4, 9).map(scoreColor)]));
  exposureTable.className = 'exposure-matrix';
  table('Manageability factor', ['Rating', ...ratings.map(row => row[10])], [
    ['Code', ...ratings.map(row => row[11])],
    ['Factor', ...ratings.map(row => row[12])],
  ], [ratings.map(row => manageabilityColors[row[11]])]);
  append(cards, 'p', 'The register multiplies each row’s Acumen matrix score by 1 minus the manageability factor and rounds to the nearest whole number.');
  matrix.replaceChildren(cards);
}

function render() {
  const title = document.querySelector('#view-title');
  title.textContent = titles[view];
  title.hidden = view === 'register';
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
  const showMatrix = view === 'matrix';
  toggleAll.hidden = showMatrix;
  registerView.hidden = showMatrix;
  matrix.hidden = !showMatrix;
  notice.textContent = showMatrix && typeof riskMatrix === 'undefined' ? 'The risk matrix could not load.' : '';
  if (showMatrix) rowMenu.hidePopover();
  else renderRegister();
}

grid.addEventListener('scroll', () => {
  rowMenu.hidePopover();
  positionRowActions();
});

toggleAll.addEventListener('click', () => {
  if (collapsedGroups.size === groups.length) {
    collapsedGroups.clear();
  } else {
    for (const [label] of groups) collapsedGroups.add(label);
  }
  renderRegister();
});

function finishEditing() {
  if (editingRisk) pendingImpactTypes.delete(editingRisk);
  editingRisk = undefined;
}

editRiskButton.addEventListener('click', () => {
  if (!menuRisk || menuRisk[removedIndex]) return;
  const startEditing = menuRisk !== editingRisk;
  finishEditing();
  if (startEditing) {
    editingRisk = menuRisk;
    collapsedGroups.delete('Identification');
  }
  renderRegister(undefined, menuRisk[0]);
});

function nextRiskId() {
  return riskRows.reduce((highest, risk) => Math.max(highest, risk[0]), 0) + 1;
}

function splitImpactRisk(risk, amount, duration) {
  const scheduleRisk = risk.slice(0, columns.length);
  scheduleRisk[0] = nextRiskId();
  scheduleRisk[impactTypeIndex] = 'Schedule';
  scheduleRisk[impactAmountIndex] = '';
  scheduleRisk[impactDurationIndex] = duration;

  risk[impactTypeIndex] = 'Cost';
  risk[impactAmountIndex] = amount;
  risk[impactDurationIndex] = '';
  if (risk[eventIdIndex] !== undefined) {
    for (const other of riskRows) {
      if (other !== risk && other[eventIdIndex] === risk[eventIdIndex]) {
        other.length = other[removedIndex] ? eventIdIndex : columns.length;
      }
    }
  }
  for (const row of [risk, scheduleRisk]) {
    row[removedIndex] = false;
    row[eventIdIndex] = risk[0];
  }
  pendingImpactTypes.delete(risk);
  riskRows.splice(riskRows.indexOf(risk) + 1, 0, scheduleRisk);
  saveRiskRows();
  renderRegister();
  const costRow = rowActionButtons.find(({ riskId }) => riskId === risk[0])?.row;
  costRow?.querySelector('input[aria-label^="Amount for risk "]')?.focus({ preventScroll: true });
}

function addRisk(row) {
  finishEditing();
  row[0] = nextRiskId();
  riskRows.push(row);
  saveRiskRows();
  collapsedGroups.delete('Identification');
  renderRegister(undefined, row[0]);
}

document.querySelector('#copy-risk').addEventListener('click', () => {
  if (menuRisk) addRisk(menuRisk.slice(0, columns.length));
});

removeRiskButton.addEventListener('click', () => {
  if (!menuRisk) return;
  const action = riskRemovalAction(menuRisk);
  const hasEnteredValues = menuRisk.slice(1, columns.length).some(value => String(value ?? '').trim());
  if (action === 'Delete' && hasEnteredValues &&
      !window.confirm('Permanently delete this incomplete record?')) return;

  if (editingRisk === menuRisk) finishEditing();
  let focusId = menuRisk[0];
  if (action === 'Delete') {
    const sorted = sortedRiskRows();
    const position = sorted.indexOf(menuRisk);
    focusId = (sorted[position + 1] ?? sorted[position - 1])?.[0];
    riskRows.splice(riskRows.indexOf(menuRisk), 1);
    menuRisk = undefined;
  } else if (action === 'Reinstate') {
    if (menuRisk[eventIdIndex] === undefined) menuRisk.length = columns.length;
    else menuRisk[removedIndex] = false;
  } else {
    menuRisk[removedIndex] = true;
  }
  saveRiskRows();
  renderRegister(undefined, focusId);
  if (focusId === undefined) document.querySelector('#add-risk').focus();
});

document.querySelector('#add-risk').addEventListener('click', () => {
  addRisk(Array(columns.length).fill(''));
});

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    view = tab.dataset.view;
    grid.scrollLeft = 0;
    render();
  });
}
for (const input of document.querySelectorAll('#project input')) {
  const key = 'risk-register.' + input.name;
  const printValue = input.nextElementSibling;
  try {
    input.value = window.localStorage.getItem(key) ?? '';
  } catch {
    // The browser can restrict storage when the page is opened as a local file.
  }
  printValue.textContent = input.value;
  input.addEventListener('input', () => {
    printValue.textContent = input.value;
    try {
      window.localStorage.setItem(key, input.value);
    } catch {
      // Editing and printing still work without storage.
    }
  });
}
document.querySelector('#print').addEventListener('click', () => window.print());
document.querySelector('#export-acumen').addEventListener('click', () => {
  const risks = riskRows.filter(row => !row[removedIndex] && row[groupIndex] !== 'Delete' &&
    row.slice(1, columns.length).some((value, index) => index + 1 !== 13 && String(value ?? '').trim()));
  const project = document.querySelector('#acumen-project').value.trim();
  try {
    const { bytes, estimatesToReview } = acumenExport.build(risks.map(row => ({
      id: row[0],
      eventId: row[eventIdIndex] ?? row[0],
      name: row[nameIndex],
      activityIds: row[columns.indexOf('Activity ID')],
      owner: row[columns.indexOf('Owner')],
      eventType: matchChoice(textChoices['Threat / Opportunity'], row[columns.indexOf('Threat / Opportunity')]),
      impactType: matchChoice(impactTypes, row[impactTypeIndex]),
      amount: formatImpactValue(row[impactAmountIndex], true)?.replace(/[$,]/g, '') || '',
      duration: formatImpactValue(row[impactDurationIndex], false)?.split(' ')[0] || '',
      likelihood: row[columns.indexOf('Rating')],
      severity: row[columns.indexOf('Impact Rating')],
      mitigation: row[mitigationPlanIndex],
    })), project);
    const file = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    const projectName = document.querySelector('#project-name').value.trim() || project;
    const filename = projectName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100);
    link.download = (filename ? filename + ' - ' : '') + 'Acumen Risk Register.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice.textContent = estimatesToReview.length
      ? 'Review activity-level impact estimates in Acumen for ' + estimatesToReview.join(', ') + '.'
      : 'Acumen risk register downloaded.';
  } catch (error) {
    notice.textContent = error.message;
  }
});
if (typeof riskMatrix !== 'undefined') renderMatrix(riskMatrix);
render();
