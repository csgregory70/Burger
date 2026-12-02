const columns = [
  'ID', 'Group', 'Name', 'Statement', 'Activity ID',
  'Owner', 'Threat / Opportunity', 'Type', 'Amount', 'Duration',
  'Likelihood', 'Impact', 'Mgmt. Factor', 'Priority Score',
  'Trigger', 'Strategy', 'Mitigation Plan / Comments',
];
const exposureGroup = 'Exposure';
const groups = [
  ['Identification', [1, 2, 3, 5, 4]],
  [exposureGroup, [6, 7, 11, 10, 12, 13]],
  ['Impact', [8, 9]],
  ['Response', [14, 15, 16]],
];
const analysisColumns = new Set([10, 11, 12, 13]);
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
const impactRatingIndex = columns.indexOf('Impact');
const threatOpportunityIndex = columns.indexOf('Threat / Opportunity');
const groupIndex = columns.indexOf('Group');
const nameIndex = columns.indexOf('Name');
const ownerIndex = columns.indexOf('Owner');
const activityIdIndex = columns.indexOf('Activity ID');
const strategyIndex = columns.indexOf('Strategy');
const mitigationPlanIndex = columns.indexOf('Mitigation Plan / Comments');
const removedIndex = columns.length;
const eventIdIndex = removedIndex + 1;
const pendingImpactTypes = new WeakMap();
const impactCurrency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const scheduleShapes = ['Triangle', 'Normal', 'Uniform', 'BetaPert', 'TriGen'];
const defaultShape = 'BetaPert';
const defaultUncertainty = 'Realistic';
const uncertaintyChoices = ['Very Conservative', 'Conservative', 'Realistic', 'Aggressive', 'Very Aggressive'];
const wbsExpansion = new Map();
const filteredWbsExpansion = new Map();
const unassignedWbs = { id: 'unassigned', name: 'Unassigned WBS' };
const removedScheduleIds = new Set();
const labels = ['Very Low', 'Low', 'Medium', 'High', 'Very High'];
const ratingCodes = ['VL', 'L', 'M', 'H', 'VH'];
const codeColors = { VL: 'green', L: 'light-green', M: 'yellow', H: 'amber', VH: 'red' };
const manageabilityColors = Object.fromEntries(ratingCodes.map((code, index) => [code, codeColors[ratingCodes.at(-index - 1)]]));
const riskStorageKey = 'risk-register.rows';
const scheduleStorageKey = 'risk-register.xer-schedule';
const titles = { register: 'Register', matrix: 'Matrix', schedule: 'Mapping' };
const registerView = document.querySelector('#register-view');
const registerPrint = document.querySelector('#register-print');
const printButton = document.querySelector('#print');
const exportRegister = document.querySelector('#export-register');
const registerFilters = document.querySelector('#register-filters');
const registerFilterInputs = [...registerFilters.querySelectorAll('input')];
const grid = document.querySelector('#grid');
const rowActions = document.querySelector('#risk-row-actions');
const rowMenu = document.querySelector('#risk-row-menu');
const editRiskButton = document.querySelector('#edit-risk');
const removeRiskButton = document.querySelector('#remove-risk');
const matrix = document.querySelector('#matrix');
const exportMapping = document.querySelector('#export-mapping');
const scheduleView = document.querySelector('#schedule-view');
const scheduleGrid = document.querySelector('#schedule-grid');
const scheduleEmpty = document.querySelector('#schedule-empty');
const scheduleFilters = document.querySelector('#schedule-filters');
const scheduleFilterInputs = [...scheduleFilters.querySelectorAll('input')];
const scheduleNoMatch = document.querySelector('#schedule-no-match');
const scheduleRowMenu = document.querySelector('#schedule-row-menu');
const toggleScheduleRow = scheduleRowMenu.querySelector('button');
const notice = document.querySelector('#notice');
const tabs = [...document.querySelectorAll('[data-view]')];
const collapsedGroups = new Set(groups.map(([label]) => label));
const riskRows = loadRiskRows();
const rowActionButtons = [];
const rowActionObserver = new ResizeObserver(positionRowActions);
let menuRisk;
let editingRisk;
let registerSort;
const filePreview = location.protocol === 'file:';
let view = location.hash === '#schedule' || (filePreview && !location.hash) ? 'schedule' : 'register';
let importedSchedule;
let wbsDefinitions = new Map();
let removedWbsIds = new Set();
let selectedScheduleRow;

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
  const impact = ratingCodes.indexOf(row[impactRatingIndex]);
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
  cell.textContent = cell.classList.contains('exposure-summary') ? exposureSummary(risk, score) : score;
  setRiskColor(cell, score >= 20 ? 'red' : score >= 10 ? 'yellow' : score > 0 ? 'green' : '');
}

function renderPriorityScore(cell, risk, collapsed = false) {
  cell.className = 'analysis-value priority-score';
  if (collapsed) cell.classList.add('exposure-summary');
  updatePriorityScore(cell, risk);
}

function matchChoice(choices, value) {
  const text = String(value ?? '').trim().toLowerCase();
  return choices.find(choice => choice.toLowerCase() === text) ?? '';
}

