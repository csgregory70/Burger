const xerImport = (() => {
  const columns = new Map([
    ['PROJECT', ['proj_id', 'proj_short_name']],
    ['TASK', ['proj_id', 'task_code', 'task_name', 'task_type', 'task_id', 'target_drtn_hr_cnt', 'clndr_id', 'wbs_id', 'status_code',
      'remain_drtn_hr_cnt']],
    ['PROJWBS', ['proj_id', 'wbs_id', 'parent_wbs_id', 'wbs_short_name', 'wbs_name', 'seq_num']],
    ['CALENDAR', ['clndr_id', 'base_clndr_id', 'day_hr_cnt']],
    ['TASKRSRC', ['proj_id', 'task_id', 'target_cost', 'remain_cost']],
    ['PROJCOST', ['proj_id', 'task_id', 'target_cost', 'remain_cost']],
  ]);
  const importedTypes = new Set(['TT_Task', 'TT_LOE']);
  const number = value => value && Number.isFinite(Number(value)) ? Number(value) : null;

  function calendarHoursPerDay(id, calendars) {
    const visited = new Set();
    while (calendars.has(id) && !visited.has(id)) {
      visited.add(id);
      const { hoursPerDay, baseId } = calendars.get(id);
      if (hoursPerDay > 0) return hoursPerDay;
      id = baseId;
    }
    return null;
  }

  function parse(content) {
    if (!content.startsWith('ERMHDR\t')) throw new Error('Select a Primavera P6 XER project file.');

    const projectNames = new Map();
    const activitiesByProject = new Map();
    const wbsByProject = new Map();
    const budgetByTask = new Map();
    const remainingCostByTask = new Map();
    const tasksMissingRemainingCost = new Set();
    const calendars = new Map();
    let hasRemainingCost = false;
    let table;
    let positions;
    let complete = false;
    for (const line of content.split(/\r\n|\n|\r/)) {
      const marker = line.slice(0, 3);
      if (line === '%E' || marker === '%E\t') {
        complete = true;
        break;
      }
      if (marker === '%T\t') {
        table = line.slice(3).trim();
        positions = undefined;
        continue;
      }
      const wanted = columns.get(table);
      if (!wanted) continue;
      if (marker === '%F\t') {
        const headers = line.slice(3).split('\t');
        positions = wanted.map(column => headers.indexOf(column));
        if (table === 'TASKRSRC' || table === 'PROJCOST') {
          hasRemainingCost ||= headers.includes('remain_cost');
        }
        if ((table === 'PROJECT' || table === 'TASK') && positions.slice(0, 4).includes(-1)) {
          throw new Error('The XER is missing required ' + table + ' fields.');
        }
      } else if (marker === '%R\t' && positions) {
        const fields = line.slice(3).split('\t');
        const values = positions.map(index => fields[index]?.trim() ?? '');
        if (table === 'PROJWBS') {
          const [projectId, id, parentId, code, name, order] = values;
          if (projectId && id) {
            const groups = wbsByProject.get(projectId) ?? [];
            groups.push({ id, parentId, code, name, order: number(order) });
            wbsByProject.set(projectId, groups);
          }
          continue;
        }
        if (table === 'CALENDAR') {
          const [id, baseId, hours] = values;
          if (id) calendars.set(id, { baseId, hoursPerDay: number(hours) });
          continue;
        }
        if (table === 'TASKRSRC' || table === 'PROJCOST') {
          const [projectId, taskId, budget, remaining] = values;
          if (projectId && taskId) {
            const key = projectId + '\t' + taskId;
            const cost = number(budget);
            const remainingCost = number(remaining);
            if (cost !== null) budgetByTask.set(key, (budgetByTask.get(key) ?? 0) + cost);
            if (remainingCost !== null) remainingCostByTask.set(key, (remainingCostByTask.get(key) ?? 0) + remainingCost);
            else if (cost) tasksMissingRemainingCost.add(key);
          }
          continue;
        }
        const [projectId, code, name, type, taskId, duration, calendarId, wbsId, status, remainingDuration] = values;
        if (!projectId || !code) continue;
        if (table === 'PROJECT') {
          projectNames.set(projectId, code);
        } else {
          const activities = activitiesByProject.get(projectId) ?? new Map();
          if (importedTypes.has(type)) activities.set(code, {
            id: code, name, taskId, calendarId, wbsId, type, status, originalDurationHours: number(duration),
            remainingDurationHours: number(remainingDuration),
          });
          activitiesByProject.set(projectId, activities);
        }
      }
    }

    if (!complete) throw new Error('This XER file is incomplete. Export it again from P6.');
    if (!activitiesByProject.size) throw new Error('No project activities were found in this XER file.');
    return [...activitiesByProject].map(([projectId, activities]) => ({
      projectKey: projectId,
      projectId: projectNames.get(projectId) ?? projectId,
      wbs: wbsByProject.get(projectId) ?? [],
      activities: [...activities.values()].map(({ taskId, calendarId, remainingDurationHours, ...activity }) => {
        const hoursPerDay = calendarHoursPerDay(calendarId, calendars);
        const days = hours => hours === 0 ? 0 : hours > 0 && hoursPerDay ? hours / hoursPerDay : null;
        const key = projectId + '\t' + taskId;
        return {
          ...activity,
          originalDurationDays: days(activity.originalDurationHours),
          remainingDurationDays: days(remainingDurationHours),
          totalCost: budgetByTask.get(key) ?? null,
          remainingCost: hasRemainingCost && !tasksMissingRemainingCost.has(key)
            ? remainingCostByTask.get(key) ?? 0
            : null,
        };
      }),
    }));
  }

  return {
    async read(file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let encoding = 'utf-8';
      if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
      if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
      let content;
      try {
        content = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      } catch {
        if (encoding !== 'utf-8') throw new Error('The XER contains unreadable text.');
        content = new TextDecoder('windows-1252').decode(bytes);
      }
      return parse(content);
    },
  };
})();
