// What the bot shows in Discord: the buttons under the leaderboard and the private (ephemeral) replies.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, escapeMarkdown } from 'discord.js';
import { RULES, breakdownOf } from './rules.js';
import { monthLabel } from './time.js';

export const GOLD = 0xf5cf6b;
export const PAGE_SIZE = 10;
const MEDALS = ['🥇', '🥈', '🥉'];
const number = new Intl.NumberFormat('en-US');
const n = (v) => number.format(v);
const place = (rank) => MEDALS[rank - 1] ?? `\`#${rank}\``;
const safe = (name) => escapeMarkdown([...new Intl.Segmenter().segment(String(name ?? 'Unknown'))].slice(0, 60).map((x) => x.segment).join(''));
const plural = (v, one, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

/** The 4 buttons under the leaderboard picture. */
export function boardButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('lb:open:full').setLabel('View Full Leaderboard').setEmoji('🏆').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('lb:open:rank').setLabel('Check My Rank').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('lb:open:rewards').setLabel('Rewards Info').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('lb:open:history').setLabel('History').setEmoji('📅').setStyle(ButtonStyle.Secondary),
    ),
  ];
}

/** Small text under the picture. The picture is a plain attachment (no embed frame) so Discord shows it larger. */
export function boardCaption(now = new Date()) {
  return `-# Keep chatting to climb the leaderboard! · Last updated <t:${Math.floor(now.getTime() / 1000)}:R>`;
}

