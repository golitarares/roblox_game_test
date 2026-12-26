import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Activity } from '../src/activity.js';
import { advanceStreak, liveStreak, pointsOf } from '../src/rules.js';
import { dayKey, monthKey, daysBetween, monthLabel } from '../src/time.js';

// 12:00 Romania time on the given day.
const at = (day, time = '10:00:00') => new Date(`${day}T${time}Z`);
const minutes = (date, m) => new Date(date.getTime() + m * 60_000);
const fresh = () => new Activity(':memory:');
const row = (a, user, month) => a.db.prepare('SELECT * FROM monthly WHERE user_id = ? AND month = ?').get(user, month);

test('days and months follow Romania time', () => {
  assert.equal(dayKey(new Date('2026-12-31T21:59:00Z')), '2026-12-31'); // 23:59 in Bucharest
  assert.equal(dayKey(new Date('2026-12-31T22:00:00Z')), '2027-01-01'); // 00:00 in Bucharest
  assert.equal(monthKey(new Date('2026-12-31T22:00:00Z')), '2027-01');
  assert.equal(monthKey(new Date('2027-03-31T20:59:00Z')), '2027-03'); // summer time: UTC+3
  assert.equal(monthKey(new Date('2027-03-31T21:00:00Z')), '2027-04');
  assert.equal(daysBetween('2026-12-30', '2027-01-01'), 2);
  assert.equal(daysBetween('2027-03-27', '2027-03-29'), 2); // across the clock change
  assert.equal(monthLabel('2026-12'), 'December 2026');
});

test('only 1 message a minute counts; 20 messages = 1 pt', () => {
  const a = fresh();
  const t = at('2026-12-10');
  a.recordMessage('u1', {}, t);
  a.recordMessage('u1', {}, minutes(t, 0.5));
  assert.equal(row(a, 'u1', '2026-12').messages, 1);
  for (let i = 1; i < 20; i++) a.recordMessage('u1', {}, minutes(t, i));
  const r = row(a, 'u1', '2026-12');
  assert.equal(r.messages, 20);
  assert.equal(r.active_days, 1);
  assert.equal(pointsOf(r), 2); // 1 for messages + 1 for the active day
});

test('images and videos have daily limits', () => {
  const a = fresh();
  const t = at('2026-12-10');
  a.recordMessage('u1', { images: 7 }, t);
  a.recordMessage('u1', { images: 7, videos: 3 }, minutes(t, 2));
  a.recordMessage('u1', { videos: 3 }, minutes(t, 4));
  let r = row(a, 'u1', '2026-12');
  assert.equal(r.images, 10);
  assert.equal(r.videos, 4);
  a.recordMessage('u1', { images: 5 }, at('2026-12-11'));
  r = row(a, 'u1', '2026-12');
  assert.equal(r.images, 15);
  // 1 message pt? no: 4 messages. images 15/5 = 3, videos 4/2 = 2, 2 active days
  assert.equal(pointsOf(r), 3 + 2 + 2);
});

test('voice: 60 minutes = 1 pt, streaming adds 1 more, 10 minutes = active day', () => {
  const a = fresh();
  const t = at('2026-12-10');
  for (let i = 0; i < 9; i++) a.recordVoiceMinute('u1', {}, minutes(t, i));
  assert.equal(row(a, 'u1', '2026-12').active_days, 0);
  a.recordVoiceMinute('u1', {}, minutes(t, 9));
  assert.equal(row(a, 'u1', '2026-12').active_days, 1);
  for (let i = 10; i < 60; i++) a.recordVoiceMinute('u1', { live: true }, minutes(t, i));
  const r = row(a, 'u1', '2026-12');
  assert.equal(r.voice_min, 60);
  assert.equal(r.live_min, 50);
  assert.equal(pointsOf(r), 1 + 0 + 1);
  for (let i = 60; i < 70; i++) a.recordVoiceMinute('u1', { live: true }, minutes(t, i));
  assert.equal(pointsOf(row(a, 'u1', '2026-12')), 1 + 1 + 1);
});

test('streak: +5 every 7 days, one missed day a week is forgiven', () => {
  const a = fresh();
  for (let d = 1; d <= 7; d++) a.recordMessage('u1', {}, at(`2026-12-0${d}`));
  assert.equal(a.user('u1').streak, 7);
  assert.equal(row(a, 'u1', '2026-12').bonus, 5);
  // Skips the 8th: forgiven.
  a.recordMessage('u1', {}, at('2026-12-09'));
  assert.equal(a.user('u1').streak, 8);
  // Skips the 11th: second miss in the same week, streak starts over.
  a.recordMessage('u1', {}, at('2026-12-10'));
  a.recordMessage('u1', {}, at('2026-12-12'));
  assert.equal(a.user('u1').streak, 1);
});

