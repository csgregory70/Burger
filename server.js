import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { buildAcumenWorkbook, buildRegisterWorkbook } from './acumen-workbook.js';
import { listXerFiles, readXerFile } from './xer-library.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const projectDirectory = fileURLToPath(new URL('./', import.meta.url));
const exportDirectory = join(projectDirectory, 'export');
const exportTemplate = join(projectDirectory, 'Risk Register - Risk Register #1.xlsx');
const exportDate = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Chicago',
});
const databasePath = resolve(process.env.RISK_DB || 'data/risks.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS risks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    project TEXT NOT NULL,
    owner TEXT NOT NULL,
    likelihood INTEGER NOT NULL CHECK(likelihood BETWEEN 1 AND 5),
    impact INTEGER NOT NULL CHECK(impact BETWEEN 1 AND 5),
    status TEXT NOT NULL CHECK(status IN ('Open', 'Monitoring', 'Closed')),
    response TEXT NOT NULL
  ) STRICT;
`);

const assets = new Map([
  ['/', ['text/html; charset=utf-8', 'index.html']],
  ['/index.html', ['text/html; charset=utf-8', 'index.html']],
  ['/app.js', ['text/javascript; charset=utf-8', 'app.js']],
  ['/acumen-export.js', ['text/javascript; charset=utf-8', 'acumen-export.js']],
  ['/xer-import.js', ['text/javascript; charset=utf-8', 'xer-import.js']],
  ['/style.css', ['text/css; charset=utf-8', 'style.css']],
  ['/psc-logo.jpg', ['image/jpeg', 'psc-logo.jpg']],
  ['/risk-matrix.js', ['text/javascript; charset=utf-8', 'risk-matrix.js']],
]);
const list = db.prepare('SELECT * FROM risks ORDER BY likelihood * impact DESC, id DESC');
const insert = db.prepare(`
  INSERT INTO risks (title, project, owner, likelihood, impact, status, response)
  VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *
`);
const update = db.prepare(`
  UPDATE risks SET title = ?, project = ?, owner = ?, likelihood = ?, impact = ?,
    status = ?, response = ? WHERE id = ? RETURNING *
