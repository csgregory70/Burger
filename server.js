import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { listXerFiles, readXerFile } from './xer-library.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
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
