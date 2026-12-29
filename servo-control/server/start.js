import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { storageMiddleware } from './storage.js';

const file = process.env.BHAIPED_LIBRARY_FILE || fileURLToPath(new URL('../data/library.json', import.meta.url));
const middleware = storageMiddleware(file);
const revision = (await readFile(new URL('../revision.txt', import.meta.url), 'utf8').catch(() => 'development')).trim();
const port = Number(process.env.PORT || 4174);
createServer((req, res) => {
  if (req.url?.split('?')[0] === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ status: 'ok', revision }));
    return;
  }
  middleware(req, res, () => { res.writeHead(404); res.end(); });
}).listen(port, '127.0.0.1', () => console.log(`Library API: http://127.0.0.1:${port}; data: ${file}`));
