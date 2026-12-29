// Pure virtual M5 test-track geometry, foot-landing detection, and footprint scoring.
// World coordinates are meters (MuJoCo: +X forward, +Y left, +Z up).
// Track-local coordinates are millimeters (+forward along anchor heading, +lateral left).

export const DEFAULT_TRACK_CONFIG = Object.freeze({
  steps: 6,
  strideMm: 30,
  firstFoot: 'right',
});

export const LIFT_ENTER_M = 0.003;   // 3.0 mm clearance enters swing phase
export const LAND_EXIT_M = 0.0018;   // 1.8 mm clearance enters touchdown settle
export const LAND_SETTLE_S = 0.04;   // 40 ms settled on floor to stamp footprint
export const MIN_STEP_TRAVEL_MM = 5; // minimum toe travel unless lift >= MIN_INPLACE_LIFT_MM
export const MIN_INPLACE_LIFT_MM = 8;
export const GOOD_LIFT_MM = 10;      // course clearance benchmark (M3/M5)
export const FALL_PELVIS_Z_M = 0.105;
export const FALL_UPRIGHT_COS = 0.57; // ~55 deg tilt from vertical

const RAD_TO_DEG = 180 / Math.PI;

export function normalizeConfig(config = {}) {
  const steps = Math.max(1, Math.min(12, Math.round(Number(config.steps) || DEFAULT_TRACK_CONFIG.steps)));
  const strideMm = Math.max(10, Math.min(100, Number(config.strideMm) || DEFAULT_TRACK_CONFIG.strideMm));
  const firstFoot = config.firstFoot === 'left' ? 'left' : 'right';
  return { steps, strideMm, firstFoot };
}

export function extractSoleState(geomXpos, geomXmat, geomSize, geomId) {
  const p = geomId * 3;
  const k = geomId * 9;
  const cx = geomXpos[p], cy = geomXpos[p + 1], cz = geomXpos[p + 2];
  const hx = geomSize[p], hy = geomSize[p + 1], hz = geomSize[p + 2];
  // MuJoCo stores 3x3 rotation matrix row-major: column 0 is sole +X (toe), column 2 is sole +Z (up).
  const xx = geomXmat[k], xy = geomXmat[k + 3], xz = geomXmat[k + 6];
  const yz = geomXmat[k + 7];
  const zx = geomXmat[k + 2], zy = geomXmat[k + 5], zz = geomXmat[k + 8];
  const toeX = cx + hx * xx - hz * zx;
  const toeY = cy + hx * xy - hz * zy;
  const toeZ = cz + hx * xz - hz * zz;
  const clearance = Math.max(0, cz - Math.abs(xz) * hx - Math.abs(yz) * hy - Math.abs(zz) * hz);
  const yaw = Math.atan2(xy, xx);
  return {
    center: { x: cx - hz * zx, y: cy - hz * zy, z: cz - hz * zz },
    toe: { x: toeX, y: toeY, z: toeZ },
    clearance,
    yaw,
    halfLength: hx,
    halfWidth: hy,
  };
}

export function extractPelvisPose(qpos) {
  const qw = qpos[3], qx = qpos[4], qy = qpos[5], qz = qpos[6];
  const r00 = 1 - 2 * (qy * qy + qz * qz);
  const r10 = 2 * (qx * qy + qw * qz);
  const upZ = 1 - 2 * (qx * qx + qy * qy);
  return { x: qpos[0], y: qpos[1], z: qpos[2], yaw: Math.atan2(r10, r00), upZ };
}

