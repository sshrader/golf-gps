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

const hash = s => crypto.createHash('sha256').update(s).digest();
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const read = req => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 200000) reject(new Error('too big')); else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  req.on('error', reject);
});

async function api(req, res) {
  if (!pool || !SYNC_CODE) return send(res, 503, { error: 'Cloud storage is not set up on the server.' });
  if (!crypto.timingSafeEqual(hash(req.headers['x-sync-code'] || ''), hash(encodeURIComponent(SYNC_CODE))))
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

http.createServer((req, res) => {
  if (req.url === '/api/data') {
    return api(req, res).catch(e => { console.error(e.message); send(res, 500, { error: 'Server error.' }); });
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(page).pipe(res);
}).listen(process.env.PORT || 3000, '0.0.0.0');
