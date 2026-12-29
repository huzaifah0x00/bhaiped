import { html, LitElement } from "lit";
import "./pose-exchange.js";

// Light DOM shares the workspace CSS and gives the simulator and robot controllers
// access to the controls they bind to.
class WorkspacePanel extends LitElement {
  createRenderRoot() {
    return this;
  }
}

class SimulationPanel extends WorkspacePanel {
  render() {
    return html`
      <section class="view-panel panel">
        <div class="view-head">
          <div>
            <h1>Simulation</h1>
          </div>
          <span id="sim-status" class="sim-status">
            <i></i> Loading simulation
          </span>
        </div>
        <div class="viewport" id="viewport">
          <div class="viewport-label">
            <span class="corner-icon">✳</span> MUJOCO PHYSICS
            <span class="label-divider">/</span> <span id="mode-label">ON FLOOR</span>
          </div>
          <div id="view-error" class="view-error" hidden></div>
          <div class="view-hint">
            Drag to orbit <span>·</span> Scroll to zoom
          </div>
          <div class="view-actions">
            <button
              id="reset-sim"
              class="icon-button"
              title="Reset simulation"
              aria-label="Reset simulation"
            >
              ↺
            </button>
            <button
              id="reset-camera"
              class="icon-button"
              title="Reset camera"
              aria-label="Reset camera"
            >
              ⌂
            </button>
          </div>
        </div>
        <div class="view-footer">
          <div class="legend">
            <span class="legend-dot"></span> Center of mass
            <span class="legend-tip">Estimated</span>
          </div>
          <div class="load-legend" aria-label="Servo load: green low, amber high, red at limit">
            <span>Servo load</span>
            <i></i>
            <i></i>
            <i></i>
          </div>
          <div class="view-options">
            <label class="toggle-label" title="Fix the pelvis above the floor">
              <input id="supported" type="checkbox">
              <span class="toggle"></span> On stand
            </label>
            <label class="toggle-label">
              <input id="torque-toggle" type="checkbox">
              <span class="toggle"></span> Show torque
            </label>
          </div>
        </div>
        <section class="gait-panel" aria-label="Gait playback">
          <div class="section-title">
            <h2>Play on robot</h2>
            <label class="gait-duration">Clip length
              <select id="gait-duration">
                <option value="25">0.5 s</option><option value="50" selected>1 s</option><option value="100">2 s</option>
                <option value="250">5 s</option><option value="500">10 s</option>
              </select>
            </label>
          </div>
          <div class="gait-row gait-rate">
            <label for="gait-rate">Playback rate</label>
            <input id="gait-rate" type="range" min="10" max="50" step="0.5" value="50">
            <output id="gait-rate-label" for="gait-rate gait-duration"></output>
          </div>
          <p class="microcopy" id="gait-update" hidden>Update the ESP32 firmware for slower playback. This robot supports 50 Hz only.</p>
          <div class="gait-buttons">
            <button class="button primary" data-gait="walk" disabled>Walk</button>
            <button class="button primary" data-gait="pace" disabled>Pace</button>
            <button class="button primary" data-gait="rapid" disabled>Rapid</button>
            <button class="button danger" id="gait-cancel" disabled>Stop &amp; hold</button>
          </div>
          <p class="microcopy">Keep the robot supported. Each gait turns on the legs and moves to the start pose first.</p>
          <p id="gait-status" role="status">Connect the robot to play a gait.</p>
          <details id="gait-tools">
            <summary>Preview in simulator</summary>
            <div class="gait-settings">
              <label>Gait<select id="gait-name">
                <option value="walk">Walk</option><option value="pace">Pace</option><option value="rapid">Rapid</option>
              </select></label>
              <label>Amplitude<select id="gait-amplitude">
                <option value="1">100%</option><option value=".75">75%</option><option value=".5">50%</option>
              </select></label>
            </div>
            <div class="gait-row">
              <button id="gait-preview" class="button secondary" disabled>Preview gait</button>
              <input id="gait-frame" aria-label="Gait frame" type="range" min="0" value="0" max="50">
              <output id="gait-time" for="gait-frame"></output>
              <button id="gait-load" class="button secondary">Load frame</button>
            </div>
            <div id="gait-angles" title="Hip roll, hip pitch, knee, ankle roll"></div>
          </details>
        </section>
        <div id="torque-panel" class="torque-panel" hidden>
          <div class="section-title">
            <div>
              <h3>Servo torque</h3>
            </div>
            <span class="legend-scale">
              <i></i> Low <i></i> High <i></i> Limit
            </span>
          </div>
          <div id="torque-grid" class="torque-grid"></div>
          <p class="microcopy">
            Estimated from the model. Red shows requested torque at or above the model’s limit.
          </p>
        </div>
      </section>
    `;
  }
}
customElements.define("biped-simulation", SimulationPanel);

