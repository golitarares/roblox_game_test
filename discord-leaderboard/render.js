// Deseneaza cele doua poze ale mesajului: bannerul serverului si podiumul cu locurile 1-5.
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
const WIDTH = 2392;
const PODIUM_H = Math.round(CARD_H * 1.06);
// Podium: argint, aur, bronz. Locul 1 e mai mare, iar cardurile stau pe aceeasi linie jos.
const PODIUM = [
  { x: 759, scale: 1.06 },
  { x: 0, scale: 0.93 },
  { x: WIDTH - CARD_W * 0.93, scale: 0.93 },
];
const ROW_H = 142;
const ROW_GAP = 20;
const ROWS = 2;
const HEIGHT = PODIUM_H + ROWS * (ROW_H + ROW_GAP) + 16;
const BANNER_H = 310;
const TIME_ZONE = 'Europe/Bucharest';

// Pozitii in card (sablonul original de 864x1152, taiat cu 20px pe fiecare parte).
const LAYOUT = [
  { accent: '#f5cf6b', badge: ['#5a4a22', '#3c3219'], badgeY: 973, avatar: [412, 344, 128], stats: [[184, 729], [509, 729], [184, 836], [509, 836]] },
  { accent: '#d5dfec', badge: ['#56606d', '#3a424c'], badgeY: 960, avatar: [412, 349, 131], stats: [[172, 733], [499, 733], [172, 826], [499, 826]] },
  { accent: '#f0ab7e', badge: ['#6b4430', '#472d20'], badgeY: 960, avatar: [412, 349, 131], stats: [[172, 733], [499, 733], [172, 826], [499, 826]] },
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

// Titluri dupa activitate: primul cand conduce la categoria aceea, al doilea cand doar iese in evidenta.
const TITLES = {
  messages: ['Top Chatter', 'Chatter'],
  voiceHours: ['Voice Champion', 'Voice Regular'],
  liveHours: ['Top Streamer', 'Streamer'],
  media: ['Media Champion', 'Media Maker'],
};

/**
 * Titlul unui om: categoria la care e cel mai mult peste media grupului.
 * Categoriile la care e primul au prioritate. `everyone` = toti membrii cu puncte.
 */
export function activityTitle(user, everyone) {
  let best = null;
  for (const [key, names] of Object.entries(TITLES)) {
    if (!user[key]) continue;
    const values = everyone.map((u) => u[key]);
    const leads = user[key] >= Math.max(...values);
    const ratio = user[key] / (values.reduce((sum, v) => sum + v, 0) / values.length);
    if (!best || leads > best.leads || (leads === best.leads && ratio > best.ratio)) {
      best = { leads, ratio, name: names[leads ? 0 : 1] };
    }
  }
  return best?.name ?? 'Newcomer';
}

/** Luna curenta si cate zile mai sunt pana la resetare, dupa ora Romaniei. */
export function seasonText(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(now).map((p) => [p.type, Number(p.value)]),
  );
  const days = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate() - parts.day + 1;
  const month = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, month: 'long', year: 'numeric' }).format(now);
  return { month, resets: days === 1 ? 'Resets tomorrow' : `Resets in ${days} days` };
}

const loadTemplate = (name) => loadImage(fileURLToPath(new URL(`./templates/${name}.png`, import.meta.url)));

/** server: { name, icon } (icon: imagine incarcata; optionala) */
export async function renderBanner(server, now = new Date()) {
  const canvas = createCanvas(WIDTH, BANNER_H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, BANNER_H);
  ctx.beginPath();
  ctx.roundRect(40, 14, WIDTH - 80, BANNER_H - 28, 26);
  ctx.fillStyle = '#282b31';
  ctx.fill();
  ctx.strokeStyle = '#c79a45';
  ctx.lineWidth = 4;
  ctx.stroke();

  const trophy = await loadTemplate('trophy');
  const th = BANNER_H - 48, tw = (trophy.width * th) / trophy.height;
  ctx.save();
  ctx.globalCompositeOperation = 'lighten';
  ctx.drawImage(trophy, WIDTH - 72 - tw, 24, tw, th);
  ctx.restore();

  const size = 206, ix = 84, iy = (BANNER_H - size) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ix, iy, size, size, 52);
  ctx.clip();
  ctx.fillStyle = '#3b404a';
  ctx.fillRect(ix, iy, size, size);
  if (server.icon) {
    ctx.drawImage(server.icon, ix, iy, size, size);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, server.name.split(/\s+/).map((w) => [...w][0]).join('').slice(0, 3), ix + size / 2, iy + size / 2 + 4, size - 40, 800, 92, 40);
  }
  ctx.restore();

  const { month, resets } = seasonText(now);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  const right = WIDTH - 110 - tw;
  ctx.fillStyle = '#f5cf6b';
  fitText(ctx, month, right, 150, 560, 800, 66, 40);
  ctx.fillStyle = '#c4cad6';
  fitText(ctx, resets, right, 222, 560, 600, 52, 36);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  fitText(ctx, server.name, 336, 158, 1050, 800, 112, 60);
  ctx.fillStyle = '#c4cad6';
  fitText(ctx, 'Most Active Members', 340, 234, 1050, 600, 60, 40);
  return canvas.encode('png');
}

