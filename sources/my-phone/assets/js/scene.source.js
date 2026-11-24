import {
  AmbientLight, DirectionalLight, Euler, Group, NeutralToneMapping, OrthographicCamera, PMREMGenerator,
  Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makePhone } from './phone-model.js';

const neutral = [0, 0, 0, 0, 0, 0];
const origins = [[0, 0, 0], [0, 0, 0], [0, 1.73, 0], [0, -.677, 0], [-.643, 1.854, -.006]];

// Unreleased parts ride on a shared carrier in the same alignment. The frame
// separates from this carrier in chapter two. No transform accumulates over time.
const poses = [
  { angles: [.095, -.445, -.215], center: [.09, .085], width: 3.88, screen: neutral, frame: neutral, board: null, cell: null, camera: null },
  { angles: [.082, -.523, -.166], center: [.23, .102], width: 5.96, screen: [-1.42, .155, .85, .015, .11, -.046], frame: [.72, -.16, -.28, .01, .09, .07], board: null, cell: null, camera: null },
  { angles: [.098, -.585, -.142], center: [.16, .04], width: 8.33, screen: [-2.22, .195, 1.02, .021, .195, -.05], frame: [2.02, -.245, -.865, -.035, .185, .074], carrier: [.38, -.015, .23, .025, .20, .055], board: null, cell: null, camera: null },
  { angles: [.097, -.61, -.139], center: [.19, -.015], width: 8.8, screen: [-2.67, .145, 1.09, .025, .208, -.055], frame: [2.18, -.265, -.947, -.049, .175, .07], carrier: [.58, -.02, .24, .03, .20, .045], board: [-.43, .87, .92, .075, .265, .032], cell: null, camera: null },
  { angles: [.102, -.624, -.13], center: [.22, -.02], width: 9.28, screen: [-3.03, .14, 1.17, .026, .24, -.062], frame: [2.28, -.226, -1.015, -.051, .16, .069], carrier: [.91, .045, .29, .043, .19, .055], board: [-.56, .89, 1, .071, .232, .019], cell: [-.34, -.43, .82, .052, .263, .029], camera: null },
  { angles: [.106, -.634, -.122], center: [.20, -.025], width: 9.75, screen: [-3.41, .142, 1.24, .032, .25, -.062], frame: [2.382, -.194, -1.097, -.056, .15, .065], carrier: [1.01, .07, .31, .05, .19, .055], board: [-.58, .96, 1.02, .075, .244, .02], cell: [-.42, -.39, .82, .064, .226, .017], camera: [2.00, 1.03, .67, .083, .236, .17] },
];

// Loose local bounds for the five models leave room for their bevels and tabs.
const corners = [
  [1.319, -2.75, 2.75, .04, .195], [1.353, -2.76, 2.76, -.26, .135], [1.115, -.66, .785, -.07, .131],
  [1.11, -1.72, 1.86, -.1, .10], [.68, -.68, .68, -.28, .16],
].map(([half, bottom, top, back, front]) =>
  [-half, half].flatMap(x => [bottom, top].flatMap(y => [back, front].map(z => new Vector3(x, y, z)))));

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const picks = ['screen', 'frame', 'board', 'cell', 'camera'];

// A small ease at the ends of each segment; most of the travel is linear.
function constantTravel(t) {
  const tip = .11;
  if (t < tip) return t * t / (2 * tip * (1 - tip));
  if (t > 1 - tip) return 1 - (1 - t) ** 2 / (2 * tip * (1 - tip));
  return (t - tip / 2) / (1 - tip);
}

