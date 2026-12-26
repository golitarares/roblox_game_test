// Discord is replaced by small fakes, so the bot's own logic runs exactly as on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, MessageFlags, MessageType } from 'discord.js';
import { Activity } from '../src/activity.js';
import { LeaderboardBot, COMMANDS, mediaKind } from '../src/bot.js';
import { DEFAULTS, appIdFromToken, inviteLink } from '../src/config.js';
import { fullView, historyView, rankView, rewardsView, boardButtons } from '../src/views.js';

class Coll extends Map {
  find(fn) {
    for (const v of this.values()) if (fn(v)) return v;
    return undefined;
  }
  first() {
    return this.values().next().value;
  }
}
const coll = (items) => new Coll(items.map((x) => [x.id, x]));
const unknown = (code) => Object.assign(new Error('Unknown'), { code });

function person(id, { bot = false, deaf = false, streaming = false } = {}) {
  return {
    id,
    displayName: `Name ${id}`,
    user: { id, bot, tag: `${id}#0`, username: id },
    voice: { deaf, streaming },
    roles: { added: [], removed: [], add(role) { this.added.push(role.id); }, remove(role) { this.removed.push(role.id); } },
    displayAvatarURL: () => `https://cdn.example/${id}.png`,
  };
}

function voice(id, members) {
  return { id, type: ChannelType.GuildVoice, isVoiceBased: () => true, members: coll(members) };
}

function textChannel(id, name) {
  const ch = {
    id,
    name,
    type: ChannelType.GuildText,
    isVoiceBased: () => false,
    isTextBased: () => true,
    sent: [],
    stored: new Map(),
    async send(payload) {
      const msg = {
        id: `m${ch.sent.length + 1}`,
        payload,
        edits: [],
        pinned: false,
        async edit(p) {
          if (msg.gone) throw unknown(10008);
          msg.edits.push(p);
        },
        async pin() {
          msg.pinned = true;
        },
      };
      ch.sent.push(msg);
      ch.stored.set(msg.id, msg);
      return msg;
    },
    messages: {
      async fetch(arg) {
        const m = ch.stored.get(typeof arg === 'object' ? arg.message : arg);
        if (!m || m.gone) throw unknown(10008);
        return m;
      },
    },
  };
  return ch;
}

function setup({ channels = [], members = [], config = {} } = {}) {
  const general = textChannel('general', 'general');
  const guild = {
    id: 'g1',
    name: 'Test server',
    available: true,
    afkChannelId: 'afk',
    systemChannel: general,
    channels: {
      cache: coll([general, ...channels]),
      async create(opts) {
        const ch = textChannel('lb', opts.name);
        ch.options = opts;
        guild.channels.cache.set(ch.id, ch);
        return ch;
      },
      async fetch(id) {
        return guild.channels.cache.get(id) ?? null;
      },
    },
    roles: {
      everyone: { id: 'g1' },
      cache: new Coll(),
      async create(opts) {
        const role = { id: 'r1', name: opts.name, members: new Coll() };
        guild.roles.cache.set(role.id, role);
        return role;
      },
    },
    members: {
      me: { permissions: { has: () => true } },
      list: coll(members),
      async fetch(id) {
        const m = guild.members.list.get(id);
        if (!m) throw unknown(10007);
        return m;
      },
    },
    commands: { set: async (c) => (guild.registered = c) },
  };
  const client = { user: { id: 'bot', tag: 'Bot#0' }, guilds: { cache: coll([guild]), fetch: async () => guild }, once() {}, on() {} };
  const activity = new Activity(':memory:');
  const renders = [];
  const bot = new LeaderboardBot(client, activity, { ...DEFAULTS, ...config }, {
    render: async (users) => {
      renders.push(users);
      return Buffer.from('img');
    },
    fetchImage: async () => ({ ok: false, status: 404 }),
  });
  return { bot, guild, activity, general, renders, client };
}

async function ready(ctx) {
  await ctx.bot.onGuild(ctx.guild);
  ctx.bot.stop();
  return ctx.guild.channels.cache.get('lb');
}

const mins = (a, user) => {
  const r = a.db.prepare('SELECT voice_min, live_min FROM monthly WHERE user_id = ?').get(user);
  return r && { ...r };
};

