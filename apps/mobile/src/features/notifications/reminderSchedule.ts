/**
 * Pure reminder-scheduling logic (no native imports — unit-testable).
 * Times are local wall-clock "HH:MM"; weekdays are ISO 1=Mon … 7=Sun,
 * matching the API preferences shape. Quiet hours may wrap midnight
 * (e.g. 22:00–08:00); a reminder landing inside quiet hours is moved to
 * the quiet-hours end instead of being dropped silently.
 */
export interface ReminderPreferences {
  dailyReminder: { enabled: boolean; time: string; days: number[] };
  streakReminder: boolean;
  reviewReminder: boolean;
  achievements: boolean;
  community: boolean;
  marketing: boolean;
  quietHours: { enabled: boolean; start: string; end: string };
  timezone: string;
}

export const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
  dailyReminder: { enabled: true, time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] },
  streakReminder: true,
  reviewReminder: true,
  achievements: true,
  community: true,
  marketing: false,
  quietHours: { enabled: false, start: '22:00', end: '08:00' },
  timezone: 'UTC',
};

export function parseTime(time: string): { hour: number; minute: number } | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}
export function isValidTime(time: string): boolean {
  return parseTime(time) !== null;
}

/** ISO weekday for a Date in local time: 1=Mon … 7=Sun. */
export function isoWeekday(date: Date): number {
  const day = date.getDay(); // 0=Sun
  return day === 0 ? 7 : day;
}

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
function timeToMinutes(time: string): number | null {
  const p = parseTime(time);
  return p ? p.hour * 60 + p.minute : null;
}

export function isInQuietHours(
  date: Date, quiet: ReminderPreferences['quietHours'],
): boolean {
  if (!quiet.enabled) return false;
  const start = timeToMinutes(quiet.start);
  const end = timeToMinutes(quiet.end);
  if (start === null || end === null || start === end) return false;
  const now = minutesOfDay(date);
  // Wrapping window (22:00–08:00) vs same-day window (13:00–15:00).
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/** Move a date out of quiet hours to the quiet end (same or next day). */
export function shiftOutOfQuietHours(
  date: Date, quiet: ReminderPreferences['quietHours'],
): Date {
  if (!isInQuietHours(date, quiet)) return date;
  const end = parseTime(quiet.end);
  if (!end) return date;
  const shifted = new Date(date);
  shifted.setHours(end.hour, end.minute, 0, 0);
  if (shifted <= date) shifted.setDate(shifted.getDate() + 1);
  return shifted;
}

/**
 * Next `count` daily-reminder instants strictly after `now`, honouring
 * enabled flag, chosen weekdays and quiet hours. Returns [] when disabled
 * or the time is invalid — callers must not schedule anything then.
 */
export function nextReminderDates(
  prefs: ReminderPreferences, now: Date, count = 7,
): Date[] {
  if (!prefs.dailyReminder.enabled || count <= 0) return [];
  const time = parseTime(prefs.dailyReminder.time);
  if (!time) return [];
  const days = new Set(prefs.dailyReminder.days.filter((d) => d >= 1 && d <= 7));
  if (days.size === 0) return [];
  const out: Date[] = [];
  // Scan at most a year ahead; weekly pattern guarantees hits well before.
  for (let offset = 0; offset < 370 && out.length < count; offset += 1) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + offset);
    candidate.setHours(time.hour, time.minute, 0, 0);
    if (!days.has(isoWeekday(candidate))) continue;
    const shifted = shiftOutOfQuietHours(candidate, prefs.quietHours);
    if (shifted > now) out.push(shifted);
  }
  return out;
}

/**
 * Should a streak reminder fire today? Only when enabled, the learner has
 * a streak worth protecting, has not studied today, and it is not quiet
 * hours. Pure decision; the caller schedules/notifies.
 */
export function shouldSendStreakReminder(input: {
  prefs: ReminderPreferences; now: Date; streakDays: number; studiedToday: boolean;
}): boolean {
  if (!input.prefs.streakReminder) return false;
  if (input.streakDays <= 0 || input.studiedToday) return false;
  return !isInQuietHours(input.now, input.prefs.quietHours);
}

export function shouldSendReviewReminder(input: {
  prefs: ReminderPreferences; now: Date; dueCards: number;
}): boolean {
  if (!input.prefs.reviewReminder || input.dueCards <= 0) return false;
  return !isInQuietHours(input.now, input.prefs.quietHours);
}

/** Defensive normalizer for API/local preference payloads. */
export function normalizePreferences(payload: unknown): ReminderPreferences {
  const root = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown> : {};
  const data = root.data && typeof root.data === 'object'
    ? root.data as Record<string, unknown> : root;
  const prefs = data.preferences && typeof data.preferences === 'object'
    ? data.preferences as Record<string, unknown> : data;
  const daily = prefs.dailyReminder && typeof prefs.dailyReminder === 'object'
    ? prefs.dailyReminder as Record<string, unknown> : {};
  const quiet = prefs.quietHours && typeof prefs.quietHours === 'object'
    ? prefs.quietHours as Record<string, unknown> : {};
  const boolOr = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const timeOr = (v: unknown, fallback: string) =>
    (typeof v === 'string' && isValidTime(v) ? v : fallback);
  const days = Array.isArray(daily.days)
    ? [...new Set(daily.days.filter(
      (d): d is number => typeof d === 'number' && d >= 1 && d <= 7))].sort((a, b) => a - b)
    : DEFAULT_REMINDER_PREFERENCES.dailyReminder.days;
  return {
    dailyReminder: {
      enabled: boolOr(daily.enabled, true),
      time: timeOr(daily.time, DEFAULT_REMINDER_PREFERENCES.dailyReminder.time),
      days: days.length > 0 ? days : DEFAULT_REMINDER_PREFERENCES.dailyReminder.days,
    },
    streakReminder: boolOr(prefs.streakReminder, true),
    reviewReminder: boolOr(prefs.reviewReminder, true),
    achievements: boolOr(prefs.achievements, true),
    community: boolOr(prefs.community, true),
    marketing: boolOr(prefs.marketing, false),
    quietHours: {
      enabled: boolOr(quiet.enabled, false),
      start: timeOr(quiet.start, '22:00'),
      end: timeOr(quiet.end, '08:00'),
    },
    timezone: typeof prefs.timezone === 'string' && prefs.timezone
      ? prefs.timezone : DEFAULT_REMINDER_PREFERENCES.timezone,
  };
}

export interface PushState {
  provider: string | null;
  deliveryConfigured: boolean;
}
export function normalizePushState(payload: unknown): PushState {
  const root = payload && typeof payload === 'object'
    ? payload as Record<string, unknown> : {};
  const data = root.data && typeof root.data === 'object'
    ? root.data as Record<string, unknown> : root;
  const push = data.push && typeof data.push === 'object'
    ? data.push as Record<string, unknown> : {};
  return {
    provider: typeof push.provider === 'string' ? push.provider : null,
    deliveryConfigured: push.deliveryConfigured === true,
  };
}
