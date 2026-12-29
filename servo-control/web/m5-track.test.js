import test from 'node:test';
import assert from 'node:assert/strict';
import {
  M5Tracker,
  buildTargets,
  createAnchor,
  extractPelvisPose,
  extractSoleState,
  trackToWorld,
  worldToTrack,
} from './m5-track.js';

function makeSole(toeX, toeY, clearance = 0, yaw = 0) {
  const hx = 0.055, hy = 0.03, hz = 0.0015;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const cx = toeX - hx * c;
  const cy = toeY - hx * s;
  const cz = clearance + hz;
  return extractSoleState(
    [cx, cy, cz],
    [c, -s, 0, s, c, 0, 0, 0, 1],
    [hx, hy, hz],
    0,
  );
}

function makePelvis(x = 0, y = 0, z = 0.19, yaw = 0, roll = 0) {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
  const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
  // q = q_yaw * q_roll
  const qw = cy * cr;
  const qx = cy * sr;
  const qy = sy * sr;
  const qz = sy * cr;
  return extractPelvisPose([x, y, z, qw, qx, qy, qz]);
}

function stepFoot(tracker, side, leftPos, rightPos, { liftM = 0.015, pelvis = makePelvis() } = {}) {
  // Lift foot for 0.1s, move to target, then settle on floor for 0.06s.
  const dt = 0.02;
  const startL = leftPos.from ?? leftPos;
  const endL = leftPos.to ?? leftPos;
  const startR = rightPos.from ?? rightPos;
  const endR = rightPos.to ?? rightPos;

  for (let i = 1; i <= 5; i++) {
    const u = i / 5;
    const lx = startL.x + (endL.x - startL.x) * u;
    const ly = startL.y + (endL.y - startL.y) * u;
    const rx = startR.x + (endR.x - startR.x) * u;
    const ry = startR.y + (endR.y - startR.y) * u;
    const cl = side === 'left' ? liftM * Math.sin(Math.PI * (u * 0.8 + 0.1)) : 0;
    const cr = side === 'right' ? liftM * Math.sin(Math.PI * (u * 0.8 + 0.1)) : 0;
    tracker.update(dt, {
      left: makeSole(lx, ly, cl),
      right: makeSole(rx, ry, cr),
      pelvis,
    });
  }
  for (let i = 0; i < 4; i++) {
    tracker.update(dt, {
      left: makeSole(endL.x, endL.y, 0),
      right: makeSole(endR.x, endR.y, 0),
      pelvis,
    });
  }
}

test('extractSoleState computes toe position and clearance accurately', () => {
  const sole = makeSole(0.03, -0.044, 0.012, 0);
  assert.ok(Math.abs(sole.toe.x - 0.03) < 1e-6);
  assert.ok(Math.abs(sole.toe.y - (-0.044)) < 1e-6);
  assert.ok(Math.abs(sole.clearance - 0.012) < 1e-6);
});

test('track targets alternate feet with exact 30 mm stride and round-trip transforms', () => {
  const left = makeSole(0.029, 0.034, 0);
  const right = makeSole(0.031, -0.044, 0);
  const anchor = createAnchor(left, right, 0);
  const targets = buildTargets(anchor, { steps: 6, strideMm: 30, firstFoot: 'right' });

  assert.equal(targets.length, 6);
  assert.deepEqual(targets.map(t => t.label), ['R1', 'L2', 'R3', 'L4', 'R5', 'L6']);
  assert.deepEqual(targets.map(t => t.forwardMm), [30, 60, 90, 120, 150, 180]);
  assert.ok(Math.abs(anchor.halfLaneMm - 39) < 0.2);

  const rotatedAnchor = { ...anchor, yaw: 0.25 };
  for (const t of buildTargets(rotatedAnchor, { steps: 6, strideMm: 30, firstFoot: 'right' })) {
    const world = trackToWorld(rotatedAnchor, t.forwardMm, t.lateralMm);
    const back = worldToTrack(rotatedAnchor, world.x, world.y);
    assert.ok(Math.abs(back.forwardMm - t.forwardMm) < 1e-6);
    assert.ok(Math.abs(back.lateralMm - t.lateralMm) < 1e-6);
  }
});