test('voice: needs 2 people who can hear; bots, deafened people and AFK do not count', () => {
  const ctx = setup({
    channels: [
      voice('v1', [person('a'), person('b', { streaming: true }), person('robot', { bot: true })]),
      voice('v2', [person('c'), person('robot2', { bot: true })]), // alone with a bot
      voice('v3', [person('d'), person('e', { deaf: true })]), // other person deafened
      voice('afk', [person('f'), person('g')]),
    ],
  });
  ctx.bot.guild = ctx.guild;
  ctx.bot.countVoice(new Date('2026-12-10T10:00:00Z'));
  assert.deepEqual(mins(ctx.activity, 'a'), { voice_min: 1, live_min: 0 });
  assert.deepEqual(mins(ctx.activity, 'b'), { voice_min: 1, live_min: 1 });
  for (const id of ['robot', 'c', 'd', 'e', 'f', 'g']) assert.equal(mins(ctx.activity, id), undefined, id);
  assert.equal(ctx.activity.user('a').name, 'Name a');
});

test('first start: creates a write-protected channel and the role, posts and pins the leaderboard', async () => {
  const ctx = setup();
  const lb = await ready(ctx);
  assert.equal(lb.name, '🏆-leaderboard');
  const everyone = lb.options.permissionOverwrites.find((o) => o.id === 'g1');
  assert.ok(everyone.deny.length >= 1);
  assert.equal(ctx.guild.roles.cache.get('r1').name, '🏆 Top 3');
  assert.deepEqual(ctx.guild.registered.map((c) => c.name), ['top', 'profil', 'puncte']);
  assert.equal(lb.sent.length, 1);
  assert.ok(lb.sent[0].pinned);
  assert.equal(lb.sent[0].payload.files.length, 1);
  assert.equal(lb.sent[0].payload.components[0].components.length, 4);
  assert.equal(ctx.activity.getMeta('boardMessage'), 'm1');
});

test('leaderboard is redrawn only when something changed, and posted again if deleted', async () => {
  const ctx = setup();
  const lb = await ready(ctx);
  const now = new Date();
  await ctx.bot.updateBoard({ now });
  assert.equal(lb.sent[0].edits.length, 0, 'nothing changed');
  ctx.activity.setProfile('a', 'Ana', null);
  ctx.activity.recordMessage('a', {}, now);
  await ctx.bot.updateBoard({ now });
  assert.equal(lb.sent[0].edits.length, 1);
  assert.deepEqual(lb.sent[0].edits[0].attachments, []);
  assert.equal(ctx.renders.at(-1)[0].name, 'Ana');
  // Someone deletes the message (no event reaches the bot).
  lb.sent[0].gone = true;
  ctx.activity.recordMessage('a', {}, new Date(now.getTime() + 61_000));
  await ctx.bot.updateBoard({ now });
  assert.equal(lb.sent.length, 2);
  assert.ok(lb.sent[1].pinned);
  // After a restart the bot finds its old message instead of posting a new one.
  const again = new LeaderboardBot(ctx.client, ctx.activity, DEFAULTS, { render: async () => Buffer.from('x') });
  again.guild = ctx.guild;
  again.channel = lb;
  await again.updateBoard({ now });
  assert.equal(lb.sent.length, 2);
  assert.equal(lb.sent[1].edits.length, 1);
});

test('messages: counts people and attachments, skips bots and the leaderboard channel, hides the pin notice', async () => {
  const ctx = setup();
  const lb = await ready(ctx);
  const msg = (over) => ({
    guildId: 'g1',
    channelId: 'general',
    channel: {},
    type: MessageType.Default,
    author: { id: 'a', bot: false, displayName: 'Ana', displayAvatarURL: () => 'u' },
    member: null,
    attachments: new Coll(),
    createdAt: new Date('2026-12-10T10:00:00Z'),
    ...over,
  });
  await ctx.bot.onMessage(msg({ attachments: coll([{ id: 1, contentType: 'image/png' }, { id: 2, name: 'clip.MP4' }, { id: 3, name: 'notes.txt' }]) }));
  await ctx.bot.onMessage(msg({ author: { id: 'robot', bot: true } }));
  await ctx.bot.onMessage(msg({ channelId: 'lb', createdAt: new Date('2026-12-10T10:05:00Z') }));
  await ctx.bot.onMessage(msg({ guildId: 'other' }));
  const r = ctx.activity.db.prepare('SELECT * FROM monthly').all();
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].user_id, r[0].messages, r[0].images, r[0].videos], ['a', 1, 1, 1]);
  let deleted = false;
  await ctx.bot.onMessage({ type: MessageType.ChannelPinnedMessage, channelId: lb.id, author: { id: 'bot' }, delete: async () => (deleted = true) });
  assert.ok(deleted);
});

