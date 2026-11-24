import { CanvasTexture, SRGBColorSpace } from 'three';

export function texture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

function gradient(context, x0, y0, x1, y1, colors) {
  const fill = context.createLinearGradient(x0, y0, x1, y1);
  for (const [position, color] of colors) fill.addColorStop(position, color);
  return fill;
}

function glow(context, x, y, r, from, to) {
  const fill = context.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, from);
  fill.addColorStop(1, to);
  return fill;
}

// An original wallpaper drawn as layers of light on a curved blue ribbon.
export function screenArt() {
  return texture(720, 1440, (c, w, h) => {
    c.fillStyle = gradient(c, 60, 30, 640, 1360, [[0, '#050f2a'], [.41, '#09224a'], [.75, '#102e61'], [1, '#335e9b']]);
    c.fillRect(0, 0, w, h);
    c.fillStyle = glow(c, 695, 285, 615, '#4075b947', '#274e9000');
    c.fillRect(0, 0, w, h);

    const upper = new Path2D('M-180 650 C-65 482 104 385 308 399 C530 413 671 529 731 747 L836 553 C763 282 548 141 293 171 C53 199 -112 352 -231 533 Z');
    c.fillStyle = gradient(c, 58, 281, 602, 633, [[0, '#0a1c3d'], [.23, '#203e75'], [.52, '#76a8e0'], [.67, '#a8c9eb'], [.8, '#5783bb'], [1, '#183f7b']]);
    c.fill(upper);

    const back = new Path2D('M-170 1549 C174 1474 480 1330 646 1082 C846 783 744 437 526 306 C349 199 172 237 75 327 C194 256 385 329 456 496 C553 732 398 1033 203 1157 C74 1240 -43 1266 -175 1260 Z');
    c.fillStyle = gradient(c, 180, 348, 598, 1282, [[0, '#293e78'], [.16, '#0a1a3b'], [.37, '#4075b9'], [.48, '#81b3e4'], [.6, '#2c5899'], [.84, '#102955'], [1, '#91b5e5']]);
    c.fill(back);

    const ribbon = new Path2D('M-196 1325 C53 1312 282 1207 411 1037 C544 863 561 649 449 525 C387 456 305 432 211 454 C103 479 26 569 -4 674 L-115 558 C-65 366 78 246 254 235 C436 224 621 330 693 506 C789 740 685 1014 514 1207 C339 1406 89 1510 -193 1543 Z');
    c.fillStyle = gradient(c, 110, 1394, 629, 393, [[0, '#98b8ed'], [.17, '#d3e8fc'], [.29, '#6c9ad0'], [.37, '#252f58'], [.5, '#0c2246'], [.62, '#2f68ae'], [.72, '#7baef0'], [.78, '#bedaf7'], [.87, '#668cbf'], [1, '#324579']]);
    c.fill(ribbon);
    c.save();
    c.clip(ribbon);
    c.fillStyle = glow(c, 618, 538, 415, '#b0ccfb71', '#9abcf400');
    c.fillRect(0, 0, w, h);
    c.fillStyle = glow(c, 114, 1337, 565, '#a1caff62', '#8ab5ed00');
    c.fillRect(0, 0, w, h);
    c.strokeStyle = gradient(c, 370, 238, 331, 1440, [[0, '#f0faff12'], [.23, '#f2fcffc2'], [.44, '#aaddff04'], [.64, '#e1f6ff30'], [1, '#f4fbffb3']]);
    c.lineWidth = 3.3;
    c.stroke(new Path2D('M-111 562 C-48 378 97 265 259 259 C448 246 614 369 678 522 C767 752 667 1002 498 1200 C319 1406 74 1497 -183 1522'));
    c.strokeStyle = gradient(c, 460, 430, 171, 1280, [[0, '#e4f4ff54'], [.31, '#bad6fd09'], [.62, '#71a2ec70'], [1, '#f2f9ffba']]);
    c.lineWidth = 2;
    c.stroke(new Path2D('M-20 654 C27 534 119 471 207 449 C306 422 414 458 478 549 C583 699 523 900 427 1033 C264 1249 16 1310 -177 1328'));
    c.restore();

    c.fillStyle = gradient(c, 0, 0, 0, 705, [[0, '#07183548'], [.2, '#1320471d'], [1, '#0d1e3c00']]);
    c.fillRect(0, 0, w, h);
  });
}

