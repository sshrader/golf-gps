const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Pool } = require('pg');
const page = path.join(__dirname, 'public', 'index.html');
const { DATABASE_URL, SYNC_CODE } = process.env;
const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null;
if (pool) pool.on('error', e => console.error(e.message));
let ready;
const table = () => ready ||= pool.query(
  'CREATE TABLE IF NOT EXISTS golf_data (id int PRIMARY KEY, data jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now())'
).catch(e => { ready = null; throw e; });

let readyPub;
const published = () => readyPub ||= pool.query(
  'CREATE TABLE IF NOT EXISTS published (id text PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL)'
).catch(e => { readyPub = null; throw e; });
const point = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
const validCourse = c => /^[\w-]{1,40}$/.test(c?.id) && typeof c.name === 'string' && c.name && c.name.length <= 80 &&
  Array.isArray(c.view) && c.view.length === 3 && c.view.every(Number.isFinite) &&
  Object.entries(c.greens || {}).length > 0 &&
  Object.entries(c.greens).every(([h, p]) => /^([1-9]|1[0-8])$/.test(h) && point(p)) &&
  Object.entries(c.paths || {}).every(([h, pts]) => /^([1-9]|1[0-8])$/.test(h) &&
    Array.isArray(pts) && pts.length <= 30 && pts.every(point)) &&
  Object.entries(c.bounds || {}).every(([h, pts]) => /^([1-9]|1[0-8])$/.test(h) &&
    Array.isArray(pts) && pts.length <= 60 && pts.every(point));

const hash = s => crypto.createHash('sha256').update(s).digest();
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const allowed = req => crypto.timingSafeEqual(
  hash(req.headers['x-sync-code'] || ''), hash(encodeURIComponent(SYNC_CODE)));
const read = req => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 200000) reject(new Error('too big')); else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  req.on('error', reject);
});

async function api(req, res) {
  if (!pool || !SYNC_CODE) return send(res, 503, { error: 'Cloud storage is not set up on the server.' });
  if (!allowed(req))
    return send(res, 401, { error: 'Wrong sync code.' });
  await table();
  if (req.method === 'GET') {
    const { rows } = await pool.query('SELECT data, saved_at FROM golf_data WHERE id = 1');
    return rows[0] ? send(res, 200, rows[0]) : send(res, 404, { error: 'Nothing saved yet.' });
  }
  if (req.method === 'PUT') {
    let data;
    try { data = JSON.parse(await read(req)); } catch {}
    if (!data?.courses?.[data.current]?.view) return send(res, 400, { error: 'Invalid data.' });
    await pool.query('INSERT INTO golf_data (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data = $1, saved_at = now()', [data]);
    return send(res, 200, { ok: true });
  }
  send(res, 405, { error: 'Not allowed.' });
}

// Anyone may read published courses; only the admin may change them.
async function courses(req, res) {
  if (!pool) return send(res, 503, { error: 'Cloud storage is not set up on the server.' });
  if (req.method !== 'GET') {
    if (!SYNC_CODE) return send(res, 503, { error: 'SYNC_CODE is not set on the server.' });
    if (!allowed(req)) return send(res, 401, { error: 'Wrong sync code.' });
  }
  await published();
  if (req.method === 'GET') {
    const { rows } = await pool.query('SELECT id, name, data FROM published ORDER BY name');
    return send(res, 200, rows.map(r => ({ id: r.id, name: r.name, ...r.data })));
  }
  let c;
  try { c = JSON.parse(await read(req)); } catch {}
  if (req.method === 'PUT') {
    if (!validCourse(c)) return send(res, 400, { error: 'Mark at least one green before publishing.' });
    await pool.query('DELETE FROM published WHERE name = $1 AND id <> $2', [c.name, c.id]);
    await pool.query('INSERT INTO published (id, name, data) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET name = $2, data = $3',
      [c.id, c.name, { greens: c.greens, view: c.view, paths: c.paths || {}, bounds: c.bounds || {} }]);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'DELETE') {
    await pool.query('DELETE FROM published WHERE id = $1', [String(c?.id)]);
    return send(res, 200, { ok: true });
  }
  send(res, 405, { error: 'Not allowed.' });
}

http.createServer((req, res) => {
  const handler = { '/api/data': api, '/api/courses': courses }[req.url];
  if (handler) {
    return handler(req, res).catch(e => { console.error(e.message); send(res, 500, { error: 'Server error.' }); });
  }
  if (req.url === '/logos/big-sugar.png') {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
    return fs.createReadStream(path.join(__dirname, 'public', 'logos', 'big-sugar.png')).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(page).pipe(res);
}).listen(process.env.PORT || 3000, '0.0.0.0');
