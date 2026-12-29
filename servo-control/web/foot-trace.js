import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// One minute of continuous movement at 50 Hz. Ignore sub-0.1 mm jitter
// so a stationary foot keeps its path available for inspection.
const MAX_SEGMENTS = 3000;
const overlay = { transparent: true, depthTest: false, depthWrite: false };

class Trail extends THREE.Group {
  constructor(color) {
    super();
    this.color = color;
    this.points = [];
    const geometry = new LineSegmentsGeometry().setPositions(new Float32Array(MAX_SEGMENTS * 6));
    geometry.attributes.instanceStart.data.setUsage(THREE.DynamicDrawUsage);
    this.line = new LineSegments2(geometry, new LineMaterial({ color, linewidth: 2.5, ...overlay }));
    this.line.frustumCulled = false; // The preallocated buffer starts at the origin.
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(.0035, 16, 10), new THREE.MeshBasicMaterial({ color, ...overlay }));
    this.line.renderOrder = 5;
    this.marker.renderOrder = 6;
    this.add(this.line, this.marker);
    this.reset();
  }

  reset() {
    this.points.length = 0;
    this.line.geometry.instanceCount = 0;
    this.marker.visible = false;
  }

  append(point) {
    const prev = this.points.at(-1);
    const { x, y, z } = point;
    if (prev) {
      if (Math.hypot(x - prev.x, y - prev.y, z - prev.z) < .0001) return false;
      const geometry = this.line.geometry;
      const { instanceStart, instanceEnd } = geometry.attributes;
      if (geometry.instanceCount === MAX_SEGMENTS) {
        this.points.shift();
        instanceStart.data.array.copyWithin(0, 6);
        geometry.instanceCount--;
      }
      const index = geometry.instanceCount++;
      instanceStart.setXYZ(index, prev.x, prev.y, prev.z);
      instanceEnd.setXYZ(index, x, y, z);
      instanceStart.data.needsUpdate = true; // Both endpoints share one interleaved buffer.
    }
    this.points.push(point);
    this.marker.position.set(x, y, z);
    this.marker.visible = true;
    return true;
  }
}

export class FootTrace extends THREE.Group {
  constructor(onChange) {
    super();
    this.left = new Trail('#007e79');
    this.right = new Trail('#d45b18');
    this.add(this.left, this.right);
    this.onChange = onChange;
  }

  clearTrace() {
    this.left.reset();
    this.right.reset();
  }

  sample(left, right) {
    const movedLeft = this.left.append(left);
    const movedRight = this.right.append(right);
    if (movedLeft || movedRight) this.onChange();
  }
}

// Round world coordinates outwards in millimeters and leave room for the markers.
function range(trails, axis) {
  let min = Infinity, max = -Infinity;
  for (const { points } of trails) {
    for (const point of points) {
      const mm = point[axis] * 1000;
      min = Math.min(min, mm);
      max = Math.max(max, mm);
    }
  }
  const padding = Math.max(5, (max - min) * .08);
  const interval = (max - min + 2 * padding) / 5;
  const unit = 10 ** Math.floor(Math.log10(interval));
  const step = [1, 2, 5, 10].find(n => n * unit >= interval) * unit;
  const rounding = Math.max(1, Math.floor(step / 2));
  const low = Math.floor((min - padding) / rounding) * rounding;
  const high = Math.ceil((max + padding) / rounding) * rounding;
  return [low, high, step];
}

function drawPlot(canvas, trails, axis, [xMin, xMax]) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(window.devicePixelRatio, 2);
  const ctx = canvas.getContext('2d');
  if (canvas.width !== Math.round(w * scale)) canvas.width = Math.round(w * scale);
  if (canvas.height !== Math.round(h * scale)) canvas.height = Math.round(h * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const [yMin, yMax, yStep] = range(trails, axis);
  const left = 34, right = w - 16, top = 9, bottom = h - 20;
  const px = x => left + (x - xMin) / (xMax - xMin) * (right - left);
  const py = y => bottom - (y - yMin) / (yMax - yMin) * (bottom - top);
  ctx.font = '10px system-ui';
  ctx.fillStyle = '#52695b';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  for (let y = Math.ceil(yMin / yStep) * yStep; y <= yMax; y += yStep) {
    ctx.strokeStyle = y === 0 ? '#99afa2' : '#d9e3dc';
    ctx.beginPath();
    ctx.moveTo(left, py(y));
    ctx.lineTo(right, py(y));
    ctx.stroke();
    ctx.fillText(y, left - 4, py(y));
  }
  ctx.textAlign = 'center';
  ctx.strokeStyle = '#d9e3dc';
  ctx.beginPath();
  for (const x of [xMin, xMax]) {
    ctx.moveTo(px(x), bottom);
    ctx.lineTo(px(x), top);
    ctx.fillText(x, px(x), bottom + 12);
  }
  ctx.stroke();
  ctx.fillText('Forward (X)', (left + right) / 2, bottom + 12);
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const { color, points } of trails) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(px(p.x * 1000), py(p[axis] * 1000));
    ctx.stroke();
  }
  for (const { color, points } of trails) {
    const p = points.at(-1);
    ctx.beginPath();
    ctx.arc(px(p.x * 1000), py(p[axis] * 1000), 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.stroke();
  }
}

export function bindFootTrace(sim, panel, toggle) {
  const side = panel.querySelector('#trace-side'), top = panel.querySelector('#trace-top');
  let pending = false;
  function draw() {
    pending = false;
    if (panel.hidden || !trace.left.points.length) return;
    const trails = [trace.left, trace.right];
    const forward = range(trails, 'x');
    drawPlot(side, trails, 'z', forward);
    drawPlot(top, trails, 'y', forward);
  }
  const trace = new FootTrace(() => {
    if (!pending) requestAnimationFrame(draw);
    pending = true;
  });
  for (const key of panel.querySelectorAll('[data-foot]')) {
    key.style.setProperty('--trace-color', trace[key.dataset.foot].color);
  }
  const observer = new ResizeObserver(draw);
  observer.observe(side);
  observer.observe(top);
  toggle.addEventListener('change', () => {
    panel.hidden = !toggle.checked;
    sim.setFootTrace(toggle.checked ? trace : null);
  });
  panel.querySelector('#clear-foot-trace').addEventListener('click', () => sim.resetFootTrace());
}