test('tracker scores a 6-step walk with Euclidean errors and peak lift', () => {
  const tracker = new M5Tracker({ steps: 6, strideMm: 30, firstFoot: 'right' });
  const leftStart = { x: 0.03, y: 0.039 };
  const rightStart = { x: 0.03, y: -0.039 };
  tracker.anchorFromPose(makeSole(leftStart.x, leftStart.y), makeSole(rightStart.x, rightStart.y), makePelvis());

  let leftCur = { ...leftStart };
  let rightCur = { ...rightStart };
  // Step 1 (R1): miss by +3 mm forward, +4 mm left => exact 5.0 mm error
  const r1 = { x: rightStart.x + 0.033, y: rightStart.y + 0.004 };
  stepFoot(tracker, 'right', leftCur, { from: rightCur, to: r1 }, { liftM: 0.015 });
  rightCur = r1;

  // Steps 2..6 land accurately on their targets
  const exactMisses = [
    { side: 'left', x: leftStart.x + 0.06, y: leftStart.y },
    { side: 'right', x: rightStart.x + 0.09, y: rightStart.y },
    { side: 'left', x: leftStart.x + 0.12, y: leftStart.y },
    { side: 'right', x: rightStart.x + 0.15, y: rightStart.y },
    { side: 'left', x: leftStart.x + 0.18, y: leftStart.y },
  ];
  for (const step of exactMisses) {
    if (step.side === 'left') {
      const next = { x: step.x, y: step.y };
      stepFoot(tracker, 'left', { from: leftCur, to: next }, rightCur, { liftM: 0.014 });
      leftCur = next;
    } else {
      const next = { x: step.x, y: step.y };
      stepFoot(tracker, 'right', leftCur, { from: rightCur, to: next }, { liftM: 0.014 });
      rightCur = next;
    }
  }

  const snap = tracker.snapshot();
  assert.equal(snap.status, 'complete');
  assert.equal(snap.completed, 6);
  assert.equal(snap.fallen, false);
  assert.ok(Math.abs(snap.stepResults[0].errorMm - 5) < 0.05);
  assert.ok(Math.abs(snap.stepResults[0].dxMm - 3) < 0.05);
  assert.ok(Math.abs(snap.stepResults[0].dyMm - 4) < 0.05);
  assert.ok(snap.stepResults[0].peakLiftMm > 13);
  assert.equal(snap.stepResults[0].lowLift, false);
  // Mean of [5, 0, 0, 0, 0, 0] = 5/6 mm
  assert.ok(Math.abs(snap.meanErrorMm - (5 / 6)) < 0.05);
});

test('wrong first foot is flagged instead of scoring against the opposite lane', () => {
  const tracker = new M5Tracker({ steps: 6, strideMm: 30, firstFoot: 'right' });
  const leftStart = { x: 0.03, y: 0.039 };
  const rightStart = { x: 0.03, y: -0.039 };
  tracker.anchorFromPose(makeSole(leftStart.x, leftStart.y), makeSole(rightStart.x, rightStart.y), makePelvis());

  stepFoot(tracker, 'left', { from: leftStart, to: { x: 0.06, y: 0.039 } }, rightStart);
  const snap = tracker.snapshot();
  assert.equal(snap.completed, 0);
  assert.equal(snap.wrongFirstFoot, 'left');
  assert.equal(snap.footprints.length, 1);
  assert.equal(snap.footprints[0].matched, false);
});

test('fall detection freezes completed step count and ignores post-fall touches', () => {
  const tracker = new M5Tracker({ steps: 6, strideMm: 30, firstFoot: 'right' });
  const leftStart = { x: 0.03, y: 0.039 };
  const rightStart = { x: 0.03, y: -0.039 };
  tracker.anchorFromPose(makeSole(leftStart.x, leftStart.y), makeSole(rightStart.x, rightStart.y), makePelvis());

  const r1 = { x: 0.06, y: -0.039 };
  stepFoot(tracker, 'right', leftStart, { from: rightStart, to: r1 });
  assert.equal(tracker.snapshot().completed, 1);

  // Tip over > 60 degrees
  tracker.update(0.02, {
    left: makeSole(leftStart.x, leftStart.y, 0.02),
    right: makeSole(r1.x, r1.y, 0),
    pelvis: makePelvis(0.02, 0, 0.14, 0, 1.2),
  });
  const fallenSnap = tracker.snapshot();
  assert.equal(fallenSnap.fallen, true);
  assert.equal(fallenSnap.status, 'fallen');
  assert.equal(fallenSnap.fallenAtStep, 1);

  // Any subsequent foot motion should not increment completed steps
  stepFoot(tracker, 'left', { from: leftStart, to: { x: 0.09, y: 0.039 } }, r1);
  assert.equal(tracker.snapshot().completed, 1);
});

test('shallow lift below 10 mm still logs a step with lowLift warning, micro-jiggle is ignored', () => {
  const tracker = new M5Tracker({ steps: 6, strideMm: 30, firstFoot: 'right' });
  const leftStart = { x: 0.03, y: 0.039 };
  const rightStart = { x: 0.03, y: -0.039 };
  tracker.anchorFromPose(makeSole(leftStart.x, leftStart.y), makeSole(rightStart.x, rightStart.y), makePelvis());

  // 2 mm vibration is below lift threshold -> ignored
  stepFoot(tracker, 'right', leftStart, { from: rightStart, to: { x: 0.032, y: -0.039 } }, { liftM: 0.002 });
  assert.equal(tracker.snapshot().completed, 0);

  // 6 mm lift with 30 mm forward advance -> recorded with lowLift flag
  stepFoot(tracker, 'right', leftStart, { from: rightStart, to: { x: 0.06, y: -0.039 } }, { liftM: 0.006 });
  const snap = tracker.snapshot();
  assert.equal(snap.completed, 1);
  assert.equal(snap.stepResults[0].lowLift, true);
});