export function boardArt() {
  return texture(896, 544, (c, w, h) => {
    c.fillStyle = gradient(c, 0, 0, w, h, [[0, '#405666'], [.45, '#243646'], [1, '#344c5e']]);
    c.fillRect(0, 0, w, h);
    for (let bank = 0; bank < 4; bank++) {
      for (let i = 0; i < 21; i++) {
        const x = 64 + bank * 187 + i * 4.4;
        const y = 11 + (bank % 2) * 37;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x, 113 + i * 3.2); c.lineTo(x - 79, 192 + i * 3.2); c.lineTo(x - 79, 452);
        c.strokeStyle = i % 4 === 0 ? '#b7ae9269' : '#859ba75e';
        c.lineWidth = i % 4 === 0 ? 1.6 : 1;
        c.stroke();
        c.fillStyle = '#b7b5a89a'; c.fillRect(x - 80.4, 451, 3, 3);
      }
    }
    c.fillStyle = '#acc3cf';
    c.font = '600 14px monospace';
    c.fillText('MP01   PCB REV.03', 481, 480);
    c.fillText('LAYER 03', 99, 467);
    c.font = '11px monospace';
    c.fillText('J101', 737, 62);
    c.fillText('RF-02', 573, 101);
  });
}

export function cellArt() {
  return texture(608, 1016, (c, w, h) => {
    c.fillStyle = gradient(c, 0, 0, w, h, [[0, '#abb9cb'], [.19, '#dce5ef'], [.46, '#c9d5e3'], [.85, '#edf2f7'], [1, '#a4b2c7']]);
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 230; i++) {
      c.fillStyle = i % 3 ? '#f6faff22' : '#33465b13';
      c.fillRect(0, (i * 197.47) % h, w, i % 5 === 0 ? 2 : 1);
    }
    c.strokeStyle = '#60748d7d'; c.lineWidth = 1.7; c.strokeRect(17, 17, w - 34, h - 34);
    c.fillStyle = '#344659'; c.font = '600 44px sans-serif'; c.fillText('My Phone.', 55, 251);
    c.fillStyle = '#354c648c'; c.fillRect(55, 291, w - 110, 2);
    c.fillStyle = '#304762'; c.font = '600 62px sans-serif'; c.fillText('Li-ion', 55, 393);
    c.font = '17px monospace'; c.fillText('RECHARGEABLE CELL', 55, 435);
    for (let i = 0; i < 75; i++) {
      if (i % 7 !== 2) c.fillRect(55 + i * 3, 785, (i % 3 + 1) * .65, 48);
    }
    c.font = '15px monospace'; c.fillText('MP-B01', 55, 861);
  });
}

export function chassisArt() {
  return texture(496, 1024, (c, w, h) => {
    c.fillStyle = gradient(c, 0, 0, w, h, [[0, '#8795a8'], [.27, '#aebccc'], [.72, '#687b95'], [1, '#8d9bb0']]);
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) {
      c.fillStyle = i % 2 ? '#edf5ff15' : '#23395619';
      c.fillRect(0, (i * 413.73) % h, w, 1);
    }
    c.fillStyle = gradient(c, 56, 334, 448, 912, [[0, '#354860'], [.5, '#485b72'], [1, '#24354c']]);
    c.beginPath(); c.roundRect(29, 320, w - 58, 589, 23); c.fill();
    c.fillStyle = '#a5b6ce43'; c.fillRect(45, 326, w - 90, 1);
    c.strokeStyle = '#9aa9bc79'; c.lineWidth = 1.2;
    for (let i = 0; i < 15; i++) {
      c.beginPath(); c.arc(w / 2, 604, 96 + i * 2.3, 0, Math.PI * 2); c.stroke();
    }
    c.strokeStyle = '#a5b9d1'; c.beginPath(); c.moveTo(25, 290); c.lineTo(25, 121); c.lineTo(42, 104); c.lineTo(451, 104); c.lineTo(468, 121); c.lineTo(468, 290); c.stroke();
    c.fillStyle = '#cbd7e8'; c.font = '14px monospace'; c.fillText('AL FRAME   /   MP01', 45, 968);
  });
}

export function lensArt() {
  return texture(256, 256, (c, w, h) => {
    const base = c.createRadialGradient(120, 137, 12, 128, 128, 130);
    [[0, '#081725'], [.45, '#102648'], [.65, '#263952'], [.79, '#081121'], [.91, '#0e2637'], [1, '#344865']].forEach(([t, color]) => base.addColorStop(t, color));
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    c.fillStyle = glow(c, 184, 66, 122, '#83c7ff50', '#6a99df00'); c.fillRect(0, 0, w, h);
    c.fillStyle = glow(c, 76, 186, 70, '#8aa0da38', '#84bcf900'); c.fillRect(0, 0, w, h);
    c.strokeStyle = '#86b9ed72'; c.lineWidth = 3; c.beginPath(); c.arc(120, 135, 85, 4.61, 5.77); c.stroke();
    c.strokeStyle = '#95c7e744'; c.lineWidth = 2; c.beginPath(); c.arc(129, 125, 95, .83, 2.19); c.stroke();
    c.fillStyle = '#d9efff9c'; c.beginPath(); c.ellipse(168, 92, 8, 3, .7, 0, Math.PI * 2); c.fill();
  });
}
