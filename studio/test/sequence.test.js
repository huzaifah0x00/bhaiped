import test from 'node:test';
import assert from 'node:assert/strict';
import { zero, checkAnimation, loadAnimation, plan, poseAt, mirror } from '../src/sequence.js';
import { appendAnimation, readLibrary } from '../library.cjs';
import { createServer } from 'node:http';

test('mirror uses the signed joint conventions and rejects unreachable values', () => {
  const step = { ...zero(), name: 'Lift left', deg: [-10, 25, -25, 20, 0, 0, 0, 15] };
  assert.deepEqual(
    mirror(step).deg.map((v) => v || 0),
    [0, 0, 0, -15, 10, -25, 25, -20],
  );
  assert.deepEqual(mirror(mirror(step)), step);
  step.deg[1] = 60;
  assert.throws(() => mirror(step), /limits/);
});
test('saved pose links resolve to independent copies and preserve timing', () => {
  const pose = { ...zero(), id: 'abc' };
  const a = loadAnimation({ name: 'Test', steps: [{ poseId: 'abc', hold: -0.1, speed: 30 }] }, [pose]);
  assert.equal(a.steps[0].speed, 30);
  assert.equal(a.steps[0].hold, -0.1);
  a.steps[0].deg[0] = 15;
  assert.equal(pose.deg[0], 0);
  assert.throws(() => loadAnimation({ steps: [{ poseId: 'missing' }] }));
  a.steps[0].speed = null;
  assert.throws(() => checkAnimation(a));
});
test('interrupted pose ramps start the next step at the actual commanded angles', () => {
  const a = zero(),
    b = { ...zero(), speed: 20, hold: -0.5 },
    c = { ...zero(), hold: 0.2 };
  b.deg[1] = 30;
  const parts = plan([a, b, c], 0, 2);
  assert.equal(parts[1].duration, 1);
  assert.equal(parts[2].start[1], 20);
  assert.equal(parts[2].duration, 2.2);
  assert.equal(poseAt(parts[2], 1.5)[1], 5);
  assert.equal(plan([a, b, c], 0, 1)[1].duration, 1.5);
});
test('a stale save is rejected without retrying or replacing web data', async (t) => {
  let puts = 0;
  const values = {
    'bhaiped-poses': '[]',
    'bhaiped-recording-v1': '{"name":"web"}',
    'bhaiped-animations': '[{"name":"Keep"}]',
  };
  const server = createServer(async (req, res) => {
    if (req.method === 'PUT') {
      puts++;
      let body = '';
      for await (const chunk of req) body += chunk;
      const data = JSON.parse(body);
      assert.equal(data.revision, 9);
      assert.equal(data.values['bhaiped-recording-v1'], values['bhaiped-recording-v1']);
      assert.equal(data.values['bhaiped-poses'], '[]');
      assert.deepEqual(
        JSON.parse(data.values['bhaiped-animations']).map((a) => a.name),
        ['Keep', 'Add'],
      );
      res.writeHead(409);
      res.end('{}');
      return;
    }
    res.end(JSON.stringify({ revision: 9, values }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/library';
  assert.equal((await readLibrary(url)).recording.name, 'web');
  await assert.rejects(appendAnimation(url, { name: 'Keep', steps: [zero()] }), /taken/);
  await assert.rejects(appendAnimation(url, { name: 'Add', steps: [zero()] }), /changed/);
  assert.equal(puts, 1);
});
