// Uses the real discord.js classes (guild, channels, members, voice states) and only intercepts the
// HTTP requests to Discord, so this checks what the bot would really send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, ClientApplication, ClientUser, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { Activity } from '../src/activity.js';
import { LeaderboardBot } from '../src/bot.js';
import { DEFAULTS } from '../src/config.js';

const G = '100000000000000001';
const BOT = '100000000000000002';
const ids = { a: '100000000000000011', b: '100000000000000012', c: '100000000000000013' };
const VOICE = '100000000000000021';
const GENERAL = '100000000000000022';
const user = (id, name, bot = false) => ({ id, username: name, global_name: name, discriminator: '0', avatar: null, bot });
const member = (u, roles = []) => ({ user: u, roles, joined_at: '2026-01-01T00:00:00Z', deaf: false, mute: false, flags: 0 });

function makeClient() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates] });
  client.user = new ClientUser(client, user(BOT, 'Leaderboard', true));
  client.application = new ClientApplication(client, { id: BOT });
  client.rest.setToken('test');
  const requests = [];
  let nextId = 200000000000000000n;
  const snowflake = () => String(nextId++);
  client.rest.request = async (o) => {
    requests.push(o);
    const { method, fullRoute: route } = o;
    if (method === 'PUT' && route.endsWith('/commands')) return o.body.map((c) => ({ ...c, id: snowflake(), application_id: BOT, version: '1' }));
    if (method === 'POST' && route === `/guilds/${G}/channels`) return { ...o.body, id: snowflake(), guild_id: G, position: 1 };
    if (method === 'POST' && route === `/guilds/${G}/roles`) return { id: snowflake(), name: o.body.name, color: o.body.colors.primary_color, colors: o.body.colors, hoist: true, position: 1, permissions: '0', managed: false, mentionable: false, flags: 0 };
    if (method === 'POST' && /^\/channels\/\d+\/messages$/.test(route)) {
      const channelId = route.split('/')[2];
      return { id: snowflake(), channel_id: channelId, author: user(BOT, 'Leaderboard', true), content: o.body.content ?? '', timestamp: new Date().toISOString(), edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: o.body.embeds ?? [], components: [], pinned: false, type: 0 };
    }
    if (method === 'PATCH' && /^\/channels\/\d+\/messages\/\d+$/.test(route)) {
      const [, , channelId, , messageId] = route.split('/');
      return { id: messageId, channel_id: channelId, author: user(BOT, 'Leaderboard', true), content: '', timestamp: new Date().toISOString(), edited_timestamp: new Date().toISOString(), tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: o.body.embeds ?? [], components: [], pinned: true, type: 0 };
    }
    if (method === 'GET' && route.startsWith(`/guilds/${G}/members/`)) {
      const uid = route.split('/').pop();
      const found = Object.entries(ids).find(([, v]) => v === uid);
      if (!found) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
      return member(user(uid, found[0]));
    }
    return undefined; // pins, role changes: 204 No Content
  };
  return { client, requests };
}

function makeGuild(client) {
  const everyone = { id: G, name: '@everyone', permissions: '0', position: 0, color: 0, hoist: false, managed: false, mentionable: false, flags: 0 };
  const botRole = { id: '100000000000000003', name: 'Leaderboard', permissions: String(PermissionFlagsBits.Administrator), position: 5, color: 0, hoist: false, managed: true, mentionable: false, flags: 0 };
  return client.guilds._add({
    id: G,
    name: 'Real classes',
    owner_id: ids.a,
    afk_channel_id: null,
    system_channel_id: GENERAL,
    roles: [everyone, botRole],
    channels: [
      { id: VOICE, type: 2, name: 'Voice', position: 0, permission_overwrites: [], bitrate: 64000, user_limit: 0 },
      { id: GENERAL, type: 0, name: 'general', position: 1, permission_overwrites: [] },
    ],
    members: [member(user(BOT, 'Leaderboard', true), [botRole.id]), member(user(ids.a, 'ana')), member(user(ids.b, 'bob')), member(user(ids.c, 'cris'))],
    voice_states: [
      { user_id: ids.a, channel_id: VOICE, session_id: 's1', deaf: false, mute: false, self_deaf: false, self_mute: true, self_stream: true, self_video: false, suppress: false },
      { user_id: ids.b, channel_id: VOICE, session_id: 's2', deaf: false, mute: false, self_deaf: false, self_mute: false, self_stream: false, self_video: false, suppress: false },
      { user_id: ids.c, channel_id: VOICE, session_id: 's3', deaf: false, mute: false, self_deaf: true, self_mute: true, self_stream: false, self_video: false, suppress: false },
    ],
    emojis: [],
    stickers: [],
    features: [],
  });
}

