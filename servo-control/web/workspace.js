import { html, render } from "lit";
import "./panels.js";

const workspace = document.querySelector("#app");
render(html`
  <header class="topbar">
    <div class="brand">
      <strong>Bhai-ped Pose Studio</strong>
    </div>
    <div class="top-actions">
      <span id="connection-status" class="connection">
        <i></i> Robot disconnected
      </span>
      <button id="connect" class="button secondary">
        Connect robot
      </button>
      <button id="all-off" class="button danger" disabled>
        Servos off
      </button>
    </div>
  </header>
  <main class="workspace">
    <biped-simulation></biped-simulation>
    <aside class="control-panel controls-left" aria-label="Pose editor and robot">
      <biped-pose-editor></biped-pose-editor>
      <biped-robot-controls></biped-robot-controls>
    </aside>
    <aside class="control-panel controls-right" aria-label="Saved poses and animation">
      <biped-pose-library></biped-pose-library>
      <biped-animation></biped-animation>
    </aside>
  </main>
  <footer>
    <span>Model is an estimate · Check your robot with support</span>
    <span id="notice" role="status" aria-live="polite"></span>
  </footer>
`, workspace);

await Promise.all([...workspace.querySelectorAll("biped-simulation, biped-pose-editor, biped-robot-controls, biped-pose-library, biped-animation")].map(panel => panel.updateComplete));
await import("./app.js");
