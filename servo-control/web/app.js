import { openLibrary } from './storage.js';
import { Simulator } from './simulator.js';
import { bindFootTrace } from './foot-trace.js';
import { gaitControls } from './gait-controls.js';
import { gaitVersion } from './gait.js';
import { linkedPresets, linkedNudge } from './motion.js';
import { captureStep, resolveStep, copyStep, restoreRecording } from './recording.js';

const storageStatus = document.createElement('div');
storageStatus.setAttribute('role', 'status');
storageStatus.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:10000;padding:6px 12px;border-radius:6px;background:#18252e;color:white;font:12px sans-serif;max-width:90vw';
document.body.append(storageStatus);
const libraryStorage = await openLibrary((message, error = false) => {
  storageStatus.textContent = message;
  storageStatus.style.background = error ? '#8a2929' : '#18252e';
});
const $ = selector => document.querySelector(selector);
const joints = ['Hip roll', 'Hip pitch', 'Knee', 'Ankle roll'];
const channels = [0, 1, 2, 3, 8, 9, 10, 11];
const jointLabels = ['L hip roll', 'L hip pitch', 'L knee', 'L ankle roll', 'R hip roll', 'R hip pitch', 'R knee', 'R ankle roll'];
const poseKey = 'bhaiped-poses';
const animationKey = 'bhaiped-animations';
const poseExchange = $('biped-pose-exchange');
const animationExchange = $('biped-animation-exchange');
const SERVICE = '4f994a00-0900-4e16-91e2-1dd106e5f87d', COMMAND = '4f994a01-0900-4e16-91e2-1dd106e5f87d', STATE = '4f994a02-0900-4e16-91e2-1dd106e5f87d';
const GAIT = '4f994a03-0900-4e16-91e2-1dd106e5f87d';
let draft = Array(8).fill(0), leg = 'left', selected = 0;
const jointLimits = channels.map(ch => ch === 9 ? [-45, 90] : [-90, 90]);
let limits = jointLimits;
let powered = Array(8).fill(false), robotTargets = null, robotOffsets = Array(8).fill(0);
let device = null, writer = null, stateReader = null, live = false, batchPose = false;
const poseCommand = (speed, deg) => `P ${speed} ${deg.join(' ')}`;
let flushing = null, robotIo = Promise.resolve(), robotPlayback = null;
let pending = new Map();
const encoder = new TextEncoder();
let noticeTimer;
function notice(message) { $('#notice').textContent = message; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('#notice').textContent = '', 4500); }
const angle = value => `${value > 0 ? '+' : ''}${Number(value.toFixed(1))}°`;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round = value => Math.round(value * 10) / 10;

const sim = new Simulator($('#viewport'), renderTorque, renderM5Track);
bindFootTrace(sim, $('#foot-trace-panel'), $('#foot-trace-toggle'));
sim.init().then(() => { $('#sim-status').innerHTML = '<i></i> Simulation ready'; $('#sim-status').classList.add('ready'); sim.setPose(draft); renderAnimation(); }).catch(error => {
  $('#sim-status').textContent = 'Simulation unavailable'; $('#view-error').hidden = false;
  $('#view-error').textContent = `Could not load the model: ${error.message}. Start the app with npm run dev from servo-control/.`;
  console.error(error);
});

