import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { stance, pulseAngle } from './gait.js';
import { M5Tracker, extractPelvisPose, extractSoleState } from './m5-track.js';
import { M5TrackScene } from './m5-track-scene.js';

const NAMES = ['LEFT_HIP_ROLL', 'LEFT_HIP', 'LEFT_KNEE', 'LEFT_ANKLE', 'RIGHT_HIP_ROLL', 'RIGHT_HIP', 'RIGHT_KNEE', 'RIGHT_ANKLE'];
const SIGNS = [1, 1, 1, 1, -1, -1, -1, -1];
const MOTOR_PARTS = { HIP_ROLL: ['roll_print', 'roll_horn'], HIP: ['roll_servo', 'thigh_horn'], KNEE: ['thigh_servo', 'shank_horn'], ANKLE: ['shank_servo', 'foot_horn'] };
const toRad = Math.PI / 180;

function torqueColor(usage) {
  const stops = [0, .65, 1, 1.5], colors = [[.24,.72,.42], [1,.68,.12], [1,.21,.12], [.65,.01,.09]];
  let n = 0; while (n < 2 && usage > stops[n + 1]) n++;
  const t = THREE.MathUtils.clamp((usage - stops[n]) / (stops[n + 1] - stops[n]), 0, 1);
  return new THREE.Color(...colors[n].map((v, i) => v + (colors[n + 1][i] - v) * t));
}

