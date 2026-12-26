// Deseneaza cardurile primilor 3. Bannerul (templates/banner.png) e o poza separata, care nu se schimba.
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
const font = (weight, size) =>
  `${weight} ${size}px ${families.map((s) => `"Inter-${s}-${weight}"`).join(', ')}, "Noto Color Emoji", "Segoe UI Emoji", sans-serif`;

const BG = '#1f2125';
const CARD_W = 824;
const CARD_H = 1112;
const STEP = 784; // cardurile se suprapun putin, doar pe marginea transparenta
const WIDTH = STEP * 3 + 40;
const HEIGHT = CARD_H;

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

/**
 * users: pana la 3, in ordine: { name, points, streak, messages, voiceHours, liveHours, media, avatar }
 * avatar: imagine incarcata cu loadImage (sau canvas).
 */
export async function renderCards(users) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 3; i++) await drawCard(ctx, users[i], i, i * STEP, 0);
  return canvas.encode('png');
}
