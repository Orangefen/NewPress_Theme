import {
  BoxGeometry, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Path,
  RingGeometry, Shape, ShapeGeometry,
} from 'three';
import { boardArt, cellArt, chassisArt, lensArt, screenArt, texture } from './phone-art.js';

const W = 2.56;
const H = 5.44;
const R = .29;
const standard = (color, metalness, roughness) => new MeshStandardMaterial({ color, metalness, roughness });

function rounded(w, h, r, shape = new Shape()) {
  const x = w / 2, y = h / 2;
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y); shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r); shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y); shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r); shape.quadraticCurveTo(-x, -y, -x + r, -y);
  shape.closePath();
  return shape;
}

function polygon(points) {
  const shape = new Shape();
  shape.moveTo(...points[0]);
  points.slice(1).forEach(point => shape.lineTo(...point));
  shape.closePath();
  return shape;
}

function solid(shape, depth, bevel, material) {
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 16 });
  geometry.translate(0, 0, -depth / 2);
  return new Mesh(geometry, material);
}

function contour(w, h, r, rim) {
  const shape = rounded(w, h, r);
  shape.holes.push(rounded(w - 2 * rim, h - 2 * rim, r - rim * .48, new Path()));
  return shape;
}

function face(shape, material) {
  const geometry = new ShapeGeometry(shape, 24);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - min.x) / (max.x - min.x), (pos.getY(i) - min.y) / (max.y - min.y));
  return new Mesh(geometry, material);
}

function put(group, item, x = 0, y = 0, z = 0) {
  item.position.set(x, y, z);
  group.add(item);
  return item;
}

function block(group, w, h, d, r, bevel, material, x, y, z) {
  return put(group, solid(rounded(w, h, r), d, bevel, material), x, y, z);
}

