import { Simulator } from './simulator.js';

const $ = selector => document.querySelector(selector);
const joints = ['Hip roll', 'Hip pitch', 'Knee', 'Ankle roll'];
const channels = [0, 1, 2, 3, 8, 9, 10, 11];
const jointLabels = ['L hip roll', 'L hip pitch', 'L knee', 'L ankle roll', 'R hip roll', 'R hip pitch', 'R knee', 'R ankle roll'];
const poseKey = 'bhaiped-poses';
const animationKey = 'bhaiped-animations';
const SERVICE = '4f994a00-0900-4e16-91e2-1dd106e5f87d', COMMAND = '4f994a01-0900-4e16-91e2-1dd106e5f87d', STATE = '4f994a02-0900-4e16-91e2-1dd106e5f87d';
let draft = Array(8).fill(0), leg = 'left', selected = 0;
const jointLimits = channels.map(ch => ch === 9 ? [-45, 90] : [-90, 90]);
let limits = jointLimits;
let powered = Array(8).fill(false), robotTargets = null;
let device = null, writer = null, stateReader = null, live = false;
let flushing = null, robotIo = Promise.resolve(), robotPlayback = null;
let pending = new Map();
const encoder = new TextEncoder();
let noticeTimer;
function notice(message) { $('#notice').textContent = message; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('#notice').textContent = '', 4500); }
const angle = value => `${value > 0 ? '+' : ''}${Number(value.toFixed(1))}°`;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round = value => Math.round(value * 10) / 10;