export function wrapAngleRad(angle) {
  let a = angle;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function worldToTrack(anchor, wx, wy) {
  const dx = wx - anchor.x;
  const dy = wy - anchor.y;
  const c = Math.cos(anchor.yaw);
  const s = Math.sin(anchor.yaw);
  return {
    forwardMm: (dx * c + dy * s) * 1000,
    lateralMm: (-dx * s + dy * c) * 1000,
  };
}

export function trackToWorld(anchor, forwardMm, lateralMm) {
  const f = forwardMm / 1000;
  const l = lateralMm / 1000;
  const c = Math.cos(anchor.yaw);
  const s = Math.sin(anchor.yaw);
  return {
    x: anchor.x + f * c - l * s,
    y: anchor.y + f * s + l * c,
  };
}

export function createAnchor(leftSole, rightSole, pelvisYaw = 0) {
  const x = (leftSole.toe.x + rightSole.toe.x) / 2;
  const y = (leftSole.toe.y + rightSole.toe.y) / 2;
  const c = Math.cos(pelvisYaw);
  const s = Math.sin(pelvisYaw);
  const leftLat = (-(leftSole.toe.x - x) * s + (leftSole.toe.y - y) * c) * 1000;
  const rightLat = (-(rightSole.toe.x - x) * s + (rightSole.toe.y - y) * c) * 1000;
  const halfLaneMm = Math.max(20, Math.abs(leftLat - rightLat) / 2);
  return {
    x,
    y,
    yaw: pelvisYaw,
    halfLaneMm,
    soleLengthMm: (leftSole.halfLength + rightSole.halfLength) * 1000,
    soleWidthMm: (leftSole.halfWidth + rightSole.halfWidth) * 1000,
  };
}

export function buildTargets(anchor, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  const targets = [];
  for (let i = 1; i <= config.steps; i++) {
    const isFirst = i % 2 === 1;
    const foot = isFirst ? config.firstFoot : (config.firstFoot === 'right' ? 'left' : 'right');
    const forwardMm = i * config.strideMm;
    const lateralMm = foot === 'left' ? anchor.halfLaneMm : -anchor.halfLaneMm;
    const world = trackToWorld(anchor, forwardMm, lateralMm);
    targets.push({
      index: i,
      foot,
      label: `${foot === 'left' ? 'L' : 'R'}${i}`,
      forwardMm,
      lateralMm,
      worldX: world.x,
      worldY: world.y,
    });
  }
  return targets;
}

export class M5Tracker {
  constructor(config = {}) {
    this.config = normalizeConfig(config);
    this.anchor = null;
    this.targets = [];
    this.resetState();
  }

  setConfig(config) {
    this.config = normalizeConfig({ ...this.config, ...config });
    if (this.anchor) {
      this.targets = buildTargets(this.anchor, this.config);
      this.resetState();
    }
  }

  resetState() {
    this.time = 0;
    this.footprints = [];
    this.stepResults = Array.from({ length: this.config.steps }, () => null);
    this.nextStepIndex = 0;
    this.fallen = false;
    this.fallenAtStep = null;
    this.fallReason = null;
    this.wrongFirstFoot = null;
    this.feet = {
      left: this.makeFootState(true),
      right: this.makeFootState(true),
    };
    this.live = null;
  }

  makeFootState(grounded) {
    return {
      grounded,
      hasGrounded: grounded,
      liftStartToe: null,
      peakLiftMm: 0,
      settleTime: 0,
    };
  }

  anchorFromPose(leftSole, rightSole, pelvis) {
    this.anchor = createAnchor(leftSole, rightSole, pelvis?.yaw ?? 0);
    this.targets = buildTargets(this.anchor, this.config);
    this.resetState();
    this.feet.left = this.makeFootState(leftSole.clearance <= LAND_EXIT_M);
    this.feet.right = this.makeFootState(rightSole.clearance <= LAND_EXIT_M);
    this.updateLive(leftSole, rightSole, pelvis);
    return this.snapshot();
  }

  updateLive(leftSole, rightSole, pelvis) {
    if (!this.anchor) return;
    const leftTrack = worldToTrack(this.anchor, leftSole.toe.x, leftSole.toe.y);
    const rightTrack = worldToTrack(this.anchor, rightSole.toe.x, rightSole.toe.y);
    const pelvisTrack = pelvis ? worldToTrack(this.anchor, pelvis.x, pelvis.y) : { forwardMm: 0, lateralMm: 0 };
    const yawDriftDeg = pelvis ? wrapAngleRad(pelvis.yaw - this.anchor.yaw) * RAD_TO_DEG : 0;
    this.live = {
      left: {
        ...leftTrack,
        liftMm: leftSole.clearance * 1000,
        grounded: this.feet.left.grounded,
        worldToe: leftSole.toe,
      },
      right: {
        ...rightTrack,
        liftMm: rightSole.clearance * 1000,
        grounded: this.feet.right.grounded,
        worldToe: rightSole.toe,
      },
      pelvisForwardMm: pelvisTrack.forwardMm,
      pelvisLateralMm: pelvisTrack.lateralMm,
      yawDriftDeg,
    };
  }

  update(dt, { left, right, pelvis, bodyFloorContact = false }) {
    if (!this.anchor) return null;
    this.time += dt;

    if (!this.fallen) {
      if (bodyFloorContact) {
        this.markFallen('Body touched floor');
      } else if (pelvis && pelvis.z < FALL_PELVIS_Z_M) {
        this.markFallen('Pelvis dropped');
      } else if (pelvis && pelvis.upZ < FALL_UPRIGHT_COS) {
        this.markFallen('Tilted over');
      }
    }

    if (!this.fallen) {
      this.updateFoot('left', left, dt);
      this.updateFoot('right', right, dt);
    }

    this.updateLive(left, right, pelvis);
    return this.snapshot();
  }

  markFallen(reason) {
    this.fallen = true;
    this.fallenAtStep = this.nextStepIndex;
    this.fallReason = reason;
  }

  updateFoot(side, sole, dt) {
    const state = this.feet[side];
    const liftMm = sole.clearance * 1000;

    if (state.grounded) {
      if (sole.clearance > LIFT_ENTER_M) {
        state.grounded = false;
        state.liftStartToe = { x: sole.toe.x, y: sole.toe.y };
        state.peakLiftMm = liftMm;
        state.settleTime = 0;
      }
      return;
    }

    // Foot is currently in the air.
    if (liftMm > state.peakLiftMm) state.peakLiftMm = liftMm;

    if (sole.clearance <= LAND_EXIT_M) {
      state.settleTime += dt;
      if (state.settleTime >= LAND_SETTLE_S) {
        const hadGrounded = state.hasGrounded;
        const startToe = state.liftStartToe;
        const peakLiftMm = state.peakLiftMm;
        state.grounded = true;
        state.hasGrounded = true;
        state.liftStartToe = null;
        state.peakLiftMm = 0;
        state.settleTime = 0;
        if (hadGrounded && startToe) {
          const travelMm = Math.hypot(sole.toe.x - startToe.x, sole.toe.y - startToe.y) * 1000;
          if (travelMm >= MIN_STEP_TRAVEL_MM || peakLiftMm >= MIN_INPLACE_LIFT_MM) {
            this.recordLanding(side, sole, peakLiftMm, travelMm);
          }
        }
      }
    } else {
      state.settleTime = 0;
    }
  }

  recordLanding(side, sole, peakLiftMm, travelMm) {
    const pos = worldToTrack(this.anchor, sole.toe.x, sole.toe.y);
    const yawDeg = wrapAngleRad(sole.yaw - this.anchor.yaw) * RAD_TO_DEG;
    const expected = this.targets[this.nextStepIndex] ?? null;

    let matched = false;
    let targetIndex = null;
    let dxMm = null;
    let dyMm = null;
    let errorMm = null;
    let note = null;

    if (expected) {
      if (expected.foot === side) {
        matched = true;
        targetIndex = expected.index;
        dxMm = pos.forwardMm - expected.forwardMm;
        dyMm = pos.lateralMm - expected.lateralMm;
        errorMm = Math.hypot(dxMm, dyMm);
      } else {
        note = `Expected ${expected.foot}`;
        if (this.nextStepIndex === 0 && !this.wrongFirstFoot) {
          this.wrongFirstFoot = side;
        }
      }
    } else {
      note = 'Extra step';
    }

    const record = {
      id: this.footprints.length + 1,
      time: this.time,
      foot: side,
      matched,
      targetIndex,
      forwardMm: pos.forwardMm,
      lateralMm: pos.lateralMm,
      worldToeX: sole.toe.x,
      worldToeY: sole.toe.y,
      worldYaw: sole.yaw,
      yawDeg,
      peakLiftMm,
      travelMm,
      lowLift: peakLiftMm < GOOD_LIFT_MM,
      dxMm,
      dyMm,
      errorMm,
      note,
    };

    this.footprints.push(record);
    if (matched) {
      this.stepResults[this.nextStepIndex] = record;
      this.nextStepIndex += 1;
    }
  }

  snapshot() {
    const completed = this.nextStepIndex;
    const scored = this.stepResults.filter(Boolean);
    const meanErrorMm = scored.length
      ? scored.reduce((sum, item) => sum + item.errorMm, 0) / scored.length
      : null;
    const minLiftMm = scored.length
      ? Math.min(...scored.map(item => item.peakLiftMm))
      : null;
    const status = this.fallen
      ? 'fallen'
      : completed >= this.config.steps
        ? 'complete'
        : completed > 0 || this.footprints.length > 0
          ? 'walking'
          : 'ready';
    return {
      config: { ...this.config },
      anchor: this.anchor ? { ...this.anchor } : null,
      targets: this.targets,
      stepResults: this.stepResults.slice(),
      footprints: this.footprints.slice(),
      completed,
      totalSteps: this.config.steps,
      meanErrorMm,
      minLiftMm,
      fallen: this.fallen,
      fallenAtStep: this.fallenAtStep,
      fallReason: this.fallReason,
      wrongFirstFoot: this.wrongFirstFoot,
      status,
      live: this.live,
    };
  }
}