function selectedIndices() { return leg === 'both' ? [selected, selected + 4] : [selected + (leg === 'right' ? 4 : 0)]; }
function updateDraft(index, value, send = true) {
  stopAnimation();
  draft[index] = round(clamp(value, ...limits[index]));
  sim.setPose(draft); renderEditor();
  saveRecording();
  if (send && live && powered[index]) enqueue(`j${channels[index]}`, `J ${channels[index]} ${draft[index]}`);
}
const linked = new Map();
function applyLinked(selection, delta) {
  if (!selection.length) { notice('Select joints to link first'); return; }
  const next = linkedNudge(draft, selection, delta, limits);
  if (!next) { notice('A linked joint is at its limit'); return; }
  stopAnimation();
  draft = next;
  sim.setPose(draft); renderEditor();
  saveRecording();
  if (live && batchPose && selection.length > 1 && powered.every(Boolean)) {
    for (const key of pending.keys()) if (key.startsWith('j')) pending.delete(key);
    enqueue('jpose', poseCommand(clamp(Number($('#speed').value) || Number($('#speed').defaultValue), 1, 1000), draft));
  } else {
    for (const [i] of selection) if (live && powered[i]) enqueue(`j${channels[i]}`, `J ${channels[i]} ${draft[i]}`);
  }
}
function renderLinked(focusIndex = null, focusDirection = false) {
  $('#linked-joints').replaceChildren(...[0, 4, 1, 5, 2, 6, 3, 7].map(i => {
    const name = jointLabels[i], active = linked.has(i);
    const row = document.createElement('div'); row.className = `link-joint${active ? ' selected' : ''}`;
    const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'link-choose';
    choose.dataset.joint = i; choose.textContent = joints[i % 4];
    choose.setAttribute('aria-label', `Link ${name}`); choose.setAttribute('aria-pressed', active);
    choose.addEventListener('click', () => {
      if (active) linked.delete(i); else linked.set(i, 1);
      $('#linked-preset').value = ''; renderLinked(i); renderEditor();
    });
    const sign = document.createElement('button'); sign.type = 'button'; sign.className = 'link-direction';
    sign.dataset.directionJoint = i; sign.textContent = linked.get(i) === -1 ? '−' : '+';
    sign.disabled = !active; sign.title = `${name}: ${linked.get(i) === -1 ? 'opposite' : 'same'} direction. Click to reverse.`;
    sign.setAttribute('aria-label', sign.title);
    sign.addEventListener('click', () => { linked.set(i, -linked.get(i)); $('#linked-preset').value = ''; renderLinked(i, true); });
    row.append(choose, sign); return row;
  }));
  if (focusIndex !== null) $(`[data-${focusDirection ? 'direction-joint' : 'joint'}="${focusIndex}"]`).focus();
}
$('#linked-preset').addEventListener('change', event => {
  const preset = linkedPresets[event.target.value]; if (!preset) return;
  linked.clear(); preset.forEach(([i, sign]) => linked.set(i, sign));
  $('#linked-mode').checked = true; renderLinked(); renderEditor();
});
$('#linked-mode').addEventListener('change', renderEditor);
renderLinked();
function nudge(delta) {
  if (gait.locked()) return;
  if ($('#linked-mode').checked) { applyLinked([...linked], delta); return; }
  const indices = selectedIndices();
  if (indices.length === 2) {
    const mirror = $('#mirror').checked;
    const [left, right] = indices, sign = mirror ? -1 : 1;
    applyLinked([[left, 1], [right, sign]], delta);
  } else updateDraft(indices[0], draft[indices[0]] + delta);
}
function renderEditor() {
  if (pendingPoseSave && pendingPoseSave.deg.some((value, index) => value !== draft[index])) {
    resetPoseSave();
  }
  document.querySelectorAll('#leg-picker button').forEach(b => { const active = b.dataset.leg === leg; b.classList.toggle('selected', active); b.setAttribute('aria-pressed', active); });
  $('#joint-list').replaceChildren(...joints.map((name, i) => {
    const button = document.createElement('button'); button.className = `joint-select${selected === i ? ' selected' : ''}`;
    button.setAttribute('aria-pressed', selected === i); const value = leg === 'both' ? `${angle(draft[i])} / ${angle(draft[i + 4])}` : angle(draft[i + (leg === 'right' ? 4 : 0)]);
    const label = document.createElement('span'); label.textContent = name; const current = document.createElement('b'); current.textContent = value;
    button.append(label, current); button.addEventListener('click', () => { selected = i; renderEditor(); }); return button;
  }));
  $('#selected-joint').textContent = `${leg === 'both' ? 'BOTH' : leg.toUpperCase()} ${joints[selected].toUpperCase()}`;
  $('#selected-value').textContent = leg === 'both' ? `${angle(draft[selected])} / ${angle(draft[selected + 4])}` : angle(draft[selected + (leg === 'right' ? 4 : 0)]);
  $('#joint-inputs').querySelectorAll('.joint-value').forEach(el => { const i = Number(el.dataset.index); if (document.activeElement !== el) el.value = draft[i]; el.min = limits[i][0]; el.max = limits[i][1]; });
  const linking = $('#linked-mode').checked;
  $('#editor-panel').classList.toggle('linking', linking);
  $('#link-body').hidden = !linking;
  if (linking) {
    $('#selected-joint').textContent = 'MOVE TOGETHER';
    $('#selected-value').textContent = `${linked.size} joints`;
  }
  renderPower();
  poseExchange.requestUpdate();
}
$('#leg-picker').addEventListener('click', event => { const button = event.target.closest('[data-leg]'); if (button) { leg = button.dataset.leg; renderEditor(); } });
document.querySelector('.nudger').addEventListener('click', event => { const button = event.target.closest('[data-step]'); if (button) nudge(Number(button.dataset.step)); });
document.querySelector('.quick-adjust').addEventListener('click', event => {
  const button = event.target.closest('[data-group]'); if (!button) return;
  const changes = button.dataset.group === 'crouch' ? [[1, 1], [2, -1], [5, -1], [6, 1]] : [[0, 1], [3, -1], [4, 1], [7, -1]];
  const direction = Number(button.dataset.direction);
  applyLinked(changes, direction);
});
document.addEventListener('keydown', event => { if (event.target.closest?.('input, textarea, select, .controls-right')) return; if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); nudge((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 5 : 1)); } });
$('#joint-inputs').replaceChildren(...joints.map((name, j) => {
  const row = document.createElement('div'); row.className = 'joint-row'; const title = document.createElement('span'); title.textContent = name; row.append(title);
  [j, j + 4].forEach(i => { const input = document.createElement('input'); input.type = 'number'; input.step = '.5'; input.className = 'joint-value'; input.dataset.index = i; input.setAttribute('aria-label', jointLabels[i] + ' degrees'); input.addEventListener('change', () => { if (input.value === '' || !Number.isFinite(input.valueAsNumber)) { input.value = draft[i]; return; } updateDraft(i, input.valueAsNumber); input.value = draft[i]; }); row.append(input); }); return row;
}));
let savingOffsets = false;
function renderOffsets(force = false) {
  // Gait playback makes the entire panel inert, including during its final state read.
  const editable = Boolean(writer && batchPose && !robotPlayback);
  const help = $('#offsets-help');
  if (!writer) help.textContent = 'Connect the robot to view or adjust saved servo zero offsets.';
  else if (!batchPose) help.textContent = 'Showing robot offsets (read-only). Update ESP32 firmware to edit them here.';
  else help.textContent = 'Changes move enabled servos immediately and save to ESP32 flash across reboots.';
  document.querySelectorAll('.offset-value').forEach(el => {
    const i = Number(el.dataset.index);
    if (force || !editable || document.activeElement !== el) el.value = writer ? robotOffsets[i] : '';
    el.disabled = !editable;
    el.readOnly = savingOffsets;
  });
  $('#reset-offsets').disabled = !editable || savingOffsets;
}
$('#offset-inputs').replaceChildren(...joints.map((name, j) => {
  const row = document.createElement('div'); row.className = 'joint-row'; const title = document.createElement('span'); title.textContent = name; row.append(title);
  [j, j + 4].forEach(i => {
    const input = document.createElement('input');
    input.type = 'number'; input.min = '-60'; input.max = '60'; input.step = '0.5'; input.className = 'offset-value'; input.dataset.index = i; input.disabled = true;
    input.setAttribute('aria-label', jointLabels[i] + ' zero offset degrees');
    input.addEventListener('change', () => {
      if (input.value === '' || !Number.isFinite(input.valueAsNumber)) { input.value = robotOffsets[i]; return; }
      saveOffsets(input, i, round(clamp(input.valueAsNumber, -60, 60)));
    });
    row.append(input);
  });
  return row;
}));
$('#reset-offsets').addEventListener('click', () => saveOffsets());
async function saveOffsets(input, i, next) {
  if (!writer || !batchPose || robotPlayback || gait.locked() || savingOffsets) return;
  const connection = writer, reader = stateReader;
  const command = input ? `Z ${channels[i]} ${next}` : 'Z';
  savingOffsets = true;
  renderOffsets();
  if (input) input.value = next;
  notice('Updating zero offsets…');
  try {
    const state = await withRobotIo(async () => {
      if (writer !== connection) return;
      await connection.writeValueWithResponse(encoder.encode(command));
      if (stateReader === reader) return reader.readValue();
    });
    if (!state || stateReader !== reader) return;
    // A successful BLE write alone doesn't mean the firmware accepted the command.
    const [, , offsets] = parseState(new TextDecoder().decode(state));
    recordOffsets(offsets);
    if (!input) notice('Reset zero offsets to firmware defaults');
    else if (robotOffsets[i] === next) notice(`Robot confirmed ${jointLabels[i]} zero offset (${angle(next)})`);
    else notice(`Robot reported ${angle(robotOffsets[i])} for ${jointLabels[i]} instead of ${angle(next)}`);
  } catch (error) {
    if (writer === connection) notice(`Could not confirm zero offsets: ${error.message}`);
  } finally {
    if (writer === connection) {
      savingOffsets = false;
      renderOffsets(true);
    }
  }
}
$('#reset-pose').addEventListener('click', () => { channels.forEach((_, i) => updateDraft(i, 0)); notice('Draft set to straight'); });