function exposureSummary(risk, score) {
  const classification = matchChoice(textChoices['Threat / Opportunity'], risk[threatOpportunityIndex]);
  return [classification === 'Opportunity' ? 'Oppr' : classification, score]
    .filter(value => value !== '')
    .join(' - ');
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

function parseActivityIds(value) {
  return String(value ?? '').split(/[,;\r\n]+/).map(id => id.trim()).filter(Boolean);
}

function activeActivityLinks(value) {
  const ids = parseActivityIds(value);
  const active = ids.filter(id => !removedScheduleIds.has(id));
  return active.length === ids.length ? String(value ?? '') : active.join(', ');
}

function impactBaseline(risk, isAmount) {
  const ids = new Set(parseActivityIds(activeActivityLinks(risk[activityIdIndex])));
  if (!ids.size || !importedSchedule) return null;
  const field = isAmount ? 'totalCost' : 'originalDurationDays';
  let total = 0;
  for (const activity of importedSchedule.activities) {
    if (!ids.has(activity.id)) continue;
    const value = activity[field];
    if (!Number.isFinite(value) || value < 0) return null;
    total += value;
    ids.delete(activity.id);
    if (!ids.size) return total > 0 ? total : null;
  }
  return null;
}

function estimateNumber(estimate) {
  return Number(estimate.replace(/[$,]| cd$/g, ''));
}

function impactFromEstimate(estimate, isAmount, baseline) {
  if (!baseline || !estimate || typeof riskMatrix === 'undefined') return '';
  const [lowMin, lowMax, mediumMax, veryHighMin] = riskMatrix.severity[isAmount ? 'cost' : 'schedule'];
  const percent = Math.abs(estimateNumber(estimate)) / baseline * 100;
  const tolerance = 1e-10;
  if (percent < lowMin - tolerance) return 'VL';
  if (percent <= lowMax + tolerance) return 'L';
  if (percent <= mediumMax + tolerance) return 'M';
  return percent < veryHighMin - tolerance ? 'H' : 'VH';
}

function estimateFromImpact(risk, code, isAmount) {
  const level = ratingCodes.indexOf(code);
  if (level < 0 || typeof riskMatrix === 'undefined') return '';
  const baseline = impactBaseline(risk, isAmount);
  if (!baseline) return '';
  const [lowMin, lowMax, mediumMax, veryHighMin] = riskMatrix.severity[isAmount ? 'cost' : 'schedule'];
  const percent = [lowMin / 2, lowMax, mediumMax, (mediumMax + veryHighMin) / 2, veryHighMin][level];
  const current = formatImpactValue(risk[isAmount ? impactAmountIndex : impactDurationIndex], isAmount);
  const sign = current && estimateNumber(current) < 0 ? -1 : 1;
  const raw = baseline * (percent / 100);
  const precision = isAmount ? 100 : 1;
  for (const units of [Math.round(raw * precision), Math.floor(raw * precision), Math.ceil(raw * precision)]) {
    if (!units) continue;
    const estimate = formatImpactValue((sign * units / precision).toFixed(isAmount ? 2 : 0), isAmount);
    if (impactFromEstimate(estimate, isAmount, baseline) === code) return estimate;
  }
  return '';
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

function bindImpactFields(fields, risk, editing, row) {
  const typeField = fields.get(impactTypeIndex);
  const amountField = fields.get(impactAmountIndex);
  const durationField = fields.get(impactDurationIndex);
  const impactField = fields.get(impactRatingIndex);
  const collapsedImpact = row.querySelector('.impact-summary');
  const collapsedExposure = row.querySelector('.exposure-summary');
  const select = typeField?.input;
  const storedType = () => matchChoice(impactTypes, risk[impactTypeIndex]);
  const currentType = () => select?.value ?? pendingImpactTypes.get(risk) ?? storedType();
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
  const updateImpactDisplay = () => {
    const type = storedType();
    if (typeField) typeField.printValue.textContent = type;
    if (amountField) amountField.printValue.textContent = type === 'Cost' ? storedValue(impactAmountIndex, true) : '';
    if (durationField) durationField.printValue.textContent = type === 'Schedule' ? storedValue(impactDurationIndex, false) : '';
    if (collapsedImpact) collapsedImpact.textContent = impactSummary(risk);
    if (collapsedExposure) updatePriorityScore(collapsedExposure, risk);
  };
  const setImpact = code => {
    risk[impactRatingIndex] = code;
    if (impactField) {
      impactField.input.value = code;
      impactField.printValue.textContent = code;
      setRiskColor(impactField.input, codeColors[code]);
      const score = row.querySelector('.priority-score');
      if (score) updatePriorityScore(score, risk);
    }
  };
  const commit = (type, index, value) => {
    if (storedType() !== type) unlinkImpactRisk(risk);
    risk[impactTypeIndex] = type;
    if (index !== undefined) risk[index] = value;
    if (type !== 'Cost') risk[impactAmountIndex] = '';
    if (type !== 'Schedule') risk[impactDurationIndex] = '';
    pendingImpactTypes.delete(risk);
    updateImpactDisplay();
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
      const active = currentType() === (isAmount ? 'Cost' : 'Schedule');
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
      if (validate(value)) return;
      const code = impactFromEstimate(value, isAmount, impactBaseline(risk, isAmount));
      if (code) setImpact(code);
      commit(currentType(), index, value);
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
  const syncAmount = amountField && bindValue(amountField, impactAmountIndex, true);
  const syncDuration = durationField && bindValue(durationField, impactDurationIndex, false);
  const syncEstimates = () => {
    syncAmount?.();
    syncDuration?.();
  };
  if (select) select.value = (editing ? pendingImpactTypes.get(risk) : undefined) ?? storedType();
  syncEstimates();
  updateImpactDisplay();
  if (!editing) return;
  impactField?.input.addEventListener('input', () => {
    const code = impactField.input.value;
    setImpact(code);
    const type = currentType();
    if (type && code) {
      const isAmount = type === 'Cost';
      const estimate = estimateFromImpact(risk, code, isAmount);
      if (estimate) {
        commit(type, isAmount ? impactAmountIndex : impactDurationIndex, estimate);
        syncEstimates();
        return;
      }
      saveRiskRows();
      notice.textContent = impactBaseline(risk, isAmount)
        ? 'This impact band has no nonzero estimate at the supported precision.'
        : 'Link activities with a ' + (isAmount ? 'budgeted cost' : 'planned duration') + ' to calculate the estimate.';
      return;
    }
    saveRiskRows();
  });
  select?.addEventListener('input', () => {
    const type = select.value;
    if (type === combinedImpactType) {
      const amount = formatImpactValue(risk[impactAmountIndex], true);
      const duration = formatImpactValue(risk[impactDurationIndex], false);
      splitImpactRisk(risk,
        validationMessage(amount, true, true) ? estimateFromImpact(risk, risk[impactRatingIndex], true) : amount,
        validationMessage(duration, false, true) ? estimateFromImpact(risk, risk[impactRatingIndex], false) : duration);
      return;
    }
    if (!type) {
      commit('');
      syncEstimates();
      return;
    }
    const isAmount = type === 'Cost';
    const index = isAmount ? impactAmountIndex : impactDurationIndex;
    const stored = formatImpactValue(risk[index], isAmount);
    const value = stored === '' ? estimateFromImpact(risk, risk[impactRatingIndex], isAmount) : stored;
    const message = validationMessage(value, isAmount, true);
    if (message) {
      commit('');
      pendingImpactTypes.set(risk, type);
      notice.textContent = message;
    } else {
      commit(type, index, value);
    }
    syncEstimates();
  });
}

function positionActionMenu(menu, button) {
  const bounds = button.getBoundingClientRect();
  menu.style.left = bounds.right + 6 + 'px';
  menu.style.setProperty('--row-menu-top', bounds.top + 'px');
}

function formatRiskId(id) {
  return 'R' + String(id).padStart(4, '0');
}

function renderRiskRow(body, risk, visibleGroups, focusedRiskId, printing) {
  const removed = risk[removedIndex] === true;
  const editing = !printing && !removed && risk === editingRisk;
  const displayId = formatRiskId(risk[0]);
  const row = append(body, 'tr');
  row.classList.toggle('removed-risk', removed);
  if (!printing) {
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
      positionActionMenu(rowMenu, action);
    });
    rowActionButtons.push({ row, action, riskId: risk[0] });
  }
  let nameInput;
  const impactFields = new Map();
  const id = append(row, 'th', displayId);
  id.scope = 'row';
  id.className = 'risk-id-cell';
  for (const group of visibleGroups) {
    if (!group.expanded) {
      const cell = append(row, 'td');
      if (group.label === 'Identification') cell.textContent = risk[nameIndex] ?? '';
      if (group.label === 'Impact') {
        cell.className = 'impact-summary';
        cell.textContent = impactSummary(risk);
      }
      if (group.label === exposureGroup) renderPriorityScore(cell, risk, true);
      if (group.label === 'Response') cell.textContent = responseSummary(risk);
      cell.classList.add('collapsed-summary');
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
      if (index === activityIdIndex) input.setAttribute('list', 'schedule-activities');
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
      const storedValue = index === activityIdIndex ? activeActivityLinks(risk[index]) : risk[index];
      input.value = fieldChoices ? matchChoice(fieldChoices, storedValue) : storedValue;
      if (rating) setRiskColor(input, colors[input.value]);
      input.setAttribute('aria-label', label + ' for risk ' + displayId);
      const printValue = append(cell, 'span', input.value);
      printValue.className = 'risk-print';
      if (!removed && !printing) printValue.setAttribute('aria-hidden', 'true');
      if (index === impactTypeIndex || index === impactAmountIndex || index === impactDurationIndex ||
          index === impactRatingIndex) {
        impactFields.set(index, { input, printValue });
        return;
      }
      if (!editing) return;
      if (index === activityIdIndex) {
        input.addEventListener('blur', () => {
          input.value = activeActivityLinks(risk[index]);
        });
      }
      input.addEventListener('input', () => {
        risk[index] = input.value;
        printValue.textContent = index === activityIdIndex ? activeActivityLinks(input.value) : input.value;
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
  if (impactFields.size) bindImpactFields(impactFields, risk, editing, row);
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

function filteredRiskRows() {
  const [id, group, owner, activity, type, strategy] = registerFilterInputs.map(readFilter);
  return sortedRiskRows().filter(risk => risk === editingRisk || (
    matchesFilter(formatRiskId(risk[0]), id) &&
    matchesFilter(risk[groupIndex], group) &&
    matchesFilter(risk[ownerIndex], owner) &&
    matchesFilter(risk[impactTypeIndex], type) &&
    matchesFilter(risk[strategyIndex], strategy) &&
    (!activity.query || parseActivityIds(activeActivityLinks(risk[activityIdIndex])).some(value => matchesFilter(value, activity)))
  ));
}

function buildRegisterTable(focusGroup, focusedRiskId, printing = false) {
  const table = document.createElement('table');
  table.className = 'register';
  table.classList.toggle('has-collapsed-groups', !printing && collapsedGroups.size > 0);
  const widths = [7.5, 15, 16, 24, 9, 12, 11, 9, 9, 9, 9, 9, 9, 9, 13, 9, 24];
  const fullWidth = widths.reduce((total, width) => total + width, 0);
  let tableWidth = 0;
  let visibleColumns = 0;
  const visibleGroups = groups.map(([label, indices]) => {
    const expanded = printing || !collapsedGroups.has(label);
    const collapsedWidth = label === exposureGroup ? 11 : label === 'Response' ? widths[mitigationPlanIndex] : 10;
    const groupWidths = expanded ? indices.map(index => widths[index]) : [collapsedWidth];
    return { label, expanded, indices: expanded ? indices : [], widths: groupWidths };
  });
  const hasExpandedGroups = visibleGroups.some(group => group.expanded);
  for (const { indices, widths: columnWidths } of [{ widths: [widths[0]] }, ...visibleGroups]) {
    const colgroup = append(table, 'colgroup');
    for (const [offset, width] of columnWidths.entries()) {
      const column = append(colgroup, 'col');
      column.style.width = printing ? (width / fullWidth * 100) + '%' : width + 'rem';
      if (analysisColumns.has(indices?.[offset])) column.className = 'analysis-column';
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
      const analysisColumn = analysisColumns.has(index);
      if (analysisColumn) {
        heading.className = 'analysis-heading';
      }
      if (analysisColumn || index === groupIndex || index === strategyIndex) {
        appendColumnSort(heading, column, index);
      }
    });
  }
  const body = append(table, 'tbody');
  let riskNameToFocus;
  const results = filteredRiskRows();
  for (const risk of results) {
    const nameInput = renderRiskRow(body, risk, visibleGroups, focusedRiskId, printing);
    if (nameInput) riskNameToFocus = nameInput;
  }
  if (!results.length) {
    const emptyRow = append(body, 'tr');
    const message = riskRows.length ? 'No risks match these filters.' : 'No risks recorded.';
    append(emptyRow, 'td', message).colSpan = visibleColumns;
  }
  return { table, head, buttonToFocus, riskNameToFocus };
}

function renderRegister(focusGroup, focusedRiskId) {
  rowMenu.hidePopover();
  rowActionObserver.disconnect();
  rowActionButtons.length = 0;
  rowActions.replaceChildren();
  const { table, head, buttonToFocus, riskNameToFocus } = buildRegisterTable(focusGroup, focusedRiskId);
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

function acumenScoreColor(score, { green, yellow }) {
  return score <= green ? 'green' : score <= yellow ? 'yellow' : 'red';
}

function renderMatrix({ matrix: ratings, scoreThresholds, severity, uncertainty }) {
  const cards = document.createDocumentFragment();
  function table(title, headers, rows, colors) {
    const card = append(cards, 'details');
    card.className = 'matrix-card';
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
  const impactBands = ([lowMin, lowMax, mediumMax, veryHighMin], unit) => [
    'Under ' + lowMin + unit, lowMin + unit + ' through ' + lowMax + unit,
    'Over ' + lowMax + unit + ' through ' + mediumMax + unit,
    'Over ' + mediumMax + unit + ' and under ' + veryHighMin + unit,
    veryHighMin + unit + ' or more',
  ];
  table('Impact', ['Impact', ...labels], [
    ['Code', ...ratingCodes],
    ['Cost (% of budgeted cost)', ...impactBands(severity.cost, '%')],
    ['Schedule (% increase over planned duration)', ...impactBands(severity.schedule, '%')],
  ], [ratingCodes.map(code => codeColors[code])]).className = 'impact-matrix';
  const exposureTable = table('Likelihood', ['Likelihood', 'Probability', 'Criteria', 'Code', ...labels],
    ratings.map(row => [row[1], row[2], row[0], row[3], ...row.slice(4, 9)]),
    ratings.map(row => [null, null, codeColors[row[3]], ...row.slice(4, 9).map(score => acumenScoreColor(score, scoreThresholds))]));
  exposureTable.className = 'exposure-matrix';
  table('Manageability', ['Rating', ...ratings.map(row => row[10])], [
    ['Code', ...ratings.map(row => row[11])],
    ['Factor', ...ratings.map(row => row[12])],
  ], [ratings.map(row => manageabilityColors[row[11]])]);
  table('Uncertainty', ['Preset', 'Minimum', 'Most Likely', 'Maximum'],
    uncertainty.map(([preset, ...values]) => [preset, ...values.map(value => value + '%')]),
    ratingCodes.map(code => Array(3).fill(codeColors[code])));
  matrix.replaceChildren(cards);
}

function appendScheduleAction(row) {
  const cell = append(row, 'td');
  cell.className = 'schedule-activity-actions';
  const button = append(cell, 'button');
  button.type = 'button';
  button.className = 'round-action schedule-row-action';
  button.popoverTargetElement = scheduleRowMenu;
  return button;
}

function labelScheduleAction(button, label, removed) {
  button.title = 'Actions for ' + label + (removed ? ' (removed)' : '');
  button.setAttribute('aria-label', button.title);
}

function updateScheduleActivityRow(row, button, activity) {
  const removed = removedScheduleIds.has(activity.id);
  row.classList.toggle('removed-activity', removed);
  labelScheduleAction(button, 'activity ' + activity.id, removed);
}

function activityWbsId(activity) {
  return wbsDefinitions.has(activity.wbsId) ? activity.wbsId : unassignedWbs.id;
}

function* wbsAncestors(id) {
  const visited = new Set();
  let group = wbsDefinitions.get(id);
  while (group && !visited.has(group.id)) {
    visited.add(group.id);
    yield group;
    group = wbsDefinitions.get(group.parentId);
  }
}

function isWbsRemoved(id) {
  if (removedWbsIds.has(id)) return true;
  if (!removedWbsIds.size) return false;
  for (const group of wbsAncestors(id)) {
    if (removedWbsIds.has(group.id)) return true;
  }
  return false;
}

function wbsLabel(group) {
  return [...new Set([group.code, group.name].filter(Boolean))].join(' — ') || group.id;
}

function groupScheduleRows(rows, activities, filtering) {
  const toggleAllWbs = document.querySelector('#toggle-all-wbs');
  toggleAllWbs.hidden = !wbsDefinitions.size || !activities.length;
  toggleAllWbs.onclick = null;
  if (toggleAllWbs.hidden) return rows;
  const root = { children: new Map(), activities: [] };
  const groupButtons = new Map();
  const expansion = filtering ? filteredWbsExpansion : wbsExpansion;
  const isExpanded = id => expansion.get(id) ?? filtering;
  [...rows.children].forEach((row, index) => {
    const path = [...wbsAncestors(activities[index].wbsId)].reverse();
    if (!path.length) path.push(unassignedWbs);
    let node = root;
    for (const definition of path) {
      if (!node.children.has(definition.id)) {
        node.children.set(definition.id, { ...definition, children: new Map(), activities: [] });
      }
      node = node.children.get(definition.id);
    }
    node.activities.push(row);
  });

  function setVisibility(node, hidden) {
    node.row.hidden = hidden;
    const hideChildren = hidden || !isExpanded(node.id);
    for (const activity of node.activities) activity.hidden = hideChildren;
    for (const child of node.children.values()) setVisibility(child, hideChildren);
  }

  const grouped = document.createDocumentFragment();
  const columnCount = [...scheduleGrid.querySelector('thead tr').cells].reduce((total, cell) => total + cell.colSpan, 0);
  const hasExpandedGroups = () => [...groupButtons.keys()].some(isExpanded);
  function updateToggleAll() {
    const expanded = hasExpandedGroups();
    toggleAllWbs.setAttribute('aria-expanded', String(expanded));
    toggleAllWbs.title = expanded ? 'Collapse all WBS groups' : 'Expand all WBS groups';
    toggleAllWbs.setAttribute('aria-label', toggleAllWbs.title);
  }
  function appendGroup(node, depth) {
    node.row = append(grouped, 'tr');
    node.row.className = 'wbs-group';
    const label = wbsLabel(node);
    const removed = isWbsRemoved(node.id);
    node.row.classList.toggle('removed-wbs', removed);
    const action = appendScheduleAction(node.row);
    action.dataset.wbsId = node.id;
    labelScheduleAction(action, 'WBS ' + label, removed);
    const cell = append(node.row, 'th');
    cell.colSpan = columnCount - 1;
    const button = append(cell, 'button');
    groupButtons.set(node.id, button);
    button.type = 'button';
    button.style.paddingInlineStart = (0.7 + depth) + 'rem';
    button.setAttribute('aria-expanded', String(isExpanded(node.id)));
    appendDisclosureArrow(button);
    append(button, 'span', label);
    button.addEventListener('click', () => {
      const expanded = !isExpanded(node.id);
      expansion.set(node.id, expanded);
      button.setAttribute('aria-expanded', String(expanded));
      setVisibility(node, false);
      updateToggleAll();
    });
    grouped.append(...node.activities);
    const children = [...node.children.values()].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    for (const child of children) appendGroup(child, depth + 1);
  }
  const groups = [...root.children.values()].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  for (const group of groups) {
    appendGroup(group, 0);
    setVisibility(group, false);
  }
  toggleAllWbs.onclick = () => {
    const expanded = !hasExpandedGroups();
    for (const [id, button] of groupButtons) {
      expansion.set(id, expanded);
      button.setAttribute('aria-expanded', String(expanded));
    }
    for (const group of groups) setVisibility(group, false);
    updateToggleAll();
  };
  updateToggleAll();
  return grouped;
}

function readFilter(input) {
  const text = input.value.trim().toLowerCase();
  const quoted = text.match(/^"(.*)"$/);
  return { query: (quoted?.[1] ?? text).trim(), exact: Boolean(quoted) };
}

function matchesFilter(value, { query, exact }) {
  if (!query) return true;
  const text = String(value ?? '').trim().toLowerCase();
  return exact ? text === query : text.includes(query);
}

function appendActivityShape(row, activity) {
  const select = append(append(row, 'td'), 'select');
  select.className = 'activity-shape';
  select.setAttribute('aria-label', 'Shape for activity ' + activity.id);
  const shape = matchChoice(scheduleShapes, importedSchedule.uncertainty?.shape) || defaultShape;
  append(select, 'option', 'Default (' + shape + ')').value = '';
  for (const choice of scheduleShapes) append(select, 'option', choice).value = choice;
  select.value = matchChoice(scheduleShapes, activity.shapeOverride);
  select.addEventListener('change', () => {
    if (select.value) activity.shapeOverride = select.value;
    else delete activity.shapeOverride;
    if (!saveImportedSchedule()) notice.textContent = 'This selection applies until you refresh or close this page.';
  });
}

async function saveExcelExport(path, workbook) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(workbook),
  });
  if (response.status === 404) throw new Error('Restart the Risk Register server to enable this export.');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.file;
}

exportRegister.addEventListener('click', async () => {
  if (view !== 'register') return;
  if (filePreview) {
    notice.textContent = 'Open the local Risk Register app to export Register.';
    return;
  }
  exportRegister.disabled = true;
  notice.textContent = 'Exporting Register…';
  try {
    const order = [0, ...groups.flatMap(([, indices]) => indices)];
    const headers = order.map(index => columns[index]);
    const rows = sortedRiskRows().map(risk => {
      const values = order.map(index => {
        if (index === 0) return formatRiskId(risk[0]);
        if (index === activityIdIndex) return activeActivityLinks(risk[index]);
        if (index === 13) return priorityScore(risk);
        if (index === impactAmountIndex || index === impactDurationIndex) {
          const estimate = formatImpactValue(risk[index], index === impactAmountIndex);
          return estimate ? estimateNumber(estimate) : risk[index] ?? '';
        }
        return risk[index] ?? '';
      });
      return { values, removed: risk[removedIndex] === true };
    });
    const file = await saveExcelExport('/api/register-export', { project: importedSchedule?.projectId, headers, rows });
    notice.textContent = 'Saved ' + file + '.';
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    exportRegister.disabled = false;
  }
});

exportMapping.addEventListener('click', async () => {
  if (view !== 'schedule') return;
  if (filePreview || !importedSchedule?.projectId) {
    notice.textContent = filePreview ? 'Open the schedule library to export Mapping.' : 'Import a P6 schedule before exporting Mapping.';
    return;
  }
  exportMapping.disabled = true;
  notice.textContent = 'Exporting Mapping…';
  try {
    const risks = riskRows.map(row => ({
      id: row[0],
      eventId: row[eventIdIndex] ?? row[0],
      name: row[nameIndex],
      type: matchChoice(textChoices['Threat / Opportunity'], row[threatOpportunityIndex]),
      likelihood: row[10],
      severity: row[impactRatingIndex],
      impactType: matchChoice([...impactTypes, combinedImpactType], row[impactTypeIndex]),
      amount: formatImpactValue(row[impactAmountIndex], true),
      duration: formatImpactValue(row[impactDurationIndex], false),
      activityIds: parseActivityIds(activeActivityLinks(row[activityIdIndex])),
      disabled: row[removedIndex] === true || row[groupIndex] === 'Delete',
    }));
    const selections = importedSchedule.uncertainty;
    const mapping = acumenExport.build({
      risks, schedule: importedSchedule, matrix: riskMatrix,
      defaultShape: matchChoice(scheduleShapes, selections?.shape) || defaultShape,
      durationPreset: matchChoice(uncertaintyChoices, selections?.duration) || defaultUncertainty,
      costPreset: matchChoice(uncertaintyChoices, selections?.cost) || defaultUncertainty,
    });
    const file = await saveExcelExport('/api/mapping-export', mapping.workbook);
    notice.textContent = ['Saved ' + file + '.', ...mapping.messages].join(' ');
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    exportMapping.disabled = false;
  }
});

function renderScheduleActivities() {
  scheduleRowMenu.hidePopover();
  const activities = importedSchedule?.activities ?? [];
  const filters = scheduleFilterInputs.map(readFilter);
  const [wbsFilter, idFilter, nameFilter, riskIdFilter, riskNameFilter] = filters;
  const filtering = filters.some(filter => filter.query);
  const risksByActivity = new Map();
  for (const risk of riskRows) {
    if (risk[removedIndex] || risk[groupIndex] === 'Delete') continue;
    const riskId = formatRiskId(risk[0]);
    for (const activityId of parseActivityIds(risk[activityIdIndex])) {
      const risks = risksByActivity.get(activityId) ?? new Map();
      risks.set(riskId, String(risk[nameIndex] ?? '').trim());
      risksByActivity.set(activityId, risks);
    }
  }
  const rows = document.createDocumentFragment();
  const matchingActivities = [];
  for (const [index, activity] of activities.entries()) {
    if (!matchesFilter(activity.id, idFilter) || !matchesFilter(activity.name, nameFilter)) continue;
    if (wbsFilter.query) {
      const path = [...wbsAncestors(activity.wbsId)];
      if (!path.length) path.push(unassignedWbs);
      if (!path.some(group => [group.code, group.name, wbsLabel(group)].some(value => matchesFilter(value, wbsFilter)))) continue;
    }
    const linkedRisks = risksByActivity.get(activity.id);
    if ((riskIdFilter.query || riskNameFilter.query) && ![...(linkedRisks ?? [])].some(([id, name]) =>
      matchesFilter(id, riskIdFilter) && matchesFilter(name, riskNameFilter))) continue;
    matchingActivities.push(activity);
    const row = append(rows, 'tr');
    const action = appendScheduleAction(row);
    action.dataset.activityIndex = index;
    updateScheduleActivityRow(row, action, activity);
    append(row, 'th', activity.id).scope = 'row';
    append(row, 'td', activity.name);
    const riskIds = linkedRisks ? [...linkedRisks.keys()] : [];
    const riskNames = linkedRisks ? [...linkedRisks.values()] : [];
    append(row, 'td', riskIds.join(', '));
    append(row, 'td', riskNames.some(Boolean) ? riskNames.map(name => name || '—').join('; ') : '');
    appendActivityShape(row, activity);
  }
  scheduleGrid.querySelector('tbody').replaceChildren(groupScheduleRows(rows, matchingActivities, filtering));
  scheduleGrid.hidden = matchingActivities.length === 0;
  scheduleEmpty.hidden = activities.length > 0;
  scheduleFilters.hidden = activities.length === 0;
  scheduleNoMatch.hidden = activities.length === 0 || matchingActivities.length > 0;
}

scheduleFilters.addEventListener('input', () => {
  filteredWbsExpansion.clear();
  renderScheduleActivities();
});

registerFilters.addEventListener('input', () => renderRegister());

function render() {
  const title = document.querySelector('#view-title');
  const showRegister = view === 'register';
  const showMatrix = view === 'matrix';
  const showSchedule = view === 'schedule';
  printButton.hidden = !showRegister;
  exportRegister.hidden = !showRegister;
  exportMapping.hidden = !showSchedule;
  document.body.classList.toggle('print-register', showRegister);
  title.textContent = titles[view];
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
  registerFilters.hidden = !showRegister;
  registerView.hidden = !showRegister;
  matrix.hidden = !showMatrix;
  scheduleView.hidden = !showSchedule;
  notice.textContent = showMatrix && typeof riskMatrix === 'undefined' ? 'The risk matrix could not load.' : '';
  if (showRegister) renderRegister();
  else rowMenu.hidePopover();
  if (showSchedule) renderScheduleActivities();
  else scheduleRowMenu.hidePopover();
}

grid.addEventListener('scroll', () => {
  rowMenu.hidePopover();
  positionRowActions();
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

function unlinkImpactRisk(risk) {
  const eventId = risk[eventIdIndex];
  if (eventId === undefined) return;
  for (const row of riskRows) {
    if (row[eventIdIndex] === eventId) row.length = row[removedIndex] ? eventIdIndex : columns.length;
  }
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
  unlinkImpactRisk(risk);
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
  for (const input of registerFilterInputs) input.value = '';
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
    const sorted = filteredRiskRows();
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
const scheduleInputs = document.querySelector('#schedule-inputs');
const uncertaintySelects = [...document.querySelectorAll('#schedule-uncertainty select')];
const reloadSchedules = document.querySelector('#reload-schedules');
const xerSource = document.querySelector('#xer-source');
const xerSelectorStatus = document.querySelector('#xer-selector-status');
const scheduleActivities = document.querySelector('#schedule-activities');
let schedulesLoaded = false;

for (const select of uncertaintySelects) {
  const key = select.dataset.uncertainty;
  const choices = key === 'shape' ? scheduleShapes : uncertaintyChoices;
  for (const choice of choices) append(select, 'option', choice).value = choice;
  select.value = key === 'shape' ? defaultShape : defaultUncertainty;
  select.addEventListener('change', () => {
    importedSchedule.uncertainty ??= {};
    importedSchedule.uncertainty[key] = select.value;
    if (key === 'shape') renderScheduleActivities();
    if (!saveImportedSchedule()) notice.textContent = 'This selection applies until you refresh or close this page.';
  });
}

if (filePreview) {
  reloadSchedules.hidden = true;
  xerSource.labels[0].hidden = true;
  const libraryLink = document.querySelector('#open-schedule-library');
  libraryLink.hidden = false;
  if (!location.hash) {
    const libraryCheck = new Image();
    libraryCheck.onload = () => window.location.replace(libraryLink.href);
    libraryCheck.src = new URL('psc-logo.jpg', libraryLink.href).href;
  }
}

function updateActivitySuggestions() {
  const options = document.createDocumentFragment();
  removedScheduleIds.clear();
  for (const activity of importedSchedule.activities) {
    const { id, name, removed } = activity;
    if (removed || isWbsRemoved(activityWbsId(activity))) {
      removedScheduleIds.add(id);
      continue;
    }
    const option = append(options, 'option');
    option.value = id;
    option.label = name;
  }
  scheduleActivities.replaceChildren(options);
}

function setImportedSchedule(schedule) {
  if (schedule.projectId !== importedSchedule?.projectId) {
    wbsExpansion.clear();
    filteredWbsExpansion.clear();
    for (const input of scheduleFilterInputs) input.value = '';
  }
  importedSchedule = schedule;
  wbsDefinitions = new Map((schedule.wbs ?? []).map(group => [group.id, group]));
  removedWbsIds = new Set(schedule.removedWbsIds);
  for (const select of uncertaintySelects) {
    const key = select.dataset.uncertainty;
    const fallback = key === 'shape' ? defaultShape : defaultUncertainty;
    select.value = schedule.uncertainty?.[key] || fallback;
    if (!select.value) select.value = fallback;
    select.disabled = false;
  }
  updateActivitySuggestions();
  if (view === 'schedule') renderScheduleActivities();
}

function saveImportedSchedule() {
  try {
    window.localStorage.setItem(scheduleStorageKey, JSON.stringify(importedSchedule));
    return true;
  } catch {
    return false;
  }
}

scheduleGrid.addEventListener('click', event => {
  const button = event.target.closest('.schedule-row-action');
  if (!button) return;
  const { activityIndex, wbsId } = button.dataset;
  const activity = importedSchedule.activities[Number(activityIndex)];
  const parentWbsId = activity ? activityWbsId(activity) : wbsDefinitions.get(wbsId)?.parentId;
  selectedScheduleRow = { activity, button, wbsId };
  toggleScheduleRow.disabled = isWbsRemoved(parentWbsId);
  if (toggleScheduleRow.disabled) toggleScheduleRow.textContent = 'Restore parent WBS first';
  else if (activity) toggleScheduleRow.textContent = activity.removed ? 'Reinstate' : 'Remove';
  else toggleScheduleRow.textContent = removedWbsIds.has(wbsId) ? 'Restore WBS' : 'Remove WBS';
  positionActionMenu(scheduleRowMenu, button);
});

scheduleGrid.addEventListener('scroll', () => scheduleRowMenu.hidePopover());

function finishScheduleRemoval(button, message) {
  scheduleRowMenu.hidePopover();
  button.focus({ preventScroll: true });
  notice.textContent = saveImportedSchedule() ? message : message + ' This change applies until you refresh or close this page.';
}

toggleScheduleRow.addEventListener('click', () => {
  const { activity, button, wbsId } = selectedScheduleRow;
  if (activity) {
    activity.removed = !activity.removed;
    updateActivitySuggestions();
    updateScheduleActivityRow(button.closest('tr'), button, activity);
    finishScheduleRemoval(button, 'Activity ' + activity.id + (activity.removed ? ' removed.' : ' reinstated.'));
    return;
  }
  const restored = removedWbsIds.delete(wbsId);
  if (!restored) removedWbsIds.add(wbsId);
  importedSchedule.removedWbsIds = [...removedWbsIds];
  updateActivitySuggestions();
  renderScheduleActivities();
  const action = scheduleGrid.querySelector('[data-wbs-id="' + CSS.escape(wbsId) + '"]');
  const label = wbsLabel(wbsDefinitions.get(wbsId) ?? unassignedWbs);
  finishScheduleRemoval(action, label + (restored ? ' restored.' : ' removed.'));
});

try {
  const storedSchedule = JSON.parse(window.localStorage.getItem(scheduleStorageKey));
  if (Array.isArray(storedSchedule?.activities)) setImportedSchedule(storedSchedule);
} catch {
  // A schedule can still be imported when browser storage is unavailable.
}

async function fetchXer(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

function showXerSources(schedules) {
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = schedules.length ? 'Select an XER file' : 'No XER files in this folder';
  const groups = new Map();
  const counts = new Map();
  for (const { group, projectName, projectKey, dataDate, name } of schedules) {
    if (!groups.has(group)) {
      const optionGroup = document.createElement('optgroup');
      optionGroup.label = group;
      groups.set(group, optionGroup);
    }
    const [year, month, day] = dataDate.slice(0, 10).split('-');
    const date = dataDate ? [month, day, year].join('/') : 'Unavailable';
    const key = JSON.stringify([group, date]);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    const option = append(groups.get(group), 'option', count === 1 ? date : date + ' (' + count + ')');
    option.value = name;
    option.title = [projectName, name].filter(Boolean).join(' · ');
    option.dataset.projectKey = projectKey;
  }
  xerSource.replaceChildren(placeholder, ...groups.values());
}

async function loadSchedules() {
  reloadSchedules.disabled = true;
  xerSource.disabled = true;
  xerSelectorStatus.textContent = 'Listing XER files…';
  try {
    const schedules = await (await fetchXer('/api/xer-files')).json();
    showXerSources(schedules);
    schedulesLoaded = true;
    xerSource.disabled = schedules.length === 0;
    xerSelectorStatus.textContent = schedules.length
      ? schedules.length.toLocaleString() + ' XER files available.'
      : 'Check the folder set in settings.ini.';
  } catch (error) {
    xerSelectorStatus.textContent = error.message;
  } finally {
    reloadSchedules.disabled = false;
  }
}

scheduleInputs.addEventListener('toggle', () => {
  if (scheduleInputs.open && !filePreview && !schedulesLoaded && !reloadSchedules.disabled) loadSchedules();
});

reloadSchedules.addEventListener('click', loadSchedules);
xerSource.addEventListener('change', () => {
  const option = xerSource.selectedOptions[0];
  if (!option?.value) return;
  importSchedule(option.value, option.dataset.projectKey);
});

async function importSchedule(filename, projectKey) {
  reloadSchedules.disabled = true;
  xerSource.disabled = true;
  xerSelectorStatus.textContent = 'Reading ' + filename + '…';
  try {
    const source = await fetchXer('/api/xer?name=' + encodeURIComponent(filename));
    const projects = await xerImport.read(source);
    let schedule = projects[0];
    if (projectKey) {
      schedule = projects.find(project => project.projectKey === projectKey);
    } else if (projects.length > 1) {
      const choices = projects.map(({ projectId }, index) => (index + 1) + '. ' + projectId);
      const answer = window.prompt('Enter the number of the P6 project to import.\n' + choices.join('\n'));
      if (answer === null) {
        xerSelectorStatus.textContent = 'XER import canceled.';
        return;
      }
      const projectNumber = Number(answer.trim());
      schedule = Number.isInteger(projectNumber) ? projects[projectNumber - 1] : undefined;
      if (!schedule) throw new Error('Choose one of the listed projects to import the XER.');
    }
    if (!schedule?.activities.length) throw new Error('No tasks or LOEs were found for the selected P6 project.');
    if (importedSchedule?.projectId === schedule.projectId &&
        (importedSchedule.projectKey == null || importedSchedule.projectKey === schedule.projectKey)) {
      const previousActivities = new Map(importedSchedule.activities.map(activity => [activity.id, activity]));
      schedule.uncertainty = importedSchedule.uncertainty;
      schedule.removedWbsIds = importedSchedule.removedWbsIds;
      for (const activity of schedule.activities) {
        const previous = previousActivities.get(activity.id);
        if (previous?.removed) activity.removed = true;
        if (scheduleShapes.includes(previous?.shapeOverride)) activity.shapeOverride = previous.shapeOverride;
      }
    }
    schedule.sourceFile = filename;
    setImportedSchedule(schedule);
    const message = 'Imported ' + schedule.activities.length.toLocaleString() +
      ' activities from P6 project ' + schedule.projectId + '.';
    xerSelectorStatus.textContent = saveImportedSchedule()
      ? message
      : message + ' Activity suggestions are available until you refresh or close this page.';
  } catch (error) {
    xerSelectorStatus.textContent = error.message;
  } finally {
    reloadSchedules.disabled = false;
    xerSource.disabled = false;
  }
}

printButton.addEventListener('click', () => {
  if (view === 'register') window.print();
});
window.addEventListener('beforeprint', () => {
  if (view === 'register') registerPrint.replaceChildren(buildRegisterTable(undefined, undefined, true).table);
});
window.addEventListener('afterprint', () => registerPrint.replaceChildren());
if (typeof riskMatrix !== 'undefined') renderMatrix(riskMatrix);
render();
