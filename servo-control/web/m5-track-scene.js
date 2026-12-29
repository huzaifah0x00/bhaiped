import * as THREE from 'three';

const PX_PER_MM = 4;

function drawTrackCanvas(snapshot) {
  const { anchor, targets, stepResults, config } = snapshot;
  const minX = -130;
  const maxX = config.steps * config.strideMm + 85;
  const halfW = Math.max(125, anchor.halfLaneMm + anchor.soleWidthMm / 2 + 42);
  const widthMm = maxX - minX;
  const heightMm = halfW * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthMm * PX_PER_MM);
  canvas.height = Math.round(heightMm * PX_PER_MM);
  const ctx = canvas.getContext('2d');

  const px = fwdMm => (fwdMm - minX) * PX_PER_MM;
  const py = latMm => (halfW - latMm) * PX_PER_MM;
  const mm = v => v * PX_PER_MM;

  // Paper background
  ctx.fillStyle = 'rgba(251, 253, 251, 0.94)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 10 mm grid (1 cm graph paper)
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#dce6e1';
  const startGridX = Math.ceil(minX / 10) * 10;
  for (let x = startGridX; x <= maxX; x += 10) {
    ctx.beginPath();
    ctx.moveTo(px(x), 0);
    ctx.lineTo(px(x), canvas.height);
    ctx.stroke();
  }
  const startGridY = Math.ceil(-halfW / 10) * 10;
  for (let y = startGridY; y <= halfW; y += 10) {
    ctx.beginPath();
    ctx.moveTo(0, py(y));
    ctx.lineTo(canvas.width, py(y));
    ctx.stroke();
  }

  // Stride guide lines & forward labels
  ctx.font = `600 ${mm(6.5)}px ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= config.steps; i++) {
    const xMm = i * config.strideMm;
    const x = px(xMm);
    ctx.save();
    ctx.strokeStyle = i === 0 ? '#006f66' : '#b4c7be';
    ctx.lineWidth = i === 0 ? 3 : 1.8;
    if (i > 0) ctx.setLineDash([mm(2.5), mm(2.5)]);
    ctx.beginPath();
    ctx.moveTo(x, py(halfW - 10));
    ctx.lineTo(x, py(-halfW + 18));
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = i === 0 ? '#006f66' : '#587066';
    ctx.fillText(`${xMm}`, x, py(-halfW + 9));
  }

  // Forward direction hint
  ctx.fillStyle = '#587066';
  ctx.font = `700 ${mm(5.5)}px system-ui, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText('FORWARD (mm) →', px(maxX - 8), py(halfW - 8));

  // Lane centerlines (L = +halfLaneMm, R = -halfLaneMm)
  for (const [label, lat] of [['L', anchor.halfLaneMm], ['R', -anchor.halfLaneMm]]) {
    const y = py(lat);
    ctx.save();
    ctx.strokeStyle = '#92aba2';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([mm(4), mm(3.5)]);
    ctx.beginPath();
    ctx.moveTo(px(-115), y);
    ctx.lineTo(px(maxX - 10), y);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#385649';
    ctx.font = `700 ${mm(8)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px(-121), y);

    // Start foot outline behind 0 mm
    const len = mm(anchor.soleLengthMm);
    const wid = mm(anchor.soleWidthMm);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 111, 102, 0.06)';
    ctx.strokeStyle = 'rgba(0, 111, 102, 0.35)';
    ctx.lineWidth = 2;
    ctx.fillRect(px(0) - len, y - wid / 2, len, wid);
    ctx.strokeRect(px(0) - len, y - wid / 2, len, wid);
    ctx.restore();
  }

  // Target footprints
  const soleL = mm(anchor.soleLengthMm);
  const soleW = mm(anchor.soleWidthMm);
  targets.forEach((t, i) => {
    const result = stepResults[i];
    const hit = Boolean(result);
    const lowLift = Boolean(result?.lowLift);
    const tx = px(t.forwardMm);
    const ty = py(t.lateralMm);

    const stroke = hit ? (lowLift ? '#c77710' : '#006f66') : '#2855a7';
    const fill = hit ? (lowLift ? 'rgba(217, 119, 6, 0.11)' : 'rgba(0, 111, 102, 0.13)') : 'rgba(40, 85, 167, 0.05)';

    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = hit ? 2.8 : 2.2;
    if (!hit) ctx.setLineDash([mm(3.5), mm(2.5)]);
    ctx.fillRect(tx - soleL, ty - soleW / 2, soleL, soleW);
    ctx.strokeRect(tx - soleL, ty - soleW / 2, soleL, soleW);
    ctx.restore();

    // Target toe crosshair & ring
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(tx, ty, mm(3.2), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Step label near the toe inside target box
    ctx.fillStyle = stroke;
    ctx.font = `700 ${mm(7.5)}px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.label, tx - mm(7), ty);
  });

  // Outer paper border
  ctx.strokeStyle = '#b9c9c0';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, canvas.width - 3, canvas.height - 3);

  return { canvas, widthM: widthMm / 1000, heightM: heightMm / 1000, centerForwardM: (minX + maxX) / 2000 };
}