function enqueue(key, line) { if (!writer) return; pending.delete(key); pending.set(key, line); flush(); }
function withRobotIo(operation) {
  const result = robotIo.then(operation);
  robotIo = result.catch(() => {});
  return result;
}
function flush() {
  flushing ??= flushPending();
  return flushing;
}
async function flushPending() {
  while (pending.size && writer) {
    const connection = writer, [key, line] = pending.entries().next().value; pending.delete(key);
    try {
      await withRobotIo(() => {
        if (writer === connection) return connection.writeValueWithResponse(encoder.encode(line));
      });
    }
    catch (error) { if (writer === connection) disconnect(error); }
  }
  flushing = null;
}
function parseState(text) {
  if (!text.startsWith('T ')) throw new Error('Unexpected state from robot');
  const fields = text.slice(2).split(';').map(part => part.split(',').map(Number));
  if (fields.length !== 3 || fields.some(part => part.length !== 16 || part.some(v => !Number.isFinite(v)))) throw new Error('Invalid state from robot');
  return fields;
}
function recordState([targets, on, offsets]) {
  robotTargets = channels.map(ch => targets[ch]); powered = channels.map(ch => Boolean(on[ch]));
  recordOffsets(offsets);
}
function recordOffsets(offsets) {
  robotOffsets = channels.map(ch => offsets[ch]);
  limits = channels.map((ch, i) => {
    const [min, max] = jointLimits[i];
    return [Math.max(min, -90 - offsets[ch]), Math.min(max, 90 - offsets[ch])];
  });
  renderEditor();
  renderOffsets();
}
function setLive(value) {
  live = Boolean(value && writer); $('#live-control').checked = live;
  if (!live) for (const key of pending.keys()) if (key.startsWith('j')) pending.delete(key);
  $('#control-badge').textContent = live ? 'LIVE CONTROL' : 'SIM ONLY'; $('#control-badge').classList.toggle('live', live);
  $('#live-help').textContent = live ? 'On · new edits move the robot' : 'Off · simulation only';
}
function setConnected(connected) {
  $('#connection-status').classList.toggle('online', connected); $('#connection-status').innerHTML = `<i></i> ${connected ? 'Robot connected' : 'Robot disconnected'}`;
  $('#connect').textContent = connected ? 'Disconnect' : 'Connect robot';
  ['all-off', 'apply', 'read-pose', 'live-control'].forEach(id => $(`#${id}`).disabled = !connected);
  renderPlaybackControls();
  renderPower();
  renderOffsets();
}
function disconnected() { disconnect(); }
function disconnect(error) {
  savingOffsets = false;
  const previous = device; device = writer = stateReader = null; batchPose = false; pending.clear(); setLive(false); powered.fill(false); robotTargets = null; robotOffsets.fill(0); limits = jointLimits;
  gait.connect(null, false);
  finishRobotAnimation();
  if (previous) { previous.removeEventListener('gattserverdisconnected', disconnected); if (previous.gatt.connected) previous.gatt.disconnect(); }
  setConnected(false); if (error) notice(`Robot disconnected: ${error.message}`);
}
$('#connect').addEventListener('click', async () => {
  if (device) { disconnect(); return; }
  if (!navigator.bluetooth) { notice('Web Bluetooth unavailable. Use Chrome on localhost.'); return; }
  $('#connect').disabled = true; let selectedDevice;
  try {
    selectedDevice = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    device = selectedDevice; device.addEventListener('gattserverdisconnected', disconnected);
    const server = await device.gatt.connect(), service = await server.getPrimaryService(SERVICE);
    const command = await service.getCharacteristic(COMMAND), state = await service.getCharacteristic(STATE);
    const gaitChannel = await service.getCharacteristic(GAIT).catch(error => {
      if (error.name !== 'NotFoundError') throw error;
      return null;
    });
    const version = gaitChannel && gaitVersion(await gaitChannel.readValue());
    const value = await state.readValue();
    if (device !== selectedDevice) return;
    recordState(parseState(new TextDecoder().decode(value))); writer = command; stateReader = state; batchPose = version >= 4; setConnected(true); setLive(false);
    gait.connect(gaitChannel, true, version);
    notice('Connected. Draft is unchanged; live control is off.');
  } catch (error) { if (error.name !== 'NotFoundError') { disconnect(error); } }
  finally { $('#connect').disabled = false; }
});
$('#live-control').addEventListener('change', e => { setLive(e.target.checked); if (live) notice('Live control is on. New edits move the robot.'); });
$('#apply').addEventListener('click', () => {
  if (!writer) return;
  if (draft.some((v, i) => v < limits[i][0] || v > limits[i][1])) { notice('A draft angle is outside the connected robot limits. Adjust it first.'); return; }
  const speed = clamp(Number($('#speed').value) || Number($('#speed').defaultValue), 1, 1000);
  pending.clear();
  if (batchPose) {
    powered.fill(true);
    enqueue('pose', poseCommand(speed, draft));
  } else {
    enqueue('speed', `V ${speed}`);
    channels.forEach((ch, i) => { powered[i] = true; enqueue(`j${ch}`, `J ${ch} ${draft[i]}`); });
  }
  renderPower(); notice('Sending pose to robot');
});
$('#read-pose').addEventListener('click', async () => {
  if (!stateReader) return;
  const reader = stateReader;
  try {
    const state = await withRobotIo(() => reader.readValue());
    if (reader !== stateReader || robotPlayback || gait.locked()) return;
    recordState(parseState(new TextDecoder().decode(state))); stopAnimation(); draft = robotTargets.slice(); sim.setPose(draft); renderEditor(); saveRecording(); notice('Loaded robot target angles into draft');
  }
  catch (error) { notice(`Could not read robot: ${error.message}`); }
});
$('#all-off').addEventListener('click', () => { if (!writer) return; gait.release(); finishRobotAnimation(); setLive(false); pending.clear(); enqueue('off', 'O'); powered.fill(false); renderPower(); notice('Servos off requested'); });
$('#speed').addEventListener('change', event => { const input = event.target; const speed = clamp(Number(input.value) || Number(input.defaultValue), 1, 1000); input.value = speed; sim.setSpeed(speed); if (writer) enqueue('speed', `V ${speed}`); });
function renderPower() {
  $('#power-list').replaceChildren(...channels.map((ch, i) => {
    const button = document.createElement('button'); button.disabled = !writer || Boolean(robotPlayback); button.classList.toggle('on', powered[i]);
    button.textContent = `${jointLabels[i]} · ${powered[i] ? 'ON — release' : 'OFF — enable'}`;
    button.addEventListener('click', () => {
      if (!writer) return;
      if (powered[i]) { pending.delete(`j${ch}`); pending.delete('jpose'); pending.delete('pose'); enqueue(`p${ch}`, `O ${ch}`); powered[i] = false; }
      else { if (draft[i] < limits[i][0] || draft[i] > limits[i][1]) { notice('Draft angle exceeds this joint’s limits'); return; } enqueue(`p${ch}`, `J ${ch} ${draft[i]}`); powered[i] = true; }
      renderPower();
    }); return button;
  }));
}

let poses = [];
let pendingPoseSave = null;
const animation = [];
let savedAnimations = [];
let animationTimer = null;
let selectedStep = null;
const recordingKey = 'bhaiped-recording-v1';
const recordingHistory = [];
let recordingWritable = true;