function cylinder(group, radius, depth, material, x, y, z, segments = 36) {
  const mesh = put(group, new Mesh(new CylinderGeometry(radius, radius, depth, segments), material), x, y, z);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function circle(group, radius, material, x, y, z) {
  return put(group, new Mesh(new CircleGeometry(radius, 44), material), x, y, z);
}

function ring(group, inner, outer, material, x, y, z) {
  return put(group, new Mesh(new RingGeometry(inner, outer, 48), material), x, y, z);
}

function instances(group, geometry, material, points) {
  const mesh = new InstancedMesh(geometry, material, points.length);
  const position = new Object3D();
  points.forEach(([x, y, z], i) => {
    position.position.set(x, y, z);
    position.updateMatrix();
    mesh.setMatrixAt(i, position.matrix);
  });
  group.add(mesh);
}

function screws(group, points, dark, silver) {
  const cap = new CylinderGeometry(.061, .061, .021, 16);
  cap.rotateX(Math.PI / 2);
  instances(group, cap, dark, points);
  const cross = new BoxGeometry(.063, .009, .003);
  instances(group, cross, silver, points.map(([x, y, z]) => [x, y, z + .012]));
  const vertical = new BoxGeometry(.009, .063, .003);
  instances(group, vertical, silver, points.map(([x, y, z]) => [x, y, z + .013]));
}

function displayParts(m, anisotropy) {
  const group = new Group();
  block(group, W - .013, H - .01, .063, R, .024, [m.bezel, m.edge], 0, 0, .118);
  block(group, W - .074, H - .069, .015, R - .033, .007, m.black, 0, 0, .159);
  const wallpaper = screenArt();
  wallpaper.anisotropy = anisotropy;
  const aperture = rounded(W - .129, H - .142, R - .071);
  put(group, face(aperture, new MeshBasicMaterial({ map: wallpaper, toneMapped: false })), 0, 0, .174);
  const glass = new MeshPhysicalMaterial({ color: 0xb9d9ff, metalness: .65, roughness: .2, transparent: true, opacity: .12, depthWrite: false, envMapIntensity: 1.35 });
  const overlay = put(group, face(aperture, glass), 0, 0, .175);
  overlay.renderOrder = 2;
  circle(group, .084, m.bezel, 0, 2.465, .178).renderOrder = 3;
  circle(group, .066, new MeshBasicMaterial({ color: 0x050c19, toneMapped: false }), 0, 2.465, .18).renderOrder = 3;
  circle(group, .032, m.optics, .005, 2.464, .181).renderOrder = 3;
  circle(group, .009, m.spark, .019, 2.476, .182).renderOrder = 3;
  const cue = new MeshBasicMaterial({ color: 0xddeaff, transparent: true, opacity: .62, depthWrite: false });
  put(group, face(rounded(.49, .025, .012), cue), 0, -2.52, .177).renderOrder = 3;
  block(group, 1.99, 4.08, .012, .1, .004, m.dark, 0, -.18, .071);
  block(group, .52, .37, .013, .042, .004, m.gold, .38, -1.94, .052);
  return group;
}

function frameParts(m) {
  const group = new Group();
  put(group, solid(contour(W, H, R, .112), .225, .029, [m.aluminium, m.side]), 0, 0, -.021);
  put(group, solid(contour(W - .043, H - .043, R, .055), .012, .009, m.polished), 0, 0, .103);
  put(group, solid(contour(W - .076, H - .076, R - .009, .032), .009, .006, m.recess), 0, 0, .093);
  block(group, W - .085, H - .081, .064, R - .022, .021, [m.rear, m.aluminium], 0, 0, -.148);
  block(group, 2.283, 5.16, .025, .238, .012, m.recess, 0, 0, -.111);
  const internal = new MeshStandardMaterial({ map: chassisArt(), metalness: .52, roughness: .5 });
  put(group, face(rounded(2.257, 5.12, .221), internal), 0, 0, -.086);
  block(group, 2.084, .206, .049, .085, .011, m.dark, 0, -2.414, -.04);
  block(group, .59, .139, .047, .035, .008, m.side, -.572, -2.413, -.015);
  block(group, .48, .135, .048, .033, .006, m.recess, .639, -2.419, -.009);
  block(group, .84, .23, .028, .063, .008, m.recess, -.51, 2.365, -.055);
  block(group, .50, .177, .034, .040, .006, m.side, .64, 2.411, -.049);
  screws(group, [[-1.043, 2.36, -.044], [1.041, 2.362, -.044], [-1.015, 1.09, -.048], [1.025, 1.074, -.047], [-1.017, -2.402, -.016], [1.015, -2.40, -.016]], m.side, m.dark);

  const sideButton = (y, height) => {
    const gasket = block(group, .115, height + .027, .015, .039, .005, m.recess, 1.309, y, -.011);
    gasket.rotation.y = Math.PI / 2;
    const button = block(group, .081, height, .032, .034, .008, m.polished, 1.323, y, -.011);
    button.rotation.y = Math.PI / 2;
  };
  sideButton(.934, .54);
  sideButton(-.045, .321);
  for (const x of [-1.304, 1.304]) {
    put(group, new Mesh(new BoxGeometry(.014, .026, .214), m.seam), x, 2.227, -.027);
    put(group, new Mesh(new BoxGeometry(.014, .026, .214), m.seam), x, -2.236, -.027);
  }
  const usb = block(group, .34, .098, .009, .041, .004, m.dark, 0, -2.748, -.034);
  usb.rotation.x = Math.PI / 2;
  const tongue = block(group, .23, .024, .003, .011, .002, m.edge, 0, -2.754, -.036);
  tongue.rotation.x = Math.PI / 2;
  for (let i = 0; i < 7; i++) {
    const opening = circle(group, .027, m.dark, -.51 - i * .092, -2.747, -.031);
    opening.rotation.x = Math.PI / 2;
  }
  const island = block(group, 1.047, 1.301, .087, .239, .014, m.aluminium, -.634, 1.856, -.198);
  island.rotation.z = -.015;
  return group;
}

function chipArt(top, word) {
  return texture(384, 280, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#d7e0ec'); g.addColorStop(.32, '#9eaec4'); g.addColorStop(.7, '#cdd8e7'); g.addColorStop(1, '#879bb1');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e9f5ff70'; c.lineWidth = 2; c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = '#364864'; c.font = '600 24px monospace'; c.fillText(top, 30, 68);
    c.font = '600 93px sans-serif'; c.fillText(word, 27, 166);
    c.font = '16px monospace'; c.fillText('MY PHONE  /  01', 32, 226);
  });
}

function boardParts(m) {
  const group = new Group();
  const shape = polygon([[-1.09, -.63], [.96, -.63], [1.087, -.489], [1.087, .64], [.967, .754], [.139, .754], [-.047, .56], [-.047, -.281], [-.815, -.281], [-.815, -.378], [-1.09, -.378]]);
  put(group, solid(shape, .065, .018, [m.pcb, m.pcbCore]), 0, 0, -.018);
  put(group, face(shape, new MeshStandardMaterial({ map: boardArt(), metalness: .23, roughness: .7 })), 0, 0, .034);

  const shield = (w, h, x, y, top, lettering) => {
    block(group, w, h, .065, .057, .013, [m.side, m.polished], x, y, .062);
    const art = new MeshStandardMaterial({ map: chipArt(top, lettering), metalness: .46, roughness: .38 });
    put(group, face(rounded(w - .017, h - .017, .045), art), x, y, .109);
  };
  shield(.776, .81, .53, .215, 'SOC / 4 NM', 'A1');
  shield(.424, .225, .526, -.414, '', 'RF');
  block(group, .550, .154, .053, .027, .010, m.dark, -.437, -.453, .052);
  block(group, .223, .192, .052, .03, .006, m.recess, .148, -.407, .049);
  block(group, .108, .402, .043, .02, .006, m.dark, .955, -.277, .044);
  block(group, .251, .093, .036, .017, .005, m.dark, .700, .68, .051);
  const solder = [];
  for (let i = 0; i < 19; i++) solder.push([-.686 + i * .026, -.454, .088]);
  for (let i = 0; i < 13; i++) solder.push([.962, -.442 + i * .025, .076]);
  instances(group, new BoxGeometry(.012, .064, .007), m.gold, solder.slice(0, 19));
  instances(group, new BoxGeometry(.064, .012, .007), m.gold, solder.slice(19));
  const smd = [];
  for (let i = 0; i < 12; i++) smd.push([-.737 + i * .132, -.546, .051]);
  for (let i = 0; i < 6; i++) smd.push([.051, -.159 + i * .107, .048]);
  for (let i = 0; i < 8; i++) smd.push([1.001, .007 + i * .084, .051]);
  instances(group, new BoxGeometry(.059, .043, .031), m.smd, smd);
  screws(group, [[-.958, -.509, .057], [.957, .604, .053]], m.gold, m.dark);
  return group;
}

