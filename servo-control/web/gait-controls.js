import gaits from './gaits.json';
import { clip, stance, playCommand, status } from './gait.js';

const $ = selector => document.querySelector(selector);
const degrees = row => row.map(v => v / 100);

export function gaitControls({ sim, otherPlayback, loadDraft, disableLive, io, readRobot, disconnect }) {
  const name = $('#gait-name'), duration = $('#gait-duration'), amplitude = $('#gait-amplitude'), rate = $('#gait-rate');
  const slider = $('#gait-frame'), preview = $('#gait-preview');
  const buttons = document.querySelectorAll('[data-gait]'), cancel = $('#gait-cancel'), message = $('#gait-status');
  let frames, channel, version, session, previewing = false;
  const needsUpdate = () => version === 2 && rate.valueAsNumber !== 50;
  function say(text, error = false) {
    message.textContent = text;
    message.classList.toggle('error', error);
  }
  function seek(i) {
    slider.value = i;
    $('#gait-time').textContent = (i / 50).toFixed(2) + ' s';
    const row = degrees(frames[i - 1] ?? stance);
    $('#gait-angles').replaceChildren(...['L', 'R'].map((leg, j) => {
      const span = document.createElement('span');
      span.textContent = leg + '  ' + row.slice(j * 4, j * 4 + 4).map(v => v.toFixed(2) + '°').join('  ');
      return span;
    }));
  }
  function render() {
    const busy = Boolean(session) || previewing;
    const blocked = busy || otherPlayback();
    $('.controls-left').inert = $('.controls-right').inert = busy;
    $('#supported').disabled = $('#reset-sim').disabled = previewing;
    for (const field of [name, duration, amplitude, rate, slider, $('#gait-load')]) field.disabled = blocked;
    preview.disabled = !sim.model || Boolean(session) || otherPlayback();
    preview.textContent = previewing ? 'Exit preview' : 'Preview gait';
    $('#gait-update').hidden = !needsUpdate();
    message.hidden = needsUpdate() && !previewing;
    for (const button of buttons) button.disabled = blocked || !channel || needsUpdate();
    cancel.disabled = !session || session.stopping;
    $('#control-badge').hidden = Boolean(session);
  }
  function configure() {
    const hz = rate.valueAsNumber;
    frames = clip(gaits[name.value].frames, Number(duration.value), Number(amplitude.value), hz);
    rate.setAttribute('aria-valuetext', `${hz} Hz, ${hz * 2}% speed`);
    $('#gait-rate-label').textContent = `${hz} Hz · ${hz * 2}% · ${(frames.length / 50).toFixed(2)} s`;
    slider.max = frames.length;
    seek(0);
    render();
  }
  for (const field of [name, duration, amplitude]) field.onchange = configure;
  rate.oninput = configure;
  slider.oninput = () => seek(Number(slider.value));
  $('#gait-load').onclick = () => loadDraft(degrees(frames[Number(slider.value) - 1] ?? stance));

  $('#gait-tools').ontoggle = event => {
    if (!event.target.open && previewing) preview.click();
  };
  preview.onclick = () => {
    if (previewing) {
      sim.endGait();
      previewing = false;
      say('Preview closed.');
    } else {
      disableLive();
      seek(0);
      previewing = true;
      say('Simulating the recorded commands…');
      sim.previewGait(frames, gaits[name.value].motor, i => {
        seek(i);
        if (i === frames.length) say('Preview finished. Exit to return to the editor.');
      });
    }
    render();
  };

  async function finish(ticket, text, error = false) {
    try {
      await readRobot();
      if (session !== ticket) return;
      session = null;
      say(text, error);
      render();
    } catch (e) { if (session === ticket) disconnect(e); }
  }

  cancel.onclick = async () => {
    const ticket = session;
    if (!ticket || ticket.stopping) return;
    ticket.stopping = true;
    render();
    try {
      await io(() => session === ticket && channel.writeValueWithResponse(Uint8Array.of(0)));
      if (session === ticket) await finish(ticket, 'Stopped. Holding position.');
    } catch (e) { if (session === ticket) disconnect(e); }
  };

  for (const button of buttons) button.onclick = async () => {
    if (session || !channel || previewing || otherPlayback() || needsUpdate()) return;
    const command = playCommand(button.dataset.gait, Number(duration.value), rate.valueAsNumber, version);
    disableLive();
    const ticket = session = { stopping: false };
    const active = () => session === ticket && !ticket.stopping;
    render();
    say('Moving to the start pose…');
    try {
      await io(() => active() && channel.writeValueWithResponse(command));
      while (active()) {
        await new Promise(resolve => setTimeout(resolve, 150));
        if (!active()) return;
        const value = await io(() => active() && channel.readValue());
        if (!active()) return;
        const state = status(value);
        if (state === 'preparing') continue;
        if (state === 'playing') { say(button.textContent + ' in progress…'); continue; }
        if (state === 'done') return finish(ticket, 'Finished. Holding position.');
        return finish(ticket, 'Playback stopped.', true);
      }
    } catch (e) { if (active()) disconnect(e); }
  };

  configure();
  return {
    render,
    locked: () => Boolean(session) || previewing,
    release() {
      if (session) say('Gait cancelled.');
      session = null;
      render();
    },
    connect(characteristic, connected, protocol) {
      version = protocol;
      channel = version ? characteristic : null;
      session = null;
      if (!connected) say('Connect the robot to play a gait.');
      else if (!channel) say('Install the firmware with built-in gaits once to enable playback.', true);
      else say('Ready to play.');
      render();
    }
  };
}
