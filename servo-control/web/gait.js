// Joint targets use Pose Studio signs. Keep integer centidegrees through to the ESP32.
export const stance = [0, -2000, 2000, 0, 0, 2000, -2000, 0];
const low = [-1800, -3500, 0, -2200];
const high = [1800, 1500, 4500, 2200];

// Match main.cpp's default offsets and PCA9685 clock in the preview only.
// The firmware adds the trims to the recorded joint targets.
const trims = [-6, 10, -11, -30, -15, -13, -10, -7];
const tickUs = Math.round(27000000 / (4096 * 50)) / 27;
export function pulseAngle(v, j) {
  const servo = 90 + v + trims[j];
  const pulse = Math.floor(500 + 2000 * servo / 180);
  const ticks = Math.floor(pulse / tickUs);
  return (ticks * tickUs - 500) * .09 - 90 - trims[j];
}

export function clip(source, count, amplitude = 1, tempo = 1) {
  if (!Number.isInteger(count) || count < 1 || count > 500 || count > source.length ||
      !(amplitude > 0 && amplitude <= 1 && tempo > 0 && tempo <= 1)) throw Error('Invalid clip settings');
  let previous = stance;
  return Array.from({ length: count }, (_, index) => {
    const time = (index + 1) * tempo;
    const i = Math.ceil(time) - 1;
    const from = i === 0 ? stance : source[i - 1];
    const next = source[i].map((v, j) => {
      const interpolated = from[j] + (v - from[j]) * (time - i);
      const angle = Math.round(stance[j] + amplitude * (interpolated - stance[j]));
      const model = j < 4 ? angle : -angle;
      if (!Number.isInteger(angle) || model < low[j % 4] || model > high[j % 4] ||
          Math.abs(angle - previous[j]) > 600) throw Error('Gait exceeds joint or speed limits');
      return angle;
    });
    if (next.length !== 8) throw Error('Expected eight angles');
    previous = next;
    return next;
  });
}

export function playCommand(name, count) {
  const id = ['walk', 'pace', 'rapid'].indexOf(name);
  if (id < 0 || !Number.isInteger(count) || count < 1 || count > 500) throw Error('Invalid gait');
  return Uint8Array.of(0x10 + id, count, count >> 8);
}

export function status(view) {
  if (view.byteLength !== 2 || view.getUint8(0) !== 2) throw Error('Built-in gaits require newer firmware.');
  return ['idle', 'preparing', 'playing', 'done'][view.getUint8(1)] ?? 'invalid';
}