function recordingState() {
  return { version: 1, name: $('#animation-name').value, steps: animation.map(copyStep),
    editorPose: draft.slice(), selected: selectedStep };
}
function saveRecording() {
  if (!recordingWritable) return;
  const status = $('#recording-status');
  try {
    libraryStorage.setItem(recordingKey, JSON.stringify(recordingState()));
    status.textContent = ''; status.hidden = true;
  } catch {
    status.textContent = 'Auto-save failed — export your animation before closing'; status.hidden = false;
  }
}
function checkpointRecording() {
  recordingHistory.push(recordingState());
  if (recordingHistory.length > 40) recordingHistory.shift();
}
function recordingChanged() { saveRecording(); renderAnimation(); }
function captureCurrent(replace = false) {
  if (robotPlayback || animationTimer !== null) return;
  if (draft.some((v, i) => !Number.isFinite(v) || v < limits[i][0] || v > limits[i][1])) { notice('Adjust angles within joint limits before capturing'); return; }
  if (replace && selectedStep === null) return;
  checkpointRecording();
  if (replace) {
    const previous = animation[selectedStep];
    animation[selectedStep] = captureStep(draft, resolveStep(previous, findPose).name, previous.hold, previous.speed);
  } else {
    animation.push(captureStep(draft, `Step ${animation.length + 1}`));
    selectedStep = animation.length - 1;
  }
  recordingChanged();
  notice(`${replace ? 'Updated' : 'Captured'} step ${selectedStep + 1}. No robot command sent.`);
}
$('#capture-step').addEventListener('click', () => captureCurrent());
$('#update-step').addEventListener('click', () => captureCurrent(true));
$('#new-recording').addEventListener('click', () => {
  if (robotPlayback || animationTimer !== null) return;
  if ((animation.length || $('#animation-name').value) && !confirm('Start a new recording? Save or export this animation first. You can Undo until the page is refreshed.')) return;
  checkpointRecording(); animation.length = 0; selectedStep = null; $('#animation-name').value = '';
  recordingChanged();
});
$('#undo-recording').addEventListener('click', () => {
  if (robotPlayback || animationTimer !== null || !recordingHistory.length) return;
  const previous = recordingHistory.pop();
  setLive(false);
  animation.splice(0, animation.length, ...previous.steps.map(copyStep));
  selectedStep = previous.selected; $('#animation-name').value = previous.name;
  draft = previous.editorPose.slice(); sim.setPose(draft); renderEditor(); recordingChanged();
  notice('Recording edit undone. Live control off; robot unchanged.');
});

function validPose(pose) {
  return typeof pose?.name === 'string' && Array.isArray(pose.deg) &&
    pose.deg.length === 8 && pose.deg.every(Number.isFinite);
}

function makePose(pose) {
  return { ...pose, id: crypto.randomUUID() };
}

function findPose(id) {
  return poses.find(pose => pose.id === id);
}

function matchPose({ name, deg }, library = poses) {
  const named = library.filter(pose => pose.name === name);
  return named.findLast(pose => deg.every((value, index) => value === pose.deg[index])) ?? named.at(-1);
}

function resolveSteps(steps) {
  return steps.map(step => resolveStep(step, findPose));
}

function poseInUse(id) {
  const usesPose = step => step.poseId === id;
  return animation.some(usesPose) || savedAnimations.some(item => item.steps.some(usesPose));
}

let migrated = false;
try {
  const stored = JSON.parse(libraryStorage.getItem(poseKey));
  if (Array.isArray(stored)) {
    poses = stored.filter(validPose).map(pose => {
      if (typeof pose.id === 'string' && pose.id) return pose;
      migrated = true;
      return makePose(pose);
    });
  }
} catch { /* ignore a malformed old store */ }

try {
  const stored = JSON.parse(libraryStorage.getItem(animationKey));
  const originalPoses = poses.slice();
  if (Array.isArray(stored)) {
    savedAnimations = stored.filter(item => typeof item?.name === 'string' &&
      Array.isArray(item.steps) && item.steps.length && item.steps.every(step =>
        (findPose(step?.poseId) || validPose(step)) && Number.isFinite(step.hold ?? item.hold) &&
        (step.speed === undefined || Number.isInteger(step.speed) && step.speed >= 1 && step.speed <= 1000)
      )).map(item => ({
        name: item.name,
        steps: item.steps.map(step => {
          if (step.kind === 'capture' && validPose(step)) return captureStep(step.deg, step.name, step.hold ?? item.hold, step.speed);
          if (findPose(step.poseId)) return copyStep({ ...step, hold: step.hold ?? item.hold });
          migrated = true;
          let pose = matchPose(step, originalPoses) ?? poses.find(saved =>
            saved.name === step.name && saved.deg.every((value, index) => value === step.deg[index])
          );
          if (!pose) {
            pose = makePose({ name: step.name, deg: step.deg });
            poses.push(pose);
          }
          return copyStep({ poseId: pose.id, hold: step.hold ?? item.hold, speed: step.speed });
        })
      }));
  }
} catch { /* ignore a malformed store */ }

if (migrated && persist()) persistAnimations();

try {
  const stored = libraryStorage.getItem(recordingKey);
  if (stored) {
    const restored = restoreRecording(JSON.parse(stored), findPose);
    animation.push(...restored.steps); selectedStep = restored.selected;
    $('#animation-name').value = restored.name; draft = restored.editorPose;
    sim.setPose(draft);
    $('#recording-status').hidden = true;
  }
} catch {
  // Preserve an unreadable draft rather than silently overwriting it.
  recordingWritable = false;
  $('#recording-status').textContent = 'Could not restore draft. Auto-save paused; export new work.';
  $('#recording-status').hidden = false;
}

function persistAnimations(next = savedAnimations) {
  try {
    libraryStorage.setItem(animationKey, JSON.stringify(next));
    return true;
  } catch {
    notice('Server saving paused — export animations before reloading');
    return false;
  }
}

