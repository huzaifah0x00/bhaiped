// Shared, side-effect-free pose operations. Signs use editor angle conventions.
export const linkedPresets = {
  leftBend: [[1, 1], [2, -1]],
  rightBend: [[5, -1], [6, 1]],
  crouch: [[1, 1], [2, -1], [5, -1], [6, 1]],
  leftShift: [[0, 1], [3, -1]],
  rightShift: [[4, 1], [7, -1]],
  shift: [[0, 1], [3, -1], [4, 1], [7, -1]],
};
export function linkedNudge(pose, selection, delta, limits) {
  if (selection.some(([i, sign]) => pose[i] + sign * delta < limits[i][0] || pose[i] + sign * delta > limits[i][1])) return null;
  const next = pose.slice();
  for (const [i, sign] of selection) next[i] = Math.round((pose[i] + sign * delta) * 10) / 10;
  return next;
}