test('real discord.js objects: voice counting, channel, role, leaderboard post, edit and month end', async () => {
  const { client, requests } = makeClient();
  const guild = makeGuild(client);
  const activity = new Activity(':memory:');
  const bot = new LeaderboardBot(client, activity, DEFAULTS); // real image renderer
  await bot.onGuild(guild);
  bot.stop();

  const route = (m, r) => requests.filter((o) => o.method === m && (typeof r === 'string' ? o.fullRoute === r : r.test(o.fullRoute)));
  assert.equal(route('PUT', `/applications/${BOT}/guilds/${G}/commands`)[0].body.length, 3);
  const created = route('POST', `/guilds/${G}/channels`)[0].body;
  assert.equal(created.name, '🏆-leaderboard');
  const everyone = created.permission_overwrites.find((p) => p.id === G);
  assert.ok(BigInt(everyone.deny) & PermissionFlagsBits.SendMessages);
  assert.ok(route('POST', `/guilds/${G}/roles`).length);

  // Voice: Ana (muted, streaming) and Bob count; Cris is deafened. (The first minute was counted at start.)
  bot.countVoice(new Date());
  const m = (id) => ({ ...activity.db.prepare('SELECT voice_min, live_min FROM monthly WHERE user_id = ?').get(id) });
  assert.deepEqual(m(ids.a), { voice_min: 2, live_min: 2 });
  assert.deepEqual(m(ids.b), { voice_min: 2, live_min: 0 });
  assert.deepEqual(m(ids.c), {});

  // First post: one JPEG file shown as a plain picture (no embed frame), caption, 4 buttons, pinned.
  const post = route('POST', /^\/channels\/\d+\/messages$/)[0];
  assert.equal(post.files.length, 1);
  assert.equal(post.files[0].name, 'leaderboard.jpg');
  assert.equal(post.files[0].data.subarray(0, 3).toString('hex'), 'ffd8ff'); // JPEG
  assert.deepEqual(post.body.embeds, []);
  assert.match(post.body.content, /^-# Keep chatting.*<t:\d+:R>$/);
  assert.equal(post.body.components[0].components.length, 4);
  assert.ok(requests.some((o) => o.method === 'PUT' && /pins/.test(o.fullRoute)));

  // Activity changes the board: the same message is edited and its old picture is replaced.
  for (let i = 0; i < 60; i++) bot.countVoice(new Date(Date.now() + i * 60_000));
  await bot.updateBoard();
  const edit = route('PATCH', /^\/channels\/\d+\/messages\/\d+$/)[0];
  assert.ok(edit, 'leaderboard edited');
  assert.deepEqual(edit.body.attachments.map((a) => a.id), ['0'], 'only the new picture is kept');
  assert.equal(edit.files.length, 1);

  // Month end: role to the winners, announcement in the system channel.
  activity.setMeta('month', '2000-01');
  for (let i = 0; i < 61; i++) activity.recordVoiceMinute(ids.a, {}, new Date(Date.UTC(2000, 0, 10, 10, i)));
  activity.setProfile(ids.a, 'ana', null);
  await bot.rollover(new Date());
  await bot.finishMonth();
  assert.equal(activity.getMeta("pendingClose"), null, "month end finished");
  assert.ok(requests.some((o) => o.method === 'PUT' && o.fullRoute.startsWith(`/guilds/${G}/members/${ids.a}/roles/`)));
  const announce = route('POST', `/channels/${GENERAL}/messages`)[0];
  assert.match(announce.body.content, /January 2000 winners/);
  assert.deepEqual(announce.body.allowed_mentions.users, [ids.a]);
  await client.destroy();
});
