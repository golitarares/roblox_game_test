// Discord side of the bot: listens to messages and voice, keeps the pinned leaderboard up to date,
// answers buttons and commands, and closes each month.
import {
  AttachmentBuilder,
  ChannelType,
  Events,
  MessageFlags,
  MessageType,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
} from 'discord.js';
import { loadImage } from '@napi-rs/canvas';
import { renderBoard, letterAvatar } from '../render.js';
import { monthKey } from './time.js';
import { boardButtons, boardCaption, fullView, historyView, rankView, rewardsView, winnersText } from './views.js';

const TICK_MS = 60_000;
const IMAGE_NAME = 'leaderboard.jpg';
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic|bmp)$/i;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v)$/i;

export const log = (...args) => process.env.LB_QUIET || console.log(new Date().toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' }), '|', ...args);

/** "image", "video" or null for one attachment. */
export function mediaKind(attachment) {
  const type = attachment.contentType ?? '';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  const name = attachment.name ?? '';
  if (IMAGE_EXT.test(name)) return 'image';
  if (VIDEO_EXT.test(name)) return 'video';
  return null;
}

const isUnknown = (err) => [RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownMember, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.UnknownRole].includes(err?.code);

export const COMMANDS = [
  new SlashCommandBuilder()
    .setName('top')
    .setDescription('Show the full leaderboard')
    .addStringOption((o) =>
      o.setName('period').setDescription('Which leaderboard').addChoices({ name: 'This month', value: 'm' }, { name: 'All time', value: 'a' }),
    ),
  new SlashCommandBuilder()
    .setName('profil')
    .setDescription("Show someone's points this month")
    .addUserOption((o) => o.setName('user').setDescription('Who (you, if empty)')),
  new SlashCommandBuilder()
    .setName('puncte')
    .setDescription('Admin: add or remove points for this month')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true))
    .addIntegerOption((o) => o.setName('amount').setDescription('Points to add (negative to remove)').setRequired(true).setMinValue(-10000).setMaxValue(10000)),
].map((c) => c.toJSON());

export class LeaderboardBot {
  constructor(client, activity, config, { render = renderBoard, fetchImage = fetch } = {}) {
    this.client = client;
    this.replyTtl = 60_000; // private button replies disappear after a minute
    this.replyTimers = new Map();
    this.activity = activity;
    this.config = config;
    this.render = render;
    this.fetchImage = fetchImage;
    this.guild = null;
    this.channel = null;
    this.message = null;
    this.lastSignature = null;
    this.avatars = new Map(); // url -> image
    this.announced = new Set(); // "month:userId" already announced as new top 3
    this.prevTop3 = null;
    this.ticking = false;
    this.timer = null;
    this.boardQueue = Promise.resolve();
    this.boardBusy = false;
    this.starting = false;
    this.ticks = 0;
  }

