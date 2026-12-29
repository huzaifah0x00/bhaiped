import { captureStep, validAngles } from '../../servo-control/web/recording.js';

export const limits = Array.from({ length: 8 }, (_, i) => (i === 5 ? [-45, 90] : [-90, 90]));
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const zero = () => captureStep(Array(8).fill(0), 'Stand');
export const joints = ['Hip roll', 'Hip pitch', 'Knee', 'Ankle roll'];
export const jointName = (i) => (i < 4 ? 'Left ' : 'Right ') + joints[i % 4].toLowerCase();

export function checkAnimation(a) {
  if (typeof a?.name !== 'string' || !a.name.trim() || !Array.isArray(a.steps) || !a.steps.length)
    throw Error('An animation needs a name and at least one step.');
  for (const [i, s] of a.steps.entries()) {
    if (
      s?.kind !== 'capture' ||
      typeof s.name !== 'string' ||
      !validAngles(s.deg) ||
      s.deg.some((v, j) => v < limits[j][0] || v > limits[j][1])
    )
      throw Error('Check joint limits in step ' + (i + 1) + '.');
    if (
      !Number.isFinite(s.hold) ||
      Math.abs(s.hold) > 3600 ||
      (s.speed !== undefined && (!Number.isInteger(s.speed) || s.speed < 1 || s.speed > 1000))
    )
      throw Error('Check timing in step ' + (i + 1) + '.');
  }
}
export function loadAnimation(item, poses = []) {
  const steps = item.steps.map((s, i) => {
    const p = s.poseId ? poses.find((p) => p.id === s.poseId) : s;
    if (!validAngles(p?.deg)) throw Error('Missing or invalid pose in step ' + (i + 1));
    return captureStep(
      p.deg,
      p.name || 'Step ' + (i + 1),
      s.hold === undefined ? item.hold : s.hold,
      s.speed,
    );
  });
  const animation = { name: item.name || 'Untitled walk', steps };
  checkAnimation(animation);
  return animation;
}
export function mirror(step) {
  const deg = step.deg
    .slice(4)
    .concat(step.deg.slice(0, 4))
    .map((v) => -v);
  const name = step.name.replace(/\bleft\b|\bright\b/gi, (word) => {
    const swap = word.toLowerCase() === 'left' ? 'right' : 'left';
    return word[0] === word[0].toUpperCase() ? swap[0].toUpperCase() + swap.slice(1) : swap;
  });
  const next = { ...step, name, deg };
  checkAnimation({ name: 'Mirror', steps: [next] });
  return next;
}

export function poseAt(segment, seconds) {
  return segment.start.map(
    (v, j) => v + clamp(segment.target[j] - v, -seconds * segment.speed, seconds * segment.speed),
  );
}
// Start on the first selected pose. A negative hold interrupts the ramp into
// that pose. The following ramp must begin at the actual interrupted angles.
export function plan(steps, lo, hi) {
  let start = steps[lo].deg;
  const segments = [];
  for (let i = lo; i <= hi; i++) {
    const { deg: target, hold, speed = 10 } = steps[i];
    const move = Math.max(...start.map((v, j) => Math.abs(target[j] - v))) / speed;
    const duration = Math.max(0, move + (i === hi ? Math.max(0, hold) : hold));
    const segment = { i, start, target, speed, duration };
    segments.push(segment);
    start = poseAt(segment, duration);
  }
  return segments;
}