test('streak goes on across months; the bonus goes to the month it is earned in', () => {
  const a = fresh();
  for (let d = 26; d <= 31; d++) a.recordMessage('u1', {}, at(`2026-12-${d}`));
  a.recordMessage('u1', {}, at('2027-01-01'));
  assert.equal(a.user('u1').streak, 7);
  assert.equal(row(a, 'u1', '2026-12').bonus, 0);
  assert.equal(row(a, 'u1', '2027-01').bonus, 5);
});

test('shown streak drops to 0 once it is over', () => {
  const s = (lastActive, graceDay = null) => liveStreak({ streak: 9, lastActive, graceDay }, '2026-12-20', daysBetween);
  assert.equal(s('2026-12-20'), 9);
  assert.equal(s('2026-12-19'), 9);
  assert.equal(s('2026-12-18'), 9); // can still be saved today with the free miss
  assert.equal(s('2026-12-18', '2026-12-16'), 0); // free miss already used this week
  assert.equal(s('2026-12-17'), 0);
  const first = advanceStreak({}, '2026-12-01', daysBetween);
  assert.deepEqual([first.streak, first.bonus], [1, false]);
});

test('a minute after midnight on the 1st goes to the new month', () => {
  const a = fresh();
  a.recordMessage('u1', {}, new Date('2026-12-31T21:58:00Z'));
  a.recordMessage('u1', {}, new Date('2026-12-31T22:01:00Z'));
  assert.equal(row(a, 'u1', '2026-12').messages, 1);
  assert.equal(row(a, 'u1', '2027-01').messages, 1);
});

test('rankings: by month, all time = sum of months, admin adjustments, no zero rows', () => {
  const a = fresh();
  a.setProfile('a', 'Ana', null);
  a.setProfile('b', 'Bogdan', null);
  for (let i = 0; i < 120; i++) a.recordVoiceMinute('a', {}, minutes(at('2026-12-10'), i)); // 2 + 1 day
  for (let i = 0; i < 60; i++) a.recordVoiceMinute('b', {}, minutes(at('2026-12-10'), i)); // 1 + 1 day
  for (let i = 0; i < 300; i++) a.recordVoiceMinute('b', {}, minutes(at('2027-01-10'), i)); // 5 + 1 day
  const dec = a.ranking('2026-12', at('2026-12-10'));
  assert.deepEqual(dec.map((e) => [e.name, e.points, e.rank]), [['Ana', 3, 1], ['Bogdan', 2, 2]]);
  const all = a.ranking(null, at('2027-01-10'));
  assert.deepEqual(all.map((e) => [e.name, e.points]), [['Bogdan', 8], ['Ana', 3]]);
  assert.equal(a.adjust('a', -3, at('2026-12-10')), 0);
  assert.deepEqual(a.ranking('2026-12', at('2026-12-10')).map((e) => e.name), ['Bogdan']);
  assert.equal(a.ranking('2026-11').length, 0);
});

test('closing a month saves the top and the new month together', () => {
  const a = fresh();
  a.setProfile('a', 'Ana', null);
  a.recordMessage('a', {}, at('2026-12-10'));
  a.closeMonth('2026-12', '2027-01', a.ranking('2026-12'));
  assert.equal(a.getMeta('month'), '2027-01');
  assert.deepEqual(a.historyMonths(), ['2026-12']);
  assert.deepEqual(a.history('2026-12').map((h) => [h.rank, h.name, h.points]), [[1, 'Ana', 1]]);
  a.closeMonth('2026-12', '2027-01', []); // running twice does not duplicate
  assert.deepEqual(a.history('2026-12'), []);
});

test('data survives a restart (file database)', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'lb-'));
  const file = join(dir, 'test.db');
  let a = new Activity(file);
  a.setProfile('a', 'Ana', 'http://x/a.png');
  a.recordMessage('a', { images: 2 }, at('2026-12-10'));
  a.close();
  a = new Activity(file);
  assert.equal(a.ranking('2026-12', at('2026-12-10'))[0].media, 2);
  a.close();
  rmSync(dir, { recursive: true });
});

test('an older day processed late does not break the streak', () => {
  const state = { streak: 10, lastActive: '2026-12-10', graceDay: null };
  const next = advanceStreak(state, '2026-12-09', daysBetween);
  assert.deepEqual([next.streak, next.lastActive, next.bonus], [10, '2026-12-10', false]);
});

test('taking points away never makes a month negative (all time is not eaten)', () => {
  const a = fresh();
  for (let i = 0; i < 600; i++) a.recordVoiceMinute('u1', {}, minutes(at('2026-11-10'), i)); // 10 + 1
  a.adjust('u1', -5, at('2026-12-10'));
  assert.equal(a.ranking(null, at('2026-12-10'))[0].points, 11);
});

test('ties: the older Discord account (smaller id) goes first, compared as numbers', () => {
  const a = fresh();
  for (const id of ['1000000000000000000', '300000000000000000']) a.recordMessage(id, {}, at('2026-12-10'));
  assert.deepEqual(a.ranking('2026-12', at('2026-12-10')).map((e) => e.userId), ['300000000000000000', '1000000000000000000']);
});
