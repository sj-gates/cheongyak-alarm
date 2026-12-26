// 안드로이드 상태 표시줄용 작은 알림 아이콘(web/icons/badge-96.png)을 만든다: node scripts/make-badge.cjs
// 안드로이드는 이 아이콘의 색을 버리고 투명도만 쓰므로, 배경은 투명하고 로고(집)만 흰색이어야 한다.
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SIZE = 96;
const SAMPLES = 8;
// icon-512.png 의 집 모양 좌표
const HOUSE = [[256, 137], [384, 240], [384, 368], [368, 384], [296, 384], [296, 296], [216, 296], [216, 384], [144, 384], [128, 368], [128, 240]];
const SCALE = 84 / 256; // 좌우 6px 여백
const points = HOUSE.map(([x, y]) => [(x - 256) * SCALE + SIZE / 2, (y - 260.5) * SCALE + SIZE / 2]);

function inside(x, y) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const png = new PNG({ width: SIZE, height: SIZE });
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let n = 0;
    for (let sy = 0; sy < SAMPLES; sy++) for (let sx = 0; sx < SAMPLES; sx++) if (inside(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES)) n++;
    const i = (y * SIZE + x) * 4;
    png.data[i] = png.data[i + 1] = png.data[i + 2] = 255;
    png.data[i + 3] = Math.round((n / SAMPLES ** 2) * 255);
  }
}
fs.writeFileSync(path.join(__dirname, '../web/icons/badge-96.png'), PNG.sync.write(png));