const sim = new Simulator($('#viewport'), renderTorque);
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
  if (send && live && powered[index]) enqueue(`j${channels[index]}`, `J ${channels[index]} ${draft[index]}`);
}
function nudge(delta) {
  const indices = selectedIndices();
  if (indices.length === 2) {
    const mirror = $('#mirror').checked;
    const [left, right] = indices, sign = mirror ? -1 : 1;
    const low = Math.max(limits[left][0], sign === -1 ? -limits[right][1] : limits[right][0]);
    const high = Math.min(limits[left][1], sign === -1 ? -limits[right][0] : limits[right][1]);
    const next = clamp(draft[left] + delta, low, high);
    updateDraft(left, next); updateDraft(right, next * sign);
  } else updateDraft(indices[0], draft[indices[0]] + delta);
}
function renderEditor() {
  document.querySelectorAll('#leg-picker button').forEach(b => { const active = b.dataset.leg === leg; b.classList.toggle('selected', active); b.setAttribute('aria-pressed', active); });
  $('#joint-list').replaceChildren(...joints.map((name, i) => {
    const button = document.createElement('button'); button.className = `joint-select${selected === i ? ' selected' : ''}`;
    button.setAttribute('aria-pressed', selected === i); const value = leg === 'both' ? `${angle(draft[i])} / ${angle(draft[i + 4])}` : angle(draft[i + (leg === 'right' ? 4 : 0)]);
    const label = document.createElement('span'); label.textContent = name; const current = document.createElement('b'); current.textContent = value;
    button.append(label, current); button.addEventListener('click', () => { selected = i; renderEditor(); }); return button;
  }));
  $('#selected-joint').textContent = `${leg === 'both' ? 'BOTH' : leg.toUpperCase()} ${joints[selected].toUpperCase()}`;
  $('#selected-value').textContent = leg === 'both' ? `${angle(draft[selected])} / ${angle(draft[selected + 4])}` : angle(draft[selected + (leg === 'right' ? 4 : 0)]);
  document.querySelectorAll('.joint-value').forEach(el => { const i = Number(el.dataset.index); if (document.activeElement !== el) el.value = draft[i]; el.min = limits[i][0]; el.max = limits[i][1]; });
  renderPower();
}
$('#leg-picker').addEventListener('click', event => { const button = event.target.closest('[data-leg]'); if (button) { leg = button.dataset.leg; renderEditor(); } });
document.querySelector('.nudger').addEventListener('click', event => { const button = event.target.closest('[data-step]'); if (button) nudge(Number(button.dataset.step)); });
document.querySelector('.quick-adjust').addEventListener('click', event => {
  const button = event.target.closest('[data-group]'); if (!button) return;
  // These are incremental kinematic starting points, not calibrated motion primitives.
  const changes = button.dataset.group === 'crouch' ? [[1, 1], [2, -1], [5, -1], [6, 1]] : [[0, 1], [3, -1], [4, 1], [7, -1]];
  const direction = Number(button.dataset.direction);
  if (changes.some(([i, sign]) => draft[i] + direction * sign < limits[i][0] || draft[i] + direction * sign > limits[i][1])) { notice('A joint is at its limit'); return; }
  changes.forEach(([i, sign]) => updateDraft(i, draft[i] + direction * sign));
});
document.addEventListener('keydown', event => { if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return; if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); nudge((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 5 : 1)); } });
$('#joint-inputs').replaceChildren(...joints.map((name, j) => {
  const row = document.createElement('div'); row.className = 'joint-row'; const title = document.createElement('span'); title.textContent = name; row.append(title);
  [j, j + 4].forEach(i => { const input = document.createElement('input'); input.type = 'number'; input.step = '.5'; input.className = 'joint-value'; input.dataset.index = i; input.setAttribute('aria-label', jointLabels[i] + ' degrees'); input.addEventListener('change', () => { if (input.value === '' || !Number.isFinite(input.valueAsNumber)) { input.value = draft[i]; return; } updateDraft(i, input.valueAsNumber); input.value = draft[i]; }); row.append(input); }); return row;
}));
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
  limits = channels.map((ch, i) => {
    const [min, max] = jointLimits[i];
    return [Math.max(min, -90 - offsets[ch]), Math.min(max, 90 - offsets[ch])];
  });
  renderEditor();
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
}
function disconnected() { disconnect(); }
function disconnect(error) {
  const previous = device; device = writer = stateReader = null; pending.clear(); setLive(false); powered.fill(false); robotTargets = null;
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
    const value = await state.readValue();
    if (device !== selectedDevice) return;
    recordState(parseState(new TextDecoder().decode(value))); writer = command; stateReader = state; setConnected(true); setLive(false);
    notice('Connected. Draft is unchanged; live control is off.');
  } catch (error) { if (error.name !== 'NotFoundError') { disconnect(error); } }
  finally { $('#connect').disabled = false; }
});
$('#live-control').addEventListener('change', e => { setLive(e.target.checked); if (live) notice('Live control is on. New edits move the robot.'); });
$('#apply').addEventListener('click', () => {
  if (!writer) return;
  if (draft.some((v, i) => v < limits[i][0] || v > limits[i][1])) { notice('A draft angle is outside the connected robot limits. Adjust it first.'); return; }
  pending.clear(); enqueue('speed', `V ${Number($('#speed').value)}`);
  channels.forEach((ch, i) => { powered[i] = true; enqueue(`j${ch}`, `J ${ch} ${draft[i]}`); }); renderPower(); notice('Sending pose to robot');
});
$('#read-pose').addEventListener('click', async () => {
  if (!stateReader) return;
  const reader = stateReader;
  try {
    const state = await withRobotIo(() => reader.readValue());
    if (reader !== stateReader || robotPlayback) return;
    recordState(parseState(new TextDecoder().decode(state))); stopAnimation(); draft = robotTargets.slice(); sim.setPose(draft); renderEditor(); notice('Loaded robot target angles into draft');
  }
  catch (error) { notice(`Could not read robot: ${error.message}`); }
});
$('#all-off').addEventListener('click', () => { if (!writer) return; finishRobotAnimation(); setLive(false); pending.clear(); enqueue('off', 'O'); powered.fill(false); renderPower(); notice('All servos off'); });
$('#speed').addEventListener('change', event => { const input = event.target; const speed = clamp(Number(input.value) || Number(input.defaultValue), 1, 1000); input.value = speed; sim.setSpeed(speed); if (writer) enqueue('speed', `V ${speed}`); });
function renderPower() {
  $('#power-list').replaceChildren(...channels.map((ch, i) => {
    const button = document.createElement('button'); button.disabled = !writer || Boolean(robotPlayback); button.classList.toggle('on', powered[i]);
    button.textContent = `${jointLabels[i]} · ${powered[i] ? 'ON — release' : 'OFF — enable'}`;
    button.addEventListener('click', () => {
      if (!writer) return;
      if (powered[i]) { pending.delete(`j${ch}`); enqueue(`p${ch}`, `O ${ch}`); powered[i] = false; }
      else { if (draft[i] < limits[i][0] || draft[i] > limits[i][1]) { notice('Draft angle exceeds this joint’s limits'); return; } enqueue(`p${ch}`, `J ${ch} ${draft[i]}`); powered[i] = true; }
      renderPower();
    }); return button;
  }));
}

