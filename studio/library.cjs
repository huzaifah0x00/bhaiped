const endpoint = new URL('/api/library', process.env.BHAIPED_SERVER || 'http://127.0.0.1:5173').href;
const key = 'bhaiped-animations';
async function request(url, options) {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 409)
    throw Error('Library changed during save. Your draft is safe. Try saving again.');
  if (!response.ok) throw Error('Library request failed (' + response.status + ')');
  const state = await response.json();
  if (
    !Number.isSafeInteger(state.revision) ||
    !state.values ||
    typeof state.values !== 'object' ||
    Array.isArray(state.values)
  )
    throw Error('Invalid library response');
  return state;
}
function parse(values, key, fallback) {
  const v = values[key];
  return v === undefined ? fallback : typeof v === 'string' ? JSON.parse(v) : v;
}
async function readLibrary(url) {
  const { values } = await request(url);
  return {
    source: new URL(url).host,
    animations: parse(values, key, []),
    poses: parse(values, 'bhaiped-poses', []),
    recording: parse(values, 'bhaiped-recording-v1', null),
  };
}
// The API replaces the complete library. Re-read before appending and let the
// server reject a concurrent edit. Never persist the desktop draft over the web recording.
async function appendAnimation(url, animation) {
  const { revision, values } = await request(url);
  const animations = parse(values, key, []);
  if (!Array.isArray(animations)) throw Error('Invalid animations list');
  const { checkAnimation } = await import('./src/sequence.js');
  checkAnimation(animation);
  if (animations.some((a) => a.name === animation.name))
    throw Error('That name is taken. Choose a new name for this version.');
  values[key] = JSON.stringify([...animations, animation]);
  const result = await request(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision, values }),
  });
  return result.revision;
}
module.exports = { readLibrary, appendAnimation, endpoint };
