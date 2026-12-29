import * as T from 'three';
import { Simulator } from '../../servo-control/web/simulator.js';
import { plan, poseAt } from './sequence.js';

const vec = (...xyz) => new T.Vector3(...xyz);
const views = {
  Perspective: [-0.485, 0.265, 0.15],
  Front: [0.55, 0, 0.018],
  Side: [0, 0.55, 0.018],
  Top: [0.001, 0, 0.6],
};

export class Stage extends Simulator {
  async init() {
    await super.init();
    this.scene.background = new T.Color('#131519');
    this.scene.fog = new T.Fog('#131519', 0.56, 1.02);
    const floor = this.scene.children.find((o) => o.geometry?.type === 'PlaneGeometry');
    floor.material.color.set('#181a1e');
    const grid = this.scene.children.find((o) => o.type === 'GridHelper');
    grid.material.vertexColors = false;
    grid.material.color.set('#373b41');
    grid.material.opacity = 0.54;
    this.comLine.visible = this.comDot.visible = false;
    this.com.material.color.set('#ed803b');
    this.ghost = new T.Group();
    this.scene.add(this.ghost);
    const ghostMaterial = new T.MeshBasicMaterial({
      color: '#c2d4d1',
      transparent: true,
      opacity: 0.066,
      depthWrite: false,
    });
    for (const { mesh } of this.geoms) {
      const copy = new T.Mesh(mesh.geometry, ghostMaterial);
      copy.matrixAutoUpdate = false;
      this.ghost.add(copy);
    }
    this.small = new T.WebGLRenderer({ antialias: true });
    this.small.setSize(340, 242);
    this.small.outputColorSpace = T.SRGBColorSpace;
    this.smallCamera = this.camera.clone();
    this.smallCamera.aspect = 340 / 242;
    this.smallCamera.position.set(-0.48, 0.265, 0.265);
    this.smallCamera.lookAt(0, 0, 0.11);
    this.smallCamera.updateProjectionMatrix();
    this.cache = new Map();
    this.controls.enableDamping = false;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });
    this.view('Perspective');
  }
  view(name) {
    this.controls.target.set(0, 0, 0.111);
    this.camera.position.copy(this.controls.target).add(vec(...views[name]));
    this.controls.update();
    this.dirty = true;
  }
  // Reuse the same forward kinematics and CAD geometry for editing, ghosts and thumbnails.
  pose(deg) {
    this.setPose(deg);
    this.reset();
    this.dirty = true;
  }
  show(current, prior) {
    this.playing = null;
    this.ghost.visible = Boolean(prior);
    if (prior) {
      this.pose(prior.deg);
      this.geoms.forEach(({ mesh }, i) => {
        const copy = this.ghost.children[i];
        copy.matrix.copy(mesh.matrix);
        copy.matrixWorldNeedsUpdate = true;
      });
    }
    this.pose(current.deg);
  }
  thumbnail(deg) {
    const key = deg.join(',');
    if (!this.cache.has(key)) {
      const previous = this.targets,
        ghost = this.ghost.visible;
      this.ghost.visible = this.com.visible = false;
      this.pose(deg);
      this.small.render(this.scene, this.smallCamera);
      this.cache.set(key, this.small.domElement.toDataURL('image/webp', 0.9));
      if (this.cache.size > 512) this.cache.delete(this.cache.keys().next().value);
      this.pose(previous);
      this.ghost.visible = ghost;
      this.com.visible = true;
    }
    return this.cache.get(key);
  }
  anchor(i) {
    const p = vec()
      .fromArray(this.data.xanchor, this.model.actuator_trnid[i * 2] * 3)
      .project(this.camera);
    return [((p.x + 1) * this.container.clientWidth) / 2, ((1 - p.y) * this.container.clientHeight) / 2];
  }
  resize() {
    super.resize();
    this.dirty = true;
  }
  play(doc, physics, onTick, done) {
    const segments = plan(doc.steps, doc.lo, doc.hi);
    this.ghost.visible = false;
    this.pose(segments[0].start);
    this.playing = { segments, physics, onTick, done, index: 0, elapsed: 0, carry: 0 };
    this.last = 0;
  }
  advance(dt) {
    const p = this.playing;
    let s = p.segments[p.index];
    function advanceBy(seconds) {
      p.elapsed += seconds;
      while (p.elapsed >= s.duration && p.index < p.segments.length - 1) {
        p.elapsed -= s.duration;
        s = p.segments[++p.index];
      }
      return poseAt(s, Math.min(s.duration, p.elapsed));
    }
    if (p.physics) {
      p.carry += dt;
      while (p.carry >= this.timestep) {
        const angles = advanceBy(this.timestep);
        for (let j = 0; j < 8; j++) this.data.ctrl[j] = (angles[j] * (j < 4 ? 1 : -1) * Math.PI) / 180;
        this.mj.mj_step(this.model, this.data);
        p.carry -= this.timestep;
      }
      this.updateVisuals();
    } else this.pose(advanceBy(dt));
    p.onTick(s.i, s.duration ? Math.min(1, p.elapsed / s.duration) : 1);
    if (p.elapsed >= s.duration && p.index === p.segments.length - 1) p.done();
  }
  frame(now) {
    if (this.playing) this.advance(this.last ? Math.min(0.08, (now - this.last) / 1000) : 0);
    this.last = now;
    if (this.dirty || this.playing) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
      if (!this.playing) this.onDraw?.();
    }
    this.frameId = requestAnimationFrame(this.frame);
  }
}