class PoseEditor extends WorkspacePanel {
  render() {
    return html`
      <section class="panel editor" id="editor-panel">
        <div class="section-title">
          <div>
            <h2>Pose editor</h2>
          </div>
          <button id="reset-pose" class="text-button">
            Reset pose
          </button>
        </div>
        <div class="link-controls">
          <label class="toggle-label link-toggle">
            <input id="linked-mode" type="checkbox">
            <span class="toggle"></span> Link joints
            <span class="link-mode-hint">Move a group together</span>
          </label>
          <div class="link-body" id="link-body" hidden>
            <select id="linked-preset" aria-label="Linked joint preset">
              <option value="">Custom selection</option>
              <option value="leftBend">Left leg bend</option>
              <option value="rightBend">Right leg bend</option>
              <option value="crouch">Both legs bend</option>
              <option value="leftShift">Left hip + ankle roll</option>
              <option value="rightShift">Right hip + ankle roll</option>
              <option value="shift">Weight shift</option>
            </select>
            <div class="link-columns"><span>Left leg</span><span>Right leg</span></div>
            <div id="linked-joints" class="link-grid"></div>
            <p class="link-help">Click to select · +/− reverses direction</p>
          </div>
        </div>
        <div class="segmented" id="leg-picker">
          <button data-leg="left" class="selected">
            Left leg
          </button>
          <button data-leg="right">Right leg</button>
          <button data-leg="both">Both legs</button>
        </div>
        <div class="joint-list" id="joint-list"></div>
        <div class="nudger">
          <button data-step="-5" title="Decrease 5 degrees">
            −5°
          </button>
          <button data-step="-1" title="Decrease 1 degree">
            −1°
          </button>
          <div>
            <span id="selected-joint">LEFT HIP ROLL</span>
            <strong id="selected-value">0°</strong>
          </div>
          <button data-step="1" title="Increase 1 degree">
            +1°
          </button>
          <button data-step="5" title="Increase 5 degrees">
            +5°
          </button>
        </div>
        <div class="capture-toolbar">
          <button id="capture-step" class="button primary">＋ Capture step</button>
          <button id="update-step" class="button secondary" disabled>Update step</button>
          <span id="capture-context" class="microcopy">Adds current angles to the animation</span>
        </div>
        <div class="editor-bottom">
          <label class="toggle-label">
            <input id="mirror" type="checkbox" checked>
            <span class="toggle"></span> Mirror when both selected
          </label>
          <span class="microcopy">↑ ↓ nudge · Shift = 5°</span>
        </div>
        <div class="quick-adjust">
          <div class="quick-row">
            <span>Crouch</span>
            <button data-group="crouch" data-direction="-1">
              Less
            </button>
            <button data-group="crouch" data-direction="1">
              More
            </button>
          </div>
          <div class="quick-row">
            <span>Weight shift</span>
            <button data-group="shift" data-direction="1">
              Left
            </button>
            <button data-group="shift" data-direction="-1">
              Right
            </button>
          </div>
        </div>
        <details class="joint-details">
          <summary>
            All joint values <span>EDIT INDIVIDUALLY</span>
          </summary>
          <div class="joint-table-head">
            <span>JOINT</span>
            <span>LEFT</span>
            <span>RIGHT</span>
          </div>
          <div id="joint-inputs"></div>
        </details>
      </section>
    `;
  }
}
customElements.define("biped-pose-editor", PoseEditor);

