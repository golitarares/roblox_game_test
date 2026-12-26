// Asks for the bot token once and saves it in config.json (stays on this device): npm run setup
// npm run invite  -> only prints the link that adds the bot to a server.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, appIdFromToken, inviteLink } from './src/config.js';

const file = fileURLToPath(new URL('./config.json', import.meta.url));
let current = { ...DEFAULTS };
if (existsSync(file)) {
  try {
    current = { ...DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    console.log('config.json era stricat; îl fac din nou.');
  }
}

if (process.argv.includes('--invite')) {
  const id = appIdFromToken(current.token);
  console.log(id ? inviteLink(id) : 'Încă nu ai pus tokenul. Rulează:  npm run setup');
  process.exit(0);
}

// Reads answers line by line; also works when several lines are pasted at once.
const rl = createInterface({ input: process.stdin });
const lines = [];
const waiting = [];
let closed = false;
rl.on('line', (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
rl.on('close', () => {
  closed = true;
  while (waiting.length) waiting.shift()(null);
});
const ask = (question) => {
  process.stdout.write(question);
  if (lines.length) return Promise.resolve(lines.shift());
  if (closed) return Promise.resolve(null);
  return new Promise((resolve) => waiting.push(resolve));
};

console.log('Configurarea botului. Tokenul rămâne doar pe acest telefon, în config.json.\n');
let token = '';
while (!token) {
  const answer = await ask(current.token ? 'Token nou (Enter = îl păstrez pe cel vechi): ' : 'Lipește tokenul botului: ');
  if (answer === null && !current.token) {
    console.log('\nN-am primit tokenul. Rulează din nou:  npm run setup');
    process.exit(1);
  }
  token = (answer ?? '').trim() || current.token;
  if (token && !appIdFromToken(token)) {
    console.log('Nu pare un token de bot. Copiază-l din Developer Portal → Bot → Reset Token.');
    token = '';
    if (answer === null) process.exit(1);
  }
}
const guildId = ((await ask(`ID-ul serverului (Enter = ${current.guildId || 'primul server pe care e botul'}): `)) ?? '').trim() || current.guildId;
rl.close();

if (guildId && !/^\d{17,20}$/.test(guildId)) {
  console.log('ID-ul serverului e un număr lung (17-20 cifre). Îl las gol; botul folosește primul server.');
}
const config = { ...current, token, guildId: /^\d{17,20}$/.test(guildId) ? guildId : '' };
writeFileSync(`${file}.tmp`, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
renameSync(`${file}.tmp`, file);

console.log('\nGata, am salvat config.json.');
console.log('Linkul cu care inviți botul pe server (deschide-l în browser):\n');
console.log(inviteLink(appIdFromToken(token)));
console.log('\nApoi pornește botul cu:  npm start');