  start() {
    const c = this.client;
    c.once(Events.ClientReady, () => this.#safe('pornire', () => this.onReady()));
    c.on(Events.GuildCreate, (guild) => this.#safe('server nou', () => this.onGuild(guild)));
    c.on(Events.MessageCreate, (msg) => this.#safe('mesaj', () => this.onMessage(msg)));
    c.on(Events.MessageDelete, (msg) => this.#safe('mesaj șters', () => this.onMessageDelete(msg)));
    c.on(Events.MessageBulkDelete, (msgs) => this.#safe('mesaje șterse', () => msgs.has(this.message?.id) && this.onMessageDelete(this.message)));
    c.on(Events.GuildAvailable, (guild) => this.#safe('server disponibil', () => this.onGuild(guild)));
    c.on(Events.GuildDelete, (guild) => this.#safe('server părăsit', () => this.onGuildRemoved(guild)));
    c.on(Events.ChannelDelete, (ch) => this.#safe('canal șters', () => this.onChannelDelete(ch)));
    c.on(Events.InteractionCreate, (i) => this.#safe('buton/comandă', () => this.onInteraction(i)));
    c.on(Events.Error, (err) => log('Eroare Discord:', err.message));
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async #safe(what, fn) {
    try {
      await fn();
    } catch (err) {
      log(`Eroare la ${what}:`, err?.message ?? err);
    }
  }

  async onReady() {
    log(`Conectat ca ${this.client.user.tag}.`);
    const { guildId } = this.config;
    const guild = guildId ? await this.client.guilds.fetch(guildId).catch(() => null) : this.client.guilds.cache.first();
    if (!guild) {
      log(guildId ? `Botul nu e pe serverul ${guildId}. Invită-l cu linkul din README.` : 'Botul nu e pe niciun server încă. Invită-l cu linkul din README.');
      return;
    }
    if (!guildId && this.client.guilds.cache.size > 1) log('Botul e pe mai multe servere; folosesc', guild.name, '(pune guildId în config.json pentru altul).');
    await this.onGuild(guild);
  }

  async onGuild(guild) {
    if (this.guild || this.starting) return;
    if (this.config.guildId && guild.id !== this.config.guildId) return;
    if (!guild.available) {
      // Discord outage: the server's data is not loaded yet. GuildAvailable calls this again.
      log(`Serverul ${guild.id} nu e disponibil încă (problemă la Discord); aștept.`);
      return;
    }
    this.starting = true;
    this.guild = guild;
    log(`Server: ${guild.name}`);
    this.#checkPermissions();
    // Each step on its own: a missing permission must not stop the rest (the channel is retried every minute).
    await this.#safe('înregistrarea comenzilor', () => guild.commands.set(COMMANDS));
    await this.#safe('crearea canalului', () => this.ensureChannel());
    await this.#safe('crearea rolului', () => this.ensureRole());
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.starting = false;
    await this.tick();
  }

  /** The bot was kicked (or the server deleted): stop until it is invited again. */
  onGuildRemoved(guild) {
    if (!this.guild || guild.id !== this.guild.id || !guild.available) return;
    log('Botul a fost scos de pe server. Aștept să fie invitat din nou.');
    this.stop();
    this.guild = null;
    this.channel = null;
    this.message = null;
    this.lastSignature = null;
  }

  #checkPermissions() {
    const me = this.guild.members.me;
    const needed = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'ManageMessages', 'PinMessages', 'ManageChannels', 'ManageRoles'];
    const missing = needed.filter((p) => !me?.permissions.has(PermissionFlagsBits[p]));
    if (missing.length) log('Atenție, botului îi lipsesc permisiunile:', missing.join(', '), '- invită-l din nou cu linkul din README.');
  }

  /** Finds or creates the leaderboard channel (only the bot can write there). */
  async ensureChannel() {
    const g = this.guild;
    const saved = this.activity.getMeta('channel');
    let ch = (saved && g.channels.cache.get(saved)) || g.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === this.config.channelName);
    if (!ch) {
      ch = await g.channels.create({
        name: this.config.channelName,
        type: ChannelType.GuildText,
        topic: '🏆 Most active members of the month · updated every minute',
        permissionOverwrites: [
          {
            id: g.roles.everyone.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
            deny: [
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.AddReactions,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.CreatePrivateThreads,
              PermissionFlagsBits.SendMessagesInThreads,
            ],
          },
          {
            id: this.client.user.id,
            // Discord refuses an overwrite with a permission the bot does not have itself, so only those it has.
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.EmbedLinks,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.PinMessages,
            ].filter((p) => g.members.me?.permissions.has(p) ?? true),
          },
        ],
        reason: 'Leaderboard channel',
      });
      log(`Am creat canalul #${ch.name}.`);
    }
    if (ch.id !== saved) {
      this.activity.setMeta('channel', ch.id);
      this.activity.setMeta('boardMessage', null);
    }
    this.channel = ch;
    this.message = null;
    return ch;
  }

  /** Finds or creates the role for the top 3. */
  async ensureRole() {
    const g = this.guild;
    const saved = this.activity.getMeta('role');
    let role = (saved && g.roles.cache.get(saved)) || g.roles.cache.find((r) => r.name === this.config.roleName);
    if (!role) {
      try {
        role = await g.roles.create({ name: this.config.roleName, colors: { primaryColor: 0xf5cf6b }, hoist: true, reason: 'Top 3 of the month' });
        log(`Am creat rolul ${role.name}. Trage rolul botului deasupra lui în setările serverului, altfel nu-l poate da.`);
      } catch (err) {
        log('Nu pot crea rolul pentru top 3:', err.message);
        return null;
      }
    }
    if (role.id !== saved) this.activity.setMeta('role', role.id);
    return role;
  }

  /** Runs every minute. Voice and the month end never wait for the picture, so a slow upload loses no minutes. */
  async tick(now = new Date()) {
    if (!this.guild) return;
    if (!this.ticking) {
      this.ticking = true;
      try {
        await this.#safe('schimbarea lunii', () => this.rollover(now));
        await this.#safe('pașii de final de lună', () => this.finishMonth());
        // A restart in the same minute must not count that minute twice.
        const minute = now.toISOString().slice(0, 16);
        if (this.activity.getMeta('lastVoiceMinute') !== minute) {
          await this.#safe('numărarea pe voce', () => this.countVoice(now));
          this.activity.setMeta('lastVoiceMinute', minute);
        }
        const day = now.toISOString().slice(0, 10);
        if (this.activity.getMeta('pruned') !== day) {
          this.activity.prune(now);
          this.activity.setMeta('pruned', day);
        }
      } finally {
        this.ticking = false;
      }
    }
    if (this.boardBusy) return; // the previous picture is still uploading; the next tick catches up
    this.boardBusy = true;
    // Every 10 minutes the message is checked on Discord even if nothing changed (in case an event was missed).
    const check = ++this.ticks % 10 === 0;
    await this.#safe('actualizarea topului', () => this.updateBoard({ now, check })).finally(() => (this.boardBusy = false));
  }

  /** One minute for everyone in a voice channel with at least 2 people who can hear (mute is fine). */
  countVoice(now = new Date()) {
    this.activity.transaction(() => this.#countVoice(now));
  }

  #countVoice(now) {
    for (const ch of this.guild.channels.cache.values()) {
      if (!ch.isVoiceBased?.() || ch.id === this.guild.afkChannelId) continue;
      const people = [...ch.members.values()].filter((m) => !m.user.bot && !m.voice.deaf);
      if (people.length < 2) continue;
      for (const m of people) {
        this.#remember(m.id, m.displayName, m.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }));
        // Streaming counts only when someone else is there to watch, which the 2-person rule already ensures.
        this.activity.recordVoiceMinute(m.id, { live: Boolean(m.voice.streaming) }, now);
      }
    }
  }

  #remember(userId, name, avatar) {
    this.activity.setProfile(userId, name, avatar);
  }

  async onMessage(msg) {
    if (msg.type === MessageType.ChannelPinnedMessage) {
      // Hide the "bot pinned a message" notice in the leaderboard channel.
      if (this.channel && msg.channelId === this.channel.id && msg.author?.id === this.client.user.id) await msg.delete().catch(() => {});
      return;
    }
    if (!this.guild || msg.guildId !== this.guild.id || msg.author.bot || msg.webhookId || msg.system) return;
    if (this.channel && msg.channelId === this.channel.id) return;
    const ignored = this.config.ignoredChannelIds ?? [];
    if (ignored.includes(msg.channelId) || (msg.channel?.parentId && ignored.includes(msg.channel.parentId))) return;
    let images = 0;
    let videos = 0;
    for (const a of msg.attachments.values()) {
      const kind = mediaKind(a);
      if (kind === 'image') images++;
      if (kind === 'video') videos++;
    }
    const member = msg.member;
    this.#remember(
      msg.author.id,
      member?.displayName ?? msg.author.displayName ?? msg.author.username,
      (member ?? msg.author).displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }),
    );
    this.activity.recordMessage(msg.author.id, { images, videos }, msg.createdAt ?? new Date());
  }

  onMessageDelete(msg) {
    if (this.message && msg.id === this.message.id) {
      log('Mesajul cu topul a fost șters; îl pun la loc.');
      this.message = null;
      this.activity.setMeta('boardMessage', null);
      setTimeout(() => this.updateBoard({ force: true }).catch((err) => log('Eroare la refacerea topului:', err.message)), 3000);
    }
  }

  onChannelDelete(ch) {
    if (this.channel && ch.id === this.channel.id) {
      log('Canalul cu topul a fost șters; îl fac din nou.');
      this.channel = null;
      this.message = null;
      this.activity.setMeta('channel', null);
      this.activity.setMeta('boardMessage', null);
    }
  }

  async #boardMessage(check = false) {
    if (this.message && !check) return this.message;
    const id = this.activity.getMeta('boardMessage');
    if (!id) return null;
    try {
      this.message = await this.channel.messages.fetch({ message: id, force: true });
      return this.message;
    } catch (err) {
      if (!isUnknown(err)) throw err;
      this.activity.setMeta('boardMessage', null);
      return null;
    }
  }

