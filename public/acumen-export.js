const acumenExport = (() => {
  const levels = ['VL', 'L', 'M', 'H', 'VH'];
  const labels = ['Very Low', 'Low', 'Medium', 'High', 'Very High'];
  const relativeLabels = labels.map((label, index) => label + ' (' + (index + 1) * 20 + '%)');
  const zero = { band: -1, points: [0, 0, 0] };

  function readEstimate(value) {
    return value ? Number(value.replace(/[$,]| cd$/g, '')) : null;
  }

  function presetFactors(matrix, name) {
    return matrix.uncertainty.find(preset => preset[0] === name).slice(1).map(value => value / 100);
  }

  function distribution(estimate, severity, baseline, boundaries, factors, shape, context) {
    if (estimate === 0 || (estimate === null && severity < 0)) return zero;
    if (estimate !== null && !(Number.isFinite(baseline) && baseline > 0)) {
      throw new Error(context + ' needs a positive P6 baseline to convert the estimate into a percentage.');
    }
    const ratio = estimate === null ? null : Math.abs(estimate) / baseline;
    const [low, lowMax, mediumMax, veryHigh] = boundaries.map(value => value / 100);
    const band = ratio === null ? severity : ratio < low ? 0 : ratio <= lowMax ? 1 :
      ratio <= mediumMax ? 2 : ratio < veryHigh ? 3 : 4;
    const lower = [0, low, lowMax, mediumMax, veryHigh][band];
    const upper = [low, lowMax, mediumMax, veryHigh, Math.max(veryHigh, ratio ?? 0)][band];
    const center = (ratio ?? (lower + upper) / 2) * factors[1];
    if (shape === 'Normal') return { band, points: [null, center, null] };
    const min = Math.min(lower * factors[0], center);
    const max = Math.max(upper * factors[2], center);
    const likely = shape === 'Uniform' ? null :
      shape === 'BetaPert' && min < max && (center === min || center === max) ? (min + max) / 2 : center;
    const points = [min, likely, max].map(value => value === null ? null : Number(value.toPrecision(12)));
    return { band, points };
  }

  function groupEvents(risks) {
    const candidates = new Map();
    for (const risk of risks) {
      const parts = candidates.get(risk.eventId) ?? [];
      parts.push(risk);
      candidates.set(risk.eventId, parts);
    }
    return [...candidates].flatMap(([eventId, parts]) => {
      const pair = parts.length === 2 && parts.some(risk => risk.id === eventId) &&
        parts.some(risk => risk.impactType === 'Cost') && parts.some(risk => risk.impactType === 'Schedule');
      return pair ? [[eventId, parts]] : parts.map(risk => [risk.id, [risk]]);
    });
  }

  function build({ risks, schedule, matrix, defaultShape, durationPreset, costPreset }) {
    if (!risks.length) throw new Error('Add a risk before exporting Mapping.');
    const probabilities = new Map(matrix.matrix.map(row => [row[3], {
      label: row[1] + ' (' + row[2] + ')',
      min: row[12],
      max: matrix.matrix[matrix.matrix.indexOf(row) - 1]?.[12] ?? 1,
      score: row.slice(4, 9),
    }]));
    const durationFactors = presetFactors(matrix, durationPreset);
    const costFactors = presetFactors(matrix, costPreset);
    const activityById = new Map(schedule.activities.map(activity => [activity.id, activity]));
    const events = [];
    const links = [];
    const skippedActivities = new Set();
    const mixedShapes = [];

    for (const [eventId, parts] of groupEvents(risks)) {
      const id = 'R' + eventId;
      const active = parts.filter(risk => !risk.disabled);
      const enabled = active.length > 0;
      const eventParts = enabled ? active : parts;
      const name = eventParts.map(risk => String(risk.name ?? '').trim()).find(Boolean) ?? '';
      const types = new Set(eventParts.map(risk => risk.type).filter(Boolean));
      const likelihoods = new Set(eventParts.map(risk => probabilities.get(risk.likelihood)).filter(Boolean));
      const [type] = types;
      const [probability] = likelihoods;
      if (enabled && (!name || !type || !probability)) {
        throw new Error(id + ' needs a name, Threat or Opportunity, and a likelihood rating.');
      }
      if (types.size > 1 || likelihoods.size > 1) {
        const rows = eventParts.map(risk => 'R' + String(risk.id).padStart(4, '0') + ' (' + risk.impactType + ')');
        const fields = [types.size > 1 && 'Threat / Opportunity', likelihoods.size > 1 && 'Likelihood'].filter(Boolean);
        throw new Error('Register rows ' + rows.join(' and ') + ' must agree on ' + fields.join(' and ') + ' for export.');
      }

      let scheduleBand = -1;
      let costBand = -1;
      const mapped = new Map();
      for (const risk of eventParts) {
        const estimateCost = readEstimate(risk.amount);
        const estimateDays = readEstimate(risk.duration);
        const hasSchedule = risk.impactType === 'Schedule' || risk.impactType === 'Cost and Schedule' || estimateDays !== null;
        const hasCost = risk.impactType === 'Cost' || risk.impactType === 'Cost and Schedule' || estimateCost !== null;
        const severity = levels.indexOf(risk.severity);
        if (hasSchedule && estimateDays !== 0) scheduleBand = Math.max(scheduleBand, severity);
        if (hasCost && estimateCost !== 0) costBand = Math.max(costBand, severity);
        for (const activityId of risk.activityIds) {
          const activity = activityById.get(activityId);
          if (!activity || activity.originalDurationHours === 0 || activity.originalDurationDays === 0) {
            skippedActivities.add(activityId);
            continue;
          }
          const shape = activity.shapeOverride || defaultShape;
          const mapping = mapped.get(activityId) ?? { shape, duration: zero, cost: zero };
          const context = id + ' / ' + activityId;
          if (hasSchedule) {
            mapping.duration = distribution(estimateDays, severity, activity.originalDurationDays,
              matrix.severity.schedule, durationFactors, shape, context + ' duration');
            scheduleBand = Math.max(scheduleBand, mapping.duration.band);
          }
          if (hasCost) {
            mapping.cost = distribution(estimateCost, severity, activity.totalCost,
              matrix.severity.cost, costFactors, shape, context + ' cost');
            costBand = Math.max(costBand, mapping.cost.band);
          }
          mapped.set(activityId, mapping);
        }
      }
      const shapes = new Set([...mapped.values()].map(mapping => mapping.shape));
      const shape = shapes.size === 1 ? shapes.values().next().value : defaultShape;
      if (shapes.size > 1) mixedShapes.push(id);
      const score = probability?.score[Math.max(scheduleBand, costBand)] ?? 0;
      events.push([enabled ? 'Yes' : 'No', 'Yes', id, type ?? '', name, shape,
        probability?.label ?? '', relativeLabels[scheduleBand] ?? 'Negligible', 'Yes',
        relativeLabels[costBand] ?? 'Negligible', 'Yes', score]);
      for (const [activityId, mapping] of mapped) {
        links.push([schedule.projectId, activityId, id, 'No', probability?.min ?? null, probability?.max ?? null,
          ...mapping.duration.points, ...mapping.cost.points]);
      }
    }

    const messages = [];
    if (mixedShapes.length) {
      messages.push(mixedShapes.length + ' event(s) use mixed activity shapes. Events uses the Mapping default for those risks.');
    }
    if (skippedActivities.size) {
      messages.push('Skipped ' + skippedActivities.size + ' missing or zero-duration activity ID(s).');
    }
    return { workbook: { project: schedule.projectId, events, links }, messages };
  }

  return { build };
})();