function batteryParts(m) {
  const group = new Group();
  block(group, 2.128, 3.352, .103, .146, .024, [m.cell, m.recess], 0, 0, -.014);
  block(group, 2.073, 3.299, .011, .123, .008, m.cell, 0, 0, .070);
  const art = new MeshStandardMaterial({ map: cellArt(), metalness: .32, roughness: .46 });
  put(group, face(rounded(2.048, 3.273, .119), art), 0, 0, .085);
  block(group, .39, .197, .014, .037, .006, m.flex, .461, 1.713, -.009);
  block(group, .257, .076, .027, .015, .006, m.dark, .461, 1.792, -.003);
  instances(group, new BoxGeometry(.012, .054, .009), m.gold, Array.from({ length: 11 }, (_, i) => [.353 + i * .021, 1.792, .019]));
  return group;
}

function cameraParts(m) {
  const group = new Group();
  block(group, .199, .346, .012, .026, .004, m.flex, .516, -.263, -.009);
  block(group, .173, .093, .026, .018, .006, m.gold, .557, -.429, -.005);
  block(group, 1.048, 1.297, .124, .239, .023, [m.bezel, m.side], .007, .003, 0);
  block(group, .973, 1.225, .019, .209, .012, m.dark, .007, .003, .088);
  const glass = new MeshBasicMaterial({ map: lensArt(), toneMapped: false });
  const lenses = [[-.157, .276, .287], [.123, -.262, .249]];
  const buildOptics = (attachment, z, mirrored) => {
    for (const [x, y, r] of lenses) {
      const px = mirrored ? -x : x;
      cylinder(attachment, r, .064, m.edge, px, y, z);
      cylinder(attachment, r - .019, .076, m.dark, px, y, z + .002);
      ring(attachment, r * .665, r - .021, m.side, px, y, z + .042);
      ring(attachment, r * .699, r * .74, m.polished, px, y, z + .044);
      circle(attachment, r * .667, glass, px, y, z + .045);
    }
    circle(attachment, .113, m.side, mirrored ? -.27 : .27, .294, z + .004);
    circle(attachment, .084, m.flash, mirrored ? -.27 : .27, .294, z + .007);
    circle(attachment, .030, m.edge, mirrored ? .228 : -.228, -.355, z + .015);
  };
  buildOptics(group, .105, false);
  const back = put(group, new Group(), 0, 0, -.216);
  back.rotation.y = Math.PI;
  buildOptics(back, .015, true);
  return group;
}

export function makePhone(anisotropy) {
  const materials = {
    aluminium: standard(0x95a8c4, .79, .31), side: standard(0x829bbd, .79, .27), polished: standard(0xd4e4f8, .88, .16),
    edge: standard(0xb4c6de, .9, .19), bezel: standard(0x233b59, .63, .29), rear: standard(0xb3c9e2, .55, .4),
    black: standard(0x060f1d, .2, .27), dark: standard(0x172535, .27, .44), recess: standard(0x334761, .49, .47),
    seam: standard(0x3c516d, .27, .57), cell: standard(0xa0b2c8, .71, .39), pcb: standard(0x344958, .36, .5),
    pcbCore: standard(0x435e6a, .56, .35), smd: standard(0x93a6aa, .6, .42), flex: standard(0x916b49, .55, .55),
    gold: standard(0xbda570, .72, .39), optics: standard(0x173057, .55, .14), spark: standard(0x89b4ef, .3, .19), flash: standard(0xe1dfbf, .46, .46),
  };
  const display = displayParts(materials, anisotropy);
  const frame = frameParts(materials);
  const board = boardParts(materials);
  const battery = batteryParts(materials);
  const camera = cameraParts(materials);
  return [display, frame, board, battery, camera];
}
