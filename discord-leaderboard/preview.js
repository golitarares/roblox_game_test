// Imagine de proba cu utilizatori inventati: npm run preview
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { renderBanner, renderCards } from './render.js';

function fakeAvatar(from, to, letter) {
  const c = createCanvas(256, 256);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#fff';
  x.font = '800 130px "Inter-latin-800", "Inter-latin-ext-800"';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(letter, 128, 134);
  return c;
}

/** Iconita de proba: o ancora. */
function fakeIcon() {
  const c = createCanvas(256, 256);
  const x = c.getContext('2d');
  x.fillStyle = '#14575c';
  x.fillRect(0, 0, 256, 256);
  x.strokeStyle = '#f3e3bd';
  x.lineWidth = 18;
  x.lineCap = x.lineJoin = 'round';
  x.beginPath();
  x.arc(128, 62, 19, 0, Math.PI * 2);
  x.moveTo(128, 82);
  x.lineTo(128, 206);
  x.moveTo(90, 108);
  x.lineTo(166, 108);
  x.moveTo(56, 146);
  x.quadraticCurveTo(66, 204, 128, 206);
  x.quadraticCurveTo(190, 204, 200, 146);
  x.stroke();
  return c;
}

const users = [
  { name: 'Alex_Volt⚡', points: 412, streak: 26, messages: 4820, voiceHours: 128, liveHours: 41, media: 96, avatar: fakeAvatar('#5b6cff', '#c04bd8', 'A') },
  { name: 'Luna_Eclipse🌙', points: 335, streak: 19, messages: 3450, voiceHours: 94, liveHours: 22, media: 140, avatar: fakeAvatar('#8fb7e8', '#5a5fb0', 'L') },
  { name: 'Ștefăniță', points: 271, streak: 12, messages: 2120, voiceHours: 76, liveHours: 8, media: 57, avatar: fakeAvatar('#e2586a', '#6a2b63', 'Ș') },
  { name: 'Zephyr99', points: 198, streak: 9, messages: 1640, voiceHours: 61, liveHours: 14, media: 33, avatar: fakeAvatar('#2fa7a0', '#1d4f7a', 'Z') },
  { name: 'Mihai 🎮', points: 154, streak: 4, messages: 1205, voiceHours: 48, liveHours: 0, media: 72, avatar: fakeAvatar('#e79a3c', '#a8412f', 'M') },
];
const cards = await loadImage(await renderCards(
  process.argv.includes('--gol') ? [{ ...users[0], name: 'Un nume foarte foarte lung de tot 🏆🏆', points: 12345 }, users[1], users[2], { ...users[3], name: 'Un nume foarte foarte lung de tot', points: 268, streak: 365, messages: 123456, voiceHours: 1234 }] : users,
));
// In Discord sunt doua poze in acelasi mesaj; aici le lipim ca sa se vada impreuna.
const banner = await loadImage(await renderBanner({ name: 'Pirate Cove', icon: process.argv.includes('--gol') ? null : fakeIcon() }));
const bannerH = Math.round((cards.width * banner.height) / banner.width);
const canvas = createCanvas(cards.width, bannerH + 16 + cards.height);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#1f2125';
ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.drawImage(banner, 0, 0, cards.width, bannerH);
ctx.drawImage(cards, 0, bannerH + 16);
const png = await canvas.encode('png');
const out = process.argv.includes('--gol') ? 'preview-gol.png' : 'preview.png';
await writeFile(new URL(out, import.meta.url), png);
console.log(out, Math.round(png.length / 1024), 'KB');
