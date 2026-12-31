// How activity turns into points. Every number the bot uses lives here.
export const RULES = {
  voiceMinutesPerPoint: 60, // 1h in voice = 1 pt (at least 2 people, not deafened, not AFK)
  liveMinutesPerPoint: 60, // 1h streaming = +1 pt (on top of voice)
  messagesPerPoint: 20, // 20 messages = 1 pt
  messageCooldownMs: 60_000, // at most 1 counted message per minute
  imagesPerPoint: 5,
  maxImagesPerDay: 10, // = 2 pts/day
  videosPerPoint: 2,
  maxVideosPerDay: 4, // = 2 pts/day
  activeDayPoints: 1, // 1 message or 10 min of voice in a day
  activeDayVoiceMinutes: 10,
  streakLength: 7, // every 7 days in a row = +5 pts
  streakBonus: 5,
  graceDays: 7, // one missed day is forgiven once every 7 days
};

/** Points of one month row from the database. */
export function pointsOf(row) {
  if (!row) return 0;
  // An admin can take points away, but a month never goes below 0 (so it cannot eat other months' points).
  return Math.max(0,
    Math.floor(row.voice_min / RULES.voiceMinutesPerPoint) +
    Math.floor(row.live_min / RULES.liveMinutesPerPoint) +
    Math.floor(row.messages / RULES.messagesPerPoint) +
    Math.floor(row.images / RULES.imagesPerPoint) +
    Math.floor(row.videos / RULES.videosPerPoint) +
    row.active_days * RULES.activeDayPoints +
    row.bonus +
    row.adjust,
  );
}

/** Points split by source, for "Check My Rank". */
export function breakdownOf(row) {
  return {
    voice: Math.floor(row.voice_min / RULES.voiceMinutesPerPoint),
    live: Math.floor(row.live_min / RULES.liveMinutesPerPoint),
    messages: Math.floor(row.messages / RULES.messagesPerPoint),
    media: Math.floor(row.images / RULES.imagesPerPoint) + Math.floor(row.videos / RULES.videosPerPoint),
    days: row.active_days * RULES.activeDayPoints,
    streak: row.bonus,
    adjust: row.adjust,
  };
}

/**
 * Next streak state when a user is active on `today`.
 * state: { streak, lastActive, graceDay }  (lastActive / graceDay: "YYYY-MM-DD" or null)
 * Returns the new state and whether a 7-day bonus was earned.
 */
export function advanceStreak(state, today, daysBetween) {
  const { streak = 0, lastActive = null, graceDay = null } = state;
  const gap = lastActive ? daysBetween(lastActive, today) : Infinity;
  // Same day, or an older day processed late: nothing changes (dates only move forward).
  if (gap < 1) return { streak, lastActive, graceDay, bonus: false };
  const graceFree = !graceDay || daysBetween(graceDay, today) >= RULES.graceDays;
  let next = { streak: 1, lastActive: today, graceDay };
  if (gap === 1) next.streak = streak + 1;
  else if (gap === 2 && graceFree) next = { streak: streak + 1, lastActive: today, graceDay: today };
  return { ...next, bonus: next.streak > 0 && next.streak % RULES.streakLength === 0 };
}

/** Streak shown on the leaderboard: 0 once it can no longer be continued. */
export function liveStreak(state, today, daysBetween) {
  if (!state.lastActive) return 0;
  const gap = daysBetween(state.lastActive, today);
  if (gap <= 1) return state.streak;
  const graceFree = !state.graceDay || daysBetween(state.graceDay, today) >= RULES.graceDays;
  return gap === 2 && graceFree ? state.streak : 0;
}