let poses = [];
const animation = [];
let savedAnimations = [];
let animationTimer = null;

function validPose(pose) {
  return typeof pose?.name === 'string' && Array.isArray(pose.deg) &&
    pose.deg.length === 8 && pose.deg.every(Number.isFinite);
}

try {
  const stored = JSON.parse(localStorage.getItem(animationKey));
  if (Array.isArray(stored)) {
    savedAnimations = stored.filter(item => typeof item?.name === 'string' &&
      Array.isArray(item.steps) && item.steps.length && item.steps.every(step =>
        validPose(step) && Number.isFinite(step.hold ?? item.hold)
      )).map(item => ({
        name: item.name,
        steps: item.steps.map(step => ({ ...step, hold: step.hold ?? item.hold }))
      }));
  }
} catch { /* ignore a malformed store */ }

function persistAnimations() {
  try {
    localStorage.setItem(animationKey, JSON.stringify(savedAnimations));
    return true;
  } catch {
    notice('Could not save animations in browser storage');
    return false;
  }
}

function renderSavedAnimations() {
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
      stopAnimation();
      animation.splice(0, animation.length, ...item.steps.map(step => ({ ...step })));
      $('#animation-name').value = item.name;
      renderAnimation();
    });
    const remove = document.createElement('button');
    remove.className = 'mini';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete animation ${item.name}`);
    remove.addEventListener('click', () => {
      savedAnimations.splice(index, 1);
      persistAnimations();
      renderSavedAnimations();
    });
    row.append(load, remove);
    return row;
  }));
}

$('#save-animation').addEventListener('click', () => {
  if (!animation.length || !validHolds()) return;
  const input = $('#animation-name');
  const name = input.value.trim() || `Animation ${savedAnimations.length + 1}`;
  savedAnimations.push({ name, steps: animation.map(step => ({ ...step })) });
  input.value = '';
  if (persistAnimations()) notice(`Saved ${name}`);
  renderSavedAnimations();
});

function validHolds() {
  return Array.from(document.querySelectorAll('#animation-list input')).every(input => input.reportValidity());
}

function renderPlaybackControls() {
  const running = Boolean(robotPlayback);
  const play = $('#play-robot-animation');
  play.disabled = !writer || !animation.length || animationTimer !== null;
  play.textContent = running ? 'Stop robot playback' : 'Play on robot';
  for (const id of ['apply', 'read-pose', 'live-control']) $(`#${id}`).disabled = !writer || running;
  $('#speed').disabled = running;
}

