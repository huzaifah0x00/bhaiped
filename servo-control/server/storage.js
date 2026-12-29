import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

export const keys = ['bhaiped-poses', 'bhaiped-animations', 'bhaiped-recording-v1'];
const empty = () => ({ revision: 0, values: {} });
function validValues(values) {
  return values && typeof values === 'object' && !Array.isArray(values) &&
    Object.entries(values).every(([key, value]) => keys.includes(key) &&
      typeof value === 'string' && (() => { try { JSON.parse(value); return true; } catch { return false; } })());
}

// One process owns this file. Requests are serialized, including revision checks.
export function storageMiddleware(file) {
  let queue = Promise.resolve();
  async function load() {
    try {
      const state = JSON.parse(await readFile(file, 'utf8'));
      if (!Number.isSafeInteger(state.revision) || state.revision < 0 || !validValues(state.values)) throw new Error('Invalid library file');
      return state;
    } catch (error) { if (error.code === 'ENOENT') return empty(); throw error; }
  }
  return (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/library') return next();
    const respond = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!['GET', 'PUT'].includes(req.method)) return respond(405, { error: 'Method not allowed' });
    let foreignOrigin = false;
    try { foreignOrigin = Boolean(req.headers.origin && new URL(req.headers.origin).host !== req.headers.host); }
    catch { foreignOrigin = true; }
    if (req.method === 'PUT' && (!req.headers['content-type']?.startsWith('application/json') || foreignOrigin)) {
      return respond(403, { error: 'Same-origin JSON required' });
    }
    const operation = async () => {
      try {
        if (req.method === 'GET') return respond(200, await load());
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 5 * 1024 * 1024) return respond(413, { error: 'Library exceeds 5 MiB' });
        }
        let input;
        try { input = JSON.parse(body); } catch { return respond(400, { error: 'Invalid JSON' }); }
        if (!input || !validValues(input.values) || !Number.isSafeInteger(input.revision)) return respond(400, { error: 'Invalid library' });
        const current = await load();
        if (input.revision !== current.revision) return respond(409, { error: 'Library changed in another tab or browser. Export unsaved work, then reload.' });
        const state = { revision: current.revision + 1, values: input.values };
        await mkdir(dirname(file), { recursive: true });
        // Keep the preceding version outside the web root as a recovery copy.
        if (current.revision) await writeFile(`${file}.previous`, JSON.stringify(current, null, 2), { mode: 0o600 });
        await writeFile(`${file}.tmp`, JSON.stringify(state, null, 2), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
        respond(200, state);
      } catch (error) {
        console.error('Library storage:', error.message);
        respond(500, { error: 'Cannot read or save server library; existing data was not replaced.' });
      }
    };
    queue = queue.then(operation, operation);
  };
}