function renderSavedAnimations() {
  animationExchange.requestUpdate();
  $('#saved-animations').replaceChildren(...savedAnimations.map((item, index) => {
    const row = document.createElement('div');
    row.className = 'saved-pose';
    const load = document.createElement('button');
    load.className = 'load';
    load.textContent = item.name;
    const details = document.createElement('small');
    details.textContent = `${item.steps.length} poses`;
    load.append(details);
    load.addEventListener('click', () => {
      if (robotPlayback) return;
      if (animation.length && !confirm('Load this animation instead of the current recording? Save first if needed. Undo can recover the recording until refresh.')) return;
      stopAnimation(); checkpointRecording();
      animation.splice(0, animation.length, ...item.steps.map(copyStep)); selectedStep = null;
      $('#animation-name').value = item.name;
      recordingChanged();
    });
    const remove = document.createElement('button');
    remove.className = 'mini';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete animation ${item.name}`);
    remove.addEventListener('click', () => {
      if (!confirm(`Delete saved animation “${item.name}”? The current recording stays unchanged.`)) return;
      const next = savedAnimations.filter((_, i) => i !== index);
      if (!persistAnimations(next)) return;
      savedAnimations = next; renderSavedAnimations();
    });
    row.append(load, remove);
    return row;
  }));
}

$('#save-animation').addEventListener('click', () => {
  if (!animation.length || !validHolds()) return;
  const input = $('#animation-name');
  const name = input.value.trim() || `Animation ${savedAnimations.length + 1}`;
  const next = [...savedAnimations, { name, steps: animation.map(copyStep) }];
  if (!persistAnimations(next)) return;
  savedAnimations = next;
  notice(`Saved ${name}. Recording kept so you can continue.`);
  saveRecording(); renderSavedAnimations();
});
$('#animation-name').addEventListener('input', () => { saveRecording(); $('#new-recording').hidden = !animation.length && !$('#animation-name').value; animationExchange.requestUpdate(); });

function validHolds() {
  return Array.from(document.querySelectorAll('#animation-list input')).every(input => input.reportValidity());
}

function renderPlaybackControls() {
  gait.render();
  const running = Boolean(robotPlayback);
  const play = $('#play-robot-animation');
  play.disabled = !writer || !animation.length || animationTimer !== null;
  play.textContent = running ? 'Stop robot playback' : 'Play on robot';
  for (const id of ['apply', 'read-pose', 'live-control']) $(`#${id}`).disabled = !writer || running;
  $('#speed').disabled = running || animationTimer !== null;
}

function renderAnimation() {
  animationExchange.requestUpdate();
  $('#empty-animation').hidden = animation.length > 0;
  const playing = animationTimer !== null || Boolean(robotPlayback);
  const play = $('#play-animation');
  play.disabled = !sim.model || !animation.length || Boolean(robotPlayback);
  play.textContent = animationTimer !== null ? 'Stop preview' : 'Play in simulation';
  renderPlaybackControls();
  $('#save-animation').disabled = playing || !animation.length;
  $('#capture-step').disabled = playing;
  $('#update-step').disabled = playing || selectedStep === null;
  $('#update-step').textContent = selectedStep === null ? 'Update step' : `Update #${selectedStep + 1}`;
  $('#capture-context').textContent = selectedStep === null ? 'Capture appends a new step' : `Step ${selectedStep + 1} selected · Capture appends, Update replaces`;
  $('#new-recording').disabled = playing;
  $('#new-recording').hidden = !animation.length && !$('#animation-name').value;
  $('#undo-recording').disabled = playing || !recordingHistory.length;
  $('#undo-recording').hidden = !recordingHistory.length;
  $('#loop-animation').disabled = playing;
  document.querySelectorAll('#pose-list .add-to-animation').forEach(button => { button.disabled = playing; });
  $('#animation-list').replaceChildren(...animation.map((step, index) => {
    const pose = resolveStep(step, findPose);
    const row = document.createElement('li'); row.className = `recording-step${selectedStep === index ? ' selected' : ''}`;
    const header = document.createElement('div'); header.className = 'recording-step-head';
    const name = document.createElement('span');
    name.textContent = pose.name;
    const kind = document.createElement('small'); kind.textContent = step.kind === 'capture' ? 'Captured' : 'Library link';
    header.append(name, kind);
    const actions = document.createElement('div'); actions.className = 'recording-step-actions';
    const edit = document.createElement('button'); edit.className = 'text-button'; edit.textContent = 'Edit'; edit.disabled = playing;
    edit.setAttribute('aria-label', `Edit step ${index + 1}`);
    edit.addEventListener('click', () => {
      // Loading a step is never a robot move, even if live control was on.
      setLive(false); selectedStep = index; draft = pose.deg.slice();
      sim.setPose(draft); renderEditor(); recordingChanged();
      notice(`Editing step ${index + 1}. Live control off; Apply current pose to move the robot.`);
    });
    actions.append(edit);
    for (const [direction, text] of [[-1, '↑'], [1, '↓']]) {
      const move = document.createElement('button'); move.className = 'text-button'; move.textContent = text;
      move.disabled = playing || index + direction < 0 || index + direction >= animation.length;
      move.setAttribute('aria-label', `Move step ${index + 1} ${direction < 0 ? 'up' : 'down'}`);
      move.addEventListener('click', () => {
        checkpointRecording(); const other = index + direction;
        [animation[index], animation[other]] = [animation[other], animation[index]];
        if (selectedStep === index) selectedStep = other; else if (selectedStep === other) selectedStep = index;
        recordingChanged();
      }); actions.append(move);
    }
    const label = document.createElement('label');
    label.className = 'speed-row';
    label.textContent = 'Hold (s)';
    const hold = document.createElement('input');
    hold.type = 'number';
    hold.min = '-3600';
    hold.max = '3600';
    hold.step = '0.1';
    hold.required = true;
    hold.disabled = playing;
    hold.value = Number.isFinite(step.hold) ? step.hold : '';
    hold.setAttribute('aria-label', `Hold seconds for step ${index + 1}, ${pose.name}`);
    hold.addEventListener('focus', checkpointRecording);
    hold.addEventListener('input', () => {
      step.hold = hold.valueAsNumber;
      saveRecording(); $('#undo-recording').disabled = false; $('#undo-recording').hidden = false;
      animationExchange.requestUpdate();
    });
    label.append(hold);
    const speedLabel = document.createElement('label'); speedLabel.className = 'speed-row'; speedLabel.textContent = 'Speed (°/s)';
    const speed = document.createElement('input'); speed.type = 'number'; speed.min = '1'; speed.max = '1000'; speed.step = '1';
    speed.placeholder = 'Default'; speed.title = 'Speed moving into this step. Blank uses the main speed.';
    speed.disabled = playing; speed.required = step.speed === null;
    speed.value = Number.isFinite(step.speed) ? step.speed : '';
    speed.setAttribute('aria-label', `Speed in degrees per second for step ${index + 1}`);
    speed.addEventListener('focus', checkpointRecording);
    speed.addEventListener('input', () => {
      step.speed = speed.value === '' && !speed.validity.badInput ? undefined : Number.isFinite(speed.valueAsNumber) ? speed.valueAsNumber : null;
      speed.required = step.speed === null;
      saveRecording(); $('#undo-recording').disabled = false; $('#undo-recording').hidden = false;
      animationExchange.requestUpdate();
    });
    speedLabel.append(speed);
    const settings = document.createElement('div'); settings.className = 'step-settings'; settings.append(label, speedLabel);
    const remove = document.createElement('button');
    remove.className = 'text-button';
    remove.textContent = 'Remove';
    remove.disabled = playing;
    remove.setAttribute('aria-label', `Remove step ${index + 1}, ${pose.name}`);
    remove.addEventListener('click', () => {
      checkpointRecording(); animation.splice(index, 1);
      if (selectedStep === index) selectedStep = null; else if (selectedStep > index) selectedStep -= 1;
      recordingChanged();
    });
    actions.append(remove);
    row.append(header, settings, actions);
    return row;
  }));
}

function finishRobotAnimation(message) {
  if (!robotPlayback) return;
  const playback = robotPlayback;
  robotPlayback = null;
  playback.wake?.();
  if (writer && playback.defaultSpeed !== undefined) enqueue('speed', `V ${playback.defaultSpeed}`);
  $('#animation-status').hidden = true;
  renderAnimation();
  renderPower();
  renderOffsets();
  if (message) notice(message);
}

$('#play-robot-animation').addEventListener('click', async () => {
  if (robotPlayback) {
    finishRobotAnimation('Robot playback stopped. The last commanded move may finish.');
    return;
  }
  if (!writer || animationTimer !== null || !animation.length || !validHolds()) return;
  const steps = resolveSteps(animation);
  const repeat = $('#loop-animation').checked;
  const connection = writer, reader = stateReader;
  const playback = {};
  const active = () => robotPlayback === playback;
  const write = line => withRobotIo(() => {
    if (active()) return connection.writeValueWithResponse(encoder.encode(line));
  });
  const status = $('#animation-status');
  robotPlayback = playback;
  setLive(false);
  renderAnimation();
  renderPower();
  renderOffsets();
  status.textContent = 'Reading robot targets';
  status.hidden = false;

  try {
    await flushing;
    const value = await withRobotIo(() => active() && reader.readValue());
    if (!active()) return;
    recordState(parseState(new TextDecoder().decode(value)));
    const invalid = steps.find(pose => pose.deg.some((angle, i) => angle < limits[i][0] || angle > limits[i][1]));
    if (invalid) {
      finishRobotAnimation(`Pose ${invalid.name} has an angle outside the connected robot limits.`);
      return;
    }

    const speedInput = $('#speed');
    const defaultSpeed = clamp(Number(speedInput.value) || Number(speedInput.defaultValue), 1, 1000);
    playback.defaultSpeed = defaultSpeed;
    let degreesPerMs = defaultSpeed / 1000;
    const moves = robotTargets.map(target => ({ from: target, target, start: performance.now() }));
    let index = 0;
    while (active() && index < steps.length) {
      const pose = steps[index];
      const stepSpeed = pose.speed ?? defaultSpeed;
      status.textContent = `Sending ${pose.name} to robot (${index + 1}/${steps.length})`;
      if (batchPose) {
        await write(poseCommand(stepSpeed, pose.deg));
        if (!active()) return;
        const sentAt = performance.now();
        for (let i = 0; i < channels.length; i++) {
          const move = moves[i];
          const travelled = Math.max(0, sentAt - move.start) * degreesPerMs;
          const from = move.from + clamp(move.target - move.from, -travelled, travelled);
          moves[i] = { from: powered[i] ? from : pose.deg[i], target: pose.deg[i], start: sentAt };
          powered[i] = true;
        }
        degreesPerMs = stepSpeed / 1000;
      } else {
        await write(`V ${stepSpeed}`);
        if (!active()) return;
        // Rebase unfinished moves at the previous speed before switching rates.
        // This also handles negative holds that interrupt the preceding step.
        const changedAt = performance.now();
        for (const move of moves) {
          const travelled = Math.max(0, changedAt - move.start) * degreesPerMs;
          move.from += clamp(move.target - move.from, -travelled, travelled);
          move.start = changedAt;
        }
        degreesPerMs = stepSpeed / 1000;
        for (const [i, channel] of channels.entries()) {
          const move = moves[i];
          const travelled = Math.max(0, performance.now() - move.start) * degreesPerMs;
          const from = move.from + clamp(move.target - move.from, -travelled, travelled);
          const target = pose.deg[i];
          await write(`J ${channel} ${target}`);
          if (!active()) return;
          moves[i] = { from: powered[i] ? from : target, target, start: performance.now() };
          powered[i] = true;
        }
      }
      const arrival = Math.max(...moves.map(move => move.start + Math.abs(move.target - move.from) / degreesPerMs));
      const hold = index === steps.length - 1 ? Math.max(0, pose.hold) : pose.hold;
      const delay = Math.max(0, arrival - performance.now() + hold * 1000);
      status.textContent = `Playing ${pose.name} on robot (${index + 1}/${steps.length})`;
      await new Promise(resolve => {
        const timer = setTimeout(resolve, delay);
        playback.wake = () => { clearTimeout(timer); resolve(); };
      });
      index += 1;
      if (repeat && index === steps.length) index = 0;
    }
    if (active()) finishRobotAnimation('Robot animation complete');
  } catch (error) {
    if (active()) finishRobotAnimation(`Robot playback ended: ${error.message}`);
  }
});

function stopAnimation() {
  if (animationTimer === null) return;
  clearTimeout(animationTimer);
  animationTimer = null;
  $('#animation-status').hidden = true;
  sim.setSpeed(Number($('#speed').value));
  sim.setPose(draft);
  renderAnimation();
}

$('#play-animation').addEventListener('click', () => {
  if (robotPlayback) return;
  if (animationTimer !== null) {
    stopAnimation();
    return;
  }
  if (!animation.length || !validHolds()) return;
  sim.resetFootTrace();
  if ($('#m5-track-toggle').checked && !$('#supported').checked) sim.resetTrack();
  const steps = resolveSteps(animation);
  const repeat = $('#loop-animation').checked;
  const status = $('#animation-status');
  status.hidden = false;
  let index = 0;
  function waitForPose() {
    const { name, hold } = steps[index - 1];
    if (hold < 0 && index < steps.length && sim.remainingMoveSeconds() <= -hold) {
      animationTimer = setTimeout(playStep, 0);
      return;
    }
    if (!sim.poseReached()) {
      animationTimer = setTimeout(waitForPose, 30);
      return;
    }
    status.textContent = `Holding ${name}`;
    animationTimer = setTimeout(playStep, Math.max(0, hold) * 1000);
  }
  function playStep() {
    if (repeat && index === steps.length) index = 0;
    const pose = steps[index];
    if (!pose) {
      stopAnimation();
      return;
    }
    sim.setSpeed(pose.speed ?? Number($('#speed').value));
    sim.setPose(pose.deg);
    index += 1;
    status.textContent = `Moving to ${pose.name} (${index}/${steps.length})`;
    waitForPose();
  }
  playStep();
  renderAnimation();
});

function persist(next = poses) {
  try {
    libraryStorage.setItem(poseKey, JSON.stringify(next));
    return true;
  } catch {
    notice('Server saving paused — export poses before reloading');
    return false;
  }
}
function poseCode(p) { return `{${p.deg.join(', ')}}, // ${p.name.replace(/[\r\n]/g, ' ')}`; }

const numberText = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function exchangeLines(text) {
  return text.split(/\r?\n/).map((raw, i) => [raw.trim(), i + 1])
    .filter(([line]) => line && !line.startsWith('//') && !/^```(?:\w+)?$/.test(line));
}

function parsePoseLine(line, lineNumber, defaultName) {
  const match = line.match(/^\{([^{}]+)\}\s*,?\s*(?:\/\/\s*(.*))?$/);
  const values = match?.[1].split(',').map(value => value.trim());
  if (values?.length !== 8 || !values.every(value => numberText.test(value))) {
    throw new Error(`Line ${lineNumber} needs eight comma-separated angles in braces.`);
  }
  const deg = values.map(Number);
  const invalid = deg.findIndex((value, joint) => value < jointLimits[joint][0] || value > jointLimits[joint][1]);
  if (invalid !== -1) {
    const [min, max] = jointLimits[invalid];
    throw new Error(`Line ${lineNumber}: ${jointLabels[invalid]} must be between ${min}° and ${max}°.`);
  }
  return { name: match[2]?.trim() || defaultName, deg };
}

function parsePoseText(text) {
  const lines = exchangeLines(text);
  if (!lines.length) throw new Error('Paste at least one pose.');
  return lines.map(([line, lineNumber], index) => parsePoseLine(line, lineNumber, `Pose ${poses.length + index + 1}`));
}

function animationCode({ name, steps }) {
  return [`Animation: ${name.replace(/[\r\n]/g, ' ')}`, ...steps.map(step => `${step.hold}s ${step.speed === undefined ? '' : `speed=${step.speed} `}${poseCode(step)}`)].join('\n');
}

function parseAnimationText(text) {
  const result = [];
  let current;
  for (const [line, lineNumber] of exchangeLines(text)) {
    const header = line.match(/^Animation:\s*(.*)$/i);
    if (header) {
      if (current && !current.steps.length) throw new Error(`Animation “${current.name}” needs at least one step.`);
      const name = header[1].trim();
      if (!name) throw new Error(`Line ${lineNumber} needs an animation name.`);
      current = { name, steps: [] };
      result.push(current);
      continue;
    }
    if (!current) throw new Error(`Line ${lineNumber} needs an “Animation: name” heading before any steps.`);
    const step = line.match(/^(\S+)s\s+(?:speed=(\S+)\s+)?(\{.*)$/i);
    if (!step || !numberText.test(step[1])) throw new Error(`Line ${lineNumber} needs a hold time before the pose, such as 1s.`);
    const hold = Number(step[1]);
    if (!Number.isFinite(hold) || Math.abs(hold) > 3600 || Math.abs(hold * 10 - Math.round(hold * 10)) > 1e-9) {
      throw new Error(`Line ${lineNumber}: hold time must be from −3600s to 3600s in 0.1s increments.`);
    }
    const speed = step[2] === undefined ? undefined : Number(step[2]);
    if (speed !== undefined && (!Number.isInteger(speed) || speed < 1 || speed > 1000)) throw new Error(`Line ${lineNumber}: speed must be an integer from 1 to 1000 °/s.`);
    current.steps.push({ ...parsePoseLine(step[3], lineNumber, `Step ${current.steps.length + 1}`), hold, ...(speed === undefined ? {} : { speed }) });
  }
  if (!current) throw new Error('Paste at least one animation.');
  if (!current.steps.length) throw new Error(`Animation “${current.name}” needs at least one step.`);
  return result;
}

function previewImport(imported, existing, serialize) {
  const seen = new Set(existing.map(serialize));
  const additions = [];
  for (const item of imported) {
    const key = serialize(item);
    if (seen.has(key)) continue;
    additions.push(item);
    seen.add(key);
  }
  return { additions, duplicates: imported.length - additions.length };
}

poseExchange.exportItems = source => {
  const selection = source === 'current' ? [{ name: 'Current pose', deg: draft }] : poses;
  return selection.map(poseCode).join('\n');
};
poseExchange.previewItems = text => previewImport(parsePoseText(text), poses, poseCode);
poseExchange.saveItems = additions => {
  const next = [...poses, ...additions.map(makePose)];
  if (!persist(next)) return false;
  poses = next;
  renderPoses();
  return true;
};

animationExchange.exportItems = source => {
  if (source === 'saved') return savedAnimations.map(item =>
    animationCode({ ...item, steps: resolveSteps(item.steps) })
  ).join('\n\n');
  const holds = [...document.querySelectorAll('#animation-list input')];
  if (!animation.length || holds.some(input => !input.validity.valid)) return '';
  return animationCode({ name: $('#animation-name').value.trim() || 'Current animation', steps: resolveSteps(animation) });
};
animationExchange.previewItems = text => {
  const imported = parseAnimationText(text).map(item => ({
    name: item.name,
    steps: item.steps.map(step => {
      const pose = poses.find(p => p.name === step.name && p.deg.every((v, i) => v === step.deg[i]));
      return pose ? { ...pose, poseId: pose.id, hold: step.hold, speed: step.speed } : captureStep(step.deg, step.name, step.hold, step.speed);
    })
  }));
  const signature = item => JSON.stringify([item.name, resolveSteps(item.steps).map(step => [step.name, step.deg, step.hold, step.speed ?? null])]);
  return previewImport(imported, savedAnimations, signature);
};
animationExchange.saveItems = additions => {
  const linked = additions.map(item => ({
    name: item.name,
    steps: item.steps.map(copyStep)
  }));
  const next = [...savedAnimations, ...linked];
  if (!persistAnimations(next)) return false;
  savedAnimations = next;
  renderSavedAnimations();
  return true;
};

function renderPoses() {
  $('#pose-count').textContent = poses.length;
  poseExchange.requestUpdate();
  animationExchange.requestUpdate();
  if (!poses.length) { $('#pose-list').innerHTML = '<div class="empty">No saved poses yet. Your first one starts here.</div>'; return; }
  $('#pose-list').replaceChildren(...poses.map((p, i) => {
    const row = document.createElement('div'); row.className = 'saved-pose';
    const load = document.createElement('button'); load.className = 'load'; load.textContent = p.name;
    const values = document.createElement('small'); values.textContent = p.deg.map(v => angle(v)).join('  '); load.append(values);
    load.addEventListener('click', () => { p.deg.forEach((v, j) => updateDraft(j, v)); notice(`Loaded ${p.name}`); });
    const del = document.createElement('button');
    del.className = 'mini';
    del.textContent = '×';
    del.setAttribute('aria-label', `Delete ${p.name}`);
    del.addEventListener('click', () => {
      if (poseInUse(p.id)) {
        notice(`“${p.name}” is used in an animation. Remove its animation steps before deleting it.`);
        return;
      }
      const next = poses.filter((_, index) => index !== i);
      if (!persist(next)) return;
      poses = next;
      renderPoses();
    });
    const add = document.createElement('button');
    add.className = 'mini add-to-animation';
    add.textContent = 'Add';
    add.disabled = animationTimer !== null || Boolean(robotPlayback);
    add.setAttribute('aria-label', `Add ${p.name} to animation`);
    add.addEventListener('click', () => { checkpointRecording(); animation.push({ poseId: p.id, hold: 1 }); selectedStep = animation.length - 1; recordingChanged(); notice(`Added ${p.name} to animation`); });
    row.append(load, add, del); return row;
  }));
}
function resetPoseSave() {
  pendingPoseSave = null;
  const button = $('#save-pose');
  button.textContent = 'Save pose';
  button.classList.replace('danger', 'secondary');
  $('#pose-save-status').hidden = true;
}

$('#pose-name').addEventListener('input', resetPoseSave);
$('#pose-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('#pose-name');
  const name = input.value.trim() || `Pose ${poses.length + 1}`;
  const existing = input.value.trim() ? poses.findLast(pose => pose.name === name) : undefined;
  const pose = { name, deg: draft.slice() };
  if (existing && (pendingPoseSave?.existing !== existing ||
      pendingPoseSave.deg.some((value, index) => value !== pose.deg[index]))) {
    pendingPoseSave = { existing, deg: pose.deg };
    const button = $('#save-pose');
    button.classList.replace('secondary', 'danger');
    button.textContent = 'Replace pose';
    const status = $('#pose-save-status');
    status.textContent = `“${name}” already exists. Click Replace pose to overwrite it.`;
    status.hidden = false;
    return;
  }
  const next = existing
    ? poses.map(saved => saved === existing ? { ...pose, id: existing.id } : saved)
    : [...poses, makePose(pose)];
  if (!persist(next)) return;
  poses = next;
  input.value = '';
  resetPoseSave();
  renderPoses();
  notice(`${existing ? 'Replaced' : 'Saved'} ${name}`);
});
$('#reset-sim').addEventListener('click', () => { if (!sim.model) return; stopAnimation(); sim.reset(); notice('Simulation reset; draft unchanged'); });
$('#reset-camera').addEventListener('click', () => sim.resetCamera());
document.querySelector('.cam-presets').addEventListener('click', event => {
  const button = event.target.closest('[data-cam]');
  if (!button) return;
  const view = button.dataset.cam;
  document.querySelectorAll('.cam-presets [data-cam]').forEach(b => {
    const active = b === button;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active);
  });
  sim.setCameraView(view);
});
$('#follow-camera').addEventListener('click', event => {
  const button = event.currentTarget;
  const next = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', next);
  button.classList.toggle('active', next);
  sim.setFollowRobot(next);
});
function syncM5StandState() {
  const onStand = $('#supported').checked;
  $('#m5-stand-note').hidden = !onStand;
  $('#m5-body').hidden = onStand;
}
$('#m5-track-toggle').addEventListener('change', event => {
  const on = event.target.checked;
  $('#m5-panel').hidden = !on;
  syncM5StandState();
  sim.setTrackVisible(on);
});
$('#m5-reset').addEventListener('click', () => {
  if (!sim.model || $('#supported').checked) return;
  sim.resetTrack();
  notice('Virtual M5 track re-anchored to current pose');
});
function applyM5Config() {
  const steps = clamp(Math.round(Number($('#m5-steps').value) || 6), 1, 12);
  const strideMm = clamp(Number($('#m5-stride').value) || 30, 10, 100);
  const firstFoot = $('#m5-first-foot').value === 'left' ? 'left' : 'right';
  $('#m5-steps').value = steps;
  $('#m5-stride').value = strideMm;
  sim.setTrackConfig({ steps, strideMm, firstFoot });
}
for (const id of ['#m5-first-foot', '#m5-stride', '#m5-steps']) {
  $(id).addEventListener('change', applyM5Config);
}
function signedMm(v) { return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`; }
let lastM5AlertKey = '';
let lastM5TableKey = '';
function renderM5Track(snap) {
  if (!snap || $('#m5-panel').hidden) return;
  const badge = $('#m5-status');
  badge.className = `badge ${snap.status}`;
  badge.textContent = snap.status.toUpperCase();

  const completedEl = $('#m5-completed');
  completedEl.textContent = `${snap.completed} / ${snap.totalSteps}`;
  completedEl.className = snap.fallen ? 'bad' : snap.completed >= snap.totalSteps ? 'good' : '';

  const errEl = $('#m5-mean-error');
  errEl.textContent = snap.meanErrorMm === null ? '—' : `${snap.meanErrorMm.toFixed(1)} mm`;
  errEl.className = snap.meanErrorMm === null ? '' : snap.meanErrorMm <= 5 ? 'good' : snap.meanErrorMm <= 12 ? 'warn' : 'bad';

  const liftEl = $('#m5-live-lift');
  if (snap.live) {
    const l = snap.live.left.liftMm, r = snap.live.right.liftMm;
    liftEl.textContent = `${l.toFixed(1)} / ${r.toFixed(1)} mm`;
    liftEl.className = Math.max(l, r) >= 10 ? 'good' : '';
    const yaw = snap.live.yawDriftDeg;
    const yawEl = $('#m5-yaw-drift');
    yawEl.textContent = `${yaw >= 0 ? '+' : ''}${yaw.toFixed(1)}°`;
    yawEl.className = Math.abs(yaw) > 15 ? 'warn' : '';
  }

  const alertKey = `${snap.fallen}:${snap.fallenAtStep}:${snap.fallReason ?? ''}:${snap.wrongFirstFoot ?? ''}:${snap.config.firstFoot}`;
  if (alertKey !== lastM5AlertKey) {
    lastM5AlertKey = alertKey;
    const alert = $('#m5-alert');
    if (snap.fallen) {
      alert.hidden = false;
      alert.className = 'm5-alert fallen';
      alert.replaceChildren(document.createTextNode(
        `Fell after step ${snap.fallenAtStep} (${snap.fallReason}). Post-fall contacts are excluded from the score.`
      ));
    } else if (snap.wrongFirstFoot) {
      const detected = snap.wrongFirstFoot;
      const expected = snap.config.firstFoot;
      alert.hidden = false;
      alert.className = 'm5-alert';
      const msg = document.createElement('span');
      msg.textContent = `${detected === 'left' ? 'Left' : 'Right'} foot stepped first, but track expects ${expected}.`;
      const flip = document.createElement('button');
      flip.type = 'button';
      flip.className = 'button secondary';
      flip.textContent = `Switch to ${detected === 'left' ? 'Left' : 'Right'}`;
      flip.addEventListener('click', () => {
        $('#m5-first-foot').value = detected;
        applyM5Config();
      });
      alert.replaceChildren(msg, flip);
    } else {
      alert.hidden = true;
      alert.replaceChildren();
    }
  }

  const tableKey = `${snap.config.steps}:${snap.config.strideMm}:${snap.config.firstFoot}:${snap.stepResults.map(r => r ? r.id : '-').join(',')}`;
  if (tableKey !== lastM5TableKey) {
    lastM5TableKey = tableKey;
    $('#m5-steps-body').replaceChildren(...snap.targets.map((target, index) => {
      const res = snap.stepResults[index];
      const tr = document.createElement('tr');
      const td = text => { const cell = document.createElement('td'); cell.textContent = text; return cell; };
      if (!res) {
        tr.className = 'pending';
        tr.append(td(target.label), td(`${target.forwardMm} mm`), td('—'), td('—'), td('—'));
        return tr;
      }
      tr.className = `hit${res.lowLift ? ' low-lift' : ''}${res.errorMm > 10 ? ' high-err' : ''}`;
      tr.append(
        td(target.label),
        td(`${target.forwardMm} mm`),
        td(`${signedMm(res.dxMm)} / ${signedMm(res.dyMm)}`),
        td(`${res.errorMm.toFixed(1)} mm`),
        td(`${res.peakLiftMm.toFixed(1)} mm${res.lowLift ? ' !' : ''}`),
      );
      return tr;
    }));
  }
}
$('#supported').addEventListener('change', event => { if (!sim.model) { event.target.checked = false; return; } try { sim.loadScene(event.target.checked); $('#mode-label').textContent = event.target.checked ? 'ON STAND' : 'ON FLOOR'; syncM5StandState(); } catch (error) { notice(`Could not switch model: ${error.message}`); } });
$('#torque-toggle').addEventListener('change', event => { sim.setTorqueVisible(event.target.checked); $('#torque-panel').hidden = !event.target.checked; });
let lastTorqueRender = 0;
function renderTorque(values) {
  if (performance.now() - lastTorqueRender < 200) return; lastTorqueRender = performance.now();
  $('#torque-grid').replaceChildren(...values.map((item, i) => { const el = document.createElement('div'); el.className = 'torque-item'; el.append(document.createTextNode(jointLabels[i])); const strong = document.createElement('strong'); strong.textContent = `${item.applied.toFixed(2)} / ${item.limit.toFixed(2)} N·m · ${(item.ratio * 100).toFixed(0)}%`; el.append(strong); return el; }));
}
const gait = gaitControls({
  sim, io: withRobotIo, disconnect,
  otherPlayback: () => robotPlayback !== null || animationTimer !== null,
  disableLive: () => setLive(false),
  loadDraft(values) {
    if (live) setLive(false);
    draft = values;
    sim.setPose(draft);
    if (sim.model) sim.reset();
    renderEditor();
    saveRecording();
    notice('Loaded into the editor. Live control is off.');
  },
  async readRobot() {
    await flushing;
    const reader = stateReader;
    const data = await withRobotIo(() => reader.readValue());
    if (reader !== stateReader) throw Error('Robot disconnected');
    recordState(parseState(new TextDecoder().decode(data)));
  }
});
renderEditor(); renderPoses(); renderAnimation(); renderSavedAnimations(); setConnected(false);
