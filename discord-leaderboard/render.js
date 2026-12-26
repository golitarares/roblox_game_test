// Deseneaza cardurile primilor 3 si liniile pentru locurile 4 si 5. Bannerul (templates/banner.png) e o poza separata, care nu se schimba.
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const families = [];
for (const subset of ['latin', 'latin-ext', 'cyrillic', 'greek']) {
  for (const weight of [600, 800]) {
    const name = `Inter-${subset}-${weight}`;
    GlobalFonts.registerFromPath(require.resolve(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff2`), name);
  }
  families.push(subset);
}
export const font = (weight, size) =>
  `${weight} ${size}px ${families.map((s) => `"Inter-${s}-${weight}"`).join(', ')}, "Noto Color Emoji", "Segoe UI Emoji", sans-serif`;

const BG = '#1f2125';
const CARD_W = 824;
const CARD_H = 1112;
const STEP = 784; // cardurile se suprapun putin, doar pe marginea transparenta
const WIDTH = STEP * 3 + 40;
const ROW_H = 142;
const ROW_GAP = 20;
const ROWS = 2;
const HEIGHT = CARD_H + ROWS * (ROW_H + ROW_GAP) + 16;

// Pozitii in card (sablonul original de 864x1152, taiat cu 20px pe fiecare parte).
const LAYOUT = [
  { accent: '#f5cf6b', avatar: [412, 344, 128], stats: [[184, 729], [509, 729], [184, 836], [509, 836]] },
  { accent: '#d5dfec', avatar: [412, 349, 131], stats: [[172, 733], [499, 733], [172, 826], [499, 826]] },
  { accent: '#f0ab7e', avatar: [412, 349, 131], stats: [[172, 733], [499, 733], [172, 826], [499, 826]] },
];

const number = new Intl.NumberFormat('en-US');

/** Micsoreaza textul pana incape, apoi il taie cu "…". */
function fitText(ctx, text, x, y, maxWidth, weight, size, minSize) {
  let s = size;
  ctx.font = font(weight, s);
  while (ctx.measureText(text).width > maxWidth && s > minSize) ctx.font = font(weight, --s);
  let shown = text;
  if (ctx.measureText(shown).width > maxWidth) {
    const chars = [...new Intl.Segmenter().segment(text)].map((p) => p.segment);
    while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
    shown = chars.join('').trimEnd() + '…';
  }
  ctx.fillText(shown, x, y);
}

async function drawCard(ctx, user, index, x, y) {
  const { accent, avatar: [cx, cy, r], stats } = LAYOUT[index];
  const template = await loadImage(fileURLToPath(new URL(`./templates/rank${index + 1}.png`, import.meta.url)));
  ctx.save();
  ctx.translate(x, y);

  // Avatarul e sub sablon: coroana ramane deasupra lui.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#26282d';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (user?.avatar) ctx.drawImage(user.avatar, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
  ctx.drawImage(template, 0, 0);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  fitText(ctx, user?.name ?? 'Open spot', CARD_W / 2, 568, 620, 800, 70, 44);
  if (user) {
    ctx.fillStyle = accent;
    fitText(ctx, `${number.format(user.points)} pts  •  🔥 ${user.streak}`, CARD_W / 2, 632, 620, 800, 50, 34);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f1f3f6';
  const values = user
    ? [number.format(user.messages), `${number.format(user.voiceHours)}h`, `${number.format(user.liveHours)}h`, number.format(user.media)]
    : ['–', '–', '–', '–'];
  stats.forEach(([sx, sy], i) => fitText(ctx, values[i], sx, sy + 1, 196, 800, 50, 30));
  ctx.restore();
}

/** Iconitele din sabloane, desenate la 44px, centrate in (x, y). */
const ICONS = {
  messages(ctx) {
    ctx.beginPath();
    ctx.ellipse(0, -2, 21, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-17, 4);
    ctx.lineTo(-20, 20);
    ctx.lineTo(-2, 14);
    ctx.fill();
  },
  voice(ctx) {
    ctx.beginPath();
    ctx.moveTo(-21, -8);
    ctx.lineTo(-12, -8);
    ctx.lineTo(0, -18);
    ctx.lineTo(0, 18);
    ctx.lineTo(-12, 8);
    ctx.lineTo(-21, 8);
    ctx.fill();
    for (const r of [9, 18]) {
      ctx.beginPath();
      ctx.arc(2, 0, r, -0.9, 0.9);
      ctx.stroke();
    }
  },
  live(ctx) {
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    for (const r of [13, 22]) {
      for (const turn of [0, Math.PI]) {
        ctx.beginPath();
        ctx.arc(0, 0, r, turn - 0.8, turn + 0.8);
        ctx.stroke();
      }
    }
  },
  media(ctx) {
    ctx.beginPath();
    ctx.roundRect(-20, -18, 40, 36, 6);
    ctx.fill();
    ctx.fillStyle = '#2b2e34';
    ctx.beginPath();
    ctx.arc(-9, -8, 4, 0, Math.PI * 2);
    ctx.moveTo(-15, 12);
    ctx.lineTo(-5, 0);
    ctx.lineTo(1, 6);
    ctx.lineTo(8, -3);
    ctx.lineTo(16, 12);
    ctx.fill();
  },
};

function drawRow(ctx, user, rank, y) {
  const x = 40, w = WIDTH - 80, mid = y + ROW_H / 2;
  ctx.save();
  const back = ctx.createLinearGradient(x, 0, x + w, 0);
  back.addColorStop(0, '#34373f');
  back.addColorStop(1, '#26282d');
  ctx.fillStyle = back;
  ctx.strokeStyle = '#596070';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, ROW_H, 26);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#aab3c5';
  fitText(ctx, `#${rank}`, 122, mid + 2, 120, 800, 64, 40);

  const ax = 260, r = 53;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax, mid, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#1f2125';
  ctx.fillRect(ax - r, mid - r, r * 2, r * 2);
  if (user?.avatar) ctx.drawImage(user.avatar, ax - r, mid - r, r * 2, r * 2);
  ctx.restore();
  ctx.strokeStyle = '#8b95a8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(ax, mid, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  fitText(ctx, user?.name ?? 'Open spot', 342, mid + 2, 540, 800, 62, 44);
  if (user) {
    ctx.fillStyle = '#c3cee6';
    fitText(ctx, `${number.format(user.points)} pts  •  🔥 ${user.streak}`, 920, mid + 2, 440, 800, 52, 36);
    const values = [
      ['messages', number.format(user.messages)],
      ['voice', `${number.format(user.voiceHours)}h`],
      ['live', `${number.format(user.liveHours)}h`],
      ['media', number.format(user.media)],
    ];
    values.forEach(([icon, value], i) => {
      const sx = [1400, 1668, 1896, 2124][i];
      ctx.save();
      ctx.translate(sx, mid);
      ctx.fillStyle = ctx.strokeStyle = '#b4bbc9';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ICONS[icon](ctx);
      ctx.restore();
      ctx.fillStyle = '#f1f3f6';
      fitText(ctx, value, sx + 38, mid + 2, i ? 156 : 190, 800, 50, 30);
    });
  }
  ctx.restore();
}

/**
 * users: pana la 5, in ordine: { name, points, streak, messages, voiceHours, liveHours, media, avatar }
 * avatar: imagine incarcata cu loadImage (sau canvas).
 */
export async function renderCards(users) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 3; i++) await drawCard(ctx, users[i], i, i * STEP, 0);
  for (let i = 0; i < ROWS; i++) drawRow(ctx, users[3 + i], 4 + i, CARD_H + i * (ROW_H + ROW_GAP));
  return canvas.encode('png');
}