/** scope: "m" (this month) or "a" (all time). */
export function fullView(ranking, { scope, page, month }) {
  const pages = Math.max(1, Math.ceil(ranking.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = ranking.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE);
  const lines = slice.map((e) => `${place(e.rank)} **${safe(e.name)}** · ${n(e.points)} ${e.points === 1 ? 'pt' : 'pts'}${e.streak ? ` · 🔥 ${e.streak}` : ''}`);
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle(scope === 'a' ? '🏆 All-Time Leaderboard' : `🏆 Leaderboard · ${monthLabel(month)}`)
    .setDescription(lines.join('\n') || 'No points yet. Chat or hop in a voice channel with friends to be the first!')
    .setFooter({ text: `Page ${p + 1}/${pages} · ${plural(ranking.length, 'member')}` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lb:full:${scope}:${p - 1}`).setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId(`lb:full:${scope}:${p + 1}`).setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1),
    new ButtonBuilder()
      .setCustomId(`lb:full:${scope === 'a' ? 'm' : 'a'}:0`)
      .setLabel(scope === 'a' ? 'This Month' : 'All Time')
      .setStyle(ButtonStyle.Primary),
  );
  return { embeds: [embed], components: [row] };
}

/** "Check My Rank" and /profile. */
export function rankView({ name, monthRanking, allRanking, userId, month, self = true }) {
  const me = monthRanking.find((e) => e.userId === userId);
  const allMe = allRanking.find((e) => e.userId === userId);
  const embed = new EmbedBuilder().setColor(GOLD).setTitle(`${self ? 'Your rank' : safe(name)} · ${monthLabel(month)}`);
  if (!me) {
    embed.setDescription(
      `${self ? 'You have' : `${safe(name)} has`} no points yet this month.\n` +
        (self ? 'Hop in a voice channel with a friend or chat a bit to get on the board!' : '') +
        (allMe ? `\n\nAll time: **#${allMe.rank}** · ${n(allMe.points)} pts` : ''),
    );
    return { embeds: [embed] };
  }
  const above = monthRanking[me.rank - 2];
  const gap = above ? above.points - me.points : 0;
  const b = breakdownOf(me.row);
  const r = me.row;
  const lines = [
    `**#${me.rank}** of ${n(monthRanking.length)} · **${n(me.points)} ${me.points === 1 ? 'pt' : 'pts'}**${me.streak ? ` · 🔥 ${plural(me.streak, 'day')} in a row` : ''}`,
    me.rank === 1 ? 'You are #1 this month! 👑' : gap ? `**${n(gap)} pts** to #${me.rank - 1}` : `Tied with #${me.rank - 1}`,
    '',
    `🎙️ Voice: ${n(Math.floor(r.voice_min / 60))}h ${r.voice_min % 60}m → ${n(b.voice)} pts`,
    `📡 Streaming: ${n(Math.floor(r.live_min / 60))}h ${r.live_min % 60}m → ${n(b.live)} pts`,
    `💬 Messages: ${n(r.messages)} → ${n(b.messages)} pts`,
    `🖼️ Images & videos: ${n(r.images)} + ${n(r.videos)} → ${n(b.media)} pts`,
    `📅 Active days: ${n(r.active_days)} → ${n(b.days)} pts`,
  ];
  if (b.streak) lines.push(`🔥 Streak bonus: +${n(b.streak)} pts`);
  if (b.adjust) lines.push(`🛠️ Adjusted by an admin: ${b.adjust > 0 ? '+' : ''}${n(b.adjust)} pts`);
  if (allMe) lines.push('', `All time: **#${allMe.rank}** · ${n(allMe.points)} pts`);
  embed.setDescription(lines.join('\n'));
  if (me.avatar) embed.setThumbnail(me.avatar);
  return { embeds: [embed] };
}

export function rewardsView(roleName) {
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle('🎁 How points work')
    .setDescription(
      [
        `🎙️ **1 pt** for every hour in voice (with at least 1 other person, not deafened, not in AFK)`,
        `📡 **+1 pt** for every hour you stream (Go Live) to someone`,
        `💬 **1 pt** for every ${RULES.messagesPerPoint} messages (1 message a minute counts)`,
        `🖼️ **1 pt** for every ${RULES.imagesPerPoint} images (up to ${RULES.maxImagesPerDay / RULES.imagesPerPoint} pts a day)`,
        `🎬 **1 pt** for every ${RULES.videosPerPoint} videos (up to ${RULES.maxVideosPerDay / RULES.videosPerPoint} pts a day)`,
        `📅 **1 pt** for every active day (1 message or ${RULES.activeDayVoiceMinutes} min in voice)`,
        `🔥 **+${RULES.streakBonus} pts** for every ${RULES.streakLength} days in a row (one missed day a week is forgiven)`,
        '',
        '**Rewards**',
        `🏆 The top 3 of each month get the **${safe(roleName)}** role for the whole next month.`,
        '📅 The leaderboard resets on the 1st of every month at midnight (Romania time). Past winners stay in **History**.',
      ].join('\n'),
    );
  return { embeds: [embed] };
}

/** History: pick a year (when there is more than one) and a month, see that month's top 10. */
export function historyView(months, entries, { year, month } = {}) {
  const embed = new EmbedBuilder().setColor(GOLD);
  if (!months.length) {
    embed.setTitle('📅 History').setDescription('No finished months yet. Each month\'s top 10 is saved here when the month ends.');
    return { embeds: [embed], components: [] };
  }
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const selectedMonth = month && months.includes(month) ? month : months.find((m) => !year || m.startsWith(year)) ?? months[0];
  const selectedYear = selectedMonth.slice(0, 4);
  const components = [];
  if (years.length > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('lb:hist:y')
          .setPlaceholder('Pick a year')
          .addOptions(years.slice(0, 25).map((y) => ({ label: y, value: y, default: y === selectedYear }))),
      ),
    );
  }
  const ofYear = months.filter((m) => m.startsWith(selectedYear));
  components.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('lb:hist:m')
        .setPlaceholder('Pick a month')
        .addOptions(ofYear.slice(0, 25).map((m) => ({ label: monthLabel(m), value: m, default: m === selectedMonth }))),
    ),
  );
  const top = entries(selectedMonth);
  embed
    .setTitle(`📅 ${monthLabel(selectedMonth)} · Top ${top.length}`)
    .setDescription(top.map((e) => `${place(e.rank)} **${safe(e.name)}** · ${n(e.points)} pts`).join('\n') || 'Nobody got points that month.');
  return { embeds: [embed], components };
}

/** Month-end message with the winners. */
export function winnersText(month, top3, roleName) {
  if (!top3.length) return null;
  const lines = top3.map((e) => `${MEDALS[e.rank - 1]} <@${e.userId}> · ${n(e.points)} pts`);
  return `🏆 **${monthLabel(month)} winners!**\n${lines.join('\n')}\n\nCongrats! You get the **${safe(roleName)}** role for this month. The new leaderboard starts now — good luck everyone!`;
}
