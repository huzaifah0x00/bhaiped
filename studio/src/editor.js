import '@fontsource-variable/dm-sans';
import './studio.css';
import { html, render } from 'lit';
import { live } from 'lit/directives/live.js';
import {
  createElement,
  Folder,
  ChevronDown,
  Undo2,
  Redo2,
  Check,
  Upload,
  Minus,
  Square,
  X,
  Box,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
  Play,
  Copy,
  FlipHorizontal,
  Plus,
  Trash2,
  Square as Stop,
  Settings2,
  ArrowLeftRight,
} from 'lucide';
import { Stage } from './scene.js';
import { handles } from './handles.js';
import { initial, browse, saveVersion } from './library.js';
import { limits, clamp, joints, jointName, mirror, zero, checkAnimation } from './sequence.js';

const $ = (s) => document.querySelector(s);
const icon = (i, attrs) => createElement(i, attrs);
const clone = structuredClone;
const key = 'studio.draft.v1';
const undo = [],
  redo = [];
let doc,
  stage,
  joint = 2,
  ghost = true,
  loop = true,
  physics = false,
  view = 'Perspective',
  running = false,
  local = true;
let dragStart, toastTimer;
const current = () => doc.steps[doc.selected];
function toast(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#notice').hidden = true), 3800);
}
function persist() {
  try {
    localStorage.setItem(key, JSON.stringify(doc));
    local = true;
  } catch {
    local = false;
    toast('Local storage is full. Save to the library before closing.');
  }
}
function record(previous) {
  undo.push(previous);
  if (undo.length > 100) undo.shift();
  redo.length = 0;
}
function edit(action) {
  const previous = clone(doc);
  try {
    action();
    checkAnimation(doc);
  } catch (e) {
    doc = previous;
    toast(e.message);
    refresh();
    return;
  }
  if (JSON.stringify(previous) !== JSON.stringify(doc)) record(previous);
  refresh();
}
function history(from, to) {
  if (!from.length) return;
  stop();
  to.push(clone(doc));
  doc = from.pop();
  refresh();
}
function refresh() {
  persist();
  stage.show(current(), ghost && doc.steps[doc.selected - 1]);
  header();
  inspector();
  timeline();
  tools();
}
function openAnimation(item) {
  doc = { ...item, selected: 0, lo: 0, hi: item.steps.length - 1 };
}
function openLibrary() {
  stop();
  browse(
    (item) => edit(() => openAnimation(item)),
    (step) => insert(step),
  );
}
function save() {
  stop();
  saveVersion(doc, (name) => {
    doc.name = name;
    persist();
    header();
    toast('Saved “' + name + '” to the library');
  });
}
function select(i, extend = false) {
  stop();
  const index = clamp(i, 0, doc.steps.length - 1);
  if (extend) {
    doc.lo = Math.min(doc.selected, index);
    doc.hi = Math.max(doc.selected, index);
  } else {
    doc.selected = index;
    if (index < doc.lo || index > doc.hi) {
      doc.lo = 0;
      doc.hi = doc.steps.length - 1;
    }
  }
  refresh();
}
function selectJoint(i) {
  joint = i;
  stage.dirty = true;
  inspector();
}
function angle(value) {
  current().deg[joint] = clamp(Math.round(value * 10) / 10, ...limits[joint]);
}
function nudge(delta) {
  edit(() => angle(current().deg[joint] + delta));
}
function insert(step) {
  edit(() => {
    doc.steps.splice(++doc.selected, 0, clone(step));
    doc.hi = Math.max(doc.selected, Math.min(doc.hi + 1, doc.steps.length - 1));
    doc.lo = Math.min(doc.lo, doc.selected);
  });
}
function remove() {
  if (doc.steps.length === 1) {
    toast('Keep at least one pose. Use Library to start a new animation.');
    return;
  }
  edit(() => {
    doc.steps.splice(doc.selected, 1);
    doc.selected = Math.min(doc.selected, doc.steps.length - 1);
    doc.hi = Math.min(doc.steps.length - 1, Math.max(doc.selected, doc.hi - 1));
    doc.lo = Math.min(doc.selected, doc.lo);
  });
}
function reorder(from, to) {
  if (from === to || to < 0 || to >= doc.steps.length) return;
  edit(() => {
    const [step] = doc.steps.splice(from, 1);
    doc.steps.splice(to, 0, step);
    doc.selected = to;
    doc.lo = Math.min(to, doc.lo);
    doc.hi = Math.max(to, doc.hi);
  });
}
function button(title, image, click, disabled = false) {
  return html`<button
    class="plain"
    title=${title}
    aria-label=${title}
    ?disabled=${disabled}
    @click=${click}
  >
    ${icon(image)}
  </button>`;
}
function header() {
  render(
    html`
      <h1>Bhai-ped Studio</h1>
      <div class="rule"></div>
      <button class="plain" @click=${openLibrary}>${icon(Folder)} Library</button>
      <div class="doc">
        <input
          aria-label="Animation name"
          title=${doc.name}
          maxlength="160"
          .value=${live(doc.name)}
          @change=${(e) => edit(() => (doc.name = e.target.value.trim() || 'Untitled'))}
        />
        ${button('Open animation', ChevronDown, openLibrary)}
      </div>
      <div class="rule"></div>
      ${button('Undo (Ctrl+Z)', Undo2, () => history(undo, redo), !undo.length)}
      ${button('Redo (Ctrl+Shift+Z)', Redo2, () => history(redo, undo), !redo.length)}
      <div class="grow"></div>
      <span class="status">${local ? icon(Check) : ''}${local ? 'Saved locally' : 'Not saved'}</span>
      <button id="save" @click=${save}>${icon(Upload)} Save to library</button>
      <div class="rule"></div>
      ${button('Minimize', Minus, () => window.desktop.window('minimize'))}
      ${button('Maximize or restore', Square, () => window.desktop.window('maximize'))}
      ${button('Close', X, () => window.desktop.window('close'))}
    `,
    $('header'),
  );
}
function toggle(label, state, change) {
  return html`<label class="toggle"
    ><input
      type="checkbox"
      .checked=${live(state)}
      @change=${(e) => change(e.target.checked)}
    />${label}</label
  >`;
}
function tools() {
  render(
    html`
      <label class="camera"
        >${icon(Box)}<select aria-label="Camera" @change=${(e) => stage.view((view = e.target.value))}>
          ${['Perspective', 'Front', 'Side', 'Top'].map((v) => html`<option ?selected=${v === view}>${v}</option>`)}
        </select></label
      >
      ${button('Reset view', RotateCcw, () => stage.view(view))}
      <div class="rule"></div>
      ${toggle('Ghost pose', ghost, (on) => {
        ghost = on;
        if (!running) stage.show(current(), ghost && doc.steps[doc.selected - 1]);
      })}
      <div class="grow"></div>
      <label class="mode" title="Preview commanded angles or run a free-standing MuJoCo simulation"
        >${icon(Settings2)}<select
          aria-label="Preview mode"
          ?disabled=${running}
          @change=${(e) => (physics = e.target.selectedIndex === 1)}
        >
          <option>Pose preview</option>
          <option>Floor physics</option>
        </select></label
      >
    `,
    $('#tools'),
  );
}
function field(index) {
  const jointField = typeof index === 'number',
    isHold = index === 'hold';
  const [min, max] = jointField ? limits[index] : isHold ? [-3600, 3600] : [1, 1000];
  const label = jointField ? jointName(index) : isHold ? 'Hold' : 'Move speed';
  const v = jointField ? current().deg[index] : current()[index];
  const shown =
    v === undefined ? '' : isHold ? String(Number.isInteger(v) ? v.toFixed(2) : v) : String(v);
  function change(e) {
    const input = e.currentTarget;
    if (!jointField && !isHold && input.value === '' && !input.validity.badInput) {
      edit(() => delete current().speed);
      return;
    }
    if (!input.checkValidity() || !Number.isFinite(input.valueAsNumber)) {
      toast(label + ' must be between ' + min + ' and ' + max);
      input.value = shown;
      return;
    }
    const value = input.valueAsNumber;
    edit(() => {
      if (jointField) current().deg[index] = value;
      else current()[index] = value;
    });
  }
  return html`<label class="field ${jointField && index === joint ? 'selected' : ''}">
    <input
      type="number"
      aria-label=${label}
      min=${min}
      max=${max}
      step=${jointField ? 0.1 : isHold ? 'any' : 1}
      .value=${live(shown)}
      placeholder="Default"
      ?required=${jointField || isHold}
      @focus=${(e) => {
        if (jointField) selectJoint(index);
        e.target.select();
      }}
      @change=${change}
    />
    <span style=${'--digits:' + shown.length}>${jointField ? '°' : isHold ? 's' : '°/s'}</span></label
  >`;
}
function inspector() {
  const i = doc.selected;
  render(
    html`<div class="row">
        <input
          class="step-name"
          aria-label="Step name"
          title=${current().name}
          .value=${live(current().name)}
          @change=${(e) => edit(() => (current().name = e.target.value.trim() || 'Step ' + (i + 1)))}
        />
        <span class="badge">Step ${i + 1} of ${doc.steps.length}</span>
      </div>
      <div class="angles">
        <span></span><strong>Left</strong><strong>Right</strong>
        ${joints.map((name, j) => html`<span>${name}</span>${field(j)}${field(j + 4)}`)}
      </div>
      <div class="timing">
        <span title="Speed into the selected step. Blank uses the web default of 10°/s for preview."
          >Move speed</span
        >${field('speed')}
        <span title="Negative holds start the next step early">Hold</span>${field('hold')}
      </div>`,
    $('aside'),
  );
}
function stop() {
  if (!running) return;
  running = false;
  document.body.classList.remove('running');
  document.querySelectorAll('.playing').forEach((el) => {
    el.classList.remove('playing');
    el.style.removeProperty('--progress');
  });
  $('aside').inert = false;
  stage.show(current(), ghost && doc.steps[doc.selected - 1]);
  timeline();
  tools();
}
function play() {
  if (running) {
    stop();
    return;
  }
  if (doc.lo === doc.hi && doc.steps[doc.lo].hold <= 0) {
    select(doc.lo);
    toast('Extend the preview range to see motion.');
    return;
  }
  running = true;
  $('aside').inert = true;
  document.body.classList.add('running');
  timeline();
  tools();
  let last = -1;
  function tick(i, fraction) {
    if (i !== last) {
      const prior = $('.playing');
      prior?.style.removeProperty('--progress');
      prior?.classList.remove('playing');
      const el = $('[data-index="' + i + '"]');
      el.classList.add('playing');
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      last = i;
    }
    $('.playing')?.style.setProperty('--progress', fraction * 100 + '%');
  }
  function run() {
    stage.play(doc, physics, tick, () => {
      if (loop && stage.playing.segments.some((s) => s.duration > 0)) run();
      else stop();
    });
  }
  run();
}
const short = (name) =>
  name
    .replace(/^Shift onto right$/i, 'Shift R')
    .replace(/^Shift onto left$/i, 'Shift L')
    .replace(/ (right|left)( forward)?$/i, (_, leg) => ' ' + leg[0].toUpperCase());