function renderAnimation() {
  const playing = animationTimer !== null || Boolean(robotPlayback);
  const play = $('#play-animation');
  play.disabled = !sim.model || !animation.length || Boolean(robotPlayback);
  play.textContent = animationTimer !== null ? 'Stop preview' : 'Play in simulation';
  renderPlaybackControls();
  $('#save-animation').disabled = playing || !animation.length;
  document.querySelectorAll('#pose-list .add-to-animation').forEach(button => { button.disabled = playing; });
  $('#animation-list').replaceChildren(...animation.map((pose, index) => {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = pose.name;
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
    hold.value = Number.isFinite(pose.hold) ? pose.hold : '';
    hold.setAttribute('aria-label', `Hold seconds for step ${index + 1}, ${pose.name}`);
    hold.addEventListener('input', () => { pose.hold = hold.valueAsNumber; });
    label.append(hold);
    const remove = document.createElement('button');
    remove.className = 'text-button';
    remove.textContent = 'Remove';
    remove.disabled = playing;
    remove.setAttribute('aria-label', `Remove step ${index + 1}, ${pose.name}`);
    remove.addEventListener('click', () => {
      animation.splice(index, 1);
      renderAnimation();
    });
    row.append(name, label, remove);
    return row;
  }));
}

function finishRobotAnimation(message) {
  if (!robotPlayback) return;
  const playback = robotPlayback;
  robotPlayback = null;
  playback.wake?.();
  $('#animation-status').hidden = true;
  renderAnimation();
  renderPower();
  if (message) notice(message);
}

$('#play-robot-animation').addEventListener('click', async () => {
  if (robotPlayback) {
    finishRobotAnimation('Robot playback stopped. The last commanded move may finish.');
    return;
  }
  if (!writer || animationTimer !== null || !animation.length || !validHolds()) return;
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
  status.textContent = 'Reading robot targets';
  status.hidden = false;

  try {
    await flushing;
    const value = await withRobotIo(() => active() && reader.readValue());
    if (!active()) return;
    recordState(parseState(new TextDecoder().decode(value)));
    const invalid = animation.find(pose => pose.deg.some((angle, i) => angle < limits[i][0] || angle > limits[i][1]));
    if (invalid) {
      finishRobotAnimation(`Pose ${invalid.name} has an angle outside the connected robot limits.`);
      return;
    }

    const speedInput = $('#speed');
    const speed = clamp(Number(speedInput.value) || Number(speedInput.defaultValue), 1, 1000);
    const degreesPerMs = speed / 1000;
    const moves = robotTargets.map(target => ({ from: target, target, start: performance.now() }));
    await write(`V ${speed}`);
    for (const [index, pose] of animation.entries()) {
      status.textContent = `Sending ${pose.name} to robot (${index + 1}/${animation.length})`;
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
      const arrival = Math.max(...moves.map(move => move.start + Math.abs(move.target - move.from) / degreesPerMs));
      const hold = index === animation.length - 1 ? Math.max(0, pose.hold) : pose.hold;
      const delay = Math.max(0, arrival - performance.now() + hold * 1000);
      status.textContent = `Playing ${pose.name} on robot (${index + 1}/${animation.length})`;
      await new Promise(resolve => {
        const timer = setTimeout(resolve, delay);
        playback.wake = () => { clearTimeout(timer); resolve(); };
      });
      if (!active()) return;
    }
    finishRobotAnimation('Robot animation complete');
  } catch (error) {
    if (active()) finishRobotAnimation(`Robot playback ended: ${error.message}`);
  }
});

function stopAnimation() {
  if (animationTimer === null) return;
  clearTimeout(animationTimer);
  animationTimer = null;
  $('#animation-status').hidden = true;
  sim.setPose(draft);
  renderAnimation();
}