test('ignored channels (and their threads) do not count', async () => {
  const ctx = setup({ config: { ignoredChannelIds: ['spam'] } });
  await ready(ctx);
  const base = { guildId: 'g1', type: MessageType.Default, author: { id: 'a', bot: false, displayAvatarURL: () => 'u' }, attachments: new Coll() };
  await ctx.bot.onMessage({ ...base, channelId: 'spam', channel: {} });
  await ctx.bot.onMessage({ ...base, channelId: 'thread1', channel: { parentId: 'spam' } });
  assert.equal(ctx.activity.db.prepare('SELECT COUNT(*) AS n FROM monthly').get().n, 0);
});

test('month end: saves the top 10, moves the role, announces the winners', async () => {
  const people = ['a', 'b', 'c', 'd', 'old'].map((id) => person(id));
  const ctx = setup({ members: people });
  await ready(ctx);
  const role = ctx.guild.roles.cache.get('r1');
  ctx.activity.setMeta('roleHolders', JSON.stringify(['old', 'a']));
  ctx.activity.setMeta('month', '2026-12');
  const dec = new Date('2026-12-15T10:00:00Z');
  ['a', 'b', 'c', 'd'].forEach((id, i) => {
    ctx.activity.setProfile(id, `Name ${id}`, null);
    for (let m = 0; m < (4 - i) * 60; m++) ctx.activity.recordVoiceMinute(id, {}, new Date(dec.getTime() + m * 60_000));
  });
  await ctx.bot.tick(new Date('2026-12-31T22:00:30Z')); // 00:00:30 on Jan 1st in Romania
  assert.equal(ctx.activity.getMeta('month'), '2027-01');
  assert.deepEqual(ctx.activity.history('2026-12').map((h) => h.user_id), ['a', 'b', 'c', 'd']);
  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  assert.deepEqual(['a', 'b', 'c'].map((id) => byId[id].roles.added), [['r1'], ['r1'], ['r1']]);
  assert.deepEqual(byId.old.roles.removed, ['r1']);
  assert.deepEqual(byId.a.roles.removed, [], 'a won again: keeps the role');
  assert.deepEqual(byId.d.roles.added, []);
  assert.deepEqual(JSON.parse(ctx.activity.getMeta('roleHolders')), ['a', 'b', 'c']);
  const announcement = ctx.general.sent.at(-1).payload;
  assert.match(announcement.content, /December 2026 winners/);
  assert.deepEqual(announcement.allowedMentions.users, ['a', 'b', 'c']);
  // The new month starts empty, and the next tick does not close the month again.
  assert.equal(ctx.renders.at(-1).length, 0);
  await ctx.bot.tick(new Date('2026-12-31T22:01:30Z'));
  assert.equal(ctx.general.sent.length, 1);
});

test('a member who left does not stop the role from moving', async () => {
  const ctx = setup({ members: [person('b')] });
  await ready(ctx);
  ctx.activity.setMeta('roleHolders', JSON.stringify(['gone']));
  await ctx.bot.moveRole(['gone2', 'b']);
  assert.deepEqual(JSON.parse(ctx.activity.getMeta('roleHolders')), ['b']);
});

function interaction(kind, over = {}) {
  const calls = [];
  return {
    calls,
    guildId: 'g1',
    user: { id: 'a', username: 'ana', tag: 'ana#0', displayName: 'Ana' },
    member: { displayName: 'Ana' },
    memberPermissions: { has: () => false },
    isChatInputCommand: () => kind === 'command',
    isButton: () => kind === 'button',
    isStringSelectMenu: () => kind === 'select',
    reply: async (p) => calls.push(['reply', p]),
    update: async (p) => calls.push(['update', p]),
    followUp: async (p) => calls.push(['followUp', p]),
    ...over,
  };
}

