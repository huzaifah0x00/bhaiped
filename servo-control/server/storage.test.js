import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { storageMiddleware } from './storage.js';

test('disk persistence, conflict protection, validation and corruption preservation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pose-library-'));
  const file = join(dir, 'library.json');
  const middleware = storageMiddleware(file);
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true }); });
  const url = `http://127.0.0.1:${server.address().port}/api/library`;
  const put = (body, headers = {}) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.deepEqual(await (await fetch(url)).json(), { revision: 0, values: {} });
  const values = { 'bhaiped-poses': '[{"name":"Stand","deg":[0,0,0,0,0,0,0,0]}]', 'bhaiped-animations': '[]', 'bhaiped-recording-v1': '{"version":1}' };
  const parsedValues = { 'bhaiped-poses': [{ name: 'Stand', deg: [0, 0, 0, 0, 0, 0, 0, 0] }], 'bhaiped-animations': [], 'bhaiped-recording-v1': { version: 1 } };
  assert.equal((await put({ revision: 0, values })).status, 200);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { revision: 1, values: parsedValues });
  const concurrent = await Promise.all([put({ revision: 1, values }), put({ revision: 1, values })]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
  assert.equal(JSON.parse(await readFile(`${file}.previous`, 'utf8')).revision, 1);
  assert.equal((await put({ revision: 2, values: parsedValues })).status, 200);
  assert.equal((await put({ revision: 3, values: { unknown: '[]' } })).status, 400);
  assert.equal((await put({ revision: 3, values }, { Origin: 'https://untrusted.example' })).status, 403);
  assert.deepEqual((await (await fetch(url)).json()).values, values);
  // Legacy disk files with stringified JSON values still load cleanly.
  await writeFile(file, JSON.stringify({ revision: 3, values }, null, 2));
  assert.deepEqual((await (await fetch(url)).json()).values, values);
  await writeFile(file, 'broken');
  assert.equal((await fetch(url)).status, 500);
  assert.equal((await put({ revision: 3, values })).status, 500);
  assert.equal(await readFile(file, 'utf8'), 'broken');
});
