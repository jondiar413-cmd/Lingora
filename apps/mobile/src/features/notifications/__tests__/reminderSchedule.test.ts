import {
  DEFAULT_REMINDER_PREFERENCES, isInQuietHours, isoWeekday,
  nextReminderDates, normalizePreferences, normalizePushState,
  shouldSendReviewReminder, shouldSendStreakReminder,
  type ReminderPreferences,
} from '../reminderSchedule';

const prefs = (over: Partial<ReminderPreferences> = {}): ReminderPreferences => ({
  ...DEFAULT_REMINDER_PREFERENCES,
  dailyReminder: { enabled: true, time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] },
  ...over,
});

describe('nextReminderDates', () => {
  it('schedules today when the time is still ahead, else tomorrow', () => {
    const morning = new Date(2026, 0, 5, 8, 0); // Monday
    expect(nextReminderDates(prefs(), morning, 2).map((d) => d.getDate())).toEqual([5, 6]);
    const evening = new Date(2026, 0, 5, 20, 0);
    expect(nextReminderDates(prefs(), evening, 1)[0]?.getDate()).toBe(6);
  });

  it('honours chosen weekdays (ISO Mon=1..Sun=7)', () => {
    expect(isoWeekday(new Date(2026, 0, 5))).toBe(1); // Monday
    expect(isoWeekday(new Date(2026, 0, 4))).toBe(7); // Sunday
    const mondaysOnly = prefs({
      dailyReminder: { enabled: true, time: '09:00', days: [1] },
    });
    const dates = nextReminderDates(mondaysOnly, new Date(2026, 0, 5, 8, 0), 2);
    expect(dates.map((d) => d.getDate())).toEqual([5, 12]);
  });

  it('returns [] when disabled, invalid time, or no days', () => {
    const now = new Date(2026, 0, 5, 8, 0);
    expect(nextReminderDates(prefs({
      dailyReminder: { enabled: false, time: '19:00', days: [1] },
    }), now)).toEqual([]);
    expect(nextReminderDates(prefs({
      dailyReminder: { enabled: true, time: '25:00', days: [1] },
    }), now)).toEqual([]);
    expect(nextReminderDates(prefs({
      dailyReminder: { enabled: true, time: '19:00', days: [] },
    }), now)).toEqual([]);
  });

  it('shifts reminders out of wrapping quiet hours to the quiet end', () => {
    const p = prefs({
      dailyReminder: { enabled: true, time: '23:00', days: [1, 2, 3, 4, 5, 6, 7] },
      quietHours: { enabled: true, start: '22:00', end: '08:00' },
    });
    const next = nextReminderDates(p, new Date(2026, 0, 5, 12, 0), 1)[0];
    expect(next?.getDate()).toBe(6);
    expect(next?.getHours()).toBe(8);
  });
});

describe('quiet hours + send decisions', () => {
  const quiet = { enabled: true, start: '22:00', end: '08:00' };
  it('detects wrapping and same-day quiet windows', () => {
    expect(isInQuietHours(new Date(2026, 0, 5, 23, 30), quiet)).toBe(true);
    expect(isInQuietHours(new Date(2026, 0, 5, 7, 0), quiet)).toBe(true);
    expect(isInQuietHours(new Date(2026, 0, 5, 12, 0), quiet)).toBe(false);
    expect(isInQuietHours(new Date(2026, 0, 5, 23, 30), { ...quiet, enabled: false }))
      .toBe(false);
    const lunch = { enabled: true, start: '13:00', end: '15:00' };
    expect(isInQuietHours(new Date(2026, 0, 5, 14, 0), lunch)).toBe(true);
    expect(isInQuietHours(new Date(2026, 0, 5, 16, 0), lunch)).toBe(false);
  });

  it('streak reminder only when at risk and not quiet', () => {
    const now = new Date(2026, 0, 5, 18, 0);
    expect(shouldSendStreakReminder({
      prefs: prefs(), now, streakDays: 3, studiedToday: false,
    })).toBe(true);
    expect(shouldSendStreakReminder({
      prefs: prefs(), now, streakDays: 3, studiedToday: true,
    })).toBe(false);
    expect(shouldSendStreakReminder({
      prefs: prefs(), now, streakDays: 0, studiedToday: false,
    })).toBe(false);
    expect(shouldSendStreakReminder({
      prefs: prefs({ streakReminder: false }), now, streakDays: 3, studiedToday: false,
    })).toBe(false);
  });

  it('review reminder only with due cards', () => {
    const now = new Date(2026, 0, 5, 18, 0);
    expect(shouldSendReviewReminder({ prefs: prefs(), now, dueCards: 5 })).toBe(true);
    expect(shouldSendReviewReminder({ prefs: prefs(), now, dueCards: 0 })).toBe(false);
  });
});

describe('normalizers', () => {
  it('fills defaults and sanitises invalid values', () => {
    const p = normalizePreferences({
      data: {
        preferences: {
          dailyReminder: { enabled: true, time: '99:99', days: [3, 1, 3, 9] },
          marketing: 'yes',
        },
        push: { provider: null, deliveryConfigured: false },
      },
    });
    expect(p.dailyReminder.time).toBe('19:00');
    expect(p.dailyReminder.days).toEqual([1, 3]);
    expect(p.marketing).toBe(false);
    expect(normalizePushState({ data: { push: { provider: 'expo', deliveryConfigured: true } } }))
      .toEqual({ provider: 'expo', deliveryConfigured: true });
    expect(normalizePushState(null)).toEqual({ provider: null, deliveryConfigured: false });
  });
});
