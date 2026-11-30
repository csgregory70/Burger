import { readFileSync } from 'node:fs';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appFolder = dirname(fileURLToPath(import.meta.url));
const settings = readFileSync(join(appFolder, 'settings.ini'), 'utf8').split(/\r?\n/);
let section;
let folder;
for (const raw of settings) {
  const line = raw.trim();
  const header = /^\[([^\]]+)\]$/.exec(line);
  if (header) section = header[1].toLowerCase();
  const entry = /^xer_folder\s*=\s*(.*?)$/i.exec(line);
  if (section === 'storage' && entry) folder = entry[1].replace(/^"(.*)"$/, '$1');
}
const configuredFolder = resolve(appFolder, folder || 'Sample XER Data');
const compareNames = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

async function sources() {
  const folder = await realpath(configuredFolder);
  const entries = await readdir(folder, { withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && /\.xer$/i.test(entry.name));
  return { folder, files };
}

function projectMetadata(bytes) {
  let encoding = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  let content;
  try {
    content = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    content = new TextDecoder('windows-1252').decode(bytes);
  }

  const tables = new Map();
  let table;
  for (const [, tag, text] of content.matchAll(/^(%[TFR])\t([^\r\n]*)/gm)) {
    if (tag === '%T') {
      if (tables.has('PROJECT') && tables.has('PROJWBS')) break;
      table = ['PROJECT', 'PROJWBS'].includes(text.trim()) ? { rows: [], columns: [] } : undefined;
      if (table) tables.set(text.trim(), table);
    } else if (table) {
      const values = text.split('\t');
      if (tag === '%F') table.columns = values;
      else table.rows.push(Object.fromEntries(table.columns.map((key, index) => [key, values[index] ?? ''])));
    }
  }

  const projects = tables.get('PROJECT')?.rows ?? [];
  const project = projects.find(project => !project.base_type_id) ?? projects[0];
  if (!project?.proj_id) return { group: 'Unreadable projects', projectName: '', projectKey: '', dataDate: '' };

  const wbs = (tables.get('PROJWBS')?.rows ?? []).filter(row => row.proj_id === project.proj_id);
  const wbsIds = new Set(wbs.map(row => row.wbs_id));
  const root = wbs.find(row => row.proj_node_flag === 'Y') ?? wbs.find(row => !wbsIds.has(row.parent_wbs_id));
  const projectName = root?.wbs_name || project.proj_short_name || project.proj_id;
  const pes = root?.wbs_short_name?.match(/(?:^|\D)(\d{5})(?!\d)/)?.[1];
  return {
    projectKey: project.proj_id,
    projectName,
    group: pes || projectName,
    dataDate: /^\d{4}-\d{2}-\d{2}/.test(project.last_recalc_date) ? project.last_recalc_date : '',
  };
}

export async function listXerFiles() {
  const { folder, files } = await sources();
  const schedules = [];
  for (const { name } of files) {
    try {
      const file = await readXerFile(name, folder);
      if (file) schedules.push({ name, ...projectMetadata(file) });
    } catch {
      schedules.push({ name, group: 'Unreadable projects', projectName: '', projectKey: '', dataDate: '' });
    }
  }
  return schedules.sort((a, b) => compareNames(a.group, b.group) ||
    b.dataDate.localeCompare(a.dataDate) || compareNames(a.name, b.name));
}

export async function readXerFile(name, folder = configuredFolder) {
  if (!name || !/^[^/\\:\u0000]+\.xer$/i.test(name)) return null;
  const root = await realpath(folder);
  const file = await realpath(join(root, name));
  if (dirname(file) !== root || !/\.xer$/i.test(file)) return null;
  return readFile(file);
}
