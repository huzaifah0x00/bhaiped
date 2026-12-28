import test from 'node:test';
import assert from 'node:assert/strict';
import gaits from './gaits.json' with { type: 'json' };
import { clip, stance, playCommand, status } from './gait.js';

test('every preset preserves 50 Hz frame count and validated angle and slew bounds', () => {
  for (const { frames } of Object.values(gaits)) {
    assert.deepEqual(clip(frames, 500), frames);
    for (const amplitude of [1, .75, .5]) for (const tempo of [1, .75, .5]) {
      assert.equal(clip(frames, 500, amplitude, tempo).length, 500);
    }
  }
  const start = gaits.walk.frames[0];
  assert.deepEqual(start, [-1, -2117, 2012, 62, 241, 1960, -2019, 13]);
  assert.deepEqual(clip(gaits.walk.frames, 2, 1, .5)[1], start);
  assert.deepEqual(clip(gaits.walk.frames, 1, .5)[0], start.map((v, j) => Math.round((v + stance[j]) / 2)));
});

test('rejects unsafe or invalid clips', () => {
  for (const bad of [0, 501, NaN, 1.5]) assert.throws(() => clip(gaits.walk.frames, bad));
  assert.throws(() => clip([[...stance, 0]], 1));
  assert.throws(() => clip([[601, ...stance.slice(1)]], 1));
  assert.throws(() => clip([[NaN, ...stance.slice(1)]], 1));
});

test('each button sends only a preset and frame count', () => {
  assert.deepEqual([...playCommand('walk', 50)], [16, 50, 0]);
  assert.deepEqual([...playCommand('pace', 250)], [17, 250, 0]);
  assert.deepEqual([...playCommand('rapid', 500)], [18, 244, 1]);
  assert.throws(() => playCommand('other', 1));
  for (const n of [0, 501, 1.5, NaN]) assert.throws(() => playCommand('walk', n));
});

test('built-in playback reports two-byte status and rejects the old upload protocol', () => {
  const view = (...bytes) => new DataView(Uint8Array.of(...bytes).buffer);
  assert.equal(status(view(2, 1)), 'preparing');
  assert.equal(status(view(2, 2)), 'playing');
  assert.equal(status(view(2, 3)), 'done');
  assert.equal(status(view(2, 5)), 'invalid');
  assert.throws(() => status(view(1, 0, 0, 0, 0, 0)));
});
