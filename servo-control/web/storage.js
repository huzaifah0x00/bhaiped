const keys = ['bhaiped-poses', 'bhaiped-animations', 'bhaiped-recording-v1'];

export async function openLibrary(report) {
  let revision = 0, values = {}, failed = false, saving = false, dirty = false, timer;
  async function request(method = 'GET', body) {
    const response = await fetch('/api/library', {
      method, cache: 'no-store', signal: AbortSignal.timeout(10000),
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error('Library sign-in required: open /api/library, sign in, then reload this page');
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.error || `Server storage unavailable (${response.status})`);
    }
    return response.json();
  }
  function localValues() {
    const result = {};
    for (const key of keys) {
      const value = localStorage.getItem(key);
      if (value !== null) result[key] = value;
    }
    return result;
  }
  try {
    const state = await request();
    if (!Number.isSafeInteger(state.revision) || !state.values || typeof state.values !== 'object') throw new Error('Invalid server library');
    revision = state.revision; values = state.values;
    if (!Object.keys(values).length) {
      const legacy = localValues();
      if (Object.keys(legacy).length) {
        // Validate before migrating; never discard a malformed browser store.
        Object.values(legacy).forEach(value => JSON.parse(value));
        const migrated = await request('PUT', { revision, values: legacy });
        revision = migrated.revision; values = migrated.values;
      }
    }
    report('Saved on server');
  } catch (error) {
    failed = true;
    try { values = localValues(); } catch { /* Storage may be disabled. */ }
    report(`${error.message}. Server saving paused; export work before reloading.`, true);
  }
  async function flush() {
    if (saving || failed || !dirty) return;
    saving = true; dirty = false;
    try {
      const state = await request('PUT', { revision, values: { ...values } });
      revision = state.revision;
      if (!dirty) report('Saved on server');
    } catch (error) {
      failed = true;
      report(`${error.message}. Server saving paused; export work before reloading.`, true);
    } finally { saving = false; if (dirty && !failed) flush(); }
  }
  window.addEventListener('beforeunload', event => {
    if (dirty || saving || failed) { event.preventDefault(); event.returnValue = ''; }
  });
  return {
    getItem(key) { return values[key] ?? null; },
    setItem(key, value) {
      if (failed) throw new Error('Server saving paused');
      if (!keys.includes(key)) throw new Error('Unknown storage key');
      values[key] = value; dirty = true;
      report('Saving to server…');
      clearTimeout(timer); timer = setTimeout(flush, 200);
    },
  };
}
