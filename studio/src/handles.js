import { jointName, clamp } from './sequence.js';
import { createElement, Minus, Plus } from 'lucide';

// The overlay tracks MuJoCo's world joint anchors through orbit, zoom and pose changes.
export function handles(stage, { select, getJoint, change, commit, nudge }) {
  const markers = document.querySelector('#markers'),
    label = document.querySelector('#handle');
  const guide = document.createElement('canvas');
  markers.append(guide);
  let arc;
  const viewport = document.querySelector('#viewport');
  function hit(e) {
    if (!arc || markers.clientWidth === 0) return;
    const rect = markers.getBoundingClientRect(),
      x = e.clientX - rect.left - arc.x,
      y = e.clientY - rect.top - arc.y;
    const angle = Math.atan2(y, x);
    return Math.abs(Math.hypot(x, y) - arc.r) < 14 && angle >= arc.a - 0.16 && angle <= arc.b + 0.16;
  }
  viewport.addEventListener('pointermove', (e) => {
    viewport.style.cursor = hit(e) ? 'ns-resize' : '';
  });
  viewport.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button === 0 && hit(e)) {
        e.stopPropagation();
        buttons[getJoint()].onpointerdown(e);
      }
    },
    true,
  );
  const buttons = Array.from({ length: 8 }, (_, i) => {
    const button = document.createElement('button');
    button.className = 'pivot';
    button.title = jointName(i) + ' · Drag vertically to adjust';
    button.setAttribute('aria-label', jointName(i));
    markers.append(button);
    button.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') select(i);
    };
    button.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      document.activeElement?.blur();
      select(i);
      const start = stage.targets[i];
      button.setPointerCapture(e.pointerId);
      button.onpointermove = (move) => {
        const dy = e.clientY - move.clientY;
        change(start + Math.round(dy / (move.shiftKey ? 8 : 3)));
      };
      button.onlostpointercapture = () => {
        button.onpointermove = null;
        commit();
      };
    };
    return button;
  });
  const name = document.createElement('span'),
    value = document.createElement('b');
  label.append(name, value);
  for (const [icon, step] of [
    [Minus, -1],
    [Plus, 1],
  ]) {
    const b = document.createElement('button');
    b.title = step < 0 ? 'Decrease one degree' : 'Increase one degree';
    b.setAttribute('aria-label', b.title);
    b.append(createElement(icon));
    b.onclick = () => nudge(step);
    label.append(b);
  }
  stage.onDraw = () => {
    const i = getJoint();
    const w = markers.clientWidth,
      h = markers.clientHeight;
    if (!w || !h) return;
    const positions = buttons.map((b, j) => {
      const [x, y] = stage.anchor(j);
      b.style.left = x + 'px';
      b.style.top = y + 'px';
      b.classList.toggle('active', i === j);
      b.setAttribute('aria-pressed', String(i === j));
      return [x, y];
    });
    const [x, y] = positions[i];
    name.textContent = jointName(i);
    value.textContent = stage.targets[i] + '°';
    const lw = label.offsetWidth,
      lh = label.offsetHeight;
    const side = (x < w / 2 && x > lw + 75) || x + lw + 75 > w ? -1 : 1;
    const left = clamp(
      side < 0 ? Math.min(x - 76, w * 0.34) - lw : Math.max(x + 76, w * 0.66),
      10,
      w - lw - 10,
    );
    const top = clamp(y < 132 ? y + 72 : y - 100, 68, h - lh - 12);
    label.style.left = left + 'px';
    label.style.top = top + 'px';
    const ratio = window.devicePixelRatio;
    guide.width = w * ratio;
    guide.height = h * ratio;
    const ctx = guide.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.strokeStyle = '#a3f4cb';
    ctx.fillStyle = '#88f6ba24';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(left + lw * (side < 0 ? 0.78 : 0.22), top + lh / 2);
    ctx.stroke();
    const r = Math.min(72, h * 0.12),
      mid = side < 0 ? Math.PI * 0.79 : Math.PI * 0.21;
    const a = mid - 0.67,
      b = mid + 0.67;
    arc = { x, y, r, a, b };
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, a, b);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r, a, b);
    ctx.stroke();
    for (const angle of [a, b]) {
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * r, y + Math.sin(angle) * r, 3.7, 0, Math.PI * 2);
      ctx.fillStyle = '#a3f4cb';
      ctx.fill();
    }
  };
}
