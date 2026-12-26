// Sample image with made-up users: npm run preview (--gol: long names, big numbers, empty spot)
import { writeFile } from 'node:fs/promises';
import { renderBoard, letterAvatar } from './render.js';

const fakeAvatar = (from, to, letter) => letterAvatar(letter);

const users = [
  { name: 'Alex_Volt⚡', points: 412, streak: 26, messages: 4820, voiceHours: 128, liveHours: 41, media: 96, avatar: fakeAvatar('#5b6cff', '#c04bd8', 'A') },
  { name: 'Luna_Eclipse🌙', points: 335, streak: 19, messages: 3450, voiceHours: 94, liveHours: 22, media: 140, avatar: fakeAvatar('#8fb7e8', '#5a5fb0', 'L') },
  { name: 'Ștefăniță', points: 271, streak: 12, messages: 2120, voiceHours: 76, liveHours: 8, media: 57, avatar: fakeAvatar('#e2586a', '#6a2b63', 'Ș') },
  { name: 'Zephyr99', points: 198, streak: 9, messages: 1640, voiceHours: 61, liveHours: 14, media: 33, avatar: fakeAvatar('#2fa7a0', '#1d4f7a', 'Z') },
  { name: 'Mihai 🎮', points: 154, streak: 4, messages: 1205, voiceHours: 48, liveHours: 0, media: 72, avatar: fakeAvatar('#e79a3c', '#a8412f', 'M') },
];
const png = await renderBoard(
  process.argv.includes('--gol') ? [{ ...users[0], name: 'Un nume foarte foarte lung de tot 🏆🏆' }, users[1], users[2], { ...users[3], name: 'Un nume foarte foarte lung de tot', points: 12345, streak: 365, messages: 123456, voiceHours: 1234 }] : users,
);
const out = process.argv.includes('--gol') ? 'preview-gol.png' : 'preview.png';
await writeFile(new URL(out, import.meta.url), png);
console.log(out, Math.round(png.length / 1024), 'KB');