  async #avatar(entry) {
    const url = entry.avatar;
    if (!url) return letterAvatar(entry.name, entry.userId);
    if (this.avatars.has(url)) return this.avatars.get(url);
    try {
      const res = await this.fetchImage(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const image = await loadImage(Buffer.from(await res.arrayBuffer()));
      if (this.avatars.size > 100) this.avatars.clear();
      this.avatars.set(url, image);
      return image;
    } catch {
      return letterAvatar(entry.name, entry.userId);
    }
  }

  /** Redraws the leaderboard, but only when something on it changed (or it is missing). */
  updateBoard(options) {
    // One update at a time, so two callers (the timer, /puncte, a deleted message) never post two boards.
    const run = this.boardQueue.then(() => this.#updateBoard(options));
    this.boardQueue = run.catch(() => {});
    return run;
  }

  async #updateBoard({ force = false, now = new Date(), check = false } = {}) {
    if (!this.guild) return;
    if (!this.channel || !this.guild.channels.cache.has(this.channel.id)) await this.ensureChannel();
    const month = monthKey(now);
    const top = this.activity.ranking(month, now).slice(0, 5);
    const signature = JSON.stringify([month, top.map((e) => [e.userId, e.name, e.avatar, e.points, e.streak, e.messages, e.voiceHours, e.liveHours, e.media])]);
    let message = await this.#boardMessage(check);
    if (message && !force && signature === this.lastSignature) return;

    const users = await Promise.all(top.map(async (e) => ({ ...e, avatar: await this.#avatar(e) })));
    const image = await this.render(users, 'jpeg');
    const payload = {
      content: boardCaption(now),
      embeds: [],
      components: boardButtons(),
      files: [new AttachmentBuilder(image, { name: IMAGE_NAME })],
    };
    if (message) {
      try {
        await message.edit({ ...payload, attachments: [] });
      } catch (err) {
        if (!isUnknown(err)) throw err;
        message = null;
      }
    }
    if (!message) {
      message = await this.channel.send(payload);
      this.activity.setMeta('boardMessage', message.id);
      await message.pin().catch((err) => log('Nu pot fixa mesajul (lipsește permisiunea Pin Messages?):', err.message));
    }
    this.message = message;
    this.lastSignature = signature;
    await this.#announceNewTop3(month, top);
  }

  async #announceNewTop3(month, top) {
    const ids = top.slice(0, 3).map((e) => e.userId);
    const prev = this.prevTop3;
    this.prevTop3 = { month, ids };
    if (!this.config.announceTop3Entry || !prev || prev.month !== month) return;
    for (const e of top.slice(0, 3)) {
      const key = `${month}:${e.userId}`;
      if (prev.ids.includes(e.userId) || this.announced.has(key)) continue;
      this.announced.add(key);
      const ch = await this.#announceChannel();
      await ch?.send({ content: `🎉 <@${e.userId}> just made it into the **top 3** of the month! (#${e.rank} · ${e.points} pts)`, allowedMentions: { users: [e.userId] } });
    }
  }

  async #announceChannel() {
    const id = this.config.announceChannelId;
    if (id) {
      const ch = await this.guild.channels.fetch(id).catch(() => null);
      if (ch?.isTextBased()) return ch;
      log(`Nu găsesc canalul de anunțuri ${id}; folosesc altul.`);
    }
    return this.guild.systemChannel ?? this.channel;
  }

  /** At the first tick of a new month: save the top 10, move the role, announce the winners. */
  async rollover(now = new Date()) {
    const current = monthKey(now);
    const stored = this.activity.getMeta('month');
    if (!stored) {
      this.activity.setMeta('month', current);
      return;
    }
    // Months only move forward: a phone clock that is wrong for a while must not close a month early.
    if (current <= stored) return;
    const top = this.activity.ranking(stored, now).slice(0, 10);
    this.activity.closeMonth(stored, current, top);
    log(`Luna ${stored} s-a încheiat. Câștigători: ${top.slice(0, 3).map((e) => e.name).join(', ') || 'nimeni'}.`);
    this.lastSignature = null;
    this.prevTop3 = null;
  }

  /** Gives the role and announces the winners of the month just closed; retried every minute until both work. */
  async finishMonth() {
    const pending = JSON.parse(this.activity.getMeta('pendingClose') ?? 'null');
    if (!pending) return;
    const ids = pending.winners.map((e) => e.userId);
    if (!pending.role) {
      pending.role = await this.moveRole(ids);
      this.activity.setMeta('pendingClose', JSON.stringify(pending));
    }
    if (!pending.announce) {
      const ch = await this.#announceChannel();
      if (ch) {
        await ch.send({ content: winnersText(pending.month, pending.winners, this.config.roleName), allowedMentions: { users: ids } });
        pending.announce = true;
        this.activity.setMeta('pendingClose', JSON.stringify(pending));
      }
    }
    // Gives up on the role after 3 days (for example if the bot's role is too low), so it does not try forever.
    const stale = pending.tries > 3 * 24 * 60;
    if ((pending.role && pending.announce) || stale) {
      if (stale) log('Nu am reușit să dau rolul de top 3; verifică permisiunile botului.');
      this.activity.setMeta('pendingClose', null);
    } else {
      pending.tries = (pending.tries ?? 0) + 1;
      this.activity.setMeta('pendingClose', JSON.stringify(pending));
    }
  }

  /** The role goes to this month's winners and is taken from last month's. */
  async moveRole(winnerIds) {
    const role = await this.ensureRole();
    if (!role) return false;
    const holders = new Set(JSON.parse(this.activity.getMeta('roleHolders') ?? '[]'));
    for (const m of role.members.values()) holders.add(m.id);
    const keep = new Set(); // people who still have the role (won, or could not be removed yet)
    let ok = true;
    for (const id of holders) {
      if (winnerIds.includes(id)) continue;
      try {
        const member = await this.guild.members.fetch(id);
        await member.roles.remove(role, 'No longer in the top 3');
      } catch (err) {
        if (isUnknown(err)) continue; // left the server
        log(`Nu pot lua rolul de la ${id}:`, err.message);
        keep.add(id);
        ok = false;
      }
    }
    for (const id of winnerIds) {
      try {
        const member = await this.guild.members.fetch(id);
        await member.roles.add(role, 'Top 3 of the month');
        keep.add(id);
      } catch (err) {
        if (isUnknown(err)) continue;
        log(`Nu pot da rolul lui ${id} (rolul botului trebuie să fie deasupra rolului ${role.name}):`, err.message);
        ok = false;
      }
    }
    this.activity.setMeta('roleHolders', JSON.stringify([...keep]));
    return ok;
  }

  async onInteraction(i) {
    if (!this.guild || i.guildId !== this.guild.id) return;
    try {
      if (i.isChatInputCommand()) await this.#command(i);
      else if (i.isButton()) await this.#button(i);
      else if (i.isStringSelectMenu()) await this.#select(i);
    } catch (err) {
      log('Eroare la răspuns:', err.message);
      const reply = { content: 'Something went wrong, please try again.', flags: MessageFlags.Ephemeral };
      await (i.replied || i.deferred ? i.followUp(reply) : i.reply(reply)).catch(() => {});
    }
  }

  #month(now = new Date()) {
    return monthKey(now);
  }

  #full(scope, page) {
    const month = this.#month();
    return fullView(this.activity.ranking(scope === 'a' ? null : month), { scope, page, month });
  }