let dragged = null;
function frame(step, i) {
  return html`<button
    draggable=${!running}
    data-index=${i}
    title=${step.name + ' · Shift-click to select a range · Drag to reorder'}
    class="frame ${doc.selected === i ? 'selected' : ''}"
    aria-pressed=${doc.selected === i}
    @click=${(e) => select(i, e.shiftKey)}
    @dragstart=${(e) => {
      dragged = i;
      e.dataTransfer.setData('text/plain', String(i));
      e.dataTransfer.effectAllowed = 'move';
    }}
    @dragend=${() => {
      dragged = null;
    }}
    @dragover=${(e) => {
      if (dragged !== null) {
        e.preventDefault();
        e.currentTarget.classList.add('over');
      }
    }}
    @dragleave=${(e) => e.currentTarget.classList.remove('over')}
    @drop=${(e) => {
      e.preventDefault();
      e.currentTarget.classList.remove('over');
      if (dragged !== null && !running) reorder(dragged, i);
      dragged = null;
    }}
  >
    <img draggable="false" alt="" src=${stage.thumbnail(step.deg)} /><span
      ><b>${i + 1}</b><em>${short(step.name)}</em></span
    >
  </button>`;
}
function rangeDrag(e, edge) {
  if (running) return;
  const target = e.currentTarget;
  target.setPointerCapture(e.pointerId);
  target.onpointermove = (move) => {
    const strip = $('.strip');
    const i = Math.floor(
      ((move.clientX - strip.getBoundingClientRect().left) / strip.clientWidth) * doc.steps.length,
    );
    if (edge === 'lo') doc.lo = clamp(i, 0, doc.hi);
    else doc.hi = clamp(i, doc.lo, doc.steps.length - 1);
    range();
  };
  target.onlostpointercapture = () => {
    target.onpointermove = null;
    doc.selected = clamp(doc.selected, doc.lo, doc.hi);
    refresh();
  };
}
function range() {
  const { lo, hi, steps } = doc;
  const bar = $('.range');
  bar.style.left = (lo * 100) / steps.length + '%';
  bar.style.width = ((hi - lo + 1) * 100) / steps.length + '%';
  bar.querySelector('span').textContent = 'Preview range (' + (lo + 1) + '–' + (hi + 1) + ')';
}
function timeline() {
  const len = doc.steps.length;
  const bar = html`<div class="transport">
    <button class="primary" id="preview" title="Space" @click=${play}>
      ${icon(running ? Stop : Play, { fill: 'currentColor' })}${running ? 'Stop preview' : 'Preview range'}
    </button>
    ${toggle('Loop', loop, (v) => (loop = v))}
    <div class="rule"></div>
    ${button('Previous step', ChevronLeft, () => select(doc.selected - 1), !doc.selected)}
    ${button('Next step', ChevronRight, () => select(doc.selected + 1), doc.selected === len - 1)}
    ${button(
      'Select full range (Ctrl+A)',
      ArrowLeftRight,
      () => {
        doc.lo = 0;
        doc.hi = len - 1;
        range();
        persist();
      },
      running,
    )}
    <div class="grow"></div>
    ${button('Delete step (Delete)', Trash2, remove, running || len === 1)}
    <button ?disabled=${running} @click=${() => insert(current())}>${icon(Copy)} Duplicate</button>
    <button
      ?disabled=${running}
      title="Reflect this pose and exchange legs"
      @click=${() => edit(() => (doc.steps[doc.selected] = mirror(current())))}
    >
      ${icon(FlipHorizontal)} Mirror
    </button>
    <button
      class="primary"
      ?disabled=${running}
      title="Insert a new pose after this one, starting from these angles"
      @click=${() => insert({ ...zero(), deg: current().deg, name: 'Step ' + (doc.selected + 2) })}
    >
      ${icon(Plus)} Insert
    </button>
  </div>`;
  render(
    html`${bar}
      <div class="film">
        <div
          class="strip"
          style=${'min-width:' + len * 120 + 'px;grid-template-columns:repeat(' + len + ',1fr)'}
        >
          <div
            class="range"
            title="Drag the ends to set a range. Double-click to reset."
            @dblclick=${() => {
              if (!running) {
                doc.lo = 0;
                doc.hi = len - 1;
                range();
                persist();
              }
            }}
          >
            <button aria-label="Drag start of preview" @pointerdown=${(e) => rangeDrag(e, 'lo')}></button
            ><span></span
            ><button aria-label="Drag end of preview" @pointerdown=${(e) => rangeDrag(e, 'hi')}></button>
          </div>
          ${doc.steps.map(frame)}
        </div>
      </div>`,
    $('footer'),
  );
  range();
  if (!running) $('.frame.selected').scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
function keyboard(e) {
  if ($('dialog').open || !doc) return;
  const cmd = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (e.target.matches('input:not([type=checkbox])')) {
    if (k === 'enter') e.target.blur();
    if (k === 'escape') {
      inspector();
      header();
      e.target.blur();
    }
    if (!cmd || k !== 's') return;
    e.target.blur();
  }
  if (cmd && k === 's') save();
  else if (cmd && k === 'z') e.shiftKey ? history(redo, undo) : history(undo, redo);
  else if (cmd && k === 'y') history(redo, undo);
  else if (k === 'escape') stop();
  else if (k === ' ' && !e.target.matches('select')) play();
  else if (running || e.target.matches('select')) return;
  else if (cmd && k === 'a') {
    doc.lo = 0;
    doc.hi = doc.steps.length - 1;
    range();
    persist();
  } else if (cmd && k === 'd') insert(current());
  else if (k === 'delete') remove();
  else if (k === 'arrowleft' || k === 'arrowright') {
    const dir = k === 'arrowleft' ? -1 : 1;
    if (e.altKey) reorder(doc.selected, doc.selected + dir);
    else select(doc.selected + dir, e.shiftKey);
  } else if (k === 'arrowup' || k === 'arrowdown')
    nudge((k === 'arrowup' ? 1 : -1) * (e.shiftKey ? 5 : 1));
  else return;
  e.preventDefault();
}
async function start() {
  stage = new Stage($('#viewport'));
  const [, item] = await Promise.all([stage.init(), initial()]);
  try {
    doc = JSON.parse(localStorage.getItem(key));
    checkAnimation(doc);
    if (
      ![doc.selected, doc.lo, doc.hi].every((i) => Number.isInteger(i) && doc.steps[i]) ||
      doc.hi < doc.lo
    )
      throw Error();
  } catch {
    openAnimation(item);
    doc.selected = Math.min(1, doc.hi);
    doc.hi = Math.min(2, doc.hi);
  }
  handles(stage, {
    select: selectJoint,
    getJoint: () => joint,
    nudge,
    change: (value) => {
      dragStart ??= clone(doc);
      angle(value);
      stage.pose(current().deg);
      inspector();
    },
    commit: () => {
      if (dragStart) {
        record(dragStart);
        dragStart = null;
        refresh();
      }
    },
  });
  $('#loading').hidden = true;
  refresh();
  document.addEventListener('keydown', keyboard);
  $('.film').addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) $('.film').scrollLeft += e.deltaY;
    },
    { passive: true },
  );
}
start().catch((e) => {
  console.error(e);
  $('#loading').textContent = 'Could not start Studio. ' + e.message;
});