/** "412 pts  🔥 26", centrat: punctele sunt cea mai mare cifra de pe card. */
function drawPoints(ctx, user, x, y, accent) {
  const parts = [
    [number.format(user.points), 84, accent, 0],
    ['pts', 46, accent, 12],
    [`🔥 ${user.streak}`, 50, '#f1f3f6', 36],
  ];
  const widths = parts.map(([text, size, , gap]) => {
    ctx.font = font(800, size);
    return ctx.measureText(text).width + gap;
  });
  ctx.save();
  ctx.textAlign = 'left';
  let left = x - widths.reduce((a, b) => a + b, 0) / 2;
  parts.forEach(([text, size, color, gap], i) => {
    ctx.font = font(800, size);
    ctx.fillStyle = color;
    ctx.fillText(text, left + gap, y);
    left += widths[i];
  });
  ctx.restore();
}

async function drawCard(ctx, user, index, title) {
  const { accent, badge, badgeY, avatar: [cx, cy, r], stats } = LAYOUT[index];
  const { x, scale } = PODIUM[index];
  const template = await loadTemplate(`rank${index + 1}`);
  ctx.save();
  ctx.translate(x, PODIUM_H - CARD_H * scale);
  ctx.scale(scale, scale);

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
  fitText(ctx, user?.name ?? 'Open spot', CARD_W / 2, 541, 620, 800, 56, 42);
  if (user) {
    drawPoints(ctx, user, CARD_W / 2, 635, accent);
    const fill = ctx.createLinearGradient(0, badgeY - 48, 0, badgeY + 48);
    fill.addColorStop(0, badge[0]);
    fill.addColorStop(1, badge[1]);
    ctx.font = font(800, 52);
    const w = ctx.measureText(title).width + 88;
    ctx.beginPath();
    ctx.roundRect((CARD_W - w) / 2, badgeY - 48, w, 96, 26);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fillText(title, CARD_W / 2, badgeY + 19);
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
};

function drawRow(ctx, user, rank, y, above) {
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
    ctx.fillStyle = '#ffffff';
    fitText(ctx, `${number.format(user.points)} pts`, 900, mid + 2, 330, 800, 66, 40);
    ctx.fillStyle = '#f1f3f6';
    fitText(ctx, `🔥 ${user.streak}`, 1248, mid + 2, 180, 800, 50, 36);
    const gap = above.points - user.points;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5cf6b';
    fitText(ctx, gap ? `${number.format(gap)} pts to #${rank - 1}` : `Tied with #${rank - 1}`, WIDTH - 80, mid + 2, 330, 800, 50, 34);
    ctx.textAlign = 'left';
    const values = [
      ['messages', number.format(user.messages)],
      ['voice', `${number.format(user.voiceHours)}h`],
    ];
    values.forEach(([icon, value], i) => {
      const sx = [1466, 1726][i];
      ctx.save();
      ctx.translate(sx, mid);
      ctx.fillStyle = ctx.strokeStyle = '#b4bbc9';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ICONS[icon](ctx);
      ctx.restore();
      ctx.fillStyle = '#f1f3f6';
      fitText(ctx, value, sx + 38, mid + 2, 180, 800, 50, 30);
    });
  }
  ctx.restore();
}

/**
 * users: pana la 5, in ordine: { name, points, streak, messages, voiceHours, liveHours, media, avatar }
 * avatar: imagine incarcata cu loadImage (sau canvas). everyone: toti membrii, pentru titluri.
 */
export async function renderCards(users, everyone = users) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (const i of [1, 2, 0]) await drawCard(ctx, users[i], i, users[i] && activityTitle(users[i], everyone));
  for (let i = 0; i < ROWS; i++) {
    drawRow(ctx, users[3 + i], 4 + i, PODIUM_H + i * (ROW_H + ROW_GAP), users[2 + i]);
  }
  return canvas.encode('png');
}
