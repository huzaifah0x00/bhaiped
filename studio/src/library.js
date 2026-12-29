import { html, render } from 'lit';
import { createElement, X, FilePlus2, FolderOpen, CloudUpload, RefreshCw, ChevronRight } from 'lucide';
import { loadAnimation, zero } from './sequence.js';
const dialog = document.querySelector('dialog');
const icon = (i) => createElement(i);
let library = null,
  offline = false;
async function refresh() {
  try {
    const data = await window.desktop.library();
    if (!Array.isArray(data.animations) || !Array.isArray(data.poses)) throw Error('Invalid library');
    library = data;
    offline = false;
  } catch {
    offline = true;
  }
}
export async function initial() {
  await refresh();
  for (const a of [library?.recording, ...(library?.animations || []).slice().reverse()]) {
    if (a?.steps?.length)
      try {
        return loadAnimation(a, library.poses);
      } catch {}
  }
  return { name: 'Untitled', steps: [zero()] };
}
function show(title, content) {
  render(
    html`<div class="row">
        <h2>${title}</h2>
        <button class="plain" aria-label="Close" @click=${() => dialog.close()}>${icon(X)}</button>
      </div>
      ${content}`,
    dialog,
  );
  if (!dialog.open) dialog.showModal();
}
function errorMessage(error) {
  return error.message.split('Error: ').at(-1);
}
export async function browse(open, insert) {
  show('Library', html`<p>Reading library…</p>`);
  await refresh();
  if (!dialog.open) return;
  function load(a) {
    try {
      open(loadAnimation(a, library.poses));
      dialog.close();
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message;
    }
  }
  const row = (a, label) =>
    html`<button class="item" @click=${() => load(a)}>
      ${icon(FolderOpen)}<span>${a.name || 'Untitled'}</span
      ><small>${label} · ${a.steps.length} steps</small>${icon(ChevronRight)}
    </button>`;
  show(
    'Library',
    html` <div class="row">
        <button @click=${() => load({ name: 'Untitled', steps: [zero()] })}>
          ${icon(FilePlus2)} New animation</button
        ><button @click=${() => browse(open, insert)}>${icon(RefreshCw)} Refresh</button>
      </div>
      <p>
        ${offline ? 'Library offline. You can keep editing locally.' : library.source}
        ${offline && library ? 'Showing the last loaded copy.' : ''}
      </p>
      <div class="items">
        ${library?.recording?.steps?.length ? row(library.recording, 'Web draft') : ''}
        ${library?.animations
          .slice()
          .reverse()
          .map((a) => row(a, 'Saved'))}
        ${!library?.recording?.steps?.length && !library?.animations.length ? html`<p>No saved animations available.</p>` : ''}
        ${
          library?.poses.length
            ? html`<h3>Insert saved pose</h3>
                ${library.poses.map(
                  (p) =>
                    html`<button
                      class="item"
                      @click=${() => {
                        try {
                          insert(loadAnimation({ steps: [{ ...p, hold: 0 }] }).steps[0]);
                          dialog.close();
                        } catch (e) {
                          dialog.querySelector('.error').textContent = e.message;
                        }
                      }}
                    >
                      ${icon(FilePlus2)} ${p.name}
                    </button>`,
                )}`
            : ''
        }
      </div>
      <p>
        Opening a sequence replaces the local draft. Undo restores the previous draft until you close
        Studio.
      </p>
      <div class="error" role="alert"></div>`,
  );
}
export async function saveVersion(doc, saved) {
  show('Save to library', html`<p>Reading library…</p>`);
  await refresh();
  if (!dialog.open) return;
  if (offline) {
    show(
      'Library offline',
      html`<p>Start the library server and try again. Your draft stays on this computer.</p>
        <button @click=${() => saveVersion(doc, saved)}>Retry</button>`,
    );
    return;
  }
  let name = doc.name,
    version = 2;
  while (library.animations.some((a) => a.name === name)) name = doc.name + ' v' + version++;
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      button = form.querySelector('button');
    const next = form.elements.title.value.trim();
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const item = { name: next, steps: doc.steps };
      await window.desktop.save(item);
      library.animations.push(item);
      saved(next);
      dialog.close();
    } catch (e) {
      form.querySelector('.error').textContent = errorMessage(e);
      button.disabled = false;
      button.textContent = 'Try again';
    }
  }
  show(
    'Save to library',
    html`<form @submit=${submit}>
      <label
        >Animation name<input autofocus name="title" required maxlength="180" .value=${name}
      /></label>
      <p>
        Adds a new animation with ${doc.steps.length} steps to ${library.source}. Existing versions and
        the web draft stay unchanged.
      </p>
      <div class="error" role="alert"></div>
      <button class="primary">${icon(CloudUpload)} Save version</button>
    </form>`,
  );
  dialog.querySelector('input').select();
}
