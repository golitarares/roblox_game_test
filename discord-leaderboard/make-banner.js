// Construieste bannerul lung (templates/banner.png) din elementele lui banner-source.png.
// Se ruleaza doar cand schimbi textul sau aspectul: npm run banner
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { font } from './render.js';

const TITLE = 'SERVER ACTIVITY LEADERBOARD';
const SUBTITLE = 'Top 3 Most Active Members this Month';
const W = 2392, H = 470;

const source = await loadImage(fileURLToPath(new URL('./templates/banner-source.png', import.meta.url)));
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

/** Copiaza o zona din sursa, cu marginile estompate; fundalul inchis dispare prin "lighten". */
function piece(sx, sy, sw, sh, dx, dy, scale, { flip = false, feather = 14 } = {}) {
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  if (flip) { x.translate(w, 0); x.scale(-1, 1); }
  x.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'destination-in';
  for (const [x1, y1] of [[w, 0], [0, h]]) {
    const g = x.createLinearGradient(0, 0, x1, y1);
    const f = feather / (x1 || y1);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(f, '#000');
    g.addColorStop(1 - f, '#000');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighten';
  ctx.drawImage(c, dx, dy);
  ctx.restore();
}

ctx.fillStyle = '#1f2125';
ctx.fillRect(0, 0, W, H);
ctx.save();
ctx.beginPath();
ctx.roundRect(24, 20, W - 48, H - 40, 30);
ctx.clip();
// Raze discrete din spatele logo-ului.
ctx.fillStyle = 'rgba(160, 170, 200, .05)';
for (let i = 0; i < 18; i += 1) {
  const a = (i / 18) * Math.PI * 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, 120);
  ctx.lineTo(W / 2 + Math.cos(a) * 1300, 120 + Math.sin(a) * 1300);
  ctx.lineTo(W / 2 + Math.cos(a + 0.16) * 1300, 120 + Math.sin(a + 0.16) * 1300);
  ctx.fill();
}
const glow = ctx.createRadialGradient(W / 2, 122, 20, W / 2, 122, 250);
glow.addColorStop(0, 'rgba(88, 101, 242, .75)');
glow.addColorStop(1, 'rgba(88, 101, 242, 0)');
ctx.fillStyle = glow;
ctx.fillRect(0, 0, W, H);

// Lumina albastra in colturile de jos, ca trofeele sa se topeasca in fundal.
for (const cx of [230, W - 230]) {
  const g = ctx.createRadialGradient(cx, H - 40, 40, cx, H - 40, 520);
  g.addColorStop(0, 'rgba(52, 55, 92, .6)');
  g.addColorStop(0.45, 'rgba(48, 51, 84, .4)');
  g.addColorStop(1, 'rgba(56, 60, 110, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

piece(40, 215, 400, 375, 44, 48, 1.02, { feather: 30 });
piece(1052, 215, 380, 375, W - 44 - 388, 48, 1.02, { feather: 30 });
piece(50, 55, 280, 172, 440, 28, 0.95, { feather: 30 });
piece(50, 55, 280, 172, 760, 24, 0.8, { flip: true, feather: 30 });
piece(1165, 50, 268, 200, W - 440 - 255, 28, 0.95, { feather: 30 });
piece(1165, 50, 268, 200, W - 760 - 214, 24, 0.8, { flip: true, feather: 30 });
piece(652, 322, 190, 152, W / 2 - 95, 44, 1, { feather: 6 });
ctx.restore();

const gold = ctx.createLinearGradient(0, 0, 0, H);
gold.addColorStop(0, '#ffe9a6');
gold.addColorStop(0.5, '#e8b84a');
gold.addColorStop(1, '#b17c26');
ctx.strokeStyle = gold;
ctx.lineWidth = 6;
ctx.shadowColor = 'rgba(245, 207, 107, .5)';
ctx.shadowBlur = 18;
ctx.beginPath();
ctx.roundRect(24, 20, W - 48, H - 40, 30);
ctx.stroke();

ctx.textAlign = 'center';
ctx.shadowColor = 'rgba(0, 0, 0, .7)';
ctx.shadowBlur = 14;
ctx.font = font(800, 88);
const text = ctx.createLinearGradient(0, 240, 0, 320);
text.addColorStop(0, '#ffe08a');
text.addColorStop(1, '#d9a23c');
ctx.fillStyle = text;
ctx.fillText(TITLE, W / 2, 316);
ctx.fillStyle = '#f1f3f6';
ctx.font = font(600, 58);
ctx.fillText(SUBTITLE, W / 2, 398);

await writeFile(new URL('./templates/banner.png', import.meta.url), await canvas.encode('png'));
