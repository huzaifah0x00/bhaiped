import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

export const keys = ['bhaiped-poses', 'bhaiped-animations', 'bhaiped-recording-v1'];
const empty = () => ({ revision: 0, values: {} });
function normalizeValues(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
  const parsed = {};
  for (const [key, value] of Object.entries(values)) {
    if (!keys.includes(key)) return null;
    if (typeof value === 'string') {
      try { parsed[key] = JSON.parse(value); } catch { return null; }
    } else if (value !== null && typeof value === 'object') {
      parsed[key] = value;
    } else {
      return null;
    }
  }
  return parsed;
}
function wireState(state) {
  return {
    revision: state.revision,
    values: Object.fromEntries(Object.entries(state.values).map(([k, v]) => [k, JSON.stringify(v)])),
  };
}
function formatJson(state) {
  return JSON.stringify(state, null, 2).replace(
    /\[\n(\s+-?\d+(?:\.\d+)?(?:,\n\s+-?\d+(?:\.\d+)?)*)\n\s+\]/g,
    (_, items) => `[${items.split(',').map(s => s.trim()).join(', ')}]`
  ) + '\n';
}

// One process owns this file. Requests are serialized, including revision checks.
export function storageMiddleware(file) {
  let queue = Promise.resolve();
  async function load() {
    try {
      const state = JSON.parse(await readFile(file, 'utf8'));
      const values = normalizeValues(state?.values);
      if (!Number.isSafeInteger(state?.revision) || state.revision < 0 || !values) throw new Error('Invalid library file');
      return { revision: state.revision, values };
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
        if (req.method === 'GET') return respond(200, wireState(await load()));
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 5 * 1024 * 1024) return respond(413, { error: 'Library exceeds 5 MiB' });
        }
        let input;
        try { input = JSON.parse(body); } catch { return respond(400, { error: 'Invalid JSON' }); }
        const values = normalizeValues(input?.values);
        if (!input || !values || !Number.isSafeInteger(input.revision)) return respond(400, { error: 'Invalid library' });
        const current = await load();
        if (input.revision !== current.revision) return respond(409, { error: 'Library changed in another tab or browser. Export unsaved work, then reload.' });
        const state = { revision: current.revision + 1, values };
        await mkdir(dirname(file), { recursive: true });
        // Keep the preceding version outside the web root as a recovery copy.
        if (current.revision) await writeFile(`${file}.previous`, formatJson(current), { mode: 0o600 });
        await writeFile(`${file}.tmp`, formatJson(state), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
        respond(200, wireState(state));
      } catch (error) {
        console.error('Library storage:', error.message);
        respond(500, { error: 'Cannot read or save server library; existing data was not replaced.' });
      }
    };
    queue = queue.then(operation, operation);
  };
}