function makeFootprintStamp(fp, soleLengthM, soleWidthM, target) {
  const group = new THREE.Group();
  const color = !fp.matched
    ? '#c2410c'
    : fp.lowLift || fp.errorMm > 10
      ? '#d97706'
      : '#0f766e';

  // Oriented sole outline shifted so its front center is at the toe point
  const rect = new THREE.Group();
  rect.position.set(fp.worldToeX, fp.worldToeY, 0.0014);
  rect.rotation.z = fp.worldYaw;

  const fillMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(soleLengthM, soleWidthM),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  fillMesh.position.x = -soleLengthM / 2;
  rect.add(fillMesh);

  const edges = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -soleWidthM / 2, 0.0002),
      new THREE.Vector3(0, soleWidthM / 2, 0.0002),
      new THREE.Vector3(-soleLengthM, soleWidthM / 2, 0.0002),
      new THREE.Vector3(-soleLengthM, -soleWidthM / 2, 0.0002),
    ]),
    new THREE.LineBasicMaterial({ color }),
  );
  rect.add(edges);
  group.add(rect);

  // Actual toe marker dot
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0042, 20),
    new THREE.MeshBasicMaterial({ color: fp.matched ? '#e15b21' : '#b91c1c', depthWrite: false }),
  );
  dot.position.set(fp.worldToeX, fp.worldToeY, 0.0022);
  group.add(dot);

  // Error vector connecting target toe to actual toe
  if (target) {
    const errLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(target.worldX, target.worldY, 0.0025),
        new THREE.Vector3(fp.worldToeX, fp.worldToeY, 0.0025),
      ]),
      new THREE.LineBasicMaterial({ color: '#c2410c' }),
    );
    group.add(errLine);
  }
  return group;
}

function makeLiveToeMarker(color) {
  const group = new THREE.Group();
  const floorDot = new THREE.Mesh(
    new THREE.RingGeometry(0.0028, 0.0048, 20),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthWrite: false }),
  );
  floorDot.position.z = 0.0019;

  const airDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.0036, 14, 10),
    new THREE.MeshBasicMaterial({ color, depthTest: false }),
  );
  airDot.renderOrder = 4;

  const dropGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const dropLine = new THREE.Line(
    dropGeo,
    new THREE.LineDashedMaterial({ color, dashSize: 0.003, gapSize: 0.0025 }),
  );

  group.add(floorDot, airDot, dropLine);
  return { group, floorDot, airDot, dropLine };
}

function disposeGroup(group) {
  group.traverse(obj => {
    obj.geometry?.dispose();
    if (Array.isArray(obj.material)) obj.material.forEach(m => { m.map?.dispose(); m.dispose(); });
    else if (obj.material) { obj.material.map?.dispose(); obj.material.dispose(); }
  });
  group.clear();
}

export class M5TrackScene {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;

    this.matAnchor = new THREE.Group();
    this.matMesh = null;
    this.stampGroup = new THREE.Group();
    this.leftMarker = makeLiveToeMarker('#0d8a7e');
    this.rightMarker = makeLiveToeMarker('#d96b27');

    this.group.add(this.matAnchor, this.stampGroup, this.leftMarker.group, this.rightMarker.group);
    this.lastMatKey = null;
    this.lastStampCount = -1;
  }

  setVisible(visible) {
    this.group.visible = Boolean(visible);
  }

  update(snapshot) {
    if (!snapshot?.anchor) {
      this.matAnchor.visible = false;
      this.stampGroup.visible = false;
      this.leftMarker.group.visible = false;
      this.rightMarker.group.visible = false;
      return;
    }

    this.matAnchor.visible = true;
    this.stampGroup.visible = true;
    this.leftMarker.group.visible = true;
    this.rightMarker.group.visible = true;

    const { anchor, config, stepResults, footprints, targets, live } = snapshot;
    const hitMask = stepResults.map(r => (r ? (r.lowLift ? 'l' : 'h') : '.')).join('');
    const matKey = `${anchor.x.toFixed(4)},${anchor.y.toFixed(4)},${anchor.yaw.toFixed(4)},${config.steps},${config.strideMm},${config.firstFoot},${hitMask}`;

    if (matKey !== this.lastMatKey) {
      this.rebuildMat(snapshot);
      this.lastMatKey = matKey;
    }

    const stampKey = `${matKey}:${footprints.length}`;
    if (stampKey !== this.lastStampKey) {
      this.rebuildStamps(snapshot, targets);
      this.lastStampKey = stampKey;
    }

    if (live) {
      this.updateLiveMarker(this.leftMarker, live.left);
      this.updateLiveMarker(this.rightMarker, live.right);
    }
  }

  rebuildMat(snapshot) {
    disposeGroup(this.matAnchor);
    const { anchor } = snapshot;
    const { canvas, widthM, heightM, centerForwardM } = drawTrackCanvas(snapshot);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM, heightM),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    mesh.position.set(centerForwardM, 0, 0);
    this.matAnchor.position.set(anchor.x, anchor.y, 0.0005);
    this.matAnchor.rotation.set(0, 0, anchor.yaw);
    this.matAnchor.add(mesh);
    this.matMesh = mesh;
  }

  rebuildStamps(snapshot, targets) {
    disposeGroup(this.stampGroup);
    const soleL = snapshot.anchor.soleLengthMm / 1000;
    const soleW = snapshot.anchor.soleWidthMm / 1000;
    for (const fp of snapshot.footprints) {
      const target = fp.targetIndex ? targets[fp.targetIndex - 1] : null;
      this.stampGroup.add(makeFootprintStamp(fp, soleL, soleW, target));
    }
  }

  updateLiveMarker(marker, foot) {
    const { x, y, z } = foot.worldToe;
    marker.floorDot.position.set(x, y, 0.0019);
    marker.airDot.position.set(x, y, Math.max(0.003, z));
    const lifted = foot.liftMm > 1.5;
    marker.dropLine.visible = lifted;
    if (lifted) {
      const attr = marker.dropLine.geometry.attributes.position;
      attr.setXYZ(0, x, y, 0.002);
      attr.setXYZ(1, x, y, Math.max(0.003, z));
      attr.needsUpdate = true;
      marker.dropLine.computeLineDistances();
    }
  }
}
