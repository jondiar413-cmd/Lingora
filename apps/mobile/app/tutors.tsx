import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { TUTORS } from '@lingora/shared';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen, StateView } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { minTouchTarget } from '../src/theme/tokens';
import { format, translate, type TranslationKey } from '../src/i18n';
import { useIsOnline } from '../src/lib/api';
import {
  AiApiError, deleteConversation, fetchAiStatus, fetchScenarios,
  getConversation, listConversations, sendChat,
} from '../src/features/ai/aiApi';
import {
  AI_DIFFICULTIES, AI_MODES,
  type AiDifficulty, type AiMode, type AiQuota, type AiScenario,
  type AiStatus, type ConversationMessage, type ConversationSummary,
} from '../src/features/ai/types';
import { LOCAL_SCENARIOS, scenarioDescription, scenarioTitle } from '../src/features/ai/scenarios';
import { FeedbackCard } from '../src/features/ai/FeedbackCard';
import { speak, stopSpeaking } from '../src/features/speech/tts';

interface ChatMessage extends ConversationMessage {
  local?: boolean;
}

type Banner =
  | { kind: 'offline' }
  | { kind: 'not-configured' }
  | { kind: 'quota'; resetAt?: string }
  | { kind: 'premium' }
  | { kind: 'auth' }
  | { kind: 'error'; message: string }
  | null;

/**
 * Real AI chat via the backend AI Gateway (POST /ai/chat). The app holds no
 * AI key and never fabricates replies: offline / unconfigured / quota /
 * premium / auth outcomes are honest banners, and a failed send keeps the
 * user's message marked as not answered.
 */
