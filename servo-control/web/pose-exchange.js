import { html, LitElement, nothing } from 'lit';

class PoseExchange extends LitElement {
  static properties = {
    source: { state: true },
    incoming: { state: true },
    copyStatus: { state: true },
    importStatus: { state: true },
  };

  constructor() {
    super();
    this.source = 'saved';
    this.incoming = '';
    this.copyStatus = '';
    this.importStatus = '';
  }

  createRenderRoot() {
    return this;
  }

  get kind() {
    return 'pose';
  }

  preview() {
    if (!this.incoming.trim() || !this.previewItems) return null;
    try {
      return this.previewItems(this.incoming);
    } catch (error) {
      return { error: error.message };
    }
  }

  async copyExport() {
    const field = this.querySelector('textarea[readonly]');
    try {
      await navigator.clipboard.writeText(field.value);
      this.copyStatus = 'Copied the text shown above.';
    } catch {
      field.focus();
      field.select();
      this.copyStatus = 'Text selected. Press Ctrl+C or ⌘C to copy.';
    }
  }

  importPreview() {
    const preview = this.preview();
    if (!preview?.additions?.length) return;
    if (!this.saveItems(preview.additions)) {
      this.importStatus = 'Could not save to browser storage.';
      return;
    }
    this.incoming = '';
    this.querySelector('textarea:not([readonly])').value = '';
    const count = preview.additions.length;
    this.importStatus = `Added ${count} ${this.itemLabel(count)} to the library.`;
  }

  itemLabel(count) {
    if (count === 1) return this.kind;
    return this.kind === 'pose' ? 'poses' : 'animations';
  }

  render() {
    const kind = this.kind;
    const plural = this.itemLabel(0);
    const animations = kind === 'animation';
    const outgoing = this.exportItems?.(this.source) ?? '';
    const preview = this.preview();
    const count = preview?.additions?.length ?? 0;
    return html`
      <details class="joint-details pose-exchange">
        <summary>Share or import ${plural}</summary>
        <p class="microcopy">
          ${animations ? 'Start each animation with “Animation: name”. Each step starts with its hold time in seconds, followed by the pose.' : ''}
          Each line has eight angles in degrees. Left leg first, then right leg.
          Each leg uses hip roll, hip pitch, knee, and ankle roll. The text after // is the pose name.
        </p>
        ${animations ? html`<p class="microcopy">
          Matching saved poses stay linked. Other steps import as captured angles; no separate pose import is needed.
        </p>` : nothing}
        <label class="pose-exchange-label" for="${kind}-export-source">Export ${plural}</label>
        <select id="${kind}-export-source" .value=${this.source} @change=${event => {
          this.source = event.target.value;
          this.copyStatus = '';
        }}>
          <option value="saved">All saved ${plural}</option>
          <option value="current">Current ${kind}</option>
        </select>
        <textarea id="${kind}-export-text" aria-label="${plural} text to copy" rows="3" readonly
          .value=${outgoing} placeholder="No ${plural} to export from this selection."></textarea>
        <button type="button" class="button secondary" ?disabled=${!outgoing}
          @click=${this.copyExport}>Copy shown text</button>
        <p class="microcopy exchange-status" role="status">${this.copyStatus}</p>

        <label class="pose-exchange-label" for="${kind}-paste-text">Paste ${plural} to preview</label>
        <textarea id="${kind}-paste-text" rows="3"
          placeholder=${animations ? 'Animation: First step\n1s {0, 0, 0, 0, 0, 0, 0, 0}, // Stand' : '{0, 0, 0, 0, 0, 0, 0, 0}, // Pose name'}
          @input=${event => {
            this.incoming = event.target.value;
            this.importStatus = '';
          }}></textarea>
        ${preview?.error ? html`<p class="microcopy exchange-error" role="alert">${preview.error}</p>` : nothing}
        ${count ? html`
          <ul class="microcopy exchange-preview" aria-label="${plural} to add">
            ${preview.additions.map(item => animations ? html`
              <li><strong>${item.name}</strong>
                <ol>
                  ${item.steps.map(step => html`<li>${step.name} · ${step.hold}s${step.speed === undefined ? '' : ` · ${step.speed}°/s`} · ${step.deg.join(', ')}</li>`)}
                </ol>
              </li>
            ` : html`<li><strong>${item.name}</strong> · ${item.deg.join(', ')}</li>`)}
          </ul>
        ` : nothing}
        ${preview?.duplicates ? html`
          <p class="microcopy">${preview.duplicates} identical ${this.itemLabel(preview.duplicates)} will be skipped.</p>
        ` : nothing}
        <button type="button" class="button primary" ?disabled=${!count}
          @click=${this.importPreview}>Add ${count || ''} ${this.itemLabel(count)} to library</button>
        <p class="microcopy exchange-status" role="status">${this.importStatus}</p>
      </details>
    `;
  }
}

customElements.define('biped-pose-exchange', PoseExchange);

class AnimationExchange extends PoseExchange {
  get kind() {
    return 'animation';
  }
}

customElements.define('biped-animation-exchange', AnimationExchange);