class RobotControls extends WorkspacePanel {
  render() {
    return html`
      <section class="panel robot-panel">
        <div class="section-title">
          <div>
            <h2>Robot control</h2>
          </div>
          <span id="control-badge" class="badge">
            SIM ONLY
          </span>
        </div>

        <div class="live-row">
          <div>
            <strong>Live control</strong>
            <small id="live-help">Off · simulation only</small>
          </div>
          <label class="toggle-label">
            <input id="live-control" type="checkbox" disabled aria-label="Live robot control">
            <span class="toggle large"></span>
          </label>
        </div>
        <div class="robot-actions">
          <button id="apply" class="button primary" disabled>
            Apply current pose
          </button>
          <button id="read-pose" class="button secondary" disabled>
            Read robot targets
          </button>
        </div>
        <label class="speed-row">
          Robot speed
          <input id="speed" type="number" min="1" max="1000" step="1" value="10">
          <span>°/s</span>
        </label>
        <p class="microcopy">
          Robot values are commanded targets, not measured joint positions. Applying a pose enables
          the eight servos.
        </p>
        <details class="joint-details">
          <summary>
            Individual servo power <span>ADVANCED</span>
          </summary>
          <div id="power-list" class="power-list"></div>
        </details>
      </section>
    `;
  }
}
customElements.define("biped-robot-controls", RobotControls);

class PoseLibrary extends WorkspacePanel {
  render() {
    return html`
      <section class="panel poses-panel" id="saved-poses-panel">
        <div class="section-title">
          <h2>
            Saved poses
            <span id="pose-count" class="count">
              0
            </span>
          </h2>
        </div>
        <form class="save-row" id="pose-form">
          <input id="pose-name" maxLength="60" placeholder="Name this pose" aria-label="Pose name">
          <button id="save-pose" class="button secondary">
            Save pose
          </button>
        </form>
        <p id="pose-save-status" class="microcopy exchange-error" role="status" hidden></p>
        <div class="pose-library-scroll">
          <biped-pose-exchange></biped-pose-exchange>
          <div id="pose-list" class="pose-list" tabIndex="0" aria-label="Saved poses"></div>
        </div>
      </section>
    `;
  }
}
customElements.define("biped-pose-library", PoseLibrary);

class AnimationPanel extends WorkspacePanel {
  render() {
    return html`
      <section class="panel poses-panel" id="animation-panel">
        <div class="section-title">
          <h2>Animation</h2>
          <div class="recording-tools">
            <button id="undo-recording" class="text-button" title="Undo the last recording edit" disabled hidden>Undo</button>
            <button id="new-recording" class="text-button" title="Start a new animation" hidden>New</button>
          </div>
        </div>
        <div class="animation-actions">
          <button id="play-animation" class="button secondary" disabled>
            Play in simulation
          </button>
          <button id="play-robot-animation" class="button secondary" disabled>
            Play on robot
          </button>
          <label class="toggle-label">
            <input id="loop-animation" type="checkbox">
            <span class="toggle"></span> Loop
          </label>
        </div>
        <p id="recording-status" role="status" class="microcopy exchange-error" hidden></p>
        <p id="animation-status" class="microcopy" role="status" hidden></p>
        <div class="save-row">
          <input
            id="animation-name"
            maxLength="60"
            placeholder="Name this animation"
            aria-label="Animation name">
          <button id="save-animation" class="button secondary" disabled>
            Save animation
          </button>
        </div>
        <div
          class="animation-lists"
          tabIndex="0"
          aria-label="Animation steps and saved animations"
        >
          <biped-animation-exchange></biped-animation-exchange>
          <p id="empty-animation" class="microcopy">
            No steps captured yet.
          </p>
          <ol id="animation-list" class="pose-list"></ol>
          <div id="saved-animations" class="pose-list" aria-label="Saved animations"></div>
        </div>
      </section>
    `;
  }
}
customElements.define("biped-animation", AnimationPanel);
