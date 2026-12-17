import test from 'node:test';
import assert from 'node:assert/strict';
import { captureStep, copyStep, resolveStep, restoreRecording } from './recording.js';
const angles = [0, 10, -10, 0, 0, -10, 10, 0];
const pose = { id: 'saved', name: 'Standing', deg: angles.slice() };
const findPose = id => id === pose.id ? pose : undefined;

test('capture and saved copies own their angles', () => {
  const editor = angles.slice();
  const captured = captureStep(editor, 'Step 1');
  const saved = copyStep(captured);
  editor[0] = 25; captured.deg[1] = 30;
  assert.equal(captured.deg[0], 0);
  assert.deepEqual(saved.deg, angles);
  assert.equal(saved.hold, 0);
});
test('captured and library-linked steps share playback/export resolution', () => {
  assert.deepEqual(resolveStep(captureStep(angles, 'Step 1', 2), findPose).deg, angles);
  assert.equal(resolveStep({ poseId: 'saved', hold: 1 }, findPose).name, 'Standing');
  assert.deepEqual(copyStep({ ...pose, poseId: 'saved', hold: 1 }), { poseId: 'saved', hold: 1 });
});
test('refresh restores mixed steps, editor pose, selection and name', () => {
  const value = { version: 1, name: 'Walk', steps: [captureStep(angles, 'Step 1'), { poseId: 'saved', hold: 1 }], editorPose: angles, selected: 1 };
  const restored = restoreRecording(JSON.parse(JSON.stringify(value)), findPose);
  assert.equal(restored.name, 'Walk'); assert.equal(restored.selected, 1);
  assert.deepEqual(restored.steps, value.steps);
  restored.editorPose[0] = 50; restored.steps[0].deg[1] = 50;
  assert.equal(value.editorPose[0], 0); assert.equal(value.steps[0].deg[1], 10);
});
test('incomplete hold input survives refresh without becoming a valid zero', () => {
  const value = { version: 1, name: '', steps: [captureStep(angles, 'Step 1', NaN)], editorPose: angles, selected: 9 };
  const restored = restoreRecording(JSON.parse(JSON.stringify(value)), findPose);
  assert.equal(restored.steps[0].hold, null); assert.equal(restored.selected, null);
});
test('step speeds survive capture, copy, resolution and refresh', () => {
  const steps = [captureStep(angles, 'Slow', 0, 20), { poseId: 'saved', hold: 1, speed: 60 }, captureStep(angles, 'Default')];
  const restored = restoreRecording(JSON.parse(JSON.stringify({ version: 1, name: 'Speeds', steps, editorPose: angles })), findPose);
  assert.deepEqual(restored.steps.map(s => resolveStep(copyStep(s), findPose).speed), [20, 60, undefined]);
  assert.equal(Object.hasOwn(copyStep(steps[2]), 'speed'), false);
});
test('incomplete speed input remains invalid after refresh', () => {
  const restored = restoreRecording({ version: 1, name: '', steps: [captureStep(angles, 'Step', 0, null)], editorPose: angles }, findPose);
  assert.equal(restored.steps[0].speed, null);
});
test('bad drafts and missing library references are rejected, not partially restored', () => {
  const value = { version: 1, name: '', steps: [{ poseId: 'missing', hold: 0 }], editorPose: angles };
  assert.throws(() => restoreRecording(value, findPose));
  assert.throws(() => restoreRecording({ ...value, steps: [captureStep([0], 'Bad')] }, findPose));
  assert.throws(() => restoreRecording(null, findPose));
});
