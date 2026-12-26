// Imagine de proba cu utilizatori inventati: npm run preview
import { createCanvas } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { renderLeaderboard } from './render.js';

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

const users = [
  { name: 'Alex_Volt⚡', points: 412, streak: 26, messages: 4820, voiceHours: 128, liveHours: 41, media: 96, avatar: fakeAvatar('#5b6cff', '#c04bd8', 'A') },
  { name: 'Luna_Eclipse🌙', points: 335, streak: 19, messages: 3450, voiceHours: 94, liveHours: 22, media: 140, avatar: fakeAvatar('#8fb7e8', '#5a5fb0', 'L') },
  { name: 'Ștefăniță', points: 271, streak: 12, messages: 2120, voiceHours: 76, liveHours: 8, media: 57, avatar: fakeAvatar('#e2586a', '#6a2b63', 'Ș') },
];
const png = await renderLeaderboard({
  title: 'SERVER ACTIVITY LEADERBOARD',
  subtitle: 'Top 3 Most Active Members this Month',
  users: process.argv.includes('--gol') ? [{ ...users[0], name: 'Un nume foarte foarte lung de tot 🏆🏆' }] : users,
});
const out = process.argv.includes('--gol') ? 'preview-gol.png' : 'preview.png';
await writeFile(new URL(out, import.meta.url), png);
console.log(out, Math.round(png.length / 1024), 'KB');
