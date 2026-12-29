import test from 'node:test';
import assert from 'node:assert/strict';
import gaits from './gaits.json' with { type: 'json' };
import { clip, stance, playCommand, status, gaitVersion } from './gait.js';

test('every rate plays the full clip with bounded 50 Hz updates and an exact final frame', () => {
  for (const { frames } of Object.values(gaits)) {
    assert.deepEqual(clip(frames, 500), frames);
    for (const amplitude of [.5, .75]) {
      const reduced = clip(frames, 500, amplitude);
      assert.deepEqual(clip(frames, 500, amplitude, 25).filter((_, i) => i % 2), reduced);
    }
    for (let hz = 10; hz <= 50; hz += .5) {
      const slow = clip(frames, 500, 1, hz);
      assert.equal(slow.length, Math.ceil(25000 / hz));
      assert.deepEqual(slow.at(-1), frames.at(-1));
      const short = clip(frames, 25, 1, hz);
      assert.deepEqual(short.at(-1), frames[24]);
      assert.deepEqual(short.slice(0, -1), slow.slice(0, short.length - 1));
    }
  }
  const start = gaits.walk.frames[0];
  assert.deepEqual(start, [-1, -2117, 2012, 62, 241, 1960, -2019, 13]);
  const half = clip(gaits.walk.frames, 2, 1, 25);
  assert.deepEqual(half[0], [0, -2058, 2006, 31, 121, 1980, -2009, 7]);
  assert.deepEqual(half[1], start);
  assert.deepEqual(half[2], start.map((v, j) => Math.round((v + gaits.walk.frames[1][j]) / 2)));
  assert.deepEqual(half[3], gaits.walk.frames[1]);
  assert.deepEqual(clip(gaits.walk.frames, 1, .5)[0], half[0]);
});

test('rejects unsafe or invalid clips', () => {
  for (const hz of [0, 9.5, 25.1, 50.5, NaN, Infinity]) {
    assert.throws(() => clip(gaits.walk.frames, 50, 1, hz));
    assert.throws(() => playCommand('walk', 50, hz));
  }
  for (const bad of [0, 501, NaN, 1.5]) assert.throws(() => clip(gaits.walk.frames, bad));
  assert.throws(() => clip([[...stance, 0]], 1));
  assert.throws(() => clip([[601, ...stance.slice(1)]], 1));
  assert.throws(() => clip([[NaN, ...stance.slice(1)]], 1));
});

test('normal speed keeps legacy commands, slower playback requires rate support', () => {
  assert.deepEqual([...playCommand('walk', 50)], [16, 50, 0]);
  assert.deepEqual([...playCommand('pace', 250)], [17, 250, 0]);
  assert.deepEqual([...playCommand('rapid', 500)], [18, 244, 1]);
  assert.deepEqual([...playCommand('walk', 50, 50, 2)], [16, 50, 0]);
  assert.throws(() => playCommand('walk', 50, 25, 2), /Update/);
  assert.deepEqual([...playCommand('walk', 50, 25, 3)], [16, 50, 0, 50]);
  assert.deepEqual([...playCommand('walk', 50, 25, 4)], [16, 50, 0, 50]);
  assert.deepEqual([...playCommand('pace', 250, 37.5, 3)], [17, 250, 0, 75]);
  assert.deepEqual([...playCommand('rapid', 500, 10, 3)], [18, 244, 1, 20]);
  assert.throws(() => playCommand('other', 1));
  for (const n of [0, 501, 1.5, NaN]) assert.throws(() => playCommand('walk', n));
});

test('built-in playback reports two-byte status and rejects the old upload protocol', () => {
  const view = (...bytes) => new DataView(Uint8Array.of(...bytes).buffer);
  assert.equal(gaitVersion(view(4, 0)), 4);
  assert.equal(gaitVersion(view(3, 0)), 3);
  assert.equal(gaitVersion(view(2, 0)), 2);
  assert.equal(gaitVersion(view(3, 0, 1)), null);
  assert.equal(gaitVersion(view(5, 0)), null);
  assert.equal(status(view(4, 2)), 'playing');
  assert.equal(status(view(3, 2)), 'playing');
  assert.equal(status(view(2, 1)), 'preparing');
  assert.equal(status(view(2, 2)), 'playing');
  assert.equal(status(view(2, 3)), 'done');
  assert.equal(status(view(2, 5)), 'invalid');
  assert.throws(() => status(view(1, 0, 0, 0, 0, 0)));
});
