import test from 'node:test';
import assert from 'node:assert/strict';
import { FootTrace } from './foot-trace.js';

const left = { x: 0, y: .04, z: 0 };
const right = { x: 0, y: -.04, z: 0 };

test('each trail follows its sole and ignores stationary noise', () => {
  let changes = 0;
  const trace = new FootTrace(() => changes++);
  trace.sample(left, right);
  trace.sample({ ...left, z: .00005 }, right);
  const swing = { ...right, x: .03, z: .01 };
  trace.sample(left, swing);
  assert.equal(changes, 2);
  assert.deepEqual(trace.left.points, [left]);
  assert.deepEqual(trace.right.points, [right, swing]);
  assert.deepEqual(trace.right.marker.position.toArray(), [.03, -.04, .01]);
  assert.equal(trace.left.line.geometry.instanceCount, 0);
  const line = trace.right.line.geometry;
  assert.equal(line.instanceCount, 1);
  assert.deepEqual(line.attributes.instanceStart.data.array.slice(0, 6),
    new Float32Array([0, -.04, 0, .03, -.04, .01]));
});

test('clearing starts a fresh path without a segment from the previous pose', () => {
  const trace = new FootTrace(() => {});
  trace.sample(left, right);
  trace.sample({ ...left, x: .1 }, { ...right, x: .1 });
  trace.clearTrace();
  trace.sample(left, right);
  for (const trail of [trace.left, trace.right]) {
    assert.equal(trail.line.geometry.instanceCount, 0);
    assert.equal(trail.points.length, 1);
    assert.equal(trail.marker.position.x, 0);
  }
});

test('the graph and 3D trail retain the same segments when history fills up', () => {
  const trace = new FootTrace(() => {});
  const line = trace.left.line.geometry;
  const capacity = line.attributes.instanceStart.count;
  for (let i = 0; i <= capacity + 2; i++) trace.sample({ ...left, x: i / 1000 }, right);
  assert.equal(line.instanceCount, capacity);
  assert.equal(trace.left.points.length, capacity + 1);
  assert.equal(trace.left.points[0].x, .002);
  assert.equal(line.attributes.instanceStart.getX(0), Math.fround(.002));
  assert.equal(line.attributes.instanceEnd.getX(capacity - 1), Math.fround(trace.left.points.at(-1).x));
});