`);
const statuses = ['Open', 'Monitoring', 'Closed'];

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readRisk(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Send the risk as JSON.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16_384) throw new RequestError(413, 'The risk is too large.');
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Enter valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, 'Enter a valid risk.');
  }
  const value = (name, limit, required = false) => {
    const field = body[name];
    if (typeof field !== 'string' || field.trim().length > limit || (required && !field.trim())) {
      throw new RequestError(400, 'Check the ' + name + ' field.');
    }
    return field.trim();
  };
  const rating = (name) => {
    if (!Number.isInteger(body[name]) || body[name] < 1 || body[name] > 5) {
      throw new RequestError(400, 'Enter a ' + name + ' rating from 1 to 5.');
    }
    return body[name];
  };
  if (!statuses.includes(body.status)) throw new RequestError(400, 'Choose a valid status.');
  return [
    value('title', 160, true), value('project', 100), value('owner', 100),
    rating('likelihood'), rating('impact'), body.status, value('response', 2000),
  ];
}

function json(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function readExportData(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Send the export data as JSON.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) throw new RequestError(413, 'This export is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Send valid export data.');
  }
}

function validExportRow(row, width) {
  return Array.isArray(row) && row.length === width && row.every(value => value === null || Number.isFinite(value) ||
    (typeof value === 'string' && value.length <= 32767));
}

async function saveMapping(mapping) {
  const validRows = rows => Array.isArray(rows) && rows.length <= 1_048_574 && rows.every(row =>
    validExportRow(row, 12));
  if (typeof mapping?.project !== 'string' || !mapping.project.trim() ||
      !validRows(mapping.events) || !mapping.events.length || !validRows(mapping.links)) {
    throw new RequestError(400, 'Mapping requires a project name, Events, and Links in columns A–L.');
  }
  let template;
  try {
    template = await readFile(exportTemplate);
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    throw new RequestError(409, 'The Mapping template is unavailable. Check Risk Register - Risk Register #1.xlsx in the project folder.');
  }
  const workbook = buildAcumenWorkbook(template, mapping);
  return saveWorkbook(workbook, mapping.project, 'Risk Mapping');
}

function saveRegister(register) {
  if (!validExportRow(register?.headers, 17) || !register.headers.every(value => typeof value === 'string') ||
      !Array.isArray(register.rows) || register.rows.length > 1_048_575 ||
      !register.rows.every(row => typeof row?.removed === 'boolean' && validExportRow(row.values, 17))) {
    throw new RequestError(400, 'Register export requires the 17 Register columns.');
  }
  const project = typeof register.project === 'string' ? register.project : '';
  return saveWorkbook(buildRegisterWorkbook(register), project, 'Risk Register');
}

async function saveWorkbook(workbook, projectName, title) {
  const { year, day, month } = Object.fromEntries(exportDate.formatToParts(new Date()).map(part => [part.type, part.value]));
  const project = projectName.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim().slice(0, 100).replace(/[. ]+$/, '');
  const base = [year + day + month, project, title].filter(Boolean).join(' ');
  await mkdir(exportDirectory, { recursive: true });
  for (let index = 1; ; index++) {
    const filename = base + (index > 1 ? ' (' + index + ')' : '') + '.xlsx';
    const path = join(exportDirectory, filename);
    let output;
    try {
      output = await open(path, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      await output.writeFile(workbook);
      await output.close();
    } catch (error) {
      await output.close().catch(() => {});
      await unlink(path).catch(() => {});
      throw error;
    }
    return 'export/' + filename;
  }
}

createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    const asset = assets.get(path);
    if (asset && request.method === 'GET') {
      const [type, file] = asset;
      const content = await readFile(new URL('./public/' + file, import.meta.url));
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return response.end(content);
    }
    if ((path === '/api/mapping-export' || path === '/api/register-export') && request.method === 'POST') {
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
      if (!local || request.headers.origin !== 'http://' + request.headers.host) {
        throw new RequestError(403, 'Open the local Risk Register app to export to Excel.');
      }
      const data = await readExportData(request);
      const file = path === '/api/register-export' ? await saveRegister(data) : await saveMapping(data);
      return json(response, 201, { file });
    }
    if (request.method === 'GET' && (path === '/api/xer-files' || path === '/api/xer')) {
      const requestHost = (request.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
      if (!['127.0.0.1', 'localhost', '[::1]', host.toLowerCase()].includes(requestHost)) {
        return json(response, 403, { error: 'XER files are available through the configured app address.' });
      }
      try {
        if (path === '/api/xer-files') return json(response, 200, await listXerFiles());
        const content = await readXerFile(url.searchParams.get('name'));
        if (!content) return json(response, 404, { error: 'Select an XER file from the project list.' });
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
        return response.end(content);
      } catch (error) {
        if (path === '/api/xer-files' && ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) {
          return json(response, 400, { error: 'The XER folder is unavailable. Check xer_folder in settings.ini.' });
        }
        if (path === '/api/xer' && ['ENOENT', 'EISDIR', 'EACCES', 'EPERM'].includes(error.code)) {
          return json(response, 404, { error: 'This XER is unavailable. Reopen Import XER to refresh the list.' });
        }
        throw error;
      }
    }
    if (path === '/api/risks' && request.method === 'GET') {
      return json(response, 200, list.all());
    }
    if (path === '/api/risks' && request.method === 'POST') {
      return json(response, 201, insert.get(...await readRisk(request)));
    }
    const match = /^\/api\/risks\/([1-9][0-9]*)$/.exec(path);
    const id = Number(match?.[1]);
    if (Number.isSafeInteger(id) && request.method === 'PUT') {
      const risk = update.get(...await readRisk(request), id);
      if (risk) return json(response, 200, risk);
    }
    json(response, 404, { error: 'Not found.' });
  } catch (error) {
    if (error instanceof RequestError) {
      request.resume();
      return json(response, error.status, { error: error.message });
    }
    console.error(error);
    json(response, 500, { error: 'The server could not complete the request.' });
  }
}).listen(port, host, () => console.log('Risk register listening at http://' + host + ':' + port));