$('#play-animation').addEventListener('click', () => {
  if (robotPlayback) return;
  if (animationTimer !== null) {
    stopAnimation();
    return;
  }
  if (!validHolds()) return;
  const status = $('#animation-status');
  status.hidden = false;
  let index = 0;
  function waitForPose() {
    const { name, hold } = animation[index - 1];
    if (hold < 0 && index < animation.length && sim.remainingMoveSeconds() <= -hold) {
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
    const pose = animation[index];
    if (!pose) {
      stopAnimation();
      return;
    }
    sim.setPose(pose.deg);
    index += 1;
    status.textContent = `Moving to ${pose.name} (${index}/${animation.length})`;
    waitForPose();
  }
  playStep();
  renderAnimation();
});

try { const value = JSON.parse(localStorage.getItem(poseKey)); if (Array.isArray(value)) poses = value.filter(validPose); } catch { /* ignore a malformed old store */ }
function persist() { try { localStorage.setItem(poseKey, JSON.stringify(poses)); } catch { notice('Could not save in browser storage'); } }
function poseCode(p) { return `{${p.deg.map(v => round(v)).join(', ')}}, // ${p.name.replace(/[\r\n]/g, ' ')}`; }
async function copy(text) { try { await navigator.clipboard.writeText(text); notice('Copied pose for setPose'); } catch { notice('Clipboard unavailable'); } }
function renderPoses() {
  $('#pose-count').textContent = poses.length;
  if (!poses.length) { $('#pose-list').innerHTML = '<div class="empty">No saved poses yet. Your first one starts here.</div>'; return; }
  $('#pose-list').replaceChildren(...poses.map((p, i) => {
    const row = document.createElement('div'); row.className = 'saved-pose';
    const load = document.createElement('button'); load.className = 'load'; load.textContent = p.name;
    const values = document.createElement('small'); values.textContent = p.deg.map(v => angle(v)).join('  '); load.append(values);
    load.addEventListener('click', () => { p.deg.forEach((v, j) => updateDraft(j, v)); notice(`Loaded ${p.name}`); });
    const cp = document.createElement('button'); cp.className = 'mini'; cp.textContent = 'Copy'; cp.addEventListener('click', () => copy(poseCode(p)));
    const del = document.createElement('button'); del.className = 'mini'; del.textContent = '×'; del.setAttribute('aria-label', `Delete ${p.name}`); del.addEventListener('click', () => { poses.splice(i, 1); persist(); renderPoses(); });
    const add = document.createElement('button');
    add.className = 'mini add-to-animation';
    add.textContent = 'Add';
    add.disabled = animationTimer !== null || Boolean(robotPlayback);
    add.setAttribute('aria-label', `Add ${p.name} to animation`);
    add.addEventListener('click', () => { animation.push({ ...p, hold: 1 }); renderAnimation(); });
    row.append(load, add, cp, del); return row;
  }));
}
$('#save-pose').addEventListener('click', () => { const name = $('#pose-name').value.trim() || `Pose ${poses.length + 1}`; poses.push({ name, deg: draft.slice() }); $('#pose-name').value = ''; persist(); renderPoses(); notice(`Saved ${name}`); });
$('#copy-current').addEventListener('click', () => copy(`{${draft.map(v => round(v)).join(', ')}}`));
$('#copy-all').addEventListener('click', () => copy('// L hip roll, hip, knee, ankle; R hip roll, hip, knee, ankle\n' + poses.map(poseCode).join('\n')));
$('#reset-sim').addEventListener('click', () => { if (!sim.model) return; stopAnimation(); sim.reset(); notice('Simulation reset; draft unchanged'); });
$('#reset-camera').addEventListener('click', () => sim.resetCamera());
$('#supported').addEventListener('change', event => { if (!sim.model) { event.target.checked = false; return; } try { sim.loadScene(event.target.checked); $('#mode-label').textContent = event.target.checked ? 'ON STAND' : 'ON FLOOR'; } catch (error) { notice(`Could not switch model: ${error.message}`); } });
$('#torque-toggle').addEventListener('change', event => { sim.setTorqueVisible(event.target.checked); $('#torque-panel').hidden = !event.target.checked; });
let lastTorqueRender = 0;
function renderTorque(values) {
  if (performance.now() - lastTorqueRender < 200) return; lastTorqueRender = performance.now();
  $('#torque-grid').replaceChildren(...values.map((item, i) => { const el = document.createElement('div'); el.className = 'torque-item'; el.append(document.createTextNode(jointLabels[i])); const strong = document.createElement('strong'); strong.textContent = `${item.applied.toFixed(2)} / ${item.limit.toFixed(2)} N·m · ${(item.ratio * 100).toFixed(0)}%`; el.append(strong); return el; }));
}
renderEditor(); renderPoses(); renderAnimation(); renderSavedAnimations(); setConnected(false);