  #rank(userId, name, self) {
    const month = this.#month();
    return rankView({ name, userId, month, self, monthRanking: this.activity.ranking(month), allRanking: this.activity.ranking(null) });
  }

  #history(choice) {
    return historyView(this.activity.historyMonths(), (m) => this.activity.history(m), choice);
  }

  async #command(i) {
    const ephemeral = { flags: MessageFlags.Ephemeral };
    if (i.commandName === 'top') {
      await this.#open(i, this.#full(i.options.getString('period') ?? 'm', 0));
    } else if (i.commandName === 'profil') {
      const user = i.options.getUser('user') ?? i.user;
      const member = i.options.getMember('user') ?? (user.id === i.user.id ? i.member : null);
      if (user.bot) return i.reply({ content: 'Bots do not collect points. 🤖', ...ephemeral });
      await i.reply(this.#rank(user.id, member?.displayName ?? user.displayName ?? user.username, user.id === i.user.id));
    } else if (i.commandName === 'puncte') {
      if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: 'Only admins can change points.', ...ephemeral });
      const user = i.options.getUser('user', true);
      const amount = i.options.getInteger('amount', true);
      if (user.bot) return i.reply({ content: 'Bots do not collect points. 🤖', ...ephemeral });
      const member = i.options.getMember('user');
      if (!this.activity.user(user.id)?.name) {
        this.#remember(user.id, member?.displayName ?? user.displayName ?? user.username, (member ?? user).displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }));
      }
      const total = this.activity.adjust(user.id, amount);
      log(`${i.user.tag} a schimbat punctele lui ${user.tag} cu ${amount}.`);
      await i.reply({ content: `${amount >= 0 ? 'Added' : 'Removed'} **${Math.abs(amount)} pts** ${amount >= 0 ? 'to' : 'from'} <@${user.id}>. They now have **${total} pts** this month.`, allowedMentions: { users: [] }, ...ephemeral });
      await this.updateBoard().catch((err) => log('Eroare la actualizarea topului:', err.message));
    }
  }

  /** Delete a private reply a minute after the last click on it. */
  #expire(i, key) {
    clearTimeout(this.replyTimers.get(key));
    const t = setTimeout(() => {
      this.replyTimers.delete(key);
      i.deleteReply().catch(() => {});
    }, this.replyTtl);
    t.unref?.();
    this.replyTimers.set(key, t);
  }

  async #open(i, view) {
    const res = await i.reply({ ...view, flags: MessageFlags.Ephemeral, withResponse: true });
    this.#expire(i, res?.resource?.message?.id ?? i.id);
  }

  async #change(i, view) {
    await i.update(view);
    if (i.message?.flags?.has?.(MessageFlags.Ephemeral) ?? true) this.#expire(i, i.message?.id ?? i.id);
  }

  async #button(i) {
    const [ns, kind, a, b] = i.customId.split(':');
    if (ns !== 'lb') return;
    if (kind === 'open') {
      if (a === 'full') return this.#open(i, this.#full('m', 0));
      if (a === 'rank') return this.#open(i, this.#rank(i.user.id, i.member?.displayName ?? i.user.username, true));
      if (a === 'rewards') return this.#open(i, rewardsView(this.config.roleName));
      if (a === 'history') return this.#open(i, this.#history());
    }
    if (kind === 'full') return this.#change(i, this.#full(a === 'a' ? 'a' : 'm', Number.parseInt(b, 10) || 0));
  }

  async #select(i) {
    if (i.customId === 'lb:hist:y') return this.#change(i, this.#history({ year: i.values[0] }));
    if (i.customId === 'lb:hist:m') return this.#change(i, this.#history({ month: i.values[0] }));
  }
}