test('buttons answer privately; navigation edits that private answer', async () => {
  const ctx = setup();
  await ready(ctx);
  for (let i = 0; i < 25; i++) {
    ctx.activity.setProfile(`u${i}`, `User ${i}`, null);
    ctx.activity.recordMessage(`u${i}`, {}, new Date());
  }
  for (const which of ['full', 'rank', 'rewards', 'history']) {
    const i = interaction('button', { customId: `lb:open:${which}` });
    await ctx.bot.onInteraction(i);
    assert.equal(i.calls[0][0], 'reply', which);
    assert.equal(i.calls[0][1].flags, MessageFlags.Ephemeral, which);
    assert.ok(i.calls[0][1].embeds.length, which);
  }
  const next = interaction('button', { customId: 'lb:full:m:2' });
  await ctx.bot.onInteraction(next);
  assert.equal(next.calls[0][0], 'update');
  assert.match(next.calls[0][1].embeds[0].data.footer.text, /Page 3\/3/);
  const other = interaction('button', { customId: 'lb:open:full', guildId: 'elsewhere' });
  await ctx.bot.onInteraction(other);
  assert.equal(other.calls.length, 0);
});

test('/puncte is for admins only and changes the points', async () => {
  const ctx = setup();
  await ready(ctx);
  const options = { getUser: () => ({ id: 'b', bot: false, tag: 'b#0', username: 'bob', displayAvatarURL: () => 'u' }), getInteger: () => 12, getMember: () => null };
  const denied = interaction('command', { commandName: 'puncte', options });
  await ctx.bot.onInteraction(denied);
  assert.match(denied.calls[0][1].content, /Only admins/);
  const allowed = interaction('command', { commandName: 'puncte', options, memberPermissions: { has: () => true } });
  await ctx.bot.onInteraction(allowed);
  assert.match(allowed.calls[0][1].content, /12 pts/);
  assert.equal(ctx.activity.ranking(null)[0].points, 12);
  assert.equal(ctx.activity.user('b').name, 'bob');
});