export class Simulator {
  constructor(container, onTorque, onTrack = null) {
    this.container = container; this.onTorque = onTorque; this.onTrack = onTrack; this.targets = Array(8).fill(0);
    this.driven = Array(8).fill(0); this.showTorque = false; this.supported = false; this.speed = 10;
    this.trackVisible = false; this.followRobot = false; this.cameraView = '3d';
    this.tracker = new M5Tracker(); this.trackScene = new M5TrackScene();
    this.trackAccum = 0; this.lastTrackEmit = 0; this.lastTrackStatusKey = ''; this.lastFollow = null;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#e8eee9');
    this.camera = new THREE.PerspectiveCamera(35, 1, .002, 30); this.camera.up.set(0, 0, 1);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.prepend(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.target.set(0, 0, .10);
    this.controls.minDistance = .18; this.controls.maxDistance = 2; this.resetCamera();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9aaea0, 2.0));
    const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.position.set(.3, -.5, 1); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -.6; sun.shadow.camera.right = .6;
    sun.shadow.camera.top = .6; sun.shadow.camera.bottom = -.6; sun.shadow.normalBias = .002;
    this.scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshStandardMaterial({ color: '#e2eae3', roughness: 1 }));
    ground.receiveShadow = true; ground.position.z = -.001; this.scene.add(ground);
    const grid = new THREE.GridHelper(2, 40, '#b9c9bb', '#cfdad1'); grid.rotation.x = Math.PI / 2; grid.position.z = .0001;
    grid.material.transparent = true; grid.material.opacity = .6; this.scene.add(grid);
    this.com = new THREE.Mesh(new THREE.SphereGeometry(.006, 20, 12), new THREE.MeshStandardMaterial({ color: '#df7356', emissive: '#8c3020', emissiveIntensity: .2, depthTest: false }));
    this.com.renderOrder = 3; this.scene.add(this.com);
    this.comDot = new THREE.Mesh(new THREE.RingGeometry(.003, .004, 24), new THREE.MeshBasicMaterial({ color: '#d7795e', side: THREE.DoubleSide }));
    this.scene.add(this.comDot);
    this.comLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineDashedMaterial({ color: '#ce876b', dashSize: .004, gapSize: .003 }));
    this.scene.add(this.comLine);
    this.scene.add(this.trackScene.group);
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(container);
    this.last = 0; this.accumulator = 0; this.frame = this.frame.bind(this);
  }
  resetCamera() { this.setCameraView(this.cameraView); }
  setCameraView(view = '3d') {
    this.cameraView = view;
    const h = this.supported ? .15 : 0;
    const anchor = !this.supported && this.trackVisible ? this.tracker.anchor : null;
    const spanM = anchor ? (this.tracker.config.steps * this.tracker.config.strideMm) / 1000 : 0;
    const cx = anchor ? anchor.x + Math.cos(anchor.yaw) * (spanM * 0.45) : (this.data && !this.supported ? this.data.qpos[0] : 0);
    const cy = anchor ? anchor.y + Math.sin(anchor.yaw) * (spanM * 0.45) : (this.data && !this.supported ? this.data.qpos[1] : 0);
    if (view === 'top') {
      const dist = Math.max(.44, spanM * 1.85 + .22);
      this.camera.position.set(cx, cy - .004, dist);
      this.controls?.target.set(cx, cy, 0);
    } else if (view === 'side') {
      this.camera.position.set(cx, cy - .52, .12 + h);
      this.controls?.target.set(cx, cy, .09 + h);
    } else {
      this.camera.position.set(cx + .29, cy - .41, .25 + h);
      this.controls?.target.set(cx, cy, .10 + h);
    }
    this.controls?.update();
  }
  setFollowRobot(enabled) {
    this.followRobot = Boolean(enabled);
    this.lastFollow = this.data && !this.supported ? { x: this.data.qpos[0], y: this.data.qpos[1] } : null;
  }
  setFootTrace(trace) {
    if (this.footTrace) this.scene.remove(this.footTrace);
    this.footTrace = trace;
    if (trace) {
      this.scene.add(trace);
      this.resetFootTrace();
    }
  }
  resetFootTrace() {
    if (!this.footTrace || !this.data) return;
    this.footTrace.clearTrace();
    this.sampleFootTrace();
  }
  sampleFootTrace() {
    const { left, right } = this.readTrackPose();
    this.footTrace.sample(left.center, right.center);
    this.nextTraceTime = this.data.time + .02;
  }
  setTrackVisible(visible) {
    this.trackVisible = Boolean(visible);
    this.trackScene.setVisible(this.trackVisible && !this.supported);
    if (this.trackVisible && !this.supported && this.model && !this.tracker.anchor) this.resetTrack();
    else this.emitTrack(true);
  }
  setTrackConfig(config) {
    this.tracker.setConfig(config);
    if (this.model && !this.supported) this.resetTrack();
    else this.emitTrack(true);
  }
  readTrackPose() {
    const { model: m, data: d } = this;
    const left = extractSoleState(d.geom_xpos, d.geom_xmat, m.geom_size, this.leftSoleGeomId);
    const right = extractSoleState(d.geom_xpos, d.geom_xmat, m.geom_size, this.rightSoleGeomId);
    const pelvis = this.supported ? null : extractPelvisPose(d.qpos);
    return { left, right, pelvis };
  }
  hasBodyFloorContact() {
    const d = this.data;
    const floorId = this.floorGeomId;
    const leftId = this.leftSoleGeomId;
    const rightId = this.rightSoleGeomId;
    let hit = false;
    for (let i = 0; i < d.ncon; i++) {
      const c = d.contact.get(i);
      if (!c) continue;
      const g1 = c.geom1, g2 = c.geom2;
      c.delete();
      if (g1 === floorId || g2 === floorId) {
        const other = g1 === floorId ? g2 : g1;
        if (other !== leftId && other !== rightId) { hit = true; break; }
      }
    }
    return hit;
  }
  resetTrack() {
    if (!this.model || !this.data || this.supported) return;
    this.trackAccum = 0;
    const { left, right, pelvis } = this.readTrackPose();
    const snapshot = this.tracker.anchorFromPose(left, right, pelvis);
    this.trackScene.update(snapshot);
    this.emitTrack(true, snapshot);
  }
  emitTrack(force = false, snapshot = null) {
    if (!this.onTrack) return;
    const snap = snapshot ?? this.tracker.snapshot();
    const key = `${snap.status}:${snap.completed}:${snap.footprints.length}:${snap.fallen}:${snap.wrongFirstFoot ?? ''}`;
    const now = performance.now();
    if (!force && key === this.lastTrackStatusKey && now - this.lastTrackEmit < 120) return;
    this.lastTrackStatusKey = key;
    this.lastTrackEmit = now;
    this.onTrack(snap);
  }
  resize() { const w = this.container.clientWidth, h = this.container.clientHeight; if (!w || !h) return; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h, false); }
  async init() {
    this.mj = await loadMujoco({ locateFile: p => p.endsWith('.wasm') ? wasmUrl : p });
    const fetchOk = async path => { const r = await fetch(path); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r; };
    const list = await (await fetchOk('/model/meshes.json')).json();
    const [floor, stand, buffers] = await Promise.all([
      fetchOk('/model/floor.xml').then(r => r.text()), fetchOk('/model/stand.xml').then(r => r.text()),
      Promise.all(list.map(name => fetchOk(`/model/${encodeURIComponent(name)}`).then(r => r.arrayBuffer())))
    ]);
    this.xml = { floor, stand }; this.vfs = new this.mj.MjVFS();
    list.forEach((name, i) => this.vfs.addBuffer(name, new Uint8Array(buffers[i])));
    this.loadScene(false); this.resize(); this.frameId = requestAnimationFrame(this.frame);
  }
  loadScene(supported) {
    this.endGait();
    this.supported = supported;
    if (this.robot) { this.scene.remove(this.robot); this.robot.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); }
    this.data?.delete(); this.model?.delete();
    this.model = this.mj.MjModel.from_xml_string(this.xml[supported ? 'stand' : 'floor'], this.vfs);
    if (!this.model) throw new Error('MuJoCo could not load the robot model');
    this.data = new this.mj.MjData(this.model); this.timestep = this.model.opt.timestep; this.robot = new THREE.Group(); this.scene.add(this.robot);
    this.geoms = []; this.motorMeshes = Array.from({ length: 8 }, () => []);
    const m = this.model;
    const { mjGEOM_MESH, mjGEOM_BOX } = this.mj.mjtGeom;
    for (let i = 0; i < m.ngeom; i++) {
      if (m.geom_group[i] !== 0) continue;
      const name = m.geom(i).name;
      let geometry, color;
      if (m.geom_type[i] === mjGEOM_MESH.value) {
        const meshId = m.geom_dataid[i], v0 = m.mesh_vertadr[meshId], nv = m.mesh_vertnum[meshId], f0 = m.mesh_faceadr[meshId], nf = m.mesh_facenum[meshId];
        const indexed = new THREE.BufferGeometry();
        indexed.setAttribute('position', new THREE.Float32BufferAttribute(m.mesh_vert.slice(v0 * 3, (v0 + nv) * 3), 3));
        indexed.setIndex(Array.from(m.mesh_face.slice(f0 * 3, (f0 + nf) * 3)));
        geometry = toCreasedNormals(indexed, 35 * toRad);
        color = name.endsWith('_print') ? '#eee9d2' : name.endsWith('_servo') ? '#2b3031' : '#9b9e99';
      } else if (m.geom_type[i] === mjGEOM_BOX.value) {
        const size = i * 3, rgba = i * 4;
        geometry = new THREE.BoxGeometry(2 * m.geom_size[size], 2 * m.geom_size[size + 1], 2 * m.geom_size[size + 2]);
        color = new THREE.Color().setRGB(m.geom_rgba[rgba], m.geom_rgba[rgba + 1], m.geom_rgba[rgba + 2], THREE.SRGBColorSpace);
      } else {
        continue;
      }
      const material = new THREE.MeshStandardMaterial({ color, roughness: .68, metalness: name.endsWith('_horn') ? .3 : .03 });
      const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      this.robot.add(mesh); this.geoms.push({ id: i, mesh, color });
      NAMES.forEach((joint, a) => { const [leg, ...parts] = joint.split('_'); const key = parts.join('_'); if (MOTOR_PARTS[key].some(part => name === `${leg}_${part}`)) this.motorMeshes[a].push(mesh); });
    }
    this.qadr = NAMES.map((_, a) => m.jnt_qposadr[m.actuator_trnid[a * 2]]);
    this.floorGeomId = m.geom('floor').id;
    this.leftSoleGeomId = m.geom('LEFT_sole').id;
    this.rightSoleGeomId = m.geom('RIGHT_sole').id;
    this.trackScene.setVisible(this.trackVisible && !supported);
    this.reset(); this.resetCamera();
  }
  setPose(values) { this.endGait(); this.targets = values.slice(); }
  previewGait(frames, motor, onFrame) {
    this.endGait();
    const saved = this.targets;
    this.targets = stance.map(v => v / 100);
    this.reset();
    const { model: m, data: d } = this;
    // Reproduce the training reset: settle on the floor, then start at rest.
    for (let i = 0; i < Math.round(.5 / this.timestep); i++) this.mj.mj_step(m, d);
    d.qvel.fill(0);
    d.qacc_warmstart.fill(0);
    this.mj.mj_forward(m, d);
    this.gait = { saved, frames, motor, onFrame, step: 0, steps: Math.round(.02 / this.timestep),
      limits: m.actuator_forcerange.slice(), vx: m.jnt_dofadr[m.actuator_trnid[0]] };
    this.resetFootTrace();
    this.resetTrack();
    this.last = 0;
  }
  endGait() {
    if (!this.gait) return;
    const { saved, limits } = this.gait;
    this.gait = null;
    this.model.actuator_forcerange.set(limits);
    this.targets = saved;
    this.resetCamera();
    this.reset();
  }
  stepGait() {
    const g = this.gait, m = this.model, d = this.data;
    const i = Math.floor(g.step / g.steps);
    if (i === g.frames.length) return; // Freeze at the end for inspection.
    if (g.step % g.steps === 0) {
      this.driven = g.frames[i].map(v => v / 100);
      this.driven.forEach((v, j) => { d.ctrl[j] = pulseAngle(v, j) * SIGNS[j] * toRad; });
    }
    for (let j = 0; j < 8; ++j) {
      const ratio = THREE.MathUtils.clamp(d.qvel[g.vx + j] / (g.motor * toRad), -1, 1);
      m.actuator_forcerange[2*j] = g.limits[2*j] * (1 + Math.min(0, ratio));
      m.actuator_forcerange[2*j+1] = g.limits[2*j+1] * (1 - Math.max(0, ratio));
    }
    this.mj.mj_step(m, d);
    if (++g.step % g.steps === 0) g.onFrame(i + 1);
  }
  remainingMoveSeconds() {
    return Math.max(...this.targets.map((target, i) => Math.abs(target - this.driven[i]))) / this.speed;
  }
  poseReached() {
    return this.targets.every((target, i) =>
      this.driven[i] === target &&
      Math.abs(this.data.qpos[this.qadr[i]] / toRad * SIGNS[i] - target) <= 3
    );
  }
  setSpeed(degreesPerSecond) { this.speed = degreesPerSecond; }
  setTorqueVisible(value) { this.showTorque = value; }
  reset() {
    const { mj, model: m, data: d } = this;
    mj.mj_resetData(m, d); this.driven = this.targets.slice();
    this.targets.forEach((angle, i) => { const q = angle * SIGNS[i] * toRad; d.qpos[this.qadr[i]] = q; d.ctrl[i] = q; });
    mj.mj_forward(m, d);
    if (!this.supported) {
      let z = Infinity;
      for (const leg of ['LEFT', 'RIGHT']) {
        const g = m.geom(`${leg}_sole`).id, k = g * 9, s = g * 3;
        z = Math.min(z, d.geom_xpos[s + 2] - Math.abs(d.geom_xmat[k + 6]) * m.geom_size[s] - Math.abs(d.geom_xmat[k + 7]) * m.geom_size[s + 1] - Math.abs(d.geom_xmat[k + 8]) * m.geom_size[s + 2]);
      }
      d.qpos[2] -= z - .0005; mj.mj_forward(m, d);
    }
    this.lastFollow = !this.supported ? { x: d.qpos[0], y: d.qpos[1] } : null;
    this.accumulator = 0;
    this.resetFootTrace();
    if (!this.supported) this.resetTrack();
    this.updateVisuals();
  }
  updateVisuals() {
    const { model: m, data: d } = this;
    const mat = new THREE.Matrix4();
    for (const { id, mesh, color } of this.geoms) {
      const k = id * 9, p = id * 3, x = d.geom_xmat, t = d.geom_xpos;
      mat.set(x[k],x[k+1],x[k+2],t[p], x[k+3],x[k+4],x[k+5],t[p+1], x[k+6],x[k+7],x[k+8],t[p+2], 0,0,0,1);
      mesh.matrix.copy(mat); mesh.matrixWorldNeedsUpdate = true; mesh.material.color.set(color);
    }
    let mass = 0, x = 0, y = 0, z = 0;
    for (let i = 1; i < m.nbody; i++) { const w = m.body_mass[i]; mass += w; x += w*d.xipos[3*i]; y += w*d.xipos[3*i+1]; z += w*d.xipos[3*i+2]; }
    if (mass) { x /= mass; y /= mass; z /= mass; this.com.position.set(x,y,z); this.comDot.position.set(x,y,.001); const a = this.comLine.geometry.attributes.position; a.setXYZ(0,x,y,.002); a.setXYZ(1,x,y,z); a.needsUpdate = true; this.comLine.computeLineDistances(); }
    const torque = NAMES.map((name, i) => {
      const k = i * 10, demand = m.actuator_gainprm[k] * d.ctrl[i] + m.actuator_biasprm[k] + m.actuator_biasprm[k+1] * d.actuator_length[i] + m.actuator_biasprm[k+2] * d.actuator_velocity[i];
      const limit = Math.abs(m.actuator_forcerange[i * 2 + 1]);
      const ratio = limit ? Math.abs(demand) / limit : 0;
      for (const mesh of this.motorMeshes[i]) mesh.material.color.copy(torqueColor(ratio));
      return { name, demand, applied: d.actuator_force[i], limit, ratio };
    });
    if (this.showTorque) this.onTorque(torque);
  }
  frame(now) {
    if (!this.data) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, .05) : 0; this.last = now;
    this.accumulator += dt;
    const step = this.timestep;
    while (this.accumulator >= step) {
      if (this.gait) {
        this.stepGait();
      } else {
        const maxMove = this.speed * step;
        this.driven = this.driven.map((v, i) => {
          const delta = this.targets[i] - v;
          return Math.abs(delta) <= maxMove ? this.targets[i] : v + Math.sign(delta) * maxMove;
        });
        this.driven.forEach((v, i) => { this.data.ctrl[i] = v * SIGNS[i] * toRad; });
        this.mj.mj_step(this.model, this.data);
      }
      // Sample in simulation time, including substeps on slower displays.
      if (this.footTrace && this.data.time >= this.nextTraceTime - 1e-9) this.sampleFootTrace();
      if (this.trackVisible && !this.supported) {
        this.trackAccum += step;
        if (this.trackAccum >= 0.01) {
          const dtTrack = this.trackAccum;
          this.trackAccum = 0;
          const pose = this.readTrackPose();
          const snap = this.tracker.update(dtTrack, { ...pose, bodyFloorContact: this.hasBodyFloorContact() });
          if (snap) {
            this.trackScene.update(snap);
            this.emitTrack(false, snap);
          }
        }
      }
      this.accumulator -= step;
    }
    if ((this.gait || this.followRobot) && !this.supported) {
      const x = this.data.qpos[0], y = this.data.qpos[1];
      if (this.lastFollow) {
        const dx = x - this.lastFollow.x, dy = y - this.lastFollow.y;
        if (dx || dy) {
          this.controls.target.x += dx; this.controls.target.y += dy;
          this.camera.position.x += dx; this.camera.position.y += dy;
        }
      }
      this.lastFollow = { x, y };
    } else if (!this.supported) {
      this.lastFollow = { x: this.data.qpos[0], y: this.data.qpos[1] };
    }
    this.updateVisuals(); this.controls.update(); this.renderer.render(this.scene, this.camera);
    this.frameId = requestAnimationFrame(this.frame);
  }
}
