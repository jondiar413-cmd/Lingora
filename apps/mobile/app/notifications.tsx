import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing } from '@lingora/design-tokens';
import {
  Button, Card, CardTitle, Muted, Screen, StateView, TextField, ToggleRow,
} from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { st, stf, type StudioKey } from '../src/i18n/studioStrings';
import {
  DEFAULT_REMINDER_PREFERENCES, isValidTime, nextReminderDates,
  type PushState, type ReminderPreferences,
} from '../src/features/notifications/reminderSchedule';
import {
  loadLocalPreferences, loadPushDeviceId, notificationsApi,
  saveLocalPreferences, savePushDeviceId,
} from '../src/features/notifications/notificationsApi';
import {
  getPushToken, scheduleLocalReminders,
} from '../src/features/notifications/localNotifications';

export default function NotificationsScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [prefs, setPrefs] = useState<ReminderPreferences>(DEFAULT_REMINDER_PREFERENCES);
  const [push, setPush] = useState<PushState>({ provider: null, deliveryConfigured: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const local = await loadLocalPreferences();
    if (local) setPrefs(local);
    const r = await notificationsApi.preferences();
    if (r.status === 'ok') {
      setPrefs(r.data.preferences);
      setPush(r.data.push);
      await saveLocalPreferences(r.data.preferences);
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const next = nextReminderDates(prefs, new Date(), 1)[0];
  const timeValid = isValidTime(prefs.dailyReminder.time)
    && isValidTime(prefs.quietHours.start) && isValidTime(prefs.quietHours.end);

  const toggleDay = (day: number) => {
    setPrefs((prev) => {
      const days = prev.dailyReminder.days.includes(day)
        ? prev.dailyReminder.days.filter((d) => d !== day)
        : [...prev.dailyReminder.days, day].sort((a, b) => a - b);
      return { ...prev, dailyReminder: { ...prev.dailyReminder, days } };
    });
  };

  const save = async () => {
    if (!timeValid || busy) return;
    setBusy(true); setMessage(null);
    try {
      const withTimezone: ReminderPreferences = {
        ...prefs,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.timezone,
      };
      await saveLocalPreferences(withTimezone);
      const scheduled = await scheduleLocalReminders(withTimezone, {
        title: 'LINGORA', body: st(locale, 'notif.reminderBody'),
      });
      const r = await notificationsApi.savePreferences(withTimezone);
      const parts: string[] = [
        r.status === 'ok' ? st(locale, 'notif.savedServer') : st(locale, 'notif.savedLocal'),
      ];
      if (r.status === 'ok') setPush(r.data.push);
      if (scheduled.status === 'scheduled') parts.push(st(locale, 'notif.localScheduled'));
      else if (scheduled.status === 'permissionDenied') parts.push(st(locale, 'notif.permissionDenied'));
      else if (scheduled.status === 'unsupported') parts.push(st(locale, 'notif.unsupported'));
      setMessage(parts.join(' '));
    } finally { setBusy(false); }
  };

  const registerPush = async () => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const tokenResult = await getPushToken();
      if (tokenResult.status === 'unconfigured') {
        setMessage(tokenResult.message);
        return;
      }
      if (tokenResult.status === 'permissionDenied') {
        setMessage(st(locale, 'notif.permissionDenied'));
        return;
      }
      if (tokenResult.status !== 'ok') {
        setMessage(st(locale, 'notif.pushFailed'));
        return;
      }
      const deviceId = await loadPushDeviceId();
      const r = await notificationsApi.registerPushToken({
        token: tokenResult.token, platform: tokenResult.platform,
        ...(deviceId ? { deviceId } : {}),
      });
      if (r.status === 'ok' && r.data.registered) {
        if (r.data.deviceId) await savePushDeviceId(r.data.deviceId);
        setPush(r.data.push);
        setMessage(r.data.push.deliveryConfigured
          ? st(locale, 'notif.pushRegistered')
          : st(locale, 'notif.pushRegisteredNoDelivery'));
      } else {
        setMessage(st(locale, 'notif.pushFailed'));
      }
    } finally { setBusy(false); }
  };

  if (loading) {
    return (
      <Screen title={st(locale, 'notif.title')} subtitle={st(locale, 'notif.subtitle')}>
        <StateView state="loading" />
      </Screen>
    );
  }

  return (
    <Screen title={st(locale, 'notif.title')} subtitle={st(locale, 'notif.subtitle')}>
      <Card>
        <ToggleRow
          label={st(locale, 'notif.dailyReminder')}
          description={st(locale, 'notif.dailyReminderDesc')}
          value={prefs.dailyReminder.enabled}
          onChange={(enabled) => setPrefs((p) => ({
            ...p, dailyReminder: { ...p.dailyReminder, enabled },
          }))}
        />
        <TextField
          label={st(locale, 'notif.time')} value={prefs.dailyReminder.time}
          onChangeText={(time) => setPrefs((p) => ({
            ...p, dailyReminder: { ...p.dailyReminder, time },
          }))}
          keyboardType="numbers-and-punctuation" placeholder="19:00"
          error={isValidTime(prefs.dailyReminder.time) ? null : 'HH:MM'}
        />
        <Muted>{st(locale, 'notif.days')}</Muted>
        <View style={styles.row}>
          {[1, 2, 3, 4, 5, 6, 7].map((day) => {
            const selected = prefs.dailyReminder.days.includes(day);
            const label = st(locale, `notif.day.${day}` as StudioKey);
            return (
              <Pressable
                key={day}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={label}
                onPress={() => toggleDay(day)}
                style={[styles.dayChip, {
                  borderColor: selected ? theme.primary : theme.border,
                  backgroundColor: selected ? theme.background : theme.surface,
                }]}
              >
                <Text style={{ color: theme.text, fontWeight: selected ? '700' : '400' }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {next && prefs.dailyReminder.enabled ? (
          <Muted>{stf(locale, 'notif.nextReminder', { when: next.toLocaleString() })}</Muted>
        ) : null}
      </Card>

      <Card>
        <ToggleRow
          label={st(locale, 'notif.streak')} value={prefs.streakReminder}
          onChange={(streakReminder) => setPrefs((p) => ({ ...p, streakReminder }))}
        />
        <ToggleRow
          label={st(locale, 'notif.review')} value={prefs.reviewReminder}
          onChange={(reviewReminder) => setPrefs((p) => ({ ...p, reviewReminder }))}
        />
        <ToggleRow
          label={st(locale, 'notif.achievements')} value={prefs.achievements}
          onChange={(achievements) => setPrefs((p) => ({ ...p, achievements }))}
        />
        <ToggleRow
          label={st(locale, 'notif.community')} value={prefs.community}
          onChange={(community) => setPrefs((p) => ({ ...p, community }))}
        />
        <ToggleRow
          label={st(locale, 'notif.marketing')} value={prefs.marketing}
          onChange={(marketing) => setPrefs((p) => ({ ...p, marketing }))}
        />
      </Card>

      <Card>
        <ToggleRow
          label={st(locale, 'notif.quietHours')} value={prefs.quietHours.enabled}
          onChange={(enabled) => setPrefs((p) => ({
            ...p, quietHours: { ...p.quietHours, enabled },
          }))}
        />
        <TextField
          label={st(locale, 'notif.quietStart')} value={prefs.quietHours.start}
          onChangeText={(start) => setPrefs((p) => ({
            ...p, quietHours: { ...p.quietHours, start },
          }))}
          placeholder="22:00"
          error={isValidTime(prefs.quietHours.start) ? null : 'HH:MM'}
        />
        <TextField
          label={st(locale, 'notif.quietEnd')} value={prefs.quietHours.end}
          onChangeText={(end) => setPrefs((p) => ({
            ...p, quietHours: { ...p.quietHours, end },
          }))}
          placeholder="08:00"
          error={isValidTime(prefs.quietHours.end) ? null : 'HH:MM'}
        />
      </Card>

      <Button
        label={st(locale, 'notif.save')} onPress={() => void save()}
        loading={busy} disabled={!timeValid || prefs.dailyReminder.days.length === 0}
      />
      {message ? <Card><Muted>{message}</Muted></Card> : null}

      <Card>
        <CardTitle>{st(locale, 'notif.pushTitle')}</CardTitle>
        <Muted>
          {push.deliveryConfigured
            ? stf(locale, 'notif.pushConfigured', { provider: push.provider ?? '' })
            : st(locale, 'notif.pushNotConfigured')}
        </Muted>
        <Button
          label={st(locale, 'notif.pushRegister')} variant="secondary"
          onPress={() => void registerPush()} loading={busy}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  dayChip: {
    borderWidth: 1, borderRadius: radius.pill, minHeight: 44,
    paddingHorizontal: spacing.md, justifyContent: 'center',
  },
});
