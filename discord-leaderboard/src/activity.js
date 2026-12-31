// Everything the bot remembers (SQLite, built into Node) and the rules that turn activity into points.
import { DatabaseSync } from 'node:sqlite';
import { RULES, pointsOf, advanceStreak, liveStreak } from './rules.js';
import { dayKey, monthKey, daysBetween } from './time.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY, name TEXT, avatar TEXT,
  streak INTEGER NOT NULL DEFAULT 0, last_active TEXT, grace_day TEXT
);
CREATE TABLE IF NOT EXISTS monthly (
  user_id TEXT NOT NULL, month TEXT NOT NULL,
  voice_min INTEGER NOT NULL DEFAULT 0, live_min INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0, images INTEGER NOT NULL DEFAULT 0, videos INTEGER NOT NULL DEFAULT 0,
  active_days INTEGER NOT NULL DEFAULT 0, bonus INTEGER NOT NULL DEFAULT 0, adjust INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);
CREATE TABLE IF NOT EXISTS daily (
  user_id TEXT NOT NULL, day TEXT NOT NULL,
  voice_min INTEGER NOT NULL DEFAULT 0, images INTEGER NOT NULL DEFAULT 0, videos INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS history (
  month TEXT NOT NULL, rank INTEGER NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, points INTEGER NOT NULL,
  PRIMARY KEY (month, rank)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

/** Discord ids are numbers written as text: shorter = older account. */
const compareIds = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const STAT_COLUMNS = ['voice_min', 'live_min', 'messages', 'images', 'videos', 'active_days', 'bonus', 'adjust'];

export class Activity {
  /** file: path of the database, or ":memory:" for tests */
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    this.depth = 0;
    this.adds = new Map();
    this.db.exec(SCHEMA);
    this.lastMessageAt = new Map(); // userId -> ms, for the 1 message/minute rule
    const q = (sql) => this.db.prepare(sql);
    this.sql = {
      user: q('SELECT * FROM users WHERE user_id = ?'),
      ensureUser: q('INSERT OR IGNORE INTO users (user_id) VALUES (?)'),
      profile: q('UPDATE users SET name = ?, avatar = ? WHERE user_id = ?'),
      setStreak: q('UPDATE users SET streak = ?, last_active = ?, grace_day = ? WHERE user_id = ?'),
      ensureMonth: q('INSERT OR IGNORE INTO monthly (user_id, month) VALUES (?, ?)'),
      ensureDay: q('INSERT OR IGNORE INTO daily (user_id, day) VALUES (?, ?)'),
      month: q('SELECT * FROM monthly WHERE user_id = ? AND month = ?'),
      day: q('SELECT * FROM daily WHERE user_id = ? AND day = ?'),
      monthRows: q('SELECT * FROM monthly WHERE month = ?'),
      allRows: q('SELECT * FROM monthly'),
      users: q('SELECT * FROM users'),
      addHistory: q('INSERT OR REPLACE INTO history (month, rank, user_id, name, points) VALUES (?, ?, ?, ?, ?)'),
      history: q('SELECT * FROM history WHERE month = ? ORDER BY rank'),
      historyMonths: q('SELECT DISTINCT month FROM history ORDER BY month DESC'),
      getMeta: q('SELECT value FROM meta WHERE key = ?'),
      setMeta: q('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)'),
      prune: q('DELETE FROM daily WHERE day < ?'),
    };
  }

  close() {
    this.db.close();
  }

  /** Runs fn in one transaction; calls inside another transaction join it. */
  transaction(fn) {
    if (this.depth > 0) return fn();
    this.db.exec('BEGIN');
    this.depth++;
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.depth--;
    }
  }

  getMeta(key) {
    return this.sql.getMeta.get(key)?.value ?? null;
  }

  setMeta(key, value) {
    this.sql.setMeta.run(key, value == null ? null : String(value));
  }

  /** Remembers the name and avatar shown on the leaderboard. */
  setProfile(userId, name, avatar) {
    this.sql.ensureUser.run(userId);
    this.sql.profile.run(name, avatar ?? null, userId);
  }

  #rows(userId, now) {
    const day = dayKey(now);
    const month = monthKey(now);
    this.sql.ensureUser.run(userId);
    this.sql.ensureMonth.run(userId, month);
    this.sql.ensureDay.run(userId, day);
    return { day, month };
  }

  #add(table, column, amount, userId, key) {
    const id = `${table}.${column}`;
    if (!this.adds.has(id)) {
      const keyColumn = table === 'monthly' ? 'month' : 'day';
      this.adds.set(id, this.db.prepare(`UPDATE ${table} SET ${column} = ${column} + ? WHERE user_id = ? AND ${keyColumn} = ?`));
    }
    this.adds.get(id).run(amount, userId, key);
  }

  /** Active day: +1 pt and the streak moves on (once per day). */
  #markActive(userId, day, month) {
    if (this.sql.day.get(userId, day).active) return;
    this.db.prepare('UPDATE daily SET active = 1 WHERE user_id = ? AND day = ?').run(userId, day);
    this.#add('monthly', 'active_days', 1, userId, month);
    const user = this.sql.user.get(userId);
    const next = advanceStreak({ streak: user.streak, lastActive: user.last_active, graceDay: user.grace_day }, day, daysBetween);
    this.sql.setStreak.run(next.streak, next.lastActive, next.graceDay, userId);
    if (next.bonus) this.#add('monthly', 'bonus', RULES.streakBonus, userId, month);
  }

  /** A message in the server. images / videos: number of attachments of each kind. */
  recordMessage(userId, { images = 0, videos = 0 } = {}, now = new Date()) {
    return this.transaction(() => {
      const { day, month } = this.#rows(userId, now);
      const last = this.lastMessageAt.get(userId) ?? -Infinity;
      if (now.getTime() - last >= RULES.messageCooldownMs) {
        this.lastMessageAt.set(userId, now.getTime());
        this.#add('monthly', 'messages', 1, userId, month);
      }
      const today = this.sql.day.get(userId, day);
      const img = Math.max(0, Math.min(images, RULES.maxImagesPerDay - today.images));
      const vid = Math.max(0, Math.min(videos, RULES.maxVideosPerDay - today.videos));
      if (img) {
        this.#add('daily', 'images', img, userId, day);
        this.#add('monthly', 'images', img, userId, month);
      }
      if (vid) {
        this.#add('daily', 'videos', vid, userId, day);
        this.#add('monthly', 'videos', vid, userId, month);
      }
      this.#markActive(userId, day, month);
    });
  }

  /** One minute in voice that counts (the caller checks people, deafen, AFK). */
  recordVoiceMinute(userId, { live = false } = {}, now = new Date()) {
    return this.transaction(() => {
      const { day, month } = this.#rows(userId, now);
      this.#add('monthly', 'voice_min', 1, userId, month);
      if (live) this.#add('monthly', 'live_min', 1, userId, month);
      this.#add('daily', 'voice_min', 1, userId, day);
      if (this.sql.day.get(userId, day).voice_min >= RULES.activeDayVoiceMinutes) this.#markActive(userId, day, month);
    });
  }

  /** Admin correction, added to the given month. */
  adjust(userId, amount, now = new Date()) {
    return this.transaction(() => {
      const { month } = this.#rows(userId, now);
      this.#add('monthly', 'adjust', amount, userId, month);
      return pointsOf(this.sql.month.get(userId, month));
    });
  }

  #entry(row, users, today) {
    const user = users.get(row.user_id);
    const state = { streak: user?.streak ?? 0, lastActive: user?.last_active ?? null, graceDay: user?.grace_day ?? null };
    return {
      userId: row.user_id,
      name: user?.name ?? 'Unknown',
      avatar: user?.avatar ?? null,
      points: pointsOf(row),
      streak: liveStreak(state, today, daysBetween),
      messages: row.messages,
      voiceHours: Math.floor(row.voice_min / 60),
      liveHours: Math.floor(row.live_min / 60),
      media: row.images + row.videos,
      row,
    };
  }

  /** month: "YYYY-MM", or null for all time. Sorted, only people with points. */
  ranking(month, now = new Date()) {
    const users = new Map(this.sql.users.all().map((u) => [u.user_id, u]));
    let rows;
    if (month) {
      rows = this.sql.monthRows.all(month);
    } else {
      // Points are counted per month and then added up, so all time = sum of the monthly leaderboards.
      const sums = new Map();
      for (const r of this.sql.allRows.all()) {
        const s = sums.get(r.user_id) ?? { user_id: r.user_id, points: 0, ...Object.fromEntries(STAT_COLUMNS.map((c) => [c, 0])) };
        for (const c of STAT_COLUMNS) s[c] += r[c];
        s.points += pointsOf(r);
        sums.set(r.user_id, s);
      }
      rows = [...sums.values()];
    }
    const today = dayKey(now);
    return rows
      .map((row) => ({ ...this.#entry(row, users, today), points: month ? pointsOf(row) : row.points }))
      .filter((e) => e.points > 0)
      .sort((a, b) => b.points - a.points || b.row.voice_min + b.row.messages - (a.row.voice_min + a.row.messages) || compareIds(a.userId, b.userId))
      .map((e, i) => ({ ...e, rank: i + 1 }));
  }

  user(userId) {
    return this.sql.user.get(userId) ?? null;
  }

  /** Saves the month's top 10 and moves on to the next month, in one step (safe if the phone dies halfway). */
  closeMonth(month, nextMonth, entries) {
    this.transaction(() => {
      this.db.prepare('DELETE FROM history WHERE month = ?').run(month);
      for (const e of entries) this.sql.addHistory.run(month, e.rank, e.userId, e.name, e.points);
      this.setMeta('month', nextMonth);
      // The role and the announcement need Discord; they are retried every minute until they work.
      const winners = entries.slice(0, 3).map(({ rank, userId, name, points }) => ({ rank, userId, name, points }));
      this.setMeta('pendingClose', JSON.stringify({ month, winners, role: false, announce: winners.length === 0 }));
    });
  }

  history(month) {
    return this.sql.history.all(month);
  }

  historyMonths() {
    return this.sql.historyMonths.all().map((r) => r.month);
  }

  /** Daily rows are only needed for the daily limits; old ones can go. */
  prune(now = new Date()) {
    const old = new Date(now.getTime() - 40 * 86_400_000);
    this.sql.prune.run(dayKey(old));
  }
}