export default function TutorsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const plan = useAppStore((s) => s.plan);
  const placementLevel = useAppStore((s) => s.placementLevel);
  const online = useIsOnline();
  const t = useCallback(
    (key: TranslationKey) => translate(locale, key),
    [locale],
  );

  const [tutorId, setTutorId] = useState<string>(TUTORS[0].id);
  const tutor = TUTORS.find((x) => x.id === tutorId) ?? TUTORS[0];
  const premiumLocked = tutor.premium && plan !== 'premium';

  const [status, setStatus] = useState<AiStatus | null>(null);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [scenarios, setScenarios] = useState<AiScenario[]>(LOCAL_SCENARIOS);
  const [scenariosLocal, setScenariosLocal] = useState(false);
  const [scenarioId, setScenarioId] = useState<string | undefined>(undefined);
  const [difficulty, setDifficulty] = useState<AiDifficulty>('standard');
  const [mode, setMode] = useState<AiMode>('chat');

  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const localSeq = useRef(0);

  const applyError = useCallback((err: unknown) => {
    if (err instanceof AiApiError) {
      if (err.kind === 'offline') setBanner({ kind: 'offline' });
      else if (err.kind === 'not-configured') setBanner({ kind: 'not-configured' });
      else if (err.kind === 'quota') setBanner({ kind: 'quota', resetAt: quota?.resetAt });
      else if (err.kind === 'premium') setBanner({ kind: 'premium' });
      else if (err.kind === 'auth') setBanner({ kind: 'auth' });
      else setBanner({ kind: 'error', message: err.message });
    } else {
      setBanner({ kind: 'error', message: t('ai.chatFailed') });
    }
  }, [quota?.resetAt, t]);

  // Status + scenarios on mount. Failures are honest states, not fake data:
  // scenarios fall back to labeled local metadata; status stays unknown.
  useEffect(() => {
    let cancelled = false;
    fetchAiStatus()
      .then((s) => {
        if (cancelled) return;
        setStatus(s);
        setQuota(s.quota);
        if (!s.configured || !s.features.chat) setBanner({ kind: 'not-configured' });
        else if (s.quota.remaining <= 0) setBanner({ kind: 'quota', resetAt: s.quota.resetAt });
      })
      .catch((err: unknown) => {
        if (!cancelled) applyError(err);
      });
    fetchScenarios()
      .then((list) => {
        if (cancelled || list.length === 0) return;
        setScenarios(list);
        setScenariosLocal(false);
      })
      .catch(() => {
        if (!cancelled) setScenariosLocal(true);
      });
    return () => {
      cancelled = true;
      void stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshHistory = useCallback(async (forTutorId: string) => {
    setHistoryState('loading');
    try {
      setHistory(await listConversations(forTutorId));
      setHistoryState('ready');
    } catch {
      setHistory([]);
      setHistoryState('failed');
    }
  }, []);

  useEffect(() => {
    void refreshHistory(tutorId);
  }, [tutorId, refreshHistory]);

  const startNewChat = () => {
    setConversationId(undefined);
    setMessages([]);
    setBanner(null);
  };

  const selectTutor = (id: string) => {
    setTutorId(id);
    setConversationId(undefined);
    setMessages([]);
    setBanner(null);
  };

  const loadConversation = async (id: string) => {
    try {
      const detail = await getConversation(id);
      setConversationId(detail.id);
      setMessages(detail.messages ?? []);
      if (detail.scenarioId) setScenarioId(detail.scenarioId);
      setBanner(null);
    } catch (err) {
      applyError(err);
    }
  };

  const removeConversation = async (id: string) => {
    try {
      await deleteConversation(id);
      setHistory((h) => h.filter((c) => c.id !== id));
      if (conversationId === id) startNewChat();
    } catch (err) {
      applyError(err);
    }
  };

  const quotaExhausted = quota !== null && quota.remaining <= 0;
  const aiUnavailable = status !== null && (!status.configured || !status.features.chat);
  const canSend =
    !sending && !premiumLocked && !quotaExhausted && !aiUnavailable &&
    online !== false && input.trim().length > 0;

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setBanner(null);
    const userMessage: ChatMessage = {
      id: `local-${++localSeq.current}`,
      role: 'user',
      content: text,
      feedback: null,
      createdAt: new Date().toISOString(),
      local: true,
    };
    setMessages((m) => [...m, userMessage]);
    setInput('');
    try {
      const res = await sendChat({
        tutorId,
        message: text,
        conversationId,
        scenarioId,
        difficulty,
        level: placementLevel ?? undefined,
        mode,
      });
      setConversationId(res.conversationId);
      setQuota(res.usage.quota);
      setMessages((m) => [
        ...m,
        {
          id: `local-${++localSeq.current}`,
          role: 'assistant',
          content: res.reply,
          feedback: res.feedback,
          createdAt: new Date().toISOString(),
          local: true,
        },
      ]);
      if (res.usage.quota.remaining <= 0) {
        setBanner({ kind: 'quota', resetAt: res.usage.quota.resetAt });
      }
      void refreshHistory(tutorId);
    } catch (err) {
      // No fake reply: the user message stays, the banner explains why.
      applyError(err);
    } finally {
      setSending(false);
    }
  };

  const bannerText = (): string | null => {
    if (online === false) return t('ai.offline');
    if (!banner) return null;
    switch (banner.kind) {
      case 'offline': return t('ai.offline');
      case 'not-configured': return t('ai.notConfigured');
      case 'quota':
        return format(t('ai.quotaReached'), { resetAt: banner.resetAt ?? quota?.resetAt ?? '—' });
      case 'premium': return t('ai.premiumLocked');
      case 'auth': return t('ai.signInRequired');
      case 'error': return banner.message || t('ai.chatFailed');
      default: return null;
    }
  };
  const bannerMessage = bannerText();

  const chipRow = <T extends string>(
    options: { value: T | undefined; label: string }[],
    selected: T | undefined,
    onSelect: (value: T | undefined) => void,
  ) => (
    <View style={styles.row}>
      {options.map((option) => (
        <Button
          key={option.label}
          label={option.label}
          variant={option.value === selected ? 'primary' : 'secondary'}
          onPress={() => onSelect(option.value)}
        />
      ))}
    </View>
  );

  return (
    <Screen title={t('ai.title')} subtitle={t('ai.subtitle')}>
      {bannerMessage ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {bannerMessage}
          </Text>
          {banner?.kind === 'auth' ? (
            <Button label={t('common.signIn')} onPress={() => router.push('/auth/login')} />
          ) : null}
        </Card>
      ) : null}

      {quota ? (
        <Card>
          <Text style={{ color: theme.text, textAlign: 'auto' }}>
            {format(t('ai.quota'), {
              remaining: quota.remaining, limit: quota.limit, plan: quota.plan,
            })}
          </Text>
          <ProgressBar
            value={quota.limit > 0 ? quota.used / quota.limit : 0}
            accessibilityLabel={t('ai.quota')}
          />
        </Card>
      ) : null}

      <Text style={[styles.section, { color: theme.text }]}>{t('ai.tutor')}</Text>
      <View style={styles.row}>
        {TUTORS.map((x) => (
          <Button
            key={x.id}
            label={`${x.name}${x.premium ? ` · ${t('common.premium')}` : ''}`}
            variant={x.id === tutorId ? 'primary' : 'secondary'}
            onPress={() => selectTutor(x.id)}
          />
        ))}
      </View>
      <Card>
        <Text style={[styles.cardTitle, { color: theme.text }]}>{tutor.name}</Text>
        <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
          {tutor.focus} · {format(t('ai.fromLevel'), { level: tutor.minLevel })}
          {' · '}{tutor.premium ? t('common.premium') : t('common.free')}
        </Text>
        {premiumLocked ? (
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {t('ai.premiumLocked')}
          </Text>
        ) : null}
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>{t('ai.scenario')}</Text>
      {scenariosLocal ? (
        <Text style={[styles.note, { color: theme.textMuted }]}>{t('ai.scenariosLocal')}</Text>
      ) : null}
      {chipRow<string>(
        [
          { value: undefined, label: t('ai.noScenario') },
          ...scenarios.map((s) => ({
            value: s.id,
            label: `${scenarioTitle(s, locale)} · ${s.minLevel}`,
          })),
        ],
        scenarioId,
        setScenarioId,
      )}
      {scenarioId ? (
        <Text style={[styles.note, { color: theme.textMuted }]}>
          {scenarioDescription(
            scenarios.find((s) => s.id === scenarioId) ?? LOCAL_SCENARIOS[0],
            locale,
          )}
        </Text>
      ) : null}

      <Text style={[styles.section, { color: theme.text }]}>{t('ai.difficulty')}</Text>
      {chipRow<AiDifficulty>(
        AI_DIFFICULTIES.map((d) => ({ value: d, label: t(`ai.difficulty.${d}` as TranslationKey) })),
        difficulty,
        (v) => v && setDifficulty(v),
      )}

      <Text style={[styles.section, { color: theme.text }]}>{t('ai.mode')}</Text>
      {chipRow<AiMode>(
        AI_MODES.map((m) => ({ value: m, label: t(`ai.mode.${m}` as TranslationKey) })),
        mode,
        (v) => v && setMode(v),
      )}

      <Text style={[styles.section, { color: theme.text }]}>{t('ai.history')}</Text>
      <Button label={t('ai.newChat')} variant="secondary" onPress={startNewChat} />
      {historyState === 'loading' ? (
        <StateView state="loading" />
      ) : historyState === 'failed' ? (
        <StateView state="error" message={t('ai.historyFailed')} onRetry={() => void refreshHistory(tutorId)} />
      ) : history.length === 0 ? (
        <StateView state="empty" message={t('ai.noHistory')} />
      ) : (
        history.map((c) => (
          <Card key={c.id}>
            <Text style={{ color: theme.text, textAlign: 'auto' }}>
              {c.title || c.scenarioId || tutor.name}
              {c.updatedAt || c.createdAt ? ` · ${(c.updatedAt ?? c.createdAt ?? '').slice(0, 10)}` : ''}
            </Text>
            <View style={styles.row}>
              <Button
                label={t('practice.open')}
                variant={c.id === conversationId ? 'primary' : 'secondary'}
                onPress={() => void loadConversation(c.id)}
              />
              <Button
                label={t('common.delete')}
                variant="ghost"
                onPress={() => void removeConversation(c.id)}
              />
            </View>
          </Card>
        ))
      )}

      <Text style={[styles.section, { color: theme.text }]}>{tutor.name}</Text>
      {messages.length === 0 ? (
        <StateView state="empty" message={t('ai.emptyChat')} />
      ) : (
        messages.map((message) => (
          <View key={message.id} style={styles.messageWrap}>
            <Card
              style={
                message.role === 'user'
                  ? { marginStart: spacing.lg }
                  : { marginEnd: spacing.lg }
              }
            >
              <Text style={[styles.role, { color: theme.textMuted }]}>
                {message.role === 'user' ? t('ai.you') : tutor.name}
              </Text>
              <Text style={{ color: theme.text, textAlign: 'auto' }}>{message.content}</Text>
              {message.role === 'assistant' ? (
                <Button
                  label={t('common.listen')}
                  variant="ghost"
                  onPress={() => speak(message.content)}
                />
              ) : null}
            </Card>
            {message.feedback ? <FeedbackCard feedback={message.feedback} /> : null}
          </View>
        ))
      )}

      {sending ? (
        <View style={styles.row}>
          <ActivityIndicator color={theme.primary} />
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{t('ai.sending')}</Text>
        </View>
      ) : null}

      <TextInput
        value={input}
        onChangeText={setInput}
        placeholder={t('ai.inputPlaceholder')}
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={t('ai.inputPlaceholder')}
        editable={!premiumLocked && !aiUnavailable}
        multiline
        style={[
          styles.input,
          { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface },
        ]}
      />
      <Button
        label={t('ai.send')}
        loading={sending}
        disabled={!canSend}
        onPress={() => void send()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  cardTitle: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  note: { fontSize: typography.sizes.caption, textAlign: 'auto' },
  role: { fontSize: typography.sizes.caption, fontWeight: '600', textAlign: 'auto' },
  messageWrap: { gap: spacing.sm },
  input: {
    borderWidth: 1, borderRadius: radius.md, minHeight: minTouchTarget,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: typography.sizes.body, textAlign: 'auto',
  },
});
