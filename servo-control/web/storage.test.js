import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openLibrary } from './storage.js';

const pause = () => new Promise(resolve => setTimeout(resolve, 260));
test('browser migration, server authority, serialized saves and conflict handling', async t => {
  const original = { fetch: globalThis.fetch, window: globalThis.window, localStorage: globalThis.localStorage };
  t.after(() => Object.assign(globalThis, original));
  const legacy = { 'bhaiped-poses': '[{"name":"Legacy"}]', 'bhaiped-animations': '[]' };
  globalThis.localStorage = { getItem: key => legacy[key] ?? null };
  globalThis.window = { addEventListener() {} };
  let state = { revision: 0, values: {} }, writes = 0;
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'PUT') {
      const input = JSON.parse(options.body);
      if (input.revision !== state.revision) return new Response(JSON.stringify({ error: 'Conflict; reload' }), { status: 409 });
      state = { revision: state.revision + 1, values: input.values }; writes++;
    }
    return new Response(JSON.stringify(state));
  };
  const messages = [];
  const store = await openLibrary((message, error) => messages.push({ message, error }));
  assert.equal(writes, 1);
  assert.deepEqual(state.values, legacy);
  assert.equal(store.getItem('bhaiped-poses'), legacy['bhaiped-poses']);
  store.setItem('bhaiped-poses', '[]');
  store.setItem('bhaiped-animations', '[{"name":"Saved"}]');
  await pause();
  assert.equal(writes, 2);
  assert.equal(messages.at(-1).message, 'Saved on server');
  const second = await openLibrary(() => {});
  assert.equal(second.getItem('bhaiped-poses'), '[]'); // stale local data must not overwrite server
  second.setItem('bhaiped-poses', '[{"name":"Other browser"}]');
  await pause();
  store.setItem('bhaiped-poses', '[{"name":"Stale browser"}]');
  await pause();
  assert.equal(messages.at(-1).error, true);
  assert.match(state.values['bhaiped-poses'], /Other browser/);
  assert.throws(() => store.setItem('bhaiped-poses', '[]'), /paused/);
  assert.equal(legacy['bhaiped-poses'], '[{"name":"Legacy"}]');
});

test('unavailable server preserves browser data and does not claim successful saves', async t => {
  const original = { fetch: globalThis.fetch, window: globalThis.window, localStorage: globalThis.localStorage };
  t.after(() => Object.assign(globalThis, original));
  globalThis.localStorage = { getItem: key => key === 'bhaiped-poses' ? '[]' : null };
  globalThis.window = { addEventListener() {} };
  globalThis.fetch = async () => { throw new Error('Offline'); };
  let last;
  const store = await openLibrary((message, error) => { last = { message, error }; });
  assert.equal(store.getItem('bhaiped-poses'), '[]');
  assert.equal(last.error, true);
  assert.throws(() => store.setItem('bhaiped-poses', '[]'), /paused/);
});