window.NewPressMyPhoneScene = (canvas, stage) => {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance' });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = .98;

  const scene = new Scene();
  const lens = new OrthographicCamera(-5, 5, 4, -4, .1, 50);
  lens.position.z = 17;
  let softbox;
  function restoreLighting() {
    const generator = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    softbox?.dispose();
    softbox = generator.fromScene(room, .06, .1, 90, { size: 128 });
    scene.environment = softbox.texture;
    room.dispose();
    generator.dispose();
  }
  restoreLighting();
  scene.environmentIntensity = .73;
  const key = new DirectionalLight(0xf5f9ff, 2.3);
  key.position.set(-3, 6, 7);
  const rim = new DirectionalLight(0xabcaff, 2.15);
  rim.position.set(4, 1, -3);
  const fill = new DirectionalLight(0xd5e6fb, .65);
  fill.position.set(1, -4, 5);
  scene.add(key, rim, fill, new AmbientLight(0xdde9fa, .62));

  const rig = new Group();
  const parts = makePhone(Math.min(renderer.capabilities.getMaxAnisotropy(), 8));
  rig.add(...parts);
  scene.add(rig);

  const angle = new Euler(), firstPosition = new Vector3(), lastPosition = new Vector3();
  const firstTurn = new Quaternion(), lastTurn = new Quaternion();
  const carrier = new Group();
  const projection = new Vector3();
  const leader = stage.querySelector('[data-leaders]');
  const leaderPaths = [...leader.querySelectorAll('path')];
  const leaderDots = [...leader.querySelectorAll('circle')];
  const notes = [...stage.querySelectorAll('[data-note]')];
  let width = 1, height = 1, noteOffsets;

  function resize(w, h) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    const budget = Math.sqrt(1750000 / (width * height));
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1.2), 1.75, budget));
    renderer.setSize(width, height, false);
    noteOffsets = null;
  }

  function fromPose(pose, origin, position, rotation) {
    position.set(...origin);
    if (!pose) {
      rotation.copy(carrier.quaternion);
      position.applyQuaternion(rotation).add(carrier.position);
      return;
    }
    position.x += pose[0]; position.y += pose[1]; position.z += pose[2];
    rotation.setFromEuler(angle.set(pose[3], pose[4], pose[5]));
  }

  function interpolate(writeTo, origin, a, b, t) {
    fromPose(a, origin, firstPosition, firstTurn);
    fromPose(b, origin, lastPosition, lastTurn);
    writeTo.position.lerpVectors(firstPosition, lastPosition, t);
    writeTo.quaternion.slerpQuaternions(firstTurn, lastTurn, t);
  }

  function draw(progress, step) {
    const index = Math.min(Math.floor(progress), poses.length - 2);
    const t = constantTravel(progress - index);
    const a = poses[index], b = poses[index + 1];
    rig.rotation.set(...a.angles.map((value, axis) => lerp(value, b.angles[axis], t)));
    rig.position.set(lerp(a.center[0], b.center[0], t), lerp(a.center[1], b.center[1], t), 0);

    interpolate(carrier, origins[1], a.carrier ?? a.frame, b.carrier ?? b.frame, t);
    parts.forEach((part, i) => interpolate(part, origins[i], a[picks[i]], b[picks[i]], t));
    rig.updateMatrixWorld(true);

    const aspect = width / height;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    parts.forEach((part, i) => corners[i].forEach(point => {
      projection.copy(point).applyMatrix4(part.matrixWorld);
      minX = Math.min(minX, projection.x); maxX = Math.max(maxX, projection.x);
      minY = Math.min(minY, projection.y); maxY = Math.max(maxY, projection.y);
    }));
    const padX = .29, padY = .27;
    const vertical = Math.max(6.5, maxY - minY + 2 * padY, (maxX - minX + 2 * padX) / aspect, lerp(a.width, b.width, t) / aspect) / 2;
    lens.position.x = clamp(0, maxX - vertical * aspect + padX, minX + vertical * aspect - padX);
    lens.position.y = clamp(0, maxY - vertical + padY, minY + vertical - padY);
    lens.top = vertical; lens.bottom = -vertical; lens.left = -vertical * aspect; lens.right = vertical * aspect;
    lens.updateProjectionMatrix();
    renderer.render(scene, lens);

    // Technical leaders are projected live against the actual assembled model.
    const annotated = step === 0 && width >= 492 && height > 345;
    stage.toggleAttribute('data-annotated', annotated);
    if (!annotated) return;
    if (!noteOffsets) {
      const svgBox = leader.getBoundingClientRect();
      noteOffsets = notes.map((note, i) => {
        const box = note.getBoundingClientRect();
        return { x: (i === 0 ? box.right + 9 : box.left - 9) - svgBox.left, y: box.top - svgBox.top + box.height * .52 };
      });
      leader.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    }
    [[parts[1], -1.27, -1.49, .004], [parts[0], 1.194, 1.51, .177]].forEach(([part, x, y, z], i) => {
      part.localToWorld(projection.set(x, y, z)).project(lens);
      const endX = (projection.x + 1) * .5 * width;
      const endY = (1 - projection.y) * .5 * height;
      const start = noteOffsets[i];
      const bend = lerp(start.x, endX, .58);
      const elbow = bend + (i === 0 ? 1 : -1) * clamp(Math.abs(endY - start.y) * .66, 0, Math.abs(endX - bend));
      leaderPaths[i].setAttribute('d', 'M' + start.x + ' ' + start.y + 'H' + bend + 'L' + elbow + ' ' + endY + 'H' + endX);
      leaderDots[i].setAttribute('cx', endX);
      leaderDots[i].setAttribute('cy', endY);
    });
  }

  return { resize, draw, restoreLighting };
};