test('/profil and /top', async () => {
  const ctx = setup();
  await ready(ctx);
  ctx.activity.setProfile('a', 'Ana', null);
  ctx.activity.recordMessage('a', {}, new Date());
  const self = interaction('command', { commandName: 'profil', options: { getUser: () => null, getMember: () => null } });
  await ctx.bot.onInteraction(self);
  assert.match(self.calls[0][1].embeds[0].data.description, /#1/);
  const top = interaction('command', { commandName: 'top', options: { getString: () => 'a' } });
  await ctx.bot.onInteraction(top);
  assert.match(top.calls[0][1].embeds[0].data.title, /All-Time/);
});

test('an error while answering gives a short message instead of silence', async () => {
  const ctx = setup();
  await ready(ctx);
  ctx.activity.ranking = () => {
    throw new Error('boom');
  };
  const i = interaction('button', { customId: 'lb:open:full' });
  await ctx.bot.onInteraction(i);
  assert.match(i.calls[0][1].content, /Something went wrong/);
});

test('views pass Discord limits (builders validate on toJSON)', () => {
  const ranking = Array.from({ length: 23 }, (_, k) => ({ rank: k + 1, userId: `${k}`, name: `**User_${k}**`, points: 100 - k, streak: k % 3 }));
  const full = fullView(ranking, { scope: 'm', page: 99, month: '2026-12' });
  const json = full.embeds[0].toJSON();
  assert.match(json.footer.text, /Page 3\/3/);
  assert.match(json.description, /\\\*\\\*User\\_2/); // names cannot inject markdown
  full.components.forEach((c) => c.toJSON());
  boardButtons().forEach((c) => c.toJSON());
  rewardsView('🏆 Top 3').embeds[0].toJSON();
  assert.ok(rankView({ name: 'X', userId: 'nobody', month: '2026-12', monthRanking: [], allRanking: [] }).embeds[0].toJSON().description.includes('no points'));
  const months = ['2028-02', '2027-12', '2027-01', '2026-12'];
  const h = historyView(months, () => [{ rank: 1, name: 'Ana', points: 5 }], { year: '2027' });
  assert.equal(h.components.length, 2);
  const monthMenu = h.components[1].toJSON().components[0];
  assert.deepEqual(monthMenu.options.map((o) => o.value), ['2027-12', '2027-01']);
  assert.ok(monthMenu.options[0].default);
  h.components.forEach((c) => c.toJSON());
  assert.equal(historyView([], () => []).components.length, 0);
  assert.equal(COMMANDS.length, 3);
});

test('media kinds and config helpers', () => {
  assert.equal(mediaKind({ contentType: 'image/gif' }), 'image');
  assert.equal(mediaKind({ contentType: 'video/quicktime' }), 'video');
  assert.equal(mediaKind({ name: 'photo.JPEG' }), 'image');
  assert.equal(mediaKind({ name: 'a.pdf' }), null);
  const id = '123456789012345678';
  const fakeToken = `${Buffer.from(id).toString('base64')}.abc.def`;
  assert.equal(appIdFromToken(fakeToken), id);
  assert.equal(appIdFromToken('nonsense'), null);
  assert.match(inviteLink(id), /client_id=123456789012345678&scope=bot\+applications\.commands&permissions=\d+/);
});

test('two updates at the same time post only one leaderboard', async () => {
  const ctx = setup();
  ctx.bot.guild = ctx.guild;
  await Promise.all([ctx.bot.updateBoard({ force: true }), ctx.bot.updateBoard({ force: true }), ctx.bot.updateBoard()]);
  assert.equal(ctx.guild.channels.cache.get('lb').sent.length, 1);
});

test('a failed step at start (no permission for commands) does not stop the rest', async () => {
  const ctx = setup();
  ctx.guild.commands.set = async () => {
    throw new Error('Missing Access');
  };
  const lb = await ready(ctx);
  assert.equal(lb.sent.length, 1);
});

// ---- Bugs found in review: each test fails on the earlier version ----

test('a wrong phone clock does not close the month early or take the roles away', async () => {
  const ctx = setup({ members: [person('a')] });
  await ready(ctx);
  ctx.activity.setMeta('month', '2027-06'); // the clock was in the future for a while
  ctx.activity.setMeta('roleHolders', JSON.stringify(['a']));
  await ctx.bot.tick(new Date('2026-12-15T10:00:00Z'));
  assert.equal(ctx.activity.getMeta('month'), '2027-06');
  assert.equal(ctx.activity.getMeta('pendingClose'), null);
  assert.deepEqual(ctx.guild.members.list.get('a').roles.removed, []);
});

test('the role and announcement are retried until they work', async () => {
  const ctx = setup({ members: [person('a'), person('old')] });
  await ready(ctx);
  ctx.activity.setMeta('roleHolders', JSON.stringify(['old']));
  ctx.activity.setMeta('month', '2026-12');
  ctx.activity.setProfile('a', 'Ana', null);
  ctx.activity.recordMessage('a', {}, new Date('2026-12-10T10:00:00Z'));
  const realFetch = ctx.guild.members.fetch;
  ctx.guild.members.fetch = async () => {
    throw Object.assign(new Error('network down'), { code: 'ECONNRESET' });
  };
  const sendGeneral = ctx.general.send;
  ctx.general.send = async () => {
    throw new Error('network down');
  };
  await ctx.bot.tick(new Date('2026-12-31T22:00:30Z'));
  const pending = JSON.parse(ctx.activity.getMeta('pendingClose'));
  assert.deepEqual([pending.role, pending.announce], [false, false]);
  assert.deepEqual(JSON.parse(ctx.activity.getMeta('roleHolders')), ['old'], 'old holder remembered, not forgotten');
  // Network is back a minute later.
  ctx.guild.members.fetch = realFetch;
  ctx.general.send = sendGeneral;
  await ctx.bot.tick(new Date('2026-12-31T22:01:30Z'));
  assert.equal(ctx.activity.getMeta('pendingClose'), null);
  assert.deepEqual(ctx.guild.members.list.get('a').roles.added, ['r1']);
  assert.deepEqual(ctx.guild.members.list.get('old').roles.removed, ['r1']);
  assert.match(ctx.general.sent.at(-1).payload.content, /December 2026 winners/);
});

test('a slow picture upload does not lose voice minutes', async () => {
  const ctx = setup({ channels: [voice('v1', [person('a'), person('b')])] });
  await ready(ctx);
  let release;
  ctx.bot.render = () => new Promise((r) => (release = () => r(Buffer.from('x'))));
  ctx.bot.lastSignature = null;
  const t = new Date('2026-12-10T10:00:00Z');
  const slow = ctx.bot.tick(t); // stuck uploading
  await new Promise((r) => setTimeout(r, 10));
  await ctx.bot.tick(new Date(t.getTime() + 60_000));
  await ctx.bot.tick(new Date(t.getTime() + 120_000));
  release();
  await slow;
  assert.equal(mins(ctx.activity, 'a').voice_min, 1 + 3, '1 at start + 3 ticks');
});

test('a restart within the same minute does not count that minute twice', async () => {
  const ctx = setup({ channels: [voice('v1', [person('a'), person('b')])] });
  await ready(ctx);
  const t = new Date('2026-12-10T10:00:10Z');
  await ctx.bot.tick(t);
  await ctx.bot.tick(new Date('2026-12-10T10:00:50Z'));
  assert.equal(mins(ctx.activity, 'a').voice_min, 1 + 1, '1 at start + 1 for 10:00');
});

test('a bulk delete of the leaderboard message puts it back', async () => {
  const ctx = setup();
  const lb = await ready(ctx);
  const handlers = {};
  ctx.client.on = (event, fn) => (handlers[event] = fn);
  ctx.client.once = () => {};
  ctx.bot.start();
  lb.sent[0].gone = true;
  handlers.messageDeleteBulk(new Coll([[lb.sent[0].id, lb.sent[0]]]));
  await new Promise((r) => setTimeout(r, 3200));
  assert.equal(lb.sent.length, 2);
});

test('the message is checked on Discord every 10 minutes even if no event came', async () => {
  const ctx = setup();
  const lb = await ready(ctx);
  lb.sent[0].gone = true; // deleted, the event was lost
  for (let i = 1; i <= 10; i++) await ctx.bot.tick(new Date(Date.now() + i * 60_000));
  assert.equal(lb.sent.length, 2);
});

test('a server that is not available yet is not set up with empty data', async () => {
  const ctx = setup();
  ctx.guild.available = false;
  await ctx.bot.onGuild(ctx.guild);
  assert.equal(ctx.bot.guild, null);
  assert.equal(ctx.guild.roles.cache.size, 0, 'no role created');
  ctx.guild.available = true;
  await ctx.bot.onGuild(ctx.guild);
  ctx.bot.stop();
  assert.equal(ctx.bot.guild, ctx.guild);
  assert.equal(ctx.guild.roles.cache.size, 1);
});

test('kicked from the server: the bot stops and starts again when invited back', async () => {
  const ctx = setup();
  await ready(ctx);
  ctx.bot.onGuildRemoved(ctx.guild);
  assert.equal(ctx.bot.guild, null);
  assert.equal(ctx.bot.timer, null);
  await ctx.bot.onGuild(ctx.guild);
  ctx.bot.stop();
  assert.equal(ctx.bot.guild, ctx.guild);
});

test('the bot asks for Pin Messages (Discord split it from Manage Messages)', async () => {
  const { PermissionFlagsBits } = await import('discord.js');
  const link = inviteLink('123456789012345678');
  const perms = BigInt(link.match(/permissions=(\d+)/)[1]);
  assert.ok(perms & PermissionFlagsBits.PinMessages);
  const ctx = setup();
  const lb = await ready(ctx);
  const own = lb.options.permissionOverwrites.find((o) => o.id === 'bot');
  assert.ok(own.allow.includes(PermissionFlagsBits.PinMessages));
});

test('long names are cut without breaking the bold text', () => {
  const name = `${'a'.repeat(59)}_x`;
  const text = fullView([{ rank: 1, userId: '1', name, points: 5, streak: 0 }], { scope: 'm', page: 0, month: '2026-12' }).embeds[0].toJSON().description;
  assert.ok(!/\\\*\*/.test(text), text);
  assert.match(text, /\*\* · 5 pts$/);
});

test('without Pin Messages the channel is still created (and asks only for what the bot has)', async () => {
  const { PermissionFlagsBits } = await import('discord.js');
  const ctx = setup();
  ctx.guild.members.me.permissions.has = (p) => p !== PermissionFlagsBits.PinMessages;
  const lb = await ready(ctx);
  const own = lb.options.permissionOverwrites.find((o) => o.id === 'bot');
  assert.ok(!own.allow.includes(PermissionFlagsBits.PinMessages));
  assert.equal(lb.sent.length, 1);
});

test('private button replies are deleted a minute after the last click', async () => {
  const ctx = setup();
  await ready(ctx);
  ctx.bot.replyTtl = 40;
  const deleted = [];
  const open = interaction('button', {
    customId: 'lb:open:full',
    reply: async () => ({ resource: { message: { id: 'm1' } } }),
    deleteReply: async () => deleted.push('open'),
  });
  await ctx.bot.onInteraction(open);
  await new Promise((r) => setTimeout(r, 25));
  // A click on the reply restarts the minute; the newest interaction deletes it.
  const nav = interaction('button', { customId: 'lb:full:a:0', message: { id: 'm1' }, deleteReply: async () => deleted.push('nav') });
  await ctx.bot.onInteraction(nav);
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(deleted, []);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(deleted, ['nav']);
});
