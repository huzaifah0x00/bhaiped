// Captured steps own their angles; library steps remain linked to a saved pose.
export function captureStep(deg, name, hold = 0, speed = undefined) {
  return { kind: 'capture', name, deg: deg.slice(), hold, ...(speed === undefined ? {} : { speed }) };
}
export function resolveStep(step, findPose) {
  return { ...(step.kind === 'capture' ? step : findPose(step.poseId)), hold: step.hold,
    ...(step.speed === undefined ? {} : { speed: step.speed }) };
}
export function copyStep(step) {
  return step.kind === 'capture' ? captureStep(step.deg, step.name, step.hold, step.speed)
    : { poseId: step.poseId, hold: step.hold, ...(step.speed === undefined ? {} : { speed: step.speed }) };
}
export function validAngles(deg) {
  return Array.isArray(deg) && deg.length === 8 && deg.every(Number.isFinite);
}
export function restoreRecording(value, findPose) {
  if (value?.version !== 1 || typeof value.name !== 'string' || !validAngles(value.editorPose) ||
      !Array.isArray(value.steps) || !value.steps.every(step => step &&
        (step.kind === 'capture' ? typeof step.name === 'string' && validAngles(step.deg) : Boolean(findPose(step.poseId))) &&
        (step.hold === null || Number.isFinite(step.hold)) &&
        (step.speed === undefined || step.speed === null || Number.isFinite(step.speed)))) throw new Error('Invalid recording draft');
  return { name: value.name, editorPose: value.editorPose.slice(), steps: value.steps.map(copyStep),
    selected: Number.isInteger(value.selected) && value.selected >= 0 && value.selected < value.steps.length ? value.selected : null };
}
