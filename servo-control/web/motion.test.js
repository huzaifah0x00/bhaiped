import test from 'node:test';
import assert from 'node:assert/strict';
import { linkedNudge, linkedPresets } from './motion.js';
const limits = Array.from({ length: 8 }, () => [-90, 90]);
test('linked bend preserves offsets and untouched joints', () => {
  const pose = [-10, 0, 10, 10, 10, 0, -10, -5];
  assert.deepEqual(linkedNudge(pose, linkedPresets.crouch, 5, limits), [-10, 5, 5, 10, 10, -5, -5, -5]);
  assert.equal(pose[1], 0);
});
test('one joint limit blocks the whole group', () => {
  const pose = [0, 89, 0, 0, 0, 0, 0, 0];
  assert.equal(linkedNudge(pose, linkedPresets.crouch, 5, limits), null);
});
test('mirrored pair adjusts relatively, without snapping to symmetry', () => {
  assert.deepEqual(linkedNudge([15, 20], [[0, 1], [1, -1]], 5, limits), [20, 15]);
});
