// Starts the bot: npm start
import { Client, GatewayIntentBits } from 'discord.js';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Activity } from './src/activity.js';
import { LeaderboardBot, log } from './src/bot.js';
import { DEFAULTS } from './src/config.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

function loadConfig() {
  const file = here('./config.json');
  if (!existsSync(file)) {
    console.log('Lipsește config.json. Rulează întâi:  npm run setup');
    process.exit(1);
  }
  let config;
  try {
    config = { ...DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    console.log('config.json nu e scris corect:', err.message, '\nRulează din nou:  npm run setup');
    process.exit(1);
  }
  config.token = (process.env.DISCORD_TOKEN || config.token || '').trim();
  if (!config.token) {
    console.log('Lipsește tokenul botului. Rulează:  npm run setup');
    process.exit(1);
  }
  return config;
}

function isThisBot(pid) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('index.js');
  } catch {
    return !existsSync('/proc/self/cmdline'); // no /proc (Windows, macOS): trust the pid
  }
}

/** Only one copy may run, or every minute would be counted twice. Exit code 3 = already running. */
function lockOrExit() {
  const file = here('./data/bot.pid');
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'));
    let alive = false;
    try {
      // After a phone restart the old number can belong to another program: it must really be this bot.
      alive = pid > 0 && pid !== process.pid && process.kill(pid, 0) && isThisBot(pid);
    } catch {
      alive = false; // no such process, or another app's (EPERM)
    }
    if (alive) {
      console.log(`Botul rulează deja (proces ${pid}). Nu pornesc a doua copie.`);
      process.exit(3);
    }
  }
  writeFileSync(file, String(process.pid));
  process.on('exit', () => {
    try {
      if (readFileSync(file, 'utf8') === String(process.pid)) rmSync(file);
    } catch {}
  });
}

const config = loadConfig();
mkdirSync(here('./data'), { recursive: true });
lockOrExit();
const activity = new Activity(here('./data/leaderboard.db'));
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates],
});
const bot = new LeaderboardBot(client, activity, config);
bot.start();

process.on('unhandledRejection', (err) => log('Eroare neprinsă:', err?.message ?? err));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    log('Opresc botul...');
    bot.stop();
    await client.destroy();
    activity.close();
    process.exit(0);
  });
}

client.login(config.token).catch((err) => {
  const msg = String(err?.message ?? err);
  if (/disallowed intents/i.test(msg)) {
    log('Discord refuză conectarea: pornește "Message Content Intent" în Developer Portal → Bot → Privileged Gateway Intents.');
  } else if (/invalid token|TokenInvalid/i.test(msg) || err?.code === 'TokenInvalid') {
    log('Tokenul nu e bun. Fă unul nou în Developer Portal → Bot → Reset Token și rulează  npm run setup');
  } else {
    log('Nu mă pot conecta la Discord:', msg);
  }
  activity.close();
  process.exit(1);
});
