const xerImport = (() => {
  const columns = new Map([
    ['PROJECT', ['proj_id', 'proj_short_name']],
    ['TASK', ['proj_id', 'task_code', 'task_name', 'task_type']],
  ]);
  const importedTypes = new Set(['TT_Task', 'TT_LOE']);

  function parse(content) {
    if (!content.startsWith('ERMHDR\t')) throw new Error('Select a Primavera P6 XER project file.');

    const projectNames = new Map();
    const activitiesByProject = new Map();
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
      const required = columns.get(table);
      if (!required) continue;
      if (marker === '%F\t') {
        const headers = line.slice(3).split('\t');
        positions = required.map(column => headers.indexOf(column));
        if (positions.includes(-1)) throw new Error('The XER is missing required ' + table + ' fields.');
      } else if (marker === '%R\t' && positions) {
        const fields = line.slice(3).split('\t');
        const [projectId, code, name, type] = positions.map(index => fields[index]?.trim() ?? '');
        if (!projectId || !code) continue;
        if (table === 'PROJECT') {
          projectNames.set(projectId, code);
        } else {
          const activities = activitiesByProject.get(projectId) ?? new Map();
          if (importedTypes.has(type)) activities.set(code, { id: code, name });
          activitiesByProject.set(projectId, activities);
        }
      }
    }

    if (!complete) throw new Error('This XER file is incomplete. Export it again from P6.');
    if (!activitiesByProject.size) throw new Error('No project activities were found in this XER file.');
    return [...activitiesByProject].map(([projectId, activities]) => ({
      projectKey: projectId,
      projectId: projectNames.get(projectId) ?? projectId,
      activities: [...activities.values()],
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
